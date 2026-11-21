export type HeroId = 'garrik' | 'vaelen' | 'lyra' | 'mirella';
// Keep HeroClass alias for backward compatibility across modules
export type HeroClass = HeroId;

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

export interface AbilityDescriptor {
  key: 'LMB' | 'Q' | 'E' | 'R';
  name: string;
  cooldown: number;
  description: string;
  telegraphShape: 'cone' | 'line' | 'circle' | 'self_ring';
  range: number;
  radius: number;
}

export interface TalentOption {
  id: string;
  tierLevel: 2 | 4 | 6;
  branch: 'A' | 'B';
  branchLabel: 'PvE / Macro' | 'Mobility / Disruption';
  name: string;
  description: string;
}

export interface HeroMetadata {
  id: HeroId;
  name: string;
  title: string;
  role: string;
  passiveName: string;
  passiveDesc: string;
  description: string;
  maxHp: number;
  moveSpeed: number;
  baseDamage: number;
  accentColor: string;
  abilities: {
    lmb: AbilityDescriptor;
    q: AbilityDescriptor;
    e: AbilityDescriptor;
    r: AbilityDescriptor;
  };
  talents: Record<2 | 4 | 6, [TalentOption, TalentOption]>;
}

export const HERO_ROSTER: Record<HeroId, HeroMetadata> = {
  garrik: {
    id: 'garrik',
    name: 'Thane Garrik',
    title: 'Ironbound Vanguard',
    role: 'Brawler & Zone Control',
    passiveName: 'Ironbound Bulwark',
    passiveDesc: 'Gains +10% Armor per nearby enemy or rival within 4.5m (stacks up to 40%).',
    description:
      'Broad-shouldered dwarven vanguard. Dominates choke points with sweeping cleaves, wall-slamming shield charges, and an earthquake ultimate.',
    maxHp: 185,
    moveSpeed: 7.4,
    baseDamage: 34,
    accentColor: '#c83e2b',
    abilities: {
      lmb: {
        key: 'LMB',
        name: 'Sundering Cleave',
        cooldown: 0.44,
        description: 'Sweeping broadsword cleave in a wide frontal cone.',
        telegraphShape: 'cone',
        range: 3.4,
        radius: 3.4,
      },
      q: {
        key: 'Q',
        name: 'Shield Charge',
        cooldown: 4.5,
        description: 'Charges forward, knocking foes back and stunning them (bonus damage into walls).',
        telegraphShape: 'line',
        range: 4.8,
        radius: 1.3,
      },
      e: {
        key: 'E',
        name: 'Iron Banner',
        cooldown: 9.0,
        description: 'Plants a war banner for 8s that taunts mobs and grants +25% Armor & Damage inside.',
        telegraphShape: 'circle',
        range: 5.5,
        radius: 3.8,
      },
      r: {
        key: 'R',
        name: 'Earthquake Slam',
        cooldown: 18.0,
        description: 'Ultimate (Lv.5): Shatters the earth in a 6.2m radius, dealing heavy damage and a 2.6s AoE Stun.',
        telegraphShape: 'self_ring',
        range: 0,
        radius: 6.2,
      },
    },
    talents: {
      2: [
        {
          id: 'garrik_2a',
          tierLevel: 2,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Siegebreaker Blade',
          description: '+35% Cleave damage vs Mob Spawners & +20% XP from hordes.',
        },
        {
          id: 'garrik_2b',
          tierLevel: 2,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Battering Ram',
          description: 'Shield Charge [Q] cooldown reduced by 1.2s and slows rivals.',
        },
      ],
      4: [
        {
          id: 'garrik_4a',
          tierLevel: 4,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Sanctum Tithe',
          description: 'Iron Banner [E] regenerates 12 HP/s and increases Gold drops by 30%.',
        },
        {
          id: 'garrik_4b',
          tierLevel: 4,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Dread Challenge',
          description: 'Playing any Gotcha Event Card grants Garrik a 4s Unstoppable Haste surge.',
        },
      ],
      6: [
        {
          id: 'garrik_6a',
          tierLevel: 6,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Titan’s Anvil',
          description: '+65 Max HP and Sundering Cleave unleashes shockwaves.',
        },
        {
          id: 'garrik_6b',
          tierLevel: 6,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Aftershock Rampart',
          description: 'Earthquake Slam [R] radius increased by +25% and pulls foes inward.',
        },
      ],
    },
  },
  vaelen: {
    id: 'vaelen',
    name: 'Vaelen',
    title: 'Ash-Mage of the Pyre',
    role: 'AoE Farmer & Area Denial',
    passiveName: 'Cinderbrand',
    passiveDesc: 'Abilities ignite foes for 4s. Burning enemies take +20% damage and explode on death.',
    description:
      'Crimson-robed pyromancer. Melts mob spawners, seals dungeon corridors with walls of flame, and calls down meteors.',
    maxHp: 125,
    moveSpeed: 7.7,
    baseDamage: 36,
    accentColor: '#e67e22',
    abilities: {
      lmb: {
        key: 'LMB',
        name: 'Firebolt',
        cooldown: 0.48,
        description: 'Hurls a blazing bolt that ignites targets and splashes cinder damage.',
        telegraphShape: 'line',
        range: 11.0,
        radius: 0.45,
      },
      q: {
        key: 'Q',
        name: 'Cinder Nova',
        cooldown: 4.2,
        description: 'Detonates a fiery blast at target ground location (1.75x damage vs Spawners).',
        telegraphShape: 'circle',
        range: 9.0,
        radius: 3.4,
      },
      e: {
        key: 'E',
        name: 'Flame Wall',
        cooldown: 9.5,
        description: 'Conjures a blazing barrier across a choke point for 6s that burns and blocks foes.',
        telegraphShape: 'circle',
        range: 8.5,
        radius: 2.6,
      },
      r: {
        key: 'R',
        name: 'Meteor Call',
        cooldown: 18.0,
        description: 'Ultimate (Lv.5): Summons a cataclysmic meteor after a 1.0s telegraph for massive AoE damage.',
        telegraphShape: 'circle',
        range: 11.5,
        radius: 5.2,
      },
    },
    talents: {
      2: [
        {
          id: 'vaelen_2a',
          tierLevel: 2,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Pyre Architect',
          description: 'Cinder Nova [Q] deals +50% damage to Spawners and refunds 1.2s on kills.',
        },
        {
          id: 'vaelen_2b',
          tierLevel: 2,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Cinderstep',
          description: 'Casting Flame Wall [E] grants +35% Move Speed for 4 seconds.',
        },
      ],
      4: [
        {
          id: 'vaelen_4a',
          tierLevel: 4,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Volatile Ash',
          description: 'Cinderbrand death explosions deal +45% damage in a wider radius.',
        },
        {
          id: 'vaelen_4b',
          tierLevel: 4,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Scorched Sabotage',
          description: 'Playing a Gotcha Card ignites all enemies near rival heroes.',
        },
      ],
      6: [
        {
          id: 'vaelen_6a',
          tierLevel: 6,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Archmage’s Furnace',
          description: '+30% Ability Damage and +25% Gold/XP from all sources.',
        },
        {
          id: 'vaelen_6b',
          tierLevel: 6,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Starfall Cataclysm',
          description: 'Meteor Call [R] stuns for 1.8s and leaves a burning crater.',
        },
      ],
    },
  },
  lyra: {
    id: 'lyra',
    name: 'Lyra',
    title: 'Briar-Ranger of the Deepwood',
    role: 'Mobile Skirmisher & Boss Hunter',
    passiveName: 'Windrunner’s Stride',
    passiveDesc: 'Gains +25% Move Speed after any takedown or when kiting away from threats.',
    description:
      'Cloaked sylvan sharpshooter. Kites hordes effortlessly, roots rivals in briar snares, and executes bosses with Hunter’s Mark.',
    maxHp: 135,
    moveSpeed: 9.0,
    baseDamage: 28,
    accentColor: '#4c8c4a',
    abilities: {
      lmb: {
        key: 'LMB',
        name: 'Piercing Volley',
        cooldown: 0.32,
        description: 'Rapid longbow arrow that pierces through up to 3 enemies in a line.',
        telegraphShape: 'line',
        range: 12.5,
        radius: 0.35,
      },
      q: {
        key: 'Q',
        name: 'Briar Snare Trap',
        cooldown: 5.0,
        description: 'Tosses a thorn snare that roots & stuns enemies or rivals in a 3.2m zone for 2.2s.',
        telegraphShape: 'circle',
        range: 8.5,
        radius: 3.2,
      },
      e: {
        key: 'E',
        name: 'Vault Dash',
        cooldown: 4.5,
        description: 'Acrobatic 4.8m dash in aim direction, granting Haste and empowering your next shot.',
        telegraphShape: 'line',
        range: 4.8,
        radius: 1.0,
      },
      r: {
        key: 'R',
        name: 'Hunter’s Mark',
        cooldown: 16.0,
        description: 'Ultimate (Lv.5): Fires a lethal deadeye bolt dealing massive burst (2.2x vs Miniboss & Elites).',
        telegraphShape: 'line',
        range: 15.0,
        radius: 0.65,
      },
    },
    talents: {
      2: [
        {
          id: 'lyra_2a',
          tierLevel: 2,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Giant Slayer’s Quiver',
          description: '+35% damage against the Miniboss, Elites, and Mob Spawners.',
        },
        {
          id: 'lyra_2b',
          tierLevel: 2,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Thornbind Snare',
          description: 'Briar Snare [Q] radius increased and steals 15% Move Speed from snared foes.',
        },
      ],
      4: [
        {
          id: 'lyra_4a',
          tierLevel: 4,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Bounty Tracker',
          description: 'Every takedown grants +8 bonus Gold and heals 12 HP.',
        },
        {
          id: 'lyra_4b',
          tierLevel: 4,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Shadowstep Vault',
          description: 'Vault Dash [E] cooldown reduced by 1.3s and drops caltrops behind.',
        },
      ],
      6: [
        {
          id: 'lyra_6a',
          tierLevel: 6,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Heartseeker Volley',
          description: 'Piercing Volley arrows travel faster and deal +35% critical damage.',
        },
        {
          id: 'lyra_6b',
          tierLevel: 6,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Executioner’s Trophy',
          description: 'Hunter’s Mark [R] resets Vault Dash [E] and grants a free Gotcha Card on kill.',
        },
      ],
    },
  },
  mirella: {
    id: 'mirella',
    name: 'Mirella',
    title: 'Frostbinder of the Spire',
    role: 'Crowd Control & Saboteur',
    passiveName: 'Permafrost Chill',
    passiveDesc: 'Abilities apply Chill for 3.5s, slowing enemy and rival movement by 35%.',
    description:
      'Twilight cryomancer. Freezes packs solid, erects solid glacial pillars to seal corridors, and commands a Fountain-controlling Blizzard.',
    maxHp: 130,
    moveSpeed: 7.9,
    baseDamage: 31,
    accentColor: '#38bdf8',
    abilities: {
      lmb: {
        key: 'LMB',
        name: 'Ice Shard',
        cooldown: 0.42,
        description: 'Launches a crystalline frost lance that chills and shatters on impact.',
        telegraphShape: 'line',
        range: 11.5,
        radius: 0.4,
      },
      q: {
        key: 'Q',
        name: 'Frost Ring',
        cooldown: 5.2,
        description: 'Unleashes an expanding 4.2m ring of frost that freezes nearby threats for 2.0s.',
        telegraphShape: 'self_ring',
        range: 0,
        radius: 4.2,
      },
      e: {
        key: 'E',
        name: 'Glacial Pillar',
        cooldown: 8.5,
        description: 'Raises a solid ice spire at target location for 8s, blocking corridors and chilling foes.',
        telegraphShape: 'circle',
        range: 8.5,
        radius: 2.0,
      },
      r: {
        key: 'R',
        name: 'Blizzard',
        cooldown: 18.0,
        description: 'Ultimate (Lv.5): Summons a 6.0m freezing storm for 5s that damages and heavily slows all inside.',
        telegraphShape: 'circle',
        range: 10.5,
        radius: 6.0,
      },
    },
    talents: {
      2: [
        {
          id: 'mirella_2a',
          tierLevel: 2,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Shatterfrost',
          description: 'Chilled enemies and Spawners take +35% damage from Ice Shard.',
        },
        {
          id: 'mirella_2b',
          tierLevel: 2,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Glacial Fortress',
          description: 'Glacial Pillar [E] lasts 12s and explodes in a freezing blast when formed.',
        },
      ],
      4: [
        {
          id: 'mirella_4a',
          tierLevel: 4,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Crystalline Harvest',
          description: 'Freezing foes with Frost Ring [Q] drops bonus XP orbs and restores 25 HP.',
        },
        {
          id: 'mirella_4b',
          tierLevel: 4,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Saboteur’s Pact',
          description: 'Playing any Gotcha Card awards +120 Sabotage Score and chills rivals.',
        },
      ],
      6: [
        {
          id: 'mirella_6a',
          tierLevel: 6,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Winter’s Sovereign',
          description: '+40% Frost Ring damage and +25% Cooldown Reduction on all abilities.',
        },
        {
          id: 'mirella_6b',
          tierLevel: 6,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Whiteout Squall',
          description: 'Blizzard [R] freezes enemies solid at the center and grants Mirella an Ice Aegis.',
        },
      ],
    },
  },
};

