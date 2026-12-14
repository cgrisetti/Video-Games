import {
  CHILL_SLOW_MULT,
  COMBAT_PACING,
  TILE_TIERS,
  type DangerTier,
} from '../../../shared/balanceConfig.js';
import {
  AFFIX_COMBAT_TUNING,
  getDeckCombatModifier,
  getDeckSpawnerRoster,
  resolvePackEnemyKind,
  resolveRosterDeckId,
  resolveTileEncounter,
  type PackRole,
} from '../../../shared/decks/deckEnemyRosters.js';
import { getEnemyDisplayName, getEnemyVariant } from '../../../shared/decks/enemyVariants.js';
import {
  DeckThemeId,
  EnemyEliteAffix,
  EnemyState,
  EnemyType,
  PlayerState,
  PokerCardRole,
  SpawnerType,
} from '../../../shared/protocol.js';
import { isConcealedFrom } from './teamRules.js';

const tuneMobSpeed = (base: number): number => Number((base * COMBAT_PACING.mobMoveSpeedMult).toFixed(2));

export interface EnemyArchetypeConfig {
  name: string;
  role: 'melee' | 'ranged';
  hp: number;
  speed: number;
  dmg: number;
  scale: number;
  radius: number;
  attackRange: number;
  minRange: number;
  preferredRange: number;
  maxRange: number;
  attackCd: number;
}

/**
 * Tier I archetype stats (patch 0.5.0 duo PvE). Higher tiers multiply these by TILE_TIERS in
 * shared/balanceConfig.ts. HP and attack interval are final numbers (no extra pacing multipliers);
 * movement still runs through COMBAT_PACING.mobMoveSpeedMult.
 */
export const ENEMY_CONFIGS: Record<EnemyType, EnemyArchetypeConfig> = {
  goblin: {
    name: 'Goblin Raider',
    role: 'melee',
    hp: 230,
    speed: tuneMobSpeed(5.4),
    dmg: 17,
    scale: 1.0,
    radius: 0.55,
    attackRange: 1.6,
    minRange: 0,
    preferredRange: 1.5,
    maxRange: 1.6,
    attackCd: 1.5,
  },
  goblin_archer: {
    name: 'Goblin Sapper',
    role: 'ranged',
    hp: 160,
    speed: tuneMobSpeed(4.6),
    dmg: 16,
    scale: 0.98,
    radius: 0.52,
    attackRange: 13.5,
    minRange: 5.4,
    preferredRange: 9.5,
    maxRange: 13.5,
    attackCd: 2.6,
  },
  skeleton: {
    name: 'Skeleton Watchman',
    role: 'melee',
    hp: 340,
    speed: tuneMobSpeed(4.3),
    dmg: 18,
    scale: 1.08,
    radius: 0.58,
    attackRange: 1.7,
    minRange: 0,
    preferredRange: 1.6,
    maxRange: 1.7,
    attackCd: 1.75,
  },
  skeleton_archer: {
    name: 'Watch Crossbowman',
    role: 'ranged',
    hp: 190,
    speed: tuneMobSpeed(4.2),
    dmg: 19,
    scale: 1.02,
    radius: 0.54,
    attackRange: 15.0,
    minRange: 6.2,
    preferredRange: 11.0,
    maxRange: 15.0,
    attackCd: 2.8,
  },
  cultist: {
    name: 'Acolyte',
    role: 'ranged',
    hp: 210,
    speed: tuneMobSpeed(4.1),
    dmg: 17,
    scale: 1.05,
    radius: 0.56,
    attackRange: 14.0,
    minRange: 5.8,
    preferredRange: 10.2,
    maxRange: 14.0,
    attackCd: 2.9,
  },
  orc: {
    name: 'Toll Ogre',
    role: 'melee',
    hp: 700,
    speed: tuneMobSpeed(3.9),
    dmg: 30,
    scale: 1.35,
    radius: 0.85,
    attackRange: 2.1,
    minRange: 0,
    preferredRange: 1.9,
    maxRange: 2.1,
    attackCd: 2.2,
  },
  miniboss_ogre: {
    name: 'Grommak the Ironhide Ogre',
    role: 'melee',
    hp: 3600,
    speed: tuneMobSpeed(4.5),
    dmg: 34,
    scale: 1.9,
    radius: 1.3,
    attackRange: 2.6,
    minRange: 0,
    preferredRange: 2.3,
    maxRange: 2.6,
    attackCd: 2.4,
  },
  /** Per-deck World Boss; same base archetype as the ogre (Wave 4 P0-4). Real stats come from worldBossSpawn.ts */
  world_boss: {
    name: 'Grommak the Ironhide Ogre',
    role: 'melee',
    hp: 3600,
    speed: tuneMobSpeed(4.5),
    dmg: 34,
    scale: 1.9,
    radius: 1.3,
    attackRange: 2.6,
    minRange: 0,
    preferredRange: 2.3,
    maxRange: 2.6,
    attackCd: 2.4,
  },
};

