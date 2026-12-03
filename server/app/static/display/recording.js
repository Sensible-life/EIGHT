import { $ } from './dom.js';
import { acquireCapture, releaseCapture } from './capture-lock.js';
/**
 * The display records one webcam take at a time; the server converts it to MP4.
 * Stopping a take frees the camera at once: its upload runs in the background, tagged with its own take id,
 * so the next take can start while earlier ones are still transferring.
 */
export function createWebcamRecorder({ video, room, isCamera, send, onStart, onStop }) {
  let active = null, // { take, recorder, chunks, startedAt, limit }
    captureState = 'Ready';
  const uploads = new Set();
  const updateCapture = () => {
    const badge = $('record-indicator');
    const recording = active?.recorder.state === 'recording';
    captureState = recording
      ? `● REC · ${Math.floor((performance.now() - active.startedAt) / 1000)}s`
      : uploads.size ? `Saving ${uploads.size} video${uploads.size > 1 ? 's' : ''}…` : 'Ready';
    if (recording && uploads.size) captureState += ` · saving ${uploads.size}`;
    badge.classList.toggle('hidden', captureState === 'Ready');
    badge.textContent = captureState;
  };
  const indicatorTimer = setInterval(updateCapture, 250);
  const recordEvent = (state, take, message, motionWindows) => {
    send({ type: 'record_event', state, take, message, ...(motionWindows ? { motionWindows } : {}) });
    if (state === 'error') {
      captureState = `Recording error: ${message ?? 'Unknown error'}`;
      $('record-indicator').textContent = captureState;
    }
  };
  async function upload(take, blob) {
    uploads.add(take);
    updateCapture();
    try {
      const response = await fetch(`/projection/recordings/${room}/${take}`, { method: 'POST', body: blob });
      if (!response.ok) throw new Error(response.status === 410 ? 'Recording was released.' : 'Could not transfer webcam recording.');
      recordEvent('saved', take);
    } catch (e) {
      recordEvent('error', take, e.message);
    } finally {
      uploads.delete(take);
      updateCapture();
    }
  }
  const recordCommand = async (p) => {
    const take = p.take;
    try {
      if (p.action === 'start') {
        if (!isCamera() || !video.srcObject || active) throw new Error('Webcam is not ready.');
        if (!acquireCapture('practice')) throw new Error('Stop the inspector recording first.');
        const mimeType = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
        const recorder = new MediaRecorder(video.srcObject, mimeType ? { mimeType } : undefined);
        const current = { take, recorder, chunks: [], startedAt: performance.now(), limit: null };
        active = current;
        recorder.ondataavailable = (e) => {
          if (e.data.size) current.chunks.push(e.data);
        };
        recorder.onerror = () => recordEvent('error', take, 'Webcam recording failed.');
        recorder.onstart = () => {
          onStart?.();
          current.startedAt = performance.now();
          recordEvent('started', take);
          current.limit = setTimeout(() => {
            if (recorder.state === 'recording') recorder.stop();
          }, 60000);
        };
        recorder.onstop = () => {
          if (current.limit) clearTimeout(current.limit);
          // Hand the camera back before uploading: the next take must not wait for this transfer.
          const blob = new Blob(current.chunks, { type: recorder.mimeType });
          const windows = onStop?.(current.startedAt / 1000) ?? [];
          if (active === current) active = null;
          releaseCapture('practice');
          recordEvent('stopped', take, undefined, windows);
          void upload(take, blob);
        };
        recorder.start(1000);
      } else if (p.action === 'stop' && active?.take === take && active.recorder.state === 'recording') active.recorder.stop();
    } catch (e) {
      if (!active || active.recorder.state === 'inactive') {
        active = null;
        releaseCapture('practice');
      }
      recordEvent('error', take, e.message);
    }
  };

  function interrupt() {
    if (active?.recorder.state === 'recording') {
      active.recorder.stop(); // the upload still runs; the server keeps the take while the phone is connected
      captureState = 'Recording interrupted · connection lost';
    }
  }
  addEventListener('pagehide', () => {
    clearInterval(indicatorTimer);
    if (active?.limit) clearTimeout(active.limit);
  });
  return {
    handleCommand: recordCommand,
    interrupt,
    get isRecording() {
      return active?.recorder.state === 'recording';
    },
    get state() {
      return captureState;
    },
  };
}
