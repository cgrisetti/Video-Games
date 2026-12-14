import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DeckThemeId } from '../../../shared/protocol';
import { fbm, injectFowIntoMaterial } from '../art/GroundSurfaces';

/**
 * Chunky hand-painted world props (trees, rocks, pillars, ruins, grass, lanterns...).
 *
 * Each prop is sculpted once in code as a single merged shape with its colours painted onto the
 * vertices, then drawn many times with instancing (`PropBatch`), so a tile's whole treeline costs
 * a handful of draw calls instead of hundreds.
 */

export type PropName =
  | 'oak_a'
  | 'oak_b'
  | 'oak_c'
  | 'pine_a'
  | 'pine_b'
  | 'boulder_a'
  | 'boulder_b'
  | 'boulder_moss_a'
  | 'boulder_moss_b'
  | 'spire_a'
  | 'spire_b'
  | 'crystals'
  | 'pillar'
  | 'pillar_broken'
  | 'ruin_wall_a'
  | 'ruin_wall_b'
  | 'kerb'
  | 'grass'
  | 'mushrooms'
  | 'path_stone'
  | 'lantern';

export interface PropArchetype {
  /** Lit, painted part. */
  painted?: THREE.BufferGeometry;
  /** Self-lit part (crystals, lantern flame, mushroom caps). */
  glow?: THREE.BufferGeometry;
  castShadow: boolean;
}

