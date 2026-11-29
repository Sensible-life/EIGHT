import { Pressable, View } from 'react-native';
import { C } from '../../theme';
import { Text } from './text';
export function ScreenTabs<T extends string>({
  items,
  value,
  onChange,
}: {
  items: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View
      accessibilityRole="tablist"
      style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: C.line }}
    >
      {items.map(([key, title]) => (
        <Pressable
          key={key}
          accessibilityRole="tab"
          accessibilityState={{ selected: value === key }}
          onPress={() => onChange(key)}
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 48,
            justifyContent: 'center',
            alignItems: 'center',
            borderBottomWidth: 2,
            borderBottomColor: value === key ? C.accent : 'transparent',
            marginBottom: -1,
          }}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            style={{
              textAlign: 'center',
              color: value === key ? C.accent : C.sub,
              fontSize: 12,
              fontFamily: value === key ? 'SpaceGrotesk_600SemiBold' : 'SpaceGrotesk_500Medium',
            }}
          >
            {title}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
