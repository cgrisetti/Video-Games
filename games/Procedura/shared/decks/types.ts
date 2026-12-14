import {
  AuthoredTileFeatureBlueprint,
  CardObstacleBlueprint,
  CardResourceBlueprint,
  CardShrineHazardBlueprint,
  CardinalDir,
  EdgeFeatureKind,
  ObstacleData,
  PlayableBiome,
  PokerCardRole,
  ResourceNodeKind,
  ShrineHazardKind,
  SpawnerType,
  TILE_WORLD_SIZE,
  TileLateGameDynamic,
  TileMidGameDynamic,
  TileTier,
} from '../protocol.js';
import type { CentrepieceKind } from '../tileFeatures.js';

export type CardLayoutPattern =
  | 'crossroads_glade'
  | 'amphitheater'
  | 'twin_promenade'
  | 'shrine_hollow'
  | 'quarry_terrace'
  | 'l_bend_overlook'
  | 'cloister_ring'
  | 'bazaar_plaza';

export interface CustomCardLayout {
  obstacles: CardObstacleBlueprint[];
  spawnerSlots: [number, number][];
  resourceNodes: CardResourceBlueprint[];
  shrineHazard?: CardShrineHazardBlueprint | null;
  chestOffset?: [number, number];
  /** Optional Wave B card-bound authored Special Spots (emitted first by planTileFeatures). */
  authoredFeatures?: AuthoredTileFeatureBlueprint[];
}

export type TwinMirrorAxis = 'x' | 'z' | 'xz';

/**
 * Per-archetype twin-copy (`_b`) alternate spatial/prop/shrine/resource layout spec.
 * Guarantees `_a` and `_b` stay 100% identical in `baseExits` and `pokerRole` while giving
 * `_b` mirrored obstacle/spawner pockets, alternate shrine/resource pairing, and distinct dressing.
 */
export interface TwinCopySpec {
  /** Exit-preserving mirror axis applied to obstacles, spawners, resources, and chest offset. */
  mirrorAxis: TwinMirrorAxis;
  /** Alternate resource node kind paired on `_b` (distinct from `_a`). */
  resourceKind: ResourceNodeKind;
  /** Optional deck-native alternate display name for `_b` resource nodes. */
  resourceName?: string;
  /** Optional gold value delta applied to `_b` resource nodes. */
  resourceValueDelta?: number;
  /** Alternate shrine/hazard kind paired on `_b` (distinct from `_a`), or null. */
  shrineKind: ShrineHazardKind | null;
  /** Local tile coordinate `[x, z]` for the `_b` shrine/hazard (clamped within -26..+26). */
  shrinePos?: [number, number];
  /** Optional obstacle kind remapping so `_b` carries distinct cover prop dressing. */
  obstacleKindSwaps?: Partial<Record<ObstacleData['kind'], ObstacleData['kind']>>;
  /**
   * Optional subtle shift `[dx, dz]` applied to mirrored outer obstacles & spawners
   * (applied only when the shifted coordinate stays inside -26..+26 and clear of >=10u exit lanes).
   */
  pocketShift?: [number, number];
  /** When true, also mirrors `authoredFeatures` coordinates (and `targetOffset` / `facing`) across `mirrorAxis`. */
  mirrorAuthoredFeatures?: boolean;
}

export interface CardSeedSpec {
  name: string;
  biome: PlayableBiome;
  pattern: CardLayoutPattern;
  exits: CardinalDir[];
  mobDensity: 'Low' | 'Moderate' | 'High' | 'Extreme';
  spawnerCount: number;
  bonusGold: number;
  resourceKind: ResourceNodeKind;
  shrineKind: ShrineHazardKind | null;
  edgeOverride?: Partial<Record<CardinalDir, EdgeFeatureKind>>;
  sightlines: string;
  lore: string;
  copiesInShoe?: number;
  pokerRole?: PokerCardRole;
  forceDangerTier?: 1 | 2 | 3;
  explicitTier?: TileTier;
  explicitMidDynamic?: TileMidGameDynamic;
  explicitLateDynamic?: TileLateGameDynamic;
  strategicTagOverride?: string;
  centrepieceKind?: CentrepieceKind | string;
  cardArchitecture?: string;
  customLayout?: CustomCardLayout;
  /** Optional alternate spatial/prop/shrine layout specification for the `_b` shoe copy. */
  twinCopySpec?: TwinCopySpec;
}

