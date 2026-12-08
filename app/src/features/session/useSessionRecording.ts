import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { LoopRange, StemPlayer } from '../../audio/StemPlayer';
import type { Mix } from '../../audio/mix';
import type { LiveTrackingStore } from '../../tracking/store';
import { displayMessage } from '../../ui/displayMessage';
import type { MixEvent, LayerSoundStats } from '../../audio/mixHistory';
import type { MovementSample } from '../../analysis/practiceEvents';
import type { MotionWindow } from '../../tracking/repetition';
import type { Filmstrip } from '../../editor/timelineView';

export type RecordingAudioTimeline = { startedAt: number; endedAt: number; events: MixEvent[]; samples: MovementSample[]; layerSeconds: Record<string, number>; sound: LayerSoundStats; motionWindows?: MotionWindow[] };

/** The camera only: one take records at a time. Saving happens per take in the background (`takes`). */
export type CapturePhase = 'idle' | 'starting' | 'recording' | 'stopping';
export type RemoteStrip = Omit<Filmstrip, 'uri'> & { url: string };
export type WebcamVideoEvent = {
  state: 'pending' | 'started' | 'stopped' | 'saved' | 'error' | 'disconnected';
  value: string;
  take?: string;
  motionWindows?: MotionWindow[];
  strip?: RemoteStrip;
};
/** A converted take ready to be stored on the phone and placed on the timeline. */
export type SavedTake = {
  take: string; url: string; strip?: RemoteStrip; start: number; end: number; mix: Mix;
  videoOffset: number; videoRate: number; recordedAt: number; audioTimeline: RecordingAudioTimeline;
};
/** Returns the new video and what it replaced on the timeline, so removing it can put that back. */
export type SaveRecording = (take: SavedTake) => Promise<{ motifId: string; replaced: unknown }>;
export type RemoveRecording = (motifId: string, replaced: unknown) => void;
export type TakeStatus = 'recording' | 'transferring' | 'saving' | 'saved' | 'failed';
export type TakeItem = { id: string; motifId?: string; duration?: number; status: TakeStatus; start: number | null; end: number | null; recordedAt: number; message?: string; canRetry?: boolean };

type Job = {
  id: string; recordedAt: number; startedAt: number; start: number | null; last: number; offset: number; rate: number; mix: Mix;
  stopped: boolean; boundaryStop: boolean; windows?: MotionWindow[]; url?: string; strip?: RemoteStrip;
  motifId?: string; replaced?: unknown; timer?: ReturnType<typeof setTimeout>;
  /** Discarded already (failed, lost or given up): its tracking and analysis are gone. */
  lost?: boolean;
};
type Options = {
  player: RefObject<StemPlayer | null>;
  tracking: LiveTrackingStore;
  duration: number;
  mix: Mix;
  playbackRate: number;
  loopRange: LoopRange;
  onSaveVideo?: SaveRecording;
  onRemoveVideo?: RemoveRecording;
  /** Take analysis gathered by the screen while recording; committed only once its video is saved. */
  audioTimeline: (take: string) => RecordingAudioTimeline | null;
  onSaved: (take: string) => void;
  onDiscarded: (take: string) => void;
  /** Ask the server to delete its copy (after the phone has saved it, or when giving up). */
  release: (take: string) => void;
};
const TRANSFER_TIMEOUT_MS = 180000;
const ACTIVE: TakeStatus[] = ['recording', 'transferring', 'saving'];

/**
 * Webcam takes. The camera records one take at a time; a stopped take transfers, converts and saves in the
 * background, so the next take can start immediately and the music never waits. Saves run one after another
 * (one download at a time on the phone); the timeline gives overlapping time to the most recently recorded take
 * whatever order the saves finish in.
 */
