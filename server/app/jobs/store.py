"""Persisted job registry; callers hold LOCK while mutating JOBS."""

import json
import threading
import time
from ..config import DATA_DIR as DATA

JOBS: dict[str, dict] = {}
LOCK = threading.Lock()


def save(job: dict) -> None:
    (DATA / job["id"] / "job.json").write_text(json.dumps(job, ensure_ascii=False, indent=1))


def update(jid: str, **kw) -> None:
    with LOCK:
        JOBS[jid].update(kw, updatedAt=time.time())
        save(JOBS[jid])


def load_existing() -> None:
    for p in DATA.glob("*/job.json"):
        try:
            j = json.loads(p.read_text())
            if j.get("status") not in ("done", "error"):
                j.update(status="error", error="server restarted during processing")
            JOBS[j["id"]] = j
        except Exception:
            pass


load_existing()
