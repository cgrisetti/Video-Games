#!/usr/bin/env node
/**
 * Reproducible AAA prop & VFX `.glb` generator for Princess Brrr-gitta (`mirella`).
 *
 * Sculpts and exports 4 valid, compact glTF 2.0 binary (`.glb`) assets directly into
 * `client/public/models/mirella/`:
 *   1. `ice_shard.glb`      — multi-faceted sculpted glacial crystal lance + swept fins + inner core
 *   2. `glacial_pillar.glb` — carved-rune hexagonal ice monolith + flanking beveled shards + fractured base
 *   3. `frozen_cage.glb`    — jagged translucent crystal prison cage for frozen enemies
 *   4. `silver_teacup.glb`  — ornate royal silver teacup + saucer + frozen solid tea cube + upright spoon
 *
 * Usage:
 *   node scripts/build-mirella-aaa-assets.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(REPO_ROOT, 'client', 'public', 'models', 'mirella');

// ============================================================================
// DETERMINISTIC PRNG & GEOMETRY HELPERS
// ============================================================================

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function paintVerticalGradient(geo, lowHex, highHex, yMin, yMax) {
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const cLow = new THREE.Color(lowHex);
  const cHigh = new THREE.Color(highHex);
  const tmp = new THREE.Color();
  const span = Math.max(1e-4, yMax - yMin);

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, (y - yMin) / span));
    const smooth = t * t * (3 - 2 * t);
    tmp.copy(cLow).lerp(cHigh, smooth);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Merges an array of BufferGeometries into a single indexed/non-indexed BufferGeometry
 * preserving `position`, `normal`, optional `uv`, and optional `color` (if all have it).
 */
