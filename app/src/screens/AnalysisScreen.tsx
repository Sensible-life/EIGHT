import { useMemo, useState } from 'react';
import { ScrollView, useWindowDimensions } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Text } from '../components/ui/text';
import { useLibrary } from '../state/LibraryProvider';
import { selectSessions } from '../analysis/summary';
import { analysisOverview, BODY_NAMES } from '../features/analysis/overview';
import { AnalysisSection } from '../features/analysis/AnalysisSection';
import { BodyFigure, BodyViewToggle, type BodyView } from '../features/analysis/BodyFigure';
import { MusicDonut } from '../features/analysis/MusicDonut';
import { MovementBars } from '../features/analysis/MovementBars';

export default function AnalysisScreen() {
  const { data } = useLibrary();
  const { project: projectParam } = useLocalSearchParams<{ project?: string }>();
  const project = data.projects.find((item) => item.id === projectParam);
  const scope = project?.id ?? null;
  const [bodyView, setBodyView] = useState<BodyView>('eight');
  const { width } = useWindowDimensions();
  const scale = Math.min(width, 560) / 402;
  const model = useMemo(() => {
    const sessions = selectSessions(data.sessions, scope, null);
    const latest = (data.extras?.motions ?? [])
      .filter((motion) => !scope || motion.projectId === scope)
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    return analysisOverview(sessions, latest?.result);
  }, [data.sessions, data.extras?.motions, scope]);
  const open = (section: 'body' | 'music' | 'movements') =>
    router.push({
      pathname: '/analysis-detail',
      params: { section, ...(scope ? { project: scope } : {}) },
    });
  const paragraph = {
    fontFamily: 'Manrope-Regular',
    fontSize: 16 * scale,
    lineHeight: 22 * scale,
    color: '#000',
  } as const;
  const highlight = { fontFamily: 'Manrope-SemiBold', color: '#705DF9' } as const;
  return (
    <ScrollView
      testID="analysis-scroll"
      showsVerticalScrollIndicator={false}
      style={{ backgroundColor: '#F5F2FF' }}
      contentContainerStyle={{
        paddingHorizontal: 32 * scale,
        paddingVertical: 24 * scale,
        gap: 24 * scale,
      }}
    >
      <AnalysisSection
        title="Body"
        scale={scale}
        onOpen={() => open('body')}
        action={<BodyViewToggle value={bodyView} onChange={setBodyView} scale={scale} />}
      >
        <BodyFigure model={model} mode={bodyView} scale={scale} />
        {!!model.sourceLabel && (
          <Text style={{ fontSize: 12 * scale, color: '#736879' }}>{model.sourceLabel}</Text>
        )}
        <Text style={paragraph}>
          {model.upperLead ? (
            <>
              Your <Text style={highlight}>{BODY_NAMES[model.upperLead].toLowerCase()}</Text> leads
              your upper-body movement
              {model.legLead ? (
                <>
                  , while your {BODY_NAMES[model.legLead].toLowerCase()} is more active than your{' '}
                  {model.legLead === 'leg_l' ? 'right' : 'left'}.
                </>
              ) : (
                '.'
              )}
            </>
          ) : model.mostUsed ? (
            <>
              Your <Text style={highlight}>{BODY_NAMES[model.mostUsed].toLowerCase()}</Text>{' '}
              accounts for the largest share of recorded movement.
            </>
          ) : (
            'No movement recorded yet.'
          )}
        </Text>
      </AnalysisSection>
      <AnalysisSection title="Music" scale={scale} onOpen={() => open('music')}>
        <MusicDonut slices={model.music} scale={scale} />
        <Text style={paragraph}>
          {model.music[0] ? (
            <>
              <Text style={highlight}>{model.music[0].label}</Text> {model.musicMeasured ? 'had the most detected signal during practice.' : 'was enabled most often during practice.'}
            </>
          ) : (
            'No layer listening history yet.'
          )}
        </Text>
      </AnalysisSection>
      <AnalysisSection title="Movements" scale={scale} onOpen={() => open('movements')}>
        <MovementBars rows={model.movements} available={model.movesAvailable} scale={scale} />
        <Text style={paragraph}>
          {model.leadingMovement ? (
            <>
              <Text style={highlight}>{model.leadingMovement.label}</Text> is the most frequently
              recorded movement in your choreography.
            </>
          ) : (
            'No movement counts recorded yet.'
          )}
        </Text>
      </AnalysisSection>
    </ScrollView>
  );
}
