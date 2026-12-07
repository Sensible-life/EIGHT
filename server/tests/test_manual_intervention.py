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
from tests.test_decision import context as decision_context

ROOM = "bcdef0123456789a"


class ManualInterventionTests(unittest.TestCase):
    def test_pending_proposal_remains_until_response(self):
        c = ManualIntervention(); c.pending = {'id':'a','title':'A'}
        self.assertEqual(c.packet(600)['agent']['proposal']['id'],'a')
        self.assertFalse(c.respond('stale','accept',601))
        self.assertFalse(c.respond('a','invalid',601))
        self.assertTrue(c.respond('a','dismiss',601))
        self.assertEqual(c.packet(602)['agent']['state'],'dismissed')
        self.assertEqual(c.packet(607)['agent']['state'],'observing')

    def test_pause_clears_the_proposal(self):
        c = ManualIntervention(); c.pending = {'id':'a'}; c.set_enabled(False)
        self.assertIsNone(c.pending)
        self.assertEqual(c.packet(0)['agent']['state'],'paused')


class ManualInterventionRelayTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        app.include_router(router)
        # All room sockets share the server's event loop, as they do in uvicorn.
        self.client = self.enterContext(TestClient(app))

    def agent(self, socket):
        for _ in range(10):
            packet = socket.receive_json()
            if packet.get('type') == 'manual_intervention': return packet
        self.fail('No intervention packet')

    def test_viewer_only_button_is_shared_and_survives_absent_tracking(self):
        with self.client.websocket_connect(f"/projection/ws/{ROOM}/view") as first:
            rooms[ROOM]["decision_context"] = decision_context()
            first.send_json({"type": "intervention_trigger"})
            proposal = self.agent(first)["agent"]["proposal"]
            with self.client.websocket_connect(f"/projection/ws/{ROOM}/view") as second:
                self.assertEqual(self.agent(second)["agent"]["proposal"]["id"], proposal["id"])
                first.send_json(
                    {
                        "type": "intervention_response",
                        "proposalId": proposal["id"],
                        "choice": "accept",
                    }
                )
                self.assertEqual(self.agent(first)["agent"]["state"], "accepted")
                self.assertEqual(self.agent(second)["agent"]["state"], "accepted")
                second.send_json({"type": "intervention_enabled", "enabled": False})
                self.assertEqual(self.agent(first)["agent"]["state"], "paused")
                self.assertEqual(self.agent(second)["agent"]["state"], "paused")
        self.assertNotIn(ROOM, rooms)

    def test_movement_packets_do_not_clear_the_button_proposal(self):
        with self.client.websocket_connect(f"/projection/ws/{ROOM}/view") as viewer:
            rooms[ROOM]["decision_context"] = decision_context()
            viewer.send_json({"type": "intervention_trigger"})
            proposal = self.agent(viewer)["agent"]["proposal"]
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
