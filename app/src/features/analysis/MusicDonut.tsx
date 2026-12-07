import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Text } from '../../components/ui/text';
import type { MusicSlice } from './overview';
const point = (angle: number, radius: number) => ({
  x: 100 + radius * Math.cos(angle),
  y: 100 + radius * Math.sin(angle),
});
function arc(start: number, end: number) {
  const a = point(start, 99),
    b = point(end, 99),
    c = point(end, 60),
    d = point(start, 60),
    large = end - start > Math.PI ? 1 : 0;
  return `M ${a.x} ${a.y} A 99 99 0 ${large} 1 ${b.x} ${b.y} L ${c.x} ${c.y} A 60 60 0 ${large} 0 ${d.x} ${d.y} Z`;
}
/** The ring is a data visualization: its arcs reflect supported movement–layer association time, not a fixed mock chart. */
export function MusicDonut({ slices, scale }: { slices: MusicSlice[]; scale: number }) {
  const ordered = [...slices].reverse();
  return (
    <View style={{ gap: 16 * scale, paddingVertical: 4 * scale, alignItems: 'center' }}>
      <Svg
        width={200 * scale}
        height={200 * scale}
        viewBox="0 0 200 200"
        accessibilityRole="image"
        accessibilityLabel={
          slices.length ? 'Instrument associations, including capture-mix estimates' : 'No supported instrument association'
        }
      >
        <Circle cx={100} cy={100} r={79.5} stroke="#EBEFF0" strokeWidth={39} fill="none" />
        {ordered.map((slice, index) => {
          const start =
            -Math.PI / 2 +
            ordered.slice(0, index).reduce((sum, item) => sum + item.share, 0) * 2 * Math.PI;
          const angle = start + slice.share * 2 * Math.PI;
          return slice.share >= 0.9999 ? (
            <Circle
              key={slice.stem}
              cx={100}
              cy={100}
              r={79.5}
              stroke={slice.color}
              strokeWidth={39}
              fill="none"
            />
          ) : slice.share > 0 ? (
            <Path
              key={slice.stem}
              d={arc(start, angle)}
              fill={slice.color}
              stroke="#FFF"
              strokeWidth={2}
              strokeLinejoin="round"
            />
          ) : null;
        })}
      </Svg>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'center',
          flexWrap: 'wrap',
          columnGap: 16 * scale,
          rowGap: 8 * scale,
        }}
      >
        {(slices.length
          ? slices
          : [{ stem: 'empty', label: 'No distinct match yet', share: 0, color: '#EBEFF0' }]
        ).map((slice) => (
          <View
            key={slice.stem}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8 * scale }}
          >
            <View
              style={{
                width: 12 * scale,
                height: 12 * scale,
                borderRadius: 6 * scale,
                backgroundColor: slice.color,
              }}
            />
            <Text
              style={{
                fontFamily: 'SpaceGrotesk_400Regular',
                fontSize: 12 * scale,
                lineHeight: 16.8 * scale,
                letterSpacing: 0.048,
                color: '#242424',
              }}
            >
              {slice.label}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}
