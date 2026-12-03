import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np

from app.jobs import worker


class MusicJobTest(unittest.TestCase):
    def test_upload_generates_mood_before_marking_done(self):
        audio = np.full((2, 8000), .1, dtype=np.float32)
        sections = [{"label": "A", "start": 0, "end": 1}]
        config = SimpleNamespace(provider="lalal", model="auto", device="cpu", to_dict=lambda: {})
        separator = SimpleNamespace(samplerate=8000, device="cpu", separate=lambda *args, **kwargs: {"bass": audio})
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            (directory / "job1").mkdir()
            with patch.object(worker, "DATA", directory), patch.object(worker, "update") as update, \
                 patch.object(worker, "make_separator", return_value=separator), \
                 patch.object(worker, "pick_device", return_value="cpu"), \
                 patch.object(worker, "load_audio", return_value=audio), \
                 patch.object(worker, "write_mp3"), \
                 patch.object(worker, "analyze", return_value={"sections": sections, "tempo": 120, "descriptors": {"version": 1}}), \
                 patch.object(worker, "analyze_mood", return_value={"status": "ready"}) as mood:
                worker.run_job("job1", directory / "source.mp3", config)
            mood.assert_called_once()
            self.assertIs(mood.call_args.args[0], audio)
            self.assertEqual(mood.call_args.args[2], sections)
            stored = json.loads((directory / "job1" / "analysis.json").read_text())
            self.assertEqual(stored["mood"]["status"], "ready")
            self.assertEqual(stored["descriptors"]["version"], 1)
            self.assertEqual(update.call_args.kwargs["status"], "done")


if __name__ == "__main__":
    unittest.main()
