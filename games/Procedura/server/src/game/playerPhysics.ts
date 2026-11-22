import { HERO_ROSTER, PlayerInputState, PlayerState } from '../../../shared/protocol.js';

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
  state: 'chase' | 'attack' | 'stunned';
  stunTimer: number;
  slowTimer: number;
  slowed?: boolean;
  isBoss?: boolean;
  channeling?: boolean;
}

export class PlayerPhysics {
  /**
   * Computes Thane Garrik's "Overconfident Resilience" stacks:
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
      if (other.id !== player.id && other.respawnTimer <= 0 && !other.extracted) {
        if (Math.hypot(other.x - player.x, other.z - player.z) <= 6.0) {
          nearby++;
        }
      }
    }
    return Math.min(5, nearby + forcedStacksBonus);
  }

  /**
   * Applies Trophy Inversion out-of-combat fast HP regeneration.
   * Thane Garrik regenerates +14 HP/s (or +22 HP/s with Mithril Swagger) after 3.5s out of combat.
   */
  public static applyOutOfCombatRegen(
    player: PlayerState,
    secondsSinceDamage: number,
    dt: number
  ): void {
    if (player.respawnTimer > 0 || player.extracted || player.hp >= player.maxHp) return;

    const meta = HERO_ROSTER[player.heroClass] || HERO_ROSTER.garrik;
    const threshold =
      player.heroClass === 'garrik' && player.chosenTalents.includes('garrik_4a') ? 2.2 : 3.5;

    if (secondsSinceDamage >= threshold) {
      let regenRate = meta.outOfCombatRegen;
      if (player.heroClass === 'garrik' && player.chosenTalents.includes('garrik_4a')) {
        regenRate = 22;
      }
      player.hp = Math.min(player.maxHp, player.hp + regenRate * dt);
    }
  }

  /**
   * Integrates hero movement with variable hero collision radius (0.72 for Garrik's large frame).
   */
  public static integrateMovement(
    player: PlayerState,
    input: PlayerInputState,
    enemies: Iterable<EnemyLike>,
    isWalkable: (wx: number, wz: number, radius: number) => boolean,
    dt: number
  ): boolean {
    const meta = HERO_ROSTER[player.heroClass] || HERO_ROSTER.garrik;
    const radius = meta.collisionRadius || 0.55;

    let { moveX, moveZ } = input;
    const len = Math.hypot(moveX, moveZ);
    if (len > 1) {
      moveX /= len;
      moveZ /= len;
    }

    let speedMult = player.activeBuffs.speed > 0 ? 1.35 : 1.0;
    if (player.activeBuffs.chilled > 0) speedMult *= 0.72;

    // Lyra Passive: Windrunner's Stride (+24% move speed when kiting away from threats)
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

    const speed = player.moveSpeed * speedMult;
    const vx = moveX * speed;
    const vz = moveZ * speed;

    const targetX = player.x + vx * dt;
    const targetZ = player.z + vz * dt;

    if (isWalkable(targetX, player.z, radius)) {
      player.x = targetX;
      player.vx = vx;
    } else {
      player.vx = 0;
    }

    if (isWalkable(player.x, targetZ, radius)) {
      player.z = targetZ;
      player.vz = vz;
    } else {
      player.vz = 0;
    }

    player.aimAngle = input.aimAngle;
    return len > 0.08;
  }

  /**
   * Executes a multi-step swept dash (used by Garrik's 12-unit Shield-less Charge & Lyra's Vault Dash).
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
