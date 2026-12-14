import {
  ACE_VISION_RADIUS,
  BEACON_VISION_RADIUS,
  COLLAPSE_VISION_MULT,
  COMBAT_REVEAL_RADIUS,
  COMBAT_REVEAL_SEC,
  FOUNTAIN_VISION_RADIUS,
  FOW_CELL_SIZE,
  FOW_GRID_SIZE,
  FOW_TOTAL_CELLS,
  FOW_WORLD_HALF,
  HERO_VISION_RADIUS,
  INTERN_VISION_BONUS_PER_STACK,
  TURRET_VISION_RADIUS,
  createFowGrid,
  encodeFowMask,
  fowCellIndex,
  getFowStateAtWorld,
  worldToFowCell,
  type FowCellState,
} from '../../../shared/fow.js';
import {
  TILE_WORLD_SIZE,
  oppositeDir,
  type CardinalDir,
  type CombatFloatingEvent,
  type GameAudioEvent,
  type GameAudioEventKind,
  type GroundTelegraphState,
  type LootState,
  type ObstacleData,
  type PlayerState,
  type ProjectileState,
  type ResourceNodeState,
  type ShrineHazardState,
  type SpineGateState,
  type SpawnerState,
  type TeamId,
  type TeamRosterStub,
  type TileData,
  type TileFeatureLiveState,
  type TileFeatureState,
  type TileLiveState,
  type WorldSnapshot,
} from '../../../shared/protocol.js';
import { TILE_FEATURE_CONFIG } from '../../../shared/tileFeatures.js';
import {
  TOPOLOGY_GRID_SIZE,
  TOPOLOGY_MASK,
  isLocalPointBlockedByTopology,
} from '../../../shared/tileTopology.js';
import { isWorldEchoId } from '../../../shared/worldBosses.js';
import { compileTopologyForTile } from '../TileGenerator.js';
import {
  MapGridAndSpineBuilder,
  getDiagonalHemisphere,
  isSpineLandmarkTile,
} from './MapGridAndSpineBuilder.js';
import type { BotEnemyRef, BotSpawnerRef, BotStrategyContext } from './botStrategy.js';

// ============================================================================
// Constants & Precomputed Raycasting LUT (Zero per-tick allocations)
// ============================================================================

export const HOSTILE_TAKEOVER_VISION_RADIUS = 12;
export const BOSS_ARENA_WARNING_VISION_RADIUS = 18;
export const BOSS_ARENA_WARNING_DURATION_SEC = 15;
export const MAX_INTERN_VISION_STACKS = 4;
export const FOW_PASSAGE_HALF_WIDTH = 9.5;

const FOW_HALF_CELL = FOW_CELL_SIZE * 0.5;
const TILE_HALF = TILE_WORLD_SIZE * 0.5;
/** Outermost 1-cell border ring of each 64u tile (`|local| >= 28` => cell center `±30`). */
const TILE_WALL_RING_MIN = TILE_HALF - FOW_CELL_SIZE;
const CENTREPIECE_LOS_MIN_RADIUS = 1.5;
const BRUSH_REVEAL_DIST_SQ =
  TILE_FEATURE_CONFIG.brushProximityReveal * TILE_FEATURE_CONFIG.brushProximityReveal;

/** 0 = transparent, 1 = solid wall/obstacle (visible when hit, blocks beyond), 2 = unplaced void. */
const LOS_OPEN = 0;
const LOS_WALL = 1;
const LOS_VOID = 2;

const RAY_COUNT = 128;
const RAY_STEP = FOW_CELL_SIZE * 0.4; // 1.6u step (< half of 4u cell)
const RAY_COS = new Float64Array(RAY_COUNT);
const RAY_SIN = new Float64Array(RAY_COUNT);
for (let i = 0; i < RAY_COUNT; i++) {
  const angle = (i / RAY_COUNT) * Math.PI * 2;
  RAY_COS[i] = Math.cos(angle);
  RAY_SIN[i] = Math.sin(angle);
}

const MAX_TEMP_REVEALS_PER_TEAM = 64;
const MAX_PROXIMITY_DETECTORS = 64;

const TALL_LOS_OBSTACLE_KINDS: ReadonlySet<ObstacleData['kind']> = new Set([
  'pillar',
  'stalagmite',
  'fallen_statue',
  'colonnade',
  'glacial_pillar',
  'fountain_basin',
  'tree',
]);

const GLOBAL_AUDIBLE_SOUND_KINDS: ReadonlySet<GameAudioEventKind> = new Set([
  'boss_spawn',
  'drawbridge_horn',
  'extraction_horn',
  'zeppelin_horn',
  'landmark_awaken',
  'chest_spawn',
]);

const DIR_OFFSET: Record<CardinalDir, readonly [number, number]> = {
  N: [0, -1],
  E: [1, 0],
  S: [0, 1],
  W: [-1, 0],
};

// ============================================================================
// Public Interfaces
// ============================================================================

export interface FowDynamicObstacle {
  x: number;
  z: number;
  radius: number;
  kind?: ObstacleData['kind'];
  scale?: number;
  expiresAt?: number;
  hp?: number;
}

export interface FowTempReveal {
  x: number;
  z: number;
  radius: number;
  ttl: number;
}

export interface FowSignalBeaconRef {
  x: number;
  z: number;
  ownerTeam: TeamId | null;
  active: boolean;
}

export interface ExploredTileMemoryEntry {
  tileId: string;
  tile: TileData;
  spawners: Map<string, SpawnerState>;
  shrines: Map<string, ShrineHazardState>;
  resources: Map<string, ResourceNodeState>;
  tileFeatures: Map<string, TileFeatureState>;
  lastSeenAtSec: number;
}

export interface TeamVisionInputs {
  players: Iterable<PlayerState>;
  tiles: ReadonlyMap<string, TileData>;
  spineGates?: SpineGateState;
  telegraphs?: Iterable<GroundTelegraphState>;
  tileFeatures?: Iterable<TileFeatureState>;
  featureOwnerTeamById?: ReadonlyMap<string, TeamId> | Record<string, TeamId>;
  signalBeacons?: Iterable<FowSignalBeaconRef>;
  tempReveals?: Iterable<FowTempReveal>;
  spawners?: Iterable<SpawnerState>;
  shrines?: Iterable<ShrineHazardState>;
  resources?: Iterable<ResourceNodeState>;
  nowSec?: number;
  dt?: number;
  dynamicObstacles?: ReadonlyArray<FowDynamicObstacle>;
}

export interface FilterSnapshotOptions {
  deadEnemyIds?: string[];
  deadEnemyPositions?: ReadonlyMap<string, { x: number; z: number }>;
  brushRevealTimers?: ReadonlyMap<string, number> | Record<string, number>;
  playerTeamById?: ReadonlyMap<string, TeamId>;
  spineGates?: SpineGateState;
  includeAdjacentOpenExitNeighbors?: boolean;
}

export interface FilterTilesOptions {
  includeAdjacentOpenExitNeighbors?: boolean;
}

export interface FilterBotContextOptions {
  brushRevealTimers?: ReadonlyMap<string, number> | Record<string, number>;
  spineGates?: SpineGateState;
  includeAdjacentOpenExitNeighbors?: boolean;
}

export interface TeamFowState {
  visionGrid: Uint8Array;
  exploredGrid: Uint8Array;
  stateGrid: Uint8Array;
  fowRevision: number;
  tilesRevision: number;
  exploredMemory: Map<string, ExploredTileMemoryEntry>;
}

// ============================================================================
// Pure Helpers
// ============================================================================

/**
 * Returns true if an obstacle blocks Fog-of-War Line of Sight.
 * Tall solid geometry (`pillar`, `stalagmite`, toppled `fallen_statue`, `colonnade`,
 * `glacial_pillar`, `fountain_basin`, and `centrepiece` >= 1.5u) blocks LoS.
 * Low props (`brazier`, `market_stall`, `deadfall_log`, standing `statue`, etc.) do not.
 */
export function isTallLosObstacle(
  obs: Pick<ObstacleData, 'kind' | 'radius' | 'scale' | 'expiresAt' | 'hp'>,
  nowMs?: number
): boolean {
  if (obs.hp !== undefined && obs.hp <= 0) return false;
  if (nowMs !== undefined && obs.expiresAt !== undefined && obs.expiresAt <= nowMs) return false;
  if (TALL_LOS_OBSTACLE_KINDS.has(obs.kind)) return true;
  if (obs.kind === 'centrepiece') {
    return obs.radius * (obs.scale ?? 1) >= CENTREPIECE_LOS_MIN_RADIUS;
  }
  return false;
}

