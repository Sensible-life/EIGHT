import Slider from '@react-native-community/slider';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { Text } from '../../components/ui/text';
import StemRow from '../music/StemRow';
import { layerGain, type Mix } from '../../audio/mix';
import { C } from '../../theme';
import { playerStyles as s } from './playerStyles';

type Props = {
  mix: Mix;
  master: number;
  playing: boolean;
  duration: number;
  pos: number;
  levels: Record<string, number>;
  waveforms: Record<string, number[]>;
  patch: (stem: string, changes: Partial<Mix[string]>) => void;
  reset: () => void;
  setMaster: (volume: number) => void;
};
export function LayerMixer({
  mix,
  master,
  playing,
  duration,
  pos,
  levels,
  waveforms,
  patch,
  reset,
  setMaster,
}: Props) {
  const { width, fontScale } = useWindowDimensions();
  const twoColumns = width >= 340 && fontScale <= 1.2;
  return (
    <>
      {' '}
      <View style={s.sectionHead}>
        <View>
          <Text style={s.section}>Layer volume</Text>
          <Text style={s.small}>Use the sliders to adjust each layer.</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={'Reset mix'}
          onPress={reset}
          style={s.reset}
        >
          <Text style={s.resetText}>Reset ↺</Text>
        </Pressable>
      </View>
      <View style={s.layerGrid}>
        {Object.keys(mix).map((stem, index) => (
          <View key={stem} style={{ width: twoColumns ? '48.5%' : '100%' }}>
            <StemRow
              key={stem}
              stem={stem}
              index={index}
              volume={mix[stem].volume}
              muted={mix[stem].muted}
              solo={mix[stem].solo}
              audible={layerGain(mix, stem) > 0}
              level={playing ? (levels[stem] ?? 0) : 0}
              waveform={waveforms[stem] ?? []}
              progress={duration ? pos / duration : 0}
              onVolume={(value) => patch(stem, { volume: value })}
              onMute={() => patch(stem, { muted: !mix[stem].muted })}
              onSolo={() => patch(stem, { solo: !mix[stem].solo })}
            />
          </View>
        ))}
      </View>
      <View style={s.master}>
        <View style={s.masterHead}>
          <Text style={s.masterLabel}>Master volume</Text>
          <Text style={s.masterValue}>{Math.round(master * 100)}%</Text>
        </View>
        <Slider
          accessibilityLabel={'Master volume'}
          style={s.masterSlider}
          minimumValue={0}
          maximumValue={1}
          step={0.01}
          value={master}
          onValueChange={setMaster}
          minimumTrackTintColor={C.text}
          maximumTrackTintColor={C.line}
          thumbTintColor={C.text}
        />
      </View>
    </>
  );
}
