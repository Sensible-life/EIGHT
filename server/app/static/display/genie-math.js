/* The panel's open/fold motion: it pours out of its tab and back in, the way a window comes out of the macOS Dock
 * (the "genie"). For the motion the panel is drawn as GENIE_STRIPS upright strips; each strip is bent onto four
 * corners on a funnel that runs from the panel into the tab, so its outline stays smooth. p is 1 open, 0 folded into
 * the tab; opening is the fold played back. Pure: genie.js draws it. */
export const GENIE_STRIPS = 24;

const clamp01 = (t) => Math.min(1, Math.max(0, t));
const wave = (t) => (1 - Math.cos(Math.PI * t)) / 2; // 0 → 1, soft at both ends

/** Where each strip is drawn at p. panel and tab are screen rects ({ left, top, right, bottom }). Returns
 *  { cut, strips: [{ src: [x0, 0, x1, height] in the panel, quad: [top left, top right, bottom right, bottom left] on
 *  the screen }] }; past cut (the middle of the tab) a strip is inside the tab and not drawn. null when it cannot pour
 *  (no tab, or the tab is not to the right of the panel): the panel then just shows or hides. */
export function genieQuads(p, panel, tab, n = GENIE_STRIPS) {
  if (!tab || !(tab.left > panel.left)) return null;
  const w = panel.right - panel.left,
    h = panel.bottom - panel.top,
    cut = (tab.left + tab.right) / 2,
    c = 1 - clamp01(p),
    neck = wave(clamp01(c / 0.45)), // first the side by the tab narrows to the tab's height
    shift = clamp01((c - 0.2) / 0.8) ** 2 * (cut - panel.left); // then it slides into the tab, faster and faster
  // the funnel's top and bottom at screen x: the panel's height far from the tab, the tab's at the tab
  const edge = (x) => {
    const k = neck * wave(clamp01((x - panel.left) / (tab.left - panel.left)));
    return [panel.top + k * (tab.top - panel.top), panel.bottom + k * (tab.bottom - panel.bottom)];
  };
  const strips = [];
  for (let i = 0; i < n; i++) {
    const x0 = (i * w) / n,
      x1 = ((i + 1) * w) / n,
      X0 = panel.left + x0 + shift,
      X1 = panel.left + x1 + shift,
      [t0, b0] = edge(X0),
      [t1, b1] = edge(X1);
    strips.push({
      src: [x0, 0, x1, h],
      quad: [
        [X0, t0],
        [X1, t1],
        [X1, b1],
        [X0, b0],
      ],
    });
  }
  return { cut, strips };
}

/** The CSS matrix3d (16 numbers, column by column; transform-origin 0 0) that puts the rectangle src
 *  ([x0, y0, x1, y1]) onto quad (top left, top right, bottom right, bottom left): a perspective map, so a strip can
 *  be narrower at one end. */
export function quadMatrix([sx0, sy0, sx1, sy1], [[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  // the unit square onto the quad (Heckbert)
  const dx1 = x1 - x2,
    dx2 = x3 - x2,
    dx3 = x0 - x1 + x2 - x3,
    dy1 = y1 - y2,
    dy2 = y3 - y2,
    dy3 = y0 - y1 + y2 - y3;
  let g = 0,
    h = 0;
  if (Math.abs(dx3) > 1e-12 || Math.abs(dy3) > 1e-12) {
    const den = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / den;
    h = (dx1 * dy3 - dx3 * dy1) / den;
  }
  const a = x1 - x0 + g * x1,
    b = x3 - x0 + h * x3,
    d = y1 - y0 + g * y1,
    e = y3 - y0 + h * y3;
  // after the rectangle onto the unit square: u = (x - sx0) / sw, v = (y - sy0) / sh
  const sw = sx1 - sx0,
    sh = sy1 - sy0;
  const row = (p, q, r) => [p / sw, q / sh, r - (p * sx0) / sw - (q * sy0) / sh];
  const [A, B, C] = row(a, b, x0),
    [D, E, F] = row(d, e, y0),
    [G, H, I] = row(g, h, 1);
  return [A, D, 0, G, B, E, 0, H, 0, 0, 1, 0, C, F, 0, I];
}
