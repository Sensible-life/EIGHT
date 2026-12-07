// Repeated movement across the choreography timeline (src/analysis/timelineMotion.ts).
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');
const M = load('src/analysis/timelineMotion.ts');
const { replaceTimelineRange } = load('src/editor/timeline.ts');

// A four-count trajectory: a smooth shape scaled to unit amplitude (like RepetitionTracker windows).
const shape = (kind, phase = 0) => Array.from({ length: 24 }, (_, i) => {
  const u = i / 23, a = 2 * Math.PI * u + phase;
  return kind === 'wave' ? [Math.sin(a), Math.cos(a) - 1, Math.sin(2 * a) * .5, 0] : [u * 2 - 1 + 1, Math.sin(3 * a), 0, u];
});
const mirror = row => row.map((x, i) => (i % 2 === 0 ? -x : x));
const win = (part, musicStart, kind = 'wave', mirrored = false) => ({ part, start: musicStart, end: musicStart + 2, musicStart, musicEnd: musicStart + 2, amplitude: 1,
  initial: mirrored ? mirror([0, 0, 1, 1]) : [0, 0, 1, 1], points: mirrored ? shape(kind).map(mirror) : shape(kind) });
const motif = (id, start, end, recordedAt, windows) => ({ id, projectId: 'p', name: id, createdAt: recordedAt, recordedAt, start, end, eightIndex: null, video: `${id}.mp4`,
  recordingAnalysis: { startedAt: 0, endedAt: 1, events: [], samples: [], layerSeconds: {}, sound: { activeSeconds: {}, observedSeconds: {} }, motionWindows: windows } });
const clip = (id, motifId, start, duration, sourceStart = 0) => ({ id, motifId, start, sourceStart, duration });

// Three videos: A (old) has the wave at 0-2 s and 32-34 s, B has it at 64-66 s, C is the newest take with the wave at 96-98 s.
const A = motif('A', 0, 40, 100, [win('arm_l', 0), win('arm_l', 32), win('leg_l', 4, 'other')]);
const B = motif('B', 64, 72, 200, [win('arm_r', 64, 'wave', true), win('leg_l', 66, 'other')]); // the same wave with the right arm
const C = motif('C', 96, 100, 300, [win('arm_l', 96), win('leg_l', 98)]);
const motifs = [A, B, C];
const clips = [clip('a', 'A', 0, 40), clip('b', 'B', 64, 8), clip('c', 'C', 96, 4)];

