import { Asset } from 'expo-asset';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { SvgUri } from 'react-native-svg';
import { analysisAssets, type AnalysisAssetName } from './assets';

/** Original Figma SVG on both native and web; its exported root dimensions stay intact. */
export function StaticAsset({ name }: { name: AnalysisAssetName }) {
  const item = analysisAssets[name];
  const asset = useMemo(() => Asset.fromModule(item.source), [item.source]);
  const [loaded, setLoaded] = useState<{ asset: Asset; uri: string } | null>(null);
  useEffect(() => {
    let alive = true;
    void asset
      .downloadAsync()
      .then((file) => {
        if (alive) setLoaded({ asset, uri: file.localUri ?? file.uri });
      })
      .catch((error) => console.warn(`Could not load analysis asset: ${name}`, error));
    return () => {
      alive = false;
    };
  }, [asset, name]);
  return (
    <View pointerEvents="none" style={{ width: item.width, height: item.height }}>
      {loaded?.asset === asset && <SvgUri uri={loaded.uri} />}
    </View>
  );
}
