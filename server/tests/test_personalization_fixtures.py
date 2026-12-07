import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.personalization.seed import seed, PERSONAS, project_for
from app.personalization.history import aggregate, candidates
from app.personalization import routes
from app.display.state import rooms
from app.display.interventions import ManualIntervention
from app.display_agent import Observation

ROOM = 'abcdeffedcba0123'


class HistoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.manifest = seed(self.root, projects=3, takes=2)
        self.patch = patch.object(routes, 'ROOT', self.root)
        self.patch.start()
        app = FastAPI(); app.include_router(routes.router)
        self.client = TestClient(app)
        rooms[ROOM] = {'publisher': None, 'viewers': set(), 'last': None}

    def tearDown(self):
        rooms.pop(ROOM, None); self.patch.stop(); routes._read.cache_clear(); self.temp.cleanup()

    def test_deterministic_idempotent_append_and_no_real_records(self):
        path = self.root / 'arm_groove' / 'project-000.json'
        first = path.read_bytes()
        self.assertEqual(seed(self.root, projects=3, takes=2), self.manifest)
        self.assertEqual(first, path.read_bytes())
        more = seed(self.root, projects=4, takes=2)
        self.assertEqual(first, path.read_bytes())
        self.assertEqual(more[0]['projects'], 4)
        self.assertEqual(more[0]['recordings'], 8)
        self.assertEqual(len(self.manifest), 12)

    def test_distributions_weighted_and_no_false_preference(self):
        profile = routes.profile_by_id('arm_groove')
        s = profile['summary']
        self.assertAlmostEqual(sum(s['movement']['bodyShares'].values()), 1, places=5)
        self.assertGreater(s['movement']['bodyShares']['arm_l'], s['movement']['bodyShares']['leg_l'])
        for value in s['layers'].values():
            self.assertLessEqual(value['focusSeconds'], value['audibleSeconds'])
            self.assertLessEqual(value['associatedSeconds'], value['audibleSeconds'])
            self.assertLessEqual(value['audibleSeconds'], value['observedSeconds'])
        exposure = routes.profile_by_id('exposure_only')
        self.assertTrue(all(v['audibleSeconds'] > 0 and v['focusSeconds'] == 0 for v in exposure['summary']['layers'].values()))
        self.assertFalse(candidates(exposure, None, {k: 0 for k in s['layers']}, list(s['layers'])))

    def test_sparse_and_empty_are_abstentions(self):
        for key in ('cold_start', 'sparse_history'):
            p = routes.profile_by_id(key)
            self.assertEqual(candidates(p, {'arm_l': 0, 'arm_r': 0, 'leg_l': .5, 'leg_r': .5}), [])

    def test_recommendation_requires_context_and_available_layer(self):
        profile = routes.profile_by_id('arm_groove')
        self.assertEqual(candidates(profile), [])
        rows = candidates(profile, {'arm_l': .05, 'arm_r': .05, 'leg_l': .45, 'leg_r': .45})
        self.assertTrue(all(r['target'].startswith('arm') for r in rows))
        rows = candidates(profile, None, {'drum': 0}, ['drum'])
        self.assertEqual(rows[0]['target'], 'drum')
        self.assertEqual(candidates(profile, None, {'drum': 0}, ['piano']), [])
        self.assertEqual(candidates(profile, None, None, ['drum']), [])

    def test_exclusion_and_trend(self):
        persona = next(p for p in PERSONAS if p[0] == 'changing_habits')
        ps = [project_for(persona, n, 1) for n in range(24)]
        s = aggregate(ps)
        self.assertGreater(s['movement']['trend']['delta']['leg_l'], .1)
        self.assertEqual(aggregate(ps, ps[0]['id'])['counts']['projects'], 23)
        self.assertEqual(aggregate([])['counts']['observedSeconds'], 0)

    def test_api_selection_is_room_scoped_and_explicit(self):
        self.assertIsNone(routes.selected_profile(rooms[ROOM]))
        self.assertEqual(len(self.client.get('/debug/personas').json()['profiles']), 12)
        result = self.client.put(f'/debug/personas/rooms/{ROOM}', json={'profileId': 'arm_groove'})
        self.assertEqual(result.status_code, 200)
        self.assertEqual(routes.selected_profile(rooms[ROOM])['id'], 'arm_groove')
        self.assertIsNone(routes.selected_profile({}))
        self.assertEqual(self.client.put(f'/debug/personas/rooms/{ROOM}', json={'profileId': '../bad'}).status_code, 404)
        self.assertEqual(rooms[ROOM]['debug_persona'], 'arm_groove')
        self.client.put(f'/debug/personas/rooms/{ROOM}', json={'profileId': None})
        self.assertIsNone(routes.selected_profile(rooms[ROOM]))

    def test_preview_validation_and_manual_provenance(self):
        path = '/debug/personas/profiles/arm_groove/preview'
        self.assertEqual(self.client.post(path, json={'projectUsage': {'arm_l': 9}}).status_code, 422)
        self.assertEqual(self.client.post(path, json={'availableLayers': ['unknown']}).status_code, 422)
        result = self.client.post(path, json={'projectUsage': {'arm_l': .05, 'arm_r': .05, 'leg_l': .45, 'leg_r': .45}}).json()
        self.assertTrue(result['synthetic']); self.assertTrue(result['candidates'])
        controller = ManualIntervention()
        controller.trigger(Observation(True, .2, .8, project_usage={'arm_l': .05, 'arm_r': .05, 'leg_l': .45, 'leg_r': .45},
                                      historical_profile=routes.profile_by_id('arm_groove')), 0)
        self.assertTrue(controller.pending['target'].startswith('arm'))
        self.assertTrue(controller.pending['historyEvidence']['synthetic'])
        self.assertIn('TEST PROFILE', controller.pending['reason'])
        controller.trigger(None, 1)
        self.assertNotIn('historyEvidence', controller.pending)

    def test_live_relay_uses_timeline_evidence_and_labels_test_history(self):
        from app.projection import router
        rooms.pop(ROOM)
        app = FastAPI(); app.include_router(router)
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/view') as view:
                with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                    result = client.put(f'/debug/personas/rooms/{ROOM}', json={'profileId': 'arm_groove'})
                    self.assertEqual(result.status_code, 200)
                    phone.send_json({'active': True, 'cells': [0] * 64,
                                     'body': {'upper': .2, 'lower': .8, 'underused': ['arm_l', 'arm_r']},
                                     'context': {'timelineUsage': {'clipCount': 1, 'sampleCount': 20,
                                                 'shares': {'arm_l': .05, 'arm_r': .05, 'leg_l': .45, 'leg_r': .45}}}})
                    packet = view.receive_json()
                    self.assertEqual(packet['historySource'], {'synthetic': True, 'profileId': 'arm_groove'})
                    self.assertEqual(phone.receive_json()['agent']['state'], 'observing')
                    self.assertEqual(rooms[ROOM]['guide'].last_observation.historical_profile['id'], 'arm_groove')
                    view.send_json({'type': 'intervention_trigger'})
                    proposal = view.receive_json()['agent']['proposal']
                    self.assertTrue(proposal['target'].startswith('arm'))
                    self.assertEqual(proposal['historyEvidence']['candidate']['evidence']['projectShare'], .05)
                    self.assertEqual(phone.receive_json()['agent']['proposal']['id'], proposal['id'])
                    client.put(f'/debug/personas/rooms/{ROOM}', json={'profileId': None})
                    self.assertIsNone(view.receive_json()['agent']['proposal'])
                    self.assertIsNone(phone.receive_json()['agent']['proposal'])
