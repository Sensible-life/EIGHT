import { ScreenState } from '../components/shared/ScreenState';
import { useFocusEffect } from 'expo-router';
import { useCallback, useContext, type ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from '../components/ui/text';
import { useLibrary } from '../state/LibraryProvider';
import { C } from '../theme';
import { AppHeader } from './AppHeader';
import { TabNavigation } from './TabNavigationContext';
import { navigationStyles as s } from './styles';
export function ScreenShell({
  path,
  id,
  immersive,
  canGoBack,
  onBack,
  onSelectTab,
  children,
}: {
  path: string;
  id?: string;
  immersive?: boolean;
  canGoBack: boolean;
  onBack: () => void;
  onSelectTab: (path: string) => void;
  children: ReactNode;
}) {
  const { ready, storageError } = useLibrary();
  const tabNavigationRef = useContext(TabNavigation);
  useFocusEffect(
    useCallback(() => {
      if (tabNavigationRef) tabNavigationRef.current = onSelectTab;
      return () => {
        if (tabNavigationRef?.current === onSelectTab) tabNavigationRef.current = null;
      };
    }, [onSelectTab, tabNavigationRef]),
  );
  return (
    <View style={s.screen}>
      {!['/session','/editor','/project','/mission','/explore'].includes(path) && <AppHeader path={path} id={id} immersive={immersive} canGoBack={canGoBack} onBack={onBack} />}
      <View pointerEvents="box-none" style={{ zIndex: 0, flex: 1 }}>
        {!!storageError && <Text style={s.warning}>{storageError}</Text>}
        <View
          style={{
            flex: 1,
            backgroundColor: immersive ? C.missionBg : ['/', '/workspace', '/project', '/new-session', '/choose-music'].includes(path) ? '#FFF' : C.bg,
          }}
        >
          {ready ? children : <ScreenState loading title="Opening Eight" detail="Restoring your projects." />}
        </View>
      </View>
    </View>
  );
}
