// The phone's music layers as the right panel shows them (no DOM, no imports: node tests load this file alone).
// The digest matches server/app/display/music.py and app/src/projection/musicLink.ts.

/** FNV-1a (32-bit, UTF-8) of what the panel shows: song, title, master and each layer's volume, mute and solo. */
export function musicDigest(state) {
  const text = !state
    ? '\x1f\x1f0'
    : [state.song, state.title, String(state.master)].join('\x1f') +
      state.layers.map((l) => '\x1e' + [l.stem, String(l.volume), l.muted ? '1' : '0', l.solo ? '1' : '0'].join('\x1f')).join('');
  const bytes = unescape(encodeURIComponent(text));
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

/** One row per layer, in the phone's order. Heard as on the phone (audio/mix.ts layerGain): not muted, not
 * silenced by another layer's solo, and above 0 %. The bar is full at 150 %, the phone's slider maximum. */
export function layerRows(state) {
  const anySolo = state.layers.some((l) => l.solo);
  return state.layers.map((l) => ({
    stem: l.stem,
    volume: l.volume,
    fill: Math.min(l.volume, 150) / 150,
    muted: l.muted,
    solo: l.solo,
    audible: !l.muted && (!anySolo || l.solo) && l.volume > 0,
  }));
}

export const stemName = (stem, words) => words.stems?.[stem] ?? stem;

export const formatTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** "Midnight Run · 1:24 / 3:40 · Master 80%"; without the times while the song has no length yet. */
export function songLine(state, words) {
  const master = `${words.master} ${state.master}%`;
  return state.duration > 0
    ? `${state.title} · ${formatTime(state.position)} / ${formatTime(state.duration)} · ${master}`
    : `${state.title} · ${master}`;
}

/** Keeps the latest `music` from the room and answers each `music_check`: when this screen's copy differs from what
 * the phone sent, it asks the server for its copy again. */
export function createMusicReceiver({ send, onState, now = () => Date.now() }) {
  let held = null,
    rev = null,
    at = null,
    server = '—',
    local = 'waiting';
  return {
    receive(packet) {
      if (packet?.type === 'music') {
        const { type: _type, rev: r, ...state } = packet;
        held = state.song == null ? null : state;
        rev = r;
        at = now();
        onState(held);
        return true;
      }
      if (packet?.type === 'music_check') {
        server = packet.server ?? '—';
        const same = rev === packet.rev && musicDigest(held) === packet.digest;
        local = same ? 'ok' : 'resending';
        if (!same) send({ type: 'music_resend' });
        return true;
      }
      return false;
    },
    /** Forget everything (the display's own connection dropped); the server sends what it holds on reconnect. */
    reset() {
      held = rev = at = null;
      server = '—';
      local = 'waiting';
      onState(null);
    },
    state: () => held,
    status: () => ({ rev, ageS: at === null ? null : Math.round((now() - at) / 1000), server, local }),
  };
}

/** The demo page's layers (no phone): one muted, one above 100 %. */
export const DEMO_MUSIC = {
  song: 'demo',
  title: 'Midnight Run',
  playing: true,
  position: 84,
  duration: 220,
  master: 80,
  layers: [
    { stem: 'vocals', volume: 100, muted: false, solo: false },
    { stem: 'drums', volume: 120, muted: false, solo: false },
    { stem: 'bass', volume: 90, muted: true, solo: false },
    { stem: 'electric_guitar', volume: 60, muted: false, solo: false },
    { stem: 'synthesizer', volume: 80, muted: false, solo: false },
    { stem: 'strings', volume: 40, muted: false, solo: false },
    { stem: 'piano', volume: 100, muted: false, solo: false },
  ],
};
