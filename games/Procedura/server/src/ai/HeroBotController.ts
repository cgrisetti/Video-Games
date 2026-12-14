import { BOT_AI_CONFIG, LEVEL_SCALING_CONFIG } from '../../../shared/balanceConfig.js';
import {
  BOT_DODGE_CONFIG,
  BOT_KIT_CONFIG,
  BOT_MOVE_CONFIG,
  BOT_STUCK_CONFIG,
} from '../../../shared/balance/bots.js';
import { TILE_WORLD_SIZE } from '../../../shared/protocol.js';
import { HERO_ROSTER } from '../../../shared/heroData.js';
import type { CompiledTileTopology } from '../../../shared/tileTopology.js';
import { getTileSafeAnchorWorld, resolveIntraTileWaypoint } from './tileNavGraph.js';

/** Slot of a hero's second non-ultimate ability: 'e' when the kit has one, else 'w' (Wave 4 Q11). */
function secondAbilitySlot(heroClass: string): 'w' | 'e' {
  const meta = (HERO_ROSTER as Record<string, { abilities: { e?: unknown } } | undefined>)[heroClass];
  return meta?.abilities.e ? 'e' : 'w';
}
import type {
  GroundTelegraphState,
  PlayerInputState,
  PlayerState,
} from '../../../shared/protocol.js';
import type { BotActionDecision } from '../game/botStrategy.js';
import {
  isPointBlockedByIcePillar,
  isPointInsideLineHazard,
  type IcePillarCover,
} from '../game/objectiveSystem.js';

const BOSS_TELEGRAPH_KINDS = new Set<GroundTelegraphState['kind']>([
  'boss_smash',
  'boss_cleave',
  'boss_seismic_ring',
  'boss_bramble_roar',
  'boss_molten_fissure',
  'boss_cinder_lash',
  'boss_superheated_nova',
  'boss_glacial_spire',
  'boss_frost_breath',
  'boss_gale_buffet',
  'tidal_edict',
  'drowned_grasp',
  'gilded_tithe',
]);

interface HeroBotKitSpec {
  primaryRange: number;
  qRange: number;
  wRange: number;
  rRange: number;
  desiredDist: number;
  backpedalSlack: number;
}

const HERO_BOT_KITS: Record<string, HeroBotKitSpec> = {
  garrik: { primaryRange: 3.8, qRange: 11.5, wRange: 4.2, rRange: 7.5, desiredDist: 2.3, backpedalSlack: 1.0 },
  vaelen: { primaryRange: 11.5, qRange: 4.4, wRange: 8.5, rRange: 11.0, desiredDist: 7.6, backpedalSlack: 1.6 },
  lyra: { primaryRange: 12.5, qRange: 8.5, wRange: 4.8, rRange: 13.5, desiredDist: 9.0, backpedalSlack: 2.2 },
  mirella: { primaryRange: 11.5, qRange: 4.1, wRange: 8.5, rRange: 10.0, desiredDist: 7.8, backpedalSlack: 1.8 },
  bedpania: { primaryRange: 10.5, qRange: 9.5, wRange: 9.0, rRange: 8.5, desiredDist: 7.8, backpedalSlack: 2.0 },
  sneaksworth: { primaryRange: 3.6, qRange: 7.8, wRange: 4.2, rRange: 6.2, desiredDist: 2.8, backpedalSlack: 1.0 },
  barnaby: { primaryRange: 11.0, qRange: 9.0, wRange: 8.5, rRange: 9.8, desiredDist: 7.4, backpedalSlack: 1.6 },
  reginald: { primaryRange: 3.9, qRange: 7.2, wRange: 8.2, rRange: 6.2, desiredDist: 3.1, backpedalSlack: 1.1 },
};

export interface BotHumanizationState {
  /** Remaining human reaction delay before reacting to a new threat / target switch */
  reactionTimer: number;
  /** Remaining global ability pacing gap (0.9s-1.4s) between consecutive Q/W/E/R casts */
  abilityGapTimer: number;
  /** Cached target key so switching targets incurs a human reaction buffer */
  lastTargetKey: string | null;
  /** Cached imperfect aim offset (radians, ±10°) refreshed on target change / cadence */
  currentAimJitterRad: number;
  aimJitterRefreshTimer: number;
  /** Remembered dodge decisions per telegraph ID (~50% dodge rate so bots aren't robotic) */
  telegraphDodgeDecisions: Map<string, { shouldDodge: boolean; dodgeAngle: number }>;
  /** Smoothly tracked movement angle */
  moveAngle: number;
  moveTimer: number;
  /** Which way the bot is currently walking round an obstacle: 1 or -1, 0 when the way is clear */
  steerSide: number;
  /** Seconds the bot keeps to `steerSide` after its direct heading is clear again */
  steerCommitTimer: number;
  /** Stuck check while steering: where the bot was when the check window opened, and time left in it */
  steerAnchorX: number;
  steerAnchorZ: number;
  steerAnchorTimer: number;
  /** C1 stuck watchdog: where the rolling window opened and the time left in it */
  stuckAnchorX: number;
  stuckAnchorZ: number;
  stuckWindowTimer: number;
  /** C1 temporary escape waypoint (tile centre); active while `escapeTimer` > 0 */
  escapeX: number;
  escapeZ: number;
  escapeTimer: number;
}

