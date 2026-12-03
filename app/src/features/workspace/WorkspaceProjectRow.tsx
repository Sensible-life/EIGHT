import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Text } from '../../components/ui/text';
import type { Project } from '../../state/model';
import { WorkspaceAsset } from './WorkspaceAsset';
import { useWorkspaceScale, workspaceColors as colors, ws } from './design';
export function editedLabel(time: number, now = Date.now()) {
  const days = Math.max(0, Math.floor((now - time) / 86400000));
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`;
}
export function WorkspaceProjectRow({ project }: { project: Project }) {
  const scale = useWorkspaceScale();
  return <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 16 * scale, padding: 12 * scale, flexDirection: 'row', gap: 8 * scale, backgroundColor: '#FFF' }}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${project.job.name}`} onPress={() => router.push({ pathname: '/project', params: { id: project.id } })} style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 16 * scale }}>
      <View style={{ width: '40%', aspectRatio: 120 / 67, borderRadius: 8 * scale, backgroundColor: colors.wash, alignItems: 'center', justifyContent: 'center' }}><WorkspaceAsset name="note" scale={scale} /></View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 * scale }}><Text numberOfLines={2} style={[ws.title, { fontSize: 18 * scale }]}>{project.job.name.replace(/\.[^.]+$/, '')}</Text><Text style={[ws.detail, { fontSize: 12 * scale }]}>{editedLabel(project.updatedAt)}</Text></View>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={`Manage ${project.job.name}`} hitSlop={10} onPress={() => router.push({ pathname: '/project-details', params: { id: project.id } })}><WorkspaceAsset name="more" scale={scale} /></Pressable>
  </View>;
}
