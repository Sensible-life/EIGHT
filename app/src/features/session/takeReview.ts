import type { Motif } from '../../state/extras';
import type { Mix } from '../../audio/mix';
import { layerGain } from '../../audio/mix';

export type ReviewAudio = {
  position: number;
  playing: boolean;
  duration: number;
  playbackRate: number;
  stems: string[];
  pause(): Promise<void> | void;
  play(position?: number): Promise<void>;
  seek(position: number): Promise<void>;
  setPlaybackRate(rate: number): Promise<void>;
  setLoop(loop: { start: number; end: number } | null): Promise<void>;
  setMaster(value: number): void;
  setGain(stem: string, value: number): void;
};
export type PracticeRestore = {
  position: number;
  rate: number;
  loop: { start: number; end: number } | null;
  mix: Mix;
  master: number;
};
export function takeVideoTime(
  motif: Pick<Motif, 'start' | 'videoOffset' | 'videoRate'>,
  musicPosition: number,
) {
  const rate = motif.videoRate && motif.videoRate > 0 ? motif.videoRate : 1;
  return (
    Math.max(0, motif.videoOffset ?? 0) +
    Math.max(0, musicPosition - motif.start) / rate
  );
}
export function takeMixAt(
  motif: Motif,
  position: number,
  fallback: PracticeRestore,
) {
  const events = motif.recordingAnalysis?.events ?? [];
  let chosen = events[0];
  for (const event of events)
    if (event.position <= position + 0.02 && (!chosen || event.at >= chosen.at))
      chosen = event;
  return {
    mix: chosen?.mix ?? motif.mix ?? fallback.mix,
    master: chosen?.master ?? fallback.master,
  };
}
/** Exclusive, temporary ownership of the loaded mixer. Audio is never periodically re-seeked. */
export class TakeReviewPlayback {
  private chain = Promise.resolve();
  private closed = false;
  private restored = false;
  private gains = '';
  readonly start: number;
  readonly end: number;
  readonly rate: number;
  constructor(
    readonly audio: ReviewAudio,
    readonly motif: Motif,
    private readonly restore: PracticeRestore,
  ) {
    this.start = Math.max(0, motif.start);
    this.end = Math.min(audio.duration, motif.end);
    this.rate = Math.max(0.5, Math.min(1.5, motif.videoRate ?? 1));
  }
  private enqueue(task: () => Promise<void>) {
    const result = this.chain.then(task);
    this.chain = result.catch(() => {});
    return result;
  }
  prepare() {
    return this.enqueue(async () => {
      if (this.closed) return;
      if (!(this.end > this.start))
        throw new Error('This recording has no playable music range.');
      await this.audio.pause();
      await this.audio.setLoop(null);
      await this.audio.setPlaybackRate(this.rate);
      await this.audio.seek(this.start);
      this.applyMix();
    });
  }
  play() {
    return this.enqueue(async () => {
      if (this.closed) return;
      if (
        this.audio.position < this.start ||
        this.audio.position >= this.end - 0.02
      )
        await this.audio.seek(this.start);
      this.applyMix();
      if (!this.audio.playing) await this.audio.play();
    });
  }
  pause() {
    return this.enqueue(async () => {
      if (!this.closed) await this.audio.pause();
    });
  }
  seek(relativeSeconds: number) {
    return this.enqueue(async () => {
      if (this.closed || !Number.isFinite(relativeSeconds)) return;
      const wasPlaying = this.audio.playing;
      await this.audio.pause();
      await this.audio.seek(
        Math.max(
          this.start,
          Math.min(this.end, this.start + relativeSeconds * this.rate),
        ),
      );
      this.applyMix();
      if (wasPlaying && this.audio.position < this.end) await this.audio.play();
    });
  }
  get position() {
    return (
      Math.max(
        0,
        Math.min(this.end - this.start, this.audio.position - this.start),
      ) / this.rate
    );
  }
  get duration() {
    return (this.end - this.start) / this.rate;
  }
  get videoTime() {
    return takeVideoTime(this.motif, this.audio.position);
  }
  applyMix() {
    if (this.closed) return;
    const value = takeMixAt(this.motif, this.audio.position, this.restore);
    const key = JSON.stringify(value);
    if (key === this.gains) return;
    this.gains = key;
    this.audio.setMaster(value.master);
    for (const stem of this.audio.stems)
      this.audio.setGain(stem, layerGain(value.mix, stem));
  }
  close() {
    this.closed = true;
    return this.enqueue(async () => {
      if (this.restored) return;
      await this.audio.pause();
      await this.audio.setPlaybackRate(this.restore.rate);
      await this.audio.setLoop(this.restore.loop);
      this.audio.setMaster(this.restore.master);
      for (const stem of this.audio.stems)
        this.audio.setGain(stem, layerGain(this.restore.mix, stem));
      await this.audio.seek(this.restore.position);
      this.restored = true;
    });
  }
}
