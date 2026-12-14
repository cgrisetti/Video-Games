#!/usr/bin/env node
/**
 * Deterministic Node glTF 2.0 auto-rigging & WebP optimization pipeline
 * for World Bosses (`balgorath`, `skald_vyr`, `brinemantle`) and Barnaby's `auditor` summon.
 *
 * ZERO external API calls — performs:
 *   1. Source inspection (bbox, vertex/tri count, facing direction, texture formats)
 *   2. Transform baking, scale normalization, ground alignment (y = 0), XZ centering, +Z facing
 *   3. Topology welding & Meshopt triangle simplification (before skinning)
 *   4. Deterministic anatomical bone hierarchy creation + inverse bind matrices
 *   5. Smooth spatial capsule-distance + anatomical-region skinning (`JOINTS_0` / `WEIGHTS_0`)
 *   6. Sharp WebP PBR texture compression & resize (keeping every `.glb` < 3.5 MB)
 *   7. glTF-Transform + Three.js GLTFLoader readback verification
 *
 * Usage:
 *   node scripts/rig-and-optimize-bosses.mjs
 */

import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const MAX_OUTPUT_BYTES = 3.5 * 1024 * 1024;
const WEBP_QUALITY_COLOUR = 82;
const WEBP_QUALITY_NORMAL = 90;
const WEBP_QUALITY_OTHER = 80;

// ============================================================================
// CHARACTER CONFIGURATIONS & NORMALIZED ANATOMICAL SKELETON SPECS
// ============================================================================
// All joint coordinates are specified in normalized H = 1.0 space
// (grounded at y = 0, centered on X = 0 & Z = 0, facing +Z, +X = Left, -X = Right),
// then scaled by `targetHeight` when building the exported glTF skeleton.

function makeBipedSkeleton(opts) {
  const {
    hips = [0, 0.43, 0.03],
    spine = [0, 0.50, 0.03],
    spine1 = [0, 0.58, 0.03],
    spine2 = [0, 0.65, 0.03],
    neck = [0, 0.73, 0.03],
    head = [0, 0.79, 0.04],
    jaw = [0, 0.76, 0.09],
    shoulderX = 0.09,
    shoulderY = 0.67,
    shoulderZ = 0.02,
    armX = 0.17,
    armY = 0.63,
    armZ = 0.03,
    foreArmX = 0.24,
    foreArmY = 0.53,
    foreArmZ = 0.04,
    handX = 0.29,
    handY = 0.44,
    handZ = 0.05,
    upLegX = 0.10,
    upLegY = 0.39,
    upLegZ = 0.02,
    legX = 0.11,
    legY = 0.21,
    legZ = 0.01,
    footX = 0.11,
    footY = 0.05,
    footZ = 0.04,
    topHat = null,
    cape = null,
    wings = null,
    tail = null,
  } = opts;

  const bones = [
    { name: 'Root', parent: null, pos: [0, 0, 0], tip: [0, 0.1, 0], sigma: 0.01, role: 'root' },
    { name: 'Hips', parent: 'Root', pos: hips, tip: spine, sigma: 0.10, role: 'hips' },
    { name: 'Spine', parent: 'Hips', pos: spine, tip: spine1, sigma: 0.10, role: 'torso' },
    { name: 'Spine1', parent: 'Spine', pos: spine1, tip: spine2, sigma: 0.10, role: 'torso' },
    { name: 'Spine2', parent: 'Spine1', pos: spine2, tip: neck, sigma: 0.11, role: 'chest' },
    { name: 'Neck', parent: 'Spine2', pos: neck, tip: head, sigma: 0.095, role: 'neck' },
    { name: 'Head', parent: 'Neck', pos: head, tip: [head[0], head[1] + 0.08, head[2]], sigma: 0.09, role: 'head' },
    { name: 'Jaw', parent: 'Head', pos: jaw, tip: [jaw[0], jaw[1] - 0.02, jaw[2] + 0.05], sigma: 0.05, role: 'jaw' },

    // Left Arm (+X)
    { name: 'LeftShoulder', parent: 'Spine2', pos: [shoulderX, shoulderY, shoulderZ], tip: [armX, armY, armZ], sigma: 0.065, role: 'armL' },
    { name: 'LeftArm', parent: 'LeftShoulder', pos: [armX, armY, armZ], tip: [foreArmX, foreArmY, foreArmZ], sigma: 0.065, role: 'armL' },
    { name: 'LeftForeArm', parent: 'LeftArm', pos: [foreArmX, foreArmY, foreArmZ], tip: [handX, handY, handZ], sigma: 0.06, role: 'armL' },
    { name: 'LeftHand', parent: 'LeftForeArm', pos: [handX, handY, handZ], tip: [handX + 0.05, handY - 0.04, handZ + 0.02], sigma: 0.055, role: 'armL' },

    // Right Arm (-X)
    { name: 'RightShoulder', parent: 'Spine2', pos: [-shoulderX, shoulderY, shoulderZ], tip: [-armX, armY, armZ], sigma: 0.065, role: 'armR' },
    { name: 'RightArm', parent: 'RightShoulder', pos: [-armX, armY, armZ], tip: [-foreArmX, foreArmY, foreArmZ], sigma: 0.065, role: 'armR' },
    { name: 'RightForeArm', parent: 'RightArm', pos: [-foreArmX, foreArmY, foreArmZ], tip: [-handX, handY, handZ], sigma: 0.06, role: 'armR' },
    { name: 'RightHand', parent: 'RightForeArm', pos: [-handX, handY, handZ], tip: [-handX - 0.05, handY - 0.04, handZ + 0.02], sigma: 0.055, role: 'armR' },

    // Left Leg (+X)
    { name: 'LeftUpLeg', parent: 'Hips', pos: [upLegX, upLegY, upLegZ], tip: [legX, legY, legZ], sigma: 0.075, role: 'legL' },
    { name: 'LeftLeg', parent: 'LeftUpLeg', pos: [legX, legY, legZ], tip: [footX, footY, footZ], sigma: 0.07, role: 'legL' },
    { name: 'LeftFoot', parent: 'LeftLeg', pos: [footX, footY, footZ], tip: [footX, 0.01, footZ + 0.06], sigma: 0.065, role: 'legL' },

    // Right Leg (-X)
    { name: 'RightUpLeg', parent: 'Hips', pos: [-upLegX, upLegY, upLegZ], tip: [-legX, legY, legZ], sigma: 0.075, role: 'legR' },
    { name: 'RightLeg', parent: 'RightUpLeg', pos: [-legX, legY, legZ], tip: [-footX, footY, footZ], sigma: 0.07, role: 'legR' },
    { name: 'RightFoot', parent: 'RightLeg', pos: [-footX, footY, footZ], tip: [-footX, 0.01, footZ + 0.06], sigma: 0.065, role: 'legR' },
  ];

  if (topHat) {
    bones.push({
      name: 'TopHat',
      parent: 'Head',
      pos: topHat.pos,
      tip: topHat.tip,
      sigma: 0.08,
      role: 'topHat',
    });
  }
  if (cape) {
    bones.push({
      name: 'Cape',
      parent: 'Spine1',
      pos: cape.pos,
      tip: cape.tip,
      sigma: 0.11,
      role: 'cape',
    });
  }
  if (wings) {
    bones.push(
      {
        name: 'WingL',
        parent: 'Spine2',
        pos: wings.posL,
        tip: wings.tipL,
        sigma: 0.11,
        role: 'wingL',
      },
      {
        name: 'WingR',
        parent: 'Spine2',
        pos: wings.posR,
        tip: wings.tipR,
        sigma: 0.11,
        role: 'wingR',
      }
    );
  }
  if (tail) {
    bones.push({
      name: 'Tail',
      parent: 'Hips',
      pos: tail.pos,
      tip: tail.tip,
      sigma: 0.07,
      role: 'tail',
    });
  }

  return bones;
}

