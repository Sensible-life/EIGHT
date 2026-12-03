/** Four consecutive analysed beats, aligned to counts 1 and 5. */
export type FourCount = { start: number; end: number; beats?: number[] };
export type BeatPoint = { t: number; count: number };
export function fourCountWindows(beats: BeatPoint[]): FourCount[] {
  const windows: FourCount[] = [];
  for (let i = 0; i + 4 < beats.length; i++) {
    const beat = beats[i], next = beats[i + 4];
    if ((beat.count !== 1 && beat.count !== 5) || next.count !== (beat.count === 1 ? 5 : 1)) continue;
    if (!Number.isFinite(beat.t) || !Number.isFinite(next.t) || next.t <= beat.t) continue;
    if (!beats.slice(i, i + 5).every((b, j) => Number.isFinite(b.t) && (!j || b.t > beats[i+j-1].t) && b.count === ((beat.count - 1 + j) % 8) + 1)) continue;
    windows.push({ start: beat.t, end: next.t, beats: beats.slice(i, i + 5).map(b => b.t) });
  }
  return windows;
}
/** Current and neighbouring windows; used instead of sending the entire beat grid 4 times per second. */
export function nearbyFourCounts(windows: FourCount[], position: number): FourCount[] {
  let lo = 0, hi = windows.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (windows[mid].start <= position) lo = mid + 1; else hi = mid; }
  return windows.slice(Math.max(0, lo - 2), Math.min(windows.length, lo + 2));
}
