import { compareMotionGroup, repetitionRelation } from './motionSimilarity';
import type { MotionWindow, RepeatMatch } from './repetition';

/** Pair whole limb groups within the same musical window; one reflection choice for both sides. */
export function compareRecordedWindows(
  current: MotionWindow[],
  previous: MotionWindow[],
): RepeatMatch[] {
  const group = (windows: MotionWindow[]) => {
    const groups = new Map<string, MotionWindow[]>();
    for (const w of windows) {
      const key = `${w.part.slice(0, 3)}:${w.start}:${w.end}:${w.musicStart}:${w.musicEnd}`;
      groups.set(key, [...(groups.get(key) ?? []), w]);
    }
    return [...groups.values()];
  };
  return group(current).flatMap((windows) => {
    const candidates = group(previous)
      .filter((old) => old[0].part.slice(0, 3) === windows[0].part.slice(0, 3))
      .map((old) => compareMotionGroup(windows, old))
      .filter((x) => x !== null)
      .sort((a, b) => b.pairs.length - a.pairs.length || b.score - a.score);
    return (candidates[0]?.pairs ?? []).map(
      ({ current: w, previous: old, comparison: match }) => {
        const amplitudeRatio = w.amplitude / old.amplitude;
        return {
          part: w.part,
          similarity: match.score,
          mirrored: match.mirrored,
          relation: repetitionRelation(match.score, amplitudeRatio),
          current: {
            start: w.start,
            end: w.end,
            musicStart: w.musicStart,
            musicEnd: w.musicEnd,
          },
          previous: {
            start: old.start,
            end: old.end,
            musicStart: old.musicStart,
            musicEnd: old.musicEnd,
          },
          amplitudeRatio,
          durationRatio: (w.end - w.start) / (old.end - old.start),
          postureDistance: match.posture,
          counts: match.counts,
        };
      },
    );
  });
}
