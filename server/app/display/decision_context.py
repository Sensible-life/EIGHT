"""Bounded evidence contract, sent on edits rather than in every pose heartbeat."""
import math
import re

AXES = ('pathway', 'amplitude', 'initiation', 'body', 'layer', 'texture', 'timing')
PARTS = ('arm_l', 'arm_r', 'leg_l', 'leg_r')


def num(v, low=0, high=1e9):
    return type(v) in (int, float) and math.isfinite(v) and low <= v <= high


def text(v, limit=160):
    return isinstance(v, str) and 0 < len(v) <= limit


def shares(v, empty=False):
    return isinstance(v, dict) and set(v) <= set(PARTS) and all(num(n, 0, 1) for n in v.values()) and (
        abs(sum(v.values()) - 1) <= .02 or (empty and sum(v.values()) == 0))


def feedback(v):
    if not isinstance(v, dict) or not all(text(v.get(k)) for k in ('id','key','scope')) or not text(v.get('target'),64): return None
    if v.get('axis') not in AXES or v.get('choice') not in ('shown','accept','dismiss') or not num(v.get('at'),0,1e15): return None
    return {k:v[k] for k in ('id','key','scope','axis','target','choice','at')}


def mood_summary(v):
    if v is None: return None
    if not isinstance(v, dict) or not num(v.get('coverage'),0,1) or not num(v.get('analyzedSeconds'),0,86400): raise ValueError()
    scores=v.get('similarities')
    if not isinstance(scores,dict) or len(scores)>32 or any(not re.fullmatch('[a-z_]{1,32}',k) or not num(n,-1,1) for k,n in scores.items()): raise ValueError()
    return {k:v[k] for k in ('coverage','analyzedSeconds','similarities')}


def music(v, project):
    if v is None: return None
    if not isinstance(v,dict) or v.get('projectId')!=project or v.get('status') not in ('ready','silent','disabled','unavailable'): raise ValueError()
    if not text(v.get('model')) or not text(v.get('revision')) or not isinstance(v.get('sections'),list) or len(v['sections'])>200: raise ValueError()
    sections=[]
    for s in v['sections']:
        if not isinstance(s,dict) or not num(s.get('start'),0,86400) or not num(s.get('end'),0,86400) or s['end']<=s['start'] or not text(s.get('label'),100): raise ValueError()
        sections.append({k:s[k] for k in ('start','end','label')} | {'summary':mood_summary(s.get('summary'))})
    return {k:v[k] for k in ('projectId','status','model','revision')} | {'overall':mood_summary(v.get('overall')),'sections':sections}


def parse_context(v):
    try:
        if not isinstance(v,dict) or v.get('version')!=1 or not all(text(v.get(k)) for k in ('projectId','revision','motionRevision')): return None
        if v.get('layerRevision') is not None and not text(v['layerRevision']): return None
        body=v.get('currentBody')
        if body is not None and (not isinstance(body,dict) or not shares(body.get('shares')) or not num(body.get('sampleCount')) or not num(body.get('clipCount'))): return None
        h=v.get('historyBody'); layers=v.get('historyLayers')
        if not isinstance(h,dict) or not num(h.get('projects'),0,1000) or not num(h.get('samples')) or not shares(h.get('shares'),empty=True): return None
        if not isinstance(layers,dict) or not num(layers.get('projects'),0,1000) or not num(layers.get('observed')) or not num(layers.get('signalSeconds'),0,layers['observed']): return None
        if not isinstance(layers.get('layers'),list) or len(layers['layers'])>32: return None
        names=set()
        for l in layers['layers']:
            if not isinstance(l,dict) or not text(l.get('stem'),64) or not num(l.get('signalSeconds'),0,layers['signalSeconds']) or l['stem'] in names: return None
            names.add(l['stem'])
        if sum(l['signalSeconds'] for l in layers['layers'])>layers['signalSeconds']+.01: return None
        available=v.get('availableLayers')
        if not isinstance(available,list) or len(available)>32 or any(not isinstance(s,str) or not re.fullmatch('[a-zA-Z0-9_-]{1,64}',s) for s in available): return None
        responses=v.get('feedback')
        if not isinstance(responses,list) or len(responses)>200 or any(feedback(f) is None for f in responses): return None
        return {k:v[k] for k in ('version','projectId','revision','motionRevision','layerRevision')} | {
            'currentBody':None if body is None else {k:body[k] for k in ('shares','sampleCount','clipCount')},
            'historyBody':{k:h[k] for k in ('shares','samples','projects')},
            'historyLayers':{k:layers[k] for k in ('projects','observed','signalSeconds')} | {'layers':[{k:l[k] for k in ('stem','signalSeconds')} for l in layers['layers']]},
            'availableLayers':sorted(set(available)), 'music':music(v.get('music'),v['projectId']),
            'feedback':[feedback(f) for f in responses]}
    except (ValueError,TypeError,KeyError): return None


def handle_context(state, role, data):
    if data.get('type')!='decision_context': return False
    if role=='publish':
        state['decision_context']=parse_context(data.get('value'))
    return True
