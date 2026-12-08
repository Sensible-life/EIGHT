import { $, design, numbers } from './dom.js';
import { DESIGN_TILT, EFFECT_DEFAULTS, targetTilt, NECK_STIFFNESS, tipStiffness } from './character-math.js';

// The character: a droplet ghost that circles the 8 on two canvases, one behind the 8 (the far half of its orbit) and
// one in front (the near half). Ported from the settled mockup (docs/superpowers/specs/2026-12-07-display-character-panel/
// ghost-style-v12.html). Positions are px of the 1280 × 720 frame; the canvases are the stage's size × devicePixelRatio.
// It rides its orbit's line on the tip of its tail; the orbit tilts toward the limbs used most (character-math.js).

const TURN = Math.PI * 2,
  DEG = Math.PI / 180;

// "잔잔한 웅": a soft push every 3 s, never close to stopping; one lap per --orbit period on average
const SOFT = { dur: 3.0, floor: 0.5, rise: 0.3, decay: 0.35 };
const pushShape = (u, c) =>
  u < c.rise ? c.floor + (1 - c.floor) * (u / c.rise) ** 2 : c.floor + (1 - c.floor) * Math.exp(-(u - c.rise) / c.decay);
let cycMean = 0;
for (let i = 0; i < 200; i++) cycMean += pushShape((i + 0.5) / 200, SOFT) / 200;

// the supplied droplet (viewBox units; 1 unit = 0.5 frame px)
const U = 0.5,
  R0 = 43.8,
  EYE_TO_CENTER = 17.21,
  REST_LEN = 62.71;
const PROFILE = [];
for (let i = 0; i <= 200; i++) {
  const u = i / 200,
    v = 1 - u;
  const x = v ** 3 * 137.6 + 3 * v * v * u * 137.6 + 3 * v * u * u * 117.99 + u ** 3 * 93.8;
  const y = v ** 3 * 45.354 + 3 * v * v * u * 69.544 + 3 * v * u * u * 108.068 + u ** 3 * 108.068;
  PROFILE.push([(y - 45.354) / REST_LEN, (x - 93.8) / R0]);
}
// the droplet's half-width at t (0 = head centre, 1 = bottom). Its bottom is round: near t = 1 the
// width goes like sqrt(1 - t), which is what keeps the outline smooth through the tip
const restWidth = (t) => {
  if (t >= 1) return 0;
  const near = 1 - PROFILE[PROFILE.length - 2][0];
  if (1 - t < near) return PROFILE[PROFILE.length - 2][1] * Math.sqrt((1 - t) / near);
  // the first profile point at or past t (the profile runs down the body, so a binary search finds it)
  let lo = 1,
    hi = PROFILE.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (PROFILE[mid][0] >= t) hi = mid;
    else lo = mid + 1;
  }
  if (lo === PROFILE.length) return 0;
  const [a0, w0] = PROFILE[lo - 1],
    [a1, w1] = PROFILE[lo];
  return w0 + (w1 - w0) * ((t - a0) / Math.max(1e-6, a1 - a0));
};
// the stretched body: full under the head, sweeping down to a narrow neck, ending in a small round cap.
// Every piece meets the next with the same slope, so there is no corner anywhere
const RTIP = 0.26;
// how much of its float takes it off its orbit's line (the rest sways it along the line), so its tail stays on it
const FLOAT_ACROSS = 0.25;
const longWidth = (t, capT) => {
  const tc = 1 - capT;
  if (t >= 1) return 0;
  if (t > tc) {
    const q = (t - tc) / capT;
    return RTIP * Math.sqrt(Math.max(0, 1 - q * q));
  }
  const v = Math.pow(t / tc, 0.85),
    g = (1 - v) * (1 - v) * (1 + 2 * v);
  return RTIP + (1 - RTIP) * g;
};
const smooth = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const wrap = (a) => (((a % TURN) + TURN + Math.PI) % TURN) - Math.PI;
const mix = (a, b, t) =>
  '#' +
  [0, 2, 4]
    .map((i) =>
      Math.round(parseInt(a.substr(i + 1, 2), 16) * (1 - t) + parseInt(b.substr(i + 1, 2), 16) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');

// centripetal Catmull-Rom through every point: one closed curve whose direction never jumps,
// and which cannot form cusps or little loops between points that sit close together. Worked out once per outline as
// Bézier segments, kept as a Path2D in frame px; drawing then only moves and scales it (one fill under a transform).
// The curve is the same at any size, so the scaled path is the curve through the scaled points.
function bezier(pts) {
  const n = pts.length,
    out = new Float64Array(2 + 6 * n);
  out[0] = pts[0][0];
  out[1] = pts[0][1];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n],
      p1 = pts[i],
      p2 = pts[(i + 1) % n],
      p3 = pts[(i + 2) % n];
    const d1 = Math.max(1e-4, Math.sqrt((p1[0] - p0[0]) ** 2 + (p1[1] - p0[1]) ** 2));
    const d2 = Math.max(1e-4, Math.sqrt((p2[0] - p1[0]) ** 2 + (p2[1] - p1[1]) ** 2));
    const d3 = Math.max(1e-4, Math.sqrt((p3[0] - p2[0]) ** 2 + (p3[1] - p2[1]) ** 2));
    const a1 = Math.sqrt(d1),
      a2 = Math.sqrt(d2),
      a3 = Math.sqrt(d3);
    const m1 = 2 * d1 + 3 * a1 * a2 + d2,
      e1 = 3 * a1 * (a1 + a2),
      m2 = 2 * d3 + 3 * a3 * a2 + d2,
      e2 = 3 * a3 * (a3 + a2),
      o = 2 + 6 * i;
    out[o] = (d1 * p2[0] - d2 * p0[0] + m1 * p1[0]) / e1;
    out[o + 1] = (d1 * p2[1] - d2 * p0[1] + m1 * p1[1]) / e1;
    out[o + 2] = (d3 * p1[0] - d2 * p3[0] + m2 * p2[0]) / e2;
    out[o + 3] = (d3 * p1[1] - d2 * p3[1] + m2 * p2[1]) / e2;
    out[o + 4] = p2[0];
    out[o + 5] = p2[1];
  }
  const path = new Path2D();
  path.moveTo(out[0], out[1]);
  for (let o = 2; o < out.length; o += 6) path.bezierCurveTo(out[o], out[o + 1], out[o + 2], out[o + 3], out[o + 4], out[o + 5]);
  path.closePath();
  return path;
}
/** Fills the curve on canvas c, scaled by s around (cx, cy) and moved down by dy (frame px); k = canvas px per frame px.
 * The fill style must be in frame px too. Shadows are not scaled by the transform, so they look as before. */
