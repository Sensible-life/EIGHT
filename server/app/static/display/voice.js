// The character reads its suggestion aloud (the server makes the sound: display/speech.py, ElevenLabs). The sound is
// fetched as soon as a suggestion arrives, while the character is still flying in, and plays when the bubble shows:
// once per suggestion, stopped when the bubble closes or changes. A late sound for an older suggestion never plays.
// No imports, so a Node test can load it alone.
const KEY = 'eight.voice';

/** request(id, text) → Promise of an audio URL (rejects with an Error carrying `status`); makeAudio(url) → an <audio>. */
export function createVoice({
  request,
  makeAudio = (url) => new Audio(url),
  storage = globalThis.localStorage,
  release = (url) => globalThis.URL?.revokeObjectURL?.(url),
}) {
  let on = true;
  try {
    on = storage?.getItem(KEY) !== '0';
  } catch {}
  let current = null, // { id, text, url, audio, wanted, played }
    blocked = null, // a sound the browser would not start yet (autoplay): it plays on the first click or key
    problem = null; // 'not configured' | 'error', until a sound plays

  function drop() {
    if (!current) return;
    current.audio?.pause();
    if (current.url) release(current.url);
    current = blocked = null;
  }
  function start(item) {
    if (item !== current || item.played || !on) return;
    item.played = true;
    if (!item.audio) {
      // one <audio> per suggestion, kept for a retry after the browser blocked it
      item.audio = makeAudio(item.url);
      item.audio.onended = () => (item.ended = true);
      item.audio.onerror = () => {
        item.ended = true;
        if (current === item) problem = 'error';
      };
    }
    Promise.resolve(item.audio.play())
      .then(() => {
        problem = null;
        if (blocked === item) blocked = null;
      })
      .catch((error) => {
        if (item !== current) return;
        if (error?.name === 'NotAllowedError') {
          item.played = false;
          blocked = item;
        } else {
          item.ended = true;
          problem = 'error';
        }
      });
  }
  return {
    /** A suggestion is showing (or about to): fetch its sound. The same id and text again does nothing. */
    prepare(id, text) {
      if (!on || !id || !text) return;
      if (current?.id === id && current.text === text) return;
      drop();
      const item = (current = { id, text, url: null, audio: null, wanted: false, played: false, ended: false });
      request(id, text).then(
        (url) => {
          if (item !== current) return release(url);
          item.url = url;
          if (item.wanted) start(item);
        },
        (error) => {
          if (item !== current) return;
          item.failed = true;
          // 409 / 429: not the current suggestion any more, or read enough: stay quiet without calling it a fault
          if (error?.status === 503) problem = /configured/.test(error.message) ? 'not configured' : 'error';
          else if (error?.status !== 409 && error?.status !== 429) problem = 'error';
        },
      );
    },
    /** The bubble with this suggestion is on screen: play it (now, or as soon as it has arrived). */
    play(id) {
      if (!on || !current || current.id !== id) return;
      current.wanted = true;
      if (current.url) start(current);
    },
    /** The bubble closed or shows something else. */
    stop: drop,
    /** The first click or key on the page: the browser now allows sound. */
    unlock() {
      if (blocked && blocked === current) {
        blocked = null;
        start(current);
      }
    },
    setEnabled(value) {
      on = value;
      try {
        storage?.setItem(KEY, value ? '1' : '0');
      } catch {}
      if (!value) drop();
    },
    enabled: () => on,
    status() {
      if (!on) return 'off';
      if (blocked) return 'blocked (click once)';
      if (current?.played && !current.ended) return 'speaking';
      if (problem) return problem;
      if (current && !current.url && !current.failed) return 'loading';
      return 'ready';
    },
  };
}
