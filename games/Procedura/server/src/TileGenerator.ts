import {
  BiomeType,
  CardinalDir,
  ObstacleData,
  PendingTileDraft,
  PendingTileDraftOption,
  SpawnerState,
  SpawnerType,
  TileData,
  rotateExits,
} from '../../shared/protocol.js';

interface StrategicBiomeArchetype {
  biome: BiomeType;
  category: 'high_risk' | 'economy';
  names: string[];
  strategicTag: string;
  description: string;
  obstacleKinds: ObstacleData['kind'][];
  spawnerKind: SpawnerType;
  spawnerName: string;
  spawnerCount: number;
  bonusGoldCache: number;
}

const HIGH_RISK_ARCHETYPES: StrategicBiomeArchetype[] = [
  {
    biome: 'mossy_cavern',
    category: 'high_risk',
    names: ['Cursed Crypt', 'Gloomhollow Catacomb', 'Ossuary Vault', 'Dripstone Sepulcher'],
    strategicTag: 'High XP • Dense Spawners (3)',
    description: 'Packed with restless bone mounds. High XP yield for rapid Level 5 Ultimate unlock.',
    obstacleKinds: ['stalagmite', 'stalagmite', 'rubble', 'brazier'],
    spawnerKind: 'crypt_mound',
    spawnerName: 'Cursed Grave Mound',
    spawnerCount: 3,
    bonusGoldCache: 15,
  },
  {
    biome: 'sunken_courtyard',
    category: 'high_risk',
    names: ['Abyssal Cloister', 'Hall of Fallen Kings', 'Sunken Sanctum', 'Rift Courtyard'],
    strategicTag: 'High XP & Cards • Rift Spawners (2)',
    description: 'Dark arcane rifts guarded by cultists and orcs. High XP and Gotcha Card drops.',
    obstacleKinds: ['statue', 'pillar', 'brazier', 'rubble'],
    spawnerKind: 'cult_portal',
    spawnerName: 'Abyssal Void Rift',
    spawnerCount: 2,
    bonusGoldCache: 20,
  },
];

const ECONOMY_ARCHETYPES: StrategicBiomeArchetype[] = [
  {
    biome: 'ruined_market',
    category: 'economy',
    names: ['Ruined Market', 'Smuggler’s Bazaar', 'Gilded Exchange', 'Merchant’s Quarter'],
    strategicTag: 'High Gold (+45g) • Safer (1 Spawner)',
    description: 'Rich merchant stalls with a +45 Gold discovery cache and light raider resistance.',
    obstacleKinds: ['market_stall', 'market_stall', 'pillar', 'rubble'],
    spawnerKind: 'goblin_camp',
    spawnerName: 'Raider Barricade Tent',
    spawnerCount: 1,
    bonusGoldCache: 45,
  },
  {
    biome: 'whispering_forest',
    category: 'economy',
    names: ['Whispering Forest', 'Briarwood Glade', 'Elvenbarrow Thicket', 'Sylvan Sanctuary'],
    strategicTag: 'Balanced Gold (+35g) • Open Lanes',
    description: 'Ancient woodland glade with +35 Gold cache, wide kiting lanes, and a single camp.',
    obstacleKinds: ['tree', 'tree', 'pillar', 'brazier'],
    spawnerKind: 'goblin_camp',
    spawnerName: 'Goblin War-Tent',
    spawnerCount: 1,
    bonusGoldCache: 35,
  },
];

const EXIT_PATTERNS: CardinalDir[][] = [
  ['N', 'E', 'S', 'W'], // 4-way crossroads
  ['N', 'E', 'S'],      // T-junction
  ['N', 'S', 'W'],      // T-junction
  ['N', 'E', 'W'],      // T-junction
  ['E', 'S', 'W'],      // T-junction
];

export class TileGenerator {
  private static draftCounter = 1;
  private static tileCounter = 1;

