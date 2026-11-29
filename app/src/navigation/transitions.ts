import { Animated, Easing } from 'react-native';
import type { StackCardInterpolationProps } from 'expo-router/js-stack';
export const transition = {
  open: { animation: 'timing' as const, config: { duration: 220, easing: Easing.in(Easing.quad) } },
  close: {
    animation: 'timing' as const,
    config: { duration: 260, easing: Easing.out(Easing.quad) },
  },
};
export const slideCard = ({ current, next, layouts, index }: StackCardInterpolationProps) => ({
  cardStyle: {
    transform: [
      {
        translateX: Animated.add(
          index === 0
            ? 0
            : current.progress.interpolate({
                inputRange: [0, 1],
                outputRange: [layouts.screen.width, 0],
                extrapolate: 'clamp',
              }),
          next
            ? next.progress.interpolate({
                inputRange: [0, 1],
                outputRange: [0, -layouts.screen.width * 0.23],
                extrapolate: 'clamp',
              })
            : 0,
        ),
      },
    ],
  },
});
