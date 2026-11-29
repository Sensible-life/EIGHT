import { Pressable, View } from 'react-native';
import { Text } from '../../components/ui/text';
import { Icon } from '../../components/ui/icon';
import { StaticAsset } from './StaticAsset';
import { BODY_NAMES, BODY_PARTS, type AnalysisOverview } from './overview';
import { eightLayers, humanLayers, labels, type BodyView } from './bodyGeometry';

export type { BodyView } from './bodyGeometry';

export function BodyFigure({
  model,
  mode,
  scale,
}: {
  model: AnalysisOverview;
  mode: BodyView;
  scale: number;
}) {
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={`${mode === 'eight' ? 'Figure eight' : 'Human figure'} movement analysis`}
      style={{ width: 306 * scale, height: 300 * scale, alignSelf: 'center' }}
    >
      <View
        style={{
          position: 'absolute',
          width: 306,
          height: 300,
          left: (306 * (scale - 1)) / 2,
          top: (300 * (scale - 1)) / 2,
          transform: [{ scale }],
        }}
      >
        {(mode === 'eight' ? eightLayers : humanLayers).map((layer) => (
          <View
            key={layer.name}
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: layer.x - layer.width / 2,
              top: layer.y - layer.height / 2,
              width: layer.width,
              height: layer.height,
              transform: [{ rotate: `${layer.rotate ?? 0}deg` }, { scaleY: layer.flip ? -1 : 1 }],
            }}
          >
            <View style={{ position: 'absolute', left: layer.insetX ?? 0, top: layer.insetY ?? 0 }}>
              <StaticAsset name={layer.name} />
            </View>
          </View>
        ))}
        {BODY_PARTS.map((part) => {
          const position = labels[mode][part],
            percent = model.bodyPercent(part);
          return (
            <View
              key={part}
              style={{ position: 'absolute', left: position.x, top: position.y, width: 50 }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.15}
                style={{
                  color: '#1A1730',
                  fontFamily: 'SpaceGrotesk_500Medium',
                  fontSize: 10,
                  lineHeight: 14,
                  letterSpacing: 0.04,
                  textAlign: position.align,
                }}
              >
                {BODY_NAMES[part]}
              </Text>
              <Text
                maxFontSizeMultiplier={1.15}
                style={{
                  marginTop: 2,
                  color: '#1A1730',
                  fontFamily: 'SpaceGrotesk_500Medium',
                  fontSize: 10,
                  lineHeight: 14,
                  textAlign: position.align,
                }}
              >
                {percent === null ? '—' : `${percent}%`}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export function BodyViewToggle({
  value,
  onChange,
  scale,
}: {
  value: BodyView;
  onChange: (value: BodyView) => void;
  scale: number;
}) {
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        backgroundColor: '#EAE5FF',
        borderRadius: 18 * scale,
        padding: 3 * scale,
      }}
    >
      {(['eight', 'human'] as const).map((mode) => (
        <Pressable
          key={mode}
          accessibilityRole="tab"
          accessibilityLabel={mode === 'eight' ? 'Figure eight view' : 'Human figure view'}
          accessibilityState={{ selected: value === mode }}
          onPress={() => onChange(mode)}
          hitSlop={5}
          style={{
            width: 31 * scale,
            minHeight: 28 * scale,
            borderRadius: 15 * scale,
            backgroundColor: value === mode ? '#FFF' : 'transparent',
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          {mode === 'eight' ? (
            <Text
              style={{
                fontSize: 19 * scale,
                lineHeight: 23 * scale,
                color: '#705DF9',
                fontFamily: 'SpaceGrotesk_600SemiBold',
              }}
            >
              8
            </Text>
          ) : (
            <Icon name="body-outline" size={18 * scale} color="#705DF9" />
          )}
        </Pressable>
      ))}
    </View>
  );
}
