"""Debug-only intervention timing. This does not create or send suggestions."""
import math
import os
import re
import time
from .similarity import valid_counts

def _positive_config(name, default):
    try:
        value = float(os.getenv(name, str(default)))
        return value if math.isfinite(value) and 1 <= value <= 86400 else default
    except ValueError:
        return default

def parse_attempts(value):
    if not isinstance(value,list) or len(value)>100: return None
    out=[]
    for item in value:
        if not isinstance(item,dict) or set(item)-{'reviewedAt'}!={'startedAt','endedAt','start','end','outcome'}: return None
        if any(type(item[k]) not in (int,float) or not math.isfinite(item[k]) for k in ('startedAt','endedAt','start','end')): return None
        if not (0 <= item['startedAt'] <= item['endedAt'] <= 1e15 and 0 <= item['start'] < item['end'] <= 86400): return None
        if item['outcome'] not in ('recorded','saved','discarded','error'): return None
        if 'reviewedAt' in item and (type(item['reviewedAt']) not in (int,float) or not math.isfinite(item['reviewedAt'])
                                    or not item['endedAt']<=item['reviewedAt']<=1e15 or item['outcome'] not in ('saved','discarded')): return None
        out.append(dict(item))
    return out

PARTS = ('arm_l', 'arm_r', 'leg_l', 'leg_r')


def _num(value, low, high):
    return type(value) in (int, float) and math.isfinite(value) and low <= value <= high


def _int(value, low, high):
    return type(value) is int and low <= value <= high


def _text(value, limit):
    return isinstance(value, str) and 0 < len(value) <= limit


def parse_timeline_repetition(value):
    """The phone's comparison of the newest take with the rest of the timeline (app/src/analysis/timelineMotion.ts).

    Returns a cleaned copy, or None if anything is malformed. Similarities are heuristic scores, not probabilities.
    """
    if not isinstance(value, dict) or value.get('version') != 1 or value.get('status') not in ('ready', 'unavailable'):
        return None
    if not (isinstance(value.get('revision'), str) and re.fullmatch(r'[0-9a-f]{1,16}', value['revision'])
            and _num(value.get('threshold'), 0, 1) and _int(value.get('requiredOccurrences'), 1, 100)
            and _num(value.get('minDistanceCounts'), 0, 256) and type(value.get('candidate')) is bool):
        return None
    reference, current, groups = value.get('reference'), value.get('current'), value.get('groups')
    if not (isinstance(reference, dict) and _int(reference.get('videos'), 0, 1000) and _int(reference.get('windows'), 0, 1000000)):
        return None
    if current is not None and not (isinstance(current, dict) and _text(current.get('motifId'), 200)
                                    and _num(current.get('recordedAt'), 0, 1e15) and _int(current.get('windows'), 0, 1000)):
        return None
    if 'reason' in value and not _text(value['reason'], 300):
        return None
    if not isinstance(groups, list) or len(groups) > 6:
        return None
    clean = []
    for group in groups:
        times = ('timelineStart', 'timelineEnd', 'musicStart', 'musicEnd')
        if not (isinstance(group, dict) and group.get('group') in ('arms', 'legs') and all(_num(group.get(k), 0, 86400) for k in times)
                and _int(group.get('occurrences'), 1, 10000) and _int(group.get('videos'), 0, 1000)
                and isinstance(group.get('observedParts'), list) and 0 < len(group['observedParts']) <= 2
                and all(p in PARTS for p in group['observedParts']) and isinstance(group.get('matches'), list) and len(group['matches']) <= 3):
            return None
        matches = []
        for match in group['matches']:
            if not (isinstance(match, dict) and _text(match.get('motifId'), 200) and match.get('part') in PARTS and match.get('currentPart') in PARTS
                    and type(match.get('mirrored')) is bool and _num(match.get('similarity'), 0, 1) and all(_num(match.get(k), 0, 86400) for k in times)):
                return None
            if 'counts' in match and not valid_counts(match['counts']): return None
            entry = {k: match[k] for k in ('motifId', 'part', 'currentPart', 'mirrored', 'similarity', *times)}
            if 'counts' in match: entry['counts'] = [dict(c) for c in match['counts']]
            if 'comparedParts' in match:
                paired = match['comparedParts']
                if not isinstance(paired, list) or not 1 <= len(paired) <= 2: return None
                seen = set()
                for pair in paired:
                    if not isinstance(pair, dict) or set(pair) != {'currentPart','part','similarity'}: return None
                    if pair['currentPart'] not in PARTS or pair['part'] not in PARTS or not _num(pair['similarity'],0,1): return None
                    if pair['currentPart'] in seen or pair['currentPart'][:3] != pair['part'][:3]: return None
                    if (pair['currentPart'] != pair['part']) != match['mirrored']: return None
                    seen.add(pair['currentPart'])
                if abs(min(p['similarity'] for p in paired) - match['similarity']) > .002: return None
                entry['comparedParts'] = [dict(p) for p in paired]
            matches.append(entry)
        clean.append({**{k: group[k] for k in ('group', 'occurrences', 'videos', *times)}, 'observedParts': list(group['observedParts']), 'matches': matches})
    out = {k: value[k] for k in ('version', 'status', 'revision', 'threshold', 'requiredOccurrences', 'minDistanceCounts', 'candidate')}
    out.update(reference={'videos': reference['videos'], 'windows': reference['windows']}, groups=clean,
               current=None if current is None else {k: current[k] for k in ('motifId', 'recordedAt', 'windows')})
    if 'reason' in value:
        out['reason'] = value['reason']
    return out


