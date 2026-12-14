import { HERO_ROSTER, PlayerInputState, PlayerState } from '../../../../shared/protocol.js';
import type { CombatContext } from '../inputHandler.js';
import { hasSkill, skillMod } from '../../../../shared/skillTrees.js';
import { applyClampedKnockback } from '../playerPhysics.js';
import { canHeroDamageHero, isAlly } from '../teamRules.js';

export const BEDPANIA_CONFIG = {
  // Passive: Tonic Hiccups
  hasteBase: 0.12, // +12% cooldown haste
  auraRadius: 5.0,
  auraHealPerSec: 6.0,
  auraTickInterval: 0.5,
  hiccupMaxStacks: 3,
  hiccupDecaySec: 6.5,
  hiccupRootSec: 0.6,
  hiccupArmorPenalty: 0.12, // -12% armor
  hiccupArmorPenaltySec: 2.8, // punish window (~2.5-3s)

  // Keystone B2 (Lv 6): Contagious Hiccups
  contagiousRadius: 4.5,
  contagiousDamage: 75,
  contagiousStunSec: 0.85,

  // Keystone A2 (Lv 6): Triage Economy
  triageEconomyGold: 12,
  triageEconomyCdShave: 1.0,
  triageEconomyInternalCd: 3.0,

  // LMB: Leeches & Lint
  leechDamage: 32,
  leechRange: 10.5,
  leechCooldown: 0.56,
  leechSpeed: 21.0,
  leechTtl: 0.5, // 21.0 * 0.5 = 10.5 m exact range
  triageMarkSec: 4.0,
  triageMarkBaseBonus: 0.08, // +8% ally focus damage (+7% -> +15% with Clinical Precision)

  // Q: Poultice Splash
  poulticeDamage: 45,
  poulticeHeal: 65,
  poulticeRange: 9.5,
  poulticeRadius: 3.2,
  poulticeCooldown: 6.5,
  spicyArmorShredPct: 0.18,
  spicyArmorShredSec: 4.0,

  // W: Starchy Bandage Wrap
  bandageShieldHp: 90,
  bandageDurationSec: 4.0,
  bandageRange: 9.0,
  bandageRadius: 3.2,
  bandageCooldown: 9.0,
  doubleDosageShieldMult: 1.55, // 90 -> 140 HP
  doubleDosageDurationSec: 5.0,

  // E: Bedside Manner
  bedsideDamage: 55,
  bedsideRange: 4.2,
  bedsideArcDeg: 110,
  bedsideKnockback: 3.5,
  bedsideSlowSec: 2.0,
  bedsideCooldown: 10.0,
  doctorsOrdersStunSec: 1.2,
  doctorsOrdersHasteSec: 2.0,

  // R: Emergency Ward
  wardRange: 8.5,
  wardRadius: 6.0,
  wardDurationSec: 4.5,
  wardHealPerSec: 35,
  wardImmortalSec: 1.5,
  wardTickInterval: 0.5,
  wardCooldown: 48.0,
} as const;

export interface BedpaniaRuntimeState {
  auraTickTimer: number;
  triageEconomyCd: number;
  hiccupPendingReset: boolean;
}

export function createBedpaniaRuntimeState(): BedpaniaRuntimeState {
  return {
    auraTickTimer: BEDPANIA_CONFIG.auraTickInterval,
    triageEconomyCd: 0,
    hiccupPendingReset: false,
  };
}

export function resetBedpaniaState(
  player: PlayerState,
  runtime?: BedpaniaRuntimeState
): void {
  player.hiccupStacks = 0;
  player.hiccupDecayTimer = 0;
  player.hiccupVulnerableTimer = 0;
  player.rootTimer = 0;
  player.wardImmortalTimer = 0;
  if (runtime) {
    runtime.auraTickTimer = BEDPANIA_CONFIG.auraTickInterval;
    runtime.triageEconomyCd = 0;
    runtime.hiccupPendingReset = false;
  }
}

export function computeBedpaniaHaste(player: PlayerState): number {
  if (player.heroClass !== 'bedpania') return 0;
  return BEDPANIA_CONFIG.hasteBase + skillMod(player, 'hasteBonus');
}

