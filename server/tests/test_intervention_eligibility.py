import unittest
from app.display.eligibility import evaluate, parse_attempts, parse_timeline_repetition, handle_timeline_repetition

def attempt(t,start=10,end=14,outcome='recorded'):
    return {'startedAt':t-1000,'endedAt':t,'start':start,'end':end,'outcome':outcome}

class EligibilityTests(unittest.TestCase):
    def check(self,state, attempts, *, now, wall, recording=False,camera=True,speed='slow'):
        return evaluate(state,attempts=attempts,recording=recording,camera_fresh=camera,movement={'speed':speed},now=now,wall_ms=wall)
    def test_three_takes_and_recording_suppression(self):
        takes=[attempt(1000),attempt(2000,outcome='discarded'),attempt(3000,start=10.2,end=14.1)]
        result=self.check({},takes,now=3,wall=3000)
        self.assertTrue(result['candidate']); self.assertEqual(result['sameSection']['count'],3)
        self.assertIn('same_section_three_takes',result['reasons'])
        self.assertFalse(self.check({},takes,now=3,wall=3000,recording=True)['candidate'])
        self.assertEqual(result['distantRepetition']['status'],'unavailable')
    def test_wait_and_stillness_pause_if_camera_is_missing(self):
        state={}; takes=[attempt(1000)]
        self.check(state,takes,now=1,wall=1000,speed='still')
        result=self.check(state,takes,now=31,wall=31000,speed='still')
        self.assertIn('stillness',result['reasons']); self.assertIn('time_since_last_take',result['reasons'])
        result=self.check(state,takes,now=32,wall=32000,camera=False,speed='still')
        self.assertIsNone(result['stillSeconds'])
        self.assertNotIn('stillness',result['reasons'])
    def test_invalid_and_distinct_ranges(self):
        self.assertIsNone(parse_attempts([{'start':1}]))
        result=self.check({},[attempt(1000),attempt(2000,20,24),attempt(3000,30,34)],now=3,wall=3000)
        self.assertEqual(result['sameSection']['count'],1); self.assertFalse(result['candidate'])

    def test_review_timestamp_contract(self):
        a=attempt(2000,outcome='saved')
        self.assertEqual(parse_attempts([a|{'reviewedAt':3000}])[0]['reviewedAt'],3000)
        for v in (float('nan'),True,1999,'3000'):
            self.assertIsNone(parse_attempts([a|{'reviewedAt':v}]))
        self.assertIsNone(parse_attempts([attempt(2000)|{'reviewedAt':3000}]))

def summary(candidate=True, occurrences=3):
    match = {'motifId':'video-a','part':'arm_r','currentPart':'arm_l','mirrored':True,'similarity':.71,'timelineStart':10,'timelineEnd':12,'musicStart':10,'musicEnd':12}
    group = {'group':'arms','timelineStart':40,'timelineEnd':42,'musicStart':40,'musicEnd':42,'observedParts':['arm_l'],'occurrences':occurrences,'videos':1,'matches':[match]}
    return {'version':1,'status':'ready','revision':'0a1b2c3d','threshold':.5,'requiredOccurrences':3,'minDistanceCounts':8,
            'reference':{'videos':2,'windows':40},'current':{'motifId':'video-c','recordedAt':1700000000000,'windows':12},'groups':[group],'candidate':candidate}

class DistantRepetitionTests(unittest.TestCase):
    def check(self, value, recording=False):
        return evaluate({}, attempts=[], recording=recording, camera_fresh=True, movement={'speed':'slow'}, now=1, wall_ms=1000, timeline_repetition=value)
    def test_timeline_comparison_becomes_a_reason(self):
        parsed = parse_timeline_repetition(summary())
        result = self.check(parsed)
        self.assertIn('distant_repetition', result['reasons']); self.assertTrue(result['candidate'])
        self.assertEqual(result['distantRepetition']['groups'][0]['matches'][0]['similarity'], .71)
        self.assertEqual(result['distantRepetition']['revision'], '0a1b2c3d')
        self.assertNotIn('distant_repetition', self.check(parsed, recording=True)['reasons'], 'never while recording')
        self.assertNotIn('distant_repetition', self.check(parse_timeline_repetition(summary(False, 2)))['reasons'])
    def test_unavailable_and_malformed(self):
        reason = {**summary(False), 'status':'unavailable', 'reason':'No other video on the timeline has four-count movement data to compare with.', 'groups':[]}
        self.assertEqual(self.check(parse_timeline_repetition(reason))['distantRepetition']['reason'], reason['reason'])
        for bad in ({**summary(), 'version':2}, {**summary(), 'groups':[{**summary()['groups'][0], 'observedParts':['head']}]},
                    {**summary(), 'groups':[{**summary()['groups'][0], 'matches':[{**summary()['groups'][0]['matches'][0], 'similarity':1.5}]}]},
                    {**summary(), 'revision':'not hex'}, None):
            self.assertIsNone(parse_timeline_repetition(bad))
        state = {}
        self.assertTrue(handle_timeline_repetition(state, 'publish', {'type':'timeline_repetition','value':{'version':2}}))
        self.assertEqual(self.check(state['timeline_repetition'])['distantRepetition']['status'], 'unavailable')
        self.assertFalse(handle_timeline_repetition(state, 'camera', {'type':'timeline_repetition','value':summary()}), 'only the phone sends it')

if __name__ == '__main__': unittest.main()
