import { dynamicsEvidence, envelopeAt, type LayerEnvelope } from './layerDynamics';
import type { RecordedLayerContext } from './recordedLayerContext';
import type { Analysis } from '../api';
import type { MotionWindow } from '../tracking/repetition';

export const ALIGNMENT_VERSION = 2;
export type AccentPoint = { t: number; strength: number };
export type LayerScore = { rhythmScore?: number; dynamicsScore?: number; dynamicsControl?: number; dynamicsChannel?: string; enabledFraction?: number; audibleFraction?: number; gain?: number; priority?: number; eligible?: boolean; basis?: 'rhythm' | 'dynamics' | 'none'; stem: string; score: number; shiftedScore: number; advantage: number; offset: number; pairs: { motion: number; audio: number }[] };
export type LayerWindow = {
  part: MotionWindow['part']; start: number; end: number;
  status: 'candidate' | 'ambiguous' | 'insufficient'; reason: string;
  basis?: 'rhythm' | 'dynamics' | 'mix_only' | 'none'; mixKnownFraction?: number;
  margin: number; accents: AccentPoint[]; scores: LayerScore[];
};
export type LayerAlignment = {
  version: 1; method: 'mix_prior_rhythm_dynamics'; sourceKey: string;
  status: 'ready' | 'unavailable'; reason: string; windows: LayerWindow[];
};
// Experimental decision thresholds, not probabilities. Keep evidence for manual calibration.
export const ALIGNMENT_RULES = { minScore: .55, minMargin: .12, minAdvantage: .12, minAccents: 2, minAdjacentWindows: 2 };
export const ATTRIBUTION_RULES = {
  minMixCoverage: .85, minEnabledFraction: .5, soloEnabledFraction: .85,
  maxMixPriority: .08, minDynamicsScore: .65, minDynamicsAdvantage: .15, minMargin: .08,
};
const round = (v: number) => Math.round(v * 10000) / 10000;
const norm = (v: number[]) => Math.hypot(...v);
const delta = (a: number[], b: number[], dt: number) => a.map((x, i) => (x - b[i]) / dt);

/** Reach endpoints, direction changes and changes in speed, rather than raw speed alone.
 * Uses original-song timestamps: slow capture must not shift the musical phase. */
export function movementAccents(window: MotionWindow): AccentPoint[] {
  const { points, sampleMusic: times } = window;
  if (!times || times.length !== points.length || points.length < 12 || window.amplitude < .12 ||
      times.some((t, i) => !Number.isFinite(t) || (i > 0 && t <= times[i - 1])) ||
      points.some(p => p.length !== 4 || p.some(v => !Number.isFinite(v)))) return [];
  const velocities = points.slice(1).map((p, i) => delta(p, points[i], times[i + 1] - times[i]));
  const maximum = Math.max(...velocities.map(norm));
  if (maximum < 1e-4) return [];
  const strengths = velocities.slice(1).map((b, i) => {
    const a = velocities[i], energy = norm(a) + norm(b);
    return norm(delta(b, a, 1)) / (energy + 1e-6) * Math.sqrt(energy / (2 * maximum));
  });
  const candidates = strengths.flatMap((strength, i) => strength >= .2 &&
    strength >= (strengths[i - 1] ?? 0) && strength > (strengths[i + 1] ?? 0)
    ? [{ t: times[i + 1], strength: round(strength) }] : []);
  const spacing = (window.musicEnd - window.musicStart) / 16;
  const picked: AccentPoint[] = [];
  for (const p of candidates.sort((a, b) => b.strength - a.strength)) {
    if (picked.every(other => Math.abs(other.t - p.t) >= spacing)) picked.push(p);
    if (picked.length >= 8) break;
  }
  return picked.sort((a, b) => a.t - b.t);
}

