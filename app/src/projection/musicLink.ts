// The music layers for the display's right panel, sent over the display room's socket (ProjectionCard).
// `music` goes out when anything the panel shows changes; `music_check` every 2 s carries the rev and a digest of
// what was last sent, so the server and the display can see a lost or rejected message and ask again
// (`music_resend`). The digest matches server/app/display/music.py and server/app/static/display/music-data.js.
import type { Mix } from '../audio/mix';

export type MusicLayer = { stem: string; volume: number; muted: boolean; solo: boolean };
export type MusicState = {
  song: string; title: string; playing: boolean; position: number; duration: number; master: number; layers: MusicLayer[];
};
export type MusicOut =
  | { type: 'music'; rev: number; song: null }
  | ({ type: 'music'; rev: number } & MusicState)
  | { type: 'music_check'; rev: number; song: string | null; digest: string };

// A value that is not a finite number (a player not loaded yet, an odd saved layer) counts as `low`.
const clamp = (v: number, low: number, high: number) => (Number.isFinite(v) ? Math.max(low, Math.min(high, v)) : low);
const tenth = (v: number) => clamp(Math.round(v * 10) / 10, 0, 86400);
// Cut by characters, not UTF-16 units: half an emoji would make the digest (and the server) fail.
const cut = (text: string, n: number) => Array.from(text).slice(0, n).join('');

/** The panel's view of the player: whole percents (volume 0–150, master 0–100), times to 0.1 s, at most 16 layers,
 * titles up to 100 and layer names up to 255 characters (a name equal to an earlier one after the cut is left out). */
export function musicState(input: {
  song: string; title: string; playing: boolean; position: number; duration: number; master: number; mix: Mix;
}): MusicState {
  const layers: MusicLayer[] = [];
  for (const [name, layer] of Object.entries(input.mix)) {
    const stem = cut(name, 255);
    if (layers.length === 16 || layers.some(l => l.stem === stem)) continue;
    layers.push({ stem, volume: clamp(Math.round(layer.volume * 100), 0, 150), muted: !!layer.muted, solo: !!layer.solo });
  }
  return {
    song: input.song,
    title: cut(input.title, 100),
    playing: !!input.playing,
    position: tenth(input.position),
    duration: tenth(input.duration),
    master: clamp(Math.round(input.master * 100), 0, 100),
    layers,
  };
}

/** FNV-1a (32-bit, UTF-8) of what the panel shows; position, playing and the like are left out. */
export function musicDigest(state: MusicState | null): string {
  const text = !state
    ? '\x1f\x1f0'
    : [state.song, state.title, String(state.master)].join('\x1f') +
      state.layers.map(l => '\x1e' + [l.stem, String(l.volume), l.muted ? '1' : '0', l.solo ? '1' : '0'].join('\x1f')).join('');
  const bytes = unescape(encodeURIComponent(text)); // UTF-8, one char per byte (Hermes has no TextEncoder guarantee)
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

export function createMusicLink(): { next(state: MusicState | null, now: number): MusicOut[]; resend(): void } {
  let rev = 0, sent: string | undefined, sentState: MusicState | null = null, checkedAt = -Infinity, again = false;
  return {
    next(state, now) {
      const out: MusicOut[] = [];
      const key = JSON.stringify(state);
      if (key !== sent || again) {
        rev++;
        sent = key;
        sentState = state;
        again = false;
        out.push(state ? { type: 'music', rev, ...state } : { type: 'music', rev, song: null });
      }
      if (now - checkedAt >= 2000) {
        checkedAt = now;
        out.push({ type: 'music_check', rev, song: sentState?.song ?? null, digest: musicDigest(sentState) });
      }
      return out;
    },
    resend() {
      again = true;
    },
  };
}
