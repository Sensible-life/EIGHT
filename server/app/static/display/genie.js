import { numbers } from './dom.js';
import { GENIE_STRIPS, genieQuads, quadMatrix } from './genie-math.js';

const still = matchMedia('(prefers-reduced-motion: reduce)');
const ROOM = 48; // px kept around the strips for the panel's shadow

/** Plays the panel's open/fold motion (genie-math.js): it pours out of its tab, or back into it. For the motion the
 * real panel is hidden and a copy of it per strip (taken when the motion starts) is bent onto the funnel. A press
 * while it moves turns it around from where it is. */
export function createGenie(panel, tab) {
  let layer = null,
    copies = [],
    geo = null,
    p = 1,
    goal = 1,
    ms = 500,
    last = 0,
    raf = 0,
    arrive = null;

  const box = (r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  const clear = () => {
    cancelAnimationFrame(raf);
    layer?.remove();
    layer = null;
    copies = [];
    panel.style.visibility = '';
  };

  function build() {
    const r = panel.getBoundingClientRect(),
      home = panel.offsetParent?.getBoundingClientRect(),
      g = home && r.width && genieQuads(1, box(r), box(tab.getBoundingClientRect()));
    if (!g) return false;
    geo = { panel: box(r), tab: box(tab.getBoundingClientRect()) };
    layer = document.createElement('div');
    layer.className = 'genie';
    layer.setAttribute('aria-hidden', 'true');
    // it ends at the cut: a strip past it is inside the tab
    Object.assign(layer.style, {
      left: `${r.left - home.left - ROOM}px`,
      top: `${r.top - home.top - ROOM}px`,
      width: `${g.cut - r.left + ROOM}px`,
      height: `${r.height + 2 * ROOM}px`,
    });
    const { width, height } = getComputedStyle(panel),
      last = g.strips.length - 1;
    copies = g.strips.map(({ src }, i) => {
      const copy = panel.cloneNode(true);
      for (const el of [copy, ...copy.querySelectorAll('[id]')]) el.removeAttribute('id');
      copy.classList.add('genie-strip');
      // its strip of the panel (a hair wider, so neighbours meet without a crack), with the shadow round the outside
      const right = i === last ? -ROOM : r.width - src[2] - 0.5,
        left = i === 0 ? -ROOM : src[0] - 0.5;
      Object.assign(copy.style, {
        left: `${ROOM}px`,
        top: `${ROOM}px`,
        width,
        height,
        visibility: 'visible',
        clipPath: `inset(${-ROOM}px ${right}px ${-ROOM}px ${left}px)`,
      });
      layer.append(copy);
      return copy;
    });
    panel.after(layer);
    // what cloning leaves out: where the list was scrolled to, and the camera's picture
    const list = panel.querySelector('.panel-list'),
      camera = panel.querySelector('canvas');
    for (const copy of copies) {
      copy.querySelector('.panel-list').scrollTop = list.scrollTop;
      if (camera) copy.querySelector('canvas').getContext('2d').drawImage(camera, 0, 0);
    }
    panel.style.visibility = 'hidden';
    return true;
  }

  function draw() {
    genieQuads(p, geo.panel, geo.tab, GENIE_STRIPS).strips.forEach(({ src, quad }, i) => {
      const local = quad.map(([x, y]) => [x - geo.panel.left, y - geo.panel.top]);
      copies[i].style.transform = `matrix3d(${quadMatrix(src, local).join(',')})`;
    });
  }

  function tick(now) {
    const step = Math.min(64, now - last) / ms; // a slow frame does not make it jump
    last = now;
    p = goal > p ? Math.min(goal, p + step) : Math.max(goal, p - step);
    draw();
    if (p !== goal) {
      raf = requestAnimationFrame(tick);
      return;
    }
    const done = arrive;
    clear();
    done();
  }

  return {
    /** Moves to open (true) or folded; whenAt runs once it gets there (at once if it cannot move: reduced motion,
     *  or nowhere to pour into). Opening: the panel must already be laid out (not display: none). */
    run(open, whenAt) {
      goal = open ? 1 : 0;
      arrive = whenAt;
      if (layer) return; // moving already: it turns around from where it is
      [ms] = numbers('--panel-genie-ms');
      p = open ? 0 : 1;
      if (still.matches || !(ms > 0) || !build()) {
        clear();
        whenAt();
        return;
      }
      draw();
      last = performance.now();
      raf = requestAnimationFrame(tick);
    },
  };
}
