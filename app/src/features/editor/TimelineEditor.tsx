import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { Text } from '../../components/ui/text';
import { Icon } from '../../components/ui/icon';
import { clipEnd, trimClipEnd, trimClipStart, videoTimeAt, type TimelineClip, type VideoTiming } from '../../editor/timeline';
import { clampZoom, hitTest, reorderTarget, rulerLabel, rulerStep, stripTile, timeAtX, type Filmstrip } from '../../editor/timelineView';
import { SpriteTile } from './SpriteTile';
import { E } from './editorTheme';

export const RULER_H = 26;
export const TRACK_H = 56;
export const AUDIO_H = 34;
const TRACK_Y = RULER_H + 8;
const AUDIO_Y = TRACK_Y + TRACK_H + 10;
export const TIMELINE_H = AUDIO_Y + AUDIO_H + 10;
const HANDLE_W = 16;
const SLOT = 56, SLOT_GAP = 8;
const LONG_PRESS_MS = 420, MOVE_SLOP = 6;

/** What the timeline needs to draw one video. */
export type ClipMedia = { name: string; strip?: Omit<Filmstrip, 'uri'>; stripUri?: string; timing: VideoTiming; sourceDuration: number };
type Props = {
  clips: TimelineClip[];
  /** A clip being trimmed, drawn in place of its saved version. */
  preview?: TimelineClip | null;
  media: Record<string, ClipMedia>;
  selectedId: string | null;
  duration: number;
  time: number;
  pps: number;
  zoom: { min: number; max: number };
  /** Music loudness every 0.1 s, 0–1. */
  envelope: number[];
  musicName: string;
  onScrubStart: () => void;
  onScrub: (time: number) => void;
  onScrubEnd: () => void;
  onZoom: (pps: number) => void;
  onSelect: (id: string | null) => void;
  onTrim: (clip: TimelineClip, edge: 'start' | 'end', done: boolean) => void;
  onReorder: (from: number, to: number) => void;
  onAdd: () => void;
};
type Gesture =
  | { mode: 'idle' }
  | { mode: 'pending' | 'scrub'; x0: number; time0: number; last: number; hit: ReturnType<typeof hitTest> }
  | { mode: 'trim'; x0: number; edge: 'start' | 'end'; clip: TimelineClip; last: TimelineClip }
  | { mode: 'reorder'; from: number; x: number }
  | { mode: 'pinch'; distance: number; pps0: number };
type Reorder = { from: number; x: number; rowLeft: number; target: number };

const sorted = (clips: TimelineClip[]) => [...clips].sort((a, b) => a.start - b.start);
function distance(e: GestureResponderEvent) {
  const [a, b] = e.nativeEvent.touches;
  return a && b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0;
}
/** Visible window in seconds, moved one screen at a time so clip tiles re-render rarely while scrolling. */
function windowAt(time: number, pps: number, width: number) {
  const screen = Math.max(1, width) / pps;
  const start = (Math.floor(time / screen) - 2) * screen;
  return { start, end: start + 5 * screen };
}

const Ruler = memo(function Ruler({ pps, start, end, duration }: { pps: number; start: number; end: number; duration: number }) {
  const step = rulerStep(pps);
  const marks: number[] = [];
  for (let t = Math.max(0, Math.ceil(start / step) * step); t <= Math.min(end, duration) && marks.length < 200; t += step) marks.push(t);
  return (
    <>
      {marks.map((t) => (
        <View key={t.toFixed(3)} style={{ position: 'absolute', top: 4, left: t * pps - 30, width: 60, alignItems: 'center' }}>
          <Text style={{ color: E.dim, fontSize: 10, fontVariant: ['tabular-nums'] }}>{rulerLabel(t, step)}</Text>
        </View>
      ))}
      {marks.map((t) => (t + step / 2 <= duration ? (
        <View key={`d${t.toFixed(3)}`} style={{ position: 'absolute', top: 10, left: (t + step / 2) * pps - 1.5, width: 3, height: 3, borderRadius: 2, backgroundColor: E.dim }} />
      ) : null))}
    </>
  );
});

