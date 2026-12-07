import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  AppState,
  Modal,
  Pressable,
  View,
} from 'react-native';
import Slider from '@react-native-community/slider';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useWorkspaceScale } from '../workspace/design';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Text } from '../../components/ui/text';
import { Icon } from '../../components/ui/icon';
import type { Motif } from '../../state/extras';
import { resolveMedia } from '../../storage/media';
import { displayMessage } from '../../ui/displayMessage';
import { fmtTime } from '../../theme';
import {
  TakeReviewPlayback,
  type ReviewAudio,
  type PracticeRestore,
} from '../session/takeReview';
export type TakePreviewHandle = { close(): Promise<void> };
type Props = {
  motif: Motif;
  audio: ReviewAudio;
  restore: PracticeRestore;
  playing: boolean;
  onProgress: (position: number, playing: boolean) => void;
  onClose: () => void;
  onToggle: () => void;
};

/** Music owns the clock. Video follows the recorded offset/rate; practice state is restored on exit. */
export const WatchTakePreview = forwardRef<TakePreviewHandle, Props>(
  function WatchTakePreview(
    { motif, audio, restore, playing, onProgress, onClose, onToggle },
    ref,
  ) {
    const insets = useSafeAreaInsets();
    const scale = useWorkspaceScale();
    const closing = useRef(false);
    const [review] = useState(
      () => new TakeReviewPlayback(audio, motif, restore),
    );
    const video = useVideoPlayer(null, (p) => {
      p.muted = true;
      p.loop = false;
    });
    const [ready, setReady] = useState(false),
      [error, setError] = useState(''),
      [position, setPosition] = useState(0),
      [busy, setBusy] = useState(false),
      [buffering, setBuffering] = useState(false);
    const callbacks = useRef({ onProgress, playing });
    useEffect(() => {
      callbacks.current = { onProgress, playing };
    }, [onProgress, playing]);
    useImperativeHandle(
      ref,
      () => ({
        close: async () => {
          closing.current = true;
          video.pause();
          await review.close();
        },
      }),
      [review, video],
    );
    useEffect(() => {
      let alive = true,
        release = () => {};
      void (async () => {
        const media = await resolveMedia(review.motif.video!);
        if (!alive) {
          media.release();
          return;
        }
        release = media.release;
        await review.prepare();
        if (!alive) return;
        await video.replaceAsync(media.uri);
        if (!alive) return;
        video.currentTime = review.videoTime;
        video.playbackRate = review.rate / (review.motif.videoRate ?? 1);
        setReady(true);
      })().catch((e) => {
        if (alive) {
          setError(displayMessage(e));
          callbacks.current.onProgress(0, false);
          void review.close().catch(() => {});
        }
      });
      return () => {
        alive = false;
        closing.current = true;
        void review.close().catch(() => {});
        release();
      };
    }, [review, video]);
    useEffect(() => {
      if (!ready) return;
      let alive = true;
      void (async () => {
        if (playing) {
          await review.play();
          if (alive && !closing.current) {
            video.currentTime = review.videoTime;
            video.play();
          }
        } else {
          video.pause();
          await review.pause();
        }
      })().catch((e) => {
        if (alive) {
          setError(displayMessage(e));
          callbacks.current.onProgress(review.position, false);
        }
      });
      return () => {
        alive = false;
      };
    }, [playing, ready, review, video]);
    useEffect(() => {
      if (!ready) return;
      let alive = true,
        correctingAt = 0,
        publishedAt = 0,
        lastMusicPosition = review.start;
      const tick = setInterval(() => {
        if (busy || closing.current) return;
        const at = review.position;
        setPosition(at);
        review.applyMix();
        if (
          audio.position >= review.end - 0.015 ||
          (!audio.playing &&
            lastMusicPosition >= review.end - 0.35 &&
            callbacks.current.playing)
        ) {
          video.pause();
          void review.pause();
          callbacks.current.onProgress(review.duration, false);
          return;
        }
        if (audio.playing && video.status === 'readyToPlay') {
          // Correct the visual clock only; never interrupt the music to chase decoder drift.
          if (
            Math.abs(video.currentTime - review.videoTime) > 0.2 &&
            Date.now() - correctingAt > 1000
          ) {
            video.currentTime = review.videoTime;
            correctingAt = Date.now();
          }
          if (!video.playing) video.play();
        }
        lastMusicPosition = audio.position;
        if (Date.now() - publishedAt >= 500) {
          callbacks.current.onProgress(at, callbacks.current.playing);
          publishedAt = Date.now();
        }
      }, 100);
      const app = AppState.addEventListener('change', (state) => {
        if (state !== 'active') {
          video.pause();
          void review.pause();
          callbacks.current.onProgress(review.position, false);
        }
      });
      const status = video.addListener('statusChange', ({ status, error }) => {
        setBuffering(status === 'loading');
        if (status === 'loading' && callbacks.current.playing) {
          video.pause();
          void review.pause();
        }
        if (
          status === 'readyToPlay' &&
          callbacks.current.playing &&
          !busy &&
          !closing.current
        )
          void review
            .play()
            .then(() => {
              if (alive && !closing.current && callbacks.current.playing) {
                video.currentTime = review.videoTime;
                video.play();
              }
            })
            .catch((e) => {
              if (alive) {
                setError(displayMessage(e));
                callbacks.current.onProgress(review.position, false);
              }
            });
        if (status === 'error') {
          void review.pause();
          setError(error?.message ?? 'Could not play this video.');
          callbacks.current.onProgress(review.position, false);
        }
      });
      const ended = video.addListener('playToEnd', () => {
        void review.pause();
        callbacks.current.onProgress(review.position, false);
      });
      return () => {
        alive = false;
        clearInterval(tick);
        app.remove();
        ended.remove();
        status.remove();
      };
    }, [audio, busy, ready, review, video]);
    const seek = async (value: number) => {
      setBusy(true);
      video.pause();
      try {
        await review.seek(value);
        if (closing.current) return;
        if (callbacks.current.playing) await review.play();
        if (closing.current) return;
        video.currentTime = review.videoTime;
        if (callbacks.current.playing) video.play();
        setPosition(review.position);
        onProgress(review.position, callbacks.current.playing);
      } catch (e) {
        setError(displayMessage(e));
        onProgress(review.position, false);
      } finally {
        setBusy(false);
      }
    };
    return (
      <Modal visible animationType="fade" onRequestClose={onClose}>
        <View
          style={{
            flex: 1,
            backgroundColor: '#161321',
            paddingHorizontal: 24 * scale,
            paddingTop: Math.max(insets.top, 16),
            paddingBottom: Math.max(insets.bottom, 16),
            gap: 16 * scale,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Text
              style={{
                color: '#FFF',
                fontFamily: 'Manrope-SemiBold',
                fontSize: 20,
              }}
            >
              Review recording
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close review"
              onPress={onClose}
              style={{
                minHeight: 44,
                minWidth: 44,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name="close" color="#FFF" size={26} />
            </Pressable>
          </View>
          <Text style={{ color: '#CFC6EA' }}>
            Music {fmtTime(review.start)}–{fmtTime(review.end)} · {review.rate}×
          </Text>
          <View
            style={{
              flex: 1,
              backgroundColor: '#000',
              borderRadius: 16,
              overflow: 'hidden',
            }}
          >
            <VideoView
              player={video}
              nativeControls={false}
              contentFit="contain"
              surfaceType="textureView"
              style={{ width: '100%', height: '100%' }}
            />
          </View>
          {!!error && (
            <Text accessibilityLiveRegion="polite" style={{ color: '#FFB8C6' }}>
              {error}
            </Text>
          )}
          {(!ready || buffering) && !error && (
            <ActivityIndicator color="#AA97FF" />
          )}
          <Slider
            accessibilityLabel="Review position"
            minimumValue={0}
            maximumValue={review.duration}
            value={position}
            disabled={!ready || busy || !!error}
            minimumTrackTintColor="#9177FF"
            maximumTrackTintColor="#4A435D"
            thumbTintColor="#9177FF"
            onSlidingStart={() => {
              setBusy(true);
              video.pause();
              void review.pause();
            }}
            onSlidingComplete={(v) => {
              void seek(v);
            }}
          />
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Text style={{ color: '#FFF' }}>
              {fmtTime(position)} / {fmtTime(review.duration)}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={playing ? 'Pause review' : 'Play review'}
              disabled={!ready || busy || !!error}
              onPress={onToggle}
              style={{
                minHeight: 52,
                minWidth: 72,
                backgroundColor: '#705DF9',
                borderRadius: 26,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: ready && !error ? 1 : 0.4,
              }}
            >
              <Icon name={playing ? 'pause' : 'play'} color="#FFF" size={26} />
            </Pressable>
          </View>
        </View>
      </Modal>
    );
  },
);
