const assert = require('node:assert/strict');
const { TakeReviewPlayback, takeVideoTime, takeMixAt } =
  require('./load-ts.cjs')('src/features/session/takeReview.ts');
const mix = {
  bass: { volume: 1, muted: false, solo: false },
  drums: { volume: 0.4, muted: false, solo: false },
};
const solo = { ...mix, bass: { volume: 0.5, muted: false, solo: true } };
const restore = {
  position: 60,
  rate: 1.25,
  loop: { start: 40, end: 70 },
  mix,
  master: 0.8,
};
const motif = {
  start: 20,
  end: 26,
  videoRate: 0.75,
  videoOffset: 2,
  mix,
  recordingAnalysis: {
    events: [
      { at: 100, position: 20, master: 0.6, mix },
      { at: 200, position: 23, master: 0.3, mix: solo },
    ],
  },
};
assert.equal(takeVideoTime(motif, 23), 6);
assert.equal(takeVideoTime({ ...motif, videoRate: 1.5 }, 23), 4);
assert.equal(takeMixAt(motif, 22, restore).master, 0.6);
assert.equal(takeMixAt(motif, 24, restore).mix.bass.solo, true);
const calls = [];
const audio = {
  position: 60,
  playing: true,
  duration: 120,
  playbackRate: 1.25,
  stems: ['bass', 'drums'],
  async pause() {
    this.playing = false;
    calls.push('pause');
  },
  async play() {
    this.playing = true;
    calls.push('play');
  },
  async seek(t) {
    this.position = t;
    calls.push(['seek', t]);
  },
  async setPlaybackRate(r) {
    this.playbackRate = r;
  },
  async setLoop(l) {
    this.loop = l;
  },
  setGain(s, v) {
    this.gains ??= {};
    this.gains[s] = v;
  },
  setMaster(v) {
    this.master = v;
  },
};
(async () => {
  const review = new TakeReviewPlayback(audio, motif, restore);
  await review.prepare();
  assert.equal(audio.position, 20);
  assert.equal(audio.loop, null);
  assert.equal(audio.playbackRate, 0.75);
  assert.equal(audio.playing, false);
  await review.play();
  audio.position = 24;
  review.applyMix();
  assert.equal(audio.gains.drums, 0);
  assert.equal(audio.master, 0.3);
  const seeks = calls.filter((x) => Array.isArray(x)).length;
  for (let i = 0; i < 100; i++) review.applyMix();
  assert.equal(
    calls.filter((x) => Array.isArray(x)).length,
    seeks,
    'mix updates never re-seek audio',
  );
  await review.pause();
  await review.seek(2);
  assert.equal(audio.position, 21.5);
  assert.equal(review.videoTime, 4);
  assert.equal(audio.playing, false);
  audio.position = 0;
  await review.play();
  assert.equal(
    audio.position,
    20,
    'natural end reset replays the correct segment',
  );
  await review.close();
  assert.equal(audio.position, 60);
  assert.equal(audio.playbackRate, 1.25);
  assert.deepEqual(audio.loop, restore.loop);
  assert.equal(audio.gains.drums, 0.4);
  assert.equal(audio.master, 0.8);
  assert.equal(audio.playing, false);
  await review.play();
  assert.equal(
    audio.playing,
    false,
    'late play cannot restart a closed review',
  );
  const pending = new TakeReviewPlayback(audio, motif, restore);
  const prepare = pending.prepare();
  const close = pending.close();
  await Promise.all([prepare, close]);
  assert.equal(audio.position, 60);
  console.log(
    'PASS review: source offset, slow/fast rates, recorded layer changes, audio clock stability, seek/pause/replay, restoration and close races',
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
