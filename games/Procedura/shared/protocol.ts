export { HERO_ROSTER, HERO_LIST, HERO_CLASSES } from './heroData.js';
export type {
  HeroId,
  HeroClass,
  HeroMetadata,
  AbilityCastMode,
  AbilityDescriptor,
} from './heroData.js';
import type { HeroId } from './heroData.js';
import { TILE_SIZE } from './balance/world.js';
import type { WorldBossId, WorldEchoId } from './worldBosses.js';
export type { WorldBossId, WorldEchoId };

export type CardinalDir = 'N' | 'E' | 'S' | 'W';

export type TeamId = 'crimson' | 'cobalt';
export type TileOwner = 'neutral' | TeamId;
export type TileCollapseState = 'safe' | 'warning' | 'collapsed';
export type MatchActPhase =
  | 'ACT1_LAND_GRAB'
  | 'ACT2_TURF_WAR'
  | 'ACT3_EXTRACTION'
  | 'FINISHED';

export type ObjectiveKind = 'tax_carriage' | 'alchemical_vault' | 'cursed_idol';

export interface TeamState {
  id: TeamId;
  name: string;
  color: string;
  score: number;
  tilesOwned: number;
  kills: number;
  goldEarned: number;
}

export interface ObjectiveState {
  id: string;
  kind: ObjectiveKind;
  name: string;
  description: string;
  status: 'countdown' | 'active';
  tileId: string;
  gridX: number;
  gridZ: number;
  x: number;
  z: number;
  countdownSeconds: number;
  hp: number;
  maxHp: number;
  damageByTeam: Record<TeamId, number>;
  /** Deck-native Act 2 Global Objective tactical twist metadata (PRO-14 / WLD-2). */
  deckTwistId?: string;
  deckTwistLabel?: string;
  deckTwistSummary?: string;
}

export interface BoardingPassState {
  carrierId: string | null;
  pos: { x: number; y: number; z: number } | null;
}

export interface ZeppelinChannelState {
  active: boolean;
  channelingHeroId: string | null;
  channelingTeam: TeamId | null;
  progress: number;
  duration: number;
}

export interface SpineGateState {
  drawbridgeLowered: boolean;
  drawbridgeDropProgress: number; // 0 (raised/impassable) .. 1 (lowered/open)
  bossTransitionUnlocked: boolean;
  zeppelinUnlocked: boolean;
  btBossDamageByTeam: Record<TeamId, number>;
  btBossAdvantageTeam: TeamId | null;
}

export interface TileEnvyLandmark {
  tileId: string;
  gridX: number;
  gridZ: number;
  team: TeamId;
  kind: 'rare_shrine' | 'high_tier_chest' | 'miniboss';
  label: string;
}

export type PokerCardRole = 'suit_workhorse' | 'face_geometry' | 'ace_landmark';

export interface WorldEchoState {
  id: WorldEchoId;
  name: string;
  shortLabel: string;
  effectSummary: string;
  icon?: string;
  accentColor?: string;
  tileId: string;
  gridX: number;
  gridZ: number;
  owner: TileOwner;
  active: boolean;
}

export interface AceRumorPing {
  id: string;
  aceId: WorldEchoId;
  cardName: string;
  placedByTeam: TeamId;
  gridX: number;
  gridZ: number;
  accentColor: string;
  createdAtSec: number;
  expiresAtSec: number;
}

export interface MatchState {
  phase: MatchActPhase;
  elapsedSec: number;
  tileCap: number;
  fastMatch: boolean;
  winnerTeam: TeamId | null;
  winReason: 'extraction' | 'score_timeout' | null;
  activeBossId: WorldBossId;
  teams: Record<TeamId, TeamState>;
  spineGates: SpineGateState;
  activeObjective: ObjectiveState | null;
  nextObjectiveSec: number;
  nextPatrolSec: number;
  miniboss: MinibossStatus;
  boardingPass: BoardingPassState;
  zeppelin: ZeppelinChannelState;
  worldEchoes?: WorldEchoState[];
  aceRumors?: AceRumorPing[];
  boardingWindowSec?: number;
  bossSlayerTeam?: TeamId | null;
  grommakSlayerTeam?: TeamId | null;
  act3ScheduledSec?: number;
  earlyCrucibleIgnited?: boolean;
  crucibleTelegraphSec?: number;
  matchHardCapSec?: number;
}

export type SpineTileRole =
  | 'none'
  | 'red_fountain'
  | 'blue_fountain'
  | 'buffer'
  | 'waterfall'
  | 'drawbridge'
  | 'boss_transition'
  | 'zeppelin_zone';

export type PlayableBiome =
  | 'whispering_forest'
  | 'mossy_cavern'
  | 'ruined_market'
  | 'sunken_courtyard';

export type BiomeType =
  | 'fountain'
  | PlayableBiome
  | 'waterfall'
  | 'drawbridge'
  | 'boss_transition'
  | 'zeppelin_zone';

export type DeckThemeId =
  | 'emerald_weald'
  | 'ironpeak_delve'
  | 'frostpeak_spire'
  | 'sunken_empire';

export type EdgeFeatureKind =
  | 'forest_canopy'
  | 'rocky_outcrop'
  | 'cliff_cave'
  | 'ruined_colonnade'
  | 'open_clearing'
  | 'water_edge';

export type ResourceNodeKind =
  | 'mithril_ore'
  | 'sunpetal_herb'
  | 'relic_cache'
  | 'arcane_crystal';

export type ShrineHazardKind =
  | 'healing_shrine'
  | 'war_drum_shrine'
  | 'cinder_vent'
  | 'briar_thorns'
  | 'arcane_obelisk';

// One map tile's world footprint. Aliases the single source of truth in shared/balance/world.ts (Wave 4 P0-2).
export const TILE_WORLD_SIZE = TILE_SIZE;
export const TILE_GRID_CELLS = 24;
export const CELL_WORLD_SIZE = TILE_WORLD_SIZE / TILE_GRID_CELLS; // 2.0 units
export const MAX_GRID_SOCKETS = 19; // 19 symmetric diagonal sockets (|x - z| <= 2 on [-2..2]^2)
export const MAX_MAP_TILES = 17; // 3 Core Anchors + 2 Starter Buffers + 12 player-drafted tiles (leaves 2 permanent chasms)
export const MATCH_DECK_SIZE = 18; // 18-card match shoe (12 distinct Poker archetypes in Whispering Weald)

