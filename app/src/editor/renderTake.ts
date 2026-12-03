import { File, Paths } from 'expo-file-system';
import { fetch as uploadFetch } from 'expo/fetch';
import { Platform } from 'react-native';
import { layerGain } from '../audio/mix';
import type { MixEvent } from '../audio/mixHistory';
import { deleteMedia, resolveMedia, saveMedia } from '../storage/media';

/** Save the webcam take with the actual recorded layer settings. Alignment is approximate. */
export async function renderRecordedTake(server: string, files: Record<string,string>, video: string, rate: number,
  timeline: { startedAt:number; endedAt:number; events:MixEvent[] }): Promise<string> {
  const entries = Object.entries(files).filter(([name]) => name !== 'mix');
  if (!entries.length || !timeline.events.length || timeline.endedAt <= timeline.startedAt) throw new Error('Recording music timeline or local layer files are unavailable.');
  const form = new FormData(), temporary: string[] = [];
  async function append(field:string, uri:string, name:string) {
    if (Platform.OS === 'web') {
      const source=await resolveMedia(uri);
      try { const response=await fetch(source.uri); if (!response.ok) throw new Error('Could not read recording source.'); form.append(field,await response.blob(),name); }
      finally { source.release(); }
    } else {
      if (/^https?:/.test(uri)) { uri=await saveMedia(uri); temporary.push(uri); }
      form.append(field,new File(uri));
    }
  }
  try {
    for (const [name,uri] of entries) await append('audios',uri,`${name}.audio`);
    await append('video',video,'take.mp4');
    const events=timeline.events.map(event=>({ at:Math.max(0,(event.at-timeline.startedAt)/1000), position:event.position, playing:event.playing,
      gains:entries.map(([name])=>event.master*layerGain(event.mix,name)) }));
    form.append('settings',JSON.stringify({rate, events}));
    const response=await uploadFetch(`${server.trim().replace(/\/+$/, '')}/choreography/render-take`,{method:'POST',body:form});
    if (!response.ok) { const body=await response.json().catch(()=>({})); throw new Error(typeof body.detail==='string'?body.detail:`Could not mix recording (${response.status}).`); }
    if (Platform.OS === 'web') {
      const url=URL.createObjectURL(await response.blob());
      try { return await saveMedia(url,'.mp4'); } finally { URL.revokeObjectURL(url); }
    }
    const output=new File(Paths.cache,`take-mixed-${Date.now()}-${Math.random().toString(36).slice(2)}.mp4`);
    try { output.write(new Uint8Array(await response.arrayBuffer())); return await saveMedia(output.uri,'.mp4'); }
    finally { if (output.exists) output.delete(); }
  } finally { await Promise.all(temporary.map(uri=>deleteMedia(uri).catch(()=>{}))); }
}