function mergeGeometries(geos) {
  const nonIndexed = geos.map((g) => {
    const c = g.index ? g.toNonIndexed() : g.clone();
    if (!c.getAttribute('normal')) {
      c.computeVertexNormals();
    }
    return c;
  });

  const hasColor = nonIndexed.every((g) => Boolean(g.getAttribute('color')));
  const hasUv = nonIndexed.every((g) => Boolean(g.getAttribute('uv')));

  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.getAttribute('position').count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = hasColor ? new Float32Array(totalVerts * 3) : null;
  const uvs = hasUv ? new Float32Array(totalVerts * 2) : null;

  let vOffset = 0;
  for (const g of nonIndexed) {
    const pos = g.getAttribute('position');
    const norm = g.getAttribute('normal');
    const col = hasColor ? g.getAttribute('color') : null;
    const uv = hasUv ? g.getAttribute('uv') : null;

    for (let i = 0; i < pos.count; i++) {
      const i3 = (vOffset + i) * 3;
      positions[i3] = pos.getX(i);
      positions[i3 + 1] = pos.getY(i);
      positions[i3 + 2] = pos.getZ(i);

      normals[i3] = norm.getX(i);
      normals[i3 + 1] = norm.getY(i);
      normals[i3 + 2] = norm.getZ(i);

      if (colors && col) {
        colors[i3] = col.getX(i);
        colors[i3 + 1] = col.getY(i);
        colors[i3 + 2] = col.getZ(i);
      }
      if (uvs && uv) {
        const i2 = (vOffset + i) * 2;
        uvs[i2] = uv.getX(i);
        uvs[i2 + 1] = uv.getY(i);
      }
    }
    vOffset += pos.count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (colors) merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (uvs) merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return merged;
}

/**
 * Applies flat-faceted normals so glacial crystal geometry catches sharp specular highlights.
 */
function makeFaceted(geo) {
  const flat = geo.index ? geo.toNonIndexed() : geo.clone();
  flat.computeVertexNormals();
  return flat;
}

// ============================================================================
// MINIMAL SPEC-COMPLIANT GLTF 2.0 BINARY (.GLB) WRITER (ZERO DOM DEPENDENCIES)
// ============================================================================

function pad4(n) {
  return (n + 3) & ~3;
}

/**
 * Serializes a Three.js Object3D hierarchy (Groups + Meshes with BufferGeometry &
 * MeshStandardMaterial/MeshBasicMaterial) into a compact, valid glTF 2.0 `.glb` Buffer.
 */
function exportGroupToGLB(rootGroup, assetName) {
  rootGroup.updateMatrixWorld(true);

  const binChunks = [];
  let binLength = 0;

  const bufferViews = [];
  const accessors = [];
  const materials = [];
  const materialMap = new Map();
  const meshes = [];
  const nodes = [];

  function appendBuffer(typedArray, target) {
    const rawBytes = Buffer.from(
      typedArray.buffer,
      typedArray.byteOffset,
      typedArray.byteLength
    );
    const padBytes = pad4(binLength) - binLength;
    if (padBytes > 0) {
      binChunks.push(Buffer.alloc(padBytes));
      binLength += padBytes;
    }
    const byteOffset = binLength;
    binChunks.push(rawBytes);
    binLength += rawBytes.byteLength;

    const bv = {
      buffer: 0,
      byteOffset,
      byteLength: rawBytes.byteLength,
    };
    if (target) bv.target = target;
    bufferViews.push(bv);
    return bufferViews.length - 1;
  }

  function addAccessor(typedArray, componentType, type, count, target, includeMinMax = false) {
    const bvIdx = appendBuffer(typedArray, target);
    const acc = {
      bufferView: bvIdx,
      componentType,
      count,
      type,
    };
    if (includeMinMax && type === 'VEC3') {
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < count; i++) {
        const x = typedArray[i * 3];
        const y = typedArray[i * 3 + 1];
        const z = typedArray[i * 3 + 2];
        if (x < min[0]) min[0] = x;
        if (y < min[1]) min[1] = y;
        if (z < min[2]) min[2] = z;
        if (x > max[0]) max[0] = x;
        if (y > max[1]) max[1] = y;
        if (z > max[2]) max[2] = z;
      }
      acc.min = min;
      acc.max = max;
    }
    accessors.push(acc);
    return accessors.length - 1;
  }

  function getOrCreateMaterial(mat) {
    if (materialMap.has(mat)) return materialMap.get(mat);
    const c = mat.color ? mat.color : new THREE.Color(0xffffff);
    const opacity = typeof mat.opacity === 'number' ? mat.opacity : 1.0;
    const isTransparent = Boolean(mat.transparent) || opacity < 0.999;

    const gltfMat = {
      name: mat.name || `Mat_${materials.length}`,
      pbrMetallicRoughness: {
        baseColorFactor: [c.r, c.g, c.b, opacity],
        metallicFactor: typeof mat.metalness === 'number' ? mat.metalness : 0.1,
        roughnessFactor: typeof mat.roughness === 'number' ? mat.roughness : 0.5,
      },
      doubleSided: mat.side === THREE.DoubleSide,
    };

    if (isTransparent) {
      gltfMat.alphaMode = 'BLEND';
    }

    if (mat.emissive && (mat.emissive.r > 0 || mat.emissive.g > 0 || mat.emissive.b > 0)) {
      const ei = typeof mat.emissiveIntensity === 'number' ? mat.emissiveIntensity : 1.0;
      gltfMat.emissiveFactor = [
        Math.min(1, mat.emissive.r * ei),
        Math.min(1, mat.emissive.g * ei),
        Math.min(1, mat.emissive.b * ei),
      ];
    }

    materials.push(gltfMat);
    const idx = materials.length - 1;
    materialMap.set(mat, idx);
    return idx;
  }

  function addMesh(threeMesh) {
    const geo = threeMesh.geometry;
    const posAttr = geo.getAttribute('position');
    if (!posAttr || posAttr.count === 0) return -1;

    if (!geo.getAttribute('normal')) {
      geo.computeVertexNormals();
    }
    const normAttr = geo.getAttribute('normal');
    const uvAttr = geo.getAttribute('uv');
    const colAttr = geo.getAttribute('color');

    const posArr = new Float32Array(posAttr.count * 3);
    for (let i = 0; i < posAttr.count; i++) {
      posArr[i * 3] = posAttr.getX(i);
      posArr[i * 3 + 1] = posAttr.getY(i);
      posArr[i * 3 + 2] = posAttr.getZ(i);
    }

    const normArr = new Float32Array(normAttr.count * 3);
    for (let i = 0; i < normAttr.count; i++) {
      normArr[i * 3] = normAttr.getX(i);
      normArr[i * 3 + 1] = normAttr.getY(i);
      normArr[i * 3 + 2] = normAttr.getZ(i);
    }

    const attributes = {
      POSITION: addAccessor(posArr, 5126, 'VEC3', posAttr.count, 34962, true),
      NORMAL: addAccessor(normArr, 5126, 'VEC3', normAttr.count, 34962, false),
    };

    if (uvAttr && uvAttr.count === posAttr.count) {
      const uvArr = new Float32Array(uvAttr.count * 2);
      for (let i = 0; i < uvAttr.count; i++) {
        uvArr[i * 2] = uvAttr.getX(i);
        uvArr[i * 2 + 1] = uvAttr.getY(i);
      }
      attributes.TEXCOORD_0 = addAccessor(uvArr, 5126, 'VEC2', uvAttr.count, 34962, false);
    }

    if (colAttr && colAttr.count === posAttr.count) {
      const colArr = new Float32Array(colAttr.count * 3);
      for (let i = 0; i < colAttr.count; i++) {
        colArr[i * 3] = colAttr.getX(i);
        colArr[i * 3 + 1] = colAttr.getY(i);
        colArr[i * 3 + 2] = colAttr.getZ(i);
      }
      attributes.COLOR_0 = addAccessor(colArr, 5126, 'VEC3', colAttr.count, 34962, false);
    }

    const primitive = {
      attributes,
      mode: 4, // TRIANGLES
    };

    if (geo.index) {
      const idxCount = geo.index.count;
      const useU32 = posAttr.count > 65535;
      const idxArr = useU32 ? new Uint32Array(idxCount) : new Uint16Array(idxCount);
      for (let i = 0; i < idxCount; i++) {
        idxArr[i] = geo.index.getX(i);
      }
      primitive.indices = addAccessor(
        idxArr,
        useU32 ? 5125 : 5123,
        'SCALAR',
        idxCount,
        34963,
        false
      );
    }

    const mat = Array.isArray(threeMesh.material) ? threeMesh.material[0] : threeMesh.material;
    if (mat) {
      primitive.material = getOrCreateMaterial(mat);
    }

    meshes.push({
      name: threeMesh.name || `Mesh_${meshes.length}`,
      primitives: [primitive],
    });
    return meshes.length - 1;
  }

  function visitNode(obj) {
    const nodeIdx = nodes.length;
    const node = {
      name: obj.name || `Node_${nodeIdx}`,
    };
    nodes.push(node);

    if (obj.position.x !== 0 || obj.position.y !== 0 || obj.position.z !== 0) {
      node.translation = [obj.position.x, obj.position.y, obj.position.z];
    }
    if (
      obj.quaternion.x !== 0 ||
      obj.quaternion.y !== 0 ||
      obj.quaternion.z !== 0 ||
      obj.quaternion.w !== 1
    ) {
      node.rotation = [obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w];
    }
    if (obj.scale.x !== 1 || obj.scale.y !== 1 || obj.scale.z !== 1) {
      node.scale = [obj.scale.x, obj.scale.y, obj.scale.z];
    }

    if (obj.isMesh) {
      const meshIdx = addMesh(obj);
      if (meshIdx >= 0) node.mesh = meshIdx;
    }

    if (obj.children && obj.children.length > 0) {
      const childIndices = [];
      for (const child of obj.children) {
        childIndices.push(visitNode(child));
      }
      node.children = childIndices;
    }
    return nodeIdx;
  }

  const rootIdx = visitNode(rootGroup);

  // Pad BIN chunk to 4-byte boundary
  const binPad = pad4(binLength) - binLength;
  if (binPad > 0) {
    binChunks.push(Buffer.alloc(binPad));
    binLength += binPad;
  }
  const binBuf = Buffer.concat(binChunks, binLength);

  const gltfJson = {
    asset: {
      version: '2.0',
      generator: `build-mirella-aaa-assets.mjs (${assetName})`,
    },
    scene: 0,
    scenes: [{ name: assetName, nodes: [rootIdx] }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binBuf.byteLength }],
  };

  const jsonStr = JSON.stringify(gltfJson);
  const rawJsonBuf = Buffer.from(jsonStr, 'utf8');
  const jsonPadLen = pad4(rawJsonBuf.byteLength) - rawJsonBuf.byteLength;
  const jsonBuf =
    jsonPadLen > 0
      ? Buffer.concat([rawJsonBuf, Buffer.alloc(jsonPadLen, 0x20)])
      : rawJsonBuf;

  const totalLength = 12 + 8 + jsonBuf.byteLength + 8 + binBuf.byteLength;
  const glb = Buffer.alloc(totalLength);

  // Header (12 bytes)
  glb.writeUInt32LE(0x46546c67, 0); // 'glTF'
  glb.writeUInt32LE(2, 4); // version 2
  glb.writeUInt32LE(totalLength, 8);

  // JSON chunk
  let offset = 12;
  glb.writeUInt32LE(jsonBuf.byteLength, offset);
  glb.writeUInt32LE(0x4e4f534a, offset + 4); // 'JSON'
  jsonBuf.copy(glb, offset + 8);
  offset += 8 + jsonBuf.byteLength;

  // BIN chunk
  glb.writeUInt32LE(binBuf.byteLength, offset);
  glb.writeUInt32LE(0x004e4942, offset + 4); // 'BIN\0'
  binBuf.copy(glb, offset + 8);

  return {
    glb,
    stats: {
      nodes: nodes.length,
      meshes: meshes.length,
      materials: materials.length,
      bytes: glb.byteLength,
    },
  };
}

