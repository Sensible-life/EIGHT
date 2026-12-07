import type { Session } from '../../state/model';
import type { Motif } from '../../state/extras';
import { weekKey } from '../../state/model';

export const weeklyMissions = [
  {
    id: 'solo',
    aliases: ['hidden', 'switch'],
    title: 'Try a different music layer',
    detail:
      'Solo an instrument you rarely follow. Create and save an 8-count to that layer.',
  },
  {
    id: 'cold',
    aliases: ['mirror', 'space'],
    title: 'Move beyond your comfort zone',
    detail:
      'Lead an 8-count with a less-used body part, or take a familiar movement to the opposite side. Save your take.',
  },
  {
    id: 'tempo',
    aliases: [],
    title: 'Create with a new tempo',
    detail:
      'Change the playback speed in Player. Try a different timing for your movement and save a take.',
  },
];
export const monthlyMission = {
  id: 'level',
  title: 'Explore a New Movement Level',
  detail:
    'Challenge yourself to move at different heights. Save three takes using high, middle and low levels.',
};

/** Progress is saved practice, not an automatic judgement of movement quality. */
export function missionStatus(
  ids: string[],
  sessions: Session[],
  motifs: Motif[],
  period: 'week' | 'month',
  now = new Date(),
) {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const nextMonth = new Date(
    now.getFullYear(),
    now.getMonth() + 1,
    1,
  ).getTime();
  const matching = sessions.filter(
    (s) =>
      ids.includes(s.missionId ?? '') &&
      (period === 'week'
        ? s.missionWeek === weekKey(now)
        : s.startedAt >= monthStart && s.startedAt < nextMonth),
  );
  const sessionIds = new Set(matching.map((s) => s.id));
  const saved = motifs.filter(
    (m) => !!m.video && !!m.sessionId && sessionIds.has(m.sessionId),
  ).length;
  return {
    saved,
    started: matching.length > 0,
    active: matching.find((s) => !s.endedAt),
  };
}
