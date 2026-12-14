/**
 * Single-Source-of-Truth Tile Micro-Topology Schema, 9 Rotatable Templates,
 * Forced-Exit Mist-Bridge Carving, Pre-Baked 16x16 FoW-Aligned Bitmask Grid,
 * Zero-Allocation Runtime Queries, and <2s Draft Card Placecraft Metadata.
 *
 * Locked Council & Spec Constraints:
 * - Combat ground is permanently flat y = 0 (NO walkable elevated_deck zones).
 * - Negative-space chasm_pit walls/zones block MOVE only (allow PROJ & LOS).
 * - All standing interior walls use continuous capsules (halfWidth >= 1.75u, height 1.8-2.2u)
 *   for 45-degree camera safety across all 4 `T` rotations.
 * - Tile perimeter seam safety band: |localX| >= 27 or |localZ| >= 27 stays free of walls/pits.
 * - Mandatory 10u x 6u clear exit aprons at every open N/E/S/W port.
 * - All slow mires reuse canonical CHILL_SLOW_MULT (0.72); slipstreams are positive-only (+20% CW, 1.0x CCW).
 */

import { CHILL_SLOW_MULT } from './balance/combat.js';
import { TILE_SIZE } from './balance/world.js';
import { FOW_CELL_SIZE } from './fow.js';
import {
  type CardinalDir,
  type DeckThemeId,
  type TileCardDefinition,
  type TileLateGameDynamic,
  normalizeRotation,
  rotateExits,
  rotateLocalPoint,
} from './protocol.js';

// ---- Constants & Bitmasks -------------------------------------------------------------------

export const TOPOLOGY_MASK = {
  MOVE: 1 << 0,      // blocks hero/mob movement, swept dashes, knockbacks & summons
  PROJ: 1 << 1,      // blocks projectiles & line-of-sight skills
  LOS: 1 << 2,       // blocks FogOfWarSystem raycasting (LOS_WALL)
  SAFE_LANE: 1 << 3, // lighter road wear + non-aggro safe transit lane
  CHASM: 1 << 4,     // non-walkable depressed -1.8u pit (blocks MOVE only; allows PROJ & LOS)
} as const;

export const TOPOLOGY_TILE_SIZE = TILE_SIZE; // 64
export const TOPOLOGY_TILE_HALF = TILE_SIZE / 2; // 32
export const TOPOLOGY_CELL_SIZE = FOW_CELL_SIZE; // 4.0u -> 1-to-1 with FogOfWarSystem
export const TOPOLOGY_GRID_SIZE = TILE_SIZE / FOW_CELL_SIZE; // 16
export const TOPOLOGY_GRID_CELLS = TOPOLOGY_GRID_SIZE * TOPOLOGY_GRID_SIZE; // 256
export const TOPOLOGY_PLAYABLE_HALF = 26; // -26..+26 interior authoring envelope
export const TOPOLOGY_SEAM_SAFE_LIMIT = 27; // |x| >= 27 or |z| >= 27 stays seam-safe
export const TOPOLOGY_EXIT_APRON_WIDTH = 10; // mandatory 10u-wide clear exit port corridor
export const TOPOLOGY_EXIT_APRON_DEPTH = 6; // 6u deep from tile edge (26..32)
export const TOPOLOGY_WALL_MIN_HALF_WIDTH = 1.75; // >= 3.5u thick continuous capsule walls
export const TOPOLOGY_WALL_MIN_HEIGHT = 1.8;
export const TOPOLOGY_WALL_MAX_HEIGHT = 2.2;
export const TOPOLOGY_CHASM_DEPTH = -1.8; // visual pit depression (non-walkable)
export const TOPOLOGY_BARNEY_INFLATED_RADIUS = 1.02; // Barney 0.72u + 0.30u safety margin
export const TOPOLOGY_SLIPSTREAM_HASTE_MULT = 1.2; // positive-only +20% CW; 1.0x CCW (no custom slow)
export const TOPOLOGY_SLIPSTREAM_DOT_THRESHOLD = 0.35;
/** Periodic tidal flood-surge cycle for Sunken Empire slow_mire zones (strictly CHILL_SLOW_MULT = 0.72). */
export const SUNKEN_TIDE_CYCLE_SEC = 30;
export const SUNKEN_HIGH_TIDE_DURATION_SEC = 15;

/**
 * Returns true during the high-tide half of Sunken Empire's 30s tidal cycle ([15s..30s), [45s..60s), ...).
 * During low tide, tidal-surge slow_mire zones drain dry (1.0x); during high tide they apply canonical CHILL_SLOW_MULT (0.72).
 */
export function isSunkenHighTide(matchElapsedSeconds: number): boolean {
  if (!Number.isFinite(matchElapsedSeconds) || matchElapsedSeconds < 0) return false;
  const phase = matchElapsedSeconds % SUNKEN_TIDE_CYCLE_SEC;
  return phase >= SUNKEN_TIDE_CYCLE_SEC - SUNKEN_HIGH_TIDE_DURATION_SEC;
}

/** Resolves a canonical DeckThemeId from a cardId / archetypeId prefix (or returns undefined for non-deck tiles). */
export function resolveDeckIdFromCardId(cardId?: string | null): DeckThemeId | undefined {
  if (!cardId) return undefined;
  if (cardId.startsWith('emerald_weald')) return 'emerald_weald';
  if (cardId.startsWith('ironpeak_delve')) return 'ironpeak_delve';
  if (cardId.startsWith('frostpeak_spire')) return 'frostpeak_spire';
  if (cardId.startsWith('sunken_empire')) return 'sunken_empire';
  return undefined;
}

export const DECK_TOPOLOGY_MUTATION_IDS: Readonly<Record<DeckThemeId, readonly [string, string]>> = {
  ironpeak_delve: ['ironpeak_workhorse_breach_plugs', 'ironpeak_magma_trough_splits'],
  frostpeak_spire: ['frostpeak_glacial_crevasses', 'frostpeak_ice_lanes_and_gondolas'],
  sunken_empire: ['sunken_tidal_flood_surges', 'sunken_breakable_colonnades'],
  emerald_weald: ['weald_fow_hedge_maze', 'weald_dense_glowcap_brush'],
};

// ---- Schema Types ---------------------------------------------------------------------------

export type TopologyTemplateId =
  | 'split_hedge'
  | 'twin_causeway'
  | 'stanchion_arcade'
  | 'promenade_cloister'
  | 'roundabout_hub'
  | 'hourglass_choke'
  | 'horseshoe_vault'
  | 'switchback_pit'
  | 'ace_sanctum';

export type AceSanctumVariant =
  | 'forward_shop'
  | 'siege_terrace'
  | 'express_runway'
  | 'dual_arch_sanctum';

export type TopologyWallMaterialKind =
  | 'hedge'
  | 'stone_wall'
  | 'chasm_pit'
  | 'parapet'
  | 'iron_grate'
  | 'stanchion'
  | 'breach_plug';

export interface TopologyWall {
  readonly id: string;
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  /** Capsule half-width in world units (always >= 1.75u -> >= 3.5u thick). */
  readonly halfWidth: number;
  /** Visual wall height in world units (1.8-2.2u for standing walls; 0 for depressed chasm_pit). */
  readonly height: number;
  /** Bitmask composed from TOPOLOGY_MASK. */
  readonly mask: number;
  readonly materialKind: TopologyWallMaterialKind;
  /** Optional interactive TileFeature id that toggles this wall (dynamic_gate / destructible_barricade). */
  readonly linkedFeatureId?: string;
  /**
   * When true, a linkedFeatureId wall starts OPEN (non-blocking) until actively closed
   * (e.g., temporary Toll-Boom or Vault Security Grate; automatically kept open in Act 3 Collapse).
   */
  readonly defaultOpen?: boolean;
  /** Automatically stripped when Mist Bridge or starter buffer forces any of these local exits open. */
  readonly stripOnForcedExit?: readonly CardinalDir[];
}

export type TopologyZoneKind =
  | 'safe_lane'
  | 'mob_pocket'
  | 'slow_mire'
  | 'slipstream_cw'
  | 'chasm_pit'
  | 'ice_slide'
  | 'brush_cover';

export type TopologyZoneShape =
  | { readonly type: 'capsule'; readonly ax: number; readonly az: number; readonly bx: number; readonly bz: number; readonly radius: number }
  | { readonly type: 'circle'; readonly x: number; readonly z: number; readonly radius: number }
  | { readonly type: 'ring'; readonly x: number; readonly z: number; readonly innerR: number; readonly outerR: number };

export interface TopologyZone {
  readonly id?: string;
  readonly kind: TopologyZoneKind;
  readonly shape: TopologyZoneShape;
  /** When true on a slow_mire zone (Sunken Empire), slows only during periodic high tide (strictly CHILL_SLOW_MULT = 0.72). */
  readonly tidalSurge?: boolean;
}

export interface TopologyNavNode {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly portalDir?: CardinalDir;
}

export interface TopologyNavEdge {
  readonly a: number;
  readonly b: number;
  readonly cost: number;
  readonly linkedFeatureId?: string;
}

export interface TopologyNavGraph {
  readonly nodes: ReadonlyArray<TopologyNavNode>;
  readonly edges: ReadonlyArray<TopologyNavEdge>;
  /** Guaranteed walkable intra-tile escape point (replaces hardcoded 0,0). */
  readonly safeAnchor: readonly [number, number];
}

export interface AceSanctumSubLayout {
  readonly variant: AceSanctumVariant;
  readonly badge: string;
  readonly label: string;
  readonly defaultExits: ReadonlyArray<CardinalDir>;
  readonly walls: ReadonlyArray<TopologyWall>;
  readonly zones: ReadonlyArray<TopologyZone>;
  readonly navGraph: TopologyNavGraph;
}

export interface TileTopologyTemplate {
  readonly id: TopologyTemplateId;
  readonly badge: string;
  readonly label: string;
  readonly summary: string;
  readonly defaultExits: ReadonlyArray<CardinalDir>;
  readonly walls: ReadonlyArray<TopologyWall>;
  readonly zones: ReadonlyArray<TopologyZone>;
  readonly navGraph: TopologyNavGraph;
  readonly aceVariants?: Readonly<Record<AceSanctumVariant, AceSanctumSubLayout>>;
}

export interface CompiledTileTopology {
  readonly templateId: TopologyTemplateId;
  readonly aceVariant?: AceSanctumVariant;
  readonly deckId?: DeckThemeId;
  readonly deckMutations?: ReadonlyArray<string>;
  readonly rotation: number; // 0..3
  readonly openExits: ReadonlyArray<CardinalDir>;
  readonly walls: ReadonlyArray<TopologyWall>;
  readonly zones: ReadonlyArray<TopologyZone>;
  readonly navGraph: TopologyNavGraph;
  readonly safeAnchor: readonly [number, number];
  /** Pre-baked 16x16 bitmask grid (4.0u cells matching FOW_CELL_SIZE = 4 1-to-1). */
  readonly grid: Uint8Array;
  readonly gridSize: number;
  readonly cellSize: number;
}

export interface DeckTopologyBias {
  readonly deckId: DeckThemeId;
  readonly primaryWallMaterial: TopologyWallMaterialKind;
  readonly chasmVisualKind: 'briar_mire' | 'slag_trough' | 'glacial_crevasse' | 'tidal_basin';
  readonly signatureTrait: string;
  readonly draftFlavorTag: string;
  /** Preferred material remapping when rendering generic walls for this deck. */
  readonly wallMaterialMap: Readonly<Record<TopologyWallMaterialKind, TopologyWallMaterialKind>>;
}

export interface CardPlacecraftSummary {
  readonly topologyId: TopologyTemplateId;
  readonly aceVariant?: AceSanctumVariant;
  readonly topologyBadge: string;
  readonly topologyLabel: string;
  readonly specialSpotBadge: string;
  readonly specialistBadge: string;
  readonly loreTag: string;
  readonly adversarialHint: string;
}

export type TopologyCardLike = Pick<
  TileCardDefinition,
  'id' | 'cardNumber' | 'baseExits' | 'biome' | 'tier' | 'lateGameDynamic'
> & {
  deckId?: DeckThemeId;
  archetypeId?: string;
  cardArchitecture?: string;
  name?: string;
};

// ---- IceFrog Deck Topology Bias (4x4 Deck Identity + Riot Slot Consistency) -----------------

export const DECK_TOPOLOGY_BIAS: Readonly<Record<DeckThemeId, DeckTopologyBias>> = {
  emerald_weald: {
    deckId: 'emerald_weald',
    primaryWallMaterial: 'hedge',
    chasmVisualKind: 'briar_mire',
    signatureTrait: 'FoW Hedge Corridors & Briar Ambush Sightlines',
    draftFlavorTag: 'Weald Hedges',
    wallMaterialMap: {
      hedge: 'hedge',
      stone_wall: 'hedge',
      chasm_pit: 'chasm_pit',
      parapet: 'parapet',
      iron_grate: 'iron_grate',
      stanchion: 'stanchion',
      breach_plug: 'breach_plug',
    },
  },
  ironpeak_delve: {
    deckId: 'ironpeak_delve',
    primaryWallMaterial: 'breach_plug',
    chasmVisualKind: 'slag_trough',
    signatureTrait: 'Destructible Breach Walls & Molten Slag Catwalks',
    draftFlavorTag: 'Forge Breaches',
    wallMaterialMap: {
      hedge: 'breach_plug',
      stone_wall: 'stone_wall',
      chasm_pit: 'chasm_pit',
      parapet: 'parapet',
      iron_grate: 'iron_grate',
      stanchion: 'stanchion',
      breach_plug: 'breach_plug',
    },
  },
  frostpeak_spire: {
    deckId: 'frostpeak_spire',
    primaryWallMaterial: 'parapet',
    chasmVisualKind: 'glacial_crevasse',
    signatureTrait: 'Glacial Chasm Bridges & Alpine Gondola Gaps',
    draftFlavorTag: 'Chasm Bridges',
    wallMaterialMap: {
      hedge: 'parapet',
      stone_wall: 'stone_wall',
      chasm_pit: 'chasm_pit',
      parapet: 'parapet',
      iron_grate: 'iron_grate',
      stanchion: 'parapet',
      breach_plug: 'breach_plug',
    },
  },
  sunken_empire: {
    deckId: 'sunken_empire',
    primaryWallMaterial: 'stanchion',
    chasmVisualKind: 'tidal_basin',
    signatureTrait: 'Flooded Tidal Basins & Marble Queue Stanchions',
    draftFlavorTag: 'Tidal Stanchions',
    wallMaterialMap: {
      hedge: 'stanchion',
      stone_wall: 'stone_wall',
      chasm_pit: 'chasm_pit',
      parapet: 'parapet',
      iron_grate: 'iron_grate',
      stanchion: 'stanchion',
      breach_plug: 'breach_plug',
    },
  },
};

// ---- Helper Builders ------------------------------------------------------------------------

