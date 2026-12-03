"""Timeline thumbnails for recorded and imported videos."""

import base64
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.choreography import router
from app.filmstrip import MAX_TILES, make_filmstrip


@unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg required")
class FilmstripTests(unittest.TestCase):
    def video(self, directory, seconds):
        path = Path(directory) / f"clip-{seconds}.mp4"
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"testsrc=s=160x120:d={seconds}:r=10",
                        "-pix_fmt", "yuv420p", str(path)], check=True)
        return path

    def test_layout_is_bounded_and_matches_the_image(self):
        with tempfile.TemporaryDirectory() as directory:
            layout = make_filmstrip(self.video(directory, 4.5), Path(directory) / "a.jpg")
            self.assertEqual((layout["count"], layout["interval"], layout["columns"]), (18, 0.25, 10), "short clip: a tile every 0.25 s")
            long = make_filmstrip(self.video(directory, 150), Path(directory) / "b.jpg")
            self.assertLessEqual(long["count"], MAX_TILES)
            self.assertEqual(long["interval"], 2.25, "150 s in at most 70 tiles, on a 0.25 s grid")
            size = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", str(Path(directory) / "b.jpg")],
                                  capture_output=True, text=True, check=True).stdout.strip()
            self.assertEqual(size, f"{10 * long['tileWidth']},{7 * long['tileHeight']}")

    def test_imported_video_endpoint(self):
        app = FastAPI(); app.include_router(router)
        with tempfile.TemporaryDirectory() as directory, TestClient(app) as client:
            response = client.post("/choreography/filmstrip", files={"video": ("v.mp4", self.video(directory, 2).read_bytes(), "video/mp4")})
            self.assertEqual(response.status_code, 200, response.text)
            body = response.json()
            self.assertEqual(body["count"], 8)
            self.assertTrue(base64.b64decode(body["image"]).startswith(b"\xff\xd8"), "a JPEG")
            self.assertEqual(client.post("/choreography/filmstrip", files={"video": ("v.mp4", b"", "video/mp4")}).status_code, 400)
            self.assertEqual(client.post("/choreography/filmstrip", files={"video": ("v.mp4", b"not a video", "video/mp4")}).status_code, 400)


if __name__ == "__main__":
    unittest.main()
