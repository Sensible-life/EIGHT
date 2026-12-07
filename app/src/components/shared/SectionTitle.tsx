import { Text } from '../ui/text';
import { C } from '../../theme';
import { ui } from '../../ui/styles';
import { useWorkspaceScale } from '../../features/workspace/design';
import { View } from 'react-native';
export function SectionTitle({ title, detail }: { title: string; detail?: string }) {
  const scale = useWorkspaceScale();
  return (
    <View style={{ gap: 3 * scale, marginTop: 6 * scale }}>
      <Text
        style={{
          color: C.text,
          fontSize: 20 * scale,
          lineHeight: 26 * scale,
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
