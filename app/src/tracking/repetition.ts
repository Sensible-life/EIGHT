import type { PoseFrame } from './types';
import type { FourCount } from './fourCount';
import { motionWindowSimilarity, MOTION_SIMILARITY_METHOD, type CountComparison } from './motionSimilarity';
export { motionWindowSimilarity, MOTION_SIMILARITY_METHOD } from './motionSimilarity';

type Part = 'arm_l' | 'arm_r' | 'leg_l' | 'leg_r';
type Point = number[];
type Frame = { t: number; music: number; points: Partial<Record<Part, Point>> };
export type MotionWindow = { part: Part; start: number; end: number; musicStart: number; musicEnd: number; points: Point[]; amplitude: number; initial: Point; sampleMusic?: number[]; sampleCamera?: number[]; videoTimes?: number[] };
type Window = MotionWindow;
export type RepeatMatch = { part: Part; similarity: number; mirrored: boolean; relation: 'same_candidate' | 'variation_candidate' | 'different'; current: { start: number; end: number; musicStart: number; musicEnd: number }; previous: { start: number; end: number; musicStart: number; musicEnd: number }; amplitudeRatio: number; durationRatio: number; postureDistance: number; counts?: CountComparison[] };
const PARTS: Part[] = ['arm_l', 'arm_r', 'leg_l', 'leg_r'];
const JOINTS: Record<Part, [number,number,number]> = { arm_l:[11,13,15], arm_r:[12,14,16], leg_l:[23,25,27], leg_r:[24,26,28] };
const round = (x: number) => Math.round(x * 1000) / 1000;
export type BeatClock = { musicT: number | null; playing: boolean; rate?: number; beatWindows?: FourCount[] };
// Frames may arrive just after the boundary; never accept an incomplete 4-count segment.
const boundaryTolerance = .12;
const count = 24;
const minMove = .12;
const threshold = .5;
/** Heuristic similarity a pair must reach to count as the same movement (not a probability). */
export const REPETITION_THRESHOLD = threshold;
/** A saved take keeps up to this many four-count windows (about 80 s of four limbs at 120 BPM). */
export const MAX_RECORDED_WINDOWS = 160;
export function repetitionRelation(score: number, amplitudeRatio: number): RepeatMatch['relation'] {
  return score >= threshold ? (amplitudeRatio < .75 || amplitudeRatio > 1.33 ? 'variation_candidate' : 'same_candidate') : 'different';
}
/** Average only scores comparing the same two windows. Never treat missing limbs as zero. */
export function summarizeRepetition(matches: RepeatMatch[]) {
  const summarize = (prefix: 'arm_' | 'leg_') => {
  const groups = new Map<string, RepeatMatch[]>();
  for (const match of matches.filter(m=>m.part.startsWith(prefix))) {
    const key = [match.previous.start, match.previous.end, match.current.start, match.current.end].join(':');
    const group = groups.get(key) ?? []; group.push(match); groups.set(key, group);
  }
  const group = [...groups.values()].sort((a,b)=>b.length-a.length || b[0].previous.end-a[0].previous.end)[0];
  if (!group?.length) return null;
  const mean = group.reduce((sum,m)=>sum+m.similarity,0)/group.length;
  return { meanSimilarity:round(mean), threshold, similar:mean>=threshold, parts:group.map(m=>m.part), mirroredParts:group.filter(m=>m.mirrored).map(m=>m.part), previous:group[0].previous, current:group[0].current };
  };
  const arms = summarize('arm_'), legs = summarize('leg_');
  return arms || legs ? { arms, legs } : null;
}

/** Body-normalized trajectories can be saved per take for timeline comparison. */
export class RepetitionTracker {
  private frames: Frame[] = [];
  private library: Window[] = [];
  // Every accepted window of the current take, for saving with the video (the live library is trimmed to 80).
  private recorded: Window[] = [];
  private last: number | null = null;
  private boundary: FourCount | null = null;
  private previousMusic: number | null = null;
  private status: 'waiting_for_beat' | 'collecting' | 'ready' = 'waiting_for_beat';
  private latest: RepeatMatch[] = [];
  private diagnostics = { steps: 0, gaps: {} as Record<string, number>, windows: [] as { part: Part; start: number; end: number; reason: string; visible: number; frames: number; amplitude?: number; maxGap?: number }[] };

