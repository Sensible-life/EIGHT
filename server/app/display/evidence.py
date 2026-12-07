"""On-demand paired frames and four-count clips. Raw uploads are deleted after extraction."""
import asyncio
import base64
import json
import math
import subprocess
import tempfile
import time
import uuid
from pathlib import Path
from fastapi import APIRouter, HTTPException, Request, UploadFile, File, Form
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from .state import rooms, ROOM

router = APIRouter()
slots = asyncio.Semaphore(1)

def discard(item):
    folder = item.get('_folder')
    if folder: folder.cleanup()

def entries(room):
    state = rooms.get(room) if ROOM.fullmatch(room) else None
    if not state: raise HTTPException(404, 'Session unavailable')
    items = state.setdefault('frame_evidence', {})
    for key in list(items):
        if time.monotonic() - items[key]['at'] > 300: discard(items.pop(key))
    return state, items

@router.post('/projection/evidence/{room}')
async def request_evidence(room: str, request: Request):
    state, items = entries(room)
    body = await request.json()
    if not isinstance(body, dict): raise HTTPException(400, 'Invalid request')
    if not isinstance(body.get('revision'), str) or len(body['revision']) > 16: raise HTTPException(400, 'Invalid revision')
    summary = state.get('repetition_evidence_history', {}).get(body.get('revision')) or state.get('timeline_repetition') or {}
    if body.get('revision') != summary.get('revision') or summary.get('status') != 'ready':
        raise HTTPException(409, 'Timeline changed. Refresh the comparison.')
    try:
        gi, mi = body['group'], body['match']
        if type(gi) is not int or type(mi) is not int or gi < 0 or mi < 0: raise ValueError()
        group = summary['groups'][gi]; match = group['matches'][mi]
        if not match.get('counts'): raise HTTPException(409, 'Legacy comparison. Reopen the project to recompute count-aligned evidence.')
        sources = [dict(motifId=summary['current']['motifId'], musicStart=group['musicStart'], musicEnd=group['musicEnd']),
                   {k: match[k] for k in ('motifId','musicStart','musicEnd')}]
        for side, source in enumerate(sources):
            source['part'] = match['currentPart'] if side == 0 else match['part']
            source['samples'] = [c['sample'] for c in match['counts']]
            source['musicTimes'] = [c['currentMusic' if side == 0 else 'previousMusic'] for c in match['counts']]
    except (KeyError, IndexError, TypeError, ValueError): raise HTTPException(400, 'Unknown comparison')
    for token, cached in items.items():
        if (cached.get('revision') == summary['revision'] and cached.get('selection') == [gi,mi]
                and cached.get('includeVideo') == (body.get('includeVideo') is True)
                and cached['status'] == 'ready'):
            return {'token':token}
    if not state.get('publisher'): raise HTTPException(409, 'Connect the phone first')
    if any(v['status'] == 'pending' for v in items.values()): raise HTTPException(429, 'A frame request is already processing')
    while len(items) >= 6: discard(items.pop(next(iter(items))))
    token = uuid.uuid4().hex
    items[token] = dict(at=time.monotonic(), status='pending', sources=sources, frames={}, clips={}, selection=[gi,mi], includeVideo=body.get('includeVideo') is True,
                       _folder=tempfile.TemporaryDirectory(prefix='four-count-evidence-'), revision=summary['revision'], group=group, match=match)
    await state['publisher'].send_text(json.dumps(dict(type='frame_evidence_request', token=token, sources=sources)))
    return {'token':token}

@router.get('/projection/evidence/{room}/{token}')
async def get_evidence(room: str, token: str):
    _, items = entries(room)
    item = items.get(token)
    if not item: raise HTTPException(404, 'Frame evidence expired')
    if item['status'] == 'pending' and time.monotonic()-item['at'] > 150:
        item.update(status='error', error='Phone transfer timed out. Reconnect and retry.')
    return {k:v for k,v in item.items() if k != 'at' and not k.startswith('_')}

@router.get('/projection/evidence/{room}/{token}/video/{side}')
async def evidence_video(room: str, token: str, side: int):
    _, items = entries(room)
    item = items.get(token)
    if not item or item['status'] != 'ready' or side not in (0,1) or str(side) not in item['clips']:
        raise HTTPException(404, 'Video evidence is unavailable or expired')
    return FileResponse(Path(item['_folder'].name) / f'{side}.mp4', media_type='video/mp4', headers={'Cache-Control':'no-store'})

@router.post('/projection/evidence/{room}/{token}/error')
async def fail_evidence(room: str, token: str):
    _, items = entries(room)
    if token in items: items[token].update(status='error', error='Video unavailable on the phone, or transfer failed.')
    return {'ok':True}