// BOT_STEER_CONFIG moved to shared/balance/bots.ts (Wave 4 Phase 0); re-exported for existing imports.
export { BOT_STEER_CONFIG } from '../../../shared/balance/bots.js';
import { BOT_STEER_CONFIG } from '../../../shared/balance/bots.js';

type BotSteerState = Pick<
  BotHumanizationState,
  'steerSide' | 'steerCommitTimer' | 'steerAnchorX' | 'steerAnchorZ' | 'steerAnchorTimer'
>;

function isHeadingClear(
  x: number,
  z: number,
  angle: number,
  isWalkable: (wx: number, wz: number) => boolean
): boolean {
  const dx = Math.sin(angle);
  const dz = Math.cos(angle);
  for (const dist of BOT_STEER_CONFIG.probeDistances) {
    if (!isWalkable(x + dx * dist, z + dz * dist)) return false;
  }
  return true;
}

/** Smallest clear turn (degrees, up to `maxDeg`) to `side` of `desiredAngle`, or -1 when none is clear. */
function smallestClearTurnDeg(
  x: number,
  z: number,
  desiredAngle: number,
  side: number,
  maxDeg: number,
  isWalkable: (wx: number, wz: number) => boolean
): number {
  const step = BOT_STEER_CONFIG.fanStepDeg;
  for (let deg = step; deg <= maxDeg; deg += step) {
    if (isHeadingClear(x, z, desiredAngle + (side * deg * Math.PI) / 180, isWalkable)) return deg;
  }
  return -1;
}

/**
 * Returns the heading a bot at (x, z) should walk to make progress toward `desiredAngle` without
 * walking into something solid. If the direct heading is blocked it fans out either side, takes the
 * smallest clear turn, and remembers that side (`state.steerSide`) until the direct heading has
 * stayed clear for `commitSec`, so the bot follows a wall to its end instead of ping-ponging in
 * front of it. If it stops making progress (a dead-end pocket) it goes round the other way.
 */
export function steerAroundObstacles(
  x: number,
  z: number,
  desiredAngle: number,
  state: BotSteerState,
  isWalkable: (wx: number, wz: number) => boolean,
  dt: number
): number {
  const C = BOT_STEER_CONFIG;

  // Dead-end check, running the whole time a side is held: no real movement over the last window
  // means that side is not working (e.g. the wall ends against a tile edge), so go round the other way
  if (state.steerSide !== 0) {
    state.steerAnchorTimer -= dt;
    if (state.steerAnchorTimer <= 0) {
      if (Math.hypot(x - state.steerAnchorX, z - state.steerAnchorZ) < C.stuckMinProgress) {
        state.steerSide = -state.steerSide;
      }
      state.steerAnchorX = x;
      state.steerAnchorZ = z;
      state.steerAnchorTimer = C.stuckCheckSec;
    }
  }

  if (isHeadingClear(x, z, desiredAngle, isWalkable)) {
    state.steerCommitTimer = Math.max(0, state.steerCommitTimer - dt);
    if (state.steerCommitTimer <= 0) state.steerSide = 0;
    return desiredAngle;
  }

  let side = state.steerSide;
  let turn = -1;
  if (side !== 0) {
    turn = smallestClearTurnDeg(x, z, desiredAngle, side, C.followMaxDeg, isWalkable);
  } else {
    const rightTurn = smallestClearTurnDeg(x, z, desiredAngle, 1, C.pickSideMaxDeg, isWalkable);
    const leftTurn = smallestClearTurnDeg(x, z, desiredAngle, -1, C.pickSideMaxDeg, isWalkable);
    if (rightTurn >= 0 && (leftTurn < 0 || rightTurn <= leftTurn)) {
      side = 1;
      turn = rightTurn;
    } else if (leftTurn >= 0) {
      side = -1;
      turn = leftTurn;
    }
    state.steerAnchorX = x;
    state.steerAnchorZ = z;
    state.steerAnchorTimer = C.stuckCheckSec;
  }

  if (turn < 0) {
    // Boxed into a tight V-pocket (e.g. between a chasm lip and interior buttress): back cleanly out
    // toward 180° / ±165° using short clearance probes so the bot never nose-grinds an apex.
    for (const backDeg of [180, 165, -165]) {
      const ang = desiredAngle + (backDeg * Math.PI) / 180;
      const bdx = Math.sin(ang);
      const bdz = Math.cos(ang);
      if (isWalkable(x + bdx * 0.8, z + bdz * 0.8) && isWalkable(x + bdx * 0.3, z + bdz * 0.3)) {
        state.steerSide = backDeg < 0 ? -1 : 1;
        state.steerCommitTimer = C.commitSec;
        return ang;
      }
    }
    return desiredAngle; // boxed in on every probe: nothing better to offer
  }
  state.steerSide = side;
  state.steerCommitTimer = C.commitSec;
  return desiredAngle + (side * turn * Math.PI) / 180;
}