export interface PackEnemy extends EnemyState {
  moveSpeed: number;
  contactDamage: number;
  stunTimer: number;
}

export interface SurroundGoal {
  targetPlayerId: string;
  goalX: number;
  goalZ: number;
  slotIndex: number; // 0..5 inner ring, >=6 outer prowling ring
  inAttackPosition: boolean;
}

// Ordered front -> front-flanks -> rear-flanks -> rear (radians relative to player's aimAngle)
const SURROUND_SLOT_OFFSETS = [
  0,
  Math.PI / 3,
  -Math.PI / 3,
  (2 * Math.PI) / 3,
  -(2 * Math.PI) / 3,
  Math.PI,
];

/**
 * Coordinates melee enemies targeting the same player into a 6-slot surround ring
 * (front, front-flanks, rear-flanks, rear) plus an outer prowling ring for overflow,
 * routing flankers tangentially around the pack instead of stacking on top of each other.
 */
export function assignMeleeSurroundGoals(
  meleeEnemies: readonly PackEnemy[],
  players: readonly PlayerState[]
): Map<string, SurroundGoal> {
  const goals = new Map<string, SurroundGoal>();
  if (meleeEnemies.length === 0 || players.length === 0) return goals;

  const byTarget = new Map<string, { player: PlayerState; members: { en: PackEnemy; dist: number }[] }>();

  for (const en of meleeEnemies) {
    // Heroes hidden in Glowcap Brush are not valid targets unless the mob is right on top of them
    let bestPlayer: PlayerState | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < players.length; i++) {
      const cand = players[i];
      if (isConcealedFrom(cand, en.x, en.z)) continue;
      const d = Math.hypot(cand.x - en.x, cand.z - en.z);
      if (d < bestDist) {
        bestDist = d;
        bestPlayer = cand;
      }
    }
    if (!bestPlayer) continue;

    let group = byTarget.get(bestPlayer.id);
    if (!group) {
      group = { player: bestPlayer, members: [] };
      byTarget.set(bestPlayer.id, group);
    }
    group.members.push({ en, dist: bestDist });
  }

  for (const { player, members } of byTarget.values()) {
    // Closest melee mobs claim inner slots first so distant mobs route cleanly around to open flanks
    members.sort((a, b) => a.dist - b.dist);
    const takenSlots = new Set<number>();

    for (let idx = 0; idx < members.length; idx++) {
      const { en, dist } = members[idx];
      const cfg = ENEMY_CONFIGS[en.kind] || ENEMY_CONFIGS.goblin;
      const innerRadius = cfg.attackRange + 0.25;

      if (takenSlots.size < SURROUND_SLOT_OFFSETS.length) {
        // Choose the unclaimed surround slot closest to this mob's current approach angle,
        // naturally placing front mobs in front slots and subsequent mobs on left/right/rear flanks.
        let chosenSlot = 0;
        let bestSlotScore = Infinity;
        let slotWorldX = player.x;
        let slotWorldZ = player.z;

        for (let s = 0; s < SURROUND_SLOT_OFFSETS.length; s++) {
          if (takenSlots.has(s)) continue;
          const slotAngle = player.aimAngle + SURROUND_SLOT_OFFSETS[s];
          const sx = player.x + Math.sin(slotAngle) * innerRadius;
          const sz = player.z + Math.cos(slotAngle) * innerRadius;
          const dToSlot = Math.hypot(sx - en.x, sz - en.z);
          if (dToSlot < bestSlotScore) {
            bestSlotScore = dToSlot;
            chosenSlot = s;
            slotWorldX = sx;
            slotWorldZ = sz;
          }
        }
        takenSlots.add(chosenSlot);

        // If heading toward a side/rear flank while still some distance out, curve around a tangential
        // approach point so flankers do not barge straight through the front-line melee pack.
        let goalX = slotWorldX;
        let goalZ = slotWorldZ;
        const slotAngle = player.aimAngle + SURROUND_SLOT_OFFSETS[chosenSlot];
        const enemyAngleFromPlayer = Math.atan2(en.x - player.x, en.z - player.z);
        let angDiff = slotAngle - enemyAngleFromPlayer;
        while (angDiff > Math.PI) angDiff -= Math.PI * 2;
        while (angDiff < -Math.PI) angDiff += Math.PI * 2;

        if (dist > innerRadius + 1.1 && Math.abs(angDiff) > 0.75) {
          const stepAng = enemyAngleFromPlayer + Math.sign(angDiff) * Math.min(Math.abs(angDiff), 0.95);
          const orbitR = Math.max(innerRadius + 1.0, Math.min(dist * 0.9, innerRadius + 2.4));
          goalX = player.x + Math.sin(stepAng) * orbitR;
          goalZ = player.z + Math.cos(stepAng) * orbitR;
        }

        goals.set(en.id, {
          targetPlayerId: player.id,
          goalX,
          goalZ,
          slotIndex: chosenSlot,
          inAttackPosition: dist <= cfg.attackRange + 0.15,
        });
      } else {
        // Overflow melee mobs prowl an outer waiting ring (radius 4.2m) ready to step in when a slot opens
        const overflowIdx = idx - SURROUND_SLOT_OFFSETS.length;
        const prowlAngle = player.aimAngle + overflowIdx * 1.15 + 0.52;
        const prowlRadius = 4.2;
        goals.set(en.id, {
          targetPlayerId: player.id,
          goalX: player.x + Math.sin(prowlAngle) * prowlRadius,
          goalZ: player.z + Math.cos(prowlAngle) * prowlRadius,
          slotIndex: SURROUND_SLOT_OFFSETS.length + overflowIdx,
          inAttackPosition: false,
        });
      }
    }
  }

  return goals;
}

