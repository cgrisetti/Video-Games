/**
 * Mob aggro, leash and chill rules.
 * Extracted verbatim from GameRoom.ts and inputHandler.ts in Wave 4 Phase 0 (seam S3)
 * so Track E can retune PvE without editing GameRoom.ts. Owned by Track E.
 */
import type { PlayerState, SpecialEnemyId } from '../../../shared/protocol.js';
import type { SpecialEnemyAggroMode } from '../../../shared/decks/specialEnemies.js';
import { CHILL_SLOW_MULT } from '../../../shared/balance/combat.js';
import { hasSkill } from '../../../shared/skillTrees.js';
import {
  isPointInTopologyZone,
  type CompiledTileTopology,
} from '../../../shared/tileTopology.js';
import { resolveIntraTileWaypoint } from '../ai/tileNavGraph.js';
import { isConcealedFrom } from './teamRules.js';
import {
  COLD_SNAP_CHILL_MULT,
  MOB_AGGRO_RADIUS,
  MOB_AGGRO_RADIUS_BOSS,
  MOB_DROP_AGGRO_DIST,
  MOB_DROP_AGGRO_DIST_BOSS,
  LEASH_TILE_INSET_FRAC,
  SPAWN_AND_LEASH_CONFIG,
} from '../../../shared/balance/pve.js';

/** Anchor ring radius for `toll_ring` specialists (ignores passersby outside unless attacked). */
export const TOLL_RING_AGGRO_RADIUS = 5.5;
/** Tighter safe-lane ignore threshold for `brush_watcher` specialists when hero stays on the safe road. */
export const BRUSH_WATCHER_SAFE_LANE_RADIUS = 4.2;

/** The enemy fields these rules read; satisfied by GameRoom's InternalEnemy and playerPhysics' EnemyLike. */
export interface MobAggroSubject {
  x: number;
  z: number;
  homeX: number;
  homeZ: number;
  isBoss?: boolean;
  championTileId?: string | null;
  provoked?: boolean;
  specialistId?: SpecialEnemyId;
  aggroMode?: SpecialEnemyAggroMode;
  aggroRadiusOverride?: number;
}

export interface MobChillSubject {
  chillTimer?: number;
  chilled?: boolean;
  chillMult?: number;
}

/** Distance at which an idle mob notices the nearest hero. */
export function getAggroRadius(en: MobAggroSubject): number {
  if (en.aggroRadiusOverride !== undefined) return en.aggroRadiusOverride;
  if (en.aggroMode === 'toll_ring') return TOLL_RING_AGGRO_RADIUS;
  return en.isBoss || en.championTileId ? MOB_AGGRO_RADIUS_BOSS : MOB_AGGRO_RADIUS;
}

/** True when local point `(lx, lz)` lies inside any `safe_lane` zone of `compiled`. */
export function isLocalPointInSafeLane(
  compiled: CompiledTileTopology | null | undefined,
  lx: number,
  lz: number
): boolean {
  if (!compiled) return false;
  for (let i = 0; i < compiled.zones.length; i++) {
    const z = compiled.zones[i];
    if (z.kind === 'safe_lane' && isPointInTopologyZone(z, lx, lz)) {
      return true;
    }
  }
  return false;
}

export interface AggroSelectionContext {
  tileSize: number;
  getCompiledTopology?: (gx: number, gz: number) => CompiledTileTopology | null;
  isHeroInBrush?: (hero: PlayerState) => boolean;
}

export interface AggroTargetSelection {
  target: PlayerState | null;
  dist: number;
  /** True when the selected hero satisfies this mob's aggro acquisition rule (respecting `aggroMode`). */
  canAcquire: boolean;
}

