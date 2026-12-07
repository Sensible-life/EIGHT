import { ScrollView, useWindowDimensions } from 'react-native';
import type { PropsWithChildren } from 'react';
import { ui } from '../../ui/styles';
export const pageHorizontalPadding = (width: number, fontScale: number) =>
  (fontScale > 1.3 ? 24 : 32) * Math.min(width, 560) / 402;
export const Page = ({ children }: PropsWithChildren) => {
  const { width, fontScale } = useWindowDimensions();
  return (
    <ScrollView
      style={{ backgroundColor: '#FFF' }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[
        ui.page,
        { paddingHorizontal: pageHorizontalPadding(width, fontScale), paddingTop: 24 * Math.min(width, 560) / 402, flexGrow: 1 },
      ]}
    >
      {children}
    </ScrollView>
  );
};
