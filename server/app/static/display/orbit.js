import { $, numbers } from './dom.js';

/** The line and the character use the same ellipse in the 1280 × 720 scene. */
export function createOrbit({ onSettled }) {
  const [cx, cy, rx, ry, degrees, period] = numbers('--orbit');
  const tilt = (degrees * Math.PI) / 180;
  const home = numbers('--orbit-home')[0];
  const turn = 2 * Math.PI;
  const speed = turn / period;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const character = $('character');
  const guide = $('guide');
  const stage = $('stage');
  let angle = home,
    talking = false,
    enabled = true,
    disposed = false;
  let frame = null,
    last = 0,
    arrival = null;

  const point = (phase) => {
    const x = rx * Math.cos(phase),
      y = ry * Math.sin(phase);
    return [
      cx + x * Math.cos(tilt) - y * Math.sin(tilt),
      cy + x * Math.sin(tilt) + y * Math.cos(tilt),
    ];
  };
  // Split the original Figma ellipse into its far and near halves, without redrawing it.
  for (const id of ['orbit-back', 'orbit-front']) {
    $(id).querySelector('g').setAttribute('transform', `translate(${cx} ${cy}) rotate(${degrees})`);
  }
  function paint() {
    const [x, y] = point(angle);
    const near = Math.sin(angle) >= 0;
    const scale = stage.clientWidth / 1280;
    character.style.transform = `translate(${x * scale}px, ${y * scale}px) translate(-50%, -100%)`;
    character.classList.toggle('behind', !near);
    character.classList.toggle('hidden', !enabled);
    character.dataset.phase = String(angle);
    // The bubble has its own fixed anchor; the character never carries its DOM.
    const [hx, hy] = point(home);
    guide.style.left = `${(hx / 1280) * 100}%`;
    guide.style.top = `calc(${(hy / 720) * 100}% - (var(--buddy-width) * 132 / 112 + var(--bubble-gap)) * var(--px))`;
  }
  function schedule() {
    if (
      !disposed &&
      !document.hidden &&
      enabled &&
      !calm.matches &&
      frame === null &&
      (!talking || arrival)
    )
      frame = requestAnimationFrame(tick);
  }
  function tick(now) {
    frame = null;
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
    last = now;
    if (arrival) {
      const u = Math.min(1, (now - arrival.at) / arrival.ms);
      // Hermite: keep moving forward, then ease to a stop at the fixed speaking point.
      angle =
        arrival.start +
        (3 * u * u - 2 * u * u * u) * arrival.distance +
        (u * u * u - 2 * u * u + u) * (arrival.ms / 1000) * speed;
      if (u === 1) {
        angle = home;
        arrival = null;
        onSettled();
      }
    } else if (!talking) angle = (angle + dt * speed) % turn;
    paint();
    schedule();
  }
  function settle() {
    cancelAnimationFrame(frame);
    frame = null;
    last = 0;
    arrival = null;
    angle = home;
    paint();
    if (talking) onSettled();
  }
  calm.addEventListener('change', () => {
    if (calm.matches) settle();
    else schedule();
  });
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(frame);
    frame = null;
    last = 0;
    // Do not fast-forward a hidden tab's arrival when the dancer returns.
    if (arrival) arrival.at = performance.now();
    schedule();
  });
  const resize = new ResizeObserver(paint);
  resize.observe(stage);
  addEventListener('pagehide', () => {
    disposed = true;
    cancelAnimationFrame(frame);
    resize.disconnect();
  });
  paint();
  schedule();
  return {
    setTalking(value) {
      if (talking === value) return;
      talking = value;
      if (calm.matches) {
        settle();
        return;
      }
      if (value) {
        const distance = (((home - angle) % turn) + turn) % turn;
        if (distance < 0.01) {
          settle();
          return;
        }
        arrival = {
          start: angle,
          distance,
          at: performance.now(),
          ms: Math.max(250, Math.min(2000, (distance / speed) * 1000)),
        };
      } else arrival = null;
      last = 0;
      schedule();
    },
    setEnabled(value) {
      if (enabled === value) return;
      enabled = value;
      if (!enabled) {
        cancelAnimationFrame(frame);
        frame = null;
      }
      last = 0;
      paint();
      schedule();
    },
  };
}
