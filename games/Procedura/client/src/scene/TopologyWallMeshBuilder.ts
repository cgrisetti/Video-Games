import * as THREE from 'three';
import {
  type CardinalDir,
  type DeckThemeId,
  type PlayableBiome,
  type TileData,
  type TileFeatureState,
} from '../../../shared/protocol';
import {
  type AceSanctumVariant,
  type CompiledTileTopology,
  DECK_TOPOLOGY_BIAS,
  TILE_TOPOLOGY_TEMPLATES,
  TOPOLOGY_WALL_MAX_HEIGHT,
  TOPOLOGY_WALL_MIN_HEIGHT,
  type TopologyTemplateId,
  type TopologyWall,
  type TopologyWallMaterialKind,
  compileTileTopology,
  resolveCardAceVariant,
} from '../../../shared/tileTopology';
import { injectFowIntoMaterial } from '../art/GroundSurfaces';
import { PainterlyTextures } from '../art/PainterlyTextures';
import {
  C,
  type Painter,
  WorldProps,
  blob,
  fbm3,
  fuse,
  noise3,
  paint,
  rnd,
  sculpt,
  smooth,
  stoneBlock,
  stonePainter,
} from './WorldProps';

/**
 * Batched Painterly PBR Interior Wall, Entrance Threshold & Dynamic Gate Builder.
 *
 * - Reads `compileTileTopology(...)` and fuses all static interior walls + entrance
 *   threshold jambs into 1-2 batched painterly PBR meshes (strictly <= 2 draw calls).
 * - Enforces Q3 strict 4x4 deck isolation: every wall material samples its diffuse,
 *   normal, and roughness maps strictly from the active `(deckId, biome)` PBR set.
 * - Enforces 45-degree isometric camera safety across all 4 `T` rotations:
 *   - All interior walls are capped at `1.8-2.2u` height.
 *   - Open exit threshold jambs on the post-rotation camera-facing front (`S`/`W`,
 *     where `localZ - localX > 0`) are automatically height-trimmed to low bollards
 *     so heroes are never occluded behind arches at any rotation.
 * - Dynamic gates (`toll_boom`, `vault_gate`) and destructible barricades
 *   (`gauntlet_breach`) render as separate posable sub-meshes synced to `TileFeatureState`.
 */

const WALL_HEIGHT_MIN = TOPOLOGY_WALL_MIN_HEIGHT; // 1.8
const WALL_HEIGHT_MAX = TOPOLOGY_WALL_MAX_HEIGHT; // 2.2
const THRESHOLD_RADIUS = 25.4; // Strictly inside |x|,|z| < 27 seam-safe band
const THRESHOLD_JAMB_OFFSET = 5.6; // Preserves mandatory 10u clear exit apron
const SCREEN_SOUTH_CUTAWAY_HEIGHT = 0.72; // Low kerb/bollard stub on camera-facing exits

const PLAYABLE_BIOME_SET: ReadonlySet<string> = new Set<PlayableBiome>([
  'whispering_forest',
  'mossy_cavern',
  'ruined_market',
  'sunken_courtyard',
]);

function resolvePlayableBiome(biome: TileData['biome']): PlayableBiome {
  if (PLAYABLE_BIOME_SET.has(biome)) return biome as PlayableBiome;
  return 'sunken_courtyard';
}

export function isTopologyTemplateId(id: string | undefined): id is TopologyTemplateId {
  return Boolean(id && Object.prototype.hasOwnProperty.call(TILE_TOPOLOGY_TEMPLATES, id));
}

export function resolveTileCompiledTopology(tile: TileData): CompiledTileTopology | null {
  if (!isTopologyTemplateId(tile.topologyId)) return null;
  let aceVariant: AceSanctumVariant | undefined;
  if (tile.topologyId === 'ace_sanctum') {
    aceVariant = resolveCardAceVariant({
      id: tile.cardId,
      cardNumber: tile.cardNumber,
      baseExits: tile.exits,
      biome: resolvePlayableBiome(tile.biome),
      tier: tile.tier,
      lateGameDynamic: tile.lateGameDynamic,
      cardArchitecture: tile.cardArchitecture,
      name: tile.name,
    });
  }
  return compileTileTopology(tile.topologyId, tile.rotation, tile.exits, aceVariant);
}

/**
 * Post-rotation screen-south camera cutaway check for the 45-degree diamond camera
 * positioned at `(-22/sqrt2, 27, +22/sqrt2)`. Points with `localZ - localX > 0`
 * sit on the camera-facing front half (S and W exits) and must trim tall jambs.
 */
export function isScreenSouthCutawayPosition(localX: number, localZ: number): boolean {
  return localZ - localX > 4.0;
}

// ---- Strict Q3 Per-(Deck, Biome) Painterly PBR Material Cache --------------------------------

const wallMaterialCache = new Map<string, THREE.MeshStandardMaterial>();
let wallMetalMaterial: THREE.MeshStandardMaterial | null = null;

export function getDeckTopologyWallMaterial(
  deckId: DeckThemeId,
  biome: PlayableBiome
): THREE.MeshStandardMaterial {
  const key = `${deckId}:${biome}`;
  const cached = wallMaterialCache.get(key);
  if (cached) return cached;

  const pbr = PainterlyTextures.getDeckBiomePbrSet(deckId, biome);
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: pbr.diffuse,
    normalMap: pbr.normal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: pbr.roughness,
    roughness: 0.92,
    metalness: 0.06,
  });
  mat.envMapIntensity = 0.48;
  mat.userData.sharedMaterial = true;
  mat.userData.deckId = deckId;
  mat.userData.biome = biome;
  injectFowIntoMaterial(mat, `procedura-topo-wall-fow-${key}`);
  wallMaterialCache.set(key, mat);
  return mat;
}

function getWallAccentMetalMaterial(): THREE.MeshStandardMaterial {
  if (wallMetalMaterial) return wallMetalMaterial;
  const brush = WorldProps.getPaintedMaterial();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: brush.map,
    normalMap: brush.normalMap,
    roughness: 0.44,
    metalness: 0.62,
  });
  mat.envMapIntensity = 0.6;
  mat.userData.sharedMaterial = true;
  injectFowIntoMaterial(mat, 'procedura-topo-wall-metal-fow-v1');
  wallMetalMaterial = mat;
  return mat;
}

