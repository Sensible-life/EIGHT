import { View } from 'react-native';
import { Text } from '../../components/ui/text';
import { WorkspaceAsset } from '../workspace/WorkspaceAsset';
import { useWorkspaceScale, ws } from '../workspace/design';
export function AnalyzingMusic({ title, detail }: { title: string; detail: string }) {
  const s = useWorkspaceScale();
  return <View style={{ flex: 1, minHeight: 360 * s, justifyContent: 'center', alignItems: 'center', gap: 24 * s }}>
    <View style={{ width: 280 * s, height: 158 * s }}>
      <View style={{ position: 'absolute', left: 74 * s, top: 0 }}><WorkspaceAsset name="body" scale={s} /></View>
      <View style={{ position: 'absolute', left: 113 * s, top: 29 * s }}><WorkspaceAsset name="eye" scale={s} /></View>
      <View style={{ position: 'absolute', left: 152 * s, top: 29 * s }}><WorkspaceAsset name="eye" scale={s} /></View>
      <View style={{ position: 'absolute', left: 128 * s, top: 55 * s }}><WorkspaceAsset name="mouth" scale={s} /></View>
      <View style={{ position: 'absolute', left: 9 * s, top: 52 * s, transform: [{ rotate: '-22.66deg' }] }}><WorkspaceAsset name="orbit" scale={s} /></View>
    </View>
    <Text accessibilityLiveRegion="polite" style={[ws.heading, { fontSize: 20 * s, textAlign: 'center' }]}>{title}</Text>
    <Text style={[ws.detail, { textAlign: 'center' }]}>{detail}</Text>
  </View>;
}