function fillCurve(c, path, k, cx = 0, cy = 0, s = 1, dy = 0) {
  const sk = s * k;
  c.setTransform(sk, 0, 0, sk, (cx - cx * s) * k, (cy - cy * s + dy) * k);
  c.fill(path);
  c.setTransform(1, 0, 0, 1, 0, 0);
}
// a spring-driven chain of angles: each joint follows the one before it, a little later than the last
function makeChain(n, kFirst, kLast) {
  return {
    a: new Array(n).fill(0),
    v: new Array(n).fill(0),
    k: Array.from({ length: n }, (_, j) => kFirst + ((kLast - kFirst) * j) / Math.max(1, n - 1)),
  };
}
function stepChain(ch, targetOf, dt) {
  for (let j = 0; j < ch.a.length; j++) {
    const target = targetOf(j, j ? ch.a[j - 1] : null),
      k = ch.k[j],
      c = 2 * Math.sqrt(k) * 0.5;
    ch.v[j] += (wrap(target - ch.a[j]) * k - ch.v[j] * c) * dt;
    ch.a[j] += ch.v[j] * dt;
  }
}
// Catmull-Rom through evenly spaced values: a smooth curve through the joint angles
const cr = (vals, u) => {
  const n = vals.length - 1,
    x = Math.max(0, Math.min(n, u * n)),
    i = Math.min(n - 1, Math.floor(x)),
    f = x - i;
  const V = (j) => vals[Math.max(0, Math.min(n, j))],
    p0 = V(i - 1),
    p1 = V(i),
    p2 = V(i + 1),
    p3 = V(i + 2);
  return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
};

const N = 10,
  M = 40,
  CAP = 12,
  K = 120,
  MAX_TURN = 1.3;
const SPARK = ['255,214,247', '226,214,255', '205,222,255', '255,255,255'];
// each sparkle colour's soft glow, drawn once: full at the centre, 45 % at 0.35 of the way out, gone at the edge.
// A sparkle stamps it at its own strength (globalAlpha), which gives the same glow as its own gradient would.
const GLOW = SPARK.map((rgb) => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'),
    r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, `rgba(${rgb},1)`);
  r.addColorStop(0.35, `rgba(${rgb},0.45)`);
  r.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return c;
});
const OFF = { ghost: 'off', comet: 'off', spark: 'off' };
// The part of a canvas something was drawn on (canvas px), so the costly steps (the comet's mask and blur, the
// body's glow) touch only that part instead of the whole screen. The result is the same picture.
const grow = (b, x, y, r = 0) => {
  if (x - r < b[0]) b[0] = x - r;
  if (y - r < b[1]) b[1] = y - r;
  if (x + r > b[2]) b[2] = x + r;
  if (y + r > b[3]) b[3] = y + r;
};
const area = (b, pad, w, h) => {
  const x0 = Math.max(0, Math.floor(b[0] - pad)),
    y0 = Math.max(0, Math.floor(b[1] - pad)),
    x1 = Math.min(w, Math.ceil(b[2] + pad)),
    y1 = Math.min(h, Math.ceil(b[3] + pad));
  return x1 > x0 && y1 > y0 ? [x0, y0, x1 - x0, y1 - y0] : null;
};

/** The character on the 8's orbit. setTalking(true) brings it to the speaking spot (--orbit-home) and calls
 * onSettled() there; setShares tilts the orbit toward the limbs used most; setEffects picks where its afterimage,
 * comet tail and sparkles come out. */
