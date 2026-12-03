"""Opt-in, bounded playback diagnostics; never send files, audio or API credentials."""
import asyncio
import json
import math
import re
import time


def number(value, low=0, high=86400):
    return type(value) in (int, float) and math.isfinite(value) and low <= value <= high


def parse_debug(value):
    if not isinstance(value, dict) or value.get("version") != 1:
        return None
    job = value.get("jobId")
    if not isinstance(job, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,80}", job):
        return None
    if not number(value.get("master"), 0, 1) or not number(value.get("listened"), 0, 1e8):
        return None
    mix = value.get("mix")
    if not isinstance(mix, dict) or len(mix) > 32:
        return None
    for name, layer in mix.items():
        if not isinstance(name, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", name) or not isinstance(layer, dict):
            return None
        if not number(layer.get("volume"), 0, 1) or any(type(layer.get(k)) is not bool for k in ("muted", "solo")):
            return None

    def seconds(values):
        return isinstance(values, dict) and len(values) <= 32 and all(k in mix and number(v, 0, 1e8) for k, v in values.items())

    if not seconds(value.get("layerSeconds")):
        return None
    sound = value.get("layerSound")
    if sound is not None and (not isinstance(sound, dict) or any(not seconds(sound.get(k)) for k in ("activeSeconds", "observedSeconds"))):
        return None
    for field, low, high in (("tempo", 1, 1000), ("count", 1, 8), ("eight", -10000, 100000)):
        if value.get(field) is not None and not number(value[field], low, high):
            return None
    if any(not number(value.get(k), 0, 1e8) for k in ("movementSamples", "mixEvents")):
        return None
    # Allowlist, with no opaque caller-provided objects.
    return {"version": 1, "jobId": job, **{k: value.get(k) for k in ("tempo", "count", "eight", "master", "listened", "movementSamples", "mixEvents")},
            "mix": {name: {k: layer[k] for k in ("volume", "muted", "solo")} for name, layer in mix.items()},
            "layerSeconds": value["layerSeconds"], "layerSound": None if sound is None else {k: sound[k] for k in ("activeSeconds", "observedSeconds")}}


async def request_debug(state):
    publisher = state.get("publisher")
    if publisher:
        await asyncio.gather(publisher.send_text(json.dumps({"type": "debug_request", "enabled": bool(state.get("debuggers"))})), return_exceptions=True)


async def handle_debug_message(ws, state, role, data):
    if data.get("type") != "debug_enabled":
        return False
    if role == "view" and type(data.get("enabled")) is bool:
        watchers = state.setdefault("debuggers", set())
        if data["enabled"]:
            watchers.add(ws)
        else:
            watchers.discard(ws)
        await request_debug(state)
        if data["enabled"] and state.get("last_debug"):
            await ws.send_text(state["last_debug"])
    return True


async def publish_debug(state, context, phone, cam, now):
    if not state.get("debuggers"):
        return
    checked = parse_debug(context.get("debug"))
    if checked is not None:
        state["playback_debug"] = checked
        state["playback_debug_at"] = now
    packet = {"type": "analysis_debug", "at": round(time.time() * 1000), "phone": phone,
              "playback": state.get("playback_debug"),
              "playbackAgeMs": round((now - state["playback_debug_at"]) * 1000) if "playback_debug_at" in state else None,
              "webcamRecording": cam.get("recording") is True if cam else False,
              "recordedSample": state.get("last_analysis_sample")}
    encoded = json.dumps(packet, allow_nan=False)
    state["last_debug"] = encoded
    await asyncio.gather(*(v.send_text(encoded) for v in list(state["debuggers"])), return_exceptions=True)
