"""Deterministic evidence-ranking model, independent of intervention eligibility.

Scores are policy utilities, NOT probabilities or validated measures of creativity.
Observed facts and model interpretations select an explicit creative experiment.
No randomness, round-robin selection, or inference calls occur during recording.
"""
from copy import deepcopy
import json
import time
from uuid import uuid4
from .decision_context import PARTS

VERSION = 'evidence_rank_v1'
WEIGHTS = {'relevance': .35, 'reliability': .3, 'exploration': .15, 'history': .1, 'music': .1}
NAMES = {'arm_l':'left arm','arm_r':'right arm','leg_l':'left leg','leg_r':'right leg'}
MOODS = {
    'peaceful': ('smooth', 'connect the movements without a sharp stop'),
    'relaxed': ('smooth', 'let one movement flow into the next'),
    'dreamy': ('smooth', 'let a reach float into a continuous pathway'),
    'romantic': ('smooth', 'connect a small gesture to a sustained reach'),
    'melancholic': ('sustained', 'stretch one gesture across two counts'),
    'solemn': ('sustained', 'hold one shape, then release it slowly'),
    'restrained': ('small', 'compress one movement closer to your body'),
    'energetic': ('large', 'expand one movement while keeping its count'),
    'uplifting': ('large', 'build from a small gesture into a wider reach'),
    'joyful': ('light', 'try a light step followed by an open reach'),
    'playful': ('contrast', 'alternate a small gesture with a larger one'),
    'aggressive': ('sharp', 'give one movement a clear stop, then release it'),
    'tense': ('contrast', 'hold one shape briefly, then release it'),
    'dark': ('contained', 'try a contained gesture followed by an opening'),
}


def mood_evidence(music, loop):
    rejected=[]
    if not music or music.get('status')!='ready': return [], ['Music mood model result unavailable.']
    if music.get('model')=='laion/larger_clap_music': return [], ['Legacy degenerate mood model excluded.']
    regions=[('whole song',music.get('overall'),1.)]
    if loop and loop['end']>loop['start']:
        for s in music.get('sections',[]):
            overlap=max(0,min(loop['end'],s['end'])-max(loop['start'],s['start']))/(loop['end']-loop['start'])
            if overlap>=.8: regions.append((f'section {s["label"]}',s['summary'],.85))
    out=[]
    for source, summary, priority in regions:
        if not summary or summary['coverage']<.5 or summary['analyzedSeconds']<4:
            rejected.append(f'{source}: too little music coverage.'); continue
        scores=sorted(((k,v) for k,v in summary['similarities'].items() if k in MOODS),key=lambda x:(-x[1],x[0]))
        if len(scores)<2 or scores[0][1]<.1 or scores[0][1]-scores[1][1]<.02:
            rejected.append(f'{source}: weak or indistinguishable mood scores.'); continue
        label,score=scores[0];margin=score-scores[1][1]
        out.append({'label':label,'source':source,'score':score,'margin':margin,'coverage':summary['coverage'],
                    'priority':priority,'model':music['model'],'revision':music['revision']})
    return out,rejected