function makeWyrmSkeleton() {
  return [
    { name: 'Root', parent: null, pos: [0, 0, 0], tip: [0, 0.1, 0], sigma: 0.01, role: 'root' },
    { name: 'Hips', parent: 'Root', pos: [0, 0.38, 0.05], tip: [0, 0.50, 0.04], sigma: 0.11, role: 'wyrmHips' },
    { name: 'Spine', parent: 'Hips', pos: [0, 0.50, 0.04], tip: [0, 0.63, 0.04], sigma: 0.11, role: 'wyrmSpine' },
    { name: 'Chest', parent: 'Spine', pos: [0, 0.63, 0.04], tip: [0, 0.73, 0.06], sigma: 0.11, role: 'wyrmChest' },
    { name: 'Neck1', parent: 'Chest', pos: [0, 0.73, 0.06], tip: [0, 0.80, 0.10], sigma: 0.08, role: 'wyrmNeck' },
    { name: 'Neck2', parent: 'Neck1', pos: [0, 0.80, 0.10], tip: [0, 0.86, 0.14], sigma: 0.075, role: 'wyrmNeck' },
    { name: 'Head', parent: 'Neck2', pos: [0, 0.86, 0.14], tip: [0, 0.90, 0.20], sigma: 0.085, role: 'wyrmHead' },
    { name: 'Jaw', parent: 'Head', pos: [0, 0.81, 0.16], tip: [0, 0.79, 0.21], sigma: 0.055, role: 'wyrmJaw' },

    // Left Wing (+X)
    { name: 'WingL_Base', parent: 'Chest', pos: [0.12, 0.65, -0.04], tip: [0.24, 0.71, -0.10], sigma: 0.095, role: 'wyrmWingL' },
    { name: 'WingL_Mid', parent: 'WingL_Base', pos: [0.24, 0.71, -0.10], tip: [0.33, 0.57, -0.16], sigma: 0.10, role: 'wyrmWingL' },
    { name: 'WingL_Tip', parent: 'WingL_Mid', pos: [0.33, 0.57, -0.16], tip: [0.34, 0.36, -0.20], sigma: 0.105, role: 'wyrmWingL' },

    // Right Wing (-X)
    { name: 'WingR_Base', parent: 'Chest', pos: [-0.12, 0.65, -0.04], tip: [-0.24, 0.71, -0.10], sigma: 0.095, role: 'wyrmWingR' },
    { name: 'WingR_Mid', parent: 'WingR_Base', pos: [-0.24, 0.71, -0.10], tip: [-0.33, 0.57, -0.16], sigma: 0.10, role: 'wyrmWingR' },
    { name: 'WingR_Tip', parent: 'WingR_Mid', pos: [-0.33, 0.57, -0.16], tip: [-0.34, 0.36, -0.20], sigma: 0.105, role: 'wyrmWingR' },

    // Tail
    { name: 'Tail1', parent: 'Hips', pos: [0, 0.44, -0.04], tip: [0, 0.43, -0.07], sigma: 0.095, role: 'wyrmTail' },
    { name: 'Tail2', parent: 'Tail1', pos: [0, 0.43, -0.07], tip: [0, 0.42, -0.11], sigma: 0.095, role: 'wyrmTail' },
    { name: 'Tail3', parent: 'Tail2', pos: [0, 0.42, -0.11], tip: [0, 0.41, -0.15], sigma: 0.095, role: 'wyrmTail' },

    // Front Clawed Limbs
    { name: 'FrontLegL', parent: 'Chest', pos: [0.16, 0.59, 0.09], tip: [0.27, 0.45, 0.16], sigma: 0.075, role: 'wyrmFrontL' },
    { name: 'FrontLegR', parent: 'Chest', pos: [-0.16, 0.59, 0.09], tip: [-0.27, 0.45, 0.16], sigma: 0.075, role: 'wyrmFrontR' },

    // Hind Legs
    { name: 'BackLegL', parent: 'Hips', pos: [0.14, 0.29, 0.06], tip: [0.17, 0.04, 0.13], sigma: 0.09, role: 'wyrmBackL' },
    { name: 'BackLegR', parent: 'Hips', pos: [-0.14, 0.29, 0.06], tip: [-0.17, 0.04, 0.13], sigma: 0.09, role: 'wyrmBackR' },
  ];
}

