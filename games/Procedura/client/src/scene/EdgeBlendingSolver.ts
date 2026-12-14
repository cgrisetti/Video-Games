import * as THREE from 'three';
import {
  BiomeType,
  CardinalDir,
  DeckThemeId,
  EdgeFeatureKind,
  TILE_WORLD_SIZE,
  TileData,
  oppositeDir,
} from '../../../shared/protocol';
import {
  type CompiledTileTopology,
  DECK_TOPOLOGY_BIAS,
  TOPOLOGY_CHASM_DEPTH,
  TOPOLOGY_MASK,
  TOPOLOGY_SEAM_SAFE_LIMIT,
  type TopologyZone,
  isLocalPointBlockedByTopology,
  pointToSegmentDistSq,
  sampleTopologyGridMask,
} from '../../../shared/tileTopology';
import {
  FOW_FRAGMENT_APPLY,
  FOW_FRAGMENT_PARS,
  FOW_VERTEX_PARS,
  FOW_VERTEX_PROJECT,
  SHARED_FOW_UNIFORMS,
  deckIdForCard,
  deckPaletteForCard,
  getMatchDeckId,
  groundLayerForBiome,
  groundTintForBiome,
} from '../art/GroundSurfaces';
import { TileAssetPool } from './TileAssetPool';
import { resolveTileCompiledTopology } from './TopologyWallMeshBuilder';
import {
  C,
  Painter,
  PropBatch,
  PropName,
  WorldProps,
  blob,
  disposePropGroup,
  fbm3,
  fuse,
  paint,
  smooth,
  stoneBlock,
} from './WorldProps';

export type NeighborMap = Partial<Record<CardinalDir, TileData>>;

interface EdgeTransitionProfile {
  dir: CardinalDir;
  neighbor: TileData | undefined;
  isConnected: boolean;
  isOpenToFog: boolean;
  localFeature: EdgeFeatureKind;
  neighborFeature: EdgeFeatureKind | null;
}

const HALF_TILE = TILE_WORLD_SIZE / 2; // 32.0 on 64x64 tiles

// ---- Tunables: world dressing -----------------------------------------------------------------
/** Overall size of border trees relative to their sculpt. */
const TREE_SCALE = 1.05;
/** Tries at placing small ground dressing per tile (many are rejected to keep lanes clear). */
const SCATTER_ATTEMPTS_FOREST = 100;
const SCATTER_ATTEMPTS_OTHER = 64;
/** Half-width of the cross-shaped walking lanes kept free of dressing. */
const SCATTER_LANE_HALF_WIDTH = 7.5;

const TINT_PATH_EARTH = new THREE.Color().setRGB(0.78, 0.66, 0.5);
const TINT_PATH_STONE = new THREE.Color().setRGB(0.95, 0.92, 0.86);
const TINT_DRY_WEED = new THREE.Color().setRGB(1.15, 1.0, 0.7);
const TINT_CAVE_WEED = new THREE.Color().setRGB(0.6, 1.0, 1.1);
const TINT_EMBER_ASH = new THREE.Color().setRGB(0.85, 0.68, 0.58);
const TINT_FROST_TUFT = new THREE.Color().setRGB(0.88, 0.96, 1.12);
const TINT_SEA_KELP = new THREE.Color().setRGB(0.62, 1.04, 1.0);
const TINT_SNOW_DRIFT = new THREE.Color().setRGB(1.15, 1.2, 1.28);
const TINT_SOOT_RUBBLE = new THREE.Color().setRGB(0.62, 0.54, 0.52);
const TINT_BARNACLE_STONE = new THREE.Color().setRGB(0.82, 0.94, 0.9);
/** How much worn dirt shows on trails: full on soft ground, just dusty wear on paving. */
const PATH_STRENGTH_SOFT = 1.0;
const PATH_STRENGTH_PAVED = 0.42;
const tmpTint = new THREE.Color();

interface SideCtx {
  batch: PropBatch;
  /** Transform from side-local space into tile space. */
  m: THREE.Matrix4;
  biome: BiomeType;
  deckId: DeckThemeId;
  /** Samples the closed-border terrain ridge height in side-local coords (0 when open). */
  sampleRidgeY: (localX: number, localZ: number) => number;
}

const PASSAGE_CLEAR_HALF = 10.2; // Leaves wide >19-unit natural opening on connected edges
void PASSAGE_CLEAR_HALF;

/**
 * Per-deck abyssal edge wash multiplied toward unrevealed borders so each realm
 * dissolves into its own atmospheric void rather than a single flat violet.
 */
export const ABYSSAL_EDGE_COLORS: Record<DeckThemeId, THREE.Color> = {
  emerald_weald: new THREE.Color().setRGB(0.11, 0.19, 0.14),   // moss-twilight
  ironpeak_delve: new THREE.Color().setRGB(0.24, 0.14, 0.1),   // warm soot-umber
  frostpeak_spire: new THREE.Color().setRGB(0.09, 0.16, 0.28), // deep glacier-navy
  sunken_empire: new THREE.Color().setRGB(0.07, 0.21, 0.22),   // abyssal sea-teal
};

