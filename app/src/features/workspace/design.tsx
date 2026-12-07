import { C } from '../../theme';
import type { PropsWithChildren, ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text } from '../../components/ui/text';
import { WorkspaceAsset, type WorkspaceAssetName } from './WorkspaceAsset';
export const workspaceColors = { purple: C.accent, pale: C.cardHi, wash: C.bg, border: C.line, text: C.text, sub: C.sub };
export function useWorkspaceScale() { const { width } = useWindowDimensions(); return Math.min(width, 560) / 402; }
export function WorkspacePage({ children, footer }: PropsWithChildren<{ footer?: ReactNode }>) {
  const scale = useWorkspaceScale();
  return <View style={{ flex: 1, backgroundColor: '#FFF' }}>
    <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 32 * scale, paddingVertical: 24 * scale, gap: 24 * scale }}>{children}</ScrollView>
    {footer && <View style={{ paddingHorizontal: 32 * scale, paddingBottom: 24 * scale, paddingTop: 8 * scale }}>{footer}</View>}
  </View>;
}
export function WorkspaceButton({ title, onPress, disabled = false, secondary = false }: { title: string; onPress: () => void; disabled?: boolean; secondary?: boolean }) {
  const scale = useWorkspaceScale();
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={{ minHeight: 56 * scale, borderRadius: 16 * scale, padding: (secondary ? 16 : 20) * scale, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16 * scale, backgroundColor: disabled ? '#F0F0F0' : secondary ? workspaceColors.pale : workspaceColors.purple }}>
    {secondary && <WorkspaceAsset name="plus" scale={scale} />}
    <Text style={{ flexShrink: 1, textAlign: 'center', fontFamily: 'Manrope-SemiBold', fontSize: 18 * scale, color: disabled ? '#9F9F9F' : secondary ? '#000' : '#FFF' }}>{title}</Text>
    {!secondary && <View style={{ opacity: disabled ? 0.3 : 1 }}><WorkspaceAsset name="next" scale={scale} /></View>}
  </Pressable>;
}
export function WorkspaceAction({ title, detail, icon, onPress, primary = false }: { title: string; detail: string; icon: WorkspaceAssetName; onPress: () => void; primary?: boolean }) {
  const scale = useWorkspaceScale();
  return <Pressable accessibilityRole="button" onPress={onPress} style={{ borderRadius: 16 * scale, paddingVertical: (primary ? 16 : 8) * scale, paddingLeft: 20 * scale, paddingRight: 16 * scale, borderWidth: primary ? 0 : 1, borderColor: workspaceColors.border, backgroundColor: primary ? workspaceColors.purple : '#FFF', flexDirection: 'row', alignItems: 'center', gap: 20 * scale }}>
    <WorkspaceAsset name={icon} scale={scale} />
    <View style={{ flex: 1, minHeight: 45 * scale, justifyContent: 'center', gap: 4 * scale }}>
      <Text style={[ws.title, { fontSize: 18 * scale, color: primary ? '#FFF' : '#000' }]}>{title}</Text>
      <Text style={[ws.detail, { fontSize: 12 * scale, color: primary ? '#FFF' : workspaceColors.sub }]}>{detail}</Text>
    </View>
  </Pressable>;
}
export const ws = StyleSheet.create({
  heading: { fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 20, lineHeight: 28, color: '#000' },
  title: { fontFamily: 'Manrope-SemiBold', fontSize: 18, color: '#000' },
  body: { fontFamily: 'Manrope-Regular', fontSize: 16, color: workspaceColors.text },
  detail: { fontFamily: 'Manrope-Regular', fontSize: 12, color: workspaceColors.sub },
});