/**
 * Computes effective vision radius for a living allied hero, accounting for:
 * - Barnaby Intern bonus (+1.5u per stack, max 4 stacks, disabled during audit strike)
 * - Act 3 Warning/Collapsed tile penalty (* 0.6)
 * Sanctum Vault keepsakes (`relicId`) are 100% cosmetic and never modify vision radius.
 */
export function computeHeroVisionRadius(
  hero: Pick<PlayerState, 'internStacks' | 'auditStrikeTimer'> & { relicId?: PlayerState['relicId'] },
  currentTile?: Pick<TileData, 'collapseState'> | null
): number {
  const internStacks =
    (hero.auditStrikeTimer ?? 0) > 0
      ? 0
      : Math.min(MAX_INTERN_VISION_STACKS, Math.max(0, hero.internStacks ?? 0));
  const internBonus = internStacks * INTERN_VISION_BONUS_PER_STACK;
  const collapseMult =
    currentTile && (currentTile.collapseState === 'warning' || currentTile.collapseState === 'collapsed')
      ? COLLAPSE_VISION_MULT
      : 1;
  return (HERO_VISION_RADIUS + internBonus) * collapseMult;
}

/**
 * Strips sensitive fields (`pendingDraft`, `cards`, `gold`, `skillNodes`, etc.) from a visible
 * rival hero snapshot so client memory cannot inspect rival economy, builds, or sabotage hand.
 */
export function sanitizeVisibleRivalPlayer(player: PlayerState): PlayerState {
  return {
    ...player,
    gold: 0,
    bankedScore: 0,
    cards: [],
    pendingDraft: null,
    skillNodes: [],
    skillPoints: 0,
    shopCooldowns: undefined,
  };
}

function getTimerFromLookup(
  lookup: ReadonlyMap<string, number> | Record<string, number> | undefined,
  id: string
): number {
  if (!lookup) return 0;
  if (lookup instanceof Map) return lookup.get(id) ?? 0;
  return (lookup as Record<string, number>)[id] ?? 0;
}

function getTeamFromLookup(
  lookup: ReadonlyMap<string, TeamId> | Record<string, TeamId> | undefined,
  id: string
): TeamId | undefined {
  if (!lookup) return undefined;
  if (lookup instanceof Map) return lookup.get(id);
  return (lookup as Record<string, TeamId>)[id];
}

function findPlayerTeam(players: Iterable<PlayerState>, playerId: string): TeamId | undefined {
  for (const p of players) {
    if (p.id === playerId) return p.team;
  }
  return undefined;
}

function isAceLandmarkTile(tile: TileData): boolean {
  if (isSpineLandmarkTile(tile)) return false;
  return tile.pokerRole === 'ace_landmark' || isWorldEchoId(tile.lateGameDynamic);
}

function cloneTileDataShallow(t: TileData): TileData {
  return {
    ...t,
    exits: [...t.exits],
    edgeFeatures: { ...t.edgeFeatures },
    obstacles: t.obstacles.map((o) => ({ ...o })),
    fogAnchorSpawnerIds: t.fogAnchorSpawnerIds ? [...t.fogAnchorSpawnerIds] : undefined,
    bannerOffset: t.bannerOffset ? { ...t.bannerOffset } : undefined,
  };
}

function syncTileFieldsInPlace(dst: TileData, src: TileData): boolean {
  let changed = false;
  if (dst.owner !== src.owner) {
    dst.owner = src.owner;
    changed = true;
  }
  if (dst.bannerHp !== src.bannerHp) {
    dst.bannerHp = src.bannerHp;
    changed = true;
  }
  if (dst.bannerMaxHp !== src.bannerMaxHp) {
    dst.bannerMaxHp = src.bannerMaxHp;
    changed = true;
  }
  if (dst.chestOpened !== src.chestOpened) {
    dst.chestOpened = src.chestOpened;
    changed = true;
  }
  if (dst.chestActive !== src.chestActive) {
    dst.chestActive = src.chestActive;
    changed = true;
  }
  if (dst.chestLocked !== src.chestLocked) {
    dst.chestLocked = src.chestLocked;
    changed = true;
  }
  if (dst.chestGuardsRemaining !== src.chestGuardsRemaining) {
    dst.chestGuardsRemaining = src.chestGuardsRemaining;
    changed = true;
  }
  if (dst.collapseState !== src.collapseState) {
    dst.collapseState = src.collapseState;
    changed = true;
  }
  if (dst.midGameAwakened !== src.midGameAwakened) {
    dst.midGameAwakened = src.midGameAwakened;
    changed = true;
  }
  if (dst.lateGameAwakened !== src.lateGameAwakened) {
    dst.lateGameAwakened = src.lateGameAwakened;
    changed = true;
  }
  if (dst.crownCacheAvailable !== src.crownCacheAvailable) {
    dst.crownCacheAvailable = src.crownCacheAvailable;
    changed = true;
  }
  if (dst.crownCacheClaimed !== src.crownCacheClaimed) {
    dst.crownCacheClaimed = src.crownCacheClaimed;
    changed = true;
  }
  if (dst.corrupted !== src.corrupted) {
    dst.corrupted = src.corrupted;
    changed = true;
  }
  if (dst.fogState !== src.fogState) {
    dst.fogState = src.fogState;
    changed = true;
  }
  if (dst.obstacles.length !== src.obstacles.length) {
    dst.obstacles = src.obstacles.map((o) => ({ ...o }));
    changed = true;
  }
  return changed;
}

// ============================================================================
// FogOfWarSystem
// ============================================================================

interface TempRevealPool {
  xs: Float64Array;
  zs: Float64Array;
  radii: Float64Array;
  ttls: Float64Array;
  count: number;
}

function createTempRevealPool(): TempRevealPool {
  return {
    xs: new Float64Array(MAX_TEMP_REVEALS_PER_TEAM),
    zs: new Float64Array(MAX_TEMP_REVEALS_PER_TEAM),
    radii: new Float64Array(MAX_TEMP_REVEALS_PER_TEAM),
    ttls: new Float64Array(MAX_TEMP_REVEALS_PER_TEAM),
    count: 0,
  };
}

/**
 * Authoritative Server Fog-of-War & Explored Tile Memory System.
 *
 * Grid alignment: `112x112` cells of `4u` (`[-224, +224)` in X/Z), matching `shared/fow.ts`
 * and enclosing the `19`-socket `TILE_SIZE=64` hex-diamond (`[-160, +160]`).
 *
 * Designed for zero per-tick GC in hot paths (`rebuildLosBlockedGrid` & `updateTeamVision`
 * operate strictly on pre-allocated `Uint8Array` / `Float64Array` buffers).
 */
export class FogOfWarSystem {
  /** Shared world Line-of-Sight occlusion grid (0 = open, 1 = wall/obstacle, 2 = void). */
  public readonly losBlockedGrid = new Uint8Array(FOW_TOTAL_CELLS);
  private losInitialized = false;

  private readonly teams: Record<TeamId, TeamFowState>;
  private readonly tempReveals: Record<TeamId, TempRevealPool>;
  private readonly proximityDetectorsX: Record<TeamId, Float64Array>;
  private readonly proximityDetectorsZ: Record<TeamId, Float64Array>;
  private readonly proximityDetectorCount: Record<TeamId, number>;

  /** Pre-allocated scratch buffers for snapshot/memory refreshes (avoids per-tick Map/Set churn). */
  private readonly seenIdsScratch = new Set<string>();
  private readonly visibleTilesScratch = new Set<string>();

  constructor() {
    this.teams = {
      crimson: {
        visionGrid: createFowGrid(0),
        exploredGrid: createFowGrid(0),
        stateGrid: createFowGrid(0),
        fowRevision: 0,
        tilesRevision: 0,
        exploredMemory: new Map(),
      },
      cobalt: {
        visionGrid: createFowGrid(0),
        exploredGrid: createFowGrid(0),
        stateGrid: createFowGrid(0),
        fowRevision: 0,
        tilesRevision: 0,
        exploredMemory: new Map(),
      },
    };
    this.tempReveals = {
      crimson: createTempRevealPool(),
      cobalt: createTempRevealPool(),
    };
    this.proximityDetectorsX = {
      crimson: new Float64Array(MAX_PROXIMITY_DETECTORS),
      cobalt: new Float64Array(MAX_PROXIMITY_DETECTORS),
    };
    this.proximityDetectorsZ = {
      crimson: new Float64Array(MAX_PROXIMITY_DETECTORS),
      cobalt: new Float64Array(MAX_PROXIMITY_DETECTORS),
    };
    this.proximityDetectorCount = {
      crimson: 0,
      cobalt: 0,
    };
  }

