import { useState } from 'react';
import Slider from '@react-native-community/slider';
import { Pressable, View } from 'react-native';
import { Text } from '../../components/ui/text';
import { Icon } from '../../components/ui/icon';
import { useWorkspaceScale, workspaceColors } from '../workspace/design';
import { fmtTime } from '../../theme';
import type { LoopRange } from '../../audio/StemPlayer';
import { playerStyles as s } from './playerStyles';

import type { CapturePhase } from './useSessionRecording';
type Props = {
  pointA: number | null;
  onPointA: (time:number|null)=>void;
  onRecord: ()=>void;
  recordLabel: string;
  capturePhase: CapturePhase;
  recordElapsed: number;
  recordingVideo: boolean;
  preparingRecording?: boolean;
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
  pointA, onPointA: setPointA, onRecord, recordLabel,
  capturePhase,
  preparingRecording = false,
  recordElapsed,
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
  const scale=useWorkspaceScale();
  const C={...workspaceColors,accent:workspaceColors.purple,line:"#E7E7E7",cardHi:workspaceColors.pale};
  const controlsLocked = (capturePhase !== 'idle' && !preparingRecording) || transportBusy;
  const [ratesOpen,setRatesOpen]=useState(false);
  const [loopNotice, setLoopNotice] = useState('');
  return (
    <View style={[s.dock,{backgroundColor:"#FFF",paddingHorizontal:32*scale,paddingBottom:24*scale}]}>
      {capturePhase !== 'idle' && (
        <Text
          accessibilityLiveRegion="polite"
          style={{
            color: capturePhase === 'recording' ? '#F05065' : C.sub,
            fontSize: 12,
            marginBottom: 8,
          }}
        >
          {preparingRecording ? 'Camera running · choose a music range, then press Play' : capturePhase === 'recording'
            ? `● REC · ${fmtTime(recordElapsed)} · Webcam`
            : capturePhase === 'starting'
              ? 'Preparing webcam…'
              : 'Finishing the take…'}
        </Text>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
        <Text style={{flex:1,fontFamily:'Manrope-Regular',fontSize:16*scale}}>Loop</Text>
        <Pressable
          accessibilityRole="button"
          disabled={controlsLocked}
          style={s.reset}
          onPress={() => {
            setPointA(pos);
            setLoopNotice('');
          }}
        >
          <Text style={{color:C.accent}}>A {pointA === null ? '—' : fmtTime(pointA)}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={controlsLocked || pointA === null}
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
          <Text style={{color:C.accent}}>B</Text>
        </Pressable>
        {loopRange && (
          <Text style={s.small}>
            {fmtTime(loopRange.start)} – {fmtTime(loopRange.end)}
          </Text>
        )}
        {(loopRange || pointA !== null) && (
          <Pressable
            accessibilityRole="button"
            disabled={controlsLocked}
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
      {ratesOpen && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
        <Text style={s.time}>Speed</Text>
        {[0.5, 0.75, 1, 1.25, 1.5].map((rate) => (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: playbackRate === rate, disabled: controlsLocked }}
            disabled={controlsLocked}
            key={rate}
            onPress={() => void onRateChange(rate).then(() => setRatesOpen(false))}
            style={{
              paddingHorizontal: 9,
              paddingVertical: 6,
              borderRadius: 10,
              backgroundColor: playbackRate === rate ? C.cardHi : 'transparent',
              opacity: controlsLocked ? 0.5 : 1,
            }}
          >
            <Text style={{ color: playbackRate === rate ? C.accent : C.sub, fontSize: 11 }}>
              {rate}×
            </Text>
          </Pressable>
        ))}
      </View>}
      <View style={s.timeRow}>
        <Text style={s.time}>{fmtTime(pos)}</Text>
        <Text style={s.time}>{fmtTime(duration)}</Text>
      </View>
      <Slider
        accessibilityLabel={'Playback position'}
        disabled={controlsLocked}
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
      <View style={{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:20*scale,paddingVertical:10*scale}}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back 5 seconds" disabled={controlsLocked} onPress={()=>void onSeek(Math.max(0,pos-5))} style={{padding:10}}><Icon name="play-back" color={C.accent} size={28*scale}/></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={playing?'Pause':'Play'} disabled={transportBusy || capturePhase==='starting' || capturePhase==='stopping'} onPress={()=>void onTogglePlay()} style={{padding:10}}><Icon name={playing?'pause':'play'} color={C.accent} size={34*scale}/></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Forward 5 seconds" disabled={controlsLocked} onPress={()=>void onSeek(Math.min(duration,pos+5))} style={{padding:10}}><Icon name="play-forward" color={C.accent} size={28*scale}/></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Playback speed" onPress={()=>setRatesOpen(v=>!v)} style={{backgroundColor:C.cardHi,borderRadius:16,padding:8}}><Text style={{color:C.accent,fontSize:12}}>{playbackRate}×</Text></Pressable>
      </View>
      <Pressable accessibilityRole="button" disabled={transportBusy||capturePhase==='starting'||capturePhase==='stopping'} onPress={onRecord} style={{backgroundColor:capturePhase==='recording'?'#C63955':C.accent,borderRadius:16*scale,minHeight:56*scale,flexDirection:'row',gap:12,alignItems:'center',justifyContent:'center'}}>
        <Icon name="videocam" color="#FFF" size={24}/><Text style={{fontFamily:'Manrope-SemiBold',fontSize:18*scale,color:'#FFF'}}>{recordLabel}</Text>
      </Pressable>
    </View>
  );
}
