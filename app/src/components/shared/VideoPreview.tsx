import { useFocusEffect } from 'expo-router';
import { AppState } from 'react-native';
import { Text } from '../ui/text';
import { displayMessage } from '../../ui/displayMessage';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useState } from 'react';

import { resolveMedia } from '../../storage/media';
import { ui } from '../../ui/styles';
function Video({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  useFocusEffect(useCallback(() => () => player.pause(), [player]));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') player.pause();
    });
    return () => subscription.remove();
  }, [player]);
  return (
    <VideoView
      player={player}
      nativeControls
      contentFit="contain"
      surfaceType="textureView"
      style={{
        width: '100%',
        aspectRatio: 16 / 9,
        borderRadius: 16,
        backgroundColor: '#000',
      }}
    />
  );
}
export default function VideoPreview({ uri }: { uri: string }) {
  const [resolved, setResolved] = useState<{
      input: string;
      source: string;
    } | null>(null),
    [failure, setFailure] = useState<{ input: string; message: string } | null>(
      null,
    );
  useEffect(() => {
    let alive = true,
      release = () => {};
    void resolveMedia(uri)
      .then((media) => {
        if (!alive) {
          media.release();
          return;
        }
        release = media.release;
        setResolved({ input: uri, source: media.uri });
      })
      .catch((e) => {
        if (alive) setFailure({ input: uri, message: displayMessage(e) });
      });
    return () => {
      alive = false;
      release();
    };
  }, [uri]);
  const source = resolved?.input === uri ? resolved.source : null;
  const error = failure?.input === uri ? failure.message : null;
  return source ? (
    <Video key={source} uri={source} />
  ) : (
    <Text style={ui.small}>{error || 'Preparing video…'}</Text>
  );
}
