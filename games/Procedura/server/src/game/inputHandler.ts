import {
  AbilityTriggerPayload,
  CombatFloatingEvent,
  GameAudioEvent,
  GroundTelegraphState,
  HERO_ROSTER,
  HeroAnimState,
  HeroId,
  ObjectiveState,
  ObstacleData,
  PlayerInputState,
  PlayerState,
  ProjectileState,
  TeamId,
  TileOwner,
} from '../../../shared/protocol.js';
import { LEVEL_SCALING_CONFIG } from '../../../shared/balanceConfig.js';
import { hasSkill, skillMod } from '../../../shared/skillTrees.js';
import { EnemyLike, PlayerPhysics, applyClampedKnockback } from './playerPhysics.js';
import { canHeroDamageHero } from './teamRules.js';
import { applyMobChill } from './mobAggro.js';
import {
  castVaelenCinderNova,
  castVaelenCoolingSalve,
  castVaelenFirebolt,
  castVaelenFlameWall,
  castVaelenMeteorCall,
} from './heroes/vaelen.js';
import {
  castBedpaniaBedsideManner,
  castBedpaniaEmergencyWard,
  castBedpaniaLeechesAndLint,
  castBedpaniaPoulticeSplash,
  castBedpaniaStarchyBandageWrap,
} from './heroes/bedpania.js';
import {
  castSneaksworthCurtainCall,
  castSneaksworthDaggers,
  castSneaksworthShadowLunge,
  castSneaksworthSmokeAndSpurs,
} from './heroes/sneaksworth.js';
import {
  castBarnabyForm12BStamp,
  castBarnabyHostileTakeover,
  castBarnabyRedTapeBolt,
  castBarnabyUnpaidInternship,
} from './heroes/barnaby.js';
import {
  castReginaldBaggageClaim,
  castReginaldExcessBaggage,
  castReginaldVaultDrop,
  castReginaldWallop,
} from './heroes/reginald.js';

export interface CombatContext {
  enemies: Iterable<EnemyLike>;
  spawners: Iterable<{ id: string; x: number; z: number; hp: number }>;
  otherPlayers: Iterable<PlayerState>;
  banners?: Iterable<{
    tileId: string;
    x: number;
    z: number;
    hp: number;
    owner: TileOwner;
  }>;
  objective?: ObjectiveState | null;
  isWalkable: (wx: number, wz: number, radius?: number) => boolean;
  damageEnemy: (enemy: EnemyLike, amount: number, attacker: PlayerState, isCrit?: boolean) => void;
  igniteEnemy?: (enemyId: string, ownerId: string, durationSeconds: number) => void;
  onVaelenRehealStarted?: (playerId: string, totalHeal: number, durationSeconds: number) => void;
  damageSpawner: (spawner: { id: string; x: number; z: number; hp: number }, amount: number, attacker: PlayerState) => void;
  /** Tile set-pieces a hero can hit (brazier, vat, stall, statue). `hitRadius` is how close a hit must land. */
  features?: Iterable<{ id: string; x: number; z: number; hitRadius: number }>;
  /** Hits that land on a set-piece that is not ready (spent, already tipped) are ignored by the room. */
  damageFeature?: (featureId: string, amount: number, attacker: PlayerState) => void;
  damageHero?: (victim: PlayerState, amount: number, attacker: PlayerState, isCrit?: boolean) => void;
  damageBanner?: (tileId: string, amount: number, attacker: PlayerState) => void;
  damageObjective?: (amount: number, attacker: PlayerState) => void;
  spawnProjectile: (opts: {
    ownerId: string;
    kind: ProjectileState['kind'];
    x: number;
    z: number;
    vx: number;
    vz: number;
    aimAngle: number;
    radius: number;
    ttl: number;
    color: string;
    damage: number;
    aoeRadius?: number;
    stunDuration?: number;
    knockback?: number;
    pierceLeft?: number;
    appliesBurn?: boolean;
    appliesChill?: boolean;
    bossMultiplier?: number;
    critChance?: number;
  }) => void;
  spawnVisualEffect: (
    ownerId: string,
    kind: ProjectileState['kind'],
    x: number,
    z: number,
    aimAngle: number,
    radius: number,
    color: string,
    ttl?: number
  ) => void;
  spawnTelegraph: (opts: {
    ownerId: string;
    kind: GroundTelegraphState['kind'];
    x: number;
    z: number;
    radius: number;
    angle?: number;
    length?: number;
    ttl: number;
    color: string;
    concealedFromTeam?: TeamId | null;
    /** Damage multiplier the room applies when this telegraph lands (Meteor Shower) */
    damageScale?: number;
    /** Leave a burning crater on impact (Meteor Shower) */
    crater?: boolean;
  }) => void;
  placeTemporaryObstacle: (
    worldX: number,
    worldZ: number,
    kind: ObstacleData['kind'],
    radius: number,
    durationMs: number
  ) => void;
  interruptBossChanneling: (attacker: PlayerState, centerX: number, centerZ: number, radius: number) => boolean;
  pushFloatingEvent: (
    x: number,
    z: number,
    text: string,
    color: string,
    kind: CombatFloatingEvent['kind'],
    meta?: { targetId?: string; sourceId?: string; amount?: number; isCritical?: boolean }
  ) => void;
  emitSoundEvent: (ev: Omit<GameAudioEvent, 'id'>) => void;
  setPlayerAnimLock: (playerId: string, anim: HeroAnimState, durationSeconds: number) => void;
  /** Skill-tree hooks (patch 0.5.0). All optional so unit tests can omit them. */
  tauntEnemy?: (enemyId: string, heroId: string, seconds: number) => void;
  forceResilience?: (playerId: string, seconds: number) => void;
  onBriarSnare?: (player: PlayerState, x: number, z: number, radius: number, hits: number) => void;
  inOwnSkillZone?: (ownerId: string, x: number, z: number) => boolean;
  scheduleBlast?: (opts: {
    ownerId: string;
    x: number;
    z: number;
    radius: number;
    damage: number;
    delaySec: number;
    color: string;
  }) => void;
  healAlliesNear?: (
    player: PlayerState,
    radius: number,
    amount: number,
    opts?: { nearestOnly?: boolean; cleanse?: boolean }
  ) => void;
  /** Sister Bedpania combat hooks */
  applyArmorShredEnemy?: (enemyId: string, pct: number, seconds: number) => void;
  onBedpaniaHiccup?: (playerId: string) => void;
  onBedpaniaAllyHeal?: (caster: PlayerState, target: PlayerState, amount: number) => void;
  onBedpaniaTriageEconomy?: (caster: PlayerState) => void;
  /** Batch 4 hero combat hooks */
  onSneaksworthBackstab?: (playerId: string, damage: number) => void;
  onBarnabyLaborStrike?: (playerId: string) => void;
}

