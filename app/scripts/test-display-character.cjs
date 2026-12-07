const fs = require('node:fs');
const assert = require('node:assert/strict');
const load = (file) =>
  import(`data:text/javascript;base64,${Buffer.from(fs.readFileSync(`../server/app/static/display/${file}`, 'utf8')).toString('base64')}`);
(async () => {
  const { limbShares } = await load('limb-shares.js');
  const { DESIGN_TILT, MAX_TILT, targetTilt, EFFECT_DEFAULTS, nextEffect, readEffects, NECK_STIFFNESS, tipStiffness } =
    await load('character-math.js');
  const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

  // the 8 tilts toward the limbs used most: the dancer's right arm and left leg one way, the other pair the other way
  assert.equal(DESIGN_TILT, -18.18);
  assert.equal(MAX_TILT, 30);
  assert.equal(targetTilt(null), -18.18, 'no shares yet: the design tilt');
  const shares = (o, rest = 0) => ({ arm_l: rest, arm_r: rest, leg_l: rest, leg_r: rest, ...o });
  assert.ok(Math.abs(targetTilt(shares({}, 0.25))) < 1e-9, 'even shares: level');
  assert.equal(targetTilt(shares({ arm_r: 0.55 }, 0.15)), -30);
  assert.equal(targetTilt(shares({ arm_l: 0.55 }, 0.15)), 30);
  assert.equal(targetTilt(shares({ arm_r: 0.7, leg_l: 0.3 })), -30, 'held at the limit');
  near(targetTilt(shares({ arm_r: 0.35 }, (1 - 0.35) / 3)), -10, 0.01);
  // a saved take where one limb was never seen: that limb counts as an even share (the 8 paints it the middle color)
  near(targetTilt({ arm_l: 0.25, arm_r: 0.55, leg_l: 0.1 }), -11.25);

  // the same shares the 8's colors use, in the same order of preference
  const L = { arm_l: 0.1, arm_r: 0.4, leg_l: 0.2, leg_r: 0.3 },
    N = { arm_l: 0.5, arm_r: 0.1, leg_l: 0.3, leg_r: 0.1 },
    S = { arm_l: 0.25, arm_r: 0.25, leg_l: 0.3, leg_r: 0.2 };
  const blend = limbShares({ body: { limbs: L, limbsNow: N } }, 0.7);
  for (const k of Object.keys(L)) near(blend[k], 0.3 * L[k] + 0.7 * N[k]);
  assert.deepEqual(limbShares({ timelineUsage: { shares: S }, body: { limbs: L } }, 0.7), S);
  assert.equal(limbShares({ timelineUsage: null, body: { limbs: L } }, 0.7), null, 'a timeline with no usable data');
  assert.deepEqual(limbShares({ latestTakeUsage: { shares: S }, body: { limbs: L } }, 0.7), S);
  assert.deepEqual(limbShares({ projectRecordedUsage: S, body: { limbs: L } }, 0.7), S);
  assert.deepEqual(limbShares({ body: { upper: 0.6, lower: 0.4 } }, 0.7), { arm_l: 0.3, arm_r: 0.3, leg_l: 0.2, leg_r: 0.2 });
  assert.equal(limbShares(null, 0.7), null);
  assert.equal(limbShares({}, 0.7), null);

  // the three effects, each cycled by its chip and kept per browser
  assert.deepEqual(EFFECT_DEFAULTS, { ghost: 'prev', comet: 'prev', spark: 'prev' }, 'sparkles start around the body');
  assert.equal(nextEffect('prev'), 'tail');
  assert.equal(nextEffect('tail'), 'off');
  assert.equal(nextEffect('off'), 'prev');
  assert.deepEqual(readEffects(null), EFFECT_DEFAULTS);
  assert.deepEqual(readEffects('nope'), EFFECT_DEFAULTS);
  assert.deepEqual(readEffects('{"ghost":"off","spark":"x"}'), { ghost: 'off', comet: 'prev', spark: 'prev' });
  assert.deepEqual(readEffects('{"spark":"tail"}'), { ghost: 'prev', comet: 'prev', spark: 'tail' }, 'a saved choice stays');

  // the tail's tip: loose (30) at 0, as firm as the neck at 1, clamped outside
  assert.equal(NECK_STIFFNESS, 140);
  assert.equal(tipStiffness(0), 30);
  assert.equal(tipStiffness(1), 140);
  near(tipStiffness(0.8), 118);
  assert.equal(tipStiffness(2), 140);
  assert.equal(tipStiffness(-1), 30);
  console.log('PASS: the character tilts toward the limbs used most; effects cycle and are remembered');
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
