import { $ } from './dom.js';
/** The display owns one webcam take; the server owns MP4 conversion. */
export function createWebcamRecorder({ video, room, isCamera, send }) {
  let recorder = null,
    chunks = [],
    recordingTake = null,
    captureState = 'Ready',
    captureStarted = 0,
    recordingLimit = null;
  const updateCapture = (state) => {
    captureState = state;
    const badge = $('record-indicator');
    badge.classList.toggle('hidden', state === 'Ready');
    badge.textContent = state;
  };
  const indicatorTimer = setInterval(() => {
    if (recorder?.state === 'recording')
      updateCapture(`● REC · ${Math.floor((performance.now() - captureStarted) / 1000)}s`);
  }, 250);
  const recordEvent = (state, message) => {
    if (state === 'started') {
      captureStarted = performance.now();
      updateCapture('● REC · 0s');
    } else if (state === 'stopped') updateCapture('Transferring video…');
    else if (state === 'saved') updateCapture('Recording ready');
    else if (state === 'error') updateCapture(`Recording error: ${message ?? 'Unknown error'}`);
    send({ type: 'record_event', state, take: recordingTake, message });
  };
  const recordCommand = async (p) => {
    try {
      if (p.action === 'start') {
        recordingTake = p.take;
        if (!isCamera() || !video.srcObject || recorder?.state === 'recording')
          throw new Error('Webcam is not ready.');
        chunks = [];
        const mimeType = [
          'video/webm;codecs=vp9',
          'video/webm;codecs=vp8',
          'video/webm',
          'video/mp4',
        ].find((t) => MediaRecorder.isTypeSupported(t));
        recorder = new MediaRecorder(video.srcObject, mimeType ? { mimeType } : undefined);
        recorder.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data);
        };
        recorder.onerror = () => recordEvent('error', 'Webcam recording failed.');
        recorder.onstart = () => {
          recordEvent('started');
          recordingLimit = setTimeout(() => {
            if (recorder?.state === 'recording') recorder.stop();
          }, 60000);
        };
        recorder.onstop = async () => {
          if (recordingLimit) clearTimeout(recordingLimit);
          try {
            recordEvent('stopped');
            const response = await fetch(`/projection/recordings/${room}/${recordingTake}`, {
              method: 'POST',
              body: new Blob(chunks, { type: recorder.mimeType }),
            });
            if (!response.ok) throw new Error('Could not transfer webcam recording.');
            recordEvent('saved');
          } catch (e) {
            recordEvent('error', e.message);
          } finally {
            recorder = null;
            chunks = [];
          }
        };
        recorder.start(1000);
      } else if (p.action === 'stop' && recorder?.state === 'recording' && p.take === recordingTake)
        recorder.stop();
    } catch (e) {
      recordEvent('error', e.message);
    }
  };

  function interrupt() {
    if (recorder?.state === 'recording') {
      recorder.stop();
      updateCapture('Recording interrupted · connection lost');
    }
  }
  addEventListener('pagehide', () => {
    clearInterval(indicatorTimer);
    if (recordingLimit) clearTimeout(recordingLimit);
  });
  return {
    handleCommand: recordCommand,
    interrupt,
    get state() {
      return captureState;
    },
  };
}
