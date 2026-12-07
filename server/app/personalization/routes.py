"""Read-only local fixture catalog + explicit, room-scoped debug selection."""
import json
import asyncio
import time
from pathlib import Path
from functools import lru_cache
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from .seed import ROOT, PERSONAS
from .history import candidates, PARTS, LAYERS, ALIASES
from ..display.state import ROOM, rooms

router = APIRouter(prefix='/debug/personas', tags=['debug'])
IDS = {p[0] for p in PERSONAS}


@lru_cache(maxsize=24)
def _read(path: str, revision: int):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def profile_by_id(persona):
    if persona not in IDS: raise HTTPException(404, 'Unknown test profile')
    path = ROOT / persona / 'profile.json'
    if not path.is_file(): raise HTTPException(404, 'Run: python -m app.personalization.seed')
    try:
        return _read(str(path), path.stat().st_mtime_ns)
    except (OSError, ValueError):
        raise HTTPException(503, 'Test history is unreadable; regenerate its profile summary')


def selected_profile(state):
    value = state.get('debug_persona')
    if not value: return None
    try: return profile_by_id(value)
    except HTTPException: return None


def room_state(room):
    if not ROOM.fullmatch(room): raise HTTPException(400, 'Invalid room')
    state = rooms.get(room)
    if state is None: raise HTTPException(409, 'Connect the display before applying a test profile')
    return state


@router.get('')
def catalog():
    path = ROOT / 'manifest.json'
    return json.loads(path.read_text()) if path.is_file() else {'schemaVersion': 1, 'synthetic': True, 'profiles': []}


@router.get('/profiles/{persona}')
def read_profile(persona: str):
    return profile_by_id(persona)


class Selection(BaseModel):
    profileId: str | None = Field(default=None, max_length=64)


@router.get('/rooms/{room}')
def get_selection(room: str):
    state = room_state(room)
    profile = selected_profile(state)
    return {'profileId': profile['id'] if profile else None, 'synthetic': bool(profile)}


@router.put('/rooms/{room}')
async def select_profile(room: str, body: Selection):
    state = room_state(room)
    profile = profile_by_id(body.profileId) if body.profileId else None
    state['debug_persona'] = profile['id'] if profile else None
    # Do not keep an already offered idea backed by a different persona.
    manual = state.get('manual_intervention')
    if manual: manual.pending = None
    guide = state.get('guide')
    if guide: guide.pending = None
    if manual:
        encoded = json.dumps(manual.packet(time.monotonic()))
        recipients = list(state.get('viewers', ()))
        if state.get('publisher'): recipients.append(state['publisher'])
        await asyncio.gather(*(ws.send_text(encoded) for ws in recipients), return_exceptions=True)
    return {'profileId': state['debug_persona'], 'synthetic': bool(profile)}


class Preview(BaseModel):
    projectUsage: dict[str, float] | None = None
    layerFocusShares: dict[str, float] | None = None
    availableLayers: list[str] = Field(default_factory=list, max_length=32)


@router.post('/profiles/{persona}/preview')
def preview(persona: str, body: Preview):
    import math
    for value, allowed in ((body.projectUsage, PARTS[:4]), (body.layerFocusShares, (*LAYERS, *ALIASES))):
        if value is not None and (len(value) > 32 or any(k not in allowed or not math.isfinite(v) or not 0 <= v <= 1 for k, v in value.items())
                                  or sum(value.values()) > 1.001):
            raise HTTPException(422, 'Expected bounded shares with total ≤ 1')
    if any(k not in (*LAYERS, *ALIASES) for k in body.availableLayers): raise HTTPException(422, 'Unknown layer')
    profile = profile_by_id(persona)
    return {'synthetic': True, 'profileId': persona, 'contextSource': 'explicit_debug_preview',
            'candidates': candidates(profile, body.projectUsage, body.layerFocusShares, body.availableLayers),
            'missing': [name for name, value in (('projectMovement', body.projectUsage), ('projectLayerFocus', body.layerFocusShares)) if not value],
            'note': 'Diagnostic ranking, not a calibrated model or an intervention trigger.'}