// ---- Deck Palettes & Painters ---------------------------------------------------------------

interface DeckWallPalette {
  hedgeDark: number;
  hedgeMid: number;
  hedgeSun: number;
  timber: number;
  timberPale: number;
  stoneDark: number;
  stoneMid: number;
  stoneMoss: number;
  brass: number;
  iron: number;
  rope: number;
  lanternLow: number;
  lanternHigh: number;
}

const DECK_WALL_PALETTES: Record<DeckThemeId, DeckWallPalette> = {
  emerald_weald: {
    hedgeDark: 0x1d3b24,
    hedgeMid: 0x3b6e35,
    hedgeSun: 0x7aa448,
    timber: 0x765232,
    timberPale: 0xa68254,
    stoneDark: 0x4d544c,
    stoneMid: 0x828878,
    stoneMoss: 0x4d7939,
    brass: 0xc9963e,
    iron: 0x34383f,
    rope: 0x9c3228,
    lanternLow: 0xd97706,
    lanternHigh: 0xfef08a,
  },
  ironpeak_delve: {
    hedgeDark: 0x2d2930,
    hedgeMid: 0x4c4650,
    hedgeSun: 0x7b6d72,
    timber: 0x4e372a,
    timberPale: 0x7a5943,
    stoneDark: 0x2a2930,
    stoneMid: 0x565460,
    stoneMoss: 0xb85222,
    brass: 0xc87d32,
    iron: 0x282930,
    rope: 0x8f3a20,
    lanternLow: 0xc2410c,
    lanternHigh: 0xfdba74,
  },
  frostpeak_spire: {
    hedgeDark: 0x2b455e,
    hedgeMid: 0x5d82a3,
    hedgeSun: 0xcfe4f7,
    timber: 0x59555f,
    timberPale: 0x8d95a6,
    stoneDark: 0x44566e,
    stoneMid: 0x849db8,
    stoneMoss: 0xd8ecfc,
    brass: 0x99a9bc,
    iron: 0x2f3c4e,
    rope: 0x2d6da3,
    lanternLow: 0x0284c7,
    lanternHigh: 0xe0f2fe,
  },
  sunken_empire: {
    hedgeDark: 0x194746,
    hedgeMid: 0x3c7d78,
    hedgeSun: 0x86bfb2,
    timber: 0x4d5e58,
    timberPale: 0x84998f,
    stoneDark: 0x3b5959,
    stoneMid: 0x86a39c,
    stoneMoss: 0x3e8c7a,
    brass: 0xd4a441,
    iron: 0x2a4548,
    rope: 0x993040,
    lanternLow: 0x0d9488,
    lanternHigh: 0x99f6e4,
  },
};

function makeFlatPainter(hex: number, seed: number, vary = 0.2, groundShade = 0.35): Painter {
  const base = C(hex);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 2.0 + seed, y * 2.0, z * 2.0, seed);
    out.copy(base).multiplyScalar(1 - vary * 0.5 + n * vary);
    out.multiplyScalar(0.82 + smooth(-0.3, 0.9, ny) * 0.24);
    if (groundShade > 0) out.multiplyScalar(1 - groundShade * (1 - smooth(0, 0.55, y)));
  };
}

function makeGlowPainter(lowHex: number, highHex: number, y0: number, y1: number): Painter {
  const lo = C(lowHex);
  const hi = C(highHex);
  return (_x, y, _z, _nx, _ny, _nz, out) => {
    out.copy(lo).lerp(hi, smooth(y0, y1, y));
  };
}

function makeHedgePainter(pal: DeckWallPalette, seed: number): Painter {
  const deep = C(pal.hedgeDark);
  const mid = C(pal.hedgeMid);
  const sun = C(pal.hedgeSun);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 1.8 + seed, y * 1.8, z * 1.8, seed);
    out.copy(deep).lerp(mid, smooth(-0.35, 0.5, ny) * 0.8 + n * 0.2);
    out.lerp(sun, smooth(0.2, 0.85, ny) * smooth(0.42, 0.65, n) * 0.72);
    out.multiplyScalar(0.68 + smooth(0, 0.65, y) * 0.32);
  };
}

function makeDeckStonePainter(pal: DeckWallPalette, seed: number): Painter {
  const dark = C(pal.stoneDark);
  const mid = C(pal.stoneMid);
  const moss = C(pal.stoneMoss);
  const baseStone = stonePainter(seed, 0.6);
  const tmp = new THREE.Color();
  return (x, y, z, nx, ny, nz, out) => {
    baseStone(x, y, z, nx, ny, nz, tmp);
    const n = fbm3(x * 1.7 + seed, y * 1.7, z * 1.7, seed + 13);
    out.copy(dark).lerp(mid, smooth(-0.2, 0.85, ny) * 0.65 + n * 0.35);
    out.lerp(tmp, 0.25);
    out.lerp(moss, smooth(0.45, 0.9, ny) * smooth(0.44, 0.62, n) * 0.65);
    out.multiplyScalar(0.72 + smooth(0, 0.5, y) * 0.28);
  };
}

/** Assigns world-proportional planar UVs so 1024px deck PBR maps tile crisply on walls. */
function applyWallBoxUVs(geo: THREE.BufferGeometry, uvScale = 0.16): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const az = Math.abs(nor.getZ(i));
    if (ay >= ax && ay >= az) {
      uvs[i * 2] = x * uvScale;
      uvs[i * 2 + 1] = z * uvScale;
    } else if (ax >= az) {
      uvs[i * 2] = z * uvScale;
      uvs[i * 2 + 1] = y * uvScale * 1.25;
    } else {
      uvs[i * 2] = x * uvScale;
      uvs[i * 2 + 1] = y * uvScale * 1.25;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

/** Hard-caps every vertex in a wall geometry to `[0, maxHeight]` for 45° camera safety. */
function clampGeometryMaxY(geo: THREE.BufferGeometry, maxHeight: number): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > maxHeight) pos.setY(i, maxHeight);
  }
  return geo;
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Fuses temporary geometry parts into one batched BufferGeometry and disposes all temporaries. */
function fuseAndDisposeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = fuse(parts);
  for (const p of parts) {
    if (p !== merged) p.dispose();
  }
  return merged;
}

