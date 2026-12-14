import {
  HERO_ROSTER,
  TILE_WORLD_SIZE,
  type CardinalDir,
  type PlayableBiome,
  type PlayerInputState,
  type PlayerState,
  type SpineGateState,
  type TileData,
  type TileFeatureState,
} from './protocol.js';
import { CHILL_SLOW_MULT } from './balance/combat.js';
import {
  TILE_TOPOLOGY_TEMPLATES,
  TOPOLOGY_MASK,
  compileTileTopology,
  getTopologyZoneSpeedMult,
  isLocalPointBlockedByTopology,
  resolveCardAceVariant,
  resolveDeckIdFromCardId,
  type AceSanctumVariant,
  type CompiledTileTopology,
  type TopologyTemplateId,
} from './tileTopology.js';

/** Minimal enemy position shape needed for Fungalina Windrunner's Stride kiting check. */
export interface MovementEnemyLike {
  x: number;
  z: number;
}

/** Turf highway bonus matching server/src/game/territorySystem.ts (TURF_SPEED_MULTIPLIER). */
export const SHARED_TURF_SPEED_MULTIPLIER = 1.15;

const CARDINAL_OFFSETS: Record<CardinalDir, readonly [number, number]> = {
  N: [0, -1],
  S: [0, 1],
  E: [1, 0],
  W: [-1, 0],
};

function oppositeCardinal(dir: CardinalDir): CardinalDir {
  switch (dir) {
    case 'N':
      return 'S';
    case 'S':
      return 'N';
    case 'E':
      return 'W';
    case 'W':
      return 'E';
  }
}

export function isSharedSpineTilePassable(tile: TileData, gates: SpineGateState): boolean {
  if (tile.biome === 'drawbridge' || tile.spineRole === 'drawbridge') {
    return gates.drawbridgeLowered;
  }
  return true;
}

export function isSharedEdgePassable(
  fromTile: TileData,
  toTile: TileData,
  dir: CardinalDir,
  gates: SpineGateState
): boolean {
  if (!isSharedSpineTilePassable(fromTile, gates)) return false;
  if (!isSharedSpineTilePassable(toTile, gates)) return false;
  return fromTile.exits.includes(dir) && toTile.exits.includes(oppositeCardinal(dir));
}

/**
 * Pure tile-border and tile-seam crossing check shared identically between server and client.
 */