const AudioTrack = memo(function AudioTrack({ envelope, pps, start, end, duration, name }: { envelope: number[]; pps: number; start: number; end: number; duration: number; name: string }) {
  // One bar per ≥4 px; each bar is the loudest 0.1 s sample under it.
  const per = Math.max(1, Math.ceil(4 / (pps * 0.1))), seconds = per * 0.1;
  const bars: { t: number; level: number }[] = [];
  const from = Math.max(0, Math.floor(start / seconds)), to = Math.min(Math.ceil(duration / seconds), Math.ceil(end / seconds));
  for (let i = from; i < to && bars.length < 800; i++) {
    let level = 0;
    for (let k = i * per; k < (i + 1) * per && k < envelope.length; k++) level = Math.max(level, envelope[k] ?? 0);
    bars.push({ t: i * seconds, level });
  }
  const barWidth = Math.max(1.5, seconds * pps - 1.5);
  return (
    <View style={{ position: 'absolute', top: AUDIO_Y, left: 0, width: duration * pps, height: AUDIO_H, borderRadius: 6, backgroundColor: E.surfaceHi, overflow: 'hidden' }}>
      {bars.map(({ t, level }) => (
        <View key={t.toFixed(2)} style={{ position: 'absolute', left: t * pps, width: barWidth, height: 3 + level * (AUDIO_H - 10), bottom: (AUDIO_H - 3 - level * (AUDIO_H - 10)) / 2, borderRadius: 1, backgroundColor: E.accent }} />
      ))}
      {start <= 0 && (
        <View style={{ position: 'absolute', left: 6, top: 3, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Icon name="musical-notes" size={11} color={E.text} />
          <Text numberOfLines={1} style={{ color: E.text, fontSize: 10, maxWidth: 220 }}>{name}</Text>
        </View>
      )}
    </View>
  );
});

const ClipView = memo(function ClipView({ clip, media, pps, start, end, dimmed }: { clip: TimelineClip; media?: ClipMedia; pps: number; start: number; end: number; dimmed: boolean }) {
  const width = Math.max(2, clip.duration * pps);
  const strip = media?.strip, uri = media?.stripUri;
  const tiles: { x: number; index: number }[] = [];
  if (strip && uri) {
    const tileWidth = (TRACK_H * strip.tileWidth) / strip.tileHeight;
    const first = Math.max(0, Math.floor(((start - clip.start) * pps) / tileWidth));
    const last = Math.min(Math.ceil(width / tileWidth) - 1, Math.floor(((end - clip.start) * pps) / tileWidth));
    for (let k = first; k <= last && tiles.length < 120; k++) {
      const t = clip.start + Math.min(clip.duration, (k * tileWidth + tileWidth / 2) / pps);
      tiles.push({ x: k * tileWidth, index: stripTile(strip, videoTimeAt(clip, media.timing, t)) });
    }
  }
  return (
    <View style={{ position: 'absolute', top: TRACK_Y, left: clip.start * pps, width, height: TRACK_H, borderRadius: 4, overflow: 'hidden', backgroundColor: E.surfaceHi, opacity: dimmed ? 0.35 : 1 }}>
      {strip && uri
        ? tiles.map(({ x, index }) => (
            <View key={x.toFixed(1)} style={{ position: 'absolute', left: x, top: 0 }}>
              <SpriteTile uri={uri} strip={strip} index={index} width={(TRACK_H * strip.tileWidth) / strip.tileHeight} height={TRACK_H} />
            </View>
          ))
        : (
          <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 8 }}>
            <Text numberOfLines={1} style={{ color: E.sub, fontSize: 11 }}>{media?.name ?? 'Video'}</Text>
          </View>
        )}
      <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 1.5, backgroundColor: E.bg }} />
    </View>
  );
});

