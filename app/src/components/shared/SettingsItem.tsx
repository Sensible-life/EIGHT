import { Text } from '../ui/text';
import { C } from '../../theme';
import { ui } from '../../ui/styles';
import { Icon, type IconName } from '../ui/icon';
import { Pressable, View, type ViewStyle } from 'react-native';
import { useWorkspaceScale } from '../../features/workspace/design';
import { useState, type PropsWithChildren } from 'react';
export function SettingsItem({
  title,
  detail,
  icon,
  children,
  initiallyOpen = false,
  style,
}: PropsWithChildren<{
  title: string;
  detail: string;
  icon: IconName;
  initiallyOpen?: boolean;
  style?: ViewStyle;
}>) {
  const [open, setOpen] = useState(initiallyOpen);
  const scale = useWorkspaceScale();
  return (
    <View style={[{ backgroundColor: C.card, borderRadius: 16 * scale, borderWidth: 1, borderColor: open ? C.accent : C.line, overflow: 'hidden' }, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12 * scale,
          minHeight: Math.max(64, 76 * scale),
          paddingHorizontal: 16 * scale,
          paddingVertical: 16 * scale,
        }}
      >
        <View
          style={{
            width: 40 * scale,
            height: 40 * scale,
            borderRadius: 12 * scale,
            backgroundColor: C.cardHi,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={icon} size={20 * scale} color={C.accent} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={[ui.h3, { fontFamily: 'Manrope-SemiBold', fontSize: 18 * scale }]}>{title}</Text>
          <Text style={[ui.small, { fontSize: 12 * scale, lineHeight: 18 * scale }]}>{detail}</Text>
        </View>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} color={C.dim} size={18} />
      </Pressable>
      {open && (
        <View style={{ paddingHorizontal: 16 * scale, paddingBottom: 20 * scale, paddingTop: 8 * scale, gap: 14 * scale }}>
          {children}
        </View>
      )}
    </View>
  );
}
