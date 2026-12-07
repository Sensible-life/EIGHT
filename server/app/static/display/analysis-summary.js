const PARTS = {arm_l:'Left arm', arm_r:'Right arm', torso:'Torso', leg_l:'Left leg', leg_r:'Right leg'};
const percent = value => `${Math.round(value * 100)}%`;

export function analysisSummaryRows(alignment, body) {
  return {
    body: Object.entries(body?.shares ?? {}).filter(([part, share]) => PARTS[part] && Number.isFinite(share))
      .map(([part, share]) => [PARTS[part], percent(share)]),
    layers: (alignment?.summary?.layers ?? []).map(row => [row.stem.replaceAll('_', ' '), `${percent(row.share)}${row.mixSeconds > 0 ? ' · includes mix estimate' : ''}`]),
    reason: alignment?.reason ?? (alignment ? 'This app version did not send a timeline summary. Reload the development app.'
      : 'Waiting for analysis from the phone. Open Practice in the app. If this persists, restart the updated server and reload the app.'),
    coverage: alignment?.summary ? `${alignment.summary.windowCount} body-part windows · ${percent(alignment.summary.coverage)} of analyzed time attributed` : '',
  };
}

export function createAnalysisSummary(container) {
  let alignment = null, body = null, connected = false, signature = '';
  function render() {
    const rows = analysisSummaryRows(alignment, body);
    const next = JSON.stringify([rows, connected]);
    if (signature === next) return;
    signature = next;
    container.replaceChildren();
    const append = (tag, text, cls) => {
      const node = document.createElement(tag); node.textContent = text;
      if (cls) node.className = cls;
      container.append(node); return node;
    };
    if (!connected) append('p', 'Disconnected · showing the last received result', 'analysis-note');
    append('p', 'Body use');
    if (!rows.body.length) append('p', 'No usable saved timeline motion data.', 'analysis-note');
    for (const row of rows.body) {
      const line = append('div', row[0], 'analysis-row');
      const value = document.createElement('strong'); value.textContent = row[1]; line.append(value);
    }
    append('p', 'Music & movement');
    append('p', rows.reason, 'analysis-note');
    for (const row of rows.layers) {
      const line = append('div', row[0], 'analysis-row');
      const value = document.createElement('strong'); value.textContent = row[1]; line.append(value);
    }
    if (rows.coverage) append('p', rows.coverage, 'analysis-note');
  }
  render();
  return {
    alignment(value) { alignment = value; render(); },
    body(value) { body = value; render(); },
    connected(value) { connected = value; render(); },
  };
}
