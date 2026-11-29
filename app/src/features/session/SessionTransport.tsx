import { useState } from 'react';
import Slider from '@react-native-community/slider';
import { Pressable, View } from 'react-native';
import { Text } from '../../components/ui/text';
import { C, fmtTime } from '../../theme';
import type { LoopRange } from '../../audio/StemPlayer';
import { playerStyles as s } from './playerStyles';

import type { CapturePhase } from './useSessionRecording';
type Props = {
  capturePhase: CapturePhase;
  recordElapsed: number;
  recordingVideo: boolean;
  pos: number;
  duration: number;
  playing: boolean;
  playbackRate: number;
  transportBusy: boolean;
  loopRange: LoopRange;
  onLoopChange: (range: LoopRange) => Promise<void>;
  onRateChange: (rate: number) => Promise<void>;
  onPositionChange: (time: number) => void;
  onScrubbingChange: (scrubbing: boolean) => void;
  onSeek: (time: number) => Promise<void>;
  onTogglePlay: () => Promise<void>;
};
export function SessionTransport({
  capturePhase,
  recordElapsed,
  recordingVideo,
  pos,
  duration,
  playing,
  playbackRate,
  transportBusy,
  loopRange,
  onLoopChange,
  onRateChange,
  onPositionChange,
  onScrubbingChange,
  onSeek,
  onTogglePlay,
}: Props) {
  const [pointA, setPointA] = useState<number | null>(null);
  const [loopNotice, setLoopNotice] = useState('');
  return (
    <View style={s.dock}>
      {capturePhase !== 'idle' && (
        <Text
          accessibilityLiveRegion="polite"
          style={{
            color: capturePhase === 'recording' ? '#F05065' : C.sub,
            fontSize: 12,
            marginBottom: 8,
          }}
        >
          {capturePhase === 'recording'
            ? `● REC · ${fmtTime(recordElapsed)} · Webcam`
            : capturePhase === 'starting'
              ? 'Preparing webcam…'
              : capturePhase === 'processing'
                ? 'Transferring video…'
                : 'Recording ready to review'}
        </Text>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <Pressable
          accessibilityRole="button"
          disabled={recordingVideo || transportBusy}
          style={s.reset}
          onPress={() => {
            setPointA(pos);
            setLoopNotice('');
          }}
        >
          <Text style={s.resetText}>A {pointA === null ? '—' : fmtTime(pointA)}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={recordingVideo || transportBusy || pointA === null}
          style={s.reset}
          onPress={() => {
            if (pointA === null) return;
            if (pos - pointA < 0.5) {
              setLoopNotice('Set B at least 0.5 seconds after A.');
              return;
            }
            const range = { start: pointA, end: pos };
            void onLoopChange(range).then(() => setLoopNotice(''));
          }}
        >
          <Text style={s.resetText}>Set B</Text>
        </Pressable>
        {loopRange && (
          <Text style={s.small}>
            {fmtTime(loopRange.start)} – {fmtTime(loopRange.end)}
          </Text>
        )}
        {(loopRange || pointA !== null) && (
          <Pressable
            accessibilityRole="button"
            disabled={recordingVideo || transportBusy}
            onPress={() =>
              void onLoopChange(null).then(() => {
                setPointA(null);
                setLoopNotice('');
              })
            }
          >
            <Text style={s.resetText}>Clear</Text>
          </Pressable>
        )}
      </View>
      {!!loopNotice && <Text style={s.small}>{loopNotice}</Text>}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <Text style={s.time}>Speed</Text>
        {[0.5, 0.75, 1, 1.25, 1.5].map((rate) => (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: playbackRate === rate, disabled: recordingVideo }}
            disabled={recordingVideo || transportBusy}
            key={rate}
            onPress={() => void onRateChange(rate)}
            style={{
              paddingHorizontal: 9,
              paddingVertical: 6,
              borderRadius: 10,
              backgroundColor: playbackRate === rate ? C.cardHi : 'transparent',
              opacity: recordingVideo ? 0.5 : 1,
            }}
          >
            <Text style={{ color: playbackRate === rate ? C.accent : C.sub, fontSize: 11 }}>
              {rate}×
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={s.timeRow}>
        <Text style={s.time}>{fmtTime(pos)}</Text>
        <Text style={s.time}>{fmtTime(duration)}</Text>
      </View>
      <Slider
        accessibilityLabel={'Playback position'}
        disabled={recordingVideo}
        style={s.seekSlider}
        minimumValue={0}
        maximumValue={duration || 1}
        value={pos}
        minimumTrackTintColor={C.accent}
        maximumTrackTintColor={C.line}
        thumbTintColor={C.accent}
        onSlidingStart={() => onScrubbingChange(true)}
        onValueChange={onPositionChange}
        onSlidingComplete={(time) => {
          onScrubbingChange(false);
          void onSeek(time);
        }}
      />
      <View style={s.transport}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={'Repeat track'}
          accessibilityState={{ selected: !!loopRange }}
          disabled={transportBusy || recordingVideo}
          onPress={() => onLoopChange(loopRange ? null : { start: 0, end: duration })}
          style={[s.sideButton, loopRange && s.repeatOn]}
        >
          <Text style={[s.sideText, loopRange && { color: C.accent }]}>↻</Text>
          <Text style={s.transportHint}>{loopRange ? 'Repeating' : 'Repeat'}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={'Back 10 seconds'}
          disabled={transportBusy || recordingVideo}
          onPress={() => onSeek(pos - 10)}
          style={s.sideButton}
        >
          <Text style={s.skip}>−10</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Pause' : 'Play'}
          disabled={transportBusy || capturePhase === 'starting' || capturePhase === 'processing'}
          style={[s.play, transportBusy && { opacity: 0.6 }]}
          onPress={() => onTogglePlay()}
        >
          <Text style={s.playIcon}>{playing ? 'Ⅱ' : '▶'}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={'Forward 10 seconds'}
          disabled={transportBusy || recordingVideo}
          onPress={() => onSeek(pos + 10)}
          style={s.sideButton}
        >
          <Text style={s.skip}>+10</Text>
        </Pressable>
        <View style={s.sideButton}>
          <View style={[s.liveDot, playing && { backgroundColor: C.accent }]} />
          <Text style={s.transportHint}>{playing ? 'Playing' : 'Ready'}</Text>
        </View>
      </View>
    </View>
  );
}
