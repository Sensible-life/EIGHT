import { createAnalysisSummary } from './analysis-summary.js';
import { $, fill } from './dom.js';
import { TEXT } from './messages.js';
import { createDisplaySession } from './session.js';
import { createLabels } from './labels.js';
import { createGuide } from './guide.js';
import { createIntervention } from './intervention.js';
import { paintEight, eightNow } from './eight-colors.js';
import { limbShares } from './limb-shares.js';
import { nextEffect, readEffects } from './character-math.js';
import { roomDebug, installDebugDragging } from './debug.js';
import { startReader } from './reader.js';
import { createInspector } from './inspector.js';
import { createCandidateBubble } from './candidate-bubble.js';
import { createPanel } from './panel.js';
import { createMusicReceiver, DEMO_MUSIC } from './music-data.js';
import { createStudyPanel } from './study.js';
const state = { lastData: null, sticky: false, debugOpen: false, proposalKind: null };

const session = createDisplaySession();
const { ROOM_RE, isDemo, webcam, joined, room, wsBase, modeLabel } = session;
let view,
  timer,
  reconnectTimer,
  activeProposal = null,
  enabled = true,
  disposed = false;
// ---- every word on the screen, in English (default) and Korean ----
let lang = 'en',
  statusKey = 'connecting';
try {
  if (localStorage.getItem('eight.lang') === 'ko') lang = 'ko';
} catch {}
const T = () => TEXT[lang];

// ---- the 8's labels (L): each part, on the dancer's own side (the screen is a mirror), with what it is doing ----
const { drawLabels } = createLabels({ getWords: () => T().label, isVisible: () => labelsOn });
const lackingOf = (data) => (Array.isArray(data?.body?.underused) ? data.body.underused : []);
const redrawLabels = () =>
  drawLabels(state.lastData?.parts, state.lastData?.space, lackingOf(state.lastData), true, state.lastData?.timelineUsage);

// ---- the character: "..." while it asks (one dot fills per second of an O), then the idea or a short answer ----
let proposalEvidence = null, evidenceKey = null;
const evidenceButton = document.createElement('button');
evidenceButton.id = 'proposal-evidence'; evidenceButton.className = 'hidden';
evidenceButton.textContent = 'View evidence / 근거 보기';
$('guide-reason').after(evidenceButton);
evidenceButton.onclick = () => inspector.openEvidence(proposalEvidence?.summary, proposalEvidence?.reason);
const { setHold, showGuide, setShares, setEffects } = createGuide({
  getWords: T,
  onProposal: (proposal) => {
    activeProposal = proposal?.id ?? null;
    state.proposalKind = proposal?.kind ?? null;
    const distant = state.lastData?.interventionEligibility?.distantRepetition;
    const isDistant = proposal?.debug && proposal.id.includes('distant_repetition');
    const key = proposal?.id ?? null;
    if (key !== evidenceKey) {
      evidenceKey = key;
      proposalEvidence = proposal ? { summary: proposal.repetitionEvidence ?? (isDistant && distant?.status === 'ready' ? structuredClone(distant) : null), reason: proposal.reason ?? 'No saved timeline-video reference is attached to this intervention.' } : null;
    }
    evidenceButton.classList.toggle('hidden', !proposal);

  },
  onEnabled: (on) => {
    enabled = on;
    setToggle();
  },
});

// ---- the room's view: what every screen shows ----
const setStatus = (key, live) => {
  statusKey = key;
  $('status').textContent = T().status[key] ?? key;
  $('dot').classList.toggle('live', live);
  $('stage').classList.toggle('offline', !live);
};
const clear = (key) => {
  clearTimeout(timer);
  setStatus(key, false);
  state.lastData = null;
  drawLabels(null, null, []);
  intervention.render();
  paintEight(null);
  setShares(null);
  if (state.debugOpen) roomDebug(null);
};

