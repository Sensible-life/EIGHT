// View math for the editor timeline: a fixed playhead in the middle, the track scrolls under it.
// Pure functions only (tested in scripts/test-timeline-editor.cjs).
import type { TimelineClip } from './timeline';

/** Filmstrip made by the server: tiles left to right, top to bottom; tile i shows video time i * interval. */
export type Filmstrip = { uri: string; columns: number; count: number; interval: number; tileWidth: number; tileHeight: number };

export const ZOOM_DEFAULT = 48; // px per second
export const ZOOM_MAX = 320; // about 10 px per frame at 30 fps: frame-level trimming

/** From "the whole song fits on screen" to frame level. */
export function zoomBounds(duration: number, width: number): { min: number; max: number } {
  const fit = duration > 0 && width > 0 ? (width * 0.8) / duration : 8;
  return { min: Math.max(0.5, Math.min(fit, 40)), max: ZOOM_MAX };
}
export const clampZoom = (pps: number, bounds: { min: number; max: number }) => Math.max(bounds.min, Math.min(bounds.max, pps));

export const timeAtX = (time: number, pps: number, width: number, x: number) => time + (x - width / 2) / pps;
export const xAtTime = (time: number, pps: number, width: number, t: number) => width / 2 + (t - time) * pps;
/** Seconds visible on screen, plus `margin` screens either side. */
export function visibleSpan(time: number, pps: number, width: number, margin = 0.5): { start: number; end: number } {
  const half = (width / 2) * (1 + 2 * margin) / pps;
  return { start: time - half, end: time + half };
}

const STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
/** Ruler label spacing: the smallest step that leaves at least `minPx` between labels. */
export function rulerStep(pps: number, minPx = 72): number {
  return STEPS.find(step => step * pps >= minPx) ?? STEPS[STEPS.length - 1];
}
export function rulerLabel(t: number, step: number): string {
  const whole = Math.max(0, t), m = Math.floor(whole / 60), s = whole - m * 60;
  const sec = step < 1 ? s.toFixed(step < 0.5 ? 2 : 1).padStart(step < 0.5 ? 5 : 4, '0') : String(Math.round(s)).padStart(2, '0');
  return `${String(m).padStart(2, '0')}:${sec}`;
}
/** "00:11" style clock, and frames at frame-level zoom. */
export function clockLabel(t: number): string {
  const whole = Math.max(0, t), m = Math.floor(whole / 60), s = Math.floor(whole - m * 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Index of the filmstrip tile closest to `videoTime`. */
export function stripTile(strip: Pick<Filmstrip, 'count' | 'interval'>, videoTime: number): number {
  if (!(strip.count > 0) || !(strip.interval > 0)) return 0;
  return Math.max(0, Math.min(strip.count - 1, Math.round(videoTime / strip.interval)));
}

/** Where the dragged clip lands in a row of equal slots. `x` is the drag centre, relative to the first slot's left edge. */
export function reorderTarget(x: number, slot: number, gap: number, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, Math.floor((x + gap / 2) / (slot + gap))));
}

export type TimelineHit = { kind: 'handle-start' | 'handle-end' | 'clip'; clip: TimelineClip } | null;
/** What a touch at timeline time `t` hits. Handles of the selected clip win within `handleSeconds`. */
export function hitTest(clips: TimelineClip[], selectedId: string | null, t: number, handleSeconds: number): TimelineHit {
  const selected = clips.find(c => c.id === selectedId);
  if (selected) {
    const end = selected.start + selected.duration;
    const distanceStart = Math.abs(t - selected.start), distanceEnd = Math.abs(t - end);
    if (Math.min(distanceStart, distanceEnd) <= handleSeconds) return { kind: distanceStart <= distanceEnd ? 'handle-start' : 'handle-end', clip: selected };
  }
  const clip = clips.find(c => t >= c.start && t < c.start + c.duration);
  return clip ? { kind: 'clip', clip } : null;
}
