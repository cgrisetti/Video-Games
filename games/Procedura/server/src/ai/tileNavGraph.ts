/**
 * Zero-allocation intra-tile A* navigation over a tile's 6-10 `TopologyNavGraph` nodes.
 *
 * Used by:
 * - `HeroBotController` whenever straight-line steering to `moveTarget` (or escape/combat target)
 *   intersects an interior `TOPOLOGY_MASK.MOVE` wall or `chasm_pit`.
 * - `mobAggro` / `GameRoom` when `LEASHING` (`state === 'return'`) mobs route back to `homeX, homeZ`
 *   around interior baffle walls while preserving strict tile-bound leashing.
 *
 * Closed dynamic-gate / unbroken-barricade edges carry `CLOSED_GATE_EDGE_COST = 999` so agents
 * automatically prefer open alternate branches without soft-locking.
 */
import {
  type CompiledTileTopology,
  TOPOLOGY_MASK,
  type TopologyNavEdge,
  pointToSegmentDistSq,
} from '../../../shared/tileTopology.js';

export const CLOSED_GATE_EDGE_COST = 999;

const MAX_NAV_NODES = 32;
const ARRIVE_NODE_DIST_SQ = 1.6 * 1.6;

// Module-level reusable A* scratch buffers (zero heap allocations per query)
const gScore = new Float64Array(MAX_NAV_NODES);
const fScore = new Float64Array(MAX_NAV_NODES);
const cameFrom = new Int32Array(MAX_NAV_NODES);
const closedSet = new Uint8Array(MAX_NAV_NODES);
const openSet = new Uint8Array(MAX_NAV_NODES);
const pathIndices = new Int32Array(MAX_NAV_NODES);
const reverseScratch = new Int32Array(MAX_NAV_NODES);
let lastAStarTotalCost = 0;

/** Zero-allocation segment-to-segment proximity test (distance < threshold, or crossing). */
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

/**
 * Returns true if the local-space segment `(ax, az) -> (bx, bz)` intersects any active
 * `TOPOLOGY_MASK.MOVE` wall or `chasm_pit` in `compiled` (inflated by `entityRadius`).
 * Zero allocations.
 */
export function isLocalSegmentBlockedByTopology(
  compiled: CompiledTileTopology,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  entityRadius = 0.55,
  activeOpenFeatureIds?: ReadonlySet<string>,
  activeClosedFeatureIds?: ReadonlySet<string>
): boolean {
  const walls = compiled.walls;
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    if ((w.mask & TOPOLOGY_MASK.MOVE) === 0) continue;
    if (w.linkedFeatureId) {
      if (w.defaultOpen) {
        if (!activeClosedFeatureIds || !activeClosedFeatureIds.has(w.linkedFeatureId)) continue;
      } else {
        if (activeOpenFeatureIds && activeOpenFeatureIds.has(w.linkedFeatureId)) continue;
      }
    }
    if (segmentsWithinDistance(ax, az, bx, bz, w.ax, w.az, w.bx, w.bz, w.halfWidth + entityRadius)) {
      return true;
    }
  }
  return false;
}

/** Returns true if a nav edge's `linkedFeatureId` is currently closed/blocking. */
function isNavEdgeClosed(
  compiled: CompiledTileTopology,
  edge: TopologyNavEdge,
  activeOpenFeatureIds?: ReadonlySet<string>,
  activeClosedFeatureIds?: ReadonlySet<string>
): boolean {
  const featId = edge.linkedFeatureId;
  if (!featId) return false;
  const walls = compiled.walls;
  let matchedWall = false;
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    if (w.linkedFeatureId !== featId || (w.mask & TOPOLOGY_MASK.MOVE) === 0) continue;
    matchedWall = true;
    if (w.defaultOpen) {
      if (activeClosedFeatureIds && activeClosedFeatureIds.has(featId)) return true;
    } else {
      if (!activeOpenFeatureIds || !activeOpenFeatureIds.has(featId)) return true;
    }
  }
  if (!matchedWall) {
    return Boolean(activeClosedFeatureIds && activeClosedFeatureIds.has(featId));
  }
  return false;
}

