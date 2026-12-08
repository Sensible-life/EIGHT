"""The character's suggestion read aloud on the display computer (ElevenLabs text to speech).

The display asks for the suggestion it is showing; only the room's current suggestion is read, at most two texts per
proposal (an English and a Korean display), and each sound is kept on disk so the same sentence costs nothing again.
The API key stays on this server: it is never put in a response, an error or the status.
"""
import hashlib
import os
import threading
import time
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

from ..config import DATA_DIR, SERVER_ROOT
from .state import ROOM, rooms

router = APIRouter()

# George (the sample voice) on v4 turbo; ELEVENLABS_VOICE_ID / ELEVENLABS_MODEL_ID in server/.env change them.
DEFAULT_VOICE = "JBFqnCBsd6RMkjVDRZzb"
DEFAULT_MODEL = "eleven_v4_turbo"
CACHE = DATA_DIR / "speech-cache"
KEEP = 300  # sounds kept; the least recently used go first
MAX_TEXT = 200
TEXTS_PER_PROPOSAL = 2
TIMEOUT_S = 10

# shown in the debug view: the last call's charged characters and ids (ElevenLabs response headers), or what failed
status = {"lastError": None, "lastCost": None, "lastRequestId": None, "lastTraceId": None, "lastAt": None}
_lock = threading.Lock()  # one sound made at a time; a second request for the same text then finds it on disk


def _file_values(path: Path) -> dict:
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return {}
    values = {}
    for line in lines:
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            name, value = line.split("=", 1)
            values[name.strip()] = value.strip().strip("\"'")
    return values


def settings(env_file: Path = SERVER_ROOT / ".env") -> dict:
    """The environment first (run.sh loads server/.env into it), then server/.env itself, read on every request: a key
    added while the server runs is used at once, and a server not started by run.sh (Windows) finds it too."""
    file = _file_values(Path(env_file))

    def get(name):
        return (os.environ.get(name) or file.get(name) or "").strip()

    return {
        "key": get("ELEVENLABS_API_KEY"),
        "voice": get("ELEVENLABS_VOICE_ID") or DEFAULT_VOICE,
        "model": get("ELEVENLABS_MODEL_ID") or DEFAULT_MODEL,
    }


_clients: dict = {}
_warm = {"started": False}


def _client(key: str):
    """One client per key, kept: its open connection makes later sentences about 1 s instead of 6-9 s cold."""
    from elevenlabs.client import ElevenLabs  # here: a server without the package still starts (the voice says so)

    if key not in _clients:
        _clients.clear()
        _clients[key] = ElevenLabs(api_key=key, timeout=TIMEOUT_S)
    return _clients[key]


def warm() -> None:
    """Load the library and open the connection before the first suggestion (the display asks when it opens)."""
    try:
        key = settings()["key"]
        if key:
            _client(key).models.list()
    except Exception:
        pass


def synthesize(text: str, voice: str, model: str, key: str) -> tuple[bytes, dict]:
    """One sentence from ElevenLabs as mp3, with the response's character cost and ids."""
    with _client(key).text_to_speech.with_raw_response.convert(
        voice_id=voice, text=text, model_id=model, output_format="mp3_44100_128"
    ) as response:
        audio = b"".join(response.data)
        headers = response.headers
    if not audio:
        raise ValueError("empty audio")
    return audio, {
        "cost": headers.get("character-cost"),
        "requestId": headers.get("request-id"),
        "traceId": headers.get("x-trace-id"),
    }


def _prune() -> None:
    files = sorted(CACHE.glob("*.mp3"), key=lambda f: f.stat().st_mtime)
    for old in files[: max(0, len(files) - KEEP)]:
        old.unlink(missing_ok=True)


def _audio(text: str, config: dict) -> Path:
    name = hashlib.sha256(f"{config['voice']}\n{config['model']}\n{text}".encode()).hexdigest()[:32]
    path = CACHE / f"{name}.mp3"
    with _lock:
        if path.exists():
            os.utime(path)  # used again: kept longer
            return path
        audio, meta = synthesize(text, config["voice"], config["model"], config["key"])
        CACHE.mkdir(parents=True, exist_ok=True)
        part = path.with_suffix(".part")
        part.write_bytes(audio)
        part.replace(path)
        status.update(lastError=None, lastCost=meta.get("cost"), lastRequestId=meta.get("requestId"),
                      lastTraceId=meta.get("traceId"), lastAt=round(time.time() * 1000))
        _prune()
    return path


def _suggestions(state: dict):
    """The room's current suggestion: from the button / user-test flow, or from the automatic guide."""
    for holder in (state.get("manual_intervention"), state.get("guide")):
        pending = getattr(holder, "pending", None)
        if isinstance(pending, dict) and pending.get("kind") == "suggestion":
            yield pending


@router.get("/projection/speech/status")
def speech_status():
    if not _warm["started"]:
        _warm["started"] = True
        threading.Thread(target=warm, daemon=True).start()
    config = settings()
    return {"configured": bool(config["key"]), "voice": config["voice"], "model": config["model"], **status}


@router.post("/projection/speech/{room}")
async def speak(room: str, request: Request):
    state = rooms.get(room) if ROOM.fullmatch(room) else None
    if not state:
        raise HTTPException(404, "Session unavailable")
    try:
        body = await request.json()
    except ValueError:
        raise HTTPException(400, "Invalid request")
    proposal = body.get("proposalId") if isinstance(body, dict) else None
    text = body.get("text") if isinstance(body, dict) else None
    if (not isinstance(proposal, str) or not 0 < len(proposal) <= 64 or not isinstance(text, str)
            or not text.strip() or len(text) > MAX_TEXT):
        raise HTTPException(400, "Invalid request")
    text = " ".join(text.split())
    if not any(p.get("id") == proposal for p in _suggestions(state)):
        raise HTTPException(409, "Not the current suggestion")
    config = settings()
    if not config["key"]:
        raise HTTPException(503, "voice not configured")
    said = state.get("speech")
    if not said or said["proposal"] != proposal:
        said = state["speech"] = {"proposal": proposal, "texts": set()}
    if text not in said["texts"] and len(said["texts"]) >= TEXTS_PER_PROPOSAL:
        raise HTTPException(429, "This suggestion has been read enough")
    said["texts"].add(text)
    try:
        path = await run_in_threadpool(_audio, text, config)
    except Exception as error:  # the key may sit in an SDK message: keep only the kind of failure
        said["texts"].discard(text)
        code = getattr(error, "status_code", None)
        status["lastError"] = f"{type(error).__name__}{f' {code}' if code else ''}"
        raise HTTPException(503, "voice unavailable")
    return FileResponse(path, media_type="audio/mpeg", headers={"Cache-Control": "no-store"})