def select(state, runtime, eligibility, scope='real'):
    """Return proposal + full audit. Eligibility is input; this cannot change it."""
    context=state.get('decision_context')
    missing=[]
    if not context or context['projectId']!=runtime.get('projectId'):
        context={};missing.append('Current project decision context unavailable or mismatched.')
    options=[]
    def add(key,axis,target,title,detail,evidence,reliability,exploration,history=0,related=False,extra=None):
        options.append({'key':key,'axis':axis,'target':target,'title':title,'detail':detail,
                        'evidence':deepcopy(evidence),'related':related,'factors':{'relevance':1. if related else .55,
                        'reliability':reliability,'exploration':exploration,'history':history},**(extra or {})})
    repetition=eligibility.get('distantRepetition') or {}
    repeat_trigger='distant_repetition' in eligibility.get('reasons',[])
    if repeat_trigger and repetition.get('status')=='ready' and repetition.get('revision')==context.get('motionRevision'):
        for group in repetition.get('groups',[]):
            if group['occurrences']<repetition.get('requiredOccurrences',3): continue
            matches=[m for m in group['matches'] if m['similarity']>=repetition['threshold'] and len(m.get('counts',[]))==4
                     and sum(c['framePose']>=.5 and c['motion']>=.5 for c in m['counts'])>=3]
            if not matches:
                missing.append(f'{group["group"]}: repetition triggered, but paired count/frame evidence is weak or missing.');continue
            label='arm' if group['group']=='arms' else 'leg'
            confidence=min(m['similarity'] for m in matches)
            reference={**repetition,'groups':[{**group,'matches':matches}]}
            evidence=[{'source':'timeline_repetition','revision':repetition['revision'],'group':group['group'],
                       'range':[group['timelineStart'],group['timelineEnd']], 'matchedReferences':len(matches),
                       'minimumSimilarity':confidence,'meaning':'Heuristic four-count candidate; paired video evidence attached.'}]
            variants=[('pathway',f'Try a new {label} pathway in these four counts.', 'Keep the rhythm; send the movement through a different direction and connect it back to your phrase.'),
                      ('amplitude',f'What if this {label} phrase became smaller?', 'Keep its four-count rhythm, compress the movement, then reconnect to your next phrase.')]
            for axis,title,detail in variants:
                add(f'repeat:{group["group"]}:{axis}',axis,group['observedParts'][0],title,detail,evidence,
                    .65+.3*confidence,.8,related=True,extra={'repetitionEvidence':reference})
    elif repeat_trigger:
        missing.append('Repetition evidence is stale or has no matching timeline revision.')
    body=context.get('currentBody') or {}
    shares=body.get('shares',{})
    history=context.get('historyBody') or {}
    history_supported=(history.get('projects',0)>=2 and history.get('samples',0)>=20
                       and all(part in history.get('shares',{}) for part in PARTS)
                       and sum(history['shares'].values())>.98)
    if body.get('sampleCount',0)>=8 and len(shares)>=2:
        maximum=max(shares.values())
        for part,value in shares.items():
            gap=maximum-value
            if gap<.1: continue
            familiar=max(0,history.get('shares',{}).get(part,0)-value) if history_supported else 0
            evidence=[{'source':'retained_timeline_body','part':part,'share':value,'samples':body['sampleCount'],
                       'largestObservedShare':maximum,'meaning':'Relative activity among observed limbs, not skill or intention.'}]
            if history_supported:
                evidence.append({'source':'other_projects_body','projects':history['projects'],'share':history['shares'].get(part),
                                 'meaning':'Earlier recorded activity; current project excluded.'})
            add(f'body:{part}','body',part,f'What if your {NAMES[part]} led the next phrase?',
                'Start one movement from this part, then connect it to your existing phrase. Keep or adapt the idea.',
                evidence,min(.9,.6+body['sampleCount']/200),min(1,gap*2),min(1,familiar*3))
            if repeat_trigger and any(o['related'] for o in options):
                related=next(o for o in options if o['related'])
                add(f'repeat:initiation:{part}','initiation',part,f'Start the repeated phrase from your {NAMES[part]}.',
                    'Keep the four-count rhythm, but let this part initiate before the rest of the body follows.',
                    related['evidence']+evidence,.75,min(1,gap*2),min(1,familiar*3),True,
                    {'repetitionEvidence':related['repetitionEvidence']})
    else: missing.append('Insufficient retained motion samples for a body-use recommendation.')

    alignment=json.loads(state.get('layer_alignment','{}')).get('value',{})
    s=alignment.get('summary') or {}
    usable=(alignment.get('status')=='ready' and alignment.get('projectId')==runtime.get('projectId')
            and alignment.get('revision')==context.get('layerRevision') and s.get('observed',0)>=8)
    history_layers=context.get('historyLayers') or {}
    hist_total=history_layers.get('signalSeconds',0)
    hist_usable=history_layers.get('projects',0)>=2 and hist_total>=16 and hist_total/max(1,history_layers.get('observed',0))>=.25
    hist={row['stem']:row['signalSeconds']/hist_total for row in history_layers.get('layers',[])} if hist_usable else {}
    signal=s.get('signalMatched',0)
    if usable and signal>=4 and signal/max(1,s['observed'])>=.25:
        rows={row['stem']:row for row in s['layers']}
        for stem in context.get('availableLayers',[]):
            current=rows.get(stem,{}).get('signalSeconds',0)/signal
            if current>=.4: continue
            familiar=max(0,hist.get(stem,0)-current)
            evidence=[{'source':'retained_timeline_layer','stem':stem,'signalShare':current,'signalSeconds':signal,
                       'coverage':signal/s['observed'],'mixEstimateSeconds':rows.get(stem,{}).get('mixSeconds',0),
                       'meaning':'Movement-supported association; mixer exposure is not a preference.'}]
            if hist_usable: evidence.append({'source':'other_projects_layer','projects':history_layers['projects'],
                'stem':stem,'signalShare':hist.get(stem,0),'meaning':'Inferred association tendency, not explicit preference; current project excluded.'})
            add(f'layer:{stem}','layer',stem,f'What changes if you listen to {stem.replace("_"," ")} on its own?',
                'Use the watch mixer. Let a change in that sound reshape one movement; then try it again with the full mix.',
                evidence,min(.9,.55+signal/s['observed']*.3),.6-current,min(1,familiar*2))
    else: missing.append('Layer association is missing, stale, sparse or predominantly mixer-only; no unused-instrument claim.')

    moods, why=mood_evidence(context.get('music'),runtime.get('loop'))
    missing.extend(why)
    for m in moods:
        texture, action=MOODS[m['label']]
        add(f'mood:{m["label"]}:{m["source"]}','texture',texture,
            f'Explore a {texture} version of your phrase.', f'Keep the counts and {action}. This is one interpretation of the music; adapt or skip it.',
            [{**m,'region':m['source'],'source':'music_mood','meaning':'Audio/text model interpretation, not an emotion measurement or probability.'}],
            min(.8,.5+m['margin']*2)*m['priority'],.6)

    # Compose the selected physical experiment with a supported musical quality.
    # The mood hypothesis is never allowed to manufacture a movement observation.
    primary_mood=max(moods,key=lambda m:m['priority']*m['coverage'],default=None)
    for o in options:
        o['factors']['music']=0
        if o['axis']=='texture':
            o['factors']['music']=o['evidence'][0]['priority']
        elif primary_mood and o['axis']!='layer':
            quality=MOODS[primary_mood['label']][0]
            # This candidate explicitly explores compression. An expansive or
            # contrasting interpretation would contradict that instruction.
            if o['axis']=='amplitude' and quality in ('large','contrast'):
                continue
            affinity=1. if (o['axis']=='pathway' and quality=='smooth') or (o['axis']=='amplitude' and quality in ('large','small')) else .5
            o['factors']['music']=affinity*primary_mood['priority']
            o['detail'] += f' Explore a {quality} quality with the music.'
            o['evidence'].append({**primary_mood,'region':primary_mood['source'],'source':'music_mood',
                                  'meaning':'Optional music interpretation applied to the movement experiment.'})
    responses={f['id']:f for f in context.get('feedback',[]) if f['scope']==scope}
    responses.update({k:f for k,f in state.get('decision_responses',{}).items() if f['scope']==scope})
    recent=sorted(responses.values(),key=lambda f:f['at'],reverse=True)[:10]
    for o in options:
        past=[f for f in responses.values() if f['axis']==o['axis'] and f['choice']!='shown']
        accepts=sum(f['choice']=='accept' for f in past); declines=len(past)-accepts
        preference=(accepts-declines)/(len(past)+4)*.12
        novelty_penalty=.16 if any(f['key']==o['key'] for f in recent[:3]) else 0
        o['responseEvidence']={'accept':accepts,'dismiss':declines,'scope':scope,'meaning':'Willingness to try, not proof of benefit.'}
        o['factors'].update(preference=preference,recentPenalty=novelty_penalty)
        o['score']=round(sum(WEIGHTS[k]*o['factors'][k] for k in WEIGHTS)+preference-novelty_penalty,4)
    related=any(o['related'] for o in options)
    options.sort(key=lambda o:(-int(o['related'] if related else False),-o['score'],o['key']))
    chosen=options[0] if options else None
    trace={'version':VERSION,'status':'selected' if chosen else 'insufficient_evidence',
           'projectId':runtime.get('projectId'),'contextRevision':context.get('revision'),
           'triggerReasons':eligibility.get('reasons',[]),'weights':WEIGHTS,'missing':missing,
           'timingEvidence':{k:eligibility[k] for k in ('sameSection','sinceLastTakeSeconds','stillSeconds','waitSeconds','cameraStatus','review') if k in eligibility},
           'selectedKey':chosen['key'] if chosen else None,'scope':scope,
           'candidates':[{k:o[k] for k in ('key','axis','target','related','score','factors','evidence','responseEvidence')} |
                         {'selection': 'selected' if o is chosen else 'less relevant to repetition' if related and not o['related'] else 'lower policy utility (stable key breaks ties)'} for o in options],
           'meaning':'Deterministic heuristic policy scores; not calibrated probabilities or measured creative quality.'}
    if not chosen: return None,trace
    facts=[]
    for e in chosen['evidence']:
        source=e['source']
        if source=='timeline_repetition': facts.append(f"{e['group']}: {e['matchedReferences']} frame-supported references; weakest similarity {e['minimumSimilarity']:.0%} (heuristic).")
        elif source=='retained_timeline_body': facts.append(f"{NAMES[e['part']]}: {e['share']:.0%} of observed limb activity in {e['samples']} retained samples.")
        elif source=='other_projects_body': facts.append(f"Earlier {e['projects']} projects: {e['share']:.0%} recorded activity for this part.")
        elif source=='retained_timeline_layer': facts.append(f"{e['stem']}: {e['signalShare']:.0%} of movement-supported instrument matches; coverage {e['coverage']:.0%}. Mixer-only time is supplementary.")
        elif source=='other_projects_layer': facts.append(f"Earlier {e['projects']} projects: {e['signalShare']:.0%} matched to {e['stem']}; inferred tendency, not explicit preference.")
        elif source=='music_mood': facts.append(f"{e['model']} interprets the {e['region']} as {e['label']} (cosine {e['score']:.3f}, margin {e['margin']:.3f}); not a measured emotion.")
    response=chosen['responseEvidence']
    if response['accept']+response['dismiss']:
        facts.append(f"Earlier responses on this feedback axis: {response['accept']} tried, {response['dismiss']} skipped; these adjust priority, not evidence of effectiveness.")
    timing=[]
    for trigger in eligibility.get('reasons',[]):
        if trigger=='same_section_one_take':
            timing.append('a completed take in UT intervention mode (one-take threshold)')
        elif trigger=='same_section_three_takes':
            timing.append(f"{eligibility.get('sameSection',{}).get('count',3)} takes in the same music range")
        elif trigger=='time_since_last_take':
            seconds=eligibility.get('sinceLastTakeSeconds')
            timing.append(f"{seconds:g} seconds since the last take" if seconds is not None else 'a long pause since the last take')
        elif trigger=='stillness':
            seconds=eligibility.get('stillSeconds')
            timing.append(f"{seconds:g} seconds of observed low movement" if seconds is not None else 'sustained low movement observed by the camera')
        elif trigger=='distant_repetition': timing.append('a repeated four-count movement candidate in separate timeline ranges')
        elif trigger=='display_button': timing.append('Inspector test button')
    proposal={'id':uuid4().hex,'kind':'suggestion','trigger':'evidence_conditions','symbol':'',
              **{k:chosen[k] for k in ('key','axis','target','title','detail')},'scope':scope,
              'reason':'Timing: '+'; '.join(timing)+'. Content: '+' '.join(facts),
              'decision':deepcopy(trace),**({'repetitionEvidence':deepcopy(chosen['repetitionEvidence'])} if 'repetitionEvidence' in chosen else {})}
    return proposal,trace


def feedback_record(proposal, choice):
    if not proposal or proposal.get('trigger')!='evidence_conditions': return None
    return {'id':proposal['id'],'key':proposal['key'],'axis':proposal['axis'],'target':proposal['target'],
            'scope':proposal['scope'],'choice':choice,'at':round(time.time()*1000)}