/**
 * Runs zero-allocation A* between `startIdx` and `goalIdx` on `compiled.navGraph`.
 * Writes the resulting node sequence into module-local `pathIndices[0..len-1]` and returns `len`
 * (0 if unreachable or invalid indices). Closed dynamic-gate edges carry cost `999`.
 */
function runIntraTileAStar(
  compiled: CompiledTileTopology,
  startIdx: number,
  goalIdx: number,
  activeOpenFeatureIds?: ReadonlySet<string>,
  activeClosedFeatureIds?: ReadonlySet<string>
): number {
  const nodes = compiled.navGraph.nodes;
  const edges = compiled.navGraph.edges;
  const nodeCount = Math.min(nodes.length, MAX_NAV_NODES);
  if (startIdx < 0 || startIdx >= nodeCount || goalIdx < 0 || goalIdx >= nodeCount) {
    lastAStarTotalCost = Infinity;
    return 0;
  }

  if (startIdx === goalIdx) {
    pathIndices[0] = startIdx;
    lastAStarTotalCost = 0;
    return 1;
  }

  for (let i = 0; i < nodeCount; i++) {
    gScore[i] = Infinity;
    fScore[i] = Infinity;
    cameFrom[i] = -1;
    closedSet[i] = 0;
    openSet[i] = 0;
  }

  const goalX = nodes[goalIdx].x;
  const goalZ = nodes[goalIdx].z;
  gScore[startIdx] = 0;
  fScore[startIdx] = Math.hypot(nodes[startIdx].x - goalX, nodes[startIdx].z - goalZ);
  openSet[startIdx] = 1;

  while (true) {
    let current = -1;
    let bestF = Infinity;
    for (let i = 0; i < nodeCount; i++) {
      if (openSet[i] && fScore[i] < bestF) {
        bestF = fScore[i];
        current = i;
      }
    }
    if (current < 0) {
      lastAStarTotalCost = Infinity;
      return 0;
    }

    if (current === goalIdx) {
      lastAStarTotalCost = gScore[goalIdx];
      let revLen = 0;
      let cur = goalIdx;
      while (cur >= 0 && revLen < MAX_NAV_NODES) {
        reverseScratch[revLen++] = cur;
        cur = cameFrom[cur];
      }
      for (let i = 0; i < revLen; i++) {
        pathIndices[i] = reverseScratch[revLen - 1 - i];
      }
      return revLen;
    }

    openSet[current] = 0;
    closedSet[current] = 1;

    for (let ei = 0; ei < edges.length; ei++) {
      const e = edges[ei];
      let neighbor = -1;
      if (e.a === current) neighbor = e.b;
      else if (e.b === current) neighbor = e.a;
      else continue;

      if (neighbor < 0 || neighbor >= nodeCount || closedSet[neighbor]) continue;

      const stepCost = isNavEdgeClosed(compiled, e, activeOpenFeatureIds, activeClosedFeatureIds)
        ? CLOSED_GATE_EDGE_COST
        : e.cost;
      const tentativeG = gScore[current] + stepCost;
      if (tentativeG < gScore[neighbor]) {
        cameFrom[neighbor] = current;
        gScore[neighbor] = tentativeG;
        fScore[neighbor] =
          tentativeG + Math.hypot(nodes[neighbor].x - goalX, nodes[neighbor].z - goalZ);
        openSet[neighbor] = 1;
      }
    }
  }
}

/**
 * Convenience wrapper returning the A* node sequence & total cost between two nav graph nodes.
 * Primarily for tests and diagnostic tooling; hot runtime loops use `resolveIntraTileWaypoint`.
 */