// ============================================================================
// ASSET 1: ice_shard.glb — Multi-faceted sculpted glacial crystal lance
// ============================================================================

function buildIceShardAsset() {
  const root = new THREE.Group();
  root.name = 'MirellaIceShard';

  const outerMat = new THREE.MeshStandardMaterial({
    name: 'FrostCrystalOuter',
    color: 0x38bdf8,
    emissive: 0x0369a1,
    emissiveIntensity: 0.45,
    metalness: 0.18,
    roughness: 0.14,
    transparent: true,
    opacity: 0.88,
  });

  const coreMat = new THREE.MeshStandardMaterial({
    name: 'FrostCrystalCore',
    color: 0xf0f9ff,
    emissive: 0xbae6fd,
    emissiveIntensity: 0.95,
    metalness: 0.05,
    roughness: 0.1,
    transparent: true,
    opacity: 0.92,
  });

  const outerParts = [];

  // 1. Forward razor crystal tip (+Z forward) with sculpted hexagonal ridge bevel
  const tipGeo = new THREE.ConeGeometry(0.185, 0.94, 6, 2);
  tipGeo.rotateX(Math.PI / 2);
  const tipPos = tipGeo.getAttribute('position');
  for (let i = 0; i < tipPos.count; i++) {
    const x = tipPos.getX(i);
    const y = tipPos.getY(i);
    const z = tipPos.getZ(i);
    // Subtle diamond cross-section sharpening along Y/X
    const angle = Math.atan2(y, x);
    const ridge = 1.0 + 0.08 * Math.cos(angle * 3.0);
    tipPos.setXYZ(i, x * ridge, y * ridge * 0.92, z + 0.48);
  }
  outerParts.push(makeFaceted(tipGeo));

  // 2. Sculpted hexagonal mid-body with pinched crystal waist
  const midGeo = new THREE.CylinderGeometry(0.185, 0.145, 0.5, 6, 2);
  midGeo.rotateX(Math.PI / 2);
  const midPos = midGeo.getAttribute('position');
  for (let i = 0; i < midPos.count; i++) {
    const x = midPos.getX(i);
    const y = midPos.getY(i);
    const z = midPos.getZ(i);
    const waist = Math.abs(z) < 0.05 ? 0.9 : 1.04;
    midPos.setXYZ(i, x * waist, y * waist * 0.92, z - 0.22);
  }
  outerParts.push(makeFaceted(midGeo));

  // 3. Rear crystalline tail taper (-Z)
  const rearGeo = new THREE.ConeGeometry(0.145, 0.6, 6);
  rearGeo.rotateX(-Math.PI / 2);
  rearGeo.translate(0, 0, -0.76);
  outerParts.push(makeFaceted(rearGeo));

  // 4. Four asymmetrical swept glacial fins flaring rearward
  const finConfigs = [
    { angle: 0.14, len: 0.66, radius: 0.1, zPos: -0.16, flare: 0.44 },
    { angle: 1.72, len: 0.54, radius: 0.088, zPos: -0.26, flare: 0.48 },
    { angle: 3.34, len: 0.7, radius: 0.096, zPos: -0.14, flare: 0.42 },
    { angle: 4.88, len: 0.5, radius: 0.082, zPos: -0.3, flare: 0.52 },
  ];
  for (const cfg of finConfigs) {
    const finGeo = new THREE.ConeGeometry(cfg.radius, cfg.len, 4);
    finGeo.scale(0.52, 1.0, 1.38);
    const mat4 = new THREE.Matrix4();
    const euler = new THREE.Euler(-Math.PI / 2 - cfg.flare, 0, cfg.angle - Math.PI / 2);
    mat4.makeRotationFromEuler(euler);
    mat4.setPosition(Math.cos(cfg.angle) * 0.15, Math.sin(cfg.angle) * 0.15, cfg.zPos);
    finGeo.applyMatrix4(mat4);
    outerParts.push(makeFaceted(finGeo));
  }

  // 5. Three trailing slipstream micro-shards
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.52;
    const satGeo = new THREE.OctahedronGeometry(0.068, 0);
    satGeo.scale(0.62, 0.62, 1.9);
    satGeo.rotateZ(a);
    satGeo.translate(Math.cos(a) * 0.27, Math.sin(a) * 0.27, -0.44 - i * 0.14);
    outerParts.push(makeFaceted(satGeo));
  }

  const outerMesh = new THREE.Mesh(mergeGeometries(outerParts), outerMat);
  outerMesh.name = 'CrystalOuter';
  root.add(outerMesh);

  // 6. Glowing inner glacial heart diamond
  const innerGeo = new THREE.OctahedronGeometry(0.11, 0);
  innerGeo.scale(0.78, 0.78, 4.45);
  innerGeo.translate(0, 0, 0.04);
  const coreMesh = new THREE.Mesh(makeFaceted(innerGeo), coreMat);
  coreMesh.name = 'CrystalCore';
  root.add(coreMesh);

  return root;
}

