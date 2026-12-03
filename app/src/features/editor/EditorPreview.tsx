import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../../components/ui/text';
import { E } from './editorTheme';

/** A video the preview keeps loaded: the one under the playhead (`active`) and its neighbours, ready to cut to. */
export type PreviewLayer = { key: string; uri: string; videoTime: number; rate: number; active: boolean };

function LayerPlayer({ uri, videoTime, rate, active, playing, scrubbing }: Omit<PreviewLayer, 'key'> & { playing: boolean; scrubbing: boolean }) {
  const player = useVideoPlayer(uri, (p) => {
    p.muted = true; // the music is its own audio layer
    p.loop = false;
  });
  useEffect(() => {
    try {
      // Many seeks in a row while the timeline is dragged; expo-video exposes this as a player property.
      // eslint-disable-next-line react-hooks/immutability
      player.scrubbingModeOptions = { scrubbingModeEnabled: active && scrubbing };
    } catch { /* not supported on this platform */ }
  }, [player, active, scrubbing]);
  useEffect(() => {
    try {
      if (active && playing) {
        // eslint-disable-next-line react-hooks/immutability
        player.playbackRate = rate;
        if (Math.abs(player.currentTime - videoTime) > 0.25) player.currentTime = videoTime;
        if (!player.playing) player.play();
      } else {
        if (player.playing) player.pause();
        // Exact seek: scrubbing shows the frame under the playhead.
        if (Math.abs(player.currentTime - videoTime) > 0.008) player.currentTime = Math.max(0, videoTime);
      }
    } catch { /* still loading */ }
  }, [player, active, playing, videoTime, rate]);
  return (
    <VideoView
      player={player}
      nativeControls={false}
      contentFit="contain"
      surfaceType="textureView"
      style={[StyleSheet.absoluteFill, { opacity: active ? 1 : 0 }]}
    />
  );
}

export function EditorPreview({ layers, playing, scrubbing, notice }: { layers: PreviewLayer[]; playing: boolean; scrubbing: boolean; notice?: string }) {
  const showing = layers.some((layer) => layer.active);
  return (
    <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {layers.map(({ key, ...layer }) => (
        <LayerPlayer key={key} {...layer} playing={playing} scrubbing={scrubbing} />
      ))}
      {!showing && <Text style={{ color: E.dim, fontSize: 13 }}>{notice ?? 'No video at this point'}</Text>}
    </View>
  );
}
