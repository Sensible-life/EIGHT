import { Text } from '../../components/ui/text';
import { Image, Pressable, View } from 'react-native';
import type { LiveTrackingStore } from '../../tracking/store';
import type { CapturePhase, WebcamVideoEvent } from '../session/useSessionRecording';
import type { MovementSample } from '../../analysis/practiceEvents';
import type { PlaybackDebug } from '../../analysis/debugPlayback';
import type { FourCount } from '../../tracking/fourCount';
import { useEffect, useRef, useState, type Ref } from 'react';
import ProjectionCard, { type DisplayProposal, type ProjectionLink } from './ProjectionCard';
import type { MusicState } from '../../projection/musicLink';

type Props = {
  visible?: boolean;
  projectId: string;
  sessionId: string;
  store: LiveTrackingStore;
  playing: boolean;
  server: string;
  loop: { start: number; end: number } | null;
  fourCounts: FourCount[];
  getDebug?: () => PlaybackDebug;
  getMusic?: () => MusicState | null;
  saveRevision: number;
  missionTitle?: string;
  canRecord: boolean;
  recordCommand: number;
  onMovementSample?: (sample: MovementSample) => void;
  onManualResponse?: (id: string, value: 'accept' | 'dismiss') => void;
  onAgent: (proposal: DisplayProposal | null) => void;
  agentChoice: { id: string; accept: boolean } | null;
  onVideo: (event: WebcamVideoEvent) => void;
  phase: CapturePhase;
  recording: boolean;
  onRecord: () => void;
  link?: Ref<ProjectionLink>;
};
export default function WebcamControls(props: Props) {
  const [preview,setPreview] = useState<string | null>(null);
  const [details,setDetails] = useState(false);
  const lastPreview=useRef(0);
  useEffect(()=>{ const timer=setInterval(()=>{if(Date.now()-lastPreview.current>3500)setPreview(null);},1000); return ()=>clearInterval(timer); },[]);
  return (
    <View style={{ gap: 14 }}>
      <Text style={{fontFamily:'Manrope-SemiBold',fontSize:18}}>Preview</Text>
      <View style={{aspectRatio:4/3,backgroundColor:'#333',borderRadius:8,overflow:'hidden',alignItems:'center',justifyContent:'center'}}>
        {preview ? <Image source={{uri:preview}} style={{width:'100%',height:'100%'}} resizeMode="contain" /> : <Text style={{color:'#DDD'}}>Waiting for webcam</Text>}
        <Text accessibilityLiveRegion="polite" style={{position:'absolute',left:10,top:10,color:'#FFF',backgroundColor:props.recording?'#C63955':'#211B35',padding:6,borderRadius:10,fontSize:11}}>{props.recording?'● Recording':preview?'● Camera ready':'○ Camera offline'}</Text>
      </View>
      <Pressable accessibilityRole="button" onPress={()=>setDetails(v=>!v)}><Text style={{color:'#705DF9'}}>Connection settings {details?'−':'+'}</Text></Pressable>
      <View style={details?undefined:{display:'none'}}><ProjectionCard
        preview={props.visible}
        onPreview={uri=>{lastPreview.current=Date.now();setPreview(uri);}}
        projectId={props.projectId}
        sessionId={props.sessionId}
        store={props.store}
        server={props.server}
        playing={props.playing}
        recording={props.recording}
        corners={[]}
        loop={props.loop}
        fourCounts={props.fourCounts}
        getDebug={props.getDebug}
        getMusic={props.getMusic}
        saveRevision={props.saveRevision}
        missionTitle={props.missionTitle}
        onMovementSample={props.onMovementSample}
        onManualResponse={props.onManualResponse}
        onAgent={props.onAgent}
        choice={props.agentChoice}
        recordCommand={props.recordCommand}
        onVideo={props.onVideo}
        linkRef={props.link}
      /></View>

    </View>
  );
}
