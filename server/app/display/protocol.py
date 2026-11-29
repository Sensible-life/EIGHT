"""Validation of movement aggregates shared by phone, webcam and display.

Keep all optional analysis fields, including ones not rendered by today's UI.
"""

import math
from ..display_agent import TARGETS
from .state import LIMBS


def is_fraction(value):
    return type(value) in (int, float) and math.isfinite(value) and 0 <= value <= 1


MOVEMENT = {
    "speed": ("still", "slow", "medium", "fast"),
    "size": ("small", "medium", "large"),
    "direction": ("in place", "left", "right", "up", "down", "side to side", "up-down"),
    "texture": ("smooth", "sharp", None),
    "lead": ("head", "torso", "arm_l", "arm_r", "leg_l", "leg_r", "whole body", None),
    "timing": ("on beat", "off beat", "mixed", None),
}


def parse_movement(value):
    """Movement labels from app/src/tracking/labels.ts: exactly these keys, each one of its known words."""
    if not isinstance(value, dict) or set(value) != set(MOVEMENT):
        return None
    if any(
        not (value[k] is None or isinstance(value[k], str)) or value[k] not in words
        for k, words in MOVEMENT.items()
    ):
        return None
    return {k: value[k] for k in MOVEMENT}


PART = (
    {  # None in kind / speed / size: the part was not seen enough to say (labels.ts), never "still"
        "kind": (
            "hold",
            "reach",
            "circle",
            "swing",
            "shake",
            "step",
            "shift",
            "travel",
            "jump",
            "drop",
            None,
        ),
        "speed": (*MOVEMENT["speed"], None),
        "size": (*MOVEMENT["size"], None),
        "texture": MOVEMENT["texture"],
        "toward": ("up", "side", "down", None),
        "timing": MOVEMENT["timing"],
    }
)
PART_NAMES = ("arm_l", "arm_r", "leg_l", "leg_r", "torso")
SPACE = {
    "zone": ("left", "center", "right"),
    "level": ("low", "mid", "high"),
    "depth": ("near", "home", "far"),
    "weight": ("left", "center", "right"),
}


def _words(value, allowed):
    return all(
        (value[k] is None or isinstance(value[k], str)) and value[k] in words
        for k, words in allowed.items()
    )


def parse_parts(value):
    """What each body part did (app/src/tracking/labels.ts): the five parts, each with exactly the known keys and words."""
    if not isinstance(value, dict) or set(value) != set(PART_NAMES):
        return None
    if any(
        not isinstance(p, dict) or set(p) != set(PART) or not _words(p, PART)
        for p in value.values()
    ):
        return None
    return {name: {k: value[name][k] for k in PART} for name in PART_NAMES}


def parse_space(value):
    """Where the dancer is against the calibrated spot (app/src/tracking/labels.ts): known words, offsets in torso lengths."""
    numbers = ("x", "y", "width")
    if (
        not isinstance(value, dict)
        or set(value) != set(SPACE) | set(numbers)
        or not _words(value, SPACE)
    ):
        return None
    if any(
        type(value[k]) not in (int, float) or not math.isfinite(value[k]) or abs(value[k]) > 50
        for k in numbers
    ):
        return None
    return {k: value[k] for k in (*SPACE, *numbers)}


def parse_body(value):
    if not isinstance(value, dict):
        return None
    upper, lower, targets = value.get("upper"), value.get("lower"), value.get("underused")
    if (
        not is_fraction(upper)
        or not is_fraction(lower)
        or abs(upper + lower - 1) > 0.02
        or not isinstance(targets, list)
    ):
        return None
    if len(targets) > len(TARGETS) or any(
        not isinstance(x, str) or x not in TARGETS for x in targets
    ):
        return None
    body = {"upper": upper, "lower": lower, "underused": list(dict.fromkeys(targets))}
    # each limb's share of the movement, for the display's 8 (targets.ts limbShares): the recent window and the last
    # 8-count; optional, and dropped alone when malformed
    for key in ("limbs", "limbsNow"):
        limbs = value.get(key)
        if (
            isinstance(limbs, dict)
            and set(limbs) == set(LIMBS)
            and all(is_fraction(limbs[k]) for k in LIMBS)
            and abs(sum(limbs.values()) - 1) <= 0.02
        ):
            body[key] = {k: limbs[k] for k in LIMBS}
    return body


def parse_usage_history(value):
    if (
        not isinstance(value, dict)
        or not value
        or any(k not in TARGETS or not is_fraction(v) for k, v in value.items())
    ):
        return None
    return dict(value)


def parse_targets(value):
    """A list of the guide's targets (what the dancer just tried); anything else is dropped."""
    if (
        not isinstance(value, list)
        or len(value) > len(TARGETS)
        or any(not isinstance(x, str) or x not in TARGETS for x in value)
    ):
        return None
    return list(dict.fromkeys(value))
