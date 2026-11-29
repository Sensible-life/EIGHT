import { Text } from '../ui/text';
import { C } from '../../theme';
import { ui } from '../../ui/styles';
import { View } from 'react-native';
export function SectionTitle({ title, detail }: { title: string; detail?: string }) {
  return (
    <View style={{ gap: 3, marginTop: 6 }}>
      <Text
        style={{
          color: C.text,
          fontSize: 20,
          lineHeight: 26,
          letterSpacing: -0.5,
          fontFamily: 'SpaceGrotesk_500Medium',
        }}
      >
        {title}
      </Text>
      {!!detail && <Text style={ui.small}>{detail}</Text>}
    </View>
  );
}
