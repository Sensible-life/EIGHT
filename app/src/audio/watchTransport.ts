export type WatchTransportAction = 'play' | 'pause' | 'back' | 'forward' | 'loopA' | 'loopB' | 'clearLoop';
export type WatchTransportState = { playing: boolean; position: number; duration: number; busy: boolean; loop: {start:number;end:number} | null; loopA: number | null };
export function isWatchTransportAction(value: unknown): value is WatchTransportAction {
  return typeof value === 'string' && ['play','pause','back','forward','loopA','loopB','clearLoop'].includes(value);
}
