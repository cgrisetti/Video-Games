/**
 * Centralized Combat, Boss, Spawner, Deck & AI Balance Configuration.
 *
 * Wave 4 Phase 0: this file is a barrel. Each domain lives in its own file under shared/balance/
 * so parallel tracks never edit the same file (docs/context/SWARM_EXECUTION_PLAN.md, P0-1).
 * Import from here or from the domain file; both stay valid.
 *
 * Re-exports are listed by name on purpose: `export *` is invisible to Node's CommonJS named-export
 * detection, which is how tsx loads shared/ in the server tests. Add new names here when you add them.
 */

import { HERO_PACING } from './balance/heroes.js';
import { MOB_PACING } from './balance/pve.js';

export {
  BALANCE_PATCH_ID,
  TILE_SIZE,
} from './balance/world.js';
export {
  CHILL_SLOW_MULT,
} from './balance/combat.js';
export {
  MATCH_DECK_CONFIG,
  ACT2_WARNING_SEC,
  ACT2_START_SEC,
  ACT3_TELEGRAPH_SEC,
  ACT3_START_SEC,
  ONE_MINUTE_WARNING_SEC,
  MATCH_HARD_CAP_SEC,
  CRUCIBLE_TELEGRAPH_DURATION_SEC,
  EARLY_IGNITION_REQUIRED_ACES,
  ZEPPELIN_BOARDING_RADIUS,
  BASE_CHANNEL_DURATION,
  PASS_CHANNEL_DURATION,
  COLLAPSE_WARNING_DPS,
  COLLAPSE_FULL_DPS,
  OBJECTIVE_TIMES,
  OBJECTIVE_TELEGRAPH_SEC,
  MINIBOSS_SPAWN_SEC,
} from './balance/pacing.js';
export {
  HERO_PACING,
  BARNEY_BASE_ARMOR,
  THREAT_CONFIG,
  BUDDY_AURA_CONFIG,
  FARM_SHARE_CONFIG,
  XP_TO_NEXT_LEVEL,
  MAX_HERO_LEVEL,
  LEVEL_SCALING_CONFIG,
  RESPAWN_CONFIG,
  xpToNextLevel,
  computeRespawnSeconds,
} from './balance/heroes.js';
export {
  PVP_KILL_BONUS_GOLD,
} from './balance/economy.js';
export {
  MOB_PACING,
  MOB_AGGRO_RADIUS,
  MOB_AGGRO_RADIUS_BOSS,
  MOB_DROP_AGGRO_DIST,
  MOB_DROP_AGGRO_DIST_BOSS,
  COLD_SNAP_CHILL_MULT,
  WORLD_BOSS_HP_MULT,
  BOSS_PATTERN_CONFIG,
  SPAWN_AND_LEASH_CONFIG,
  TILE_TIERS,
  SPAWNER_CONFIG,
  HEAVY_STRIKE_CONFIG,
  computeTileDangerTier,
} from './balance/pve.js';
export type {
  DangerTier,
  TierTuning,
} from './balance/pve.js';
export {
  BOT_AI_CONFIG,
  BOT_STEER_CONFIG,
} from './balance/bots.js';

/** Hero and mob pacing multipliers, merged for backward compatibility. */
export const COMBAT_PACING = { ...HERO_PACING, ...MOB_PACING } as const;