export type HeroAnimState =
  | 'idle'
  | 'run'
  | 'attack'
  | 'attack_light'
  | 'attack_heavy'
  | 'skill_slam'
  | 'skill_charge'
  | 'aim_snipe'
  | 'aim_deadeye'
  | 'fire'
  | 'toss_herb'
  | 'vault'
  | 'cast_firebolt'
  | 'cast_nova'
  | 'cast_wall'
  | 'reheal_salve'
  | 'cast_meteor'
  | 'cast_frost'
  | 'cast_freeze'
  | 'cast_pillar'
  | 'cast_blizzard'
  | 'self_chill'
  | 'cast_leech'
  | 'cast_poultice'
  | 'cast_bandage'
  | 'cast_bedside'
  | 'cast_ward'
  | 'tonic_hiccup'
  | 'cast_dagger'
  | 'cast_lunge'
  | 'cast_smoke'
  | 'cast_curtain'
  | 'boot_jingle'
  | 'cast_inkbolt'
  | 'cast_intern'
  | 'cast_stamp'
  | 'cast_takeover'
  | 'labor_strike'
  | 'cast_wallop'
  | 'cast_baggage'
  | 'cast_valise'
  | 'cast_vaultdrop'
  | 'luggage_waddle'
  | 'hit'
  | 'victory'
  | 'knockback'
  | 'cast'
  | 'die'
  | 'dead'
  | 'extracted';

export interface ObstacleData {
  id: string;
  x: number; // local to tile center (-24..+24)
  z: number; // local to tile center (-24..+24)
  radius: number;
  kind:
    | 'fountain_basin'
    | 'pillar'
    | 'tree'
    | 'stalagmite'
    | 'market_stall'
    | 'statue'
    | 'brazier'
    | 'rubble'
    | 'barricade'
    | 'glacial_pillar'
    | 'flame_wall'
    | 'iron_banner'
    | 'deadfall_log'
    | 'fallen_statue'
    | 'crate_stack'
    | 'alchemy_vat'
    | 'colonnade'
    | 'slag_crucible'
    | 'steam_vent'
    | 'signal_beacon'
    | 'tidal_sluice'
    | 'centrepiece';
  scale: number;
  expiresAt?: number;
  /** Destructible cover HP (e.g., Skald-Vyr's Glacial Spire Ice Pillars) */
  hp?: number;
  maxHp?: number;
  isBossPillar?: boolean;
}

export interface CardObstacleBlueprint {
  x: number;
  z: number;
  radius: number;
  kind: ObstacleData['kind'];
  scale: number;
}

export interface CardResourceBlueprint {
  kind: ResourceNodeKind;
  name: string;
  x: number;
  z: number;
  value: number;
}

export interface CardShrineHazardBlueprint {
  kind: ShrineHazardKind;
  name: string;
  description: string;
  x: number;
  z: number;
  radius: number;
  isHazard: boolean;
}

/** Card-bound authored Special Spot blueprint (local unrotated -26..+26 coordinates). */
export interface AuthoredTileFeatureBlueprint {
  kind: TileFeatureKind;
  x: number;
  z: number;
  radius: number;
  /** Optional local facing angle in radians (0 = +Z). */
  facing?: number;
  /** Optional visual/variant dressing tag (e.g. 'stile_bell', 'striped_toll_boom'). */
  variantTag?: string;
  /** Optional TopologyWall.linkedFeatureId toggled or breached by this feature (e.g. 'toll_boom', 'vault_gate', 'gauntlet_breach'). */
  linkedWallId?: string;
  /** Optional relative local [dx, dz] landing offset for terrain_gizmo launches. */
  targetOffset?: [number, number];
  /** Optional deterministic period in seconds for rhythmic_hazard vents. */
  cycleSec?: number;
  /** Optional concise player-facing label for arrival banners & HUD callouts. */
  label?: string;
  /** Optional explicit max HP (e.g. 180 for destructible_barricade flank plugs). */
  hp?: number;
}

export type TileTier = 'frontier' | 'landmark';

export type TileMidGameDynamic =
  | 'none'
  | 'vein_rebloom'
  | 'war_forge_aura'
  | 'sanctum_wellspring'
  | 'champion_bounty'
  | 'frontier_supply_refresh'
  | 'frontier_slipstream_surge'
  | 'frontier_choke_auto_arm'
  | 'frontier_vault_guard_wave'
  | 'frontier_gauntlet_overcharge';

export type TileLateGameDynamic =
  | 'none'
  | 'crown_reliquary'
  | WorldEchoId;

export type ExpeditionRelicId =
  | 'none'
  | 'scavenger_satchel'
  | 'wayfarer_lantern'
  | 'bounty_seal'
  | 'cartographer_quill';

export interface TileCardDefinition {
  id: string;
  archetypeId?: string;
  /** Distinguishes duplicated Poker shoe copies ('a' canonical vs 'b' alternate twin layout). */
  copyVariant?: 'a' | 'b';
  deckId: DeckThemeId;
  cardNumber: number; // 1..12 Poker archetype index (or 1..36 on legacy decks)
  copiesInShoe?: number;
  pokerRole?: PokerCardRole;
  forceDangerTier?: 1 | 2 | 3;
  name: string;
  biome: PlayableBiome;
  tier: TileTier;
  midGameDynamic: TileMidGameDynamic;
  midGameLabel: string;
  lateGameDynamic: TileLateGameDynamic;
  lateGameLabel: string;
  strategicTag: string;
  description: string;
  lore: string;
  sightlines: string;
  mobDensity: 'Low' | 'Moderate' | 'High' | 'Extreme';
  baseExits: CardinalDir[];
  edgeFeatures: Record<CardinalDir, EdgeFeatureKind>;
  spawnerKind: SpawnerType;
  spawnerName: string;
  spawnerCount: number;
  spawnerSlots: [number, number][];
  bonusGoldCache: number;
  obstacles: CardObstacleBlueprint[];
  resourceNodes: CardResourceBlueprint[];
  shrineHazard: CardShrineHazardBlueprint | null;
  chestOffset: [number, number];
  accentColor: string;
  /** Optional explicit 3D diorama key (avoids fragile name substring matching) */
  centrepieceKind?: string;
  /** Optional card-level architectural motif identifier */
  cardArchitecture?: string;
  /** Optional single-source-of-truth micro-topology template ID (shared/tileTopology.ts) */
  topologyId?: string;
  /** Optional crisp topology label for <2s Draft Card & arrival banner readability */
  topologyLabel?: string;
  /** Optional Special Spot chip label for Draft Card UI */
  specialSpotBadge?: string;
  /** Optional Card Specialist chip label for Draft Card UI */
  specialistBadge?: string;
  /** Optional deadpan 4-7 word satirical micro-story tag for Draft Card UI */
  loreTag?: string;
  /** Optional card-bound authored Special Spot blueprints (emitted first by planTileFeatures) */
  authoredFeatures?: AuthoredTileFeatureBlueprint[];
}

