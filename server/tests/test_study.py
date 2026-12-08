import json
import unittest
import time
from unittest.mock import patch

from app.display.study import handle_study_message, observe_study, snapshot, suggestion
from app.display.interventions import handle_intervention_message
from tests.test_intervention_eligibility import summary
from tests.test_decision import context as decision_context, repeated


class Socket:
    def __init__(self): self.packets = []
    async def send_text(self, text): self.packets.append(json.loads(text))


def take(end, start=10, stop=18, outcome='saved'):
    return dict(startedAt=end-500, endedAt=end, start=start, end=stop, outcome=outcome, **({'reviewedAt':end} if outcome in ('saved','discarded') else {}))


class StudyTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.ws = Socket()
        self.state = {'viewers': {self.ws}, 'publisher': None,
                      'study_clock': {'wall': 1000, 'at': 0}, 'study_session': ('project', 'session')}
        self.context = {'projectId': 'project', 'sessionId': 'session', 'availableLayers': ['piano', 'drums']}
        self.state['decision_context'] = decision_context()
        self.packet = {'timelineUsage': {'shares': {'arm_l': .1, 'arm_r': .4, 'leg_l': .2, 'leg_r': .3}},
                       'movement': {'speed': 'slow'}}
        await self.phase('intervention')

    async def phase(self, value, restart=False):
        with patch('app.display.study.monotonic', return_value=0):
            await handle_study_message(self.state, 'view', {'type': 'study_phase', 'phase': value, 'restart': restart})

    async def observe(self, attempts, now, recording=False, still=False, camera=True):
        self.packet['movement'] = {'speed': 'still' if still else 'slow'}
        await observe_study(self.state, self.packet, self.context, attempts, recording, now, 1000+now*1000, camera)

    def proposal(self): return self.state['manual_intervention'].pending

    async def test_one_ut_take_settle_no_spam_and_response_log(self):
        attempts = [take(2000)]
        await self.observe([], 0)
        self.assertIsNone(self.proposal())
        await self.observe(attempts, 1)
        p = self.proposal()
        self.assertEqual(p['decision']['triggerReasons'], ['same_section_one_take'])
        self.assertEqual(snapshot(self.state)['value']['required'],1)
        self.assertEqual(snapshot(self.state)['value']['rules']['sameRangeTakes'],1)
        self.assertEqual(p['decision']['timingEvidence']['sameSection']['required'],1)
        self.assertIn('10%', p['reason'])
        self.assertNotIn('similar', p['title'])
        self.assertEqual(self.packet['agent']['proposal'], None)
        self.assertTrue(await handle_intervention_message(self.state, 'publish', {
            'type': 'intervention_response', 'proposalId': p['id'], 'choice': 'dismiss'}))
        self.assertEqual(self.state['study']['events'][-1]['event'], 'response')
        await self.observe(attempts, 150)
        self.assertIsNone(self.proposal(), 'same old pause must not generate another idea')
        more = attempts + [take(152000), take(153000), take(154000)]
        await self.observe(more, 154)
        await self.observe(more, 156)
        self.assertIsNotNone(self.proposal())
        self.assertTrue(any(c['responseEvidence']['dismiss'] > 0 and c['factors']['preference'] < 0 for c in self.proposal()['decision']['candidates']), 'skip lowers utility without forcing an unrelated axis')

    async def test_wait_is_an_independent_trigger_not_three_takes_only(self):
        await self.phase('off')
        await self.observe([take(2000)], 31)
        await self.observe([take(2000)], 33)
        self.assertEqual(self.proposal()['decision']['triggerReasons'], ['time_since_last_take'])
        self.assertIn('seconds since the last take', self.proposal()['reason'])

    async def test_stillness_needs_actual_continuous_camera_observation(self):
        await self.observe([], 1, still=True)
        await self.observe([], 31, still=True, camera=False)
        self.assertIsNone(self.proposal())
        await self.observe([], 32, still=True)
        for now in range(33, 63):
            await self.observe([], now, still=True)
        await self.observe([], 64, still=True)
        self.assertEqual(self.proposal()['decision']['triggerReasons'], ['stillness'])

    async def test_repetition_condition_and_frozen_video_evidence(self):
        evidence = repeated()
        evidence['current']['recordedAt'] = 2000
        self.state['timeline_repetition'] = evidence
        await self.observe([take(2000)], 1)
        await self.observe([take(2000)], 3)
        self.assertIn('distant_repetition', self.proposal()['decision']['triggerReasons'])
        self.assertEqual(self.proposal()['repetitionEvidence']['revision'], evidence['revision'])

    async def test_stale_repetition_does_not_trigger_new_phase(self):
        repeated = summary(); repeated['current']['recordedAt'] = 500
        self.state['timeline_repetition'] = repeated
        await self.observe([], 3); await self.observe([], 5)
        self.assertIsNone(self.proposal())

    async def test_recording_cancels_offer_and_suppresses_all_conditions(self):
        takes = [take(2000), take(3000), take(4000)]
        await self.observe(takes, 40, recording=True, still=True)
        self.assertIsNone(self.proposal())
        await self.observe(takes, 41); await self.observe(takes, 43)
        self.assertIsNotNone(self.proposal())
        await self.observe(takes, 44, recording=True)
        self.assertIsNone(self.proposal())
        self.assertTrue(any(e.get('reason') == 'new_recording' for e in self.state['study']['events']))

    async def test_non_intervention_phases_and_manual_button_are_suppressed(self):
        for phase in ('baseline', 'intro', 'explore', 'review'):
            await self.phase(phase)
            await self.observe([take(2000), take(3000), take(4000)], 100, still=True)
            await self.observe([take(2000), take(3000), take(4000)], 140, still=True)
            await handle_intervention_message(self.state, 'view', {'type': 'intervention_trigger'})
            self.assertIsNone(self.proposal(), phase)

    async def test_old_duplicate_error_and_other_range_takes_do_not_count(self):
        takes = [take(900), take(2000), take(2000), take(3000, outcome='error'), take(4000, 30, 38)]
        await self.observe(takes, 4)
        self.assertEqual(snapshot(self.state)['value']['count'], 1)
        self.assertIsNotNone(self.proposal(), 'one reviewed UT take is sufficient')
        self.context['projectId'] = 'other'
        await self.observe(takes, 5)
        self.assertEqual(snapshot(self.state)['value']['count'], 0)

    async def test_phase_change_does_not_reuse_exploration_takes(self):
        await self.phase('explore')
        takes = [take(2000), take(3000), take(4000)]
        await self.observe(takes, 3)
        with patch('app.display.study.monotonic', return_value=3):
            await handle_study_message(self.state, 'view', {'type': 'study_phase', 'phase': 'intervention'})
        await self.observe(takes, 4); await self.observe(takes, 6)
        self.assertEqual(snapshot(self.state)['value']['count'], 0)
        self.assertIsNone(self.proposal())

    async def test_missing_analysis_is_exploration_not_diagnosis_and_no_synthetic_history(self):
        study = self.state['study']; study.update(count=3, range={'start': 10, 'end': 18})
        self.state['debug_persona'] = 'fake'
        self.state.pop('decision_context')
        p = suggestion(self.state, study, {}, {}, {'reasons': ['same_section_three_takes']})
        self.assertIsNone(p)
        self.assertEqual(self.state['last_decision']['value']['status'],'insufficient_evidence')

    async def test_new_run_clears_response_preferences_and_prior_participant_log(self):
        old = self.state['study']['runId']
        self.state['study']['dismissed'] = {'body': 4}
        await handle_study_message(self.state, 'view', {'type': 'study_phase', 'phase': 'baseline', 'newRun': True})
        self.assertNotEqual(self.state['study']['runId'], old)
        self.assertEqual(self.state['study']['dismissed'], {})
        self.assertEqual(len(self.state['study']['events']), 1)

    async def test_no_stillness_inferred_across_missing_packets(self):
        await self.observe([], 1, still=True)
        await self.observe([], 100, still=True)
        self.assertEqual(self.state['study']['eligibilityResult']['stillSeconds'], 0)
        self.assertIsNone(self.proposal())

    async def test_normal_session_automatically_offers_without_facilitator_phase(self):
        self.state.pop('study')
        takes=[take(2000),take(3000),take(4000)]
        await self.observe(takes,3);await self.observe(takes,5)
        p=self.proposal()
        self.assertEqual(p['scope'],'real')
        self.assertFalse(self.packet['study']['active'])
        self.assertTrue(self.packet['decisionManaged'])
        self.assertEqual(p['decision']['triggerReasons'],['same_section_three_takes'])
        await handle_intervention_message(self.state,'publish',{'type':'intervention_response','proposalId':p['id'],'choice':'accept'})
        feedback=self.ws.packets[-1]['decisionFeedback']
        self.assertEqual(feedback['choice'],'accept')
        self.assertEqual(feedback['scope'],'real')
        self.assertEqual(self.state['decision_responses'][p['id']],feedback)

    async def test_evidence_arriving_later_preserves_timing_candidate(self):
        self.state.pop('study');self.state.pop('decision_context')
        takes=[take(2000),take(3000),take(4000)]
        await self.observe(takes,3);await self.observe(takes,5)
        self.assertIsNone(self.proposal())
        self.assertEqual(self.state['last_decision']['value']['status'],'insufficient_evidence')
        self.assertIsNone(self.state['study']['lastOfferedAt'])
        self.state['decision_context']=decision_context()
        await self.observe(takes,7)
        self.assertIsNotNone(self.proposal())

    async def test_first_ut_take_waits_for_analysis_without_needing_another_take(self):
        self.state.pop('decision_context')
        takes=[take(2000)]
        await self.observe(takes,1);await self.observe(takes,3)
        self.assertIsNone(self.proposal())
        self.assertEqual(self.state['study']['eligibilityResult']['reasons'],['same_section_one_take'])
        self.assertIsNone(self.state['study']['lastOfferedAt'])
        self.state['decision_context']=decision_context()
        await self.observe(takes,5)
        self.assertIsNotNone(self.proposal())

    async def test_normal_mode_still_needs_three_takes(self):
        self.state.pop('study')
        await self.observe([take(2000)],1);await self.observe([take(2000)],3)
        self.assertIsNone(self.proposal())
        self.assertEqual(snapshot(self.state)['value']['required'],3)

    async def test_auto_saved_file_does_not_count_as_watch_save(self):
        unreviewed=take(2000);unreviewed.pop('reviewedAt')
        self.state['timeline_repetition']=repeated()
        self.state['timeline_repetition']['current']['recordedAt']=2000
        for now in (1,3,31,60):
            await self.observe([unreviewed],now,still=True)
            self.assertIsNone(self.proposal())
            self.assertEqual(self.state['study']['eligibilityResult']['review']['status'],'awaiting_choice')
        # Explicit Save releases the offer on this heartbeat, not two seconds later.
        await self.observe([unreviewed|{'reviewedAt':62000}],61)
        self.assertIsNotNone(self.proposal())
        self.assertEqual(self.proposal()['decision']['timingEvidence']['review']['reviewedAt'],62000)

    async def test_discard_releases_offer_but_new_recording_keeps_it_suppressed(self):
        unreviewed=take(2000,outcome='recorded')
        await self.observe([unreviewed],1)
        self.assertIsNone(self.proposal())
        discarded=unreviewed|{'outcome':'discarded','reviewedAt':3000}
        await self.observe([discarded],2,recording=True)
        self.assertIsNone(self.proposal())
        next_take=take(4000,outcome='recorded')
        await self.observe([discarded,next_take],3)
        self.assertIsNone(self.proposal(),'old Discard must not release the new take review')
        await self.observe([discarded,next_take|{'outcome':'saved','reviewedAt':5000}],4)
        self.assertIsNotNone(self.proposal())

    async def test_discard_without_retake_offers_immediately(self):
        await self.observe([take(2000,outcome='recorded')],1)
        await self.observe([take(2000,outcome='discarded')],1.25)
        self.assertIsNotNone(self.proposal())


