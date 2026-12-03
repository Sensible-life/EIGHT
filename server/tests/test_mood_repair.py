import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import numpy as np
from fastapi import HTTPException
from app.jobs import mood_refresh, routes


class MoodRepairTest(unittest.TestCase):
    def test_repair_is_once_only_and_preserves_other_analysis(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); directory=root/'job1'; directory.mkdir()
            file=directory/'analysis.json'
            old={'sections':[],'beats':[{'t':1}], 'mood':{'status':'ready','model':'laion/larger_clap_music','revision':'a0b4534a14f58e20944452dff00a22a06ce629d1','overall':{'topMoods':['joyful']}}}
            file.write_text(json.dumps(old)); (directory/'mix.mp3').write_bytes(b'test')
            good={'status':'ready','model':mood_refresh.MODEL_ID,'revision':mood_refresh.MODEL_REVISION,'overall':{'topMoods':['peaceful']}}
            with patch.object(mood_refresh,'DATA_DIR',root), patch.dict(mood_refresh.JOBS,{'job1':{'status':'done'}}), patch.object(mood_refresh,'load_audio',return_value=np.ones((2,480))), patch.object(mood_refresh,'analyze_mood',return_value=good) as analyze:
                self.assertFalse(mood_refresh.refresh_mood('job1')['cached'])
                self.assertTrue(mood_refresh.refresh_mood('job1')['cached'])
                self.assertEqual(analyze.call_count,1)
                stored=json.loads(file.read_text()); self.assertEqual(stored['beats'],old['beats']); self.assertEqual(stored['mood'],good)

    def test_failed_repair_keeps_original_and_public_api_rejects_old_scores(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); directory=root/'job1'; directory.mkdir(); file=directory/'analysis.json'
            old={'mood':{'status':'ready','model':'laion/larger_clap_music','revision':'a0b4534a14f58e20944452dff00a22a06ce629d1','overall':{'topMoods':['joyful']}}}
            file.write_text(json.dumps(old)); (directory/'mix.mp3').write_bytes(b'test')
            with patch.object(mood_refresh,'DATA_DIR',root), patch.dict(mood_refresh.JOBS,{'job1':{'status':'done'}}), patch.object(mood_refresh,'load_audio',return_value=np.ones((2,480))), patch.object(mood_refresh,'analyze_mood',return_value={'status':'unavailable','error':'model_degenerate'}):
                with self.assertRaises(HTTPException): mood_refresh.refresh_mood('job1')
            self.assertEqual(json.loads(file.read_text()),old)
            with patch.object(routes,'DATA',root):
                self.assertEqual(routes.get_analysis('job1')['mood']['status'],'unavailable')
                self.assertIsNone(routes.get_analysis('job1')['mood']['overall'])
            self.assertEqual(json.loads(file.read_text()),old)

if __name__ == '__main__': unittest.main()