export interface ThemedDeckMeta {
  id: DeckThemeId;
  name: string;
  subtitle: string;
  cardCount: number;
  shoeSize?: number;
  worldBossId: WorldBossId;
  themeLore: string;
  gameplayFocus: string;
  difficultyLabel: string;
  accentColor: string;
  biomeMix: { biome: PlayableBiome; count: number; label: string }[];
}

export interface ResourceNodeState {
  id: string;
  tileId: string;
  kind: ResourceNodeKind;
  name: string;
  x: number; // world X
  z: number; // world Z
  value: number;
  collected: boolean;
}

export interface ShrineHazardState {
  id: string;
  tileId: string;
  kind: ShrineHazardKind;
  name: string;
  description: string;
  x: number; // world X
  z: number; // world Z
  radius: number;
  isHazard: boolean;
  cooldown: number; // 0 = ready to trigger
}

export interface TileData {
  id: string;
  cardId: string;
  archetypeId?: string;
  /** Distinguishes duplicated Poker shoe copies ('a' canonical vs 'b' alternate twin layout). */
  copyVariant?: 'a' | 'b';
  pokerRole?: PokerCardRole;
  forceDangerTier?: 1 | 2 | 3;
  cardNumber: number;
  gridX: number; // integer tile grid coordinate (0,0 is Fountain)
  gridZ: number; // integer tile grid coordinate
  biome: BiomeType;
  name: string;
  tier: TileTier;
  /** Danger tier I / II / III (see computeTileDangerTier). Spine tiles have none. */
  dangerTier?: 1 | 2 | 3;
  midGameDynamic: TileMidGameDynamic;
  midGameLabel: string;
  lateGameDynamic: TileLateGameDynamic;
  lateGameLabel: string;
  midGameAwakened?: boolean;
  lateGameAwakened?: boolean;
  crownCacheAvailable?: boolean;
  crownCacheClaimed?: boolean;
  strategicTag: string;
  lore: string;
  sightlines: string;
  mobDensity: string;
  exits: CardinalDir[]; // open exits in world orientation after rotation
  edgeFeatures: Record<CardinalDir, EdgeFeatureKind>; // rotated to world orientation
  rotation: number; // 0, 1, 2, 3 (multiples of 90 deg CW)
  obstacles: ObstacleData[];
  chestId: string | null;
  chestX: number; // local to tile center
  chestZ: number; // local to tile center
  chestOpened: boolean;
  chestActive?: boolean;
  chestLocked?: boolean;
  chestGuardsRemaining?: number;
  chestChannelProgress?: number; // 0..1
  chestChannelPlayerId?: string | null;
  corrupted?: boolean;
  fogState?: 'none' | 'corrupted' | 'extraction_collapse';
  fogAnchorSpawnerIds?: string[];
  isStartingCross?: boolean;
  isAiFifth?: boolean;
  discoveredBy: string | null;
  placedAt: number;
  // 2v2 Claimable Territory & Act 3 Collapse
  owner: TileOwner;
  bannerHp: number;
  bannerMaxHp: number;
  turretCooldown: number;
  bannerX: number;
  bannerZ: number;
  bannerOffset?: { x: number; z: number };
  collapseState: TileCollapseState;
  spineRole?: SpineTileRole;
  teamHalf?: 'crimson' | 'cobalt' | 'spine';
  placedByTeam?: TeamId | null;
  // Banner turret (ballista) live state, sent so clients can pivot, aim and warn
  turretTargetId?: string | null; // player id or enemy id the ballista is locked onto
  turretTargetKind?: 'hero' | 'enemy' | null;
  turretYaw?: number; // ballista facing, atan2(dx, dz) radians
  turretHeat?: number; // consecutive hits on the current hero (drives the damage ramp)
  turretShotSeq?: number; // bumps by 1 on every bolt fired (client plays the recoil)
  /** Explicit 3D diorama centrepiece kind (from card definition) */
  centrepieceKind?: string;
  /** Card architectural motif identifier */
  cardArchitecture?: string;
  /** Micro-topology template ID (shared/tileTopology.ts) */
  topologyId?: string;
  /** Human-readable topology label for arrival banner & HUD */
  topologyLabel?: string;
  /** Special Spot chip label */
  specialSpotBadge?: string;
  /** Card Specialist chip label */
  specialistBadge?: string;
  /** Concise Special Spot label for the 2-line Place Arrival Banner */
  specialSpotLabel?: string;
  /** Concise Card Specialist label for the 2-line Place Arrival Banner */
  specialistLabel?: string;
  /** Deadpan 4-7 word satirical micro-story tag */
  loreTag?: string;
}

export interface PendingTileDraftOption {
  id: string;
  cardId: string;
  archetypeId?: string;
  /** Distinguishes duplicated Poker shoe copies ('a' canonical vs 'b' alternate twin layout). */
  copyVariant?: 'a' | 'b';
  pokerRole?: PokerCardRole;
  forceDangerTier?: 1 | 2 | 3;
  cardNumber: number;
  biome: PlayableBiome;
  name: string;
  tier: TileTier;
  midGameDynamic: TileMidGameDynamic;
  midGameLabel: string;
  lateGameDynamic: TileLateGameDynamic;
  lateGameLabel: string;
  strategicTag: string;
  description: string;
  lore: string;
  sightlines: string;
  mobDensity: 'Low' | 'Moderate' | 'High' | 'Extreme';
  baseExits: CardinalDir[];
  edgeFeatures: Record<CardinalDir, EdgeFeatureKind>;
  spawnerCount: number;
  spawnerName: string;
  bonusGoldCache: number;
  resourceSummary: string;
  shrineHazardLabel: string;
  accentColor: string;
  obstacles: CardObstacleBlueprint[];
  resourceNodes: CardResourceBlueprint[];
  shrineHazard: CardShrineHazardBlueprint | null;
  spawnerSlots: [number, number][];
  chestOffset: [number, number];
  centrepieceKind?: string;
  cardArchitecture?: string;
  topologyId?: string;
  topologyLabel?: string;
  specialSpotBadge?: string;
  specialistBadge?: string;
  loreTag?: string;
  authoredFeatures?: AuthoredTileFeatureBlueprint[];
}