/**
 * Selects the best visible hero target for `en`, enforcing Wave B safe-lane `aggroMode`
 * discipline so safe-lane travel keeps `combatTicksPct` inside 55-70%:
 *
 * - `'toll_ring'`: ignores passersby outside a `5.5u` ring around `(en.homeX, en.homeZ)` unless
 *   already provoked/attacked.
 * - `'brush_watcher'`: prioritizes heroes stepping off the `safe_lane` or into brush pockets up
 *   to `aggroRadius`; heroes staying strictly inside a `safe_lane` are ignored outside `4.2u`.
 * - `'standard'` (or unset): standard nearest visible hero within `getAggroRadius(en)`.
 */
export function selectAggroTarget(
  en: MobAggroSubject,
  candidates: readonly PlayerState[],
  ctx?: AggroSelectionContext
): AggroTargetSelection {
  if (candidates.length === 0) {
    return { target: null, dist: Infinity, canAcquire: false };
  }

  const aggroRadius = getAggroRadius(en);
  const mode: SpecialEnemyAggroMode = en.aggroMode ?? 'standard';
  const tileSize = ctx?.tileSize ?? 64;

  if (mode === 'toll_ring') {
    let best: PlayerState | null = null;
    let bestDist = Infinity;
    let bestCanAcquire = false;
    const ringR = en.aggroRadiusOverride ?? TOLL_RING_AGGRO_RADIUS;

    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i];
      if (isConcealedFrom(cand, en.x, en.z)) continue;
      const distToMob = Math.hypot(cand.x - en.x, cand.z - en.z);
      const distToAnchor = Math.hypot(cand.x - en.homeX, cand.z - en.homeZ);
      const insideRing = distToAnchor <= ringR;
      if (!en.provoked && !insideRing) {
        // Track nearest visible hero only as fallback if provoked later, but never acquire outside ring
        if (!bestCanAcquire && distToMob < bestDist) {
          best = cand;
          bestDist = distToMob;
        }
        continue;
      }
      if (!bestCanAcquire || distToMob < bestDist) {
        best = cand;
        bestDist = distToMob;
        bestCanAcquire = en.provoked ? true : insideRing;
      }
    }
    return { target: best, dist: bestDist, canAcquire: bestCanAcquire };
  }

  if (mode === 'brush_watcher') {
    let bestPriority: PlayerState | null = null;
    let bestPriorityDist = Infinity;
    let bestFallback: PlayerState | null = null;
    let bestFallbackDist = Infinity;

    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i];
      const inBrush = ctx?.isHeroInBrush ? ctx.isHeroInBrush(cand) : Boolean(cand.concealed);
      // A brush_watcher notices rustling brush ambushers within aggroRadius even before close proximity
      if (!inBrush && isConcealedFrom(cand, en.x, en.z)) continue;
      const dist = Math.hypot(cand.x - en.x, cand.z - en.z);
      let inSafeLane = false;
      if (ctx?.getCompiledTopology) {
        const gx = Math.round(cand.x / tileSize);
        const gz = Math.round(cand.z / tileSize);
        const compiled = ctx.getCompiledTopology(gx, gz);
        inSafeLane = isLocalPointInSafeLane(compiled, cand.x - gx * tileSize, cand.z - gz * tileSize);
      }

      const offSafeLaneOrBrush = inBrush || !inSafeLane;
      if (offSafeLaneOrBrush && dist <= aggroRadius) {
        if (dist < bestPriorityDist) {
          bestPriority = cand;
          bestPriorityDist = dist;
        }
      } else if (dist < bestFallbackDist) {
        bestFallback = cand;
        bestFallbackDist = dist;
      }
    }

    if (bestPriority) {
      return { target: bestPriority, dist: bestPriorityDist, canAcquire: true };
    }
    if (bestFallback) {
      const canAcquire = Boolean(en.provoked) || bestFallbackDist <= BRUSH_WATCHER_SAFE_LANE_RADIUS;
      return { target: bestFallback, dist: bestFallbackDist, canAcquire };
    }
    return { target: null, dist: Infinity, canAcquire: false };
  }

  // Standard aggro: nearest visible hero
  let best: PlayerState | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    if (isConcealedFrom(cand, en.x, en.z)) continue;
    const d = Math.hypot(cand.x - en.x, cand.z - en.z);
    if (d < bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  return {
    target: best,
    dist: bestDist,
    canAcquire: best !== null && (Boolean(en.provoked) || bestDist <= aggroRadius),
  };
}