export function isInsideTileWalkableBorder(
  tile: TileData,
  gridX: number,
  gridZ: number,
  localX: number,
  localZ: number,
  entityRadius: number,
  hasConnectedNeighbor: (gx: number, gz: number, dir: CardinalDir) => boolean
): boolean {
  const halfTile = TILE_WORLD_SIZE / 2;
  const borderMargin = halfTile - 1.75 - entityRadius;
  const passageHalfWidth = 9.5 - entityRadius; // Wide 19-unit natural opening between connected tiles

  if (tile.biome === 'drawbridge') {
    const inCrucibleArena = Math.abs(localX) <= 17.5 && Math.abs(localZ) <= 17.5;
    const inNorthSouthSpan =
      Math.abs(localX) <= passageHalfWidth && Math.abs(localZ) <= borderMargin;
    const inEastWestSpan =
      Math.abs(localZ) <= passageHalfWidth && Math.abs(localX) <= borderMargin;

    const crossingNorth =
      localZ < -borderMargin &&
      hasConnectedNeighbor(gridX, gridZ, 'N') &&
      Math.abs(localX) <= passageHalfWidth;
    const crossingSouth =
      localZ > borderMargin &&
      hasConnectedNeighbor(gridX, gridZ, 'S') &&
      Math.abs(localX) <= passageHalfWidth;
    const crossingEast =
      localX > borderMargin &&
      hasConnectedNeighbor(gridX, gridZ, 'E') &&
      Math.abs(localZ) <= passageHalfWidth;
    const crossingWest =
      localX < -borderMargin &&
      hasConnectedNeighbor(gridX, gridZ, 'W') &&
      Math.abs(localZ) <= passageHalfWidth;

    return (
      inCrucibleArena ||
      inNorthSouthSpan ||
      inEastWestSpan ||
      crossingNorth ||
      crossingSouth ||
      crossingEast ||
      crossingWest
    );
  }

  if (tile.biome === 'fountain') {
    const inCenterPlaza = Math.abs(localX) <= 15.2 && Math.abs(localZ) <= 15.2;
    const inNorthSouthArm =
      Math.abs(localX) <= passageHalfWidth && Math.abs(localZ) <= borderMargin;
    const inEastWestArm =
      Math.abs(localZ) <= passageHalfWidth && Math.abs(localX) <= borderMargin;

    const crossingNorth =
      localZ < -borderMargin &&
      hasConnectedNeighbor(gridX, gridZ, 'N') &&
      Math.abs(localX) <= passageHalfWidth;
    const crossingSouth =
      localZ > borderMargin &&
      hasConnectedNeighbor(gridX, gridZ, 'S') &&
      Math.abs(localX) <= passageHalfWidth;
    const crossingEast =
      localX > borderMargin &&
      hasConnectedNeighbor(gridX, gridZ, 'E') &&
      Math.abs(localZ) <= passageHalfWidth;
    const crossingWest =
      localX < -borderMargin &&
      hasConnectedNeighbor(gridX, gridZ, 'W') &&
      Math.abs(localZ) <= passageHalfWidth;

    return (
      inCenterPlaza ||
      inNorthSouthArm ||
      inEastWestArm ||
      crossingNorth ||
      crossingSouth ||
      crossingEast ||
      crossingWest
    );
  }

  if (Math.abs(localX) > borderMargin || Math.abs(localZ) > borderMargin) {
    const crossingNorth =
      localZ < -borderMargin &&
      hasConnectedNeighbor(gridX, gridZ, 'N') &&
      Math.abs(localX) <= passageHalfWidth;
    const crossingSouth =
      localZ > borderMargin &&
      hasConnectedNeighbor(gridX, gridZ, 'S') &&
      Math.abs(localX) <= passageHalfWidth;
    const crossingEast =
      localX > borderMargin &&
      hasConnectedNeighbor(gridX, gridZ, 'E') &&
      Math.abs(localZ) <= passageHalfWidth;
    const crossingWest =
      localX < -borderMargin &&
      hasConnectedNeighbor(gridX, gridZ, 'W') &&
      Math.abs(localZ) <= passageHalfWidth;
    return crossingNorth || crossingSouth || crossingEast || crossingWest;
  }

  return true;
}

export interface WorldWalkabilityContext {
  getTile: (gridX: number, gridZ: number) => TileData | undefined;
  gates: SpineGateState;
  getCompiledTopology: (tile: TileData) => CompiledTileTopology | null;
  getOpenTopologyFeatureIds?: (tile: TileData) => ReadonlySet<string> | undefined;
  getClosedTopologyFeatureIds?: (tile: TileData) => ReadonlySet<string> | undefined;
  ignoreObstacleId?: string;
}

/**
 * Compiles a `CompiledTileTopology` for any `TileData`, matching `server/src/TileGenerator.ts`
 * `compileTopologyForTile` identically (including Ace Sanctum variants and carved exits).
 */
export function compileSharedTopologyForTile(tile: TileData): CompiledTileTopology | null {
  if (tile.biome === 'fountain' || tile.biome === 'drawbridge') return null;
  if (
    !tile.topologyId ||
    !Object.prototype.hasOwnProperty.call(TILE_TOPOLOGY_TEMPLATES, tile.topologyId)
  ) {
    return null;
  }
  const templateId = tile.topologyId as TopologyTemplateId;
  let aceVariant: AceSanctumVariant | undefined;
  if (templateId === 'ace_sanctum') {
    aceVariant = resolveCardAceVariant({
      id: tile.cardId,
      cardNumber: tile.cardNumber,
      baseExits: tile.exits,
      biome: tile.biome as PlayableBiome,
      tier: tile.tier,
      lateGameDynamic: tile.lateGameDynamic,
      cardArchitecture: tile.cardArchitecture,
    });
  }
  const deckId = resolveDeckIdFromCardId(tile.archetypeId || tile.cardId);
  return compileTileTopology(templateId, tile.rotation, tile.exits, aceVariant, deckId);
}

