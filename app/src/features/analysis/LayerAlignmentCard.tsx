import { layerAlignmentReport } from '../../analysis/layerPresentation';
import { useState } from 'react';
import { View } from 'react-native';
import { Card } from '../../components/ui/card';
import { Text } from '../../components/ui/text';
import { ActionButton } from '../../components/shared/ActionButton';
import { summarizeLayerAlignment, type TimelineLayerAnalysis } from '../../analysis/timelineLayerAlignment';
import { BODY_NAMES } from './overview';
import { fmtTime, STEM_LABELS } from '../../theme';
import { ui } from '../../ui/styles';

export function LayerAlignmentCard({results, expected = results.length}: {results:TimelineLayerAnalysis[]; expected?:number}) {
  const [expanded, setExpanded] = useState(false);
  const summary = summarizeLayerAlignment(results);
  const report = layerAlignmentReport(results, expected);
  const windows = results.flatMap(r => r.windows).slice(-12).reverse();
  return <Card>
    <Text style={ui.h3}>Movement & instrument rhythms</Text>
    <Text accessibilityLiveRegion="polite" style={ui.body}>{report.reason}</Text>
    <Text style={ui.body}>Current timeline, across all dates. Matches from retained four-count movements. Capture mix prioritizes candidates; rhythm and sound contours distinguish them. Movement-supported matches need adjacent confirmation.</Text>
    {summary.layers.map(item => <View key={item.stem} style={ui.between}>
      <View style={{flex:1}}><Text style={ui.body}>{STEM_LABELS[item.stem] ?? item.stem}</Text><Text style={ui.small}>Movement: {fmtTime(item.signalSeconds)} · Mix estimate: {fmtTime(item.mixSeconds)}</Text></View>
      <Text style={ui.link}>{Math.round(item.share * 100)}%</Text>
    </View>)}
    <Text style={ui.small}>{summary.observed > 0
      ? `${Math.round(summary.coverage * 100)}% of analyzed body-part time attributed (including mix estimates); the rest is undecided. Both arms/legs can contribute simultaneously.`
      : 'No usable rhythm comparison yet. Open the project’s practice screen to prepare music features, then save a recorded take.'}</Text>
    <Text style={ui.small}>Experimental association, not proof of which instrument you intended to follow. A capture-mix estimate means only that this layer was audible while you moved; it is shown separately from movement-supported evidence.</Text>
    {windows.length > 0 && <ActionButton title={expanded ? 'Hide comparisons' : 'Show comparisons'} secondary onPress={() => setExpanded(value => !value)} />}
    {expanded && windows.map((w, index) => <View key={`${w.clipId}-${w.part}-${w.start}-${index}`} style={{gap:4, paddingTop:8}}>
      <Text style={ui.h3}>{fmtTime(w.start)}–{fmtTime(w.end)} · {BODY_NAMES[w.part]}</Text>
      <Text style={ui.body}>{w.basis === 'mix_only' ? `${STEM_LABELS[w.scores[0].stem] ?? w.scores[0].stem} · capture-mix estimate` : w.confirmed ? `${STEM_LABELS[w.scores[0].stem] ?? w.scores[0].stem} · supported match` : w.status === 'candidate' ? 'Undecided · needs adjacent confirmation' : w.reason}</Text>
      <Text style={ui.small}>{w.scores.map(s => `${STEM_LABELS[s.stem] ?? s.stem}: rhythm ${Math.round((s.rhythmScore ?? s.score) * 100)}, dynamics ${Math.round((s.dynamicsScore ?? 0) * 100)} / control ${Math.round((s.dynamicsControl ?? 0) * 100)}, enabled ${Math.round((s.enabledFraction ?? 0) * 100)}%`).join(' · ')}. Scores are not probabilities.</Text>
    </View>)}
  </Card>;
}
