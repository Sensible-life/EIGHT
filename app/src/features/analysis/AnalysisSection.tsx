import type { PropsWithChildren, ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Card } from '../../components/ui/card';
import { Text } from '../../components/ui/text';
import { StaticAsset } from './StaticAsset';

type Props = PropsWithChildren<{
  title: string;
  scale: number;
  action?: ReactNode;
  onOpen: () => void;
}>;
export function AnalysisSection({ title, scale, action, onOpen, children }: Props) {
  return (
    <View testID={`analysis-section-${title.toLowerCase()}`} style={{ gap: 4 * scale }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 * scale }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open ${title.toLowerCase()} analysis`}
          onPress={onOpen}
          style={{ flex: 1, minHeight: 40 * scale, justifyContent: 'center' }}
        >
          <Text
            accessibilityRole="header"
            style={{
              fontFamily: 'Manrope-SemiBold',
              fontSize: 18 * scale,
              lineHeight: 25 * scale,
              color: '#000',
            }}
          >
            {title}
          </Text>
        </Pressable>
        {action}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`View ${title.toLowerCase()} details`}
          onPress={onOpen}
          hitSlop={10}
          style={{
            width: 24 * scale,
            height: 40 * scale,
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <View style={{ width: 24, height: 24, transform: [{ scale }] }}>
            <StaticAsset name="caret" />
          </View>
        </Pressable>
      </View>
      <Card
        style={{
          borderRadius: 16 * scale,
          padding: 16 * scale,
          gap: 24 * scale,
          backgroundColor: '#FFF',
          overflow: 'hidden',
        }}
      >
        {children}
      </Card>
    </View>
  );
}
