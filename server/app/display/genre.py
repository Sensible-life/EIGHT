"""Genre suggestions for a user test: when the facilitator has set the participant's genre, the proposal that the
timing rules (study.py, eligibility.py) and the content choice (decision.py) produced is said with a sentence from
that genre's file in server/genres/ instead. Only the words change: when and whether to suggest stay as they were.
The files are read on every proposal, so an edit applies to the next suggestion without a restart.
A line can ask about the dancing first (`[팔·sharp·반복]`, movement_facts.py): lines whose conditions all hold come
first, the most specific first; when none hold, the plain lines, then the rest."""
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


def _order(lines: list[dict], group: str, facts: dict) -> tuple[list[dict], list[dict]]:
    matched = [x for x in lines if x["conds"] and all(holds(facts, x["where"], c) for c in x["conds"])]
    matched.sort(key=lambda x: (-len(x["conds"]), x["where"] != group))  # stable: file order among equals
    # the limb's own lines first, then the ones for any time
    fits = [x for x in lines if x["where"] == group] + [x for x in lines if x["where"] == "any"] if group != "any" else lines
    plain = [x for x in fits if not x["conds"]] + [x for x in lines if not x["conds"] and x not in fits]
    return matched + plain + [x for x in fits + lines if x not in matched and x not in plain], matched


def live(state: dict, now: float) -> dict:
    """For the debug view, every packet: the words seen in the last 90 s and the line the genre would say next
    (nothing is used up: the next real suggestion may still point at a limb and choose differently)."""
    facts = summarize(state, now)
    out = {"enough": facts["enough"], "samples": facts["samples"],
           "words": {k: [w for w, v in facts["words"].get(k, {}).items() if v] for k in ("arms", "legs", "any")},
           "genre": state.get("genre"), "next": None}
    genre = state.get("genre")
    lines = load(genre) if genre in GENRES else []
    if lines:
        used = (state.get("genre_used") or {}).get(genre, [])
        order, matched = _order(lines, "any", facts)
        x = next((x for x in order if x["ko"] not in used), order[0])
        out["next"] = {"ko": x["ko"], "conds": x["conds"], "matched": x in matched}
    return out


def pick(state: dict, genre: str, target, folder: Path | None = None, facts: dict | None = None) -> dict | None:
    """The next unused line: one whose movement conditions all hold (most conditions first, the proposal's limb
    first among equals); else a plain line for the limb the proposal points at, then any plain line, then the rest."""
    lines = load(genre, folder)
    if not lines:
        return None
    used = state.setdefault("genre_used", {}).setdefault(genre, [])
    order, matched = _order(lines, _group(target), facts or {"enough": False})
    choice = next((x for x in order if x["ko"] not in used), None)
    if choice is None:  # all said: start over
        used.clear()
        choice = order[0]
    used.append(choice["ko"])
    return {**choice, "matched": choice in matched}


def apply(state: dict, proposal: dict | None, folder: Path | None = None) -> dict | None:
    """The proposal with the genre's sentence as its words (both languages), its own observation line dropped."""
    genre = state.get("genre")
    if not proposal or proposal.get("kind") != "suggestion" or genre not in GENRES:
        return proposal
    facts = summarize(state, time.monotonic())
    choice = pick(state, genre, proposal.get("target"), folder, facts)
    if not choice:
        return proposal
    why = (f"matched [{'·'.join(choice['conds'])}]" if choice["matched"] else "no movement condition matched; plain line")
    original = " ".join(x for x in (proposal.get("title"), proposal.get("detail")) if x)
    reason = proposal.get("reason") or ""
    return {
        **proposal,
        "genre": genre,
        "title": choice["en"],
        "titles": {"ko": choice["ko"], "en": choice["en"]},
        "detail": "",
        "genreMovement": {"line": choice["conds"], "matched": choice["matched"], "seen": facts.get("notes", [])},
        "reason": (f"{reason} Genre: {GENRES[genre]} ({genre}), {why}. Movement, last 90 s: "
                   f"{'; '.join(facts.get('notes', []))}. Said instead of: {original}").strip(),
    }
