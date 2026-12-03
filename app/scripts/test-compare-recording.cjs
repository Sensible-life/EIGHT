const assert = require('node:assert/strict');
const vm = require('node:vm');
const esbuild = require('esbuild');
const { outputFiles } = esbuild.buildSync({ entryPoints: ['../server/app/static/display/video-comparison.js'], bundle: true, format: 'cjs', platform: 'node', external: ['/static/tracking.js', 'https://*'], write: false });
class Element {
  constructor() { this.value = ''; this.listeners = {}; this.textContent = ''; this.duration = 2; }
  addEventListener(name, cb) { (this.listeners[name] ??= []).push(cb); }
  dispatch(name) { for (const cb of this.listeners[name] ?? []) cb(); }
  replaceChildren() {} load() {} play() { return Promise.resolve(); }
}
const elements = {};
const get = id => elements[id] ??= new Element();
get('video').srcObject = { getVideoTracks: () => [{ readyState: 'live' }] };
let now = 0, recorder, revoked = 0;
class Recorder {
  static isTypeSupported() { return true; }
  constructor(stream, options) { this.stream = stream; this.mimeType = options?.mimeType; this.state = 'inactive'; recorder = this; }
  start() { this.state = 'recording'; this.onstart(); }
  stop() { this.state = 'inactive'; this.ondataavailable({ data: new Blob(['video']) }); this.onstop(); }
}
const sandbox = { module: { exports: {} }, exports: {}, document: { getElementById: get, documentElement: {} }, getComputedStyle: () => ({}), window: { MediaRecorder: Recorder }, MediaRecorder: Recorder, Blob, URL: { createObjectURL: () => 'blob:recorded', revokeObjectURL: () => revoked++ }, performance: { now: () => now }, setTimeout: () => 1, clearTimeout() {}, addEventListener() {}, console };
vm.runInNewContext(outputFiles[0].text, sandbox);
sandbox.module.exports.setupVideoComparison();
get('compare-record-a').onclick();
assert.equal(recorder.stream, get('video').srcObject);
assert.equal(get('compare-record-b').disabled, true);
now = 2000; get('compare-record-a').onclick();
assert.equal(get('compare-video-a').src, 'blob:recorded');
assert.equal(get('compare-end-a').value, '1.95');
get('compare-video-a').onloadedmetadata();
assert.equal(get('compare-end-a').value, '2.00');
get('compare-record-a').onclick(); now = 4000; get('compare-record-a').onclick();
assert.equal(revoked, 1, 'replacing a take releases the previous URL');
get('compare-record-b').onclick(); now = 6000; get('analysis-inspector').dispatch('close');
assert.equal(get('compare-video-b').src, undefined, 'closing the inspector discards an active take');
get('compare-record-b').onclick(); now = 8000; get('compare-record-b').onclick();
assert.equal(get('compare-video-b').src, 'blob:recorded');
assert.equal(get('compare-run').disabled, false);
console.log('PASS: webcam takes A/B, recording controls, replacement, cleanup and close cancellation');