// ---- Wall Geometry Generators (Local Space Along +X, Centered at Origin) --------------------

function buildHedgeSegmentParts(
  spanLen: number,
  halfWidth: number,
  height: number,
  pal: DeckWallPalette,
  seed: number
): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const h = Math.min(WALL_HEIGHT_MAX, Math.max(WALL_HEIGHT_MIN, height));
  const hw = Math.max(1.2, halfWidth * 0.86);
  const hedgeP = makeHedgePainter(pal, seed);
  const timberP = makeFlatPainter(pal.timber, seed + 5, 0.22, 0.35);
  const stoneP = makeDeckStonePainter(pal, seed + 11);

  // 1. Mossy earthen/stone curb footing flush at y = 0
  const curb = new THREE.BoxGeometry(spanLen + hw * 1.4, 0.34, hw * 1.55, 6, 1, 2);
  sculpt(curb, (v) => {
    v.y += 0.17;
    const n = (noise3(v.x * 0.7 + seed, v.y, v.z * 0.7, seed) - 0.5) * 0.18;
    v.z += n;
  });
  parts.push(applyWallBoxUVs(paint(curb, stoneP, false)));

  // 2. Overlapping sculpted briar hedge lobes spanning capsule A -> B
  const lobeCount = Math.max(3, Math.ceil((spanLen + hw * 1.2) / 2.2) + 1);
  for (let i = 0; i < lobeCount; i++) {
    const t = lobeCount === 1 ? 0.5 : i / (lobeCount - 1);
    const lx = (t - 0.5) * (spanLen + hw * 0.65);
    const jitterZ = (rnd(seed + 19, i) - 0.5) * hw * 0.28;
    const lobeH = Math.min(h * 0.92, h * (0.76 + rnd(seed + 23, i) * 0.18));
    const lobeR = Math.min(hw * 0.96, 1.55 + rnd(seed + 29, i) * 0.32);
    const g = blob(lobeR, 1.08, lobeH / (lobeR * 1.75), 0.92, 0.24, 1.9, seed + i * 7, 9, 6);
    sculpt(g, (v) => {
      if (v.y < -lobeH * 0.42) v.y = -lobeH * 0.42;
    });
    g.translate(lx, lobeH * 0.46 + 0.16, jitterZ);
    clampGeometryMaxY(g, h);
    parts.push(applyWallBoxUVs(paint(g, hedgeP)));
  }

  // 3. Crooked timber bylaw fence posts & rails protruding slightly from hedge flanks
  const postCount = Math.max(2, Math.floor(spanLen / 3.4) + 1);
  for (let i = 0; i < postCount; i++) {
    const t = postCount === 1 ? 0.5 : i / (postCount - 1);
    const px = (t - 0.5) * Math.max(0.8, spanLen + hw * 0.4);
    const side = i % 2 === 0 ? 1 : -1;
    const pz = side * (hw * 0.72);
    const postH = Math.min(h - 0.04, 1.65 + rnd(seed + 41, i) * 0.35);
    const post = new THREE.CylinderGeometry(0.11, 0.14, postH, 6);
    post.rotateZ((rnd(seed + 43, i) - 0.5) * 0.14);
    post.translate(px, postH * 0.5, pz);
    clampGeometryMaxY(post, h);
    parts.push(applyWallBoxUVs(paint(post, timberP)));
  }

  // Horizontal split-rail timber beam along the sunny side
  if (spanLen > 1.2) {
    const rail = new THREE.BoxGeometry(spanLen + hw * 0.5, 0.13, 0.14, 4, 1, 1);
    rail.translate(0, Math.min(1.18, h * 0.62), hw * 0.76);
    parts.push(applyWallBoxUVs(paint(rail, timberP, false)));
  }

  return parts;
}

function buildStoneWallSegmentParts(
  spanLen: number,
  halfWidth: number,
  height: number,
  pal: DeckWallPalette,
  seed: number,
  isParapet = false
): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const capMax = isParapet ? Math.min(1.85, WALL_HEIGHT_MAX) : WALL_HEIGHT_MAX;
  const h = Math.min(capMax, Math.max(WALL_HEIGHT_MIN, height));
  const hw = Math.max(1.1, halfWidth * 0.84);
  const stoneP = makeDeckStonePainter(pal, seed);
  const brassP = makeFlatPainter(pal.brass, seed + 31, 0.14, 0.15);

  // 1. Stepped stone footing
  const base = new THREE.BoxGeometry(spanLen + hw * 1.45, 0.36, hw * 1.62, 6, 1, 2);
  base.translate(0, 0.18, 0);
  parts.push(applyWallBoxUVs(paint(base, stoneP, false)));

  // 2. Main chamfered ashlar wall body (slightly recessed from footing)
  const bodyH = isParapet ? h * 0.62 : h * 0.78;
  const body = new THREE.BoxGeometry(spanLen + hw * 1.1, bodyH, hw * 1.28, 8, 2, 2);
  sculpt(body, (v) => {
    const n = (noise3(v.x * 0.85 + seed, v.y * 1.4, v.z * 0.85, seed) - 0.5) * 0.1;
    v.z += n;
  });
  body.translate(0, 0.32 + bodyH * 0.5, 0);
  clampGeometryMaxY(body, h - 0.14);
  parts.push(applyWallBoxUVs(paint(body, stoneP, false)));

  // 3. Coping stone rail along top
  const copingH = 0.22;
  const copingY = Math.min(h - copingH * 0.5, 0.34 + bodyH + copingH * 0.45);
  const coping = new THREE.BoxGeometry(spanLen + hw * 1.22, copingH, hw * 1.42, 6, 1, 2);
  coping.translate(0, copingY, 0);
  clampGeometryMaxY(coping, h);
  parts.push(applyWallBoxUVs(paint(coping, stoneP, false)));

  // 4. Rounded masonry end buttresses at capsule endpoints A & B
  for (const sign of [-1, 1]) {
    const endX = sign * (spanLen * 0.5 + hw * 0.32);
    const pierH = Math.min(h - 0.08, isParapet ? h * 0.88 : h * 0.96);
    const pier = new THREE.CylinderGeometry(hw * 0.68, hw * 0.78, pierH, 8);
    pier.translate(endX, pierH * 0.5, 0);
    clampGeometryMaxY(pier, h);
    parts.push(applyWallBoxUVs(paint(pier, stoneP)));

    const cap = new THREE.CylinderGeometry(hw * 0.74, hw * 0.66, 0.14, 8);
    cap.translate(endX, Math.min(h - 0.07, pierH + 0.06), 0);
    clampGeometryMaxY(cap, h);
    parts.push(applyWallBoxUVs(paint(cap, brassP)));
  }

  return parts;
}

