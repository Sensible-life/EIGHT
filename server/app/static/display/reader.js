import { $, fill, pct } from './dom.js';
import { ROOM_RE } from './session.js';
import { createWebcamRecorder } from './recording.js';
export async function startReader({ session, state, notice, answer, setHold, inspector }) {
  const { isDemo, joined, room, wsBase } = session;
  const lib = await import('/static/tracking.js'),
    { DisplayTracker, webPoseEvent, SKELETON_EDGES } = lib;
  const VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const MODEL =
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task';
  const tracker = new DisplayTracker(),
    video = $('video'),
    overlay = $('overlay');
  $('room-link').href = `/display/${room}`;
  $('room-link').textContent = `Viewer only (no camera) · ${location.origin}/display/${room}`;

  // the page's reading goes to the room: publish (alone) or camera (in a phone session)
  let sender = null,
    frame = null,
    phone = null,
    phoneAt = 0;
  // Recording for the phone (in a phone session): the phone sends start / stop through the room, this page records the
  // webcam and uploads the take; the server converts it and the phone can save it.
  const recording = createWebcamRecorder({
    video,
    room,
    isCamera: () => camera,
    onStart: () => {
      tracker.resetMovement();
      frame = null; // never publish the cached movement from before this take
    },
    onStop: (origin) => tracker.recordedWindows().map(({sampleCamera, ...w}) => ({ ...w, videoTimes: sampleCamera?.map(t => Math.round(Math.max(0, t - origin) * 1000) / 1000) })),
    send: (packet) => {
      if (sender?.readyState === WebSocket.OPEN) sender.send(JSON.stringify(packet));
    },
  });
  let previewUntil=0;
  const previewCanvas=document.createElement('canvas');
  setInterval(()=>{
    if(!joined || performance.now()>previewUntil || sender?.readyState!==WebSocket.OPEN || sender.bufferedAmount>65536 || video.readyState<2 || !video.videoWidth) return;
    previewCanvas.width=320; previewCanvas.height=Math.round(320*video.videoHeight/video.videoWidth);
    previewCanvas.getContext('2d').drawImage(video,0,0,previewCanvas.width,previewCanvas.height);
    const image=previewCanvas.toDataURL('image/jpeg',.5);
    if(image.length<65000) sender.send(JSON.stringify({type:'camera_preview',image}));
  },1000);
  const isAsking = () => state.proposalKind === 'help';
  const openSender = () => {
    sender = new WebSocket(`${wsBase}/${joined ? 'camera' : 'publish'}${isDemo ? '?demo=1' : ''}`); // a demo room asks sooner
    sender.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data),
          p = data.phone;
        if (p) {
          phone = p;
          phoneAt = performance.now();
        }
        if (data.type === 'preview_request') previewUntil=performance.now()+(data.enabled?3000:0);
        if (data.type === 'record_command') void recording.handleCommand(data);
      } catch {}
    };
    sender.onclose = (e) => {
      recording.interrupt();
      if (e.code === 1008 && joined) {
        state.sticky = true;
        notice('taken');
        return;
      }
      setTimeout(openSender, 2000);
    };
  };
  openSender();
  setInterval(() => {
    if (sender?.readyState === WebSocket.OPEN && frame) {
      const packet = { ...frame.packet, recording: recording.isRecording };
      sender.send(JSON.stringify(packet));
      inspector?.webcam(packet);
    }
  }, 250);
  if (!joined && !isDemo)
    setInterval(async () => {
      // phone sessions on this server without a camera: one click joins
      try {
        const { rooms } = await (await fetch('/movement/rooms')).json(),
          box = $('phone-line');
        box.textContent = rooms.length ? 'Phone session found: ' : '';
        for (const r of rooms) {
          if (!ROOM_RE.test(r)) continue;
          const a = document.createElement('a');
          a.href = `/display?room=${r}`;
          a.textContent = `join ${r.slice(0, 4)}… as its camera `;
          box.appendChild(a);
        }
      } catch {}
    }, 3000);

  let beat = null,
    beatFrom = 0;
  $('bpm').oninput = (e) => {
    const bpm = Number(e.target.value);
    beat = bpm >= 40 && bpm <= 240 ? 60 / bpm : null;
    beatFrom = performance.now();
  };
  // Never extrapolate a stale phone clock or invent a tempo for a connected song.
  const musicState = (tMs) => {
    if (joined) {
      if (!phone || tMs - phoneAt > 1000 || !phone.playing || !Number.isFinite(phone.position) || !Number.isFinite(phone.rate))
        return { musicT: null, beatS: null, playing: false, beatWindows: [] };
      let position = phone.position + Math.max(0, tMs - phoneAt) / 1000 * phone.rate;
      // After an unseen loop wrap, wait for the next phone snapshot rather than infer across it.
      if (phone.loop && position >= phone.loop.end) return { musicT: null, beatS: null, playing: false, beatWindows: [] };
      const windows = phone.beatWindows ?? [], current = windows.find(w => position >= w.start && position < w.end);
      return { musicT: position, beatS: current ? (current.end - current.start) / 4 : null,
        beatTimes: current?.beats, playing: true, rate: phone.rate, beatWindows: windows };
    }
    if (!beat) return { musicT: null, beatS: null, playing: true, beatWindows: [] };
    const position = Math.max(0, (tMs - beatFrom) / 1000), length = beat * 4;
    const start = Math.floor(position / length) * length;
    return { musicT: position, beatS: beat, playing: true, rate: 1, beatWindows: [{ start, end: start + length }, { start: start + length, end: start + 2 * length }] };
  };
  const mirror = (on) => {
    for (const el of [video, overlay]) el.style.transform = on ? 'scaleX(-1)' : 'none';
  };

  let camera = false,
    delegate = '—',
    frames = 0,
    fps = 0,
    fpsAt = performance.now(),
    rowsAt = -Infinity; // rowsAt: debug numbers last drawn
  let inputLine = () =>
    `${camera ? 'webcam' : video.src ? 'video file' : 'none'} · ${fps} fps · ${delegate}`;
  /** One frame of the dancer through the tracker; then the O answer, the notices and the debug view. */
  const read = (event, music) => {
    frame = tracker.step(event, { ...music, asking: isAsking() });
    if (frame.answer.yes) answer('accept');
    setHold(isAsking() ? frame.answer.progress : 0);
    if (!state.sticky) {
      const s = frame.status?.state;
      if (s === 'calibrating' && frame.pose)
        notice('standStill', Math.round(20 * frame.status.progress) / 20);
      else if (!frame.pose && s !== 'tracking') notice('stepIn');
      else notice(null);
    }
    frames++;
    if (event.tMs - fpsAt >= 1000) {
      fps = Math.round((frames * 1000) / (event.tMs - fpsAt));
      frames = 0;
      fpsAt = event.tMs;
    }
    if (state.debugOpen) drawDebug(frame);
  };
  if (isDemo) {
    dance();
    return;
  }

  // The demo: a scripted dancer instead of the camera (app/src/tracking/figures.ts). It stands still to calibrate,
  // dances with the arms only, answers the character with an O, then tries what it suggested. Everything after the
  // figure is the real reading: the same tracker, words, guide and screen as with the webcam.
  function dance() {
    const { demoFigure, figureEvent, BEAT_S, DEMO_TRY_S } = lib,
      start = performance.now();
    let cue = 'still',
      since = start,
      askedAt = null,
      seq = 0,
      idea = null,
      ideaAt = 0;
    const go = (next, now) => {
      if (next !== cue) {
        cue = next;
        since = now;
      }
    };
    mirror(true);
    inputLine = () => `scripted dancer · ${cue} · ${fps} fps`;
    setInterval(() => {
      const now = performance.now(),
        t = (now - since) / 1000,
        asking = isAsking();
      const offered =
        state.proposalKind === 'suggestion' ? state.lastData?.agent?.proposal?.target : null;
      askedAt = asking ? (askedAt ?? now) : null;
      if (cue === 'still' && t >= 4) go('dance', now);
      else if (asking && cue !== 'yes' && now - askedAt >= 1500)
        go('yes', now); // a moment to see the question, then the O
      else if (cue === 'yes' && !asking) {
        go('dance', now);
        idea = offered;
        ideaAt = now + 3000;
      } // the yes went through: read the idea first
      else if (idea && cue === 'dance' && now >= ideaAt) {
        go(idea, now);
        idea = null;
      } // then try it
      else if (!['still', 'dance', 'yes'].includes(cue) && t >= DEMO_TRY_S) go('dance', now);
      const musicT = (now - start) / 1000, length = BEAT_S * 4, boundary = Math.floor(musicT / length) * length;
      read(figureEvent(now, ++seq, demoFigure(cue, (now - since) / 1000)), {
        musicT, beatS: BEAT_S, playing: true, rate: 1,
        beatWindows: [{ start: boundary, end: boundary + length }, { start: boundary + length, end: boundary + 2 * length }],
      });
    }, 1000 / 30);
  }

  const startCamera = async () => {
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        camera = false;
        state.sticky = true;
        notice('insecureCamera');
        return;
      } // a camera needs localhost or https
      video.removeAttribute('src');
      video.loop = false;
      video.srcObject = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      await video.play();
      camera = true;
      mirror(true);
      tracker.reset();
      state.sticky = false;
      notice(null);
    } catch (e) {
      camera = false;
      state.sticky = true;
      notice(e?.name === 'NotAllowedError' ? 'permission' : 'noCamera');
    }
  };
  $('use-camera').onclick = () => void startCamera();
  $('file').onchange = (e) => {
    // a dance video instead of the webcam: same model, same reading; the file stays in this page
    const file = e.target.files?.[0];
    if (!file) return;
    video.srcObject?.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
    video.src = URL.createObjectURL(file);
    video.loop = true;
    mirror(false);
    tracker.reset();
    state.sticky = false;
    notice(null);
    void video.play();
  };

  let landmarker;
  try {
    notice('loading');
    const { FilesetResolver, PoseLandmarker } = await import(`${VISION}/vision_bundle.mjs`);
    const fileset = await FilesetResolver.forVisionTasks(`${VISION}/wasm`);
    const create = (d) =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL, delegate: d },
        runningMode: 'VIDEO',
        numPoses: 1,
      });
    try {
      landmarker = await create('GPU');
      delegate = 'GPU';
    } catch {
      landmarker = await create('CPU');
      delegate = 'CPU';
    }
    notice(null);
  } catch {
    notice('noModel');
    return;
  }
  await startCamera();

  let last = -1,
    seq = 0;
  const detect = () => {
    if (video.readyState < 2 || !video.videoWidth || video.currentTime === last) return;
    if (video.currentTime < last) tracker.reset(); // the video looped: start over, calibrate again
    last = video.currentTime;
    const tMs = performance.now(),
      res = landmarker.detectForVideo(video, tMs),
      done = performance.now();
    const event = webPoseEvent({
      tMs,
      seq: ++seq,
      nowMs: done,
      wallMs: Date.now(),
      latencyMs: done - tMs,
      aspect: video.videoWidth / video.videoHeight,
      image: res.landmarks?.[0],
      world: res.worldLandmarks?.[0],
    });
    read(event, musicState(tMs));
  };
  // Once per new camera frame where the browser can say so (no polling at the screen's refresh rate); otherwise per screen frame.
  if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
    const onFrame = () => {
      video.requestVideoFrameCallback(onFrame);
      detect();
    };
    video.requestVideoFrameCallback(onFrame);
  } else {
    const loop = () => {
      requestAnimationFrame(loop);
      detect();
    };
    loop();
  }

  function drawDebug(f) {
    // the webcam's picture under its skeleton; the demo's figure alone (3:4, like the scripted frame)
    const [w, h] = isDemo ? [480, 640] : [video.videoWidth, video.videoHeight];
    if (overlay.width !== w || overlay.height !== h) {
      overlay.width = w;
      overlay.height = h;
    }
    const g = overlay.getContext('2d');
    g.clearRect(0, 0, w, h);
    if (isDemo) {
      g.fillStyle = '#120f22';
      g.fillRect(0, 0, w, h);
    }
    if (f.pose) {
      g.lineWidth = Math.max(3, overlay.width / 160);
      g.lineCap = 'round';
      for (const [a, b] of SKELETON_EDGES) {
        const p = f.pose.lm[a],
          q = f.pose.lm[b];
        if (!p || !q) continue;
        g.strokeStyle = p[2] < 0.5 || q[2] < 0.5 ? '#b7a6f040' : '#b7a6f0';
        g.beginPath();
        g.moveTo(p[0] * overlay.width, p[1] * overlay.height);
        g.lineTo(q[0] * overlay.width, q[1] * overlay.height);
        g.stroke();
      }
    }
    const now = performance.now();
    if (now - rowsAt < 250) return; // the skeleton every frame, the numbers 4 times a second (rebuilding rows every frame costs layout)
    rowsAt = now;
    const seg = f.usage.recent?.segments,
      lv = f.usage.recent?.level,
      parts = f.label?.parts ?? {};
    fill($('debug-values'), [
      ['Recording', recording.state],
      ['Input', inputLine()],
      [
        'Tracker',
        `${f.status?.state ?? '—'}${f.status?.state === 'calibrating' ? ` ${pct(f.status.progress)}` : ''}`,
      ],
      [
        'Parts (30 s)',
        seg
          ? Object.entries(seg)
              .map(([k, v]) => `${k} ${pct(v)}`)
              .join(' · ')
          : '—',
      ],
      [
        'Unknown',
        Object.entries(parts)
          .filter(([, p]) => p.kind === null)
          .map(([k]) => k)
          .join(' · ') || 'none',
      ],
      ['Height', lv ? `low ${pct(lv.low)} · mid ${pct(lv.mid)} · high ${pct(lv.high)}` : '—'],
      ['Lacking', f.lacking.join(' · ') || 'none'],
      [
        'Motion similarity',
        f.packet.repetition?.matches?.map((m) => `${m.part} ${pct(m.similarity)} · ${m.relation}${m.mirrored ? ' · mirrored' : ''}`).join(' | ') || (f.packet.repetition?.status === 'waiting_for_beat' ? 'waiting for playing music and beat data' : 'collecting four counts'),
      ],
      ['Tried (8 ct)', (f.packet.explored ?? []).join(' · ') || 'none'],
      [
        'O answer',
        f.answer.progress > 0 ? pct(f.answer.progress) : isAsking() ? 'waiting for an O' : '—',
      ],
    ]);
  }
}