export function createBotHumanizationState(): BotHumanizationState {
  return {
    reactionTimer: 0,
    abilityGapTimer: 0,
    lastTargetKey: null,
    currentAimJitterRad: 0,
    aimJitterRefreshTimer: 0,
    telegraphDodgeDecisions: new Map(),
    moveAngle: 0,
    moveTimer: 0,
    steerSide: 0,
    steerCommitTimer: 0,
    steerAnchorX: 0,
    steerAnchorZ: 0,
    steerAnchorTimer: 0,
    stuckAnchorX: Number.NaN,
    stuckAnchorZ: Number.NaN,
    stuckWindowTimer: BOT_STUCK_CONFIG.windowSec,
    escapeX: 0,
    escapeZ: 0,
    escapeTimer: 0,
  };
}

type BotStuckState = Pick<
  BotHumanizationState,
  | 'stuckAnchorX'
  | 'stuckAnchorZ'
  | 'stuckWindowTimer'
  | 'escapeX'
  | 'escapeZ'
  | 'escapeTimer'
>;

/**
 * Guaranteed walkable escape point for the tile under `(x, z)`: prefers the tile's compiled
 * topology `safeAnchor` (replacing hardcoded `(gx*64, gz*64)` since Roundabout/Basin templates
 * block center), falling back to tile center or the nearest walkable neighbour anchor/center.
 */
export function findEscapeWaypoint(
  x: number,
  z: number,
  tileSize: number,
  isWalkable: (wx: number, wz: number) => boolean,
  getTileSafeAnchor?: (gx: number, gz: number) => { x: number; z: number } | null
): { x: number; z: number } | null {
  const gx = Math.round(x / tileSize);
  const gz = Math.round(z / tileSize);
  const anchor = getTileSafeAnchor?.(gx, gz);
  if (anchor && isWalkable(anchor.x, anchor.z)) return anchor;
  const cx = gx * tileSize;
  const cz = gz * tileSize;
  if (isWalkable(cx, cz)) return { x: cx, z: cz };
  let best: { x: number; z: number; d: number } | null = null;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      if (dx === 0 && dz === 0) continue;
      const ngx = gx + dx;
      const ngz = gz + dz;
      const nAnchor = getTileSafeAnchor?.(ngx, ngz);
      const nx = nAnchor && isWalkable(nAnchor.x, nAnchor.z) ? nAnchor.x : ngx * tileSize;
      const nz = nAnchor && isWalkable(nAnchor.x, nAnchor.z) ? nAnchor.z : ngz * tileSize;
      if (!isWalkable(nx, nz)) continue;
      const d = Math.hypot(nx - x, nz - z);
      if (!best || d < best.d) best = { x: nx, z: nz, d };
    }
  }
  return best ? { x: best.x, z: best.z } : null;
}

/**
 * C1 stuck watchdog. Call every tick. Returns true when the bot should discard its target lock this tick
 * (the window just closed with < minDisplacement of movement while it wanted to travel). While `escapeTimer`
 * > 0 the caller walks to (escapeX, escapeZ); the waypoint is released on arrival or after waypointMaxSec.
 */
export function updateStuckWatchdog(
  state: BotStuckState,
  x: number,
  z: number,
  wantsToTravel: boolean,
  tileSize: number,
  isWalkable: (wx: number, wz: number) => boolean,
  dt: number,
  getTileSafeAnchor?: (gx: number, gz: number) => { x: number; z: number } | null
): boolean {
  const C = BOT_STUCK_CONFIG;
  if (state.escapeTimer > 0) {
    state.escapeTimer -= dt;
    if (Math.hypot(state.escapeX - x, state.escapeZ - z) <= C.arriveFrac * tileSize) {
      state.escapeTimer = 0;
    }
    if (state.escapeTimer <= 0) {
      state.stuckAnchorX = x;
      state.stuckAnchorZ = z;
      state.stuckWindowTimer = C.windowSec;
    }
    return false;
  }
  if (!wantsToTravel) {
    state.stuckAnchorX = x;
    state.stuckAnchorZ = z;
    state.stuckWindowTimer = C.windowSec;
    return false;
  }
  if (Number.isNaN(state.stuckAnchorX)) {
    state.stuckAnchorX = x;
    state.stuckAnchorZ = z;
    state.stuckWindowTimer = C.windowSec;
    return false;
  }
  state.stuckWindowTimer -= dt;
  if (state.stuckWindowTimer > 0) return false;
  const moved = Math.hypot(x - state.stuckAnchorX, z - state.stuckAnchorZ);
  state.stuckAnchorX = x;
  state.stuckAnchorZ = z;
  state.stuckWindowTimer = C.windowSec;
  if (moved >= C.minDisplacement) return false;
  const wp = findEscapeWaypoint(x, z, tileSize, isWalkable, getTileSafeAnchor);
  if (!wp) return false;
  state.escapeX = wp.x;
  state.escapeZ = wp.z;
  state.escapeTimer = C.waypointMaxSec;
  return true;
}

function randomRange(min: number, max: number, rng: () => number): number {
  return min + (max - min) * rng();
}

/**
 * Computes humanized aim jitter in radians within [-aimJitterDegrees, +aimJitterDegrees].
 */
export function sampleAimJitterRad(rng: () => number = Math.random): number {
  const maxRad = (BOT_AI_CONFIG.aimJitterDegrees * Math.PI) / 180;
  return (rng() * 2 - 1) * maxRad;
}

/**
 * Applies human reaction delay (280-450ms), imperfect aim (±10°), ability pacing (0.9-1.4s gap),
 * and ~50% imperfect telegraph dodging to a macro BotActionDecision.
 */
