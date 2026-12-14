import { HERO_ROSTER, PlayerInputState, PlayerState } from '../../../../shared/protocol.js';
import type { CombatContext } from '../inputHandler.js';
import { hasSkill, skillMod } from '../../../../shared/skillTrees.js';
import { applyMobChill } from '../mobAggro.js';
import { PlayerPhysics, applyClampedKnockback } from '../playerPhysics.js';
import { canHeroDamageHero } from '../teamRules.js';
import { applyAbsorbShield } from './bedpania.js';

export const REGINALD_CONFIG = {
  // Passive: Overstuffed Steamer Trunk
  goldPerHoardStack: 250, // Q6: 1 stack per 250 unspent gold; the Boarding Pass counts as +1 stack
  maxHoardStacks: 4, // 1,000 gold (or 750 plus the Pass)
  armorPerHoardStack: 0.06, // up to +24% armor
  damagePerHoardStack: 0.05, // up to +20% trunk damage
  slowPerHoardStack: 0.04, // up to -16% move speed
  channelSpeedBonus: 0.2, // Zeppelin boarding channel runs 20% faster for Reginald (extractionSystem reads it)
  compoundInterestMinStacks: 2, // Compound Interest needs >= 2 stacks (500+ gold)
  compoundInterestGold: 4,
  compoundInterestIntervalSec: 10.0,

  // LMB: Steamer Trunk Wallop (L1 stats are final in-match values: 44 dmg at 0.74s, ~59 DPS)
  wallopDamage: 44,
  wallopCooldown: 0.74,
  wallopRange: 3.4,
  wallopArcDeg: 115,
  heavyTipBonusDmg: 18,
  heavyTipSlowSec: 1.5,

  // Q: Baggage Claim
  baggageDamage: 75,
  baggageCooldown: 7.0,
  baggageRange: 7.5,
  baggageWidth: 1.6,
  baggageKnockback: 2.5,
  baggageShieldHp: 70,
  baggageShieldSec: 3.0,
  reinforcedShieldBonus: 60,
  reinforcedShieldSec: 4.5,

  // W (RMB): Excess Baggage Toss
  valiseDamage: 95,
  valiseCooldown: 7.5,
  valiseRange: 8.5,
  valiseRadius: 3.2,
  valiseStunSec: 1.2,
  valiseSlowSec: 2.5,
  lostLuggageRadiusBonus: 1.2,
  lostLuggageShredPct: 0.18,
  lostLuggageShredSec: 4.0,

  // R: First-Class Vault Drop
  vaultDamage: 260,
  vaultDamagePerHoard: 20,
  vaultCooldown: 44.0,
  vaultRadius: 6.5,
  vaultStunSec: 1.5,
  vaultShieldHp: 160,
  vaultShieldSec: 4.5,
  vipExpressSpeedSec: 4.0,
  customDutyObjMult: 1.35,
} as const;

export interface ReginaldRuntimeState {
  interestTimer: number;
  luggageNarratorCooldown: number;
}

export function createReginaldRuntimeState(): ReginaldRuntimeState {
  return {
    interestTimer: REGINALD_CONFIG.compoundInterestIntervalSec,
    luggageNarratorCooldown: 0,
  };
}

export function resetReginaldState(player: PlayerState, runtime?: ReginaldRuntimeState): void {
  const stacks = computeReginaldHoardStacks(player.gold, player.hasBoardingPass);
  player.hoardStacks = stacks;
  player.hoardSpeedPenalty = stacks * REGINALD_CONFIG.slowPerHoardStack;
  if (runtime) {
    runtime.interestTimer = REGINALD_CONFIG.compoundInterestIntervalSec;
    runtime.luggageNarratorCooldown = 0;
  }
}

/** Hoard Stacks from unspent gold; carrying the Captain's Boarding Pass counts as one extra stack. */
export function computeReginaldHoardStacks(gold: number, hasBoardingPass = false): number {
  return Math.min(
    REGINALD_CONFIG.maxHoardStacks,
    Math.max(0, Math.floor(gold / REGINALD_CONFIG.goldPerHoardStack)) + (hasBoardingPass ? 1 : 0)
  );
}

