"""Local music/text model inference, once per upload; song and section summaries only.

CLAP estimates similarity to listening descriptions. These are uncalibrated model
interpretations, not measurements of a listener's emotion or harmonic tension.
"""
from __future__ import annotations

from functools import lru_cache
import logging
import math
import os
from pathlib import Path
from threading import Lock
from typing import Callable

import librosa
import numpy as np

from .config import SERVER_ROOT

log = logging.getLogger(__name__)
MODEL_ID = "laion/larger_clap_general"
MODEL_REVISION = "ada0c23a36c4e8582805bb38fec3905903f18b41"
CACHE = SERVER_ROOT / ".cache" / "music-mood"
WINDOW_SECONDS = 10
SAMPLE_RATE = 48000
INFERENCE_LOCK = Lock()


class DegenerateModelError(RuntimeError):
    """The text encoder cannot distinguish clearly unrelated descriptions."""


def validate_text_embeddings(features) -> None:
    # A broken encoder was observed returning cosine > .998 for dog barking,
    # an orchestra and machinery. Fail closed; a tiny margin is not confidence.
    import torch
    if features.ndim != 2 or features.shape[0] < 3 or not torch.isfinite(features).all():
        raise DegenerateModelError("Invalid CLAP text embeddings")
    normalized = torch.nn.functional.normalize(features, dim=-1)
    similarities = normalized @ normalized.T
    pairs = similarities[torch.triu(torch.ones_like(similarities, dtype=torch.bool), diagonal=1)]
    if pairs.numel() and float(pairs.min()) > .995:
        raise DegenerateModelError("CLAP text embeddings are indistinguishable")

# Versioned, explicit hypotheses: changing them changes the meaning of scores.
LABEL_VERSION = 1
PROMPTS = {
    "joyful": "This music sounds joyful, happy and cheerful.",
    "melancholic": "This music sounds sad, melancholic and sorrowful.",
    "aggressive": "This music sounds aggressive, angry and forceful.",
    "peaceful": "This music sounds peaceful, calm and soothing.",
    "dreamy": "This music sounds dreamy, atmospheric and floating.",
    "playful": "This music sounds playful, lighthearted and fun.",
    "dark": "This music sounds dark, ominous and mysterious.",
    "uplifting": "This music sounds uplifting, triumphant and inspiring.",
    "romantic": "This music sounds romantic, tender and intimate.",
    "solemn": "This music sounds solemn, serious and reflective.",
    "energetic": "This music sounds energetic, lively and exciting.",
    "restrained": "This music sounds restrained, quiet and subdued.",
    "tense": "This music sounds tense, suspenseful and unresolved.",
    "relaxed": "This music sounds relaxed, comfortable and at ease.",
}
DIMENSIONS = {"energy": ("energetic", "restrained"), "tension": ("tense", "relaxed")}
MOODS = tuple(k for k in PROMPTS if k not in {v for pair in DIMENSIONS.values() for v in pair})


class ClapScorer:
    def __init__(self):
        import torch
        from transformers import ClapModel, ClapProcessor

        options = dict(cache_dir=str(CACHE), revision=MODEL_REVISION)
        log.info("Loading local music mood model %s (first use downloads ~780 MB)", MODEL_ID)
        # Pinned official weights; torch's restricted weights-only loader, no remote code.
        try:
            self.processor = ClapProcessor.from_pretrained(MODEL_ID, **options, local_files_only=True)
            self.model = ClapModel.from_pretrained(MODEL_ID, **options, local_files_only=True, weights_only=True)
        except OSError:
            self.processor = ClapProcessor.from_pretrained(MODEL_ID, **options)
            self.model = ClapModel.from_pretrained(MODEL_ID, **options, weights_only=True)
        self.model.eval().to("cpu")
        with torch.inference_mode():
            probes = self.processor(text=["a dog barking", "an orchestra playing violins", "industrial machinery in a factory"], return_tensors="pt", padding=True)
            validate_text_embeddings(self.model.get_text_features(**probes))
            inputs = self.processor(text=list(PROMPTS.values()), return_tensors="pt", padding=True)
            text = self.model.get_text_features(**inputs)
            self.text = torch.nn.functional.normalize(text, dim=-1)

    def __call__(self, audio: np.ndarray) -> np.ndarray:
        import torch

        with torch.inference_mode():
            inputs = self.processor(audio=audio, sampling_rate=SAMPLE_RATE, return_tensors="pt",
                                    padding="repeatpad", truncation="rand_trunc")
            features = self.model.get_audio_features(**inputs)
            features = torch.nn.functional.normalize(features, dim=-1)
            return (features @ self.text.T)[0].cpu().numpy().astype(float)


@lru_cache(maxsize=1)
def get_scorer() -> ClapScorer:
    return ClapScorer()


