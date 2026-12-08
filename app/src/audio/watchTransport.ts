export type WatchTransportAction =
  | 'play'
  | 'pause'
  | 'back'
  | 'forward'
  | 'loopA'
  | 'loopB'
  | 'clearLoop'
  | 'seek'
  | 'setRate'
  | 'rate';
export type WatchTransportState = {
  playing: boolean;
  position: number;
  duration: number;
  busy: boolean;
  loop: { start: number; end: number } | null;
  loopA: number | null;
  title?: string;
  rate?: number;
};
export type WatchReviewAction = 'play' | 'pause' | 'save' | 'discard' | 'retake';
export type WatchCaptureState = {
  phase: string;
  preparing?: boolean;
  elapsed: number;
  review: {
    id: string;
    status: string;
    duration: number;
    position: number;
    playing: boolean;
  } | null;
};
export function isWatchTransportAction(
  value: unknown,
): value is WatchTransportAction {
  return (
    typeof value === 'string' &&
    [
      'play',
      'pause',
      'back',
      'forward',
      'loopA',
      'loopB',
      'clearLoop',
      'seek',
      'setRate',
      'rate',
    ].includes(value)
  );
}

/** Absolute values avoid cycling from a stale watch snapshot. Reject invalid/stale packets. */
export function isWatchTransportCommand(value: unknown, session: string): value is {
  session: string; transportAction: WatchTransportAction; value?: number;
} {
  if (!value || typeof value !== 'object') return false;
  const c = value as Record<string, unknown>;
  if (c.session !== session || !isWatchTransportAction(c.transportAction)) return false;
  if (c.transportAction === 'seek' || c.transportAction === 'setRate') {
    if (typeof c.value !== 'number' || !Number.isFinite(c.value)) return false;
    return c.transportAction === 'seek' ? c.value >= 0 : c.value >= .5 && c.value <= 1.5;
  }
  return true;
}
export function isWatchReviewAction(
  value: unknown,
): value is WatchReviewAction {
  return (
    typeof value === 'string' &&
    ['play', 'pause', 'save', 'discard', 'retake'].includes(value)
  );
}

export function isWatchReviewCommand(
  value: unknown,
  session: string,
  takeId: string | undefined,
): value is {
  session: string;
  takeId: string;
  reviewAction: WatchReviewAction;
} {
  if (!value || typeof value !== 'object' || !takeId) return false;
  const command = value as Record<string, unknown>;
  return (
    command.session === session &&
    command.takeId === takeId &&
    isWatchReviewAction(command.reviewAction)
  );
}
