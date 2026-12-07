const assert = require('node:assert/strict');
const load = require('./load-ts.cjs');
const { musicState, musicDigest, createMusicLink } = load('src/projection/musicLink.ts');
// the module runs in its own vm context: compare contents, not prototypes
const plain = (v) => JSON.parse(JSON.stringify(v));

const layer = (volume, muted = false, solo = false) => ({ volume, muted, solo });
const A = { song: 'job_42', title: 'Midnight Run', playing: true, position: 84, duration: 220, master: 80, layers: [
  { stem: 'vocals', volume: 100, muted: false, solo: false },
  { stem: 'drums', volume: 120, muted: false, solo: true },
  { stem: 'bass', volume: 90, muted: true, solo: false }] };

// the same three examples the server (test_display_music.py) and the display (test-display-music.cjs) check
assert.equal(musicDigest(A), '66b8f484');
assert.equal(musicDigest({ ...A, title: '한밤의 달리기', layers: [A.layers[0]] }), '993c66fe');
assert.equal(musicDigest(null), 'd5a502e9');

const base = { song: 'job_42', title: 'Midnight Run', playing: true, position: 12.345, duration: 220.04, master: 0.8 };
const s = musicState({ ...base, mix: { vocals: layer(1.2), drums: layer(1.509, true), bass: layer(0.9, false, true) } });
assert.deepEqual(plain(s.layers), [
  { stem: 'vocals', volume: 120, muted: false, solo: false },
  { stem: 'drums', volume: 150, muted: true, solo: false },
  { stem: 'bass', volume: 90, muted: false, solo: true }]);
assert.equal(s.master, 80);
assert.equal(s.position, 12.3);
assert.equal(s.duration, 220);
assert.equal(musicState({ ...base, title: 'x'.repeat(120), mix: {} }).title.length, 100);
const many = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`s${i}`, layer(1)]));
assert.equal(musicState({ ...base, mix: many }).layers.length, 16, 'the server takes at most 16 layers');

// a cut must not split a character in two: half an emoji makes the digest throw inside the phone's timer
const cut = musicState({ ...base, title: 'x'.repeat(99) + '😀tail', mix: {} });
assert.equal(cut.title, 'x'.repeat(99) + '😀');
assert.doesNotThrow(() => createMusicLink().next(cut, 0));
// one odd saved layer or a not-yet-loaded player must not get the whole panel refused by the server
const odd = musicState({ ...base, position: NaN, duration: Infinity, master: NaN, mix: { a: { volume: NaN, muted: undefined, solo: 1 } } });
assert.deepEqual(plain(odd), { ...plain(base), title: 'Midnight Run', position: 0, duration: 0, master: 0, layers: [{ stem: 'a', volume: 0, muted: false, solo: true }] });
const long = musicState({ ...base, mix: { ['y'.repeat(300) + 'a']: layer(1), ['y'.repeat(300) + 'b']: layer(0.5), ['👩'.repeat(256)]: layer(1) } });
assert.deepEqual(plain(long.layers.map((l) => [...l.stem].length)), [255, 255], 'names cut to 255 characters, a name equal after the cut left out');

const link = createMusicLink();
const S2 = { ...A, layers: [{ ...A.layers[0], volume: 90 }, ...A.layers.slice(1)] };
assert.deepEqual(plain(link.next(A, 0)), [{ type: 'music', rev: 1, ...A }, { type: 'music_check', rev: 1, song: 'job_42', digest: '66b8f484' }]);
assert.deepEqual(plain(link.next({ ...A }, 250)), [], 'nothing changed: nothing to send');
assert.deepEqual(plain(link.next(A, 2000)), [{ type: 'music_check', rev: 1, song: 'job_42', digest: '66b8f484' }]);
assert.deepEqual(plain(link.next(S2, 2100)), [{ type: 'music', rev: 2, ...S2 }]);
link.resend();
assert.deepEqual(plain(link.next(S2, 2200)), [{ type: 'music', rev: 3, ...S2 }], 'asked again: send even when unchanged');
assert.deepEqual(plain(link.next(null, 2300)), [{ type: 'music', rev: 4, song: null }]);
assert.deepEqual(plain(link.next(null, 4300)), [{ type: 'music_check', rev: 4, song: null, digest: 'd5a502e9' }]);
console.log('PASS: music messages for the display, sent on change, checked every 2 s');