const Selection = memo(function Selection({ clip, pps }: { clip: TimelineClip; pps: number }) {
  const width = clip.duration * pps;
  const grip = <View style={{ width: 2.5, height: 18, borderRadius: 2, backgroundColor: E.bg }} />;
  return (
    <View style={{ position: 'absolute', top: TRACK_Y - 2, left: clip.start * pps - HANDLE_W, width: width + HANDLE_W * 2, height: TRACK_H + 4, borderRadius: 6, borderWidth: 2, borderColor: E.select }}>
      <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: HANDLE_W - 2, backgroundColor: E.select, alignItems: 'center', justifyContent: 'center' }}>{grip}</View>
      <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: HANDLE_W - 2, backgroundColor: E.select, alignItems: 'center', justifyContent: 'center' }}>{grip}</View>
      <View style={{ position: 'absolute', left: HANDLE_W + 2, top: 3, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, backgroundColor: 'rgba(0,0,0,.55)' }}>
        <Text style={{ color: '#FFF', fontSize: 11, fontVariant: ['tabular-nums'] }}>{clip.duration.toFixed(1)}s</Text>
      </View>
    </View>
  );
});

function ReorderRow({ clips, media, reorder }: { clips: TimelineClip[]; media: Record<string, ClipMedia>; reorder: Reorder }) {
  const list = sorted(clips);
  const order = [...list];
  const [moved] = order.splice(reorder.from, 1);
  order.splice(reorder.target, 0, moved);
  const square = (clip: TimelineClip) => {
    const m = media[clip.motifId];
    return m?.strip && m.stripUri ? (
      <SpriteTile uri={m.stripUri} strip={m.strip} index={stripTile(m.strip, videoTimeAt(clip, m.timing, clip.start + Math.min(0.5, clip.duration / 2)))} width={SLOT} height={SLOT} />
    ) : (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Icon name="film-outline" size={20} color={E.sub} /></View>
    );
  };
  return (
    <>
      {order.map((clip, i) =>
        clip === moved ? null : (
          <View key={clip.id} style={{ position: 'absolute', top: TRACK_Y, left: reorder.rowLeft + i * (SLOT + SLOT_GAP), width: SLOT, height: SLOT, borderRadius: 6, overflow: 'hidden', backgroundColor: E.surfaceHi }}>
            {square(clip)}
          </View>
        ),
      )}
      <View style={{ position: 'absolute', top: TRACK_Y - 4, left: reorder.x - SLOT / 2 - 4, width: SLOT + 8, height: SLOT + 8, borderRadius: 8, overflow: 'hidden', borderWidth: 2, borderColor: E.select, backgroundColor: E.surfaceHi, shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 8, elevation: 8 }}>
        {square(moved)}
      </View>
    </>
  );
}

/**
 * The editor timeline: the playhead stays in the middle and the tracks move under it.
 * Drag to move through the video frame by frame (with momentum), pinch to zoom, tap a clip to select it,
 * drag the white handles of the selected clip to trim it, and long-press a clip to reorder the clips.
 */
