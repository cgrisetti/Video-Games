import { PlayerInputState, PlayerState } from '../../../../shared/protocol.js';
import type { CombatContext } from '../inputHandler.js';
import { hasSkill, skillMod } from '../../../../shared/skillTrees.js';
import { applyClampedKnockback } from '../playerPhysics.js';
import { canHeroDamageHero } from '../teamRules.js';

export const VAELEN_CONFIG = {
  // Passive: Accidental Pyromaniac
  ignitedDamageBonus: 0.15, // +15% damage taken by burning enemies
  deathExplosionDamage: 45,
  deathExplosionRadius: 3.0,
  deathExplosionChainRadius: 3.5, // Chain Reaction keystone

  // Self-Burn
  selfBurnMaxStacks: 3,
  selfBurnDpsPerStack: 8, // 8 HP/s per stack
  selfBurnDuration: 4.0, // 4s duration
  controlledBurnHealPerStack: 8, // Controlled Burn keystone: HP/s per stack instead of damage

  // LMB: Firebolt (Safe, 0 Self-Burn; aligned with tuneHeroLmbCd(0.55) = 0.69s in shared/heroData.ts)
  fireboltDamage: 38,
  fireboltCooldown: 0.69,
  fireboltSpeed: 21.0,
  fireboltBurnDuration: 4.0,

  // Q: Cinder Nova (4.5m ring around Abuelo, +1 Self-Burn, 2.0m anti-dive peel)
  novaDamage: 110,
  novaRadius: 4.5,
  novaKnockback: 2.0,
  novaCooldown: 6.0,
  novaStructureMult: 1.5, // +50% bonus to Mob Spawners & Enemy Banners

  // W: Flame Wall (6m perpendicular wall for 4.5s, 40 DPS, 25% slow, +1 Self-Burn)
  wallLength: 6.0,
  wallHalfThickness: 1.15,
  wallRange: 8.5,
  wallDuration: 4.5,
  wallDps: 40,
  wallTickInterval: 0.25, // 10 dmg per 0.25s = 40 DPS
  wallSlowDuration: 1.5,
  wallCooldown: 9.0,

  // E: Cooling Salve (Reheal, cleanses all Self-Burn stacks)
  salveBaseHeal: 45,
  salveBonusHealPerStack: 20,
  salveDuration: 1.5,
  salveSpeedMultiplier: 1.15,
  salveCooldown: 8.0,

  // R: Meteor Call (Lv.4 Ultimate, +2 Self-Burn)
  meteorDamage: 280,
  meteorRadius: 5.0,
  meteorRange: 11.5,
  meteorTelegraphSeconds: 1.2,
  meteorStunDuration: 1.2,
  meteorStructureMult: 1.4,
  meteorCooldown: 35.0,
  meteorSelfBurnStacks: 2,
  /** Meteor Shower keystone: 3 meteors in a line, this far apart, at this share of the damage */
  meteorShowerSpacing: 4.5,
  meteorShowerDamageMult: 0.6,
  meteorCraterRadius: 3.5,
  meteorCraterDuration: 4.0,
  meteorCraterDps: 40,
  meteorCraterTickInterval: 0.25,
  /** Shared Salve keystone */
  sharedSalveRadius: 8,
  sharedSalveShare: 0.7,
  /** Controlled Burn: salve heal pulse per cleansed stack */
  controlledBurnPulsePerStack: 20,
  controlledBurnPulseRadius: 6,
} as const;

export interface VaelenRuntimeState {
  selfBurnAccumDamage: number;
  selfBurnFloatTimer: number;
  rehealRatePerSec: number;
  rehealAccumHeal: number;
  rehealFloatTimer: number;
}

export function createVaelenRuntimeState(): VaelenRuntimeState {
  return {
    selfBurnAccumDamage: 0,
    selfBurnFloatTimer: 0,
    rehealRatePerSec: 0,
    rehealAccumHeal: 0,
    rehealFloatTimer: 0,
  };
}

export function resetVaelenState(player: PlayerState, runtime?: VaelenRuntimeState): void {
  player.selfBurnStacks = 0;
  player.selfBurnTimer = 0;
  player.rehealTimer = 0;
  player.activeBuffs.burning = 0;
  if (runtime) {
    runtime.selfBurnAccumDamage = 0;
    runtime.selfBurnFloatTimer = 0;
    runtime.rehealRatePerSec = 0;
    runtime.rehealAccumHeal = 0;
    runtime.rehealFloatTimer = 0;
  }
}

