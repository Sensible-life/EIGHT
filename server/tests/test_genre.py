"""Genre suggestions for the user test: the files, the words a proposal gets, and the relay path."""

import tempfile
import unittest
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.display import genre
from app.display.state import rooms
from app.projection import router
from tests.test_decision import context as decision_context

ROOM = "c0ffee0123456789"


def suggestion(target="arm_l", **extra):
    return {"id": "p1", "kind": "suggestion", "target": target, "title": "Try your left arm",
            "detail": "It moved less.", "reason": "Arms were quiet.", **extra}


class GenreFileTests(unittest.TestCase):
    def test_every_shipped_genre_has_at_least_five_lines_in_both_languages(self):
        for name in genre.GENRES:
            lines = genre.load(name)
            self.assertGreaterEqual(len(lines), 5, name)
            for line in lines:
                self.assertIn(line["where"], ("arms", "legs", "any"), (name, line))
                self.assertTrue(line["ko"].strip(), (name, line))
                self.assertTrue(line["en"].strip(), (name, line))
                self.assertNotEqual(line["ko"], line["en"], (name, line))  # each shipped line has its own English

    def test_every_shipped_sentence_fits_the_voice_limit(self):
        for name in genre.GENRES:
            text = (genre.FOLDER / f"{name}.txt").read_text(encoding="utf-8-sig")
            for number, raw in enumerate(text.splitlines(), 1):
                self.assertLessEqual(len(raw), genre.MAX_TEXT, f"{name}.txt:{number}")
                for part in raw.split("|"):
                    self.assertLessEqual(len(part.strip()), genre.MAX_TEXT, f"{name}.txt:{number}")

    def test_comments_blanks_missing_tag_and_missing_english(self):
        folder = Path(self.enter(tempfile.TemporaryDirectory()))
        (folder / "locking.txt").write_text(
            "﻿# a comment\n"
            "\n"
            "   \n"
            "[팔] 팔 하나 | Arm one\n"
            "  # indented comment\n"
            "[다리] 다리 하나\n"
            "태그 없음 | No tag\n"
            "[전체]  전체 하나  |  Any one  \n"
            "[모름] 모르는 태그 | Unknown tag\n",
            encoding="utf-8",
        )
        self.assertEqual(genre.load("locking", folder), [
            {"where": "arms", "conds": [], "ko": "팔 하나", "en": "Arm one"},
            {"where": "legs", "conds": [], "ko": "다리 하나", "en": "다리 하나"},
            {"where": "any", "conds": [], "ko": "태그 없음", "en": "No tag"},
            {"where": "any", "conds": [], "ko": "전체 하나", "en": "Any one"},
            # an unknown first word is not a place: the line is for any time, and the word is a condition
            {"where": "any", "conds": ["모름"], "ko": "모르는 태그", "en": "Unknown tag"},
        ])
        self.assertEqual(genre.load("hiphop", folder), [])  # no file: nothing, no error

    def enter(self, cm):
        value = cm.__enter__()
        self.addCleanup(cm.__exit__, None, None, None)
        return value


