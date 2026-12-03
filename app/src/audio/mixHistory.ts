import { layerGain, type Mix } from './mix';

export type MixEvent = { at: number; position: number; playing: boolean; master: number; mix: Mix };
export type LayerSoundStats = { activeSeconds: Record<string, number>; observedSeconds: Record<string, number> };
export function cloneLayerSound(stats: LayerSoundStats): LayerSoundStats {
  return { activeSeconds: { ...stats.activeSeconds }, observedSeconds: { ...stats.observedSeconds } };
}
const SILENCE_FLOOR = .35; // server envelope: -39 dBFS on its -60..0 dB scale
export function mixEvent(at: number, position: number, playing: boolean, master: number, mix: Mix): MixEvent {
  return { at, position, playing, master, mix: Object.fromEntries(Object.entries(mix).map(([key, value]) => [key, { ...value }])) };
}
/** Samples server RMS envelope while the layer can be heard. No inference of attention or dancing. */
export function accumulateSound(stats: LayerSoundStats, seconds: number, position: number, mix: Mix, master: number,
  envelope: { rate: number; stems: Record<string, number[]> } | undefined): void {
  if (!envelope || !Number.isFinite(envelope.rate) || envelope.rate <= 0 || !(seconds > 0)) return;
  const index = Math.floor(position * envelope.rate);
  for (const name of Object.keys(mix)) {
    const sample = envelope.stems[name]?.[index];
    if (!Number.isFinite(sample)) continue; // absent analysis is unknown, not silence
    stats.observedSeconds[name] = (stats.observedSeconds[name] ?? 0) + seconds;
    stats.activeSeconds[name] ??= 0;
    const gain = master * layerGain(mix, name);
    // The normalized envelope is dB-based: account for actual master and layer gain.
    const effective = gain > 0 ? sample + 20 * Math.log10(gain) / 60 : -Infinity;
    if (effective >= SILENCE_FLOOR) stats.activeSeconds[name] += seconds;
  }
}
