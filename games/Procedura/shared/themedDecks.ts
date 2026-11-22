import {
  BiomeType,
  CardObstacleBlueprint,
  CardResourceBlueprint,
  CardShrineHazardBlueprint,
  CardinalDir,
  DeckThemeId,
  EdgeFeatureKind,
  ObstacleData,
  PendingTileDraftOption,
  ResourceNodeKind,
  ShrineHazardKind,
  SpawnerType,
  ThemedDeckMeta,
  TileCardDefinition,
} from './protocol.js';

export type PlayableBiome = Exclude<BiomeType, 'fountain'>;

/**
 * Mulberry32 deterministic PRNG so a locked deck + seed shuffles identically
 * and reproducibly across runs.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleDeterministic<T>(items: readonly T[], seed: number): T[] {
  const arr = [...items];
  const rng = createSeededRng(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export const DECK_THEMES: Record<DeckThemeId, ThemedDeckMeta> = {
  emerald_weald: {
    id: 'emerald_weald',
    name: 'The Whispering Weald',
    subtitle: '36 Fixed Cards • Ancient Groves, Moss Caverns & Border Shrines',
    cardCount: 36,
    themeLore:
      'Once the royal hunting marches surrounding the Sanctum Fountain, the Weald swallowed old watchroads in silver mist. Rangers know its sunlit clearings hide sunpetal groves and ancient stone wells—and that where the pines thin, cavern mouths open into goblin warrens.',
    gameplayFocus:
      'Wide flanking sightlines, abundant Healing & Sunpetal resource clusters, organic forest-to-cavern border loops.',
    difficultyLabel: 'Balanced Frontier',
    accentColor: '#4ade80',
    biomeMix: [
      { biome: 'whispering_forest', count: 16, label: 'Forest Glades' },
      { biome: 'mossy_cavern', count: 8, label: 'Root Caverns' },
      { biome: 'ruined_market', count: 6, label: 'Overgrown Outposts' },
      { biome: 'sunken_courtyard', count: 6, label: 'Sylvan Sanctums' },
    ],
  },
  ironpeak_delve: {
    id: 'ironpeak_delve',
    name: 'The Ironpeak Delve',
    subtitle: '36 Fixed Cards • Deep Quarries, Crystal Shafts & Dwarven Halls',
    cardCount: 36,
    themeLore:
      'Beneath the fountain’s roots lie the abandoned mithril workings of Clan Ironpeak. Collapse-scarred galleries connect glittering ore seams to subterranean trade courts and volcanic cinder vents—a rich, high-danger proving ground for veteran delvers.',
    gameplayFocus:
      'High mob density for fast Level 5 Ultimates, dense Mithril Ore veins, Cinder Vent hazards, and tight choke sightlines.',
    difficultyLabel: 'High Risk • High XP',
    accentColor: '#f59e0b',
    biomeMix: [
      { biome: 'mossy_cavern', count: 16, label: 'Deep Caverns' },
      { biome: 'ruined_market', count: 8, label: 'Dwarven Bazaars' },
      { biome: 'sunken_courtyard', count: 7, label: 'Forge Sanctums' },
      { biome: 'whispering_forest', count: 5, label: 'Fungal Rim Groves' },
    ],
  },
  sunken_empire: {
    id: 'sunken_empire',
    name: 'The Sunken Empire',
    subtitle: '36 Fixed Cards • Flooded Cloisters, Imperial Markets & Arcane Rifts',
    cardCount: 36,
    themeLore:
      'When the First Crown shattered, half the marble capital sank beneath a permanent pall of twilight shadow. Its colonnades, gilded exchanges, and obelisk plazas remain frozen in time—teeming with Abyssal cultists guarding priceless imperial relics.',
    gameplayFocus:
      'Relic & Gold economy powerhouse, Arcane Obelisks and War-Drum shrines, long diagonal marble sightlines.',
    difficultyLabel: 'Tactical • Relic Rich',
    accentColor: '#38bdf8',
    biomeMix: [
      { biome: 'sunken_courtyard', count: 14, label: 'Marble Cloisters' },
      { biome: 'ruined_market', count: 11, label: 'Gilded Exchanges' },
      { biome: 'whispering_forest', count: 6, label: 'Overgrown Gardens' },
      { biome: 'mossy_cavern', count: 5, label: 'Flooded Cisterns' },
    ],
  },
};

export const DECK_THEME_LIST: ThemedDeckMeta[] = [
  DECK_THEMES.emerald_weald,
  DECK_THEMES.ironpeak_delve,
  DECK_THEMES.sunken_empire,
];

interface CardSeedSpec {
  name: string;
  biome: PlayableBiome;
  pattern:
    | 'crossroads_glade'
    | 'amphitheater'
    | 'twin_promenade'
    | 'shrine_hollow'
    | 'quarry_terrace'
    | 'l_bend_overlook'
    | 'cloister_ring'
    | 'bazaar_plaza';
  exits: CardinalDir[];
  mobDensity: 'Low' | 'Moderate' | 'High' | 'Extreme';
  spawnerCount: number;
  bonusGold: number;
  resourceKind: ResourceNodeKind;
  shrineKind: ShrineHazardKind | null;
  edgeOverride?: Partial<Record<CardinalDir, EdgeFeatureKind>>;
  sightlines: string;
  lore: string;
}

const BIOME_DEFAULTS: Record<
  PlayableBiome,
  {
    accentColor: string;
    primaryEdge: EdgeFeatureKind;
    secondaryEdge: EdgeFeatureKind;
    spawnerKind: SpawnerType;
    spawnerName: string;
    obsPrimary: ObstacleData['kind'];
    obsSecondary: ObstacleData['kind'];
    obsAccent: ObstacleData['kind'];
  }
> = {
  whispering_forest: {
    accentColor: '#4ade80',
    primaryEdge: 'forest_canopy',
    secondaryEdge: 'open_clearing',
    spawnerKind: 'goblin_camp',
    spawnerName: 'Briar War-Camp',
    obsPrimary: 'tree',
    obsSecondary: 'rubble',
    obsAccent: 'brazier',
  },
  mossy_cavern: {
    accentColor: '#60a5fa',
    primaryEdge: 'cliff_cave',
    secondaryEdge: 'rocky_outcrop',
    spawnerKind: 'crypt_mound',
    spawnerName: 'Ossuary Grave Mound',
    obsPrimary: 'stalagmite',
    obsSecondary: 'rubble',
    obsAccent: 'brazier',
  },
  ruined_market: {
    accentColor: '#f59e0b',
    primaryEdge: 'ruined_colonnade',
    secondaryEdge: 'open_clearing',
    spawnerKind: 'goblin_camp',
    spawnerName: 'Raider Barricade Tent',
    obsPrimary: 'market_stall',
    obsSecondary: 'pillar',
    obsAccent: 'brazier',
  },
  sunken_courtyard: {
    accentColor: '#2dd4bf',
    primaryEdge: 'ruined_colonnade',
    secondaryEdge: 'rocky_outcrop',
    spawnerKind: 'cult_portal',
    spawnerName: 'Abyssal Void Rift',
    obsPrimary: 'statue',
    obsSecondary: 'pillar',
    obsAccent: 'brazier',
  },
};

const RESOURCE_INFO: Record<ResourceNodeKind, { name: string; baseValue: number }> = {
  mithril_ore: { name: 'Mithril Ore Vein', baseValue: 35 },
  sunpetal_herb: { name: 'Sunpetal Grove', baseValue: 45 },
  relic_cache: { name: 'Imperial Relic Coffer', baseValue: 42 },
  arcane_crystal: { name: 'Arcane Crystal Spire', baseValue: 55 },
};

const SHRINE_INFO: Record<
  ShrineHazardKind,
  { name: string; description: string; radius: number; isHazard: boolean }
> = {
  healing_shrine: {
    name: 'Spring of Renewal',
    description: 'Restores +55 HP & cleanses chill when approached (18s recharge).',
    radius: 4.0,
    isHazard: false,
  },
  war_drum_shrine: {
    name: 'Ancestor War-Drum',
    description: 'Grants +35% Haste & Might for 10s when struck (22s recharge).',
    radius: 4.0,
    isHazard: false,
  },
  cinder_vent: {
    name: 'Volcanic Cinder Vent',
    description: 'Hazard: Erupts periodically, scorching foes & careless heroes alike.',
    radius: 4.4,
    isHazard: true,
  },
  briar_thorns: {
    name: 'Thornmire Snare',
    description: 'Hazard: Grasping roots chill & slow units crossing the center.',
    radius: 4.6,
    isHazard: true,
  },
  arcane_obelisk: {
    name: 'Runic Echo Obelisk',
    description: 'Surges cooldown recovery & grants +35 XP when attuned (20s recharge).',
    radius: 4.2,
    isHazard: false,
  },
};

/**
 * Generates deterministic 2x-scaled (48x48, local -24..+24) obstacle, spawner, resource,
 * shrine, and chest blueprints for each architectural layout archetype.
 * All lanes remain spacious (>= 9 units wide) so heroes never get snagged in corners.
 */
