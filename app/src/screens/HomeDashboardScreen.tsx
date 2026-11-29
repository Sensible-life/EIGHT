import { Text } from '../components/ui/text';
import { router } from 'expo-router';
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useLibrary } from '../state/LibraryProvider';
import { missionProgress, weekKey } from '../state/model';
import { homeHorizontalInset } from '../ui/homeLayout';
import HomeAsset from '../components/shared/HomeAsset';

function BannerBackground({ scale }: { scale: number }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      <HomeAsset name="Home_background" scale={(scale * 402) / 400} />
    </View>
  );
}

function relativeDate(time: number) {
  const days = Math.max(0, Math.floor((Date.now() - time) / 86400000));
  return days === 0 ? 'Today' : days === 1 ? '1 day ago' : `${days} days ago`;
}

export default function HomeDashboardScreen() {
  const { width, fontScale } = useWindowDimensions();
  const scale = Math.min(width, 560) / 402;
  const inset = homeHorizontalInset(width);
  const { data, choose } = useLibrary();
  const recentSession = [...data.sessions]
    .sort((a, b) => b.startedAt - a.startedAt)
    .find((s) => data.projects.some((p) => p.id === s.projectId));
  const project =
    data.projects.find((p) => p.id === recentSession?.projectId) ??
    [...data.projects].sort((a, b) => b.updatedAt - a.updatedAt)[0];
  const goal = data.extras?.missionGoal ?? 3;
  const progress = missionProgress(data.sessions, weekKey(), goal);
  const openProject = () => {
    if (!project) {
      router.push('/new-session');
      return;
    }
    choose(project.id);
    router.push({ pathname: '/project', params: { id: project.id } });
  };
  const roomyText = fontScale > 1.2;
  return (
    <ScrollView
      style={s.page}
      contentContainerStyle={{ flexGrow: 1, paddingBottom: 28 * scale }}
      showsVerticalScrollIndicator={false}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Weekly mission. ${progress} of ${goal} completed`}
        onPress={() => router.push('/mission')}
        style={[
          s.banner,
          {
            minHeight: 219 * scale,
            paddingVertical: 24 * scale,
            paddingLeft: inset,
            paddingRight: 16 * scale,
          },
        ]}
      >
        <BannerBackground scale={scale} />
        <View style={{ flex: 1, minWidth: 0, gap: 24 * scale, zIndex: 1 }}>
          <View style={{ gap: 4 * scale }}>
            <Text style={[s.eyebrow, { fontSize: 14 * scale }]}>WEEKLY MISSION</Text>
            <Text style={[s.bannerTitle, { fontSize: 20 * scale, lineHeight: 28 * scale }]}>
              Explore a New{'\n'}Movement Level
            </Text>
          </View>
          <View style={{ gap: 12 * scale }}>
            <Text style={[s.progress, { fontSize: 10 * scale }]}>
              {progress} of {goal} Completed
            </Text>
            <View style={{ flexDirection: 'row', gap: (goal > 3 ? 8 : 16) * scale }}>
              {Array.from({ length: goal }, (_, i) => (
                <View key={i} style={{ alignItems: 'center', gap: 2 * scale }}>
                  {i < progress ? (
                    <HomeAsset name="step-complete" scale={scale} />
                  ) : (
                    <Image
                      source={require('../../assets/figma/home/step-pending.png')}
                      style={{ width: 30 * scale, height: 30 * scale, opacity: 0.9 }}
                    />
                  )}
                  <Text style={[s.stepNumber, { fontSize: 8 * scale }]}>{i + 1}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
        <View
          style={{
            width: '50%',
            alignItems: 'flex-end',
            justifyContent: 'center',
            marginLeft: -8 * scale,
          }}
        >
          <Image
            source={
              Platform.OS === 'web'
                ? require('../../assets/figma/home/Character.svg')
                : require('../../assets/figma/home/supplied-character.png')
            }
            style={{
              width: 189 * scale * (roomyText ? 0.86 : 1),
              height: 119 * scale * (roomyText ? 0.86 : 1),
              transform: [{ translateY: 4.12 * scale }],
            }}
            resizeMode="contain"
          />
        </View>
      </Pressable>
      <View style={{ paddingHorizontal: inset, paddingVertical: 28 * scale, gap: 28 * scale }}>
        <View style={{ gap: 12 * scale }}>
          <Text style={[s.heading, { fontSize: 18 * scale }]}>Recommendation</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try a different music layer"
            onPress={openProject}
            style={[
              s.recommendation,
              {
                gap: 20 * scale,
                paddingLeft: 20 * scale,
                paddingRight: 16 * scale,
                paddingVertical: 16 * scale,
                borderRadius: 16 * scale,
              },
            ]}
          >
            <View style={{ width: 24 * scale, alignItems: 'center' }}>
              <HomeAsset name="recommendation" scale={scale} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 4 * scale }}>
              <Text style={[s.cardTitle, { fontSize: 18 * scale }]}>
                Try a different music layer!
              </Text>
              <Text style={[s.detail, { fontSize: 12 * scale }]}>Discover a new way to move</Text>
            </View>
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', gap: 20 * scale, alignItems: 'stretch' }}>
          <View style={{ flex: 1, minWidth: 0, gap: 12 * scale }}>
            <Text style={[s.heading, { fontSize: 18 * scale }]}>Recent Project</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={project ? `Open ${project.job.name}` : 'Create a project'}
              onPress={openProject}
              style={[
                s.tile,
                {
                  minHeight: 165.813 * scale,
                  padding: 12 * scale,
                  borderRadius: 16 * scale,
                  gap: 16 * scale,
                },
              ]}
            >
              <View
                style={{
                  width: '100%',
                  aspectRatio: 160 / 90,
                  borderRadius: 8 * scale,
                  overflow: 'hidden',
                  backgroundColor: '#B2B7B5',
                }}
              >
                <Image
                  source={require('../../assets/figma/home/project-reference.png')}
                  style={{ width: '100%', height: '100%' }}
                  resizeMode="cover"
                />
                <View style={[StyleSheet.absoluteFill, { backgroundColor: '#00000033' }]} />
              </View>
              <View style={{ gap: 4 * scale }}>
                <Text numberOfLines={1} style={[s.cardTitle, { fontSize: 18 * scale }]}>
                  {project?.job.name.replace(/\.[^.]+$/, '') ?? 'New project'}
                </Text>
                <View style={s.cardBottom}>
                  <Text style={[s.detail, { fontSize: 12 * scale, flex: 1 }]}>
                    {project
                      ? relativeDate(recentSession?.startedAt ?? project.updatedAt)
                      : 'Choose music'}
                  </Text>
                  <HomeAsset name="arrow" scale={scale} />
                </View>
              </View>
            </Pressable>
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 12 * scale }}>
            <Text style={[s.heading, { fontSize: 18 * scale }]}>Explore</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Explore other dancers' videos"
              onPress={() => router.push({ pathname: '/mission', params: { view: 'explore' } })}
              style={[
                s.tile,
                {
                  minHeight: 165.813 * scale,
                  padding: 12 * scale,
                  borderRadius: 16 * scale,
                  gap: 24 * scale,
                },
              ]}
            >
              <View
                style={{
                  width: 36 * scale,
                  height: 36 * scale,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <HomeAsset name="explore" scale={scale} />
              </View>
              <View style={{ gap: 4 * scale }}>
                <Text style={[s.cardTitle, { fontSize: 18 * scale }]}>Get inspired</Text>
                <View style={s.cardBottom}>
                  <Text style={[s.detail, { fontSize: 12 * scale, flex: 1 }]}>
                    See what other dancers create
                  </Text>
                  <HomeAsset name="arrow" scale={scale} />
                </View>
              </View>
            </Pressable>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFF' },
  banner: {
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#241F45',
  },
  eyebrow: { color: '#FFF', fontFamily: 'SpaceGrotesk_400Regular' },
  bannerTitle: { color: '#FFF', fontFamily: 'SpaceGrotesk_600SemiBold' },
  progress: { color: '#FFF', fontFamily: 'SpaceGrotesk_500Medium', letterSpacing: 0.04 },
  stepNumber: { color: '#FFF', fontFamily: 'Manrope-SemiBold' },
  heading: { color: '#000', fontFamily: 'Manrope-SemiBold' },
  cardTitle: { color: '#000', fontFamily: 'Manrope-SemiBold' },
  detail: { color: '#606161', fontFamily: 'Manrope-Regular' },
  recommendation: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F2FF',
    boxShadow: '1px 1px 1px rgba(57,45,145,0.08)',
  },
  tile: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#D7D1FF',
    backgroundColor: '#FFF',
    justifyContent: 'space-between',
    boxShadow: '1px 2px 1px rgba(57,45,145,0.1)',
  },
  cardBottom: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 4,
  },
});
