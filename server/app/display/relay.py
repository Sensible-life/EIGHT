"""WebSocket lifecycle, role routing and agent-response forwarding."""

import asyncio
import json
import time
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from ..display_agent import MovementGuide
from .state import ROOM, DEMO_ROOM, RECORDINGS, rooms
from .protocol import parse_movement, parse_parts, parse_space, parse_body, parse_targets
from .recordings import handle_record_message
from .observations import publish_observation
from .interventions import handle_intervention_message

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
    if (role == "publish" and state["publisher"] is not None) or (
        role == "camera" and state["camera"] is not None
    ):
        await ws.close(code=1008)
        return
    if role == "publish":
        state["publisher"] = ws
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
    elif (
        role == "camera"
    ):  # a webcam display page (/display?room=) reading the dancer for the phone's session
        state["camera"] = ws
    else:
        state["viewers"].add(ws)
        if (
            state["last"] is not None
            and state["last_at"] is not None
            and time.monotonic() - state["last_at"] < 3
        ):
            await ws.send_text(state["last"])
        manual = state.get("manual_intervention")
        if manual:
            await ws.send_text(json.dumps(manual.packet(time.monotonic())))
    try:
        while True:
            raw = await ws.receive_text()
            if len(raw) > 4096:
                continue
            try:
                data = json.loads(raw)
                if not isinstance(data, dict):
                    continue
                if await handle_intervention_message(state, role, data):
                    continue
                if await handle_record_message(ws, state, room, role, data):
                    continue
                if role == "camera":  # kept until the phone's next packet carries it to the viewers
                    cam = {"at": time.monotonic(), "answering": data.get("answering") is True}
                    for key, check in (
                        ("movement", parse_movement),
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
        if role == "publish":
            take = state.pop("take", None)
            if take:
                (RECORDINGS / f"{take}.mp4").unlink(missing_ok=True)
            state["publisher"] = None
            state["last"] = None
            state["last_at"] = None
            state["guide"] = None
        elif role == "camera":
            if state.get("take") and publisher:
                disconnect_notice = json.dumps(
                    {"type": "record_event", "state": "error", "message": "Webcam disconnected."}
                )
                state["take"] = None
            state["camera"] = None
            state["cam"] = None
        else:
            state["viewers"].discard(ws)
        if state["publisher"] is None and state["camera"] is None and not state["viewers"]:
            rooms.pop(room, None)
        if role == "publish":
            await broadcast(state, '{"active":false,"cells":[]}')
        elif disconnect_notice:
            await asyncio.gather(publisher.send_text(disconnect_notice), return_exceptions=True)