  public getTeamState(team: TeamId): TeamFowState {
    return this.teams[team];
  }

  public getVisionGrid(team: TeamId): Uint8Array {
    return this.teams[team].visionGrid;
  }

  public getExploredGrid(team: TeamId): Uint8Array {
    return this.teams[team].exploredGrid;
  }

  public getStateGrid(team: TeamId): Uint8Array {
    return this.teams[team].stateGrid;
  }

  public getFowRevision(team: TeamId): number {
    return this.teams[team].fowRevision;
  }

  public getTilesRevision(team: TeamId): number {
    return this.teams[team].tilesRevision;
  }

  public bumpTilesRevision(team: TeamId): number {
    this.teams[team].tilesRevision += 1;
    return this.teams[team].tilesRevision;
  }

  public getExploredTileMemory(team: TeamId): Map<string, ExploredTileMemoryEntry> {
    return this.teams[team].exploredMemory;
  }

  /**
   * Resets all FoW grids, revisions, temp reveals, and ExploredTileMemory for a new match.
   */
  public reset(): void {
    this.losBlockedGrid.fill(LOS_VOID);
    this.losInitialized = false;
    for (const team of ['crimson', 'cobalt'] as const) {
      const t = this.teams[team];
      t.visionGrid.fill(0);
      t.exploredGrid.fill(0);
      t.stateGrid.fill(0);
      t.fowRevision = 0;
      t.tilesRevision = 0;
      t.exploredMemory.clear();
      this.tempReveals[team].count = 0;
      this.proximityDetectorCount[team] = 0;
    }
  }

  /**
   * Adds a timed vision reveal for `team` (e.g. combat reveal `6u` for `2.5s`,
   * or Act 3 Boss Arena Warning `18u` for `15s` at `(0,0)`).
   */
  public addTempReveal(
    team: TeamId,
    x: number,
    z: number,
    radius: number,
    durationSec: number
  ): void {
    if (durationSec <= 0 || radius <= 0) return;
    const pool = this.tempReveals[team];
    // Refresh matching nearby reveal instead of growing pool
    for (let i = 0; i < pool.count; i++) {
      const dx = pool.xs[i] - x;
      const dz = pool.zs[i] - z;
      if (dx * dx + dz * dz <= 4 && Math.abs(pool.radii[i] - radius) < 0.5) {
        if (durationSec > pool.ttls[i]) pool.ttls[i] = durationSec;
        return;
      }
    }
    if (pool.count >= MAX_TEMP_REVEALS_PER_TEAM) {
      // Overwrite the oldest/shortest-remaining reveal
      let minIdx = 0;
      for (let i = 1; i < pool.count; i++) {
        if (pool.ttls[i] < pool.ttls[minIdx]) minIdx = i;
      }
      pool.xs[minIdx] = x;
      pool.zs[minIdx] = z;
      pool.radii[minIdx] = radius;
      pool.ttls[minIdx] = durationSec;
      return;
    }
    const idx = pool.count++;
    pool.xs[idx] = x;
    pool.zs[idx] = z;
    pool.radii[idx] = radius;
    pool.ttls[idx] = durationSec;
  }

  /**
   * Records a brief combat reveal (`6u` for `2.5s` by default) for `observerTeam`
   * when an unseen attacker damages them or opens fire from fog/brush.
   */
  public recordCombatReveal(
    observerTeam: TeamId,
    x: number,
    z: number,
    radius = COMBAT_REVEAL_RADIUS,
    durationSec = COMBAT_REVEAL_SEC
  ): void {
    this.addTempReveal(observerTeam, x, z, radius, durationSec);
  }

  /**
   * Triggers the Act 3 Boss Arena Warning reveal (`18u` at `(0,0)` for `15s`) for both teams.
   */
  public triggerBossArenaWarningReveal(
    x = 0,
    z = 0,
    durationSec = BOSS_ARENA_WARNING_DURATION_SEC,
    radius = BOSS_ARENA_WARNING_VISION_RADIUS
  ): void {
    this.addTempReveal('crimson', x, z, radius, durationSec);
    this.addTempReveal('cobalt', x, z, radius, durationSec);
  }

  /**
   * Advances and expires internal timed `tempReveals` in-place (zero allocations).
   */
  public stepTempReveals(dt: number): void {
    if (dt <= 0) return;
    for (const team of ['crimson', 'cobalt'] as const) {
      this.stepTeamTempReveals(team, dt);
    }
  }

  private stepTeamTempReveals(team: TeamId, dt: number): void {
    const pool = this.tempReveals[team];
    let i = 0;
    while (i < pool.count) {
      pool.ttls[i] -= dt;
      if (pool.ttls[i] <= 0) {
        const last = --pool.count;
        if (i < last) {
          pool.xs[i] = pool.xs[last];
          pool.zs[i] = pool.zs[last];
          pool.radii[i] = pool.radii[last];
          pool.ttls[i] = pool.ttls[last];
        }
      } else {
        i++;
      }
    }
  }

