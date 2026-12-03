import { router } from 'expo-router';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { Text } from '../components/ui/text';
import HomeAsset from '../components/shared/HomeAsset';
import { tabs } from './routes';
export function BottomNavigation({
  path,
  onSelectTab,
}: {
  path: string;
  onSelectTab: (path: string) => void;
}) {
  const { width } = useWindowDimensions();
  const scale = Math.min(width, 560) / 402;
  const selected =
    ['/project', '/project-details', '/project-clips', '/workspace-archive', '/editor'].includes(path) ? '/workspace' : path === '/analysis-detail'
      ? '/analysis'
      : path === '/' || path === '/workspace' || path === '/analysis' || path === '/mission'
        ? path
        : null;
  const names = {
    '/': { on: 'home', off: 'home-inactive' },
    '/workspace': { on: 'workspace-active', off: 'workspace' },
    '/analysis': { on: 'analysis-active', off: 'analysis' },
    '/mission': { on: 'mission-active', off: 'mission' },
  } as const;
  return (
    <View
      style={{
        flexDirection: 'row',
        padding: 16 * scale,
        borderTopWidth: 2 * scale,
        borderTopColor: '#EBF0EE',
        backgroundColor: '#FFF',
      }}
    >
      {tabs.map((tab) => (
        <Pressable
          key={tab.path}
          accessibilityRole="button"
          accessibilityLabel={tab.label}
          accessibilityState={{ selected: selected === tab.path }}
          onPress={() => {
            if (tab.path === '/new-session') router.push('/new-session');
            else if (path !== tab.path) onSelectTab(tab.path);
          }}
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4 * scale,
            minHeight: 40.8 * scale,
          }}
        >
          {tab.path === '/new-session' ? (
            <View style={{ position: 'absolute', top: -44 * scale }}>
              <HomeAsset name="new-session" scale={scale} />
            </View>
          ) : (
            <>
              <View
                style={{
                  width: 24 * scale,
                  height: 24 * scale,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <HomeAsset
                  name={selected === tab.path ? names[tab.path].on : names[tab.path].off}
                  scale={scale}
                />
              </View>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{
                  fontFamily: 'SpaceGrotesk_400Regular',
                  fontSize: 12 * scale,
                  lineHeight: 16.8 * scale,
                  letterSpacing: 0.048,
                  color: selected === tab.path ? '#705DF9' : '#B2B7B5',
                }}
              >
                {tab.path === '/mission' ? 'Mission' : tab.label}
              </Text>
            </>
          )}
        </Pressable>
      ))}
    </View>
  );
}
