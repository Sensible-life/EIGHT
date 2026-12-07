const fs = require('node:fs');
const assert = require('node:assert/strict');
(async () => {
  const source = fs.readFileSync('../server/app/static/display/music-data.js', 'utf8');
  const { musicDigest, layerRows, stemName, formatTime, songLine, createMusicReceiver, DEMO_MUSIC } =
    await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

  const L = (stem, volume, muted = false, solo = false) => ({ stem, volume, muted, solo });
  const A = { song: 'job_42', title: 'Midnight Run', playing: true, position: 84, duration: 220, master: 80,
    layers: [L('vocals', 100), L('drums', 120, false, true), L('bass', 90, true)] };
  // the same three examples the server (test_display_music.py) and the phone (test-music-link.cjs) check
  assert.equal(musicDigest(A), '66b8f484');
  assert.equal(musicDigest({ ...A, title: '한밤의 달리기', layers: [A.layers[0]] }), '993c66fe');
  assert.equal(musicDigest(null), 'd5a502e9');

  const audible = (layers) => layerRows({ ...A, layers }).map((r) => r.audible);
  assert.deepEqual(audible(A.layers), [false, true, false], 'a solo silences the rest');
  assert.deepEqual(audible([L('a', 100, false, true), L('b', 100, false, true), L('c', 100)]), [true, true, false]);
  assert.deepEqual(audible([L('a', 100, true, true), L('b', 100)]), [false, false], 'a muted solo is still a solo');
  assert.deepEqual(audible([L('a', 100, true), L('b', 100, true)]), [false, false]);
  assert.deepEqual(audible([L('a', 0)]), [false], 'volume 0 is not heard (layerGain 0)');
  assert.equal(layerRows({ ...A, layers: [L('a', 150)] })[0].fill, 1);
  assert.equal(layerRows({ ...A, layers: [L('a', 75)] })[0].fill, 0.5);

  assert.equal(stemName('보컬', { stems: {} }), '보컬', 'an unknown layer keeps its own name');
  assert.equal(stemName('drums', { stems: { drums: 'Drums' } }), 'Drums');
  assert.equal(formatTime(84), '1:24');
  assert.equal(formatTime(0), '0:00');
  const words = { master: 'Master' };
  assert.equal(songLine(A, words), 'Midnight Run · 1:24 / 3:40 · Master 80%');
  assert.equal(songLine({ ...A, position: 0, duration: 0, playing: false }, words), 'Midnight Run · Master 80%',
    'a song still loading has no length yet');
  assert.equal(songLine(DEMO_MUSIC, words), 'Midnight Run · 1:24 / 3:40 · Master 80%');
  assert.equal(DEMO_MUSIC.layers.length, 7);
  assert.ok(DEMO_MUSIC.layers.some((l) => l.muted) && DEMO_MUSIC.layers.some((l) => l.volume > 100));

  const sent = [], states = [];
  const receiver = createMusicReceiver({ send: (m) => sent.push(m), onState: (s) => states.push(s), now: () => 5000 });
  assert.equal(receiver.receive({ type: 'music', rev: 1, ...A }), true);
  assert.deepEqual(states.at(-1), A);
  assert.deepEqual(receiver.state(), A);
  assert.equal(receiver.receive({ type: 'music_check', rev: 1, song: 'job_42', digest: '66b8f484', server: 'ok' }), true);
  assert.equal(sent.length, 0);
  assert.equal(receiver.status().local, 'ok');
  assert.equal(receiver.status().server, 'ok');
  assert.equal(receiver.status().rev, 1);
  receiver.receive({ type: 'music_check', rev: 1, song: 'job_42', digest: '00000000', server: 'behind' });
  assert.deepEqual(sent, [{ type: 'music_resend' }]);
  assert.equal(receiver.status().local, 'resending');
  receiver.receive({ type: 'music', rev: 0, song: null });
  assert.equal(receiver.state(), null);
  assert.equal(states.at(-1), null);
  assert.equal(receiver.receive({ active: true, cells: [] }), false, 'movement packets are not music');

  // the display's own connection dropped: whatever it held may be gone; the server refills it on reconnect if not
  receiver.receive({ type: 'music', rev: 2, ...A });
  receiver.reset();
  assert.equal(receiver.state(), null);
  assert.equal(states.at(-1), null);
  assert.deepEqual(receiver.status(), { rev: null, ageS: null, server: '—', local: 'waiting' });
  console.log('PASS: display music digest, rows, song line and the check against the phone');
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
