import { evidenceSeconds } from './evidence-time.js';
/** Shared four-count clock, mapped through the SAME 24 samples used by the comparator. */
export function phaseTime(times, phase) {
  const index = Math.max(0, Math.min(23, (phase / 4) * 23));
  const lo = Math.min(22, Math.floor(index)),
    f = index - lo;
  return times[lo] + (times[lo + 1] - times[lo]) * f;
}
export function createPairedVideo(host, sources) {
  const make = (tag, text) => {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    return n;
  };
  const box = make('div'),
    grid = make('div');
  grid.className = 'evidence-pair';
  box.append(grid);
  const videos = sources.map((source) => {
    const column = make('div');
    column.append(make('h4', source.title));
    const video = make('video');
    video.src = source.url;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.className = 'compare-video';
    video.style.maxHeight = '45vh';
    video.style.objectFit = 'contain';
    if (source.mirrored) video.style.transform = 'scaleX(-1)';
    column.append(video);
    grid.append(column);
    return video;
  });
  const controls = make('div');
  controls.className = 'inspect-actions';
  const play = make('button', 'Play both'),
    repeat = make('input');
  repeat.type = 'checkbox';
  repeat.checked = true;
  const loopLabel = make('label', 'Loop four counts ');
  loopLabel.append(repeat);
  const speed = make('select');
  speed.setAttribute('aria-label', 'Comparison playback speed');
  for (const rate of [1, 0.5, 0.25])
    speed.add(new Option(`${rate}×`, String(rate)));
  const reflect = make('input');
  reflect.type = 'checkbox';
  reflect.checked = sources.some((s) => s.mirrored);
  const mirrorLabel = make('label', 'Show reflection used in comparison ');
  mirrorLabel.append(reflect);
  reflect.onchange = () =>
    videos.forEach((v, i) => {
      v.style.transform =
        reflect.checked && sources[i].mirrored ? 'scaleX(-1)' : '';
    });
  const range = make('input');
  range.type = 'range';
  range.min = '0';
  range.max = '4';
  range.step = '.01';
  range.value = '0';
  range.style.width = '100%';
  range.setAttribute('aria-label', 'Shared four-count phase');
  const info = make('p', 'Loading both four-count clips…');
  info.setAttribute('aria-live', 'polite');
  controls.append(play, loopLabel, speed, mirrorLabel);
  box.append(controls, range, info);
  host.append(box);
  let phase = 0,
    playing = false,
    disposed = false,
    frame = 0,
    last = 0,
    seeking = false,
    version = 0,
    corrected = 0;
  const duration = Math.max(
    ...sources.map((s) => s.sampleTimes[23] - s.sampleTimes[0]),
  );
  const pause = () => {
    playing = false;
    seeking = false;
    version++;
    videos.forEach((v) => v.pause());
    play.textContent = 'Play both';
  };
  const ready = () => videos.every((v) => v.readyState >= 2);
  function label() {
    range.value = String(phase);
    info.textContent = `Count ${Math.min(4, Math.floor(phase) + 1)} · phase ${phase.toFixed(2)}/4 · ${sources.map((s, i) => `${i ? 'B' : 'A'} source ${evidenceSeconds(s.sourceStart + phaseTime(s.sampleTimes, phase))}`).join(' / ')} · synchronized by musical phase, muted`;
  }
  async function seek(value) {
    pause();
    phase = Math.max(0, Math.min(4, value));
    seeking = true;
    const token = version;
    try {
      await Promise.all(
        videos.map(
          (video, i) =>
            new Promise((resolve, reject) => {
              const at = Math.min(
                Math.max(0, video.duration - 0.04),
                phaseTime(sources[i].sampleTimes, phase),
              );
              if (
                Math.abs(video.currentTime - at) < 0.001 &&
                video.readyState >= 2
              ) {
                resolve();
                return;
              }
              const done = (error) => {
                clearTimeout(timer);
                video.removeEventListener('seeked', ok);
                video.removeEventListener('error', fail);
                error ? reject(error) : resolve();
              };
              const ok = () => done(),
                fail = () => done(new Error('Could not decode evidence video'));
              const timer = setTimeout(
                () => done(new Error('Video seek timed out')),
                10000,
              );
              video.addEventListener('seeked', ok, { once: true });
              video.addEventListener('error', fail, { once: true });
              video.currentTime = at;
            }),
        ),
      );
      if (!disposed && version === token) {
        label();
        return true;
      }
      return false;
    } catch (error) {
      if (!disposed) info.textContent = error.message;
    } finally {
      if (version === token) seeking = false;
    }
  }
  async function start() {
    if (disposed || seeking || !ready()) return;
    if (phase >= 3.999) await seek(0);
    const token = ++version;
    try {
      await Promise.all(videos.map((v) => v.play()));
      if (disposed || version !== token) {
        if (!playing) videos.forEach((v) => v.pause());
        return;
      }
      playing = true;
      last = performance.now();
      play.textContent = 'Pause both';
    } catch (error) {
      pause();
      info.textContent = `Playback unavailable: ${error.message}`;
    }
  }
  play.onclick = () => {
    if (playing) pause();
    else void start();
  };
  range.oninput = () => {
    void seek(Number(range.value));
  };
  const ticks = make('div');
  ticks.className = 'inspect-actions';
  const countButtons = [];
  for (let count = 0; count < 4; count++) {
    const b = make('button', `Count ${count + 1}`);
    b.disabled = true;
    b.onclick = () => void seek(count);
    countButtons.push(b);
    ticks.append(b);
  }
  box.append(ticks);
  let loaded = false;
  for (const video of videos) {
    video.addEventListener('loadeddata', () => {
      if (disposed) return;
      play.disabled = !ready();
      range.disabled = !ready();
      countButtons.forEach((b) => {
        b.disabled = !ready();
      });
      if (ready() && !loaded) {
        loaded = true;
        void seek(0);
      }
    });
    video.addEventListener('error', () => {
      if (disposed) return;
      pause();
      info.textContent =
        'Video evidence unavailable or expired. Request the comparison again.';
    });
  }
  play.disabled = true;
  range.disabled = true;
  function tick(now) {
    if (disposed) return;
    frame = requestAnimationFrame(tick);
    if (!playing || seeking) return;
    // If either decoder buffers, pause BOTH clocks; require an explicit replay once ready.
    if (!ready()) {
      pause();
      info.textContent =
        'Buffering. Press Play both once both videos are ready.';
      return;
    }
    const delta = Math.min(0.1, (now - last) / 1000);
    last = now;
    phase += (delta * Number(speed.value) * 4) / duration;
    if (phase >= 4) {
      pause();
      phase = 4;
      label();
      if (repeat.checked)
        void seek(0).then((ok) => {
          if (ok && !disposed) void start();
        });
      return;
    }
    sources.forEach((source, i) => {
      const target = phaseTime(source.sampleTimes, phase),
        video = videos[i];
      const lo = Math.min(22, Math.floor((phase / 4) * 23));
      video.playbackRate = Math.max(
        0.125,
        Math.min(
          8,
          (((source.sampleTimes[lo + 1] - source.sampleTimes[lo]) * 23) /
            duration) *
            Number(speed.value),
        ),
      );
      if (Math.abs(video.currentTime - target) > 0.12 && now - corrected > 500)
        video.currentTime = target;
    });
    if (now - corrected > 500) corrected = now;
    label();
  }
  frame = requestAnimationFrame(tick);
  const dialog = document.getElementById('analysis-inspector');
  const visibility = () => {
    if (document.hidden) pause();
  };
  const pauseOnClose = () => pause();
  dialog?.addEventListener('close', pauseOnClose);
  document.addEventListener('visibilitychange', visibility);
  return {
    seek,
    pause,
    dispose() {
      disposed = true;
      pause();
      cancelAnimationFrame(frame);
      dialog?.removeEventListener('close', pauseOnClose);
      document.removeEventListener('visibilitychange', visibility);
      videos.forEach((v) => {
        v.removeAttribute('src');
        v.load();
      });
      box.remove();
    },
  };
}
