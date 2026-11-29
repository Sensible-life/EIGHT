import { Text } from '../components/ui/text';
import { TextInput } from '../components/ui/input';
import { displayMessage } from '../ui/displayMessage';
import { router, useLocalSearchParams } from 'expo-router';
import { api } from '../api';
import { useState } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import { saveMedia, deleteMedia } from '../storage/media';
import { confirmAction } from '../ui/confirm';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useLibrary } from '../state/LibraryProvider';
import { C, fmtTime, STEM_LABELS } from '../theme';
import { ActionButton } from '../components/shared/ActionButton';
import { Card } from '../components/ui/card';
import { Disclosure } from '../components/shared/Disclosure';
import { Empty } from '../components/shared/EmptyState';
import { Icon } from '../components/ui/icon';
import { Page } from '../components/layout/Page';
import { ui } from '../ui/styles';
import ProjectVideos from '../features/workspace/ProjectVideos';
import CompositionEditor from '../features/workspace/CompositionEditor';
export default function ProjectScreen() {
  const { width, fontScale } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    data,
    choose,
    start,
    patchProject,
    removeProject,
    removeSession,
    cacheProject,
    clearCache,
  } = useLibrary();
  const project = data.projects.find((p) => p.id === id);
  const sessions = data.sessions.filter((s) => s.projectId === id);
  const [name, setName] = useState(''),
    [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setStatus(displayMessage(e));
    } finally {
      setBusy(false);
    }
  };
  if (!project)
    return (
      <Page>
        <Empty
          title={'Project not found'}
          detail={'Choose another track from your workspace.'}
          action={'Workspace'}
          onPress={() => router.replace('/workspace')}
        />
      </Page>
    );
  return (
    <Page>
      <Card style={{ backgroundColor: '#F1DCF5', borderRadius: 16, padding: 16, gap: 12 }}>
        <View style={ui.row}>
          <View style={[ui.iconCircle, { width: 42, height: 42 }]}>
            <Icon name="musical-notes" color={C.accent} size={20} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={ui.h3}>Music & layers</Text>
            <Text style={ui.small}>
              {project.job.stems?.length ?? 0} layers
              {project.job.tempo ? ` · ${Math.round(project.job.tempo)} BPM` : ''}
            </Text>
          </View>
        </View>
        {!!project.job.stems?.length && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6 }}
          >
            {project.job.stems.map((stem) => (
              <Text key={stem} style={[ui.pill, { backgroundColor: '#FFFFFF99' }]}>
                {STEM_LABELS[stem] ?? stem}
              </Text>
            ))}
          </ScrollView>
        )}
        <View
          style={{ flexDirection: width >= 350 && fontScale <= 1.2 ? 'row' : 'column', gap: 8 }}
        >
          <View style={{ flex: 1 }}>
            <ActionButton
              title="Practice"
              icon="play"
              onPress={() => {
                choose(project.id);
                router.push({ pathname: '/session', params: { id: start(project.id) } });
              }}
            />
          </View>
          <View style={{ flex: 1 }}>
            <ActionButton
              title="Motion analysis"
              secondary
              onPress={() => router.push({ pathname: '/motion', params: { project: project.id } })}
            />
          </View>
        </View>
      </Card>
      <ProjectVideos projectId={project.id} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open choreography timeline"
        onPress={() => router.push({ pathname: '/editor', params: { id: project.id } })}
        style={{
          minHeight: 78,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          borderRadius: 16,
          padding: 16,
          backgroundColor: '#F0DCF5',
        }}
      >
        <View style={[ui.iconCircle, { width: 42, height: 42, backgroundColor: '#FFFFFF99' }]}>
          <Icon name="film-outline" color={C.accent} size={20} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={ui.h3}>Choreography</Text>
          <Text style={ui.small}>
            {data.extras?.timelines.find((t) => t.projectId === project.id)?.clips.length ?? 0}{' '}
            clips · autosaved
          </Text>
        </View>
        <Icon name="arrow-forward" size={19} color={C.accent} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="View project analysis"
        onPress={() => router.push({ pathname: '/analysis', params: { project: project.id } })}
        style={{
          minHeight: 70,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          borderRadius: 16,
          padding: 14,
          backgroundColor: C.card,
        }}
      >
        <View style={[ui.iconCircle, { width: 42, height: 42 }]}>
          <Icon name="analytics-outline" color={C.accent} size={20} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={ui.h3}>Project analysis</Text>
          <Text style={ui.small}>Movement · layers · sessions</Text>
        </View>
        <Icon name="arrow-forward" size={18} color={C.dim} />
      </Pressable>
      <Disclosure
        title="Project details"
        detail="Sessions · files · settings"
        icon="options-outline"
      >
        {!!data.extras?.compositions.some((c) => c.projectId === project.id) && (
          <Disclosure
            style={{ backgroundColor: C.bg, borderRadius: 14, padding: 12 }}
            title="Previous compositions"
            detail="Practice arrangements"
            icon="layers-outline"
          >
            <CompositionEditor projectId={project.id} />
          </Disclosure>
        )}
        <Disclosure
          style={{ backgroundColor: C.bg, borderRadius: 14, padding: 12 }}
          title={'Manage project'}
          detail={'Name · files · delete'}
          icon="options-outline"
        >
          <TextInput
            style={ui.input}
            accessibilityLabel={'Project name'}
            placeholder={project.job.name}
            value={name}
            onChangeText={setName}
            maxLength={120}
          />
          <ActionButton
            title={'Rename'}
            secondary
            disabled={!name.trim()}
            onPress={() => {
              patchProject(id, { job: { ...project.job, name: name.trim() } });
              setName('');
              setStatus('Name updated.');
            }}
          />
          {project.job.config.model !== 'imported' && (
            <ActionButton
              title={project.cached ? 'Remove download' : 'Save offline'}
              disabled={busy}
              secondary
              onPress={() => {
                if (project.cached)
                  confirmAction(
                    'Remove download',
                    'You will need to reconnect to the original server.',
                    () =>
                      void run(async () => {
                        await clearCache(id);
                        setStatus('Download removed from this device.');
                      }),
                  );
                else
                  void run(async () => {
                    await cacheProject(id, (done, total) =>
                      setStatus(`Saving files ${done}/${total}`),
                    );
                    setStatus('Saved offline.');
                  });
              }}
            />
          )}
          {!['demo', 'imported'].includes(project.job.config.model) && (
            <ActionButton
              title={'Reconnect to current server'}
              secondary
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  const fresh = await api.job(data.server, project.job.id);
                  if (fresh.status !== 'done' || !fresh.files || !Object.keys(fresh.files).length)
                    throw new Error('No completed job found on the current server.');
                  patchProject(id, {
                    server: data.server,
                    job: {
                      ...fresh,
                      name: project.job.name,
                      files: project.cached ? project.job.files : fresh.files,
                    },
                    ...(project.cached ? { remoteFiles: fresh.files } : {}),
                  });
                  setStatus('Reconnected to files on the current server.');
                })
              }
            />
          )}
          <Text style={ui.small}>
            Reconnect each layer if files are missing or records were restored from another device.
          </Text>
          {Object.keys(project.job.files ?? {}).map((stem) => (
            <ActionButton
              key={stem}
              title={`${STEM_LABELS[stem] ?? stem} · reconnect file`}
              secondary
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  const r = await DocumentPicker.getDocumentAsync({
                    type: 'audio/*',
                    copyToCacheDirectory: true,
                  });
                  if (r.canceled) return;
                  const uri = await saveMedia(
                    r.assets[0].uri,
                    /\.[a-zA-Z0-9]+$/.exec(r.assets[0].name)?.[0] ?? '.wav',
                  );
                  const previous = project.job.files?.[stem];
                  patchProject(id, {
                    job: { ...project.job, files: { ...project.job.files, [stem]: uri } },
                  });
                  if (previous) await deleteMedia(previous);
                  setStatus('Layer file reconnected.');
                })
              }
            />
          ))}
          <ActionButton
            title={'Delete project and history'}
            secondary
            disabled={busy}
            onPress={() =>
              confirmAction(
                'Delete project',
                "This project's sessions, videos, timeline, and completed MP4s will be deleted from this device. The server originals will remain.",
                () =>
                  void run(async () => {
                    await removeProject(id);
                    router.replace('/workspace');
                  }),
              )
            }
          />
          {!!status && (
            <Text accessibilityLiveRegion="polite" style={ui.body}>
              {status}
            </Text>
          )}
        </Disclosure>
        <Disclosure
          style={{ backgroundColor: C.bg, borderRadius: 14, padding: 12 }}
          title={`Session history · ${sessions.length}`}
          detail={'Practice session history'}
          icon="time-outline"
        >
          {sessions.length ? (
            sessions.map((s) => (
              <Card key={s.id}>
                <View style={ui.between}>
                  <Text style={ui.h3}>{new Date(s.startedAt).toLocaleDateString('en-US')}</Text>
                  <Text style={ui.pill}>{s.endedAt ? 'Completed' : 'Available to resume'}</Text>
                </View>
                <Text style={ui.body}>
                  {fmtTime(s.listened)} played · last position {fmtTime(s.position)}
                </Text>
                {!s.endedAt && (
                  <ActionButton
                    secondary
                    title={'Resume session'}
                    onPress={() =>
                      router.push({ pathname: '/session', params: { id: start(project.id, s.id) } })
                    }
                  />
                )}
                <ActionButton
                  title={'Add motion analysis to session'}
                  secondary
                  onPress={() =>
                    router.push({
                      pathname: '/motion',
                      params: { project: project.id, session: s.id },
                    })
                  }
                />
                <ActionButton
                  title={'Delete session'}
                  secondary
                  onPress={() =>
                    confirmAction(
                      'Delete session',
                      'This session will also be removed from missions and statistics.',
                      () => removeSession(s.id),
                    )
                  }
                />
              </Card>
            ))
          ) : (
            <Text style={ui.body}>No session history</Text>
          )}
        </Disclosure>
      </Disclosure>
    </Page>
  );
}
