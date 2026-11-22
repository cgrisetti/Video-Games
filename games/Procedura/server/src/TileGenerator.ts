import {
  CardinalDir,
  ObstacleData,
  PendingTileDraft,
  PendingTileDraftOption,
  ResourceNodeState,
  ShrineHazardState,
  SpawnerState,
  TILE_WORLD_SIZE,
  TileCardDefinition,
  TileData,
  normalizeRotation,
  rotateEdgeFeatures,
  rotateExits,
  rotateLocalPoint,
} from '../../shared/protocol.js';
import { cardToDraftOption, getCardById } from '../../shared/themedDecks.js';

export interface BuiltTileBundle {
  tile: TileData;
  spawners: SpawnerState[];
  resources: ResourceNodeState[];
  shrine: ShrineHazardState | null;
}

export class TileGenerator {
  private static draftCounter = 1;

  /**
   * Builds the 2x-scale (48x48) Central Sanctum Fountain tile at (0, 0).
   */
  public static buildFountainTile(): TileData {
    const obstacles: ObstacleData[] = [
      {
        id: 'fountain_center',
        x: 0,
        z: 0,
        radius: 3.45,
        kind: 'fountain_basin',
        scale: 1,
      },
      { id: 'brazier_nw', x: -8.6, z: -8.6, radius: 1.05, kind: 'brazier', scale: 1.18 },
      { id: 'brazier_ne', x: 8.6, z: -8.6, radius: 1.05, kind: 'brazier', scale: 1.18 },
      { id: 'brazier_sw', x: -8.6, z: 8.6, radius: 1.05, kind: 'brazier', scale: 1.18 },
      { id: 'brazier_se', x: 8.6, z: 8.6, radius: 1.05, kind: 'brazier', scale: 1.18 },
    ];

    return {
      id: 'tile_0_0',
      cardId: 'fountain_sanctum',
      cardNumber: 0,
      gridX: 0,
      gridZ: 0,
      biome: 'fountain',
      name: 'The Sanctum Fountain',
      strategicTag: 'Central Extraction Hub & Upgrade Shrine',
      lore: 'At the heart of the veiled frontier stands the Sanctum Fountain—anchored to the sky-moorings where the Extraction Zeppelin returns.',
      sightlines: 'Grand 48x48 open sanctuary plaza radiating into all 4 cardinal arms.',
      mobDensity: 'Safe Hub',
      exits: ['N', 'E', 'S', 'W'],
      edgeFeatures: {
        N: 'ruined_colonnade',
        E: 'ruined_colonnade',
        S: 'ruined_colonnade',
        W: 'ruined_colonnade',
      },
      rotation: 0,
      obstacles,
      chestId: 'chest_0_0',
      chestX: 0,
      chestZ: -12.6,
      chestOpened: false,
      corrupted: false,
      isStartingCross: true,
      discoveredBy: null,
      placedAt: Date.now(),
    };
  }

  /**
   * Creates an in-game strategic draft from deterministic cards drawn from the locked themed deck.
   */
  public static createDraftFromCards(
    playerId: string,
    cards: TileCardDefinition[],
    source: 'chest' | 'scroll'
  ): PendingTileDraft {
    const draftNum = this.draftCounter++;
    const options: PendingTileDraftOption[] = cards.map((card, idx) =>
      cardToDraftOption(card, `d${draftNum}_${idx}`)
    );

    return {
      id: `draft_${draftNum}_${Date.now()}`,
      playerId,
      options,
      selectedIndex: 0,
      rotation: 0,
      source,
    };
  }

