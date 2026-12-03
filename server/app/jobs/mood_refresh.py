"""One-time repair for old mood analyses; never call the separation provider."""
import json
import os
import re
import tempfile
from fastapi import APIRouter, HTTPException
from ..audio_io import load_audio
from ..music_mood import MODEL_ID, MODEL_REVISION, SAMPLE_RATE, analyze_mood
from ..config import DATA_DIR
from .descriptors import lock
from .store import JOBS

router = APIRouter()

@router.post('/jobs/{jid}/analysis/mood')
def refresh_mood(jid: str):
    if not re.fullmatch(r'[a-zA-Z0-9_-]{1,80}', jid) or JOBS.get(jid, {}).get('status') != 'done':
        raise HTTPException(404, 'Completed analysis not found')
    directory = DATA_DIR / jid
    analysis, mix = directory / 'analysis.json', directory / 'mix.mp3'
    if not analysis.is_file() or not mix.is_file():
        raise HTTPException(404, 'Saved song or analysis not found')
    with lock:
        data = json.loads(analysis.read_text())
        current = data.get('mood') or {}
        if current.get('model') == MODEL_ID and current.get('revision') == MODEL_REVISION and current.get('status') == 'ready':
            return {'status':'ready', 'cached':True}
        result = analyze_mood(load_audio(mix, sr=SAMPLE_RATE), SAMPLE_RATE, data.get('sections', []))
        if result.get('status') != 'ready':
            raise HTTPException(503, f"Mood analysis unavailable: {result.get('error', result.get('status'))}")
        # Preserve the existing file if inference, serialization or replacement fails.
        data['mood'] = result
        fd, name = tempfile.mkstemp(prefix='analysis-', suffix='.tmp', dir=directory)
        try:
            with os.fdopen(fd, 'w') as out: json.dump(data, out, ensure_ascii=False, allow_nan=False)
            os.replace(name, analysis)
        finally:
            if os.path.exists(name): os.unlink(name)
        return {'status':'ready', 'cached':False}