function buildStanchionSegmentParts(
  spanLen: number,
  halfWidth: number,
  height: number,
  pal: DeckWallPalette,
  seed: number
): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const h = Math.min(1.95, Math.max(WALL_HEIGHT_MIN, height));
  const hw = Math.max(1.0, halfWidth * 0.72);
  const stoneP = makeDeckStonePainter(pal, seed);
  const brassP = makeFlatPainter(pal.brass, seed + 17, 0.16, 0.1);
  const ropeP = makeFlatPainter(pal.rope, seed + 29, 0.2, 0.15);
  const timberP = makeFlatPainter(pal.timber, seed + 37, 0.2, 0.25);

  // Low cobbled market plinth curb
  const curb = new THREE.BoxGeometry(spanLen + hw * 1.1, 0.26, hw * 1.1, 4, 1, 1);
  curb.translate(0, 0.13, 0);
  parts.push(applyWallBoxUVs(paint(curb, stoneP, false)));

  // Antique-brass & timber queue stanchion posts
  const postCount = Math.max(2, Math.floor(spanLen / 2.6) + 2);
  const postXs: number[] = [];
  for (let i = 0; i < postCount; i++) {
    const t = i / (postCount - 1);
    const px = (t - 0.5) * (spanLen + hw * 0.6);
    postXs.push(px);
    const base = new THREE.CylinderGeometry(0.28, 0.36, 0.26, 8);
    base.translate(px, 0.36, 0);
    parts.push(applyWallBoxUVs(paint(base, stoneP)));

    const shaftH = Math.min(h - 0.48, 1.28);
    const shaft = new THREE.CylinderGeometry(0.09, 0.12, shaftH, 7);
    shaft.translate(px, 0.45 + shaftH * 0.5, 0);
    parts.push(applyWallBoxUVs(paint(shaft, timberP)));

    const finial = new THREE.SphereGeometry(0.16, 7, 6);
    finial.translate(px, Math.min(h - 0.16, 0.48 + shaftH + 0.1), 0);
    clampGeometryMaxY(finial, h);
    parts.push(applyWallBoxUVs(paint(finial, brassP)));
  }

  // Sagging velvet/hemp queue ropes between consecutive stanchions
  for (let i = 0; i < postXs.length - 1; i++) {
    const x0 = postXs[i];
    const x1 = postXs[i + 1];
    const segLen = Math.abs(x1 - x0);
    const midX = (x0 + x1) * 0.5;
    const rope = new THREE.BoxGeometry(segLen, 0.11, 0.11, 6, 1, 1);
    sculpt(rope, (v) => {
      const u = (v.x + segLen * 0.5) / Math.max(0.01, segLen);
      v.y += 1.32 - Math.sin(u * Math.PI) * 0.24;
    });
    rope.translate(midX, 0, 0);
    clampGeometryMaxY(rope, h);
    parts.push(applyWallBoxUVs(paint(rope, ropeP, false)));
  }

  return parts;
}

function buildIronGrateSegmentParts(
  spanLen: number,
  halfWidth: number,
  height: number,
  pal: DeckWallPalette,
  seed: number
): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const h = Math.min(WALL_HEIGHT_MAX, Math.max(WALL_HEIGHT_MIN, height));
  const hw = Math.max(1.0, halfWidth * 0.72);
  const ironP = makeFlatPainter(pal.iron, seed + 11, 0.18, 0.2);
  const brassP = makeFlatPainter(pal.brass, seed + 17, 0.14, 0.1);
  const stoneP = makeDeckStonePainter(pal, seed + 23);

  // Heavy threshold sill
  const sill = new THREE.BoxGeometry(spanLen + hw * 1.1, 0.24, hw * 0.9, 4, 1, 1);
  sill.translate(0, 0.12, 0);
  parts.push(applyWallBoxUVs(paint(sill, stoneP, false)));

  // Horizontal iron crossbars
  const totalW = spanLen + hw * 0.7;
  for (const ry of [0.55, Math.min(h - 0.32, 1.58)]) {
    const rail = new THREE.BoxGeometry(totalW, 0.14, 0.18);
    rail.translate(0, ry, 0);
    parts.push(applyWallBoxUVs(paint(rail, ironP, false)));
  }

  // Vertical wrought-iron bars with brass finials
  const barCount = Math.max(4, Math.floor(totalW / 0.58) + 1);
  const barH = Math.min(h - 0.22, 1.72);
  for (let i = 0; i < barCount; i++) {
    const t = i / (barCount - 1);
    const bx = (t - 0.5) * (totalW - 0.24);
    const bar = new THREE.CylinderGeometry(0.06, 0.065, barH, 6);
    bar.translate(bx, 0.14 + barH * 0.5, 0);
    clampGeometryMaxY(bar, h);
    parts.push(applyWallBoxUVs(paint(bar, ironP)));

    const spear = new THREE.ConeGeometry(0.09, 0.22, 5);
    spear.translate(bx, Math.min(h - 0.11, 0.14 + barH + 0.09), 0);
    clampGeometryMaxY(spear, h);
    parts.push(applyWallBoxUVs(paint(spear, brassP)));
  }

  return parts;
}