/** Zeppelin channel speed multiplier (1.2 for Reginald, else 1). extractionSystem multiplies channel progress by it. */
export function reginaldChannelSpeedMult(player: { heroClass: string }): number {
  return player.heroClass === 'reginald' ? 1 + REGINALD_CONFIG.channelSpeedBonus : 1;
}

export function computeReginaldHoardArmor(player: PlayerState): number {
  if (player.heroClass !== 'reginald') return 0;
  const stacks = computeReginaldHoardStacks(player.gold, player.hasBoardingPass);
  return stacks * REGINALD_CONFIG.armorPerHoardStack + skillMod(player, 'armorBonus');
}

function getReginaldScale(player: PlayerState, dmgMult: number): number {
  const upgradeRatio = Math.max(1, player.attackDamage / REGINALD_CONFIG.wallopDamage);
  const hoardMult = 1 + (player.hoardStacks ?? 0) * REGINALD_CONFIG.damagePerHoardStack;
  return upgradeRatio * dmgMult * hoardMult;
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
      player.x + Math.sin(player.aimAngle) * Math.min(4.0, maxRange),
      player.z + Math.cos(player.aimAngle) * Math.min(4.0, maxRange),
    ];
  }
  const clamped = Math.min(dist, maxRange);
  return [player.x + (dx / dist) * clamped, player.z + (dz / dist) * clamped];
}

export function castReginaldWallop(
  player: PlayerState,
  lmbDmg: number,
  critChance: number,
  ctx: CombatContext
): void {
  player.cooldowns.lmb = REGINALD_CONFIG.wallopCooldown;
  ctx.setPlayerAnimLock(player.id, 'cast_wallop', 0.36);
  ctx.emitSoundEvent({
    kind: 'attack',
    x: player.x,
    z: player.z,
    heroId: 'reginald',
    playerId: player.id,
  });

  const hoardMult = 1 + (player.hoardStacks ?? 0) * REGINALD_CONFIG.damagePerHoardStack;
  const heavyTip = hasSkill(player, 'reginald_B2k');
  const dmg = Math.round(
    (Math.max(REGINALD_CONFIG.wallopDamage, lmbDmg) +
      (heavyTip ? REGINALD_CONFIG.heavyTipBonusDmg : 0)) *
      hoardMult
  );
  const fwdX = Math.sin(player.aimAngle);
  const fwdZ = Math.cos(player.aimAngle);
  const range = REGINALD_CONFIG.wallopRange;
  const halfArc = ((REGINALD_CONFIG.wallopArcDeg * Math.PI) / 180) * 0.5;

  ctx.spawnVisualEffect(
    player.id,
    'trunk_wallop',
    player.x + fwdX * 1.4,
    player.z + fwdZ * 1.4,
    player.aimAngle,
    range,
    '#f59e0b',
    0.28
  );

  for (const en of ctx.enemies) {
    const dx = en.x - player.x;
    const dz = en.z - player.z;
    const d = Math.hypot(dx, dz);
    if (d > range + 0.45 * en.scale) continue;
    const dot = d > 0.01 ? (dx * fwdX + dz * fwdZ) / d : 1;
    if (Math.acos(Math.max(-1, Math.min(1, dot))) > halfArc) continue;
    const isCrit = Math.random() < critChance;
    ctx.damageEnemy(en, isCrit ? Math.round(dmg * 1.4) : dmg, player, isCrit);
    if (heavyTip) {
      applyMobChill(en, player, REGINALD_CONFIG.heavyTipSlowSec);
    }
  }
  for (const other of ctx.otherPlayers) {
    if (!canHeroDamageHero(player, other)) continue;
    const dx = other.x - player.x;
    const dz = other.z - player.z;
    const d = Math.hypot(dx, dz);
    if (d > range + 0.55) continue;
    const dot = d > 0.01 ? (dx * fwdX + dz * fwdZ) / d : 1;
    if (Math.acos(Math.max(-1, Math.min(1, dot))) > halfArc) continue;
    ctx.damageHero?.(other, Math.round(dmg * 0.85), player, false);
    if (heavyTip) {
      other.activeBuffs.chilled = Math.max(other.activeBuffs.chilled, REGINALD_CONFIG.heavyTipSlowSec);
    }
  }
  for (const sp of ctx.spawners) {
    if (Math.hypot(sp.x - player.x, sp.z - player.z) <= range + 0.9) {
      ctx.damageSpawner(sp, dmg, player);
    }
  }
  for (const ft of ctx.features || []) {
    if (Math.hypot(ft.x - player.x, ft.z - player.z) <= range + ft.hitRadius) {
      ctx.damageFeature?.(ft.id, dmg, player);
    }
  }
  for (const b of ctx.banners || []) {
    if (b.hp <= 0 || b.owner === 'neutral' || b.owner === player.team) continue;
    if (Math.hypot(b.x - player.x, b.z - player.z) <= range + 1.0) {
      ctx.damageBanner?.(b.tileId, dmg, player);
    }
  }
  if (
    ctx.objective &&
    ctx.objective.status === 'active' &&
    ctx.objective.hp > 0 &&
    Math.hypot(ctx.objective.x - player.x, ctx.objective.z - player.z) <= range + 1.2
  ) {
    ctx.damageObjective?.(dmg, player);
  }
}

