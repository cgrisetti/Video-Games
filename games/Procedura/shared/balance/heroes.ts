/**
 * Hero stats, progression, respawns, threat and duo sharing.
 * Owned by Wave 4 Track B. Values here are the pre-Wave-4 live values (Phase 0 moves, never retunes).
 */

/** Hero half of the former COMBAT_PACING block (the barrel re-merges it as COMBAT_PACING). */
export const HERO_PACING = {
  /**
   * Base Hero movement speed multiplier. Was 0.82 (18% slower); cut a further 17% (0.82 x 0.83)
   * so movement feels deliberate and weighty. Heroes stay faster than the quickest mob (goblin).
   */
  heroMoveSpeedMult: 0.68,
  /** Base Hero HP multiplier (+15% durability so skirmishes last ~6-10s) */
  heroBaseHpMult: 1.15,
  /** Base Hero LMB cooldown multiplier (~20% slower attack cadence) */
  heroLmbCooldownMult: 1.25,
} as const;

/** Barney (garrik) bare-chest armor at 0 nearby enemies (moved from shared/heroData.ts). */
export const BARNEY_BASE_ARMOR = -0.1;

/** Aggro you can pass between teammates */
export const THREAT_CONFIG = {
  /** Threat per point of damage dealt to a mob */
  heroThreatMult: {
    garrik: 1.6,
    vaelen: 1.0,
    lyra: 1.0,
    mirella: 1.0,
    bedpania: 0.9,
    sneaksworth: 0.9,
    barnaby: 0.95,
    reginald: 1.5,
  } as Record<string, number>,
  decayPerSec: 0.15,
  /** A new hero must beat the current target's threat by this factor to steal aggro */
  switchFactor: 1.25,
  /** Heroes farther than this lose all threat on a mob */
  dropDistance: 16,
} as const;

/** Buddy Aura: sticking together makes mobs hurt less */
export const BUDDY_AURA_CONFIG = {
  radius: 14,
  mobDamageMult: 0.85,
} as const;

/** Farm sharing: a kill counts as a duo kill when an ally is near or helped recently */
export const FARM_SHARE_CONFIG = {
  radius: 18,
  assistWindowSec: 5,
  duoXpShare: 0.85,
  duoGoldShare: 0.75,
  /** Hero takedown XP = base + perVictimLevel x victim level */
  heroKillXpBase: 45,
  heroKillXpPerLevel: 12,
  tilePlacementXp: 30,
} as const;

/**
 * XP needed to go from level n to n+1 (index 0 = Lv1 -> Lv2). Cap is level 10.
 * Cumulative: Lv2 110, Lv3 270, Lv4 490, Lv5 780, Lv6 1140, Lv7 1570, Lv8 2283, Lv9 3110, Lv10 4079.
 * Lv7->10 steps are steeper (+43% / +43% / +43% vs the old 500 / 580 / 680) so passive PvE farmers cap near Lv 7-8
 * and only strong objective + takedown play reaches Lv 10 late in Act 3.
 */
export const XP_TO_NEXT_LEVEL: readonly number[] = [110, 160, 220, 290, 360, 430, 713, 827, 969];
export const MAX_HERO_LEVEL = XP_TO_NEXT_LEVEL.length + 1;

export const LEVEL_SCALING_CONFIG = {
  /** Max HP gained per level (CR section 2) */
  hpPerLevel: 18,
  /** Flat base-damage gained per level (CR section 2): attackDamage = (baseDamage + damagePerLevel x (lvl-1)) x upgrades */
  damagePerLevel: 4,
  /** Ultimate [R] unlocks at this level for every hero */
  ultimateUnlockLevel: 4,
  /** Territory drip per owned tile every DRIP_INTERVAL_SEC */
  dripXpPerTile: 1,
  dripGoldPerTile: 3,
} as const;

/** Respawn = act base + perLevel x level, capped */
export const RESPAWN_CONFIG = {
  act1Base: 10,
  act2Base: 14,
  act3Base: 22,
  perLevel: 0.8,
  maxSec: 30,
} as const;

export function xpToNextLevel(level: number): number {
  if (level >= MAX_HERO_LEVEL) return 0;
  return XP_TO_NEXT_LEVEL[Math.max(0, level - 1)];
}

export function computeRespawnSeconds(act: 1 | 2 | 3, level: number): number {
  const base = act === 1 ? RESPAWN_CONFIG.act1Base : act === 2 ? RESPAWN_CONFIG.act2Base : RESPAWN_CONFIG.act3Base;
  return Math.min(RESPAWN_CONFIG.maxSec, Number((base + RESPAWN_CONFIG.perLevel * level).toFixed(1)));
}
