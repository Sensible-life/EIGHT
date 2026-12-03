import type { Analysis } from '../api';
import { lastIndexAtOrBefore } from '../api';
import type { PlaybackSnapshot } from '../state/model';

export type PlaybackDebug = {
  version: 1; jobId: string; tempo: number | null; count: number | null; eight: number | null;
  master: number; mix: PlaybackSnapshot['mix']; layerSeconds: Record<string, number>;
  layerSound: PlaybackSnapshot['layerSound'] | null; listened: number;
  movementSamples: number; mixEvents: number;
};
export function playbackDebug(jobId: string, snapshot: PlaybackSnapshot, analysis: Analysis | null, position: number): PlaybackDebug {
  const index = analysis ? lastIndexAtOrBefore(analysis.beats, position, beat => beat.t) : -1;
  const beat = index >= 0 ? analysis?.beats[index] : null;
  return { version: 1, jobId, tempo: analysis?.tempo ?? null, count: beat?.count ?? null, eight: beat?.eight ?? null,
    master: snapshot.master, mix: snapshot.mix, layerSeconds: snapshot.layerSeconds,
    layerSound: snapshot.layerSound ?? null, listened: snapshot.listened,
    movementSamples: snapshot.movementSamples?.length ?? 0, mixEvents: snapshot.mixHistory?.length ?? 0 };
}
