import { useLocalSearchParams } from 'expo-router';
import { Page } from '../components/layout/Page';
import ProjectVideos from '../features/workspace/ProjectVideos';
export default function ProjectClips() { const { id } = useLocalSearchParams<{ id: string }>(); return <Page><ProjectVideos projectId={id} /></Page>; }