export function castReginaldBaggageClaim(
  player: PlayerState,
  dmgMult: number,
  critChance: number,
  ctx: CombatContext
): void {
  player.cooldowns.q = Math.max(
    REGINALD_CONFIG.baggageCooldown * 0.4,
    REGINALD_CONFIG.baggageCooldown - skillMod(player, 'cdQ')
  );
  ctx.setPlayerAnimLock(player.id, 'cast_baggage', 0.42);
  ctx.emitSoundEvent({
    kind: 'ability_q',
    x: player.x,
    z: player.z,
    heroId: 'reginald',
    playerId: player.id,
    voiceCategory: 'ability_q',
    priority: 'med',
  });

  const reinforced = hasSkill(player, 'reginald_A2k');
  const shieldHp =
    REGINALD_CONFIG.baggageShieldHp + (reinforced ? REGINALD_CONFIG.reinforcedShieldBonus : 0);
  const shieldSec = reinforced ? REGINALD_CONFIG.reinforcedShieldSec : REGINALD_CONFIG.baggageShieldSec;
  applyAbsorbShield(player, shieldHp, shieldSec);

  const startX = player.x;
  const startZ = player.z;
  const fwdX = Math.sin(player.aimAngle);
  const fwdZ = Math.cos(player.aimAngle);
  PlayerPhysics.performSweptDash(
    player,
    player.aimAngle,
    REGINALD_CONFIG.baggageRange,
    (wx, wz, r) => ctx.isWalkable(wx, wz, r)
  );

  ctx.spawnVisualEffect(
    player.id,
    'baggage_dash',
    (startX + player.x) * 0.5,
    (startZ + player.z) * 0.5,
    player.aimAngle,
    REGINALD_CONFIG.baggageRange * 0.5,
    '#f59e0b',
    0.36
  );

  const scale = getReginaldScale(player, dmgMult);
  const dmg = Math.round(
    (REGINALD_CONFIG.baggageDamage + skillMod(player, 'baggageDamageFlat')) * scale
  );
  const segX = player.x - startX;
  const segZ = player.z - startZ;
  const segLenSq = Math.max(0.01, segX * segX + segZ * segZ);
  const distToSeg = (px: number, pz: number): number => {
    const t = Math.max(0, Math.min(1, ((px - startX) * segX + (pz - startZ) * segZ) / segLenSq));
    return Math.hypot(px - (startX + segX * t), pz - (startZ + segZ * t));
  };

  let hitAnyOnClaim = false;
  for (const en of ctx.enemies) {
    if (distToSeg(en.x, en.z) <= REGINALD_CONFIG.baggageWidth + 0.45 * en.scale) {
      hitAnyOnClaim = true;
      const isCrit = Math.random() < critChance;
      ctx.damageEnemy(en, isCrit ? Math.round(dmg * 1.4) : dmg, player, isCrit);
      applyClampedKnockback(en, fwdX, fwdZ, REGINALD_CONFIG.baggageKnockback, 0.45, ctx.isWalkable);
      en.channeling = false;
      ctx.interruptBossChanneling(player, en.x, en.z, REGINALD_CONFIG.baggageWidth + 1.5);
    }
  }
  if (hitAnyOnClaim) {
    ctx.interruptBossChanneling(
      player,
      (startX + player.x) * 0.5,
      (startZ + player.z) * 0.5,
      REGINALD_CONFIG.baggageRange * 0.6
    );
  }
  for (const other of ctx.otherPlayers) {
    if (!canHeroDamageHero(player, other)) continue;
    if (distToSeg(other.x, other.z) <= REGINALD_CONFIG.baggageWidth + 0.55) {
      ctx.damageHero?.(other, Math.round(dmg * 0.85), player, false);
      const otherRadius = (HERO_ROSTER[other.heroClass] || HERO_ROSTER.garrik).collisionRadius || 0.55;
      applyClampedKnockback(
        other,
        fwdX,
        fwdZ,
        REGINALD_CONFIG.baggageKnockback,
        otherRadius,
        ctx.isWalkable
      );
    }
  }
  applyReginaldStructureTargets(player, dmg, REGINALD_CONFIG.baggageWidth, distToSeg, ctx);
}

