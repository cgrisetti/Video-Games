import {
  TILE_WORLD_SIZE,
  type PlayerState,
  type TeamId,
  type TileData,
  type TileOwner,
} from '../../../shared/protocol.js';
import { LEVEL_SCALING_CONFIG } from '../../../shared/balanceConfig.js';
import { ACT2_START_SEC } from '../../../shared/balance/pacing.js';
import { isSpineLandmarkTile } from './MapGridAndSpineBuilder.js';
import { isConcealedFrom, isPvpDamageEnabled } from './teamRules.js';

/** Banner turret durability: ~4.1x the 170 HP hero average (see docs in the 7-upgrades plan). */
export const BANNER_MAX_HP = 700;
export const TURF_SPEED_MULTIPLIER = 1.15;
export const DRIP_INTERVAL_SEC = 5.0;
export const DRIP_GOLD_PER_TILE: number = LEVEL_SCALING_CONFIG.dripGoldPerTile;
export const DRIP_XP_PER_TILE: number = LEVEL_SCALING_CONFIG.dripXpPerTile;

// --- Banner turret (ballista) tuning ---
export const TURRET_RANGE = 13.5;
/** Seconds between bolts. */
export const TURRET_COOLDOWN = 1.6;
/** Bolt damage to heroes at the start of Act 2 (4:30), growing per minute after that. */
export const TURRET_BASE_DAMAGE = 24;
export const TURRET_DAMAGE_PER_MIN = 2;
export const TURRET_DAMAGE_GROWTH_START_SEC = ACT2_START_SEC;
/** Each consecutive hit on the same hero does 25% more, capped at 3x. */
export const TURRET_RAMP_PER_HIT = 0.25;
export const TURRET_RAMP_CAP = 3;
/** The ramp resets after this long without hitting the hero. */
export const TURRET_HEAT_RESET_SEC = 3;
/** Flat bolt damage to mobs and patrol-wave units. */
export const TURRET_MOB_DAMAGE = 30;
/** How fast the ballista turns (radians/sec) and how well aligned it must be to fire. */
export const TURRET_TURN_RATE = 4.2;
export const TURRET_FIRE_TOLERANCE = 0.21;
/** Bolts leave from the muzzle tip, this far out from the banner along the ballista's facing. */
export const TURRET_MUZZLE_OFFSET = 1.6;
/** An enemy hero who hit an allied hero this recently is "aggressing" and gets shot first. */
export const TURRET_AGGRO_MEMORY_SEC = 1.0;

export interface BannerDamageResult {
  damaged: boolean;
  flipped: boolean;
  newOwner: TileOwner;
  killerTeam: TeamId;
}

export interface TurretShotEvent {
  tile: TileData;
  /** Muzzle tip the bolt leaves from. */
  originX: number;
  originZ: number;
  targetKind: 'hero' | 'enemy';
  targetId: string;
  targetX: number;
  targetZ: number;
  damage: number;
  owningTeam: TeamId;
}

/** A turret just locked onto a hero (used for the warning sound and flash). */
export interface TurretLockEvent {
  tile: TileData;
  heroId: string;
  owningTeam: TeamId;
}

/** Minimal mob view the turret needs. */
export interface TurretMobLike {
  id: string;
  x: number;
  z: number;
  hp: number;
  isBoss?: boolean;
  leashing?: boolean;
}

/** attackerId -> the allied-of-turret hero they last damaged and when (match seconds). */
export type HeroAggressionLog = Map<string, { victimId: string; at: number }>;

export interface TerritoryTickResult {
  tilesOwned: Record<TeamId, number>;
  dripTriggered: boolean;
  goldPerTile: number;
  xpPerTile: number;
  turretShots: TurretShotEvent[];
  turretLocks: TurretLockEvent[];
  nextDripTimer: number;
}

/** Server-only per-turret memory (ramp timing). Keyed by the tile object. */
const turretMemory = new WeakMap<TileData, { lastHeroHitAt: number }>();

