import {
  MAX_MAP_TILES,
  TILE_WORLD_SIZE,
  type MatchActPhase,
  type PlayerState,
  type TeamId,
  type TeamState,
  type TileData,
  type ZeppelinChannelState,
} from '../../../shared/protocol.js';
import { tileCoordKey } from './tileGraph.js';
import { reginaldChannelSpeedMult } from './heroes/reginald.js';
import { computeWardstoneSafeTileIds } from './worldEchoSystem.js';

// Act-clock, channel and fog constants live in shared/balance/pacing.ts (one source for server, client and bots).
import {
  COLLAPSE_FULL_DPS,
  COLLAPSE_WARNING_DPS,
  ACT2_START_SEC,
  ACT3_START_SEC,
  ACT3_TELEGRAPH_SEC,
  ACT2_WARNING_SEC,
  ONE_MINUTE_WARNING_SEC,
  MATCH_HARD_CAP_SEC,
  CRUCIBLE_TELEGRAPH_DURATION_SEC,
  EARLY_IGNITION_REQUIRED_ACES,
  ZEPPELIN_BOARDING_RADIUS,
  BASE_CHANNEL_DURATION,
  PASS_CHANNEL_DURATION,
} from '../../../shared/balance/pacing.js';
export const EARLY_IGNITION_REQUIRED_TILES = MAX_MAP_TILES; // 17 placed tiles
export const ZEPPELIN_ZONE_GRID_X = 0;
export const ZEPPELIN_ZONE_GRID_Z = 0;
export const ZEPPELIN_ZONE_CENTER = {
  x: ZEPPELIN_ZONE_GRID_X * TILE_WORLD_SIZE,
  z: ZEPPELIN_ZONE_GRID_Z * TILE_WORLD_SIZE,
};
export const COLLAPSE_WARNING_SEC = 15.0;
export const COLLAPSE_RING_STEP_SEC = 30.0;
/** An Echo (Wardstone) safe corridor shields its tiles from collapse for this long after Act 3 starts */
export const ECHO_SAFE_CORRIDOR_SEC = 180;

/**
 * Collapse Fog damage per second for a tile (Q15): `COLLAPSE_FULL_DPS` on a fully collapsed tile,
 * `COLLAPSE_WARNING_DPS` on a warning tile, 0 on Echo safe-corridor, protected spine/fountain and safe tiles.
 */
export function computeCollapseFogDps(
  tile: TileData,
  safeTileIds: ReadonlySet<string>,
  elapsedSec: number,
  act3StartSec: number = ACT3_START_SEC
): number {
  if (isProtectedSpineOrFountainTile(tile)) return 0;
  if (safeTileIds.has(tile.id) && elapsedSec < act3StartSec + ECHO_SAFE_CORRIDOR_SEC) return 0;
  if (tile.collapseState === 'collapsed') return COLLAPSE_FULL_DPS;
  if (tile.collapseState === 'warning') return COLLAPSE_WARNING_DPS;
  return 0;
}

export function isProtectedSpineOrFountainTile(tile: TileData): boolean {
  if (
    tile.spineRole === 'red_fountain' ||
    tile.spineRole === 'blue_fountain' ||
    tile.spineRole === 'drawbridge'
  ) {
    return true;
  }
  const gx = tile.gridX;
  const gz = tile.gridZ;
  return (
    (gx === -2 && gz === -2) ||
    (gx === 2 && gz === 2) ||
    (gx === 0 && gz === 0)
  );
}

export function computeActPhase(
  elapsedSec: number,
  isFinished: boolean,
  effectiveAct3StartSec: number = ACT3_START_SEC
): MatchActPhase {
  if (isFinished) return 'FINISHED';
  if (elapsedSec >= effectiveAct3StartSec) return 'ACT3_EXTRACTION';
  if (elapsedSec >= ACT2_START_SEC) return 'ACT2_TURF_WAR';
  return 'ACT1_LAND_GRAB';
}

export interface CollapseStepResult {
  newlyWarned: TileData[];
  newlyCollapsed: TileData[];
}

/**
 * Steps outer-ring collapse inward during Act 3 (starting at 12:00 / 720s or Early Crucible Ignition + 15s).
 * Core Crucible (0,0) and Fountains never collapse; claimed Wardstone carves a safe corridor.
 */
