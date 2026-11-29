export const ROOM_RE = /^[a-f0-9]{16}$/;
export function createDisplaySession() {
  const pathRoom = location.pathname.split('/').filter(Boolean)[1] ?? null; // /display/<room>: the phone's camera reads
  const isDemo = pathRoom === 'demo';
  const query = new URLSearchParams(location.search);
  const asked = query.get('room');
  const automatic = query.get('intervention') === 'auto';
  const webcam = pathRoom === null; // /display: this computer's webcam reads
  const joined = webcam && ROOM_RE.test(asked ?? ''); // /display?room=<phone room>: the webcam joins a phone session
  // a room of its own for the webcam alone and for each demo page; the phone's room otherwise
  const room =
    pathRoom && !isDemo
      ? pathRoom
      : joined
        ? asked
        : Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) =>
            b.toString(16).padStart(2, '0'),
          ).join('');
  const wsBase = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/projection/ws/${room}`;
  const modeLabel = isDemo
    ? 'DEMO · SCRIPTED DANCER'
    : joined
      ? 'WEBCAM · PHONE SESSION'
      : webcam
        ? 'WEBCAM'
        : 'VIEW ONLY · NO CAMERA';
  return { ROOM_RE, isDemo, webcam, joined, room, wsBase, modeLabel, automatic };
}
