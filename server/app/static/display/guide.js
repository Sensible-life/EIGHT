import { $, numbers } from './dom.js';
import { TEXT } from './messages.js';
import { createCharacter } from './character.js';
export function createGuide({ getWords, onProposal, onEnabled, voice }) {
  let enabled = true,
    speaking = false,
    spoken = null; // the suggestion read aloud (voice.js) once its bubble shows
  const character = createCharacter({
    onSettled: () => {
      $('guide').classList.toggle('show', speaking);
      if (speaking) voice?.play(spoken);
    },
  });
  const setHold = (p) => {
    const dots = $('dots');
    dots.classList.toggle('holding', p > 0);
    [...dots.children].forEach((d, i) => d.classList.toggle('on', p > i / 3));
  };
  function showGuide(agent) {
    const w = getWords(),
      proposal = agent?.proposal,
      ask = proposal?.kind === 'help';
    onProposal(proposal);
    $('guide-detail').textContent = proposal?.detail ?? '';
    $('guide-detail').classList.toggle('hidden', !proposal?.detail || !!ask);
    if (agent) {
      enabled = agent.state !== 'paused';
      onEnabled(enabled);
    }
    // The local generator's words are translated by target; any other generator's own words are shown as they are.
    const say =
      proposal && !ask
        ? proposal.titles // a genre suggestion (server/genres/): its own words in both languages
          ? proposal.titles[w.code] || proposal.titles.ko || proposal.title
          : proposal.title === TEXT.en.repeated.arms
          ? w.repeated.arms
          : proposal.title === TEXT.en.repeated.legs
            ? w.repeated.legs
            : proposal.title === TEXT.en.suggest[proposal.target]
          ? w.suggest[proposal.target]
          : proposal.title
        : !proposal && agent
          ? (w.states[agent.state] ?? null)
          : null;
    const show = ask || !!say;
    speaking = show;
    // only a suggestion's own line is read: not the "…" question, a short answer, the detail line or a debug notice
    spoken = proposal && !ask && !proposal.debug && say ? proposal.id : null;
    if (spoken) voice?.prepare(spoken, say);
    else voice?.stop();
    if (!show) $('guide').classList.remove('show');
    character.setEnabled(enabled);
    character.setTalking(show);
    if (spoken && $('guide').classList.contains('show')) voice?.play(spoken); // the bubble was already up: a new idea
    if (show) {
      $('bubble').classList.toggle('ask', ask);
      if (say) $('bubble-text').textContent = say;
    }
    if (!ask) setHold(0);
    $('yes').classList.toggle('hidden', !proposal);
    $('no').classList.toggle('hidden', !proposal);
    if (proposal) {
      $('yes').textContent = ask ? w.yes : w.tryThis;
      $('no').textContent = ask ? w.notNow : w.skip;
    }
    if (proposal?.debug) {
      // a debug notice (candidate-bubble.js), not a suggestion: nothing to try, only close
      $('yes').classList.add('hidden');
      $('no').textContent = w.close;
    }
  }

  // The bubble and its tail as one outline, redrawn whenever the bubble changes size.
  function shapeBubble() {
    const b = $('bubble'),
      w = b.offsetWidth,
      h = b.offsetHeight,
      k = $('stage').clientWidth / 1280;
    if (!w || !h) return;
    const tw = (numbers('--bubble-tail-width')[0] || 18) * k,
      th = (numbers('--bubble-tail-height')[0] || 12) * k,
      r = Math.min(h, w) / 2,
      cx = w / 2;
    const svg = b.querySelector('.bubble-bg'),
      f = (x) => x.toFixed(1);
    svg.setAttribute('width', f(w));
    svg.setAttribute('height', f(h + th));
    svg.setAttribute('viewBox', `0 0 ${f(w)} ${f(h + th)}`);
    $('bubble-shape').setAttribute(
      'd',
      `M${f(r)} 0H${f(w - r)}A${f(r)} ${f(r)} 0 0 1 ${f(w - r)} ${f(h)}H${f(cx + tw / 2)}` +
        `C${f(cx + tw * 0.2)} ${f(h)} ${f(cx + tw * 0.12)} ${f(h + th)} ${f(cx)} ${f(h + th)}C${f(cx - tw * 0.12)} ${f(h + th)} ${f(cx - tw * 0.2)} ${f(h)} ${f(cx - tw / 2)} ${f(h)}` +
        `H${f(r)}A${f(r)} ${f(r)} 0 0 1 ${f(r)} 0Z`,
    );
  }
  new ResizeObserver(shapeBubble).observe($('bubble'));

  return { setHold, showGuide, setShares: character.setShares, setEffects: character.setEffects };
}