/**
 * Computes Emergency Ward (R) healing rate per second, scaling gently with hero level.
 * Stage 3 GameRoom hook passes (owner.level, owner.upgrades.damageTier).
 */
export function computeEmergencyWardHealRate(level: number, _damageTier = 0): number {
  return BEDPANIA_CONFIG.wardHealPerSec * (1 + 0.06 * Math.max(0, level - 1));
}

export function computeBedpaniaBandageShield(player: PlayerState): {
  shieldHp: number;
  durationSec: number;
} {
  const doubleDosage = hasSkill(player, 'bedpania_A2k');
  const shieldHp = doubleDosage
    ? Math.round(BEDPANIA_CONFIG.bandageShieldHp * BEDPANIA_CONFIG.doubleDosageShieldMult)
    : BEDPANIA_CONFIG.bandageShieldHp;
  const durationSec = doubleDosage
    ? BEDPANIA_CONFIG.doubleDosageDurationSec
    : BEDPANIA_CONFIG.bandageDurationSec;
  return { shieldHp, durationSec };
}

export function applyAbsorbShield(
  target: PlayerState,
  shieldHp: number,
  durationSec: number
): void {
  if (shieldHp <= 0 || durationSec <= 0) return;
  const nextHp = Math.max(target.shieldHp ?? 0, shieldHp);
  target.shieldHp = nextHp;
  target.shieldMaxHp = Math.max(target.shieldMaxHp ?? 0, nextHp);
  target.shieldTimer = Math.max(target.shieldTimer ?? 0, durationSec);
}

/**
 * Cleanses active combat debuffs from a hero (Starchy Bandage Wrap).
 * Returns the number of distinct debuff categories removed.
 */
