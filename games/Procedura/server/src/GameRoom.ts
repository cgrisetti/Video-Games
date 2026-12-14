import {
  ACT2_START_SEC,
  ACT3_START_SEC,
  BASE_CHANNEL_DURATION,
  MATCH_HARD_CAP_SEC,
  MINIBOSS_SPAWN_SEC,
  OBJECTIVE_TELEGRAPH_SEC,
  OBJECTIVE_TIMES,
} from '../../shared/balance/pacing.js';
import { Server, Socket } from 'socket.io';
import {
  AbilityTriggerPayload,
  AceRumorPing,
  BuyUpgradePayload,
  BuyShopItemPayload,
  AiPlacementDecision,
  CardinalDir,
  CastDeckVotePayload,
  CombatFloatingEvent,
  DeathCause,
  DeckThemeId,
  DevFastForwardPayload,
  EnemyEliteAffix,
  EnemyState,
  EnemyType,
  ExpeditionRelicId,
  GameAudioEvent,
  GroundTelegraphState,
  HERO_ROSTER,
  HeroAnimState,
  HeroId,
  LobbyUpdatePayload,
  LootState,
  LootType,
  MAX_MAP_TILES,
  MatchActPhase,
  MatchBannerEvent,
  MatchPhase,
  MatchState,
  MatchSuperlative,
  MinibossStatus,
  ObjectiveState,
  ObstacleData,
  OpenExitSlot,
  OpeningDraftState,
  PlaceTilePayload,
  PlayCardPayload,
  PlayerInputState,
  PlayerState,
  ProjectileState,
  ResourceNodeState,
  RotateDraftPayload,
  SelectDraftOptionPayload,
  ShrineHazardState,
  SpecialEnemyId,
  SpawnerState,
  SpawnerType,
  TILES_SYNC_EVENT,
  type TileFeatureLiveState,
  type TileLiveState,
  type WorldSnapshotWire,
  TILE_WORLD_SIZE,
  TeamId,
  TileCardDefinition,
  TileData,
  TileFeatureState,
  TilesSyncPayload,
  UnlockSkillNodePayload,
  UPGRADE_COSTS,
  WorldBossId,
  WorldSnapshot,
  ZeppelinStatus,
  cardCanAttachToSlot,
  normalizeRotation,
  oppositeDir,
} from '../../shared/protocol.js';
import {
  COMBAT_REVEAL_RADIUS,
  COMBAT_REVEAL_SEC,
} from '../../shared/fow.js';
import {
  getDeckCombatModifier,
  getDeckSpawnerVariantName,
} from '../../shared/decks/deckEnemyRosters.js';
import { getEnemyDisplayName } from '../../shared/decks/enemyVariants.js';
import {
  getWorldBossById,
  getWorldBossIdForDeck,
} from '../../shared/worldBosses.js';
import { getCardById } from '../../shared/themedDecks.js';
import { TILE_FEATURE_CONFIG } from '../../shared/tileFeatures.js';
import {
  type CompiledTileTopology,
  TOPOLOGY_MASK,
  getTopologyZoneSpeedMult,
  isLocalPointBlockedByTopology,
  isSunkenHighTide,
} from '../../shared/tileTopology.js';
import {
  EventCardDeck,
  getDeckAmbushSpec,
  getDeckBarricadeSpec,
} from './EventCardDeck.js';
import {
  ENEMY_CONFIGS,
  applyDeckEnemyCombatModifier,
  applyEliteAffixEffect,
  assignMeleeSurroundGoals,
  computeRangedMovement,
  computeSeparationForce,
  resolveDeckPackRoles,
  resolveEnemyOverlapPass,
  resolveTileChampionSpawn,
  type TileChampionSpawnSpec,
} from './game/enemyPackAI.js';
import {
  BOSS_ARENA_WARNING_DURATION_SEC,
  BOSS_ARENA_WARNING_VISION_RADIUS,
  FogOfWarSystem,
} from './game/FogOfWarSystem.js';
import {
  AbilityInputHandler,
  CombatContext,
  buildIcicleSplinterProjectiles,
  getArmedTrapConcealedTeam,
  getLyraDownwindDamageMult,
  isMeleeHero,
  setSkillStack,
  setSkillTimer,
  skillStack,
  skillTimer,
} from './game/inputHandler.js';
import {
  canUnlockSkillNode,
  getSkillNode,
  hasSkill,
  nextNodeOnPath,
  skillMod,
  unspentSkillPoints,
} from '../../shared/skillTrees.js';
import {
  PlayerPhysics,
  applyClampedKnockback,
  clampSpawnPointWalkable,
} from './game/playerPhysics.js';
import {
  TEAM_COLORS,
  TEAM_NAMES,
  canCollectLoot,
  resolveHeroDeathGold,
  canHeroDamageHero,
  chooseBalancedTeam,
  isAlly,
  isConcealedFrom,
  rebalanceTeamsFor2v2,
  recomputeBountySkulls,
  scalePvpDamage,
} from './game/teamRules.js';
import {
  DRIP_INTERVAL_SEC,
  claimTileForTeam,
  damageTileBanner,
  getTurfSpeedMultiplier,
  stepTerritoryTick,
  type HeroAggressionLog,
} from './game/territorySystem.js';
import {
  buildPathWaypointsToFountain,
  computeBfsDistances,
  getOutermostFrontierTiles,
} from './game/tileGraph.js';
import {
  BOSS_BOARDING_WINDOW_SEC,
  MINIBOSS_TELEGRAPH_SEC,
  OBJECTIVE_KINDS,
  WORLD_BOSS_COMBAT_CONFIG,
  buildBossArenaPreviewSpecs,
  computeBossArmorMultiplier,
  computeDeckObjectiveReward,
  computeGildedTitheDamage,
  computeSuperheatedNova,
  createObjectiveCountdown,
  determineObjectiveWinner,
  getDeckObjectiveTwist,
  isPointBlockedByIcePillar,
  isPointInsideLineHazard,
  selectObjectiveTile,
  stepBoardingPassPickup,
  stepObjectiveCountdown,
  type IcePillarCover,
} from './game/objectiveSystem.js';
import {
  COLLAPSE_RING_STEP_SEC,
  ZEPPELIN_ZONE_CENTER,
  ZEPPELIN_ZONE_GRID_X,
  ZEPPELIN_ZONE_GRID_Z,
  computeCollapseFogDps,
  interruptZeppelinChannel,
  resolveTimeoutWinner,
  stepAct3Collapse,
  stepZeppelinChannel,
} from './game/extractionSystem.js';
import type { MatchTelemetryReport } from '../../shared/telemetry.js';
import { MatchTelemetryRecorder } from './telemetry/MatchTelemetryRecorder.js';
import { MatchStateMachine } from './game/MatchStateMachine.js';
import {
  MapGridAndSpineBuilder,
  getSocketHemisphere,
  isSpineLandmarkTile,
} from './game/MapGridAndSpineBuilder.js';
import { TileDeckAndPlacementSystem } from './game/TileDeckAndPlacementSystem.js';
import {
  TileFeatureSystem,
  type HittableFeatureTarget,
  type InternalTileFeature,
} from './game/tileFeatureSystem.js';
import { decideBotAction, getBotShopGoldReserve } from './game/botStrategy.js';
import {
  VAELEN_CONFIG,
  vaelenBurnDuration,
  vaelenImmolationMult,
  VaelenRuntimeState,
  computeVaelenCraterTickDamage,
  createVaelenRuntimeState,
  getVaelenDeathExplosionParams,
  pointToFlameWallDistance,
  refreshVaelenSelfBurnFromFlameWall,
  resetVaelenState,
  spawnVaelenMeteorCrater,
  tickVaelenHeatAndSalve,
} from './game/heroes/vaelen.js';
import {
  BEDPANIA_CONFIG,
  BedpaniaRuntimeState,
  computeBedpaniaHaste,
  createBedpaniaRuntimeState,
  resetBedpaniaState,
  tickBedpaniaPassive,
} from './game/heroes/bedpania.js';
import {
  SNEAKSWORTH_CONFIG,
  applyWeaponizedJingle,
  resetSneaksworthState,
  tickSneaksworthPassive,
  triggerSneaksworthEncore,
  triggerSneaksworthLungeTakedown,
} from './game/heroes/sneaksworth.js';
import {
  BARNABY_CONFIG,
  BarnabyRuntimeState,
  computeBarnabyTakeoverTickDamage,
  createBarnabyRuntimeState,
  fireBarnabyInternVolley,
  resetBarnabyState,
  tickBarnabyPassive,
} from './game/heroes/barnaby.js';
import {
  REGINALD_CONFIG,
  ReginaldRuntimeState,
  computeReginaldHoardArmor,
  createReginaldRuntimeState,
  resetReginaldState,
  tickReginaldPassive,
} from './game/heroes/reginald.js';
import { setPvpDamageEnabled } from './game/teamRules.js';
import { getWorldBossSpawnStats } from './game/worldBossSpawn.js';
import {
  resolveCardSpecialistSpec,
  type SpecialEnemyAggroMode,
  type SpecialEnemySpec,
} from '../../shared/decks/specialEnemies.js';
import {
  resolveSpecialistSpawnStats,
  resolveSpecialistTelegraph,
  stepSpecialistBehavior,
  type SpecialistAIHost,
  type SpecialistTelegraphPayload,
} from './game/specialEnemyAI.js';
import {
  applyMobChill,
  getAggroRadius,
  getDropAggroDistance,
  getMobChillSpeedMult,
  resolveMobReturnTarget,
  selectAggroTarget,
  shouldLeash,
} from './game/mobAggro.js';
import {
  applyHeroStats,
  applyLevelUpHeal,
  computeInitialMoveSpeed,
} from './game/heroStats.js';
import {
  WORLD_ECHO_CONFIG,
  applySlipstreamRespawnEcho,
  applyWarForgeCruciblePulse,
  computeWardstoneSafeTileIds,
  countClaimedAces,
  createAceRumorPing,
  getActiveHarpoonEchoOwner,
  getBossBaneDamageMultiplier,
  getBossHazardResistMultiplier,
  getGildedTitheDamageMultiplier,
  getKnockbackResistMultiplier,
  isHeroProtectedByWarmthAura,
  isTeamImmuneToTidalChill,
  isWorldEchoId,
  teamHasBossFireShred,
  teamHasEchoCapability,
  teamHasRespawnHasteEcho,
  tileHasEchoCapability,
} from './game/worldEchoSystem.js';
import { TileGenerator, compileTopologyForTile } from './TileGenerator.js';
import {
  BOSS_PATTERN_CONFIG,
  BUDDY_AURA_CONFIG,
  COMBAT_PACING,
  FARM_SHARE_CONFIG,
  HEAVY_STRIKE_CONFIG,
  LEVEL_SCALING_CONFIG,
  MAX_HERO_LEVEL,
  SPAWNER_CONFIG,
  SPAWN_AND_LEASH_CONFIG,
  THREAT_CONFIG,
  TILE_TIERS,
  computeRespawnSeconds,
  computeTileDangerTier,
  xpToNextLevel,
  type DangerTier,
} from '../../shared/balanceConfig.js';
import {
  FOUNTAIN_SHOP_RANGE,
  SHOPS,
  SHOP_ITEMS,
  TILE_SHOP_RANGE,
  getDeckShopConfig,
  getTileShopAnchor,
  getTileShopId,
  isForwardUpgradeShopTile,
  isTileShopOpenFor,
  type ShopItemDef,
} from '../../shared/shopCatalog.js';
import {
  BotHumanizationState,
  HeroBotController,
  createBotHumanizationState,
} from './ai/HeroBotController.js';
import { NarratorDirector } from './narrator/NarratorDirector.js';
import { NARRATOR_CUE_EVENT } from '../../shared/narratorTypes.js';
import {
  buildMatchStateSnapshot,
  buildTileFeatureLiveStates,
  buildTileLiveStates,
  computeMatchSuperlatives,
  computeTilesSignature as computeStaticTilesSignature,
  serializeEnemiesForSnapshot,
  serializeProjectilesForSnapshot,
  serializeSpawnersForSnapshot,
  serializeTelegraphsForSnapshot,
} from './game/snapshotBuilder.js';

interface InternalPlayer {
  state: PlayerState;
  input: PlayerInputState;
  latestInputSeq: number;
  socketId: string | null;
  botTargetAngle: number;
  botMoveTimer: number;
  botHumanization?: BotHumanizationState;
  prevInteract: boolean;
  nextShotEmpowered: boolean;
  secondsSinceDamage: number;
  animLockTimer: number;
  lockedAnimState: HeroAnimState;
  forcedResilienceTimer: number;
  vaelenRuntime: VaelenRuntimeState;
  bedpaniaRuntime: BedpaniaRuntimeState;
  barnabyRuntime: BarnabyRuntimeState;
  reginaldRuntime: ReginaldRuntimeState;
  /** Sister Bedpania PvP Triage Mark tracking */
  triageMarkTimer?: number;
  triageMarkBonus?: number;
  /** Unique tile-seam keys crossed by this hero for first-crossing trail surge */
  visitedSeamKeys: Set<string>;
  lastTileId?: string;
}

interface InternalSpawner extends SpawnerState {
  spawnTimer: number;
  /** Seconds since a hero was last within SPAWNER_CONFIG.regenIdleRadius */
  heroAbsentSec?: number;
  /** The extra wave at 50% HP has been called */
  halfWaveFired?: boolean;
  /** Reinforcement waves sent so far (capped per tier, so a tile holds a set amount of farm) */
  wavesSent?: number;
  /** The garrison pack has been sent (only once per spawner life) */
  garrisonSent?: boolean;
  maxReinforcements?: number;
  deckVariantName?: string;
}

/** Extra spawn info carried through a portal telegraph */
interface SpawnExtras {
  tier?: DangerTier;
  spawnerId?: string;
  variantName?: string;
  deckId?: DeckThemeId;
  affix?: EnemyEliteAffix;
  isTileChampion?: boolean;
  championTileId?: string | null;
  championSpec?: TileChampionSpawnSpec;
  specialistId?: SpecialEnemyId;
  specialistTitle?: string;
  specialistSpec?: SpecialEnemySpec;
}

interface InternalEnemy extends EnemyState {
  /** Seconds left of the arrival portal. While above zero the enemy stands inert. */
  spawnTimer?: number;
  stunTimer: number;
  /** Mandatory Tea Break pacify duration (cleared immediately if struck). */
  pacifiedTimer?: number;
  /** Safe-lane aggro discipline for Wave B Specialists (`standard` | `toll_ring` | `brush_watcher`). */
  aggroMode?: SpecialEnemyAggroMode;
  aggroRadiusOverride?: number;
  /** Cooldown before next Wave B Specialist signature telegraph cast. */
  specialistCooldown?: number;
  burnTimer: number;
  burnOwnerId: string | null;
  chillTimer: number;
  slowTimer: number;
  attackCooldown: number;
  moveSpeed: number;
  contactDamage: number;
  windupTimer: number;
  windupMax: number;
  championTileId?: string | null;
  pendingAttackType?: 'melee' | 'ranged' | 'orc_slam' | 'enemy_hex';
  pendingTargetId?: string | null;
  patrolWaypoints?: Array<{ x: number; z: number }>;
  patrolWaypointIndex?: number;
  homeX: number;
  homeZ: number;
  provoked: boolean;
  ambientTimer: number;
  vulnerableTimer?: number;
  bossBeat?: 0 | 1 | 2;
  /** Spawner that sent this mob (wards the spawner while close) */
  spawnerId?: string;
  /** Attack interval multiplier from its danger tier */
  attackCdMult?: number;
  /** Aggro: threat per hero id, and when each hero last hit it (for duo-kill credit) */
  threat?: Record<string, number>;
  lastHitAt?: Record<string, number>;
  aggroTargetId?: string | null;
  /** Forced target (taunts) */
  tauntTargetId?: string | null;
  tauntTimer?: number;
  /** Melee swings started (every Nth Watchman swing is a Shield Slam) */
  swingCount?: number;
  /** Fungalina musk cloud: 30% slower and +15% damage taken while this runs */
  muskTimer?: number;
  /** Patchouli Apocalypse: deals 25% less damage while this runs */
  weakenTimer?: number;
  /** Slow strength while chilled (0.65 default, 0.55 with Brrr-gitta's Cold Snap) */
  chillMult?: number;
  /** Sister Bedpania Triage Mark (LMB): allies deal +8% (+15% with Clinical Precision) */
  triageMarkTimer?: number;
  triageMarkBonus?: number;
  /** Sister Bedpania Spicy Poultice (Q keystone): -18% armor (+18% damage taken) */
  armorShredTimer?: number;
  armorShredPct?: number;
  /** World Boss runtime timers (Ironhide cracked window, Balgorath alive time for Nova ramp, Brinemantle Gilded Tithe) */
  ironhideCrackedTimer?: number;
  spawnedAtSec?: number;
  gildedTitheTimer?: number;
  gildedTitheCasts?: number;
}

interface InternalProjectile extends ProjectileState {
  damage: number;
  /** Who to blame if this projectile kills a hero */
  cause?: DeathCause;
  /** Icicle Splinter shards don't split again */
  noSplit?: boolean;
  isEnemy: boolean;
  targetTeam?: TeamId;
  aoeRadius: number;
  stunDuration: number;
  knockback: number;
  pierceLeft: number;
  appliesBurn: boolean;
  appliesChill: boolean;
  bossMultiplier: number;
  hitIds: Set<string>;
  /** Banner turret bolts home in on one target */
  homingTargetId?: string;
  homingTargetKind?: 'hero' | 'enemy';
  /** Deck/affix combat attribution for enemy projectiles */
  sourceKind?: EnemyType;
  sourceDeckId?: DeckThemeId;
  sourceElite?: boolean;
  sourceAffix?: EnemyEliteAffix;
}

interface InternalTelegraph extends GroundTelegraphState {
  tickTimer: number;
  triggered: boolean;
  pendingSpawn?: {
    kind: EnemyType;
    guardChestTileId?: string | null;
    patrolWaypoints?: Array<{ x: number; z: number }>;
    extras?: SpawnExtras;
  };
  /** Damage dealt when an enemy telegraph lands (set at creation so it survives the caster dying) */
  damage?: number;
  cause?: DeathCause;
  /** Deck/affix combat attribution for hex/fire_pot telegraphs */
  sourceKind?: EnemyType;
  sourceDeckId?: DeckThemeId;
  sourceElite?: boolean;
  sourceAffix?: EnemyEliteAffix;
  sourceX?: number;
  sourceZ?: number;
  /** Hero spell extras (skill trees) */
  damageScale?: number;
  crater?: boolean;
  /** Fungalina briar zone: thorn patch DPS, musk cloud, armed Fungal Bloom trap */
  zoneDps?: number;
  zoneMusk?: boolean;
  armedTrap?: boolean;
  trapStun?: number;
  /** Brrr-gitta blizzard keystones */
  pulseTimer?: number;
  wavesLeft?: number;
  waveTimer?: number;
  /** Emperor Brinemantle Gilded Tithe target tracking */
  targetPlayerId?: string;
  targetTeam?: TeamId;
  /** Wave B Core Card Specialist signature telegraph payload */
  specialistAttack?: SpecialistTelegraphPayload;
}

/** Delayed hero blast (Avalanche pillar explosion) */
interface PendingBlast {
  ownerId: string;
  x: number;
  z: number;
  radius: number;
  damage: number;
  timer: number;
  color: string;
}

/** Default body radii the walkability checks use for heroes */
const HERO_BODY_RADIUS = 0.55;
/**
 * Wave 4 C-13: when false, static tile data (tiles + tileFeatures) is NOT resent in every 30 Hz world snapshot.
 * It travels once per change in a `tiles_sync` event; the per-tick fields (TILE_LIVE_KEYS, TILE_FEATURE_LIVE_KEYS)
 * ride every snapshot in `tileLive` / `tileFeatureLive`, and the client's TileSyncCache merges the two.
 * Set true only to debug (every snapshot then carries the full tile list again).
 */
const SNAPSHOT_INCLUDES_STATIC_TILES = false;
/** Seconds between Collapse Fog damage ticks (damage per tick = DPS x this) */
const COLLAPSE_FOG_TICK_SEC = 1.0;
/** Banner turret bolt flight (bolts home, so speed only sets how long you see them coming) */
const TURRET_BOLT_SPEED = 24;
const TURRET_BOLT_TTL = 1.6;
/** Bots only shop when they'd still have this much gold left over for upgrades */
const BOT_SHOP_GOLD_RESERVE = 70;
const BOT_SHOP_CHECK_SEC = 1.0;
/** Bots pause this long (random in range) before placing a drafted tile, like a human reading the cards */
const BOT_DRAFT_THINK_MIN_SEC = 1.5;
const BOT_DRAFT_THINK_MAX_SEC = 3.0;
/** Act 1 spawner kills drop a Tile Scroll: at most this many per team, this far apart */
const ACT1_SCROLL_MAX_PER_TEAM = 4;
const ACT1_SCROLL_COOLDOWN_SEC = 18;

const HERO_ORDER: HeroId[] = [
  'garrik',
  'vaelen',
  'lyra',
  'mirella',
  'bedpania',
  'sneaksworth',
  'barnaby',
  'reginald',
];

export class GameRoom {
  public readonly roomCode: string;
  private io: Server;
  private players: Map<string, InternalPlayer> = new Map();
  private tiles: Map<string, TileData> = new Map();
  private resources: Map<string, ResourceNodeState> = new Map();
  private shrines: Map<string, ShrineHazardState> = new Map();
  private readonly tileFeatureSystem: TileFeatureSystem<InternalEnemy> = new TileFeatureSystem<InternalEnemy>({
    getPlayers: () => Array.from(this.players.values(), (p) => p.state),
    getPlayerById: (playerId) => this.players.get(playerId)?.state,
    getEnemies: () => this.enemies.values(),
    getTileById: (tileId) => this.getTileById(tileId),
    isPvpDamageEnabled: () => this.pvpDamageEnabled,
    isPointWalkable: (wx, wz, r, ignoreId) => this.isPointWalkable(wx, wz, r, ignoreId),
    placeTemporaryObstacle: (wx, wz, kind, radius, durationMs) =>
      this.placeTemporaryObstacle(wx, wz, kind, radius, durationMs),
    spawnLoot: (kind, x, z, value) => this.spawnLoot(kind, x, z, value),
    applyPlayerHeal: (hero, rawAmount) => this.applyPlayerHeal(hero, rawAmount),
    damagePlayer: (player, rawDamage, source, attacker, cause) =>
      this.damagePlayer(player, rawDamage, source, attacker, cause),
    damageEnemy: (enemy, rawAmount, attacker, isCrit) =>
      this.damageEnemy(enemy, rawAmount, attacker, isCrit),
    chillEnemy: (enemy, attacker, seconds) => this.chillEnemy(enemy, attacker, seconds),
    killUnownedEnemy: (enemy) => {
      this.enemies.delete(enemy.id);
      this.recordEnemyDeath(enemy);
      this.emitSoundEvent({ kind: 'enemy_death', x: enemy.x, z: enemy.z });
    },
    crackBossIronhide: (boss, reason) => this.crackBossIronhide(boss, reason),
    pushHeroDirectional: (hero, dirX, dirZ, rawDistance) =>
      this.pushHeroDirectional(hero, dirX, dirZ, rawDistance),
    pushHeroRadial: (hero, originX, originZ, rawDistance, pullInward) =>
      this.pushHeroRadial(hero, originX, originZ, rawDistance, pullInward),
    pushFloatingEvent: (x, z, text, color, kind, meta) =>
      this.pushFloatingEvent(x, z, text, color, kind, meta),
    emitSoundEvent: (ev) => this.emitSoundEvent(ev),
    setTopologyFeatureOpen: (tileId, featureId, isOpen) =>
      this.setTopologyFeatureOpen(tileId, featureId, isOpen),
    setTopologyFeatureClosed: (tileId, featureId, isClosed) =>
      this.setTopologyFeatureClosed(tileId, featureId, isClosed),
    setTileSlipstreamReversed: (tileId, reversed) =>
      this.setTileSlipstreamReversed(tileId, reversed),
    getCompiledTileTopology: (tile) => this.getCompiledTileTopology(tile),
    addTempReveal: (team, x, z, radius, durationSec) =>
      this.fow.addTempReveal(team, x, z, radius, durationSec),
    onContraptionHighlight: (actor, _victim, feature) => {
      const tile = this.getTileById(feature.tileId);
      if (tile?.cardId && !actor.isBot) {
        this.narrator.onSpecialistGag(actor, tile.cardId);
      }
    },
  });
  private get tileFeatures(): Map<string, TileFeatureState> {
    return this.tileFeatureSystem.tileFeatures;
  }
  private get hittableFeatures(): InternalTileFeature[] {
    return this.tileFeatureSystem.hittableFeatures;
  }
  private get brushFeatures(): TileFeatureState[] {
    return this.tileFeatureSystem.brushFeatures;
  }
  private get hittableFeatureTargets(): HittableFeatureTarget[] {
    return this.tileFeatureSystem.hittableFeatureTargets;
  }
  private get brushRevealTimers(): Map<string, number> {
    return this.tileFeatureSystem.brushRevealTimers;
  }
  private spawners: Map<string, InternalSpawner> = new Map();
  private enemies: Map<string, InternalEnemy> = new Map();
  private projectiles: Map<string, InternalProjectile> = new Map();
  private telegraphs: Map<string, InternalTelegraph> = new Map();
  private loot: Map<string, LootState> = new Map();
  private floatingEvents: CombatFloatingEvent[] = [];
  private soundEvents: GameAudioEvent[] = [];
  private fogClearedUntil: Map<string, number> = new Map();
  private landmarkTimers: Map<string, number> = new Map();
  private midGameAnnounced = false;
  private lateGameAnnounced = false;
  private pvpDamageEnabled = false;
  /** Static tile sync (C-13): bumped whenever tiles or tile features change */
  private tilesRevision = 0;
  private tilesSignature = '';
  private tilesSyncPending = false;
  /** Wave 7 Fog-of-War & Encounter state */
  private fow = new FogOfWarSystem();
  private tickDeadEnemyIds: string[] = [];
  private tickDeadEnemyPositions = new Map<string, { x: number; z: number }>();
  private fowLosTilesRevision = -1;
  private fowLastDrawbridgeLowered: boolean | null = null;
  private fowLastDynamicObstacleCount = 0;
  private lastTeamTilesSignature: Record<TeamId, string> = { crimson: '', cobalt: '' };
  private lastEmittedTeamTilesRev: Record<TeamId, number> = { crimson: -1, cobalt: -1 };
  private initialSpawnerCountByTile = new Map<string, number>();
  private completedSpecialTiles = new Set<string>();
  private spawnedTileChampions = new Set<string>();
  private spawnedCardSpecialists = new Set<string>();

  public isPvpDamageEnabled(): boolean {
    return this.pvpDamageEnabled;
  }

  private setRoomPvpDamageEnabled(enabled: boolean): void {
    this.pvpDamageEnabled = enabled;
    setPvpDamageEnabled(enabled);
  }

  private placementSystem = new TileDeckAndPlacementSystem();
  private stateMachine = new MatchStateMachine();
  private botController = new HeroBotController();
  /** Per-tile compiled micro-topology cache (walls, zones, 16x16 grid, navGraph & safeAnchor). */
  private readonly compiledTopologies = new Map<string, CompiledTileTopology>();
  /** Per-tile open linked topology feature IDs (e.g. broken destructible_barricade). */
  private readonly openTopologyFeatureIds = new Map<string, Set<string>>();
  /** Per-tile closed linked topology feature IDs (e.g. active Toll-Boom / Vault Grate). */
  private readonly closedTopologyFeatureIds = new Map<string, Set<string>>();
  /** Tiles whose roundabout slipstream direction is currently reversed (CW -> CCW). */
  private readonly reversedSlipstreamTiles = new Set<string>();
  /** Reusable scratch object for mob return routing (zero per-tick allocations). */
  private readonly mobReturnTargetScratch = { x: 0, z: 0 };

  /** The locked match deck; drafting before a deck is locked is a bug, so this throws instead of guessing. */
  private requireLockedDeckId(): DeckThemeId {
    const id = this.deckManager.getLockedDeckId();
    if (!id) throw new Error('[DECK_NOT_LOCKED] card lookup before a deck was locked');
    return id;
  }

  private get deckManager() {
    return this.placementSystem.deckManager;
  }

  private get replayabilityPlacer() {
    return this.placementSystem.aiPlacer;
  }

  private openingTurnQueue: string[] = [];
  /** A bot's "thinking" pause before it places its opening or Act 1 tile */
  private openingBotThinkTimer = 0;
  /** Act 1 tile scroll drops per team, and the per-team cooldown between drops */
  private act1ScrollDrops: Record<TeamId, number> = { crimson: 0, cobalt: 0 };
  private act1ScrollCooldown: Record<TeamId, number> = { crimson: 0, cobalt: 0 };
  private openingHandCards: TileCardDefinition[] = [];
  private openingDraft: OpeningDraftState = this.createIdleOpeningDraftState();

  private phase: MatchPhase = 'lobby';
  private countdownSeconds = 0;
  private matchElapsedSeconds = 0;
  private nextWaystoneSeconds = 45;
  private activeWaystoneTileId: string | null = null;
  private fogSpreadTimer = 45;
  private hazardTickTimer = 1.5;
  private burnTickTimer = 0.5;
  private entityCounter = 1;
  private autoFillBotsOnLaunch = true;

  // 2v2 MOBA State (Territory, Objectives, Boarding Pass, Extraction Act)
  private territoryDripTimer = DRIP_INTERVAL_SEC;
  /** Who last hit whom (hero vs hero), so banner turrets can punish aggressors first */
  private heroAggression: HeroAggressionLog = new Map();
  /** Per-bot countdown to the next shop check */
  private botShopTimers: Map<string, number> = new Map();
  private botDraftThinkTimers: Map<string, number> = new Map();
  private activeObjective: ObjectiveState | null = null;
  private objectiveTwistPulseTimer = 0;
  private activeEventBarricades: Array<{
    id: string;
    tileId: string;
    obstacleId: string | null;
    deckId: DeckThemeId;
    ownerId: string;
    team: TeamId;
    x: number;
    z: number;
    remainingSec: number;
    tickTimer: number;
    brushFeatureId?: string;
  }> = [];
  private nextObjectiveSec = 120;
  private nextPatrolSec = 60;
  private boardingPassCarrierId: string | null = null;
  private hostPlayerId: string | null = null;
  private boardingPassPos: { x: number; y: number; z: number } | null = null;
  private zeppelinChannelHeroId: string | null = null;
  private zeppelinChannelTeam: TeamId | null = null;
  private zeppelinChannelProgress = 0;
  private zeppelinChannelDuration = BASE_CHANNEL_DURATION;
  private matchActPhase: MatchActPhase = 'ACT1_LAND_GRAB';
  private pendingBlasts: PendingBlast[] = [];
  private fastMatch = false;
  private winnerTeam: TeamId | null = null;
  private winReason: 'extraction' | 'score_timeout' | null = null;
  private teamGoldEarned: Record<TeamId, number> = { crimson: 0, cobalt: 0 };
  private teamBonusScore: Record<TeamId, number> = { crimson: 0, cobalt: 0 };
  private spawnedObjectiveIndex = 0;
  private minibossTelegraphed = false;
  private lastObjectiveHitTeam: TeamId | null = null;
  private act2Announced = false;
  private act3Announced = false;
  private collapseWarningTimers: Map<string, number> = new Map();
  private collapseFogTickTimer = 1.0;
  private aceRumors: AceRumorPing[] = [];
  private warForgePulseTimer: number = WORLD_ECHO_CONFIG.warForgePulseIntervalSec;
  private harpoonEchoTimer = 6.0;
  private boardingWindowSec = 0;
  private activeBossId: WorldBossId = 'grommak';
  private bossSlayerTeam: TeamId | null = null;
  private grommakSlayerTeam: TeamId | null = null;

  private miniboss: MinibossStatus = {
    spawned: false,
    defeated: false,
    bossId: null,
    worldBossId: 'grommak',
    name: 'Grommak the Ironhide Ogre',
    title: 'Warlord of the Whispering Weald',
    hp: 0,
    maxHp: 3600,
    x: 0,
    z: 0,
  };

  private zeppelin: ZeppelinStatus = {
    arrived: false,
    tileGridX: ZEPPELIN_ZONE_GRID_X,
    tileGridZ: ZEPPELIN_ZONE_GRID_Z,
    worldX: ZEPPELIN_ZONE_CENTER.x,
    worldZ: ZEPPELIN_ZONE_CENTER.z,
    countdownSeconds: 150,
    corruptedRingRadius: 99,
    extractedPlayerIds: [],
  };

  private banner: MatchBannerEvent | null = null;
  private tickInterval: NodeJS.Timeout | null = null;
  private lastTickTime = Date.now();
  private readonly telemetry = new MatchTelemetryRecorder();
  /** Commentary booth: picks narrator cues and sends them to humans (server/src/narrator) */
  private readonly narrator = new NarratorDirector(
    () => Array.from(this.players.values(), (p) => p.state),
    (playerId, packet) => {
      const socketId = this.players.get(playerId)?.socketId;
      if (socketId) this.io.to(socketId).emit(NARRATOR_CUE_EVENT, packet);
    }
  );
  private lastTelemetryReport: MatchTelemetryReport | null = null;

  public getLastTelemetryReport(): MatchTelemetryReport | null {
    return this.lastTelemetryReport;
  }

  constructor(io: Server, roomCode = 'ABYS') {
    this.io = io;
    this.roomCode = roomCode.toUpperCase();
    this.initFountainTile();
    this.startLoop();
  }

  private createIdleOpeningDraftState(): OpeningDraftState {
    return {
      active: false,
      secondsRemaining: 60,
      totalPicks: 4,
      completedPicks: 0,
      currentTurnIndex: 0,
      currentPickerId: null,
      currentPickerName: '',
      awaitingAiFifth: false,
      aiRevealSeconds: 0,
      hand: [],
      selectedHandIndex: 0,
      rotation: 0,
      aiDecision: null,
      placedOrder: [],
    };
  }

  private nextId(prefix: string): string {
    return `${prefix}_${this.entityCounter++}`;
  }

  private tileKey(gridX: number, gridZ: number): string {
    return `${gridX},${gridZ}`;
  }

  /** `this.tiles` is keyed by "gridX,gridZ"; look up by the tile's string id instead. */
  private getTileById(tileId: string): TileData | undefined {
    for (const tile of this.tiles.values()) {
      if (tile.id === tileId) return tile;
    }
    return undefined;
  }

  private clearWorldEntities(): void {
    this.tiles.clear();
    this.compiledTopologies.clear();
    this.openTopologyFeatureIds.clear();
    this.closedTopologyFeatureIds.clear();
    this.reversedSlipstreamTiles.clear();
    this.resources.clear();
    this.shrines.clear();
    this.tileFeatureSystem.clear();
    this.activeEventBarricades = [];
    this.objectiveTwistPulseTimer = 0;
    this.spawners.clear();
    this.enemies.clear();
    this.projectiles.clear();
    this.telegraphs.clear();
    this.loot.clear();
    this.floatingEvents = [];
    this.soundEvents = [];
    this.fogClearedUntil.clear();
    this.landmarkTimers.clear();
    this.midGameAnnounced = false;
    this.lateGameAnnounced = false;
    this.activeWaystoneTileId = null;
    this.fow.reset();
    this.tickDeadEnemyIds = [];
    this.tickDeadEnemyPositions.clear();
    this.fowLosTilesRevision = -1;
    this.fowLastDrawbridgeLowered = null;
    this.fowLastDynamicObstacleCount = 0;
    this.lastTeamTilesSignature = { crimson: '', cobalt: '' };
    this.lastEmittedTeamTilesRev = { crimson: -1, cobalt: -1 };
    this.initialSpawnerCountByTile.clear();
    this.completedSpecialTiles.clear();
    this.spawnedTileChampions.clear();
    this.spawnedCardSpecialists.clear();
  }

  private initFountainTile(deckId: DeckThemeId = 'emerald_weald', seed?: number): void {
    this.clearWorldEntities();
    this.stateMachine.reset();
    this.setRoomPvpDamageEnabled(false);

    const { tiles, starterBundles } = MapGridAndSpineBuilder.buildCoreSpineAndFountains(deckId, seed);
    for (const tile of tiles) {
      this.tiles.set(this.tileKey(tile.gridX, tile.gridZ), tile);
    }
    for (const bundle of starterBundles) {
      this.mountBuiltTileBundle(bundle, false);
    }
    this.ensureFowSynced(0);
  }

  private startLoop(): void {
    this.lastTickTime = Date.now();
    this.tickInterval = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.1, (now - this.lastTickTime) / 1000);
      this.lastTickTime = now;
      this.update(dt);
    }, 1000 / 30);
  }

  public destroy(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
  }

  private createFreshPlayerState(
    id: string,
    name: string,
    heroClass: HeroId,
    slotIndex: number,
    isBot: boolean,
    team: TeamId = slotIndex < 2 ? 'crimson' : 'cobalt'
  ): PlayerState {
    const meta = HERO_ROSTER[heroClass] || HERO_ROSTER.garrik;
    const spawnPt = MapGridAndSpineBuilder.getTeamSpawnPoint(team, slotIndex);
    const spawnX = spawnPt.x;
    const spawnZ = spawnPt.z;
    const aimToBridge = Math.atan2(-spawnX, -spawnZ);

    return {
      id,
      name,
      heroClass,
      ready: isBot || (this.phase !== 'lobby' && this.phase !== 'deck_vote' && this.phase !== 'countdown'),
      connected: true,
      isBot,
      slotIndex,
      team,
      kills: 0,
      deaths: 0,
      hasBounty: false,
      hasBoardingPass: false,
      x: spawnX,
      z: spawnZ,
      vx: 0,
      vz: 0,
      aimAngle: aimToBridge,
      lastProcessedInputSeq: 0,
      animState: 'idle',
      isPlacingTile: false,
      hp: meta.maxHp,
      maxHp: meta.maxHp,
      armorStacks: 0,
      selfBurnStacks: 0,
      selfBurnTimer: 0,
      rehealTimer: 0,
      selfChillTimer: 0,
      shieldHp: 0,
      shieldMaxHp: 0,
      shieldTimer: 0,
      rootTimer: 0,
      hiccupStacks: 0,
      hiccupDecayTimer: 0,
      hiccupVulnerableTimer: 0,
      wardImmortalTimer: 0,
      armorShredTimer: 0,
      armorShredPct: 0,
      grievousBurnTimer: 0,
      shopCooldowns: {},
      level: 1,
      xp: 0,
      xpToNext: xpToNextLevel(1),
      gold: 35,
      bankedScore: 0,
      moveSpeed: computeInitialMoveSpeed(meta),
      attackDamage: meta.baseDamage,
      respawnTimer: 0,
      cooldowns: {
        lmb: 0,
        q: 0,
        w: 0,
        e: 0,
        r: 0,
      },
      activeBuffs: {
        speed: 0,
        damage: 0,
        shield: 0,
        chilled: 0,
        burning: 0,
      },
      skillNodes: [],
      skillPoints: 1,
      skillTimers: {},
      skillStacks: {},
      upgrades: {
        damageTier: 0,
        maxHpTier: 0,
        speedTier: 0,
      },
      cards: [EventCardDeck.drawCard(this.deckManager.getLockedDeckId())],
      pendingDraft: null,
      extracted: false,
      extractionOrder: 0,
      currentKillStreak: 0,
      relicId: 'none',
      score: {
        mobKills: 0,
        killStreakBest: 0,
        spawnerKills: 0,
        farmingScore: 0,
        tilesExplored: 0,
        levelsGained: 0,
        minibossDamage: 0,
        minibossKillBonus: 0,
        bossHunterScore: 0,
        sabotagePlays: 0,
        sabotagedCount: 0,
        sabotageScore: 0,
        extractionBonus: 0,
        totalScore: 0,
      },
    };
  }

  public addPlayer(socket: Socket): PlayerState | null {
    if (this.players.size >= 4) {
      const botEntry = Array.from(this.players.entries()).find(([, p]) => p.state.isBot);
      if (botEntry) {
        this.players.delete(botEntry[0]);
      } else {
        return null;
      }
    }

    const usedSlots = new Set(Array.from(this.players.values()).map((p) => p.state.slotIndex));
    let slotIndex = 0;
    while (usedSlots.has(slotIndex) && slotIndex < 4) {
      slotIndex++;
    }

    const heroClass = HERO_ORDER[slotIndex % HERO_ORDER.length];
    const meta = HERO_ROSTER[heroClass];
    const team = chooseBalancedTeam(Array.from(this.players.values()).map((pl) => pl.state));
    const state = this.createFreshPlayerState(
      socket.id,
      meta.shortName,
      heroClass,
      slotIndex,
      false,
      team
    );

    socket.join(this.roomCode);

    this.players.set(socket.id, {
      state,
      socketId: socket.id,
      latestInputSeq: 0,
      input: {
        moveX: 0,
        moveZ: 0,
        aimAngle: state.aimAngle,
        aimWorldX: 0,
        aimWorldZ: -6,
        primaryAttack: false,
        abilityQ: false,
        abilityE: false,
        abilityR: false,
        interact: false,
      },
      botTargetAngle: 0,
      botMoveTimer: 0,
      prevInteract: false,
      nextShotEmpowered: false,
      secondsSinceDamage: 10,
      animLockTimer: 0,
      lockedAnimState: 'idle',
      forcedResilienceTimer: 0,
      vaelenRuntime: createVaelenRuntimeState(),
      bedpaniaRuntime: createBedpaniaRuntimeState(),
      barnabyRuntime: createBarnabyRuntimeState(),
      reginaldRuntime: createReginaldRuntimeState(),
      visitedSeamKeys: new Set(),
    });

    const prevHostId = this.hostPlayerId;
    if (!this.hostPlayerId || !this.players.has(this.hostPlayerId)) {
      this.hostPlayerId = socket.id;
    }
    if (this.hostPlayerId !== prevHostId) {
      this.io.to(this.roomCode).emit('room_host_changed', { hostPlayerId: this.hostPlayerId });
    }

    // C-13: a joining or reconnecting socket gets static tiles once (FoW-filtered once match draft/play is active)
    const initialSync =
      this.phase === 'lobby' || this.phase === 'deck_vote' || this.phase === 'gameover'
        ? this.buildTilesSyncPayload()
        : this.buildTilesSyncPayload(state.team);
    this.io.to(socket.id).emit(TILES_SYNC_EVENT, initialSync);
    this.broadcastSnapshot();
    return state;
  }

  public getHostPlayerId(): string | null {
    if (this.hostPlayerId) {
      const host = this.players.get(this.hostPlayerId);
      if (host && !host.state.isBot) {
        return this.hostPlayerId;
      }
    }
    const nextHuman = Array.from(this.players.values()).find((p) => !p.state.isBot);
    this.hostPlayerId = nextHuman?.state.id ?? null;
    return this.hostPlayerId;
  }

  public isHost(socketId: string): boolean {
    const hostId = this.getHostPlayerId();
    return hostId !== null && hostId === socketId;
  }

  public hasOtherHumanPlayers(socketId: string): boolean {
    return Array.from(this.players.values()).some(
      (p) => !p.state.isBot && p.state.id !== socketId
    );
  }

  public addBot(): void {
    if (this.players.size >= 4) return;
    const usedSlots = new Set(Array.from(this.players.values()).map((p) => p.state.slotIndex));
    let slotIndex = 0;
    while (usedSlots.has(slotIndex) && slotIndex < 4) {
      slotIndex++;
    }

    const team = chooseBalancedTeam(Array.from(this.players.values()).map((p) => p.state));
    // Prefer a hero not already used on this bot's team (mirror picks across teams are allowed!)
    const teamHeroes = new Set(
      Array.from(this.players.values())
        .filter((p) => p.state.team === team)
        .map((p) => p.state.heroClass)
    );
    const heroClass =
      HERO_ORDER.find((h) => !teamHeroes.has(h)) ||
      HERO_ORDER[slotIndex % HERO_ORDER.length];
    const meta = HERO_ROSTER[heroClass];

    const botId = `bot_${Date.now()}_${slotIndex}`;
    const state = this.createFreshPlayerState(
      botId,
      `${meta.shortName} (AI)`,
      heroClass,
      slotIndex,
      true,
      team
    );

    this.players.set(botId, {
      state,
      socketId: null,
      latestInputSeq: 0,
      input: {
        moveX: 0,
        moveZ: 0,
        aimAngle: 0,
        aimWorldX: 0,
        aimWorldZ: 0,
        primaryAttack: false,
        abilityQ: false,
        abilityE: false,
        abilityR: false,
        interact: false,
      },
      botTargetAngle: (slotIndex * Math.PI) / 2,
      botMoveTimer: 1.2,
      prevInteract: false,
      nextShotEmpowered: false,
      secondsSinceDamage: 10,
      animLockTimer: 0,
      lockedAnimState: 'idle',
      forcedResilienceTimer: 0,
      vaelenRuntime: createVaelenRuntimeState(),
      bedpaniaRuntime: createBedpaniaRuntimeState(),
      barnabyRuntime: createBarnabyRuntimeState(),
      reginaldRuntime: createReginaldRuntimeState(),
      visitedSeamKeys: new Set(),
    });

    this.checkLobbyReadyTransition();
    this.broadcastSnapshot();
  }

  public removeBots(): void {
    this.autoFillBotsOnLaunch = false;
    for (const [id, p] of this.players.entries()) {
      if (p.state.isBot) {
        this.players.delete(id);
      }
    }
    this.checkLobbyReadyTransition();
    this.broadcastSnapshot();
  }

  public removePlayer(socketId: string): void {
    const leavingPlayer = this.players.get(socketId);
    const hasRemainingHumans = Array.from(this.players.values()).some(
      (p) => p.state.id !== socketId && !p.state.isBot
    );
    if (!hasRemainingHumans && this.telemetry.isRecording()) {
      const allStates = Array.from(this.players.values()).map((p) => p.state);
      const report = this.telemetry.finalizeMatch({
        endReason: 'ABORTED',
        winnerTeam: null,
        elapsedSec: this.matchElapsedSeconds,
        phase: this.matchActPhase,
        players: leavingPlayer ? allStates : allStates,
        tiles: this.tiles.values(),
      });
      if (report) {
        this.lastTelemetryReport = report;
        this.io.to(this.roomCode).emit('match:telemetry', report);
      }
    }
    this.players.delete(socketId);
    const prevHostId = this.hostPlayerId;
    if (this.hostPlayerId === socketId) {
      const nextHuman = Array.from(this.players.values()).find((p) => !p.state.isBot);
      this.hostPlayerId = nextHuman?.state.id ?? null;
    }
    const hasHumans = Array.from(this.players.values()).some((p) => !p.state.isBot);
    if (!hasHumans) {
      this.hostPlayerId = null;
      this.players.clear();
      this.resetToLobby();
    } else {
      if (this.hostPlayerId !== prevHostId) {
        this.io.to(this.roomCode).emit('room_host_changed', { hostPlayerId: this.hostPlayerId });
      }
      this.checkLobbyReadyTransition();
    }
    this.broadcastSnapshot();
  }

  public resetToLobby(): void {
    if (this.telemetry.isRecording()) {
      const report = this.telemetry.finalizeMatch({
        endReason: 'RESET',
        winnerTeam: null,
        elapsedSec: this.matchElapsedSeconds,
        phase: this.matchActPhase,
        players: Array.from(this.players.values()).map((p) => p.state),
        tiles: this.tiles.values(),
      });
      if (report) {
        this.lastTelemetryReport = report;
        this.io.to(this.roomCode).emit('match:telemetry', report);
      }
    }
    this.phase = 'lobby';
    this.countdownSeconds = 0;
    this.matchElapsedSeconds = 0;
    this.nextWaystoneSeconds = 45;
    this.activeWaystoneTileId = null;
    this.fogSpreadTimer = 45;
    this.autoFillBotsOnLaunch = true;
    this.deckManager.reset();
    this.landmarkTimers.clear();
    this.midGameAnnounced = false;
    this.lateGameAnnounced = false;
    this.act2Announced = false;
    this.act3Announced = false;
    this.collapseWarningTimers.clear();
    this.collapseFogTickTimer = 1.0;
    this.aceRumors = [];
    this.warForgePulseTimer = WORLD_ECHO_CONFIG.warForgePulseIntervalSec;
    this.harpoonEchoTimer = 6.0;
    this.boardingWindowSec = 0;
    this.activeBossId = 'grommak';
    this.bossSlayerTeam = null;
    this.grommakSlayerTeam = null;
    this.openingDraft = this.createIdleOpeningDraftState();
    this.openingTurnQueue = [];
    this.openingHandCards = [];
    this.territoryDripTimer = DRIP_INTERVAL_SEC;
    this.heroAggression.clear();
    this.act1ScrollDrops = { crimson: 0, cobalt: 0 };
    this.act1ScrollCooldown = { crimson: 0, cobalt: 0 };
    this.activeObjective = null;
    this.nextObjectiveSec = OBJECTIVE_TIMES[0];
    this.nextPatrolSec = 60;
    this.spawnedObjectiveIndex = 0;
    this.minibossTelegraphed = false;
    this.lastObjectiveHitTeam = null;
    this.boardingPassCarrierId = null;
    this.boardingPassPos = null;
    this.zeppelinChannelHeroId = null;
    this.zeppelinChannelTeam = null;
    this.zeppelinChannelProgress = 0;
    this.zeppelinChannelDuration = BASE_CHANNEL_DURATION;
    this.matchActPhase = 'ACT1_LAND_GRAB';
    this.winnerTeam = null;
    this.winReason = null;
    this.teamGoldEarned = { crimson: 0, cobalt: 0 };
    this.teamBonusScore = { crimson: 0, cobalt: 0 };

    this.miniboss = {
      spawned: false,
      defeated: false,
      bossId: null,
      worldBossId: 'grommak',
      name: 'Grommak the Ironhide Ogre',
      title: 'Warlord of the Whispering Weald',
      hp: 0,
      maxHp: 3600,
      x: 0,
      z: 0,
    };
    this.zeppelin = {
      arrived: false,
      tileGridX: ZEPPELIN_ZONE_GRID_X,
      tileGridZ: ZEPPELIN_ZONE_GRID_Z,
      worldX: ZEPPELIN_ZONE_CENTER.x,
      worldZ: ZEPPELIN_ZONE_CENTER.z,
      countdownSeconds: 150,
      corruptedRingRadius: 99,
      extractedPlayerIds: [],
    };
    this.banner = null;
    this.initFountainTile();

    for (const p of this.players.values()) {
      const fresh = this.createFreshPlayerState(
        p.state.id,
        p.state.name,
        p.state.heroClass,
        p.state.slotIndex,
        Boolean(p.state.isBot),
        p.state.team
      );
      fresh.ready = Boolean(p.state.isBot);
      fresh.relicId = p.state.relicId || 'none';
      fresh.lastProcessedInputSeq = p.latestInputSeq;
      p.state = fresh;
      p.nextShotEmpowered = false;
    }
    this.broadcastSnapshot();
  }

  private static readonly VALID_RELIC_IDS = new Set<ExpeditionRelicId>([
    'none',
    'scavenger_satchel',
    'wayfarer_lantern',
    'bounty_seal',
    'cartographer_quill',
  ]);

  public handleLobbyUpdate(socketId: string, payload: LobbyUpdatePayload): void {
    const p = this.players.get(socketId);
    if (!p) return;

    if (typeof payload.name === 'string') {
      const trimmed = payload.name.trim().slice(0, 18);
      if (trimmed.length > 0) {
        p.state.name = trimmed;
      }
    }

    if (payload.heroClass && HERO_ROSTER[payload.heroClass]) {
      p.state.heroClass = payload.heroClass;
      if (
        p.state.name.startsWith('Hero ') ||
        HERO_ORDER.some((h) => p.state.name === HERO_ROSTER[h].name || p.state.name === HERO_ROSTER[h].shortName)
      ) {
        p.state.name = HERO_ROSTER[payload.heroClass].shortName;
      }
      this.recalculatePlayerStats(p.state, true);
    }

    if (payload.relicId && GameRoom.VALID_RELIC_IDS.has(payload.relicId)) {
      p.state.relicId = payload.relicId;
    }

    if (
      this.phase === 'lobby' &&
      (payload.team === 'crimson' || payload.team === 'cobalt')
    ) {
      p.state.team = payload.team;
      const pt = MapGridAndSpineBuilder.getTeamSpawnPoint(p.state.team, p.state.slotIndex);
      p.state.x = pt.x;
      p.state.z = pt.z;
      p.state.aimAngle = Math.atan2(-pt.x, -pt.z);
      if (!p.state.isBot) {
        this.io.to(socketId).emit(TILES_SYNC_EVENT, this.buildTilesSyncPayload(p.state.team));
      }
    }

    if (typeof payload.ready === 'boolean') {
      p.state.ready = payload.ready;
    }

    this.checkLobbyReadyTransition();
    this.broadcastSnapshot();
  }

  private getHumanPlayers(): InternalPlayer[] {
    return Array.from(this.players.values())
      .filter((p) => !p.state.isBot)
      .sort((a, b) => a.state.slotIndex - b.state.slotIndex);
  }

  private checkLobbyReadyTransition(): void {
    if (this.phase !== 'lobby') return;

    const initialPlayers = Array.from(this.players.values());
    const humans = initialPlayers.filter((p) => !p.state.isBot);

    if (humans.length > 0 && initialPlayers.every((p) => p.state.ready)) {
      // Mandatory 2v2 Hero Bot backfill to guarantee 4 total participants
      while (this.players.size < 4) {
        this.addBot();
      }
      const allStates = Array.from(this.players.values()).map((pl) => pl.state);
      rebalanceTeamsFor2v2(allStates);
      for (const pl of this.players.values()) {
        const pt = MapGridAndSpineBuilder.getTeamSpawnPoint(pl.state.team, pl.state.slotIndex);
        pl.state.x = pt.x;
        pl.state.z = pt.z;
        pl.state.aimAngle = Math.atan2(-pt.x, -pt.z);
      }
      this.startDeckVotePhase();
    }
  }

  // ===========================================================================
  // PHASE 1: PRE-MATCH THEMED DECK VOTING (18-Card Poker Shoe per Deck)
  // ===========================================================================
  private startDeckVotePhase(): void {
    const humanIds = this.getHumanPlayers().map((p) => p.state.id);
    const botIds = Array.from(this.players.values())
      .filter((p) => p.state.isBot)
      .map((p) => p.state.id);

    this.phase = 'deck_vote';
    this.deckManager.startVotePhase(this.roomCode, humanIds, botIds, this.fastMatch ? 1.5 : 25);
    this.broadcastSnapshot();
  }

  public setFastMatch(enabled: boolean): void {
    this.fastMatch = enabled;
  }

  public handleDevFastForward(payload: DevFastForwardPayload): void {
    if (this.phase === 'lobby') {
      for (const p of this.players.values()) {
        p.state.ready = true;
      }
      this.checkLobbyReadyTransition();
    }
    if (this.phase === 'deck_vote') {
      this.finalizeDeckVoteAndBeginDraft();
    }
    if (this.phase === 'opening_draft') {
      const humans = this.getHumanPlayers();
      const humanPickTarget = humans.length >= 4 ? 4 : 3;
      while (this.openingDraft.completedPicks < humanPickTarget) {
        this.autoPlaceCurrentOpeningTurn();
      }
      if (humans.length < 4 && !this.openingDraft.awaitingAiFifth && this.openingDraft.completedPicks < 4) {
        this.executeAiFifthCardPlacement();
      }
      this.enterFiveSecondCountdown();
    }
    if (this.phase === 'countdown') {
      this.launchMatch();
    }

    if (payload.trigger === 'patrol') {
      this.nextPatrolSec = 0;
      this.spawnFrontierPatrolWave();
    } else if (payload.trigger === 'objective') {
      const idx = Math.min(this.spawnedObjectiveIndex, OBJECTIVE_TIMES.length - 1);
      this.matchElapsedSeconds = Math.max(
        this.matchElapsedSeconds,
        OBJECTIVE_TIMES[idx] - OBJECTIVE_TELEGRAPH_SEC + 0.1
      );
    } else if (payload.trigger === 'miniboss') {
      this.matchElapsedSeconds = Math.max(this.matchElapsedSeconds, MINIBOSS_SPAWN_SEC);
    } else if (payload.trigger === 'act3') {
      this.matchElapsedSeconds = Math.max(this.matchElapsedSeconds, ACT3_START_SEC);
    }

    if (typeof payload.targetElapsedSec === 'number') {
      this.matchElapsedSeconds = Math.max(this.matchElapsedSeconds, payload.targetElapsedSec);
    }

    this.update(0.05);
    this.broadcastSnapshot();
  }

  public handleCastDeckVote(socketId: string, payload: CastDeckVotePayload): void {
    if (this.phase !== 'deck_vote') return;
    const p = this.players.get(socketId);
    if (!p || p.state.isBot) return;

    const ok = this.deckManager.castVote(socketId, payload.deckId, Boolean(payload.lock));
    if (!ok) return;

    const humanIds = this.getHumanPlayers().map((h) => h.state.id);
    if (this.deckManager.areAllHumansLocked(humanIds)) {
      this.finalizeDeckVoteAndBeginDraft();
      return;
    }

    this.broadcastSnapshot();
  }

  private finalizeDeckVoteAndBeginDraft(): void {
    const humanIds = this.getHumanPlayers().map((h) => h.state.id);
    const winningDeck: DeckThemeId = this.deckManager.finalizeVoteAndLockDeck(humanIds);
    this.startOpeningDraft(winningDeck);
  }

  // ===========================================================================
  // PHASE 2: 60-SECOND OPENING DRAFT (4 SIDE-LOCKED PICKS INTO THE 19-TILE DIAMOND)
  // ===========================================================================
  private startOpeningDraft(deckId: DeckThemeId): void {
    this.initFountainTile(deckId, this.deckManager.getVoteState().deckSeed);
    for (const p of this.players.values()) {
      p.visitedSeamKeys.clear();
      p.lastTileId = undefined;
      p.triageMarkTimer = 0;
      p.triageMarkBonus = 0;
    }
    this.phase = 'opening_draft';
    this.matchElapsedSeconds = 0;
    this.nextWaystoneSeconds = 45;
    this.activeWaystoneTileId = null;
    this.fogSpreadTimer = 45;
    this.nextPatrolSec = 60;
    this.nextObjectiveSec = OBJECTIVE_TIMES[0];
    this.spawnedObjectiveIndex = 0;
    this.minibossTelegraphed = false;
    this.activeObjective = null;
    this.lastObjectiveHitTeam = null;
    this.boardingPassCarrierId = null;
    this.boardingPassPos = null;
    this.act2Announced = false;
    this.act3Announced = false;
    this.collapseWarningTimers.clear();
    this.collapseFogTickTimer = 1.0;
    this.aceRumors = [];
    this.warForgePulseTimer = WORLD_ECHO_CONFIG.warForgePulseIntervalSec;
    this.harpoonEchoTimer = 6.0;
    this.boardingWindowSec = 0;
    this.syncActiveBossForDeck();
    this.bossSlayerTeam = null;
    this.grommakSlayerTeam = null;
    this.zeppelinChannelHeroId = null;
    this.zeppelinChannelTeam = null;
    this.zeppelinChannelProgress = 0;
    this.zeppelinChannelDuration = BASE_CHANNEL_DURATION;
    this.winnerTeam = null;
    this.winReason = null;
    this.teamGoldEarned = { crimson: 0, cobalt: 0 };
    this.teamBonusScore = { crimson: 0, cobalt: 0 };
    this.territoryDripTimer = DRIP_INTERVAL_SEC;
    this.heroAggression.clear();
    this.act1ScrollDrops = { crimson: 0, cobalt: 0 };
    this.act1ScrollCooldown = { crimson: 0, cobalt: 0 };
    this.matchActPhase = 'ACT1_LAND_GRAB';

    // Reset player positions to their team fountains (RF west / BF east)
    for (const pl of this.players.values()) {
      const pt = MapGridAndSpineBuilder.getTeamSpawnPoint(pl.state.team, pl.state.slotIndex);
      pl.state.x = pt.x;
      pl.state.z = pt.z;
      pl.state.aimAngle = Math.atan2(-pt.x, -pt.z);
      pl.state.cards = [EventCardDeck.drawCard(deckId)];
    }

    // Build the opening turn queue alternating Crimson and Cobalt. Bots take their own team's
    // turns (humans first on each team), so both halves get tiles even with one human.
    const humans = this.getHumanPlayers();
    const humanPickCount = humans.length >= 4 ? 4 : 3;
    const teamMembers = (team: TeamId) =>
      Array.from(this.players.values())
        .filter((pl) => pl.state.team === team)
        .sort((a, b) => Number(Boolean(a.state.isBot)) - Number(Boolean(b.state.isBot)));
    const crimsonMembers = teamMembers('crimson');
    const cobaltMembers = teamMembers('cobalt');
    this.openingTurnQueue = [];
    for (let i = 0; i < humanPickCount; i++) {
      const pool = i % 2 === 0 ? crimsonMembers : cobaltMembers;
      const other = i % 2 === 0 ? cobaltMembers : crimsonMembers;
      const pick = pool[Math.floor(i / 2) % Math.max(1, pool.length)] ?? other[0] ?? humans[0];
      if (pick) this.openingTurnQueue.push(pick.state.id);
    }

    this.openingDraft = {
      active: true,
      secondsRemaining: this.fastMatch ? 1.5 : 60.0,
      totalPicks: 4,
      completedPicks: 0,
      currentTurnIndex: 0,
      currentPickerId: null,
      currentPickerName: '',
      awaitingAiFifth: false,
      aiRevealSeconds: 0,
      hand: [],
      selectedHandIndex: 0,
      rotation: 0,
      aiDecision: null,
      placedOrder: [],
    };

    this.dealNextOpeningDraftTurn();
    this.broadcastSnapshot();
  }

  private dealNextOpeningDraftTurn(): void {
    const humans = this.getHumanPlayers();
    const humanPickCount = humans.length >= 4 ? 4 : 3;

    if (this.openingDraft.completedPicks >= 4) {
      this.enterFiveSecondCountdown();
      return;
    }

    if (humans.length < 4 && this.openingDraft.completedPicks >= humanPickCount) {
      this.executeAiFifthCardPlacement();
      return;
    }

    const turnIdx = this.openingDraft.completedPicks;
    const pickerId = this.openingTurnQueue[turnIdx] || null;
    const picker = pickerId ? this.players.get(pickerId) : undefined;

    this.openingHandCards = this.deckManager.drawHand(3);
    // Emit Ace Rumor to enemy team if a Named Ace appears in the opening hand
    if (picker) {
      for (const c of this.openingHandCards) {
        this.emitAceRumorFromDraftCard(c, picker.state.team);
      }
    }

    this.openingDraft.currentTurnIndex = turnIdx;
    this.openingDraft.currentPickerId = pickerId;
    this.openingDraft.currentPickerName = picker ? picker.state.name : 'Expedition Leader';
    this.openingDraft.hand = this.openingHandCards.map((c, idx) =>
      TileGenerator.buildDraftOption(c, `open_${turnIdx}_${idx}`)
    );
    this.openingDraft.selectedHandIndex = 0;
    this.openingDraft.rotation = 0;
    this.openingBotThinkTimer = this.fastMatch
      ? 0.2
      : BOT_DRAFT_THINK_MIN_SEC + Math.random() * (BOT_DRAFT_THINK_MAX_SEC - BOT_DRAFT_THINK_MIN_SEC);
  }

  public handleOpeningDraftSelect(socketId: string, payload: SelectDraftOptionPayload): void {
    if (this.phase !== 'opening_draft' || this.openingDraft.awaitingAiFifth) return;
    if (this.openingDraft.currentPickerId !== socketId) return;

    const idx = Math.floor(Number(payload.optionIndex));
    if (idx >= 0 && idx < this.openingDraft.hand.length) {
      this.openingDraft.selectedHandIndex = idx;
      this.broadcastSnapshot();
    }
  }

  public handleOpeningDraftRotate(socketId: string, payload?: RotateDraftPayload): void {
    if (this.phase !== 'opening_draft' || this.openingDraft.awaitingAiFifth) return;
    if (this.openingDraft.currentPickerId !== socketId) return;

    const delta = payload?.delta === -1 ? -1 : 1;
    this.openingDraft.rotation = normalizeRotation(this.openingDraft.rotation + delta);
    this.broadcastSnapshot();
  }

  public handleOpeningDraftPlace(socketId: string, payload: PlaceTilePayload): void {
    if (this.phase !== 'opening_draft' || this.openingDraft.awaitingAiFifth) return;
    if (this.openingDraft.currentPickerId !== socketId) return;

    const selectedCard =
      this.openingHandCards[this.openingDraft.selectedHandIndex] || this.openingHandCards[0];
    if (!selectedCard) return;

    const { gridX, gridZ } = payload;
    const rot = normalizeRotation(payload.rotation);
    const key = this.tileKey(gridX, gridZ);
    if (this.tiles.has(key)) return;

    const picker = this.players.get(socketId);
    const pickerTeam = picker?.state.team ?? null;
    const openSlots = this.computeOpenExits(pickerTeam);
    const slot = openSlots.find((s) => s.gridX === gridX && s.gridZ === gridZ);
    if (!slot) return;
    if (!cardCanAttachToSlot(selectedCard.baseExits, rot, slot)) return;

    const pickerName = picker ? picker.state.name : 'Hero';

    // Return unpicked hand cards to bottom of deterministic deck
    const unused = this.openingHandCards.filter((c) => c.id !== selectedCard.id);
    this.deckManager.returnUnusedCards(unused);
    this.openingHandCards = [];

    const bundle = TileGenerator.buildTileFromCard(
      selectedCard,
      gridX,
      gridZ,
      rot,
      pickerName
    );
    bundle.tile.placedByTeam = pickerTeam;
    bundle.tile.teamHalf = getSocketHemisphere(gridX, gridZ);
    this.mountBuiltTileBundle(bundle, false);

    this.openingDraft.completedPicks += 1;
    this.openingDraft.placedOrder.push({
      pickNumber: this.openingDraft.completedPicks,
      gridX,
      gridZ,
      cardId: selectedCard.id,
      cardNumber: selectedCard.cardNumber,
      cardName: selectedCard.name,
      biome: selectedCard.biome,
      placedBy: pickerName,
      isAiFifth: false,
      flankLabel: slot.flankTag || slot.label,
    });

    if (picker) {
      picker.state.score.tilesExplored += 1;
      this.recomputeScore(picker.state);
    }

    this.dealNextOpeningDraftTurn();
    this.broadcastSnapshot();
  }

  /**
   * Lets a player optionally ask the AI to place the current draft turn (or auto-completes on 60s expiry).
   */
  public handleOpeningDraftAiAssist(socketId: string): void {
    if (this.phase !== 'opening_draft') return;
    if (this.openingDraft.awaitingAiFifth) {
      // Allow skipping the remaining 2.5s AI reveal preview right into the 5-to-1 countdown
      this.enterFiveSecondCountdown();
      return;
    }
    if (this.openingDraft.currentPickerId !== socketId) return;
    this.autoPlaceCurrentOpeningTurn();
    this.broadcastSnapshot();
  }

  private autoPlaceCurrentOpeningTurn(): void {
    const picker = this.openingDraft.currentPickerId
      ? this.players.get(this.openingDraft.currentPickerId)
      : undefined;
    const pickerTeam = picker?.state.team ?? null;
    const openSlots = this.computeOpenExits(pickerTeam);
    const seed = this.deckManager.getVoteState().deckSeed + this.openingDraft.completedPicks * 97;
    const teamBias = pickerTeam ? this.getTeamPlacementBias(pickerTeam) : undefined;

    // Bots weigh every card in the hand; a human's auto-assist keeps the card they selected
    let selectedCard =
      this.openingHandCards[this.openingDraft.selectedHandIndex] || this.openingHandCards[0];
    let decision: AiPlacementDecision | null = null;
    if (picker?.state.isBot) {
      this.openingHandCards.forEach((card, idx) => {
        const d = this.placementSystem.chooseAiWildcardPlacement(
          card,
          this.tiles,
          openSlots,
          seed,
          teamBias,
          pickerTeam
            ? (slot, rot) =>
                !this.placementSystem.wouldSoftLockTeamNetwork(
                  this.tiles,
                  this.stateMachine.getSpineGates(),
                  pickerTeam,
                  slot.gridX,
                  slot.gridZ,
                  card.baseExits,
                  rot,
                  card.biome
                )
            : undefined
        );
        if (d && (!decision || d.totalScore > decision.totalScore)) {
          decision = d;
          selectedCard = card;
          this.openingDraft.selectedHandIndex = idx;
        }
      });
    } else if (selectedCard) {
      const cardRef = selectedCard;
      decision = this.placementSystem.chooseAiWildcardPlacement(
        cardRef,
        this.tiles,
        openSlots,
        seed,
        teamBias,
        pickerTeam
          ? (slot, rot) =>
              !this.placementSystem.wouldSoftLockTeamNetwork(
                this.tiles,
                this.stateMachine.getSpineGates(),
                pickerTeam,
                slot.gridX,
                slot.gridZ,
                cardRef.baseExits,
                rot,
                cardRef.biome
              )
          : undefined
      );
    }
    if (!selectedCard || !decision) return;
    const chosen: AiPlacementDecision = decision;
    this.openingDraft.rotation = chosen.rotation;

    const unused = this.openingHandCards.filter((c) => c.id !== selectedCard.id);
    this.deckManager.returnUnusedCards(unused);
    this.openingHandCards = [];

    const pickerName = picker?.state.isBot
      ? this.openingDraft.currentPickerName
      : `${this.openingDraft.currentPickerName} (Auto)`;
    const slot = openSlots.find(
      (s) => s.gridX === chosen.gridX && s.gridZ === chosen.gridZ
    );

    const bundle = TileGenerator.buildTileFromCard(
      selectedCard,
      chosen.gridX,
      chosen.gridZ,
      chosen.rotation,
      pickerName
    );
    const chosenHemi = getSocketHemisphere(chosen.gridX, chosen.gridZ);
    bundle.tile.placedByTeam =
      chosenHemi === 'crimson' ? 'crimson' : chosenHemi === 'cobalt' ? 'cobalt' : pickerTeam;
    bundle.tile.teamHalf = chosenHemi;
    this.mountBuiltTileBundle(bundle, false);

    this.openingDraft.completedPicks += 1;
    this.openingDraft.placedOrder.push({
      pickNumber: this.openingDraft.completedPicks,
      gridX: chosen.gridX,
      gridZ: chosen.gridZ,
      cardId: selectedCard.id,
      cardNumber: selectedCard.cardNumber,
      cardName: selectedCard.name,
      biome: selectedCard.biome,
      placedBy: pickerName,
      isAiFifth: false,
      flankLabel: slot?.flankTag || slot?.label || `(${chosen.gridX}, ${chosen.gridZ})`,
    });

    this.dealNextOpeningDraftTurn();
  }

  /**
   * Draws the final opening card from the top of the locked deck and places it via the AI Replayability Algorithm.
   */
  private executeAiFifthCardPlacement(): void {
    const fifthCard = this.deckManager.drawTopCard();
    if (!fifthCard) {
      this.enterFiveSecondCountdown();
      return;
    }

    // Balance AI Replayability Wildcard across whichever side has fewer player-placed tiles!
    let crimsonPlaced = 0;
    let cobaltPlaced = 0;
    for (const t of this.tiles.values()) {
      if (t.isStartingCross) continue;
      const hemi = getSocketHemisphere(t.gridX, t.gridZ);
      if (hemi === 'crimson') crimsonPlaced++;
      else if (hemi === 'cobalt') cobaltPlaced++;
    }
    const balanceTeam: TeamId | null =
      crimsonPlaced < cobaltPlaced ? 'crimson' : cobaltPlaced < crimsonPlaced ? 'cobalt' : null;
    const openSlots = this.computeOpenExits(balanceTeam);
    const decision = this.placementSystem.chooseAiWildcardPlacement(
      fifthCard,
      this.tiles,
      openSlots,
      this.deckManager.getVoteState().deckSeed + 5555
    );

    if (decision) {
      const slot = openSlots.find(
        (s) => s.gridX === decision.gridX && s.gridZ === decision.gridZ
      );
      const bundle = TileGenerator.buildTileFromCard(
        fifthCard,
        decision.gridX,
        decision.gridZ,
        decision.rotation,
        'AI Replayability Director',
        { isAiFifth: true }
      );
      const fifthHemi = getSocketHemisphere(decision.gridX, decision.gridZ);
      bundle.tile.placedByTeam =
        fifthHemi === 'crimson' ? 'crimson' : fifthHemi === 'cobalt' ? 'cobalt' : null;
      bundle.tile.teamHalf = fifthHemi;
      this.mountBuiltTileBundle(bundle, false);

      this.openingDraft.completedPicks = 4;
      this.openingDraft.currentTurnIndex = 3;
      this.openingDraft.currentPickerId = null;
      this.openingDraft.currentPickerName = 'AI Replayability Director';
      this.openingDraft.awaitingAiFifth = true;
      this.openingDraft.aiRevealSeconds = this.fastMatch ? 0.4 : 2.8;
      this.openingDraft.hand = [TileGenerator.buildDraftOption(fifthCard, 'ai_fifth')];
      this.openingDraft.selectedHandIndex = 0;
      this.openingDraft.rotation = decision.rotation;
      this.openingDraft.aiDecision = decision;
      this.openingDraft.placedOrder.push({
        pickNumber: 4,
        gridX: decision.gridX,
        gridZ: decision.gridZ,
        cardId: fifthCard.id,
        cardNumber: fifthCard.cardNumber,
        cardName: fifthCard.name,
        biome: fifthCard.biome,
        placedBy: 'AI Replayability Director',
        isAiFifth: true,
        flankLabel: slot?.flankTag || slot?.label || `(${decision.gridX}, ${decision.gridZ})`,
      });

      // Record opening footprint in rolling match history for future match variety!
      this.replayabilityPlacer.recordMatchOpening(this.tiles.values());
    } else {
      this.enterFiveSecondCountdown();
    }
  }

  // ===========================================================================
  // PHASE 3: 3D WORLD READY -> 5-TO-1 COUNTDOWN -> ACTIVE PLAY
  // ===========================================================================
  private enterFiveSecondCountdown(): void {
    this.openingDraft.active = false;
    this.openingDraft.awaitingAiFifth = false;
    this.openingDraft.aiRevealSeconds = 0;
    this.phase = 'countdown';
    this.countdownSeconds = this.fastMatch ? 1.5 : 5.0;

    for (const p of this.players.values()) {
      const pt = MapGridAndSpineBuilder.getTeamSpawnPoint(p.state.team, p.state.slotIndex);
      p.state.x = pt.x;
      p.state.z = pt.z;
      p.state.vx = 0;
      p.state.vz = 0;
      p.state.isPlacingTile = false;
      p.state.pendingDraft = null;
      p.state.animState = 'idle';
    }

    this.setBanner(
      `${this.deckManager.getLockedDeckName()} — World Forged!`,
      `${this.tiles.size} tiles ready (Split Fountains + Spine + Draft). Act 1 Drawbridge is RAISED!`,
      'gold'
    );
    this.broadcastSnapshot();
  }

  private launchMatch(): void {
    this.phase = 'playing';
    this.countdownSeconds = 0;
    this.matchElapsedSeconds = 0;
    this.stateMachine.reset();
    this.narrator.reset();
    this.setRoomPvpDamageEnabled(false);
    this.nextWaystoneSeconds = 45;
    this.activeWaystoneTileId = null;
    this.fogSpreadTimer = 45;
    this.nextPatrolSec = 60;
    this.nextObjectiveSec = OBJECTIVE_TIMES[0];
    this.spawnedObjectiveIndex = 0;
    this.minibossTelegraphed = false;
    this.activeObjective = null;
    this.lastObjectiveHitTeam = null;
    this.boardingPassCarrierId = null;
    this.boardingPassPos = null;
    this.act2Announced = false;
    this.act3Announced = false;
    this.collapseWarningTimers.clear();
    this.collapseFogTickTimer = 1.0;
    this.aceRumors = this.aceRumors.map((r) => ({
      ...r,
      createdAtSec: 0,
      expiresAtSec: WORLD_ECHO_CONFIG.aceRumorDurationSec,
    }));
    this.warForgePulseTimer = WORLD_ECHO_CONFIG.warForgePulseIntervalSec;
    this.harpoonEchoTimer = 6.0;
    this.boardingWindowSec = 0;
    this.syncActiveBossForDeck();
    this.bossSlayerTeam = null;
    this.grommakSlayerTeam = null;
    this.zeppelinChannelHeroId = null;
    this.zeppelinChannelTeam = null;
    this.zeppelinChannelProgress = 0;
    this.zeppelinChannelDuration = BASE_CHANNEL_DURATION;
    this.winnerTeam = null;
    this.winReason = null;
    this.teamGoldEarned = { crimson: 0, cobalt: 0 };
    this.teamBonusScore = { crimson: 0, cobalt: 0 };
    this.territoryDripTimer = DRIP_INTERVAL_SEC;
    this.heroAggression.clear();
    this.act1ScrollDrops = { crimson: 0, cobalt: 0 };
    this.act1ScrollCooldown = { crimson: 0, cobalt: 0 };
    this.matchActPhase = 'ACT1_LAND_GRAB';

    for (const p of this.players.values()) {
      p.visitedSeamKeys.clear();
      p.lastTileId = undefined;
      p.triageMarkTimer = 0;
      p.triageMarkBonus = 0;
      const pt = MapGridAndSpineBuilder.getTeamSpawnPoint(p.state.team, p.state.slotIndex);
      p.state.x = pt.x;
      p.state.z = pt.z;
      p.state.vx = 0;
      p.state.vz = 0;
      p.state.animState = 'idle';
      p.state.isPlacingTile = false;
    }

    this.telemetry.startMatch(
      this.roomCode,
      Array.from(this.players.values()).map((p) => p.state),
      this.tiles.values(),
      MAX_MAP_TILES
    );
    this.telemetry.setDeckFallback(this.deckManager.didDeckFallback());

    const bossDef = getWorldBossById(this.activeBossId);
    this.setBanner(
      `ACT 1: ${bossDef.name.toUpperCase()} AWAITS AT (0,0)!`,
      `${bossDef.element} • ${bossDef.archetype} — ${bossDef.tacticalPreview[0]} ${bossDef.tacticalPreview[1]}`,
      'gold'
    );
  }

  /** Resolves the active World Boss from the locked deck and syncs Narrator + Miniboss preview state. */
  private syncActiveBossForDeck(): void {
    const lockedDeckId = this.deckManager.getLockedDeckId();
    this.activeBossId = getWorldBossIdForDeck(lockedDeckId);
    this.narrator.setActiveBossId(this.activeBossId);
    this.narrator.setActiveDeckId(lockedDeckId);
    const bossDef = getWorldBossById(this.activeBossId);
    if (!this.miniboss.spawned) {
      this.miniboss = {
        spawned: false,
        defeated: false,
        bossId: null,
        worldBossId: bossDef.id,
        name: bossDef.name,
        title: bossDef.title,
        hp: getWorldBossSpawnStats(bossDef).maxHp,
        maxHp: getWorldBossSpawnStats(bossDef).maxHp,
        x: 0,
        z: 0,
      };
    }
  }

  private mountBuiltTileBundle(
    bundle: ReturnType<typeof TileGenerator.buildTileFromCard>,
    spawnInitialGuards: boolean
  ): void {
    const key = this.tileKey(bundle.tile.gridX, bundle.tile.gridZ);
    const tier = isSpineLandmarkTile(bundle.tile)
      ? 1
      : bundle.tile.forceDangerTier ??
        computeTileDangerTier(bundle.tile.gridX, bundle.tile.gridZ, bundle.tile.tier === 'landmark', [
          MapGridAndSpineBuilder.getTeamFountainGrid('crimson'),
          MapGridAndSpineBuilder.getTeamFountainGrid('cobalt'),
        ]);
    if (!isSpineLandmarkTile(bundle.tile)) bundle.tile.dangerTier = tier;
    this.tiles.set(key, bundle.tile);
    if (bundle.compiledTopology) {
      this.compiledTopologies.set(bundle.tile.id, bundle.compiledTopology);
    } else {
      this.recompileTileTopology(bundle.tile);
    }

    // Update Ace Rumor coordinates when an Ace tile lands on the map (without leaking floating text to the drafter team)
    if (!bundle.tile.isStartingCross && bundle.tile.placedByTeam) {
      const rumor = createAceRumorPing(
        this.nextId('rumor'),
        bundle.tile,
        bundle.tile.placedByTeam,
        this.matchElapsedSeconds
      );
      if (rumor) {
        this.aceRumors = [
          ...this.aceRumors.filter((r) => r.aceId !== rumor.aceId),
          rumor,
        ];
      }
    }

    // Spawners sleep until a hero comes near, then send their garrison and timed reinforcements
    void spawnInitialGuards;
    const lockedDeckId = this.deckManager.getLockedDeckId() ?? 'emerald_weald';
    if (bundle.spawners.length > 0) {
      this.initialSpawnerCountByTile.set(bundle.tile.id, bundle.spawners.length);
    }
    const spawnerHp = TILE_TIERS[tier].spawnerHp;
    for (const sp of bundle.spawners) {
      this.spawners.set(sp.id, {
        ...sp,
        hp: spawnerHp,
        maxHp: spawnerHp,
        tier,
        awake: false,
        warded: false,
        spawnTimer: TILE_TIERS[tier].reinforceSec,
        heroAbsentSec: 0,
        halfWaveFired: false,
        wavesSent: 0,
        maxReinforcements: TILE_TIERS[tier].maxReinforcements,
        deckVariantName: getDeckSpawnerVariantName(lockedDeckId, sp.kind),
      });
    }
    // Landmark tiles run a gold shop instead of handing out free resource pickups
    if (!getTileShopId(bundle.tile)) {
      for (const res of bundle.resources) {
        this.resources.set(res.id, res);
      }
    }
    if (bundle.shrine) {
      this.shrines.set(bundle.shrine.id, bundle.shrine);
    }

    // Interactive set-pieces: drop any left by a tile previously mounted on this spot, then add the new ones
    this.tileFeatureSystem.mountTileFeatures(bundle.tile.id, bundle.features);
  }

  // ===========================================================================
  // TILE FEATURES (delegated to server/src/game/tileFeatureSystem.ts)
  // ===========================================================================
  private isFeatureHittable(feat: TileFeatureState): boolean {
    return this.tileFeatureSystem.isFeatureHittable(feat);
  }

  public handleInteractFeature(socketId: string): boolean {
    const p = this.players.get(socketId);
    if (!p || p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) return false;
    if (this.phase !== 'playing' && this.phase !== 'miniboss' && this.phase !== 'extraction') return false;
    const ok = this.tileFeatureSystem.interactNearestFeature(p.state);
    if (ok) this.broadcastSnapshot();
    return ok;
  }

  private createSpecialistAIHost(): SpecialistAIHost {
    return {
      getPlayers: () => Array.from(this.players.values(), (p) => p.state),
      getTileFeatures: () => this.tileFeatures.values(),
      isPointWalkable: (wx, wz, r) => this.isPointWalkable(wx, wz, r),
      isPointInsideLineHazard: (px, pz, cx, cz, angle, length, halfWidth) =>
        isPointInsideLineHazard(px, pz, cx, cz, angle, length, halfWidth),
      spawnTelegraph: (args) => {
        const tgId = this.nextId('tg');
        this.telegraphs.set(tgId, {
          id: tgId,
          ownerId: args.ownerId,
          kind: args.kind,
          x: args.x,
          z: args.z,
          radius: args.radius,
          angle: args.angle,
          length: args.length,
          arcDegrees: args.arcDegrees,
          ttl: args.ttl,
          maxTtl: args.ttl,
          color: args.color,
          tickTimer: args.ttl,
          triggered: false,
          damage: args.damage,
          cause: args.cause,
          specialistAttack: args.specialistAttack,
        });
        return tgId;
      },
      spawnVisualEffect: (ownerId, kind, x, z, aimAngle, radius, color, ttl) =>
        this.spawnVisualEffect(ownerId, kind, x, z, aimAngle, radius, color, ttl),
      damagePlayer: (player, rawDamage, source, attacker, cause) =>
        this.damagePlayer(player, rawDamage, source, attacker, cause),
      pushHeroDirectional: (hero, dirX, dirZ, dist) =>
        this.pushHeroDirectional(hero, dirX, dirZ, dist),
      revealHero: (playerId, seconds) => this.revealHero(playerId, seconds),
      tipBrazierByEnemy: (featureId, ox, oz, tx, tz) =>
        this.tileFeatureSystem.tipBrazierByEnemy(featureId, ox, oz, tx, tz),
      pushFloatingEvent: (x, z, text, color, kind) =>
        this.pushFloatingEvent(x, z, text, color, kind),
      mobCause: (en) => {
        const internal = this.enemies.get(en.id);
        return internal ? this.mobCause(internal) : { kind: 'mob', name: en.specialistTitle ?? 'Specialist' };
      },
      mobDamage: (en, rawDmg) => {
        const internal = this.enemies.get(en.id);
        return internal ? this.mobDamage(internal, rawDmg) : rawDmg;
      },
      clearChannelingByEnemyId: (enemyId) => {
        const internal = this.enemies.get(enemyId);
        if (internal) internal.channeling = false;
      },
    };
  }

  /** A hero's hit landed on a set-piece. Hits on anything not ready (or on brush) do nothing. */
  private damageFeature(f: InternalTileFeature, amount: number, attacker: PlayerState): void {
    this.tileFeatureSystem.damageFeature(f, amount, attacker);
  }

  /** Runs every set-piece's timers, puddles, deck features, statue walls, and passive patches. */
  private updateTileFeatures(dt: number): void {
    this.tileFeatureSystem.update(dt);
  }

  private crackBossIronhide(boss: InternalEnemy, reason: string): void {
    if (!boss.isBoss || boss.worldBossId !== 'grommak') return;
    boss.ironhideCrackedTimer = Math.max(
      boss.ironhideCrackedTimer ?? 0,
      WORLD_BOSS_COMBAT_CONFIG.grommakCrackedArmorDurationSec
    );
    boss.ironhideCracked = true;
    this.miniboss.ironhideCracked = true;
    this.pushFloatingEvent(
      boss.x,
      boss.z,
      `IRONHIDE CRACKED! (-15% ARMOR • ${reason})`,
      '#fde047',
      'crit'
    );
  }

  private getCrucibleIcePillars(): IcePillarCover[] {
    const pillars: IcePillarCover[] = [];
    for (const tile of this.tiles.values()) {
      const tx = tile.gridX * TILE_WORLD_SIZE;
      const tz = tile.gridZ * TILE_WORLD_SIZE;
      for (const obs of tile.obstacles) {
        if (obs.kind !== 'glacial_pillar' || !obs.isBossPillar) continue;
        if (obs.hp !== undefined && obs.hp <= 0) continue;
        pillars.push({
          id: obs.id,
          x: tx + obs.x,
          z: tz + obs.z,
          radius: obs.radius * (obs.scale ?? 1),
          hp: obs.hp,
        });
      }
    }
    return pillars;
  }

  private spawnBossIcePillar(wx: number, wz: number): void {
    const gx = Math.round(wx / TILE_WORLD_SIZE);
    const gz = Math.round(wz / TILE_WORLD_SIZE);
    const tile = this.tiles.get(this.tileKey(gx, gz));
    if (!tile) return;

    // Enforce pillar cap on tile so the Crucible stays navigable
    const existingBossPillars = tile.obstacles.filter((o) => o.isBossPillar);
    if (existingBossPillars.length >= WORLD_BOSS_COMBAT_CONFIG.skaldMaxPillars) {
      const oldestId = existingBossPillars[0].id;
      tile.obstacles = tile.obstacles.filter((o) => o.id !== oldestId);
    }

    const lx = wx - gx * TILE_WORLD_SIZE;
    const lz = wz - gz * TILE_WORLD_SIZE;
    tile.obstacles.push({
      id: this.nextId('icepillar'),
      x: Number(lx.toFixed(2)),
      z: Number(lz.toFixed(2)),
      radius: WORLD_BOSS_COMBAT_CONFIG.skaldPillarRadius,
      kind: 'glacial_pillar',
      scale: 1.45,
      hp: WORLD_BOSS_COMBAT_CONFIG.skaldPillarHp,
      maxHp: WORLD_BOSS_COMBAT_CONFIG.skaldPillarHp,
      isBossPillar: true,
      expiresAt: Date.now() + WORLD_BOSS_COMBAT_CONFIG.skaldPillarDurationMs,
    });
  }

  private damageIcePillarAt(wx: number, wz: number, hitRadius: number, damage: number): boolean {
    const gx = Math.round(wx / TILE_WORLD_SIZE);
    const gz = Math.round(wz / TILE_WORLD_SIZE);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const tile = this.tiles.get(this.tileKey(gx + dx, gz + dz));
        if (!tile) continue;
        const tx = tile.gridX * TILE_WORLD_SIZE;
        const tz = tile.gridZ * TILE_WORLD_SIZE;
        for (let i = 0; i < tile.obstacles.length; i++) {
          const obs = tile.obstacles[i];
          if (!obs.isBossPillar || obs.hp === undefined) continue;
          const ox = tx + obs.x;
          const oz = tz + obs.z;
          if (Math.hypot(ox - wx, oz - wz) <= obs.radius * (obs.scale ?? 1) + hitRadius) {
            obs.hp = Math.max(0, obs.hp - Math.max(1, Math.round(damage)));
            this.pushFloatingEvent(ox, oz, `-${Math.round(damage)}`, '#bae6fd', 'enemy_hit');
            if (obs.hp <= 0) {
              tile.obstacles.splice(i, 1);
              this.spawnVisualEffect('ice_pillar', 'frost_nova', ox, oz, 0, 2.6, '#7dd3fc', 0.35);
              this.pushFloatingEvent(ox, oz, 'ICE PILLAR SHATTERED!', '#38bdf8', 'status');
            }
            return true;
          }
        }
      }
    }
    return false;
  }

  private pushHeroDirectional(
    hero: PlayerState,
    dirX: number,
    dirZ: number,
    rawDistance: number
  ): void {
    const len = Math.hypot(dirX, dirZ);
    if (len < 0.001) return;
    const kbMult = getKnockbackResistMultiplier(this.tiles.values(), hero.team);
    const totalDist = rawDistance * kbMult;
    const heroRadius = Math.max(
      0.48,
      (HERO_ROSTER[hero.heroClass] || HERO_ROSTER.garrik).collisionRadius || HERO_BODY_RADIUS
    );
    applyClampedKnockback(hero, dirX, dirZ, totalDist, heroRadius, (wx, wz, r) =>
      this.isPointWalkable(wx, wz, r)
    );
    interruptZeppelinChannel(
      {
        active: this.zeppelin.arrived,
        channelingHeroId: this.zeppelinChannelHeroId,
        channelingTeam: this.zeppelinChannelTeam,
        progress: this.zeppelinChannelProgress,
        duration: this.zeppelinChannelDuration,
      },
      hero.id
    );
  }

  private pushHeroRadial(
    hero: PlayerState,
    originX: number,
    originZ: number,
    rawDistance: number,
    pullInward = false
  ): void {
    const dx = pullInward ? originX - hero.x : hero.x - originX;
    const dz = pullInward ? originZ - hero.z : hero.z - originZ;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;
    const kbMult = pullInward ? 1.0 : getKnockbackResistMultiplier(this.tiles.values(), hero.team);
    const totalDist = pullInward
      ? Math.min(rawDistance, Math.max(0, len - 2.2))
      : rawDistance * kbMult;
    const heroRadius = Math.max(
      0.48,
      (HERO_ROSTER[hero.heroClass] || HERO_ROSTER.garrik).collisionRadius || HERO_BODY_RADIUS
    );
    applyClampedKnockback(hero, dx, dz, totalDist, heroRadius, (wx, wz, r) =>
      this.isPointWalkable(wx, wz, r)
    );
    interruptZeppelinChannel(
      {
        active: this.zeppelin.arrived,
        channelingHeroId: this.zeppelinChannelHeroId,
        channelingTeam: this.zeppelinChannelTeam,
        progress: this.zeppelinChannelProgress,
        duration: this.zeppelinChannelDuration,
      },
      hero.id
    );
  }

  private applyPlayerHeal(hero: PlayerState, rawAmount: number): number {
    if (rawAmount <= 0) return 0;
    const mult =
      (hero.grievousBurnTimer ?? 0) > 0
        ? WORLD_BOSS_COMBAT_CONFIG.balgorathGrievousHealMult
        : 1.0;
    const effective = rawAmount * mult;
    const before = hero.hp;
    hero.hp = Math.min(hero.maxHp, hero.hp + effective);
    return Math.max(0, hero.hp - before);
  }

  /** A hero who attacks (or is caught by Fungalina's trap) is visible for `seconds`, even inside brush. */
  private revealHero(playerId: string, seconds: number): void {
    this.tileFeatureSystem.revealHero(playerId, seconds);
  }

  /** Glowcap Brush stealth: works out `concealed` for every hero each tick. */
  private updateBrushConcealment(dt: number): void {
    this.tileFeatureSystem.updateBrushConcealment(dt);
  }

  // ===========================================================================
  // PLAYER INPUT, ABILITIES & INVINCIBLE FROZEN IN-GAME TILE PLACEMENT
  // ===========================================================================
  public handleInput(socketId: string, input: PlayerInputState): void {
    const p = this.players.get(socketId);
    if (!p) return;

    const rawSeq =
      typeof input.seq === 'number' && Number.isFinite(input.seq)
        ? Math.floor(input.seq)
        : undefined;
    if (rawSeq !== undefined) {
      if (rawSeq < p.latestInputSeq) return;
      p.latestInputSeq = rawSeq;
    }

    p.input = {
      ...(rawSeq !== undefined ? { seq: rawSeq } : {}),
      moveX: Math.max(-1, Math.min(1, Number(input.moveX) || 0)),
      moveZ: Math.max(-1, Math.min(1, Number(input.moveZ) || 0)),
      aimAngle: Number(input.aimAngle) || 0,
      aimWorldX: Number(input.aimWorldX) || 0,
      aimWorldZ: Number(input.aimWorldZ) || 0,
      primaryAttack: Boolean(input.primaryAttack),
      abilityQ: Boolean(input.abilityQ),
      abilityW: Boolean(input.abilityW),
      abilityE: Boolean(input.abilityE),
      abilityR: Boolean(input.abilityR),
      interact: Boolean(input.interact),
    };
  }

  public handleAbilityTrigger(socketId: string, payload: AbilityTriggerPayload): void {
    const p = this.players.get(socketId);
    if (!p || p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) return;
    if (
      this.phase === 'lobby' ||
      this.phase === 'deck_vote' ||
      this.phase === 'opening_draft' ||
      this.phase === 'countdown' ||
      this.phase === 'gameover'
    ) {
      return;
    }

    const triggerPayload: AbilityTriggerPayload = {
      ...payload,
      moveX: payload.moveX !== undefined ? payload.moveX : p.input.moveX,
      moveZ: payload.moveZ !== undefined ? payload.moveZ : p.input.moveZ,
    };

    const empoweredRef = { value: p.nextShotEmpowered };
    AbilityInputHandler.handleDiscreteTrigger(
      p.state,
      triggerPayload,
      empoweredRef,
      this.createCombatContext()
    );
    p.nextShotEmpowered = empoweredRef.value;
    this.broadcastSnapshot();
  }

  private emitAceRumorFromDraftCard(card: TileCardDefinition, placedByTeam: TeamId): void {
    const rumor = createAceRumorPing(
      this.nextId('rumor'),
      { name: card.name, lateGameDynamic: card.lateGameDynamic, gridX: 0, gridZ: 0 },
      placedByTeam,
      this.matchElapsedSeconds
    );
    if (rumor) {
      this.aceRumors = [
        ...this.aceRumors.filter((r) => r.aceId !== rumor.aceId),
        rumor,
      ];
    }
  }

  private triggerFrozenTilePlacement(
    p: InternalPlayer,
    source: 'chest' | 'scroll',
    originX: number,
    originZ: number
  ): boolean {
    if (p.state.pendingDraft || p.state.isPlacingTile) return false;
    if (
      this.tiles.size >= MAX_MAP_TILES ||
      this.computeOpenExits(p.state.team).length === 0
    ) {
      return false;
    }

    const drawnCards = this.deckManager.drawDistinctBiomeHand(2);
    if (drawnCards.length === 0) return false;

    for (const c of drawnCards) {
      this.emitAceRumorFromDraftCard(c, p.state.team);
    }

    const draft = TileGenerator.createDraftFromCards(p.state.id, drawnCards, source);
    p.state.pendingDraft = draft;
    // INVINCIBLE FROZEN CHARACTER STATE while placing!
    p.state.isPlacingTile = true;
    p.state.vx = 0;
    p.state.vz = 0;
    p.state.animState = 'idle';

    this.pushFloatingEvent(
      originX,
      originZ,
      source === 'scroll'
        ? 'Map Scroll Claimed! Stasis Shield Active — Place Tile!'
        : 'Waystone Opened! Stasis Shield Active — Place Tile!',
      '#38bdf8',
      'loot'
    );
    return true;
  }

  public handleOpenChest(socketId: string): void {
    const p = this.players.get(socketId);
    if (!p || p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) return;
    if (p.state.pendingDraft) return;
    if (this.phase !== 'playing' && this.phase !== 'miniboss' && this.phase !== 'extraction') return;

    let targetTile: TileData | null = null;
    let bestDist = Infinity;

    for (const tile of this.tiles.values()) {
      if (!tile.chestId || !tile.chestActive || tile.chestOpened) continue;
      const worldChestX = tile.gridX * TILE_WORLD_SIZE + tile.chestX;
      const worldChestZ = tile.gridZ * TILE_WORLD_SIZE + tile.chestZ;
      const dist = Math.hypot(p.state.x - worldChestX, p.state.z - worldChestZ);
      if (dist <= 5.8 && dist < bestDist) {
        bestDist = dist;
        targetTile = tile;
      }
    }

    if (!targetTile) {
      if (this.tileFeatureSystem.interactNearestFeature(p.state)) {
        this.broadcastSnapshot();
      }
      return;
    }

    const cx = targetTile.gridX * TILE_WORLD_SIZE + targetTile.chestX;
    const cz = targetTile.gridZ * TILE_WORLD_SIZE + targetTile.chestZ;

    if (targetTile.chestLocked) {
      const rem = targetTile.chestGuardsRemaining || 0;
      this.pushFloatingEvent(
        cx,
        cz,
        `WARDED! Slay ${rem} Guardian${rem === 1 ? '' : 's'} First!`,
        '#c084fc',
        'status'
      );
      this.emitSoundEvent({
        kind: 'chest_locked',
        x: cx,
        z: cz,
        heroId: p.state.heroClass,
        playerId: p.state.id,
        voiceCategory: 'chest_locked',
        priority: 'high',
      });
      this.broadcastSnapshot();
      return;
    }

    if (targetTile.chestChannelPlayerId && targetTile.chestChannelPlayerId !== p.state.id) {
      this.pushFloatingEvent(cx, cz, 'Another hero is channeling!', '#fde047', 'status');
      this.broadcastSnapshot();
      return;
    }

    if (targetTile.chestChannelPlayerId !== p.state.id) {
      targetTile.chestChannelPlayerId = p.state.id;
      targetTile.chestChannelProgress = 0.02;
      // Grant 2-second interaction shield when channeling Exploration/Waystone Chest
      p.state.activeBuffs.shield = Math.max(p.state.activeBuffs.shield, 2.0);
      this.pushFloatingEvent(cx, cz, 'Channeling Waystone (2s Shield)...', '#38bdf8', 'status');
      this.emitSoundEvent({
        kind: 'chest_channel',
        x: cx,
        z: cz,
        heroId: p.state.heroClass,
        playerId: p.state.id,
      });
      this.broadcastSnapshot();
    }
  }

  private completeWaystoneChestOpen(targetTile: TileData, p: InternalPlayer): void {
    const cx = targetTile.gridX * TILE_WORLD_SIZE + targetTile.chestX;
    const cz = targetTile.gridZ * TILE_WORLD_SIZE + targetTile.chestZ;

    targetTile.chestActive = false;
    targetTile.chestOpened = true;
    targetTile.chestLocked = false;
    targetTile.chestGuardsRemaining = 0;
    targetTile.chestChannelProgress = 0;
    targetTile.chestChannelPlayerId = null;

    if (this.activeWaystoneTileId === targetTile.id) {
      this.activeWaystoneTileId = null;
      this.nextWaystoneSeconds = 75;
    }

    p.state.gold += 45;
    this.grantXp(p.state, 55);
    this.giveCardToPlayer(p.state);

    this.emitSoundEvent({
      kind: 'chest_open',
      x: cx,
      z: cz,
      heroId: p.state.heroClass,
      playerId: p.state.id,
    });

    const startedPlacement = this.triggerFrozenTilePlacement(p, 'chest', cx, cz);
    if (!startedPlacement) {
      p.state.gold += 60;
      this.grantXp(p.state, 80);
      this.pushFloatingEvent(
        cx,
        cz,
        `Frontier Full (${MAX_MAP_TILES}) Relic Cache: +105 Gold & +135 XP!`,
        '#fde047',
        'loot'
      );
    }

    this.recomputeScore(p.state);
  }

  public handleSelectDraftOption(socketId: string, payload: SelectDraftOptionPayload): void {
    if (this.phase === 'opening_draft') {
      this.handleOpeningDraftSelect(socketId, payload);
      return;
    }
    const p = this.players.get(socketId);
    if (!p || !p.state.pendingDraft) return;
    const idx = Math.floor(Number(payload.optionIndex));
    if (idx >= 0 && idx < p.state.pendingDraft.options.length) {
      p.state.pendingDraft.selectedIndex = idx;
      this.broadcastSnapshot();
    }
  }

  public handleRotateDraft(socketId: string, payload?: RotateDraftPayload): void {
    if (this.phase === 'opening_draft') {
      this.handleOpeningDraftRotate(socketId, payload);
      return;
    }
    const p = this.players.get(socketId);
    if (!p || !p.state.pendingDraft) return;
    const delta = payload?.delta === -1 ? -1 : 1;
    p.state.pendingDraft.rotation = normalizeRotation(p.state.pendingDraft.rotation + delta);
    this.broadcastSnapshot();
  }

  public handlePlaceTile(socketId: string, payload: PlaceTilePayload): void {
    if (this.phase === 'opening_draft') {
      this.handleOpeningDraftPlace(socketId, payload);
      return;
    }

    const p = this.players.get(socketId);
    if (!p || !p.state.pendingDraft) return;

    if (this.tiles.size >= MAX_MAP_TILES) {
      p.state.pendingDraft = null;
      p.state.isPlacingTile = false;
      this.broadcastSnapshot();
      return;
    }

    const { gridX, gridZ } = payload;
    const rot = normalizeRotation(payload.rotation);
    const key = this.tileKey(gridX, gridZ);
    if (this.tiles.has(key)) return;

    const openSlots = this.computeOpenExits(p.state.team);
    const matchingSlot = openSlots.find((s) => s.gridX === gridX && s.gridZ === gridZ);
    if (!matchingSlot) return;

    const chosenOption =
      p.state.pendingDraft.options[p.state.pendingDraft.selectedIndex] ||
      p.state.pendingDraft.options[0];
    if (!chosenOption) return;

    if (!cardCanAttachToSlot(chosenOption.baseExits, rot, matchingSlot)) {
      return;
    }

    if (
      this.placementSystem.wouldSoftLockTeamNetwork(
        this.tiles,
        this.stateMachine.getSpineGates(),
        p.state.team,
        gridX,
        gridZ,
        chosenOption.baseExits,
        rot,
        chosenOption.biome
      )
    ) {
      this.pushFloatingEvent(
        p.state.x,
        p.state.z,
        'Cannot seal your team’s last open lane before reaching the Crucible!',
        '#f87171',
        'status'
      );
      return;
    }

    // Return unpicked card(s) to bottom of locked themed deck
    const unusedCards: TileCardDefinition[] = [];
    for (const opt of p.state.pendingDraft.options) {
      if (opt.cardId !== chosenOption.cardId) {
        const def = getCardById(this.requireLockedDeckId(), opt.cardId);
        if (def) unusedCards.push(def);
      }
    }
    this.deckManager.returnUnusedCards(unusedCards);

    const bundle = TileGenerator.buildTileFromDraftOption(
      this.requireLockedDeckId(),
      chosenOption,
      gridX,
      gridZ,
      rot,
      p.state.name
    );
    bundle.tile.placedByTeam = p.state.team;
    bundle.tile.teamHalf = getSocketHemisphere(gridX, gridZ);
    this.mountBuiltTileBundle(bundle, true);
    this.telemetry.recordEvent(
      this.matchElapsedSeconds,
      'TILE_DRAFTED',
      p.state.id,
      p.state.team,
      bundle.tile.id,
      { tileName: bundle.tile.name, gridX, gridZ }
    );

    // Immediately snap player out of invincible frozen mode back into live combat control!
    p.state.pendingDraft = null;
    p.state.isPlacingTile = false;
    p.state.activeBuffs.shield = Math.max(p.state.activeBuffs.shield, 1.6);

    p.state.score.tilesExplored += 1;
    p.state.gold += chosenOption.bonusGoldCache;
    this.grantXp(p.state, FARM_SHARE_CONFIG.tilePlacementXp);
    this.recomputeScore(p.state);

    const wx = gridX * TILE_WORLD_SIZE;
    const wz = gridZ * TILE_WORLD_SIZE;
    this.pushFloatingEvent(
      wx,
      wz,
      `#${String(chosenOption.cardNumber).padStart(2, '0')} ${bundle.tile.name} Revealed! (+${chosenOption.bonusGoldCache}g)`,
      '#4ade80',
      'level'
    );
    const lockedDeckId = this.deckManager.getLockedDeckId() ?? 'emerald_weald';
    const placementSoundRole =
      bundle.tile.exits.length === 1 && bundle.tile.forceDangerTier === 3
        ? 'vault'
        : bundle.tile.pokerRole ?? 'suit_workhorse';
    this.emitSoundEvent({
      kind: 'tile_placed',
      x: wx,
      z: wz,
      heroId: p.state.heroClass,
      playerId: p.state.id,
      voiceCategory: 'tile_placed',
      priority: 'med',
      text: `${placementSoundRole}|${lockedDeckId}`,
    });

    this.setBanner(
      `${bundle.tile.name} Unveiled (${this.tiles.size}/${MAX_MAP_TILES} Tiles)!`,
      `${p.state.name} parted the mist at (${gridX}, ${gridZ}) — [${bundle.tile.strategicTag}].`,
      'emerald'
    );

    if (!this.miniboss.spawned && this.tiles.size >= 16) {
      this.spawnMiniboss(wx, wz);
    }

    this.broadcastSnapshot();
  }

  /**
   * Spend one skill point on a node (shared/skillTrees.ts rules). Works while dead. No respec.
   * Returns the result so tests and bots can read it; humans also get a 'skill_result' message.
   */
  public handleUnlockSkillNode(
    socketId: string,
    payload: UnlockSkillNodePayload
  ): { ok: boolean; message: string } {
    const p = this.players.get(socketId);
    if (!p || !payload || typeof payload.nodeId !== 'string') return { ok: false, message: 'Unknown hero.' };
    const s = p.state;
    const check = canUnlockSkillNode(s, payload.nodeId);
    const reply = (ok: boolean, message: string) => {
      if (p.socketId && !s.isBot) {
        this.io.to(p.socketId).emit('skill_result', { ok, nodeId: payload.nodeId, message });
      }
      return { ok, message };
    };
    if (!check.ok) {
      const msg =
        check.reason === 'no_points'
          ? 'No skill points left. Level up to earn more.'
          : check.reason === 'level'
            ? `Unlocks at Lv ${check.needLevel}.`
            : check.reason === 'path_points'
              ? `Needs ${check.needPathPoints} points in this path first.`
              : check.reason === 'owned'
                ? 'Already learned.'
                : 'That skill isn’t yours.';
      return reply(false, msg);
    }
    const node = getSkillNode(payload.nodeId)!;
    s.skillNodes.push(node.id);
    s.skillPoints = unspentSkillPoints(s);
    this.telemetry.recordTalentPicked(
      this.matchElapsedSeconds,
      s,
      s.level,
      node.path === 'A' ? 1 : 2,
      node.id
    );
    this.recalculatePlayerStats(s, true);
    this.pushFloatingEvent(
      s.x,
      s.z,
      node.kind === 'keystone' ? `KEYSTONE: ${node.name.toUpperCase()}!` : `Skill: ${node.name}`,
      '#fde047',
      'level'
    );
    if (!s.isBot) {
      this.emitSoundEvent({ kind: 'level_up', x: s.x, z: s.z, heroId: s.heroClass, playerId: s.id });
    }
    return reply(true, node.name);
  }

  /** Bots: pick a path once, then spend points along it (10th point dips into the other path). */
  private botSpendSkillPoints(s: PlayerState): void {
    if (!s.skillPath) {
      const partner = Array.from(this.players.values()).find(
        (pl) => pl.state.team === s.team && pl.state.id !== s.id
      )?.state;
      if (s.heroClass === 'garrik') {
        // Barney tanks for a squishy partner, brawls next to another Barney
        s.skillPath = partner && partner.heroClass !== 'garrik' ? 'A' : 'B';
      } else {
        s.skillPath = Math.random() < 0.5 ? 'A' : 'B';
      }
    }
    let guard = 0;
    while (unspentSkillPoints(s) > 0 && guard++ < 12) {
      const next = nextNodeOnPath(s, s.skillPath);
      if (!next) break;
      if (!this.handleUnlockSkillNode(s.id, { nodeId: next.id }).ok) break;
    }
  }

  public handlePlayCard(socketId: string, payload: PlayCardPayload): void {
    const p = this.players.get(socketId);
    if (!p || p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) return;

    const idx = p.state.cards.findIndex((c) => c.id === payload.cardId);
    if (idx === -1) return;

    const [card] = p.state.cards.splice(idx, 1);
    p.state.score.sabotagePlays += 1;
    this.telemetry.recordGotchaCardPlayed(this.matchElapsedSeconds, p.state, card.kind);
    this.narrator.onGotchaCard();

    const lockedDeckId: DeckThemeId = this.deckManager.getLockedDeckId() ?? 'emerald_weald';

    if (card.kind === 'ambush') {
      const ambushSpec = getDeckAmbushSpec(lockedDeckId);
      const rivals = Array.from(this.players.values()).filter(
        (other) =>
          other.state.id !== p.state.id &&
          other.state.team !== p.state.team &&
          other.state.respawnTimer <= 0 &&
          !other.state.extracted &&
          !other.state.isPlacingTile
      );
      let targetX = p.state.x + Math.sin(p.state.aimAngle) * 8;
      let targetZ = p.state.z + Math.cos(p.state.aimAngle) * 8;
      let targetLabel = 'the frontier';
      let targetRival: PlayerState | null = null;

      if (rivals.length > 0) {
        rivals.sort((a, b) => b.state.score.totalScore - a.state.score.totalScore);
        targetRival = rivals[0].state;
        targetX = targetRival.x;
        targetZ = targetRival.z;
        targetLabel = targetRival.name;
        targetRival.score.sabotagedCount += 1;
      }

      // Spawn 3 deck-native, deck-affixed raiders on walkable clamped points around the ambush target
      for (let i = 0; i < ambushSpec.raiderKinds.length; i++) {
        const ang = (i * Math.PI * 2) / ambushSpec.raiderKinds.length;
        const [sx, sz] = clampSpawnPointWalkable(
          targetX,
          targetZ,
          targetX + Math.cos(ang) * 3.0,
          targetZ + Math.sin(ang) * 3.0,
          0.45,
          (wx, wz, r) => this.isPointWalkable(wx, wz, r)
        );
        this.spawnEnemy(ambushSpec.raiderKinds[i], sx, sz, null, undefined, false, {
          affix: ambushSpec.raiderAffix,
          deckId: lockedDeckId,
        });
      }

      // Execute deck-specific tactical ambush twist
      if (ambushSpec.twistKind === 'weald_briar_flush') {
        const revealSec = ambushSpec.revealSec ?? 3.0;
        this.fow.addTempReveal(p.state.team, targetX, targetZ, 11.0, revealSec);
        for (const other of this.players.values()) {
          const s = other.state;
          if (s.team === p.state.team || s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
          if (Math.hypot(s.x - targetX, s.z - targetZ) <= ambushSpec.twistRadius) {
            this.revealHero(s.id, revealSec);
            if ((s.stealthTimer ?? 0) > 0) s.stealthTimer = 0;
            s.rootTimer = Math.max(s.rootTimer ?? 0, ambushSpec.rootSec ?? 1.0);
          }
        }
        this.spawnVisualEffect(p.state.id, 'caltrop_trap', targetX, targetZ, 0, ambushSpec.twistRadius, ambushSpec.accentColor);
      } else if (ambushSpec.twistKind === 'ironpeak_cinder_sunder') {
        this.spawnVisualEffect(p.state.id, 'fireball', targetX, targetZ, 0, ambushSpec.twistRadius, ambushSpec.accentColor);
        for (const other of this.players.values()) {
          const s = other.state;
          if (s.team === p.state.team || s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
          if (Math.hypot(s.x - targetX, s.z - targetZ) <= ambushSpec.twistRadius) {
            s.armorShredTimer = Math.max(s.armorShredTimer ?? 0, ambushSpec.armorShredSec ?? 4.0);
            s.armorShredPct = Math.max(s.armorShredPct ?? 0, ambushSpec.armorShredPct ?? 0.15);
            if (canHeroDamageHero(p.state, s, this.pvpDamageEnabled) && (ambushSpec.blastDamage ?? 0) > 0) {
              this.damagePlayer(s, ambushSpec.blastDamage!, 'enemy', p.state);
            }
          }
        }
      } else if (ambushSpec.twistKind === 'frostpeak_rime_gust') {
        this.spawnVisualEffect(p.state.id, 'frost_nova', targetX, targetZ, 0, ambushSpec.twistRadius, ambushSpec.accentColor);
        for (const other of this.players.values()) {
          const s = other.state;
          if (s.team === p.state.team || s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
          if (Math.hypot(s.x - targetX, s.z - targetZ) <= ambushSpec.twistRadius) {
            // Canonical CHILL_SLOW_MULT (0.72)
            s.activeBuffs.chilled = Math.max(s.activeBuffs.chilled, ambushSpec.chillSec ?? 3.0);
          }
        }
      } else if (ambushSpec.twistKind === 'sunken_undertow_tithe') {
        this.spawnVisualEffect(p.state.id, 'frost_nova', targetX, targetZ, 0, ambushSpec.twistRadius, ambushSpec.accentColor);
        let skimmed = 0;
        if (targetRival) {
          const skim = Math.min(ambushSpec.skimGold ?? 8, targetRival.gold);
          targetRival.gold -= skim;
          skimmed = skim;
          this.pushHeroRadial(
            targetRival,
            targetX - Math.sin(p.state.aimAngle) * 1.2,
            targetZ - Math.cos(p.state.aimAngle) * 1.2,
            ambushSpec.knockbackDist ?? 2.8,
            false
          );
        }
        p.state.gold += Math.max(skimmed, ambushSpec.skimGold ?? 8);
      }

      this.setBanner(
        `GOTCHA! ${p.state.name} played ${card.name.toUpperCase()}`,
        `${ambushSpec.bannerDetail} ${targetLabel}! (${ambushSpec.twistLabel} · +120 Sabotage Score)`,
        'crimson'
      );
    } else if (card.kind === 'barricade') {
      const barricadeSpec = getDeckBarricadeSpec(lockedDeckId);
      const bx = p.state.x - Math.sin(p.state.aimAngle) * 2.2;
      const bz = p.state.z - Math.cos(p.state.aimAngle) * 2.2;
      const obstacleId = this.placeTemporaryObstacle(
        bx,
        bz,
        'barricade',
        1.5,
        barricadeSpec.durationSec * 1000
      );
      const gridX = Math.round(bx / TILE_WORLD_SIZE);
      const gridZ = Math.round(bz / TILE_WORLD_SIZE);
      const tileId = this.tiles.get(this.tileKey(gridX, gridZ))?.id ?? `tile_${gridX}_${gridZ}`;
      const barId = this.nextId('evbar');
      let brushFeatureId: string | undefined;

      if (barricadeSpec.twistKind === 'weald_fow_briar' && barricadeSpec.brushRadius) {
        brushFeatureId = `${barId}_brush`;
        this.tileFeatureSystem.addTemporaryBrush({
          id: brushFeatureId,
          tileId,
          kind: 'glowcap_brush',
          x: bx,
          z: bz,
          radius: barricadeSpec.brushRadius,
          hp: 0,
          maxHp: 0,
          phase: 'ready',
          timer: barricadeSpec.durationSec,
          fxX: bx,
          fxZ: bz,
          angle: 0,
          obstacleId: null,
          variantTag: 'weald_briar_barricade_brush',
          label: 'Living Bramble Cover',
        });
        for (const other of this.players.values()) {
          const s = other.state;
          if (s.team === p.state.team || s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
          if (Math.hypot(s.x - bx, s.z - bz) <= barricadeSpec.radius) {
            s.rootTimer = Math.max(s.rootTimer ?? 0, barricadeSpec.rootSec ?? 0.8);
          }
        }
      }

      const activeBar = {
        id: barId,
        tileId,
        obstacleId,
        deckId: lockedDeckId,
        ownerId: p.state.id,
        team: p.state.team,
        x: bx,
        z: bz,
        remainingSec: barricadeSpec.durationSec,
        tickTimer: barricadeSpec.pulseIntervalSec,
        ...(brushFeatureId ? { brushFeatureId } : {}),
      };
      this.activeEventBarricades.push(activeBar);

      // Immediate deployment signature effect
      if (barricadeSpec.twistKind === 'ironpeak_scorch' || barricadeSpec.twistKind === 'sunken_knockback_pulse') {
        this.applyEventBarricadePulse(activeBar, barricadeSpec);
      } else if (barricadeSpec.twistKind === 'frostpeak_chill_shatter') {
        this.spawnVisualEffect(p.state.id, 'frost_nova', bx, bz, 0, barricadeSpec.radius, barricadeSpec.accentColor);
        for (const other of this.players.values()) {
          const s = other.state;
          if (s.team === p.state.team || s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
          if (Math.hypot(s.x - bx, s.z - bz) <= barricadeSpec.radius) {
            s.activeBuffs.chilled = Math.max(s.activeBuffs.chilled, barricadeSpec.chillSec);
          }
        }
        for (const en of Array.from(this.enemies.values())) {
          if (Math.hypot(en.x - bx, en.z - bz) <= barricadeSpec.radius) {
            this.chillEnemy(en, p.state, barricadeSpec.chillSec);
            this.damageEnemy(en, barricadeSpec.mobDamage, p.state, false);
          }
        }
      }

      this.pushFloatingEvent(
        p.state.x,
        p.state.z,
        `${barricadeSpec.label} (${barricadeSpec.durationSec}s)!`,
        barricadeSpec.accentColor,
        'card'
      );
    } else if (card.kind === 'second_wind') {
      const heal = Math.round(this.applyPlayerHeal(p.state, p.state.maxHp * 0.65));
      p.state.activeBuffs.shield = Math.max(p.state.activeBuffs.shield, 5);
      this.pushFloatingEvent(p.state.x, p.state.z, `+${heal} HP Second Wind!`, '#4ade80', 'heal');
    } else if (card.kind === 'greed') {
      let stolen = 0;
      for (const other of this.players.values()) {
        if (
          other.state.team !== p.state.team &&
          other.state.gold > 0 &&
          !other.state.isPlacingTile
        ) {
          const take = Math.min(15, other.state.gold);
          other.state.gold -= take;
          other.state.score.sabotagedCount += 1;
          stolen += take;
        }
      }
      const totalGain = 35 + stolen;
      p.state.gold += totalGain;
      p.state.activeBuffs.damage = Math.max(p.state.activeBuffs.damage, 8);
      this.pushFloatingEvent(
        p.state.x,
        p.state.z,
        `Greed’s Tithe: +${totalGain} Gold & Might!`,
        '#fbbf24',
        'card'
      );
    } else if (card.kind === 'haste_banner') {
      p.state.activeBuffs.speed = Math.max(p.state.activeBuffs.speed, 12);
      this.pushFloatingEvent(p.state.x, p.state.z, 'Banner of Haste (+40% Speed)!', '#2dd4bf', 'card');
    } else if (card.kind === 'thunder_scroll') {
      this.spawnVisualEffect(p.state.id, 'frost_nova', p.state.x, p.state.z, 0, 9.0, '#c084fc');
      for (const enemy of Array.from(this.enemies.values())) {
        if (Math.hypot(enemy.x - p.state.x, enemy.z - p.state.z) <= 9.5) {
          this.damageEnemy(enemy, 95, p.state, true);
          enemy.state = 'stunned';
          enemy.stunTimer = 2.2;
        }
      }
      this.pushFloatingEvent(p.state.x, p.state.z, 'Scroll of Thunder!', '#c084fc', 'card');
    }

    this.emitSoundEvent({
      kind: 'card_cast',
      x: p.state.x,
      z: p.state.z,
      heroId: p.state.heroClass,
      playerId: p.state.id,
    });
    this.recomputeScore(p.state);
    this.broadcastSnapshot();
  }

  private sendShopResult(socketId: string, ok: boolean, itemId: string, message: string): void {
    const p = this.players.get(socketId);
    if (!p || p.state.isBot) return;
    this.io.to(socketId).emit('shop_result', { ok, itemId, message });
  }

  public handleBuyUpgrade(socketId: string, payload: BuyUpgradePayload): void {
    const p = this.players.get(socketId);
    if (!p) return;
    const itemId = `upg_${payload?.upgradeType}`;
    const deny = (msg: string) => {
      this.sendShopResult(socketId, false, itemId, msg);
      if (!p.state.isBot) {
        this.emitSoundEvent({ kind: 'shop_denied', x: p.state.x, z: p.state.z, playerId: p.state.id });
      }
    };
    if (p.state.isPlacingTile) return deny('Finish placing your tile first.');

    const fountainPos = MapGridAndSpineBuilder.getTeamFountainWorldPos(p.state.team);
    const distToFountain = Math.hypot(p.state.x - fountainPos.x, p.state.z - fountainPos.z);
    // Forward Landmark Shop Aces (War-Forge Crucible, Magma-Siphon Forge, Hearthfire Beacon) sell upgrades in the field
    let nearOwnedForwardShop = false;
    for (const tile of this.tiles.values()) {
      if (isForwardUpgradeShopTile(tile) && isTileShopOpenFor(tile, p.state.team)) {
        const anchor = getTileShopAnchor(tile);
        if (Math.hypot(p.state.x - anchor.x, p.state.z - anchor.z) <= TILE_SHOP_RANGE) {
          nearOwnedForwardShop = true;
          break;
        }
      }
    }
    // The dead shop from the fountain (they respawn there anyway)
    const shoppingWhileDead = p.state.respawnTimer > 0;
    if (!shoppingWhileDead && distToFountain > FOUNTAIN_SHOP_RANGE && !nearOwnedForwardShop) {
      return deny('Return to your fountain (or claimed Forward Landmark Shop) to buy.');
    }

    const { upgradeType } = payload;
    const tierKey =
      upgradeType === 'damage'
        ? 'damageTier'
        : upgradeType === 'maxHp'
          ? 'maxHpTier'
          : 'speedTier';

    const currentTier = p.state.upgrades[tierKey];
    const costTable = UPGRADE_COSTS[upgradeType];
    if (!costTable) return deny('Unknown upgrade.');
    if (currentTier >= costTable.length) return deny('Already maxed out.');

    const cost = costTable[currentTier];
    if (p.state.gold < cost) return deny(`Need ${cost - p.state.gold} more gold.`);

    p.state.gold -= cost;
    p.state.bankedScore += cost * 5;
    p.state.upgrades[tierKey] = currentTier + 1;

    this.recalculatePlayerStats(p.state, upgradeType === 'maxHp');
    this.recomputeScore(p.state);

    this.pushFloatingEvent(
      p.state.x,
      p.state.z,
      `Upgraded ${upgradeType.toUpperCase()} Tier ${currentTier + 1}!`,
      '#fbbf24',
      'level'
    );
    this.emitSoundEvent({ kind: 'shop_buy', x: p.state.x, z: p.state.z, playerId: p.state.id });
    this.sendShopResult(socketId, true, itemId, `Tier ${currentTier + 1} bought!`);
    this.broadcastSnapshot();
  }

  /**
   * Buys a consumable from the Fountain Shop (no tileId) or a claimed landmark tile shop (tileId).
   * Same rules for humans and bots: range, team ownership, gold and per-hero restock timers.
   */
  public handleBuyShopItem(socketId: string, payload: BuyShopItemPayload): void {
    const p = this.players.get(socketId);
    if (!p || !payload || typeof payload.itemId !== 'string') return;
    const s = p.state;
    const itemId = payload.itemId;
    const deny = (msg: string) => {
      this.sendShopResult(socketId, false, itemId, msg);
      if (!s.isBot) this.emitSoundEvent({ kind: 'shop_denied', x: s.x, z: s.z, playerId: s.id });
    };
    if (this.phase !== 'playing' && this.phase !== 'miniboss' && this.phase !== 'extraction') {
      return deny('The shops are closed right now.');
    }
    if (s.respawnTimer > 0) return deny('Potions work once you’re back on your feet. Upgrades are open.');
    if (s.isPlacingTile || s.extracted) return deny('You can’t shop right now.');

    const item = SHOP_ITEMS[itemId];
    if (!item) return deny('Unknown item.');

    if (payload.tileId) {
      const tile = this.getTileById(payload.tileId);
      const shopId = tile ? getTileShopId(tile) : null;
      const deckShop = shopId ? getDeckShopConfig(shopId, this.deckManager.getLockedDeckId()) : null;
      if (!tile || !shopId || !deckShop || !deckShop.itemIds.includes(itemId)) return deny('Not sold here.');
      if (!isTileShopOpenFor(tile, s.team)) return deny('Your team must hold this tile.');
      const anchor = getTileShopAnchor(tile);
      if (Math.hypot(s.x - anchor.x, s.z - anchor.z) > TILE_SHOP_RANGE) {
        return deny('Step up to the stall to buy.');
      }
    } else {
      if (!SHOPS.fountain.itemIds.includes(itemId)) return deny('Not sold here.');
      const fountainPos = MapGridAndSpineBuilder.getTeamFountainWorldPos(s.team);
      if (Math.hypot(s.x - fountainPos.x, s.z - fountainPos.z) > FOUNTAIN_SHOP_RANGE) {
        return deny('Return to your fountain to buy.');
      }
    }

    const restockLeft = s.shopCooldowns?.[itemId] ?? 0;
    if (restockLeft > 0) return deny(`Restocking (${Math.ceil(restockLeft)}s).`);
    if (s.gold < item.cost) return deny(`Need ${item.cost - s.gold} more gold.`);

    s.gold -= item.cost;
    if (payload.tileId) {
      s.bankedScore += item.cost * 4;
    }
    s.shopCooldowns = s.shopCooldowns ?? {};
    s.shopCooldowns[itemId] = item.restock;
    this.applyShopItemEffect(s, item);
    this.recomputeScore(s);

    this.pushFloatingEvent(s.x, s.z, `${item.name}!`, '#fbbf24', 'loot');
    this.emitSoundEvent({ kind: 'shop_buy', x: s.x, z: s.z, playerId: s.id });
    this.sendShopResult(socketId, true, itemId, `${item.name} bought!`);
    this.broadcastSnapshot();
  }

  private applyShopItemEffect(s: PlayerState, item: ShopItemDef): void {
    const fx = item.effect;
    if (fx.heal) {
      const heal = Math.round(s.maxHp * fx.heal);
      s.hp = Math.min(s.maxHp, s.hp + heal);
      this.pushFloatingEvent(s.x, s.z, `+${heal} HP`, '#4ade80', 'heal');
    }
    if (fx.cleanse) {
      s.activeBuffs.chilled = 0;
      s.activeBuffs.burning = 0;
      s.selfBurnStacks = 0;
      s.selfBurnTimer = 0;
      s.rootTimer = 0;
      s.armorShredTimer = 0;
      s.armorShredPct = 0;
      s.grievousBurnTimer = 0;
    }
    if (fx.speed) s.activeBuffs.speed = Math.max(s.activeBuffs.speed, fx.speed);
    if (fx.damage) s.activeBuffs.damage = Math.max(s.activeBuffs.damage, fx.damage);
    if (fx.shield) s.activeBuffs.shield = Math.max(s.activeBuffs.shield, fx.shield);
    if (fx.xp) this.grantXp(s, fx.xp);
    if (fx.resetCooldowns) {
      s.cooldowns.q = 0;
      s.cooldowns.w = 0;
      s.cooldowns.e = 0;
    }
  }

  /**
   * Bots shop with the same rules as humans (handleBuyShopItem does every check):
   * heal when hurt, otherwise grab one combat item when there's spare gold.
   */
  private botShopTick(p: InternalPlayer): void {
    const s = p.state;
    if (!s.isBot || s.isPlacingTile || s.respawnTimer > 0 || s.extracted) return;
    const hpFrac = s.hp / Math.max(1, s.maxHp);

    const tryBuy = (itemIds: string[], tileId?: string): boolean => {
      const ranked = [...itemIds].sort((a, b) => {
        const score = (id: string) => {
          const fx = SHOP_ITEMS[id].effect;
          if (hpFrac < 0.6 && fx.heal) return 3;
          if (fx.damage) return 2;
          if (fx.shield) return 1;
          return 0;
        };
        return score(b) - score(a);
      });
      for (const id of ranked) {
        const item = SHOP_ITEMS[id];
        if ((s.shopCooldowns?.[id] ?? 0) > 0) continue;
        if (item.effect.heal && hpFrac >= 0.6) continue;
        // Hoard Reginald preserves his 500g/1000g stack threshold; heals ignore savings reserve
        const isAct2OrLater = this.matchActPhase !== 'ACT1_LAND_GRAB';
        const reserve = getBotShopGoldReserve(
          s,
          isAct2OrLater,
          Boolean(item.effect.heal),
          BOT_SHOP_GOLD_RESERVE
        );
        if (s.gold < item.cost + reserve) continue;
        this.handleBuyShopItem(s.id, { itemId: id, tileId });
        return true;
      }
      return false;
    };

    for (const tile of this.tiles.values()) {
      if (!isTileShopOpenFor(tile, s.team)) continue;
      const anchor = getTileShopAnchor(tile);
      if (Math.hypot(s.x - anchor.x, s.z - anchor.z) > TILE_SHOP_RANGE) continue;
      const shopId = getTileShopId(tile);
      const deckShop = shopId ? getDeckShopConfig(shopId, this.deckManager.getLockedDeckId()) : null;
      if (deckShop && tryBuy(deckShop.itemIds, tile.id)) return;
    }
    const fountainPos = MapGridAndSpineBuilder.getTeamFountainWorldPos(s.team);
    if (Math.hypot(s.x - fountainPos.x, s.z - fountainPos.z) <= FOUNTAIN_SHOP_RANGE && hpFrac < 0.6) {
      tryBuy(['healing_draught']);
    }
  }

  public triggerDirectorEvent(kind: 'miniboss' | 'zeppelin'): void {
    if (
      this.phase === 'lobby' ||
      this.phase === 'deck_vote' ||
      this.phase === 'opening_draft' ||
      this.phase === 'countdown'
    ) {
      return;
    }
    if (kind === 'miniboss' && !this.miniboss.spawned) {
      this.stateMachine.forceUnlockAct3();
      this.setRoomPvpDamageEnabled(true);
      this.spawnMiniboss(0, 0);
    } else if (kind === 'zeppelin' && !this.zeppelin.arrived) {
      this.stateMachine.forceUnlockAct3();
      this.setRoomPvpDamageEnabled(true);
      this.triggerZeppelinArrival();
    }
    this.broadcastSnapshot();
  }

  private recalculatePlayerStats(state: PlayerState, healBonus = false): void {
    const meta = HERO_ROSTER[state.heroClass] || HERO_ROSTER.garrik;
    // Wave 4 seam S1: hero stat math lives in game/heroStats.ts (Track B)
    applyHeroStats(state, meta, healBonus);
  }

  private giveCardToPlayer(state: PlayerState): void {
    if (state.cards.length >= 2) return;
    state.cards.push(EventCardDeck.drawCard(this.deckManager.getLockedDeckId()));
  }

  private grantXp(state: PlayerState, rawAmount: number): void {
    const amount = Math.round(rawAmount);

    if (state.level >= MAX_HERO_LEVEL) {
      state.xp = 0;
      state.xpToNext = 0;
      return;
    }
    state.xp += amount;
    while (state.level < MAX_HERO_LEVEL && state.xp >= state.xpToNext) {
      state.xp -= state.xpToNext;
      state.level += 1;
      state.xpToNext = xpToNextLevel(state.level);
      state.score.levelsGained += 1;
      this.recalculatePlayerStats(state, true);
      applyLevelUpHeal(state);
      if (state.level >= MAX_HERO_LEVEL) {
        state.xp = 0;
        state.xpToNext = 0;
      }

      // One skill point per level (spent in the skill tree, [K])
      state.skillPoints = unspentSkillPoints(state);

      const ultUnlocked =
        state.level === LEVEL_SCALING_CONFIG.ultimateUnlockLevel ? ' — ULTIMATE [R] UNLOCKED!' : '';
      this.pushFloatingEvent(
        state.x,
        state.z,
        `LEVEL UP! (Lv.${state.level})${ultUnlocked}`,
        '#fde047',
        'level'
      );
      this.emitSoundEvent({
        kind: 'level_up',
        x: state.x,
        z: state.z,
        heroId: state.heroClass,
        playerId: state.id,
        voiceCategory: 'level_up',
        priority: 'high',
      });
    }
    this.recomputeScore(state);
  }

  private recomputeScore(state: PlayerState): void {
    const s = state.score;
    s.farmingScore =
      s.mobKills * 35 + s.killStreakBest * 25 + s.spawnerKills * 180 + s.tilesExplored * 110;
    s.bossHunterScore = s.minibossDamage * 3 + s.minibossKillBonus;
    s.sabotageScore = s.sabotagePlays * 120;

    s.totalScore =
      s.farmingScore +
      s.levelsGained * 140 +
      s.bossHunterScore +
      s.sabotageScore +
      s.extractionBonus +
      state.bankedScore +
      state.gold * 2;
  }

  private pushFloatingEvent(
    x: number,
    z: number,
    text: string,
    color: string,
    kind: CombatFloatingEvent['kind'],
    meta?: { targetId?: string; sourceId?: string; amount?: number; isCritical?: boolean }
  ): void {
    this.floatingEvents.push({
      id: this.nextId('flt'),
      x,
      z,
      text,
      color,
      kind,
      ...meta,
    });
    if (this.floatingEvents.length > 36) {
      this.floatingEvents.shift();
    }
  }

  private emitSoundEvent(ev: Omit<GameAudioEvent, 'id'>): void {
    if (ev.kind === 'ability_r' && ev.playerId) this.narrator.onUltimateCast(ev.playerId);
    this.soundEvents.push({
      id: this.nextId('sfx'),
      ...ev,
    });
    if (this.soundEvents.length > 36) {
      this.soundEvents.shift();
    }
  }

  private setBanner(
    title: string,
    subtitle: string,
    tone: MatchBannerEvent['tone']
  ): void {
    this.banner = {
      id: this.nextId('banner'),
      title,
      subtitle,
      tone,
      createdAt: Date.now(),
    };
  }

  private spawnMiniboss(wx: number, wz: number): void {
    if (this.miniboss.spawned) return;
    this.syncActiveBossForDeck();
    const bossDef = getWorldBossById(this.activeBossId);
    if (!this.minibossTelegraphed) {
      this.narrator.onMinibossSpawn(bossDef.id);
    }
    const bossId = this.nextId('boss');
    // Wave 4 seam S4: boss kind and HP scaling live in game/worldBossSpawn.ts (Track E)
    const spawnStats = getWorldBossSpawnStats(bossDef);
    const maxHp = spawnStats.maxHp;

    const boss: InternalEnemy = {
      id: bossId,
      kind: spawnStats.kind,
      role: 'melee',
      name: bossDef.name,
      x: wx,
      z: wz,
      aimAngle: 0,
      hp: maxHp,
      maxHp,
      scale: spawnStats.scale,
      state: 'idle',
      isBoss: true,
      worldBossId: bossDef.id,
      ironhideCracked: false,
      ironhideCrackedTimer: 0,
      novaRampStacks: 0,
      spawnedAtSec: this.matchElapsedSeconds,
      gildedTitheTimer: WORLD_BOSS_COMBAT_CONFIG.brinemantleTitheIntervalSec,
      gildedTitheCasts: 0,
      tier: 3,
      threat: {},
      lastHitAt: {},
      channeling: false,
      windupProgress: 0,
      stunTimer: 0,
      burnTimer: 0,
      burnOwnerId: null,
      chillTimer: 0,
      slowTimer: 0,
      attackCooldown: 1.5,
      moveSpeed: bossDef.stats.moveSpeed,
      contactDamage: bossDef.stats.contactDamage,
      windupTimer: 0,
      windupMax: 0,
      homeX: wx,
      homeZ: wz,
      provoked: false,
      ambientTimer: 2.0,
    };

    this.enemies.set(bossId, boss);
    this.beginPortalArrival(boss);
    this.miniboss = {
      spawned: true,
      defeated: false,
      bossId,
      worldBossId: bossDef.id,
      name: bossDef.name,
      title: bossDef.title,
      hp: maxHp,
      maxHp,
      x: wx,
      z: wz,
      ironhideCracked: false,
      novaRampStacks: 0,
    };
    if (this.phase === 'playing') {
      this.phase = 'miniboss';
    }

    this.emitSoundEvent({
      kind: 'boss_spawn',
      x: wx,
      z: wz,
      bossId: bossDef.id,
      voiceCategory: 'boss_spawn',
      priority: 'high',
    });

    this.setBanner(
      `WORLD BOSS EMERGES: ${bossDef.name.toUpperCase()}!`,
      `${bossDef.title} — ${bossDef.tacticalPreview[0]}`,
      'crimson'
    );
  }

  /**
   * Boss = Extraction Lock: Defeating any World Boss calls the Sky-Zeppelin directly over (0,0)
   * and starts the 20-second King-of-the-Hill Boarding Window (3.5s Pass/slayer vs 6.5s contest).
   */
  private callZeppelinToCrucible(slayerTeam: TeamId, bossName: string): void {
    this.bossSlayerTeam = slayerTeam;
    this.grommakSlayerTeam = slayerTeam;
    this.boardingWindowSec = BOSS_BOARDING_WINDOW_SEC;
    this.stateMachine.forceUnlockAct3();
    this.setRoomPvpDamageEnabled(true);

    this.zeppelin = {
      arrived: true,
      tileGridX: 0,
      tileGridZ: 0,
      worldX: 0,
      worldZ: 0,
      countdownSeconds: Math.max(0, MATCH_HARD_CAP_SEC - this.matchElapsedSeconds),
      corruptedRingRadius: 2,
      extractedPlayerIds: [],
    };
    this.zeppelinChannelHeroId = null;
    this.zeppelinChannelTeam = null;
    this.zeppelinChannelProgress = 0;
    this.zeppelinChannelDuration = BASE_CHANNEL_DURATION;
    this.phase = 'extraction';
    this.matchActPhase = 'ACT3_EXTRACTION';

    this.emitSoundEvent({
      kind: 'zeppelin_horn',
      x: 0,
      z: 0,
      priority: 'high',
    });
    this.pushFloatingEvent(
      0,
      0,
      'SKY-ZEPPELIN OVER (0,0) — 20s BOARDING WINDOW!',
      '#38bdf8',
      'level'
    );
    void bossName;
  }

  /**
   * Act 3 Crucible Ignition: Spawns the World Boss directly on (0,0), activates World Echoes,
   * and begins outer-ring Collapse Fog — while keeping Sky-Zeppelin locked until the Boss falls!
   */
  private igniteAct3Crucible(): void {
    this.stateMachine.forceUnlockAct3();
    this.setRoomPvpDamageEnabled(true);

    if (!this.miniboss.spawned) {
      this.spawnMiniboss(0, 0);
    }

    this.matchActPhase = 'ACT3_EXTRACTION';
    if (!this.zeppelin.arrived && this.phase === 'playing') {
      this.phase = 'miniboss';
    }

    this.emitSoundEvent({
      kind: 'extraction_horn',
      x: 0,
      z: 0,
      voiceCategory: 'extraction_start',
      priority: 'high',
    });

    const bossDef = getWorldBossById(this.activeBossId);
    this.setBanner(
      `ACT 3 CRUCIBLE: ${bossDef.shortName.toUpperCase()} & WORLD ECHOES IGNITED!`,
      `Slay ${bossDef.name} at (0,0) to drop the Boarding Pass & summon the Sky-Zeppelin!`,
      'cyan'
    );
  }

  private triggerZeppelinArrival(): void {
    if (this.zeppelin.arrived) return;

    this.stateMachine.forceUnlockAct3();
    this.setRoomPvpDamageEnabled(true);

    if (!this.miniboss.spawned) {
      // Spawn the active deck's World Boss at the Central Crucible (0, 0)
      this.spawnMiniboss(0, 0);
    }

    this.zeppelin = {
      arrived: true,
      tileGridX: ZEPPELIN_ZONE_GRID_X,
      tileGridZ: ZEPPELIN_ZONE_GRID_Z,
      worldX: ZEPPELIN_ZONE_CENTER.x,
      worldZ: ZEPPELIN_ZONE_CENTER.z,
      countdownSeconds: Math.max(0, MATCH_HARD_CAP_SEC - this.matchElapsedSeconds),
      corruptedRingRadius: 2,
      extractedPlayerIds: [],
    };
    this.phase = 'extraction';
    this.matchActPhase = 'ACT3_EXTRACTION';

    this.emitSoundEvent({
      kind: 'extraction_horn',
      x: ZEPPELIN_ZONE_CENTER.x,
      z: ZEPPELIN_ZONE_CENTER.z,
      voiceCategory: 'extraction_start',
      priority: 'high',
    });

    const bossDef = getWorldBossById(this.activeBossId);
    this.setBanner(
      `ACT 3 CRUCIBLE: ${bossDef.shortName.toUpperCase()} & WORLD ECHOES IGNITED!`,
      `Slay ${bossDef.name} at (0,0) for the Boarding Pass & Zeppelin Call (3.5s fast-channel vs. 6.5s contest)!`,
      'cyan'
    );
  }

  private finishMatchWithWinner(
    winnerTeam: TeamId,
    winReason: 'extraction' | 'score_timeout'
  ): void {
    this.phase = 'gameover';
    this.matchActPhase = 'FINISHED';
    this.winnerTeam = winnerTeam;
    this.winReason = winReason;
    this.narrator.onMatchEnd(winnerTeam, winReason);

    for (const p of this.players.values()) {
      if (p.state.team === winnerTeam) {
        p.state.animState = 'victory';
        if (winReason === 'extraction') {
          p.state.extracted = true;
          if (!this.zeppelin.extractedPlayerIds.includes(p.state.id)) {
            this.zeppelin.extractedPlayerIds.push(p.state.id);
          }
          p.state.extractionOrder = p.state.extractionOrder || this.zeppelin.extractedPlayerIds.length;
          p.state.score.extractionBonus = Math.max(p.state.score.extractionBonus, 1000);
          this.recomputeScore(p.state);
        }
      }
    }

    const subtitle =
      winReason === 'extraction'
        ? `${TEAM_NAMES[winnerTeam]} completed the uninterrupted Sky-Zeppelin boarding channel!`
        : `15:00 Time Expired — ${TEAM_NAMES[winnerTeam]} takes the match on combined Team Score!`;

    this.setBanner(`${TEAM_NAMES[winnerTeam].toUpperCase()} VICTORY!`, subtitle, 'gold');

    const report = this.telemetry.finalizeMatch({
      endReason: winReason === 'extraction' ? 'EXTRACTION' : 'TIMEOUT',
      winnerTeam,
      elapsedSec: this.matchElapsedSeconds,
      phase: 'FINISHED',
      players: Array.from(this.players.values()).map((p) => p.state),
      tiles: this.tiles.values(),
    });
    if (report) {
      this.lastTelemetryReport = report;
      this.io.to(this.roomCode).emit('match:telemetry', report);
    }

    this.broadcastSnapshot();
  }

  private updateOuterTileCorruption(): void {
    if (!this.zeppelin.arrived) return;
    const threshold = this.zeppelin.countdownSeconds <= 65 ? 1 : 2;
    this.zeppelin.corruptedRingRadius = threshold;

    for (const tile of this.tiles.values()) {
      if (tile.gridX === 0 && tile.gridZ === 0) {
        tile.corrupted = false;
        tile.fogState = 'none';
      } else {
        if (
          tile.lateGameAwakened &&
          tileHasEchoCapability(tile, (c) => Boolean(c.fogSafeCorridor)) &&
          this.zeppelin.countdownSeconds > 60
        ) {
          continue;
        }
        const manhattan = Math.abs(tile.gridX) + Math.abs(tile.gridZ);
        if (manhattan >= threshold) {
          tile.corrupted = true;
          tile.fogState = 'extraction_collapse';
        }
      }
    }
  }

  // ===========================================================================
  // MAIN 30HZ SIMULATION LOOP
  // ===========================================================================
  private update(dt: number): void {
    if (this.phase === 'deck_vote') {
      const expired = this.deckManager.tickVote(dt);
      if (expired) {
        this.finalizeDeckVoteAndBeginDraft();
      } else {
        this.broadcastSnapshot();
      }
      return;
    }

    if (this.phase === 'opening_draft') {
      if (this.openingDraft.awaitingAiFifth) {
        this.openingDraft.aiRevealSeconds = Math.max(0, this.openingDraft.aiRevealSeconds - dt);
        if (this.openingDraft.aiRevealSeconds <= 0) {
          this.enterFiveSecondCountdown();
          return;
        }
      } else {
        const pickerId = this.openingDraft.currentPickerId;
        const picker = pickerId ? this.players.get(pickerId) : undefined;
        if (picker?.state.isBot) {
          this.openingBotThinkTimer -= dt;
          if (this.openingBotThinkTimer <= 0) {
            this.autoPlaceCurrentOpeningTurn();
            this.broadcastSnapshot();
            if (this.phase !== 'opening_draft') return;
          }
        }
        this.openingDraft.secondsRemaining = Math.max(0, this.openingDraft.secondsRemaining - dt);
        if (this.openingDraft.secondsRemaining <= 0) {
          const humans = this.getHumanPlayers();
          const humanPickTarget = humans.length >= 4 ? 4 : 3;
          while (this.openingDraft.completedPicks < humanPickTarget) {
            this.autoPlaceCurrentOpeningTurn();
          }
          if (humans.length < 4 && !this.openingDraft.awaitingAiFifth && this.openingDraft.completedPicks < 4) {
            this.executeAiFifthCardPlacement();
          } else if (this.openingDraft.completedPicks >= 4 && !this.openingDraft.awaitingAiFifth) {
            this.enterFiveSecondCountdown();
            return;
          }
        }
      }
      this.broadcastSnapshot();
      return;
    }

    if (this.phase === 'countdown') {
      this.countdownSeconds -= dt;
      if (this.countdownSeconds <= 0) {
        this.launchMatch();
      }
      this.broadcastSnapshot();
      return;
    }

    if (this.phase === 'lobby' || this.phase === 'gameover') {
      return;
    }

    this.matchElapsedSeconds += dt;
    this.floatingEvents = [];
    this.soundEvents = [];
    this.narrator.tick(this.matchElapsedSeconds, dt, {
      actPhase: this.matchActPhase,
      matchRunning: this.phase === 'playing' || this.phase === 'miniboss' || this.phase === 'extraction',
      fountainPos: (team) => MapGridAndSpineBuilder.getTeamFountainWorldPos(team),
      fountainRange: FOUNTAIN_SHOP_RANGE,
      teamScores: this.getCurrentTeamScores(),
    });

    // Three-Act Synchronized State Machine (15-Minute Ceiling / 900s + Early Crucible Ignition)
    // Act 1: 0:00–4:30 (0–270s), Act 2: 4:30–12:00 (270–720s), Act 3: 12:00–15:00 (720–900s or Ignition + 15s)
    const stepEvents = this.stateMachine.step(this.matchElapsedSeconds, dt, false, {
      placedTiles: this.tiles.size,
      claimedAces: countClaimedAces(this.tiles.values()),
    });
    this.matchActPhase = stepEvents.actPhase;

    if (stepEvents.drawbridgeWarningJustFired) {
      this.narrator.onDrawbridgeWarning();
      this.emitSoundEvent({
        kind: 'drawbridge_horn',
        x: 0,
        z: 0,
        priority: 'med',
      });
      this.setBanner(
        'CENTRAL MIST LIFTING IN 20s!',
        'Prepare for the 4:30 Drawbridge Drop — PvP and cross-map flanks unlock shortly!',
        'gold'
      );
    }

    if (stepEvents.drawbridgeJustDropped) {
      this.act2Announced = true;
      this.setRoomPvpDamageEnabled(true);
      const mistRes = this.placementSystem.ensureMistLiftConnectivity(this.tiles);
      for (const bridgeBundle of mistRes.addedBundles) {
        this.mountBuiltTileBundle(bridgeBundle, false);
      }
      for (const openedId of mistRes.openedTileIds) {
        const openedTile = this.getTileById(openedId);
        if (openedTile) this.recompileTileTopology(openedTile);
      }
      if (mistRes.openedTileIds.length > 0 || mistRes.addedBundles.length > 0) {
        this.fowLosTilesRevision = -1;
      }
      this.narrator.onDrawbridge();
      this.emitSoundEvent({
        kind: 'drawbridge_horn',
        x: 0,
        z: 0,
        priority: 'high',
      });
      this.setBanner(
        'ACT 2: CENTRAL MIST LIFTED — MULTI-SEAM PvP LIVE!',
        'The Iron Span Crucible (0,0) & Wing Seams are open! Contest Banners, Aces & Landmark Shops!',
        'gold'
      );
    }

    if (stepEvents.crucibleTelegraphJustStarted) {
      this.minibossTelegraphed = true;
      this.syncActiveBossForDeck();
      this.fow.triggerBossArenaWarningReveal(
        0,
        0,
        BOSS_ARENA_WARNING_DURATION_SEC,
        BOSS_ARENA_WARNING_VISION_RADIUS
      );
      const bossDef = getWorldBossById(this.activeBossId);
      this.narrator.onMinibossSpawn(bossDef.id);
      for (const spec of buildBossArenaPreviewSpecs(bossDef.id, 0, 0)) {
        const tgId = this.nextId('tg');
        this.telegraphs.set(tgId, {
          id: tgId,
          ownerId: 'crucible_boss_telegraph',
          kind: spec.kind,
          x: spec.x,
          z: spec.z,
          radius: spec.radius,
          angle: spec.angle,
          length: spec.length,
          ttl: MINIBOSS_TELEGRAPH_SEC,
          maxTtl: MINIBOSS_TELEGRAPH_SEC,
          color: spec.color,
          tickTimer: 99,
          triggered: false,
        });
      }
      this.emitSoundEvent({
        kind: 'boss_spawn',
        x: 0,
        z: 0,
        bossId: bossDef.id,
        priority: 'high',
      });
      if (stepEvents.earlyIgnitionJustTriggered) {
        this.setBanner(
          `EARLY CRUCIBLE IGNITION — ${bossDef.shortName.toUpperCase()} IN 15s!`,
          `All 17 tiles placed & 3+ Aces claimed! ${bossDef.arenaPreviewLabel} — Act 3 begins in 15s!`,
          'crimson'
        );
      } else {
        this.setBanner(
          `${bossDef.name.toUpperCase()} AWAKENING AT (0,0) IN 15s!`,
          `${bossDef.arenaPreviewLabel} — World Echoes & Collapse Fog ignite in 15s!`,
          'crimson'
        );
      }
    }

    if (stepEvents.act3JustStarted) {
      this.act3Announced = true;
      const mistRes = this.placementSystem.ensureMistLiftConnectivity(this.tiles, { seamBridges: false });
      for (const bridgeBundle of mistRes.addedBundles) {
        this.mountBuiltTileBundle(bridgeBundle, false);
      }
      for (const openedId of mistRes.openedTileIds) {
        const openedTile = this.getTileById(openedId);
        if (openedTile) this.recompileTileTopology(openedTile);
      }
      if (mistRes.openedTileIds.length > 0 || mistRes.addedBundles.length > 0) {
        this.fowLosTilesRevision = -1;
      }
      this.igniteAct3Crucible();
      this.narrator.onAct3(this.stateMachine.isEarlyCrucibleIgnited());
    }

    if (stepEvents.oneMinuteWarningJustFired) {
      this.narrator.onOneMinuteWarning(this.getCurrentTeamScores());
      this.emitSoundEvent({
        kind: 'extraction_horn',
        x: 0,
        z: 0,
        priority: 'high',
      });
      this.setBanner(
        'ONE MINUTE REMAINING (14:00)!',
        'Complete the Sky-Zeppelin channel or hold the Manifest Score lead before 15:00!',
        'crimson'
      );
    }

    // 2v2 MOBA Contested Objectives (2m/4m/6m), Miniboss (7m) + Boarding Pass, & Living Lanes Patrols (60s)
    this.updateObjectivesAndMiniboss(dt);

    if (this.phase === 'playing' || this.phase === 'miniboss' || this.phase === 'extraction') {
      this.nextPatrolSec -= dt;
      if (this.nextPatrolSec <= 0) {
        this.spawnFrontierPatrolWave();
        this.nextPatrolSec = 60;
      }
    }

    // 15-Tile Match Pacing: Guarded Waystone Chest Manifestation (~75s cadence)
    if (
      (this.phase === 'playing' || this.phase === 'miniboss') &&
      !this.activeWaystoneTileId &&
      this.tiles.size < MAX_MAP_TILES
    ) {
      this.nextWaystoneSeconds = Math.max(0, this.nextWaystoneSeconds - dt);
      if (this.nextWaystoneSeconds <= 0) {
        this.spawnGuardedWaystoneChest();
      }
    }

    // Update active Waystone Chest ward status & 2.0s uninterrupted channel
    if (this.activeWaystoneTileId) {
      const wayTile = this.getTileById(this.activeWaystoneTileId);
      if (!wayTile) {
        this.activeWaystoneTileId = null;
      } else {
        let guardsAlive = 0;
        for (const en of this.enemies.values()) {
          if (en.guardChestTileId === wayTile.id) guardsAlive++;
        }
        wayTile.chestGuardsRemaining = guardsAlive;
        const cx = wayTile.gridX * TILE_WORLD_SIZE + wayTile.chestX;
        const cz = wayTile.gridZ * TILE_WORLD_SIZE + wayTile.chestZ;

        if (wayTile.chestLocked && guardsAlive === 0) {
          wayTile.chestLocked = false;
          this.pushFloatingEvent(
            cx,
            cz,
            'WARD SHATTERED! Open Waystone Chest [F]!',
            '#fde047',
            'level'
          );
          this.emitSoundEvent({
            kind: 'chest_unlocked',
            x: cx,
            z: cz,
            voiceCategory: 'chest_unlocked',
            priority: 'high',
          });
        }

        if (wayTile.chestChannelPlayerId) {
          const channeler = this.players.get(wayTile.chestChannelPlayerId);
          const dist = channeler ? Math.hypot(channeler.state.x - cx, channeler.state.z - cz) : Infinity;
          if (
            !channeler ||
            channeler.state.respawnTimer > 0 ||
            channeler.state.extracted ||
            channeler.state.isPlacingTile ||
            dist > 5.8 ||
            wayTile.chestLocked
          ) {
            wayTile.chestChannelPlayerId = null;
            wayTile.chestChannelProgress = 0;
          } else {
            wayTile.chestChannelProgress = Math.min(1, (wayTile.chestChannelProgress || 0) + dt / 2.0);
            if (wayTile.chestChannelProgress >= 1.0) {
              this.completeWaystoneChestOpen(wayTile, channeler);
            }
          }
        }
      }
    }

    // Clearable Abyssal Fog Spread (every 80s during active play, max 2 corrupted tiles)
    if (this.phase === 'playing' || this.phase === 'miniboss') {
      this.fogSpreadTimer -= dt;
      if (this.fogSpreadTimer <= 0) {
        this.fogSpreadTimer = 80;
        this.corruptOuterTileWithAbyssalFog();
      }
    }

    // Abyssal Fog Hazard Damage across ALL phases (corrupted OR extraction_collapse)
    this.hazardTickTimer -= dt;
    if (this.hazardTickTimer <= 0) {
      this.hazardTickTimer = 1.5;
      for (const p of this.players.values()) {
        if (p.state.extracted || p.state.respawnTimer > 0 || p.state.isPlacingTile) continue;
        const gx = Math.round(p.state.x / TILE_WORLD_SIZE);
        const gz = Math.round(p.state.z / TILE_WORLD_SIZE);
        const curTile = this.tiles.get(this.tileKey(gx, gz));
        if (curTile && curTile.corrupted) {
          // Fully collapsed tiles are damaged by the Collapse Fog tick below (Q15), never twice
          if (curTile.collapseState !== 'collapsed') this.damagePlayer(p.state, 8, 'fog');
          this.pushFloatingEvent(
            p.state.x,
            p.state.z,
            curTile.fogState === 'extraction_collapse'
              ? 'Extraction Fog! Retreat to Fountain!'
              : 'Abyssal Fog! Destroy Anchor Spawner!',
            '#c084fc',
            'status'
          );
        }
      }
    }

    // Expire temporary obstacles
    const now = Date.now();
    for (const tile of this.tiles.values()) {
      tile.obstacles = tile.obstacles.filter((obs) => !obs.expiresAt || obs.expiresAt > now);
    }
    this.updateActiveEventBarricades(dt);

    // Act 3 Outer-Ring Collapse & King-of-the-Hill Zeppelin Extraction (12:00 - 15:00)
    if (this.zeppelin.arrived || this.matchActPhase === 'ACT3_EXTRACTION') {
      this.zeppelin.countdownSeconds = Math.max(0, MATCH_HARD_CAP_SEC - this.matchElapsedSeconds);
      if (this.boardingWindowSec > 0) {
        this.boardingWindowSec = Math.max(0, this.boardingWindowSec - dt);
      }

      // Act 3 World Echoes:
      // 1. Shield pulse (War-Forge Crucible: 50 HP near (0,0))
      this.warForgePulseTimer -= dt;
      if (this.warForgePulseTimer <= 0) {
        this.warForgePulseTimer = WORLD_ECHO_CONFIG.warForgePulseIntervalSec;
        const shielded = applyWarForgeCruciblePulse(
          Array.from(this.players.values(), (pl) => pl.state),
          this.tiles.values(),
          { x: 0, z: 0 }
        );
        for (const h of shielded) {
          this.pushFloatingEvent(
            h.x,
            h.z,
            `Crucible Ward! +${WORLD_ECHO_CONFIG.warForgeShieldHp} Shield`,
            '#f97316',
            'heal'
          );
        }
      }
      // 2. Respawn-to-Crucible Haste corridor (Slipstream Conduit / Deep-Shaft Lift / Gale-Rider Shrine)
      for (const pl of this.players.values()) {
        if (pl.state.respawnTimer > 0 || pl.state.extracted || pl.state.isPlacingTile) continue;
        if (teamHasRespawnHasteEcho(this.tiles.values(), pl.state.team)) {
          const gx = Math.round(pl.state.x / TILE_WORLD_SIZE);
          const gz = Math.round(pl.state.z / TILE_WORLD_SIZE);
          const onTile = this.tiles.get(this.tileKey(gx, gz));
          if (onTile && (onTile.owner === pl.state.team || onTile.spineRole?.includes('fountain'))) {
            pl.state.activeBuffs.speed = Math.max(
              pl.state.activeBuffs.speed,
              WORLD_ECHO_CONFIG.slipstreamCorridorHasteSec
            );
          }
        }
      }
      // 3. Dragonslayer Ballista periodic armor-piercing harpoon vs. living World Boss
      const activeBossEn = this.miniboss.bossId ? this.enemies.get(this.miniboss.bossId) : undefined;
      if (activeBossEn && !this.miniboss.defeated) {
        const harpoonOwner = getActiveHarpoonEchoOwner(this.tiles.values());
        if (harpoonOwner) {
          this.harpoonEchoTimer -= dt;
          if (this.harpoonEchoTimer <= 0) {
            const cap = harpoonOwner.def.capabilities;
            this.harpoonEchoTimer = cap.harpoonIntervalSec ?? 10.0;
            const chunkDmg = Math.max(40, Math.round(activeBossEn.maxHp * (cap.harpoonHpPct ?? 0.06)));
            const staggerSec = cap.harpoonStaggerSec ?? 2.0;
            const ownerHero = Array.from(this.players.values()).find(
              (pl) => pl.state.team === harpoonOwner.team
            )?.state;
            activeBossEn.stunTimer = Math.max(activeBossEn.stunTimer, staggerSec);
            activeBossEn.vulnerableTimer = Math.max(activeBossEn.vulnerableTimer ?? 0, staggerSec + 1.0);
            activeBossEn.vulnerable = true;
            activeBossEn.ironhideCrackedTimer = Math.max(activeBossEn.ironhideCrackedTimer ?? 0, 3.0);
            activeBossEn.ironhideCracked = true;
            this.miniboss.ironhideCracked = true;
            this.spawnVisualEffect(
              harpoonOwner.tile.id,
              'hunters_mark',
              activeBossEn.x,
              activeBossEn.z,
              0,
              2.2,
              '#eab308',
              0.5
            );
            this.pushFloatingEvent(
              activeBossEn.x,
              activeBossEn.z,
              `DRAGONSLAYER HARPOON! -${chunkDmg} & STAGGERED!`,
              '#eab308',
              'crit'
            );
            if (ownerHero) {
              this.damageEnemy(activeBossEn, chunkDmg, ownerHero, true);
            } else {
              activeBossEn.hp = Math.max(1, activeBossEn.hp - chunkDmg);
            }
          }
        }
      }

      const collapseRes = stepAct3Collapse({
        tiles: this.tiles,
        bfsDistances: computeBfsDistances(this.tiles),
        elapsedSec: this.matchElapsedSeconds,
        warningTimers: this.collapseWarningTimers,
        dt,
        act3StartSec: this.stateMachine.getEffectiveAct3StartSec(),
      });

      for (const warned of collapseRes.newlyWarned) {
        const wx = warned.gridX * TILE_WORLD_SIZE;
        const wz = warned.gridZ * TILE_WORLD_SIZE;
        this.pushFloatingEvent(wx, wz, 'COLLAPSING IN 15s!', '#f97316', 'status');
      }
      for (const collapsed of collapseRes.newlyCollapsed) {
        const cx = collapsed.gridX * TILE_WORLD_SIZE;
        const cz = collapsed.gridZ * TILE_WORLD_SIZE;
        this.pushFloatingEvent(cx, cz, 'TILE COLLAPSED INTO FOG!', '#c084fc', 'status');
        const ex = this.isPointWalkable(cx + 3, cz + 3, 0.7) ? cx + 3 : cx;
        const ez = this.isPointWalkable(cx + 3, cz + 3, 0.7) ? cz + 3 : cz;
        this.spawnEnemy('orc', ex, ez);
      }
      if (collapseRes.newlyWarned.length > 0 || collapseRes.newlyCollapsed.length > 0) {
        this.narrator.suppressFor(5, 'flavor');
      }

      this.collapseFogTickTimer -= dt;
      if (this.collapseFogTickTimer <= 0) {
        this.collapseFogTickTimer = COLLAPSE_FOG_TICK_SEC;
        const collapseSafeIds = computeWardstoneSafeTileIds(this.tiles);
        for (const p of this.players.values()) {
          if (p.state.extracted || p.state.respawnTimer > 0 || p.state.isPlacingTile) continue;
          const gx = Math.round(p.state.x / TILE_WORLD_SIZE);
          const gz = Math.round(p.state.z / TILE_WORLD_SIZE);
          const curTile = this.tiles.get(this.tileKey(gx, gz));
          if (curTile) {
            const fogDps = computeCollapseFogDps(
              curTile,
              collapseSafeIds,
              this.matchElapsedSeconds,
              this.stateMachine.getEffectiveAct3StartSec()
            );
            if (fogDps > 0) {
              this.damagePlayer(p.state, fogDps * COLLAPSE_FOG_TICK_SEC, 'fog', undefined, {
                kind: 'COLLAPSE_DEATH',
                name: 'the Collapse Fog',
              });
            }
          }
        }
      }

      if (this.zeppelin.arrived) {
        const prevChannelHeroId = this.zeppelinChannelHeroId;
        const prevChannelTeam = this.zeppelinChannelTeam;
        const channelState = {
          active: true,
          channelingHeroId: this.zeppelinChannelHeroId,
          channelingTeam: this.zeppelinChannelTeam,
          progress: this.zeppelinChannelProgress,
          duration: this.zeppelinChannelDuration,
        };
        const fastWindowTeam = this.boardingWindowSec > 0 ? this.bossSlayerTeam : null;
        const channelRes = stepZeppelinChannel(
          channelState,
          Array.from(this.players.values()).map((p) => p.state),
          dt,
          { x: this.zeppelin.worldX, z: this.zeppelin.worldZ },
          fastWindowTeam
        );
        this.zeppelinChannelHeroId = channelState.channelingHeroId;
        this.zeppelinChannelTeam = channelState.channelingTeam;
        this.zeppelinChannelProgress = channelState.progress;
        this.zeppelinChannelDuration = channelState.duration;

        if (!prevChannelHeroId && this.zeppelinChannelHeroId) {
          this.telemetry.recordEvent(
            this.matchElapsedSeconds,
            'ZEPPELIN_CHANNEL_START',
            this.zeppelinChannelHeroId,
            this.zeppelinChannelTeam ?? undefined
          );
        }

        if (channelRes.interruptedByExit) {
          this.telemetry.recordEvent(
            this.matchElapsedSeconds,
            'ZEPPELIN_CHANNEL_INTERRUPT',
            prevChannelHeroId ?? undefined,
            prevChannelTeam ?? undefined,
            undefined,
            { reason: 'exit_ring' }
          );
          this.pushFloatingEvent(
            this.zeppelin.worldX,
            this.zeppelin.worldZ,
            'Left Extraction Ring — Channel Reset!',
            '#f87171',
            'status'
          );
        }

        if (channelRes.completed && channelRes.winnerTeam) {
          this.telemetry.recordEvent(
            this.matchElapsedSeconds,
            'ZEPPELIN_EXTRACT_WIN',
            prevChannelHeroId ?? undefined,
            channelRes.winnerTeam
          );
          this.finishMatchWithWinner(channelRes.winnerTeam, 'extraction');
          return;
        }
      }
    }

    if (this.matchElapsedSeconds >= MATCH_HARD_CAP_SEC) {
      const winner = resolveTimeoutWinner(this.buildMatchState().teams);
      this.finishMatchWithWinner(winner, 'score_timeout');
      return;
    }

    this.updateGroundTelegraphs(dt);
    this.updateResourcesAndShrines(dt);
    this.updateTileFeatures(dt);
    this.updateBrushConcealment(dt);
    this.updateTilePhaseDynamics(dt);
    this.updateTerritoryAndTurrets(dt);
    this.ensureFowSynced(dt);

    for (const p of this.players.values()) {
      this.updatePlayerLifecycle(p, dt);
    }

    const activeWayTile = this.activeWaystoneTileId
      ? this.getTileById(this.activeWaystoneTileId)
      : undefined;
    this.telemetry.recordTick({
      dt,
      elapsedSec: this.matchElapsedSeconds,
      phase: this.matchActPhase,
      players: Array.from(this.players.values()).map((p) => p.state),
      tiles: this.tiles.values(),
      zeppelinChannelHeroId: this.zeppelinChannelHeroId,
      activeWaystoneChannelPlayerId: activeWayTile?.chestChannelPlayerId ?? null,
    });

    // Player-to-player soft separation (skip frozen placing players)
    const playerList = Array.from(this.players.values()).filter(
      (p) => p.state.respawnTimer <= 0 && !p.state.extracted && !p.state.isPlacingTile
    );
    for (let i = 0; i < playerList.length; i++) {
      for (let j = i + 1; j < playerList.length; j++) {
        const a = playerList[i].state;
        const b = playerList[j].state;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const distSq = dx * dx + dz * dz;
        const minSep = 1.15;
        if (distSq > 0.0001 && distSq < minSep * minSep) {
          const dist = Math.sqrt(distSq);
          const overlap = (minSep - dist) * 0.5;
          const nx = dx / dist;
          const nz = dz / dist;
          if (this.isPointWalkable(a.x - nx * overlap, a.z - nz * overlap)) {
            a.x -= nx * overlap;
            a.z -= nz * overlap;
          }
          if (this.isPointWalkable(b.x + nx * overlap, b.z + nz * overlap)) {
            b.x += nx * overlap;
            b.z += nz * overlap;
          }
        }
      }
    }

    this.updateSkillBlasts(dt);
    this.updateSpawners(dt);
    this.updateEnemies(dt);
    this.updateProjectiles(dt);
    this.updateLootCollection();
    recomputeBountySkulls(Array.from(this.players.values()).map((pl) => pl.state));

    this.broadcastSnapshot();
  }

  private updateResourcesAndShrines(dt: number): void {
    // 1. Harvestable Resource Nodes
    for (const res of this.resources.values()) {
      if (res.collected) continue;
      const resTile = this.getTileById(res.tileId);
      const seamYieldMult = resTile && this.hasConnectedSameBiomeNeighbor(resTile) ? 1.1 : 1.0;
      const effectiveVal = Math.round(res.value * seamYieldMult);
      for (const p of this.players.values()) {
        const s = p.state;
        if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
        if (Math.hypot(s.x - res.x, s.z - res.z) <= 2.75) {
          res.collected = true;
          if (res.kind === 'mithril_ore') {
            s.gold += effectiveVal;
            this.grantXp(s, Math.round(30 * seamYieldMult));
            this.pushFloatingEvent(res.x, res.z, `+${effectiveVal}g Mithril Ore!`, '#fbbf24', 'loot');
          } else if (res.kind === 'sunpetal_herb') {
            s.hp = Math.min(s.maxHp, s.hp + effectiveVal);
            this.grantXp(s, Math.round(25 * seamYieldMult));
            this.pushFloatingEvent(res.x, res.z, `+${effectiveVal} HP Sunpetal Herb!`, '#4ade80', 'heal');
          } else if (res.kind === 'relic_cache') {
            s.gold += effectiveVal;
            s.bankedScore += 60;
            this.grantXp(s, Math.round(35 * seamYieldMult));
            this.pushFloatingEvent(res.x, res.z, `+${effectiveVal}g Imperial Relic!`, '#fde047', 'loot');
          } else {
            this.grantXp(s, effectiveVal);
            s.cooldowns.q = Math.max(0, s.cooldowns.q - 2.5);
            s.cooldowns.w = Math.max(0, s.cooldowns.w - 2.5);
            s.cooldowns.e = Math.max(0, s.cooldowns.e - 2.5);
            s.cooldowns.r = Math.max(0, s.cooldowns.r - 4.0);
            this.pushFloatingEvent(res.x, res.z, `+${effectiveVal} XP Arcane Crystal!`, '#38bdf8', 'level');
          }
          this.recomputeScore(s);
          break;
        }
      }
    }

    // 2. Shrines & Environmental Hazards
    for (const sh of this.shrines.values()) {
      if (sh.cooldown > 0) {
        sh.cooldown = Math.max(0, sh.cooldown - dt);
      }

      if (sh.kind === 'briar_thorns') {
        let briarSnared = false;
        for (const en of this.enemies.values()) {
          if (Math.hypot(en.x - sh.x, en.z - sh.z) <= sh.radius) {
            en.slowTimer = Math.max(en.slowTimer, 1.5);
            en.slowed = true;
            briarSnared = true;
          }
        }
        for (const p of this.players.values()) {
          if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
          if (Math.hypot(p.state.x - sh.x, p.state.z - sh.z) <= sh.radius) {
            p.state.activeBuffs.chilled = Math.max(p.state.activeBuffs.chilled, 1.2);
            briarSnared = true;
          }
        }
        if (briarSnared && sh.cooldown <= 0) {
          sh.cooldown = 4.0;
          this.emitSoundEvent({ kind: 'briar_snare', x: sh.x, z: sh.z });
        }
        continue;
      }

      if (sh.cooldown > 0) continue;

      if (sh.kind === 'cinder_vent') {
        let triggered = false;
        for (const p of this.players.values()) {
          if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
          if (Math.hypot(p.state.x - sh.x, p.state.z - sh.z) <= sh.radius) {
            triggered = true;
            break;
          }
        }
        if (!triggered) {
          for (const en of this.enemies.values()) {
            if (Math.hypot(en.x - sh.x, en.z - sh.z) <= sh.radius) {
              triggered = true;
              break;
            }
          }
        }
        if (triggered) {
          sh.cooldown = 6.5;
          this.emitSoundEvent({ kind: 'cinder_vent', x: sh.x, z: sh.z });
          this.spawnVisualEffect('env', 'cinder_nova', sh.x, sh.z, 0, sh.radius, '#f97316', 0.45);
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            if (Math.hypot(p.state.x - sh.x, p.state.z - sh.z) <= sh.radius) {
              this.damagePlayer(p.state, 16, 'enemy', undefined, { kind: 'hazard', name: 'a Shrine Trap' });
            }
          }
          for (const en of this.enemies.values()) {
            if (Math.hypot(en.x - sh.x, en.z - sh.z) <= sh.radius) {
              // Environmental damage never lands the killing blow on a boss (boss death needs an attacker for rewards)
              en.hp = en.isBoss ? Math.max(1, en.hp - 45) : en.hp - 45;
              en.burning = true;
              en.burnTimer = 3.0;
              this.pushFloatingEvent(en.x, en.z, '-45', '#fb923c', 'enemy_hit', {
                targetId: en.id,
                amount: 45,
              });
            }
          }
          for (const [enId, en] of Array.from(this.enemies.entries())) {
            if (en.hp <= 0) {
              this.enemies.delete(enId);
              this.recordEnemyDeath(en);
              this.emitSoundEvent({ kind: 'enemy_death', x: en.x, z: en.z });
            }
          }
          this.pushFloatingEvent(sh.x, sh.z, 'Cinder Vent Eruption!', '#fb923c', 'status');
        }
      } else {
        // Beneficial Shrine
        for (const p of this.players.values()) {
          const s = p.state;
          if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
          if (Math.hypot(s.x - sh.x, s.z - sh.z) <= sh.radius) {
            if (sh.kind === 'healing_shrine') {
              sh.cooldown = 18.0;
              const healed = Math.round(this.applyPlayerHeal(s, 55));
              s.activeBuffs.chilled = 0;
              this.pushFloatingEvent(sh.x, sh.z, `+${healed} HP`, '#4ade80', 'heal');
              this.emitSoundEvent({ kind: 'heal', x: sh.x, z: sh.z, playerId: s.id });
            } else if (sh.kind === 'war_drum_shrine') {
              sh.cooldown = 22.0;
              s.activeBuffs.speed = Math.max(s.activeBuffs.speed, 10.0);
              s.activeBuffs.damage = Math.max(s.activeBuffs.damage, 10.0);
              this.pushFloatingEvent(sh.x, sh.z, 'Ancestor War-Drum: Haste & Might!', '#f59e0b', 'card');
              this.emitSoundEvent({ kind: 'war_drum', x: sh.x, z: sh.z, playerId: s.id });
            } else if (sh.kind === 'arcane_obelisk') {
              sh.cooldown = 20.0;
              this.grantXp(s, 40);
              s.cooldowns.q = 0;
              s.cooldowns.w = 0;
              s.cooldowns.e = 0;
              s.cooldowns.r = Math.max(0, s.cooldowns.r - 8);
              this.pushFloatingEvent(sh.x, sh.z, 'Runic Obelisk: Cooldowns Surged!', '#38bdf8', 'level');
              this.emitSoundEvent({ kind: 'arcane_obelisk', x: sh.x, z: sh.z, playerId: s.id });
            }
            break;
          }
        }
      }
    }
  }

  private updateTilePhaseDynamics(dt: number): void {
    const act2FrontierActive = this.matchElapsedSeconds >= ACT2_START_SEC;
    const midActive = act2FrontierActive || this.tiles.size >= 12;
    const effectiveAct3Sec = this.stateMachine.getEffectiveAct3StartSec();
    const lateActive =
      this.matchElapsedSeconds >= effectiveAct3Sec ||
      this.phase === 'miniboss' ||
      this.phase === 'extraction';

    if (midActive && !this.midGameAnnounced) {
      this.midGameAnnounced = true;
      this.setBanner(
        'LANDMARKS AWAKENED — MID-GAME ACTIVE!',
        'Named Landmark tiles now grant Re-Blooms, Wellspring regen, Forge Might & Bounties!',
        'gold'
      );
      this.emitSoundEvent({ kind: 'landmark_awaken', x: 0, z: 0 });
    }
    if (lateActive && !this.lateGameAnnounced) {
      this.lateGameAnnounced = true;
      this.setBanner(
        'ENDGAME LANDMARKS RESONATING!',
        'Crown Reliquaries (+350 pts), Slipstreams, Wardstones & Boss-Bane Obelisks are live!',
        'emerald'
      );
      this.emitSoundEvent({ kind: 'landmark_awaken', x: 0, z: 0 });
    }
    if (!midActive && !lateActive) return;

    const activePlayers = Array.from(this.players.values()).filter(
      (p) => p.state.respawnTimer <= 0 && !p.state.extracted && !p.state.isPlacingTile
    );

    for (const tile of this.tiles.values()) {
      if (tile.tier !== 'landmark') continue;
      const cx = tile.gridX * TILE_WORLD_SIZE;
      const cz = tile.gridZ * TILE_WORLD_SIZE;

      const onTile = activePlayers.filter(
        (p) =>
          Math.round(p.state.x / TILE_WORLD_SIZE) === tile.gridX &&
          Math.round(p.state.z / TILE_WORLD_SIZE) === tile.gridZ
      );

      if (midActive) {
        if (!tile.midGameAwakened) {
          tile.midGameAwakened = true;
          this.landmarkTimers.set(tile.id, 0);
        }

        if (tile.midGameDynamic === 'vein_rebloom') {
          const timer = (this.landmarkTimers.get(tile.id) ?? 0) - dt;
          if (timer <= 0) {
            this.landmarkTimers.set(tile.id, 70);
            let restored = 0;
            for (const res of this.resources.values()) {
              if (res.tileId === tile.id && res.collected && restored < 2) {
                res.collected = false;
                res.value += 15;
                restored++;
              }
            }
            if (restored > 0) {
              this.pushFloatingEvent(cx, cz, 'Resource Vein Re-Bloomed!', '#4ade80', 'status');
            }
          } else {
            this.landmarkTimers.set(tile.id, timer);
          }
        } else if (tile.midGameDynamic === 'war_forge_aura') {
          for (const p of onTile) {
            p.state.activeBuffs.damage = Math.max(p.state.activeBuffs.damage, 3.0);
          }
        } else if (tile.midGameDynamic === 'sanctum_wellspring') {
          for (const p of onTile) {
            p.state.hp = Math.min(p.state.maxHp, p.state.hp + 5 * dt);
            p.state.cooldowns.q = Math.max(0, p.state.cooldowns.q - 0.35 * dt);
            p.state.cooldowns.w = Math.max(0, p.state.cooldowns.w - 0.35 * dt);
            p.state.cooldowns.e = Math.max(0, p.state.cooldowns.e - 0.35 * dt);
            p.state.cooldowns.r = Math.max(0, p.state.cooldowns.r - 0.35 * dt);
          }
        } else if (tile.midGameDynamic === 'champion_bounty') {
          let champAlive = false;
          for (const en of this.enemies.values()) {
            if (en.championTileId === tile.id) {
              champAlive = true;
              break;
            }
          }
          if (!champAlive) {
            const timer = (this.landmarkTimers.get(tile.id) ?? 0) - dt;
            if (timer <= 0) {
              this.landmarkTimers.set(tile.id, 110);
              const sx = this.isPointWalkable(cx, cz, 0.7) ? cx : cx + 4.5;
              const sz = this.isPointWalkable(cx, cz, 0.7) ? cz : cz + 4.5;
              const deckId = this.deckManager.getLockedDeckId() ?? 'emerald_weald';
              const champSpec = resolveTileChampionSpawn(deckId, tile, true);
              const champId = this.nextId('champ');
              const cfg = ENEMY_CONFIGS[champSpec.kind] || ENEMY_CONFIGS.orc;
              const champHp = Math.round(cfg.hp * TILE_TIERS[3].hpMult * champSpec.hpMult);
              const champ: InternalEnemy = {
                id: champId,
                kind: champSpec.kind,
                role: cfg.role,
                name: champSpec.variantName,
                variantName: champSpec.variantName,
                deckId: champSpec.deckId,
                affix: champSpec.affix,
                isTileChampion: true,
                x: sx,
                z: sz,
                aimAngle: 0,
                hp: champHp,
                maxHp: champHp,
                scale: Number((cfg.scale * TILE_TIERS[3].scaleMult * champSpec.scaleMult).toFixed(2)),
                tier: 3,
                elite: true,
                attackCdMult: TILE_TIERS[3].attackCdMult,
                threat: {},
                lastHitAt: {},
                state: 'idle',
                windupProgress: 0,
                championTileId: tile.id,
                burning: false,
                chilled: false,
                slowed: false,
                channeling: false,
                stunTimer: 0,
                burnTimer: 0,
                burnOwnerId: null,
                chillTimer: 0,
                slowTimer: 0,
                attackCooldown: 1.0,
                moveSpeed: cfg.speed,
                contactDamage: Math.round(cfg.dmg * TILE_TIERS[3].dmgMult * champSpec.dmgMult),
                windupTimer: 0,
                windupMax: 0,
                homeX: sx,
                homeZ: sz,
                provoked: false,
                ambientTimer: 2.2,
              };
              applyEliteAffixEffect(champSpec.affix, null, champ, { trigger: 'on_spawn' });
              this.enemies.set(champId, champ);
              this.beginPortalArrival(champ);
              this.pushFloatingEvent(sx, sz, `${champSpec.variantName} Emerged!`, '#fbbf24', 'status');
            } else {
              this.landmarkTimers.set(tile.id, timer);
            }
          }
        }
      }

      if (lateActive) {
        if (!tile.lateGameAwakened) {
          tile.lateGameAwakened = true;
          if (tile.lateGameDynamic === 'crown_reliquary' && !tile.crownCacheClaimed) {
            tile.crownCacheAvailable = true;
          }
        }

        if (tileHasEchoCapability(tile, (c) => Boolean(c.respawnHaste))) {
          for (const p of onTile) {
            p.state.activeBuffs.speed = Math.max(p.state.activeBuffs.speed, 4.5);
          }
        }
        if (tileHasEchoCapability(tile, (c) => Boolean(c.fogSafeCorridor))) {
          for (const p of onTile) {
            p.state.activeBuffs.chilled = 0;
          }
        }
        if (tileHasEchoCapability(tile, (c) => (c.bossDamageMult ?? 0) > 1 || (c.bossFireShredPct ?? 0) > 0)) {
          for (const p of onTile) {
            p.state.activeBuffs.damage = Math.max(p.state.activeBuffs.damage, 6.0);
            p.state.activeBuffs.shield = Math.max(p.state.activeBuffs.shield, 6.0);
          }
        }
        if (
          tile.lateGameDynamic === 'crown_reliquary' &&
          tile.crownCacheAvailable &&
          !tile.crownCacheClaimed
        ) {
          for (const p of onTile) {
            if (Math.hypot(p.state.x - cx, p.state.z - cz) <= 3.8) {
              tile.crownCacheAvailable = false;
              tile.crownCacheClaimed = true;
              p.state.gold += 150;
              p.state.bankedScore += 350;
              this.grantXp(p.state, 100);
              this.recomputeScore(p.state);
              this.pushFloatingEvent(
                cx,
                cz,
                'CROWN RELIQUARY CLAIMED! +350 pts',
                '#fde047',
                'level'
              );
              this.emitSoundEvent({
                kind: 'loot',
                x: cx,
                z: cz,
                heroId: p.state.heroClass,
                playerId: p.state.id,
                text: 'gold',
              });
              break;
            }
          }
        }
      }
    }

    if (act2FrontierActive) {
      this.updateFrontierAct2Shifts(dt, activePlayers);
    }
  }

  /**
   * Role-based Act 2 Frontier Awakening (fires at `ACT2_START_SEC = 270s`) on non-Ace frontier tiles
   * so Workhorse and Face Geometry/Risk tiles stay tactically alive past Act 1 without breaking pacing.
   */
  private updateFrontierAct2Shifts(dt: number, activePlayers: InternalPlayer[]): void {
    for (const tile of this.tiles.values()) {
      if (tile.tier !== 'frontier') continue;
      if (tile.biome === 'fountain' || tile.biome === 'drawbridge') continue;
      if (tile.midGameDynamic === 'none') continue;
      if (tile.collapseState === 'collapsed') continue;

      const cx = tile.gridX * TILE_WORLD_SIZE;
      const cz = tile.gridZ * TILE_WORLD_SIZE;
      const onTile = activePlayers.filter(
        (p) =>
          Math.round(p.state.x / TILE_WORLD_SIZE) === tile.gridX &&
          Math.round(p.state.z / TILE_WORLD_SIZE) === tile.gridZ
      );

      const justAwakened = !tile.midGameAwakened;
      if (justAwakened) {
        tile.midGameAwakened = true;
        this.landmarkTimers.set(tile.id, 0);
      }

      if (tile.midGameDynamic === 'frontier_supply_refresh') {
        let shrineReset = false;
        if (justAwakened) {
          for (const shrine of this.shrines.values()) {
            if (shrine.tileId === tile.id && shrine.cooldown > 0) {
              shrine.cooldown = 0;
              shrineReset = true;
            }
          }
        }
        const timer = (this.landmarkTimers.get(tile.id) ?? 0) - dt;
        if (timer <= 0) {
          this.landmarkTimers.set(tile.id, 85);
          let restored = 0;
          for (const res of this.resources.values()) {
            if (res.tileId === tile.id && res.collected && restored < 1) {
              res.collected = false;
              res.value += 10;
              restored++;
            }
          }
          if (restored > 0 || shrineReset) {
            this.pushFloatingEvent(cx, cz, 'Frontier Supply Refreshed!', '#4ade80', 'status');
          }
        } else {
          this.landmarkTimers.set(tile.id, timer);
        }
      } else if (tile.midGameDynamic === 'frontier_slipstream_surge') {
        if (justAwakened) {
          for (const feat of this.tileFeatureSystem.tileFeatures.values()) {
            if (feat.tileId === tile.id && feat.kind === 'directional_vane') {
              feat.phase = 'ready';
              feat.timer = 0;
            }
          }
          this.pushFloatingEvent(cx, cz, 'Crossroads Slipstream Surge!', '#38bdf8', 'status');
        }
        if (tile.collapseState === 'safe') {
          for (const p of onTile) {
            p.state.activeBuffs.speed = Math.max(p.state.activeBuffs.speed, 2.5);
          }
        }
      } else if (tile.midGameDynamic === 'frontier_choke_auto_arm') {
        if (justAwakened && tile.collapseState === 'safe') {
          for (const feat of this.tileFeatureSystem.tileFeatures.values()) {
            if (
              feat.tileId === tile.id &&
              feat.kind === 'choke_switch' &&
              feat.linkedWallId &&
              feat.phase === 'ready'
            ) {
              const compiled = this.getCompiledTileTopology(tile);
              const wall = compiled?.walls.find((w) => w.linkedFeatureId === feat.linkedWallId);
              let heroTrapped = false;
              if (wall) {
                const wax = cx + wall.ax;
                const waz = cz + wall.az;
                const wbx = cx + wall.bx;
                const wbz = cz + wall.bz;
                const wdx = wbx - wax;
                const wdz = wbz - waz;
                const wLenSq = wdx * wdx + wdz * wdz;
                const wLen = Math.sqrt(wLenSq) || 1;
                const nx = -wdz / wLen;
                const nz = wdx / wLen;
                const clearRadius = wall.halfWidth + 1.0;

                const distToWall = (ux: number, uz: number): { dist: number; side: number } => {
                  const t =
                    wLenSq > 1e-6
                      ? Math.max(0, Math.min(1, ((ux - wax) * wdx + (uz - waz) * wdz) / wLenSq))
                      : 0;
                  const px = wax + wdx * t;
                  const pz = waz + wdz * t;
                  const dx = ux - px;
                  const dz = uz - pz;
                  const dot = dx * nx + dz * nz;
                  return { dist: Math.hypot(dx, dz), side: dot >= 0 ? 1 : -1 };
                };

                const nudgeUnitClear = (
                  unit: { x: number; z: number },
                  unitRadius: number
                ): boolean => {
                  const hit = distToWall(unit.x, unit.z);
                  if (hit.dist >= clearRadius) return true;
                  const pushDist = wall.halfWidth + unitRadius + 0.85;
                  for (const sign of [hit.side, -hit.side]) {
                    const candX = Number((cx + nx * sign * pushDist).toFixed(2));
                    const candZ = Number((cz + nz * sign * pushDist).toFixed(2));
                    if (this.isPointWalkable(candX, candZ, unitRadius)) {
                      unit.x = candX;
                      unit.z = candZ;
                      return true;
                    }
                  }
                  return false;
                };

                for (const p of activePlayers) {
                  if (!nudgeUnitClear(p.state, 0.72)) {
                    heroTrapped = true;
                  }
                }
                if (!heroTrapped) {
                  for (const en of this.enemies.values()) {
                    if (en.hp <= 0) continue;
                    nudgeUnitClear(en, 0.55);
                  }
                }
              }

              if (heroTrapped) break;
              feat.phase = 'active';
              feat.timer = TILE_FEATURE_CONFIG.chokeSwitchActiveSec;
              feat.flags = (feat.flags ?? 0) | 1;
              this.setTopologyFeatureClosed(tile.id, feat.linkedWallId, true);
              this.pushFloatingEvent(feat.x, feat.z, 'Toll-Boom Auto-Armed!', '#f59e0b', 'status');
              break;
            }
          }
        }
      } else if (tile.midGameDynamic === 'frontier_vault_guard_wave') {
        if (justAwakened) {
          const deckId = this.deckManager.getLockedDeckId() ?? 'emerald_weald';
          const guardSpec = resolveTileChampionSpawn(deckId, tile, false);
          const cfg = ENEMY_CONFIGS[guardSpec.kind] || ENEMY_CONFIGS.orc;
          const compiled = this.getCompiledTileTopology(tile);
          const candidateX = compiled ? cx + compiled.safeAnchor[0] : cx;
          const candidateZ = compiled ? cz + compiled.safeAnchor[1] : cz - 6;
          const sx = this.isPointWalkable(candidateX, candidateZ, 0.7) ? candidateX : cx;
          const sz = this.isPointWalkable(candidateX, candidateZ, 0.7) ? candidateZ : cz;
          const guardId = this.nextId('vault_guard');
          const guardHp = Math.round(cfg.hp * TILE_TIERS[3].hpMult * guardSpec.hpMult * 0.78);
          const guard: InternalEnemy = {
            id: guardId,
            kind: guardSpec.kind,
            role: cfg.role,
            name: guardSpec.variantName,
            variantName: guardSpec.variantName,
            deckId: guardSpec.deckId,
            affix: guardSpec.affix,
            isTileChampion: false,
            x: sx,
            z: sz,
            aimAngle: 0,
            hp: guardHp,
            maxHp: guardHp,
            scale: Number((cfg.scale * TILE_TIERS[3].scaleMult * 0.95).toFixed(2)),
            tier: 3,
            elite: true,
            attackCdMult: TILE_TIERS[3].attackCdMult,
            threat: {},
            lastHitAt: {},
            state: 'idle',
            windupProgress: 0,
            championTileId: tile.id,
            burning: false,
            chilled: false,
            slowed: false,
            channeling: false,
            stunTimer: 0,
            burnTimer: 0,
            burnOwnerId: null,
            chillTimer: 0,
            slowTimer: 0,
            attackCooldown: 1.0,
            moveSpeed: cfg.speed,
            contactDamage: Math.round(cfg.dmg * TILE_TIERS[3].dmgMult * guardSpec.dmgMult * 0.85),
            windupTimer: 0,
            windupMax: 0,
            homeX: sx,
            homeZ: sz,
            provoked: false,
            ambientTimer: 2.0,
          };
          applyEliteAffixEffect(guardSpec.affix, null, guard, { trigger: 'on_spawn' });
          this.enemies.set(guardId, guard);
          this.beginPortalArrival(guard);

          for (const res of this.resources.values()) {
            if (res.tileId === tile.id && res.collected) {
              res.collected = false;
              res.value += 25;
              break;
            }
          }
          this.pushFloatingEvent(sx, sz, 'Vault Guard Wave Deployed!', '#fbbf24', 'status');
        }
      } else if (tile.midGameDynamic === 'frontier_gauntlet_overcharge') {
        if (justAwakened) {
          for (const shrine of this.shrines.values()) {
            if (shrine.tileId === tile.id && shrine.cooldown > 0) {
              shrine.cooldown = 0;
            }
          }
          for (const feat of this.tileFeatureSystem.tileFeatures.values()) {
            if (feat.tileId === tile.id && feat.kind === 'bargain_kiosk') {
              feat.phase = 'ready';
              feat.timer = 0;
            }
          }
          this.pushFloatingEvent(cx, cz, 'Proving Pit Overcharged!', '#a855f7', 'status');
        }
        if (tile.collapseState === 'safe') {
          for (const p of onTile) {
            p.state.activeBuffs.damage = Math.max(p.state.activeBuffs.damage, 2.0);
          }
        }
      }
    }
  }

  private spawnGuardedWaystoneChest(): void {
    if (this.activeWaystoneTileId || this.tiles.size >= MAX_MAP_TILES) return;

    const nonFountain = Array.from(this.tiles.values()).filter(
      (t) => t.id !== 'tile_0_0' && t.chestId && !t.chestActive
    );
    if (nonFountain.length === 0) return;

    const unopened = nonFountain.filter((t) => !t.chestOpened);
    const pool = unopened.length > 0 ? unopened : nonFountain;
    // Prefer frontier tiles further from Fountain so parties venture outward
    pool.sort((a, b) => Math.hypot(b.gridX, b.gridZ) - Math.hypot(a.gridX, a.gridZ));
    const chosen = pool[Math.floor(Math.random() * Math.min(3, pool.length))];
    if (!chosen) return;

    chosen.chestActive = true;
    chosen.chestOpened = false;
    chosen.chestLocked = true;
    chosen.chestChannelProgress = 0;
    chosen.chestChannelPlayerId = null;

    const cx = chosen.gridX * TILE_WORLD_SIZE + chosen.chestX;
    const cz = chosen.gridZ * TILE_WORLD_SIZE + chosen.chestZ;

    const rangedKind: EnemyType =
      chosen.biome === 'mossy_cavern'
        ? 'skeleton_archer'
        : chosen.biome === 'sunken_courtyard'
          ? 'cultist'
          : 'goblin_archer';
    const meleeKind: EnemyType = chosen.biome === 'mossy_cavern' ? 'skeleton' : 'goblin';

    const guardRoster: EnemyType[] = ['orc', rangedKind, rangedKind, meleeKind, meleeKind];
    guardRoster.forEach((kind, idx) => {
      const ang = (idx * Math.PI * 2) / guardRoster.length;
      const dist = kind === 'orc' ? 2.8 : 4.4;
      const gx = cx + Math.cos(ang) * dist;
      const gz = cz + Math.sin(ang) * dist;
      const sx = this.isPointWalkable(gx, gz, 0.55) ? gx : cx;
      const sz = this.isPointWalkable(gx, gz, 0.55) ? gz : cz;
      this.spawnEnemy(kind, sx, sz, chosen.id);
    });

    chosen.chestGuardsRemaining = guardRoster.length;
    this.activeWaystoneTileId = chosen.id;

    this.emitSoundEvent({
      kind: 'chest_spawn',
      x: cx,
      z: cz,
      voiceCategory: 'chest_spawn',
      priority: 'high',
    });
    this.narrator.suppressFor(5, 'flavor');

    this.setBanner(
      `WAYSTONE CHEST MANIFESTED ON ${chosen.name.toUpperCase()}!`,
      `Slay its 5 Guardians to shatter the ward, then channel [F] for 2s to expand the frontier!`,
      'gold'
    );
  }

  private corruptOuterTileWithAbyssalFog(): void {
    const currentlyCorrupted = Array.from(this.tiles.values()).filter(
      (t) => t.fogState === 'corrupted'
    ).length;
    if (currentlyCorrupted >= 2) return;

    const candidates = Array.from(this.tiles.values()).filter((t) => {
      if (t.id === 'tile_0_0' || t.corrupted) return false;
      if (t.lateGameAwakened && tileHasEchoCapability(t, (c) => Boolean(c.fogSafeCorridor))) return false;
      const immuneUntil = this.fogClearedUntil.get(t.id) ?? 0;
      if (immuneUntil > this.matchElapsedSeconds) return false;
      const hasAliveSpawner = Array.from(this.spawners.values()).some((s) => s.tileId === t.id);
      return hasAliveSpawner;
    });
    if (candidates.length === 0) return;

    candidates.sort((a, b) => Math.hypot(b.gridX, b.gridZ) - Math.hypot(a.gridX, a.gridZ));
    const target = candidates[0];

    target.corrupted = true;
    target.fogState = 'corrupted';
    const anchorIds: string[] = [];
    for (const sp of this.spawners.values()) {
      if (sp.tileId === target.id) {
        sp.isFogAnchor = true;
        anchorIds.push(sp.id);
      }
    }
    target.fogAnchorSpawnerIds = anchorIds;

    const wx = target.gridX * TILE_WORLD_SIZE;
    const wz = target.gridZ * TILE_WORLD_SIZE;
    this.emitSoundEvent({
      kind: 'fog_corrupt',
      x: wx,
      z: wz,
      voiceCategory: 'fog_enter',
      priority: 'high',
    });
    this.narrator.suppressFor(6, 'high');

    this.setBanner(
      `ABYSSAL FOG ENGULFS ${target.name.toUpperCase()}!`,
      `Destroy the glowing Violet Fog Anchor Spawner(s) on (${target.gridX}, ${target.gridZ}) to banish the fog!`,
      'crimson'
    );
  }

  private updateGroundTelegraphs(dt: number): void {
    for (const [id, tg] of this.telegraphs.entries()) {
      tg.ttl -= dt;
      tg.tickTimer -= dt;

      const owner = this.players.get(tg.ownerId)?.state;

      if (tg.specialistAttack) {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          resolveSpecialistTelegraph(
            tg as InternalTelegraph & { specialistAttack: SpecialistTelegraphPayload },
            this.createSpecialistAIHost()
          );
        }
        if (tg.ttl <= 0) {
          this.telegraphs.delete(id);
        }
        continue;
      }

      if (tg.kind === 'meteor') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          this.spawnVisualEffect(tg.ownerId, 'cinder_nova', tg.x, tg.z, 0, tg.radius, '#ef4444', 0.55);
          if (owner) {
            const upgradeRatio = Math.max(1, owner.attackDamage / VAELEN_CONFIG.fireboltDamage);
            const dmgMult = owner.activeBuffs.damage > 0 ? 1.38 : 1.0;
            const dmg = Math.round(
              VAELEN_CONFIG.meteorDamage *
                upgradeRatio *
                dmgMult *
                vaelenImmolationMult(owner) *
                (tg.damageScale ?? 1)
            );
            const structDmg = Math.round(dmg * VAELEN_CONFIG.meteorStructureMult);
            const stunDur = VAELEN_CONFIG.meteorStunDuration;

            for (const en of this.enemies.values()) {
              if (Math.hypot(en.x - tg.x, en.z - tg.z) <= tg.radius + 0.5) {
                en.burnTimer = vaelenBurnDuration(owner, 4.5);
                en.burning = true;
                en.burnOwnerId = owner.id;
                en.state = 'stunned';
                en.stunTimer = Math.max(en.stunTimer, stunDur);
                this.damageEnemy(en, en.isBoss ? structDmg : dmg, owner, true);
              }
            }
            for (const sp of this.spawners.values()) {
              if (Math.hypot(sp.x - tg.x, sp.z - tg.z) <= tg.radius + 0.8) {
                this.damageSpawner(sp, structDmg, owner);
              }
            }
            for (const f of this.hittableFeatures) {
              if (Math.hypot(f.state.x - tg.x, f.state.z - tg.z) <= tg.radius + f.hitRadius) {
                this.damageFeature(f, structDmg, owner);
              }
            }
            for (const other of this.players.values()) {
              if (
                canHeroDamageHero(owner, other.state, this.pvpDamageEnabled) &&
                Math.hypot(other.state.x - tg.x, other.state.z - tg.z) <= tg.radius + 0.5
              ) {
                other.state.rootTimer = Math.max(other.state.rootTimer ?? 0, 0.9);
                this.damagePlayer(other.state, Math.round(dmg * 0.55), 'enemy', owner);
              }
            }
            for (const tile of this.tiles.values()) {
              if (
                tile.owner !== 'neutral' &&
                tile.owner !== owner.team &&
                tile.bannerHp > 0 &&
                tile.collapseState !== 'collapsed'
              ) {
                const bx = tile.gridX * TILE_WORLD_SIZE + tile.bannerX;
                const bz = tile.gridZ * TILE_WORLD_SIZE + tile.bannerZ;
                if (Math.hypot(bx - tg.x, bz - tg.z) <= tg.radius + 1.0) {
                  this.damageBannerByTileId(tile.id, structDmg, owner);
                }
              }
            }
            if (
              this.activeObjective &&
              this.activeObjective.status === 'active' &&
              this.activeObjective.hp > 0 &&
              Math.hypot(this.activeObjective.x - tg.x, this.activeObjective.z - tg.z) <=
                tg.radius + 1.2
            ) {
              this.damageActiveObjective(structDmg, owner);
            }
            // Meteor Shower: each meteor leaves a burning crater
            if (tg.crater) {
              spawnVaelenMeteorCrater(owner.id, tg.x, tg.z, this.createCombatContext());
            }
            this.pushFloatingEvent(tg.x, tg.z, 'METEOR IMPACT!', '#f97316', 'crit');
          }
        }
      } else if (tg.kind === 'spawn_portal') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          if (tg.pendingSpawn) {
            this.spawnEnemy(
              tg.pendingSpawn.kind,
              tg.x,
              tg.z,
              tg.pendingSpawn.guardChestTileId ?? null,
              tg.pendingSpawn.patrolWaypoints,
              true,
              tg.pendingSpawn.extras
            );
          }
        }
      } else if (tg.kind === 'boss_cleave') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          const bossEn = this.enemies.get(tg.ownerId);
          if (bossEn) bossEn.channeling = false;
          if (bossEn?.isBoss) this.miniboss.channeling = false;
          const isBoss = Boolean(bossEn?.isBoss);
          const dmg =
            tg.damage ??
            (isBoss ? BOSS_PATTERN_CONFIG.cleaveDamage : BOSS_PATTERN_CONFIG.eliteCleaveDamage);
          const aim = tg.angle ?? 0;
          const halfArcRad = (((tg.arcDegrees ?? BOSS_PATTERN_CONFIG.cleaveArcDegrees) * Math.PI) / 180) * 0.5;
          this.spawnVisualEffect(
            tg.ownerId,
            'cleave_slash',
            tg.x,
            tg.z,
            aim,
            tg.radius,
            tg.color,
            0.35
          );
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            const dx = p.state.x - tg.x;
            const dz = p.state.z - tg.z;
            const dist = Math.hypot(dx, dz);
            if (dist <= tg.radius) {
              let diff = Math.atan2(dx, dz) - aim;
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;
              if (Math.abs(diff) <= halfArcRad) {
                this.damagePlayer(p.state, dmg, 'enemy', undefined, tg.cause);
              }
            }
          }
        }
      } else if (tg.kind === 'boss_seismic_ring') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          const bossEn = this.enemies.get(tg.ownerId);
          if (bossEn) {
            bossEn.channeling = false;
            // Transition into a 2.0s Vulnerable Recovery Window (+20% damage taken) when not mid-rotation
            if (!bossEn.worldBossId || bossEn.bossBeat === 2) {
              bossEn.vulnerableTimer = BOSS_PATTERN_CONFIG.vulnerableDurationSec;
              bossEn.vulnerable = true;
              bossEn.bossBeat = 2;
              bossEn.state = 'idle';
              this.pushFloatingEvent(
                bossEn.x,
                bossEn.z,
                'VULNERABLE! (+20% DMG)',
                '#fde047',
                'status'
              );
            }
          }
          if (bossEn?.isBoss) this.miniboss.channeling = false;
          const isBoss = Boolean(bossEn?.isBoss);
          const dmg =
            tg.damage ??
            (isBoss ? BOSS_PATTERN_CONFIG.seismicDamage : BOSS_PATTERN_CONFIG.eliteSeismicDamage);
          const innerSafe = tg.innerRadius ?? 0;
          this.spawnVisualEffect(
            tg.ownerId,
            'earthquake_slam',
            tg.x,
            tg.z,
            0,
            tg.radius,
            tg.color,
            0.45
          );
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            const dist = Math.hypot(p.state.x - tg.x, p.state.z - tg.z);
            if (dist <= tg.radius && dist >= innerSafe) {
              const wardMult = isBoss
                ? getBossHazardResistMultiplier(this.tiles.values(), p.state.team)
                : 1.0;
              this.damagePlayer(
                p.state,
                Math.max(1, Math.round(dmg * wardMult)),
                'enemy',
                undefined,
                tg.cause
              );
              if (bossEn?.worldBossId === 'grommak') {
                this.pushHeroRadial(
                  p.state,
                  tg.x,
                  tg.z,
                  WORLD_BOSS_COMBAT_CONFIG.grommakClubSlamKnockback,
                  false
                );
              }
            }
          }
        }
      } else if (tg.kind === 'boss_bramble_roar') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          const bossEn = this.enemies.get(tg.ownerId);
          if (bossEn) {
            bossEn.channeling = false;
            bossEn.vulnerableTimer = BOSS_PATTERN_CONFIG.vulnerableDurationSec;
            bossEn.vulnerable = true;
            bossEn.bossBeat = 2;
            bossEn.state = 'idle';
          }
          if (bossEn?.isBoss) this.miniboss.channeling = false;
          const aim = tg.angle ?? 0;
          const halfArcRad =
            (((tg.arcDegrees ?? WORLD_BOSS_COMBAT_CONFIG.grommakBrambleArcDeg) * Math.PI) / 180) *
            0.5;
          this.spawnVisualEffect(
            tg.ownerId,
            'cleave_slash',
            tg.x,
            tg.z,
            aim,
            tg.radius,
            '#4ade80',
            0.42
          );
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            const dx = p.state.x - tg.x;
            const dz = p.state.z - tg.z;
            if (Math.hypot(dx, dz) > tg.radius) continue;
            let diff = Math.atan2(dx, dz) - aim;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            if (Math.abs(diff) <= halfArcRad) {
              const wardMult = getBossHazardResistMultiplier(this.tiles.values(), p.state.team);
              this.damagePlayer(
                p.state,
                Math.max(1, Math.round((tg.damage ?? WORLD_BOSS_COMBAT_CONFIG.grommakBrambleDamage) * wardMult)),
                'enemy',
                undefined,
                tg.cause
              );
              p.state.rootTimer = Math.max(
                p.state.rootTimer ?? 0,
                WORLD_BOSS_COMBAT_CONFIG.grommakBrambleRootSec
              );
              this.pushFloatingEvent(p.state.x, p.state.z, 'BRAMBLE ROOTED!', '#4ade80', 'status');
            }
          }
        }
      } else if (tg.kind === 'boss_molten_fissure') {
        const elapsed = tg.maxTtl - tg.ttl;
        // First 1.0s is eruption telegraph; afterwards persistent lava crack ticks every 0.75s
        if (elapsed >= WORLD_BOSS_COMBAT_CONFIG.balgorathFissureWindupSec && tg.tickTimer <= 0) {
          tg.tickTimer = WORLD_BOSS_COMBAT_CONFIG.balgorathFissureTickIntervalSec;
          if (!tg.triggered) {
            tg.triggered = true;
            const bossEn = this.enemies.get(tg.ownerId);
            if (bossEn) bossEn.channeling = false;
            if (bossEn?.isBoss) this.miniboss.channeling = false;
          }
          const len = tg.length ?? WORLD_BOSS_COMBAT_CONFIG.balgorathFissureLength;
          const halfW = WORLD_BOSS_COMBAT_CONFIG.balgorathFissureHalfWidth;
          const ang = tg.angle ?? 0;
          const baseDmg = tg.damage ?? WORLD_BOSS_COMBAT_CONFIG.balgorathFissureTickDamage;
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            if (isPointInsideLineHazard(p.state.x, p.state.z, tg.x, tg.z, ang, len, halfW)) {
              const resist = getBossHazardResistMultiplier(this.tiles.values(), p.state.team);
              this.damagePlayer(
                p.state,
                Math.max(1, Math.round(baseDmg * resist)),
                'enemy',
                undefined,
                tg.cause
              );
              p.state.activeBuffs.burning = Math.max(p.state.activeBuffs.burning, 2.5);
              p.state.grievousBurnTimer = Math.max(
                p.state.grievousBurnTimer ?? 0,
                WORLD_BOSS_COMBAT_CONFIG.balgorathGrievousBurnSec
              );
            }
          }
        }
      } else if (tg.kind === 'boss_cinder_lash') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          const bossEn = this.enemies.get(tg.ownerId);
          if (bossEn) bossEn.channeling = false;
          if (bossEn?.isBoss) this.miniboss.channeling = false;
          const ang = tg.angle ?? 0;
          const len = tg.length ?? WORLD_BOSS_COMBAT_CONFIG.balgorathLashRange;
          const halfW = WORLD_BOSS_COMBAT_CONFIG.balgorathLashHalfWidth;
          const originX = bossEn ? bossEn.x : tg.x - Math.sin(ang) * (len * 0.5);
          const originZ = bossEn ? bossEn.z : tg.z - Math.cos(ang) * (len * 0.5);
          this.spawnVisualEffect(tg.ownerId, 'cinder_nova', tg.x, tg.z, ang, 3.5, '#f97316', 0.35);
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            if (isPointInsideLineHazard(p.state.x, p.state.z, tg.x, tg.z, ang, len, halfW)) {
              const resist = getBossHazardResistMultiplier(this.tiles.values(), p.state.team);
              this.damagePlayer(
                p.state,
                Math.max(1, Math.round((tg.damage ?? WORLD_BOSS_COMBAT_CONFIG.balgorathLashDamage) * resist)),
                'enemy',
                undefined,
                tg.cause
              );
              this.pushHeroRadial(
                p.state,
                originX,
                originZ,
                WORLD_BOSS_COMBAT_CONFIG.balgorathLashPullDist,
                true
              );
              this.pushFloatingEvent(p.state.x, p.state.z, 'CINDER-LASHED!', '#fb923c', 'crit');
            }
          }
        }
      } else if (tg.kind === 'boss_superheated_nova') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          const bossEn = this.enemies.get(tg.ownerId);
          if (bossEn) {
            bossEn.channeling = false;
            bossEn.vulnerableTimer = BOSS_PATTERN_CONFIG.vulnerableDurationSec;
            bossEn.vulnerable = true;
            bossEn.bossBeat = 2;
            bossEn.state = 'idle';
          }
          if (bossEn?.isBoss) this.miniboss.channeling = false;
          this.spawnVisualEffect(
            tg.ownerId,
            'cinder_nova',
            tg.x,
            tg.z,
            0,
            tg.radius,
            '#ef4444',
            0.5
          );
          const baseDmg = tg.damage ?? WORLD_BOSS_COMBAT_CONFIG.balgorathNovaBaseDamage;
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            if (Math.hypot(p.state.x - tg.x, p.state.z - tg.z) <= tg.radius) {
              const resist = getBossHazardResistMultiplier(this.tiles.values(), p.state.team);
              this.damagePlayer(
                p.state,
                Math.max(1, Math.round(baseDmg * resist)),
                'enemy',
                undefined,
                tg.cause
              );
              p.state.activeBuffs.burning = Math.max(p.state.activeBuffs.burning, 3.0);
            }
          }
        }
      } else if (tg.kind === 'boss_glacial_spire') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          const bossEn = this.enemies.get(tg.ownerId);
          if (bossEn) bossEn.channeling = false;
          if (bossEn?.isBoss) this.miniboss.channeling = false;
          this.spawnBossIcePillar(tg.x, tg.z);
          this.spawnVisualEffect(tg.ownerId, 'frost_nova', tg.x, tg.z, 0, tg.radius, '#7dd3fc', 0.4);
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            if (Math.hypot(p.state.x - tg.x, p.state.z - tg.z) <= tg.radius) {
              this.damagePlayer(
                p.state,
                tg.damage ?? WORLD_BOSS_COMBAT_CONFIG.skaldPillarDropDamage,
                'enemy',
                undefined,
                tg.cause
              );
              this.pushHeroRadial(p.state, tg.x, tg.z, 2.2, false);
            }
          }
        }
      } else if (tg.kind === 'boss_frost_breath') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          const bossEn = this.enemies.get(tg.ownerId);
          if (bossEn) bossEn.channeling = false;
          if (bossEn?.isBoss) this.miniboss.channeling = false;
          const aim = tg.angle ?? 0;
          const halfArcRad =
            (((tg.arcDegrees ?? WORLD_BOSS_COMBAT_CONFIG.skaldBreathArcDeg) * Math.PI) / 180) * 0.5;
          const pillars = this.getCrucibleIcePillars();
          this.spawnVisualEffect(
            tg.ownerId,
            'frost_nova',
            tg.x + Math.sin(aim) * (tg.radius * 0.45),
            tg.z + Math.cos(aim) * (tg.radius * 0.45),
            aim,
            tg.radius * 0.65,
            '#38bdf8',
            0.55
          );
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            const dx = p.state.x - tg.x;
            const dz = p.state.z - tg.z;
            if (Math.hypot(dx, dz) > tg.radius) continue;
            let diff = Math.atan2(dx, dz) - aim;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            if (Math.abs(diff) > halfArcRad) continue;

            // Core counter-play: standing behind a Glacial Spire Ice Pillar completely blocks Absolute Zero Breath!
            if (isPointBlockedByIcePillar(tg.x, tg.z, p.state.x, p.state.z, pillars)) {
              this.pushFloatingEvent(p.state.x, p.state.z, 'BLOCKED BY ICE PILLAR!', '#bae6fd', 'status');
              continue;
            }
            this.damagePlayer(
              p.state,
              tg.damage ?? WORLD_BOSS_COMBAT_CONFIG.skaldBreathDamage,
              'enemy',
              undefined,
              tg.cause
            );
            // Hearthfire Beacon warmth aura prevents Skald-Vyr's Freeze & Chill stacks at (0,0)
            if (isHeroProtectedByWarmthAura(this.tiles.values(), p.state.team, p.state.x, p.state.z)) {
              this.pushFloatingEvent(p.state.x, p.state.z, 'HEARTHFIRE WARMTH!', '#fb923c', 'status');
            } else {
              p.state.rootTimer = Math.max(
                p.state.rootTimer ?? 0,
                WORLD_BOSS_COMBAT_CONFIG.skaldBreathFreezeSec
              );
              p.state.activeBuffs.chilled = Math.max(p.state.activeBuffs.chilled, 3.0);
              this.pushFloatingEvent(p.state.x, p.state.z, 'ABSOLUTE ZERO FROZEN!', '#38bdf8', 'crit');
            }
          }
        }
      } else if (tg.kind === 'boss_gale_buffet') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          const bossEn = this.enemies.get(tg.ownerId);
          if (bossEn) {
            bossEn.channeling = false;
            bossEn.vulnerableTimer = BOSS_PATTERN_CONFIG.vulnerableDurationSec;
            bossEn.vulnerable = true;
            bossEn.bossBeat = 2;
            bossEn.state = 'idle';
          }
          if (bossEn?.isBoss) this.miniboss.channeling = false;
          this.spawnVisualEffect(
            tg.ownerId,
            'earthquake_slam',
            tg.x,
            tg.z,
            0,
            tg.radius,
            '#67e8f9',
            0.45
          );
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            if (Math.hypot(p.state.x - tg.x, p.state.z - tg.z) <= tg.radius) {
              this.damagePlayer(
                p.state,
                tg.damage ?? WORLD_BOSS_COMBAT_CONFIG.skaldGaleDamage,
                'enemy',
                undefined,
                tg.cause
              );
              this.pushHeroRadial(
                p.state,
                tg.x,
                tg.z,
                WORLD_BOSS_COMBAT_CONFIG.skaldGaleKnockback,
                false
              );
              const kbMult = getKnockbackResistMultiplier(this.tiles.values(), p.state.team);
              this.pushFloatingEvent(
                p.state.x,
                p.state.z,
                kbMult < 0.5 ? 'GALE ANCHORED!' : 'GALE KNOCKBACK!',
                '#67e8f9',
                'status'
              );
            }
          }
        }
      } else if (tg.kind === 'tidal_edict') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          const bossEn = this.enemies.get(tg.ownerId);
          if (bossEn) bossEn.channeling = false;
          if (bossEn?.isBoss) this.miniboss.channeling = false;
          const ang = tg.angle ?? 0;
          const len = tg.length ?? WORLD_BOSS_COMBAT_CONFIG.brinemantleTidalLength;
          const halfW = tg.radius || WORLD_BOSS_COMBAT_CONFIG.brinemantleTidalHalfWidth;
          const dirX = Math.sin(ang);
          const dirZ = Math.cos(ang);
          this.spawnVisualEffect(tg.ownerId, 'frost_nova', tg.x, tg.z, ang, halfW * 2, '#2dd4bf', 0.45);
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            if (!isPointInsideLineHazard(p.state.x, p.state.z, tg.x, tg.z, ang, len, halfW)) continue;
            this.damagePlayer(
              p.state,
              tg.damage ?? WORLD_BOSS_COMBAT_CONFIG.brinemantleTidalDamage,
              'enemy',
              undefined,
              tg.cause
            );
            this.pushHeroDirectional(
              p.state,
              dirX,
              dirZ,
              WORLD_BOSS_COMBAT_CONFIG.brinemantleTidalKnockback
            );
            if (isTeamImmuneToTidalChill(this.tiles.values(), p.state.team)) {
              this.pushFloatingEvent(p.state.x, p.state.z, 'BREAKWATER ANCHORED!', '#2dd4bf', 'status');
            } else {
              p.state.activeBuffs.chilled = Math.max(
                p.state.activeBuffs.chilled,
                WORLD_BOSS_COMBAT_CONFIG.brinemantleTidalChillSec
              );
              this.pushFloatingEvent(p.state.x, p.state.z, 'TIDAL CHILL!', '#5eead4', 'status');
            }
          }
        }
      } else if (tg.kind === 'drowned_grasp') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          const bossEn = this.enemies.get(tg.ownerId);
          if (bossEn) {
            bossEn.channeling = false;
            bossEn.vulnerableTimer = BOSS_PATTERN_CONFIG.vulnerableDurationSec;
            bossEn.vulnerable = true;
            bossEn.bossBeat = 0;
            bossEn.state = 'idle';
          }
          if (bossEn?.isBoss) this.miniboss.channeling = false;
          this.spawnVisualEffect(tg.ownerId, 'caltrop_trap', tg.x, tg.z, 0, tg.radius, '#14b8a6', 0.45);
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            if (Math.hypot(p.state.x - tg.x, p.state.z - tg.z) <= tg.radius) {
              this.damagePlayer(
                p.state,
                tg.damage ?? WORLD_BOSS_COMBAT_CONFIG.brinemantleGraspDamage,
                'enemy',
                undefined,
                tg.cause
              );
              p.state.rootTimer = Math.max(
                p.state.rootTimer ?? 0,
                WORLD_BOSS_COMBAT_CONFIG.brinemantleGraspRootSec
              );
              this.pushFloatingEvent(p.state.x, p.state.z, 'DROWNED GRASP ROOT!', '#2dd4bf', 'crit');
            }
          }
        }
      } else if (tg.kind === 'gilded_tithe') {
        if (tg.targetPlayerId) {
          const marked = this.players.get(tg.targetPlayerId)?.state;
          if (marked && marked.respawnTimer <= 0 && !marked.extracted && !marked.isPlacingTile) {
            tg.x = marked.x;
            tg.z = marked.z;
          }
        }
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          this.spawnVisualEffect(tg.ownerId, 'cinder_nova', tg.x, tg.z, 0, tg.radius, '#facc15', 0.5);
          const markedTeam =
            tg.targetTeam ?? (tg.targetPlayerId ? this.players.get(tg.targetPlayerId)?.state.team : undefined);
          const soakers: PlayerState[] = [];
          for (const p of this.players.values()) {
            const s = p.state;
            if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
            if (markedTeam && s.team !== markedTeam) continue;
            if (Math.hypot(s.x - tg.x, s.z - tg.z) <= tg.radius) {
              soakers.push(s);
            }
          }
          if (soakers.length === 0 && tg.targetPlayerId) {
            const fallback = this.players.get(tg.targetPlayerId)?.state;
            if (fallback && fallback.respawnTimer <= 0 && !fallback.extracted) {
              soakers.push(fallback);
            }
          }
          const shareCount = Math.max(1, soakers.length);
          const rawTotal = tg.damage ?? WORLD_BOSS_COMBAT_CONFIG.brinemantleTitheBaseDamage;
          for (const s of soakers) {
            const mult = getGildedTitheDamageMultiplier(this.tiles.values(), s.team);
            const finalDmg = Math.max(1, Math.round((rawTotal / shareCount) * mult));
            this.damagePlayer(s, finalDmg, 'enemy', undefined, tg.cause);
            this.pushFloatingEvent(
              s.x,
              s.z,
              shareCount > 1 ? `TITHE SPLIT (${shareCount}) -${finalDmg}` : `GILDED TITHE -${finalDmg}`,
              '#facc15',
              'crit'
            );
          }
        }
      } else if (tg.kind === 'boss_arena_warning') {
        // Pure visual 15-second ground warning preview at (0,0) before World Boss spawns
        if (tg.ttl <= 0) {
          tg.triggered = true;
        }
      } else if (tg.kind === 'shield_slam') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          const slammer = this.enemies.get(tg.ownerId);
          if (slammer) slammer.channeling = false;
          const aim = tg.angle ?? 0;
          const halfArc = (((tg.arcDegrees ?? HEAVY_STRIKE_CONFIG.shieldSlamArcDegrees) * Math.PI) / 180) * 0.5;
          this.spawnVisualEffect(tg.ownerId, 'shield_bash', tg.x, tg.z, aim, tg.radius, tg.color, 0.35);
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            const dx = p.state.x - tg.x;
            const dz = p.state.z - tg.z;
            if (Math.hypot(dx, dz) > tg.radius) continue;
            let diff = Math.atan2(dx, dz) - aim;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            if (Math.abs(diff) > halfArc) continue;
            this.damagePlayer(p.state, tg.damage ?? 30, 'enemy', undefined, tg.cause);
            // Dazed: a short heavy slow (heroes have no hard stun)
            p.state.activeBuffs.chilled = Math.max(
              p.state.activeBuffs.chilled,
              HEAVY_STRIKE_CONFIG.shieldSlamStunSec * 2
            );
          }
        }
      } else if (tg.kind === 'fire_pot') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          this.spawnVisualEffect(tg.ownerId, 'cinder_nova', tg.x, tg.z, 0, tg.radius, tg.color, 0.4);
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            if (Math.hypot(p.state.x - tg.x, p.state.z - tg.z) > tg.radius) continue;
            this.damagePlayer(p.state, tg.damage ?? 25, 'enemy', undefined, tg.cause);
            p.state.activeBuffs.burning = Math.max(p.state.activeBuffs.burning, 3);
            this.applyHostileCombatModifiers(
              tg.sourceDeckId ?? this.deckManager.getLockedDeckId() ?? 'emerald_weald',
              tg.sourceKind ?? 'goblin_archer',
              p.state,
              true,
              tg.sourceElite,
              tg.sourceAffix,
              tg.sourceX ?? tg.x,
              tg.sourceZ ?? tg.z
            );
          }
        }
      } else if (tg.kind === 'boss_smash' || tg.kind === 'orc_slam' || tg.kind === 'enemy_hex') {
        if (tg.ttl <= 0 && !tg.triggered) {
          tg.triggered = true;
          if (tg.kind === 'boss_smash') {
            const bossEn = this.enemies.get(tg.ownerId);
            if (bossEn) bossEn.channeling = false;
            this.miniboss.channeling = false;
          }
          this.spawnVisualEffect(
            tg.ownerId,
            tg.kind === 'enemy_hex' ? 'frost_nova' : 'earthquake_slam',
            tg.x,
            tg.z,
            0,
            tg.radius,
            tg.color
          );
          const dmg = tg.damage ?? (tg.kind === 'boss_smash' ? 45 : tg.kind === 'orc_slam' ? 20 : 16);
          for (const p of this.players.values()) {
            if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
            if (Math.hypot(p.state.x - tg.x, p.state.z - tg.z) <= tg.radius) {
              this.damagePlayer(p.state, dmg, 'enemy', undefined, tg.cause);
              if (tg.kind === 'enemy_hex' || tg.kind === 'orc_slam') {
                this.applyHostileCombatModifiers(
                  tg.sourceDeckId ?? this.deckManager.getLockedDeckId() ?? 'emerald_weald',
                  tg.sourceKind ?? (tg.kind === 'orc_slam' ? 'orc' : 'cultist'),
                  p.state,
                  tg.kind === 'enemy_hex',
                  tg.sourceElite ?? tg.kind === 'orc_slam',
                  tg.sourceAffix,
                  tg.sourceX ?? tg.x,
                  tg.sourceZ ?? tg.z
                );
              }
            }
          }
        }
      } else if (tg.kind === 'meteor_crater' && tg.tickTimer <= 0) {
        tg.tickTimer = 0.25;
        if (owner) {
          const tickDmg = computeVaelenCraterTickDamage(owner);
          for (const en of this.enemies.values()) {
            if (Math.hypot(en.x - tg.x, en.z - tg.z) <= tg.radius + 0.45 * en.scale) {
              en.burning = true;
              en.burnTimer = Math.max(en.burnTimer, vaelenBurnDuration(owner, 4.0));
              en.burnOwnerId = owner.id;
              this.damageEnemy(en, tickDmg, owner, false);
            }
          }
          for (const pl of this.players.values()) {
            if (
              canHeroDamageHero(owner, pl.state, this.pvpDamageEnabled) &&
              Math.hypot(pl.state.x - tg.x, pl.state.z - tg.z) <= tg.radius + 0.5
            ) {
              this.damagePlayer(pl.state, tickDmg, 'enemy', owner);
            }
          }
        }
      } else if ((tg.kind === 'blizzard' || tg.kind === 'blizzard_storm') && tg.tickTimer <= 0) {
        tg.tickTimer = 0.65;
        if (owner) {
          const tickDmg = Math.round(24 + owner.attackDamage * 0.45);
          // Absolute Zero: freeze everything inside on landing (2 s), then 1 s every 2 s
          let freezeNow = 0;
          if (hasSkill(owner, 'mirella_A6k')) {
            if (tg.pulseTimer === undefined) {
              tg.pulseTimer = 2;
              freezeNow = 2;
            } else {
              tg.pulseTimer -= 0.65;
              if (tg.pulseTimer <= 0) {
                tg.pulseTimer += 2;
                freezeNow = 1;
              }
            }
          }
          // Diamond Dust: 3 shard waves (0, 1.5, 3 s) at 150%; frozen targets are Shattered (x2.5)
          let waveNow = false;
          if (hasSkill(owner, 'mirella_B6k')) {
            if (tg.wavesLeft === undefined) {
              tg.wavesLeft = 3;
              tg.waveTimer = 0;
            }
            tg.waveTimer = (tg.waveTimer ?? 0) - 0.65;
            if ((tg.wavesLeft ?? 0) > 0 && (tg.waveTimer ?? 0) <= 0) {
              tg.wavesLeft = (tg.wavesLeft ?? 0) - 1;
              tg.waveTimer = 1.5;
              waveNow = true;
              this.spawnVisualEffect(owner.id, 'frost_nova', tg.x, tg.z, 0, tg.radius, '#e0f2fe', 0.4);
            }
          }
          for (const en of this.enemies.values()) {
            const d = Math.hypot(en.x - tg.x, en.z - tg.z);
            if (d <= tg.radius) {
              if (waveNow) {
                const frozen = this.isEnemyFrozen(en);
                if (frozen) en.stunTimer = 0;
                this.damageEnemy(en, Math.round(tickDmg * 1.5 * (frozen ? 2.5 : 1)), owner, frozen);
                if (!this.enemies.has(en.id)) continue;
              }
              this.chillEnemy(en, owner, 3.5);
              if (freezeNow > 0) {
                en.state = 'stunned';
                en.stunTimer = Math.max(en.stunTimer, freezeNow);
              }
              if (owner.heroClass === 'mirella') {
                this.telemetry.recordMirellaCcInflicted(owner.id, this.matchElapsedSeconds, 0.65);
              }
              this.damageEnemy(en, tickDmg, owner);
            }
          }
          const pvpRootSec = freezeNow >= 2 ? 0.9 : freezeNow > 0 ? 0.6 : 0;
          const pvpTickDmg = Math.round(tickDmg * 0.6);
          for (const other of this.players.values()) {
            if (
              canHeroDamageHero(owner, other.state, this.pvpDamageEnabled) &&
              Math.hypot(other.state.x - tg.x, other.state.z - tg.z) <= tg.radius
            ) {
              if (waveNow) {
                const pvpFrozen =
                  (other.state.rootTimer ?? 0) > 0 && other.state.activeBuffs.chilled > 0;
                if (pvpFrozen) {
                  other.state.rootTimer = 0;
                  this.pushFloatingEvent(other.state.x, other.state.z, 'SHATTER!', '#e0f2fe', 'crit');
                }
                const waveDmg = Math.round(pvpTickDmg * 1.5 * (pvpFrozen ? 1.8 : 1));
                this.damagePlayer(other.state, waveDmg, 'enemy', owner);
                if (other.state.respawnTimer > 0) continue;
              }
              other.state.activeBuffs.chilled = Math.max(other.state.activeBuffs.chilled, 1.5);
              if (pvpRootSec > 0) {
                other.state.rootTimer = Math.max(other.state.rootTimer ?? 0, pvpRootSec);
              }
              if (owner.heroClass === 'mirella') {
                this.telemetry.recordMirellaCcInflicted(owner.id, this.matchElapsedSeconds, 0.65);
              }
              this.damagePlayer(other.state, pvpTickDmg, 'enemy', owner);
            }
          }
        }
      } else if (tg.kind === 'flame_wall' && tg.tickTimer <= 0) {
        tg.tickTimer = VAELEN_CONFIG.wallTickInterval;
        if (owner) {
          const wallAngle = tg.angle ?? 0;
          const wallLen = tg.length ?? VAELEN_CONFIG.wallLength;
          const halfThick = VAELEN_CONFIG.wallHalfThickness;
          const upgradeRatio = Math.max(1, owner.attackDamage / VAELEN_CONFIG.fireboltDamage);
          const tickDmg = Math.round(
            VAELEN_CONFIG.wallDps * VAELEN_CONFIG.wallTickInterval * upgradeRatio * vaelenImmolationMult(owner)
          );

          for (const en of this.enemies.values()) {
            if (
              pointToFlameWallDistance(en.x, en.z, tg.x, tg.z, wallAngle, wallLen) <=
              halfThick + 0.45 * en.scale
            ) {
              en.burnTimer = vaelenBurnDuration(owner, VAELEN_CONFIG.fireboltBurnDuration);
              en.burning = true;
              en.burnOwnerId = owner.id;
              en.slowTimer = Math.max(en.slowTimer, VAELEN_CONFIG.wallSlowDuration);
              en.slowed = true;
              this.damageEnemy(en, tickDmg, owner);
            }
          }

          // Opposing heroes (if PvP enabled); friendly teammates are NEVER burned!
          for (const other of this.players.values()) {
            if (
              canHeroDamageHero(owner, other.state, this.pvpDamageEnabled) &&
              pointToFlameWallDistance(other.state.x, other.state.z, tg.x, tg.z, wallAngle, wallLen) <=
                halfThick + 0.45
            ) {
              other.state.activeBuffs.chilled = Math.max(
                other.state.activeBuffs.chilled,
                VAELEN_CONFIG.wallSlowDuration
              );
              this.damagePlayer(other.state, Math.round(tickDmg * 0.65), 'enemy', owner);
            }
          }

          // Warm Hearth: Abuelo and allies crossing the wall get Haste (and he isn't re-burned)
          const warmHearth = hasSkill(owner, 'vaelen_B3b');
          if (warmHearth) {
            for (const pl of this.players.values()) {
              const a = pl.state;
              if (a.team !== owner.team || a.respawnTimer > 0 || a.extracted) continue;
              if (pointToFlameWallDistance(a.x, a.z, tg.x, tg.z, wallAngle, wallLen) <= halfThick + 0.45) {
                a.activeBuffs.speed = Math.max(a.activeBuffs.speed, 2);
              }
            }
          }
          // Accidental Pyromaniac: Abuelo walking through his own Flame Wall refreshes Self-Burn!
          if (
            !warmHearth &&
            owner.heroClass === 'vaelen' &&
            owner.respawnTimer <= 0 &&
            !owner.extracted &&
            !owner.isPlacingTile &&
            pointToFlameWallDistance(owner.x, owner.z, tg.x, tg.z, wallAngle, wallLen) <=
              halfThick + 0.35
          ) {
            refreshVaelenSelfBurnFromFlameWall(owner);
          }
        }
      } else if (tg.kind === 'briar_snare' && tg.tickTimer <= 0) {
        tg.tickTimer = 0.5;
        if (owner) this.tickBriarZone(tg, owner);
      } else if (tg.kind === 'iron_banner' && tg.tickTimer <= 0) {
        tg.tickTimer = 0.8;
        if (owner) {
          for (const pl of this.players.values()) {
            if (
              isAlly(owner, pl.state) &&
              pl.state.respawnTimer <= 0 &&
              !pl.state.extracted &&
              Math.hypot(pl.state.x - tg.x, pl.state.z - tg.z) <= tg.radius
            ) {
              pl.state.activeBuffs.damage = Math.max(pl.state.activeBuffs.damage, 1.2);
              pl.state.activeBuffs.shield = Math.max(pl.state.activeBuffs.shield, 1.2);
            }
          }
        }
      } else if (tg.kind === 'emergency_ward') {
        if (owner) {
          const elapsed = tg.maxTtl - tg.ttl;
          const inImmortalWindow = elapsed <= BEDPANIA_CONFIG.wardImmortalSec;
          if (inImmortalWindow) {
            for (const pl of this.players.values()) {
              const ally = pl.state;
              if (
                isAlly(owner, ally) &&
                ally.respawnTimer <= 0 &&
                !ally.extracted &&
                !ally.isPlacingTile &&
                Math.hypot(ally.x - tg.x, ally.z - tg.z) <= tg.radius
              ) {
                ally.wardImmortalTimer = Math.max(ally.wardImmortalTimer ?? 0, 0.25);
              }
            }
          }
          if (tg.tickTimer <= 0) {
            tg.tickTimer = BEDPANIA_CONFIG.wardTickInterval;
            const tickHeal = BEDPANIA_CONFIG.wardHealPerSec * BEDPANIA_CONFIG.wardTickInterval;
            for (const pl of this.players.values()) {
              const ally = pl.state;
              if (
                isAlly(owner, ally) &&
                ally.respawnTimer <= 0 &&
                !ally.extracted &&
                !ally.isPlacingTile &&
                Math.hypot(ally.x - tg.x, ally.z - tg.z) <= tg.radius
              ) {
                const actual = Math.round(this.applyPlayerHeal(ally, tickHeal));
                if (actual > 0) {
                  this.telemetry.recordBedpaniaAllyHeal(owner.id, this.matchElapsedSeconds, actual);
                  this.pushFloatingEvent(ally.x, ally.z, `+${actual}`, '#4ade80', 'heal');
                }
              }
            }
          }
        }
      } else if (tg.kind === 'hostile_takeover' || tg.kind === 'auditor_takeover') {
        if (owner && tg.tickTimer <= 0) {
          tg.tickTimer = BARNABY_CONFIG.takeoverTickInterval;
          const tickDmg = computeBarnabyTakeoverTickDamage(owner);
          for (const en of this.enemies.values()) {
            if (Math.hypot(en.x - tg.x, en.z - tg.z) <= tg.radius + 0.45 * en.scale) {
              this.damageEnemy(en, tickDmg, owner, false);
              en.slowTimer = Math.max(en.slowTimer, 0.8);
              en.slowed = true;
            }
          }
          for (const pl of this.players.values()) {
            const other = pl.state;
            if (!canHeroDamageHero(owner, other, this.pvpDamageEnabled)) continue;
            if (Math.hypot(other.x - tg.x, other.z - tg.z) <= tg.radius + 0.5) {
              this.damagePlayer(other, Math.round(tickDmg * 0.8), 'enemy', owner);
              other.activeBuffs.chilled = Math.max(other.activeBuffs.chilled, 0.8);
            }
          }
        }
      }

      if (tg.ttl <= 0) {
        this.telegraphs.delete(id);
      }
    }
  }

  private updatePlayerLifecycle(p: InternalPlayer, dt: number): void {
    const s = p.state;
    if (s.extracted) return;

    // INVINCIBLE FROZEN STASIS MODE while placing a tile during gameplay!
    if (s.isPlacingTile) {
      s.vx = 0;
      s.vz = 0;
      s.animState = 'idle';
      s.lastProcessedInputSeq = p.latestInputSeq;
      if (s.isBot && s.pendingDraft) {
        this.autoPlaceBotInGameDraft(p, dt);
      }
      return;
    }

    const cdrRate = 1 + (s.activeBuffs.speed > 0 ? 0.25 : 0) + computeBedpaniaHaste(s);

    s.cooldowns.lmb = Math.max(0, s.cooldowns.lmb - dt * cdrRate);
    s.cooldowns.q = Math.max(0, s.cooldowns.q - dt * cdrRate);
    s.cooldowns.w = Math.max(0, s.cooldowns.w - dt * cdrRate);
    s.cooldowns.e = Math.max(0, s.cooldowns.e - dt * cdrRate);
    s.cooldowns.r = Math.max(0, s.cooldowns.r - dt * cdrRate);

    s.activeBuffs.speed = Math.max(0, s.activeBuffs.speed - dt);
    s.activeBuffs.damage = Math.max(0, s.activeBuffs.damage - dt);
    s.activeBuffs.shield = Math.max(0, s.activeBuffs.shield - dt);
    s.activeBuffs.chilled = Math.max(0, s.activeBuffs.chilled - dt);
    s.activeBuffs.burning = Math.max(0, s.activeBuffs.burning - dt);
    s.selfChillTimer = Math.max(0, (s.selfChillTimer ?? 0) - dt);
    s.rootTimer = Math.max(0, (s.rootTimer ?? 0) - dt);
    s.hiccupVulnerableTimer = Math.max(0, (s.hiccupVulnerableTimer ?? 0) - dt);
    s.wardImmortalTimer = Math.max(0, (s.wardImmortalTimer ?? 0) - dt);
    s.grievousBurnTimer = Math.max(0, (s.grievousBurnTimer ?? 0) - dt);
    if ((s.armorShredTimer ?? 0) > 0) {
      s.armorShredTimer = Math.max(0, (s.armorShredTimer ?? 0) - dt);
      if (s.armorShredTimer <= 0) s.armorShredPct = 0;
    }
    if ((s.shieldTimer ?? 0) > 0) {
      s.shieldTimer = Math.max(0, (s.shieldTimer ?? 0) - dt);
      if (s.shieldTimer <= 0) {
        s.shieldHp = 0;
        s.shieldMaxHp = 0;
      }
    } else if ((s.shieldHp ?? 0) > 0) {
      s.shieldHp = 0;
      s.shieldMaxHp = 0;
    }
    if (s.shopCooldowns) {
      for (const key of Object.keys(s.shopCooldowns)) {
        const left = s.shopCooldowns[key] - dt;
        if (left <= 0) delete s.shopCooldowns[key];
        else s.shopCooldowns[key] = left;
      }
    }

    p.forcedResilienceTimer = Math.max(0, p.forcedResilienceTimer - dt);
    p.secondsSinceDamage += dt;
    p.animLockTimer = Math.max(0, p.animLockTimer - dt);
    s.buddyAura = s.respawnTimer <= 0 && !s.extracted && this.hasBuddyNearby(s);
    this.tickSkillTree(p, dt);

    const allPlayerStates = Array.from(this.players.values()).map((pl) => pl.state);
    s.armorStacks = PlayerPhysics.computeResilienceStacks(
      s,
      this.enemies.values(),
      allPlayerStates,
      p.forcedResilienceTimer > 0 ? 5 : 0
    );

    if (s.respawnTimer > 0) {
      s.lastProcessedInputSeq = p.latestInputSeq;
      s.respawnTimer = Math.max(0, s.respawnTimer - dt);
      const sinceDeath = (s.respawnTotal ?? s.respawnTimer) - s.respawnTimer;
      s.animState = sinceDeath < 1.0 ? 'die' : 'dead';
      s.currentKillStreak = 0;
      s.selfChillTimer = 0;
      s.shieldHp = 0;
      s.shieldMaxHp = 0;
      s.shieldTimer = 0;
      s.armorShredTimer = 0;
      s.armorShredPct = 0;
      s.grievousBurnTimer = 0;
      resetVaelenState(s, p.vaelenRuntime);
      resetBedpaniaState(s, p.bedpaniaRuntime);
      resetSneaksworthState(s);
      resetBarnabyState(s, p.barnabyRuntime);
      resetReginaldState(s, p.reginaldRuntime);
      if (s.respawnTimer <= 0) {
        const pt = MapGridAndSpineBuilder.getTeamSpawnPoint(s.team, s.slotIndex);
        s.x = pt.x;
        s.z = pt.z;
        s.hp = s.maxHp;
        s.activeBuffs.shield = 3.5;
        s.animState = 'idle';
        s.deathCause = null;
        const gotSlipstream = applySlipstreamRespawnEcho(
          s,
          this.tiles.values(),
          this.matchActPhase === 'ACT3_EXTRACTION'
        );
        this.pushFloatingEvent(
          s.x,
          s.z,
          gotSlipstream
            ? `${s.name} Reborn — Slipstream Haste!`
            : `${s.name} Reborn at ${TEAM_NAMES[s.team]} Fountain!`,
          '#38bdf8',
          'heal'
        );
      }
      return;
    }

    if (s.heroClass === 'vaelen') {
      tickVaelenHeatAndSalve(s, p.vaelenRuntime, dt, {
        applySelfBurnDamage: (pl, dmg) => {
          this.damagePlayer(pl, dmg, 'self_burn');
        },
        // Controlled Burn: the fire heals him instead
        applySelfBurnHeal: (pl, heal) => {
          pl.hp = Math.min(pl.maxHp, pl.hp + heal);
        },
        onHealTick: (pl, healed) => {
          this.telemetry.recordVaelenSalveHeal(pl.id, this.matchElapsedSeconds, healed);
          this.pushFloatingEvent(pl.x, pl.z, `+${healed}`, '#4ade80', 'heal');
        },
      });
    }

    if (s.heroClass === 'bedpania') {
      tickBedpaniaPassive(s, p.bedpaniaRuntime, allPlayerStates, dt, {
        onAuraHeal: (caster, _target, amount) => {
          this.telemetry.recordBedpaniaAllyHeal(caster.id, this.matchElapsedSeconds, amount);
        },
      });
    }

    if (s.heroClass === 'sneaksworth') {
      tickSneaksworthPassive(s, dt, {
        onBootJingle: (pl) => {
          this.narrator.onSneaksworthBoots(pl.id);
          this.telemetry.recordSneaksworthBootJingle(pl.id, this.matchElapsedSeconds);
          p.lockedAnimState = 'boot_jingle';
          p.animLockTimer = 0.45;
          this.emitSoundEvent({
            kind: 'boot_jingle',
            x: pl.x,
            z: pl.z,
            heroId: 'sneaksworth',
            playerId: pl.id,
            priority: 'med',
          });
          this.spawnVisualEffect(
            pl.id,
            'boot_jingle_ring',
            pl.x,
            pl.z,
            0,
            SNEAKSWORTH_CONFIG.jingleRevealRadius,
            '#fbbf24',
            0.5
          );
          applyWeaponizedJingle(pl, this.createCombatContext());
          this.pushFloatingEvent(
            pl.x,
            pl.z,
            '*JINGLE!* (40-lb Brass Boots Revealed!)',
            '#fbbf24',
            'status'
          );
        },
      });
      if ((s.stealthTimer ?? 0) > 0) {
        s.concealed = true;
      }
    }

    if (s.heroClass === 'barnaby') {
      tickBarnabyPassive(s, p.barnabyRuntime, dt, {
        onInternVolley: (pl, totalDamage) => {
          if (fireBarnabyInternVolley(pl, totalDamage, this.createCombatContext())) {
            this.telemetry.recordBarnabyInternDamage(pl.id, this.matchElapsedSeconds, totalDamage);
          }
        },
        onPicketDamage: (pl, totalDamage) => {
          for (const en of this.enemies.values()) {
            if (Math.hypot(en.x - pl.x, en.z - pl.z) <= BARNABY_CONFIG.scabPicketRadius) {
              this.damageEnemy(en, totalDamage, pl, false);
              this.telemetry.recordBarnabyInternDamage(pl.id, this.matchElapsedSeconds, totalDamage);
            }
          }
        },
      });
    }

    if (s.heroClass === 'reginald') {
      tickReginaldPassive(s, p.reginaldRuntime, dt, {
        onCompoundInterest: (pl, gold) => {
          this.teamGoldEarned[pl.team] += gold;
          this.pushFloatingEvent(pl.x, pl.z, `+${gold}g Interest`, '#fde047', 'loot');
        },
        onLuggageWaddle: (pl) => {
          this.narrator.onReginaldLuggage(pl.id);
          this.emitSoundEvent({
            kind: 'luggage_creak',
            x: pl.x,
            z: pl.z,
            heroId: 'reginald',
            playerId: pl.id,
            priority: 'low',
          });
        },
      });
      if ((s.hoardStacks ?? 0) >= 1 && Math.hypot(s.vx, s.vz) > 0.5) {
        this.telemetry.recordReginaldWaddle(s.id, s.hoardStacks ?? 0, dt);
      }
    }

    // Team Fountain Sanctuary Healing Aura (RF / BF)
    const teamFountainPos = MapGridAndSpineBuilder.getTeamFountainWorldPos(s.team);
    if (
      Math.hypot(s.x - teamFountainPos.x, s.z - teamFountainPos.z) <= 13.5 &&
      s.hp < s.maxHp
    ) {
      this.applyPlayerHeal(s, 16 * dt);
    }

    PlayerPhysics.applyOutOfCombatRegen(s, p.secondsSinceDamage, dt);

    if (s.isBot) {
      this.updateBotAI(p, dt);
    }

    if (p.input.interact && !p.prevInteract) {
      this.handleOpenChest(s.id);
    }
    p.prevInteract = p.input.interact;
    p.triageMarkTimer = Math.max(0, (p.triageMarkTimer ?? 0) - dt);

    const turfSpeedMult = getTurfSpeedMultiplier(s, this.tiles.values());
    const zoneSpeedMult = this.getHeroTopologyZoneSpeedMult(s, p.input.moveX, p.input.moveZ);
    const isMoving = PlayerPhysics.integrateMovement(
      s,
      p.input,
      this.enemies.values(),
      (wx, wz, r) => this.isPointWalkable(wx, wz, r),
      dt,
      turfSpeedMult,
      zoneSpeedMult
    );
    s.lastProcessedInputSeq = p.latestInputSeq;

    const curGx = Math.round(s.x / TILE_WORLD_SIZE);
    const curGz = Math.round(s.z / TILE_WORLD_SIZE);
    const curTile = this.tiles.get(this.tileKey(curGx, curGz));
    if (curTile) {
      if (p.lastTileId && p.lastTileId !== curTile.id) {
        const prevTile = this.getTileById(p.lastTileId);
        if (prevTile && this.areTilesOrthogonallyConnected(prevTile, curTile)) {
          const seamKey =
            prevTile.id < curTile.id ? `${prevTile.id}|${curTile.id}` : `${curTile.id}|${prevTile.id}`;
          if (!p.visitedSeamKeys.has(seamKey)) {
            p.visitedSeamKeys.add(seamKey);
            s.activeBuffs.speed = Math.max(s.activeBuffs.speed, 1.5);
            this.pushFloatingEvent(s.x, s.z, 'Seam Trail Surge!', '#4ade80', 'status');
          }
        }
      }
      if (p.lastTileId !== curTile.id && !s.isBot && curTile.cardId) {
        this.narrator.onTileDiscovery(s, curTile.cardId);
      }
      p.lastTileId = curTile.id;
    }

    const empoweredRef = { value: p.nextShotEmpowered };
    AbilityInputHandler.evaluateCombatInput(
      s,
      p.input,
      empoweredRef,
      this.createCombatContext()
    );
    p.nextShotEmpowered = empoweredRef.value;

    if (p.animLockTimer > 0) {
      s.animState = p.lockedAnimState;
    } else if (s.heroClass === 'bedpania' && (s.rootTimer ?? 0) > 0) {
      s.animState = 'tonic_hiccup';
    } else if (isMoving) {
      s.animState = 'run';
    } else if (
      s.heroClass === 'mirella' &&
      ((s.selfChillTimer ?? 0) > 0 || s.activeBuffs.chilled > 0)
    ) {
      s.animState = 'self_chill';
    } else {
      s.animState = 'idle';
    }
  }

  /**
   * Act 1 land grab: a spawner kill drops a Tile Scroll for the killer's team, capped per team and
   * spaced out so the map fills in before Act 2 without flooding. Anyone can pick it up (humans and bots).
   */
  private maybeDropAct1TileScroll(team: TeamId, x: number, z: number): void {
    if (this.stateMachine.getSpineGates().drawbridgeLowered) return;
    if (this.tiles.size >= MAX_MAP_TILES) return;
    if (this.act1ScrollDrops[team] >= ACT1_SCROLL_MAX_PER_TEAM) return;
    if (this.act1ScrollCooldown[team] > 0) return;
    this.act1ScrollDrops[team] += 1;
    this.act1ScrollCooldown[team] = ACT1_SCROLL_COOLDOWN_SEC;
    this.spawnLoot('tile_scroll', x, z - 0.9, 1);
    this.pushFloatingEvent(x, z, 'TILE SCROLL DROPPED!', '#fde68a', 'loot');
  }

  /** The active Waystone Chest as a bot sees it ("locked" also when another hero is channeling it). */
  private getBotWaystoneView(botId: string): { x: number; z: number; locked: boolean } | null {
    const tile = this.activeWaystoneTileId ? this.getTileById(this.activeWaystoneTileId) : null;
    if (!tile || !tile.chestActive || tile.chestOpened) return null;
    return {
      x: tile.gridX * TILE_WORLD_SIZE + tile.chestX,
      z: tile.gridZ * TILE_WORLD_SIZE + tile.chestZ,
      locked: Boolean(tile.chestLocked) || Boolean(tile.chestChannelPlayerId && tile.chestChannelPlayerId !== botId),
    };
  }

  /** Bots grow their team's map outward from its own fountain. */
  private getTeamPlacementBias(team: TeamId): { homeGridX: number; homeGridZ: number } {
    const g = MapGridAndSpineBuilder.getTeamFountainGrid(team);
    return { homeGridX: g.gridX, homeGridZ: g.gridZ };
  }

  /**
   * A bot holding a draft (from a chest or a Tile Scroll) places it after a short "thinking" pause,
   * weighing every option it was dealt. It goes through handlePlaceTile, the same checks as a human.
   */
  private autoPlaceBotInGameDraft(p: InternalPlayer, dt: number): void {
    const draft = p.state.pendingDraft;
    if (!draft) return;
    const think = (this.botDraftThinkTimers.get(p.state.id) ??
      BOT_DRAFT_THINK_MIN_SEC + Math.random() * (BOT_DRAFT_THINK_MAX_SEC - BOT_DRAFT_THINK_MIN_SEC)) - dt;
    if (think > 0) {
      this.botDraftThinkTimers.set(p.state.id, think);
      return;
    }
    this.botDraftThinkTimers.delete(p.state.id);

    const openSlots = this.computeOpenExits(p.state.team);
    const teamBias = this.getTeamPlacementBias(p.state.team);
    let best: { idx: number; decision: AiPlacementDecision } | null = null;
    draft.options.forEach((opt, idx) => {
      const card = getCardById(this.requireLockedDeckId(), opt.cardId);
      if (!card || openSlots.length === 0) return;
      const d = this.placementSystem.chooseAiWildcardPlacement(
        card,
        this.tiles,
        openSlots,
        this.deckManager.getVoteState().deckSeed + this.tiles.size * 31 + idx,
        teamBias,
        (slot, rot) =>
          !this.placementSystem.wouldSoftLockTeamNetwork(
            this.tiles,
            this.stateMachine.getSpineGates(),
            p.state.team,
            slot.gridX,
            slot.gridZ,
            card.baseExits,
            rot,
            card.biome
          )
      );
      if (d && (!best || d.totalScore > best.decision.totalScore)) best = { idx, decision: d };
    });
    const pick = best as { idx: number; decision: AiPlacementDecision } | null;
    if (pick) {
      draft.selectedIndex = pick.idx;
      draft.rotation = pick.decision.rotation;
      this.handlePlaceTile(p.state.id, {
        gridX: pick.decision.gridX,
        gridZ: pick.decision.gridZ,
        rotation: pick.decision.rotation,
      });
      if (!p.state.pendingDraft) return;
    }
    p.state.pendingDraft = null;
    p.state.isPlacingTile = false;
  }

  private createCombatContext(): CombatContext {
    // Attacking or casting from Glowcap Brush gives the hero away for a moment
    const reveal = (playerId: string): void =>
      this.revealHero(playerId, TILE_FEATURE_CONFIG.brushAttackRevealSec);
    return {
      enemies: Array.from(this.enemies.values()),
      spawners: Array.from(this.spawners.values()),
      features: this.hittableFeatureTargets,
      damageFeature: (featureId, amount, attacker) => {
        reveal(attacker.id);
        this.tileFeatureSystem.damageFeatureById(featureId, amount, attacker);
      },
      otherPlayers: Array.from(this.players.values())
        .map((pl) => pl.state)
        .filter((st) => !st.isPlacingTile),
      banners: Array.from(this.tiles.values())
        .filter(
          (t) =>
            t.owner !== 'neutral' &&
            t.bannerHp > 0 &&
            t.collapseState !== 'collapsed'
        )
        .map((t) => ({
          tileId: t.id,
          x: t.gridX * TILE_WORLD_SIZE + t.bannerX,
          z: t.gridZ * TILE_WORLD_SIZE + t.bannerZ,
          hp: t.bannerHp,
          owner: t.owner,
        })),
      objective: this.activeObjective,
      isWalkable: (wx, wz, r = 0.55) => this.isPointWalkable(wx, wz, r),
      damageEnemy: (enemy, amount, attacker, isCrit) => {
        reveal(attacker.id);
        const internal = this.enemies.get(enemy.id);
        if (internal) this.damageEnemy(internal, amount, attacker, Boolean(isCrit));
      },
      igniteEnemy: (enemyId, ownerId, durationSeconds) => {
        const internal = this.enemies.get(enemyId);
        if (internal) {
          internal.burning = true;
          internal.burnTimer = Math.max(internal.burnTimer, durationSeconds);
          internal.burnOwnerId = ownerId;
        }
      },
      onVaelenRehealStarted: (playerId, totalHeal, durationSeconds) => {
        const internal = this.players.get(playerId);
        if (internal && durationSeconds > 0) {
          internal.vaelenRuntime.rehealRatePerSec = totalHeal / durationSeconds;
          internal.vaelenRuntime.rehealAccumHeal = 0;
          internal.vaelenRuntime.rehealFloatTimer = 0;
        }
      },
      damageSpawner: (spawner, amount, attacker) => {
        reveal(attacker.id);
        const internal = this.spawners.get(spawner.id);
        if (internal) this.damageSpawner(internal, amount, attacker);
      },
      damageHero: (victim, amount, attacker) => {
        reveal(attacker.id);
        this.damagePlayer(victim, amount, 'enemy', attacker);
      },
      damageBanner: (tileId, amount, attacker) => {
        reveal(attacker.id);
        this.damageBannerByTileId(tileId, amount, attacker);
      },
      damageObjective: (amount, attacker) => {
        reveal(attacker.id);
        this.damageActiveObjective(amount, attacker);
      },
      spawnProjectile: (opts) => {
        reveal(opts.ownerId);
        const id = this.nextId('proj');
        this.projectiles.set(id, {
          id,
          ownerId: opts.ownerId,
          kind: opts.kind,
          x: opts.x,
          z: opts.z,
          vx: opts.vx,
          vz: opts.vz,
          aimAngle: opts.aimAngle,
          radius: opts.radius,
          ttl: opts.ttl,
          maxTtl: opts.ttl,
          color: opts.color,
          damage: opts.damage,
          isEnemy: false,
          aoeRadius: opts.aoeRadius || 0,
          stunDuration: opts.stunDuration || 0,
          knockback: opts.knockback || 0,
          pierceLeft: opts.pierceLeft ?? 1,
          appliesBurn: Boolean(opts.appliesBurn),
          appliesChill: Boolean(opts.appliesChill),
          bossMultiplier: opts.bossMultiplier ?? 1,
          hitIds: new Set(),
        });
      },
      spawnVisualEffect: (ownerId, kind, x, z, aimAngle, radius, color, ttl = 0.28) => {
        reveal(ownerId);
        this.spawnVisualEffect(ownerId, kind, x, z, aimAngle, radius, color, ttl);
      },
      spawnTelegraph: (opts) => {
        reveal(opts.ownerId);
        const id = this.nextId('tg');
        this.telegraphs.set(id, {
          id,
          ownerId: opts.ownerId,
          kind: opts.kind,
          x: opts.x,
          z: opts.z,
          radius: opts.radius,
          angle: opts.angle,
          length: opts.length,
          ttl: opts.ttl,
          maxTtl: opts.ttl,
          color: opts.color,
          tickTimer: opts.kind === 'flame_wall' ? 0.05 : 0.1,
          triggered: false,
          damageScale: opts.damageScale,
          crater: opts.crater,
        });
      },
      placeTemporaryObstacle: (wx, wz, kind, radius, durationMs) => {
        this.placeTemporaryObstacle(wx, wz, kind, radius, durationMs);
      },
      interruptBossChanneling: (attacker, cx, cz, radius) => {
        let interrupted = false;
        for (const [tgId, tg] of this.telegraphs.entries()) {
          if (
            tg.kind === 'boss_smash' ||
            tg.kind === 'boss_cleave' ||
            tg.kind === 'boss_seismic_ring' ||
            tg.kind === 'boss_bramble_roar' ||
            tg.kind === 'boss_cinder_lash' ||
            tg.kind === 'boss_superheated_nova' ||
            tg.kind === 'boss_frost_breath' ||
            tg.kind === 'boss_gale_buffet' ||
            tg.kind === 'tidal_edict' ||
            tg.kind === 'drowned_grasp'
          ) {
            const bossEn = this.enemies.get(tg.ownerId);
            if (bossEn && bossEn.isBoss && Math.hypot(bossEn.x - cx, bossEn.z - cz) <= radius) {
              this.telegraphs.delete(tgId);
              bossEn.channeling = false;
              this.miniboss.channeling = false;
              this.crackBossIronhide(bossEn, 'Interrupt');
              attacker.score.sabotagePlays += 2;
              this.recomputeScore(attacker);
              interrupted = true;
            }
          }
        }
        return interrupted;
      },
      pushFloatingEvent: (x, z, text, color, kind, meta) => {
        this.pushFloatingEvent(x, z, text, color, kind, meta);
      },
      emitSoundEvent: (ev) => {
        this.emitSoundEvent(ev);
      },
      setPlayerAnimLock: (playerId, anim, duration) => {
        const target = this.players.get(playerId);
        if (target) {
          target.lockedAnimState = anim;
          target.animLockTimer = Math.max(target.animLockTimer, duration);
          target.state.animState = anim;
        }
      },
      tauntEnemy: (enemyId, heroId, seconds) => {
        const en = this.enemies.get(enemyId);
        if (en && !en.isBoss) {
          en.tauntTargetId = heroId;
          en.tauntTimer = Math.max(en.tauntTimer ?? 0, seconds);
          en.provoked = true;
        }
      },
      forceResilience: (playerId, seconds) => {
        const pl = this.players.get(playerId);
        if (pl) pl.forcedResilienceTimer = Math.max(pl.forcedResilienceTimer, seconds);
      },
      onBriarSnare: (player, x, z, radius, hits) => this.onBriarSnare(player, x, z, radius, hits),
      inOwnSkillZone: (ownerId, x, z) => {
        for (const tg of this.telegraphs.values()) {
          if (tg.kind !== 'briar_snare' || tg.ownerId !== ownerId || tg.armedTrap) continue;
          if (Math.hypot(tg.x - x, tg.z - z) <= tg.radius) return true;
        }
        return false;
      },
      scheduleBlast: (opts) => {
        this.pendingBlasts.push({
          ownerId: opts.ownerId,
          x: opts.x,
          z: opts.z,
          radius: opts.radius,
          damage: opts.damage,
          timer: opts.delaySec,
          color: opts.color,
        });
      },
      healAlliesNear: (player, radius, amount, opts) => this.healAlliesNear(player, radius, amount, opts),
      applyArmorShredEnemy: (enemyId, pct, seconds) => {
        const en = this.enemies.get(enemyId);
        if (en) {
          en.armorShredTimer = Math.max(en.armorShredTimer ?? 0, seconds);
          en.armorShredPct = Math.max(en.armorShredPct ?? 0, pct);
          en.armorShredded = true;
        }
      },
      onBedpaniaHiccup: (playerId) => {
        this.narrator.onBedpaniaHiccup(playerId);
        this.telemetry.recordBedpaniaHiccup(playerId, this.matchElapsedSeconds);
      },
      onSneaksworthBackstab: (playerId, damage) => {
        this.telemetry.recordSneaksworthBackstab(playerId, this.matchElapsedSeconds, damage);
      },
      onBarnabyLaborStrike: (playerId) => {
        this.narrator.onBarnabyStrike(playerId);
        this.telemetry.recordBarnabyLaborStrike(playerId, this.matchElapsedSeconds);
      },
      onBedpaniaAllyHeal: (caster, _target, amount) => {
        this.telemetry.recordBedpaniaAllyHeal(caster.id, this.matchElapsedSeconds, amount);
      },
      onBedpaniaTriageEconomy: (caster) => {
        const internal = this.players.get(caster.id);
        if (!internal || internal.bedpaniaRuntime.triageEconomyCd > 0) return;
        internal.bedpaniaRuntime.triageEconomyCd = BEDPANIA_CONFIG.triageEconomyInternalCd;
        caster.gold += BEDPANIA_CONFIG.triageEconomyGold;
        this.teamGoldEarned[caster.team] += BEDPANIA_CONFIG.triageEconomyGold;
        const shave = BEDPANIA_CONFIG.triageEconomyCdShave;
        caster.cooldowns.q = Math.max(0, caster.cooldowns.q - shave);
        caster.cooldowns.w = Math.max(0, caster.cooldowns.w - shave);
        caster.cooldowns.e = Math.max(0, caster.cooldowns.e - shave);
        this.pushFloatingEvent(
          caster.x,
          caster.z,
          `+${BEDPANIA_CONFIG.triageEconomyGold}g Triage (−${shave}s CD)`,
          '#fde047',
          'loot'
        );
      },
    };
  }

  private updateBotAI(p: InternalPlayer, dt: number): void {
    const s = p.state;
    p.botMoveTimer -= dt;

    if (unspentSkillPoints(s) > 0) this.botSpendSkillPoints(s);

    const filteredBotCtx = this.fow.filterBotContextForTeam(
      s.team,
      {
        self: s,
        players: Array.from(this.players.values()).map((pl) => pl.state),
        tiles: this.tiles,
        enemies: this.enemies.values(),
        spawners: this.spawners.values(),
        activeObjective: this.activeObjective,
        boardingPass: {
          carrierId: this.boardingPassCarrierId,
          pos: this.boardingPassPos,
        },
        zeppelin: {
          active: this.zeppelin.arrived,
          channelingHeroId: this.zeppelinChannelHeroId,
          channelingTeam: this.zeppelinChannelTeam,
          progress: this.zeppelinChannelProgress,
          duration: this.zeppelinChannelDuration,
        },
        isAct3: this.matchActPhase === 'ACT3_EXTRACTION',
        drawbridgeLowered: this.stateMachine.getSpineGates().drawbridgeLowered,
        miniboss: this.miniboss,
        loot: this.loot.values(),
        waystone: this.getBotWaystoneView(s.id),
        zeppelinPos: { x: this.zeppelin.worldX, z: this.zeppelin.worldZ },
        pvpEnabled: this.pvpDamageEnabled,
        // Wave 4 seam S5: extra context for bot fog / ring / edge rules (Track C)
        tileSize: TILE_WORLD_SIZE,
        nowSec: this.matchElapsedSeconds,
        act3StartSec: this.stateMachine.getEffectiveAct3StartSec(),
        collapseRingStepSec: COLLAPSE_RING_STEP_SEC,
        safeCorridorTileIds: computeWardstoneSafeTileIds(this.tiles),
      },
      {
        brushRevealTimers: this.brushRevealTimers,
        spineGates: this.stateMachine.getSpineGates(),
      }
    );
    const decision = decideBotAction(filteredBotCtx);

    if (decision.wantInteract) {
      this.handleOpenChest(s.id);
    }

    if (decision.wantUpgrade) {
      this.handleBuyUpgrade(s.id, { upgradeType: decision.wantUpgrade });
    }

    const shopTimer = (this.botShopTimers.get(s.id) ?? 0) - dt;
    if (shopTimer <= 0) {
      this.botShopTick(p);
      this.botShopTimers.set(s.id, BOT_SHOP_CHECK_SEC);
    } else {
      this.botShopTimers.set(s.id, shopTimer);
    }

    if (!p.botHumanization) {
      p.botHumanization = createBotHumanizationState();
    }

    // Probe with the hero's own body size (Barney is wider than the default), or a heading can look
    // clear to the bot while its movement is actually blocked
    const botRadius = (HERO_ROSTER[s.heroClass] || HERO_ROSTER.garrik).collisionRadius || HERO_BODY_RADIUS;
    this.botController.step({
      bot: s,
      state: p.botHumanization,
      input: p.input,
      decision,
      telegraphs: this.telegraphs.values(),
      icePillars: this.getCrucibleIcePillars(),
      allies: Array.from(this.players.values(), (pl) => pl.state),
      isWalkable: (wx, wz) => this.isPointWalkable(wx, wz, botRadius),
      dt,
      botRadius,
      getTileTopology: (gx, gz) => {
        const t = this.tiles.get(this.tileKey(gx, gz));
        return t ? this.getCompiledTileTopology(t) : null;
      },
      getTopologyFeatureSets: (gx, gz) => {
        const t = this.tiles.get(this.tileKey(gx, gz));
        if (!t) return null;
        return {
          open: this.getActiveOpenTopologyFeatureIds(t),
          closed: this.getActiveClosedTopologyFeatureIds(t),
        };
      },
    });
    p.botTargetAngle = p.botHumanization.moveAngle;
    p.botMoveTimer = p.botHumanization.moveTimer;
  }

  private placeTemporaryObstacle(
    worldX: number,
    worldZ: number,
    kind: ObstacleData['kind'],
    radius: number,
    durationMs: number
  ): string | null {
    const gridX = Math.round(worldX / TILE_WORLD_SIZE);
    const gridZ = Math.round(worldZ / TILE_WORLD_SIZE);
    const tile = this.tiles.get(this.tileKey(gridX, gridZ));
    if (!tile) return null;

    const id = this.nextId(kind);
    tile.obstacles.push({
      id,
      x: worldX - gridX * TILE_WORLD_SIZE,
      z: worldZ - gridZ * TILE_WORLD_SIZE,
      radius,
      kind,
      scale: 1,
      expiresAt: Date.now() + durationMs,
    });
    return id;
  }

  private spawnVisualEffect(
    ownerId: string,
    kind: ProjectileState['kind'],
    x: number,
    z: number,
    aimAngle: number,
    radius: number,
    color: string,
    ttl = 0.26
  ): void {
    const owner = this.players.get(ownerId)?.state;
    if (owner) {
      if (owner.heroClass === 'lyra' && kind === 'caltrop_trap') {
        let targets = 0;
        for (const en of this.enemies.values()) {
          if (Math.hypot(en.x - x, en.z - z) <= radius) targets += 1;
        }
        for (const other of this.players.values()) {
          if (Math.hypot(other.state.x - x, other.state.z - z) > radius) continue;
          if (canHeroDamageHero(owner, other.state, this.pvpDamageEnabled)) targets += 1;
          // Her trap also flushes rivals out of Glowcap Brush
          if (other.state.team !== owner.team) {
            if (other.state.concealed) this.narrator.onFungalinaBrushReveal(owner.id);
            this.revealHero(other.state.id, TILE_FEATURE_CONFIG.brushLyraRevealSec);
          }
        }
        this.telemetry.recordLyraBoReveal(owner.id, this.matchElapsedSeconds, Math.max(1, targets));
      } else if (owner.heroClass === 'mirella' && kind === 'frost_nova') {
        let targets = 0;
        for (const en of this.enemies.values()) {
          if (Math.hypot(en.x - x, en.z - z) <= radius) targets += 1;
        }
        for (const other of this.players.values()) {
          if (
            canHeroDamageHero(owner, other.state, this.pvpDamageEnabled) &&
            Math.hypot(other.state.x - x, other.state.z - z) <= radius
          ) {
            targets += 1;
          }
        }
        if (targets > 0) {
          this.telemetry.recordMirellaCcInflicted(owner.id, this.matchElapsedSeconds, targets * 2.0);
        }
      }
    }
    const id = this.nextId('vfx');
    this.projectiles.set(id, {
      id,
      ownerId,
      kind,
      x,
      z,
      vx: 0,
      vz: 0,
      aimAngle,
      radius,
      ttl,
      maxTtl: ttl,
      color,
      damage: 0,
      isEnemy: false,
      aoeRadius: 0,
      stunDuration: 0,
      knockback: 0,
      pierceLeft: 0,
      appliesBurn: false,
      appliesChill: false,
      bossMultiplier: 1,
      hitIds: new Set(),
    });
  }

  private updateSpawners(dt: number): void {
    const maxEnemies = this.zeppelin.arrived
      ? SPAWNER_CONFIG.maxEnemiesZeppelin
      : SPAWNER_CONFIG.maxEnemies;
    const heroes = Array.from(this.players.values())
      .map((p) => p.state)
      .filter((h) => h.respawnTimer <= 0 && !h.extracted && !h.isPlacingTile);

    // Live mobs per spawner (for wards and the per-spawner cap)
    const liveBySpawner = new Map<string, InternalEnemy[]>();
    for (const en of this.enemies.values()) {
      if (!en.spawnerId) continue;
      const list = liveBySpawner.get(en.spawnerId) ?? [];
      list.push(en);
      liveBySpawner.set(en.spawnerId, list);
    }

    for (const sp of this.spawners.values()) {
      const tier = (sp.tier ?? 1) as DangerTier;
      const tune = TILE_TIERS[tier];
      let nearest = Infinity;
      for (const h of heroes) nearest = Math.min(nearest, Math.hypot(h.x - sp.x, h.z - sp.z));

      const own = liveBySpawner.get(sp.id) ?? [];
      sp.warded = own.some(
        (en) => Math.hypot(en.x - sp.x, en.z - sp.z) <= SPAWNER_CONFIG.wardRadius
      );

      if (!sp.awake) {
        if (nearest > SPAWNER_CONFIG.wakeRadius) continue;
        // Wake: send the garrison pack (minus whatever is still alive from an earlier wake)
        sp.awake = true;
        sp.heroAbsentSec = 0;
        sp.spawnTimer = tune.reinforceSec;
        if (!sp.garrisonSent) {
          sp.garrisonSent = true;
          this.spawnSpawnerPack(sp, false, maxEnemies, false);
        }
        continue;
      }

      // Awake: heal back up and fall asleep again once everyone has walked away
      if (nearest > SPAWNER_CONFIG.regenIdleRadius) {
        sp.heroAbsentSec = (sp.heroAbsentSec ?? 0) + dt;
        if (sp.heroAbsentSec >= SPAWNER_CONFIG.regenDelaySec) {
          sp.hp = Math.min(sp.maxHp, sp.hp + sp.maxHp * SPAWNER_CONFIG.regenPctPerSec * dt);
          if (sp.hp >= sp.maxHp) sp.halfWaveFired = false;
        }
        if (sp.heroAbsentSec >= 20) sp.awake = false;
        continue;
      }
      sp.heroAbsentSec = 0;

      // Hurt badly: call one extra full wave at once
      if (!sp.halfWaveFired && sp.hp <= sp.maxHp * 0.5) {
        sp.halfWaveFired = true;
        this.spawnSpawnerPack(sp, false, maxEnemies, true);
        this.pushFloatingEvent(sp.x, sp.z, 'REINFORCEMENTS!', '#f87171', 'status');
      }

      if (nearest > SPAWNER_CONFIG.wakeRadius) continue;
      sp.spawnTimer -= dt;
      if (sp.spawnTimer > 0) continue;
      sp.spawnTimer = tune.reinforceSec + Math.random() * 1.5;
      if (own.length >= tune.maxLiveMobs) continue;
      if ((sp.wavesSent ?? 0) >= tune.maxReinforcements) continue;
      sp.wavesSent = (sp.wavesSent ?? 0) + 1;
      this.spawnSpawnerPack(sp, true, maxEnemies, false);
    }
  }

  /** Queue a pack of mobs through portals around a spawner, respecting its live cap and the global cap. */
  private spawnSpawnerPack(
    sp: InternalSpawner,
    isReinforce: boolean,
    maxEnemies: number,
    skipElite = false
  ): void {
    const tier = (sp.tier ?? 1) as DangerTier;
    const deckId = this.deckManager.getLockedDeckId() ?? 'emerald_weald';
    const spTile = this.getTileById(sp.tileId);
    const resolution = resolveDeckPackRoles(deckId, sp.kind, tier, isReinforce);
    const members = skipElite
      ? resolution.members.filter((m) => m.role !== 'elite')
      : resolution.members;
    let live = 0;
    for (const en of this.enemies.values()) if (en.spawnerId === sp.id) live += 1;
    let pending = 0;
    for (const tg of this.telegraphs.values()) {
      if (tg.pendingSpawn?.extras?.spawnerId === sp.id && !tg.triggered) pending += 1;
    }
    const baseAngle = Math.random() * Math.PI * 2;
    const isSpecialThreeSpawnerTile = (this.initialSpawnerCountByTile.get(sp.tileId) ?? 0) >= 3;

    // Wave B Spawner #0 Specialist replacement (Emerald Weald cards):
    // Replace the lead bruiser/ranged slot on spawner #0 with the card's tier-scaled Specialist!
    const isLeadSpawner = sp.id.endsWith('_0');
    const cardSpecialist =
      !isReinforce &&
      isLeadSpawner &&
      spTile?.cardId &&
      !this.spawnedCardSpecialists.has(sp.tileId)
        ? resolveCardSpecialistSpec(spTile.cardId)
        : null;
    let specialistSlotIndex = -1;
    if (cardSpecialist && members.length > 0) {
      const wantRanged = cardSpecialist.spec.baseKind === 'goblin_archer';
      specialistSlotIndex = members.findIndex((m) =>
        wantRanged ? m.role === 'ranged' || m.role === 'ranged2' : m.role === 'bruiser' || m.role === 'melee'
      );
      if (specialistSlotIndex < 0) specialistSlotIndex = 0;
    }

    members.forEach((member, i) => {
      if (live + pending >= TILE_TIERS[tier].maxLiveMobs) return;
      if (this.enemies.size + pending >= maxEnemies) return;
      let kind = member.kind;
      let variantName = member.variantName;
      let affix: EnemyEliteAffix | undefined;
      let isTileChampion = false;
      let championTileId: string | null = null;
      let championSpec: TileChampionSpawnSpec | undefined;
      let specialistId: SpecialEnemyId | undefined;
      let specialistTitle: string | undefined;
      let specialistSpec: SpecialEnemySpec | undefined;

      // Once the zeppelin arrives, some melee reinforcements come as Toll Ogres
      if (this.zeppelin.arrived && member.role === 'melee' && Math.random() < 0.35) {
        kind = 'orc';
        variantName = getEnemyDisplayName(deckId, 'orc');
      }

      if (cardSpecialist && i === specialistSlotIndex) {
        kind = cardSpecialist.spec.baseKind;
        variantName = cardSpecialist.assignment.displayName;
        specialistId = cardSpecialist.spec.id;
        specialistTitle = cardSpecialist.assignment.title;
        specialistSpec = cardSpecialist.spec;
        this.spawnedCardSpecialists.add(sp.tileId);
      } else if (member.role === 'elite') {
        const shouldSpawnChampion =
          isSpecialThreeSpawnerTile && !this.spawnedTileChampions.has(sp.tileId);
        championSpec = resolveTileChampionSpawn(deckId, spTile, shouldSpawnChampion);
        kind = championSpec.kind;
        variantName = championSpec.variantName;
        affix = championSpec.affix;
        if (championSpec.isTileChampion) {
          isTileChampion = true;
          championTileId = sp.tileId;
          this.spawnedTileChampions.add(sp.tileId);
        }
      }

      const ang = baseAngle + (i * Math.PI * 2) / Math.max(3, members.length);
      const dist = member.role === 'elite' ? 3.6 : 2.6 + (i % 2) * 0.6;
      const sx = sp.x + Math.cos(ang) * dist;
      const sz = sp.z + Math.sin(ang) * dist;
      const ok = this.isPointWalkable(sx, sz, 0.5);
      this.queueSpawnPortal(kind, ok ? sx : sp.x, ok ? sz : sp.z, null, undefined, {
        tier,
        spawnerId: sp.id,
        deckId: member.deckId,
        variantName,
        affix,
        isTileChampion,
        championTileId,
        championSpec,
        specialistId,
        specialistTitle,
        specialistSpec,
      });
      pending += 1;
    });
  }

  /** Danger tier of whatever tile a world point sits on (Tier I off the map or on spine tiles). */
  private tierAt(x: number, z: number): DangerTier {
    const tile = this.tiles.get(
      this.tileKey(Math.round(x / TILE_WORLD_SIZE), Math.round(z / TILE_WORLD_SIZE))
    );
    return (tile?.dangerTier ?? 1) as DangerTier;
  }

  /**
   * Diegetic 1.2s glowing ground rune/portal telegraph before a mob materializes (zero mystery pop-in).
   */
  /**
   * For enemies that appear without a queued portal (chest guards, ambushes, champions, the
   * miniboss): they arrive at once but stand inert inside a portal for the same telegraph
   * time, so no spawn ever attacks the instant it exists. They can be hit while arriving.
   */
  private beginPortalArrival(en: InternalEnemy): void {
    const dur = SPAWN_AND_LEASH_CONFIG.spawnPortalTelegraphSec;
    en.spawnTimer = dur;
    en.state = 'spawning';
    const tgId = this.nextId('portal');
    this.telegraphs.set(tgId, {
      id: tgId,
      ownerId: 'spawner',
      kind: 'spawn_portal',
      x: en.x,
      z: en.z,
      radius: 1.35 * Math.max(1, en.scale),
      ttl: dur,
      maxTtl: dur,
      color: en.isBoss ? '#f97316' : '#c084fc',
      tickTimer: dur,
      triggered: false,
    });
  }

  private queueSpawnPortal(
    kind: EnemyType,
    x: number,
    z: number,
    guardChestTileId: string | null = null,
    patrolWaypoints?: Array<{ x: number; z: number }>,
    extras?: SpawnExtras
  ): void {
    const tgId = this.nextId('portal');
    const dur = SPAWN_AND_LEASH_CONFIG.spawnPortalTelegraphSec;
    this.telegraphs.set(tgId, {
      id: tgId,
      ownerId: 'spawner',
      kind: 'spawn_portal',
      x,
      z,
      radius: patrolWaypoints?.length ? 1.65 : 1.35,
      ttl: dur,
      maxTtl: dur,
      color: patrolWaypoints?.length ? '#38bdf8' : '#c084fc',
      tickTimer: dur,
      triggered: false,
      pendingSpawn: {
        kind,
        guardChestTileId,
        patrolWaypoints,
        extras,
      },
    });
  }

  private spawnEnemy(
    kind: EnemyType,
    x: number,
    z: number,
    guardChestTileId: string | null = null,
    patrolWaypoints?: Array<{ x: number; z: number }>,
    viaPortal = false,
    extras?: SpawnExtras
  ): void {
    const id = this.nextId('mob');
    const cfg = ENEMY_CONFIGS[kind] || ENEMY_CONFIGS.goblin;
    const isPatrol = Boolean(patrolWaypoints?.length);
    // Lane patrols run at Tier I through Act 2 and Tier II in Act 3; everything else takes its tile's tier
    const tier: DangerTier =
      extras?.tier ??
      (isPatrol ? (this.matchActPhase === 'ACT3_EXTRACTION' ? 2 : 1) : this.tierAt(x, z));
    const tune = TILE_TIERS[tier];
    const deckId = extras?.deckId ?? this.deckManager.getLockedDeckId() ?? 'emerald_weald';
    const champSpec = extras?.championSpec;
    const specStats = extras?.specialistSpec
      ? resolveSpecialistSpawnStats(extras.specialistSpec, cfg, tune)
      : null;
    const hpMult = champSpec ? champSpec.hpMult : 1;
    const dmgMult = champSpec ? champSpec.dmgMult : 1;
    const scaleMult = champSpec ? champSpec.scaleMult : 1;
    const hp = specStats ? specStats.hp : Math.round(cfg.hp * tune.hpMult * hpMult);
    const contactDamage = specStats
      ? specStats.contactDamage
      : Math.round(cfg.dmg * tune.dmgMult * dmgMult);
    const scale = specStats
      ? specStats.scale
      : Number((cfg.scale * tune.scaleMult * scaleMult).toFixed(2));
    const resolvedVariantName =
      extras?.variantName ?? getEnemyDisplayName(deckId, kind);

    const spawnedEnemy: InternalEnemy = {
      id,
      kind,
      role: cfg.role,
      name: isPatrol ? `Lane ${resolvedVariantName}` : resolvedVariantName,
      variantName: resolvedVariantName,
      deckId,
      ...(extras?.affix ? { affix: extras.affix } : {}),
      ...(extras?.isTileChampion ? { isTileChampion: true } : {}),
      ...(extras?.championTileId ? { championTileId: extras.championTileId } : {}),
      ...(extras?.specialistId ? { specialistId: extras.specialistId } : {}),
      ...(extras?.specialistTitle ? { specialistTitle: extras.specialistTitle } : {}),
      ...(extras?.specialistSpec
        ? {
            aggroMode: extras.specialistSpec.aggroMode,
            aggroRadiusOverride: extras.specialistSpec.aggroRadius,
            specialistCooldown: 1.0,
          }
        : {}),
      x,
      z,
      aimAngle: Math.random() * Math.PI * 2,
      hp,
      maxHp: hp,
      scale,
      state: isPatrol ? 'patrol' : 'idle',
      windupProgress: 0,
      guardChestTileId,
      isPatrol,
      patrolWaypoints,
      patrolWaypointIndex: isPatrol ? 0 : undefined,
      burning: false,
      chilled: false,
      slowed: false,
      channeling: false,
      stunTimer: 0,
      burnTimer: 0,
      burnOwnerId: null,
      chillTimer: 0,
      slowTimer: 0,
      attackCooldown: 0.85,
      moveSpeed: cfg.speed,
      contactDamage,
      windupTimer: 0,
      windupMax: 0,
      homeX: x,
      homeZ: z,
      provoked: isPatrol,
      ambientTimer: 1.5 + Math.random() * 2.5,
      tier,
      elite:
        (!extras?.specialistId && kind === 'orc') ||
        Boolean(extras?.isTileChampion) ||
        Boolean(extras?.affix),
      spawnerId: extras?.spawnerId,
      attackCdMult: tune.attackCdMult,
      threat: {},
      lastHitAt: {},
      aggroTargetId: null,
      tauntTargetId: null,
      tauntTimer: 0,
      swingCount: 0,
    };
    if (spawnedEnemy.affix) {
      applyEliteAffixEffect(spawnedEnemy.affix, null, spawnedEnemy, { trigger: 'on_spawn' });
    }
    this.enemies.set(id, spawnedEnemy);
    if (!viaPortal) {
      this.beginPortalArrival(spawnedEnemy);
    }
  }

  private updateEnemies(dt: number): void {
    this.burnTickTimer -= dt;
    const triggerBurnTick = this.burnTickTimer <= 0;
    if (triggerBurnTick) {
      this.burnTickTimer = 0.6;
    }

    // Enemies ignore invincible frozen players who are placing tiles!
    const activeTargetPlayers = Array.from(this.players.values()).filter(
      (p) => p.state.respawnTimer <= 0 && !p.state.extracted && !p.state.isPlacingTile
    );
    const activePlayerStates = activeTargetPlayers.map((p) => p.state);

    const allEnemiesSnapshot = Array.from(this.enemies.values());
    const meleeEnemies = allEnemiesSnapshot.filter(
      (e) =>
        e.role === 'melee' &&
        e.stunTimer <= 0 &&
        e.state !== 'idle' &&
        e.state !== 'spawning' &&
        e.state !== 'return'
    );
    const surroundGoals = assignMeleeSurroundGoals(meleeEnemies, activePlayerStates);

    for (const en of allEnemiesSnapshot) {
      if (!this.enemies.has(en.id)) continue;

      if (en.isBoss) {
        if ((en.ironhideCrackedTimer ?? 0) > 0) {
          en.ironhideCrackedTimer = Math.max(0, (en.ironhideCrackedTimer ?? 0) - dt);
          en.ironhideCracked = (en.ironhideCrackedTimer ?? 0) > 0;
        } else {
          en.ironhideCracked = false;
        }
        if (en.worldBossId === 'balgorath') {
          const aliveSec = Math.max(0, this.matchElapsedSeconds - (en.spawnedAtSec ?? this.matchElapsedSeconds));
          en.novaRampStacks = computeSuperheatedNova(aliveSec).stacks;
        }
        if (en.worldBossId === 'brinemantle' && (!en.spawnTimer || en.spawnTimer <= 0)) {
          en.gildedTitheTimer = (en.gildedTitheTimer ?? WORLD_BOSS_COMBAT_CONFIG.brinemantleTitheIntervalSec) - dt;
          if ((en.gildedTitheTimer ?? 0) <= 0 && activePlayerStates.length > 0) {
            en.gildedTitheTimer = WORLD_BOSS_COMBAT_CONFIG.brinemantleTitheIntervalSec;
            const crucibleCandidates = activePlayerStates.filter((pl) => Math.hypot(pl.x, pl.z) <= 28.0);
            const pool = crucibleCandidates.length > 0 ? crucibleCandidates : activePlayerStates;
            pool.sort((a, b) => b.gold - a.gold || Math.hypot(a.x - en.x, a.z - en.z) - Math.hypot(b.x - en.x, b.z - en.z));
            const target = pool[0];
            const castIdx = en.gildedTitheCasts ?? 0;
            en.gildedTitheCasts = castIdx + 1;
            const titheDmg = computeGildedTitheDamage(castIdx);
            const dur = WORLD_BOSS_COMBAT_CONFIG.brinemantleTitheWindupSec;
            const tgId = `gilded_tithe_${target.team}_${this.nextId('tg')}`;
            this.telegraphs.set(tgId, {
              id: tgId,
              ownerId: en.id,
              kind: 'gilded_tithe',
              x: target.x,
              z: target.z,
              damage: titheDmg,
              cause: this.mobCause(en),
              radius: WORLD_BOSS_COMBAT_CONFIG.brinemantleTitheRadius,
              ttl: dur,
              maxTtl: dur,
              color: '#facc15',
              tickTimer: dur,
              triggered: false,
              targetPlayerId: target.id,
              targetTeam: target.team,
            });
            this.pushFloatingEvent(
              target.x,
              target.z,
              `GILDED TITHE ON ${target.name.toUpperCase()}! (STAND TOGETHER TO SPLIT)`,
              '#facc15',
              'crit'
            );
          }
        }
        this.miniboss.hp = en.hp;
        this.miniboss.x = en.x;
        this.miniboss.z = en.z;
        this.miniboss.ironhideCracked = Boolean(en.ironhideCracked);
        this.miniboss.novaRampStacks = en.novaRampStacks ?? 0;
      }

      // Still stepping out of its arrival portal: inert until the telegraph ends
      if (en.spawnTimer && en.spawnTimer > 0) {
        en.spawnTimer = Math.max(0, en.spawnTimer - dt);
        en.windupTimer = 0;
        en.windupProgress = 0;
        if (en.spawnTimer > 0) {
          en.state = 'spawning';
          continue;
        }
        en.state = en.isPatrol ? 'patrol' : 'idle';
      }

      en.attackCooldown = Math.max(0, en.attackCooldown - dt);
      this.decayEnemyThreat(en, dt);

      if (en.burnTimer > 0) {
        en.burnTimer = Math.max(0, en.burnTimer - dt);
        en.burning = en.burnTimer > 0;
        if (triggerBurnTick && en.burnOwnerId) {
          const burner = this.players.get(en.burnOwnerId)?.state;
          if (burner) {
            this.damageEnemy(en, 8, burner, false);
            if (!this.enemies.has(en.id)) continue;
          }
        }
      } else {
        en.burning = false;
      }

      if (en.chillTimer > 0) {
        en.chillTimer = Math.max(0, en.chillTimer - dt);
        en.chilled = en.chillTimer > 0;
      } else {
        en.chilled = false;
        en.chillMult = undefined;
      }
      if (en.muskTimer) en.muskTimer = Math.max(0, en.muskTimer - dt);
      if (en.weakenTimer) en.weakenTimer = Math.max(0, en.weakenTimer - dt);
      if (en.triageMarkTimer && en.triageMarkTimer > 0) {
        en.triageMarkTimer = Math.max(0, en.triageMarkTimer - dt);
        en.triageMarked = en.triageMarkTimer > 0;
      } else {
        en.triageMarked = false;
      }
      if (en.armorShredTimer && en.armorShredTimer > 0) {
        en.armorShredTimer = Math.max(0, en.armorShredTimer - dt);
        en.armorShredded = en.armorShredTimer > 0;
        if (en.armorShredTimer <= 0) en.armorShredPct = 0;
      } else {
        en.armorShredded = false;
      }

      if (en.slowTimer > 0) {
        en.slowTimer = Math.max(0, en.slowTimer - dt);
        en.slowed = en.slowTimer > 0;
      } else {
        en.slowed = false;
      }

      if (en.stunTimer > 0) {
        const hadWindup = en.windupTimer > 0 || Boolean(en.channeling);
        en.stunTimer = Math.max(0, en.stunTimer - dt);
        en.windupTimer = 0;
        en.windupProgress = 0;
        en.pendingAttackType = undefined;
        en.pendingTargetId = null;
        en.frozen = Boolean(en.chilled && en.stunTimer > 0);
        en.state = en.stunTimer > 0 ? 'stunned' : 'chase';

        // Cleanly interrupt active windups and telegraphed boss/elite/specialist channels on stun/freeze
        if (hadWindup) {
          en.channeling = false;
          if (en.isBoss) this.miniboss.channeling = false;
          for (const [tgId, tg] of this.telegraphs.entries()) {
            if (
              tg.ownerId === en.id &&
              (Boolean(tg.specialistAttack) ||
                tg.kind === 'boss_cleave' ||
                tg.kind === 'boss_seismic_ring' ||
                tg.kind === 'boss_smash' ||
                tg.kind === 'boss_bramble_roar' ||
                tg.kind === 'boss_cinder_lash' ||
                tg.kind === 'boss_superheated_nova' ||
                tg.kind === 'boss_frost_breath' ||
                tg.kind === 'boss_gale_buffet' ||
                tg.kind === 'tidal_edict' ||
                tg.kind === 'drowned_grasp' ||
                tg.kind === 'orc_slam' ||
                tg.kind === 'shield_slam')
            ) {
              // Breaking a Shield Slam leaves the Watchman open (+20% damage taken)
              if (tg.kind === 'shield_slam' && !tg.specialistAttack) {
                en.vulnerableTimer = HEAVY_STRIKE_CONFIG.interruptVulnerableSec;
                en.vulnerable = true;
              }
              if (en.isBoss && en.worldBossId === 'grommak') {
                this.crackBossIronhide(en, 'Interrupt');
              }
              this.telegraphs.delete(tgId);
            }
          }
          this.pushFloatingEvent(en.x, en.z, 'INTERRUPTED!', '#70e5ff', 'status');
        }
        continue;
      }
      en.frozen = false;

      // Mandatory Tea Break (Shift-Change Horn): pacified Tier I/II mobs stay idle until timer expires or struck
      if (en.pacifiedTimer && en.pacifiedTimer > 0) {
        en.pacifiedTimer = Math.max(0, en.pacifiedTimer - dt);
        en.provoked = false;
        en.windupTimer = 0;
        en.windupProgress = 0;
        en.pendingAttackType = undefined;
        en.pendingTargetId = null;
        en.state = 'idle';
        continue;
      }

      // Beat 3: Boss / Tile Elite post-pattern Vulnerable Recovery Window (+20% damage taken)
      if (en.vulnerableTimer && en.vulnerableTimer > 0) {
        en.vulnerableTimer = Math.max(0, en.vulnerableTimer - dt);
        en.vulnerable = en.vulnerableTimer > 0;
        en.windupTimer = 0;
        en.windupProgress = 0;
        en.state = 'idle';
        if (en.vulnerableTimer <= 0) {
          en.vulnerable = false;
          en.bossBeat = 0;
          en.attackCooldown = Math.max(en.attackCooldown, BOSS_PATTERN_CONFIG.interBeatPauseSec);
        }
        continue;
      }
      en.vulnerable = false;

      if (activePlayerStates.length === 0) {
        en.windupTimer = 0;
        en.windupProgress = 0;
        if (!en.isPatrol) {
          en.provoked = false;
          en.state = 'idle';
        }
        continue;
      }

      // Nearest hero this mob can see, respecting Wave B safe-lane aggroMode (`toll_ring` & `brush_watcher`).
      const aggroSelection = selectAggroTarget(en, activePlayerStates, {
        tileSize: TILE_WORLD_SIZE,
        getCompiledTopology: (tx, tz) => {
          const t = this.tiles.get(this.tileKey(tx, tz));
          return t ? this.getCompiledTileTopology(t) : null;
        },
        isHeroInBrush: (hero) => {
          for (let bi = 0; bi < this.brushFeatures.length; bi++) {
            const b = this.brushFeatures[bi];
            if (Math.hypot(hero.x - b.x, hero.z - b.z) <= b.radius) return true;
          }
          return Boolean(hero.concealed);
        },
      });
      let target = aggroSelection.target ?? activePlayerStates[0];
      let bestDist = aggroSelection.dist;

      // Living Lanes: Frontier patrol waves march along connected tile seam waypoints toward Fountain (0,0)
      if (en.isPatrol && en.patrolWaypoints && en.patrolWaypoints.length > 0 && bestDist > 9.5) {
        let wpIdx = en.patrolWaypointIndex ?? 0;
        let wp = en.patrolWaypoints[wpIdx];
        while (wp && wpIdx < en.patrolWaypoints.length - 1 && Math.hypot(wp.x - en.x, wp.z - en.z) <= 2.4) {
          wpIdx += 1;
          en.patrolWaypointIndex = wpIdx;
          wp = en.patrolWaypoints[wpIdx];
        }
        if (wp) {
          const dx = wp.x - en.x;
          const dz = wp.z - en.z;
          const distWp = Math.hypot(dx, dz);
          if (distWp > 0.25) {
            const dirX = dx / distWp;
            const dirZ = dz / distWp;
            en.aimAngle = Math.atan2(dirX, dirZ);
            en.state = 'patrol';
            en.windupTimer = 0;
            en.windupProgress = 0;
            const stepDist = en.moveSpeed * 0.92 * dt;
            const nx = en.x + dirX * stepDist;
            const nz = en.z + dirZ * stepDist;
            if (this.isPointWalkable(nx, en.z, 0.45)) en.x = nx;
            if (this.isPointWalkable(en.x, nz, 0.45)) en.z = nz;
          }
        }
        continue;
      }

      // Ambient idle & explicit visible leash for non-patrol mobs & bosses (zero mystery despawning)
      if (!en.isPatrol) {
        if (en.leashing) {
          const dxHome = en.homeX - en.x;
          const dzHome = en.homeZ - en.z;
          const distHome = Math.hypot(dxHome, dzHome);
          en.windupTimer = 0;
          en.windupProgress = 0;
          en.pendingAttackType = undefined;
          en.pendingTargetId = null;
          en.channeling = false;
          if (distHome > 1.5) {
            en.state = 'return';
            const retTarget = this.resolveMobReturnWaypoint(en);
            const rdx = retTarget.x - en.x;
            const rdz = retTarget.z - en.z;
            const rdist = Math.hypot(rdx, rdz);
            const dirX = rdist > 0.01 ? rdx / rdist : dxHome / distHome;
            const dirZ = rdist > 0.01 ? rdz / rdist : dzHome / distHome;
            en.aimAngle = Math.atan2(dirX, dirZ);
            const stepDist = en.moveSpeed * SPAWN_AND_LEASH_CONFIG.leashReturnSpeedMult * dt;
            this.stepMobWithBevelSlide(en, dirX, dirZ, stepDist);
          } else {
            // Heal only once safely returned to home tile
            en.leashing = false;
            en.provoked = false;
            en.hp = en.maxHp;
            en.state = 'idle';
          }
          continue;
        }

        if (!en.provoked) {
          const aggroRadius = getAggroRadius(en);
          if (aggroSelection.canAcquire && bestDist <= aggroRadius) {
            en.provoked = true;
            en.state = 'chase';
          } else {
            const dxHome = en.homeX - en.x;
            const dzHome = en.homeZ - en.z;
            const distHome = Math.hypot(dxHome, dzHome);
            en.windupTimer = 0;
            en.windupProgress = 0;
            en.pendingAttackType = undefined;
            en.pendingTargetId = null;
            if (distHome > 1.25) {
              en.state = 'return';
              const retTarget = this.resolveMobReturnWaypoint(en);
              const rdx = retTarget.x - en.x;
              const rdz = retTarget.z - en.z;
              const rdist = Math.hypot(rdx, rdz);
              const dirX = rdist > 0.01 ? rdx / rdist : dxHome / distHome;
              const dirZ = rdist > 0.01 ? rdz / rdist : dzHome / distHome;
              en.aimAngle = Math.atan2(dirX, dirZ);
              const stepDist = en.moveSpeed * 0.85 * dt;
              this.stepMobWithBevelSlide(en, dirX, dirZ, stepDist);
            } else {
              en.state = 'idle';
              en.ambientTimer -= dt;
              if (en.ambientTimer <= 0) {
                en.ambientTimer = 2.0 + Math.random() * 2.8;
                en.aimAngle += (Math.random() - 0.5) * 1.4;
              }
            }
            continue;
          }
        } else {
          // Wave 4 seam S3: aggro / leash rules live in game/mobAggro.ts (Track E)
          const loseAggroDist = getDropAggroDistance(en);
          if (shouldLeash(en, TILE_WORLD_SIZE)) {
            en.leashing = true;
            en.provoked = false;
            en.windupTimer = 0;
            en.windupProgress = 0;
            en.pendingAttackType = undefined;
            en.pendingTargetId = null;
            en.state = 'return';
            this.pushFloatingEvent(en.x, en.z, 'LEASHING HOME', '#94a3b8', 'status');
            continue;
          } else if (bestDist > loseAggroDist) {
            en.provoked = false;
            en.windupTimer = 0;
            en.windupProgress = 0;
            en.pendingAttackType = undefined;
            en.pendingTargetId = null;
            en.state = 'return';
            continue;
          }
        }
      }

      if (bestDist === Infinity) {
        // A patrol with no waypoints left and nobody visible: hold position
        en.windupTimer = 0;
        en.windupProgress = 0;
        en.pendingAttackType = undefined;
        en.pendingTargetId = null;
        en.state = 'idle';
        continue;
      }

      // Aggro: taunts first, then the hero with the most threat (sticky), else the nearest hero
      target = this.pickThreatTarget(en, activePlayerStates, target);
      bestDist = Math.hypot(target.x - en.x, target.z - en.z);
      const cdMult = en.attackCdMult ?? 1;

      // A Watchman winding up its Shield Slam plants its feet until the slam lands
      if (en.kind === 'skeleton' && en.channeling) {
        en.state = 'attack';
        continue;
      }

      const cfg = ENEMY_CONFIGS[en.kind] || ENEMY_CONFIGS.goblin;

      // Active attack windup state (clear visual telegraph before landing)
      if (en.windupTimer > 0) {
        en.windupTimer = Math.max(0, en.windupTimer - dt);
        en.windupProgress =
          en.windupMax > 0 ? Math.min(1, 1 - en.windupTimer / en.windupMax) : 1;
        en.state = 'attack';
        const windTarget =
          (en.pendingTargetId && this.players.get(en.pendingTargetId)?.state) || target;
        en.aimAngle = Math.atan2(windTarget.x - en.x, windTarget.z - en.z);

        if (en.windupTimer <= 0) {
          en.windupProgress = 0;
          en.state = 'chase';
          if (en.pendingAttackType === 'ranged') {
            this.fireEnemyProjectile(en);
          } else if (en.pendingAttackType === 'melee') {
            const dNow = Math.hypot(windTarget.x - en.x, windTarget.z - en.z);
            if (dNow <= cfg.attackRange + 0.85) {
              this.damagePlayer(windTarget, this.mobDamage(en, en.contactDamage), 'enemy', undefined, this.mobCause(en));
              this.applyHostileCombatModifiers(
                en.deckId ?? this.deckManager.getLockedDeckId() ?? 'emerald_weald',
                en.kind,
                windTarget,
                false,
                Boolean(en.elite || en.championTileId),
                en.affix,
                en.x,
                en.z
              );
            }
          }
          en.pendingAttackType = undefined;
          en.pendingTargetId = null;
        }
        continue;
      }

      en.windupProgress = 0;
      en.state = 'chase';
      en.aimAngle = Math.atan2(target.x - en.x, target.z - en.z);

      // Data-driven Per-Deck World Boss 3-Move Rotations (Grommak, Balgorath, Skald-Vyr)
      if (en.isBoss && en.worldBossId && en.attackCooldown <= 0) {
        const beat = en.bossBeat ?? 0;
        const BC = WORLD_BOSS_COMBAT_CONFIG;

        if (en.worldBossId === 'grommak') {
          // Grommak: Ironhide Plating passive + Beat 0 Seismic Club Slam (1.4s knockback) -> Beat 1 Bramble Roar (narrow root cone) -> Vulnerable
          if (beat === 0 && bestDist <= BC.grommakClubSlamRadius + 1.0) {
            const dur = BC.grommakClubSlamWindupSec;
            en.attackCooldown = dur + BOSS_PATTERN_CONFIG.interBeatPauseSec;
            en.bossBeat = 1;
            en.channeling = true;
            this.miniboss.channeling = true;
            const tgId = this.nextId('tg');
            this.telegraphs.set(tgId, {
              id: tgId,
              ownerId: en.id,
              kind: 'boss_seismic_ring',
              x: en.x,
              z: en.z,
              damage: BC.grommakClubSlamDamage,
              cause: this.mobCause(en),
              radius: BC.grommakClubSlamRadius,
              innerRadius: 0,
              ttl: dur,
              maxTtl: dur,
              color: '#f59e0b',
              tickTimer: dur,
              triggered: false,
            });
            this.pushFloatingEvent(en.x, en.z, 'SEISMIC CLUB SLAM!', '#f59e0b', 'crit');
            continue;
          }
          if (beat === 1 && bestDist <= BC.grommakBrambleRadius) {
            const dur = BC.grommakBrambleWindupSec;
            en.attackCooldown = dur + BOSS_PATTERN_CONFIG.vulnerableDurationSec + 0.4;
            en.bossBeat = 2;
            en.channeling = true;
            this.miniboss.channeling = true;
            const tgId = this.nextId('tg');
            this.telegraphs.set(tgId, {
              id: tgId,
              ownerId: en.id,
              kind: 'boss_bramble_roar',
              x: en.x,
              z: en.z,
              damage: BC.grommakBrambleDamage,
              cause: this.mobCause(en),
              radius: BC.grommakBrambleRadius,
              arcDegrees: BC.grommakBrambleArcDeg,
              angle: en.aimAngle,
              ttl: dur,
              maxTtl: dur,
              color: '#4ade80',
              tickTimer: dur,
              triggered: false,
            });
            this.pushFloatingEvent(en.x, en.z, 'BRAMBLE ROAR — SIDESTEP!', '#4ade80', 'crit');
            continue;
          }
        } else if (en.worldBossId === 'balgorath') {
          // Balgorath: Beat 0 Molten Fissure (persistent lava cracks) -> Beat 1 Cinder-Lash Pull (farthest hero) -> Beat 2 Superheated Nova (escalating every 30s)
          if (beat === 0 && bestDist <= 14.0) {
            const dur = BC.balgorathFissureWindupSec;
            en.attackCooldown = dur + 1.1;
            en.bossBeat = 1;
            en.channeling = true;
            this.miniboss.channeling = true;

            // Cap live fissures at 3 so the Crucible remains navigable
            const existingFissures = Array.from(this.telegraphs.values()).filter(
              (t) => t.kind === 'boss_molten_fissure'
            );
            if (existingFissures.length >= 3) {
              this.telegraphs.delete(existingFissures[0].id);
            }

            const totalTtl = dur + BC.balgorathFissureDurationSec;
            const cx = en.x + Math.sin(en.aimAngle) * 4.5;
            const cz = en.z + Math.cos(en.aimAngle) * 4.5;
            const tgId = this.nextId('tg');
            this.telegraphs.set(tgId, {
              id: tgId,
              ownerId: en.id,
              kind: 'boss_molten_fissure',
              x: cx,
              z: cz,
              damage: BC.balgorathFissureTickDamage,
              cause: this.mobCause(en),
              radius: BC.balgorathFissureHalfWidth,
              length: BC.balgorathFissureLength,
              angle: en.aimAngle,
              ttl: totalTtl,
              maxTtl: totalTtl,
              color: '#ea580c',
              tickTimer: 0.1,
              triggered: false,
            });
            this.pushFloatingEvent(en.x, en.z, 'MOLTEN FISSURE!', '#f97316', 'crit');
            continue;
          }
          if (beat === 1 && bestDist <= BC.balgorathLashRange) {
            // Aim Cinder-Lash Pull at the farthest living hero in range
            let farthest = target;
            let farthestDist = bestDist;
            for (const cand of activePlayerStates) {
              const d = Math.hypot(cand.x - en.x, cand.z - en.z);
              if (d <= BC.balgorathLashRange && d > farthestDist) {
                farthest = cand;
                farthestDist = d;
              }
            }
            const lashAngle = Math.atan2(farthest.x - en.x, farthest.z - en.z);
            const dur = BC.balgorathLashWindupSec;
            en.aimAngle = lashAngle;
            en.attackCooldown = dur + 0.9;
            en.bossBeat = 2;
            en.channeling = true;
            this.miniboss.channeling = true;
            const halfLen = BC.balgorathLashRange * 0.5;
            const tgId = this.nextId('tg');
            this.telegraphs.set(tgId, {
              id: tgId,
              ownerId: en.id,
              kind: 'boss_cinder_lash',
              x: en.x + Math.sin(lashAngle) * halfLen,
              z: en.z + Math.cos(lashAngle) * halfLen,
              damage: BC.balgorathLashDamage,
              cause: this.mobCause(en),
              radius: BC.balgorathLashHalfWidth,
              length: BC.balgorathLashRange,
              angle: lashAngle,
              ttl: dur,
              maxTtl: dur,
              color: '#fb923c',
              tickTimer: dur,
              triggered: false,
            });
            this.pushFloatingEvent(en.x, en.z, 'CINDER-LASH PULL!', '#fb923c', 'crit');
            continue;
          }
          if (beat === 2 && bestDist <= BC.balgorathNovaRadius + 1.5) {
            const aliveSec = Math.max(0, this.matchElapsedSeconds - (en.spawnedAtSec ?? this.matchElapsedSeconds));
            const nova = computeSuperheatedNova(aliveSec);
            en.novaRampStacks = nova.stacks;
            this.miniboss.novaRampStacks = nova.stacks;
            const dur = BC.balgorathNovaWindupSec;
            en.attackCooldown = dur + BOSS_PATTERN_CONFIG.vulnerableDurationSec + 0.45;
            en.bossBeat = 0;
            en.channeling = true;
            this.miniboss.channeling = true;
            const tgId = this.nextId('tg');
            this.telegraphs.set(tgId, {
              id: tgId,
              ownerId: en.id,
              kind: 'boss_superheated_nova',
              x: en.x,
              z: en.z,
              damage: nova.damage,
              cause: this.mobCause(en),
              radius: BC.balgorathNovaRadius,
              ttl: dur,
              maxTtl: dur,
              color: '#dc2626',
              tickTimer: dur,
              triggered: false,
            });
            this.pushFloatingEvent(
              en.x,
              en.z,
              nova.stacks > 0 ? `SUPERHEATED NOVA (x${nova.stacks + 1})!` : 'SUPERHEATED NOVA!',
              '#ef4444',
              'crit'
            );
            continue;
          }
        } else if (en.worldBossId === 'skald_vyr') {
          // Skald-Vyr: Beat 0 Glacial Spire Drop (2-3 Ice Pillars) -> Beat 1 Absolute Zero Breath (1.6s cone, blocked behind pillars) -> Beat 2 Gale Wing-Buffet (knockback)
          if (beat === 0 && bestDist <= 15.0) {
            const dur = BC.skaldPillarWindupSec;
            en.attackCooldown = dur + 0.9;
            en.bossBeat = 1;
            en.channeling = true;
            this.miniboss.channeling = true;
            const pillarCount = 2 + (Math.floor(this.matchElapsedSeconds) % 2); // 2-3 destructible Ice Pillars
            for (let i = 0; i < pillarCount; i++) {
              const ang = en.aimAngle + ((i - (pillarCount - 1) / 2) * 0.95);
              const px = en.x + Math.sin(ang) * 5.6;
              const pz = en.z + Math.cos(ang) * 5.6;
              const tgId = this.nextId('tg');
              this.telegraphs.set(tgId, {
                id: tgId,
                ownerId: en.id,
                kind: 'boss_glacial_spire',
                x: px,
                z: pz,
                damage: BC.skaldPillarDropDamage,
                cause: this.mobCause(en),
                radius: 2.3,
                ttl: dur,
                maxTtl: dur,
                color: '#7dd3fc',
                tickTimer: dur,
                triggered: false,
              });
            }
            this.pushFloatingEvent(en.x, en.z, 'GLACIAL SPIRE DROP!', '#7dd3fc', 'crit');
            continue;
          }
          if (beat === 1 && bestDist <= BC.skaldBreathRadius) {
            const dur = BC.skaldBreathWindupSec;
            en.attackCooldown = dur + 1.0;
            en.bossBeat = 2;
            en.channeling = true;
            this.miniboss.channeling = true;
            const tgId = this.nextId('tg');
            this.telegraphs.set(tgId, {
              id: tgId,
              ownerId: en.id,
              kind: 'boss_frost_breath',
              x: en.x,
              z: en.z,
              damage: BC.skaldBreathDamage,
              cause: this.mobCause(en),
              radius: BC.skaldBreathRadius,
              arcDegrees: BC.skaldBreathArcDeg,
              angle: en.aimAngle,
              ttl: dur,
              maxTtl: dur,
              color: '#38bdf8',
              tickTimer: dur,
              triggered: false,
            });
            this.pushFloatingEvent(
              en.x,
              en.z,
              'ABSOLUTE ZERO BREATH — TAKE COVER BEHIND ICE PILLARS!',
              '#38bdf8',
              'crit'
            );
            continue;
          }
          if (beat === 2 && bestDist <= BC.skaldGaleRadius + 1.5) {
            const dur = BC.skaldGaleWindupSec;
            en.attackCooldown = dur + BOSS_PATTERN_CONFIG.vulnerableDurationSec + 0.45;
            en.bossBeat = 0;
            en.channeling = true;
            this.miniboss.channeling = true;
            const tgId = this.nextId('tg');
            this.telegraphs.set(tgId, {
              id: tgId,
              ownerId: en.id,
              kind: 'boss_gale_buffet',
              x: en.x,
              z: en.z,
              damage: BC.skaldGaleDamage,
              cause: this.mobCause(en),
              radius: BC.skaldGaleRadius,
              ttl: dur,
              maxTtl: dur,
              color: '#67e8f9',
              tickTimer: dur,
              triggered: false,
            });
            this.pushFloatingEvent(en.x, en.z, 'GALE WING-BUFFET!', '#67e8f9', 'crit');
            continue;
          }
        } else if (en.worldBossId === 'brinemantle') {
          if (beat === 0 && bestDist <= BC.brinemantleTidalLength * 0.65) {
            const dur = BC.brinemantleTidalWindupSec;
            en.attackCooldown = dur + BOSS_PATTERN_CONFIG.interBeatPauseSec;
            en.bossBeat = 1;
            en.channeling = true;
            this.miniboss.channeling = true;
            const halfLen = BC.brinemantleTidalLength * 0.5;
            const ox = en.x + Math.sin(en.aimAngle) * (halfLen * 0.5);
            const oz = en.z + Math.cos(en.aimAngle) * (halfLen * 0.5);
            const tgId = this.nextId('tg');
            this.telegraphs.set(tgId, {
              id: tgId,
              ownerId: en.id,
              kind: 'tidal_edict',
              x: ox,
              z: oz,
              damage: BC.brinemantleTidalDamage,
              cause: this.mobCause(en),
              radius: BC.brinemantleTidalHalfWidth,
              length: BC.brinemantleTidalLength,
              angle: en.aimAngle,
              ttl: dur,
              maxTtl: dur,
              color: '#2dd4bf',
              tickTimer: dur,
              triggered: false,
            });
            this.pushFloatingEvent(en.x, en.z, 'TIDAL EDICT!', '#2dd4bf', 'crit');
            continue;
          }
          if (beat === 1 && bestDist <= 28.0) {
            const inCrucible = activePlayerStates
              .filter((pl) => Math.hypot(pl.x, pl.z) <= 28.0)
              .sort((a, b) => Math.hypot(b.x - en.x, b.z - en.z) - Math.hypot(a.x - en.x, a.z - en.z))
              .slice(0, 2);
            const targets = inCrucible.length > 0 ? inCrucible : [target];
            const dur = BC.brinemantleGraspWindupSec;
            en.attackCooldown = dur + BOSS_PATTERN_CONFIG.vulnerableDurationSec + 0.5;
            en.bossBeat = 0;
            en.channeling = true;
            this.miniboss.channeling = true;
            for (const graspTarget of targets) {
              const tgId = this.nextId('tg');
              this.telegraphs.set(tgId, {
                id: tgId,
                ownerId: en.id,
                kind: 'drowned_grasp',
                x: graspTarget.x,
                z: graspTarget.z,
                damage: BC.brinemantleGraspDamage,
                cause: this.mobCause(en),
                radius: BC.brinemantleGraspRadius,
                ttl: dur,
                maxTtl: dur,
                color: '#14b8a6',
                tickTimer: dur,
                triggered: false,
              });
            }
            this.pushFloatingEvent(en.x, en.z, 'GRASP OF THE DROWNED COURT!', '#14b8a6', 'crit');
            continue;
          }
        }
      }

      // Wave B Core Card Specialist signature telegraph AI (toll_keeper, vault_bailiff, gamekeeper, safety_sapper, traffic_warden)
      if (en.specialistId && !en.isBoss) {
        if (en.channeling) {
          en.state = 'attack';
          continue;
        }
        if (stepSpecialistBehavior(en, target, bestDist, dt, this.createSpecialistAIHost())) {
          continue;
        }
      }

      // Strategic 3-Beat Telegraph Loop for Legacy Miniboss & Tile Elites (Orcs / Champions):
      // Beat 0: Sweeping Cleave (1.1s orange cone) -> Beat 1: Seismic Ring (1.3s ring w/ inner safe pocket) -> Beat 2: 2.0s Vulnerable Window
      if (((en.isBoss && !en.worldBossId) || (en.kind === 'orc' && !en.specialistId)) && en.attackCooldown <= 0) {
        const beat = en.bossBeat ?? 0;
        const cleaveRange = en.isBoss ? 6.6 : 4.2;
        const ringRange = en.isBoss ? 7.2 : 4.8;

        if (beat === 0 && bestDist <= cleaveRange) {
          const dur = BOSS_PATTERN_CONFIG.cleaveWindupSec;
          en.attackCooldown = dur + BOSS_PATTERN_CONFIG.interBeatPauseSec;
          en.bossBeat = 1;
          en.channeling = true;
          if (en.isBoss) this.miniboss.channeling = true;
          const tgId = this.nextId('tg');
          this.telegraphs.set(tgId, {
            id: tgId,
            ownerId: en.id,
            kind: 'boss_cleave',
            x: en.x,
            z: en.z,
            damage: en.isBoss
              ? BOSS_PATTERN_CONFIG.cleaveDamage
              : TILE_TIERS[(en.tier ?? 1) as DangerTier].eliteCleaveDamage,
            cause: this.mobCause(en),
            radius: en.isBoss
              ? BOSS_PATTERN_CONFIG.cleaveRadius
              : BOSS_PATTERN_CONFIG.eliteCleaveRadius,
            arcDegrees: BOSS_PATTERN_CONFIG.cleaveArcDegrees,
            angle: en.aimAngle,
            ttl: dur,
            maxTtl: dur,
            color: '#f97316',
            tickTimer: dur,
            triggered: false,
          });
          this.pushFloatingEvent(
            en.x,
            en.z,
            en.isBoss ? 'SWEEPING CLEAVE!' : 'BRUTE CLEAVE!',
            '#fb923c',
            'crit'
          );
          continue;
        }

        if (beat === 1 && bestDist <= ringRange) {
          const dur = BOSS_PATTERN_CONFIG.seismicWindupSec;
          en.attackCooldown = dur + BOSS_PATTERN_CONFIG.vulnerableDurationSec + 0.35;
          en.bossBeat = 2;
          en.channeling = true;
          if (en.isBoss) this.miniboss.channeling = true;
          const tgId = this.nextId('tg');
          this.telegraphs.set(tgId, {
            id: tgId,
            ownerId: en.id,
            kind: 'boss_seismic_ring',
            x: en.x,
            z: en.z,
            damage: en.isBoss
              ? BOSS_PATTERN_CONFIG.seismicDamage
              : TILE_TIERS[(en.tier ?? 1) as DangerTier].eliteSeismicDamage,
            cause: this.mobCause(en),
            radius: en.isBoss
              ? BOSS_PATTERN_CONFIG.seismicOuterRadius
              : BOSS_PATTERN_CONFIG.eliteSeismicOuterRadius,
            innerRadius: en.isBoss
              ? BOSS_PATTERN_CONFIG.seismicInnerSafeRadius
              : BOSS_PATTERN_CONFIG.eliteSeismicInnerSafeRadius,
            ttl: dur,
            maxTtl: dur,
            color: '#ef4444',
            tickTimer: dur,
            triggered: false,
          });
          this.pushFloatingEvent(
            en.x,
            en.z,
            en.isBoss ? 'SEISMIC RING — STEP INSIDE OR DASH!' : 'SHOCKWAVE RING!',
            '#f87171',
            'crit'
          );
          continue;
        }
      }

      const [sepX, sepZ] = computeSeparationForce(en, allEnemiesSnapshot);
      let speedMult = 1.0;
      speedMult *= getMobChillSpeedMult(en);
      if ((en.muskTimer ?? 0) > 0) speedMult *= 0.7;
      if (en.slowed) speedMult *= 0.85;

      if (en.role === 'ranged') {
        const move = computeRangedMovement(en, target, sepX, sepZ);
        if (move.dirX !== 0 || move.dirZ !== 0) {
          const moveScale = move.inSweetSpot ? 0.55 : 0.95;
          const vx = move.dirX * en.moveSpeed * speedMult * moveScale;
          const vz = move.dirZ * en.moveSpeed * speedMult * moveScale;
          const nx = en.x + vx * dt;
          const nz = en.z + vz * dt;
          if (this.isPointWalkable(nx, en.z, 0.45)) en.x = nx;
          if (this.isPointWalkable(en.x, nz, 0.45)) en.z = nz;
        }

        if (bestDist <= cfg.maxRange && bestDist >= 2.2 && en.attackCooldown <= 0) {
          const enTier = (en.tier ?? 1) as DangerTier;
          const tune = TILE_TIERS[enTier];
          const H = HEAVY_STRIKE_CONFIG;
          const deckId = en.deckId ?? this.deckManager.getLockedDeckId() ?? 'emerald_weald';
          const deckMod = getDeckCombatModifier(deckId);
          if (en.kind === 'cultist' && Math.random() < (tune.heavyStrikes ? H.hexChance : 0.32)) {
            // Acolyte telegraphed ground Hex Circle (bigger and nastier from Tier II + deck bonus)
            const dur = tune.heavyStrikes ? H.hexWindupSec : 1.05;
            en.attackCooldown = cfg.attackCd * cdMult + 0.4;
            const tgId = this.nextId('tg');
            this.telegraphs.set(tgId, {
              id: tgId,
              ownerId: en.id,
              kind: 'enemy_hex',
              x: target.x,
              z: target.z,
              radius: (tune.heavyStrikes ? H.hexRadius : 2.4) + deckMod.hexEffect.radiusBonus,
              ttl: dur,
              maxTtl: dur,
              color: '#c084fc',
              tickTimer: dur,
              triggered: false,
              damage: Math.round(this.mobDamage(en, en.contactDamage) * (tune.heavyStrikes ? H.hexDamageMult : 1)),
              cause: this.mobCause(en),
              sourceKind: en.kind,
              sourceDeckId: deckId,
              sourceElite: Boolean(en.elite || en.championTileId),
              sourceAffix: en.affix,
              sourceX: en.x,
              sourceZ: en.z,
            });
          } else if (
            en.kind === 'goblin_archer' &&
            (tune.firePots || enTier >= deckMod.firePotMinTier) &&
            Math.random() < H.firePotChance
          ) {
            // Goblin Sapper lobbed Fire Pot
            en.attackCooldown = cfg.attackCd * cdMult + 0.4;
            const tgId = this.nextId('tg');
            this.telegraphs.set(tgId, {
              id: tgId,
              ownerId: en.id,
              kind: 'fire_pot',
              x: target.x,
              z: target.z,
              radius: H.firePotRadius,
              ttl: H.firePotWindupSec,
              maxTtl: H.firePotWindupSec,
              color: '#fb923c',
              tickTimer: H.firePotWindupSec,
              triggered: false,
              damage: Math.round(this.mobDamage(en, en.contactDamage) * H.firePotDamageMult),
              cause: this.mobCause(en),
              sourceKind: en.kind,
              sourceDeckId: deckId,
              sourceElite: Boolean(en.elite || en.championTileId),
              sourceAffix: en.affix,
              sourceX: en.x,
              sourceZ: en.z,
            });
          } else {
            en.attackCooldown = cfg.attackCd * cdMult;
            en.windupMax = COMBAT_PACING.mobRangedWindupSec;
            en.windupTimer = COMBAT_PACING.mobRangedWindupSec;
            en.pendingAttackType = 'ranged';
            en.pendingTargetId = target.id;
            en.state = 'attack';
          }
        }
      } else {
        // Melee coordinated pack surround movement + separation
        const rawGoal = surroundGoals.get(en.id);
        const goal = rawGoal && rawGoal.targetPlayerId === target.id ? rawGoal : undefined;
        const goalX = goal ? goal.goalX : target.x;
        const goalZ = goal ? goal.goalZ : target.z;
        const dxGoal = goalX - en.x;
        const dzGoal = goalZ - en.z;
        const distGoal = Math.hypot(dxGoal, dzGoal);

        if (bestDist > cfg.attackRange) {
          let moveDirX = distGoal > 0.05 ? dxGoal / distGoal : Math.sin(en.aimAngle);
          let moveDirZ = distGoal > 0.05 ? dzGoal / distGoal : Math.cos(en.aimAngle);
          moveDirX += sepX * 0.72;
          moveDirZ += sepZ * 0.72;
          const norm = Math.hypot(moveDirX, moveDirZ) || 1;
          const vx = (moveDirX / norm) * en.moveSpeed * speedMult;
          const vz = (moveDirZ / norm) * en.moveSpeed * speedMult;
          const nx = en.x + vx * dt;
          const nz = en.z + vz * dt;
          if (this.isPointWalkable(nx, en.z, 0.45)) en.x = nx;
          if (this.isPointWalkable(en.x, nz, 0.45)) en.z = nz;
        } else if (en.attackCooldown <= 0) {
          en.swingCount = (en.swingCount ?? 0) + 1;
          const tune = TILE_TIERS[(en.tier ?? 1) as DangerTier];
          const H = HEAVY_STRIKE_CONFIG;
          if (
            en.kind === 'skeleton' &&
            tune.heavyStrikes &&
            // 2nd swing, then every 3rd (5th, 8th...), so it shows up before the Watchman dies
            en.swingCount % H.shieldSlamEvery === 2
          ) {
            // Skeleton Watchman Shield Slam: a big telegraphed cone. Stun, freeze or root it to break it.
            en.attackCooldown = cfg.attackCd * cdMult + H.shieldSlamWindupSec;
            en.channeling = true;
            en.state = 'attack';
            const tgId = this.nextId('tg');
            this.telegraphs.set(tgId, {
              id: tgId,
              ownerId: en.id,
              kind: 'shield_slam',
              x: en.x,
              z: en.z,
              radius: H.shieldSlamRadius,
              arcDegrees: H.shieldSlamArcDegrees,
              angle: en.aimAngle,
              ttl: H.shieldSlamWindupSec,
              maxTtl: H.shieldSlamWindupSec,
              color: '#facc15',
              tickTimer: H.shieldSlamWindupSec,
              triggered: false,
              damage: Math.round(this.mobDamage(en, en.contactDamage) * H.shieldSlamDamageMult),
              cause: this.mobCause(en),
            });
            this.pushFloatingEvent(en.x, en.z, 'SHIELD SLAM!', '#facc15', 'crit');
            continue;
          }
          en.attackCooldown = cfg.attackCd * cdMult;
          en.windupMax = COMBAT_PACING.mobMeleeWindupSec;
          en.windupTimer = COMBAT_PACING.mobMeleeWindupSec;
          en.pendingAttackType = 'melee';
          en.pendingTargetId = target.id;
          en.state = 'attack';
        } else if (Math.hypot(sepX, sepZ) > 0.2) {
          // Even while waiting on cooldown in melee, gently respect personal space
          const sNorm = Math.hypot(sepX, sepZ);
          const nx = en.x + (sepX / sNorm) * en.moveSpeed * 0.35 * dt;
          const nz = en.z + (sepZ / sNorm) * en.moveSpeed * 0.35 * dt;
          if (this.isPointWalkable(nx, en.z, 0.45)) en.x = nx;
          if (this.isPointWalkable(en.x, nz, 0.45)) en.z = nz;
        }
      }
    }

    // Final pairwise separation pass so melee & ranged mobs never stack on top of each other
    const remainingEnemies = Array.from(this.enemies.values());
    resolveEnemyOverlapPass(remainingEnemies, (wx, wz, r) => this.isPointWalkable(wx, wz, r));
  }

  private fireEnemyProjectile(en: InternalEnemy): void {
    const projId = this.nextId('eproj');
    const isGoblinArcher = en.kind === 'goblin_archer';
    const isSkeletonArcher = en.kind === 'skeleton_archer';
    const speed = isSkeletonArcher ? 15.5 : isGoblinArcher ? 14.0 : 12.0;
    const kind = isGoblinArcher
      ? 'enemy_arrow'
      : isSkeletonArcher
        ? 'bone_bolt'
        : 'cult_bolt';
    const color = isGoblinArcher ? '#f87171' : isSkeletonArcher ? '#67e8f9' : '#d946ef';

    this.emitSoundEvent({
      kind: 'enemy_ranged',
      x: en.x,
      z: en.z,
    });

    this.projectiles.set(projId, {
      id: projId,
      ownerId: en.id,
      kind,
      x: en.x + Math.sin(en.aimAngle) * 0.55,
      z: en.z + Math.cos(en.aimAngle) * 0.55,
      vx: Math.sin(en.aimAngle) * speed,
      vz: Math.cos(en.aimAngle) * speed,
      aimAngle: en.aimAngle,
      radius: 0.35,
      ttl: 1.5,
      maxTtl: 1.5,
      color,
      damage: this.mobDamage(en, en.contactDamage),
      cause: this.mobCause(en),
      isEnemy: true,
      aoeRadius: 0,
      stunDuration: 0,
      knockback: 0,
      pierceLeft: 1,
      appliesBurn: false,
      appliesChill: false,
      bossMultiplier: 1,
      hitIds: new Set(),
      sourceKind: en.kind,
      sourceDeckId: en.deckId ?? this.deckManager.getLockedDeckId() ?? 'emerald_weald',
      sourceElite: Boolean(en.elite || en.championTileId),
      sourceAffix: en.affix,
    });
  }

  private updateProjectiles(dt: number): void {
    for (const [id, proj] of this.projectiles.entries()) {
      proj.ttl -= dt;
      if (proj.ttl <= 0) {
        this.projectiles.delete(id);
        continue;
      }

      if (proj.kind === 'turret_bolt' && proj.homingTargetId) {
        if (!this.stepTurretBolt(proj, dt)) this.projectiles.delete(id);
        continue;
      }

      if (proj.vx === 0 && proj.vz === 0) continue;

      const prevX = proj.x;
      const prevZ = proj.z;
      proj.x += proj.vx * dt;
      proj.z += proj.vz * dt;

      // Hero shots hit tile set-pieces first: most of them stand on a solid obstacle, which would
      // otherwise swallow the shot in the walkable check just below
      if (!proj.isEnemy && this.hittableFeatures.length > 0) {
        let consumedByFeature = false;
        for (const f of this.hittableFeatures) {
          if (!this.isFeatureHittable(f.state) || proj.hitIds.has(f.state.id)) continue;
          if (Math.hypot(f.state.x - proj.x, f.state.z - proj.z) > f.hitRadius + proj.radius) continue;
          const shooter = this.players.get(proj.ownerId)?.state;
          if (!shooter) break;
          proj.hitIds.add(f.state.id);
          if (proj.aoeRadius > 0) {
            this.detonateProjectileAoE(proj);
            consumedByFeature = true;
          } else {
            this.damageFeature(f, proj.damage, shooter);
            proj.pierceLeft -= 1;
            consumedByFeature = proj.pierceLeft <= 0;
          }
          if (consumedByFeature) break;
        }
        if (consumedByFeature) {
          this.projectiles.delete(id);
          continue;
        }
      }

      // Skald-Vyr's destructible Glacial Spire Ice Pillars block projectiles AND take damage until shattered
      if (this.damageIcePillarAt(proj.x, proj.z, proj.radius + 0.2, proj.damage)) {
        if (proj.aoeRadius > 0) {
          this.detonateProjectileAoE(proj);
        }
        this.projectiles.delete(id);
        continue;
      }

      // Banner Turret bolts fire from mounted height y = 2.8u and clear interior MASK.PROJ cloister walls (Critic #4).
      if (proj.kind !== 'turret_bolt' && this.isProjectileBlocked(proj.x, proj.z, 0.2)) {
        if (proj.aoeRadius > 0) {
          this.detonateProjectileAoE(proj);
        }
        this.projectiles.delete(id);
        continue;
      }

      if (proj.isEnemy) {
        for (const p of this.players.values()) {
          if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
          if (proj.targetTeam && p.state.team !== proj.targetTeam) continue;
          if (Math.hypot(p.state.x - proj.x, p.state.z - proj.z) <= proj.radius + 0.55) {
            if (proj.kind === 'turret_bolt') {
              p.state.activeBuffs.chilled = Math.max(p.state.activeBuffs.chilled, 1.2);
            }
            this.damagePlayer(p.state, proj.damage, 'enemy', undefined, proj.cause);
            if (proj.kind !== 'turret_bolt') {
              this.applyHostileCombatModifiers(
                proj.sourceDeckId ?? this.deckManager.getLockedDeckId() ?? 'emerald_weald',
                proj.sourceKind ?? 'goblin_archer',
                p.state,
                false,
                proj.sourceElite,
                proj.sourceAffix,
                proj.x,
                proj.z
              );
            }
            this.projectiles.delete(id);
            break;
          }
        }
      } else {
        const attacker = this.players.get(proj.ownerId)?.state;
        if (!attacker) continue;

        let consumed = false;
        const segDx = proj.x - prevX;
        const segDz = proj.z - prevZ;
        const segLenSq = segDx * segDx + segDz * segDz;
        const distToSegment = (tx: number, tz: number): number => {
          if (segLenSq <= 1e-6) return Math.hypot(tx - proj.x, tz - proj.z);
          const t = Math.max(0, Math.min(1, ((tx - prevX) * segDx + (tz - prevZ) * segDz) / segLenSq));
          return Math.hypot(tx - (prevX + segDx * t), tz - (prevZ + segDz * t));
        };

        for (const en of this.enemies.values()) {
          if (proj.hitIds.has(en.id) || en.leashing) continue;
          const hitR = proj.radius + 0.55 * en.scale;
          if (distToSegment(en.x, en.z) <= hitR) {
            proj.hitIds.add(en.id);
            const wasFrozen = this.isEnemyFrozen(en);
            const wasChilled = Boolean(en.chilled);
            if (proj.appliesBurn) {
              en.burnTimer = Math.max(en.burnTimer, vaelenBurnDuration(attacker, 4.5));
              en.burning = true;
              en.burnOwnerId = attacker.id;
            }
            if (proj.appliesChill) {
              this.chillEnemy(en, attacker, 3.8);
              if (attacker.heroClass === 'mirella') {
                this.telemetry.recordMirellaCcInflicted(attacker.id, this.matchElapsedSeconds, 1.8);
              }
            }
            if (proj.kind === 'leech_bolt') {
              en.triageMarkTimer = Math.max(en.triageMarkTimer ?? 0, BEDPANIA_CONFIG.triageMarkSec);
              en.triageMarkBonus = Math.max(
                en.triageMarkBonus ?? 0,
                BEDPANIA_CONFIG.triageMarkBaseBonus + skillMod(attacker, 'triageMarkBonus')
              );
              en.triageMarked = true;
            }
            if (proj.stunDuration > 0) {
              en.state = 'stunned';
              en.stunTimer = Math.max(en.stunTimer, proj.stunDuration);
            }

            if (proj.aoeRadius > 0) {
              this.detonateProjectileAoE(proj, wasChilled);
              consumed = true;
              break;
            } else {
              let mult = en.isBoss || en.kind === 'orc' ? proj.bossMultiplier : 1.0;
              // Downwind: +15% on targets more than 8 m away
              if (
                hasSkill(attacker, 'lyra_B4k') &&
                Math.hypot(en.x - attacker.x, en.z - attacker.z) > 8
              ) {
                mult *= 1.15;
              }
              // Shatter: a piercing shard breaks a frozen target for x2.5
              const shatter = proj.kind === 'ice_shard' && wasFrozen && hasSkill(attacker, 'mirella_B2k');
              if (shatter) {
                mult *= 2.5;
                en.stunTimer = 0;
                this.pushFloatingEvent(en.x, en.z, 'SHATTER!', '#e0f2fe', 'crit');
              }
              const critChance = 0.15 + skillMod(attacker, 'critChance');
              const isCrit = proj.kind === 'hunters_mark' || Math.random() < critChance;
              const hitDmg = Math.round(proj.damage * mult * (isCrit ? 1.5 : 1.0));
              const hitX = en.x;
              const hitZ = en.z;
              this.damageEnemy(en, hitDmg, attacker, isCrit);
              if (shatter && hasSkill(attacker, 'mirella_B2k')) {
                for (const splashEn of Array.from(this.enemies.values())) {
                  if (splashEn.id === en.id) continue;
                  if (Math.hypot(splashEn.x - hitX, splashEn.z - hitZ) <= 2.5) {
                    this.damageEnemy(splashEn, Math.round(hitDmg * 0.5), attacker, false);
                  }
                }
              }
              if (proj.kind === 'ice_shard' && !proj.noSplit) {
                const shards = buildIcicleSplinterProjectiles(proj, attacker, wasChilled);
                for (const sProj of shards) {
                  const sid = this.nextId('proj');
                  this.projectiles.set(sid, {
                    id: sid,
                    ownerId: attacker.id,
                    kind: sProj.kind,
                    x: sProj.x,
                    z: sProj.z,
                    vx: sProj.vx,
                    vz: sProj.vz,
                    aimAngle: sProj.aimAngle,
                    radius: sProj.radius,
                    ttl: sProj.ttl,
                    maxTtl: sProj.ttl,
                    color: sProj.color,
                    damage: sProj.damage,
                    isEnemy: false,
                    aoeRadius: sProj.aoeRadius,
                    stunDuration: 0,
                    knockback: 0,
                    pierceLeft: sProj.pierceLeft,
                    appliesBurn: false,
                    appliesChill: sProj.appliesChill,
                    bossMultiplier: 1.0,
                    noSplit: sProj.noSplit,
                    hitIds: new Set([en.id]),
                  });
                }
              }
              if (proj.kind === 'hunters_mark') this.onHuntersMarkHit(proj, attacker, hitX, hitZ);
              proj.pierceLeft -= 1;
              if (proj.pierceLeft <= 0) {
                consumed = true;
                break;
              }
            }
          }
        }

        if (!consumed) {
          for (const sp of this.spawners.values()) {
            if (proj.hitIds.has(sp.id)) continue;
            if (Math.hypot(sp.x - proj.x, sp.z - proj.z) <= proj.radius + 1.2) {
              proj.hitIds.add(sp.id);
              if (proj.aoeRadius > 0) {
                this.detonateProjectileAoE(proj);
                consumed = true;
                break;
              } else {
                this.damageSpawner(sp, proj.damage, attacker);
                proj.pierceLeft -= 1;
                if (proj.pierceLeft <= 0) {
                  consumed = true;
                  break;
                }
              }
            }
          }
        }

        if (!consumed) {
          for (const p of this.players.values()) {
            if (proj.hitIds.has(p.state.id)) continue;
            if (!canHeroDamageHero(attacker, p.state, this.pvpDamageEnabled)) continue;
            if (distToSegment(p.state.x, p.state.z) <= proj.radius + 0.65) {
              proj.hitIds.add(p.state.id);
              if (proj.aoeRadius > 0) {
                this.detonateProjectileAoE(proj);
                consumed = true;
                break;
              } else {
                if (proj.appliesChill) {
                  p.state.activeBuffs.chilled = Math.max(p.state.activeBuffs.chilled, 1.8);
                  if (attacker.heroClass === 'mirella') {
                    this.telemetry.recordMirellaCcInflicted(attacker.id, this.matchElapsedSeconds, 1.8);
                  }
                }
                if (proj.kind === 'leech_bolt') {
                  p.triageMarkTimer = Math.max(p.triageMarkTimer ?? 0, BEDPANIA_CONFIG.triageMarkSec);
                  p.triageMarkBonus = Math.max(
                    p.triageMarkBonus ?? 0,
                    BEDPANIA_CONFIG.triageMarkBaseBonus + skillMod(attacker, 'triageMarkBonus')
                  );
                }
                const critChance = 0.15 + skillMod(attacker, 'critChance');
                const isCrit = proj.kind === 'hunters_mark' || Math.random() < critChance;
                const downwindMult = getLyraDownwindDamageMult(attacker, p.state.x, p.state.z);
                const hitDmg = Math.round(proj.damage * downwindMult * (isCrit ? 1.35 : 1.0));
                this.damagePlayer(p.state, hitDmg, 'enemy', attacker);
                proj.pierceLeft -= 1;
                if (proj.pierceLeft <= 0) {
                  consumed = true;
                  break;
                }
              }
            }
          }
        }

        if (!consumed) {
          for (const tile of this.tiles.values()) {
            if (
              tile.owner === 'neutral' ||
              tile.owner === attacker.team ||
              tile.bannerHp <= 0 ||
              tile.collapseState === 'collapsed'
            ) {
              continue;
            }
            const bannerKey = `banner_${tile.id}`;
            if (proj.hitIds.has(bannerKey)) continue;
            const bx = tile.gridX * TILE_WORLD_SIZE + tile.bannerX;
            const bz = tile.gridZ * TILE_WORLD_SIZE + tile.bannerZ;
            if (Math.hypot(bx - proj.x, bz - proj.z) <= proj.radius + 1.25) {
              proj.hitIds.add(bannerKey);
              if (proj.aoeRadius > 0) {
                this.detonateProjectileAoE(proj);
                consumed = true;
                break;
              } else {
                this.damageBannerByTileId(tile.id, proj.damage, attacker);
                proj.pierceLeft -= 1;
                if (proj.pierceLeft <= 0) {
                  consumed = true;
                  break;
                }
              }
            }
          }
        }

        if (
          !consumed &&
          this.activeObjective &&
          this.activeObjective.status === 'active' &&
          this.activeObjective.hp > 0 &&
          !proj.hitIds.has(this.activeObjective.id) &&
          Math.hypot(this.activeObjective.x - proj.x, this.activeObjective.z - proj.z) <=
            proj.radius + 1.4
        ) {
          proj.hitIds.add(this.activeObjective.id);
          if (proj.aoeRadius > 0) {
            this.detonateProjectileAoE(proj);
            consumed = true;
          } else {
            this.damageActiveObjective(proj.damage, attacker);
            proj.pierceLeft -= 1;
            if (proj.pierceLeft <= 0) {
              consumed = true;
            }
          }
        }

        if (consumed) {
          this.projectiles.delete(id);
        }
      }
    }
  }

  private detonateProjectileAoE(proj: InternalProjectile, hitChilled = false): void {
    const attacker = this.players.get(proj.ownerId)?.state;
    if (!attacker) return;

    // Brrr-gitta Shatter: a frozen enemy in the blast breaks for x2.5 damage in a 2.5 m burst
    const shatteredIds = new Set<string>();
    if (proj.kind === 'ice_shard' && hasSkill(attacker, 'mirella_B2k')) {
      const frozen = Array.from(this.enemies.values()).find(
        (en) => this.isEnemyFrozen(en) && Math.hypot(en.x - proj.x, en.z - proj.z) <= proj.aoeRadius + 0.5
      );
      if (frozen) {
        frozen.stunTimer = 0;
        const fx = frozen.x;
        const fz = frozen.z;
        this.spawnVisualEffect(attacker.id, 'frost_nova', fx, fz, 0, 2.5, '#e0f2fe', 0.35);
        this.pushFloatingEvent(fx, fz, 'SHATTER!', '#e0f2fe', 'crit');
        for (const en of Array.from(this.enemies.values())) {
          if (Math.hypot(en.x - fx, en.z - fz) <= 2.5) {
            shatteredIds.add(en.id);
            this.damageEnemy(en, Math.round(proj.damage * 2.5), attacker, true);
          }
        }
      }
    }
    // Icicle Splinter: hitting a chilled enemy splits the shard in two
    if (proj.kind === 'ice_shard' && !proj.noSplit && hitChilled && hasSkill(attacker, 'mirella_B1b')) {
      for (const off of [-0.6, 0.6]) {
        const ang = proj.aimAngle + off;
        const id = this.nextId('proj');
        this.projectiles.set(id, {
          ...proj,
          id,
          x: proj.x + Math.sin(ang) * 0.6,
          z: proj.z + Math.cos(ang) * 0.6,
          vx: Math.sin(ang) * 18,
          vz: Math.cos(ang) * 18,
          aimAngle: ang,
          radius: 0.3,
          ttl: 0.45,
          maxTtl: 0.45,
          damage: Math.round(proj.damage * 0.5),
          aoeRadius: 0,
          pierceLeft: 1,
          noSplit: true,
          hitIds: new Set(proj.hitIds),
        });
      }
    }

    this.spawnVisualEffect(
      proj.ownerId,
      proj.appliesChill ? 'frost_nova' : 'cinder_nova',
      proj.x,
      proj.z,
      0,
      proj.aoeRadius,
      proj.color
    );

    for (const en of this.enemies.values()) {
      if (shatteredIds.has(en.id)) continue;
      if (Math.hypot(en.x - proj.x, en.z - proj.z) <= proj.aoeRadius + 0.5) {
        if (proj.appliesBurn) {
          en.burnTimer = Math.max(en.burnTimer, vaelenBurnDuration(attacker, 4.5));
          en.burning = true;
          en.burnOwnerId = attacker.id;
        }
        if (proj.appliesChill) {
          this.chillEnemy(en, attacker, 3.8);
        }
        this.damageEnemy(en, proj.damage, attacker);
      }
    }
    for (const sp of this.spawners.values()) {
      if (Math.hypot(sp.x - proj.x, sp.z - proj.z) <= proj.aoeRadius + 0.8) {
        this.damageSpawner(sp, proj.damage, attacker);
      }
    }
    for (const f of this.hittableFeatures) {
      if (Math.hypot(f.state.x - proj.x, f.state.z - proj.z) <= proj.aoeRadius + f.hitRadius) {
        this.damageFeature(f, proj.damage, attacker);
      }
    }
    for (const p of this.players.values()) {
      if (!canHeroDamageHero(attacker, p.state, this.pvpDamageEnabled)) continue;
      if (Math.hypot(p.state.x - proj.x, p.state.z - proj.z) <= proj.aoeRadius + 0.65) {
        if (proj.appliesChill) {
          p.state.activeBuffs.chilled = Math.max(p.state.activeBuffs.chilled, 1.8);
        }
        this.damagePlayer(p.state, Math.round(proj.damage * 0.85), 'enemy', attacker);
      }
    }
    for (const tile of this.tiles.values()) {
      if (
        tile.owner !== 'neutral' &&
        tile.owner !== attacker.team &&
        tile.bannerHp > 0 &&
        tile.collapseState !== 'collapsed'
      ) {
        const bx = tile.gridX * TILE_WORLD_SIZE + tile.bannerX;
        const bz = tile.gridZ * TILE_WORLD_SIZE + tile.bannerZ;
        if (Math.hypot(bx - proj.x, bz - proj.z) <= proj.aoeRadius + 1.0) {
          this.damageBannerByTileId(tile.id, proj.damage, attacker);
        }
      }
    }
    if (
      this.activeObjective &&
      this.activeObjective.status === 'active' &&
      this.activeObjective.hp > 0 &&
      Math.hypot(this.activeObjective.x - proj.x, this.activeObjective.z - proj.z) <=
        proj.aoeRadius + 1.2
    ) {
      this.damageActiveObjective(proj.damage, attacker);
    }
  }

  private damageEnemy(
    enemy: InternalEnemy,
    rawAmount: number,
    attacker: PlayerState,
    isCrit = false
  ): void {
    // Mobs visibly leashing home are immune until they arrive at their home tile
    if (enemy.leashing) return;

    let mult = 1.0;
    if (enemy.vulnerable) mult *= COMBAT_PACING.vulnerableDamageMult;
    if (enemy.burning) mult += VAELEN_CONFIG.ignitedDamageBonus;
    // Skill trees: Kindling, Cold Blooded, Brittle (team-wide), musk clouds (anyone)
    if (enemy.burning) mult += skillMod(attacker, 'burningDamagePct');
    if (enemy.chilled) mult += skillMod(attacker, 'chilledDamagePct');
    if (this.isEnemyFrozen(enemy) && this.teamHasSkill(attacker.team, 'mirella_A5a')) mult += 0.2;
    if ((enemy.muskTimer ?? 0) > 0) mult += 0.15;
    if ((enemy.triageMarkTimer ?? 0) > 0) {
      mult += enemy.triageMarkBonus ?? BEDPANIA_CONFIG.triageMarkBaseBonus;
    }
    if ((enemy.armorShredTimer ?? 0) > 0) {
      mult += enemy.armorShredPct ?? 0;
    }
    if (enemy.isBoss) {
      // Per-Deck World Boss armor plating (Grommak +25% base armor, cracked to -15% for 4s)
      const armorMult = computeBossArmorMultiplier(enemy.worldBossId, Boolean(enemy.ironhideCracked));
      mult *= armorMult;

      const echoMult = getBossBaneDamageMultiplier(this.tiles.values(), attacker.team);
      if (echoMult > 1.0) {
        mult += echoMult - 1.0;
      } else {
        const attGx = Math.round(attacker.x / TILE_WORLD_SIZE);
        const attGz = Math.round(attacker.z / TILE_WORLD_SIZE);
        const attTile = this.tiles.get(this.tileKey(attGx, attGz));
        if (
          attTile?.lateGameAwakened &&
          tileHasEchoCapability(attTile, (c) => (c.bossDamageMult ?? 0) > 1 || (c.bossFireShredPct ?? 0) > 0)
        ) {
          mult += 0.25;
        }
      }
      // Magma-Siphon Forge bonus fire-shred burns & weakens Balgorath/World Boss defenses
      if (teamHasBossFireShred(this.tiles.values(), attacker.team)) {
        enemy.burning = true;
        enemy.burnTimer = Math.max(enemy.burnTimer, 3.0);
        enemy.burnOwnerId = attacker.id;
      }
    }

    if (enemy.affix) {
      const armorRes = applyEliteAffixEffect(enemy.affix, attacker, enemy, {
        trigger: 'on_hit_taken',
        damageDealt: 0,
      });
      mult *= armorRes.armorMitigationMult;
    }

    const amount = Math.round(rawAmount * mult);
    enemy.hp -= amount;
    if (enemy.affix) {
      applyEliteAffixEffect(enemy.affix, attacker, enemy, {
        trigger: 'on_hit_taken',
        damageDealt: amount,
        reflectDamage: (hero, reflectedDmg) => {
          this.damagePlayer(hero, reflectedDmg, 'enemy', undefined, this.mobCause(enemy));
        },
        pushFloatingText: (x, z, text, color) => {
          this.pushFloatingEvent(x, z, text, color, 'status');
        },
      });
    }
    this.telemetry.recordHeroDamageDealt(
      attacker,
      this.matchElapsedSeconds,
      enemy.isBoss ? 'miniboss' : 'enemy',
      amount
    );

    // Barney lifesteal: No Pain below half HP, Berserk Slam while Berserk
    if (attacker.heroClass === 'garrik' && attacker.respawnTimer <= 0) {
      let ls = skillTimer(attacker, 'berserk') > 0 ? 0.2 : 0;
      if (attacker.hp < attacker.maxHp * 0.5) ls += skillMod(attacker, 'lifestealLowHp');
      if (ls > 0) attacker.hp = Math.min(attacker.maxHp, attacker.hp + amount * ls);
    }

    // Aggro bookkeeping: threat for targeting, last-hit time for duo-kill credit
    enemy.threat = enemy.threat ?? {};
    enemy.lastHitAt = enemy.lastHitAt ?? {};
    const threatMult = THREAT_CONFIG.heroThreatMult[attacker.heroClass] ?? 1;
    enemy.threat[attacker.id] = (enemy.threat[attacker.id] ?? 0) + amount * threatMult;
    enemy.lastHitAt[attacker.id] = this.matchElapsedSeconds;

    // Striking a pacified mob immediately ends its Tea Break!
    if (enemy.pacifiedTimer && enemy.pacifiedTimer > 0) {
      enemy.pacifiedTimer = 0;
    }

    // Provoke damaged enemy and alert nearby camp allies within 10.5 units
    if (!enemy.provoked) {
      enemy.provoked = true;
      if (enemy.state === 'idle' || enemy.state === 'return') {
        enemy.state = 'chase';
      }
    }
    for (const ally of this.enemies.values()) {
      if (ally.id === enemy.id || ally.provoked || (ally.pacifiedTimer ?? 0) > 0) continue;
      if (Math.hypot(ally.x - enemy.x, ally.z - enemy.z) <= 10.5) {
        ally.provoked = true;
        if (ally.state === 'idle' || ally.state === 'return') {
          ally.state = 'chase';
        }
      }
    }

    if (enemy.isBoss) {
      attacker.score.minibossDamage += amount;
      this.stateMachine.recordBtBossDamage(attacker.team, amount);
      this.recomputeScore(attacker);
    }

    this.pushFloatingEvent(
      enemy.x,
      enemy.z,
      isCrit ? `${amount}!` : `-${amount}`,
      isCrit ? '#fde047' : '#fef3c7',
      isCrit ? 'crit' : 'enemy_hit',
      { targetId: enemy.id, sourceId: attacker.id, amount, isCritical: isCrit }
    );
    this.emitSoundEvent({
      kind: isCrit ? 'hit_crit' : 'hit_enemy',
      x: enemy.x,
      z: enemy.z,
      playerId: attacker.id,
    });

    if (enemy.hp <= 0) {
      const wasBurning = enemy.burning;
      const ex = enemy.x;
      const ez = enemy.z;
      this.enemies.delete(enemy.id);
      this.recordEnemyDeath(enemy);
      if (enemy.affix) {
        applyEliteAffixEffect(enemy.affix, attacker, enemy, {
          trigger: 'on_death',
          grantBonusGold: (hero, gold) => {
            hero.gold += gold;
            this.teamGoldEarned[hero.team] += gold;
          },
          aoeEmberBurst: (bx, bz, radius, dmg) => {
            this.spawnVisualEffect(enemy.id, 'cinder_nova', bx, bz, 0, radius, '#f97316', 0.4);
            for (const p of this.players.values()) {
              if (p.state.respawnTimer > 0 || p.state.extracted || p.state.isPlacingTile) continue;
              if (Math.hypot(p.state.x - bx, p.state.z - bz) <= radius) {
                p.state.activeBuffs.burning = Math.max(p.state.activeBuffs.burning, 2.0);
                this.damagePlayer(p.state, dmg, 'enemy', undefined, this.mobCause(enemy));
              }
            }
          },
          pushFloatingText: (x, z, text, color) => {
            this.pushFloatingEvent(x, z, text, color, 'status');
          },
        });
      }

      this.emitSoundEvent({
        kind: 'enemy_death',
        x: ex,
        z: ez,
        playerId: attacker.id,
        text: enemy.isBoss ? 'boss' : undefined,
      });

      attacker.score.mobKills += 1;
      attacker.currentKillStreak += 1;
      if (attacker.currentKillStreak > attacker.score.killStreakBest) {
        attacker.score.killStreakBest = attacker.currentKillStreak;
      }

      if (attacker.heroClass === 'lyra') {
        // Windrunner's Stride (Light Feet doubles it)
        attacker.activeBuffs.speed = Math.max(
          attacker.activeBuffs.speed,
          3.5 + skillMod(attacker, 'strideSec')
        );
      }

      if (wasBurning) {
        const exp = getVaelenDeathExplosionParams(attacker);
        this.spawnVisualEffect(attacker.id, 'cinder_nova', ex, ez, 0, exp.radius, '#fb923c', 0.36);
        const nearbyEnemies = Array.from(this.enemies.values()).filter(
          (otherEn) => Math.hypot(otherEn.x - ex, otherEn.z - ez) <= exp.radius
        );
        const chain = hasSkill(attacker, 'vaelen_A2k');
        for (const otherEn of nearbyEnemies) {
          // Chain Reaction: the blast sets everything it hits on fire, so deaths keep popping
          if (chain) {
            otherEn.burning = true;
            otherEn.burnTimer = Math.max(otherEn.burnTimer, vaelenBurnDuration(attacker, 4.5));
            otherEn.burnOwnerId = attacker.id;
          }
          this.damageEnemy(otherEn, exp.damage, attacker, false);
        }
      }

      if (enemy.isBoss) {
        this.miniboss.defeated = true;
        this.miniboss.hp = 0;
        this.telemetry.recordEvent(
          this.matchElapsedSeconds,
          'MINIBOSS_KILLED',
          attacker.id,
          attacker.team,
          undefined,
          { bossName: enemy.name }
        );
        attacker.score.minibossKillBonus += 650;
        this.teamBonusScore[attacker.team] += 150;
        this.grantXp(attacker, 180);
        this.giveCardToPlayer(attacker);
        triggerSneaksworthLungeTakedown(attacker);
        if (triggerSneaksworthEncore(attacker)) {
          this.pushFloatingEvent(
            attacker.x,
            attacker.z,
            'ENCORE! Q RESET + STEALTH',
            '#c084fc',
            'status'
          );
        }

        for (let i = 0; i < 3; i++) {
          const ang = (i * Math.PI * 2) / 3;
          this.spawnLoot(
            'power_damage',
            ex + Math.cos(ang) * 2.0,
            ez + Math.sin(ang) * 2.0,
            35
          );
        }

        // Drop the Captain's Boarding Pass on the ground where the World Boss fell!
        this.boardingPassCarrierId = null;
        this.boardingPassPos = { x: ex, y: 0.6, z: ez };

        // Boss = Extraction Lock: Call Sky-Zeppelin directly over (0,0) and start 20s Boarding Window
        this.callZeppelinToCrucible(attacker.team, enemy.name);
        this.narrator.onBossKill(enemy.worldBossId ?? this.activeBossId);

        // Anti-Third-Party Boss Incentive: grant majority/slayer team shield burst + 50% cooldown reset!
        const advantageTeam = this.stateMachine.resolveBossAdvantageTeam(attacker.team);
        this.stateMachine.applyBossAdvantageBuff(
          advantageTeam,
          Array.from(this.players.values()).map((pl) => pl.state)
        );
        this.pushFloatingEvent(
          ex,
          ez,
          `${TEAM_NAMES[advantageTeam].toUpperCase()} BOSS ADVANTAGE: SHIELD + CD SURGE!`,
          TEAM_COLORS[advantageTeam],
          'level'
        );

        this.pushFloatingEvent(ex, ez, 'CAPTAIN’S BOARDING PASS DROPPED!', '#fde047', 'level');
        this.setBanner(
          `${attacker.name} Slew ${enemy.name}! — SKY-ZEPPELIN OVER (0,0)!`,
          '20s King-of-the-Hill Boarding Window! 3.5s fast-channel for Slayer/Pass team vs. 6.5s contest!',
          'gold'
        );
      } else {
        // Direct shared XP and gold by tier (no orbs or gold piles)
        const tune = TILE_TIERS[(enemy.tier ?? 1) as DangerTier];
        const isElite = Boolean(enemy.elite || enemy.championTileId);
        const killXp = tune.mobXp + (isElite ? tune.eliteXp : 0);
        let killGold = tune.mobGold + (isElite ? tune.eliteGold : 0);
        this.awardSharedFarm(attacker, ex, ez, killXp, killGold, enemy.lastHitAt, false, enemy.id);
        triggerSneaksworthLungeTakedown(attacker);
        if (isElite && triggerSneaksworthEncore(attacker)) {
          this.pushFloatingEvent(
            attacker.x,
            attacker.z,
            'ENCORE! Q RESET + STEALTH',
            '#c084fc',
            'status'
          );
        }
        const roll = Math.random();
        if (roll < 0.15) {
          this.spawnLoot('health_food', ex - 0.3, ez - 0.4, 24);
        } else if (roll < 0.27) {
          const buffs: LootType[] = ['power_speed', 'power_damage', 'power_shield'];
          const buff = buffs[Math.floor(Math.random() * buffs.length)];
          this.spawnLoot(buff, ex, ez + 0.4, 12);
        }
        if (enemy.kind === 'orc') {
          this.giveCardToPlayer(attacker);
        }
        if (enemy.championTileId) {
          const bonusGold = 80;
          const bonusPts = 200;
          attacker.gold += bonusGold;
          attacker.bankedScore += bonusPts;
          this.grantXp(attacker, 120);
          this.pushFloatingEvent(
            ex,
            ez,
            `CHAMPION SLAIN! +${bonusGold}g / +${bonusPts} pts`,
            '#fde047',
            'level'
          );
        }
      }

      this.recomputeScore(attacker);
    }
  }

  private damageSpawner(spawner: InternalSpawner, baseAmount: number, attacker: PlayerState): void {
    // Spawner Roaster and friends
    const rawAmount = Math.round(baseAmount * (1 + skillMod(attacker, 'structurePct')));
    // Warded: its own mobs standing close shield it. Kill or pull the pack first.
    const amount = spawner.warded
      ? Math.max(1, Math.round(rawAmount * SPAWNER_CONFIG.wardDamageMult))
      : rawAmount;
    if (spawner.warded && Math.random() < 0.25) {
      this.pushFloatingEvent(spawner.x, spawner.z + 0.8, 'WARDED!', '#a78bfa', 'status');
    }
    spawner.hp -= amount;
    this.telemetry.recordHeroDamageDealt(
      attacker,
      this.matchElapsedSeconds,
      'spawner_banner',
      amount
    );
    this.pushFloatingEvent(spawner.x, spawner.z, `-${amount}`, '#fdba74', 'enemy_hit', {
      targetId: spawner.id,
      sourceId: attacker.id,
      amount,
    });
    this.emitSoundEvent({
      kind: 'hit_enemy',
      x: spawner.x,
      z: spawner.z,
      playerId: attacker.id,
    });

    if (spawner.hp <= 0) {
      this.spawners.delete(spawner.id);
      attacker.score.spawnerKills += 1;
      const spTune = TILE_TIERS[(spawner.tier ?? 1) as DangerTier];
      // Spawner kills pay every nearby teammate in full
      this.awardSharedFarm(
        attacker,
        spawner.x,
        spawner.z,
        spTune.spawnerXp,
        spTune.spawnerGold,
        undefined,
        true,
        spawner.id
      );
      this.giveCardToPlayer(attacker);

      this.spawnLoot('health_food', spawner.x, spawner.z + 0.7, 24);
      this.maybeDropAct1TileScroll(attacker.team, spawner.x, spawner.z);

      this.emitSoundEvent({
        kind: 'spawner_destroy',
        x: spawner.x,
        z: spawner.z,
        playerId: attacker.id,
      });

      // Destroying spawners accelerates the next Guarded Waystone Chest manifestation (-12s)
      if (!this.activeWaystoneTileId && this.tiles.size < MAX_MAP_TILES) {
        this.nextWaystoneSeconds = Math.max(0, this.nextWaystoneSeconds - 12);
        this.pushFloatingEvent(
          spawner.x,
          spawner.z + 0.6,
          '-12s Waystone Recharge!',
          '#38bdf8',
          'status'
        );
      }

      // Check if this spawner was an Abyssal Fog Anchor on its tile!
      for (const tile of this.tiles.values()) {
        if (tile.id !== spawner.tileId) continue;
        if (tile.fogAnchorSpawnerIds && tile.fogAnchorSpawnerIds.includes(spawner.id)) {
          tile.fogAnchorSpawnerIds = tile.fogAnchorSpawnerIds.filter((id) => id !== spawner.id);
          if (tile.fogState === 'corrupted' && tile.fogAnchorSpawnerIds.length === 0) {
            tile.corrupted = false;
            tile.fogState = 'none';
            this.fogClearedUntil.set(tile.id, this.matchElapsedSeconds + 120);
            const bonusGold = 65;
            attacker.gold += bonusGold;
            attacker.bankedScore += 150;
            this.grantXp(attacker, 60);
            this.pushFloatingEvent(
              spawner.x,
              spawner.z,
              `ABYSSAL FOG BANISHED! +${bonusGold}g`,
              '#c084fc',
              'level'
            );
            this.setBanner(
              'ABYSSAL FOG BANISHED!',
              `${attacker.name} shattered the Fog Anchor on ${tile.name}! (+${bonusGold}g & +60 XP)`,
              'emerald'
            );
            this.emitSoundEvent({
              kind: 'fog_cleared',
              x: spawner.x,
              z: spawner.z,
              heroId: attacker.heroClass,
              playerId: attacker.id,
              voiceCategory: 'fog_cleared',
              priority: 'high',
            });
          }
        }
      }

      this.pushFloatingEvent(
        spawner.x,
        spawner.z,
        `${spawner.name} Destroyed! +180 Farming Score`,
        '#fde047',
        'status'
      );

      // Territory claiming & special 3-spawner Vault/Gauntlet completion bonuses
      const spawnerTile = this.getTileById(spawner.tileId);
      if (spawnerTile) {
        const remainingOnTile = Array.from(this.spawners.values()).some(
          (sp) => sp.tileId === spawnerTile.id
        );
        if (
          !remainingOnTile &&
          (this.initialSpawnerCountByTile.get(spawnerTile.id) ?? 0) >= 3 &&
          !this.completedSpecialTiles.has(spawnerTile.id)
        ) {
          this.completedSpecialTiles.add(spawnerTile.id);
          const cx = spawnerTile.gridX * TILE_WORLD_SIZE;
          const cz = spawnerTile.gridZ * TILE_WORLD_SIZE;
          if (spawnerTile.exits.length === 1) {
            // 1-Exit Vault Coffer completion bonus
            attacker.gold += 100;
            attacker.bankedScore += 150;
            this.teamGoldEarned[attacker.team] += 100;
            this.teamBonusScore[attacker.team] += 150;
            this.grantXp(attacker, 45);
            this.pushFloatingEvent(cx, cz, 'VAULT COFFER UNLOCKED! +100g +45 XP', '#fde047', 'level');
          } else {
            // 3-Spawner Gauntlet Proving Surge (+45 XP + 3s CD shave)
            for (const pl of this.players.values()) {
              const ally = pl.state;
              if (ally.team !== attacker.team || ally.respawnTimer > 0 || ally.extracted) continue;
              if (
                ally.id !== attacker.id &&
                Math.hypot(ally.x - cx, ally.z - cz) > FARM_SHARE_CONFIG.radius
              ) {
                continue;
              }
              this.grantXp(ally, 45);
              ally.cooldowns.q = Math.max(0, ally.cooldowns.q - 3);
              ally.cooldowns.w = Math.max(0, ally.cooldowns.w - 3);
              ally.cooldowns.e = Math.max(0, ally.cooldowns.e - 3);
              ally.cooldowns.r = Math.max(0, ally.cooldowns.r - 3);
            }
            this.pushFloatingEvent(cx, cz, 'GAUNTLET PROVING SURGE! +45 XP -3s CD', '#38bdf8', 'level');
          }
        }
        if (!isSpineLandmarkTile(spawnerTile) && spawnerTile.owner === 'neutral') {
          if (!remainingOnTile && claimTileForTeam(spawnerTile, attacker.team)) {
            this.telemetry.recordEvent(
              this.matchElapsedSeconds,
              'BANNER_CLAIMED',
              attacker.id,
              attacker.team,
              spawnerTile.id,
              { tileName: spawnerTile.name }
            );
            attacker.gold += 25;
            attacker.bankedScore += 100;
            this.teamGoldEarned[attacker.team] += 25;
            this.teamBonusScore[attacker.team] += 100;
            const bx = spawnerTile.gridX * TILE_WORLD_SIZE + spawnerTile.bannerX;
            const bz = spawnerTile.gridZ * TILE_WORLD_SIZE + spawnerTile.bannerZ;
            this.pushFloatingEvent(
              bx,
              bz,
              `${TEAM_NAMES[attacker.team]} CLAIMED ${spawnerTile.name.toUpperCase()}!`,
              TEAM_COLORS[attacker.team],
              'level'
            );
            this.setBanner(
              'TERRITORY CLAIMED!',
              `${attacker.name} planted ${TEAM_NAMES[attacker.team]}'s Banner on ${spawnerTile.name}! (+15% Speed & Turret)`,
              attacker.team === 'crimson' ? 'crimson' : 'cyan'
            );
          }
        }
      }

      this.recomputeScore(attacker);
    }
  }

  /** Who gets blamed when this mob's hit kills a hero (death overlay). */
  private mobCause(en: InternalEnemy): DeathCause {
    return {
      kind: en.isBoss ? 'boss' : 'mob',
      name: en.name,
      tier: (en.tier ?? 1) as DangerTier,
    };
  }

  /** Threat fades over time, and taunts run out. */
  private decayEnemyThreat(en: InternalEnemy, dt: number): void {
    if (en.tauntTimer && en.tauntTimer > 0) {
      en.tauntTimer = Math.max(0, en.tauntTimer - dt);
      if (en.tauntTimer <= 0) en.tauntTargetId = null;
    }
    if (!en.threat) return;
    const keep = Math.max(0, 1 - THREAT_CONFIG.decayPerSec * dt);
    for (const id of Object.keys(en.threat)) {
      en.threat[id] *= keep;
      if (en.threat[id] < 0.5) delete en.threat[id];
    }
  }

  /**
   * Aggro you can pass: a taunt wins; otherwise the hero with the most threat, but the current target
   * keeps aggro until someone beats it by THREAT_CONFIG.switchFactor. Heroes out of range lose threat.
   */
  private pickThreatTarget(
    en: InternalEnemy,
    candidates: PlayerState[],
    nearest: PlayerState
  ): PlayerState {
    const visible = candidates.filter((c) => !isConcealedFrom(c, en.x, en.z));
    const byId = new Map(visible.map((c) => [c.id, c]));
    if (en.tauntTargetId && (en.tauntTimer ?? 0) > 0) {
      const forced = byId.get(en.tauntTargetId);
      if (forced) return forced;
    }
    const threat = en.threat;
    if (!threat) return nearest;
    let best: PlayerState | null = null;
    let bestThreat = 0;
    for (const id of Object.keys(threat)) {
      const hero = byId.get(id);
      if (!hero || Math.hypot(hero.x - en.x, hero.z - en.z) > THREAT_CONFIG.dropDistance) {
        delete threat[id];
        continue;
      }
      if (threat[id] > bestThreat) {
        bestThreat = threat[id];
        best = hero;
      }
    }
    if (!best) {
      en.aggroTargetId = nearest.id;
      return nearest;
    }
    const current = en.aggroTargetId ? byId.get(en.aggroTargetId) : undefined;
    if (current && current.id !== best.id) {
      const curThreat = threat[current.id] ?? 0;
      if (curThreat * THREAT_CONFIG.switchFactor >= bestThreat) return current;
    }
    en.aggroTargetId = best.id;
    return best;
  }

  /**
   * Shared farm: a kill counts as a duo kill when an ally is within FARM_SHARE_CONFIG.radius or hit the
   * mob in the last few seconds. Duo kills pay each hero a share (more than 100% in total), so sticking
   * together always beats splitting up. XP and gold go straight to the heroes (no ground orbs).
   */
  private awardSharedFarm(
    killer: PlayerState,
    x: number,
    z: number,
    xp: number,
    gold: number,
    lastHitAt: Record<string, number> | undefined,
    fullShare: boolean,
    sourceId: string
  ): void {
    const F = FARM_SHARE_CONFIG;
    const now = this.matchElapsedSeconds;
    const allies: PlayerState[] = [];
    for (const p of this.players.values()) {
      const a = p.state;
      if (a.id === killer.id || a.team !== killer.team) continue;
      if (a.respawnTimer > 0 || a.extracted) continue;
      const near = Math.hypot(a.x - x, a.z - z) <= F.radius;
      const helped = lastHitAt?.[a.id] !== undefined && now - (lastHitAt[a.id] ?? -99) <= F.assistWindowSec;
      if (near || helped) allies.push(a);
    }
    const duo = allies.length > 0;
    const xpEach = duo && !fullShare ? Math.round(xp * F.duoXpShare) : xp;
    const goldEach = duo && !fullShare ? Math.round(gold * F.duoGoldShare) : gold;
    for (const hero of [killer, ...allies]) {
      if (goldEach > 0) {
        hero.gold += goldEach;
        this.teamGoldEarned[hero.team] += goldEach;
      }
      if (xpEach > 0) this.grantXp(hero, xpEach);
      this.recomputeScore(hero);
      // Reward pop at the kill spot; the client flies coins / sparkles from there into the hero
      this.pushFloatingEvent(
        x,
        z,
        `+${xpEach} XP${goldEach > 0 ? `  +${goldEach}g` : ''}${duo ? '  DUO' : ''}`,
        '#fbbf24',
        'loot',
        { targetId: hero.id, sourceId, amount: goldEach }
      );
    }
  }

  /** Buddy Aura: true when a living ally stands within BUDDY_AURA_CONFIG.radius. */
  private hasBuddyNearby(hero: PlayerState): boolean {
    for (const p of this.players.values()) {
      const a = p.state;
      if (a.id === hero.id || a.team !== hero.team) continue;
      if (a.respawnTimer > 0 || a.extracted) continue;
      if (Math.hypot(a.x - hero.x, a.z - hero.z) <= BUDDY_AURA_CONFIG.radius) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------------------------------------
  // Skill-tree helpers (patch 0.5.0, Step 2). Node rules: shared/skillTrees.ts
  // ---------------------------------------------------------------------------------------------

  /** Frozen = stunned while chilled (Frost Ring, Ice Prison, Absolute Zero). */
  private isEnemyFrozen(en: InternalEnemy): boolean {
    return en.stunTimer > 0 && Boolean(en.chilled);
  }

  /** Chill an enemy; Brrr-gitta's Cold Snap makes her chill slow harder. */
  private chillEnemy(en: InternalEnemy, attacker: PlayerState, seconds: number): void {
    applyMobChill(en, attacker, seconds); // Wave 4 seam S3 (game/mobAggro.ts)
  }

  private teamHasSkill(team: TeamId, nodeId: string): boolean {
    for (const p of this.players.values()) {
      if (p.state.team === team && hasSkill(p.state, nodeId)) return true;
    }
    return false;
  }

  /** Patchouli Apocalypse: weakened mobs deal 25% less damage. */
  private mobDamage(en: InternalEnemy, dmg: number): number {
    return (en.weakenTimer ?? 0) > 0 ? Math.round(dmg * 0.75) : dmg;
  }

  /** Nothing to Hide: an allied Barney at max stacks within 6 m. */
  private isGuardedByBarney(hero: PlayerState): boolean {
    for (const p of this.players.values()) {
      const b = p.state;
      if (b.id === hero.id || b.team !== hero.team || b.respawnTimer > 0) continue;
      if (b.heroClass !== 'garrik' || b.armorStacks < 5 || !hasSkill(b, 'garrik_A4k')) continue;
      if (Math.hypot(b.x - hero.x, b.z - hero.z) <= 6) return true;
    }
    return false;
  }

  /** Heal teammates near a hero (Shared Salve, Controlled Burn). */
  private healAlliesNear(
    hero: PlayerState,
    radius: number,
    amount: number,
    opts?: { nearestOnly?: boolean; cleanse?: boolean }
  ): void {
    const allies = Array.from(this.players.values())
      .map((p) => p.state)
      .filter(
        (a) =>
          a.id !== hero.id &&
          a.team === hero.team &&
          a.respawnTimer <= 0 &&
          !a.extracted &&
          Math.hypot(a.x - hero.x, a.z - hero.z) <= radius
      )
      .sort((a, b) => Math.hypot(a.x - hero.x, a.z - hero.z) - Math.hypot(b.x - hero.x, b.z - hero.z));
    for (const a of opts?.nearestOnly ? allies.slice(0, 1) : allies) {
      const before = a.hp;
      this.applyPlayerHeal(a, amount);
      if (opts?.cleanse) {
        a.activeBuffs.chilled = 0;
        a.activeBuffs.burning = 0;
      }
      const healed = Math.round(a.hp - before);
      if (healed > 0) this.pushFloatingEvent(a.x, a.z, `+${healed}`, '#4ade80', 'heal');
    }
  }

  /** Phoenix Poncho: survive at 30%, clear Self-Burn, blast a Cinder Nova. */
  private triggerPhoenixPoncho(hero: PlayerState): void {
    setSkillTimer(hero, 'phoenixCd', 90);
    hero.hp = Math.round(hero.maxHp * 0.3);
    hero.selfBurnStacks = 0;
    hero.selfBurnTimer = 0;
    hero.activeBuffs.burning = 0;
    const radius = VAELEN_CONFIG.novaRadius;
    const dmg = Math.round(
      VAELEN_CONFIG.novaDamage * Math.max(1, hero.attackDamage / VAELEN_CONFIG.fireboltDamage)
    );
    this.spawnVisualEffect(hero.id, 'cinder_nova', hero.x, hero.z, 0, radius, '#fb923c', 0.6);
    for (const en of Array.from(this.enemies.values())) {
      if (Math.hypot(en.x - hero.x, en.z - hero.z) <= radius + 0.45) {
        en.burning = true;
        en.burnTimer = Math.max(en.burnTimer, 4.5);
        en.burnOwnerId = hero.id;
        this.damageEnemy(en, dmg, hero, true);
      }
    }
    this.pushFloatingEvent(hero.x, hero.z, 'PHOENIX PONCHO!', '#fb923c', 'level');
  }

  /** Briar Snare follow-ups: thorn patch / musk cloud, or an armed Fungal Bloom trap on a miss. */
  private onBriarSnare(player: PlayerState, x: number, z: number, radius: number, hits: number): void {
    if (hits === 0 && hasSkill(player, 'lyra_A4k')) {
      const armed = Array.from(this.telegraphs.entries()).filter(
        ([, tg]) => tg.kind === 'briar_snare' && tg.ownerId === player.id && tg.armedTrap
      );
      if (armed.length >= 3) this.telegraphs.delete(armed[0][0]);
      const concealedFromTeam = getArmedTrapConcealedTeam(player.team);
      const id = this.nextId('trap');
      this.telegraphs.set(id, {
        id,
        ownerId: player.id,
        kind: 'briar_snare',
        x,
        z,
        radius,
        ttl: 20,
        maxTtl: 20,
        color: '#166534',
        tickTimer: 0.5,
        triggered: false,
        armedTrap: true,
        trapStun: 2.2 + skillMod(player, 'snareStunSec'),
        concealedFromTeam,
      });
      this.pushFloatingEvent(x, z, 'Trap Armed', '#4ade80', 'status');
      return;
    }
    this.spawnBriarZone(player, x, z, radius);
  }

  /** Thorn patch (Bramble Burn) and/or musk cloud (Unwashed Aura, Rot) where a snare landed. */
  private spawnBriarZone(player: PlayerState, x: number, z: number, radius: number, forceMuskSec = 0): void {
    const bramble = hasSkill(player, 'lyra_A1b');
    const musk = hasSkill(player, 'lyra_A2k') || forceMuskSec > 0;
    const rot = hasSkill(player, 'lyra_A5a');
    if (!bramble && !musk) return;
    const muskSec = forceMuskSec > 0 ? forceMuskSec : rot ? 6 : 4;
    const ttl = Math.max(bramble ? 2.2 : 0, musk ? muskSec : 0);
    const id = this.nextId('briar');
    this.telegraphs.set(id, {
      id,
      ownerId: player.id,
      kind: 'briar_snare',
      x,
      z,
      radius,
      ttl,
      maxTtl: ttl,
      color: musk ? '#84cc16' : '#4ade80',
      tickTimer: 0.5,
      triggered: false,
      zoneDps: (bramble ? 12 : 0) + (rot ? 15 : 0),
      zoneMusk: musk,
    });
  }

  private tickBriarZone(tg: InternalTelegraph, owner: PlayerState): void {
    if (tg.armedTrap) {
      const victims = Array.from(this.enemies.values()).filter(
        (en) => Math.hypot(en.x - tg.x, en.z - tg.z) <= tg.radius
      );
      const heroVictims = Array.from(this.players.values()).filter(
        (pl) =>
          canHeroDamageHero(owner, pl.state, this.pvpDamageEnabled) &&
          Math.hypot(pl.state.x - tg.x, pl.state.z - tg.z) <= tg.radius
      );
      if (victims.length === 0 && heroVictims.length === 0) return;
      // Fungal Bloom: the trap goes off
      tg.armedTrap = false;
      this.spawnVisualEffect(owner.id, 'caltrop_trap', tg.x, tg.z, 0, tg.radius, '#4ade80', 0.35);
      this.pushFloatingEvent(tg.x, tg.z, 'TRAP SPRUNG!', '#4ade80', 'status');
      for (const en of victims) {
        en.state = 'stunned';
        en.stunTimer = Math.max(en.stunTimer, tg.trapStun ?? 2.2);
        this.damageEnemy(en, Math.round(owner.attackDamage * 1.2), owner, false);
      }
      for (const pl of heroVictims) {
        pl.state.rootTimer = Math.max(pl.state.rootTimer ?? 0, (tg.trapStun ?? 2.2) * 0.8);
        this.damagePlayer(pl.state, Math.round(owner.attackDamage * 1.2), 'enemy', owner);
        this.fow.recordCombatReveal(
          pl.state.team,
          owner.x,
          owner.z,
          COMBAT_REVEAL_RADIUS,
          COMBAT_REVEAL_SEC
        );
      }
      tg.ttl = 0;
      this.spawnBriarZone(owner, tg.x, tg.z, tg.radius);
      return;
    }
    for (const en of Array.from(this.enemies.values())) {
      if (Math.hypot(en.x - tg.x, en.z - tg.z) > tg.radius) continue;
      if (tg.zoneMusk) en.muskTimer = Math.max(en.muskTimer ?? 0, 0.6);
      if (tg.zoneDps) this.damageEnemy(en, Math.round(tg.zoneDps * 0.5), owner, false);
    }
  }

  /** Hunter's Mark hit: Hunter's Volley refreshes Vault Dash; Patchouli Apocalypse bursts a cloud. */
  private onHuntersMarkHit(proj: InternalProjectile, attacker: PlayerState, x: number, z: number): void {
    // Vault Dash moved to the W slot in Wave 4 (Q11)
    if (hasSkill(attacker, 'lyra_B6k')) attacker.cooldowns.w = 0;
    if (hasSkill(attacker, 'lyra_A6k') && !proj.hitIds.has('apocalypse')) {
      proj.hitIds.add('apocalypse');
      this.spawnVisualEffect(attacker.id, 'caltrop_trap', x, z, 0, 6, '#84cc16', 0.5);
      for (const en of this.enemies.values()) {
        if (Math.hypot(en.x - x, en.z - z) > 6) continue;
        en.state = 'stunned';
        en.stunTimer = Math.max(en.stunTimer, 1.5);
        en.weakenTimer = Math.max(en.weakenTimer ?? 0, 5);
      }
      this.spawnBriarZone(attacker, x, z, 6, 5);
      this.pushFloatingEvent(x, z, 'PATCHOULI APOCALYPSE!', '#84cc16', 'crit');
    }
  }

  /** Delayed hero blasts (Avalanche). */
  private updateSkillBlasts(dt: number): void {
    if (this.pendingBlasts.length === 0) return;
    const keep: PendingBlast[] = [];
    for (const b of this.pendingBlasts) {
      b.timer -= dt;
      if (b.timer > 0) {
        keep.push(b);
        continue;
      }
      const owner = this.players.get(b.ownerId)?.state;
      if (!owner) continue;
      this.spawnVisualEffect(owner.id, 'frost_nova', b.x, b.z, 0, b.radius, b.color, 0.45);
      for (const en of Array.from(this.enemies.values())) {
        if (Math.hypot(en.x - b.x, en.z - b.z) <= b.radius + 0.45) {
          this.chillEnemy(en, owner, 3);
          this.damageEnemy(en, b.damage, owner, false);
        }
      }
      for (const sp of this.spawners.values()) {
        if (Math.hypot(sp.x - b.x, sp.z - b.z) <= b.radius + 0.9) this.damageSpawner(sp, b.damage, owner);
      }
      this.pushFloatingEvent(b.x, b.z, 'AVALANCHE!', '#7dd3fc', 'status');
    }
    this.pendingBlasts = keep;
  }

  /** Per-tick skill-tree upkeep: timers, stacks, auras. */
  private tickSkillTree(p: InternalPlayer, dt: number): void {
    const s = p.state;
    if (s.skillTimers) {
      for (const k of Object.keys(s.skillTimers)) s.skillTimers[k] = Math.max(0, s.skillTimers[k] - dt);
    }
    if (skillStack(s, 'rage') > 0 && skillTimer(s, 'rage') <= 0) setSkillStack(s, 'rage', 0);
    if (skillStack(s, 'rhythm') > 0 && skillTimer(s, 'rhythm') <= 0) setSkillStack(s, 'rhythm', 0);
    s.skillPoints = unspentSkillPoints(s);
    if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) return;

    // Hairy Regen: Barney regenerates in combat at 3+ stacks
    const stackRegen = skillMod(s, 'stackRegen');
    if (stackRegen > 0 && s.armorStacks >= 3) s.hp = Math.min(s.maxHp, s.hp + stackRegen * dt);

    // Downwind: melee mobs & melee enemy heroes near Fungalina are Chilled by the smell
    if (s.heroClass === 'lyra' && hasSkill(s, 'lyra_B4k')) {
      for (const en of this.enemies.values()) {
        if (en.role === 'melee' && Math.hypot(en.x - s.x, en.z - s.z) <= 5) this.chillEnemy(en, s, 0.4);
      }
      for (const pl of this.players.values()) {
        if (!canHeroDamageHero(s, pl.state, this.pvpDamageEnabled)) continue;
        if (isMeleeHero(pl.state.heroClass) && Math.hypot(pl.state.x - s.x, pl.state.z - s.z) <= 5) {
          pl.state.activeBuffs.chilled = Math.max(pl.state.activeBuffs.chilled, 0.4);
        }
      }
    }
    // Royal Circulation: enemies within 4 m are always Chilled; Brrr-gitta can't be slowed
    if (s.heroClass === 'mirella' && hasSkill(s, 'mirella_A4k')) {
      for (const en of this.enemies.values()) {
        if (Math.hypot(en.x - s.x, en.z - s.z) <= 4) this.chillEnemy(en, s, 0.6);
      }
      s.activeBuffs.chilled = 0;
    }
  }

  private damagePlayer(
    player: PlayerState,
    rawDamage: number,
    source: 'enemy' | 'fog' | 'self_burn' = 'enemy',
    attacker?: PlayerState,
    cause?: DeathCause
  ): void {
    if (attacker && !canHeroDamageHero(attacker, player, this.pvpDamageEnabled)) return;

    // 100% INVINCIBLE during Frozen Tile Placement mode!
    if (player.respawnTimer > 0 || player.extracted || player.isPlacingTile) return;

    if (attacker && attacker.team !== player.team) {
      this.heroAggression.set(attacker.id, { victimId: player.id, at: this.matchElapsedSeconds });
      this.fow.recordCombatReveal(
        player.team,
        attacker.x,
        attacker.z,
        COMBAT_REVEAL_RADIUS,
        COMBAT_REVEAL_SEC
      );
    }

    const internalPlayer = this.players.get(player.id);
    if (internalPlayer) {
      internalPlayer.secondsSinceDamage = 0;
    }

    // Enemy hero damage resets an active Act 3 Zeppelin boarding channel!
    if (attacker && attacker.team !== player.team && this.zeppelinChannelHeroId === player.id) {
      const channelView = {
        active: true,
        channelingHeroId: this.zeppelinChannelHeroId,
        channelingTeam: this.zeppelinChannelTeam,
        progress: this.zeppelinChannelProgress,
        duration: this.zeppelinChannelDuration,
      };
      if (interruptZeppelinChannel(channelView, player.id)) {
        this.narrator.onChannelInterrupt();
        this.zeppelinChannelHeroId = null;
        this.zeppelinChannelTeam = null;
        this.zeppelinChannelProgress = 0;
        this.zeppelinChannelDuration = BASE_CHANNEL_DURATION;
        this.telemetry.recordEvent(
          this.matchElapsedSeconds,
          'ZEPPELIN_CHANNEL_INTERRUPT',
          player.id,
          player.team,
          undefined,
          { reason: 'damage', interrupterId: attacker.id }
        );
        this.pushFloatingEvent(player.x, player.z, 'BOARDING INTERRUPTED!', '#f87171', 'status');
      }
    }

    // Cancel any active Waystone Chest channeling on external damage (not minor Self-Burn ticks)
    if (source !== 'self_burn' && this.activeWaystoneTileId) {
      const wayTile = this.getTileById(this.activeWaystoneTileId);
      if (wayTile && wayTile.chestChannelPlayerId === player.id) {
        wayTile.chestChannelPlayerId = null;
        wayTile.chestChannelProgress = 0;
        this.pushFloatingEvent(player.x, player.z, 'Channel Interrupted!', '#f87171', 'status');
        this.emitSoundEvent({
          kind: 'chest_interrupt',
          x: player.x,
          z: player.z,
          playerId: player.id,
        });
      }
    }

    const meta = HERO_ROSTER[player.heroClass] || HERO_ROSTER.garrik;
    let baseArmor = meta.baseArmor;
    if (player.heroClass === 'garrik') {
      // Glass Torso: even less armor; Nothing to Hide: at max stacks the bare chest turns to steel
      if (hasSkill(player, 'garrik_B4k')) baseArmor = -0.3;
      if (hasSkill(player, 'garrik_A4k') && player.armorStacks >= 5) baseArmor = 0.25;
    }
    if ((player.hiccupVulnerableTimer ?? 0) > 0) {
      baseArmor -= BEDPANIA_CONFIG.hiccupArmorPenalty;
    }
    if (player.heroClass === 'reginald') {
      baseArmor += computeReginaldHoardArmor(player);
    }
    if ((player.armorShredTimer ?? 0) > 0) {
      baseArmor -= player.armorShredPct ?? 0;
    }
    const perStack = 0.1 + skillMod(player, 'armorPerStack');
    const baseReduction =
      source === 'self_burn' ? 0 : Math.min(0.7, baseArmor + player.armorStacks * perStack);
    let reduction = baseReduction;
    if (source !== 'self_burn' && player.activeBuffs.shield > 0) {
      reduction = Math.max(reduction, 0.55);
    }

    // Buddy Aura: mobs hit a hero with an ally close by for less
    const fromMob = !attacker && (cause?.kind === 'mob' || cause?.kind === 'boss');
    let buddyMult = fromMob && this.hasBuddyNearby(player) ? BUDDY_AURA_CONFIG.mobDamageMult : 1;
    // Nothing to Hide: a max-stack Barney within 6 m shields his allies
    if (source !== 'self_burn' && this.isGuardedByBarney(player)) buddyMult *= 0.85;
    const pvpTriageMult =
      attacker &&
      attacker.team !== player.team &&
      internalPlayer &&
      (internalPlayer.triageMarkTimer ?? 0) > 0
        ? 1 + (internalPlayer.triageMarkBonus ?? BEDPANIA_CONFIG.triageMarkBaseBonus)
        : 1;
    const effectiveRaw =
      attacker && attacker.team !== player.team
        ? scalePvpDamage(rawDamage * pvpTriageMult)
        : rawDamage * buddyMult;
    const unshieldedDmg = Math.max(1, Math.round(effectiveRaw * (1 - baseReduction)));
    let dmg = Math.max(1, Math.round(effectiveRaw * (1 - reduction)));
    let shieldBlockedDamage =
      source !== 'self_burn' && player.activeBuffs.shield > 0
        ? Math.max(0, unshieldedDmg - dmg)
        : 0;

    // Absorb shield HP (e.g., Sister Bedpania's Starchy Bandage Wrap) absorbs incoming damage before HP!
    if (source !== 'self_burn' && (player.shieldHp ?? 0) > 0 && dmg > 0) {
      const absorbed = Math.min(player.shieldHp ?? 0, dmg);
      player.shieldHp = Math.max(0, (player.shieldHp ?? 0) - absorbed);
      dmg = Math.max(0, dmg - absorbed);
      shieldBlockedDamage += absorbed;
      if (player.shieldHp <= 0) {
        player.shieldTimer = 0;
        player.shieldMaxHp = 0;
      }
    }

    player.hp = Math.max(0, player.hp - dmg);

    // Glass Torso: every hit taken is +4% damage for 4 s (10 stacks)
    if (source !== 'self_burn' && hasSkill(player, 'garrik_B4k')) {
      setSkillStack(player, 'rage', Math.min(10, skillStack(player, 'rage') + 1));
      player.skillTimers = player.skillTimers ?? {};
      player.skillTimers.rage = 4;
    }
    // Berserk Slam (undying) OR Emergency Ward 1.5s death-prevention floor: can't drop below 1 HP
    let insideActiveWardImmortal = false;
    if (player.hp <= 0) {
      for (const tg of this.telegraphs.values()) {
        if (tg.kind !== 'emergency_ward') continue;
        const wardOwner = this.players.get(tg.ownerId)?.state;
        if (!wardOwner || !isAlly(wardOwner, player)) continue;
        if (
          tg.maxTtl - tg.ttl <= BEDPANIA_CONFIG.wardImmortalSec &&
          Math.hypot(player.x - tg.x, player.z - tg.z) <= tg.radius
        ) {
          insideActiveWardImmortal = true;
          break;
        }
      }
    }
    if (
      player.hp <= 0 &&
      (skillTimer(player, 'undying') > 0 ||
        (player.wardImmortalTimer ?? 0) > 0 ||
        insideActiveWardImmortal)
    ) {
      player.hp = 1;
      this.narrator.onClutchSave(
        player,
        skillTimer(player, 'undying') > 0 ? 'barney_undying' : 'emergency_ward'
      );
    }
    // Phoenix Poncho: once every 90 s a killing blow leaves Abuelo at 30% and blasts a Cinder Nova
    if (
      player.hp <= 0 &&
      hasSkill(player, 'vaelen_B6k') &&
      skillTimer(player, 'phoenixCd') <= 0
    ) {
      this.triggerPhoenixPoncho(player);
      this.narrator.onClutchSave(player, 'phoenix_poncho');
    }
    const victimTile = this.tiles.get(
      this.tileKey(Math.round(player.x / TILE_WORLD_SIZE), Math.round(player.z / TILE_WORLD_SIZE))
    );
    const isCollapseTile = Boolean(
      cause?.kind === 'COLLAPSE_DEATH' ||
        (victimTile &&
          (victimTile.collapseState === 'collapsed' || victimTile.fogState === 'extraction_collapse'))
    );
    this.telemetry.recordHeroDamageTaken({
      victim: player,
      elapsedSec: this.matchElapsedSeconds,
      finalDamage: dmg,
      shieldBlockedDamage,
      source,
      attacker,
      isCollapseTile,
    });
    this.pushFloatingEvent(
      player.x,
      player.z,
      source === 'self_burn' ? `-${dmg} SINGE` : `-${dmg}`,
      source === 'self_burn' ? '#fb923c' : '#ef4444',
      'player_hit',
      {
        targetId: player.id,
        sourceId: attacker?.id,
        amount: dmg,
      }
    );
    this.emitSoundEvent({
      kind: source === 'fog' ? 'fog_burn' : source === 'self_burn' ? 'self_burn' : 'hit_player',
      x: player.x,
      z: player.z,
      heroId: player.heroClass,
      playerId: player.id,
      text: dmg >= 18 ? 'heavy' : undefined,
      voiceCategory:
        player.hp > 0 && player.hp / Math.max(1, player.maxHp) < 0.3
          ? 'low_hp'
          : dmg >= 18
            ? 'heavy_hit'
            : undefined,
      priority: player.hp / Math.max(1, player.maxHp) < 0.3 ? 'high' : 'low',
    });

    if (source !== 'self_burn' && player.hp > 0 && internalPlayer && dmg >= 14) {
      internalPlayer.lockedAnimState = 'knockback';
      internalPlayer.animLockTimer = Math.max(internalPlayer.animLockTimer, 0.28);
      player.animState = 'knockback';
    }

    if (player.hp <= 0) {
      if (player.hasBoardingPass) {
        player.hasBoardingPass = false;
        this.boardingPassCarrierId = null;
        this.boardingPassPos = { x: player.x, y: 0.6, z: player.z };
        this.narrator.onBoardingPass('drop');
        this.pushFloatingEvent(
          player.x,
          player.z,
          'BOARDING PASS DROPPED!',
          '#fde047',
          'level'
        );
      }

      player.deathCause = attacker
        ? { kind: 'hero', name: attacker.name, heroClass: attacker.heroClass, team: attacker.team }
        : source === 'fog'
          ? (cause ?? { kind: 'fog', name: 'the Fog' })
          : source === 'self_burn'
            ? { kind: 'self_burn', name: 'your own spells' }
            : (cause ?? { kind: 'hazard', name: 'the Wilds' });

      // Wave 4 seam S2: death gold rules live in game/teamRules.ts (Track B)
      const victimHadBounty = player.hasBounty;
      const deathGold = resolveHeroDeathGold({
        victim: player,
        killer: attacker && attacker.team !== player.team ? attacker : null,
        actPhase: this.matchActPhase,
        nowSec: this.matchElapsedSeconds,
      });
      const isShutdownBounty = Boolean(
        deathGold.pvp &&
          (deathGold.stolenGold > 0 ||
            (victimHadBounty &&
              (this.matchActPhase === 'ACT2_TURF_WAR' || this.matchActPhase === 'ACT3_EXTRACTION')))
      );
      if (deathGold.pile) {
        this.spawnLoot('gold_pile', player.x, player.z, deathGold.pile.gold, {
          claimTeam: deathGold.pile.claimTeam,
          claimUntilSec: deathGold.pile.claimUntilSec,
          expiresAtSec: deathGold.pile.expiresAtSec,
        });
      }

      if (attacker && deathGold.pvp) {
        if (attacker.heroClass === 'lyra') {
          attacker.activeBuffs.speed = Math.max(
            attacker.activeBuffs.speed,
            3.5 + skillMod(attacker, 'strideSec')
          );
        }
        triggerSneaksworthLungeTakedown(attacker);
        if (triggerSneaksworthEncore(attacker)) {
          this.pushFloatingEvent(
            attacker.x,
            attacker.z,
            'ENCORE! Q RESET + STEALTH',
            '#c084fc',
            'status'
          );
        }
        this.teamGoldEarned[attacker.team] += deathGold.killerGold;
        const killXp =
          FARM_SHARE_CONFIG.heroKillXpBase + FARM_SHARE_CONFIG.heroKillXpPerLevel * player.level;
        this.grantXp(attacker, killXp);
        for (const pl of this.players.values()) {
          const ally = pl.state;
          if (ally.id === attacker.id || ally.team !== attacker.team) continue;
          if (ally.respawnTimer > 0 || ally.extracted) continue;
          if (Math.hypot(ally.x - player.x, ally.z - player.z) <= FARM_SHARE_CONFIG.radius) {
            this.grantXp(ally, Math.round(killXp * FARM_SHARE_CONFIG.duoXpShare));
          }
        }
        this.recomputeScore(attacker);
        this.pushFloatingEvent(
          player.x,
          player.z,
          `${attacker.name} SLAIN! +${deathGold.killerGold}g`,
          TEAM_COLORS[attacker.team],
          'level'
        );
        this.setBanner(
          'HERO SLAIN!',
          deathGold.stolenGold > 0
            ? `${attacker.name} (${TEAM_NAMES[attacker.team]}) shut down ${player.name} and stole ${deathGold.stolenGold}g!`
            : deathGold.pile
              ? `${attacker.name} (${TEAM_NAMES[attacker.team]}) eliminated ${player.name}! Their gold spilled on the ground.`
              : `${attacker.name} (${TEAM_NAMES[attacker.team]}) eliminated ${player.name}!`,
          attacker.team === 'crimson' ? 'crimson' : 'cyan'
        );
      }

      const act =
        this.matchActPhase === 'ACT1_LAND_GRAB' ? 1 : this.matchActPhase === 'ACT2_TURF_WAR' ? 2 : 3;
      const respawnSec = computeRespawnSeconds(act, player.level);
      player.respawnTimer = respawnSec;
      player.respawnTotal = respawnSec;
      player.animState = 'die';
      this.narrator.onHeroDeath(player, player.deathCause, {
        killer: attacker && deathGold.pvp ? attacker : null,
        isShutdownBounty,
        stolenGold: deathGold.stolenGold,
      });
      this.recomputeScore(player);
      recomputeBountySkulls(Array.from(this.players.values()).map((pl) => pl.state));

      this.pushFloatingEvent(
        player.x,
        player.z,
        `${player.name} Fallen! Respawning at Fountain in ${Math.round(respawnSec)}s...`,
        '#f87171',
        'status'
      );
    }
  }

  private spawnLoot(
    kind: LootType,
    x: number,
    z: number,
    value: number,
    rules?: Pick<LootState, 'claimTeam' | 'claimUntilSec' | 'expiresAtSec'>
  ): void {
    const id = this.nextId('loot');
    const item: LootState = { id, kind, x, z, value };
    if (rules?.claimTeam) item.claimTeam = rules.claimTeam;
    if (rules?.claimUntilSec !== undefined) item.claimUntilSec = rules.claimUntilSec;
    if (rules?.expiresAtSec !== undefined) item.expiresAtSec = rules.expiresAtSec;
    this.loot.set(id, item);
  }

  private updateLootCollection(): void {
    const nowSec = this.matchElapsedSeconds;
    for (const [id, item] of this.loot.entries()) {
      if (item.expiresAtSec !== undefined && nowSec >= item.expiresAtSec) {
        this.loot.delete(id);
        continue;
      }
      for (const p of this.players.values()) {
        const s = p.state;
        if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
        if (!canCollectLoot(item, s, nowSec)) continue;
        if (Math.hypot(s.x - item.x, s.z - item.z) <= 1.75) {
          if (item.kind === 'tile_scroll') {
            if (s.pendingDraft) continue; // Let another hero pick it up or wait
            const opened = this.triggerFrozenTilePlacement(p, 'scroll', item.x, item.z);
            if (!opened) {
              s.gold += 35;
              this.pushFloatingEvent(s.x, s.z, '+35g Ancient Map Fragment', '#fbbf24', 'loot');
            }
          } else if (item.kind === 'xp_orb') {
            this.grantXp(s, item.value);
            this.emitSoundEvent({ kind: 'loot', x: item.x, z: item.z, playerId: s.id });
          } else if (item.kind === 'health_food') {
            s.hp = Math.min(s.maxHp, s.hp + item.value);
            this.pushFloatingEvent(s.x, s.z, `+${item.value} HP`, '#4ade80', 'heal');
            this.emitSoundEvent({ kind: 'heal', x: item.x, z: item.z, playerId: s.id });
          } else if (item.kind === 'gold_pile') {
            s.gold += item.value;
            this.recomputeScore(s);
            this.pushFloatingEvent(s.x, s.z, `+${item.value}g`, '#fbbf24', 'loot');
            this.emitSoundEvent({ kind: 'loot', x: item.x, z: item.z, playerId: s.id });
          } else if (item.kind === 'power_speed') {
            s.activeBuffs.speed = 12;
            this.pushFloatingEvent(s.x, s.z, 'Haste Power-Up (12s)!', '#34d399', 'loot');
            this.emitSoundEvent({ kind: 'loot', x: item.x, z: item.z, playerId: s.id });
          } else if (item.kind === 'power_damage') {
            s.activeBuffs.damage = 12;
            this.pushFloatingEvent(s.x, s.z, 'Might Power-Up (12s)!', '#f97316', 'loot');
            this.emitSoundEvent({ kind: 'loot', x: item.x, z: item.z, playerId: s.id });
          } else if (item.kind === 'power_shield') {
            s.activeBuffs.shield = 12;
            this.pushFloatingEvent(s.x, s.z, 'Aegis Shield (12s)!', '#c084fc', 'loot');
            this.emitSoundEvent({ kind: 'loot', x: item.x, z: item.z, playerId: s.id });
          }
          this.loot.delete(id);
          break;
        }
      }
    }
  }

  // ===========================================================================
  // MICRO-TOPOLOGY CACHE, PHYSICS SPLIT (MOVE vs PROJ) & MOB RETURN ROUTING
  // ===========================================================================
  private static readonly TALL_PROJECTILE_OBSTACLE_KINDS: ReadonlySet<ObstacleData['kind']> =
    new Set([
      'pillar',
      'stalagmite',
      'fallen_statue',
      'colonnade',
      'glacial_pillar',
      'fountain_basin',
      'tree',
      'statue',
      'barricade',
      'crate_stack',
      'market_stall',
      'centrepiece',
    ]);

  /** Compiles and caches `CompiledTileTopology` for `tile` (returns `null` for spine/untagged tiles). */
  public recompileTileTopology(tile: TileData): CompiledTileTopology | null {
    const compiled = compileTopologyForTile(tile);
    if (compiled) {
      this.compiledTopologies.set(tile.id, compiled);
    } else {
      this.compiledTopologies.delete(tile.id);
    }
    return compiled;
  }

  /**
   * Returns the cached `CompiledTileTopology` for `tile`, automatically recompiling whenever
   * `tile.exits` or `tile.rotation` changes (e.g. Act 2 Mist-Bridge forced-exit carving).
   */
  public getCompiledTileTopology(tile: TileData): CompiledTileTopology | null {
    if (tile.biome === 'fountain' || tile.biome === 'drawbridge' || !tile.topologyId) {
      return null;
    }
    const cached = this.compiledTopologies.get(tile.id);
    if (
      cached &&
      cached.templateId === tile.topologyId &&
      cached.rotation === tile.rotation &&
      cached.openExits.length === tile.exits.length
    ) {
      let exitsMatch = true;
      for (let i = 0; i < tile.exits.length; i++) {
        if (!cached.openExits.includes(tile.exits[i])) {
          exitsMatch = false;
          break;
        }
      }
      if (exitsMatch) return cached;
    }
    return this.recompileTileTopology(tile);
  }

  public setTopologyFeatureOpen(tileId: string, featureId: string, isOpen: boolean): void {
    let set = this.openTopologyFeatureIds.get(tileId);
    if (isOpen) {
      if (!set) {
        set = new Set<string>();
        this.openTopologyFeatureIds.set(tileId, set);
      }
      set.add(featureId);
    } else if (set) {
      set.delete(featureId);
      if (set.size === 0) this.openTopologyFeatureIds.delete(tileId);
    }
    this.fowLosTilesRevision = -1;
  }

  public setTopologyFeatureClosed(tileId: string, featureId: string, isClosed: boolean): void {
    let set = this.closedTopologyFeatureIds.get(tileId);
    if (isClosed) {
      if (!set) {
        set = new Set<string>();
        this.closedTopologyFeatureIds.set(tileId, set);
      }
      set.add(featureId);
    } else if (set) {
      set.delete(featureId);
      if (set.size === 0) this.closedTopologyFeatureIds.delete(tileId);
    }
    this.fowLosTilesRevision = -1;
  }

  public setTileSlipstreamReversed(tileId: string, reversed: boolean): void {
    if (reversed) this.reversedSlipstreamTiles.add(tileId);
    else this.reversedSlipstreamTiles.delete(tileId);
  }

  private getActiveOpenTopologyFeatureIds(tile: TileData): ReadonlySet<string> | undefined {
    const set = this.openTopologyFeatureIds.get(tile.id);
    return set && set.size > 0 ? set : undefined;
  }

  private getActiveClosedTopologyFeatureIds(tile: TileData): ReadonlySet<string> | undefined {
    // Critic #3: Act 3 Collapse Warning/Collapsed tiles auto-unlock all dynamic_gate walls
    if (tile.collapseState === 'warning' || tile.collapseState === 'collapsed') {
      return undefined;
    }
    const set = this.closedTopologyFeatureIds.get(tile.id);
    return set && set.size > 0 ? set : undefined;
  }

  private getHeroTopologyZoneSpeedMult(
    hero: PlayerState,
    moveX: number,
    moveZ: number
  ): number {
    const gx = Math.round(hero.x / TILE_WORLD_SIZE);
    const gz = Math.round(hero.z / TILE_WORLD_SIZE);
    const tile = this.tiles.get(this.tileKey(gx, gz));
    if (!tile) return 1.0;
    const compiled = this.getCompiledTileTopology(tile);
    if (!compiled) return 1.0;
    const lx = hero.x - gx * TILE_WORLD_SIZE;
    const lz = hero.z - gz * TILE_WORLD_SIZE;
    return getTopologyZoneSpeedMult(
      compiled,
      lx,
      lz,
      moveX,
      moveZ,
      this.reversedSlipstreamTiles.has(tile.id),
      isSunkenHighTide(this.matchElapsedSeconds)
    );
  }

  private resolveMobReturnWaypoint(en: InternalEnemy): { x: number; z: number } {
    const gx = Math.round(en.x / TILE_WORLD_SIZE);
    const gz = Math.round(en.z / TILE_WORLD_SIZE);
    const tile = this.tiles.get(this.tileKey(gx, gz));
    return resolveMobReturnTarget(
      en,
      TILE_WORLD_SIZE,
      (tx, tz) => {
        const t = this.tiles.get(this.tileKey(tx, tz));
        return t ? this.getCompiledTileTopology(t) : null;
      },
      0.45,
      tile ? this.getActiveOpenTopologyFeatureIds(tile) : undefined,
      tile ? this.getActiveClosedTopologyFeatureIds(tile) : undefined,
      this.mobReturnTargetScratch
    );
  }

  private stepMobWithBevelSlide(
    en: InternalEnemy,
    dirX: number,
    dirZ: number,
    stepDist: number
  ): void {
    const startX = en.x;
    const startZ = en.z;
    const nx = en.x + dirX * stepDist;
    const nz = en.z + dirZ * stepDist;
    if (this.isPointWalkable(nx, en.z, 0.45)) en.x = nx;
    if (this.isPointWalkable(en.x, nz, 0.45)) en.z = nz;

    const moved = Math.hypot(en.x - startX, en.z - startZ);
    if (stepDist > 1e-4 && moved < stepDist * 0.35) {
      const baseAng = Math.atan2(dirX, dirZ);
      const bevelAngles = [0.55, -0.55, 1.05, -1.05];
      for (const delta of bevelAngles) {
        const probeAng = baseAng + delta;
        const px = startX + Math.sin(probeAng) * stepDist * 0.85;
        const pz = startZ + Math.cos(probeAng) * stepDist * 0.85;
        if (this.isPointWalkable(px, pz, 0.45)) {
          en.x = px;
          en.z = pz;
          break;
        }
      }
    }
  }

  private isInsideTileWalkableBorder(
    tile: TileData,
    gridX: number,
    gridZ: number,
    localX: number,
    localZ: number,
    entityRadius: number
  ): boolean {
    const halfTile = TILE_WORLD_SIZE / 2;
    const borderMargin = halfTile - 1.75 - entityRadius;
    const passageHalfWidth = 9.5 - entityRadius; // Wide 19-unit natural opening between connected tiles

    if (tile.biome === 'drawbridge') {
      const inCrucibleArena = Math.abs(localX) <= 17.5 && Math.abs(localZ) <= 17.5;
      const inNorthSouthSpan =
        Math.abs(localX) <= passageHalfWidth && Math.abs(localZ) <= borderMargin;
      const inEastWestSpan =
        Math.abs(localZ) <= passageHalfWidth && Math.abs(localX) <= borderMargin;

      const crossingNorth =
        localZ < -borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'N') &&
        Math.abs(localX) <= passageHalfWidth;
      const crossingSouth =
        localZ > borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'S') &&
        Math.abs(localX) <= passageHalfWidth;
      const crossingEast =
        localX > borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'E') &&
        Math.abs(localZ) <= passageHalfWidth;
      const crossingWest =
        localX < -borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'W') &&
        Math.abs(localZ) <= passageHalfWidth;

      return (
        inCrucibleArena ||
        inNorthSouthSpan ||
        inEastWestSpan ||
        crossingNorth ||
        crossingSouth ||
        crossingEast ||
        crossingWest
      );
    }

    if (tile.biome === 'fountain') {
      const inCenterPlaza = Math.abs(localX) <= 15.2 && Math.abs(localZ) <= 15.2;
      const inNorthSouthArm =
        Math.abs(localX) <= passageHalfWidth && Math.abs(localZ) <= borderMargin;
      const inEastWestArm =
        Math.abs(localZ) <= passageHalfWidth && Math.abs(localX) <= borderMargin;

      const crossingNorth =
        localZ < -borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'N') &&
        Math.abs(localX) <= passageHalfWidth;
      const crossingSouth =
        localZ > borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'S') &&
        Math.abs(localX) <= passageHalfWidth;
      const crossingEast =
        localX > borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'E') &&
        Math.abs(localZ) <= passageHalfWidth;
      const crossingWest =
        localX < -borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'W') &&
        Math.abs(localZ) <= passageHalfWidth;

      return (
        inCenterPlaza ||
        inNorthSouthArm ||
        inEastWestArm ||
        crossingNorth ||
        crossingSouth ||
        crossingEast ||
        crossingWest
      );
    }

    if (Math.abs(localX) > borderMargin || Math.abs(localZ) > borderMargin) {
      const crossingNorth =
        localZ < -borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'N') &&
        Math.abs(localX) <= passageHalfWidth;
      const crossingSouth =
        localZ > borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'S') &&
        Math.abs(localX) <= passageHalfWidth;
      const crossingEast =
        localX > borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'E') &&
        Math.abs(localZ) <= passageHalfWidth;
      const crossingWest =
        localX < -borderMargin &&
        this.hasConnectedNeighbor(gridX, gridZ, 'W') &&
        Math.abs(localZ) <= passageHalfWidth;
      return crossingNorth || crossingSouth || crossingEast || crossingWest;
    }

    return true;
  }

  public isPointWalkable(
    wx: number,
    wz: number,
    entityRadius = 0.55,
    ignoreObstacleId?: string
  ): boolean {
    const gridX = Math.round(wx / TILE_WORLD_SIZE);
    const gridZ = Math.round(wz / TILE_WORLD_SIZE);
    const tile = this.tiles.get(this.tileKey(gridX, gridZ));
    if (!tile) return false;
    const gates = this.stateMachine.getSpineGates();
    if (!MapGridAndSpineBuilder.isSpineTilePassable(tile, gates)) return false;

    const localX = wx - gridX * TILE_WORLD_SIZE;
    const localZ = wz - gridZ * TILE_WORLD_SIZE;
    if (!this.isInsideTileWalkableBorder(tile, gridX, gridZ, localX, localZ, entityRadius)) {
      return false;
    }

    // Interior micro-topology walls & depressed chasm_pit hazards (TOPOLOGY_MASK.MOVE)
    const compiled = this.getCompiledTileTopology(tile);
    if (
      compiled &&
      isLocalPointBlockedByTopology(
        compiled,
        localX,
        localZ,
        entityRadius,
        TOPOLOGY_MASK.MOVE,
        this.getActiveOpenTopologyFeatureIds(tile),
        this.getActiveClosedTopologyFeatureIds(tile)
      )
    ) {
      return false;
    }

    for (const obs of tile.obstacles) {
      if (obs.kind === 'iron_banner') continue;
      if (obs.hp !== undefined && obs.hp <= 0) continue;
      if (ignoreObstacleId !== undefined && obs.id === ignoreObstacleId) continue;
      const dx = localX - obs.x;
      const dz = localZ - obs.z;
      const minR = obs.radius * (obs.scale ?? 1) + entityRadius;
      if (dx * dx + dz * dz < minR * minR) {
        return false;
      }
    }

    return true;
  }

  /**
   * Returns true if a non-turret projectile at `(wx, wz)` with radius `entityRadius` hits a closed
   * tile border, an interior `TOPOLOGY_MASK.PROJ` wall, or a tall solid obstacle.
   * Heroes CAN shoot across `chasm_pit` (MASK.MOVE | CHASM only) and low `half_cover` (MASK.MOVE only).
   */
  public isProjectileBlocked(
    wx: number,
    wz: number,
    entityRadius = 0.2,
    ignoreObstacleId?: string
  ): boolean {
    const gridX = Math.round(wx / TILE_WORLD_SIZE);
    const gridZ = Math.round(wz / TILE_WORLD_SIZE);
    const tile = this.tiles.get(this.tileKey(gridX, gridZ));
    if (!tile) return true;
    const gates = this.stateMachine.getSpineGates();
    if (!MapGridAndSpineBuilder.isSpineTilePassable(tile, gates)) return true;

    const localX = wx - gridX * TILE_WORLD_SIZE;
    const localZ = wz - gridZ * TILE_WORLD_SIZE;
    if (!this.isInsideTileWalkableBorder(tile, gridX, gridZ, localX, localZ, entityRadius)) {
      return true;
    }

    // Only walls carrying TOPOLOGY_MASK.PROJ block shots (chasm_pit and half_cover allow shots over)
    const compiled = this.getCompiledTileTopology(tile);
    if (
      compiled &&
      isLocalPointBlockedByTopology(
        compiled,
        localX,
        localZ,
        entityRadius,
        TOPOLOGY_MASK.PROJ,
        this.getActiveOpenTopologyFeatureIds(tile),
        this.getActiveClosedTopologyFeatureIds(tile)
      )
    ) {
      return true;
    }

    for (const obs of tile.obstacles) {
      if (!GameRoom.TALL_PROJECTILE_OBSTACLE_KINDS.has(obs.kind)) continue;
      if (obs.hp !== undefined && obs.hp <= 0) continue;
      if (ignoreObstacleId !== undefined && obs.id === ignoreObstacleId) continue;
      const dx = localX - obs.x;
      const dz = localZ - obs.z;
      const minR = obs.radius * (obs.scale ?? 1) + entityRadius;
      if (dx * dx + dz * dz < minR * minR) {
        return true;
      }
    }

    return false;
  }

  private hasConnectedNeighbor(gridX: number, gridZ: number, dir: CardinalDir): boolean {
    const tile = this.tiles.get(this.tileKey(gridX, gridZ));
    if (!tile || !tile.exits.includes(dir)) return false;

    const offsets: Record<CardinalDir, [number, number]> = {
      N: [0, -1],
      S: [0, 1],
      E: [1, 0],
      W: [-1, 0],
    };
    const [dx, dz] = offsets[dir];
    const neighbor = this.tiles.get(this.tileKey(gridX + dx, gridZ + dz));
    if (!neighbor) return false;
    return MapGridAndSpineBuilder.isEdgePassable(
      tile,
      neighbor,
      dir,
      this.stateMachine.getSpineGates()
    );
  }

  public computeOpenExits(teamFilter?: TeamId | null): OpenExitSlot[] {
    return this.placementSystem.computeValidOpenExits(
      this.tiles,
      this.stateMachine.getSpineGates(),
      teamFilter
    );
  }

  private computeSuperlatives(): MatchSuperlative[] {
    const players = Array.from(this.players.values()).map((p) => p.state);
    return computeMatchSuperlatives(players, this.activeBossId);
  }

  private updateTerritoryAndTurrets(dt: number): void {
    this.act1ScrollCooldown.crimson = Math.max(0, this.act1ScrollCooldown.crimson - dt);
    this.act1ScrollCooldown.cobalt = Math.max(0, this.act1ScrollCooldown.cobalt - dt);
    const res = stepTerritoryTick({
      dt,
      dripTimer: this.territoryDripTimer,
      tiles: this.tiles.values(),
      players: Array.from(this.players.values()).map((p) => p.state),
      enemies: Array.from(this.enemies.values()).filter((en) => !(en.spawnTimer && en.spawnTimer > 0)),
      elapsedSec: this.matchElapsedSeconds,
      aggression: this.heroAggression,
      pvpEnabled: this.pvpDamageEnabled,
    });
    this.territoryDripTimer = res.nextDripTimer;

    if (res.dripTriggered) {
      for (const p of this.players.values()) {
        const owned = res.tilesOwned[p.state.team];
        if (owned > 0) {
          const goldGain = owned * res.goldPerTile;
          const xpGain = owned * res.xpPerTile;
          p.state.gold += goldGain;
          this.teamGoldEarned[p.state.team] += goldGain;
          this.grantXp(p.state, xpGain);
          this.recomputeScore(p.state);
        }
      }
    }

    for (const lock of res.turretLocks) {
      const hero = this.players.get(lock.heroId)?.state;
      if (!hero) continue;
      this.emitSoundEvent({
        kind: 'turret_lock',
        x: hero.x,
        z: hero.z,
        playerId: hero.id,
      });
      const tgId = this.nextId('tg');
      this.telegraphs.set(tgId, {
        id: tgId,
        ownerId: lock.tile.id,
        kind: 'banner_turret',
        x: hero.x,
        z: hero.z,
        radius: 1.4,
        ttl: 0.45,
        maxTtl: 0.45,
        color: '#ef4444',
        tickTimer: 99,
        triggered: true,
      });
    }

    for (const shot of res.turretShots) {
      const dx = shot.targetX - shot.originX;
      const dz = shot.targetZ - shot.originZ;
      const dist = Math.max(0.01, Math.hypot(dx, dz));
      const id = this.nextId('proj');

      this.projectiles.set(id, {
        id,
        ownerId: `turret_${shot.tile.id}`,
        kind: 'turret_bolt',
        x: shot.originX,
        z: shot.originZ,
        vx: (dx / dist) * TURRET_BOLT_SPEED,
        vz: (dz / dist) * TURRET_BOLT_SPEED,
        aimAngle: Math.atan2(dx, dz),
        radius: 0.42,
        ttl: TURRET_BOLT_TTL,
        maxTtl: TURRET_BOLT_TTL,
        color: TEAM_COLORS[shot.owningTeam],
        damage: shot.damage,
        cause: { kind: 'turret', name: 'an enemy Ballista', team: shot.owningTeam },
        isEnemy: shot.targetKind === 'hero',
        targetTeam: shot.owningTeam === 'crimson' ? 'cobalt' : 'crimson',
        aoeRadius: 0,
        stunDuration: 0,
        knockback: 0,
        pierceLeft: 1,
        appliesBurn: false,
        appliesChill: shot.targetKind === 'hero',
        bossMultiplier: 1,
        hitIds: new Set(),
        homingTargetId: shot.targetId,
        homingTargetKind: shot.targetKind,
      });
    }
  }

  /**
   * Banner turret bolts home in on their target, so they can't be sidestepped:
   * the only escape is to leave turret range before the ballista fires.
   * Returns false when the bolt is used up.
   */
  private stepTurretBolt(proj: InternalProjectile, dt: number): boolean {
    let tx: number | null = null;
    let tz: number | null = null;
    let hitR = proj.radius + 0.55;
    const hero =
      proj.homingTargetKind === 'hero' && proj.homingTargetId
        ? this.players.get(proj.homingTargetId)?.state
        : undefined;
    const mob =
      proj.homingTargetKind === 'enemy' && proj.homingTargetId
        ? this.enemies.get(proj.homingTargetId)
        : undefined;
    if (hero) {
      if (hero.respawnTimer > 0 || hero.extracted || hero.isPlacingTile) return false;
      tx = hero.x;
      tz = hero.z;
    } else if (mob) {
      if (mob.hp <= 0) return false;
      tx = mob.x;
      tz = mob.z;
      hitR = proj.radius + 0.55 * mob.scale;
    }
    if (tx === null || tz === null) return false;

    const dx = tx - proj.x;
    const dz = tz - proj.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= hitR || dist <= TURRET_BOLT_SPEED * dt) {
      if (hero) {
        hero.activeBuffs.chilled = Math.max(hero.activeBuffs.chilled, 1.2);
        this.damagePlayer(hero, proj.damage, 'enemy', undefined, proj.cause ?? { kind: 'turret', name: 'an enemy Ballista' });
      } else if (mob) {
        this.damageEnemyByTurret(mob, proj.damage, proj.targetTeam === 'crimson' ? 'cobalt' : 'crimson');
      }
      return false;
    }
    proj.vx = (dx / dist) * TURRET_BOLT_SPEED;
    proj.vz = (dz / dist) * TURRET_BOLT_SPEED;
    proj.aimAngle = Math.atan2(dx, dz);
    proj.x += proj.vx * dt;
    proj.z += proj.vz * dt;
    return true;
  }

  /**
   * Turret bolt damage to a mob. A turret kill pays the owning team's nearest hero (within the farm
   * share radius) at the mob's tier, shared like any other kill. Nobody near: nobody gets paid.
   */
  private damageEnemyByTurret(enemy: InternalEnemy, amount: number, owningTeam: TeamId): void {
    if (enemy.leashing || enemy.isBoss) return;
    enemy.hp -= amount;
    if (!enemy.provoked) {
      enemy.provoked = true;
      if (enemy.state === 'idle' || enemy.state === 'return') enemy.state = 'chase';
    }
    this.pushFloatingEvent(enemy.x, enemy.z, `-${amount}`, '#fef3c7', 'enemy_hit', {
      targetId: enemy.id,
      amount,
    });
    if (enemy.hp <= 0) {
      this.enemies.delete(enemy.id);
      this.recordEnemyDeath(enemy);
      this.emitSoundEvent({ kind: 'enemy_death', x: enemy.x, z: enemy.z });
      let collector: PlayerState | null = null;
      let best: number = FARM_SHARE_CONFIG.radius;
      for (const p of this.players.values()) {
        const h = p.state;
        if (h.team !== owningTeam || h.respawnTimer > 0 || h.extracted) continue;
        const d = Math.hypot(h.x - enemy.x, h.z - enemy.z);
        if (d <= best) {
          best = d;
          collector = h;
        }
      }
      if (collector) {
        const tune = TILE_TIERS[(enemy.tier ?? 1) as DangerTier];
        this.awardSharedFarm(collector, enemy.x, enemy.z, tune.mobXp, tune.mobGold, enemy.lastHitAt, false, enemy.id);
      }
    }
  }

  private damageBannerByTileId(tileId: string, baseAmount: number, attacker: PlayerState): void {
    const amount = Math.round(baseAmount * (1 + skillMod(attacker, 'structurePct')));
    const tile = this.getTileById(tileId);
    if (!tile) return;

    const previousOwner = tile.owner;
    const res = damageTileBanner(tile, amount, attacker.team);
    if (!res.damaged) return;
    this.fow.recordCombatReveal(
      attacker.team === 'crimson' ? 'cobalt' : 'crimson',
      attacker.x,
      attacker.z,
      COMBAT_REVEAL_RADIUS,
      COMBAT_REVEAL_SEC
    );
    this.telemetry.recordHeroDamageDealt(
      attacker,
      this.matchElapsedSeconds,
      'spawner_banner',
      amount
    );

    const bx = tile.gridX * TILE_WORLD_SIZE + tile.bannerX;
    const bz = tile.gridZ * TILE_WORLD_SIZE + tile.bannerZ;
    this.pushFloatingEvent(bx, bz, `-${amount}`, TEAM_COLORS[attacker.team], 'enemy_hit', {
      targetId: tile.id,
      sourceId: attacker.id,
      amount,
    });

    if (res.flipped) {
      this.telemetry.recordEvent(
        this.matchElapsedSeconds,
        'BANNER_FLIPPED',
        attacker.id,
        attacker.team,
        tile.id,
        { tileName: tile.name }
      );
      attacker.gold += 35;
      attacker.bankedScore += 120;
      this.teamGoldEarned[attacker.team] += 35;
      this.teamBonusScore[attacker.team] += 150;
      this.grantXp(attacker, 50);
      this.recomputeScore(attacker);
      this.pushFloatingEvent(
        bx,
        bz,
        `${TEAM_NAMES[attacker.team]} CAPTURED ${tile.name.toUpperCase()}!`,
        TEAM_COLORS[attacker.team],
        'level'
      );
      this.setBanner(
        'TURF FLIPPED!',
        `${attacker.name} shattered the enemy banner and claimed ${tile.name} for ${TEAM_NAMES[attacker.team]}!`,
        attacker.team === 'crimson' ? 'crimson' : 'cyan'
      );
      if (tile.pokerRole === 'ace_landmark' || isWorldEchoId(tile.lateGameDynamic)) {
        this.narrator.onAceLandmarkFlip(
          attacker,
          previousOwner === 'crimson' || previousOwner === 'cobalt' ? previousOwner : undefined,
          tile.name
        );
      }
    }
  }

  private spawnFrontierPatrolWave(): boolean {
    const bfs = computeBfsDistances(this.tiles);
    if (bfs.size < 3) return false;
    const frontier = getOutermostFrontierTiles(this.tiles, bfs);
    if (frontier.length === 0) return false;

    const chosenTiles = frontier.length <= 2 ? frontier : [frontier[0], frontier[frontier.length - 1]];
    let spawnedAny = false;

    for (const tile of chosenTiles) {
      const waypoints = buildPathWaypointsToFountain(tile, this.tiles);
      const baseX = tile.gridX * TILE_WORLD_SIZE;
      const baseZ = tile.gridZ * TILE_WORLD_SIZE;
      const offsets: Array<[number, number, EnemyType]> = [
        [-2.2, 0, 'goblin'],
        [2.2, 0, 'goblin'],
        [0, 2.2, 'goblin_archer'],
      ];

      // Resolve direction from tile center toward the first exit waypoint so patrols spawn on
      // the exit-facing side whenever the tile center is blocked (e.g., an armed choke toll-boom).
      const firstWp = waypoints[0];
      let dirX = 0;
      let dirZ = 1;
      if (firstWp) {
        const dx = firstWp.x - baseX;
        const dz = firstWp.z - baseZ;
        const len = Math.hypot(dx, dz);
        if (len > 0.1) {
          dirX = dx / len;
          dirZ = dz / len;
        }
      }
      const perpX = -dirZ;
      const perpZ = dirX;
      const centerWalkable = this.isPointWalkable(baseX, baseZ, 0.55);

      const resolvePatrolSpawnSpot = (
        ox: number,
        oz: number,
        mobIndex: number
      ): [number, number] => {
        if (centerWalkable && this.isPointWalkable(baseX + ox, baseZ + oz, 0.55)) {
          return [baseX + ox, baseZ + oz];
        }
        const latSpread = mobIndex === 0 ? -1.8 : mobIndex === 1 ? 1.8 : 0;
        const forwardSteps = centerWalkable ? [0, 3.5, 6.0, 9.0, 12.0] : [3.5, 6.0, 9.0, 12.0, 0];
        const latCandidates = [latSpread, 0, -latSpread, 2.4, -2.4];
        for (const step of forwardSteps) {
          for (const lat of latCandidates) {
            const cx = Number((baseX + dirX * step + perpX * lat).toFixed(2));
            const cz = Number((baseZ + dirZ * step + perpZ * lat).toFixed(2));
            if (this.isPointWalkable(cx, cz, 0.55)) {
              return [cx, cz];
            }
          }
        }
        return [baseX, baseZ];
      };

      for (let i = 0; i < offsets.length; i++) {
        const [ox, oz, kind] = offsets[i];
        const [wx, wz] = resolvePatrolSpawnSpot(ox, oz, i);
        this.queueSpawnPortal(kind, wx, wz, null, waypoints);
        spawnedAny = true;
      }
    }

    if (spawnedAny) {
      this.pushFloatingEvent(0, 0, 'LIVING LANES: PATROL WAVE!', '#38bdf8', 'status');
      this.setBanner(
        'LIVING LANES — PATROL WAVE!',
        'Neutral frontier warbands are marching inward along connected lanes toward the Central Fountain!',
        'cyan'
      );
    }
    return spawnedAny;
  }

  private updateObjectivesAndMiniboss(dt: number): void {
    // 1. Spawn scheduled contested objectives at 2:00 / 4:00 / 6:00 (with 20s global telegraph)
    if (!this.activeObjective && this.spawnedObjectiveIndex < OBJECTIVE_TIMES.length) {
      const targetSec = OBJECTIVE_TIMES[this.spawnedObjectiveIndex];
      if (this.matchElapsedSeconds >= targetSec - OBJECTIVE_TELEGRAPH_SEC) {
        const bfs = computeBfsDistances(this.tiles);
        const objTile = selectObjectiveTile(this.tiles, bfs);
        if (objTile) {
          const kind = OBJECTIVE_KINDS[this.spawnedObjectiveIndex % OBJECTIVE_KINDS.length];
          const lockedDeckId = this.deckManager.getLockedDeckId();
          const obj = createObjectiveCountdown(this.nextId('obj'), kind, objTile, lockedDeckId);
          this.activeObjective = obj;
          this.lastObjectiveHitTeam = null;
          this.objectiveTwistPulseTimer = 0;
          this.spawnedObjectiveIndex += 1;
          this.narrator.onObjectiveWarning(kind);

          const tgId = this.nextId('tg');
          this.telegraphs.set(tgId, {
            id: tgId,
            ownerId: obj.id,
            kind: 'objective_beacon',
            x: obj.x,
            z: obj.z,
            radius: 5.5,
            ttl: OBJECTIVE_TELEGRAPH_SEC,
            maxTtl: OBJECTIVE_TELEGRAPH_SEC,
            color: '#fbbf24',
            tickTimer: 99,
            triggered: false,
          });
          this.setBanner(
            `CONTESTED OBJECTIVE IN 25s: ${obj.name.toUpperCase()}!`,
            `${obj.description} Manifesting at ${objTile.name} (${objTile.gridX}, ${objTile.gridZ})!`,
            'gold'
          );
        }
      }
    }

    if (this.spawnedObjectiveIndex < OBJECTIVE_TIMES.length) {
      this.nextObjectiveSec = Math.max(
        0,
        OBJECTIVE_TIMES[this.spawnedObjectiveIndex] - this.matchElapsedSeconds
      );
    } else {
      this.nextObjectiveSec = 0;
    }

    if (this.activeObjective) {
      if (stepObjectiveCountdown(this.activeObjective, dt)) {
        const obj = this.activeObjective;
        const twist = getDeckObjectiveTwist(this.deckManager.getLockedDeckId());
        this.objectiveTwistPulseTimer = twist.pulseIntervalSec;
        this.telemetry.recordEvent(
          this.matchElapsedSeconds,
          'OBJECTIVE_SPAWNED',
          undefined,
          undefined,
          obj.tileId,
          { objectiveId: obj.id, kind: obj.kind, name: obj.name, deckTwistId: twist.id }
        );
        this.pushFloatingEvent(obj.x, obj.z, `${obj.name.toUpperCase()} LIVE!`, '#fde047', 'level');
        this.setBanner(
          `OBJECTIVE LIVE: ${obj.name.toUpperCase()}!`,
          `${twist.label}: ${twist.summary}`,
          'gold'
        );
      } else if (this.activeObjective.status === 'active') {
        this.tickActiveObjectiveDeckTwist(dt);
      }
    }

    // 2. Act 3 World Boss Telegraph (11:45 / 705s or Early Crucible Ignition) + Spawn (12:00 / 720s or Ignition + 15s)
    const effectiveBossSpawnSec = Math.min(
      MINIBOSS_SPAWN_SEC,
      this.stateMachine.getEffectiveAct3StartSec()
    );
    if (
      !this.miniboss.spawned &&
      !this.minibossTelegraphed &&
      this.matchElapsedSeconds >= effectiveBossSpawnSec - MINIBOSS_TELEGRAPH_SEC
    ) {
      this.minibossTelegraphed = true;
      this.syncActiveBossForDeck();
      this.fow.triggerBossArenaWarningReveal(
        0,
        0,
        BOSS_ARENA_WARNING_DURATION_SEC,
        BOSS_ARENA_WARNING_VISION_RADIUS
      );
      const bossDef = getWorldBossById(this.activeBossId);
      this.narrator.onMinibossSpawn(bossDef.id);
      for (const spec of buildBossArenaPreviewSpecs(bossDef.id, 0, 0)) {
        const tgId = this.nextId('tg');
        this.telegraphs.set(tgId, {
          id: tgId,
          ownerId: 'crucible_boss_telegraph',
          kind: spec.kind,
          x: spec.x,
          z: spec.z,
          radius: spec.radius,
          angle: spec.angle,
          length: spec.length,
          ttl: MINIBOSS_TELEGRAPH_SEC,
          maxTtl: MINIBOSS_TELEGRAPH_SEC,
          color: spec.color,
          tickTimer: 99,
          triggered: false,
        });
      }
    }
    if (!this.miniboss.spawned && this.matchElapsedSeconds >= effectiveBossSpawnSec) {
      this.spawnMiniboss(0, 0);
    }

    // 3. Captain's Boarding Pass pickup / carrier sync
    const passState = {
      carrierId: this.boardingPassCarrierId,
      pos: this.boardingPassPos,
    };
    const pickedBy = stepBoardingPassPickup(
      passState,
      Array.from(this.players.values()).map((p) => p.state)
    );
    this.boardingPassCarrierId = passState.carrierId;
    this.boardingPassPos = passState.pos;
    if (pickedBy) {
      this.narrator.onBoardingPass('pickup');
      this.telemetry.recordEvent(
        this.matchElapsedSeconds,
        'BOARDING_PASS_TRANSFERRED',
        pickedBy.id,
        pickedBy.team
      );
      this.pushFloatingEvent(
        pickedBy.x,
        pickedBy.z,
        'BOARDING PASS CLAIMED!',
        '#fde047',
        'level'
      );
      this.setBanner(
        'CAPTAIN’S BOARDING PASS CLAIMED!',
        `${pickedBy.name} (${TEAM_NAMES[pickedBy.team]}) holds the Pass — Zeppelin Extraction speed DOUBLED (3.5s)!`,
        pickedBy.team === 'crimson' ? 'crimson' : 'cyan'
      );
    }
  }

  private damageActiveObjective(amount: number, attacker: PlayerState): void {
    if (!this.activeObjective || this.activeObjective.status !== 'active') return;
    if (this.activeObjective.hp <= 0) return;

    const dealt = Math.min(this.activeObjective.hp, Math.max(0, Math.round(amount)));
    this.activeObjective.hp = Math.max(0, this.activeObjective.hp - dealt);
    this.activeObjective.damageByTeam[attacker.team] += dealt;
    this.lastObjectiveHitTeam = attacker.team;
    const bothTeamsDamaged =
      this.activeObjective.damageByTeam.crimson > 0 &&
      this.activeObjective.damageByTeam.cobalt > 0;
    this.telemetry.recordHeroDamageDealt(
      attacker,
      this.matchElapsedSeconds,
      'objective',
      dealt,
      {
        objectiveId: this.activeObjective.id,
        bothTeamsDamagedObjective: bothTeamsDamaged,
      }
    );
    this.pushFloatingEvent(
      this.activeObjective.x,
      this.activeObjective.z,
      `-${dealt}`,
      TEAM_COLORS[attacker.team],
      'enemy_hit',
      { targetId: this.activeObjective.id, sourceId: attacker.id, amount: dealt }
    );

    if (this.activeObjective.hp <= 0) {
      const completed = this.activeObjective;
      const winningTeam = determineObjectiveWinner(completed, this.lastObjectiveHitTeam);
      const reward = computeDeckObjectiveReward(this.deckManager.getLockedDeckId());
      this.activeObjective = null;
      this.objectiveTwistPulseTimer = 0;
      this.teamBonusScore[winningTeam] += 300;
      this.teamGoldEarned[winningTeam] += reward.teamGoldBonus;
      this.narrator.onObjectiveCompleted({
        winningTeam,
        damageByTeam: { ...completed.damageByTeam },
      });

      for (const p of this.players.values()) {
        if (p.state.team === winningTeam) {
          p.state.gold += reward.goldPerHero;
          p.state.activeBuffs.damage = Math.max(p.state.activeBuffs.damage, reward.damageBuffSec);
          p.state.activeBuffs.speed = Math.max(p.state.activeBuffs.speed, reward.speedBuffSec);
          if (reward.shieldBuffSec > 0) {
            p.state.activeBuffs.shield = Math.max(p.state.activeBuffs.shield, reward.shieldBuffSec);
          }
          this.grantXp(p.state, reward.xpPerHero);
          this.recomputeScore(p.state);
        }
      }

      const shieldSummary = reward.shieldBuffSec > 0 ? `, +${reward.shieldBuffSec}s Shield` : '';
      this.pushFloatingEvent(
        completed.x,
        completed.z,
        `${TEAM_NAMES[winningTeam]} CLAIMED ${completed.name.toUpperCase()}!`,
        TEAM_COLORS[winningTeam],
        'level'
      );
      this.setBanner(
        'OBJECTIVE SECURED!',
        `${TEAM_NAMES[winningTeam]} defeated ${completed.name} (${reward.twist.label})! (+${reward.goldPerHero}g, +${reward.xpPerHero} XP, +${reward.damageBuffSec}s Fury, +${reward.speedBuffSec}s Haste${shieldSummary})`,
        winningTeam === 'crimson' ? 'crimson' : 'cyan'
      );
    }
  }

  /**
   * Ticks deck-divergent Gotcha `barricade` tactical effects (Ironpeak scorch aura,
   * Frostpeak chill shatter on expiry, Emerald Weald FoW briar cover & barbs, Sunken knockback pulses).
   */
  private updateActiveEventBarricades(dt: number): void {
    if (this.activeEventBarricades.length === 0) return;
    for (let i = this.activeEventBarricades.length - 1; i >= 0; i--) {
      const bar = this.activeEventBarricades[i];
      const spec = getDeckBarricadeSpec(bar.deckId);
      bar.remainingSec -= dt;
      bar.tickTimer -= dt;

      if (bar.remainingSec <= 0) {
        if (bar.brushFeatureId) {
          this.tileFeatureSystem.removeTemporaryBrush(bar.brushFeatureId);
        }
        if (spec.twistKind === 'frostpeak_chill_shatter') {
          const owner = this.players.get(bar.ownerId)?.state;
          const shatterR = spec.shatterRadius ?? 5.5;
          const shatterChill = spec.shatterChillSec ?? 3.0;
          const shatterMobDmg = spec.shatterMobDamage ?? 38;
          this.spawnVisualEffect(bar.ownerId, 'frost_nova', bar.x, bar.z, 0, shatterR, spec.accentColor);
          for (const other of this.players.values()) {
            const s = other.state;
            if (s.team === bar.team || s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
            if (Math.hypot(s.x - bar.x, s.z - bar.z) <= shatterR) {
              // Canonical CHILL_SLOW_MULT (0.72)
              s.activeBuffs.chilled = Math.max(s.activeBuffs.chilled, shatterChill);
            }
          }
          for (const en of Array.from(this.enemies.values())) {
            if (Math.hypot(en.x - bar.x, en.z - bar.z) <= shatterR) {
              if (owner) {
                this.chillEnemy(en, owner, shatterChill);
                this.damageEnemy(en, shatterMobDmg, owner, false);
              } else {
                en.chilled = true;
                en.chillTimer = Math.max(en.chillTimer ?? 0, shatterChill);
                en.slowed = true;
                en.slowTimer = Math.max(en.slowTimer, shatterChill);
              }
            }
          }
          this.pushFloatingEvent(bar.x, bar.z, 'Glacial Bulwark Shatter!', spec.accentColor, 'status');
        }
        this.activeEventBarricades.splice(i, 1);
        continue;
      }

      if (bar.tickTimer <= 0 && spec.twistKind !== 'frostpeak_chill_shatter') {
        bar.tickTimer += spec.pulseIntervalSec;
        this.applyEventBarricadePulse(bar, spec);
      }
    }
  }

  private applyEventBarricadePulse(
    bar: {
      ownerId: string;
      team: TeamId;
      x: number;
      z: number;
    },
    spec: ReturnType<typeof getDeckBarricadeSpec>
  ): void {
    const owner = this.players.get(bar.ownerId)?.state;
    if (spec.twistKind === 'ironpeak_scorch') {
      this.spawnVisualEffect(bar.ownerId, 'fireball', bar.x, bar.z, 0, spec.radius, spec.accentColor, 0.22);
      for (const en of Array.from(this.enemies.values())) {
        if (Math.hypot(en.x - bar.x, en.z - bar.z) > spec.radius) continue;
        en.burning = true;
        en.burnTimer = Math.max(en.burnTimer, 1.5);
        if (owner) {
          this.damageEnemy(en, spec.mobDamage, owner, false);
        } else {
          en.hp = en.isBoss ? Math.max(1, en.hp - spec.mobDamage) : en.hp - spec.mobDamage;
        }
      }
      for (const other of this.players.values()) {
        const s = other.state;
        if (s.team === bar.team || s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
        if (Math.hypot(s.x - bar.x, s.z - bar.z) > spec.radius) continue;
        if (owner && canHeroDamageHero(owner, s, this.pvpDamageEnabled) && spec.heroDamage > 0) {
          this.damagePlayer(s, spec.heroDamage, 'enemy', owner, {
            kind: 'hazard',
            name: 'a Slag-Iron Bulkhead',
          });
        }
      }
    } else if (spec.twistKind === 'weald_fow_briar') {
      for (const en of Array.from(this.enemies.values())) {
        if (Math.hypot(en.x - bar.x, en.z - bar.z) > spec.radius) continue;
        if (owner) {
          this.damageEnemy(en, spec.mobDamage, owner, false);
        }
      }
    } else if (spec.twistKind === 'sunken_knockback_pulse') {
      this.spawnVisualEffect(bar.ownerId, 'frost_nova', bar.x, bar.z, 0, spec.radius, spec.accentColor, 0.24);
      const mobKb = spec.mobKnockbackDist ?? 3.8;
      const heroKb = spec.heroKnockbackDist ?? 4.2;
      for (const en of Array.from(this.enemies.values())) {
        if (Math.hypot(en.x - bar.x, en.z - bar.z) > spec.radius) continue;
        const dx = en.x - bar.x;
        const dz = en.z - bar.z;
        const len = Math.hypot(dx, dz) || 1;
        applyClampedKnockback(en, dx / len, dz / len, mobKb, 0.45, (wx, wz, r) =>
          this.isPointWalkable(wx, wz, r)
        );
        if (owner) {
          this.chillEnemy(en, owner, spec.chillSec);
          this.damageEnemy(en, spec.mobDamage, owner, false);
        }
      }
      for (const other of this.players.values()) {
        const s = other.state;
        if (s.team === bar.team || s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
        if (Math.hypot(s.x - bar.x, s.z - bar.z) > spec.radius) continue;
        this.pushHeroRadial(s, bar.x, bar.z, heroKb, false);
        // Canonical CHILL_SLOW_MULT (0.72)
        s.activeBuffs.chilled = Math.max(s.activeBuffs.chilled, spec.chillSec);
        if (owner && canHeroDamageHero(owner, s, this.pvpDamageEnabled) && spec.heroDamage > 0) {
          this.damagePlayer(s, spec.heroDamage, 'enemy', owner, {
            kind: 'hazard',
            name: 'a Barnacled Sea-Gate',
          });
        }
      }
    }
  }

  /**
   * Pulses the active Act 2 Global Objective's deck-native tactical hazard aura while live.
   */
  private tickActiveObjectiveDeckTwist(dt: number): void {
    const obj = this.activeObjective;
    if (!obj || obj.status !== 'active') return;
    const twist = getDeckObjectiveTwist(this.deckManager.getLockedDeckId());
    this.objectiveTwistPulseTimer -= dt;
    if (this.objectiveTwistPulseTimer > 0) return;
    this.objectiveTwistPulseTimer += twist.pulseIntervalSec;

    let affectedAny = false;
    for (const pl of this.players.values()) {
      const s = pl.state;
      if (s.respawnTimer > 0 || s.extracted || s.isPlacingTile) continue;
      if (Math.hypot(s.x - obj.x, s.z - obj.z) > twist.auraRadius) continue;
      affectedAny = true;

      if (twist.appliesRevealSec > 0) {
        this.revealHero(s.id, twist.appliesRevealSec);
        if ((s.stealthTimer ?? 0) > 0) s.stealthTimer = 0;
      }
      if (twist.appliesChillSec > 0) {
        // Canonical CHILL_SLOW_MULT (0.72)
        s.activeBuffs.chilled = Math.max(s.activeBuffs.chilled, twist.appliesChillSec);
      }
      if (twist.knockbackDist > 0) {
        this.pushHeroRadial(s, obj.x, obj.z, twist.knockbackDist, false);
      }
      if (twist.hazardDamage > 0) {
        this.damagePlayer(s, twist.hazardDamage, 'enemy', undefined, {
          kind: 'hazard',
          name: twist.label,
        });
      }
    }

    if (affectedAny) {
      this.pushFloatingEvent(obj.x, obj.z, `${twist.label}!`, twist.color, 'status');
    }
  }

  private getCurrentTeamScores(): Record<TeamId, number> {
    const scores: Record<TeamId, number> = {
      crimson: this.teamBonusScore.crimson,
      cobalt: this.teamBonusScore.cobalt,
    };
    for (const p of this.players.values()) {
      scores[p.state.team] += p.state.score.totalScore;
    }
    return scores;
  }

  private buildMatchState(forTeam?: TeamId): MatchState {
    return buildMatchStateSnapshot({
      forTeam,
      players: Array.from(this.players.values(), (p) => p.state),
      tiles: this.tiles.values(),
      teamBonusScore: this.teamBonusScore,
      teamGoldEarned: this.teamGoldEarned,
      matchActPhase: this.matchActPhase,
      matchElapsedSeconds: this.matchElapsedSeconds,
      fastMatch: this.fastMatch,
      winnerTeam: this.winnerTeam,
      winReason: this.winReason,
      activeBossId: this.activeBossId,
      spineGates: this.stateMachine.getSpineGates(),
      activeObjective: this.activeObjective,
      nextObjectiveSec: this.nextObjectiveSec,
      nextPatrolSec: this.nextPatrolSec,
      miniboss: this.miniboss,
      boardingPassCarrierId: this.boardingPassCarrierId,
      boardingPassPos: this.boardingPassPos,
      zeppelin: this.zeppelin,
      zeppelinChannelHeroId: this.zeppelinChannelHeroId,
      zeppelinChannelTeam: this.zeppelinChannelTeam,
      zeppelinChannelProgress: this.zeppelinChannelProgress,
      zeppelinChannelDuration: this.zeppelinChannelDuration,
      lockedDeckId: this.deckManager.getLockedDeckId(),
      aceRumors: this.aceRumors,
      boardingWindowSec: this.boardingWindowSec,
      bossSlayerTeam: this.bossSlayerTeam,
      grommakSlayerTeam: this.grommakSlayerTeam,
      act3ScheduledSec: this.stateMachine.getEffectiveAct3StartSec(),
      earlyCrucibleIgnited: this.stateMachine.isEarlyCrucibleIgnited(),
      crucibleTelegraphSec: this.stateMachine.getCrucibleTelegraphRemaining(this.matchElapsedSeconds),
    });
  }

  public getSnapshot(forTeam?: TeamId): WorldSnapshot {
    const effectiveForTeam = this.phase === 'gameover' ? undefined : forTeam;
    const gates = this.stateMachine.getSpineGates();
    let draftTeamLock: TeamId | null = null;
    if (this.phase === 'opening_draft' && this.openingDraft.currentPickerId) {
      draftTeamLock = this.players.get(this.openingDraft.currentPickerId)?.state.team ?? null;
    }

    const rawSnapshot: WorldSnapshot = {
      roomCode: this.roomCode,
      phase: this.phase,
      countdownSeconds: Math.max(0, Number(this.countdownSeconds.toFixed(1))),
      matchElapsedSeconds: Math.floor(this.matchElapsedSeconds),
      maxMapTiles: MAX_MAP_TILES,
      lockedDeckId: this.deckManager.getLockedDeckId(),
      lockedDeckName: this.deckManager.getLockedDeckName(),
      activeBossId: this.activeBossId,
      deckRemainingCount: this.deckManager.getRemainingCount(),
      deckTotalCount: this.deckManager.getTotalCount(),
      deckVote: this.deckManager.getVoteState(),
      openingDraft: {
        ...this.openingDraft,
        secondsRemaining: Math.max(0, Number(this.openingDraft.secondsRemaining.toFixed(1))),
        aiRevealSeconds: Math.max(0, Number(this.openingDraft.aiRevealSeconds.toFixed(1))),
      },
      players: Array.from(this.players.values()).map((p) => p.state),
      tilesRevision: this.getTilesRevision(),
      // Always complete here (tests, telemetry); broadcastSnapshot drops static tiles from the wire.
      tiles: Array.from(this.tiles.values()),
      tileLive: this.buildTileLive(),
      tileFeatureLive: this.buildTileFeatureLive(),
      openExits: this.computeOpenExits(draftTeamLock),
      tileEnvyIntel: this.placementSystem.computeTileEnvyIntel(
        this.tiles.values(),
        this.shrines.values(),
        this.enemies.values(),
        gates,
        this.activeWaystoneTileId
      ),
      resources: Array.from(this.resources.values()),
      shrines: Array.from(this.shrines.values()),
      tileFeatures: Array.from(this.tileFeatures.values()),
      spawners: serializeSpawnersForSnapshot(this.spawners.values()),
      enemies: serializeEnemiesForSnapshot(this.enemies.values()),
      projectiles: serializeProjectilesForSnapshot(this.projectiles.values()),
      telegraphs: serializeTelegraphsForSnapshot(this.telegraphs.values()),
      loot: Array.from(this.loot.values()),
      floatingEvents: this.floatingEvents,
      soundEvents: this.soundEvents,
      nextWaystoneSeconds: Math.ceil(this.nextWaystoneSeconds),
      activeWaystoneTileId: this.activeWaystoneTileId,
      miniboss: this.miniboss,
      zeppelin: this.zeppelin,
      matchState: this.buildMatchState(effectiveForTeam),
      banner: this.banner,
      superlatives: this.computeSuperlatives(),
      ...(this.tickDeadEnemyIds.length > 0 ? { deadEnemyIds: [...this.tickDeadEnemyIds] } : {}),
    };

    if (!effectiveForTeam) {
      return rawSnapshot;
    }

    this.ensureFowSynced(0);
    this.getTeamTilesPayloadAndRevision(effectiveForTeam);
    return this.fow.filterSnapshotForTeam(effectiveForTeam, rawSnapshot, rawSnapshot.players, {
      deadEnemyIds: this.tickDeadEnemyIds,
      deadEnemyPositions: this.tickDeadEnemyPositions,
      brushRevealTimers: this.brushRevealTimers,
      spineGates: gates,
    });
  }

  private computeTilesSignature(): string {
    return computeStaticTilesSignature(this.tiles.values(), this.tileFeatures.values());
  }

  private buildTileLive(): TileLiveState[] {
    return buildTileLiveStates(this.tiles.values());
  }

  private buildTileFeatureLive(): TileFeatureLiveState[] {
    return buildTileFeatureLiveStates(this.tileFeatures.values());
  }

  /** Bumps `tilesRevision` when static tile data changed since the last check; marks a `tiles_sync` as owed. */
  private refreshTilesRevision(): void {
    const sig = this.computeTilesSignature();
    if (sig === this.tilesSignature) return;
    this.tilesSignature = sig;
    this.tilesRevision += 1;
    this.tilesSyncPending = true;
  }

  public getTilesRevision(): number {
    this.refreshTilesRevision();
    return this.tilesRevision;
  }

  private ensureFowSynced(dt: number): void {
    const rawTilesRev = this.getTilesRevision();
    const gates = this.stateMachine.getSpineGates();
    let dynObsCount = 0;
    for (const t of this.tiles.values()) {
      dynObsCount += t.obstacles.length;
    }
    for (const f of this.tileFeatures.values()) {
      if (f.kind === 'toppling_statue') {
        dynObsCount += f.hp <= 0 ? 2 : 1;
      }
    }
    const icePillars = this.getCrucibleIcePillars();
    dynObsCount += icePillars.length;
    const dynamicObs = icePillars.map((p) => ({
      x: p.x,
      z: p.z,
      radius: p.radius,
      kind: 'glacial_pillar' as const,
      hp: p.hp,
    }));
    if (
      this.fowLosTilesRevision !== rawTilesRev ||
      this.fowLastDrawbridgeLowered !== gates.drawbridgeLowered ||
      this.fowLastDynamicObstacleCount !== dynObsCount
    ) {
      this.fow.rebuildLosBlockedGrid(
        this.tiles,
        gates,
        dynamicObs,
        undefined,
        this.openTopologyFeatureIds,
        this.closedTopologyFeatureIds
      );
      this.fowLosTilesRevision = rawTilesRev;
      this.fowLastDrawbridgeLowered = gates.drawbridgeLowered;
      this.fowLastDynamicObstacleCount = dynObsCount;
    }

    const playerStates = Array.from(this.players.values()).map((pl) => pl.state);
    const featureOwnerTeamById = this.tileFeatureSystem.buildFeatureOwnerTeamMap();

    const mapValues = <T>(map: Map<unknown, T>): Iterable<T> => ({
      [Symbol.iterator]: () => map.values(),
    });

    const commonInputs = {
      players: playerStates,
      tiles: this.tiles,
      spineGates: gates,
      telegraphs: mapValues(this.telegraphs),
      tileFeatures: mapValues(this.tileFeatures),
      featureOwnerTeamById,
      spawners: mapValues(this.spawners),
      shrines: mapValues(this.shrines),
      resources: mapValues(this.resources),
      nowSec: this.matchElapsedSeconds,
      dt,
    };

    this.fow.updateTeamVision('crimson', commonInputs);
    this.fow.updateTeamVision('cobalt', commonInputs);
  }

  private getTeamTilesPayloadAndRevision(forTeam: TeamId): TilesSyncPayload {
    const filtered = this.fow.filterTilesForTeam(
      forTeam,
      this.tiles,
      this.tileFeatures.values(),
      this.stateMachine.getSpineGates()
    );
    const sig = computeStaticTilesSignature(filtered.tiles, filtered.tileFeatures);
    if (sig !== this.lastTeamTilesSignature[forTeam]) {
      this.lastTeamTilesSignature[forTeam] = sig;
      this.fow.bumpTilesRevision(forTeam);
    }
    let rev = this.fow.getTilesRevision(forTeam);
    if (rev <= 0) {
      rev = this.fow.bumpTilesRevision(forTeam);
    }
    return {
      tiles: filtered.tiles,
      tileFeatures: filtered.tileFeatures,
      revision: rev,
    };
  }

  private recordEnemyDeath(enemy: InternalEnemy): void {
    this.tickDeadEnemyIds.push(enemy.id);
    this.tickDeadEnemyPositions.set(enemy.id, { x: enemy.x, z: enemy.z });
  }

  private areTilesOrthogonallyConnected(a: TileData, b: TileData): boolean {
    const dx = b.gridX - a.gridX;
    const dz = b.gridZ - a.gridZ;
    if (Math.abs(dx) + Math.abs(dz) !== 1) return false;
    const dir: CardinalDir = dx === 1 ? 'E' : dx === -1 ? 'W' : dz === 1 ? 'S' : 'N';
    return a.exits.includes(dir) && b.exits.includes(oppositeDir(dir));
  }

  private hasConnectedSameBiomeNeighbor(tile: TileData): boolean {
    for (const dir of tile.exits) {
      const nb = this.tiles.get(
        this.tileKey(
          tile.gridX + (dir === 'E' ? 1 : dir === 'W' ? -1 : 0),
          tile.gridZ + (dir === 'S' ? 1 : dir === 'N' ? -1 : 0)
        )
      );
      if (nb && nb.biome === tile.biome && nb.exits.includes(oppositeDir(dir))) {
        return true;
      }
    }
    return false;
  }

  private applyHostileCombatModifiers(
    deckId: DeckThemeId,
    enemyKind: EnemyType,
    targetHero: PlayerState,
    isHexOrSpecial: boolean,
    isElite?: boolean,
    affix?: EnemyEliteAffix,
    sourceX?: number,
    sourceZ?: number
  ): void {
    applyDeckEnemyCombatModifier(deckId, enemyKind, targetHero, isHexOrSpecial, {
      isElite,
      sourceX,
      sourceZ,
      applyDamage: (hero, amount, label) => {
        this.damagePlayer(hero, Math.max(1, Math.round(amount)), 'enemy', undefined, {
          kind: 'hazard',
          name: label ?? 'Deck Affliction',
        });
      },
      pullToward: (hero, ox, oz, pullDist) => {
        const dx = ox - hero.x;
        const dz = oz - hero.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.2) {
          const step = Math.min(pullDist, dist - 0.5);
          if (step > 0) {
            const nx = hero.x + (dx / dist) * step;
            const nz = hero.z + (dz / dist) * step;
            if (this.isPointWalkable(nx, nz, 0.45)) {
              hero.x = nx;
              hero.z = nz;
            }
          }
        }
      },
      pushFloatingText: (x, z, text, color) => {
        this.pushFloatingEvent(x, z, text, color, 'status');
      },
    });
    if (affix) {
      applyEliteAffixEffect(affix, null, targetHero, { trigger: 'on_attack' });
    }
  }

  public buildTilesSyncPayload(forTeam?: TeamId): TilesSyncPayload {
    this.refreshTilesRevision();
    if (forTeam) {
      this.ensureFowSynced(0);
      return this.getTeamTilesPayloadAndRevision(forTeam);
    }
    return {
      tiles: Array.from(this.tiles.values()),
      tileFeatures: Array.from(this.tileFeatures.values()),
      revision: this.tilesRevision,
    };
  }

  public broadcastSnapshot(): void {
    this.refreshTilesRevision();

    if (this.phase === 'lobby' || this.phase === 'deck_vote' || this.phase === 'gameover') {
      if (this.tilesSyncPending) {
        this.tilesSyncPending = false;
        this.io.to(this.roomCode).emit(TILES_SYNC_EVENT, this.buildTilesSyncPayload());
      }
      const snapshot = this.getSnapshot();
      if (SNAPSHOT_INCLUDES_STATIC_TILES) {
        this.io.to(this.roomCode).emit('world_snapshot', snapshot);
      } else {
        const { tiles: _tiles, tileFeatures: _tileFeatures, ...wire } = snapshot;
        const wireSnapshot: WorldSnapshotWire = wire;
        this.io.to(this.roomCode).emit('world_snapshot', wireSnapshot);
      }
      this.tickDeadEnemyIds = [];
      this.tickDeadEnemyPositions.clear();
      return;
    }

    this.ensureFowSynced(0);
    this.tilesSyncPending = false;

    const humansByTeam: Record<TeamId, InternalPlayer[]> = { crimson: [], cobalt: [] };
    for (const p of this.players.values()) {
      if (!p.state.isBot && p.socketId) {
        humansByTeam[p.state.team].push(p);
      }
    }

    for (const team of ['crimson', 'cobalt'] as const) {
      const teamHumans = humansByTeam[team];
      if (teamHumans.length === 0) continue;

      const teamTilesPayload = this.getTeamTilesPayloadAndRevision(team);
      const teamSnap = this.getSnapshot(team);

      if (teamTilesPayload.revision !== this.lastEmittedTeamTilesRev[team]) {
        this.lastEmittedTeamTilesRev[team] = teamTilesPayload.revision;
        for (const p of teamHumans) {
          if (p.socketId) {
            this.io.to(p.socketId).emit(TILES_SYNC_EVENT, teamTilesPayload);
          }
        }
      }

      if (SNAPSHOT_INCLUDES_STATIC_TILES) {
        for (const p of teamHumans) {
          if (p.socketId) this.io.to(p.socketId).emit('world_snapshot', teamSnap);
        }
      } else {
        const { tiles: _tiles, tileFeatures: _tileFeatures, ...wire } = teamSnap;
        const wireSnapshot: WorldSnapshotWire = wire;
        for (const p of teamHumans) {
          if (p.socketId) this.io.to(p.socketId).emit('world_snapshot', wireSnapshot);
        }
      }
    }

    this.tickDeadEnemyIds = [];
    this.tickDeadEnemyPositions.clear();
  }
}