export function applyVaelenSelfBurn(player: PlayerState, stacksToAdd: number): number {
  if (player.heroClass !== 'vaelen' || stacksToAdd <= 0) {
    return player.selfBurnStacks ?? 0;
  }
  const current = player.selfBurnStacks ?? 0;
  const next = Math.min(VAELEN_CONFIG.selfBurnMaxStacks, current + stacksToAdd);
  player.selfBurnStacks = next;
  player.selfBurnTimer = VAELEN_CONFIG.selfBurnDuration;
  player.activeBuffs.burning = VAELEN_CONFIG.selfBurnDuration;
  return next;
}

export function refreshVaelenSelfBurnFromFlameWall(player: PlayerState): number {
  if (player.heroClass !== 'vaelen') return 0;
  const current = player.selfBurnStacks ?? 0;
  const next = Math.max(1, Math.min(VAELEN_CONFIG.selfBurnMaxStacks, current));
  player.selfBurnStacks = next;
  player.selfBurnTimer = VAELEN_CONFIG.selfBurnDuration;
  player.activeBuffs.burning = VAELEN_CONFIG.selfBurnDuration;
  return next;
}

export function computeCoolingSalveHealTotal(player: PlayerState, cleansedStacks: number): number {
  const base = VAELEN_CONFIG.salveBaseHeal + skillMod(player, 'salveHeal');
  return base + Math.max(0, cleansedStacks) * VAELEN_CONFIG.salveBonusHealPerStack;
}

/** Burn length from Abuelo's spells (Hot Hands makes it 50% longer). */
export function vaelenBurnDuration(player: PlayerState, base: number): number {
  return base * (1 + skillMod(player, 'burnDurationPct'));
}

/** Self-Immolation Engine: +12% ability damage per Self-Burn stack on Abuelo. */
export function vaelenImmolationMult(player: PlayerState): number {
  if (!hasSkill(player, 'vaelen_A4k')) return 1;
  return 1 + 0.12 * (player.selfBurnStacks ?? 0);
}

export function getVaelenDeathExplosionParams(attacker: PlayerState): {
  damage: number;
  radius: number;
} {
  if (hasSkill(attacker, 'vaelen_A2k')) {
    return {
      damage: VAELEN_CONFIG.deathExplosionDamage,
      radius: VAELEN_CONFIG.deathExplosionChainRadius,
    };
  }
  return {
    damage: VAELEN_CONFIG.deathExplosionDamage,
    radius: VAELEN_CONFIG.deathExplosionRadius,
  };
}

/**
 * Perpendicular distance from point (px, pz) to a Flame Wall segment centered at (cx, cz),
 * oriented perpendicular to `aimAngle` with total length `length`.
 */
export function pointToFlameWallDistance(
  px: number,
  pz: number,
  cx: number,
  cz: number,
  aimAngle: number,
  length: number = VAELEN_CONFIG.wallLength
): number {
  // Forward aim direction is (sin(aimAngle), cos(aimAngle)),
  // so perpendicular wall axis is (cos(aimAngle), -sin(aimAngle)).
  const tx = Math.cos(aimAngle);
  const tz = -Math.sin(aimAngle);
  const halfLen = length * 0.5;
  const dx = px - cx;
  const dz = pz - cz;
  const proj = Math.max(-halfLen, Math.min(halfLen, dx * tx + dz * tz));
  const closestX = cx + tx * proj;
  const closestZ = cz + tz * proj;
  return Math.hypot(px - closestX, pz - closestZ);
}

function getClampedGroundTarget(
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
      player.x + Math.sin(player.aimAngle) * Math.min(4.5, maxRange),
      player.z + Math.cos(player.aimAngle) * Math.min(4.5, maxRange),
    ];
  }
  const clamped = Math.min(dist, maxRange);
  return [player.x + (dx / dist) * clamped, player.z + (dz / dist) * clamped];
}

function getVaelenAbilityDamageScale(player: PlayerState, dmgMult: number): number {
  // Scales cleanly from Abuelo's base 38 attackDamage as Fountain upgrades / buffs grow
  const upgradeRatio = Math.max(1, player.attackDamage / VAELEN_CONFIG.fireboltDamage);
  return upgradeRatio * dmgMult * vaelenImmolationMult(player);
}