const CHARACTER_JOBS = [
  {
    id: 'skald_vyr',
    label: 'Skald-Vyr, the Hoarfrost Wyrm',
    archetype: 'wyrm',
    inputFile: path.join(REPO_ROOT, 'art-source', 'meshy-unrigged', 'skald_vyr_unrigged.glb'),
    outputFile: path.join(REPO_ROOT, 'client', 'public', 'models', 'bosses', 'skald_vyr.glb'),
    targetHeight: 5.1,
    targetTris: 16000,
    textureSize: 1024,
    bones: makeWyrmSkeleton(),
  },
  {
    id: 'brinemantle',
    label: 'Emperor Brinemantle',
    archetype: 'biped',
    inputFile: path.join(REPO_ROOT, 'art-source', 'meshy-unrigged', 'brinemantle_unrigged.glb'),
    outputFile: path.join(REPO_ROOT, 'client', 'public', 'models', 'bosses', 'brinemantle.glb'),
    targetHeight: 4.5,
    targetTris: 16000,
    textureSize: 1024,
    bones: makeBipedSkeleton({
      hips: [0, 0.42, 0.02],
      spine: [0, 0.50, 0.02],
      spine1: [0, 0.57, 0.02],
      spine2: [0, 0.65, 0.02],
      neck: [0, 0.73, 0.02],
      head: [0, 0.79, 0.03],
      jaw: [0, 0.75, 0.08],
      shoulderX: 0.10,
      shoulderY: 0.67,
      armX: 0.17,
      armY: 0.64,
      armZ: 0.03,
      foreArmX: 0.22,
      foreArmY: 0.56,
      foreArmZ: 0.05,
      handX: 0.26,
      handY: 0.48,
      handZ: 0.09,
      upLegX: 0.10,
      upLegY: 0.38,
      legX: 0.11,
      legY: 0.21,
      footX: 0.11,
      footY: 0.05,
      footZ: 0.03,
      cape: { pos: [0, 0.55, -0.07], tip: [0, 0.18, -0.11] },
    }),
  },
  {
    id: 'balgorath',
    label: 'Balgorath, the Cinder-Scourge',
    archetype: 'biped',
    inputFile: path.join(REPO_ROOT, 'art-source', 'meshy-unrigged', 'balgorath_unrigged.glb'),
    outputFile: path.join(REPO_ROOT, 'client', 'public', 'models', 'bosses', 'balgorath.glb'),
    targetHeight: 5.0,
    targetTris: 15000,
    textureSize: 1024,
    bones: makeBipedSkeleton({
      hips: [0, 0.42, 0.04],
      spine: [0, 0.50, 0.05],
      spine1: [0, 0.58, 0.05],
      spine2: [0, 0.66, 0.05],
      neck: [0, 0.74, 0.07],
      head: [0, 0.81, 0.10],
      jaw: [0, 0.76, 0.17],
      shoulderX: 0.14,
      shoulderY: 0.66,
      shoulderZ: 0.04,
      armX: 0.25,
      armY: 0.60,
      armZ: 0.04,
      foreArmX: 0.37,
      foreArmY: 0.50,
      foreArmZ: 0.06,
      handX: 0.48,
      handY: 0.42,
      handZ: 0.09,
      upLegX: 0.13,
      upLegY: 0.37,
      upLegZ: 0.03,
      legX: 0.15,
      legY: 0.20,
      legZ: 0.02,
      footX: 0.16,
      footY: 0.05,
      footZ: 0.05,
      wings: {
        posL: [0.16, 0.66, -0.09],
        tipL: [0.34, 0.55, -0.20],
        posR: [-0.16, 0.66, -0.09],
        tipR: [-0.34, 0.55, -0.20],
      },
    }),
  },
  {
    id: 'auditor',
    label: 'The Auditor (Barnaby Summon)',
    archetype: 'biped',
    inputFile: path.join(REPO_ROOT, 'art-source', 'meshy-unrigged', 'auditor_unrigged.glb'),
    outputFile: path.join(REPO_ROOT, 'client', 'public', 'models', 'barnaby', 'auditor.glb'),
    targetHeight: 3.2,
    targetTris: 16000,
    textureSize: 1024,
    bones: makeBipedSkeleton({
      hips: [0, 0.44, 0.04],
      spine: [0, 0.51, 0.04],
      spine1: [0, 0.58, 0.04],
      spine2: [0, 0.65, 0.04],
      neck: [0, 0.72, 0.03],
      head: [0, 0.77, 0.03],
      jaw: [0, 0.74, 0.07],
      shoulderX: 0.09,
      shoulderY: 0.66,
      armX: 0.16,
      armY: 0.62,
      foreArmX: 0.23,
      foreArmY: 0.53,
      handX: 0.29,
      handY: 0.44,
      handZ: 0.04,
      upLegX: 0.10,
      upLegY: 0.39,
      legX: 0.11,
      legY: 0.22,
      footX: 0.11,
      footY: 0.05,
      footZ: 0.04,
      topHat: { pos: [0, 0.84, 0.03], tip: [0, 0.98, 0.03] },
      cape: { pos: [0, 0.52, -0.07], tip: [0, 0.24, -0.10] },
    }),
  },
];

// ============================================================================
// GEOMETRY INSPECTION & SPATIAL HELPERS
// ============================================================================

