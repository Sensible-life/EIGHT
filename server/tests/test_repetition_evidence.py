import unittest

from app.display.protocol import parse_repetition, summarize_repetition
from app.display.interventions import ManualIntervention
from app.display_agent import Observation, ProposalText


def match(part, score, previous=(0, 4), mirrored=False):
    def interval(start, end):
        return {"start": start, "end": end, "musicStart": start, "musicEnd": end}
    return {"part": part, "similarity": score, "mirrored": mirrored, "relation": "different",
            "previous": interval(*previous), "current": interval(4, 8),
            "amplitudeRatio": 1, "durationRatio": 1, "postureDistance": 0}


def packet(matches, status="ready"):
    return {"version": 2, "method": "normalized_2d_trajectory_dtw", "threshold": .5,
            "windowCounts": 4, "status": status, "matches": matches}


class EvidenceTests(unittest.TestCase):
    def test_mean_threshold_missing_and_different_windows(self):
        self.assertIsNone(summarize_repetition(parse_repetition(packet([]))))
        matches = [match("arm_l", .846), match("arm_r", .858, mirrored=True), match("leg_l", .1, (1, 4))]
        evidence = summarize_repetition(parse_repetition(packet(matches)))
        self.assertEqual(evidence["arms"]["meanSimilarity"], .852)
        self.assertTrue(evidence["arms"]["similar"])
        self.assertEqual(evidence["arms"]["parts"], ["arm_l", "arm_r"])
        self.assertEqual(evidence["arms"]["mirroredParts"], ["arm_r"])
        self.assertFalse(evidence["legs"]["similar"])
        self.assertTrue(summarize_repetition(packet([match("arm_l", .4), match("arm_r", .6)]))["arms"]["similar"])
        self.assertFalse(summarize_repetition(packet([match("arm_l", .499)]))["arms"]["similar"])
        self.assertIsNone(summarize_repetition(packet(matches, status="collecting")))

    def test_manual_generator_gets_evidence_but_no_automatic_trigger(self):
        evidence = summarize_repetition(packet([match("arm_l", .846), match("arm_r", .858, mirrored=True)]))
        class Generator:
            def generate(self, observation, target):
                self.observation = observation
                return ProposalText("Try a variation", "Change the direction.", "")
        generator = Generator()
        controller = ManualIntervention(generator)
        self.assertIsNone(controller.pending)
        controller.trigger(Observation(active=True, repetition=evidence), 0)
        self.assertEqual(generator.observation.repetition, evidence)
        self.assertIn("85.2%", controller.pending["reason"])
        self.assertIn("mirrored", controller.pending["reason"])
        controller.trigger(Observation(active=True, repetition={**evidence, "arms": {**evidence['arms'], "similar": False}}), 1)
        self.assertNotIn("85.2%", controller.pending["reason"])

    def test_default_generator_uses_each_category_and_alternates(self):
        evidence = summarize_repetition(packet([match("arm_l", .6), match("arm_r", .8), match("leg_l", .8), match("leg_r", .4)]))
        controller = ManualIntervention()
        context = Observation(active=True, repetition=evidence)
        controller.trigger(context, 0)
        self.assertIn("arm movement", controller.pending["title"])
        self.assertIn("70.0%", controller.pending["reason"])
        controller.trigger(context, 1)
        self.assertIn("leg movement", controller.pending["title"])
        self.assertIn("60.0%", controller.pending["reason"])
        leg_only = summarize_repetition(packet([match("leg_l", .5)]))
        controller.trigger(Observation(active=True, repetition=leg_only), 2)
        self.assertIn("leg movement", controller.pending["title"])
        self.assertIn("1 comparable side", controller.pending["reason"])

if __name__ == "__main__":
    unittest.main()