const WALL_SOLID = TOPOLOGY_MASK.MOVE | TOPOLOGY_MASK.PROJ | TOPOLOGY_MASK.LOS;
const WALL_HALF_COVER = TOPOLOGY_MASK.MOVE;
const WALL_CHASM = TOPOLOGY_MASK.MOVE | TOPOLOGY_MASK.CHASM;

const PORTAL_ANCHORS: Readonly<Record<CardinalDir, readonly [number, number]>> = {
  N: [0, -28],
  E: [28, 0],
  S: [0, 28],
  W: [-28, 0],
};

function edgeCost(nodes: ReadonlyArray<TopologyNavNode>, a: number, b: number): number {
  const dx = nodes[a].x - nodes[b].x;
  const dz = nodes[a].z - nodes[b].z;
  return Number(Math.hypot(dx, dz).toFixed(2));
}

function buildNavGraph(
  nodes: ReadonlyArray<TopologyNavNode>,
  pairs: ReadonlyArray<readonly [number, number, string?]>,
  safeAnchor: readonly [number, number]
): TopologyNavGraph {
  const edges: TopologyNavEdge[] = pairs.map(([a, b, linkedFeatureId]) => ({
    a,
    b,
    cost: edgeCost(nodes, a, b),
    ...(linkedFeatureId ? { linkedFeatureId } : {}),
  }));
  return { nodes, edges, safeAnchor };
}

// ---- Ace Sanctum 4 Sub-Variants -------------------------------------------------------------

const ACE_SANCTUM_VARIANTS: Readonly<Record<AceSanctumVariant, AceSanctumSubLayout>> = {
  forward_shop: {
    variant: 'forward_shop',
    badge: 'SHOP ACE',
    label: 'Fortified Trade-Yard',
    defaultExits: ['N', 'E', 'W'],
    walls: [
      {
        id: 'shop_wing_sw',
        ax: -10.5,
        az: 8.5,
        bx: -10.5,
        bz: 15.5,
        halfWidth: 1.85,
        height: 1.9,
        mask: WALL_HALF_COVER,
        materialKind: 'stanchion',
      },
      {
        id: 'shop_wing_se',
        ax: 10.5,
        az: 8.5,
        bx: 10.5,
        bz: 15.5,
        halfWidth: 1.85,
        height: 1.9,
        mask: WALL_HALF_COVER,
        materialKind: 'stanchion',
      },
      {
        id: 'shop_back_wall',
        ax: -6.5,
        az: 18.5,
        bx: 6.5,
        bz: 18.5,
        halfWidth: 1.85,
        height: 2.1,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['S'],
      },
      {
        id: 'shop_flank_nw',
        ax: -12.5,
        az: -13.5,
        bx: -8.5,
        bz: -13.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['N'],
      },
    ],
    zones: [
      { id: 'shop_safe_ew', kind: 'safe_lane', shape: { type: 'capsule', ax: -24, az: 0, bx: 24, bz: 0, radius: 5.0 } },
      { id: 'shop_safe_n', kind: 'safe_lane', shape: { type: 'capsule', ax: 0, az: -24, bx: 0, bz: 4, radius: 4.8 } },
      { id: 'shop_pocket_sw', kind: 'mob_pocket', shape: { type: 'circle', x: -17.5, z: 16.0, radius: 5.5 } },
      { id: 'shop_pocket_se', kind: 'mob_pocket', shape: { type: 'circle', x: 17.5, z: 16.0, radius: 5.5 } },
    ],
    navGraph: buildNavGraph(
      [
        { id: 'n_port', x: 0, z: -28, portalDir: 'N' },
        { id: 'e_port', x: 28, z: 0, portalDir: 'E' },
        { id: 'w_port', x: -28, z: 0, portalDir: 'W' },
        { id: 'plaza_center', x: 0, z: 0 },
        { id: 'plaza_n', x: 0, z: -13 },
        { id: 'plaza_e', x: 14, z: 0 },
        { id: 'plaza_w', x: -14, z: 0 },
        { id: 'shop_bay', x: 0, z: 11 },
      ],
      [
        [0, 4],
        [4, 3],
        [1, 5],
        [5, 3],
        [2, 6],
        [6, 3],
        [3, 7],
        [4, 5],
        [4, 6],
      ],
      [0, -4]
    ),
  },

  siege_terrace: {
    variant: 'siege_terrace',
    badge: 'SIEGE ACE',
    label: 'Siege Terrace',
    defaultExits: ['N', 'E', 'S', 'W'],
    walls: [
      {
        id: 'siege_parapet_nw',
        ax: -13.5,
        az: -14.5,
        bx: -8.5,
        bz: -14.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['N'],
      },
      {
        id: 'siege_parapet_se',
        ax: 8.5,
        az: 14.5,
        bx: 13.5,
        bz: 14.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['S'],
      },
      {
        id: 'siege_pit_ne',
        ax: 15.5,
        az: -8.5,
        bx: 19.5,
        bz: -8.5,
        halfWidth: 1.9,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
        stripOnForcedExit: ['E'],
      },
      {
        id: 'siege_pit_sw',
        ax: -19.5,
        az: 8.5,
        bx: -15.5,
        bz: 8.5,
        halfWidth: 1.9,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
        stripOnForcedExit: ['W'],
      },
    ],
    zones: [
      { id: 'siege_safe_ns', kind: 'safe_lane', shape: { type: 'capsule', ax: 0, az: -24, bx: 0, bz: 24, radius: 4.8 } },
      { id: 'siege_safe_ew', kind: 'safe_lane', shape: { type: 'capsule', ax: -24, az: 0, bx: 24, bz: 0, radius: 4.8 } },
      { id: 'siege_pit_ne_zone', kind: 'chasm_pit', shape: { type: 'capsule', ax: 15.5, az: -8.5, bx: 19.5, bz: -8.5, radius: 1.9 } },
      { id: 'siege_pit_sw_zone', kind: 'chasm_pit', shape: { type: 'capsule', ax: -19.5, az: 8.5, bx: -15.5, bz: 8.5, radius: 1.9 } },
      { id: 'siege_pocket_ne', kind: 'mob_pocket', shape: { type: 'circle', x: 16.5, z: -16.5, radius: 5.5 } },
      { id: 'siege_pocket_sw', kind: 'mob_pocket', shape: { type: 'circle', x: -16.5, z: 16.5, radius: 5.5 } },
    ],
    navGraph: buildNavGraph(
      [
        { id: 'n_port', x: 0, z: -28, portalDir: 'N' },
        { id: 'e_port', x: 28, z: 0, portalDir: 'E' },
        { id: 's_port', x: 0, z: 28, portalDir: 'S' },
        { id: 'w_port', x: -28, z: 0, portalDir: 'W' },
        { id: 'terrace_hub', x: 0, z: 0 },
        { id: 'ramp_n', x: 0, z: -14 },
        { id: 'ramp_s', x: 0, z: 14 },
        { id: 'ramp_e', x: 14, z: 0 },
        { id: 'ramp_w', x: -14, z: 0 },
      ],
      [
        [0, 5],
        [5, 4],
        [2, 6],
        [6, 4],
        [1, 7],
        [7, 4],
        [3, 8],
        [8, 4],
        [5, 7],
        [6, 8],
      ],
      [0, 0]
    ),
  },

  express_runway: {
    variant: 'express_runway',
    badge: 'RUNWAY ACE',
    label: 'Express Runway',
    defaultExits: ['N', 'E', 'S', 'W'],
    walls: [
      {
        id: 'runway_rail_nw',
        ax: -9.5,
        az: -15.0,
        bx: -9.5,
        bz: -7.5,
        halfWidth: 1.8,
        height: 1.8,
        mask: WALL_HALF_COVER,
        materialKind: 'parapet',
      },
      {
        id: 'runway_rail_ne',
        ax: 9.5,
        az: -15.0,
        bx: 9.5,
        bz: -7.5,
        halfWidth: 1.8,
        height: 1.8,
        mask: WALL_HALF_COVER,
        materialKind: 'parapet',
      },
      {
        id: 'runway_rail_sw',
        ax: -11.5,
        az: 15.5,
        bx: -6.5,
        bz: 15.5,
        halfWidth: 1.8,
        height: 1.9,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['S'],
      },
      {
        id: 'runway_rail_se',
        ax: 6.5,
        az: 15.5,
        bx: 11.5,
        bz: 15.5,
        halfWidth: 1.8,
        height: 1.9,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['S'],
      },
    ],
    zones: [
      { id: 'runway_safe_ns', kind: 'safe_lane', shape: { type: 'capsule', ax: 0, az: -24, bx: 0, bz: 24, radius: 5.2 } },
      { id: 'runway_safe_ew', kind: 'safe_lane', shape: { type: 'capsule', ax: -24, az: 0, bx: 24, bz: 0, radius: 4.8 } },
      { id: 'runway_slipstream', kind: 'slipstream_cw', shape: { type: 'ring', x: 0, z: 0, innerR: 6.0, outerR: 13.5 } },
      { id: 'runway_pocket_nw', kind: 'mob_pocket', shape: { type: 'circle', x: -17.0, z: -15.0, radius: 5.5 } },
      { id: 'runway_pocket_se', kind: 'mob_pocket', shape: { type: 'circle', x: 17.0, z: 15.0, radius: 5.5 } },
    ],
    navGraph: buildNavGraph(
      [
        { id: 'n_port', x: 0, z: -28, portalDir: 'N' },
        { id: 'e_port', x: 28, z: 0, portalDir: 'E' },
        { id: 's_port', x: 0, z: 28, portalDir: 'S' },
        { id: 'w_port', x: -28, z: 0, portalDir: 'W' },
        { id: 'runway_core', x: 0, z: 0 },
        { id: 'track_n', x: 0, z: -14 },
        { id: 'track_s', x: 0, z: 14 },
        { id: 'track_e', x: 15, z: 0 },
        { id: 'track_w', x: -15, z: 0 },
      ],
      [
        [0, 5],
        [5, 4],
        [2, 6],
        [6, 4],
        [1, 7],
        [7, 4],
        [3, 8],
        [8, 4],
        [5, 7],
        [7, 6],
        [6, 8],
        [8, 5],
      ],
      [0, 0]
    ),
  },

  dual_arch_sanctum: {
    variant: 'dual_arch_sanctum',
    badge: 'SANCTUM ACE',
    label: 'Dual-Arch Sanctum',
    defaultExits: ['N', 'E', 'S'],
    walls: [
      {
        id: 'sanctum_west_wall_n',
        ax: -13.5,
        az: -11.5,
        bx: -13.5,
        bz: -5.0,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['W'],
      },
      {
        id: 'sanctum_west_wall_s',
        ax: -13.5,
        az: 5.0,
        bx: -13.5,
        bz: 11.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['W'],
      },
      {
        // Inner sanctuary barriers use half_cover (MOVE only) so Banner Turrets maintain clean LoS (#11 #4)
        id: 'sanctum_north_parapet',
        ax: 5.5,
        az: -13.5,
        bx: 11.5,
        bz: -13.5,
        halfWidth: 1.8,
        height: 1.8,
        mask: WALL_HALF_COVER,
        materialKind: 'parapet',
        stripOnForcedExit: ['N'],
      },
      {
        id: 'sanctum_south_parapet',
        ax: 5.5,
        az: 14.5,
        bx: 11.5,
        bz: 14.5,
        halfWidth: 1.8,
        height: 1.8,
        mask: WALL_HALF_COVER,
        materialKind: 'parapet',
        stripOnForcedExit: ['S'],
      },
    ],
    zones: [
      { id: 'sanctum_safe_ns', kind: 'safe_lane', shape: { type: 'capsule', ax: 0, az: -24, bx: 0, bz: 24, radius: 5.0 } },
      { id: 'sanctum_safe_e', kind: 'safe_lane', shape: { type: 'capsule', ax: 0, az: 0, bx: 24, bz: 0, radius: 4.8 } },
      { id: 'sanctum_pocket_nw', kind: 'mob_pocket', shape: { type: 'circle', x: -18.0, z: -16.0, radius: 5.2 } },
      { id: 'sanctum_pocket_sw', kind: 'mob_pocket', shape: { type: 'circle', x: -18.0, z: 16.0, radius: 5.2 } },
    ],
    navGraph: buildNavGraph(
      [
        { id: 'n_port', x: 0, z: -28, portalDir: 'N' },
        { id: 'e_port', x: 28, z: 0, portalDir: 'E' },
        { id: 's_port', x: 0, z: 28, portalDir: 'S' },
        { id: 'sanctum_heart', x: 0, z: 0 },
        { id: 'arch_n', x: 0, z: -14 },
        { id: 'arch_s', x: 0, z: 14 },
        { id: 'arch_e', x: 15, z: 0 },
        { id: 'chapel_w', x: -17, z: 0 },
      ],
      [
        [0, 4],
        [4, 3],
        [2, 5],
        [5, 3],
        [1, 6],
        [6, 3],
        [3, 7],
        [4, 6],
        [5, 6],
      ],
      [0, 0]
    ),
  },
};

// ---- 9 Core Rotatable Micro-Topology Templates ----------------------------------------------