export function useSessionRecording({
  player, tracking, duration, mix, playbackRate, loopRange, onSaveVideo, onRemoveVideo, audioTimeline, onSaved, onDiscarded, release,
}: Options) {
  const [capturePhase, setCapturePhase] = useState<CapturePhase>('idle');
  const [musicStarted, setMusicStarted] = useState(false);
  const [videoNotice, setVideoNotice] = useState('');
  const [recordCommand, setRecordCommand] = useState(0);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const [takes, setTakes] = useState<TakeItem[]>([]);
  const jobs = useRef(new Map<string, Job>());
  const current = useRef<string | null>(null);
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(true);
  const callbacks = useRef({ onSaveVideo, onRemoveVideo, audioTimeline, onSaved, onDiscarded, release });
  useEffect(() => { callbacks.current = { onSaveVideo, onRemoveVideo, audioTimeline, onSaved, onDiscarded, release }; });
  useEffect(() => {
    const pending = jobs.current;
    mounted.current = true;
    return () => { mounted.current = false; for (const job of pending.values()) if (job.timer) clearTimeout(job.timer); };
  }, []);

  const patchTake = useCallback((id: string, patch: Partial<TakeItem>) => {
    if (mounted.current) setTakes(list => list.map(item => (item.id === id ? { ...item, ...patch } : item)));
  }, []);
  const fail = useCallback((id: string, message: string, canRetry = false) => {
    const job = jobs.current.get(id);
    if (job?.timer) { clearTimeout(job.timer); job.timer = undefined; }
    patchTake(id, { status: 'failed', message, canRetry });
  }, [patchTake]);

  useEffect(() => {
    if (capturePhase !== 'recording') return;
    const timer = setInterval(() => {
      const job = current.current ? jobs.current.get(current.current) : null;
      if (job) setRecordElapsed(Math.max(0, Math.floor((Date.now() - job.startedAt) / 1000)));
    }, 250);
    return () => clearInterval(timer);
  }, [capturePhase]);
  // An A–B loop wrapping back ends the take at B: the video maps onto one stretch of music.
  useEffect(() => {
    if (capturePhase !== 'recording' || !loopRange) return;
    const timer = setInterval(() => {
      const job = current.current ? jobs.current.get(current.current) : null;
      const at = player.current?.position ?? 0;
      if (job && job.start !== null && !job.boundaryStop && at < job.last - 0.2) {
        job.boundaryStop = true;
        job.last = loopRange.end;
        setCapturePhase('stopping');
        setRecordCommand(value => value + 1);
      }
    }, 50);
    return () => clearInterval(timer);
  }, [capturePhase, loopRange, player]);

  const updateRecordingPosition = useCallback((time: number) => {
    const job = current.current ? jobs.current.get(current.current) : null;
    if (job && !job.stopped && !job.boundaryStop && job.start !== null && time >= job.start) job.last = time;
  }, []);
  /** Recording started before the music: the take begins where the music starts. */
  function markPlaybackStarted(position: number) {
    const job = current.current ? jobs.current.get(current.current) : null;
    if (job && job.start === null) {
      job.start = position;
      job.last = position;
      job.offset = Math.max(0, (Date.now() - job.startedAt) / 1000);
      job.rate = player.current?.playbackRate ?? playbackRate;
      job.mix = mix;
      setMusicStarted(true);
      patchTake(job.id, { start: position });
      return job.id;
    }
  }

  const runSave = useCallback((id: string) => {
    saveChain.current = saveChain.current.then(async () => {
      const job = jobs.current.get(id), save = callbacks.current.onSaveVideo;
      if (!job || job.lost || !job.url || job.start === null || !save) return;
      const analysis = callbacks.current.audioTimeline(id);
      if (!analysis) { fail(id, 'The recording analysis is unavailable.'); return; }
      patchTake(id, { status: 'saving', message: undefined });
      try {
        const result = await save({
          take: id, url: job.url, strip: job.strip, start: job.start, end: job.last, mix: job.mix, videoOffset: job.offset, videoRate: job.rate,
          recordedAt: job.recordedAt, audioTimeline: { ...analysis, ...(job.windows ? { motionWindows: job.windows } : {}) },
        });
        if (jobs.current.get(id) !== job || job.lost) {
          // Cancelled while the download ran: take it back off the timeline.
          callbacks.current.onRemoveVideo?.(result.motifId, result.replaced);
          callbacks.current.release(id);
          return;
        }
        job.motifId = result.motifId;
        job.replaced = result.replaced;
        tracking.finishTake(true, id);
        callbacks.current.onSaved(id);
        callbacks.current.release(id);
        patchTake(id, { status: 'saved', motifId: result.motifId, message: undefined, canRetry: false });
      } catch (e) {
        if (jobs.current.get(id) === job && !job.lost) fail(id, `Could not save · ${displayMessage(e)}`, true); // the server keeps its copy: Retry downloads it again
      }
    });
  }, [fail, patchTake, tracking]);

  function discardJob(id: string) {
    const job = jobs.current.get(id);
    if (job) job.lost = true;
    tracking.finishTake(false, id);
    callbacks.current.onDiscarded(id);
  }

  function handleVideoEvent(event: WebcamVideoEvent) {
    const id = event.take;
    if (event.state === 'pending') {
      setCapturePhase('starting');
      setVideoNotice('');
      return;
    }
    if (event.state === 'disconnected') {
      // The server drops every take when the phone's connection closes.
      const lost = [...jobs.current.values()].filter(job => !job.motifId && !job.lost);
      for (const job of lost) {
        if (job.timer) clearTimeout(job.timer);
        job.lost = true;
        discardJob(job.id);
      }
      if (lost.length || current.current || capturePhase !== 'idle') setVideoNotice(displayMessage(event.value));
      current.current = null;
      setCapturePhase('idle');
      const ids = new Set(lost.map(job => job.id));
      if (mounted.current && ids.size) setTakes(list => list.map(item => (ids.has(item.id) && item.status !== 'failed' ? { ...item, status: 'failed', message: 'Display connection lost.', canRetry: false } : item)));
      return;
    }
    if (event.state === 'started' && id) {
      const p = player.current, now = Date.now();
      const job: Job = { id, recordedAt: now, startedAt: now, start: p?.playing ? p.position : null, last: p?.position ?? 0,
        offset: 0, rate: playbackRate, mix, stopped: false, boundaryStop: false };
      jobs.current.set(id, job);
      setMusicStarted(job.start !== null);
      current.current = id;
      tracking.beginTake(id);
      setRecordElapsed(0);
      setCapturePhase('recording');
      if (mounted.current) setTakes(list => [{ id, status: 'recording' as const, start: job.start, end: null, recordedAt: now }, ...list].slice(0, 20));
      return;
    }
    if (event.state === 'stopped' && id) {
      const job = jobs.current.get(id);
      if (current.current === id) { current.current = null; setCapturePhase('idle'); }
      if (!job) return;
      job.stopped = true;
      job.windows = event.motionWindows;
      const at = player.current?.position ?? job.last;
      if (!job.boundaryStop && job.start !== null && at >= job.start) job.last = at;
      job.last = Math.min(duration, job.last);
      tracking.endTakeCapture(id);
      if (job.start === null || job.last - job.start < 0.1) {
        discardJob(id);
        callbacks.current.release(id);
        fail(id, 'No music was playing. Play the track while recording.');
        return;
      }
      patchTake(id, { status: 'transferring', start: job.start, end: job.last, duration: job.offset + (job.last - job.start) / job.rate });
      job.timer = setTimeout(() => {
        if (!job.url && !job.lost) {
          discardJob(id);
          callbacks.current.release(id);
          fail(id, 'The display did not finish transferring the video.');
        }
      }, TRANSFER_TIMEOUT_MS);
      return;
    }
    if (event.state === 'saved' && id) {
      const job = jobs.current.get(id);
      if (!job || job.url || job.lost) return;
      if (job.timer) { clearTimeout(job.timer); job.timer = undefined; }
      job.url = event.value;
      job.strip = event.strip;
      runSave(id);
      return;
    }
    if (event.state === 'error') {
      const job = id ? jobs.current.get(id) : undefined;
      // No take, the take recording now, or one that never started: the camera is free again.
      if (!job || current.current === id) {
        current.current = null;
        setCapturePhase('idle');
      }
      if (job && !job.motifId && !job.lost) {
        if (job.timer) { clearTimeout(job.timer); job.timer = undefined; }
        if (!job.stopped) tracking.endTakeCapture(job.id);
        discardJob(job.id);
        fail(job.id, displayMessage(event.value));
      } else if (!job) setVideoNotice(displayMessage(event.value));
    }
  }

  /** Download a failed save again (the server still has the converted video). */
  function retry(id: string) {
    const job = jobs.current.get(id);
    if (job?.url && !job.motifId) runSave(id);
  }
  /** Give up on a take that did not save, or remove a saved one (its timeline time goes back to what it replaced). */
  function remove(id: string) {
    const job = jobs.current.get(id);
    if (job?.timer) clearTimeout(job.timer);
    if (job?.motifId) callbacks.current.onRemoveVideo?.(job.motifId, job.replaced);
    else if (job && !job.lost) { discardJob(id); callbacks.current.release(id); }
    else if (job) callbacks.current.release(id);
    jobs.current.delete(id);
    if (mounted.current) setTakes(list => list.filter(item => item.id !== id));
  }

  const busy = takes.filter(item => ACTIVE.includes(item.status)).length;
  return {
    capturePhase,
    recordingVideo: capturePhase === 'recording' || capturePhase === 'stopping',
    preparingRecording: capturePhase === 'recording' && !musicStarted,
    videoNotice,
    recordCommand,
    recordElapsed,
    takes,
    /** Takes still recording, transferring or saving: leaving now would lose them. */
    busy,
    requestRecord: () => {
      if (capturePhase === 'recording') setCapturePhase('stopping');
      setRecordCommand(value => value + 1);
    },
    updateRecordingPosition,
    markPlaybackStarted,
    handleVideoEvent,
    retry,
    remove,
  };
}
