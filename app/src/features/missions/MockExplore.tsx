import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Share,
  TextInput,
  ScrollView,
  FlatList,
  PanResponder,
  Pressable,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { GradientSurface } from '../../components/ui/gradient-surface';
import { useWorkspaceScale } from '../workspace/design';
import { useExploreVideos, type ExploreVideo } from './useExploreVideos';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useLibrary } from '../../state/LibraryProvider';
import { C } from '../../theme';
import { Icon } from '../../components/ui/icon';
import { Text } from '../../components/ui/text';

type FeedItem = ExploreVideo & { key: string };
const CYCLES = 101,
  CENTER = 50;
const EMPTY: string[] = [];

const videoTime = (seconds: number) => {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
};

function VideoProgress({
  position,
  duration,
  active,
  onBegin,
  onPreview,
  onSeek,
  onCancel,
}: {
  position: number;
  duration: number;
  active: boolean;
  onBegin: () => void;
  onPreview: (value: number) => void;
  onSeek: (value: number) => void;
  onCancel: () => void;
}) {
  const callbacks = useRef({
    duration,
    active,
    onBegin,
    onPreview,
    onSeek,
    onCancel,
  });
  const width = useRef(0),
    start = useRef(0),
    last = useRef(0);
  useEffect(() => {
    callbacks.current = {
      duration,
      active,
      onBegin,
      onPreview,
      onSeek,
      onCancel,
    };
  }, [duration, active, onBegin, onPreview, onSeek, onCancel]);
  // Gesture callbacks read the latest values only after a touch event.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const pan = useMemo(() => {
    const valueAt = (x: number) =>
      Math.max(0, Math.min(1, x / Math.max(1, width.current))) *
      callbacks.current.duration;
    // The responder only reads refs inside gesture callbacks.
    // eslint-disable-next-line react-hooks/refs
    return PanResponder.create({
      onStartShouldSetPanResponder: () =>
        callbacks.current.active && callbacks.current.duration > 0,
      onMoveShouldSetPanResponder: (_, gesture) =>
        callbacks.current.active &&
        callbacks.current.duration > 0 &&
        Math.abs(gesture.dx) > Math.abs(gesture.dy),
      onPanResponderGrant: (event) => {
        start.current = event.nativeEvent.locationX;
        last.current = valueAt(start.current);
        callbacks.current.onBegin();
        callbacks.current.onPreview(last.current);
      },
      onPanResponderMove: (_, gesture) => {
        last.current = valueAt(start.current + gesture.dx);
        callbacks.current.onPreview(last.current);
      },
      onPanResponderRelease: () => callbacks.current.onSeek(last.current),
      onPanResponderTerminate: () => callbacks.current.onCancel(),
    });
  }, []);
  const progress =
    duration > 0 ? Math.max(0, Math.min(1, position / duration)) : 0;
  return (
    <View
      {...pan.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Video position"
      accessibilityValue={{
        min: 0,
        max: Math.round(duration),
        now: Math.round(position),
        text: `${videoTime(position)} of ${videoTime(duration)}`,
      }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => {
        const delta = event.nativeEvent.actionName === 'increment' ? 5 : -5;
        if (active && duration > 0)
          onSeek(Math.max(0, Math.min(duration, position + delta)));
      }}
      onLayout={(event) => {
        width.current = event.nativeEvent.layout.width;
      }}
      style={{
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        height: 32,
        justifyContent: 'flex-end',
      }}
    >
      <View
        pointerEvents="none"
        style={{ height: 2, width: '100%', backgroundColor: '#FFFFFF55' }}
      >
        <View
          style={{
            height: 2,
            width: `${progress * 100}%`,
            backgroundColor: '#ED32C6',
          }}
        />
      </View>
    </View>
  );
}

