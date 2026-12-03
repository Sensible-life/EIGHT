import { router } from 'expo-router';
import MusicLibraryScreen from '../screens/MusicLibraryScreen';
import { useLibrary } from '../state/LibraryProvider';
export default function MusicLibrary() {
  const { data, select, setServer } = useLibrary();
  return <MusicLibraryScreen compact server={data.server} setServer={setServer} onOpen={async job => { const id = await select(job, data.server); router.replace({ pathname: '/project', params: { id } }); }} />;
}