export function stepAct3Collapse(params: {
  tiles: Map<string, TileData>;
  bfsDistances: Map<string, number>;
  elapsedSec: number;
  warningTimers: Map<string, number>;
  dt: number;
  act3StartSec?: number;
}): CollapseStepResult {
  const {
    tiles,
    bfsDistances,
    elapsedSec,
    warningTimers,
    dt,
    act3StartSec = ACT3_START_SEC,
  } = params;
  const newlyWarned: TileData[] = [];
  const newlyCollapsed: TileData[] = [];

  if (elapsedSec < act3StartSec) {
    return { newlyWarned, newlyCollapsed };
  }

  let maxHop = 1;
  const tileHop = new Map<string, number>();
  for (const tile of tiles.values()) {
    if (tile.gridX === 0 && tile.gridZ === 0) {
      tileHop.set(tile.id, 0);
      continue;
    }
    const key = tileCoordKey(tile.gridX, tile.gridZ);
    const bfs = bfsDistances.get(key);
    const hop = bfs !== undefined ? bfs : Math.max(1, Math.abs(tile.gridX) + Math.abs(tile.gridZ));
    tileHop.set(tile.id, hop);
    if (!isProtectedSpineOrFountainTile(tile) && hop > maxHop) {
      maxHop = hop;
    }
  }

  const steps = Math.floor((elapsedSec - act3StartSec) / COLLAPSE_RING_STEP_SEC);
  const collapseThreshold = Math.max(1, maxHop - steps);
  const wardstoneSafeIds = computeWardstoneSafeTileIds(tiles);

  for (const tile of tiles.values()) {
    if (isProtectedSpineOrFountainTile(tile)) {
      tile.collapseState = 'safe';
      tile.corrupted = false;
      tile.fogState = 'none';
      continue;
    }

    if (
      wardstoneSafeIds.has(tile.id) &&
      elapsedSec < act3StartSec + ECHO_SAFE_CORRIDOR_SEC
    ) {
      if (tile.collapseState === 'warning') {
        warningTimers.delete(tile.id);
        tile.collapseState = 'safe';
      }
      continue;
    }

    const hop = tileHop.get(tile.id) ?? 1;

    if (tile.collapseState === 'warning') {
      const nextT = (warningTimers.get(tile.id) ?? COLLAPSE_WARNING_SEC) - dt;
      if (nextT <= 0) {
        warningTimers.delete(tile.id);
        tile.collapseState = 'collapsed';
        tile.corrupted = true;
        tile.fogState = 'extraction_collapse';
        newlyCollapsed.push(tile);
      } else {
        warningTimers.set(tile.id, nextT);
      }
    } else if (tile.collapseState === 'safe' && hop >= collapseThreshold) {
      tile.collapseState = 'warning';
      warningTimers.set(tile.id, COLLAPSE_WARNING_SEC);
      newlyWarned.push(tile);
    }
  }

  return { newlyWarned, newlyCollapsed };
}

export interface ZeppelinChannelStepResult {
  completed: boolean;
  winnerTeam: TeamId | null;
  hero: PlayerState | null;
  interruptedByExit: boolean;
  contested: boolean;
}

/**
 * Advances King-of-the-Hill Zeppelin boarding channel inside (0,0) ring.
 * 6.5s contest/steal baseline, 3.5s if channeling hero holds the Captain's Boarding Pass.
 * Pauses/blocks channel progress whenever enemy heroes stand inside ZEPPELIN_BOARDING_RADIUS.
 */
