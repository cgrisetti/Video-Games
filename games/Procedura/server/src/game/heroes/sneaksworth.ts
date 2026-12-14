import { PlayerInputState, PlayerState } from '../../../../shared/protocol.js';
import type { CombatContext } from '../inputHandler.js';
import { hasSkill, skillMod } from '../../../../shared/skillTrees.js';
import { applyMobChill } from '../mobAggro.js';
import { PlayerPhysics } from '../playerPhysics.js';
import { canHeroDamageHero } from '../teamRules.js';

export const SNEAKSWORTH_CONFIG = {
  // Passive: Forty-Pound Brass Boots
  stealthSpeedBonus: 0.22,
  stealthCritBonus: 0.2,
  backstabBonusMult: 0.45,
  backstabEtiquetteBonus: 0.35,
  jingleSprintThresholdSec: 1.8,
  oiledHingesThresholdBonus: 1.0,
  jingleDurationSec: 2.0,
  jingleRevealRadius: 7.0,
  jingleSlowPenalty: 0.12,
  weaponizedJingleDamage: 55,

  // LMB: Twin Brass Daggers (L1 stats are final in-match values: 31 dmg at 0.44s, ~70 DPS)
  daggerDamage: 31,
  daggerCooldown: 0.44,
  daggerRange: 3.0,
  daggerArcDeg: 100,

  // Q: Shadow Lunge
  lungeDamage: 85,
  lungeCooldown: 6.0,
  lungeRange: 8.0,
  lungeWidth: 1.3,
  lungeSlowSec: 1.5,
  lungeTakedownShavePct: 0.4,
  lungeTakedownWindowSec: 2.5,
  gougeArmorShredPct: 0.2,
  gougeArmorShredSec: 4.0,

  // W (RMB): Smoke & Spurs
  smokeCooldown: 9.0,
  smokeStealthSec: 4.0,
  oiledHingesStealthBonus: 1.5,
  smokeSpeedSec: 2.5,
  smokePulseRadius: 3.0,
  smokeChillSec: 1.5,

  // R: Cutthroat Curtain Call
  curtainDamage: 220,
  curtainCooldown: 32.0,
  curtainRange: 6.5,
  curtainRadius: 4.5,
  curtainExecuteThreshold: 0.4,
  curtainExecuteBonus: 0.35,
  curtainStunSec: 1.0,
  grandFinaleStunSec: 1.5,
  grandFinaleExecuteBonus: 0.25,
  encoreStealthSec: 2.0,
} as const;

export function resetSneaksworthState(player: PlayerState): void {
  player.stealthTimer = 0;
  player.bootJingleTimer = 0;
  player.bootJingleBuildSec = 0;
}

/**
 * Encore (sneaksworth_A6k): hero or elite takedowns reset Shadow Lunge and grant 2.0s of Stealth.
 */
export function triggerSneaksworthEncore(player: PlayerState): boolean {
  if (player.heroClass !== 'sneaksworth' || !hasSkill(player, 'sneaksworth_A6k')) return false;
  if (player.respawnTimer > 0 || player.extracted) return false;
  player.cooldowns.q = 0;
  player.stealthTimer = Math.max(player.stealthTimer ?? 0, SNEAKSWORTH_CONFIG.encoreStealthSec);
  player.bootJingleBuildSec = 0;
  return true;
}

export function getSneaksworthScale(player: PlayerState, dmgMult: number): number {
  const upgradeRatio = Math.max(1, player.attackDamage / SNEAKSWORTH_CONFIG.daggerDamage);
  return upgradeRatio * dmgMult;
}

/**
 * Shaves 40% of Shadow Lunge's cooldown when a takedown occurs on Q or within its takedown window.
 */
export function shaveSneaksworthLungeCooldown(player: PlayerState): number {
  if (player.heroClass !== 'sneaksworth') return player.cooldowns.q;
  const fullCd = Math.max(
    SNEAKSWORTH_CONFIG.lungeCooldown * 0.4,
    SNEAKSWORTH_CONFIG.lungeCooldown - skillMod(player, 'cdQ')
  );
  const shave = fullCd * SNEAKSWORTH_CONFIG.lungeTakedownShavePct;
  player.cooldowns.q = Math.max(0, Number((player.cooldowns.q - shave).toFixed(3)));
  return player.cooldowns.q;
}

/**
 * Triggers the 40% Shadow Lunge cooldown shave when Sneaksworth scores a takedown
 * during the short post-lunge takedown window.
 */
