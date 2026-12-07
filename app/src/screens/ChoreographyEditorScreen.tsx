import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { Text } from '../components/ui/text';
import { Icon, type IconName } from '../components/ui/icon';
import { Empty } from '../components/shared/EmptyState';
import { Page } from '../components/layout/Page';
import { StemPlayer } from '../audio/StemPlayer';
import { renderChoreography } from '../editor/render';
import { createFilmstrip } from '../editor/filmstrip';
import {
  clipAt,
  clipEnd,
  insertClip,
  placeRecordedTake,
  reorderClips,
  splitClip,
  videoTimeAt,
  type TimelineClip,
  type TimelineDraft,
} from '../editor/timeline';
import { clampZoom, clockLabel, ZOOM_DEFAULT, zoomBounds } from '../editor/timelineView';
import { EditorPreview, type PreviewLayer } from '../features/editor/EditorPreview';
import { ExportSheet, FocusLayersSheet } from '../features/editor/EditorSheets';
import { TimelineEditor, type ClipMedia } from '../features/editor/TimelineEditor';
import { VideoPicker } from '../features/editor/VideoPicker';
import { useWorkspaceScale } from '../features/workspace/design';
import { E } from '../features/editor/editorTheme';
import { useMediaUris } from '../features/editor/useMediaUris';
import { pickAndImportVideo } from '../features/workspace/importVideo';
import { useLibrary } from '../state/LibraryProvider';
import { deleteMedia, resolveMedia } from '../storage/media';
import { displayMessage } from '../ui/displayMessage';

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const NO_CLIPS: TimelineClip[] = [];
const FRAME = 1 / 30;
const MAX_HISTORY = 50;

function ToolButton({ icon, label, onPress, disabled }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{ flex: 1, minWidth: 64, borderWidth:1,borderColor:E.line,borderRadius:14, minHeight: 54, alignItems: 'center', justifyContent: 'center', gap: 5, opacity: disabled ? 0.35 : 1 }}
    >
      <Icon name={icon} color={E.accent} size={22} />
      <Text style={{ color: E.accent, fontFamily:'Manrope-Regular',fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}
function IconButton({ icon, label, onPress, disabled, size = 24 }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean; size?: number }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} hitSlop={8} onPress={onPress}
      style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.35 : 1 }}>
      <Icon name={icon} size={size} color={E.accent} />
    </Pressable>
  );
}

/**
 * The choreography editor (CapCut-style, editing only): a preview on top, a timeline with a fixed playhead,
 * the project's videos as one track and the music as an audio track. Recorded takes arrive on the timeline
 * by themselves; here they are moved through, trimmed, split, reordered, deleted, and exported as one MP4.
 */
