import asyncio
import json
import tempfile
import subprocess
import unittest
from pathlib import Path
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.display.evidence import router, extract_frames, discard
from app.display.state import rooms

ROOM='1234567890abcdef'
class Publisher:
    async def send_text(self, text): self.text=text

class EvidenceTests(unittest.TestCase):
    def setUp(self):
        app=FastAPI(); app.include_router(router);self.client=TestClient(app)
        counts=[{'count':i+1,'sample':i*6,'phase':i*6/23*4,'pose':1,'framePose':1,'motion':1,'score':1,'currentMusic':4+i,'previousMusic':20+i} for i in range(4)]
        group={'musicStart':4,'musicEnd':8,'matches':[{'motifId':'old','musicStart':20,'musicEnd':24,'part':'arm_r','currentPart':'arm_l','counts':counts}]}
        rooms[ROOM]={'publisher':Publisher(),'timeline_repetition':{'revision':'abcd','status':'ready','current':{'motifId':'new'},'groups':[group]}}
    def tearDown(self):
        state=rooms.pop(ROOM,None)
        for item in (state or {}).get('frame_evidence',{}).values(): discard(item)
    def test_revision_and_snapshot(self):
        url=f'/projection/evidence/{ROOM}'
        self.assertEqual(self.client.post(url,json={'revision':'stale','group':0,'match':0}).status_code,409)
        response=self.client.post(url,json={'revision':'abcd','group':0,'match':0});self.assertEqual(response.status_code,200)
        token=response.json()['token']; data=self.client.get(f'{url}/{token}').json()
        self.assertEqual(data['sources'][1]['motifId'],'old')
        self.assertEqual(data['sources'][1]['part'],'arm_r')
        self.assertEqual(data['sources'][0]['samples'],[0,6,12,18])
        self.assertEqual(data['sources'][1]['musicTimes'],[20,21,22,23])
        rooms[ROOM]['timeline_repetition']={'revision':'changed'}
        self.assertEqual(self.client.get(f'{url}/{token}').json()['revision'],'abcd')
        self.assertEqual(self.client.get(f'{url}/unknown').status_code,404)
        self.client.post(f'{url}/{token}/error');self.assertEqual(self.client.get(f'{url}/{token}').json()['status'],'error')
    def test_real_frames_and_aspect(self):
        import base64
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'test.mp4'
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=red:s=320x240:d=1','-y',str(path)],check=True)
            frames=extract_frames(path,[0,.5,.9]);self.assertEqual(len(frames),3)
            url=f'/projection/evidence/{ROOM}'
            token=self.client.post(url,json={'revision':'abcd','group':0,'match':0}).json()['token']
            for side in (0,1):
                response=self.client.post(f'{url}/{token}/{side}',data={'times':'[0,0.25,0.5,0.9]'},files={'video':('take.mp4',path.read_bytes(),'video/mp4')})
                self.assertEqual(response.status_code,200,response.text)
            ready=self.client.get(f'{url}/{token}').json()
            self.assertEqual(ready['status'],'ready');self.assertEqual(len(ready['frames']['1']),4)
            for f in frames:self.assertTrue(base64.b64decode(f['image'].split(',')[1]).startswith(b'\xff\xd8'))
            with self.assertRaises((ValueError, subprocess.CalledProcessError)):extract_frames(path,[10])
    def test_real_four_count_clips_range_requests_and_expiry(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'source.mp4'
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=s=320x240:r=30:d=3','-pix_fmt','yuv420p','-y',str(path)],check=True)
            url=f'/projection/evidence/{ROOM}'
            token=self.client.post(url,json={'revision':'abcd','group':0,'match':0,'includeVideo':True}).json()['token']
            for side, bounds in enumerate(([.5,2.5],[1,2])):
                samples=[bounds[0]+(bounds[1]-bounds[0])*i/23 for i in range(24)]
                data={'times':json.dumps([samples[i] for i in [0,6,12,18]]),'clipRange':json.dumps(bounds),
                      'sampleTimes':json.dumps(samples),'timing':'camera_clock'}
                response=self.client.post(f'{url}/{token}/{side}',data=data,files={'video':('take.mp4',path.read_bytes(),'video/mp4')})
                self.assertEqual(response.status_code,200,response.text)
            result=self.client.get(f'{url}/{token}').json()
            self.assertEqual(result['status'],'ready')
            for side, expected in enumerate((2,1)):
                clip=result['clips'][str(side)]
                self.assertAlmostEqual(clip['sampleTimes'][-1],expected)
                response=self.client.get(clip['url'],headers={'Range':'bytes=0-99'})
                self.assertEqual(response.status_code,206)
                self.assertEqual(len(response.content),100)
                local=Path(folder)/f'{side}.mp4';local.write_bytes(self.client.get(clip['url']).content)
                info=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','json',str(local)]))
                self.assertAlmostEqual(float(info['format']['duration']),expected,delta=.08)
            rooms[ROOM]['frame_evidence'][token]['at']-=301
            self.assertEqual(self.client.get(result['clips']['0']['url']).status_code,404)

    def test_rejects_wrong_clip_samples_and_old_upload_for_video_request(self):
        url=f'/projection/evidence/{ROOM}'
        self.assertEqual(self.client.post(url,json={'revision':[],'group':0,'match':0}).status_code,400)
        token=self.client.post(url,json={'revision':'abcd','group':0,'match':0,'includeVideo':True}).json()['token']
        response=self.client.post(f'{url}/{token}/0',data={'times':'[0,1,2,3]','clipRange':'[0,4]','sampleTimes':json.dumps([0]*24)},files={'video':('take.mp4',b'invalid','video/mp4')})
        self.assertEqual(response.status_code,400)
        response=self.client.post(f'{url}/{token}/0',data={'times':'[0,1,2,3]'},files={'video':('take.mp4',b'invalid','video/mp4')})
        self.assertEqual(response.status_code,409)
        self.assertEqual(self.client.get(f'{url}/{token}').json()['status'],'error')
if __name__=='__main__':unittest.main()
