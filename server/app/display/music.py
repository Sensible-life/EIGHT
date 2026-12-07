"""The phone's music layers for the display's panel: checked, kept per room and passed to every display page.

The phone sends `music` when its mix changes and `music_check` every 2 s (its rev and a digest of what it last
sent). The server and each display compare that with what they hold and ask again (`music_resend`) when it differs,
so a dropped or rejected message shows up instead of leaving the panel quietly wrong.
"""

import asyncio
import json
import logging
import math
import re
import time
import unicodedata

log = logging.getLogger(__name__)
SONG = re.compile(r"[A-Za-z0-9_-]{1,80}")
CLEARED = json.dumps({"type": "music", "rev": 0, "song": None})
RESEND = json.dumps({"type": "music_resend"})


def music_digest(state: dict | None) -> str:
    """FNV-1a (32-bit) of the mix the panel shows; the phone (musicLink.ts) and display (music-data.js) agree."""
    if not state or state.get("song") is None:
        text = "\x1f".join(("", "", "0"))
    else:
        text = "\x1f".join((state["song"], state["title"], str(state["master"]))) + "".join(
            "\x1e" + "\x1f".join((l["stem"], str(l["volume"]), "1" if l["muted"] else "0", "1" if l["solo"] else "0"))
            for l in state["layers"]
        )
    h = 0x811C9DC5
    for byte in text.encode("utf-8"):
        h = ((h ^ byte) * 0x01000193) & 0xFFFFFFFF
    return f"{h:08x}"


def _int(value, low, high):
    return type(value) is int and low <= value <= high


def _seconds(value):
    return type(value) in (int, float) and math.isfinite(value) and 0 <= value <= 86400


def _stem(value):
    # Imported layers are named after their files, so any text passes except control characters (the digest's separators).
    return isinstance(value, str) and 1 <= len(value) <= 255 and not any(unicodedata.category(ch) == "Cc" for ch in value)


def _layer(value):
    return (
        isinstance(value, dict)
        and _stem(value.get("stem"))
        and _int(value.get("volume"), 0, 150)
        and type(value.get("muted")) is bool
        and type(value.get("solo")) is bool
    )


def parse_music(value: dict) -> tuple[dict | None, str | None]:
    """The message with its known keys only, or (None, the first field that failed)."""
    if not _int(value.get("rev"), 0, 2**31):
        return None, "rev"
    song = value.get("song")
    if song is None:
        return {"type": "music", "rev": value["rev"], "song": None}, None
    if not isinstance(song, str) or not SONG.fullmatch(song):
        return None, "song"
    if not isinstance(value.get("title"), str) or len(value["title"]) > 100:
        return None, "title"
    if type(value.get("playing")) is not bool:
        return None, "playing"
    for key in ("position", "duration"):
        if not _seconds(value.get(key)):
            return None, key
    if not _int(value.get("master"), 0, 100):
        return None, "master"
    layers = value.get("layers")
    if (
        not isinstance(layers, list)
        or len(layers) > 16
        or not all(_layer(l) for l in layers)
        or len({l["stem"] for l in layers}) != len(layers)
    ):
        return None, "layers"
    return {
        "type": "music",
        **{k: value[k] for k in ("rev", "song", "title", "playing", "position", "duration", "master")},
        "layers": [{k: l[k] for k in ("stem", "volume", "muted", "solo")} for l in layers],
    }, None


def parse_music_check(value: dict) -> dict | None:
    song, digest = value.get("song"), value.get("digest")
    if not _int(value.get("rev"), 0, 2**31) or not (song is None or (isinstance(song, str) and SONG.fullmatch(song))):
        return None
    if not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{8}", digest):
        return None
    return {"type": "music_check", "rev": value["rev"], "song": song, "digest": digest}


async def _to_viewers(state: dict, packet: str):
    await asyncio.gather(*(v.send_text(packet) for v in list(state["viewers"])), return_exceptions=True)


def _log_rejected(state: dict, reason: str):
    logged = state.setdefault("music_logged", {})
    now = time.monotonic()
    if now - logged.get(reason, -math.inf) >= 30:
        logged[reason] = now
        log.warning("music rejected: %s", reason)


async def handle_music_message(ws, state: dict, role: str, data: dict) -> bool:
    kind = data.get("type")
    if kind not in ("music", "music_check", "music_resend"):
        return False
    if kind == "music_resend":
        if role == "view":
            await send_music(ws, state)
        return True
    if role != "publish" or state.get("publisher") is not ws:
        return True
    if kind == "music":
        music, reason = parse_music(data)
        if music is None:
            state["music_rejected"] = reason
            _log_rejected(state, reason)
            held = state.get("music")
            if held is not None and held["song"] != data.get("song"):
                # another song: the panel must not keep the last one's layers up as if they were playing
                state.pop("music", None)
                state.pop("music_json", None)
                await _to_viewers(state, CLEARED)
            return True
        state["music"], state["music_json"], state["music_rejected"] = music, json.dumps(music), None
        await _to_viewers(state, state["music_json"])
        return True
    check = parse_music_check(data)
    if check is None:
        return True
    held = state.get("music")
    same = held is not None and held["rev"] == check["rev"] and music_digest(held) == check["digest"]
    rejected = state.get("music_rejected")
    check["server"] = "ok" if same else f"rejected: {rejected}" if rejected else "behind"
    now = time.monotonic()
    if not same and now - state.get("music_resend_at", -math.inf) >= 2:
        state["music_resend_at"] = now
        await asyncio.gather(ws.send_text(RESEND), return_exceptions=True)
    await _to_viewers(state, json.dumps(check))
    return True


async def send_music(ws, state: dict) -> None:
    if state.get("music_json"):
        await asyncio.gather(ws.send_text(state["music_json"]), return_exceptions=True)


async def clear_music(state: dict) -> None:
    for key in ("music", "music_json", "music_rejected", "music_resend_at"):
        state.pop(key, None)
    await _to_viewers(state, CLEARED)
