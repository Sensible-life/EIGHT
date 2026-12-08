import { $, numbers } from './dom.js';
// The 8's labels (L), as in the Figma Main_explanation: each limb's name on a short line from a dot on the 8, and across
// the line from the name how much that limb was used (the share that paints the 8).
export function createLabels({ getWords, isVisible }) {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  // Positions come from the design values at the top of the style sheet (--label-*), in px of the 1280×720 frame.
  const [ARM_NAME, LEG_NAME] = numbers('--label-name-offset'); // the name's baseline, from its line
  const [ARM_PCT, LEG_PCT] = numbers('--label-pct-offset'); // the share's baseline, from its line (the other side)
  const DOT_SIZE = numbers('--label-dot-size')[0] || 2.5;
  const LABEL = {}; // per limb: its line, its name, and where they go
  for (const [part, spot, offset, pctOffset] of [
    ['arm_l', '--label-arm-l', ARM_NAME, ARM_PCT],
    ['arm_r', '--label-arm-r', ARM_NAME, ARM_PCT],
    ['leg_l', '--label-leg-l', LEG_NAME, LEG_PCT],
    ['leg_r', '--label-leg-r', LEG_NAME, LEG_PCT],
  ]) {
    const [dx, dy, ex, ey] = numbers(spot); // the dot on the 8, then where the line bends
    if (![dx, dy, ex, ey, offset, pctOffset].every(Number.isFinite)) {
      console.warn(`Check ${spot}, --label-name-offset and --label-pct-offset in the design values`);
      continue;
    }
    const side = ex < dx ? -1 : 1; // the side the line runs out to, under the name
    const el = (tag, attrs) => {
      const e = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      return e;
    };
    const text = (cls, y) => el('text', { class: cls, x: ex + 4 * side, y, 'text-anchor': side < 0 ? 'end' : 'start' });
    const group = el('g', { class: 'part' }),
      line = el('polyline', { class: 'leader' }),
      dot = el('circle', { class: 'dot', cx: dx, cy: dy, r: DOT_SIZE }),
      name = text('name', ey + offset),
      pct = text('pct', ey + pctOffset);
    group.append(line, dot, name, pct);
    $('labels').append(group);
    LABEL[part] = { line, name, pct, dot: [dx, dy], elbow: [ex, ey], side };
  }
  let shares = null; // the latest shares, written whenever the labels are shown
  function writeShares() {
    for (const [part, { pct }] of Object.entries(LABEL)) {
      const s = shares?.[part],
        text = Number.isFinite(s) ? `${Math.round(100 * s)}%` : ''; // no value for that limb: nothing
      if (pct.textContent !== text) pct.textContent = text; // untouched text: no re-layout
    }
  }
  /** The share of each limb (0–1; null when nobody is tracked), the same one that paints the 8. */
  function showShares(next) {
    shares = next;
    if (isVisible()) writeShares();
  }
  // The names change only with the language; the underline is as long as the name, so it waits for the font (force).
  function drawLabels(force = false) {
    if (!isVisible()) return; // hidden: nothing to draw (turning them on draws them)
    const { names } = getWords();
    for (const [part, { line, name, dot, elbow, side }] of Object.entries(LABEL)) {
      if (name.textContent === names[part] && !force) continue;
      name.textContent = names[part];
      let width = 0;
      try {
        width = name.getComputedTextLength();
      } catch {}
      if (!width) width = 60; // not laid out yet: the font's arrival draws it again
      const [ex, ey] = elbow;
      line.setAttribute('points', `${ex + side * (width + 8)},${ey} ${ex},${ey} ${dot[0]},${dot[1]}`);
    }
    writeShares();
  }
  return { drawLabels, showShares };
}