/** One-to-one temporal matches. Dense instruments cannot claim every motion peak for free. */
function matchEvents(motion: AccentPoint[], audio: AccentPoint[], tolerance: number, lag = 0) {
  const edges = motion.flatMap((m, mi) => audio.flatMap((a, ai) => {
    const distance = Math.abs(m.t - a.t - lag);
    return distance < tolerance ? [{ mi, ai, quality: 1 - distance / tolerance }] : [];
  })).sort((a, b) => b.quality - a.quality);
  const usedMotion = new Set<number>(), usedAudio = new Set<number>();
  const pairs: {motion: number; audio: number}[] = [];
  let matched = 0;
  for (const edge of edges) {
    if (usedMotion.has(edge.mi) || usedAudio.has(edge.ai)) continue;
    usedMotion.add(edge.mi); usedAudio.add(edge.ai);
    matched += edge.quality;
    pairs.push({ motion: round(motion[edge.mi].t), audio: round(audio[edge.ai].t) });
  }
  return { score: motion.length + audio.length ? 2 * matched / (motion.length + audio.length) : 0, pairs };
}

export function scoreLayerWindow(part: MotionWindow['part'], start: number, end: number,
  accents: AccentPoint[], stems: Record<string, AccentPoint[]>): LayerWindow {
  const beat = (end - start) / 4;
  const tolerance = Math.min(.14, beat * .22);
  const scores = Object.entries(stems).map(([stem, events]) => {
    const audio = events.filter(e => e.t >= start && e.t < end && e.strength >= .12);
    // Only a small lag is allowed; optimizing over an entire beat would hide wrong rhythm.
    const lags = [-1, 0, 1].map(x => x * Math.min(.04, beat * .08));
    const best = lags.map(offset => ({...matchEvents(accents, audio, tolerance, offset), offset}))
      .sort((a, b) => (b.score - Math.abs(b.offset)) - (a.score - Math.abs(a.offset)))[0];
    const shiftedScore = Math.max(0, ...[.5, 1, 1.5, 2, 2.5, 3, 3.5].map(shift => {
      const moved = accents.map(p => ({...p, t: start + (p.t - start + shift * beat) % (end - start)}));
      return Math.max(...lags.map(lag => matchEvents(moved, audio, tolerance, lag).score));
    }));
    return { stem, score: round(best.score), shiftedScore: round(shiftedScore),
      advantage: round(best.score - shiftedScore), offset: round(best.offset), pairs: best.pairs };
  }).sort((a, b) => b.score - a.score || a.stem.localeCompare(b.stem));
  const top = scores[0], margin = round((top?.score ?? 0) - (scores[1]?.score ?? 0));
  let reason = '', status: LayerWindow['status'] = 'candidate';
  if (accents.length < ALIGNMENT_RULES.minAccents) { status = 'insufficient'; reason = 'Too few visible movement accents'; }
  else if (scores.length < 2) { status = 'insufficient'; reason = 'At least two analyzed layers are needed for comparison'; }
  else if (top.score < ALIGNMENT_RULES.minScore || top.pairs.length < 2) { status = 'insufficient'; reason = 'Movement accents do not align strongly with any layer'; }
  else if (margin < ALIGNMENT_RULES.minMargin) { status = 'ambiguous'; reason = 'Several layers share the same accents'; }
  else if (top.advantage < ALIGNMENT_RULES.minAdvantage) { status = 'ambiguous'; reason = 'Time-shifted rhythms match similarly; common pulse cannot identify the instrument'; }
  else reason = 'Distinct layer alignment; needs an adjacent four-count confirmation';
  return {part, start, end, accents, scores: scores.slice(0, 3), margin, status, reason};
}


/** Capture mix chooses plausible candidates first; acoustic evidence distinguishes
 * them. A sole audible layer is an explicitly labeled estimate, never a motion proof. */