export interface PendingTileDraft {
  id: string;
  playerId: string;
  options: PendingTileDraftOption[];
  selectedIndex: number;
  rotation: number; // 0..3
  source: 'chest' | 'scroll';
}

export interface OpenExitSlot {
  gridX: number;
  gridZ: number;
  requiredExits: CardinalDir[]; // directions from this slot toward adjacent existing tiles with open exits
  fromDir: CardinalDir;
  label: string;
  flankTag?: string; // e.g. "NE Flank", "SW Flank", "Chained Extension"
  adjacentCount: number;
  chainedFrom?: string;
}

export interface DeckVoteState {
  active: boolean;
  secondsRemaining: number;
  votesByPlayer: Record<string, DeckThemeId>;
  lockedPlayerIds: string[];
  lockedDeckId: DeckThemeId | null;
  deckSeed: number;
}

export interface AiPlacementBreakdown {
  loopScore: number;
  spacingScore: number;
  resourceScore: number;
  noveltyScore: number;
  frontierScore: number;
}

export interface AiPlacementDecision {
  cardId: string;
  cardNumber: number;
  cardName: string;
  biome: PlayableBiome;
  gridX: number;
  gridZ: number;
  rotation: number;
  totalScore: number;
  breakdown: AiPlacementBreakdown;
  summary: string;
}

export interface OpeningDraftPlacedRecord {
  pickNumber: number; // 1..5
  gridX: number;
  gridZ: number;
  cardId: string;
  cardNumber: number;
  cardName: string;
  biome: PlayableBiome;
  placedBy: string;
  isAiFifth: boolean;
  flankLabel: string;
}

export interface OpeningDraftState {
  active: boolean;
  secondsRemaining: number;
  totalPicks: number; // 4 (Fountain + 4 opening picks = 5 starting tiles; last pick AI in <4 human rooms)
  completedPicks: number; // 0..4
  currentTurnIndex: number; // 0..3
  currentPickerId: string | null;
  currentPickerName: string;
  awaitingAiFifth: boolean;
  aiRevealSeconds: number;
  hand: PendingTileDraftOption[];
  selectedHandIndex: number;
  rotation: number;
  aiDecision: AiPlacementDecision | null;
  placedOrder: OpeningDraftPlacedRecord[];
}

export type SpawnerType = 'goblin_camp' | 'crypt_mound' | 'cult_portal';

export interface SpawnerState {
  id: string;
  tileId: string;
  kind: SpawnerType;
  name: string;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  isFogAnchor?: boolean;
  /** Danger tier of the tile it guards */
  tier?: 1 | 2 | 3;
  /** Woken by a nearby hero; sends reinforcement waves while awake */
  awake?: boolean;
  /** Takes heavily reduced damage while its own mobs stand close */
  warded?: boolean;
  /** Number of reinforcement waves already sent */
  wavesSent?: number;
  /** Tier reinforcement wave cap */
  maxReinforcements?: number;
  /** Whether the 50% HP bonus wave has been triggered */
  halfWaveFired?: boolean;
  /** Per-deck spawner variant label */
  deckVariantName?: string;
}

export type EnemyEliteAffix =
  | 'cinder_bound'
  | 'rime_plated'
  | 'briar_thorns'
  | 'gilded';

export type SpecialEnemyId =
  | 'toll_keeper'
  | 'vault_bailiff'
  | 'gamekeeper'
  | 'safety_sapper'
  | 'traffic_warden';

export type EnemyType =
  | 'goblin'
  | 'goblin_archer'
  | 'skeleton'
  | 'skeleton_archer'
  | 'cultist'
  | 'orc'
  | 'miniboss_ogre'
  /** Per-deck Act 3 World Boss; which boss is in `worldBossId` (Wave 4 P0-4) */
  | 'world_boss';

export interface EnemyState {
  id: string;
  kind: EnemyType;
  role: 'melee' | 'ranged';
  name: string;
  x: number;
  z: number;
  aimAngle: number;
  hp: number;
  maxHp: number;
  scale: number;
  // 'spawning': just arrived through a portal. It can be hit but cannot move or attack yet.
  state: 'idle' | 'chase' | 'attack' | 'stunned' | 'patrol' | 'return' | 'spawning';
  windupProgress?: number; // 0..1 attack telegraph progress
  guardChestTileId?: string | null;
  burning?: boolean;
  chilled?: boolean;
  frozen?: boolean;
  slowed?: boolean;
  channeling?: boolean;
  vulnerable?: boolean;
  triageMarked?: boolean;
  armorShredded?: boolean;
  leashing?: boolean;
  isBoss?: boolean;
  /** World Boss identity for Act 3 Crucible bosses */
  worldBossId?: WorldBossId;
  /** Grommak Ironhide Plating cracked (-15% armor for 4s) */
  ironhideCracked?: boolean;
  /** Balgorath Superheated Nova escalating stacks (+1 every 30s) */
  novaRampStacks?: number;
  isPatrol?: boolean;
  /** Danger tier it was spawned at (drives tint / scale on the client) */
  tier?: 1 | 2 | 3;
  /** Crowned elite (Toll Ogre / tile champion) */
  elite?: boolean;
  /** Per-deck elite affix applied to champions/elites */
  affix?: EnemyEliteAffix;
  /** Per-deck/tile display name override */
  variantName?: string;
  /** True when spawned as a named tile champion */
  isTileChampion?: boolean;
  /** Deck theme ID driving realm visual variants */
  deckId?: DeckThemeId;
  /** Wave B Core Card Specialist archetype ID */
  specialistId?: SpecialEnemyId;
  /** Display title for Card Specialist nameplate / arrival callout */
  specialistTitle?: string;
}

