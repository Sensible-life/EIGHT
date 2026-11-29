import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Text } from '../../components/ui/text';
import type { MovementRow } from './overview';
export function MovementBars({
  rows,
  available,
  scale,
}: {
  rows: MovementRow[];
  available: boolean;
  scale: number;
}) {
  const maximum = Math.max(1, ...rows.map((row) => row.count));
  const countWidth = Math.max(1, ...rows.map((row) => String(row.count).length)) * 8.5 * scale;
  const maximumBarWidth = Math.min(200 * scale, 225 * scale - 8 * scale - countWidth);
  return (
    <View style={{ alignSelf: 'center', gap: 8 * scale, width: 283 * scale }}>
      {rows.map((row, index) => (
        <View key={row.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 * scale }}>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{
              width: 50 * scale,
              fontFamily: 'Manrope-Regular',
              fontSize: 14 * scale,
              lineHeight: 19.6 * scale,
              textAlign: 'right',
              color: '#353A3A',
            }}
          >
            {row.label}
          </Text>
          <View
            style={{
              flex: 1,
              height: 24 * scale,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8 * scale,
            }}
          >
            <Svg width={Math.max(0, (maximumBarWidth * row.count) / maximum)} height={24 * scale}>
              <Defs>
                <LinearGradient id={`movement-${index}`} x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0" stopColor={row.color} stopOpacity={0.5} />
                  <Stop offset="1" stopColor={row.color} />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" rx={2 * scale} fill={`url(#movement-${index})`} />
            </Svg>
            <Text
              style={{
                fontFamily: 'Manrope-Regular',
                fontSize: 14 * scale,
                lineHeight: 19.6 * scale,
                color: '#AAB2B2',
              }}
            >
              {available ? row.count : '—'}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}
