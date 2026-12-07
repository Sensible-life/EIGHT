// React Native Reusables text-context composition, adapted to the app's StyleSheet theme.
import { createContext, useContext } from 'react';
import { Text as NativeText, type StyleProp, type TextProps, type TextStyle } from 'react-native';

export const fonts = {
  light: 'SpaceGrotesk_300Light',
  medium: 'SpaceGrotesk_500Medium',
  semibold: 'SpaceGrotesk_600SemiBold',
} as const;
export const TextStyleContext = createContext<StyleProp<TextStyle>>(undefined);
const NestedText = createContext(false);

export function Text({ style, ...props }: TextProps) {
  const nested = useContext(NestedText);
  const inheritedStyle = useContext(TextStyleContext);
  return (
    <NestedText.Provider value>
      <NativeText
        {...props}
        style={[!nested && { fontFamily: 'Manrope-Regular' }, !nested && inheritedStyle, style]}
      />
    </NestedText.Provider>
  );
}
