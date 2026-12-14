/**
 * Match pacing: act clock, Zeppelin channel, global objectives and deck shoe size.
 * Owned by Wave 4 Track A. Values here are the pre-Wave-4 live values (Phase 0 moves, never retunes).
 */

export const MATCH_DECK_CONFIG = {
  /** Distinct Poker archetypes in a modern converted World Deck (e.g. Whispering Weald) */
  pokerArchetypeCount: 12,
  /** Curated per-match shoe size (4x2 Workhorses + 6 Face Cards + 4x1 Aces = 18) */
  curatedDeckSize: 18,
  /** Guaranteed high-value Ace Landmark tiles per 18-card match shoe */
  targetLandmarks: 4,
} as const;

// ── Act clock (seconds from match start) ──────────────────────────────────────
/** Drawbridge warning, 20s before Act 2 (4:10) */
export const ACT2_WARNING_SEC = 250;
/** Drawbridge drops; Act 2 begins (4:30). PvP damage opens here */
export const ACT2_START_SEC = 270;
/** 15s World Boss telegraph at (0,0) before Act 3 */
export const ACT3_TELEGRAPH_SEC = 705;
/** Act 3 Crucible begins: World Boss spawns and Collapse Fog starts */
export const ACT3_START_SEC = 720;
/** One minute remaining warning */
export const ONE_MINUTE_WARNING_SEC = 840;
/** Hard-clock expiry and Victory Point tiebreaker */
export const MATCH_HARD_CAP_SEC = 900;
/** Boss telegraph lead before the Crucible ignites */
export const CRUCIBLE_TELEGRAPH_DURATION_SEC = 15;
/** Early Ignition needs this many of the 4 Named Aces claimed (tile count lives in extractionSystem; window is ACT2_START_SEC..ACT3_TELEGRAPH_SEC) */
export const EARLY_IGNITION_REQUIRED_ACES = 3;

// ── Zeppelin boarding channel ────────────────────────────────────────────────
export const ZEPPELIN_BOARDING_RADIUS = 10.5;
/** Channel seconds for a hero without the Captain's Boarding Pass (the contesting / steal channel) */
export const BASE_CHANNEL_DURATION = 6.5;
/** Channel seconds for the Boarding Pass carrier */
export const PASS_CHANNEL_DURATION = 3.5;

// ── Collapse Fog ─────────────────────────────────────────────────────────────
/** Fog damage per second on a tile in its warning state */
export const COLLAPSE_WARNING_DPS = 12;
/** Fog damage per second on a fully collapsed tile */
export const COLLAPSE_FULL_DPS = 40;

// ── Global objectives ────────────────────────────────────────────────────────
export const OBJECTIVE_TIMES = [300, 450, 600] as const; // 5:00, 7:30, 10:00: all inside Act 2 (Q1)
export const OBJECTIVE_TELEGRAPH_SEC = 25;
export const MINIBOSS_SPAWN_SEC = 720; // 12:00: aligned with Act 3 Crucible (or Ignition + 15s)