/** Applies damage to spawners, features, enemy banners, and active objective within `baseRadius`. */
function applyReginaldStructureTargets(
  player: PlayerState,
  dmg: number,
  baseRadius: number,
  distFn: (x: number, z: number) => number,
  ctx: CombatContext
): void {
  for (const sp of ctx.spawners) {
    if (distFn(sp.x, sp.z) <= baseRadius + 0.9) {
      ctx.damageSpawner(sp, dmg, player);
    }
  }
  for (const ft of ctx.features || []) {
    if (distFn(ft.x, ft.z) <= baseRadius + ft.hitRadius) {
      ctx.damageFeature?.(ft.id, dmg, player);
    }
  }
  for (const b of ctx.banners || []) {
    if (b.hp <= 0 || b.owner === 'neutral' || b.owner === player.team) continue;
    if (distFn(b.x, b.z) <= baseRadius + 1.0) {
      ctx.damageBanner?.(b.tileId, dmg, player);
    }
  }
  if (
    ctx.objective &&
    ctx.objective.status === 'active' &&
    ctx.objective.hp > 0 &&
    distFn(ctx.objective.x, ctx.objective.z) <= baseRadius + 1.2
  ) {
    ctx.damageObjective?.(dmg, player);
  }
}

export function castReginaldExcessBaggage(
  player: PlayerState,
  input: PlayerInputState,
  dmgMult: number,
  critChance: number,
  ctx: CombatContext
): void {
  player.cooldowns.w = Math.max(
    REGINALD_CONFIG.valiseCooldown * 0.4,
    REGINALD_CONFIG.valiseCooldown - skillMod(player, 'cdW')
  );
  ctx.setPlayerAnimLock(player.id, 'cast_valise', 0.42);
  ctx.emitSoundEvent({
    kind: 'ability_e',
    x: player.x,
    z: player.z,
    heroId: 'reginald',
    playerId: player.id,
    voiceCategory: 'ability_e',
    priority: 'med',
  });

  const [tx, tz] = getClampedGroundTarget(
    player,
    input.aimWorldX,
    input.aimWorldZ,
    REGINALD_CONFIG.valiseRange
  );
  const lostLuggage = hasSkill(player, 'reginald_B4k');
  const radius =
    REGINALD_CONFIG.valiseRadius + (lostLuggage ? REGINALD_CONFIG.lostLuggageRadiusBonus : 0);
  const scale = getReginaldScale(player, dmgMult);
  const dmg = Math.round(
    (REGINALD_CONFIG.valiseDamage + skillMod(player, 'valiseDamageFlat')) * scale
  );

  const arcAngle = Math.atan2(tx - player.x, tz - player.z);
  const arcDist = Math.hypot(tx - player.x, tz - player.z);
  ctx.spawnVisualEffect(player.id, 'valise_arc', tx, tz, arcAngle, arcDist, '#fbbf24', 0.34);
  ctx.spawnVisualEffect(player.id, 'valise_toss', tx, tz, 0, radius, '#fbbf24', 0.5);
  ctx.interruptBossChanneling(player, tx, tz, radius);

  for (const en of ctx.enemies) {
    if (Math.hypot(en.x - tx, en.z - tz) <= radius + 0.45 * en.scale) {
      const isCrit = Math.random() < critChance;
      ctx.damageEnemy(en, isCrit ? Math.round(dmg * 1.4) : dmg, player, isCrit);
      en.state = 'stunned';
      en.stunTimer = Math.max(en.stunTimer, REGINALD_CONFIG.valiseStunSec);
      applyMobChill(en, player, REGINALD_CONFIG.valiseSlowSec);
      if (!en.isBoss) en.channeling = false;
      if (lostLuggage) {
        ctx.applyArmorShredEnemy?.(
          en.id,
          REGINALD_CONFIG.lostLuggageShredPct,
          REGINALD_CONFIG.lostLuggageShredSec
        );
      }
    }
  }
  for (const other of ctx.otherPlayers) {
    if (!canHeroDamageHero(player, other)) continue;
    if (Math.hypot(other.x - tx, other.z - tz) <= radius + 0.55) {
      ctx.damageHero?.(other, Math.round(dmg * 0.85), player, false);
      other.rootTimer = Math.max(other.rootTimer ?? 0, REGINALD_CONFIG.valiseStunSec * 0.8);
      other.activeBuffs.chilled = Math.max(other.activeBuffs.chilled, REGINALD_CONFIG.valiseSlowSec);
      if (lostLuggage) {
        other.armorShredTimer = Math.max(other.armorShredTimer ?? 0, REGINALD_CONFIG.lostLuggageShredSec);
        other.armorShredPct = Math.max(other.armorShredPct ?? 0, REGINALD_CONFIG.lostLuggageShredPct);
      }
    }
  }
  applyReginaldStructureTargets(
    player,
    dmg,
    radius,
    (x, z) => Math.hypot(x - tx, z - tz),
    ctx
  );
}

