"""Shared proposal/response transport. Content comes only from the evidence policy."""

import asyncio
import json
import time
from ..display_agent import Observation


class ManualIntervention:
    def __init__(self):
        self.enabled = True
        self.pending: dict | None = None
        self.response: str | None = None
        self.response_until = 0.0
        self.feedback = None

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
            **({'decisionFeedback': self.feedback} if self.feedback else {}),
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
    from .study import active, clear_proposal, record_response, send_all, snapshot
    from .decision import select, feedback_record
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
        if not controller.enabled:
            return True
        if active(state):
            await send_all(state, snapshot(state))
            return True  # Facilitator phases, not a manual button, determine UT timing.
        if state.get('decision_context'):
            context = state['decision_context']
            controller.pending, trace = select(state, {'projectId':context['projectId']}, {'reasons':['display_button']})
            from .genre import apply as genre_words
            controller.pending = genre_words(state, controller.pending)  # the participant's genre: words only
            controller.feedback = feedback_record(controller.pending, 'shown')
            controller.response = None if controller.pending else 'unavailable'
            controller.response_until = now + 5
            state['last_decision'] = {'type':'intervention_decision','value':trace}
            await send_all(state, state['last_decision'])
        else:
            controller.pending = None
            controller.response = 'unavailable'
            controller.response_until = now + 5
    elif data["type"] == "intervention_enabled":
        if type(data.get("enabled")) is not bool:
            return True
        if active(state):
            clear_proposal(state, 'user_toggle')
        controller.set_enabled(data["enabled"])
    else:
        proposal = controller.pending
        if not controller.respond(data.get("proposalId"), data.get("choice"), now):
            return True
        record_response(state, proposal, data['choice'])
        controller.feedback = feedback_record(proposal, data['choice'])
        if controller.feedback:
            responses = state.setdefault('decision_responses', {})
            responses[proposal['id']] = controller.feedback
            while len(responses)>200: del responses[next(iter(responses))]
    packet = json.dumps(controller.packet(now), allow_nan=False)
    recipients = list(state["viewers"])
    if state.get("publisher") is not None:
        recipients.append(state["publisher"])
    await asyncio.gather(*(viewer.send_text(packet) for viewer in recipients), return_exceptions=True)
    if active(state):
        await send_all(state, snapshot(state))
    return True