/** A provoked mob drops its target beyond this distance. */
export function getDropAggroDistance(en: MobAggroSubject): number {
  return en.isBoss ? MOB_DROP_AGGRO_DIST_BOSS : MOB_DROP_AGGRO_DIST;
}

/**
 * True when a provoked, non-patrol mob must walk back (LEASHING): it left its home tile footprint
 * (tileSize square centered on the tile holding its home, inset by LEASH_TILE_INSET_FRAC), or
 * (backstop) strayed past leashMaxTileWidths x tileSize from home. Pass isPatrol to exempt patrols.
 */
export function shouldLeash(en: MobAggroSubject, tileSize: number, isPatrol = false): boolean {
  if (isPatrol) return false;
  const maxLeash = SPAWN_AND_LEASH_CONFIG.leashMaxTileWidths * tileSize;
  if (Math.hypot(en.x - en.homeX, en.z - en.homeZ) > maxLeash) return true;
  const cx = Math.round(en.homeX / tileSize) * tileSize;
  const cz = Math.round(en.homeZ / tileSize) * tileSize;
  const half = tileSize * (0.5 - LEASH_TILE_INSET_FRAC);
  // A home already inside the inset margin has no footprint to leave; only the backstop applies
  if (Math.abs(en.homeX - cx) > half || Math.abs(en.homeZ - cz) > half) return false;
  return Math.abs(en.x - cx) > half || Math.abs(en.z - cz) > half;
}

/** Movement multiplier from Chill (1 when not chilled). */
export function getMobChillSpeedMult(en: MobChillSubject): number {
  return en.chilled ? (en.chillMult ?? CHILL_SLOW_MULT) : 1;
}

/** Chill a mob; Brrr-gitta's Cold Snap (mirella_A1b) makes her chill slow harder. */
export function applyMobChill(en: MobChillSubject, attacker: PlayerState, seconds: number): void {
  en.chillTimer = Math.max(en.chillTimer ?? 0, seconds);
  en.chilled = true;
  if (attacker.heroClass === 'mirella' && hasSkill(attacker, 'mirella_A1b')) {
    en.chillMult = COLD_SNAP_CHILL_MULT;
  }
}

/**
 * Resolves the immediate steering target for a `LEASHING` (`state === 'return'`) mob so it routes
 * smoothly around interior tile topology walls/chasms via `tileNavGraph` while maintaining strict
 * tile-bound leashing (`shouldLeash`).
 */
export function resolveMobReturnTarget(
  en: Pick<MobAggroSubject, 'x' | 'z' | 'homeX' | 'homeZ'>,
  tileSize: number,
  getCompiledTopology: (gx: number, gz: number) => CompiledTileTopology | null,
  mobRadius = 0.45,
  activeOpenFeatureIds?: ReadonlySet<string>,
  activeClosedFeatureIds?: ReadonlySet<string>,
  out?: { x: number; z: number }
): { x: number; z: number } {
  const gx = Math.round(en.x / tileSize);
  const gz = Math.round(en.z / tileSize);
  const compiled = getCompiledTopology(gx, gz);
  if (compiled) {
    const wp = resolveIntraTileWaypoint(
      compiled,
      gx * tileSize,
      gz * tileSize,
      en.x,
      en.z,
      en.homeX,
      en.homeZ,
      mobRadius,
      activeOpenFeatureIds,
      activeClosedFeatureIds,
      out
    );
    if (wp) return wp;
  }
  if (out) {
    out.x = en.homeX;
    out.z = en.homeZ;
    return out;
  }
  return { x: en.homeX, z: en.homeZ };
}
