import copy
import json
import unittest
from app.display.decision import select, mood_evidence, feedback_record
from app.display.decision_context import parse_context
from tests.test_intervention_eligibility import summary


def context():
    return {'version':1,'projectId':'project','revision':'context-1','motionRevision':'0a1b2c3d','layerRevision':'layers-1',
            'currentBody':{'clipCount':2,'sampleCount':40,'shares':{'arm_l':.1,'arm_r':.4,'leg_l':.2,'leg_r':.3}},
            'historyBody':{'projects':3,'samples':100,'shares':{'arm_l':.4,'arm_r':.2,'leg_l':.2,'leg_r':.2}},
            'historyLayers':{'projects':3,'observed':100,'signalSeconds':60,'layers':[{'stem':'piano','signalSeconds':50},{'stem':'bass','signalSeconds':10}]},
            'availableLayers':['drums','piano','bass'],'music':None,'feedback':[]}


def aligned():
    return json.dumps({'value':{'projectId':'project','revision':'layers-1','status':'ready',
        'summary':{'observed':40,'signalMatched':32,'layers':[{'stem':'drums','signalSeconds':30,'mixSeconds':0},{'stem':'piano','signalSeconds':2,'mixSeconds':8}]}}})


def repeated():
    result=summary()
    result['groups'][0]['matches'][0]['counts']=[{'count':i+1,'sample':i*6,'phase':i*6/23*4,
        'pose':.8,'framePose':.8,'motion':.8,'score':.8,'currentMusic':40+i,'previousMusic':10+i} for i in range(4)]
    return result


def music():
    return {'projectId':'project','status':'ready','model':'laion/larger_clap_general','revision':'valid',
        'overall':{'coverage':.9,'analyzedSeconds':90,'similarities':{'peaceful':.4,'aggressive':.2,'energetic':.18}},
        'sections':[]}


