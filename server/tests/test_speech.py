"""The character's suggestion read aloud (display/speech.py): only the room's current suggestion, cached, key kept inside."""

import contextlib
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.projection import router
from app.display import speech
from app.display.state import rooms

ROOM = "abcdef0123456789"
AUDIO = b"ID3fake-mp3"
META = {"cost": "17", "requestId": "req-1", "traceId": "trace-1"}


class SpeechTests(unittest.TestCase):
    def enter(self, context):  # unittest's enterContext arrived in Python 3.11; this runs on 3.10 too
        stack = contextlib.ExitStack()
        self.addCleanup(stack.close)
        return stack.enter_context(context)

    def setUp(self):
        app = FastAPI()
        app.include_router(router)
        self.client = self.enter(TestClient(app))
        self.cache = Path(self.enter(tempfile.TemporaryDirectory()))
        self.enter(patch.object(speech, "CACHE", self.cache))
        self.config = {"key": "KEY123", "voice": "v1", "model": "m1"}
        self.enter(patch.object(speech, "settings", lambda *a, **k: dict(self.config)))
        self.synth = self.enter(patch.object(speech, "synthesize", return_value=(AUDIO, META)))
        self.enter(patch.object(speech, "warm"))  # no real connection from the tests
        speech.status.update(lastError=None, lastCost=None, lastRequestId=None, lastTraceId=None)
        rooms[ROOM] = {"manual_intervention": SimpleNamespace(pending={"id": "p1", "kind": "suggestion"}), "guide": None}
        self.addCleanup(rooms.pop, ROOM, None)

    def say(self, proposal="p1", text="같은 발을 한 번 더 디뎌 볼까요?", room=ROOM):
        return self.client.post(f"/projection/speech/{room}", json={"proposalId": proposal, "text": text})

    def test_no_key_is_503_and_no_call(self):
        self.config["key"] = ""
        self.assertEqual(self.say().status_code, 503)
        self.synth.assert_not_called()
        self.assertFalse(self.client.get("/projection/speech/status").json()["configured"])

    def test_unknown_room_404(self):
        self.assertEqual(self.say(room="0123456789abcdef").status_code, 404)

    def test_bad_body_400(self):
        r = self.client.post(f"/projection/speech/{ROOM}", json={"proposalId": "p1"})
        self.assertEqual(r.status_code, 400)
        self.assertEqual(self.say(text="").status_code, 400)
        self.assertEqual(self.say(text="가" * 201).status_code, 400)
        self.synth.assert_not_called()

    def test_only_the_current_suggestion(self):
        self.assertEqual(self.say("p2").status_code, 409)
        rooms[ROOM]["manual_intervention"].pending = None
        rooms[ROOM]["guide"] = SimpleNamespace(pending={"id": "g1", "kind": "help"})
        self.assertEqual(self.say("g1").status_code, 409, 'the "…" question is not read')
        rooms[ROOM]["guide"].pending = {"id": "g2", "kind": "suggestion"}
        self.assertEqual(self.say("g2").status_code, 200, "the automatic guide's suggestion is read too")
        self.synth.assert_called_once()

    def test_generates_once_then_cache(self):
        first, second = self.say(), self.say()
        self.assertEqual((first.status_code, second.status_code), (200, 200))
        self.assertEqual((first.content, second.content), (AUDIO, AUDIO))
        self.assertEqual(first.headers["content-type"], "audio/mpeg")
        self.synth.assert_called_once_with("같은 발을 한 번 더 디뎌 볼까요?", "v1", "m1", "KEY123")
        self.assertEqual(len(list(self.cache.glob("*.mp3"))), 1)
        state = self.client.get("/projection/speech/status").json()
        self.assertEqual((state["lastCost"], state["lastRequestId"], state["lastTraceId"]), ("17", "req-1", "trace-1"),
                         "the call's charged characters and ids, for debugging")
        self.assertEqual((state["voice"], state["model"]), ("v1", "m1"))

    def test_defaults_are_the_users_sample(self):
        self.assertEqual(speech.DEFAULT_VOICE, "JBFqnCBsd6RMkjVDRZzb")
        self.assertEqual(speech.DEFAULT_MODEL, "eleven_v4_turbo")

    def test_third_text_refused(self):
        self.assertEqual(self.say(text="Try it?").status_code, 200)
        self.assertEqual(self.say(text="해 볼까요?").status_code, 200)
        self.assertEqual(self.say(text="Something else").status_code, 429)
        self.assertEqual(self.synth.call_count, 2)
        rooms[ROOM]["manual_intervention"].pending = {"id": "p9", "kind": "suggestion"}
        self.assertEqual(self.say("p9", "Something else").status_code, 200, "a new proposal starts over")

    def test_key_never_returned(self):
        self.synth.side_effect = RuntimeError("boom KEY123")
        r = self.say()
        self.assertEqual(r.status_code, 503)
        self.assertNotIn("KEY123", r.text)
        state = self.client.get("/projection/speech/status").json()
        self.assertTrue(state["configured"])
        self.assertNotIn("KEY123", str(state))
        self.assertTrue(state["lastError"])

    def test_cache_keeps_300_newest(self):
        for i in range(301):
            f = self.cache / f"{i:032d}.mp3"
            f.write_bytes(b"x")
            os.utime(f, (1000 + i, 1000 + i))
        self.assertEqual(self.say().status_code, 200)
        files = list(self.cache.glob("*.mp3"))
        self.assertEqual(len(files), 300)
        self.assertFalse((self.cache / f"{0:032d}.mp3").exists())
        self.assertFalse((self.cache / f"{1:032d}.mp3").exists())


class SettingsTests(unittest.TestCase):
    def test_settings_env_then_file(self):
        with tempfile.TemporaryDirectory() as d:
            env = Path(d) / ".env"
            env.write_text("# note\nELEVENLABS_API_KEY=abc\nELEVENLABS_VOICE_ID=\n", encoding="utf-8")
            with patch.dict(os.environ, {"ELEVENLABS_API_KEY": "", "ELEVENLABS_VOICE_ID": "", "ELEVENLABS_MODEL_ID": ""}):
                s = speech.settings(env)
                self.assertEqual((s["key"], s["voice"], s["model"]), ("abc", speech.DEFAULT_VOICE, speech.DEFAULT_MODEL))
            with patch.dict(os.environ, {"ELEVENLABS_API_KEY": "xyz"}):
                self.assertEqual(speech.settings(env)["key"], "xyz")
            self.assertEqual(speech.settings(Path(d) / "missing.env")["key"], os.environ.get("ELEVENLABS_API_KEY", ""))


if __name__ == "__main__":
    unittest.main()
