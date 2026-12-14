import { MATCH_HARD_CAP_SEC } from '../../../shared/balance/pacing.js';
import { TILE_TIERS, type DangerTier } from '../../../shared/balanceConfig.js';
import {
  MAX_MAP_TILES,
  TILE_FEATURE_LIVE_KEYS,
  TILE_LIVE_KEYS,
  type AceRumorPing,
  type DeckThemeId,
  type EnemyState,
  type GroundTelegraphState,
  type MatchActPhase,
  type MatchState,
  type MatchSuperlative,
  type MinibossStatus,
  type ObjectiveState,
  type PlayerState,
  type ProjectileState,
  type SpawnerState,
  type TeamId,
  type TeamState,
  type TileData,
  type TileFeatureLiveState,
  type TileFeatureState,
  type TileLiveState,
  type WorldBossId,
  type ZeppelinStatus,
} from '../../../shared/protocol.js';
import { getWorldBossById } from '../../../shared/worldBosses.js';
import { TEAM_COLORS, TEAM_NAMES } from './teamRules.js';
import { computeWorldEchoStates } from './worldEchoSystem.js';

const TILE_LIVE_KEY_SET: ReadonlySet<string> = new Set(TILE_LIVE_KEYS);
const FEATURE_LIVE_KEY_SET: ReadonlySet<string> = new Set(TILE_FEATURE_LIVE_KEYS);

/** JSON of an object's own fields, skipping the given top-level keys (nested objects are kept whole). */
export function stringifyWithout(obj: object, skip: ReadonlySet<string>): string {
  const rec = obj as Record<string, unknown>;
  const kept: Record<string, unknown> = {};
  for (const k of Object.keys(rec)) {
    if (!skip.has(k)) kept[k] = rec[k];
  }
  return JSON.stringify(kept);
}

/**
 * Fingerprint of everything `tiles_sync` carries: every tile and set-piece field EXCEPT the per-tick live
 * ones (TILE_LIVE_KEYS / TILE_FEATURE_LIVE_KEYS), which ride every snapshot instead. Any other change, of any
 * field, bumps the revision, so a new static field can never silently go stale on clients.
 */
export function computeTilesSignature(
  tiles: Iterable<TileData>,
  tileFeatures: Iterable<TileFeatureState>
): string {
  const parts: string[] = [];
  for (const t of tiles) parts.push(stringifyWithout(t, TILE_LIVE_KEY_SET));
  for (const f of tileFeatures) {
    // A set-piece breaking (hp reaching 0) is a static change even though hp itself is live
    parts.push(stringifyWithout(f, FEATURE_LIVE_KEY_SET) + (f.hp > 0 ? '+' : '0'));
  }
  return parts.join(';');
}

/** Extract the per-tick live tile fields that ride every snapshot instead of `tiles_sync`. */
export function buildTileLiveStates(tiles: Iterable<TileData>): TileLiveState[] {
  const out: TileLiveState[] = [];
  for (const t of tiles) {
    out.push({
      id: t.id,
      bannerHp: t.bannerHp,
      turretCooldown: t.turretCooldown,
      turretTargetId: t.turretTargetId,
      turretTargetKind: t.turretTargetKind,
      turretYaw: t.turretYaw,
      turretHeat: t.turretHeat,
      turretShotSeq: t.turretShotSeq,
      chestChannelProgress: t.chestChannelProgress,
      chestChannelPlayerId: t.chestChannelPlayerId,
    });
  }
  return out;
}

/** Extract the per-tick live tile-feature fields that ride every snapshot. */
export function buildTileFeatureLiveStates(
  tileFeatures: Iterable<TileFeatureState>
): TileFeatureLiveState[] {
  const out: TileFeatureLiveState[] = [];
  for (const f of tileFeatures) {
    out.push({ id: f.id, hp: f.hp, timer: f.timer });
  }
  return out;
}