function buildBreachPlugSegmentParts(
  spanLen: number,
  halfWidth: number,
  height: number,
  pal: DeckWallPalette,
  seed: number
): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const h = Math.min(2.05, Math.max(WALL_HEIGHT_MIN, height));
  const hw = Math.max(1.1, halfWidth * 0.78);
  const timberP = makeFlatPainter(pal.timber, seed + 3, 0.24, 0.3);
  const timberPaleP = makeFlatPainter(pal.timberPale, seed + 7, 0.2, 0.25);
  const ironP = makeFlatPainter(pal.iron, seed + 13, 0.15, 0.2);

  // Lashed timber barricade posts
  const totalW = spanLen + hw * 0.85;
  const stakeCount = Math.max(5, Math.floor(totalW / 0.65) + 1);
  for (let i = 0; i < stakeCount; i++) {
    const t = i / (stakeCount - 1);
    const sx = (t - 0.5) * totalW;
    const sh = Math.min(h - 0.08, 1.52 + rnd(seed + 19, i) * 0.36);
    const leanX = (rnd(seed + 23, i) - 0.5) * 0.18;
    const leanZ = (rnd(seed + 29, i) - 0.5) * 0.14;
    const stake = new THREE.CylinderGeometry(0.14, 0.19, sh, 6);
    stake.rotateX(leanX);
    stake.rotateZ(leanZ);
    stake.translate(sx, sh * 0.5, (i % 2 === 0 ? 1 : -1) * 0.18);
    clampGeometryMaxY(stake, h);
    parts.push(applyWallBoxUVs(paint(stake, i % 3 === 0 ? timberPaleP : timberP)));
  }

  // Painted yellow/black hazard crossbar signaling "SMASH ME!"
  const yellow = C(0xe0b12e);
  const soot = C(0x231d17);
  const cross = new THREE.BoxGeometry(totalW * 0.96, 0.26, 0.22, 10, 1, 1);
  cross.translate(0, 1.05, 0.32);
  parts.push(
    applyWallBoxUVs(
      paint(
        cross,
        (x, y, z, _nx, _ny, _nz, out) => {
          const stripe = Math.floor((x + y + 6) / 0.45) % 2 === 0;
          out.copy(stripe ? yellow : soot).multiplyScalar(0.84 + noise3(x * 3, y * 3, z * 3, seed) * 0.2);
        },
        false
      )
    )
  );

  // Iron bracing brackets
  for (const sign of [-1, 1]) {
    const brace = new THREE.BoxGeometry(0.22, 0.32, hw * 0.95);
    brace.translate(sign * totalW * 0.34, 0.62, 0);
    parts.push(applyWallBoxUVs(paint(brace, ironP, false)));
  }

  return parts;
}

/**
 * Low deck-native chasm rim coping ledges (`y = +0.16u` sloping down into `-0.58u` pit walls)
 * framing each recessed `-1.8u` `chasm_pit` capsule opening. Strictly `<= 0.18u` above combat
 * floor so camera sightlines stay 100% unobstructed while disguising coarse terrain grid edges.
 */
function buildChasmRimSegmentParts(
  spanLen: number,
  halfWidth: number,
  deckId: DeckThemeId,
  pal: DeckWallPalette,
  seed: number
): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const stoneP = makeDeckStonePainter(pal, seed + 61);
  const rimAccentP = makeFlatPainter(
    deckId === 'ironpeak_delve'
      ? 0x302930
      : deckId === 'frostpeak_spire'
        ? 0xbfe3fa
        : deckId === 'sunken_empire'
          ? 0x3b8c7c
          : pal.timber,
    seed + 67,
    0.2,
    0.25
  );

  const rimOffset = Math.max(1.25, halfWidth * 0.94);
  const segCount = Math.max(3, Math.ceil((spanLen + 1.2) / 2.2));
  const segLen = (spanLen + 0.6) / segCount;

  // Flanking chasm rim coping blocks along both capsule flanks
  for (const side of [-1, 1]) {
    for (let i = 0; i < segCount; i++) {
      const t = (i + 0.5) / segCount;
      const lx = (t - 0.5) * (spanLen + 0.4);
      const jitter = (rnd(seed + 71 + side * 7, i) - 0.5) * 0.14;
      const topH = 0.11 + rnd(seed + 73, i) * 0.06; // max <= 0.17u above y=0
      const depthBelow = 0.58;
      const totalH = topH + depthBelow;
      const block = new THREE.BoxGeometry(segLen * 0.94, totalH, 0.52, 2, 1, 1);
      sculpt(block, (v) => {
        const n = (noise3(v.x * 1.4 + seed, v.y * 1.2, v.z * 1.4, seed + i) - 0.5) * 0.09;
        v.z += n;
        // Bevel inner edge slightly downward toward the recessed pit
        if (v.z * side < 0 && v.y > 0) {
          v.y -= 0.08;
        }
      });
      block.translate(lx, topH - totalH * 0.5, side * (rimOffset + jitter));
      clampGeometryMaxY(block, 0.18);
      parts.push(applyWallBoxUVs(paint(block, i % 3 === 0 ? rimAccentP : stoneP, false)));
    }
  }

  // Curved endcap boulders/kerbs closing the two capsule ends of the chasm rim
  for (const endSign of [-1, 1]) {
    const endX = endSign * (spanLen * 0.5 + rimOffset * 0.72);
    for (let k = -1; k <= 1; k++) {
      const angle = k * 0.58;
      const cx = endX + endSign * Math.cos(angle) * (rimOffset * 0.28);
      const cz = Math.sin(angle) * (rimOffset * 0.82);
      const cap = new THREE.BoxGeometry(0.68, 0.68, 0.68, 2, 1, 1);
      cap.rotateY(angle * 0.8 + rnd(seed + 83, k + 2) * 0.35);
      cap.translate(cx, -0.22, cz);
      clampGeometryMaxY(cap, 0.16);
      parts.push(applyWallBoxUVs(paint(cap, k === 0 ? rimAccentP : stoneP, false)));
    }
  }

  return parts;
}

