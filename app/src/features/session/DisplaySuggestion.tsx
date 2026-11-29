import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '../../components/ui/text';
import type { DisplayProposal } from '../tracking/ProjectionCard';
import { C } from '../../theme';
import { playerStyles as s } from './playerStyles';

type Props = { proposal: DisplayProposal | null; onResolve: (id: string, accept: boolean) => void };
export function DisplaySuggestion({ proposal, onResolve }: Props) {
  const [reasonId, setReasonId] = useState<string | null>(null);
  const showReason = !!proposal && reasonId === proposal.id;
  return (
    <>
      {' '}
      {proposal && (
        <View
          style={{
            backgroundColor: C.card,
            borderRadius: 14,
            padding: 14,
            marginTop: 12,
            gap: 8,
          }}
        >
          <Text style={s.watchTitle}>{proposal.title}</Text>
          <Text style={s.small}>{proposal.detail}</Text>
          {proposal.kind === 'suggestion' && !!proposal.reason && (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showReason }}
                onPress={() => setReasonId(showReason ? null : proposal.id)}
              >
                <Text style={s.resetText}>
                  {showReason ? 'Hide reason' : 'Why this suggestion?'}
                </Text>
              </Pressable>
              {showReason && <Text style={s.small}>{proposal.reason}</Text>}
            </>
          )}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              style={s.reset}
              onPress={() => onResolve(proposal.id, true)}
            >
              <Text style={s.resetText}>{proposal.kind === 'help' ? 'Yes, please' : 'Try it'}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={s.reset}
              onPress={() => onResolve(proposal.id, false)}
            >
              <Text style={s.resetText}>Not now</Text>
            </Pressable>
          </View>
        </View>
      )}
    </>
  );
}