  /**
   * Deterministically builds a 2x (48x48) tile + spawners + resource nodes + shrine/hazard
   * from a fixed card definition rotated CW by `rotation` steps.
   */
  public static buildTileFromCard(
    card: TileCardDefinition,
    gridX: number,
    gridZ: number,
    rotation: number,
    discoveredBy: string,
    options?: {
      isStartingCross?: boolean;
      isAiFifth?: boolean;
      forceOpenExits?: CardinalDir[];
      spawnMobsOnStart?: boolean;
    }
  ): BuiltTileBundle {
    const normRot = normalizeRotation(rotation);
    const rotatedExits = rotateExits(card.baseExits, normRot);
    const finalExits = options?.forceOpenExits
      ? Array.from(new Set<CardinalDir>([...rotatedExits, ...options.forceOpenExits]))
      : rotatedExits;

    const rotatedEdges = rotateEdgeFeatures(card.edgeFeatures, normRot);
    const tileId = `tile_${gridX}_${gridZ}`;
    const worldCenterX = gridX * TILE_WORLD_SIZE;
    const worldCenterZ = gridZ * TILE_WORLD_SIZE;

    const obstacles: ObstacleData[] = card.obstacles.map((bp, idx) => {
      const [rx, rz] = rotateLocalPoint(bp.x, bp.z, normRot);
      return {
        id: `${tileId}_obs_${idx}`,
        x: rx,
        z: rz,
        radius: bp.radius,
        kind: bp.kind,
        scale: bp.scale,
      };
    });

    const [chestX, chestZ] = rotateLocalPoint(card.chestOffset[0], card.chestOffset[1], normRot);

    const tile: TileData = {
      id: tileId,
      cardId: card.id,
      cardNumber: card.cardNumber,
      gridX,
      gridZ,
      biome: card.biome,
      name: card.name,
      strategicTag: card.strategicTag,
      lore: card.lore,
      sightlines: card.sightlines,
      mobDensity: card.mobDensity,
      exits: finalExits,
      edgeFeatures: rotatedEdges,
      rotation: normRot,
      obstacles,
      chestId: `chest_${gridX}_${gridZ}`,
      chestX,
      chestZ,
      chestOpened: false,
      corrupted: false,
      isStartingCross: Boolean(options?.isStartingCross),
      isAiFifth: Boolean(options?.isAiFifth),
      discoveredBy,
      placedAt: Date.now(),
    };

    const spawners: SpawnerState[] = [];
    // Starting cross arms have 1 lighter vanguard camp so opening play ramps smoothly
    const effectiveSpawnerCount = options?.isStartingCross
      ? Math.min(1, card.spawnerSlots.length)
      : card.spawnerSlots.length;

    for (let s = 0; s < effectiveSpawnerCount; s++) {
      const [localSx, localSz] = rotateLocalPoint(
        card.spawnerSlots[s][0],
        card.spawnerSlots[s][1],
        normRot
      );
      spawners.push({
        id: `spawner_${gridX}_${gridZ}_${s}`,
        tileId,
        kind: card.spawnerKind,
        name: card.spawnerName,
        x: Number((worldCenterX + localSx).toFixed(2)),
        z: Number((worldCenterZ + localSz).toFixed(2)),
        hp: 155,
        maxHp: 155,
      });
    }

    const resources: ResourceNodeState[] = card.resourceNodes.map((res, idx) => {
      const [localRx, localRz] = rotateLocalPoint(res.x, res.z, normRot);
      return {
        id: `res_${gridX}_${gridZ}_${idx}`,
        tileId,
        kind: res.kind,
        name: res.name,
        x: Number((worldCenterX + localRx).toFixed(2)),
        z: Number((worldCenterZ + localRz).toFixed(2)),
        value: res.value,
        collected: false,
      };
    });

    let shrine: ShrineHazardState | null = null;
    if (card.shrineHazard) {
      const [localShX, localShZ] = rotateLocalPoint(
        card.shrineHazard.x,
        card.shrineHazard.z,
        normRot
      );
      shrine = {
        id: `shrine_${gridX}_${gridZ}`,
        tileId,
        kind: card.shrineHazard.kind,
        name: card.shrineHazard.name,
        description: card.shrineHazard.description,
        x: Number((worldCenterX + localShX).toFixed(2)),
        z: Number((worldCenterZ + localShZ).toFixed(2)),
        radius: card.shrineHazard.radius,
        isHazard: card.shrineHazard.isHazard,
        cooldown: 0,
      };
    }

    return { tile, spawners, resources, shrine };
  }

  public static buildTileFromDraftOption(
    option: PendingTileDraftOption,
    gridX: number,
    gridZ: number,
    rotation: number,
    discoveredBy: string,
    extra?: { isStartingCross?: boolean; isAiFifth?: boolean; forceOpenExits?: CardinalDir[] }
  ): BuiltTileBundle {
    const card = getCardById(option.cardId);
    if (card) {
      return this.buildTileFromCard(card, gridX, gridZ, rotation, discoveredBy, extra);
    }
    // Fallback synthesize TileCardDefinition from option if ever needed
    const fallback: TileCardDefinition = {
      id: option.cardId,
      deckId: 'emerald_weald',
      cardNumber: option.cardNumber,
      name: option.name,
      biome: option.biome,
      strategicTag: option.strategicTag,
      description: option.description,
      lore: option.lore,
      sightlines: option.sightlines,
      mobDensity: option.mobDensity,
      baseExits: option.baseExits,
      edgeFeatures: option.edgeFeatures,
      spawnerKind: 'goblin_camp',
      spawnerName: option.spawnerName,
      spawnerCount: option.spawnerCount,
      spawnerSlots: option.spawnerSlots,
      bonusGoldCache: option.bonusGoldCache,
      obstacles: option.obstacles,
      resourceNodes: option.resourceNodes,
      shrineHazard: option.shrineHazard,
      chestOffset: option.chestOffset,
      accentColor: option.accentColor,
    };
    return this.buildTileFromCard(fallback, gridX, gridZ, rotation, discoveredBy, extra);
  }
}