export function castVaelenFirebolt(
  player: PlayerState,
  baseDmg: number,
  ctx: CombatContext,
  critChance: number = 0.15 + skillMod(player, 'critChance')
): void {
  player.cooldowns.lmb = VAELEN_CONFIG.fireboltCooldown;
  ctx.setPlayerAnimLock(player.id, 'cast_firebolt', 0.28);
  ctx.emitSoundEvent({
    kind: 'attack',
    x: player.x,
    z: player.z,
    heroId: 'vaelen',
    playerId: player.id,
  });

  const speed = VAELEN_CONFIG.fireboltSpeed;
  ctx.spawnProjectile({
    ownerId: player.id,
    kind: 'fireball',
    x: player.x + Math.sin(player.aimAngle) * 0.85,
    z: player.z + Math.cos(player.aimAngle) * 0.85,
    vx: Math.sin(player.aimAngle) * speed,
    vz: Math.cos(player.aimAngle) * speed,
    aimAngle: player.aimAngle,
    radius: 0.42,
    ttl: 1.15,
    color: '#f97316',
    damage: Math.max(VAELEN_CONFIG.fireboltDamage, baseDmg),
    aoeRadius: 1.5,
    knockback: 0.4,
    pierceLeft: 1,
    appliesBurn: true,
    critChance,
  });
  // Safe basic attack: explicitly zero Self-Burn!
}

export function castVaelenCinderNova(
  player: PlayerState,
  dmgMult: number,
  critChance: number,
  ctx: CombatContext
): void {
  player.cooldowns.q = Math.max(
    VAELEN_CONFIG.novaCooldown * 0.4,
    VAELEN_CONFIG.novaCooldown - skillMod(player, 'cdQ')
  );
  ctx.setPlayerAnimLock(player.id, 'cast_nova', 0.42);
  ctx.emitSoundEvent({
    kind: 'ability_q',
    x: player.x,
    z: player.z,
    heroId: 'vaelen',
    playerId: player.id,
    voiceCategory: 'ability_q',
    priority: 'med',
  });

  const scale = getVaelenAbilityDamageScale(player, dmgMult);
  const novaDmg = Math.round(VAELEN_CONFIG.novaDamage * scale);
  const structDmg = Math.round(novaDmg * VAELEN_CONFIG.novaStructureMult);
  const radius = VAELEN_CONFIG.novaRadius + skillMod(player, 'novaRadius');

  ctx.spawnVisualEffect(
    player.id,
    'cinder_nova',
    player.x,
    player.z,
    0,
    radius,
    '#f97316',
    0.42
  );

  const burnSec = vaelenBurnDuration(player, VAELEN_CONFIG.fireboltBurnDuration);
  for (const en of ctx.enemies) {
    const dx = en.x - player.x;
    const dz = en.z - player.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= radius + 0.45 * en.scale) {
      const isCrit = Math.random() < critChance;
      const hitDmg = isCrit ? Math.round(novaDmg * 1.45) : novaDmg;
      ctx.damageEnemy(en, hitDmg, player, isCrit);
      ctx.igniteEnemy?.(en.id, player.id, burnSec);
      // 2.0m anti-dive micro-knockback peel radially away from Abuelo
      const dirX = dist > 0.01 ? dx / dist : Math.sin(player.aimAngle);
      const dirZ = dist > 0.01 ? dz / dist : Math.cos(player.aimAngle);
      applyClampedKnockback(en, dirX, dirZ, VAELEN_CONFIG.novaKnockback, 0.45, ctx.isWalkable);
    }
  }

  for (const sp of ctx.spawners) {
    if (Math.hypot(sp.x - player.x, sp.z - player.z) <= radius + 0.9) {
      ctx.damageSpawner(sp, structDmg, player);
    }
  }

  for (const ft of ctx.features || []) {
    if (Math.hypot(ft.x - player.x, ft.z - player.z) <= radius + ft.hitRadius) {
      ctx.damageFeature?.(ft.id, structDmg, player);
    }
  }

  // Friendly fire OFF for teammate; damage & ignite opposing heroes (if PvP enabled), enemy banners, and objectives
  for (const other of ctx.otherPlayers) {
    if (!canHeroDamageHero(player, other)) continue;
    if (Math.hypot(other.x - player.x, other.z - player.z) <= radius + 0.5) {
      const isCrit = Math.random() < critChance;
      ctx.damageHero?.(other, isCrit ? Math.round(novaDmg * 1.35) : novaDmg, player, isCrit);
      other.activeBuffs.burning = Math.max(other.activeBuffs.burning, burnSec);
    }
  }

  for (const b of ctx.banners || []) {
    if (b.hp <= 0 || b.owner === 'neutral' || b.owner === player.team) continue;
    if (Math.hypot(b.x - player.x, b.z - player.z) <= radius + 1.0) {
      ctx.damageBanner?.(b.tileId, structDmg, player);
    }
  }

  if (
    ctx.objective &&
    ctx.objective.status === 'active' &&
    ctx.objective.hp > 0 &&
    Math.hypot(ctx.objective.x - player.x, ctx.objective.z - player.z) <= radius + 1.2
  ) {
    ctx.damageObjective?.(novaDmg, player);
  }

  const stacks = applyVaelenSelfBurn(player, 1);
  ctx.emitSoundEvent({
    kind: 'self_burn',
    x: player.x,
    z: player.z,
    heroId: 'vaelen',
    playerId: player.id,
  });
  ctx.pushFloatingEvent(
    player.x,
    player.z,
    `Cinder Nova! (Self-Burn ${stacks}x)`,
    '#fb923c',
    'status'
  );
}