// ============================================================================
// ASSET 2: glacial_pillar.glb — Carved-rune hexagonal monolith + shards + base
// ============================================================================

function buildGlacialPillarAsset() {
  const root = new THREE.Group();
  root.name = 'MirellaGlacialPillar';

  const rand = mulberry32(1337);

  const pillarMat = new THREE.MeshStandardMaterial({
    name: 'GlacialPillarCrystal',
    color: 0x7dd3fc,
    emissive: 0x075985,
    emissiveIntensity: 0.35,
    metalness: 0.16,
    roughness: 0.2,
    transparent: true,
    opacity: 0.92,
  });

  const parts = [];

  // 1. Central carved-rune hexagonal monolith (grounded at y = 0)
  const shaftGeo = new THREE.CylinderGeometry(0.66, 0.96, 2.48, 6, 5);
  shaftGeo.rotateY(0.2);
  shaftGeo.rotateZ(0.04);
  shaftGeo.translate(0, 1.24, 0);
  const sPos = shaftGeo.getAttribute('position');
  for (let i = 0; i < sPos.count; i++) {
    const x = sPos.getX(i);
    const y = sPos.getY(i);
    const z = sPos.getZ(i);
    // Subtle carved rune horizontal recess bands around y=0.95 and y=1.75
    const runeGroove1 = Math.exp(-Math.pow((y - 0.95) / 0.12, 2)) * 0.065;
    const runeGroove2 = Math.exp(-Math.pow((y - 1.75) / 0.12, 2)) * 0.055;
    const scaleXZ = 1.0 - runeGroove1 - runeGroove2 + (rand() - 0.5) * 0.025;
    sPos.setXYZ(i, x * scaleXZ, Math.max(0, y), z * scaleXZ);
  }
  parts.push(paintVerticalGradient(makeFaceted(shaftGeo), 0x0c4a6e, 0xe0f2fe, 0.05, 3.6));

  // Beveled crown tip
  const crownGeo = new THREE.ConeGeometry(0.68, 1.42, 6);
  crownGeo.rotateY(0.2);
  crownGeo.rotateZ(0.04);
  crownGeo.translate(0.05, 3.16, 0);
  parts.push(paintVerticalGradient(makeFaceted(crownGeo), 0x0c4a6e, 0xf0f9ff, 0.05, 3.85));

  // Raised geometric frost-rune relief bars on each hexagonal face
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.2 + Math.PI / 6;
    const r = 0.75;
    const runeBar = new THREE.BoxGeometry(0.06, 0.56, 0.05);
    runeBar.rotateY(-a);
    runeBar.translate(Math.cos(a) * r, 1.35, Math.sin(a) * r);
    parts.push(paintVerticalGradient(makeFaceted(runeBar), 0x7dd3fc, 0xf0f9ff, 0.8, 2.0));

    const chevron = new THREE.OctahedronGeometry(0.11, 0);
    chevron.scale(0.55, 1.35, 0.55);
    chevron.rotateY(-a);
    chevron.translate(Math.cos(a) * (r + 0.02), 1.35, Math.sin(a) * (r + 0.02));
    parts.push(paintVerticalGradient(makeFaceted(chevron), 0xbae6fd, 0xffffff, 1.0, 1.7));
  }

  // 2. Six asymmetrical flanking beveled crystal shards
  const shards = [
    [0.78, 0.24, 0.52, 2.38, 0.12, -0.32, 6],
    [-0.66, 0.48, 0.46, 2.08, -0.22, 0.36, 5],
    [-0.18, -0.78, 0.44, 1.8, -0.34, 0.16, 5],
    [0.44, -0.62, 0.36, 1.5, -0.26, -0.28, 5],
    [-0.76, -0.26, 0.34, 1.34, 0.18, 0.42, 5],
    [0.24, 0.76, 0.38, 1.64, 0.34, -0.14, 5],
  ];
  for (const [x, z, r, h, rx, rz, seg] of shards) {
    const body = new THREE.CylinderGeometry(r * 0.65, r, h * 0.54, seg);
    body.rotateX(rx);
    body.rotateZ(rz);
    body.translate(x, h * 0.27, z);
    parts.push(paintVerticalGradient(makeFaceted(body), 0x0c4a6e, 0xe0f2fe, 0.0, 3.2));

    const tip = new THREE.ConeGeometry(r * 0.66, h * 0.6, seg);
    tip.rotateX(rx);
    tip.rotateZ(rz);
    tip.translate(x - rz * h * 0.34, h * 0.75, z + rx * h * 0.34);
    parts.push(paintVerticalGradient(makeFaceted(tip), 0x0c4a6e, 0xf0f9ff, 0.0, 3.2));
  }

  // 3. Fractured crystalline ground base & radial rime collar
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.25;
    const rx = Math.cos(a) * 1.12;
    const rz = Math.sin(a) * 1.12;
    const spur = new THREE.ConeGeometry(0.42, 0.56, 5);
    spur.rotateX(Math.sin(a) * 0.72);
    spur.rotateZ(-Math.cos(a) * 0.72);
    spur.translate(rx, 0.18, rz);
    parts.push(paintVerticalGradient(makeFaceted(spur), 0x1e3a5f, 0xbae6fd, 0.0, 0.65));
  }

  const basePlate = new THREE.CylinderGeometry(1.18, 1.36, 0.16, 8);
  basePlate.translate(0, 0.08, 0);
  parts.push(paintVerticalGradient(makeFaceted(basePlate), 0x1e3a5f, 0xbae6fd, 0.0, 0.35));

  const monolithMesh = new THREE.Mesh(mergeGeometries(parts), pillarMat);
  monolithMesh.name = 'GlacialMonolith';
  root.add(monolithMesh);

  return root;
}

