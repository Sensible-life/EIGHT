import unittest
from fastapi.testclient import TestClient
from app.main import app
from app.display.state import rooms
from starlette.websockets import WebSocketDisconnect

class ProjectionTest(unittest.TestCase):
    def test_current_timeline_usage_reaches_display_and_clears_after_removal(self):
        room = 'aabb11223344ccdd'
        usage = {'clipCount': 2, 'sampleCount': 40, 'shares': {'arm_l': .75, 'arm_r': .25}}
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{room}/view') as viewer:
                with client.websocket_connect(f'/projection/ws/{room}/publish') as phone:
                    for current in (usage, None):
                        phone.send_json({'active': False, 'cells': [0.0] * 64,
                                         'context': {'timelineUsage': current}})
                        packet = viewer.receive_json()
                        while 'timelineUsage' not in packet:
                            packet = viewer.receive_json()
                        self.assertEqual(packet['timelineUsage'], current)
                        self.assertFalse(packet['active'])

    def test_webcam_record_commands_and_responses(self):
        room = 'abcdef0123456789'
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{room}/publish') as phone:
                phone.send_json({'type': 'record_command', 'action': 'start'})
                self.assertEqual(phone.receive_json()['state'], 'error')
                with client.websocket_connect(f'/projection/ws/{room}/camera') as camera:
                    phone.send_json({'type': 'record_command', 'action': 'start'})
                    cmd = camera.receive_json()
                    self.assertEqual(cmd['action'], 'start')
                    take = cmd['take']
                    camera.send_json({'type': 'record_event', 'state': 'started', 'take': take})
                    self.assertEqual(phone.receive_json()['state'], 'started')
                    phone.send_json({'type': 'record_command', 'action': 'stop'})
                    self.assertEqual(camera.receive_json()['take'], take)
                    camera.send_json({'type': 'record_event', 'state': 'stopped', 'take': take})
                    self.assertEqual(phone.receive_json()['state'], 'stopped')
                    camera.send_json({'type': 'record_event', 'state': 'saved', 'take': take})
                    # nothing was uploaded: the phone hears an error instead of a URL it could not download
                    self.assertEqual(phone.receive_json()['state'], 'error')
                    self.assertEqual(client.get(f'/projection/recordings/{room}/bad').status_code, 404)

    def test_a_new_phone_connection_replaces_a_stale_one_in_the_same_room(self):
        # The phone keeps its room, so the display address never changes; a reopened app must get back in.
        room = 'aaaabbbbccccdddd'
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{room}/camera') as camera:
                with client.websocket_connect(f'/projection/ws/{room}/publish') as stale:
                    with client.websocket_connect(f'/projection/ws/{room}/publish') as phone:
                        with self.assertRaises(WebSocketDisconnect):
                            stale.receive_json()
                        phone.send_json({'type': 'record_command', 'action': 'start'})
                        take = camera.receive_json()['take']
                        camera.send_json({'type': 'record_event', 'state': 'started', 'take': take})
                        self.assertEqual(phone.receive_json()['state'], 'started')
            self.assertNotIn(room, rooms)

    def test_time_since_last_take_uses_the_phone_clock(self):
        # The phone's clock may be ahead of or behind this computer's; take times and "now" must use the same one.
        room = 'ccccddddeeeeffff'
        ended = 5_000_000_000_000.0  # far from this computer's clock on purpose
        attempts = [{'startedAt': ended - 10000 - i, 'endedAt': ended - i, 'start': 10, 'end': 20, 'outcome': 'saved'} for i in (2000, 1000, 0)]
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{room}/view') as viewer:
                with client.websocket_connect(f'/projection/ws/{room}/publish') as phone:
                    for clock, expected in ((ended + 12000, False), (ended + 31000, True)):
                        phone.send_json({'active': False, 'cells': [0.0] * 64, 'context': {'interventionAttempts': attempts, 'clock': clock, 'timelineUsage': None}})
                        packet = viewer.receive_json()
                        while 'interventionEligibility' not in packet:
                            packet = viewer.receive_json()
                        eligibility = packet['interventionEligibility']
                        self.assertEqual(eligibility['sameSection']['count'], 3)
                        self.assertEqual('time_since_last_take' in eligibility['reasons'], expected, eligibility)
                        self.assertAlmostEqual(eligibility['sinceLastTakeSeconds'], (clock - ended) / 1000, places=1)

    def test_relay_validated_aggregate_and_inactive_state(self):
        room = '1234567890abcdef'
        with TestClient(app) as client:
            self.assertEqual(client.get('/projection/' + room).status_code, 200)
            self.assertEqual(client.get('/projection/not-valid').status_code, 404)
            with client.websocket_connect(f'/projection/ws/{room}/view') as viewer:
                with client.websocket_connect(f'/projection/ws/{room}/publish') as publisher:
                    cells = [0.0] * 64
                    cells[7] = 1.0
                    publisher.send_json({'active': True, 'cells': cells, 'pose': [1, 2, 3]})
                    self.assertEqual(viewer.receive_json(), {'active': True, 'calibrated': False, 'cells': cells})
                    movement = {'speed': 'slow', 'size': 'large', 'direction': 'side to side', 'texture': 'smooth', 'lead': 'arm_l', 'timing': None}
                    publisher.send_json({'active': True, 'cells': cells, 'movement': movement})
                    self.assertEqual(viewer.receive_json(), {'active': True, 'calibrated': False, 'cells': cells, 'movement': movement})
                    for bad in ({**movement, 'speed': 'warp'}, {**movement, 'extra': 1}, {'speed': 'slow'}, {**movement, 'lead': ['arm_l']}, 'fast'):
                        publisher.send_json({'active': True, 'cells': cells, 'movement': bad})
                        self.assertEqual(viewer.receive_json(), {'active': True, 'calibrated': False, 'cells': cells})
                    hold = {'kind': 'hold', 'speed': 'still', 'size': 'small', 'texture': None, 'toward': 'down', 'timing': None}
                    parts = {'arm_l': {**hold, 'kind': 'circle', 'speed': 'medium', 'texture': 'smooth'}, 'arm_r': hold, 'leg_l': hold, 'leg_r': hold, 'torso': {**hold, 'toward': None}}
                    space = {'zone': 'left', 'level': 'mid', 'depth': 'home', 'weight': 'center', 'x': 1.12, 'y': 0, 'width': 1.4}
                    publisher.send_json({'active': True, 'cells': cells, 'parts': parts, 'space': space})
                    self.assertEqual(viewer.receive_json(), {'active': True, 'calibrated': False, 'cells': cells, 'parts': parts, 'space': space})
                    for bad in ({'parts': {**parts, 'arm_l': {**hold, 'kind': 'fly'}}}, {'parts': {'arm_l': hold}}, {'space': {**space, 'zone': 'attic'}}, {'space': {**space, 'x': 'far'}}):
                        publisher.send_json({'active': True, 'cells': cells, **bad})
                        self.assertEqual(viewer.receive_json(), {'active': True, 'calibrated': False, 'cells': cells})
                    publisher.send_json({'active': False, 'calibrated': False, 'cells': [0.0] * 64})
                    self.assertEqual(viewer.receive_json(), {'active': False, 'calibrated': False, 'cells': [0.0] * 64})
