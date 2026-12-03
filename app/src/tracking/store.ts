// Glue between the pose-camera events, the music player and the camera tab. Holds one LiveSession for the
// whole practice session (it outlives tab switches) and exposes a throttled view for useSyncExternalStore.
import { DEFAULT_CONFIG, type TrackingConfig } from './config';
import { MovementLabeler } from './labels';
import { LiveSession } from './session';
import { NUM_LANDMARKS } from './types';
import { countInEight, planFor, type EightPlan } from './windows';
import type {
  FeedbackCue, Landmarks, OutMessage, PerfMessage, PoseEvent, PoseFrame, PoseMessage, SessionTracking,
  StatusMessage, TrackerState, UsageMessage, WindowName,
} from './types';

export type MusicSource = () => { position: number; playing: boolean; rate?: number };
export type PlanName = 'eights' | 'tempo' | 'fixed' | 'rolling';
export type TrackingView = {
  status: StatusMessage | null;
  usage: Partial<Record<WindowName, UsageMessage>>;
  cue: FeedbackCue | null; // cleared after app.cue_show_s
  perf: PerfMessage | null;
  pose: PoseMessage | null; // null = nobody in view
  playing: boolean;
  count: number | null; // 1..8 inside the current eight
  plan: PlanName;
  engine: { model: string; delegate: string };
  error: string | null;
};

/** Song position of a frame: the player position now, minus how old the frame is. */
export function frameMusicTime(position: number, ageMs: number, emitWallMs: number, wallNowMs: number, rate = 1): number {
  return position - (ageMs + Math.max(0, wallNowMs - emitWallMs)) / 1000 * rate;
}

/** The event's pose, or null when nobody is in view (the module sends empty arrays then). */
export function poseFromEvent(e: PoseEvent): PoseFrame | null {
  if (e.image.length !== 3 * NUM_LANDMARKS || e.world.length !== 3 * NUM_LANDMARKS) return null;
  const image: Landmarks = [], world: Landmarks = [], visibility: number[] = [];
  for (let i = 0; i < NUM_LANDMARKS; i++) {
    image.push([e.image[3 * i], e.image[3 * i + 1], 0]);
    visibility.push(e.image[3 * i + 2]);
    world.push([e.world[3 * i], e.world[3 * i + 1], e.world[3 * i + 2]]);
  }
  return { tMs: e.tMs, image, world, visibility };
}

const planName = (p: EightPlan): PlanName => (p.kind === 'grid' ? p.source : p.kind);

export class LiveTrackingStore {
  readonly session: LiveSession;
  /** The display's movement words (labels.ts), read from the phone's frames like the webcam reads its own. */
  readonly labeler: MovementLabeler;
  private view: TrackingView;
  private pending: Partial<TrackingView> = {};
  private listeners = new Set<() => void>();
  private music: MusicSource | null = null;
  private plan: EightPlan;
  private lastFlush = -Infinity;
  private cueAtMs = 0;
  private lastTMs = 0;
  // True until a [춤 시작] measurement ran: the tracker also calibrates on the dancer standing at the phone, which
  // says nothing about the dance spot, so the first [춤 시작] (and the first after [다시 맞추기]) always measures again.
  private mustCalibrate = true;
  private readonly wallNow: () => number;
  // Takes: capture is one at a time, but a stopped take stays provisional until its video is saved, while the next
  // one may already be recording. Only saved takes' deltas reach `committed`; failed ones are simply never added.
  private capturing = false;
  private currentTake: string | null = null;
  private takeBefore = new Map<string, SessionTracking | null>();
  private pendingTakes = new Map<string, SessionTracking>();
  private committed: SessionTracking | null = null;

