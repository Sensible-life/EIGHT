import unittest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.projection import router

ROOM = '1234567890abcdef'
HISTORY = {'version': 1, 'clock': 'webcam_monotonic_seconds', 'observedAt': 12.0,
           'balance': {'upper': 0.7, 'lower': 0.3}, 'motion': {'speed': 1.0},
           'events': [], 'transitions': [], 'sequences': [], 'note': 'estimates'}
REPETITION = {'version': 2, 'method': 'normalized_2d_trajectory_dtw', 'threshold': 0.9, 'windowCounts': 4, 'status': 'ready',
              'matches': [{'part': 'arm_l', 'similarity': 0.93, 'mirrored': False, 'relation': 'same_candidate',
                           'current': {'start': 10, 'end': 12, 'musicStart': 20, 'musicEnd': 22}, 'previous': {'start': 8, 'end': 10, 'musicStart': 18, 'musicEnd': 20},
                           'amplitudeRatio': 1.0, 'durationRatio': 1.0, 'postureDistance': 0.05}]}

class MovementHistoryRelayTest(unittest.TestCase):
    def test_phone_sends_beat_boundaries_and_rate_to_camera(self):
        app = FastAPI()
        app.include_router(router)
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                with client.websocket_connect(f'/projection/ws/{ROOM}/camera') as camera:
                    phone.send_json({'active': False, 'cells': [0.0] * 64, 'context': {
                        'position': 21.0, 'playing': True, 'rate': .75,
                        'loop': {'start': 20.0, 'end': 24.0},
                        'beatWindows': [{'start': 20.0, 'end': 22.0}, {'start': 22.0, 'end': 24.0}],
                    }})
                    received = camera.receive_json()['phone']
                    self.assertEqual(received['rate'], .75)
                    self.assertEqual(received['beatWindows'][0], {'start': 20.0, 'end': 22.0})
                    self.assertEqual(received['loop'], {'start': 20.0, 'end': 24.0})

    def test_webcam_history_is_merged_into_phone_session(self):
        app = FastAPI()
        app.include_router(router)
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                with client.websocket_connect(f'/projection/ws/{ROOM}/view') as viewer:
                    with client.websocket_connect(f'/projection/ws/{ROOM}/camera') as camera:
                        camera.send_json({'active': True, 'movementHistory': HISTORY, 'repetition': REPETITION,
                                          'movement': {'speed':'slow','size':'small','direction':'left',
                                                       'texture':'smooth','lead':'arm_l','timing':None}})
                        phone.send_json({'active':False,'cells':[0.0]*64})
                        result = viewer.receive_json()
                        self.assertEqual(result['movementHistory'], HISTORY)
                        self.assertEqual(result['repetition'], REPETITION)
                        self.assertEqual(result['repetitionSummary']['arms']['meanSimilarity'], .93)
                        self.assertTrue(result['repetitionSummary']['arms']['similar'])

    def test_live_repetition_is_available_to_manual_proposal(self):
        app = FastAPI(); app.include_router(router)
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                with client.websocket_connect(f'/projection/ws/{ROOM}/view') as viewer:
                    with client.websocket_connect(f'/projection/ws/{ROOM}/camera') as camera:
                        camera.send_json({'active': True, 'repetition': REPETITION,
                                          'body': {'upper': .7, 'lower': .3, 'underused': ['leg_l']}})
                        phone.send_json({'active': False, 'cells': [0.0] * 64})
                        result = viewer.receive_json()
                        self.assertTrue(result['repetitionSummary']['arms']['similar'])
                        viewer.send_json({'type': 'intervention_trigger'})
                        offered = viewer.receive_json()['agent']['proposal']
                        self.assertIn('93.0%', offered['reason'])
                        self.assertIn('arm movement', offered['title'])

    def test_webcam_sample_sent_to_phone_with_music_position(self):
        app = FastAPI()
        app.include_router(router)
        history = {**HISTORY, 'motion': {'speed': 0.4, 'extent': 0.7, 'partSpeeds': {'arm_l': 0.8}}}
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                with client.websocket_connect(f'/projection/ws/{ROOM}/camera') as camera:
                    camera.send_json({'active': True, 'recording': True, 'movementHistory': history,
                        'movement': {'speed': 'slow', 'size': 'small', 'direction': 'left', 'texture': 'smooth', 'lead': 'arm_l', 'timing': None}})
                    phone.send_json({'active': False, 'recording': True, 'cells': [0.0]*64, 'context': {'playing': True, 'position': 3.2}})
                    sample = phone.receive_json()
                    self.assertEqual(sample['type'], 'analysis_sample')
                    self.assertEqual(sample['position'], 3.2)
                    self.assertEqual(sample['parts']['arm_l'], 0.8)
                    self.assertEqual(sample['alignment'], 'approximate')

    def test_recorded_project_usage_is_validated_and_forwarded(self):
        app = FastAPI(); app.include_router(router)
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                with client.websocket_connect(f'/projection/ws/{ROOM}/view') as viewer:
                    shares = {'arm_l': .1, 'arm_r': .2, 'leg_l': .3, 'leg_r': .4}
                    phone.send_json({'active':False,'cells':[0.0]*64,'context':{'projectRecordedUsage':shares}})
                    self.assertEqual(viewer.receive_json()['projectRecordedUsage'], shares)
                    phone.send_json({'active':False,'cells':[0.0]*64,'context':{'projectRecordedUsage':{'arm_l':1.0}}})
                    self.assertIsNone(viewer.receive_json()['projectRecordedUsage'])

    def test_latest_take_usage_forwards_partial_observations(self):
        app = FastAPI(); app.include_router(router)
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                with client.websocket_connect(f'/projection/ws/{ROOM}/view') as viewer:
                    data={'createdAt':1000,'sampleCount':10,'shares':{'arm_l':.75,'arm_r':.25}}
                    phone.send_json({'active':False,'cells':[0.0]*64,'context':{'latestTakeUsage':data}})
                    result=viewer.receive_json()
                    self.assertFalse(result['active'])
                    self.assertEqual(result['latestTakeUsage'],data)
                    phone.send_json({'active':False,'cells':[0.0]*64,'context':{'latestTakeUsage':{**data,'shares':{'arm_l':.2}}}})
                    self.assertIsNone(viewer.receive_json()['latestTakeUsage'])
                    phone.send_json({'active':False,'cells':[0.0]*64,'context':{'latestTakeUsage':None}})
                    self.assertIsNone(viewer.receive_json()['latestTakeUsage'])

    def test_bad_or_raw_trajectory_is_rejected(self):
        from app.display.protocol import parse_repetition
        self.assertIsNone(parse_repetition({**REPETITION, 'matches': [{**REPETITION['matches'][0], 'points': [[0, 0]]}]}))
        self.assertIsNone(parse_repetition({**REPETITION, 'matches': [{**REPETITION['matches'][0], 'similarity': 1.1}]}))

    def test_manual_intervention_reaches_phone_and_can_be_answered(self):
        app = FastAPI()
        app.include_router(router)
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                with client.websocket_connect(f'/projection/ws/{ROOM}/view') as viewer:
                    viewer.send_json({'type': 'intervention_trigger'})
                    offered = phone.receive_json()
                    self.assertEqual(offered['type'], 'manual_intervention')
                    proposal = viewer.receive_json()['agent']['proposal']
                    self.assertEqual(offered['agent']['proposal']['id'], proposal['id'])
                    phone.send_json({'type': 'intervention_response', 'proposalId': proposal['id'], 'choice': 'accept'})
                    self.assertEqual(viewer.receive_json()['agent']['state'], 'accepted')
                    self.assertEqual(phone.receive_json()['agent']['state'], 'accepted')

if __name__ == '__main__': unittest.main()
