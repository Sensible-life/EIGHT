import { layerGain } from '../audio/mix';
import type { Motif } from '../state/extras';
import type { MotionWindow } from '../tracking/repetition';

export type RecordedLayerContext = {
  knownFraction: number;
  /** Effective master × volume, after mute/solo, at original capture sample times. */
  gains: Record<string, (number | null)[]>;
};

/** Song time is only unambiguous within a continuous pass. If a repeated song
 * position had different mixes, leave it unknown instead of using today's mix. */
export function recordedLayerContext(motif: Motif, window: MotionWindow): RecordedLayerContext {
  const recording = motif.recordingAnalysis;
  const times = window.sampleMusic ?? [];
  const events = [...(recording?.events ?? [])].sort((a, b) => a.at - b.at);
  const names = [...new Set(events.flatMap(event => Object.keys(event.mix)))];
  const gains: RecordedLayerContext['gains'] = Object.fromEntries(names.map(name => [name, []]));
  let known = 0;
  for (const time of times) {
    const candidates = events.filter((event, index) => {
      const next = events[index + 1];
      const until = Math.min(recording?.endedAt ?? event.at, next?.at ?? Infinity);
      const projectedEnd = event.position + Math.max(0, until - event.at) / 1000 * (motif.videoRate ?? 1);
      const end = next && next.position > event.position + .001 ? Math.min(projectedEnd, next.position) : projectedEnd;
      return event.playing && time >= event.position - .001 && time < end - .00001;
    });
    // The last trajectory sample can lie exactly at the recording end.
    const atEnd = !candidates.length && recording && Math.abs(time - motif.end) < .002 ? events.slice(-1).filter(e => e.playing) : [];
    const matches = candidates.length ? candidates : atEnd;
    const values = matches.map(e => Object.fromEntries(names.map(name => [name, e.master * layerGain(e.mix, name)])));
    const reliable = values.length > 0 && values.every(value => names.every(name => Math.abs(value[name] - values[0][name]) < .001));
    if (reliable) known++;
    for (const name of names) gains[name].push(reliable ? values[0][name] : null);
  }
  return {knownFraction: times.length ? known / times.length : 0, gains};
}
