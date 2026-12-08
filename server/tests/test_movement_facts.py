"""The last 90 s of dancing in a few words (movement_facts.py), and the genre lines those words pick (genre.py)."""

import tempfile
import time
import unittest
from pathlib import Path

from app.display import genre
from app.display.movement_facts import MIN_SAMPLES, SCOPES, STEP_S, WINDOW_S, WORDS, holds, remember, summarize


def part(kind="hold", texture=None, toward=None, timing=None):
    return {"kind": kind, "speed": None if kind == "hold" else "medium", "size": "medium",
            "texture": texture, "toward": toward, "timing": timing}


def packet(speed="medium", texture="sharp", timing="on beat", direction="in place", lower=0.5,
           arms=("hold", None), legs=("hold", None), torso=("hold", None), repeated=()):
    """A published packet as observations.py hands it to remember(): movement, parts, body, movementHistory."""
    return {
        "movement": {"speed": speed, "size": "medium", "direction": direction, "texture": texture,
                     "lead": "whole body", "timing": timing},
        "parts": {
            "arm_l": part(*arms), "arm_r": part(*arms),
            "leg_l": part(*legs), "leg_r": part(*legs),
            "torso": part(*torso),
        },
        "body": {"lower": lower},
        # as movementHistory.ts sends them: one sequence per part, repeatedPair the two repeated kinds or null
        "movementHistory": {"sequences": [{"part": p, "repeatedPair": ["reach", "shake"] if p in repeated else None,
                                           "observation": "seen"} for p in ("arm_l", "arm_r", "leg_l", "leg_r", "torso")]},
    }


def still():
    return packet(speed="still", texture=None, timing=None)


def feed(state, packets, start=1000.0):
    """One packet every STEP_S from start; returns the time of the last one."""
    t = start
    for i, p in enumerate(packets):
        t = start + i * STEP_S
        remember(state, p, t)
    return t


def danced(packets):
    """A state whose memory ends just now on the monotonic clock, as genre.apply() reads it."""
    state = {}
    feed(state, packets, time.monotonic() - len(packets) * STEP_S)
    return state


def facts(packets):
    state = {}
    now = feed(state, packets)
    return summarize(state, now)


class RememberTests(unittest.TestCase):
    def test_at_most_one_sample_every_half_second(self):
        state = {}
        remember(state, packet(), 100.0)
        remember(state, packet(), 100.2)  # too soon: dropped
        remember(state, packet(), 100.49)
        remember(state, packet(), 100.5)
        remember(state, packet(), 100.7)
        remember(state, packet(), 101.0)
        self.assertEqual([s["t"] for s in state["movement_memory"]], [100.0, 100.5, 101.0])

    def test_keeps_ninety_seconds(self):
        state = {}
        remember(state, packet(), 0.0)
        remember(state, packet(), 10.0)
        remember(state, packet(), 90.0)  # exactly 90 s after the first: still kept
        self.assertEqual([s["t"] for s in state["movement_memory"]], [0.0, 10.0, 90.0])
        remember(state, packet(), 95.0)
        self.assertEqual([s["t"] for s in state["movement_memory"]], [10.0, 90.0, 95.0])
        remember(state, packet(), 500.0)
        self.assertEqual([s["t"] for s in state["movement_memory"]], [500.0])

    def test_packets_without_movement_or_parts_are_skipped(self):
        state = {}
        for broken in ({}, {"movement": None, "parts": packet()["parts"]}, {"movement": packet()["movement"]}):
            remember(state, broken, 100.0)
        self.assertNotIn("movement_memory", state)

    def test_sample_keeps_what_the_words_need(self):
        state = {}
        remember(state, packet(arms=("reach", "sharp", "up"), lower=0.3, repeated=("arm_l",)), 5.0)
        sample = state["movement_memory"][0]
        self.assertEqual(sample["parts"]["arm_l"], ("reach", "sharp", "up"))
        self.assertEqual(sample["parts"]["leg_r"], ("hold", None, None))
        self.assertEqual(sample["lower"], 0.3)
        self.assertEqual(sample["repeated"], ["arm_l"])  # only the sequences flagged as a repeated pair
        self.assertEqual((sample["speed"], sample["texture"], sample["timing"], sample["direction"]),
                         ("medium", "sharp", "on beat", "in place"))

    def test_summary_ignores_samples_older_than_the_window(self):
        state = {}
        feed(state, [packet(arms=("reach", "sharp"))] * 10, start=0.0)
        self.assertTrue(summarize(state, 10.0)["enough"])
        self.assertFalse(summarize(state, 0.0 + 4.5 + WINDOW_S + 1)["enough"])  # all ten are past 90 s


