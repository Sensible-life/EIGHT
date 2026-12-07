import { summarizeLayerAlignment, type TimelineLayerAnalysis } from './timelineLayerAlignment';

/** Shared app/display summary. Evidence packets contain only recent windows, so totals
 * must be computed here from the entire retained timeline, never from that short list. */
export function layerAlignmentReport(results: TimelineLayerAnalysis[], expected = results.length) {
  const totals = summarizeLayerAlignment(results);
  const windows = results.flatMap(result => result.windows);
  const summary = {
    ...totals,
    windowCount: windows.length,
    confirmedWindows: windows.filter(window => window.confirmed).length,
    inferredWindows: windows.filter(window => window.basis === 'mix_only' && window.status === 'candidate').length,
    clippedWindows: results.reduce((n, result) => n + result.clippedWindows, 0),
  };
  let status: 'ready' | 'pending' | 'unavailable' = 'ready';
  let reason: string;
  if (results.length < expected) {
    status = 'pending';
    reason = 'Analyzing the current timeline…';
  } else if (!expected) {
    status = 'unavailable';
    reason = 'No timeline recordings yet. Save a take to your project timeline.';
  } else if (!windows.length) {
    status = 'unavailable';
    reason = results.find(result => result.status === 'unavailable')?.reason ?? 'No complete four-count movements in the retained clips.';
    if (reason === 'Layer onset analysis is unavailable') reason = 'Music rhythm features are missing. Open Practice with the updated server connected to prepare them.';
    else if (reason === 'No saved four-count trajectories') reason = 'No complete saved four-count movements. Record with music playing, then save the take.';
  } else if (!totals.matched) {
    reason = `Analyzed ${windows.length} body-part windows; no distinct instrument match yet. Comparisons are available below.`;
  } else {
    reason = `${summary.confirmedWindows} of ${windows.length} body-part windows have movement-supported matches; ${summary.inferredWindows} have capture-mix estimates.`;
  }
  const unavailable = results.filter(result => result.status === 'unavailable').length;
  if (windows.length && unavailable) reason += ` ${unavailable} project(s) still lack analysis data.`;
  return { status, reason, summary };
}
