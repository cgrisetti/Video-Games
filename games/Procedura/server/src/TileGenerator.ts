import {
  CardinalDir,
  DeckThemeId,
  ObstacleData,
  PendingTileDraft,
  PendingTileDraftOption,
  PlayableBiome,
  ResourceNodeState,
  ShrineHazardState,
  SpawnerState,
  TILE_WORLD_SIZE,
  TeamId,
  TileCardDefinition,
  TileData,
  TileFeatureState,
  normalizeRotation,
  rotateEdgeFeatures,
  rotateExits,
  rotateLocalPoint,
} from '../../shared/protocol.js';
import { cardToDraftOption, getCardById } from '../../shared/themedDecks.js';
import { resolveCardSpecialist } from '../../shared/decks/specialEnemies.js';
import {
  CENTREPIECE_RADIUS,
  CENTREPIECE_WALK_GAP,
  TILE_FEATURE_CONFIG,
  centrepieceKindFor,
  getTemplateFocalAnchors,
  pickCentrepieceSpot,
  planTileFeatures,
} from '../../shared/tileFeatures.js';
import {
  type AceSanctumVariant,
  type CompiledTileTopology,
  TILE_TOPOLOGY_TEMPLATES,
  TOPOLOGY_MASK,
  type TopologyTemplateId,
  compileTileTopology,
  getCardPlacecraftSummary,
  isLocalPointBlockedByTopology,
  resolveCardAceVariant,
  resolveCardTopologyId,
  resolveDeckIdFromCardId,
} from '../../shared/tileTopology.js';

/** Type guard verifying that a string is a canonical TopologyTemplateId. */
export function isTopologyTemplateId(value: string | undefined): value is TopologyTemplateId {
  return Boolean(value && Object.prototype.hasOwnProperty.call(TILE_TOPOLOGY_TEMPLATES, value));
}

/**
 * Compiles (or returns the cached) `CompiledTileTopology` for any placed `TileData`.
 * Returns `null` for spine tiles (`fountain` / `drawbridge`) or synthetic tiles without `topologyId`.
 * Automatically reflects any forced-open Mist-Bridge exits currently present in `tile.exits`.
 */
export function compileTopologyForTile(tile: TileData): CompiledTileTopology | null {
  if (tile.biome === 'fountain' || tile.biome === 'drawbridge') return null;
  if (!isTopologyTemplateId(tile.topologyId)) return null;
  let aceVariant: AceSanctumVariant | undefined;
  if (tile.topologyId === 'ace_sanctum') {
    aceVariant = resolveCardAceVariant({
      id: tile.cardId,
      cardNumber: tile.cardNumber,
      baseExits: tile.exits,
      biome: tile.biome as PlayableBiome,
      tier: tile.tier,
      lateGameDynamic: tile.lateGameDynamic,
      cardArchitecture: tile.cardArchitecture,
    });
  }
  const deckId = resolveDeckIdFromCardId(tile.archetypeId || tile.cardId);
  return compileTileTopology(tile.topologyId, tile.rotation, tile.exits, aceVariant, deckId);
}

export interface BuiltTileBundle {
  tile: TileData;
  spawners: SpawnerState[];
  resources: ResourceNodeState[];
  shrine: ShrineHazardState | null;
  /** Interactive set-pieces (brush, brazier, vat, stalls, statue) in world coordinates. */
  features: TileFeatureState[];
  /** Compiled micro-topology for this tile (walls, zones, 16x16 grid, navGraph & safeAnchor). */
  compiledTopology?: CompiledTileTopology;
}

const ASYMMETRIC_BANNER_CANDIDATES: readonly [number, number][] = [
  [6.8, -4.8],
  [-6.8, -4.8],
  [6.8, 4.8],
  [-6.8, 4.8],
  [7.5, 0],
  [-7.5, 0],
  [0, -7.2],
  [0, 7.2],
  [4.5, -4.5],
  [-4.5, 4.5],
];

