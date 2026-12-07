import { ScrollView, useWindowDimensions } from 'react-native';
import type { PropsWithChildren } from 'react';
import { ui } from '../../ui/styles';
export const pageHorizontalPadding = (width: number, fontScale: number) =>
  width < 380 || fontScale > 1.2 ? 16 : 22;
export const Page = ({ children }: PropsWithChildren) => {
  const { width, fontScale } = useWindowDimensions();
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[
        ui.page,
        { paddingHorizontal: pageHorizontalPadding(width, fontScale) },
      ]}
    >
      {children}
    </ScrollView>
  );
};