/** 64x64 tile half-extent derived from TILE_WORLD_SIZE (32 world units). */
export const TILE_LOCAL_HALF = TILE_WORLD_SIZE / 2;
/** Safe interior half-extent (-26..+26) keeping props inside the border treeline/cliffs. */
export const LAYOUT_SAFE_HALF = TILE_LOCAL_HALF - 6.0;
/** Minimum lane width clearance when validating bespoke obstacle coordinates. */
export const LAYOUT_LANE_CLEARANCE = 4.5;

export const RESOURCE_INFO: Record<ResourceNodeKind, { name: string; baseValue: number }> = {
  mithril_ore: { name: 'Mithril Ore Vein', baseValue: 35 },
  sunpetal_herb: { name: 'Sunpetal Grove', baseValue: 45 },
  relic_cache: { name: 'Imperial Relic Coffer', baseValue: 42 },
  arcane_crystal: { name: 'Arcane Crystal Spire', baseValue: 55 },
};

export const SHRINE_INFO: Record<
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

export const BIOME_DEFAULTS: Record<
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

/** Clamps a local tile coordinate into the -26..+26 playable space (derived from TILE_WORLD_SIZE). */
export function clampLayoutCoord(v: number, margin = 0): number {
  const limit = Math.max(0, LAYOUT_SAFE_HALF - margin);
  const clamped = Math.max(-limit, Math.min(limit, v));
  return Number(clamped.toFixed(2));
}

/** Scales a legacy 48x48 coordinate proportionally into the 64x64 (-26..+26) playable space. */
export function scale48To64(coord48: number, margin = 0): number {
  const ratio = TILE_WORLD_SIZE / 48;
  return clampLayoutCoord(coord48 * ratio, margin);
}

/** Default solid collision radius for a tile obstacle kind. */
export function defaultObstacleRadius(kind: ObstacleData['kind']): number {
  switch (kind) {
    case 'market_stall':
      return 2.1;
    case 'tree':
      return 1.85;
    case 'statue':
      return 1.65;
    case 'colonnade':
      return 1.7;
    case 'slag_crucible':
      return 1.3;
    case 'steam_vent':
      return 1.2;
    case 'signal_beacon':
      return 1.25;
    case 'tidal_sluice':
      return 1.35;
    case 'crate_stack':
      return 1.6;
    case 'deadfall_log':
      return 1.6;
    case 'alchemy_vat':
      return 1.2;
    case 'brazier':
      return 1.05;
    default:
      return 1.5;
  }
}

/** Builds a clamped 64x64 obstacle blueprint in -26..+26 local space. */
export function obs(
  x: number,
  z: number,
  kind: ObstacleData['kind'],
  scale = 1.15,
  radius = defaultObstacleRadius(kind)
): CardObstacleBlueprint {
  return {
    x: clampLayoutCoord(x, radius * scale),
    z: clampLayoutCoord(z, radius * scale),
    radius,
    kind,
    scale,
  };
}

/** Builds a clamped 64x64 resource node blueprint in -26..+26 local space. */
export function resNode(
  kind: ResourceNodeKind,
  x: number,
  z: number,
  value?: number,
  name?: string
): CardResourceBlueprint {
  const meta = RESOURCE_INFO[kind];
  return {
    kind,
    name: name ?? meta.name,
    x: clampLayoutCoord(x, 1.5),
    z: clampLayoutCoord(z, 1.5),
    value: value ?? meta.baseValue,
  };
}