export function scoreMovementWindow(w: MotionWindow, stems: Record<string, AccentPoint[]>, envelope?: LayerEnvelope, context?: RecordedLayerContext): LayerWindow {
  const accents = movementAccents(w);
  const names = [...new Set([...Object.keys(stems), ...Object.keys(envelope?.stems ?? {}), ...Object.keys(context?.gains ?? {})])];
  // scoreLayerWindow returns three display rows; calculate each channel independently
  // so a quiet piano cannot be lost before the recording mix is considered.
  const known = (context?.knownFraction ?? 0) >= ATTRIBUTION_RULES.minMixCoverage;
  const soundObserved = new Set<string>();
  const rows = names.map(stem => {
    const rhythmRow = scoreLayerWindow(w.part, w.musicStart, w.musicEnd, accents, {[stem]:stems[stem] ?? []}).scores[0];
    const dynamics = dynamicsEvidence(w, envelope, stem);
    const gains = context?.gains[stem] ?? [];
    const valid = gains.filter((g): g is number => g !== null);
    const enabledFraction = gains.length ? valid.filter(g => g > .001).length / gains.length : 0;
    const gain = valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : 0;
    const sound = (w.sampleMusic ?? []).map((t, i) => {
      const level = envelopeAt(envelope, stem, t), g = gains[i];
      return level === null ? null : level + (known ? (g != null && g > 0 ? 20 * Math.log10(g) / 60 : -Infinity) : 0);
    });
    const audibleFraction = sound.length ? sound.filter(v => v !== null && v >= .15).length / sound.length : 0;
    const hasCurve = sound.some(value => value !== null);
    const hasSound = hasCurve ? audibleFraction > .05 : (stems[stem] ?? []).some(e => e.t >= w.musicStart && e.t < w.musicEnd);
    if (hasSound) soundObserved.add(stem);
    const eligible = !known || (enabledFraction >= ATTRIBUTION_RULES.minEnabledFraction && (!hasCurve || hasSound));
    const rhythmValid = accents.length >= 2 && rhythmRow.pairs.length >= 2 && rhythmRow.score >= .55 && rhythmRow.advantage >= .12;
    const dynamicsValid = dynamics.score >= ATTRIBUTION_RULES.minDynamicsScore && dynamics.score - dynamics.control >= ATTRIBUTION_RULES.minDynamicsAdvantage;
    const useDynamics = dynamicsValid && (!rhythmValid || dynamics.score > rhythmRow.score);
    const evidenceScore = useDynamics ? dynamics.score : rhythmValid ? rhythmRow.score : 0;
    const control = useDynamics ? dynamics.control : rhythmRow.shiftedScore;
    return {...rhythmRow, score:evidenceScore, shiftedScore:control, advantage:round(evidenceScore-control),
      offset:useDynamics ? dynamics.offset : rhythmRow.offset,
      rhythmScore:rhythmRow.score, dynamicsScore:dynamics.score, dynamicsControl:dynamics.control, dynamicsChannel:dynamics.channel,
      enabledFraction:round(enabledFraction), audibleFraction:round(audibleFraction), gain:round(gain), priority:0,
      eligible, basis:(useDynamics ? 'dynamics' : rhythmValid ? 'rhythm' : 'none') as 'rhythm' | 'dynamics' | 'none'};
  });
  const maxGain = Math.max(.001, ...rows.map(row => row.gain));
  // Small tie-break prior; being loud/on cannot satisfy the acoustic thresholds.
  for (const row of rows) row.priority = known && row.eligible ? round(ATTRIBUTION_RULES.maxMixPriority * row.enabledFraction * Math.sqrt(row.gain / maxGain)) : 0;
  rows.sort((a, b) => Number(b.eligible) - Number(a.eligible) || (b.score+b.priority)-(a.score+a.priority) || a.stem.localeCompare(b.stem));
  const enabled = rows.filter(row => row.enabledFraction > .05);
  const audible = rows.filter(row => row.eligible);
  const solo = known && audible.length === 1 && soundObserved.has(audible[0].stem) && audible[0].enabledFraction >= ATTRIBUTION_RULES.soloEnabledFraction ? audible[0] : null;
  const output: LayerWindow = {part:w.part,start:w.musicStart,end:w.musicEnd,accents,margin:0,status:'insufficient',reason:'',scores:rows.slice(0,3), mixKnownFraction:round(context?.knownFraction ?? 0), basis:'none' as LayerWindow['basis']};
  const validMotion = !!w.sampleMusic && w.sampleMusic.length === w.points.length && w.points.length >= 12 && w.amplitude >= .12 &&
    w.sampleMusic.every((t,i) => Number.isFinite(t) && (i === 0 || t > w.sampleMusic![i-1])) && w.points.every(p => p.length === 4 && p.every(Number.isFinite)) &&
    w.points.slice(1).some((p, i) => Math.hypot(...p.map((v, k) => v - w.points[i][k])) > .001);
  if (!validMotion) return {...output,status:'insufficient',reason:'Saved motion or original-song timing is missing'};
  if (known && enabled.length > 1 && enabled.every(row => row.enabledFraction < ATTRIBUTION_RULES.soloEnabledFraction))
    return {...output,status:'ambiguous',reason:'Capture layers changed within these four counts; no single layer covered enough of the movement'};
  if (solo) {
    output.scores = [solo, ...rows.filter(row => row !== solo)].slice(0,3);
    return {...output,status:'candidate',basis:'mix_only',margin:0,reason:'Only this layer had observed audible signal during capture; mix-based estimate, not independently verified movement following'};
  }
  const candidates = rows.filter(row => row.eligible), top = candidates[0], runner = candidates[1];
  if (known && candidates.some(row => !(row.stem in stems) && !envelope?.stems[row.stem]))
    return {...output,status:'insufficient',reason:'An enabled layer has no acoustic analysis yet; cannot rule it out'};
  if (!top) return {...output,status:'insufficient',reason:'No analyzed layer was audible during this capture window'};
  if (top.basis === 'none') return {...output,status:'insufficient',reason:'Audible layers found, but rhythm and sound-change evidence are not distinctive enough'};
  // Compare against all plausible competitors, including those with strong common-pulse scores.
  const margin = runner ? round(top.score + top.priority - runner.score - runner.priority) : 0;
  if (!runner) return {...output,status:'insufficient',reason:'Not enough alternative layer evidence to distinguish movement following'};
  if (margin < ATTRIBUTION_RULES.minMargin) return {...output,margin,status:'ambiguous',reason:'Several audible layers explain the movement similarly'};
  return {...output,margin,status:'candidate',basis:top.basis,
    reason:top.basis === 'dynamics' ? 'Movement speed/changes follow this layer’s sound contour; needs adjacent confirmation' : 'Distinct rhythm match among capture layers; needs adjacent confirmation'};
}