function inspectDocument(doc, filePath) {
  const root = doc.getRoot();
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let totalVerts = 0;
  let totalTris = 0;
  let feetZSum = 0;
  let feetCount = 0;

  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      const idx = prim.getIndices();
      const vCount = pos ? pos.getCount() : 0;
      const tCount = idx ? idx.getCount() / 3 : vCount / 3;
      totalVerts += vCount;
      totalTris += tCount;
      if (!pos) continue;
      const arr = pos.getArray();
      for (let i = 0; i < vCount; i++) {
        const x = arr[i * 3];
        const y = arr[i * 3 + 1];
        const z = arr[i * 3 + 2];
        if (x < min[0]) min[0] = x;
        if (y < min[1]) min[1] = y;
        if (z < min[2]) min[2] = z;
        if (x > max[0]) max[0] = x;
        if (y > max[1]) max[1] = y;
        if (z > max[2]) max[2] = z;
      }
    }
  }

  const height = max[1] - min[1];
  const centerZ = (min[2] + max[2]) * 0.5;
  const footCutoff = min[1] + height * 0.06;
  const headLow = min[1] + height * 0.72;
  const headHigh = min[1] + height * 0.92;
  let footFrontMax = -Infinity;
  let footBackMin = Infinity;
  let headZSum = 0;
  let headCount = 0;
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const arr = pos.getArray();
      for (let i = 0; i < pos.getCount(); i++) {
        const x = arr[i * 3];
        const y = arr[i * 3 + 1];
        const z = arr[i * 3 + 2];
        if (y <= footCutoff) {
          if (z > footFrontMax) footFrontMax = z;
          if (z < footBackMin) footBackMin = z;
          feetZSum += z;
          feetCount++;
        }
        if (y >= headLow && y <= headHigh && Math.abs(x) < height * 0.16) {
          headZSum += z;
          headCount++;
        }
      }
    }
  }
  const footZAvg = feetCount > 0 ? feetZSum / feetCount : centerZ;
  const headZAvg = headCount > 0 ? headZSum / headCount : centerZ;
  const toeBias = (footFrontMax - centerZ) - (centerZ - footBackMin);
  const facingDir = headZAvg + toeBias * 0.5 >= centerZ - 0.02 ? '+Z' : '-Z';
  const textures = root.listTextures().map((t) => ({
    name: t.getName() || 'unnamed',
    mime: t.getMimeType(),
    size: t.getSize(),
    kb: Math.round((t.getImage()?.byteLength || 0) / 1024),
  }));

  return {
    fileBytes: statSync(filePath).size,
    verts: totalVerts,
    tris: Math.round(totalTris),
    min,
    max,
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    facingDir,
    textures,
  };
}

function pointToSegmentDist(px, py, pz, ax, ay, az, bx, by, bz) {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const apx = px - ax;
  const apy = py - ay;
  const apz = pz - az;
  const abLenSq = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (abLenSq > 1e-10) {
    t = (apx * abx + apy * aby + apz * abz) / abLenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const cz = az + abz * t;
  return Math.hypot(px - cx, py - cy, pz - cz);
}

/**
 * Computes anatomical region penalty (in normalized H = 1.0 units) so left/right limbs,
 * wings, cape, top hat, jaw, front/back legs, and tail deform cleanly without cross-bleeding.
 */
function anatomicalPenalty(role, x, y, z) {
  switch (role) {
    case 'root':
      return 10.0; // Root bone carries zero mesh skinning weights
    case 'armL':
      return (x < 0.04 ? 0.35 : 0) + (y < 0.32 ? 0.25 : 0) + (z < -0.10 ? 0.20 : 0);
    case 'armR':
      return (x > -0.04 ? 0.35 : 0) + (y < 0.32 ? 0.25 : 0) + (z < -0.10 ? 0.20 : 0);
    case 'legL':
      return (x < -0.01 ? 0.45 : 0) + (y > 0.46 ? 0.35 : 0);
    case 'legR':
      return (x > 0.01 ? 0.45 : 0) + (y > 0.46 ? 0.35 : 0);
    case 'topHat':
      return y < 0.80 ? 0.50 : 0;
    case 'jaw':
      return (y < 0.70 || y > 0.84 ? 0.25 : 0) + (z < 0.03 ? 0.25 : 0);
    case 'cape':
      return (z > -0.04 ? 0.35 : 0) + (y > 0.72 ? 0.30 : 0);
    case 'wingL':
      return (x < 0.10 ? 0.35 : 0) + (z > -0.03 ? 0.30 : 0);
    case 'wingR':
      return (x > -0.10 ? 0.35 : 0) + (z > -0.03 ? 0.30 : 0);
    case 'tail':
      return (z > -0.03 ? 0.30 : 0) + (Math.abs(x) > 0.14 ? 0.25 : 0) + (y > 0.44 ? 0.25 : 0);

    // Wyrm / Dragon roles
    case 'wyrmWingL':
      return (x < 0.09 ? 0.40 : 0) + (z > -0.01 ? 0.28 : 0) + (y < 0.26 ? 0.25 : 0);
    case 'wyrmWingR':
      return (x > -0.09 ? 0.40 : 0) + (z > -0.01 ? 0.28 : 0) + (y < 0.26 ? 0.25 : 0);
    case 'wyrmFrontL':
      return (x < 0.08 ? 0.40 : 0) + (z < 0.02 ? 0.28 : 0) + (y < 0.30 || y > 0.70 ? 0.22 : 0);
    case 'wyrmFrontR':
      return (x > -0.08 ? 0.40 : 0) + (z < 0.02 ? 0.28 : 0) + (y < 0.30 || y > 0.70 ? 0.22 : 0);
    case 'wyrmBackL':
      return (x < -0.01 ? 0.45 : 0) + (y > 0.38 ? 0.32 : 0) + (z < -0.09 ? 0.22 : 0);
    case 'wyrmBackR':
      return (x > 0.01 ? 0.45 : 0) + (y > 0.38 ? 0.32 : 0) + (z < -0.09 ? 0.22 : 0);
    case 'wyrmTail':
      return (z > -0.01 ? 0.30 : 0) + (Math.abs(x) > 0.17 ? 0.25 : 0) + (y > 0.45 ? 0.25 : 0);
    case 'wyrmJaw':
      return (y < 0.75 || y > 0.87 ? 0.22 : 0) + (z < 0.06 ? 0.22 : 0);
    default:
      return 0;
  }
}

/**
 * Bakes node world transforms into vertex POSITION/NORMAL, normalizes geometry so
 * minY = 0.0, centerX = 0.0, centerZ = 0.0, height = targetHeight, facing +Z.
 */
function bakeAndNormalizeMeshes(doc, targetHeight, flipFacing180 = false) {
  const root = doc.getRoot();
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  // Bake each mesh node's world matrix into vertex positions & normals first
  const m4 = new THREE.Matrix4();
  const n3 = new THREE.Matrix3();
  const v = new THREE.Vector3();

  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    m4.fromArray(node.getWorldMatrix());
    n3.getNormalMatrix(m4);

    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (pos) {
        const arr = pos.getArray();
        for (let i = 0; i < pos.getCount(); i++) {
          v.set(arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]).applyMatrix4(m4);
          if (flipFacing180) {
            v.x = -v.x;
            v.z = -v.z;
          }
          arr[i * 3] = v.x;
          arr[i * 3 + 1] = v.y;
          arr[i * 3 + 2] = v.z;
          if (v.x < minX) minX = v.x;
          if (v.y < minY) minY = v.y;
          if (v.z < minZ) minZ = v.z;
          if (v.x > maxX) maxX = v.x;
          if (v.y > maxY) maxY = v.y;
          if (v.z > maxZ) maxZ = v.z;
        }
        pos.setArray(arr);
      }

      const nrm = prim.getAttribute('NORMAL');
      if (nrm) {
        const arr = nrm.getArray();
        for (let i = 0; i < nrm.getCount(); i++) {
          v.set(arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]).applyMatrix3(n3).normalize();
          if (flipFacing180) {
            v.x = -v.x;
            v.z = -v.z;
          }
          arr[i * 3] = v.x;
          arr[i * 3 + 1] = v.y;
          arr[i * 3 + 2] = v.z;
        }
        nrm.setArray(arr);
      }
    }

    node.setTranslation([0, 0, 0]);
    node.setRotation([0, 0, 0, 1]);
    node.setScale([1, 1, 1]);
  }

  const rawHeight = Math.max(1e-5, maxY - minY);
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const scale = targetHeight / rawHeight;

  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const arr = pos.getArray();
      for (let i = 0; i < pos.getCount(); i++) {
        arr[i * 3] = (arr[i * 3] - cx) * scale;
        arr[i * 3 + 1] = (arr[i * 3 + 1] - minY) * scale;
        arr[i * 3 + 2] = (arr[i * 3 + 2] - cz) * scale;
      }
      pos.setArray(arr);
    }
  }
}