export class HeroBotController {
  private readonly rng: () => number;
  private readonly navWpScratch = { x: 0, z: 0 };

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }

  public step(params: {
    bot: PlayerState;
    state: BotHumanizationState;
    input: PlayerInputState;
    decision: BotActionDecision;
    telegraphs: Iterable<GroundTelegraphState>;
    icePillars?: Iterable<IcePillarCover>;
    allies?: Iterable<PlayerState>;
    isWalkable: (wx: number, wz: number) => boolean;
    dt: number;
    /** World footprint of one tile (defaults to the shared tile size) */
    tileSize?: number;
    /** Optional compiled topology provider for intra-tile A* routing & safeAnchor escape */
    getTileTopology?: (gx: number, gz: number) => CompiledTileTopology | null;
    /** Optional active open/closed topology feature IDs for dynamic gates & breach plugs */
    getTopologyFeatureSets?: (
      gx: number,
      gz: number
    ) => { open?: ReadonlySet<string>; closed?: ReadonlySet<string> } | null;
    /** Collision radius used for intra-tile topology segment clearance */
    botRadius?: number;
  }): void {
    const { bot, state, input, decision, telegraphs, icePillars, allies, isWalkable, dt } = params;
    const tileSize = params.tileSize ?? TILE_WORLD_SIZE;
    const navRadius =
      params.botRadius ??
      ((HERO_ROSTER[bot.heroClass] || HERO_ROSTER.garrik).collisionRadius || 0.55);

    const getTileSafeAnchor = params.getTileTopology
      ? (gx: number, gz: number) => {
          const compiled = params.getTileTopology!(gx, gz);
          if (!compiled) return null;
          return getTileSafeAnchorWorld(gx * tileSize, gz * tileSize, compiled);
        }
      : undefined;

    const routeHeadingTo = (targetX: number, targetZ: number): number => {
      if (params.getTileTopology) {
        const botGx = Math.round(bot.x / tileSize);
        const botGz = Math.round(bot.z / tileSize);
        const compiled = params.getTileTopology(botGx, botGz);
        if (compiled) {
          const feats = params.getTopologyFeatureSets?.(botGx, botGz);
          const wp = resolveIntraTileWaypoint(
            compiled,
            botGx * tileSize,
            botGz * tileSize,
            bot.x,
            bot.z,
            targetX,
            targetZ,
            navRadius,
            feats?.open,
            feats?.closed,
            this.navWpScratch
          );
          if (wp) {
            return Math.atan2(wp.x - bot.x, wp.z - bot.z);
          }
        }
      }
      return Math.atan2(targetX - bot.x, targetZ - bot.z);
    };

    state.moveTimer = Math.max(0, state.moveTimer - dt);
    state.reactionTimer = Math.max(0, state.reactionTimer - dt);
    state.abilityGapTimer = Math.max(0, state.abilityGapTimer - dt);
    state.aimJitterRefreshTimer = Math.max(0, state.aimJitterRefreshTimer - dt);

    // Prune expired telegraph dodge memory periodically
    if (state.telegraphDodgeDecisions.size > 16) {
      state.telegraphDodgeDecisions.clear();
    }

    // 1. Macro movement toward strategic objective / farm / lane (routed via tileNavGraph when blocked)
    const moveAng = routeHeadingTo(decision.moveTargetX, decision.moveTargetZ);
    const moveDist = Math.hypot(decision.moveTargetX - bot.x, decision.moveTargetZ - bot.z);
    if (moveDist > BOT_MOVE_CONFIG.arriveDist || state.moveTimer <= 0) {
      state.moveTimer = BOT_MOVE_CONFIG.retargetSec;
      state.moveAngle = moveAng;
    }

    // C1 stuck watchdog: no real progress over the rolling window -> drop the target lock and walk to
    // the tile's compiled safeAnchor (or center/neighbour fallback)
    const wantsToTravel =
      moveDist > Math.max(BOT_MOVE_CONFIG.arriveDist, BOT_STUCK_CONFIG.minTravelFrac * tileSize);
    if (
      updateStuckWatchdog(
        state,
        bot.x,
        bot.z,
        wantsToTravel,
        tileSize,
        isWalkable,
        dt,
        getTileSafeAnchor
      )
    ) {
      state.lastTargetKey = null;
    }
    const escaping = state.escapeTimer > 0;
    if (escaping) {
      state.moveAngle = routeHeadingTo(state.escapeX, state.escapeZ);
    }

    // 2. Boss & Hazard Telegraph Dodging (with Ice Pillar cover-seeking during Skald-Vyr's Breath)
    let dodging = false;
    const pillarList = icePillars ? Array.from(icePillars) : [];
    for (const tg of telegraphs) {
      if (
        tg.ownerId === bot.id ||
        tg.kind === 'spawn_portal' ||
        tg.kind === 'objective_beacon' ||
        tg.kind === 'iron_banner' ||
        tg.kind === 'boss_arena_warning'
      ) {
        continue;
      }

      // Gilded Tithe body-block: healthy allies (> 50% HP) step into the 3m circle to split damage;
      // low-HP bots (<= 50% HP) step out instead.
      if (tg.kind === 'gilded_tithe') {
        const distToTg = Math.hypot(bot.x - tg.x, bot.z - tg.z);
        const selfHpFrac = bot.hp / Math.max(1, bot.maxHp);
        const allyList = allies ? Array.from(allies) : [];
        const markedAlly = allyList.some(
          (a) =>
            a.team === bot.team &&
            a.id !== bot.id &&
            a.respawnTimer <= 0 &&
            Math.hypot(a.x - tg.x, a.z - tg.z) <= Math.max(1.5, tg.radius * 0.75)
        );
        const idMatchesTeam = tg.id.includes(`_${bot.team}_`);
        const isFriendlyTithe = markedAlly || idMatchesTeam;
        if (isFriendlyTithe && selfHpFrac > 0.5 && distToTg <= 10.0 && distToTg > 0.75) {
          if (distToTg > tg.radius * 0.55) {
            state.moveAngle = Math.atan2(tg.x - bot.x, tg.z - bot.z);
          }
          dodging = true;
          break;
        }
        if (distToTg > tg.radius + BOT_DODGE_CONFIG.radialPad) continue;
      }

      const isLineBossHazard =
        tg.kind === 'boss_molten_fissure' ||
        tg.kind === 'boss_cinder_lash' ||
        tg.kind === 'tidal_edict';
      const isConeBossHazard =
        tg.kind === 'boss_frost_breath' ||
        tg.kind === 'boss_bramble_roar' ||
        tg.kind === 'boss_cleave';

      if (isLineBossHazard) {
        const ang = tg.angle ?? 0;
        const len = tg.length ?? BOT_DODGE_CONFIG.defaultLineLength;
        const halfW = (tg.radius || BOT_DODGE_CONFIG.defaultLineRadius) + BOT_DODGE_CONFIG.lineHalfWidthPad;
        if (!isPointInsideLineHazard(bot.x, bot.z, tg.x, tg.z, ang, len, halfW)) continue;
      } else {
        const distToTg = Math.hypot(bot.x - tg.x, bot.z - tg.z);
        if (distToTg > tg.radius + BOT_DODGE_CONFIG.radialPad) continue;
        // Already safely behind an Ice Pillar during Skald-Vyr's Absolute Zero Breath
        if (
          tg.kind === 'boss_frost_breath' &&
          isPointBlockedByIcePillar(tg.x, tg.z, bot.x, bot.z, pillarList)
        ) {
          continue;
        }
      }

      // Skald-Vyr Absolute Zero Breath: actively duck behind the nearest standing Ice Pillar!
      if (tg.kind === 'boss_frost_breath' && pillarList.length > 0) {
        let bestCover: { x: number; z: number; dist: number } | null = null;
        for (const p of pillarList) {
          const pdx = p.x - tg.x;
          const pdz = p.z - tg.z;
          const plen = Math.hypot(pdx, pdz);
          if (plen < BOT_DODGE_CONFIG.iceCoverMinSep) continue;
          const coverX = p.x + (pdx / plen) * (p.radius + BOT_DODGE_CONFIG.iceCoverStandoff);
          const coverZ = p.z + (pdz / plen) * (p.radius + BOT_DODGE_CONFIG.iceCoverStandoff);
          if (!isWalkable(coverX, coverZ)) continue;
          const dBot = Math.hypot(coverX - bot.x, coverZ - bot.z);
          if (!bestCover || dBot < bestCover.dist) {
            bestCover = { x: coverX, z: coverZ, dist: dBot };
          }
        }
        if (bestCover && bestCover.dist <= BOT_DODGE_CONFIG.iceCoverMaxDist) {
          state.moveAngle = Math.atan2(bestCover.x - bot.x, bestCover.z - bot.z);
          dodging = true;
          break;
        }
      }

      let mem = state.telegraphDodgeDecisions.get(tg.id);
      if (!mem) {
        const dodgeProb = BOSS_TELEGRAPH_KINDS.has(tg.kind)
          ? Math.max(BOT_DODGE_CONFIG.bossDodgeChance, BOT_AI_CONFIG.telegraphDodgeChance)
          : BOT_AI_CONFIG.telegraphDodgeChance;
        const shouldDodge = this.rng() < dodgeProb;
        let dodgeAngle: number;
        if (isLineBossHazard) {
          const ang = tg.angle ?? 0;
          const rightX = Math.cos(ang);
          const rightZ = -Math.sin(ang);
          const sideSign = (bot.x - tg.x) * rightX + (bot.z - tg.z) * rightZ >= 0 ? 1 : -1;
          dodgeAngle = ang + sideSign * BOT_DODGE_CONFIG.lineEscapeRad;
        } else if (isConeBossHazard) {
          const aim = tg.angle ?? 0;
          const botAng = Math.atan2(bot.x - tg.x, bot.z - tg.z);
          let diff = botAng - aim;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          dodgeAngle = aim + (diff >= 0 ? 1 : -1) * BOT_DODGE_CONFIG.coneEscapeRad;
        } else if (tg.kind === 'boss_seismic_ring' && (tg.innerRadius ?? 0) > BOT_DODGE_CONFIG.seismicInnerMin) {
          // Step inward into safe pocket if closer to center, otherwise step away
          const distToTg = Math.hypot(bot.x - tg.x, bot.z - tg.z);
          dodgeAngle =
            distToTg < (tg.innerRadius ?? 0) + BOT_DODGE_CONFIG.seismicInnerPad
              ? Math.atan2(tg.x - bot.x, tg.z - bot.z)
              : Math.atan2(bot.x - tg.x, bot.z - tg.z);
        } else {
          const awayAng = Math.atan2(bot.x - tg.x, bot.z - tg.z);
          const sideOffset = (this.rng() < BOT_AI_CONFIG.telegraphDodgeChance ? 1 : -1) * BOT_DODGE_CONFIG.sideStepRad;
          dodgeAngle = awayAng + sideOffset;
        }
        mem = { shouldDodge, dodgeAngle };
        state.telegraphDodgeDecisions.set(tg.id, mem);
        if (shouldDodge && state.reactionTimer <= 0 && !BOSS_TELEGRAPH_KINDS.has(tg.kind)) {
          state.reactionTimer = randomRange(
            BOT_AI_CONFIG.reactionMinSec,
            BOT_AI_CONFIG.reactionMaxSec,
            this.rng
          );
        }
      }

      if (mem.shouldDodge && (BOSS_TELEGRAPH_KINDS.has(tg.kind) || state.reactionTimer <= 0)) {
        state.moveAngle = mem.dodgeAngle;
        dodging = true;
        break;
      }
    }

    // 3. Target acquisition & reaction buffer on target switch
    const atk = escaping ? null : decision.attackTarget;
    const nextTargetKey = atk
      ? `${Math.round(atk.x / 3)},${Math.round(atk.z / 3)}`
      : null;

    if (nextTargetKey !== state.lastTargetKey) {
      state.lastTargetKey = nextTargetKey;
      if (nextTargetKey !== null) {
        state.reactionTimer = Math.max(
          state.reactionTimer,
          randomRange(BOT_AI_CONFIG.reactionMinSec, BOT_AI_CONFIG.reactionMaxSec, this.rng)
        );
        state.currentAimJitterRad = sampleAimJitterRad(this.rng);
        state.aimJitterRefreshTimer = BOT_MOVE_CONFIG.aimJitterRefreshFirstSec;
      }
    }

    // Periodically refresh subtle aim drift while dueling
    if (state.aimJitterRefreshTimer <= 0) {
      state.currentAimJitterRad = sampleAimJitterRad(this.rng);
      state.aimJitterRefreshTimer = randomRange(
        BOT_MOVE_CONFIG.aimJitterRefreshMinSec,
        BOT_MOVE_CONFIG.aimJitterRefreshMaxSec,
        this.rng
      );
    }

    // Clear ability inputs by default every tick
    input.primaryAttack = false;
    input.abilityQ = false;
    input.abilityW = false;
    input.abilityE = false;
    input.abilityR = false;

    // 4. Dedicated triage support decision loop for Sister Bedpania
    if (bot.heroClass === 'bedpania') {
      const sup = decision.supportTarget ?? null;
      const selfHpFrac = bot.hp / Math.max(1, bot.maxHp);
      const selfDebuffed =
        bot.activeBuffs.chilled > 0 ||
        bot.activeBuffs.burning > 0 ||
        (bot.armorShredTimer ?? 0) > 0;

      if (atk) {
        const rawAng = Math.atan2(atk.x - bot.x, atk.z - bot.z);
        const jitteredAng = rawAng + state.currentAimJitterRad;
        const dist = Math.max(0.5, atk.dist);
        input.aimAngle = jitteredAng;
        input.aimWorldX = bot.x + Math.sin(jitteredAng) * dist;
        input.aimWorldZ = bot.z + Math.cos(jitteredAng) * dist;
        if (state.reactionTimer <= 0 && atk.dist <= BOT_KIT_CONFIG.healerAttackRange) {
          input.primaryAttack = true;
        }
        if (!dodging) {
          const desiredDist = BOT_KIT_CONFIG.healerDesiredDist;
          if (atk.dist < desiredDist - BOT_KIT_CONFIG.healerBackpedalSlack) {
            state.moveAngle = rawAng + Math.PI;
          } else if (!sup && atk.dist > desiredDist + BOT_KIT_CONFIG.healerAdvanceSlack) {
            state.moveAngle = routeHeadingTo(atk.x, atk.z);
          }
        }
      }

      if (state.reactionTimer <= 0 && state.abilityGapTimer <= 0) {
        let castUsed = false;
        const stacks = bot.hiccupStacks ?? 0;

        // Priority 1: Emergency Ward (R) when ally or self drops to critical HP
        if (
          !castUsed &&
          bot.level >= LEVEL_SCALING_CONFIG.ultimateUnlockLevel &&
          bot.cooldowns.r <= 0 &&
          ((sup && sup.isCritical && sup.dist <= BOT_KIT_CONFIG.healerEmergencyRange) || (selfHpFrac <= BOT_KIT_CONFIG.healerSelfCritHp && Boolean(atk)))
        ) {
          const tx = sup && sup.isCritical && sup.dist <= BOT_KIT_CONFIG.healerEmergencyRange ? sup.x : bot.x;
          const tz = sup && sup.isCritical && sup.dist <= BOT_KIT_CONFIG.healerEmergencyRange ? sup.z : bot.z;
          input.aimAngle = Math.atan2(tx - bot.x, tz - bot.z);
          input.aimWorldX = tx;
          input.aimWorldZ = tz;
          input.abilityR = true;
          castUsed = true;
        }
        // Priority 2: Starchy Bandage Wrap (W) reactively on low-HP or debuffed ally (or self)
        else if (
          !castUsed &&
          bot.cooldowns.w <= 0 &&
          ((sup && sup.dist <= BOT_KIT_CONFIG.healerAllyRange && (sup.hpFrac <= BOT_KIT_CONFIG.healerWrapAllyHp || sup.hasDebuff)) ||
            selfHpFrac <= BOT_KIT_CONFIG.healerSelfWrapHp ||
            selfDebuffed)
        ) {
          const wrapAlly = Boolean(
            sup && sup.dist <= BOT_KIT_CONFIG.healerAllyRange && (sup.hpFrac <= BOT_KIT_CONFIG.healerWrapAllyHp || sup.hasDebuff)
          );
          const tx = wrapAlly && sup ? sup.x : bot.x;
          const tz = wrapAlly && sup ? sup.z : bot.z;
          input.aimAngle = Math.atan2(tx - bot.x, tz - bot.z);
          input.aimWorldX = tx;
          input.aimWorldZ = tz;
          input.abilityW = true;
          castUsed = true;
        }
        // Priority 3: Bedside Manner (E) held for melee peel against divers
        else if (!castUsed && bot.cooldowns.e <= 0 && atk && atk.dist <= BOT_KIT_CONFIG.healerPeelRange) {
          const rawAng = Math.atan2(atk.x - bot.x, atk.z - bot.z);
          input.aimAngle = rawAng;
          input.aimWorldX = atk.x;
          input.aimWorldZ = atk.z;
          input.abilityE = true;
          castUsed = true;
        }
        // Priority 4: Poultice Splash (Q) onto wounded teammate cluster or enemy pack (respecting 2-stack hiccup pacing)
        else if (!castUsed && bot.cooldowns.q <= 0) {
          if (sup && sup.dist <= BOT_KIT_CONFIG.healerSplashRange && sup.hpFrac <= BOT_KIT_CONFIG.healerSplashAllyHp) {
            input.aimAngle = Math.atan2(sup.x - bot.x, sup.z - bot.z);
            input.aimWorldX = sup.x;
            input.aimWorldZ = sup.z;
            input.abilityQ = true;
            castUsed = true;
          } else if (selfHpFrac <= BOT_KIT_CONFIG.healerSelfSplashHp) {
            input.aimWorldX = bot.x;
            input.aimWorldZ = bot.z;
            input.abilityQ = true;
            castUsed = true;
          } else if (atk && atk.dist <= BOT_KIT_CONFIG.healerEnemySplashRange && stacks < BOT_KIT_CONFIG.healerMaxHiccupStacks) {
            input.aimWorldX = atk.x;
            input.aimWorldZ = atk.z;
            input.abilityQ = true;
            castUsed = true;
          }
        }

        if (castUsed) {
          state.abilityGapTimer = randomRange(
            BOT_AI_CONFIG.abilityGapMinSec,
            BOT_AI_CONFIG.abilityGapMaxSec,
            this.rng
          );
          state.currentAimJitterRad = sampleAimJitterRad(this.rng);
        }
      }

      state.moveAngle = steerAroundObstacles(bot.x, bot.z, state.moveAngle, state, isWalkable, dt);
      input.moveX = Math.sin(state.moveAngle);
      input.moveZ = Math.cos(state.moveAngle);
      if (!input.primaryAttack && !input.abilityQ && !input.abilityW && !input.abilityE && !input.abilityR) {
        input.aimAngle = state.moveAngle;
      }
      return;
    }

    if (atk) {
      const kit = HERO_BOT_KITS[bot.heroClass] ?? {
        primaryRange: 10.5,
        qRange: BOT_KIT_CONFIG.defaultQRange,
        wRange: BOT_KIT_CONFIG.eRange,
        rRange: BOT_KIT_CONFIG.ultRange,
        desiredDist: BOT_KIT_CONFIG.meleeDesiredDist[bot.heroClass] ?? BOT_KIT_CONFIG.defaultDesiredDist,
        backpedalSlack: BOT_KIT_CONFIG.backpedalSlack,
      };
      const rawAng = Math.atan2(atk.x - bot.x, atk.z - bot.z);
      const jitteredAng = rawAng + state.currentAimJitterRad;
      const dist = Math.max(0.5, atk.dist);
      input.aimAngle = jitteredAng;
      input.aimWorldX = bot.x + Math.sin(jitteredAng) * dist;
      input.aimWorldZ = bot.z + Math.cos(jitteredAng) * dist;

      // Wait out the 280-450ms human reaction buffer before opening fire or casting
      if (state.reactionTimer <= 0) {
        if (atk.dist <= kit.primaryRange + 1.2) {
          input.primaryAttack = true;
        }

        // Enforce 0.9s-1.4s minimum gap between consecutive ability casts (no instant Q->W->R combos)
        if (state.abilityGapTimer <= 0) {
          let castUsed = false;
          const slot2 = secondAbilitySlot(bot.heroClass);
          const sneakStealthed = bot.heroClass === 'sneaksworth' && (bot.stealthTimer ?? 0) > 0;
          const preferBarnabyStamp =
            bot.heroClass === 'barnaby' &&
            bot.cooldowns.w <= 0 &&
            ((bot.auditStrikeTimer ?? 0) > 0 ||
              (atk.dist <= kit.wRange &&
                ((bot.internGrievanceStacks ?? 0) >= 2 || atk.dist <= 4.5)));

          if (
            !castUsed &&
            Boolean(atk.useUltimate) &&
            bot.level >= LEVEL_SCALING_CONFIG.ultimateUnlockLevel &&
            bot.cooldowns.r <= 0 &&
            atk.dist <= kit.rRange
          ) {
            input.abilityR = true;
            castUsed = true;
          } else if (
            !castUsed &&
            bot.heroClass === 'vaelen' &&
            bot.cooldowns.e <= 0 &&
            ((bot.selfBurnStacks ?? 0) >= BOT_KIT_CONFIG.vaelenEBurnStacks ||
              bot.hp < bot.maxHp * BOT_KIT_CONFIG.vaelenEHpFrac)
          ) {
            input.abilityE = true;
            castUsed = true;
          } else if (
            !castUsed &&
            bot.heroClass === 'sneaksworth' &&
            bot.cooldowns.w <= 0 &&
            ((!sneakStealthed && atk.dist <= 9.0 && atk.dist > 4.2) ||
              atk.dist <= kit.wRange ||
              bot.hp < bot.maxHp * 0.45)
          ) {
            input.abilityW = true;
            castUsed = true;
          } else if (
            !castUsed &&
            bot.heroClass === 'lyra' &&
            bot.cooldowns.w <= 0 &&
            atk.dist < kit.desiredDist
          ) {
            // Fungalina vaults away from diving threats while keeping aim on target
            input.abilityW = true;
            castUsed = true;
          } else if (!castUsed && preferBarnabyStamp) {
            input.abilityW = true;
            castUsed = true;
          } else if (
            !castUsed &&
            bot.cooldowns.q <= 0 &&
            atk.dist <= kit.qRange
          ) {
            input.abilityQ = true;
            castUsed = true;
          } else if (
            !castUsed &&
            bot.heroClass === 'vaelen' &&
            bot.cooldowns.w <= 0 &&
            atk.dist <= kit.wRange
          ) {
            input.abilityW = true;
            castUsed = true;
          } else if (
            !castUsed &&
            bot.heroClass !== 'vaelen' &&
            bot.heroClass !== 'lyra' &&
            bot.cooldowns[slot2] <= 0 &&
            atk.dist <= (bot.heroClass === 'mirella' ? Math.max(kit.wRange, 2.5) : kit.wRange) &&
            (bot.heroClass !== 'mirella' || atk.dist >= 2.2)
          ) {
            // Wave 4 Q11: six heroes moved their second ability from E to the W (RMB) slot
            if (slot2 === 'w') input.abilityW = true;
            else input.abilityE = true;
            castUsed = true;
          }

          if (castUsed) {
            state.abilityGapTimer = randomRange(
              BOT_AI_CONFIG.abilityGapMinSec,
              BOT_AI_CONFIG.abilityGapMaxSec,
              this.rng
            );
            // Re-sample aim jitter after an ability cast
            state.currentAimJitterRad = sampleAimJitterRad(this.rng);
          }
        }
      }

      if (!dodging) {
        let desiredDist = kit.desiredDist;
        if (bot.heroClass === 'sneaksworth' && (bot.stealthTimer ?? 0) > 0) {
          desiredDist = 2.0;
        } else if (bot.heroClass === 'reginald' && (bot.hoardStacks ?? 0) >= 2) {
          desiredDist = 2.6;
        }
        if (bot.heroClass === 'lyra' && input.abilityW) {
          state.moveAngle = rawAng + Math.PI;
        } else if (atk.dist > desiredDist) {
          state.moveAngle = routeHeadingTo(atk.x, atk.z);
        } else if (atk.dist < desiredDist - kit.backpedalSlack) {
          state.moveAngle = rawAng + Math.PI;
        }
      }
    } else if (
      state.reactionTimer <= 0 &&
      state.abilityGapTimer <= 0 &&
      bot.heroClass === 'vaelen' &&
      bot.cooldowns.e <= 0 &&
      (bot.selfBurnStacks ?? 0) >= BOT_KIT_CONFIG.vaelenIdleEBurnStacks &&
      bot.hp < bot.maxHp * BOT_KIT_CONFIG.vaelenIdleEHpFrac
    ) {
      input.abilityE = true;
      state.abilityGapTimer = randomRange(
        BOT_AI_CONFIG.abilityGapMinSec,
        BOT_AI_CONFIG.abilityGapMaxSec,
        this.rng
      );
    }

    // Steer round walls and obstacles (keeps to one side so the bot never ping-pongs against a wide wall)
    state.moveAngle = steerAroundObstacles(bot.x, bot.z, state.moveAngle, state, isWalkable, dt);

    input.moveX = Math.sin(state.moveAngle);
    input.moveZ = Math.cos(state.moveAngle);
    if (!input.primaryAttack && !input.abilityQ && !input.abilityW && !input.abilityE && !input.abilityR) {
      input.aimAngle = state.moveAngle;
    }
  }
}
