import { useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '../../components/ui/text';
import { Icon } from '../../components/ui/icon';
import type { Motif } from '../../state/extras';
import { clockLabel, stripTile } from '../../editor/timelineView';
import { SpriteTile } from './SpriteTile';
import { E } from './editorTheme';

const GAP = 3;

/**
 * Saved videos of the project as a grid (newest first): tap to select in order, then add them at the playhead.
 * Imported videos and webcam takes both appear here; "Import" brings in another one from the phone.
 */
export function VideoPicker({
  visible, videos, stripUris, used, onClose, onAdd, onImport,
}: {
  visible: boolean;
  videos: Motif[];
  stripUris: Record<string, string>;
  /** Videos already on the timeline (marked, still selectable). */
  used: Set<string>;
  onClose: () => void;
  onAdd: (ids: string[]) => void;
  onImport: () => Promise<string | null>;
}) {
  const { width } = useWindowDimensions();
  const size = (Math.min(width, 760) - GAP * 2) / 3;
  const [chosen, setChosen] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState('');
  const close = () => { setChosen([]); setNotice(''); onClose(); };
  const toggle = (id: string) => setChosen((list) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]));
  const list = [...videos].sort((a, b) => (b.recordedAt ?? b.createdAt) - (a.recordedAt ?? a.createdAt));
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close} presentationStyle="fullScreen">
      <SafeAreaView style={{ flex: 1, backgroundColor: E.bg }}>
        <View style={{ height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={close} style={{ width: 44, height: 44, justifyContent: 'center' }}>
            <Icon name="close" size={26} color={E.text} />
          </Pressable>
          <Text style={{ flex: 1, textAlign: 'center', color: E.text, fontSize: 16, fontFamily: 'SpaceGrotesk_600SemiBold' }}>Project videos</Text>
          <Pressable
            accessibilityRole="button"
            disabled={importing}
            hitSlop={8}
            onPress={() => {
              setImporting(true);
              setNotice('');
              void onImport()
                .then((id) => { if (id) setChosen((items) => [...items, id]); })
                .catch((error: unknown) => setNotice(error instanceof Error ? error.message : 'Could not import the video.'))
                .finally(() => setImporting(false));
            }}
            style={{ minWidth: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center' }}
          >
            {importing ? <ActivityIndicator color={E.accent} /> : <Text style={{ color: E.accent, fontSize: 14 }}>Import</Text>}
          </Pressable>
        </View>
        <View style={{ borderBottomWidth: 2, borderBottomColor: E.accent, alignSelf: 'flex-start', marginLeft: 16, paddingBottom: 8 }}>
          <Text style={{ color: E.accent, fontSize: 14, fontFamily: 'SpaceGrotesk_600SemiBold' }}>Videos · {list.length}</Text>
        </View>
        {!!notice && <Text style={{ color: E.rec, fontSize: 12, paddingHorizontal: 16, paddingTop: 8 }}>{notice}</Text>}
        <FlatList
          data={list}
          keyExtractor={(item) => item.id}
          numColumns={3}
          style={{ flex: 1, marginTop: 8 }}
          columnWrapperStyle={{ gap: GAP }}
          contentContainerStyle={{ gap: GAP, alignSelf: 'center', width: Math.min(width, 760) }}
          ListEmptyComponent={
            <Text style={{ color: E.dim, fontSize: 13, textAlign: 'center', marginTop: 60, paddingHorizontal: 32 }}>
              No videos yet. Record a take in a session, or import one from your phone.
            </Text>
          }
          renderItem={({ item }) => {
            const order = chosen.indexOf(item.id), uri = item.strip ? stripUris[item.strip.uri] : undefined;
            const length = Math.max(0, item.end - item.start);
            return (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: order >= 0 }}
                accessibilityLabel={`${item.name}, ${clockLabel(length)}${used.has(item.id) ? ', on the timeline' : ''}`}
                onPress={() => toggle(item.id)}
                style={{ width: size, height: size, backgroundColor: E.surface, overflow: 'hidden' }}
              >
                {item.strip && uri ? (
                  <SpriteTile uri={uri} strip={item.strip} index={stripTile(item.strip, (item.videoOffset ?? 0) + Math.min(1, length / 2) / (item.videoRate ?? 1))} width={size} height={size} />
                ) : (
                  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 8, gap: 6 }}>
                    <Icon name="film-outline" size={24} color={E.dim} />
                    <Text numberOfLines={2} style={{ color: E.dim, fontSize: 10, textAlign: 'center' }}>{item.name}</Text>
                  </View>
                )}
                {order >= 0 && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: 2, borderColor: E.accent, backgroundColor: 'rgba(242,139,239,.12)' }} />}
                <View style={{ position: 'absolute', top: 8, right: 8, width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: '#FFF', backgroundColor: order >= 0 ? E.accentStrong : 'rgba(0,0,0,.2)', alignItems: 'center', justifyContent: 'center' }}>
                  {order >= 0 && <Text style={{ color: '#FFF', fontSize: 12, fontFamily: 'SpaceGrotesk_600SemiBold' }}>{order + 1}</Text>}
                </View>
                <View style={{ position: 'absolute', left: 8, bottom: 6, flexDirection: 'row', gap: 4 }}>
                  {item.recordedAt !== undefined && <Icon name="videocam" size={12} color="#FFF" />}
                  {used.has(item.id) && <Icon name="checkmark-circle" size={12} color={E.accent} />}
                </View>
                <Text style={{ position: 'absolute', right: 8, bottom: 6, color: '#FFF', fontSize: 13, fontVariant: ['tabular-nums'], textShadowColor: 'rgba(0,0,0,.7)', textShadowRadius: 3 }}>
                  {clockLabel(length)}
                </Text>
              </Pressable>
            );
          }}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderTopWidth: 1, borderTopColor: E.line }}>
          <Text style={{ color: E.sub, fontSize: 13 }}>{chosen.length ? `${chosen.length} selected · added at the playhead` : 'Select videos to add'}</Text>
          <Pressable
            accessibilityRole="button"
            disabled={!chosen.length}
            onPress={() => { const ids = chosen; setChosen([]); onAdd(ids); }}
            style={{ minWidth: 96, height: 44, borderRadius: 12, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: chosen.length ? E.accentStrong : E.surfaceHi }}
          >
            <Text style={{ color: chosen.length ? '#FFF' : E.dim, fontSize: 15, fontFamily: 'SpaceGrotesk_600SemiBold' }}>Add{chosen.length ? ` (${chosen.length})` : ''}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
