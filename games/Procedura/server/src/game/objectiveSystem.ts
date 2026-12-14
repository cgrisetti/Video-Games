import {
  TILE_WORLD_SIZE,
  type BoardingPassState,
  type DeckThemeId,
  type GroundTelegraphState,
  type ObjectiveKind,
  type ObjectiveState,
  type PlayerState,
  type TeamId,
  type TileData,
  type WorldBossId,
} from '../../../shared/protocol.js';
import { getWorldBossById } from '../../../shared/worldBosses.js';
import { isSpineLandmarkTile } from './MapGridAndSpineBuilder.js';

// Objective timing lives in shared/balance/pacing.ts.
import { OBJECTIVE_TIMES, OBJECTIVE_TELEGRAPH_SEC, MINIBOSS_SPAWN_SEC } from '../../../shared/balance/pacing.js';
export const MINIBOSS_TELEGRAPH_SEC = 15; // 11:45 — 15s World Boss telegraph at (0,0)
export const BOARDING_PASS_PICKUP_RADIUS = 2.5;
export const BOSS_BOARDING_WINDOW_SEC = 20.0;

export const WORLD_BOSS_COMBAT_CONFIG = {
  // Grommak the Ironhide Ogre
  grommakClubSlamWindupSec: 1.4,
  grommakClubSlamRadius: 7.4,
  grommakClubSlamDamage: 54,
  grommakClubSlamKnockback: 6.2,
  grommakBrambleWindupSec: 1.1,
  grommakBrambleRadius: 10.5,
  grommakBrambleArcDeg: 38,
  grommakBrambleDamage: 38,
  grommakBrambleRootSec: 1.4,
  grommakCrackedArmorDurationSec: 4.0,

  // Balgorath, the Cinder-Scourge
  balgorathFissureWindupSec: 1.0,
  balgorathFissureDurationSec: 16.0,
  balgorathFissureLength: 10.5,
  balgorathFissureHalfWidth: 1.55,
  balgorathFissureTickDamage: 16,
  balgorathFissureTickIntervalSec: 0.75,
  balgorathGrievousBurnSec: 3.5,
  balgorathGrievousHealMult: 0.7, // -30% healing
  balgorathLashWindupSec: 1.2,
  balgorathLashRange: 14.5,
  balgorathLashHalfWidth: 1.65,
  balgorathLashDamage: 42,
  balgorathLashPullDist: 6.8,
  balgorathNovaWindupSec: 1.4,
  balgorathNovaRadius: 11.2,
  balgorathNovaBaseDamage: 44,
  balgorathNovaRampIntervalSec: 30.0,
  balgorathNovaRampPctPerStack: 0.2,

  // Skald-Vyr, the Hoarfrost Wyrm
  skaldPillarWindupSec: 1.0,
  skaldPillarRadius: 1.55,
  skaldPillarHp: 220,
  skaldPillarDropDamage: 28,
  skaldPillarDurationMs: 26000,
  skaldMaxPillars: 4,
  skaldBreathWindupSec: 1.6,
  skaldBreathRadius: 13.5,
  skaldBreathArcDeg: 95,
  skaldBreathDamage: 58,
  skaldBreathFreezeSec: 2.0,
  skaldGaleWindupSec: 1.2,
  skaldGaleRadius: 10.5,
  skaldGaleDamage: 30,
  skaldGaleKnockback: 7.4,

  // Emperor Brinemantle the Sodden
  brinemantleTidalWindupSec: 1.4,
  brinemantleTidalHalfWidth: 2.0,
  brinemantleTidalLength: 26.0,
  brinemantleTidalDamage: 52,
  brinemantleTidalKnockback: 6.0,
  brinemantleTidalChillSec: 1.5,
  brinemantleGraspWindupSec: 1.2,
  brinemantleGraspRadius: 2.8,
  brinemantleGraspDamage: 36,
  brinemantleGraspRootSec: 1.2,
  brinemantleTitheIntervalSec: 30.0,
  brinemantleTitheWindupSec: 1.6,
  brinemantleTitheRadius: 3.0,
  brinemantleTitheBaseDamage: 78,
  brinemantleTitheRampPctPerCast: 0.15,
} as const;

export function computeGildedTitheDamage(castIndex: number): number {
  const safeIndex = Math.max(0, Math.floor(castIndex));
  return Math.round(
    WORLD_BOSS_COMBAT_CONFIG.brinemantleTitheBaseDamage *
      (1 + safeIndex * WORLD_BOSS_COMBAT_CONFIG.brinemantleTitheRampPctPerCast)
  );
}