  /**
   * Rebuilds the shared 112x112 LoS occlusion grid from placed tiles, spine gates,
   * and optional dynamic obstacles (e.g. Boss Glacial Spire ice pillars).
   *
   * Marks:
   * - Unplaced void (`LOS_VOID = 2`)
   * - Closed tile borders outside `19u` doorways (`passageHalfWidth = 9.5`) (`LOS_WALL = 1`)
   * - Act 1 raised `(0,0)` drawbridge edges when `!spineGates.drawbridgeLowered` (`LOS_WALL = 1`)
   * - Tall solid obstacles (`pillar`, `stalagmite`, `fallen_statue`, `colonnade`,
   *   `glacial_pillar`, `fountain_basin`, `centrepiece` with radius >= 1.5; NOT low props)
   */
  public rebuildLosBlockedGrid(
    tiles: ReadonlyMap<string, TileData>,
    spineGates: SpineGateState,
    dynamicObstacles?: ReadonlyArray<FowDynamicObstacle>,
    nowMs?: number,
    openFeatureIdsByTile?: ReadonlyMap<string, ReadonlySet<string>>,
    closedFeatureIdsByTile?: ReadonlyMap<string, ReadonlySet<string>>
  ): void {
    const grid = this.losBlockedGrid;
    grid.fill(LOS_VOID);
    this.losInitialized = true;

    const cellsPerTile = TILE_WORLD_SIZE / FOW_CELL_SIZE; // 16
    const drawbridgeOpen = spineGates.drawbridgeLowered;
    const effectiveNowMs = nowMs ?? Date.now();

    for (const tile of tiles.values()) {
      const tileCenterX = tile.gridX * TILE_WORLD_SIZE;
      const tileCenterZ = tile.gridZ * TILE_WORLD_SIZE;
      const isDrawbridge = tile.biome === 'drawbridge' || tile.spineRole === 'drawbridge';
      const compiledTopology = compileTopologyForTile(tile);
      const openFeatIds = openFeatureIdsByTile?.get(tile.id);
      const closedFeatIds =
        tile.collapseState === 'warning' || tile.collapseState === 'collapsed'
          ? undefined
          : closedFeatureIdsByTile?.get(tile.id);
      const hasDynamicTopologyFeatures = Boolean(
        (openFeatIds && openFeatIds.size > 0) || (closedFeatIds && closedFeatIds.size > 0)
      );

      // Determine which 4 cardinal edges have an open 19u doorway
      const openN = this.isEdgeDoorwayOpen(tile, tiles, 'N', drawbridgeOpen);
      const openE = this.isEdgeDoorwayOpen(tile, tiles, 'E', drawbridgeOpen);
      const openS = this.isEdgeDoorwayOpen(tile, tiles, 'S', drawbridgeOpen);
      const openW = this.isEdgeDoorwayOpen(tile, tiles, 'W', drawbridgeOpen);

      const startCx = Math.floor((tileCenterX - TILE_HALF + FOW_WORLD_HALF) / FOW_CELL_SIZE);
      const startCz = Math.floor((tileCenterZ - TILE_HALF + FOW_WORLD_HALF) / FOW_CELL_SIZE);

      for (let dz = 0; dz < cellsPerTile; dz++) {
        const cz = startCz + dz;
        if (cz < 0 || cz >= FOW_GRID_SIZE) continue;
        const wz = -FOW_WORLD_HALF + (cz + 0.5) * FOW_CELL_SIZE;
        const localZ = wz - tileCenterZ;
        const onNorthEdge = localZ <= -TILE_WALL_RING_MIN;
        const onSouthEdge = localZ >= TILE_WALL_RING_MIN;

        for (let dx = 0; dx < cellsPerTile; dx++) {
          const cx = startCx + dx;
          if (cx < 0 || cx >= FOW_GRID_SIZE) continue;
          const wx = -FOW_WORLD_HALF + (cx + 0.5) * FOW_CELL_SIZE;
          const localX = wx - tileCenterX;
          const onWestEdge = localX <= -TILE_WALL_RING_MIN;
          const onEastEdge = localX >= TILE_WALL_RING_MIN;

          const idx = cz * FOW_GRID_SIZE + cx;

          // If drawbridge is raised, seal all edges of (0,0) and keep interior dark/sealed
          if (isDrawbridge && !drawbridgeOpen) {
            grid[idx] = LOS_WALL;
            continue;
          }

          let blocked = false;
          if (onNorthEdge) {
            if (!openN || Math.abs(localX) > FOW_PASSAGE_HALF_WIDTH) blocked = true;
          }
          if (!blocked && onSouthEdge) {
            if (!openS || Math.abs(localX) > FOW_PASSAGE_HALF_WIDTH) blocked = true;
          }
          if (!blocked && onWestEdge) {
            if (!openW || Math.abs(localZ) > FOW_PASSAGE_HALF_WIDTH) blocked = true;
          }
          if (!blocked && onEastEdge) {
            if (!openE || Math.abs(localZ) > FOW_PASSAGE_HALF_WIDTH) blocked = true;
          }

          // Stamp compiled 16x16 TOPOLOGY_MASK.LOS bitmask directly (1-to-1 with FOW_CELL_SIZE = 4).
          // Low half_cover and chasm_pit omit MASK.LOS so sightlines remain open across pits & parapets.
          if (!blocked && compiledTopology !== null) {
            if (hasDynamicTopologyFeatures) {
              if (
                isLocalPointBlockedByTopology(
                  compiledTopology,
                  localX,
                  localZ,
                  FOW_HALF_CELL * 0.35,
                  TOPOLOGY_MASK.LOS,
                  openFeatIds,
                  closedFeatIds
                )
              ) {
                blocked = true;
              }
            } else if ((compiledTopology.grid[dz * TOPOLOGY_GRID_SIZE + dx] & TOPOLOGY_MASK.LOS) !== 0) {
              blocked = true;
            }
          }

          grid[idx] = blocked ? LOS_WALL : LOS_OPEN;
        }
      }

      // Rasterize tall solid tile obstacles
      for (let i = 0; i < tile.obstacles.length; i++) {
        const obs = tile.obstacles[i];
        if (!isTallLosObstacle(obs, effectiveNowMs)) continue;
        const r = obs.radius * (obs.scale ?? 1);
        this.markCircleBlocked(tileCenterX + obs.x, tileCenterZ + obs.z, r);
      }
    }

    if (dynamicObstacles) {
      for (let i = 0; i < dynamicObstacles.length; i++) {
        const obs = dynamicObstacles[i];
        const kind = obs.kind ?? 'glacial_pillar';
        if (
          !isTallLosObstacle(
            {
              kind,
              radius: obs.radius,
              scale: obs.scale ?? 1,
              expiresAt: obs.expiresAt,
              hp: obs.hp,
            },
            effectiveNowMs
          )
        ) {
          continue;
        }
        this.markCircleBlocked(obs.x, obs.z, obs.radius * (obs.scale ?? 1));
      }
    }
  }

  private isEdgeDoorwayOpen(
    tile: TileData,
    tiles: ReadonlyMap<string, TileData>,
    dir: CardinalDir,
    drawbridgeOpen: boolean
  ): boolean {
    if (!tile.exits.includes(dir)) return false;
    const isSelfDrawbridge = tile.biome === 'drawbridge' || tile.spineRole === 'drawbridge';
    if (isSelfDrawbridge && !drawbridgeOpen) return false;
    const [dx, dz] = DIR_OFFSET[dir];
    const neighbor = tiles.get(`${tile.gridX + dx},${tile.gridZ + dz}`);
    if (!neighbor) return false;
    const isNeighborDrawbridge =
      neighbor.biome === 'drawbridge' || neighbor.spineRole === 'drawbridge';
    if (isNeighborDrawbridge && !drawbridgeOpen) return false;
    return neighbor.exits.includes(oppositeDir(dir));
  }

  private markCircleBlocked(wx: number, wz: number, radius: number): void {
    const r = Math.max(0.1, radius);
    const minCx = Math.max(0, Math.floor((wx - r + FOW_WORLD_HALF) / FOW_CELL_SIZE));
    const maxCx = Math.min(FOW_GRID_SIZE - 1, Math.floor((wx + r + FOW_WORLD_HALF) / FOW_CELL_SIZE));
    const minCz = Math.max(0, Math.floor((wz - r + FOW_WORLD_HALF) / FOW_CELL_SIZE));
    const maxCz = Math.min(FOW_GRID_SIZE - 1, Math.floor((wz + r + FOW_WORLD_HALF) / FOW_CELL_SIZE));
    const rSq = r * r;

    for (let cz = minCz; cz <= maxCz; cz++) {
      const cellZ = -FOW_WORLD_HALF + (cz + 0.5) * FOW_CELL_SIZE;
      const dz = Math.max(0, Math.abs(cellZ - wz) - FOW_HALF_CELL);
      const dzSq = dz * dz;
      for (let cx = minCx; cx <= maxCx; cx++) {
        const cellX = -FOW_WORLD_HALF + (cx + 0.5) * FOW_CELL_SIZE;
        const dx = Math.max(0, Math.abs(cellX - wx) - FOW_HALF_CELL);
        if (dx * dx + dzSq <= rSq) {
          const idx = cz * FOW_GRID_SIZE + cx;
          if (this.losBlockedGrid[idx] !== LOS_VOID) {
            this.losBlockedGrid[idx] = LOS_WALL;
          }
        }
      }
    }
  }