/**
 * Simplifies high-poly meshes cleanly while preserving UV seams and silhouettes.
 * Falls back to position-welded MeshoptSimplifier with seam UV matching when
 * fragmented UV islands stop standard gltf-transform simplify above budget.
 */
async function optimizeMeshTopology(doc, targetTris) {
  const countTris = () =>
    doc.getRoot().listMeshes().reduce(
      (sum, m) =>
        sum +
        m.listPrimitives().reduce((ps, p) => {
          const idx = p.getIndices();
          const pos = p.getAttribute('POSITION');
          return ps + (idx ? idx.getCount() / 3 : pos ? pos.getCount() / 3 : 0);
        }, 0),
      0
    );

  const initialTris = countTris();
  await doc.transform(weld());
  if (initialTris > targetTris * 1.1) {
    const ratio = Math.max(0.35, Math.min(1.0, targetTris / initialTris));
    await doc.transform(
      simplify({
        simplifier: MeshoptSimplifier,
        ratio,
        error: 0.02,
      }),
      dedup(),
      prune()
    );
  }

  if (countTris() <= targetTris * 1.15) {
    await doc.transform(dedup(), prune());
    return;
  }

  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const posAttr = prim.getAttribute('POSITION');
      const idxAttr = prim.getIndices();
      if (!posAttr || !idxAttr) continue;

      const pos = posAttr.getArray();
      const nrmAttr = prim.getAttribute('NORMAL');
      const uvAttr = prim.getAttribute('TEXCOORD_0');
      const nrm = nrmAttr ? nrmAttr.getArray() : null;
      const uv = uvAttr ? uvAttr.getArray() : null;
      const idx = idxAttr.getArray();

      const posMap = new Map();
      const uniquePos = [];
      const uidToVerts = [];
      const remap = new Uint32Array(pos.length / 3);

      for (let i = 0; i < pos.length / 3; i++) {
        const k = `${Math.round(pos[i * 3] * 1e4)},${Math.round(pos[i * 3 + 1] * 1e4)},${Math.round(pos[i * 3 + 2] * 1e4)}`;
        let uid = posMap.get(k);
        if (uid === undefined) {
          uid = uidToVerts.length;
          posMap.set(k, uid);
          uidToVerts.push([i]);
          uniquePos.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        } else {
          uidToVerts[uid].push(i);
        }
        remap[i] = uid;
      }

      const compactIdx = new Uint32Array(idx.length);
      for (let i = 0; i < idx.length; i++) compactIdx[i] = remap[idx[i]];

      const [simpIdx] = MeshoptSimplifier.simplify(
        compactIdx,
        new Float32Array(uniquePos),
        3,
        targetTris * 3,
        0.04
      );

      const outVertMap = new Map();
      const outPos = [];
      const outNrm = nrm ? [] : null;
      const outUv = uv ? [] : null;
      const outIdx = new Uint32Array(simpIdx.length);

      const getOutVert = (origVi) => {
        let oi = outVertMap.get(origVi);
        if (oi === undefined) {
          oi = outPos.length / 3;
          outVertMap.set(origVi, oi);
          outPos.push(pos[origVi * 3], pos[origVi * 3 + 1], pos[origVi * 3 + 2]);
          if (outNrm) outNrm.push(nrm[origVi * 3], nrm[origVi * 3 + 1], nrm[origVi * 3 + 2]);
          if (outUv) outUv.push(uv[origVi * 2], uv[origVi * 2 + 1]);
        }
        return oi;
      };

      for (let t = 0; t < simpIdx.length; t += 3) {
        const u0 = simpIdx[t];
        const u1 = simpIdx[t + 1];
        const u2 = simpIdx[t + 2];
        const c0 = uidToVerts[u0];
        const c1 = uidToVerts[u1];
        const c2 = uidToVerts[u2];
        let b0 = c0[0];
        let b1 = c1[0];
        let b2 = c2[0];
        if (uv && (c0.length > 1 || c1.length > 1 || c2.length > 1)) {
          let bestDist = Infinity;
          for (const v0 of c0) {
            for (const v1 of c1) {
              for (const v2 of c2) {
                const d =
                  Math.hypot(uv[v0 * 2] - uv[v1 * 2], uv[v0 * 2 + 1] - uv[v1 * 2 + 1]) +
                  Math.hypot(uv[v1 * 2] - uv[v2 * 2], uv[v1 * 2 + 1] - uv[v2 * 2 + 1]) +
                  Math.hypot(uv[v2 * 2] - uv[v0 * 2], uv[v2 * 2 + 1] - uv[v0 * 2 + 1]);
                if (d < bestDist) {
                  bestDist = d;
                  b0 = v0;
                  b1 = v1;
                  b2 = v2;
                }
              }
            }
          }
        }
        outIdx[t] = getOutVert(b0);
        outIdx[t + 1] = getOutVert(b1);
        outIdx[t + 2] = getOutVert(b2);
      }

      const buf = posAttr.getBuffer();
      prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(outPos)).setBuffer(buf));
      if (outNrm) prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(outNrm)).setBuffer(buf));
      if (outUv) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(outUv)).setBuffer(buf));
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(outIdx).setBuffer(buf));
    }
  }
  await doc.transform(dedup(), prune());
}

