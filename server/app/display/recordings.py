"""Webcam take upload, conversion and recording-message forwarding.

The camera records one take at a time, but a stopped take uploads, converts and waits for the phone in the
background while the next one is already recording. Every take has its own id, files and status
(recording → stopped → uploading → ready | failed) and is removed when the phone releases it or leaves.
"""

import asyncio
import json
import math
import re
import subprocess
import time
import uuid
from fastapi import APIRouter, HTTPException, Request, WebSocket
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from ..filmstrip import make_filmstrip
from .state import RECORDINGS, ROOM, rooms

router = APIRouter()
TAKE = re.compile(r"[a-f0-9]{32}")
# Takes the server holds for one phone at once (recording, converting or waiting to be downloaded).
MAX_TAKES = 8
# A ready take the phone never released is dropped after this long when room is needed.
STALE_READY_SECONDS = 15 * 60
# Concurrent ffmpeg conversions across all rooms; more would starve the server running the music analysis.
MAX_CONVERSIONS = 2
_conversions: dict = {}


def conversions() -> asyncio.Semaphore:
    loop = asyncio.get_running_loop()  # one per event loop (tests start several)
    return _conversions.setdefault(id(loop), asyncio.Semaphore(MAX_CONVERSIONS))
MAX_MOTION_WINDOWS = 160


def valid_motion_windows(value):
    if not isinstance(value, list) or len(value) > MAX_MOTION_WINDOWS:
        return False
    def number(n):
        return type(n) in (int, float) and math.isfinite(n) and abs(n) <= 1000000000
    def point(p):
        return isinstance(p, list) and len(p) == 4 and all(number(x) for x in p)
    return all(isinstance(w, dict) and {'part','start','end','musicStart','musicEnd','points','amplitude','initial'} <= set(w) <= {'part','start','end','musicStart','musicEnd','points','amplitude','initial','sampleMusic','sampleCamera','videoTimes'}
        and w['part'] in ('arm_l','arm_r','leg_l','leg_r')
        and all(number(w[k]) for k in ('start','end','musicStart','musicEnd','amplitude'))
        and w['end'] > w['start'] and 0 <= w['musicStart'] < w['musicEnd'] <= 86400 and w['amplitude'] > 0
        and point(w['initial']) and isinstance(w['points'],list) and len(w['points']) == 24
        and all(point(p) for p in w['points'])
        and all(k not in w or (isinstance(w[k], list) and len(w[k]) == 24 and all(number(t) and t >= 0 for t in w[k]) and all(a <= b for a,b in zip(w[k],w[k][1:]))) for k in ('sampleMusic','sampleCamera','videoTimes')) for w in value)


def takes(state: dict) -> dict:
    return state.setdefault("takes", {})


def remove_files(take: str) -> None:
    for suffix in (".webm", ".mp4", ".jpg"):
        (RECORDINGS / f"{take}{suffix}").unlink(missing_ok=True)


def release_all(state: dict) -> None:
    """The phone left: nobody can download these takes any more."""
    for take in list(takes(state)):
        remove_files(take)
    takes(state).clear()
    state["take"] = None
    from .evidence import discard
    for item in state.pop('frame_evidence', {}).values(): discard(item)


def _room_for(state: dict) -> bool:
    held = takes(state)
    if len(held) < MAX_TAKES:
        return True
    now = time.monotonic()
    stale = sorted((entry["created"], take) for take, entry in held.items()
                   if entry["status"] == "ready" and now - entry["created"] > STALE_READY_SECONDS)
    if not stale:
        return False
    take = stale[0][1]
    remove_files(take)
    held.pop(take, None)
    return True


def _url(room: str, take: str) -> str:
    return f"/projection/recordings/{room}/{take}"


