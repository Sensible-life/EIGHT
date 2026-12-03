import { Image, View } from 'react-native';
import type { Filmstrip } from '../../editor/timelineView';

/** One frame of a server-made thumbnail sheet, centre-cropped to fill `width` × `height`. */
export function SpriteTile({ uri, strip, index, width, height }: { uri: string; strip: Omit<Filmstrip, 'uri'>; index: number; width: number; height: number }) {
  const rows = Math.ceil(strip.count / strip.columns);
  const scale = Math.max(width / strip.tileWidth, height / strip.tileHeight);
  const w = strip.tileWidth * scale, h = strip.tileHeight * scale;
  const column = index % strip.columns, row = Math.floor(index / strip.columns);
  return (
    <View style={{ width, height, overflow: 'hidden' }}>
      <Image
        source={{ uri }}
        resizeMode="stretch"
        style={{ position: 'absolute', width: w * strip.columns, height: h * rows, left: -column * w - (w - width) / 2, top: -row * h - (h - height) / 2 }}
      />
    </View>
  );
}