export function castVaelenFlameWall(
  player: PlayerState,
  input: PlayerInputState,
  ctx: CombatContext
): void {
  player.cooldowns.w = Math.max(
    VAELEN_CONFIG.wallCooldown * 0.4,
    VAELEN_CONFIG.wallCooldown - skillMod(player, 'cdW')
  );
  ctx.setPlayerAnimLock(player.id, 'cast_wall', 0.38);
  ctx.emitSoundEvent({
    kind: 'ability_w',
    x: player.x,
    z: player.z,
    heroId: 'vaelen',
    playerId: player.id,
    voiceCategory: 'ability_e',
    priority: 'med',
  });

  const [tx, tz] = getClampedGroundTarget(
    player,
    input.aimWorldX,
    input.aimWorldZ,
    VAELEN_CONFIG.wallRange
  );
  const duration = VAELEN_CONFIG.wallDuration;
  const wallLength = VAELEN_CONFIG.wallLength + skillMod(player, 'wallLength');

  ctx.spawnTelegraph({
    ownerId: player.id,
    kind: 'flame_wall',
    x: tx,
    z: tz,
    radius: wallLength * 0.5,
    angle: player.aimAngle,
    length: wallLength,
    ttl: duration,
    color: '#f97316',
  });

  const stacks = applyVaelenSelfBurn(player, 1);
  ctx.emitSoundEvent({
    kind: 'self_burn',
    x: player.x,
    z: player.z,
    heroId: 'vaelen',
    playerId: player.id,
  });
  ctx.pushFloatingEvent(
    tx,
    tz,
    `Flame Wall! (Self-Burn ${stacks}x)`,
    '#f97316',
    'status'
  );
}

export function castVaelenCoolingSalve(
  player: PlayerState,
  ctx: CombatContext
): { cleansedStacks: number; totalHeal: number; duration: number } {
  player.cooldowns.e = Math.max(
    VAELEN_CONFIG.salveCooldown * 0.4,
    VAELEN_CONFIG.salveCooldown - skillMod(player, 'cdE')
  );

  const cleansedStacks = player.selfBurnStacks ?? 0;
  player.selfBurnStacks = 0;
  player.selfBurnTimer = 0;
  player.activeBuffs.burning = 0;
  player.activeBuffs.chilled = 0;

  const totalHeal = computeCoolingSalveHealTotal(player, cleansedStacks);
  const duration = VAELEN_CONFIG.salveDuration;
  player.rehealTimer = duration;

  // Smelling Salts: a quick Aegis
  const aegis = skillMod(player, 'salveAegisSec');
  if (aegis > 0) player.activeBuffs.shield = Math.max(player.activeBuffs.shield, aegis);
  // Shared Salve: the nearest ally within 8 m gets 70% and is cleansed
  if (hasSkill(player, 'vaelen_B2k')) {
    ctx.healAlliesNear?.(
      player,
      VAELEN_CONFIG.sharedSalveRadius,
      Math.round(totalHeal * VAELEN_CONFIG.sharedSalveShare),
      { nearestOnly: true, cleanse: true }
    );
  }
  // Controlled Burn: every cleansed stack becomes a heal for allies close by
  if (hasSkill(player, 'vaelen_B4k') && cleansedStacks > 0) {
    ctx.healAlliesNear?.(
      player,
      VAELEN_CONFIG.controlledBurnPulseRadius,
      cleansedStacks * VAELEN_CONFIG.controlledBurnPulsePerStack
    );
  }

  ctx.onVaelenRehealStarted?.(player.id, totalHeal, duration);
  ctx.setPlayerAnimLock(player.id, 'reheal_salve', 0.54);
  ctx.spawnVisualEffect(player.id, 'reheal_mist', player.x, player.z, 0, 2.2, '#4ade80', 0.9);
  ctx.emitSoundEvent({
    kind: 'heal',
    x: player.x,
    z: player.z,
    heroId: 'vaelen',
    playerId: player.id,
    voiceCategory: 'ability_e',
    priority: 'med',
  });

  const label =
    cleansedStacks > 0
      ? `Cooling Salve! (-${cleansedStacks} Burn • +${totalHeal} HP)`
      : `Cooling Salve! (+${totalHeal} HP)`;
  ctx.pushFloatingEvent(player.x, player.z, label, '#4ade80', 'heal');

  return { cleansedStacks, totalHeal, duration };
}