/**
 * Creates the clean glTF 2.0 Skeleton bone hierarchy, Inverse Bind Matrices,
 * and smooth spatially weighted JOINTS_0 / WEIGHTS_0 skinning attributes.
 */
function injectSkeletonAndSkin(doc, job) {
  const root = doc.getRoot();
  const scene = root.listScenes()[0] || doc.createScene('Scene');
  const buffer = root.listBuffers()[0] || doc.createBuffer();
  const H = job.targetHeight;

  // Build joint nodes in target space (pos * H)
  const boneMap = new Map();
  const jointNodes = [];
  const worldPositions = [];

  for (const spec of job.bones) {
    const worldPos = [spec.pos[0] * H, spec.pos[1] * H, spec.pos[2] * H];
    const node = doc.createNode(spec.name);
    if (spec.parent) {
      const parentInfo = boneMap.get(spec.parent);
      if (!parentInfo) throw new Error(`Missing parent bone ${spec.parent} for ${spec.name}`);
      parentInfo.node.addChild(node);
      node.setTranslation([
        worldPos[0] - parentInfo.worldPos[0],
        worldPos[1] - parentInfo.worldPos[1],
        worldPos[2] - parentInfo.worldPos[2],
      ]);
    } else {
      scene.addChild(node);
      node.setTranslation(worldPos);
    }
    node.setRotation([0, 0, 0, 1]);
    node.setScale([1, 1, 1]);

    const jointIndex = jointNodes.length;
    jointNodes.push(node);
    worldPositions.push(worldPos);
    boneMap.set(spec.name, { node, spec, worldPos, jointIndex });
  }

  // Inverse Bind Matrices (column-major MAT4: translation by -worldPos)
  const ibmArray = new Float32Array(jointNodes.length * 16);
  for (let j = 0; j < jointNodes.length; j++) {
    const [wx, wy, wz] = worldPositions[j];
    const off = j * 16;
    ibmArray[off + 0] = 1;
    ibmArray[off + 5] = 1;
    ibmArray[off + 10] = 1;
    ibmArray[off + 12] = -wx;
    ibmArray[off + 13] = -wy;
    ibmArray[off + 14] = -wz;
    ibmArray[off + 15] = 1;
  }
  const ibmAccessor = doc
    .createAccessor('InverseBindMatrices')
    .setType('MAT4')
    .setArray(ibmArray)
    .setBuffer(buffer);

  const skin = doc
    .createSkin(`${job.id}_Skin`)
    .setSkeleton(boneMap.get('Root').node)
    .setInverseBindMatrices(ibmAccessor);
  for (const jNode of jointNodes) {
    skin.addJoint(jNode);
  }

  // Attach skin to all mesh nodes and compute per-vertex JOINTS_0 / WEIGHTS_0
  const fallbackJoint = boneMap.get('Hips')?.jointIndex ?? 1;
  const boneCount = job.bones.length;
  const scores = new Float64Array(boneCount);

  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    node.setName(`${job.id}_Mesh`);
    node.setSkin(skin);

    for (const prim of mesh.listPrimitives()) {
      const posAttr = prim.getAttribute('POSITION');
      if (!posAttr) continue;
      const posArr = posAttr.getArray();
      const vCount = posAttr.getCount();

      const jointsArr = new Uint8Array(vCount * 4);
      const weightsArr = new Float32Array(vCount * 4);

      for (let i = 0; i < vCount; i++) {
        // Compute weights in normalized H=1.0 space
        const vx = posArr[i * 3] / H;
        const vy = posArr[i * 3 + 1] / H;
        const vz = posArr[i * 3 + 2] / H;

        for (let b = 0; b < boneCount; b++) {
          const spec = job.bones[b];
          if (spec.role === 'root') {
            scores[b] = 0;
            continue;
          }
          const d = pointToSegmentDist(
            vx,
            vy,
            vz,
            spec.pos[0],
            spec.pos[1],
            spec.pos[2],
            spec.tip[0],
            spec.tip[1],
            spec.tip[2]
          );
          const dEff = d + anatomicalPenalty(spec.role, vx, vy, vz);
          const ratio = dEff / spec.sigma;
          scores[b] = Math.exp(-ratio * ratio);
        }

        // Pick top 4 joint influences
        let j0 = fallbackJoint, j1 = 0, j2 = 0, j3 = 0;
        let w0 = 0, w1 = 0, w2 = 0, w3 = 0;

        for (let b = 0; b < boneCount; b++) {
          const s = scores[b];
          if (s <= w3) continue;
          if (s > w0) {
            w3 = w2; j3 = j2;
            w2 = w1; j2 = j1;
            w1 = w0; j1 = j0;
            w0 = s;  j0 = b;
          } else if (s > w1) {
            w3 = w2; j3 = j2;
            w2 = w1; j2 = j1;
            w1 = s;  j1 = b;
          } else if (s > w2) {
            w3 = w2; j3 = j2;
            w2 = s;  j2 = b;
          } else {
            w3 = s;  j3 = b;
          }
        }

        const sum = w0 + w1 + w2 + w3;
        if (sum > 1e-12) {
          w0 /= sum;
          w1 /= sum;
          w2 /= sum;
          w3 /= sum;
          // Prune negligible micro-weights (< 0.01) and renormalize cleanly
          if (w3 < 0.01) { w3 = 0; j3 = 0; }
          if (w2 < 0.01) { w2 = 0; j2 = 0; }
          if (w1 < 0.01) { w1 = 0; j1 = 0; }
          const cleanSum = w0 + w1 + w2 + w3;
          w0 /= cleanSum;
          w1 /= cleanSum;
          w2 /= cleanSum;
          w3 /= cleanSum;
        } else {
          j0 = fallbackJoint; w0 = 1.0;
          j1 = 0; w1 = 0;
          j2 = 0; w2 = 0;
          j3 = 0; w3 = 0;
        }

        const o4 = i * 4;
        jointsArr[o4] = j0;
        jointsArr[o4 + 1] = j1;
        jointsArr[o4 + 2] = j2;
        jointsArr[o4 + 3] = j3;

        weightsArr[o4] = w0;
        weightsArr[o4 + 1] = w1;
        weightsArr[o4 + 2] = w2;
        weightsArr[o4 + 3] = w3;
      }

      prim.setAttribute(
        'JOINTS_0',
        doc.createAccessor('JOINTS_0').setType('VEC4').setArray(jointsArr).setBuffer(buffer)
      );
      prim.setAttribute(
        'WEIGHTS_0',
        doc.createAccessor('WEIGHTS_0').setType('VEC4').setArray(weightsArr).setBuffer(buffer)
      );
    }
  }
}