export type ProjectileKind =
  | 'arrow'
  | 'fireball'
  | 'ice_shard'
  | 'hunters_mark'
  | 'cult_bolt'
  | 'enemy_arrow'
  | 'bone_bolt'
  | 'enemy_hex'
  | 'turret_bolt'
  | 'cleave_slash'
  | 'unburdened_cleave'
  | 'shield_bash'
  | 'frost_nova'
  | 'cinder_nova'
  | 'caltrop_trap'
  | 'earthquake_slam'
  | 'reheal_mist'
  | 'leech_bolt'
  | 'poultice_splash'
  | 'bandage_wrap'
  | 'bedside_swat'
  | 'hiccup_shockwave'
  | 'dagger_slash'
  | 'shadow_lunge'
  | 'smoke_bomb'
  | 'curtain_call'
  | 'boot_jingle_ring'
  | 'ink_bolt'
  | 'intern_summon'
  | 'form_stamp'
  | 'intern_picket'
  | 'trunk_wallop'
  | 'baggage_dash'
  | 'valise_toss'
  | 'vault_drop'
  | 'intern_bolt'
  | 'poultice_jar'
  | 'briar_pod'
  | 'valise_arc'
  | 'vault_drop_meteor'
  | 'vault_dash_trail';

export interface ProjectileState {
  id: string;
  ownerId: string;
  kind: ProjectileKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  aimAngle: number;
  radius: number;
  ttl: number;
  maxTtl: number;
  color: string;
}

export interface GroundTelegraphState {
  id: string;
  ownerId: string;
  kind:
    | 'meteor'
    | 'blizzard'
    | 'iron_banner'
    | 'flame_wall'
    | 'boss_smash'
    | 'boss_cleave'
    | 'boss_seismic_ring'
    | 'boss_arena_warning'
    | 'boss_bramble_roar'
    | 'boss_molten_fissure'
    | 'boss_cinder_lash'
    | 'boss_superheated_nova'
    | 'boss_glacial_spire'
    | 'boss_frost_breath'
    | 'boss_gale_buffet'
    | 'spawn_portal'
    | 'orc_slam'
    | 'enemy_hex'
    | 'shield_slam'
    | 'fire_pot'
    | 'briar_snare'
    | 'earthquake_shockwave'
    | 'banner_turret'
    | 'objective_beacon'
    | 'emergency_ward'
    | 'hostile_takeover'
    | 'auditor_takeover'
    | 'blizzard_storm'
    | 'meteor_crater'
    | 'tidal_edict'
    | 'drowned_grasp'
    | 'gilded_tithe';
  x: number;
  z: number;
  radius: number;
  innerRadius?: number; // safe inner pocket for ring telegraphs (e.g., boss_seismic_ring)
  arcDegrees?: number; // cone width for directional cleave telegraphs (e.g., boss_cleave)
  angle?: number; // orientation in XZ plane (e.g., perpendicular Flame Wall or cone Cleave)
  length?: number; // line/wall length in world units (e.g., 6.0m Flame Wall)
  ttl: number;
  maxTtl: number;
  color: string;
  /** When set, this telegraph is concealed from the specified team (e.g., Lyra's hidden Fungal Bloom traps) */
  concealedFromTeam?: TeamId | null;
}

export type LootType =
  | 'xp_orb'
  | 'health_food'
  | 'gold_pile'
  | 'power_speed'
  | 'power_damage'
  | 'power_shield'
  | 'tile_scroll';

export interface LootState {
  id: string;
  kind: LootType;
  x: number;
  z: number;
  value: number;
  /** Only this team may collect the loot until `claimUntilSec` (match clock). Null/absent = anyone. */
  claimTeam?: TeamId | null;
  claimUntilSec?: number;
  /** The server removes the loot at this match-clock second. Absent = never expires. */
  expiresAtSec?: number;
}

export type EventCardType =
  | 'ambush'
  | 'barricade'
  | 'second_wind'
  | 'greed'
  | 'haste_banner'
  | 'thunder_scroll';

export interface EventCardData {
  id: string;
  kind: EventCardType;
  name: string;
  subtitle: string;
  description: string;
  accentColor: string;
}

export type UpgradeType = 'damage' | 'maxHp' | 'speed';

export interface PlayerUpgrades {
  damageTier: number;
  maxHpTier: number;
  speedTier: number;
}

export const UPGRADE_COSTS: Record<UpgradeType, number[]> = {
  damage: [35, 65, 100, 145, 200],
  maxHp: [30, 55, 85, 125, 175],
  speed: [35, 65, 100, 145, 200],
};

export interface PlayerInputState {
  /** Monotonic client input sequence number for prediction & reconciliation. */
  seq?: number;
  moveX: number; // -1..1
  moveZ: number; // -1..1
  aimAngle: number; // radians in XZ plane
  aimWorldX: number; // ground-plane raycast X
  aimWorldZ: number; // ground-plane raycast Z
  primaryAttack: boolean; // LMB / RT
  abilityQ: boolean; // KeyQ / LB
  abilityW?: boolean; // KeyW / RMB
  abilityE: boolean; // KeyE / Shift / RB
  abilityR: boolean; // KeyR / LT
  interact: boolean; // KeyF / Gamepad A
}

export interface AbilityTriggerPayload {
  key: 'KeyQ' | 'KeyW' | 'KeyE' | 'KeyR';
  aimAngle: number;
  aimWorldX: number;
  aimWorldZ: number;
  /** Live WASD/gamepad movement vector at trigger time (e.g. Fungalina Vault Dash). */
  moveX?: number;
  moveZ?: number;
}

export interface PlayerScoreBreakdown {
  mobKills: number;
  killStreakBest: number;
  spawnerKills: number;
  farmingScore: number;
  tilesExplored: number;
  levelsGained: number;
  minibossDamage: number;
  minibossKillBonus: number;
  bossHunterScore: number;
  sabotagePlays: number;
  sabotagedCount: number;
  sabotageScore: number;
  extractionBonus: number;
  totalScore: number;
}