/** Cooldown after skill-tree reductions (never below 40% of the base). */
export function skillCooldown(player: PlayerState, base: number, key: 'cdQ' | 'cdW' | 'cdE' | 'cdR'): number {
  return Math.max(base * 0.4, base - skillMod(player, key));
}

/** Small helpers for keystone timers / stacks stored on PlayerState. */
export function skillTimer(player: PlayerState, key: string): number {
  return player.skillTimers?.[key] ?? 0;
}
export function setSkillTimer(player: PlayerState, key: string, seconds: number): void {
  player.skillTimers = player.skillTimers ?? {};
  player.skillTimers[key] = Math.max(player.skillTimers[key] ?? 0, seconds);
}
export function skillStack(player: PlayerState, key: string): number {
  return player.skillStacks?.[key] ?? 0;
}
export function setSkillStack(player: PlayerState, key: string, value: number): void {
  player.skillStacks = player.skillStacks ?? {};
  player.skillStacks[key] = value;
}

/** Brrr-gitta "Cold Hands, Colder Heart": every Q / W / R chills her and loads 2 strong shards. */
function colderHeartOnCast(player: PlayerState): void {
  if (player.heroClass !== 'mirella' || !hasSkill(player, 'mirella_B4k')) return;
  player.activeBuffs.chilled = Math.max(player.activeBuffs.chilled, 2.0);
  setSkillStack(player, 'colder', 2);
}

/** Chill an enemy; Cold Snap (Brrr-gitta) makes her chill slow harder. */
function chillEnemy(en: EnemyLike, attacker: PlayerState, seconds: number): void {
  applyMobChill(en, attacker, seconds); // Wave 4 seam S3 (game/mobAggro.ts, Track E)
}

/** True for true melee heroes (Barney McBare, Sir Sneaksworth) for proximity passives like Downwind. */
export function isMeleeHero(heroId: HeroId): boolean {
  return heroId === 'garrik' || heroId === 'sneaksworth';
}

/** Downwind (lyra_B4k): +15% damage on targets more than 8 m away (mobs and rival heroes). */
export function getLyraDownwindDamageMult(
  attacker: PlayerState,
  targetX: number,
  targetZ: number
): number {
  if (
    attacker.heroClass === 'lyra' &&
    hasSkill(attacker, 'lyra_B4k') &&
    Math.hypot(targetX - attacker.x, targetZ - attacker.z) > 8
  ) {
    return 1.15;
  }
  return 1.0;
}

/** Returns the rival team that should not see armed Fungal Bloom (lyra_A4k) traps. */
export function getArmedTrapConcealedTeam(ownerTeam: TeamId): TeamId {
  return ownerTeam === 'crimson' ? 'cobalt' : 'crimson';
}

/**
 * Computes Icicle Splinter (mirella_B1b) split-shard descriptors so both AoE and piercing
 * (Cold Hands, Colder Heart, aoeRadius === 0) Ice Shards split on chilled targets.
 */
export function buildIcicleSplinterProjectiles(
  proj: {
    ownerId: string;
    kind: ProjectileState['kind'];
    x: number;
    z: number;
    aimAngle: number;
    color: string;
    damage: number;
    noSplit?: boolean;
  },
  attacker: PlayerState,
  hitChilled: boolean
): Array<{
  ownerId: string;
  kind: ProjectileState['kind'];
  x: number;
  z: number;
  vx: number;
  vz: number;
  aimAngle: number;
  radius: number;
  ttl: number;
  color: string;
  damage: number;
  aoeRadius: number;
  pierceLeft: number;
  appliesChill: boolean;
  noSplit: boolean;
}> {
  if (
    proj.kind !== 'ice_shard' ||
    proj.noSplit ||
    !hitChilled ||
    !hasSkill(attacker, 'mirella_B1b')
  ) {
    return [];
  }
  return [-0.6, 0.6].map((off) => {
    const ang = proj.aimAngle + off;
    return {
      ownerId: proj.ownerId,
      kind: 'ice_shard',
      x: proj.x + Math.sin(ang) * 0.6,
      z: proj.z + Math.cos(ang) * 0.6,
      vx: Math.sin(ang) * 18,
      vz: Math.cos(ang) * 18,
      aimAngle: ang,
      radius: 0.3,
      ttl: 0.45,
      color: proj.color,
      damage: Math.round(proj.damage * 0.5),
      aoeRadius: 0,
      pierceLeft: 1,
      appliesChill: true,
      noSplit: true,
    };
  });
}

