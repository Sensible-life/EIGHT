import { $ } from './dom.js';

/** A manual suggestion remains visible across quiet frames and camera/model failures. */
export function createIntervention({ send, showGuide, getAutomatic, getWords, allowTrigger = () => true }) {
  let agent = null,
    connected = false,
    busy = false,
    responseTimer = null,
    requestTimer = null;
  const trigger = $('intervention-trigger'),
    reasonButton = $('intervention-reason'),
    reason = $('guide-reason');

  function render() {
    const words = getWords();
    trigger.disabled = !connected || busy || agent?.state === 'paused' || !allowTrigger();
    trigger.textContent = agent?.proposal ? words.anotherIdea : words.intervention;
    const proposal = agent?.proposal;
    reasonButton.classList.toggle('hidden', !proposal?.reason);
    reasonButton.textContent = reason.classList.contains('hidden') ? words.why : words.hideReason;
    reason.textContent = proposal?.reason ?? '';
    if (!proposal?.reason) reason.classList.add('hidden');
    showGuide(agent?.state === 'observing' ? (getAutomatic() ?? agent) : (agent ?? getAutomatic()));
  }
  function request(packet) {
    if (!connected) return;
    busy = true;
    clearTimeout(requestTimer);
    requestTimer = setTimeout(() => {
      busy = false;
      render();
    }, 5000);
    send(packet);
    render();
  }
  trigger.onclick = () => request({ type: 'intervention_trigger' });
  reasonButton.onclick = () => {
    reason.classList.toggle('hidden');
    render();
  };
  addEventListener('pagehide', () => {
    clearTimeout(responseTimer);
    clearTimeout(requestTimer);
  });

  return {
    render,
    setConnected(value) {
      connected = value;
      busy = false;
      render();
    },
    setEnabled(value) {
      request({ type: 'intervention_enabled', enabled: value });
    },
    respond(id, choice) {
      if (agent?.proposal?.id !== id) return false;
      if (connected) request({ type: 'intervention_response', proposalId: id, choice });
      else {
        agent = null;
        render();
      }
      return true;
    },
    receive(packet) {
      if (packet.type !== 'manual_intervention') return false;
      clearTimeout(requestTimer);
      clearTimeout(responseTimer);
      busy = false;
      agent = packet.agent;
      reason.classList.add('hidden');
      if (packet.remainingMs != null)
        responseTimer = setTimeout(() => {
          agent = null;
          render();
        }, packet.remainingMs);
      render();
      return true;
    },
  };
}