export interface PlayerState {
  id: string;
  name: string;
  heroClass: HeroId;
  ready: boolean;
  connected: boolean;
  isBot?: boolean;
  slotIndex: number; // 0..3
  team: TeamId;
  kills: number;
  deaths: number;
  hasBounty: boolean;
  hasBoardingPass: boolean;
  // Transform & motion
  x: number;
  z: number;
  vx: number;
  vz: number;
  aimAngle: number;
  /** Latest client input sequence number processed by the server for this hero. */
  lastProcessedInputSeq?: number;
  animState: HeroAnimState;
  // Invincible Frozen Stasis while placing a tile during gameplay
  isPlacingTile: boolean;
  // Hidden in Glowcap Brush: rival heroes, mobs and bots cannot see this hero (see shared/tileFeatures.ts)
  concealed?: boolean;
  // Stats
  hp: number;
  maxHp: number;
  armorStacks: number; // Overconfident Resilience stacks (0..5)
  selfBurnStacks?: number; // Abuelo Accidental Pyromaniac Self-Burn stacks (0..3)
  selfBurnTimer?: number; // Remaining Self-Burn duration (seconds)
  rehealTimer?: number; // Remaining Cooling Salve HoT / speed burst duration (seconds)
  selfChillTimer?: number; // Brrr-gitta Poor Circulation visual self-chill window (seconds)
  shieldHp?: number; // Absorb shield HP (e.g., Sister Bedpania Starchy Bandage Wrap)
  shieldMaxHp?: number; // Peak absorb shield HP for HUD / overhead shield bar scaling
  shieldTimer?: number; // Remaining absorb shield duration (seconds)
  rootTimer?: number; // Hard root duration (seconds) — blocks movement (e.g., Tonic Hiccups 0.6s)
  hiccupStacks?: number; // Sister Bedpania Tonic Hiccups stacks (0..3)
  hiccupDecayTimer?: number; // Seconds until Tonic Hiccups stacks decay
  hiccupVulnerableTimer?: number; // -12% armor punish window after triggering 3-stack hiccup
  wardImmortalTimer?: number; // Emergency Ward 1.5s cannot-drop-below-1-HP death-prevention window
  armorShredTimer?: number; // Spicy Poultice armor shred duration (seconds)
  armorShredPct?: number; // Armor reduction magnitude (e.g., 0.18 = -18% armor)
  grievousBurnTimer?: number; // Balgorath Molten Fissure healing reduction (-30%) timer
  stealthTimer?: number; // Sir Sneaksworth Smoke & Spurs stealth remaining (seconds)
  bootJingleTimer?: number; // Sir Sneaksworth 40-lb Brass Boots jingle reveal/slow window (seconds)
  bootJingleBuildSec?: number; // Continuous sprinting time in stealth toward jingle trigger
  internStacks?: number; // Barnaby active Skeleton Interns (0..4)
  internGrievanceStacks?: number; // Barnaby Guild Labor Audit grievance stacks (0..3)
  auditStrikeTimer?: number; // Barnaby Skeleton Interns picket-line strike timer (seconds)
  hoardStacks?: number; // Porter Reginald Overstuffed Steamer Trunk stacks (0..5)
  hoardSpeedPenalty?: number; // Porter Reginald luggage movement slow fraction (0..0.20)
  level: number;
  xp: number;
  xpToNext: number;
  gold: number;
  bankedScore: number;
  moveSpeed: number;
  attackDamage: number;
  respawnTimer: number;
  /** Full length of the current respawn countdown (for the death overlay ring) */
  respawnTotal?: number;
  /** What killed this hero last (shown on the death overlay) */
  deathCause?: DeathCause | null;
  /** Buddy Aura: an ally is close, so mobs deal less damage */
  buddyAura?: boolean;
  // MOBA Kit Cooldowns (4-slot default + optional W slot for 5-skill kits like Abuelo)
  cooldowns: {
    lmb: number;
    q: number;
    w: number;
    e: number;
    r: number;
  };
  activeBuffs: {
    speed: number;
    damage: number;
    shield: number;
    chilled: number;
    burning: number;
  };
  // Skill tree (shared/skillTrees.ts): owned node ids, unspent points, the bot's chosen path
  skillNodes: string[];
  skillPoints: number;
  skillPath?: 'A' | 'B';
  /** Keystone timers (berserk, undying, phoenixCd...) and stacks (rage, rhythm, pin, colder) */
  skillTimers?: Record<string, number>;
  skillStacks?: Record<string, number>;
  upgrades: PlayerUpgrades;
  cards: EventCardData[];
  pendingDraft: PendingTileDraft | null;
  extracted: boolean;
  extractionOrder: number;
  currentKillStreak: number;
  relicId?: ExpeditionRelicId;
  score: PlayerScoreBreakdown;
  // Shop item id -> seconds until it restocks for this hero (see shared/shopCatalog.ts)
  shopCooldowns?: Record<string, number>;
}

export type DeathCauseKind =
  | 'mob'
  | 'boss'
  | 'hero'
  | 'turret'
  | 'hazard'
  | 'fog'
  | 'self_burn'
  /** Act 3 Collapse Fog (Wave 4 P0-4; replaces 'fog' for collapse deaths) */
  | 'COLLAPSE_DEATH';

export interface DeathCause {
  kind: DeathCauseKind;
  /** Display name: mob name, hero name, "Ballista", "the Fog" */
  name: string;
  tier?: 1 | 2 | 3;
  heroClass?: HeroId;
  team?: TeamId;
}

export interface CombatFloatingEvent {
  id: string;
  x: number;
  z: number;
  text: string;
  color: string;
  kind: 'enemy_hit' | 'player_hit' | 'crit' | 'heal' | 'level' | 'card' | 'loot' | 'status';
  targetId?: string;
  sourceId?: string;
  amount?: number;
  isCritical?: boolean;
}

export type GameAudioEventKind =
  | 'attack'
  | 'ability_q'
  | 'ability_w'
  | 'ability_e'
  | 'ability_r'
  | 'self_burn'
  | 'tonic_hiccup'
  | 'boot_jingle'
  | 'labor_strike'
  | 'luggage_creak'
  | 'hit_enemy'
  | 'hit_crit'
  | 'hit_player'
  | 'enemy_death'
  | 'enemy_ranged'
  | 'spawner_destroy'
  | 'heal'
  | 'loot'
  | 'level_up'
  | 'chest_spawn'
  | 'chest_locked'
  | 'chest_unlocked'
  | 'chest_channel'
  | 'chest_open'
  | 'chest_interrupt'
  | 'tile_placed'
  | 'fog_corrupt'
  | 'fog_cleared'
  | 'fog_burn'
  | 'boss_spawn'
  | 'drawbridge_horn'
  | 'extraction_horn'
  | 'zeppelin_horn'
  | 'card_cast'
  | 'hero_voice'
  | 'shop_buy'
  | 'shop_denied'
  | 'turret_lock'
  | 'landmark_awaken'
  | 'war_drum'
  | 'arcane_obelisk'
  | 'cinder_vent'
  | 'briar_snare';