/** Builds a clamped 64x64 shrine/hazard blueprint in -26..+26 local space. */
export function shrineSpec(
  kind: ShrineHazardKind,
  x: number,
  z: number
): CardShrineHazardBlueprint {
  const meta = SHRINE_INFO[kind];
  return {
    kind,
    name: meta.name,
    description: meta.description,
    x: clampLayoutCoord(x, meta.radius),
    z: clampLayoutCoord(z, meta.radius),
    radius: meta.radius,
    isHazard: meta.isHazard,
  };
}

/** True when a local coordinate + radius sits cleanly within the -26..+26 playable space. */
export function isWithin64PlayableBounds(x: number, z: number, radius = 0): boolean {
  return Math.abs(x) + radius <= LAYOUT_SAFE_HALF && Math.abs(z) + radius <= LAYOUT_SAFE_HALF;
}

/** True when a circle at (x, z) with effective radius `effR` stays clear of all >=10u open exit corridors. */
export function isClearOfOpenExitLanes(
  x: number,
  z: number,
  effR: number,
  exits: readonly CardinalDir[]
): boolean {
  const laneHalf = 5.0;
  if (exits.includes('N') && z < -2 && Math.abs(x) - effR < laneHalf) return false;
  if (exits.includes('S') && z > 2 && Math.abs(x) - effR < laneHalf) return false;
  if (exits.includes('E') && x > 2 && Math.abs(z) - effR < laneHalf) return false;
  if (exits.includes('W') && x < -2 && Math.abs(z) - effR < laneHalf) return false;
  return true;
}

function mirrorAxisPoint(x: number, z: number, axis: TwinMirrorAxis): [number, number] {
  const mx = axis === 'x' || axis === 'xz' ? -x : x;
  const mz = axis === 'z' || axis === 'xz' ? -z : z;
  return [Number(mx.toFixed(2)), Number(mz.toFixed(2))];
}

/**
 * Deterministically derives a spatially distinct `_b` twin layout from a card's canonical `_a`
 * layout while preserving 100% exit-lane clearance (`>= 10u`) and `-26..+26` playable bounds.
 */
