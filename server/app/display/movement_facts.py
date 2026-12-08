"""What the dancer has been doing, in a few words a genre suggestion can ask about (server/genres/README.md).

Every published camera packet adds one sample (at most two a second); a suggestion asks for the summary of the last
90 seconds of dancing. The pause the suggestion follows (often 30 s of waiting) is left out: only the samples up to
the last moving one count. The words are guesses from the camera's 4-second labels (labels.ts), never a recognised
move: "arms sharp and repeating" is how a lock looks to it, not proof of one.
"""
WINDOW_S = 90
STEP_S = 0.5
MIN_SAMPLES = 6  # fewer moving samples than this: no word is true (the genre file falls back to its plain lines)
SCOPES = {"arms": ("arm_l", "arm_r"), "legs": ("leg_l", "leg_r"), "any": ("arm_l", "arm_r", "leg_l", "leg_r", "torso")}
WORDS = ("sharp", "smooth", "반복", "step", "circle", "reach", "onbeat", "offbeat", "이동", "제자리", "높이그대로",
         "멈춤", "멈춤없음", "다리덜씀", "팔덜씀")


def remember(state: dict, packet: dict, now: float) -> None:
    movement, parts = packet.get("movement"), packet.get("parts")
    if not movement or not parts:
        return
    memory = state.setdefault("movement_memory", [])
    if memory and now - memory[-1]["t"] < STEP_S:
        return
    history = packet.get("movementHistory") or {}
    memory.append({
        "t": now,
        "speed": movement.get("speed"),
        "texture": movement.get("texture"),
        "timing": movement.get("timing"),
        "direction": movement.get("direction"),
        "parts": {name: (p.get("kind"), p.get("texture"), p.get("toward")) for name, p in parts.items()},
        "lower": (packet.get("body") or {}).get("lower"),
        "repeated": [s.get("part") for s in history.get("sequences") or [] if isinstance(s, dict) and s.get("repeatedPair")],
    })
    while memory and now - memory[0]["t"] > WINDOW_S:
        memory.pop(0)


def _share(samples, test) -> float:
    return sum(1 for s in samples if test(s)) / len(samples) if samples else 0.0


def summarize(state: dict, now: float) -> dict:
    """{'enough': bool, 'samples': int, 'words': {scope: {word: bool}}, 'notes': [str]} for scopes arms / legs / any."""
    memory = [s for s in state.get("movement_memory") or [] if now - s["t"] <= WINDOW_S]
    last_moving = max((i for i, s in enumerate(memory) if s["speed"] != "still"), default=-1)
    dancing = memory[: last_moving + 1]
    moving = [s for s in dancing if s["speed"] != "still"]
    enough = len(moving) >= MIN_SAMPLES
    words, notes = {}, []
    if not enough:
        return {"enough": False, "samples": len(moving), "words": {k: {} for k in SCOPES}, "notes": ["not enough dancing seen"]}

    def kinds(s, scope):
        return [s["parts"].get(p, (None,))[0] for p in SCOPES[scope]]

    def active(scope):  # samples where a part of the scope did something other than hold
        return [s for s in moving if any(k not in (None, "hold") for k in kinds(s, scope))]

    timed = [s for s in moving if s["timing"]]
    textured = [s for s in moving if s["texture"]]
    held = _share(dancing, lambda s: s["speed"] == "still" or all(k in (None, "hold") for k in kinds(s, "any")))
    travel = _share(moving, lambda s: "travel" in kinds(s, "any") or s["direction"] in ("left", "right", "side to side"))
    vertical = _share(moving, lambda s: s["direction"] in ("up", "down", "up-down"))
    leveled = not any(k in ("drop", "jump") for s in moving for k in kinds(s, "any")) and vertical < 0.15
    lowers = [s["lower"] for s in moving if isinstance(s["lower"], (int, float))]
    lower = sum(lowers) / len(lowers) if lowers else None
    for scope, names in SCOPES.items():
        act = active(scope)
        if scope == "any":
            sharp = len(textured) >= 4 and _share(textured, lambda s: s["texture"] == "sharp") >= 0.5
            smooth = len(textured) >= 4 and _share(textured, lambda s: s["texture"] == "smooth") >= 0.5
        else:
            sharp = len(act) >= 4 and _share(act, lambda s: any(s["parts"].get(p, (None, None))[1] == "sharp" for p in names)) >= 0.5
            smooth = len(act) >= 4 and _share(act, lambda s: any(s["parts"].get(p, (None, None))[1] == "smooth" for p in names)) >= 0.5
        flagged = sum(1 for s in moving if any(p in names for p in s["repeated"]))
        counts = {}
        for s in act:
            for k in kinds(s, scope):
                if k not in (None, "hold"):
                    counts[k] = counts.get(k, 0) + 1
        top = max(counts.values(), default=0)
        dominant = len(act) >= 8 and top / max(1, sum(counts.values())) >= 0.6
        words[scope] = {
            "sharp": sharp,
            "smooth": smooth,
            "반복": flagged >= 2 or dominant,
            "step": len(act) >= 4 and _share(act, lambda s: any(k in ("step", "shift") for k in kinds(s, scope))) >= 0.35,
            "circle": len(act) >= 4 and _share(act, lambda s: any(k in ("circle", "swing") for k in kinds(s, scope))) >= 0.35,
            "reach": len(act) >= 4 and _share(act, lambda s: "reach" in kinds(s, scope)) >= 0.35,
            "onbeat": len(timed) >= 4 and _share(timed, lambda s: s["timing"] == "on beat") >= 0.6,
            "offbeat": len(timed) >= 4 and _share(timed, lambda s: s["timing"] == "off beat") >= 0.4,
            "이동": travel >= 0.3,
            "제자리": travel < 0.3 and _share(moving, lambda s: s["direction"] == "in place") >= 0.5,
            "높이그대로": leveled,
            "멈춤": held >= 0.15,
            "멈춤없음": held < 0.05 and len(dancing) >= 10,
            "다리덜씀": lower is not None and lower < 0.35,
            "팔덜씀": lower is not None and lower > 0.65,
        }
    notes.append(f"{len(moving)} moving samples")
    for scope in SCOPES:
        on = [w for w, v in words[scope].items() if v]
        if on:
            notes.append(f"{scope}: {', '.join(on)}")
    return {"enough": True, "samples": len(moving), "words": words, "notes": notes}


def holds(summary: dict, scope: str, condition: str) -> bool:
    """One condition from a genre line: a word, or !word for "not that" (both need enough dancing seen)."""
    if not summary.get("enough"):
        return False
    negate = condition.startswith("!")
    word = condition[1:] if negate else condition
    value = summary["words"].get(scope, {}).get(word)
    if value is None:
        return False  # an unknown word never matches: a typo cannot pick a line by accident
    return not value if negate else value