  /**
   * Updates `team`'s vision grid, monotonic explored grid, combined state grid (`0|1|2`),
   * `fowRevision`, and `ExploredTileMemory`.
   *
   * Zero per-tick heap allocations in the raycasting / grid latching loop.
   */
  public updateTeamVision(team: TeamId, inputs: TeamVisionInputs): void {
    if (!this.losInitialized || inputs.dynamicObstacles !== undefined) {
      const gates: SpineGateState = inputs.spineGates ?? {
        drawbridgeLowered: true,
        drawbridgeDropProgress: 1,
        bossTransitionUnlocked: false,
        zeppelinUnlocked: false,
        btBossDamageByTeam: { crimson: 0, cobalt: 0 },
        btBossAdvantageTeam: null,
      };
      this.rebuildLosBlockedGrid(inputs.tiles, gates, inputs.dynamicObstacles);
    }

    if (inputs.dt !== undefined && inputs.dt > 0) {
      this.stepTeamTempReveals(team, inputs.dt);
    }

    const teamState = this.teams[team];
    const visionGrid = teamState.visionGrid;
    const exploredGrid = teamState.exploredGrid;
    const stateGrid = teamState.stateGrid;

    visionGrid.fill(0);
    this.proximityDetectorCount[team] = 0;

    // 1. Team Sanctum Fountain
    const fountain = MapGridAndSpineBuilder.getTeamFountainWorldPos(team);
    this.castVisionRayFan(visionGrid, fountain.x, fountain.z, FOUNTAIN_VISION_RADIUS);

    // 2. Living Allied Heroes (+ Intern bonus, Collapse Vision Mult; Vault keepsakes are cosmetic-only)
    for (const p of inputs.players) {
      if (p.team !== team || p.respawnTimer > 0 || p.extracted) continue;
      this.recordProximityDetector(team, p.x, p.z);
      const gx = Math.round(p.x / TILE_WORLD_SIZE);
      const gz = Math.round(p.z / TILE_WORLD_SIZE);
      const curTile = inputs.tiles.get(`${gx},${gz}`);
      const radius = computeHeroVisionRadius(p, curTile);
      this.castVisionRayFan(visionGrid, p.x, p.z, radius);
    }

    // 3. Owned active Banner Turrets & Claimed non-collapsed Ace Landmarks
    for (const tile of inputs.tiles.values()) {
      if (tile.collapseState === 'collapsed') continue;
      if (tile.owner === team) {
        if (tile.bannerHp > 0) {
          const bx = tile.gridX * TILE_WORLD_SIZE + tile.bannerX;
          const bz = tile.gridZ * TILE_WORLD_SIZE + tile.bannerZ;
          this.recordProximityDetector(team, bx, bz);
          this.castVisionRayFan(visionGrid, bx, bz, TURRET_VISION_RADIUS);
        }
        if (isAceLandmarkTile(tile)) {
          const tx = tile.gridX * TILE_WORLD_SIZE;
          const tz = tile.gridZ * TILE_WORLD_SIZE;
          this.castVisionRayFan(visionGrid, tx, tz, ACE_VISION_RADIUS);
        }
      }
    }

    // 4. Active Signal Beacons activated by this team
    if (inputs.signalBeacons) {
      for (const b of inputs.signalBeacons) {
        if (b.active && b.ownerTeam === team) {
          this.castVisionRayFan(visionGrid, b.x, b.z, BEACON_VISION_RADIUS);
        }
      }
    }
    if (inputs.tileFeatures && inputs.featureOwnerTeamById) {
      for (const f of inputs.tileFeatures) {
        if (f.kind === 'signal_beacon' && f.phase === 'active') {
          const ownerTeam = getTeamFromLookup(inputs.featureOwnerTeamById, f.id);
          if (ownerTeam === team) {
            this.castVisionRayFan(visionGrid, f.x, f.z, BEACON_VISION_RADIUS);
          }
        }
      }
    }

    // 5. Active Hostile Takeover telegraphs & Boss Arena Warning telegraphs
    if (inputs.telegraphs) {
      for (const tg of inputs.telegraphs) {
        if (tg.ttl <= 0) continue;
        if (tg.kind === 'hostile_takeover' || tg.kind === 'auditor_takeover') {
          if (findPlayerTeam(inputs.players, tg.ownerId) === team) {
            this.castVisionRayFan(visionGrid, tg.x, tg.z, HOSTILE_TAKEOVER_VISION_RADIUS);
          }
        } else if (tg.kind === 'boss_arena_warning') {
          this.castVisionRayFan(visionGrid, tg.x, tg.z, BOSS_ARENA_WARNING_VISION_RADIUS);
        }
      }
    }

    // 6. Timed tempReveals (combat reveals + Act 3 Boss Arena Warning)
    const pool = this.tempReveals[team];
    for (let i = 0; i < pool.count; i++) {
      this.castVisionRayFan(visionGrid, pool.xs[i], pool.zs[i], pool.radii[i]);
    }
    if (inputs.tempReveals) {
      for (const tr of inputs.tempReveals) {
        if (tr.ttl > 0 && tr.radius > 0) {
          this.castVisionRayFan(visionGrid, tr.x, tr.z, tr.radius);
        }
      }
    }

    // 7. Latch exploredGrid and update combined stateGrid + fowRevision
    let changed = false;
    for (let i = 0; i < FOW_TOTAL_CELLS; i++) {
      const v = visionGrid[i];
      if (v !== 0) exploredGrid[i] = 1;
      const nextState: FowCellState = v !== 0 ? 2 : exploredGrid[i] !== 0 ? 1 : 0;
      if (stateGrid[i] !== nextState) {
        stateGrid[i] = nextState;
        changed = true;
      }
    }
    if (changed) {
      teamState.fowRevision += 1;
    }

    // 8. Refresh ExploredTileMemory for tiles & objects currently in active vision
    this.refreshExploredMemoryForTeam(team, inputs);
  }

  private recordProximityDetector(team: TeamId, x: number, z: number): void {
    const count = this.proximityDetectorCount[team];
    if (count >= MAX_PROXIMITY_DETECTORS) return;
    this.proximityDetectorsX[team][count] = x;
    this.proximityDetectorsZ[team][count] = z;
    this.proximityDetectorCount[team] = count + 1;
  }

  /**
   * 2D raycast fan over the 112x112 `losBlockedGrid`.
   * Zero allocations; terminates rays on solid walls/obstacles after revealing the wall cell,
   * stops before unplaced void, and prevents diagonal corner-peeking.
   */
  private castVisionRayFan(
    visionGrid: Uint8Array,
    sx: number,
    sz: number,
    radius: number
  ): void {
    if (radius <= 0) return;
    const { cx: startCx, cz: startCz } = worldToFowCell(sx, sz);
    const startIdx = fowCellIndex(startCx, startCz);
    if (this.losBlockedGrid[startIdx] !== LOS_VOID) {
      visionGrid[startIdx] = 1;
    }

    const los = this.losBlockedGrid;
    for (let r = 0; r < RAY_COUNT; r++) {
      const cosA = RAY_COS[r];
      const sinA = RAY_SIN[r];
      let prevCx = startCx;
      let prevCz = startCz;
      let dist = RAY_STEP;
      let done = false;

      while (!done) {
        const clampedDist = dist >= radius ? radius : dist;
        if (dist >= radius) done = true;

        const wx = sx + cosA * clampedDist;
        const wz = sz + sinA * clampedDist;
        if (
          wx < -FOW_WORLD_HALF ||
          wx >= FOW_WORLD_HALF ||
          wz < -FOW_WORLD_HALF ||
          wz >= FOW_WORLD_HALF
        ) {
          break;
        }

        const cx = ((wx + FOW_WORLD_HALF) / FOW_CELL_SIZE) | 0;
        const cz = ((wz + FOW_WORLD_HALF) / FOW_CELL_SIZE) | 0;
        if (cx < 0 || cx >= FOW_GRID_SIZE || cz < 0 || cz >= FOW_GRID_SIZE) break;

        if (cx !== prevCx || cz !== prevCz) {
          // Block diagonal corner-peeking when both orthogonal corner neighbors block LoS
          if (cx !== prevCx && cz !== prevCz) {
            const c1 = los[prevCz * FOW_GRID_SIZE + cx];
            const c2 = los[cz * FOW_GRID_SIZE + prevCx];
            if (c1 !== LOS_OPEN && c2 !== LOS_OPEN) {
              break;
            }
          }

          const idx = cz * FOW_GRID_SIZE + cx;
          const cellLos = los[idx];
          if (cellLos === LOS_VOID) {
            break;
          }
          visionGrid[idx] = 1;
          if (cellLos === LOS_WALL) {
            break;
          }
          prevCx = cx;
          prevCz = cz;
        }

        dist += RAY_STEP;
      }
    }
  }

