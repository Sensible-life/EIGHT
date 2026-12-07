"""Cached enrichment of existing separated songs; never re-run paid separation."""
import json
import re
from threading import Lock
from fastapi import APIRouter, HTTPException
from ..audio_io import load_audio
from ..config import DATA_DIR
from ..layer_rhythm import layer_onsets
from .store import JOBS

router = APIRouter()
lock = Lock()


@router.post('/jobs/{jid}/analysis/layer-rhythm')
def enrich_layer_rhythm(jid: str):
    job = JOBS.get(jid)
    if not job or job.get('status') != 'done' or not re.fullmatch(r'[a-zA-Z0-9_-]+', jid):
        raise HTTPException(404, 'Completed music analysis not found')
    directory = DATA_DIR / jid
    with lock:
        cache = directory / 'layer-rhythm.json'
        if cache.is_file():
            return json.loads(cache.read_text())
        saved = directory / 'analysis.json'
        if saved.is_file():
            existing = json.loads(saved.read_text()).get('layerRhythm')
            if existing and existing.get('version') == 1:
                return existing
        result = {'version': 1, 'method': 'spectral_flux_onsets', 'stems': {}}
        for stem in job.get('stems', []):
            if not isinstance(stem, str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,64}', stem):
                raise HTTPException(400, 'Invalid layer name')
            path = directory / f'{stem}.mp3'
            if not path.is_file():
                raise HTTPException(404, f'Separated layer unavailable: {stem}')
            result['stems'][stem] = layer_onsets(load_audio(path, sr=22050), 22050)
        temp = cache.with_suffix('.tmp')
        temp.write_text(json.dumps(result, allow_nan=False))
        temp.replace(cache)
        return result
