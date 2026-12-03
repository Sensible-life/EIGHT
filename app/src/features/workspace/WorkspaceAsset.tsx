import { Asset } from 'expo-asset';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { SvgUri } from 'react-native-svg';
import { workspaceAssets } from './assets';
export type WorkspaceAssetName = keyof typeof workspaceAssets;
/** Scale the design slot, preserving the exported SVG root and its proportions. */
export function WorkspaceAsset({ name, scale = 1 }: { name: WorkspaceAssetName; scale?: number }) {
  const item = workspaceAssets[name];
  const asset = useMemo(() => Asset.fromModule(item.source), [item.source]);
  const [uri, setUri] = useState<string>();
  useEffect(() => {
    let active = true;
    void asset.downloadAsync().then(a => { if (active) setUri(a.localUri ?? a.uri); }).catch(console.warn);
    return () => { active = false; };
  }, [asset]);
  return <View pointerEvents="none" style={{ width: item.width * scale, height: item.height * scale }}>
    <View style={{ position: 'absolute', width: item.width, height: item.height,
      left: item.width * (scale - 1) / 2, top: item.height * (scale - 1) / 2, transform: [{ scale }] }}>
      {uri && <SvgUri uri={uri} />}
    </View>
  </View>;
}