export type RhythmInput = Pick<Analysis, 'layerRhythm' | 'beats'> & {envelope?:LayerEnvelope};
const prepared = new WeakMap<RhythmInput, {key: string; stems: Record<string, AccentPoint[]>}>();
export function prepareLayerRhythm(analysis: RhythmInput) {
  const cached = prepared.get(analysis); if (cached) return cached;
  const rhythm = analysis.layerRhythm;
  const stems = rhythm?.version === 1 && rhythm.method === 'spectral_flux_onsets' ? rhythm.stems : {};
  // Cache invalidation includes every event and beat, not only the file name or duration.
  const encoded = JSON.stringify([analysis.beats, stems, analysis.envelope]);
  let hash = 2166136261;
  for (let i = 0; i < encoded.length; i++) hash = Math.imul(hash ^ encoded.charCodeAt(i), 16777619);
  const value = {key: `alignment-v${ALIGNMENT_VERSION}-${hash >>> 0}`, stems}; prepared.set(analysis, value); return value;
}

/** Bounded chunks keep audio controls responsive while older takes are analyzed. */
export async function analyzeRecordedLayers(windows: MotionWindow[], analysis: RhythmInput,
  cancelled: () => boolean = () => false, contexts: RecordedLayerContext[] = []): Promise<LayerAlignment | null> {
  const source = prepareLayerRhythm(analysis);
  const result: LayerAlignment = {version: 1, method:'mix_prior_rhythm_dynamics', sourceKey:source.key,
    status:'ready', reason:'Experimental capture-mix and movement association, not proof of intent', windows:[]};
  if (Object.keys(source.stems).length < 1 || !windows.length) {
    return {...result, status:'unavailable', reason: !windows.length ? 'No saved four-count trajectories' : 'Layer onset analysis is unavailable'};
  }
  for (let i = 0; i < windows.length; i++) {
    if (cancelled()) return null;
    const w = windows[i];
    if (w.musicEnd <= w.musicStart) continue;
    result.windows.push(scoreMovementWindow(w, source.stems, analysis.envelope, contexts[i]));
    if (i % 4 === 3) await new Promise<void>(resolve => setTimeout(resolve, 0));
  }
  return result;
}