export const TILE_TOPOLOGY_TEMPLATES: Readonly<Record<TopologyTemplateId, TileTopologyTemplate>> = {
  split_hedge: {
    id: 'split_hedge',
    badge: 'SPLIT HEDGE',
    label: 'Split-Hedge Branch',
    summary: 'Diagonal briar hedge splits a bright safe lane from a shadowed stealth bypass.',
    defaultExits: ['N', 'E', 'S'],
    walls: [
      {
        id: 'hedge_nw_spine',
        ax: -11.0,
        az: -15.5,
        bx: -8.0,
        bz: -5.0,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'hedge',
        stripOnForcedExit: ['W'],
      },
      {
        id: 'hedge_se_counter',
        ax: 8.0,
        az: 5.0,
        bx: 8.5,
        bz: 14.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'hedge',
        stripOnForcedExit: ['E', 'S'],
      },
      {
        id: 'hedge_west_screen',
        ax: -18.5,
        az: -12.5,
        bx: -18.5,
        bz: -6.5,
        halfWidth: 1.8,
        height: 1.9,
        mask: WALL_SOLID,
        materialKind: 'hedge',
        stripOnForcedExit: ['W'],
      },
    ],
    zones: [
      { id: 'split_safe_ns', kind: 'safe_lane', shape: { type: 'capsule', ax: 0, az: -24, bx: 0, bz: 24, radius: 5.0 } },
      { id: 'split_safe_e', kind: 'safe_lane', shape: { type: 'capsule', ax: 0, az: 0, bx: 24, bz: 0, radius: 4.6 } },
      { id: 'split_pocket_sw', kind: 'mob_pocket', shape: { type: 'circle', x: -15.5, z: 9.5, radius: 5.5 } },
      { id: 'split_pocket_ne', kind: 'mob_pocket', shape: { type: 'circle', x: 15.0, z: -10.0, radius: 5.5 } },
    ],
    navGraph: buildNavGraph(
      [
        { id: 'n_port', x: 0, z: -28, portalDir: 'N' },
        { id: 'e_port', x: 28, z: 0, portalDir: 'E' },
        { id: 's_port', x: 0, z: 28, portalDir: 'S' },
        { id: 'lane_mid', x: 0, z: 0 },
        { id: 'lane_n', x: 0, z: -14 },
        { id: 'lane_s', x: 0, z: 14 },
        { id: 'lane_e', x: 15, z: 0 },
        { id: 'bypass_w', x: -14, z: 2 },
      ],
      [
        [0, 4],
        [4, 3],
        [2, 5],
        [5, 3],
        [1, 6],
        [6, 3],
        [3, 7],
        [7, 5],
        [4, 6],
      ],
      [0, 0]
    ),
  },

  twin_causeway: {
    id: 'twin_causeway',
    badge: 'CAUSEWAY',
    label: 'Twin Pinch-Causeway',
    summary: 'Masonry shoulders and a sunken southern hazard basin split fights into twin 6.5u spans.',
    defaultExits: ['N', 'E', 'W'],
    walls: [
      {
        id: 'causeway_north_left',
        ax: -11.0,
        az: -14.5,
        bx: -8.0,
        bz: -7.5,
        halfWidth: 1.9,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['N', 'W'],
      },
      {
        id: 'causeway_north_right',
        ax: 11.0,
        az: -14.5,
        bx: 8.0,
        bz: -7.5,
        halfWidth: 1.9,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['N', 'E'],
      },
      {
        // Depressed -1.8u negative-space basin: blocks MOVE only, preserves PROJ & LOS across the pit
        id: 'causeway_south_pit',
        ax: -7.5,
        az: 11.5,
        bx: 7.5,
        bz: 11.5,
        halfWidth: 2.2,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
      },
    ],
    zones: [
      { id: 'causeway_safe_ew', kind: 'safe_lane', shape: { type: 'capsule', ax: -24, az: 0, bx: 24, bz: 0, radius: 5.0 } },
      { id: 'causeway_safe_n', kind: 'safe_lane', shape: { type: 'capsule', ax: 0, az: -24, bx: 0, bz: 2, radius: 4.5 } },
      { id: 'causeway_pit_zone', kind: 'chasm_pit', shape: { type: 'capsule', ax: -7.5, az: 11.5, bx: 7.5, bz: 11.5, radius: 2.2 } },
      { id: 'causeway_mire_s', kind: 'slow_mire', shape: { type: 'capsule', ax: -6.5, az: 16.5, bx: 6.5, bz: 16.5, radius: 2.4 } },
      { id: 'causeway_pocket_sw', kind: 'mob_pocket', shape: { type: 'circle', x: -17.5, z: 14.0, radius: 5.5 } },
      { id: 'causeway_pocket_se', kind: 'mob_pocket', shape: { type: 'circle', x: 17.5, z: 14.0, radius: 5.5 } },
    ],
    navGraph: buildNavGraph(
      [
        { id: 'n_port', x: 0, z: -28, portalDir: 'N' },
        { id: 'e_port', x: 28, z: 0, portalDir: 'E' },
        { id: 'w_port', x: -28, z: 0, portalDir: 'W' },
        { id: 'hub_mid', x: 0, z: 0 },
        { id: 'pinch_n', x: 0, z: -12 },
        { id: 'span_w', x: -14, z: 10 },
        { id: 'span_e', x: 14, z: 10 },
        { id: 'south_apron', x: 0, z: 21 },
      ],
      [
        [0, 4],
        [4, 3],
        [1, 3],
        [2, 3],
        [2, 5],
        [1, 6],
        [3, 5],
        [3, 6],
        [5, 7],
        [6, 7],
      ],
      [0, -2]
    ),
  },

  stanchion_arcade: {
    id: 'stanchion_arcade',
    badge: 'ARCADE',
    label: 'Stanchion Bazaar Arcade',
    summary: 'Parallel merchant stalls and queue stanchions carve 3 crisp shopfront lanes.',
    defaultExits: ['N', 'E', 'S'],
    walls: [
      {
        id: 'arcade_nw_row',
        ax: -8.5,
        az: -13.0,
        bx: -8.5,
        bz: -5.5,
        halfWidth: 1.8,
        height: 1.9,
        mask: WALL_SOLID,
        materialKind: 'stanchion',
      },
      {
        id: 'arcade_ne_row',
        ax: 8.5,
        az: -13.0,
        bx: 8.5,
        bz: -5.5,
        halfWidth: 1.8,
        height: 1.9,
        mask: WALL_SOLID,
        materialKind: 'stanchion',
      },
      {
        // Half-cover queue rope: blocks MOVE, lets ranged bolts zip across the stall line
        id: 'arcade_sw_rope',
        ax: -13.0,
        az: 10.0,
        bx: -13.0,
        bz: 13.5,
        halfWidth: 1.8,
        height: 1.8,
        mask: WALL_HALF_COVER,
        materialKind: 'stanchion',
      },
      {
        id: 'arcade_se_row',
        ax: 9.5,
        az: 5.5,
        bx: 9.5,
        bz: 12.5,
        halfWidth: 1.8,
        height: 1.9,
        mask: WALL_SOLID,
        materialKind: 'stanchion',
      },
    ],
    zones: [
      { id: 'arcade_safe_ns', kind: 'safe_lane', shape: { type: 'capsule', ax: 0, az: -24, bx: 0, bz: 24, radius: 4.8 } },
      { id: 'arcade_safe_ew', kind: 'safe_lane', shape: { type: 'capsule', ax: -24, az: 0, bx: 24, bz: 0, radius: 4.6 } },
      { id: 'arcade_pocket_nw', kind: 'mob_pocket', shape: { type: 'circle', x: -18.0, z: -17.5, radius: 5.5 } },
      { id: 'arcade_pocket_se', kind: 'mob_pocket', shape: { type: 'circle', x: 18.0, z: 17.5, radius: 5.5 } },
    ],
    navGraph: buildNavGraph(
      [
        { id: 'n_port', x: 0, z: -28, portalDir: 'N' },
        { id: 'e_port', x: 28, z: 0, portalDir: 'E' },
        { id: 's_port', x: 0, z: 28, portalDir: 'S' },
        { id: 'plaza_mid', x: 0, z: 0 },
        { id: 'aisle_n', x: 0, z: -13 },
        { id: 'aisle_s', x: 0, z: 13 },
        { id: 'aisle_e', x: 15, z: 0 },
        { id: 'aisle_w', x: -15, z: 0 },
      ],
      [
        [0, 4],
        [4, 3],
        [2, 5],
        [5, 3],
        [1, 6],
        [6, 3],
        [3, 7],
        [4, 6],
        [5, 6],
        [4, 7],
        [5, 7],
      ],
      [0, 0]
    ),
  },

  promenade_cloister: {
    id: 'promenade_cloister',
    badge: 'CLOISTER',
    label: 'Grand Promenade Cloister',
    summary: 'Inner dueling colonnade with 6.8u arched breaches wrapped by a wide safe perimeter ring.',
    defaultExits: ['N', 'S', 'W'],
    walls: [
      {
        id: 'cloister_nw_wall',
        ax: -11.0,
        az: -13.5,
        bx: -5.2,
        bz: -13.5,
        halfWidth: 1.8,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['N'],
      },
      {
        id: 'cloister_ne_wall',
        ax: 5.2,
        az: -13.5,
        bx: 11.0,
        bz: -13.5,
        halfWidth: 1.8,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['N'],
      },
      {
        id: 'cloister_sw_parapet',
        ax: -11.0,
        az: 13.5,
        bx: -5.2,
        bz: 13.5,
        halfWidth: 1.8,
        height: 1.8,
        mask: WALL_HALF_COVER,
        materialKind: 'parapet',
        stripOnForcedExit: ['S'],
      },
      {
        id: 'cloister_se_parapet',
        ax: 5.2,
        az: 13.5,
        bx: 11.0,
        bz: 13.5,
        halfWidth: 1.8,
        height: 1.8,
        mask: WALL_HALF_COVER,
        materialKind: 'parapet',
        stripOnForcedExit: ['S'],
      },
      {
        id: 'cloister_w_north',
        ax: -13.5,
        az: -10.5,
        bx: -13.5,
        bz: -5.2,
        halfWidth: 1.8,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['W'],
      },
      {
        id: 'cloister_w_south',
        ax: -13.5,
        az: 5.2,
        bx: -13.5,
        bz: 10.5,
        halfWidth: 1.8,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['W'],
      },
      {
        // Recessed -1.8u NW cloister abyss basin: blocks MOVE only, preserves PROJ & LOS
        id: 'cloister_pit_nw',
        ax: -21.0,
        az: -17.5,
        bx: -17.5,
        bz: -21.0,
        halfWidth: 2.0,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
      },
      {
        // Recessed -1.8u SW cloister abyss basin: blocks MOVE only, preserves PROJ & LOS
        id: 'cloister_pit_sw',
        ax: -21.0,
        az: 17.5,
        bx: -17.5,
        bz: 21.0,
        halfWidth: 2.0,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
      },
    ],
    zones: [
      { id: 'cloister_outer_ring', kind: 'safe_lane', shape: { type: 'ring', x: 0, z: 0, innerR: 16.5, outerR: 24.5 } },
      { id: 'cloister_center_ns', kind: 'safe_lane', shape: { type: 'capsule', ax: 0, az: -24, bx: 0, bz: 24, radius: 4.5 } },
      { id: 'cloister_pit_nw_zone', kind: 'chasm_pit', shape: { type: 'capsule', ax: -21.0, az: -17.5, bx: -17.5, bz: -21.0, radius: 2.0 } },
      { id: 'cloister_pit_sw_zone', kind: 'chasm_pit', shape: { type: 'capsule', ax: -21.0, az: 17.5, bx: -17.5, bz: 21.0, radius: 2.0 } },
      { id: 'cloister_pocket_ne', kind: 'mob_pocket', shape: { type: 'circle', x: 16.5, z: -12.0, radius: 5.0 } },
      { id: 'cloister_pocket_se', kind: 'mob_pocket', shape: { type: 'circle', x: 16.5, z: 12.0, radius: 5.0 } },
    ],
    navGraph: buildNavGraph(
      [
        { id: 'n_port', x: 0, z: -28, portalDir: 'N' },
        { id: 's_port', x: 0, z: 28, portalDir: 'S' },
        { id: 'w_port', x: -28, z: 0, portalDir: 'W' },
        { id: 'nave_mid', x: 0, z: 0 },
        { id: 'arch_n', x: 0, z: -13.5 },
        { id: 'arch_s', x: 0, z: 13.5 },
        { id: 'arch_w', x: -13.5, z: 0 },
        { id: 'ring_e', x: 18, z: 0 },
      ],
      [
        [0, 4],
        [4, 3],
        [1, 5],
        [5, 3],
        [2, 6],
        [6, 3],
        [3, 7],
        [4, 7],
        [5, 7],
      ],
      [0, 0]
    ),
  },

  roundabout_hub: {
    id: 'roundabout_hub',
    badge: 'ROUNDABOUT',
    label: 'Weathervane Rotary Hub',
    summary: 'Four staggered pinwheel baffles break straight sightlines around a +20% clockwise slipstream ring.',
    defaultExits: ['N', 'E', 'S', 'W'],
    walls: [
      {
        id: 'rotary_nw',
        ax: -10.5,
        az: -9.5,
        bx: -7.5,
        bz: -13.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
      },
      {
        id: 'rotary_ne',
        ax: 9.5,
        az: -10.5,
        bx: 13.5,
        bz: -7.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
      },
      {
        id: 'rotary_se',
        ax: 14.5,
        az: 7.5,
        bx: 15.5,
        bz: 13.0,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
      },
      {
        id: 'rotary_sw',
        ax: -9.5,
        az: 10.5,
        bx: -6.5,
        bz: 14.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
      },
    ],
    zones: [
      { id: 'rotary_slipstream', kind: 'slipstream_cw', shape: { type: 'ring', x: 0, z: 0, innerR: 7.5, outerR: 16.5 } },
      { id: 'rotary_safe_ns', kind: 'safe_lane', shape: { type: 'capsule', ax: 0, az: -24, bx: 0, bz: 24, radius: 4.8 } },
      { id: 'rotary_safe_ew', kind: 'safe_lane', shape: { type: 'capsule', ax: -24, az: 0, bx: 24, bz: 0, radius: 4.8 } },
      { id: 'rotary_pocket_sw', kind: 'mob_pocket', shape: { type: 'circle', x: -17.5, z: 14.0, radius: 5.0 } },
    ],
    navGraph: buildNavGraph(
      [
        { id: 'n_port', x: 0, z: -28, portalDir: 'N' },
        { id: 'e_port', x: 28, z: 0, portalDir: 'E' },
        { id: 's_port', x: 0, z: 28, portalDir: 'S' },
        { id: 'w_port', x: -28, z: 0, portalDir: 'W' },
        { id: 'rotary_n', x: 0, z: -12 },
        { id: 'rotary_e', x: 12, z: 0 },
        { id: 'rotary_s', x: 0, z: 12 },
        { id: 'rotary_w', x: -12, z: 0 },
        { id: 'rotary_center', x: 0, z: 0 },
      ],
      [
        [0, 4],
        [1, 5],
        [2, 6],
        [3, 7],
        [4, 5],
        [5, 6],
        [6, 7],
        [7, 4],
        [4, 8],
        [5, 8],
        [6, 8],
        [7, 8],
      ],
      [0, -12]
    ),
  },

  hourglass_choke: {
    id: 'hourglass_choke',
    badge: 'CHOKE',
    label: 'Hourglass Bridge Choke',
    summary: 'Twin negative-space chasms pinch N-S traffic onto a 5.0u central bridge with flanking mire verges.',
    defaultExits: ['N', 'S'],
    walls: [
      {
        // Left chasm pit: inner edge x = -2.5, outer edge x = -24.5 (< 27 seam-safe)
        id: 'choke_west_pit',
        ax: -22.0,
        az: 0.0,
        bx: -5.0,
        bz: 0.0,
        halfWidth: 2.5,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
        stripOnForcedExit: ['W'],
      },
      {
        // Right chasm pit: inner edge x = +2.5 -> 5.0u calibrated tight tactical choke!
        id: 'choke_east_pit',
        ax: 5.0,
        az: 0.0,
        bx: 22.0,
        bz: 0.0,
        halfWidth: 2.5,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
        stripOnForcedExit: ['E'],
      },
      {
        id: 'choke_west_buttress',
        ax: -21.5,
        az: -6.5,
        bx: -11.0,
        bz: -5.0,
        halfWidth: 2.0,
        height: 2.1,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['W'],
      },
      {
        id: 'choke_east_buttress',
        ax: 11.0,
        az: 5.0,
        bx: 21.5,
        bz: 6.5,
        halfWidth: 2.0,
        height: 2.1,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['E'],
      },
      {
        // Interactive Toll-Boom across the 5.0u throat (open by default, closes 4s when triggered)
        id: 'choke_toll_boom',
        ax: -2.2,
        az: 0.0,
        bx: 2.2,
        bz: 0.0,
        halfWidth: 1.75,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'iron_grate',
        linkedFeatureId: 'toll_boom',
        defaultOpen: true,
        stripOnForcedExit: ['N', 'S'],
      },
    ],
    zones: [
      { id: 'choke_bridge_lane', kind: 'safe_lane', shape: { type: 'capsule', ax: 0, az: -24, bx: 0, bz: 24, radius: 2.5 } },
      { id: 'choke_west_pit_zone', kind: 'chasm_pit', shape: { type: 'capsule', ax: -22.0, az: 0.0, bx: -5.0, bz: 0.0, radius: 2.5 } },
      { id: 'choke_east_pit_zone', kind: 'chasm_pit', shape: { type: 'capsule', ax: 5.0, az: 0.0, bx: 22.0, bz: 0.0, radius: 2.5 } },
      { id: 'choke_mire_nw', kind: 'slow_mire', shape: { type: 'circle', x: -10.5, z: -11.0, radius: 3.8 } },
      { id: 'choke_mire_se', kind: 'slow_mire', shape: { type: 'circle', x: 10.5, z: 11.0, radius: 3.8 } },
      { id: 'choke_pocket_sw', kind: 'mob_pocket', shape: { type: 'circle', x: -16.5, z: 16.5, radius: 5.5 } },
      { id: 'choke_pocket_ne', kind: 'mob_pocket', shape: { type: 'circle', x: 16.5, z: -16.5, radius: 5.5 } },
    ],
    navGraph: buildNavGraph(
      [
        { id: 'n_port', x: 0, z: -28, portalDir: 'N' },
        { id: 's_port', x: 0, z: 28, portalDir: 'S' },
        { id: 'foyer_n', x: 0, z: -14 },
        { id: 'bridge_n', x: 0, z: -5 },
        { id: 'bridge_mid', x: 0, z: 0 },
        { id: 'bridge_s', x: 0, z: 5 },
        { id: 'foyer_s', x: 0, z: 14 },
      ],
      [
        [0, 2],
        [2, 3],
        [3, 4, 'toll_boom'],
        [4, 5, 'toll_boom'],
        [5, 6],
        [6, 1],
      ],
      [0, -14]
    ),
  },

  horseshoe_vault: {
    id: 'horseshoe_vault',
    badge: 'VAULT',
    label: 'Horseshoe Treasury Vault',
    summary: 'Single 5.6u Blast-Gate throat opening into a 3-alcove Tier III treasure rotunda.',
    defaultExits: ['S'],
    walls: [
      {
        id: 'vault_throat_west',
        ax: -22.5,
        az: 14.5,
        bx: -5.0,
        bz: 14.5,
        halfWidth: 2.2,
        height: 2.1,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['W'],
      },
      {
        id: 'vault_throat_east',
        ax: 5.0,
        az: 14.5,
        bx: 22.5,
        bz: 14.5,
        halfWidth: 2.2,
        height: 2.1,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['E'],
      },
      {
        id: 'vault_alcove_rib_nw',
        ax: -8.5,
        az: -22.5,
        bx: -8.5,
        bz: -13.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['N'],
      },
      {
        id: 'vault_alcove_rib_ne',
        ax: 8.5,
        az: -22.5,
        bx: 8.5,
        bz: -13.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['N'],
      },
      {
        // Dynamic Vault Security Grate: open by default, closes 3.5s on back-wall lever pull, auto-disabled in Act 3 Collapse
        id: 'vault_security_grate',
        ax: -2.4,
        az: 14.5,
        bx: 2.4,
        bz: 14.5,
        halfWidth: 1.8,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'iron_grate',
        linkedFeatureId: 'vault_gate',
        defaultOpen: true,
        stripOnForcedExit: ['S'],
      },
      {
        // Recessed -1.8u SW vault approach moat: blocks MOVE only, preserves PROJ & LOS
        id: 'vault_moat_sw',
        ax: -19.5,
        az: 21.0,
        bx: -10.5,
        bz: 21.0,
        halfWidth: 2.0,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
        stripOnForcedExit: ['S', 'W'],
      },
      {
        // Recessed -1.8u SE vault approach moat: blocks MOVE only, preserves PROJ & LOS
        id: 'vault_moat_se',
        ax: 10.5,
        az: 21.0,
        bx: 19.5,
        bz: 21.0,
        halfWidth: 2.0,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
        stripOnForcedExit: ['S', 'E'],
      },
    ],
    zones: [
      { id: 'vault_entry_lane', kind: 'safe_lane', shape: { type: 'capsule', ax: 0, az: 24, bx: 0, bz: 2, radius: 2.8 } },
      { id: 'vault_moat_sw_zone', kind: 'chasm_pit', shape: { type: 'capsule', ax: -19.5, az: 21.0, bx: -10.5, bz: 21.0, radius: 2.0 } },
      { id: 'vault_moat_se_zone', kind: 'chasm_pit', shape: { type: 'capsule', ax: 10.5, az: 21.0, bx: 19.5, bz: 21.0, radius: 2.0 } },
      { id: 'vault_alcove_nw', kind: 'mob_pocket', shape: { type: 'circle', x: -16.5, z: -15.5, radius: 5.5 } },
      { id: 'vault_alcove_n', kind: 'mob_pocket', shape: { type: 'circle', x: 0.0, z: -17.5, radius: 5.5 } },
      { id: 'vault_alcove_ne', kind: 'mob_pocket', shape: { type: 'circle', x: 16.5, z: -15.5, radius: 5.5 } },
    ],
    navGraph: buildNavGraph(
      [
        { id: 's_port', x: 0, z: 28, portalDir: 'S' },
        { id: 'throat_outer', x: 0, z: 20 },
        { id: 'throat_inner', x: 0, z: 8 },
        { id: 'rotunda_mid', x: 0, z: -2 },
        { id: 'alcove_nw', x: -15, z: -10 },
        { id: 'alcove_n', x: 0, z: -14 },
        { id: 'alcove_ne', x: 15, z: -10 },
      ],
      [
        [0, 1],
        [1, 2, 'vault_gate'],
        [2, 3],
        [3, 4],
        [3, 5],
        [3, 6],
        [4, 2],
        [6, 2],
      ],
      [0, 20]
    ),
  },

  switchback_pit: {
    id: 'switchback_pit',
    badge: 'GAUNTLET',
    label: 'Switchback Proving Pit',
    summary: 'Staggered S-curve baffles and a destructible breach plug frame a 3-spawner XP crucible.',
    defaultExits: ['N', 'E', 'W'],
    walls: [
      {
        id: 'baffle_nw',
        ax: -11.5,
        az: -13.0,
        bx: -7.0,
        bz: -7.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['N', 'W'],
      },
      {
        id: 'baffle_ne',
        ax: 13.5,
        az: -12.5,
        bx: 16.5,
        bz: -6.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['N', 'E'],
      },
      {
        id: 'baffle_sw',
        ax: -11.5,
        az: 6.5,
        bx: -7.0,
        bz: 9.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stone_wall',
        stripOnForcedExit: ['S', 'W'],
      },
      {
        // Destructible 180 HP breach plug: closed by default, smashing opens a fast SE flank lane
        id: 'baffle_se_breach',
        ax: 9.5,
        az: 4.5,
        bx: 14.5,
        bz: 4.5,
        halfWidth: 1.85,
        height: 1.9,
        mask: WALL_SOLID,
        materialKind: 'breach_plug',
        linkedFeatureId: 'gauntlet_breach',
        defaultOpen: false,
        stripOnForcedExit: ['S', 'E'],
      },
      {
        // Recessed -1.8u southern proving-pit chasm trench: blocks MOVE only, preserves PROJ & LOS
        id: 'pit_south_chasm',
        ax: -7.0,
        az: 21.0,
        bx: 7.0,
        bz: 21.0,
        halfWidth: 2.0,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
        stripOnForcedExit: ['S'],
      },
      {
        // Recessed -1.8u NE proving-pit flank chasm: blocks MOVE only, preserves PROJ & LOS
        id: 'pit_ne_chasm',
        ax: 12.5,
        az: -19.5,
        bx: 18.5,
        bz: -19.5,
        halfWidth: 2.0,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
        stripOnForcedExit: ['N', 'E'],
      },
    ],
    zones: [
      { id: 'gauntlet_s_curve', kind: 'safe_lane', shape: { type: 'capsule', ax: -22, az: 0, bx: 22, bz: 0, radius: 4.5 } },
      { id: 'gauntlet_north_stem', kind: 'safe_lane', shape: { type: 'capsule', ax: 0, az: -24, bx: 0, bz: 4, radius: 4.5 } },
      { id: 'pit_south_chasm_zone', kind: 'chasm_pit', shape: { type: 'capsule', ax: -7.0, az: 21.0, bx: 7.0, bz: 21.0, radius: 2.0 } },
      { id: 'pit_ne_chasm_zone', kind: 'chasm_pit', shape: { type: 'capsule', ax: 12.5, az: -19.5, bx: 18.5, bz: -19.5, radius: 2.0 } },
      { id: 'gauntlet_pocket_sw', kind: 'mob_pocket', shape: { type: 'circle', x: -17.0, z: 15.5, radius: 5.5 } },
      { id: 'gauntlet_pocket_se', kind: 'mob_pocket', shape: { type: 'circle', x: 17.0, z: 15.5, radius: 5.5 } },
    ],
    navGraph: buildNavGraph(
      [
        { id: 'n_port', x: 0, z: -28, portalDir: 'N' },
        { id: 'e_port', x: 28, z: 0, portalDir: 'E' },
        { id: 'w_port', x: -28, z: 0, portalDir: 'W' },
        { id: 'pit_center', x: 0, z: 0 },
        { id: 'curve_n', x: 0, z: -13 },
        { id: 'curve_e', x: 12, z: -1 },
        { id: 'curve_w', x: -14, z: -1 },
        { id: 'pit_south', x: 0, z: 13 },
      ],
      [
        [0, 4],
        [4, 3],
        [1, 5],
        [5, 3],
        [2, 6],
        [6, 3],
        [3, 7],
        [4, 5],
        [6, 7],
      ],
      [0, 0]
    ),
  },

  ace_sanctum: {
    id: 'ace_sanctum',
    badge: 'ACE',
    label: 'Ace Landmark Sanctum',
    summary: 'Monumental World-Echo arena with off-axis chapel pockets and clean Banner/Shop sightlines.',
    defaultExits: ACE_SANCTUM_VARIANTS.siege_terrace.defaultExits,
    walls: ACE_SANCTUM_VARIANTS.siege_terrace.walls,
    zones: ACE_SANCTUM_VARIANTS.siege_terrace.zones,
    navGraph: ACE_SANCTUM_VARIANTS.siege_terrace.navGraph,
    aceVariants: ACE_SANCTUM_VARIANTS,
  },
};