export function TimelineEditor(props: Props) {
  const { clips, preview, media, selectedId, duration, time, pps, envelope, musicName, onAdd } = props;
  const [width, setWidth] = useState(0);
  const [reorder, setReorder] = useState<Reorder | null>(null);
  const latest = useRef({ props, width, reorder });
  useLayoutEffect(() => { latest.current = { props, width, reorder }; });
  const gesture = useRef<Gesture>({ mode: 'idle' });
  const origin = useRef({ x: 0, y: 0 });
  const longPress = useRef<ReturnType<typeof setTimeout> | null>(null);
  const momentum = useRef<number | null>(null);
  const edgeScroll = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => {
    if (longPress.current) clearTimeout(longPress.current);
    if (momentum.current !== null) cancelAnimationFrame(momentum.current);
    if (edgeScroll.current) clearInterval(edgeScroll.current);
  }, []);

  const pan = useMemo(() => {
    const stopMomentum = () => {
      if (momentum.current === null) return false;
      cancelAnimationFrame(momentum.current);
      momentum.current = null;
      return true;
    };
    const stopEdgeScroll = () => {
      if (edgeScroll.current) clearInterval(edgeScroll.current);
      edgeScroll.current = null;
    };
    const point = (e: GestureResponderEvent) => ({ x: e.nativeEvent.pageX - origin.current.x, y: e.nativeEvent.pageY - origin.current.y });
    const startReorder = (clip: TimelineClip, x: number) => {
      const list = sorted(latest.current.props.clips), from = list.findIndex((c) => c.id === clip.id);
      if (from < 0) return;
      gesture.current = { mode: 'reorder', from, x };
      setReorder({ from, x, target: from, rowLeft: x - (from * (SLOT + SLOT_GAP) + SLOT / 2) });
      // Near the screen edges the row scrolls so far clips can be reached.
      edgeScroll.current = setInterval(() => {
        const g = gesture.current, w = latest.current.width;
        if (g.mode !== 'reorder') return;
        const push = g.x < 48 ? 8 : g.x > w - 48 ? -8 : 0;
        if (push) setReorder((r) => (r ? { ...r, rowLeft: r.rowLeft + push, target: reorderTarget(g.x - (r.rowLeft + push), SLOT, SLOT_GAP, list.length) } : r));
      }, 16);
    };
    const finish = (vx: number, cancelled: boolean) => {
      if (longPress.current) clearTimeout(longPress.current);
      longPress.current = null;
      const g = gesture.current, p = latest.current.props;
      gesture.current = { mode: 'idle' };
      if (g.mode === 'pending' && !cancelled) {
        // A tap: select the clip (tap it again to let go), or clear the selection.
        p.onSelect(g.hit && !(g.hit.kind === 'clip' && g.hit.clip.id === p.selectedId) ? g.hit.clip.id : null);
      } else if (g.mode === 'scrub') {
        let v = -vx / p.pps, t = g.last, last: number | null = null;
        if (cancelled || Math.abs(vx) < 0.05) { p.onScrubEnd(); return; }
        const step = (now: number) => {
          const dt = last === null ? 16 : Math.min(48, now - last);
          last = now;
          t = Math.max(0, Math.min(p.duration, t + v * dt));
          v *= Math.pow(0.9965, dt);
          latest.current.props.onScrub(t);
          if (Math.abs(v * latest.current.props.pps) < 0.03 || t <= 0 || t >= p.duration) {
            momentum.current = null;
            latest.current.props.onScrubEnd();
          } else momentum.current = requestAnimationFrame(step);
        };
        momentum.current = requestAnimationFrame(step);
      } else if (g.mode === 'trim') {
        p.onTrim(g.last, g.edge, true);
      } else if (g.mode === 'reorder') {
        stopEdgeScroll();
        const r = latest.current.reorder;
        setReorder(null);
        if (r && !cancelled && r.target !== r.from) p.onReorder(r.from, r.target);
      }
    };
    // eslint-disable-next-line react-hooks/refs -- refs are only read inside gesture callbacks.
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        origin.current = { x: e.nativeEvent.pageX - e.nativeEvent.locationX, y: e.nativeEvent.pageY - e.nativeEvent.locationY };
        const wasMoving = stopMomentum();
        const { props: p, width: w } = latest.current;
        if (wasMoving) p.onScrubEnd();
        const { x, y } = point(e);
        const onTrack = y >= TRACK_Y - 6 && y <= TRACK_Y + TRACK_H + 6;
        const hit = onTrack ? hitTest(p.clips, p.selectedId, timeAtX(p.time, p.pps, w, x), (HANDLE_W + 6) / p.pps) : null;
        if (hit && hit.kind !== 'clip') {
          gesture.current = { mode: 'trim', x0: x, edge: hit.kind === 'handle-start' ? 'start' : 'end', clip: hit.clip, last: hit.clip };
          return;
        }
        gesture.current = { mode: 'pending', x0: x, time0: p.time, last: p.time, hit };
        if (hit?.kind === 'clip')
          longPress.current = setTimeout(() => {
            longPress.current = null;
            if (gesture.current.mode === 'pending') startReorder(hit.clip, x);
          }, LONG_PRESS_MS);
      },
      onPanResponderMove: (e, state) => {
        const g = gesture.current, p = latest.current.props;
        if (e.nativeEvent.touches.length >= 2 && g.mode !== 'reorder' && g.mode !== 'trim') {
          if (longPress.current) clearTimeout(longPress.current);
          longPress.current = null;
          if (g.mode === 'scrub') p.onScrubEnd();
          if (g.mode !== 'pinch') gesture.current = { mode: 'pinch', distance: distance(e) || 1, pps0: p.pps };
          else p.onZoom(clampZoom((g.pps0 * distance(e)) / g.distance, p.zoom));
          return;
        }
        const { x } = point(e);
        if (g.mode === 'pending' && (Math.abs(state.dx) > MOVE_SLOP || Math.abs(state.dy) > MOVE_SLOP)) {
          if (longPress.current) clearTimeout(longPress.current);
          longPress.current = null;
          gesture.current = { mode: 'scrub', x0: g.x0, time0: g.time0, last: g.time0, hit: g.hit };
          p.onScrubStart();
        }
        const now = gesture.current;
        if (now.mode === 'scrub') {
          now.last = Math.max(0, Math.min(p.duration, now.time0 - (x - now.x0) / p.pps));
          p.onScrub(now.last);
        }
        else if (now.mode === 'trim') {
          const dt = (x - now.x0) / p.pps, source = p.media[now.clip.motifId]?.sourceDuration ?? now.clip.sourceStart + now.clip.duration;
          const next = now.edge === 'start'
            ? trimClipStart(p.clips, now.clip, now.clip.start + dt)
            : trimClipEnd(p.clips, now.clip, clipEnd(now.clip) + dt, source, p.duration);
          if (next) { now.last = next; p.onTrim(next, now.edge, false); }
        } else if (now.mode === 'reorder') {
          now.x = x;
          setReorder((r) => (r ? { ...r, x, target: reorderTarget(x - r.rowLeft, SLOT, SLOT_GAP, sorted(p.clips).length) } : r));
        }
      },
      onPanResponderRelease: (_, state) => finish(state.vx, false),
      onPanResponderTerminate: (_, state) => finish(state.vx, true),
    });
  }, []);

  const shown = preview ? clips.map((c) => (c.id === preview.id ? preview : c)) : clips;
  const window = windowAt(time, pps, width);
  const visible = shown.filter((c) => clipEnd(c) >= window.start && c.start <= window.end);
  const selected = shown.find((c) => c.id === selectedId);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const stepFrame = (direction: number) => {
    props.onScrub(Math.max(0, Math.min(duration, time + direction / 30)));
    props.onScrubEnd();
  };
  return (
    <View style={{ height: TIMELINE_H }} onLayout={onLayout}>
      <View
        {...pan.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Timeline. Drag to move frame by frame, pinch to zoom, tap a clip to select it, long-press to reorder."
        accessibilityActions={[{ name: 'increment', label: 'Next frame' }, { name: 'decrement', label: 'Previous frame' }]}
        onAccessibilityAction={(e) => stepFrame(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        style={StyleSheet.absoluteFill}
      >
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View style={[StyleSheet.absoluteFill, { transform: [{ translateX: width / 2 - time * pps }] }]}>
            <Ruler pps={pps} start={window.start} end={window.end} duration={duration} />
            <View style={{ position: 'absolute', top: TRACK_Y, left: 0, width: duration * pps, height: TRACK_H, borderRadius: 4, backgroundColor: E.surface }} />
            {!reorder && visible.map((clip) => (
              <ClipView key={clip.id} clip={clip} media={media[clip.motifId]} pps={pps} start={window.start} end={window.end} dimmed={false} />
            ))}
            <AudioTrack envelope={envelope} pps={pps} start={window.start} end={window.end} duration={duration} name={musicName} />
            {!reorder && selected && <Selection clip={selected} pps={pps} />}
          </View>
          {reorder && <ReorderRow clips={clips} media={media} reorder={reorder} />}
          <View style={{ position: 'absolute', left: width / 2 - 1, top: TRACK_Y - 12, width: 2, bottom: 0, backgroundColor: E.select, borderRadius: 1 }} />
        </View>
      </View>
      {!reorder && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add videos"
          onPress={onAdd}
          style={{ position: 'absolute', right: 10, top: TRACK_Y + (TRACK_H - 40) / 2, width: 40, height: 40, borderRadius: 8, backgroundColor: E.select, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="add" size={26} color={E.bg} />
        </Pressable>
      )}
    </View>
  );
}