// ============================================================================
// ASSET 3: frozen_cage.glb — Jagged translucent crystal prison cage
// ============================================================================

function buildFrozenCageAsset() {
  const root = new THREE.Group();
  root.name = 'MirellaFrozenCage';

  const rand = mulberry32(4242);

  const cageMat = new THREE.MeshStandardMaterial({
    name: 'FrozenCageCrystal',
    color: 0x38bdf8,
    emissive: 0x0369a1,
    emissiveIntensity: 0.4,
    metalness: 0.15,
    roughness: 0.12,
    transparent: true,
    opacity: 0.64,
    side: THREE.DoubleSide,
  });

  const parts = [];

  // 1. Asymmetric jagged hexagonal crystal prison enclosure
  const prismGeo = new THREE.CylinderGeometry(0.47, 0.69, 1.86, 6, 3);
  prismGeo.rotateY(0.3);
  prismGeo.translate(0, 0.93, 0);
  const pPos = prismGeo.getAttribute('position');
  for (let i = 0; i < pPos.count; i++) {
    const x = pPos.getX(i);
    const y = pPos.getY(i);
    const z = pPos.getZ(i);
    const jitter = y > 0.05 ? 1.0 + (rand() - 0.5) * 0.12 : 1.0;
    pPos.setXYZ(i, x * jitter, Math.max(0, y), z * jitter);
  }
  parts.push(makeFaceted(prismGeo));

  // 2. Jagged crystal crown cap
  const crownGeo = new THREE.ConeGeometry(0.49, 0.46, 6);
  crownGeo.rotateY(0.3);
  crownGeo.translate(0, 2.08, 0);
  parts.push(makeFaceted(crownGeo));

  // 3. Six jagged flanking crystal prison buttresses locking target in
  const buttresses = [
    [0.45, 0.22, 0.24, 1.12, 0.28, -0.32],
    [-0.43, 0.28, 0.22, 0.98, -0.25, 0.36],
    [0.14, -0.47, 0.21, 0.9, -0.34, -0.14],
    [-0.28, -0.37, 0.19, 0.82, 0.26, 0.28],
    [0.48, -0.18, 0.18, 0.72, -0.18, -0.38],
    [-0.12, 0.48, 0.2, 0.88, 0.34, 0.12],
  ];
  for (const [x, z, r, h, rx, rz] of buttresses) {
    const spikeGeo = new THREE.ConeGeometry(r, h, 5);
    spikeGeo.translate(0, h * 0.5, 0);
    const mat4 = new THREE.Matrix4();
    mat4.makeRotationFromEuler(new THREE.Euler(rx, Math.atan2(x, z), rz));
    mat4.setPosition(x, 0.02, z);
    spikeGeo.applyMatrix4(mat4);
    parts.push(makeFaceted(spikeGeo));
  }

  // 4. Ground rime anchor ring
  const ringGeo = new THREE.CylinderGeometry(0.74, 0.84, 0.12, 6);
  ringGeo.rotateY(0.3);
  ringGeo.translate(0, 0.06, 0);
  parts.push(makeFaceted(ringGeo));

  const cageMesh = new THREE.Mesh(mergeGeometries(parts), cageMat);
  cageMesh.name = 'FrozenCageShell';
  root.add(cageMesh);

  return root;
}

