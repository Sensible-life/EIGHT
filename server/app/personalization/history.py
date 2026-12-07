"""Aggregate recorded-window evidence. Synthetic fixtures use this same public contract.

Activity seconds weight part activity fractions; audible and focus seconds can overlap
across layers. Association is evidence, not a claim of intention or musical preference.
"""
from collections import defaultdict

PARTS = ('arm_l', 'arm_r', 'leg_l', 'leg_r', 'torso')
LAYERS = ('drums', 'bass', 'vocals', 'piano', 'guitar', 'synth', 'strings', 'percussion')
ALIASES = {'drum': 'drums', 'electric_guitar': 'guitar', 'acoustic_guitar': 'guitar', 'synthesizer': 'synth'}


def shares(values):
    total = sum(values.values())
    return {k: round(v / total, 6) if total else 0 for k, v in values.items()}


def aggregate(projects, exclude_project=None):
    projects = [p for p in projects if p['id'] != exclude_project]
    activity = defaultdict(float)
    dimensions = {k: defaultdict(float) for k in ('size', 'speed', 'texture', 'level', 'direction')}
    kinds = {p: defaultdict(float) for p in PARTS}
    layer = {k: dict(audibleSeconds=0., focusSeconds=0., observedSeconds=0., associatedSeconds=0.,
                     associationTrials=0, passedControlTrials=0, byPartSeconds={p: 0. for p in PARTS}) for k in LAYERS}
    seconds = 0.
    windows = recordings = 0
    project_summaries = []
    for project in projects:
        local = defaultdict(float)
        for take in project['recordings']:
            recordings += 1
            for w in take['windows']:
                windows += 1
                seconds += w['seconds']
                for part, value in w['activity'].items():
                    amount = value * w['seconds']
                    activity[part] += amount
                    local[part] += amount
                    kinds[part][w['kinds'][part]] += amount
                for dimension in dimensions:
                    dimensions[dimension][w[dimension]] += w['seconds']
                for stem, value in w['layers'].items():
                    l = layer[stem]
                    l['observedSeconds'] += w['seconds']
                    l['audibleSeconds'] += w['seconds'] if value['audible'] else 0
                    l['focusSeconds'] += w['seconds'] if w['focusLayer'] == stem and value['audible'] else 0
                    if value['audible']:
                        l['associationTrials'] += 1
                        # An explicit control must pass; exposure alone never becomes association.
                        passed = value['correlation'] >= .55 and value['correlation'] - value['shiftedControl'] >= .15
                        if passed:
                            l['passedControlTrials'] += 1
                            l['associatedSeconds'] += w['seconds']
                            for part, amount in w['activity'].items():
                                l['byPartSeconds'][part] += amount * w['seconds']
        project_summaries.append({'id': project['id'], 'recordedAt': project['recordedAt'], 'bodyShares': shares(local)})
    for value in layer.values():
        value['focusFractionOfAudible'] = round(value['focusSeconds'] / value['audibleSeconds'], 4) if value['audibleSeconds'] else None
        value['associationPassRate'] = round(value['passedControlTrials'] / value['associationTrials'], 4) if value['associationTrials'] else None
        value['support'] = 'none' if not value['focusSeconds'] else 'sparse' if value['focusSeconds'] < 30 else 'supported'
    # Equal-sized early / recent windows, duration-weighted within each range.
    n = max(1, len(projects) // 3)
    def span(items):
        totals = defaultdict(float)
        for p in items:
            for take in p['recordings']:
                for w in take['windows']:
                    for key, val in w['activity'].items(): totals[key] += val * w['seconds']
        return shares(totals)
    early, recent = span(projects[:n]), span(projects[-n:])
    return {'counts': {'projects': len(projects), 'recordings': recordings, 'fourCountWindows': windows, 'observedSeconds': round(seconds, 3)},
            'movement': {'bodyShares': shares(activity), 'activitySeconds': dict(activity),
                         'upperDefinition': 'arms + torso', 'lowerDefinition': 'legs',
                         'upperShare': sum(shares(activity).get(p, 0) for p in ('arm_l', 'arm_r', 'torso')),
                         'kindsByPart': {p: shares(v) for p, v in kinds.items()},
                         'distributions': {k: shares(v) for k, v in dimensions.items()},
                         'trend': {'early': early, 'recent': recent, 'delta': {p: round(recent.get(p, 0) - early.get(p, 0), 4) for p in PARTS}}},
            'layers': layer, 'projects': project_summaries}


def candidates(profile, project_usage=None, layer_usage=None, available_layers=()):
    """Debug ranking: familiar directions unused in this project. Never an eligibility trigger."""
    if not profile: return []
    stats = profile['summary']
    if stats['counts']['fourCountWindows'] < 12: return []
    out = []
    body = stats['movement']['bodyShares']
    if project_usage:
        history = shares({k: body.get(k, 0) for k in PARTS[:4]})
        current = shares({k: project_usage.get(k, 0) for k in PARTS[:4]})
        for part in PARTS[:4]:
            gap = history[part] - current[part]
            if gap > .02:
                out.append({'kind': 'movement', 'target': part, 'score': round(gap, 4),
                            'reason': f'SYNTHETIC history: {part} {history[part]:.1%}; current project {current[part]:.1%}.',
                            'evidence': {'historicalShare': history[part], 'projectShare': current[part], 'projects': stats['counts']['projects']}})
    # Unknown current usage must not be silently treated as zero.
    canonical_usage = defaultdict(float)
    for k, v in (layer_usage or {}).items(): canonical_usage[ALIASES.get(k, k)] += v
    total_focus = sum(v['focusSeconds'] for v in stats['layers'].values())
    for original in available_layers:
        key = ALIASES.get(original, original)
        v = stats['layers'].get(key)
        if not v or not total_focus or key not in canonical_usage or v['focusSeconds'] < 30: continue
        habitual = v['focusSeconds'] / total_focus
        gap = habitual - canonical_usage[key]
        if gap > .02:
            out.append({'kind': 'layer', 'target': original, 'score': round(gap, 4),
                        'reason': f'SYNTHETIC explicit focus: {key} {habitual:.1%}; current project focus {canonical_usage[key]:.1%}.',
                        'evidence': {'focusSeconds': round(v['focusSeconds'], 2), 'historicalShare': habitual, 'projectShare': canonical_usage[key],
                                     'associationPassRate': v['associationPassRate']}})
    return sorted(out, key=lambda row: (-row['score'], row['target']))[:8]
