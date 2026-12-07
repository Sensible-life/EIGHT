// How busy the display page keeps the browser's main thread: opens the page in headless Edge, waits for it to
// settle, then reads the renderer's task time over a window. Usage: node scripts/display-perf.cjs <url> [seconds=20]
// EDGE=<path to msedge or chrome> overrides the browser. Needs Node 22 (global fetch and WebSocket).
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const url = process.argv[2];
const seconds = Number(process.argv[3] ?? 20);
if (!url || !(seconds > 0)) {
  console.error('usage: node scripts/display-perf.cjs <url> [seconds=20]');
  process.exit(2);
}
const edge = process.env.EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const port = 9333;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'display-perf-'));
  const browser = spawn(edge, ['--headless=new', `--remote-debugging-port=${port}`, '--window-size=1280,720',
    '--no-first-run', '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${profile}`, url], { stdio: 'ignore' });
  try {
    let page = null;
    for (let i = 0; i < 50 && !page; i++) {
      await sleep(200);
      try {
        page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
      } catch {}
    }
    if (!page) throw new Error('the browser did not open a page');
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
    let id = 0;
    const waiting = new Map();
    socket.onmessage = (e) => {
      const message = JSON.parse(e.data);
      waiting.get(message.id)?.(message.result);
      waiting.delete(message.id);
    };
    const call = (method, params = {}) => new Promise((done) => {
      waiting.set(++id, done);
      socket.send(JSON.stringify({ id, method, params }));
    });
    const taskTime = async () => (await call('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value;
    await call('Performance.enable');
    await sleep(10000); // the page loads its model and fonts and starts dancing
    const t0 = await taskTime(), at0 = performance.now();
    await sleep(seconds * 1000);
    const busy = (await taskTime()) - t0, wall = (performance.now() - at0) / 1000;
    console.log(`main-thread busy: ${((100 * busy) / wall).toFixed(1)}% over ${Math.round(wall)} s`);
    socket.close();
  } finally {
    browser.kill();
    await sleep(1000);
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    } catch {} // Edge's helper processes may still hold a file; the profile is in the temp folder
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
