"""Exercise raw webcam uploads and converted MP4 ownership without a camera or paid API."""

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

ROOM = "fedcba9876543210"
WINDOW = {'part':'arm_l','start':1,'end':3,'musicStart':2,'musicEnd':4,'amplitude':.3,'initial':[0,0,1,1],'points':[[0,.1,.2,.3] for _ in range(24)]}


class MotionWindowValidationTests(unittest.TestCase):
    def test_bounded_complete_descriptors(self):
        self.assertTrue(recordings.valid_motion_windows([WINDOW]))
        self.assertTrue(recordings.valid_motion_windows([WINDOW] * 160), 'a full 60 s take fits')
        self.assertFalse(recordings.valid_motion_windows([dict(WINDOW, points=[])]))
        self.assertFalse(recordings.valid_motion_windows([WINDOW] * 161))
        self.assertFalse(recordings.valid_motion_windows([dict(WINDOW, amplitude=float('nan'))]))


@unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg required")
class WebcamRecordingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with tempfile.TemporaryDirectory() as directory:
            video = Path(directory) / "camera.webm"
            subprocess.run(
                ["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=purple:s=64x64:d=2.5:r=15", "-c:v", "libvpx", str(video)],
                check=True,
            )
            cls.video = video.read_bytes()

    def app(self):
        app = FastAPI()
        app.include_router(router)
        return app

    def test_upload_conversion_download_and_release_belong_to_current_take(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            with patch.object(recordings, "RECORDINGS", output):
                with TestClient(self.app()) as client:
                    with client.websocket_connect(f"/projection/ws/{ROOM}/publish") as phone:
                        with client.websocket_connect(f"/projection/ws/{ROOM}/camera") as camera:
                            phone.send_json({"type": "record_command", "action": "start"})
                            take = camera.receive_json()["take"]
                            camera.send_json({'type':'record_event','state':'stopped','take':take,'motionWindows':[WINDOW]})
                            self.assertEqual(phone.receive_json()['motionWindows'], [WINDOW])
                            url = f"/projection/recordings/{ROOM}/{take}"
                            self.assertEqual(client.get(url).status_code, 404)
                            self.assertEqual(client.post(url, content=b"").status_code, 400)
                            self.assertEqual(client.post(f"/projection/recordings/{ROOM}/" + "0" * 32, content=self.video).status_code, 404)
                            uploaded = client.post(url, content=self.video, headers={"content-type": "video/webm"})
                            self.assertEqual(uploaded.status_code, 200, uploaded.text)
                            body = uploaded.json()
                            self.assertEqual(body["url"], url)
                            self.assertEqual(body["strip"]["url"], f"{url}/strip.jpg")
                            self.assertEqual((body["strip"]["count"], body["strip"]["interval"], body["strip"]["columns"]), (11, 0.25, 10))
                            self.assertFalse((output / f"{take}.webm").exists(), "raw input is cleaned after conversion")
                            saved = client.get(url)
                            self.assertEqual(saved.status_code, 200)
                            self.assertTrue(saved.headers["content-type"].startswith("video/mp4"))
                            self.assertGreater(len(saved.content), 100)
                            strip = client.get(f"{url}/strip.jpg")
                            self.assertEqual(strip.status_code, 200)
                            self.assertTrue(strip.headers["content-type"].startswith("image/jpeg"))
                            camera.send_json({'type': 'record_event', 'state': 'saved', 'take': take})
                            event = phone.receive_json()
                            self.assertEqual((event["state"], event["url"], event["strip"]["count"]), ("saved", url, 11))
                            phone.send_json({"type": "record_release", "take": take})
                            phone.send_json({"type": "record_command", "action": "start"})
                            self.assertNotEqual(camera.receive_json()["take"], take)
                            self.assertFalse((output / f"{take}.mp4").exists(), "release removes the temporary MP4")
                            self.assertFalse((output / f"{take}.jpg").exists(), "and its thumbnails")
                            self.assertEqual(client.get(url).status_code, 404)
        self.assertNotIn(ROOM, rooms, "room closes after both connections leave")

    def test_next_take_records_while_the_previous_one_converts(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            with patch.object(recordings, "RECORDINGS", output):
                with TestClient(self.app()) as client:
                    with client.websocket_connect(f"/projection/ws/{ROOM}/publish") as phone:
                        with client.websocket_connect(f"/projection/ws/{ROOM}/camera") as camera:
                            phone.send_json({"type": "record_command", "action": "start"})
                            first = camera.receive_json()["take"]
                            camera.send_json({'type': 'record_event', 'state': 'stopped', 'take': first})
                            self.assertEqual(phone.receive_json()['take'], first)
                            # The first take has not been uploaded yet; the camera is already free.
                            phone.send_json({"type": "record_command", "action": "start"})
                            second = camera.receive_json()["take"]
                            self.assertNotEqual(first, second)
                            camera.send_json({'type': 'record_event', 'state': 'started', 'take': second})
                            self.assertEqual(phone.receive_json(), {"type": "record_event", "state": "started", "take": second})
                            phone.send_json({"type": "record_release", "take": second})  # never releases a take being recorded
                            self.assertEqual(client.post(f"/projection/recordings/{ROOM}/{first}", content=self.video).status_code, 200)
                            camera.send_json({'type': 'record_event', 'state': 'saved', 'take': first})
                            self.assertEqual(phone.receive_json()["url"], f"/projection/recordings/{ROOM}/{first}")
                            phone.send_json({"type": "record_command", "action": "stop"})
                            self.assertEqual(camera.receive_json(), {"type": "record_command", "action": "stop", "take": second})
                            camera.send_json({'type': 'record_event', 'state': 'saved', 'take': second})
                            self.assertEqual(phone.receive_json()["state"], "error", "saved before conversion is an error, not a broken URL")
                            phone.send_json({"type": "record_release", "take": first})
                            phone.send_json({"type": "record_release", "take": first})  # twice is harmless
                        # The camera left; the phone is still here. Leaving releases every take.
            self.assertEqual(list(output.iterdir()), [], "nothing is left on disk")

    def test_bounded_takes_and_camera_loss(self):
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(recordings, "RECORDINGS", Path(directory)):
                with TestClient(self.app()) as client:
                    with client.websocket_connect(f"/projection/ws/{ROOM}/publish") as phone:
                        with client.websocket_connect(f"/projection/ws/{ROOM}/camera") as camera:
                            for _ in range(recordings.MAX_TAKES):
                                phone.send_json({"type": "record_command", "action": "start"})
                                take = camera.receive_json()["take"]
                                camera.send_json({'type': 'record_event', 'state': 'stopped', 'take': take})
                                phone.receive_json()
                            phone.send_json({"type": "record_command", "action": "start"})
                            self.assertIn("Too many", phone.receive_json()["message"])
                            phone.send_json({"type": "record_release"})  # an older app releases everything at once
                            phone.send_json({"type": "record_command", "action": "start"})
                            take = camera.receive_json()["take"]
                        event = phone.receive_json()
                        self.assertEqual((event["state"], event["take"]), ("error", take), "the take being recorded is lost with the camera")


if __name__ == "__main__":
    unittest.main()
