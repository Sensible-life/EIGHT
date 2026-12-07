import { layerAlignmentReport } from '../../analysis/layerPresentation';
import { useLayerAnalyses } from '../../analysis/LayerAnalysisProvider';
import { buildDecisionContext, mergeDecisionFeedback, validDecisionFeedback } from '../../analysis/decisionContext';
import { Text } from '../../components/ui/text';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Pressable, View } from 'react-native';
import { floorTransform, ImageHeatmap, type Point } from '../../projection/heatmap';
import { DEFAULT_CONFIG } from '../../tracking/config';
import { buildPacket } from '../../tracking/display';
import { nearbyFourCounts, type FourCount } from '../../tracking/fourCount';
import type { LiveTrackingStore } from '../../tracking/store';
import type { MovementSample } from '../../analysis/practiceEvents';
import { timelineRecordedUsage } from '../../analysis/recordedUsage';
import { takeAttempts } from '../../analysis/takeAttempts';
import { compareTimelineRepetition, runTimelineRepetition, timelineMotionWindows, timelineRevision, type TimelineRepetition } from '../../analysis/timelineMotion';
import type { RemoteStrip, WebcamVideoEvent } from '../session/useSessionRecording';
import { C } from '../../theme';
import { useLibrary } from '../../state/LibraryProvider';
import type { Session } from '../../state/model';
import { ui } from '../../ui/styles';
import { displayRoom } from '../../storage/displayRoom';
import { uploadFrameEvidence } from '../../editor/frameEvidence';
import { createMusicLink, type MusicState } from '../../projection/musicLink';