/**
 * Pure world-space walkability check matching `GameRoom.isPointWalkable` identically
 * across tile borders, tile-seam crossings, spine gates, micro-topology walls/pits,
 * dynamic gates, and solid obstacles.
 */
export function isWorldPointWalkable(
  wx: number,
  wz: number,
  entityRadius: number,
  ctx: WorldWalkabilityContext
): boolean {
  const gridX = Math.round(wx / TILE_WORLD_SIZE);
  const gridZ = Math.round(wz / TILE_WORLD_SIZE);
  const tile = ctx.getTile(gridX, gridZ);
  if (!tile) return false;
  if (!isSharedSpineTilePassable(tile, ctx.gates)) return false;

  const hasConnectedNeighbor = (gx: number, gz: number, dir: CardinalDir): boolean => {
    const cur = ctx.getTile(gx, gz);
    if (!cur || !cur.exits.includes(dir)) return false;
    const [dx, dz] = CARDINAL_OFFSETS[dir];
    const neighbor = ctx.getTile(gx + dx, gz + dz);
    if (!neighbor) return false;
    return isSharedEdgePassable(cur, neighbor, dir, ctx.gates);
  };

  const localX = wx - gridX * TILE_WORLD_SIZE;
  const localZ = wz - gridZ * TILE_WORLD_SIZE;
  if (!isInsideTileWalkableBorder(tile, gridX, gridZ, localX, localZ, entityRadius, hasConnectedNeighbor)) {
    return false;
  }

  const compiled = ctx.getCompiledTopology(tile);
  if (
    compiled &&
    isLocalPointBlockedByTopology(
      compiled,
      localX,
      localZ,
      entityRadius,
      TOPOLOGY_MASK.MOVE,
      ctx.getOpenTopologyFeatureIds?.(tile),
      ctx.getClosedTopologyFeatureIds?.(tile)
    )
  ) {
    return false;
  }

  for (const obs of tile.obstacles) {
    if (obs.kind === 'iron_banner') continue;
    if (obs.hp !== undefined && obs.hp <= 0) continue;
    if (ctx.ignoreObstacleId !== undefined && obs.id === ctx.ignoreObstacleId) continue;
    const dx = localX - obs.x;
    const dz = localZ - obs.z;
    const minR = obs.radius * (obs.scale ?? 1) + entityRadius;
    if (dx * dx + dz * dz < minR * minR) {
      return false;
    }
  }

  return true;
}

export interface TileFeatureTopologyOverrides {
  openFeatureIdsByTile: Map<string, Set<string>>;
  closedFeatureIdsByTile: Map<string, Set<string>>;
  reversedSlipstreamTiles: Set<string>;
}

/**
 * Derives dynamic topology gate & slipstream overrides from live snapshot `TileFeatureState`s
 * so client prediction reflects closed toll-booms, breached barricades, and flipped wind vanes.
 */
