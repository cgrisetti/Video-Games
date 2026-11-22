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

export const TILE_WORLD_SIZE = 24; // 24x24 world units
export const TILE_GRID_CELLS = 12; // 12x12 logical cells per tile (2x2 world units each)
export const CELL_WORLD_SIZE = TILE_WORLD_SIZE / TILE_GRID_CELLS; // 2.0 units
export const MAX_MAP_TILES = 14; // Hard spatial cap (12-16 tiles per match)

export type HeroAnimState =
  | 'idle'
  | 'run'
  | 'attack'
  | 'attack_light'
  | 'attack_heavy'
  | 'skill_slam'
  | 'knockback'
  | 'cast'
  | 'die'
  | 'dead'
  | 'extracted';

export interface ObstacleData {
  id: string;
  x: number; // local to tile center (-12..+12)
  z: number; // local to tile center (-12..+12)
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

export interface TileData {
  id: string;
  gridX: number; // integer tile grid coordinate (0,0 is Fountain)
  gridZ: number; // integer tile grid coordinate
  biome: BiomeType;
  name: string;
  strategicTag: string;
  exits: CardinalDir[]; // open exits in world orientation after rotation
  rotation: number; // 0, 1, 2, 3 (multiples of 90 deg CW)
  obstacles: ObstacleData[];
  chestId: string | null;
  chestX: number; // local to tile center
  chestZ: number; // local to tile center
  chestOpened: boolean;
  corrupted?: boolean;
  discoveredBy: string | null;
  placedAt: number;
}

export interface PendingTileDraftOption {
  id: string;
  biome: BiomeType;
  name: string;
  strategicTag: string;
  description: string;
  baseExits: CardinalDir[];
  spawnerCount: number;
  bonusGoldCache: number;
}

export interface PendingTileDraft {
  id: string;
  playerId: string;
  options: [PendingTileDraftOption, PendingTileDraftOption];
  selectedIndex: 0 | 1;
  rotation: number; // 0..3
}

export interface OpenExitSlot {
  gridX: number;
  gridZ: number;
  requiredExits: CardinalDir[];
  fromDir: CardinalDir;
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
  | 'power_shield';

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
  primaryAttack: boolean; // LMB
  abilityQ: boolean; // KeyQ
  abilityW?: boolean; // KeyW (in MOBA QWER mode)
  abilityE: boolean; // KeyE / RMB / Shift
  abilityR: boolean; // KeyR (Ultimate)
  interact: boolean; // KeyF or Chest button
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
  players: PlayerState[];
  tiles: TileData[];
  openExits: OpenExitSlot[];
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

export interface SelectDraftOptionPayload {
  optionIndex: 0 | 1;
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

export function rotateExits(baseExits: CardinalDir[], rotationSteps: number): CardinalDir[] {
  const norm = ((rotationSteps % 4) + 4) % 4;
  return baseExits.map((dir) => {
    const idx = DIR_ORDER.indexOf(dir);
    return DIR_ORDER[(idx + norm) % 4];
  });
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