class DecisionTests(unittest.TestCase):
    def setUp(self):
        self.c=context();self.state={'decision_context':self.c,'layer_alignment':aligned()}
        self.runtime={'projectId':'project','loop':{'start':10,'end':18}}
        self.when={'reasons':['time_since_last_take']}

    def test_deterministic_not_sequence_or_candidate_order(self):
        first,a=select(self.state,self.runtime,self.when)
        self.c['availableLayers'].reverse()
        second,b=select(self.state|{'sequence':100},self.runtime,self.when)
        self.assertEqual(first['key'],second['key'])
        self.assertEqual(a['candidates'],b['candidates'])
        self.assertTrue(first['decision']['candidates'])

    def test_trigger_related_repeat_wins_with_exact_snapshot(self):
        repetition=repeated()
        p,trace=select(self.state,self.runtime,{'reasons':['distant_repetition'],'distantRepetition':repetition})
        self.assertTrue(trace['candidates'][0]['related'])
        self.assertIn(p['axis'],('pathway','amplitude','initiation'))
        self.assertEqual(p['repetitionEvidence']['groups'][0]['timelineStart'],40)
        repetition['groups'][0]['matches'][0]['counts'][0]['currentMusic']=999
        self.assertEqual(p['repetitionEvidence']['groups'][0]['matches'][0]['counts'][0]['currentMusic'],40)

    def test_bad_frames_do_not_become_content_evidence(self):
        r=repeated()
        for c in r['groups'][0]['matches'][0]['counts']: c['framePose']=.1
        p,trace=select(self.state,self.runtime,{'reasons':['distant_repetition'],'distantRepetition':r})
        self.assertNotIn('repetitionEvidence',p)
        self.assertTrue(any('weak' in s for s in trace['missing']))
        self.assertFalse(trace['candidates'][0]['related'])

    def test_stale_repetition_and_layer_revision_excluded(self):
        self.c['motionRevision']='edited';self.c['layerRevision']='edited'
        p,t=select(self.state,self.runtime,{'reasons':['distant_repetition'],'distantRepetition':repeated()})
        self.assertNotIn('repetitionEvidence',p)
        self.assertFalse(any(c['axis']=='layer' for c in t['candidates']))

    def test_historical_layer_matches_influence_selection_not_mixer_time(self):
        self.c['currentBody']=None
        p,t=select(self.state,self.runtime,self.when)
        self.assertEqual(p['target'],'piano')
        self.assertIn('other_projects_layer',[e['source'] for e in t['candidates'][0]['evidence']])
        self.c['historyLayers']['signalSeconds']=0;self.c['historyLayers']['layers']=[]
        p,_=select(self.state,self.runtime,self.when)
        self.assertEqual(p['target'],'bass')

    def test_mixer_only_does_not_claim_instrument_preference(self):
        self.c['currentBody']=None
        a=json.loads(aligned());a['value']['summary']['signalMatched']=0
        self.state['layer_alignment']=json.dumps(a)
        p,t=select(self.state,self.runtime,self.when)
        self.assertIsNone(p);self.assertEqual(t['status'],'insufficient_evidence')

    def test_music_model_result_produces_grounded_texture(self):
        self.c['currentBody']=None;self.state.pop('layer_alignment');self.c['music']=music()
        p,t=select(self.state,self.runtime,self.when)
        self.assertEqual(p['axis'],'texture');self.assertEqual(p['target'],'smooth')
        self.assertIn('cosine 0.400',p['reason'])
        self.assertEqual(t['candidates'][0]['evidence'][0]['source'],'music_mood')

    def test_flat_legacy_sparse_mood_is_not_used(self):
        for m in (music()|{'model':'laion/larger_clap_music'},music()|{'overall':{'coverage':.1,'analyzedSeconds':2,'similarities':{'peaceful':.4,'aggressive':.2}}},
                  music()|{'overall':{'coverage':1,'analyzedSeconds':90,'similarities':{'peaceful':.005,'aggressive':.004}}}):
            self.assertEqual(mood_evidence(m,None)[0],[])

    def test_music_composes_repetition_without_polluting_or_contradicting_candidates(self):
        self.c['music']=music()
        p,t=select(self.state,self.runtime,{'reasons':['distant_repetition'],'distantRepetition':repeated()})
        self.assertIn('smooth',p['detail'])
        for c in t['candidates']:
            self.assertLessEqual(sum(e['source']=='music_mood' for e in c['evidence']),1)
        self.c['music']['overall']['similarities']={'energetic':.4,'peaceful':.2}
        _,t=select(self.state,self.runtime,{'reasons':['distant_repetition'],'distantRepetition':repeated()})
        amplitude=next(c for c in t['candidates'] if c['axis']=='amplitude')
        self.assertEqual(amplitude['factors']['music'],0)
        self.assertFalse(any(e['source']=='music_mood' for e in amplitude['evidence']))

    def test_section_uses_actual_loop_and_overall_remains_primary(self):
        m=music();m['sections']=[{'start':10,'end':20,'label':'B','summary':{'coverage':1,'analyzedSeconds':10,'similarities':{'aggressive':.4,'peaceful':.2}}}]
        self.assertEqual(len(mood_evidence(m,{'start':10,'end':18})[0]),2)
        self.assertEqual(len(mood_evidence(m,{'start':30,'end':38})[0]),1)

    def test_response_changes_ranking_survives_new_controller_and_is_scoped(self):
        p,_=select(self.state,self.runtime,self.when)
        response=feedback_record(p,'dismiss');self.c['feedback']=[response]
        second,t=select({'decision_context':copy.deepcopy(self.c),'layer_alignment':aligned()},self.runtime,self.when)
        self.assertNotEqual(second['key'],p['key'])
        self.assertTrue(any(c['responseEvidence']['dismiss']==1 for c in t['candidates']))
        scoped,_=select(self.state,self.runtime,self.when,scope='new-participant')
        self.assertEqual(scoped['key'],p['key'])

    def test_no_context_or_wrong_project_withholds_instead_of_random_prompt(self):
        p,t=select(self.state,{'projectId':'different'},self.when)
        self.assertIsNone(p);self.assertEqual(t['selectedKey'],None)

    def test_incomplete_historical_body_never_claims_zero_activity(self):
        self.c['historyBody']['shares']={'arm_r':1}
        p,t=select(self.state,self.runtime,self.when)
        self.assertIsNotNone(p)
        self.assertFalse(any(e['source']=='other_projects_body' for c in t['candidates'] for e in c['evidence']))

    def test_validation_and_unknown_fields(self):
        self.assertIsNotNone(parse_context(self.c))
        for mutate in (lambda c:c['currentBody']['shares'].update(arm_l=float('nan')),
                       lambda c:c['historyLayers'].update(signalSeconds=101),
                       lambda c:c.update(availableLayers=['../secret']),
                       lambda c:c.update(feedback=[{'id':'untrusted'}])):
            bad=copy.deepcopy(self.c);mutate(bad);self.assertIsNone(parse_context(bad))
        self.c['secret']='not forwarded';self.assertNotIn('secret',parse_context(self.c))


if __name__=='__main__':unittest.main()