{
  const placed = M.timelineMotionWindows(motifs, clips);
  assert.equal(placed.length, 7);
  const result = M.timelineRepetition(motifs, clips);
  assert.equal(result.status, 'ready');
  assert.equal(result.current.motifId, 'C', 'the newest recorded take is compared');
  const arms = result.groups.find(g => g.group === 'arms');
  assert.equal(arms.occurrences, 4, 'its own four count plus A twice and B once');
  assert.equal(arms.videos, 2);
  assert.ok(arms.matches.some(m => m.motifId === 'B' && m.mirrored), 'the other arm is compared mirrored');
  assert.ok(arms.matches.every(m => m.similarity >= .5));
  assert.ok(!result.groups.some(g => g.group === 'legs' && g.matches.some(m => m.motifId === 'C')), 'never compared with itself');
  assert.equal(result.candidate, true);
  assert.equal(result.reference.videos, 2);
}
// Only what is still on the timeline counts: trimming A and replacing its end removes two of its windows.
{
  let edited = [clip('a', 'A', 0, 30), clip('b', 'B', 64, 8), clip('c', 'C', 96, 4)]; // A's 32-34 window is trimmed away
  edited = replaceTimelineRange(edited, clip('x', 'X', 0, 1)); // a video without data covers A's first four counts partly
  const X = motif('X', 0, 1, 50, []);
  const result = M.timelineRepetition([...motifs, X], edited);
  const arms = result.groups.find(g => g.group === 'arms');
  assert.equal(arms.occurrences, 2, 'only B is left: a partly covered window is not a reference');
  assert.equal(result.candidate, false);
  assert.notEqual(result.revision, M.timelineRepetition(motifs, clips).revision, 'the reference version follows the timeline');
}
// A moved clip is compared where it plays now, not where it was recorded.
{
  const moved = [clip('a', 'A', 0, 40), clip('b', 'B', 92, 8), clip('c', 'C', 120, 4)]; // B now plays 92-100, C at 120
  const placed = M.timelineMotionWindows(motifs, moved);
  assert.equal(placed.find(w => w.motifId === 'B' && w.part === 'arm_r').timelineStart, 92);
  assert.equal(placed.find(w => w.motifId === 'B' && w.part === 'arm_r').musicStart, 64, 'source music is kept');
}
// Retaking the same music passage is not repetition; neither is a four count right next to it.
{
  const D = motif('D', 96, 100, 400, [win('arm_l', 96)]);
  const near = motif('E', 90, 94, 150, [win('arm_l', 90)]);
  const close = motif('F', 99, 103, 160, [win('arm_l', 99)]);
  const timeline = [clip('c', 'C', 96, 2), clip('d', 'D', 98, 2, 1), clip('e', 'E', 90, 4), clip('f', 'F', 100.5, 3, 1.5)];
  const placed = M.timelineMotionWindows([C, D, near, close], timeline);
  const d = placed.find(w => w.motifId === 'D');
  assert.equal(d, undefined, 'D starts 1 s into its source: its first four count is not complete');
  const cWin = placed.find(w => w.motifId === 'C' && w.part === 'arm_l');
  const eWin = placed.find(w => w.motifId === 'E');
  assert.equal(M.isDistant(cWin, eWin, 8), true, '6 s apart at 0.5 s per beat is 12 counts');
  assert.equal(M.isDistant(cWin, { ...eWin, timelineStart: 93 }, 8), false, 'less than an eight-count away');
  assert.equal(M.isDistant(cWin, { ...eWin, musicStart: 97, musicEnd: 99, timelineStart: 30 }, 8), false, 'same music material');
}
// No data: unavailable with a reason, never a zero score.
{
  const empty = M.timelineRepetition([motif('A', 0, 8, 1, [])], [clip('a', 'A', 0, 8)]);
  assert.equal(empty.status, 'unavailable'); assert.ok(empty.reason.length > 0); assert.equal(empty.candidate, false);
  const alone = M.timelineRepetition([C], [clip('c', 'C', 96, 4)]);
  assert.equal(alone.status, 'unavailable'); assert.match(alone.reason, /other video/);
  const legsOnly = M.timelineRepetition([A, motif('L', 50, 54, 900, [win('leg_r', 50, 'other')])], [clip('a', 'A', 0, 40), clip('l', 'L', 50, 4)]);
  assert.equal(legsOnly.groups.some(g => g.group === 'arms'), false, 'an unseen arm has no score at all');
}
// The async runner yields and drops stale results.
(async () => {
  const run = M.compareTimelineRepetition(M.timelineMotionWindows(motifs, clips), 'r1');
  let waits = 0;
  const done = await M.runTimelineRepetition(run, () => false, { sliceMs: 0, wait: async () => { waits++; } });
  assert.equal(done.status, 'ready'); assert.ok(waits > 0, 'spread over several slices');
  let stale = false;
  const dropped = await M.runTimelineRepetition(M.compareTimelineRepetition(M.timelineMotionWindows(motifs, clips), 'r2'), () => stale, { sliceMs: 0, wait: async () => { stale = true; } });
  assert.equal(dropped, null);
  console.log('PASS: timeline reference windows, newest take vs other videos, distance and same-music exclusion, trims/moves, unavailable reasons, sliced runner');
})().catch(error => { console.error(error); process.exit(1); });
// The same performed window placed twice is not two independent occurrences.
{
 const result=M.timelineRepetition([A,C],[clip('a1','A',0,2),clip('a2','A',40,2),clip('c','C',96,4)]);
 assert.equal(result.groups.find(g=>g.group==='arms').occurrences,2);
 assert.equal(result.candidate,false);
 assert.equal(result.groups[0].matches[0].comparedParts.length,1);
}
