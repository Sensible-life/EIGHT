const assert=require('node:assert/strict');
const esbuild=require('esbuild');
const vm=require('node:vm');
const out=esbuild.buildSync({entryPoints:['src/editor/frameEvidence.ts'],bundle:true,write:false,format:'cjs',platform:'node',external:['expo-file-system','expo/fetch','react-native']}).outputFiles[0].text;
const sandbox={module:{exports:{}},exports:{},require:()=>({}),console};sandbox.exports=sandbox.module.exports;vm.runInNewContext(out,sandbox);
const {evidenceSelection}=sandbox.module.exports;
const source={part:'arm_l',musicStart:14,musicEnd:18,samples:[0,6,12,18],musicTimes:[14,15,16,17]};
const window={part:'arm_l',musicStart:14,musicEnd:18,sampleMusic:Array.from({length:24},(_,i)=>14+i/6)};
const motif={start:10,end:30,videoRate:.5,videoOffset:2,recordingAnalysis:{motionWindows:[window]}};
const estimated=evidenceSelection(motif,source);
assert.deepEqual(Array.from(estimated.times),[10,12,14,16]);assert.equal(estimated.timing,'music_estimate');
window.videoTimes=Array.from({length:24},(_,i)=>5+i*.1);
const exact=evidenceSelection(motif,source);
assert.deepEqual(Array.from(exact.times),[5,5.6,6.2,6.8]);assert.equal(exact.timing,'camera_clock');
assert.throws(()=>evidenceSelection(motif,{...source,part:'leg_l'}));
assert.throws(()=>evidenceSelection(motif,{...source,samples:[0,0,12,18]}));
assert.throws(()=>evidenceSelection(motif,{...source,musicTimes:[14,15.5,16,17]}));
// Bundle the real browser entry: detects broken imports while keeping UI/browser APIs unexecuted.
esbuild.buildSync({entryPoints:['../server/app/static/display/main.js'],bundle:true,write:false,format:'esm',external:['/static/*','https://*']});
console.log('PASS: evidence source-time conversion, invalid bounds and display module integration');
assert.deepEqual(Array.from(exact.range),[5,7.300000000000001]);
assert.equal(exact.sampleTimes.length,24);
assert.throws(()=>evidenceSelection({...motif,recordingAnalysis:{motionWindows:[window,window]}},source),/ambiguous/);
const phaseCode=esbuild.buildSync({entryPoints:['../server/app/static/display/paired-video.js'],bundle:true,write:false,format:'cjs',platform:'node'}).outputFiles[0].text;
const phaseScope={module:{exports:{}},exports:{}};phaseScope.exports=phaseScope.module.exports;vm.runInNewContext(phaseCode,phaseScope);
const {phaseTime}=phaseScope.module.exports;
const regular=Array.from({length:24},(_,i)=>2*i/23);
assert.equal(phaseTime(regular,0),0);assert.equal(phaseTime(regular,4),2);assert.equal(phaseTime(regular,2),1);
const uneven=Array.from({length:24},(_,i)=>(i/23)**2*3);
for(let i=0;i<24;i++)assert.ok(Math.abs(phaseTime(uneven,i/23*4)-uneven[i])<1e-9,'paired video preserves the recorded sample correspondence');
console.log('PASS: complete clip range, ambiguous-source rejection and nonuniform sample-to-video phase mapping');
// A clip originally recorded at song 14–18s can be moved to timeline 42–46s.
// Its camera speed must not be applied again to already-normalized song coordinates.
const clockCode=esbuild.buildSync({entryPoints:['../server/app/static/display/evidence-time.js'],bundle:true,write:false,format:'cjs',platform:'node'}).outputFiles[0].text;
const clockScope={module:{exports:{}},exports:{}};clockScope.exports=clockScope.module.exports;vm.runInNewContext(clockCode,clockScope);
const {songTimelineTime,songRange,songPair,evidenceSeconds}=clockScope.module.exports;
const moved={musicStart:14,musicEnd:18,timelineStart:42,timelineEnd:46,videoRate:.5};
assert.equal(songTimelineTime(moved,15.25),43.25);
assert.equal(songTimelineTime({...moved,videoRate:1.5},15.25),43.25);
assert.equal(songRange(moved),'00:42.00–00:46.00');
assert.equal(songRange(moved,true),'00:14.00–00:18.00');
assert.equal(songTimelineTime(moved,19),null);
assert.equal(songTimelineTime({},15),null);
assert.equal(songPair(moved,{timelineStart:60,timelineEnd:64}),'00:42.00–00:46.00 ↔ 01:00.00–01:04.00');
console.log('PASS: source-song to edited timeline times; recording speed is not applied twice');

assert.equal(evidenceSeconds(59.999), '01:00.00');
assert.equal(evidenceSeconds(NaN), 'Unavailable');
assert.equal(evidenceSeconds(3601.25), '60:01.25');