function buildDeterministicLayout(
  spec: CardSeedSpec,
  cardIndex: number
): {
  obstacles: CardObstacleBlueprint[];
  spawnerSlots: [number, number][];
  resourceNodes: CardResourceBlueprint[];
  shrineHazard: CardShrineHazardBlueprint | null;
  chestOffset: [number, number];
} {
  const b = BIOME_DEFAULTS[spec.biome];
  const obstacles: CardObstacleBlueprint[] = [];
  let spawnerSlots: [number, number][] = [];
  let resourceCoords: [number, number][] = [];
  let shrineCoord: [number, number] = [0, 0];
  let chestOffset: [number, number] = [0, -5.5];

  const rad = (kind: ObstacleData['kind']) =>
    kind === 'market_stall' ? 2.1 : kind === 'tree' ? 1.85 : kind === 'statue' ? 1.65 : 1.5;

  const pushObs = (x: number, z: number, kind: ObstacleData['kind'], scale = 1.15) => {
    obstacles.push({ x, z, radius: rad(kind), kind, scale });
  };

  switch (spec.pattern) {
    case 'crossroads_glade':
      // Wide 4-corner clusters leaving broad 14-unit cardinal avenues
      pushObs(-12.5, -12.5, b.obsPrimary, 1.35);
      pushObs(-15.5, -9.2, b.obsSecondary, 1.05);
      pushObs(12.5, -12.5, b.obsPrimary, 1.3);
      pushObs(15.2, -9.4, b.obsSecondary, 1.0);
      pushObs(-12.5, 12.5, b.obsPrimary, 1.28);
      pushObs(-9.5, 15.2, b.obsSecondary, 1.05);
      pushObs(12.5, 12.5, b.obsPrimary, 1.35);
      pushObs(9.2, 15.4, b.obsAccent, 1.05);
      spawnerSlots = [
        [-10.5, 9.5],
        [10.5, -9.5],
        [10.5, 9.5],
      ];
      resourceCoords = [
        [-14.0, -4.5],
        [14.0, 4.5],
      ];
      shrineCoord = [0, 0];
      chestOffset = [0, -7.2];
      break;

    case 'amphitheater':
      // Circular ring of cover around a dramatic central arena
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI) / 3 + Math.PI / 6;
        const r = 11.8;
        pushObs(
          Number((Math.cos(ang) * r).toFixed(1)),
          Number((Math.sin(ang) * r).toFixed(1)),
          i % 2 === 0 ? b.obsPrimary : b.obsSecondary,
          1.22
        );
      }
      pushObs(-16.0, -14.0, b.obsAccent, 1.05);
      pushObs(16.0, 14.0, b.obsAccent, 1.05);
      spawnerSlots = [
        [0, -14.8],
        [13.5, 8.0],
        [-13.5, 8.0],
      ];
      resourceCoords = [
        [-15.5, 0],
        [15.5, 0],
      ];
      shrineCoord = [0, 0];
      chestOffset = [5.2, 5.2];
      break;

    case 'twin_promenade':
      // Parallel flanking cover lines creating crisp ranged sightlines
      pushObs(-8.5, -11.5, b.obsPrimary, 1.25);
      pushObs(8.5, -11.5, b.obsPrimary, 1.25);
      pushObs(-8.5, 0.5, b.obsSecondary, 1.15);
      pushObs(8.5, 0.5, b.obsSecondary, 1.15);
      pushObs(-8.5, 11.5, b.obsPrimary, 1.25);
      pushObs(8.5, 11.5, b.obsPrimary, 1.25);
      pushObs(-15.8, -6.0, b.obsAccent, 1.0);
      pushObs(15.8, 6.0, b.obsAccent, 1.0);
      spawnerSlots = [
        [-14.5, 12.5],
        [14.5, -12.5],
        [0, 13.5],
      ];
      resourceCoords = [
        [-14.5, -13.0],
        [14.5, 13.0],
      ];
      shrineCoord = [0, -3.5];
      chestOffset = [0, 4.8];
      break;

    case 'shrine_hollow':
      // Protective crescent sheltering a central shrine/resource oasis
      pushObs(-11.0, -11.5, b.obsPrimary, 1.32);
      pushObs(11.0, -11.5, b.obsPrimary, 1.32);
      pushObs(-14.8, 2.5, b.obsPrimary, 1.25);
      pushObs(14.8, 2.5, b.obsPrimary, 1.25);
      pushObs(-9.5, 14.0, b.obsSecondary, 1.15);
      pushObs(9.5, 14.0, b.obsSecondary, 1.15);
      pushObs(-5.8, -5.8, b.obsAccent, 1.0);
      pushObs(5.8, -5.8, b.obsAccent, 1.0);
      spawnerSlots = [
        [-13.0, -13.5],
        [13.0, 13.5],
        [13.0, -13.5],
      ];
      resourceCoords = [
        [-7.2, 6.8],
        [7.2, 6.8],
        [0, 12.5],
      ];
      shrineCoord = [0, 0];
      chestOffset = [0, -9.2];
      break;

    case 'quarry_terrace':
      // Diagonal staggered rocky terraces with flanking ambush alcoves
      pushObs(-13.5, -10.5, b.obsPrimary, 1.38);
      pushObs(-5.5, -13.5, b.obsSecondary, 1.18);
      pushObs(13.5, 10.5, b.obsPrimary, 1.38);
      pushObs(5.5, 13.5, b.obsSecondary, 1.18);
      pushObs(11.5, -11.5, b.obsPrimary, 1.25);
      pushObs(-11.5, 11.5, b.obsPrimary, 1.25);
      pushObs(0, -1.5, b.obsAccent, 1.1);
      spawnerSlots = [
        [13.5, -4.5],
        [-13.5, 4.5],
        [0, 14.2],
      ];
      resourceCoords = [
        [9.5, -14.8],
        [-9.5, 14.8],
      ];
      shrineCoord = [-4.2, -3.2];
      chestOffset = [5.8, 4.2];
      break;

    case 'l_bend_overlook':
      // Asymmetric sweeping flank bend ideal for NE/SW diagonal connectors
      pushObs(-13.5, -13.5, b.obsPrimary, 1.42);
      pushObs(-9.0, -14.8, b.obsSecondary, 1.12);
      pushObs(-14.8, -8.5, b.obsSecondary, 1.12);
      pushObs(13.0, 12.8, b.obsPrimary, 1.35);
      pushObs(14.5, -11.0, b.obsPrimary, 1.22);
      pushObs(-11.5, 13.8, b.obsPrimary, 1.22);
      pushObs(4.5, -4.5, b.obsAccent, 1.05);
      spawnerSlots = [
        [12.5, -13.0],
        [-12.5, 12.5],
        [13.0, 5.5],
      ];
      resourceCoords = [
        [-6.5, -6.5],
        [12.5, 12.0],
      ];
      shrineCoord = [-4.5, 4.5];
      chestOffset = [6.2, -7.8];
      break;

    case 'cloister_ring':
      // Four grand monument pillars framing an open inner courtyard
      pushObs(-8.2, -8.2, b.obsPrimary, 1.28);
      pushObs(8.2, -8.2, b.obsPrimary, 1.28);
      pushObs(-8.2, 8.2, b.obsPrimary, 1.28);
      pushObs(8.2, 8.2, b.obsPrimary, 1.28);
      pushObs(-16.0, -14.5, b.obsSecondary, 1.18);
      pushObs(16.0, -14.5, b.obsSecondary, 1.18);
      pushObs(-16.0, 14.5, b.obsSecondary, 1.18);
      pushObs(16.0, 14.5, b.obsSecondary, 1.18);
      spawnerSlots = [
        [-14.5, 0],
        [14.5, 0],
        [0, 14.5],
      ];
      resourceCoords = [
        [0, -13.5],
        [13.5, 11.0],
      ];
      shrineCoord = [0, 0];
      chestOffset = [0, 6.2];
      break;

    case 'bazaar_plaza':
    default:
      // Staggered market stalls & braziers with rich gold/relic nooks
      pushObs(-11.8, -9.8, b.obsPrimary, 1.25);
      pushObs(11.8, -9.8, b.obsPrimary, 1.25);
      pushObs(-11.8, 9.8, b.obsPrimary, 1.25);
      pushObs(11.8, 9.8, b.obsPrimary, 1.25);
      pushObs(-15.5, 0, b.obsSecondary, 1.1);
      pushObs(15.5, 0, b.obsSecondary, 1.1);
      pushObs(-5.5, -5.5, b.obsAccent, 1.0);
      pushObs(5.5, 5.5, b.obsAccent, 1.0);
      spawnerSlots = [
        [-12.0, 14.5],
        [12.0, -14.5],
        [13.5, 13.5],
      ];
      resourceCoords = [
        [-14.5, -14.0],
        [14.5, 14.0],
        [0, -12.5],
      ];
      shrineCoord = [0, 0];
      chestOffset = [-4.8, 5.2];
      break;
  }

  const resMeta = RESOURCE_INFO[spec.resourceKind];
  const resourceNodes: CardResourceBlueprint[] = resourceCoords.map(([rx, rz], idx) => ({
    kind: spec.resourceKind,
    name: resMeta.name,
    x: rx,
    z: rz,
    value: resMeta.baseValue + ((cardIndex + idx) % 3) * 8,
  }));

  let shrineHazard: CardShrineHazardBlueprint | null = null;
  if (spec.shrineKind) {
    const sh = SHRINE_INFO[spec.shrineKind];
    shrineHazard = {
      kind: spec.shrineKind,
      name: sh.name,
      description: sh.description,
      x: shrineCoord[0],
      z: shrineCoord[1],
      radius: sh.radius,
      isHazard: sh.isHazard,
    };
  }

  return {
    obstacles,
    spawnerSlots: spawnerSlots.slice(0, Math.max(1, spec.spawnerCount)),
    resourceNodes,
    shrineHazard,
    chestOffset,
  };
}