const Clip = memo(function Clip({
  uri,
  active,
}: {
  uri: string;
  active: boolean;
}) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.25;
  });
  const [paused, setPaused] = useState(false),
    [duration, setDuration] = useState(0),
    [position, setPosition] = useState(0);
  const dragging = useRef(false);
  useEffect(() => {
    if (active && !paused) player.play();
    else player.pause();
  }, [active, paused, player]);
  useEffect(() => {
    const refreshDuration = () => {
      const value = player.duration;
      if (Number.isFinite(value) && value > 0) setDuration(value);
    };
    const status = player.addListener('statusChange', refreshDuration);
    const loaded = player.addListener('sourceLoad', ({ duration: value }) => {
      if (Number.isFinite(value) && value > 0) setDuration(value);
    });
    const time = player.addListener('timeUpdate', ({ currentTime }) => {
      if (!dragging.current && Number.isFinite(currentTime))
        setPosition(Math.max(0, currentTime));
    });
    refreshDuration();
    return () => {
      status.remove();
      loaded.remove();
      time.remove();
    };
  }, [player]);
  const seek = (value: number) => {
    const target = Math.max(0, Math.min(duration, value));
    player.seekBy(target - player.currentTime);
    setPosition(target);
    dragging.current = false;
  };
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <VideoView
        player={player}
        nativeControls={false}
        contentFit="contain"
        surfaceType="textureView"
        style={{ flex: 1 }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={paused ? 'Play video' : 'Pause video'}
        onPress={() => setPaused((value) => !value)}
        style={{
          position: 'absolute',
          top: 0,
          bottom: 48,
          left: 0,
          right: 60,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {paused && <Icon name="play-circle" color="#FFFFFF" size={54} />}
      </Pressable>
      <VideoProgress
        position={position}
        duration={duration}
        active={active}
        onBegin={() => {
          dragging.current = true;
        }}
        onPreview={setPosition}
        onSeek={seek}
        onCancel={() => {
          dragging.current = false;
        }}
      />
    </View>
  );
});

