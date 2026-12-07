"""Validation of movement aggregates shared by phone, webcam and display.

Keep all optional analysis fields, including ones not rendered by today's UI.
"""

import math
from ..display_agent import TARGETS
from .state import LIMBS
from .similarity import METHOD, valid_counts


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


def parse_movement_history(value):
    """Validate bounded, aggregate-only webcam history; no raw landmarks."""
    if not isinstance(value, dict) or set(value) != {"version", "clock", "observedAt", "balance", "motion", "events", "sequences", "transitions", "note"}:
        return None
    if value["version"] != 1 or value["clock"] != "webcam_monotonic_seconds":
        return None
    def valid(x, depth=0):
        if depth > 6:
            return False
        if x is None or type(x) is bool:
            return True
        if type(x) in (float, int):
            return math.isfinite(x) and abs(x) <= 1e9
        if isinstance(x, str):
            return len(x) <= 200
        if isinstance(x, list):
            return len(x) <= 48 and all(valid(v, depth + 1) for v in x)
        if isinstance(x, dict):
            return len(x) <= 16 and all(isinstance(k, str) and len(k) <= 40 and valid(v, depth + 1) for k, v in x.items())
        return False
    return value if valid(value) else None


def parse_repetition(value):
    """Accept bounded similarity summaries only; joint trajectories stay on the client."""
    if not isinstance(value, dict) or set(value) != {"version", "method", "threshold", "windowCounts", "status", "matches"}:
        return None
    if (value["version"], value["method"]) not in ((2, "normalized_2d_trajectory_dtw"), (3, "beat_aligned_kinematics_v3"), (4, "beat_aligned_kinematics_v4"), (5, METHOD)) or not is_fraction(value["threshold"]) or value["windowCounts"] != 4 or value["status"] not in ("waiting_for_beat", "collecting", "ready"):
        return None
    def number(x, limit):
        return type(x) in (int, float) and math.isfinite(x) and 0 <= x <= limit
    if not isinstance(value["matches"], list) or len(value["matches"]) > 4:
        return None
    seen_parts = set()
    for m in value["matches"]:
        if not isinstance(m, dict) or set(m) - {"counts"} != {"part", "similarity", "mirrored", "relation", "current", "previous", "amplitudeRatio", "durationRatio", "postureDistance"}:
            return None
        if ("counts" in m and not valid_counts(m["counts"])) or (value["version"] >= 3 and "counts" not in m):
            return None
        if m["part"] not in LIMBS or not is_fraction(m["similarity"]) or type(m["mirrored"]) is not bool or m["relation"] not in ("same_candidate", "variation_candidate", "different"):
            return None
        if m["part"] in seen_parts:
            return None
        seen_parts.add(m["part"])
        if not number(m["amplitudeRatio"], 100) or not number(m["durationRatio"], 100) or not number(m["postureDistance"], 100):
            return None
        for key in ("current", "previous"):
            interval = m[key]
            if not isinstance(interval, dict) or set(interval) != {"start", "end", "musicStart", "musicEnd"} or not number(interval["start"], 1e9) or not number(interval["end"], 1e9) or interval["end"] <= interval["start"] or not number(interval["musicStart"], 86400) or not number(interval["musicEnd"], 86400) or interval["musicEnd"] <= interval["musicStart"]:
                return None
        if m["previous"]["end"] > m["current"]["start"] + .001:
            return None
    return value


def summarize_repetition(repetition):
    """Summarize arms and legs independently, grouped by the same pair of windows."""
    if not repetition or repetition.get("status") != "ready":
        return None
    def summarize(prefix):
        groups = {}
        for match in repetition["matches"]:
            if not match["part"].startswith(prefix):
                continue
            previous, current = match["previous"], match["current"]
            key = (previous["start"], previous["end"], current["start"], current["end"], match["mirrored"] if repetition["version"] >= 5 else None)
            groups.setdefault(key, []).append(match)
        if not groups:
            return None
        group = max(groups.values(), key=lambda items: (len(items), items[0]["previous"]["end"]))
        mean = sum(item["similarity"] for item in group) / len(group)
        return {"meanSimilarity": round(mean, 3), "threshold": 0.5, "similar": (all(item["similarity"] >= .5 for item in group) if repetition["version"] >= 5 else mean >= .5),
                "parts": [item["part"] for item in group],
                "mirroredParts": [item["part"] for item in group if item["mirrored"]],
                "previous": group[0]["previous"], "current": group[0]["current"]}
    arms, legs = summarize("arm_"), summarize("leg_")
    return {"arms": arms, "legs": legs} if arms or legs else None