function buildEdgeFeatures(spec: CardSeedSpec): Record<CardinalDir, EdgeFeatureKind> {
  const b = BIOME_DEFAULTS[spec.biome];
  const base: Record<CardinalDir, EdgeFeatureKind> = {
    N: spec.exits.includes('N') ? b.secondaryEdge : b.primaryEdge,
    E: spec.exits.includes('E') ? b.secondaryEdge : b.primaryEdge,
    S: spec.exits.includes('S') ? b.secondaryEdge : b.primaryEdge,
    W: spec.exits.includes('W') ? b.secondaryEdge : b.primaryEdge,
  };
  if (spec.edgeOverride) {
    return { ...base, ...spec.edgeOverride };
  }
  return base;
}

function compileDeck(deckId: DeckThemeId, specs: CardSeedSpec[]): TileCardDefinition[] {
  return specs.map((spec, idx) => {
    const cardNumber = idx + 1;
    const b = BIOME_DEFAULTS[spec.biome];
    const layout = buildDeterministicLayout(spec, idx);
    const numStr = String(cardNumber).padStart(2, '0');
    const shrineTag = layout.shrineHazard ? ` • ${layout.shrineHazard.name}` : '';
    const strategicTag = `${spec.mobDensity} Mobs (${spec.spawnerCount}) • +${spec.bonusGold}g${shrineTag}`;

    return {
      id: `${deckId}_${numStr}`,
      deckId,
      cardNumber,
      name: spec.name,
      biome: spec.biome,
      strategicTag,
      description: `${spec.sightlines} Drops ${layout.resourceNodes.length}x ${RESOURCE_INFO[spec.resourceKind].name} and +${spec.bonusGold}g discovery cache.`,
      lore: spec.lore,
      sightlines: spec.sightlines,
      mobDensity: spec.mobDensity,
      baseExits: [...spec.exits],
      edgeFeatures: buildEdgeFeatures(spec),
      spawnerKind: b.spawnerKind,
      spawnerName: b.spawnerName,
      spawnerCount: spec.spawnerCount,
      spawnerSlots: layout.spawnerSlots,
      bonusGoldCache: spec.bonusGold,
      obstacles: layout.obstacles,
      resourceNodes: layout.resourceNodes,
      shrineHazard: layout.shrineHazard,
      chestOffset: layout.chestOffset,
      accentColor: b.accentColor,
    };
  });
}

