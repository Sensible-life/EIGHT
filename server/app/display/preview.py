"""Ephemeral low-resolution framing preview, requested by the room's phone."""
import json
import time


async def handle_preview_message(ws, state, role, data):
    kind = data.get('type')
    if kind == 'preview_request':
        if role == 'publish' and state.get('publisher') is ws:
            enabled = data.get('enabled') is True
            state['preview_until'] = time.monotonic() + (3 if enabled else 0)
            if state.get('camera'):
                await state['camera'].send_text(json.dumps({'type': kind, 'enabled': enabled}))
        return True
    if kind != 'camera_preview':
        return False
    now, image = time.monotonic(), data.get('image')
    if (role == 'camera' and state.get('camera') is ws and state.get('publisher')
            and now < state.get('preview_until', 0)
            and now - state.get('preview_at', 0) >= .8
            and isinstance(image, str) and len(image) < 65000
            and image.startswith('data:image/jpeg;base64,')):
        state['preview_at'] = now
        await state['publisher'].send_text(json.dumps({'type': kind, 'image': image}))
    return True