def handle_timeline_repetition(state, role, data):
    """The phone sends this only when its timeline or newest take changes; it is kept for every later evaluation."""
    if role != 'publish' or data.get('type') != 'timeline_repetition':
        return False
    parsed = parse_timeline_repetition(data.get('value'))
    state['timeline_repetition'] = parsed if parsed is not None else {'status': 'invalid'}
    if parsed is not None:
        history = state.setdefault('repetition_evidence_history', {})
        history[parsed['revision']] = parsed
        while len(history) > 8: del history[next(iter(history))]
    return True


def distant_repetition(summary):
    if summary is None:
        return {'status': 'unavailable', 'reason': 'The phone has not sent a timeline comparison yet.'}
    if summary.get('status') == 'invalid':
        return {'status': 'unavailable', 'reason': 'The phone sent a malformed timeline comparison.'}
    if summary['status'] != 'ready':
        return {'status': 'unavailable', 'reason': summary.get('reason', 'No comparison yet.'), 'revision': summary['revision']}
    return {key: summary[key] for key in ('status', 'revision', 'threshold', 'requiredOccurrences', 'minDistanceCounts', 'reference', 'current', 'groups', 'candidate')}


def evaluate(state, *, attempts, recording, camera_fresh, movement, now, wall_ms=None, timeline_repetition=None, required_takes=3):
    """Returns auditable candidates, never opens the character or changes policy state."""
    wall_ms = time.time() * 1000 if wall_ms is None else wall_ms
    wait = _positive_config('INTERVENTION_WAIT_SECONDS',30)
    attempts = attempts if attempts is not None else []
    completed = [a for a in attempts if a['outcome'] != 'error' and a['endedAt'] <= wall_ms + 5000]
    last = max(completed,key=lambda a:a['endedAt']) if completed else None
    same = []
    if last:
        # Compare section overlap, not identical floating-point timestamps.
        for attempt in completed:
            overlap = max(0, min(last['end'],attempt['end'])-max(last['start'],attempt['start']))
            span = max(last['end']-last['start'],attempt['end']-attempt['start'])
            if span > 0 and overlap/span >= .8: same.append(attempt)
    seconds = max(0,(wall_ms-last['endedAt'])/1000) if last else None
    idle = bool(camera_fresh and isinstance(movement,dict) and movement.get('speed') == 'still' and not recording)
    if not idle: state['still_since'] = None
    elif state.get('still_since') is None: state['still_since'] = now
    still = max(0,now-state['still_since']) if state.get('still_since') is not None else 0
    reasons=[]
    if not recording and len(same)>=required_takes:
        reasons.append('same_section_one_take' if required_takes == 1 else 'same_section_three_takes')
    if not recording and seconds is not None and seconds>=wait: reasons.append('time_since_last_take')
    if idle and still>=wait: reasons.append('stillness')
    distant = distant_repetition(timeline_repetition)
    if not recording and distant.get('candidate'): reasons.append('distant_repetition')
    return {'mode':'diagnostic_only','candidate':bool(reasons),'reasons':reasons,'recording':bool(recording),
            'sameSection':{'count':len(same),'required':required_takes,'range':{'start':last['start'],'end':last['end']} if last else None},
            'sinceLastTakeSeconds':round(seconds,1) if seconds is not None else None,
            'stillSeconds':round(still,1) if idle else None,'waitSeconds':wait,
            'cameraStatus':'tracking' if camera_fresh else 'unavailable',
            'distantRepetition':distant}
