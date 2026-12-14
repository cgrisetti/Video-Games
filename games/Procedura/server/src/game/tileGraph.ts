import {
  TILE_WORLD_SIZE,
  oppositeDir,
  type CardinalDir,
  type TileData,
} from '../../../shared/protocol.js';

export const DIR_OFFSET: Record<CardinalDir, { dx: number; dz: number }> = {
  N: { dx: 0, dz: -1 },
  S: { dx: 0, dz: 1 },
  E: { dx: 1, dz: 0 },
  W: { dx: -1, dz: 0 },
};

export function tileCoordKey(gridX: number, gridZ: number): string {
  return `${gridX},${gridZ}`;
}

/**
 * Returns adjacent connected tiles whose exits reciprocally match the source tile's exits.
 * Excludes collapsed tiles so patrol paths and collapse rings never traverse dead voids.
 */
export function getReciprocalNeighbors(
  tile: TileData,
  tiles: Map<string, TileData>
): TileData[] {
  if (tile.collapseState === 'collapsed') return [];
  const neighbors: TileData[] = [];

  for (const dir of tile.exits) {
    const offset = DIR_OFFSET[dir];
    const neighborKey = tileCoordKey(tile.gridX + offset.dx, tile.gridZ + offset.dz);
    const neighbor = tiles.get(neighborKey);
    if (!neighbor || neighbor.collapseState === 'collapsed') continue;
    if (neighbor.exits.includes(oppositeDir(dir))) {
      neighbors.push(neighbor);
    }
  }

  return neighbors;
}

/**
 * Computes BFS hop distance from the Central Sanctum Fountain (0,0) across reciprocal open seams.
 */
export function computeBfsDistances(tiles: Map<string, TileData>): Map<string, number> {
  const distances = new Map<string, number>();
  const originKey = tiles.has(tileCoordKey(0, 0))
    ? tileCoordKey(0, 0)
    : tiles.has(tileCoordKey(-2, -2))
      ? tileCoordKey(-2, -2)
      : tileCoordKey(2, 2);
  const origin = tiles.get(originKey);
  if (!origin || origin.collapseState === 'collapsed') return distances;

  const queue: string[] = [originKey];
  distances.set(originKey, 0);

  let head = 0;
  while (head < queue.length) {
    const curKey = queue[head++];
    const curTile = tiles.get(curKey);
    if (!curTile) continue;
    const curDist = distances.get(curKey) ?? 0;

    for (const next of getReciprocalNeighbors(curTile, tiles)) {
      const nextKey = tileCoordKey(next.gridX, next.gridZ);
      if (!distances.has(nextKey)) {
        distances.set(nextKey, curDist + 1);
        queue.push(nextKey);
      }
    }
  }

  return distances;
}

function isPlayableFrontierTile(tile: TileData): boolean {
  return (
    tile.biome !== 'fountain' &&
    tile.biome !== 'waterfall' &&
    tile.biome !== 'drawbridge' &&
    tile.biome !== 'boss_transition' &&
    tile.biome !== 'zeppelin_zone' &&
    tile.collapseState !== 'collapsed'
  );
}

/**
 * Returns non-fountain, non-collapsed reachable tiles at maximum BFS hop distance (>= 1).
 */
export function getOutermostFrontierTiles(
  tiles: Map<string, TileData>,
  bfsDistances: Map<string, number>
): TileData[] {
  let maxDist = 0;
  for (const [key, dist] of bfsDistances.entries()) {
    const tile = tiles.get(key);
    if (!tile || !isPlayableFrontierTile(tile)) continue;
    if (dist > maxDist) maxDist = dist;
  }

  if (maxDist < 1) return [];

  const frontier: TileData[] = [];
  for (const [key, dist] of bfsDistances.entries()) {
    if (dist !== maxDist) continue;
    const tile = tiles.get(key);
    if (tile && isPlayableFrontierTile(tile)) {
      frontier.push(tile);
    }
  }

  frontier.sort((a, b) => a.gridX - b.gridX || a.gridZ - b.gridZ);
  return frontier;
}

/**
 * Computes shortest tile path from startTile to Fountain (0,0) across reciprocal open seams,
 * emitting world-space seam midpoints and tile center waypoints ending at (0, 0).
 */
export function buildPathWaypointsToFountain(
  startTile: TileData,
  tiles: Map<string, TileData>
): Array<{ x: number; z: number }> {
  const startKey = tileCoordKey(startTile.gridX, startTile.gridZ);
  const goalKey = tileCoordKey(0, 0);
  if (startKey === goalKey) return [{ x: 0, z: 0 }];
  if (!tiles.has(startKey) || !tiles.has(goalKey)) return [{ x: 0, z: 0 }];

  const parent = new Map<string, string | null>();
  parent.set(startKey, null);
  const queue: string[] = [startKey];

  let head = 0;
  let found = false;
  while (head < queue.length) {
    const curKey = queue[head++];
    if (curKey === goalKey) {
      found = true;
      break;
    }
    const curTile = tiles.get(curKey);
    if (!curTile) continue;

    for (const next of getReciprocalNeighbors(curTile, tiles)) {
      const nextKey = tileCoordKey(next.gridX, next.gridZ);
      if (!parent.has(nextKey)) {
        parent.set(nextKey, curKey);
        queue.push(nextKey);
      }
    }
  }

  if (!found) {
    return [{ x: 0, z: 0 }];
  }

  const keyChain: string[] = [];
  let trace: string | null | undefined = goalKey;
  while (trace) {
    keyChain.push(trace);
    trace = parent.get(trace) ?? null;
  }
  keyChain.reverse();

  const waypoints: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < keyChain.length - 1; i++) {
    const a = tiles.get(keyChain[i]);
    const b = tiles.get(keyChain[i + 1]);
    if (!a || !b) continue;

    // Cross through the wide organic seam midpoint between tile a and tile b
    waypoints.push({
      x: (a.gridX + b.gridX) * 0.5 * TILE_WORLD_SIZE,
      z: (a.gridZ + b.gridZ) * 0.5 * TILE_WORLD_SIZE,
    });
    // Then proceed to the destination tile's center
    waypoints.push({
      x: b.gridX * TILE_WORLD_SIZE,
      z: b.gridZ * TILE_WORLD_SIZE,
    });
  }

  if (waypoints.length === 0) {
    waypoints.push({ x: 0, z: 0 });
  }
  return waypoints;
}
