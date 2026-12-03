import unittest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.projection import router
from app.display.diagnostics import parse_debug

ROOM = '0123456789abcdef'
DEBUG = {'version': 1, 'jobId': 'song1', 'tempo': 120, 'count': 3, 'eight': 0,
         'master': .8, 'mix': {'bass': {'volume': .5, 'muted': False, 'solo': True}},
         'layerSeconds': {'bass': 10}, 'layerSound': {'activeSeconds': {'bass': 8}, 'observedSeconds': {'bass': 10}},
         'listened': 10, 'movementSamples': 4, 'mixEvents': 2}


class DisplayDiagnosticsTest(unittest.TestCase):
    def test_allowlist_and_bounds(self):
        self.assertNotIn('apiKey', parse_debug({**DEBUG, 'apiKey': 'never forward'}))
        for patch in ({'jobId': '../secret'}, {'master': float('nan')}, {'layerSeconds': {'unknown': 1}},
                      {'mix': {'bass': {'volume': 5, 'muted': False, 'solo': False}}}):
            self.assertIsNone(parse_debug({**DEBUG, **patch}))

    def test_subscription_routes_phone_debug_without_changing_aggregate(self):
        app = FastAPI(); app.include_router(router)
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                with client.websocket_connect(f'/projection/ws/{ROOM}/view') as viewer:
                    viewer.send_json({'type': 'debug_enabled', 'enabled': True})
                    self.assertEqual(phone.receive_json(), {'type': 'debug_request', 'enabled': True})
                    phone.send_json({'active': False, 'cells': [0.0]*64, 'context': {
                        'playing': True, 'position': 2.4, 'rate': .75, 'debug': DEBUG}})
                    telemetry = viewer.receive_json()
                    self.assertEqual(telemetry['type'], 'analysis_debug')
                    self.assertEqual(telemetry['playback']['layerSound']['activeSeconds']['bass'], 8)
                    self.assertEqual(telemetry['phone']['position'], 2.4)
                    self.assertFalse(viewer.receive_json()['active'], 'normal room aggregate still arrives')
                    viewer.send_json({'type': 'debug_enabled', 'enabled': False})
                    self.assertEqual(phone.receive_json(), {'type': 'debug_request', 'enabled': False})

    def test_debug_disabled_stays_out_of_normal_room_stream(self):
        app = FastAPI(); app.include_router(router)
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                with client.websocket_connect(f'/projection/ws/{ROOM}/view') as viewer:
                    phone.send_json({'active': False, 'cells': [0.0]*64, 'context': {'debug': DEBUG}})
                    packet = viewer.receive_json()
                    self.assertNotIn('playback', packet)
                    self.assertNotIn('type', packet)


if __name__ == '__main__': unittest.main()
