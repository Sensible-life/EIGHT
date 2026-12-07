"""python -m app.personalization.seed --projects 24 --takes 12

Deterministic, append-only local fixtures: rerunning the same command adds nothing.
Raise --projects to append history. No videos, audio, landmarks or real user records.
"""
import argparse
import hashlib
import json
import random
from pathlib import Path
from ..config import DATA_DIR
from .history import PARTS, LAYERS, aggregate

ROOT = DATA_DIR / 'intervention-fixtures-v1'
# id, title, body weights, preferred layers, kind, size, speed, texture
PERSONAS = (
    ('arm_groove', 'Arm groove / drums', (4, 4, 1, 1, 2), ('drums', 'percussion'), 'swing', 'large', 'fast', 'sharp'),
    ('footwork_bass', 'Footwork / bass', (1, 1, 4, 4, 2), ('bass', 'drums'), 'travel', 'small', 'fast', 'sharp'),
    ('lyrical_flow', 'Lyrical flow / vocals', (3, 3, 1, 1, 3), ('vocals', 'strings'), 'reach', 'large', 'slow', 'smooth'),
    ('piano_isolation', 'Isolation / piano', (2, 2, 1, 1, 5), ('piano', 'bass'), 'hold', 'small', 'slow', 'sharp'),
    ('left_lead', 'Left lead / guitar', (5, 1, 3, 1, 2), ('guitar', 'vocals'), 'circle', 'medium', 'medium', 'smooth'),
    ('right_lead', 'Right lead / synth', (1, 5, 1, 3, 2), ('synth', 'drums'), 'shake', 'small', 'fast', 'sharp'),
    ('balanced_explorer', 'Balanced explorer', (2, 2, 2, 2, 2), LAYERS, 'swing', 'medium', 'medium', 'smooth'),
    ('low_grounded', 'Grounded / percussion', (1, 1, 3, 3, 4), ('percussion', 'bass'), 'drop', 'large', 'slow', 'smooth'),
    ('changing_habits', 'Arms → legs / drums → strings', (4, 4, 1, 1, 2), ('drums', 'strings'), 'reach', 'medium', 'medium', 'smooth'),
    ('exposure_only', 'Everything audible / no stated focus', (2, 2, 2, 2, 2), (), 'swing', 'medium', 'medium', 'smooth'),
    ('sparse_history', 'Sparse history / insufficient evidence', (2, 2, 2, 2, 2), ('piano',), 'hold', 'small', 'slow', 'smooth'),
    ('cold_start', 'New user / no history', (2, 2, 2, 2, 2), (), 'hold', 'small', 'slow', 'smooth'),
)


def choose(rng, favored, values):
    return favored if favored in values and rng.random() < .72 else rng.choice(values)


def project_for(persona, index, takes):
    pid, _, weights, preferred, kind, size, speed, texture = persona
    seed = int.from_bytes(hashlib.sha256(f'eight-fixture-v1:{pid}:{index}'.encode()).digest()[:8], 'big')
    rng = random.Random(seed)
    if pid == 'changing_habits' and index >= 12:
        weights, preferred = (1, 1, 4, 4, 2), ('strings', 'vocals')
    recorded_at = 1780272000000 + index * 86400000 * 5  # fixed reproducible dates; not the real user's practice
    project = {'id': f'synthetic-{pid}-project-{index:03}', 'recordedAt': recorded_at, 'recordings': []}
    for take in range(takes):
        windows = []
        bpm = rng.choice((80, 96, 110, 120, 132))
        for w in range(6):
            raw = [rng.gammavariate(x * 2, 1) for x in weights]
            body = {p: x / sum(raw) for p, x in zip(PARTS, raw)}
            focus = rng.choice(preferred) if preferred and rng.random() < .8 else None
            layers = {}
            for layer in LAYERS:
                audible = True if pid == 'exposure_only' else rng.random() < (.95 if layer == focus else .6)
                correlated = layer == focus and rng.random() < .7
                layers[layer] = {'audible': audible, 'correlation': round(rng.uniform(.6, .93) if correlated else rng.uniform(.05, .65), 3),
                                 'shiftedControl': round(rng.uniform(.05, .35) if correlated else rng.uniform(.2, .6), 3)}
            windows.append({'id': f'{take:02}-{w}', 'musicStart': w * 240 / bpm, 'musicEnd': (w + 1) * 240 / bpm,
                            'seconds': 240 / bpm, 'activity': body,
                            'kinds': {p: choose(rng, kind, ('shift', 'travel', 'jump', 'drop', 'hold') if p == 'torso' else ('reach', 'circle', 'swing', 'shake', 'hold')) for p in PARTS},
                            'size': choose(rng, size, ('small', 'medium', 'large')),
                            'speed': choose(rng, speed, ('still', 'slow', 'medium', 'fast')),
                            'texture': choose(rng, texture, ('smooth', 'sharp')),
                            'level': choose(rng, 'low' if pid == 'low_grounded' else 'middle', ('low', 'middle', 'high')),
                            'direction': choose(rng, 'left' if pid == 'left_lead' else 'right' if pid == 'right_lead' else 'center', ('left', 'right', 'up', 'down', 'center')),
                            'focusLayer': focus, 'layers': layers})
        project['recordings'].append({'id': f"{project['id']}-take-{take:02}", 'recordedAt': recorded_at + take * 60000,
                                      'source': 'synthetic_recorded_windows', 'windows': windows})
    return project


def atomic_json(path, value):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False), encoding='utf-8')
    tmp.replace(path)


def seed(root=ROOT, projects=24, takes=12):
    root = Path(root)
    root.mkdir(parents=True, exist_ok=True)
    manifest = []
    for persona in PERSONAS:
        pid, title = persona[:2]
        directory = root / pid
        directory.mkdir(exist_ok=True)
        count = 0 if pid == 'cold_start' else 1 if pid == 'sparse_history' else projects
        for index in range(count):
            path = directory / f'project-{index:03}.json'
            if not path.exists(): atomic_json(path, project_for(persona, index, 1 if pid == 'sparse_history' else takes))
        records = [json.loads(p.read_text()) for p in sorted(directory.glob('project-*.json'))]
        profile = {'schemaVersion': 1, 'id': pid, 'title': title, 'synthetic': True, 'source': 'local_debug_fixture',
                   'notice': 'Generated test evidence; not measured user behavior. Never merge into real analytics.',
                   'summary': aggregate(records)}
        atomic_json(directory / 'profile.json', profile)
        manifest.append({k: profile[k] for k in ('id', 'title', 'synthetic')} | profile['summary']['counts'])
    atomic_json(root / 'manifest.json', {'schemaVersion': 1, 'synthetic': True, 'profiles': manifest})
    return manifest


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--projects', type=int, default=24)
    parser.add_argument('--takes', type=int, default=12)
    args = parser.parse_args()
    if not 1 <= args.projects <= 100 or not 1 <= args.takes <= 30: parser.error('projects: 1–100; takes: 1–30')
    manifest = seed(projects=args.projects, takes=args.takes)
    print(json.dumps({'directory': str(ROOT), 'profiles': len(manifest), **{k: sum(p[k] for p in manifest) for k in ('projects', 'recordings', 'fourCountWindows')}}, indent=2))
