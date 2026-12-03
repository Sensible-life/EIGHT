import json
import unittest
from unittest.mock import AsyncMock, patch
from app.display.preview import handle_preview_message


class PreviewTests(unittest.IsolatedAsyncioTestCase):
    async def test_preview_requires_phone_request_and_expires(self):
        phone, camera = AsyncMock(), AsyncMock()
        state = {'publisher': phone, 'camera': camera}
        packet = {'type': 'camera_preview', 'image': 'data:image/jpeg;base64,YQ=='}
        with patch('app.display.preview.time.monotonic', return_value=100):
            await handle_preview_message(camera, state, 'camera', packet)
            phone.send_text.assert_not_called()
            await handle_preview_message(phone, state, 'publish', {'type':'preview_request','enabled':True})
            await handle_preview_message(camera, state, 'camera', packet)
            self.assertEqual(json.loads(phone.send_text.call_args.args[0]), packet)
            await handle_preview_message(camera, state, 'camera', packet)
            self.assertEqual(phone.send_text.call_count, 1, 'rate limited')
        with patch('app.display.preview.time.monotonic', return_value=104):
            await handle_preview_message(camera, state, 'camera', packet)
            self.assertEqual(phone.send_text.call_count, 1, 'lease expired')

    async def test_only_room_peers_and_bounded_jpeg(self):
        phone, camera, other = AsyncMock(), AsyncMock(), AsyncMock()
        state = {'publisher':phone, 'camera':camera, 'preview_until':1e20}
        for peer, role, image in [(other,'camera','data:image/jpeg;base64,YQ=='),(camera,'view','data:image/jpeg;base64,YQ=='),(camera,'camera','https://other'),(camera,'camera','data:image/jpeg;base64,'+'x'*65000)]:
            await handle_preview_message(peer,state,role,{'type':'camera_preview','image':image})
        phone.send_text.assert_not_called()
        await handle_preview_message(other,state,'publish',{'type':'preview_request','enabled':True})
        camera.send_text.assert_not_called()
        self.assertFalse(await handle_preview_message(camera,state,'camera',{'type':'record_event'}))
