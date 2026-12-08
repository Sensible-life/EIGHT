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
from tests.test_movement_facts import danced, packet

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


def sharp_arms(**extra):
    """A locking dancer whose arms were sharp, on the beat, for the last 10 s: 'sharp' and 'onbeat' hold."""
    return {**danced([packet(arms=("reach", "sharp"))] * 20), "genre": "locking", **extra}


def stepping_untimed():
    """Moving enough, but legs stepping with no texture or timing: none of the test file's conditions hold."""
    return {**danced([packet(texture=None, timing=None, legs=("step", None))] * 20), "genre": "locking"}


class GenreApplyTests(unittest.TestCase):
    def setUp(self):
        self.folder = Path(self.enter(tempfile.TemporaryDirectory()))
        (self.folder / "locking.txt").write_text(
            "[전체·onbeat] 전체 하나 | Any one\n"
            "[다리·onbeat] 다리 하나 | Leg one\n"
            "[팔·sharp] 팔 하나 | Arm one\n"
            "[팔·sharp] 팔 둘 | Arm two\n"
            "[다리·onbeat] 다리 둘 | Leg two\n"
            "[팔·smooth] 부드럽게 | Smooth\n"
            "[전체] 일반 | Plain\n",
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

    def test_matched_line_sets_words_in_both_languages_and_keeps_the_original_in_the_reason(self):
        state = sharp_arms()
        original = suggestion("arm_r")
        result = genre.apply(state, original, self.folder)
        self.assertEqual(result["genre"], "locking")
        self.assertEqual(result["title"], "Arm one")
        self.assertEqual(result["titles"], {"ko": "팔 하나", "en": "Arm one"})
        self.assertEqual(result["detail"], "")
        self.assertEqual(result["genreMovement"]["line"], ["sharp"])
        self.assertTrue(result["genreMovement"]["matched"])
        self.assertIn("Arms were quiet.", result["reason"])
        self.assertIn("matched [sharp]", result["reason"])
        self.assertIn("Said instead of: Try your left arm It moved less.", result["reason"])
        self.assertEqual((result["id"], result["kind"], result["target"]), ("p1", "suggestion", "arm_r"))
        self.assertEqual(original, suggestion("arm_r"))  # the input is not changed in place

    def test_no_line_matched_keeps_the_general_suggestion(self):
        # nothing seen, or dancing none of the conditions describe; the line without conditions is never said
        for state in ({"genre": "locking"}, stepping_untimed()):
            original = suggestion("arm_l")
            result = genre.apply(state, original, self.folder)
            self.assertEqual(result["title"], "Try your left arm")
            self.assertEqual(result["detail"], "It moved less.")
            self.assertNotIn("genre", result)
            self.assertNotIn("titles", result)
            self.assertIsNone(result["genreMovement"]["line"])
            self.assertFalse(result["genreMovement"]["matched"])
            self.assertIsInstance(result["genreMovement"]["seen"], list)
            self.assertIn("Arms were quiet.", result["reason"])
            self.assertIn("no movement condition matched, so the general suggestion is kept", result["reason"])
            self.assertNotIn("Said instead of", result["reason"])
            self.assertEqual((result["id"], result["kind"], result["target"]), ("p1", "suggestion", "arm_l"))
            self.assertEqual(original, suggestion("arm_l"))  # the input is not changed in place
            self.assertEqual(state.get("genre_used", {}).get("locking", []), [])  # no line used up
        self.assertEqual(genre.apply({"genre": "locking"}, suggestion(), self.folder)["genreMovement"]["seen"],
                         ["not enough dancing seen"])

    def test_limb_lines_come_first_among_matched_lines(self):
        self.assertEqual(genre.apply(sharp_arms(), suggestion("arm_l"), self.folder)["title"], "Arm one")
        self.assertEqual(genre.apply(sharp_arms(), suggestion("leg_r"), self.folder)["title"], "Leg one")
        self.assertEqual(genre.apply(sharp_arms(), suggestion(None), self.folder)["title"], "Any one")

    def test_matched_lines_take_turns_then_start_over(self):
        state = sharp_arms()
        said = [genre.apply(state, suggestion("arm_l"), self.folder)["title"] for _ in range(5)]
        # arms first, then the other matched lines in file order; "Smooth" and "Plain" never match
        self.assertEqual(said, ["Arm one", "Arm two", "Any one", "Leg one", "Leg two"])
        again = genre.apply(state, suggestion("arm_l"), self.folder)["title"]
        self.assertEqual(again, "Arm one")
        self.assertEqual(state["genre_used"]["locking"], ["팔 하나"])

    def test_starting_over_forgets_only_the_matched_lines(self):
        # a line said earlier for other dancing stays used while the matched ones go round again
        state = sharp_arms(genre_used={"locking": ["부드럽게"]})
        said = [genre.apply(state, suggestion("arm_l"), self.folder)["title"] for _ in range(6)]
        self.assertEqual(said, ["Arm one", "Arm two", "Any one", "Leg one", "Leg two", "Arm one"])
        self.assertEqual(state["genre_used"]["locking"], ["부드럽게", "팔 하나"])

    def test_limb_lines_used_up_moves_on_to_the_other_matched_lines(self):
        state = sharp_arms()
        legs = [genre.apply(state, suggestion("leg_l"), self.folder)["title"] for _ in range(3)]
        self.assertEqual(legs, ["Leg one", "Leg two", "Any one"])
        self.assertEqual(genre.apply(state, suggestion("arm_r"), self.folder)["title"], "Arm one")

    def test_shipped_files_with_no_dancing_seen_keep_the_general_suggestion(self):
        # nothing in movement memory: no condition holds, so every genre leaves the words as they were
        for name in genre.GENRES:
            self.assertTrue(genre.load(name), name)
            for target in ("arm_l", "leg_r", None):
                state = {"genre": name}
                result = genre.apply(state, suggestion(target))
                self.assertEqual((result["title"], result["detail"]), ("Try your left arm", "It moved less."),
                                 (name, target))
                self.assertNotIn("titles", result, (name, target))
                self.assertEqual(result["genreMovement"],
                                 {"line": None, "matched": False, "seen": ["not enough dancing seen"]}, (name, target))
                self.assertEqual(state.get("genre_used", {}).get(name, []), [], (name, target))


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
            # sharp, repeating arms just now: the locking file's [팔·sharp·반복] lines match
            rooms[ROOM]["movement_memory"] = danced(
                [packet(arms=("reach", "sharp"), repeated=("arm_r",))] * 20)["movement_memory"]
            viewer.send_json({"type": "intervention_trigger"})
            message = self.until(viewer, lambda p: p.get("type") == "manual_intervention"
                                 and (p.get("agent") or {}).get("proposal"))
            proposal = message["agent"]["proposal"]
            self.assertEqual(proposal["genre"], "locking")
            self.assertIsInstance(proposal["titles"], dict)
            self.assertEqual(set(proposal["titles"]), {"ko", "en"})
            self.assertEqual(proposal["title"], proposal["titles"]["en"])
            self.assertEqual(proposal["detail"], "")
            self.assertTrue(proposal["genreMovement"]["matched"])
            self.assertEqual(proposal["genreMovement"]["line"], ["sharp", "반복"])

            # invalid genre is ignored; null turns it off
            viewer.send_json({"type": "study_genre", "genre": "ballet"})
            viewer.send_json({"type": "study_genre", "genre": None})
            state = self.until(viewer, lambda p: p.get("type") == "study_state" and p["value"].get("genre") != "locking")
            self.assertIsNone(state["value"]["genre"])  # "ballet" never reached the snapshot
            self.assertIsNone(rooms[ROOM]["genre"])
            self.assertNotIn("genre_used", rooms[ROOM])

    def test_button_proposal_with_no_dancing_seen_keeps_the_general_words(self):
        with self.client.websocket_connect(f"/projection/ws/{ROOM}/view") as viewer:
            viewer.send_json({"type": "study_genre", "genre": "locking"})
            self.until(viewer, lambda p: p.get("type") == "study_state" and p["value"].get("genre"))
            rooms[ROOM]["decision_context"] = decision_context()
            rooms[ROOM].pop("movement_memory", None)
            viewer.send_json({"type": "intervention_trigger"})
            message = self.until(viewer, lambda p: p.get("type") == "manual_intervention"
                                 and (p.get("agent") or {}).get("proposal"))
            proposal = message["agent"]["proposal"]
            self.assertNotIn("genre", proposal)
            self.assertNotIn("titles", proposal)
            self.assertIsInstance(proposal["title"], str)
            self.assertTrue(proposal["title"].strip())
            self.assertFalse(proposal["genreMovement"]["matched"])
            self.assertIsNone(proposal["genreMovement"]["line"])
            self.assertEqual(rooms[ROOM].get("genre_used", {}).get("locking", []), [])

    def test_only_the_view_role_sets_the_genre(self):
        with self.client.websocket_connect(f"/projection/ws/{ROOM}/view") as viewer:
            with self.client.websocket_connect(f"/projection/ws/{ROOM}/publish") as publisher:
                publisher.send_json({"type": "study_genre", "genre": "locking"})
                viewer.send_json({"type": "study_genre", "genre": "girls"})
                self.until(viewer, lambda p: p.get("type") == "study_state" and p["value"].get("genre"))
                self.assertEqual(rooms[ROOM]["genre"], "girls")


if __name__ == "__main__":
    unittest.main()
