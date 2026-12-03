// Pure presentation calculations. Nothing here changes playback or tracking.
export function musicPosition(phone, ageMs) {
  if (!phone || !Number.isFinite(phone.position)) return null;
  if (!phone.playing) return phone.position;
  if (ageMs > 1000 || !Number.isFinite(phone.rate)) return null;
  const position = phone.position + Math.max(0, ageMs) / 1000 * phone.rate;
  return phone.loop && position >= phone.loop.end ? null : position;
}
export function beatAt(beats, position) {
  if (!Array.isArray(beats) || !Number.isFinite(position)) return null;
  let lo = 0, hi = beats.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (beats[mid].t <= position) lo = mid + 1; else hi = mid; }
  const beat = beats[lo - 1];
  if (!beat || (lo === beats.length && position > beat.t + 2)) return null;
  return { ...beat, untilNext: beats[lo] ? beats[lo].t - position : null };
}
export function layerRows(playback, envelope, position, baseline = {}) {
  if (!playback) return [];
  const solo = Object.values(playback.mix).some(v => v.solo);
  return Object.entries(playback.mix).map(([name, layer]) => {
    const gain = layer.muted || (solo && !layer.solo) ? 0 : layer.volume * playback.master;
    const index = envelope?.rate > 0 && Number.isFinite(position) ? Math.floor(position * envelope.rate) : -1;
    const sample = envelope?.stems?.[name]?.[index];
    const sourceDb = Number.isFinite(sample) ? sample * 60 - 60 : null;
    const effectiveDb = sourceDb === null ? null : gain > 0 ? sourceDb + 20 * Math.log10(gain) : -Infinity;
    const detected = effectiveDb === null ? null : effectiveDb >= -39;
    const enabled = playback.layerSeconds?.[name] ?? 0, active = playback.layerSound?.activeSeconds?.[name];
    return { name, ...layer, suppressed: solo && !layer.solo, gain, sourceDb, effectiveDb, detected, enabled,
      active: Number.isFinite(active) ? active : null,
      delta: Number.isFinite(active) && Number.isFinite(baseline[name]) ? active - baseline[name] : null };
  });
}
export function repetitionRows(repetition) {
  return ['arm_l', 'arm_r', 'leg_l', 'leg_r'].map(part => {
    const match = repetition?.matches?.find(m => m.part === part);
    return { part, match: match ?? null, passes: match ? match.similarity >= repetition.threshold : null };
  });
}
