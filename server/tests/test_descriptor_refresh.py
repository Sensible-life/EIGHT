import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import numpy as np
from fastapi import HTTPException
from app.jobs import descriptors

class DescriptorRefreshTest(unittest.TestCase):
    def test_backfills_without_separation_provider_and_preserves_existing_analysis(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp) / 'job1'
            directory.mkdir()
            (directory / 'analysis.json').write_text(json.dumps({'tempo': 120, 'sections': []}))
            (directory / 'mix.mp3').touch()
            (directory / 'bass.mp3').touch()
            with patch.object(descriptors, 'DATA_DIR', Path(tmp)), patch.dict(descriptors.JOBS, {'job1': {'status': 'done', 'stems': ['bass']}}), patch.object(descriptors, 'load_audio', return_value=np.zeros((2, 4096))), patch.object(descriptors, 'describe_music', return_value={'overall': {'mix': None, 'stems': {}}, 'sections': []}) as analyze:
                result = descriptors.refresh_descriptors('job1')
            self.assertIn('bass', result['overall']['stems'])
            self.assertEqual(json.loads((directory / 'analysis.json').read_text())['tempo'], 120)
            self.assertEqual(analyze.call_count, 2)
            self.assertFalse((directory / 'analysis.json.tmp').exists())
    def test_unknown_job_is_rejected(self):
        with self.assertRaises(HTTPException): descriptors.refresh_descriptors('../wrong')