/**
 * Computes smooth repulsion vector from neighboring enemies within (rA + rB) * 1.45
 * so packs maintain readable spacing while advancing.
 */
export function computeSeparationForce(
  enemy: PackEnemy,
  allEnemies: readonly PackEnemy[]
): [number, number] {
  const cfgA = ENEMY_CONFIGS[enemy.kind] || ENEMY_CONFIGS.goblin;
  let sepX = 0;
  let sepZ = 0;

  for (let i = 0; i < allEnemies.length; i++) {
    const other = allEnemies[i];
    if (other.id === enemy.id) continue;
    const cfgB = ENEMY_CONFIGS[other.kind] || ENEMY_CONFIGS.goblin;
    const maxDist = (cfgA.radius + cfgB.radius) * 1.45;
    const dx = enemy.x - other.x;
    const dz = enemy.z - other.z;
    const distSq = dx * dx + dz * dz;
    if (distSq >= maxDist * maxDist) continue;

    if (distSq < 0.0001) {
      // Deterministic tiny angle nudge when perfectly overlapped
      const pseudoAng = ((enemy.id.charCodeAt(enemy.id.length - 1) || 1) * 1.7) % (Math.PI * 2);
      sepX += Math.cos(pseudoAng) * 1.4;
      sepZ += Math.sin(pseudoAng) * 1.4;
      continue;
    }

    const dist = Math.sqrt(distSq);
    const weight = (maxDist - dist) / maxDist;
    sepX += (dx / dist) * weight * 1.8;
    sepZ += (dz / dist) * weight * 1.8;
  }

  return [sepX, sepZ];
}

/**
 * Post-movement hard pairwise separation pass so melee & ranged mobs never end a tick standing
 * inside each other.
 */
export function resolveEnemyOverlapPass(
  enemies: readonly PackEnemy[],
  isWalkable: (wx: number, wz: number, radius: number) => boolean
): void {
  for (let i = 0; i < enemies.length; i++) {
    const a = enemies[i];
    const rA = (ENEMY_CONFIGS[a.kind] || ENEMY_CONFIGS.goblin).radius;
    for (let j = i + 1; j < enemies.length; j++) {
      const b = enemies[j];
      const rB = (ENEMY_CONFIGS[b.kind] || ENEMY_CONFIGS.goblin).radius;
      const minDist = rA + rB + 0.12;
      let dx = b.x - a.x;
      let dz = b.z - a.z;
      let distSq = dx * dx + dz * dz;
      if (distSq >= minDist * minDist) continue;

      if (distSq < 0.0001) {
        dx = 0.1;
        dz = 0.0;
        distSq = 0.01;
      }

      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;
      const halfOverlap = (minDist - dist) * 0.5;

      const ax = a.x - nx * halfOverlap;
      const az = a.z - nz * halfOverlap;
      if (isWalkable(ax, az, 0.42)) {
        a.x = ax;
        a.z = az;
      }

      const bx = b.x + nx * halfOverlap;
      const bz = b.z + nz * halfOverlap;
      if (isWalkable(bx, bz, 0.42)) {
        b.x = bx;
        b.z = bz;
      }
    }
  }
}

