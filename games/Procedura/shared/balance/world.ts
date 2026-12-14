/**
 * World scale and patch tag. FROZEN during Wave 4 parallel tracks: change only in Phase 2 integration.
 * See docs/context/SWARM_EXECUTION_PLAN.md (P0-1, P0-2).
 */

/** Tagged on match telemetry so pre- and post-patch runs segment cleanly. */
export const BALANCE_PATCH_ID = '0.6.2-wave6-pve-tuning';

/**
 * World footprint of one map tile, in world units. The single source of truth for tile scale:
 * shared/protocol.ts `TILE_WORLD_SIZE` aliases it. Locked target is 64 (CONFLICT_RESOLUTIONS §1);
 * the flip from 48 happens in Phase 2 so parallel tracks build against one stable value.
 */
export const TILE_SIZE = 64;

export type WorldTeamId = 'crimson' | 'cobalt';

export interface GridCoord {
  readonly gridX: number;
  readonly gridZ: number;
}

/**
 * Canonical team home fountain grid coordinates in the 19-socket symmetric hex-diamond:
 *   - Team A (`crimson`): `(-2, -2)` -> `(-128, -128)` at `TILE_SIZE = 64`
 *   - Team B (`cobalt`):  `(+2, +2)` -> `(+128, +128)` at `TILE_SIZE = 64`
 */
export const TEAM_FOUNTAIN_GRID: Readonly<Record<WorldTeamId, GridCoord>> = {
  crimson: { gridX: -2, gridZ: -2 },
  cobalt: { gridX: 2, gridZ: 2 },
} as const;

export function getTeamFountainGrid(team: WorldTeamId): { gridX: number; gridZ: number } {
  const g = team === 'cobalt' ? TEAM_FOUNTAIN_GRID.cobalt : TEAM_FOUNTAIN_GRID.crimson;
  return { gridX: g.gridX, gridZ: g.gridZ };
}

export function getTeamFountainWorldPos(team: WorldTeamId): { x: number; z: number } {
  const g = getTeamFountainGrid(team);
  return { x: g.gridX * TILE_SIZE, z: g.gridZ * TILE_SIZE };
}
