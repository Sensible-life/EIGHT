import { Text } from '../../components/ui/text';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { deleteVideoMedia } from '../../editor/filmstrip';
import { pickAndImportVideo } from './importVideo';
import { useLibrary } from '../../state/LibraryProvider';
import { C, fmtTime } from '../../theme';
import { ActionButton } from '../../components/shared/ActionButton';
import { Card } from '../../components/ui/card';
import { Icon } from '../../components/ui/icon';
import { ui } from '../../ui/styles';
import { confirmAction } from '../../ui/confirm';
import { displayMessage } from '../../ui/displayMessage';
import VideoPreview from '../../components/shared/VideoPreview';

export default function ProjectVideos({ projectId }: { projectId: string }) {
  const { data, updateExtras } = useLibrary();
  const [selected, setSelected] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const videos = (data.extras?.motifs ?? []).filter((m) => m.projectId === projectId && !!m.video);
  const active = videos.find((v) => v.id === selected);
  const importVideo = async () => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const id = await pickAndImportVideo({
        projectId,
        videoCount: data.extras?.motifs.length ?? 0,
        server: data.projects.find((p) => p.id === projectId)?.server || data.server,
        updateExtras,
      });
      if (!id) return;
      setSelected(id);
      setMessage('Video saved to this project.');
    } catch (error) {
      setMessage(displayMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const remove = (id: string) => {
    const used =
      [...(data.extras?.timelines ?? []), ...(data.extras?.finished ?? [])].some((t) =>
        t.clips.some((c) => c.motifId === id),
      ) || (data.extras?.compositions ?? []).some((c) => c.motifIds.includes(id));
    if (used) {
      setMessage('This video is used in a timeline or saved composition. Remove it there first.');
      return;
    }
    const item = videos.find((v) => v.id === id);
    confirmAction('Delete video', 'This video will be removed from the project and device.', () => {
      updateExtras((e) => ({ ...e, motifs: e.motifs.filter((m) => m.id !== id) }));
      if (item) void deleteVideoMedia(item);
      if (selected === id) setSelected(null);
    });
  };
  return (
    <View style={{ gap: 12 }}>
      <View style={ui.between}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 7 }}>
          <Text style={ui.h2}>Video clips</Text>
          <Text style={ui.small}>{videos.length}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void importVideo()}
          style={{ minHeight: 44, paddingHorizontal: 8, justifyContent: 'center' }}
        >
          <Text style={ui.link}>{busy ? 'Importing…' : '＋ Import'}</Text>
        </Pressable>
      </View>
      {videos.length ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 10 }}
        >
          {videos.map((video) => (
            <Pressable
              key={video.id}
              accessibilityRole="button"
              accessibilityState={{ selected: selected === video.id }}
              onPress={() => setSelected(selected === video.id ? null : video.id)}
              style={{
                width: 136,
                minHeight: 94,
                padding: 12,
                borderRadius: 14,
                backgroundColor: selected === video.id ? C.cardHi : C.card,
                borderWidth: 1,
                borderColor: selected === video.id ? C.accent : C.line,
                justifyContent: 'space-between',
              }}
            >
              <Icon name="videocam-outline" size={21} color={C.accent} />
              <View>
                <Text numberOfLines={1} style={ui.h3}>
                  {video.name}
                </Text>
                <Text style={ui.small}>
                  {fmtTime(video.end - video.start)}
                  {video.sessionId ? ` · ${fmtTime(video.start)}` : ''}
                </Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      ) : (
        <View
          style={{
            minHeight: 58,
            justifyContent: 'center',
            paddingHorizontal: 16,
            borderRadius: 14,
            backgroundColor: C.card,
          }}
        >
          <Text style={ui.small}>Record during practice or import a video.</Text>
        </View>
      )}
      {active?.video && (
        <Card>
          <View style={ui.between}>
            <Text style={[ui.h3, { flex: 1 }]} numberOfLines={1}>
              {active.name}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close video"
              onPress={() => setSelected(null)}
              style={{ padding: 10 }}
            >
              <Icon name="close" size={18} />
            </Pressable>
          </View>
          <VideoPreview uri={active.video} />
          <ActionButton title="Delete video" secondary onPress={() => remove(active.id)} />
        </Card>
      )}
      {!!message && (
        <Text accessibilityLiveRegion="polite" style={ui.body}>
          {message}
        </Text>
      )}
    </View>
  );
}
