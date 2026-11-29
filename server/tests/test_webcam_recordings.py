"""Exercise raw webcam uploads and converted MP4 ownership without a camera or paid API."""

import importlib
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.projection import router
from app.display import recordings
from app.display.state import rooms

relay_module = importlib.import_module("app.display.relay")
ROOM = "fedcba9876543210"


@unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg required")
class WebcamRecordingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with tempfile.TemporaryDirectory() as directory:
            video = Path(directory) / "camera.webm"
            subprocess.run(
                [
                    "ffmpeg",
                    "-loglevel",
                    "error",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    "color=purple:s=64x64:d=0.5:r=15",
                    "-c:v",
                    "libvpx",
                    str(video),
                ],
                check=True,
            )
            cls.video = video.read_bytes()

    def test_upload_conversion_download_and_release_belong_to_current_take(self):
        app = FastAPI()
        app.include_router(router)
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            with patch.object(recordings, "RECORDINGS", output), patch.object(
                relay_module, "RECORDINGS", output
            ):
                with TestClient(app) as client:
                    with client.websocket_connect(f"/projection/ws/{ROOM}/publish") as phone:
                        with client.websocket_connect(f"/projection/ws/{ROOM}/camera") as camera:
                            phone.send_json({"type": "record_command", "action": "start"})
                            take = camera.receive_json()["take"]
                            url = f"/projection/recordings/{ROOM}/{take}"
                            self.assertEqual(client.get(url).status_code, 404)
                            self.assertEqual(client.post(url, content=b"").status_code, 400)
                            self.assertEqual(
                                client.post(
                                    f"/projection/recordings/{ROOM}/" + "0" * 32, content=self.video
                                ).status_code,
                                404,
                            )
                            uploaded = client.post(
                                url, content=self.video, headers={"content-type": "video/webm"}
                            )
                            self.assertEqual(uploaded.status_code, 200, uploaded.text)
                            self.assertEqual(uploaded.json(), {"url": url})
                            self.assertFalse(
                                (output / f"{take}.webm").exists(),
                                "raw input is cleaned after conversion",
                            )
                            saved = client.get(url)
                            self.assertEqual(saved.status_code, 200)
                            self.assertTrue(saved.headers["content-type"].startswith("video/mp4"))
                            self.assertGreater(len(saved.content), 100)
                            phone.send_json({"type": "record_release"})
                            phone.send_json({"type": "record_command", "action": "start"})
                            self.assertNotEqual(camera.receive_json()["take"], take)
                            self.assertFalse(
                                (output / f"{take}.mp4").exists(),
                                "release removes the temporary MP4",
                            )
                            self.assertEqual(client.get(url).status_code, 404)
        self.assertNotIn(ROOM, rooms, "room closes after both connections leave")