/**
 * Computes desired normalized movement vector (vxDir, vzDir) for a ranged enemy:
 * retreats if closer than minRange, advances if beyond maxRange, and strafes smoothly in sweet spot.
 */
export function computeRangedMovement(
  enemy: PackEnemy,
  target: { x: number; z: number },
  sepX: number,
  sepZ: number
): { dirX: number; dirZ: number; inSweetSpot: boolean } {
  const cfg = ENEMY_CONFIGS[enemy.kind] || ENEMY_CONFIGS.goblin_archer;
  const dx = target.x - enemy.x;
  const dz = target.z - enemy.z;
  const dist = Math.hypot(dx, dz) || 0.001;
  const toTargetX = dx / dist;
  const toTargetZ = dz / dist;

  let moveX = 0;
  let moveZ = 0;
  let inSweetSpot = false;

  if (dist < cfg.minRange) {
    // Back away while preserving separation
    moveX = -toTargetX * 0.95 + sepX * 0.65;
    moveZ = -toTargetZ * 0.95 + sepZ * 0.65;
  } else if (dist > cfg.maxRange - 0.8) {
    // Advance into comfortable firing band
    moveX = toTargetX * 0.9 + sepX * 0.55;
    moveZ = toTargetZ * 0.9 + sepZ * 0.55;
  } else {
    inSweetSpot = true;
    // Lateral strafe based on deterministic ID parity so ranged packs spread sideways
    const strafeSign = enemy.id.charCodeAt(enemy.id.length - 1) % 2 === 0 ? 1 : -1;
    const strafeX = -toTargetZ * strafeSign;
    const strafeZ = toTargetX * strafeSign;
    const radialNudge = dist < cfg.preferredRange - 1.2 ? -0.35 : dist > cfg.preferredRange + 1.5 ? 0.3 : 0;
    moveX = strafeX * 0.55 + toTargetX * radialNudge + sepX * 0.7;
    moveZ = strafeZ * 0.55 + toTargetZ * radialNudge + sepZ * 0.7;
  }

  const len = Math.hypot(moveX, moveZ);
  if (len < 0.05) {
    return { dirX: 0, dirZ: 0, inSweetSpot };
  }
  return { dirX: moveX / len, dirZ: moveZ / len, inSweetSpot };
}

// ---------------------------------------------------------------------------
// Wave 7C: Deck+Tile Enemy Roster, Champion Spawns, Deck Combat Modifiers & Affixes
// ---------------------------------------------------------------------------

export const PACK_ROLES_BY_TIER: Record<DangerTier, readonly PackRole[]> = {
  1: ['melee', 'melee', 'ranged'],
  2: ['melee', 'bruiser', 'ranged', 'ranged2'],
  3: ['bruiser', 'melee', 'ranged', 'caster', 'elite'],
};

export const REINFORCE_PACK_ROLES: readonly PackRole[] = ['melee', 'ranged'];

export interface DeckPackMemberSpec {
  role: PackRole;
  kind: EnemyType;
  variantName: string;
  deckId: DeckThemeId;
}

export interface DeckPackRosterResolution {
  spawnerVariantName: string;
  members: DeckPackMemberSpec[];
}

function clampDangerTier(tier: number): DangerTier {
  if (tier >= 3) return 3;
  if (tier === 2) return 2;
  return 1;
}

function resolveMemberVariantName(deckId: DeckThemeId, kind: EnemyType): string {
  const variant = getEnemyVariant(deckId, kind);
  if (variant) return variant.displayName;
  const fallbackName = ENEMY_CONFIGS[kind]?.name;
  if (fallbackName) return fallbackName;
  return getEnemyDisplayName(deckId, kind, String(kind).replace(/_/g, ' '));
}

/**
 * Resolves the deck-specific spawner variant name and pack monster composition for a
 * spawner & danger tier, supporting future Meshy EnemyTypes via `availableEnemyTypes`.
 */
