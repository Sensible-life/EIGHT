import { Text } from '../ui/text';
import { C } from '../../theme';
import { ui } from '../../ui/styles';
import { Icon, type IconName } from '../ui/icon';
import { Pressable, View, type ViewStyle } from 'react-native';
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
  return (
    <View style={[{ backgroundColor: C.card, borderRadius: 14, overflow: 'hidden' }, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          minHeight: 72,
          paddingHorizontal: 14,
          paddingVertical: 12,
        }}
      >
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 12,
            backgroundColor: C.cardHi,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={icon} size={20} color={C.accent} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={ui.h3}>{title}</Text>
          <Text style={ui.small}>{detail}</Text>
        </View>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} color={C.dim} size={18} />
      </Pressable>
      {open && (
        <View style={{ paddingHorizontal: 14, paddingBottom: 16, paddingTop: 4, gap: 10 }}>
          {children}
        </View>
      )}
    </View>
  );
}
