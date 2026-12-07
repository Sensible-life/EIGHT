// The character's numbers that are not drawing (no imports: node tests load this alone).

/** The 8's tilt in the design (degrees), used until someone has moved. */
export const DESIGN_TILT = -18.18;
/** The furthest the orbit tilts (degrees). */
export const MAX_TILT = 30;

const share = (v) => (Number.isFinite(v) ? v : 0.25); // a limb never seen counts as an even share

/** The orbit tilts toward the limbs used most: the dancer's right arm with the left leg (one diagonal of the 8)
 * against the left arm with the right leg. A difference of 0.4 or more is the full tilt. */
export function targetTilt(shares) {
  if (!shares) return DESIGN_TILT;
  const d = share(shares.arm_r) + share(shares.leg_l) - (share(shares.arm_l) + share(shares.leg_r));
  return -MAX_TILT * Math.max(-1, Math.min(1, d / 0.4));
}

/** Each effect draws at the last spot the character left ('prev'), along its tail ('tail'), or not at all ('off').
 * Sparkles start around the body: from the tail's tip they looked like a lit fuse. */
export const EFFECT_DEFAULTS = { ghost: 'prev', comet: 'prev', spark: 'prev' };
const ORDER = ['prev', 'tail', 'off'];

/** The body's joints stiffen from the neck (140) to the tail's tip: 30 when the tip follows loosely (0), as firm as
 * the neck when it follows fully (1), so the tail moves with the head as one piece. */
export const NECK_STIFFNESS = 140;
export const tipStiffness = (follow) => 30 + (NECK_STIFFNESS - 30) * Math.max(0, Math.min(1, follow));
export const nextEffect = (at) => ORDER[(ORDER.indexOf(at) + 1) % ORDER.length];

/** The chips' saved choice (localStorage 'eight.fx'); anything unknown falls back to the default. */
export function readEffects(raw) {
  let saved = {};
  try {
    saved = JSON.parse(raw) ?? {};
  } catch {}
  return Object.fromEntries(
    Object.entries(EFFECT_DEFAULTS).map(([k, v]) => [k, ORDER.includes(saved?.[k]) ? saved[k] : v]),
  );
}