/** Compute end-of-match / live scoreboard superlative awards from player scorecards. */
export function computeMatchSuperlatives(
  players: readonly PlayerState[],
  activeBossId: WorldBossId
): MatchSuperlative[] {
  if (players.length === 0) return [];

  const superlatives: MatchSuperlative[] = [];

  const firstAboard =
    players.find((p) => p.extractionOrder === 1) ||
    [...players].sort((a, b) => b.score.extractionBonus - a.score.extractionBonus)[0];
  if (firstAboard) {
    superlatives.push({
      title: 'Zeppelin Thief',
      subtitle: 'First Aboard the Central Fountain Airship',
      heroName: firstAboard.name,
      heroId: firstAboard.heroClass,
      valueText: firstAboard.extracted
        ? `+${firstAboard.score.extractionBonus} pts (#${firstAboard.extractionOrder})`
        : 'Contested the Ramp',
      accentColor: '#38bdf8',
    });
  }

  const topFarmer = [...players].sort(
    (a, b) => b.score.farmingScore - a.score.farmingScore
  )[0];
  if (topFarmer) {
    superlatives.push({
      title: 'Spawner Wrecker',
      subtitle: 'Master of the Horde & Tile Economy',
      heroName: topFarmer.name,
      heroId: topFarmer.heroClass,
      valueText: `${topFarmer.score.spawnerKills} Spawners • ${topFarmer.score.mobKills} Mobs`,
      accentColor: '#4ade80',
    });
  }

  const topBoss = [...players].sort(
    (a, b) => b.score.bossHunterScore - a.score.bossHunterScore
  )[0];
  if (topBoss) {
    const activeBossDef = getWorldBossById(activeBossId);
    superlatives.push({
      title: 'Boss Slayer',
      subtitle: `Bane of ${activeBossDef.name}`,
      heroName: topBoss.name,
      heroId: topBoss.heroClass,
      valueText: `${topBoss.score.minibossDamage} Boss Dmg (+${topBoss.score.minibossKillBonus} Kill)`,
      accentColor: activeBossDef.accentColor,
    });
  }

  const topSaboteur = [...players].sort(
    (a, b) => b.score.sabotagePlays - a.score.sabotagePlays
  )[0];
  if (topSaboteur) {
    superlatives.push({
      title: 'Master Saboteur',
      subtitle: 'Tactical Gotcha & Chokepoint Menace',
      heroName: topSaboteur.name,
      heroId: topSaboteur.heroClass,
      valueText: `${topSaboteur.score.sabotagePlays} Disruptions (+${topSaboteur.score.sabotageScore} pts)`,
      accentColor: '#c084fc',
    });
  }

  return superlatives;
}

/** Inputs required to construct the public `MatchState` payload for a snapshot. */
export interface MatchStateBuildInput {
  forTeam?: TeamId;
  players: Iterable<PlayerState>;
  tiles: Iterable<TileData>;
  teamBonusScore: Record<TeamId, number>;
  teamGoldEarned: Record<TeamId, number>;
  matchActPhase: MatchActPhase;
  matchElapsedSeconds: number;
  fastMatch: boolean;
  winnerTeam: TeamId | null;
  winReason: 'extraction' | 'score_timeout' | null;
  activeBossId: WorldBossId;
  spineGates: MatchState['spineGates'];
  activeObjective: ObjectiveState | null;
  nextObjectiveSec: number;
  nextPatrolSec: number;
  miniboss: MinibossStatus;
  boardingPassCarrierId: string | null;
  boardingPassPos: { x: number; y: number; z: number } | null;
  zeppelin: ZeppelinStatus;
  zeppelinChannelHeroId: string | null;
  zeppelinChannelTeam: TeamId | null;
  zeppelinChannelProgress: number;
  zeppelinChannelDuration: number;
  lockedDeckId: DeckThemeId | null;
  aceRumors: readonly AceRumorPing[];
  boardingWindowSec: number;
  bossSlayerTeam: TeamId | null;
  grommakSlayerTeam: TeamId | null;
  act3ScheduledSec: number;
  earlyCrucibleIgnited: boolean;
  crucibleTelegraphSec: number;
}

/** Build the wire `MatchState` summary for either global or team-filtered snapshots. */
export function buildMatchStateSnapshot(input: MatchStateBuildInput): MatchState {
  const playerList = Array.from(input.players);
  const tileList = Array.from(input.tiles);

  const computeTeam = (teamId: TeamId): TeamState => {
    let score = input.teamBonusScore[teamId];
    let kills = 0;
    let tilesOwned = 0;

    for (const p of playerList) {
      if (p.team === teamId) {
        score += p.score.totalScore;
        kills += p.kills;
      }
    }
    for (const t of tileList) {
      if (t.collapseState !== 'collapsed' && t.owner === teamId) {
        tilesOwned += 1;
      }
    }

    return {
      id: teamId,
      name: TEAM_NAMES[teamId],
      color: TEAM_COLORS[teamId],
      score,
      tilesOwned,
      kills,
      goldEarned: input.teamGoldEarned[teamId],
    };
  };

  return {
    phase: input.matchActPhase,
    elapsedSec: Math.floor(input.matchElapsedSeconds),
    tileCap: MAX_MAP_TILES,
    fastMatch: input.fastMatch,
    winnerTeam: input.winnerTeam,
    winReason: input.winReason,
    activeBossId: input.activeBossId,
    teams: {
      crimson: computeTeam('crimson'),
      cobalt: computeTeam('cobalt'),
    },
    spineGates: input.spineGates,
    activeObjective: input.activeObjective,
    nextObjectiveSec: Math.max(0, Math.ceil(input.nextObjectiveSec)),
    nextPatrolSec: Math.max(0, Math.ceil(input.nextPatrolSec)),
    miniboss: input.miniboss,
    boardingPass: {
      carrierId: input.boardingPassCarrierId,
      pos: input.boardingPassPos,
    },
    zeppelin: {
      active: input.zeppelin.arrived,
      channelingHeroId: input.zeppelinChannelHeroId,
      channelingTeam: input.zeppelinChannelTeam,
      progress: Number(input.zeppelinChannelProgress.toFixed(2)),
      duration: input.zeppelinChannelDuration,
    },
    worldEchoes: computeWorldEchoStates(
      tileList,
      input.matchActPhase === 'ACT3_EXTRACTION' || input.miniboss.spawned,
      input.lockedDeckId
    ),
    aceRumors: input.aceRumors.filter(
      (r) =>
        r.expiresAtSec > input.matchElapsedSeconds &&
        (!input.forTeam || r.placedByTeam !== input.forTeam)
    ),
    boardingWindowSec: Number(Math.max(0, input.boardingWindowSec).toFixed(1)),
    bossSlayerTeam: input.bossSlayerTeam,
    grommakSlayerTeam: input.grommakSlayerTeam,
    act3ScheduledSec: Number(input.act3ScheduledSec.toFixed(1)),
    earlyCrucibleIgnited: input.earlyCrucibleIgnited,
    crucibleTelegraphSec: input.crucibleTelegraphSec,
    matchHardCapSec: MATCH_HARD_CAP_SEC,
  };
}