class NotEnoughTests(unittest.TestCase):
    def assert_nothing_holds(self, summary):
        self.assertFalse(summary["enough"])
        for scope in SCOPES:
            for word in WORDS:
                self.assertFalse(holds(summary, scope, word), (scope, word))
                self.assertFalse(holds(summary, scope, "!" + word), (scope, "!" + word))

    def test_too_few_moving_samples(self):
        summary = facts([packet(arms=("reach", "sharp"), repeated=("arm_l",))] * (MIN_SAMPLES - 1))
        self.assertEqual(summary["samples"], MIN_SAMPLES - 1)
        self.assert_nothing_holds(summary)

    def test_only_stills_or_nothing(self):
        self.assert_nothing_holds(facts([still()] * 40))
        self.assert_nothing_holds(summarize({}, 100.0))

    def test_stills_do_not_count_towards_enough(self):
        summary = facts([still(), packet(arms=("reach", "sharp"))] * (MIN_SAMPLES - 1))
        self.assertEqual(summary["samples"], MIN_SAMPLES - 1)
        self.assertFalse(summary["enough"])

    def test_exactly_enough(self):
        summary = facts([packet(arms=("reach", "sharp"))] * MIN_SAMPLES)
        self.assertTrue(summary["enough"])
        self.assertEqual(summary["samples"], MIN_SAMPLES)


class PauseTests(unittest.TestCase):
    def test_trailing_pause_is_left_out(self):
        # 12 moving samples then a long wait for the suggestion: the wait is not "멈춤"
        summary = facts([packet(arms=("reach", "sharp"))] * 12 + [still()] * 30)
        self.assertTrue(summary["enough"])
        self.assertEqual(summary["samples"], 12)
        self.assertTrue(holds(summary, "any", "멈춤없음"))
        self.assertFalse(holds(summary, "any", "멈춤"))
        self.assertTrue(holds(summary, "any", "!멈춤"))

    def test_stills_between_moving_samples_count_as_held(self):
        summary = facts([packet(arms=("reach", "sharp"))] * 10 + [still()] * 4
                        + [packet(arms=("reach", "sharp"))] * 10 + [still()] * 10)
        self.assertEqual(summary["samples"], 20)
        self.assertTrue(holds(summary, "any", "멈춤"))  # 4 of 24 held
        self.assertFalse(holds(summary, "any", "멈춤없음"))

    def test_moving_with_every_part_holding_counts_as_held(self):
        summary = facts([packet(arms=("reach", "sharp"))] * 10 + [packet()] * 3 + [packet(arms=("reach", "sharp"))] * 3)
        self.assertTrue(holds(summary, "any", "멈춤"))  # 3 of 16 held
        self.assertFalse(holds(summary, "any", "멈춤없음"))

    def test_no_hold_needs_ten_samples(self):
        summary = facts([packet(arms=("reach", "sharp"))] * 9)
        self.assertTrue(summary["enough"])
        self.assertFalse(holds(summary, "any", "멈춤없음"))
        self.assertFalse(holds(summary, "any", "멈춤"))