@router.post("/projection/recordings/{room}/{take}")
async def upload_recording(room: str, take: str, request: Request):
    state = rooms.get(room)
    entry = takes(state).get(take) if state else None
    if not ROOM.fullmatch(room) or not TAKE.fullmatch(take) or not entry or entry["status"] in ("uploading", "ready"):
        raise HTTPException(404)
    previous, entry["status"] = entry["status"], "uploading"
    source, output, strip = RECORDINGS / f"{take}.webm", RECORDINGS / f"{take}.mp4", RECORDINGS / f"{take}.jpg"
    try:
        size = 0
        with source.open("wb") as f:
            async for chunk in request.stream():
                size += len(chunk)
                if size > 150 * 1024 * 1024:
                    raise HTTPException(413)
                f.write(chunk)
        if not size:
            raise HTTPException(400, "Empty recording")
        async with conversions():
            # Short keyframe interval: the editor seeks frame by frame while scrubbing.
            proc = await asyncio.create_subprocess_exec(
                "ffmpeg", "-y", "-i", str(source), "-an", "-c:v", "libx264", "-preset", "veryfast", "-g", "30",
                "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(output),
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            if await proc.wait() != 0:
                entry["status"] = "failed"
                raise HTTPException(500, "Video conversion failed")
            try:
                layout = await run_in_threadpool(make_filmstrip, output, strip)
            except (OSError, ValueError, subprocess.SubprocessError):
                layout = None  # thumbnails are optional; the video is what matters
        if takes(state).get(take) is not entry:  # released or the phone left while converting
            remove_files(take)
            raise HTTPException(410, "Recording was released")
        entry.update(status="ready", strip=layout)
        url = _url(room, take)
        return {"url": url, **({"strip": {**layout, "url": f"{url}/strip.jpg"}} if layout else {})}
    except HTTPException as error:
        if entry["status"] == "uploading":
            entry["status"] = previous if error.status_code in (400, 413) else "failed"
        raise
    finally:
        source.unlink(missing_ok=True)


def _ready(room: str, take: str):
    state = rooms.get(room)
    entry = takes(state).get(take) if state and TAKE.fullmatch(take) else None
    if not entry or entry["status"] != "ready":
        raise HTTPException(404)
    return entry


@router.get("/projection/recordings/{room}/{take}")
async def download_recording(room: str, take: str):
    _ready(room, take)
    path = RECORDINGS / f"{take}.mp4"
    if not path.exists():
        raise HTTPException(404)
    return FileResponse(path, media_type="video/mp4")


@router.get("/projection/recordings/{room}/{take}/strip.jpg")
async def download_strip(room: str, take: str):
    if not _ready(room, take).get("strip"):
        raise HTTPException(404)
    path = RECORDINGS / f"{take}.jpg"
    if not path.exists():
        raise HTTPException(404)
    return FileResponse(path, media_type="image/jpeg")


async def handle_record_message(
    ws: WebSocket, state: dict, room: str, role: str, data: dict
) -> bool:
    held = takes(state)
    if role == "publish" and data.get("type") == "record_command":
        action = data.get("action")
        if action == "start" and state.get("camera") and not state.get("take"):
            if not _room_for(state):
                await ws.send_text(json.dumps({"type": "record_event", "state": "error",
                    "message": "Too many videos are still being saved. Wait a moment, then record again."}))
                return True
            take = uuid.uuid4().hex
            held[take] = {"status": "recording", "created": time.monotonic()}
            state["take"] = take
            await state["camera"].send_text(json.dumps({"type": "record_command", "action": action, "take": take}))
        elif action == "stop" and state.get("camera") and state.get("take"):
            await state["camera"].send_text(
                json.dumps({"type": "record_command", "action": action, "take": state["take"]})
            )
        else:
            await ws.send_text(
                json.dumps(
                    {"type": "record_event", "state": "error", "message": "Webcam is not ready."}
                )
            )
        return True
    if role == "camera" and data.get("type") == "record_event":
        take, kind = data.get("take"), data.get("state")
        entry = held.get(take) if isinstance(take, str) else None
        if not entry or kind not in ("started", "stopped", "saved", "error"):
            return True
        if kind in ("stopped", "error") and state.get("take") == take:
            state["take"] = None  # the camera is free for the next take
        if kind == "stopped" and entry["status"] == "recording":
            entry["status"] = "stopped"
        event = {"type": "record_event", "state": kind, "take": take}
        if kind == "stopped" and valid_motion_windows(data.get("motionWindows")):
            event["motionWindows"] = data["motionWindows"]
        if kind == "saved":
            if entry["status"] != "ready":
                event = {"type": "record_event", "state": "error", "take": take, "message": "Video conversion did not finish."}
            else:
                event["url"] = _url(room, take)
                if entry.get("strip"):
                    event["strip"] = {**entry["strip"], "url": f"{_url(room, take)}/strip.jpg"}
        if kind == "error":
            event["message"] = str(data.get("message", "Recording failed"))[:200]
            if entry["status"] != "ready":
                entry["status"] = "failed"
        if state.get("publisher"):
            await state["publisher"].send_text(json.dumps(event))
        return True
    if role == "publish" and data.get("type") == "record_release":
        take = data.get("take")
        if take is None:  # older app: release everything that is not recording
            for name in [t for t in held if t != state.get("take")]:
                remove_files(name)
                held.pop(name, None)
        elif isinstance(take, str) and take in held and take != state.get("take"):
            remove_files(take)
            held.pop(take, None)
        return True
    return False