export type SoundEventKind = GameAudioEventKind;
export type SoundEvent = GameAudioEvent;

export interface GameAudioEvent {
  id: string;
  kind: GameAudioEventKind;
  x: number;
  z: number;
  heroId?: HeroId;
  playerId?: string;
  bossId?: WorldBossId;
  voiceCategory?: string;
  text?: string;
  priority?: 'low' | 'med' | 'high';
}

export interface MinibossStatus {
  spawned: boolean;
  defeated: boolean;
  bossId: string | null;
  worldBossId: WorldBossId;
  name: string;
  title: string;
  hp: number;
  maxHp: number;
  x: number;
  z: number;
  channeling?: boolean;
  ironhideCracked?: boolean;
  novaRampStacks?: number;
}

export interface ZeppelinStatus {
  arrived: boolean;
  tileGridX: number;
  tileGridZ: number;
  worldX: number;
  worldZ: number;
  countdownSeconds: number;
  corruptedRingRadius: number;
  extractedPlayerIds: string[];
}

export interface MatchBannerEvent {
  id: string;
  title: string;
  subtitle: string;
  tone: 'gold' | 'crimson' | 'emerald' | 'cyan';
  createdAt: number;
}

export interface MatchSuperlative {
  title: string;
  subtitle: string;
  heroName: string;
  heroId: HeroId;
  valueText: string;
  accentColor: string;
}

export type MatchPhase =
  | 'lobby'
  | 'deck_vote'
  | 'opening_draft'
  | 'countdown'
  | 'playing'
  | 'miniboss'
  | 'extraction'
  | 'gameover';

export type TileFeatureKind =
  | 'glowcap_brush'
  | 'tippable_brazier'
  | 'alchemy_vat'
  | 'breakable_stall'
  | 'toppling_statue'
  | 'colonnade'
  | 'slag_crucible'
  | 'steam_vent'
  | 'ice_sheet'
  | 'signal_beacon'
  | 'tidal_sluice'
  | 'choke_switch'
  | 'rhythmic_hazard'
  | 'terrain_gizmo'
  | 'scout_bell'
  | 'bargain_kiosk'
  | 'destructible_barricade'
  | 'directional_vane';

/** ready = can be used; active = its effect is running; spent = used up or recovering. */
export type TileFeaturePhase = 'ready' | 'active' | 'spent';

/** An interactive set-piece on a tile. Rules and numbers live in shared/tileFeatures.ts. */
export interface TileFeatureState {
  id: string;
  tileId: string;
  kind: TileFeatureKind;
  x: number; // world X of the set-piece itself
  z: number; // world Z
  radius: number; // brush: hide zone. brazier/vat: puddle size. stall/statue: how close a hit must land
  hp: number;
  maxHp: number;
  phase: TileFeaturePhase;
  timer: number; // seconds left in the current phase (0 while ready)
  fxX: number; // world X of the running effect (puddle centre, or the statue's far end)
  fxZ: number;
  angle: number; // direction a statue fell (x = sin, z = cos), else 0
  obstacleId: string | null; // the solid obstacle on the tile this set-piece is drawn from
  /** Optional visual/dressing variant key for Wave B authored Special Spots */
  variantTag?: string;
  /** Compact bitmask for dynamic gate / rhythmic lane / rotary spin state (bit 0 = toggled/reversed) */
  flags?: number;
  /** World-space landing X for terrain_gizmo launches */
  targetX?: number;
  /** World-space landing Z for terrain_gizmo launches */
  targetZ?: number;
  /** TopologyWall.linkedFeatureId toggled or breached by this feature */
  linkedWallId?: string;
  /** Deterministic eruption cycle period in seconds for rhythmic_hazard */
  cycleSec?: number;
  /** Concise player-facing Special Spot label */
  label?: string;
}

/**
 * FoW-safe teammate/enemy summary for scoreboard/HUD without leaking hidden
 * positions, HP, aim angle, gold, or sabotage cards.
 */
export interface TeamRosterStub {
  id: string;
  name: string;
  team: TeamId;
  heroClass: HeroId;
  level: number;
  kills: number;
  deaths: number;
  assists: number;
  isBot: boolean;
  respawnTimer: number;
  extracted: boolean;
}

export interface WorldSnapshot {
  roomCode: string;
  phase: MatchPhase;
  countdownSeconds: number;
  matchElapsedSeconds: number;
  maxMapTiles: number;
  lockedDeckId: DeckThemeId | null;
  lockedDeckName: string;
  activeBossId: WorldBossId;
  deckRemainingCount: number;
  deckTotalCount: number;
  deckVote: DeckVoteState;
  openingDraft: OpeningDraftState;
  players: PlayerState[];
  /** FoW-safe roster stub (no x, z, hp, aimAngle, gold, cards). */
  teamRoster?: TeamRosterStub[];
  /** RLE-encoded 112x112 Fog-of-War mask for the receiving team. */
  fowMask?: string;
  /** Monotonic revision counter for FoW updates. */
  fowRevision?: number;
  /** IDs of enemies that died this tick/window (supports client death animation under FoW). */
  deadEnemyIds?: string[];
  /** Bumped by the server whenever static tile data changes (pairs with the `tiles_sync` event). */
  tilesRevision?: number;
  /** Per-tick tile fields (turrets, banner HP, chest channel). Sent every snapshot; see TILE_LIVE_KEYS. */
  tileLive?: TileLiveState[];
  /** Per-tick set-piece fields (hp, phase timer). Sent every snapshot; see TILE_FEATURE_LIVE_KEYS. */
  tileFeatureLive?: TileFeatureLiveState[];
  tiles: TileData[];
  openExits: OpenExitSlot[];
  tileEnvyIntel: TileEnvyLandmark[];
  resources: ResourceNodeState[];
  shrines: ShrineHazardState[];
  tileFeatures: TileFeatureState[];
  spawners: SpawnerState[];
  enemies: EnemyState[];
  projectiles: ProjectileState[];
  telegraphs: GroundTelegraphState[];
  loot: LootState[];
  floatingEvents: CombatFloatingEvent[];
  soundEvents: GameAudioEvent[];
  nextWaystoneSeconds: number;
  activeWaystoneTileId: string | null;
  miniboss: MinibossStatus;
  zeppelin: ZeppelinStatus;
  matchState: MatchState;
  banner: MatchBannerEvent | null;
  superlatives: MatchSuperlative[];
}