// ============================================================================
// DECK 1: THE WHISPERING WEALD (36 Fixed Deterministic Cards)
// ============================================================================
const EMERALD_WEALD_SPECS: CardSeedSpec[] = [
  {
    name: 'Sunlit Canopy Crossing',
    biome: 'whispering_forest',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 40,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'healing_shrine',
    edgeOverride: { N: 'forest_canopy', E: 'open_clearing', S: 'open_clearing', W: 'forest_canopy' },
    sightlines: 'Open 4-way sylvan crossroads with clear central healing well.',
    lore: 'Rangers mark these four oak trunks with gold ochre; any path through the Weald eventually circles back here.',
  },
  {
    name: 'Briarwood Hollow',
    biome: 'whispering_forest',
    pattern: 'shrine_hollow',
    exits: ['N', 'E', 'S'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 35,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'briar_thorns',
    edgeOverride: { W: 'forest_canopy', E: 'open_clearing' },
    sightlines: 'Crescent tree screen protects flanking approaches around a thorny center.',
    lore: 'Wild brambles drink the mist here; nimble scouts skirt the outer root ring to avoid being snared.',
  },
  {
    name: 'Rootmouth Grotto',
    biome: 'mossy_cavern',
    pattern: 'l_bend_overlook',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 30,
    resourceKind: 'mithril_ore',
    shrineKind: 'arcane_obelisk',
    edgeOverride: { N: 'cliff_cave', W: 'forest_canopy', E: 'rocky_outcrop', S: 'cliff_cave' },
    sightlines: 'Forest roots spill down into jagged cave stone—strong diagonal ambush angles.',
    lore: 'Where giant ironwood roots crack the hillside, ancient moss-lit tunnels breathe cool air into the forest.',
  },
  {
    name: 'Mossbrook Market Arch',
    biome: 'ruined_market',
    pattern: 'bazaar_plaza',
    exits: ['N', 'E', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 55,
    resourceKind: 'relic_cache',
    shrineKind: 'war_drum_shrine',
    edgeOverride: { S: 'ruined_colonnade', N: 'open_clearing' },
    sightlines: 'Wide central trade lane framed by covered stalls for kiting ranged mobs.',
    lore: 'Forest caravans once traded silver pelts under crimson awnings before the mist swallowed the toll road.',
  },
  {
    name: 'Elderstag Amphitheater',
    biome: 'whispering_forest',
    pattern: 'amphitheater',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 40,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Circular ring of ancient trunks gives 360-degree kiting loops.',
    lore: 'Druids beat hollow oak drums here to rally hunters before the autumn horn.',
  },
  {
    name: 'Fernstone Passage',
    biome: 'mossy_cavern',
    pattern: 'twin_promenade',
    exits: ['N', 'S', 'E'],
    mobDensity: 'High',
    spawnerCount: 3,
    bonusGold: 25,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    edgeOverride: { W: 'cliff_cave', E: 'forest_canopy' },
    sightlines: 'Twin stalagmite rows channel hordes into clean AoE kill-lanes.',
    lore: 'Luminous ferns cling to wet limestone pillars, lighting the way for dwarven prospectors.',
  },
  {
    name: 'Moonwell Cloister',
    biome: 'sunken_courtyard',
    pattern: 'cloister_ring',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 35,
    resourceKind: 'arcane_crystal',
    shrineKind: 'healing_shrine',
    sightlines: 'Four marble statues guard clear sightlines across a restorative courtyard.',
    lore: 'Rainwater gathers in silver runes etched before the Sanctum Fountain was raised.',
  },
  {
    name: 'Timberwatch Clearing',
    biome: 'whispering_forest',
    pattern: 'twin_promenade',
    exits: ['E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 45,
    resourceKind: 'sunpetal_herb',
    shrineKind: null,
    sightlines: 'Long east-west woodland avenue ideal for rapid Zeppelin retreats.',
    lore: 'Old logging tracks still hold firm beneath needles and moss, allowing wagons—or fleeing heroes—full speed.',
  },
  {
    name: 'Sylvan Wayfarer Bend',
    biome: 'whispering_forest',
    pattern: 'l_bend_overlook',
    exits: ['S', 'W', 'N'],
    mobDensity: 'Moderate',
    spawnerCount: 1,
    bonusGold: 42,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'healing_shrine',
    sightlines: 'Sweeping flank curve built to stitch NE or SW wings into a loop.',
    lore: 'Lantern stones placed by the Briar-Rangers mark safe turns where mist grows thickest.',
  },
  {
    name: 'Goblin Timberyard',
    biome: 'ruined_market',
    pattern: 'quarry_terrace',
    exits: ['N', 'E', 'S'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 52,
    resourceKind: 'relic_cache',
    shrineKind: null,
    sightlines: 'Staggered timber stacks break enemy projectile lines.',
    lore: 'Raiders stripped the sawmills for war-tents, leaving behind half-buried strongboxes.',
  },
  {
    name: 'Whispering Pine Verge',
    biome: 'whispering_forest',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 38,
    resourceKind: 'sunpetal_herb',
    shrineKind: null,
    edgeOverride: { N: 'forest_canopy', E: 'forest_canopy', S: 'open_clearing', W: 'open_clearing' },
    sightlines: 'Airy needle-carpeted crossroads with fast rotation to all 4 edges.',
    lore: 'When the wind turns north, the pines hum a low chord warning of the approaching Warlord.',
  },
  {
    name: 'Lichen-Drape Sinkhole',
    biome: 'mossy_cavern',
    pattern: 'amphitheater',
    exits: ['N', 'W', 'S'],
    mobDensity: 'High',
    spawnerCount: 3,
    bonusGold: 28,
    resourceKind: 'mithril_ore',
    shrineKind: 'cinder_vent',
    edgeOverride: { E: 'cliff_cave', N: 'rocky_outcrop' },
    sightlines: 'Wide cavern bowl with a central thermal hazard and outer kiting rim.',
    lore: 'Steam rises through moss carpets where ancient mine shafts pierced a warm fissure.',
  },
  {
    name: 'Heartwood Sanctuary',
    biome: 'whispering_forest',
    pattern: 'shrine_hollow',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 36,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'healing_shrine',
    sightlines: 'Open four-way sanctuary ring anchored by a glowing forest spring.',
    lore: 'Even Goblins hesitate before entering the Heartwood ring; its waters mend torn steel and flesh.',
  },
  {
    name: 'Overgrown Tollbridge',
    biome: 'ruined_market',
    pattern: 'twin_promenade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 1,
    bonusGold: 60,
    resourceKind: 'relic_cache',
    shrineKind: null,
    sightlines: 'High-gold straight promenade flanked by broken tollhouses.',
    lore: 'Every merchant entering the capital dropped a silver crown into the bridge urns—many still lie scattered.',
  },
  {
    name: 'Twilight Vine Cloister',
    biome: 'sunken_courtyard',
    pattern: 'cloister_ring',
    exits: ['E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 32,
    resourceKind: 'arcane_crystal',
    shrineKind: 'arcane_obelisk',
    sightlines: 'Symmetrical pillar arena rewarding AoE burst around the central obelisk.',
    lore: 'Ivy binds fallen marble monarchs to arcane pillars that still hum with stolen ley-power.',
  },
  {
    name: 'Greenstone Ravine',
    biome: 'mossy_cavern',
    pattern: 'quarry_terrace',
    exits: ['N', 'E', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 34,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    edgeOverride: { S: 'cliff_cave', W: 'rocky_outcrop' },
    sightlines: 'Terraced boulders create elevated cover pockets against cultist bolts.',
    lore: 'Emerald veins streak the cliff face, prized by weapon-smiths at the Sanctum Fountain.',
  },
  {
    name: 'Hunter’s Bivouac',
    biome: 'whispering_forest',
    pattern: 'bazaar_plaza',
    exits: ['N', 'E', 'S'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 48,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Spacious camp clearings with war-drum speed boost right on the main lane.',
    lore: 'Lyra’s scouts keep dried rations and war-drums hidden beneath canvas pavilions.',
  },
  {
    name: 'Deepbough Crossroads',
    biome: 'whispering_forest',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 38,
    resourceKind: 'sunpetal_herb',
    shrineKind: null,
    sightlines: 'Four broad exits knit adjacent quadrants together cleanly.',
    lore: 'Ancient canopy crowns interlock fifty feet overhead, turning noon into dappled emerald twilight.',
  },
  {
    name: 'Thornwarden Dell',
    biome: 'whispering_forest',
    pattern: 'l_bend_overlook',
    exits: ['N', 'E', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 40,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'briar_thorns',
    sightlines: 'Central snare patch punishes greedy chasers during rival sabotage.',
    lore: 'Ranger snares have taken root on their own, remembering how to trip armored trespassers.',
  },
  {
    name: 'Mossy Crypt Mouth',
    biome: 'mossy_cavern',
    pattern: 'shrine_hollow',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Extreme',
    spawnerCount: 3,
    bonusGold: 24,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    edgeOverride: { N: 'cliff_cave', S: 'forest_canopy' },
    sightlines: 'Dense three-mound XP farm nestled beneath an arched cave throat.',
    lore: 'Forest soil gives way to cold barrow stone—the fastest leveling ground in the Weald.',
  },
  {
    name: 'Sunken Dryad Basin',
    biome: 'sunken_courtyard',
    pattern: 'amphitheater',
    exits: ['N', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 36,
    resourceKind: 'arcane_crystal',
    shrineKind: 'healing_shrine',
    sightlines: 'Ringed stone benches offer tight cover while circling the basin.',
    lore: 'Roots cracked the dryad font centuries ago, yet clear spring water still refills it each dusk.',
  },
  {
    name: 'Smuggler’s Copse',
    biome: 'ruined_market',
    pattern: 'l_bend_overlook',
    exits: ['E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 58,
    resourceKind: 'relic_cache',
    shrineKind: null,
    sightlines: 'Corner hiding stalls shelter high-value relic coffers off the beaten road.',
    lore: 'Outlaw merchants buried minted crowns beneath apple trees when the Zeppelin fleets stopped calling.',
  },
  {
    name: 'Silverleaf Promenade',
    biome: 'whispering_forest',
    pattern: 'twin_promenade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 44,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Long ceremonial tree-lined avenue with clean dash lines for melee charges.',
    lore: 'Fallen silver leaves never rot here, glowing faintly under moonlight to guide travelers home.',
  },
  {
    name: 'Dripstone Hollow',
    biome: 'mossy_cavern',
    pattern: 'cloister_ring',
    exits: ['N', 'E', 'S'],
    mobDensity: 'High',
    spawnerCount: 3,
    bonusGold: 26,
    resourceKind: 'mithril_ore',
    shrineKind: 'arcane_obelisk',
    sightlines: 'Four massive stone spires break line-of-sight around three active crypt mounds.',
    lore: 'Water droplets chime like silver bells off resonant stalactites when an obelisk wakes.',
  },
  {
    name: 'Briarheart Glade',
    biome: 'whispering_forest',
    pattern: 'shrine_hollow',
    exits: ['N', 'W', 'S'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 40,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'healing_shrine',
    sightlines: 'Cozy western flank refuge with dual herb clusters and central spring.',
    lore: 'Beasts of the Weald pause beside Briarheart Spring, honoring an ancient truce.',
  },
  {
    name: 'Ruined Ranger Keep',
    biome: 'sunken_courtyard',
    pattern: 'quarry_terrace',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 42,
    resourceKind: 'arcane_crystal',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Broken watchtower footings provide diagonal cover across four exits.',
    lore: 'Once commanded the northern valley; its battered war-drum still echoes across four tiles.',
  },
  {
    name: 'Gilded Timber Exchange',
    biome: 'ruined_market',
    pattern: 'bazaar_plaza',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 62,
    resourceKind: 'relic_cache',
    shrineKind: null,
    sightlines: 'Four-way merchant square packed with gold coffers and wide kiting alleys.',
    lore: 'Heartwood guilds weighed amber resin against imperial gold right beside these stone stalls.',
  },
  {
    name: 'Whispering Barrow',
    biome: 'mossy_cavern',
    pattern: 'l_bend_overlook',
    exits: ['S', 'W', 'E'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 32,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    edgeOverride: { N: 'cliff_cave', E: 'forest_canopy' },
    sightlines: 'Curved barrow floor transitions seamlessly from grassy bluff into stone.',
    lore: 'Old forest kings sleep beneath mossy lintels; their guards rise whenever footsteps cross the sill.',
  },
  {
    name: 'Emerald Lantern Trail',
    biome: 'whispering_forest',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 46,
    resourceKind: 'sunpetal_herb',
    shrineKind: null,
    sightlines: 'Bright brazier-lit clearing perfect for anchoring an outer flank chain.',
    lore: 'Wrought-iron lanterns hung from boughs keep the encroaching shadow fog at bay.',
  },
  {
    name: 'Mire-Root Courtyard',
    biome: 'sunken_courtyard',
    pattern: 'shrine_hollow',
    exits: ['N', 'E', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 34,
    resourceKind: 'arcane_crystal',
    shrineKind: 'briar_thorns',
    sightlines: 'Overgrown cloister where grasping vines slow careless bosses and rivals.',
    lore: 'Tree roots pried apart the sunken paving slabs, claiming imperial marble for the deepwood.',
  },
  {
    name: 'Canopy Watch Crossing',
    biome: 'whispering_forest',
    pattern: 'amphitheater',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 42,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'arcane_obelisk',
    sightlines: 'Central obelisk surrounded by a symmetrical ring of lookout oaks.',
    lore: 'Scouts climbed these boughs to spot incoming airships long before the horn sounded.',
  },
  {
    name: 'Peddler’s Glade',
    biome: 'ruined_market',
    pattern: 'crossroads_glade',
    exits: ['N', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 56,
    resourceKind: 'relic_cache',
    shrineKind: 'healing_shrine',
    sightlines: 'Safe economy pocket combining high gold cache with a restorative well.',
    lore: 'Traveling apothecaries brewed sunpetal tonics here before venturing deeper into the abyss.',
  },
  {
    name: 'Stonejaw Cavern Rim',
    biome: 'mossy_cavern',
    pattern: 'quarry_terrace',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Extreme',
    spawnerCount: 3,
    bonusGold: 30,
    resourceKind: 'mithril_ore',
    shrineKind: 'cinder_vent',
    edgeOverride: { N: 'cliff_cave', E: 'rocky_outcrop', W: 'forest_canopy' },
    sightlines: 'High-risk cavern junction where woodland pines thin into volcanic slate.',
    lore: 'Heat vents keep the rock rim free of frost—and lure packs of Ironjaw Orcs from below.',
  },
  {
    name: 'Old Oak Processional',
    biome: 'whispering_forest',
    pattern: 'twin_promenade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 40,
    resourceKind: 'sunpetal_herb',
    shrineKind: null,
    sightlines: 'Grand symmetrical avenue built for rapid cross-map sprint rotations.',
    lore: 'Planted in twin files by the first Wardens to guide pilgrims straight toward the Fountain.',
  },
  {
    name: 'Sanctum Border Shrine',
    biome: 'sunken_courtyard',
    pattern: 'cloister_ring',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 44,
    resourceKind: 'arcane_crystal',
    shrineKind: 'healing_shrine',
    sightlines: 'Balanced 4-way courtyard ideal for holding ground before extraction.',
    lore: 'Four bronze-helmed statues face the cardinal winds, watching the mist for returning heroes.',
  },
  {
    name: 'Warden’s Last Clearing',
    biome: 'whispering_forest',
    pattern: 'l_bend_overlook',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 50,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Four-exit golden glade with flanking cover and burst haste drum.',
    lore: 'Legends say the last Warden sounded this drum alone against an ogre horde so his comrades could board.',
  },
];

// ============================================================================
// DECK 2: THE IRONPEAK DELVE (36 Fixed Deterministic Cards)
// ============================================================================
const IRONPEAK_DELVE_SPECS: CardSeedSpec[] = [
  {
    name: 'Ironpeak Gatehouse',
    biome: 'mossy_cavern',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 42,
    resourceKind: 'mithril_ore',
    shrineKind: 'war_drum_shrine',
    edgeOverride: { N: 'cliff_cave', E: 'rocky_outcrop', S: 'ruined_colonnade', W: 'rocky_outcrop' },
    sightlines: 'Broad 4-way dwarven vestibule with dual mithril seams.',
    lore: 'Thane Garrik’s ancestors carved these archways wide enough for two ore-wagons abreast.',
  },
  {
    name: 'Mithril Vein Gallery',
    biome: 'mossy_cavern',
    pattern: 'twin_promenade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 3,
    bonusGold: 38,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    sightlines: 'Long pillared mine haulage lane teeming with XP-rich bone mounds.',
    lore: 'Silver-blue ore glints in every fracture; miners abandoned their picks mid-swing when the vaults cracked.',
  },
  {
    name: 'Cinderforge Pit',
    biome: 'mossy_cavern',
    pattern: 'amphitheater',
    exits: ['N', 'E', 'S'],
    mobDensity: 'Extreme',
    spawnerCount: 3,
    bonusGold: 32,
    resourceKind: 'mithril_ore',
    shrineKind: 'cinder_vent',
    sightlines: 'Circular quarry bowl around a live geothermal vent—massive AoE value.',
    lore: 'Dwarven smiths piped raw magma heat straight up through iron grates to temper battlehammers.',
  },
  {
    name: 'Delver’s Assay Market',
    biome: 'ruined_market',
    pattern: 'bazaar_plaza',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 62,
    resourceKind: 'relic_cache',
    shrineKind: 'healing_shrine',
    sightlines: 'Safe subterranean bazaar hub for banking gold and catching breath.',
    lore: 'Assayers weighed raw mithril here, paying out stamped ingots and spiced cavern ale.',
  },
  {
    name: 'Obsidian Switchback',
    biome: 'mossy_cavern',
    pattern: 'l_bend_overlook',
    exits: ['N', 'E', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 36,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    sightlines: 'Angled obsidian pillars create sharp ambush pockets on flank turns.',
    lore: 'Volcanic glass reflects torchlight like black mirrors, hiding patrols until they strike.',
  },
  {
    name: 'Hall of the Anvil',
    biome: 'sunken_courtyard',
    pattern: 'cloister_ring',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 45,
    resourceKind: 'arcane_crystal',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Four towering forge statues frame a central war-drum arena.',
    lore: 'Every Thane struck the bronze anvil thrice upon swearing to hold the mountain.',
  },
  {
    name: 'Dripstone Ossuary',
    biome: 'mossy_cavern',
    pattern: 'quarry_terrace',
    exits: ['E', 'S', 'W'],
    mobDensity: 'Extreme',
    spawnerCount: 3,
    bonusGold: 26,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    sightlines: 'Terraced stalagmite cover ideal for kiting skeleton swarms.',
    lore: 'Fallen delvers were laid to rest in limestone niches until abyssal mist woke their bones.',
  },
  {
    name: 'Fungal Rim Hollow',
    biome: 'whispering_forest',
    pattern: 'shrine_hollow',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 1,
    bonusGold: 44,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'healing_shrine',
    edgeOverride: { N: 'forest_canopy', E: 'cliff_cave', S: 'rocky_outcrop', W: 'forest_canopy' },
    sightlines: 'Surface roots pierce a skylit cavern rim—vital healing stop in the Delve.',
    lore: 'Sunlight spills down a collapsed ventilation shaft, sustaining a lone emerald grove underground.',
  },
  {
    name: 'Smelter’s Promenade',
    biome: 'ruined_market',
    pattern: 'twin_promenade',
    exits: ['N', 'S', 'E'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 56,
    resourceKind: 'relic_cache',
    shrineKind: 'cinder_vent',
    sightlines: 'Parallel slag furnaces form straight sniper corridors.',
    lore: 'Cooling crucibles still hold puddles of gilded bronze along the foundry row.',
  },
  {
    name: 'Deepstone Crossroads',
    biome: 'mossy_cavern',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 36,
    resourceKind: 'mithril_ore',
    shrineKind: 'arcane_obelisk',
    sightlines: 'Four wide mine tunnels converge on a glowing survey obelisk.',
    lore: 'Surveyors engraved depth-runes on the central stone; four shafts radiate into the dark.',
  },
  {
    name: 'Quarried Archway',
    biome: 'mossy_cavern',
    pattern: 'l_bend_overlook',
    exits: ['S', 'W', 'N'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 34,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    sightlines: 'Stepped quarry blocks open clean flank connectors toward NE/SW.',
    lore: 'Half-cut granite blocks sit on timber rollers, abandoned when the deep horn blew.',
  },
  {
    name: 'Vault of Runed Steel',
    biome: 'sunken_courtyard',
    pattern: 'amphitheater',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 48,
    resourceKind: 'arcane_crystal',
    shrineKind: 'arcane_obelisk',
    sightlines: 'Grand circular treasury with crystal nodes on both wings.',
    lore: 'Runesmiths stored experimental frost and fire blades in recessed wall alcoves.',
  },
  {
    name: 'Raider’s Ore Depot',
    biome: 'ruined_market',
    pattern: 'quarry_terrace',
    exits: ['N', 'E', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 58,
    resourceKind: 'relic_cache',
    shrineKind: null,
    sightlines: 'Stacked supply crates create diagonal cover across a loot-heavy yard.',
    lore: 'Goblins drag stolen ore carts here before melting down dwarven plate.',
  },
  {
    name: 'Crystal Spire Shaft',
    biome: 'mossy_cavern',
    pattern: 'shrine_hollow',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 3,
    bonusGold: 32,
    resourceKind: 'arcane_crystal',
    shrineKind: 'arcane_obelisk',
    sightlines: 'Luminous crystal amphitheater granting rapid XP & cooldown surges.',
    lore: 'Blue crystal needles grew thicker than oak trunks around an ancient ley-vein.',
  },
  {
    name: 'Barrow of Iron Kings',
    biome: 'sunken_courtyard',
    pattern: 'cloister_ring',
    exits: ['N', 'S', 'W'],
    mobDensity: 'Extreme',
    spawnerCount: 3,
    bonusGold: 34,
    resourceKind: 'relic_cache',
    shrineKind: 'war_drum_shrine',
    sightlines: 'High-stakes monument hall rewarding bold Level 5 power-farming.',
    lore: 'Seven crowned statues keep vigil over the dwarven lords who forged the Sanctum Fountain.',
  },
  {
    name: 'Pine-Cracked Chasm',
    biome: 'whispering_forest',
    pattern: 'l_bend_overlook',
    exits: ['N', 'E', 'S'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 46,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'briar_thorns',
    edgeOverride: { W: 'cliff_cave', E: 'forest_canopy' },
    sightlines: 'Mountain pines cling to a rock cleft—organic bridge between cliff and forest.',
    lore: 'Hardy alpine pines anchor loose scree, dropping resinous cones onto the trail below.',
  },
  {
    name: 'Slag-Iron Crossing',
    biome: 'mossy_cavern',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 3,
    bonusGold: 30,
    resourceKind: 'mithril_ore',
    shrineKind: 'cinder_vent',
    sightlines: 'Central cinder vent turns this 4-way junction into a volatile brawl pit.',
    lore: 'Molten slag channels once cooled beneath bronze grating—now the vents hiss anew.',
  },
  {
    name: 'Subterranean Exchange',
    biome: 'ruined_market',
    pattern: 'bazaar_plaza',
    exits: ['E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 64,
    resourceKind: 'relic_cache',
    shrineKind: null,
    sightlines: 'High-payout dwarven hall with clean side lanes around merchant counters.',
    lore: 'Gem cutters from three realms met beneath these vaults to bid on star-sapphires.',
  },
  {
    name: 'Echoing Chasm Bridge',
    biome: 'mossy_cavern',
    pattern: 'twin_promenade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 40,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    sightlines: 'Wide stone causeway lined with iron braziers and clear sightlines.',
    lore: 'Every hammer blow here rings back three times from the shadowed depths.',
  },
  {
    name: 'Sanctum Foundry Court',
    biome: 'sunken_courtyard',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 46,
    resourceKind: 'arcane_crystal',
    shrineKind: 'healing_shrine',
    sightlines: 'Well-lit cooling pool courtyard offering safe recovery on deep runs.',
    lore: 'Quenching waters drawn from subterranean springs still steam with restorative minerals.',
  },
  {
    name: 'Granite Fang Terrace',
    biome: 'mossy_cavern',
    pattern: 'quarry_terrace',
    exits: ['N', 'E', 'S'],
    mobDensity: 'High',
    spawnerCount: 3,
    bonusGold: 28,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    sightlines: 'Jagged spire cover favors melee brawlers closing distance.',
    lore: 'Miners named the jagged overhang Granite Fang after it sheared three scaffolding towers.',
  },
  {
    name: 'Cartwright’s Cavern',
    biome: 'ruined_market',
    pattern: 'l_bend_overlook',
    exits: ['N', 'W', 'S'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 56,
    resourceKind: 'relic_cache',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Sweeping workshop bend with haste drum for quick extraction sprints.',
    lore: 'Spare iron wheels and brass bearings lie piled beside intact strongboxes.',
  },
  {
    name: 'Moss-Lit Ventilation Well',
    biome: 'whispering_forest',
    pattern: 'amphitheater',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 42,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'healing_shrine',
    edgeOverride: { N: 'rocky_outcrop', S: 'cliff_cave', E: 'forest_canopy', W: 'open_clearing' },
    sightlines: 'Open green sinkhole surrounded by rock ledges—breather arena.',
    lore: 'Dwarves planted hardy sunpetals under open shafts to keep the deep tunnels smelling fresh.',
  },
  {
    name: 'Obsidian Rift Cloister',
    biome: 'sunken_courtyard',
    pattern: 'cloister_ring',
    exits: ['N', 'E', 'W'],
    mobDensity: 'Extreme',
    spawnerCount: 3,
    bonusGold: 36,
    resourceKind: 'arcane_crystal',
    shrineKind: 'cinder_vent',
    sightlines: 'Intense arcane arena ringed by pillars and glowing rifts.',
    lore: 'Abyssal cultists tapped the forge ley-line, splitting the dark marble floor.',
  },
  {
    name: 'Gloomvein Crossing',
    biome: 'mossy_cavern',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 38,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    sightlines: 'Spacious four-way tunnel hub connecting outer mining wings.',
    lore: 'Lantern posts stand every ten paces where ore trains once switched tracks.',
  },
  {
    name: 'Shattered Ore-Bazaar',
    biome: 'ruined_market',
    pattern: 'bazaar_plaza',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 60,
    resourceKind: 'relic_cache',
    shrineKind: null,
    sightlines: 'Rich four-way trade court with generous flank paths.',
    lore: 'Broken scales and scattered gold sovereigns carpet the flagstones.',
  },
  {
    name: 'Runesmith’s Alcove',
    biome: 'sunken_courtyard',
    pattern: 'shrine_hollow',
    exits: ['E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 46,
    resourceKind: 'arcane_crystal',
    shrineKind: 'arcane_obelisk',
    sightlines: 'Protected cove amplifying spellcaster cooldown cadence.',
    lore: 'Chisels forged of cold iron still rest atop an active rune-charging stone.',
  },
  {
    name: 'Ironroot Verge',
    biome: 'whispering_forest',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 1,
    bonusGold: 44,
    resourceKind: 'sunpetal_herb',
    shrineKind: null,
    edgeOverride: { N: 'forest_canopy', E: 'rocky_outcrop', S: 'cliff_cave', W: 'forest_canopy' },
    sightlines: 'Transitional alpine glade where pines feather directly into quarry boulders.',
    lore: 'Dwarven foresters harvested ironroot timber here to brace the grand shafts.',
  },
  {
    name: 'Magma-Seam Chamber',
    biome: 'mossy_cavern',
    pattern: 'amphitheater',
    exits: ['N', 'S', 'W'],
    mobDensity: 'Extreme',
    spawnerCount: 3,
    bonusGold: 34,
    resourceKind: 'mithril_ore',
    shrineKind: 'cinder_vent',
    sightlines: 'Wide heated ring rewarding knockback plays near the cinder vent.',
    lore: 'Warm drafts carry ember dust upward, illuminating stalactites in copper glow.',
  },
  {
    name: 'Guildmaster’s Toll Court',
    biome: 'ruined_market',
    pattern: 'twin_promenade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 64,
    resourceKind: 'relic_cache',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Four-exit speedway combining high gold with war-drum momentum.',
    lore: 'The Guildmaster kept a bronze drum beside the vault doors to summon escort squads.',
  },
  {
    name: 'Collapsed Watch-Shaft',
    biome: 'mossy_cavern',
    pattern: 'l_bend_overlook',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 40,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    sightlines: 'Four-exit cavern bend designed to complete inner mountain loops.',
    lore: 'Rubble piles form natural shields for brawlers diving into skeleton packs.',
  },
  {
    name: 'Hall of Echoing Shields',
    biome: 'sunken_courtyard',
    pattern: 'cloister_ring',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 44,
    resourceKind: 'arcane_crystal',
    shrineKind: 'healing_shrine',
    sightlines: 'Grand marble courtyard with clean diagonals and central healing basin.',
    lore: 'Garrik famously tossed his own shield onto the memorial pile here and never looked back.',
  },
  {
    name: 'Cobalt Drip Gallery',
    biome: 'mossy_cavern',
    pattern: 'quarry_terrace',
    exits: ['N', 'E', 'W'],
    mobDensity: 'High',
    spawnerCount: 3,
    bonusGold: 30,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    sightlines: 'High-density terraced cavern packed with ore and undead guards.',
    lore: 'Blue mineral streaks weep down slate pillars, marking the richest seam in Ironpeak.',
  },
  {
    name: 'Mountain Pine Pass',
    biome: 'whispering_forest',
    pattern: 'twin_promenade',
    exits: ['N', 'E', 'S'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 48,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'war_drum_shrine',
    edgeOverride: { W: 'rocky_outcrop', N: 'forest_canopy', S: 'cliff_cave' },
    sightlines: 'High-ridge timber trail providing a fast flanking route around deep caverns.',
    lore: 'Cold mountain wind clears the mist along this ridge, revealing the distant Zeppelin moorings.',
  },
  {
    name: 'Smuggler’s Ingot Row',
    biome: 'ruined_market',
    pattern: 'bazaar_plaza',
    exits: ['N', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 66,
    resourceKind: 'relic_cache',
    shrineKind: null,
    sightlines: 'Safe corner vault packed with unguarded ingot chests.',
    lore: 'Stamped mithril bars wait beneath weathered canvas for any hero bold enough to carry them out.',
  },
  {
    name: 'Heart of the Mountain',
    biome: 'mossy_cavern',
    pattern: 'amphitheater',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Extreme',
    spawnerCount: 3,
    bonusGold: 54,
    resourceKind: 'mithril_ore',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Monumental 4-way cavern arena—prime stage for a Miniboss showdown.',
    lore: 'Where the great veins meet, the rock itself trembles beneath ironclad footsteps.',
  },
];

// ============================================================================
// DECK 3: THE SUNKEN EMPIRE (36 Fixed Deterministic Cards)
// ============================================================================
const SUNKEN_EMPIRE_SPECS: CardSeedSpec[] = [
  {
    name: 'Imperial Sun-Cloister',
    biome: 'sunken_courtyard',
    pattern: 'cloister_ring',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 48,
    resourceKind: 'arcane_crystal',
    shrineKind: 'healing_shrine',
    sightlines: 'Symmetric marble 4-way courtyard with crisp ranged sightlines.',
    lore: 'Gold-inlaid flagstones still catch warm torchlight around the imperial sun-dial.',
  },
  {
    name: 'Gilded Crown Exchange',
    biome: 'ruined_market',
    pattern: 'bazaar_plaza',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 68,
    resourceKind: 'relic_cache',
    shrineKind: null,
    sightlines: 'Spacious imperial market hub overflowing with gold & relic coffers.',
    lore: 'Silk banners once hung between these bronze arches during the Festival of Crowns.',
  },
  {
    name: 'Aqueduct Arch Crossing',
    biome: 'sunken_courtyard',
    pattern: 'twin_promenade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 42,
    resourceKind: 'arcane_crystal',
    shrineKind: 'arcane_obelisk',
    sightlines: 'Dual marble colonnades frame a lightning-fast central lane.',
    lore: 'Sunken aqueducts once fed the Sanctum Fountain from distant highland springs.',
  },
  {
    name: 'Overgrown Palace Garden',
    biome: 'whispering_forest',
    pattern: 'shrine_hollow',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 46,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'healing_shrine',
    edgeOverride: { N: 'ruined_colonnade', S: 'forest_canopy', E: 'open_clearing', W: 'ruined_colonnade' },
    sightlines: 'Lush walled courtyard where ancient oaks burst through marble planters.',
    lore: 'The Empress’s herbalists grew rare sunpetals beside terraced reflecting pools.',
  },
  {
    name: 'Flooded Cistern Steps',
    biome: 'mossy_cavern',
    pattern: 'quarry_terrace',
    exits: ['N', 'E', 'S'],
    mobDensity: 'High',
    spawnerCount: 3,
    bonusGold: 32,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    edgeOverride: { W: 'cliff_cave', E: 'ruined_colonnade' },
    sightlines: 'Stepped cavern stone rising cleanly into ruined imperial masonry.',
    lore: 'Beneath the plaza tiles, vaulted cisterns hold sunken statuary and restless guardians.',
  },
  {
    name: 'Rift of the First Crown',
    biome: 'sunken_courtyard',
    pattern: 'amphitheater',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Extreme',
    spawnerCount: 3,
    bonusGold: 40,
    resourceKind: 'arcane_crystal',
    shrineKind: 'arcane_obelisk',
    sightlines: 'Wide ceremonial bowl surrounding a pulsing rift obelisk.',
    lore: 'Here the First Crown sundered; arcane echoes still charge heroes who dare linger.',
  },
  {
    name: 'Silk-Spire Bazaar',
    biome: 'ruined_market',
    pattern: 'l_bend_overlook',
    exits: ['N', 'E', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 62,
    resourceKind: 'relic_cache',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Curved colonnade market ideal for flanking loops and speed boosts.',
    lore: 'Spice merchants left behind brass censers and sealed imperial promissory vaults.',
  },
  {
    name: 'Hall of Fallen Kings',
    biome: 'sunken_courtyard',
    pattern: 'cloister_ring',
    exits: ['E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 46,
    resourceKind: 'arcane_crystal',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Monumental bronze statues provide cover for tactical boss kiting.',
    lore: 'Twelve kings stand in silent bronze; their plinths hide gilded ceremonial blades.',
  },
  {
    name: 'Twilight Mint Courtyard',
    biome: 'ruined_market',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 66,
    resourceKind: 'relic_cache',
    shrineKind: null,
    sightlines: 'Four-way gold-rich crossroads with open corners for team skirmishes.',
    lore: 'The Imperial Mint struck golden crowns here until the sky turned violet.',
  },
  {
    name: 'Sunken Obelisk Plaza',
    biome: 'sunken_courtyard',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 42,
    resourceKind: 'arcane_crystal',
    shrineKind: 'arcane_obelisk',
    sightlines: 'Broad four-way marble nexus offering rapid cooldown resets.',
    lore: 'Scholars of the Spire calibrated astrolabes around this central obsidian needle.',
  },
  {
    name: 'Ivy-Wreathed Promenade',
    biome: 'whispering_forest',
    pattern: 'twin_promenade',
    exits: ['N', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 48,
    resourceKind: 'sunpetal_herb',
    shrineKind: null,
    edgeOverride: { E: 'ruined_colonnade', N: 'forest_canopy' },
    sightlines: 'Canopy-shaded marble walk blending greenery into ruined arches.',
    lore: 'Where wild vines softened the imperial road, wildlife returned beneath the mist.',
  },
  {
    name: 'Catacomb Drain Vault',
    biome: 'mossy_cavern',
    pattern: 'amphitheater',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Extreme',
    spawnerCount: 3,
    bonusGold: 30,
    resourceKind: 'mithril_ore',
    shrineKind: 'cinder_vent',
    sightlines: 'Deep vaulted stone bowl—top XP & spawner-wrecking battleground.',
    lore: 'Thermal springs boil beneath broken drainage grates below the palace.',
  },
  {
    name: 'Merchant’s Loggia',
    biome: 'ruined_market',
    pattern: 'bazaar_plaza',
    exits: ['N', 'E', 'S'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 60,
    resourceKind: 'relic_cache',
    shrineKind: 'healing_shrine',
    sightlines: 'Sheltered arcades surround a crisp central healing font.',
    lore: 'Brokers struck deals over chilled wine under painted cedar eaves.',
  },
  {
    name: 'Sanctum of Echoes',
    biome: 'sunken_courtyard',
    pattern: 'shrine_hollow',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 44,
    resourceKind: 'arcane_crystal',
    shrineKind: 'arcane_obelisk',
    sightlines: 'Acoustic dome floor surrounded by four open colonnade exits.',
    lore: 'Whispers spoken on the north step carry clearly to listeners across the courtyard.',
  },
  {
    name: 'Jeweler’s Rotunda',
    biome: 'ruined_market',
    pattern: 'amphitheater',
    exits: ['N', 'W', 'S'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 64,
    resourceKind: 'relic_cache',
    shrineKind: null,
    sightlines: 'Circular display court packed with glittering relic caches.',
    lore: 'Cut gemstones still wedge between the mortar lines of the rotunda floor.',
  },
  {
    name: 'Briar-Choked Cloister',
    biome: 'sunken_courtyard',
    pattern: 'l_bend_overlook',
    exits: ['S', 'W', 'E'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 38,
    resourceKind: 'arcane_crystal',
    shrineKind: 'briar_thorns',
    sightlines: 'Diagonal flank bend with thorny snare center for area denial.',
    lore: 'Thorns spill from broken urns, defending the forgotten shrine against plunderers.',
  },
  {
    name: 'Imperial Treasury Gate',
    biome: 'ruined_market',
    pattern: 'twin_promenade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 70,
    resourceKind: 'relic_cache',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Grand 4-way vault approach—highest gold bonus in the Sunken Empire.',
    lore: 'Bronze treasury doors stand ajar, inviting greedy delvers and rival saboteurs alike.',
  },
  {
    name: 'Star-Chart Courtyard',
    biome: 'sunken_courtyard',
    pattern: 'cloister_ring',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 46,
    resourceKind: 'arcane_crystal',
    shrineKind: 'healing_shrine',
    sightlines: 'Open constellation floor mosaic with four corner statue sightlines.',
    lore: 'Mirella’s order charted comet cycles in silver inlaid directly into the marble.',
  },
  {
    name: 'Sunken Arboretum',
    biome: 'whispering_forest',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 46,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'healing_shrine',
    edgeOverride: { N: 'forest_canopy', E: 'ruined_colonnade', S: 'forest_canopy', W: 'open_clearing' },
    sightlines: 'Green imperial conservatory uniting marble ruins and deepwood groves.',
    lore: 'Exotic trees gathered from across the empire now tower freely through shattered skylights.',
  },
  {
    name: 'Abyssal Cistern Mouth',
    biome: 'mossy_cavern',
    pattern: 'l_bend_overlook',
    exits: ['N', 'E', 'W'],
    mobDensity: 'High',
    spawnerCount: 3,
    bonusGold: 32,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    edgeOverride: { S: 'cliff_cave', N: 'ruined_colonnade' },
    sightlines: 'Curved stone sinkhole leading up into colonnade steps.',
    lore: 'Dark water laps against sunken arches where skeletons patrol in silent rank.',
  },
  {
    name: 'Lantern-Walk Market',
    biome: 'ruined_market',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 62,
    resourceKind: 'relic_cache',
    shrineKind: null,
    sightlines: 'Four-exit evening market bathed in warm brazier light.',
    lore: 'Alchemical oil lamps still burn softly beside the empty stalls.',
  },
  {
    name: 'Vesper Bell Cloister',
    biome: 'sunken_courtyard',
    pattern: 'quarry_terrace',
    exits: ['N', 'E', 'S'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 44,
    resourceKind: 'arcane_crystal',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Terraced bell-court ideal for ambushing approaching packs.',
    lore: 'When the fallen bronze bell is struck, allies feel battle-fervor surge through their veins.',
  },
  {
    name: 'Crowned Fountain Terrace',
    biome: 'sunken_courtyard',
    pattern: 'shrine_hollow',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 48,
    resourceKind: 'arcane_crystal',
    shrineKind: 'healing_shrine',
    sightlines: 'Four-way terrace mirroring the Central Sanctum Fountain.',
    lore: 'A smaller sister basin built for royal processions along the outer wall.',
  },
  {
    name: 'Auctioneer’s Arcade',
    biome: 'ruined_market',
    pattern: 'bazaar_plaza',
    exits: ['E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 64,
    resourceKind: 'relic_cache',
    shrineKind: null,
    sightlines: 'Pillar-lined auction square with rich side alcoves.',
    lore: 'Antiquities from seven provinces passed under the ivory gavel here.',
  },
  {
    name: 'Root-Split Basilica',
    biome: 'whispering_forest',
    pattern: 'amphitheater',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 44,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'arcane_obelisk',
    edgeOverride: { N: 'ruined_colonnade', E: 'forest_canopy', S: 'ruined_colonnade', W: 'forest_canopy' },
    sightlines: 'Circular ruined nave reclaimed by mossy oaks and glowing runestone.',
    lore: 'Giant tree boles uphold the broken pediment better than marble columns ever did.',
  },
  {
    name: 'Pyre-Priest’s Court',
    biome: 'sunken_courtyard',
    pattern: 'amphitheater',
    exits: ['N', 'S', 'W'],
    mobDensity: 'Extreme',
    spawnerCount: 3,
    bonusGold: 38,
    resourceKind: 'arcane_crystal',
    shrineKind: 'cinder_vent',
    sightlines: 'Fiery central brazier pit surrounded by cult portals.',
    lore: 'Vaelen’s predecessors lit eternal braziers here to ward off the creeping twilight.',
  },
  {
    name: 'Under-Palace Quarry',
    biome: 'mossy_cavern',
    pattern: 'twin_promenade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 38,
    resourceKind: 'mithril_ore',
    shrineKind: null,
    sightlines: 'Subterranean marble-cutting hall with long clear lanes.',
    lore: 'Every column of the Sunken Empire was hauled up from these pale limestone beds.',
  },
  {
    name: 'Velvet Canopy Alley',
    biome: 'ruined_market',
    pattern: 'l_bend_overlook',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 60,
    resourceKind: 'relic_cache',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Four-exit corner market built for seamless NE/SW diagonal loops.',
    lore: 'Tattered burgundy awnings flutter gently whenever the Zeppelin approaches.',
  },
  {
    name: 'Shattered Throne Walk',
    biome: 'sunken_courtyard',
    pattern: 'twin_promenade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 52,
    resourceKind: 'arcane_crystal',
    shrineKind: null,
    sightlines: 'Regal marble avenue built for dramatic full-party charges.',
    lore: 'Bronze lions line the processional path leading toward the lost audience chamber.',
  },
  {
    name: 'Empress’s Briar Bower',
    biome: 'whispering_forest',
    pattern: 'l_bend_overlook',
    exits: ['N', 'E', 'S'],
    mobDensity: 'Moderate',
    spawnerCount: 1,
    bonusGold: 48,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'briar_thorns',
    sightlines: 'Roses and thorns weave across stone trellises around a flank bend.',
    lore: 'Imperial rosebushes grew wild and razor-sharp after the gardeners fled.',
  },
  {
    name: 'Gilded Reliquary Plaza',
    biome: 'ruined_market',
    pattern: 'quarry_terrace',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Moderate',
    spawnerCount: 2,
    bonusGold: 66,
    resourceKind: 'relic_cache',
    shrineKind: 'arcane_obelisk',
    sightlines: 'Four-way relic yard pairing high gold payout with arcane cooldown buffs.',
    lore: 'Sealed brass reliquaries glint atop stepped marble plinths.',
  },
  {
    name: 'Abyssal Mirror Cloister',
    biome: 'sunken_courtyard',
    pattern: 'cloister_ring',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Extreme',
    spawnerCount: 3,
    bonusGold: 42,
    resourceKind: 'arcane_crystal',
    shrineKind: null,
    sightlines: 'Dense rift sanctum with wide outer corridors for dodging projectiles.',
    lore: 'Still black water reflects stars that no longer shine above the Sanctum.',
  },
  {
    name: 'Drowned Vault Cavern',
    biome: 'mossy_cavern',
    pattern: 'shrine_hollow',
    exits: ['E', 'S', 'W'],
    mobDensity: 'High',
    spawnerCount: 2,
    bonusGold: 44,
    resourceKind: 'mithril_ore',
    shrineKind: 'healing_shrine',
    sightlines: 'Cool vaulted grotto shielding an uncorrupted underground spring.',
    lore: 'Even as the upper empire sank, this limestone pocket stayed crystal clear.',
  },
  {
    name: 'Sunpetal Courtyard',
    biome: 'whispering_forest',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 50,
    resourceKind: 'sunpetal_herb',
    shrineKind: 'healing_shrine',
    sightlines: 'Bright green four-way crossing softening the marble capital.',
    lore: 'Golden blossoms spill out across ancient paving, marking safe passage.',
  },
  {
    name: 'Coin-Weigher’s Crossing',
    biome: 'ruined_market',
    pattern: 'crossroads_glade',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Low',
    spawnerCount: 1,
    bonusGold: 66,
    resourceKind: 'relic_cache',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Four-way bazaar intersection with instant haste buff for extraction.',
    lore: 'Merchants rang brass bells at sundown—now the war-drum calls runners home.',
  },
  {
    name: 'Crownfall Citadel Court',
    biome: 'sunken_courtyard',
    pattern: 'amphitheater',
    exits: ['N', 'E', 'S', 'W'],
    mobDensity: 'Extreme',
    spawnerCount: 3,
    bonusGold: 56,
    resourceKind: 'arcane_crystal',
    shrineKind: 'war_drum_shrine',
    sightlines: 'Colossal 4-way imperial amphitheater designed for climactic skirmishes.',
    lore: 'Beneath broken marble banners, the greatest treasures of the Sunken Empire await.',
  },
];

export const THEMED_DECK_CARDS: Record<DeckThemeId, TileCardDefinition[]> = {
  emerald_weald: compileDeck('emerald_weald', EMERALD_WEALD_SPECS),
  ironpeak_delve: compileDeck('ironpeak_delve', IRONPEAK_DELVE_SPECS),
  sunken_empire: compileDeck('sunken_empire', SUNKEN_EMPIRE_SPECS),
};

export function getDeckCards(deckId: DeckThemeId): TileCardDefinition[] {
  return THEMED_DECK_CARDS[deckId] || THEMED_DECK_CARDS.emerald_weald;
}

export function getCardById(cardId: string): TileCardDefinition | undefined {
  for (const list of Object.values(THEMED_DECK_CARDS)) {
    const found = list.find((c) => c.id === cardId);
    if (found) return found;
  }
  return undefined;
}

export function cardToDraftOption(
  card: TileCardDefinition,
  instanceSuffix = ''
): PendingTileDraftOption {
  const resCount = card.resourceNodes.length;
  const resName = card.resourceNodes[0]?.name || 'Gold Cache';
  return {
    id: instanceSuffix ? `${card.id}_${instanceSuffix}` : card.id,
    cardId: card.id,
    cardNumber: card.cardNumber,
    biome: card.biome,
    name: card.name,
    strategicTag: card.strategicTag,
    description: card.description,
    lore: card.lore,
    sightlines: card.sightlines,
    mobDensity: card.mobDensity,
    baseExits: [...card.baseExits],
    edgeFeatures: { ...card.edgeFeatures },
    spawnerCount: card.spawnerCount,
    spawnerName: card.spawnerName,
    bonusGoldCache: card.bonusGoldCache,
    resourceSummary: `${resCount}x ${resName} (+${card.bonusGoldCache}g)`,
    shrineHazardLabel: card.shrineHazard
      ? `${card.shrineHazard.isHazard ? 'Hazard' : 'Shrine'}: ${card.shrineHazard.name}`
      : 'Open Tactical Ground',
    accentColor: card.accentColor,
    obstacles: card.obstacles.map((o) => ({ ...o })),
    resourceNodes: card.resourceNodes.map((r) => ({ ...r })),
    shrineHazard: card.shrineHazard ? { ...card.shrineHazard } : null,
    spawnerSlots: card.spawnerSlots.map(([x, z]) => [x, z] as [number, number]),
    chestOffset: [card.chestOffset[0], card.chestOffset[1]],
  };
}