export interface IcePillarCover {
  id: string;
  x: number;
  z: number;
  radius: number;
  hp?: number;
}

/**
 * Computes armor damage multiplier for a World Boss:
 * - Grommak: +25% base armor (0.75x damage taken); cracks to -15% armor (1.15x damage taken) for 4s
 * - Skald-Vyr: +8% base scales (0.92x); cracks to -10% (1.10x) when staggered by Dragonslayer Ballista
 * - Balgorath: 1.0x (burst race)
 */
export function computeBossArmorMultiplier(
  worldBossId: WorldBossId | undefined,
  ironhideCracked: boolean
): number {
  if (!worldBossId) return 1.0;
  const def = getWorldBossById(worldBossId);
  if (ironhideCracked) {
    return Number((1 - def.stats.crackedArmorPct).toFixed(3));
  }
  return Number((1 - def.stats.baseArmorPct).toFixed(3));
}

/**
 * Computes Balgorath's escalating Superheated Nova damage & stack count (ramps every 30s alive).
 */
export function computeSuperheatedNova(elapsedAliveSec: number): {
  stacks: number;
  damage: number;
} {
  const stacks = Math.max(
    0,
    Math.floor(elapsedAliveSec / WORLD_BOSS_COMBAT_CONFIG.balgorathNovaRampIntervalSec)
  );
  const mult = 1 + stacks * WORLD_BOSS_COMBAT_CONFIG.balgorathNovaRampPctPerStack;
  return {
    stacks,
    damage: Math.round(WORLD_BOSS_COMBAT_CONFIG.balgorathNovaBaseDamage * mult),
  };
}

/**
 * Tests whether a target at (targetX, targetZ) is shielded from an origin (originX, originZ)
 * by any standing Ice Pillar (used for Skald-Vyr's Absolute Zero Breath & projectile cover).
 */
export function isPointBlockedByIcePillar(
  originX: number,
  originZ: number,
  targetX: number,
  targetZ: number,
  pillars: Iterable<IcePillarCover>,
  coverPad = 0.55
): IcePillarCover | null {
  const vx = targetX - originX;
  const vz = targetZ - originZ;
  const segLenSq = vx * vx + vz * vz;
  if (segLenSq < 1e-4) return null;
  const segLen = Math.sqrt(segLenSq);

  for (const pillar of pillars) {
    if (pillar.hp !== undefined && pillar.hp <= 0) continue;
    const px = pillar.x - originX;
    const pz = pillar.z - originZ;
    const proj = (px * vx + pz * vz) / segLenSq;
    if (proj <= 0.05 || proj >= 0.98) continue;
    const closestX = originX + vx * proj;
    const closestZ = originZ + vz * proj;
    const perpDist = Math.hypot(pillar.x - closestX, pillar.z - closestZ);
    const pillarDist = Math.hypot(px, pz);
    if (pillarDist < segLen && perpDist <= pillar.radius + coverPad) {
      return pillar;
    }
  }
  return null;
}

/**
 * Tests whether a point (px, pz) lies inside a line/fissure strip centered at (cx, cz)
 * rotated by `angle` (atan2(dx, dz) convention: forward = (sin(angle), cos(angle))).
 */
export function isPointInsideLineHazard(
  px: number,
  pz: number,
  cx: number,
  cz: number,
  angle: number,
  length: number,
  halfWidth: number
): boolean {
  const dx = px - cx;
  const dz = pz - cz;
  const fwdX = Math.sin(angle);
  const fwdZ = Math.cos(angle);
  const rightX = Math.cos(angle);
  const rightZ = -Math.sin(angle);
  const along = dx * fwdX + dz * fwdZ;
  const across = Math.abs(dx * rightX + dz * rightZ);
  return Math.abs(along) <= length * 0.5 && across <= halfWidth;
}

export interface BossArenaPreviewSpec {
  kind: GroundTelegraphState['kind'];
  x: number;
  z: number;
  radius: number;
  angle?: number;
  length?: number;
  color: string;
}

/**
 * Generates the 15-second ground warning & boss-specific arena hazard preview at (0,0).
 */