export interface LobbyUpdatePayload {
  name?: string;
  heroClass?: HeroId;
  ready?: boolean;
  relicId?: ExpeditionRelicId;
  team?: TeamId;
}

export interface DevFastForwardPayload {
  targetElapsedSec?: number;
  trigger?: 'patrol' | 'objective' | 'miniboss' | 'act3';
}

export interface CastDeckVotePayload {
  deckId: DeckThemeId;
  lock?: boolean;
}

export interface SelectDraftOptionPayload {
  optionIndex: number;
}

export interface RotateDraftPayload {
  delta?: 1 | -1;
}

export interface PlaceTilePayload {
  gridX: number;
  gridZ: number;
  rotation: number;
}

export interface PlayCardPayload {
  cardId: string;
}

export interface UnlockSkillNodePayload {
  nodeId: string;
}

export interface SkillNodeResultPayload {
  ok: boolean;
  nodeId: string;
  message: string;
}

export interface BuyUpgradePayload {
  upgradeType: UpgradeType;
}

export interface BuyShopItemPayload {
  itemId: string;
  tileId?: string; // set for a landmark tile shop; omitted for the Fountain Shop
}

/** Sent back to the buyer after every shop purchase attempt (server -> client 'shop_result'). */
export interface ShopResultPayload {
  ok: boolean;
  itemId: string;
  message: string;
}

/** Commentary booth cue (server -> client 'narrator_cue'). Types live in shared/narratorTypes.ts. */
export { NARRATOR_CUE_EVENT } from './narratorTypes.js';
export type { NarratorCuePacket } from './narratorTypes.js';

const DIR_ORDER: CardinalDir[] = ['N', 'E', 'S', 'W'];

export function normalizeRotation(rotationSteps: number): number {
  return ((Math.round(rotationSteps) % 4) + 4) % 4;
}

export function rotateExits(baseExits: CardinalDir[], rotationSteps: number): CardinalDir[] {
  const norm = normalizeRotation(rotationSteps);
  return baseExits.map((dir) => {
    const idx = DIR_ORDER.indexOf(dir);
    return DIR_ORDER[(idx + norm) % 4];
  });
}

export function rotateEdgeFeatures(
  baseEdges: Record<CardinalDir, EdgeFeatureKind>,
  rotationSteps: number
): Record<CardinalDir, EdgeFeatureKind> {
  const norm = normalizeRotation(rotationSteps);
  const out: Partial<Record<CardinalDir, EdgeFeatureKind>> = {};
  for (let i = 0; i < 4; i++) {
    const srcDir = DIR_ORDER[i];
    const dstDir = DIR_ORDER[(i + norm) % 4];
    out[dstDir] = baseEdges[srcDir];
  }
  return out as Record<CardinalDir, EdgeFeatureKind>;
}

/**
 * Rotates a tile-local XZ coordinate clockwise by `rotationSteps` * 90 deg
 * (North = -Z, East = +X, South = +Z, West = -X).
 */
export function rotateLocalPoint(
  x: number,
  z: number,
  rotationSteps: number
): [number, number] {
  const norm = normalizeRotation(rotationSteps);
  let rx = x;
  let rz = z;
  for (let i = 0; i < norm; i++) {
    const nextX = -rz;
    const nextZ = rx;
    rx = nextX;
    rz = nextZ;
  }
  return [Number(rx.toFixed(2)), Number(rz.toFixed(2))];
}

export function oppositeDir(dir: CardinalDir): CardinalDir {
  switch (dir) {
    case 'N':
      return 'S';
    case 'S':
      return 'N';
    case 'E':
      return 'W';
    case 'W':
      return 'E';
  }
}

/**
 * Checks if a card with `baseExits` rotated by `rotationSteps` can validly attach to `slot`.
 * Must connect to at least one adjacent tile's open exit (`slot.requiredExits`).
 */
export function cardCanAttachToSlot(
  baseExits: CardinalDir[],
  rotationSteps: number,
  slot: OpenExitSlot
): boolean {
  const rotated = rotateExits(baseExits, rotationSteps);
  return slot.requiredExits.some((req) => rotated.includes(req));
}

/**
 * Counts how many adjacent tiles' open exits match the card's rotated exits at `slot`.
 * >= 2 indicates a tactical pathing loop / flank bridge!
 */
export function countSlotConnections(
  baseExits: CardinalDir[],
  rotationSteps: number,
  slot: OpenExitSlot
): number {
  const rotated = rotateExits(baseExits, rotationSteps);
  let matches = 0;
  for (const req of slot.requiredExits) {
    if (rotated.includes(req)) matches++;
  }
  return matches;
}

/** Server → client event that carries static tile data once per change (Wave 4 P0-4, C-13). */
export const TILES_SYNC_EVENT = 'tiles_sync' as const;

export interface TilesSyncPayload {
  tiles: TileData[];
  tileFeatures: TileFeatureState[];
  /** Same counter as WorldSnapshot.tilesRevision */
  revision: number;
}

/**
 * Tile fields that change every tick. They ride every snapshot in `tileLive`; everything else on a tile
 * is static and travels in `tiles_sync` only when it changes (C-13). Keep this list and TileLiveState in step.
 */
export const TILE_LIVE_KEYS = [
  'bannerHp',
  'turretCooldown',
  'turretTargetId',
  'turretTargetKind',
  'turretYaw',
  'turretHeat',
  'turretShotSeq',
  'chestChannelProgress',
  'chestChannelPlayerId',
] as const;

export type TileLiveState = { id: string } & Pick<TileData, (typeof TILE_LIVE_KEYS)[number]>;

/** Set-piece fields that change every tick (phase changes are static and go through `tiles_sync`). */
export const TILE_FEATURE_LIVE_KEYS = ['hp', 'timer'] as const;

export type TileFeatureLiveState = { id: string } & Pick<TileFeatureState, (typeof TILE_FEATURE_LIVE_KEYS)[number]>;

/**
 * What actually goes over the wire as `world_snapshot`. `tiles` / `tileFeatures` may be absent: the client's
 * TileSyncCache fills them from `tiles_sync` and overlays `tileLive` / `tileFeatureLive`.
 */
export type WorldSnapshotWire = Omit<WorldSnapshot, 'tiles' | 'tileFeatures'> &
  Partial<Pick<WorldSnapshot, 'tiles' | 'tileFeatures'>>;