export function computeTileFeatureTopologyOverrides(
  tileFeatures: Iterable<TileFeatureState>
): TileFeatureTopologyOverrides {
  const openFeatureIdsByTile = new Map<string, Set<string>>();
  const closedFeatureIdsByTile = new Map<string, Set<string>>();
  const reversedSlipstreamTiles = new Set<string>();

  for (const feat of tileFeatures) {
    const flags = feat.flags ?? 0;
    if ((feat.kind === 'destructible_barricade' || feat.kind === 'colonnade') && feat.linkedWallId) {
      if (feat.hp <= 0 || (flags & 1) === 1 || feat.phase === 'spent') {
        let set = openFeatureIdsByTile.get(feat.tileId);
        if (!set) {
          set = new Set<string>();
          openFeatureIdsByTile.set(feat.tileId, set);
        }
        set.add(feat.linkedWallId);
      }
    } else if (feat.kind === 'choke_switch' && feat.linkedWallId && feat.variantTag !== 'chimney_damper') {
      if (feat.phase === 'active' && (flags & 1) === 1) {
        let set = closedFeatureIdsByTile.get(feat.tileId);
        if (!set) {
          set = new Set<string>();
          closedFeatureIdsByTile.set(feat.tileId, set);
        }
        set.add(feat.linkedWallId);
      }
    } else if (feat.kind === 'directional_vane' && (flags & 1) === 1) {
      reversedSlipstreamTiles.add(feat.tileId);
    }
  }

  return { openFeatureIdsByTile, closedFeatureIdsByTile, reversedSlipstreamTiles };
}

/**
 * Shared Turf Highway multiplier (+15% when standing on an active tile owned by player's team).
 */
export function getSharedTurfSpeedMultiplier(
  player: Pick<PlayerState, 'x' | 'z' | 'team'>,
  getTile: (gridX: number, gridZ: number) => TileData | undefined
): number {
  const gx = Math.round(player.x / TILE_WORLD_SIZE);
  const gz = Math.round(player.z / TILE_WORLD_SIZE);
  const tile = getTile(gx, gz);
  if (tile && tile.collapseState !== 'collapsed' && tile.owner === player.team) {
    return SHARED_TURF_SPEED_MULTIPLIER;
  }
  return 1.0;
}

/**
 * Shared topology zone speed multiplier (ice/mud/slipstream zones) matching GameRoom.
 */
export function getSharedTopologyZoneSpeedMult(
  player: Pick<PlayerState, 'x' | 'z'>,
  moveX: number,
  moveZ: number,
  getTile: (gridX: number, gridZ: number) => TileData | undefined,
  getCompiledTopology: (tile: TileData) => CompiledTileTopology | null,
  isSlipstreamReversed?: (tileId: string) => boolean,
  tidalSurgeActive = true
): number {
  const gx = Math.round(player.x / TILE_WORLD_SIZE);
  const gz = Math.round(player.z / TILE_WORLD_SIZE);
  const tile = getTile(gx, gz);
  if (!tile) return 1.0;
  const compiled = getCompiledTopology(tile);
  if (!compiled) return 1.0;
  const lx = player.x - gx * TILE_WORLD_SIZE;
  const lz = player.z - gz * TILE_WORLD_SIZE;
  return getTopologyZoneSpeedMult(
    compiled,
    lx,
    lz,
    moveX,
    moveZ,
    Boolean(isSlipstreamReversed?.(tile.id)),
    tidalSurgeActive
  );
}

const NORMAL_PROBE_COUNT = 12;
const NORMAL_PROBE_DIRS: ReadonlyArray<readonly [number, number]> = Array.from(
  { length: NORMAL_PROBE_COUNT },
  (_, i) => {
    const ang = (i * Math.PI * 2) / NORMAL_PROBE_COUNT;
    return [Math.cos(ang), Math.sin(ang)] as const;
  }
);

/**
 * Estimates the outward unit surface normal of an obstacle blocking `(contactX, contactZ)`
 * by sampling `isWalkable` isotropically around the contact point.
 * Returns `null` when the local neighborhood has no clear outward gradient.
 */