  /**
   * Refreshes `ExploredTileMemory` for any tile/entity currently inside active vision.
   * Tiles outside active vision keep their frozen last-known snapshots untouched.
   */
  private refreshExploredMemoryForTeam(team: TeamId, inputs: TeamVisionInputs): void {
    const teamState = this.teams[team];
    const memory = teamState.exploredMemory;
    const nowSec = inputs.nowSec ?? 0;
    const visibleTiles = this.visibleTilesScratch;
    visibleTiles.clear();
    let tilesMemoryChanged = false;

    for (const tile of inputs.tiles.values()) {
      if (this.isTileInActiveVision(team, tile)) {
        visibleTiles.add(tile.id);
        let entry = memory.get(tile.id);
        if (!entry) {
          entry = {
            tileId: tile.id,
            tile: cloneTileDataShallow(tile),
            spawners: new Map(),
            shrines: new Map(),
            resources: new Map(),
            tileFeatures: new Map(),
            lastSeenAtSec: nowSec,
          };
          memory.set(tile.id, entry);
          tilesMemoryChanged = true;
        } else {
          if (syncTileFieldsInPlace(entry.tile, tile)) {
            tilesMemoryChanged = true;
          }
          entry.lastSeenAtSec = nowSec;
        }
      }
    }

    if (inputs.spawners) {
      const seen = this.seenIdsScratch;
      seen.clear();
      for (const sp of inputs.spawners) {
        if (this.isPointVisible(team, sp.x, sp.z)) {
          seen.add(sp.id);
          const entry = this.ensureMemoryEntryForTileId(team, sp.tileId, inputs.tiles, nowSec);
          if (entry) {
            const prev = entry.spawners.get(sp.id);
            if (!prev) {
              entry.spawners.set(sp.id, { ...sp });
            } else {
              prev.hp = sp.hp;
              prev.maxHp = sp.maxHp;
              prev.awake = sp.awake;
              prev.warded = sp.warded;
              prev.wavesSent = sp.wavesSent;
              prev.maxReinforcements = sp.maxReinforcements;
              prev.halfWaveFired = sp.halfWaveFired;
            }
          }
        }
      }
      // Remove spawners that were destroyed while their position is in active vision
      for (const entry of memory.values()) {
        for (const [spId, sp] of entry.spawners) {
          if (!seen.has(spId) && this.isPointVisible(team, sp.x, sp.z)) {
            entry.spawners.delete(spId);
          }
        }
      }
    }

    if (inputs.shrines) {
      const seen = this.seenIdsScratch;
      seen.clear();
      for (const sh of inputs.shrines) {
        if (this.isPointVisible(team, sh.x, sh.z)) {
          seen.add(sh.id);
          const entry = this.ensureMemoryEntryForTileId(team, sh.tileId, inputs.tiles, nowSec);
          if (entry) {
            const prev = entry.shrines.get(sh.id);
            if (!prev) entry.shrines.set(sh.id, { ...sh });
            else prev.cooldown = sh.cooldown;
          }
        }
      }
      for (const entry of memory.values()) {
        for (const [shId, sh] of entry.shrines) {
          if (!seen.has(shId) && this.isPointVisible(team, sh.x, sh.z)) {
            entry.shrines.delete(shId);
          }
        }
      }
    }

    if (inputs.resources) {
      const seen = this.seenIdsScratch;
      seen.clear();
      for (const res of inputs.resources) {
        if (this.isPointVisible(team, res.x, res.z)) {
          seen.add(res.id);
          const entry = this.ensureMemoryEntryForTileId(team, res.tileId, inputs.tiles, nowSec);
          if (entry) {
            const prev = entry.resources.get(res.id);
            if (!prev) entry.resources.set(res.id, { ...res });
            else prev.collected = res.collected;
          }
        }
      }
      for (const entry of memory.values()) {
        for (const [resId, res] of entry.resources) {
          if (!seen.has(resId) && this.isPointVisible(team, res.x, res.z)) {
            entry.resources.delete(resId);
          }
        }
      }
    }

    if (inputs.tileFeatures) {
      const seen = this.seenIdsScratch;
      seen.clear();
      for (const tf of inputs.tileFeatures) {
        if (this.isPointVisible(team, tf.x, tf.z)) {
          seen.add(tf.id);
          const entry = this.ensureMemoryEntryForTileId(team, tf.tileId, inputs.tiles, nowSec);
          if (entry) {
            const prev = entry.tileFeatures.get(tf.id);
            if (!prev) {
              entry.tileFeatures.set(tf.id, { ...tf });
            } else {
              if (prev.phase !== tf.phase) tilesMemoryChanged = true;
              prev.hp = tf.hp;
              prev.phase = tf.phase;
              prev.timer = tf.timer;
              prev.fxX = tf.fxX;
              prev.fxZ = tf.fxZ;
              prev.angle = tf.angle;
            }
          }
        }
      }
      for (const entry of memory.values()) {
        for (const [tfId, tf] of entry.tileFeatures) {
          if (!seen.has(tfId) && this.isPointVisible(team, tf.x, tf.z)) {
            entry.tileFeatures.delete(tfId);
          }
        }
      }
    }

    if (tilesMemoryChanged) {
      teamState.tilesRevision += 1;
    }
  }

  private ensureMemoryEntryForTileId(
    team: TeamId,
    tileId: string,
    tiles: ReadonlyMap<string, TileData>,
    nowSec: number
  ): ExploredTileMemoryEntry | null {
    const memory = this.teams[team].exploredMemory;
    const existing = memory.get(tileId);
    if (existing) return existing;
    for (const t of tiles.values()) {
      if (t.id === tileId) {
        const created: ExploredTileMemoryEntry = {
          tileId: t.id,
          tile: cloneTileDataShallow(t),
          spawners: new Map(),
          shrines: new Map(),
          resources: new Map(),
          tileFeatures: new Map(),
          lastSeenAtSec: nowSec,
        };
        memory.set(tileId, created);
        this.teams[team].tilesRevision += 1;
        return created;
      }
    }
    return null;
  }

  // ============================================================================
  // Visibility Queries
  // ============================================================================

  public getCellStateAtWorld(team: TeamId, x: number, z: number): FowCellState {
    return getFowStateAtWorld(this.teams[team].stateGrid, x, z);
  }

  public isPointVisible(team: TeamId, x: number, z: number): boolean {
    return getFowStateAtWorld(this.teams[team].stateGrid, x, z) === 2;
  }

  public isPointExplored(team: TeamId, x: number, z: number): boolean {
    return getFowStateAtWorld(this.teams[team].stateGrid, x, z) >= 1;
  }

  /**
   * Glowcap Brush asymmetric visibility check:
   * - Point must be in active vision (`stateGrid === 2`)
   * - If `concealed` and `brushRevealTimer <= 0`, entity stays hidden unless an allied hero
   *   or owned active banner turret of `team` is within `4.0u` (`brushProximityReveal`).
   */
  public isEntityVisibleToTeam(
    team: TeamId,
    x: number,
    z: number,
    concealed = false,
    brushRevealTimer = 0
  ): boolean {
    if (!this.isPointVisible(team, x, z)) return false;
    if (!concealed || brushRevealTimer > 0) return true;

    const detX = this.proximityDetectorsX[team];
    const detZ = this.proximityDetectorsZ[team];
    const count = this.proximityDetectorCount[team];
    for (let i = 0; i < count; i++) {
      const dx = x - detX[i];
      const dz = z - detZ[i];
      if (dx * dx + dz * dz <= BRUSH_REVEAL_DIST_SQ) {
        return true;
      }
    }
    return false;
  }

  public isTileInActiveVision(team: TeamId, tile: TileData): boolean {
    const cx = tile.gridX * TILE_WORLD_SIZE;
    const cz = tile.gridZ * TILE_WORLD_SIZE;
    if (this.isPointVisible(team, cx, cz)) return true;
    if (this.isPointVisible(team, cx + tile.bannerX, cz + tile.bannerZ)) return true;
    return false;
  }

  public isTileExplored(team: TeamId, tile: TileData): boolean {
    if (this.teams[team].exploredMemory.has(tile.id)) return true;
    const cx = tile.gridX * TILE_WORLD_SIZE;
    const cz = tile.gridZ * TILE_WORLD_SIZE;
    if (this.isPointExplored(team, cx, cz)) return true;
    // Check 4 interior quadrant points so peeking through a doorway counts as explored
    const q = TILE_HALF * 0.5; // 16u
    return (
      this.isPointExplored(team, cx - q, cz - q) ||
      this.isPointExplored(team, cx + q, cz - q) ||
      this.isPointExplored(team, cx - q, cz + q) ||
      this.isPointExplored(team, cx + q, cz + q)
    );
  }

  // ============================================================================
  // Stage 3 Filtering Methods (GameRoom.ts & Bot Fairness)
  // ============================================================================

  /**
   * Builds FoW-safe scoreboard/HUD stubs omitting `x`, `z`, `hp`, `aimAngle`, `gold`, `cards`.
   */
  public buildTeamRoster(players: Iterable<PlayerState>): TeamRosterStub[] {
    const roster: TeamRosterStub[] = [];
    for (const p of players) {
      const maybeAssists = (p as PlayerState & { assists?: number }).assists;
      roster.push({
        id: p.id,
        name: p.name,
        team: p.team,
        heroClass: p.heroClass,
        level: p.level,
        kills: p.kills,
        deaths: p.deaths,
        assists: typeof maybeAssists === 'number' ? maybeAssists : 0,
        isBot: Boolean(p.isBot),
        respawnTimer: p.respawnTimer,
        extracted: Boolean(p.extracted),
      });
    }
    return roster;
  }