class GenreApplyTests(unittest.TestCase):
    def setUp(self):
        self.folder = Path(self.enter(tempfile.TemporaryDirectory()))
        (self.folder / "locking.txt").write_text(
            "[전체] 전체 하나 | Any one\n"
            "[다리] 다리 하나 | Leg one\n"
            "[팔] 팔 하나 | Arm one\n"
            "[팔] 팔 둘 | Arm two\n"
            "[다리] 다리 둘 | Leg two\n",
            encoding="utf-8",
        )

    def enter(self, cm):
        value = cm.__enter__()
        self.addCleanup(cm.__exit__, None, None, None)
        return value

    def test_leaves_the_proposal_alone_without_a_known_genre_or_for_other_kinds(self):
        for state in ({}, {"genre": None}, {"genre": "ballet"}):
            proposal = suggestion()
            self.assertIs(genre.apply(state, proposal, self.folder), proposal)
            self.assertEqual(proposal, suggestion())
        state = {"genre": "locking"}
        help_proposal = suggestion(kind="help")
        self.assertIs(genre.apply(state, help_proposal, self.folder), help_proposal)
        self.assertIsNone(genre.apply(state, None, self.folder))
        self.assertNotIn("genre_used", state)

    def test_sets_words_in_both_languages_and_keeps_the_original_in_the_reason(self):
        state = {"genre": "locking"}
        original = suggestion("arm_r")
        result = genre.apply(state, original, self.folder)
        self.assertEqual(result["genre"], "locking")
        self.assertEqual(result["title"], "Arm one")
        self.assertEqual(result["titles"], {"ko": "팔 하나", "en": "Arm one"})
        self.assertEqual(result["detail"], "")
        self.assertIn("Arms were quiet.", result["reason"])
        self.assertIn("Try your left arm It moved less.", result["reason"])
        self.assertEqual((result["id"], result["kind"], result["target"]), ("p1", "suggestion", "arm_r"))
        self.assertEqual(original, suggestion("arm_r"))  # the input is not changed in place

    def test_limb_lines_come_first(self):
        self.assertEqual(genre.apply({"genre": "locking"}, suggestion("arm_l"), self.folder)["title"], "Arm one")
        self.assertEqual(genre.apply({"genre": "locking"}, suggestion("leg_r"), self.folder)["title"], "Leg one")
        self.assertEqual(genre.apply({"genre": "locking"}, suggestion(None), self.folder)["title"], "Any one")

    def test_no_repeats_until_all_used_then_start_over(self):
        state = {"genre": "locking"}
        said = [genre.apply(state, suggestion("arm_l"), self.folder)["title"] for _ in range(5)]
        # arms first, then the any-time line, then the rest of the file
        self.assertEqual(said[:3], ["Arm one", "Arm two", "Any one"])
        self.assertEqual(sorted(said), sorted(["Any one", "Leg one", "Arm one", "Arm two", "Leg two"]))
        again = genre.apply(state, suggestion("arm_l"), self.folder)["title"]
        self.assertEqual(again, "Arm one")
        self.assertEqual(state["genre_used"]["locking"], ["팔 하나"])

    def test_limb_lines_used_up_falls_back_to_any_then_others(self):
        state = {"genre": "locking"}
        legs = [genre.apply(state, suggestion("leg_l"), self.folder)["title"] for _ in range(3)]
        self.assertEqual(legs, ["Leg one", "Leg two", "Any one"])
        self.assertEqual(genre.apply(state, suggestion("arm_r"), self.folder)["title"], "Arm one")

    def test_shipped_files_with_no_dancing_seen_say_a_plain_line_limb_first(self):
        # nothing in movement memory: no condition holds, so the plain lines come first
        # (the limb's own, then the any-time ones, then the other limb's)
        for name in genre.GENRES:
            lines = genre.load(name)
            plain = [x for x in lines if not x["conds"]]
            self.assertTrue(plain, name)  # every shipped file has a fallback for a dancer not seen yet
            for target, where in (("arm_l", "arms"), ("leg_r", "legs")):
                first = genre.apply({"genre": name}, suggestion(target))
                own = [x for x in plain if x["where"] == where]
                anytime = [x for x in plain if x["where"] == "any"]
                wanted = (own or anytime or plain)[0]
                self.assertEqual(first["titles"], {"ko": wanted["ko"], "en": wanted["en"]}, (name, target))
                self.assertFalse(first["genreMovement"]["matched"], (name, target))
                self.assertEqual(first["genreMovement"]["line"], [], (name, target))


class GenreRelayTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(router)
        client = TestClient(app)
        self.client = client.__enter__()
        self.addCleanup(client.__exit__, None, None, None)
        self.addCleanup(rooms.pop, ROOM, None)

    def until(self, socket, test, limit=20):
        for _ in range(limit):
            packet = socket.receive_json()
            if test(packet):
                return packet
        self.fail("No matching packet")

    def test_genre_message_reaches_the_snapshot_and_the_button_proposal(self):
        with self.client.websocket_connect(f"/projection/ws/{ROOM}/view") as viewer:
            viewer.send_json({"type": "study_genre", "genre": "locking"})
            state = self.until(viewer, lambda p: p.get("type") == "study_state" and p["value"].get("genre"))
            self.assertEqual(state["value"]["genre"], "locking")
            self.assertEqual(rooms[ROOM]["genre"], "locking")

            rooms[ROOM]["decision_context"] = decision_context()
            viewer.send_json({"type": "intervention_trigger"})
            packet = self.until(viewer, lambda p: p.get("type") == "manual_intervention"
                                and (p.get("agent") or {}).get("proposal"))
            proposal = packet["agent"]["proposal"]
            self.assertEqual(proposal["genre"], "locking")
            self.assertIsInstance(proposal["titles"], dict)
            self.assertEqual(set(proposal["titles"]), {"ko", "en"})
            self.assertEqual(proposal["title"], proposal["titles"]["en"])
            self.assertEqual(proposal["detail"], "")

            # invalid genre is ignored; null turns it off
            viewer.send_json({"type": "study_genre", "genre": "ballet"})
            viewer.send_json({"type": "study_genre", "genre": None})
            state = self.until(viewer, lambda p: p.get("type") == "study_state" and p["value"].get("genre") != "locking")
            self.assertIsNone(state["value"]["genre"])  # "ballet" never reached the snapshot
            self.assertIsNone(rooms[ROOM]["genre"])
            self.assertNotIn("genre_used", rooms[ROOM])

    def test_only_the_view_role_sets_the_genre(self):
        with self.client.websocket_connect(f"/projection/ws/{ROOM}/view") as viewer:
            with self.client.websocket_connect(f"/projection/ws/{ROOM}/publish") as publisher:
                publisher.send_json({"type": "study_genre", "genre": "locking"})
                viewer.send_json({"type": "study_genre", "genre": "girls"})
                self.until(viewer, lambda p: p.get("type") == "study_state" and p["value"].get("genre"))
                self.assertEqual(rooms[ROOM]["genre"], "girls")


if __name__ == "__main__":
    unittest.main()
