"""Opt-in facilitator protocol for the Week 12–13 test and the live demo.

The agreed timing conditions trigger B-2. Stored timeline analysis selects ideas;
missing data never becomes evidence of an unused body part/layer.
The log is bounded, room-local and explicitly exportable (not preference training).
"""
import asyncio
import json
import time
from time import monotonic
from uuid import uuid4

from .interventions import ManualIntervention
from .eligibility import evaluate

PHASES = ('off', 'baseline', 'intro', 'explore', 'intervention', 'review')


def required_takes(study):
    """UT B-2 offers an evidence-based idea after the first completed take."""
    return 1 if study.get('phase') == 'intervention' else 3


def active(state):
    return state.get('study', {}).get('phase', 'off') != 'off'


def controller(state):
    return state.setdefault('manual_intervention', ManualIntervention())


def log(study, event, **data):
    study.setdefault('events', []).append({'at': round(time.time() * 1000), 'event': event,
                                         'phase': study['phase'], **data})
    study['events'] = study['events'][-500:]


def snapshot(state):
    study = state.get('study', {})
    return {'type': 'study_state', 'value': {
        'version': 1, 'runId': study.get('runId'), 'phase': study.get('phase', 'off'), 'genre': state.get('genre'),
        'count': study.get('count', 0), 'required': required_takes(study), 'range': study.get('range'),
        'eligibility': study.get('eligibilityResult'),
        'rules': {'sameRangeTakes': required_takes(study), 'rangeOverlap': .8, 'settleSeconds': 0,
                  'reviewRequired': True, 'idleSettleSeconds': 2, 'cooldownSeconds': 90,
                  'timing': 'same-section takes OR distant repeated movement OR waiting OR observed stillness'},
        'status': study.get('status', 'Select a test phase to begin.'),
        'events': study.get('events', []), 'retention': 'Room memory; export before closing the session or restarting the server.'}}


async def send_all(state, packet):
    recipients = list(state.get('viewers', []))
    if state.get('publisher') is not None:
        recipients.append(state['publisher'])
    await asyncio.gather(*(ws.send_text(json.dumps(packet, allow_nan=False)) for ws in recipients), return_exceptions=True)


def clear_proposal(state, reason):
    control = controller(state)
    if control.pending and active(state):
        log(state['study'], 'proposal_closed', proposalId=control.pending['id'], reason=reason)
    control.pending = None
    control.response = None
    control.feedback = None


async def handle_study_message(state, role, data):
    if data.get('type') not in ('study_phase', 'study_status', 'study_genre'):
        return False
    if role != 'view':
        return True
    if data['type'] == 'study_genre':
        from .genre import GENRES
        genre = data.get('genre') or None
        if genre is not None and genre not in GENRES:
            return True
        state['genre'] = genre
        state.pop('genre_used', None)  # a new participant hears the genre's suggestions from the start
        if state.get('study'):
            log(state['study'], 'genre', genre=genre)
        await send_all(state, snapshot(state))
        return True
    if data['type'] == 'study_phase':
        phase = data.get('phase')
        if phase not in PHASES:
            return True
        old = state.get('study', {})
        if old.get('phase') == phase and data.get('restart') is not True and data.get('newRun') is not True:
            await send_all(state, snapshot(state))
            return True
        clear_proposal(state, 'phase_change')
        if data.get('newRun') is True:
            old = {}
        clock = state.get('study_clock')
        boundary = clock['wall'] + (monotonic() - clock['at']) * 1000 if clock else None
        state['study'] = study = {
            'runId': old.get('runId', uuid4().hex), 'phase': phase,
            'boundary': boundary, 'session': state.get('study_session'), 'used': set(), 'seen': set(),
            'count': 0, 'range': None, 'settled': None, 'sequence': old.get('sequence', 0),
            'eligibility': {}, 'offered': set(), 'lastOfferedAt': None, 'lastOfferedTake': None,
            'events': old.get('events', []), 'dismissed': old.get('dismissed', {}),
            'status': 'Waiting for fresh phone session data.' if phase == 'intervention' else 'Suggestions suppressed in this phase.'}
        log(study, 'phase_started', countingFromPhoneMs=boundary)
        await send_all(state, controller(state).packet(monotonic()))
    await send_all(state, snapshot(state))
    return True


def suggestion(state, study, packet, context, eligibility):
    """Compatibility boundary: content selection never changes timing."""
    from .decision import select
    from .genre import apply as genre_words
    proposal, trace = select(state, context, eligibility,
                             study['runId'] if active(state) else 'real')
    state['last_decision'] = {'type': 'intervention_decision', 'value': trace}
    return genre_words(state, proposal)  # the participant's genre changes the words only, never the timing


