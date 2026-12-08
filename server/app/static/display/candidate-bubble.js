/**
 * Debug only: when the server's eligibility check (server/app/display/eligibility.py) finds an intervention
 * candidate, the character says which conditions were met. Nothing is sent anywhere and no suggestion is made;
 * closing the bubble hides it until the set of reasons changes. Switched off in the debug view.
 */
const PREFIX = 'debug-candidate:';
const KEY = 'eight.candidateBubble';

export function createCandidateBubble({ getWords, getEligibility }) {
  let enabled = true,
    dismissed = null;
  try {
    enabled = localStorage.getItem(KEY) !== '0';
  } catch {}

  function describe(reason, e, w) {
    if (reason === 'same_section_three_takes' || reason === 'same_section_one_take') return w.sameSection(e.sameSection?.count ?? e.sameSection?.required ?? 3);
    if (reason === 'time_since_last_take') return w.sinceLastTake(Math.floor(e.sinceLastTakeSeconds ?? e.waitSeconds ?? 0));
    if (reason === 'stillness') return w.still(Math.floor(e.stillSeconds ?? e.waitSeconds ?? 0));
    if (reason === 'distant_repetition') {
      const groups = Array.isArray(e.distantRepetition?.groups) ? e.distantRepetition.groups : [];
      return w.repeated(Math.max(0, ...groups.map((g) => g.occurrences ?? 0)) || (e.distantRepetition?.requiredOccurrences ?? 3));
    }
    return reason;
  }

  let met = new Set(), // reasons in the last check
    fresh = [], // reasons met most recently: said first
    visible = false,
    gapUntil = 0;
  return {
    /**
     * A stand-in agent for the character, or null when there is nothing to say. When another condition is met
     * while the bubble is up, the character steps away and comes back with it, so each new condition is noticed.
     */
    agent() {
      const e = getEligibility();
      if (!enabled || !e?.candidate || !Array.isArray(e.reasons) || !e.reasons.length) {
        if (!e?.candidate) {
          dismissed = null; // the next time conditions are met, show it again
          met = new Set();
        }
        visible = false;
        return null;
      }
      const added = e.reasons.filter((r) => !met.has(r));
      if (added.length) {
        fresh = added;
        if (visible) gapUntil = Date.now() + 400;
      }
      met = new Set(e.reasons);
      const key = [...e.reasons].sort().join(',');
      if (dismissed === key || Date.now() < gapUntil) {
        visible = false;
        return null;
      }
      visible = true;
      const w = getWords().candidate;
      const ordered = [...fresh.filter((r) => met.has(r)), ...e.reasons.filter((r) => !fresh.includes(r))];
      return {
        state: 'debug_candidate',
        proposal: { id: PREFIX + key, kind: 'suggestion', debug: true, title: `${w.prefix} ${ordered.map((r) => describe(r, e, w)).join(' · ')}` },
      };
    },
    /** Closes the bubble if `id` is its proposal. */
    dismiss(id) {
      if (typeof id !== 'string' || !id.startsWith(PREFIX)) return false;
      dismissed = id.slice(PREFIX.length);
      return true;
    },
    get enabled() {
      return enabled;
    },
    setEnabled(on) {
      enabled = on;
      dismissed = null;
      try {
        localStorage.setItem(KEY, on ? '1' : '0');
      } catch {}
    },
  };
}