class StudyRelayTests(unittest.TestCase):
    def test_phase_offer_phone_response_and_viewer_reconnect(self):
        from fastapi.testclient import TestClient
        from app.main import app
        from app.display.state import rooms
        room = '1234abcd1234abcd'
        def until(socket, predicate):
            for _ in range(30):
                packet = socket.receive_json()
                if predicate(packet): return packet
            self.fail('Expected packet not received')
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{room}/view') as viewer:
                with client.websocket_connect(f'/projection/ws/{room}/publish') as phone:
                    phone.send_json({'type':'decision_context','value':decision_context()})
                    context = {'projectId': 'project', 'sessionId': 'session', 'clock': 1000000,
                               'interventionAttempts': [], 'timelineUsage': None}
                    def send(): phone.send_json({'active': False, 'cells': [0]*64, 'context': context})
                    send(); until(viewer, lambda p: 'cells' in p)
                    viewer.send_json({'type': 'study_phase', 'phase': 'intervention'})
                    until(viewer, lambda p: p.get('type') == 'study_state')
                    context.update(clock=1005000, interventionAttempts=[take(1002000), take(1003000), take(1004000)])
                    send()
                    offered = until(viewer, lambda p: p.get('agent', {}).get('proposal', {}) and p.get('type') == 'manual_intervention')
                    pid = offered['agent']['proposal']['id']
                    self.assertEqual(until(phone, lambda p: bool(p.get('agent', {}).get('proposal')))['agent']['proposal']['id'], pid)
                    phone.send_json({'type': 'intervention_response', 'proposalId': pid, 'choice': 'accept'})
                    until(viewer, lambda p: p.get('agent', {}).get('state') == 'accepted')
                    with client.websocket_connect(f'/projection/ws/{room}/view') as reopened:
                        state = until(reopened, lambda p: p.get('type') == 'study_state')['value']
                        self.assertEqual(state['phase'], 'intervention')
                        self.assertTrue(any(e.get('choice') == 'accept' for e in state['events']))


if __name__ == '__main__': unittest.main()