// ---- the 8's colors: each limb's corner, pink when it moved a lot in the last 30 s, blue when it barely moved ----
const send = (obj) => {
  if (view && view.readyState === WebSocket.OPEN) view.send(JSON.stringify(obj));
};
// ---- the right panel: the phone's music layers (view only), and the check that they arrived unchanged ----
const panel = createPanel({ getWords: T });
const music = createMusicReceiver({
  send,
  onState: (s) => {
    if (!isDemo) panel.setMusic(s);
  },
});
if (isDemo) panel.setMusic(DEMO_MUSIC);
setInterval(() => {
  if (!state.debugOpen) return;
  const s = music.status();
  fill($('debug-music'), [
    ['Music state', s.rev === null ? '—' : `rev ${s.rev} · ${s.ageS}s ago`],
    ['Server check', s.server],
    ['This screen', s.local],
  ]);
}, 1000);
const inspector = createInspector({ room: session.room, setSubscription: enabled => send({ type: 'debug_enabled', enabled }) });
const analysisSummary = createAnalysisSummary($('timeline-analysis-content'));
$('timeline-analysis-inspect').onclick = () => inspector.openLayers();
// Debug: the character says when the server's intervention conditions are met (no suggestion is made).
const candidate = createCandidateBubble({ getWords: T, getEligibility: () => state.lastData?.interventionEligibility });
const study = createStudyPanel({ send, onChange: () => intervention.render() });
const intervention = createIntervention({
  send,
  showGuide,
  getWords: T,
  allowTrigger: () => !study.active,
  getAutomatic: () => study.active || state.lastData?.decisionManaged ? null : (session.automatic ? state.lastData?.agent : null) ?? candidate.agent(),
});
$('candidate-bubble').checked = candidate.enabled;
$('candidate-bubble').onchange = (e) => {
  candidate.setEnabled(e.target.checked);
  intervention.render();
};
const answer = (choice) => {
  if (candidate.dismiss(activeProposal)) {
    intervention.render();
    return;
  }
  if (intervention.respond(activeProposal, choice)) return;
  if (activeProposal) send({ type: 'agent_response', proposalId: activeProposal, choice });
};
const setToggle = () => {
  $('toggle').textContent = enabled ? T().on : T().off;
  $('toggle').setAttribute('aria-pressed', String(enabled));
};
$('toggle').onclick = () => {
  intervention.setEnabled(!enabled);
  if (session.automatic && view?.readyState === WebSocket.OPEN)
    send({ type: 'agent_enabled', enabled: !enabled });
};
$('yes').onclick = () => answer('accept');
$('no').onclick = () => answer('dismiss');
function render(data) {
  clearTimeout(timer);
  if (!Array.isArray(data.cells) || data.cells.length !== 64 || (!data.active && !Object.hasOwn(data, 'timelineUsage') && !Object.hasOwn(data, 'latestTakeUsage'))) {
    clear('waiting');
    return;
  }
  state.lastData = data;
  analysisSummary.body(data.timelineUsage);
  setStatus(data.active ? (isDemo ? 'sim' : 'live') : 'waiting', !!data.active);
  $('mode').textContent =
    data.missionTitle && !isDemo ? ` · MISSION · ${data.missionTitle}` : ` · ${modeLabel}`;
  if (Object.hasOwn(data, 'timelineUsage')) $('mode').textContent += data.timelineUsage ? ' · PROJECT TIMELINE' : ' · NO TIMELINE DATA';
  else if (Object.hasOwn(data, 'latestTakeUsage')) $('mode').textContent += data.latestTakeUsage ? ' · LATEST SAVED TAKE' : ' · NO TAKE DATA';
  else if (Object.hasOwn(data, 'projectRecordedUsage')) $('mode').textContent += data.projectRecordedUsage ? ' · PROJECT SAVED TAKES' : ' · PROJECT DATA UNAVAILABLE';
  drawLabels(data.active ? data.parts : null, data.active ? data.space : null, data.active ? lackingOf(data) : [], false, data.timelineUsage);
  paintEight(data);
  setShares(limbShares(data, eightNow())); // the orbit tilts toward the limbs the 8 paints pink
  intervention.render();
  if (state.debugOpen) roomDebug(data);
  timer = setTimeout(() => clear('waiting'), 3000);
}
function connect() {
  view = new WebSocket(wsBase + '/view');
  view.onopen = () => {
    music.reset(); // a song held from before the drop may be gone; the server sends what it holds right after this
    setStatus('waiting', false);
    intervention.setConnected(true);
    study.connected(true);
    inspector.connected();
    analysisSummary.connected(true);
  };
  view.onmessage = (e) => {
    try {
      const packet = JSON.parse(e.data);
      if (music.receive(packet)) return;
      if (study.receive(packet)) return;
      if (packet.type === 'layer_alignment') analysisSummary.alignment(packet.value);
      if (inspector.receive(packet)) return;
      if (!intervention.receive(packet)) render(packet);
    } catch {
      clear('invalid');
    }
  };
  view.onclose = () => {
    intervention.setConnected(false);
    study.connected(false);
    analysisSummary.connected(false);
    clear('disconnected');
    if (!disposed) reconnectTimer = setTimeout(connect, 2000);
  };
}
addEventListener('pagehide', () => {
  disposed = true;
  clearTimeout(reconnectTimer);
  view?.close();
});

