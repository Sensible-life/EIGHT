import { useId, type PropsWithChildren } from 'react';
import { View, StyleSheet, type ViewProps } from 'react-native';
import Svg, { Defs, LinearGradient, Stop, Rect } from 'react-native-svg';
/** Uses the SVG renderer already bundled in the development app. */
export function GradientSurface({
  colors,
  vertical = false,
  children,
  style,
  ...props
}: PropsWithChildren<ViewProps & { colors: string[]; vertical?: boolean }>) {
  const id = useId().replace(/:/g, '');
  return (
    <View {...props} style={[style, { overflow: 'hidden' }]}>
      <Svg
        pointerEvents="none"
        width="100%"
        height="100%"
        style={StyleSheet.absoluteFill}
      >
        <Defs>
          <LinearGradient
            id={id}
            x1="0%"
            y1="0%"
            x2={vertical ? '0%' : '100%'}
            y2="100%"
          >
            {colors.map((color, i) => (
              <Stop
                key={i}
                offset={`${(i / Math.max(1, colors.length - 1)) * 100}%`}
                stopColor={color}
              />
            ))}
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
      {children}
    </View>
  );
}