def record_response(state, proposal, choice):
    if state.get('study') and proposal.get('trigger') == 'evidence_conditions':
        study = state['study']
        log(study, 'response', proposalId=proposal['id'], choice=choice,
            note='Acceptance is willingness to try, not proof of following the suggestion.')
        if choice == 'dismiss':
            axis = proposal.get('axis', 'variation')
            study['dismissed'][axis] = study['dismissed'].get(axis, 0) + 1


async def observe_study(state, packet, context, attempts, recording, now, wall, camera_fresh=False):
    """Called by live phone heartbeats, including when no pose is detected."""
    ids = [context.get(k) for k in ('projectId', 'sessionId')]
    session = tuple(ids) if all(isinstance(v, str) and 0 < len(v) <= 160 for v in ids) else None
    managed = active(state) or (session is not None and attempts is not None)
    if managed and 'study' not in state:
        state['study'] = {'runId': uuid4().hex, 'phase': 'off', 'boundary': 0,
            'session': session, 'used': set(), 'seen': set(), 'count': 0, 'range': None,
            'settled': None, 'sequence': 0, 'eligibility': {}, 'offered': set(),
            'lastOfferedAt': None, 'lastOfferedTake': None, 'events': [], 'dismissed': {}}
    if managed:
        packet['agent'] = {'state': 'observing', 'proposal': None, 'soon': 0, 'mode': 'evidence'}
        packet['decisionManaged'] = True
        packet['study'] = {'phase': state['study']['phase'], 'active': active(state)}
    if wall is None:
        return
    state['study_clock'] = {'wall': wall, 'at': now}
    state['study_session'] = session
    if not managed:
        return
    study = state['study']
    if now - study.get('lastObservation', now) >= 3:
        study['eligibility']['still_since'] = None
        study['settled'] = None
    study['lastObservation'] = now
    before = (study.get('count'), study.get('status'), len(study['events']))
    if study['boundary'] is None or study.get('session') != session:
        clear_proposal(state, 'session_change')
        await send_all(state, controller(state).packet(now))
        study.update(boundary=wall, session=session, used=set(), seen=set(), count=0, range=None, settled=None,
                     eligibility={}, offered=set(), lastOfferedAt=None, lastOfferedTake=None)
        log(study, 'counting_started', phoneMs=wall, projectId=ids[0], sessionId=ids[1])
    # Old MovementGuide and diagnostic candidate bubbles must not participate in UT.
    if 'interventionEligibility' in packet:
        packet['interventionEligibility']['mode'] = 'study_diagnostic_only'
    takes = []
    for a in attempts or []:
        key = (a['startedAt'], a['endedAt'])
        if a['outcome'] == 'error' or a['startedAt'] < study['boundary'] or a['endedAt'] > wall or key in {t[0] for t in takes}:
            continue
        takes.append((key, a))
        if key not in study['seen']:
            study['seen'].add(key)
            log(study, 'take_completed', **a)
    remaining = [(key, a) for key, a in takes if key not in study['used']]
    same = []
    if remaining:
        last = max(remaining, key=lambda pair: pair[1]['endedAt'])[1]
        same = [(key, a) for key, a in remaining if max(0, min(last['end'], a['end']) - max(last['start'], a['start'])) /
                max(last['end'] - last['start'], a['end'] - a['start']) >= .8]
        study['range'] = {k: last[k] for k in ('start', 'end')}
    study['count'] = len(same)
    repeated = state.get('timeline_repetition')
    # A comparison from before this phase/session must not trigger a new participant.
    if not repeated or (repeated.get('current') or {}).get('recordedAt', 0) < study['boundary']:
        repeated = None
    eligibility = evaluate(study['eligibility'], attempts=[a for _, a in takes], recording=recording,
                           camera_fresh=camera_fresh, movement=packet.get('movement'), now=now, wall_ms=wall,
                           timeline_repetition=repeated, required_takes=required_takes(study))
    eligibility['mode'] = 'study_conditions'
    eligibility['sameSection']['count'] = len(same)
    if len(same) < required_takes(study):
        eligibility['reasons'] = [r for r in eligibility['reasons'] if r not in ('same_section_three_takes', 'same_section_one_take')]
    latest = max((a['endedAt'] for _, a in takes), default=None)
    latest_take = max((a for a in attempts or [] if a['outcome'] != 'error' and a['endedAt'] <= wall),
                      key=lambda a:a['endedAt'], default=None)
    # A file may already be saved automatically while the watch still shows Review.
    # Only an explicit Save/Discard decision releases the post-recording offer.
    review_pending = bool(latest_take and (latest_take.get('reviewedAt') is None or latest_take['reviewedAt'] > wall))
    eligibility['review'] = {'status': 'awaiting_choice' if review_pending else 'resolved' if latest_take else 'no_take',
                             'outcome': latest_take['outcome'] if latest_take else None,
                             'reviewedAt': latest_take.get('reviewedAt') if latest_take else None}
    # A previous offer already addressed this pause; don't turn it into a new
    # idle/wait offer just because the timer continued after Try or Skip.
    if study['lastOfferedAt'] is not None and latest == study['lastOfferedTake']:
        eligibility['reasons'] = []
    tokens = {
        'same_section_three_takes': 'takes:' + repr([k for k, _ in same]),
        'same_section_one_take': 'takes:' + repr([k for k, _ in same]),
        'time_since_last_take': f'wait:{latest}',
        'stillness': f'still:{study["eligibility"].get("still_since")}',
        'distant_repetition': f'repeat:{((repeated or {}).get("current") or {}).get("motifId")}',
    }
    eligibility['reasons'] = [r for r in eligibility['reasons'] if tokens[r] not in study['offered']]
    eligibility['candidate'] = bool(eligibility['reasons'])
    study['eligibilityResult'] = eligibility
    packet['study']['eligibility'] = eligibility
    control = controller(state)
    if study['phase'] not in ('off', 'intervention'):
        study['status'] = 'Suggestions suppressed in this phase; recording and playback remain available.'
    elif recording:
        study['settled'] = None
        study['nextDecisionAt'] = 0
        study['status'] = 'Recording — no intervention.'
        if control.pending:
            clear_proposal(state, 'new_recording')
            await send_all(state, control.packet(now))
    elif review_pending:
        study['settled'] = None
        study['nextDecisionAt'] = 0
        study['status'] = 'Review pending — choose Save or Discard on the watch before an intervention.'
        if control.pending:
            clear_proposal(state, 'review_pending')
            await send_all(state, control.packet(now))
    elif not control.enabled:
        study['settled'] = None
        study['status'] = 'Suggestions paused by user.'
    elif control.pending:
        study['status'] = 'Idea offered — free to try, adapt or skip.'
    elif study['lastOfferedAt'] is not None and now - study['lastOfferedAt'] < 90:
        study['settled'] = None
        study['status'] = 'Cooldown — leave time to try or adapt the previous idea (90 seconds).'
    elif not eligibility['candidate']:
        study['settled'] = None
        study['status'] = f'Observing all timing conditions · {len(same)}/{required_takes(study)} same-range takes.'
    else:
        # Reviewed takes are already outside capture and preview: no artificial
        # delay after the choice. Idle-only offers retain their two-second settle.
        settle_seconds = 0 if latest_take else 2
        if study['settled'] is None:
            study['settled'] = now
        study['status'] = ('Review resolved — evaluating evidence: ' if latest_take else 'Timing condition met — waiting two seconds: ') + ', '.join(eligibility['reasons'])
        if now - study['settled'] >= settle_seconds and now >= study.get('nextDecisionAt',0):
            control.pending = suggestion(state, study, packet, context, eligibility)
            await send_all(state, state['last_decision'])
            if control.pending is None:
                study['status'] = 'Timing condition met; waiting for sufficient content evidence. See decision audit.'
                await send_all(state, snapshot(state))
                study['nextDecisionAt'] = now + 2  # Retry without requiring another Save/Discard.
                return
            from .decision import feedback_record
            control.feedback = feedback_record(control.pending, 'shown')
            state.setdefault('decision_responses', {})[control.pending['id']] = control.feedback
            while len(state['decision_responses']) > 200:
                del state['decision_responses'][next(iter(state['decision_responses']))]
            control.response = None
            study['used'].update(key for key, _ in takes)
            study['offered'].update(tokens[r] for r in eligibility['reasons'])
            study['lastOfferedAt'], study['lastOfferedTake'] = now, latest
            study['settled'] = None
            study['status'] = 'Idea offered — free to try, adapt or skip.'
            log(study, 'proposal', proposal=control.pending, eligibility=eligibility, takes=[a for _, a in same])
            await send_all(state, control.packet(now))
    if before != (study['count'], study['status'], len(study['events'])):
        await send_all(state, snapshot(state))