export const ALL_TOPOLOGY_TEMPLATE_IDS: ReadonlyArray<TopologyTemplateId> = [
  'split_hedge',
  'twin_causeway',
  'stanchion_arcade',
  'promenade_cloister',
  'roundabout_hub',
  'hourglass_choke',
  'horseshoe_vault',
  'switchback_pit',
  'ace_sanctum',
];

// ---- Zero-Allocation Geometry Helpers -------------------------------------------------------

/** Squared distance from point (px, pz) to line segment (ax, az)-(bx, bz). Zero allocations. */
export function pointToSegmentDistSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 1e-9) {
    return wx * wx + wz * wz;
  }
  let t = (wx * vx + wz * vz) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + t * vx;
  const cz = az + t * vz;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

/**
 * Checks whether two line segments (a1-a2) and (b1-b2) come within `threshold` units of each other.
 * Used at tile compile time for forced-exit corridor carving.
 */
function segmentsWithinDistance(
  ax1: number,
  az1: number,
  ax2: number,
  az2: number,
  bx1: number,
  bz1: number,
  bx2: number,
  bz2: number,
  threshold: number
): boolean {
  const threshSq = threshold * threshold;
  if (
    pointToSegmentDistSq(ax1, az1, bx1, bz1, bx2, bz2) < threshSq ||
    pointToSegmentDistSq(ax2, az2, bx1, bz1, bx2, bz2) < threshSq ||
    pointToSegmentDistSq(bx1, bz1, ax1, az1, ax2, az2) < threshSq ||
    pointToSegmentDistSq(bx2, bz2, ax1, az1, ax2, az2) < threshSq
  ) {
    return true;
  }
  // Check proper segment intersection (distance = 0)
  const d1x = ax2 - ax1;
  const d1z = az2 - az1;
  const d2x = bx2 - bx1;
  const d2z = bz2 - bz1;
  const denom = d1x * d2z - d1z * d2x;
  if (Math.abs(denom) > 1e-9) {
    const qx = bx1 - ax1;
    const qz = bz1 - az1;
    const t = (qx * d2z - qz * d2x) / denom;
    const u = (qx * d1z - qz * d1x) / denom;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true;
  }
  return false;
}

/** True when local point (lx, lz) lies inside a TopologyZone. Zero allocations. */
export function isPointInTopologyZone(zone: TopologyZone, lx: number, lz: number): boolean {
  const s = zone.shape;
  if (s.type === 'circle') {
    const dx = lx - s.x;
    const dz = lz - s.z;
    return dx * dx + dz * dz <= s.radius * s.radius;
  }
  if (s.type === 'ring') {
    const dx = lx - s.x;
    const dz = lz - s.z;
    const dSq = dx * dx + dz * dz;
    return dSq >= s.innerR * s.innerR && dSq <= s.outerR * s.outerR;
  }
  return pointToSegmentDistSq(lx, lz, s.ax, s.az, s.bx, s.bz) <= s.radius * s.radius;
}

/**
 * Fast zero-allocation wall/chasm collision test against a compiled tile topology.
 *
 * - `maskBit`: e.g. `TOPOLOGY_MASK.MOVE`, `TOPOLOGY_MASK.PROJ`, or `TOPOLOGY_MASK.LOS`.
 * - `activeOpenFeatureIds`: set of `linkedFeatureId`s currently OPEN (e.g. broken breach plug).
 * - `activeClosedFeatureIds`: optional set of `linkedFeatureId`s currently CLOSED for `defaultOpen` gates
 *   (e.g. active Toll-Boom or Vault Security Grate; omit or keep empty during Act 3 Collapse).
 */
export function isLocalPointBlockedByTopology(
  compiled: CompiledTileTopology,
  lx: number,
  lz: number,
  r: number,
  maskBit: number,
  activeOpenFeatureIds?: ReadonlySet<string>,
  activeClosedFeatureIds?: ReadonlySet<string>
): boolean {
  const walls = compiled.walls;
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    if ((w.mask & maskBit) === 0) continue;
    if (w.linkedFeatureId) {
      if (w.defaultOpen) {
        // Gate starts open; blocks only when explicitly closed via activeClosedFeatureIds
        if (!activeClosedFeatureIds || !activeClosedFeatureIds.has(w.linkedFeatureId)) continue;
      } else {
        // Barricade starts closed; stops blocking once opened via activeOpenFeatureIds
        if (activeOpenFeatureIds && activeOpenFeatureIds.has(w.linkedFeatureId)) continue;
      }
    }
    const minDist = w.halfWidth + r;
    if (pointToSegmentDistSq(lx, lz, w.ax, w.az, w.bx, w.bz) < minDist * minDist) {
      return true;
    }
  }
  return false;
}