export function estimateObstacleNormal(
  contactX: number,
  contactZ: number,
  radius: number,
  isWalkable: (wx: number, wz: number, radius: number) => boolean
): { nx: number; nz: number } | null {
  const probeDist = Math.max(0.2, Math.min(0.45, radius * 0.58));
  let sumX = 0;
  let sumZ = 0;
  let openCount = 0;

  for (let i = 0; i < NORMAL_PROBE_DIRS.length; i++) {
    const [dx, dz] = NORMAL_PROBE_DIRS[i];
    if (isWalkable(contactX + dx * probeDist, contactZ + dz * probeDist, radius)) {
      sumX += dx;
      sumZ += dz;
      openCount++;
    }
  }

  if (openCount === 0 || openCount === NORMAL_PROBE_DIRS.length) {
    return null;
  }
  const mag = Math.hypot(sumX, sumZ);
  if (mag < 1e-4) return null;
  return { nx: sumX / mag, nz: sumZ / mag };
}

/**
 * Resolves a blocked movement step using obstacle-normal tangent projection:
 * binary-searches the contact boundary, estimates the outward obstacle normal `n`,
 * projects desired velocity onto the tangent `v_t = v - (v·n)n`, and glides along `v_t`
 * without fixed angular deflection snaps.
 */
export function computeTangentSlideStep(
  startX: number,
  startZ: number,
  vx: number,
  vz: number,
  dt: number,
  radius: number,
  isWalkable: (wx: number, wz: number, radius: number) => boolean
): { x: number; z: number; vx: number; vz: number; slid: boolean } {
  const stepX = vx * dt;
  const stepZ = vz * dt;
  const targetX = startX + stepX;
  const targetZ = startZ + stepZ;

  // Binary-search the walkable/blocked boundary along the desired step (4 iterations -> <= 6% step error)
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 4; i++) {
    const mid = (lo + hi) * 0.5;
    if (isWalkable(startX + stepX * mid, startZ + stepZ * mid, radius)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const freeX = startX + stepX * lo;
  const freeZ = startZ + stepZ * lo;
  const contactX = startX + stepX * hi;
  const contactZ = startZ + stepZ * hi;

  const normal = estimateObstacleNormal(contactX, contactZ, radius, isWalkable);
  if (normal) {
    const { nx, nz } = normal;
    const vDotN = vx * nx + vz * nz;
    if (vDotN < 0) {
      const tvx = vx - vDotN * nx;
      const tvz = vz - vDotN * nz;
      const tSpeed = Math.hypot(tvx, tvz);
      const desiredSpeed = Math.hypot(vx, vz);

      if (tSpeed > Math.max(1e-4, desiredSpeed * 0.04)) {
        const remDt = dt * (1 - lo);
        const candidates: ReadonlyArray<readonly [number, number]> = [
          // 1. Advance to contact boundary and glide along tangent for remaining dt
          [freeX + tvx * remDt, freeZ + tvz * remDt],
          // 2. Pure tangent step from start
          [startX + tvx * dt, startZ + tvz * dt],
          // 3. Tangent glide with small outward normal separation (handles convex circular obstacles)
          [freeX + tvx * remDt + nx * 0.05, freeZ + tvz * remDt + nz * 0.05],
          [startX + tvx * dt + nx * 0.06, startZ + tvz * dt + nz * 0.06],
          // 4. Half-step tangent glide for tight doorway jambs
          [startX + tvx * dt * 0.5 + nx * 0.03, startZ + tvz * dt * 0.5 + nz * 0.03],
        ];
        for (const [cx, cz] of candidates) {
          if (isWalkable(cx, cz, radius)) {
            return { x: cx, z: cz, vx: tvx, vz: tvz, slid: true };
          }
        }
      }
    }
  }

  // Axis-separated fallback for degenerate inner corners where no clear outward gradient exists
  let outX = startX;
  let outZ = startZ;
  let outVx = 0;
  let outVz = 0;
  let movedAxis = false;

  if (isWalkable(targetX, startZ, radius)) {
    outX = targetX;
    outVx = vx;
    movedAxis = true;
  }
  if (isWalkable(outX, targetZ, radius)) {
    outZ = targetZ;
    outVz = vz;
    movedAxis = true;
  }
  if (movedAxis) {
    return { x: outX, z: outZ, vx: outVx, vz: outVz, slid: true };
  }

  // If still blocked laterally, advance cleanly up to the walkable contact point
  if (lo > 0.02) {
    return { x: freeX, z: freeZ, vx: 0, vz: 0, slid: false };
  }
  return { x: startX, z: startZ, vx: 0, vz: 0, slid: false };
}

/**
 * Pure deterministic hero movement integration shared identically between server and client.
 * Preserves hero collision radius, buffs/slows, Windrunner's Stride, tile seam crossings,
 * and obstacle-normal tangent sliding against walls, pillars, and doorway jambs.
 */
export function integratePlayerMovement(
  player: PlayerState,
  input: PlayerInputState,
  enemies: Iterable<MovementEnemyLike>,
  isWalkable: (wx: number, wz: number, radius: number) => boolean,
  dt: number,
  turfSpeedMult: number = 1.0,
  zoneSpeedMult: number = 1.0
): boolean {
  const meta = HERO_ROSTER[player.heroClass] || HERO_ROSTER.garrik;
  const radius = meta.collisionRadius || 0.55;

  // Hard root (e.g., Sister Bedpania Tonic Hiccups 0.6s self-root or Doctor's Orders):
  // blocks translation while preserving aim facing.
  if ((player.rootTimer ?? 0) > 0) {
    player.vx = 0;
    player.vz = 0;
    player.aimAngle = input.aimAngle;
    return false;
  }

  let { moveX, moveZ } = input;
  const len = Math.hypot(moveX, moveZ);
  if (len > 1) {
    moveX /= len;
    moveZ /= len;
  }

  let speedMult = player.activeBuffs.speed > 0 ? 1.35 : 1.0;
  if (player.heroClass === 'vaelen' && (player.rehealTimer ?? 0) > 0) {
    speedMult = Math.max(speedMult, 1.15);
  }
  if (player.heroClass === 'sneaksworth') {
    if ((player.stealthTimer ?? 0) > 0) speedMult *= 1.22;
    if ((player.bootJingleTimer ?? 0) > 0) speedMult *= 0.88;
  }
  if (player.heroClass === 'reginald' && (player.hoardSpeedPenalty ?? 0) > 0) {
    speedMult *= Math.max(0.75, 1 - (player.hoardSpeedPenalty ?? 0));
  }
  if (player.activeBuffs.chilled > 0) speedMult *= CHILL_SLOW_MULT;

  // Fungalina Passive: Windrunner's Stride (+24% move speed when kiting away from threats)
  if (player.heroClass === 'lyra' && len > 0.1) {
    for (const en of enemies) {
      const dx = player.x - en.x;
      const dz = player.z - en.z;
      const d = Math.hypot(dx, dz);
      if (d < 6.5 && d > 0.1) {
        const movingAwayDot = (dx / d) * moveX + (dz / d) * moveZ;
        if (movingAwayDot > 0.25) {
          speedMult = Math.max(speedMult, 1.24);
          break;
        }
      }
    }
  }

  speedMult *= turfSpeedMult * zoneSpeedMult;

  const speed = player.moveSpeed * speedMult;
  const vx = moveX * speed;
  const vz = moveZ * speed;

  const startX = player.x;
  const startZ = player.z;
  const targetX = startX + vx * dt;
  const targetZ = startZ + vz * dt;

  if (len <= 1e-4 || dt <= 0) {
    player.vx = 0;
    player.vz = 0;
  } else if (isWalkable(targetX, targetZ, radius)) {
    player.x = targetX;
    player.z = targetZ;
    player.vx = vx;
    player.vz = vz;
  } else {
    const slide = computeTangentSlideStep(startX, startZ, vx, vz, dt, radius, isWalkable);
    player.x = slide.x;
    player.z = slide.z;
    player.vx = slide.vx;
    player.vz = slide.vz;
  }

  player.aimAngle = input.aimAngle;
  return len > 0.08;
}
