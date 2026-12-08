// The panel's open/fold motion (genie-math.js): the panel pours out of its tab and back in, like a window and the
// macOS Dock. Pure geometry: the strips the panel is cut into, where each one is drawn, and the CSS matrix that bends
// a strip onto its place.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const load = (file) =>
  import(`data:text/javascript;base64,${Buffer.from(fs.readFileSync(`../server/app/static/display/${file}`, 'utf8')).toString('base64')}`);
(async () => {
  const { GENIE_STRIPS, genieQuads, quadMatrix } = await load('genie-math.js');
  const near = (a, b, what, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} ≈ ${b}`);

  // quadMatrix: a rectangle of the panel onto any four corners, as matrix3d's 16 numbers (column by column)
  const apply = (m, x, y) => {
    const w = m[3] * x + m[7] * y + m[15];
    return [(m[0] * x + m[4] * y + m[12]) / w, (m[1] * x + m[5] * y + m[13]) / w];
  };
  const corners = (src) => [
    [src[0], src[1]],
    [src[2], src[1]],
    [src[2], src[3]],
    [src[0], src[3]],
  ];
  for (const [src, quad] of [
    [[0, 0, 16, 618], [[10, 20], [26, 20], [26, 638], [10, 638]]], // moved only
    [[48, 0, 64, 618], [[300, 40], [316, 90], [316, 500], [300, 610]]], // a funnel's narrowing slice
    [[0, 0, 384, 618], [[0, 0], [384, 300], [384, 360], [0, 618]]], // the whole panel onto a strong wedge
  ]) {
    const m = quadMatrix(src, quad);
    assert.equal(m.length, 16);
    corners(src).forEach(([x, y], i) => {
      const [X, Y] = apply(m, x, y);
      near(X, quad[i][0], `x of corner ${i}`);
      near(Y, quad[i][1], `y of corner ${i}`);
    });
    assert.deepEqual([m[2], m[6], m[8], m[9], m[10], m[11], m[14]], [0, 0, 0, 0, 1, 0, 0], 'flat: z untouched');
  }
  const moved = quadMatrix([0, 0, 16, 618], [[10, 20], [26, 20], [26, 638], [10, 638]]);
  near(moved[3], 0, 'a plain move has no perspective');
  near(moved[7], 0, 'a plain move has no perspective');

  // genieQuads: the panel (1280×720 frame) and the "Music layers" tab beside it on the screen edge
  const panel = { left: 855, top: 50, right: 1239, bottom: 668 },
    tab = { left: 1245, top: 254, right: 1280, bottom: 356 },
    H = panel.bottom - panel.top,
    W = panel.right - panel.left;
  assert.equal(GENIE_STRIPS, 24);
  const at = (p) => genieQuads(p, panel, tab);
  const { cut, strips } = at(1);
  near(cut, (tab.left + tab.right) / 2, 'drawn up to the middle of the tab: past it, a strip is inside the tab');
  assert.equal(strips.length, GENIE_STRIPS);

  // open: every strip is drawn where it is, and together they are the whole panel, edge to edge
  strips.forEach(({ src, quad }, i) => {
    near(src[0], (i * W) / GENIE_STRIPS, `strip ${i} starts`);
    near(src[2], ((i + 1) * W) / GENIE_STRIPS, `strip ${i} ends`);
    assert.equal(src[1], 0);
    assert.equal(src[3], H);
    corners([panel.left + src[0], panel.top, panel.left + src[2], panel.bottom]).forEach(([x, y], k) => {
      near(quad[k][0], x, `open: strip ${i} corner ${k} x`);
      near(quad[k][1], y, `open: strip ${i} corner ${k} y`);
    });
  });

  // folded: every strip is past the cut, as short as the tab (poured into it)
  for (const { quad } of at(0).strips)
    for (const [x, y] of quad) {
      assert.ok(x >= cut - 1e-6, `folded: x ${x} past the cut ${cut}`);
      assert.ok(y >= tab.top - 1e-6 && y <= tab.bottom + 1e-6, `folded: y ${y} within the tab`);
    }

  const steps = Array.from({ length: 41 }, (_, i) => 1 - i / 40); // open → folded
  let lastLeft = null;
  for (const p of steps) {
    const s = at(p).strips;
    // no cracks: each strip's right edge is its neighbour's left edge
    for (let i = 0; i + 1 < s.length; i++) {
      assert.deepEqual(s[i].quad[1], s[i + 1].quad[0], `p ${p}: strip ${i} top edge meets the next`);
      assert.deepEqual(s[i].quad[2], s[i + 1].quad[3], `p ${p}: strip ${i} bottom edge meets the next`);
    }
    // a funnel toward the tab: never taller than the panel, and no taller on the side nearer the tab
    let prev = Infinity;
    for (const { quad } of s) {
      for (const [, y] of quad) assert.ok(y >= panel.top - 1e-6 && y <= panel.bottom + 1e-6, `p ${p}: inside the panel's height`);
      const left = quad[3][1] - quad[0][1],
        right = quad[2][1] - quad[1][1];
      assert.ok(right <= left + 1e-6 && left <= prev + 1e-6, `p ${p}: narrows toward the tab`);
      prev = right;
    }
    // it only ever moves toward the tab while folding (so opening is the same motion played back)
    const left = s[0].quad[0][0];
    if (lastLeft !== null) assert.ok(left >= lastLeft - 1e-6, `p ${p}: the far edge moves toward the tab`);
    lastLeft = left;
  }

  // half way: a real funnel. The far edge is still about the panel's height, the strip at the tab is about the tab's
  const mid = at(0.5).strips.filter(({ quad }) => quad[0][0] < cut);
  assert.ok(mid.length > 2 && mid.length < GENIE_STRIPS, 'half way: part of it is already in the tab');
  const far = mid[0].quad,
    nearTab = mid[mid.length - 1].quad;
  assert.ok(far[3][1] - far[0][1] > 0.6 * H, 'half way: the far edge is still tall');
  assert.ok(nearTab[2][1] - nearTab[1][1] < 1.2 * (tab.bottom - tab.top), 'half way: as short as the tab by the tab');

  // a panel already at the tab, or a missing tab: nothing to draw (the panel just shows or hides)
  assert.equal(genieQuads(0.5, panel, { left: 800, top: 254, right: 835, bottom: 356 }), null);
  assert.equal(genieQuads(0.5, panel, null), null);
  console.log('PASS: the panel pours out of its tab and back in: strips without cracks, a funnel, folded inside the tab');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
