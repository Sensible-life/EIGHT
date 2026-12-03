// Repeated movement across the project's choreography timeline.
//
// The reference is not every take ever recorded but the four-count windows of the videos that are still on the
// timeline: a window counts only if its whole four counts lie inside a clip's remaining source range, so trims,
// replacements and deletions drop it. The newest recorded take on the timeline is compared with the *other*
// videos' windows that are far from it on the timeline and come from different music. Arms and legs are judged
// separately; a limb that was not seen has no window and is never scored as zero.
//
// Similarity is the same beat-aligned kinematic score the live tracker uses (tracking/repetition.ts), not a probability.
import type { CountComparison } from '../tracking/motionSimilarity';
import type { Motif } from '../state/extras';
import type { TimelineClip } from '../editor/timeline';
import { motionWindowSimilarity, MOTION_SIMILARITY_METHOD, REPETITION_THRESHOLD, type MotionWindow } from '../tracking/repetition';

/** Test values agreed for the prototype; adjust after real-camera trials. */
export const TIMELINE_REPETITION = {
  threshold: REPETITION_THRESHOLD,
  /** Occurrences of the movement on the timeline, the newest take's own four counts included. */
  requiredOccurrences: 3,
  /** Minimum distance on the timeline between the two four counts, in beats (8 = one eight-count). */
  minDistanceCounts: 8,
  maxGroups: 6,
  maxMatches: 3,
} as const;

export type Group = 'arms' | 'legs';
export type PlacedWindow = MotionWindow & { key: string; motifId: string; clipId: string; recordedAt: number; timelineStart: number; timelineEnd: number };
export type RepetitionMatch = {
  motifId: string; part: MotionWindow['part']; currentPart: MotionWindow['part']; mirrored: boolean; similarity: number; counts: CountComparison[];
  timelineStart: number; timelineEnd: number; musicStart: number; musicEnd: number;
};
export type RepetitionGroup = {
  group: Group; timelineStart: number; timelineEnd: number; musicStart: number; musicEnd: number;
  observedParts: MotionWindow['part'][]; occurrences: number; videos: number; matches: RepetitionMatch[];
};
export type TimelineRepetition = {
  version: 1; status: 'ready' | 'unavailable'; reason?: string; revision: string;
  threshold: number; requiredOccurrences: number; minDistanceCounts: number;
  reference: { videos: number; windows: number };
  current: { motifId: string; recordedAt: number; windows: number } | null;
  groups: RepetitionGroup[];
  candidate: boolean;
};

const TOLERANCE = 0.02;
const round = (x: number) => Math.round(x * 1000) / 1000;
const groupOf = (part: MotionWindow['part']): Group => (part.startsWith('arm') ? 'arms' : 'legs');

/** Four-count windows of the videos still on the timeline, with where each one plays now. */
export function timelineMotionWindows(motifs: Motif[], clips: TimelineClip[]): PlacedWindow[] {
  const byId = new Map(motifs.map(m => [m.id, m]));
  const out: PlacedWindow[] = [];
  for (const clip of clips) {
    const motif = byId.get(clip.motifId), windows = motif?.recordingAnalysis?.motionWindows;
    if (!motif || !windows?.length) continue;
    const from = motif.start + clip.sourceStart, to = from + clip.duration, shift = clip.start - from;
    windows.forEach((w, index) => {
      if (w.musicStart < from - TOLERANCE || w.musicEnd > to + TOLERANCE) return;
      out.push({ ...w, key: `${clip.id}:${index}`, motifId: motif.id, clipId: clip.id, recordedAt: motif.recordedAt ?? motif.createdAt,
        timelineStart: w.musicStart + shift, timelineEnd: w.musicEnd + shift });
    });
  }
  return out;
}