function buildEntranceThresholdJambs(
  openExits: ReadonlyArray<CardinalDir>,
  pal: DeckWallPalette,
  seed: number,
  paintedOut: THREE.BufferGeometry[],
  glowOut: THREE.BufferGeometry[]
): void {
  const stoneP = makeDeckStonePainter(pal, seed + 91);
  const brassP = makeFlatPainter(pal.brass, seed + 97, 0.14, 0.12);
  const lanternP = makeGlowPainter(pal.lanternLow, pal.lanternHigh, 1.4, 2.1);

  for (const dir of openExits) {
    for (const side of [-1, 1]) {
      let lx = 0;
      let lz = 0;
      if (dir === 'N') {
        lx = side * THRESHOLD_JAMB_OFFSET;
        lz = -THRESHOLD_RADIUS;
      } else if (dir === 'S') {
        lx = side * THRESHOLD_JAMB_OFFSET;
        lz = THRESHOLD_RADIUS;
      } else if (dir === 'E') {
        lx = THRESHOLD_RADIUS;
        lz = side * THRESHOLD_JAMB_OFFSET;
      } else {
        lx = -THRESHOLD_RADIUS;
        lz = side * THRESHOLD_JAMB_OFFSET;
      }

      // Post-rotation screen-south camera cutaway: trim front exits to low bollard kerbs!
      const isScreenSouth = isScreenSouthCutawayPosition(lx, lz);
      const postHeight = isScreenSouth ? SCREEN_SOUTH_CUTAWAY_HEIGHT : 1.92;

      const plinth = stoneBlock(1.15, 0.32, 1.15, lx, 0, lz, 0.08 * side, seed + 101 + side);
      paintedOut.push(applyWallBoxUVs(plinth));

      const shaft = new THREE.CylinderGeometry(
        isScreenSouth ? 0.32 : 0.3,
        0.4,
        postHeight,
        8
      );
      shaft.translate(lx, 0.24 + postHeight * 0.5, lz);
      clampGeometryMaxY(shaft, isScreenSouth ? SCREEN_SOUTH_CUTAWAY_HEIGHT + 0.24 : WALL_HEIGHT_MAX);
      paintedOut.push(applyWallBoxUVs(paint(shaft, stoneP)));

      const capY = Math.min(
        isScreenSouth ? SCREEN_SOUTH_CUTAWAY_HEIGHT + 0.18 : WALL_HEIGHT_MAX - 0.14,
        0.24 + postHeight + 0.06
      );
      const cap = new THREE.CylinderGeometry(0.42, 0.34, 0.16, 8);
      cap.translate(lx, capY, lz);
      clampGeometryMaxY(cap, WALL_HEIGHT_MAX);
      paintedOut.push(applyWallBoxUVs(paint(cap, brassP)));

      // Back (screen-north) exit jambs carry warm brass lantern crowns (<= 2.2u)
      if (!isScreenSouth) {
        const orb = new THREE.OctahedronGeometry(0.16, 0);
        orb.translate(lx, Math.min(WALL_HEIGHT_MAX - 0.04, capY + 0.18), lz);
        clampGeometryMaxY(orb, WALL_HEIGHT_MAX);
        glowOut.push(paint(orb, lanternP, false));
      }
    }
  }
}

// ---- Dynamic Gate & Barricade Controllers ---------------------------------------------------

export interface DynamicTopologyWall {
  readonly wallId: string;
  readonly linkedFeatureId: string;
  readonly defaultOpen: boolean;
  readonly materialKind: TopologyWallMaterialKind;
  readonly root: THREE.Group;
  sync: (features: TileFeatureState[] | undefined, elapsed: number) => void;
  dispose: () => void;
}

