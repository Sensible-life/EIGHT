"""Merge the current webcam reading with phone context and update the movement guide."""

import asyncio
import json
import math
import time
from ..display_agent import Observation
from ..personalization.routes import selected_profile
from .diagnostics import publish_debug
from .eligibility import evaluate, parse_attempts
from .study import observe_study
from .movement_facts import remember as remember_movement
from .genre import live as genre_live
from .protocol import (
    is_fraction,
    parse_body,
    parse_targets,
    parse_movement,
    parse_parts,
    parse_space,
    parse_usage_history,
    parse_movement_history,
    parse_repetition,
    summarize_repetition,
)


def phone_clock(context: dict):
    """The phone's clock (ms) when it sent the packet. Its take times come from the same clock, so time since
    the last take does not depend on the phone and this computer agreeing on the time."""
    value = context.get("clock")
    return float(value) if type(value) in (int, float) and math.isfinite(value) and 0 < value <= 1e15 else None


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
        data = {**data, **{k: cam[k] for k in ("movement", "parts", "space", "movementHistory", "repetition") if k in cam}}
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
    rate = context.get("rate")
    rate = float(rate) if type(rate) in (int, float) and math.isfinite(rate) and 0.5 <= rate <= 1.5 else None
    windows = context.get("beatWindows")
    if not isinstance(windows, list) or len(windows) > 4 or any(
        not isinstance(w, dict) or not {"start", "end"} <= set(w) or set(w) - {"start", "end", "beats"}
        or any(type(w[k]) not in (int, float) or not math.isfinite(w[k]) for k in ("start", "end"))
        or not 0 <= w["start"] < w["end"] <= 86400
        or ("beats" in w and (not isinstance(w["beats"], list) or len(w["beats"]) != 5
            or any(type(v) not in (int, float) or not math.isfinite(v) for v in w["beats"])
            or w["beats"][0] != w["start"] or w["beats"][-1] != w["end"]
            or any(a >= b for a, b in zip(w["beats"], w["beats"][1:])))) for w in windows
    ):
        windows = []
    packet = {"cells": cells, "active": active, "calibrated": data.get("calibrated") is True}
    historical_profile = selected_profile(state)
    if 'debug_persona' in state:
        packet['historySource'] = {'synthetic': bool(historical_profile), 'profileId': historical_profile['id'] if historical_profile else None}
    if "timelineUsage" in context:
        value = context.get("timelineUsage")
        parsed = None
        if isinstance(value, dict) and set(value) == {"clipCount", "sampleCount", "shares"}:
            count, samples = value["clipCount"], value["sampleCount"]
            shares = parse_usage_history(value["shares"])
            if (type(count) is int and 1 <= count <= 1000 and type(samples) is int and 1 <= samples <= 1000000
                    and shares and set(shares) <= {"arm_l", "arm_r", "leg_l", "leg_r"} and abs(sum(shares.values()) - 1) <= .02):
                parsed = {"clipCount": count, "sampleCount": samples, "shares": shares}
        packet["timelineUsage"] = parsed
    if "latestTakeUsage" in context:
        value = context.get("latestTakeUsage")
        parsed = None
        if isinstance(value, dict) and set(value) == {"createdAt", "sampleCount", "shares"}:
            created, count = value["createdAt"], value["sampleCount"]
            shares = parse_usage_history(value["shares"])
            if (type(created) in (int, float) and math.isfinite(created) and 0 <= created <= 1e15
                    and type(count) is int and 1 <= count <= 1000 and shares
                    and set(shares) <= {"arm_l", "arm_r", "leg_l", "leg_r"} and abs(sum(shares.values()) - 1) <= .02):
                parsed = {"createdAt": created, "sampleCount": count, "shares": shares}
        packet["latestTakeUsage"] = parsed
    if "projectRecordedUsage" in context:
        project_recorded = parse_usage_history(context.get("projectRecordedUsage"))
        if project_recorded and (set(project_recorded) != {"arm_l", "arm_r", "leg_l", "leg_r"} or abs(sum(project_recorded.values()) - 1) > .02):
            project_recorded = None
        packet["projectRecordedUsage"] = project_recorded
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
    history = parse_movement_history(data.get("movementHistory")) if active else None
    if history is not None:
        packet["movementHistory"] = history
    repetition = parse_repetition(data.get("repetition")) if active else None
    if repetition is not None:
        packet["repetition"] = repetition
    repeat_evidence = summarize_repetition(repetition)
    if repeat_evidence is not None:
        packet["repetitionSummary"] = repeat_evidence
    attempts = parse_attempts(context.get("interventionAttempts"))
    if "interventionAttempts" in context:
        packet["interventionEligibility"] = evaluate(state.setdefault("eligibility_debug", {}), attempts=attempts,
            recording=recording or bool(cam and cam.get("recording")), camera_fresh=bool(cam and active),
            movement=movement, now=now, wall_ms=phone_clock(context), timeline_repetition=state.get("timeline_repetition"))
        if attempts is None:
            packet["interventionEligibility"]["attemptsStatus"] = "invalid"
    if recording:
        packet["recording"] = True
    phone = {"position": pos, "playing": context.get("playing") is True, "recording": recording,
             "rate": rate, "loop": loop, "beatWindows": windows}
    if state["camera"] is not None:  # the phone's music clock, for the webcam page's beat timing
        note = json.dumps(
            {
                "phone": phone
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
            project_usage=((packet.get('timelineUsage') or {}).get('shares') if historical_profile else None) or parse_usage_history(context.get("projectUsage")),
            overall_usage=parse_usage_history(context.get("overallUsage")),
            webcam=webcam,
            explored=tuple(explored),
            answering=answering,
            movement=movement,
            parts=packet.get("parts"),
            space=packet.get("space"),
            repetition=repeat_evidence,
            historical_profile=historical_profile,
        ),
        now,
    )
    if body is not None:
        packet["agent"] = agent
    remember_movement(state, packet, now)  # the last 90 s of dancing, for genre suggestions (movement_facts.py)
    packet["movementWords"] = genre_live(state, now)  # the debug view's live words (genre.py)
    await observe_study(state, packet, context, attempts,
                        recording or bool(cam and cam.get('recording')) or bool(state.get('take')),
                        now, phone_clock(context), camera_fresh=bool(cam and active))
    previous_agent = json.loads(state["last"]).get("agent") if state["last"] else None
    state["last"] = json.dumps(packet, allow_nan=False)
    # Send compact observed movement to the phone at most once per second. It is
    # deliberately marked approximate: pose windows and the phone clock are not synchronized.
    sample_at = state.get("analysis_sample_at", 0.0)
    if cam and cam.get("recording") and recording and history and pos is not None and context.get("playing") is True and now - sample_at >= 1:
        motion = history.get("motion", {})
        speeds = motion.get("partSpeeds", {}) if isinstance(motion, dict) else {}
        if isinstance(speeds, dict) and isinstance(motion.get("speed"), (int, float)):
            state["analysis_sample_at"] = now
            sample = {"type": "analysis_sample", "at": round(time.time() * 1000),
                "position": pos, "recording": recording, "speed": motion["speed"],
                "extent": motion.get("extent"), "parts": speeds, "alignment": "approximate"}
            state["last_analysis_sample"] = sample
            await ws.send_text(json.dumps(sample, allow_nan=False))
    await publish_debug(state, context, phone, cam, now)
    if packet.get("agent") != previous_agent:
        await ws.send_text(state["last"])
    return True