/** A short, stable id of what the comparison was computed from (shown as the reference version). */
export function timelineRevision(motifs: Motif[], clips: TimelineClip[]): string {
  const used = new Set(clips.map(c => c.motifId));
  const text = JSON.stringify([MOTION_SIMILARITY_METHOD,
    clips.map(c => [c.motifId, c.start, c.sourceStart, c.duration]),
    motifs.filter(m => used.has(m.id)).map(m => [m.id, m.recordedAt ?? m.createdAt, m.recordingAnalysis?.motionWindows?.length ?? 0]),
  ]);
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Far apart on the timeline and from different music: not the same passage retaken. */
export function isDistant(a: PlacedWindow, b: PlacedWindow, minDistanceCounts: number): boolean {
  const musicOverlap = Math.min(a.musicEnd, b.musicEnd) - Math.max(a.musicStart, b.musicStart);
  if (musicOverlap > TOLERANCE) return false;
  const beat = (a.musicEnd - a.musicStart) / 4;
  return Math.abs(a.timelineStart - b.timelineStart) >= minDistanceCounts * beat - TOLERANCE;
}

type Options = { threshold?: number; requiredOccurrences?: number; minDistanceCounts?: number };
type Pending = { current: PlacedWindow; matches: (RepetitionMatch & { key: string })[] };

/** Unavailable result with the reason the Inspector shows. */
function unavailable(reason: string, revision: string, o: Required<Options>, reference: PlacedWindow[], current: TimelineRepetition['current']): TimelineRepetition {
  return { version: 1, status: 'unavailable', reason, revision, threshold: o.threshold, requiredOccurrences: o.requiredOccurrences, minDistanceCounts: o.minDistanceCounts,
    reference: { videos: new Set(reference.map(w => w.motifId)).size, windows: reference.length }, current, groups: [], candidate: false };
}

/**
 * Pair comparisons as a generator so the app can spread them over several frames (`runTimelineRepetition`);
 * the final value is the summary.
 */
export function* compareTimelineRepetition(placed: PlacedWindow[], revision: string, options: Options = {}): Generator<number, TimelineRepetition, void> {
  const o = { threshold: TIMELINE_REPETITION.threshold, requiredOccurrences: TIMELINE_REPETITION.requiredOccurrences, minDistanceCounts: TIMELINE_REPETITION.minDistanceCounts, ...options };
  const latestId = placed.reduce<PlacedWindow | null>((best, w) => (!best || w.recordedAt > best.recordedAt ? w : best), null)?.motifId;
  const current = placed.filter(w => w.motifId === latestId), reference = placed.filter(w => w.motifId !== latestId);
  const head = latestId ? { motifId: latestId, recordedAt: current[0].recordedAt, windows: current.length } : null;
  if (!current.length) return unavailable('No video on the timeline has saved four-count movement data yet.', revision, o, reference, head);
  if (!reference.length) return unavailable('No other video on the timeline has four-count movement data to compare with.', revision, o, reference, head);

  const pending: Pending[] = [];
  let pairs = 0;
  for (const window of current) {
    const entry: Pending = { current: window, matches: [] };
    for (const other of reference) {
      if (groupOf(other.part) !== groupOf(window.part) || !isDistant(window, other, o.minDistanceCounts)) continue;
      const scored = motionWindowSimilarity(window, other);
      if (++pairs % 16 === 0) yield pairs;
      if (!scored || scored.score < o.threshold) continue;
      entry.matches.push({ key: `${other.clipId}:${other.musicStart}`, motifId: other.motifId, part: other.part, currentPart: window.part, mirrored: scored.mirrored,
        similarity: round(scored.score), counts: scored.counts, timelineStart: round(other.timelineStart), timelineEnd: round(other.timelineEnd), musicStart: other.musicStart, musicEnd: other.musicEnd });
    }
    pending.push(entry);
    yield pairs;
  }

  // One group per limb group and current four count: left and right of the same passage count once.
  const groups = new Map<string, { group: Group; first: PlacedWindow; parts: Set<MotionWindow['part']>; matches: Map<string, RepetitionMatch> }>();
  for (const { current: w, matches } of pending) {
    const id = `${groupOf(w.part)}:${w.musicStart}:${w.clipId}`;
    const item = groups.get(id) ?? { group: groupOf(w.part), first: w, parts: new Set(), matches: new Map() };
    item.parts.add(w.part);
    for (const { key, ...match } of matches) {
      const existing = item.matches.get(key);
      if (!existing || match.similarity > existing.similarity) item.matches.set(key, match);
    }
    groups.set(id, item);
  }
  const out: RepetitionGroup[] = [...groups.values()].map(({ group, first, parts, matches }) => {
    const sorted = [...matches.values()].sort((a, b) => b.similarity - a.similarity);
    return { group, timelineStart: round(first.timelineStart), timelineEnd: round(first.timelineEnd), musicStart: first.musicStart, musicEnd: first.musicEnd,
      observedParts: [...parts].sort(), occurrences: 1 + matches.size, videos: new Set(sorted.map(m => m.motifId)).size, matches: sorted.slice(0, TIMELINE_REPETITION.maxMatches) };
  }).sort((a, b) => b.occurrences - a.occurrences || (b.matches[0]?.similarity ?? 0) - (a.matches[0]?.similarity ?? 0) || a.timelineStart - b.timelineStart);
  return { version: 1, status: 'ready', revision, threshold: o.threshold, requiredOccurrences: o.requiredOccurrences, minDistanceCounts: o.minDistanceCounts,
    reference: { videos: new Set(reference.map(w => w.motifId)).size, windows: reference.length }, current: head,
    groups: out.filter(g => g.matches.length).slice(0, TIMELINE_REPETITION.maxGroups), candidate: out.some(g => g.occurrences >= o.requiredOccurrences) };
}

/** Run to completion (tests, small timelines). */
export function timelineRepetition(motifs: Motif[], clips: TimelineClip[], options: Options = {}): TimelineRepetition {
  const run = compareTimelineRepetition(timelineMotionWindows(motifs, clips), timelineRevision(motifs, clips), options);
  for (;;) { const step = run.next(); if (step.done) return step.value; }
}

/**
 * Run a comparison a slice at a time, yielding to the JS thread between slices so recording, music and the UI
 * keep going. Returns null if `stale()` turns true (the timeline changed meanwhile): the caller drops the result.
 */
export async function runTimelineRepetition(run: Generator<number, TimelineRepetition, void>, stale: () => boolean,
  { sliceMs = 8, wait = () => new Promise<void>(resolve => setTimeout(resolve, 0)) }: { sliceMs?: number; wait?: () => Promise<void> } = {}): Promise<TimelineRepetition | null> {
  let sliceStart = Date.now();
  for (;;) {
    const step = run.next();
    if (step.done) return stale() ? null : step.value;
    if (Date.now() - sliceStart >= sliceMs) {
      await wait();
      if (stale()) return null;
      sliceStart = Date.now();
    }
  }
}