export function buildTwinBLayout(
  baseLayout: CustomCardLayout,
  baseExits: readonly CardinalDir[],
  twin: TwinCopySpec
): CustomCardLayout {
  const [shiftX, shiftZ] = twin.pocketShift ?? [0, 0];

  const obstacles: CardObstacleBlueprint[] = baseLayout.obstacles.map((o) => {
    const nextKind = twin.obstacleKindSwaps?.[o.kind] ?? o.kind;
    const nextRadius = nextKind === o.kind ? o.radius : defaultObstacleRadius(nextKind);
    const effR = nextRadius * o.scale;
    const [mx, mz] = mirrorAxisPoint(o.x, o.z, twin.mirrorAxis);
    let fx = clampLayoutCoord(mx, effR);
    let fz = clampLayoutCoord(mz, effR);

    if (shiftX !== 0 || shiftZ !== 0) {
      const candX = clampLayoutCoord(mx + shiftX, effR);
      const candZ = clampLayoutCoord(mz + shiftZ, effR);
      if (
        isWithin64PlayableBounds(candX, candZ, effR) &&
        isClearOfOpenExitLanes(candX, candZ, effR, baseExits)
      ) {
        fx = candX;
        fz = candZ;
      }
    }

    return {
      x: fx,
      z: fz,
      radius: nextRadius,
      kind: nextKind,
      scale: o.scale,
    };
  });

  const spawnerSlots: [number, number][] = baseLayout.spawnerSlots.map(([sx, sz]) => {
    const [mx, mz] = mirrorAxisPoint(sx, sz, twin.mirrorAxis);
    const candX = clampLayoutCoord(mx + shiftX, 2.0);
    const candZ = clampLayoutCoord(mz + shiftZ, 2.0);
    if (
      (shiftX !== 0 || shiftZ !== 0) &&
      isWithin64PlayableBounds(candX, candZ, 2.0) &&
      isClearOfOpenExitLanes(candX, candZ, 2.0, baseExits)
    ) {
      return [candX, candZ];
    }
    return [clampLayoutCoord(mx, 2.0), clampLayoutCoord(mz, 2.0)];
  });

  const resMeta = RESOURCE_INFO[twin.resourceKind];
  const valueDelta = twin.resourceValueDelta ?? 0;
  const resourceNodes: CardResourceBlueprint[] = baseLayout.resourceNodes.map((r, idx) => {
    const [mx, mz] = mirrorAxisPoint(r.x, r.z, twin.mirrorAxis);
    const candX = clampLayoutCoord(mx - shiftX * 0.5, 1.5);
    const candZ = clampLayoutCoord(mz - shiftZ * 0.5, 1.5);
    const rx = isWithin64PlayableBounds(candX, candZ, 1.5) ? candX : clampLayoutCoord(mx, 1.5);
    const rz = isWithin64PlayableBounds(candX, candZ, 1.5) ? candZ : clampLayoutCoord(mz, 1.5);
    return {
      kind: twin.resourceKind,
      name: twin.resourceName ?? resMeta.name,
      x: rx,
      z: rz,
      value: Math.max(20, resMeta.baseValue + valueDelta + (idx % 2) * 6),
    };
  });

  let shrineHazard: CardShrineHazardBlueprint | null = null;
  if (twin.shrineKind) {
    const defaultPos: [number, number] = baseLayout.shrineHazard
      ? mirrorAxisPoint(baseLayout.shrineHazard.x, baseLayout.shrineHazard.z, twin.mirrorAxis)
      : [0, 0];
    const [shX, shZ] = twin.shrinePos ?? defaultPos;
    shrineHazard = shrineSpec(twin.shrineKind, shX, shZ);
  }

  const baseChest = baseLayout.chestOffset ?? [0, -5.5];
  const [rawCx, rawCz] = mirrorAxisPoint(baseChest[0], baseChest[1], twin.mirrorAxis);
  const chestOffset: [number, number] = [clampLayoutCoord(rawCx, 1.5), clampLayoutCoord(rawCz, 1.5)];

  let authoredFeatures: AuthoredTileFeatureBlueprint[] | undefined;
  if (baseLayout.authoredFeatures) {
    authoredFeatures = baseLayout.authoredFeatures.map((af) => {
      if (!twin.mirrorAuthoredFeatures) {
        return {
          ...af,
          ...(af.targetOffset
            ? { targetOffset: [af.targetOffset[0], af.targetOffset[1]] as [number, number] }
            : {}),
        };
      }
      const [ax, az] = mirrorAxisPoint(af.x, af.z, twin.mirrorAxis);
      const nextTarget: [number, number] | undefined = af.targetOffset
        ? mirrorAxisPoint(af.targetOffset[0], af.targetOffset[1], twin.mirrorAxis)
        : undefined;
      let nextFacing = af.facing;
      if (af.facing !== undefined) {
        const [fdx, fdz] = mirrorAxisPoint(Math.sin(af.facing), Math.cos(af.facing), twin.mirrorAxis);
        nextFacing = Number(Math.atan2(fdx, fdz).toFixed(4));
      }
      return {
        ...af,
        x: clampLayoutCoord(ax, af.radius),
        z: clampLayoutCoord(az, af.radius),
        ...(nextFacing !== undefined ? { facing: nextFacing } : {}),
        ...(nextTarget ? { targetOffset: nextTarget } : {}),
      };
    });
  }

  return {
    obstacles,
    spawnerSlots,
    resourceNodes,
    shrineHazard,
    chestOffset,
    ...(authoredFeatures ? { authoredFeatures } : {}),
  };
}
