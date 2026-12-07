import { useState } from 'react';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Text } from '../components/ui/text';
import { type LalalStem } from '../api';
import { STEM_LABELS } from '../theme';
import { WorkspaceAsset } from '../features/workspace/WorkspaceAsset';
import { WorkspaceAction, WorkspaceButton, WorkspacePage, useWorkspaceScale, ws, workspaceColors as colors } from '../features/workspace/design';
import { useProjectCreation } from '../features/project-creation/useProjectCreation';
import { AnalyzingMusic } from '../features/project-creation/AnalyzingMusic';
const layers: LalalStem[] = ['vocals', 'drum', 'bass', 'electric_guitar', 'piano', 'strings', 'synthesizer', 'wind', 'acoustic_guitar'];
export default function ChooseMusicScreen() {
  const flow = useProjectCreation();
  const scale = useWorkspaceScale();
  const [library, setLibrary] = useState(false), [all, setAll] = useState(false);
  if (flow.busy) return <WorkspacePage>
    <AnalyzingMusic title={flow.phase === 'save' ? 'Saving your project…' : flow.phase === 'upload' ? 'Uploading your music…' : 'Analyzing your music…'} detail={flow.phase === 'process' && flow.job ? `${flow.job.stage} · ${Math.round(flow.job.progress * 100)}%` : flow.phase === 'save' ? 'Saving layers on this device.' : ''} />
    {!!flow.error && <Text accessibilityLiveRegion="polite" style={ws.detail}>{flow.error}</Text>}
    {flow.phase !== 'save' && <WorkspaceButton title={flow.phase === 'upload' ? 'Cancel upload' : 'Continue later'} secondary onPress={flow.continueLater} />}
    {flow.phase === 'process' && <Text style={ws.detail}>Analysis continues on the server. Open Music library to resume.</Text>}
  </WorkspacePage>;
  const localIds = new Set(flow.data.projects.filter(p => p.server === flow.data.server).map(p => p.job.id));
  const availableJobs = flow.jobs.filter(job => !localIds.has(job.id));
  return <WorkspacePage footer={!library && <WorkspaceButton title={flow.job?.status === 'done' ? 'Save project' : 'Separate & Create'} disabled={flow.job?.status !== 'done' && (!flow.file || !flow.stems.length)} onPress={() => void flow.create()} />}>
    <View style={{ gap: 20 * scale }}>
      <Text style={[ws.title, { fontSize: 18 * scale }]}>{library ? 'Music library' : 'Choose music'}</Text>
      {library ? <>
        <Pressable accessibilityRole="button" onPress={() => setLibrary(false)} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={[ws.body, { color: colors.purple }]}>Back to music selection</Text></Pressable>
        <Text style={ws.detail}>Existing layers are reused without separating the song again.</Text>
        {flow.data.projects.map(p => <WorkspaceAction key={p.id} title={p.job.name.replace(/\.[^.]+$/, '')} detail={`${p.job.stems?.length ?? 0} layers · On this device`} icon="note" onPress={() => void flow.open(p.job, p.server)} />)}
        {availableJobs.map(job => <WorkspaceAction key={job.id} title={job.name.replace(/\.[^.]+$/, '')} detail={job.status === 'done' ? `${job.stems?.length ?? 0} layers · Ready` : `${job.stage} · ${Math.round(job.progress * 100)}%`} icon="note" onPress={() => void flow.open(job)} />)}
        {!availableJobs.length && !flow.data.projects.length && <Text style={ws.detail}>No music yet. Upload a song to get started.</Text>}
        <Pressable accessibilityRole="button" onPress={() => void flow.refresh()} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={[ws.body, { color: colors.purple }]}>Refresh library</Text></Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.push('/music-library')} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={ws.detail}>Import separated files / advanced options</Text></Pressable>
      </> : flow.file ? <View style={{ borderRadius: 16 * scale, backgroundColor: colors.wash, flexDirection: 'row', alignItems: 'center', padding: 16 * scale, gap: 20 * scale }}>
        <WorkspaceAsset name="note" scale={scale} /><View style={{ flex: 1, gap: 4 * scale }}><Text style={[ws.title, { fontSize: 18 * scale }]} numberOfLines={2}>{flow.file.name.replace(/\.[^.]+$/, '')}</Text><Text style={ws.detail}>{flow.file.name.split('.').pop()?.toUpperCase()}{flow.file.size ? ` · ${(flow.file.size / 1048576).toFixed(1)} MB` : ''}</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel="Remove selected song" onPress={flow.clear} hitSlop={10}><WorkspaceAsset name="close" scale={scale} /></Pressable>
      </View> : <>
        <WorkspaceAction title="Upload a song" detail="MP3, WAV" icon="upload" onPress={() => void flow.pick()} />
        <WorkspaceAction title="Choose from library" detail="Use previously imported music" icon="library" onPress={() => { setLibrary(true); void flow.refresh(); }} />
      </>}
    </View>
    {!library && <View style={{ gap: 20 * scale, paddingTop: 24 * scale }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}><Text style={[ws.title, { flexShrink: 1, fontSize: 18 * scale }]}>Select music layers</Text><Text style={[ws.detail, { color: flow.file ? colors.purple : colors.sub }]}>{flow.file ? flow.stems.length : 0} selected</Text></View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 * scale }}>{layers.slice(0, all ? layers.length : 8).map(layer => {
        const checked = !!flow.file && flow.stems.includes(layer);
        return <Pressable key={layer} accessibilityRole="checkbox" accessibilityState={{ checked, disabled: !flow.file }} disabled={!flow.file} onPress={() => flow.setStems(current => current.includes(layer) ? current.filter(s => s !== layer) : [...current, layer])}
          style={{ width: '47%', flexGrow: 1, minHeight: 38 * scale, borderRadius: 999, paddingHorizontal: 12 * scale, paddingVertical: 8 * scale, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: checked ? colors.purple : 'transparent', backgroundColor: !flow.file ? '#F0F0F0' : checked ? colors.pale : colors.wash }}>
          <Text style={{ fontFamily: checked ? 'Manrope-SemiBold' : 'Manrope-Regular', fontSize: 14 * scale, textAlign: 'center', color: !flow.file ? '#9F9F9F' : checked ? colors.purple : '#000' }}>{layer === 'drum' ? 'Drums' : layer === 'electric_guitar' ? 'Guitar' : STEM_LABELS[layer]}</Text>
        </Pressable>;
      })}</View>
      <Pressable accessibilityRole="button" disabled={!flow.file} accessibilityState={{ expanded: all, disabled: !flow.file }} onPress={() => setAll(!all)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 * scale, minHeight: 32 }}><Text style={[ws.body, { fontSize: 14 * scale, color: flow.file ? colors.sub : '#9F9F9F' }]}>{all ? 'Show fewer layers' : 'Show all layers'}</Text><WorkspaceAsset name="down" scale={scale} /></Pressable>
      {flow.file && <Text style={ws.detail}>Your song will be sent to LALAL.AI. Remaining audio is kept as an additional layer.</Text>}
    </View>}
    {!!flow.error && <View style={{ gap: 8 }}><Text accessibilityLiveRegion="polite" style={[ws.detail, { color: '#BE3954' }]}>{flow.error}</Text><Pressable accessibilityRole="button" onPress={() => router.push('/settings')}><Text style={[ws.body, { color: colors.purple }]}>Connection settings</Text></Pressable></View>}
  </WorkspacePage>;
}