export function findIntraTileNavPath(
  compiled: CompiledTileTopology,
  startNodeIdx: number,
  goalNodeIdx: number,
  activeOpenFeatureIds?: ReadonlySet<string>,
  activeClosedFeatureIds?: ReadonlySet<string>
): { nodeIndices: number[]; totalCost: number } | null {
  const len = runIntraTileAStar(
    compiled,
    startNodeIdx,
    goalNodeIdx,
    activeOpenFeatureIds,
    activeClosedFeatureIds
  );
  if (len <= 0) return null;
  const out: number[] = new Array(len);
  for (let i = 0; i < len; i++) out[i] = pathIndices[i];
  return { nodeIndices: out, totalCost: lastAStarTotalCost };
}

/** Returns the guaranteed walkable escape anchor in world coordinates for a compiled tile. */
export function getTileSafeAnchorWorld(
  tileCenterX: number,
  tileCenterZ: number,
  compiled: CompiledTileTopology,
  out?: { x: number; z: number }
): { x: number; z: number } {
  const x = tileCenterX + compiled.safeAnchor[0];
  const z = tileCenterZ + compiled.safeAnchor[1];
  if (out) {
    out.x = x;
    out.z = z;
    return out;
  }
  return { x, z };
}

/**
 * Resolves the next intra-tile waypoint around interior topology walls/chasms using zero-alloc A*.
 *
 * - Returns `null` when straight-line movement from `(fromX, fromZ)` to `(toX, toZ)` does NOT
 *   intersect any active `TOPOLOGY_MASK.MOVE` wall/chasm on this tile (caller steers directly).
 * - Otherwise returns the furthest directly visible waypoint along the A* path through the tile's
 *   6-10 `TopologyNavGraph` nodes (mutating `out` when provided for zero-allocation hot loops).
 */