export function resolveDeckPackRoles(
  deckId: DeckThemeId | null | undefined,
  spawnerKind: SpawnerType,
  tier: DangerTier | 1 | 2 | 3,
  isReinforce = false,
  availableEnemyTypes?: ReadonlySet<string> | ReadonlyArray<string>
): DeckPackRosterResolution {
  const resolvedDeck = resolveRosterDeckId(deckId);
  const roster = getDeckSpawnerRoster(resolvedDeck, spawnerKind);
  const safeTier = clampDangerTier(tier);
  const roles = isReinforce ? REINFORCE_PACK_ROLES : PACK_ROLES_BY_TIER[safeTier];

  const members: DeckPackMemberSpec[] = roles.map((role) => {
    const kind = resolvePackEnemyKind(roster.pack[role], availableEnemyTypes);
    return {
      role,
      kind,
      variantName: resolveMemberVariantName(resolvedDeck, kind),
      deckId: resolvedDeck,
    };
  });

  return {
    spawnerVariantName: roster.spawnerVariantName,
    members,
  };
}

export interface TileChampionTileRef {
  cardId?: string | null;
  archetypeId?: string | null;
  pokerRole?: PokerCardRole | null;
  dangerTier?: DangerTier | null;
}

export interface TileChampionSpawnSpec {
  deckId: DeckThemeId;
  kind: EnemyType;
  variantName: string;
  affix: EnemyEliteAffix;
  scaleMult: number;
  hpMult: number;
  dmgMult: number;
  goldBonus: number;
  xpBonus: number;
  isTileChampion: boolean;
  subtitle?: string;
}

/**
 * Resolves the deck+tile-specific named mini-boss / champion (or regular elite fallback when
 * `isTileChampion` is false) using `resolveTileEncounter` and `AFFIX_COMBAT_TUNING`.
 */
export function resolveTileChampionSpawn(
  deckId: DeckThemeId | null | undefined,
  tile: TileChampionTileRef | null | undefined,
  isTileChampion = true,
  availableEnemyTypes?: ReadonlySet<string> | ReadonlyArray<string>
): TileChampionSpawnSpec {
  const encounter = resolveTileEncounter(
    deckId,
    {
      cardId: tile?.cardId,
      archetypeId: tile?.archetypeId,
      pokerRole: tile?.pokerRole,
    },
    availableEnemyTypes
  );
  const affixTuning = AFFIX_COMBAT_TUNING[encounter.affix];
  const tierTune = TILE_TIERS[clampDangerTier(tile?.dangerTier ?? 2)];

  if (!isTileChampion) {
    return {
      deckId: encounter.deckId,
      kind: 'orc',
      variantName: resolveMemberVariantName(encounter.deckId, 'orc'),
      affix: encounter.affix,
      scaleMult: 1.0,
      hpMult: affixTuning.hpMult,
      dmgMult: affixTuning.dmgMult,
      goldBonus: affixTuning.bonusGold,
      xpBonus: tierTune.eliteXp,
      isTileChampion: false,
    };
  }

  return {
    deckId: encounter.deckId,
    kind: encounter.resolvedKind,
    variantName: encounter.championName,
    affix: encounter.affix,
    scaleMult: encounter.scaleMult,
    hpMult: Number((encounter.hpMult * affixTuning.hpMult).toFixed(3)),
    dmgMult: Number((encounter.dmgMult * affixTuning.dmgMult).toFixed(3)),
    goldBonus: tierTune.eliteGold + affixTuning.bonusGold,
    xpBonus: Math.round(tierTune.eliteXp * 1.5),
    isTileChampion: true,
    ...(encounter.subtitle ? { subtitle: encounter.subtitle } : {}),
  };
}

export interface DeckCombatCallbacks {
  isElite?: boolean;
  sourceX?: number;
  sourceZ?: number;
  applyDamage?: (target: PlayerState, amount: number, label?: string) => void;
  pullToward?: (target: PlayerState, originX: number, originZ: number, pullDist: number) => void;
  pushFloatingText?: (x: number, z: number, text: string, color: string) => void;
}

export interface DeckCombatModifierResult {
  applied: boolean;
  deckId: DeckThemeId;
  effectKind: string;
  statusApplied: 'burning' | 'chilled' | 'root_tether' | 'inward_pull' | null;
  durationSec: number;
  chillMult?: number;
  pullDistance?: number;
}