// ---- controls: shown while the mouse moves; the cursor hides with them ----
{
  let idle;
  const wake = () => {
    document.body.classList.remove('idle');
    clearTimeout(idle);
    idle = setTimeout(() => {
      if (!$('bar').matches(':hover, :focus-within')) document.body.classList.add('idle');
    }, 2500);
  };
  for (const type of ['pointermove', 'pointerdown']) addEventListener(type, wake);
  wake();
}

// ---- the character's effects: each chip cycles last spot → tail → off, remembered per browser ----
let effects = { ghost: 'prev', comet: 'prev', spark: 'tail' };
try {
  effects = readEffects(localStorage.getItem('eight.fx'));
} catch {}
setEffects(effects);
const setFxChips = () => {
  const w = T().fx;
  for (const k of Object.keys(effects)) $(`fx-${k}`).textContent = `${w[k]} · ${w[effects[k]]}`;
};
for (const k of ['ghost', 'comet', 'spark'])
  $(`fx-${k}`).onclick = () => {
    effects = { ...effects, [k]: nextEffect(effects[k]) };
    try {
      localStorage.setItem('eight.fx', JSON.stringify(effects));
    } catch {}
    setEffects(effects);
    setFxChips();
  };

// ---- labels (L) and the debug view (D): each remembered per browser ----
let labelsOn = false;
const remember = (key, on) => {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {}
};
const recall = (key) => {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
};
const setLabels = (on) => {
  labelsOn = on;
  $('labels').classList.toggle('on', on);
  $('labels-toggle').setAttribute('aria-pressed', String(on));
  remember('eight.labels', on);
  if (on) redrawLabels();
};
// the debug view starts closed on every load (it is not remembered): F12, its chip in the bar, or its Close button
const setDebug = (on) => {
  state.debugOpen = on;
  $('debug').classList.toggle('closed', !on);
  $('debug-toggle').setAttribute('aria-pressed', String(on));
  if (on) roomDebug(state.lastData);
};
$('labels-toggle').onclick = () => setLabels(!labelsOn);
$('debug-toggle').onclick = () => setDebug(!state.debugOpen);
$('debug-close').onclick = () => setDebug(false);

// The debug view can be dragged by its header (or moved with the arrow keys); double-click puts it back in the corner.
// The spot is remembered per browser and kept inside the window.
installDebugDragging();
$('debug-note').classList.toggle('hidden', webcam);
$('debug-note').textContent = isDemo
  ? 'A scripted dancer instead of a camera: the wireframe below is what goes into the same tracking code as the webcam.'
  : 'This is a viewer only; it does not start a webcam. Use “Connect webcam to this session” below. If the phone session has changed, use “Find current phone session”.';
