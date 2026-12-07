/** Motion samples already use original-song seconds. Placement adds only the edit offset:
 * do NOT apply recording speed again (camera/file times are a separate clock). */
export function songTimelineTime(window, recordedMusicTime) {
  if (![window?.timelineStart, window?.musicStart, window?.musicEnd, recordedMusicTime].every(Number.isFinite)) return null;
  if (recordedMusicTime < window.musicStart - .02 || recordedMusicTime > window.musicEnd + .02) return null;
  return window.timelineStart + recordedMusicTime - window.musicStart;
}
/** Human-readable minutes:seconds, retaining hundredths for frame evidence. */
export function evidenceSeconds(value) {
  if (!Number.isFinite(value)) return 'Unavailable';
  const ticks = Math.round(Math.abs(value) * 100);
  return `${value < 0 ? '−' : ''}${String(Math.floor(ticks / 6000)).padStart(2, '0')}:${String(Math.floor(ticks / 100) % 60).padStart(2, '0')}.${String(ticks % 100).padStart(2, '0')}`;
}
export function songRange(window, recorded = false) {
  const start = window?.[recorded ? 'musicStart' : 'timelineStart'];
  const end = window?.[recorded ? 'musicEnd' : 'timelineEnd'];
  return Number.isFinite(start) && Number.isFinite(end) ? `${evidenceSeconds(start)}–${evidenceSeconds(end)}` : 'Unavailable';
}
export const songPair = (current, reference) => `${songRange(current)} ↔ ${songRange(reference)}`;