function isEliteEnemyKind(kind: EnemyType): boolean {
  return kind === 'orc' || kind === 'miniboss_ogre' || kind === 'world_boss';
}

/**
 * Applies `DECK_COMBAT_MODIFIERS[deckId]` to `targetHero` using existing `PlayerState`
 * primitives only (`activeBuffs.burning`, `activeBuffs.chilled` -> `CHILL_SLOW_MULT`,
 * `rootTimer` root-tether, or inward pull callback).
 */
export function applyDeckEnemyCombatModifier(
  deckId: DeckThemeId | null | undefined,
  enemyKind: EnemyType,
  targetHero: PlayerState,
  isHexOrSpecial: boolean,
  combatCallbacks?: DeckCombatCallbacks
): DeckCombatModifierResult {
  const spec = getDeckCombatModifier(deckId);
  const isEliteActor = Boolean(combatCallbacks?.isElite) || isEliteEnemyKind(enemyKind);

  if (!isHexOrSpecial) {
    const onHit = spec.onHitEffect;
    if (onHit.eliteOnly && !isEliteActor) {
      return {
        applied: false,
        deckId: spec.deckId,
        effectKind: onHit.kind,
        statusApplied: null,
        durationSec: 0,
      };
    }

    if (onHit.kind === 'burn') {
      targetHero.activeBuffs.burning = Math.max(targetHero.activeBuffs.burning, onHit.durationSec);
      combatCallbacks?.applyDamage?.(targetHero, onHit.dpsOrPct, 'Cinder Burn');
      combatCallbacks?.pushFloatingText?.(targetHero.x, targetHero.z, 'BURNING', '#fb923c');
      return {
        applied: true,
        deckId: spec.deckId,
        effectKind: onHit.kind,
        statusApplied: 'burning',
        durationSec: onHit.durationSec,
      };
    }

    if (onHit.kind === 'chill') {
      targetHero.activeBuffs.chilled = Math.max(targetHero.activeBuffs.chilled, onHit.durationSec);
      combatCallbacks?.pushFloatingText?.(targetHero.x, targetHero.z, 'CHILLED', '#38bdf8');
      return {
        applied: true,
        deckId: spec.deckId,
        effectKind: onHit.kind,
        statusApplied: 'chilled',
        durationSec: onHit.durationSec,
        chillMult: CHILL_SLOW_MULT,
      };
    }

    if (onHit.kind === 'briar_snare') {
      const rootDur = Number(Math.min(0.6, onHit.durationSec * 0.45).toFixed(2));
      targetHero.rootTimer = Math.max(targetHero.rootTimer ?? 0, rootDur);
      targetHero.activeBuffs.chilled = Math.max(targetHero.activeBuffs.chilled, onHit.durationSec);
      combatCallbacks?.pushFloatingText?.(targetHero.x, targetHero.z, 'BRIAR SNARED!', '#4ade80');
      return {
        applied: true,
        deckId: spec.deckId,
        effectKind: onHit.kind,
        statusApplied: 'root_tether',
        durationSec: onHit.durationSec,
        chillMult: CHILL_SLOW_MULT,
      };
    }

    // gilded_tithe: canonical chill + inward pull toward elite/source
    targetHero.activeBuffs.chilled = Math.max(targetHero.activeBuffs.chilled, onHit.durationSec);
    const pullDist = 1.15;
    if (combatCallbacks?.sourceX !== undefined && combatCallbacks?.sourceZ !== undefined) {
      combatCallbacks.pullToward?.(targetHero, combatCallbacks.sourceX, combatCallbacks.sourceZ, pullDist);
    }
    combatCallbacks?.pushFloatingText?.(targetHero.x, targetHero.z, 'TIDE-TOW!', '#2dd4bf');
    return {
      applied: true,
      deckId: spec.deckId,
      effectKind: onHit.kind,
      statusApplied: 'inward_pull',
      durationSec: onHit.durationSec,
      chillMult: CHILL_SLOW_MULT,
      pullDistance: pullDist,
    };
  }

  const hex = spec.hexEffect;
  if (hex.statusKind === 'burning') {
    targetHero.activeBuffs.burning = Math.max(targetHero.activeBuffs.burning, hex.statusSec);
    combatCallbacks?.applyDamage?.(targetHero, spec.onHitEffect.dpsOrPct, 'Cinder Hex');
    combatCallbacks?.pushFloatingText?.(targetHero.x, targetHero.z, 'CINDER HEX!', '#f97316');
    return {
      applied: true,
      deckId: spec.deckId,
      effectKind: hex.kind,
      statusApplied: 'burning',
      durationSec: hex.statusSec,
    };
  }

  if (hex.statusKind === 'slowed') {
    const rootDur = Number(Math.min(0.75, hex.statusSec * 0.45).toFixed(2));
    targetHero.rootTimer = Math.max(targetHero.rootTimer ?? 0, rootDur);
    targetHero.activeBuffs.chilled = Math.max(targetHero.activeBuffs.chilled, hex.statusSec);
    combatCallbacks?.pushFloatingText?.(targetHero.x, targetHero.z, 'BRIAR ROOT!', '#4ade80');
    return {
      applied: true,
      deckId: spec.deckId,
      effectKind: hex.kind,
      statusApplied: 'root_tether',
      durationSec: hex.statusSec,
      chillMult: CHILL_SLOW_MULT,
    };
  }

  targetHero.activeBuffs.chilled = Math.max(targetHero.activeBuffs.chilled, hex.statusSec);
  if (hex.kind === 'gilded_hex') {
    const pullDist = 1.6;
    if (combatCallbacks?.sourceX !== undefined && combatCallbacks?.sourceZ !== undefined) {
      combatCallbacks.pullToward?.(targetHero, combatCallbacks.sourceX, combatCallbacks.sourceZ, pullDist);
    }
    combatCallbacks?.pushFloatingText?.(targetHero.x, targetHero.z, 'ABYSSAL PULL!', '#2dd4bf');
    return {
      applied: true,
      deckId: spec.deckId,
      effectKind: hex.kind,
      statusApplied: 'inward_pull',
      durationSec: hex.statusSec,
      chillMult: CHILL_SLOW_MULT,
      pullDistance: pullDist,
    };
  }

  combatCallbacks?.pushFloatingText?.(targetHero.x, targetHero.z, 'FROST HEX!', '#38bdf8');
  return {
    applied: true,
    deckId: spec.deckId,
    effectKind: hex.kind,
    statusApplied: 'chilled',
    durationSec: hex.statusSec,
    chillMult: CHILL_SLOW_MULT,
  };
}

