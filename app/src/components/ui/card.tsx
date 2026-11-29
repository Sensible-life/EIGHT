// Compound API adapted from React Native Reusables' card registry.
import { View, type TextProps, type ViewProps } from 'react-native';
import { C } from '../../theme';
import { ui } from '../../ui/styles';
import { Text, TextStyleContext } from './text';

export function Card({ style, ...props }: ViewProps) {
  return (
    <TextStyleContext.Provider value={{ color: C.text }}>
      <View {...props} style={[ui.card, style]} />
    </TextStyleContext.Provider>
  );
}
export function CardHeader({ style, ...props }: ViewProps) {
  return <View {...props} style={[{ gap: 6 }, style]} />;
}
export function CardTitle({ style, ...props }: TextProps) {
  return <Text {...props} accessibilityRole="header" style={[ui.h3, style]} />;
}
export function CardDescription({ style, ...props }: TextProps) {
  return <Text {...props} style={[ui.body, style]} />;
}
export function CardContent({ style, ...props }: ViewProps) {
  return <View {...props} style={[{ gap: 10 }, style]} />;
}
export function CardFooter({ style, ...props }: ViewProps) {
  return (
    <View {...props} style={[{ flexDirection: 'row', alignItems: 'center', gap: 10 }, style]} />
  );
}
