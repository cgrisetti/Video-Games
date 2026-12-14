/**
 * Mobs, spawners, tile danger tiers and world-boss scaling.
 * Owned by Wave 4 Track E. Values here are the pre-Wave-4 live values (Phase 0 moves, never retunes).
 */

/** Mob half of the former COMBAT_PACING block (the barrel re-merges it as COMBAT_PACING). */
export const MOB_PACING = {
  /** Standard mob movement speed multiplier (~15% slower) */
  mobMoveSpeedMult: 0.85,
  /** Standard mob HP multiplier (+50% durability so packs last ~4-6s) */
  standardMobHpMult: 1.5,
  /** Elite / Orc mob HP multiplier (+40% durability) */
  eliteMobHpMult: 1.4,
  /** Mob attack cooldown multiplier (~25% slower attack cadence) */
  mobAttackCdMult: 1.33,
  /** Readable enemy attack windup durations (seconds) */
  mobMeleeWindupSec: 0.8,
  mobRangedWindupSec: 0.9,
  /** Extra damage multiplier on Vulnerable (post-pattern recovery) targets */
  vulnerableDamageMult: 1.2,
} as const;

// ── Mob aggro, leash and chill (consumed by server/src/game/mobAggro.ts) ─────
/** Distance at which an idle mob notices a hero (Wave 6 PvE cut -33%) */
export const MOB_AGGRO_RADIUS = 5.0;
/** Notice distance for bosses and tile champions (Wave 6 PvE cut -32%) */
export const MOB_AGGRO_RADIUS_BOSS = 6.5;
/** A provoked mob gives up when its target is farther than this */
export const MOB_DROP_AGGRO_DIST = 24;
export const MOB_DROP_AGGRO_DIST_BOSS = 28;
/** Chilled mob speed when chilled by Brrr-gitta with Cold Snap (mirella_A1b); mobs only. Normal chill uses CHILL_SLOW_MULT */
export const COLD_SNAP_CHILL_MULT = 0.62;

/** World boss max HP = WorldBossDefinition.stats.maxHp x this (3.75: Grommak 13,500) (applied once, at spawn) */
export const WORLD_BOSS_HP_MULT = 3.75;

export const BOSS_PATTERN_CONFIG = {
  /** Beat 1: Sweeping Cleave cone telegraph */
  cleaveWindupSec: 1.1,
  cleaveRadius: 5.6,
  cleaveArcDegrees: 125,
  cleaveDamage: 45,

  /** Beat 2: Expanding Seismic Ring / Frost Nova telegraph with inner safe pocket */
  seismicWindupSec: 1.3,
  seismicOuterRadius: 6.8,
  seismicInnerSafeRadius: 2.5,
  seismicDamage: 52,

  /** Beat 3: Recovery / Vulnerable window (+20% damage taken) */
  vulnerableDurationSec: 2.0,
  /** Brief breathing gap between beat 1 and beat 2 */
  interBeatPauseSec: 0.55,

  /** Tile Elite (Orc) scaled pattern parameters */
  eliteCleaveRadius: 3.8,
  eliteCleaveDamage: 20,
  eliteSeismicOuterRadius: 4.5,
  eliteSeismicInnerSafeRadius: 1.7,
  eliteSeismicDamage: 22,
} as const;

/** A mob leashes the moment it leaves its home tile, inset by this fraction of tileSize on each side */
export const LEASH_TILE_INSET_FRAC = 0.05;

export const SPAWN_AND_LEASH_CONFIG = {
  /** Duration of glowing ground rune/portal telegraph before any mob materializes */
  spawnPortalTelegraphSec: 1.2,
  /** Backstop pull distance in tile widths (kept inside the home tile footprint) before non-patrol mobs leash home */
  leashMaxTileWidths: 0.45,
  /** Fast return walk speed multiplier while in LEASHING state */
  leashReturnSpeedMult: 1.45,
} as const;

/**
 * Duo PvE overhaul (patch 0.5.0): tile danger tiers, slower XP, shared farm, longer respawns.
 * Design notes: side-session-notes duo-pve-overhaul-proposal.md.
 */
export type DangerTier = 1 | 2 | 3;

export interface TierTuning {
  /** Multipliers applied on top of the Tier I archetype stats in ENEMY_CONFIGS */
  hpMult: number;
  dmgMult: number;
  attackCdMult: number;
  /** Visual size bump so higher tiers read as tougher */
  scaleMult: number;
  spawnerHp: number;
  /** Seconds between reinforcement waves while a hero is near an awake spawner */
  reinforceSec: number;
  /** Most mobs one spawner keeps alive at once */
  maxLiveMobs: number;
  /** Reinforcement waves a spawner can send in its life (then it only has its garrison and 50% wave) */
  maxReinforcements: number;
  /** Shared rewards (see FARM_SHARE_CONFIG for the split) */
  mobXp: number;
  mobGold: number;
  spawnerXp: number;
  spawnerGold: number;
  /** Extra XP / gold for killing a crowned elite (Toll Ogre) */
  eliteXp: number;
  eliteGold: number;
  /** Telegraphed heavy attacks (Shield Slam, Hex Circle) unlock from Tier II, Fire Pot at Tier III */
  heavyStrikes: boolean;
  firePots: boolean;
  /** Elite (orc) cleave / seismic ring damage at this tier */
  eliteCleaveDamage: number;
  eliteSeismicDamage: number;
}