export function triggerSneaksworthLungeTakedown(player: PlayerState): boolean {
  if (player.heroClass !== 'sneaksworth') return false;
  if ((player.skillTimers?.lungeTakedown ?? 0) <= 0) return false;
  if (player.skillTimers) player.skillTimers.lungeTakedown = 0;
  shaveSneaksworthLungeCooldown(player);
  return true;
}

/**
 * Weaponized Jingle (sneaksworth_B2k): scaled AoE pulse hitting both mobs (with canonical Chill)
 * and rival heroes inside the boot jingle reveal radius.
 */
export function applyWeaponizedJingle(
  player: PlayerState,
  ctx: CombatContext,
  dmgMult = player.activeBuffs.damage > 0 ? 1.38 : 1.0
): number {
  if (player.heroClass !== 'sneaksworth' || !hasSkill(player, 'sneaksworth_B2k')) return 0;
  const scale = getSneaksworthScale(player, dmgMult);
  const dmg = Math.round(SNEAKSWORTH_CONFIG.weaponizedJingleDamage * scale);
  const radius = SNEAKSWORTH_CONFIG.jingleRevealRadius;

  for (const en of ctx.enemies) {
    if (Math.hypot(en.x - player.x, en.z - player.z) <= radius) {
      ctx.damageEnemy(en, dmg, player, false);
      applyMobChill(en, player, SNEAKSWORTH_CONFIG.jingleDurationSec);
    }
  }
  for (const other of ctx.otherPlayers) {
    if (!canHeroDamageHero(player, other)) continue;
    if (Math.hypot(other.x - player.x, other.z - player.z) <= radius + 0.55) {
      ctx.damageHero?.(other, Math.round(dmg * 0.85), player, false);
      other.activeBuffs.chilled = Math.max(
        other.activeBuffs.chilled,
        SNEAKSWORTH_CONFIG.jingleDurationSec
      );
    }
  }
  return dmg;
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

export function castSneaksworthDaggers(
  player: PlayerState,
  lmbDmg: number,
  critChance: number,
  ctx: CombatContext
): void {
  player.cooldowns.lmb = SNEAKSWORTH_CONFIG.daggerCooldown;
  ctx.setPlayerAnimLock(player.id, 'cast_dagger', 0.28);
  ctx.emitSoundEvent({
    kind: 'attack',
    x: player.x,
    z: player.z,
    heroId: 'sneaksworth',
    playerId: player.id,
  });

  const fromStealth = (player.stealthTimer ?? 0) > 0;
  let dmg = Math.max(SNEAKSWORTH_CONFIG.daggerDamage, lmbDmg);
  let effectiveCrit = critChance;
  if (fromStealth) {
    const bonus =
      SNEAKSWORTH_CONFIG.backstabBonusMult +
      (hasSkill(player, 'sneaksworth_A4k') ? SNEAKSWORTH_CONFIG.backstabEtiquetteBonus : 0);
    dmg = Math.round(dmg * (1 + bonus));
    effectiveCrit += SNEAKSWORTH_CONFIG.stealthCritBonus;
    player.stealthTimer = 0;
    player.bootJingleBuildSec = 0;
  }

  const fwdX = Math.sin(player.aimAngle);
  const fwdZ = Math.cos(player.aimAngle);
  const range = SNEAKSWORTH_CONFIG.daggerRange;
  const halfArc = ((SNEAKSWORTH_CONFIG.daggerArcDeg * Math.PI) / 180) * 0.5;

  ctx.spawnVisualEffect(
    player.id,
    'dagger_slash',
    player.x + fwdX * 1.25,
    player.z + fwdZ * 1.25,
    player.aimAngle,
    range,
    fromStealth ? '#c084fc' : '#8b5cf6',
    0.24
  );

  let backstabTotal = 0;
  for (const en of ctx.enemies) {
    const dx = en.x - player.x;
    const dz = en.z - player.z;
    const d = Math.hypot(dx, dz);
    if (d > range + 0.45 * en.scale) continue;
    const dot = d > 0.01 ? (dx * fwdX + dz * fwdZ) / d : 1;
    if (Math.acos(Math.max(-1, Math.min(1, dot))) > halfArc) continue;
    const isCrit = Math.random() < effectiveCrit;
    const finalDmg = isCrit ? Math.round(dmg * 1.45) : dmg;
    ctx.damageEnemy(en, finalDmg, player, isCrit);
    if (fromStealth) backstabTotal += finalDmg;
  }

  for (const other of ctx.otherPlayers) {
    if (!canHeroDamageHero(player, other)) continue;
    const dx = other.x - player.x;
    const dz = other.z - player.z;
    const d = Math.hypot(dx, dz);
    if (d > range + 0.55) continue;
    const dot = d > 0.01 ? (dx * fwdX + dz * fwdZ) / d : 1;
    if (Math.acos(Math.max(-1, Math.min(1, dot))) > halfArc) continue;
    const isCrit = Math.random() < effectiveCrit;
    const finalDmg = isCrit ? Math.round(dmg * 1.35) : dmg;
    ctx.damageHero?.(other, finalDmg, player, isCrit);
    if (fromStealth) backstabTotal += finalDmg;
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

  if (fromStealth && backstabTotal > 0) {
    ctx.onSneaksworthBackstab?.(player.id, backstabTotal);
    ctx.pushFloatingEvent(player.x, player.z, 'BACKSTAB!', '#c084fc', 'crit');
  }
}

export function castSneaksworthShadowLunge(
  player: PlayerState,
  dmgMult: number,
  critChance: number,
  ctx: CombatContext
): void {
  player.cooldowns.q = Math.max(
    SNEAKSWORTH_CONFIG.lungeCooldown * 0.4,
    SNEAKSWORTH_CONFIG.lungeCooldown - skillMod(player, 'cdQ')
  );
  ctx.setPlayerAnimLock(player.id, 'cast_lunge', 0.36);
  ctx.emitSoundEvent({
    kind: 'ability_q',
    x: player.x,
    z: player.z,
    heroId: 'sneaksworth',
    playerId: player.id,
    voiceCategory: 'ability_q',
    priority: 'med',
  });

  const startX = player.x;
  const startZ = player.z;
  PlayerPhysics.performSweptDash(
    player,
    player.aimAngle,
    SNEAKSWORTH_CONFIG.lungeRange,
    (wx, wz, r) => ctx.isWalkable(wx, wz, r)
  );

  const midX = (startX + player.x) * 0.5;
  const midZ = (startZ + player.z) * 0.5;
  ctx.spawnVisualEffect(
    player.id,
    'shadow_lunge',
    midX,
    midZ,
    player.aimAngle,
    SNEAKSWORTH_CONFIG.lungeRange * 0.5,
    '#a855f7',
    0.34
  );

  const fromStealth = (player.stealthTimer ?? 0) > 0;
  let effectiveCrit = critChance;
  if (fromStealth) {
    effectiveCrit += SNEAKSWORTH_CONFIG.stealthCritBonus;
    player.stealthTimer = 0;
    player.bootJingleBuildSec = 0;
  }

  const scale = getSneaksworthScale(player, dmgMult);
  const backstabMult = fromStealth
    ? 1 +
      SNEAKSWORTH_CONFIG.backstabBonusMult +
      (hasSkill(player, 'sneaksworth_A4k') ? SNEAKSWORTH_CONFIG.backstabEtiquetteBonus : 0)
    : 1;
  const dmg = Math.round(
    (SNEAKSWORTH_CONFIG.lungeDamage + skillMod(player, 'lungeDamageFlat')) * scale * backstabMult
  );
  const hasGouge = hasSkill(player, 'sneaksworth_B4k');
  const segX = player.x - startX;
  const segZ = player.z - startZ;
  const segLenSq = Math.max(0.01, segX * segX + segZ * segZ);

  const distToSeg = (px: number, pz: number): number => {
    const t = Math.max(0, Math.min(1, ((px - startX) * segX + (pz - startZ) * segZ) / segLenSq));
    return Math.hypot(px - (startX + segX * t), pz - (startZ + segZ * t));
  };

  let backstabTotal = 0;
  let killedOnLunge = false;
  let hitSurvivingTarget = false;
  for (const en of ctx.enemies) {
    if (distToSeg(en.x, en.z) <= SNEAKSWORTH_CONFIG.lungeWidth + 0.45 * en.scale) {
      const hpBefore = en.hp;
      const isCrit = Math.random() < effectiveCrit;
      const finalDmg = isCrit ? Math.round(dmg * 1.4) : dmg;
      ctx.damageEnemy(en, finalDmg, player, isCrit);
      if (fromStealth) backstabTotal += finalDmg;
      if (hpBefore > 0 && en.hp <= 0) {
        killedOnLunge = true;
      } else {
        hitSurvivingTarget = true;
        applyMobChill(en, player, SNEAKSWORTH_CONFIG.lungeSlowSec);
        if (hasGouge) {
          ctx.applyArmorShredEnemy?.(
            en.id,
            SNEAKSWORTH_CONFIG.gougeArmorShredPct,
            SNEAKSWORTH_CONFIG.gougeArmorShredSec
          );
        }
      }
    }
  }

  for (const other of ctx.otherPlayers) {
    if (!canHeroDamageHero(player, other)) continue;
    if (distToSeg(other.x, other.z) <= SNEAKSWORTH_CONFIG.lungeWidth + 0.55) {
      const wasAlive = other.hp > 0 && other.respawnTimer <= 0;
      const isCrit = Math.random() < effectiveCrit;
      const finalDmg = isCrit ? Math.round(dmg * 1.35) : dmg;
      ctx.damageHero?.(other, finalDmg, player, isCrit);
      if (fromStealth) backstabTotal += finalDmg;
      if (wasAlive && (other.hp <= 0 || other.respawnTimer > 0)) {
        killedOnLunge = true;
      } else {
        hitSurvivingTarget = true;
        other.activeBuffs.chilled = Math.max(other.activeBuffs.chilled, SNEAKSWORTH_CONFIG.lungeSlowSec);
        if (hasGouge) {
          other.armorShredTimer = Math.max(other.armorShredTimer ?? 0, SNEAKSWORTH_CONFIG.gougeArmorShredSec);
          other.armorShredPct = Math.max(other.armorShredPct ?? 0, SNEAKSWORTH_CONFIG.gougeArmorShredPct);
        }
      }
    }
  }

  if (fromStealth && backstabTotal > 0) {
    ctx.onSneaksworthBackstab?.(player.id, backstabTotal);
    ctx.pushFloatingEvent(player.x, player.z, 'BACKSTAB!', '#c084fc', 'crit');
  }
  if (killedOnLunge) {
    shaveSneaksworthLungeCooldown(player);
  } else if (hitSurvivingTarget) {
    player.skillTimers = player.skillTimers ?? {};
    player.skillTimers.lungeTakedown = Math.max(
      player.skillTimers.lungeTakedown ?? 0,
      SNEAKSWORTH_CONFIG.lungeTakedownWindowSec
    );
  }

  for (const sp of ctx.spawners) {
    if (distToSeg(sp.x, sp.z) <= SNEAKSWORTH_CONFIG.lungeWidth + 0.9) {
      ctx.damageSpawner(sp, dmg, player);
    }
  }
  for (const ft of ctx.features || []) {
    if (distToSeg(ft.x, ft.z) <= SNEAKSWORTH_CONFIG.lungeWidth + ft.hitRadius) {
      ctx.damageFeature?.(ft.id, dmg, player);
    }
  }
  for (const b of ctx.banners || []) {
    if (b.hp <= 0 || b.owner === 'neutral' || b.owner === player.team) continue;
    if (distToSeg(b.x, b.z) <= SNEAKSWORTH_CONFIG.lungeWidth + 1.0) {
      ctx.damageBanner?.(b.tileId, dmg, player);
    }
  }
  if (
    ctx.objective &&
    ctx.objective.status === 'active' &&
    ctx.objective.hp > 0 &&
    distToSeg(ctx.objective.x, ctx.objective.z) <= SNEAKSWORTH_CONFIG.lungeWidth + 1.2
  ) {
    ctx.damageObjective?.(dmg, player);
  }
}

export function castSneaksworthSmokeAndSpurs(player: PlayerState, ctx: CombatContext): void {
  player.cooldowns.w = Math.max(
    SNEAKSWORTH_CONFIG.smokeCooldown * 0.4,
    SNEAKSWORTH_CONFIG.smokeCooldown - skillMod(player, 'cdW')
  );
  ctx.setPlayerAnimLock(player.id, 'cast_smoke', 0.34);
  ctx.emitSoundEvent({
    kind: 'ability_e',
    x: player.x,
    z: player.z,
    heroId: 'sneaksworth',
    playerId: player.id,
    voiceCategory: 'ability_e',
    priority: 'med',
  });

  const stealthDur =
    SNEAKSWORTH_CONFIG.smokeStealthSec +
    (hasSkill(player, 'sneaksworth_A2k') ? SNEAKSWORTH_CONFIG.oiledHingesStealthBonus : 0);
  player.stealthTimer = stealthDur;
  player.bootJingleBuildSec = 0;
  player.activeBuffs.speed = Math.max(player.activeBuffs.speed, SNEAKSWORTH_CONFIG.smokeSpeedSec);

  const pulseRadius = SNEAKSWORTH_CONFIG.smokePulseRadius;
  const chillSec = SNEAKSWORTH_CONFIG.smokeChillSec;
  ctx.interruptBossChanneling(player, player.x, player.z, pulseRadius);
  for (const en of ctx.enemies) {
    if (Math.hypot(en.x - player.x, en.z - player.z) <= pulseRadius + 0.45 * en.scale) {
      applyMobChill(en, player, chillSec);
      en.channeling = false;
    }
  }
  for (const other of ctx.otherPlayers) {
    if (!canHeroDamageHero(player, other)) continue;
    if (Math.hypot(other.x - player.x, other.z - player.z) <= pulseRadius + 0.55) {
      other.activeBuffs.chilled = Math.max(other.activeBuffs.chilled, chillSec);
    }
  }

  ctx.spawnVisualEffect(player.id, 'smoke_bomb', player.x, player.z, 0, pulseRadius, '#6d28d9', 0.55);
  ctx.pushFloatingEvent(player.x, player.z, 'SMOKE & SPURS! (Stealth)', '#c084fc', 'status');
}

export function castSneaksworthCurtainCall(
  player: PlayerState,
  input: PlayerInputState,
  dmgMult: number,
  critChance: number,
  ctx: CombatContext
): void {
  player.cooldowns.r = Math.max(
    SNEAKSWORTH_CONFIG.curtainCooldown * 0.4,
    SNEAKSWORTH_CONFIG.curtainCooldown - skillMod(player, 'cdR')
  );
  ctx.setPlayerAnimLock(player.id, 'cast_curtain', 0.55);
  ctx.emitSoundEvent({
    kind: 'ability_r',
    x: player.x,
    z: player.z,
    heroId: 'sneaksworth',
    playerId: player.id,
    voiceCategory: 'ability_r',
    priority: 'high',
  });

  const [tx, tz] = getClampedGroundTarget(
    player,
    input.aimWorldX,
    input.aimWorldZ,
    SNEAKSWORTH_CONFIG.curtainRange
  );
  if (ctx.isWalkable(tx, tz, 0.5)) {
    player.x = tx;
    player.z = tz;
  }
  const fromStealth = (player.stealthTimer ?? 0) > 0;
  let effectiveCrit = critChance;
  if (fromStealth) {
    effectiveCrit += SNEAKSWORTH_CONFIG.stealthCritBonus;
    player.stealthTimer = 0;
    player.bootJingleBuildSec = 0;
  }

  const radius = SNEAKSWORTH_CONFIG.curtainRadius + skillMod(player, 'curtainRadiusBonus');
  const scale = getSneaksworthScale(player, dmgMult);
  const backstabMult = fromStealth
    ? 1 +
      SNEAKSWORTH_CONFIG.backstabBonusMult +
      (hasSkill(player, 'sneaksworth_A4k') ? SNEAKSWORTH_CONFIG.backstabEtiquetteBonus : 0)
    : 1;
  const baseDmg = Math.round(SNEAKSWORTH_CONFIG.curtainDamage * scale * backstabMult);
  const grandFinale = hasSkill(player, 'sneaksworth_B6k');
  const stunSec = grandFinale ? SNEAKSWORTH_CONFIG.grandFinaleStunSec : SNEAKSWORTH_CONFIG.curtainStunSec;
  const execBonus =
    SNEAKSWORTH_CONFIG.curtainExecuteBonus +
    (grandFinale ? SNEAKSWORTH_CONFIG.grandFinaleExecuteBonus : 0);

  ctx.spawnVisualEffect(
    player.id,
    'curtain_call',
    player.x,
    player.z,
    0,
    radius,
    fromStealth ? '#c084fc' : '#a855f7',
    0.55
  );
  ctx.interruptBossChanneling(player, player.x, player.z, radius);

  let backstabTotal = 0;
  for (const en of ctx.enemies) {
    if (Math.hypot(en.x - player.x, en.z - player.z) <= radius + 0.45 * en.scale) {
      const enMaxHp = (en as { maxHp?: number }).maxHp;
      const lowHp = enMaxHp
        ? en.hp / Math.max(1, enMaxHp) <= SNEAKSWORTH_CONFIG.curtainExecuteThreshold
        : en.hp <= 120;
      const dmg = lowHp ? Math.round(baseDmg * (1 + execBonus)) : baseDmg;
      const isCrit = Math.random() < effectiveCrit;
      const finalDmg = isCrit ? Math.round(dmg * 1.35) : dmg;
      ctx.damageEnemy(en, finalDmg, player, isCrit);
      if (fromStealth) backstabTotal += finalDmg;
      en.state = 'stunned';
      en.stunTimer = Math.max(en.stunTimer, stunSec);
      en.channeling = false;
    }
  }

  for (const other of ctx.otherPlayers) {
    if (!canHeroDamageHero(player, other)) continue;
    if (Math.hypot(other.x - player.x, other.z - player.z) <= radius + 0.55) {
      const lowHp = other.hp / Math.max(1, other.maxHp) <= SNEAKSWORTH_CONFIG.curtainExecuteThreshold;
      const isCrit = lowHp || Math.random() < effectiveCrit;
      const dmg = Math.round((lowHp ? baseDmg * (1 + execBonus) : baseDmg) * 0.85);
      ctx.damageHero?.(other, dmg, player, isCrit);
      if (fromStealth) backstabTotal += dmg;
      other.rootTimer = Math.max(other.rootTimer ?? 0, stunSec * 0.8);
    }
  }

  if (fromStealth && backstabTotal > 0) {
    ctx.onSneaksworthBackstab?.(player.id, backstabTotal);
    ctx.pushFloatingEvent(player.x, player.z, 'BACKSTAB!', '#c084fc', 'crit');
  }

  for (const sp of ctx.spawners) {
    if (Math.hypot(sp.x - player.x, sp.z - player.z) <= radius + 0.9) {
      ctx.damageSpawner(sp, baseDmg, player);
    }
  }
  for (const ft of ctx.features || []) {
    if (Math.hypot(ft.x - player.x, ft.z - player.z) <= radius + ft.hitRadius) {
      ctx.damageFeature?.(ft.id, baseDmg, player);
    }
  }
  for (const b of ctx.banners || []) {
    if (b.hp <= 0 || b.owner === 'neutral' || b.owner === player.team) continue;
    if (Math.hypot(b.x - player.x, b.z - player.z) <= radius + 1.0) {
      ctx.damageBanner?.(b.tileId, baseDmg, player);
    }
  }
  if (
    ctx.objective &&
    ctx.objective.status === 'active' &&
    ctx.objective.hp > 0 &&
    Math.hypot(ctx.objective.x - player.x, ctx.objective.z - player.z) <= radius + 1.2
  ) {
    ctx.damageObjective?.(baseDmg, player);
  }

  ctx.pushFloatingEvent(player.x, player.z, 'CURTAIN CALL!', '#c084fc', 'status');
}

/**
 * Per-tick passive update for Sir Sneaksworth:
 * Tracks stealth timer & 40-lb Brass Boots comedic jingle defect when sprinting too long in stealth.
 */
export function tickSneaksworthPassive(
  player: PlayerState,
  dt: number,
  hooks: {
    onBootJingle?: (player: PlayerState) => void;
    ctx?: CombatContext;
  }
): void {
  if (player.heroClass !== 'sneaksworth' || player.respawnTimer > 0 || player.extracted) return;

  if ((player.bootJingleTimer ?? 0) > 0) {
    player.bootJingleTimer = Math.max(0, (player.bootJingleTimer ?? 0) - dt);
  }

  if ((player.stealthTimer ?? 0) > 0) {
    player.stealthTimer = Math.max(0, (player.stealthTimer ?? 0) - dt);
    const speed = Math.hypot(player.vx, player.vz);
    if (speed > 2.2) {
      player.bootJingleBuildSec = (player.bootJingleBuildSec ?? 0) + dt;
      const threshold =
        SNEAKSWORTH_CONFIG.jingleSprintThresholdSec +
        (hasSkill(player, 'sneaksworth_A2k') ? SNEAKSWORTH_CONFIG.oiledHingesThresholdBonus : 0);
      if (player.bootJingleBuildSec >= threshold) {
        // 40-lb Brass Boots JINGLE! Breaks stealth & reveals position
        player.stealthTimer = 0;
        player.bootJingleBuildSec = 0;
        player.bootJingleTimer = SNEAKSWORTH_CONFIG.jingleDurationSec;
        if (hooks.ctx) {
          applyWeaponizedJingle(player, hooks.ctx);
        }
        hooks.onBootJingle?.(player);
      }
    } else {
      player.bootJingleBuildSec = Math.max(0, (player.bootJingleBuildSec ?? 0) - dt * 0.6);
    }
  } else {
    player.bootJingleBuildSec = 0;
  }
}
