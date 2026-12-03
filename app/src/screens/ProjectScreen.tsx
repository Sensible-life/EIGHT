import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '../components/ui/text';
import VideoPreview from '../components/shared/VideoPreview';
import { useLibrary } from '../state/LibraryProvider';
import { fmtTime } from '../theme';
import { WorkspaceAction, WorkspacePage, useWorkspaceScale, workspaceColors as colors, ws } from '../features/workspace/design';
import { WorkspaceAsset } from '../features/workspace/WorkspaceAsset';
export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, choose, start } = useLibrary();
  const project = data.projects.find(p => p.id === id);
  const [selected, setSelected] = useState<string | null>(null);
  const scale = useWorkspaceScale();
  const finished = (data.extras?.finished ?? []).filter(v => v.projectId === id).sort((a, b) => b.createdAt - a.createdAt);
  const duration = Math.max(0, ...data.sessions.filter(s => s.projectId === id).map(s => s.duration));
  if (!project) return <WorkspacePage><Text style={ws.title}>Project not found</Text></WorkspacePage>;
  return <WorkspacePage>
    <View style={{ marginHorizontal: -8 * scale, gap: 4 * scale }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 * scale }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to workspace" hitSlop={10} onPress={() => router.canGoBack() ? router.back() : router.replace('/workspace')}><WorkspaceAsset name="back" scale={scale} /></Pressable>
        <Text style={[ws.heading, { flex: 1, fontSize: 20 * scale, lineHeight: 28 * scale }]} numberOfLines={2}>{project.job.name.replace(/\.[^.]+$/, '')}</Text>
      </View>
      <Text style={[ws.detail, { marginLeft: 32 * scale, fontSize: 12 * scale }]}>{project.job.stems?.length ?? 0} layers{duration > 0 ? ` · ${fmtTime(duration)}` : ''}</Text>
    </View>
    <View style={{ gap: 20 * scale }}>
      <WorkspaceAction title="Practice" detail="Explore music and create movements" icon="play" primary onPress={() => { choose(id); router.push({ pathname: '/session', params: { id: start(id) } }); }} />
      <WorkspaceAction title="Edit choreography" detail="Arrange and edit saved clips" icon="edit" onPress={() => router.push({ pathname: '/editor', params: { id } })} />
    </View>
    <View style={{ gap: 12 * scale, paddingTop: 24 * scale }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={[ws.title, { fontSize: 18 * scale }]}>Saved videos</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="View all saved videos" onPress={() => router.push({ pathname: '/workspace-archive', params: { tab: 'saved', project: id } })} style={{ flexDirection: 'row', gap: 4 * scale, alignItems: 'center', minHeight: 32 }}><Text style={[ws.body, { fontSize: 14 * scale, color: colors.purple }]}>View all</Text><WorkspaceAsset name="caret" scale={scale} /></Pressable>
      </View>
      {finished.length ? finished.slice(0, 3).map(video => <View key={video.id}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Play ${video.name}`} onPress={() => setSelected(selected === video.id ? null : video.id)} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 16 * scale, padding: 12 * scale, flexDirection: 'row', gap: 16 * scale }}>
          <View style={{ width: '32%', aspectRatio: 100 / 56, borderRadius: 8 * scale, backgroundColor: colors.pale, justifyContent: 'center', alignItems: 'center' }}><WorkspaceAsset name="edit" scale={scale} /></View>
          <View style={{ flex: 1, gap: 4 * scale }}><Text numberOfLines={2} style={[ws.body, { fontSize: 16 * scale }]}>{video.name}</Text><Text style={[ws.detail, { fontSize: 12 * scale }]}>{fmtTime(Math.max(0, ...video.clips.map(c => c.start + c.duration)))} · Completed</Text></View>
        </Pressable>
        {selected === video.id && <VideoPreview uri={video.video} />}
      </View>) : <Text style={[ws.detail, { fontSize: 12 * scale }]}>Completed choreography videos will appear here.</Text>}
    </View>
  </WorkspacePage>;
}
