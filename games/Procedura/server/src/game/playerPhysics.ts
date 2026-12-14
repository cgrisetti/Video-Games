import { EnemyState, HERO_ROSTER, PlayerInputState, PlayerState } from '../../../shared/protocol.js';
import {
  computeTangentSlideStep,
  estimateObstacleNormal,
  integratePlayerMovement,
} from '../../../shared/playerPhysics.js';

export { computeTangentSlideStep, estimateObstacleNormal };

export interface DashPathHitResult {
  endX: number;
  endZ: number;
  distanceMoved: number;
  hitWall: boolean;
}

export interface EnemyLike {
  id: string;
  x: number;
  z: number;
  hp: number;
  scale: number;
  state: EnemyState['state'];
  stunTimer: number;
  slowTimer: number;
  slowed?: boolean;
  isBoss?: boolean;
  channeling?: boolean;
  /** Chill (skill trees read and set it: Frost Ring, Ice Prison) */
  chillTimer?: number;
  chilled?: boolean;
  /** Slow strength while chilled (CHILL_SLOW_MULT 0.72 = 28% slower; Cold Snap makes it 0.62) */
  chillMult?: number;
}

export class PlayerPhysics {
  /**
   * Computes Barney McBare's "Overconfident Resilience" stacks:
   * +1 stack per enemy or rival hero within 6 world units, scaling up to 5x.
   */
  public static computeResilienceStacks(
    player: PlayerState,
    enemies: Iterable<EnemyLike>,
    otherPlayers: Iterable<PlayerState>,
    forcedStacksBonus = 0
  ): number {
    if (player.heroClass !== 'garrik') return 0;

    let nearby = 0;
    for (const en of enemies) {
      if (Math.hypot(en.x - player.x, en.z - player.z) <= 6.0) {
        nearby++;
      }
    }
    for (const other of otherPlayers) {
      if (
        other.id !== player.id &&
        other.team !== player.team &&
        other.respawnTimer <= 0 &&
        !other.extracted
      ) {
        if (Math.hypot(other.x - player.x, other.z - player.z) <= 6.0) {
          nearby++;
        }
      }
    }
    return Math.min(5, nearby + forcedStacksBonus);
  }

  /**
   * Applies out-of-combat HP regeneration using each hero's `outOfCombatRegen` (e.g. +14 HP/s for Barney McBare)
   * after 5.5s out of combat.
   */
  public static applyOutOfCombatRegen(
    player: PlayerState,
    secondsSinceDamage: number,
    dt: number
  ): void {
    if (player.respawnTimer > 0 || player.extracted || player.hp >= player.maxHp) return;

    const meta = HERO_ROSTER[player.heroClass] || HERO_ROSTER.garrik;
    const threshold = 5.5;

    if (secondsSinceDamage >= threshold) {
      const regenRate = meta.outOfCombatRegen;
      player.hp = Math.min(player.maxHp, player.hp + regenRate * dt);
    }
  }

  /**
   * Integrates hero movement with variable hero collision radius (0.72 for Barney's large frame).
   * Delegates to the shared pure physics module so client prediction matches server identically.
   */
  public static integrateMovement(
    player: PlayerState,
    input: PlayerInputState,
    enemies: Iterable<EnemyLike>,
    isWalkable: (wx: number, wz: number, radius: number) => boolean,
    dt: number,
    turfSpeedMult: number = 1.0,
    zoneSpeedMult: number = 1.0
  ): boolean {
    return integratePlayerMovement(
      player,
      input,
      enemies,
      isWalkable,
      dt,
      turfSpeedMult,
      zoneSpeedMult
    );
  }

