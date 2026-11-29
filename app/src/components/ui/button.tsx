// Source-owned shadcn / React Native Reusables composition, with native styles.
import { Pressable, StyleSheet, type PressableProps } from 'react-native';
import { C } from '../../theme';
import { TextStyleContext, fonts } from './text';

type ButtonVariant = 'default' | 'secondary' | 'outline' | 'ghost';
export type ButtonProps = PressableProps & { variant?: ButtonVariant };
const variants = StyleSheet.create({
  default: { backgroundColor: C.accent },
  secondary: { backgroundColor: C.cardHi },
  outline: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  ghost: { backgroundColor: 'transparent' },
});
const base = StyleSheet.create({
  root: {
    borderRadius: 14,
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

export function Button({
  variant = 'default',
  style,
  disabled,
  accessibilityState,
  ...props
}: ButtonProps) {
  return (
    <TextStyleContext.Provider
      value={{
        color: variant === 'default' ? '#FFF' : C.accent,
        fontFamily: fonts.semibold,
        fontSize: 14,
        flexShrink: 1,
        textAlign: 'center',
      }}
    >
      <Pressable
        {...props}
        accessibilityRole="button"
        accessibilityState={{ ...accessibilityState, disabled: !!disabled }}
        disabled={disabled}
        style={(state) => [
          base.root,
          variants[variant],
          { opacity: disabled ? 0.4 : state.pressed ? 0.75 : 1 },
          typeof style === 'function' ? style(state) : style,
        ]}
      />
    </TextStyleContext.Provider>
  );
}