export class AbilityInputHandler {
  private static getClampedGroundTarget(
    player: PlayerState,
    aimWorldX: number,
    aimWorldZ: number,
    maxRange: number
  ): [number, number] {
    const dx = aimWorldX - player.x;
    const dz = aimWorldZ - player.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.01) {
      return [
        player.x + Math.sin(player.aimAngle) * Math.min(4, maxRange),
        player.z + Math.cos(player.aimAngle) * Math.min(4, maxRange),
      ];
    }
    const clamped = Math.min(dist, maxRange);
    return [player.x + (dx / dist) * clamped, player.z + (dz / dist) * clamped];
  }

  /**
   * Direct socket trigger handler for KeyQ / KeyW / KeyE / KeyR discrete packets.
   */
  public static handleDiscreteTrigger(
    player: PlayerState,
    payload: AbilityTriggerPayload,
    nextShotEmpowered: { value: boolean },
    ctx: CombatContext
  ): void {
    player.aimAngle = payload.aimAngle;
    const moveX = Math.max(-1, Math.min(1, Number(payload.moveX) || 0));
    const moveZ = Math.max(-1, Math.min(1, Number(payload.moveZ) || 0));
    const syntheticInput: PlayerInputState = {
      moveX,
      moveZ,
      aimAngle: payload.aimAngle,
      aimWorldX: payload.aimWorldX,
      aimWorldZ: payload.aimWorldZ,
      primaryAttack: false,
      abilityQ: payload.key === 'KeyQ',
      abilityW: payload.key === 'KeyW',
      abilityE: payload.key === 'KeyE',
      abilityR: payload.key === 'KeyR',
      interact: false,
    };
    this.evaluateCombatInput(player, syntheticInput, nextShotEmpowered, ctx);
  }

  /**
   * Authoritative server-side combat evaluation for LMB, KeyQ, KeyW/KeyE, and KeyR.
   */
  public static evaluateCombatInput(
    player: PlayerState,
    input: PlayerInputState,
    nextShotEmpowered: { value: boolean },
    ctx: CombatContext
  ): void {
    const meta = HERO_ROSTER[player.heroClass] || HERO_ROSTER.garrik;
    let dmgMult = player.activeBuffs.damage > 0 ? 1.38 : 1.0;
    const wasEmpowered = nextShotEmpowered.value;
    if (wasEmpowered) {
      // Skirmisher's Rhythm: the empowered shot after Vault Dash hits much harder
      dmgMult *= hasSkill(player, 'lyra_B2k') ? 1.8 : 1.35;
    }
    if (player.heroClass === 'garrik') {
      // Blood Up: each Resilience stack is also +6% damage
      if (hasSkill(player, 'garrik_B2k')) dmgMult *= 1 + 0.06 * player.armorStacks;
      // Glass Torso: every hit taken recently is +4% damage
      dmgMult *= 1 + 0.04 * skillStack(player, 'rage');
    }
    const baseDmg = Math.round(player.attackDamage * dmgMult);
    const lmbDmg = Math.round(baseDmg * (1 + skillMod(player, 'lmbDamagePct')));
    const critChance = 0.15 + (wasEmpowered ? 0.12 : 0) + skillMod(player, 'critChance');

    // Dedicated 5-slot authoritative combat kit for Abuelo (LMB, Q, W/RMB, E/Space Reheal, R Ult)
    if (player.heroClass === 'vaelen') {
      if (input.primaryAttack && player.cooldowns.lmb <= 0) {
        nextShotEmpowered.value = false;
        castVaelenFirebolt(player, baseDmg, ctx, critChance);
      }
      if (input.abilityQ && player.cooldowns.q <= 0) {
        castVaelenCinderNova(player, dmgMult, critChance, ctx);
      }
      if (input.abilityW && player.cooldowns.w <= 0) {
        castVaelenFlameWall(player, input, ctx);
      }
      if (input.abilityE && player.cooldowns.e <= 0) {
        castVaelenCoolingSalve(player, ctx);
      }
      if (input.abilityR && player.level >= LEVEL_SCALING_CONFIG.ultimateUnlockLevel && player.cooldowns.r <= 0) {
        castVaelenMeteorCall(player, input, ctx);
      }
      return;
    }

    // Dedicated 5-slot authoritative support kit for Sister Bedpania (LMB, Q, W, E, R)
    if (player.heroClass === 'bedpania') {
      if (input.primaryAttack && player.cooldowns.lmb <= 0) {
        nextShotEmpowered.value = false;
        castBedpaniaLeechesAndLint(player, lmbDmg, ctx);
      }
      if (input.abilityQ && player.cooldowns.q <= 0) {
        castBedpaniaPoulticeSplash(player, input, dmgMult, critChance, ctx);
      }
      if (input.abilityW && player.cooldowns.w <= 0) {
        castBedpaniaStarchyBandageWrap(player, input, dmgMult, critChance, ctx);
      }
      if (input.abilityE && player.cooldowns.e <= 0) {
        castBedpaniaBedsideManner(player, dmgMult, critChance, ctx);
      }
      if (input.abilityR && player.level >= LEVEL_SCALING_CONFIG.ultimateUnlockLevel && player.cooldowns.r <= 0) {
        castBedpaniaEmergencyWard(player, input, dmgMult, critChance, ctx);
      }
      return;
    }

    // Dedicated 4-slot authoritative combat kit for Sir Sneaksworth (LMB, Q, W, R)
    if (player.heroClass === 'sneaksworth') {
      if (input.primaryAttack && player.cooldowns.lmb <= 0) {
        nextShotEmpowered.value = false;
        castSneaksworthDaggers(player, lmbDmg, critChance, ctx);
      }
      if (input.abilityQ && player.cooldowns.q <= 0) {
        castSneaksworthShadowLunge(player, dmgMult, critChance, ctx);
      }
      if (input.abilityW && player.cooldowns.w <= 0) {
        castSneaksworthSmokeAndSpurs(player, ctx);
      }
      if (input.abilityR && player.level >= LEVEL_SCALING_CONFIG.ultimateUnlockLevel && player.cooldowns.r <= 0) {
        castSneaksworthCurtainCall(player, input, dmgMult, critChance, ctx);
      }
      return;
    }

    // Dedicated 4-slot authoritative combat kit for Barnaby Cogsworth, Esq. (LMB, Q, W, R)
    if (player.heroClass === 'barnaby') {
      if (input.primaryAttack && player.cooldowns.lmb <= 0) {
        nextShotEmpowered.value = false;
        castBarnabyRedTapeBolt(player, lmbDmg, ctx);
      }
      if (input.abilityQ && player.cooldowns.q <= 0) {
        castBarnabyUnpaidInternship(player, input, dmgMult, critChance, ctx);
      }
      if (input.abilityW && player.cooldowns.w <= 0) {
        castBarnabyForm12BStamp(player, input, dmgMult, critChance, ctx);
      }
      if (input.abilityR && player.level >= LEVEL_SCALING_CONFIG.ultimateUnlockLevel && player.cooldowns.r <= 0) {
        castBarnabyHostileTakeover(player, input, dmgMult, ctx);
      }
      return;
    }

    // Dedicated 4-slot authoritative combat kit for Porter Reginald (LMB, Q, W, R)
    if (player.heroClass === 'reginald') {
      if (input.primaryAttack && player.cooldowns.lmb <= 0) {
        nextShotEmpowered.value = false;
        castReginaldWallop(player, lmbDmg, critChance, ctx);
      }
      if (input.abilityQ && player.cooldowns.q <= 0) {
        castReginaldBaggageClaim(player, dmgMult, critChance, ctx);
      }
      if (input.abilityW && player.cooldowns.w <= 0) {
        castReginaldExcessBaggage(player, input, dmgMult, critChance, ctx);
      }
      if (input.abilityR && player.level >= LEVEL_SCALING_CONFIG.ultimateUnlockLevel && player.cooldowns.r <= 0) {
        castReginaldVaultDrop(player, dmgMult, critChance, ctx);
      }
      return;
    }

    // ---------------------------------------------------------
    // 1. PRIMARY ATTACK (LMB)
    // ---------------------------------------------------------
    if (input.primaryAttack && player.cooldowns.lmb <= 0) {
      // Barney's "Overconfident Resilience" boosts Attack Speed by +10% per stack (up to +50% at 5x)
      let atkSpeedDivisor =
        player.heroClass === 'garrik' ? 1 + player.armorStacks * 0.1 : 1.0;
      // Berserk Slam: +40% attack speed while Berserk
      if (skillTimer(player, 'berserk') > 0) atkSpeedDivisor *= 1.4;
      // Skirmisher's Rhythm: firing on the move builds +4% attack speed per stack (max 6)
      if (player.heroClass === 'lyra' && hasSkill(player, 'lyra_B2k')) {
        if (Math.hypot(input.moveX, input.moveZ) > 0.2) {
          setSkillStack(player, 'rhythm', Math.min(6, skillStack(player, 'rhythm') + 1));
          player.skillTimers = player.skillTimers ?? {};
          player.skillTimers.rhythm = 4;
        }
        atkSpeedDivisor *= 1 + 0.04 * skillStack(player, 'rhythm');
      }
      player.cooldowns.lmb = meta.abilities.lmb.cooldown / atkSpeedDivisor;
      nextShotEmpowered.value = false;

      ctx.emitSoundEvent({
        kind: 'attack',
        x: player.x,
        z: player.z,
        heroId: player.heroClass,
        playerId: player.id,
      });

      if (player.heroClass === 'garrik') {
        ctx.setPlayerAnimLock(player.id, 'attack_light', 0.34);
        const slashX = player.x + Math.sin(player.aimAngle) * 1.5;
        const slashZ = player.z + Math.cos(player.aimAngle) * 1.5;
        const arcDeg = 115 + skillMod(player, 'lmbArcDeg');
        ctx.spawnVisualEffect(
          player.id,
          'cleave_slash',
          slashX,
          slashZ,
          player.aimAngle,
          2.8,
          '#f59e0b',
          0.26
        );
        this.applyArcMelee(player, 3.5, (arcDeg * Math.PI) / 180, lmbDmg, 0, 0.85, false, critChance, ctx);
        // Blood Up at max stacks: a shockwave rolls through a 6 m cone for 40%
        if (hasSkill(player, 'garrik_B2k') && player.armorStacks >= 5) {
          ctx.spawnVisualEffect(player.id, 'cleave_slash', slashX, slashZ, player.aimAngle, 6.0, '#ef4444', 0.3);
          this.applyArcMelee(player, 6.0, (arcDeg * Math.PI) / 180, Math.round(lmbDmg * 0.4), 0, 0, false, 0, ctx);
        }
      } else if (player.heroClass === 'lyra') {
        ctx.setPlayerAnimLock(player.id, 'aim_snipe', 0.28);
        const speed = 22.5;
        const rangeMult = 1 + skillMod(player, 'arrowRangePct');
        // Pin Down: every 4th volley chills
        let pinShot = false;
        if (hasSkill(player, 'lyra_B5b')) {
          const pin = skillStack(player, 'pin') + 1;
          pinShot = pin >= 4;
          setSkillStack(player, 'pin', pinShot ? 0 : pin);
        }
        ctx.spawnProjectile({
          ownerId: player.id,
          kind: 'arrow',
          x: player.x + Math.sin(player.aimAngle) * 0.85,
          z: player.z + Math.cos(player.aimAngle) * 0.85,
          vx: Math.sin(player.aimAngle) * speed,
          vz: Math.cos(player.aimAngle) * speed,
          aimAngle: player.aimAngle,
          radius: 0.35,
          ttl: 1.15 * rangeMult,
          color: '#a3e635',
          damage: lmbDmg,
          knockback: 0.35,
          pierceLeft: wasEmpowered && hasSkill(player, 'lyra_B2k') ? 99 : 1,
          appliesChill: pinShot,
        });
      } else {
        ctx.setPlayerAnimLock(player.id, 'cast_frost', 0.28);
        const speed = 20.0;
        // Cold Hands, Colder Heart: the 2 shards after a spell hit +40% and pierce
        const colder = skillStack(player, 'colder');
        if (colder > 0) setSkillStack(player, 'colder', colder - 1);
        ctx.spawnProjectile({
          ownerId: player.id,
          kind: 'ice_shard',
          x: player.x + Math.sin(player.aimAngle) * 0.85,
          z: player.z + Math.cos(player.aimAngle) * 0.85,
          vx: Math.sin(player.aimAngle) * speed,
          vz: Math.cos(player.aimAngle) * speed,
          aimAngle: player.aimAngle,
          radius: 0.38,
          ttl: 1.2,
          color: '#38bdf8',
          damage: colder > 0 ? Math.round(lmbDmg * 1.4) : lmbDmg,
          aoeRadius: colder > 0 ? 0 : 1.8,
          knockback: 0.3,
          pierceLeft: colder > 0 ? 3 : 1,
          appliesChill: true,
        });
      }
    }

    // ---------------------------------------------------------
    // 2. ABILITY 1 (KeyQ)
    // ---------------------------------------------------------
    if (input.abilityQ && player.cooldowns.q <= 0) {
      player.cooldowns.q = skillCooldown(player, meta.abilities.q.cooldown, 'cdQ');
      colderHeartOnCast(player);

      ctx.emitSoundEvent({
        kind: 'ability_q',
        x: player.x,
        z: player.z,
        heroId: player.heroClass,
        playerId: player.id,
        voiceCategory: 'ability_q',
        priority: 'med',
      });

      if (player.heroClass === 'garrik') {
        // ABILITY 1 (Q): "Shield-less Charge" / Heavy Rush
        // Dash 12 units forward, 80 base physical damage (+scaling), knockback & 0.5s stun, ending in shoulder bash!
        ctx.setPlayerAnimLock(player.id, 'skill_charge', 0.48);
        const chargeDamage = Math.round((80 + (player.attackDamage - 42) * 1.1) * dmgMult);
        const hitEnemyIds = new Set<string>();
        const hitSpawnerIds = new Set<string>();
        const hitFeatureIds = new Set<string>();
        const hitHeroIds = new Set<string>();
        const hitBannerIds = new Set<string>();
        const hitObjectiveRef = { hit: false };
        const bashRadius = 1.65;
        const chargeStun = 0.5 + skillMod(player, 'chargeStunSec');
        const comeAtMe = hasSkill(player, 'garrik_A2k');

        const result = PlayerPhysics.performSweptDash(
          player,
          player.aimAngle,
          12.0,
          (wx, wz, r) => ctx.isWalkable(wx, wz, r),
          (sx, sz) => {
            for (const en of ctx.enemies) {
              if (hitEnemyIds.has(en.id)) continue;
              if (Math.hypot(en.x - sx, en.z - sz) <= bashRadius + 0.55 * en.scale) {
                hitEnemyIds.add(en.id);
                const isCrit = Math.random() < critChance;
                ctx.damageEnemy(en, isCrit ? Math.round(chargeDamage * 1.5) : chargeDamage, player, isCrit);
                en.state = 'stunned';
                en.stunTimer = Math.max(en.stunTimer, chargeStun);
                en.channeling = false;
                ctx.interruptBossChanneling(player, en.x, en.z, bashRadius + 1.0);
                // Come At Me: everything the charge hits has to fight Barney
                if (comeAtMe) ctx.tauntEnemy?.(en.id, player.id, 3);
                // Knockback along charge vector (clamped step-by-step against MASK.MOVE walls/chasm pits)
                applyClampedKnockback(
                  en,
                  Math.sin(player.aimAngle),
                  Math.cos(player.aimAngle),
                  2.2,
                  0.45,
                  ctx.isWalkable
                );
              }
            }
            for (const sp of ctx.spawners) {
              if (hitSpawnerIds.has(sp.id)) continue;
              if (Math.hypot(sp.x - sx, sp.z - sz) <= bashRadius + 0.9) {
                hitSpawnerIds.add(sp.id);
                ctx.damageSpawner(sp, chargeDamage, player);
              }
            }
            for (const ft of ctx.features || []) {
              if (hitFeatureIds.has(ft.id)) continue;
              if (Math.hypot(ft.x - sx, ft.z - sz) <= bashRadius + ft.hitRadius) {
                hitFeatureIds.add(ft.id);
                ctx.damageFeature?.(ft.id, chargeDamage, player);
              }
            }
            this.applyTeamTargetsInRadius(player, sx, sz, bashRadius + 0.55, chargeDamage, critChance, ctx, {
              chill: 1.0,
              rootSec: chargeStun,
              knockback: 1.8,
              knockbackAngle: player.aimAngle,
              hitHeroIds,
              hitBannerIds,
              hitObjectiveRef,
            });
          }
        );

        if (comeAtMe) ctx.forceResilience?.(player.id, 2);
        // Charge Again: hitting 2+ enemies refunds half the cooldown
        if (hasSkill(player, 'garrik_B5a') && hitEnemyIds.size >= 2) {
          player.cooldowns.q *= 0.5;
        }

        // Ending Shoulder Bash burst VFX
        const bashX = result.endX + Math.sin(player.aimAngle) * 1.1;
        const bashZ = result.endZ + Math.cos(player.aimAngle) * 1.1;
        ctx.spawnVisualEffect(
          player.id,
          'shield_bash',
          bashX,
          bashZ,
          player.aimAngle,
          2.9,
          '#ef4444',
          0.32
        );
        ctx.pushFloatingEvent(
          result.endX,
          result.endZ,
          result.hitWall ? 'SHIELD-LESS CHARGE • WALL BASH!' : 'SHIELD-LESS CHARGE!',
          '#f87171',
          'status'
        );
      } else if (player.heroClass === 'lyra') {
        ctx.setPlayerAnimLock(player.id, 'toss_herb', 0.36);
        const [tx, tz] = this.getClampedGroundTarget(player, input.aimWorldX, input.aimWorldZ, 8.5);
        const radius = 3.2 + skillMod(player, 'snareRadius');
        const snareStun = 2.2 + skillMod(player, 'snareStunSec');
        const podAngle = Math.atan2(tx - player.x, tz - player.z);
        const podDist = Math.hypot(tx - player.x, tz - player.z);
        ctx.spawnVisualEffect(player.id, 'briar_pod', tx, tz, podAngle, podDist, '#4ade80', 0.32);
        ctx.spawnVisualEffect(player.id, 'caltrop_trap', tx, tz, 0, radius, '#4ade80', 0.35);
        let snareHits = 0;
        for (const en of ctx.enemies) {
          if (Math.hypot(en.x - tx, en.z - tz) <= radius) {
            snareHits += 1;
            const isCrit = Math.random() < critChance;
            ctx.damageEnemy(en, Math.round(baseDmg * (isCrit ? 1.8 : 1.2)), player, isCrit);
            en.state = 'stunned';
            en.stunTimer = Math.max(en.stunTimer, snareStun);
          }
        }
        // Thorn patches, musk clouds and Fungal Bloom traps are run by the room
        ctx.onBriarSnare?.(player, tx, tz, radius, snareHits);
        this.applyTeamTargetsInRadius(
          player,
          tx,
          tz,
          radius,
          Math.round(baseDmg * 1.15),
          critChance,
          ctx,
          { chill: 2.4, rootSec: 1.4, includeStructures: true }
        );
        ctx.pushFloatingEvent(tx, tz, 'Briar Snare!', '#4ade80', 'status');
      } else {
        ctx.setPlayerAnimLock(player.id, 'cast_freeze', 0.35);
        player.selfChillTimer = Math.max(player.selfChillTimer ?? 0, 2.2);
        const ringDmg = Math.round(baseDmg * 1.25);
        const ringRadius = 4.2 + skillMod(player, 'ringRadius');
        const freezeSec = 2.0 + skillMod(player, 'ringFreezeSec');
        ctx.spawnVisualEffect(player.id, 'frost_nova', player.x, player.z, 0, ringRadius, '#38bdf8', 0.32);
        for (const en of ctx.enemies) {
          if (Math.hypot(en.x - player.x, en.z - player.z) <= ringRadius + 0.1) {
            en.state = 'stunned';
            en.stunTimer = Math.max(en.stunTimer, freezeSec);
            // Frozen = stunned while chilled (Shatter and Brittle read this)
            chillEnemy(en, player, freezeSec + 1.5);
            const isCrit = Math.random() < critChance;
            ctx.damageEnemy(en, isCrit ? Math.round(ringDmg * 1.5) : ringDmg, player, isCrit);
          }
        }
        this.applyTeamTargetsInRadius(player, player.x, player.z, ringRadius + 0.1, ringDmg, critChance, ctx, {
          chill: 2.2,
          rootSec: 0.9,
          includeStructures: true,
        });
        ctx.pushFloatingEvent(player.x, player.z, 'Frost Ring!', '#38bdf8', 'status');
      }
    }

    // ---------------------------------------------------------
    // 3. ABILITY 2 (W slot: RMB / Shift; physical W stays movement)
    // ---------------------------------------------------------
    // Barney, Fungalina and Brrr-gitta have four abilities: their second one lives in the W / RMB slot only
    // (the E slot is empty for them).
    if (input.abilityW && player.cooldowns.w <= 0) {
      player.cooldowns.w = skillCooldown(player, meta.abilities.w?.cooldown ?? 8, 'cdW');
      colderHeartOnCast(player);

      ctx.emitSoundEvent({
        kind: 'ability_e',
        x: player.x,
        z: player.z,
        heroId: player.heroClass,
        playerId: player.id,
        voiceCategory: 'ability_e',
        priority: 'med',
      });

      if (player.heroClass === 'garrik') {
        // ABILITY 2 (W / RMB): "The Unburdened Cleave"
        // Wide 180-degree forward warhammer arc, 120 base damage, applies 15% slow, 4-second cooldown!
        ctx.setPlayerAnimLock(player.id, 'attack_heavy', 0.44);
        const cleaveDmg = Math.round((120 + (player.attackDamage - 42) * 1.4) * dmgMult);
        const slashX = player.x + Math.sin(player.aimAngle) * 1.3;
        const slashZ = player.z + Math.cos(player.aimAngle) * 1.3;

        ctx.spawnVisualEffect(
          player.id,
          'unburdened_cleave',
          slashX,
          slashZ,
          player.aimAngle,
          4.2,
          '#fbbf24',
          0.46
        );
        // Big Hug: the cleave pulls enemies in instead of pushing them away (default 0.35m stagger)
        const cleavePush = hasSkill(player, 'garrik_A5a') ? -1.5 : 0.35;
        this.applyArcMelee(player, 4.2, Math.PI, cleaveDmg, 0, cleavePush, true, critChance, ctx);
        ctx.pushFloatingEvent(
          slashX,
          slashZ,
          'THE UNBURDENED CLEAVE!',
          '#fde047',
          'status'
        );
      } else if (player.heroClass === 'lyra') {
        ctx.setPlayerAnimLock(player.id, 'vault', 0.34);
        const startX = player.x;
        const startZ = player.z;
        const moving = Math.hypot(input.moveX, input.moveZ) > 0.1;
        // Dash along live WASD/gamepad movement vector when moving; stationary fallback dashes in aim direction (shared/heroData.ts:337)
        const dashAngle = moving ? Math.atan2(input.moveX, input.moveZ) : player.aimAngle;
        const dashRes = PlayerPhysics.performSweptDash(player, dashAngle, 4.8, (wx, wz, r) =>
          ctx.isWalkable(wx, wz, r)
        );
        ctx.spawnVisualEffect(
          player.id,
          'vault_dash_trail',
          (startX + player.x) * 0.5,
          (startZ + player.z) * 0.5,
          dashAngle,
          Math.max(1.0, dashRes.distanceMoved),
          '#4ade80',
          0.4
        );
        player.activeBuffs.speed = Math.max(
          player.activeBuffs.speed,
          2.8 + skillMod(player, 'vaultHasteSec')
        );
        nextShotEmpowered.value = true;
        // Mycelium Network: landing in your own cloud or thorn patch readies Briar Snare
        if (hasSkill(player, 'lyra_A5b') && ctx.inOwnSkillZone?.(player.id, player.x, player.z)) {
          player.cooldowns.q = 0;
          ctx.pushFloatingEvent(player.x, player.z, 'Snare Ready!', '#4ade80', 'status');
        }
        ctx.pushFloatingEvent(player.x, player.z, 'Vault Dash!', '#4ade80', 'status');
      } else {
        ctx.setPlayerAnimLock(player.id, 'cast_pillar', 0.38);
        player.selfChillTimer = Math.max(player.selfChillTimer ?? 0, 2.0);
        const [tx, tz] = this.getClampedGroundTarget(player, input.aimWorldX, input.aimWorldZ, 8.5);
        const durationMs = 5500;
        const pillarRadius = meta.abilities.w?.radius ?? 2.0;
        const pillarDmg = Math.round(
          (meta.abilities.w?.damage ?? 30) *
            (player.attackDamage / Math.max(1, meta.baseDamage)) *
            dmgMult
        );
        ctx.placeTemporaryObstacle(tx, tz, 'glacial_pillar', 1.35, durationMs);
        ctx.spawnVisualEffect(player.id, 'frost_nova', tx, tz, 0, pillarRadius, '#7dd3fc', 0.3);
        for (const en of ctx.enemies) {
          if (Math.hypot(en.x - tx, en.z - tz) <= pillarRadius + 0.45 * en.scale) {
            const isCrit = Math.random() < critChance;
            ctx.damageEnemy(en, isCrit ? Math.round(pillarDmg * 1.45) : pillarDmg, player, isCrit);
            chillEnemy(en, player, 3.5);
          }
        }
        this.applyTeamTargetsInRadius(player, tx, tz, pillarRadius, pillarDmg, critChance, ctx, {
          chill: 2.0,
          includeStructures: true,
        });
        // Ice Prison: the enemy nearest the spot is frozen solid inside the spire
        if (hasSkill(player, 'mirella_A2k')) {
          let prisoner: EnemyLike | null = null;
          let best = 2.5;
          for (const en of ctx.enemies) {
            const d = Math.hypot(en.x - tx, en.z - tz);
            if (d <= best) {
              best = d;
              prisoner = en;
            }
          }
          if (prisoner) {
            prisoner.state = 'stunned';
            prisoner.stunTimer = Math.max(prisoner.stunTimer, 2.5);
            chillEnemy(prisoner, player, 4.0);
            ctx.pushFloatingEvent(prisoner.x, prisoner.z, 'ICE PRISON!', '#7dd3fc', 'status');
          }
          this.applyTeamTargetsInRadius(player, tx, tz, 2.5, 0, 0, ctx, { chill: 2.5 });
        }
        // Avalanche: the pillar explodes when it melts
        if (hasSkill(player, 'mirella_B5b')) {
          ctx.scheduleBlast?.({
            ownerId: player.id,
            x: tx,
            z: tz,
            radius: 3.2,
            damage: Math.round(120 * (player.attackDamage / Math.max(1, meta.baseDamage)) * dmgMult),
            delaySec: durationMs / 1000,
            color: '#7dd3fc',
          });
        }
        ctx.pushFloatingEvent(tx, tz, 'Glacial Pillar!', '#7dd3fc', 'card');
      }
    }

    // ---------------------------------------------------------
    // 4. ULTIMATE ABILITY (KeyR)
    // ---------------------------------------------------------
    // Every hero's ultimate unlocks at LEVEL_SCALING_CONFIG.ultimateUnlockLevel (Lv.4)
    const ultUnlocked = player.level >= LEVEL_SCALING_CONFIG.ultimateUnlockLevel;
    if (input.abilityR && ultUnlocked && player.cooldowns.r <= 0) {
      let rCd = skillCooldown(player, meta.abilities.r.cooldown, 'cdR');
      // Earthshaker Chieftain: Earthquake Slam cooldown 60 -> 40 s
      if (player.heroClass === 'garrik' && hasSkill(player, 'garrik_A6k')) rCd = Math.min(rCd, 40);
      player.cooldowns.r = rCd;
      colderHeartOnCast(player);

      ctx.emitSoundEvent({
        kind: 'ability_r',
        x: player.x,
        z: player.z,
        heroId: player.heroClass,
        playerId: player.id,
        voiceCategory: 'ability_r',
        priority: 'high',
      });

      if (player.heroClass === 'garrik') {
        // ULTIMATE (R): "Earthquake Slam"
        // Leap & slam warhammer down -> 8-unit radius shockwave, 350 base hybrid damage, 1.5s stun, interrupts boss channeling!
        ctx.setPlayerAnimLock(player.id, 'skill_slam', 0.72);
        const radius = 8.0;
        const earthshaker = hasSkill(player, 'garrik_A6k');
        if (earthshaker) ctx.forceResilience?.(player.id, 6);
        // Berserk Slam: 8 s of Berserk, unkillable for the first 3 s
        if (hasSkill(player, 'garrik_B6k')) {
          setSkillTimer(player, 'berserk', 8);
          setSkillTimer(player, 'undying', 3);
          ctx.pushFloatingEvent(player.x, player.z, 'BERSERK!', '#ef4444', 'status');
        }
        const ultDmg = Math.round((350 + (player.attackDamage - 42) * 2.2) * dmgMult);

        ctx.spawnVisualEffect(
          player.id,
          'earthquake_slam',
          player.x,
          player.z,
          0,
          radius,
          '#f97316',
          0.65
        );
        ctx.spawnTelegraph({
          ownerId: player.id,
          kind: 'earthquake_shockwave',
          x: player.x,
          z: player.z,
          radius,
          ttl: 0.75,
          color: '#f59e0b',
        });

        // Interrupt Boss Channeling if the Miniboss is inside the 8-unit shockwave!
        const interrupted = ctx.interruptBossChanneling(player, player.x, player.z, radius);

        for (const en of ctx.enemies) {
          if (Math.hypot(en.x - player.x, en.z - player.z) <= radius) {
            en.state = 'stunned';
            en.stunTimer = Math.max(en.stunTimer, 1.5);
            if (earthshaker) ctx.tauntEnemy?.(en.id, player.id, 4);
            ctx.damageEnemy(en, ultDmg, player, true);
          }
        }
        for (const sp of ctx.spawners) {
          if (Math.hypot(sp.x - player.x, sp.z - player.z) <= radius) {
            ctx.damageSpawner(sp, ultDmg, player);
          }
        }
        for (const ft of ctx.features || []) {
          if (Math.hypot(ft.x - player.x, ft.z - player.z) <= radius) {
            ctx.damageFeature?.(ft.id, ultDmg, player);
          }
        }
        this.applyTeamTargetsInRadius(
          player,
          player.x,
          player.z,
          radius,
          Math.round(ultDmg * 0.25),
          critChance,
          ctx,
          { chill: 1.5, rootSec: 1.1, bannerDamage: ultDmg }
        );

        ctx.pushFloatingEvent(
          player.x,
          player.z,
          interrupted
            ? 'EARTHQUAKE SLAM • BOSS INTERRUPTED!'
            : 'ULTIMATE: EARTHQUAKE SLAM!',
          '#fde047',
          'status'
        );
      } else if (player.heroClass === 'lyra') {
        ctx.setPlayerAnimLock(player.id, 'aim_deadeye', 0.42);
        const speed = 30.0;
        // Hunter's Volley: 3 bolts in a 20 degree fan at 70% each
        const volley = hasSkill(player, 'lyra_B6k');
        const angles = volley
          ? [player.aimAngle - 0.1745, player.aimAngle, player.aimAngle + 0.1745]
          : [player.aimAngle];
        const markDmg = Math.round((115 + baseDmg * 1.4) * (volley ? 0.7 : 1));
        for (const ang of angles) {
          ctx.spawnProjectile({
            ownerId: player.id,
            kind: 'hunters_mark',
            x: player.x + Math.sin(ang) * 0.9,
            z: player.z + Math.cos(ang) * 0.9,
            vx: Math.sin(ang) * speed,
            vz: Math.cos(ang) * speed,
            aimAngle: ang,
            radius: 0.65,
            ttl: 0.55,
            color: '#fde047',
            damage: markDmg,
            stunDuration: 1.5,
            knockback: 1.2,
            pierceLeft: 4,
            bossMultiplier: 2.2,
          });
        }
        ctx.pushFloatingEvent(player.x, player.z, 'ULTIMATE: HUNTER’S MARK!', '#fde047', 'status');
      } else {
        ctx.setPlayerAnimLock(player.id, 'cast_blizzard', 0.45);
        player.selfChillTimer = Math.max(player.selfChillTimer ?? 0, 3.2);
        const [tx, tz] = this.getClampedGroundTarget(player, input.aimWorldX, input.aimWorldZ, 10.5);
        ctx.spawnTelegraph({
          ownerId: player.id,
          kind: 'blizzard_storm',
          x: tx,
          z: tz,
          radius: 6.0,
          ttl: 5.0 + skillMod(player, 'blizzardSec'),
          color: '#38bdf8',
        });
        ctx.pushFloatingEvent(tx, tz, 'ULTIMATE: BLIZZARD TEMPEST!', '#38bdf8', 'status');
      }
    }
  }

  private static applyArcMelee(
    attacker: PlayerState,
    range: number,
    arcRadians: number,
    damage: number,
    stunDuration: number,
    knockback: number,
    apply15PctSlow: boolean,
    critChance: number,
    ctx: CombatContext
  ): void {
    const dirX = Math.sin(attacker.aimAngle);
    const dirZ = Math.cos(attacker.aimAngle);
    const cosHalfArc = Math.cos(arcRadians / 2);

    for (const en of ctx.enemies) {
      const dx = en.x - attacker.x;
      const dz = en.z - attacker.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + 0.6 && dist > 0.001) {
        const dot = (dx / dist) * dirX + (dz / dist) * dirZ;
        if (dot >= cosHalfArc || dist < 1.35) {
          const isCrit = Math.random() < critChance;
          ctx.damageEnemy(en, isCrit ? Math.round(damage * 1.5) : damage, attacker, isCrit);
          if (stunDuration > 0) {
            en.state = 'stunned';
            en.stunTimer = Math.max(en.stunTimer, stunDuration);
          }
          if (apply15PctSlow) {
            en.slowTimer = Math.max(en.slowTimer, 3.5);
            en.slowed = true;
          }
          if (knockback !== 0) {
            // Negative knockback pulls toward the attacker (Big Hug), but never through him
            const shove = knockback > 0 ? knockback : Math.max(knockback, -(dist - 1.2));
            applyClampedKnockback(en, dx / dist, dz / dist, shove, 0.45, ctx.isWalkable);
          }
        }
      }
    }

    const spawnerMult = 1.0;
    for (const sp of ctx.spawners) {
      const dx = sp.x - attacker.x;
      const dz = sp.z - attacker.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + 0.95 && dist > 0.001) {
        const dot = (dx / dist) * dirX + (dz / dist) * dirZ;
        if (dot >= cosHalfArc || dist < 1.55) {
          ctx.damageSpawner(sp, Math.round(damage * spawnerMult), attacker);
        }
      }
    }

    for (const ft of ctx.features || []) {
      const dx = ft.x - attacker.x;
      const dz = ft.z - attacker.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + ft.hitRadius && dist > 0.001) {
        const dot = (dx / dist) * dirX + (dz / dist) * dirZ;
        if (dot >= cosHalfArc || dist < 1.55) {
          ctx.damageFeature?.(ft.id, damage, attacker);
        }
      }
    }

    for (const other of ctx.otherPlayers) {
      if (!canHeroDamageHero(attacker, other)) continue;
      const dx = other.x - attacker.x;
      const dz = other.z - attacker.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + 0.65 && dist > 0.001) {
        const dot = (dx / dist) * dirX + (dz / dist) * dirZ;
        if (dot >= cosHalfArc || dist < 1.45) {
          const isCrit = Math.random() < critChance;
          ctx.damageHero?.(other, isCrit ? Math.round(damage * 1.4) : damage, attacker, isCrit);
          if (apply15PctSlow) {
            other.activeBuffs.chilled = Math.max(other.activeBuffs.chilled, 2.0);
          }
          if (knockback > 0) {
            const otherRadius =
              (HERO_ROSTER[other.heroClass] || HERO_ROSTER.garrik).collisionRadius || 0.55;
            applyClampedKnockback(other, dx / dist, dz / dist, knockback, otherRadius, ctx.isWalkable);
          }
        }
      }
    }

    for (const b of ctx.banners || []) {
      if (b.hp <= 0 || b.owner === 'neutral' || b.owner === attacker.team) continue;
      const dx = b.x - attacker.x;
      const dz = b.z - attacker.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + 1.05 && dist > 0.001) {
        const dot = (dx / dist) * dirX + (dz / dist) * dirZ;
        if (dot >= cosHalfArc || dist < 1.6) {
          ctx.damageBanner?.(b.tileId, Math.round(damage * spawnerMult), attacker);
        }
      }
    }

    if (ctx.objective && ctx.objective.status === 'active' && ctx.objective.hp > 0) {
      const dx = ctx.objective.x - attacker.x;
      const dz = ctx.objective.z - attacker.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + 1.25 && dist > 0.001) {
        const dot = (dx / dist) * dirX + (dz / dist) * dirZ;
        if (dot >= cosHalfArc || dist < 1.75) {
          ctx.damageObjective?.(damage, attacker);
        }
      }
    }
  }

  private static applyTeamTargetsInRadius(
    attacker: PlayerState,
    cx: number,
    cz: number,
    radius: number,
    damage: number,
    critChance: number,
    ctx: CombatContext,
    opts?: {
      chill?: number;
      rootSec?: number;
      knockback?: number;
      knockbackAngle?: number;
      bannerDamage?: number;
      hitHeroIds?: Set<string>;
      hitBannerIds?: Set<string>;
      hitObjectiveRef?: { hit: boolean };
      includeStructures?: boolean;
    }
  ): void {
    for (const other of ctx.otherPlayers) {
      if (opts?.hitHeroIds?.has(other.id)) continue;
      if (!canHeroDamageHero(attacker, other)) continue;
      if (Math.hypot(other.x - cx, other.z - cz) <= radius) {
        opts?.hitHeroIds?.add(other.id);
        const isCrit = Math.random() < critChance;
        ctx.damageHero?.(other, isCrit ? Math.round(damage * 1.4) : damage, attacker, isCrit);
        if (opts?.chill) {
          other.activeBuffs.chilled = Math.max(other.activeBuffs.chilled, opts.chill);
        }
        if (opts?.rootSec) {
          other.rootTimer = Math.max(other.rootTimer ?? 0, opts.rootSec);
        }
        if (opts?.knockback && opts.knockback > 0) {
          const ang = opts.knockbackAngle ?? Math.atan2(other.x - cx, other.z - cz);
          const otherRadius =
            (HERO_ROSTER[other.heroClass] || HERO_ROSTER.garrik).collisionRadius || 0.55;
          applyClampedKnockback(
            other,
            Math.sin(ang),
            Math.cos(ang),
            opts.knockback,
            otherRadius,
            ctx.isWalkable
          );
        }
      }
    }

    if (opts?.includeStructures) {
      for (const sp of ctx.spawners) {
        if (Math.hypot(sp.x - cx, sp.z - cz) <= radius + 0.9) {
          ctx.damageSpawner(sp, damage, attacker);
        }
      }
      for (const ft of ctx.features || []) {
        if (Math.hypot(ft.x - cx, ft.z - cz) <= radius + ft.hitRadius) {
          ctx.damageFeature?.(ft.id, damage, attacker);
        }
      }
    }

    for (const b of ctx.banners || []) {
      if (b.hp <= 0 || b.owner === 'neutral' || b.owner === attacker.team) continue;
      if (opts?.hitBannerIds?.has(b.tileId)) continue;
      if (Math.hypot(b.x - cx, b.z - cz) <= radius + 0.9) {
        opts?.hitBannerIds?.add(b.tileId);
        ctx.damageBanner?.(b.tileId, opts?.bannerDamage ?? damage, attacker);
      }
    }

    if (
      ctx.objective &&
      ctx.objective.status === 'active' &&
      ctx.objective.hp > 0 &&
      !opts?.hitObjectiveRef?.hit &&
      Math.hypot(ctx.objective.x - cx, ctx.objective.z - cz) <= radius + 1.15
    ) {
      if (opts?.hitObjectiveRef) opts.hitObjectiveRef.hit = true;
      ctx.damageObjective?.(damage, attacker);
    }
  }
}