export function castReginaldVaultDrop(
  player: PlayerState,
  dmgMult: number,
  critChance: number,
  ctx: CombatContext
): void {
  player.cooldowns.r = Math.max(
    REGINALD_CONFIG.vaultCooldown * 0.4,
    REGINALD_CONFIG.vaultCooldown - skillMod(player, 'cdR')
  );
  ctx.setPlayerAnimLock(player.id, 'cast_vaultdrop', 0.58);
  ctx.emitSoundEvent({
    kind: 'ability_r',
    x: player.x,
    z: player.z,
    heroId: 'reginald',
    playerId: player.id,
    voiceCategory: 'ability_r',
    priority: 'high',
  });

  applyAbsorbShield(player, REGINALD_CONFIG.vaultShieldHp, REGINALD_CONFIG.vaultShieldSec);
  if (hasSkill(player, 'reginald_A6k')) {
    player.activeBuffs.speed = Math.max(player.activeBuffs.speed, REGINALD_CONFIG.vipExpressSpeedSec);
  }

  const radius = REGINALD_CONFIG.vaultRadius;
  const upgradeRatio = Math.max(1, player.attackDamage / REGINALD_CONFIG.wallopDamage);
  const hoardBonus = (player.hoardStacks ?? 0) * REGINALD_CONFIG.vaultDamagePerHoard;
  // Avoid double Hoard scaling: vaultDamage + hoardBonus already accounts for Hoard Stacks
  const baseDmg = Math.round((REGINALD_CONFIG.vaultDamage + hoardBonus) * upgradeRatio * dmgMult);
  const customDutyMult = hasSkill(player, 'reginald_B6k') ? REGINALD_CONFIG.customDutyObjMult : 1.0;

  ctx.spawnVisualEffect(player.id, 'vault_drop_meteor', player.x, player.z, 0, radius, '#f59e0b', 0.65);
  ctx.spawnVisualEffect(player.id, 'vault_drop', player.x, player.z, 0, radius, '#f59e0b', 0.6);
  ctx.interruptBossChanneling(player, player.x, player.z, radius);

  for (const en of ctx.enemies) {
    if (Math.hypot(en.x - player.x, en.z - player.z) <= radius + 0.45 * en.scale) {
      const dmg = en.isBoss ? Math.round(baseDmg * customDutyMult) : baseDmg;
      const isCrit = Math.random() < critChance;
      ctx.damageEnemy(en, isCrit ? Math.round(dmg * 1.35) : dmg, player, isCrit);
      en.state = 'stunned';
      en.stunTimer = Math.max(en.stunTimer, REGINALD_CONFIG.vaultStunSec);
      en.channeling = false;
    }
  }
  for (const other of ctx.otherPlayers) {
    if (!canHeroDamageHero(player, other)) continue;
    if (Math.hypot(other.x - player.x, other.z - player.z) <= radius + 0.55) {
      ctx.damageHero?.(other, Math.round(baseDmg * 0.8), player, false);
      other.rootTimer = Math.max(other.rootTimer ?? 0, REGINALD_CONFIG.vaultStunSec * 0.8);
    }
  }
  for (const sp of ctx.spawners) {
    if (Math.hypot(sp.x - player.x, sp.z - player.z) <= radius + 0.9) {
      ctx.damageSpawner(sp, Math.round(baseDmg * customDutyMult), player);
    }
  }
  for (const ft of ctx.features || []) {
    if (Math.hypot(ft.x - player.x, ft.z - player.z) <= radius + ft.hitRadius) {
      ctx.damageFeature?.(ft.id, Math.round(baseDmg * customDutyMult), player);
    }
  }
  for (const b of ctx.banners || []) {
    if (b.hp <= 0 || b.owner === 'neutral' || b.owner === player.team) continue;
    if (Math.hypot(b.x - player.x, b.z - player.z) <= radius + 1.0) {
      ctx.damageBanner?.(b.tileId, Math.round(baseDmg * customDutyMult), player);
    }
  }
  if (
    ctx.objective &&
    ctx.objective.status === 'active' &&
    ctx.objective.hp > 0 &&
    Math.hypot(ctx.objective.x - player.x, ctx.objective.z - player.z) <= radius + 1.2
  ) {
    ctx.damageObjective?.(Math.round(baseDmg * customDutyMult), player);
  }

  ctx.pushFloatingEvent(player.x, player.z, 'FIRST-CLASS VAULT DROP!', '#f59e0b', 'status');
}