function buildDynamicWallMesh(
  wall: TopologyWall,
  deckId: DeckThemeId,
  wallMat: THREE.MeshStandardMaterial
): DynamicTopologyWall {
  const pal = DECK_WALL_PALETTES[deckId];
  const seed = hashString(`${deckId}:${wall.id}`);
  const dx = wall.bx - wall.ax;
  const dz = wall.bz - wall.az;
  const spanLen = Math.max(0.5, Math.hypot(dx, dz));
  const midX = (wall.ax + wall.bx) * 0.5;
  const midZ = (wall.az + wall.bz) * 0.5;
  const yaw = Math.atan2(-dz, dx);
  const h = Math.min(WALL_HEIGHT_MAX, Math.max(WALL_HEIGHT_MIN, wall.height || 2.0));

  const root = new THREE.Group();
  root.name = `dynamic_wall_${wall.linkedFeatureId ?? wall.id}`;
  root.position.set(midX, 0, midZ);
  root.rotation.y = yaw;

  const ownedGeos: THREE.BufferGeometry[] = [];
  const metalMat = getWallAccentMetalMaterial();
  const linkedId = wall.linkedFeatureId ?? wall.id;
  const defaultOpen = Boolean(wall.defaultOpen);

  if (linkedId === 'toll_boom') {
    // Striped red-and-cream timber toll boom hinged at the left masonry pier
    const pierX = -spanLen * 0.5 - 0.7;
    const pierParts: THREE.BufferGeometry[] = [
      applyWallBoxUVs(stoneBlock(0.95, 1.35, 0.95, pierX, 0, 0, 0, seed + 1)),
      applyWallBoxUVs(stoneBlock(0.75, 0.9, 0.75, spanLen * 0.5 + 0.7, 0, 0, 0, seed + 2)),
    ];
    const pierGeo = fuseAndDisposeParts(pierParts);
    ownedGeos.push(pierGeo);
    const pierMesh = new THREE.Mesh(pierGeo, wallMat);
    pierMesh.castShadow = true;
    pierMesh.receiveShadow = true;
    root.add(pierMesh);

    const armPivot = new THREE.Group();
    armPivot.position.set(pierX, 1.05, 0);
    const boomLen = spanLen + 1.45;
    const red = C(0xb9382c);
    const cream = C(0xe8e0cc);
    const armBox = new THREE.BoxGeometry(boomLen, 0.24, 0.22, 12, 1, 1);
    armBox.translate(boomLen * 0.5, 0, 0);
    const paintedArm = applyWallBoxUVs(
      paint(
        armBox,
        (x, y, z, _nx, _ny, _nz, out) => {
          const stripe = Math.floor((x + 4) / 0.65) % 2 === 0;
          out.copy(stripe ? red : cream).multiplyScalar(0.84 + noise3(x * 3, y * 3, z * 3, seed) * 0.2);
        },
        false
      )
    );
    const weight = new THREE.SphereGeometry(0.28, 8, 6);
    weight.translate(-0.46, 0, 0);
    const paintedWeight = applyWallBoxUVs(paint(weight, makeFlatPainter(pal.iron, seed + 9, 0.16, 0.1)));
    const armGeo = fuseAndDisposeParts([paintedArm, paintedWeight]);
    ownedGeos.push(armGeo);
    const armMesh = new THREE.Mesh(armGeo, wallMat);
    armMesh.castShadow = true;
    armMesh.receiveShadow = true;
    armPivot.add(armMesh);
    root.add(armPivot);

    // Swings horizontally along the bridge abutment with a jaunty lift (strictly <= 2.0u AABB!)
    let currentOpenT = defaultOpen ? 1 : 0;
    armPivot.rotation.y = currentOpenT * -1.32;
    armPivot.rotation.z = currentOpenT * 0.08;

    return {
      wallId: wall.id,
      linkedFeatureId: linkedId,
      defaultOpen,
      materialKind: wall.materialKind,
      root,
      sync(features) {
        const linked = features?.find((f) => f.linkedWallId === linkedId);
        const isClosed = defaultOpen ? linked?.phase === 'active' : linked?.phase !== 'spent';
        const targetOpenT = isClosed ? 0 : 1;
        currentOpenT += (targetOpenT - currentOpenT) * 0.24;
        armPivot.rotation.y = currentOpenT * -1.32;
        armPivot.rotation.z = currentOpenT * 0.08;
      },
      dispose() {
        for (const g of ownedGeos) g.dispose();
      },
    };
  }

  if (linkedId === 'vault_gate' || wall.materialKind === 'iron_grate') {
    // Retractable wrought-iron portcullis grate framed by low stone jambs
    const jambParts: THREE.BufferGeometry[] = [
      applyWallBoxUVs(stoneBlock(0.9, Math.min(h, 2.05), 0.9, -spanLen * 0.5 - 0.55, 0, 0, 0, seed + 11)),
      applyWallBoxUVs(stoneBlock(0.9, Math.min(h, 2.05), 0.9, spanLen * 0.5 + 0.55, 0, 0, 0, seed + 12)),
    ];
    const jambGeo = fuseAndDisposeParts(jambParts);
    ownedGeos.push(jambGeo);
    const jambMesh = new THREE.Mesh(jambGeo, wallMat);
    jambMesh.castShadow = true;
    jambMesh.receiveShadow = true;
    root.add(jambMesh);

    const grateGeo = fuseAndDisposeParts(buildIronGrateSegmentParts(spanLen, wall.halfWidth, h, pal, seed + 20));
    ownedGeos.push(grateGeo);
    const grateMesh = new THREE.Mesh(grateGeo, metalMat);
    grateMesh.castShadow = true;
    grateMesh.receiveShadow = true;
    root.add(grateMesh);

    let currentY = defaultOpen ? -1.85 : 0;
    grateMesh.position.y = currentY;
    grateMesh.visible = currentY > -1.7;

    return {
      wallId: wall.id,
      linkedFeatureId: linkedId,
      defaultOpen,
      materialKind: wall.materialKind,
      root,
      sync(features) {
        const linked = features?.find((f) => f.linkedWallId === linkedId);
        const isClosed = defaultOpen ? linked?.phase === 'active' : linked?.phase !== 'spent';
        const targetY = isClosed ? 0 : -1.85;
        currentY += (targetY - currentY) * 0.26;
        grateMesh.position.y = currentY;
        grateMesh.visible = currentY > -1.75;
      },
      dispose() {
        for (const g of ownedGeos) g.dispose();
      },
    };
  }

  // Destructible flank barricade (`gauntlet_breach` or generic breach_plug)
  const intactGeo = fuseAndDisposeParts(buildBreachPlugSegmentParts(spanLen, wall.halfWidth, h, pal, seed + 30));
  ownedGeos.push(intactGeo);
  const intactMesh = new THREE.Mesh(intactGeo, wallMat);
  intactMesh.castShadow = true;
  intactMesh.receiveShadow = true;
  root.add(intactMesh);

  // Splintered timber wreckage shown when breached
  const wreckParts: THREE.BufferGeometry[] = [];
  const timberP = makeFlatPainter(pal.timber, seed + 40, 0.24, 0.35);
  for (let i = 0; i < 6; i++) {
    const px = ((i / 5) - 0.5) * (spanLen + 1.4);
    const pz = (rnd(seed + 41, i) - 0.5) * 1.4;
    const plank = new THREE.BoxGeometry(1.15 + rnd(seed + 42, i) * 0.55, 0.12, 0.24);
    plank.rotateY(rnd(seed + 43, i) * Math.PI);
    plank.rotateZ((rnd(seed + 44, i) - 0.5) * 0.24);
    plank.translate(px, 0.08 + i * 0.015, pz);
    wreckParts.push(applyWallBoxUVs(paint(plank, timberP, false)));
  }
  const wreckGeo = fuseAndDisposeParts(wreckParts);
  ownedGeos.push(wreckGeo);
  const wreckMesh = new THREE.Mesh(wreckGeo, wallMat);
  wreckMesh.receiveShadow = true;
  wreckMesh.visible = false;
  root.add(wreckMesh);

  return {
    wallId: wall.id,
    linkedFeatureId: linkedId,
    defaultOpen,
    materialKind: wall.materialKind,
    root,
    sync(features, elapsed) {
      const linked = features?.find((f) => f.linkedWallId === linkedId);
      const broken = Boolean(linked && (linked.phase === 'spent' || linked.hp <= 0));
      intactMesh.visible = !broken;
      wreckMesh.visible = broken;
      if (!broken && linked && linked.maxHp > 0 && linked.hp < linked.maxHp) {
        const dmgFrac = 1 - linked.hp / linked.maxHp;
        intactMesh.rotation.z = Math.sin(elapsed * 18) * 0.025 * dmgFrac;
        intactMesh.position.y = -dmgFrac * 0.12;
      } else {
        intactMesh.rotation.z = 0;
        intactMesh.position.y = 0;
      }
    },
    dispose() {
      for (const g of ownedGeos) g.dispose();
    },
  };
}

// ---- Public Builder Output & Class ----------------------------------------------------------

export interface BuiltTopologyWalls {
  readonly root: THREE.Group;
  readonly compiled: CompiledTileTopology;
  /** Number of merged static batched meshes (strictly 0..2). */
  readonly staticMeshCount: number;
  readonly staticMeshes: readonly THREE.Mesh[];
  readonly dynamicWalls: readonly DynamicTopologyWall[];
  sync: (features: TileFeatureState[] | undefined, elapsed: number) => void;
  dispose: () => void;
}