export function spawnVaelenMeteorCrater(
  ownerId: string,
  x: number,
  z: number,
  ctx: CombatContext
): void {
  ctx.spawnTelegraph({
    ownerId,
    kind: 'meteor_crater',
    x,
    z,
    radius: VAELEN_CONFIG.meteorCraterRadius,
    ttl: VAELEN_CONFIG.meteorCraterDuration,
    color: '#f97316',
  });
}

export function computeVaelenCraterTickDamage(owner: PlayerState): number {
  const upgradeRatio = Math.max(1, owner.attackDamage / VAELEN_CONFIG.fireboltDamage);
  return Math.round(
    VAELEN_CONFIG.meteorCraterDps *
      VAELEN_CONFIG.meteorCraterTickInterval *
      upgradeRatio *
      vaelenImmolationMult(owner)
  );
}

export function castVaelenMeteorCall(
  player: PlayerState,
  input: PlayerInputState,
  ctx: CombatContext
): void {
  player.cooldowns.r = Math.max(
    VAELEN_CONFIG.meteorCooldown * 0.4,
    VAELEN_CONFIG.meteorCooldown - skillMod(player, 'cdR')
  );
  ctx.setPlayerAnimLock(player.id, 'cast_meteor', 0.56);
  ctx.emitSoundEvent({
    kind: 'ability_r',
    x: player.x,
    z: player.z,
    heroId: 'vaelen',
    playerId: player.id,
    voiceCategory: 'ability_r',
    priority: 'high',
  });

  const [tx, tz] = getClampedGroundTarget(
    player,
    input.aimWorldX,
    input.aimWorldZ,
    VAELEN_CONFIG.meteorRange
  );

  // Meteor Shower: 3 meteors in a line along the aim (the room reads damageScale / crater)
  const shower = hasSkill(player, 'vaelen_A6k');
  const offsets = shower ? [-1, 0, 1] : [0];
  for (const o of offsets) {
    const mx = tx + Math.sin(player.aimAngle) * o * VAELEN_CONFIG.meteorShowerSpacing;
    const mz = tz + Math.cos(player.aimAngle) * o * VAELEN_CONFIG.meteorShowerSpacing;
    ctx.spawnTelegraph({
      ownerId: player.id,
      kind: 'meteor',
      x: mx,
      z: mz,
      radius: VAELEN_CONFIG.meteorRadius,
      ttl: VAELEN_CONFIG.meteorTelegraphSeconds + Math.abs(o) * 0.25,
      color: '#ef4444',
      damageScale: shower ? VAELEN_CONFIG.meteorShowerDamageMult : 1,
      crater: shower,
    });
  }

  const selfBurnAdd = VAELEN_CONFIG.meteorSelfBurnStacks;
  const stacks = applyVaelenSelfBurn(player, selfBurnAdd);
  ctx.emitSoundEvent({
    kind: 'self_burn',
    x: player.x,
    z: player.z,
    heroId: 'vaelen',
    playerId: player.id,
  });
  ctx.pushFloatingEvent(
    tx,
    tz,
    `ULTIMATE: METEOR CALL! (Self-Burn ${stacks}x)`,
    '#f97316',
    'status'
  );
}

/**
 * Authoritative per-tick update for Abuelo's Self-Burn DoT (8 HP/s per stack)
 * and Cooling Salve HoT (restores base + bonus HP over 1.5s).
 */