/**
 * Computes a deterministic unrotated tile-local banner turret spot.
 * Suit Workhorses and Face Geometry cards receive asymmetric off-center spots so
 * pressing `T` to rotate a tile meaningfully shifts where its 13.5u Ballista covers.
 */
export function computeCardBannerOffset(card: TileCardDefinition): { x: number; z: number } {
  const isSuitOrFace =
    card.pokerRole === 'suit_workhorse' ||
    card.pokerRole === 'face_geometry' ||
    card.tier === 'frontier';

  if (!isSuitOrFace && !card.shrineHazard) {
    return { x: 0, z: 0 };
  }

  const templateId = resolveCardTopologyId(card);
  const aceVariant = resolveCardAceVariant(card);
  const focalAnchors = getTemplateFocalAnchors(templateId, aceVariant);
  const isTwinB = card.copyVariant === 'b' || card.id.endsWith('_b');
  const primaryFocal =
    isTwinB && focalAnchors.length > 1 ? focalAnchors[1] : focalAnchors[0];

  const startIdx = (card.cardNumber * 3 + (isTwinB ? 1 : 0)) % ASYMMETRIC_BANNER_CANDIDATES.length;
  for (let step = 0; step < ASYMMETRIC_BANNER_CANDIDATES.length; step++) {
    const [cx, cz] = ASYMMETRIC_BANNER_CANDIDATES[(startIdx + step) % ASYMMETRIC_BANNER_CANDIDATES.length];
    if (isSuitOrFace && Math.hypot(cx, cz) < 5.0) continue;
    // Keep the template's primary topology focal anchor (or secondary focal on _b twin) comfortably open for the landmark centrepiece
    if (primaryFocal && Math.hypot(cx - primaryFocal[0], cz - primaryFocal[1]) < 4.2) continue;
    if (Math.hypot(cx - card.chestOffset[0], cz - card.chestOffset[1]) < 3.0) continue;
    if (
      card.shrineHazard &&
      Math.hypot(cx - card.shrineHazard.x, cz - card.shrineHazard.z) < card.shrineHazard.radius + 1.4
    ) {
      continue;
    }
    const obsBlocked = card.obstacles.some(
      (o) => Math.hypot(cx - o.x, cz - o.z) < o.radius * o.scale + 1.8
    );
    if (obsBlocked) continue;
    const spawnerBlocked = card.spawnerSlots.some(([sx, sz]) => Math.hypot(cx - sx, cz - sz) < 3.2);
    if (spawnerBlocked) continue;
    return { x: cx, z: cz };
  }

  return card.shrineHazard ? { x: 4.5, z: -4.5 } : { x: 6.5, z: -4.5 };
}

export class TileGenerator {
  private static draftCounter = 1;

  /**
   * Builds a 2x-scale (48x48) Team Fountain Sanctum tile (`RF` or `BF`).
   */
  public static buildTeamFountainTile(
    team: TeamId,
    gridX: number,
    gridZ: number
  ): TileData {
    const isCrimson = team === 'crimson';
    const base = this.buildFountainTile(gridX, gridZ);
    base.id = `tile_${gridX}_${gridZ}`;
    base.cardId = isCrimson ? 'fountain_crimson' : 'fountain_cobalt';
    base.name = isCrimson ? 'Crimson War-Fountain (RF)' : 'Cobalt Bastion Fountain (BF)';
    base.strategicTag = isCrimson
      ? 'Crimson NW Sanctuary, Healing & Upgrade Shrine'
      : 'Cobalt SE Sanctuary, Healing & Upgrade Shrine';
    base.lore = isCrimson
      ? 'The Crimson Vanguard’s northwestern hearthstone—anchoring the left wing while the Central Crucible lies sealed in mist.'
      : 'The Cobalt League’s southeastern frost-lit citadel—anchoring the right wing across the Central Crucible.';
    if (gridX === -2 && gridZ === -2) {
      base.exits = ['E', 'S'];
      base.edgeFeatures = {
        N: 'rocky_outcrop',
        W: 'rocky_outcrop',
        E: 'ruined_colonnade',
        S: 'ruined_colonnade',
      };
    } else if (gridX === 2 && gridZ === 2) {
      base.exits = ['N', 'W'];
      base.edgeFeatures = {
        S: 'rocky_outcrop',
        E: 'rocky_outcrop',
        N: 'ruined_colonnade',
        W: 'ruined_colonnade',
      };
    } else {
      base.exits = ['N', 'E', 'S', 'W'];
    }
    base.spineRole = isCrimson ? 'red_fountain' : 'blue_fountain';
    base.teamHalf = team;
    base.owner = team;
    return base;
  }

