import * as ImagePicker from 'expo-image-picker';
import { videoDuration } from '../../editor/videoDuration';
import { createFilmstrip } from '../../editor/filmstrip';
import { deleteMedia, saveMedia } from '../../storage/media';
import type { Extras } from '../../state/extras';

/**
 * Pick a video from the phone and keep a copy in the project. Returns the new video's id, or null if cancelled.
 * Thumbnails for the editor are requested from the server afterwards; the video works without them.
 */
export async function pickAndImportVideo({ projectId, videoCount, server, updateExtras }: {
  projectId: string;
  videoCount: number;
  server?: string;
  updateExtras: (fn: (e: Extras) => Extras) => void;
}): Promise<string | null> {
  if (videoCount >= 1000) throw new Error('The library has reached its 1,000 clip limit.');
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 1 });
  if (result.canceled) return null;
  const asset = result.assets[0];
  let stored: string | undefined;
  try {
    const duration = asset.duration && asset.duration > 0 ? asset.duration / 1000 : await videoDuration(asset.uri);
    if (!Number.isFinite(duration) || duration < 0.1 || duration > 86400)
      throw new Error('Video duration must be between 0.1 seconds and 24 hours.');
    const suffix = /\.[a-zA-Z0-9]{2,5}$/.exec(asset.fileName ?? '')?.[0] ?? '.mp4';
    stored = await saveMedia(asset.uri, suffix);
    const video = stored, id = `video-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    updateExtras((e) => ({
      ...e,
      motifs: [
        { id, projectId, name: asset.fileName?.replace(/\.[^.]+$/, '') || 'Imported video', createdAt: Date.now(), start: 0, end: duration, eightIndex: null, video },
        ...e.motifs,
      ],
    }));
    if (server)
      void createFilmstrip(server, video)
        .then((strip) => {
          let kept = false;
          updateExtras((e) => {
            kept = e.motifs.some((m) => m.id === id); // deleted meanwhile: drop the thumbnails
            return { ...e, motifs: e.motifs.map((m) => (m.id === id ? { ...m, strip } : m)) };
          });
          if (!kept) void deleteMedia(strip.uri).catch(() => {});
        })
        .catch(() => {});
    return id;
  } catch (error) {
    if (stored) await deleteMedia(stored).catch(() => {});
    throw error;
  }
}
