/** A single silent video clip placed on the music timeline. Times are seconds. */
export type TimelineClip = { id: string; motifId: string; start: number; sourceStart: number; duration: number; focusLayers?: string[] };
export type TimelineDraft = { id: string; projectId: string; name: string; updatedAt: number; clips: TimelineClip[] };
export type FinishedTimeline = { id: string; projectId: string; name: string; createdAt: number; clips: TimelineClip[]; video: string };
/** How a source video maps onto the original song (seconds). Recorded takes keep their raw camera time. */
export type VideoTiming = { videoOffset?: number; videoRate?: number };

/** Shortest clip an edit may leave behind. */
export const MIN_CLIP = 0.1;
const EPS = 1e-6;
const round3 = (value: number) => Math.round(value * 1000) / 1000;
const byStart = (a: TimelineClip, b: TimelineClip) => a.start - b.start;

export const clipEnd = (clip: TimelineClip) => clip.start + clip.duration;
export function clipAt(clips: TimelineClip[], time: number): TimelineClip | undefined {
  return clips.find(clip => time >= clip.start && time < clipEnd(clip));
}
/** Source-video seconds shown at timeline time `t` inside `clip`. */
export function videoTimeAt(clip: TimelineClip, timing: VideoTiming | undefined, t: number): number {
  return (timing?.videoOffset ?? 0) + (clip.sourceStart + t - clip.start) / (timing?.videoRate ?? 1);
}

/** Replace only the overlapping portion; keep each surviving fragment's source offset. */
export function replaceTimelineRange(clips: TimelineClip[], incoming: TimelineClip): TimelineClip[] {
  if (!Number.isFinite(incoming.start) || !Number.isFinite(incoming.duration) || incoming.start < 0 || incoming.duration < .001) throw new Error('Invalid recorded range.');
  const start = incoming.start, end = clipEnd(incoming);
  const next: TimelineClip[] = [];
  for (const [index, clip] of clips.entries()) {
    const oldEnd = clipEnd(clip);
    if (oldEnd <= start || clip.start >= end) { next.push(clip); continue; }
    if (clip.start < start) next.push({ ...clip, duration:start - clip.start });
    if (oldEnd > end) next.push({ ...clip, id:`${incoming.id}-split-${index}`, start:end, sourceStart:clip.sourceStart + end - clip.start, duration:oldEnd-end });
  }
  next.push(incoming);
  return next.sort(byStart);
}

type Span = [number, number];
function subtract(spans: Span[], cut: Span): Span[] {
  return spans.flatMap(([a, b]) => {
    if (cut[1] <= a || cut[0] >= b) return [[a, b] as Span];
    const out: Span[] = [];
    if (cut[0] > a) out.push([a, cut[0]]);
    if (cut[1] < b) out.push([cut[1], b]);
    return out;
  });
}

/**
 * Place a saved recording so that the most recently *recorded* take owns each moment.
 * Saves may finish out of order: an older take that finishes later only fills what newer takes left free.
 * `recordedAtOf` returns a clip's recording time; clips without one (imported, manual) count as older.
 */
export function placeRecordedTake(clips: TimelineClip[], incoming: TimelineClip, recordedAt: number, recordedAtOf: (motifId: string) => number | undefined): TimelineClip[] {
  let free: Span[] = [[incoming.start, clipEnd(incoming)]];
  for (const clip of clips) if ((recordedAtOf(clip.motifId) ?? -Infinity) > recordedAt) free = subtract(free, [clip.start, clipEnd(clip)]);
  let next = clips;
  free.filter(([a, b]) => b - a >= .001).forEach(([a, b], i) => {
    next = replaceTimelineRange(next, { ...incoming, id: i ? `${incoming.id}-${i}` : incoming.id, start: a, sourceStart: incoming.sourceStart + a - incoming.start, duration: b - a });
  });
  return next;
}

/**
 * Put earlier fragments back wherever the timeline is free again, e.g. after a take that replaced them was removed.
 * Only free time is filled: nothing that is on the timeline now is moved or replaced.
 */
/**
 * Put a clip at `at`, or at the first free time after it, shortened to fit the free space there
 * (the editor's "add at the playhead": nothing already on the timeline moves). Null if no space is left.
 */
export function insertClip(clips: TimelineClip[], clip: TimelineClip, at: number, trackDuration: number): TimelineClip | null {
  let free: Span[] = [[0, trackDuration]];
  for (const other of clips) if (other.id !== clip.id) free = subtract(free, [other.start, clipEnd(other)]);
  for (const [a, b] of free) {
    const start = Math.max(a, at);
    if (b - start < MIN_CLIP - EPS) continue;
    return { ...clip, start: round3(start), duration: round3(Math.min(clip.duration, b - start)) };
  }
  return null;
}
/** The parts of the clips inside [start, end) (what a take recorded there would replace). */
export function clipsWithin(clips: TimelineClip[], start: number, end: number): TimelineClip[] {
  const out: TimelineClip[] = [];
  for (const clip of clips) {
    const a = Math.max(start, clip.start), b = Math.min(end, clipEnd(clip));
    if (b - a < EPS) continue;
    out.push({ ...clip, start: round3(a), sourceStart: round3(clip.sourceStart + a - clip.start), duration: round3(b - a) });
  }
  return out.sort(byStart);
}
export function fillFreeSpace(clips: TimelineClip[], candidates: TimelineClip[], keep: (clip: TimelineClip) => boolean = () => true): TimelineClip[] {
  const next = [...clips], ids = new Set(clips.map(c => c.id));
  for (const candidate of [...candidates].sort(byStart)) {
    if (!keep(candidate)) continue;
    let free: Span[] = [[candidate.start, clipEnd(candidate)]];
    for (const clip of next) free = subtract(free, [clip.start, clipEnd(clip)]);
    for (const [a, b] of free) {
      if (b - a < MIN_CLIP) continue;
      let id = candidate.id, n = 0;
      while (ids.has(id)) id = `${candidate.id}-r${++n}`;
      ids.add(id);
      next.push({ ...candidate, id, start: round3(a), sourceStart: round3(candidate.sourceStart + a - candidate.start), duration: round3(b - a) });
    }
  }
  return next.sort(byStart);
}

