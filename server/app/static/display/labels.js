import { $, numbers } from './dom.js';
export function createLabels({ getWords, isVisible }) {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  // Positions come from the design values at the top of the style sheet (--label-*), in px of the 1280×720 frame.
  const rows = (name, keys) => Object.fromEntries(keys.map((key, i) => [key, numbers(name)[i]]));
  const LIMB_ROWS = ['name', 'kind', 'detail'];
  const GEO = {}; // per part: dot on the 8, elbow of the leader line, side the text grows to, text baselines
  for (const [part, spot, lines] of [
    ['arm_l', '--label-arm-l', rows('--label-rows-arms', LIMB_ROWS)],
    ['arm_r', '--label-arm-r', rows('--label-rows-arms', LIMB_ROWS)],
    ['torso', '--label-torso', rows('--label-rows-torso', [...LIMB_ROWS, 'space', 'lack'])],
    ['leg_l', '--label-leg-l', rows('--label-rows-legs', LIMB_ROWS)],
    ['leg_r', '--label-leg-r', rows('--label-rows-legs', LIMB_ROWS)],
  ]) {
    const [dx, dy, ex, ey] = numbers(spot);
    if (![dx, dy, ex, ey, ...Object.values(lines)].every(Number.isFinite)) {
      console.warn(`Check ${spot} and its --label-rows-* in the design values`);
      continue;
    }
    GEO[part] = { dot: [dx, dy], elbow: [ex, ey], side: ex < dx ? -1 : 1, rows: lines };
  }
  const DOT_SIZE = numbers('--label-dot-size')[0] || 3.5;
  const LABEL = {};
  for (const [name, g] of Object.entries(GEO)) {
    const el = (tag) => document.createElementNS(SVG_NS, tag);
    const group = el('g'),
      line = el('polyline'),
      dot = el('circle'),
      texts = {};
    group.setAttribute('class', 'part');
    line.setAttribute('class', 'leader');
    dot.setAttribute('class', 'dot');
    dot.setAttribute('cx', g.dot[0]);
    dot.setAttribute('cy', g.dot[1]);
    dot.setAttribute('r', DOT_SIZE);
    group.append(line, dot);
    for (const [row, y] of Object.entries(g.rows)) {
      const t = el('text');
      t.setAttribute('class', row);
      t.setAttribute('y', y);
      t.setAttribute('x', g.elbow[0] + 4 * g.side);
      t.setAttribute('text-anchor', g.side < 0 ? 'end' : 'start');
      group.append(t);
      texts[row] = t;
    }
    $('labels').append(group);
    LABEL[name] = { group, line, texts, g };
  }
  function drawLabels(parts, space, lacking, force = false, timelineUsage = undefined) {
    // An explicitly empty timeline must not fall back to the live dancer.
    const timeline = timelineUsage !== undefined;
    if (!isVisible()) return; // hidden: nothing to draw (turning them on draws them)
    const w = getWords();
    for (const [name, { group, line, texts, g }] of Object.entries(LABEL)) {
      const p = parts?.[name],
        known = !timeline && typeof p?.kind === 'string',
        share = timelineUsage?.shares?.[name],
        lack = !timeline && lacking.includes(name);
      let changed = force;
      const put = (el, text) => {
        if (el.textContent !== text) {
          el.textContent = text;
          changed = true;
        }
      }; // untouched text: no re-layout
      put(texts.name, w.names[name] + (lack ? ` · ${w.lessUsed}` : ''));
      put(
        texts.kind,
        timeline ? (Number.isFinite(share) ? `${(share * 100).toFixed(1)}%` : '—') : !p
          ? '—'
          : known
            ? (w.kinds[p.kind] ?? '?') +
              (p.kind !== 'hold' && p.kind !== 'step' && w.toward[p.toward]
                ? ` ${w.toward[p.toward]}`
                : '')
            : w.unseen,
      );
      put(
        texts.detail,
        timeline ? 'Project timeline' : known && p.kind !== 'hold'
          ? [w.speed[p.speed], w.size[p.size], w.texture[p.texture], w.timing[p.timing]]
              .filter(Boolean)
              .join(' · ')
          : '',
      );
      if (texts.space)
        put(
          texts.space,
          !timeline && space
            ? [w.zone[space.zone], w.level[space.level], w.depth[space.depth]]
                .filter(Boolean)
                .join(' · ')
            : '',
        );
      if (texts.lack) {
        const other = (timeline ? [] : lacking).map((t) => w.targets[t]).filter(Boolean);
        put(texts.lack, other.length ? w.lackPrefix + other.join(' · ') : '');
      }
      group.classList.toggle('unseen', timeline ? !Number.isFinite(share) : !!p && !known);
      group.classList.toggle('hold', known && p.kind === 'hold');
      group.classList.toggle('lacking', lack);
      if (!changed) continue;
      let width = 60; // the underline runs under the widest line
      for (const t of Object.values(texts)) {
        try {
          width = Math.max(width, t.getComputedTextLength());
        } catch {}
      }
      const [ex, ey] = g.elbow,
        [dx, dy] = g.dot;
      line.setAttribute('points', `${ex + g.side * (width + 8)},${ey} ${ex},${ey} ${dx},${dy}`);
    }
  }
  return { drawLabels };
}
