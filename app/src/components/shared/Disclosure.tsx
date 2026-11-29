import { Text } from '../ui/text';
import { C } from '../../theme';
import { ui } from '../../ui/styles';
import { Icon, type IconName } from '../ui/icon';
import { Pressable, View, type ViewStyle } from 'react-native';
import { useState, type PropsWithChildren } from 'react';
import { Card } from '../ui/card';
export function Disclosure({
  title,
  detail,
  icon,
  children,
  initiallyOpen = false,
  style,
  dark = false,
}: PropsWithChildren<{
  title: string;
  detail?: string;
  icon?: IconName;
  initiallyOpen?: boolean;
  style?: ViewStyle;
  dark?: boolean;
}>) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <Card style={dark ? { backgroundColor: C.missionSurface, ...style } : style}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        style={[ui.row, { minHeight: 44 }]}
      >
        {icon && (
          <View style={ui.iconCircle}>
            <Icon name={icon} color={C.accent} size={21} />
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[ui.h3, dark && { color: '#FFF' }]}>{title}</Text>
          {!!detail && <Text style={[ui.small, dark && { color: '#AAA0AD' }]}>{detail}</Text>}
        </View>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} color={C.dim} size={18} />
      </Pressable>
      <View style={open ? { gap: 10 } : { display: 'none' }}>{children}</View>
    </Card>
  );
}
