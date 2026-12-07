import type { Analysis, MusicMoodSummary } from '../api';
import type { Library } from '../state/model';
import { timelineRecordedUsage } from './recordedUsage';
import { summarizeLayerAlignment, type TimelineLayerAnalysis } from './timelineLayerAlignment';
import { timelineRevision } from './timelineMotion';

export const DECISION_AXES = ['pathway','amplitude','initiation','body','layer','texture','timing'] as const;
export type DecisionFeedback = {id:string; key:string; scope:string; axis:typeof DECISION_AXES[number]; target:string; choice:'shown'|'accept'|'dismiss'; at:number};
type MoodSummary = Pick<MusicMoodSummary,'similarities'|'coverage'|'analyzedSeconds'>;
export type DecisionMusic = {projectId:string; status:string; model:string; revision:string; overall:MoodSummary|null;
  sections:{start:number;end:number;label:string;summary:MoodSummary|null}[]};
const object = (x:any) => x && typeof x === 'object' && !Array.isArray(x);
const number = (x:any, lo=0, hi=1e12) => typeof x === 'number' && Number.isFinite(x) && x>=lo && x<=hi;
const text = (x:any, max=160) => typeof x === 'string' && x.length>0 && x.length<=max;
export function validDecisionFeedback(x:any): x is DecisionFeedback {
  return !!object(x) && text(x.id) && text(x.key) && text(x.scope) && text(x.target,64) && DECISION_AXES.includes(x.axis)
    && ['shown','accept','dismiss'].includes(x.choice) && number(x.at,0,1e15);
}
export function mergeDecisionFeedback(old:DecisionFeedback[], item:DecisionFeedback) {
  const previous=old.find(x=>x.id===item.id);
  if (previous && (previous.at>item.at || (previous.choice!=='shown' && item.choice==='shown'))) return old;
  if (previous && previous.at===item.at && previous.choice===item.choice) return old;
  return [...old.filter(x=>x.id!==item.id),item].sort((a,b)=>a.at-b.at).slice(-500);
}
const validSummary=(x:any) => x===null || (object(x) && number(x.coverage,0,1) && number(x.analyzedSeconds,0,86400)
  && object(x.similarities) && Object.keys(x.similarities).length<=32
  && Object.entries(x.similarities).every(([k,v])=>/^[a-z_]{1,32}$/.test(k) && number(v,-1,1)));
export function validDecisionMusic(x:any): x is DecisionMusic {
  return !!object(x) && text(x.projectId) && ['ready','silent','unavailable','disabled'].includes(x.status)
    && text(x.model) && text(x.revision) && validSummary(x.overall) && Array.isArray(x.sections) && x.sections.length<=200
    && x.sections.every((s:any)=>object(s) && number(s.start,0,86400) && number(s.end,s.start,86400) && s.end>s.start && text(s.label,100) && validSummary(s.summary));
}
export function decisionMusic(projectId:string, analysis:Analysis):DecisionMusic|undefined {
  const m=analysis.mood; if(!m)return;
  const summary=(s:MusicMoodSummary|null):MoodSummary|null=>s ? {similarities:s.similarities,coverage:s.coverage,analyzedSeconds:s.analyzedSeconds}:null;
  const value={projectId,status:m.status,model:m.model,revision:m.revision,overall:summary(m.overall),
    sections:m.sections.map(s=>({start:s.start,end:s.end,label:s.label,summary:summary(s.summary)}))};
  return validDecisionMusic(value)?value:undefined;
}

/** Retained recordings only. Current project excluded from cross-project history. */
export function buildDecisionContext(data:Library, projectId:string, results:Record<string,TimelineLayerAnalysis>) {
  const timelines=data.extras?.timelines??[], motifs=data.extras?.motifs??[];
  const current=timelines.find(t=>t.projectId===projectId);
  const body=current?timelineRecordedUsage(motifs,current.clips,projectId):null;
  const history=timelines.filter(t=>t.projectId!==projectId).flatMap(t=>{
    const usage=timelineRecordedUsage(motifs,t.clips,t.projectId); return usage?[usage]:[];
  });
  const complete=history.filter(u=>['arm_l','arm_r','leg_l','leg_r'].every(p=>p in u.shares));
  const samples=complete.reduce((n,u)=>n+u.sampleCount,0);
  const shares=Object.fromEntries(['arm_l','arm_r','leg_l','leg_r'].map(p=>[p,samples ? complete.reduce((n,u)=>n+(u.shares[p as keyof typeof u.shares]??0)*u.sampleCount,0)/samples:0]));
  const older=timelines.filter(t=>t.projectId!==projectId).flatMap(t=>results[t.projectId]?.status==='ready'?[results[t.projectId]]:[]);
  const layers=summarizeLayerAlignment(older);
  const project=data.projects.find(p=>p.id===projectId);
  const availableLayers=Object.keys(data.extras?.layerRhythms?.find(r=>r.projectId===projectId)?.features.stems??{})
    .concat(project?.job.stems??[]).filter((v,i,a)=>a.indexOf(v)===i).slice(0,32);
  const value={version:1,projectId,currentBody:body,
    motionRevision:timelineRevision(motifs,current?.clips??[]),layerRevision:results[projectId]?.revision??null,
    historyBody:{projects:complete.length,samples,shares},
    historyLayers:{projects:older.length,observed:layers.observed,signalSeconds:layers.signalMatched,
      layers:layers.layers.map(l=>({stem:l.stem,signalSeconds:l.signalSeconds})).slice(0,32)},
    availableLayers,music:data.extras?.decisionMusic?.find(m=>m.projectId===projectId)??null,
    feedback:(data.extras?.decisionFeedback??[]).slice(-200)};
  const encoded=JSON.stringify(value);let hash=2166136261;
  for(let i=0;i<encoded.length;i++)hash=Math.imul(hash^encoded.charCodeAt(i),16777619);
  return {...value,revision:(hash>>>0).toString(16)};
}