export function buildBossArenaPreviewSpecs(
  bossId: WorldBossId,
  centerX = 0,
  centerZ = 0
): BossArenaPreviewSpec[] {
  const def = getWorldBossById(bossId);
  const baseRing: BossArenaPreviewSpec = {
    kind: 'boss_arena_warning',
    x: centerX,
    z: centerZ,
    radius: 8.5,
    color: def.arenaPreviewColor,
  };

  if (bossId === 'balgorath') {
    return [
      baseRing,
      {
        kind: 'boss_arena_warning',
        x: centerX,
        z: centerZ,
        radius: 1.5,
        angle: Math.PI * 0.25,
        length: 14.0,
        color: '#ea580c',
      },
      {
        kind: 'boss_arena_warning',
        x: centerX,
        z: centerZ,
        radius: 1.5,
        angle: -Math.PI * 0.25,
        length: 14.0,
        color: '#ea580c',
      },
    ];
  }

  if (bossId === 'skald_vyr') {
    return [
      baseRing,
      {
        kind: 'boss_arena_warning',
        x: centerX - 6.0,
        z: centerZ - 4.0,
        radius: 2.2,
        color: '#7dd3fc',
      },
      {
        kind: 'boss_arena_warning',
        x: centerX + 6.0,
        z: centerZ - 4.0,
        radius: 2.2,
        color: '#7dd3fc',
      },
      {
        kind: 'boss_arena_warning',
        x: centerX,
        z: centerZ + 6.5,
        radius: 2.2,
        color: '#7dd3fc',
      },
    ];
  }

  if (bossId === 'brinemantle') {
    return [
      baseRing,
      {
        kind: 'boss_arena_warning',
        x: centerX,
        z: centerZ,
        radius: 2.0,
        angle: 0,
        length: 22.0,
        color: '#2dd4bf',
      },
      {
        kind: 'boss_arena_warning',
        x: centerX,
        z: centerZ,
        radius: 3.0,
        color: '#facc15',
      },
    ];
  }

  return [
    baseRing,
    {
      kind: 'boss_arena_warning',
      x: centerX,
      z: centerZ,
      radius: 4.2,
      color: '#4ade80',
    },
  ];
}

export const OBJECTIVE_KINDS: readonly ObjectiveKind[] = [
  'tax_carriage',
  'alchemical_vault',
  'cursed_idol',
];

export const OBJECTIVE_METADATA: Record<
  ObjectiveKind,
  { name: string; description: string; maxHp: number }
> = {
  tax_carriage: {
    name: 'Royal Tax Carriage',
    description: 'Shatter the armored bullion convoy before rivals seize its tribute!',
    maxHp: 750,
  },
  alchemical_vault: {
    name: 'Alchemical Vault',
    description: 'Crack the volatile Arcane Strongbox for Gold, XP, and combat fury!',
    maxHp: 750,
  },
  cursed_idol: {
    name: 'Cursed Idol',
    description: 'Topple the Obsidian Totem to claim a team-wide haste & might blessing!',
    maxHp: 750,
  },
};

export type DeckObjectiveTwistId =
  | 'weald_briar_canopy'
  | 'ironpeak_cinder_pulse'
  | 'frostpeak_rime_squall'
  | 'sunken_gilded_tide';

export interface DeckObjectiveTwistSpec {
  readonly id: DeckObjectiveTwistId;
  readonly deckId: DeckThemeId;
  readonly label: string;
  readonly summary: string;
  readonly auraRadius: number;
  readonly pulseIntervalSec: number;
  readonly hazardDamage: number;
  /** Strictly canonical CHILL_SLOW_MULT (0.72) chill duration when > 0. */
  readonly appliesChillSec: number;
  readonly appliesRevealSec: number;
  readonly knockbackDist: number;
  readonly bonusGoldPerHero: number;
  readonly bonusXpPerHero: number;
  readonly bonusBuffKind: 'damage' | 'speed' | 'shield';
  readonly bonusBuffSec: number;
  readonly color: string;
}

/**
 * Per-deck tactical twists layered onto Act 2 Global Objectives while strictly preserving
 * Q1 OBJECTIVE_TIMES = [300, 450, 600] and telemetry pacing thresholds.
 */
