/**
 * Hero-death gold rules. Owned by Wave 4 Track B (Wave 4 values, Q5).
 */

/** Flat gold bonus to a PvP killer */
export const PVP_KILL_BONUS_GOLD = 30;

/** Share of the victim's gold dropped as one pile on a standard PvP kill (Q5) */
export const PVP_GOLD_DROP_PCT = 0.25;
/** Share of the victim's gold paid straight to the killer on an Act 2+ shutdown (Q5) */
export const SHUTDOWN_STEAL_PCT = 0.4;
/** Seconds only the killer's team may collect a PvP pile */
export const PVP_DROP_CLAIM_SEC = 3;
/** Seconds until an uncollected PvP pile despawns (gold is lost) */
export const PVP_DROP_DESPAWN_SEC = 20;
/** Flat gold bonus to the killer on an Act 2+ shutdown (replaces the +30g kill bonus) */
export const SHUTDOWN_BONUS_GOLD = 60;
