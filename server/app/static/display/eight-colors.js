import { $, design } from './dom.js';
const LIMB_NAMES = ['arm_l', 'arm_r', 'leg_l', 'leg_r'];
const rgb = (name) => {
  // a #rgb / #rrggbb design value
  const s = design.getPropertyValue(name).trim().replace('#', ''),
    f = s.length === 3 ? [...s].map((c) => c + c).join('') : s.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16));
};
const mix = (a, b, k) => a.map((x, i) => Math.round(x + (b[i] - x) * k));
function limbColor(share) {
  // an even share of the limbs' movement (25 %) is the middle color
  const full = Number(design.getPropertyValue('--eight-full-at')) || 0.15,
    k = Math.max(0, Math.min(1, 0.5 + (share - 0.25) / (2 * full)));
  return `rgb(${(k < 0.5 ? mix(rgb('--eight-unused'), rgb('--eight-middle'), 2 * k) : mix(rgb('--eight-middle'), rgb('--eight-used'), 2 * k - 1)).join(',')})`;
}
export function paintEight(data) {
  const b = data?.body,
    raw = design.getPropertyValue('--eight-now').trim(),
    w = raw === '' ? 0.7 : Math.max(0, Math.min(1, Number(raw) || 0));
  const blend = (recent, now) =>
    now ? Object.fromEntries(LIMB_NAMES.map((l) => [l, (1 - w) * recent[l] + w * now[l]])) : recent; // the last 4 s, or the last 30 s alone after a still 8-count
  const timelineMode = data && Object.hasOwn(data, 'timelineUsage');
  const takeMode = data && Object.hasOwn(data, 'latestTakeUsage');
  const recordedMode = timelineMode || takeMode || (data && Object.hasOwn(data, 'projectRecordedUsage'));
  const shares = timelineMode ? data.timelineUsage?.shares : takeMode ? data.latestTakeUsage?.shares : recordedMode ? data.projectRecordedUsage : b?.limbs
    ? blend(b.limbs, b.limbsNow)
    : b
      ? { arm_l: b.upper / 2, arm_r: b.upper / 2, leg_l: b.lower / 2, leg_r: b.lower / 2 }
      : null; // an older phone: arms and legs only
  for (const limb of LIMB_NAMES) {
    const unseen = recordedMode ? !Number.isFinite(shares?.[limb]) : data?.parts?.[limb]?.kind === null;
    $(`c-${limb}`).style.stopColor = recordedMode && !shares ? 'var(--eight-middle)' : !shares
      ? `var(${limb.startsWith('arm') ? '--eight-used' : '--eight-unused'})` // nobody tracked: the design's look
      : unseen
        ? 'var(--eight-middle)'
        : limbColor(shares[limb]);
  }
}