// ============================================================================
// ASSET 4: silver_teacup.glb — Ornate royal silver teacup + saucer + frozen
//          solid tea cube + upright silver spoon (5th comedic idle prop)
// ============================================================================

function buildSilverTeacupAsset() {
  const root = new THREE.Group();
  root.name = 'MirellaSilverTeacup';

  const silverMat = new THREE.MeshStandardMaterial({
    name: 'RoyalSilver',
    color: 0xdce6f2,
    metalness: 0.92,
    roughness: 0.22,
  });

  const sapphireMat = new THREE.MeshStandardMaterial({
    name: 'RoyalSapphire',
    color: 0x2563eb,
    emissive: 0x1d4ed8,
    emissiveIntensity: 0.45,
    metalness: 0.35,
    roughness: 0.14,
  });

  const frozenTeaMat = new THREE.MeshStandardMaterial({
    name: 'FrozenSolidTea',
    color: 0x7dd3fc,
    emissive: 0x0284c7,
    emissiveIntensity: 0.35,
    metalness: 0.1,
    roughness: 0.12,
    transparent: true,
    opacity: 0.88,
  });

  // 1. Ornate royal silver saucer (grounded at y = 0, diameter ~0.24u)
  const saucerPts = [
    new THREE.Vector2(0.0, 0.005),
    new THREE.Vector2(0.048, 0.005),
    new THREE.Vector2(0.056, 0.0),
    new THREE.Vector2(0.064, 0.006),
    new THREE.Vector2(0.095, 0.016),
    new THREE.Vector2(0.118, 0.028),
    new THREE.Vector2(0.122, 0.032),
    new THREE.Vector2(0.114, 0.033),
    new THREE.Vector2(0.088, 0.021),
    new THREE.Vector2(0.052, 0.014),
    new THREE.Vector2(0.0, 0.013),
  ];
  const saucerGeo = new THREE.LatheGeometry(saucerPts, 18);
  const saucerMesh = new THREE.Mesh(saucerGeo, silverMat);
  saucerMesh.name = 'SilverSaucer';
  root.add(saucerMesh);

  // 2. Delicate fluted royal silver teacup + C-scroll handle
  const cupPts = [
    new THREE.Vector2(0.0, 0.014),
    new THREE.Vector2(0.038, 0.014),
    new THREE.Vector2(0.042, 0.024),
    new THREE.Vector2(0.032, 0.032),
    new THREE.Vector2(0.052, 0.052),
    new THREE.Vector2(0.068, 0.088),
    new THREE.Vector2(0.076, 0.118),
    new THREE.Vector2(0.082, 0.126),
    new THREE.Vector2(0.074, 0.128),
    new THREE.Vector2(0.068, 0.116),
    new THREE.Vector2(0.058, 0.082),
    new THREE.Vector2(0.04, 0.044),
    new THREE.Vector2(0.0, 0.036),
  ];
  const cupBodyGeo = new THREE.LatheGeometry(cupPts, 16);

  // Ornate C-scroll handle on +X side
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.072, 0.112, 0),
    new THREE.Vector3(0.108, 0.116, 0),
    new THREE.Vector3(0.116, 0.086, 0),
    new THREE.Vector3(0.102, 0.056, 0),
    new THREE.Vector3(0.054, 0.046, 0),
  ]);
  const handleGeo = new THREE.TubeGeometry(handleCurve, 14, 0.0085, 6, false);

  const cupMesh = new THREE.Mesh(mergeGeometries([cupBodyGeo, handleGeo]), silverMat);
  cupMesh.name = 'SilverTeacup';
  root.add(cupMesh);

  // Royal sapphire crest gem inset on the front (+Z) of the cup
  const gemGeo = new THREE.OctahedronGeometry(0.014, 0);
  gemGeo.scale(0.85, 1.25, 0.55);
  gemGeo.translate(0, 0.086, 0.07);
  const gemMesh = new THREE.Mesh(makeFaceted(gemGeo), sapphireMat);
  gemMesh.name = 'RoyalSapphireCrest';
  root.add(gemMesh);

  // 3. Frozen solid tea block + miniature crystalline frost peaks inside cup
  const teaParts = [];
  const teaPlug = new THREE.CylinderGeometry(0.068, 0.048, 0.064, 8);
  teaPlug.translate(0, 0.086, 0);
  teaParts.push(makeFaceted(teaPlug));

  // Subtle frozen tea cube / crystal crust protruding slightly above the rim
  const iceCube = new THREE.BoxGeometry(0.044, 0.032, 0.044);
  iceCube.rotateY(0.45);
  iceCube.rotateZ(0.14);
  iceCube.translate(-0.012, 0.124, 0.008);
  teaParts.push(makeFaceted(iceCube));

  const frostShard = new THREE.ConeGeometry(0.018, 0.042, 5);
  frostShard.rotateZ(-0.28);
  frostShard.translate(0.022, 0.128, -0.014);
  teaParts.push(makeFaceted(frostShard));

  const frozenTeaMesh = new THREE.Mesh(mergeGeometries(teaParts), frozenTeaMat);
  frozenTeaMesh.name = 'FrozenTeaBlock';
  root.add(frozenTeaMesh);

  // 4. Upright silver spoon frozen dead-solid at a jaunty 14° angle
  const spoonParts = [];
  const stem = new THREE.CylinderGeometry(0.0045, 0.006, 0.145, 6);
  stem.translate(0, 0.072, 0);
  spoonParts.push(stem);

  const finial = new THREE.OctahedronGeometry(0.011, 0);
  finial.scale(0.8, 1.3, 0.55);
  finial.translate(0, 0.15, 0);
  spoonParts.push(makeFaceted(finial));

  const spoonBowl = new THREE.SphereGeometry(0.014, 8, 6);
  spoonBowl.scale(0.95, 1.3, 0.45);
  spoonBowl.translate(0, 0.008, 0);
  spoonParts.push(spoonBowl);

  const spoonGeo = mergeGeometries(spoonParts);
  spoonGeo.rotateZ(0.24);
  spoonGeo.rotateY(0.35);
  spoonGeo.translate(0.008, 0.072, -0.004);
  const spoonMesh = new THREE.Mesh(spoonGeo, silverMat);
  spoonMesh.name = 'UprightSilverSpoon';
  root.add(spoonMesh);

  return root;
}

