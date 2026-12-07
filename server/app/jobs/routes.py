"""HTTP contract for audio separation jobs."""

import json
import os
import shutil
import time
import uuid
from pathlib import Path
from typing import Optional
from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from ..config import DATA_DIR as DATA
from ..separation import SeparationConfig
from .store import JOBS, LOCK, save
from .worker import POOL, run_job

router = APIRouter()


def _public(job: dict, request: Request) -> dict:
    base = str(request.base_url).rstrip("/")
    out = dict(job)
    if job.get("status") == "done":
        out["files"] = {
            s: f"{base}/files/{job['id']}/{s}.mp3" for s in ["mix", *job.get("stems", [])]
        }
        out["analysisUrl"] = f"{base}/jobs/{job['id']}/analysis"
    return out


@router.post("/jobs")
async def create_job(
    request: Request,
    file: UploadFile = File(...),
    original_name: Optional[str] = Form(None),
    model: str = Form("htdemucs"),
    shifts: int = Form(1),
    overlap: float = Form(0.25),
    segment: Optional[float] = Form(None),
    provider: str = Form("demucs"),
    lalal_mode: str = Form("vocals"),
    extraction_level: str = Form("clear_cut"),
    lalal_stems: Optional[str] = Form(None),
    split_vocals: bool = Form(False),
):
    chosen_stems = None
    if provider not in ("demucs", "lalal"):
        raise HTTPException(400, "unknown provider")
    if provider == "lalal":
        if not os.environ.get("LALAL_API_KEY", "").strip():
            raise HTTPException(503, "서버에 LALAL_API_KEY를 설정하고 재시작해 주세요.")
        if lalal_mode not in ("vocals", "four_stem", "multistem") or extraction_level not in (
            "clear_cut",
            "deep_extraction",
        ):
            raise HTTPException(400, "invalid LALAL.AI options")
        from ..lalal import ALL_STEMS, selected_stems

        if lalal_stems is not None:
            try:
                chosen_stems = json.loads(lalal_stems)
            except (ValueError, TypeError):
                raise HTTPException(400, "lalal_stems must be a JSON array")
            if (
                lalal_mode != "multistem"
                or not isinstance(chosen_stems, list)
                or not 1 <= len(chosen_stems) <= len(ALL_STEMS)
                or any(not isinstance(s, str) or s not in ALL_STEMS for s in chosen_stems)
                or len(set(chosen_stems)) != len(chosen_stems)
            ):
                raise HTTPException(400, "invalid stem selection")
        if split_vocals and "vocals" not in selected_stems(
            SeparationConfig(lalal_mode=lalal_mode, lalal_stems=chosen_stems)
        ):
            raise HTTPException(400, "split_vocals requires vocals")
        model = "auto"
    elif model not in ("htdemucs", "htdemucs_ft", "htdemucs_6s", "mdx_extra"):
        raise HTTPException(400, f"unknown model {model}")
    jid = uuid.uuid4().hex[:12]
    d = DATA / jid
    d.mkdir(parents=True)
    src = d / ("source" + Path(file.filename or "x.mp3").suffix.lower())
    with src.open("wb") as f:
        shutil.copyfileobj(file.file, f)
    cfg = SeparationConfig(
        provider=provider,
        lalal_mode=lalal_mode,
        extraction_level=extraction_level,
        lalal_stems=chosen_stems,
        split_vocals=split_vocals,
        model=model,
        shifts=max(1, min(shifts, 10)),
        overlap=min(max(overlap, 0.0), 0.9),
        segment=segment,
    )
    job = {
        "id": jid,
        "name": Path(original_name).name if original_name else file.filename,
        "status": "queued",
        "stage": "대기 중",
        "progress": 0.0,
        "config": cfg.to_dict(),
        "createdAt": time.time(),
        "updatedAt": time.time(),
    }
    with LOCK:
        JOBS[jid] = job
        save(job)
    POOL.submit(run_job, jid, src, cfg)
    return _public(job, request)


@router.get("/jobs")
def list_jobs(request: Request):
    return sorted((_public(j, request) for j in JOBS.values()), key=lambda j: -j["createdAt"])


@router.get("/jobs/{jid}")
def get_job(jid: str, request: Request):
    if jid not in JOBS:
        raise HTTPException(404)
    return _public(JOBS[jid], request)


@router.get("/jobs/{jid}/analysis")
def get_analysis(jid: str):
    p = DATA / jid / "analysis.json"
    if not p.exists():
        raise HTTPException(404, "analysis not ready")
    data = json.loads(p.read_text())
    rhythm_cache = p.parent / "layer-rhythm.json"
    if rhythm_cache.is_file():
        data["layerRhythm"] = json.loads(rhythm_cache.read_text())
    mood = data.get("mood")
    if (isinstance(mood, dict) and mood.get("status") == "ready"
            and mood.get("model") == "laion/larger_clap_music"
            and mood.get("revision") == "a0b4534a14f58e20944452dff00a22a06ce629d1"):
        # The locally tested checkpoint maps unrelated prompts to almost identical
        # embeddings. Keep the saved file intact but never publish its guesses as fact.
        data["mood"] = {**mood, "status": "unavailable", "error": "model_degenerate", "overall": None, "sections": []}
    return data


@router.delete("/jobs/{jid}")
def delete_job(jid: str):
    with LOCK:
        if jid not in JOBS:
            raise HTTPException(404)
        if JOBS[jid]["status"] not in ("done", "error"):
            raise HTTPException(409, "처리 중인 작업은 완료 후 삭제해 주세요.")
        JOBS.pop(jid, None)
    shutil.rmtree(DATA / jid, ignore_errors=True)
    return {"ok": True}