  public static createStrategicDraft(playerId: string): PendingTileDraft {
    const riskTpl =
      HIGH_RISK_ARCHETYPES[(this.draftCounter - 1) % HIGH_RISK_ARCHETYPES.length];
    const econTpl =
      ECONOMY_ARCHETYPES[(this.draftCounter - 1) % ECONOMY_ARCHETYPES.length];

    const makeOption = (
      tpl: StrategicBiomeArchetype,
      suffix: string
    ): PendingTileDraftOption => {
      const name = tpl.names[Math.floor(Math.random() * tpl.names.length)];
      const baseExits = EXIT_PATTERNS[Math.floor(Math.random() * EXIT_PATTERNS.length)];
      return {
        id: `opt_${this.draftCounter}_${suffix}`,
        biome: tpl.biome,
        name,
        strategicTag: tpl.strategicTag,
        description: tpl.description,
        baseExits: [...baseExits],
        spawnerCount: tpl.spawnerCount,
        bonusGoldCache: tpl.bonusGoldCache,
      };
    };

    const optionA = makeOption(riskTpl, 'A');
    const optionB = makeOption(econTpl, 'B');

    const draft: PendingTileDraft = {
      id: `draft_${this.draftCounter++}_${Date.now()}`,
      playerId,
      options: [optionA, optionB],
      selectedIndex: 0,
      rotation: 0,
    };
    return draft;
  }

  public static buildTileFromDraftOption(
    option: PendingTileDraftOption,
    gridX: number,
    gridZ: number,
    rotation: number,
    requiredExits: CardinalDir[],
    discoveredBy: string
  ): { tile: TileData; spawners: SpawnerState[] } {
    const rotated = rotateExits(option.baseExits, rotation);
    const finalExits = Array.from(new Set<CardinalDir>([...rotated, ...requiredExits]));

    const allArchetypes = [...HIGH_RISK_ARCHETYPES, ...ECONOMY_ARCHETYPES];
    const template =
      allArchetypes.find((t) => t.biome === option.biome) || HIGH_RISK_ARCHETYPES[0];

    const tileId = `tile_${gridX}_${gridZ}`;

    const quadrantCenters: [number, number][] = [
      [-6.2, -6.2],
      [6.2, -6.2],
      [-6.2, 6.2],
      [6.2, 6.2],
      [-7.8, -3.5],
      [7.8, 3.5],
    ];

    const obstacles: ObstacleData[] = [];
    for (let i = 0; i < quadrantCenters.length; i++) {
      const [qx, qz] = quadrantCenters[i];
      const kind = template.obstacleKinds[i % template.obstacleKinds.length];
      const jitterX = (Math.random() - 0.5) * 1.3;
      const jitterZ = (Math.random() - 0.5) * 1.3;
      const radius = kind === 'market_stall' ? 1.45 : kind === 'tree' ? 1.15 : 0.95;

      obstacles.push({
        id: `${tileId}_obs_${i}`,
        x: Number((qx + jitterX).toFixed(2)),
        z: Number((qz + jitterZ).toFixed(2)),
        radius,
        kind,
        scale: Number((0.9 + Math.random() * 0.25).toFixed(2)),
      });
    }

    const chestOffsets: [number, number][] = [
      [0, 0],
      [1.8, -1.8],
      [-1.8, 1.8],
    ];
    const [chestX, chestZ] = chestOffsets[this.tileCounter % chestOffsets.length];

    const tile: TileData = {
      id: tileId,
      gridX,
      gridZ,
      biome: option.biome,
      name: option.name,
      strategicTag: option.strategicTag,
      exits: finalExits,
      rotation: ((rotation % 4) + 4) % 4,
      obstacles,
      chestId: `chest_${gridX}_${gridZ}`,
      chestX,
      chestZ,
      chestOpened: false,
      corrupted: false,
      discoveredBy,
      placedAt: Date.now(),
    };

    const spawnerOffsets: [number, number][] = [
      [-4.2, 4.2],
      [4.2, -4.2],
      [4.2, 4.2],
    ];

    const spawners: SpawnerState[] = [];
    const worldCenterX = gridX * 24;
    const worldCenterZ = gridZ * 24;

    for (let s = 0; s < option.spawnerCount; s++) {
      const [sx, sz] = spawnerOffsets[(this.tileCounter + s) % spawnerOffsets.length];
      spawners.push({
        id: `spawner_${gridX}_${gridZ}_${s}`,
        tileId,
        kind: template.spawnerKind,
        name: template.spawnerName,
        x: worldCenterX + sx,
        z: worldCenterZ + sz,
        hp: 145,
        maxHp: 145,
      });
    }

    this.tileCounter++;
    return { tile, spawners };
  }
}