export function getAbyssalEdgeColor(deckId: DeckThemeId): THREE.Color {
  return ABYSSAL_EDGE_COLORS[deckId];
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Signed distance to a TopologyZone (`<= 0` inside, `> 0` outside). Zero allocations. */
function signedDistToTopologyZone(zone: TopologyZone, lx: number, lz: number): number {
  const s = zone.shape;
  if (s.type === 'circle') {
    return Math.hypot(lx - s.x, lz - s.z) - s.radius;
  }
  if (s.type === 'ring') {
    const r = Math.hypot(lx - s.x, lz - s.z);
    return Math.max(s.innerR - r, r - s.outerR);
  }
  return Math.sqrt(pointToSegmentDistSq(lx, lz, s.ax, s.az, s.bx, s.bz)) - s.radius;
}

const CHASM_ABYSS_DECK_COLORS: Record<
  DeckThemeId,
  { deep: number; mist: number; accent: number; mode: number }
> = {
  // Misty briar bog
  emerald_weald: { deep: 0x0a1610, mist: 0x1d422d, accent: 0x6ee79a, mode: 0 },
  // Molten lava magma glow
  ironpeak_delve: { deep: 0x1a0907, mist: 0x5c1808, accent: 0xff8c1a, mode: 1 },
  // Glacial crevasse ice
  frostpeak_spire: { deep: 0x07152b, mist: 0x1c4e7c, accent: 0xa5f3fc, mode: 2 },
  // Flooded turquoise tidewater
  sunken_empire: { deep: 0x041920, mist: 0x0d5c66, accent: 0x2dd4bf, mode: 3 },
};

const CHASM_ABYSS_VERT = /* glsl */ `
varying vec2 vUv;
varying vec2 vWorldXZ;
${FOW_VERTEX_PARS}
void main() {
  vUv = uv;
  vec3 transformed = position;
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  vWorldXZ = wp.xz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  ${FOW_VERTEX_PROJECT}
}
`;

const CHASM_ABYSS_FRAG = /* glsl */ `
uniform float uTime;
uniform float uDeckMode;
uniform vec3 uDeepColor;
uniform vec3 uMistColor;
uniform vec3 uAccentColor;
varying vec2 vUv;
varying vec2 vWorldXZ;
${FOW_FRAGMENT_PARS}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm2(vec2 p) {
  float v = 0.0;
  v += vnoise(p) * 0.56;
  v += vnoise(p * 2.07 + vec2(17.1, 9.3)) * 0.29;
  v += vnoise(p * 4.19 - vec2(5.7, 13.8)) * 0.15;
  return v;
}

void main() {
  vec2 wp = vWorldXZ * 0.19;
  vec3 outgoingLight;

  if (uDeckMode > 0.5 && uDeckMode < 1.5) {
    // Ironpeak Delve: cooled basalt crust plates cracked open by molten lava magma glow
    vec2 flow = wp + vec2(uTime * 0.07, -uTime * 0.05);
    float n1 = fbm2(flow);
    float n2 = fbm2(flow * 1.85 + vec2(n1 * 1.4, -uTime * 0.09));
    float fissure = 1.0 - abs(n2 * 2.0 - 1.0);
    float vein = smoothstep(0.68, 0.94, fissure);
    float core = smoothstep(0.86, 0.98, fissure);
    float pulse = 0.88 + 0.12 * sin(uTime * 2.4 + n1 * 6.2831);
    outgoingLight = mix(uDeepColor, uMistColor, smoothstep(0.32, 0.72, n1) * 0.72);
    outgoingLight = mix(outgoingLight, uAccentColor * (1.15 * pulse), vein * 0.88);
    outgoingLight += vec3(1.0, 0.84, 0.42) * core * (0.65 * pulse);
  } else if (uDeckMode >= 1.5 && uDeckMode < 2.5) {
    // Frostpeak Spire: deep sapphire glacial crevasse with crystalline frost fracture planes
    float facet = vnoise(floor(wp * 2.6) + wp * 0.45);
    float crackA = 1.0 - abs(fbm2(wp * 1.6 + vec2(0.0, uTime * 0.02)) * 2.0 - 1.0);
    float crackB = 1.0 - abs(vnoise(wp * 3.2 - vec2(uTime * 0.015, 0.0)) * 2.0 - 1.0);
    float frostEdge = smoothstep(0.76, 0.96, max(crackA, crackB * 0.92));
    float glint = smoothstep(0.84, 0.98, vnoise(wp * 4.5 + vec2(sin(uTime * 0.7) * 0.3, cos(uTime * 0.5) * 0.3)));
    outgoingLight = mix(uDeepColor, uMistColor, smoothstep(0.18, 0.82, facet * 0.65 + crackA * 0.35));
    outgoingLight = mix(outgoingLight, uAccentColor, frostEdge * 0.68);
    outgoingLight += vec3(0.75, 0.95, 1.0) * glint * 0.32;
  } else if (uDeckMode >= 2.5) {
    // Sunken Empire: flooded turquoise tidewater with dual-layer interference caustics
    vec2 t1 = wp * 1.35 + vec2(uTime * 0.16, uTime * 0.11);
    vec2 t2 = wp * 1.65 + vec2(-uTime * 0.13, uTime * 0.18);
    float w1 = sin(t1.x * 3.1 + fbm2(t1) * 4.0);
    float w2 = sin(t2.y * 3.4 + fbm2(t2) * 4.0);
    float caustic = pow(clamp(0.5 + 0.5 * w1 * w2, 0.0, 1.0), 3.0);
    float swell = fbm2(wp + vec2(uTime * 0.08, -uTime * 0.06));
    outgoingLight = mix(uDeepColor, uMistColor, smoothstep(0.22, 0.78, swell));
    outgoingLight = mix(outgoingLight, uAccentColor, caustic * 0.72 + smoothstep(0.74, 0.92, swell) * 0.25);
  } else {
    // Emerald Weald: swirling misty briar bog with subtle bioluminescent marsh spores
    vec2 drift = wp + vec2(uTime * 0.09, -uTime * 0.06);
    float bog = fbm2(drift);
    float mist = fbm2(wp * 1.75 - vec2(uTime * 0.11, uTime * 0.08));
    float veil = smoothstep(0.36, 0.84, bog * 0.58 + mist * 0.42);
    float spore = smoothstep(0.86, 0.97, vnoise(wp * 4.2 + vec2(0.0, uTime * 0.22)));
    outgoingLight = mix(uDeepColor, uMistColor, veil);
    outgoingLight = mix(outgoingLight, uAccentColor, smoothstep(0.68, 0.92, mist) * 0.36 + spore * 0.52);
  }

  ${FOW_FRAGMENT_APPLY}
  gl_FragColor = vec4(outgoingLight, 0.97);
}
`;

/**
 * Playable flat-floor boundary (`|x|,|z| <= 27.5`). Non-walkable outer border relief
 * rises strictly outside this limit (`distFromEdge < 4.5`) on screen-north (`N`/`E`)
 * closed borders only so `S`/`W` camera sightlines stay 100% unobstructed.
 */
export const CLOSED_BORDER_RELIEF_LIMIT = 27.5;
const CLOSED_BORDER_RELIEF_BAND = HALF_TILE - CLOSED_BORDER_RELIEF_LIMIT; // 4.5u

/** Screen-north edges (`N`/`E`) sit at the back of the 45-degree diamond camera. */
export function isScreenNorthBorderDir(dir: CardinalDir): boolean {
  return dir === 'N' || dir === 'E';
}

/**
 * Shared ridge height function (`y = 0.55..1.0` at the rim tapering over 4.5u)
 * used by both terrain vertex elevation and closed border prop placement so trees,
 * boulders, and pillars sit flush without floating or sinking.
 */
export function computeClosedBorderRidgeY(distFromEdge: number, alongWorld: number): number {
  if (distFromEdge >= CLOSED_BORDER_RELIEF_BAND) return 0;
  const clampedDist = Math.max(0, distFromEdge);
  const ridge = 1 - smoothstep(0.0, CLOSED_BORDER_RELIEF_BAND, clampedDist);
  return ridge * (0.55 + Math.abs(Math.sin(alongWorld * 0.35)) * 0.45);
}

/**
 * Deterministic hash-based PRNG seeded by integer values so both sides of a shared boundary
 * always agree on organic wave offsets and prop placement.
 */
function seededHash(a: number, b: number, c: number): number {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Shared world-space organic wave curve so Tile A and Tile B feather along the exact same
 * sinuous boundary line rather than a straight grid seam.
 */
function worldSeamWave(worldCoord: number): number {
  return Math.sin(worldCoord * 0.19) * 2.6 + Math.cos(worldCoord * 0.41 + 1.1) * 1.25;
}

function worldMottleNoise(wx: number, wz: number): number {
  return (
    Math.sin(wx * 0.14 + wz * 0.09) * 0.45 +
    Math.cos(wx * 0.08 - wz * 0.17) * 0.35 +
    Math.sin((wx + wz) * 0.27) * 0.2
  );
}

/** Distance squared from point (px, pz) to segment (ax, az)-(bx, bz). */
function distSqToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const cx = ax + dx * t;
  const cz = az + dz * t;
  return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
}

/** Samples a quadratic Bezier curve into flat `[x0, z0, x1, z1, ...]` polyline points. */
function appendBezierPathSegments(
  outSegments: number[],
  p0x: number,
  p0z: number,
  p1x: number,
  p1z: number,
  p2x: number,
  p2z: number,
  steps = 8
): void {
  let prevX = p0x;
  let prevZ = p0z;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const x = u * u * p0x + 2 * u * t * p1x + t * t * p2x;
    const z = u * u * p0z + 2 * u * t * p1z + t * t * p2z;
    outSegments.push(prevX, prevZ, x, z);
    prevX = x;
    prevZ = z;
  }
}

/** Builds flat Bezier spur segments toward centrepiece, chest, and non-central focal obstacles. */
function buildTileBezierPathSegments(tile: TileData): number[] {
  const segs: number[] = [];
  const cp = tile.obstacles.find((o) => o.kind === 'centrepiece');
  if (cp && Math.hypot(cp.x, cp.z) > 1.5) {
    // Curve gently clockwise/counter-clockwise around (0,0) into the centrepiece apron
    const perpX = -cp.z * 0.42;
    const perpZ = cp.x * 0.42;
    appendBezierPathSegments(segs, 0, 0, cp.x * 0.5 + perpX, cp.z * 0.5 + perpZ, cp.x, cp.z, 8);
  }
  if (tile.chestId && Math.hypot(tile.chestX, tile.chestZ) > 2.0) {
    const sign = tile.chestX * tile.chestZ >= 0 ? 1 : -1;
    const perpX = -tile.chestZ * 0.35 * sign;
    const perpZ = tile.chestX * 0.35 * sign;
    appendBezierPathSegments(
      segs,
      0,
      0,
      tile.chestX * 0.45 + perpX,
      tile.chestZ * 0.45 + perpZ,
      tile.chestX,
      tile.chestZ,
      8
    );
  }
  const shrine = tile.obstacles.find(
    (o) => o.kind === 'statue' || o.kind === 'signal_beacon' || o.kind === 'brazier'
  );
  if (shrine && Math.hypot(shrine.x, shrine.z) > 3.0 && Math.hypot(shrine.x, shrine.z) < 22) {
    appendBezierPathSegments(
      segs,
      0,
      0,
      shrine.x * 0.55 - shrine.z * 0.25,
      shrine.z * 0.55 + shrine.x * 0.25,
      shrine.x,
      shrine.z,
      6
    );
  }
  return segs;
}

function flatPaint(hex: number, seed: number, vary = 0.22, groundShade = 0.25): Painter {
  const base = C(hex);
  return (x, y, z, _nx, ny, _nz, out) => {
    const n = fbm3(x * 2.1 + seed, y * 2.1, z * 2.1, seed);
    out.copy(base).multiplyScalar(1 - vary * 0.5 + n * vary);
    out.multiplyScalar(0.8 + smooth(-0.3, 0.9, ny) * 0.25);
    if (groundShade > 0) out.multiplyScalar(1 - groundShade * (1 - smooth(-2, 0.6, y)));
  };
}

