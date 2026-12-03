"""Button-triggered interventions, independent of the automatic eligibility policy.

Later, a condition evaluator can call the same trigger boundary. For now the
display button is the condition; neither a camera nor a publisher is required.
"""

import asyncio
import json
import time
from uuid import uuid4

from ..display_agent import (
    LocalPromptGenerator,
    Observation,
    ProposalGenerator,
    ProposalText,
    TARGETS,
)


class ManualIntervention:
    def __init__(self, generator: ProposalGenerator | None = None):
        self.generator = generator or LocalPromptGenerator()
        self.enabled = True
        self.pending: dict | None = None
        self.response: str | None = None
        self.response_until = 0.0
        self.sequence = 0

    def trigger(self, observation: Observation | None, now: float) -> None:
        if not self.enabled:
            return
        repeat_groups = observation.repetition if observation and observation.repetition else {}
        repeated = [(name, repeat_groups.get(name)) for name in ("arms", "legs")
                    if repeat_groups.get(name) and repeat_groups[name].get("similar") is True]
        chosen = repeated[self.sequence % len(repeated)] if repeated else None
        candidates = [
            target for target in TARGETS if observation and target in observation.underused
        ]
        target = chosen[1]["parts"][0] if chosen else (candidates or list(TARGETS))[self.sequence % len(candidates or TARGETS)]
        self.sequence += 1
        self.response = None
        self.response_until = 0.0
        context = observation or Observation(active=False)
        try:
            text = self.generator.generate(context, target)
            if not isinstance(text, ProposalText) or not all(
                isinstance(value, str) and 0 < len(value) <= limit
                for value, limit in ((text.title, 100), (text.detail, 200))
            ):
                raise ValueError("Invalid intervention text")
            reason = "You triggered this suggestion using the display button."
            reason += (
                " A less-used target from recent movement helped select the idea."
                if candidates and not chosen
                else ""
                if chosen
                else " This is an exploration idea, not a conclusion about your movement."
            )
            if chosen:
                category, evidence = chosen
                score = round(evidence["meanSimilarity"] * 100, 1)
                count = len(evidence["parts"])
                reason += f" Recent {category} comparison: {score}% average across {count} comparable side(s), a similar-movement candidate."
                if evidence.get("mirroredParts"):
                    reason += " This includes a mirrored comparison."
            self.pending = {
                "id": uuid4().hex,
                "kind": "suggestion",
                "trigger": "display_button",
                "target": target,
                "title": text.title,
                "detail": text.detail,
                "reason": reason,
            }
        except Exception:
            self.pending = None
            self.response = "unavailable"
            self.response_until = now + 5

    def respond(self, proposal_id: str, choice: str, now: float) -> bool:
        if (
            not self.pending
            or self.pending["id"] != proposal_id
            or choice not in ("accept", "dismiss")
        ):
            return False
        self.pending = None
        self.response = "accepted" if choice == "accept" else "dismissed"
        self.response_until = now + 5
        return True

    def set_enabled(self, enabled: bool) -> None:
        self.enabled = enabled
        self.pending = None
        self.response = None

    def packet(self, now: float) -> dict:
        responding = self.response is not None and now < self.response_until
        state = (
            "paused"
            if not self.enabled
            else "offered" if self.pending else self.response if responding else "observing"
        )
        return {
            "type": "manual_intervention",
            "agent": {"state": state, "mode": "manual", "proposal": self.pending, "soon": 0},
            "remainingMs": round(max(0, self.response_until - now) * 1000) if responding else None,
        }


def current_observation(state: dict, now: float) -> Observation | None:
    if state.get("last_at") is None or now - state["last_at"] >= 3 or not state.get("last"):
        return None
    previous = json.loads(state["last"])
    guide = state.get("guide")
    return (
        guide.last_observation
        if guide and previous.get("active") and previous.get("body")
        else None
    )


async def handle_intervention_message(state: dict, role: str, data: dict) -> bool:
    if role not in ("view", "publish") or data.get("type") not in (
        "intervention_trigger",
        "intervention_response",
        "intervention_enabled",
    ):
        return False
    if role == "publish" and data.get("type") != "intervention_response":
        return True
    controller = state.setdefault("manual_intervention", ManualIntervention())
    now = time.monotonic()
    if data["type"] == "intervention_trigger":
        controller.trigger(current_observation(state, now), now)
    elif data["type"] == "intervention_enabled":
        if type(data.get("enabled")) is not bool:
            return True
        controller.set_enabled(data["enabled"])
    elif not controller.respond(data.get("proposalId"), data.get("choice"), now):
        return True
    packet = json.dumps(controller.packet(now), allow_nan=False)
    recipients = list(state["viewers"])
    if state.get("publisher") is not None:
        recipients.append(state["publisher"])
    await asyncio.gather(*(viewer.send_text(packet) for viewer in recipients), return_exceptions=True)
    return True
