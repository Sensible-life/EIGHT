import type { RepeatMatch, MotionWindow } from './repetition';

export const MOTION_SIMILARITY_METHOD = 'beat_aligned_kinematics_v5';
export type CountComparison = {
  count: number; sample: number; phase: number; pose: number; framePose: number; motion: number; score: number;
  currentMusic: number; previousMusic: number;
};
export type MotionComparison = { score: number; mirrored: boolean; posture: number; counts: CountComparison[] };
export type LimbPair = { current: MotionWindow; previous: MotionWindow; comparison: MotionComparison };
/** One coherent side mapping for the SAME two four-count windows. Never cherry-pick a different
 * reference or reflection for each limb. A bilateral claim is limited by its weaker limb. */
export function compareMotionGroup(current: MotionWindow[], previous: MotionWindow[]): { score: number; mirrored: boolean; pairs: LimbPair[] } | null {
  const plans = [false, true].map(mirrored => {
    const pairs: LimbPair[] = [];
    for (const w of current) {
      const part = mirrored ? w.part.slice(0, -1) + (w.part.endsWith('l') ? 'r' : 'l') : w.part;
      const old = previous.find(p => p.part === part);
      if (!old) continue;
      const comparison = motionWindowSimilarity(w, old);
      if (!comparison) return null;
      pairs.push({ current: w, previous: old, comparison });
    }
    return pairs.length ? { mirrored, pairs, score: Math.min(...pairs.map(p => p.comparison.score)) } : null;
  }).filter((p): p is NonNullable<typeof p> => p !== null);
  plans.sort((a,b) => b.pairs.length-a.pairs.length || b.score-a.score || Number(a.mirrored)-Number(b.mirrored));
  return plans[0] ?? null;
}
const mean = (xs: number[]) => xs.reduce((a,b)=>a+b,0)/xs.length;
const rms = (xs: number[]) => Math.sqrt(mean(xs.map(x=>x*x)));
const clamp = (x:number) => Math.max(0,Math.min(1,x));
const round = (x:number) => Math.round(x*1000)/1000;
const median = (xs:number[]) => [...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)];
const mirror = (xs:number[]) => xs.map((x,i)=>i%2===0?-x:x);
const cache = new WeakMap<MotionWindow, number[][] | null>();

/** Recover pose, which the old displacement-only comparator discarded. Normalize body size,
 * not movement amplitude or starting pose. Both bone directions and elbow/knee bend remain. */
function prepare(w: MotionWindow): number[][] | null {
  if(cache.has(w)) return cache.get(w)!;
  let result: number[][] | null = null;
  if(w.points.length===24 && w.initial.length===4 && Number.isFinite(w.amplitude) && w.amplitude>=.12) {
    const raw=w.points.map(p=>p.map((v,k)=>w.initial[k]+v*w.amplitude));
    if(raw.every(p=>p.length===4 && p.every(Number.isFinite))) {
      const lengths=raw.map(p=>Math.hypot(p[0],p[1])+Math.hypot(p[2]-p[0],p[3]-p[1]));
      const scale=median(lengths);
      if(scale>.05) {
        // A short centred filter limits landmark jitter; never realign time between takes.
        result=raw.map((p,i)=>p.map((_,k)=>mean(raw.slice(Math.max(0,i-1),Math.min(24,i+2)).map(row=>row[k]))/scale));
        if(rms(result.flatMap(p=>p.map((v,k)=>v-result![0][k])))<.015) result=null;
      }
    }
  }
  cache.set(w,result); return result;
}
export function sampleMusic(w: MotionWindow, i: number): number {
  return w.sampleMusic?.[i] ?? w.musicStart+(w.musicEnd-w.musicStart)*i/23;
}

/** Same musical phase, 24 samples / four counts. No DTW, cyclic shifts, or best-frame search.
 * The score is a prototype heuristic, not a probability or semantic action recognition. */
export function motionWindowSimilarity(current: MotionWindow, previous: MotionWindow): MotionComparison | null {
  if(current.part.slice(0,3)!==previous.part.slice(0,3)) return null;
  const a=prepare(current), original=prepare(previous);
  if(!a || !original) return null;
  const mirrored=current.part!==previous.part, b=mirrored?original.map(mirror):original;
  // Compare both bone orientations and endpoint geometry. Translation is removed at
  // the shoulder/hip; scale is anatomical, never the excursion of the gesture.
  const angle = (x:number[], y:number[]) => Math.acos(Math.max(-1,Math.min(1,
    x.reduce((s,v,k)=>s+v*y[k],0)/(Math.hypot(...x)*Math.hypot(...y)||1))));
  const poses=a.map((p,i)=>{
    const q=b[i];
    const upper=angle(p.slice(0,2),q.slice(0,2));
    const lower=angle([p[2]-p[0],p[3]-p[1]],[q[2]-q[0],q[3]-q[1]]);
    const shape=Math.exp(-((upper*upper+lower*lower)/2)/(.65*.65));
    const location=Math.exp(-Math.pow(rms(p.map((v,k)=>v-q[k]))/.35,2));
    return Math.sqrt(shape*location);
  });
  const velocities=(rows:number[][])=>rows.map((p,i)=>{
    const lo=Math.max(0,i-1),hi=Math.min(23,i+1);
    return p.map((_,k)=>(rows[hi][k]-rows[lo][k])/(hi-lo));
  });
  const va=velocities(a),vb=velocities(b);
  const energy=va.map((v,i)=>Math.max(rms(v),rms(vb[i])));
  const motion=va.map((v,i)=>{
    const x=rms(v),y=rms(vb[i]);
    if(Math.max(x,y)<.002) return 1;
    const direction=clamp(v.reduce((sum,z,k)=>sum+z*vb[i][k],0)/(4*x*y || 1));
    // A different direction cannot be rescued by a similar pose. A still limb cannot match an active one.
    return direction*Math.sqrt(Math.min(x,y)/Math.max(x,y));
  });
  const counts: CountComparison[]=Array.from({length:4},(_,q)=>{
    const indices=Array.from({length:6},(_,j)=>q*6+j);
    const pose=mean(indices.map(i=>poses[i]));
    const weight=indices.reduce((s,i)=>s+energy[i],0);
    const move=weight>.012?indices.reduce((s,i)=>s+energy[i]*motion[i],0)/weight:1;
    // A representative frame near the count's median score, not its best or a
    // one-frame tracking outlier. The exact paired timestamps travel with it.
    const target=median(indices.map(i=>poses[i]));
    const sample=indices.reduce((best,i)=>Math.abs(poses[i]-target)<Math.abs(poses[best]-target)?i:best,indices[0]);
    return {count:q+1,sample,phase:round(sample/23*4),pose:round(pose),framePose:round(poses[sample]),motion:round(move),score:round(Math.pow(pose,.6)*Math.pow(move,.4)),
      currentMusic:round(sampleMusic(current,sample)),previousMusic:round(sampleMusic(previous,sample))};
  });
  const average=mean(counts.map(c=>c.score));
  // A single poor frame must not erase a sequence. The weakest whole count still
  // lowers the result, so three matching counts cannot hide a completely different fourth.
  const weakest=Math.min(...counts.map(c=>c.score));
  const score=average * Math.sqrt(weakest);
  return {score:clamp(score),mirrored,posture:1-mean(poses),counts};
}

export function repetitionRelation(score: number, amplitudeRatio: number): RepeatMatch['relation'] {
  return score >= .5 ? (amplitudeRatio < .75 || amplitudeRatio > 1.33 ? 'variation_candidate' : 'same_candidate') : 'different';
}
