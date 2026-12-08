import { $ } from './dom.js';
import { createGenie } from './genie.js';
import { layerRows, stemName } from './music-data.js';
import { bodyInFrame, drawSkeleton } from './skeleton.js';

const DOT = { whole: '#7ee2b8', partial: '#ffd27a', none: '#ff8fa3' };

/** The right panel: the phone's layer list (CompactLayerMixer, in the display's dark colors), view only, with the
 * camera check below it. Folds to a tab on the right edge (M), with the labels' tab under it; the choice is kept per
 * browser. */
const EMPTY = Symbol('empty line'); // not a stem list: a song with no layers ('') must not count as it

export function createPanel({ getWords }) {
  const panel = $('panel'),
    tab = $('panel-tab'), // on the right edge, always: pressed while the panel is open
    list = $('panel-list');
  let music = null,
    open = true,
    built = null, // the stems the rows were built for, or EMPTY while the empty line shows
    cameraOn = false,
    body = 'none',
    bodyAt = -Infinity,
    drawnAt = -Infinity,
    mirroredNow = null;
  const box = $('panel-camera'),
    canvas = $('panel-camera-canvas'),
    g = canvas.getContext('2d');
  try {
    open = localStorage.getItem('eight.panel') !== '0';
  } catch {}
  // the bottom fade only while more of the list is below (it would dim a last row that fits, or the last row once the
  // list is scrolled to its end)
  const checkOverflow = () =>
    list.classList.toggle('more-below', list.scrollTop + list.clientHeight < list.scrollHeight - 1);
  addEventListener('resize', checkOverflow);
  list.addEventListener('scroll', checkOverflow, { passive: true });
  const genie = createGenie(panel, tab);
  // moving: it pours out of the tab or back in (genie.js); at load it is just where it was left
  const setOpen = (on, moving = false) => {
    open = on;
    tab.setAttribute('aria-pressed', String(on));
    try {
      localStorage.setItem('eight.panel', on ? '1' : '0');
    } catch {}
    if (on) panel.classList.remove('folded'); // laid out, so it can be measured; hidden while it pours out
    const settle = () => {
      panel.classList.toggle('folded', !open);
      if (open) requestAnimationFrame(checkOverflow); // sizes are known once it is shown again
    };
    if (moving) genie.run(on, settle);
    else settle();
  };

  function buildRows(rows) {
    list.textContent = '';
    for (const row of rows) {
      const el = document.createElement('div');
      el.className = 'layer-row';
      el.innerHTML =
        '<span class="layer-name"></span><span class="layer-chip"></span>' +
        '<span class="layer-bar"><i class="layer-fill"></i></span><span class="layer-value"></span>';
      el.dataset.stem = row.stem;
      list.append(el);
    }
    built = rows.map((r) => r.stem).join('\x1f');
    checkOverflow();
  }

  function renderBody() {
    $('panel-camera-dot').style.background = DOT[body];
    $('panel-camera-text').textContent = getWords().panel.camera[body];
  }

  function render() {
    const w = getWords().panel;
    renderBody();
    $('panel-title').textContent = w.title;
    $('panel-tab-text').textContent = w.tab;
    if (!music) {
      if (built !== EMPTY) {
        list.textContent = '';
        const empty = document.createElement('p');
        empty.className = 'panel-empty';
        list.append(empty);
        built = EMPTY;
      }
      list.firstChild.textContent = w.empty;
      return;
    }
    const rows = layerRows(music);
    // Rows are rebuilt only when the layers themselves change; otherwise only their words and widths move
    // (this runs four times a second while the song plays).
    if (rows.map((r) => r.stem).join('\x1f') !== built) buildRows(rows);
    rows.forEach((row, i) => {
      const el = list.children[i],
        pct = `${(100 * row.fill).toFixed(1)}%`;
      el.classList.toggle('silent', !row.audible);
      el.children[0].textContent = stemName(row.stem, w);
      el.children[1].textContent = row.muted ? w.mute : row.solo ? w.solo : '';
      el.querySelector('.layer-fill').style.width = pct;
      el.children[3].textContent = `${row.volume}%`;
    });
  }

  tab.onclick = () => setOpen(!open, true);
  setOpen(open);
  render();
  return {
    setMusic(state) {
      music = state;
      render();
    },
    render,
    toggle: () => setOpen(!open, true),
    camera: {
      show(on) {
        cameraOn = on;
        box.classList.toggle('hidden', !on);
        checkOverflow();
      },
      visible: () => cameraOn && open,
      /** The camera's picture (or, in the demo, a dark box) fitted into 4:3 without cropping, the skeleton on it,
       * and four times a second whether the whole body is in the picture. */
      draw({ frame, video, mirrored, edges }) {
        const now = performance.now();
        if (now - drawnAt < 66) return; // about 15 pictures a second: enough to check the body, lighter on the computer
        drawnAt = now;
        const W = canvas.width,
          H = canvas.height,
          aspect = video?.videoWidth ? video.videoWidth / video.videoHeight : 3 / 4, // the demo figure is 3:4
          w = Math.min(W, H * aspect),
          h = w / aspect,
          x = (W - w) / 2,
          y = (H - h) / 2;
        g.fillStyle = '#120f22';
        g.fillRect(0, 0, W, H);
        if (video?.videoWidth) g.drawImage(video, x, y, w, h);
        if (frame.pose) {
          g.save();
          g.translate(x, y);
          drawSkeleton(g, frame.pose.lm, w, h, edges);
          g.restore();
        }
        if (mirrored !== mirroredNow) {
          mirroredNow = mirrored;
          canvas.style.transform = mirrored ? 'scaleX(-1)' : 'none';
        }
        if (now - bodyAt >= 250) {
          bodyAt = now;
          const next = bodyInFrame(frame.pose?.lm);
          if (next !== body) {
            body = next;
            renderBody();
          }
        }
      },
    },
  };
}
