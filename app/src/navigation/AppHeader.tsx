import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useLibrary } from '../state/LibraryProvider';
import { C } from '../theme';
import { Icon } from '../components/ui/icon';
import { Text } from '../components/ui/text';
import HomeAsset from '../components/shared/HomeAsset';
import { homeHorizontalInset } from '../ui/homeLayout';
import { WorkspaceAsset } from '../features/workspace/WorkspaceAsset';
import { navigationStyles as s } from './styles';
export function AppHeader({
  path,
  id,
  immersive,
  canGoBack,
  onBack,
}: {
  path: string;
  id?: string;
  immersive?: boolean;
  canGoBack: boolean;
  onBack: () => void;
}) {
  const { data } = useLibrary();
  const { width, height } = useWindowDimensions();
  const [headerMenu, setHeaderMenu] = useState<'more' | 'scope' | null>(null);
  const mainPage = ['/workspace', '/project', '/analysis', '/mission'].includes(path);
  const homeScale = Math.min(width, 560) / 402;
  const projectName = data.projects
    .find((project) => project.id === id)
    ?.job.name.replace(/\.[^.]+$/, '');
  const headers: Record<string, { title: string; caption: string }> = {
    '/workspace': { title: 'Workspace', caption: 'YOUR PROJECTS' },
    '/analysis-detail': {
      title: 'Analysis details',
      caption: projectName?.toUpperCase() ?? 'ALL PROJECTS',
    },
    '/analysis': { title: 'Practice insights', caption: 'RHYTHM INSIGHTS' },
    '/mission': { title: 'Missions', caption: 'MAKE YOUR MOVE' },
    '/new-session': { title: 'Start a session', caption: 'NEW SESSION' },
    '/project': { title: projectName ?? 'Project', caption: 'MY PROJECT' },
    '/music-library': { title: 'Music library', caption: 'IMPORT & SEPARATION' },
    '/project-details': { title: 'Project details', caption: projectName ?? 'PROJECT' },
    '/project-clips': { title: 'Video clips', caption: projectName ?? 'PROJECT' },
    '/workspace-archive': { title: 'Saved & history', caption: 'WORKSPACE' },
    '/editor': { title: 'Choreography', caption: projectName?.toUpperCase() ?? 'MY PROJECT' },
    '/motion': { title: 'Motion studio', caption: 'BODY · SPACE · RHYTHM' },
    '/settings': { title: 'Settings', caption: 'DEVICES & APP' },
    '/community': { title: 'Community', caption: 'EXPLORE' },
  };
  const pageHeader = headers[path];
  const settingsButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Settings"
      onPress={() => router.push('/settings')}
      style={[s.settings, { paddingBottom: 17.5 * homeScale }]}
    >
      <Icon name="settings-outline" color="#111" size={25 * homeScale} />
    </Pressable>
  );
  return (
    <>
      {headerMenu && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close header menu"
          onPress={() => setHeaderMenu(null)}
          style={[StyleSheet.absoluteFill, { zIndex: 5 }]}
        />
      )}
      {path === '/' && (
        <View style={[s.header, { height: 60 * homeScale, paddingHorizontal: 24 * homeScale }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Home"
            onPress={() => router.replace('/')}
            style={{ width: 75 * homeScale, height: 28 * homeScale }}
          >
            <Text
              style={{
                fontFamily: 'SpaceGrotesk_500Medium',
                fontSize: 22 * homeScale,
                color: '#000',
              }}
            >
              Eight
            </Text>
            <View style={{ position: 'absolute', left: 60 * homeScale, top: 4 * homeScale }}>
              <HomeAsset name="brand-eight" scale={homeScale} />
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Settings"
            hitSlop={10}
            onPress={() => router.push('/settings')}
          >
            <HomeAsset name="settings" scale={homeScale} />
          </Pressable>
        </View>
      )}
      {mainPage && !immersive && (
        <View
          style={{
            minHeight: 60 * homeScale,
            paddingHorizontal: 24 * homeScale,
            paddingVertical: 16 * homeScale,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: '#FFF',
            zIndex: 10,
          }}
        >
          {path === '/analysis' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Select analysis project"
              accessibilityState={{ expanded: headerMenu === 'scope' }}
              onPress={() => setHeaderMenu(headerMenu === 'scope' ? null : 'scope')}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8 * homeScale,
                flexShrink: 1,
                marginRight: 16 * homeScale,
              }}
            >
              <Text
                numberOfLines={1}
                style={{
                  color: '#261E2C',
                  fontFamily: 'SpaceGrotesk_600SemiBold',
                  fontSize: 20 * homeScale,
                  lineHeight: 28 * homeScale,
                  flexShrink: 1,
                }}
              >
                {projectName ?? 'All projects'}
              </Text>
              <HomeAsset name="dropdown" scale={homeScale} />
            </Pressable>
          ) : (
            <Text
              accessibilityRole="header"
              style={{
                color: '#261E2C',
                fontFamily: 'SpaceGrotesk_600SemiBold',
                fontSize: 20 * homeScale,
                lineHeight: 28 * homeScale,
              }}
            >
              {path === '/workspace' || path === '/project' ? 'Workspace' : 'Mission'}
            </Text>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="More options"
            accessibilityState={{ expanded: headerMenu === 'more' }}
            hitSlop={10}
            onPress={() => setHeaderMenu(headerMenu === 'more' ? null : 'more')}
          >
            <HomeAsset name="more" scale={homeScale} />
          </Pressable>
          {headerMenu && (
            <View
              style={{
                position: 'absolute',
                top: 60 * homeScale,
                right: 24 * homeScale,
                width: Math.min(width, 560) - 48 * homeScale,
                maxHeight: height * 0.5,
                backgroundColor: '#FFF',
                borderWidth: 1,
                borderColor: '#D7D1FF',
                borderRadius: 12 * homeScale,
                boxShadow: '0px 6px 18px rgba(38,30,44,0.12)',
                padding: 8 * homeScale,
              }}
            >
              <ScrollView>
                {headerMenu === 'scope' ? (
                  [
                    { id: '', title: 'All projects' },
                    ...data.projects.map((project) => ({
                      id: project.id,
                      title: project.job.name.replace(/\.[^.]+$/, ''),
                    })),
                  ].map((item) => (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: (id ?? '') === item.id }}
                      onPress={() => {
                        setHeaderMenu(null);
                        router.setParams({ project: item.id });
                      }}
                      style={{ minHeight: 44, padding: 12 * homeScale }}
                    >
                      <Text
                        style={{
                          color: (id ?? '') === item.id ? '#705DF9' : '#261E2C',
                          fontSize: 14 * homeScale,
                        }}
                      >
                        {item.title}
                      </Text>
                    </Pressable>
                  ))
                ) : (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setHeaderMenu(null);
                        router.push('/settings');
                      }}
                      style={{ minHeight: 44, padding: 12 * homeScale }}
                    >
                      <Text>Settings</Text>
                    </Pressable>
                    {(path === '/workspace' || path === '/project') && (
                      <>
                        {(path === '/project' ? [
                          { title: 'Project details', path: '/project-details' as const, params: { id } },
                          { title: 'Video clips', path: '/project-clips' as const, params: { id } },
                          { title: 'Project analysis', path: '/analysis' as const, params: { project: id } },
                        ] : [
                          { title: 'Saved videos', path: '/workspace-archive' as const, params: { tab: 'saved' } },
                          { title: 'Mission history', path: '/workspace-archive' as const, params: { tab: 'history' } },
                        ]).map(item => <Pressable key={item.title} accessibilityRole="button" style={{ minHeight: 44, padding: 12 * homeScale }} onPress={() => { setHeaderMenu(null); router.push({ pathname: item.path, params: item.params }); }}><Text>{item.title}</Text></Pressable>)}
                      </>
                    )}
                    {path === '/analysis' && (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          setHeaderMenu(null);
                          router.push({
                            pathname: '/analysis-detail',
                            params: id ? { project: id } : {},
                          });
                        }}
                        style={{ minHeight: 44, padding: 12 * homeScale }}
                      >
                        <Text>Practice summary & sessions</Text>
                      </Pressable>
                    )}
                    {path === '/mission' && (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          setHeaderMenu(null);
                          router.push({ pathname: '/workspace', params: { tab: 'history' } });
                        }}
                        style={{ minHeight: 44, padding: 12 * homeScale }}
                      >
                        <Text>Mission history</Text>
                      </Pressable>
                    )}
                  </>
                )}
              </ScrollView>
            </View>
          )}
        </View>
      )}
      {['/new-session', '/choose-music'].includes(path) && <View style={{ backgroundColor: '#FFF', height: 60 * homeScale, paddingHorizontal: 24 * homeScale, justifyContent: 'center' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" hitSlop={10} onPress={() => canGoBack ? onBack() : router.replace('/workspace')} style={{ alignSelf: 'flex-start' }}><WorkspaceAsset name="back" scale={homeScale} /></Pressable>
      </View>}
      {!!pageHeader && !mainPage && !immersive && path !== '/new-session' && (
        <View style={[s.pageHeader, { paddingHorizontal: homeHorizontalInset(width) }]}>
          {canGoBack && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              onPress={onBack}
              hitSlop={10}
              style={[s.back, { marginLeft: -6 * homeScale, marginRight: 12 + 6 * homeScale }]}
            >
              <Icon name="arrow-back" size={24} color={C.text} />
            </Pressable>
          )}
          <View style={s.pageHeading}>
            <Text numberOfLines={1} style={s.pageCaption}>
              {pageHeader.caption}
            </Text>
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              style={[s.pageTitle, path === '/project' && s.projectTitle]}
            >
              {pageHeader.title}
            </Text>
          </View>

          {settingsButton}
        </View>
      )}
    </>
  );
}