export type EliteAffixTrigger = 'on_spawn' | 'on_hit_taken' | 'on_attack' | 'on_death';

export interface EliteAffixContext {
  trigger: EliteAffixTrigger;
  damageDealt?: number;
  emberBurstRadius?: number;
  emberBurstDamage?: number;
  chillDurationSec?: number;
  reflectDamage?: (hero: PlayerState, amount: number, sourceEnemy?: EnemyState | null) => void;
  aoeEmberBurst?: (
    x: number,
    z: number,
    radius: number,
    damage: number,
    sourceEnemy?: EnemyState | null
  ) => void;
  grantBonusGold?: (hero: PlayerState, gold: number) => void;
  pushFloatingText?: (x: number, z: number, text: string, color: string) => void;
}

export interface EliteAffixEffectResult {
  applied: boolean;
  affix: EnemyEliteAffix | null;
  reflectedDamage: number;
  emberBurstDamage: number;
  emberBurstRadius: number;
  chilledAttackerSec: number;
  armorMitigationMult: number;
  bonusGold: number;
}

function awardAffixGold(
  hero: PlayerState | null | undefined,
  gold: number,
  context: EliteAffixContext
): void {
  if (!hero || gold <= 0) return;
  if (context.grantBonusGold) {
    context.grantBonusGold(hero, gold);
  } else if (typeof hero.gold === 'number') {
    hero.gold += gold;
  }
}

/**
 * Applies elite/champion affix combat hooks from `AFFIX_COMBAT_TUNING`:
 * - `cinder_bound`: death ember burst + on-attack sear
 * - `rime_plated`: chills attacker on hit + subtle armor plating
 * - `briar_thorns`: reflects light thorns damage to attacker on hit
 * - `gilded`: bonus armor mitigation + bonus gold on death
 */
