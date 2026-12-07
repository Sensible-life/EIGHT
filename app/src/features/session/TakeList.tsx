import { ActivityIndicator, Pressable, View } from 'react-native';
import { Text } from '../../components/ui/text';
import { C, fmtTime } from '../../theme';
import type { TakeItem } from './useSessionRecording';

const LABEL: Record<TakeItem['status'], string> = {
  recording: 'Recording',
  transferring: 'Transferring',
  saving: 'Saving to phone',
  saved: 'On the timeline',
  failed: 'Not saved',
};

/**
 * Webcam takes of this session, newest first. Takes save themselves in the background; this only shows how far
 * each one got, lets a failed save try again, and removes a take (a saved one leaves the timeline as it was).
 */
export function TakeList({ takes, onRetry, onRemove, onReview }: { onReview?: (id: string) => void; takes: TakeItem[]; onRetry: (id: string) => void; onRemove: (id: string) => void }) {
  if (!takes.length) return null;
  return (
    <View style={{ gap: 8, marginTop: 14 }} accessibilityLiveRegion="polite">
      <Text style={{ color: C.text, fontSize: 15, fontFamily: 'SpaceGrotesk_600SemiBold' }}>Takes</Text>
      {takes.map((take, index) => {
        const busy = take.status === 'transferring' || take.status === 'saving';
        const color = take.status === 'failed' ? C.err : take.status === 'recording' ? '#F05065' : take.status === 'saved' ? C.ok : C.sub;
        return (
          <View key={take.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, backgroundColor: C.card }}>
            <View style={{ width: 22, alignItems: 'center' }}>
              {busy ? <ActivityIndicator size="small" color={C.accent} /> : <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />}
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: C.text, fontSize: 13 }}>
                Take {takes.length - index}
                {take.start !== null ? ` · ${fmtTime(take.start)}${take.end !== null ? ` – ${fmtTime(take.end)}` : ''}` : ''}
              </Text>
              <Text style={{ color, fontSize: 11 }} numberOfLines={2}>{take.message ?? LABEL[take.status]}</Text>
            </View>
            {take.status === 'saved' && take.motifId && onReview && <Pressable accessibilityRole="button" accessibilityLabel="Review video with music" onPress={() => onReview(take.id)} style={{minHeight:44,justifyContent:'center',paddingHorizontal:10}}><Text style={{color:C.accent,fontSize:12}}>Review</Text></Pressable>}
            {take.status === 'failed' && take.canRetry && (
              <Pressable accessibilityRole="button" onPress={() => onRetry(take.id)} hitSlop={8} style={{ paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: C.cardHi }}>
                <Text style={{ color: C.accent, fontSize: 11 }}>Retry</Text>
              </Pressable>
            )}
            {take.status !== 'recording' && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={take.status === 'saved' ? `Remove take ${takes.length - index} from the timeline` : `Dismiss take ${takes.length - index}`}
                onPress={() => onRemove(take.id)}
                hitSlop={8}
                style={{ paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: C.cardHi }}
              >
                <Text style={{ color: C.sub, fontSize: 11 }}>{take.status === 'saved' ? 'Remove' : take.status === 'failed' ? 'Dismiss' : 'Cancel'}</Text>
              </Pressable>
            )}
          </View>
        );
      })}
    </View>
  );
}
