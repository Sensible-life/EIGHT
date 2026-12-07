import { router } from 'expo-router';
import MockExplore from '../features/missions/MockExplore';
export default function ExploreScreen() {
  return (
    <MockExplore
      onMyMissions={() =>
        router.canGoBack() ? router.back() : router.replace('/mission')
      }
    />
  );
}
