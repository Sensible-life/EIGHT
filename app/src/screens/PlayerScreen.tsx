import { ScreenState } from '../components/shared/ScreenState';
import { prepareLayerRhythm } from '../analysis/layerAlignment';
import { decisionMusic } from '../analysis/decisionContext';
import type { PracticeRestore } from '../features/session/takeReview';
import { useLibrary } from '../state/LibraryProvider';
import { WatchTakePreview, type TakePreviewHandle } from '../features/watch/WatchTakePreview';
import { CompactLayerMixer } from '../features/session/CompactLayerMixer';
import { useWorkspaceScale } from '../features/workspace/design';
import { fourCountWindows } from '../tracking/fourCount';
import { DisplaySuggestion } from '../features/session/DisplaySuggestion';
import { SessionIdeas } from '../features/session/SessionIdeas';
import { LayerMixer } from '../features/session/LayerMixer';
import { useSessionRecording, type RemoveRecording, type SaveRecording } from '../features/session/useSessionRecording';
import { TakeList } from '../features/session/TakeList';
import { SessionTransport } from '../features/session/SessionTransport';
import { playerStyles as s } from '../features/session/playerStyles';
import { Text } from '../components/ui/text';
import { createCreativePrompt, type CreativePrompt } from '../agent/prompts';
import { Icon } from '../components/ui/icon';
import { displayMessage } from '../ui/displayMessage';
import { useKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, View } from 'react-native';
import { Analysis, api, Job, lastIndexAtOrBefore } from '../api';
import { crossedLoop } from '../audio/composition';
import { initialMix, layerGain, Mix } from '../audio/mix';
import { musicMovement } from '../analysis/musicMovement';
import { playbackDebug } from '../analysis/debugPlayback';
import { musicState } from '../projection/musicLink';
import type { PracticeEvent, MovementSample } from '../analysis/practiceEvents';
import { accumulateSound, cloneLayerSound, mixEvent, type MixEvent } from '../audio/mixHistory';
import { addRecordedSamples } from '../analysis/recordedUsage';
import { LoopRange, StemPlayer } from '../audio/StemPlayer';
import Timeline from '../features/music/Timeline';
import WatchHapticsCard from '../features/watch/WatchHapticsCard';
import WatchMixerCard from '../features/watch/WatchMixerCard';
import { applyWatchMasterCommands, applyWatchMixerCommands } from '../audio/watchMixer';
import { useDevice } from '../state/DeviceProvider';
import { C, fmtTime, STEM_LABELS } from '../theme';
import type { Motif } from '../state/extras';
import { PlaybackSnapshot } from '../state/model';
import WebcamControls from '../features/tracking/WebcamControls';
import SessionMixerControls from '../features/session/SessionMixerControls';
import type { DisplayProposal, ProjectionLink } from '../features/tracking/ProjectionCard';
import { DEFAULT_CONFIG } from '../tracking/config';
import { LiveTrackingStore } from '../tracking/store';
import { planFor } from '../tracking/windows';

const perfNowMs = () => performance.now();

