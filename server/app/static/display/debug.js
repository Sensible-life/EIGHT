import { evidenceSeconds } from './evidence-time.js';
import { $, fill, pct } from './dom.js';
export function installDebugDragging() {
  const panel = $('debug'),
    handle = $('debug-handle');
  let drag = null,
    pos = null;
  try {
    const saved = JSON.parse(localStorage.getItem('eight.debug.pos') ?? 'null');
    if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) pos = saved;
  } catch {}
  const place = () => {
    if (!pos) {
      Object.assign(panel.style, { left: '', top: '', right: '', bottom: '', maxHeight: '' });
      return;
    }
    const w = panel.offsetWidth;
    pos = {
      x: Math.max(8, Math.min(pos.x, innerWidth - w - 8)),
      y: Math.max(8, Math.min(pos.y, innerHeight - 128)),
    };
    // the panel scrolls inside whatever room is left below its top edge, so nothing ends up off screen
    Object.assign(panel.style, {
      left: `${pos.x}px`,
      top: `${pos.y}px`,
      right: 'auto',
      bottom: 'auto',
      maxHeight: `${innerHeight - pos.y - 8}px`,
    });
  };
  const save = () => {
    try {
      localStorage.setItem('eight.debug.pos', JSON.stringify(pos));
    } catch {}
  };
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    const r = panel.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    handle.setPointerCapture(e.pointerId);
    panel.classList.add('dragging');
  });
  handle.addEventListener('pointermove', (e) => {
    if (drag) {
      pos = { x: e.clientX - drag.dx, y: e.clientY - drag.dy };
      place();
    }
  });
  const drop = () => {
    if (!drag) return;
    drag = null;
    panel.classList.remove('dragging');
    save();
  };
  handle.addEventListener('pointerup', drop);
  handle.addEventListener('pointercancel', drop);
  handle.addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    pos = null;
    place();
    save();
  });
  handle.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 80 : 20,
      move = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      }[e.key];
    if (!move) return;
    e.preventDefault();
    e.stopPropagation();
    const r = panel.getBoundingClientRect();
    pos = { x: r.left + move[0], y: r.top + move[1] };
    place();
    save();
  });
  addEventListener('resize', place);
  place();
}

export function roomDebug(data) {
  // what the room carries, in every mode
  const a = data?.agent,
    t = a?.timers,
    p = a?.proposal,
    b = data?.body,
    m = data?.movement,
    s = data?.space;
  fill($('debug-room'), [
    [
      'Status',
      `${$('status').textContent}${$('mode').textContent}${data ? ` · ${data.calibrated ? 'floor calibrated' : 'camera view'}` : ''}`,
    ],
    ['Arms / legs', b ? `${pct(b.upper)} / ${pct(b.lower)} (live · 30 s)` : '—'],
    ['Project timeline', data?.timelineUsage ? Object.entries(data.timelineUsage.shares).map(([k,v]) => `${k} ${pct(v)}`).join(' · ') + ` (${data.timelineUsage.sampleCount} approximate samples; unseen parts excluded)` : 'No usable timeline movement data'],
    [
      'Live limbs (not timeline colors)',
      b?.limbs
        ? Object.entries(b.limbs)
            .map(([k, v]) => `${k} ${pct(v)}${b.limbsNow ? ` (now ${pct(b.limbsNow[k])})` : ''}`)
            .join(' · ')
        : '—',
    ],
    ['Live less used', b ? b.underused.join(' · ') || 'none' : '—'],
    // genre suggestions (server/genres/): the words the camera's last 90 s of dancing gives, and the line it would say
    [
      'Genre words (last 90 s)',
      data?.movementWords
        ? data.movementWords.enough
          ? ['arms', 'legs', 'any']
              .map((k) => `${k}: ${data.movementWords.words[k].join(', ') || '—'}`)
              .join(' · ') + ` (${data.movementWords.samples} moving samples)`
          : `not enough dancing yet (${data.movementWords.samples} moving samples, needs 6)`
        : '—',
    ],
    [
      'Genre next line',
      data?.movementWords
        ? data.movementWords.next
          ? `${data.movementWords.genre}: ${data.movementWords.next.ko} [${data.movementWords.next.conds.join('·')}] ✓ matched`
          : data.movementWords.genre
            ? `${data.movementWords.genre}: no line's conditions hold now, so the general suggestion would be said`
            : 'no genre set (Genre above)'
        : '—',
    ],
    [
      'Live movement',
      m
        ? [m.speed, m.size, m.direction, m.texture, m.lead && `lead ${m.lead}`, m.timing]
            .filter(Boolean)
            .join(' · ')
        : '—',
    ],
    [
      'Live space',
      s ? `${s.zone} · ${s.level} · ${s.depth} · weight ${s.weight} · ${s.width} wide` : '—',
    ],
    ['Guide', a ? `${a.state}${p ? ` · ${p.kind} ${p.target}` : ''}` : '—'],
    ['Idea', p?.kind === 'suggestion' ? `${p.title} — ${p.detail}` : '—'],
    ['Why', p?.reason || '—'],
    [
      'Timers',
      t
        ? `warm-up ${evidenceSeconds(t.warmup)} · cooldown ${evidenceSeconds(t.cooldown)}${t.answer != null ? ` · answer ${evidenceSeconds(t.answer)}` : ''}`
        : '—',
    ],
    [
      'Holding',
      t
        ? Object.entries(t.holding)
            .map(([k, v]) => `${k} ${evidenceSeconds(v)}`)
            .join(' · ') || 'none'
        : '—',
    ],
  ]);
}
