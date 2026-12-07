"""WebSocket lifecycle, role routing and agent-response forwarding."""

import asyncio
import json
import time
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from ..display_agent import MovementGuide
from .state import ROOM, DEMO_ROOM, rooms
from .protocol import parse_movement, parse_parts, parse_space, parse_body, parse_targets, parse_movement_history, parse_repetition
from .recordings import handle_record_message, release_all
from .eligibility import handle_timeline_repetition
from .observations import publish_observation
from .interventions import handle_intervention_message
from .preview import handle_preview_message
from .diagnostics import handle_debug_message, request_debug
from .music import handle_music_message, send_music, clear_music
from .layer_alignment import handle_layer_alignment
from .decision_context import handle_context
from .study import handle_study_message, snapshot as study_snapshot, active as study_active, clear_proposal as clear_study_proposal

router = APIRouter()


async def broadcast(state: dict, packet: str):
    await asyncio.gather(
        *(v.send_text(packet) for v in list(state["viewers"])), return_exceptions=True
    )


@router.websocket("/projection/ws/{room}/{role}")
async def relay(ws: WebSocket, room: str, role: str):
    if not ROOM.fullmatch(room) or role not in ("publish", "view", "camera"):
        await ws.close(code=1008)
        return
    await ws.accept()
    state = rooms.setdefault(
        room,
        {
            "publisher": None,
            "viewers": set(),
            "last": None,
            "last_at": None,
            "guide": None,
            "camera": None,
            "cam": None,
        },
    )
    if role == "camera" and state["camera"] is not None:
        await ws.close(code=1008)
        return
    if role == "publish":
        # A phone keeps one room across sessions (the display address stays the same), so a new connection
        # replaces one left behind by an app that was closed or reloaded before its socket ended. The old
        # connection's takes can no longer be downloaded. Take the slot first so the old cleanup leaves it alone.
        stale = state["publisher"]
        state["publisher"] = ws
        if stale is not None:
            release_all(state)
            state.pop("timeline_repetition", None)
            state.pop("layer_alignment", None)
            state.pop('decision_context', None)
            await clear_music(state)  # the new connection sends its own song
            await asyncio.gather(stale.close(code=1000), return_exceptions=True)
        # A demo page (?demo=1: its scripted dancer, read like a webcam) asks sooner, so its whole loop shows within a minute.
        state["demo"] = ws.query_params.get("demo") == "1" or room == DEMO_ROOM
        state["guide"] = (
            MovementGuide(
                warmup=5,
                persistence=2,
                cooldown=20,
                no_save_after=7,
                webcam_warmup=8,
                webcam_persistence=4,
                webcam_cooldown=20,
                webcam_target_cooldown=40,
            )
            if state["demo"]
            else MovementGuide()
        )
        manual = state.get("manual_intervention")
        if manual:
            await ws.send_text(json.dumps(manual.packet(time.monotonic())))
        if state.get("debuggers"):
            await request_debug(state)
    elif (
        role == "camera"
    ):  # a webcam display page (/display?room=) reading the dancer for the phone's session
        state["camera"] = ws
    else:
        state["viewers"].add(ws)
        if state.get("layer_alignment"):
            await ws.send_text(state["layer_alignment"])
        if (
            state["last"] is not None
            and state["last_at"] is not None
            and time.monotonic() - state["last_at"] < 3
        ):
            await ws.send_text(state["last"])
        manual = state.get("manual_intervention")
        if manual:
            await ws.send_text(json.dumps(manual.packet(time.monotonic())))
        await send_music(ws, state)
    if state.get('study'):
        await ws.send_text(json.dumps(study_snapshot(state)))
    if role == 'view' and state.get('last_decision'):
        await ws.send_text(json.dumps(state['last_decision']))
    try:
        while True:
            raw = await ws.receive_text()
            # A completed take may carry up to 160 four-count motion descriptors.
            if len(raw) > (256000 if role == 'camera' else 131072):
                continue
            try:
                data = json.loads(raw)
                if not isinstance(data, dict):
                    continue
                if role != 'camera' and len(raw) > 16384 and data.get('type') not in ('timeline_repetition', 'layer_alignment', 'decision_context'):
                    continue
                if data.get('type') != 'decision_context' and role != 'camera' and len(raw)>32768:
                    continue
                if handle_context(state, role, data):
                    continue
                if await handle_layer_alignment(state, role, data):
                    continue
                if await handle_preview_message(ws, state, role, data):
                    continue
                if await handle_debug_message(ws, state, role, data):
                    continue
                if await handle_music_message(ws, state, role, data):
                    continue
                if await handle_study_message(state, role, data):
                    continue
                if await handle_intervention_message(state, role, data):
                    continue
                if await handle_record_message(ws, state, room, role, data):
                    continue
                if handle_timeline_repetition(state, role, data):
                    continue
                if role == "camera":  # kept until the phone's next packet carries it to the viewers
                    cam = {"at": time.monotonic(), "answering": data.get("answering") is True,
                           "recording": data.get("recording") is True}
                    for key, check in (
                        ("movement", parse_movement),
                        ("movementHistory", parse_movement_history),
                        ("repetition", parse_repetition),
                        ("parts", parse_parts),
                        ("space", parse_space),
                        ("body", parse_body),
                        ("explored", parse_targets),
                    ):
                        checked = check(data.get(key))
                        if checked is not None:
                            cam[key] = checked
                    state["cam"] = cam if "movement" in cam or "body" in cam else None
                    continue
                if role == "view" or data.get("type") in ("agent_response", "agent_enabled"):
                    if (
                        state["publisher"] is None
                        or state["last"] is None
                        or state["guide"] is None
                        or state["last_at"] is None
                        or time.monotonic() - state["last_at"] >= 3
                    ):
                        continue
                    guide = state["guide"]
                    now = time.monotonic()
                    if data.get("type") == "agent_response":
                        if not isinstance(data.get("proposalId"), str) or not guide.respond(
                            data["proposalId"], data.get("choice"), now
                        ):
                            continue
                    elif data.get("type") == "agent_enabled" and type(data.get("enabled")) is bool:
                        guide.set_enabled(data["enabled"])
                    else:
                        continue
                    previous = json.loads(state["last"])
                    previous["agent"] = guide.public(
                        now, tracking=previous.get("active") is True and bool(previous.get("body"))
                    )
                    state["last"] = json.dumps(previous)
                    await broadcast(state, state["last"])
                    if state["publisher"] is not None:
                        await state["publisher"].send_text(state["last"])
                    continue
                if not await publish_observation(ws, state, data):
                    continue
            except (ValueError, TypeError, KeyError):
                continue
            await broadcast(state, state["last"])
    except WebSocketDisconnect:
        pass
    finally:
        # Detach synchronously before sending notifications: cancelling a closing socket
        # must not leave its camera/publisher reference in the registry.
        disconnect_notice = None
        publisher = state.get("publisher")
        current_publisher = role == "publish" and publisher is ws  # not one replaced by a newer connection
        if current_publisher:
            release_all(state)  # nobody is left to download the takes
            state.pop("timeline_repetition", None)
            state.pop("layer_alignment", None)
            state.pop('decision_context', None)
            state["publisher"] = None
            state["last"] = None
            state["last_at"] = None
            state["guide"] = None
            for key in ("last_debug", "playback_debug", "playback_debug_at", "last_analysis_sample"):
                state.pop(key, None)
        elif role == "camera":
            take = state.get("take")
            if take:  # the take being recorded is lost; earlier takes may still finish uploading
                state.setdefault("takes", {}).get(take, {})["status"] = "failed"
                state["take"] = None
                if publisher:
                    disconnect_notice = json.dumps(
                        {"type": "record_event", "state": "error", "take": take, "message": "Webcam disconnected."}
                    )
            state["camera"] = None
            state["cam"] = None
        else:
            state["viewers"].discard(ws)
            state.get("debuggers", set()).discard(ws)
        if state["publisher"] is None and state["camera"] is None and not state["viewers"]:
            rooms.pop(room, None)
        if current_publisher:
            await clear_music(state)
            if state.get('study'):
                clear_study_proposal(state, 'phone_disconnected')
                state['study']['status'] = 'Phone disconnected — waiting for a live session.'
                await broadcast(state, json.dumps(state['manual_intervention'].packet(time.monotonic())))
                await broadcast(state, json.dumps(study_snapshot(state)))
            await broadcast(state, '{"active":false,"cells":[]}')
        elif disconnect_notice:
            await asyncio.gather(publisher.send_text(disconnect_notice), return_exceptions=True)
        if role == "view":
            await request_debug(state)