/** Keep clips within the track and prevent overlapping another clip on the same video track. */
export function placeClip(clips: TimelineClip[], clip: TimelineClip, proposed: number, trackDuration: number): TimelineClip | null {
  if (!(trackDuration > 0) || !(clip.duration > 0) || clip.duration > trackDuration) return null;
  const limit = trackDuration - clip.duration;
  const position = Math.max(0, Math.min(limit, proposed));
  const others = clips.filter(c => c.id !== clip.id).sort(byStart);
  const candidates = [position, 0, limit, ...others.flatMap(c => [clipEnd(c), c.start - clip.duration])]
    .filter(t => t >= 0 && t <= limit && others.every(c => t + clip.duration <= c.start + 1e-6 || t >= clipEnd(c) - 1e-6));
  if (!candidates.length) return null;
  const start = candidates.reduce((best, value) => Math.abs(value - position) < Math.abs(best - position) ? value : best);
  return { ...clip, start: Math.round(start * 100) / 100 };
}
/** Clamp a clip's duration to its source and the next clip or end of the music. */
export function resizeClip(clips: TimelineClip[], clip: TimelineClip, duration: number, sourceDuration: number, trackDuration: number): TimelineClip | null {
  const next = clips.filter(c => c.id !== clip.id && c.start >= clip.start).reduce((end, c) => Math.min(end, c.start), trackDuration);
  const max = Math.min(sourceDuration - clip.sourceStart, next - clip.start, trackDuration - clip.start);
  if (max < 0.1) return null;
  return { ...clip, duration: Math.round(Math.max(0.1, Math.min(max, duration)) * 100) / 100 };
}

/**
 * Drag the left handle. The right edge stays, and so does the clip's alignment to its source
 * (`start - sourceStart`), so the dance keeps its music position. Stops at the previous clip and the source start.
 */
export function trimClipStart(clips: TimelineClip[], clip: TimelineClip, proposedStart: number): TimelineClip | null {
  const end = clipEnd(clip), anchor = clip.start - clip.sourceStart;
  const previous = clips.filter(c => c.id !== clip.id && c.start < clip.start).reduce((max, c) => Math.max(max, clipEnd(c)), 0);
  const min = Math.max(previous, anchor, 0), max = end - MIN_CLIP;
  if (max < min - EPS) return null;
  const start = round3(Math.max(min, Math.min(max, proposedStart)));
  return { ...clip, start, sourceStart: round3(Math.max(0, start - anchor)), duration: round3(end - start) };
}

/** Drag the right handle: stops at the next clip, the end of the source video and the end of the music. */
export function trimClipEnd(clips: TimelineClip[], clip: TimelineClip, proposedEnd: number, sourceDuration: number, trackDuration: number): TimelineClip | null {
  const next = clips.filter(c => c.id !== clip.id && c.start > clip.start).reduce((min, c) => Math.min(min, c.start), trackDuration);
  const max = Math.min(next, clip.start + sourceDuration - clip.sourceStart, trackDuration), min = clip.start + MIN_CLIP;
  if (max < min - EPS) return null;
  const end = Math.max(min, Math.min(max, proposedEnd));
  return { ...clip, duration: round3(end - clip.start) };
}

/** Cut a clip in two at `time`; both halves keep their place on the music. */
export function splitClip(clips: TimelineClip[], id: string, time: number, newId: string): TimelineClip[] | null {
  const clip = clips.find(c => c.id === id);
  if (!clip || time - clip.start < MIN_CLIP - EPS || clipEnd(clip) - time < MIN_CLIP - EPS) return null;
  const at = round3(time);
  const left = { ...clip, duration: round3(at - clip.start) };
  const right = { ...clip, id: newId, start: at, sourceStart: round3(clip.sourceStart + at - clip.start), duration: round3(clipEnd(clip) - at) };
  return clips.flatMap(c => c.id === id ? [left, right] : [c]).sort(byStart);
}

/**
 * Move the clip at `from` (start order) to `to`. Clips are laid out again from the first clip's start and
 * every gap between neighbours stays where it was, so the overall span of the track does not change.
 */
export function reorderClips(clips: TimelineClip[], from: number, to: number): TimelineClip[] {
  const sorted = [...clips].sort(byStart);
  if (from === to || from < 0 || to < 0 || from >= sorted.length || to >= sorted.length) return sorted;
  const gaps = sorted.slice(1).map((clip, i) => Math.max(0, clip.start - clipEnd(sorted[i])));
  const order = [...sorted];
  const [moved] = order.splice(from, 1);
  order.splice(to, 0, moved);
  let cursor = sorted[0].start;
  return order.map((clip, i) => {
    const placed = { ...clip, start: round3(cursor) };
    cursor += clip.duration + (gaps[i] ?? 0);
    return placed;
  });
}
