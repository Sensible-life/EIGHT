"""Refresh audio descriptors for existing separated files without calling a separation provider."""
import json
from threading import Lock
from fastapi import APIRouter, HTTPException
import numpy as np
from ..audio_io import load_audio
from ..analysis import SR
from ..config import DATA_DIR
from ..music_descriptors import describe_music
from .store import JOBS

router = APIRouter()
lock = Lock()

@router.post('/jobs/{jid}/analysis/descriptors')
def refresh_descriptors(jid: str):
    job = JOBS.get(jid)
    if not job or job.get('status') != 'done':
        raise HTTPException(404, 'Completed analysis not found')
    directory = DATA_DIR / jid
    analysis = directory / 'analysis.json'
    if not analysis.is_file() or not (directory / 'mix.mp3').is_file():
        raise HTTPException(404, 'Separated audio not found')
    with lock:
        result = json.loads(analysis.read_text())
        def mono(path):
            audio = load_audio(path, sr=SR)
            return np.asarray(audio, dtype=np.float32).mean(axis=0)
        sections = result.get('sections', [])
        descriptions = describe_music(mono(directory / 'mix.mp3'), {}, SR, sections)
        for stem in job.get('stems', []):
            # Stem names are server-controlled but validate them before reading files.
            if not isinstance(stem, str) or not stem.replace('_', '').isalnum():
                raise HTTPException(400, 'Invalid layer name')
            file = directory / f'{stem}.mp3'
            if not file.is_file():
                raise HTTPException(404, f'Layer missing: {stem}')
            layer = describe_music(mono(file), {}, SR, sections)
            descriptions['overall']['stems'][stem] = layer['overall']['mix']
            for target, source in zip(descriptions['sections'], layer['sections']):
                target['stems'][stem] = source['mix']
        result['descriptors'] = descriptions
        tmp = analysis.with_suffix('.json.tmp')
        tmp.write_text(json.dumps(result, ensure_ascii=False))
        tmp.replace(analysis)
        return descriptions
