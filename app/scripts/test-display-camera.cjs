const fs = require('node:fs');
const assert = require('node:assert/strict');
(async () => {
  const source = fs.readFileSync('../server/app/static/display/skeleton.js', 'utf8');
  const { BODY_POINTS, bodyInFrame, drawSkeleton } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

  assert.deepEqual(BODY_POINTS, [0, 11, 12, 23, 24, 27, 28]);
  // 33 MediaPipe points [x, y, visibility]; the ones that are not body points are off screen and unseen on purpose
  const pose = (change = {}) => {
    const lm = Array.from({ length: 33 }, () => [-1, -1, 0]);
    for (const i of BODY_POINTS) lm[i] = [0.5, 0.5, 0.9];
    for (const [i, p] of Object.entries(change)) lm[i] = p;
    return lm;
  };
  assert.equal(bodyInFrame(null), 'none');
  assert.equal(bodyInFrame(undefined), 'none');
  assert.equal(bodyInFrame(pose()), 'whole', 'only the seven body points matter');
  assert.equal(bodyInFrame(pose({ 27: [0.5, 0.5, 0.3] })), 'partial', 'an ankle the camera barely sees');
  assert.equal(bodyInFrame(pose({ 28: [0.5, 1.05, 0.9] })), 'partial', 'an ankle below the picture');
  assert.equal(bodyInFrame(pose({ 0: [-0.01, 0.5, 0.9] })), 'partial', 'the head left of the picture');

  // the lines go where the debug view drew them: one per edge, faint when either end is barely seen
  const strokes = [];
  const g = { lineCap: '', lineWidth: 0, strokeStyle: '', beginPath() {}, moveTo(x, y) { this.from = [x, y]; },
    lineTo(x, y) { this.to = [x, y]; }, stroke() { strokes.push([this.strokeStyle, this.from, this.to, this.lineWidth]); } };
  drawSkeleton(g, pose({ 11: [0.25, 0.5, 0.9], 12: [0.75, 0.5, 0.2] }), 320, 240, [[11, 12], [0, 11]]);
  assert.deepEqual(strokes, [['#b7a6f040', [80, 120], [240, 120], 3], ['#b7a6f0', [160, 120], [80, 120], 3]]);
  assert.equal(g.lineCap, 'round');
  console.log('PASS: the camera box sees whether the whole body is in the picture');
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