export const HERO_CLASSES = HERO_ROSTER;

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
  corrupted?: boolean; // True during Reverse-Dungeon Extraction when outer tiles collapse with Abyssal Fog
  discoveredBy: string | null;
  placedAt: number;
}

export interface PendingTileDraftOption {
  id: string;
  biome: BiomeType;
  name: string;
  strategicTag: string; // e.g., "High XP / Dense Spawners" vs "High Gold / Safer Market"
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
  isBoss?: boolean;
}

export type ProjectileKind =
  | 'arrow'
  | 'fireball'
  | 'ice_shard'
  | 'hunters_mark'
  | 'cult_bolt'
  | 'cleave_slash'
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
  kind: 'meteor' | 'blizzard' | 'iron_banner' | 'flame_wall' | 'boss_smash' | 'briar_snare';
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
  abilityQ: boolean; // Q or RMB
  abilityE: boolean; // E or Shift
  abilityR: boolean; // R (Ultimate at Lv.5)
  interact: boolean; // F or Chest button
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
  animState: 'idle' | 'run' | 'attack' | 'cast' | 'dead' | 'extracted';
  // Stats
  hp: number;
  maxHp: number;
  armorStacks: number; // Garrik passive or shield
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
  chosenTalents: string[]; // talent IDs picked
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
}

export interface ZeppelinStatus {
  arrived: boolean;
  tileGridX: number; // Always 0 (Central Fountain) in Reverse-Dungeon mode
  tileGridZ: number; // Always 0 (Central Fountain)
  worldX: number; // 0
  worldZ: number; // 0
  countdownSeconds: number;
  corruptedRingRadius: number; // Outer tiles beyond this Manhattan/radial distance are engulfed in Abyssal Fog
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