// ============================================================================
// READBACK VERIFICATION (glTF-Transform + Three.js GLTFLoader)
// ============================================================================

async function verifyExportedGlb(io, job) {
  const bytes = statSync(job.outputFile).size;
  if (bytes >= MAX_OUTPUT_BYTES) {
    throw new Error(`${job.id}: output size ${(bytes / 1024 / 1024).toFixed(2)} MB exceeds 3.5 MB cap`);
  }

  // 1. glTF-Transform readback check
  const doc = await io.read(job.outputFile);
  const root = doc.getRoot();
  const skins = root.listSkins();
  if (skins.length !== 1) {
    throw new Error(`${job.id}: expected 1 skin, found ${skins.length}`);
  }
  const jointNames = skins[0].listJoints().map((j) => j.getName());
  const expectedNames = job.bones.map((b) => b.name);
  if (JSON.stringify(jointNames) !== JSON.stringify(expectedNames)) {
    throw new Error(`${job.id}: joint mismatch: ${jointNames.join(',')} vs ${expectedNames.join(',')}`);
  }

  const info = inspectDocument(doc, job.outputFile);
  if (Math.abs(info.min[1]) > 1e-3 || Math.abs(info.size[1] - job.targetHeight) > 0.02) {
    throw new Error(
      `${job.id}: normalized bounds invalid minY=${info.min[1].toFixed(4)} height=${info.size[1].toFixed(4)} expected=${job.targetHeight}`
    );
  }

  // Verify every vertex has normalized skin weights summing to 1.0 and valid joint indices
  const bonePrimaryCounts = new Uint32Array(jointNames.length);
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const jAttr = prim.getAttribute('JOINTS_0');
      const wAttr = prim.getAttribute('WEIGHTS_0');
      if (!jAttr || !wAttr) {
        throw new Error(`${job.id}: primitive missing JOINTS_0 or WEIGHTS_0`);
      }
      const jArr = jAttr.getArray();
      const wArr = wAttr.getArray();
      const vCount = prim.getAttribute('POSITION').getCount();
      for (let i = 0; i < vCount; i++) {
        let sum = 0;
        let bestJ = 0;
        let bestW = -1;
        for (let k = 0; k < 4; k++) {
          const jIdx = jArr[i * 4 + k];
          const w = wArr[i * 4 + k];
          if (jIdx >= jointNames.length || !Number.isFinite(w) || w < 0) {
            throw new Error(`${job.id}: invalid joint/weight at vertex ${i}: joint=${jIdx}, w=${w}`);
          }
          if (w > bestW) {
            bestW = w;
            bestJ = jIdx;
          }
          sum += w;
        }
        bonePrimaryCounts[bestJ]++;
        if (Math.abs(sum - 1.0) > 1e-3) {
          throw new Error(`${job.id}: unnormalized skin weight sum=${sum} at vertex ${i}`);
        }
      }
    }
  }
  const zeroBones = jointNames.filter((name, idx) => name !== 'Root' && bonePrimaryCounts[idx] === 0);
  if (zeroBones.length > 0) {
    console.warn(`  [WARN] ${job.id} bones with 0 primary verts: ${zeroBones.join(', ')}`);
  }

  // 2. Three.js GLTFLoader structural parse check (strip image decode in headless Node)
  const rawBuf = readFileSync(job.outputFile);
  const arrayBuf = rawBuf.buffer.slice(rawBuf.byteOffset, rawBuf.byteOffset + rawBuf.byteLength);
  const loader = new GLTFLoader();
  // In headless Node without DOM, GLTFLoader's WebP/TextureLoader needs minimal
  // self/document/Image/URL shims during readback verification.
  const prevSelf = globalThis.self;
  const prevDocument = globalThis.document;
  const prevImage = globalThis.Image;
  const hadUrlCreate = typeof URL.createObjectURL === 'function';

  class MockImage {
    constructor() {
      this.height = 1;
      this.width = 1;
      this.onload = null;
      this.onerror = null;
      this._listeners = {};
    }
    addEventListener(type, fn) {
      (this._listeners[type] ||= []).push(fn);
    }
    removeEventListener(type, fn) {
      if (this._listeners[type]) {
        this._listeners[type] = this._listeners[type].filter((f) => f !== fn);
      }
    }
    set src(_val) {
      queueMicrotask(() => {
        if (this.onload) this.onload();
        for (const fn of this._listeners.load || []) fn({ target: this });
      });
    }
  }

  if (!prevSelf) globalThis.self = globalThis;
  if (!prevImage) globalThis.Image = MockImage;
  if (!prevDocument) {
    globalThis.document = {
      createElementNS: () => new MockImage(),
    };
  }
  if (!hadUrlCreate) {
    URL.createObjectURL = () => 'blob:node-verify';
    URL.revokeObjectURL = () => {};
  }

  let threeSkinnedMeshes = 0;
  let threeBones = 0;
  try {
    const gltf = await new Promise((resolve, reject) => {
      loader.parse(arrayBuf, '', resolve, reject);
    });
    gltf.scene.traverse((obj) => {
      if (obj.isSkinnedMesh) {
        threeSkinnedMeshes++;
        threeBones = Math.max(threeBones, obj.skeleton?.bones?.length || 0);
      }
    });
  } finally {
    if (!prevSelf) delete globalThis.self;
    if (!prevDocument) delete globalThis.document;
    if (!prevImage) delete globalThis.Image;
    if (!hadUrlCreate) {
      delete URL.createObjectURL;
      delete URL.revokeObjectURL;
    }
  }

  if (threeSkinnedMeshes === 0 || threeBones !== expectedNames.length) {
    throw new Error(
      `${job.id}: Three.js GLTFLoader check failed (skinnedMeshes=${threeSkinnedMeshes}, bones=${threeBones}, expected=${expectedNames.length})`
    );
  }

  return { info, jointNames, threeSkinnedMeshes, threeBones, bonePrimaryCounts };
}

