import type { Analysis } from '../api';
import type { MotionWindow } from '../tracking/repetition';

export type LayerEnvelope = Pick<Analysis['envelope'], 'rate' | 'stems'>;
const round = (v: number) => Math.round(v * 10000) / 10000;
export function envelopeAt(envelope: LayerEnvelope | undefined, stem: string, time: number): number | null {
  const values = envelope?.stems[stem];
  if (!values || !envelope || !(envelope.rate > 0)) return null;
  const index = time * envelope.rate, low = Math.floor(index);
  if (low < 0 || low >= values.length) return null;
  const a = values[low], b = values[Math.min(low + 1, values.length - 1)];
  return Number.isFinite(a) && Number.isFinite(b) ? a + (b - a) * (index - low) : null;
}
function correlation(a: number[], b: number[]) {
  if (a.length < 10 || a.length !== b.length) return 0;
  const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
  const am = mean(a), bm = mean(b);
  const av = a.map(v => v - am), bv = b.map(v => v - bm);
  const aa = av.reduce((sum, v) => sum + v * v, 0), bb = bv.reduce((sum, v) => sum + v * v, 0);
  if (Math.sqrt(aa / a.length) < .015 || Math.sqrt(bb / b.length) < .015) return 0;
  return Math.max(0, Math.min(1, av.reduce((sum, v, i) => sum + v * bv[i], 0) / Math.sqrt(aa * bb)));
}
const change = (values: number[]) => values.slice(1).map((v, i) => Math.abs(v - values[i]));

/** Sustained/decaying sound can align with motion speed or its changes even
 * without sharp attacks. Controls use the same feature/lag search as real data. */
export function dynamicsEvidence(w: MotionWindow, envelope: LayerEnvelope | undefined, stem: string) {
  const times = w.sampleMusic;
  const empty = {score:0, control:0, offset:0, channel:'none' as string};
  if (!times || times.length !== w.points.length || times.length < 12 || w.amplitude < .12 ||
      times.some((t, i) => !Number.isFinite(t) || (i > 0 && t <= times[i - 1]))) return empty;
  const speed = w.points.slice(1).map((p, i) => Math.hypot(...p.map((v, k) => v - w.points[i][k])) / (times[i + 1] - times[i]));
  const max = Math.max(...speed);
  if (!(max > 1e-4)) return empty;
  const motion = speed.map(v => v / max);
  const centers = times.slice(1).map((t, i) => (t + times[i]) / 2);
  const duration = w.musicEnd - w.musicStart, beat = duration / 4;
  if (!(duration > 0)) return empty;
  const lags = [-1, 0, 1].map(n => n * Math.min(.12, beat * .2));
  const compare = (shift: number, lag: number) => {
    const sound = centers.map(t => {
      const shifted = shift ? w.musicStart + ((t - w.musicStart + shift * beat) % duration) : t;
      return envelopeAt(envelope, stem, shifted - lag);
    });
    if (sound.some(v => v === null) || sound.filter(v => v! >= .15).length < sound.length / 2) return {score:0, offset:lag, channel:'none'};
    const energy = sound as number[];
    const contours = correlation(motion, energy);
    const changes = correlation(change(motion), change(energy));
    return {score:Math.max(contours, changes), offset:lag, channel:contours >= changes ? 'speed_energy' : 'change_energy'};
  };
  const best = lags.map(lag => compare(0, lag)).sort((a, b) => b.score - a.score)[0];
  const control = Math.max(...[.5, 1, 1.5, 2, 2.5, 3, 3.5].flatMap(shift => lags.map(lag => compare(shift, lag).score)));
  return {...best, score:round(best.score), control:round(control), offset:round(best.offset)};
}
