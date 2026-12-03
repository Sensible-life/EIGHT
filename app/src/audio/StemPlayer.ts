import { detectPulses, Pulse } from '../haptics/pattern';
import { AudioBuffer, AudioBufferSourceNode, AudioContext, AudioManager, GainNode } from 'react-native-audio-api';
import { layerAnalysisIdentity, readLayerAnalysis, writeLayerAnalysis, type LayerAnalysis } from './layerAnalysisCache';
import StemMixer, { sharedMixerRequired } from '../../modules/stem-mixer';

/**
 * 분리된 레이어의 재생·볼륨·반복과 파형/햅틱 분석을 연결한다.
 *
 * Android: 디스크 PCM → 공통 샘플 위치에서 레이어 믹싱 → 단일 배속/출력.
 * iOS/web: AudioContext buffer/file source 호환 경로.
 *
 * 호환 경로는 모든 소스를 같은 ctx 시각에 시작한다. 파일 준비 요청은
 * 직렬화하며, 재생 중 레이어 시각 차이로 전체를 자동 재시작하지 않는다.
 */
export type LoopRange = { start: number; end: number } | null;
type FileSource = NonNullable<ReturnType<AudioContext['context']['createFileSource']>>;
// Keep compact derived data only; decoded audio remains owned by each player.
const analysisCache = new Map<string, LayerAnalysis>();
const CACHE_LIMIT = 24;

export class StemPlayer {
  private ctx: AudioContext;
  private master: GainNode;
  private buffers: Record<string, AudioBuffer> = {};
  private gains: Record<string, GainNode> = {};
  private sources: AudioBufferSourceNode[] = [];
  private fileSources: Record<string, FileSource> = {};
  private fileOutputs: { disconnect: () => void }[] = [];
  private fileMode = false;
  private sharedMixerId: string | null = null;
  private sharedStems: string[] = [];
  private sharedError: string | null = null;
  private filePreparing = false;
  private fileCommandQueue: Promise<void> = Promise.resolve();
  private startCtxTime = 0;
  private startOffset = 0;
  private pausedAt = 0;
  private speed = 1;
  private loop: LoopRange = null;
  private disposed = false;
  private playGeneration = 0;
  private transportTimer: ReturnType<typeof setInterval> | null = null;
  private waveforms: Record<string, number[]> = {};
  private envelopes: Record<string, number[]> = {};
  playing = false;
  duration = 0;
  onEnded?: () => void;
  onError?: (error: Error) => void;

  constructor() {
    AudioManager.setAudioSessionOptions({ iosCategory: 'playback', iosMode: 'default', iosOptions: [] });
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
  }

  get stems() {
    if (this.sharedMixerId) return this.sharedStems;
    return Object.keys(this.fileMode ? this.fileSources : this.buffers);
  }
  get playbackRate() { return this.speed; }

  async setPlaybackRate(rate: number) {
    if (!Number.isFinite(rate) || rate < 0.5 || rate > 1.5) throw new Error('Playback speed must be between 0.5× and 1.5×.');
    if (rate === this.speed) return;
    if (this.sharedMixerId && StemMixer) {
      StemMixer.rate(this.sharedMixerId, rate);
      this.speed = rate;
      return;
    }
    const position = this.position;
    this.speed = rate;
    // A rate change must invalidate a pending seek too. Never change the rate
    // of live decoders one by one: pause the group first in play().
    if (this.playing || this.filePreparing) await this.play(position);
  }