export default function MockExplore({
  onMyMissions,
}: {
  onMyMissions: () => void;
}) {
  const { data, updateExtras } = useLibrary();
  const { video } = useLocalSearchParams<{ video?: string }>();
  const scale = useWorkspaceScale();
  const base = data.server.trim().replace(/\/$/, '');
  const { items, error, loading, retry } = useExploreVideos(base);
  const [height, setHeight] = useState(0);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [draftQuery, setDraftQuery] = useState('');
  const [shareError, setShareError] = useState('');
  const ref = useRef<FlatList<FeedItem>>(null);
  const liked = data.extras?.exploreLiked ?? EMPTY,
    saved = data.extras?.exploreSaved ?? EMPTY;
  const keyFor = useCallback((id: string) => `${base}::${id}`, [base]);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const visible = useMemo(
    () =>
      items.filter(
        (item) =>
          (!savedOnly || saved.includes(keyFor(item.id))) &&
          [item.title, item.creator ?? '', ...(item.tags ?? [])]
            .join(' ')
            .toLowerCase()
            .includes(query.toLowerCase().trim()),
      ),
    [items, savedOnly, saved, keyFor, query],
  );
  const feed = useMemo(
    () =>
      Array.from({ length: CYCLES }, (_, cycle) =>
        visible.map((item) => ({ ...item, key: `${cycle}:${item.id}` })),
      ).flat(),
    [visible],
  );
  const startIndex =
    visible.length * CENTER +
    Math.max(
      0,
      visible.findIndex((item) => item.id === video),
    );
  const currentIndex = activeIndex ?? startIndex;
  const toggle = (field: 'exploreLiked' | 'exploreSaved', id: string) =>
    updateExtras((extras) => {
      const values = extras[field],
        key = keyFor(id);
      return {
        ...extras,
        [field]: values.includes(key)
          ? values.filter((v) => v !== key)
          : [...values, key].slice(-1000),
      };
    });
  const settle = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!height || !visible.length) return;
    const index = Math.max(
      0,
      Math.min(
        feed.length - 1,
        Math.round(event.nativeEvent.contentOffset.y / height),
      ),
    );
    if (index < visible.length * 2 || index >= visible.length * (CYCLES - 2)) {
      const next = visible.length * CENTER + (index % visible.length);
      ref.current?.scrollToOffset({ offset: next * height, animated: false });
      setActiveIndex(next);
    } else setActiveIndex(index);
  };
  const search = (value: string) => {
    setQuery(value);
    setDraftQuery(value);
    setActiveIndex(null);
    setSearching(false);
  };
  const headerButton = {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  // Search overlays the mounted feed so returning does not recreate every video player.
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <View
        style={{ flex: 1, overflow: 'hidden' }}
        onLayout={(e) => {
          const next = e.nativeEvent.layout.height;
          if (next > 0 && next !== height) {
            setHeight(next);
            setActiveIndex(null);
          }
        }}
      >
        {loading ? (
          <ActivityIndicator style={{ flex: 1 }} color={C.accent} />
        ) : error || !visible.length ? (
          <View
            style={{
              flex: 1,
              justifyContent: 'center',
              alignItems: 'center',
              padding: 32 * scale,
              gap: 16,
            }}
          >
            <Text style={{ color: '#FFF', textAlign: 'center' }}>
              {error ||
                (query
                  ? `No videos for “${query}”.`
                  : savedOnly
                    ? 'No saved videos yet.'
                    : 'No reference videos yet.')}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (error) retry();
                else {
                  setSavedOnly(false);
                  search('');
                }
              }}
              style={headerButton}
            >
              <Text style={{ color: '#BBAAFF' }}>
                {error ? 'Retry' : 'Show all videos'}
              </Text>
            </Pressable>
          </View>
        ) : (
          height > 0 && (
            <FlatList
              key={`${savedOnly}:${query}:${height}:${visible.map((x) => x.id).join(',')}`}
              ref={ref}
              data={feed}
              keyExtractor={(item) => item.key}
              initialScrollIndex={startIndex}
              getItemLayout={(_, index) => ({
                length: height,
                offset: height * index,
                index,
              })}
              pagingEnabled
              decelerationRate="fast"
              showsVerticalScrollIndicator={false}
              windowSize={3}
              initialNumToRender={3}
              maxToRenderPerBatch={3}
              removeClippedSubviews
              onScroll={(event) => {
                if (height)
                  setActiveIndex(
                    Math.max(
                      0,
                      Math.min(
                        feed.length - 1,
                        Math.round(event.nativeEvent.contentOffset.y / height),
                      ),
                    ),
                  );
              }}
              scrollEventThrottle={64}
              onMomentumScrollEnd={settle}
              renderItem={({ item, index }) => {
                const isLiked = liked.includes(keyFor(item.id)),
                  isSaved = saved.includes(keyFor(item.id));
                return (
                  <View
                    style={{
                      height,
                      backgroundColor: '#000',
                      overflow: 'hidden',
                    }}
                  >
                    {focused && Math.abs(currentIndex - index) <= 1 && (
                      <Clip
                        uri={`${base}/mock/explore/${item.id}`}
                        active={!searching && currentIndex === index}
                      />
                    )}
                    <GradientSurface
                      vertical
                      pointerEvents="none"
                      colors={['transparent', '#000000AA']}
                      style={{
                        position: 'absolute',
                        bottom: 32,
                        left: 0,
                        right: 0,
                        height: height * 0.35,
                      }}
                    />
                    <View
                      style={{
                        position: 'absolute',
                        bottom: 48 * scale,
                        left: 32 * scale,
                        right: 76 * scale,
                        gap: 8 * scale,
                      }}
                      pointerEvents="none"
                    >
                      {!!item.creator && (
                        <Text style={{ color: '#FFF', fontSize: 12 * scale }}>
                          {item.creator.startsWith('@')
                            ? item.creator
                            : `@${item.creator}`}
                        </Text>
                      )}
                      <Text
                        style={{
                          color: '#FFF',
                          fontSize: 18 * scale,
                          fontFamily: 'Manrope-SemiBold',
                        }}
                        numberOfLines={3}
                      >
                        {item.title}
                      </Text>
                      {!!item.tags?.length && (
                        <Text style={{ color: '#FFF', fontSize: 12 * scale }}>
                          {item.tags
                            .map((t) => `#${t.replace(/^#/, '')}`)
                            .join(' ')}
                        </Text>
                      )}
                    </View>
                    <View
                      style={{
                        position: 'absolute',
                        right: 24 * scale,
                        bottom: height * 0.19,
                        gap: 12 * scale,
                      }}
                    >
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={
                          isLiked ? 'Unlike video' : 'Like video'
                        }
                        accessibilityState={{ selected: isLiked }}
                        onPress={() => toggle('exploreLiked', item.id)}
                        style={headerButton}
                      >
                        <Icon
                          name={isLiked ? 'heart' : 'heart-outline'}
                          size={24 * scale}
                          color={isLiked ? '#AB8AFF' : '#FFF'}
                        />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={
                          isSaved ? 'Unsave video' : 'Save video'
                        }
                        accessibilityState={{ selected: isSaved }}
                        onPress={() => {
                          if (savedOnly) setActiveIndex(null);
                          toggle('exploreSaved', item.id);
                        }}
                        style={headerButton}
                      >
                        <Icon
                          name={isSaved ? 'bookmark' : 'bookmark-outline'}
                          size={24 * scale}
                          color="#FFF"
                        />
                        <Text
                          style={{
                            color: '#FFF',
                            fontSize: 10 * scale,
                            marginTop: 4,
                          }}
                        >
                          {isSaved ? 'Saved' : 'Save'}
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Share video"
                        onPress={() => {
                          setShareError('');
                          void Share.share({
                            message: `${item.title}\n${base}/mock/explore/${item.id}`,
                          }).catch(() =>
                            setShareError('Could not open sharing.'),
                          );
                        }}
                        style={headerButton}
                      >
                        <Icon
                          name="share-social-outline"
                          size={24 * scale}
                          color="#FFF"
                        />
                        <Text
                          style={{
                            color: '#FFF',
                            fontSize: 10 * scale,
                            marginTop: 4,
                          }}
                        >
                          Share
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              }}
            />
          )
        )}
      </View>
      <View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          paddingHorizontal: 16 * scale,
          minHeight: 60 * scale,
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: '#00000022',
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to missions"
          onPress={onMyMissions}
          style={headerButton}
        >
          <Icon name="arrow-back" color="#FFF" size={22 * scale} />
        </Pressable>
        <Text
          style={{
            flex: 1,
            color: '#FFF',
            fontFamily: 'SpaceGrotesk_600SemiBold',
            fontSize: 20 * scale,
          }}
        >
          Explore
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            savedOnly ? 'Show all videos' : 'Show saved videos'
          }
          accessibilityState={{ selected: savedOnly }}
          onPress={() => {
            setActiveIndex(null);
            setSavedOnly((v) => !v);
          }}
          style={headerButton}
        >
          <Icon
            name={savedOnly ? 'bookmark' : 'bookmark-outline'}
            color="#FFF"
            size={20 * scale}
          />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search Explore"
          onPress={() => {
            setDraftQuery(query);
            setSearching(true);
          }}
          style={headerButton}
        >
          <Icon name="search-outline" color="#FFF" size={24 * scale} />
        </Pressable>
      </View>
      {!!shareError && (
        <Text
          style={{
            position: 'absolute',
            top: 68,
            alignSelf: 'center',
            color: '#FFF',
          }}
        >
          {shareError}
        </Text>
      )}
      {searching && (
        <View
          style={{ position: 'absolute', inset: 0, backgroundColor: '#FFF' }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: 16 * scale,
              minHeight: 60 * scale,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close search"
              onPress={() => setSearching(false)}
              style={headerButton}
            >
              <Icon name="arrow-back" size={22 * scale} color="#111" />
            </Pressable>
            <View
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: '#F0F0F0',
                borderRadius: 10 * scale,
                paddingHorizontal: 10 * scale,
              }}
            >
              <Icon name="search-outline" color="#999" size={20 * scale} />
              <TextInput
                autoFocus
                accessibilityLabel="Search reference videos"
                placeholder="Search..."
                placeholderTextColor="#999"
                value={draftQuery}
                onChangeText={setDraftQuery}
                onSubmitEditing={() => search(draftQuery)}
                returnKeyType="search"
                style={{
                  flex: 1,
                  minHeight: 40,
                  fontFamily: 'Manrope-Regular',
                  color: '#111',
                  paddingHorizontal: 8,
                }}
              />
            </View>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 32 * scale, gap: 20 * scale }}
          >
            <Text
              style={{
                color: '#111',
                fontFamily: 'Manrope-Regular',
                fontSize: 16 * scale,
              }}
            >
              Explore by keyword
            </Text>
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: 10 * scale,
              }}
            >
              {['Waacking', 'Locking', 'Isolation', 'Bass', 'Level change'].map(
                (tag) => (
                  <Pressable
                    key={tag}
                    accessibilityRole="button"
                    onPress={() => search(tag)}
                    style={{
                      paddingHorizontal: 16 * scale,
                      paddingVertical: 12 * scale,
                      borderRadius: 24,
                      backgroundColor: '#F5F2FF',
                    }}
                  >
                    <Text style={{ color: '#705DF9', fontSize: 12 * scale }}>
                      {tag}
                    </Text>
                  </Pressable>
                ),
              )}
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => search(draftQuery)}
              style={{ minHeight: 44, justifyContent: 'center' }}
            >
              <Text style={{ color: '#705DF9' }}>
                {draftQuery ? `Search for “${draftQuery}”` : 'Show all videos'}
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      )}
    </View>
  );
}