export function createCharacter({ onSettled }) {
  // a design value, or the mockup's own value when it is missing
  const value = (name, fallback) => {
    const raw = design.getPropertyValue(name).trim(),
      v = Number(raw);
    return raw === '' || !Number.isFinite(v) ? fallback : v;
  };
  const [CX, CY, RX, RY, , PERIOD] = numbers('--orbit');
  const HOME = numbers('--orbit-home')[0];
  const SPEED = TURN / PERIOD;
  // (a value missing from display.css keeps the v12 design's motion)
  const stretchGain = value('--character-stretch', 1),
    squashGain = value('--character-squash', 1),
    maxSwing = value('--character-swing', 30),
    headTilt = value('--character-head-tilt', 0),
    tailFollow = value('--character-tail-follow', 0),
    curlGain = value('--character-curl', 1),
    waveGain = value('--character-wave', 1),
    rippleGain = value('--character-ripple', 1),
    trailGain = value('--character-comet-length', 1.2),
    sparkGain = value('--character-sparkles', 1),
    sparkSpeed = value('--character-sparkle-speed', 1),
    sparkLife = value('--character-sparkle-life', 1),
    sparkStars = value('--character-sparkle-stars', 0.3),
    sparkSize = value('--character-sparkle-size', 1),
    ghostLen = value('--character-afterimage-length', 1.2),
    ghostSize = value('--character-afterimage-size', 1);
  const lineColor = design.getPropertyValue('--orbit-line-color').trim() || '#dcd8ff',
    lineWidth = value('--orbit-line-width', 1.4),
    lineNear = value('--orbit-line-near', 0.75),
    lineFar = value('--orbit-line-far', 0.4);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const stage = $('stage'),
    guide = $('guide'),
    cBack = $('character-back'),
    cFront = $('character-front');
  const ctxB = cBack.getContext('2d'),
    ctxF = cFront.getContext('2d');
  const off = document.createElement('canvas'),
    ctxO = off.getContext('2d');
  const trailB = document.createElement('canvas'),
    trailF = document.createElement('canvas');
  const ctxTB = trailB.getContext('2d'),
    ctxTF = trailF.getContext('2d');
  const fx = { ...EFFECT_DEFAULTS };

  let angle = HOME,
    tilt = DESIGN_TILT,
    target = DESIGN_TILT,
    talking = false,
    enabled = true,
    disposed = false,
    arrival = null,
    frame = null,
    cycT = 0,
    bubbleAt = '';
  const body = makeChain(N - 1, NECK_STIFFNESS, tipStiffness(tailFollow));
  const shapeHist = [],
    history = [],
    sparks = [],
    copies = [];
  let trailArea = [null, null], // what the trail canvases (far, near) hold from the last frame
    offArea = null; // the same for the body's own canvas
  let lastTip = null,
    prevHc = null,
    travelled = 0,
    copyTravel = 0;
  let last = 0,
    time = 0,
    wob = 1,
    s = 0,
    sv = 0,
    omega = 1,
    vx = 0,
    px = null,
    lean = 0,
    leanV = 0,
    op = 0.72,
    glow = 0,
    nextBlink = 2;

  const point = (phase, deg) => {
    const t = deg * DEG,
      x = RX * Math.cos(phase),
      y = RY * Math.sin(phase);
    return [CX + x * Math.cos(t) - y * Math.sin(t), CY + x * Math.sin(t) + y * Math.cos(t)];
  };
  // the orbit's direction at a point (unit length, the way the character travels)
  const tangent = (phase, deg) => {
    const t = deg * DEG,
      x = -RX * Math.sin(phase),
      y = RY * Math.cos(phase),
      dx = x * Math.cos(t) - y * Math.sin(t),
      dy = x * Math.sin(t) + y * Math.cos(t),
      n = Math.hypot(dx, dy) || 1;
    return [dx / n, dy / n];
  };
  function sizeCanvas() {
    const r = devicePixelRatio || 1;
    for (const c of [cBack, cFront, off, trailB, trailF]) {
      c.width = Math.round(stage.clientWidth * r);
      c.height = Math.round(stage.clientHeight * r);
    }
    trailArea = [null, null]; // resizing cleared them
    offArea = null;
  }
  function clear() {
    for (const c of [ctxB, ctxF]) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, cBack.width, cBack.height);
    }
  }
  // the 8's own outline (display.html, frame px). The 8 hides what passes behind it, though its colors are laid on
  // a little see-through (--eight-opacity, so they look as in the design): after each frame everything on the back
  // canvas under the 8 is cut away, though not in its two holes, which the far half is seen through
  const eightOutline = $('eight-outline')?.getAttribute('d');
  const EIGHT = eightOutline ? new Path2D(eightOutline) : null;
  function hideBehindEight(k) {
    if (!EIGHT) return;
    ctxB.save();
    ctxB.globalCompositeOperation = 'destination-out';
    ctxB.setTransform(k, 0, 0, k, 0, 0);
    ctxB.fill(EIGHT, 'evenodd');
    ctxB.lineWidth = 1.5; // frame px: the 8's soft edge as well
    ctxB.stroke(EIGHT);
    ctxB.restore();
  }
  // the orbit's line, at its current tilt: the far half (sin < 0) behind the 8, the near half in front. Same
  // parametrisation as point(), so the character runs on it
  function drawOrbit(k) {
    if (!(lineWidth > 0)) return;
    for (const [c, from, alpha] of [
      [ctxB, Math.PI, lineFar],
      [ctxF, 0, lineNear],
    ]) {
      c.save();
      c.globalAlpha = alpha;
      c.strokeStyle = lineColor;
      c.lineWidth = lineWidth * k;
      c.beginPath();
      c.ellipse(CX * k, CY * k, RX * k, RY * k, tilt * DEG, from, from + Math.PI);
      c.stroke();
      c.restore();
    }
  }
  // With reduced motion: one still picture at the speaking spot, no effects, no loop.
  function holdStill() {
    arrival = null;
    angle = HOME;
    tilt = target;
    wob = 0;
    s = sv = lean = leanV = vx = 0;
    px = null;
    body.a.fill(0);
    body.v.fill(0);
    op = 0.96;
    glow = 1;
    history.length = sparks.length = copies.length = shapeHist.length = 0;
    lastTip = prevHc = null;
  }

  function draw(now, still) {
    const dt = still ? 0 : last ? Math.min((now - last) / 1000, 0.04) : 0;
    if (!still) {
      last = now;
      time += dt;
    }
    // canvas px per frame px, from the canvas itself: it stays right even before a resize catches up
    const k = cBack.width / 1280,
      Z = U,
      on = still ? OFF : fx;

    // the tilt holds while it talks, so the bubble stays on its head
    if (!talking && !still) tilt += (target - tilt) * (1 - Math.exp(-dt / 1.2));

    const before = angle;
    if (arrival) {
      const u = Math.min(1, (now - arrival.at) / arrival.ms);
      // Hermite: keep moving forward, then ease to a stop at the fixed speaking point
      angle =
        arrival.start +
        (3 * u * u - 2 * u * u * u) * arrival.distance +
        (u * u * u - 2 * u * u + u) * (arrival.ms / 1000) * SPEED;
      if (u === 1) {
        angle = HOME;
        arrival = null;
        onSettled();
      }
    } else if (!talking && !still) {
      cycT = (cycT + dt) % SOFT.dur;
      angle = (angle + (dt * SPEED * pushShape(cycT / SOFT.dur, SOFT)) / cycMean) % TURN;
    }
    if (dt > 0) omega += (wrap(angle - before) / dt / SPEED - omega) * Math.min(1, dt * 10);

    wob += ((talking ? 0.3 : 1) - wob) * Math.min(1, dt * 2);
    // it rides the orbit on the tip of its tail (Figma: Main_explanation): (ax, ay) is where the tip goes. Its float
    // sways it along the line as much as before, but across the line only a quarter as much, so the tail stays on it
    const [ox, oy] = point(angle, tilt),
      [tx, ty] = tangent(angle, tilt);
    const floatX = wob * (11 * Math.sin(time * 0.73) + 4 * Math.sin(time * 1.9 + 2)),
      floatY =
        wob * (8 * Math.sin(time * 0.95 + 0.4) + 4 * Math.sin(time * 2.6 + 1)) + (still ? 0 : 3 * Math.sin(time * 1.6));
    const along = floatX * tx + floatY * ty,
      acrossLine = (floatY * tx - floatX * ty) * FLOAT_ACROSS;
    const ax = ox + tx * along - ty * acrossLine,
      ay = oy + ty * along + tx * acrossLine;
    // the eye: placed from the tip once the body's shape is known (below)
    let x = ax,
      y = ay;
    const near = Math.sin(angle) >= 0;
    if (px !== null && dt > 0) vx += ((ax - px) / dt - vx) * Math.min(1, dt * 8);
    px = ax;

    // how far into a "웅" it is: 0 between pushes, 1 at the peak (an under-damped spring, so stopping overshoots)
    const want = Math.max(0, Math.min(1, (omega - 0.55) / 0.8));
    sv += ((want - s) * 30 - sv * 5) * dt;
    s += sv * dt;
    s = Math.max(-0.35, Math.min(1.1, s));
    const sc = Math.max(0, Math.min(1, s)),
      squash = Math.min(0, s) * squashGain,
      st = Math.min(1.6, sc * stretchGain);
    shapeHist.push([time, Math.min(1, st)]);
    while (shapeHist.length > 2 && time - shapeHist[1][0] > 0.4) shapeHist.shift();
    // the stretch as it was `delay` seconds ago: the tail takes on a new shape a moment after the head
    const stretchAgo = (delay) => {
      const at = time - delay;
      for (let i = shapeHist.length - 1; i > 0; i--)
        if (shapeHist[i - 1][0] <= at) {
          const [t0, v0] = shapeHist[i - 1],
            [t1, v1] = shapeHist[i];
          return v0 + (v1 - v0) * ((at - t0) / Math.max(1e-6, t1 - t0));
        }
      return shapeHist[0][1];
    };

    // the head stays facing the viewer, tipping into the direction of travel, and takes --character-head-tilt of the
    // body's swing too (the swing then starts from the head, not below it), so head and tail lean as one piece
    const side = Math.max(-1, Math.min(1, vx / 220));
    const swing = -side * maxSwing * DEG * (0.3 + 0.7 * sc);
    leanV += ((-side * (10 + 14 * sc) * DEG + headTilt * swing - lean) * 60 - leanV * 11) * dt;
    lean += leanV * dt;
    const Th = [Math.sin(lean), Math.cos(lean)],
      A = [Th[1], -Th[0]];

    const across = (1 - 0.05 * sc - 0.12 * st) * (1 - squash * 0.45);
    const front = (1 + 0.1 * st) * (1 + squash * 0.3);
    const faceLong = (1 + 0.2 * st) * (1 + squash * 0.35);
    const R = R0 * Z;
    const L = REST_LEN * Z * (1 + 0.1 * sc + 1.1 * st) * (1 + squash * 0.5);
    const hc = [x + Th[0] * EYE_TO_CENTER * Z * faceLong, y + Th[1] * EYE_TO_CENTER * Z * faceLong];

    // ---- the body's bend: a chain of joints. The base streams back against the travel; each joint
    // follows the one before it a little later, with a gentle bow and a small swimming wave in a push ----
    const bowDir = side === 0 ? 0 : -Math.sign(side);
    stepChain(
      body,
      (j, prev) => {
        const t = j / (N - 2);
        const wave = waveGain * (0.025 + 0.08 * sc) * Math.sin(time * 4.2 - j * 0.75) * t;
        const bow = curlGain * bowDir * Math.abs(side) * (0.02 + 0.045 * sc) * (0.4 + t);
        return j === 0 ? lean + (1 - headTilt) * swing + wave : prev + bow + wave * 0.5;
      },
      dt,
    );

    // half-width along the body (px), including the stretch arriving late toward the tail
    const capT = Math.min(0.45, (RTIP * R * across) / Math.max(1, L));
    // the late-arriving stretch, read at five points down the body and joined by a smooth curve
    // (reading it frame by frame would put tiny corners into the edge)
    const lateStretch = [0, 0.25, 0.5, 0.75, 1].map((u) => stretchAgo(0.16 * u));
    const widthAt = (t) => {
      const m = Math.max(0, Math.min(1, cr(lateStretch, t)));
      return R * across * ((1 - m) * restWidth(t) + m * longWidth(t, capT));
    };
    // the hem ripples a little: a small wave running down each edge, as a share of the width
    const ripple = (t, sgn) =>
      rippleGain * (0.02 + 0.045 * sc) * smooth(0.3, 1, t) * Math.sin(time * 6.5 - t * 9 + sgn * 1.3);

    // ---- the spine: walk from the head centre, turning by the joints' angles. The heading never jumps,
    // the body never turns tighter than its own width (so the inner edge never folds or overlaps),
    // and it never turns back on itself ----
    const heads = [];
    for (const a of body.a) {
      const ref = heads.length ? heads[heads.length - 1] : lean;
      heads.push(ref + wrap(a - ref));
    }
    const ds = L / K;
    const bend = [],
      wide = [];
    for (let i = 0; i <= K; i++) {
      // the turn from the head's tilt to the body's angle is spread over the upper half of the body,
      // so the neck never has to bend sharply and the whole body curves like a comma
      const t = i / K,
        ease = smooth(0, 0.5, t);
      bend.push(MAX_TURN * Math.tanh((ease * (cr(heads, t) - lean)) / MAX_TURN));
      wide.push(widthAt(i / K) * 1.15);
    }
    // how tightly the body may bend at each point is set by the widest part within about a head's
    // radius, not just the width right there: a round end bent too tightly gets a corner. If any point
    // would bend too tightly, the whole bend is scaled down together, so the curve stays smooth
    const win = Math.max(1, Math.round((0.8 * R * across) / ds));
    let worst = 0;
    const widest = []; // indices into wide, their widths falling: the window's widest is at widest[first]
    let first = 0,
      added = 0;
    for (let i = 1; i <= K; i++) {
      for (const hi = Math.min(K, i + win); added <= hi; added++) {
        while (widest.length > first && wide[widest[widest.length - 1]] <= wide[added]) widest.pop();
        widest.push(added);
      }
      while (widest[first] < i - win) first++;
      const w = Math.max(0.5, wide[widest[first]]);
      worst = Math.max(worst, (Math.abs(bend[i] - bend[i - 1]) / ds) * w);
    }
    const f = Math.min(1, 0.45 / Math.max(1e-6, worst));
    const pos = [hc.slice()],
      psi = [lean];
    for (let i = 1; i <= K; i++) {
      const a = lean + f * bend[i],
        prev = psi[i - 1];
      psi.push(a);
      const p = pos[i - 1],
        mid = (a + prev) / 2;
      pos.push([p[0] + Math.sin(mid) * ds, p[1] + Math.cos(mid) * ds]);
    }
    // the body hangs from the head: move all of it so the tip of the tail is on the line
    const shiftX = ax - pos[K][0],
      shiftY = ay - pos[K][1];
    for (const p of pos) {
      p[0] += shiftX;
      p[1] += shiftY;
    }
    hc[0] += shiftX;
    hc[1] += shiftY;
    x += shiftX;
    y += shiftY;
    const spineAt = (t) => {
      const f = t * K,
        i = Math.min(K - 1, Math.floor(f)),
        g = f - i;
      return {
        p: [pos[i][0] + (pos[i + 1][0] - pos[i][0]) * g, pos[i][1] + (pos[i + 1][1] - pos[i][1]) * g],
        a: psi[i] + (psi[i + 1] - psi[i]) * g,
      };
    };

    // ---- the outline, point by point: over the head, down one side, round the tail's tip, up the other side.
    // Samples crowd toward the tip so its round end is drawn smoothly ----
    const outline = [];
    const Rf = R * front,
      w0 = widthAt(0);
    outline.push([hc[0] - Th[0] * Rf, hc[1] - Th[1] * Rf]);
    for (let q = 1; q < CAP; q++) {
      const a = ((q / CAP) * Math.PI) / 2;
      outline.push([
        hc[0] - Th[0] * Rf * Math.cos(a) - A[0] * w0 * Math.sin(a),
        hc[1] - Th[1] * Rf * Math.cos(a) - A[1] * w0 * Math.sin(a),
      ]);
    }
    const samples = [];
    for (let j = 0; j < M; j++) {
      const t = Math.sin(((j / (M - 1)) * Math.PI) / 2),
        { p, a } = spineAt(t);
      samples.push({ t, p, n: [Math.cos(a), -Math.sin(a)], w: widthAt(t) });
    }
    const sideAt = (sgn, sm) => {
      const w = sm.w * (1 + ripple(sm.t, sgn));
      return [sm.p[0] - sgn * sm.n[0] * w, sm.p[1] - sgn * sm.n[1] * w];
    };
    for (let j = 0; j < M - 1; j++) outline.push(sideAt(1, samples[j]));
    const tipS = samples[M - 1],
      tip = tipS.p;
    outline.push(tip.slice());
    for (let j = M - 2; j >= 0; j--) outline.push(sideAt(-1, samples[j]));
    for (let q = CAP - 1; q >= 1; q--) {
      const a = ((q / CAP) * Math.PI) / 2;
      outline.push([
        hc[0] - Th[0] * Rf * Math.cos(a) + A[0] * w0 * Math.sin(a),
        hc[1] - Th[1] * Rf * Math.cos(a) + A[1] * w0 * Math.sin(a),
      ]);
    }

    // ---- where things come out. 직전 자리 (prev): from the ghost's whole silhouette, left where it was.
    // 꼬리 (tail): from the round end of the tail (a circle of the tip's radius just inside the tip) ----
    const tipDir = [Math.sin(psi[K]), Math.cos(psi[K])],
      tipR = RTIP * R * across;
    const capC = [tip[0] - tipDir[0] * tipR, tip[1] - tipDir[1] * tipR];
    const seg = bezier(outline),
      box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [qx, qy] of outline) grow(box, qx, qy);
    // the outline's points are not changed after this, so the history keeps them as they are
    if (!still) history.push({ t: time, outline, seg, box, hc: hc.slice(), tip: tip.slice(), capC, tipR, near });
    while (history.length > 2 && time - history[1].t > 2.8) history.shift();
    const movedTip = lastTip ? Math.hypot(tip[0] - lastTip[0], tip[1] - lastTip[1]) : 0;
    const movedBody = prevHc ? Math.hypot(hc[0] - prevHc[0], hc[1] - prevHc[1]) : 0;

    // afterimages from the tail: small copies of the ghost come out of the tail's round end, then stay
    // where they were left, shrinking and fading
    if (on.ghost === 'tail') {
      copyTravel += movedTip;
      const S0 = 0.32 * ghostSize,
        gap = Math.max(3 * Z, 0.55 * S0 * (Rf + L));
      if (copyTravel >= gap) {
        copyTravel = 0;
        const nose = outline[0];
        const pts = outline.map(([qx, qy]) => [capC[0] + (qx - nose[0]) * S0, capC[1] + (qy - nose[1]) * S0]);
        const c = pts.reduce((acc, p2) => [acc[0] + p2[0] / pts.length, acc[1] + p2[1] / pts.length], [0, 0]);
        copies.push({ seg: bezier(pts), c, life: 0, max: 0.25 + 0.45 * ghostLen, near, a: 0.65 + 0.35 * sc });
        if (copies.length > 40) copies.shift();
      }
    }

    // fairy dust: glittering specks scatter as the ghost travels, drift apart, twinkle and fade.
    // More of them in a push; none when the ghost holds still
    if (on.spark !== 'off' && dt > 0 && lastTip) {
      const fromTail = on.spark === 'tail';
      travelled += (fromTail ? movedTip : movedBody * 1.6) * sparkGain * (0.6 + 0.8 * sc);
      const tv = [(tip[0] - lastTip[0]) / dt, (tip[1] - lastTip[1]) / dt];
      let was = history[history.length - 1];
      for (let q = history.length - 1; q >= 0; q--)
        if (time - history[q].t >= 0.08) {
          was = history[q];
          break;
        }
      while (travelled >= 3.2 * Z) {
        travelled -= 3.2 * Z;
        const dir = Math.random() * TURN;
        let sx, sy, vx0, vy0;
        if (fromTail) {
          const at = Math.random() * TURN,
            rr = tipR * Math.sqrt(Math.random()),
            speed = (8 + 26 * Math.random()) * Z * 2 * sparkSpeed;
          sx = capC[0] + Math.cos(at) * rr;
          sy = capC[1] + Math.sin(at) * rr;
          vx0 = tv[0] * 0.15 + Math.cos(dir) * speed + tipDir[0] * 20 * Z * sparkSpeed;
          vy0 = tv[1] * 0.15 + Math.sin(dir) * speed + tipDir[1] * 20 * Z * sparkSpeed;
        } else {
          // a random point inside the silhouette from a moment ago
          const o = was.outline[Math.floor(Math.random() * was.outline.length)],
            f2 = Math.sqrt(Math.random()) * 0.95,
            speed = (4 + 14 * Math.random()) * Z * 2 * sparkSpeed;
          sx = was.hc[0] + (o[0] - was.hc[0]) * f2;
          sy = was.hc[1] + (o[1] - was.hc[1]) * f2;
          vx0 = Math.cos(dir) * speed;
          vy0 = Math.sin(dir) * speed;
        }
        sparks.push({
          x: sx,
          y: sy,
          vx: vx0,
          vy: vy0,
          life: 0,
          max: (0.45 + Math.random() * 0.7) * sparkLife,
          size: (0.5 + Math.random() * 1.1) * Z * 2.2 * sparkSize,
          star: Math.random() < sparkStars,
          tw: 8 + Math.random() * 10,
          ph: Math.random() * TURN,
          hue: Math.floor(Math.random() * 4),
          near,
        });
      }
      if (sparks.length > 260) sparks.splice(0, sparks.length - 260);
    }
    lastTip = tip.slice();
    prevHc = hc.slice();

    // ---- draw ----
    const wave = (Math.sin(time * 1.3) + Math.sin(time * 2.1 + 1.3) * 0.6) / 1.6;
    const settled = talking && !arrival;
    if (!still) {
      op += ((settled ? 0.96 + wave * 0.02 : 0.74 + wave * 0.12) - op) * Math.min(1, dt * 3);
      glow += ((settled ? 1 : 0) - glow) * Math.min(1, dt * 3);
    }
    clear();
    drawOrbit(k);

    // the comet trail: the shape swept over the last moment by the whole ghost (prev) or by the tail's
    // round end (tail), laid down as one solid shape. It starts at the ghost, so it never comes away from it
    // however fast it goes; it narrows and fades toward the far end
    const span = 0.6 * trailGain;
    const recent = on.comet === 'off' ? [] : history.filter((h) => time - h.t <= span);
    if (recent.length > 1) {
      const fromTail = on.comet === 'tail';
      // the far and near sides are kept apart (each on its own canvas, each with its own drawn part); a side with
      // nothing on it this frame is skipped
      const sides = [
        { ctx: ctxTB, cv: trailB, dst: ctxB, drawn: [Infinity, Infinity, -Infinity, -Infinity], used: false },
        { ctx: ctxTF, cv: trailF, dst: ctxF, drawn: [Infinity, Infinity, -Infinity, -Infinity], used: false },
      ];
      sides.forEach((side, i) => {
        side.ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (trailArea[i]) side.ctx.clearRect(...trailArea[i]);
      });
      const every = fromTail ? 1 : Math.max(1, Math.ceil(recent.length / 48));
      for (let i = 0; i < recent.length; i += every) {
        const h = recent[i],
          f2 = (time - h.t) / span,
          size = 1 - 0.72 * Math.pow(f2, 0.85);
        const side = sides[h.near ? 1 : 0],
          c = side.ctx;
        side.used = true;
        c.fillStyle = mix('#DCD2FF', '#F6CBF3', Math.min(1, f2 * 1.3));
        if (fromTail) {
          c.beginPath();
          c.arc(h.capC[0] * k, h.capC[1] * k, h.tipR * 1.1 * size * k, 0, TURN);
          c.fill();
          grow(side.drawn, h.capC[0] * k, h.capC[1] * k, h.tipR * 1.1 * size * k);
        } else {
          // it narrows onto the line: toward where the tip of the tail was
          const [x0, y0, x1, y1] = h.box,
            [cx, cy] = h.tip;
          grow(side.drawn, (cx + (x0 - cx) * size) * k, (cy + (y0 - cy) * size) * k);
          grow(side.drawn, (cx + (x1 - cx) * size) * k, (cy + (y1 - cy) * size) * k);
          fillCurve(c, h.seg, k, cx, cy, size);
        }
      }
      // the curve can bow a little past its points, and the blur spreads about three times its radius
      const blur = 0.7 * k;
      // fade along the trail: strongest at the ghost, gone at the far end
      const from = fromTail ? capC : tip,
        far = fromTail ? recent[0].capC : recent[0].tip,
        fade = Math.hypot(far[0] - from[0], far[1] - from[1]) > 1;
      sides.forEach((side, i) => {
        trailArea[i] = side.used ? area(side.drawn, 3 * blur + 6, side.cv.width, side.cv.height) : null;
        const at = trailArea[i];
        if (!at) return;
        const c = side.ctx;
        if (fade) {
          const g = c.createLinearGradient(from[0] * k, from[1] * k, far[0] * k, far[1] * k);
          g.addColorStop(0, 'rgba(0,0,0,1)');
          g.addColorStop(0.5, 'rgba(0,0,0,.6)');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          c.globalCompositeOperation = 'destination-in';
          c.fillStyle = g;
          c.fillRect(...at);
          c.globalCompositeOperation = 'source-over';
        }
        side.dst.save();
        side.dst.globalAlpha = op * (fromTail ? 0.8 : 0.62);
        side.dst.filter = `blur(${blur.toFixed(2)}px)`;
        side.dst.drawImage(side.cv, ...at, ...at);
        side.dst.restore();
      });
    }

    // afterimages, prev: the ghost's silhouette as it was a moment ago, left where it was. Older copies
    // are smaller and fainter (all of them --character-afterimage-size of that), shrinking onto the line toward where
    // the tip of the tail was; copies still close to the ghost are hidden, so they gather into it when it stops
    // as many copies as the length allows at the v12 spacing (9 for 1.2), so a shorter one leaves fewer, not crowded
    const COPIES = Math.max(1, Math.round(ghostLen * 7.5));
    for (let i = COPIES - 1; i >= 0 && on.ghost === 'prev'; i--) {
      const age = 0.12 + ((i + 1) / COPIES) * ghostLen;
      let h = null;
      for (let q = history.length - 1; q >= 0; q--)
        if (time - history[q].t >= age) {
          h = history[q];
          break;
        }
      if (!h) continue;
      const f2 = (i + 1) / COPIES,
        size = (1 - 0.8 * f2) * ghostSize;
      const dist = Math.hypot(h.hc[0] - hc[0], h.hc[1] - hc[1]);
      const alpha = op * 0.34 * Math.pow(1 - f2 + 0.1, 1.3) * smooth(R * 0.5, R * 2.2, dist);
      if (alpha < 0.01) continue;
      const c = h.near ? ctxF : ctxB;
      c.save();
      c.globalAlpha = alpha;
      c.fillStyle = i < COPIES / 2 ? '#D9D0FF' : '#F1D3F4';
      c.shadowColor = 'rgba(233,228,255,.6)';
      c.shadowBlur = 8 * size * k;
      fillCurve(c, h.seg, k, h.tip[0], h.tip[1], size);
      c.restore();
    }
    // afterimages, tail: the small copies that came out of the tail
    for (let i = copies.length - 1; i >= 0; i--) {
      const cp = copies[i];
      cp.life += dt;
      const f2 = cp.life / cp.max;
      if (f2 >= 1) {
        copies.splice(i, 1);
        continue;
      }
      const g = Math.pow(1 - f2, 0.8),
        drift = -6 * Z * cp.life;
      const c = cp.near ? ctxF : ctxB;
      c.save();
      c.globalAlpha = op * cp.a * 0.45 * Math.pow(1 - f2, 1.3);
      c.fillStyle = f2 < 0.4 ? '#F6CBF3' : '#DCD2FF';
      c.shadowColor = 'rgba(233,228,255,.5)';
      c.shadowBlur = 4 * k;
      fillCurve(c, cp.seg, k, cp.c[0], cp.c[1], g, drift);
      c.restore();
    }
    for (const dst of [ctxB, ctxF]) {
      // nothing of the afterimages shows through the ghost's own body
      dst.save();
      dst.globalCompositeOperation = 'destination-out';
      fillCurve(dst, seg, k);
      dst.restore();
    }

    // the whole ghost is drawn solid on its own layer, then laid down at the ghost's opacity with its glow
    ctxO.setTransform(1, 0, 0, 1, 0, 0);
    if (offArea) ctxO.clearRect(...offArea);
    offArea = area(box.map((v) => v * k), 6, off.width, off.height);
    const top = outline[0];
    // in frame px: the body is filled under the frame-to-canvas transform
    const grad = ctxO.createLinearGradient(top[0] - A[0] * R * 0.8, top[1] - A[1] * R * 0.8, tip[0], tip[1]);
    grad.addColorStop(0, '#DCCBFF');
    grad.addColorStop(0.5, '#BFD1FF');
    grad.addColorStop(1, '#FFBDF3');
    ctxO.fillStyle = grad;
    fillCurve(ctxO, seg, k);

    if (time > nextBlink + 0.14) nextBlink = time + 2.5 + Math.random() * 3.5;
    const blink = !still && time > nextBlink ? 0.1 : 1;
    const fp = (dx, dy) => [
      (x + A[0] * dx * Z * across + Th[0] * dy * Z * faceLong) * k,
      (y + A[1] * dx * Z * across + Th[1] * dy * Z * faceLong) * k,
    ];
    ctxO.fillStyle = '#fff';
    for (const dx of [-15.13, 15.13]) {
      const [X, Y] = fp(dx, 0);
      ctxO.beginPath();
      ctxO.ellipse(X, Y, 3.96 * Z * across * k, 4.68 * Z * faceLong * blink * k, -lean, 0, TURN);
      ctxO.fill();
    }
    ctxO.strokeStyle = '#fff';
    ctxO.lineWidth = Math.max(1, 0.6 * Z * k);
    ctxO.lineCap = 'round';
    const [m1x, m1y] = fp(-6.85, 14.05),
      [mcx, mcy] = fp(0, 21.3),
      [m2x, m2y] = fp(6.85, 14.05);
    ctxO.beginPath();
    ctxO.moveTo(m1x, m1y);
    ctxO.quadraticCurveTo(mcx, mcy, m2x, m2y);
    ctxO.stroke();

    const c = near ? ctxF : ctxB;
    c.save();
    c.globalAlpha = op;
    c.shadowColor = `rgba(233,228,255,${(0.5 + wave * 0.12 + glow * 0.3).toFixed(2)})`;
    c.shadowBlur = (7 + wave * 2 + glow * 7) * k;
    c.shadowOffsetY = 2.3 * k;
    if (offArea) c.drawImage(off, ...offArea, ...offArea); // its glow still spreads past this part
    c.restore();

    // fairy dust, drawn over everything on its layer: soft glowing specks, some with a four-pointed glint
    for (const c2 of [ctxB, ctxF]) {
      c2.save();
      c2.globalCompositeOperation = 'lighter';
      c2.lineCap = 'round';
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.life += dt;
      const f2 = p.life / p.max;
      if (f2 >= 1) {
        sparks.splice(i, 1);
        continue;
      }
      const damp = Math.exp(-dt * 2.2);
      p.vx *= damp;
      p.vy = p.vy * damp - 8 * Z * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const twinkle = 0.55 + 0.45 * Math.sin(p.life * p.tw + p.ph);
      const a = op * Math.pow(1 - f2, 1.1) * Math.min(1, p.life / 0.06) * twinkle;
      if (a < 0.02) continue;
      const sc2 = p.near ? ctxF : ctxB,
        X = p.x * k,
        Y = p.y * k,
        rad = p.size * (1 - 0.5 * f2) * k;
      sc2.globalAlpha = a;
      sc2.drawImage(GLOW[p.hue], X - rad * 3, Y - rad * 3, rad * 6, rad * 6);
      if (p.star) {
        const arm = rad * 3.2 * twinkle;
        sc2.globalAlpha = 1;
        sc2.strokeStyle = `rgba(255,255,255,${(a * 0.9).toFixed(3)})`;
        sc2.lineWidth = Math.max(0.6, rad * 0.35);
        sc2.beginPath();
        sc2.moveTo(X - arm, Y);
        sc2.lineTo(X + arm, Y);
        sc2.moveTo(X, Y - arm);
        sc2.lineTo(X, Y + arm);
        sc2.stroke();
      }
    }
    for (const c2 of [ctxB, ctxF]) c2.restore();
    hideBehindEight(k);

    // the bubble sits on the head at the speaking spot (as a share of the frame, so it scales with the stage). There
    // the ghost stands still and upright on the tip of its tail, so its head's top is its whole height above the line
    const [bx, by] = point(HOME, tilt);
    const at = `${((bx / 1280) * 100).toFixed(2)}|${(((by - (REST_LEN + R0) * U) / 720) * 100).toFixed(2)}`;
    if (at !== bubbleAt) {
      bubbleAt = at;
      const [left, topPct] = at.split('|');
      guide.style.left = `${left}%`;
      guide.style.top = `calc(${topPct}% - var(--bubble-gap) * var(--px))`;
    }
  }

  function schedule() {
    if (!disposed && !document.hidden && enabled && !calm.matches && frame === null) frame = requestAnimationFrame(tick);
  }
  function tick(now) {
    frame = null;
    draw(now, false);
    schedule();
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = null;
    last = 0;
  }
  function drawStill() {
    holdStill();
    if (enabled && !disposed) draw(performance.now(), true);
  }
  function settleCalm() {
    stop();
    drawStill();
    if (talking) onSettled();
  }
  calm.addEventListener('change', () => {
    if (calm.matches) settleCalm();
    else {
      op = 0.72;
      glow = 0;
      wob = 1;
      schedule();
    }
  });
  document.addEventListener('visibilitychange', () => {
    stop();
    // a hidden tab does not fast-forward: an arrival carries on from where the character is
    if (arrival) begin();
    schedule();
  });
  const resize = new ResizeObserver(() => {
    sizeCanvas();
    if (calm.matches) drawStill();
  });
  resize.observe(stage);
  // Moving the window to a screen with other scaling changes the pixel ratio but not the stage's size.
  let ratio = null;
  function watchRatio() {
    ratio?.removeEventListener('change', onRatio);
    ratio = matchMedia(`(resolution: ${devicePixelRatio || 1}dppx)`);
    ratio.addEventListener('change', onRatio);
  }
  function onRatio() {
    sizeCanvas();
    if (calm.matches) drawStill();
    watchRatio();
  }
  watchRatio();
  addEventListener('pagehide', () => {
    disposed = true;
    stop();
    resize.disconnect();
    ratio?.removeEventListener('change', onRatio);
  });
  function begin() {
    const distance = (((HOME - angle) % TURN) + TURN) % TURN;
    if (distance < 0.01) {
      angle = HOME;
      arrival = null;
      onSettled();
      return;
    }
    arrival = {
      start: angle,
      distance,
      at: performance.now(),
      ms: Math.max(250, Math.min(2000, (distance / SPEED) * 1000)),
    };
  }

  sizeCanvas();
  if (calm.matches) drawStill();
  else schedule();
  return {
    setTalking(value) {
      if (talking === value) return;
      talking = value;
      if (calm.matches) {
        if (value) onSettled();
        return;
      }
      if (value) begin();
      else {
        arrival = null;
        cycT = 0;
      }
      schedule();
    },
    setEnabled(value) {
      if (enabled === value) return;
      enabled = value;
      if (!enabled) {
        stop();
        clear();
        return;
      }
      if (calm.matches) drawStill();
      else schedule();
    },
    setShares(shares) {
      target = targetTilt(shares);
      // with reduced motion the still picture moves only for a clear change, not with every small drift
      if (calm.matches && Math.abs(target - tilt) > 3) drawStill();
    },
    setEffects(next) {
      Object.assign(fx, EFFECT_DEFAULTS, next);
    },
  };
}
