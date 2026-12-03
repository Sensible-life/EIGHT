import { createFrameEvidence } from './frame-evidence.js';
import { setupVideoComparison } from './video-comparison.js';
import { $ } from './dom.js';
import { musicPosition, beatAt, layerRows, repetitionRows } from './inspection-data.js';

const fmt = value => Number.isFinite(value) ? value.toFixed(2) : '—';
const seconds = value => Number.isFinite(value) ? `${value.toFixed(1)}s` : '—';
const text = (id, value) => { $(id).textContent = value; };
const el = (tag, value, cls) => { const node = document.createElement(tag); if (value != null) node.textContent = value; if (cls) node.className = cls; return node; };

export function createInspector({ setSubscription, room }) {
  const comparison = setupVideoComparison();
  const frameEvidence = createFrameEvidence(room);
  let distantKey = null;
  let opened = false, frozen = false, tab = 'live', shown = null, analysis = null, job = null,
    analysisState = 'Waiting for a phone session', loading = false, baseline = {}, generation = 0;
  const streams = {}, annotations = [];
  const record = (source, packet) => {
    const previous = streams[source];
    streams[source] = { packet, receivedAt: new Date().toISOString(), localAt: performance.now(), count: (previous?.count ?? 0) + 1 };
  };
  async function loadAnalysis(force = false) {
    const id = streams.telemetry?.packet.playback?.jobId;
    if (!id || (!force && (id === job || loading))) return;
    const token = ++generation;
    job = id; analysis = null; loading = true; baseline = {}; analysisState = 'Loading saved music analysis…';
    try {
      const response = await fetch(`/jobs/${encodeURIComponent(id)}/analysis`, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = await response.json();
      if (generation !== token) return;
      analysis = result; analysisState = 'Saved analysis loaded'; record('music_analysis', result);
    } catch (error) {
      if (generation === token) analysisState = `Music analysis unavailable (${error.message}). Open a server-backed project, then Reload.`;
    } finally { if (generation === token) loading = false; }
  }
  const snapshot = () => ({ capturedAt: new Date().toISOString(), now: performance.now(), streams: { ...streams }, analysis, analysisState, baseline: { ...baseline } });
  const open = () => {
    opened = true; frozen = false; shown = null;
    text('inspect-freeze', 'Freeze');
    $('analysis-inspector').showModal(); setSubscription(true); void loadAnalysis(); draw();
  };
  $('inspect-open').onclick = open;
  $('inspect-close').onclick = () => $('analysis-inspector').close();
  $('analysis-inspector').addEventListener('close', () => { opened = false; frozen = false; shown = null; setSubscription(false); });
  $('inspect-freeze').onclick = () => { frozen = !frozen; text('inspect-freeze', frozen ? 'Resume live' : 'Freeze'); draw(); };
  $('inspect-reload').onclick = () => { void loadAnalysis(true); };
  $('inspect-repair-mood').onclick = async () => {
    const id = streams.telemetry?.packet.playback?.jobId;
    if (!id || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) { analysisState = 'Open a server-backed project to repair its old analysis.'; draw(); return; }
    const button = $('inspect-repair-mood'); button.disabled = true; analysisState = 'Repairing old mood analysis once…'; draw();
    try {
      const response = await fetch(`/jobs/${encodeURIComponent(id)}/analysis/mood`, {method:'POST'});
      if (!response.ok) { const data = await response.json().catch(()=>({})); throw new Error(data.detail ?? `HTTP ${response.status}`); }
      await loadAnalysis(true);
    } catch(error) { analysisState = `Mood repair failed: ${error.message}`; }
    finally { button.disabled = false; draw(); }
  };
  $('inspect-baseline').onclick = () => {
    baseline = { ...(shown?.streams.telemetry?.packet.playback?.layerSound?.activeSeconds ?? {}) }; draw();
  };
  for (const button of document.querySelectorAll('[data-inspect-tab]')) button.onclick = () => {
    tab = button.dataset.inspectTab;
    for (const node of document.querySelectorAll('[data-inspect-tab]')) node.setAttribute('aria-selected', String(node === button));
    for (const node of document.querySelectorAll('[data-inspect-panel]')) node.hidden = node.dataset.inspectPanel !== tab;
    draw();
  };
  for (const expected of ['same', 'different']) $(`inspect-mark-${expected}`).onclick = () => {
    const packet = shown?.streams.room?.packet;
    annotations.push({ at: new Date().toISOString(), expected, part: $('inspect-part').value,
      repetition: packet?.repetition ?? null, music: shown?.streams.telemetry?.packet.phone ?? null });
    if (annotations.length > 100) annotations.shift();
    text('inspect-annotations', `${annotations.length} manual test labels saved for export`);
  };
  $('inspect-export').onclick = () => {
    const payload = { version: 1, snapshot: shown ?? snapshot(), annotations, videoComparison: comparison.result(),
      note: 'Manual debugging snapshot. Similarities are not probabilities; detected layer signal is not instrument-following.' };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `eight-analysis-${Date.now()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $('inspect-source').onchange = draw;
  const clock = () => {
    const entry = shown?.streams.telemetry;
    const age = entry ? (frozen ? shown.now : performance.now()) - entry.localAt : Infinity;
    return { packet: entry?.packet, age, position: musicPosition(entry?.packet.phone, age) };
  };
  function draw() {
    if (!opened) return;
    if (!frozen) shown = snapshot();
    const { packet, age, position } = clock(), playback = packet?.playback;
    const fresh = age <= 1500;
    $('inspect-baseline').disabled = frozen;
    text('inspect-fresh', frozen ? 'Frozen snapshot' : entryLabel(age));
    text('inspect-clock', `Original position ${seconds(position)} · ${fmt(packet?.phone?.rate)}× · ${packet?.phone?.playing ? 'Playing' : 'Paused'}`);
    text('inspect-record', packet?.phone?.recording && packet?.webcamRecording ? '● REC · music/movement samples eligible' : 'Live observation · outside recording or awaiting webcam');
    const timeline = shown.streams.room?.packet.timelineUsage;
    text('inspect-project-usage', timeline ? `Project timeline · approx. ${timeline.sampleCount} samples: ${Object.entries(timeline.shares).map(([part,value]) => `${part} ${(value*100).toFixed(1)}%`).join(' · ')} (unobserved parts excluded)` : 'Project timeline · no usable motion data');
    const eligibility = shown.streams.room?.packet.interventionEligibility;
    text('inspect-eligibility', eligibility ? (eligibility.candidate ? `Candidate: ${eligibility.reasons.join(', ')}` : eligibility.recording ? 'Not eligible: recording' : 'Observing · no timing condition met') : 'Waiting for session timing data');
    text('inspect-eligibility-data', JSON.stringify(eligibility ?? null, null, 2));
    drawDistant(eligibility?.distantRepetition);
    $('inspect-record').classList.toggle('recording', !!(packet?.phone?.recording && packet?.webcamRecording));
    const loop = packet?.phone?.loop;
    text('inspect-loop', loop ? `A ${seconds(loop.start)} → B ${seconds(loop.end)}` : 'No A–B loop');
    if (tab === 'live') drawLive(packet, position, fresh);
    if (tab === 'music') drawMusic(position);
    if (tab === 'layers') drawLayers(playback, position, packet?.playbackAgeMs);
    if (tab === 'packets') {
      const source = $('inspect-source').value;
      const entry = shown.streams[source];
      text('inspect-json-info', entry ? `${entry.count} packets · last received ${entry.receivedAt}` : 'No packet received for this source');
      text('inspect-json', JSON.stringify(entry?.packet ?? null, null, 2));
    }
  }
  // The newest take compared with the other videos still on the timeline (app/src/analysis/timelineMotion.ts).
  function drawDistant(distant) {
    const key = JSON.stringify(distant ?? null);
    if (key === distantKey) return;
    distantKey = key;
    const box = $('inspect-distant-groups'); box.replaceChildren();
    if (!distant) { text('inspect-distant', 'Waiting for session timing data'); return; }
    if (distant.status !== 'ready') {
      text('inspect-distant', `Unavailable · ${distant.reason ?? '—'}${distant.revision ? ` · reference ${distant.revision}` : ''}`);
      return;
    }
    text('inspect-distant', `${distant.candidate ? 'Candidate' : 'Not yet'} · newest take: ${distant.current?.windows ?? 0} four-count windows vs ${distant.reference.windows} windows in ${distant.reference.videos} other video(s) · similarity ≥ ${Math.round(100 * distant.threshold)}% (heuristic, not a probability) · ${distant.requiredOccurrences}× including this one · ≥ ${distant.minDistanceCounts} counts apart · reference ${distant.revision}`);
    if (!distant.groups.length) { box.append(el('p', 'No four count of the newest take reached the threshold against a distant one.', 'inspect-muted')); return; }
    for (const [gi, g] of distant.groups.entries()) {
      const card = el('article', null, 'inspect-card');
      card.append(el('strong', `${g.group} · timeline ${seconds(g.timelineStart)}–${seconds(g.timelineEnd)} · music ${seconds(g.musicStart)}–${seconds(g.musicEnd)}`));
      card.append(el('p', `${g.occurrences} / ${distant.requiredOccurrences} occurrences · ${g.videos} other video(s) · seen: ${g.observedParts.join(', ')}`, g.occurrences >= distant.requiredOccurrences ? 'inspect-pass' : 'inspect-muted'));
      for (const m of g.matches) card.append(el('p', `${(100 * m.similarity).toFixed(1)}% · ${m.currentPart} vs ${m.part}${m.mirrored ? ' (mirrored)' : ''} · timeline ${seconds(m.timelineStart)}–${seconds(m.timelineEnd)} · music ${seconds(m.musicStart)}–${seconds(m.musicEnd)} · ${m.motifId}`));
      for (const [mi] of g.matches.entries()) {
        const button = el('button', `Compare frames · match ${mi + 1}`);
        button.onclick = () => void frameEvidence.open(distant, gi, mi);
        card.append(button);
      }
      box.append(card);
    }
  }
  function entryLabel(age) { return Number.isFinite(age) ? `${Math.round(age)}ms since transport · ${age > 1500 ? 'STALE' : 'live'}` : 'Waiting for diagnostics; reload the phone app if needed'; }
  function drawLive(packet, position, fresh) {
    const beat = beatAt(shown.analysis?.beats, position), repetition = shown.streams.room?.packet.repetition;
    text('inspect-count-note', `Web clock count ${beat?.count ?? '—'} · phone count ${packet?.playback?.count ?? '—'} (1s snapshots) · BPM ${fmt(packet?.playback?.tempo)} · 8-count ${beat ? beat.eight + 1 : '—'}`);
    for (const node of $('inspect-counts').children) node.classList.toggle('active', fresh && Number(node.dataset.count) === beat?.count);
    text('inspect-repeat-status', `${repetition?.status ?? 'No movement packet'} · window ${repetition?.windowCounts ?? 4} counts · threshold ${repetition?.threshold != null ? `${Math.round(100 * repetition.threshold)}%` : '—'}`);
    const box = $('inspect-repeat'); box.replaceChildren();
    for (const row of repetitionRows(repetition)) {
      const card = el('article', null, 'inspect-card'); card.append(el('strong', row.part));
      const m = row.match;
      if (!m) card.append(el('p', 'No comparison yet. Two complete moving windows are needed.'));
      else {
        card.append(el('p', `${(100*m.similarity).toFixed(1)}% · ${m.relation.replaceAll('_', ' ')}${m.mirrored ? ' · mirrored' : ''}`, row.passes ? 'inspect-pass' : 'inspect-muted'));
        card.append(el('p', `Now ${seconds(m.current.musicStart)}–${seconds(m.current.musicEnd)} / previous ${seconds(m.previous.musicStart)}–${seconds(m.previous.musicEnd)}`));
        card.append(el('p', `Amplitude ${fmt(m.amplitudeRatio)}× · duration ${fmt(m.durationRatio)}× · posture distance ${fmt(m.postureDistance)}`));
      }
      box.append(card);
    }
    const sample = packet?.recordedSample;
    text('inspect-sample', `Phone stored samples ${packet?.playback?.movementSamples ?? '—'} · latest relay sample ${sample ? `${seconds(sample.position)} (${sample.at})` : 'none'} · alignment approximate`);
    const video = $('video'), overlay = $('overlay'), preview = $('inspect-camera');
    if (video.videoWidth && video.readyState >= 2) {
      preview.width = video.videoWidth; preview.height = video.videoHeight; preview.style.transform = video.style.transform;
      const ctx = preview.getContext('2d'); ctx.drawImage(video, 0, 0);
      if (overlay.width) ctx.drawImage(overlay, 0, 0, preview.width, preview.height);
    }
  }
  function drawMusic(position) {
    const data = shown.analysis, mood = data?.mood;
    text('inspect-music-status', `${shown.analysisState} · mood ${mood?.status ?? 'missing on this older analysis'}`);
    const section = Number.isFinite(position) ? mood?.sections?.find(s => position >= s.start && position < s.end) : null;
    const legacyUnreliable = mood?.model === 'laion/larger_clap_music' && mood?.revision === 'a0b4534a14f58e20944452dff00a22a06ce629d1';
    text('inspect-mood-title', legacyUnreliable && mood?.status === 'ready' ? 'Unreliable model result — do not use for intervention' : mood?.overall?.topMoods?.join(' · ') ?? 'No whole-song mood result');
    text('inspect-mood-section', section ? `${section.label} (${seconds(section.start)}–${seconds(section.end)}): ${section.summary?.topMoods.join(' · ') ?? 'no signal'}` : 'No current section');
    text('inspect-mood-meta', mood ? `${mood.model} · ${mood.error ?? (legacyUnreliable && mood.status === 'ready' ? 'encoder validation failed on this checkpoint; stored scores are untrusted' : `coverage ${fmt((mood.overall?.coverage ?? 0)*100)}% · top-two margin ${(mood.overall?.topMoodMargin ?? 0).toFixed(4)} · cosine scores, not probabilities`)}` : 'New upload jobs include local mood analysis. Reload only reads the saved result.');
    const rows = $('inspect-mood-scores'); rows.replaceChildren();
    for (const [name, score] of Object.entries(mood?.overall?.similarities ?? {}).sort((a,b)=>b[1]-a[1])) {
      const row = el('div', null, 'inspect-score');
      row.append(el('span', name), el('span', 'raw cosine'), el('span', score.toFixed(4))); rows.append(row);
    }
    const list = $('inspect-sections'); list.replaceChildren();
    for (const s of mood?.sections ?? []) list.append(el('p', `${s.label} · ${seconds(s.start)}–${seconds(s.end)} · ${s.summary?.topMoods.join(' · ') ?? 'no signal'}`));
  }
  function drawLayers(playback, position, age) {
    text('inspect-layer-status', `Master ${fmt(playback?.master)} · mixer snapshot age ${age ?? '—'}ms · ${playback?.mixEvents ?? '—'} mix changes`);
    const body = $('inspect-layer-rows'); body.replaceChildren();
    for (const row of layerRows(playback, shown.analysis?.envelope, position, shown.baseline)) {
      const tr = el('tr');
      for (const value of [row.name, `${Math.round(row.volume*100)}%`, row.muted ? 'Muted' : row.solo ? 'Solo' : row.suppressed ? 'Solo excluded' : 'On', fmt(row.gain),
        row.effectiveDb === -Infinity ? '−∞' : fmt(row.effectiveDb), row.detected === null ? 'Unknown' : row.detected ? 'Signal' : 'Quiet',
        seconds(row.enabled), seconds(row.active), seconds(row.delta)]) tr.append(el('td', value));
      body.append(tr);
    }
  }
  const timer = setInterval(draw, 250);
  addEventListener('pagehide', () => clearInterval(timer));
  return {
    openEvidence(summary, reason) {
      open();
      if (summary?.status === 'ready' && summary.groups?.some(g => g.matches?.length)) {
        const index = Math.max(0, summary.groups.findIndex(g => g.occurrences >= summary.requiredOccurrences && g.matches.length));
        void frameEvidence.open(summary, index, 0);
      } else {
        text('inspect-distant', reason || 'This intervention has no saved timeline-video evidence. Live movement windows cannot identify saved video frames.');
      }
    },
    receive(packet) {
      if (packet.type === 'analysis_debug') { record('telemetry', packet); if (opened) void loadAnalysis(); return true; }
      if (Array.isArray(packet.cells)) record('room', packet);
      return false;
    },
    webcam(packet) { if (opened) record('webcam_out', packet); },
    connected() { if (opened) setSubscription(true); },
  };
}
