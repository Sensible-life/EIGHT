import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { Text } from '../components/ui/text';
import { WorkspaceButton, WorkspacePage, useWorkspaceScale, ws } from '../features/workspace/design';
import { WorkspaceAsset, type WorkspaceAssetName } from '../features/workspace/WorkspaceAsset';
const steps: { icon: WorkspaceAssetName; title: string; detail: string }[] = [
  { icon: 'music', title: 'Choose music', detail: 'Upload a song or select from your library.' },
  { icon: 'layers', title: 'Select music layers', detail: 'Choose the layers you want to separate.' },
  { icon: 'wave', title: 'Separate & create project', detail: 'Prepare your track for choreography.' },
];
export default function NewSessionScreen() {
  const params = useLocalSearchParams<{ missionId?: string; missionTitle?: string }>();
  const scale = useWorkspaceScale();
  return <WorkspacePage footer={<WorkspaceButton title="Choose music" onPress={() => router.push({ pathname: '/choose-music', params })} />}>
    <View style={{ paddingTop: 60 * scale, gap: 40 * scale }}>
      <View style={{ alignItems: 'center', gap: 4 * scale }}><Text style={[ws.heading, { fontSize: 20 * scale, lineHeight: 28 * scale }]}>Start a new project</Text><Text style={[ws.body, { color: '#606161', fontSize: 16 * scale, textAlign: 'center' }]}>Turn your music into choreography.</Text></View>
      <View style={{ gap: 20 * scale }}>{steps.map((step, index) => <View key={step.title} style={{ flexDirection: 'row', gap: 8 * scale }}>
        <View style={{ width: 24 * scale, alignItems: 'center' }}><View style={{ height: 24 * scale, justifyContent: 'center' }}><WorkspaceAsset name={step.icon} scale={scale} /></View>{index < 2 && <View style={{ position: 'absolute', top: 27 * scale }}><WorkspaceAsset name="connector" scale={scale} /></View>}</View>
        <View style={{ flex: 1, gap: 4 * scale }}><Text style={[ws.title, { fontSize: 18 * scale }]}>{step.title}</Text><Text style={[ws.detail, { fontSize: 12 * scale }]}>{step.detail}</Text></View>
      </View>)}</View>
    </View>
  </WorkspacePage>;
}