  /**
   * Returns tiles & tileFeatures visible or known to `team`:
   * - Own-half Act 1 / spine tiles (own fountain & central drawbridge; NOT rival fountain until explored)
   * - Own-team placed tiles (`placedByTeam === team`)
   * - Explored tiles (frozen from `ExploredTileMemory` when in `EXPLORED_SHROUD`)
   * - Optional adjacent open-exit neighbors when `options.includeAdjacentOpenExitNeighbors` is true
   */
  public filterTilesForTeam(
    team: TeamId,
    allTiles: ReadonlyMap<string, TileData> | Iterable<TileData>,
    allFeatures: Iterable<TileFeatureState>,
    spineGates: SpineGateState,
    options?: FilterTilesOptions
  ): { tiles: TileData[]; tileFeatures: TileFeatureState[] } {
    const tileMap = this.toTileMap(allTiles);
    const memory = this.teams[team].exploredMemory;
    const includedIds = new Set<string>();
    const outTiles: TileData[] = [];

    const ownFountainRole = team === 'crimson' ? 'red_fountain' : 'blue_fountain';

    const shouldIncludeBase = (tile: TileData): boolean => {
      if (tile.spineRole === ownFountainRole || tile.spineRole === 'drawbridge') return true;
      if (tile.placedByTeam === team) return true;
      if (!spineGates.drawbridgeLowered && getDiagonalHemisphere(tile.gridX, tile.gridZ) === team) {
        return true;
      }
      return this.isTileExplored(team, tile);
    };

    for (const tile of tileMap.values()) {
      if (!shouldIncludeBase(tile)) continue;
      includedIds.add(tile.id);
      if (this.isTileInActiveVision(team, tile)) {
        outTiles.push(tile);
      } else {
        const mem = memory.get(tile.id);
        outTiles.push(mem ? mem.tile : tile);
      }
    }

    if (options?.includeAdjacentOpenExitNeighbors) {
      const baseList = [...outTiles];
      for (const tile of baseList) {
        for (const dir of tile.exits) {
          const [dx, dz] = DIR_OFFSET[dir];
          const neighbor = tileMap.get(`${tile.gridX + dx},${tile.gridZ + dz}`);
          if (!neighbor || includedIds.has(neighbor.id)) continue;
          if (!neighbor.exits.includes(oppositeDir(dir))) continue;
          includedIds.add(neighbor.id);
          const mem = memory.get(neighbor.id);
          outTiles.push(mem ? mem.tile : neighbor);
        }
      }
    }

    // Filter tileFeatures matching included tiles (frozen from memory when in shroud)
    const outFeatures: TileFeatureState[] = [];
    for (const feat of allFeatures) {
      if (!includedIds.has(feat.tileId)) continue;
      if (this.isPointVisible(team, feat.x, feat.z)) {
        outFeatures.push(feat);
      } else if (this.isPointExplored(team, feat.x, feat.z)) {
        const mem = memory.get(feat.tileId);
        const cached = mem?.tileFeatures.get(feat.id);
        outFeatures.push(cached ?? feat);
      } else {
        // Included via own-half Act 1 / spine before direct exploration
        outFeatures.push(feat);
      }
    }

    return { tiles: outTiles, tileFeatures: outFeatures };
  }

  /**
   * Filters a raw `WorldSnapshot` strictly for `team`, preventing client maphacks:
   * - Omitted unseen/concealed rival heroes (and strips `pendingDraft`/`cards`/`gold`/`skillNodes` on visible rivals)
   * - Omitted unseen enemies (global `miniboss` status / objective / dropped Boarding Pass remain in `matchState`)
   * - Omitted unseen enemy projectiles, concealed/unseen telegraphs, unseen loot
   * - Unexplored spawners/shrines/resources omitted; explored shroud returns frozen `ExploredTileMemory` snapshots
   * - Omitted unseen `floatingEvents`/`soundEvents` (global horns kept)
   * - Unseen `tileLive` fields masked/omitted
   * - Attaches `fowMask`, `fowRevision`, `teamRoster`, and `deadEnemyIds`
   */
  public filterSnapshotForTeam(
    team: TeamId,
    rawSnapshot: WorldSnapshot,
    fullPlayers: Iterable<PlayerState>,
    options?: FilterSnapshotOptions
  ): WorldSnapshot {
    const teamState = this.teams[team];
    const memory = teamState.exploredMemory;
    const gates = options?.spineGates ?? rawSnapshot.matchState.spineGates;
    const tileMap = new Map<string, TileData>();
    const tileById = new Map<string, TileData>();
    for (const t of rawSnapshot.tiles) {
      tileMap.set(`${t.gridX},${t.gridZ}`, t);
      tileById.set(t.id, t);
    }

    let playerTeamById: ReadonlyMap<string, TeamId>;
    if (options?.playerTeamById) {
      playerTeamById = options.playerTeamById;
    } else {
      const builtMap = new Map<string, TeamId>();
      for (const p of fullPlayers) {
        builtMap.set(p.id, p.team);
      }
      playerTeamById = builtMap;
    }

    // 1. Players (allies always included; rivals only if visible & not concealed, with sensitive fields stripped)
    const filteredPlayers: PlayerState[] = [];
    for (const p of rawSnapshot.players) {
      if (p.team === team) {
        filteredPlayers.push(p);
        continue;
      }
      if (p.respawnTimer > 0 || p.extracted) continue;
      const revealTimer = getTimerFromLookup(options?.brushRevealTimers, p.id);
      if (this.isEntityVisibleToTeam(team, p.x, p.z, Boolean(p.concealed), revealTimer)) {
        filteredPlayers.push(sanitizeVisibleRivalPlayer(p));
      }
    }

    // 2. Tiles & TileFeatures
    const { tiles: filteredTiles, tileFeatures: filteredTileFeatures } = this.filterTilesForTeam(
      team,
      tileMap,
      rawSnapshot.tileFeatures,
      gates,
      { includeAdjacentOpenExitNeighbors: options?.includeAdjacentOpenExitNeighbors }
    );
    const filteredTileIds = new Set<string>(filteredTiles.map((t) => t.id));

    // 3. TileLive & TileFeatureLive
    const filteredTileLive: TileLiveState[] | undefined = rawSnapshot.tileLive
      ? []
      : undefined;
    if (filteredTileLive && rawSnapshot.tileLive) {
      for (const tl of rawSnapshot.tileLive) {
        if (!filteredTileIds.has(tl.id)) continue;
        const tile = tileById.get(tl.id);
        if (!tile) continue;
        if (this.isTileInActiveVision(team, tile)) {
          filteredTileLive.push(tl);
        } else {
          const mem = memory.get(tl.id);
          filteredTileLive.push({
            id: tl.id,
            bannerHp: mem ? mem.tile.bannerHp : tile.bannerHp,
            turretCooldown: 0,
            turretTargetId: null,
            turretTargetKind: null,
            turretYaw: undefined,
            turretHeat: 0,
            turretShotSeq: undefined,
            chestChannelProgress: 0,
            chestChannelPlayerId: null,
          });
        }
      }
    }

    const filteredTileFeatureLive: TileFeatureLiveState[] | undefined = rawSnapshot.tileFeatureLive
      ? []
      : undefined;
    if (filteredTileFeatureLive && rawSnapshot.tileFeatureLive) {
      const featById = new Map<string, TileFeatureState>();
      for (const f of rawSnapshot.tileFeatures) featById.set(f.id, f);
      for (const tfl of rawSnapshot.tileFeatureLive) {
        const feat = featById.get(tfl.id);
        if (!feat || !filteredTileIds.has(feat.tileId)) continue;
        if (this.isPointVisible(team, feat.x, feat.z)) {
          filteredTileFeatureLive.push(tfl);
        } else if (this.isPointExplored(team, feat.x, feat.z)) {
          const cached = memory.get(feat.tileId)?.tileFeatures.get(feat.id);
          filteredTileFeatureLive.push({
            id: tfl.id,
            hp: cached ? cached.hp : tfl.hp,
            timer: cached ? cached.timer : 0,
          });
        }
      }
    }

    // 4. Spawners / Shrines / Resources (live in active vision, frozen memory in shroud, omitted if unexplored)
    const filteredSpawners = this.filterMemoryEntities(
      team,
      rawSnapshot.spawners,
      memory,
      (entry) => entry.spawners
    );
    const filteredShrines = this.filterMemoryEntities(
      team,
      rawSnapshot.shrines,
      memory,
      (entry) => entry.shrines
    );
    const filteredResources = this.filterMemoryEntities(
      team,
      rawSnapshot.resources,
      memory,
      (entry) => entry.resources
    );

    // 5. Enemies (active vision only; global miniboss status remains on snapshot.miniboss / matchState)
    const filteredEnemies = rawSnapshot.enemies.filter((en) =>
      this.isPointVisible(team, en.x, en.z)
    );

    // 6. Projectiles (allied projectiles OR projectiles inside active vision)
    const filteredProjectiles: ProjectileState[] = [];
    for (const proj of rawSnapshot.projectiles) {
      const ownerTeam = playerTeamById.get(proj.ownerId);
      if (ownerTeam === team || this.isPointVisible(team, proj.x, proj.z)) {
        filteredProjectiles.push(proj);
      }
    }

    // 7. Telegraphs (omit concealedFromTeam === team and unseen rival/enemy telegraphs)
    const filteredTelegraphs: GroundTelegraphState[] = [];
    for (const tg of rawSnapshot.telegraphs) {
      if (tg.concealedFromTeam === team) continue;
      if (tg.kind === 'boss_arena_warning') {
        filteredTelegraphs.push(tg);
        continue;
      }
      const ownerTeam = playerTeamById.get(tg.ownerId);
      if (ownerTeam === team || this.isPointVisible(team, tg.x, tg.z)) {
        filteredTelegraphs.push(tg);
      }
    }

    // 8. Loot (active vision only)
    const filteredLoot: LootState[] = rawSnapshot.loot.filter((l) =>
      this.isPointVisible(team, l.x, l.z)
    );

    // 9. Floating & Sound Events
    const filteredFloatingEvents: CombatFloatingEvent[] = rawSnapshot.floatingEvents.filter((ev) =>
      this.isPointVisible(team, ev.x, ev.z)
    );
    const filteredSoundEvents: GameAudioEvent[] = rawSnapshot.soundEvents.filter((ev) => {
      if (GLOBAL_AUDIBLE_SOUND_KINDS.has(ev.kind)) return true;
      if (ev.playerId && playerTeamById.get(ev.playerId) === team) return true;
      return this.isPointVisible(team, ev.x, ev.z);
    });

    // 10. Dead enemy IDs (only pass deaths visible to team when positions are provided)
    const rawDead = options?.deadEnemyIds ?? rawSnapshot.deadEnemyIds ?? [];
    let filteredDeadEnemyIds: string[] = rawDead;
    if (options?.deadEnemyPositions && rawDead.length > 0) {
      filteredDeadEnemyIds = rawDead.filter((id) => {
        const pos = options.deadEnemyPositions?.get(id);
        return !pos || this.isPointVisible(team, pos.x, pos.z);
      });
    }

    return {
      ...rawSnapshot,
      players: filteredPlayers,
      teamRoster: this.buildTeamRoster(fullPlayers),
      fowMask: encodeFowMask(teamState.stateGrid),
      fowRevision: teamState.fowRevision,
      deadEnemyIds: filteredDeadEnemyIds,
      tilesRevision: teamState.tilesRevision || rawSnapshot.tilesRevision,
      tiles: filteredTiles,
      tileFeatures: filteredTileFeatures,
      ...(filteredTileLive !== undefined ? { tileLive: filteredTileLive } : {}),
      ...(filteredTileFeatureLive !== undefined
        ? { tileFeatureLive: filteredTileFeatureLive }
        : {}),
      spawners: filteredSpawners,
      shrines: filteredShrines,
      resources: filteredResources,
      enemies: filteredEnemies,
      projectiles: filteredProjectiles,
      telegraphs: filteredTelegraphs,
      loot: filteredLoot,
      floatingEvents: filteredFloatingEvents,
      soundEvents: filteredSoundEvents,
    };
  }