/**
 * Per-tick passive update for Porter Reginald:
 * - Updates Hoard Stacks from unspent gold and the Boarding Pass (0..4) & speed penalty
 * - Triggers Compound Interest (A4k) bonus gold
 * - Triggers Luggage Waddle narrator cue when hauling max (4) Hoard Stacks
 */
export function tickReginaldPassive(
  player: PlayerState,
  runtime: ReginaldRuntimeState,
  dt: number,
  hooks: {
    onCompoundInterest?: (player: PlayerState, gold: number) => void;
    onLuggageWaddle?: (player: PlayerState) => void;
  }
): void {
  if (player.heroClass !== 'reginald' || player.respawnTimer > 0 || player.extracted) return;

  const stacks = computeReginaldHoardStacks(player.gold, player.hasBoardingPass);
  player.hoardStacks = stacks;
  const ignoreSlow = hasSkill(player, 'reginald_A6k') && player.activeBuffs.speed > 0;
  player.hoardSpeedPenalty = ignoreSlow ? 0 : stacks * REGINALD_CONFIG.slowPerHoardStack;

  if (runtime.luggageNarratorCooldown > 0) {
    runtime.luggageNarratorCooldown = Math.max(0, runtime.luggageNarratorCooldown - dt);
  }
  if (stacks >= 4 && Math.hypot(player.vx, player.vz) > 1.2 && runtime.luggageNarratorCooldown <= 0) {
    runtime.luggageNarratorCooldown = 28.0;
    hooks.onLuggageWaddle?.(player);
  }

  if (hasSkill(player, 'reginald_A4k') && stacks >= REGINALD_CONFIG.compoundInterestMinStacks) {
    runtime.interestTimer -= dt;
    if (runtime.interestTimer <= 0) {
      runtime.interestTimer = REGINALD_CONFIG.compoundInterestIntervalSec;
      player.gold += REGINALD_CONFIG.compoundInterestGold;
      hooks.onCompoundInterest?.(player, REGINALD_CONFIG.compoundInterestGold);
    }
  }
}