class WordTests(unittest.TestCase):
    def test_arms_sharp_and_repeating_from_part_textures_and_repeated_pairs(self):
        varied = ["reach", "circle", "swing", "shake"]  # no kind dominates
        moves = [packet(texture=None, arms=(varied[i % 4], "sharp"), repeated=("arm_r",) if i in (3, 7) else ())
                 for i in range(12)]
        summary = facts(moves)
        self.assertTrue(holds(summary, "arms", "sharp"))
        self.assertFalse(holds(summary, "arms", "smooth"))
        self.assertTrue(holds(summary, "arms", "!smooth"))
        self.assertTrue(holds(summary, "arms", "반복"))
        self.assertFalse(holds(summary, "legs", "sharp"))  # legs held all along
        self.assertFalse(holds(summary, "legs", "반복"))
        self.assertFalse(holds(summary, "any", "sharp"))  # the whole-body texture was not seen

    def test_repeating_needs_two_flagged_samples_or_one_dominant_kind(self):
        varied = ["reach", "circle", "swing", "shake"]
        once = [packet(arms=(varied[i % 4], "sharp"), repeated=("arm_l",) if i == 5 else ()) for i in range(12)]
        self.assertFalse(holds(facts(once), "arms", "반복"))
        self.assertTrue(holds(facts(once), "arms", "!반복"))
        same = [packet(arms=("shake", "sharp"))] * 8
        self.assertTrue(holds(facts(same), "arms", "반복"))  # one kind in 8 or more active samples
        self.assertFalse(holds(facts(same[:7]), "arms", "반복"))  # too few to call it dominant

    def test_smooth_arms(self):
        summary = facts([packet(texture="smooth", arms=("circle", "smooth"))] * 8)
        self.assertTrue(holds(summary, "arms", "smooth"))
        self.assertFalse(holds(summary, "arms", "sharp"))
        self.assertTrue(holds(summary, "arms", "circle"))
        self.assertTrue(holds(summary, "any", "smooth"))

    def test_legs_step(self):
        summary = facts([packet(legs=("step", "sharp"), repeated=("leg_l",))] * 8)
        self.assertTrue(holds(summary, "legs", "step"))
        self.assertTrue(holds(summary, "legs", "반복"))
        self.assertFalse(holds(summary, "arms", "step"))  # arms held: nothing to share out
        self.assertFalse(holds(summary, "legs", "circle"))
        shift = facts([packet(legs=("shift", None))] * 8)
        self.assertTrue(holds(shift, "legs", "step"))

    def test_on_beat_and_off_beat(self):
        on = facts([packet(timing="on beat", arms=("reach", "sharp"))] * 8)
        self.assertTrue(holds(on, "any", "onbeat"))
        self.assertFalse(holds(on, "any", "offbeat"))
        off = facts([packet(timing="off beat" if i % 2 else "on beat", arms=("reach", "sharp")) for i in range(8)])
        self.assertTrue(holds(off, "any", "offbeat"))  # half off beat
        self.assertFalse(holds(off, "any", "onbeat"))  # half on beat is under 60%
        untimed = facts([packet(timing=None, arms=("reach", "sharp"))] * 8)
        self.assertFalse(holds(untimed, "any", "onbeat"))
        self.assertFalse(holds(untimed, "any", "offbeat"))

    def test_in_place_and_traveling(self):
        here = facts([packet(direction="in place", arms=("reach", "sharp"))] * 8)
        self.assertTrue(holds(here, "legs", "제자리"))
        self.assertFalse(holds(here, "legs", "이동"))
        side = facts([packet(direction="side to side", arms=("reach", "sharp"))] * 8)
        self.assertTrue(holds(side, "legs", "이동"))
        self.assertFalse(holds(side, "legs", "제자리"))
        walking = facts([packet(direction="in place", legs=("travel", None))] * 8)  # a travelling leg counts too
        self.assertTrue(holds(walking, "any", "이동"))
        self.assertFalse(holds(walking, "any", "제자리"))

    def test_level(self):
        flat = facts([packet(arms=("reach", "sharp"))] * 8)
        self.assertTrue(holds(flat, "legs", "높이그대로"))
        jumps = facts([packet(arms=("reach", "sharp"))] * 7 + [packet(legs=("jump", None))])
        self.assertFalse(holds(jumps, "legs", "높이그대로"))
        bouncing = facts([packet(direction="up-down", arms=("reach", "sharp"))] * 8)
        self.assertFalse(holds(bouncing, "legs", "높이그대로"))

    def test_leg_share(self):
        arms_only = facts([packet(lower=0.2, arms=("reach", "sharp"))] * 8)
        self.assertTrue(holds(arms_only, "legs", "다리덜씀"))
        self.assertFalse(holds(arms_only, "legs", "팔덜씀"))
        legs_only = facts([packet(lower=0.8, legs=("step", None))] * 8)
        self.assertTrue(holds(legs_only, "legs", "팔덜씀"))
        self.assertFalse(holds(legs_only, "legs", "다리덜씀"))
        even = facts([packet(lower=0.5, arms=("reach", "sharp"))] * 8)
        self.assertFalse(holds(even, "legs", "다리덜씀"))
        self.assertFalse(holds(even, "legs", "팔덜씀"))
        unknown = facts([packet(lower=None, arms=("reach", "sharp"))] * 8)
        self.assertFalse(holds(unknown, "legs", "다리덜씀"))
        self.assertFalse(holds(unknown, "legs", "팔덜씀"))

    def test_unknown_word_or_scope_never_holds(self):
        summary = facts([packet(arms=("reach", "sharp"), repeated=("arm_l",))] * 10)
        self.assertTrue(summary["enough"])
        for condition in ("sharpp", "!sharpp", "", "!", "모름"):
            self.assertFalse(holds(summary, "arms", condition), condition)
        self.assertFalse(holds(summary, "head", "sharp"))
        self.assertTrue(holds(summary, "arms", "sharp"))

    def test_notes_name_the_words_seen(self):
        summary = facts([packet(arms=("reach", "sharp"), repeated=("arm_l",))] * 10)
        self.assertIn("10 moving samples", summary["notes"])
        arms = next(n for n in summary["notes"] if n.startswith("arms: "))
        self.assertIn("sharp", arms)
        self.assertIn("반복", arms)
        self.assertEqual(facts([still()] * 3)["notes"], ["not enough dancing seen"])