  /**
   * Executes a multi-step swept dash (used by Barney's 12-unit Shield-less Charge & Fungalina's Vault Dash).
   * Calls onStep at every point along the path so server-authoritative collision hits every foe in the rush.
   */
  public static performSweptDash(
    player: PlayerState,
    angle: number,
    maxDistance: number,
    isWalkable: (wx: number, wz: number, radius: number) => boolean,
    onStep?: (x: number, z: number) => void
  ): DashPathHitResult {
    const meta = HERO_ROSTER[player.heroClass] || HERO_ROSTER.garrik;
    const radius = meta.collisionRadius || 0.55;
    const steps = Math.max(8, Math.ceil(maxDistance / 0.55));
    const stepDist = maxDistance / steps;
    const dirX = Math.sin(angle);
    const dirZ = Math.cos(angle);

    let moved = 0;
    let hitWall = false;

    for (let i = 0; i < steps; i++) {
      const nx = player.x + dirX * stepDist;
      const nz = player.z + dirZ * stepDist;
      if (isWalkable(nx, nz, radius)) {
        player.x = nx;
        player.z = nz;
        moved += stepDist;
        if (onStep) onStep(nx, nz);
      } else {
        hitWall = true;
        break;
      }
    }

    return {
      endX: player.x,
      endZ: player.z,
      distanceMoved: moved,
      hitWall,
    };
  }
}

/**
 * Sweeps an entity along `(dirX, dirZ)` for `distance` units (negative distance pulls backward),
 * clamping every sub-0.4u step against `isWalkable` (`TOPOLOGY_MASK.MOVE` walls, `chasm_pit`
 * edges, tile borders, and solid obstacles) so no hero or mob is ever shoved into a pit or wall.
 */
export function applyClampedKnockback(
  entity: { x: number; z: number },
  dirX: number,
  dirZ: number,
  distance: number,
  entityRadius: number,
  isWalkable: (wx: number, wz: number, radius: number) => boolean
): number {
  if (Math.abs(distance) < 1e-4) return 0;
  const len = Math.hypot(dirX, dirZ);
  if (len < 1e-6) return 0;

  let nxDir = dirX / len;
  let nzDir = dirZ / len;
  let totalDist = distance;
  if (totalDist < 0) {
    nxDir = -nxDir;
    nzDir = -nzDir;
    totalDist = -totalDist;
  }

  const steps = Math.max(6, Math.ceil(totalDist / 0.4));
  const stepDist = totalDist / steps;
  let moved = 0;

  for (let i = 0; i < steps; i++) {
    const nx = entity.x + nxDir * stepDist;
    const nz = entity.z + nzDir * stepDist;
    if (isWalkable(nx, nz, entityRadius)) {
      entity.x = nx;
      entity.z = nz;
      moved += stepDist;
    } else {
      break;
    }
  }

  return moved;
}

const SPAWN_CLAMP_ANGLES: readonly number[] = [
  0,
  Math.PI / 4,
  -Math.PI / 4,
  Math.PI / 2,
  -Math.PI / 2,
  (3 * Math.PI) / 4,
  -(3 * Math.PI) / 4,
  Math.PI,
];

/**
 * Clamps a summon/ground-spawn position `(targetX, targetZ)` against `isWalkable` (`MASK.MOVE`)
 * so summons (e.g. Barnaby's Skeleton Interns) never spawn inside a `chasm_pit` or solid wall.
 * Steps back along the segment toward `(originX, originZ)` if blocked, then probes radially.
 */
export function clampSpawnPointWalkable(
  originX: number,
  originZ: number,
  targetX: number,
  targetZ: number,
  entityRadius: number,
  isWalkable: (wx: number, wz: number, radius: number) => boolean
): [number, number] {
  if (isWalkable(targetX, targetZ, entityRadius)) {
    return [targetX, targetZ];
  }

  const dx = targetX - originX;
  const dz = targetZ - originZ;
  const dist = Math.hypot(dx, dz);
  if (dist > 1e-4) {
    const steps = Math.max(8, Math.ceil(dist / 0.4));
    for (let i = steps - 1; i >= 0; i--) {
      const frac = i / steps;
      const px = originX + dx * frac;
      const pz = originZ + dz * frac;
      if (isWalkable(px, pz, entityRadius)) {
        return [px, pz];
      }
    }
  }

  for (const r of [0.8, 1.6, 2.4]) {
    for (const ang of SPAWN_CLAMP_ANGLES) {
      const px = originX + Math.sin(ang) * r;
      const pz = originZ + Math.cos(ang) * r;
      if (isWalkable(px, pz, entityRadius)) {
        return [px, pz];
      }
    }
  }

  // If even origin is unwalkable (e.g. unit test placing caster on a sealed tile), preserve target.
  return isWalkable(originX, originZ, entityRadius) ? [originX, originZ] : [targetX, targetZ];
}