// ---- Small maths helpers --------------------------------------------------------------------
function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let h =
    (Math.imul(ix, 374761393) +
      Math.imul(iy, 668265263) +
      Math.imul(iz, 2147483647) +
      Math.imul(seed, 1442695041)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function noise3(x: number, y: number, z: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fy = y - y0;
  const fz = z - z0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const sz = fz * fz * (3 - 2 * fz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c00 = l(hash3(x0, y0, z0, seed), hash3(x0 + 1, y0, z0, seed), sx);
  const c10 = l(hash3(x0, y0 + 1, z0, seed), hash3(x0 + 1, y0 + 1, z0, seed), sx);
  const c01 = l(hash3(x0, y0, z0 + 1, seed), hash3(x0 + 1, y0, z0 + 1, seed), sx);
  const c11 = l(hash3(x0, y0 + 1, z0 + 1, seed), hash3(x0 + 1, y0 + 1, z0 + 1, seed), sx);
  return l(l(c00, c10, sy), l(c01, c11, sy), sz);
}

export function fbm3(x: number, y: number, z: number, seed: number): number {
  return (
    noise3(x, y, z, seed) * 0.6 + noise3(x * 2.1, y * 2.1, z * 2.1, seed + 9) * 0.28 +
    noise3(x * 4.3, y * 4.3, z * 4.3, seed + 21) * 0.12
  );
}

export function smooth(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export function rnd(seed: number, i: number): number {
  return hash3(i, seed, 7, 3);
}

export const C = (hex: number) => new THREE.Color(hex);
const tmpCol = new THREE.Color();

export type Painter = (x: number, y: number, z: number, nx: number, ny: number, nz: number, out: THREE.Color) => void;

/** Averages normals of vertices that sit on the same spot, hiding texture-seam creases. */
export function weldNormals(geo: THREE.BufferGeometry): void {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const sums = new Map<string, [number, number, number]>();
  const keys: string[] = [];
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 500)},${Math.round(pos.getY(i) * 500)},${Math.round(pos.getZ(i) * 500)}`;
    keys.push(k);
    const s = sums.get(k);
    if (s) {
      s[0] += nor.getX(i);
      s[1] += nor.getY(i);
      s[2] += nor.getZ(i);
    } else {
      sums.set(k, [nor.getX(i), nor.getY(i), nor.getZ(i)]);
    }
  }
  for (let i = 0; i < pos.count; i++) {
    const s = sums.get(keys[i])!;
    const len = Math.hypot(s[0], s[1], s[2]) || 1;
    nor.setXYZ(i, s[0] / len, s[1] / len, s[2] / len);
  }
}

/** Recomputes smooth normals after sculpting, then paints vertex colours. */
export function paint(geo: THREE.BufferGeometry, painter: Painter, smoothShade = true): THREE.BufferGeometry {
  geo.computeVertexNormals();
  if (smoothShade) weldNormals(geo);
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    painter(pos.getX(i), pos.getY(i), pos.getZ(i), nor.getX(i), nor.getY(i), nor.getZ(i), tmpCol);
    col[i * 3] = tmpCol.r;
    col[i * 3 + 1] = tmpCol.g;
    col[i * 3 + 2] = tmpCol.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/** Moves each vertex with a callback (x, y, z) -> new position written into `v`. */
export function sculpt(geo: THREE.BufferGeometry, fn: (v: THREE.Vector3) => void): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    fn(v);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  return geo;
}

/** A lumpy rounded mass: the base shape for canopies and boulders. */
export function blob(
  radius: number,
  sx: number,
  sy: number,
  sz: number,
  lumpiness: number,
  freq: number,
  seed: number,
  wSeg = 10,
  hSeg = 7
): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(radius, wSeg, hSeg);
  sculpt(g, (v) => {
    const len = v.length() || 1;
    const nx = v.x / len;
    const ny = v.y / len;
    const nz = v.z / len;
    const d = (fbm3(nx * freq + 5, ny * freq + 5, nz * freq + 5, seed) - 0.5) * 2 * lumpiness * radius;
    v.set(nx * (len + d), ny * (len + d), nz * (len + d));
  });
  g.scale(sx, sy, sz);
  return g;
}

/** Merges painted parts into one shape. Everything is de-indexed so mixed primitives combine. */
export function fuse(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color') {
        g.deleteAttribute(name);
      }
    }
    return g;
  });
  const merged = mergeGeometries(flat, false)!;
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

// ---- Tunables -------------------------------------------------------------------------------
/** Radius of an oak's main leaf mass. Smaller keeps heroes easier to see near treelines. */
const CANOPY_RADIUS = 1.5;

// ---- Sculptors ------------------------------------------------------------------------------
const BARK_DARK = C(0x3d2a1c);
const BARK_LIGHT = C(0x76533a);
const BARK_MOSS = C(0x55703a);
const LEAF_DEEP = C(0x1b3d2c);
const LEAF_MID = C(0x347034);
const LEAF_SUN = C(0x7ba646);
const PINE_DEEP = C(0x1d4130);
const PINE_MID = C(0x356a44);
const PINE_TIP = C(0x86aa5e);

export function trunk(height: number, rTop: number, rBot: number, lean: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, height, 9, 4, true);
  g.translate(0, height / 2, 0);
  sculpt(g, (v) => {
    const t = v.y / height;
    const ang = Math.atan2(v.z, v.x);
    // Flared roots gripping the ground, knobbly all the way up
    const flare = Math.pow(1 - t, 3) * (0.65 + 0.4 * Math.sin(ang * 3 + seed));
    const knot = (noise3(v.x * 2 + seed, v.y * 1.4, v.z * 2, seed) - 0.5) * 0.22;
    const k = 1 + flare + knot;
    v.x = v.x * k + lean * t * t;
    v.z *= k;
  });
  return paint(g, (x, y, z, _nx, _ny, _nz, out) => {
    const t = y / height;
    out.copy(BARK_DARK).lerp(BARK_LIGHT, smooth(0.1, 0.9, t) * 0.8 + noise3(x * 3, y * 3, z * 3, seed) * 0.2);
    const mossSide = Math.sin(Math.atan2(z, x) + seed * 1.7);
    out.lerp(BARK_MOSS, smooth(0.55, 0.05, t) * smooth(-0.1, 0.6, mossSide) * 0.75);
    out.multiplyScalar(0.7 + smooth(0, 0.35, t) * 0.3);
  });
}

export function canopyLobe(
  x: number,
  y: number,
  z: number,
  r: number,
  squash: number,
  seed: number
): THREE.BufferGeometry {
  const g = blob(r, 1, squash, 1, 0.2, 1.7, seed, 12, 8);
  g.translate(x, y, z);
  return paint(g, (px, py, pz, _nx, ny, _nz, out) => {
    // Dark cool underside, mid-green body, crisp sunlit leaf clumps on top
    out.copy(LEAF_DEEP).lerp(LEAF_MID, smooth(-0.5, 0.45, ny));
    const clump = fbm3(px * 1.5, py * 1.5, pz * 1.5, seed + 40);
    out.lerp(LEAF_SUN, smooth(0.1, 0.7, ny) * smooth(0.47, 0.55, clump) * 0.6);
    out.multiplyScalar(0.86 + clump * 0.28);
  });
}

function sculptOak(seed: number, height: number, lean: number, lobes: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [trunk(height, 0.3, 0.52, lean, seed)];
  parts.push(canopyLobe(lean, height + 0.9, 0, CANOPY_RADIUS, 0.78, seed + 1));
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2 + rnd(seed, i) * 0.9;
    const dist = CANOPY_RADIUS * (0.62 + rnd(seed, i + 10) * 0.2);
    const r = CANOPY_RADIUS * (0.56 + rnd(seed, i + 20) * 0.2);
    parts.push(
      canopyLobe(
        lean + Math.cos(a) * dist,
        height + 0.25 + rnd(seed, i + 30) * 0.55,
        Math.sin(a) * dist,
        r,
        0.8,
        seed + 2 + i
      )
    );
  }
  return fuse(parts);
}

function sculptPine(seed: number, tiers: number, lean: number): THREE.BufferGeometry {
  const trunkH = 2.0;
  const parts: THREE.BufferGeometry[] = [trunk(trunkH + tiers * 0.9, 0.1, 0.34, lean, seed)];
  for (let i = 0; i < tiers; i++) {
    const k = 1 - i / (tiers + 0.6);
    const r = 1.75 * k + 0.25;
    const h = 1.5 + k * 0.8;
    const baseY = 1.25 + i * 1.05;
    const g = new THREE.ConeGeometry(r, h, 10, 2);
    g.translate(0, h / 2, 0);
    sculpt(g, (v) => {
      const rad = Math.hypot(v.x, v.z);
      if (rad < 0.001) return;
      const ang = Math.atan2(v.z, v.x);
      const t = v.y / h;
      // Drooping scalloped skirt, sagging between the boughs
      const s = Math.sin(ang * 5 + seed + i * 1.3);
      const rim = Math.pow(1 - t, 2);
      const kk = 1 + s * 0.16 * rim - (t > 0.3 && t < 0.7 ? 0.1 : 0);
      v.x *= kk;
      v.z *= kk;
      v.y -= Math.max(0, s) * 0.3 * rim;
    });
    g.translate(lean * (baseY / 5) * (baseY / 5), baseY, 0);
    parts.push(
      paint(g, (x, y, z, _nx, ny, _nz, out) => {
        const t = (y - baseY) / h;
        out.copy(PINE_DEEP).lerp(PINE_MID, smooth(-0.2, 0.6, ny) * 0.9);
        out.lerp(PINE_TIP, smooth(0.28, 0.0, t) * smooth(-0.3, 0.3, ny) * 0.7);
        out.multiplyScalar(0.85 + noise3(x * 2, y * 2, z * 2, seed) * 0.3);
        if (ny < -0.6) out.multiplyScalar(0.5);
      })
    );
  }
  return fuse(parts);
}

export function rockLump(
  radius: number,
  sx: number,
  sy: number,
  sz: number,
  seed: number,
  mossy: boolean,
  warm: boolean
): THREE.BufferGeometry {
  const g = blob(radius, sx, sy, sz, 0.3, 1.5, seed, 10, 7);
  const floor = -radius * sy * 0.5;
  sculpt(g, (v) => {
    if (v.y < floor) v.y = floor + (v.y - floor) * 0.12;
  });
  g.translate(0, -floor - 0.03, 0);
  const base = warm ? C(0x6f665c) : C(0x565d6a);
  const light = warm ? C(0xa39a88) : C(0x8d949c);
  const dark = warm ? C(0x3a342e) : C(0x30343d);
  const moss = C(0x5f7f3e);
  return paint(g, (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 1.8, y * 1.8, z * 1.8, seed + 3);
    out.copy(base).lerp(light, smooth(0.1, 0.9, ny) * 0.75);
    out.lerp(dark, smooth(0.46, 0.34, n) * 0.7);
    if (mossy) out.lerp(moss, smooth(0.3, 0.75, ny) * smooth(0.4, 0.55, n) * 0.85);
    out.multiplyScalar(0.62 + smooth(0, radius * 0.6, y) * 0.38);
  });
}

function sculptBoulder(seed: number, mossy: boolean): THREE.BufferGeometry {
  const main = rockLump(1.2, 1.15, 0.82, 1.0, seed, mossy, false);
  const side = rockLump(0.6, 1.1, 0.8, 1.0, seed + 5, mossy, seed % 2 === 0);
  side.translate(1.05, 0, 0.55);
  const chip = rockLump(0.32, 1.2, 0.7, 1.0, seed + 9, false, true);
  chip.translate(-0.95, 0, 0.8);
  return fuse([main, side, chip]);
}

function spireCone(r: number, h: number, lean: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, 8, 5);
  g.translate(0, h / 2, 0);
  sculpt(g, (v) => {
    const t = v.y / h;
    const k = 0.82 + fbm3(v.x * 1.2 + seed, v.y * 0.9, v.z * 1.2, seed) * 0.42;
    v.x = v.x * k + lean * t * t;
    v.z *= k;
  });
  const bandA = C(0x485062);
  const bandB = C(0x6c7689);
  const tip = C(0x9aa6b4);
  const damp = C(0x3c5a55);
  return paint(g, (x, y, z, _nx, _ny, _nz, out) => {
    const t = y / h;
    // Layered sediment bands, like stacked pancakes of stone
    const band = Math.sin(y * 5.2 + noise3(x * 2, y, z * 2, seed) * 2.4);
    out.copy(bandA).lerp(bandB, smooth(-0.3, 0.3, band));
    out.lerp(tip, smooth(0.6, 1.0, t) * 0.6);
    out.lerp(damp, smooth(0.3, 0.0, t) * 0.55);
    out.multiplyScalar(0.7 + smooth(0, 0.3, t) * 0.3);
  });
}

function sculptSpire(seed: number): THREE.BufferGeometry {
  const a = spireCone(0.95, 3.6 + rnd(seed, 1) * 0.8, 0.3, seed);
  const b = spireCone(0.6, 2.2, -0.2, seed + 2);
  b.translate(0.9, 0, 0.35);
  const c = spireCone(0.45, 1.4, 0.15, seed + 4);
  c.translate(-0.65, 0, 0.6);
  const foot = rockLump(0.55, 1.2, 0.7, 1.0, seed + 6, true, false);
  foot.translate(0.3, 0, -0.85);
  return fuse([a, b, c, foot]);
}

function sculptCrystals(): THREE.BufferGeometry {
  const lowC = C(0x12998f);
  const highC = C(0x9ffbe8);
  const parts: THREE.BufferGeometry[] = [];
  const shards: [number, number, number, number, number][] = [
    [0, 0, 0.34, 2.4, 0.08],
    [0.36, 0.12, 0.24, 1.8, -0.35],
    [-0.3, -0.18, 0.2, 1.5, 0.4],
  ];
  for (const [x, z, r, stretch, tilt] of shards) {
    const g = new THREE.OctahedronGeometry(r, 0);
    g.scale(1, stretch, 1);
    g.rotateZ(tilt);
    g.translate(x, r * stretch * 0.8, z);
    const top = r * stretch * 1.8;
    parts.push(
      paint(
        g,
        (_x, y, _z, _nx, _ny, _nz, out) => {
          out.copy(lowC).lerp(highC, smooth(0, top, y));
        },
        false
      )
    );
  }
  return fuse(parts);
}

const STONE = C(0x9c917e);
const STONE_LIGHT = C(0xc2b8a2);
const STONE_GRIME = C(0x47423c);
const STONE_MOSS = C(0x5c7a44);

export function stonePainter(seed: number, grimeHeight: number): Painter {
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 2.2, y * 2.2, z * 2.2, seed);
    out.copy(STONE).lerp(STONE_LIGHT, smooth(0.2, 0.9, ny) * 0.6 + (n - 0.5) * 0.4);
    out.lerp(STONE_GRIME, smooth(grimeHeight, 0, y) * 0.75);
    out.lerp(STONE_MOSS, smooth(grimeHeight * 0.9, 0.1, y) * smooth(0.5, 0.62, n) * 0.8);
    out.lerp(STONE_MOSS, smooth(0.6, 0.95, ny) * smooth(0.55, 0.65, n) * 0.5);
  };
}

function sculptPillar(seed: number, broken: boolean): THREE.BufferGeometry {
  const shaftH = broken ? 1.7 : 2.5;
  const painter = stonePainter(seed, 1.1);
  const parts: THREE.BufferGeometry[] = [];

  const plinth = new THREE.BoxGeometry(1.7, 0.36, 1.7);
  plinth.translate(0, 0.18, 0);
  parts.push(paint(plinth, painter, false));

  const collar = new THREE.CylinderGeometry(0.76, 0.86, 0.24, 14);
  collar.translate(0, 0.48, 0);
  parts.push(paint(collar, painter));

  const shaft = new THREE.CylinderGeometry(0.56, 0.66, shaftH, 14, 6);
  shaft.translate(0, shaftH / 2 + 0.6, 0);
  sculpt(shaft, (v) => {
    const rad = Math.hypot(v.x, v.z);
    if (rad > 0.01) {
      // Carved flutes plus a few honest chips
      const ang = Math.atan2(v.z, v.x);
      const k = 1 - 0.07 * (0.5 + 0.5 * Math.cos(ang * 7)) - (noise3(v.x * 3, v.y * 3, v.z * 3, seed) > 0.8 ? 0.06 : 0);
      v.x *= k;
      v.z *= k;
    }
    if (broken && v.y > shaftH + 0.55) {
      v.y += (noise3(v.x * 2.5 + seed, 0, v.z * 2.5, seed) - 0.65) * 1.0;
    }
  });
  parts.push(paint(shaft, painter));

  if (!broken) {
    const capital = new THREE.CylinderGeometry(0.82, 0.6, 0.32, 14);
    capital.translate(0, shaftH + 0.76, 0);
    parts.push(paint(capital, painter));
    const abacus = new THREE.BoxGeometry(1.5, 0.22, 1.5);
    abacus.rotateY(0.06);
    abacus.translate(0.03, shaftH + 1.03, 0);
    parts.push(paint(abacus, painter, false));
  }
  return fuse(parts);
}

export function stoneBlock(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rot: number,
  seed: number
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, 2, 1, 1);
  sculpt(g, (v) => {
    v.x += (noise3(v.x * 3 + seed, v.y * 3, v.z * 3, seed) - 0.5) * 0.08;
    v.y += (noise3(v.x * 3, v.y * 3 + seed, v.z * 3, seed + 1) - 0.5) * 0.06;
  });
  g.rotateY(rot);
  g.translate(x, y + h / 2, z);
  const tone = 0.82 + rnd(seed, 3) * 0.3;
  const base = stonePainter(seed, 0.9);
  return paint(
    g,
    (px, py, pz, nx, ny, nz, out) => {
      base(px, py, pz, nx, ny, nz, out);
      out.multiplyScalar(tone);
    },
    false
  );
}

function sculptRuinWall(seed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const courseH = 0.62;
  // Bottom course: three blocks. Each course above loses a block, like a bitten sandwich.
  const rows = [3, 2 + (seed % 2), 1];
  for (let row = 0; row < rows.length; row++) {
    const count = rows[row];
    let x = -1.6 + (row % 2) * 0.35 + (row === 2 ? rnd(seed, 40) * 1.4 : 0);
    for (let i = 0; i < count; i++) {
      const w = 0.9 + rnd(seed, row * 10 + i) * 0.35;
      parts.push(
        stoneBlock(
          w - 0.05,
          courseH - 0.04,
          0.92 - row * 0.06,
          x + w / 2,
          row * courseH,
          (rnd(seed, row * 10 + i + 5) - 0.5) * 0.1,
          (rnd(seed, row * 10 + i + 7) - 0.5) * 0.1,
          seed + row * 10 + i
        )
      );
      x += w;
    }
  }
  // One block that has already given up and fallen off
  parts.push(stoneBlock(0.8, 0.5, 0.7, 1.9, 0, 0.75, 0.6, seed + 77));
  return fuse(parts);
}

function sculptKerb(seed: number): THREE.BufferGeometry {
  return fuse([stoneBlock(1.7, 0.5, 0.8, 0, 0, 0, 0, seed)]);
}

function sculptGrass(seed: number): THREE.BufferGeometry {
  const baseC = C(0x2c4f25);
  const tipC = C(0xa3bf5e);
  const parts: THREE.BufferGeometry[] = [];
  const blades = 7;
  for (let i = 0; i < blades; i++) {
    const h = 0.6 + rnd(seed, i) * 0.6;
    const g = new THREE.ConeGeometry(0.085, h, 4, 3);
    g.translate(0, h / 2, 0);
    const bend = 0.25 + rnd(seed, i + 10) * 0.35;
    sculpt(g, (v) => {
      const t = v.y / h;
      v.x += bend * t * t;
    });
    g.rotateY((i / blades) * Math.PI * 2 + rnd(seed, i + 20));
    const a = rnd(seed, i + 30) * Math.PI * 2;
    g.translate(Math.cos(a) * 0.22, 0, Math.sin(a) * 0.22);
    parts.push(
      paint(g, (_x, y, _z, _nx, _ny, _nz, out) => {
        out.copy(baseC).lerp(tipC, smooth(0, h, y));
      })
    );
  }
  return fuse(parts);
}

function sculptMushrooms(): { painted: THREE.BufferGeometry; glow: THREE.BufferGeometry } {
  const stemC = C(0xd8cfba);
  const capRim = C(0x1b8fb5);
  const capTop = C(0x9af0fb);
  const stems: THREE.BufferGeometry[] = [];
  const caps: THREE.BufferGeometry[] = [];
  const spots: [number, number, number, number][] = [
    [0, 0, 0.62, 1.0],
    [0.34, 0.16, 0.4, 0.72],
    [-0.26, 0.28, 0.3, 0.58],
  ];
  for (const [x, z, h, s] of spots) {
    const stem = new THREE.CylinderGeometry(0.06 * s, 0.1 * s, h, 6);
    stem.translate(x, h / 2, z);
    stems.push(
      paint(stem, (_x, y, _z, _nx, _ny, _nz, out) => {
        out.copy(stemC).multiplyScalar(0.6 + smooth(0, h, y) * 0.4);
      })
    );
    const cap = new THREE.SphereGeometry(0.3 * s, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    cap.scale(1, 0.72, 1);
    cap.translate(x, h - 0.03, z);
    caps.push(
      paint(cap, (_x, y, _z, _nx, _ny, _nz, out) => {
        out.copy(capRim).lerp(capTop, smooth(h, h + 0.2 * s, y));
      })
    );
  }
  return { painted: fuse(stems), glow: fuse(caps) };
}

function sculptPathStone(seed: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1.15, 1.28, 0.16, 9, 1);
  g.translate(0, 0.08, 0);
  sculpt(g, (v) => {
    const ang = Math.atan2(v.z, v.x);
    const k = 0.82 + noise3(Math.cos(ang) * 1.6 + 4, Math.sin(ang) * 1.6 + 4, 0, seed) * 0.4;
    v.x *= k;
    v.z *= k;
  });
  const flat = C(0xa69c8a);
  const edge = C(0x5b554c);
  return fuse([
    paint(g, (x, _y, z, _nx, ny, _nz, out) => {
      out.copy(edge).lerp(flat, smooth(0.3, 0.9, ny) * (0.8 + noise3(x * 2, 0, z * 2, seed) * 0.3));
    }),
  ]);
}

function sculptLantern(): { painted: THREE.BufferGeometry; glow: THREE.BufferGeometry } {
  const wood = C(0x6a4a2f);
  const woodDark = C(0x3b2819);
  const iron = C(0x2c2a2e);
  const sign = C(0x8e6b44);
  const woodPainter: Painter = (x, y, z, _nx, _ny, _nz, out) => {
    out.copy(woodDark).lerp(wood, 0.35 + noise3(x * 5, y * 2, z * 5, 3) * 0.65);
    out.multiplyScalar(0.7 + smooth(0, 0.8, y) * 0.3);
  };
  const parts: THREE.BufferGeometry[] = [];

  // A post that was definitely straight when it was put in
  const post = new THREE.CylinderGeometry(0.1, 0.15, 2.7, 7, 3);
  post.translate(0, 1.35, 0);
  sculpt(post, (v) => {
    v.x += Math.sin(v.y * 1.1) * 0.07;
  });
  parts.push(paint(post, woodPainter));

  const arm = new THREE.BoxGeometry(0.85, 0.09, 0.09);
  arm.rotateZ(0.08);
  arm.translate(0.36, 2.5, 0);
  parts.push(paint(arm, woodPainter, false));

  const brace = new THREE.BoxGeometry(0.55, 0.07, 0.07);
  brace.rotateZ(0.8);
  brace.translate(0.2, 2.26, 0);
  parts.push(paint(brace, woodPainter, false));

  // Crooked little warning sign
  const board = new THREE.BoxGeometry(0.74, 0.42, 0.06);
  board.rotateZ(-0.16);
  board.translate(-0.02, 1.55, 0.14);
  parts.push(
    paint(
      board,
      (x, y, z, _nx, _ny, _nz, out) => {
        out.copy(sign).multiplyScalar(0.8 + noise3(x * 6, y * 6, z, 5) * 0.35);
      },
      false
    )
  );

  const cage = new THREE.CylinderGeometry(0.17, 0.13, 0.08, 6);
  cage.translate(0.7, 2.36, 0);
  parts.push(paint(cage, (_x, _y, _z, _nx, _ny, _nz, out) => out.copy(iron)));
  const lid = new THREE.ConeGeometry(0.2, 0.16, 6);
  lid.translate(0.7, 2.44 + 0.02, 0);
  parts.push(paint(lid, (_x, _y, _z, _nx, _ny, _nz, out) => out.copy(iron)));

  const flame = new THREE.SphereGeometry(0.15, 8, 6);
  flame.scale(1, 1.25, 1);
  flame.translate(0.7, 2.18, 0);
  const hot = C(0xfff0b0);
  const warm = C(0xf59e0b);
  const glow = fuse([
    paint(flame, (_x, y, _z, _nx, _ny, _nz, out) => {
      out.copy(warm).lerp(hot, smooth(2.05, 2.3, y));
    }),
  ]);
  return { painted: fuse(parts), glow };
}

/** Fuses temporary parts into one BufferGeometry and disposes all temporary input geometries. */
function fuseParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = fuse(parts);
  for (const p of parts) {
    if (p !== merged) p.dispose();
  }
  return merged;
}

// ---- Bespoke Non-Weald Deck Border Silhouette Sculptors -------------------------------------

function makePainter(hexA: number, hexB: number, seed: number, groundShade = 0.3): Painter {
  const dark = C(hexA);
  const light = C(hexB);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 1.9 + seed, y * 1.9, z * 1.9, seed);
    out.copy(dark).lerp(light, smooth(-0.25, 0.85, ny) * 0.65 + n * 0.35);
    if (groundShade > 0) out.multiplyScalar(1 - groundShade * (1 - smooth(0, 0.65, y)));
  };
}

/**
 * Ironpeak Delve: Basalt Furnace Stack (tapered hex chimney, riveted iron bands, flue cowl & ember glow).
 */
function sculptBasaltFurnaceStack(seed: number, height: number, lean: number): PropArchetype {
  const parts: THREE.BufferGeometry[] = [];
  const glows: THREE.BufferGeometry[] = [];
  const basaltP = makePainter(0x232028, 0x4b4550, seed, 0.32);
  const ironP = makePainter(0x28252b, 0x4e4340, seed + 11, 0.2);
  const bronzeP = makePainter(0x6e4321, 0xb87333, seed + 17, 0.15);
  const emberLow = C(0xd9480f);
  const emberHigh = C(0xfde047);

  // Heavy hexagonal slag plinth base
  const plinth = new THREE.CylinderGeometry(1.15, 1.48, 0.85, 6);
  plinth.translate(0, 0.425, 0);
  parts.push(paint(plinth, basaltP, false));

  // Tapered basalt chimney shaft
  const shaft = new THREE.CylinderGeometry(0.58, 1.05, height, 6, 4);
  shaft.translate(0, 0.72 + height * 0.5, 0);
  sculpt(shaft, (v) => {
    const t = Math.max(0, (v.y - 0.72) / height);
    const k = 1 + (fbm3(v.x * 1.6 + seed, v.y * 1.1, v.z * 1.6, seed) - 0.5) * 0.16;
    v.x = v.x * k + lean * t * t;
    v.z *= k;
  });
  parts.push(paint(shaft, basaltP, false));

  // Two riveted iron-bronze furnace banding collars
  for (const frac of [0.35, 0.72]) {
    const by = 0.72 + height * frac;
    const br = 1.05 * (1 - frac) + 0.58 * frac + 0.11;
    const band = new THREE.CylinderGeometry(br, br * 1.03, 0.24, 6);
    band.translate(lean * frac * frac, by, 0);
    parts.push(paint(band, frac > 0.5 ? bronzeP : ironP, false));
  }

  // Stepped iron flue cowl hood at summit
  const topY = 0.72 + height;
  const cowlRim = new THREE.CylinderGeometry(0.84, 0.64, 0.34, 6);
  cowlRim.translate(lean, topY + 0.14, 0);
  parts.push(paint(cowlRim, ironP, false));

  const cap = new THREE.ConeGeometry(0.9, 0.52, 6);
  cap.translate(lean, topY + 0.72, 0);
  parts.push(paint(cap, basaltP, false));

  // Flanking secondary exhaust pipe
  const sideH = height * 0.54;
  const pipe = new THREE.CylinderGeometry(0.24, 0.32, sideH, 6);
  pipe.translate(0.95, 0.5 + sideH * 0.5, 0.32);
  parts.push(paint(pipe, ironP, false));

  // Incandescent ember slit & top furnace flue glow
  const slit = new THREE.BoxGeometry(0.46, 0.62, 0.42);
  slit.translate(lean * 0.15, 1.35, 0.82);
  glows.push(
    paint(
      slit,
      (_x, y, _z, _nx, _ny, _nz, out) => {
        out.copy(emberLow).lerp(emberHigh, smooth(1.0, 1.68, y));
      },
      false
    )
  );

  const flueGlow = new THREE.CylinderGeometry(0.48, 0.42, 0.26, 6);
  flueGlow.translate(lean, topY + 0.36, 0);
  glows.push(
    paint(
      flueGlow,
      (_x, y, _z, _nx, _ny, _nz, out) => {
        out.copy(emberLow).lerp(emberHigh, smooth(topY + 0.22, topY + 0.5, y));
      },
      false
    )
  );

  const painted = fuseParts(parts);
  painted.userData.deckSilhouette = 'ironpeak_delve:basalt_furnace_stack';
  const glow = fuseParts(glows);
  glow.userData.deckSilhouette = 'ironpeak_delve:basalt_furnace_stack_glow';
  return { painted, glow, castShadow: true };
}

/**
 * Ironpeak Delve: Volcanic Basalt Ore Arch & Hex Column Cluster.
 */
function sculptOreArch(seed: number, wide: boolean): PropArchetype {
  const parts: THREE.BufferGeometry[] = [];
  const glows: THREE.BufferGeometry[] = [];
  const basaltP = makePainter(0x211e26, 0x4a424c, seed, 0.3);
  const oreP = makePainter(0x7c4520, 0xd48b3b, seed + 9, 0.15);
  const emberC = C(0xf97316);
  const hotC = C(0xfef08a);

  const span = wide ? 1.55 : 1.25;
  const hLeft = 2.0 + rnd(seed, 1) * 0.65;
  const hRight = 1.75 + rnd(seed, 2) * 0.65;

  // Twin faceted basalt arch piers
  const pierL = new THREE.CylinderGeometry(0.54, 0.78, hLeft, 6, 3);
  pierL.rotateZ(-0.14);
  pierL.translate(-span * 0.65, hLeft * 0.48, 0);
  parts.push(paint(pierL, basaltP, false));

  const pierR = new THREE.CylinderGeometry(0.5, 0.74, hRight, 6, 3);
  pierR.rotateZ(0.16);
  pierR.translate(span * 0.65, hRight * 0.48, 0.08);
  parts.push(paint(pierR, basaltP, false));

  // Curved angular basalt keystone lintel spanning the piers
  const crownY = Math.min(hLeft, hRight) + 0.24;
  const lintel = new THREE.BoxGeometry(span * 1.75, 0.68, 0.92, 4, 2, 2);
  sculpt(lintel, (v) => {
    const u = Math.abs(v.x) / Math.max(0.1, span * 0.9);
    v.y += (1 - u * u) * 0.35;
    v.z += (noise3(v.x * 2 + seed, v.y * 2, v.z * 2, seed) - 0.5) * 0.14;
  });
  lintel.translate(0, crownY, 0.04);
  parts.push(paint(lintel, basaltP, false));

  // Flanking hexagonal basalt column stubs + bronze ore nuggets
  const stub = new THREE.CylinderGeometry(0.42, 0.52, 1.15, 6);
  stub.translate(-span * 0.92, 0.57, 0.62);
  parts.push(paint(stub, basaltP, false));

  const oreVeinA = new THREE.OctahedronGeometry(0.36, 0);
  oreVeinA.scale(1.3, 0.85, 0.9);
  oreVeinA.translate(span * 0.45, 0.95, 0.56);
  parts.push(paint(oreVeinA, oreP, false));

  const oreVeinB = new THREE.OctahedronGeometry(0.28, 0);
  oreVeinB.translate(-span * 0.35, crownY + 0.12, 0.42);
  parts.push(paint(oreVeinB, oreP, false));

  // Subtle glowing magma seam tucked beneath the arch base
  const seam = new THREE.BoxGeometry(span * 0.85, 0.18, 0.32);
  seam.translate(0, 0.12, 0.05);
  glows.push(
    paint(
      seam,
      (x, _y, _z, _nx, _ny, _nz, out) => {
        out.copy(emberC).lerp(hotC, 1 - smooth(0, span * 0.45, Math.abs(x)));
      },
      false
    )
  );

  const painted = fuseParts(parts);
  painted.userData.deckSilhouette = 'ironpeak_delve:ore_arch';
  const glow = fuseParts(glows);
  glow.userData.deckSilhouette = 'ironpeak_delve:ore_arch_glow';
  return { painted, glow, castShadow: true };
}

/**
 * Frostpeak Spire: Ice-Draped Alpine Pine (heavy snow-laden slate boughs + hanging icicles).
 */
function sculptIceDrapedPine(seed: number, tiers: number, lean: number): PropArchetype {
  const parts: THREE.BufferGeometry[] = [];
  const glows: THREE.BufferGeometry[] = [];
  const barkP = makePainter(0x2c2f3a, 0x575f70, seed, 0.35);
  const needleDark = C(0x162b40);
  const needleMid = C(0x2d516e);
  const snowWhite = C(0xebf5ff);
  const iceTint = C(0x7dd3fc);

  const trunkH = 1.85 + tiers * 0.92;
  const tr = new THREE.CylinderGeometry(0.11, 0.36, trunkH, 7, 3);
  tr.translate(0, trunkH * 0.5, 0);
  sculpt(tr, (v) => {
    const t = v.y / trunkH;
    v.x += lean * t * t;
  });
  parts.push(paint(tr, barkP));

  for (let i = 0; i < tiers; i++) {
    const k = 1 - i / (tiers + 0.55);
    const r = 1.72 * k + 0.28;
    const h = 1.48 + k * 0.72;
    const baseY = 1.15 + i * 1.02;
    const ox = lean * Math.pow(baseY / Math.max(1, trunkH), 2);

    // Steep winter-slate pine bough cone
    const bough = new THREE.ConeGeometry(r, h, 9, 2);
    bough.translate(0, h * 0.5, 0);
    sculpt(bough, (v) => {
      const ang = Math.atan2(v.z, v.x);
      const t = Math.max(0, Math.min(1, v.y / h));
      const sag = Math.sin(ang * 5 + seed + i * 1.7) * 0.2 * Math.pow(1 - t, 1.8);
      v.x *= 1 + sag;
      v.z *= 1 + sag;
      v.y -= Math.max(0, sag) * 0.35;
    });
    bough.translate(ox, baseY, 0);
    parts.push(
      paint(bough, (x, y, z, _nx, ny, _nz, out) => {
        const n = fbm3(x * 2, y * 2, z * 2, seed + i);
        out.copy(needleDark).lerp(needleMid, smooth(-0.2, 0.55, ny) * 0.85);
        // Heavy drifted snow coating all upward-facing upper boughs
        const snowMask = smooth(0.18, 0.62, ny) * smooth(0.28, 0.68, n + 0.28);
        out.lerp(snowWhite, Math.min(1, snowMask * 0.95));
      })
    );

    // Sculpted snow-mantle cap & hanging icicles on outer bough rim
    const mantle = new THREE.ConeGeometry(r * 0.94, h * 0.52, 8, 1);
    mantle.translate(ox, baseY + h * 0.68, 0);
    parts.push(paint(mantle, makePainter(0xc7e2f7, 0xf8fbff, seed + i * 13, 0.05)));

    if (i < 2) {
      const icicleCount = 4;
      for (let c = 0; c < icicleCount; c++) {
        const ang = (c / icicleCount) * Math.PI * 2 + seed + i;
        const ic = new THREE.ConeGeometry(0.085, 0.48 + rnd(seed + i, c) * 0.25, 5);
        ic.rotateX(Math.PI);
        ic.translate(ox + Math.cos(ang) * (r * 0.78), baseY - 0.14, Math.sin(ang) * (r * 0.78));
        glows.push(
          paint(
            ic,
            (_x, y, _z, _nx, _ny, _nz, out) => {
              out.copy(iceTint).lerp(snowWhite, smooth(baseY - 0.45, baseY + 0.05, y));
            },
            false
          )
        );
      }
    }
  }

  const painted = fuseParts(parts);
  painted.userData.deckSilhouette = 'frostpeak_spire:ice_draped_pine';
  const glow = glows.length > 0 ? fuseParts(glows) : undefined;
  if (glow) glow.userData.deckSilhouette = 'frostpeak_spire:ice_draped_pine_glow';
  return { painted, glow, castShadow: true };
}

/**
 * Frostpeak Spire: Jagged Glacier Wall & Crystalline Ice-Shard Ridge.
 */
function sculptGlacierWall(seed: number, tall: boolean): PropArchetype {
  const parts: THREE.BufferGeometry[] = [];
  const glows: THREE.BufferGeometry[] = [];
  const slateDeep = C(0x233852);
  const iceMid = C(0x699cc7);
  const frostTop = C(0xe6f4ff);
  const coreCyan = C(0x38bdf8);

  const glacierPaint: Painter = (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 1.8 + seed, y * 1.4, z * 1.8, seed);
    out.copy(slateDeep).lerp(iceMid, smooth(-0.15, 0.7, ny) * 0.7 + n * 0.3);
    out.lerp(frostTop, smooth(0.45, 0.92, ny) * 0.85 + smooth(1.6, 3.4, y) * 0.35);
    out.multiplyScalar(0.75 + smooth(0, 0.55, y) * 0.25);
  };

  const slabs: [number, number, number, number, number, number][] = tall
    ? [
        [0, 0, 1.05, 3.6, 0.12, 0.18],
        [-0.95, 0.18, 0.78, 2.55, -0.26, -0.15],
        [0.98, -0.12, 0.82, 2.75, 0.24, 0.2],
        [0.15, 0.62, 0.62, 1.65, -0.1, 0.3],
      ]
    : [
        [0, 0, 1.25, 2.15, 0.16, 0.12],
        [-1.02, 0.22, 0.88, 1.55, -0.24, -0.18],
        [1.05, -0.18, 0.84, 1.65, 0.28, 0.14],
      ];

  for (let i = 0; i < slabs.length; i++) {
    const [sx, sz, rad, h, rotZ, rotX] = slabs[i];
    const shard = new THREE.ConeGeometry(rad, h, 5, 2);
    shard.scale(1.18, 1, 0.72);
    shard.translate(0, h * 0.45, 0);
    shard.rotateZ(rotZ);
    shard.rotateX(rotX);
    shard.translate(sx, 0, sz);
    parts.push(paint(shard, glacierPaint, false));
  }

  // Luminous glacial core fissure crystal tucked in the wall facet
  const crystal = new THREE.OctahedronGeometry(0.32, 0);
  crystal.scale(0.8, 2.2, 0.65);
  crystal.rotateZ(-0.18);
  crystal.translate(0.18, tall ? 1.55 : 0.95, 0.54);
  glows.push(
    paint(
      crystal,
      (_x, y, _z, _nx, _ny, _nz, out) => {
        out.copy(coreCyan).lerp(frostTop, smooth(0.4, 2.2, y));
      },
      false
    )
  );

  const painted = fuseParts(parts);
  painted.userData.deckSilhouette = 'frostpeak_spire:glacier_wall';
  const glow = fuseParts(glows);
  glow.userData.deckSilhouette = 'frostpeak_spire:glacier_wall_glow';
  return { painted, glow, castShadow: true };
}

/**
 * Sunken Empire: Coral Aqueduct Arch (drowned sea-marble piers, gilded keystone arch & coral clusters).
 */
function sculptCoralAqueductArch(seed: number, tall: boolean): PropArchetype {
  const parts: THREE.BufferGeometry[] = [];
  const glows: THREE.BufferGeometry[] = [];
  const marbleP = makePainter(0x476968, 0x9bb7af, seed, 0.28);
  const giltP = makePainter(0x9a7026, 0xe4b84e, seed + 7, 0.15);
  const coralP = makePainter(0xa33f3b, 0xf08c6b, seed + 13, 0.15);
  const tealGlow = C(0x2dd4bf);
  const pearlGlow = C(0xcffafe);

  const pierH = tall ? 2.75 : 2.05;
  const halfSpan = 1.12;

  // Twin fluted marble aqueduct piers
  for (const sign of [-1, 1]) {
    const base = new THREE.BoxGeometry(0.95, 0.36, 0.95);
    base.translate(sign * halfSpan, 0.18, 0);
    parts.push(paint(base, marbleP, false));

    const shaft = new THREE.CylinderGeometry(0.34, 0.42, pierH, 8);
    shaft.translate(sign * halfSpan, 0.36 + pierH * 0.5, 0);
    parts.push(paint(shaft, marbleP));

    const cap = new THREE.BoxGeometry(0.92, 0.26, 0.92);
    cap.translate(sign * halfSpan, 0.36 + pierH + 0.12, 0);
    parts.push(paint(cap, giltP, false));
  }

  // Curved aqueduct arch voussoirs spanning between piers
  const archBaseY = 0.36 + pierH + 0.2;
  const segs = 5;
  for (let i = 0; i < segs; i++) {
    const u = (i / (segs - 1)) * 2 - 1; // -1..+1
    const angle = u * (Math.PI * 0.36);
    const vx = Math.sin(angle) * halfSpan;
    const vy = archBaseY + Math.cos(angle) * 0.72;
    const block = new THREE.BoxGeometry(0.68, 0.44, 0.78);
    block.rotateZ(-angle * 0.9);
    block.translate(vx, vy, 0);
    parts.push(paint(block, i === 2 ? giltP : marbleP, false));
  }

  // Branching coral clusters clinging to piers and arch flank
  const coralCoords: [number, number, number, number][] = [
    [-halfSpan - 0.36, 1.05, 0.34, 0.42],
    [halfSpan + 0.34, 1.42, 0.28, 0.36],
    [0.35, archBaseY + 0.78, 0.32, 0.34],
  ];
  for (let i = 0; i < coralCoords.length; i++) {
    const [cx, cy, cz, r] = coralCoords[i];
    const fan = blob(r, 1.25, 0.9, 0.7, 0.32, 2.4, seed + i * 19, 8, 5);
    fan.translate(cx, cy, cz);
    parts.push(paint(fan, coralP));
  }

  // Bioluminescent sea-teal keystone pearl nestled under the arch
  const pearl = new THREE.OctahedronGeometry(0.22, 0);
  pearl.translate(0, archBaseY + 0.46, 0.36);
  glows.push(
    paint(
      pearl,
      (_x, y, _z, _nx, _ny, _nz, out) => {
        out.copy(tealGlow).lerp(pearlGlow, smooth(archBaseY + 0.25, archBaseY + 0.7, y));
      },
      false
    )
  );

  const painted = fuseParts(parts);
  painted.userData.deckSilhouette = 'sunken_empire:coral_aqueduct_arch';
  const glow = fuseParts(glows);
  glow.userData.deckSilhouette = 'sunken_empire:coral_aqueduct_arch_glow';
  return { painted, glow, castShadow: true };
}

/**
 * Sunken Empire: Barnacle Monolith (tilted drowned obelisk stone encrusted with barnacles & verdigris rings).
 */
function sculptBarnacleMonolith(seed: number, tall: boolean): PropArchetype {
  const parts: THREE.BufferGeometry[] = [];
  const glows: THREE.BufferGeometry[] = [];
  const stoneP = makePainter(0x325252, 0x86a69e, seed, 0.3);
  const barnacleP = makePainter(0xb0a68b, 0xe8e1ca, seed + 5, 0.15);
  const verdigrisP = makePainter(0x1f6b60, 0x4db8a3, seed + 11, 0.15);
  const tealGlow = C(0x2dd4bf);

  const h = tall ? 3.25 : 2.15;
  const lean = (rnd(seed, 3) - 0.5) * 0.24;

  // Tapered weathered monolith shaft
  const shaft = new THREE.CylinderGeometry(0.46, 0.92, h, 6, 3);
  shaft.translate(0, h * 0.5, 0);
  sculpt(shaft, (v) => {
    const n = (fbm3(v.x * 1.8 + seed, v.y * 1.3, v.z * 1.8, seed) - 0.5) * 0.16;
    v.x += n + lean * v.y;
    v.z += n;
  });
  parts.push(paint(shaft, stoneP, false));

  // Beveled obelisk cap
  const pyramid = new THREE.ConeGeometry(0.56, 0.65, 6);
  pyramid.translate(lean * h, h + 0.26, 0);
  parts.push(paint(pyramid, verdigrisP, false));

  // Broken side drum resting at the foot
  const drum = new THREE.CylinderGeometry(0.48, 0.54, 0.85, 7);
  drum.rotateZ(0.42);
  drum.translate(0.95, 0.38, 0.38);
  parts.push(paint(drum, stoneP, false));

  // Encrusted conical barnacle clusters around the lower/mid tide line
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + seed * 0.4;
    const by = 0.38 + rnd(seed + 19, i) * (h * 0.55);
    const rad = 0.72 * (1 - by / (h * 1.4));
    const barn = new THREE.ConeGeometry(0.18 + rnd(seed + 23, i) * 0.1, 0.28, 5);
    barn.rotateZ(-Math.cos(ang) * 0.7);
    barn.rotateX(Math.sin(ang) * 0.7);
    barn.translate(Math.cos(ang) * rad + lean * by, by, Math.sin(ang) * rad);
    parts.push(paint(barn, barnacleP, false));
  }

  // Subtle glowing sea-rune ring near upper shaft
  const rune = new THREE.CylinderGeometry(0.56, 0.58, 0.14, 6);
  rune.translate(lean * h * 0.72, h * 0.72, 0);
  glows.push(paint(rune, (_x, _y, _z, _nx, _ny, _nz, out) => out.copy(tealGlow), false));

  const painted = fuseParts(parts);
  painted.userData.deckSilhouette = 'sunken_empire:barnacle_monolith';
  const glow = fuseParts(glows);
  glow.userData.deckSilhouette = 'sunken_empire:barnacle_monolith_glow';
  return { painted, glow, castShadow: true };
}

/**
 * Builds bespoke deck-native border silhouette meshes for Ironpeak, Frostpeak, and Sunken,
 * replacing vertex-tinted Emerald Weald oaks, pines, boulders, spires, and ruin walls.
 * Returns null for small shared ground accents (grass, mushrooms, kerb, path_stone, lantern, crystals, pillar).
 */
function buildBespokeDeckArchetype(name: PropName, deckId: DeckThemeId): PropArchetype | null {
  if (deckId === 'emerald_weald') return null;

  if (deckId === 'ironpeak_delve') {
    switch (name) {
      case 'oak_a':
        return sculptBasaltFurnaceStack(211, 3.1, 0.16);
      case 'oak_b':
        return sculptBasaltFurnaceStack(223, 3.65, -0.2);
      case 'oak_c':
        return sculptBasaltFurnaceStack(237, 2.75, 0.1);
      case 'pine_a':
        return sculptBasaltFurnaceStack(241, 3.45, 0.12);
      case 'pine_b':
        return sculptBasaltFurnaceStack(253, 4.0, -0.18);
      case 'spire_a':
        return sculptBasaltFurnaceStack(261, 3.9, 0.14);
      case 'spire_b':
        return sculptBasaltFurnaceStack(273, 3.25, -0.14);
      case 'boulder_a':
      case 'boulder_moss_a':
        return sculptOreArch(281, false);
      case 'boulder_b':
      case 'boulder_moss_b':
        return sculptOreArch(293, true);
      case 'ruin_wall_a':
        return sculptOreArch(307, true);
      case 'ruin_wall_b':
        return sculptOreArch(319, false);
      default:
        return null;
    }
  }

  if (deckId === 'frostpeak_spire') {
    switch (name) {
      case 'oak_a':
      case 'pine_a':
        return sculptIceDrapedPine(411, 3, 0.18);
      case 'oak_b':
      case 'pine_b':
        return sculptIceDrapedPine(423, 4, -0.24);
      case 'oak_c':
        return sculptIceDrapedPine(437, 3, 0.08);
      case 'boulder_a':
      case 'boulder_moss_a':
        return sculptGlacierWall(449, false);
      case 'boulder_b':
      case 'boulder_moss_b':
        return sculptGlacierWall(461, false);
      case 'spire_a':
      case 'ruin_wall_a':
        return sculptGlacierWall(473, true);
      case 'spire_b':
      case 'ruin_wall_b':
        return sculptGlacierWall(487, true);
      default:
        return null;
    }
  }

  if (deckId === 'sunken_empire') {
    switch (name) {
      case 'oak_a':
        return sculptCoralAqueductArch(611, true);
      case 'oak_b':
        return sculptCoralAqueductArch(623, true);
      case 'oak_c':
        return sculptCoralAqueductArch(637, false);
      case 'pine_a':
      case 'ruin_wall_a':
        return sculptCoralAqueductArch(649, true);
      case 'pine_b':
      case 'ruin_wall_b':
        return sculptCoralAqueductArch(661, false);
      case 'boulder_a':
      case 'boulder_moss_a':
        return sculptBarnacleMonolith(673, false);
      case 'boulder_b':
      case 'boulder_moss_b':
        return sculptBarnacleMonolith(685, false);
      case 'spire_a':
        return sculptBarnacleMonolith(697, true);
      case 'spire_b':
        return sculptBarnacleMonolith(709, true);
      default:
        return null;
    }
  }

  return null;
}

// ---- Deck-aware vertex-color adaptation (fallback for small shared ground accents) ----------
export function adaptVertexColorsForDeck(
  geo: THREE.BufferGeometry,
  deckId: DeckThemeId,
  isGlow = false
): THREE.BufferGeometry {
  if (deckId === 'emerald_weald') return geo;
  const clone = geo.clone();
  const colAttr = clone.getAttribute('color') as THREE.BufferAttribute | undefined;
  const posAttr = clone.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!colAttr) return clone;

  const norAttr = clone.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const count = colAttr.count;

  for (let i = 0; i < count; i++) {
    let r = colAttr.getX(i);
    let g = colAttr.getY(i);
    let b = colAttr.getZ(i);
    const ny = norAttr ? norAttr.getY(i) : 0.5;
    const py = posAttr ? posAttr.getY(i) : 0.5;
    const luma = r * 0.299 + g * 0.587 + b * 0.114;
    const isGreenish = g > r * 1.04 && g > b * 1.04;

    if (isGlow) {
      if (deckId === 'ironpeak_delve') {
        // Shift cool cyan/green glows toward molten ember-amber
        if (b > r || isGreenish) {
          r = Math.min(1, luma * 1.25 + 0.35);
          g = Math.min(1, luma * 0.72 + 0.12);
          b = luma * 0.22;
        }
      } else if (deckId === 'frostpeak_spire') {
        // Shift warm/green glows toward crisp glacial cyan-white
        if (isGreenish || (r > b * 1.2 && g < 0.85)) {
          r = luma * 0.68;
          g = Math.min(1, luma * 0.96 + 0.12);
          b = Math.min(1, luma * 1.25 + 0.28);
        }
      } else if (deckId === 'sunken_empire') {
        // Shift emerald/amber toward sea-teal & gilt
        if (isGreenish) {
          r = luma * 0.45;
          g = Math.min(1, luma * 1.08 + 0.12);
          b = Math.min(1, luma * 1.05 + 0.1);
        }
      }
      colAttr.setXYZ(i, r, g, b);
      continue;
    }

    if (deckId === 'ironpeak_delve') {
      if (isGreenish) {
        // No green oaks or green moss on Ironpeak: charred ironwood / ember-ash
        const ember = Math.max(0, ny) * 0.28;
        r = luma * 0.72 + ember;
        g = luma * 0.46 + ember * 0.35;
        b = luma * 0.48;
      } else {
        // Desaturate warm stone/wood toward soot basalt + subtle bronze warmth
        r = luma * 0.78 + r * 0.14;
        g = luma * 0.74 + g * 0.12;
        b = luma * 0.8 + b * 0.1;
      }
    } else if (deckId === 'frostpeak_spire') {
      if (isGreenish) {
        // No green oaks on Frostpeak: deep winter slate-teal needles + snow-capped tops
        const snow = ny > 0.35 && py > 0.4 ? Math.min(1, (ny - 0.35) * 1.45) : 0;
        const baseR = luma * 0.56;
        const baseG = luma * 0.78;
        const baseB = Math.min(1, luma * 0.98 + 0.08);
        r = baseR + (0.88 - baseR) * snow;
        g = baseG + (0.94 - baseG) * snow;
        b = baseB + (1.0 - baseB) * snow;
      } else {
        // Cool glacial slate stone with rime highlights on upward faces
        const snow = ny > 0.52 && py > 0.3 ? Math.min(0.65, (ny - 0.52) * 1.3) : 0;
        const baseR = luma * 0.8 + r * 0.1;
        const baseG = luma * 0.88 + g * 0.1;
        const baseB = Math.min(1, luma * 1.04 + 0.08);
        r = baseR + (0.9 - baseR) * snow;
        g = baseG + (0.95 - baseG) * snow;
        b = baseB + (1.0 - baseB) * snow;
      }
    } else if (deckId === 'sunken_empire') {
      if (isGreenish) {
        // Sea-kelp / verdigris teal foliage & moss
        r = luma * 0.52;
        g = Math.min(1, luma * 0.95 + 0.08);
        b = Math.min(1, luma * 0.94 + 0.08);
      } else {
        // Pale weathered sea-marble with subtle teal tint & gilt highlights
        const gilt = ny > 0.65 && luma > 0.45 ? 0.14 : 0;
        r = Math.min(1, luma * 0.88 + r * 0.12 + gilt);
        g = Math.min(1, luma * 0.96 + g * 0.08 + gilt * 0.7);
        b = Math.min(1, luma * 0.95 + b * 0.08);
      }
    }

    colAttr.setXYZ(i, Math.max(0, Math.min(1, r)), Math.max(0, Math.min(1, g)), Math.max(0, Math.min(1, b)));
  }

  colAttr.needsUpdate = true;
  return clone;
}

// ---- Registry + materials -------------------------------------------------------------------
export class WorldProps {
  private static archetypes: Map<PropName, PropArchetype> | null = null;
  private static deckArchetypes: Map<string, PropArchetype> = new Map();
  private static activeDeckId: DeckThemeId = 'emerald_weald';
  private static paintedMat: THREE.MeshStandardMaterial | null = null;
  private static glowMat: THREE.MeshBasicMaterial | null = null;

  public static setActiveDeckId(deckId: DeckThemeId): void {
    this.activeDeckId = deckId;
  }

  public static getActiveDeckId(): DeckThemeId {
    return this.activeDeckId;
  }

  public static getPaintedMaterial(): THREE.MeshStandardMaterial {
    if (!this.paintedMat) {
      const { map, normalMap } = buildBrushTextures();
      this.paintedMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        map,
        normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.88,
        metalness: 0.0,
      });
      this.paintedMat.envMapIntensity = 0.45;
      injectFowIntoMaterial(this.paintedMat, 'procedura-world-props-painted-fow-v1');
    }
    return this.paintedMat;
  }

  public static getGlowMaterial(): THREE.MeshBasicMaterial {
    if (!this.glowMat) {
      this.glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true });
      // Push self-lit props past white so they stay luminous after tone mapping
      this.glowMat.color.setScalar(1.6);
      injectFowIntoMaterial(this.glowMat, 'procedura-world-props-glow-fow-v1');
    }
    return this.glowMat;
  }

  public static get(name: PropName, deckId: DeckThemeId = this.activeDeckId): PropArchetype {
    if (!this.archetypes) this.archetypes = this.buildAll();
    const base = this.archetypes.get(name)!;
    if (deckId === 'emerald_weald') return base;

    const key = `${deckId}:${name}`;
    let themed = this.deckArchetypes.get(key);
    if (!themed) {
      const bespoke = buildBespokeDeckArchetype(name, deckId);
      themed = bespoke ?? {
        painted: base.painted ? adaptVertexColorsForDeck(base.painted, deckId, false) : undefined,
        glow: base.glow ? adaptVertexColorsForDeck(base.glow, deckId, true) : undefined,
        castShadow: base.castShadow,
      };
      this.deckArchetypes.set(key, themed);
    }
    return themed;
  }

  /**
   * Disposes all cached base & deck-native prop geometries, shared brush textures,
   * and shared materials cleanly (safe to re-initialize lazily on next `.get()`).
   */
  public static dispose(): void {
    if (this.archetypes) {
      for (const arch of this.archetypes.values()) {
        arch.painted?.dispose();
        arch.glow?.dispose();
      }
      this.archetypes.clear();
      this.archetypes = null;
    }
    for (const arch of this.deckArchetypes.values()) {
      arch.painted?.dispose();
      arch.glow?.dispose();
    }
    this.deckArchetypes.clear();

    if (this.paintedMat) {
      this.paintedMat.map?.dispose();
      this.paintedMat.normalMap?.dispose();
      this.paintedMat.dispose();
      this.paintedMat = null;
    }
    if (this.glowMat) {
      this.glowMat.dispose();
      this.glowMat = null;
    }
  }

  /** A one-off copy of a prop (for obstacles and set-pieces that are not instanced). */
  public static createObject(
    name: PropName,
    tint?: THREE.Color,
    deckId: DeckThemeId = this.activeDeckId
  ): THREE.Group {
    const arch = this.get(name, deckId);
    const g = new THREE.Group();
    if (arch.painted) {
      let mat: THREE.Material = this.getPaintedMaterial();
      if (tint) {
        const m = this.getPaintedMaterial().clone();
        m.color.copy(tint);
        mat = m;
      }
      const mesh = new THREE.Mesh(arch.painted, mat);
      mesh.castShadow = arch.castShadow;
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    if (arch.glow) {
      g.add(new THREE.Mesh(arch.glow, this.getGlowMaterial()));
    }
    return g;
  }

  private static buildAll(): Map<PropName, PropArchetype> {
    const m = new Map<PropName, PropArchetype>();
    const solid = (g: THREE.BufferGeometry): PropArchetype => ({ painted: g, castShadow: true });

    m.set('oak_a', solid(sculptOak(11, 2.7, 0.25, 4)));
    m.set('oak_b', solid(sculptOak(23, 3.2, -0.45, 3)));
    m.set('oak_c', solid(sculptOak(37, 2.3, 0.1, 5)));
    m.set('pine_a', solid(sculptPine(41, 3, 0.2)));
    m.set('pine_b', solid(sculptPine(53, 4, -0.3)));
    m.set('boulder_a', solid(sculptBoulder(61, false)));
    m.set('boulder_b', solid(sculptBoulder(72, false)));
    m.set('boulder_moss_a', solid(sculptBoulder(83, true)));
    m.set('boulder_moss_b', solid(sculptBoulder(94, true)));
    m.set('spire_a', solid(sculptSpire(101)));
    m.set('spire_b', solid(sculptSpire(113)));
    m.set('crystals', { glow: sculptCrystals(), castShadow: false });
    m.set('pillar', solid(sculptPillar(127, false)));
    m.set('pillar_broken', solid(sculptPillar(131, true)));
    m.set('ruin_wall_a', solid(sculptRuinWall(140)));
    m.set('ruin_wall_b', solid(sculptRuinWall(151)));
    m.set('kerb', solid(sculptKerb(163)));
    m.set('grass', { painted: sculptGrass(171), castShadow: false });
    const mush = sculptMushrooms();
    m.set('mushrooms', { painted: mush.painted, glow: mush.glow, castShadow: false });
    m.set('path_stone', { painted: sculptPathStone(181), castShadow: false });
    const lantern = sculptLantern();
    m.set('lantern', { painted: lantern.painted, glow: lantern.glow, castShadow: true });
    return m;
  }
}

/** Soft brush-stroke detail + relief shared by every painted prop. */
function buildBrushTextures(): { map: THREE.DataTexture; normalMap: THREE.DataTexture } {
  const size = 256;
  const height = new Float32Array(size * size);
  const mapData = new Uint8Array(size * size * 4);
  const nrmData = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      // Long dabs: stretched noise reads as visible brush strokes
      const stroke = fbm(u, v * 0.35 + fbm(u, v, 4, 2, 5) * 0.08, 12, 3, 301);
      const mottle = fbm(u, v, 4, 3, 317);
      const h = stroke * 0.65 + mottle * 0.35;
      height[y * size + x] = h;
      const tone = Math.round((0.8 + h * 0.3) * 255);
      const o = (y * size + x) * 4;
      mapData[o] = Math.min(255, tone + 4);
      mapData[o + 1] = Math.min(255, tone);
      mapData[o + 2] = Math.min(255, tone - 6);
      mapData[o + 3] = 255;
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = height[y * size + ((x + size - 1) % size)];
      const r = height[y * size + ((x + 1) % size)];
      const up = height[((y + size - 1) % size) * size + x];
      const dn = height[((y + 1) % size) * size + x];
      const nx = (l - r) * 3.0;
      const ny = (up - dn) * 3.0;
      const len = Math.hypot(nx, ny, 1);
      const o = (y * size + x) * 4;
      nrmData[o] = (nx / len) * 127.5 + 127.5;
      nrmData[o + 1] = (ny / len) * 127.5 + 127.5;
      nrmData[o + 2] = (1 / len) * 127.5 + 127.5;
      nrmData[o + 3] = 255;
    }
  }
  const finish = (data: Uint8Array<ArrayBuffer>, isColor: boolean): THREE.DataTexture => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 2);
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: finish(mapData, true), normalMap: finish(nrmData, false) };
}

// ---- Instancing -----------------------------------------------------------------------------
const WHITE = new THREE.Color(1, 1, 1);
const tmpMatrix = new THREE.Matrix4();
const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpScale = new THREE.Vector3();
const tmpEuler = new THREE.Euler();

/**
 * Collects prop placements, then turns each prop type into one instanced draw.
 * Usage: `batch.add(...)` many times, then `group.add(batch.build())`.
 */
export class PropBatch {
  private readonly matrices = new Map<PropName, number[]>();
  private readonly colors = new Map<PropName, number[]>();

  /** @param palette colour wash multiplied over every prop in this batch (the deck's mood) */
  constructor(
    private readonly palette: THREE.Color = WHITE,
    private readonly deckId: DeckThemeId = WorldProps.getActiveDeckId()
  ) {}

  /**
   * @param parent transform of the group the placement is relative to (or null for none)
   */
  public add(
    parent: THREE.Matrix4 | null,
    name: PropName,
    x: number,
    y: number,
    z: number,
    rotY: number,
    scaleX: number,
    scaleY = scaleX,
    scaleZ = scaleX,
    tint: THREE.Color = WHITE
  ): void {
    tmpPos.set(x, y, z);
    tmpQuat.setFromEuler(tmpEuler.set(0, rotY, 0));
    tmpScale.set(scaleX, scaleY, scaleZ);
    tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);
    if (parent) tmpMatrix.premultiply(parent);

    let list = this.matrices.get(name);
    let cols = this.colors.get(name);
    if (!list || !cols) {
      list = [];
      cols = [];
      this.matrices.set(name, list);
      this.colors.set(name, cols);
    }
    for (let i = 0; i < 16; i++) list.push(tmpMatrix.elements[i]);
    cols.push(tint.r * this.palette.r, tint.g * this.palette.g, tint.b * this.palette.b);
  }

  public build(): THREE.Group {
    const group = new THREE.Group();
    for (const [name, list] of this.matrices) {
      const arch = WorldProps.get(name, this.deckId);
      const count = list.length / 16;
      const cols = this.colors.get(name)!;
      const parts: [THREE.BufferGeometry | undefined, THREE.Material, boolean][] = [
        [arch.painted, WorldProps.getPaintedMaterial(), arch.castShadow],
        [arch.glow, WorldProps.getGlowMaterial(), false],
      ];
      for (const [geo, mat, cast] of parts) {
        if (!geo) continue;
        const inst = new THREE.InstancedMesh(geo, mat, count);
        for (let i = 0; i < count; i++) {
          tmpMatrix.fromArray(list, i * 16);
          inst.setMatrixAt(i, tmpMatrix);
          inst.setColorAt(i, tmpCol.setRGB(cols[i * 3], cols[i * 3 + 1], cols[i * 3 + 2]));
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.castShadow = cast;
        inst.receiveShadow = geo === arch.painted;
        inst.computeBoundingSphere();
        inst.computeBoundingBox();
        group.add(inst);
      }
    }
    return group;
  }
}

/** Frees the per-instance GPU buffers of a group built by `PropBatch` (shared shapes are kept). */
export function disposePropGroup(group: THREE.Object3D): void {
  group.traverse((obj) => {
    if ((obj as THREE.InstancedMesh).isInstancedMesh) {
      (obj as THREE.InstancedMesh).dispose();
    }
  });
}
