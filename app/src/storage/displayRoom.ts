import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

const KEY = 'choreolayer-display-room';
const ROOM = /^[a-f0-9]{16}$/;
const fresh = () => Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
function stored(): string | null {
  if (Platform.OS === 'web') return localStorage.getItem(KEY);
  const file = new File(Paths.document, `${KEY}.txt`);
  return file.exists ? file.textSync().trim() : null;
}
function store(room: string) {
  if (Platform.OS === 'web') localStorage.setItem(KEY, room);
  else {
    const file = new File(Paths.document, `${KEY}.txt`);
    if (!file.exists) file.create();
    file.write(room);
  }
}

/**
 * This phone's display room, kept across sessions and app restarts: the webcam computer can leave
 * `/display?room=…` open (or bookmark it) and the phone rejoins the same room every session.
 * The room id is random (not guessable on the shared network); `newDisplayRoom` replaces it.
 */
export function displayRoom(): string {
  try {
    const saved = stored();
    if (saved && ROOM.test(saved)) return saved;
    const room = fresh();
    store(room);
    return room;
  } catch {
    return fresh(); // storage unavailable: a room for this session only
  }
}
export function newDisplayRoom(): string {
  const room = fresh();
  try { store(room); } catch { /* this session only */ }
  return room;
}
