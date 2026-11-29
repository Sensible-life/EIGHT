"""Merge the current webcam reading with phone context and update the movement guide."""

import asyncio
import json
import math
import time
from ..display_agent import Observation
from .protocol import (
    is_fraction,
    parse_body,
    parse_targets,
    parse_movement,
    parse_parts,
    parse_space,
    parse_usage_history,
)


async def publish_observation(ws, state: dict, data: dict) -> bool:
    cells = data["cells"]
    if not isinstance(cells, list) or len(cells) != 64 or any(not is_fraction(x) for x in cells):
        return False
    now = time.monotonic()
    guide = state["guide"]
    if state["last_at"] is not None and now - state["last_at"] >= 3:
        guide.observe(Observation(active=False), now)
    state["last_at"] = now
    active = data.get("active") is True
    recording = data.get("recording") is True
    body = parse_body(data.get("body")) if active else None
    explored = (parse_targets(data.get("explored")) or []) if active else []
    answering = active and data.get("answering") is True
    cam = state["cam"] if state["cam"] and now - state["cam"]["at"] < 3 else None
    if cam:  # the room's webcam sees the dancer: its reading stands in for the phone camera's
        active, body = True, cam.get("body") or body
        data = {**data, **{k: cam[k] for k in ("movement", "parts", "space") if k in cam}}
        explored, answering = cam.get("explored", []), cam["answering"]
    webcam = (
        cam is not None or data.get("source") == "webcam"
    )  # the guide's rules follow who reads the dancer
    context = data.get("context") if isinstance(data.get("context"), dict) else {}
    pos = context.get("position")
    pos = (
        float(pos)
        if type(pos) in (int, float) and math.isfinite(pos) and 0 <= pos <= 86400
        else None
    )
    rev = context.get("saveRevision")
    rev = rev if type(rev) is int and 0 <= rev <= 1000000 else None
    loop = context.get("loop")
    if isinstance(loop, dict):
        start, end = loop.get("start"), loop.get("end")
        if not (
            type(start) in (int, float)
            and type(end) in (int, float)
            and math.isfinite(start)
            and math.isfinite(end)
            and 0 <= start < end <= 86400
        ):
            loop = None
    else:
        loop = None
    packet = {"cells": cells, "active": active, "calibrated": data.get("calibrated") is True}
    if isinstance(data.get("missionTitle"), str) and 0 < len(data["missionTitle"]) <= 100:
        packet["missionTitle"] = data["missionTitle"]
    if body is not None:
        packet["body"] = body
    movement = parse_movement(data.get("movement")) if active else None
    if movement is not None:
        packet["movement"] = movement
    for key, check in (("parts", parse_parts), ("space", parse_space)):
        checked = check(data.get(key)) if active else None
        if checked is not None:
            packet[key] = checked
    if recording:
        packet["recording"] = True
    if state["camera"] is not None:  # the phone's music clock, for the webcam page's beat timing
        note = json.dumps(
            {
                "phone": {
                    "position": pos,
                    "playing": context.get("playing") is True,
                    "recording": recording,
                }
            }
        )
        await asyncio.gather(state["camera"].send_text(note), return_exceptions=True)
    agent = guide.observe(
        Observation(
            active=active and body is not None,
            upper=body["upper"] if body else None,
            lower=body["lower"] if body else None,
            underused=tuple(body["underused"]) if body else (),
            position=pos,
            loop_start=loop["start"] if loop else None,
            loop_end=loop["end"] if loop else None,
            save_revision=rev,
            playing=context.get("playing") if type(context.get("playing")) is bool else None,
            project_usage=parse_usage_history(context.get("projectUsage")),
            overall_usage=parse_usage_history(context.get("overallUsage")),
            webcam=webcam,
            explored=tuple(explored),
            answering=answering,
            movement=movement,
            parts=packet.get("parts"),
            space=packet.get("space"),
        ),
        now,
    )
    if body is not None:
        packet["agent"] = agent
    previous_agent = json.loads(state["last"]).get("agent") if state["last"] else None
    state["last"] = json.dumps(packet, allow_nan=False)
    if packet.get("agent") != previous_agent:
        await ws.send_text(state["last"])
    return True
