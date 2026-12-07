import { SpaceGrotesk_400Regular } from '@expo-google-fonts/space-grotesk/400Regular';
import { SpaceGrotesk_300Light } from '@expo-google-fonts/space-grotesk/300Light';
import { SpaceGrotesk_500Medium } from '@expo-google-fonts/space-grotesk/500Medium';
import { SpaceGrotesk_600SemiBold } from '@expo-google-fonts/space-grotesk/600SemiBold';
import { useFonts } from 'expo-font';
import { usePathname, useGlobalSearchParams } from 'expo-router';
import { Stack, type StackNavigationOptions } from 'expo-router/js-stack';
import { StatusBar } from 'expo-status-bar';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { LibraryProvider } from '../state/LibraryProvider';
import { ServiceProvider } from '../service/ServiceProvider';
import { DeviceProvider } from '../state/DeviceProvider';
import { C } from '../theme';
import { TabNavigation } from './TabNavigationContext';
import { ScreenShell } from './ScreenShell';
import { BottomNavigation } from './BottomNavigation';
import { slideCard, transition } from './transitions';
import { navigationStyles as s } from './styles';
export default function AppNavigator() {
  const [loaded, error] = useFonts({
    SpaceGrotesk_400Regular,
    SpaceGrotesk_300Light,
    SpaceGrotesk_500Medium,
    SpaceGrotesk_600SemiBold,
    'Manrope-Regular': require('../../assets/fonts/Manrope-Regular.ttf'),
    'Manrope-SemiBold': require('../../assets/fonts/Manrope-SemiBold.ttf'),
  });
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (active) setReduceMotion(value);
      })
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  const options = useCallback(
    (tabSwitch: boolean): StackNavigationOptions => ({
      headerShown: false,
      animation: reduceMotion || tabSwitch ? 'none' : 'default',
      detachPreviousScreen: false,
      cardOverlayEnabled: false,
      cardShadowEnabled: false,
      ...(reduceMotion || tabSwitch
        ? {}
        : {
            gestureDirection: 'horizontal',
            transitionSpec: transition,
            cardStyleInterpolator: slideCard,
          }),
    }),
    [reduceMotion],
  );
  if (!loaded && !error) return null;
  return (
    <SafeAreaProvider>
      <LibraryProvider>
        <ServiceProvider>
          <DeviceProvider>
            <Frame options={options} />
          </DeviceProvider>
        </ServiceProvider>
      </LibraryProvider>
    </SafeAreaProvider>
  );
}
function Frame({ options }: { options: (tabSwitch: boolean) => StackNavigationOptions }) {
  const path = usePathname();
  // Missions keep their immersive dark surface; editor and practice use the workspace palette.
  const { view } = useGlobalSearchParams<{ view?: string }>();
  const immersive = path === '/explore' || (path === '/mission' && view === 'explore');
  const tabNavigation = useRef<((path: string) => void) | null>(null);
  return (
    <TabNavigation.Provider value={tabNavigation}>
      <SafeAreaView style={[s.safe, immersive && { backgroundColor: C.missionBg }]}>
        <StatusBar style={immersive ? 'light' : 'dark'} />
        <View style={s.shell}>
          <View style={s.stack}>
            <ScreenStack options={options} />
          </View>
          {!immersive && !['/session', '/new-session', '/choose-music', '/editor','/project'].includes(path) && (
            <BottomNavigation
              path={path}
              onSelectTab={(target) => tabNavigation.current?.(target)}
            />
          )}
        </View>
      </SafeAreaView>
    </TabNavigation.Provider>
  );
}
const ScreenStack = memo(function ScreenStack({
  options,
}: {
  options: (tabSwitch: boolean) => StackNavigationOptions;
}) {
  const screenOptions = useCallback<
    Extract<
      NonNullable<React.ComponentProps<typeof Stack>['screenOptions']>,
      (...args: never[]) => unknown
    >
  >(
    ({ route }) =>
      options((route.params as { _tabSwitch?: string } | undefined)?._tabSwitch === '1'),
    [options],
  );
  const screenLayout = useCallback<NonNullable<React.ComponentProps<typeof Stack>['screenLayout']>>(
    function renderScreen({ route, navigation, children }) {
      const index = navigation.getState().routes.findIndex((screen) => screen.key === route.key);
      const params = route.params as { id?: string; project?: string; view?: string } | undefined;
      return (
        <ScreenShell
          path={route.name === 'index' ? '/' : `/${route.name}`}
          id={params?.id ?? params?.project}
          immersive={route.name === 'mission' && params?.view === 'explore'}
          canGoBack={index > 0}
          onBack={() => navigation.goBack()}
          onSelectTab={(target) =>
            navigation.reset({
              index: 0,
              routes: [
                { name: target === '/' ? 'index' : target.slice(1), params: { _tabSwitch: '1' } },
              ],
            })
          }
        >
          {children}
        </ScreenShell>
      );
    },
    [],
  );
  return <Stack screenOptions={screenOptions} screenLayout={screenLayout} />;
});
