// The character reads its suggestion aloud (voice.js): the sound is fetched when a suggestion arrives and plays when
// its bubble shows, once per suggestion; a late sound for an older suggestion never plays, and a failure stays quiet.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const load = (file) =>
  import(`data:text/javascript;base64,${Buffer.from(fs.readFileSync(`../server/app/static/display/${file}`, 'utf8')).toString('base64')}`);
const unhandled = [];
process.on('unhandledRejection', (e) => unhandled.push(e));
const tick = () => new Promise((r) => setImmediate(r));
(async () => {
  const { createVoice } = await load('voice.js');

  // fakes: a request resolved by hand, an <audio> that counts play/pause, a localStorage
  function rig({ saved = null, plays = [] } = {}) {
    const requests = [],
      audios = [],
      released = [],
      writes = [];
    const store = new Map(saved === null ? [] : [['eight.voice', saved]]);
    const storage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => {
        writes.push([k, v]);
        store.set(k, v);
      },
    };
    const request = (id, text) =>
      new Promise((resolve, reject) => requests.push({ id, text, resolve, reject }));
    const makeAudio = (url) => {
      const audio = {
        url,
        played: 0,
        paused: 0,
        onended: null,
        play() {
          // each play() takes the next outcome ('ok' | an Error to reject with), as a browser decides per call
          const outcome = plays.length ? plays.shift() : 'ok';
          audio.played++;
          return outcome === 'ok' ? Promise.resolve() : Promise.reject(outcome);
        },
        pause() {
          audio.paused++;
        },
      };
      audios.push(audio);
      return audio;
    };
    const voice = createVoice({ request, makeAudio, storage, release: (url) => released.push(url) });
    return { voice, requests, audios, released, writes, store };
  }
  const httpError = (status, message) => Object.assign(new Error(message), { status });

  // on by default; '0' saved: off, nothing fetched
  {
    const { voice } = rig();
    assert.equal(voice.enabled(), true, 'on by default');
    assert.equal(voice.status(), 'ready');
  }
  {
    const { voice, requests, audios } = rig({ saved: '0' });
    assert.equal(voice.enabled(), false, "'0' saved: off");
    voice.prepare('a', 'Hi');
    voice.play('a');
    await tick();
    assert.equal(requests.length, 0, 'off: no request');
    assert.equal(audios.length, 0);
    assert.equal(voice.status(), 'off');
  }
  {
    const { voice } = rig({ saved: '1' });
    assert.equal(voice.enabled(), true, "'1' saved: on");
  }

  // prepared, arrived, then shown: one request, one play; shown again: still one play
  {
    const { voice, requests, audios } = rig();
    voice.prepare('a', 'Hi');
    assert.equal(requests.length, 1);
    assert.deepEqual([requests[0].id, requests[0].text], ['a', 'Hi']);
    assert.equal(voice.status(), 'loading');
    requests[0].resolve('blob:a');
    await tick();
    assert.equal(audios.length, 0, 'arrived but not shown yet: silent');
    assert.equal(voice.status(), 'ready');
    voice.play('b');
    await tick();
    assert.equal(audios.length, 0, "another suggestion's bubble: silent");
    voice.play('a');
    await tick();
    assert.equal(audios.length, 1);
    assert.equal(audios[0].url, 'blob:a');
    assert.equal(audios[0].played, 1);
    assert.equal(voice.status(), 'speaking');
    voice.play('a');
    voice.prepare('a', 'Hi');
    voice.play('a');
    await tick();
    assert.equal(requests.length, 1, 'the same suggestion again: no new request');
    assert.equal(audios.length, 1, 'shown again: not read again');
    assert.equal(audios[0].played, 1);
    voice.play('zzz');
    await tick();
    assert.equal(audios.length, 1, 'another id: nothing');
  }

  // shown before the sound arrived: it plays once it arrives
  {
    const { voice, requests, audios } = rig();
    voice.prepare('a', 'Hi');
    voice.play('a');
    await tick();
    assert.equal(audios.length, 0);
    assert.equal(voice.status(), 'loading');
    requests[0].resolve('blob:a');
    await tick();
    assert.equal(audios.length, 1);
    assert.equal(audios[0].played, 1);
    assert.equal(voice.status(), 'speaking');
  }

  // a newer suggestion before the older sound arrived: the older sound never plays and its URL is released
  {
    const { voice, requests, audios, released } = rig();
    voice.prepare('a', 'Hi');
    voice.prepare('b', 'Bye');
    voice.play('b');
    assert.equal(requests.length, 2);
    requests[1].resolve('blob:b');
    await tick();
    assert.deepEqual(
      audios.map((a) => a.url),
      ['blob:b'],
    );
    assert.equal(audios[0].played, 1);
    requests[0].resolve('blob:a');
    await tick();
    assert.ok(!audios.some((a) => a.url === 'blob:a'), "a's sound is never made");
    assert.deepEqual(released, ['blob:a'], "a's URL is released");
    voice.play('a');
    await tick();
    assert.equal(audios.length, 1, 'the old id: nothing');
  }

  // stop: the playing sound pauses; showing the same suggestion later does not read it again
  {
    const { voice, requests, audios, released } = rig();
    voice.prepare('a', 'Hi');
    voice.play('a');
    requests[0].resolve('blob:a');
    await tick();
    assert.equal(audios[0].played, 1);
    voice.stop();
    assert.equal(audios[0].paused, 1, 'paused');
    assert.deepEqual(released, ['blob:a'], 'its URL released');
    assert.equal(voice.status(), 'ready');
    voice.play('a');
    await tick();
    assert.equal(audios.length, 1, 'stopped: not read again');
    assert.equal(audios[0].played, 1);
    voice.stop(); // nothing current: harmless
    assert.equal(audios[0].paused, 1);
  }

  // the same id and text twice: one request; the same id with other words: a second request
  {
    const { voice, requests, audios, released } = rig();
    voice.prepare('a', 'Hi');
    voice.prepare('a', 'Hi');
    assert.equal(requests.length, 1);
    voice.prepare('a', 'Hello');
    assert.equal(requests.length, 2);
    assert.equal(requests[1].text, 'Hello');
    voice.play('a');
    requests[0].resolve('blob:hi');
    requests[1].resolve('blob:hello');
    await tick();
    assert.deepEqual(
      audios.map((a) => a.url),
      ['blob:hello'],
      'only the new words are read',
    );
    assert.deepEqual(released, ['blob:hi']);
    // nothing to read: no request
    voice.prepare('', 'Hi');
    voice.prepare('c', '');
    voice.prepare(null, null);
    assert.equal(requests.length, 2);
  }

  // the server could not read it: a status, never an exception or an unhandled rejection
  {
    const { voice, requests, audios } = rig();
    voice.prepare('a', 'Hi');
    voice.play('a');
    requests[0].reject(httpError(503, 'voice not configured'));
    await tick();
    assert.equal(voice.status(), 'not configured');
    assert.equal(audios.length, 0);
    voice.play('a');
    await tick();
    assert.equal(audios.length, 0, 'failed: nothing to play');
  }
  {
    const { voice, requests, audios } = rig();
    voice.prepare('a', 'Hi');
    requests[0].reject(httpError(503, 'voice unavailable'));
    await tick();
    assert.equal(voice.status(), 'error');
    // the next suggestion is read: the fault is over
    voice.prepare('b', 'Bye');
    voice.play('b');
    requests[1].resolve('blob:b');
    await tick();
    assert.equal(audios[0].played, 1);
    audios[0].onended();
    assert.equal(voice.status(), 'ready', 'a sound played: the error is cleared');
  }
  {
    const { voice, requests } = rig();
    voice.prepare('a', 'Hi');
    requests[0].reject(httpError(500, 'boom'));
    await tick();
    assert.equal(voice.status(), 'error', 'any other failure: error');
  }
  for (const status of [409, 429]) {
    const { voice, requests } = rig();
    voice.prepare('a', 'Hi');
    voice.play('a');
    requests[0].reject(httpError(status, 'not now'));
    await tick();
    assert.equal(voice.status(), 'ready', `${status}: quiet, not a fault`);
  }
  {
    // a failure for a suggestion that is no longer current: not reported
    const { voice, requests } = rig();
    voice.prepare('a', 'Hi');
    voice.prepare('b', 'Bye');
    requests[0].reject(httpError(503, 'voice unavailable'));
    await tick();
    assert.equal(voice.status(), 'loading', "an old suggestion's failure is ignored");
  }

  // the browser would not start the sound yet (autoplay): blocked until the first click or key
  {
    const blockedError = Object.assign(new Error('play() needs a user gesture'), { name: 'NotAllowedError' });
    const { voice, requests, audios } = rig({ plays: [blockedError] });
    voice.unlock(); // nothing waiting: harmless
    voice.prepare('a', 'Hi');
    voice.play('a');
    requests[0].resolve('blob:a');
    await tick();
    assert.equal(audios.length, 1);
    assert.ok(voice.status().startsWith('blocked'), `blocked: ${voice.status()}`);
    voice.unlock();
    await tick();
    assert.equal(audios.length, 1, 'unlocked: the same <audio> is played again, not a new one');
    assert.equal(audios[0].url, 'blob:a');
    assert.equal(audios[0].played, 2);
    assert.equal(voice.status(), 'speaking');
    assert.equal(typeof audios[0].onended, 'function');
    audios[0].onended();
    assert.equal(voice.status(), 'ready', 'finished');
    voice.unlock();
    voice.play('a');
    await tick();
    assert.deepEqual([audios.length, audios[0].played], [1, 2], 'finished: not read again');
  }
  {
    // blocked, then the bubble closed: a click later does not read it
    const blockedError = Object.assign(new Error('no'), { name: 'NotAllowedError' });
    const { voice, requests, audios } = rig({ plays: [blockedError] });
    voice.prepare('a', 'Hi');
    voice.play('a');
    requests[0].resolve('blob:a');
    await tick();
    voice.stop();
    assert.equal(voice.status(), 'ready');
    voice.unlock();
    await tick();
    assert.equal(audios.length, 1, 'closed: a click does not read it');
  }

  // the chip: off pauses the sound and is remembered; on is remembered too
  {
    const { voice, requests, audios, released, writes, store } = rig();
    voice.prepare('a', 'Hi');
    voice.play('a');
    requests[0].resolve('blob:a');
    await tick();
    voice.setEnabled(false);
    assert.equal(audios[0].paused, 1, 'off: paused');
    assert.deepEqual(released, ['blob:a']);
    assert.deepEqual(writes.at(-1), ['eight.voice', '0']);
    assert.equal(voice.enabled(), false);
    assert.equal(voice.status(), 'off');
    voice.prepare('b', 'Bye');
    voice.play('b');
    assert.equal(requests.length, 1, 'off: no request');
    voice.setEnabled(true);
    assert.deepEqual(writes.at(-1), ['eight.voice', '1']);
    assert.equal(store.get('eight.voice'), '1');
    assert.equal(voice.enabled(), true);
    assert.equal(voice.status(), 'ready');
  }
  {
    // turned off while the sound is still on its way: it is released, never played
    const { voice, requests, audios, released } = rig();
    voice.prepare('a', 'Hi');
    voice.play('a');
    voice.setEnabled(false);
    requests[0].resolve('blob:a');
    await tick();
    assert.equal(audios.length, 0);
    assert.deepEqual(released, ['blob:a']);
  }
  {
    // a storage that throws (private mode): still works, on by default
    const throwing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    const voice = createVoice({ request: () => new Promise(() => {}), makeAudio: () => ({}), storage: throwing, release: () => {} });
    assert.equal(voice.enabled(), true);
    voice.setEnabled(false);
    assert.equal(voice.enabled(), false);
  }

  await tick();
  assert.deepEqual(unhandled, [], 'no unhandled rejections');
  console.log('PASS: the suggestion is read once when its bubble shows; late, stopped, failed or blocked sounds stay quiet');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
