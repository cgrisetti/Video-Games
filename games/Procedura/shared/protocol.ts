export { HERO_ROSTER, HERO_LIST, HERO_CLASSES } from './heroData.js';
export type {
  HeroId,
  HeroClass,
  HeroMetadata,
  AbilityDescriptor,
  TalentOption,
} from './heroData.js';
import type { HeroId } from './heroData.js';

export type CardinalDir = 'N' | 'E' | 'S' | 'W';

export type BiomeType =
  | 'fountain'
  | 'whispering_forest'
  | 'mossy_cavern'
  | 'ruined_market'
  | 'sunken_courtyard';

export type DeckThemeId = 'emerald_weald' | 'ironpeak_delve' | 'sunken_empire';

export type EdgeFeatureKind =
  | 'forest_canopy'
  | 'rocky_outcrop'
  | 'cliff_cave'
  | 'ruined_colonnade'
  | 'open_clearing';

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

// 2x width & 2x length (48x48 = 4x surface area compared to original 24x24)
export const TILE_WORLD_SIZE = 48;
export const TILE_GRID_CELLS = 24;
export const CELL_WORLD_SIZE = TILE_WORLD_SIZE / TILE_GRID_CELLS; // 2.0 units
export const MAX_MAP_TILES = 22; // 5 starting cross + 5 opening draft + up to 12 in-match placements

export type HeroAnimState =
  | 'idle'
  | 'run'
  | 'attack'
  | 'attack_light'
  | 'attack_heavy'
  | 'skill_slam'
  | 'aim_snipe'
  | 'fire'
  | 'toss_herb'
  | 'vault'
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
    | 'iron_banner';
  scale: number;
  expiresAt?: number;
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

export interface TileCardDefinition {
  id: string;
  deckId: DeckThemeId;
  cardNumber: number; // 1..36 fixed card index
  name: string;
  biome: Exclude<BiomeType, 'fountain'>;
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
}

export interface ThemedDeckMeta {
  id: DeckThemeId;
  name: string;
  subtitle: string;
  cardCount: number;
  themeLore: string;
  gameplayFocus: string;
  difficultyLabel: string;
  accentColor: string;
  biomeMix: { biome: Exclude<BiomeType, 'fountain'>; count: number; label: string }[];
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
  cardNumber: number;
  gridX: number; // integer tile grid coordinate (0,0 is Fountain)
  gridZ: number; // integer tile grid coordinate
  biome: BiomeType;
  name: string;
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
  corrupted?: boolean;
  isStartingCross?: boolean;
  isAiFifth?: boolean;
  discoveredBy: string | null;
  placedAt: number;
}

export interface PendingTileDraftOption {
  id: string;
  cardId: string;
  cardNumber: number;
  biome: Exclude<BiomeType, 'fountain'>;
  name: string;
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
  biome: Exclude<BiomeType, 'fountain'>;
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
  biome: Exclude<BiomeType, 'fountain'>;
  placedBy: string;
  isAiFifth: boolean;
  flankLabel: string;
}

export interface OpeningDraftState {
  active: boolean;
  secondsRemaining: number;
  totalPicks: number; // 5 (4 player turns + 1 AI replayability card)
  completedPicks: number; // 0..5
  currentTurnIndex: number; // 0..3 player turns, 4 = AI 5th card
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
}

export type EnemyType = 'goblin' | 'skeleton' | 'cultist' | 'orc' | 'miniboss_ogre';

export interface EnemyState {
  id: string;
  kind: EnemyType;
  name: string;
  x: number;
  z: number;
  aimAngle: number;
  hp: number;
  maxHp: number;
  scale: number;
  state: 'chase' | 'attack' | 'stunned';
  burning?: boolean;
  chilled?: boolean;
  slowed?: boolean;
  channeling?: boolean;
  isBoss?: boolean;
}

export type ProjectileKind =
  | 'arrow'
  | 'fireball'
  | 'ice_shard'
  | 'hunters_mark'
  | 'cult_bolt'
  | 'cleave_slash'
  | 'unburdened_cleave'
  | 'shield_bash'
  | 'frost_nova'
  | 'cinder_nova'
  | 'caltrop_trap'
  | 'earthquake_slam';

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
    | 'briar_snare'
    | 'earthquake_shockwave';
  x: number;
  z: number;
  radius: number;
  ttl: number;
  maxTtl: number;
  color: string;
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
  // Transform & motion
  x: number;
  z: number;
  vx: number;
  vz: number;
  aimAngle: number;
  animState: HeroAnimState;
  // Invincible Frozen Stasis while placing a tile during gameplay
  isPlacingTile: boolean;
  // Stats
  hp: number;
  maxHp: number;
  armorStacks: number; // Overconfident Resilience stacks (0..5)
  level: number;
  xp: number;
  xpToNext: number;
  gold: number;
  bankedScore: number;
  moveSpeed: number;
  attackDamage: number;
  respawnTimer: number;
  // 4-Button MOBA Kit Cooldowns
  cooldowns: {
    lmb: number;
    q: number;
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
  // In-Match Non-Pausing Talent Tree (Levels 2, 4, 6)
  chosenTalents: string[];
  pendingTalentLevel: 2 | 4 | 6 | null;
  upgrades: PlayerUpgrades;
  cards: EventCardData[];
  pendingDraft: PendingTileDraft | null;
  extracted: boolean;
  extractionOrder: number;
  currentKillStreak: number;
  score: PlayerScoreBreakdown;
}

export interface CombatFloatingEvent {
  id: string;
  x: number;
  z: number;
  text: string;
  color: string;
  kind: 'damage' | 'crit' | 'heal' | 'level' | 'card' | 'loot';
}

export interface MinibossStatus {
  spawned: boolean;
  defeated: boolean;
  bossId: string | null;
  name: string;
  title: string;
  hp: number;
  maxHp: number;
  x: number;
  z: number;
  channeling?: boolean;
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

export interface WorldSnapshot {
  roomCode: string;
  phase: MatchPhase;
  countdownSeconds: number;
  matchElapsedSeconds: number;
  maxMapTiles: number;
  lockedDeckId: DeckThemeId | null;
  lockedDeckName: string;
  deckRemainingCount: number;
  deckTotalCount: number;
  deckVote: DeckVoteState;
  openingDraft: OpeningDraftState;
  players: PlayerState[];
  tiles: TileData[];
  openExits: OpenExitSlot[];
  resources: ResourceNodeState[];
  shrines: ShrineHazardState[];
  spawners: SpawnerState[];
  enemies: EnemyState[];
  projectiles: ProjectileState[];
  telegraphs: GroundTelegraphState[];
  loot: LootState[];
  floatingEvents: CombatFloatingEvent[];
  miniboss: MinibossStatus;
  zeppelin: ZeppelinStatus;
  banner: MatchBannerEvent | null;
  superlatives: MatchSuperlative[];
}

export interface LobbyUpdatePayload {
  name?: string;
  heroClass?: HeroId;
  ready?: boolean;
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

export interface PickTalentPayload {
  branch: 'A' | 'B';
}

export interface BuyUpgradePayload {
  upgradeType: UpgradeType;
}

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
