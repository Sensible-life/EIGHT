import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '../components/ui/text';
import { useLibrary } from '../state/LibraryProvider';
import { WorkspaceAsset } from '../features/workspace/WorkspaceAsset';
import { WorkspaceButton, WorkspacePage, useWorkspaceScale, ws } from '../features/workspace/design';
import { WorkspaceProjectRow } from '../features/workspace/WorkspaceProjectRow';
export default function WorkspaceScreen() {
  const { data } = useLibrary();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const [sort, setSort] = useState<'recent' | 'name'>('recent');
  const [sorting, setSorting] = useState(false);
  const scale = useWorkspaceScale();
  useEffect(() => { if (tab === 'saved' || tab === 'history') router.replace({ pathname: '/workspace-archive', params: { tab } }); }, [tab]);
  const projects = [...data.projects].sort((a, b) => sort === 'recent' ? b.updatedAt - a.updatedAt : a.job.name.localeCompare(b.job.name));
  return <WorkspacePage>
    <WorkspaceButton title="Start a new project" secondary onPress={() => router.push('/new-session')} />
    {projects.length ? <>
      <Pressable accessibilityRole="button" accessibilityLabel="Sort projects" accessibilityState={{ expanded: sorting }} onPress={() => setSorting(!sorting)} style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 * scale, minHeight: 24 * scale }}>
        <Text style={[ws.body, { fontSize: 16 * scale }]}>{sort === 'recent' ? 'Recently Edited' : 'Project name'}</Text><WorkspaceAsset name="sort" scale={scale} />
      </Pressable>
      {sorting && <View style={{ alignItems: 'flex-end' }}>{(['recent', 'name'] as const).map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: value === sort }} onPress={() => { setSort(value); setSorting(false); }} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={ws.body}>{value === 'recent' ? 'Recently Edited' : 'Project name'}</Text></Pressable>)}</View>}
      {projects.map(project => <WorkspaceProjectRow key={project.id} project={project} />)}
    </> : <View style={{ flex: 1, minHeight: 260 * scale, justifyContent: 'center', alignItems: 'center', gap: 16 * scale }}>
      <WorkspaceAsset name="folder" scale={scale} />
      <View style={{ gap: 4 * scale, alignItems: 'center' }}><Text style={[ws.title, { fontSize: 18 * scale }]}>No projects yet</Text><Text style={[ws.detail, { fontSize: 12 * scale, textAlign: 'center' }]}>Your choreography projects will appear here.</Text></View>
    </View>}
  </WorkspacePage>;
}
