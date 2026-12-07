import type { Library } from './model';
import { validDecisionFeedback, validDecisionMusic } from '../analysis/decisionContext';
import { defaultExtras } from './extras';
import { analyzeTrace, parseTrace } from '../motion/analyze';
import { SEGMENT_NAMES, LEVELS } from '../tracking/segments';
import { validTracking } from '../tracking/validate';
import { clipEnd } from '../editor/timeline';

const object = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.length <= 10000;
const num = (v: unknown, max = Number.MAX_SAFE_INTEGER): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
const list = (v: unknown, check: (item: any) => boolean, max = 10000): boolean => Array.isArray(v) && v.length <= max && v.every(check);
const record = (v: unknown, check: (item: any) => boolean): boolean => object(v) && Object.keys(v).length <= 100 && Object.entries(v).every(([k, value]) => !['__proto__', 'constructor', 'prototype'].includes(k) && check(value));
function requireValid(ok: boolean) { if (!ok) throw new Error("The backup is missing required data or has an invalid format."); }

// Used for disk reads as well as external backups. Recompute derived motion metrics.
export function validateLibrary(raw: string, fallback: Library): Library {
  requireValid(raw.length <= 30_000_000);
  const x = JSON.parse(raw);
  requireValid(object(x) && x.version === 1 && text(x.server));
  requireValid(list(x.projects, p => object(p) && text(p.id) && text(p.server) && typeof p.saved === 'boolean' && num(p.updatedAt) && object(p.job)
    && text(p.job.id) && text(p.job.name) && ['queued','loading','separating','analyzing','encoding','done','error'].includes(p.job.status)
    && text(p.job.stage) && num(p.job.progress) && num(p.job.createdAt) && object(p.job.config) && text(p.job.config.model)
    && num(p.job.config.shifts) && num(p.job.config.overlap) && (p.job.stems === undefined || list(p.job.stems, text, 20))
    && (p.job.files === undefined || record(p.job.files, text)) && (p.remoteFiles === undefined || record(p.remoteFiles, text))
    && (p.job.tempo === undefined || num(p.job.tempo)) && (p.cached === undefined || typeof p.cached === 'boolean')));
  const ids = new Set(x.projects.map((p: any) => p.id));
  requireValid(ids.size === x.projects.length);
  requireValid(list(x.sessions, s => object(s) && text(s.id) && ids.has(s.projectId) && num(s.startedAt) && (s.endedAt === undefined || num(s.endedAt))
    && num(s.position) && num(s.duration) && num(s.listened) && num(s.master, 1.5) && record(s.layerSeconds, num) && (s.playbackRate === undefined || (num(s.playbackRate, 1.5) && s.playbackRate >= 0.5))
    && (s.musicMovement === undefined || (object(s.musicMovement) && s.musicMovement.version === 1 && s.musicMovement.alignment === 'approximate' && num(s.musicMovement.samples) && (s.musicMovement.activity === undefined || (object(s.musicMovement.activity) && num(s.musicMovement.activity.movementSeconds) && num(s.musicMovement.activity.lowMovementSeconds) && num(s.musicMovement.activity.observedSeconds))) && text(s.musicMovement.note) && list(s.musicMovement.correlations, (r: any) => object(r) && text(r.part) && text(r.stem) && num(r.samples, 5000) && typeof r.coefficient === 'number' && Number.isFinite(r.coefficient) && Math.abs(r.coefficient) <= 1, 200) && list(s.musicMovement.sections, (r: any) => object(r) && text(r.label) && num(r.start, 86400) && num(r.end, 86400) && num(r.samples, 5000) && num(r.meanSpeed, 100) && record(r.partMean, (v: any) => num(v, 100)), 1000)))
    && (s.movementSamples === undefined || list(s.movementSamples, (m: any) => object(m) && num(m.at) && num(m.position, 86400) && typeof m.recording === 'boolean' && num(m.speed, 100) && (m.extent === null || num(m.extent, 100)) && record(m.parts, (v: any) => num(v, 100)) && m.alignment === 'approximate', 5000))
    && (s.movementSamplesTruncated === undefined || typeof s.movementSamplesTruncated === 'boolean')
    && (s.recordedUsage === undefined || (object(s.recordedUsage) && s.recordedUsage.version === 1 && object(s.recordedUsage.parts) && Object.keys(s.recordedUsage.parts).every(k => ['arm_l','arm_r','leg_l','leg_r'].includes(k) && object(s.recordedUsage.parts[k]) && num(s.recordedUsage.parts[k].sum, 1e9) && num(s.recordedUsage.parts[k].count, 1e7) && Number.isInteger(s.recordedUsage.parts[k].count))))
    && (s.practiceEvents === undefined || list(s.practiceEvents, (e: any) => object(e) && num(e.at) && num(e.position, 86400) && ['seek','loop','loop_wrap','recording','discard','saved','suggestion_response','suggestion_shown'].includes(e.type) && (e.value === undefined || text(e.value)) && (e.start === undefined || num(e.start, 86400)) && (e.end === undefined || num(e.end, 86400)) && (e.proposalId === undefined || text(e.proposalId)) && (e.take === undefined || text(e.take)), 5000))
    && (s.practiceEventsTruncated === undefined || typeof s.practiceEventsTruncated === 'boolean')
    && (s.mixHistory === undefined || list(s.mixHistory, (e: any) => object(e) && num(e.at) && num(e.position, 86400) && typeof e.playing === 'boolean' && num(e.master, 1.5) && record(e.mix, (m: any) => object(m) && num(m.volume, 1.5) && typeof m.muted === 'boolean' && typeof m.solo === 'boolean'), 5000))
    && (s.mixHistoryTruncated === undefined || typeof s.mixHistoryTruncated === 'boolean')
    && (s.layerSound === undefined || (object(s.layerSound) && record(s.layerSound.activeSeconds, num) && record(s.layerSound.observedSeconds, num)))
    && record(s.mix, m => object(m) && num(m.volume, 1.5) && typeof m.muted === 'boolean' && typeof m.solo === 'boolean')
    && (s.loop === null || (object(s.loop) && num(s.loop.start) && num(s.loop.end) && s.loop.end > s.loop.start && s.loop.end <= s.duration))
    && (s.composition === undefined || (object(s.composition) && list(s.composition.ranges, r => object(r) && num(r.start) && num(r.end) && r.end > r.start && r.end <= s.duration, 100) && s.composition.ranges.length > 0 && num(s.composition.index) && Number.isInteger(s.composition.index) && s.composition.index < s.composition.ranges.length))
    && (s.missionWeek === undefined || text(s.missionWeek)) && (s.missionId === undefined || text(s.missionId)) && (s.missionTitle === undefined || text(s.missionTitle)) && (s.tracking === undefined || validTracking(s.tracking))));
  requireValid(new Set(x.sessions.map((s: any) => s.id)).size === x.sessions.length && list(x.joinedWeeks, text));
  requireValid(x.extras === undefined || object(x.extras));
  const e = { ...defaultExtras(), ...x.extras, watch: { ...defaultExtras().watch, ...x.extras?.watch } };
  requireValid(e.decisionFeedback === undefined || (list(e.decisionFeedback, validDecisionFeedback, 500) && new Set(e.decisionFeedback.map((f:any)=>f.id)).size===e.decisionFeedback.length));
  requireValid(e.decisionMusic === undefined || (list(e.decisionMusic, (m:any)=>validDecisionMusic(m) && ids.has(m.projectId), 1000) && new Set(e.decisionMusic.map((m:any)=>m.projectId)).size===e.decisionMusic.length));
  requireValid(['bass','kick','both'].includes(e.watch.source) && num(e.watch.threshold, 1) && Number.isFinite(e.watch.offset) && Math.abs(e.watch.offset) <= 300);
  requireValid([1,3,5].includes(e.missionGoal) && list(e.badges, text) && list(e.exploreLiked, text) && list(e.exploreSaved, text));
  requireValid(list(e.posts, p => object(p) && text(p.id) && text(p.author) && text(p.text) && typeof p.sample === 'boolean' && num(p.likes) && typeof p.liked === 'boolean' && list(p.comments, text) && (p.hidden === undefined || typeof p.hidden === 'boolean')));
  requireValid(list(e.motions, m => object(m) && text(m.id) && ids.has(m.projectId) && text(m.name) && num(m.createdAt) && object(m.result) && (m.video === undefined || text(m.video)), 1000));
  const shares = (v: unknown, keys: readonly string[]) => object(v) && Object.keys(v).length === keys.length && keys.every(k => num(v[k], 1));
  const recordingAnalysis = (a: any) => object(a) && num(a.startedAt) && num(a.endedAt) && a.endedAt >= a.startedAt
    && (a.motionWindows === undefined || list(a.motionWindows, (w: any) => {
      const point = (p: any) => Array.isArray(p) && p.length === 4 && p.every((n: any) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e9);
      return object(w) && ['arm_l','arm_r','leg_l','leg_r'].includes(w.part)
        && num(w.start,1e9) && num(w.end,1e9) && w.end > w.start && num(w.musicStart,86400) && num(w.musicEnd,86400) && w.musicEnd > w.musicStart
        && num(w.amplitude,1e9) && w.amplitude > 0 && point(w.initial) && Array.isArray(w.points) && w.points.length === 24 && w.points.every(point)
        && ['sampleMusic','sampleCamera','videoTimes'].every(k => w[k] === undefined || (Array.isArray(w[k]) && w[k].length === 24 && w[k].every((t:unknown,i:number) => num(t,1e9) && (!i || t >= w[k][i-1]))));
    }, 160))
    && list(a.samples, (m: any) => object(m) && num(m.at) && num(m.position, 86400) && m.recording === true && num(m.speed,100) && (m.extent === null || num(m.extent,100)) && record(m.parts, (v:any)=>num(v,100)) && m.alignment === 'approximate', 1000)
    && list(a.events, (e: any) => object(e) && num(e.at) && num(e.position,86400) && typeof e.playing === 'boolean' && num(e.master,1.5) && record(e.mix, (v:any)=>object(v) && num(v.volume,1.5) && typeof v.muted === 'boolean' && typeof v.solo === 'boolean'), 256)
    && record(a.layerSeconds, (v:any)=>num(v,1e7)) && object(a.sound) && record(a.sound.activeSeconds,(v:any)=>num(v,1e7)) && record(a.sound.observedSeconds,(v:any)=>num(v,1e7));
  const whole = (v: unknown, low: number, high: number) => typeof v === 'number' && Number.isInteger(v) && v >= low && v <= high;
  const filmstrip = (f: any) => object(f) && text(f.uri) && whole(f.columns, 1, 50) && whole(f.count, 1, 1000) && num(f.interval, 600) && f.interval > 0 && whole(f.tileWidth, 1, 1024) && whole(f.tileHeight, 1, 1024);
  requireValid(list(e.motifs, m => object(m) && text(m.id) && ids.has(m.projectId) && text(m.name) && m.name.length > 0 && num(m.createdAt) && num(m.start) && num(m.end) && m.end > m.start
    && (m.sessionId === undefined || text(m.sessionId)) && (m.eightIndex === null || (num(m.eightIndex) && Number.isInteger(m.eightIndex)))
    && (m.body === undefined || shares(m.body, SEGMENT_NAMES)) && (m.level === undefined || shares(m.level, LEVELS))
    && (m.video === undefined || text(m.video)) && (m.videoOffset === undefined || num(m.videoOffset, 60)) && (m.videoRate === undefined || (num(m.videoRate, 1.5) && m.videoRate >= 0.5))
    && (m.recordingAnalysis === undefined || recordingAnalysis(m.recordingAnalysis))
    && (m.recordedAt === undefined || num(m.recordedAt)) && (m.strip === undefined || filmstrip(m.strip))
    && (m.mix === undefined || record(m.mix, layer => object(layer) && num(layer.volume, 1.5) && typeof layer.muted === 'boolean' && typeof layer.solo === 'boolean')), 1000));
  requireValid(new Set(e.motifs.map((m: any) => m.id)).size === e.motifs.length);
  requireValid(e.layerRhythms === undefined || list(e.layerRhythms, (r: any) => object(r) && ids.has(r.projectId)
    && text(r.sourceKey) && object(r.features) && r.features.version === 1 && r.features.method === 'spectral_flux_onsets'
    && object(r.features.stems) && Object.keys(r.features.stems).length <= 32
    && Object.entries(r.features.stems).every(([stem, events]) => /^[a-zA-Z0-9_-]{1,64}$/.test(stem)
      && list(events, (v: any) => object(v) && num(v.t,86400) && num(v.strength,1), 50000))
    && (r.envelope === undefined || (object(r.envelope) && num(r.envelope.rate,100) && r.envelope.rate > 0
      && object(r.envelope.stems) && Object.keys(r.envelope.stems).length <= 32
      && Object.entries(r.envelope.stems).every(([stem, values]) => /^[a-zA-Z0-9_-]{1,64}$/.test(stem) && list(values, (v: any) => num(v,1), 100000))))
    && list(r.beats, (b: any) => object(b) && num(b.t,86400) && num(b.count,8) && b.count >= 1, 100000), 1000));
  requireValid(e.layerRhythms === undefined || new Set(e.layerRhythms.map((r: any) => r.projectId)).size === e.layerRhythms.length);
  const motifMap = new Map<string, any>(e.motifs.map((m: any) => [m.id, m]));
  requireValid(list(e.compositions, c => object(c) && text(c.id) && ids.has(c.projectId) && text(c.name) && num(c.createdAt) && list(c.motifIds, id => text(id) && motifMap.get(id)?.projectId === c.projectId, 100) && c.motifIds.length > 0, 1000));
  requireValid(new Set(e.compositions.map((c: any) => c.id)).size === e.compositions.length);
  const validTimeline = (item: any, isFinished: boolean) => {
    if (!object(item) || !text(item.id) || !ids.has(item.projectId) || !text(item.name) || (isFinished && !item.name.trim())
      || !num(isFinished ? item.createdAt : item.updatedAt) || (isFinished && !text(item.video)) || !list(item.clips, (clip: any) => {
        const motif = motifMap.get(clip?.motifId);
        return object(clip) && text(clip.id) && !!motif && motif.projectId === item.projectId
          && num(clip.start, 86400) && num(clip.sourceStart, 86400) && num(clip.duration, 86400)
          && clip.duration > 0 && clip.sourceStart + clip.duration <= motif.end - motif.start + 0.11
          && (clip.focusLayers === undefined || (list(clip.focusLayers, (layer: any) => text(layer) && layer.length > 0 && layer.length <= 100, 20) && new Set(clip.focusLayers).size === clip.focusLayers.length));
      }, 1000) || (isFinished && item.clips.length === 0)) return false;
    const clips = [...item.clips].sort((a: any, b: any) => a.start - b.start);
    return new Set(clips.map((clip: any) => clip.id)).size === clips.length
      && clips.every((clip: any, i: number) => i === 0 || clip.start >= clipEnd(clips[i - 1]) - 0.02);
  };
  requireValid(list(e.timelines, item => validTimeline(item, false), 1000) && new Set(e.timelines.map((x: any) => x.projectId)).size === e.timelines.length);
  requireValid(list(e.finished, item => validTimeline(item, true), 1000) && new Set(e.finished.map((x: any) => x.id)).size === e.finished.length);
  e.motions = e.motions.map((m: any) => {
    const trace = parseTrace(JSON.stringify(m.trace));
    if (m.trace.source === 'sample') trace.source = 'sample';
    return { ...m, sessionId: x.sessions.some((s: any) => s.id === m.sessionId && s.projectId === m.projectId) ? m.sessionId : undefined, trace, result: analyzeTrace(trace, m.result.bpm, m.result.offset) };
  });
  return { ...fallback, version: 1, server: x.server, projects: x.projects, sessions: x.sessions, joinedWeeks: x.joinedWeeks, extras: e };
}
