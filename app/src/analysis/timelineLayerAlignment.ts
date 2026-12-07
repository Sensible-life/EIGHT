import { recordedLayerContext } from './recordedLayerContext';
import type { Motif, StoredLayerRhythm } from '../state/extras';
import type { TimelineDraft } from '../editor/timeline';
import { ALIGNMENT_VERSION, analyzeRecordedLayers, type LayerWindow, type LayerAlignment } from './layerAlignment';

export type PlacedLayerWindow = LayerWindow & { clipId: string; motifId: string; sourceStart: number; sourceEnd: number; confirmed: boolean };
export type TimelineLayerAnalysis = Omit<LayerAlignment, 'windows'> & {
  projectId: string; revision: string; windows: PlacedLayerWindow[];
  clippedWindows: number;
};
export function timelineLayerJob(motifs: Motif[], timeline: TimelineDraft, rhythm?: StoredLayerRhythm) {
  const source = new Map(motifs.filter(m => m.projectId === timeline.projectId && m.video).map(m => [m.id, m]));
  let clippedWindows = 0;
  const windows = timeline.clips.flatMap(clip => {
    const motif = source.get(clip.motifId);
    if (!motif) return [];
    const start = motif.start + clip.sourceStart, end = start + clip.duration;
    const offset = clip.start - start;
    return (motif.recordingAnalysis?.motionWindows ?? []).flatMap(w => {
      if (w.musicEnd <= start || w.musicStart >= end) return [];
      if (w.musicStart < start - .001 || w.musicEnd > end + .001) { clippedWindows++; return []; }
      return [{ clipId: clip.id, motifId: motif.id, sourceStart:w.musicStart, sourceEnd:w.musicEnd,
        context: Math.abs(offset) < .001 ? recordedLayerContext(motif, w) : {knownFraction:0, gains:{}},
        motion: {...w, musicStart:w.musicStart + offset, musicEnd:w.musicEnd + offset,
          sampleMusic:w.sampleMusic?.map(t => t + offset)} }];
    });
  });
  const encoded = JSON.stringify([ALIGNMENT_VERSION, timeline.projectId, timeline.clips, rhythm?.sourceKey, windows]);
  let hash = 2166136261;
  for (let i = 0; i < encoded.length; i++) hash = Math.imul(hash ^ encoded.charCodeAt(i), 16777619);
  return {projectId:timeline.projectId, revision:`${hash >>> 0}-${encoded.length}`, rhythm, windows, clippedWindows};
}
export async function analyzeTimelineLayers(job: ReturnType<typeof timelineLayerJob>, cancelled: () => boolean = () => false): Promise<TimelineLayerAnalysis | null> {
  const result = await analyzeRecordedLayers(job.windows.map(w => w.motion), {
    layerRhythm:job.rhythm?.features, beats:job.rhythm?.beats ?? [], envelope:job.rhythm?.envelope,
  }, cancelled, job.windows.map(w => w.context));
  if (!result) return null;
  const windows: PlacedLayerWindow[] = result.windows.map(row => {
    const source = job.windows.find(w => w.motion.part === row.part && Math.abs(w.motion.musicStart - row.start) < .0001)!;
    return {...row, clipId:source.clipId, motifId:source.motifId, sourceStart:source.sourceStart, sourceEnd:source.sourceEnd, confirmed:false};
  });
  // Confirmation must survive the current edit: a trimmed-away neighbour cannot support a claim.
  for (const w of windows) w.confirmed = w.status === 'candidate' && w.basis !== 'mix_only' && windows.some(other => other !== w &&
    other.status === 'candidate' && other.basis !== 'mix_only' && other.part === w.part && other.motifId === w.motifId &&
    other.scores[0]?.stem === w.scores[0]?.stem && (
      (Math.abs(other.start - w.end) < .02 && Math.abs(other.sourceStart - w.sourceEnd) < .02) ||
      (Math.abs(w.start - other.end) < .02 && Math.abs(w.sourceStart - other.sourceEnd) < .02)));
  return {...result, projectId:job.projectId, revision:job.revision, windows, clippedWindows:job.clippedWindows};
}

/** Units are body-part seconds; simultaneous left/right responses overlap in wall time. */
export function summarizeLayerAlignment(results: TimelineLayerAnalysis[]) {
  const totals: Record<string, {signalSeconds:number; mixSeconds:number}> = {};
  let observed = 0, matched = 0, ambiguous = 0, signalMatched = 0, mixInferred = 0;
  for (const result of results) for (const w of result.windows) {
    const seconds = w.end - w.start; observed += seconds;
    const inferred = w.basis === 'mix_only' && w.status === 'candidate';
    if ((w.confirmed || inferred) && w.scores[0]) {
      matched += seconds;
      const stem = w.scores[0].stem;
      const entry = totals[stem] ??= {signalSeconds:0,mixSeconds:0};
      if (inferred) { mixInferred += seconds; entry.mixSeconds += seconds; }
      else { signalMatched += seconds; entry.signalSeconds += seconds; }
    } else ambiguous += seconds;
  }
  const layers = Object.entries(totals).map(([stem, value]) => ({stem, ...value,
    seconds:value.signalSeconds+value.mixSeconds, share:(value.signalSeconds+value.mixSeconds) / matched})).sort((a, b) => b.seconds - a.seconds);
  return {layers, observed, matched, ambiguous, signalMatched, mixInferred, coverage:observed > 0 ? matched / observed : 0};
}
