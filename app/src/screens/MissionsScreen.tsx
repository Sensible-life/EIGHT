import { useState, useCallback } from 'react';
import { router, useLocalSearchParams, useFocusEffect } from 'expo-router';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import { GradientSurface } from '../components/ui/gradient-surface';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Text } from '../components/ui/text';
import { Icon } from '../components/ui/icon';
import { useLibrary } from '../state/LibraryProvider';
import {
  useWorkspaceScale,
  workspaceColors as c,
  ws,
} from '../features/workspace/design';
import {
  monthlyMission,
  weeklyMissions,
  missionStatus,
} from '../features/missions/missionCatalog';
import { useExploreVideos } from '../features/missions/useExploreVideos';
import MockExplore from '../features/missions/MockExplore';

function ReferencePreview({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.muted = true;
  });
  return (
    <VideoView
      player={player}
      nativeControls={false}
      contentFit="cover"
      style={{ width: '100%', aspectRatio: 1.2 }}
    />
  );
}
export default function MissionsScreen() {
  const { data, joinMission } = useLibrary();
  const { view } = useLocalSearchParams<{ view?: string }>();
  const scale = useWorkspaceScale();
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const [selected, setSelected] = useState<
    (typeof weeklyMissions)[number] | typeof monthlyMission | null
  >(null);
  const base = data.server.trim().replace(/\/$/, '');
  const { items, loading, error, retry } = useExploreVideos(base);
  const motifs = data.extras?.motifs ?? [];
  const stats = weeklyMissions.map((m) =>
    missionStatus([m.id, ...m.aliases], data.sessions, motifs, 'week'),
  );
  const monthly = missionStatus(
    [monthlyMission.id],
    data.sessions,
    motifs,
    'month',
  );
  const openExplore = (id?: string) =>
    router.push({ pathname: '/explore', params: id ? { video: id } : {} });
  // Preserve existing home/deep links while the feed now also has its own detail route.
  if (view === 'explore')
    return (
      <MockExplore
        onMyMissions={() => router.setParams({ view: 'missions' })}
      />
    );
  const start = () => {
    if (!selected) return;
    joinMission();
    const state = missionStatus(
      [selected.id, ...('aliases' in selected ? selected.aliases : [])],
      data.sessions,
      motifs,
      selected.id === 'level' ? 'month' : 'week',
    );
    setSelected(null);
    if (state.active)
      router.push({
        pathname: '/session',
        params: { id: state.active.id },
      });
    else
      router.push({
        pathname: '/new-session',
        params: { missionId: selected.id, missionTitle: selected.title },
      });
  };
  return (
    <View style={{ flex: 1, backgroundColor: '#FFF' }}>
      <View
        style={{
          minHeight: 60 * scale,
          paddingHorizontal: 24 * scale,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <Text
          accessibilityRole="header"
          style={[ws.heading, { fontSize: 20 * scale }]}
        >
          Mission
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            router.push({
              pathname: '/workspace-archive',
              params: { tab: 'history' },
            })
          }
          style={{
            minHeight: 44,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8 * scale,
          }}
        >
          <Icon name="time-outline" color={c.purple} size={20 * scale} />
          <Text style={{ color: c.purple, fontSize: 12 * scale }}>History</Text>
        </Pressable>
      </View>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 32 * scale,
          paddingTop: 24 * scale,
          paddingBottom: 40 * scale,
          gap: 48 * scale,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View style={{ gap: 20 * scale }}>
          <Text style={[ws.heading, { fontSize: 20 * scale }]}>
            Monthly Mission
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setSelected(monthlyMission)}
          >
            <GradientSurface
              colors={['#CEDCFF', '#DCD3FC', '#ECCDF5']}
              style={{
                borderRadius: 16 * scale,
                padding: 20 * scale,
                gap: 8 * scale,
              }}
            >
              <Text style={[ws.title, { fontSize: 18 * scale }]}>
                {monthlyMission.title}
              </Text>
              <Text
                style={[ws.detail, { color: '#111', fontSize: 12 * scale }]}
              >
                Challenge yourself to move at different heights.
              </Text>
              <Text
                style={{
                  fontSize: 10 * scale,
                  color: '#111',
                  marginTop: 16 * scale,
                }}
              >
                {Math.min(3, monthly.saved)} of 3 Completed
              </Text>
              <View
                style={{
                  height: 10 * scale,
                  width: '70%',
                  borderRadius: 8,
                  backgroundColor: '#FFFFFFAA',
                  overflow: 'hidden',
                }}
              >
                <View
                  style={{
                    height: '100%',
                    width: `${Math.min(1, monthly.saved / 3) * 100}%`,
                    backgroundColor: '#9177FF',
                  }}
                />
              </View>
            </GradientSurface>
          </Pressable>
        </View>
        <View style={{ gap: 20 * scale }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Text style={[ws.heading, { fontSize: 20 * scale }]}>
              Weekly Missions
            </Text>
            <Text style={{ color: c.purple, fontSize: 12 * scale }}>
              {stats.filter((s) => s.saved > 0).length}/3 completed
            </Text>
          </View>
          {weeklyMissions.map((mission, i) => {
            const status = stats[i];
            return (
              <Pressable
                key={mission.id}
                accessibilityRole="button"
                onPress={() => setSelected(mission)}
                style={{
                  borderWidth: 1,
                  borderColor: c.border,
                  borderRadius: 16 * scale,
                  paddingHorizontal: 20 * scale,
                  paddingVertical: 10 * scale,
                  gap: 8 * scale,
                }}
              >
                <Text style={[ws.title, { fontSize: 18 * scale }]}>
                  {mission.title}
                </Text>
                <View
                  style={{
                    alignSelf: 'flex-start',
                    backgroundColor: status.saved
                      ? c.purple
                      : status.started
                        ? c.pale
                        : '#E8E8E8',
                    borderRadius: 20,
                    paddingHorizontal: 12 * scale,
                    paddingVertical: 5 * scale,
                    flexDirection: 'row',
                    gap: 4,
                  }}
                >
                  {status.saved > 0 && (
                    <Icon
                      name="checkmark-circle-outline"
                      color="#FFF"
                      size={12 * scale}
                    />
                  )}
                  <Text
                    style={{
                      fontSize: 10 * scale,
                      color: status.saved
                        ? '#FFF'
                        : status.started
                          ? c.purple
                          : '#949494',
                    }}
                  >
                    {status.saved
                      ? 'Completed'
                      : status.started
                        ? 'In progress'
                        : 'Not started'}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
        <View style={{ gap: 20 * scale }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Text style={[ws.heading, { fontSize: 20 * scale }]}>Explore</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => openExplore()}
              style={{ minHeight: 44, justifyContent: 'center' }}
            >
              <Text style={{ color: c.purple, fontSize: 14 * scale }}>
                View all ›
              </Text>
            </Pressable>
          </View>
          {loading ? (
            <ActivityIndicator color={c.purple} />
          ) : error ? (
            <Pressable onPress={retry} accessibilityRole="button">
              <Text style={ws.detail}>{error} Tap to retry.</Text>
            </Pressable>
          ) : items.length === 0 ? (
            <Text style={ws.detail}>No reference videos yet.</Text>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 12 * scale }}
            >
              {items.slice(0, 2).map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Watch ${item.title}`}
                  onPress={() => openExplore(item.id)}
                  style={{
                    width: 338 * scale,
                    borderRadius: 12 * scale,
                    overflow: 'hidden',
                    backgroundColor: c.wash,
                  }}
                >
                  {focused && <ReferencePreview uri={`${base}/mock/explore/${item.id}`} />}
                  <Text
                    numberOfLines={2}
                    style={{
                      padding: 12 * scale,
                      fontFamily: 'Manrope-SemiBold',
                      color: c.text,
                    }}
                  >
                    {item.title}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>
      </ScrollView>
      <Modal
        transparent
        visible={selected !== null}
        animationType="fade"
        onRequestClose={() => setSelected(null)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: 'flex-end',
            backgroundColor: '#00000055',
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close mission"
            onPress={() => setSelected(null)}
            style={{ flex: 1 }}
          />
          <View
            style={{
              backgroundColor: '#FFF',
              padding: 32 * scale,
              paddingBottom: 40 * scale,
              borderTopLeftRadius: 24 * scale,
              borderTopRightRadius: 24 * scale,
              gap: 20 * scale,
            }}
          >
            <Text style={ws.heading}>{selected?.title}</Text>
            <Text style={ws.body}>{selected?.detail}</Text>
            <Text style={ws.detail}>
              Progress counts saved takes from this mission. It does not grade
              your movement.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={start}
              style={{
                minHeight: 52,
                borderRadius: 16 * scale,
                backgroundColor: c.purple,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: '#FFF', fontFamily: 'Manrope-SemiBold' }}>
                Start practice
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}
