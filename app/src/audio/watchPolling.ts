/** Wake immediately on watch input; retain periodic polling if a wake-up is lost.
 * One request at a time. After commands, promptly publish the updated phone state. */
export function startWatchPolling(task: () => Promise<boolean>, intervalMs = 500) {
  let stopped = false, running = false, again = false;
  let followup: ReturnType<typeof setTimeout> | undefined;
  async function run(urgent = false) {
    if (stopped) return;
    if (running) { if (urgent) again = true; return; }
    clearTimeout(followup);
    running = true;
    let changed = false;
    try { changed = await task(); }
    finally {
      running = false;
      if (!stopped && (again || changed)) {
        again = false;
        followup = setTimeout(() => { void run(); }, 30);
      }
    }
  }
  const interval = setInterval(() => { void run(); }, intervalMs);
  void run();
  return {
    wake: () => { void run(true); },
    stop: () => { stopped = true; clearInterval(interval); clearTimeout(followup); },
  };
}
