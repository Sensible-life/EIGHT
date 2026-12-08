"""Genre suggestions for a user test: when the facilitator has set the participant's genre, the proposal that the
timing rules (study.py, eligibility.py) and the content choice (decision.py) produced is said with a sentence from
that genre's file in server/genres/ instead. Only the words change: when and whether to suggest stay as they were.
The files are read on every proposal, so an edit applies to the next suggestion without a restart."""
from pathlib import Path

from ..config import SERVER_ROOT

FOLDER = SERVER_ROOT / "genres"
GENRES = {"locking": "락킹", "waacking": "왁킹", "girls": "걸스", "hiphop": "힙합"}
WHERE = {"팔": "arms", "다리": "legs", "전체": "any"}
MAX_TEXT = 200  # the voice reads at most this many characters (speech.py)


def load(genre: str, folder: Path | None = None) -> list[dict]:
    """The genre's suggestions in file order: [{'where': 'arms'|'legs'|'any', 'ko': str, 'en': str}]."""
    try:
        lines = ((folder or FOLDER) / f"{genre}.txt").read_text(encoding="utf-8-sig").splitlines()
    except OSError:
        return []
    out = []
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        where = "any"
        if line.startswith("[") and "]" in line:
            tag, line = line[1:].split("]", 1)
            where = WHERE.get(tag.strip(), "any")
        ko, _, en = line.partition("|")
        ko, en = ko.strip()[:MAX_TEXT], en.strip()[:MAX_TEXT]
        if ko or en:
            out.append({"where": where, "ko": ko or en, "en": en or ko})
    return out


def _group(target) -> str:
    target = str(target or "")
    return "arms" if target.startswith("arm") else "legs" if target.startswith("leg") else "any"


def pick(state: dict, genre: str, target, folder: Path | None = None) -> dict | None:
    """The next unused line for the limb the proposal points at (then any line), going round the file in order."""
    lines = load(genre, folder)
    if not lines:
        return None
    used = state.setdefault("genre_used", {}).setdefault(genre, [])
    group = _group(target)
    # the limb's own lines first, then the ones for any time
    fits = [x for x in lines if x["where"] == group] + [x for x in lines if x["where"] == "any"] if group != "any" else lines
    for pool in (fits, lines):
        fresh = [x for x in pool if x["ko"] not in used]
        if fresh:
            choice = fresh[0]
            break
    else:  # all said: start over, still preferring the limb
        used.clear()
        choice = (fits or lines)[0]
    used.append(choice["ko"])
    return choice


def apply(state: dict, proposal: dict | None, folder: Path | None = None) -> dict | None:
    """The proposal with the genre's sentence as its words (both languages), its own observation line dropped."""
    genre = state.get("genre")
    if not proposal or proposal.get("kind") != "suggestion" or genre not in GENRES:
        return proposal
    choice = pick(state, genre, proposal.get("target"), folder)
    if not choice:
        return proposal
    original = " ".join(x for x in (proposal.get("title"), proposal.get("detail")) if x)
    reason = proposal.get("reason") or ""
    return {
        **proposal,
        "genre": genre,
        "title": choice["en"],
        "titles": {"ko": choice["ko"], "en": choice["en"]},
        "detail": "",
        "reason": f"{reason} Genre: {GENRES[genre]} ({genre}); said instead of: {original}".strip(),
    }