/** Serialize internal spawner records into wire `SpawnerState` objects. */
export function serializeSpawnersForSnapshot(
  spawners: Iterable<SpawnerState & { deckVariantName?: string }>
): SpawnerState[] {
  const out: SpawnerState[] = [];
  for (const s of spawners) {
    out.push({
      id: s.id,
      tileId: s.tileId,
      kind: s.kind,
      name: s.name,
      x: s.x,
      z: s.z,
      hp: s.hp,
      maxHp: s.maxHp,
      isFogAnchor: Boolean(s.isFogAnchor),
      tier: s.tier,
      awake: Boolean(s.awake),
      warded: Boolean(s.warded),
      wavesSent: s.wavesSent ?? 0,
      maxReinforcements:
        s.maxReinforcements ?? TILE_TIERS[(s.tier ?? 1) as DangerTier].maxReinforcements,
      halfWaveFired: Boolean(s.halfWaveFired),
      ...(s.deckVariantName ? { deckVariantName: s.deckVariantName } : {}),
    });
  }
  return out;
}

/** Serialize internal enemy records into wire `EnemyState` objects. */
export function serializeEnemiesForSnapshot(
  enemies: Iterable<EnemyState & { championTileId?: string | null }>
): EnemyState[] {
  const out: EnemyState[] = [];
  for (const e of enemies) {
    out.push({
      id: e.id,
      kind: e.kind,
      role: e.role,
      name: e.name,
      x: e.x,
      z: e.z,
      aimAngle: e.aimAngle,
      hp: e.hp,
      maxHp: e.maxHp,
      scale: e.scale,
      state: e.state,
      windupProgress: e.windupProgress,
      guardChestTileId: e.guardChestTileId,
      burning: e.burning,
      chilled: e.chilled,
      frozen: e.frozen,
      slowed: e.slowed,
      channeling: e.channeling,
      vulnerable: e.vulnerable,
      leashing: e.leashing,
      isBoss: e.isBoss,
      worldBossId: e.worldBossId,
      ironhideCracked: Boolean(e.ironhideCracked),
      novaRampStacks: e.novaRampStacks,
      isPatrol: Boolean(e.isPatrol),
      tier: e.tier,
      elite: Boolean(e.elite || e.championTileId),
      ...(e.affix ? { affix: e.affix } : {}),
      ...(e.variantName ? { variantName: e.variantName } : {}),
      ...(e.isTileChampion ? { isTileChampion: true } : {}),
      ...(e.deckId ? { deckId: e.deckId } : {}),
      ...(e.specialistId ? { specialistId: e.specialistId } : {}),
      ...(e.specialistTitle ? { specialistTitle: e.specialistTitle } : {}),
    });
  }
  return out;
}

/** Serialize internal projectile records into wire `ProjectileState` objects. */
export function serializeProjectilesForSnapshot(
  projectiles: Iterable<ProjectileState>
): ProjectileState[] {
  const out: ProjectileState[] = [];
  for (const p of projectiles) {
    out.push({
      id: p.id,
      ownerId: p.ownerId,
      kind: p.kind,
      x: p.x,
      z: p.z,
      vx: p.vx,
      vz: p.vz,
      aimAngle: p.aimAngle,
      radius: p.radius,
      ttl: p.ttl,
      maxTtl: p.maxTtl,
      color: p.color,
    });
  }
  return out;
}

/** Serialize internal telegraph records into wire `GroundTelegraphState` objects. */
export function serializeTelegraphsForSnapshot(
  telegraphs: Iterable<GroundTelegraphState>
): GroundTelegraphState[] {
  const out: GroundTelegraphState[] = [];
  for (const t of telegraphs) {
    out.push({
      id: t.id,
      ownerId: t.ownerId,
      kind: t.kind,
      x: t.x,
      z: t.z,
      radius: t.radius,
      innerRadius: t.innerRadius,
      arcDegrees: t.arcDegrees,
      angle: t.angle,
      length: t.length,
      ttl: t.ttl,
      maxTtl: t.maxTtl,
      color: t.color,
      ...(t.concealedFromTeam !== undefined
        ? { concealedFromTeam: t.concealedFromTeam }
        : {}),
    });
  }
  return out;
}
