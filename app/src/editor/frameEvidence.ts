import { File } from 'expo-file-system';
import { fetch as uploadFetch } from 'expo/fetch';
import { Platform } from 'react-native';
import { resolveMedia } from '../storage/media';
import type { Motif } from '../state/extras';

type EvidenceSource = { part: string; musicStart: number; musicEnd: number; samples: number[]; musicTimes: number[] };
export function evidenceSelection(motif: Motif, source: EvidenceSource): { times: number[]; timing: 'camera_clock' | 'music_estimate' } {
  const {musicStart:start,musicEnd:end,samples,musicTimes}=source;
  if(!Array.isArray(samples) || samples.length!==4 || samples.some((i,q)=>!Number.isInteger(i) || i<q*6 || i>q*6+5)
    || !Array.isArray(musicTimes) || musicTimes.length!==4 || musicTimes.some(t=>!Number.isFinite(t) || t<start-.002 || t>end+.002)) throw new Error('Invalid evidence samples');
  const window=motif.recordingAnalysis?.motionWindows?.find(w=>w.part===source.part && Math.abs(w.musicStart-start)<.002 && Math.abs(w.musicEnd-end)<.002);
  if(!window) throw new Error('The scored movement window is no longer available');
  if(samples.some((i,q)=>Math.abs((window.sampleMusic?.[i] ?? start+(end-start)*i/23)-musicTimes[q])>.002)) throw new Error('The comparison sample no longer matches the saved movement');
  if(window.videoTimes?.length===24) {
    const times=samples.map(i=>window.videoTimes![i]);
    if(times.some(t=>!Number.isFinite(t) || t<0)) throw new Error('Invalid camera timestamps');
    return {times,timing:'camera_clock'};
  }
  const rate=motif.videoRate??1, offset=motif.videoOffset??0;
  if(![start,end,rate,offset].every(Number.isFinite) || rate<=0 || start<motif.start-.02 || end>motif.end+.02 || end<=start) throw new Error('Invalid evidence range');
  return {times:musicTimes.map(t=>Math.max(0,offset+(t-motif.start)/rate)),timing:'music_estimate'};
}

export async function uploadFrameEvidence(base: string, room: string, request: any, motifs: Motif[]) {
  if (!/^[a-f0-9]{32}$/.test(request.token ?? '') || !Array.isArray(request.sources) || request.sources.length !== 2) return;
  const url = `${base}/projection/evidence/${room}/${request.token}`;
  try {
    // Serial uploads limit pressure on playback and native memory; video decoding runs on the server.
    for (let side=0;side<2;side++) {
      const source=request.sources[side], motif=motifs.find(m=>m.id===source.motifId);
      if (!motif?.video) throw new Error('Saved video unavailable');
      const form=new FormData();
      const selected=evidenceSelection(motif,source);
      form.append('times',JSON.stringify(selected.times));
      form.append('timing',selected.timing);
      if (Platform.OS === 'web') {
        const media=await resolveMedia(motif.video);
        try { const response=await fetch(media.uri); if(!response.ok) throw new Error('Video unavailable'); form.append('video',await response.blob(),'video.mp4'); }
        finally { media.release(); }
      } else form.append('video',new File(motif.video));
      const response=await uploadFetch(`${url}/${side}`,{method:'POST',body:form});
      if (!response.ok) throw new Error('Evidence upload failed');
    }
  } catch {
    await fetch(`${url}/error`,{method:'POST'}).catch(()=>{});
  }
}
