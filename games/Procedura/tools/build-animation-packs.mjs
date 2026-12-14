#!/usr/bin/env node
/**
 * Deterministically builds 3 shared skeleton-only Mixamo `.glb` animation packs:
 *   - client/public/models/animations/humanoid_core.glb
 *   - client/public/models/animations/hero_combat.glb
 *   - client/public/models/animations/enemy_core.glb
 *
 * Design guarantees:
 * - Zero network calls, zero Meshy credits, 100% deterministic math.
 * - Targets real canonical Mixamo bone names (`mixamorig:Hips` .. `mixamorig:RightFoot`),
 *   which `ClipAnimationAdapter.normalizeClipTracksForRoot` also maps seamlessly onto
 *   unprefixed rigs (e.g. `balgorath.glb`).
 * - Composes local delta rotations onto canonical Mixamo rest pose quaternions so
 *   limbs maintain anatomically accurate orientations on every Mixamo rig.
 * - Rotation-only tracks (no `Hips.translation` track), ensuring `maxRootDriftXZ === 0`
 *   and height-agnostic compatibility across goblins (0.48m), heroes (0.66-0.90m),
 *   orcs (1.08m), and bosses (2.10m).
 * - Normalized unit quaternions with shortest-arc hemisphere continuity across keyframes.
 * - Exact loop closure (`frame[0] === frame[last]`) on all looping clips.
 * - Strict `<= 150 KB` budget per pack.
 *
 * Usage:
 *   node tools/build-animation-packs.mjs
 */
import { mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve(ROOT, 'client', 'public', 'models', 'animations');
const MAX_PACK_BYTES = 150 * 1024;
const DEG2RAD = Math.PI / 180;

// ---------------------------------------------------------------------------
// Canonical 20-bone Mixamo skeleton (rest pose derived from garrik.glb)
// ---------------------------------------------------------------------------
const BONE_DEFS = [
  { name: 'mixamorig:Hips', parent: null, t: [0, 0.72, 0], r: [0, 0, 0, 1] },
  { name: 'mixamorig:Spine', parent: 'mixamorig:Hips', t: [0, 0.13, 0], r: [0.0543, 0, 0, 0.9985] },
  { name: 'mixamorig:Spine1', parent: 'mixamorig:Spine', t: [0, 0.13, 0], r: [-0.0134, 0, 0, 0.9999] },
  { name: 'mixamorig:Spine2', parent: 'mixamorig:Spine1', t: [0, 0.13, 0], r: [-0.1267, 0, 0, 0.9919] },
  { name: 'mixamorig:Neck', parent: 'mixamorig:Spine2', t: [0, 0.1, 0], r: [0.0763, 0, 0, 0.9971] },
  { name: 'mixamorig:Head', parent: 'mixamorig:Neck', t: [0, 0.06, 0], r: [0.0452, 0.0057, 0.0058, 0.9989] },

  { name: 'mixamorig:LeftShoulder', parent: 'mixamorig:Spine2', t: [0.07, 0.085, 0.04], r: [-0.4377, -0.3516, -0.4183, 0.714] },
  { name: 'mixamorig:LeftArm', parent: 'mixamorig:LeftShoulder', t: [0, 0.286, 0], r: [-0.3111, 0.5157, -0.4082, 0.686] },
  { name: 'mixamorig:LeftForeArm', parent: 'mixamorig:LeftArm', t: [0, 0.294, 0], r: [0.2323, 0.3624, 0.3177, 0.8448] },
  { name: 'mixamorig:LeftHand', parent: 'mixamorig:LeftForeArm', t: [0, 0.293, 0], r: [-0.0884, 0.1492, 0.0541, 0.9834] },

  { name: 'mixamorig:RightShoulder', parent: 'mixamorig:Spine2', t: [-0.07, 0.085, 0.04], r: [-0.4321, 0.3569, 0.4246, 0.711] },
  { name: 'mixamorig:RightArm', parent: 'mixamorig:RightShoulder', t: [0, 0.283, 0], r: [-0.3273, -0.5156, 0.3935, 0.6871] },
  { name: 'mixamorig:RightForeArm', parent: 'mixamorig:RightArm', t: [0, 0.288, 0], r: [0.2429, -0.3536, -0.3131, 0.8473] },
  { name: 'mixamorig:RightHand', parent: 'mixamorig:RightForeArm', t: [0, 0.293, 0], r: [-0.0816, -0.1529, -0.0615, 0.9829] },

  { name: 'mixamorig:LeftUpLeg', parent: 'mixamorig:Hips', t: [0.138, -0.05, 0.016], r: [0.9708, 0.1697, 0.1697, 0.0074] },
  { name: 'mixamorig:LeftLeg', parent: 'mixamorig:LeftUpLeg', t: [0, 0.26, 0], r: [0.1217, -0.1017, 0.1424, 0.977] },
  { name: 'mixamorig:LeftFoot', parent: 'mixamorig:LeftLeg', t: [0, 0.227, 0], r: [-0.3269, 0.3931, -0.5348, 0.6728] },

  { name: 'mixamorig:RightUpLeg', parent: 'mixamorig:Hips', t: [-0.147, -0.049, 0.019], r: [0.9742, -0.1594, -0.1594, 0.0072] },
  { name: 'mixamorig:RightLeg', parent: 'mixamorig:RightUpLeg', t: [0, 0.235, 0], r: [0.1113, 0.0928, -0.1276, 0.9812] },
  { name: 'mixamorig:RightFoot', parent: 'mixamorig:RightLeg', t: [0, 0.239, 0], r: [-0.3125, -0.2806, 0.3831, 0.8227] },
];

const BONE_NAMES = BONE_DEFS.map((b) => b.name);
const REST_QUAT = new Map(BONE_DEFS.map((b) => [b.name, quatNormalize(b.r)]));

// Short aliases for readable pose authoring
const B = {
  Hips: 'mixamorig:Hips',
  Spine: 'mixamorig:Spine',
  Spine1: 'mixamorig:Spine1',
  Spine2: 'mixamorig:Spine2',
  Neck: 'mixamorig:Neck',
  Head: 'mixamorig:Head',
  LSh: 'mixamorig:LeftShoulder',
  LArm: 'mixamorig:LeftArm',
  LFore: 'mixamorig:LeftForeArm',
  LHand: 'mixamorig:LeftHand',
  RSh: 'mixamorig:RightShoulder',
  RArm: 'mixamorig:RightArm',
  RFore: 'mixamorig:RightForeArm',
  RHand: 'mixamorig:RightHand',
  LUpLeg: 'mixamorig:LeftUpLeg',
  LLeg: 'mixamorig:LeftLeg',
  LFoot: 'mixamorig:LeftFoot',
  RUpLeg: 'mixamorig:RightUpLeg',
  RLeg: 'mixamorig:RightLeg',
  RFoot: 'mixamorig:RightFoot',
};

// ---------------------------------------------------------------------------
// Quaternion & Pose Math
// ---------------------------------------------------------------------------
function quatNormalize(q) {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (!Number.isFinite(len) || len < 1e-12) return [0, 0, 0, 1];
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

function quatMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

function quatDot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
}

/** Intrinsic XYZ Euler (degrees) -> normalized quaternion [x, y, z, w]. */
function eulerDegToQuat(dx, dy, dz) {
  const hx = (dx * DEG2RAD) * 0.5;
  const hy = (dy * DEG2RAD) * 0.5;
  const hz = (dz * DEG2RAD) * 0.5;
  const cx = Math.cos(hx), sx = Math.sin(hx);
  const cy = Math.cos(hy), sy = Math.sin(hy);
  const cz = Math.cos(hz), sz = Math.sin(hz);
  return quatNormalize([
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ]);
}

function composeBoneQuat(boneName, deltaDeg) {
  const rest = REST_QUAT.get(boneName);
  if (!deltaDeg) return rest;
  const qDelta = eulerDegToQuat(deltaDeg[0] || 0, deltaDeg[1] || 0, deltaDeg[2] || 0);
  return quatNormalize(quatMul(rest, qDelta));
}

/** Smooth hermite ease for keyframe interpolation. */
function smoothstep(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Samples a dense clip from sparse control keyframes `{ t, pose }` using smoothstep
 * Euler blending on local deltas, then converts to rest-composed unit quaternions.
 */
function samplePoseCurve(duration, fps, controlFrames, looping = false) {
  const steps = Math.max(2, Math.round(duration * fps));
  const times = new Float32Array(steps + 1);
  const poseAtStep = [];

  for (let i = 0; i <= steps; i++) {
    const t = i === steps ? duration : Number(((i / steps) * duration).toFixed(5));
    times[i] = t;

    // Find surrounding control frames
    let k0 = controlFrames[0];
    let k1 = controlFrames[controlFrames.length - 1];
    for (let j = 0; j < controlFrames.length - 1; j++) {
      if (t >= controlFrames[j].t && t <= controlFrames[j + 1].t) {
        k0 = controlFrames[j];
        k1 = controlFrames[j + 1];
        break;
      }
    }
    const span = Math.max(1e-6, k1.t - k0.t);
    const alpha = k0 === k1 ? 0 : smoothstep((t - k0.t) / span);

    const blended = {};
    for (const bone of BONE_NAMES) {
      const a = k0.pose[bone] || [0, 0, 0];
      const b = k1.pose[bone] || [0, 0, 0];
      blended[bone] = [
        a[0] + (b[0] - a[0]) * alpha,
        a[1] + (b[1] - a[1]) * alpha,
        a[2] + (b[2] - a[2]) * alpha,
      ];
    }
    poseAtStep.push(blended);
  }

  if (looping) {
    poseAtStep[steps] = poseAtStep[0];
  }

  return buildBoneTracks(times, poseAtStep, looping);
}

/**
 * Samples a procedural periodic loop `fn(phase01) -> poseMap` over `[0, duration]`.
 * Guarantees exact `frame[0] === frame[last]` loop closure.
 */
function sampleLoopClip(duration, fps, poseFn) {
  const steps = Math.max(4, Math.round(duration * fps));
  const times = new Float32Array(steps + 1);
  const poseAtStep = [];

  for (let i = 0; i <= steps; i++) {
    const u = i === steps ? 0 : i / steps;
    times[i] = i === steps ? duration : Number(((i / steps) * duration).toFixed(5));
    poseAtStep.push(poseFn(u));
  }

  return buildBoneTracks(times, poseAtStep, true);
}

function buildBoneTracks(times, poseAtStep, looping) {
  const tracks = new Map();
  const count = times.length;

  for (const bone of BONE_NAMES) {
    const out = new Float32Array(count * 4);
    let prev = null;
    for (let i = 0; i < count; i++) {
      let q = composeBoneQuat(bone, poseAtStep[i][bone]);
      if (prev && quatDot(prev, q) < 0) {
        q = [-q[0], -q[1], -q[2], -q[3]];
      }
      out[i * 4 + 0] = q[0];
      out[i * 4 + 1] = q[1];
      out[i * 4 + 2] = q[2];
      out[i * 4 + 3] = q[3];
      prev = q;
    }
    // Enforce exact quaternion closure on looping clips
    if (looping && count >= 2) {
      const last = (count - 1) * 4;
      const dot =
        out[0] * out[last] +
        out[1] * out[last + 1] +
        out[2] * out[last + 2] +
        out[3] * out[last + 3];
      const sign = dot < 0 ? -1 : 1;
      out[last + 0] = out[0] * sign;
      out[last + 1] = out[1] * sign;
      out[last + 2] = out[2] * sign;
      out[last + 3] = out[3] * sign;
    }
    tracks.set(bone, out);
  }

  return { times, tracks, looping };
}

/** Helper to merge a base stance with per-bone overrides. */
function mergePose(base, overrides = {}) {
  const result = {};
  for (const bone of BONE_NAMES) {
    const a = base[bone] || [0, 0, 0];
    const b = overrides[bone];
    result[bone] = b ? [a[0] + b[0], a[1] + b[1], a[2] + b[2]] : [a[0], a[1], a[2]];
  }
  return result;
}

// ---------------------------------------------------------------------------
// Base Stances
// ---------------------------------------------------------------------------
const HERO_READY = {
  [B.Hips]: [2, 0, 0],
  [B.Spine]: [4, 0, 0],
  [B.Spine1]: [2, 0, 0],
  [B.Spine2]: [-2, 0, 0],
  [B.Neck]: [-2, 0, 0],
  [B.Head]: [-2, 0, 0],
  [B.LSh]: [-8, 8, -10],
  [B.LArm]: [14, 18, -14],
  [B.LFore]: [22, -6, -32],
  [B.LHand]: [0, 0, 0],
  [B.RSh]: [-8, -8, 10],
  [B.RArm]: [16, -18, 14],
  [B.RFore]: [24, 6, 34],
  [B.RHand]: [0, 0, 0],
  [B.LUpLeg]: [-8, -6, 8],
  [B.LLeg]: [14, 0, -6],
  [B.LFoot]: [-4, 0, 0],
  [B.RUpLeg]: [-6, 6, -8],
  [B.RLeg]: [12, 0, 6],
  [B.RFoot]: [-4, 0, 0],
};

const ENEMY_READY = {
  [B.Hips]: [6, 0, 0],
  [B.Spine]: [8, 0, 0],
  [B.Spine1]: [6, 0, 0],
  [B.Spine2]: [4, 0, 0],
  [B.Neck]: [-8, 0, 0],
  [B.Head]: [-6, 0, 0],
  [B.LSh]: [-12, 12, -12],
  [B.LArm]: [22, 20, -18],
  [B.LFore]: [30, -8, -36],
  [B.LHand]: [8, 0, 0],
  [B.RSh]: [-12, -12, 12],
  [B.RArm]: [24, -20, 18],
  [B.RFore]: [32, 8, 38],
  [B.RHand]: [8, 0, 0],
  [B.LUpLeg]: [-14, -8, 10],
  [B.LLeg]: [24, 0, -8],
  [B.LFoot]: [-8, 0, 0],
  [B.RUpLeg]: [-12, 8, -10],
  [B.RLeg]: [22, 0, 8],
  [B.RFoot]: [-8, 0, 0],
};

// ---------------------------------------------------------------------------
// Pack 1: humanoid_core.glb  (Idle, HitReact, Death, Victory)
// ---------------------------------------------------------------------------
function buildHumanoidCoreClips() {
  const clips = [];

  // 1. Idle (2.4s, looping breathing + gentle weight shift)
  clips.push({
    name: 'Idle',
    ...sampleLoopClip(2.4, 15, (u) => {
      const w1 = Math.sin(u * Math.PI * 2);
      const w2 = Math.cos(u * Math.PI * 2);
      const breath = Math.sin(u * Math.PI * 4);
      return mergePose(HERO_READY, {
        [B.Hips]: [1.2 * breath, 2.5 * w1, 2.2 * w1],
        [B.Spine]: [-2.2 * breath, -1.5 * w1, -1.6 * w1],
        [B.Spine1]: [-2.5 * breath, -1.2 * w1, -1.0 * w1],
        [B.Spine2]: [-2.8 * breath, 1.0 * w1, -0.8 * w1],
        [B.Neck]: [1.5 * breath, 2.5 * w2, 0.8 * w1],
        [B.Head]: [1.8 * breath, 4.0 * w2, 1.2 * w1],
        [B.LSh]: [-2.5 * breath, 0, -2.5 * breath],
        [B.RSh]: [-2.5 * breath, 0, 2.5 * breath],
        [B.LArm]: [3.0 * w1, 2.0 * breath, -3.0 * breath],
        [B.RArm]: [-3.0 * w1, -2.0 * breath, 3.0 * breath],
        [B.LFore]: [4.0 * breath, 0, -2.0 * w1],
        [B.RFore]: [4.0 * breath, 0, 2.0 * w1],
        [B.LUpLeg]: [-2.0 * w1, 0, 1.5 * w1],
        [B.LLeg]: [3.5 * w1, 0, 0],
        [B.RUpLeg]: [2.0 * w1, 0, 1.5 * w1],
        [B.RLeg]: [-3.5 * w1, 0, 0],
      });
    }),
  });

  // 2. HitReact (0.45s, crisp impact recoil & recovery)
  clips.push({
    name: 'HitReact',
    ...samplePoseCurve(
      0.45,
      20,
      [
        { t: 0.0, pose: HERO_READY },
        {
          t: 0.09,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [-8, 10, -6],
            [B.Spine]: [-12, 8, -4],
            [B.Spine1]: [-14, 10, -4],
            [B.Spine2]: [-12, 8, 0],
            [B.Neck]: [-12, -6, 4],
            [B.Head]: [-16, -10, 6],
            [B.LSh]: [8, -10, 12],
            [B.LArm]: [-18, -14, -22],
            [B.LFore]: [14, 0, -14],
            [B.RSh]: [8, 10, -12],
            [B.RArm]: [-22, 14, 24],
            [B.RFore]: [16, 0, 14],
            [B.LUpLeg]: [-10, 0, 4],
            [B.LLeg]: [18, 0, 0],
            [B.RUpLeg]: [8, 0, -4],
            [B.RLeg]: [14, 0, 0],
          }),
        },
        {
          t: 0.22,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [-4, 6, -3],
            [B.Spine]: [-6, 5, -2],
            [B.Spine1]: [-8, 6, -2],
            [B.Spine2]: [-6, 4, 0],
            [B.Head]: [-8, -5, 3],
            [B.LArm]: [-8, -6, -10],
            [B.RArm]: [-10, 6, 12],
            [B.LLeg]: [10, 0, 0],
            [B.RLeg]: [8, 0, 0],
          }),
        },
        { t: 0.45, pose: HERO_READY },
      ],
      false
    ),
  });

  // 3. Death (1.20s, grounded collapse)
  const DEATH_GROUNDED = mergePose(HERO_READY, {
    [B.Hips]: [86, 12, 16],
    [B.Spine]: [12, 6, 4],
    [B.Spine1]: [10, 4, 4],
    [B.Spine2]: [8, 4, 0],
    [B.Neck]: [14, -8, 8],
    [B.Head]: [18, -14, 12],
    [B.LSh]: [14, -14, 18],
    [B.LArm]: [32, -26, -38],
    [B.LFore]: [-14, 0, 18],
    [B.RSh]: [12, 16, -16],
    [B.RArm]: [24, 30, 44],
    [B.RFore]: [-16, 0, -20],
    [B.LUpLeg]: [14, -12, 16],
    [B.LLeg]: [22, 0, 0],
    [B.LFoot]: [20, 0, 0],
    [B.RUpLeg]: [8, 14, -14],
    [B.RLeg]: [34, 0, 0],
    [B.RFoot]: [24, 0, 0],
  });

  clips.push({
    name: 'Death',
    ...samplePoseCurve(
      1.2,
      15,
      [
        { t: 0.0, pose: HERO_READY },
        {
          t: 0.18,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [-14, -8, 6],
            [B.Spine]: [-16, -6, 4],
            [B.Spine1]: [-14, -4, 4],
            [B.Head]: [-20, 8, 6],
            [B.LArm]: [-24, -18, -32],
            [B.RArm]: [-22, 18, 34],
            [B.LLeg]: [26, 0, 0],
            [B.RLeg]: [22, 0, 0],
          }),
        },
        {
          t: 0.48,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [32, 8, 12],
            [B.Spine]: [18, 6, 6],
            [B.Spine1]: [16, 4, 6],
            [B.Head]: [14, -8, 8],
            [B.LArm]: [16, -14, -24],
            [B.RArm]: [12, 18, 28],
            [B.LUpLeg]: [-18, -8, 10],
            [B.LLeg]: [58, 0, 0],
            [B.RUpLeg]: [-12, 10, -10],
            [B.RLeg]: [52, 0, 0],
          }),
        },
        {
          t: 0.85,
          pose: mergePose(DEATH_GROUNDED, {
            [B.Hips]: [-4, -2, -2],
            [B.LArm]: [-6, 0, -6],
            [B.RArm]: [-6, 0, 6],
          }),
        },
        { t: 1.05, pose: DEATH_GROUNDED },
        { t: 1.2, pose: DEATH_GROUNDED },
      ],
      false
    ),
  });

  // 4. Victory (1.60s, celebratory heroic flourish)
  const VICTORY_POSE_A = mergePose(HERO_READY, {
    [B.Hips]: [-4, 6, -3],
    [B.Spine]: [-6, 4, -2],
    [B.Spine1]: [-8, 4, 0],
    [B.Spine2]: [-10, 6, 0],
    [B.Neck]: [-6, -4, 0],
    [B.Head]: [-12, -6, 4],
    [B.LSh]: [-18, 10, -24],
    [B.LArm]: [64, -24, -46],
    [B.LFore]: [28, 10, -22],
    [B.RSh]: [-20, -10, 26],
    [B.RArm]: [72, 24, 48],
    [B.RFore]: [24, -10, 20],
    [B.LUpLeg]: [-4, -4, 6],
    [B.LLeg]: [6, 0, 0],
    [B.RUpLeg]: [-4, 4, -6],
    [B.RLeg]: [6, 0, 0],
  });

  const VICTORY_POSE_B = mergePose(VICTORY_POSE_A, {
    [B.Hips]: [0, -10, 6],
    [B.Spine1]: [0, -8, 4],
    [B.Head]: [-2, 10, -6],
    [B.LArm]: [8, 0, -6],
    [B.RArm]: [-8, 0, 6],
  });

  clips.push({
    name: 'Victory',
    ...samplePoseCurve(
      1.6,
      15,
      [
        { t: 0.0, pose: HERO_READY },
        {
          t: 0.25,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [10, 0, 0],
            [B.Spine]: [10, 0, 0],
            [B.Spine1]: [8, 0, 0],
            [B.LArm]: [-10, 12, 10],
            [B.RArm]: [-10, -12, -10],
            [B.LFore]: [32, 0, -16],
            [B.RFore]: [32, 0, 16],
            [B.LUpLeg]: [-14, 0, 0],
            [B.LLeg]: [26, 0, 0],
            [B.RUpLeg]: [-14, 0, 0],
            [B.RLeg]: [26, 0, 0],
          }),
        },
        { t: 0.6, pose: VICTORY_POSE_A },
        { t: 1.0, pose: VICTORY_POSE_B },
        { t: 1.35, pose: VICTORY_POSE_A },
        { t: 1.6, pose: VICTORY_POSE_A },
      ],
      false
    ),
  });

  return clips;
}

