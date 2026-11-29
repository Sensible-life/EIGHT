import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '../../components/ui/text';
import { MOVEMENT_AXES, type MovementAxis, type CreativePrompt } from '../../agent/prompts';
import { C } from '../../theme';
import { playerStyles as s } from './playerStyles';

type Props = {
  suggestion: CreativePrompt | null;
  accepted: CreativePrompt | null;
  onResolve: (id: string, accept: boolean) => void;
  onPropose: (axes: MovementAxis[]) => void;
};
/** Optional movement-idea controls; server interventions are displayed separately. */
export function SessionIdeas({ suggestion, accepted, onResolve, onPropose }: Props) {
  const [character, setCharacter] = useState<'✦' | '☻' | '♪'>('✦');
  const [axes, setAxes] = useState<MovementAxis[]>(Object.keys(MOVEMENT_AXES) as MovementAxis[]);
  const [showAxes, setShowAxes] = useState(false);
  return (
    <View
      style={{
        backgroundColor: C.card,
        borderRadius: 14,
        padding: 14,
        marginBottom: 16,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Change character"
          onPress={() => setCharacter(character === '✦' ? '☻' : character === '☻' ? '♪' : '✦')}
          style={{
            width: 42,
            height: 42,
            borderRadius: 13,
            backgroundColor: C.cardHi,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontSize: 23, color: C.accent }}>{character}</Text>
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={s.watchTitle}>
            {suggestion
              ? `${suggestion.symbol}  ${suggestion.title}`
              : accepted
                ? `${accepted.symbol}  ${accepted.title}`
                : 'Movement ideas'}
          </Text>
          <Text style={s.small}>
            {suggestion
              ? 'Choose here or on your watch.'
              : accepted
                ? 'Current idea · choose another anytime.'
                : 'Tap the character to change it.'}
          </Text>
        </View>
      </View>
      {suggestion ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => onResolve(suggestion.id, true)}
            style={s.reset}
          >
            <Text style={s.resetText}>Try it</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => onResolve(suggestion.id, false)}
            style={s.reset}
          >
            <Text style={s.resetText}>Not now</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => onPropose(axes)}
          style={{ alignSelf: 'flex-start', ...s.reset }}
        >
          <Text style={s.resetText}>Get a suggestion</Text>
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: showAxes }}
        onPress={() => setShowAxes(!showAxes)}
        style={{ minHeight: 36, justifyContent: 'center' }}
      >
        <Text style={s.resetText}>
          {showAxes ? 'Close preferences' : `Choose feedback · ${axes.length}`}
        </Text>
      </Pressable>
      {showAxes && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {(Object.keys(MOVEMENT_AXES) as MovementAxis[]).map((axis) => (
            <Pressable
              key={axis}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: axes.includes(axis) }}
              onPress={() =>
                setAxes((current) =>
                  current.includes(axis)
                    ? current.filter((item) => item !== axis)
                    : [...current, axis],
                )
              }
              style={{
                minHeight: 38,
                justifyContent: 'center',
                paddingHorizontal: 10,
                borderRadius: 10,
                backgroundColor: axes.includes(axis) ? C.cardHi : C.bg,
              }}
            >
              <Text style={{ color: axes.includes(axis) ? C.accent : C.sub, fontSize: 11 }}>
                {MOVEMENT_AXES[axis].label}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      {axes.length === 0 && <Text style={s.small}>Select at least one feedback type.</Text>}
    </View>
  );
}
