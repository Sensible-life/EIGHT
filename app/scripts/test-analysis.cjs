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