/**
 * Computes the movement speed multiplier at local point (lx, lz) from TopologyZones.
 * Zero allocations.
 *
 * - `slow_mire`: reuses canonical `CHILL_SLOW_MULT` (0.72 = -28% slow; NO custom slow debuffs!).
 * - `slipstream_cw`: positive-only +20% (1.20x) when moving with clockwise tangent (`dot > 0.35`),
 *   or 1.0x against flow (`slipstreamReversed` flips tangent to counter-clockwise).
 */
export function getTopologyZoneSpeedMult(
  compiled: CompiledTileTopology,
  lx: number,
  lz: number,
  moveDirX: number,
  moveDirZ: number,
  slipstreamReversed = false,
  tidalSurgeActive = true
): number {
  let mult = 1.0;
  let inMire = false;
  let inSlipstream = false;
  let inIceSlide = false;
  let slipCx = 0;
  let slipCz = 0;

  const zones = compiled.zones;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (z.kind === 'slow_mire') {
      if (z.tidalSurge && !tidalSurgeActive) continue;
      if (!inMire && isPointInTopologyZone(z, lx, lz)) {
        inMire = true;
      }
    } else if (z.kind === 'slipstream_cw') {
      if (!inSlipstream && isPointInTopologyZone(z, lx, lz)) {
        inSlipstream = true;
        if (z.shape.type === 'ring' || z.shape.type === 'circle') {
          slipCx = z.shape.x;
          slipCz = z.shape.z;
        }
      }
    } else if (z.kind === 'ice_slide') {
      if (!inIceSlide && isPointInTopologyZone(z, lx, lz)) {
        inIceSlide = true;
      }
    }
  }

  if (inMire) {
    mult *= CHILL_SLOW_MULT;
  }

  const moveLenSq = moveDirX * moveDirX + moveDirZ * moveDirZ;
  if (inSlipstream) {
    if (moveLenSq > 1e-8) {
      const rx = lx - slipCx;
      const rz = lz - slipCz;
      const radLenSq = rx * rx + rz * rz;
      if (radLenSq > 1e-6) {
        // In XZ (N=-Z, E=+X, S=+Z, W=-X), clockwise tangent is (-rz, +rx).
        const sign = slipstreamReversed ? -1 : 1;
        const invRad = 1 / Math.sqrt(radLenSq);
        const tx = -rz * invRad * sign;
        const tz = rx * invRad * sign;
        const invMove = 1 / Math.sqrt(moveLenSq);
        const dot = moveDirX * invMove * tx + moveDirZ * invMove * tz;
        if (dot > TOPOLOGY_SLIPSTREAM_DOT_THRESHOLD) {
          mult *= TOPOLOGY_SLIPSTREAM_HASTE_MULT;
        }
      }
    }
  } else if (inIceSlide && moveLenSq > 1e-8) {
    // Frostpeak glacial slide lanes grant positive-only +20% momentum (reusing canonical haste mult, zero custom slow)
    mult *= TOPOLOGY_SLIPSTREAM_HASTE_MULT;
  }

  return mult;
}

/** Fast O(1) lookup into a compiled tile's pre-baked 16x16 bitmask grid (4.0u cells). */
export function sampleTopologyGridMask(compiled: CompiledTileTopology, lx: number, lz: number): number {
  let gx = Math.floor((lx + TOPOLOGY_TILE_HALF) / TOPOLOGY_CELL_SIZE);
  let gz = Math.floor((lz + TOPOLOGY_TILE_HALF) / TOPOLOGY_CELL_SIZE);
  if (gx < 0) gx = 0;
  else if (gx >= TOPOLOGY_GRID_SIZE) gx = TOPOLOGY_GRID_SIZE - 1;
  if (gz < 0) gz = 0;
  else if (gz >= TOPOLOGY_GRID_SIZE) gz = TOPOLOGY_GRID_SIZE - 1;
  return compiled.grid[gz * TOPOLOGY_GRID_SIZE + gx];
}

// ---- Rotation, Forced-Exit Carving & 16x16 Bitmask Baking -----------------------------------

function rotateWall(wall: TopologyWall, rot: number): TopologyWall {
  const [ax, az] = rotateLocalPoint(wall.ax, wall.az, rot);
  const [bx, bz] = rotateLocalPoint(wall.bx, wall.bz, rot);
  return {
    ...wall,
    ax,
    az,
    bx,
    bz,
    stripOnForcedExit: wall.stripOnForcedExit
      ? rotateExits([...wall.stripOnForcedExit], rot)
      : undefined,
  };
}

function rotateZone(zone: TopologyZone, rot: number): TopologyZone {
  const s = zone.shape;
  if (s.type === 'circle') {
    const [x, z] = rotateLocalPoint(s.x, s.z, rot);
    return { ...zone, shape: { type: 'circle', x, z, radius: s.radius } };
  }
  if (s.type === 'ring') {
    const [x, z] = rotateLocalPoint(s.x, s.z, rot);
    return { ...zone, shape: { type: 'ring', x, z, innerR: s.innerR, outerR: s.outerR } };
  }
  const [ax, az] = rotateLocalPoint(s.ax, s.az, rot);
  const [bx, bz] = rotateLocalPoint(s.bx, s.bz, rot);
  return { ...zone, shape: { type: 'capsule', ax, az, bx, bz, radius: s.radius } };
}

/** Returns the centerline segment for a forced-open exit's 10u-wide corridor from the seam inward. */
function exitCorridorSegment(dir: CardinalDir): readonly [number, number, number, number] {
  switch (dir) {
    case 'N':
      return [0, -32, 0, -10];
    case 'E':
      return [32, 0, 10, 0];
    case 'S':
      return [0, 32, 0, 10];
    case 'W':
      return [-32, 0, -10, 0];
  }
}

function wallIntersectsForcedExitCorridor(wall: TopologyWall, dir: CardinalDir): boolean {
  if (wall.stripOnForcedExit && wall.stripOnForcedExit.includes(dir)) {
    return true;
  }
  const [cx1, cz1, cx2, cz2] = exitCorridorSegment(dir);
  // 10u corridor => 5.0u half-width + wall halfWidth
  const clearance = TOPOLOGY_EXIT_APRON_WIDTH / 2 + wall.halfWidth;
  return segmentsWithinDistance(wall.ax, wall.az, wall.bx, wall.bz, cx1, cz1, cx2, cz2, clearance);
}

function zoneIntersectsForcedExitCorridor(zone: TopologyZone, dir: CardinalDir): boolean {
  if (zone.kind !== 'chasm_pit') return false;
  const [cx1, cz1, cx2, cz2] = exitCorridorSegment(dir);
  const halfCorridor = TOPOLOGY_EXIT_APRON_WIDTH / 2;
  const s = zone.shape;
  if (s.type === 'capsule') {
    return segmentsWithinDistance(s.ax, s.az, s.bx, s.bz, cx1, cz1, cx2, cz2, halfCorridor + s.radius);
  }
  if (s.type === 'circle') {
    const r = halfCorridor + s.radius;
    return pointToSegmentDistSq(s.x, s.z, cx1, cz1, cx2, cz2) < r * r;
  }
  return false;
}

/** Bakes a 16x16 (4.0u cell) bitmask grid from rotated, carved walls and zones. */
function bakeTopologyGrid(
  walls: ReadonlyArray<TopologyWall>,
  zones: ReadonlyArray<TopologyZone>
): Uint8Array {
  const grid = new Uint8Array(TOPOLOGY_GRID_CELLS);
  const cellHalf = TOPOLOGY_CELL_SIZE * 0.5; // 2.0u

  for (let gz = 0; gz < TOPOLOGY_GRID_SIZE; gz++) {
    const lz = -TOPOLOGY_TILE_HALF + (gz + 0.5) * TOPOLOGY_CELL_SIZE;
    for (let gx = 0; gx < TOPOLOGY_GRID_SIZE; gx++) {
      const lx = -TOPOLOGY_TILE_HALF + (gx + 0.5) * TOPOLOGY_CELL_SIZE;
      let bits = 0;

      // Stamp SAFE_LANE and CHASM zones
      for (let zi = 0; zi < zones.length; zi++) {
        const zone = zones[zi];
        if (zone.kind === 'safe_lane' && isPointInTopologyZone(zone, lx, lz)) {
          bits |= TOPOLOGY_MASK.SAFE_LANE;
        } else if (zone.kind === 'chasm_pit' && isPointInTopologyZone(zone, lx, lz)) {
          bits |= TOPOLOGY_MASK.CHASM | TOPOLOGY_MASK.MOVE;
        }
      }

      // Stamp solid & chasm walls (excluding defaultOpen dynamic gates)
      for (let wi = 0; wi < walls.length; wi++) {
        const w = walls[wi];
        if (w.defaultOpen) continue;
        // Cell center hits if within halfWidth + minor overlap margin (cellHalf * 0.35)
        const hitR = w.halfWidth + cellHalf * 0.35;
        if (pointToSegmentDistSq(lx, lz, w.ax, w.az, w.bx, w.bz) <= hitR * hitR) {
          bits |= w.mask;
        }
      }

      grid[gz * TOPOLOGY_GRID_SIZE + gx] = bits;
    }
  }

  return grid;
}

