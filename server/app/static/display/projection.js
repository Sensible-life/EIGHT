const grid = document.getElementById('grid'),
  status = document.getElementById('status');
for (let i = 0; i < 64; i++) {
  const el = document.createElement('div');
  el.className = 'cell';
  grid.appendChild(el);
}
let timer;
function clear() {
  for (const el of grid.children) el.style.background = '#161020';
}
function connect() {
  const room = location.pathname.split('/').pop(),
    socket = new WebSocket(
      `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/projection/ws/${room}/view`,
    );
  socket.onopen = () => (status.textContent = 'Waiting for a session');
  socket.onmessage = (e) => {
    const data = JSON.parse(e.data);
    clearTimeout(timer);
    if (!data.active || data.cells.length !== 64) {
      clear();
      status.textContent = 'Waiting for camera analysis';
      return;
    }
    data.cells.forEach(
      (v, i) =>
        (grid.children[i].style.background = `rgba(226,56,236,${0.08 + 0.92 * Math.sqrt(v)})`),
    );
    status.textContent = data.calibrated
      ? 'Foot positions · calibrated floor area'
      : 'Foot positions · camera view, not calibrated';
    timer = setTimeout(() => {
      clear();
      status.textContent = 'Waiting for connection';
    }, 3000);
  };
  socket.onclose = () => {
    clear();
    status.textContent = 'Disconnected · reconnecting';
    setTimeout(connect, 2000);
  };
}
connect();
