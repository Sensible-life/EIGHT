import unittest
from unittest.mock import patch
import numpy as np
from app.music_descriptors import describe_music

class MusicDescriptorsTest(unittest.TestCase):
    def test_tone_and_silence_are_distinct_and_finite(self):
        sr=22050
        t=np.arange(sr*2)/sr
        tone=(.2*np.sin(2*np.pi*440*t)).astype(np.float32)
        result=describe_music(tone, {'tone': tone, 'silence': np.zeros_like(tone)}, sr,
                              [{'start':0.0,'end':2.0,'label':'A'}])
        observed=result['overall']['mix']
        self.assertEqual(len(observed['mfccMean']), 13)
        self.assertEqual(len(observed['chromaMean']), 12)
        self.assertEqual(int(np.argmax(observed['chromaMean'])), 9)
        self.assertTrue(420 < observed['spectralCentroidHz'] < 480)
        self.assertIsNone(result['overall']['stems']['silence'])
        self.assertIsNone(result['overall']['cues']['emotion'])
        self.assertEqual(len(result['sections']), 1)

    def test_descriptors_are_independent_of_beat_detection(self):
        from app.analysis import analyze, SR
        audio = np.zeros((2, SR), dtype=np.float32)
        with patch('app.analysis._beats_grid', return_value=(np.array([]), np.array([]))), \
             patch('app.analysis.describe_music', return_value={'version': 1}) as describe:
            result = analyze(audio, {}, SR, beat_method='grid')
        self.assertEqual(result['descriptors'], {'version': 1})
        describe.assert_called_once()

    def test_optional_feature_failure_keeps_beat_result(self):
        from app.analysis import _describe_optional
        with patch('app.analysis.describe_music', side_effect=RuntimeError('failed')), self.assertLogs('app.analysis'):
            self.assertIsNone(_describe_optional(np.zeros(100), {}, []))
