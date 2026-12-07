export type WatchTransportAction =
  | 'play'
  | 'pause'
  | 'back'
  | 'forward'
  | 'loopA'
  | 'loopB'
  | 'clearLoop'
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
export type WatchReviewAction = 'play' | 'pause' | 'save' | 'retake';
export type WatchCaptureState = {
  phase: string;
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
      'rate',
    ].includes(value)
  );
}
export function isWatchReviewAction(
  value: unknown,
): value is WatchReviewAction {
  return (
    typeof value === 'string' &&
    ['play', 'pause', 'save', 'retake'].includes(value)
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