  constructor(private readonly cfg: TrackingConfig = DEFAULT_CONFIG, o: { wallNowMs?: () => number; perfNowMs?: () => number } = {}) {
    this.wallNow = o.wallNowMs ?? (() => Date.now());
    this.plan = planFor(null, null, cfg.aggregate.windows['8count_s']);
    this.labeler = new MovementLabeler(cfg.labels);
    this.session = new LiveSession(cfg, m => this.onMessage(m), {
      model: 'lite', delegate: 'gpu', captureFrom: 'sensor', clockMs: this.wallNow, perfNowMs: o.perfNowMs, plan: this.plan,
    });
    this.view = { status: null, usage: {}, cue: null, perf: null, pose: null, playing: false, count: null, plan: planName(this.plan), engine: { model: 'lite', delegate: 'gpu' }, error: null };
  }

  get trackerState(): TrackerState {
    return this.session.pipeline.tracker.state;
  }

  get calibrated(): boolean {
    return !this.mustCalibrate && this.session.pipeline.tracker.calibration !== null;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getView = (): TrackingView => this.view;

  getMusicSnapshot(): { position: number; playing: boolean; rate?: number } | null { return this.music?.() ?? null; }

  setMusicSource(source: MusicSource | null): void {
    this.music = source;
  }

  setPlan(plan: EightPlan): void {
    this.plan = plan;
    this.session.setPlan(plan);
    this.set({ plan: planName(plan) }, true);
  }

  importTracking(saved: SessionTracking | undefined): void {
    if (!saved) return;
    this.session.importTracking(saved);
    this.committed = combineTracking(saved, null, 1);
  }

  /** What to save with the practice session: the restored totals plus saved takes only; null until there is any. */
  exportTracking(): SessionTracking | null {
    const s = this.committed;
    if (!s) return null;
    return s.trackedMs > 0 || s.totals.frames > 0 ? s : null;
  }

  /** Start aggregating for a webcam take. Its numbers stay provisional until `finishTake(true, id)`. */
  beginTake(id = 'take'): void {
    if (this.capturing) return;
    this.capturing = true;
    this.currentTake = id;
    this.takeBefore.set(id, this.session.exportTracking());
  }

  /** Capture ended (the camera is free for the next take); the take waits for its video to be saved. */
  endTakeCapture(id?: string): void {
    if (!this.capturing || (id !== undefined && id !== this.currentTake)) return;
    const take = this.currentTake ?? 'take';
    this.capturing = false;
    this.currentTake = null;
    const delta = combineTracking(this.session.exportTracking(), this.takeBefore.get(take) ?? null, -1);
    if (delta) this.pendingTakes.set(take, delta);
    this.takeBefore.delete(take);
  }

  /** Commit (video saved) or drop (failed, discarded) one take's tracking. Defaults to the latest take. */
  finishTake(save: boolean, id?: string): void {
    const take = id ?? this.currentTake ?? [...this.pendingTakes.keys()].pop();
    if (take === undefined || take === null) return;
    if (this.capturing && this.currentTake === take) this.endTakeCapture(take);
    const delta = this.pendingTakes.get(take);
    this.pendingTakes.delete(take);
    if (save && delta) this.committed = combineTracking(this.committed, delta, 1);
  }

  /**
   * The [다시 맞추기] button: reset the tracker, keep the session totals, and make the next [춤 시작]
   * measure 3 s again even if the tracker re-calibrates meanwhile on a dancer still standing at the phone.
   */
  requestRecalibration(): void {
    this.session.recalibrate();
    this.labeler.reset();
    this.mustCalibrate = true;
  }

  /** The dance-start 'recalibrate' action: reset the tracker for the 3 s measurement now (clears the owed one). */
  recalibrate(): void {
    this.session.recalibrate();
    this.labeler.reset();
    this.mustCalibrate = false;
  }

  handlePose(e: PoseEvent): void {
    const music = this.music?.() ?? { position: 0, playing: false };
    const musicT = frameMusicTime(music.position, e.ageMs, e.emitWallMs, this.wallNow(), music.rate ?? 1);
    const pose = poseFromEvent(e);
    this.lastTMs = e.tMs;
    this.session.perf.captureFrom = e.captureFrom;
    if (!pose) this.pending.pose = null; // nobody in view: clear the skeleton
    this.session.step(e.tMs, pose, e.aspect, { playing: music.playing && this.capturing, musicT }, { captureMs: e.latencyMs, sourceFrames: e.seq });
    if (pose) this.labeler.add({ tMs: e.tMs, image: pose.image.map(p => [p[0], p[1]] as [number, number]), visibility: pose.visibility, aspect: e.aspect, musicT: music.playing ? musicT : null, beatS: null });
    this.set({ playing: music.playing, count: countInEight(this.plan, musicT), error: null }); // frames flowing: an earlier error is over
  }

  handleEngine(e: { model: string; delegate: string }): void {
    this.session.setEngine(e.model, e.delegate);
    this.session.perf.reset(); // the camera restarted: its frame counter starts over
    this.set({ engine: { model: e.model, delegate: e.delegate }, error: null }, true);
  }

  handleError(message: string): void {
    this.session.recordError(this.lastTMs);
    this.set({ error: message }, true);
  }

  private onMessage(m: OutMessage): void {
    if (!('type' in m)) {
      this.pending.usage = { ...(this.pending.usage ?? this.view.usage), [m.window]: m };
    } else if (m.type === 'status') {
      this.pending.status = m;
    } else if (m.type === 'pose') {
      this.pending.pose = m;
    } else if (m.type === 'perf') {
      this.pending.perf = m;
    } else {
      this.pending.cue = { t: m.t, kind: m.kind, target: m.target, text: m.text };
      this.cueAtMs = this.wallNow();
    }
  }

  /** Merge into the view; notify at most app.view_hz times a second unless forced. */
  private set(patch: Partial<TrackingView>, force = false): void {
    Object.assign(this.pending, patch);
    const now = this.wallNow();
    if (!force && now - this.lastFlush < 1000 / this.cfg.app.view_hz) return;
    let view: TrackingView = { ...this.view, ...this.pending };
    if (view.cue && now - this.cueAtMs >= 1000 * this.cfg.app.cue_show_s) view = { ...view, cue: null };
    this.view = view;
    this.pending = {};
    this.lastFlush = now;
    for (const listener of this.listeners) listener();
  }
}

type Tree = number | Tree[] | { [key: string]: Tree } | undefined | null;
function combine(a: Tree, b: Tree, sign: 1 | -1): Tree {
  if (typeof a === 'number' || typeof b === 'number') {
    const value = (typeof a === 'number' ? a : 0) + sign * (typeof b === 'number' ? b : 0);
    return sign < 0 ? Math.max(0, value) : value; // counts only grow while a take records
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    const x = Array.isArray(a) ? a : [], y = Array.isArray(b) ? b : [];
    return Array.from({ length: Math.max(x.length, y.length) }, (_, i) => combine(x[i], y[i], sign));
  }
  if ((a && typeof a === 'object') || (b && typeof b === 'object')) {
    const x = (a && typeof a === 'object' ? a : {}) as Record<string, Tree>, y = (b && typeof b === 'object' ? b : {}) as Record<string, Tree>;
    return Object.fromEntries([...new Set([...Object.keys(x), ...Object.keys(y)])].map(k => [k, combine(x[k], y[k], sign)]));
  }
  return a ?? b;
}
/** Add (sign 1) or subtract (sign -1) running totals; every field of SessionTracking is a count or a sum. */
function combineTracking(a: SessionTracking | null, b: SessionTracking | null, sign: 1 | -1): SessionTracking | null {
  if (!a && !b) return null;
  const out = combine(a as unknown as Tree, b as unknown as Tree, sign) as unknown as SessionTracking;
  return { ...out, version: 1, trackedMs: Math.round(out.trackedMs) };
}
