import type { PracticeEvent } from './practiceEvents';
export type TakeAttempt = { startedAt:number; endedAt:number; start:number; end:number; outcome:'recorded' | 'saved' | 'discarded' | 'error'; reviewedAt?:number };

/**
 * Build a compact history from the persisted, session-scoped event log.
 * Events carry their webcam take id: a take is saved (or removed) while the next one may already be recording,
 * so start/stop and saved/discard are matched by id. Events without an id (older sessions) pair in order.
 * An error after a take stopped (transfer or save failed) does not undo the attempt: the dancer did perform it.
 */
export function takeAttempts(events: PracticeEvent[]): TakeAttempt[] {
  const out: TakeAttempt[] = [];
  const open = new Map<string, PracticeEvent>(), placed = new Map<string, number>();
  for (const event of events) {
    const id = event.take ?? '';
    if (event.type === 'recording' && event.value === 'started') open.set(id, event);
    else if (event.type === 'recording' && event.value === 'music_started') {
      const start=open.get(id);
      if(start && event.at>=start.at) open.set(id,{...start,position:event.position,start:event.start??event.position,end:event.end});
    }
    else if (event.type === 'recording' && (event.value === 'stopped' || event.value === 'error')) {
      const start = open.get(id);
      if (!start) continue;
      open.delete(id);
      const from=start.start ?? start.position, to=start.end ?? event.position;
      if (event.at >= start.at && Number.isFinite(from) && Number.isFinite(to) && to > from) {
        out.push({startedAt:start.at,endedAt:event.at,start:from,end:to,outcome:event.value === 'error' ? 'error' : 'recorded'});
        if (id) placed.set(id, out.length - 1);
      }
    } else if (event.type === 'saved' || event.type === 'discard') {
      const index = event.take ? placed.get(event.take) : out.length - 1;
      if (index !== undefined && index >= 0 && out[index].outcome !== 'error') {
        const item=out[index];
        // Automatic persistence is not the user's Save decision. Keep the first
        // explicit review time stable when commands are retried/replayed.
        const reviewed=event.type==='discard' || event.value==='review_confirmed';
        if(event.at < item.endedAt) continue;
        out[index] = {...item,outcome:event.type === 'saved' ? 'saved' : 'discarded',
          ...(reviewed && item.reviewedAt===undefined ? {reviewedAt:event.at} : {})};
      }
    }
  }
  return out.slice(-100);
}
