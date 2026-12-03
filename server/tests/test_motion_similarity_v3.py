import unittest
from app.display.protocol import parse_repetition
from app.display.eligibility import parse_timeline_repetition
from app.display.recordings import valid_motion_windows
from tests.test_repetition_evidence import packet

class SimilarityProtocol(unittest.TestCase):
    def counts(self):
        return [dict(count=q+1,sample=q*6,phase=q*6/23*4,pose=.9,framePose=.85,motion=.8,score=.85,currentMusic=4+q,previousMusic=q) for q in range(4)]
    def test_v4_packet(self):
        # Keep transport strict, including every count's diagnostic fields.
        from tests.test_repetition_evidence import match
        value=packet([match('arm_l',.8)])
        value.update(version=4,method='beat_aligned_kinematics_v4')
        value['matches'][0]['counts']=self.counts()
        self.assertIsNotNone(parse_repetition(value))
        value['matches'][0]['counts'][0]['sample']=23
        self.assertIsNone(parse_repetition(value))
    def test_timeline_diagnostics_survive(self):
        from tests.test_intervention_eligibility import summary
        value=summary()
        value['groups'][0]['matches'][0]['counts']=self.counts()
        result=parse_timeline_repetition(value)
        self.assertEqual(result['groups'][0]['matches'][0]['counts'],self.counts())
    def test_camera_times_validation(self):
        value=dict(part='arm_l',start=100,end=102,musicStart=4,musicEnd=6,amplitude=.2,initial=[0,1,0,2],points=[[0,0,0,0]]*24,
                   sampleMusic=[4+i*2/23 for i in range(24)],sampleCamera=[100+i*2/23 for i in range(24)],videoTimes=[1+i*2/23 for i in range(24)])
        self.assertTrue(valid_motion_windows([value]))
        value['videoTimes'][2]=-1
        self.assertFalse(valid_motion_windows([value]))