  reset() { this.frames=[]; this.library=[]; this.recorded=[]; this.latest=[]; this.last=null; this.boundary=null; this.previousMusic=null; this.status='waiting_for_beat'; this.diagnostics={steps:0,gaps:{},windows:[]}; }
  private gap(reason = 'unknown') { this.diagnostics.gaps[reason] = (this.diagnostics.gaps[reason] ?? 0) + 1; this.frames=[]; this.latest=[]; this.boundary=null; this.last=null; this.previousMusic=null; this.status='waiting_for_beat'; }
  step(t: number, pose: PoseFrame | null, aspect: number, tracking: boolean, clock: BeatClock): void {
    this.diagnostics.steps++;
    if ((!tracking && pose) || !clock.playing || clock.musicT === null || !Number.isFinite(clock.musicT) || !clock.beatWindows?.length || !Number.isFinite(t) || !(aspect > 0)) { this.gap(!(aspect > 0) ? 'invalid_aspect' : 'invalid_clock_or_tracking'); return; }
    if (this.last !== null && (t <= this.last || t-this.last > .3)) this.gap('camera_time_gap');
    const music=clock.musicT, rate=clock.rate ?? 1;
    if (this.last !== null && this.previousMusic !== null && Math.abs((music-this.previousMusic)-(t-this.last)*rate) > .2) this.gap('music_clock_gap');
    if (this.previousMusic !== null && music <= this.previousMusic) return;
    const interval=clock.beatWindows.find(w=>Number.isFinite(w.start) && Number.isFinite(w.end) && music >= w.start && music < w.end);
    if (!interval) { this.gap('outside_beat_window'); return; }
    const points: Frame['points']={};
    const p=pose?.image ?? [], v=pose?.visibility ?? [];
    const visible = (i:number) => !!p[i] && (v[i]??0)>=.6 && Number.isFinite(p[i][0]) && Number.isFinite(p[i][1]) && p[i][0]>=0 && p[i][0]<=1 && p[i][1]>=0 && p[i][1]<=1;
    const distance = (a:number,b:number) => Math.hypot((p[a][0]-p[b][0])*aspect,p[a][1]-p[b][1]);
    // Shoulder / hip widths allow either half to be assessed without the
    // other. Near-profile bodies have unstable projected width: abstain.
    const scales = { arm: visible(11) && visible(12) ? distance(11,12) : 0,
      leg: visible(23) && visible(24) ? distance(23,24) : 0 };
    const torso = visible(11) && visible(12) && visible(23) && visible(24)
      ? Math.hypot(((p[11][0]+p[12][0])-(p[23][0]+p[24][0]))*aspect/2,((p[11][1]+p[12][1])-(p[23][1]+p[24][1]))/2) : null;
    for(const part of PARTS) {
      const [root,mid,end]=JOINTS[part];
      const scale=part.startsWith('arm') ? scales.arm : scales.leg;
      if([root,mid,end].some(i=>!visible(i)) || scale < .03 || (torso !== null && torso >= .03 && scale / torso < .2)) { this.latest=this.latest.filter(x=>x.part!==part); continue; }
      points[part]=[ (p[mid][0]-p[root][0])*aspect/scale, (p[mid][1]-p[root][1])/scale,
        (p[end][0]-p[root][0])*aspect/scale, (p[end][1]-p[root][1])/scale ];
    }
    this.last=t;
    this.previousMusic=music;
    const frame: Frame={t,music,points};
    if (!this.boundary) {
      if (music-interval.start > boundaryTolerance) return;
      this.boundary=interval;
      this.frames=[frame];
      this.status='collecting';
      return;
    }
    if (this.boundary.start === interval.start && this.boundary.end === interval.end) {
      this.frames.push(frame);
      return;
    }
    const completed=this.boundary;
    const lastFrame=this.frames[this.frames.length-1];
    if (Math.abs(completed.end-interval.start) > .01 || !lastFrame || completed.end-lastFrame.music > boundaryTolerance || music-interval.start > boundaryTolerance) {
      this.gap('incomplete_boundary');
      return;
    }
    this.frames.push(frame); // crossing frame lets us interpolate the exact beat boundary
    const start=this.cameraAt(completed.start), end=this.cameraAt(completed.end);
    for(const part of PARTS) {
      const segment=this.makeWindow(part,start,end,completed);
      if (!segment) { this.latest=this.latest.filter(x=>x.part!==part); continue; }
      let best: { window: Window; score: number; mirror: boolean; posture: number; counts: CountComparison[] } | null=null;
      for(const old of this.library) {
        if (old.end > start + .001) continue;
        const scored=motionWindowSimilarity(segment, old);
        if(!scored) continue;
        if(!best || scored.score>best.score) best={window:old,score:scored.score,mirror:scored.mirrored,posture:scored.posture,counts:scored.counts};
      }
      this.latest=this.latest.filter(x=>x.part!==part);
      if(best) {
        const amplitudeRatio=segment.amplitude/best.window.amplitude;
        const durationRatio=(end-start)/(best.window.end-best.window.start);
        this.latest.push({ part, similarity:round(best.score), mirrored:best.mirror,
          relation:repetitionRelation(best.score, amplitudeRatio),
          current:{start:round(start),end:round(end),musicStart:completed.start,musicEnd:completed.end}, previous:{start:round(best.window.start),end:round(best.window.end),musicStart:best.window.musicStart,musicEnd:best.window.musicEnd},
          amplitudeRatio:round(amplitudeRatio),durationRatio:round(durationRatio),postureDistance:round(best.posture),counts:best.counts });
      }
      this.library.push(segment);
      if (this.recorded.length < MAX_RECORDED_WINDOWS) this.recorded.push(segment);
    }
    this.library=this.library.filter(x=>end-x.end<=120).slice(-80);
    this.frames=[lastFrame,frame]; this.boundary=interval; this.status='ready';
  }
  private cameraAt(music: number): number {
    const frames=this.frames;
    for(let i=1;i<frames.length;i++) if(frames[i].music >= music) {
      const a=frames[i-1],b=frames[i], u=Math.max(0,Math.min(1,(music-a.music)/(b.music-a.music)));
      return a.t+(b.t-a.t)*u;
    }
    return frames[frames.length-1].t;
  }
  private makeWindow(part: Part,start: number,end: number, interval: FourCount): Window | null {
    const visible=this.frames.filter(f=>!!f.points[part]);
    const record = (reason: string, extra: { amplitude?: number; maxGap?: number } = {}) => {
      this.diagnostics.windows.push({part, start: interval.start, end: interval.end, reason, visible: visible.length, frames: this.frames.length, ...extra});
      if (this.diagnostics.windows.length > 40) this.diagnostics.windows.shift();
    };
    if(visible.length < 8) { record('too_few_visible_frames'); return null; }
    if(visible.length/this.frames.length < .85) { record('insufficient_visible_fraction'); return null; }
    if(visible[0].music-interval.start>boundaryTolerance || interval.end-visible[visible.length-1].music>boundaryTolerance) { record('missing_boundary_visibility'); return null; }
    const maxGap = Math.max(0, ...visible.slice(1).map((f,i)=>f.t-visible[i].t));
    if(maxGap>.25) { record('visibility_gap', {maxGap:round(maxGap)}); return null; }
    const points: Point[]=[], sampleMusic:number[]=[], sampleCamera:number[]=[]; let j=0;
    for(let i=0;i<count;i++) {
      const phase=i/(count-1)*4, beat=Math.min(3,Math.floor(phase));
      const grid=interval.beats ?? Array.from({length:5},(_,k)=>interval.start+(interval.end-interval.start)*k/4);
      const t=grid[beat]+(grid[beat+1]-grid[beat])*(phase-beat);
      sampleMusic.push(t); sampleCamera.push(this.cameraAt(t));
      while(j+1<visible.length-1 && visible[j+1].music<t) j++;
      const a=visible[j],b=visible[j+1], factor=Math.max(0,Math.min(1,(t-a.music)/(b.music-a.music)));
      points.push(a.points[part]!.map((v,k)=>v+(b.points[part]![k]-v)*factor));
    }
    const first=points[0], displacement=points.map(row=>row.map((v,i)=>v-first[i]));
    const amplitude=Math.max(...displacement.map(row=>Math.sqrt(row.reduce((a,b)=>a+b*b,0)/row.length)));
    if(amplitude<minMove) { record('movement_too_small', {amplitude:round(amplitude)}); return null; }
    record('accepted', {amplitude:round(amplitude)});
    return {part,start,end,musicStart:interval.start,musicEnd:interval.end,sampleMusic,sampleCamera,amplitude,initial:first,points:displacement.map(row=>row.map(v=>v/amplitude))};
  }
  snapshot() { return { version:4, method:MOTION_SIMILARITY_METHOD, threshold, windowCounts:4, status:this.status, matches:this.latest }; }
  /** Copies of this take's windows, rounded so a long take fits one WebSocket message. */
  recordedWindows(): MotionWindow[] { return this.recorded.map(w => ({...w, start:round(w.start), end:round(w.end), musicStart:round(w.musicStart), musicEnd:round(w.musicEnd), amplitude:Math.max(.001, round(w.amplitude)), initial:w.initial.map(round), sampleMusic:w.sampleMusic?.map(round), sampleCamera:w.sampleCamera?.map(round), points:w.points.map(p=>p.map(round))})); }
  debugSnapshot() { return { steps: this.diagnostics.steps, gaps: {...this.diagnostics.gaps}, windows: this.diagnostics.windows.map(w=>({...w})), librarySize:this.library.length, activeFrames:this.frames.length, boundary:this.boundary ? {...this.boundary} : null, minimumMovement:minMove, visibilityThreshold:.6, minimumVisibleFraction:.85, maxInterpolationGapSeconds:.25, normalization:{ arms:'shoulder_width', legs:'hip_width' } }; }
}