  /**
   * Builds the 2x-scale (48x48) Sanctum Fountain tile (defaults to (0, 0) for unit tests).
   */
  public static buildFountainTile(gridX = 0, gridZ = 0): TileData {
    const obstacles: ObstacleData[] = [
      {
        id: `fountain_center_${gridX}_${gridZ}`,
        x: 0,
        z: 0,
        radius: 3.45,
        kind: 'fountain_basin',
        scale: 1,
      },
      { id: `brazier_nw_${gridX}_${gridZ}`, x: -8.6, z: -8.6, radius: 1.05, kind: 'brazier', scale: 1.18 },
      { id: `brazier_ne_${gridX}_${gridZ}`, x: 8.6, z: -8.6, radius: 1.05, kind: 'brazier', scale: 1.18 },
      { id: `brazier_sw_${gridX}_${gridZ}`, x: -8.6, z: 8.6, radius: 1.05, kind: 'brazier', scale: 1.18 },
      { id: `brazier_se_${gridX}_${gridZ}`, x: 8.6, z: 8.6, radius: 1.05, kind: 'brazier', scale: 1.18 },
    ];

    return {
      id: `tile_${gridX}_${gridZ}`,
      cardId: 'fountain_sanctum',
      cardNumber: 0,
      gridX,
      gridZ,
      biome: 'fountain',
      name: 'The Sanctum Fountain',
      tier: 'frontier',
      midGameDynamic: 'none',
      midGameLabel: 'Sanctum Hub',
      lateGameDynamic: 'none',
      lateGameLabel: 'Team Sanctuary',
      midGameAwakened: false,
      lateGameAwakened: false,
      crownCacheAvailable: false,
      crownCacheClaimed: false,
      strategicTag: 'Team Spawn Hub & Upgrade Shrine',
      lore: 'A fortified stone sanctuary anchoring each team’s frontier offensive.',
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
      chestId: null,
      chestX: 0,
      chestZ: -12.6,
      chestOpened: true,
      chestActive: false,
      chestLocked: false,
      chestGuardsRemaining: 0,
      chestChannelProgress: 0,
      chestChannelPlayerId: null,
      corrupted: false,
      fogState: 'none',
      fogAnchorSpawnerIds: [],
      isStartingCross: true,
      discoveredBy: null,
      placedAt: Date.now(),
      owner: 'neutral',
      bannerHp: 0,
      bannerMaxHp: 150,
      turretCooldown: 0,
      bannerX: 0,
      bannerZ: 0,
      collapseState: 'safe',
    };
  }

