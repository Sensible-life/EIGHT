const assert = require('node:assert/strict');
const { missionStatus } = require('./load-ts.cjs')('src/features/missions/missionCatalog.ts');
const now = new Date(2026, 11, 7);
const sessions = [
  { id: 'current', missionId: 'solo', missionWeek: '2026-12-07', startedAt: now.getTime() },
  { id: 'previous', missionId: 'solo', missionWeek: '2026-11-30', startedAt: new Date(2026, 10, 30).getTime() },
  { id: 'other', missionId: 'tempo', missionWeek: '2026-12-07', startedAt: now.getTime() },
];
const motifs = [
  { id: 'one', sessionId: 'current', video: 'file://one.mp4' },
  { id: 'no-video', sessionId: 'current' },
  { id: 'old', sessionId: 'previous', video: 'file://old.mp4' },
  { id: 'different', sessionId: 'other', video: 'file://other.mp4' },
];
assert.equal(missionStatus(['solo'], sessions, motifs, 'week', now).saved, 1);
assert.equal(missionStatus(['solo'], sessions, motifs, 'month', now).saved, 1);
assert.equal(missionStatus(['cold'], sessions, motifs, 'week', now).started, false);
assert.equal(missionStatus(['solo'], sessions, motifs.filter(m => m.id !== 'one'), 'week', now).saved, 0);
assert.equal(missionStatus(['solo'], sessions, [], 'week', now).active.id, 'current');
console.log('PASS mission progress: only saved videos, correct mission and period, removal updates progress');
