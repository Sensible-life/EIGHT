import { $, design } from './dom.js';
import { limbShares } from './limb-shares.js';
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
/** --eight-now: how much the last 4 s count against the last 30 s (0–1; 0.7 when unset). */
export function eightNow() {
  const raw = design.getPropertyValue('--eight-now').trim();
  return raw === '' ? 0.7 : Math.max(0, Math.min(1, Number(raw) || 0));
}
export function paintEight(data) {
  const recordedMode =
    data && ['timelineUsage', 'latestTakeUsage', 'projectRecordedUsage'].some((k) => Object.hasOwn(data, k));
  const shares = limbShares(data, eightNow());
  for (const limb of LIMB_NAMES) {
    const unseen = recordedMode ? !Number.isFinite(shares?.[limb]) : data?.parts?.[limb]?.kind === null;
    $(`c-${limb}`).style.stopColor = recordedMode && !shares ? 'var(--eight-middle)' : !shares
      ? `var(${limb.startsWith('arm') ? '--eight-used' : '--eight-unused'})` // nobody tracked: the design's look
      : unseen
        ? 'var(--eight-middle)'
        : limbColor(shares[limb]);
  }
}
