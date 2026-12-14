import assert from 'node:assert/strict';
import {
  DirectionalLocomotionState,
  LocalMovementResult,
  LocomotionDirection,
  computeLocalMovement,
} from '../LocomotionBlender.js';

console.log('=== 8-Way LocomotionBlender Deterministic Tests ===');

const out: LocalMovementResult = {
  speed: 0,
  forward: 0,
  right: 0,
  relativeAngle: 0,
  direction: 'idle',
};

// Idle classification
computeLocalMovement(0.05, -0.04, 0.7, out);
assert.equal(out.direction, 'idle');

const sectors: { f: number; r: number; expected: LocomotionDirection }[] = [
  { f: 1, r: 0, expected: 'run_forward' },
  { f: Math.SQRT1_2, r: Math.SQRT1_2, expected: 'run_forward_right' },
  { f: 0, r: 1, expected: 'strafe_right' },
  { f: -Math.SQRT1_2, r: Math.SQRT1_2, expected: 'run_back_right' },
  { f: -1, r: 0, expected: 'backpedal' },
  { f: -Math.SQRT1_2, r: -Math.SQRT1_2, expected: 'run_back_left' },
  { f: 0, r: -1, expected: 'strafe_left' },
  { f: Math.SQRT1_2, r: -Math.SQRT1_2, expected: 'run_forward_left' },
];

const aimAngles = [0, Math.PI / 2, -Math.PI / 3, Math.PI];

for (const aim of aimAngles) {
  const sinA = Math.sin(aim);
  const cosA = Math.cos(aim);
  for (const s of sectors) {
    // Character forward = (sinA, cosA), right = (-cosA, sinA)
    const speed = 6.0;
    const vx = (s.f * sinA - s.r * cosA) * speed;
    const vz = (s.f * cosA + s.r * sinA) * speed;
    computeLocalMovement(vx, vz, aim, out);
    assert.equal(
      out.direction,
      s.expected,
      `aim=${aim.toFixed(2)} f=${s.f} r=${s.r} expected ${s.expected}, got ${out.direction}`
    );
    assert.ok(Math.abs(out.forward - s.f) < 1e-6);
    assert.ok(Math.abs(out.right - s.r) < 1e-6);
    assert.ok(!Number.isNaN(out.relativeAngle));
  }
}

// Verify DirectionalLocomotionState smoothing, pure forward gate, counter-yaw & reversed backpedal phase
const state = new DirectionalLocomotionState();

// 1. Straight forward run (aim = 0, move = +Z)
for (let i = 0; i < 18; i++) state.update(0.016, 0, 6.0, 0, true);
assert.equal(state.direction, 'run_forward');
assert.equal(state.isPureForward(), true);
const phaseAfterFwd = state.stridePhase;
state.update(0.05, 0, 6.0, 0, true);
const fwdStepDelta = (state.stridePhase - phaseAfterFwd + Math.PI * 2) % (Math.PI * 2);
assert.ok(fwdStepDelta > 0 && fwdStepDelta < Math.PI, 'Forward run advances stridePhase positively');

// 2. Strafe right (aim = 0, move = -X) -> hips yaw toward move, upper spine counter-twists toward aim
for (let i = 0; i < 20; i++) state.update(0.016, -6.0, 0, 0, true);
assert.equal(state.direction, 'strafe_right');
assert.equal(state.isPureForward(), false);
assert.ok(Math.abs(state.hipYaw) > 0.3, 'Strafing should yaw pelvis toward movement');
assert.ok(
  state.hipYaw * state.spineCounterYaw < 0,
  'Upper spine counter-yaw must oppose hip yaw to preserve +Z aim alignment'
);

// 3. Backpedal (aim = 0, move = -Z) -> stridePhase reverses direction!
for (let i = 0; i < 20; i++) state.update(0.016, 0, -6.0, 0, true);
assert.equal(state.direction, 'backpedal');
assert.equal(state.isPureForward(), false);
const p0 = state.stridePhase;
state.update(0.04, 0, -6.0, 0, true);
const rawBackDiff = state.stridePhase - p0;
assert.ok(
  rawBackDiff < 0 || rawBackDiff > Math.PI,
  `Backpedal must reverse stridePhase decrement (rawDiff=${rawBackDiff.toFixed(3)})`
);

assert.ok(
  !Number.isNaN(state.hipYaw) &&
    !Number.isNaN(state.spineCounterYaw) &&
    !Number.isNaN(state.leanPitch) &&
    !Number.isNaN(state.leanRoll),
  'Locomotion values must never contain NaN'
);

console.log('ALL 8-WAY LOCOMOTION BLENDER TESTS PASSED!');