export const DECK_OBJECTIVE_TWISTS: Readonly<Record<DeckThemeId, DeckObjectiveTwistSpec>> = {
  emerald_weald: {
    id: 'weald_briar_canopy',
    deckId: 'emerald_weald',
    label: 'Briar Canopy Veil',
    summary: 'Thorny canopy pulses reveal stealth within 7.5u (+20 XP & +4s Haste on claim).',
    auraRadius: 7.5,
    pulseIntervalSec: 3.5,
    hazardDamage: 6,
    appliesChillSec: 0,
    appliesRevealSec: 2.0,
    knockbackDist: 0,
    bonusGoldPerHero: 0,
    bonusXpPerHero: 20,
    bonusBuffKind: 'speed',
    bonusBuffSec: 4.0,
    color: '#4ade80',
  },
  ironpeak_delve: {
    id: 'ironpeak_cinder_pulse',
    deckId: 'ironpeak_delve',
    label: 'Forge-Slag Pulse',
    summary: 'Superheated slag pulses scorch close attackers (+25g & +4s Weapon Fury on claim).',
    auraRadius: 7.0,
    pulseIntervalSec: 3.5,
    hazardDamage: 10,
    appliesChillSec: 0,
    appliesRevealSec: 0,
    knockbackDist: 0,
    bonusGoldPerHero: 25,
    bonusXpPerHero: 0,
    bonusBuffKind: 'damage',
    bonusBuffSec: 4.0,
    color: '#f97316',
  },
  frostpeak_spire: {
    id: 'frostpeak_rime_squall',
    deckId: 'frostpeak_spire',
    label: 'Glacial Rime Squall',
    summary: 'Freezing squalls Chill nearby heroes (-28% move; +5s Aegis Shield on claim).',
    auraRadius: 7.5,
    pulseIntervalSec: 3.5,
    hazardDamage: 6,
    appliesChillSec: 1.8,
    appliesRevealSec: 0,
    knockbackDist: 0,
    bonusGoldPerHero: 0,
    bonusXpPerHero: 0,
    bonusBuffKind: 'shield',
    bonusBuffSec: 5.0,
    color: '#38bdf8',
  },
  sunken_empire: {
    id: 'sunken_gilded_tide',
    deckId: 'sunken_empire',
    label: 'Gilded Undertow Surge',
    summary: 'Tidal surges shove & Chill contenders; Imperial Tribute pays +45 bonus Gold per hero.',
    auraRadius: 7.5,
    pulseIntervalSec: 4.0,
    hazardDamage: 5,
    appliesChillSec: 1.4,
    appliesRevealSec: 0,
    knockbackDist: 2.4,
    bonusGoldPerHero: 45,
    bonusXpPerHero: 0,
    bonusBuffKind: 'speed',
    bonusBuffSec: 2.0,
    color: '#2dd4bf',
  },
};

export function getDeckObjectiveTwist(deckId?: DeckThemeId | null): DeckObjectiveTwistSpec {
  return DECK_OBJECTIVE_TWISTS[deckId ?? 'emerald_weald'] ?? DECK_OBJECTIVE_TWISTS.emerald_weald;
}

export interface ObjectiveRewardBreakdown {
  readonly goldPerHero: number;
  readonly teamGoldBonus: number;
  readonly xpPerHero: number;
  readonly damageBuffSec: number;
  readonly speedBuffSec: number;
  readonly shieldBuffSec: number;
  readonly twist: DeckObjectiveTwistSpec;
}

export function computeDeckObjectiveReward(deckId?: DeckThemeId | null): ObjectiveRewardBreakdown {
  const twist = getDeckObjectiveTwist(deckId);
  const goldPerHero = 120 + twist.bonusGoldPerHero;
  const teamGoldBonus = goldPerHero * 2;
  const xpPerHero = 90 + twist.bonusXpPerHero;
  const damageBuffSec = 8.0 + (twist.bonusBuffKind === 'damage' ? twist.bonusBuffSec : 0);
  const speedBuffSec = 8.0 + (twist.bonusBuffKind === 'speed' ? twist.bonusBuffSec : 0);
  const shieldBuffSec = twist.bonusBuffKind === 'shield' ? twist.bonusBuffSec : 0;
  return {
    goldPerHero,
    teamGoldBonus,
    xpPerHero,
    damageBuffSec,
    speedBuffSec,
    shieldBuffSec,
    twist,
  };
}

/**
 * Selects a non-fountain, non-collapsed mid/frontier tile for global objectives.
 * Prefers reachable non-fountain tiles (frontier/neutral tiles first, falling back to any active tile).
 */
