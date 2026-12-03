"""Single-song background processing: decode → separate → analyze → encode."""

import json
import logging
import time
import traceback
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from ..analysis import analyze
from ..music_mood import analyze_mood
from ..audio_io import load_audio, write_mp3
from ..separation import SeparationConfig, make_separator, pick_device
from ..config import DATA_DIR as DATA
from .store import update

log = logging.getLogger("server.jobs")
POOL = ThreadPoolExecutor(max_workers=1)


def run_job(jid: str, src: Path, cfg: SeparationConfig) -> None:
    d = DATA / jid
    try:
        update(jid, status="loading", stage="음원 디코딩", progress=0.02)
        sep = make_separator(cfg)
        mix = load_audio(src, sr=sep.samplerate)
        update(jid, duration=mix.shape[1] / sep.samplerate)

        # 분리: 전체 진행률의 0.05 ~ 0.75
        label = "LALAL.AI" if cfg.provider == "lalal" else cfg.model
        update(jid, status="separating", stage=f"stem 분리 ({label})", progress=0.05)
        t0 = time.time()
        stems = sep.separate(
            mix, sep.samplerate, progress=lambda f: update(jid, progress=round(0.05 + 0.7 * f, 3))
        )
        sep_sec = time.time() - t0

        update(jid, status="analyzing", stage="beat / 구조 / 음색 분석", progress=0.76)
        t0 = time.time()
        result = analyze(mix, stems, sep.samplerate, device=pick_device(cfg.device))
        update(jid, status="analyzing", stage="곡 전체 및 구간 분위기 분석 · 첫 실행 시 모델 다운로드", progress=0.82)
        result["mood"] = analyze_mood(
            mix, sep.samplerate, result.get("sections", []),
            progress=lambda f: update(jid, stage="곡 전체 및 구간 분위기 분석", progress=round(0.82 + 0.07 * f, 3)),
        )
        result["separation"] = {**cfg.to_dict(), "device": sep.device, "seconds": round(sep_sec, 1)}
        result["analysisSeconds"] = round(time.time() - t0, 1)
        (d / "analysis.json").write_text(json.dumps(result, ensure_ascii=False))

        update(jid, status="encoding", stage="stem 인코딩", progress=0.9)
        gain = 1.0 / max(1.0, max(float(np.abs(a).max()) for a in [mix, *stems.values()]))
        write_mp3(mix, sep.samplerate, d / "mix.mp3", gain)
        for name, a in stems.items():
            write_mp3(a, sep.samplerate, d / f"{name}.mp3", gain)

        update(
            jid,
            status="done",
            stage="완료",
            progress=1.0,
            stems=list(stems),
            tempo=result.get("tempo"),
        )
    except Exception as e:
        log.error("job %s failed\n%s", jid, traceback.format_exc())
        update(jid, status="error", error=f"{type(e).__name__}: {e}")
