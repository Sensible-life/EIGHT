const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');
const { analysisOverview } = load('src/features/analysis/overview.ts');
const { emptyTotals } = load('src/tracking/usage.ts');
const { emptyMoves } = load('src/tracking/moves.ts');
const empty = analysisOverview([]);
assert.equal(empty.bodyAvailable, false);
assert.equal(empty.bodyPercent('arm_l'), null);
assert.equal(empty.music.length, 0);
assert.equal(empty.leadingMovement, null);
assert.equal(empty.movesAvailable, false);
const totals = emptyTotals();
totals.frames = 1000;
for (const part of Object.keys(totals.observed)) totals.observed[part] = 1000;
Object.assign(totals.score, { arm_l: 53, arm_r: 62, torso: 41, leg_l: 54, leg_r: 37 });
totals.levels.mid = 1000;
const moves = emptyMoves();
moves.reach.l.up = 4; moves.reach.r.side = 2;
moves.turnHalves = 8; moves.circle.l = 3;
moves.lift.l.big = 2; moves.travel.r = 1;
const session = {
  id: 's1', projectId: 'p1', startedAt: 1, listened: 60,
  layerSeconds: { bass: 60, guitar: 40, vocals: 30, drums: 20, piano: 10 },
  tracking: { version: 1, trackedMs: 60000, totals, moves },
};
const overview = analysisOverview([session]);
assert.equal(overview.upperLead, 'arm_r');
assert.equal(overview.legLead, 'leg_l');
assert.equal(Object.values(overview.percents).reduce((a,b) => a + (b ?? 0), 0), 100);
assert.equal(overview.music[0].stem, 'bass');
assert.equal(overview.music[3].stem, 'etc');
assert.ok(Math.abs(overview.music.reduce((sum,slice) => sum + slice.share, 0) - 1) < 1e-10);
assert.equal(overview.music[3].share, 30 / 160, 'small layers retain their listening-time share');
assert.equal(overview.leadingMovement.key, 'reach');
assert.equal(overview.leadingMovement.count, 6);
assert.equal(overview.movements.find(row => row.key === 'turn').count, 4, 'half-turn counter converts to full turns');
assert.equal(overview.movements.some(row => row.key === 'wave' || row.key === 'bounce'), false, 'unmeasured movement types are not invented');
assert.equal(analysisOverview([{...session, tracking: {...session.tracking, trackedMs: 1000}}]).bodyAvailable, false, 'keep the existing minimum tracking duration');
const before = JSON.stringify(session);
analysisOverview([session]);
assert.equal(JSON.stringify(session), before, 'presentation does not mutate stored analysis');
const studio = analysisOverview([], { source:'imported', body:{leftWrist:.2,rightWrist:.3,leftAnkle:.1,rightAnkle:.25,hip:.15} });
assert.equal(studio.bodyPercent('head'), null, 'a joint absent from studio data remains unmeasured');
assert.equal(studio.upperLead, 'arm_r');
console.log('PASS: Analysis dashboard binds real body shares, layer time and measured movement counts, preserving missing data, thresholds and saved records');

// A selected project's current edit is authoritative, even with historical session totals.
const motif = { id:'video', projectId:'p1', video:'file:///take.mp4', start:10, end:14,
  recordingAnalysis:{events:[], samples:[
    {recording:true,position:10.5,parts:{arm_l:3,arm_r:1}},
    {recording:true,position:12.5,parts:{leg_l:8,leg_r:2}},
  ]}};
const source = {projectId:'p1',motifs:[motif],clips:[{id:'clip',motifId:'video',start:40,sourceStart:0,duration:1}]};
const timeline = analysisOverview([session], undefined, source);
assert.equal(timeline.bodyPercent('arm_l'),75);
assert.equal(timeline.bodyPercent('leg_l'),null);
assert.equal(timeline.bodyPercent('torso'),null);
assert.equal(timeline.movesAvailable,false,'whole-session movement counts cannot stand in for trimmed footage');
assert.equal(timeline.music.length,0,'missing per-take history cannot fall back to session listening');
const trimmed = analysisOverview([session], undefined, {...source,clips:[{...source.clips[0],sourceStart:2}]});
assert.equal(trimmed.bodyPercent('leg_l'),80);
assert.equal(trimmed.bodyPercent('arm_l'),null);
const deleted = analysisOverview([session], undefined, {...source,clips:[]});
assert.equal(deleted.bodyAvailable,false);
assert.equal(deleted.bodyPercent('arm_l'),null);
console.log('PASS: project timeline trim, move, removal and missing-data authority');

const oneLimb = analysisOverview([], undefined, {...source, motifs:[{...motif,recordingAnalysis:{events:[],samples:[{recording:true,position:10.5,parts:{leg_l:3}}]}}]});
assert.equal(oneLimb.legLead,null,'unseen right leg is unknown, not less active');

const undecided = analysisOverview([session], undefined, undefined, []);
assert.equal(undecided.layers.length, 0, 'enabled-layer time must not become motion attribution');
assert.equal(undecided.listeningLayers[0].stem, 'bass', 'keep listening as supporting information');
assert.equal(undecided.alignment.coverage, 0);
console.log('PASS: unavailable motion alignment never falls back to mixer listening time');

{
 const {layerAlignmentReport} = load('src/analysis/layerPresentation.ts');
 assert.equal(layerAlignmentReport([],0).status,'unavailable');
 assert.equal(layerAlignmentReport([],1).status,'pending');
 const unavailable={status:'unavailable',reason:'Layer onset analysis is unavailable',windows:[],clippedWindows:0};
 assert.match(layerAlignmentReport([unavailable]).reason,/updated server/);
 const row={part:'arm_l',start:0,end:2,confirmed:true,scores:[{stem:'drums'}]};
 const ready={status:'ready',windows:Array.from({length:20},(_,i)=>({...row,start:i*2,end:i*2+2})),clippedWindows:2};
 const report=layerAlignmentReport([ready]);
 assert.equal(report.summary.windowCount,20,'full timeline totals are independent of recent evidence truncation');
 assert.equal(report.summary.matched,40);
 assert.equal(report.summary.layers[0].share,1);
 assert.equal(report.summary.clippedWindows,2);
 const undecided=layerAlignmentReport([{...ready,windows:[{...row,confirmed:false}]}]);
 assert.match(undecided.reason,/Analyzed 1/);
 assert.equal(undecided.summary.layers.length,0);
}
console.log('PASS: visible pending/missing/undecided states and full-timeline summary');