  private filterMemoryEntities<T extends { id: string; tileId: string; x: number; z: number }>(
    team: TeamId,
    liveList: T[],
    memory: Map<string, ExploredTileMemoryEntry>,
    selectMap: (entry: ExploredTileMemoryEntry) => Map<string, T>
  ): T[] {
    const out: T[] = [];
    const emittedIds = new Set<string>();

    for (const item of liveList) {
      if (this.isPointVisible(team, item.x, item.z)) {
        out.push(item);
        emittedIds.add(item.id);
      } else if (this.isPointExplored(team, item.x, item.z)) {
        const cached = memory.get(item.tileId);
        const memItem = cached ? selectMap(cached).get(item.id) : undefined;
        if (memItem) {
          out.push(memItem);
          emittedIds.add(item.id);
        }
      }
    }

    // Also include frozen memory items whose live counterpart was removed while out of vision
    for (const entry of memory.values()) {
      for (const memItem of selectMap(entry).values()) {
        if (emittedIds.has(memItem.id)) continue;
        if (!this.isPointVisible(team, memItem.x, memItem.z) && this.isPointExplored(team, memItem.x, memItem.z)) {
          out.push(memItem);
          emittedIds.add(memItem.id);
        }
      }
    }

    return out;
  }

  /**
   * Filters a `BotStrategyContext` through `team`'s Fog-of-War view so bots never maphack:
   * - Rival players in fog or concealed in Glowcap Brush are omitted
   * - Unseen enemies and unseen loot are omitted
   * - Unexplored spawners are omitted; explored spawners in shroud use `ExploredTileMemory`
   * - `tiles` are filtered via `filterTilesForTeam` and `fowStateGrid` is attached for frontier scouting
   */
  public filterBotContextForTeam(
    team: TeamId,
    ctx: BotStrategyContext,
    options?: FilterBotContextOptions
  ): BotStrategyContext {
    const gates: SpineGateState = options?.spineGates ?? {
      drawbridgeLowered: ctx.drawbridgeLowered ?? true,
      drawbridgeDropProgress: ctx.drawbridgeLowered === false ? 0 : 1,
      bossTransitionUnlocked: false,
      zeppelinUnlocked: false,
      btBossDamageByTeam: { crimson: 0, cobalt: 0 },
      btBossAdvantageTeam: null,
    };

    const filteredPlayers: PlayerState[] = [];
    for (const p of ctx.players) {
      if (p.team === team) {
        filteredPlayers.push(p);
        continue;
      }
      if (p.respawnTimer > 0 || p.extracted) continue;
      const revealTimer = getTimerFromLookup(options?.brushRevealTimers, p.id);
      if (this.isEntityVisibleToTeam(team, p.x, p.z, Boolean(p.concealed), revealTimer)) {
        filteredPlayers.push(sanitizeVisibleRivalPlayer(p));
      }
    }

    const filteredEnemies: BotEnemyRef[] = [];
    for (const en of ctx.enemies) {
      if (this.isPointVisible(team, en.x, en.z)) {
        filteredEnemies.push(en);
      }
    }

    const memory = this.teams[team].exploredMemory;
    const filteredSpawners: BotSpawnerRef[] = [];
    const emittedSpawnerIds = new Set<string>();
    for (const sp of ctx.spawners) {
      if (this.isPointVisible(team, sp.x, sp.z)) {
        filteredSpawners.push(sp);
        emittedSpawnerIds.add(sp.id);
      } else if (this.isPointExplored(team, sp.x, sp.z)) {
        const memSp = memory.get(sp.tileId)?.spawners.get(sp.id);
        if (memSp) {
          filteredSpawners.push(memSp);
          emittedSpawnerIds.add(memSp.id);
        }
      }
    }
    for (const entry of memory.values()) {
      for (const memSp of entry.spawners.values()) {
        if (emittedSpawnerIds.has(memSp.id)) continue;
        if (!this.isPointVisible(team, memSp.x, memSp.z) && this.isPointExplored(team, memSp.x, memSp.z)) {
          filteredSpawners.push(memSp);
          emittedSpawnerIds.add(memSp.id);
        }
      }
    }

    let filteredLoot: Array<{ kind: string; x: number; z: number }> | undefined;
    if (ctx.loot) {
      filteredLoot = [];
      for (const item of ctx.loot) {
        if (this.isPointVisible(team, item.x, item.z)) {
          filteredLoot.push(item);
        }
      }
    }

    const { tiles: visibleTiles } = this.filterTilesForTeam(team, ctx.tiles, [], gates, {
      includeAdjacentOpenExitNeighbors: options?.includeAdjacentOpenExitNeighbors,
    });
    const filteredTileMap = new Map<string, TileData>();
    for (const t of visibleTiles) {
      filteredTileMap.set(`${t.gridX},${t.gridZ}`, t);
    }

    return {
      ...ctx,
      players: filteredPlayers,
      tiles: filteredTileMap,
      enemies: filteredEnemies,
      spawners: filteredSpawners,
      ...(filteredLoot !== undefined ? { loot: filteredLoot } : {}),
      fowStateGrid: this.teams[team].stateGrid,
    };
  }

  private toTileMap(
    tiles: ReadonlyMap<string, TileData> | Iterable<TileData>
  ): ReadonlyMap<string, TileData> {
    if (tiles instanceof Map) return tiles;
    const map = new Map<string, TileData>();
    for (const t of tiles as Iterable<TileData>) {
      map.set(`${t.gridX},${t.gridZ}`, t);
    }
    return map;
  }
}
