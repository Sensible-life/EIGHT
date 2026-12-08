import { $ } from './dom.js';
import { evidenceSeconds } from './evidence-time.js';

/** Facilitator controls; the server owns phase and counts across browser reloads. */
export function createStudyPanel({ send, onChange }) {
  let value = { phase: 'off', events: [] }, connected = false;
  const select = $('study-phase'), status = $('study-status');
  function render() {
    $('study-apply').disabled = !connected;
    $('study-restart').disabled = !connected || value.phase === 'off';
    $('study-new').disabled = !connected;
    $('study-export').disabled = !value.events.length;
    const phaseLabel = [...select.options].find(o => o.value === value.phase)?.textContent ?? value.phase;
    const range = value.range ? ` · ${evidenceSeconds(value.range.start)}–${evidenceSeconds(value.range.end)}` : '';
    status.textContent = `${phaseLabel} · ${value.count ?? 0}/${value.required ?? 3}${range}. ${value.status ?? ''}${connected ? '' : ' Display disconnected.'}`;
    $('study-data').textContent = JSON.stringify(value, null, 2);
    $('study-active').hidden = value.phase === 'off';
    $('study-active').textContent = phaseLabel;
    for (const id of ['study-genre', 'debug-genre']) { // the inspector's and the debug view's: one choice, kept by the server
      $(id).value = value.genre ?? '';
      $(id).disabled = !connected;
    }
  }
  $('study-apply').onclick = () => send({ type: 'study_phase', phase: select.value });
  for (const id of ['study-genre', 'debug-genre'])
    $(id).onchange = () => send({ type: 'study_genre', genre: $(id).value || null });
  $('study-restart').onclick = () => send({ type: 'study_phase', phase: value.phase, restart: true });
  $('study-new').onclick = () => send({ type: 'study_phase', phase: 'baseline', newRun: true });
  $('study-export').onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `eight-user-test-${value.runId ?? Date.now()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  render();
  return {
    get active() { return value.phase !== 'off'; },
    connected(on) { connected = on; render(); if (on) send({ type: 'study_status' }); },
    receive(packet) {
      if (packet.type !== 'study_state') return false;
      value = packet.value; select.value = value.phase; render(); onChange(); return true;
    },
  };
}