// ---------------------------------------------------------------------------
// Pack 2: hero_combat.glb  (MeleeAttack, HeavyAttack, SpellCast, Charge, Slam)
// ---------------------------------------------------------------------------
function buildHeroCombatClips() {
  const clips = [];

  // 1. MeleeAttack (0.60s, windup -> horizontal slash -> follow-through -> recovery)
  clips.push({
    name: 'MeleeAttack',
    ...samplePoseCurve(
      0.6,
      20,
      [
        { t: 0.0, pose: HERO_READY },
        {
          t: 0.14,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [4, -18, -4],
            [B.Spine]: [2, -14, -2],
            [B.Spine1]: [-4, -16, -2],
            [B.Spine2]: [-6, -16, 0],
            [B.Head]: [0, 26, 0],
            [B.RSh]: [-14, -16, 16],
            [B.RArm]: [-38, -28, 34],
            [B.RFore]: [24, 10, 24],
            [B.LSh]: [6, 10, -6],
            [B.LArm]: [24, 18, -10],
            [B.LFore]: [22, 0, -24],
            [B.LUpLeg]: [-12, -8, 6],
            [B.LLeg]: [18, 0, 0],
            [B.RUpLeg]: [10, 8, -6],
            [B.RLeg]: [16, 0, 0],
          }),
        },
        {
          t: 0.28,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [10, 22, 6],
            [B.Spine]: [8, 18, 4],
            [B.Spine1]: [8, 22, 4],
            [B.Spine2]: [6, 20, 2],
            [B.Head]: [-4, -30, 0],
            [B.RSh]: [12, 22, -14],
            [B.RArm]: [62, 34, -26],
            [B.RFore]: [-14, -10, -24],
            [B.LSh]: [-10, -10, 12],
            [B.LArm]: [-24, -14, -16],
            [B.LFore]: [16, 0, -14],
            [B.LUpLeg]: [-18, -4, 6],
            [B.LLeg]: [24, 0, 0],
            [B.RUpLeg]: [16, 6, -6],
            [B.RLeg]: [14, 0, 0],
          }),
        },
        {
          t: 0.4,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [8, 28, 6],
            [B.Spine]: [6, 20, 4],
            [B.Spine1]: [6, 24, 4],
            [B.Spine2]: [4, 22, 2],
            [B.Head]: [-4, -34, 0],
            [B.RSh]: [14, 26, -16],
            [B.RArm]: [52, 46, -38],
            [B.RFore]: [10, -8, -10],
            [B.LArm]: [-28, -16, -20],
            [B.LUpLeg]: [-16, -4, 6],
            [B.LLeg]: [22, 0, 0],
          }),
        },
        { t: 0.6, pose: HERO_READY },
      ],
      false
    ),
  });

  // 2. HeavyAttack (0.95s, deep overhead windup -> powerful downward cleave)
  clips.push({
    name: 'HeavyAttack',
    ...samplePoseCurve(
      0.95,
      20,
      [
        { t: 0.0, pose: HERO_READY },
        {
          t: 0.3,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [-8, -10, -2],
            [B.Spine]: [-10, -8, 0],
            [B.Spine1]: [-12, -8, 0],
            [B.Spine2]: [-14, -8, 0],
            [B.Neck]: [6, 6, 0],
            [B.Head]: [8, 12, 0],
            [B.LSh]: [-22, 12, -24],
            [B.LArm]: [76, -20, -34],
            [B.LFore]: [34, 8, -20],
            [B.RSh]: [-24, -12, 26],
            [B.RArm]: [82, 20, 36],
            [B.RFore]: [34, -8, 20],
            [B.LUpLeg]: [-14, -6, 8],
            [B.LLeg]: [24, 0, 0],
            [B.RUpLeg]: [10, 6, -8],
            [B.RLeg]: [18, 0, 0],
          }),
        },
        {
          t: 0.5,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [18, 14, 4],
            [B.Spine]: [16, 12, 2],
            [B.Spine1]: [16, 12, 2],
            [B.Spine2]: [14, 10, 0],
            [B.Neck]: [-10, -10, 0],
            [B.Head]: [-12, -14, 0],
            [B.LSh]: [14, 12, 10],
            [B.LArm]: [32, 24, 24],
            [B.LFore]: [-14, 0, 14],
            [B.RSh]: [16, -12, -10],
            [B.RArm]: [36, -24, -24],
            [B.RFore]: [-16, 0, -14],
            [B.LUpLeg]: [-24, -6, 8],
            [B.LLeg]: [34, 0, 0],
            [B.RUpLeg]: [18, 6, -8],
            [B.RLeg]: [22, 0, 0],
          }),
        },
        {
          t: 0.68,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [14, 12, 3],
            [B.Spine]: [12, 10, 2],
            [B.Spine1]: [12, 10, 2],
            [B.Spine2]: [10, 8, 0],
            [B.LArm]: [24, 18, 18],
            [B.RArm]: [28, -18, -18],
            [B.LUpLeg]: [-18, -6, 8],
            [B.LLeg]: [26, 0, 0],
          }),
        },
        { t: 0.95, pose: HERO_READY },
      ],
      false
    ),
  });

  // 3. SpellCast (0.85s, gather -> channel -> twin-palm release)
  clips.push({
    name: 'SpellCast',
    ...samplePoseCurve(
      0.85,
      20,
      [
        { t: 0.0, pose: HERO_READY },
        {
          t: 0.22,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [6, 0, 0],
            [B.Spine]: [8, 0, 0],
            [B.Spine1]: [6, 0, 0],
            [B.Spine2]: [4, 0, 0],
            [B.Head]: [10, 0, 0],
            [B.LSh]: [10, 16, -8],
            [B.LArm]: [36, 36, 14],
            [B.LFore]: [44, 12, -26],
            [B.RSh]: [10, -16, 8],
            [B.RArm]: [36, -36, -14],
            [B.RFore]: [44, -12, 26],
            [B.LUpLeg]: [-10, 0, 4],
            [B.LLeg]: [18, 0, 0],
            [B.RUpLeg]: [-10, 0, -4],
            [B.RLeg]: [18, 0, 0],
          }),
        },
        {
          t: 0.44,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [-4, 0, 0],
            [B.Spine]: [-6, 0, 0],
            [B.Spine1]: [-6, 0, 0],
            [B.Spine2]: [-8, 0, 0],
            [B.Head]: [-8, 0, 0],
            [B.LSh]: [-8, 12, -16],
            [B.LArm]: [46, 26, -12],
            [B.LFore]: [36, 8, -18],
            [B.RSh]: [-8, -12, 16],
            [B.RArm]: [46, -26, 12],
            [B.RFore]: [36, -8, 18],
          }),
        },
        {
          t: 0.62,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [10, 0, 0],
            [B.Spine]: [10, 0, 0],
            [B.Spine1]: [8, 0, 0],
            [B.Spine2]: [6, 0, 0],
            [B.Head]: [-6, 0, 0],
            [B.LSh]: [12, 14, -10],
            [B.LArm]: [58, -12, -24],
            [B.LFore]: [-18, 0, 22],
            [B.RSh]: [12, -14, 10],
            [B.RArm]: [58, 12, 24],
            [B.RFore]: [-18, 0, -22],
            [B.LUpLeg]: [-16, 0, 6],
            [B.LLeg]: [22, 0, 0],
            [B.RUpLeg]: [10, 0, -6],
            [B.RLeg]: [14, 0, 0],
          }),
        },
        { t: 0.85, pose: HERO_READY },
      ],
      false
    ),
  });

  // 4. Charge (0.70s, low forward-lean bull-rush brace)
  const CHARGE_BASE = mergePose(HERO_READY, {
    [B.Hips]: [18, 8, 4],
    [B.Spine]: [12, 6, 2],
    [B.Spine1]: [10, 6, 2],
    [B.Spine2]: [8, 4, 0],
    [B.Neck]: [-14, -6, 0],
    [B.Head]: [-16, -8, 0],
    [B.LSh]: [14, 16, -12],
    [B.LArm]: [32, 28, -8],
    [B.LFore]: [42, 8, -24],
    [B.RSh]: [-8, -14, 12],
    [B.RArm]: [-24, -18, 16],
    [B.RFore]: [38, -8, 22],
  });

  clips.push({
    name: 'Charge',
    ...samplePoseCurve(
      0.7,
      20,
      [
        { t: 0.0, pose: HERO_READY },
        {
          t: 0.16,
          pose: mergePose(CHARGE_BASE, {
            [B.LUpLeg]: [-32, 0, 6],
            [B.LLeg]: [38, 0, 0],
            [B.RUpLeg]: [24, 0, -6],
            [B.RLeg]: [28, 0, 0],
          }),
        },
        {
          t: 0.34,
          pose: mergePose(CHARGE_BASE, {
            [B.Hips]: [4, -4, -4],
            [B.LUpLeg]: [22, 0, 6],
            [B.LLeg]: [26, 0, 0],
            [B.RUpLeg]: [-34, 0, -6],
            [B.RLeg]: [40, 0, 0],
          }),
        },
        {
          t: 0.52,
          pose: mergePose(CHARGE_BASE, {
            [B.Hips]: [4, 4, 4],
            [B.LUpLeg]: [-32, 0, 6],
            [B.LLeg]: [36, 0, 0],
            [B.RUpLeg]: [22, 0, -6],
            [B.RLeg]: [26, 0, 0],
          }),
        },
        { t: 0.7, pose: HERO_READY },
      ],
      false
    ),
  });

  // 5. Slam (1.00s, crouch -> leap apex -> ground smash -> recovery)
  clips.push({
    name: 'Slam',
    ...samplePoseCurve(
      1.0,
      20,
      [
        { t: 0.0, pose: HERO_READY },
        {
          t: 0.18,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [16, 0, 0],
            [B.Spine]: [12, 0, 0],
            [B.Spine1]: [10, 0, 0],
            [B.LArm]: [-24, 10, -14],
            [B.RArm]: [-24, -10, 14],
            [B.LUpLeg]: [-26, -6, 8],
            [B.LLeg]: [44, 0, 0],
            [B.RUpLeg]: [-26, 6, -8],
            [B.RLeg]: [44, 0, 0],
          }),
        },
        {
          t: 0.42,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [-14, 0, 0],
            [B.Spine]: [-10, 0, 0],
            [B.Spine1]: [-12, 0, 0],
            [B.Spine2]: [-14, 0, 0],
            [B.Head]: [-10, 0, 0],
            [B.LSh]: [-22, 10, -24],
            [B.LArm]: [84, -18, -36],
            [B.LFore]: [24, 0, -18],
            [B.RSh]: [-22, -10, 24],
            [B.RArm]: [84, 18, 36],
            [B.RFore]: [24, 0, 18],
            [B.LUpLeg]: [-30, -8, 10],
            [B.LLeg]: [48, 0, 0],
            [B.RUpLeg]: [-18, 8, -10],
            [B.RLeg]: [36, 0, 0],
          }),
        },
        {
          t: 0.64,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [26, 0, 0],
            [B.Spine]: [20, 0, 0],
            [B.Spine1]: [18, 0, 0],
            [B.Spine2]: [16, 0, 0],
            [B.Neck]: [-12, 0, 0],
            [B.Head]: [-10, 0, 0],
            [B.LSh]: [18, 12, 10],
            [B.LArm]: [44, 22, 22],
            [B.LFore]: [-14, 0, 14],
            [B.RSh]: [18, -12, -10],
            [B.RArm]: [44, -22, -22],
            [B.RFore]: [-14, 0, -14],
            [B.LUpLeg]: [-30, -8, 10],
            [B.LLeg]: [50, 0, 0],
            [B.RUpLeg]: [-26, 8, -10],
            [B.RLeg]: [46, 0, 0],
          }),
        },
        {
          t: 0.8,
          pose: mergePose(HERO_READY, {
            [B.Hips]: [18, 0, 0],
            [B.Spine]: [14, 0, 0],
            [B.Spine1]: [12, 0, 0],
            [B.LArm]: [28, 14, 14],
            [B.RArm]: [28, -14, -14],
            [B.LUpLeg]: [-20, -6, 8],
            [B.LLeg]: [34, 0, 0],
            [B.RUpLeg]: [-18, 6, -8],
            [B.RLeg]: [32, 0, 0],
          }),
        },
        { t: 1.0, pose: HERO_READY },
      ],
      false
    ),
  });

  return clips;
}