function paintedGeoMesh(parts: THREE.BufferGeometry[], castShadow = true): THREE.Mesh {
  const mesh = new THREE.Mesh(fuse(parts), WorldProps.getPaintedMaterial());
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

function glowGeoMesh(parts: THREE.BufferGeometry[]): THREE.Mesh {
  const mesh = new THREE.Mesh(fuse(parts), WorldProps.getGlowMaterial());
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

export class EdgeBlendingSolver {
  /**
   * Resolves transition metadata for all 4 sides of `tile` given its adjacent `neighbors`.
   */
  public static resolveEdgeProfiles(
    tile: TileData,
    neighbors: NeighborMap
  ): Record<CardinalDir, EdgeTransitionProfile> {
    const dirs: CardinalDir[] = ['N', 'E', 'S', 'W'];
    const result = {} as Record<CardinalDir, EdgeTransitionProfile>;

    for (const dir of dirs) {
      const nb = neighbors[dir];
      const opp = oppositeDir(dir);
      const localHasExit = tile.exits.includes(dir);
      const neighborHasExit = Boolean(nb && nb.exits.includes(opp));
      const isConnected = localHasExit && neighborHasExit;
      const isOpenToFog = localHasExit && !nb;

      result[dir] = {
        dir,
        neighbor: nb,
        isConnected,
        isOpenToFog,
        localFeature: tile.edgeFeatures?.[dir] || this.fallbackFeatureForBiome(tile.biome),
        neighborFeature: nb
          ? nb.edgeFeatures?.[opp] || this.fallbackFeatureForBiome(nb.biome)
          : null,
      };
    }

    return result;
  }

  private static fallbackFeatureForBiome(biome: BiomeType): EdgeFeatureKind {
    switch (biome) {
      case 'whispering_forest':
        return 'forest_canopy';
      case 'mossy_cavern':
        return 'cliff_cave';
      case 'ruined_market':
      case 'sunken_courtyard':
      case 'fountain':
      case 'drawbridge':
      case 'boss_transition':
      case 'zeppelin_zone':
        return 'ruined_colonnade';
      case 'waterfall':
        return 'water_edge';
    }
  }

  /**
   * Builds (or updates in-place) a 32x32 subdivided 64x64 ground geometry with:
   *  - Seamless cross-boundary biome vertex color feathering along a wavy world-space curve
   *  - Organic trail/path shading connecting open passages and Bezier spurs toward centrepieces/chests/shrines
   *  - Per-deck abyssal edge tint falloff along unrevealed borders
   *  - Closed-border ridge elevation (`y = 0.55..1.0`)
   */
  public static applyBlendedTerrainColors(
    geo: THREE.PlaneGeometry,
    tile: TileData,
    neighbors: NeighborMap,
    deckId?: DeckThemeId
  ): void {
    const resolvedDeckId: DeckThemeId =
      deckId ?? deckIdForCard(tile.cardId) ?? getMatchDeckId() ?? WorldProps.getActiveDeckId();
    const abyssColor = ABYSSAL_EDGE_COLORS[resolvedDeckId];

    const pos = geo.attributes.position;
    let colAttr = geo.attributes.color as THREE.BufferAttribute | undefined;
    if (!colAttr) {
      colAttr = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
      geo.setAttribute('color', colAttr);
    }
    let layerAttr = geo.attributes.aLayerW as THREE.BufferAttribute | undefined;
    if (!layerAttr) {
      layerAttr = new THREE.BufferAttribute(new Float32Array(pos.count * 4), 4);
      geo.setAttribute('aLayerW', layerAttr);
    }
    let pathAttr = geo.attributes.aPathW as THREE.BufferAttribute | undefined;
    if (!pathAttr) {
      pathAttr = new THREE.BufferAttribute(new Float32Array(pos.count), 1);
      geo.setAttribute('aPathW', pathAttr);
    }

    const profiles = this.resolveEdgeProfiles(tile, neighbors);
    const baseTint = groundTintForBiome(tile.biome, new THREE.Color()).multiply(
      deckPaletteForCard(tile.cardId, tmpTint)
    );
    const baseLayer = groundLayerForBiome(tile.biome);
    const worldOriginX = tile.gridX * TILE_WORLD_SIZE;
    const worldOriginZ = tile.gridZ * TILE_WORLD_SIZE;

    const nbTints: Partial<Record<CardinalDir, THREE.Color>> = {};
    const nbLayers: Partial<Record<CardinalDir, number>> = {};
    for (const dir of ['N', 'E', 'S', 'W'] as CardinalDir[]) {
      const nb = neighbors[dir];
      if (nb) {
        nbTints[dir] = groundTintForBiome(nb.biome, new THREE.Color()).multiply(
          deckPaletteForCard(nb.cardId, tmpTint)
        );
        nbLayers[dir] = groundLayerForBiome(nb.biome);
      }
    }

    const working = new THREE.Color();
    const layerW = [0, 0, 0, 0];
    const softGround = tile.biome === 'whispering_forest' || tile.biome === 'mossy_cavern';
    const pathStrength = softGround ? PATH_STRENGTH_SOFT : PATH_STRENGTH_PAVED;
    const nbPathStrength: Partial<Record<CardinalDir, number>> = {};
    for (const dir of ['N', 'E', 'S', 'W'] as CardinalDir[]) {
      const nb = neighbors[dir];
      if (nb) {
        nbPathStrength[dir] =
          nb.biome === 'whispering_forest' || nb.biome === 'mossy_cavern'
            ? PATH_STRENGTH_SOFT
            : PATH_STRENGTH_PAVED;
      }
    }

    const bezierSegs = buildTileBezierPathSegments(tile);
    const compiledTopo = resolveTileCompiledTopology(tile);
    const topoZones = compiledTopo?.zones ?? null;
    const topoChasmWalls = compiledTopo
      ? compiledTopo.walls.filter((w) => w.materialKind === 'chasm_pit')
      : null;

    const FEATHER_DIST = 11.5;
    const edgeChecks: { dir: CardinalDir; distFromEdge: number; alongWorld: number }[] = [
      { dir: 'N', distFromEdge: 0, alongWorld: 0 },
      { dir: 'S', distFromEdge: 0, alongWorld: 0 },
      { dir: 'W', distFromEdge: 0, alongWorld: 0 },
      { dir: 'E', distFromEdge: 0, alongWorld: 0 },
    ];

    const mireTint =
      resolvedDeckId === 'ironpeak_delve'
        ? TINT_SOOT_RUBBLE
        : resolvedDeckId === 'frostpeak_spire'
          ? TINT_FROST_TUFT
          : TINT_CAVE_WEED;

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const wx = worldOriginX + lx;
      const wz = worldOriginZ + lz;

      working.copy(baseTint);
      const mottle = worldMottleNoise(wx, wz) * 0.1;
      layerW[0] = layerW[1] = layerW[2] = layerW[3] = 0;
      layerW[baseLayer] = 1;

      edgeChecks[0].distFromEdge = lz + HALF_TILE;
      edgeChecks[0].alongWorld = wx;
      edgeChecks[1].distFromEdge = HALF_TILE - lz;
      edgeChecks[1].alongWorld = wx;
      edgeChecks[2].distFromEdge = lx + HALF_TILE;
      edgeChecks[2].alongWorld = wz;
      edgeChecks[3].distFromEdge = HALF_TILE - lx;
      edgeChecks[3].alongWorld = wz;

      let minUnrevealedDist = 999;
      let localPathStrength = pathStrength;

      for (const ec of edgeChecks) {
        const nbTint = nbTints[ec.dir];
        const wave = worldSeamWave(ec.alongWorld);
        const organicDist = ec.distFromEdge + wave * 0.45;

        if (nbTint) {
          const t = (1 - smoothstep(0, FEATHER_DIST, Math.max(0, organicDist))) * 0.5;
          if (t > 0.001) {
            working.lerp(nbTint, t);
            localPathStrength += (nbPathStrength[ec.dir]! - localPathStrength) * t;
            const nbLayer = nbLayers[ec.dir]!;
            for (let k = 0; k < 4; k++) {
              layerW[k] += ((k === nbLayer ? 1 : 0) - layerW[k]) * t;
            }
          }
        } else if (ec.distFromEdge < minUnrevealedDist) {
          minUnrevealedDist = ec.distFromEdge;
        }
      }

      working.multiplyScalar(1 + mottle);

      let pathWeight = 0;
      let y = 0;

      if (compiledTopo && topoZones) {
        // Wave B Topology-driven floor storytelling & Hades negative-space chasm carving
        let safeWeight = 0;
        let pocketWeight = 0;
        let mireWeight = 0;
        let slipWeight = 0;
        let minChasmDist = 999;

        for (let zi = 0; zi < topoZones.length; zi++) {
          const zone = topoZones[zi];
          const sd = signedDistToTopologyZone(zone, lx, lz);
          if (zone.kind === 'safe_lane') {
            safeWeight = Math.max(safeWeight, 1 - smoothstep(-0.6, 2.2, sd));
          } else if (zone.kind === 'mob_pocket') {
            pocketWeight = Math.max(pocketWeight, 1 - smoothstep(-0.8, 2.6, sd));
          } else if (zone.kind === 'slow_mire') {
            mireWeight = Math.max(mireWeight, 1 - smoothstep(-0.5, 1.8, sd));
          } else if (zone.kind === 'slipstream_cw') {
            slipWeight = Math.max(slipWeight, 1 - smoothstep(-0.4, 1.8, sd));
          } else if (zone.kind === 'chasm_pit') {
            if (sd < minChasmDist) minChasmDist = sd;
          }
        }

        if (topoChasmWalls) {
          for (let wi = 0; wi < topoChasmWalls.length; wi++) {
            const w = topoChasmWalls[wi];
            const sd = Math.sqrt(pointToSegmentDistSq(lx, lz, w.ax, w.az, w.bx, w.bz)) - w.halfWidth;
            if (sd < minChasmDist) minChasmDist = sd;
          }
        }

        // Feather open exit aprons smoothly across the perimeter seam so neighbor roads stitch
        const swayX = Math.sin(wz * 0.16) * 1.4;
        const swayZ = Math.cos(wx * 0.16) * 1.4;
        if (tile.exits.includes('N') && lz <= -20) {
          safeWeight = Math.max(safeWeight, 1 - smoothstep(2.6, 6.2, Math.abs(lx - swayX)));
        }
        if (tile.exits.includes('S') && lz >= 20) {
          safeWeight = Math.max(safeWeight, 1 - smoothstep(2.6, 6.2, Math.abs(lx - swayX)));
        }
        if (tile.exits.includes('W') && lx <= -20) {
          safeWeight = Math.max(safeWeight, 1 - smoothstep(2.6, 6.2, Math.abs(lz - swayZ)));
        }
        if (tile.exits.includes('E') && lx >= 20) {
          safeWeight = Math.max(safeWeight, 1 - smoothstep(2.6, 6.2, Math.abs(lz - swayZ)));
        }

        // Safe lane -> crisp bright worn cobble/dirt leading line (aPathW = 1.0 on centerline)
        pathWeight = Math.max(safeWeight, slipWeight * 0.78);
        if (safeWeight > 0.01) {
          working.multiplyScalar(1 + safeWeight * 0.08);
          localPathStrength = Math.max(localPathStrength, safeWeight);
        }

        // Mob pocket -> subtly darkened mossy/cracked stone contrast (~0.84x luma)
        if (pocketWeight > 0.01) {
          working.multiplyScalar(1 - pocketWeight * 0.16);
          pathWeight *= 1 - pocketWeight * 0.65;
        }

        // Slow mire -> boggy darkened turf wash
        if (mireWeight > 0.01) {
          working.lerp(mireTint, mireWeight * 0.28);
          working.multiplyScalar(1 - mireWeight * 0.12);
        }

        // Slipstream rotary track -> subtle warm highlight
        if (slipWeight > 0.01) {
          working.multiplyScalar(1 + slipWeight * 0.05);
        }

        // Chasm pit -> smooth vertex Y depression down to -1.8u (strictly 0 outside |x|,|z| >= 27!)
        const maxAbsCoord = Math.max(Math.abs(lx), Math.abs(lz));
        if (maxAbsCoord < TOPOLOGY_SEAM_SAFE_LIMIT && minChasmDist < 1.8) {
          const seamGuard = 1 - smoothstep(TOPOLOGY_SEAM_SAFE_LIMIT - 2.0, TOPOLOGY_SEAM_SAFE_LIMIT, maxAbsCoord);
          const pitDepthWeight = (1 - smoothstep(-0.35, 1.45, minChasmDist)) * seamGuard;
          y = TOPOLOGY_CHASM_DEPTH * pitDepthWeight;
          working.lerp(abyssColor, pitDepthWeight * 0.78);
          pathWeight *= 1 - pitDepthWeight;
        }

        // Hard lock: keep playable interior strictly flat y <= 0 and keep chasm pits inside |x|,|z| < 27
        if (maxAbsCoord >= TOPOLOGY_SEAM_SAFE_LIMIT) {
          y = 0;
        }
      } else {
        // Legacy organic sinuous worn path along open exits + curved Bezier spurs
        const swayX = Math.sin(wz * 0.16) * 2.1;
        const swayZ = Math.cos(wx * 0.16) * 2.1;
        if (tile.exits.includes('N') && lz <= 2) {
          pathWeight = Math.max(pathWeight, 1 - smoothstep(2.4, 6.6, Math.abs(lx - swayX)));
        }
        if (tile.exits.includes('S') && lz >= -2) {
          pathWeight = Math.max(pathWeight, 1 - smoothstep(2.4, 6.6, Math.abs(lx - swayX)));
        }
        if (tile.exits.includes('W') && lx <= 2) {
          pathWeight = Math.max(pathWeight, 1 - smoothstep(2.4, 6.6, Math.abs(lz - swayZ)));
        }
        if (tile.exits.includes('E') && lx >= -2) {
          pathWeight = Math.max(pathWeight, 1 - smoothstep(2.4, 6.6, Math.abs(lz - swayZ)));
        }
        if (bezierSegs.length >= 4) {
          let minSegDistSq = 9999;
          for (let s = 0; s < bezierSegs.length; s += 4) {
            const dSq = distSqToSegment(
              lx,
              lz,
              bezierSegs[s],
              bezierSegs[s + 1],
              bezierSegs[s + 2],
              bezierSegs[s + 3]
            );
            if (dSq < minSegDistSq) minSegDistSq = dSq;
          }
          const bezierDist = Math.sqrt(minSegDistSq);
          pathWeight = Math.max(pathWeight, (1 - smoothstep(1.4, 4.2, bezierDist)) * 0.85);
        }

        const centerClear = 1 - smoothstep(5.0, 12.0, Math.hypot(lx, lz));
        pathWeight = Math.max(pathWeight, centerClear * 0.7);
        pathWeight *= 0.82 + worldMottleNoise(wx * 2.3, wz * 2.3) * 0.36;
      }

      // Non-walkable outer border relief strictly outside playable bounds (|x|,|z| > 27.5)
      // on screen-north (N/E) closed borders only so S/W camera sightlines and the flat y=0 floor stay unobstructed.
      for (const ec of edgeChecks) {
        if (!isScreenNorthBorderDir(ec.dir)) continue;
        const prof = profiles[ec.dir];
        if (!prof.isConnected && !prof.isOpenToFog && ec.distFromEdge < CLOSED_BORDER_RELIEF_BAND) {
          y = Math.max(y, computeClosedBorderRidgeY(ec.distFromEdge, ec.alongWorld));
        }
      }

      // Per-deck abyssal wash along outer unrevealed border
      if (minUnrevealedDist < 7.5) {
        const edgeShadow = 1 - smoothstep(0, 7.5, minUnrevealedDist);
        working.lerp(abyssColor, edgeShadow * 0.72);
      }

      pos.setY(i, y);

      colAttr.setXYZ(i, working.r, working.g, working.b);
      layerAttr.setXYZW(i, layerW[0], layerW[1], layerW[2], layerW[3]);
      pathAttr.setX(i, Math.max(0, Math.min(1, pathWeight)) * localPathStrength);
    }

    pos.needsUpdate = true;
    colAttr.needsUpdate = true;
    layerAttr.needsUpdate = true;
    pathAttr.needsUpdate = true;
    geo.computeVertexNormals();
  }

  /**
   * Builds all organic border/transition props, chasm cliff skirts, broken bridge stubs,
   * deck-themed frontier markers, and tabletop corner vignettes for `tile`.
   */
  public static buildOrganicEdgeGroup(
    tile: TileData,
    neighbors: NeighborMap,
    deckId?: DeckThemeId
  ): THREE.Group {
    TileAssetPool.ensureInit();
    const resolvedDeckId: DeckThemeId =
      deckId ?? deckIdForCard(tile.cardId) ?? getMatchDeckId() ?? WorldProps.getActiveDeckId();
    const group = new THREE.Group();
    const batch = new PropBatch(deckPaletteForCard(tile.cardId, new THREE.Color()), resolvedDeckId);
    const profiles = this.resolveEdgeProfiles(tile, neighbors);
    const worldOriginX = tile.gridX * TILE_WORLD_SIZE;
    const worldOriginZ = tile.gridZ * TILE_WORLD_SIZE;

    const paintedExtra: THREE.BufferGeometry[] = [];
    const glowExtra: THREE.BufferGeometry[] = [];

    // In side-local space:
    //   x runs along the edge (-HALF_TILE .. +HALF_TILE)
    //   z = 0 is the exact tile seam; +z goes INWARD into this tile; -z goes OUTWARD over chasm
    const sides: {
      dir: CardinalDir;
      rotY: number;
      edgeX: number;
      edgeZ: number;
      alongWorld: (lx: number) => number;
    }[] = [
      { dir: 'N', rotY: 0, edgeX: 0, edgeZ: -HALF_TILE, alongWorld: (lx) => worldOriginX + lx },
      { dir: 'S', rotY: Math.PI, edgeX: 0, edgeZ: HALF_TILE, alongWorld: (lx) => worldOriginX - lx },
      {
        dir: 'E',
        rotY: -Math.PI / 2,
        edgeX: HALF_TILE,
        edgeZ: 0,
        alongWorld: (lx) => worldOriginZ + lx,
      },
      {
        dir: 'W',
        rotY: Math.PI / 2,
        edgeX: -HALF_TILE,
        edgeZ: 0,
        alongWorld: (lx) => worldOriginZ - lx,
      },
    ];

    for (const side of sides) {
      const prof = profiles[side.dir];
      const sideMatrix = new THREE.Matrix4()
        .makeRotationY(side.rotY)
        .setPosition(side.edgeX, 0, side.edgeZ);
      const isClosed = !prof.isConnected && !prof.isOpenToFog;
      const ctx: SideCtx = {
        batch,
        m: sideMatrix,
        biome: tile.biome,
        deckId: resolvedDeckId,
        sampleRidgeY: (lx: number, lz: number) =>
          isClosed && isScreenNorthBorderDir(side.dir)
            ? Math.max(0, computeClosedBorderRidgeY(lz, side.alongWorld(lx)) - 0.05)
            : 0,
      };

      const sideSeed =
        tile.gridX * 73 + tile.gridZ * 151 + side.dir.charCodeAt(0) * 19 + tile.cardNumber * 7;

      if (prof.isConnected && prof.neighbor) {
        this.populateConnectedTransition(ctx, tile, prof, sideSeed);
      } else if (prof.isOpenToFog) {
        this.populateMistFrontierExit(
          ctx,
          tile,
          prof,
          sideSeed,
          sideMatrix,
          paintedExtra,
          glowExtra
        );
      } else {
        this.populateClosedOrganicBorder(ctx, tile, prof, sideSeed);
      }

      // Unbuilt chasm edges get stepped rocky cliff skirts (y = 0 -> -6)
      if (!prof.neighbor) {
        this.appendChasmCliffSkirt(
          sideMatrix,
          resolvedDeckId,
          prof.isOpenToFog,
          sideSeed,
          paintedExtra
        );
      }
    }

    this.scatterGroundDressing(batch, tile, resolvedDeckId);
    this.appendCornerVignettes(tile, resolvedDeckId, paintedExtra, glowExtra);

    group.add(batch.build());
    if (paintedExtra.length > 0) {
      const extraMesh = paintedGeoMesh(paintedExtra);
      extraMesh.name = 'edge_chasm_and_vignettes';
      group.add(extraMesh);
    }
    if (glowExtra.length > 0) {
      const extraGlow = glowGeoMesh(glowExtra);
      extraGlow.name = 'edge_markers_glow';
      group.add(extraGlow);
    }
    return group;
  }

  /**
   * Builds a deck-themed sunken abyss / mist / drainage plane at `y = -1.2u` underneath
   * depressed `chasm_pit` zones (Hades negative-space carving). Returns null when the tile
   * has no `chasm_pit` zones or walls.
   */
  public static buildChasmAbyssPlane(
    tile: TileData,
    deckId?: DeckThemeId
  ): {
    mesh: THREE.Mesh;
    update: (elapsed: number) => void;
    dispose: () => void;
  } | null {
    const compiled = resolveTileCompiledTopology(tile);
    if (!compiled) return null;
    const hasChasm =
      compiled.zones.some((z) => z.kind === 'chasm_pit') ||
      compiled.walls.some((w) => w.materialKind === 'chasm_pit');
    if (!hasChasm) return null;

    const resolvedDeckId: DeckThemeId =
      deckId ?? deckIdForCard(tile.cardId) ?? getMatchDeckId() ?? WorldProps.getActiveDeckId();
    const pal = CHASM_ABYSS_DECK_COLORS[resolvedDeckId];

    const geo = new THREE.PlaneGeometry(52, 52, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDeckMode: { value: pal.mode },
        uDeepColor: { value: new THREE.Color(pal.deep) },
        uMistColor: { value: new THREE.Color(pal.mist) },
        uAccentColor: { value: new THREE.Color(pal.accent) },
        uFowTex: SHARED_FOW_UNIFORMS.uFowTex,
        uFowWorldHalf: SHARED_FOW_UNIFORMS.uFowWorldHalf,
        uFowWorldSpan: SHARED_FOW_UNIFORMS.uFowWorldSpan,
      },
      vertexShader: CHASM_ABYSS_VERT,
      fragmentShader: CHASM_ABYSS_FRAG,
      transparent: true,
      depthWrite: true,
    });
    mat.userData.deckId = resolvedDeckId;
    mat.userData.chasmVisualKind = DECK_TOPOLOGY_BIAS[resolvedDeckId].chasmVisualKind;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'topology_chasm_abyss_plane';
    mesh.position.y = -1.2;
    mesh.renderOrder = -1;

    return {
      mesh,
      update(elapsed: number) {
        mat.uniforms.uTime.value = elapsed;
      },
      dispose() {
        geo.dispose();
        mat.dispose();
      },
    };
  }

  /** Frees GPU buffers owned by a group returned from `buildOrganicEdgeGroup`. */
  public static disposeEdgeGroup(group: THREE.Group): void {
    disposePropGroup(group);
    const sharedPainted = WorldProps.getPaintedMaterial();
    const sharedGlow = WorldProps.getGlowMaterial();
    group.traverse((obj) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) return;
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry?.dispose();
      const mat = mesh.material;
      if (Array.isArray(mat)) {
        for (const m of mat) {
          if (m !== sharedPainted && m !== sharedGlow && !m.userData?.sharedMaterial) m.dispose();
        }
      } else if (
        mat &&
        mat !== sharedPainted &&
        mat !== sharedGlow &&
        !mat.userData?.sharedMaterial
      ) {
        mat.dispose();
      }
    });
  }

  /**
   * Connected open passage between two revealed tiles:
   * - Keeps [-10..+10] wide & unobstructed with organic footpath stepping stones
   * - Feathers flanking biome features smoothly across the seam
   */
  private static populateConnectedTransition(
    ctx: SideCtx,
    tile: TileData,
    prof: EdgeTransitionProfile,
    seed: number
  ): void {
    const localBiome = tile.biome;
    const nbBiome = prof.neighbor!.biome;
    const isForestToCave =
      (localBiome === 'whispering_forest' && nbBiome === 'mossy_cavern') ||
      (localBiome === 'mossy_cavern' && nbBiome === 'whispering_forest');
    const isForestToForest =
      localBiome === 'whispering_forest' && nbBiome === 'whispering_forest';
    const isCaveSide =
      localBiome === 'mossy_cavern' ||
      prof.localFeature === 'cliff_cave' ||
      prof.neighborFeature === 'cliff_cave';

    // 1. Stepping flagstones straddling the open passage
    const stoneTint = localBiome === 'whispering_forest' ? TINT_PATH_EARTH : TINT_PATH_STONE;
    for (let i = 0; i < 4; i++) {
      const h1 = seededHash(seed, i, 11);
      const h2 = seededHash(seed, i, 23);
      const px = (h1 - 0.5) * 11.0;
      const pz = 0.6 + h2 * 4.4;
      ctx.batch.add(
        ctx.m,
        'path_stone',
        px,
        0.01,
        pz,
        h1 * Math.PI * 2,
        0.75 + h1 * 0.55,
        0.7,
        0.75 + h2 * 0.55,
        stoneTint
      );
    }

    // 2. Flanking organic transition shoulders
    for (const sign of [-1, 1]) {
      const shoulderPositions = [11.8, 16.8, 22.0, HALF_TILE - 3.0];

      shoulderPositions.forEach((dist, idx) => {
        const h = seededHash(seed, idx * 3 + (sign > 0 ? 1 : 2), 41);
        const x = sign * (dist + (h - 0.5) * 1.4);
        const z = 0.7 + seededHash(seed, idx, sign + 17) * 3.1;

        if (isForestToCave) {
          if (idx === 0) {
            this.addRock(ctx, x, z, 1.05 + h * 0.45, true);
            if (localBiome === 'mossy_cavern') {
              this.addCrystals(ctx, x - sign * 1.3, z + 0.8, 1);
            }
          } else if (idx === 1) {
            if (localBiome === 'whispering_forest') {
              this.addTree(ctx, x, z + 0.6, 0.82 + h * 0.25, true);
              this.addRock(ctx, x - sign * 1.1, z - 0.2, 0.75, true);
            } else {
              this.addSpire(ctx, x, z, 0.95 + h * 0.35);
              this.addTree(ctx, x + sign * 1.2, z + 0.4, 0.68, true);
            }
          } else if (localBiome === 'whispering_forest') {
            this.addTree(ctx, x, z, 1.05 + h * 0.35, h > 0.45);
          } else {
            this.addSpire(ctx, x, z, 1.15 + h * 0.4);
          }
        } else if (isForestToForest) {
          this.addTree(ctx, x, z - 0.35, 1.0 + h * 0.42, idx % 2 === 1);
          if (idx === 0) {
            this.addGrass(ctx, x - sign * 1.6, z + 0.9);
          }
        } else if (isCaveSide) {
          if (idx === 0) {
            this.addSpire(ctx, x, z, 1.15 + h * 0.3);
            this.addCrystals(ctx, x - sign * 1.1, z + 1.0, 1);
          } else {
            this.addRock(ctx, x, z, 1.05 + h * 0.4, true);
          }
        } else if (
          localBiome === 'fountain' ||
          localBiome === 'sunken_courtyard' ||
          localBiome === 'ruined_market'
        ) {
          if (idx === 0) {
            this.addPillar(ctx, x, z + 0.5, 1.05 + h * 0.25, false);
          } else if (nbBiome === 'whispering_forest' && idx >= 2) {
            this.addTree(ctx, x, z, 0.9 + h * 0.3, false);
          } else {
            this.addRuin(ctx, x, z, 0.95 + h * 0.3, h);
          }
        } else {
          this.addTree(ctx, x, z, 0.95 + h * 0.35, idx % 2 === 0);
          if (idx === 0) {
            this.addGrass(ctx, x - sign * 1.5, z + 0.8);
          }
        }
      });
    }
  }

  /**
   * Open frontier exit pointing into unrevealed chasm/mist:
   * - Deck-themed frontier markers (forges/cressets, ice-hooded beacons, verdigris harbour posts, or Weald lanterns)
   * - Broken bridge stubs spanning slightly over the unbuilt chasm edge
   */
  private static populateMistFrontierExit(
    ctx: SideCtx,
    tile: TileData,
    prof: EdgeTransitionProfile,
    seed: number,
    sideMatrix: THREE.Matrix4,
    paintedExtra: THREE.BufferGeometry[],
    glowExtra: THREE.BufferGeometry[]
  ): void {
    this.appendDeckFrontierMarkers(ctx, sideMatrix, paintedExtra, glowExtra);
    this.appendBrokenBridgeStubs(sideMatrix, ctx.deckId, seed, paintedExtra);

    for (const sign of [-1, 1]) {
      const slots = [12.8, 17.6, 22.8, HALF_TILE - 2.6];
      slots.forEach((dist, idx) => {
        const h = seededHash(seed, idx + 31, sign + 9);
        const x = sign * (dist + (h - 0.5) * 1.4);
        const z = 1.2 + seededHash(seed, idx + 7, sign + 3) * 2.8;
        this.addFeatureProp(ctx, prof.localFeature, tile.biome, x, z, 0.95 + h * 0.4, h);
      });
    }
  }

  /**
   * Deck-themed frontier markers flanking open exits into the mist.
   */
  private static appendDeckFrontierMarkers(
    ctx: SideCtx,
    sideMatrix: THREE.Matrix4,
    paintedExtra: THREE.BufferGeometry[],
    glowExtra: THREE.BufferGeometry[]
  ): void {
    if (ctx.deckId === 'emerald_weald') {
      for (const sign of [-1, 1]) {
        ctx.batch.add(ctx.m, 'lantern', sign * 9.8, 0, 2.2, sign > 0 ? Math.PI : 0, 1.15);
      }
      return;
    }

    for (const sign of [-1, 1]) {
      const mx = sign * 9.8;
      const mz = 2.2;
      const localParts: THREE.BufferGeometry[] = [];
      const localGlow: THREE.BufferGeometry[] = [];

      if (ctx.deckId === 'ironpeak_delve') {
        // Forged iron cresset brazier post
        const plinth = new THREE.CylinderGeometry(0.42, 0.54, 0.35, 6);
        plinth.translate(0, 0.175, 0);
        localParts.push(paint(plinth, flatPaint(0x363138, 101)));

        const post = new THREE.CylinderGeometry(0.11, 0.15, 2.1, 6);
        post.translate(0, 1.25, 0);
        localParts.push(paint(post, flatPaint(0x2d2930, 102)));

        const bowl = new THREE.CylinderGeometry(0.45, 0.24, 0.38, 8);
        bowl.translate(0, 2.38, 0);
        localParts.push(paint(bowl, flatPaint(0x8c5228, 103)));

        const flame = new THREE.ConeGeometry(0.24, 0.65, 6);
        flame.translate(0, 2.85, 0);
        localGlow.push(paint(flame, flatPaint(0xff9b28, 104, 0.15, 0), false));
      } else if (ctx.deckId === 'frostpeak_spire') {
        // Ice-hooded alpine beacon post
        const base = new THREE.CylinderGeometry(0.4, 0.5, 0.32, 7);
        base.translate(0, 0.16, 0);
        localParts.push(paint(base, flatPaint(0x64748b, 201)));

        const post = new THREE.CylinderGeometry(0.11, 0.14, 2.35, 6);
        post.translate(0, 1.45, 0);
        localParts.push(paint(post, flatPaint(0x4b3e34, 202)));

        const arm = new THREE.BoxGeometry(0.75, 0.12, 0.14);
        arm.translate(-sign * 0.28, 2.58, 0);
        localParts.push(paint(arm, flatPaint(0x334155, 203)));

        const iceHood = new THREE.ConeGeometry(0.32, 0.34, 6);
        iceHood.translate(-sign * 0.52, 2.42, 0);
        localParts.push(paint(iceHood, flatPaint(0xdbeafe, 204, 0.15, 0)));

        const orb = new THREE.OctahedronGeometry(0.19, 0);
        orb.translate(-sign * 0.52, 2.12, 0);
        localGlow.push(paint(orb, flatPaint(0x7dd3fc, 205, 0.1, 0), false));
      } else {
        // Sunken Empire: verdigris harbour mooring post with sea-teal lantern
        const base = new THREE.CylinderGeometry(0.4, 0.48, 0.34, 8);
        base.translate(0, 0.17, 0);
        localParts.push(paint(base, flatPaint(0x8ea39d, 301)));

        const post = new THREE.CylinderGeometry(0.18, 0.22, 1.95, 8);
        post.translate(0, 1.25, 0);
        localParts.push(paint(post, flatPaint(0x3b9b88, 302)));

        const cap = new THREE.CylinderGeometry(0.28, 0.24, 0.14, 8);
        cap.translate(0, 2.28, 0);
        localParts.push(paint(cap, flatPaint(0xd9a441, 303)));

        const lantern = new THREE.OctahedronGeometry(0.2, 0);
        lantern.translate(0, 2.56, 0);
        localGlow.push(paint(lantern, flatPaint(0x5eead4, 304, 0.1, 0), false));
      }

      const xform = new THREE.Matrix4().makeTranslation(mx, 0, mz).premultiply(sideMatrix);
      for (const g of localParts) {
        g.applyMatrix4(xform);
        paintedExtra.push(g);
      }
      for (const g of localGlow) {
        g.applyMatrix4(xform);
        glowExtra.push(g);
      }
    }
  }

  /**
   * Broken bridge stubs extending outward into an unbuilt chasm from an open exit.
   */
  private static appendBrokenBridgeStubs(
    sideMatrix: THREE.Matrix4,
    deckId: DeckThemeId,
    seed: number,
    paintedExtra: THREE.BufferGeometry[]
  ): void {
    const beamHex =
      deckId === 'ironpeak_delve'
        ? 0x3f2e26
        : deckId === 'frostpeak_spire'
          ? 0x5c4d42
          : deckId === 'sunken_empire'
            ? 0x5f746f
            : 0x6b4c30;
    const stoneHex =
      deckId === 'ironpeak_delve'
        ? 0x332d35
        : deckId === 'frostpeak_spire'
          ? 0x5c6e82
          : deckId === 'sunken_empire'
            ? 0x7e948e
            : 0x686e60;

    // Twin stone bridge piers on the flanks of the open exit
    for (const sign of [-1, 1]) {
      const pier = stoneBlock(1.4, 1.15, 1.5, sign * 7.8, -0.35, 0.2, sign * 0.08, seed + 401);
      pier.applyMatrix4(sideMatrix);
      paintedExtra.push(pier);
    }

    // 4 staggered jagged timber/stone deck planks jutting slightly out into the chasm (-z)
    for (let i = 0; i < 4; i++) {
      const h = seededHash(seed, i, 509);
      const px = -4.2 + i * 2.8 + (h - 0.5) * 0.6;
      const len = 2.0 + h * 1.4;
      const plank = new THREE.BoxGeometry(2.1, 0.24, len);
      plank.rotateY((h - 0.5) * 0.22);
      plank.rotateX(0.08 + h * 0.14);
      plank.translate(px, -0.06, -len * 0.32);
      paint(plank, flatPaint(i % 2 === 0 ? beamHex : stoneHex, seed + i), false);
      plank.applyMatrix4(sideMatrix);
      paintedExtra.push(plank);
    }
  }

  /**
   * Stepped rocky chasm cliff skirts (`y = 0 -> -6`) along unbuilt tile edges.
   */
  private static appendChasmCliffSkirt(
    sideMatrix: THREE.Matrix4,
    deckId: DeckThemeId,
    hasOpenExit: boolean,
    seed: number,
    paintedExtra: THREE.BufferGeometry[]
  ): void {
    const cliffHex =
      deckId === 'ironpeak_delve'
        ? 0x262128
        : deckId === 'frostpeak_spire'
          ? 0x3b4d63
          : deckId === 'sunken_empire'
            ? 0x264242
            : 0x383f34;

    const segments = 8;
    const span = TILE_WORLD_SIZE - 2.0;
    for (let i = 0; i < segments; i++) {
      const x = -span / 2 + ((i + 0.5) / segments) * span;
      // Leave the central doorway clear for open exits so broken bridge stubs read cleanly
      if (hasOpenExit && Math.abs(x) < 6.4) continue;

      const h1 = seededHash(seed, i, 613);
      const h2 = seededHash(seed, i, 617);
      const w = span / segments + 1.1;

      // Upper shelf: y = 0 .. -2.8
      const upper = new THREE.BoxGeometry(w, 2.8, 2.2);
      upper.rotateY((h1 - 0.5) * 0.12);
      upper.translate(x, -1.4, -0.85 - h2 * 0.45);
      paint(upper, flatPaint(cliffHex, seed + i * 3, 0.25, 0.2), false);
      upper.applyMatrix4(sideMatrix);
      paintedExtra.push(upper);

      // Deep stepped lower crag: y = -2.4 .. -6.0
      const lower = new THREE.BoxGeometry(w * 0.9, 3.6, 2.6);
      lower.rotateY((h2 - 0.5) * 0.16);
      lower.translate(x + (h1 - 0.5) * 0.8, -4.2, -1.65 - h1 * 0.7);
      paint(lower, flatPaint(cliffHex, seed + i * 5 + 1, 0.3, 0.35), false);
      lower.applyMatrix4(sideMatrix);
      paintedExtra.push(lower);
    }
  }

  /**
   * Closed impassable perimeter edge: staggered treeline, stepped cliffside, or eroded ruins
   * seated flush on the raised border ridge, plus staggered deck-themed rubble/snowdrifts/barnacles.
   */
  private static populateClosedOrganicBorder(
    ctx: SideCtx,
    tile: TileData,
    prof: EdgeTransitionProfile,
    seed: number
  ): void {
    const count = 14;
    const edgeSpan = HALF_TILE * 2 - 5.6;
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const h1 = seededHash(seed, i, 71);
      const h2 = seededHash(seed, i, 97);
      const x = -edgeSpan / 2 + t * edgeSpan + (h1 - 0.5) * 1.6;
      const z = 1.1 + h2 * 2.4;
      const scale = 0.95 + h1 * 0.55;
      this.addFeatureProp(ctx, prof.localFeature, tile.biome, x, z, scale, h2);
    }

    this.addStaggeredEdgeTrim(ctx, prof.localFeature, seed);
  }

  /**
   * Replaces the rigid 28-block straight kerb line with staggered deck-themed rubble,
   * snowdrifts, or barnacle-crusted stones seated along the inner skirt of closed borders.
   */
  private static addStaggeredEdgeTrim(
    ctx: SideCtx,
    feature: EdgeFeatureKind,
    seed: number
  ): void {
    const trimCount = 12;
    const span = HALF_TILE * 2 - 6.4;
    for (let i = 0; i < trimCount; i++) {
      const h1 = seededHash(seed, i, 131);
      const h2 = seededHash(seed, i, 137);
      if (h1 < 0.22) continue;
      const x = -span / 2 + ((i + 0.5) / trimCount) * span + (h2 - 0.5) * 2.1;
      const z = 3.2 + h1 * 2.2;
      const y = ctx.sampleRidgeY(x, z);
      const rot = (h2 - 0.5) * 1.6;

      if (ctx.deckId === 'frostpeak_spire') {
        // Staggered snowdrifts & ice-rimmed boulders
        ctx.batch.add(
          ctx.m,
          h2 < 0.65 ? 'boulder_a' : 'boulder_b',
          x,
          y - 0.08,
          z,
          rot,
          0.65 + h1 * 0.45,
          0.32 + h2 * 0.2,
          0.55 + h1 * 0.4,
          TINT_SNOW_DRIFT
        );
      } else if (ctx.deckId === 'ironpeak_delve') {
        // Staggered soot-charred rubble & basalt chunks
        ctx.batch.add(
          ctx.m,
          h2 < 0.5 ? 'boulder_b' : 'kerb',
          x,
          y - 0.06,
          z,
          rot,
          0.5 + h1 * 0.45,
          0.42 + h2 * 0.35,
          0.5 + h1 * 0.4,
          TINT_SOOT_RUBBLE
        );
      } else if (ctx.deckId === 'sunken_empire') {
        // Staggered barnacled limestone blocks & kelp tufts
        ctx.batch.add(
          ctx.m,
          h2 < 0.55 ? 'boulder_moss_a' : 'kerb',
          x,
          y - 0.06,
          z,
          rot,
          0.55 + h1 * 0.4,
          0.4 + h2 * 0.3,
          0.55 + h1 * 0.4,
          TINT_BARNACLE_STONE
        );
        if (h1 > 0.7) {
          ctx.batch.add(ctx.m, 'grass', x + 0.5, y, z + 0.4, rot, 0.75, 0.75, 0.75, TINT_SEA_KELP);
        }
      } else if (feature === 'ruined_colonnade' || h2 > 0.45) {
        // Emerald Weald: staggered weathered kerb stones & mossy tufts
        ctx.batch.add(
          ctx.m,
          h1 > 0.5 ? 'kerb' : 'boulder_moss_b',
          x,
          y - 0.06,
          z,
          rot,
          0.65 + h1 * 0.4,
          0.5 + h2 * 0.3,
          0.65 + h1 * 0.35,
          tmpTint.setRGB(0.84 + h2 * 0.2, 0.88 + h1 * 0.16, 0.8 + h2 * 0.16)
        );
      }
    }
  }

  private static addFeatureProp(
    ctx: SideCtx,
    feature: EdgeFeatureKind,
    biome: BiomeType,
    x: number,
    z: number,
    scale: number,
    variant: number
  ): void {
    const baseY = ctx.sampleRidgeY(x, z);
    if (
      feature === 'forest_canopy' ||
      (feature === 'open_clearing' && biome === 'whispering_forest')
    ) {
      this.addTree(ctx, x, z, scale, variant > 0.45, baseY);
      if (variant > 0.65) {
        this.addRock(ctx, x + 1.1, z + 0.8, scale * 0.55, true, ctx.sampleRidgeY(x + 1.1, z + 0.8));
      } else if (variant < 0.2) {
        ctx.batch.add(
          ctx.m,
          'mushrooms',
          x + 1.0,
          ctx.sampleRidgeY(x + 1.0, z + 1.3),
          z + 1.3,
          variant * 20,
          1.1 + variant
        );
      }
    } else if (feature === 'cliff_cave') {
      this.addSpire(ctx, x, z, scale * 1.05, baseY);
      if (variant > 0.72) {
        this.addCrystals(ctx, x + 0.8, z + 1.1, 1, ctx.sampleRidgeY(x + 0.8, z + 1.1));
      }
    } else if (feature === 'rocky_outcrop') {
      this.addRock(ctx, x, z, scale * 1.05, biome !== 'mossy_cavern', baseY);
    } else if (feature === 'water_edge') {
      this.addRock(ctx, x, z, scale * 0.95, true, baseY);
      if (variant > 0.55) {
        this.addGrass(ctx, x + 0.6, z + 0.9, ctx.sampleRidgeY(x + 0.6, z + 0.9));
      }
    } else if (feature === 'ruined_colonnade') {
      if (variant > 0.5) {
        this.addPillar(ctx, x, z, scale * 0.92, variant > 0.78, baseY);
      } else {
        this.addRuin(ctx, x, z, scale * 0.95, variant, baseY);
      }
    } else {
      this.addRock(ctx, x, z, scale * 0.8, true, baseY);
      this.addGrass(ctx, x + 0.9, z + 0.8, ctx.sampleRidgeY(x + 0.9, z + 0.8));
    }
  }

  // ---- Prop placement helpers (pick a sculpted variant + tint from the position) -------------
  private static pick(x: number, z: number, salt: number): number {
    return seededHash(Math.round(x * 13), Math.round(z * 17), salt);
  }

  private static addTree(
    ctx: SideCtx,
    x: number,
    z: number,
    scale: number,
    isPine: boolean,
    y = 0
  ): void {
    const h = this.pick(x, z, 3);
    const h2 = this.pick(x, z, 5);
    let name: PropName;

    if (ctx.deckId === 'frostpeak_spire') {
      name = h < 0.5 ? 'pine_a' : 'pine_b';
      tmpTint.setRGB(0.92 + h2 * 0.14, 0.95 + h * 0.12, 1.02 + h2 * 0.14);
    } else if (ctx.deckId === 'ironpeak_delve') {
      if (!isPine && h > 0.62) {
        this.addSpire(ctx, x, z, scale * 0.95, y);
        return;
      }
      name = h < 0.5 ? 'pine_a' : 'pine_b';
      tmpTint.setRGB(0.84 + h2 * 0.22, 0.72 + h * 0.16, 0.72 + h2 * 0.14);
    } else {
      if (isPine) {
        name = h < 0.5 ? 'pine_a' : 'pine_b';
      } else {
        name = h < 0.34 ? 'oak_a' : h < 0.67 ? 'oak_b' : 'oak_c';
      }
      if (!isPine && h2 > 0.9 && ctx.biome === 'whispering_forest' && ctx.deckId === 'emerald_weald') {
        tmpTint.setRGB(1.5, 0.95, 0.5);
      } else {
        tmpTint.setRGB(0.9 + h2 * 0.2, 0.92 + h * 0.14, 0.82 + h2 * 0.2);
      }
    }
    ctx.batch.add(
      ctx.m,
      name,
      x,
      y,
      z,
      h * Math.PI * 2,
      scale * TREE_SCALE,
      scale * TREE_SCALE * (0.92 + h2 * 0.2),
      scale * TREE_SCALE,
      tmpTint
    );
  }

  private static addRock(
    ctx: SideCtx,
    x: number,
    z: number,
    scale: number,
    mossy: boolean,
    y = 0
  ): void {
    const h = this.pick(x, z, 7);
    const name: PropName = mossy
      ? h < 0.5
        ? 'boulder_moss_a'
        : 'boulder_moss_b'
      : h < 0.5
        ? 'boulder_a'
        : 'boulder_b';
    const tone = 0.88 + h * 0.22;
    ctx.batch.add(
      ctx.m,
      name,
      x,
      y,
      z,
      h * Math.PI * 2,
      scale * 1.1,
      scale * (0.9 + h * 0.3),
      scale * 1.1,
      tmpTint.setRGB(tone, tone, tone)
    );
  }

  private static addSpire(ctx: SideCtx, x: number, z: number, scale: number, y = 0): void {
    const h = this.pick(x, z, 9);
    ctx.batch.add(
      ctx.m,
      h < 0.5 ? 'spire_a' : 'spire_b',
      x,
      y,
      z,
      h * Math.PI * 2,
      scale * 1.08,
      scale * (0.95 + h * 0.3),
      scale * 1.08
    );
  }

  private static addCrystals(ctx: SideCtx, x: number, z: number, scale: number, y = 0): void {
    ctx.batch.add(ctx.m, 'crystals', x, y, z, this.pick(x, z, 11) * Math.PI * 2, scale);
  }

  private static addPillar(
    ctx: SideCtx,
    x: number,
    z: number,
    scale: number,
    broken: boolean,
    y = 0
  ): void {
    const h = this.pick(x, z, 13);
    const tone = 0.9 + h * 0.18;
    ctx.batch.add(
      ctx.m,
      broken ? 'pillar_broken' : 'pillar',
      x,
      y,
      z,
      h * 0.5,
      scale,
      scale,
      scale,
      tmpTint.setRGB(tone, tone * 0.99, tone * 0.96)
    );
  }

  private static addRuin(
    ctx: SideCtx,
    x: number,
    z: number,
    scale: number,
    variant: number,
    y = 0
  ): void {
    ctx.batch.add(
      ctx.m,
      variant > 0.27 ? 'ruin_wall_a' : 'ruin_wall_b',
      x,
      y,
      z,
      (variant - 0.5) * 0.6,
      scale
    );
  }

  private static addGrass(ctx: SideCtx, x: number, z: number, y = 0): void {
    for (let i = 0; i < 3; i++) {
      const h = this.pick(x + i, z, 15);
      ctx.batch.add(ctx.m, 'grass', x + (i - 1) * 0.5, y, z + (i % 2) * 0.4, h * 6, 0.85 + h * 0.5);
    }
  }

  /**
   * Pratchett tabletop corner vignettes in quiet off-lane corners of playable biome tiles:
   * crooked distance signposts, frozen tea kettles, abandoned miner helmets, barnacled ledgers.
   */
  private static appendCornerVignettes(
    tile: TileData,
    deckId: DeckThemeId,
    paintedExtra: THREE.BufferGeometry[],
    glowExtra: THREE.BufferGeometry[]
  ): void {
    if (
      tile.biome !== 'whispering_forest' &&
      tile.biome !== 'mossy_cavern' &&
      tile.biome !== 'ruined_market' &&
      tile.biome !== 'sunken_courtyard'
    ) {
      return;
    }

    const corners: [number, number][] = [
      [-21.5, -21.5],
      [21.5, -21.5],
      [-21.5, 21.5],
      [21.5, 21.5],
    ];
    const seed = tile.gridX * 313 + tile.gridZ * 439 + tile.cardNumber * 29;
    const pickCorner = Math.floor(seededHash(seed, 1, 701) * corners.length);
    const [cx, cz] = corners[pickCorner];

    // Skip if crowded by obstacle or chest
    for (const obs of tile.obstacles) {
      if (Math.hypot(obs.x - cx, obs.z - cz) < obs.radius + 2.2) return;
    }
    if (Math.hypot(tile.chestX - cx, tile.chestZ - cz) < 3.5) return;

    const rotY = seededHash(seed, 2, 709) * Math.PI * 2;
    const xform = new THREE.Matrix4()
      .makeRotationY(rotY)
      .setPosition(cx, 0, cz);
    const parts: THREE.BufferGeometry[] = [];
    const glows: THREE.BufferGeometry[] = [];

    if (deckId === 'emerald_weald') {
      // Crooked distance signpost with contradictory arrow boards
      const post = new THREE.CylinderGeometry(0.08, 0.1, 2.2, 6);
      post.rotateZ(0.11);
      post.translate(0, 1.1, 0);
      parts.push(paint(post, flatPaint(0x6b4c30, 801)));

      const b1 = new THREE.BoxGeometry(1.15, 0.24, 0.08);
      b1.rotateZ(-0.14);
      b1.translate(0.32, 1.88, 0.06);
      parts.push(paint(b1, flatPaint(0x9a7347, 802)));

      const b2 = new THREE.BoxGeometry(1.05, 0.22, 0.08);
      b2.rotateY(0.45);
      b2.rotateZ(0.16);
      b2.translate(-0.28, 1.48, -0.06);
      parts.push(paint(b2, flatPaint(0x88633d, 803)));

      const orb = new THREE.OctahedronGeometry(0.11, 0);
      orb.translate(0.78, 1.72, 0.06);
      glows.push(paint(orb, flatPaint(0xfbbf24, 804, 0.1, 0), false));
    } else if (deckId === 'frostpeak_spire') {
      // Frozen tea kettle + tin mug resting beside frost-covered stone
      const rock = blob(0.55, 1.2, 0.35, 1.1, 0.15, 1.8, 811, 8, 5);
      rock.translate(0, 0.16, 0);
      parts.push(paint(rock, flatPaint(0x7c8d9e, 812)));

      const kettle = new THREE.SphereGeometry(0.28, 8, 6);
      kettle.scale(1, 0.85, 1);
      kettle.translate(-0.1, 0.56, 0.05);
      parts.push(paint(kettle, flatPaint(0x475569, 813)));

      const spout = new THREE.ConeGeometry(0.06, 0.26, 6);
      spout.rotateZ(-0.85);
      spout.translate(0.18, 0.62, 0.05);
      parts.push(paint(spout, flatPaint(0x94a3b8, 814)));

      const mug = new THREE.CylinderGeometry(0.11, 0.1, 0.2, 7);
      mug.translate(0.34, 0.44, -0.15);
      parts.push(paint(mug, flatPaint(0xdbeafe, 815)));
    } else if (deckId === 'ironpeak_delve') {
      // Abandoned miner helmet + leaning pickaxe by ore chunk
      const rock = blob(0.52, 1.1, 0.5, 1.0, 0.2, 2.0, 821, 7, 5);
      rock.translate(-0.2, 0.24, -0.1);
      parts.push(paint(rock, flatPaint(0x3a3238, 822)));

      const helm = new THREE.SphereGeometry(0.26, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2);
      helm.translate(0.24, 0.05, 0.22);
      parts.push(paint(helm, flatPaint(0xd49b38, 823)));

      const candle = new THREE.OctahedronGeometry(0.08, 0);
      candle.translate(0.24, 0.34, 0.32);
      glows.push(paint(candle, flatPaint(0xfde047, 824, 0.1, 0), false));

      const shaft = new THREE.CylinderGeometry(0.04, 0.04, 1.35, 6);
      shaft.rotateZ(0.42);
      shaft.translate(-0.18, 0.68, 0.15);
      parts.push(paint(shaft, flatPaint(0x593a24, 825)));
    } else {
      // Sunken Empire: barnacled imperial tax ledger on tilted stone lectern
      const lectern = new THREE.BoxGeometry(0.65, 0.85, 0.55);
      lectern.rotateZ(0.08);
      lectern.translate(0, 0.42, 0);
      parts.push(paint(lectern, flatPaint(0x7c948e, 831)));

      const book = new THREE.BoxGeometry(0.68, 0.1, 0.48);
      book.rotateX(0.28);
      book.translate(0, 0.92, 0.05);
      parts.push(paint(book, flatPaint(0xe2d9be, 832)));

      const barnacle = new THREE.ConeGeometry(0.11, 0.22, 5);
      barnacle.translate(-0.28, 0.55, 0.28);
      parts.push(paint(barnacle, flatPaint(0xdad4be, 833)));

      const seal = new THREE.OctahedronGeometry(0.09, 0);
      seal.translate(0.22, 1.0, 0.16);
      glows.push(paint(seal, flatPaint(0x5eead4, 834, 0.1, 0), false));
    }

    for (const g of parts) {
      g.applyMatrix4(xform);
      paintedExtra.push(g);
    }
    for (const g of glows) {
      g.applyMatrix4(xform);
      glowExtra.push(g);
    }
  }

  /**
   * Tests whether a candidate local scatter point `(x, z)` is clear of safe transit lanes,
   * solid walls, chasm pits, and the tile banner anchor.
   *
   * When `compiledTopo` is present, aligns directly against `TOPOLOGY_MASK.SAFE_LANE`
   * (both the baked 16x16 bitmask grid and exact `safe_lane` zone contours with shoulder margin)
   * instead of the legacy hardcoded center cross.
   */
  public static isGroundDressingPointClearOfLanes(
    compiledTopo: CompiledTileTopology | null,
    x: number,
    z: number,
    bannerX = 0,
    bannerZ = 0
  ): boolean {
    if (Math.hypot(x - bannerX, z - bannerZ) < 3.0) {
      return false;
    }
    if (!compiledTopo) {
      return !(Math.abs(x) < SCATTER_LANE_HALF_WIDTH || Math.abs(z) < SCATTER_LANE_HALF_WIDTH);
    }

    const mask = sampleTopologyGridMask(compiledTopo, x, z);
    if ((mask & (TOPOLOGY_MASK.SAFE_LANE | TOPOLOGY_MASK.MOVE | TOPOLOGY_MASK.CHASM)) !== 0) {
      return false;
    }

    // Exact safe-lane contour clearance (0.85u shoulder margin beyond the safe_lane shape)
    const SAFE_LANE_SHOULDER = 0.85;
    for (let i = 0; i < compiledTopo.zones.length; i++) {
      const zone = compiledTopo.zones[i];
      if (zone.kind !== 'safe_lane') continue;
      const s = zone.shape;
      if (s.type === 'capsule') {
        const r = s.radius + SAFE_LANE_SHOULDER;
        if (pointToSegmentDistSq(x, z, s.ax, s.az, s.bx, s.bz) <= r * r) {
          return false;
        }
      } else if (s.type === 'circle') {
        const r = s.radius + SAFE_LANE_SHOULDER;
        const dx = x - s.x;
        const dz = z - s.z;
        if (dx * dx + dz * dz <= r * r) {
          return false;
        }
      } else {
        const dx = x - s.x;
        const dz = z - s.z;
        const dist = Math.hypot(dx, dz);
        if (dist >= s.innerR - SAFE_LANE_SHOULDER && dist <= s.outerR + SAFE_LANE_SHOULDER) {
          return false;
        }
      }
    }

    if (isLocalPointBlockedByTopology(compiledTopo, x, z, 1.0, TOPOLOGY_MASK.MOVE)) {
      return false;
    }

    return true;
  }

  /**
   * Small non-blocking dressing inside the tile (grass tufts, pebbles, glowing mushrooms).
   * Kept out of compiled `TOPOLOGY_MASK.SAFE_LANE` transit corridors, walls, chasms, and
   * obstacle footprints so heroes and telegraphs stay easy to read.
   */
  private static scatterGroundDressing(batch: PropBatch, tile: TileData, deckId: DeckThemeId): void {
    const biome = tile.biome;
    if (
      biome !== 'whispering_forest' &&
      biome !== 'mossy_cavern' &&
      biome !== 'ruined_market' &&
      biome !== 'sunken_courtyard'
    ) {
      return;
    }
    const compiledTopo = resolveTileCompiledTopology(tile);
    const seed = tile.gridX * 211 + tile.gridZ * 389 + tile.cardNumber * 17;
    const attempts = biome === 'whispering_forest' ? SCATTER_ATTEMPTS_FOREST : SCATTER_ATTEMPTS_OTHER;
    const scatterSpan = TILE_WORLD_SIZE - 14;
    const grassTint =
      deckId === 'ironpeak_delve'
        ? TINT_EMBER_ASH
        : deckId === 'frostpeak_spire'
          ? TINT_FROST_TUFT
          : deckId === 'sunken_empire'
            ? TINT_SEA_KELP
            : biome === 'mossy_cavern'
              ? TINT_CAVE_WEED
              : biome === 'whispering_forest'
                ? undefined
                : TINT_DRY_WEED;

    for (let i = 0; i < attempts; i++) {
      const x = (seededHash(seed, i, 1) - 0.5) * scatterSpan;
      const z = (seededHash(seed, i, 2) - 0.5) * scatterSpan;
      if (!this.isGroundDressingPointClearOfLanes(compiledTopo, x, z, tile.bannerX, tile.bannerZ)) {
        continue;
      }
      let blocked = false;
      for (const obs of tile.obstacles) {
        if (Math.hypot(obs.x - x, obs.z - z) < obs.radius + 0.9) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      if (Math.hypot(tile.chestX - x, tile.chestZ - z) < 4) continue;

      const kind = seededHash(seed, i, 3);
      const size = seededHash(seed, i, 4);
      const rot = kind * 20;
      if (biome === 'whispering_forest') {
        if (kind < 0.72) {
          batch.add(
            null,
            'grass',
            x,
            0,
            z,
            rot,
            0.8 + size * 0.7,
            0.8 + size * 0.7,
            0.8 + size * 0.7,
            grassTint
          );
        } else if (kind < 0.86) {
          batch.add(null, 'mushrooms', x, 0, z, rot, 0.9 + size * 0.8);
        } else {
          batch.add(null, 'boulder_moss_a', x, 0, z, rot, 0.2 + size * 0.14);
        }
      } else if (biome === 'mossy_cavern') {
        if (kind < 0.5) batch.add(null, 'boulder_a', x, 0, z, rot, 0.18 + size * 0.16);
        else if (kind < 0.72) batch.add(null, 'crystals', x, 0, z, rot, 0.55 + size * 0.5);
        else if (kind < 0.86) batch.add(null, 'mushrooms', x, 0, z, rot, 0.8 + size * 0.6);
        else
          batch.add(
            null,
            'grass',
            x,
            0,
            z,
            rot,
            0.6 + size * 0.4,
            0.6 + size * 0.4,
            0.6 + size * 0.4,
            grassTint
          );
      } else {
        if (kind < 0.55)
          batch.add(
            null,
            'grass',
            x,
            0,
            z,
            rot,
            0.6 + size * 0.5,
            0.6 + size * 0.5,
            0.6 + size * 0.5,
            grassTint
          );
        else
          batch.add(
            null,
            'boulder_b',
            x,
            0,
            z,
            rot,
            0.16 + size * 0.14,
            0.16 + size * 0.14,
            0.16 + size * 0.14,
            TINT_PATH_STONE
          );
      }
    }
  }
}