  /**
   * Converts a `TileCardDefinition` into a `PendingTileDraftOption` enriched with
   * <2s Draft Card Placecraft metadata (`topologyId`, `topologyLabel`, `specialSpotBadge`,
   * `specialistBadge`, `loreTag`) from `shared/tileTopology.ts`.
   */
  public static buildDraftOption(
    card: TileCardDefinition,
    instanceSuffix = ''
  ): PendingTileDraftOption {
    const base = cardToDraftOption(card, instanceSuffix);
    const summary = getCardPlacecraftSummary(card);
    return {
      ...base,
      topologyId: summary.topologyId,
      topologyLabel: summary.topologyLabel,
      specialSpotBadge: summary.specialSpotBadge,
      specialistBadge: summary.specialistBadge,
      loreTag: summary.loreTag,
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
      this.buildDraftOption(card, `d${draftNum}_${idx}`)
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

    // Set-piece plan: extra solid obstacles continue the card's own index numbering
    const featurePlan = planTileFeatures(card);
    const obstacles: ObstacleData[] = [...card.obstacles, ...featurePlan.extraObstacles].map((bp, idx) => {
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
    const baseBanner = computeCardBannerOffset(card);
    const [bannerX, bannerZ] = rotateLocalPoint(baseBanner.x, baseBanner.z, normRot);

    const topologyId = resolveCardTopologyId(card);
    const placecraft = getCardPlacecraftSummary(card);
    const cardSpecialist = resolveCardSpecialist(card.archetypeId || card.id);
    const primarySpecialSpotLabel =
      featurePlan.features.find((fp) => fp.label)?.label ?? placecraft.specialSpotBadge;
    const specialistLabel = cardSpecialist?.displayName ?? placecraft.specialistBadge;
    const compiledTopology = compileTileTopology(
      topologyId,
      normRot,
      finalExits,
      placecraft.aceVariant,
      card.deckId ?? resolveDeckIdFromCardId(card.archetypeId || card.id)
    );

    const resolvedCopyVariant: 'a' | 'b' | undefined =
      card.copyVariant ?? (card.id.endsWith('_b') ? 'b' : card.id.endsWith('_a') ? 'a' : undefined);

    const tile: TileData = {
      id: tileId,
      cardId: card.id,
      archetypeId: card.archetypeId || card.id,
      ...(resolvedCopyVariant ? { copyVariant: resolvedCopyVariant } : {}),
      pokerRole: card.pokerRole,
      forceDangerTier: card.forceDangerTier,
      cardNumber: card.cardNumber,
      gridX,
      gridZ,
      biome: card.biome,
      name: card.name,
      tier: card.tier,
      midGameDynamic: card.midGameDynamic,
      midGameLabel: card.midGameLabel,
      lateGameDynamic: card.lateGameDynamic,
      lateGameLabel: card.lateGameLabel,
      midGameAwakened: false,
      lateGameAwakened: false,
      crownCacheAvailable: false,
      crownCacheClaimed: false,
      strategicTag: card.strategicTag,
      lore: card.lore,
      sightlines: card.sightlines,
      mobDensity: card.mobDensity,
      centrepieceKind: card.centrepieceKind,
      cardArchitecture: card.cardArchitecture,
      topologyId,
      topologyLabel: placecraft.topologyLabel,
      specialSpotBadge: placecraft.specialSpotBadge,
      specialistBadge: placecraft.specialistBadge,
      specialSpotLabel: primarySpecialSpotLabel,
      specialistLabel,
      loreTag: placecraft.loreTag,
      exits: finalExits,
      edgeFeatures: rotatedEdges,
      rotation: normRot,
      obstacles,
      chestId: `chest_${gridX}_${gridZ}`,
      chestX,
      chestZ,
      chestOpened: false,
      chestActive: false,
      chestLocked: false,
      chestGuardsRemaining: 0,
      chestChannelProgress: 0,
      chestChannelPlayerId: null,
      corrupted: false,
      fogState: 'none',
      fogAnchorSpawnerIds: [],
      isStartingCross: Boolean(options?.isStartingCross),
      isAiFifth: Boolean(options?.isAiFifth),
      discoveredBy,
      placedAt: Date.now(),
      owner: 'neutral',
      bannerHp: 0,
      bannerMaxHp: 150,
      turretCooldown: 0,
      bannerX,
      bannerZ,
      bannerOffset: { x: bannerX, z: bannerZ },
      collapseState: 'safe',
    };

    const spawners: SpawnerState[] = [];
    const effectiveSpawnerCount = options?.isStartingCross
      ? Math.min(1, card.spawnerSlots.length)
      : Math.min(card.spawnerCount, card.spawnerSlots.length);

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
        hp: 220,
        maxHp: 220,
        isFogAnchor: false,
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

    const features: TileFeatureState[] = featurePlan.features.map((fp, i) => {
      let [localFx, localFz] = rotateLocalPoint(fp.x, fp.z, normRot);
      const linkedObs = fp.obstacleIndex === null ? null : obstacles[fp.obstacleIndex] ?? null;

      // Ensure interactive tile features (especially toppling_statue) never spawn jammed inside an
      // interior TOPOLOGY_MASK.MOVE wall/chasm where players couldn't interact with or topple them.
      if (fp.kind !== 'glowcap_brush' && fp.kind !== 'colonnade') {
        const clearanceR =
          fp.kind === 'toppling_statue'
            ? TILE_FEATURE_CONFIG.statueWallSegmentRadius + 2.2
            : (linkedObs ? linkedObs.radius * (linkedObs.scale ?? 1) : fp.radius) + 0.35;
        const interiorLimit = TILE_WORLD_SIZE / 2 - 2.5 - clearanceR;
        const needsNudge = isLocalPointBlockedByTopology(
          compiledTopology,
          localFx,
          localFz,
          clearanceR,
          TOPOLOGY_MASK.MOVE
        );
        if (needsNudge) {
          const baseAngles = [
            0,
            Math.PI / 4,
            -Math.PI / 4,
            Math.PI / 2,
            -Math.PI / 2,
            (3 * Math.PI) / 4,
            -(3 * Math.PI) / 4,
            Math.PI,
          ];
          let placed = false;
          for (let dist = 1.5; dist <= 10.5 && !placed; dist += 1.5) {
            for (const ang of baseAngles) {
              const candX = localFx + Math.sin(ang) * dist;
              const candZ = localFz + Math.cos(ang) * dist;
              if (Math.abs(candX) > interiorLimit || Math.abs(candZ) > interiorLimit) continue;
              if (
                isLocalPointBlockedByTopology(
                  compiledTopology,
                  candX,
                  candZ,
                  clearanceR,
                  TOPOLOGY_MASK.MOVE
                )
              ) {
                continue;
              }
              const overlapsOtherObs = obstacles.some(
                (o) =>
                  o !== linkedObs &&
                  Math.hypot(candX - o.x, candZ - o.z) <
                    o.radius * (o.scale ?? 1) + clearanceR + 0.8
              );
              if (overlapsOtherObs) continue;
              const overlapsSpawner = spawners.some(
                (sp) => Math.hypot(candX - (sp.x - worldCenterX), candZ - (sp.z - worldCenterZ)) < 2.8
              );
              if (overlapsSpawner) continue;
              if (Math.hypot(candX - chestX, candZ - chestZ) < 2.6) continue;
              localFx = Number(candX.toFixed(2));
              localFz = Number(candZ.toFixed(2));
              if (linkedObs) {
                linkedObs.x = localFx;
                linkedObs.z = localFz;
              }
              placed = true;
              break;
            }
          }
        }
      }

      const fx = Number((worldCenterX + localFx).toFixed(2));
      const fz = Number((worldCenterZ + localFz).toFixed(2));
      const hp =
        fp.kind === 'breakable_stall'
          ? TILE_FEATURE_CONFIG.stallHp
          : fp.kind === 'destructible_barricade'
            ? (fp.hp ?? TILE_FEATURE_CONFIG.barricadeHp)
            : fp.kind === 'colonnade'
              ? 160
              : 0;
      let rotatedAngle = 0;
      if (fp.facing !== undefined) {
        const [fdx, fdz] = rotateLocalPoint(Math.sin(fp.facing), Math.cos(fp.facing), normRot);
        rotatedAngle = Number(Math.atan2(fdx, fdz).toFixed(4));
      }
      let targetX: number | undefined;
      let targetZ: number | undefined;
      if (fp.targetOffset !== undefined) {
        const [offX, offZ] = rotateLocalPoint(fp.targetOffset[0], fp.targetOffset[1], normRot);
        targetX = Number((fx + offX).toFixed(2));
        targetZ = Number((fz + offZ).toFixed(2));
      }
      return {
        id: `${tileId}_feat_${i}`,
        tileId,
        kind: fp.kind,
        x: fx,
        z: fz,
        radius: fp.radius,
        hp,
        maxHp: hp,
        phase: 'ready',
        timer: 0,
        fxX: fx,
        fxZ: fz,
        angle: rotatedAngle,
        obstacleId: fp.obstacleIndex === null ? null : `${tileId}_obs_${fp.obstacleIndex}`,
        ...(fp.variantTag !== undefined ? { variantTag: fp.variantTag } : {}),
        ...(fp.linkedWallId !== undefined ? { linkedWallId: fp.linkedWallId } : {}),
        ...(fp.cycleSec !== undefined ? { cycleSec: fp.cycleSec } : {}),
        ...(fp.label !== undefined ? { label: fp.label } : {}),
        ...(targetX !== undefined ? { targetX } : {}),
        ...(targetZ !== undefined ? { targetZ } : {}),
        ...(fp.kind === 'choke_switch' ||
        fp.kind === 'rhythmic_hazard' ||
        fp.kind === 'destructible_barricade' ||
        fp.kind === 'directional_vane'
          ? { flags: 0 }
          : {}),
      };
    });

    // The tile's landmark centrepiece is solid. It takes the middle unless something is already there.
    const pieceRadius =
      CENTREPIECE_RADIUS[
        centrepieceKindFor(card.biome, card.name, card.archetypeId || card.id, card.centrepieceKind)
      ];
    const blockers: { x: number; z: number; r: number }[] = [
      { x: tile.chestX, z: tile.chestZ, r: 2.5 },
      { x: tile.bannerX, z: tile.bannerZ, r: 1.5 },
    ];
    for (const o of obstacles) blockers.push({ x: o.x, z: o.z, r: o.radius + CENTREPIECE_WALK_GAP });
    for (const sp of spawners) blockers.push({ x: sp.x - worldCenterX, z: sp.z - worldCenterZ, r: 3.0 });
    for (const res of resources) blockers.push({ x: res.x - worldCenterX, z: res.z - worldCenterZ, r: 1.2 });
    if (shrine) blockers.push({ x: shrine.x - worldCenterX, z: shrine.z - worldCenterZ, r: 1.5 });
    for (const f of features) {
      if (f.kind === 'glowcap_brush') blockers.push({ x: f.x - worldCenterX, z: f.z - worldCenterZ, r: 2.0 });
    }
    const isTwinB = resolvedCopyVariant === 'b';
    let twinBBlockers = blockers;
    if (isTwinB && compiledTopology) {
      const primaryAnchor = getTemplateFocalAnchors(
        compiledTopology.templateId,
        compiledTopology.aceVariant
      )[0];
      if (primaryAnchor) {
        const [rx, rz] = rotateLocalPoint(
          primaryAnchor[0],
          primaryAnchor[1],
          compiledTopology.rotation
        );
        twinBBlockers = [...blockers, { x: rx, z: rz, r: 2.0 }];
      }
    }
    const pieceSpot =
      (isTwinB
        ? pickCentrepieceSpot(pieceRadius, twinBBlockers, compiledTopology)
        : null) ?? pickCentrepieceSpot(pieceRadius, blockers, compiledTopology);
    if (pieceSpot) {
      obstacles.push({
        id: `${tileId}_centrepiece`,
        x: pieceSpot[0],
        z: pieceSpot[1],
        radius: pieceRadius,
        kind: 'centrepiece',
        scale: 1,
      });
    }

    return { tile, spawners, resources, shrine, features, compiledTopology };
  }

  /**
   * Builds a tile from a drafted option. The card is looked up in the match deck only (Q3);
   * a card that is not in that deck is a bug and throws instead of being synthesized.
   */
  public static buildTileFromDraftOption(
    deckId: DeckThemeId,
    option: PendingTileDraftOption,
    gridX: number,
    gridZ: number,
    rotation: number,
    discoveredBy: string,
    extra?: { isStartingCross?: boolean; isAiFifth?: boolean; forceOpenExits?: CardinalDir[] }
  ): BuiltTileBundle {
    const card = getCardById(deckId, option.cardId);
    if (!card) {
      throw new Error(`[DECK_CARD_MISSING] card ${option.cardId} is not in deck ${deckId}`);
    }
    return this.buildTileFromCard(card, gridX, gridZ, rotation, discoveredBy, extra);
  }
}
