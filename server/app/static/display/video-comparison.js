import { evidenceSeconds } from './evidence-time.js';
import { $ } from './dom.js';
import { acquireCapture, releaseCapture } from './capture-lock.js';
import { explainMatch, explainUnavailable } from './comparison-explanation.js';
import { createPairedVideo } from './paired-video.js';
const VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task';
const parts = ['arm_l', 'arm_r', 'leg_l', 'leg_r'];
const names = { arm_l: 'Left arm', arm_r: 'Right arm', leg_l: 'Left leg', leg_r: 'Right leg' };
const joints = { left_shoulder:11, right_shoulder:12, left_elbow:13, right_elbow:14, left_wrist:15, right_wrist:16, left_hip:23, right_hip:24, left_knee:25, right_knee:26, left_ankle:27, right_ankle:28 };
const partJoints = { arm_l:[11,13,15], arm_r:[12,14,16], leg_l:[23,25,27], leg_r:[24,26,28] };
function newDiagnostics() { return { sampled:0, modelPose:0, poseConverted:0, torsoUsable:0, shoulderAnchorsVisible:0, hipAnchorsVisible:0, joints:Object.fromEntries(Object.keys(joints).map(name=>[name,{ visible:0, insideFrame:0, sumVisibility:0 }])), parts:Object.fromEntries(parts.map(part=>[part,{ usable:0 }])) }; }
function observePose(stats, result, pose) {
  stats.sampled++;
  if (result.landmarks?.[0]?.length === 33) stats.modelPose++;
  if (!pose) return;
  stats.poseConverted++;
  const ok = i => !!pose.image[i] && (pose.visibility[i] ?? 0) >= .6;
  if ([11,12,23,24].every(ok)) stats.torsoUsable++;
  if ([11,12].every(ok)) stats.shoulderAnchorsVisible++;
  if ([23,24].every(ok)) stats.hipAnchorsVisible++;
  for (const [name,i] of Object.entries(joints)) {
    const p=pose.image[i], visibility=pose.visibility[i] ?? 0, data=stats.joints[name];
    data.sumVisibility += visibility;
    if (ok(i)) data.visible++;
    if (p && p[0]>=0 && p[0]<=1 && p[1]>=0 && p[1]<=1) data.insideFrame++;
  }
  for (const part of parts) if (partJoints[part].every(ok)) stats.parts[part].usable++;
}
function finalizeDiagnostics(stats) {
  for (const value of Object.values(stats.joints)) { value.meanVisibility = stats.poseConverted ? Number((value.sumVisibility / stats.poseConverted).toFixed(3)) : null; delete value.sumVisibility; }
  return stats;
}
function seek(video, time) {
  if (Math.abs(video.currentTime - time) < .0001 && video.readyState >= 2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('Could not seek in the selected video.')), 10000);
    function finish(error) { clearTimeout(timer); video.removeEventListener('seeked', success); video.removeEventListener('error', failure); error ? reject(error) : resolve(); }
    function success() { finish(); } function failure() { finish(new Error('Video could not be decoded.')); }
    video.addEventListener('seeked', success, { once: true }); video.addEventListener('error', failure, { once: true }); video.currentTime = time;
  });
}
export function setupVideoComparison() {
  let latest = null, busy = false, version = 0, recorder = null, activeSide = null, timer = null, diagnosticReport = null;
  const urls = {}, durations = {};
  let pairedPlayer = null;
  const status = $('compare-status'), output = $('compare-results'), run = $('compare-run');
  const debug = $('compare-debug'), copyDebug = $('compare-copy-debug');
  const clearResults = () => { pairedPlayer?.dispose(); pairedPlayer=null; latest = null; diagnosticReport = null; output.replaceChildren(); debug.textContent = 'Run a comparison to see the analysis pipeline.'; copyDebug.disabled = true; };
  copyDebug.onclick = async () => {
    try { await navigator.clipboard.writeText(JSON.stringify(diagnosticReport, null, 2)); status.textContent = 'Diagnostics copied.'; }
    catch { status.textContent = 'Copy unavailable. Select and copy the diagnostics below.'; }
  };
  const preview = $('compare-preview');
  const dialog = $('analysis-inspector');
  const refreshPreview = () => { preview.srcObject = $('video').srcObject || null; if (preview.srcObject) void preview.play().catch(() => {}); };
  dialog.addEventListener('toggle', refreshPreview);
  $('inspect-open').addEventListener('click', refreshPreview);
  let discard = false;
  function stop(discardTake = false) {
    discard = discardTake;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }
  function buttons() {
    for (const side of ['a', 'b']) {
      const button = $(`compare-record-${side}`);
      button.disabled = busy || (activeSide !== null && activeSide !== side);
      button.textContent = activeSide === side ? 'Stop recording' : `Record ${side.toUpperCase()}${urls[side] ? ' again' : ''}`;
    }
    run.disabled = busy || activeSide !== null;
  }
  for (const side of ['a', 'b']) {
    const video = $(`compare-video-${side}`);
    $(`compare-record-${side}`).onclick = () => {
      if (activeSide === side) { stop(); return; }
      refreshPreview();
      const stream = $('video').srcObject;
      if (!stream?.getVideoTracks().some(track => track.readyState === 'live')) { status.textContent = 'Start the webcam on the display first.'; return; }
      if (!window.MediaRecorder) { status.textContent = 'Webcam recording is not supported in this browser.'; return; }
      if (!acquireCapture('inspector')) { status.textContent = 'Stop the current practice recording first.'; return; }
      try {
        const type = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(value => MediaRecorder.isTypeSupported(value));
        const local = new MediaRecorder(stream, type ? { mimeType: type } : undefined), chunks = [];
        recorder = local; activeSide = side; discard = false;
        let started = 0, elapsed = 0, failed = false;
        local.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        local.onerror = () => { failed = true; status.textContent = 'Webcam recording failed.'; };
        local.onstart = () => { started = performance.now(); status.textContent = `● Recording take ${side.toUpperCase()}…`; timer = setTimeout(() => stop(), 60000); };
        local.onstop = () => {
          clearTimeout(timer); releaseCapture('inspector'); recorder = null; activeSide = null; buttons();
          if (discard || failed) { if (discard) status.textContent = 'Recording discarded.'; return; }
          const blob = new Blob(chunks, { type: local.mimeType });
          if (!blob.size || elapsed < .5) { status.textContent = 'Record at least 0.5 seconds.'; return; }
          version++; clearResults();
          if (urls[side]) URL.revokeObjectURL(urls[side]);
          urls[side] = URL.createObjectURL(blob); durations[side] = elapsed;
          video.src = urls[side]; video.load();
          $(`compare-start-${side}`).value = '0';
          $(`compare-end-${side}`).value = Math.max(.5, elapsed - .05).toFixed(2);
          video.onloadedmetadata = () => {
            if (Number.isFinite(video.duration) && video.duration > 0) {
              durations[side] = video.duration;
              $(`compare-end-${side}`).value = (Math.floor(video.duration * 100) / 100).toFixed(2);
            } else {
              // Chromium WebM recordings often omit duration metadata. Seeking
              // beyond the end forces it to discover the actual seekable length.
              video.currentTime = 1e9;
              video.addEventListener('seeked', () => {
                if (Number.isFinite(video.duration) && video.duration > 0) {
                  durations[side] = video.duration;
                  $(`compare-end-${side}`).value = (Math.floor(video.duration * 100) / 100).toFixed(2);
                }
                video.currentTime = 0;
              }, { once: true });
            }
          };
          status.textContent = `Take ${side.toUpperCase()} recorded. Review the four-count range.`; buttons();
        };
        local.onstop = ((handler) => () => { elapsed = (performance.now() - started) / 1000; handler(); })(local.onstop);
        local.start(250); buttons();
      } catch (error) { recorder = null; activeSide = null; releaseCapture('inspector'); buttons(); status.textContent = `Could not start recording: ${error.message}`; }
    };
  }
  dialog.addEventListener('close', () => { if (activeSide) stop(true); preview.srcObject = null; version++; });
  addEventListener('pagehide', () => { if (activeSide) stop(true); for (const url of Object.values(urls)) URL.revokeObjectURL(url); });
  for (const side of ['a','b']) for (const edge of ['start','end']) $(`compare-${edge}-${side}`).oninput = () => { version++; clearResults(); };
  run.onclick = async () => {
    if (busy) return;
    let model;
    try {
      const input = ['a','b'].map(side => {
        const video = $(`compare-video-${side}`), startText = $(`compare-start-${side}`).value, endText = $(`compare-end-${side}`).value;
        const start = Number(startText), end = Number(endText);
        if (!urls[side] || !startText || !endText || !(start >= 0 && end > start && end <= durations[side] && end - start >= .5)) throw new Error(`Record take ${side.toUpperCase()} and select a valid range of at least 0.5 seconds.`);
        return { side, video, start, end };
      });
      busy = true; buttons(); const token = version; clearResults();
      status.textContent = 'Loading pose model…';
      const [{ FilesetResolver, PoseLandmarker }, { RepetitionTracker, summarizeRepetition, compareRecordedWindows, webPoseEvent, poseFromEvent }] = await Promise.all([import(`${VISION}/vision_bundle.mjs`), import('/static/tracking.js')]);
      const files = await FilesetResolver.forVisionTasks(`${VISION}/wasm`);
      const options = delegate => ({ baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'IMAGE', numPoses: 1 });
      try { model = await PoseLandmarker.createFromOptions(files, options('GPU')); } catch { model = await PoseLandmarker.createFromOptions(files, options('CPU')); }
      let tracker; const extracted = [], trackerReports = []; const windows = [{start:0,end:4},{start:4,end:8},{start:8,end:12}];
      const diagnostics = { A:newDiagnostics(), B:newDiagnostics() };
      let sequence = 0;
      for (const [index, item] of input.entries()) {
        tracker = new RepetitionTracker();
        item.video.pause(); let detected = 0;
        for (let i = 0; i <= 100; i++) {
          if (version !== token) throw new Error('Selection changed. Run the comparison again.');
          const sourceTime = Math.min(item.end - .001, item.start + (item.end - item.start) * i / 100);
          await seek(item.video, sourceTime);
          const synthetic = index * 4 + i * .04;
          const ms = synthetic * 1000 + 1;
          const res = model.detect(item.video);
          const event = webPoseEvent({ tMs: ms, seq: ++sequence, nowMs: ms, wallMs: 0, latencyMs: 0, aspect: item.video.videoWidth / item.video.videoHeight, image: res.landmarks?.[0], world: res.worldLandmarks?.[0] });
          const pose = poseFromEvent(event); if (pose) detected++;
          observePose(diagnostics[item.side.toUpperCase()], res, pose);
          tracker.step(synthetic, pose, event.aspect, !!pose, { musicT: synthetic, playing: true, rate: 1, beatWindows: windows });
          if (i % 10 === 0) { status.textContent = `Analyzing video ${item.side.toUpperCase()} · ${i}%`; await new Promise(r => setTimeout(r, 0)); }
        }
        item.detected = detected;
        // The endpoint belongs only to this take and closes its own four-count window.
        extracted.push(tracker.recordedWindows());
        trackerReports.push(tracker.debugSnapshot());
      }
      const result = {...tracker.snapshot(), matches:compareRecordedWindows(extracted[1],extracted[0])};
      const summary = summarizeRepetition(result.matches);
      const trackerDebug = {...tracker.debugSnapshot(), windows:trackerReports.flatMap(r=>r.windows), takes:trackerReports};
      diagnosticReport = { version:1, method:result.method, trackerStatus:result.status, thresholds:{ visibility:trackerDebug.visibilityThreshold, visibleFraction:trackerDebug.minimumVisibleFraction, movement:trackerDebug.minimumMovement }, takes:input.map(({side,start,end,detected})=>({ take:side.toUpperCase(), start,end, ...finalizeDiagnostics(diagnostics[side.toUpperCase()]), reportedPoseFrames:detected })), tracker:trackerDebug, matches:result.matches, summary, note:'Synthetic four-count windows; no actual beat grid is used. Anchor counts only show visibility; the tracker also rejects unstable scale and profile angles. No video or landmark coordinates are included.' };
      debug.textContent = JSON.stringify(diagnosticReport, null, 2); copyDebug.disabled = false;
      latest = { method: result.method, threshold: result.threshold, ranges: input.map(({side,start,end,detected}) => ({video:side.toUpperCase(),start,end,detectedFrames:detected,totalFrames:diagnostics[side.toUpperCase()].sampled})), matches: result.matches, summary, timing: 'four-count ranges normalized to equal duration', diagnostics:diagnosticReport };
      const note = document.createElement('p'); note.textContent = 'Scores are heuristic similarity measures, not probabilities. Each selected range is treated as four equal counts; no music beat is detected. Only the named limb is compared. Similarity and difference levels are diagnostic descriptions.'; output.append(note);
      for (const [label, result] of [['Arms', summary?.arms], ['Legs', summary?.legs]]) {
        const overview = document.createElement('p');
        overview.textContent = result ? `${label}: mean ${(result.meanSimilarity * 100).toFixed(1)}% · ${result.similar ? 'Similar movement candidate' : 'At least one compared side is below threshold'} · ${result.parts.length} comparable side(s); every compared side must pass${result.parts.length===1?' (single-limb evidence only)':''}${result.mirroredParts.length ? ' · reflected reference' : ''}` : `${label}: no reliable comparison`;
        output.append(overview);
      }
      for (const part of parts) {
        const match = result.matches.find(m => m.part === part), card = document.createElement('div'); card.className = 'inspect-repeat-card';
        card.textContent = match ? `${names[part]} · ${Math.round(match.similarity * 100)}% · ${match.relation.replaceAll('_',' ')}${match.mirrored ? ' · compared with opposite side' : ''}` : `${names[part]} · No reliable comparison (visibility or movement too small)`;
        if (match?.counts) {
          const explanation = explainMatch(match), summary = document.createElement('p');
          summary.textContent = explanation.summary; card.append(summary);
          for (const c of explanation.counts) {
            const detail = document.createElement('p');
            const aTime = input[0].start + (input[0].end - input[0].start) * c.previousMusic / 4;
            const bTime = input[1].start + (input[1].end - input[1].start) * (c.currentMusic - 4) / 4;
            detail.textContent = `Count ${c.count} · ${c.explanation} Evidence sample: A ${evidenceSeconds(aTime)} / B ${evidenceSeconds(bTime)}.`;
            const button = document.createElement('button'); button.textContent = `Show count ${c.count} in both videos`;
            button.onclick = () => { input[0].video.pause(); input[1].video.pause(); input[0].video.currentTime = Math.min(input[0].end - .001, aTime); input[1].video.currentTime = Math.min(input[1].end - .001, bTime); };
            card.append(detail, button);
            const frames = document.createElement('div'); frames.className = 'inspect-evidence-pair'; frames.style.display='flex'; frames.style.gap='8px';
            for (const [index,t] of [[0,aTime],[1,bTime]]) {
              if(version!==token) throw new Error('Selection changed. Run the comparison again.');
              await seek(input[index].video,Math.min(input[index].end-.001,t));
              const canvas=document.createElement('canvas'); canvas.width=320; canvas.height=Math.round(320*input[index].video.videoHeight/input[index].video.videoWidth);
              const ctx=canvas.getContext('2d');
              if(index===0 && match.mirrored) {ctx.translate(canvas.width,0);ctx.scale(-1,1);}
              ctx.drawImage(input[index].video,0,0,canvas.width,canvas.height);
              // Highlight only the compared limb. Detect this actual evidence frame,
              // rather than drawing a nearby frame's landmarks on top of it.
              const evidencePose=model.detect(input[index].video).landmarks?.[0];
              const evidencePart=index===0 && match.mirrored ? part.slice(0,-1)+(part.endsWith('l')?'r':'l') : part;
              const chain=partJoints[evidencePart];
              if(evidencePose && chain.every(j=>(evidencePose[j].visibility??0)>=.6)) {
                ctx.strokeStyle='#FFDF6B'; ctx.lineWidth=3; ctx.beginPath();
                chain.forEach((j,k)=>{const p=evidencePose[j]; k?ctx.lineTo(p.x*canvas.width,p.y*canvas.height):ctx.moveTo(p.x*canvas.width,p.y*canvas.height);});ctx.stroke();
              }
              const figure=document.createElement('figure'); figure.style.margin='0'; figure.style.width='48%';
              const caption=document.createElement('figcaption');caption.textContent=`${index===0?'A reference':'B current'} · ${names[evidencePart]} · ${evidenceSeconds(t)}${index===0 && match.mirrored?' · reflected':''}`;
              canvas.style.width='100%'; canvas.style.height='auto'; canvas.setAttribute('aria-label',caption.textContent); figure.append(canvas,caption); frames.append(figure);
            }
            card.append(frames);
          }
        } else if (!match) {
          for (const reason of explainUnavailable(part, diagnostics, trackerDebug)) {
            const detail = document.createElement('p'); detail.textContent = reason; card.append(detail);
          }
        }
        output.append(card);
      }
      const playbackBox=document.createElement('section');playbackBox.className='inspect-card';
      const title=document.createElement('h3');title.textContent='Replay the selected four-count ranges together';playbackBox.append(title);
      output.prepend(playbackBox);
      pairedPlayer=createPairedVideo(playbackBox,input.map((item,index)=>({url:urls[item.side],title:index?'B · current':'A · reference',sourceStart:0,
        sampleTimes:Array.from({length:24},(_,i)=>item.start+(item.end-item.start)*i/23),mirrored:false})));
      status.textContent = `${result.matches.length ? 'Comparison complete' : 'No reliable comparison'} · pose detected A ${input[0].detected}/${diagnostics.A.sampled}, B ${input[1].detected}/${diagnostics.B.sampled}. See diagnostics below. Scores ≥${Math.round(result.threshold * 100)}% are heuristic candidates.`;
    } catch (e) { status.textContent = `Comparison unavailable: ${e.message}`; }
    finally { model?.close(); busy = false; buttons(); }
  };
  return { result: () => latest };
}