export function resolveIntraTileWaypoint(
  compiled: CompiledTileTopology,
  tileCenterX: number,
  tileCenterZ: number,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  entityRadius = 0.55,
  activeOpenFeatureIds?: ReadonlySet<string>,
  activeClosedFeatureIds?: ReadonlySet<string>,
  out?: { x: number; z: number }
): { x: number; z: number } | null {
  const startLx = fromX - tileCenterX;
  const startLz = fromZ - tileCenterZ;
  const goalLx = toX - tileCenterX;
  const goalLz = toZ - tileCenterZ;

  // Fast exit: direct segment does not hit any interior MOVE wall or chasm_pit
  if (
    !isLocalSegmentBlockedByTopology(
      compiled,
      startLx,
      startLz,
      goalLx,
      goalLz,
      entityRadius,
      activeOpenFeatureIds,
      activeClosedFeatureIds
    )
  ) {
    return null;
  }

  const nodes = compiled.navGraph.nodes;
  const nodeCount = Math.min(nodes.length, MAX_NAV_NODES);
  if (nodeCount === 0) return null;

  // 1. Pick start node: nearest unobstructed node from current position
  //    (secondary pass with tight radius 0.25*r keeps pocketed heroes on the SAME side of walls).
  let bestStartClear = -1;
  let bestStartClearDistSq = Infinity;
  let bestStartTight = -1;
  let bestStartTightDistSq = Infinity;
  let bestStartAny = 0;
  let bestStartAnyDistSq = Infinity;

  for (let i = 0; i < nodeCount; i++) {
    const n = nodes[i];
    const dx = n.x - startLx;
    const dz = n.z - startLz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestStartAnyDistSq) {
      bestStartAnyDistSq = dSq;
      bestStartAny = i;
    }
    if (
      dSq < bestStartClearDistSq &&
      !isLocalSegmentBlockedByTopology(
        compiled,
        startLx,
        startLz,
        n.x,
        n.z,
        entityRadius,
        activeOpenFeatureIds,
        activeClosedFeatureIds
      )
    ) {
      bestStartClearDistSq = dSq;
      bestStartClear = i;
    } else if (
      bestStartClear < 0 &&
      dSq < bestStartTightDistSq &&
      !isLocalSegmentBlockedByTopology(
        compiled,
        startLx,
        startLz,
        n.x,
        n.z,
        entityRadius * 0.25,
        activeOpenFeatureIds,
        activeClosedFeatureIds
      )
    ) {
      bestStartTightDistSq = dSq;
      bestStartTight = i;
    }
  }
  const startIdx =
    bestStartClear >= 0 ? bestStartClear : bestStartTight >= 0 ? bestStartTight : bestStartAny;

  // 2. Pick goal node: if goal is outside this tile, prefer the portal node closest to the goal;
  //    otherwise pick the nearest unobstructed node to the local goal.
  const goalOutsideTile = Math.abs(goalLx) > 32 || Math.abs(goalLz) > 32;
  let bestGoalPreferred = -1;
  let bestGoalPreferredDistSq = Infinity;
  let bestGoalAny = 0;
  let bestGoalAnyDistSq = Infinity;

  for (let i = 0; i < nodeCount; i++) {
    const n = nodes[i];
    const dx = n.x - goalLx;
    const dz = n.z - goalLz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestGoalAnyDistSq) {
      bestGoalAnyDistSq = dSq;
      bestGoalAny = i;
    }
    if (goalOutsideTile) {
      if (n.portalDir && dSq < bestGoalPreferredDistSq) {
        bestGoalPreferredDistSq = dSq;
        bestGoalPreferred = i;
      }
    } else if (
      dSq < bestGoalPreferredDistSq &&
      !isLocalSegmentBlockedByTopology(
        compiled,
        n.x,
        n.z,
        goalLx,
        goalLz,
        entityRadius,
        activeOpenFeatureIds,
        activeClosedFeatureIds
      )
    ) {
      bestGoalPreferredDistSq = dSq;
      bestGoalPreferred = i;
    }
  }
  const goalIdx = bestGoalPreferred >= 0 ? bestGoalPreferred : bestGoalAny;

  // 3. Run zero-alloc A*
  const pathLen = runIntraTileAStar(
    compiled,
    startIdx,
    goalIdx,
    activeOpenFeatureIds,
    activeClosedFeatureIds
  );
  if (pathLen <= 0) {
    return getTileSafeAnchorWorld(tileCenterX, tileCenterZ, compiled, out);
  }

  // 4. String-pulling lookahead: pick the furthest path node directly reachable without hitting a wall
  let chosenNodeIdx = -1;
  for (let k = pathLen - 1; k >= 0; k--) {
    const idx = pathIndices[k];
    const n = nodes[idx];
    const dx = n.x - startLx;
    const dz = n.z - startLz;
    const dSq = dx * dx + dz * dz;
    if (
      !isLocalSegmentBlockedByTopology(
        compiled,
        startLx,
        startLz,
        n.x,
        n.z,
        entityRadius,
        activeOpenFeatureIds,
        activeClosedFeatureIds
      )
    ) {
      if (dSq > ARRIVE_NODE_DIST_SQ) {
        chosenNodeIdx = idx;
        break;
      }
      // Already standing right at this node -> advance to the next node along the path
      if (k + 1 < pathLen) {
        chosenNodeIdx = pathIndices[k + 1];
        break;
      }
    }
  }

  if (chosenNodeIdx < 0) {
    const first = nodes[pathIndices[0]];
    const dSq = (first.x - startLx) * (first.x - startLx) + (first.z - startLz) * (first.z - startLz);
    chosenNodeIdx = dSq > ARRIVE_NODE_DIST_SQ || pathLen === 1 ? pathIndices[0] : pathIndices[1];
  }

  const chosen = nodes[chosenNodeIdx];
  const wx = tileCenterX + chosen.x;
  const wz = tileCenterZ + chosen.z;
  if (out) {
    out.x = wx;
    out.z = wz;
    return out;
  }
  return { x: wx, z: wz };
}
