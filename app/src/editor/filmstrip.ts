import { File, Paths } from 'expo-file-system';
import { fetch as uploadFetch } from 'expo/fetch';
import { Platform } from 'react-native';
import { deleteMedia, resolveMedia, saveMedia } from '../storage/media';
import type { Filmstrip } from './timelineView';

/** Thumbnail sheet layout as the server sends it (server/app/filmstrip.py), without the image. */
export type StripLayout = Omit<Filmstrip, 'uri'>;

function layout(value: any): StripLayout | null {
  const ints = ['columns', 'count', 'tileWidth', 'tileHeight'] as const;
  if (!value || !(value.interval > 0 && value.interval <= 600)) return null;
  if (ints.some(key => !Number.isInteger(value[key]) || value[key] <= 0 || value[key] > 1024)) return null;
  return { columns: value.columns, count: value.count, interval: value.interval, tileWidth: value.tileWidth, tileHeight: value.tileHeight };
}

/** Keep a recorded take's thumbnails (served next to its video) on this device. */
export async function storeRemoteStrip(strip: StripLayout & { url: string }): Promise<Filmstrip> {
  const fields = layout(strip);
  if (!fields) throw new Error('Invalid thumbnail layout.');
  return { ...fields, uri: await saveMedia(strip.url, '.jpg') };
}

function bytes(base64: string): Uint8Array {
  const text = atob(base64), out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}

/** Ask the server to make thumbnails of a video stored on this device (imported videos). */
export async function createFilmstrip(server: string, video: string): Promise<Filmstrip> {
  const form = new FormData();
  if (Platform.OS === 'web') {
    const media = await resolveMedia(video);
    try {
      const response = await fetch(media.uri);
      if (!response.ok) throw new Error('Could not read the video.');
      form.append('video', await response.blob(), 'video.mp4');
    } finally { media.release(); }
  } else form.append('video', new File(video));
  const response = await uploadFetch(`${server.trim().replace(/\/+$/, '')}/choreography/filmstrip`, { method: 'POST', body: form });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : `Thumbnails failed (${response.status}).`);
  const fields = layout(body);
  if (!fields || typeof body.image !== 'string') throw new Error('The server sent no thumbnails.');
  const image = bytes(body.image);
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([image as BlobPart], { type: 'image/jpeg' }));
    try { return { ...fields, uri: await saveMedia(url, '.jpg') }; } finally { URL.revokeObjectURL(url); }
  }
  const temp = new File(Paths.cache, `strip-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`);
  try {
    temp.write(image);
    return { ...fields, uri: await saveMedia(temp.uri, '.jpg') };
  } finally { if (temp.exists) temp.delete(); }
}

/** Remove a video's files from this device: the video and its thumbnails. */
export async function deleteVideoMedia(motif: { video?: string; strip?: Filmstrip }) {
  await Promise.all([motif.video, motif.strip?.uri].filter((uri): uri is string => !!uri).map(uri => deleteMedia(uri).catch(() => {})));
}