export function stepZeppelinChannel(
  channel: ZeppelinChannelState,
  players: Iterable<PlayerState>,
  dt: number,
  zoneCenter: { x: number; z: number } = ZEPPELIN_ZONE_CENTER,
  fastTeam: TeamId | null = null
): ZeppelinChannelStepResult {
  const list = Array.from(players);
  const eligible = list.filter(
    (p) =>
      p.respawnTimer <= 0 &&
      !p.extracted &&
      !p.isPlacingTile &&
      Math.hypot(p.x - zoneCenter.x, p.z - zoneCenter.z) <= ZEPPELIN_BOARDING_RADIUS
  );

  const hasCrimson = eligible.some((p) => p.team === 'crimson');
  const hasCobalt = eligible.some((p) => p.team === 'cobalt');
  const isContested = hasCrimson && hasCobalt;

  const hasFastBoarding = (p: PlayerState): boolean =>
    Boolean(p.hasBoardingPass || (fastTeam !== null && p.team === fastTeam));

  let interruptedByExit = false;

  if (channel.channelingHeroId) {
    const existing = eligible.find((p) => p.id === channel.channelingHeroId);
    if (!existing) {
      channel.channelingHeroId = null;
      channel.channelingTeam = null;
      channel.progress = 0;
      channel.duration = BASE_CHANNEL_DURATION;
      interruptedByExit = true;
    }
  }

  if (!channel.channelingHeroId && eligible.length > 0 && !isContested) {
    // Prefer Boarding Pass holder / boss-slaying team if multiple heroes are inside the ring
    const sorted = [...eligible].sort(
      (a, b) => Number(hasFastBoarding(b)) - Number(hasFastBoarding(a))
    );
    const chosen = sorted[0];
    channel.channelingHeroId = chosen.id;
    channel.channelingTeam = chosen.team;
    channel.progress = 0;
    channel.duration = hasFastBoarding(chosen) ? PASS_CHANNEL_DURATION : BASE_CHANNEL_DURATION;
  }

  if (channel.channelingHeroId) {
    const activeHero = eligible.find((p) => p.id === channel.channelingHeroId);
    if (activeHero) {
      channel.duration = hasFastBoarding(activeHero)
        ? PASS_CHANNEL_DURATION
        : BASE_CHANNEL_DURATION;
      channel.channelingTeam = activeHero.team;
      const heroContested = eligible.some((p) => p.team !== activeHero.team);
      if (!heroContested) {
        // Reginald's Overweight Luggage: +20% channel speed (Wave 4 Q6)
        channel.progress += dt * reginaldChannelSpeedMult(activeHero);
      }

      if (channel.progress >= channel.duration) {
        channel.progress = channel.duration;
        return {
          completed: true,
          winnerTeam: activeHero.team,
          hero: activeHero,
          interruptedByExit,
          contested: false,
        };
      }
      return {
        completed: false,
        winnerTeam: null,
        hero: activeHero,
        interruptedByExit,
        contested: heroContested,
      };
    }
  }

  return {
    completed: false,
    winnerTeam: null,
    hero: null,
    interruptedByExit,
    contested: isContested,
  };
}

/**
 * Resets an active boarding channel when the channeling hero suffers enemy hero damage or knockback.
 */
export function interruptZeppelinChannel(
  channel: ZeppelinChannelState,
  victimId: string
): boolean {
  if (channel.channelingHeroId !== victimId) return false;
  channel.channelingHeroId = null;
  channel.channelingTeam = null;
  channel.progress = 0;
  channel.duration = BASE_CHANNEL_DURATION;
  return true;
}

/**
 * Resolves 15:00 match timeout winner:
 * highest Score -> Tiles Owned -> Kills -> Gold Earned -> optional damage/level -> deterministic seed.
 */
export function resolveTimeoutWinner(
  teams: Record<TeamId, TeamState>,
  tiebreak?: {
    damageByTeam?: Record<TeamId, number>;
    levelByTeam?: Record<TeamId, number>;
    seed?: number;
  }
): TeamId {
  const c = teams.crimson;
  const b = teams.cobalt;
  if (c.score !== b.score) return c.score > b.score ? 'crimson' : 'cobalt';
  if (c.tilesOwned !== b.tilesOwned) return c.tilesOwned > b.tilesOwned ? 'crimson' : 'cobalt';
  if (c.kills !== b.kills) return c.kills > b.kills ? 'crimson' : 'cobalt';
  if (c.goldEarned !== b.goldEarned) return c.goldEarned > b.goldEarned ? 'crimson' : 'cobalt';
  if (tiebreak?.damageByTeam && tiebreak.damageByTeam.crimson !== tiebreak.damageByTeam.cobalt) {
    return tiebreak.damageByTeam.crimson > tiebreak.damageByTeam.cobalt ? 'crimson' : 'cobalt';
  }
  if (tiebreak?.levelByTeam && tiebreak.levelByTeam.crimson !== tiebreak.levelByTeam.cobalt) {
    return tiebreak.levelByTeam.crimson > tiebreak.levelByTeam.cobalt ? 'crimson' : 'cobalt';
  }
  const seed = tiebreak?.seed ?? 0;
  return Math.abs(Math.floor(seed)) % 2 === 0 ? 'crimson' : 'cobalt';
}