export const TILE_TIERS: Record<DangerTier, TierTuning> = {
  1: {
    hpMult: 1.0, dmgMult: 1.0, attackCdMult: 1.0, scaleMult: 1.0,
    spawnerHp: 578, reinforceSec: 18, maxLiveMobs: 3, maxReinforcements: 1,
    mobXp: 4, mobGold: 3, spawnerXp: 36, spawnerGold: 20, eliteXp: 16, eliteGold: 8,
    heavyStrikes: false, firePots: false,
    eliteCleaveDamage: 20, eliteSeismicDamage: 22,
  },
  2: {
    hpMult: 1.5, dmgMult: 1.5, attackCdMult: 0.92, scaleMult: 1.08,
    spawnerHp: 1073, reinforceSec: 15, maxLiveMobs: 4, maxReinforcements: 2,
    mobXp: 8, mobGold: 5, spawnerXp: 78, spawnerGold: 36, eliteXp: 34, eliteGold: 12,
    heavyStrikes: true, firePots: false,
    eliteCleaveDamage: 40, eliteSeismicDamage: 45,
  },
  3: {
    hpMult: 2.1, dmgMult: 1.8, attackCdMult: 0.85, scaleMult: 1.15,
    spawnerHp: 1815, reinforceSec: 13, maxLiveMobs: 5, maxReinforcements: 3,
    mobXp: 14, mobGold: 9, spawnerXp: 130, spawnerGold: 64, eliteXp: 60, eliteGold: 24,
    heavyStrikes: true, firePots: true,
    eliteCleaveDamage: 55, eliteSeismicDamage: 60,
  },
};

export const SPAWNER_CONFIG = {
  /** A sleeping spawner wakes when a hero comes this close */
  wakeRadius: 20,
  /** Warded: damage taken while one of its own mobs is within wardRadius */
  wardRadius: 12,
  wardDamageMult: 0.3,
  /** Once no hero has been within regenIdleRadius for regenDelaySec, it heals regenPctPerSec of max HP */
  regenIdleRadius: 24,
  regenDelaySec: 6,
  regenPctPerSec: 0.04,
  /** Global live-mob caps proportional to thinned 3/4/5 camps (zeppelin raises them) */
  maxEnemies: 24,
  maxEnemiesZeppelin: 32,
} as const;

/** Telegraphed heavy strikes (Tier II+). Interrupted by any stun / freeze / root / knockback. */
export const HEAVY_STRIKE_CONFIG = {
  /** Skeleton Watchman Shield Slam: its 2nd swing, then every Nth after that */
  shieldSlamEvery: 3,
  shieldSlamWindupSec: 1.2,
  shieldSlamRadius: 3.2,
  shieldSlamArcDegrees: 100,
  shieldSlamDamageMult: 2.2,
  /** Heroes have no hard stun, so the slam Dazes (heavy slow) for twice this long */
  shieldSlamStunSec: 0.6,
  /** Acolyte Hex Circle */
  hexChance: 0.4,
  hexWindupSec: 1.3,
  hexRadius: 2.8,
  hexDamageMult: 2.0,
  /** Goblin Sapper Fire Pot (Tier III) */
  firePotChance: 0.35,
  firePotWindupSec: 1.4,
  firePotRadius: 2.5,
  firePotDamageMult: 1.8,
  /** Interrupting a heavy strike leaves the mob Vulnerable this long */
  interruptVulnerableSec: 2.0,
} as const;

/**
 * Tile danger tier from grid distance (|dx| + |dz|) to the nearest team fountain:
 * 1 = Tier I, 2 = Tier II, 3+ = Tier III. Landmark cards (the tile shops) sit one tier higher, at
 * least Tier II. (The opening draft often puts landmarks right beside a fountain, and a Tier III
 * tile at the door made Act 1 unwinnable for that team.)
 */
export function computeTileDangerTier(
  gridX: number,
  gridZ: number,
  isLandmark: boolean,
  fountains: ReadonlyArray<{ gridX: number; gridZ: number }>
): DangerTier {
  let best = Infinity;
  for (const f of fountains) {
    best = Math.min(best, Math.abs(gridX - f.gridX) + Math.abs(gridZ - f.gridZ));
  }
  const ring: DangerTier = best <= 1 ? 1 : best === 2 ? 2 : 3;
  if (!isLandmark) return ring;
  return ring === 1 ? 2 : 3;
}