type Props = {
  projectId: string;
  sessionId: string;
  server: string;
  job: Job;
  onBack: () => void;
  initialSnapshot?: PlaybackSnapshot;
  missionTitle?: string;
  onSnapshot?: (value: PlaybackSnapshot) => void;
  onFinish?: (value: PlaybackSnapshot) => void;
  onSaveVideo?: SaveRecording;
  onRemoveVideo?: RemoveRecording;
  onSaveMotif?: (
    value: Pick<Motif, 'start' | 'end' | 'eightIndex' | 'body' | 'level' | 'mix'>,
  ) => void;
};
export default function PlayerScreen({
  projectId,
  sessionId,
  server,
  job,
  onBack,
  initialSnapshot,
  missionTitle,
  onSnapshot,
  onFinish,
  onSaveMotif,
  onSaveVideo,
  onRemoveVideo,
}: Props) {
  const { data: library, updateExtras } = useLibrary();
  const [dismissedReview, setDismissedReview] = useState('');
  const [watchPreview, setWatchPreview] = useState<{ id: string; playing: boolean; position: number; restore: PracticeRestore } | null>(null);
  const previewHandle = useRef<TakePreviewHandle>(null);
  const reviewActive = useRef(false);
  const updateWatchPreview = useCallback((position: number, playing: boolean) => setWatchPreview(previous => previous && (previous.position !== position || previous.playing !== playing) ? { ...previous, position, playing } : previous), []);
  const { ensureWatch } = useDevice();
  useEffect(() => {
    void ensureWatch();
  }, [ensureWatch]);
  useKeepAwake();
  const [initial] = useState(initialSnapshot);
  const listened = useRef(initial?.listened ?? 0);
  const layerSeconds = useRef<Record<string, number>>({ ...initial?.layerSeconds });
  const movementSamples = useRef<MovementSample[]>([...(initial?.movementSamples ?? [])]);
  const movementSamplesTruncated = useRef(initial?.movementSamplesTruncated ?? false);
  const practiceEvents = useRef<PracticeEvent[]>([...(initial?.practiceEvents ?? [])]);
  const practiceEventsTruncated = useRef(initial?.practiceEventsTruncated ?? false);
  const mixHistory = useRef<MixEvent[]>([...(initial?.mixHistory ?? [])]);
  const mixHistoryTruncated = useRef(initial?.mixHistoryTruncated ?? false);
  const layerSound = useRef(initial?.layerSound ? { activeSeconds: { ...initial.layerSound.activeSeconds }, observedSeconds: { ...initial.layerSound.observedSeconds } } : { activeSeconds: {}, observedSeconds: {} });
  const hasSoundObservations = useRef(!!initial?.layerSound);
  const recordedUsage = useRef(initial?.recordedUsage);
  // Take measurements are provisional until that take's video is saved. Several takes can be saving at once;
  // only the one recording now (`activeTake`) collects samples.
  const takeData = useRef(new Map<string, TakeData>());
  const activeTake = useRef<string | null>(null);
  const currentTake = () => (activeTake.current ? takeData.current.get(activeTake.current) : undefined);
  const projection = useRef<ProjectionLink | null>(null);
  const latest = useRef<PlaybackSnapshot>({
    position: initial?.position ?? 0,
    duration: initial?.duration ?? 0,
    mix: initial?.mix ?? {},
    master: initial?.master ?? 0.8,
    loop: initial?.loop ?? null,
    listened: initial?.listened ?? 0,
    layerSeconds: { ...initial?.layerSeconds },
    movementSamples: [...(initial?.movementSamples ?? [])],
    movementSamplesTruncated: initial?.movementSamplesTruncated ?? false,
    practiceEvents: [...(initial?.practiceEvents ?? [])],
    practiceEventsTruncated: initial?.practiceEventsTruncated ?? false,
    mixHistory: [...(initial?.mixHistory ?? [])],
    mixHistoryTruncated: initial?.mixHistoryTruncated ?? false,
    ...(initial?.layerSound && { layerSound: initial.layerSound }),
    ...(initial?.recordedUsage && { recordedUsage: initial.recordedUsage }),
  });
  const player = useRef<StemPlayer | null>(null);
  const logPractice = useCallback((type: PracticeEvent['type'], extra: Partial<PracticeEvent> = {}) => {
    const event: PracticeEvent = { at: Date.now(), position: player.current?.position ?? 0, type, ...extra };
    practiceEvents.current = [...practiceEvents.current, event];
    if (practiceEvents.current.length > 5000) { practiceEvents.current = practiceEvents.current.slice(-5000); practiceEventsTruncated.current = true; }
    latest.current = { ...latest.current, practiceEvents: practiceEvents.current, practiceEventsTruncated: practiceEventsTruncated.current };
  }, []);
  const [loadedPlayer, setLoadedPlayer] = useState<StemPlayer | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  useEffect(() => {
    if (!analysis) return;
    const music = decisionMusic(projectId, analysis);
    if (music) updateExtras(e => JSON.stringify(e.decisionMusic?.find(m=>m.projectId===projectId))===JSON.stringify(music) ? e :
      {...e, decisionMusic:[...(e.decisionMusic??[]).filter(m=>m.projectId!==projectId), music]});
  }, [analysis, projectId, updateExtras]);
  useEffect(() => {
    if (!analysis?.layerRhythm) return;
    const sourceKey = prepareLayerRhythm(analysis).key;
    updateExtras(e => e.layerRhythms?.some(r => r.projectId === projectId && r.sourceKey === sourceKey) ? e : {
      ...e, layerRhythms:[...(e.layerRhythms ?? []).filter(r => r.projectId !== projectId),
        {projectId, sourceKey, features:analysis.layerRhythm!, beats:analysis.beats, envelope:analysis.envelope ? {rate:analysis.envelope.rate, stems:analysis.envelope.stems} : undefined}],
    });
  }, [analysis, projectId, updateExtras]);
  const fourCounts = useMemo(() => fourCountWindows(analysis?.beats ?? []), [analysis]);
  const [loading, setLoading] = useState('Loading layers');
  const [error, setError] = useState<string | null>(null);
  const [pos, setPos] = useState(0),
    [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false),
    [mix, setMix] = useState<Mix>({});
  const [master, setMaster] = useState(0.8),
    [loopRange, setLoopRange] = useState<LoopRange>(null),
    [playbackRate, setPlaybackRate] = useState(initial?.playbackRate ?? 1);
  const [savedMotif, setSavedMotif] = useState(false);
  const [showWatch, setShowWatch] = useState(false);
  const [showAnalysis, setShowAnalysis] = useState(false),
    [reloading, setReloading] = useState(0);
  const [scrubbing, setScrubbing] = useState(false),
    [analysisNotice, setAnalysisNotice] = useState('');
  const [transportBusy, setTransportBusy] = useState(false);
  const transportLock = useRef(false);
  const [saveRevision, setSaveRevision] = useState(0);
  const scale = useWorkspaceScale();
  const [advanced,setAdvanced] = useState(false);
  const [tab, setTab] = useState<'mixer' | 'camera'>('mixer');
  // One tracking session per practice session; it outlives tab switches.
  const [tracking] = useState(() => {
    const store = new LiveTrackingStore(DEFAULT_CONFIG, { perfNowMs });
    store.importTracking(initial?.tracking); // resumed session: keep counting from its saved totals
    return store;
  });
  const {
    capturePhase,
    recordingVideo,
    preparingRecording,
    videoNotice,
    recordCommand,
    recordElapsed,
    takes,
    busy: takesBusy,
    requestRecord,
    updateRecordingPosition,
    markPlaybackStarted,
    handleVideoEvent,
    retry: retryTake,
    remove: removeTake,
  } = useSessionRecording({
    player,
    tracking,
    duration,
    mix,
    playbackRate,
    loopRange,
    onSaveVideo,
    onRemoveVideo: (motifId, replaced) => { onRemoveVideo?.(motifId, replaced); setSaveRevision((value) => value + 1); },
    release: (id) => projection.current?.release(id),
    onDiscarded: (id) => { takeData.current.delete(id); if (activeTake.current === id) activeTake.current = null; },
    audioTimeline: (id) => {
      const t = takeData.current.get(id);
      return t ? { startedAt: t.startedAt, endedAt: t.endedAt, events: t.mix, samples: t.samples, layerSeconds: t.layerSeconds, sound: t.sound } : null;
    },
    onSaved: (id) => {
      const saved = takeData.current.get(id);
      if (saved) {
        movementSamplesTruncated.current ||= movementSamples.current.length + saved.samples.length > 5000;
        mixHistoryTruncated.current ||= mixHistory.current.length + saved.mix.length > 5000;
        movementSamples.current = [...movementSamples.current, ...saved.samples].slice(-5000);
        mixHistory.current = [...mixHistory.current, ...saved.mix].slice(-5000);
        recordedUsage.current = addRecordedSamples(recordedUsage.current, saved.samples);
        for (const [name, seconds] of Object.entries(saved.layerSeconds)) layerSeconds.current[name] = (layerSeconds.current[name] ?? 0) + seconds;
        for (const field of ['activeSeconds', 'observedSeconds'] as const) for (const [name, seconds] of Object.entries(saved.sound[field])) layerSound.current[field][name] = (layerSound.current[field][name] ?? 0) + seconds;
        hasSoundObservations.current ||= Object.keys(saved.sound.observedSeconds).length > 0;
        latest.current = { ...latest.current, movementSamples: movementSamples.current, movementSamplesTruncated: movementSamplesTruncated.current, mixHistory: mixHistory.current, mixHistoryTruncated: mixHistoryTruncated.current, recordedUsage: recordedUsage.current, layerSeconds: {...layerSeconds.current}, ...(hasSoundObservations.current ? {layerSound:cloneLayerSound(layerSound.current)} : {}) };
        takeData.current.delete(id);
      }
      logPractice('saved', { take: id }); setSaveRevision((value) => value + 1);
      if (latest.current.duration > 0) onSnapshot?.(withTracking(tracking, { ...latest.current, ...(analysis && movementSamples.current.length ? { musicMovement: musicMovement(movementSamples.current, mixHistory.current, analysis) } : {}) }));
    },
  });
  const selectedReviewTake = takes.find(take => take.id === watchPreview?.id) ?? takes[0];
  const reviewTake = capturePhase === 'idle' && (watchPreview || selectedReviewTake?.id !== dismissedReview) && selectedReviewTake?.status !== 'recording' ? selectedReviewTake : null;
  const reviewMotif = library.extras?.motifs.find(m => m.id === reviewTake?.motifId);
  const [composition, setComposition] = useState(initial?.composition);
  const lastPosition = useRef<number | null>(null),
    switchingRange = useRef(false);
  const [waveforms, setWaveforms] = useState<Record<string, number[]>>({});
  const [levels, setLevels] = useState<Record<string, number>>({});
  useEffect(() => {
    let alive = true;
    let p: StemPlayer | null = null;
    (async () => {
      try {
        p = new StemPlayer();
        player.current = p;
        p.onError = (error) => { if (alive) { setError(displayMessage(error)); setPlaying(false); } };
        p.onEnded = () => {
          if (alive) {
            if (reviewActive.current) return;
            setPlaying(false);
            setPos(0);
          }
        };
        const files = Object.fromEntries(
          Object.entries(job.files ?? {}).filter(([key]) => key !== 'mix'),
        );
        await p.load(files, (done, total) => {
          if (alive) setLoading(`Loading layer ${done} / ${total}`);
        });
        if (!alive) return;
        const restoredMix = initialMix(p.stems);
        for (const stem of p.stems) if (initial?.mix[stem]) restoredMix[stem] = initial.mix[stem];
        const restoredMaster = initial?.master ?? 0.8;
        await p.setPlaybackRate(initial?.playbackRate ?? 1);
        p.setMaster(restoredMaster);
        setMaster(restoredMaster);
        for (const stem of p.stems) p.setGain(stem, layerGain(restoredMix, stem));
        if (initial?.loop && initial.loop.end <= p.duration) {
          await p.setLoop(initial.loop);
          setLoopRange(initial.loop);
        }
        if (initial?.position)
          await p.seek(Math.min(initial.position, Math.max(0, p.duration - 0.05)));
        setPos(p.position);
        setLoadedPlayer(p);
        setDuration(p.duration);
        setMix(restoredMix);
        setLoading('');
        setWaveforms(Object.fromEntries(p.stems.map((stem) => [stem, p!.waveform(stem)])));
        // Beat analysis is optional; failures must not block audio mixing.
        if (job.analysisUrl) {
          try {
            const result = await api.analysis(server, job.id);
            if (
              alive &&
              Array.isArray(result.beats) &&
              Array.isArray(result.eights) &&
              Array.isArray(result.sections)
            ) {
              setAnalysis(result);
              if (!result.layerRhythm) {
                setAnalysisNotice('Analyzing instrument rhythms in the background…');
                void api.layerRhythm(server, job.id).then(layerRhythm => {
                  if (alive) { setAnalysis({...result, layerRhythm}); setAnalysisNotice(''); }
                }).catch(() => { if (alive) setAnalysisNotice('Instrument rhythm analysis is unavailable. Saved movement data is kept for a later retry.'); });
              }
            } else if (alive) setAnalysisNotice('The layer mixer works without beat data.');
          } catch {
            if (alive) setAnalysisNotice('Could not load beat data. The mixer is still available.');
          }
        }
      } catch (e) {
        if (alive) setError(displayMessage(e));
      }
    })();
    return () => {
      alive = false;
      player.current = null;
      void p?.dispose().catch(() => {});
    };
  }, [server, job, reloading, initial]);
  useEffect(() => {
    tracking.setMusicSource(
      loadedPlayer
        ? () => ({
            position: loadedPlayer.position,
            playing: loadedPlayer.transport.playing,
            rate: loadedPlayer.playbackRate,
          })
        : null,
    );
    return () => tracking.setMusicSource(null);
  }, [tracking, loadedPlayer]);
  useEffect(() => {
    tracking.setPlan(
      planFor(
        analysis?.eights,
        analysis?.tempo ?? job.tempo,
        DEFAULT_CONFIG.aggregate.windows['8count_s'],
      ),
    );
  }, [tracking, analysis, job.tempo]);
  useEffect(() => {
    if (!playing || scrubbing) return;
    const interval = setInterval(() => {
      const p = player.current;
      if (!p) return;
      const time = p.position;
      updateRecordingPosition(time);
      if (lastPosition.current !== null && loopRange && lastPosition.current > loopRange.end - .5 && time < loopRange.start + .5 && time < lastPosition.current) logPractice('loop_wrap', loopRange);
      if (
        composition &&
        !switchingRange.current &&
        crossedLoop(lastPosition.current, time, loopRange, composition.ranges[composition.index])
      ) {
        const next = (composition.index + 1) % composition.ranges.length,
          range = composition.ranges[next];
        switchingRange.current = true;
        void p
          .setLoop(range)
          .then(() => {
            setLoopRange(range);
            setComposition({ ...composition, index: next });
            lastPosition.current = range.start;
          })
          .catch((e) => setError(displayMessage(e)))
          .finally(() => {
            switchingRange.current = false;
          });
      } else lastPosition.current = time;
      setPos(time);
      setLevels(Object.fromEntries(p.stems.map((stem) => [stem, p.levelAt(stem, time)])));
    }, 250);
    return () => clearInterval(interval);
  }, [playing, scrubbing, composition, loopRange, updateRecordingPosition, logPractice]);
  const appliedGains = useRef<{ player: StemPlayer | null; values: Record<string, number> }>({
    player: null,
    values: {},
  });
  useEffect(() => {
    const p = loadedPlayer;
    if (!p) return;
    if (appliedGains.current.player !== p) appliedGains.current = { player: p, values: {} };
    for (const stem of Object.keys(mix)) {
      const gain = layerGain(mix, stem);
      if (appliedGains.current.values[stem] !== gain) {
        p.setGain(stem, gain);
        appliedGains.current.values[stem] = gain;
      }
    }
  }, [mix, loadedPlayer]);
  useEffect(() => {
    player.current?.setMaster(master);
  }, [master]);
  useEffect(() => {
    latest.current = {
      position: pos,
      duration,
      mix,
      master,
      loop: loopRange,
      playbackRate,
      listened: listened.current,
      layerSeconds: layerSeconds.current,
      movementSamples: movementSamples.current,
      movementSamplesTruncated: movementSamplesTruncated.current,
      practiceEvents: practiceEvents.current,
      practiceEventsTruncated: practiceEventsTruncated.current,
      mixHistory: mixHistory.current,
      mixHistoryTruncated: mixHistoryTruncated.current,
      ...(recordedUsage.current && { recordedUsage: recordedUsage.current }),
      ...(hasSoundObservations.current && { layerSound: cloneLayerSound(layerSound.current) }),
      ...(composition && { composition }),
    };
  }, [pos, duration, mix, master, loopRange, composition, playbackRate]);
  // One event for each committed mixer state, including watch updates. Paths are never stored.
  const lastMixKey = useRef('');
  useEffect(() => {
    if (!loadedPlayer || !Object.keys(mix).length) return;
    const key = JSON.stringify([master, mix, playing]);
    if (key === lastMixKey.current) return;
    lastMixKey.current = key;
    currentTake()?.mix.push(mixEvent(Date.now(), loadedPlayer.position, loadedPlayer.transport.playing, master, mix));
  }, [loadedPlayer, mix, master, playing]);
  useEffect(() => {
    if (!playing) return;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now(),
        seconds = Math.min(1.5, (now - last) / 1000);
      last = now;
      if (!player.current?.transport.playing || AppState.currentState === 'background') return;
      listened.current += seconds;
      const snap = latest.current;
      const recordingTake = currentTake();
      if (recordingTake) accumulateSound(recordingTake.sound, seconds, player.current.position, snap.mix, snap.master, analysis?.envelope);
      if (recordingTake && snap.master > 0)
        for (const stem of Object.keys(snap.mix))
          if (layerGain(snap.mix, stem) > 0)
            recordingTake.layerSeconds[stem] = (recordingTake.layerSeconds[stem] ?? 0) + seconds;
      latest.current = {
        ...snap,
        listened: listened.current,
        layerSeconds: { ...layerSeconds.current },
        ...(hasSoundObservations.current && { layerSound: cloneLayerSound(layerSound.current) }),
      };
    }, 500);
    return () => clearInterval(timer);
  }, [playing, analysis]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (latest.current.duration > 0) onSnapshot?.(withTracking(tracking, { ...latest.current, ...(analysis && movementSamples.current.length ? { musicMovement: musicMovement(movementSamples.current, mixHistory.current, analysis) } : {}) }));
    }, 5000);
    return () => {
      clearInterval(timer);
      if (latest.current.duration > 0) onSnapshot?.(withTracking(tracking, { ...latest.current, ...(analysis && movementSamples.current.length ? { musicMovement: musicMovement(movementSamples.current, mixHistory.current, analysis) } : {}) }));
    };
  }, [onSnapshot, tracking, analysis]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        player.current?.pause();
        setPlaying(false);
        if (player.current && !reviewActive.current) setPos(player.current.position);
        if (latest.current.duration > 0) onSnapshot?.(withTracking(tracking, { ...latest.current, ...(analysis && movementSamples.current.length ? { musicMovement: musicMovement(movementSamples.current, mixHistory.current, analysis) } : {}) }));
      }
    });
    return () => subscription.remove();
  }, [onSnapshot, tracking, analysis]);
  const patch = (stem: string, changes: Partial<Mix[string]>) =>
    setMix((value) => ({ ...value, [stem]: { ...value[stem], ...changes } }));
  const perform = async (action: (p: StemPlayer) => Promise<void> | void) => {
    const p = player.current;
    if (!p || transportLock.current || reviewActive.current) return;
    transportLock.current = true;
    setTransportBusy(true);
    try {
      await action(p);
      setPlaying(p.playing);
      setPos(p.position);
    } catch (e) {
      setError(displayMessage(e));
    } finally {
      transportLock.current = false;
      setTransportBusy(false);
    }
  };
  const closeReview = async () => {
    if (!reviewActive.current && !watchPreview) return;
    try {
      await previewHandle.current?.close();
      if (watchPreview) setPos(watchPreview.restore.position);
    } catch (e) { setError(displayMessage(e)); }
    finally { reviewActive.current = false; setWatchPreview(null); setPlaying(false); }
  };
  const openReview = async (id: string) => {
    const take = takes.find(item => item.id === id);
    const motif = library.extras?.motifs.find(item => item.id === take?.motifId);
    if (!motif?.video || transportLock.current || capturePhase !== 'idle') return;
    if (watchPreview?.id === id) { setWatchPreview(previous => previous ? {...previous,playing:true} : null); return; }
    await perform(async p => {
      const restore: PracticeRestore = {position:p.position,rate:p.playbackRate,loop:loopRange,mix,master};
      await p.pause();
      reviewActive.current = true;
      setWatchPreview({id,playing:true,position:0,restore});
    });
  };
  const [watchLoopA, setWatchLoopA] = useState<number | null>(null);
  const seek = (time: number) => {
    lastPosition.current = null;
    return perform(async (p) => { await p.seek(time); logPractice('seek'); });
  };
  // [춤 시작] plays only when stopped: StemPlayer.play() while playing would jump back to the paused position.
  const playMusic = async (p: StemPlayer) => {
    await p.play();
    const take=markPlaybackStarted(p.position);
    if(take)logPractice('recording',{take,value:'music_started',start:p.position,
      ...(loopRange && p.position>=loopRange.start && p.position<loopRange.end ? {end:loopRange.end} : {})});
  };
  // Pre-music footage is excluded by videoOffset. Music controls stay available
  // until the first Play, after which the take maps to one continuous song range.
  const toggleCapture = () => {
    setTab('camera');
    if(capturePhase==='recording'){requestRecord();return;}
    if(capturePhase!=='idle' || transportLock.current || reviewActive.current)return;
    void perform(async p=>{if(p.playing)await p.pause();requestRecord();});
  };
  const recordingMusic = recordingVideo && !preparingRecording;
  const reset = () => {
    setMix(initialMix(Object.keys(mix)));
    setMaster(0.8);
  };
  const retry = () => {
    setLoadedPlayer(null);
    setError(null);
    setLoading('Reloading layers');
    setPlaying(false);
    setPos(0);
    setLoopRange(null);
    setAnalysis(null);
    setAnalysisNotice('');
    setMaster(0.8);
    setReloading((value) => value + 1);
  };
  const beatIndex = analysis ? lastIndexAtOrBefore(analysis.beats, pos + 0.03, (b) => b.t) : -1;
  const eightIndex = analysis ? lastIndexAtOrBefore(analysis.eights, pos, (e) => e.start) : -1;
  const beat = analysis?.beats[beatIndex],
    eight = analysis?.eights[eightIndex];
  const saveMotif = (withBody: boolean) => {
    if (!onSaveMotif || !duration) return;
    const plan = planFor(
      analysis?.eights,
      analysis?.tempo ?? job.tempo,
      DEFAULT_CONFIG.aggregate.windows['8count_s'],
    );
    const item =
      plan.kind === 'eights'
        ? [...plan.eights].reverse().find((e) => e.start <= pos && pos < e.end)
        : undefined;
    const seconds = plan.kind === 'grid' ? plan.seconds : 4;
    if (plan.kind === 'eights' && !item) return;
    const start = item?.start ?? Math.floor(pos / seconds) * seconds;
    const end = Math.min(duration, item?.end ?? start + seconds);
    if (end <= start) return;
    const view = tracking.getView(),
      usage = view.usage['8count'];
    // A provisional take may be discarded; do not persist its movement in a standalone marker.
    const body =
      withBody &&
      !recordingVideo &&
      playing &&
      view.status?.state === 'tracking' &&
      usage?.tracking_ok
        ? usage.segments
        : undefined;
    onSaveMotif({
      start,
      end,
      eightIndex: item?.index ?? null,
      ...(body && usage ? { body, level: usage.level } : {}),
      mix,
    });
    setSaveRevision((value) => value + 1);
    setSavedMotif(true);
    setTimeout(() => setSavedMotif(false), 2000);
  };
  const [suggestion, setSuggestion] = useState<CreativePrompt | null>(null);
  const [displayProposal, setDisplayProposal] = useState<DisplayProposal | null>(null);
  const [agentChoice, setAgentChoice] = useState<{ id: string; accept: boolean } | null>(null);
  const [accepted, setAccepted] = useState<CreativePrompt | null>(null);
  const lastProposalId = useRef<string | null>(null);
  useEffect(() => {
    if (!displayProposal || lastProposalId.current === displayProposal.id) return;
    lastProposalId.current = displayProposal.id;
    logPractice('suggestion_shown', { proposalId: displayProposal.id, value: displayProposal.title });
  }, [displayProposal, logPractice]);
  const resolveSuggestion = (id: string, accept: boolean) => {
    logPractice('suggestion_response', { proposalId: id, value: accept ? 'accept_requested' : 'dismiss_requested' });
    if (displayProposal?.id === id) {
      setAgentChoice({ id, accept });
      return;
    }
    if (!suggestion || suggestion.id !== id) return;
    logPractice('suggestion_response', { proposalId: id, value: accept ? 'accept' : 'dismiss' });
    if (accept) setAccepted(suggestion);
    setSuggestion(null);
  };
  const name = job.name.replace(/\.[^.]+$/, '');
  if (error || loading) return <ScreenState
    loading={!error}
    icon="alert-circle-outline"
    title={error ? 'Could not open layers' : 'Preparing your music'}
    detail={error || loading}
    action={error ? {title:'Try again', onPress:retry} : undefined}
    back={{title:'Back', onPress:onBack}}
  />;
  return (
    <View style={[s.root,{backgroundColor:'#FFF'}]}>
      <ScrollView style={{flex:1,flexBasis:0,minHeight:0}} contentContainerStyle={[s.content,{paddingHorizontal:32*scale}]} showsVerticalScrollIndicator={false}>
        <View style={{flexDirection:'row',alignItems:'center',gap:8*scale,paddingVertical:16*scale,marginHorizontal:-8*scale,marginBottom:20*scale}}>
          <Pressable accessibilityRole="button" accessibilityLabel={tab==='camera'?'Back to practice':'Back to project'} disabled={recordingVideo || takesBusy>0} onPress={()=>tab==='camera'?setTab('mixer'):onBack()} hitSlop={12}><Icon name="arrow-back" size={24*scale} color={C.text}/></Pressable>
          <View style={{flex:1,gap:4}}><Text numberOfLines={1} style={{fontFamily:'SpaceGrotesk_600SemiBold',fontSize:20*scale}}>{name}</Text><Text style={{fontFamily:'Manrope-Regular',fontSize:12*scale,color:C.sub}}>{tab==='camera'?'Record':'Practice'}</Text></View>
          <Pressable accessibilityRole="button" accessibilityLabel="More practice controls" onPress={()=>setAdvanced(v=>!v)} hitSlop={12}><Icon name="ellipsis-vertical" size={22} color={C.text}/></Pressable>
        </View>
        {tab === 'camera' && (
          <SessionMixerControls mix={mix} master={master} onLayer={patch} onMaster={setMaster} />
        )}
        {
          <View style={tab === 'camera' ? undefined : s.hidden}>
            <WebcamControls
              visible={tab === 'camera'}
              projectId={projectId}
              sessionId={sessionId}
              store={tracking}
              playing={playing}
              loop={loopRange}
              fourCounts={fourCounts}
              getDebug={() => playbackDebug(job.id, latest.current, analysis, player.current?.position ?? pos)}
              getMusic={() => loadedPlayer ? musicState({ song: job.id, title: name, playing: loadedPlayer.playing, position: loadedPlayer.position, duration, master, mix }) : null}
              saveRevision={saveRevision}
              missionTitle={missionTitle}
              server={server}
              canRecord={!!onSaveVideo && capturePhase === 'idle'}
              link={projection}
              recordCommand={recordCommand}
              recording={capturePhase === 'recording'}
              phase={capturePhase}
              onRecord={toggleCapture}
              onMovementSample={(sample) => {
                if (capturePhase !== 'recording' || sample?.recording !== true) return;
                if (!sample || sample.alignment !== 'approximate' || !Number.isFinite(sample.at) || sample.at < 0 ||
                  !Number.isFinite(sample.position) || sample.position < 0 || sample.position > 86400 ||
                  typeof sample.recording !== 'boolean' || !Number.isFinite(sample.speed) || sample.speed < 0 || sample.speed > 100 ||
                  !(sample.extent === null || (Number.isFinite(sample.extent) && sample.extent >= 0 && sample.extent <= 100)) ||
                  !sample.parts || typeof sample.parts !== 'object' || Object.keys(sample.parts).length > 16 ||
                  Object.entries(sample.parts).some(([part, value]) => !['arm_l', 'arm_r', 'leg_l', 'leg_r', 'torso'].includes(part) || !Number.isFinite(value) || value < 0 || value > 100)) return;
                currentTake()?.samples.push(sample);
              }}
              onManualResponse={(id, value) => logPractice('suggestion_response', { proposalId: id, value })}
              onAgent={setDisplayProposal}
              agentChoice={agentChoice}
              onVideo={(event) => {
                if (event.state === 'started' && event.take) {
                  const now = Date.now();
                  takeData.current.set(event.take, { startedAt: now, endedAt: now, samples: [], mix: [mixEvent(now, player.current?.position ?? 0, player.current?.transport.playing ?? false, master, mix)], layerSeconds: {}, sound: { activeSeconds: {}, observedSeconds: {} } });
                  activeTake.current = event.take;
                }
                if ((event.state === 'stopped' || event.state === 'error') && event.take && activeTake.current === event.take) {
                  const t = takeData.current.get(event.take);
                  if (t) t.endedAt = Date.now();
                  activeTake.current = null;
                }
                if (event.state !== 'disconnected') logPractice('recording', { value: event.state, ...(event.take ? { take: event.take } : {}), ...(loopRange ? {start:loopRange.start,end:loopRange.end} : {}) });
                handleVideoEvent(event);
              }}
            />
          </View>
        }
        <DisplaySuggestion proposal={displayProposal} onResolve={resolveSuggestion} />
        {reviewMotif && loadedPlayer && watchPreview && watchPreview.id === reviewTake?.id && <WatchTakePreview ref={previewHandle} key={reviewMotif.id} motif={reviewMotif} audio={loadedPlayer} restore={watchPreview.restore} playing={watchPreview.playing} onProgress={updateWatchPreview} onClose={()=>void closeReview()} onToggle={()=>setWatchPreview(previous=>previous ? {...previous,playing:!previous.playing} : null)} />}
        <TakeList
          takes={takes}
          onRetry={retryTake}
          onReview={capturePhase === 'idle' ? (id) => { void openReview(id); } : undefined}
          onRemove={(id) => {
            const item = takes.find((t) => t.id === id);
            logPractice('discard', { take: id, ...(item?.start != null && item.end != null ? { start: item.start, end: item.end } : {}) });
            removeTake(id);
          }}
        />
        {!!videoNotice && <Text style={s.sub}>{videoNotice}</Text>}
        {/* The mixer stays mounted (watch haptics keep running) and is only hidden on the camera tab. */}
        <View style={tab === 'mixer' ? undefined : s.hidden}>
          <CompactLayerMixer mix={mix} patch={patch} />
          <View style={advanced ? undefined : s.hidden}>
          <View style={s.hero}>
            {composition && (
              <Text style={s.sub}>
                Composition practice · {composition.index + 1} / {composition.ranges.length} Clip
              </Text>
            )}
            <View style={s.tag}>
              <View style={s.statusDot} />
              <Text style={s.tagText}>{Object.keys(mix).length} LAYERS READY</Text>
            </View>
            <Text style={s.title} numberOfLines={2}>
              {name}
            </Text>
            <Text style={s.sub}>
              {job.config.provider === 'lalal'
                ? 'LALAL.AI'
                : job.config.model === 'demo'
                  ? 'Demo track'
                  : job.config.model === 'imported'
                    ? 'Imported layers'
                    : 'Demucs'}{' '}
              · {fmtTime(duration)}
              {analysis?.tempo ? ` · ${Math.round(analysis.tempo)} BPM` : ''}
            </Text>
          </View>
          <SessionIdeas
            suggestion={suggestion}
            accepted={accepted}
            onResolve={resolveSuggestion}
            onPropose={(axes) => setSuggestion(createCreativePrompt(axes))}
          />
          <LayerMixer
            mix={mix}
            master={master}
            playing={playing}
            duration={duration}
            pos={pos}
            levels={levels}
            waveforms={waveforms}
            patch={patch}
            reset={reset}
            setMaster={setMaster}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showWatch }}
            onPress={() => setShowWatch(!showWatch)}
            style={s.watchToggle}
          >
            <View>
              <Text style={s.watchTitle}>Watch controls</Text>
              <Text style={s.small}>Layer controls · beat haptics</Text>
            </View>
            <Text style={s.sub}>{showWatch ? 'Collapse −' : 'View +'}</Text>
          </Pressable>
          <View style={showWatch ? undefined : s.hidden}>
            {loadedPlayer && (
              <WatchMixerCard
                transport={{title:name,rate:playbackRate,playing,position:pos,duration,busy:!!watchPreview || transportBusy || capturePhase === 'starting' || capturePhase === 'stopping',loop:loopRange,loopA:watchLoopA}}
                capture={{phase:capturePhase,preparing:preparingRecording,elapsed:recordElapsed,review:reviewTake ? {id:reviewTake.id,status:reviewTake.status,duration:reviewTake.duration ?? Math.max(0,(reviewTake.end ?? 0)-(reviewTake.start ?? 0)),position:watchPreview?.id === reviewTake.id ? watchPreview.position : 0,playing:watchPreview?.id === reviewTake.id && watchPreview.playing} : null}}
                onReview={(id, action) => {
                  if (id !== reviewTake?.id || capturePhase !== 'idle') return;
                  if (action === 'save') {
                    if (reviewTake.status === 'failed' && reviewTake.canRetry) retryTake(id);
                    else if (reviewTake.status === 'saved') {
                      void closeReview().then(()=>{
                        setDismissedReview(id);
                        logPractice('saved', {take:id,value:'review_confirmed'});
                        onSnapshot?.(withTracking(tracking,latest.current));
                      });
                    }
                  }
                  if ((action === 'discard' || action === 'retake') && !transportLock.current) {
                    const start = reviewTake.start ?? pos;
                    void closeReview().then(() => {
                      setDismissedReview(id); logPractice('discard', {take:id}); removeTake(id);
                      onSnapshot?.(withTracking(tracking,latest.current));
                      if(action==='discard')return;
                      setTab('camera');
                      return perform(async p => { await p.seek(start); await playMusic(p); requestRecord(); });
                    });
                  }
                  if ((action === 'play' || action === 'pause') && reviewTake.status === 'saved' && reviewMotif?.video) {
                    setTab('camera');
                    if (action === 'pause') setWatchPreview(previous => previous ? {...previous,playing:false} : null);
                    else void openReview(id);
                  }
                }}
                onTransport={async (action, value) => {
                  if (reviewActive.current || transportLock.current || capturePhase === 'starting' || capturePhase === 'stopping') return;
                  if (action === 'loopA' && !recordingMusic) { setWatchLoopA(player.current?.position ?? pos); return; }
                  if (action === 'seek' || action === 'back' || action === 'forward') {
                    if (recordingMusic) return;
                    const target = action === 'seek' ? value : (player.current?.position ?? pos)+(action === 'back' ? -5 : 5);
                    if (target !== undefined && Number.isFinite(target)) await seek(Math.max(0, Math.min(duration, target)));
                    return;
                  }
                  await perform(async p => {
                    if ((action === 'rate' || action === 'setRate') && !recordingMusic) {
                      const rates = [.5,.75,1,1.25,1.5];
                      const next = action === 'setRate' ? value : rates[(rates.indexOf(p.playbackRate)+1)%rates.length];
                      if (next !== undefined && Number.isFinite(next) && next >= .5 && next <= 1.5) {
                        await p.setPlaybackRate(next); setPlaybackRate(p.playbackRate);
                      }
                    }
                    if (action === 'play' && !p.playing) await playMusic(p);
                    if (action === 'pause' && p.playing) { if (capturePhase === 'recording') requestRecord(); await p.pause(); }
                    if (action === 'clearLoop' && !recordingMusic) { await p.setLoop(null); setLoopRange(null); setWatchLoopA(null); logPractice('loop',{value:'clear'}); }
                    if (action === 'loopB' && !recordingMusic && watchLoopA !== null && p.position > watchLoopA + .2) {
                      const range={start:watchLoopA,end:p.position}; await p.setLoop(range); setLoopRange(range); logPractice('loop',{...range,value:'set'});
                    }
                  });
                }}
                mix={mix}
                master={master}
                suggestion={displayProposal ?? suggestion}
                notifySuggestion={displayProposal?.kind === 'help'}
                recordAvailable={
                  !!onSaveVideo && !watchPreview &&
                  (capturePhase === 'idle' || capturePhase === 'recording')
                }
                recording={capturePhase === 'recording'}
                onRecord={toggleCapture}
                onSuggestion={resolveSuggestion}
                onCommands={(commands) => {
                  if (reviewActive.current) return;
                  setMix((previous) => applyWatchMixerCommands(previous, commands));
                  setMaster((previous) => applyWatchMasterCommands(previous, commands));
                }}
              />
            )}
            {loadedPlayer && (
              <WatchHapticsCard
                player={loadedPlayer}
                playing={playing}
                rate={playbackRate}
                loopKey={JSON.stringify(loopRange)}
                transportBusy={transportBusy}
              />
            )}
          </View>
          {onSaveMotif && (
            <Pressable accessibilityRole="button" onPress={() => saveMotif(false)} style={s.reset}>
              <Text style={s.resetText}>{savedMotif ? 'Saved ✓' : 'Save this 8-count'}</Text>
            </Pressable>
          )}
          {analysis && (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showAnalysis }}
                style={s.analysisToggle}
                onPress={() => setShowAnalysis((value) => !value)}
              >
                <Text style={s.sub}>Beats and sections</Text>
                <Text style={s.sub}>{showAnalysis ? '−' : '+'}</Text>
              </Pressable>
              {showAnalysis && (
                <View style={s.analysisCard}>
                  {analysis.mood?.overall && (
                    <Text style={s.small}>Track mood · {analysis.mood.overall.topMoods.join(' · ')}</Text>
                  )}
                  {analysis.mood?.sections.filter(section => section.start <= pos && pos < section.end && section.summary).map(section => (
                    <Text key={`${section.start}-${section.end}`} style={s.small}>{section.label} mood · {section.summary!.topMoods.join(' · ')}</Text>
                  ))}
                  {analysis.descriptors?.overall.cues && (
                    <Text style={s.small}>Sound: {analysis.descriptors.overall.cues.moodCandidates.join(' · ')} · {analysis.descriptors.overall.cues.texture.replaceAll('_', ' ')}</Text>
                  )}
                  <View style={s.countRow}>
                    <Text style={s.count}>
                      {beat?.count ?? '–'}
                      <Text style={s.countOf}> / 8</Text>
                    </Text>
                    <Text style={s.sub}>{eight ? `${eight.index + 1} 8-count` : 'Intro'}</Text>
                    <Pressable
                      accessibilityRole="button"
                      disabled={!eight}
                      style={s.reset}
                      onPress={() =>
                        perform(async (p) => {
                          const range = eight
                            ? { start: eight.start, end: Math.min(eight.end, duration) }
                            : null;
                          await p.setLoop(range);
                          setLoopRange(range);
                        })
                      }
                    >
                      <Text style={s.resetText}>Repeat this section</Text>
                    </Pressable>
                  </View>
                  <Timeline a={analysis} pos={pos} loop={loopRange} onSeek={seek} />
                  {analysis.sections.map((section, i) => (
                    <Pressable
                      accessibilityRole="button"
                      key={i}
                      style={s.sectionRow}
                      onPress={() => seek(section.start)}
                    >
                      <Text style={s.sectionLabel}>{section.label}</Text>
                      <Text style={s.sub}>
                        {fmtTime(section.start)} – {fmtTime(section.end)}
                      </Text>
                      <Text style={s.sectionStems} numberOfLines={1}>
                        {section.activeStems.map((stem) => STEM_LABELS[stem] ?? stem).join(' · ')}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </>
          )}
          {!!analysisNotice && <Text style={s.small}>{analysisNotice}</Text>}
          </View>
        </View>
        {takesBusy > 0 && !recordingVideo && (
          <Text style={[s.small, { marginTop: 20 }]}>
            {takesBusy === 1 ? 'A take is still saving.' : `${takesBusy} takes are still saving.`} You can leave once they are saved.
          </Text>
        )}
        {onFinish && advanced && (
          <Pressable
            accessibilityRole="button"
            disabled={recordingVideo || takesBusy > 0}
            onPress={() => {
              void perform(async (p) => {
                await p.pause();
                onFinish(
                  withTracking(tracking, {
                    ...latest.current,
                    position: p.position,
                    ...(analysis && movementSamples.current.length ? { musicMovement: musicMovement(movementSamples.current, mixHistory.current, analysis) } : {}),
                    listened: listened.current,
                    layerSeconds: { ...layerSeconds.current },
                  }),
                );
              });
            }}
            style={[s.primary, { marginTop: 24, alignItems: 'center' }]}
          >
            <Text style={s.primaryText}>End session and save</Text>
          </Pressable>
        )}
      </ScrollView>
      <SessionTransport
        pointA={watchLoopA}
        onPointA={setWatchLoopA}
        onRecord={()=>tab === 'mixer' ? setTab('camera') : toggleCapture()}
        recordLabel={tab === 'mixer' ? 'Record' : capturePhase === 'recording' ? 'Stop recording' : 'Start recording'}
        capturePhase={capturePhase}
        recordElapsed={recordElapsed}
        recordingVideo={recordingVideo}
        preparingRecording={preparingRecording}
        pos={pos}
        duration={duration}
        playing={playing}
        playbackRate={playbackRate}
        transportBusy={transportBusy}
        loopRange={loopRange}
        onLoopChange={(range) =>
          perform(async (p) => {
            await p.setLoop(range);
            setLoopRange(range);
            logPractice('loop', range ? { ...range, value: 'set' } : { value: 'clear' });
          })
        }
        onRateChange={(rate) =>
          perform(async (p) => {
            await p.setPlaybackRate(rate);
            setPlaybackRate(p.playbackRate);
          })
        }
        onPositionChange={setPos}
        onScrubbingChange={setScrubbing}
        onSeek={seek}
        onTogglePlay={() =>
          perform((p) => {
            if (p.playing) {
              if (capturePhase === 'recording') requestRecord();
              return p.pause();
            }
            return playMusic(p);
          })
        }
      />
    </View>
  );
}
type TakeData = { startedAt: number; endedAt: number; samples: MovementSample[]; mix: MixEvent[]; layerSeconds: Record<string, number>; sound: ReturnType<typeof cloneLayerSound> };
/** The playback snapshot plus the camera tab's totals, once anything was tracked (or restored). */
function withTracking(store: LiveTrackingStore, snap: PlaybackSnapshot): PlaybackSnapshot {
  const tracking = store.exportTracking();
  return tracking ? { ...snap, tracking } : snap;
}