def extract_frames(path, times):
    result=[]
    for t in times:
        proc=subprocess.run(['ffmpeg','-v','error','-ss',str(t),'-i',str(path),'-frames:v','1','-vf','scale=480:480:force_original_aspect_ratio=decrease','-f','image2pipe','-vcodec','mjpeg','-threads','1','-'],capture_output=True,check=True,timeout=30)
        if not proc.stdout: raise ValueError('Requested frame is outside the video')
        result.append({'videoTime':t, 'image':'data:image/jpeg;base64,'+base64.b64encode(proc.stdout).decode()})
    return result

def extract_clip(path, start, end, destination):
    probe = subprocess.run(['ffprobe','-v','error','-show_entries','format=duration','-of','json',str(path)], capture_output=True, check=True, timeout=15)
    duration = float(json.loads(probe.stdout)['format']['duration'])
    if not math.isfinite(duration) or end > duration + .08 or start >= duration:
        raise ValueError('Scored window is outside the saved video')
    subprocess.run(['ffmpeg','-v','error','-nostdin','-ss',str(start),'-i',str(path),'-t',str(min(end,duration)-start),
                    '-map','0:v:0','-an','-vf','scale=720:720:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,setpts=PTS-STARTPTS',
                    '-c:v','libx264','-preset','veryfast','-crf','23','-pix_fmt','yuv420p','-threads','1','-movflags','+faststart','-y',str(destination)],
                   capture_output=True, check=True, timeout=60)

@router.post('/projection/evidence/{room}/{token}/{side}')
async def upload_evidence(room: str, token: str, side: int, video: UploadFile=File(...), times: str=Form(...), timing: str=Form('music_estimate'), clipRange: str | None=Form(None), sampleTimes: str | None=Form(None)):
    _, items=entries(room); item=items.get(token)
    if not item or item['status'] != 'pending' or side not in (0,1): raise HTTPException(409, 'Request no longer pending')
    if timing not in ('camera_clock','music_estimate'): raise HTTPException(400, 'Invalid timing source')
    try:
        values=json.loads(times)
        if not isinstance(values,list) or len(values)!=4 or any(type(t) not in (int,float) or not math.isfinite(t) or not 0<=t<=86400 for t in values): raise ValueError()
    except (ValueError, TypeError): raise HTTPException(400, 'Invalid frame times')
    clip_range = samples = None
    if clipRange is not None or sampleTimes is not None:
        try:
            clip_range, samples = json.loads(clipRange), json.loads(sampleTimes)
            if (not isinstance(clip_range,list) or len(clip_range)!=2 or not isinstance(samples,list) or len(samples)!=24
                or any(type(t) not in (int,float) or not math.isfinite(t) or not 0<=t<=86400 for t in [*clip_range,*samples])
                or not .1 <= clip_range[1]-clip_range[0] <= 60
                or abs(samples[0]-clip_range[0])>.002 or abs(samples[-1]-clip_range[1])>.002
                or any(a>=b for a,b in zip(samples,samples[1:]))
                or any(abs(samples[index]-value)>.002 for index,value in zip(item['sources'][side]['samples'],values))):
                raise ValueError()
        except (ValueError, TypeError): raise HTTPException(400, 'Invalid scored video interval')
    if item.get('includeVideo') and clip_range is None:
        item.update(status='error', error='Update the phone app to transfer complete four-count video evidence.')
        raise HTTPException(409, item['error'])
    try:
        async with slots:
            with tempfile.TemporaryDirectory(prefix='frame-evidence-') as folder:
                path=Path(folder)/'video'; size=0
                with path.open('wb') as output:
                    while chunk := await video.read(1024*1024):
                        size+=len(chunk)
                        if size>150*1024*1024: raise HTTPException(413, 'Video exceeds 150 MB')
                        output.write(chunk)
                frames=await run_in_threadpool(extract_frames,path,values)
                if clip_range:
                    await run_in_threadpool(extract_clip,path,*clip_range,Path(item['_folder'].name)/f'{side}.mp4')
        if item['status']=='pending':
            item['frames'][str(side)]=frames
            item.setdefault('timing', {})[str(side)]=timing
            if clip_range:
                item['clips'][str(side)]={'url':f'/projection/evidence/{room}/{token}/video/{side}', 'sourceStart':clip_range[0],
                                        'sourceEnd':clip_range[1], 'sampleTimes':[round(t-clip_range[0],6) for t in samples]}
            if len(item['frames'])==2: item['status']='ready'
        return {'ok':True}
    except Exception:
        item.update(status='error',error='Could not extract video frames. Check the saved source and timing.')
        raise
    finally: await video.close()
