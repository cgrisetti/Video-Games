/**
 * Bot humanization and steering. Owned by Wave 4 Track C.
 * Values here are the pre-Wave-4 live values (Phase 0 moves, never retunes).
 */

export const BOT_AI_CONFIG = {
  /** Human reaction / target-switch delay buffer (seconds) */
  reactionMinSec: 0.28,
  reactionMaxSec: 0.45,
  /** Angular aim jitter applied to bot skillshots and AoE placements (±degrees) */
  aimJitterDegrees: 10,
  /** Minimum cooldown gap between consecutive bot ability casts (seconds) */
  abilityGapMinSec: 0.9,
  abilityGapMaxSec: 1.4,
  /** Probability a bot attempts to sidestep an incoming telegraphed ground AoE */
  telegraphDodgeChance: 0.5,
  /** Range within which a bot will divert to skirmish a rival hero (reduced so PvE/macro takes priority) */
  pvpEngageRange: 10.5,
} as const;


/** Obstacle steering: how a bot feels its way round walls (e.g. a toppled Sunken Courtyard statue). */
export const BOT_STEER_CONFIG = {
  /** Look-ahead distances probed along a heading; all must be walkable for the heading to count as clear.
   *  The short 0.3 probe catches thin slivers just ahead that the slower (0.68x) heroes would otherwise stall on. */
  probeDistances: [1.6, 0.8, 0.3],
  /** Size of one turn step when fanning out either side of the wanted heading (degrees) */
  fanStepDeg: 30,
  /** Widest turn considered when first picking a side (degrees) */
  pickSideMaxDeg: 150,
  /** Widest turn considered once a side is picked, so the bot can follow a wall all the way round (degrees) */
  followMaxDeg: 330,
  /** Seconds the bot sticks with the side it picked, so it follows a wall round instead of flipping */
  commitSec: 1.0,
  /** While steering, the bot must move at least `stuckMinProgress` every `stuckCheckSec`, or it tries the other side */
  stuckCheckSec: 0.8,
  stuckMinProgress: 0.7,
} as const;

// ───────────────────────── Wave 4 Track C ─────────────────────────
// Spatial values for MAP geometry are fractions of the live tile size (so a 48 -> 64 flip scales them).
// Values for COMBAT ranges (turret reach, ability reach) are absolute metres.

/** C1 stuck watchdog: if the bot moves less than `minDisplacement` over `windowSec`, it drops its target
 *  lock and heads for a temporary waypoint at the centre of its tile (released on arrival or `waypointMaxSec`). */
export const BOT_STUCK_CONFIG = {
  windowSec: 1.0,
  minDisplacement: 0.5,
  waypointMaxSec: 3.0,
  /** Waypoint counts as reached inside this fraction of tileSize */
  arriveFrac: 0.03,
  /** Only judge "stuck" while the bot actually wants to travel at least this fraction of tileSize */
  minTravelFrac: 0.03,
} as const;

/** C2 perimeter repulsion: band (fraction of tileSize) along an unwalkable tile edge / corner where the bot is pushed inward. */
export const BOT_EDGE_BAND_FRAC = 0.12;
/** How hard the inward push weighs against the wanted heading at full penetration (1 = equal to the heading) */
export const BOT_EDGE_REPEL_WEIGHT = 1.5;

/** C3 Act 3 discipline */
export const BOT_ACT3_CONFIG = {
  /** A tile in the next collapse ring within this many seconds counts as unsafe */
  nextRingLeadSec: 10,
  /** While its team channels, every move target is clamped to (ring radius - this) metres of the ring centre */
  ringClampMarginM: 1.0,
} as const;

/** Absolute combat / interaction ranges in metres (not map bounds) */
export const BOT_RANGE = {
  turretReach: 13.5,
  turretBackoffExtra: 1,
  turretBackoffTarget: 4,
  siegeAllyRange: 12,
  chestInteract: 4.5,
  fountainShop: 12.5,
  fountainRest: 14,
  duoReady: 18,
  regroup: 14,
  /** Tough mobs closer than this are fought anyway */
  toughOnTop: 9,
  objectiveEngage: 13,
  objectiveUlt: 9,
  bannerEngage: 13,
  mobEngage: 14.5,
  bossUlt: 8.5,
  spawnerEngage: 13.5,
  rivalUlt: 8,
  retreatFightRange: 7,
  zeppelinRivalRing: 12,
  zeppelinHold: 6.5,
  bedpaniaPartnerLeash: 6.5,
  bedpaniaBehindOffset: 4.6,
} as const;

/** Distances the bot will travel to chase something, in tiles (x tileSize) */
export const BOT_SEEK_TILES = {
  toughMobWatch: 0.83,
  toughSpawnerWatch: 1.25,
  bossPass: 0.67,
  tileScroll: 1.04,
  waystone: 0.94,
  boardingPass: 1.25,
  enemyCarrier: 0.94,
  minibossChase: 1.35,
  bedpaniaPartner: 0.71,
  bannerNear: 0.58,
  aceBanner: 0.96,
  mobApproach: 0.46,
} as const;

/** Fraction of tileSize an own-half test is offset from the seam while the drawbridge is up */
export const BOT_OWN_HALF_FRAC = 0.48;

/** Macro steering cadence */
export const BOT_MOVE_CONFIG = {
  retargetSec: 0.45,
  arriveDist: 1.2,
  aimJitterRefreshFirstSec: 0.65,
  aimJitterRefreshMinSec: 0.55,
  aimJitterRefreshMaxSec: 0.95,
} as const;

/** Telegraph dodging geometry */
export const BOT_DODGE_CONFIG = {
  bossDodgeChance: 0.85,
  defaultLineLength: 11.0,
  defaultLineRadius: 1.6,
  lineHalfWidthPad: 0.9,
  radialPad: 0.8,
  iceCoverMinSep: 0.5,
  iceCoverStandoff: 1.15,
  iceCoverMaxDist: 9.5,
  sideStepRad: Math.PI * 0.25,
  lineEscapeRad: Math.PI * 0.5,
  coneEscapeRad: Math.PI * 0.62,
  seismicInnerMin: 0.5,
  seismicInnerPad: 1.4,
} as const;

/** Hero kit ranges and thresholds used by the bot's cast / spacing logic (metres) */
export const BOT_KIT_CONFIG = {
  healerAttackRange: 10.5,
  healerDesiredDist: 7.8,
  healerBackpedalSlack: 2.0,
  healerAdvanceSlack: 1.2,
  healerEmergencyRange: 8.5,
  healerAllyRange: 9.0,
  healerPeelRange: 3.9,
  healerSplashRange: 9.5,
  healerEnemySplashRange: 9.0,
  healerWrapAllyHp: 0.68,
  healerSplashAllyHp: 0.82,
  healerSelfCritHp: 0.3,
  healerSelfWrapHp: 0.58,
  healerSelfSplashHp: 0.7,
  healerMaxHiccupStacks: 2,
  ultRange: 8.5,
  vaelenQRange: 4.4,
  defaultQRange: 8.5,
  vaelenWRange: 8.5,
  eRange: 7.5,
  vaelenEHpFrac: 0.65,
  vaelenIdleEHpFrac: 0.85,
  vaelenEBurnStacks: 2,
  vaelenIdleEBurnStacks: 1,
  defaultDesiredDist: 7.2,
  backpedalSlack: 1.5,
  meleeDesiredDist: { garrik: 2.1, sneaksworth: 3.0, reginald: 3.4 } as Record<string, number>,
} as const;

/** Bots head for an objective this many seconds before it opens */
export const BOT_OBJECTIVE_LEAD_SEC = 10;
