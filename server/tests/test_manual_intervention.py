"""Display button → Python proposal generator → shared text intervention, without a camera."""

import json
import unittest
from pathlib import Path
from xml.etree import ElementTree
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.projection import router
from app.display.state import rooms
from app.display.interventions import ManualIntervention, current_observation
from app.display_agent import MovementGuide, Observation, ProposalText

ROOM = "bcdef0123456789a"


class ManualInterventionTests(unittest.TestCase):
    def test_button_needs_no_movement_or_automatic_warmup(self):
        controller = ManualIntervention()
        controller.trigger(None, 0)
        packet = controller.packet(0)
        self.assertEqual(packet["type"], "manual_intervention")
        proposal = packet["agent"]["proposal"]
        self.assertEqual(proposal["trigger"], "display_button")
        self.assertEqual(proposal["kind"], "suggestion")
        self.assertNotIn("symbol", proposal)
        self.assertIn("not a conclusion", proposal["reason"])
        self.assertEqual(
            controller.packet(600)["agent"]["proposal"]["id"],
            proposal["id"],
            "text remains until the user responds",
        )

    def test_fresh_observation_is_used_by_the_generator(self):
        class Generator:
            def generate(self, observation, target):
                self.seen = (observation, target)
                return ProposalText("Go low", "Use the next eight counts.", "")

        generator = Generator()
        controller = ManualIntervention(generator)
        observation = Observation(True, 0.8, 0.2, ("low",))
        controller.trigger(observation, 0)
        self.assertEqual(generator.seen, (observation, "low"))
        self.assertEqual(controller.packet(0)["agent"]["proposal"]["title"], "Go low")

    def test_retry_replaces_the_proposal_and_rejects_stale_choices(self):
        controller = ManualIntervention()
        controller.trigger(None, 0)
        first = controller.pending.copy()
        controller.trigger(None, 1)
        self.assertNotEqual(first["id"], controller.pending["id"])
        self.assertNotEqual(first["target"], controller.pending["target"])
        self.assertFalse(controller.respond(first["id"], "accept", 1))
        self.assertTrue(controller.respond(controller.pending["id"], "dismiss", 2))
        self.assertEqual(controller.packet(2)["agent"]["state"], "dismissed")
        self.assertEqual(controller.packet(8)["agent"]["state"], "observing")

    def test_disabled_suggestions_do_not_generate(self):
        controller = ManualIntervention()
        controller.set_enabled(False)
        controller.trigger(None, 0)
        self.assertEqual(controller.packet(0)["agent"]["state"], "paused")
        self.assertIsNone(controller.pending)
        controller.set_enabled(True)
        controller.trigger(None, 1)
        self.assertIsNotNone(controller.pending)

    def test_generator_failure_is_reported_without_an_old_proposal(self):
        class Broken:
            def generate(self, *_):
                raise RuntimeError("offline")

        controller = ManualIntervention(Broken())
        controller.trigger(None, 0)
        self.assertEqual(controller.packet(0)["agent"]["state"], "unavailable")
        self.assertIsNone(controller.pending)

    def test_stale_or_inactive_camera_data_is_not_claimed_as_evidence(self):
        guide = MovementGuide()
        guide.last_observation = Observation(True, 0.8, 0.2, ("low",))
        state = {
            "guide": guide,
            "last_at": 0,
            "last": json.dumps({"active": True, "body": {"upper": 0.8}}),
        }
        self.assertIs(current_observation(state, 1), guide.last_observation)
        self.assertIsNone(current_observation(state, 3))
        state["last"] = json.dumps({"active": False})
        self.assertIsNone(current_observation(state, 1))


class ManualInterventionRelayTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(router)
        # All room sockets share the server's event loop, as they do in uvicorn.
        self.client = self.enterContext(TestClient(app))

    def test_viewer_only_button_is_shared_and_survives_absent_tracking(self):
        with self.client.websocket_connect(f"/projection/ws/{ROOM}/view") as first:
            first.send_json({"type": "intervention_trigger"})
            proposal = first.receive_json()["agent"]["proposal"]
            with self.client.websocket_connect(f"/projection/ws/{ROOM}/view") as second:
                self.assertEqual(second.receive_json()["agent"]["proposal"]["id"], proposal["id"])
                first.send_json(
                    {
                        "type": "intervention_response",
                        "proposalId": proposal["id"],
                        "choice": "accept",
                    }
                )
                self.assertEqual(first.receive_json()["agent"]["state"], "accepted")
                self.assertEqual(second.receive_json()["agent"]["state"], "accepted")
                second.send_json({"type": "intervention_enabled", "enabled": False})
                self.assertEqual(first.receive_json()["agent"]["state"], "paused")
                self.assertEqual(second.receive_json()["agent"]["state"], "paused")
        self.assertNotIn(ROOM, rooms)

    def test_movement_packets_do_not_clear_the_button_proposal(self):
        with self.client.websocket_connect(f"/projection/ws/{ROOM}/view") as viewer:
            viewer.send_json({"type": "intervention_trigger"})
            proposal = viewer.receive_json()["agent"]["proposal"]
            with self.client.websocket_connect(f"/projection/ws/{ROOM}/publish") as publisher:
                publisher.send_json({"active": False, "cells": [0] * 64})
                self.assertFalse(viewer.receive_json()["active"])
                self.assertEqual(rooms[ROOM]["manual_intervention"].pending["id"], proposal["id"])

    def test_supplied_character_is_served_unchanged(self):
        response = self.client.get("/static/display/character.svg")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.headers["content-type"].startswith("image/svg+xml"))
        original = (
            Path(__file__).resolve().parents[2] / "outputs/character-motion/Character.animated.svg"
        )
        self.assertEqual(response.content, original.read_bytes())
        self.assertEqual(self.client.get("/static/display/not-an-asset.svg").status_code, 404)

    def test_display_draws_the_character_on_canvases_behind_and_in_front_of_the_eight(self):
        # the earlier body and orbit pictures are still served; the page now draws the character itself
        body = self.client.get("/static/display/character-body.svg")
        orbit = self.client.get("/static/display/eight-orbit.svg")
        self.assertEqual(body.status_code, 200)
        self.assertEqual(orbit.status_code, 200)
        body_svg = ElementTree.fromstring(body.content)
        self.assertFalse(any(node.get("class") == "ghost-ring" for node in body_svg.iter()))
        self.assertTrue(any(node.get("class") == "ghost-eye" for node in body_svg.iter()))
        orbit_svg = ElementTree.fromstring(orbit.content)
        self.assertEqual(orbit_svg.get("viewBox"), "0 0 983 112")
        page = self.client.get(f"/display/{ROOM}").text
        self.assertIn('id="character-back"', page)
        self.assertIn('id="character-front"', page)
        self.assertLess(page.index('id="character-back"'), page.index('aria-label="Figure eight"'))
        self.assertLess(page.index('aria-label="Figure eight"'), page.index('id="character-front"'))
        self.assertNotIn('id="orbit-back"', page)

    def test_display_revision_keeps_styles_assets_and_relative_imports_together(self):
        for revision in ("0123456789ab", "abcdef012345"):
            with patch("app.display.pages.display_revision", return_value=revision):
                response = self.client.get(f"/display/{ROOM}")
            self.assertEqual(response.headers["cache-control"], "no-cache")
            for asset in ("main.js", "guide.js", "character.js", "display.css"):
                if asset in ("main.js", "display.css"):
                    self.assertIn(f"/static/display/{revision}/{asset}", response.text)
                result = self.client.get(f"/static/display/{revision}/{asset}")
                self.assertEqual(result.status_code, 200)
                self.assertEqual(result.headers["cache-control"], "no-cache")
        self.assertIn("./guide.js", self.client.get("/static/display/main.js").text)
        self.assertIn("./character.js", self.client.get("/static/display/guide.js").text)
        self.assertEqual(self.client.get("/static/display/not-a-revision/main.js").status_code, 404)
