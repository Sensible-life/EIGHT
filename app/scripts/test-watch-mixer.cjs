const assert = require('node:assert/strict');
const { isWatchMixerCommand, applyWatchMixerCommands } = require('./load-ts.cjs')('src/audio/watchMixer.ts');
const session = 'active';
for (const command of [
  { session, stem: 'drums', percent: 0 },
  { session, stem: 'drums', percent: 150 },
  { session, stem: 'drums', delta: -10 },
  { session, stem: 'drums', delta: 10 },
]) assert.ok(isWatchMixerCommand(command, session));
for (const command of [
  null, { session: 'old', stem: 'drums', percent: 50 },
  { session, stem: 'drums', percent: 151 }, { session, stem: 'drums', percent: -1 },
  { session, stem: 'drums', percent: 50.5 }, { session, stem: 'drums', percent: NaN },
  { session, stem: '', percent: 50 }, { session, stem: 'drums', delta: 1 },
  { session, stem: 'drums', delta: 10, percent: 50 },
]) assert.equal(isWatchMixerCommand(command, session), false);
const original = { drums: { volume: 1, muted: true, solo: false }, bass: { volume: 1.5, muted: false, solo: true } };
const result = applyWatchMixerCommands(original, [
  { session, stem: 'drums', percent: 35 }, { session, stem: 'drums', delta: 10 },
  { session, stem: 'bass', delta: 10 }, { session, stem: 'missing', percent: 50 },
  { session, stem: '__proto__', percent: 50 },
]);
assert.equal(result.drums.volume, .45);
assert.equal(result.drums.muted, true);
assert.equal(result.bass.volume, 1.5);
assert.equal(result.bass.solo, true);
assert.equal(original.drums.volume, 1);
assert.equal(Object.hasOwn(result, '__proto__'), false);
console.log('PASS: watch slider and legacy button commands, bounds, sessions, order and mixer state');
const { applyWatchMasterCommands } = require('./load-ts.cjs')('src/audio/watchMixer.ts');
for (const command of [
  { session, stem: 'drums', muted: false }, { session, stem: 'bass', solo: true },
  { session, masterPercent: 0 }, { session, masterPercent: 100 },
]) assert.ok(isWatchMixerCommand(command, session));
for (const command of [
  { session, stem: 'drums', muted: 1 }, { session, stem: 'drums', solo: true, muted: false },
  { session, masterPercent: 101 }, { session, masterPercent: -1 },
  { session, masterPercent: 50, stem: 'drums' }, { session: 'old', masterPercent: 50 },
]) assert.equal(isWatchMixerCommand(command, session), false);
const controls = [
  { session, stem: 'drums', muted: false }, { session, stem: 'drums', solo: true },
  { session, stem: 'bass', solo: false }, { session, masterPercent: 23 },
  { session, masterPercent: 72 },
];
const changed = applyWatchMixerCommands(original, controls);
assert.equal(changed.drums.muted, false);
assert.equal(changed.drums.solo, true);
assert.equal(changed.bass.solo, false);
assert.equal(changed.drums.volume, 1);
assert.equal(applyWatchMasterCommands(.8, controls), .72);
assert.equal(applyWatchMixerCommands(original, [{ session, masterPercent: 0 }]), original);
assert.equal(original.drums.muted, true);
console.log('PASS: watch mute, solo and master controls');
const { isWatchTransportAction, isWatchReviewAction } = require('./load-ts.cjs')('src/audio/watchTransport.ts');
assert.ok(isWatchTransportAction('rate'));
for (const action of ['play', 'pause', 'save', 'discard', 'retake']) assert.ok(isWatchReviewAction(action));
for (const action of [null, 'delete', { action: 'save' }]) assert.equal(isWatchReviewAction(action), false);
console.log('PASS watch speed and review command validation');
const { isWatchReviewCommand } = require('./load-ts.cjs')('src/audio/watchTransport.ts');
const review = { session, takeId: 'current-take', reviewAction: 'retake' };
assert.equal(isWatchReviewCommand(review, session, 'current-take'), true);
assert.equal(isWatchReviewCommand(review, session, 'new-take'), false);
assert.equal(isWatchReviewCommand(review, 'new-session', 'current-take'), false);
assert.equal(isWatchReviewCommand({ session, reviewAction: 'save' }, session, undefined), false);
console.log('PASS stale and absent take review rejection');
const { isWatchTransportCommand } = require('./load-ts.cjs')('src/audio/watchTransport.ts');
for (const [action, value] of [['seek', 0], ['seek', 72.125], ['setRate', .5], ['setRate', 1.25], ['setRate', 1.5]]) {
  assert.ok(isWatchTransportCommand({session, transportAction: action, value}, session));
  assert.equal(isWatchTransportCommand({session: 'stale', transportAction: action, value}, session), false);
}
for (const [action, value] of [['seek', -1], ['seek', NaN], ['seek', Infinity], ['seek', '12'], ['setRate', .25], ['setRate', 2], ['setRate', undefined]])
  assert.equal(isWatchTransportCommand({session, transportAction: action, value}, session), false);
assert.ok(isWatchTransportCommand({session, transportAction: 'rate'}, session));
console.log('PASS absolute watch seek/rate values, legacy rate and session bounds');
