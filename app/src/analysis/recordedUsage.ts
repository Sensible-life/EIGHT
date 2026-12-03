import type { MovementSample } from './practiceEvents';
import type { Motif } from '../state/extras';
import type { TimelineClip } from '../editor/timeline';

export const recordedParts = ['arm_l', 'arm_r', 'leg_l', 'leg_r'] as const;
type Part = typeof recordedParts[number];
export type RecordedUsage = { version: 1; parts: Partial<Record<Part, { sum: number; count: number }>> };

/** Approximate webcam speed samples from explicitly saved takes only. */
export function addRecordedSamples(previous: RecordedUsage | undefined, samples: MovementSample[]): RecordedUsage {
  const parts: RecordedUsage['parts'] = {};
  for (const part of recordedParts) if (previous?.parts[part]) parts[part] = {...previous.parts[part]!};
  for (const sample of samples) {
    if (!sample.recording) continue;
    for (const part of recordedParts) {
      const speed = sample.parts[part];
      if (!Number.isFinite(speed) || speed < 0 || speed > 100) continue;
      const item = parts[part] ?? {sum:0,count:0}; item.sum += speed; item.count++; parts[part] = item;
    }
  }
  return {version:1, parts};
}

/** No estimates for unseen limbs: return unknown until all four have observations. */
export function recordedUsageShares(items: (RecordedUsage | undefined)[]): Record<Part, number> | undefined {
  const totals = Object.fromEntries(recordedParts.map(part=>[part,{sum:0,count:0}])) as Record<Part,{sum:number;count:number}>;
  for (const item of items) for (const part of recordedParts) {
    const value = item?.parts[part];
    if (value) { totals[part].sum += value.sum; totals[part].count += value.count; }
  }
  if (recordedParts.some(part=>!totals[part].count)) return undefined;
  const means = recordedParts.map(part=>totals[part].sum/totals[part].count);
  const total=means.reduce((a,b)=>a+b,0);
  if (!(total>0)) return undefined;
  return Object.fromEntries(recordedParts.map((part,i)=>[part,means[i]/total])) as Record<Part,number>;
}

/** The latest video is authoritative, even when it has no usable analysis. */
export function latestSavedTakeUsage(motifs: Motif[], projectId: string) {
  const latest = motifs.filter(m => m.projectId === projectId && !!m.video).reduce<Motif | null>(
    (best, item) => !best || item.createdAt > best.createdAt ? item : best, null,
  );
  if (!latest?.recordingAnalysis) return null;
  const samples = latest.recordingAnalysis.samples;
  const usage = addRecordedSamples(undefined, samples);
  const values = recordedParts.flatMap(part => {
    const value = usage.parts[part];
    return value && value.count > 0 ? [{part, mean:value.sum / value.count}] : [];
  });
  const total = values.reduce((sum,item) => sum + item.mean, 0);
  if (!(total > 0)) return null;
  return { createdAt: latest.createdAt, sampleCount: samples.length, shares: Object.fromEntries(values.map(({part,mean})=>[part,mean/total])) as Partial<Record<Part,number>> };
}

/** Only motion samples inside currently placed source fragments contribute. */
export function timelineRecordedUsage(motifs: Motif[], clips: TimelineClip[], projectId: string) {
  const parts: MovementSample[] = [];
  for (const motif of motifs) {
    if (motif.projectId !== projectId || !motif.video || !motif.recordingAnalysis) continue;
    const intervals = clips.filter(clip=>clip.motifId === motif.id).map(clip=>({ start:motif.start + clip.sourceStart, end:motif.start + clip.sourceStart + clip.duration }));
    if (!intervals.length) continue;
    for (const range of intervals) for (const sample of motif.recordingAnalysis.samples) if (sample.recording && sample.position>=range.start && sample.position<range.end) parts.push(sample);
  }
  const usage=addRecordedSamples(undefined,parts);
  const values=recordedParts.flatMap(part=>{
    const value=usage.parts[part];
    return value && value.count > 0 ? [{part,mean:value.sum/value.count}] : [];
  });
  const total=values.reduce((sum,item)=>sum+item.mean,0);
  if (!(total>0)) return null;
  return { clipCount:clips.length, sampleCount:parts.length, shares:Object.fromEntries(values.map(({part,mean})=>[part,mean/total])) as Partial<Record<Part,number>> };
}