if (!webcam && !isDemo) {
  const link = $('connect-webcam');
  link.href = `/display?room=${room}`;
  link.classList.remove('hidden');
  $('find-phone').classList.remove('hidden');
  // Keep the recovery actions beside the explanation in Debug as well as in the control bar.
  for (const id of ['connect-webcam', 'find-phone']) {
    const copy = $(id).cloneNode(true);
    copy.removeAttribute('id');
    $('debug-note').append(document.createElement('br'), copy);
  }
}
$('debug-webcam').classList.toggle('hidden', !webcam && !isDemo);
$('debug-inputs').classList.toggle('hidden', isDemo);
$('video').classList.toggle('hidden', isDemo);
addEventListener('keydown', (e) => {
  // F12 opens and closes the debug view (and so does not open the browser's developer tools; Ctrl+Shift+I still does)
  if (e.key === 'F12' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
    e.preventDefault();
    setDebug(!state.debugOpen);
    return;
  }
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || $('analysis-inspector').open || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'l') setLabels(!labelsOn);
  else if (k === 'y') answer('accept');
  else if (k === 'n') answer('dismiss');
  else if (k === 'm') panel.toggle();
});

let noticeKey = null,
  noticeProgress = null; // state.sticky: a camera problem or a taken session stays until the input changes
const notice = (key, progress = null) => {
  if (key === noticeKey && progress === noticeProgress) return;
  noticeKey = key;
  noticeProgress = progress;
  const [text, sub] = key ? T().notices[key] : ['', ''];
  $('notice').classList.toggle('hidden', !key);
  $('notice-text').textContent = text;
  $('notice-sub').textContent = sub;
  $('notice-bar').classList.toggle('hidden', progress === null);
  if (progress !== null) $('notice-fill').style.width = `${Math.round(100 * progress)}%`;
};

// ---- language: EN (default) / KO, remembered per browser ----
function applyLang() {
  document.documentElement.lang = lang;
  const w = T();
  $('privacy').textContent = webcam || isDemo ? w.privacyWebcam : w.privacyPhone;
  $('moves-link').textContent = w.moves;
  $('lang').textContent = lang === 'en' ? 'EN / KO' : 'KO / EN';
  $('lang').setAttribute('aria-pressed', String(lang === 'ko'));
  $('title-main').textContent = w.heading.main;
  $('title-sub').textContent = w.heading.sub;
  $('labels-toggle').textContent = w.labels;
  $('debug-toggle').textContent = w.debug;
  $('debug-close').textContent = w.close;
  $('demo-link').textContent = w.demo;
  $('status').textContent = w.status[statusKey] ?? statusKey;
  setToggle();
  redrawLabels();
  intervention.render();
  panel.render();
  setFxChips();
  if (noticeKey) {
    const key = noticeKey;
    noticeKey = null;
    notice(key, noticeProgress);
  }
}
$('lang').onclick = () => {
  lang = lang === 'en' ? 'ko' : 'en';
  try {
    localStorage.setItem('eight.lang', lang);
  } catch {}
  applyLang();
};
$('mode').textContent = ` · ${modeLabel}`;
applyLang();
setLabels(recall('eight.labels'));
setDebug(false);
try {
  localStorage.removeItem('eight.debug'); // the open state an earlier version remembered
} catch {}
document.fonts?.ready.then(redrawLabels); // underlines follow the text once the font is in
connect();
panel.camera.show(webcam || isDemo); // a phone that is the camera shows its own picture
if (webcam || isDemo) startReader({ session, state, notice, answer, setHold, inspector, panelCamera: panel.camera });

// ---- reading the dancer on this computer: the webcam, or (demo) a scripted dancer; the same tracking code as the phone ----