// ============================================================================
// MAIN EXPORT PIPELINE
// ============================================================================

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const assets = [
    { file: 'ice_shard.glb', name: 'ice_shard', build: buildIceShardAsset },
    { file: 'glacial_pillar.glb', name: 'glacial_pillar', build: buildGlacialPillarAsset },
    { file: 'frozen_cage.glb', name: 'frozen_cage', build: buildFrozenCageAsset },
    { file: 'silver_teacup.glb', name: 'silver_teacup', build: buildSilverTeacupAsset },
  ];

  console.log(`[build-mirella-aaa-assets] Exporting ${assets.length} sculpted GLBs to ${OUT_DIR}`);

  for (const item of assets) {
    const group = item.build();
    const { glb, stats } = exportGroupToGLB(group, item.name);
    const outPath = path.join(OUT_DIR, item.file);
    fs.writeFileSync(outPath, glb);

    // Sanity-verify GLB magic & JSON chunk parse
    const magic = glb.subarray(0, 4).toString('utf8');
    const version = glb.readUInt32LE(4);
    const jsonLen = glb.readUInt32LE(12);
    const parsed = JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf8'));
    if (magic !== 'glTF' || version !== 2 || !parsed.meshes || parsed.meshes.length === 0) {
      throw new Error(`Invalid GLB generated for ${item.file}`);
    }

    console.log(
      `  ✓ ${item.file.padEnd(20)} ${(stats.bytes / 1024).toFixed(1).padStart(6)} KB  ` +
        `nodes=${stats.nodes} meshes=${stats.meshes} materials=${stats.materials}`
    );
  }
}

main();