export type DisplayProposal = {
  id: string;
  kind: 'help' | 'suggestion';
  title: string;
  detail: string;
  symbol: string;
  reason?: string;
};
const parts = ['arm_l', 'arm_r', 'leg_l', 'leg_r'] as const;
function usageHistory(sessions: Session[]) {
  const sums = Object.fromEntries(parts.map((part) => [part, { score: 0, observed: 0 }])) as Record<
    (typeof parts)[number],
    { score: number; observed: number }
  >;
  for (const session of sessions) {
    if (!session.tracking || session.tracking.trackedMs < 30000) continue;
    for (const part of parts) {
      sums[part].score += session.tracking.totals.score[part] ?? 0;
      sums[part].observed += session.tracking.totals.observed[part] ?? 0;
    }
  }
  // Compare only if all four parts were observed; absence is not inactivity.
  if (parts.some((part) => sums[part].observed === 0)) return undefined;
  const values = parts.map((part) => Math.max(0, sums[part].score / sums[part].observed));
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return undefined;
  return Object.fromEntries(parts.map((part, index) => [part, values[index] / total]));
}
/** What the session screen can ask of the display connection. */
export type ProjectionLink = {
  /** The phone saved (or gave up on) a take: the server may delete its copy. */
  release: (take: string) => void;
};
const TAKE = /^[a-f0-9]{32}$/;
function strip(value: any, base: string): RemoteStrip | undefined {
  const ints = ['columns', 'count', 'tileWidth', 'tileHeight'] as const;
  if (!value || typeof value.url !== 'string' || !value.url.startsWith('/') || !(value.interval > 0)) return undefined;
  if (ints.some(key => !Number.isInteger(value[key]) || value[key] <= 0)) return undefined;
  return { url: base + value.url, columns: value.columns, count: value.count, interval: value.interval, tileWidth: value.tileWidth, tileHeight: value.tileHeight };
}
type RepetitionState = { revision: string; value: TimelineRepetition | null; sent: boolean };
function sendRepetition(socket: WebSocket | null, current: RepetitionState) {
  if (!current.value || current.sent || socket?.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify({ type: 'timeline_repetition', value: current.value }));
  current.sent = true;
}
export default function ProjectionCard({
  projectId,
  sessionId,
  store,
  server,
  playing,
  recording,
  corners,
  loop,
  saveRevision,
  fourCounts,
  missionTitle,
  onAgent,
  choice,
  recordCommand,
  onVideo,
  onMovementSample,
  onManualResponse,
  getDebug,
  getMusic,
  linkRef,
  preview = false,
  onPreview,
}: {
  preview?: boolean;
  onPreview?: (uri: string | null) => void;
  projectId: string;
  sessionId: string;
  store: LiveTrackingStore;
  server: string;
  playing: boolean;
  recording: boolean;
  corners: Point[];
  loop: { start: number; end: number } | null;
  saveRevision: number;
  fourCounts: FourCount[];
  missionTitle?: string;
  onAgent: (proposal: DisplayProposal | null) => void;
  choice: { id: string; accept: boolean } | null;
  recordCommand?: number;
  onMovementSample?: (sample: MovementSample) => void;
  onManualResponse?: (id: string, value: 'accept' | 'dismiss') => void;
  getDebug?: () => import('../../analysis/debugPlayback').PlaybackDebug;
  /** The song and mix for the display's layer panel; null when no song is loaded. */
  getMusic?: () => MusicState | null;
  onVideo?: (event: WebcamVideoEvent) => void;
  linkRef?: Ref<ProjectionLink>;
}) {
  const { data, updateExtras } = useLibrary();
  const allLayerAnalyses = useLayerAnalyses();
  const layerAnalysis = allLayerAnalyses[projectId];
  const evidenceMotifs = useRef(data.extras?.motifs ?? []);
  useEffect(() => { evidenceMotifs.current = (data.extras?.motifs ?? []).filter(m => m.projectId === projectId); }, [data.extras?.motifs, projectId]);
  const evidenceBusy = useRef(false);
  const historyRef = useRef<{
    projectId?: string;
    sessionId?: string;
    availableLayers?: string[];
    projectUsage?: Record<string, number>;
    overallUsage?: Record<string, number>;
    timelineUsage: ReturnType<typeof timelineRecordedUsage>;
    interventionAttempts: ReturnType<typeof takeAttempts>;
  }>({ timelineUsage: null, interventionAttempts: [] });
  useEffect(() => {
    const past = data.sessions.filter((session) => session.id !== sessionId);
    historyRef.current = {
      projectId, sessionId,
      availableLayers: Object.keys(data.extras?.layerRhythms?.find(r => r.projectId === projectId)?.features.stems ?? {}),
      projectUsage: usageHistory(past.filter((session) => session.projectId === projectId)),
      overallUsage: usageHistory(past),
      timelineUsage: timelineRecordedUsage(data.extras?.motifs ?? [], data.extras?.timelines.find(t=>t.projectId===projectId)?.clips ?? [], projectId),
      interventionAttempts: takeAttempts(data.sessions.find(session=>session.id===sessionId)?.practiceEvents ?? []),
    };
  }, [data.sessions, data.extras?.motifs, data.extras?.timelines, data.extras?.layerRhythms, projectId, sessionId]);
  const [enabled, setEnabled] = useState(true),
    [status, setStatus] = useState('');
  const [room] = useState(displayRoom); // the same room every session: the display page can stay open
  const previewRef = useRef({enabled: preview, receive: onPreview});
  useEffect(() => { previewRef.current = {enabled: preview, receive: onPreview}; }, [preview,onPreview]);
  const heat = useRef(new ImageHeatmap()),
    live = useRef(playing),
    recordingRef = useRef(recording),
    contextRef = useRef({ loop, saveRevision, fourCounts }),
    calibrated = useRef(false);
  const manualProposal = useRef<string | null>(null);
  const debugRequested = useRef(false), debugSentAt = useRef(0), debugCallback = useRef(getDebug);
  useEffect(() => { debugCallback.current = getDebug; }, [getDebug]);
  const musicCallback = useRef(getMusic);
  useEffect(() => { musicCallback.current = getMusic; }, [getMusic]);
  const socketRef = useRef<WebSocket | null>(null),
    agentCallback = useRef(onAgent);
  const layerPacket = useRef('');
  const decisionPacket = useRef('');
  const persistFeedback = useRef(updateExtras);
  useEffect(() => { persistFeedback.current = updateExtras; }, [updateExtras]);
  useEffect(() => {
    const encoded = JSON.stringify({type:'decision_context',value:buildDecisionContext(data,projectId,allLayerAnalyses)});
    if(encoded===decisionPacket.current)return;
    decisionPacket.current=encoded;
    if(socketRef.current?.readyState===WebSocket.OPEN)socketRef.current.send(encoded);
  }, [data, projectId, allLayerAnalyses]);
  useEffect(() => {
    layerPacket.current = JSON.stringify({type:'layer_alignment', value:{
      version:1, projectId, revision:layerAnalysis?.revision ?? 'pending',
      ...layerAlignmentReport(layerAnalysis ? [layerAnalysis] : [], data.extras?.timelines.some(t => t.projectId === projectId) ? 1 : 0),
      windows:(layerAnalysis?.windows ?? []).slice(-6).map(({part,start,end,sourceStart,sourceEnd,confirmed,status,reason,margin,scores,basis,mixKnownFraction}) => ({part,start,end,sourceStart,sourceEnd,confirmed,status,reason,margin,scores,basis,mixKnownFraction})),
    }});
    if (socketRef.current?.readyState === WebSocket.OPEN) socketRef.current.send(layerPacket.current);
  }, [layerAnalysis, projectId, data.extras?.timelines]);
  // The newest take compared with the other videos on this project's timeline (diagnostic for the Inspector).
  // Sent only when the timeline or a take changes, in its own message: it does not fit the 4×/s packet.
  const repetition = useRef<RepetitionState>({ revision: '', value: null, sent: false });
  const motifs = data.extras?.motifs, timelineClips = data.extras?.timelines.find(t => t.projectId === projectId)?.clips;
  useEffect(() => {
    const all = motifs ?? [], clips = timelineClips ?? [];
    const revision = timelineRevision(all, clips);
    if (revision === repetition.current.revision) return;
    repetition.current = { revision, value: null, sent: false };
    const run = compareTimelineRepetition(timelineMotionWindows(all, clips), revision);
    void runTimelineRepetition(run, () => repetition.current.revision !== revision).then(value => {
      if (!value || repetition.current.revision !== revision) return;
      repetition.current = { revision, value, sent: false };
      sendRepetition(socketRef.current, repetition.current);
    }).catch(() => {});
  }, [motifs, timelineClips]);
  const responseCallback = useRef(onManualResponse);
  useEffect(() => { responseCallback.current = onManualResponse; }, [onManualResponse]);
  const sampleCallback = useRef(onMovementSample);
  useEffect(() => { sampleCallback.current = onMovementSample; }, [onMovementSample]);
  const videoCallback = useRef(onVideo),
    lastCommand = useRef(recordCommand);
  // The camera only: a stopped take transfers in the background and the camera is free again at once.
  const remotePhase = useRef<'idle' | 'starting' | 'recording' | 'stopping'>('idle');
  const remoteTake = useRef<string | null>(null);
  const startedTakes = useRef(new Set<string>());
  const recordTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearRecordTimeout = () => {
    if (recordTimeout.current) clearTimeout(recordTimeout.current);
    recordTimeout.current = null;
  };
  const armTimeout = (ms: number) => {
    clearRecordTimeout();
    recordTimeout.current = setTimeout(() => {
      const take = remoteTake.current;
      remotePhase.current = 'idle';
      remoteTake.current = null;
      videoCallback.current?.({
        state: 'error',
        value: 'Webcam did not respond. Check the display before recording again.',
        ...(take ? { take } : {}),
      });
    }, ms);
  };
  useImperativeHandle(linkRef, () => ({
    release: (take) => {
      if (TAKE.test(take) && socketRef.current?.readyState === WebSocket.OPEN)
        socketRef.current.send(JSON.stringify({ type: 'record_release', take }));
    },
  }), []);
  useEffect(() => {
    videoCallback.current = onVideo;
  }, [onVideo]);
  useEffect(() => {
    if (lastCommand.current === recordCommand) return;
    lastCommand.current = recordCommand;
    if (socketRef.current?.readyState !== WebSocket.OPEN) {
      videoCallback.current?.({ state: 'error', value: 'Connect the display first.' });
      return;
    }
    if (remotePhase.current === 'starting' || remotePhase.current === 'stopping') return;
    const stopping = remotePhase.current === 'recording';
    remotePhase.current = stopping ? 'stopping' : 'starting';
    if (!stopping) videoCallback.current?.({ state: 'pending', value: '' });
    armTimeout(stopping ? 30000 : 15000);
    socketRef.current.send(
      JSON.stringify({ type: 'record_command', action: stopping ? 'stop' : 'start' }),
    );
  }, [recordCommand, recording]);
  useEffect(() => {
    agentCallback.current = onAgent;
  }, [onAgent]);
  useEffect(() => {
    if (choice && socketRef.current?.readyState === WebSocket.OPEN)
      socketRef.current.send(
        JSON.stringify({
          type: manualProposal.current === choice.id ? 'intervention_response' : 'agent_response',
          proposalId: choice.id,
          choice: choice.accept ? 'accept' : 'dismiss',
        }),
      );
  }, [choice]);
  useEffect(() => {
    live.current = playing;
  }, [playing]);
  useEffect(() => {
    recordingRef.current = recording;
  }, [recording]);
  useEffect(() => {
    contextRef.current = { loop, saveRevision, fourCounts };
  }, [loop, saveRevision, fourCounts]);
  useEffect(() => {
    const transform = floorTransform(corners);
    calibrated.current = !!transform;
    heat.current = new ImageHeatmap(transform);
  }, [corners]);
  const base = server.trim().replace(/\/$/, '');
  const localBase = base.replace(/^(https?:\/\/)(?:\[[^\]]+\]|[^/:]+)(:\d+)?$/, '$1localhost$2');
  useEffect(() => {
    if (!enabled) return;
    let socket: WebSocket;
    try {
      socket = new WebSocket(`${base.replace(/^http/, 'ws')}/projection/ws/${room}/publish`);
    } catch {
      void Promise.resolve().then(() => setStatus('Check the server address.'));
      return;
    }
    socketRef.current = socket;
    const musicLink = createMusicLink(); // a new connection starts again from rev 1
    socket.onopen = () => {
      setStatus('Connected to server. Open a display address to view.');
      if (layerPacket.current) socket.send(layerPacket.current);
      if (decisionPacket.current) socket.send(decisionPacket.current);
      repetition.current.sent = false; // a new connection starts without the comparison
      sendRepetition(socket, repetition.current);
    };
    socket.onmessage = (event) => {
      try {
        const packet = JSON.parse(event.data);
        if (packet.type === 'music_resend') { musicLink.resend(); return; }
        if (packet.type === 'camera_preview') { if (previewRef.current.enabled && typeof packet.image === 'string' && packet.image.startsWith('data:image/jpeg;base64,') && packet.image.length < 65000) previewRef.current.receive?.(packet.image); return; }
        if (packet.type === 'frame_evidence_request') {
          if (!evidenceBusy.current) {
            evidenceBusy.current = true;
            void uploadFrameEvidence(base, room, packet, evidenceMotifs.current).finally(() => { evidenceBusy.current = false; });
          }
          return;
        }
        if (packet.type === 'debug_request') { debugRequested.current = packet.enabled === true; return; }
        if (packet.type === 'analysis_sample') {
          const {type: _type, ...sample} = packet;
          sampleCallback.current?.(sample);
          return;
        }
        if (packet.type === 'record_event') {
          if (!['started', 'stopped', 'saved', 'error'].includes(packet.state)) return;
          const take = typeof packet.take === 'string' && TAKE.test(packet.take) ? packet.take : undefined;
          if (packet.state !== 'error' && !take) return;
          if (packet.state === 'started') {
            clearRecordTimeout();
            remotePhase.current = 'recording';
            remoteTake.current = take!;
            startedTakes.current.add(take!);
          } else if (packet.state === 'stopped' || (packet.state === 'error' && (!take || take === remoteTake.current || !startedTakes.current.has(take)))) {
            // The take holding the camera (or the one that failed to start). Upload errors of earlier takes
            // leave the camera and the take now recording alone.
            clearRecordTimeout();
            remotePhase.current = 'idle';
            remoteTake.current = null;
          }
          if (packet.state === 'saved' && (typeof packet.url !== 'string' || !packet.url.startsWith('/'))) return;
          const shown = strip(packet.strip, base);
          videoCallback.current?.({
            state: packet.state,
            value: packet.state === 'saved' ? base + packet.url : String(packet.message ?? ''),
            ...(take ? { take } : {}),
            ...(packet.state === 'stopped' && Array.isArray(packet.motionWindows) ? { motionWindows: packet.motionWindows } : {}),
            ...(packet.state === 'saved' && shown ? { strip: shown } : {}),
          });
          return;
        }
        if (validDecisionFeedback(packet.decisionFeedback)) {
          const feedback=packet.decisionFeedback;
          persistFeedback.current(e=>{
            const next=mergeDecisionFeedback(e.decisionFeedback??[],feedback);
            return next===e.decisionFeedback ? e : {...e,decisionFeedback:next};
          });
        }
        if (packet.type === 'study_state' || packet.type === 'intervention_decision') return;
        const proposal = packet?.agent?.proposal;
        if (packet.type === 'manual_intervention') {
          if (manualProposal.current && (packet.agent?.state === 'accepted' || packet.agent?.state === 'dismissed'))
            responseCallback.current?.(manualProposal.current, packet.agent.state === 'accepted' ? 'accept' : 'dismiss');
          manualProposal.current = typeof proposal?.id === 'string' ? proposal.id : null;
        } else if (manualProposal.current) return;
        agentCallback.current(
          proposal &&
            typeof proposal.id === 'string' &&
            (proposal.kind === 'help' || proposal.kind === 'suggestion')
            ? proposal
            : null,
        );
      } catch {}
    };
    socket.onerror = () => setStatus('Could not connect. Check the server address and Wi-Fi.');
    socket.onclose = () => {
      setStatus('Connection closed. Start it again.');
      // The server drops every take of this phone when it leaves, including those still transferring.
      remotePhase.current = 'idle';
      remoteTake.current = null;
      startedTakes.current.clear();
      clearRecordTimeout();
      videoCallback.current?.({ state: 'disconnected', value: 'Display connection lost.' });
    };
    const timer = setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) return;
      socket.send(JSON.stringify({type: 'preview_request', enabled: previewRef.current.enabled}));
      const view = store.getView(),
        active =
          recordingRef.current &&
          live.current &&
          view.status?.state === 'tracking' &&
          !!view.usage['8count']?.tracking_ok &&
          !!view.pose &&
          Date.now() - view.pose.t < 500;
      const music = store.getMusicSnapshot(),
        labeler = store.labeler,
        windows = DEFAULT_CONFIG.aggregate.windows;
      const now = Date.now();
      const debug = debugRequested.current && now - debugSentAt.current >= 1000 ? debugCallback.current?.() : undefined;
      if (debug) debugSentAt.current = now;
      // The same packet the webcam display builds (tracking/display.ts): rings, movement words, what is lacking and tried.
      const packet = buildPacket(
        {
          source: 'phone',
          active,
          cells: heat.current.update(view.pose, active, Date.now()),
          label: active ? labeler.label() : null,
          usage: view.usage,
          zones30: labeler.zoneShares(windows.recent_s),
          zones8: labeler.zoneShares(windows['8count_s']),
          answering: false,
        },
        DEFAULT_CONFIG,
      );
      socket.send(
        JSON.stringify({
          ...packet,
          calibrated: calibrated.current,
          missionTitle,
          context: {
            position: music?.position ?? null,
            playing: music?.playing === true,
            loop: contextRef.current.loop,
            rate: music?.rate ?? 1,
            beatWindows: music ? nearbyFourCounts(contextRef.current.fourCounts, music.position) : [],
            saveRevision: contextRef.current.saveRevision,
            clock: Date.now(), // take times are on this clock: the server measures time since the last take with it
            ...historyRef.current,
            ...(debug && { debug }),
          },
          recording: recordingRef.current,
        }),
      );
      try { // the panel is extra: a problem with the music must never stop the movement link
        for (const message of musicLink.next(musicCallback.current?.() ?? null, now)) socket.send(JSON.stringify(message));
      } catch (error) {
        console.warn('display music not sent', error);
      }
    }, 250);
    return () => {
      clearInterval(timer);
      clearRecordTimeout();
      socketRef.current = null;
      debugRequested.current = false;
      agentCallback.current(null);
      if (socket.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({ active: false, cells: Array(64).fill(0) }));
      socket.close();
    };
  }, [enabled, base, room, store, missionTitle]);
  return (
    <View style={{ gap: 8, padding: 16, borderRadius: 16, backgroundColor: C.card }}>
      <Text style={ui.h3}>Connect projection display</Text>
      <Text style={ui.body}>
        Open the address below in the projector browser on the same Wi-Fi network.
      </Text>
      <Text style={ui.small}>On the computer running the server, open this address once and keep it open (or bookmark it). It stays the same for this phone; the page reconnects by itself.</Text>
      <Text selectable style={ui.link}>
        {localBase}/display?room={room}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          if (!enabled) heat.current = new ImageHeatmap(floorTransform(corners));
          setEnabled(!enabled);
        }}
      >
        <Text style={ui.link}>{enabled ? 'Stop projection' : 'Start projection'}</Text>
      </Pressable>
      {!!status && <Text style={ui.small}>{status}</Text>}
      <Text style={ui.small}>
        Open this address on the webcam computer. Each take is converted on the server and saved to
        this phone automatically; you can record the next take while earlier ones are still saving.
      </Text>
    </View>
  );
}
