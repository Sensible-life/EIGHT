"""Genre suggestions for a user test: when the facilitator has set the participant's genre, the proposal that the
timing rules (study.py, eligibility.py) and the content choice (decision.py) produced is said with a sentence from
that genre's file in server/genres/ instead. Only the words change: when and whether to suggest stay as they were.
The files are read on every proposal, so an edit applies to the next suggestion without a restart.
A line asks about the dancing (`[팔·sharp·반복]`, movement_facts.py): a line whose conditions all hold is said (the
most specific first); when none holds, the general suggestion is said as it is."""
import re
import time
from pathlib import Path

from ..config import SERVER_ROOT
from .movement_facts import holds, summarize

FOLDER = SERVER_ROOT / "genres"
GENRES = {"locking": "락킹", "waacking": "왁킹", "girls": "걸스", "hiphop": "힙합"}
WHERE = {"팔": "arms", "다리": "legs", "전체": "any"}
MAX_TEXT = 200  # the voice reads at most this many characters (speech.py)


def load(genre: str, folder: Path | None = None) -> list[dict]:
    """The genre's suggestions in file order: [{'where': 'arms'|'legs'|'any', 'conds': [str], 'ko', 'en'}]."""
    try:
        lines = ((folder or FOLDER) / f"{genre}.txt").read_text(encoding="utf-8-sig").splitlines()
    except OSError:
        return []
    out = []
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        where, conds = "any", []
        if line.startswith("[") and "]" in line:
            tag, line = line[1:].split("]", 1)
            words = [w for w in re.split(r"[·,\s]+", tag.strip()) if w]
            if words and words[0] in WHERE:
                where = WHERE[words.pop(0)]
            conds = words
        ko, _, en = line.partition("|")
        ko, en = ko.strip()[:MAX_TEXT], en.strip()[:MAX_TEXT]
        if ko or en:
            out.append({"where": where, "conds": conds, "ko": ko or en, "en": en or ko})
    return out


def _group(target) -> str:
    target = str(target or "")
    return "arms" if target.startswith("arm") else "legs" if target.startswith("leg") else "any"


def _matched(lines: list[dict], group: str, facts: dict) -> list[dict]:
    """Lines whose movement conditions all hold: the most conditions first, the proposal's limb first among equals."""
    matched = [x for x in lines if x["conds"] and all(holds(facts, x["where"], c) for c in x["conds"])]
    return sorted(matched, key=lambda x: (-len(x["conds"]), x["where"] != group))  # stable: file order among equals


def _next(matched: list[dict], used: list[str]) -> dict | None:
    return next((x for x in matched if x["ko"] not in used), matched[0] if matched else None)


def live(state: dict, now: float) -> dict:
    """For the debug view, every packet: the words seen in the last 90 s and the genre line a suggestion would say
    now, or None when no line's conditions hold (the general suggestion would be said)."""
    facts = summarize(state, now)
    out = {"enough": facts["enough"], "samples": facts["samples"],
           "words": {k: [w for w, v in facts["words"].get(k, {}).items() if v] for k in ("arms", "legs", "any")},
           "genre": state.get("genre"), "next": None}
    genre = state.get("genre")
    if genre in GENRES:
        x = _next(_matched(load(genre), "any", facts), (state.get("genre_used") or {}).get(genre, []))
        if x:
            out["next"] = {"ko": x["ko"], "conds": x["conds"], "matched": True}
    return out


def pick(state: dict, genre: str, target, folder: Path | None = None, facts: dict | None = None) -> dict | None:
    """The genre line whose movement conditions all hold (see _matched), not said yet if possible; None when no
    line's conditions hold: then the general suggestion stays (lines without conditions are never picked)."""
    matched = _matched(load(genre, folder), _group(target), facts or {"enough": False})
    if not matched:
        return None
    used = state.setdefault("genre_used", {}).setdefault(genre, [])
    if all(x["ko"] in used for x in matched):  # every fitting line said: go round them again
        used[:] = [k for k in used if k not in {x["ko"] for x in matched}]
    choice = _next(matched, used)
    used.append(choice["ko"])
    return {**choice, "matched": True}


def apply(state: dict, proposal: dict | None, folder: Path | None = None) -> dict | None:
    """With a genre set: a genre line whose movement conditions hold replaces the suggestion's words (both languages,
    its observation line dropped); when none holds, the general suggestion is said as it is. Timing never changes."""
    genre = state.get("genre")
    if not proposal or proposal.get("kind") != "suggestion" or genre not in GENRES:
        return proposal
    facts = summarize(state, time.monotonic())
    seen = "; ".join(facts.get("notes", []))
    choice = pick(state, genre, proposal.get("target"), folder, facts)
    reason = proposal.get("reason") or ""
    if not choice:
        return {**proposal, "genreMovement": {"line": None, "matched": False, "seen": facts.get("notes", [])},
                "reason": (f"{reason} Genre: {GENRES[genre]} ({genre}), no movement condition matched, so the "
                           f"general suggestion is kept. Movement, last 90 s: {seen}.").strip()}
    original = " ".join(x for x in (proposal.get("title"), proposal.get("detail")) if x)
    return {
        **proposal,
        "genre": genre,
        "title": choice["en"],
        "titles": {"ko": choice["ko"], "en": choice["en"]},
        "detail": "",
        "genreMovement": {"line": choice["conds"], "matched": True, "seen": facts.get("notes", [])},
        "reason": (f"{reason} Genre: {GENRES[genre]} ({genre}), matched [{'·'.join(choice['conds'])}]. "
                   f"Movement, last 90 s: {seen}. Said instead of: {original}").strip(),
    }
