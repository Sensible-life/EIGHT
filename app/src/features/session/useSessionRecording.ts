import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { LoopRange, StemPlayer } from '../../audio/StemPlayer';
import type { Mix } from '../../audio/mix';
import type { LiveTrackingStore } from '../../tracking/store';
import { discardTemporaryVideo } from '../../storage/media';
import { displayMessage } from '../../ui/displayMessage';

export type CapturePhase = 'idle' | 'starting' | 'recording' | 'processing' | 'review';
export type WebcamVideoEvent = {
  state: 'started' | 'stopped' | 'saved' | 'error' | 'pending';
  value: string;
};
export type SaveRecording = (
  uri: string,
  start: number,
  end: number,
  mix: Mix,
  videoOffset: number,
  videoRate: number,
) => Promise<void>;
type RecordingDraft = {
  uri: string;
  start: number;
  end: number;
  mix: Mix;
  videoOffset: number;
  videoRate: number;
};
type Options = {
  player: RefObject<StemPlayer | null>;
  tracking: LiveTrackingStore;
  duration: number;
  mix: Mix;
  playbackRate: number;
  loopRange: LoopRange;
  onSaveVideo?: SaveRecording;
  onSaved: () => void;
};

/** Owns the webcam take lifecycle, provisional tracking, and saved-video draft. */
export function useSessionRecording({
  player,
  tracking,
  duration,
  mix,
  playbackRate,
  loopRange,
  onSaveVideo,
  onSaved,
}: Options) {
  const [capturePhase, setCapturePhase] = useState<CapturePhase>('idle');
  const [recordingVideo, setRecordingVideo] = useState(false);
  const [videoNotice, setVideoNotice] = useState('');
  const [recordCommand, setRecordCommand] = useState(0);
  const [draft, setDraft] = useState<RecordingDraft | null>(null);
  const [savingVideo, setSavingVideo] = useState(false);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const draftRef = useRef<string | null>(null);
  const videoStart = useRef<number | null>(null);
  const videoLast = useRef(0);
  const videoStartedAt = useRef(0);
  const videoOffset = useRef(0);
  const videoStopped = useRef(false);
  const boundaryStop = useRef(false);
  useEffect(() => {
    if (capturePhase !== 'recording') return;
    const timer = setInterval(
      () => setRecordElapsed(Math.max(0, Math.floor((Date.now() - videoStartedAt.current) / 1000))),
      250,
    );
    return () => clearInterval(timer);
  }, [capturePhase]);
  useEffect(
    () => () => {
      if (draftRef.current) {
        try {
          discardTemporaryVideo(draftRef.current);
        } catch {}
      }
    },
    [],
  );
  useEffect(() => {
    if (capturePhase !== 'recording' || !loopRange) return;
    const timer = setInterval(() => {
      const at = player.current?.position ?? 0;
      if (videoStart.current !== null && at < videoLast.current - 0.2) {
        boundaryStop.current = true;
        videoLast.current = loopRange.end;
        setRecordCommand((value) => value + 1);
        clearInterval(timer);
      }
    }, 50);
    return () => clearInterval(timer);
  }, [capturePhase, loopRange, player]);
  const updateRecordingPosition = useCallback((time: number) => {
    if (!videoStopped.current && videoStart.current !== null && time >= videoStart.current)
      videoLast.current = time;
  }, []);
  function markPlaybackStarted(position: number) {
    if (videoStartedAt.current && videoStart.current === null) {
      videoStart.current = position;
      videoLast.current = position;
      videoOffset.current = Math.max(0, (Date.now() - videoStartedAt.current) / 1000);
    }
  }
  function handleVideoEvent(event: WebcamVideoEvent) {
    if (event.state === 'pending') {
      setCapturePhase('starting');
      setRecordingVideo(true);
      setVideoNotice('');
    } else if (event.state === 'started') {
      setCapturePhase('recording');
      boundaryStop.current = false;
      setRecordElapsed(0);
      videoStopped.current = false;
      tracking.beginTake();
      videoStartedAt.current = Date.now();
      videoOffset.current = 0;
      videoStart.current = player.current?.playing ? player.current.position : null;
      videoLast.current = videoStart.current ?? 0;
    } else if (event.state === 'stopped') {
      setCapturePhase('processing');
      const at = player.current?.position ?? videoLast.current;
      videoLast.current = boundaryStop.current
        ? (loopRange?.end ?? videoLast.current)
        : at >= (videoStart.current ?? 0)
          ? at
          : (loopRange?.end ?? videoLast.current);
      videoStopped.current = true;
    } else if (event.state === 'error') {
      tracking.finishTake(false);
      videoStart.current = null;
      videoStartedAt.current = 0;
      setRecordingVideo(false);
      setCapturePhase('idle');
      setVideoNotice(displayMessage(event.value));
    } else {
      tracking.endTakeCapture();
      const start = videoStart.current,
        current = videoLast.current;
      const end = Math.min(duration, current > (start ?? 0) ? current : videoLast.current);
      videoStart.current = null;
      videoStartedAt.current = 0;
      if (start === null || end <= start || !onSaveVideo) {
        tracking.finishTake(false);
        try {
          discardTemporaryVideo(event.value);
        } catch {}
        setRecordingVideo(false);
        setCapturePhase('idle');
        setVideoNotice('No music segment was recorded. Play the track and record again.');
      } else {
        setCapturePhase('review');
        draftRef.current = event.value;
        setDraft({
          uri: event.value,
          start,
          end,
          mix,
          videoOffset: videoOffset.current,
          videoRate: playbackRate,
        });
        setVideoNotice('Review the recording before saving.');
      }
    }
  }
  function discardDraft() {
    if (!draft) return;
    tracking.finishTake(false);
    try {
      discardTemporaryVideo(draft.uri);
    } catch {}
    draftRef.current = null;
    setDraft(null);
    setRecordingVideo(false);
    setCapturePhase('idle');
    setVideoNotice('Recording discarded.');
  }
  function saveDraft() {
    if (!draft) return;
    if (!onSaveVideo) return;
    setSavingVideo(true);
    void onSaveVideo(
      draft.uri,
      draft.start,
      draft.end,
      draft.mix,
      draft.videoOffset,
      draft.videoRate,
    )
      .then(() => {
        tracking.finishTake(true);
        draftRef.current = null;
        setDraft(null);
        setRecordingVideo(false);
        setCapturePhase('idle');
        onSaved();
        setVideoNotice('Movement video saved to your workspace.');
      })
      .catch((e) => setVideoNotice(`Could not save video · ${displayMessage(e)}`))
      .finally(() => setSavingVideo(false));
  }
  return {
    capturePhase,
    recordingVideo,
    videoNotice,
    recordCommand,
    draft,
    savingVideo,
    recordElapsed,
    requestRecord: () => setRecordCommand((value) => value + 1),
    updateRecordingPosition,
    markPlaybackStarted,
    handleVideoEvent,
    discardDraft,
    saveDraft,
  };
}