export function tickVaelenHeatAndSalve(
  player: PlayerState,
  runtime: VaelenRuntimeState,
  dt: number,
  callbacks: {
    applySelfBurnDamage: (player: PlayerState, wholeDamage: number) => void;
    /** Controlled Burn: Self-Burn heals instead (same tick size) */
    applySelfBurnHeal?: (player: PlayerState, wholeHeal: number) => void;
    onHealTick?: (player: PlayerState, wholeHeal: number) => void;
  }
): void {
  if (player.heroClass !== 'vaelen') return;
  if (player.respawnTimer > 0 || player.extracted || player.isPlacingTile) return;

  // 1. Cooling Salve Heal-over-Time (1.5s)
  const rehealLeft = player.rehealTimer ?? 0;
  if (rehealLeft > 0 && runtime.rehealRatePerSec > 0) {
    const activeDt = Math.min(dt, rehealLeft);
    player.rehealTimer = Math.max(0, rehealLeft - dt);
    runtime.rehealAccumHeal += runtime.rehealRatePerSec * activeDt;
    const wholeHeal = Math.floor(runtime.rehealAccumHeal);
    if (wholeHeal >= 1) {
      runtime.rehealAccumHeal -= wholeHeal;
      const before = player.hp;
      player.hp = Math.min(player.maxHp, player.hp + wholeHeal);
      const actual = Math.round(player.hp - before);
      if (actual > 0) {
        runtime.rehealFloatTimer += activeDt;
        if (runtime.rehealFloatTimer >= 0.45 || player.rehealTimer <= 0) {
          runtime.rehealFloatTimer = 0;
          callbacks.onHealTick?.(player, actual);
        }
      }
    }
    if (player.rehealTimer <= 0) {
      // Flush remaining fractional rounding point if any
      if (runtime.rehealAccumHeal >= 0.5 && player.hp < player.maxHp) {
        player.hp = Math.min(player.maxHp, player.hp + 1);
      }
      runtime.rehealAccumHeal = 0;
      runtime.rehealRatePerSec = 0;
      runtime.rehealFloatTimer = 0;
    }
  }

  // 2. Accidental Pyromaniac Self-Burn DoT (8 HP/s per stack for 4s, up to 3x)
  const stacks = player.selfBurnStacks ?? 0;
  const burnLeft = player.selfBurnTimer ?? 0;
  if (stacks > 0 && burnLeft > 0) {
    const activeDt = Math.min(dt, burnLeft);
    player.selfBurnTimer = Math.max(0, burnLeft - dt);
    player.activeBuffs.burning = player.selfBurnTimer;

    const controlled = hasSkill(player, 'vaelen_B4k');
    const reduction = Math.min(0.9, skillMod(player, 'selfBurnReduction'));
    const dps = controlled
      ? stacks * VAELEN_CONFIG.controlledBurnHealPerStack
      : stacks * VAELEN_CONFIG.selfBurnDpsPerStack * (1 - reduction);
    runtime.selfBurnAccumDamage += dps * activeDt;
    runtime.selfBurnFloatTimer += activeDt;

    // Emit damage in crisp ~0.5s ticks (or when lethal / timer expires) for clean floating numbers
    if (
      runtime.selfBurnFloatTimer >= 0.5 ||
      runtime.selfBurnAccumDamage >= player.hp ||
      player.selfBurnTimer <= 0
    ) {
      const wholeDmg = Math.floor(runtime.selfBurnAccumDamage);
      if (wholeDmg >= 1) {
        runtime.selfBurnAccumDamage -= wholeDmg;
        runtime.selfBurnFloatTimer = 0;
        if (controlled) {
          callbacks.applySelfBurnHeal?.(player, wholeDmg);
        } else {
          callbacks.applySelfBurnDamage(player, wholeDmg);
        }
      }
    }

    if (player.selfBurnTimer <= 0) {
      player.selfBurnStacks = 0;
      player.activeBuffs.burning = 0;
      runtime.selfBurnAccumDamage = 0;
      runtime.selfBurnFloatTimer = 0;
    }
  } else if (stacks > 0 && burnLeft <= 0) {
    player.selfBurnStacks = 0;
    player.activeBuffs.burning = 0;
    runtime.selfBurnAccumDamage = 0;
    runtime.selfBurnFloatTimer = 0;
  }
}
