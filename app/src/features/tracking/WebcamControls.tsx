import { Text } from '../../components/ui/text';
import { Pressable, View } from 'react-native';
import type { LiveTrackingStore } from '../../tracking/store';
import type { CapturePhase, WebcamVideoEvent } from '../session/useSessionRecording';
import { C } from '../../theme';
import ProjectionCard, { type DisplayProposal } from './ProjectionCard';

type Props = {
  projectId: string;
  sessionId: string;
  store: LiveTrackingStore;
  playing: boolean;
  server: string;
  loop: { start: number; end: number } | null;
  saveRevision: number;
  missionTitle?: string;
  canRecord: boolean;
  recordCommand: number;
  onAgent: (proposal: DisplayProposal | null) => void;
  agentChoice: { id: string; accept: boolean } | null;
  onVideo: (event: WebcamVideoEvent) => void;
  phase: CapturePhase;
  recording: boolean;
  onRecord: () => void;
};
export default function WebcamControls(props: Props) {
  return (
    <View style={{ gap: 14 }}>
      <ProjectionCard
        projectId={props.projectId}
        sessionId={props.sessionId}
        store={props.store}
        server={props.server}
        playing={props.playing}
        recording={props.recording}
        corners={[]}
        loop={props.loop}
        saveRevision={props.saveRevision}
        missionTitle={props.missionTitle}
        onAgent={props.onAgent}
        choice={props.agentChoice}
        recordCommand={props.recordCommand}
        onVideo={props.onVideo}
      />
      <Pressable
        accessibilityRole="button"
        disabled={!props.canRecord && !props.recording}
        onPress={props.onRecord}
        style={{
          backgroundColor: C.card,
          padding: 16,
          borderRadius: 14,
          opacity: !props.canRecord && !props.recording ? 0.5 : 1,
        }}
      >
        <Text>{props.recording ? 'Stop webcam recording' : 'Start webcam recording'}</Text>
      </Pressable>
      <Text accessibilityLiveRegion="polite" style={{ color: props.recording ? '#F05065' : C.sub }}>
        {props.phase === 'recording'
          ? '● REC · Webcam recording'
          : props.phase === 'starting'
            ? 'Preparing webcam…'
            : props.phase === 'processing'
              ? 'Transferring video…'
              : props.phase === 'review'
                ? 'Ready to review'
                : 'Ready'}
      </Text>
      <Text>
        Record with the connected webcam. Use the watch or this button to start and stoprops.
      </Text>
    </View>
  );
}
