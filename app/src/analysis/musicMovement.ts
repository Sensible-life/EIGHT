import type { Analysis } from '../api';
import type { MixEvent } from '../audio/mixHistory';
import { layerGain } from '../audio/mix';
import type { MovementSample } from './practiceEvents';
import { DEFAULT_CONFIG } from '../tracking/config';

type Correlation = { part: string; stem: string; samples: number; coefficient: number };
type SectionMovement = { label: string; start: number; end: number; samples: number; meanSpeed: number; partMean: Record<string, number> };
export type MusicMovementSummary = { version: 1; alignment: 'approximate'; samples: number; activity: { movementSeconds: number; lowMovementSeconds: number; observedSeconds: number }; correlations: Correlation[]; sections: SectionMovement[]; note: string };
const round = (n: number) => Math.round(n * 1000) / 1000;
type Moments = { n: number; x: number; y: number; xx: number; yy: number; xy: number };
function addPair(m: Moments, x: number, y: number) {
  m.n++;
  const dx = x - m.x, dy = y - m.y;
  m.x += dx / m.n;
  m.y += dy / m.n;
  m.xx += dx * (x - m.x);
  m.yy += dy * (y - m.y);
  m.xy += dx * (y - m.y);
}
function pearson(m: Moments) {
  if (m.n < 20) return null;
  return m.xx > 1e-6 && m.yy > 1e-10 ? Math.max(-1, Math.min(1, m.xy / Math.sqrt(m.xx*m.yy))) : null;
}
/** Descriptive association only: samples are time-uncertain and overlapping, not causal evidence. */
export function musicMovement(samples: MovementSample[], history: MixEvent[], analysis: Analysis): MusicMovementSummary {
  // Keep constant memory per part/layer instead of allocating every sample pair
  // during the periodic playback snapshot.
  const pairs = new Map<string, Moments>();
  const ordered = [...history].sort((a,b)=>a.at-b.at);
  let mixIndex=0;
  const sections = analysis.sections.map(s=>({ label:s.label,start:s.start,end:s.end,samples:0,meanSpeed:0,partMean:{} as Record<string,number>, counts:{} as Record<string,number> }));
  let movementSeconds = 0, lowMovementSeconds = 0, previous: MovementSample | null = null;
  for (const sample of samples) {
    if (!sample.recording) { previous = null; continue; }
    if (previous) {
      const dt = (sample.at - previous.at) / 1000;
      if (dt > 0 && dt <= 1.5) {
        if (previous.speed < DEFAULT_CONFIG.labels.speed.still) lowMovementSeconds += dt;
        else movementSeconds += dt;
      }
    }
    previous = sample;
    if (!Number.isFinite(sample.position) || !Number.isFinite(sample.speed)) continue;
    const section=sections.find(s=>sample.position>=s.start && sample.position<s.end);
    if (section) { section.samples++; section.meanSpeed+=sample.speed;
      for(const [part,v] of Object.entries(sample.parts)) if(Number.isFinite(v)) { section.partMean[part]=(section.partMean[part]??0)+v; section.counts[part]=(section.counts[part]??0)+1; }
    }
    while (mixIndex+1<ordered.length && ordered[mixIndex+1].at<=sample.at) mixIndex++;
    const setting=ordered[mixIndex];
    if (!setting || setting.at>sample.at || !analysis.envelope || !(analysis.envelope.rate>0)) continue;
    const i=Math.floor(sample.position*analysis.envelope.rate);
    for(const [stem, values] of Object.entries(analysis.envelope.stems)) {
      const env=values[i]; if (!Number.isFinite(env)) continue;
      const gain=setting.master*layerGain(setting.mix,stem), audio=gain>0 ? Math.pow(10, (env*60-60)/20)*gain : 0;
      for(const [part,v] of Object.entries(sample.parts)) {
        if(!Number.isFinite(v)) continue;
        const key=`${part}\u0000${stem}`, moments=pairs.get(key) ?? { n:0,x:0,y:0,xx:0,yy:0,xy:0 };
        addPair(moments,v,audio); pairs.set(key,moments);
      }
    }
  }
  const correlations: Correlation[]=[];
  for(const [key,moments] of pairs) {
    const r=pearson(moments); if(r===null) continue;
    const [part,stem]=key.split('\u0000'); correlations.push({part,stem,samples:moments.n,coefficient:round(r)});
  }
  correlations.sort((a,b)=>Math.abs(b.coefficient)-Math.abs(a.coefficient));
  return {version:1,alignment:'approximate',samples:samples.filter(s=>s.recording).length,activity:{movementSeconds:round(movementSeconds),lowMovementSeconds:round(lowMovementSeconds),observedSeconds:round(movementSeconds+lowMovementSeconds)},correlations,
    sections:sections.filter(s=>s.samples>0).map(({counts,...s})=>({...s,meanSpeed:round(s.meanSpeed/s.samples),partMean:Object.fromEntries(Object.entries(s.partMean).map(([k,v])=>[k,round(v/counts[k])]))})),
    note:'Exploratory association only; overlapping movement windows and unsynchronized network timing. Correlation does not identify the layer followed.'};
}