export function selectObjectiveTile(
  tiles: Map<string, TileData>,
  bfsDistances: Map<string, number>
): TileData | null {
  const candidates: Array<{ tile: TileData; dist: number }> = [];
  for (const [key, tile] of tiles.entries()) {
    if (isSpineLandmarkTile(tile) || tile.collapseState === 'collapsed') continue;
    const dist = bfsDistances.get(key) ?? 0;
    if (dist >= 1) {
      candidates.push({ tile, dist });
    }
  }

  if (candidates.length === 0) {
    for (const tile of tiles.values()) {
      if (!isSpineLandmarkTile(tile) && tile.collapseState !== 'collapsed') {
        candidates.push({ tile, dist: Math.hypot(tile.gridX, tile.gridZ) });
      }
    }
  }

  if (candidates.length === 0) return null;

  // Prefer mid/frontier tiles (>= 2 hops) or furthest available neutral tile
  candidates.sort((a, b) => {
    const aMid = a.dist >= 2 ? 1 : 0;
    const bMid = b.dist >= 2 ? 1 : 0;
    if (aMid !== bMid) return bMid - aMid;
    const aNeutral = a.tile.owner === 'neutral' ? 1 : 0;
    const bNeutral = b.tile.owner === 'neutral' ? 1 : 0;
    if (aNeutral !== bNeutral) return bNeutral - aNeutral;
    if (a.dist !== b.dist) return b.dist - a.dist;
    return a.tile.id.localeCompare(b.tile.id);
  });

  return candidates[0].tile;
}

export function createObjectiveCountdown(
  id: string,
  kind: ObjectiveKind,
  tile: TileData,
  deckId?: DeckThemeId | null
): ObjectiveState {
  const meta = OBJECTIVE_METADATA[kind];
  const twist = deckId ? getDeckObjectiveTwist(deckId) : null;
  return {
    id,
    kind,
    name: meta.name,
    description: twist ? `${meta.description} [${twist.label}: ${twist.summary}]` : meta.description,
    status: 'countdown',
    tileId: tile.id,
    gridX: tile.gridX,
    gridZ: tile.gridZ,
    x: tile.gridX * TILE_WORLD_SIZE,
    z: tile.gridZ * TILE_WORLD_SIZE,
    countdownSeconds: OBJECTIVE_TELEGRAPH_SEC,
    hp: meta.maxHp,
    maxHp: meta.maxHp,
    damageByTeam: { crimson: 0, cobalt: 0 },
    ...(twist
      ? {
          deckTwistId: twist.id,
          deckTwistLabel: twist.label,
          deckTwistSummary: twist.summary,
        }
      : {}),
  };
}

/**
 * Advances an objective countdown. Returns true on the exact frame it activates.
 */
export function stepObjectiveCountdown(obj: ObjectiveState, dt: number): boolean {
  if (obj.status !== 'countdown') return false;
  obj.countdownSeconds = Math.max(0, obj.countdownSeconds - dt);
  if (obj.countdownSeconds <= 0) {
    obj.status = 'active';
    return true;
  }
  return false;
}

export function determineObjectiveWinner(
  obj: ObjectiveState,
  lastHitTeam?: TeamId | null
): TeamId {
  if (lastHitTeam) return lastHitTeam;
  return obj.damageByTeam.crimson >= obj.damageByTeam.cobalt ? 'crimson' : 'cobalt';
}

/**
 * Syncs Boarding Pass holder flag and handles ground pickup within 2.5 units.
 * Returns the newly picking player when picked up from the ground, or null.
 */
export function stepBoardingPassPickup(
  boardingPass: BoardingPassState,
  players: Iterable<PlayerState>
): PlayerState | null {
  const list = Array.from(players);

  if (boardingPass.carrierId !== null) {
    const carrier = list.find((p) => p.id === boardingPass.carrierId);
    if (!carrier || carrier.respawnTimer > 0 || carrier.extracted) {
      if (carrier) {
        boardingPass.pos = { x: carrier.x, y: 0.6, z: carrier.z };
        carrier.hasBoardingPass = false;
      }
      boardingPass.carrierId = null;
    } else {
      for (const p of list) {
        p.hasBoardingPass = p.id === carrier.id;
      }
      return null;
    }
  }

  for (const p of list) {
    p.hasBoardingPass = false;
  }

  if (boardingPass.pos) {
    for (const p of list) {
      if (p.respawnTimer > 0 || p.extracted || p.isPlacingTile) continue;
      if (
        Math.hypot(p.x - boardingPass.pos.x, p.z - boardingPass.pos.z) <=
        BOARDING_PASS_PICKUP_RADIUS
      ) {
        boardingPass.carrierId = p.id;
        boardingPass.pos = null;
        p.hasBoardingPass = true;
        return p;
      }
    }
  }

  return null;
}
