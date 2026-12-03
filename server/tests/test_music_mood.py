import os
import unittest
from unittest.mock import patch

import numpy as np

from app.music_mood import PROMPTS, analyze_mood, plan_windows, validate_text_embeddings, DegenerateModelError


class MusicMoodTest(unittest.TestCase):
    def setUp(self):
        self.setting = patch.dict(os.environ, {"MUSIC_MOOD_ENABLED": "1"})
        self.setting.start()
        self.addCleanup(self.setting.stop)

    def test_windows_cover_song_and_respect_existing_sections(self):
        sections = [{"label": "A", "start": 0, "end": 13}, {"label": "B", "start": 13, "end": 25}]
        windows = plan_windows(25, sections)
        self.assertEqual(windows, [(0, 10), (10, 13), (13, 23), (23, 25)])
        self.assertEqual(sum(b - a for a, b in windows), 25)

    def test_song_is_duration_weighted_and_sections_reuse_inference(self):
        first = np.zeros(len(PROMPTS))
        second = np.zeros(len(PROMPTS))
        first[list(PROMPTS).index("joyful")] = .8
        second[list(PROMPTS).index("melancholic")] = .8
        sections = [{"label": "A", "start": 0, "end": 10}, {"label": "B", "start": 10, "end": 12}]
        with patch("app.music_mood.get_scorer") as loader:
            loader.return_value.side_effect = [first, second]
            result = analyze_mood(np.full((2, 12000), .1), 1000, sections)
        self.assertEqual(result["status"], "ready")
        self.assertEqual(loader.return_value.call_count, 2, "no extra whole-song or per-section passes")
        self.assertEqual(result["overall"]["topMoods"][0], "joyful")
        self.assertAlmostEqual(result["overall"]["similarities"]["joyful"], .8 * 10 / 12, places=4)
        self.assertEqual(result["sections"][1]["summary"]["topMoods"][0], "melancholic")
        self.assertEqual(result["overall"]["coverage"], 1)
        self.assertEqual(result["scoreMeaning"], "cosine_similarity_not_probability")

    def test_silence_does_not_load_a_model_or_invent_a_mood(self):
        with patch("app.music_mood.get_scorer") as loader:
            result = analyze_mood(np.zeros(48000), 48000, [])
        loader.assert_not_called()
        self.assertEqual(result["status"], "silent")
        self.assertIsNone(result["overall"])

    def test_failure_is_explicit_without_breaking_upload(self):
        with patch("app.music_mood.get_scorer", side_effect=OSError("unavailable")), self.assertLogs("app.music_mood"):
            result = analyze_mood(np.full(48000, .1), 48000, [])
        self.assertEqual(result["status"], "unavailable")
        self.assertEqual(result["error"], "model_unavailable")
        self.assertIsNone(result["overall"])

    def test_disabled_does_not_load_a_model(self):
        with patch.dict(os.environ, {"MUSIC_MOOD_ENABLED": "0"}), patch("app.music_mood.get_scorer") as loader:
            result = analyze_mood(np.ones(8000), 8000, [])
        loader.assert_not_called()
        self.assertEqual(result["status"], "disabled")

    def test_collapsed_encoder_is_rejected(self):
        import torch
        with self.assertRaises(DegenerateModelError):
            validate_text_embeddings(torch.ones((3, 8)))
        validate_text_embeddings(torch.eye(3))
        with patch("app.music_mood.get_scorer", side_effect=DegenerateModelError("collapsed")), self.assertLogs("app.music_mood"):
            result = analyze_mood(np.full(48000, .1), 48000, [])
        self.assertEqual(result["error"], "model_degenerate")
        self.assertIsNone(result["overall"])


if __name__ == "__main__":
    unittest.main()