export function cleanseHeroDebuffs(target: PlayerState): number {
  let cleared = 0;
  if (target.activeBuffs.chilled > 0) {
    target.activeBuffs.chilled = 0;
    cleared++;
  }
  if (target.activeBuffs.burning > 0 || (target.selfBurnStacks ?? 0) > 0) {
    target.activeBuffs.burning = 0;
    target.selfBurnStacks = 0;
    target.selfBurnTimer = 0;
    cleared++;
  }
  if ((target.rootTimer ?? 0) > 0) {
    target.rootTimer = 0;
    cleared++;
  }
  if ((target.hiccupVulnerableTimer ?? 0) > 0) {
    target.hiccupVulnerableTimer = 0;
    cleared++;
  }
  if ((target.armorShredTimer ?? 0) > 0) {
    target.armorShredTimer = 0;
    target.armorShredPct = 0;
    cleared++;
  }
  if ((target.selfChillTimer ?? 0) > 0) {
    target.selfChillTimer = 0;
    cleared++;
  }
  return cleared;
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

function getBedpaniaAbilityDamageScale(player: PlayerState, dmgMult: number): number {
  const upgradeRatio = Math.max(1, player.attackDamage / BEDPANIA_CONFIG.leechDamage);
  return upgradeRatio * dmgMult;
}

function triggerTriageEconomyIfEligible(
  caster: PlayerState,
  beneficiary: PlayerState,
  ctx: CombatContext,
  outcome: { healed?: number; cleansed?: number; shieldedDamaged?: boolean }
): void {
  if (!hasSkill(caster, 'bedpania_A4k')) return;
  if (beneficiary.id === caster.id) return;
  const healed = outcome.healed ?? 0;
  const cleansed = outcome.cleansed ?? 0;
  const shieldedDamaged = Boolean(outcome.shieldedDamaged && beneficiary.hp < beneficiary.maxHp * 0.99);
  if (healed <= 0 && cleansed <= 0 && !shieldedDamaged) return;
  ctx.onBedpaniaTriageEconomy?.(caster);
}

/**
 * Adds 1 Tonic Hiccups stack on Q/W/E/R cast.
 * Upon reaching 3 stacks, triggers the 0.6s self-root + 2.8s -12% armor punish window,
 * plus the 4.5m Contagious Hiccups interrupt shockwave if Keystone B2 is unlocked.
 */
export function recordBedpaniaHiccupCast(
  player: PlayerState,
  dmgMult: number,
  critChance: number,
  ctx: CombatContext
): boolean {
  if (player.heroClass !== 'bedpania') return false;

  const current = player.hiccupStacks ?? 0;
  // If already mid-hiccup root, do not double-trigger on the exact same root frame
  const baseStacks = current >= BEDPANIA_CONFIG.hiccupMaxStacks ? 0 : current;
  const next = Math.min(BEDPANIA_CONFIG.hiccupMaxStacks, baseStacks + 1);
  player.hiccupStacks = next;
  player.hiccupDecayTimer = BEDPANIA_CONFIG.hiccupDecaySec;

  if (next < BEDPANIA_CONFIG.hiccupMaxStacks) {
    return false;
  }

  // Trigger 3-stack Tonic Hiccups!
  player.rootTimer = Math.max(player.rootTimer ?? 0, BEDPANIA_CONFIG.hiccupRootSec);
  player.hiccupVulnerableTimer = Math.max(
    player.hiccupVulnerableTimer ?? 0,
    BEDPANIA_CONFIG.hiccupArmorPenaltySec
  );
  player.vx = 0;
  player.vz = 0;
  ctx.setPlayerAnimLock(player.id, 'tonic_hiccup', BEDPANIA_CONFIG.hiccupRootSec);
  ctx.emitSoundEvent({
    kind: 'tonic_hiccup',
    x: player.x,
    z: player.z,
    heroId: 'bedpania',
    playerId: player.id,
    priority: 'med',
  });
  ctx.onBedpaniaHiccup?.(player.id);

  const hasContagious = hasSkill(player, 'bedpania_B4k');
  if (hasContagious) {
    const radius = BEDPANIA_CONFIG.contagiousRadius;
    const scale = getBedpaniaAbilityDamageScale(player, dmgMult);
    const waveDmg = Math.round(BEDPANIA_CONFIG.contagiousDamage * scale);

    ctx.spawnVisualEffect(
      player.id,
      'hiccup_shockwave',
      player.x,
      player.z,
      0,
      radius,
      '#2dd4bf',
      0.45
    );
    ctx.interruptBossChanneling(player, player.x, player.z, radius);

    for (const en of ctx.enemies) {
      if (Math.hypot(en.x - player.x, en.z - player.z) <= radius + 0.45 * en.scale) {
        const isCrit = Math.random() < critChance;
        ctx.damageEnemy(en, isCrit ? Math.round(waveDmg * 1.4) : waveDmg, player, isCrit);
        en.state = 'stunned';
        en.stunTimer = Math.max(en.stunTimer, BEDPANIA_CONFIG.contagiousStunSec);
        en.channeling = false;
      }
    }
    for (const sp of ctx.spawners) {
      if (Math.hypot(sp.x - player.x, sp.z - player.z) <= radius + 0.9) {
        ctx.damageSpawner(sp, waveDmg, player);
      }
    }
    for (const other of ctx.otherPlayers) {
      if (!canHeroDamageHero(player, other)) continue;
      if (Math.hypot(other.x - player.x, other.z - player.z) <= radius + 0.5) {
        ctx.damageHero?.(other, Math.round(waveDmg * 0.85), player, false);
        other.activeBuffs.chilled = Math.max(other.activeBuffs.chilled, 1.2);
      }
    }
    for (const b of ctx.banners || []) {
      if (b.hp <= 0 || b.owner === 'neutral' || b.owner === player.team) continue;
      if (Math.hypot(b.x - player.x, b.z - player.z) <= radius + 1.0) {
        ctx.damageBanner?.(b.tileId, waveDmg, player);
      }
    }
    if (
      ctx.objective &&
      ctx.objective.status === 'active' &&
      ctx.objective.hp > 0 &&
      Math.hypot(ctx.objective.x - player.x, ctx.objective.z - player.z) <= radius + 1.2
    ) {
      ctx.damageObjective?.(waveDmg, player);
    }

    ctx.pushFloatingEvent(
      player.x,
      player.z,
      'CONTAGIOUS HICCUP! (4.5m Shockwave)',
      '#2dd4bf',
      'status'
    );
  } else {
    ctx.spawnVisualEffect(
      player.id,
      'hiccup_shockwave',
      player.x,
      player.z,
      0,
      1.6,
      '#99f6e4',
      0.35
    );
    ctx.pushFloatingEvent(
      player.x,
      player.z,
      '*HIC!* (Rooted 0.6s • −12% Armor)',
      '#fbbf24',
      'status'
    );
  }

  return true;
}

export function castBedpaniaLeechesAndLint(
  player: PlayerState,
  lmbDmg: number,
  ctx: CombatContext
): void {
  player.cooldowns.lmb = BEDPANIA_CONFIG.leechCooldown;
  ctx.setPlayerAnimLock(player.id, 'cast_leech', 0.28);
  ctx.emitSoundEvent({
    kind: 'attack',
    x: player.x,
    z: player.z,
    heroId: 'bedpania',
    playerId: player.id,
  });

  const speed = BEDPANIA_CONFIG.leechSpeed;
  ctx.spawnProjectile({
    ownerId: player.id,
    kind: 'leech_bolt',
    x: player.x + Math.sin(player.aimAngle) * 0.85,
    z: player.z + Math.cos(player.aimAngle) * 0.85,
    vx: Math.sin(player.aimAngle) * speed,
    vz: Math.cos(player.aimAngle) * speed,
    aimAngle: player.aimAngle,
    radius: 0.38,
    ttl: BEDPANIA_CONFIG.leechTtl,
    color: '#2dd4bf',
    damage: Math.max(BEDPANIA_CONFIG.leechDamage, lmbDmg),
    knockback: 0.2,
    pierceLeft: 1,
  });
}

export function castBedpaniaPoulticeSplash(
  player: PlayerState,
  input: PlayerInputState,
  dmgMult: number,
  critChance: number,
  ctx: CombatContext
): void {
  player.cooldowns.q = Math.max(
    BEDPANIA_CONFIG.poulticeCooldown * 0.4,
    BEDPANIA_CONFIG.poulticeCooldown - skillMod(player, 'cdQ')
  );
  ctx.setPlayerAnimLock(player.id, 'cast_poultice', 0.4);
  ctx.emitSoundEvent({
    kind: 'ability_q',
    x: player.x,
    z: player.z,
    heroId: 'bedpania',
    playerId: player.id,
    voiceCategory: 'ability_q',
    priority: 'med',
  });

  const [tx, tz] = getClampedGroundTarget(
    player,
    input.aimWorldX,
    input.aimWorldZ,
    BEDPANIA_CONFIG.poulticeRange
  );
  const radius = BEDPANIA_CONFIG.poulticeRadius;
  const scale = getBedpaniaAbilityDamageScale(player, dmgMult);
  const dmg = Math.round(BEDPANIA_CONFIG.poulticeDamage * scale);
  const healAmt = Math.round(
    (BEDPANIA_CONFIG.poulticeHeal + skillMod(player, 'poulticeHealFlat')) *
      Math.max(1, player.attackDamage / BEDPANIA_CONFIG.leechDamage)
  );
  const spicy = hasSkill(player, 'bedpania_B2k');

  const jarAngle = Math.atan2(tx - player.x, tz - player.z);
  const jarDist = Math.hypot(tx - player.x, tz - player.z);
  ctx.spawnVisualEffect(
    player.id,
    'poultice_jar',
    tx,
    tz,
    jarAngle,
    jarDist,
    spicy ? '#fb923c' : '#34d399',
    0.34
  );
  ctx.spawnVisualEffect(
    player.id,
    'poultice_splash',
    tx,
    tz,
    0,
    radius,
    spicy ? '#fb923c' : '#34d399',
    0.5
  );

  // Heal allies (including Bedpania if standing in the splash)
  const candidates: PlayerState[] = [player, ...Array.from(ctx.otherPlayers)];
  for (const ally of candidates) {
    if (!isAlly(player, ally) || ally.respawnTimer > 0 || ally.extracted || ally.isPlacingTile) {
      continue;
    }
    if (Math.hypot(ally.x - tx, ally.z - tz) <= radius + 0.55) {
      const before = ally.hp;
      ally.hp = Math.min(ally.maxHp, ally.hp + healAmt);
      const actual = Math.round(ally.hp - before);
      if (actual > 0) {
        ctx.onBedpaniaAllyHeal?.(player, ally, actual);
        ctx.pushFloatingEvent(ally.x, ally.z, `+${actual}`, '#4ade80', 'heal');
        triggerTriageEconomyIfEligible(player, ally, ctx, { healed: actual });
      }
    }
  }

  // Damage enemies + optional Spicy Poultice armor shred
  for (const en of ctx.enemies) {
    if (Math.hypot(en.x - tx, en.z - tz) <= radius + 0.45 * en.scale) {
      const isCrit = Math.random() < critChance;
      ctx.damageEnemy(en, isCrit ? Math.round(dmg * 1.4) : dmg, player, isCrit);
      if (spicy) {
        ctx.applyArmorShredEnemy?.(
          en.id,
          BEDPANIA_CONFIG.spicyArmorShredPct,
          BEDPANIA_CONFIG.spicyArmorShredSec
        );
      }
    }
  }

  for (const sp of ctx.spawners) {
    if (Math.hypot(sp.x - tx, sp.z - tz) <= radius + 0.9) {
      ctx.damageSpawner(sp, dmg, player);
    }
  }

  for (const ft of ctx.features || []) {
    if (Math.hypot(ft.x - tx, ft.z - tz) <= radius + ft.hitRadius) {
      ctx.damageFeature?.(ft.id, dmg, player);
    }
  }

  for (const other of ctx.otherPlayers) {
    if (!canHeroDamageHero(player, other)) continue;
    if (Math.hypot(other.x - tx, other.z - tz) <= radius + 0.55) {
      const isCrit = Math.random() < critChance;
      ctx.damageHero?.(other, isCrit ? Math.round(dmg * 1.35) : dmg, player, isCrit);
      if (spicy) {
        other.armorShredTimer = Math.max(
          other.armorShredTimer ?? 0,
          BEDPANIA_CONFIG.spicyArmorShredSec
        );
        other.armorShredPct = Math.max(
          other.armorShredPct ?? 0,
          BEDPANIA_CONFIG.spicyArmorShredPct
        );
      }
    }
  }

  for (const b of ctx.banners || []) {
    if (b.hp <= 0 || b.owner === 'neutral' || b.owner === player.team) continue;
    if (Math.hypot(b.x - tx, b.z - tz) <= radius + 1.0) {
      ctx.damageBanner?.(b.tileId, dmg, player);
    }
  }

  if (
    ctx.objective &&
    ctx.objective.status === 'active' &&
    ctx.objective.hp > 0 &&
    Math.hypot(ctx.objective.x - tx, ctx.objective.z - tz) <= radius + 1.2
  ) {
    ctx.damageObjective?.(dmg, player);
  }

  recordBedpaniaHiccupCast(player, dmgMult, critChance, ctx);
}

export function castBedpaniaStarchyBandageWrap(
  player: PlayerState,
  input: PlayerInputState,
  dmgMult: number,
  critChance: number,
  ctx: CombatContext
): { wrappedCount: number; cleansedCount: number; shieldHp: number } {
  player.cooldowns.w = Math.max(
    BEDPANIA_CONFIG.bandageCooldown * 0.4,
    BEDPANIA_CONFIG.bandageCooldown - skillMod(player, 'cdW')
  );
  ctx.setPlayerAnimLock(player.id, 'cast_bandage', 0.38);
  ctx.emitSoundEvent({
    kind: 'ability_w',
    x: player.x,
    z: player.z,
    heroId: 'bedpania',
    playerId: player.id,
    priority: 'med',
  });

  const [tx, tz] = getClampedGroundTarget(
    player,
    input.aimWorldX,
    input.aimWorldZ,
    BEDPANIA_CONFIG.bandageRange
  );
  const radius = BEDPANIA_CONFIG.bandageRadius;
  const { shieldHp, durationSec } = computeBedpaniaBandageShield(player);

  const allAllies = [player, ...Array.from(ctx.otherPlayers)].filter(
    (ally) => isAlly(player, ally) && ally.respawnTimer <= 0 && !ally.extracted && !ally.isPlacingTile
  );

  // Wrap every ally within 3.2m of target point; if nobody is in that target circle, wrap self!
  let targets = allAllies.filter((a) => Math.hypot(a.x - tx, a.z - tz) <= radius + 0.55);
  let fxX = tx;
  let fxZ = tz;
  if (targets.length === 0) {
    targets = [player];
    fxX = player.x;
    fxZ = player.z;
  }

  ctx.spawnVisualEffect(
    player.id,
    'bandage_wrap',
    fxX,
    fxZ,
    0,
    radius,
    '#e2f8f5',
    0.55
  );

  let cleansedCount = 0;
  for (const ally of targets) {
    const wasHurt = ally.hp < ally.maxHp * 0.99;
    applyAbsorbShield(ally, shieldHp, durationSec);
    const cleared = cleanseHeroDebuffs(ally);
    cleansedCount += cleared;
    ctx.pushFloatingEvent(
      ally.x,
      ally.z,
      cleared > 0 ? `+${shieldHp} SHIELD • CLEANSED!` : `+${shieldHp} BANDAGE SHIELD`,
      '#99f6e4',
      'status'
    );
    if (wasHurt || cleared > 0) {
      triggerTriageEconomyIfEligible(player, ally, ctx, {
        cleansed: cleared,
        shieldedDamaged: wasHurt,
      });
    }
  }

  recordBedpaniaHiccupCast(player, dmgMult, critChance, ctx);
  return { wrappedCount: targets.length, cleansedCount, shieldHp };
}

export function castBedpaniaBedsideManner(
  player: PlayerState,
  dmgMult: number,
  critChance: number,
  ctx: CombatContext
): void {
  player.cooldowns.e = Math.max(
    BEDPANIA_CONFIG.bedsideCooldown * 0.4,
    BEDPANIA_CONFIG.bedsideCooldown - skillMod(player, 'cdE')
  );
  ctx.setPlayerAnimLock(player.id, 'cast_bedside', 0.42);
  ctx.emitSoundEvent({
    kind: 'ability_e',
    x: player.x,
    z: player.z,
    heroId: 'bedpania',
    playerId: player.id,
    voiceCategory: 'ability_e',
    priority: 'med',
  });

  const range = BEDPANIA_CONFIG.bedsideRange;
  const arcDeg = BEDPANIA_CONFIG.bedsideArcDeg + skillMod(player, 'bedsideArcBonus');
  const halfArcRad = ((arcDeg * Math.PI) / 180) * 0.5;
  const scale = getBedpaniaAbilityDamageScale(player, dmgMult);
  const dmg = Math.round(
    (BEDPANIA_CONFIG.bedsideDamage + skillMod(player, 'bedsideDamageFlat')) * scale
  );
  const kbDist = BEDPANIA_CONFIG.bedsideKnockback;
  const doctorsOrders = hasSkill(player, 'bedpania_B6k');

  const fwdX = Math.sin(player.aimAngle);
  const fwdZ = Math.cos(player.aimAngle);
  ctx.spawnVisualEffect(
    player.id,
    'bedside_swat',
    player.x + fwdX * 1.4,
    player.z + fwdZ * 1.4,
    player.aimAngle,
    range,
    '#14b8a6',
    0.34
  );

  let hitAny = false;
  for (const en of ctx.enemies) {
    const dx = en.x - player.x;
    const dz = en.z - player.z;
    const d = Math.hypot(dx, dz);
    if (d > range + 0.45 * en.scale) continue;
    const dot = d > 0.01 ? (dx * fwdX + dz * fwdZ) / d : 1;
    const ang = Math.acos(Math.max(-1, Math.min(1, dot)));
    if (ang > halfArcRad) continue;

    hitAny = true;
    const isCrit = Math.random() < critChance;
    ctx.damageEnemy(en, isCrit ? Math.round(dmg * 1.4) : dmg, player, isCrit);

    // 30% slow for 2s
    en.slowTimer = Math.max(en.slowTimer, BEDPANIA_CONFIG.bedsideSlowSec);
    en.slowed = true;

    // 3.5m walkable knockback away from Bedpania (interrupts enemy channels/windups)
    const dirX = d > 0.01 ? dx / d : fwdX;
    const dirZ = d > 0.01 ? dz / d : fwdZ;
    applyClampedKnockback(en, dirX, dirZ, kbDist, 0.45, ctx.isWalkable);

    if (doctorsOrders) {
      en.state = 'stunned';
      en.stunTimer = Math.max(en.stunTimer, BEDPANIA_CONFIG.doctorsOrdersStunSec);
      en.channeling = false;
    } else if (en.channeling) {
      en.channeling = false;
    }
  }

  for (const other of ctx.otherPlayers) {
    if (!canHeroDamageHero(player, other)) continue;
    const dx = other.x - player.x;
    const dz = other.z - player.z;
    const d = Math.hypot(dx, dz);
    if (d > range + 0.55) continue;
    const dot = d > 0.01 ? (dx * fwdX + dz * fwdZ) / d : 1;
    const ang = Math.acos(Math.max(-1, Math.min(1, dot)));
    if (ang > halfArcRad) continue;

    hitAny = true;
    ctx.damageHero?.(other, Math.round(dmg * 0.85), player, false);
    other.activeBuffs.chilled = Math.max(other.activeBuffs.chilled, BEDPANIA_CONFIG.bedsideSlowSec);
    if (doctorsOrders) {
      other.rootTimer = Math.max(other.rootTimer ?? 0, BEDPANIA_CONFIG.doctorsOrdersStunSec);
    }

    const dirX = d > 0.01 ? dx / d : fwdX;
    const dirZ = d > 0.01 ? dz / d : fwdZ;
    const otherRadius = (HERO_ROSTER[other.heroClass] || HERO_ROSTER.garrik).collisionRadius || 0.55;
    applyClampedKnockback(other, dirX, dirZ, kbDist, otherRadius, ctx.isWalkable);
  }

  for (const sp of ctx.spawners) {
    const dx = sp.x - player.x;
    const dz = sp.z - player.z;
    const d = Math.hypot(dx, dz);
    if (d <= range + 0.9) {
      const dot = d > 0.01 ? (dx * fwdX + dz * fwdZ) / d : 1;
      if (Math.acos(Math.max(-1, Math.min(1, dot))) <= halfArcRad) {
        ctx.damageSpawner(sp, dmg, player);
      }
    }
  }

  for (const ft of ctx.features || []) {
    const dx = ft.x - player.x;
    const dz = ft.z - player.z;
    const d = Math.hypot(dx, dz);
    if (d <= range + ft.hitRadius) {
      const dot = d > 0.01 ? (dx * fwdX + dz * fwdZ) / d : 1;
      if (Math.acos(Math.max(-1, Math.min(1, dot))) <= halfArcRad) {
        ctx.damageFeature?.(ft.id, dmg, player);
      }
    }
  }

  if (doctorsOrders && hitAny) {
    player.activeBuffs.speed = Math.max(
      player.activeBuffs.speed,
      BEDPANIA_CONFIG.doctorsOrdersHasteSec
    );
    ctx.pushFloatingEvent(player.x, player.z, "DOCTOR'S ORDERS! (Stun + Haste)", '#2dd4bf', 'status');
  }

  ctx.interruptBossChanneling(player, player.x + fwdX * 1.8, player.z + fwdZ * 1.8, range);
  recordBedpaniaHiccupCast(player, dmgMult, critChance, ctx);
}

export function castBedpaniaEmergencyWard(
  player: PlayerState,
  input: PlayerInputState,
  dmgMult: number,
  critChance: number,
  ctx: CombatContext
): void {
  player.cooldowns.r = Math.max(
    BEDPANIA_CONFIG.wardCooldown * 0.4,
    BEDPANIA_CONFIG.wardCooldown - skillMod(player, 'cdR')
  );
  ctx.setPlayerAnimLock(player.id, 'cast_ward', 0.56);
  ctx.emitSoundEvent({
    kind: 'ability_r',
    x: player.x,
    z: player.z,
    heroId: 'bedpania',
    playerId: player.id,
    voiceCategory: 'ability_r',
    priority: 'high',
  });

  const [tx, tz] = getClampedGroundTarget(
    player,
    input.aimWorldX,
    input.aimWorldZ,
    BEDPANIA_CONFIG.wardRange
  );
  const duration = BEDPANIA_CONFIG.wardDurationSec + skillMod(player, 'wardDurationBonus');

  ctx.spawnTelegraph({
    ownerId: player.id,
    kind: 'emergency_ward',
    x: tx,
    z: tz,
    radius: BEDPANIA_CONFIG.wardRadius,
    ttl: duration,
    color: '#2dd4bf',
  });

  // Immediately grant the 1.5s death-prevention floor to allies already standing inside the ward!
  const allAllies = [player, ...Array.from(ctx.otherPlayers)];
  for (const ally of allAllies) {
    if (!isAlly(player, ally) || ally.respawnTimer > 0 || ally.extracted || ally.isPlacingTile) {
      continue;
    }
    if (Math.hypot(ally.x - tx, ally.z - tz) <= BEDPANIA_CONFIG.wardRadius) {
      ally.wardImmortalTimer = Math.max(ally.wardImmortalTimer ?? 0, 0.6);
    }
  }

  // Keystone A3 (Lv 9): Miracle Elixir — resets Q & W cooldowns immediately
  if (hasSkill(player, 'bedpania_A6k')) {
    player.cooldowns.q = 0;
    player.cooldowns.w = 0;
    ctx.pushFloatingEvent(player.x, player.z, 'MIRACLE ELIXIR! (Q & W Reset)', '#fde047', 'status');
  }

  ctx.pushFloatingEvent(tx, tz, 'EMERGENCY WARD! (1.5s Death-Prevention)', '#2dd4bf', 'heal');
  recordBedpaniaHiccupCast(player, dmgMult, critChance, ctx);
}

/**
 * Authoritative per-tick passive update for Sister Bedpania:
 * - 5m healing aura (+6 HP/s, scaling with Bedside Tea)
 * - Tonic Hiccups stack decay & post-root stack clear
 * - Triage Economy internal cooldown tick
 */
export function tickBedpaniaPassive(
  player: PlayerState,
  runtime: BedpaniaRuntimeState,
  allPlayers: Iterable<PlayerState>,
  dt: number,
  callbacks: {
    onAuraHeal?: (caster: PlayerState, target: PlayerState, amount: number) => void;
  }
): void {
  if (player.heroClass !== 'bedpania') return;
  if (player.respawnTimer > 0 || player.extracted || player.isPlacingTile) return;

  runtime.triageEconomyCd = Math.max(0, runtime.triageEconomyCd - dt);

  // Hiccup stack lifecycle: keep 3 pips lit during the 0.6s root, then clear to 0 cleanly
  const stacks = player.hiccupStacks ?? 0;
  if (stacks >= BEDPANIA_CONFIG.hiccupMaxStacks) {
    if ((player.rootTimer ?? 0) > 0) {
      runtime.hiccupPendingReset = true;
    } else if (runtime.hiccupPendingReset) {
      player.hiccupStacks = 0;
      player.hiccupDecayTimer = 0;
      runtime.hiccupPendingReset = false;
    }
  } else if (stacks > 0) {
    const nextDecay = Math.max(0, (player.hiccupDecayTimer ?? 0) - dt);
    player.hiccupDecayTimer = nextDecay;
    if (nextDecay <= 0) {
      player.hiccupStacks = 0;
    }
  }

  // 5m Healing Aura (+6 HP/s -> +3 HP every 0.5s)
  runtime.auraTickTimer -= dt;
  if (runtime.auraTickTimer <= 0) {
    runtime.auraTickTimer += BEDPANIA_CONFIG.auraTickInterval;
    const auraRadius = BEDPANIA_CONFIG.auraRadius + skillMod(player, 'auraRadiusBonus');
    const healPerTick =
      (BEDPANIA_CONFIG.auraHealPerSec + skillMod(player, 'auraHealBonus')) *
      BEDPANIA_CONFIG.auraTickInterval;

    for (const ally of allPlayers) {
      if (!isAlly(player, ally) || ally.respawnTimer > 0 || ally.extracted || ally.isPlacingTile) {
        continue;
      }
      if (ally.hp >= ally.maxHp) continue;
      if (Math.hypot(ally.x - player.x, ally.z - player.z) <= auraRadius) {
        const before = ally.hp;
        ally.hp = Math.min(ally.maxHp, ally.hp + healPerTick);
        const actual = ally.hp - before;
        if (actual > 0.05) {
          callbacks.onAuraHeal?.(player, ally, actual);
        }
      }
    }
  }
}
