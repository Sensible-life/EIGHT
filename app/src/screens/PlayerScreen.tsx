import { DisplaySuggestion } from '../features/session/DisplaySuggestion';
import { SessionIdeas } from '../features/session/SessionIdeas';
import { LayerMixer } from '../features/session/LayerMixer';
import { useSessionRecording, type SaveRecording } from '../features/session/useSessionRecording';
import { SessionTransport } from '../features/session/SessionTransport';
import { playerStyles as s } from '../features/session/playerStyles';
import { Text } from '../components/ui/text';
import { createCreativePrompt, type CreativePrompt } from '../agent/prompts';
import { Icon } from '../components/ui/icon';
import { displayMessage } from '../ui/displayMessage';
import VideoPreview from '../components/shared/VideoPreview';
import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, ScrollView, View } from 'react-native';
import { Analysis, api, Job, lastIndexAtOrBefore } from '../api';
import { crossedLoop } from '../audio/composition';
import { initialMix, layerGain, Mix } from '../audio/mix';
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
import type { DisplayProposal } from '../features/tracking/ProjectionCard';
import { DEFAULT_CONFIG } from '../tracking/config';
import { LiveTrackingStore } from '../tracking/store';
import { planFor } from '../tracking/windows';

const TABS = [
  ['mixer', 'Mixer'],
  ['camera', 'Webcam'],
] as const;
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
}: Props) {
  const { ensureWatch } = useDevice();
  useEffect(() => {
    void ensureWatch();
  }, [ensureWatch]);
  useKeepAwake();
  const [initial] = useState(initialSnapshot);
  const listened = useRef(initial?.listened ?? 0);
  const layerSeconds = useRef<Record<string, number>>({ ...initial?.layerSeconds });
  const latest = useRef<PlaybackSnapshot>({
    position: initial?.position ?? 0,
    duration: initial?.duration ?? 0,
    mix: initial?.mix ?? {},
    master: initial?.master ?? 0.8,
    loop: initial?.loop ?? null,
    listened: initial?.listened ?? 0,
    layerSeconds: { ...initial?.layerSeconds },
  });
  const player = useRef<StemPlayer | null>(null);
  const [loadedPlayer, setLoadedPlayer] = useState<StemPlayer | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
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
    videoNotice,
    recordCommand,
    draft,
    savingVideo,
    recordElapsed,
    requestRecord,
    updateRecordingPosition,
    markPlaybackStarted,
    handleVideoEvent,
    discardDraft,
    saveDraft,
  } = useSessionRecording({
    player,
    tracking,
    duration,
    mix,
    playbackRate,
    loopRange,
    onSaveVideo,
    onSaved: () => setSaveRevision((value) => value + 1),
  });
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
        p.onEnded = () => {
          if (alive) {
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
            )
              setAnalysis(result);
            else if (alive) setAnalysisNotice('The layer mixer works without beat data.');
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
            playing: loadedPlayer.playing,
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
  }, [playing, scrubbing, composition, loopRange, updateRecordingPosition]);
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
      ...(composition && { composition }),
    };
  }, [pos, duration, mix, master, loopRange, composition, playbackRate]);
  useEffect(() => {
    if (!playing) return;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now(),
        seconds = Math.min(1.5, (now - last) / 1000);
      last = now;
      if (!player.current?.playing || AppState.currentState === 'background') return;
      listened.current += seconds;
      const snap = latest.current;
      if (snap.master > 0)
        for (const stem of Object.keys(snap.mix))
          if (layerGain(snap.mix, stem) > 0)
            layerSeconds.current[stem] = (layerSeconds.current[stem] ?? 0) + seconds;
      latest.current = {
        ...snap,
        listened: listened.current,
        layerSeconds: { ...layerSeconds.current },
      };
    }, 500);
    return () => clearInterval(timer);
  }, [playing]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (latest.current.duration > 0) onSnapshot?.(withTracking(tracking, latest.current));
    }, 5000);
    return () => {
      clearInterval(timer);
      if (latest.current.duration > 0) onSnapshot?.(withTracking(tracking, latest.current));
    };
  }, [onSnapshot, tracking]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        player.current?.pause();
        setPlaying(false);
        if (player.current) setPos(player.current.position);
        if (latest.current.duration > 0) onSnapshot?.(withTracking(tracking, latest.current));
      }
    });
    return () => subscription.remove();
  }, [onSnapshot, tracking]);
  const patch = (stem: string, changes: Partial<Mix[string]>) =>
    setMix((value) => ({ ...value, [stem]: { ...value[stem], ...changes } }));
  const perform = async (action: (p: StemPlayer) => Promise<void> | void) => {
    const p = player.current;
    if (!p || transportLock.current) return;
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
  const seek = (time: number) => {
    lastPosition.current = null;
    return perform((p) => p.seek(time));
  };
  // [춤 시작] plays only when stopped: StemPlayer.play() while playing would jump back to the paused position.
  const playMusic = async (p: StemPlayer) => {
    await p.play();
    markPlaybackStarted(p.position);
  };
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
  const resolveSuggestion = (id: string, accept: boolean) => {
    if (displayProposal?.id === id) {
      setAgentChoice({ id, accept });
      return;
    }
    if (!suggestion || suggestion.id !== id) return;
    if (accept) setAccepted(suggestion);
    setSuggestion(null);
  };
  const name = job.name.replace(/\.[^.]+$/, '');
  if (error || loading)
    return (
      <View style={s.center}>
        <Text style={s.eyebrow}>CHOREOLAYER / SESSION</Text>
        {error ? (
          <>
            <Text style={s.errorTitle}>Could not open layers</Text>
            <Text style={s.error}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={retry} style={s.primary}>
              <Text style={s.primaryText}>Try again</Text>
            </Pressable>
          </>
        ) : (
          <>
            <ActivityIndicator color={C.accent} size="large" />
            <Text style={s.loadText}>{loading}</Text>
            <Text style={s.small}>Layers play together once loaded.</Text>
          </>
        )}
        <Pressable accessibilityRole="button" onPress={onBack} style={s.backButton}>
          <Text style={s.sub}>‹ Back to home</Text>
        </Pressable>
      </View>
    );
  return (
    <View style={s.root}>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <View style={s.top}>
          <Pressable
            accessibilityRole="button"
            disabled={recordingVideo}
            onPress={onBack}
            hitSlop={12}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 }}
          >
            <Icon name="arrow-back" size={21} color={C.text} />
            <Text style={s.back}>Save and exit</Text>
          </Pressable>
          <Text style={s.eyebrow}>MY SESSION</Text>
        </View>
        {!!missionTitle && (
          <Text style={[s.watchTitle, { marginBottom: 10 }]}>Mission · {missionTitle}</Text>
        )}
        <View style={s.tabs}>
          {TABS.map(([key, title]) => (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === key }}
              disabled={recordingVideo}
              onPress={() => setTab(key)}
              style={[s.tab, tab === key && s.tabOn]}
            >
              <Text style={[s.tabText, tab === key && s.tabTextOn]}>{title}</Text>
            </Pressable>
          ))}
        </View>
        {tab === 'camera' && (
          <SessionMixerControls mix={mix} master={master} onLayer={patch} onMaster={setMaster} />
        )}
        {
          <View style={tab === 'camera' ? undefined : s.hidden}>
            <WebcamControls
              projectId={projectId}
              sessionId={sessionId}
              store={tracking}
              playing={playing}
              loop={loopRange}
              saveRevision={saveRevision}
              missionTitle={missionTitle}
              server={server}
              canRecord={!!onSaveVideo && !draft && capturePhase === 'idle'}
              recordCommand={recordCommand}
              recording={capturePhase === 'recording'}
              phase={capturePhase}
              onRecord={requestRecord}
              onAgent={setDisplayProposal}
              agentChoice={agentChoice}
              onVideo={handleVideoEvent}
            />
          </View>
        }
        <DisplaySuggestion proposal={displayProposal} onResolve={resolveSuggestion} />
        {draft && (
          <View style={{ gap: 10, marginTop: 14 }}>
            <Text style={s.section}>Review recording</Text>
            <VideoPreview uri={draft.uri} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                accessibilityRole="button"
                disabled={savingVideo}
                style={s.reset}
                onPress={discardDraft}
              >
                <Text style={s.resetText}>Discard</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={savingVideo}
                style={s.primary}
                onPress={saveDraft}
              >
                <Text style={s.primaryText}>{savingVideo ? 'Saving…' : 'Save video'}</Text>
              </Pressable>
            </View>
          </View>
        )}
        {!!videoNotice && <Text style={s.sub}>{videoNotice}</Text>}
        {/* The mixer stays mounted (watch haptics keep running) and is only hidden on the camera tab. */}
        <View style={tab === 'mixer' ? undefined : s.hidden}>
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
                mix={mix}
                master={master}
                suggestion={displayProposal ?? suggestion}
                notifySuggestion={displayProposal?.kind === 'help'}
                recordAvailable={
                  !draft &&
                  !!onSaveVideo &&
                  (capturePhase === 'idle' || capturePhase === 'recording')
                }
                recording={capturePhase === 'recording'}
                onRecord={requestRecord}
                onSuggestion={resolveSuggestion}
                onCommands={(commands) => {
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
        {onFinish && (
          <Pressable
            accessibilityRole="button"
            disabled={recordingVideo}
            onPress={() => {
              void perform(async (p) => {
                await p.pause();
                onFinish(
                  withTracking(tracking, {
                    ...latest.current,
                    position: p.position,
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
        capturePhase={capturePhase}
        recordElapsed={recordElapsed}
        recordingVideo={recordingVideo}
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
/** The playback snapshot plus the camera tab's totals, once anything was tracked (or restored). */
function withTracking(store: LiveTrackingStore, snap: PlaybackSnapshot): PlaybackSnapshot {
  const tracking = store.exportTracking();
  return tracking ? { ...snap, tracking } : snap;
}