def suggestion(target="arm_l"):
    return {"id": "p1", "kind": "suggestion", "target": target, "title": "Try your left arm",
            "detail": "It moved less.", "reason": "Arms were quiet."}


class GenreMovementTests(unittest.TestCase):
    def lines(self, name, where, conds):
        found = [x for x in genre.load(name) if x["where"] == where and x["conds"] == conds]
        self.assertTrue(found, (name, where, conds))
        return found

    def test_locking_sharp_repeating_arms_pick_the_lock_lines(self):
        wanted = self.lines("locking", "arms", ["sharp", "반복"])
        state = danced([packet(arms=("reach", "sharp"), repeated=("arm_r",))] * 20)
        state["genre"] = "locking"
        result = genre.apply(state, suggestion("arm_l"))
        self.assertEqual(result["titles"], {"ko": wanted[0]["ko"], "en": wanted[0]["en"]})
        self.assertEqual(result["genreMovement"]["line"], ["sharp", "반복"])
        self.assertTrue(result["genreMovement"]["matched"])
        self.assertTrue(any(n.startswith("arms: ") and "sharp" in n for n in result["genreMovement"]["seen"]))
        self.assertIn("matched [sharp·반복]", result["reason"])
        self.assertIn("Movement, last 90 s:", result["reason"])
        if len(wanted) > 1:  # the next suggestion takes the other line with the most conditions
            again = genre.apply(state, suggestion("leg_r"))
            self.assertEqual(again["titles"]["ko"], wanted[1]["ko"])
            self.assertTrue(again["genreMovement"]["matched"])

    def test_locking_with_no_dancing_seen_keeps_the_general_suggestion(self):
        for state in ({"genre": "locking"}, {"genre": "locking", **danced([still()] * 40)}):
            result = genre.apply(state, suggestion("arm_l"))
            self.assertEqual((result["title"], result["detail"]), ("Try your left arm", "It moved less."))
            self.assertNotIn("genre", result)
            self.assertNotIn("titles", result)
            self.assertEqual(result["genreMovement"],
                             {"line": None, "matched": False, "seen": ["not enough dancing seen"]})
            self.assertIn("no movement condition matched, so the general suggestion is kept", result["reason"])
            self.assertEqual(state.get("genre_used", {}).get("locking", []), [])

    def test_waacking_circling_repeating_arms(self):
        wanted = self.lines("waacking", "arms", ["circle", "반복"])
        state = danced([packet(texture="sharp", arms=("circle", "sharp"))] * 20)
        state["genre"] = "waacking"
        result = genre.apply(state, suggestion("leg_l"))
        self.assertEqual(result["titles"]["ko"], wanted[0]["ko"])
        self.assertEqual(result["genreMovement"]["line"], ["circle", "반복"])
        self.assertTrue(result["genreMovement"]["matched"])

    def test_hiphop_stepping_repeating_legs(self):
        wanted = self.lines("hiphop", "legs", ["step", "반복"])
        state = danced([packet(legs=("step", None), repeated=("leg_l",))] * 20)
        state["genre"] = "hiphop"
        result = genre.apply(state, suggestion("arm_r"))
        self.assertEqual(result["titles"]["ko"], wanted[0]["ko"])
        self.assertEqual(result["genreMovement"]["line"], ["step", "반복"])
        self.assertTrue(result["genreMovement"]["matched"])

    def test_more_conditions_first_then_the_proposals_limb(self):
        folder = self.enter_tempdir()
        (folder / "locking.txt").write_text(
            "[전체] 일반 | Plain\n"
            "[전체·onbeat] 박 | Beat\n"
            "[다리·onbeat] 다리 박 | Leg beat\n"
            "[팔·sharp·반복] 락 | Lock\n"
            "[팔·sharp·오타] 오타 | Typo\n",
            encoding="utf-8",
        )
        state = danced([packet(arms=("reach", "sharp"), repeated=("arm_r",))] * 20)
        state["genre"] = "locking"
        said = [genre.apply(state, suggestion("leg_r"), folder) for _ in range(5)]
        # only the matched lines, then round them again: the plain line and the typo are never said
        self.assertEqual([x["title"] for x in said], ["Lock", "Leg beat", "Beat", "Lock", "Leg beat"])
        self.assertEqual([x["genreMovement"]["matched"] for x in said], [True] * 5)
        self.assertEqual([x["genreMovement"]["line"] for x in said],
                         [["sharp", "반복"], ["onbeat"], ["onbeat"], ["sharp", "반복"], ["onbeat"]])

    def test_live_next_is_none_when_no_line_matches(self):
        now = time.monotonic()
        for state in ({"genre": "locking"}, {"genre": "locking", **danced([still()] * 40)}):
            out = genre.live(state, now)
            self.assertFalse(out["enough"])
            self.assertEqual(out["genre"], "locking")
            self.assertIsNone(out["next"])
            self.assertEqual(out["words"], {"arms": [], "legs": [], "any": []})
        for state in ({}, {"genre": None, **danced([packet(arms=("reach", "sharp"))] * 20)}, {"genre": "ballet"}):
            self.assertIsNone(genre.live(state, now)["next"])

    def test_live_next_is_the_first_unused_matched_line(self):
        wanted = self.lines("locking", "arms", ["sharp", "반복"])
        state = danced([packet(arms=("reach", "sharp"), repeated=("arm_r",))] * 20)
        state["genre"] = "locking"
        out = genre.live(state, time.monotonic())
        self.assertTrue(out["enough"])
        self.assertIn("sharp", out["words"]["arms"])
        self.assertEqual(out["next"], {"ko": wanted[0]["ko"], "conds": ["sharp", "반복"], "matched": True})
        self.assertNotIn("genre_used", state)  # looking does not use a line up
        if len(wanted) > 1:
            state["genre_used"] = {"locking": [wanted[0]["ko"]]}
            self.assertEqual(genre.live(state, time.monotonic())["next"]["ko"], wanted[1]["ko"])

    def enter_tempdir(self):
        cm = tempfile.TemporaryDirectory()
        value = cm.__enter__()
        self.addCleanup(cm.__exit__, None, None, None)
        return Path(value)


if __name__ == "__main__":
    unittest.main()