// ---------------------------------------------------------------------------
// Pack 3: enemy_core.glb  (Idle, Windup, Attack, Cast, HitReact, Stagger, Death)
// ---------------------------------------------------------------------------
function buildEnemyCoreClips() {
  const clips = [];

  // 1. Idle (2.20s, looping menacing ready sway)
  clips.push({
    name: 'Idle',
    ...sampleLoopClip(2.2, 15, (u) => {
      const w1 = Math.sin(u * Math.PI * 2);
      const w2 = Math.cos(u * Math.PI * 2);
      const breath = Math.sin(u * Math.PI * 4);
      return mergePose(ENEMY_READY, {
        [B.Hips]: [2.0 * breath, 4.5 * w1, 3.5 * w1],
        [B.Spine]: [-3.0 * breath, -2.5 * w1, -2.0 * w1],
        [B.Spine1]: [-3.0 * breath, -2.0 * w1, -1.5 * w1],
        [B.Spine2]: [-2.5 * breath, 2.5 * w1, -1.0 * w1],
        [B.Neck]: [2.0 * breath, 4.0 * w2, 1.5 * w1],
        [B.Head]: [2.5 * breath, 6.0 * w2, 2.0 * w1],
        [B.LSh]: [-3.0 * breath, 2.0 * w1, -3.0 * breath],
        [B.RSh]: [-3.0 * breath, -2.0 * w1, 3.0 * breath],
        [B.LArm]: [5.0 * w1, 3.0 * breath, -4.0 * breath],
        [B.RArm]: [-5.0 * w1, -3.0 * breath, 4.0 * breath],
        [B.LFore]: [5.0 * breath, 0, -3.0 * w1],
        [B.RFore]: [5.0 * breath, 0, 3.0 * w1],
        [B.LUpLeg]: [-3.0 * w1, 0, 2.0 * w1],
        [B.LLeg]: [5.0 * w1, 0, 0],
        [B.RUpLeg]: [3.0 * w1, 0, 2.0 * w1],
        [B.RLeg]: [-5.0 * w1, 0, 0],
      });
    }),
  });

  // 2. Windup (0.75s, unmistakable telegraph pull-back, clamped)
  const WINDUP_HOLD = mergePose(ENEMY_READY, {
    [B.Hips]: [-10, -24, -6],
    [B.Spine]: [-10, -18, -4],
    [B.Spine1]: [-12, -18, -4],
    [B.Spine2]: [-12, -16, 0],
    [B.Neck]: [6, 18, 0],
    [B.Head]: [8, 28, 4],
    [B.RSh]: [-20, -18, 22],
    [B.RArm]: [64, -36, 46],
    [B.RFore]: [36, 10, 26],
    [B.LSh]: [10, 14, -10],
    [B.LArm]: [32, 24, -14],
    [B.LFore]: [12, 0, -16],
    [B.LUpLeg]: [-18, -8, 8],
    [B.LLeg]: [26, 0, 0],
    [B.RUpLeg]: [14, 10, -8],
    [B.RLeg]: [22, 0, 0],
  });

  clips.push({
    name: 'Windup',
    ...samplePoseCurve(
      0.75,
      16,
      [
        { t: 0.0, pose: ENEMY_READY },
        { t: 0.35, pose: WINDUP_HOLD },
        {
          t: 0.55,
          pose: mergePose(WINDUP_HOLD, {
            [B.Spine1]: [-3, -4, 0],
            [B.RArm]: [6, -4, 4],
          }),
        },
        { t: 0.75, pose: WINDUP_HOLD },
      ],
      false
    ),
  });

  // 3. Attack (0.55s, fast predatory lunge strike)
  clips.push({
    name: 'Attack',
    ...samplePoseCurve(
      0.55,
      20,
      [
        { t: 0.0, pose: ENEMY_READY },
        {
          t: 0.12,
          pose: mergePose(ENEMY_READY, {
            [B.Hips]: [-6, -20, -4],
            [B.Spine]: [-6, -14, -2],
            [B.Spine1]: [-8, -14, -2],
            [B.Head]: [4, 22, 0],
            [B.RArm]: [46, -30, 38],
            [B.RFore]: [28, 0, 22],
          }),
        },
        {
          t: 0.26,
          pose: mergePose(ENEMY_READY, {
            [B.Hips]: [16, 24, 6],
            [B.Spine]: [14, 20, 4],
            [B.Spine1]: [14, 22, 4],
            [B.Spine2]: [12, 18, 2],
            [B.Head]: [-8, -28, 0],
            [B.RSh]: [16, 24, -16],
            [B.RArm]: [56, 36, -32],
            [B.RFore]: [-18, -8, -24],
            [B.LArm]: [-28, -16, -20],
            [B.LUpLeg]: [-24, -6, 8],
            [B.LLeg]: [30, 0, 0],
            [B.RUpLeg]: [18, 6, -8],
            [B.RLeg]: [16, 0, 0],
          }),
        },
        {
          t: 0.38,
          pose: mergePose(ENEMY_READY, {
            [B.Hips]: [10, 18, 4],
            [B.Spine]: [8, 14, 2],
            [B.Spine1]: [8, 14, 2],
            [B.RArm]: [36, 26, -20],
            [B.LArm]: [-16, -10, -12],
          }),
        },
        { t: 0.55, pose: ENEMY_READY },
      ],
      false
    ),
  });

  // 4. Cast (0.90s, dark arcane channel & release)
  clips.push({
    name: 'Cast',
    ...samplePoseCurve(
      0.9,
      20,
      [
        { t: 0.0, pose: ENEMY_READY },
        {
          t: 0.26,
          pose: mergePose(ENEMY_READY, {
            [B.Hips]: [-6, 0, 0],
            [B.Spine]: [-10, 0, 0],
            [B.Spine1]: [-10, 0, 0],
            [B.Spine2]: [-12, 0, 0],
            [B.Head]: [-14, 0, 0],
            [B.LSh]: [-18, 14, -22],
            [B.LArm]: [62, -22, -44],
            [B.LFore]: [24, 10, -18],
            [B.RSh]: [-18, -14, 22],
            [B.RArm]: [62, 22, 44],
            [B.RFore]: [24, -10, 18],
          }),
        },
        {
          t: 0.5,
          pose: mergePose(ENEMY_READY, {
            [B.Hips]: [-8, 4, 3],
            [B.Spine]: [-12, 4, 2],
            [B.Spine1]: [-12, -4, -2],
            [B.Head]: [-18, 0, 0],
            [B.LArm]: [72, -14, -36],
            [B.RArm]: [72, 14, 36],
          }),
        },
        {
          t: 0.7,
          pose: mergePose(ENEMY_READY, {
            [B.Hips]: [14, 0, 0],
            [B.Spine]: [12, 0, 0],
            [B.Spine1]: [10, 0, 0],
            [B.Spine2]: [8, 0, 0],
            [B.Head]: [-6, 0, 0],
            [B.LSh]: [14, 14, -10],
            [B.LArm]: [54, -10, -22],
            [B.LFore]: [-20, 0, 22],
            [B.RSh]: [14, -14, 10],
            [B.RArm]: [54, 10, 22],
            [B.RFore]: [-20, 0, -22],
          }),
        },
        { t: 0.9, pose: ENEMY_READY },
      ],
      false
    ),
  });

  // 5. HitReact (0.40s, snappy enemy flinch)
  clips.push({
    name: 'HitReact',
    ...samplePoseCurve(
      0.4,
      20,
      [
        { t: 0.0, pose: ENEMY_READY },
        {
          t: 0.08,
          pose: mergePose(ENEMY_READY, {
            [B.Hips]: [-10, -12, 6],
            [B.Spine]: [-14, -10, 4],
            [B.Spine1]: [-16, -10, 4],
            [B.Spine2]: [-12, -8, 0],
            [B.Neck]: [-14, 8, -4],
            [B.Head]: [-18, 12, -6],
            [B.LArm]: [-22, -16, -24],
            [B.RArm]: [-20, 16, 26],
            [B.LLeg]: [16, 0, 0],
            [B.RLeg]: [18, 0, 0],
          }),
        },
        {
          t: 0.2,
          pose: mergePose(ENEMY_READY, {
            [B.Hips]: [-4, -6, 3],
            [B.Spine]: [-6, -5, 2],
            [B.Spine1]: [-8, -5, 2],
            [B.Head]: [-8, 6, -3],
            [B.LArm]: [-10, -8, -10],
            [B.RArm]: [-8, 8, 12],
          }),
        },
        { t: 0.4, pose: ENEMY_READY },
      ],
      false
    ),
  });

  // 6. Stagger (1.40s, looping dazed off-balance sway)
  clips.push({
    name: 'Stagger',
    ...sampleLoopClip(1.4, 15, (u) => {
      const w1 = Math.sin(u * Math.PI * 2);
      const w2 = Math.cos(u * Math.PI * 2);
      const w2x = Math.sin(u * Math.PI * 4);
      return mergePose(ENEMY_READY, {
        [B.Hips]: [10 + 4 * w2x, 10 * w1, 12 * w1],
        [B.Spine]: [10, 8 * w2, 8 * w1],
        [B.Spine1]: [10, -6 * w1, 6 * w2],
        [B.Spine2]: [8, -8 * w2, 5 * w1],
        [B.Neck]: [12, 10 * w1, -8 * w2],
        [B.Head]: [18 + 6 * w2x, 14 * w2, 12 * w1],
        [B.LSh]: [10, -8, 10 * w1],
        [B.LArm]: [16 + 10 * w2, -14, -18 + 8 * w1],
        [B.LFore]: [-14, 0, 14],
        [B.RSh]: [10, 8, -10 * w1],
        [B.RArm]: [16 - 10 * w2, 14, 18 + 8 * w1],
        [B.RFore]: [-14, 0, -14],
        [B.LUpLeg]: [-10 - 6 * w1, 0, 8 * w1],
        [B.LLeg]: [20 + 8 * w1, 0, 0],
        [B.RUpLeg]: [-10 + 6 * w1, 0, 8 * w1],
        [B.RLeg]: [20 - 8 * w1, 0, 0],
      });
    }),
  });

  // 7. Death (1.15s, enemy collapse, clamped)
  const ENEMY_DEAD = mergePose(ENEMY_READY, {
    [B.Hips]: [86, -16, -18],
    [B.Spine]: [14, -6, -6],
    [B.Spine1]: [12, -4, -4],
    [B.Spine2]: [10, -4, 0],
    [B.Neck]: [14, 10, -8],
    [B.Head]: [20, 16, -12],
    [B.LSh]: [14, -16, 16],
    [B.LArm]: [26, -28, -42],
    [B.LFore]: [-16, 0, 20],
    [B.RSh]: [14, 16, -16],
    [B.RArm]: [30, 28, 40],
    [B.RFore]: [-14, 0, -18],
    [B.LUpLeg]: [10, -14, 14],
    [B.LLeg]: [30, 0, 0],
    [B.LFoot]: [22, 0, 0],
    [B.RUpLeg]: [14, 12, -16],
    [B.RLeg]: [24, 0, 0],
    [B.RFoot]: [20, 0, 0],
  });

  clips.push({
    name: 'Death',
    ...samplePoseCurve(
      1.15,
      15,
      [
        { t: 0.0, pose: ENEMY_READY },
        {
          t: 0.16,
          pose: mergePose(ENEMY_READY, {
            [B.Hips]: [-14, 10, -8],
            [B.Spine]: [-16, 8, -4],
            [B.Spine1]: [-14, 6, -4],
            [B.Head]: [-22, -10, -6],
            [B.LArm]: [-24, -18, -32],
            [B.RArm]: [-24, 18, 32],
            [B.LLeg]: [28, 0, 0],
            [B.RLeg]: [24, 0, 0],
          }),
        },
        {
          t: 0.45,
          pose: mergePose(ENEMY_READY, {
            [B.Hips]: [36, -10, -12],
            [B.Spine]: [20, -6, -6],
            [B.Spine1]: [16, -4, -6],
            [B.Head]: [14, 10, -8],
            [B.LArm]: [14, -16, -26],
            [B.RArm]: [16, 16, 26],
            [B.LUpLeg]: [-16, -10, 10],
            [B.LLeg]: [60, 0, 0],
            [B.RUpLeg]: [-14, 10, -10],
            [B.RLeg]: [54, 0, 0],
          }),
        },
        {
          t: 0.82,
          pose: mergePose(ENEMY_DEAD, {
            [B.Hips]: [-4, 2, 2],
            [B.LArm]: [-6, 0, -6],
            [B.RArm]: [-6, 0, 6],
          }),
        },
        { t: 1.0, pose: ENEMY_DEAD },
        { t: 1.15, pose: ENEMY_DEAD },
      ],
      false
    ),
  });

  return clips;
}

