import type { MovementLabel } from './labels';
import type { UsageMessage } from './types';
type Event = { part: string; kind: string; start: number; end: number; size: string | null };
type Sample = { t: number; speed: number; extent: number; upper: number | null };
const round = (n: number) => Math.round(n * 1000) / 1000;
const PARTS = ['arm_l', 'arm_r', 'leg_l', 'leg_r', 'torso'] as const;
/** Estimates based on overlapping label windows; timestamps use the local camera clock. */
export class MovementHistory {
  private samples: Sample[] = [];
  private events: Event[] = [];
  private current: Partial<Record<typeof PARTS[number], Event>> = {};
  private candidate: Partial<Record<typeof PARTS[number], { kind: string; since: number; size: string | null }>> = {};
  private last: number | null = null;
  private bias: { side: string; since: number } | null = null;
  resetContinuity() { this.last = null; this.current = {}; this.candidate = {}; this.bias = null; this.events = []; }
  update(t: number, label: MovementLabel | null, usage: UsageMessage | undefined) {
    if (!label || !Number.isFinite(t)) { this.resetContinuity(); return null; }
    if (this.last !== null && (t <= this.last || t - this.last > 1)) this.resetContinuity();
    const prev = this.samples[this.samples.length - 1];
    const s = usage?.tracking_ok ? usage.segments : null;
    const upper = s ? s.arm_l + s.arm_r + s.torso : 0;
    const lower = s ? s.leg_l + s.leg_r : 0;
    const balance = upper + lower > 0 ? upper / (upper + lower) : null;
    const acceleration = this.last !== null && prev && t > prev.t ? (label.values.speed - prev.speed) / (t - prev.t) : null;
    this.samples.push({ t, speed: label.values.speed, extent: label.values.reach, upper: balance });
    this.samples = this.samples.filter(x => t - x.t <= 120 && t >= x.t);
    const side = balance === null || (balance >= .4 && balance <= .6) ? null : balance > .6 ? 'upper' : 'lower';
    if (!side) this.bias = null;
    else if (this.bias?.side !== side) this.bias = { side, since: t };
    for (const part of PARTS) {
      const p = label.parts[part], kind = p.kind;
      if (!kind) { delete this.current[part]; delete this.candidate[part]; continue; }
      const current = this.current[part];
      if (current?.kind === kind) { current.end = t; delete this.candidate[part]; continue; }
      const candidate = this.candidate[part];
      if (!candidate || candidate.kind !== kind) { this.candidate[part] = { kind, since: t, size: p.size }; continue; }
      if (t - candidate.since < .8) continue;
      const event = { part, kind, start: candidate.since, end: t, size: candidate.size };
      this.events.push(event); this.current[part] = event; delete this.candidate[part];
    }
    this.events = this.events.filter(e => t - e.end <= 120 && t >= e.end).slice(-48);
    const recent = this.samples.filter(x => t - x.t <= 30);
    const prior = this.samples.filter(x => t - x.t > 30);
    const avg = (xs: number[]) => xs.length ? round(xs.reduce((a,b) => a+b, 0) / xs.length) : null;
    const distribution = (items: Sample[], key: 'speed' | 'extent') => {
      const values = items.map(x => x[key]).sort((a,b) => a-b);
      return values.length ? { mean: avg(values), min: round(values[0]), max: round(values[values.length - 1]), p50: round(values[Math.floor((values.length - 1) * .5)]), p90: round(values[Math.floor((values.length - 1) * .9)]) } : null;
    };
    const recentEvents = this.events.filter(e => t - e.start <= 30);
    const transitions = PARTS.flatMap(part => {
      const list = recentEvents.filter(e => e.part === part);
      return list.slice(1).map((event, i) => ({ part, from: list[i].kind, to: event.kind,
        gap: round(Math.max(0, event.start - list[i].end)), at: round(event.start) }));
    }).slice(-16);
    const sequences = PARTS.map(part => {
      const moves = recentEvents.filter(e => e.part === part), names = moves.map(e => e.kind), n = names.length, last = moves[n-1];
      const previousSame = last ? moves.slice(0,-1).filter(e => e.kind === last.kind) : [];
      return { part, repeatedPair: n >= 4 && names[n-1] === names[n-3] && names[n-2] === names[n-4] ? names.slice(-2) : null,
        observation: !last || previousSame.length === 0 ? 'insufficient_or_unseen' : previousSame.some(e => e.size !== null && last.size !== null && e.size !== last.size) ? 'size_variation_candidate' : 'seen' };
    });
    this.last = t;
    return { version: 1, clock: 'webcam_monotonic_seconds', observedAt: round(t),
      balance: { definition: 'arms_and_torso_vs_legs_head_excluded', upper: balance === null ? null : round(balance), lower: balance === null ? null : round(1-balance), bias: side, biasDuration: this.bias ? round(t-this.bias.since) : 0, previousUpper: avg(prior.flatMap(x => x.upper === null ? [] : [x.upper])) },
      motion: { partSpeeds: label.values.partSpeeds, speed: label.values.speed, extent: label.values.reach, travel: label.values.travel, acceleration: acceleration === null ? null : round(acceleration), change: acceleration === null ? null : acceleration > .5 ? 'accelerating_candidate' : acceleration < -.5 ? 'decelerating_candidate' : 'stable_candidate', speedDistribution: distribution(recent, 'speed'), extentDistribution: distribution(recent, 'extent'), previousExtent: distribution(prior, 'extent') },
      transitions,
      events: recentEvents.map(e => ({ ...e, start: round(e.start), end: round(e.end), duration: round(e.end-e.start) })), sequences,
      note: 'Heuristic candidates from overlapping 4-second labels; not verified movement identity.' };
  }
}