function rotateAndSyncNavGraph(
  baseGraph: TopologyNavGraph,
  rot: number,
  openExits: ReadonlyArray<CardinalDir>,
  carvedWalls: ReadonlyArray<TopologyWall>
): TopologyNavGraph {
  const nodes: TopologyNavNode[] = baseGraph.nodes.map((n) => {
    const [x, z] = rotateLocalPoint(n.x, n.z, rot);
    const portalDir = n.portalDir ? rotateExits([n.portalDir], rot)[0] : undefined;
    return { id: n.id, x, z, ...(portalDir ? { portalDir } : {}) };
  });

  const edges: TopologyNavEdge[] = baseGraph.edges.map((e) => ({ ...e }));

  // Ensure every open exit (including Mist-Bridge forced exits) has a connected portal node
  for (const dir of openExits) {
    const existingIdx = nodes.findIndex((n) => n.portalDir === dir);
    if (existingIdx >= 0) continue;

    const [px, pz] = PORTAL_ANCHORS[dir];
    const newIdx = nodes.length;
    nodes.push({ id: `forced_port_${dir.toLowerCase()}`, x: px, z: pz, portalDir: dir });

    // Connect to the nearest interior (non-portal) node whose segment isn't blocked by a static MOVE wall
    let bestIdx = -1;
    let bestDist = Infinity;
    let fallbackIdx = -1;
    let fallbackDist = Infinity;

    for (let i = 0; i < newIdx; i++) {
      if (nodes[i].portalDir) continue;
      const d = Math.hypot(nodes[i].x - px, nodes[i].z - pz);
      if (d < fallbackDist) {
        fallbackDist = d;
        fallbackIdx = i;
      }
      // Quick segment clearance check against static MOVE walls
      let clear = true;
      for (const w of carvedWalls) {
        if ((w.mask & TOPOLOGY_MASK.MOVE) === 0 || w.defaultOpen) continue;
        if (segmentsWithinDistance(px, pz, nodes[i].x, nodes[i].z, w.ax, w.az, w.bx, w.bz, w.halfWidth + 0.5)) {
          clear = false;
          break;
        }
      }
      if (clear && d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }

    const targetIdx = bestIdx >= 0 ? bestIdx : fallbackIdx;
    if (targetIdx >= 0) {
      edges.push({ a: newIdx, b: targetIdx, cost: edgeCost(nodes, newIdx, targetIdx) });
    }
  }

  const [sx, sz] = rotateLocalPoint(baseGraph.safeAnchor[0], baseGraph.safeAnchor[1], rot);
  return {
    nodes,
    edges,
    safeAnchor: [sx, sz],
  };
}

// ---- Deck-Exclusive Topology Mutation Overlays (PRO-14 / WLD-2) -----------------------------
// Kept cleanly decoupled from base templates so each deck mutates compiled topology
// with 2 signature gameplay-altering overlays without bloating base 12 templates.

interface DeckTopologyMutationResult {
  readonly walls: TopologyWall[];
  readonly zones: TopologyZone[];
  readonly appliedMutations: string[];
}

function widenChasmWall(wall: TopologyWall, extraHalfWidth: number): TopologyWall {
  if (wall.materialKind !== 'chasm_pit') return wall;
  const maxExt = Math.max(Math.abs(wall.ax), Math.abs(wall.bx), Math.abs(wall.az), Math.abs(wall.bz));
  const safeMaxHalfWidth = Math.max(wall.halfWidth, TOPOLOGY_SEAM_SAFE_LIMIT - 0.6 - maxExt);
  const nextHalfWidth = Number(Math.min(wall.halfWidth + extraHalfWidth, safeMaxHalfWidth).toFixed(2));
  // Preserve >= 5.0u central bridge clearance on hourglass_choke by nudging inner endpoints outward slightly
  if (wall.id === 'choke_west_pit') {
    const shift = Number((nextHalfWidth - wall.halfWidth).toFixed(2));
    return { ...wall, bx: Number((wall.bx - shift).toFixed(2)), halfWidth: nextHalfWidth };
  }
  if (wall.id === 'choke_east_pit') {
    const shift = Number((nextHalfWidth - wall.halfWidth).toFixed(2));
    return { ...wall, ax: Number((wall.ax + shift).toFixed(2)), halfWidth: nextHalfWidth };
  }
  return { ...wall, halfWidth: nextHalfWidth };
}

function widenChasmZone(zone: TopologyZone, extraRadius: number): TopologyZone {
  if (zone.kind !== 'chasm_pit') return zone;
  const s = zone.shape;
  if (s.type === 'capsule') {
    const maxExt = Math.max(Math.abs(s.ax), Math.abs(s.bx), Math.abs(s.az), Math.abs(s.bz));
    const safeMaxR = Math.max(s.radius, TOPOLOGY_SEAM_SAFE_LIMIT - 0.6 - maxExt);
    const nextR = Number(Math.min(s.radius + extraRadius, safeMaxR).toFixed(2));
    const shift = Number((nextR - s.radius).toFixed(2));
    if (zone.id === 'choke_west_pit_zone') {
      return { ...zone, shape: { ...s, bx: Number((s.bx - shift).toFixed(2)), radius: nextR } };
    }
    if (zone.id === 'choke_east_pit_zone') {
      return { ...zone, shape: { ...s, ax: Number((s.ax + shift).toFixed(2)), radius: nextR } };
    }
    return { ...zone, shape: { ...s, radius: nextR } };
  }
  if (s.type === 'circle') {
    const maxExt = Math.max(Math.abs(s.x), Math.abs(s.z));
    const safeMaxR = Math.max(s.radius, TOPOLOGY_SEAM_SAFE_LIMIT - 0.6 - maxExt);
    return { ...zone, shape: { ...s, radius: Number(Math.min(s.radius + extraRadius, safeMaxR).toFixed(2)) } };
  }
  return zone;
}

export function applyDeckTopologyMutations(
  templateId: TopologyTemplateId,
  deckId: DeckThemeId,
  baseWalls: ReadonlyArray<TopologyWall>,
  baseZones: ReadonlyArray<TopologyZone>
): DeckTopologyMutationResult {
  let walls: TopologyWall[] = baseWalls.map((w) => ({ ...w }));
  let zones: TopologyZone[] = baseZones.map((z) => ({ ...z }));
  const appliedMutations: string[] = [];

  if (deckId === 'ironpeak_delve') {
    // Mutation 1: Extra destructible breach_plug walls on 3 Ironpeak workhorses
    if (templateId === 'twin_causeway') {
      walls.push({
        id: 'ironpeak_causeway_breach_plug',
        ax: 16.0,
        az: -14.5,
        bx: 20.0,
        bz: -14.5,
        halfWidth: 1.85,
        height: 1.9,
        mask: WALL_SOLID,
        materialKind: 'breach_plug',
        linkedFeatureId: 'ironpeak_breach_causeway',
        defaultOpen: false,
        stripOnForcedExit: ['N', 'E'],
      });
      appliedMutations.push('ironpeak_workhorse_breach_plugs');
    } else if (templateId === 'split_hedge') {
      walls.push({
        id: 'ironpeak_split_breach_plug',
        ax: -12.0,
        az: 12.5,
        bx: -8.0,
        bz: 12.5,
        halfWidth: 1.85,
        height: 1.9,
        mask: WALL_SOLID,
        materialKind: 'breach_plug',
        linkedFeatureId: 'ironpeak_breach_split',
        defaultOpen: false,
        stripOnForcedExit: ['S', 'W'],
      });
      appliedMutations.push('ironpeak_workhorse_breach_plugs');
    } else if (templateId === 'stanchion_arcade') {
      walls.push({
        id: 'ironpeak_arcade_breach_plug',
        ax: 14.5,
        az: -13.5,
        bx: 18.5,
        bz: -13.5,
        halfWidth: 1.85,
        height: 1.9,
        mask: WALL_SOLID,
        materialKind: 'breach_plug',
        linkedFeatureId: 'ironpeak_breach_arcade',
        defaultOpen: false,
        stripOnForcedExit: ['N', 'E'],
      });
      appliedMutations.push('ironpeak_workhorse_breach_plugs');
    }

    // Mutation 2: Magma-trough chasm_pit splits (blocks MOVE only; allows PROJ & LOS)
    if (templateId === 'promenade_cloister') {
      walls.push({
        id: 'ironpeak_magma_trough_cloister',
        ax: 10.5,
        az: -4.0,
        bx: 10.5,
        bz: 4.0,
        halfWidth: 1.85,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
        stripOnForcedExit: ['E'],
      });
      zones.push({
        id: 'ironpeak_magma_trough_cloister_zone',
        kind: 'chasm_pit',
        shape: { type: 'capsule', ax: 10.5, az: -4.0, bx: 10.5, bz: 4.0, radius: 1.85 },
      });
      appliedMutations.push('ironpeak_magma_trough_splits');
    } else if (templateId === 'roundabout_hub') {
      walls.push({
        id: 'ironpeak_magma_trough_rotary',
        ax: -12.0,
        az: 18.5,
        bx: -8.5,
        bz: 18.5,
        halfWidth: 1.85,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
        stripOnForcedExit: ['S', 'W'],
      });
      zones.push({
        id: 'ironpeak_magma_trough_rotary_zone',
        kind: 'chasm_pit',
        shape: { type: 'capsule', ax: -12.0, az: 18.5, bx: -8.5, bz: 18.5, radius: 1.85 },
      });
      appliedMutations.push('ironpeak_magma_trough_splits');
    } else if (templateId === 'switchback_pit') {
      walls.push({
        id: 'ironpeak_magma_trough_pit',
        ax: -19.5,
        az: -8.5,
        bx: -15.5,
        bz: -8.5,
        halfWidth: 1.85,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
        stripOnForcedExit: ['N', 'W'],
      });
      zones.push({
        id: 'ironpeak_magma_trough_pit_zone',
        kind: 'chasm_pit',
        shape: { type: 'capsule', ax: -19.5, az: -8.5, bx: -15.5, bz: -8.5, radius: 1.85 },
      });
      appliedMutations.push('ironpeak_magma_trough_splits');
    } else if (templateId === 'split_hedge') {
      walls.push({
        id: 'ironpeak_magma_trough_split',
        ax: 13.5,
        az: -13.5,
        bx: 17.0,
        bz: -13.5,
        halfWidth: 1.85,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
        stripOnForcedExit: ['N', 'E'],
      });
      zones.push({
        id: 'ironpeak_magma_trough_split_zone',
        kind: 'chasm_pit',
        shape: { type: 'capsule', ax: 13.5, az: -13.5, bx: 17.0, bz: -13.5, radius: 1.85 },
      });
      appliedMutations.push('ironpeak_magma_trough_splits');
    }
  } else if (deckId === 'frostpeak_spire') {
    // Mutation 1: Wider glacial chasm_pit crevasses (+ flank crevasse splits on open alpine cards)
    const hasNativeChasm = walls.some((w) => w.materialKind === 'chasm_pit');
    if (hasNativeChasm) {
      walls = walls.map((w) => widenChasmWall(w, 0.4));
      zones = zones.map((z) => widenChasmZone(z, 0.4));
      appliedMutations.push('frostpeak_glacial_crevasses');
    }
    if (templateId === 'split_hedge') {
      walls.push({
        id: 'frostpeak_crevasse_split',
        ax: 14.5,
        az: -10.5,
        bx: 18.5,
        bz: -10.5,
        halfWidth: 2.0,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
        stripOnForcedExit: ['N', 'E'],
      });
      zones.push({
        id: 'frostpeak_crevasse_split_zone',
        kind: 'chasm_pit',
        shape: { type: 'capsule', ax: 14.5, az: -10.5, bx: 18.5, bz: -10.5, radius: 2.0 },
      });
      appliedMutations.push('frostpeak_glacial_crevasses');
    } else if (templateId === 'promenade_cloister') {
      walls.push({
        id: 'frostpeak_crevasse_cloister',
        ax: 19.0,
        az: -7.5,
        bx: 22.0,
        bz: -7.5,
        halfWidth: 1.95,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
        stripOnForcedExit: ['E'],
      });
      zones.push({
        id: 'frostpeak_crevasse_cloister_zone',
        kind: 'chasm_pit',
        shape: { type: 'capsule', ax: 19.0, az: -7.5, bx: 22.0, bz: -7.5, radius: 1.95 },
      });
      appliedMutations.push('frostpeak_glacial_crevasses');
    } else if (templateId === 'stanchion_arcade') {
      walls.push({
        id: 'frostpeak_crevasse_arcade',
        ax: -18.5,
        az: -9.5,
        bx: -15.5,
        bz: -9.5,
        halfWidth: 1.9,
        height: 0,
        mask: WALL_CHASM,
        materialKind: 'chasm_pit',
        stripOnForcedExit: ['N', 'W'],
      });
      zones.push({
        id: 'frostpeak_crevasse_arcade_zone',
        kind: 'chasm_pit',
        shape: { type: 'capsule', ax: -18.5, az: -9.5, bx: -15.5, bz: -9.5, radius: 1.9 },
      });
      appliedMutations.push('frostpeak_glacial_crevasses');
    }

    // Mutation 2: Glacial ice_slide lanes (positive-only +20% momentum; paired with ice_sheet & gondola terrain_gizmo features)
    if (
      templateId === 'split_hedge' ||
      templateId === 'stanchion_arcade' ||
      templateId === 'promenade_cloister' ||
      templateId === 'hourglass_choke'
    ) {
      zones.push({
        id: `frostpeak_ice_lane_${templateId}`,
        kind: 'ice_slide',
        shape: { type: 'capsule', ax: 0, az: -18, bx: 0, bz: 18, radius: 3.0 },
      });
      appliedMutations.push('frostpeak_ice_lanes_and_gondolas');
    } else if (templateId === 'twin_causeway' || templateId === 'switchback_pit') {
      zones.push({
        id: `frostpeak_ice_lane_${templateId}`,
        kind: 'ice_slide',
        shape: { type: 'capsule', ax: -18, az: 0, bx: 18, bz: 0, radius: 3.0 },
      });
      appliedMutations.push('frostpeak_ice_lanes_and_gondolas');
    } else if (templateId === 'roundabout_hub') {
      zones.push({
        id: 'frostpeak_ice_lane_rotary',
        kind: 'ice_slide',
        shape: { type: 'capsule', ax: -18, az: 0, bx: 18, bz: 0, radius: 2.8 },
      });
      appliedMutations.push('frostpeak_ice_lanes_and_gondolas');
    }
  } else if (deckId === 'sunken_empire') {
    // Mutation 1: Periodic high/low tide slow_mire flood surges (strictly CHILL_SLOW_MULT = 0.72)
    if (
      templateId === 'promenade_cloister' ||
      templateId === 'stanchion_arcade' ||
      templateId === 'split_hedge' ||
      templateId === 'roundabout_hub'
    ) {
      zones.push({
        id: `sunken_tidal_surge_${templateId}`,
        kind: 'slow_mire',
        tidalSurge: true,
        shape: { type: 'capsule', ax: -12, az: 0, bx: 12, bz: 0, radius: 4.0 },
      });
      appliedMutations.push('sunken_tidal_flood_surges');
    } else if (templateId === 'twin_causeway' || templateId === 'hourglass_choke' || templateId === 'switchback_pit') {
      zones.push({
        id: `sunken_tidal_surge_${templateId}`,
        kind: 'slow_mire',
        tidalSurge: true,
        shape: { type: 'capsule', ax: 0, az: -12, bx: 0, bz: 12, radius: 3.6 },
      });
      appliedMutations.push('sunken_tidal_flood_surges');
    }

    // Mutation 2: Breakable colonnade sightline walls (160 HP colonnade feature opens MOVE/PROJ/LOS)
    if (templateId === 'promenade_cloister') {
      walls.push({
        id: 'sunken_colonnade_cloister_e',
        ax: 10.5,
        az: -4.0,
        bx: 10.5,
        bz: 4.0,
        halfWidth: 1.8,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stanchion',
        linkedFeatureId: 'sunken_colonnade_cloister',
        defaultOpen: false,
        stripOnForcedExit: ['E'],
      });
      appliedMutations.push('sunken_breakable_colonnades');
    } else if (templateId === 'twin_causeway') {
      walls.push({
        id: 'sunken_colonnade_causeway_ne',
        ax: 15.5,
        az: -11.5,
        bx: 19.0,
        bz: -11.5,
        halfWidth: 1.8,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stanchion',
        linkedFeatureId: 'sunken_colonnade_causeway',
        defaultOpen: false,
        stripOnForcedExit: ['N', 'E'],
      });
      appliedMutations.push('sunken_breakable_colonnades');
    } else if (templateId === 'stanchion_arcade') {
      walls.push({
        id: 'sunken_colonnade_arcade_sw',
        ax: -18.5,
        az: 9.5,
        bx: -15.5,
        bz: 9.5,
        halfWidth: 1.8,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stanchion',
        linkedFeatureId: 'sunken_colonnade_arcade',
        defaultOpen: false,
        stripOnForcedExit: ['S', 'W'],
      });
      appliedMutations.push('sunken_breakable_colonnades');
    } else if (templateId === 'split_hedge') {
      walls.push({
        id: 'sunken_colonnade_split_sw',
        ax: -12.0,
        az: 13.0,
        bx: -8.0,
        bz: 13.0,
        halfWidth: 1.8,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'stanchion',
        linkedFeatureId: 'sunken_colonnade_split',
        defaultOpen: false,
        stripOnForcedExit: ['S', 'W'],
      });
      appliedMutations.push('sunken_breakable_colonnades');
    }
  } else if (deckId === 'emerald_weald') {
    // Mutation 1: Dense FoW-blocking hedge maze spurs (WALL_SOLID: MOVE | PROJ | LOS)
    if (templateId === 'split_hedge') {
      walls.push({
        id: 'weald_hedge_spur_ne',
        ax: 14.5,
        az: -16.5,
        bx: 18.5,
        bz: -16.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'hedge',
        stripOnForcedExit: ['N', 'E'],
      });
      appliedMutations.push('weald_fow_hedge_maze');
    } else if (templateId === 'twin_causeway') {
      walls.push({
        id: 'weald_hedge_spur_nw',
        ax: -19.5,
        az: -15.5,
        bx: -16.0,
        bz: -15.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'hedge',
        stripOnForcedExit: ['N', 'W'],
      });
      appliedMutations.push('weald_fow_hedge_maze');
    } else if (templateId === 'stanchion_arcade') {
      walls.push({
        id: 'weald_hedge_spur_ne',
        ax: 15.0,
        az: -10.5,
        bx: 19.0,
        bz: -10.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'hedge',
        stripOnForcedExit: ['N', 'E'],
      });
      appliedMutations.push('weald_fow_hedge_maze');
    } else if (templateId === 'promenade_cloister') {
      walls.push({
        id: 'weald_hedge_spur_se',
        ax: 10.5,
        az: 3.5,
        bx: 10.5,
        bz: 7.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'hedge',
        stripOnForcedExit: ['E', 'S'],
      });
      appliedMutations.push('weald_fow_hedge_maze');
    } else if (templateId === 'roundabout_hub') {
      walls.push({
        id: 'weald_hedge_spur_nw',
        ax: -18.5,
        az: -17.5,
        bx: -15.0,
        bz: -17.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'hedge',
        stripOnForcedExit: ['N', 'W'],
      });
      appliedMutations.push('weald_fow_hedge_maze');
    } else if (templateId === 'switchback_pit') {
      walls.push({
        id: 'weald_hedge_spur_nw',
        ax: -19.5,
        az: -8.5,
        bx: -15.5,
        bz: -8.5,
        halfWidth: 1.85,
        height: 2.0,
        mask: WALL_SOLID,
        materialKind: 'hedge',
        stripOnForcedExit: ['N', 'W'],
      });
      appliedMutations.push('weald_fow_hedge_maze');
    }

    // Mutation 2: Dense Glowcap Brush FoW hedge-maze stealth pockets (paired with glowcap_brush features)
    if (
      templateId === 'split_hedge' ||
      templateId === 'twin_causeway' ||
      templateId === 'stanchion_arcade' ||
      templateId === 'promenade_cloister' ||
      templateId === 'roundabout_hub' ||
      templateId === 'switchback_pit'
    ) {
      zones.push(
        {
          id: `weald_brush_pocket_a_${templateId}`,
          kind: 'brush_cover',
          shape: { type: 'circle', x: -13.5, z: -13.5, radius: 4.2 },
        },
        {
          id: `weald_brush_pocket_b_${templateId}`,
          kind: 'brush_cover',
          shape: { type: 'circle', x: 13.5, z: 13.5, radius: 4.2 },
        }
      );
      appliedMutations.push('weald_dense_glowcap_brush');
    }
  }

  return {
    walls,
    zones,
    appliedMutations: Array.from(new Set(appliedMutations)),
  };
}

const COMPILED_CACHE = new Map<string, CompiledTileTopology>();

/**
 * Compiles a TileTopologyTemplate for a specific `rotation` (0..3), `openExits`,
 * optional `aceVariant`, and optional `deckId` (applying deck-exclusive topology mutations).
 *
 * - Automatically detects any forced-open exit (not present in the template's rotated `defaultExits`,
 *   e.g. Act 2 Mist Bridges or starter buffers) and strips walls/chasm pits intersecting that exit's
 *   10u-wide corridor, then rebuilds the 16x16 bitmask grid cleanly.
 * - Cached deterministically by `(templateId, aceVariant, deckId, rotation, sortedExits)`.
 */
export function compileTileTopology(
  templateId: TopologyTemplateId,
  rotation: number,
  openExits?: ReadonlyArray<CardinalDir>,
  aceVariant?: AceSanctumVariant,
  deckId?: DeckThemeId
): CompiledTileTopology {
  const rot = normalizeRotation(rotation);
  const template = TILE_TOPOLOGY_TEMPLATES[templateId];
  const subLayout =
    templateId === 'ace_sanctum' && aceVariant && template.aceVariants
      ? template.aceVariants[aceVariant]
      : undefined;

  const rawWalls = subLayout ? subLayout.walls : template.walls;
  const rawZones = subLayout ? subLayout.zones : template.zones;
  const baseNav = subLayout ? subLayout.navGraph : template.navGraph;
  const baseDefaultExits = subLayout ? subLayout.defaultExits : template.defaultExits;

  const rotatedDefaultExits = rotateExits([...baseDefaultExits], rot);
  const effectiveOpenExits: CardinalDir[] = openExits
    ? Array.from(new Set(openExits))
    : rotatedDefaultExits;

  const sortedExitKey = [...effectiveOpenExits].sort().join('');
  const cacheKey = `${templateId}:${aceVariant ?? ''}:${deckId ?? ''}:${rot}:${sortedExitKey}`;
  const cached = COMPILED_CACHE.get(cacheKey);
  if (cached) return cached;

  const mutated = deckId
    ? applyDeckTopologyMutations(templateId, deckId, rawWalls, rawZones)
    : { walls: rawWalls, zones: rawZones, appliedMutations: [] };

  // Identify exits forced open beyond the template's native rotated exits
  const forcedExits = effectiveOpenExits.filter((dir) => !rotatedDefaultExits.includes(dir));

  let walls = mutated.walls.map((w) => rotateWall(w, rot));
  let zones = mutated.zones.map((z) => rotateZone(z, rot));

  if (forcedExits.length > 0) {
    walls = walls.filter((w) => !forcedExits.some((dir) => wallIntersectsForcedExitCorridor(w, dir)));
    zones = zones.filter((z) => !forcedExits.some((dir) => zoneIntersectsForcedExitCorridor(z, dir)));
  }

  const navGraph = rotateAndSyncNavGraph(baseNav, rot, effectiveOpenExits, walls);
  const grid = bakeTopologyGrid(walls, zones);

  const compiled: CompiledTileTopology = {
    templateId,
    ...(aceVariant ? { aceVariant } : {}),
    ...(deckId ? { deckId } : {}),
    ...(mutated.appliedMutations.length > 0 ? { deckMutations: mutated.appliedMutations } : {}),
    rotation: rot,
    openExits: effectiveOpenExits,
    walls,
    zones,
    navGraph,
    safeAnchor: navGraph.safeAnchor,
    grid,
    gridSize: TOPOLOGY_GRID_SIZE,
    cellSize: TOPOLOGY_CELL_SIZE,
  };

  COMPILED_CACHE.set(cacheKey, compiled);
  return compiled;
}

// Pre-bake standard (templateId, rot 0..3) entries at module load for instant runtime lookup
for (const id of ALL_TOPOLOGY_TEMPLATE_IDS) {
  if (id === 'ace_sanctum') {
    for (const variant of Object.keys(ACE_SANCTUM_VARIANTS) as AceSanctumVariant[]) {
      for (let rot = 0; rot < 4; rot++) {
        compileTileTopology(id, rot, undefined, variant);
      }
    }
  } else {
    for (let rot = 0; rot < 4; rot++) {
      compileTileTopology(id, rot);
    }
  }
}

// ---- Card-to-Topology Resolution & <2s Draft Card Placecraft Metadata -----------------------

const ARCHITECTURE_TO_TOPOLOGY: Readonly<Record<string, TopologyTemplateId>> = {
  // Emerald Weald
  crescent_glade_sanctuary: 'split_hedge',
  tiered_foundry_hearth: 'twin_causeway',
  twin_stall_arcade: 'stanchion_arcade',
  marble_duelist_cloister: 'promenade_cloister',
  four_corner_crossroads_hub: 'roundabout_hub',
  basalt_canyon_choke: 'hourglass_choke',
  three_alcove_treasure_vault: 'horseshoe_vault',
  hex_proving_gauntlet_ring: 'switchback_pit',
  monumental_obelisk_court: 'ace_sanctum',
  silver_moonwell_sanctum: 'ace_sanctum',
  zephyr_ley_promenade: 'ace_sanctum',
  molten_anvil_overlook: 'ace_sanctum',

  // Ironpeak Delve
  foundry_hearth_bays: 'twin_causeway',
  twin_haulage_rails: 'split_hedge',
  assay_weighhouse_plaza: 'stanchion_arcade',
  dwarven_king_colonnade: 'promenade_cloister',
  four_way_ore_gatehouse: 'roundabout_hub',
  volcanic_gorge_choke: 'hourglass_choke',
  dead_end_bullion_vault: 'horseshoe_vault',
  three_hearth_proving_pit: 'switchback_pit',
  cryo_obsidian_condenser_court: 'ace_sanctum',
  magma_siphon_foundry_terraces: 'ace_sanctum',
  skylit_hoist_shaft_rim: 'ace_sanctum',
  warded_keystone_amphitheater: 'ace_sanctum',

  // Frostpeak Spire
  frostpeak_pine_thermal_hollow: 'split_hedge',
  frostpeak_brazier_ridge_terrace: 'twin_causeway',
  frostpeak_outpost_supply_yard: 'stanchion_arcade',
  frostpeak_hoarfrost_colonnade: 'promenade_cloister',
  frostpeak_summit_crossroads: 'roundabout_hub',
  frostpeak_rime_gorge_choke: 'hourglass_choke',
  frostpeak_wyrm_hoard_vault: 'horseshoe_vault',
  frostpeak_wyrm_tooth_gauntlet: 'switchback_pit',
  frostpeak_hearthfire_bastion: 'ace_sanctum',
  frostpeak_ballista_rampart: 'ace_sanctum',
  frostpeak_gale_rider_archway: 'ace_sanctum',
  frostpeak_ward_monolith_court: 'ace_sanctum',

  // Sunken Empire
  sunken_sun_cloister: 'promenade_cloister',
  sunken_cistern_steps: 'twin_causeway',
  sunken_silk_bazaar: 'stanchion_arcade',
  sunken_root_basilica: 'split_hedge',
  sunken_mint_crossroads: 'roundabout_hub',
  sunken_aqueduct_gorge: 'hourglass_choke',
  sunken_crown_vault: 'horseshoe_vault',
  sunken_proving_court: 'switchback_pit',
  sunken_gilt_exchequer: 'ace_sanctum',
  sunken_harbor_breakwater: 'ace_sanctum',
  sunken_lighthouse_lost: 'ace_sanctum',
  sunken_seawall_obelisk: 'ace_sanctum',
};

const LATE_DYNAMIC_TO_ACE_VARIANT: Readonly<Partial<Record<TileLateGameDynamic, AceSanctumVariant>>> = {
  // Forward Shop Aces
  war_forge_crucible: 'forward_shop',
  magma_siphon_forge: 'forward_shop',
  hearthfire_beacon: 'forward_shop',
  gilt_exchequer: 'forward_shop',
  // Boss-Counter / Siege Terrace Aces
  boss_bane_obelisk: 'siege_terrace',
  obsidian_cooling_spire: 'siege_terrace',
  dragonslayer_ballista: 'siege_terrace',
  harbor_breakwater: 'siege_terrace',
  // Respawn-Haste / Express Runway Aces
  slipstream_conduit: 'express_runway',
  deep_shaft_lift: 'express_runway',
  gale_rider_shrine: 'express_runway',
  lighthouse_of_the_lost: 'express_runway',
  // Collapse-Fog Safe-Corridor / Dual-Arch Sanctum Aces
  abyssal_wardstone: 'dual_arch_sanctum',
  runic_ward_pillar: 'dual_arch_sanctum',
  frost_ward_monolith: 'dual_arch_sanctum',
  seawall_obelisk: 'dual_arch_sanctum',
};

const SLOT_FALLBACK_TOPOLOGY: Readonly<Record<number, TopologyTemplateId>> = {
  1: 'split_hedge',
  2: 'twin_causeway',
  3: 'stanchion_arcade',
  4: 'promenade_cloister',
  5: 'roundabout_hub',
  6: 'hourglass_choke',
  7: 'horseshoe_vault',
  8: 'switchback_pit',
  9: 'ace_sanctum',
  10: 'ace_sanctum',
  11: 'ace_sanctum',
  12: 'ace_sanctum',
};

/** Resolves a card's Ace sub-variant when the card is an Ace Landmark. */
export function resolveCardAceVariant(card: TopologyCardLike): AceSanctumVariant | undefined {
  const byLate = LATE_DYNAMIC_TO_ACE_VARIANT[card.lateGameDynamic];
  if (byLate) return byLate;
  if (card.tier === 'landmark' || card.cardNumber >= 9) {
    if (card.baseExits.length === 3 && card.baseExits.includes('W')) return 'forward_shop';
    if (card.baseExits.length === 3) return 'dual_arch_sanctum';
    return card.cardNumber === 11 ? 'express_runway' : 'siege_terrace';
  }
  return undefined;
}

/**
 * Resolves any card definition or draft option to its canonical Micro-Topology Template ID.
 * Reads `cardArchitecture` first, then falls back cleanly by Poker slot number / exits.
 */
export function resolveCardTopologyId(card: TopologyCardLike): TopologyTemplateId {
  if (card.cardArchitecture) {
    const byArch = ARCHITECTURE_TO_TOPOLOGY[card.cardArchitecture];
    if (byArch) return byArch;
  }
  if (card.tier === 'landmark' || LATE_DYNAMIC_TO_ACE_VARIANT[card.lateGameDynamic]) {
    return 'ace_sanctum';
  }
  if (card.baseExits.length === 1) return 'horseshoe_vault';
  if (card.baseExits.length === 2) return 'hourglass_choke';
  return SLOT_FALLBACK_TOPOLOGY[card.cardNumber] ?? 'split_hedge';
}

interface PlacecraftCopy {
  readonly specialSpotBadge: string;
  readonly specialistBadge: string;
  readonly loreTag: string;
  readonly adversarialHint: string;
}

/**
 * 100%-original Procedura-native satirical badges & 4-7 word micro-stories per (deck, archetype).
 * Audited against Critic #11 IP-safety and era-tone guardrails (Victorian-brass + Larry Elmore fantasy).
 */
const CARD_PLACECRAFT_BY_ID: Readonly<Record<string, PlacecraftCopy>> = {
  // ---- Emerald Weald (Grommak) ----
  emerald_weald_01: {
    specialSpotBadge: 'Brass Stile-Bell',
    specialistBadge: 'Gamekeeper Grubb',
    loreTag: 'Licensed foraging only; garlic exempt.',
    adversarialHint: 'Rotate [T] to put the briar bypass on your flank.',
  },
  emerald_weald_02: {
    specialSpotBadge: 'Boiler Damper',
    specialistBadge: 'Foreman Fizz',
    loreTag: 'The Sunken Boiler-Marsh whistles before scalding.',
    adversarialHint: 'Aim the twin spans across contested midline seams.',
  },
  emerald_weald_03: {
    specialSpotBadge: 'Thrift Elixir Tap',
    specialistBadge: 'Hawker Vex',
    loreTag: 'All sales final, especially mildly smoking tonics.',
    adversarialHint: 'Smash stalls for gold or hold the cross-aisle.',
  },
  emerald_weald_04: {
    specialSpotBadge: 'Dueling Bell',
    specialistBadge: 'Umpire Pomp',
    loreTag: 'Four pompous dukes pointing the wrong way.',
    adversarialHint: 'Topple statues to seal retreats along the nave.',
  },
  emerald_weald_05: {
    specialSpotBadge: 'Weathervane Rotary',
    specialistBadge: 'Constable Clonk',
    loreTag: 'Ministry of Winding Roads: yield clockwise.',
    adversarialHint: 'Use the clockwise slipstream to out-rotate rivals.',
  },
  emerald_weald_06: {
    specialSpotBadge: 'Striped Toll-Boom',
    specialistBadge: 'Toll-Clerk Pudge',
    loreTag: "Grommak's Toll-Plank over the Disputed Ditch.",
    adversarialHint: 'Rotate [T] to wall enemy flanks with sheer cliffs.',
  },
  emerald_weald_07: {
    specialSpotBadge: 'Vault Grate Latch',
    specialistBadge: 'Bailiff Barrel-Gut',
    loreTag: 'Trespassers will be prosecuted, flattened, and billed.',
    adversarialHint: 'Point the sole exit toward home for safer banking.',
  },
  emerald_weald_08: {
    specialSpotBadge: 'Shift-Change Horn',
    specialistBadge: 'Steward Inkwell',
    loreTag: 'Three rifts, zero permits, rapid Level 4.',
    adversarialHint: 'Breach the flank plug to open a surprise gank lane.',
  },
  emerald_weald_09: {
    specialSpotBadge: 'Survey Plumb-Bob',
    specialistBadge: 'Surveyor Pinch',
    loreTag: 'Property Dispute #412: Grommak refused summons.',
    adversarialHint: 'Hold this Banner for +25% Act 3 Boss damage.',
  },
  emerald_weald_10: {
    specialSpotBadge: 'Mist-Blower Lantern',
    specialistBadge: 'Lamp-Warden Wick',
    loreTag: 'Parts the Collapse Fog on strict schedule.',
    adversarialHint: 'Place near midline to carve an Act 3 safe road.',
  },
  emerald_weald_11: {
    specialSpotBadge: 'Express Launch Pad',
    specialistBadge: 'Signal-Porter Brisk',
    loreTag: 'Hollow-oak wind chutes sling heroes to (0,0).',
    adversarialHint: 'Align the express runway straight toward Crucible.',
  },
  emerald_weald_12: {
    specialSpotBadge: 'Pressurized Forge-Bell',
    specialistBadge: 'Bouncer Clank',
    loreTag: 'Spend gold on the frontline; mind the bouncer.',
    adversarialHint: 'Shield the U-counter away from the enemy half.',
  },

  // ---- Ironpeak Delve (Balgorath) ----
  ironpeak_delve_01: {
    specialSpotBadge: 'Damper Wheel',
    specialistBadge: 'Foreman Clinker',
    loreTag: 'Zero days since last singed poncho.',
    adversarialHint: 'Bait foes onto the slag catwalk before venting.',
  },
  ironpeak_delve_02: {
    specialSpotBadge: 'Rail Switch-Gate',
    specialistBadge: 'Track Warden',
    loreTag: 'Ore-cart bypasses cut straight behind haulers.',
    adversarialHint: 'Rotate [T] to hide your approach behind the seam.',
  },
  ironpeak_delve_03: {
    specialSpotBadge: 'Sample Steam-Jet',
    specialistBadge: 'Apprentice Hawker',
    loreTag: 'Apprentice Tool-Crib: warranty void upon entry.',
    adversarialHint: 'Break assay stalls to open clean ranged lanes.',
  },
  ironpeak_delve_04: {
    specialSpotBadge: 'Toppling Chieftain',
    specialistBadge: 'Guild Umpire',
    loreTag: 'Bronze guild-founders ready to crush retreats.',
    adversarialHint: 'Keep the outer ring open for safe flank wraps.',
  },
  ironpeak_delve_05: {
    specialSpotBadge: 'Turntable Vane',
    specialistBadge: 'Wagon-Warden',
    loreTag: 'Carved wide for two ore-wagons abreast.',
    adversarialHint: 'Spin clockwise around the rotary for fast Tempo.',
  },
  ironpeak_delve_06: {
    specialSpotBadge: 'Blast-Boom Gate',
    specialistBadge: 'Toll-Clerk',
    loreTag: 'Obsidian throat lit by hissing magma seams.',
    adversarialHint: 'Rotate [T] to seal off an enemy wing approach.',
  },
  ironpeak_delve_07: {
    specialSpotBadge: 'Master Assay Latch',
    specialistBadge: 'Assay Bailiff',
    loreTag: 'Royal Assay Vault: weights, measures, and ambushes.',
    adversarialHint: 'Trap greedy rivals inside the single blast-door.',
  },
  ironpeak_delve_08: {
    specialSpotBadge: 'Chapter IX Clock',
    specialistBadge: 'Shop-Steward',
    loreTag: 'Foundry Guild Chapter IX overtime proving floor.',
    adversarialHint: 'Interrupt the Steward to stagger the entire pit.',
  },
  ironpeak_delve_09: {
    specialSpotBadge: 'Cryo Valve Crank',
    specialistBadge: 'Prism Artificer',
    loreTag: 'Unscheduled Kiln Event mitigation condenser.',
    adversarialHint: 'Claim to halve Balgorath magma damage in Act 3.',
  },
  ironpeak_delve_10: {
    specialSpotBadge: 'Receipt Steam-Chute',
    specialistBadge: 'Slag Bouncer',
    loreTag: 'Siphoning unauthorized furnace heat since 412.',
    adversarialHint: 'Turn the open plaza toward your team for safer buys.',
  },
  ironpeak_delve_11: {
    specialSpotBadge: 'Brass Hoist Pad',
    specialistBadge: 'Shaft Porter',
    loreTag: 'Counterweighted cages sling respawns to (0,0).',
    adversarialHint: 'Connect directly into your hemisphere highway.',
  },
  ironpeak_delve_12: {
    specialSpotBadge: 'Draft-Blower Fan',
    specialistBadge: 'Charter Warden',
    loreTag: 'Iron-Charter Survey Pillar holding back the Fog.',
    adversarialHint: 'Anchor near your side of midline for Act 3 extract.',
  },

  // ---- Frostpeak Spire (Skald-Vyr) ----
  frostpeak_spire_01: {
    specialSpotBadge: 'Pine Flush-Bell',
    specialistBadge: 'Alpine Keeper',
    loreTag: 'Rime-frosted pines hide ambushers round hot springs.',
    adversarialHint: 'Angle the brush bypass toward enemy approaches.',
  },
  frostpeak_spire_02: {
    specialSpotBadge: 'Pipe-Ledge Valve',
    specialistBadge: 'Boiler Sapper',
    loreTag: 'Scalding Pipe-Ledge: mind the kettle whistle.',
    adversarialHint: 'Use the chasm trough to split enemy formations.',
  },
  frostpeak_spire_03: {
    specialSpotBadge: 'Foot-Warmer Stove',
    specialistBadge: 'Bellhop-Herald Pip',
    loreTag: "Royal Frost-Bathers' Pavilion: circulation not included.",
    adversarialHint: 'The stove heals fast but belches a reveal plume.',
  },
  frostpeak_spire_04: {
    specialSpotBadge: 'Toppling Alpinist',
    specialistBadge: 'Magistrate Frost',
    loreTag: 'Grand Promenade of Precedence: never yield right.',
    adversarialHint: 'Drop statues across parapet lanes to block kiting.',
  },
  frostpeak_spire_05: {
    specialSpotBadge: 'Cairn Weathervane',
    specialistBadge: 'Summit Constable',
    loreTag: 'Contradictory Cairn-Circle atop the gale saddle.',
    adversarialHint: 'Ride the clockwise slipstream across exposed ridges.',
  },
  frostpeak_spire_06: {
    specialSpotBadge: 'Kettle-Gondola',
    specialistBadge: 'Ticket-Taker Snarl',
    loreTag: 'Max capacity: two heroes or one rich porter.',
    adversarialHint: 'Rotate [T] to turn sheer ice cliffs into a wall.',
  },
  frostpeak_spire_07: {
    specialSpotBadge: 'Hoard Grate Latch',
    specialistBadge: 'Glacier Bailiff',
    loreTag: 'Frozen crowns stacked behind one narrow throat.',
    adversarialHint: 'Camp the throat or take the escape gizmo out.',
  },
  frostpeak_spire_08: {
    specialSpotBadge: 'Rime Shift-Bell',
    specialistBadge: 'Spire Steward',
    loreTag: 'Three serrated rifts for rapid Level 4 spikes.',
    adversarialHint: 'Smash the ice breach plug to ambush farmers.',
  },
  frostpeak_spire_09: {
    specialSpotBadge: 'Hearthfire Shop',
    specialistBadge: 'Pavilion Bouncer',
    loreTag: 'Frontline warm-up shop with Freeze-immune aura.',
    adversarialHint: 'Hold to ignore Skald-Vyr Chill & Freeze in Act 3.',
  },
  frostpeak_spire_10: {
    specialSpotBadge: 'Spyglass Crank',
    specialistBadge: 'Prism Gunner',
    loreTag: 'Harpoon terrace calibrated straight at Skald-Vyr.',
    adversarialHint: 'Fight behind the stone ramparts against snipers.',
  },
  frostpeak_spire_11: {
    specialSpotBadge: 'Gale Launch Pad',
    specialistBadge: 'Ridge Signal-Porter',
    loreTag: 'Sure footing when dragon wings shake the spire.',
    adversarialHint: 'Link your fountain lane directly to this runway.',
  },
  frostpeak_spire_12: {
    specialSpotBadge: 'Frost-Lamp Ward',
    specialistBadge: 'Archival Warden',
    loreTag: 'Sapphire beam holds open a safe flank to (0,0).',
    adversarialHint: 'Defend the dual arches to lock your Act 3 corridor.',
  },

  // ---- Sunken Empire (Brinemantle) ----
  sunken_empire_01: {
    specialSpotBadge: 'Toppling Monarch',
    specialistBadge: 'Court Umpire',
    loreTag: 'Velvet Processional Nave under waist-deep tide.',
    adversarialHint: 'Use the outer ring to bypass central skirmishes.',
  },
  sunken_empire_02: {
    specialSpotBadge: 'Tidal Sluice Wheel',
    specialistBadge: 'Cistern Sapper',
    loreTag: 'Flooded marble cisterns flush foes down the steps.',
    adversarialHint: 'Pin enemies between the sluice and flooded pit.',
  },
  sunken_empire_03: {
    specialSpotBadge: 'Customs Booth Tap',
    specialistBadge: 'Spice Hawker',
    loreTag: 'Drowned spice-stalls and stamped promissory chests.',
    adversarialHint: 'Shoot across low velvet stanchions for free poke.',
  },
  sunken_empire_04: {
    specialSpotBadge: 'Nave Flush-Bell',
    specialistBadge: 'Basin Keeper',
    loreTag: 'Sea-cypress roots split the sunken marble nave.',
    adversarialHint: 'Rotate [T] to aim the stealth lane into midline.',
  },
  sunken_empire_05: {
    specialSpotBadge: 'Mint Semaphore',
    specialistBadge: 'Harbor Constable',
    loreTag: 'Brinemantle declared a permanent underwater tax holiday.',
    adversarialHint: 'Heraldic semaphores boost clockwise rotations.',
  },
  sunken_empire_06: {
    specialSpotBadge: 'Aqueduct Boom',
    specialistBadge: 'Customs Clerk',
    loreTag: 'Two flooded cliffs squeeze traffic onto one arch.',
    adversarialHint: 'Rotate [T] to choke an enemy push into a funnel.',
  },
  sunken_empire_07: {
    specialSpotBadge: 'Treasury Grate',
    specialistBadge: 'Imperial Bailiff',
    loreTag: 'Drowned bullion behind one echoing customs gate.',
    adversarialHint: 'High gold greed: watch the throat for 2v2 pincers.',
  },
  sunken_empire_08: {
    specialSpotBadge: 'Docket Punch-Bell',
    specialistBadge: 'Court Steward',
    loreTag: 'Three abyssal rifts in a drowned royal colosseum.',
    adversarialHint: 'Break the marble plug to collapse on XP farmers.',
  },
  sunken_empire_09: {
    specialSpotBadge: 'Exchequer Shop',
    specialistBadge: 'Vault Bouncer',
    loreTag: 'Hold the brass scales to pay half the Tithe.',
    adversarialHint: 'Forward shop plus -50% Gilded Tithe in Act 3.',
  },
  sunken_empire_10: {
    specialSpotBadge: 'Breakwater Crank',
    specialistBadge: 'Trireme Artificer',
    loreTag: 'Barnacle granite anchors you against royal surges.',
    adversarialHint: 'Claim for 80% knockback resist vs. Brinemantle.',
  },
  sunken_empire_11: {
    specialSpotBadge: 'Beacon Launch Pad',
    specialistBadge: 'Harbor Porter',
    loreTag: 'Emerald prism slings drowned champions back fast.',
    adversarialHint: 'Connect straight toward (0,0) for Act 3 tempo.',
  },
  sunken_empire_12: {
    specialSpotBadge: 'Seawall Lantern',
    specialistBadge: 'Tide Lamp-Warden',
    loreTag: 'Floating teal rings keep Collapse Fog at bay.',
    adversarialHint: 'Guard the twin arches to preserve safe extraction.',
  },
};

const TEMPLATE_FALLBACK_PLACECRAFT: Readonly<Record<TopologyTemplateId, PlacecraftCopy>> = {
  split_hedge: {
    specialSpotBadge: 'Flush-Bell',
    specialistBadge: 'Gamekeeper',
    loreTag: 'Bright main road beside a shadowed bypass.',
    adversarialHint: 'Rotate [T] to put the stealth pocket on your side.',
  },
  twin_causeway: {
    specialSpotBadge: 'Damper Wheel',
    specialistBadge: 'Hazard Sapper',
    loreTag: 'Twin masonry spans over a sunken hazard basin.',
    adversarialHint: 'Split enemy duos across the two narrow bridges.',
  },
  stanchion_arcade: {
    specialSpotBadge: 'Bargain Kiosk',
    specialistBadge: 'Hawker-Goblin',
    loreTag: 'Three cramped merchant aisles and smashable stalls.',
    adversarialHint: 'Poke over low stanchions or smash stalls for gold.',
  },
  promenade_cloister: {
    specialSpotBadge: 'Toppling Statue',
    specialistBadge: 'Duel-Umpire',
    loreTag: 'Inner dueling colonnade ringed by a safe outer lane.',
    adversarialHint: 'Topple statues to seal retreats inside the nave.',
  },
  roundabout_hub: {
    specialSpotBadge: 'Rotary Vane',
    specialistBadge: 'Traffic-Warden',
    loreTag: 'Four-exit rotary with a clockwise slipstream.',
    adversarialHint: 'Circle clockwise for +20% rotation haste.',
  },
  hourglass_choke: {
    specialSpotBadge: 'Toll-Boom Gate',
    specialistBadge: 'Toll-Keeper',
    loreTag: 'Twin chasms pinch traffic onto one 5u bridge.',
    adversarialHint: 'Rotate [T] to wall off an enemy flank lane.',
  },
  horseshoe_vault: {
    specialSpotBadge: 'Vault Grate',
    specialistBadge: 'Vault-Bailiff',
    loreTag: 'Single narrow blast-door hiding three loot alcoves.',
    adversarialHint: 'Massive Tier III gold; guard the sole exit.',
  },
  switchback_pit: {
    specialSpotBadge: 'Punch-Clock',
    specialistBadge: 'Shop-Steward',
    loreTag: 'Three spawners inside a staggered S-curve pit.',
    adversarialHint: 'Break the flank plug to open a straight ambush lane.',
  },
  ace_sanctum: {
    specialSpotBadge: 'Ace Monument',
    specialistBadge: 'Sanctum Warden',
    loreTag: 'Named World-Echo landmark shaping Act 3.',
    adversarialHint: 'Claim the Banner to unlock its Act 3 World Echo.',
  },
};

/**
 * Returns crisp <2s Draft Card Placecraft metadata for any card or draft option,
 * ready for direct consumption by the Draft Card UI and 3D hologram preview.
 */
export function getCardPlacecraftSummary(card: TopologyCardLike): CardPlacecraftSummary {
  const topologyId = resolveCardTopologyId(card);
  const aceVariant = topologyId === 'ace_sanctum' ? resolveCardAceVariant(card) : undefined;
  const template = TILE_TOPOLOGY_TEMPLATES[topologyId];
  const aceSub = aceVariant && template.aceVariants ? template.aceVariants[aceVariant] : undefined;

  const baseId = (card.archetypeId || card.id).replace(/_[a-d]$/, '');
  const copy = CARD_PLACECRAFT_BY_ID[baseId] ?? TEMPLATE_FALLBACK_PLACECRAFT[topologyId];

  return {
    topologyId,
    ...(aceVariant ? { aceVariant } : {}),
    topologyBadge: aceSub ? aceSub.badge : template.badge,
    topologyLabel: aceSub ? aceSub.label : template.label,
    specialSpotBadge: copy.specialSpotBadge,
    specialistBadge: copy.specialistBadge,
    loreTag: copy.loreTag,
    adversarialHint: copy.adversarialHint,
  };
}