// ============================================================================
// MAIN PIPELINE
// ============================================================================

async function main() {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  await MeshoptSimplifier.ready;

  console.log('=== Procedura Bosses & Auditor Deterministic Auto-Rig + WebP Pipeline ===\n');

  const results = [];

  for (const job of CHARACTER_JOBS) {
    if (!existsSync(job.inputFile)) {
      throw new Error(`Missing source file: ${job.inputFile}`);
    }

    const srcDoc = await io.read(job.inputFile);
    const srcInfo = inspectDocument(srcDoc, job.inputFile);
    console.log(`[INSPECT] ${job.id} (${path.relative(REPO_ROOT, job.inputFile)})`);
    console.log(
      `  Size: ${(srcInfo.fileBytes / 1024 / 1024).toFixed(2)} MB | Verts: ${srcInfo.verts} | Tris: ${srcInfo.tris} | Facing: ${srcInfo.facingDir}`
    );
    console.log(
      `  Raw BBox min=[${srcInfo.min.map((v) => v.toFixed(4)).join(', ')}] max=[${srcInfo.max.map((v) => v.toFixed(4)).join(', ')}]`
    );
    console.log(
      `  Textures: ${srcInfo.textures.map((t) => `${t.name}(${t.mime}, ${t.size?.join('x')}, ${t.kb}KB)`).join(', ')}`
    );

    // 1. Weld & simplify mesh topology before normalization & skinning
    await optimizeMeshTopology(srcDoc, job.targetTris);

    // 2. Normalize geometry & bake transforms to target height, grounded at y=0, facing +Z
    const flipFacing180 = srcInfo.facingDir !== '+Z';
    bakeAndNormalizeMeshes(srcDoc, job.targetHeight, flipFacing180);

    // 3. Compress all PBR textures to WebP
    const texCommon = { encoder: sharp, targetFormat: 'webp', resize: [job.textureSize, job.textureSize] };
    await srcDoc.transform(
      textureCompress({ ...texCommon, slots: /^baseColorTexture$/, quality: WEBP_QUALITY_COLOUR }),
      textureCompress({ ...texCommon, slots: /^normalTexture$/, quality: WEBP_QUALITY_NORMAL }),
      textureCompress({ ...texCommon, slots: /^(?!baseColorTexture$|normalTexture$).*/, quality: WEBP_QUALITY_OTHER })
    );

    // 4. Inject clean bone hierarchy, IBMs, and normalized JOINTS_0 / WEIGHTS_0 skinning
    injectSkeletonAndSkin(srcDoc, job);

    // 5. Write output GLB
    mkdirSync(path.dirname(job.outputFile), { recursive: true });
    await io.write(job.outputFile, srcDoc);

    // 6. Verify output GLB via glTF-Transform + Three.js GLTFLoader
    const verified = await verifyExportedGlb(io, job);
    const outMB = (verified.info.fileBytes / (1024 * 1024)).toFixed(2);
    console.log(`[EXPORT]  ${job.id} -> ${path.relative(REPO_ROOT, job.outputFile)}`);
    console.log(
      `  Size: ${outMB} MB (${verified.info.fileBytes} B) | Verts: ${verified.info.verts} | Tris: ${verified.info.tris}`
    );
    console.log(
      `  Norm BBox min=[${verified.info.min.map((v) => v.toFixed(4)).join(', ')}] max=[${verified.info.max.map((v) => v.toFixed(4)).join(', ')}] | Facing: ${verified.info.facingDir}`
    );
    console.log(
      `  WebP Textures: ${verified.info.textures.map((t) => `${t.name}(${t.mime}, ${t.size?.join('x')}, ${t.kb}KB)`).join(', ')}`
    );
    console.log(
      `  Skin Verified: ${verified.jointNames.length} bones (${verified.threeSkinnedMeshes} SkinnedMesh via Three.js GLTFLoader)`
    );
    console.log(`  Bones: ${verified.jointNames.join(', ')}\n`);

    results.push({ job, verified });
  }

  console.log(`ALL ${results.length} RIGGED & OPTIMIZED GLBs VERIFIED SUCCESSFULLY.`);
}

main().catch((err) => {
  console.error('[rig-and-optimize-bosses] FAILED:', err);
  process.exit(1);
});
