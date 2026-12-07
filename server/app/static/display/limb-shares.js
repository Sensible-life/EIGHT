// Which share of the movement each limb had, as the 8's colors and the character's tilt read it (no imports: node
// tests load this alone). A saved timeline, the latest take or the project's recordings win over the live dancer.
const LIMBS = ['arm_l', 'arm_r', 'leg_l', 'leg_r'];

/** {arm_l, arm_r, leg_l, leg_r} or null. `w` mixes the last 4 s (limbsNow, 1) with the last 30 s (limbs, 0). */
export function limbShares(data, w) {
  if (!data) return null;
  if (Object.hasOwn(data, 'timelineUsage')) return data.timelineUsage?.shares ?? null;
  if (Object.hasOwn(data, 'latestTakeUsage')) return data.latestTakeUsage?.shares ?? null;
  if (Object.hasOwn(data, 'projectRecordedUsage')) return data.projectRecordedUsage ?? null;
  const b = data.body;
  if (b?.limbs)
    return b.limbsNow ? Object.fromEntries(LIMBS.map((l) => [l, (1 - w) * b.limbs[l] + w * b.limbsNow[l]])) : b.limbs; // the last 30 s alone after a still 8-count
  if (b) return { arm_l: b.upper / 2, arm_r: b.upper / 2, leg_l: b.lower / 2, leg_r: b.lower / 2 }; // an older phone
  return null;
}
