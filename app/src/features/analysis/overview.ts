import { summarizeLayerAlignment, type TimelineLayerAnalysis } from '../../analysis/timelineLayerAlignment';
import { timelineRecordedUsage } from '../../analysis/recordedUsage';
import { timelineLayerUsage } from '../../analysis/timelineLayers';
import type { Motif } from '../../state/extras';
import type { TimelineClip } from '../../editor/timeline';
import type { MotionResult } from '../../motion/analyze';
import type { Session } from '../../state/model';
import { layerShares, layerSoundShares } from '../../state/model';
import { trackingInsights, moveInsights } from '../../tracking/insights';
import { fromSegments, fromStudio, wholePercents, type BodyShares } from '../../tracking/bodyMap';
import type { Segment } from '../../tracking/types';
import { STEM_LABELS } from '../../theme';

export const BODY_PARTS = ['arm_l', 'arm_r', 'torso', 'leg_l', 'leg_r'] as const;
export type BodyPart = (typeof BODY_PARTS)[number];
export const BODY_NAMES: Record<BodyPart, string> = {
  arm_l: 'Left Arm',
  arm_r: 'Right Arm',
  torso: 'Torso',
  leg_l: 'Left Leg',
  leg_r: 'Right Leg',
};
const EMPTY: BodyShares = {
  head: null,
  torso: null,
  arm_l: null,
  arm_r: null,
  leg_l: null,
  leg_r: null,
};
export type MusicSlice = { stem: string; label: string; share: number; color: string };
export type MovementRow = { key: string; label: string; count: number; color: string };

/** Presentation adapter only: tracking thresholds and analysis algorithms remain in tracking/. */
export type TimelineAnalysisSource = { motifs: Motif[]; clips: TimelineClip[]; projectId: string };
export function analysisOverview(sessions: Session[], latest?: MotionResult, timeline?: TimelineAnalysisSource, aligned?: TimelineLayerAnalysis[]) {
  const timelineBody = timeline && timelineRecordedUsage(timeline.motifs, timeline.clips, timeline.projectId);
  const tracking = timeline ? null : trackingInsights(sessions.map((session) => session.tracking));
  const moves = timeline ? null : moveInsights(sessions.map((session) => session.tracking));
  const shares: BodyShares = timeline ? { ...EMPTY, ...timelineBody?.shares } : tracking
    ? fromSegments(tracking.segments)
    : latest
      ? fromStudio(latest.body)
      : EMPTY;
  const percents = wholePercents(shares);
  const bodyAvailable = timeline ? !!timelineBody : !!tracking || !!latest;
  const mostUsed =
    BODY_PARTS.filter((part) => (shares[part] ?? 0) > 0).sort(
      (a, b) => (shares[b] ?? 0) - (shares[a] ?? 0),
    )[0] ?? null;
  const upperLead: BodyPart | null =
    bodyAvailable && shares.arm_l !== null && shares.arm_r !== null && shares.arm_l + shares.arm_r > 0
      ? (shares.arm_l ?? 0) >= (shares.arm_r ?? 0)
        ? 'arm_l'
        : 'arm_r'
      : null;
  const legLead: BodyPart | null =
    bodyAvailable && shares.leg_l !== null && shares.leg_r !== null && Math.abs(shares.leg_l - shares.leg_r) > 0.005
      ? (shares.leg_l ?? 0) > (shares.leg_r ?? 0)
        ? 'leg_l'
        : 'leg_r'
      : null;
  const measuredLayers = timeline ? null : layerSoundShares(sessions);
  const listeningLayers = (timeline ? timelineLayerUsage(timeline.motifs, timeline.clips, timeline.projectId) : measuredLayers ?? layerShares(sessions)).filter((item) => item.seconds > 0);
  const alignment = aligned ? summarizeLayerAlignment(aligned) : null;
  const layers = alignment?.layers ?? listeningLayers;
  const colors = ['#9E91FF', '#FF8AFF', '#8597F4'];
  const music: MusicSlice[] = layers.slice(0, 3).map((item, i) => ({
    stem: item.stem,
    share: item.share,
    color: colors[i],
    label: item.stem === 'vocals' ? 'Vocal' : (STEM_LABELS[item.stem] ?? item.stem),
  }));
  if (layers.length > 3)
    music.push({
      stem: 'etc',
      label: 'etc',
      color: '#EBEFF0',
      share: layers.slice(3).reduce((sum, item) => sum + item.share, 0),
    });
  const m = moves?.moves;
  // Use only persisted, measured counters. Wave/bounce are not inferred from unrelated counts.
  const movements: MovementRow[] = [
    {
      key: 'reach',
      label: 'Reach',
      count: m
        ? Object.values(m.reach.l).reduce((a, b) => a + b, 0) +
          Object.values(m.reach.r).reduce((a, b) => a + b, 0)
        : 0,
      color: '#8A79FF',
    },
    { key: 'turn', label: 'Turn', count: m ? m.turnHalves / 2 : 0, color: '#FBBAFB' },
    { key: 'circle', label: 'Circle', count: m ? m.circle.l + m.circle.r : 0, color: '#FBBAFB' },
    {
      key: 'lift',
      label: 'Lift',
      count: m ? m.lift.l.small + m.lift.l.big + m.lift.r.small + m.lift.r.big : 0,
      color: '#FBBAFB',
    },
    { key: 'step', label: 'Step', count: m ? m.travel.l + m.travel.r : 0, color: '#BAC5FB' },
  ].sort((a, b) => b.count - a.count);
  const leadingMovement = movements.find((row) => row.count > 0) ?? null;
  return {
    bodyAvailable,
    sourceLabel: timeline ? `Current timeline · ${timeline.clips.length} clips · ${timelineBody?.sampleCount ?? 0} motion samples · unobserved parts excluded` : !tracking && latest?.source === 'sample' ? 'Sample analysis' : null,
    shares,
    percents,
    mostUsed,
    upperLead,
    legLead,
    music,
    layers,
    listeningLayers,
    alignment,
    musicMeasured: measuredLayers !== null,
    movements,
    movesAvailable: !!moves,
    leadingMovement,
    trackedMs: tracking?.trackedMs ?? 0,
    bodyPercent: (part: Segment) =>
      bodyAvailable && shares[part] !== null ? percents[part] : null,
  };
}
export type AnalysisOverview = ReturnType<typeof analysisOverview>;
