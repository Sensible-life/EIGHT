"""Bounded, explicit evidence for motion/instrument association in the Inspector."""
import asyncio
import json
from .diagnostics import number


def parse_alignment(value):
    if not isinstance(value, dict) or value.get('version') != 1:
        return None
    if value.get('status') not in ('ready', 'unavailable', 'pending'):
        return None
    if not all(isinstance(value.get(k), str) and len(value[k]) <= 160 for k in ('projectId', 'revision')):
        return None
    extra = {}
    if 'reason' in value:
        if not isinstance(value['reason'], str) or len(value['reason']) > 400:
            return None
        extra['reason'] = value['reason']
    if 'summary' in value:
        summary = value['summary']
        fields = ('observed', 'matched', 'ambiguous', 'windowCount', 'confirmedWindows', 'clippedWindows')
        if not isinstance(summary, dict) or not all(number(summary.get(k), 0, 1e9) for k in fields):
            return None
        if not number(summary.get('coverage'), 0, 1) or summary['matched'] > summary['observed'] or summary['confirmedWindows'] > summary['windowCount']:
            return None
        layers = summary.get('layers')
        if not isinstance(layers, list) or len(layers) > 32:
            return None
        if not all(isinstance(row, dict) and isinstance(row.get('stem'), str) and len(row['stem']) <= 64
                   and number(row.get('seconds'), 0, 1e9) and number(row.get('share'), 0, 1) for row in layers):
            return None
        optional = {}
        for key in ('signalMatched', 'mixInferred', 'inferredWindows'):
            if key in summary:
                if not number(summary[key], 0, 1e9): return None
                optional[key] = summary[key]
        for row in layers:
            if any(k in row and not number(row[k], 0, 1e9) for k in ('signalSeconds','mixSeconds')): return None
        extra['summary'] = {**{k:summary[k] for k in (*fields, 'coverage')},
                            'layers':[{k:row[k] for k in ('stem', 'seconds', 'share', 'signalSeconds', 'mixSeconds') if k in row} for row in layers], **optional}
    rows = value.get('windows')
    if not isinstance(rows, list) or len(rows) > 8:
        return None
    clean = []
    for row in rows:
        if not isinstance(row, dict) or row.get('part') not in ('arm_l', 'arm_r', 'leg_l', 'leg_r'):
            return None
        if not all(number(row.get(k)) for k in ('start', 'end', 'sourceStart', 'sourceEnd')) or row['end'] <= row['start']:
            return None
        if type(row.get('confirmed')) is not bool or row.get('status') not in ('candidate', 'ambiguous', 'insufficient'):
            return None
        if not isinstance(row.get('reason'), str) or len(row['reason']) > 200 or not number(row.get('margin'), 0, 1):
            return None
        scores = row.get('scores')
        if not isinstance(scores, list) or len(scores) > 3:
            return None
        metadata = {}
        if 'basis' in row:
            if row['basis'] not in ('rhythm','dynamics','mix_only','none'): return None
            metadata['basis'] = row['basis']
        if 'mixKnownFraction' in row:
            if not number(row['mixKnownFraction'],0,1): return None
            metadata['mixKnownFraction'] = row['mixKnownFraction']
        checked = []
        for score in scores:
            if not isinstance(score, dict) or not isinstance(score.get('stem'), str) or len(score['stem']) > 64:
                return None
            if not all(number(score.get(k), 0, 1) for k in ('score', 'shiftedScore')) or not number(score.get('offset'), -.12, .12):
                return None
            pairs = score.get('pairs')
            if not isinstance(pairs, list) or len(pairs) > 8 or not all(isinstance(p, dict) and number(p.get('motion')) and number(p.get('audio')) for p in pairs):
                return None
            evidence = {}
            for key in ('rhythmScore','dynamicsScore','dynamicsControl','enabledFraction','audibleFraction','priority'):
                if key in score:
                    if not number(score[key],0,1): return None
                    evidence[key] = score[key]
            if 'gain' in score:
                if not number(score['gain'],0,2.25): return None
                evidence['gain'] = score['gain']
            if 'eligible' in score:
                if type(score['eligible']) is not bool: return None
                evidence['eligible'] = score['eligible']
            if 'dynamicsChannel' in score:
                if score['dynamicsChannel'] not in ('none','speed_energy','change_energy'): return None
                evidence['dynamicsChannel'] = score['dynamicsChannel']
            if 'basis' in score:
                if score['basis'] not in ('none','rhythm','dynamics'): return None
                evidence['basis'] = score['basis']
            checked.append({**{k:score[k] for k in ('stem', 'score', 'shiftedScore', 'offset')},
                            'pairs':[{k:p[k] for k in ('motion', 'audio')} for p in pairs], **evidence})
        clean.append({**{k:row[k] for k in ('part', 'start', 'end', 'sourceStart', 'sourceEnd', 'confirmed', 'status', 'reason', 'margin')}, 'scores':checked, **metadata})
    return {**{k:value[k] for k in ('version', 'projectId', 'revision', 'status')}, 'windows':clean, **extra}


async def handle_layer_alignment(state, role, packet):
    if packet.get('type') != 'layer_alignment':
        return False
    value = parse_alignment(packet.get('value')) if role == 'publish' else None
    if value is not None:
        encoded = json.dumps({'type':'layer_alignment', 'value':value}, allow_nan=False)
        state['layer_alignment'] = encoded
        await asyncio.gather(*(v.send_text(encoded) for v in list(state['viewers'])), return_exceptions=True)
    return True