export class TopologyWallMeshBuilder {
  /**
   * Builds batched painterly PBR interior walls, post-rotation cutaway entrance thresholds,
   * and posable dynamic gates/barricades for a tile with a valid `topologyId`.
   * Returns null for non-topology tiles (e.g. fountains / spine tiles).
   */
  public static buildForTile(
    tile: TileData,
    deckId: DeckThemeId
  ): BuiltTopologyWalls | null {
    const compiled = resolveTileCompiledTopology(tile);
    if (!compiled) return null;

    const biome = resolvePlayableBiome(tile.biome);
    const bias = DECK_TOPOLOGY_BIAS[deckId];
    const pal = DECK_WALL_PALETTES[deckId];
    const wallMat = getDeckTopologyWallMaterial(deckId, biome);

    const root = new THREE.Group();
    root.name = `topology_walls_${compiled.templateId}`;

    const staticPaintedParts: THREE.BufferGeometry[] = [];
    const staticGlowParts: THREE.BufferGeometry[] = [];
    const dynamicWalls: DynamicTopologyWall[] = [];
    const ownedGeos: THREE.BufferGeometry[] = [];

    const wallMatrix = new THREE.Matrix4();

    for (const wall of compiled.walls) {
      // Depressed chasm pits are carved into terrain vertices by EdgeBlendingSolver;
      // frame each pit lip with low deck-native coping kerbs (<= 0.18u) in the same static batch.
      if (wall.materialKind === 'chasm_pit') {
        const dx = wall.bx - wall.ax;
        const dz = wall.bz - wall.az;
        const spanLen = Math.max(0.4, Math.hypot(dx, dz));
        const midX = (wall.ax + wall.bx) * 0.5;
        const midZ = (wall.az + wall.bz) * 0.5;
        const yaw = Math.atan2(-dz, dx);
        const seed = hashString(`${deckId}:${tile.cardId}:chasm:${wall.id}`);
        const rimParts = buildChasmRimSegmentParts(spanLen, wall.halfWidth, deckId, pal, seed);
        wallMatrix.makeRotationY(yaw).setPosition(midX, 0, midZ);
        for (const g of rimParts) {
          g.applyMatrix4(wallMatrix);
          clampGeometryMaxY(g, WALL_HEIGHT_MAX);
          staticPaintedParts.push(g);
        }
        continue;
      }
      if (wall.height <= 0) continue;

      if (wall.linkedFeatureId) {
        const dyn = buildDynamicWallMesh(wall, deckId, wallMat);
        root.add(dyn.root);
        dynamicWalls.push(dyn);
        continue;
      }

      const mappedKind = bias.wallMaterialMap[wall.materialKind] ?? wall.materialKind;
      const dx = wall.bx - wall.ax;
      const dz = wall.bz - wall.az;
      const spanLen = Math.max(0.4, Math.hypot(dx, dz));
      const midX = (wall.ax + wall.bx) * 0.5;
      const midZ = (wall.az + wall.bz) * 0.5;
      const yaw = Math.atan2(-dz, dx);
      const seed = hashString(`${deckId}:${tile.cardId}:${wall.id}`);
      const h = Math.min(WALL_HEIGHT_MAX, Math.max(WALL_HEIGHT_MIN, wall.height));

      let localParts: THREE.BufferGeometry[];
      switch (mappedKind) {
        case 'hedge':
          localParts = buildHedgeSegmentParts(spanLen, wall.halfWidth, h, pal, seed);
          break;
        case 'parapet':
          localParts = buildStoneWallSegmentParts(spanLen, wall.halfWidth, h, pal, seed, true);
          break;
        case 'stanchion':
          localParts = buildStanchionSegmentParts(spanLen, wall.halfWidth, h, pal, seed);
          break;
        case 'iron_grate':
          localParts = buildIronGrateSegmentParts(spanLen, wall.halfWidth, h, pal, seed);
          break;
        case 'breach_plug':
          localParts = buildBreachPlugSegmentParts(spanLen, wall.halfWidth, h, pal, seed);
          break;
        default:
          localParts = buildStoneWallSegmentParts(spanLen, wall.halfWidth, h, pal, seed, false);
          break;
      }

      wallMatrix.makeRotationY(yaw).setPosition(midX, 0, midZ);
      for (const g of localParts) {
        g.applyMatrix4(wallMatrix);
        clampGeometryMaxY(g, WALL_HEIGHT_MAX);
        staticPaintedParts.push(g);
      }
    }

    // Entrance threshold jambs with post-rotation screen-south height-trimming/cutaway
    const thresholdSeed = hashString(`${deckId}:${tile.cardId}:thresholds:${compiled.rotation}`);
    buildEntranceThresholdJambs(
      compiled.openExits,
      pal,
      thresholdSeed,
      staticPaintedParts,
      staticGlowParts
    );

    const staticMeshes: THREE.Mesh[] = [];

    // Batched static mesh #1: All painterly PBR walls & threshold stonework
    if (staticPaintedParts.length > 0) {
      const mergedPainted = fuseAndDisposeParts(staticPaintedParts);
      ownedGeos.push(mergedPainted);
      const mesh = new THREE.Mesh(mergedPainted, wallMat);
      mesh.name = 'topology_walls_static_pbr';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      staticMeshes.push(mesh);
    }

    // Batched static mesh #2: All threshold lantern beacons (optional, <= 2 total static meshes)
    if (staticGlowParts.length > 0) {
      const mergedGlow = fuseAndDisposeParts(staticGlowParts);
      ownedGeos.push(mergedGlow);
      const glowMesh = new THREE.Mesh(mergedGlow, WorldProps.getGlowMaterial());
      glowMesh.name = 'topology_walls_static_glow';
      glowMesh.castShadow = false;
      glowMesh.receiveShadow = false;
      root.add(glowMesh);
      staticMeshes.push(glowMesh);
    }

    return {
      root,
      compiled,
      staticMeshCount: staticMeshes.length,
      staticMeshes,
      dynamicWalls,
      sync(features, elapsed) {
        for (let i = 0; i < dynamicWalls.length; i++) {
          dynamicWalls[i].sync(features, elapsed);
        }
      },
      dispose() {
        for (const g of ownedGeos) g.dispose();
        for (const dyn of dynamicWalls) dyn.dispose();
      },
    };
  }
}
