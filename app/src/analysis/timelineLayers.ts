import type { Motif } from '../state/extras';
import type { TimelineClip } from '../editor/timeline';
import { layerGain } from '../audio/mix';

/** Enabled source-song time in surviving video fragments, at 1×. This is not
 * detected sound, listening attention, or evidence of following an instrument.
 * Never distribute whole-take totals across trims: use timestamped mix changes. */
export function timelineLayerUsage(motifs: Motif[], clips: TimelineClip[], projectId: string) {
  const totals: Record<string, number> = {};
  const sources = new Map(motifs.filter(m => m.projectId === projectId && m.video).map(m => [m.id, m]));
  for (const clip of clips) {
    const motif = sources.get(clip.motifId);
    const recording = motif?.recordingAnalysis;
    if (!motif || !recording || !(clip.duration > 0)) continue;
    const start = Math.max(motif.start, motif.start + clip.sourceStart);
    const end = Math.min(motif.end, motif.start + clip.sourceStart + clip.duration);
    const events = [...(recording.events ?? [])].sort((a, b) => a.at - b.at);
    for (let i = 0; i < events.length; i++) {
      const event = events[i];
      if (!event.playing || !(event.master > 0)) continue;
      const next = events[i + 1];
      const until = next?.position ?? Math.min(motif.end,
        event.position + Math.max(0, recording.endedAt - event.at) / 1000 * (motif.videoRate ?? 1));
      const duration = Math.min(end, until) - Math.max(start, event.position);
      if (!Number.isFinite(duration) || duration <= 0) continue;
      for (const stem of Object.keys(event.mix)) if (layerGain(event.mix, stem) > 0)
        totals[stem] = (totals[stem] ?? 0) + duration;
    }
  }
  const total = Object.values(totals).reduce((sum, value) => sum + value, 0);
  return Object.entries(totals).map(([stem, seconds]) => ({stem, seconds, share: seconds / total}))
    .sort((a, b) => b.seconds - a.seconds);
}