export default function ChoreographyEditorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, updateExtras } = useLibrary();
  const scale=useWorkspaceScale();
  const [previewRate,setPreviewRate]=useState(1);
  const { width: screenWidth } = useWindowDimensions();
  const project = data.projects.find((p) => p.id === id);
  const server = project?.server || data.server;
  const motifs = data.extras?.motifs;
  const videos = useMemo(() => (motifs ?? []).filter((m) => m.projectId === id && !!m.video), [motifs, id]);
  const byId = useMemo(() => new Map(videos.map((v) => [v.id, v])), [videos]);
  const draft = data.extras?.timelines.find((t) => t.projectId === id);
  const clips = draft?.clips ?? NO_CLIPS;

  const [duration, setDuration] = useState(0);
  const [envelope, setEnvelope] = useState<number[]>([]);
  const [loadError, setLoadError] = useState('');
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [pps, setPps] = useState(ZOOM_DEFAULT);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [trim, setTrim] = useState<{ clip: TimelineClip; edge: 'start' | 'end' } | null>(null);
  const [history, setHistory] = useState<{ past: TimelineClip[][]; future: TimelineClip[][] }>({ past: [], future: [] });
  const [sheet, setSheet] = useState<null | 'picker' | 'layers' | 'export'>(null);
  const [message, setMessage] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState('');
  const player = useRef<StemPlayer | null>(null);
  const alive = useRef(true);
  const timeRef = useRef(0);
  const pendingTime = useRef<number | null>(null);
  const frame = useRef<number | null>(null);
  const suspendPreview = useCallback(() => {
    const p = player.current;
    if (p) {
      void p.pause();
      timeRef.current = p.position;
      setTime(p.position);
    }
    setPlaying(false);
  }, []);
  useFocusEffect(useCallback(() => suspendPreview, [suspendPreview]));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') suspendPreview();
    });
    return () => subscription.remove();
  }, [suspendPreview]);

  // ── Music: the audio layer under the videos ──
  const filesKey = JSON.stringify(project?.job.files ?? {});
  useEffect(() => {
    alive.current = true;
    const p = new StemPlayer();
    player.current = p;
    let active = true;
    const releases: (() => void)[] = [];
    void (async () => {
      const files: Record<string, string> = JSON.parse(filesKey);
      const entries = Object.entries(files).filter(([key]) => key !== 'mix');
      if (!entries.length && files.mix) entries.push(['mix', files.mix]);
      const resolved: Record<string, string> = {};
      for (const [name, uri] of entries) {
        const item = await resolveMedia(uri);
        if (!active) { item.release(); return; }
        releases.push(item.release);
        resolved[name] = item.uri;
      }
      await p.load(resolved);
      if (!active) return;
      p.onEnded = () => { setPlaying(false); setTime(0); timeRef.current = 0; };
      const layers = p.stems.map((stem) => p.envelope(stem));
      const length = Math.max(0, ...layers.map((l) => l.length));
      const combined = Array.from({ length }, (_, i) => Math.max(0, ...layers.map((l) => l[i] ?? 0)));
      const peak = Math.max(1e-6, ...combined);
      setEnvelope(combined.map((v) => v / peak));
      setDuration(p.duration);
    })().catch((error) => { if (active) setLoadError(displayMessage(error)); });
    return () => {
      alive.current = false;
      active = false;
      void p.dispose();
      releases.forEach((release) => release());
      if (player.current === p) player.current = null;
    };
  }, [filesKey]);

  // Follow the music while playing (about 30 updates a second).
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = 0;
    const tick = (now: number) => {
      const p = player.current;
      if (p && now - last >= 30) { last = now; timeRef.current = p.position; setTime(p.position); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current); }, []);

  // ── Timeline width, zoom ──
  const zoom = useMemo(() => zoomBounds(duration, screenWidth), [duration, screenWidth]);
  const shownPps = clampZoom(pps, zoom);

  // A timeline for a project that has recordings but none yet: takes in recording order, the newest on top.
  useEffect(() => {
    if (!project || !duration || draft) return;
    const recordings = videos.filter((v) => v.sessionId && v.start >= 0 && v.start < duration && v.end > v.start)
      .sort((a, b) => (a.recordedAt ?? a.createdAt) - (b.recordedAt ?? b.createdAt));
    const recordedAt = new Map(recordings.map((v) => [v.id, v.recordedAt ?? v.createdAt]));
    const placed = recordings.reduce<TimelineClip[]>((list, video) => {
      const length = Math.min(video.end, duration) - video.start;
      return length >= 0.001 ? placeRecordedTake(list, { id: `clip-${uid()}`, motifId: video.id, start: video.start, sourceStart: 0, duration: length }, video.recordedAt ?? video.createdAt, (m) => recordedAt.get(m)) : list;
    }, []);
    if (!placed.length) return;
    updateExtras((e) => e.timelines.some((t) => t.projectId === project.id) ? e : {
      ...e,
      timelines: [{ id: `draft-${project.id}`, projectId: project.id, name: project.job.name.replace(/\.[^.]+$/, ''), updatedAt: Date.now(), clips: placed }, ...e.timelines],
    });
  }, [duration, draft, project, updateExtras, videos]);

  // Thumbnails for videos that have none yet (imported before thumbnails existed, or the server was away).
  const stripTried = useRef(new Set<string>());
  useEffect(() => {
    if (!server) return;
    const missing = videos.find((v) => !v.strip && v.video && !stripTried.current.has(v.id));
    if (!missing?.video) return;
    stripTried.current.add(missing.id);
    void createFilmstrip(server, missing.video)
      .then((strip) => {
        let kept = false;
        updateExtras((e) => {
          kept = e.motifs.some((m) => m.id === missing.id && !m.strip);
          return kept ? { ...e, motifs: e.motifs.map((m) => (m.id === missing.id ? { ...m, strip } : m)) } : e;
        });
        if (!kept) void deleteMedia(strip.uri).catch(() => {});
      })
      .catch(() => {});
  }, [server, videos, updateExtras]);

  // ── Media for the timeline and the preview ──
  const stripUris = useMediaUris(videos.map((v) => v.strip?.uri));
  const media = useMemo(() => {
    const out: Record<string, ClipMedia> = {};
    for (const v of videos)
      out[v.id] = { name: v.name, strip: v.strip, stripUri: v.strip ? stripUris[v.strip.uri] : undefined, timing: v, sourceDuration: Math.max(0, v.end - v.start) };
    return out;
  }, [videos, stripUris]);

  // ── Edits (undoable) ──
  const save = (next: TimelineClip[]) => {
    if (!project) return;
    updateExtras((e) => {
      const old: TimelineDraft = e.timelines.find((t) => t.projectId === project.id) ?? {
        id: `draft-${project.id}`, projectId: project.id, name: project.job.name.replace(/\.[^.]+$/, ''), updatedAt: Date.now(), clips: [],
      };
      return { ...e, timelines: [{ ...old, clips: next, updatedAt: Date.now() }, ...e.timelines.filter((t) => t.projectId !== project.id)] };
    });
  };
  const commit = (next: TimelineClip[]) => {
    setHistory((h) => ({ past: [...h.past, clips].slice(-MAX_HISTORY), future: [] }));
    save(next);
  };
  const undo = () => {
    const previous = history.past[history.past.length - 1];
    if (!previous) return;
    setHistory({ past: history.past.slice(0, -1), future: [clips, ...history.future] });
    save(previous);
    if (selectedId && !previous.some((c) => c.id === selectedId)) setSelectedId(null);
  };
  const redo = () => {
    const next = history.future[0];
    if (!next) return;
    setHistory({ past: [...history.past, clips], future: history.future.slice(1) });
    save(next);
    if (selectedId && !next.some((c) => c.id === selectedId)) setSelectedId(null);
  };

  // ── Transport ──
  const pause = () => {
    const p = player.current;
    if (p?.playing) p.pause();
    setPlaying(false);
    if (p) { timeRef.current = p.position; setTime(p.position); }
  };
  const togglePlay = () => {
    const p = player.current;
    if (!p || !duration) return;
    if (p.playing) { pause(); return; }
    const from = timeRef.current >= duration - 0.05 ? 0 : timeRef.current;
    void p.play(from).then(() => setPlaying(p.playing)).catch((error) => setMessage(displayMessage(error)));
  };
  const scrubTo = (t: number) => {
    timeRef.current = t;
    pendingTime.current = t;
    if (frame.current === null)
      frame.current = requestAnimationFrame(() => {
        frame.current = null;
        if (pendingTime.current !== null) setTime(pendingTime.current);
      });
  };
  const endScrub = () => {
    setScrubbing(false);
    void player.current?.seek(timeRef.current);
  };

  // ── What the preview shows ──
  const shown = trim ? clips.map((c) => (c.id === trim.clip.id ? trim.clip : c)) : clips;
  const focusClip = trim?.clip ?? clipAt(shown, time);
  const focusTime = trim ? (trim.edge === 'start' ? trim.clip.start : clipEnd(trim.clip) - FRAME) : time;
  const sources = useMemo<PreviewLayer[]>(() => {
    const out: PreviewLayer[] = [];
    const add = (clip: TimelineClip | undefined, t: number, active: boolean) => {
      const motif = clip && byId.get(clip.motifId);
      if (!clip || !motif?.video || out.some((l) => l.key.startsWith(`${motif.id}:`))) return;
      out.push({ key: `${motif.id}:${motif.video}`, uri: motif.video, videoTime: Math.max(0, videoTimeAt(clip, motif, t)), rate: previewRate / (motif.videoRate ?? 1), active });
    };
    const ordered = [...shown].sort((a, b) => a.start - b.start);
    add(focusClip, focusTime, true);
    // The neighbours stay loaded and parked on their first/last frame, so cuts and back-scrubs are instant.
    const next = ordered.find((c) => c.start >= (focusClip ? clipEnd(focusClip) : focusTime) - 1e-6 && c.id !== focusClip?.id);
    const previous = [...ordered].reverse().find((c) => clipEnd(c) <= (focusClip ? focusClip.start : focusTime) + 1e-6 && c.id !== focusClip?.id);
    add(next, next ? next.start : 0, false);
    add(previous, previous ? clipEnd(previous) - FRAME : 0, false);
    return out;
  }, [shown, focusClip, focusTime, byId, previewRate]);
  const playable = useMediaUris(sources.map((layer) => layer.uri));
  const layers = sources.filter((layer) => playable[layer.uri]).map((layer) => ({ ...layer, uri: playable[layer.uri] }));

  // ── Tools ──
  const selected = clips.find((c) => c.id === selectedId);
  const splitTarget = selected && time > selected.start && time < clipEnd(selected) ? selected : clipAt(clips, time);
  const split = () => {
    if (!splitTarget) return;
    const next = splitClip(clips, splitTarget.id, time, `clip-${uid()}`);
    if (!next) { setMessage('Move the playhead further inside the clip to split it.'); return; }
    commit(next);
    setMessage('');
  };
  const remove = () => {
    if (!selected) return;
    commit(clips.filter((c) => c.id !== selected.id));
    setSelectedId(null);
  };
  const add = (ids: string[]) => {
    setSheet(null);
    if (!duration) return;
    let next = clips, cursor = timeRef.current, last: TimelineClip | null = null, skipped = 0;
    for (const motifId of ids) {
      const video = byId.get(motifId);
      if (!video) continue;
      if (next.length >= 100) { skipped++; continue; }
      const placed = insertClip(next, { id: `clip-${uid()}`, motifId, start: 0, sourceStart: 0, duration: Math.min(video.end - video.start, duration) }, cursor, duration);
      if (!placed) { skipped++; continue; }
      next = [...next, placed].sort((a, b) => a.start - b.start);
      cursor = clipEnd(placed);
      last = placed;
    }
    if (last) { commit(next); setSelectedId(last.id); }
    setMessage(skipped ? `${skipped} video${skipped > 1 ? 's' : ''} did not fit: no free time after the playhead (100 clips at most).` : '');
  };
  const toggleLayer = (stem: string) => {
    if (!selected) return;
    const marked = selected.focusLayers?.includes(stem) ?? false;
    const focusLayers = marked ? (selected.focusLayers ?? []).filter((item) => item !== stem) : [...(selected.focusLayers ?? []), stem];
    commit(clips.map((c) => (c.id === selected.id ? { ...c, focusLayers } : c)));
  };
  const doExport = async () => {
    if (!project || !draft || !clips.length) return;
    if (clips.length > 100) { setExportMessage('MP4 export supports up to 100 clips.'); return; }
    if ((data.extras?.finished.length ?? 0) >= 1000) { setExportMessage('The library has reached its 1,000 finished video limit.'); return; }
    pause();
    setExporting(true);
    setExportMessage('Uploading and rendering. Keep this screen open.');
    try {
      const video = await renderChoreography(server, project.job.files ?? {}, clips, videos);
      if (!alive.current) { await deleteMedia(video); return; }
      updateExtras((e) => ({ ...e, finished: [{ id: uid(), projectId: project.id, name: draft.name, createdAt: Date.now(), clips: clips.map((c) => ({ ...c })), video }, ...e.finished] }));
      setExportMessage('MP4 saved. Find it in Workspace → Saved.');
    } catch (error) {
      if (alive.current) setExportMessage(displayMessage(error));
    } finally {
      if (alive.current) setExporting(false);
    }
  };

  if (!project)
    return (
      <Page>
        <Empty title="Project not found" detail="Choose a project to edit." action="Workspace" onPress={() => router.replace('/workspace')} />
      </Page>
    );
  const stems = [...new Set([...(project.job.stems ?? Object.keys(project.job.files ?? {}).filter((key) => key !== 'mix')), ...(selected?.focusLayers ?? [])])];
  const used = new Set(clips.map((c) => c.motifId));
  const name = project.job.name.replace(/\.[^.]+$/, '');
  return (
    <View style={{ flex: 1, backgroundColor: E.bg }}>
      <ScrollView style={{flex:1,flexBasis:0,minHeight:0}} contentContainerStyle={{flexGrow:1}} showsVerticalScrollIndicator={false}>
      <View style={{minHeight:76*scale,flexDirection:'row',alignItems:'center',paddingHorizontal:24*scale,gap:8*scale}}>
        <IconButton icon="arrow-back" label="Back to project" onPress={()=>{pause();if(router.canGoBack()) router.back();else router.replace('/workspace');}}/>
        <View style={{flex:1,gap:4}}><Text numberOfLines={1} style={{fontFamily:'SpaceGrotesk_600SemiBold',fontSize:20*scale,color:E.text}}>{draft?.name||name}</Text><Text style={{fontFamily:'Manrope-Regular',fontSize:12*scale,color:E.sub}}>Edit choreography</Text></View>
        <IconButton icon="add" label="Add video" onPress={()=>{pause();setSheet('picker');}}/>
      </View>
      <View style={{marginHorizontal:32*scale,aspectRatio:16/9,marginTop:24*scale,borderRadius:8,overflow:'hidden'}}>
      <EditorPreview layers={layers} playing={playing && !scrubbing && !trim} scrubbing={scrubbing || !!trim} notice={duration ? undefined : loadError || 'Loading music…'} />
      </View>

      <View style={{paddingVertical:16*scale,alignItems:'center',gap:4}}>
        <View style={{flexDirection:'row',gap:20*scale,alignItems:'center'}}>
          <IconButton icon="play-back" label="Back 5 seconds" disabled={!duration} onPress={()=>{pause();const t=Math.max(0,time-5);scrubTo(t);endScrub();}}/>
          {duration ? <IconButton icon={playing?'pause':'play'} label={playing?'Pause':'Play'} size={32*scale} onPress={togglePlay}/> : <ActivityIndicator color={E.accent}/>}
          <IconButton icon="play-forward" label="Forward 5 seconds" disabled={!duration} onPress={()=>{pause();const t=Math.min(duration,time+5);scrubTo(t);endScrub();}}/>
        </View>
        <Text style={{color:E.sub,fontSize:11,fontVariant:['tabular-nums']}}>{clockLabel(time)} / {clockLabel(duration)}</Text>
      </View>

      {duration > 0 && (
        <View style={{marginHorizontal:32*scale,borderWidth:1,borderColor:E.line,borderRadius:16,overflow:"hidden",marginTop:8*scale}}>
        <TimelineEditor
          clips={clips}
          preview={trim?.clip}
          media={media}
          selectedId={selectedId}
          duration={duration}
          time={time}
          pps={shownPps}
          zoom={zoom}
          envelope={envelope}
          musicName={name}
          onScrubStart={() => { pause(); setScrubbing(true); }}
          onScrub={scrubTo}
          onScrubEnd={endScrub}
          onZoom={setPps}
          onSelect={setSelectedId}
          onTrim={(clip, edge, done) => {
            if (!done) { if (playing) pause(); setTrim({ clip, edge }); return; }
            setTrim(null);
            const before = clips.find((c) => c.id === clip.id);
            if (before && (before.start !== clip.start || before.duration !== clip.duration || before.sourceStart !== clip.sourceStart))
              commit(clips.map((c) => (c.id === clip.id ? clip : c)));
          }}
          onReorder={(from, to) => commit(reorderClips(clips, from, to))}
          onAdd={() => { pause(); setSheet('picker'); }}
        />
        </View>
      )}
      {!!message && <Text accessibilityLiveRegion="polite" style={{ color: E.sub, fontSize: 12, paddingHorizontal: 16, paddingTop: 4 }}>{message}</Text>}

      </ScrollView>
      <View style={{paddingHorizontal:32*scale,paddingTop:16*scale,paddingBottom:24*scale,gap:16*scale}}>
        <View style={{flexDirection:'row',gap:10*scale}}>
          <ToolButton icon="resize" label="Trim" disabled={!selected} onPress={()=>setMessage('Drag either edge of the selected clip to trim.')} />
          <ToolButton icon="cut-outline" label="Cut" disabled={!splitTarget} onPress={split}/>
          <ToolButton icon="trash-outline" label="Delete" disabled={!selected} onPress={remove}/>
          <ToolButton icon="speedometer" label={`${previewRate}×`} disabled={!duration} onPress={()=>{pause();const rate=previewRate===1?.75:previewRate===.75?.5:1;void player.current?.setPlaybackRate(rate).then(()=>setPreviewRate(rate)).catch(error=>setMessage(displayMessage(error)));setMessage('Preview speed only. Saved MP4 uses the original song speed.');}}/>
        </View>
        <View style={{flexDirection:'row',justifyContent:'space-between'}}>
          <IconButton icon="arrow-undo-outline" label="Undo" disabled={!history.past.length} onPress={undo}/>
          <IconButton icon="arrow-redo-outline" label="Redo" disabled={!history.future.length} onPress={redo}/>
          <IconButton icon="layers-outline" label="Focus layers" disabled={!selected} onPress={()=>setSheet('layers')}/>
          <IconButton icon="contract-outline" label="Fit timeline" disabled={!duration} onPress={()=>setPps(zoom.min)}/>
        </View>
        <Pressable accessibilityRole="button" disabled={!clips.length||!duration} onPress={()=>{pause();setExportMessage('');setSheet('export');}} style={{backgroundColor:E.accent,borderRadius:16*scale,minHeight:56*scale,flexDirection:'row',gap:12,alignItems:'center',justifyContent:'center',opacity:clips.length&&duration?1:.4}}><Icon name="videocam" size={24} color="#FFF"/><Text style={{color:'#FFF',fontFamily:'Manrope-SemiBold',fontSize:18*scale}}>Save</Text></Pressable>
      </View>

      <VideoPicker
        visible={sheet === 'picker'}
        videos={videos}
        stripUris={stripUris}
        used={used}
        onClose={() => setSheet(null)}
        onAdd={add}
        onImport={() => pickAndImportVideo({ projectId: project.id, videoCount: motifs?.length ?? 0, server, updateExtras })}
      />
      <FocusLayersSheet visible={sheet === 'layers' && !!selected} stems={stems} selected={selected?.focusLayers ?? []} onToggle={toggleLayer} onClose={() => setSheet(null)} />
      <ExportSheet
        visible={sheet === 'export'}
        name={draft?.name ?? name}
        onName={(value) => updateExtras((e) => ({ ...e, timelines: e.timelines.map((t) => (t.projectId === project.id ? { ...t, name: value } : t)) }))}
        exporting={exporting}
        message={exportMessage}
        canExport={!!clips.length && !!duration && !!draft?.name.trim()}
        onExport={() => void doExport()}
        onClose={() => setSheet(null)}
      />
    </View>
  );
}