// ---------------------------------------------------------------------------
// GLB Export + Self-Validation
// ---------------------------------------------------------------------------
function buildPackDocument(packName, clipDefs) {
  const doc = new Document();
  doc.getRoot().getAsset().generator = 'Procedura tools/build-animation-packs.mjs';
  const buffer = doc.createBuffer(packName);
  const scene = doc.createScene(packName);

  const armature = doc.createNode('SmartRigArmature');
  scene.addChild(armature);

  const nodeMap = new Map();
  for (const def of BONE_DEFS) {
    const node = doc
      .createNode(def.name)
      .setTranslation(def.t)
      .setRotation(quatNormalize(def.r))
      .setScale([1, 1, 1]);
    nodeMap.set(def.name, node);
  }
  for (const def of BONE_DEFS) {
    const node = nodeMap.get(def.name);
    if (def.parent) {
      nodeMap.get(def.parent).addChild(node);
    } else {
      armature.addChild(node);
    }
  }

  for (const clip of clipDefs) {
    const anim = doc.createAnimation(clip.name);
    const inputAccessor = doc
      .createAccessor(`${clip.name}_time`)
      .setType('SCALAR')
      .setArray(clip.times)
      .setBuffer(buffer);

    for (const [boneName, quatArray] of clip.tracks.entries()) {
      // Self-validate unit quaternions & finite values
      for (let i = 0; i < quatArray.length; i += 4) {
        const len = Math.hypot(quatArray[i], quatArray[i + 1], quatArray[i + 2], quatArray[i + 3]);
        if (!Number.isFinite(len) || Math.abs(len - 1) > 1e-4) {
          throw new Error(`Invalid quaternion in ${packName}/${clip.name}/${boneName} at frame ${i / 4}: len=${len}`);
        }
      }

      const outputAccessor = doc
        .createAccessor(`${clip.name}_${boneName}_rot`)
        .setType('VEC4')
        .setArray(quatArray)
        .setBuffer(buffer);

      const sampler = doc
        .createAnimationSampler()
        .setInterpolation('LINEAR')
        .setInput(inputAccessor)
        .setOutput(outputAccessor);

      const channel = doc
        .createAnimationChannel()
        .setTargetNode(nodeMap.get(boneName))
        .setTargetPath('rotation')
        .setSampler(sampler);

      anim.addSampler(sampler);
      anim.addChannel(channel);
    }
  }

  return doc;
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const io = new NodeIO();

  const packs = [
    { id: 'humanoid_core', clips: buildHumanoidCoreClips() },
    { id: 'hero_combat', clips: buildHeroCombatClips() },
    { id: 'enemy_core', clips: buildEnemyCoreClips() },
  ];

  for (const pack of packs) {
    const outPath = resolve(OUT_DIR, `${pack.id}.glb`);
    const doc = buildPackDocument(pack.id, pack.clips);
    await io.write(outPath, doc);

    const bytes = statSync(outPath).size;
    if (bytes > MAX_PACK_BYTES) {
      throw new Error(`${pack.id}.glb exceeded ${MAX_PACK_BYTES} byte budget: ${bytes} bytes`);
    }

    const summary = pack.clips
      .map((c) => `${c.name}(${c.times[c.times.length - 1].toFixed(2)}s${c.looping ? ',loop' : ''})`)
      .join(', ');
    console.log(
      `[build-animation-packs] Wrote ${pack.id}.glb: ${(bytes / 1024).toFixed(1)} KB, ${BONE_DEFS.length} bones, ${pack.clips.length} clips [${summary}]`
    );
  }
}

main().catch((err) => {
  console.error(`[build-animation-packs] FAILED: ${err.message}`);
  process.exit(1);
});