  /** stem 파일들을 받아 디코드. onProgress(완료 수, 전체 수) */
  async load(files: Record<string, string>, onProgress?: (done: number, total: number) => void) {
    const entries = Object.entries(files);
    if (!entries.length) throw new Error("No layer files available to play.");
    if (this.disposed) throw new Error("The player has closed.");
    if (sharedMixerRequired && !StemMixer) throw new Error('Install the latest Android development APK to use the synchronized audio engine. Reloading JavaScript alone is not enough.');
    if (StemMixer && !entries.every(([, uri]) => uri.startsWith('file://'))) throw new Error('Download the project layers before playback. The synchronized mixer requires local files.');
    if (StemMixer && entries.every(([, uri]) => uri.startsWith('file://'))) {
      const opened = await StemMixer.open(files);
      if (this.disposed) { StemMixer.close(opened.id); return; }
      this.sharedMixerId = opened.id;
      this.sharedStems = entries.map(([name]) => name);
      this.duration = opened.duration;
      StemMixer.rate(opened.id, this.speed);
      onProgress?.(entries.length, entries.length);
      await this.loadStreamAnalysis(files);
      return;
    }
    const native = this.ctx.context;
    if (entries.length >= 5 && entries.every(([, uri]) => uri.startsWith('file://')) && typeof native?.createFileSource === 'function') {
      const sources: Record<string, FileSource> = {};
      try {
        for (const [name, uri] of entries) {
          const raw = native.createFileSource({ source: uri.replace(/^file:\/\//, ''), loop: false, volume: 1, playbackRate: this.speed, preservesPitch: true });
          if (!raw || !Number.isFinite(raw.duration) || raw.duration <= 0) throw new Error(`Could not open ${name}.`);
          sources[name] = raw;
          const gain = this.ctx.createGain(); gain.connect(this.master); this.gains[name] = gain;
          const audioContext = native as typeof native & { createMediaElementSource: (source: FileSource) => { connect: (destination: Parameters<FileSource['connect']>[0]) => void; disconnect: () => void } };
          const output = audioContext.createMediaElementSource(raw);
          output.connect((gain as unknown as { node: Parameters<FileSource['connect']>[0] }).node);
          this.fileOutputs.push(output);
          onProgress?.(Object.keys(sources).length, entries.length);
          await new Promise<void>(resolve => setTimeout(resolve, 0));
          if (this.disposed) throw new Error('The player has closed.');
        }
        const durations = Object.values(sources).map(source => source.duration);
        if (Math.max(...durations) - Math.min(...durations) > .15) throw new Error('Layer lengths differ. Select files separated from the same track.');
        this.fileSources = sources; this.fileMode = true; this.duration = Math.min(...durations);
        await this.loadStreamAnalysis(files);
        return;
      } catch (error) {
        for (const output of this.fileOutputs) { try { output.disconnect(); } catch {} }
        this.fileOutputs = [];
        for (const source of Object.values(sources)) { try { source.disconnect(); } catch {} }
        throw error;
      }
    }
    let done = 0;
    const buffers: Record<string, AudioBuffer> = {};
    // Decode sequentially to avoid holding several compressed files in memory at once.
    for (const [name, url] of entries) {
        const buf = await this.ctx.decodeAudioData(url);
        if (this.disposed) return;
        if (!Number.isFinite(buf.duration) || buf.duration <= 0) throw new Error(`${name}: audio file is empty.`);
        buffers[name] = buf;
        onProgress?.(++done, entries.length);
    }
    const durations = Object.values(buffers).map(b => b.duration);
    if (Math.max(...durations) - Math.min(...durations) > 0.15) {
      throw new Error("Layer lengths differ. Select files separated from the same track.");
    }
    this.buffers = buffers;
    for (const [name, buf] of Object.entries(buffers)) {
        const g = this.ctx.createGain();
        g.connect(this.master);
        this.gains[name] = g;
        const key = `${layerAnalysisIdentity(files[name], name)}:${buf.duration}:${buf.sampleRate}`;
        const cached = analysisCache.get(key) ?? readLayerAnalysis(files[name], name);
        if (cached) {
          analysisCache.delete(key); analysisCache.set(key, cached);
          this.envelopes[name] = cached.envelope; this.waveforms[name] = cached.waveform;
          if (cached.pulses) this.pulsePatterns[name === 'bass' ? 'bass' : 'kick'] = cached.pulses;
          continue;
        }
        const channel = buf.getChannelData(0);
        const pulses = name === 'bass' || name === 'drums' ? detectPulses(channel, buf.sampleRate, name === 'bass' ? 'bass' : 'kick') : undefined;
        if (pulses) this.pulsePatterns[name === 'bass' ? 'bass' : 'kick'] = pulses;
        // Compute meters once. Reading full native buffers on each UI tick is expensive.
        this.envelopes[name] = Array.from({ length: Math.ceil(buf.duration * 10) }, (_, i) => {
          const start = Math.floor(i * buf.sampleRate / 10);
          const end = Math.min(channel.length, Math.floor((i + 1) * buf.sampleRate / 10));
          let peak = 0;
          for (let n = start; n < end; n += 32) peak = Math.max(peak, Math.abs(channel[n]));
          return Math.min(1, peak);
        });
        this.waveforms[name] = Array.from({ length: 64 }, (_, i) => {
          const start = Math.floor(i * channel.length / 64);
          const end = Math.floor((i + 1) * channel.length / 64);
          const stride = Math.max(1, Math.floor((end - start) / 128));
          let peak = 0;
          for (let n = start; n < end; n += stride) peak = Math.max(peak, Math.abs(channel[n]));
          return peak;
        });
        analysisCache.set(key, { waveform: this.waveforms[name], envelope: this.envelopes[name], pulses });
        writeLayerAnalysis(files[name], name, { waveform: this.waveforms[name], envelope: this.envelopes[name], pulses });
        if (analysisCache.size > CACHE_LIMIT) analysisCache.delete(analysisCache.keys().next().value!);
    }
    this.duration = Math.min(...durations);
  }

  private async loadStreamAnalysis(files: Record<string, string>) {
    // Analyze only the tracks needed for haptics, one at a time; streaming sources stay on disk.
    for (const name of ['bass', 'drums']) {
      if (!files[name]) continue;
      const key = layerAnalysisIdentity(files[name], name);
      const existing = analysisCache.get(key) ?? readLayerAnalysis(files[name], name);
      if (existing) {
        analysisCache.set(key, existing);
        this.pulsePatterns[name === 'bass' ? 'bass' : 'kick'] = existing.pulses ?? [];
        this.waveforms[name] = existing.waveform; this.envelopes[name] = existing.envelope;
        continue;
      }
      let decoded: AudioBuffer;
      try { decoded = await this.ctx.decodeAudioData(files[name]); }
      catch { continue; } // The mixer remains usable if optional haptic analysis fails.
      if (this.disposed) throw new Error('The player has closed.');
      let cached = analysisCache.get(key);
      if (!cached) {
        const channel = decoded.getChannelData(0);
        const envelope = Array.from({ length: Math.ceil(decoded.duration * 10) }, (_, i) => {
          let peak = 0; const end = Math.min(channel.length, Math.floor((i + 1) * decoded.sampleRate / 10));
          for (let n = Math.floor(i * decoded.sampleRate / 10); n < end; n += 32) peak = Math.max(peak, Math.abs(channel[n]));
          return Math.min(1, peak);
        });
        const waveform = Array.from({ length: 64 }, (_, i) => {
          const start = Math.floor(i * channel.length / 64), end = Math.floor((i + 1) * channel.length / 64), stride = Math.max(1, Math.floor((end - start) / 128));
          let peak = 0; for (let n = start; n < end; n += stride) peak = Math.max(peak, Math.abs(channel[n])); return peak;
        });
        cached = { waveform, envelope, pulses: detectPulses(channel, decoded.sampleRate, name === 'bass' ? 'bass' : 'kick') };
        analysisCache.set(key, cached);
        writeLayerAnalysis(files[name], name, cached);
        if (analysisCache.size > CACHE_LIMIT) analysisCache.delete(analysisCache.keys().next().value!);
      }
      this.pulsePatterns[name === 'bass' ? 'bass' : 'kick'] = cached.pulses ?? [];
      this.waveforms[name] = cached.waveform; this.envelopes[name] = cached.envelope;
    }
  }

  private pulsePatterns: Record<string, Pulse[]> = {};
  pulses(kind: 'bass' | 'kick'): Pulse[] { return this.pulsePatterns[kind] ?? []; }
  get transport() {
    if (this.sharedMixerId && StemMixer) {
      const state = this.sharedSnapshot();
      return { positionMs: state.position * 1000, playing: state.playing, loop: this.loop ? { startMs: this.loop.start * 1000, endMs: this.loop.end * 1000 } : null, startDelayMs: 0 };
    }
    const position = this.position;
    return { positionMs: position * 1000, playing: this.playing && !this.filePreparing, loop: this.loop ? { startMs: this.loop.start * 1000, endMs: this.loop.end * 1000 } : null,
      startDelayMs: this.playing && !this.filePreparing ? Math.max(0, this.startCtxTime - this.ctx.currentTime) * 1000 : 0 };
  }

  waveform(name: string): number[] { return this.waveforms[name] ?? []; }
  /** Loudness of a layer every 0.1 s over the whole track (the editor's audio track). */
  envelope(name: string): number[] { return this.envelopes[name] ?? []; }

  levelAt(name: string, time: number): number {
    if (!this.playing) return 0;
    return this.envelopes[name]?.[Math.floor(time * 10)] ?? 0;
  }

  /** 현재 재생 위치(초) */
  get position(): number {
    if (this.sharedMixerId && StemMixer) return this.sharedSnapshot().position;
    if (this.filePreparing) return this.startOffset;
    if (!this.playing) return this.pausedAt;
    let p = this.startOffset + Math.max(0, this.ctx.currentTime - this.startCtxTime) * this.speed;
    if (this.loop && p >= this.loop.end) {
      const len = this.loop.end - this.loop.start;
      p = this.loop.start + ((p - this.loop.start) % len);
    }
    if (p >= this.duration) {
      if (this.fileMode) return this.duration;
      this.stopSources();
      this.playing = false;
      this.pausedAt = 0;
      this.onEnded?.();
      return 0;
    }
    return p;
  }

  async play(from?: number) {
    if (this.disposed || !this.stems.length) return;
    if (this.sharedMixerId && StemMixer) {
      StemMixer.play(this.sharedMixerId, from ?? null);
      this.sharedError = null;
      this.playing = this.sharedSnapshot().playing;
      return;
    }
    const generation = ++this.playGeneration;
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    if (this.disposed || generation !== this.playGeneration) return;
    if (this.fileMode) {
      let offset = Math.max(0, Math.min(from ?? this.pausedAt, Math.max(0, this.duration - .01)));
      if (this.loop && (offset < this.loop.start || offset >= this.loop.end)) offset = this.loop.start;
      const sources = Object.values(this.fileSources);
      const alreadyPreparing = this.filePreparing;
      this.filePreparing = true; this.startOffset = offset;
      // Pausing before seeking prevents the old playback from running while decoder threads catch up.
      if (!alreadyPreparing) for (const source of sources) source.pause();
      // Native seeks are asynchronous. Do not send another batch while the
      // previous one settles; superseded requests must not reach the decoders.
      const prepare = this.fileCommandQueue.then(async () => {
        if (this.disposed || generation !== this.playGeneration) return;
        for (const source of sources) source.playbackRate = this.speed;
        for (const source of sources) source.seekToTime(offset);
        await new Promise<void>(resolve => setTimeout(resolve, 300));
        if (this.disposed || generation !== this.playGeneration) return;
        const startAt = this.ctx.currentTime + .08;
        for (const source of sources) source.start(startAt);
        this.filePreparing = false;
        this.startCtxTime = startAt; this.startOffset = offset; this.playing = true;
        this.watchFileTransport();
      });
      // A failed batch must not poison later play requests. Still surface the
      // original failure to its caller and stop any partially started group.
      this.fileCommandQueue = prepare.catch(() => {
        if (!this.disposed && generation === this.playGeneration) this.pause();
      });
      await prepare;
      return;
    }
    this.stopSources();
    let offset = Math.max(0, Math.min(from ?? this.pausedAt, Math.max(0, this.duration - 0.01)));
    if (this.loop && (offset < this.loop.start || offset >= this.loop.end)) offset = this.loop.start;
    const prepared: AudioBufferSourceNode[] = [];
    for (const [name, buf] of Object.entries(this.buffers)) {
      const src = this.ctx.createBufferSource({ pitchCorrection: true });
      src.buffer = buf;
      src.playbackRate.value = this.speed;
      if (this.loop) {
        src.loop = true;
        src.loopStart = this.loop.start;
        src.loopEnd = this.loop.end;
      }
      src.connect(this.gains[name]);
      prepared.push(src);
      // Let the JS runtime process pending work between expensive buffer assignments.
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      if (this.disposed || generation !== this.playGeneration) {
        for (const pending of prepared) { try { pending.disconnect(); } catch {} }
        return;
      }
    }
    const startAt = this.ctx.currentTime + .08;
    this.sources = prepared;
    for (const src of prepared) {
      src.playbackRate.value = this.speed;
      src.start(startAt - (typeof src.getLatency === 'function' ? src.getLatency() : 0), offset);
    }
    this.startCtxTime = startAt;
    this.startOffset = offset;
    this.playing = true;
  }

  pause() {
    if (this.sharedMixerId && StemMixer) {
      StemMixer.pause(this.sharedMixerId);
      this.playing = false;
      return;
    }
    // Invalidate even an initial buffer play that has not reached playing=true.
    this.playGeneration++;
    if (!this.playing && !this.filePreparing) return;
    const absolute = this.startOffset + Math.max(0, this.ctx.currentTime - this.startCtxTime) * this.speed;
    this.pausedAt = this.filePreparing ? this.startOffset : this.loop && absolute >= this.loop.end
      ? this.loop.start + ((absolute - this.loop.start) % (this.loop.end - this.loop.start)) : Math.min(absolute, this.duration);
    if (this.transportTimer) clearInterval(this.transportTimer);
    this.transportTimer = null;
    this.filePreparing = false;
    if (this.fileMode) for (const source of Object.values(this.fileSources)) source.pause();
    this.stopSources();
    this.playing = false;
  }

  private watchFileTransport() {
    if (this.transportTimer) return;
    this.transportTimer = setInterval(() => {
      if (!this.playing || this.filePreparing || this.disposed) return;
      const absolute = this.startOffset + Math.max(0, this.ctx.currentTime - this.startCtxTime) * this.speed;
      if (this.loop && absolute >= this.loop.end) {
        // Position reads have no restart side effects. Only this transport loop
        // owns repeat restarts; paused playback cannot be resurrected by a read.
        void this.play(this.loop.start).catch(() => this.pause());
      } else if (absolute >= this.duration) {
        this.pause(); this.pausedAt = 0; this.onEnded?.();
      }
      // Decoder currentTime includes per-source buffering / time-stretch work;
      // polling its spread is not a sample-accurate output sync measurement.
      // Re-seeking the group here caused recurring 300ms+ audible dropouts.
      // Only explicit transport commands and loop boundaries restart playback.
    }, 25);
  }

  async seek(t: number) {
    if (!Number.isFinite(t)) throw new Error('Invalid playback position.');
    const clamped = Math.max(0, Math.min(t, this.duration));
    if (this.sharedMixerId && StemMixer) { StemMixer.seek(this.sharedMixerId, clamped); return; }
    if (this.playing || this.filePreparing) await this.play(clamped);
    else this.pausedAt = clamped;
  }

  /** 구간 반복 (예: 현재 8 count). null이면 해제 */
  async setLoop(range: LoopRange) {
    if (range && (!Number.isFinite(range.start) || !Number.isFinite(range.end) || range.start < 0 || range.end > this.duration || range.start >= range.end)) {
      throw new Error("Invalid loop range.");
    }
    if (range?.start === this.loop?.start && range?.end === this.loop?.end) return;
    if (this.sharedMixerId && StemMixer) {
      StemMixer.loop(this.sharedMixerId, range?.start ?? null, range?.end ?? null);
      this.loop = range ? { ...range } : null;
      return;
    }
    const pos = this.position;
    this.loop = range ? { ...range } : null;
    const outside = range && (pos < range.start || pos >= range.end);
    if (this.playing || this.filePreparing) {
      // File loops are owned by the transport timer: updating an in-range
      // boundary (or disabling it) needs no decoder restart.
      if (!this.fileMode || outside) await this.play(outside ? range.start : pos);
    } else if (outside) {
      this.pausedAt = range.start;
    }
  }

  /** 레이어 볼륨. 클릭 노이즈 없이 20ms 동안 부드럽게 변경 */
  setGain(name: string, value: number) {
    if (this.sharedMixerId && StemMixer) { StemMixer.gain(this.sharedMixerId, name, value); return; }
    const g = this.gains[name];
    if (!g) return;
    g.gain.cancelScheduledValues(this.ctx.currentTime);
    g.gain.setTargetAtTime(Math.max(0, Math.min(value, 1.5)), this.ctx.currentTime, 0.02);
  }

  setMaster(value: number) {
    if (this.sharedMixerId && StemMixer) { StemMixer.master(this.sharedMixerId, value); return; }
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(Math.max(0, Math.min(value, 1)), this.ctx.currentTime, 0.02);
  }

  private stopSources() {
    for (const s of this.sources) {
      try { s.stop(); } catch { /* not started or already stopped */ }
      try { s.disconnect(); } catch { /* already disconnected */ }
    }
    this.sources = [];
  }

  private sharedSnapshot() {
    const state = StemMixer!.snapshot(this.sharedMixerId!);
    const justEnded = this.playing && state.ended;
    this.playing = state.playing;
    if (state.error && state.error !== this.sharedError) this.onError?.(new Error(state.error));
    this.sharedError = state.error;
    if (justEnded) this.onEnded?.();
    return state;
  }

  async dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.sharedMixerId && StemMixer) StemMixer.close(this.sharedMixerId);
    this.sharedMixerId = null; this.sharedStems = [];
    if (this.transportTimer) clearInterval(this.transportTimer);
    this.transportTimer = null;
    this.playGeneration++;
    this.stopSources();
    for (const output of this.fileOutputs) { try { output.disconnect(); } catch {} }
    this.fileOutputs = [];
    for (const source of Object.values(this.fileSources)) { try { source.stop(0); } catch {} try { source.disconnect(); } catch {} }
    this.fileSources = {}; this.fileMode = false;
    this.filePreparing = false;
    this.playing = false;
    this.buffers = {};
    this.gains = {};
    this.waveforms = {};
    this.envelopes = {};
    this.pulsePatterns = {};
    await this.ctx.close();
  }
}
