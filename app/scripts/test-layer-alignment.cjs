const assert = require('node:assert/strict');
const esbuild = require('esbuild');
function load(entry) {
  const code = esbuild.buildSync({entryPoints:[entry],bundle:true,write:false,platform:'node',format:'cjs'}).outputFiles[0].text;
  const m={exports:{}};new Function('module','exports',code)(m,m.exports);return m.exports;
}
const {scoreLayerWindow,movementAccents,analyzeRecordedLayers}=load('src/analysis/layerAlignment.ts');
const {timelineLayerJob,analyzeTimelineLayers,summarizeLayerAlignment}=load('src/analysis/timelineLayerAlignment.ts');
const events = values => values.map(t=>({t,strength:1}));
const accents = events([.18,.72,1.65]);
const stems={bass:accents,drums:events([.4,1,1.9])};
let scored=scoreLayerWindow('arm_l',0,2,accents,stems);
assert.equal(scored.status,'candidate');assert.equal(scored.scores[0].stem,'bass');
assert.equal(scoreLayerWindow('arm_l',0,2,accents,{bass:accents,drums:accents}).status,'ambiguous','identical instruments cannot be distinguished');
assert.equal(scoreLayerWindow('arm_l',0,2,[],stems).status,'insufficient');
assert.equal(scoreLayerWindow('arm_l',0,2,accents,{bass:accents}).status,'insufficient');
const periodic=events([.2,.7,1.2,1.7]);
assert.equal(scoreLayerWindow('leg_l',0,2,periodic,{drums:periodic,bass:[]}).status,'ambiguous','common pulse survives time-shift controls');
function window(start=0) {
  const sampleMusic=Array.from({length:24},(_,i)=>start+2*i/23);
  const reversals=[.35,.95,1.65];
  const x=t=>reversals.reduce((value,r,i)=>value+(t>r?(i%2?2:-2)*(t-r):0),t);
  return {part:'arm_l',start:0,end:2,musicStart:start,musicEnd:start+2,amplitude:1,initial:[0,0,0,0],sampleMusic,
    points:sampleMusic.map(t=>[x(t-start),0,x(t-start)*2,0])};
}
const w=window(), motion=movementAccents(w);
assert.ok(motion.length>=2,'direction changes produce accented movement events');
assert.deepEqual(movementAccents({...w,start:0,end:4}),motion,'camera playback speed does not alter original-song accents');
assert.equal(movementAccents({...w,sampleMusic:undefined}).length,0,'legacy missing beat correspondence cannot manufacture timestamps');
(async()=>{
  const w2=window(2);
  const source={features:{version:1,method:'spectral_flux_onsets',stems:{bass:[...motion,...movementAccents(w2)],drums:events([.1,.7,1.3,2.1,2.7,3.3])}},beats:[],sourceKey:'a',projectId:'p'};
  const motif={id:'v',projectId:'p',start:0,end:4,video:'v.mp4',recordingAnalysis:{motionWindows:[w,w2]}};
  const timeline={projectId:'p',clips:[{id:'c',motifId:'v',start:0,sourceStart:0,duration:4}]};
  const job=timelineLayerJob([motif],timeline,source);
  const result=await analyzeTimelineLayers(job);
  assert.equal(result.windows.length,2);
  assert.ok(result.windows.every(w=>w.confirmed),JSON.stringify(result));
  assert.equal(summarizeLayerAlignment([result]).layers[0].stem,'bass');
  const trimmed=await analyzeTimelineLayers(timelineLayerJob([motif],{...timeline,clips:[{...timeline.clips[0],duration:2}]},source));
  assert.equal(trimmed.windows[0].confirmed,false,'removed adjacent footage cannot confirm a surviving window');
  const partial=timelineLayerJob([motif],{...timeline,clips:[{...timeline.clips[0],sourceStart:.5,duration:1.5}]},source);
  assert.equal(partial.windows.length,0,'a clipped four-count is not a whole-window claim');
  const moved=timelineLayerJob([motif],{...timeline,clips:[{...timeline.clips[0],start:8}]},source);
  assert.equal(moved.windows[0].motion.sampleMusic[0],8);
  assert.notEqual(moved.revision,job.revision,'moving footage invalidates the analysis');
  assert.equal((await analyzeTimelineLayers(moved)).windows.some(w=>w.confirmed),false,'old song matches cannot follow footage to an unrelated song section');
  assert.equal((await analyzeRecordedLayers([w],{beats:[]})).status,'unavailable');
  assert.equal(await analyzeRecordedLayers([w],{beats:[],layerRhythm:source.features},()=>true),null);
  console.log('PASS: distinct rhythms, ambiguity, common-beat control, original-song timing, retained context, moved/trimmed clips and cancellation');
})().catch(e=>{console.error(e);process.exitCode=1;});