def plan_windows(duration: float, sections: list[dict]) -> list[tuple[float, float]]:
    """Cover the full song without crossing section boundaries; never split by counts."""
    cuts = {0.0, duration}
    for section in sections:
        for key in ("start", "end"):
            value = section.get(key)
            if type(value) in (int, float) and math.isfinite(value) and 0 < value < duration:
                cuts.add(float(value))
    cuts = sorted(cuts)
    windows = []
    for start, end in zip(cuts, cuts[1:]):
        while start < end - 1e-6:
            stop = min(end, start + WINDOW_SECONDS)
            windows.append((start, stop))
            start = stop
    return windows


def summarize(rows: list[tuple[float, float, np.ndarray]], start: float, end: float) -> dict | None:
    selected = [(max(0, min(b, end) - max(a, start)), scores) for a, b, scores in rows]
    selected = [(weight, scores) for weight, scores in selected if weight > 0]
    if not selected:
        return None
    seconds = sum(w for w, _ in selected)
    scores = np.average(np.stack([s for _, s in selected]), axis=0, weights=[w for w, _ in selected])
    values = dict(zip(PROMPTS, map(float, scores)))
    ranked = sorted(MOODS, key=lambda label: values[label], reverse=True)
    return {
        "topMoods": ranked[:3],
        "similarities": {label: round(value, 4) for label, value in values.items()},
        "topMoodMargin": round(values[ranked[0]] - values[ranked[1]], 4),
        "dimensions": {name: {"candidate": max(pair, key=lambda label: values[label]),
                              "margin": round(abs(values[pair[0]] - values[pair[1]]), 4)}
                       for name, pair in DIMENSIONS.items()},
        "analyzedSeconds": round(seconds, 3),
        "coverage": round(min(1, seconds / max(end - start, 1e-9)), 4),
    }


def analyze_mood(mix: np.ndarray, sr: int, sections: list[dict],
                 progress: Callable[[float], None] | None = None) -> dict:
    """Use one model pass per non-silent window; reuse scores for all aggregates.

    Failure is explicit and does not discard a successful separation/beat analysis.
    """
    result = {"version": 1, "status": "unavailable", "model": MODEL_ID,
              "revision": MODEL_REVISION, "labelVersion": LABEL_VERSION,
              "method": "audio_text_similarity", "scoreMeaning": "cosine_similarity_not_probability",
              "windowSeconds": WINDOW_SECONDS, "overall": None, "sections": [],
              "note": "Inferred musical character, not listener emotion. Tension is a description match, not measured harmonic tension."}
    if os.environ.get("MUSIC_MOOD_ENABLED", "1").lower() in ("0", "false", "no"):
        return {**result, "status": "disabled"}
    try:
        y = np.asarray(mix, dtype=np.float32)
        if y.ndim == 2:
            y = y.mean(axis=0)
        if y.ndim != 1 or not len(y) or sr <= 0 or not np.isfinite(y).all():
            raise ValueError("Invalid music signal")
        duration = len(y) / sr
        windows = plan_windows(duration, sections)
        # Do not allocate a resampled full song or batch many spectrograms in RAM.
        rows = []
        with INFERENCE_LOCK:
            scorer = None
            for i, (start, end) in enumerate(windows):
                clip = y[round(start * sr):round(end * sr)]
                if len(clip) and float(np.sqrt(np.mean(clip ** 2))) >= 0.0001:
                    if scorer is None:
                        scorer = get_scorer()
                    clip = librosa.resample(clip, orig_sr=sr, target_sr=SAMPLE_RATE)
                    scores = np.asarray(scorer(clip), dtype=float)
                    if scores.shape != (len(PROMPTS),) or not np.isfinite(scores).all():
                        raise ValueError("Invalid model scores")
                    rows.append((start, end, scores))
                if progress:
                    progress((i + 1) / len(windows))
        result.update(status="ready" if rows else "silent", overall=summarize(rows, 0, duration))
        result["sections"] = [{"label": s["label"], "start": s["start"], "end": s["end"],
                               "summary": summarize(rows, s["start"], s["end"])} for s in sections]
    except Exception as exc:
        log.exception("Optional music mood analysis failed")
        result["error"] = "model_degenerate" if isinstance(exc, DegenerateModelError) else "model_unavailable"  # no local paths or secrets in public JSON
        log.warning("Music mood unavailable: %s", type(exc).__name__)
    return result


if __name__ == "__main__":
    # Warm the local cache before accepting a user's first upload.
    import argparse
    import json

    parser = argparse.ArgumentParser()
    parser.add_argument("--prepare", action="store_true")
    parser.add_argument("--file", type=Path)
    args = parser.parse_args()
    if args.prepare:
        get_scorer()
        print("Music mood model cached and ready.")
    elif args.file:
        import soundfile as sf
        signal, sample_rate = sf.read(args.file, dtype="float32", always_2d=True)
        print(json.dumps(analyze_mood(signal.T, sample_rate, []), ensure_ascii=False))
    else:
        parser.error("use --prepare or --file AUDIO")
