import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { homeAssetData } from '../../ui/homeAssetData';

/** Keep the exported SVG's intrinsic dimensions; scale its surrounding design slot. */
export default function HomeAsset({
  name,
  scale = 1,
}: {
  name: keyof typeof homeAssetData;
  scale?: number;
}) {
  const asset = homeAssetData[name];
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: asset.width * scale, height: asset.height * scale }}
    >
      <View
        style={{
          position: 'absolute',
          width: asset.width,
          height: asset.height,
          left: (asset.width * (scale - 1)) / 2,
          top: (asset.height * (scale - 1)) / 2,
          transform: [{ scale }],
        }}
      >
        <SvgXml xml={asset.xml} style={{ overflow: 'visible' }} />
      </View>
    </View>
  );
}