/** Bolt damage to a hero for this match time and ramp count (heat = hits already landed). */
export function computeTurretHeroDamage(elapsedSec: number, heat: number): number {
  const minutes = Math.max(0, elapsedSec - TURRET_DAMAGE_GROWTH_START_SEC) / 60;
  const base = TURRET_BASE_DAMAGE + TURRET_DAMAGE_PER_MIN * minutes;
  const ramp = Math.min(TURRET_RAMP_CAP, 1 + TURRET_RAMP_PER_HIT * Math.max(0, heat));
  return Math.round(base * ramp);
}

function wrapAngle(a: number): number {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

/**
 * Claims an unclaimed (or target) non-fountain, non-collapsed tile for the given team
 * and deploys a BANNER_MAX_HP Team Banner at tile.bannerX / tile.bannerZ.
 */
export function claimTileForTeam(tile: TileData, team: TeamId): boolean {
  if (isSpineLandmarkTile(tile) || tile.collapseState === 'collapsed') {
    return false;
  }
  tile.owner = team;
  tile.bannerMaxHp = BANNER_MAX_HP;
  tile.bannerHp = BANNER_MAX_HP;
  tile.turretCooldown = 0.8;
  tile.turretTargetId = null;
  tile.turretTargetKind = null;
  tile.turretHeat = 0;
  return true;
}

/**
 * Damages an enemy Team Banner. When HP hits 0, flips tile ownership to the attacking team
 * and spawns a fresh full-HP banner for the conquerors.
 */
export function damageTileBanner(
  tile: TileData,
  amount: number,
  attackerTeam: TeamId
): BannerDamageResult {
  if (
    isSpineLandmarkTile(tile) ||
    tile.owner === 'neutral' ||
    tile.owner === attackerTeam ||
    tile.bannerHp <= 0 ||
    tile.collapseState === 'collapsed'
  ) {
    return {
      damaged: false,
      flipped: false,
      newOwner: tile.owner,
      killerTeam: attackerTeam,
    };
  }

  tile.bannerHp = Math.max(0, tile.bannerHp - Math.max(0, amount));
  if (tile.bannerHp <= 0) {
    tile.owner = attackerTeam;
    tile.bannerMaxHp = BANNER_MAX_HP;
    tile.bannerHp = BANNER_MAX_HP;
    tile.turretCooldown = 1.0;
    tile.turretTargetId = null;
    tile.turretTargetKind = null;
    tile.turretHeat = 0;
    return {
      damaged: true,
      flipped: true,
      newOwner: attackerTeam,
      killerTeam: attackerTeam,
    };
  }

  return {
    damaged: true,
    flipped: false,
    newOwner: tile.owner,
    killerTeam: attackerTeam,
  };
}

export function findTileAtWorldPos(
  tiles: Iterable<TileData>,
  wx: number,
  wz: number
): TileData | null {
  const half = TILE_WORLD_SIZE / 2;
  for (const tile of tiles) {
    const cx = tile.gridX * TILE_WORLD_SIZE;
    const cz = tile.gridZ * TILE_WORLD_SIZE;
    if (Math.abs(wx - cx) <= half && Math.abs(wz - cz) <= half) {
      return tile;
    }
  }
  return null;
}

/**
 * Returns +15% Turf Highway speed multiplier when standing on an active tile owned by player's team.
 */
export function getTurfSpeedMultiplier(
  player: { x: number; z: number; team: TeamId },
  tiles: Iterable<TileData>
): number {
  const tile = findTileAtWorldPos(tiles, player.x, player.z);
  if (tile && tile.collapseState !== 'collapsed' && tile.owner === player.team) {
    return TURF_SPEED_MULTIPLIER;
  }
  return 1.0;
}

/**
 * Ticks claimed tile ownership counts, passive Gold/XP drip timer, and Banner Turret targeting.
 *
 * Turret target order (LoL/Dota tower rules):
 *  1. an enemy hero who just damaged an allied hero in range (switches at once);
 *  2. the closest mob or patrol-wave unit in range;
 *  3. the closest enemy hero in range.
 * Otherwise a turret keeps its current target while it stays valid.
 * Heroes are only targeted while PvP is on (Act 2+). Mobs are targeted from Act 1.
 */
export function stepTerritoryTick(params: {
  dt: number;
  dripTimer: number;
  tiles: Iterable<TileData>;
  players: Iterable<PlayerState>;
  enemies?: Iterable<TurretMobLike>;
  elapsedSec?: number;
  aggression?: HeroAggressionLog;
  pvpEnabled?: boolean;
}): TerritoryTickResult {
  const { dt, dripTimer, tiles, players } = params;
  const elapsedSec = params.elapsedSec ?? 0;
  const playerList = Array.from(players);
  const mobList = params.enemies ? Array.from(params.enemies) : [];
  const aggression = params.aggression;
  const pvpOn = params.pvpEnabled ?? isPvpDamageEnabled();
  const tilesOwned: Record<TeamId, number> = { crimson: 0, cobalt: 0 };
  const turretShots: TurretShotEvent[] = [];
  const turretLocks: TurretLockEvent[] = [];

  for (const tile of tiles) {
    if (tile.collapseState === 'collapsed') continue;
    if (tile.owner !== 'crimson' && tile.owner !== 'cobalt') continue;

    const owningTeam = tile.owner;
    tilesOwned[owningTeam] += 1;

    if (tile.bannerHp <= 0) {
      tile.turretTargetId = null;
      tile.turretTargetKind = null;
      continue;
    }
    tile.turretCooldown = Math.max(0, tile.turretCooldown - dt);

    const bx = tile.gridX * TILE_WORLD_SIZE + tile.bannerX;
    const bz = tile.gridZ * TILE_WORLD_SIZE + tile.bannerZ;
    const inRange = (x: number, z: number) => Math.hypot(x - bx, z - bz) <= TURRET_RANGE;

    const heroValid = (p: PlayerState): boolean =>
      pvpOn &&
      p.team !== owningTeam &&
      p.respawnTimer <= 0 &&
      !p.extracted &&
      !p.isPlacingTile &&
      !isConcealedFrom(p, bx, bz) &&
      inRange(p.x, p.z);
    const mobValid = (m: TurretMobLike): boolean =>
      m.hp > 0 && !m.isBoss && !m.leashing && inRange(m.x, m.z);

    // 1. Enemy hero hurting an allied hero in range
    let aggressor: PlayerState | null = null;
    if (pvpOn && aggression) {
      for (const p of playerList) {
        if (!heroValid(p)) continue;
        const rec = aggression.get(p.id);
        if (!rec || elapsedSec - rec.at > TURRET_AGGRO_MEMORY_SEC) continue;
        const victim = playerList.find((v) => v.id === rec.victimId);
        if (!victim || victim.team !== owningTeam || victim.respawnTimer > 0) continue;
        if (Math.hypot(victim.x - bx, victim.z - bz) > TURRET_RANGE + 2) continue;
        aggressor = p;
        break;
      }
    }

    let targetKind: 'hero' | 'enemy' | null = null;
    let targetId: string | null = null;
    let tx = 0;
    let tz = 0;

    if (aggressor) {
      targetKind = 'hero';
      targetId = aggressor.id;
      tx = aggressor.x;
      tz = aggressor.z;
    } else {
      // Keep the current target while it stays valid
      if (tile.turretTargetKind === 'hero' && tile.turretTargetId) {
        const cur = playerList.find((p) => p.id === tile.turretTargetId);
        if (cur && heroValid(cur)) {
          targetKind = 'hero';
          targetId = cur.id;
          tx = cur.x;
          tz = cur.z;
        }
      } else if (tile.turretTargetKind === 'enemy' && tile.turretTargetId) {
        const cur = mobList.find((m) => m.id === tile.turretTargetId);
        if (cur && mobValid(cur)) {
          targetKind = 'enemy';
          targetId = cur.id;
          tx = cur.x;
          tz = cur.z;
        }
      }
      // 2. Closest mob, then 3. closest enemy hero
      if (!targetKind) {
        let best = Infinity;
        for (const m of mobList) {
          if (!mobValid(m)) continue;
          const d = Math.hypot(m.x - bx, m.z - bz);
          if (d < best) {
            best = d;
            targetKind = 'enemy';
            targetId = m.id;
            tx = m.x;
            tz = m.z;
          }
        }
      }
      if (!targetKind) {
        let best = Infinity;
        for (const p of playerList) {
          if (!heroValid(p)) continue;
          const d = Math.hypot(p.x - bx, p.z - bz);
          if (d < best) {
            best = d;
            targetKind = 'hero';
            targetId = p.id;
            tx = p.x;
            tz = p.z;
          }
        }
      }
    }

    // Ramp bookkeeping: a new target (or a long gap) resets the heat
    const mem = turretMemory.get(tile) ?? { lastHeroHitAt: -999 };
    turretMemory.set(tile, mem);
    const switched = targetId !== (tile.turretTargetId ?? null);
    if (switched || targetKind !== 'hero' || elapsedSec - mem.lastHeroHitAt > TURRET_HEAT_RESET_SEC) {
      tile.turretHeat = 0;
    }
    if (switched && targetKind === 'hero' && targetId) {
      turretLocks.push({ tile, heroId: targetId, owningTeam });
    }
    tile.turretTargetId = targetId;
    tile.turretTargetKind = targetKind;

    if (!targetKind || !targetId) continue;

    // Turn the ballista toward the target at a capped rate
    const desiredYaw = Math.atan2(tx - bx, tz - bz);
    const yaw = tile.turretYaw ?? desiredYaw;
    const diff = wrapAngle(desiredYaw - yaw);
    const maxStep = TURRET_TURN_RATE * dt;
    const newYaw = Math.abs(diff) <= maxStep ? desiredYaw : wrapAngle(yaw + Math.sign(diff) * maxStep);
    tile.turretYaw = newYaw;

    if (tile.turretCooldown > 0) continue;
    if (Math.abs(wrapAngle(desiredYaw - newYaw)) > TURRET_FIRE_TOLERANCE) continue;

    let damage = TURRET_MOB_DAMAGE;
    if (targetKind === 'hero') {
      damage = computeTurretHeroDamage(elapsedSec, tile.turretHeat ?? 0);
      tile.turretHeat = (tile.turretHeat ?? 0) + 1;
      mem.lastHeroHitAt = elapsedSec;
    }
    tile.turretCooldown = TURRET_COOLDOWN;
    tile.turretShotSeq = (tile.turretShotSeq ?? 0) + 1;
    turretShots.push({
      tile,
      originX: bx + Math.sin(newYaw) * TURRET_MUZZLE_OFFSET,
      originZ: bz + Math.cos(newYaw) * TURRET_MUZZLE_OFFSET,
      targetKind,
      targetId,
      targetX: tx,
      targetZ: tz,
      damage,
      owningTeam,
    });
  }

  let nextDripTimer = dripTimer - dt;
  let dripTriggered = false;
  if (nextDripTimer <= 0) {
    nextDripTimer = Math.max(0.25, nextDripTimer + DRIP_INTERVAL_SEC);
    dripTriggered = tilesOwned.crimson > 0 || tilesOwned.cobalt > 0;
  }

  return {
    tilesOwned,
    dripTriggered,
    goldPerTile: DRIP_GOLD_PER_TILE,
    xpPerTile: DRIP_XP_PER_TILE,
    turretShots,
    turretLocks,
    nextDripTimer,
  };
}
