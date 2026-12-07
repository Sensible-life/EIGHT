const assert = require('node:assert/strict');
const { timelineLayerUsage } = require('./load-ts.cjs')('src/analysis/timelineLayers.ts');
const mix = (bass, drums, solo = false) => ({bass:{volume:bass, muted:false, solo}, drums:{volume:drums, muted:false, solo:false}});
const event = (at, position, settings, playing = true, master = 1) => ({at, position, playing, master, mix:settings});
const motif = {id:'v',projectId:'p',video:'x.mp4',start:10,end:16,videoRate:.5, recordingAnalysis:{
  endedAt:12000, events:[event(0,10,mix(1,1)),event(4000,12,mix(1,1,true)),event(8000,14,mix(0,1))],
}};
const clip = {id:'c',motifId:'v',start:50,sourceStart:1,duration:4};
const usage = (motifs=[motif], clips=[clip]) => timelineLayerUsage(motifs,clips,'p');
let result = usage();
assert.equal(result.find(x=>x.stem==='bass').seconds,3);
assert.equal(result.find(x=>x.stem==='drums').seconds,2);
assert.equal(result[0].share,.6);
assert.equal(usage([motif],[{...clip,start:100}])[0].seconds,3,'moving a clip preserves recorded mix, not unrelated song positions');
assert.equal(usage([motif],[{...clip,sourceStart:4,duration:2}])[0].seconds,2,'final partial interval uses original-song duration at slow capture speed');
assert.equal(usage([motif],[]).length,0);
assert.equal(usage([{...motif,projectId:'other'}]).length,0);
assert.equal(usage([{...motif,video:undefined}]).length,0);
assert.equal(usage([{...motif,recordingAnalysis:{layerSeconds:{bass:999}}}]).length,0,'never apportion whole-take statistics to a trimmed segment');
const paused = {...motif,recordingAnalysis:{endedAt:12000,events:[
  event(0,10,mix(1,1)),event(2000,11,mix(1,1),false),event(6000,11,mix(1,1)),event(10000,13,mix(1,1),true,0),
]}};
result=usage([paused],[{...clip,sourceStart:0,duration:6}]);
assert.equal(result[0].seconds,3,'pauses and muted master do not count');
console.log('PASS: retained source fragments, solo/mute, capture speed, pause and missing mix history');