export function applyEliteAffixEffect(
  affix: EnemyEliteAffix | null | undefined,
  attacker: PlayerState | EnemyState | null | undefined,
  target: PlayerState | EnemyState | null | undefined,
  context: EliteAffixContext
): EliteAffixEffectResult {
  if (!affix || !(affix in AFFIX_COMBAT_TUNING)) {
    return {
      applied: false,
      affix: null,
      reflectedDamage: 0,
      emberBurstDamage: 0,
      emberBurstRadius: 0,
      chilledAttackerSec: 0,
      armorMitigationMult: 1,
      bonusGold: 0,
    };
  }

  const tuning = AFFIX_COMBAT_TUNING[affix];
  let applied = false;
  let reflectedDamage = 0;
  let emberBurstDamage = 0;
  let emberBurstRadius = 0;
  let chilledAttackerSec = 0;
  let armorMitigationMult = 1;
  let bonusGold = 0;

  if (affix === 'briar_thorns') {
    if (context.trigger === 'on_hit_taken' && (context.damageDealt ?? 0) > 0 && attacker) {
      const hero = attacker as PlayerState;
      reflectedDamage = Math.max(1, Math.round((context.damageDealt ?? 0) * tuning.thornsReflectPct));
      if (context.reflectDamage) {
        context.reflectDamage(hero, reflectedDamage, target as EnemyState);
      } else if (typeof hero.hp === 'number') {
        hero.hp = Math.max(0, hero.hp - reflectedDamage);
      }
      context.pushFloatingText?.(hero.x, hero.z, `-${reflectedDamage} THORNS`, '#4ade80');
      applied = true;
    } else if (context.trigger === 'on_death') {
      bonusGold = tuning.bonusGold;
      awardAffixGold(attacker as PlayerState | null, bonusGold, context);
      applied = true;
    }
  } else if (affix === 'rime_plated') {
    armorMitigationMult = 0.9;
    if (context.trigger === 'on_spawn') {
      applied = true;
    } else if (context.trigger === 'on_hit_taken' && attacker) {
      const hero = attacker as PlayerState;
      chilledAttackerSec = context.chillDurationSec ?? 1.5;
      if (hero.activeBuffs) {
        hero.activeBuffs.chilled = Math.max(hero.activeBuffs.chilled, chilledAttackerSec);
      }
      context.pushFloatingText?.(hero.x, hero.z, 'RIME CHILL', '#7dd3fc');
      applied = true;
    } else if (context.trigger === 'on_death') {
      bonusGold = tuning.bonusGold;
      awardAffixGold(attacker as PlayerState | null, bonusGold, context);
      applied = true;
    }
  } else if (affix === 'cinder_bound') {
    if (context.trigger === 'on_attack' && target) {
      const hero = target as PlayerState;
      if (hero.activeBuffs) {
        hero.activeBuffs.burning = Math.max(hero.activeBuffs.burning, 1.8);
        applied = true;
      }
    } else if (context.trigger === 'on_death') {
      emberBurstRadius = context.emberBurstRadius ?? 3.4;
      emberBurstDamage = context.emberBurstDamage ?? Math.round(18 * tuning.dmgMult);
      const originX = target?.x ?? attacker?.x ?? 0;
      const originZ = target?.z ?? attacker?.z ?? 0;
      if (context.aoeEmberBurst) {
        context.aoeEmberBurst(originX, originZ, emberBurstRadius, emberBurstDamage, target as EnemyState);
      } else if (attacker && (attacker as PlayerState).activeBuffs) {
        const hero = attacker as PlayerState;
        if (Math.hypot(hero.x - originX, hero.z - originZ) <= emberBurstRadius) {
          hero.activeBuffs.burning = Math.max(hero.activeBuffs.burning, 2.0);
          if (typeof hero.hp === 'number') {
            hero.hp = Math.max(0, hero.hp - emberBurstDamage);
          }
        }
      }
      context.pushFloatingText?.(originX, originZ, 'EMBER BURST!', '#f97316');
      bonusGold = tuning.bonusGold;
      awardAffixGold(attacker as PlayerState | null, bonusGold, context);
      applied = true;
    }
  } else if (affix === 'gilded') {
    armorMitigationMult = 0.85;
    if (context.trigger === 'on_spawn' || context.trigger === 'on_hit_taken') {
      applied = true;
    } else if (context.trigger === 'on_death') {
      bonusGold = tuning.bonusGold;
      awardAffixGold(attacker as PlayerState | null, bonusGold, context);
      const tx = target?.x ?? attacker?.x ?? 0;
      const tz = target?.z ?? attacker?.z ?? 0;
      context.pushFloatingText?.(tx, tz, `+${bonusGold}g GILDED`, '#facc15');
      applied = true;
    }
  }

  return {
    applied,
    affix,
    reflectedDamage,
    emberBurstDamage,
    emberBurstRadius,
    chilledAttackerSec,
    armorMitigationMult,
    bonusGold,
  };
}
