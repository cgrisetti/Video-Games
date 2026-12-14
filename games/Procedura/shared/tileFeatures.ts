import {
  AuthoredTileFeatureBlueprint,
  CardObstacleBlueprint,
  ObstacleData,
  PlayableBiome,
  TILE_WORLD_SIZE,
  TileCardDefinition,
  TileFeatureKind,
  rotateLocalPoint,
} from './protocol.js';
import {
  type AceSanctumVariant,
  type CompiledTileTopology,
  TOPOLOGY_MASK,
  TOPOLOGY_SEAM_SAFE_LIMIT,
  type TopologyTemplateId,
  compileTileTopology,
  isLocalPointBlockedByTopology,
  isPointInTopologyZone,
  resolveCardAceVariant,
  resolveCardTopologyId,
  resolveDeckIdFromCardId,
} from './tileTopology.js';

export type { AuthoredTileFeatureBlueprint };

/**
 * Interactive tile set-pieces ("tile features"): the numbers, and the plan of which
 * set-pieces each tile card gets. Shared so the server (rules) and client (art) agree.
 *
 *  - Whispering Forest : Glowcap Brush (hide in it) + a deadfall log (solid cover)
 *  - Mossy Cavern      : a tippable brazier (burning puddle) + a stalagmite choke (narrow gap)
 *  - Ruined Market     : breakable stalls (a little gold) + an alchemy vat (slowing puddle)
 *  - Sunken Courtyard  : a statue that topples into a short-lived wall
 *  - Deck-aware extras : colonnade, slag_crucible, steam_vent, ice_sheet, signal_beacon, tidal_sluice
 */
const TILE_HALF = TILE_WORLD_SIZE / 2; // 32 on 64x64 tiles

export const TILE_FEATURE_CONFIG = {
  // --- Glowcap Brush ---
  brushRadius: 4.2, // heroes standing this close to the brush centre are hidden
  brushProximityReveal: 4.0, // a rival hero (or mob) this close sees through the brush
  brushAttackRevealSec: 1.5, // attacking from the brush shows you for this long
  brushLyraRevealSec: 1.5, // Fungalina's caltrop trap (her "BO" reveal) shows hidden rivals it catches

  // --- Tippable brazier (cavern) ---
  brazierHitRadius: 1.4, // how close a hero's hit must land to tip it
  brazierPuddleRadius: 3.6,
  brazierPuddleOffset: 2.4, // the coals spill this far away from whoever hit it
  brazierBurnSec: 4.0,
  brazierTickSec: 0.5,
  brazierHeroTickDamage: 9,
  brazierMobTickDamage: 18,
  brazierMobBurnSec: 1.5, // monsters caught in the puddle stay alight at least this long
  brazierRelightSec: 20.0,

  // --- Alchemy vat (market) ---
  vatHitRadius: 1.5,
  vatPuddleRadius: 3.8,
  vatPuddleOffset: 2.4,
  vatSlowSec: 4.0,
  vatTickSec: 0.5, // how often the puddle re-applies its slow
  vatHeroSlowRefreshSec: 0.6, // heroes in the puddle keep the standard "chilled" slow for this long
  vatMobSlowRefreshSec: 0.6,
  vatRefillSec: 20.0,

  // --- Breakable stall (market) ---
  stallHp: 120,
  stallHitRadius: 2.3,
  stallGoldMin: 12,
  stallGoldMax: 18,

  // --- Toppling statue (courtyard) ---
  statueHitRadius: 1.9,
  statueWallSec: 10.0,
  statueWallSegments: 4, // solid chunks laid in a line where it falls
  statueWallSegmentRadius: 1.25,
  statueWallFirstOffset: 2.9, // centre of the first chunk, measured from the plinth
  statueWallSpacing: 2.2,
  statueCrushDamage: 30, // anything under it when it lands
  statueResetSec: 20.0, // after the wall clears, how long until it is stood back up
  statueWallMaxLocal: TILE_HALF - 5.5, // every wall chunk must land this close to the tile centre (per axis), or it will not fall that way
  statuePushOutStep: 0.3, // anything under the falling statue is slid sideways in steps this big...
  statuePushOutMaxDist: 8.0, // ...up to this far, until it stands on walkable ground

  // --- Deck-aware set-pieces (Wave 5) ---
  colonnadeRadius: 1.7,
  slagCrucibleObstacleRadius: 1.3,
  slagCrucibleRadius: 3.6,
  steamVentObstacleRadius: 1.2,
  steamVentRadius: 3.4,
  iceSheetRadius: 4.0,
  signalBeaconObstacleRadius: 1.25,
  signalBeaconRadius: 4.5,
  tidalSluiceObstacleRadius: 1.35,
  tidalSluiceRadius: 3.8,

  // --- Wave B Composable Special Spots ---
  chokeSwitchHitRadius: 1.6,
  chokeSwitchActiveSec: 4.5,
  chokeSwitchCooldownSec: 16.0,
  rhythmicHazardCycleSec: 5.5,
  rhythmicHazardTelegraphSec: 1.0,
  rhythmicHazardEruptSec: 1.0,
  rhythmicHazardRadius: 3.4,
  terrainGizmoRadius: 1.8,
  terrainGizmoCooldownSec: 8.0,
  terrainGizmoTelegraphSec: 0.6,
  scoutBellHitRadius: 1.6,
  scoutBellRevealRadius: 14.0,
  scoutBellRevealSec: 3.5,
  scoutBellCooldownSec: 16.0,
  bargainKioskHitRadius: 1.8,
  bargainKioskHeal: 45,
  bargainKioskHasteSec: 3.5,
  bargainKioskTeaBreakSec: 4.0,
  bargainKioskCooldownSec: 18.0,
  barricadeHp: 180,
  barricadeHitRadius: 2.0,
  barricadeRebuildSec: 45.0,
  directionalVaneHitRadius: 1.8,
  directionalVaneFlipSec: 12.0,
  directionalVaneCooldownSec: 6.0,

  // --- Static extras ---
  deadfallLogRadius: 1.6,
  chokeStalagmiteRadius: 2.0,
  chokeGap: 6.0, // clear walking width between the two choke stalagmites
  crateStackRadius: 1.6,
} as const;

/** Feature kinds that do not bind to an entry in `card.obstacles` / `extraObstacles`. */
export const NON_OBSTACLE_FEATURE_KINDS: ReadonlySet<TileFeatureKind> = new Set<TileFeatureKind>([
  'glowcap_brush',
  'ice_sheet',
  'choke_switch',
  'rhythmic_hazard',
  'terrain_gizmo',
  'scout_bell',
  'bargain_kiosk',
  'destructible_barricade',
  'directional_vane',
]);

export function isNonObstacleFeatureKind(kind: TileFeatureKind): boolean {
  return NON_OBSTACLE_FEATURE_KINDS.has(kind);
}

export interface TileFeatureBlueprint {
  kind: TileFeatureKind;
  x: number; // tile-local, before the tile is rotated
  z: number;
  radius: number;
  /** Index into [...card.obstacles, ...extraObstacles] of the solid obstacle it is drawn from. */
  obstacleIndex: number | null;
  /** Optional Wave B authored Special Spot metadata */
  facing?: number;
  variantTag?: string;
  linkedWallId?: string;
  targetOffset?: [number, number];
  cycleSec?: number;
  label?: string;
  hp?: number;
}

export interface TileFeaturePlan {
  features: TileFeatureBlueprint[];
  /** Solid obstacles added on top of the card's own (same local, unrotated space). */
  extraObstacles: CardObstacleBlueprint[];
}

const CANDIDATE_RINGS = [
  Number((TILE_HALF * 0.56).toFixed(2)),
  Number((TILE_HALF * 0.68).toFixed(2)),
  Number((TILE_HALF * 0.44).toFixed(2)),
];
const CANDIDATE_STEPS = 16;
const PLAYABLE_HALF = TILE_HALF - 6.0; // keep set-pieces off the border treeline (-26..+26 on 64x64)
const CENTRE_KEEP_OUT = 8.5; // the tile's centrepiece and banner live here
const CHOKE_STEP_SCALE = 2; // the choke tries spots twice as finely round each ring (it is the hardest thing to fit)
const CHOKE_STEPS = CANDIDATE_STEPS * CHOKE_STEP_SCALE;
const CHOKE_SPIRE_CLEARANCE = 0.6; // free space each choke stalagmite needs around itself
const CHOKE_GAP_CLEARANCE = 1.0; // the middle of the choke gap must be this clear, so it is really walkable

interface Blocker {
  x: number;
  z: number;
  r: number;
}

/**
 * Picks spots for a card's set-pieces. Deterministic: the same card always gets the same plan,
 * so the tile-placement preview, the server and the client all agree.
 */
export function planTileFeatures(card: TileCardDefinition): TileFeaturePlan {
  const features: TileFeatureBlueprint[] = [];
  const extraObstacles: CardObstacleBlueprint[] = [];
  const C = TILE_FEATURE_CONFIG;

  const blockers: Blocker[] = [
    { x: 0, z: 0, r: CENTRE_KEEP_OUT },
    { x: -4.2, z: -4.2, r: 6.5 }, // centrepiece shifts here when the chest sits in the middle
    { x: card.chestOffset[0], z: card.chestOffset[1], r: 3.6 },
  ];
  for (const o of card.obstacles) blockers.push({ x: o.x, z: o.z, r: o.radius * o.scale + 0.4 });
  for (const [sx, sz] of card.spawnerSlots) blockers.push({ x: sx, z: sz, r: 4.2 });
  for (const res of card.resourceNodes) blockers.push({ x: res.x, z: res.z, r: 2.6 });
  if (card.shrineHazard) {
    blockers.push({ x: card.shrineHazard.x, z: card.shrineHazard.z, r: card.shrineHazard.radius + 1.0 });
  }
  if (card.authoredFeatures && card.authoredFeatures.length > 0) {
    for (const af of card.authoredFeatures) {
      blockers.push({ x: af.x, z: af.z, r: Math.max(af.radius, 2.2) });
      if (af.targetOffset) {
        blockers.push({ x: af.x + af.targetOffset[0], z: af.z + af.targetOffset[1], r: 2.2 });
      }
    }
  }

  const isFree = (x: number, z: number, r: number): boolean => {
    if (Math.abs(x) > PLAYABLE_HALF - r || Math.abs(z) > PLAYABLE_HALF - r) return false;
    for (const b of blockers) {
      if (Math.hypot(x - b.x, z - b.z) < b.r + r) return false;
    }
    return true;
  };

  // Walk the candidate rings starting from a per-card angle so tiles do not all look alike
  let cursor = (card.cardNumber * 7) % CANDIDATE_STEPS;
  const nextSpot = (r: number, solid: boolean): [number, number] | null => {
    for (const ring of CANDIDATE_RINGS) {
      for (let i = 0; i < CANDIDATE_STEPS; i++) {
        const step = (cursor + i * 5) % CANDIDATE_STEPS;
        const ang = (step / CANDIDATE_STEPS) * Math.PI * 2 + 0.2;
        const x = Number((Math.sin(ang) * ring).toFixed(2));
        const z = Number((Math.cos(ang) * ring).toFixed(2));
        // Solid things also keep a walking gap around themselves so they never seal a pocket
        // Soft zones (brush) may brush against neighbours; only their core must be clear
        if (isFree(x, z, solid ? r + 1.6 : r * 0.6)) {
          cursor = (step + 3) % CANDIDATE_STEPS;
          blockers.push({ x, z, r: solid ? r + 1.6 : r * 0.6 });
          return [x, z];
        }
      }
    }
    return null;
  };

  const addObstacle = (x: number, z: number, radius: number, kind: ObstacleData['kind']): number => {
    extraObstacles.push({ x, z, radius, kind, scale: 1 });
    return card.obstacles.length + extraObstacles.length - 1;
  };

  const placeCavernStalagmiteChoke = (): void => {
    const half = C.chokeGap / 2 + C.chokeStalagmiteRadius;
    const spireFree = C.chokeStalagmiteRadius + CHOKE_SPIRE_CLEARANCE;
    let chokePlaced = false;
    for (const ring of CANDIDATE_RINGS) {
      for (let i = 0; i < CHOKE_STEPS && !chokePlaced; i++) {
        const step = (cursor * CHOKE_STEP_SCALE + i * 5) % CHOKE_STEPS;
        const ang = (step / CHOKE_STEPS) * Math.PI * 2 + 0.2;
        const mx = Number((Math.sin(ang) * ring).toFixed(2));
        const mz = Number((Math.cos(ang) * ring).toFixed(2));
        const len = Math.hypot(mx, mz) || 1;
        const tx = -mz / len;
        const tz = mx / len;
        const ax = Number((mx + tx * half).toFixed(2));
        const az = Number((mz + tz * half).toFixed(2));
        const bx = Number((mx - tx * half).toFixed(2));
        const bz = Number((mz - tz * half).toFixed(2));
        if (
          isFree(mx, mz, CHOKE_GAP_CLEARANCE) &&
          isFree(ax, az, spireFree) &&
          isFree(bx, bz, spireFree)
        ) {
          addObstacle(ax, az, C.chokeStalagmiteRadius, 'stalagmite');
          addObstacle(bx, bz, C.chokeStalagmiteRadius, 'stalagmite');
          blockers.push({ x: ax, z: az, r: spireFree });
          blockers.push({ x: bx, z: bz, r: spireFree });
          blockers.push({ x: mx, z: mz, r: C.chokeGap / 2 });
          chokePlaced = true;
        }
      }
      if (chokePlaced) break;
    }
  };

  // Wave B / Wave C: card-bound authored Special Spots emit FIRST across all 48 cards,
  // bypassing legacy ring-scatter (retained only as a fallback for unauthored synthetic cards).
  if (card.authoredFeatures && card.authoredFeatures.length > 0) {
    for (const af of card.authoredFeatures) {
      features.push({
        kind: af.kind,
        x: af.x,
        z: af.z,
        radius: af.radius,
        obstacleIndex: null,
        ...(af.facing !== undefined ? { facing: af.facing } : {}),
        ...(af.variantTag !== undefined ? { variantTag: af.variantTag } : {}),
        ...(af.linkedWallId !== undefined ? { linkedWallId: af.linkedWallId } : {}),
        ...(af.targetOffset !== undefined
          ? { targetOffset: [af.targetOffset[0], af.targetOffset[1]] as [number, number] }
          : {}),
        ...(af.cycleSec !== undefined ? { cycleSec: af.cycleSec } : {}),
        ...(af.label !== undefined ? { label: af.label } : {}),
        ...(af.hp !== undefined ? { hp: af.hp } : {}),
      });
    }

    // Still auto-wire explicit interactive obstacles placed in the card's own layout
    let cardBraziers = 0;
    card.obstacles.forEach((o, idx) => {
      if (o.kind === 'brazier') {
        cardBraziers += 1;
        features.push({ kind: 'tippable_brazier', x: o.x, z: o.z, radius: C.brazierPuddleRadius, obstacleIndex: idx });
      } else if (o.kind === 'market_stall') {
        features.push({ kind: 'breakable_stall', x: o.x, z: o.z, radius: C.stallHitRadius, obstacleIndex: idx });
      } else if (o.kind === 'statue') {
        features.push({ kind: 'toppling_statue', x: o.x, z: o.z, radius: C.statueHitRadius, obstacleIndex: idx });
      } else if (o.kind === 'colonnade') {
        features.push({ kind: 'colonnade', x: o.x, z: o.z, radius: C.colonnadeRadius, obstacleIndex: idx });
      } else if (o.kind === 'slag_crucible') {
        features.push({ kind: 'slag_crucible', x: o.x, z: o.z, radius: C.slagCrucibleRadius, obstacleIndex: idx });
      } else if (o.kind === 'steam_vent') {
        features.push({ kind: 'steam_vent', x: o.x, z: o.z, radius: C.steamVentRadius, obstacleIndex: idx });
      } else if (o.kind === 'signal_beacon') {
        features.push({ kind: 'signal_beacon', x: o.x, z: o.z, radius: C.signalBeaconRadius, obstacleIndex: idx });
      } else if (o.kind === 'tidal_sluice') {
        features.push({ kind: 'tidal_sluice', x: o.x, z: o.z, radius: C.tidalSluiceRadius, obstacleIndex: idx });
      }
    });

    // Preserve core biome interactive staples (market alchemy/quenching vat & cavern choke/brazier)
    // while respecting all authoredFeatures & target landings as strict blockers.
    if (card.biome === 'ruined_market') {
      const spot = nextSpot(1.2, true);
      if (spot) {
        const idx = addObstacle(spot[0], spot[1], 1.2, 'alchemy_vat');
        features.push({ kind: 'alchemy_vat', x: spot[0], z: spot[1], radius: C.vatPuddleRadius, obstacleIndex: idx });
      }
    } else if (card.biome === 'mossy_cavern') {
      if (cardBraziers === 0) {
        const spot = nextSpot(1.05, true);
        if (spot) {
          const idx = addObstacle(spot[0], spot[1], 1.05, 'brazier');
          features.push({
            kind: 'tippable_brazier',
            x: spot[0],
            z: spot[1],
            radius: C.brazierPuddleRadius,
            obstacleIndex: idx,
          });
        }
      }
      placeCavernStalagmiteChoke();
    }

    // Deck-exclusive topology mutation features (PRO-14 / WLD-2): emitted after authoredFeatures
    // so card-bound Special Spots always preserve index order while linking deck-mutated walls/zones.
    const mutationFeatures = buildDeckTopologyMutationFeatures(card, addObstacle, isFree);
    for (const mf of mutationFeatures) {
      features.push(mf);
    }

    return { features, extraObstacles };
  }

  // Every brazier or explicit deck-aware obstacle a card already has gets wired automatically
  let cardBraziers = 0;
  let hasSlagCrucible = false;
  let hasSteamVent = false;
  let hasSignalBeacon = false;
  let hasTidalSluice = false;
  let hasColonnade = false;

  card.obstacles.forEach((o, idx) => {
    if (o.kind === 'brazier') {
      cardBraziers += 1;
      features.push({ kind: 'tippable_brazier', x: o.x, z: o.z, radius: C.brazierPuddleRadius, obstacleIndex: idx });
    } else if (o.kind === 'colonnade') {
      hasColonnade = true;
      features.push({ kind: 'colonnade', x: o.x, z: o.z, radius: C.colonnadeRadius, obstacleIndex: idx });
    } else if (o.kind === 'slag_crucible') {
      hasSlagCrucible = true;
      features.push({ kind: 'slag_crucible', x: o.x, z: o.z, radius: C.slagCrucibleRadius, obstacleIndex: idx });
    } else if (o.kind === 'steam_vent') {
      hasSteamVent = true;
      features.push({ kind: 'steam_vent', x: o.x, z: o.z, radius: C.steamVentRadius, obstacleIndex: idx });
    } else if (o.kind === 'signal_beacon') {
      hasSignalBeacon = true;
      features.push({ kind: 'signal_beacon', x: o.x, z: o.z, radius: C.signalBeaconRadius, obstacleIndex: idx });
    } else if (o.kind === 'tidal_sluice') {
      hasTidalSluice = true;
      features.push({ kind: 'tidal_sluice', x: o.x, z: o.z, radius: C.tidalSluiceRadius, obstacleIndex: idx });
    }
  });

  const biome: PlayableBiome = card.biome;
  if (biome === 'whispering_forest') {
    for (let i = 0; i < 2; i++) {
      const spot = nextSpot(C.brushRadius, false);
      if (spot) {
        features.push({ kind: 'glowcap_brush', x: spot[0], z: spot[1], radius: C.brushRadius, obstacleIndex: null });
      }
    }
    const log = nextSpot(C.deadfallLogRadius, true);
    if (log) addObstacle(log[0], log[1], C.deadfallLogRadius, 'deadfall_log');
  } else if (biome === 'mossy_cavern') {
    // A cavern always has a brazier to tip: add one if the card brought none
    if (cardBraziers === 0) {
      const spot = nextSpot(1.05, true);
      if (spot) {
        const idx = addObstacle(spot[0], spot[1], 1.05, 'brazier');
        features.push({
          kind: 'tippable_brazier',
          x: spot[0],
          z: spot[1],
          radius: C.brazierPuddleRadius,
          obstacleIndex: idx,
        });
      }
    }
    // Stalagmite choke: two spires either side of a spot, leaving a narrow walkable gap.
    // Each spire only needs room for itself, and the middle of the gap must be clear.
    const half = C.chokeGap / 2 + C.chokeStalagmiteRadius;
    const spireFree = C.chokeStalagmiteRadius + CHOKE_SPIRE_CLEARANCE;
    let chokePlaced = false;
    for (const ring of CANDIDATE_RINGS) {
      for (let i = 0; i < CHOKE_STEPS && !chokePlaced; i++) {
        const step = (cursor * CHOKE_STEP_SCALE + i * 5) % CHOKE_STEPS;
        const ang = (step / CHOKE_STEPS) * Math.PI * 2 + 0.2;
        const mx = Number((Math.sin(ang) * ring).toFixed(2));
        const mz = Number((Math.cos(ang) * ring).toFixed(2));
        // Line the pair up across the path from the tile centre, so the gap points inward
        const len = Math.hypot(mx, mz) || 1;
        const tx = -mz / len;
        const tz = mx / len;
        const ax = Number((mx + tx * half).toFixed(2));
        const az = Number((mz + tz * half).toFixed(2));
        const bx = Number((mx - tx * half).toFixed(2));
        const bz = Number((mz - tz * half).toFixed(2));
        if (
          isFree(mx, mz, CHOKE_GAP_CLEARANCE) &&
          isFree(ax, az, spireFree) &&
          isFree(bx, bz, spireFree)
        ) {
          addObstacle(ax, az, C.chokeStalagmiteRadius, 'stalagmite');
          addObstacle(bx, bz, C.chokeStalagmiteRadius, 'stalagmite');
          blockers.push({ x: ax, z: az, r: spireFree });
          blockers.push({ x: bx, z: bz, r: spireFree });
          blockers.push({ x: mx, z: mz, r: C.chokeGap / 2 });
          chokePlaced = true;
        }
      }
      if (chokePlaced) break;
    }
  } else if (biome === 'ruined_market') {
    card.obstacles.forEach((o, idx) => {
      if (o.kind === 'market_stall') {
        features.push({ kind: 'breakable_stall', x: o.x, z: o.z, radius: C.stallHitRadius, obstacleIndex: idx });
      }
    });
    const spot = nextSpot(1.2, true);
    if (spot) {
      const idx = addObstacle(spot[0], spot[1], 1.2, 'alchemy_vat');
      features.push({ kind: 'alchemy_vat', x: spot[0], z: spot[1], radius: C.vatPuddleRadius, obstacleIndex: idx });
    }
  } else if (biome === 'sunken_courtyard') {
    let idx = card.obstacles.findIndex((o) => o.kind === 'statue');
    let sx = 0;
    let sz = 0;
    if (idx >= 0) {
      sx = card.obstacles[idx].x;
      sz = card.obstacles[idx].z;
    } else {
      const spot = nextSpot(1.65, true);
      if (spot) {
        sx = spot[0];
        sz = spot[1];
        idx = addObstacle(sx, sz, 1.65, 'statue');
      }
    }
    if (idx >= 0) {
      features.push({ kind: 'toppling_statue', x: sx, z: sz, radius: C.statueHitRadius, obstacleIndex: idx });
    }
  }

  // Deck-aware signature set-pieces (Wave 5): preserve Emerald Weald baseline while enriching
  // Ironpeak Delve, Frostpeak Spire, and Sunken Empire with bespoke interactive props.
  if (card.deckId === 'ironpeak_delve') {
    if ((biome === 'mossy_cavern' || biome === 'sunken_courtyard') && !hasSlagCrucible) {
      const spot = nextSpot(C.slagCrucibleObstacleRadius, true);
      if (spot) {
        const idx = addObstacle(spot[0], spot[1], C.slagCrucibleObstacleRadius, 'slag_crucible');
        features.push({
          kind: 'slag_crucible',
          x: spot[0],
          z: spot[1],
          radius: C.slagCrucibleRadius,
          obstacleIndex: idx,
        });
      }
    } else if ((biome === 'ruined_market' || biome === 'whispering_forest') && !hasSteamVent) {
      const spot = nextSpot(C.steamVentObstacleRadius, true);
      if (spot) {
        const idx = addObstacle(spot[0], spot[1], C.steamVentObstacleRadius, 'steam_vent');
        features.push({
          kind: 'steam_vent',
          x: spot[0],
          z: spot[1],
          radius: C.steamVentRadius,
          obstacleIndex: idx,
        });
      }
    }
  } else if (card.deckId === 'frostpeak_spire') {
    if (biome === 'whispering_forest' || biome === 'ruined_market' || biome === 'sunken_courtyard') {
      const spot = nextSpot(C.iceSheetRadius, false);
      if (spot) {
        features.push({
          kind: 'ice_sheet',
          x: spot[0],
          z: spot[1],
          radius: C.iceSheetRadius,
          obstacleIndex: null,
        });
      }
    }
    if ((biome === 'mossy_cavern' || biome === 'sunken_courtyard') && !hasSignalBeacon) {
      const spot = nextSpot(C.signalBeaconObstacleRadius, true);
      if (spot) {
        const idx = addObstacle(spot[0], spot[1], C.signalBeaconObstacleRadius, 'signal_beacon');
        features.push({
          kind: 'signal_beacon',
          x: spot[0],
          z: spot[1],
          radius: C.signalBeaconRadius,
          obstacleIndex: idx,
        });
      }
    }
  } else if (card.deckId === 'sunken_empire') {
    if (biome === 'sunken_courtyard' && !hasColonnade) {
      const spot = nextSpot(C.colonnadeRadius, true);
      if (spot) {
        const idx = addObstacle(spot[0], spot[1], C.colonnadeRadius, 'colonnade');
        features.push({
          kind: 'colonnade',
          x: spot[0],
          z: spot[1],
          radius: C.colonnadeRadius,
          obstacleIndex: idx,
        });
      }
    } else if ((biome === 'mossy_cavern' || biome === 'ruined_market') && !hasTidalSluice) {
      const spot = nextSpot(C.tidalSluiceObstacleRadius, true);
      if (spot) {
        const idx = addObstacle(spot[0], spot[1], C.tidalSluiceObstacleRadius, 'tidal_sluice');
        features.push({
          kind: 'tidal_sluice',
          x: spot[0],
          z: spot[1],
          radius: C.tidalSluiceRadius,
          obstacleIndex: idx,
        });
      }
    }
  }

  return { features, extraObstacles };
}

/**
 * Emits deck-exclusive gameplay features paired with `applyDeckTopologyMutations` in `shared/tileTopology.ts`:
 * - `ironpeak_delve`: 180 HP `destructible_barricade` triggers linked to the 3 workhorse `breach_plug` walls.
 * - `frostpeak_spire`: `ice_sheet` slide lanes + `terrain_gizmo` alpine gondola zips across crevasses.
 * - `sunken_empire`: 160 HP breakable `colonnade` sightlines linked to Sunken colonnade walls.
 * - `emerald_weald`: dense `glowcap_brush` FoW hedge-maze concealment pockets.
 */
function buildDeckTopologyMutationFeatures(
  card: TileCardDefinition,
  addObstacle: (x: number, z: number, radius: number, kind: ObstacleData['kind']) => number,
  isFree: (x: number, z: number, r: number) => boolean
): TileFeatureBlueprint[] {
  const deckId = card.deckId ?? resolveDeckIdFromCardId(card.archetypeId || card.id);
  if (!deckId) return [];
  const templateId = resolveCardTopologyId(card);
  const compiled = compileTileTopology(
    templateId,
    0,
    card.baseExits,
    resolveCardAceVariant(card),
    deckId
  );
  const C = TILE_FEATURE_CONFIG;
  const out: TileFeatureBlueprint[] = [];

  const isSpotClearOfCardAndTopo = (x: number, z: number, r: number, requireFullIsFree: boolean): boolean => {
    const maxCoord = TILE_HALF - 3.0 - r;
    if (Math.abs(x) > maxCoord || Math.abs(z) > maxCoord) return false;
    if (isLocalPointBlockedByTopology(compiled, x, z, Math.max(1.02, r), TOPOLOGY_MASK.MOVE)) {
      return false;
    }
    if (requireFullIsFree && !isFree(x, z, r)) return false;
    for (const o of card.obstacles) {
      if (Math.hypot(x - o.x, z - o.z) < r + o.radius * o.scale + 0.35) return false;
    }
    for (const [sx, sz] of card.spawnerSlots) {
      if (Math.hypot(x - sx, z - sz) < r + 1.4) return false;
    }
    if (Math.hypot(x - card.chestOffset[0], z - card.chestOffset[1]) < r + 1.4) return false;
    return true;
  };

  const findNearestClearSpot = (
    desiredX: number,
    desiredZ: number,
    r: number,
    requireFullIsFree = false
  ): [number, number] | null => {
    if (isSpotClearOfCardAndTopo(desiredX, desiredZ, r, requireFullIsFree)) {
      return [desiredX, desiredZ];
    }
    const angles = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, (3 * Math.PI) / 4, -(3 * Math.PI) / 4, Math.PI];
    for (let dist = 1.5; dist <= 12.0; dist += 1.5) {
      for (const ang of angles) {
        const cx = Number((desiredX + Math.sin(ang) * dist).toFixed(2));
        const cz = Number((desiredZ + Math.cos(ang) * dist).toFixed(2));
        if (isSpotClearOfCardAndTopo(cx, cz, r, requireFullIsFree)) {
          return [cx, cz];
        }
      }
    }
    return null;
  };

  if (deckId === 'ironpeak_delve') {
    if (templateId === 'twin_causeway') {
      const spot = findNearestClearSpot(18.0, -19.0, 1.1);
      if (spot) {
        out.push({
          kind: 'destructible_barricade',
          x: spot[0],
          z: spot[1],
          radius: C.barricadeHitRadius,
          obstacleIndex: null,
          hp: C.barricadeHp,
          variantTag: 'ironpeak_breach_plug',
          linkedWallId: 'ironpeak_breach_causeway',
          label: 'Slag Breach Wall',
        });
      }
    } else if (templateId === 'split_hedge') {
      const spot = findNearestClearSpot(-10.0, 8.5, 1.1);
      if (spot) {
        out.push({
          kind: 'destructible_barricade',
          x: spot[0],
          z: spot[1],
          radius: C.barricadeHitRadius,
          obstacleIndex: null,
          hp: C.barricadeHp,
          variantTag: 'ironpeak_breach_plug',
          linkedWallId: 'ironpeak_breach_split',
          label: 'Haulage Breach Wall',
        });
      }
    } else if (templateId === 'stanchion_arcade') {
      const spot = findNearestClearSpot(16.5, -9.5, 1.1);
      if (spot) {
        out.push({
          kind: 'destructible_barricade',
          x: spot[0],
          z: spot[1],
          radius: C.barricadeHitRadius,
          obstacleIndex: null,
          hp: C.barricadeHp,
          variantTag: 'ironpeak_breach_plug',
          linkedWallId: 'ironpeak_breach_arcade',
          label: 'Assay Breach Wall',
        });
      }
    }
  } else if (deckId === 'frostpeak_spire') {
    if (templateId === 'twin_causeway') {
      const iceSpot = findNearestClearSpot(-9.5, 0.0, 1.1);
      if (iceSpot) {
        out.push({
          kind: 'ice_sheet',
          x: iceSpot[0],
          z: iceSpot[1],
          radius: C.iceSheetRadius,
          obstacleIndex: null,
          variantTag: 'glacial_slide_lane',
          label: 'Glacial Slide Lane',
        });
      }
      const launchSpot = findNearestClearSpot(0.0, 20.5, 1.1);
      const landSpot = findNearestClearSpot(0.0, 3.0, 1.1);
      if (launchSpot && landSpot) {
        out.push({
          kind: 'terrain_gizmo',
          x: launchSpot[0],
          z: launchSpot[1],
          radius: C.terrainGizmoRadius,
          obstacleIndex: null,
          facing: Math.PI,
          variantTag: 'alpine_gondola_zip',
          targetOffset: [
            Number((landSpot[0] - launchSpot[0]).toFixed(2)),
            Number((landSpot[1] - launchSpot[1]).toFixed(2)),
          ],
          label: 'Alpine Gondola Zip',
        });
      }
    } else if (templateId === 'promenade_cloister') {
      const launchSpot = findNearestClearSpot(17.5, 0.0, 1.1);
      const landSpot = findNearestClearSpot(4.0, 0.0, 1.1);
      if (launchSpot && landSpot) {
        out.push({
          kind: 'terrain_gizmo',
          x: launchSpot[0],
          z: launchSpot[1],
          radius: C.terrainGizmoRadius,
          obstacleIndex: null,
          facing: -Math.PI / 2,
          variantTag: 'alpine_gondola_zip',
          targetOffset: [
            Number((landSpot[0] - launchSpot[0]).toFixed(2)),
            Number((landSpot[1] - launchSpot[1]).toFixed(2)),
          ],
          label: 'Crevasse Gondola Zip',
        });
      }
    } else if (templateId === 'hourglass_choke' || templateId === 'switchback_pit') {
      const iceSpot = findNearestClearSpot(0.0, -8.5, 1.1);
      if (iceSpot) {
        out.push({
          kind: 'ice_sheet',
          x: iceSpot[0],
          z: iceSpot[1],
          radius: C.iceSheetRadius,
          obstacleIndex: null,
          variantTag: 'glacial_slide_lane',
          label: 'Glacial Slide Lane',
        });
      }
    }
  } else if (deckId === 'sunken_empire') {
    const colonnadeSpecs: Partial<Record<string, { x: number; z: number; linkedWallId: string; label: string }>> = {
      promenade_cloister: { x: 6.5, z: 0.0, linkedWallId: 'sunken_colonnade_cloister', label: 'Sunken Sightline Colonnade' },
      twin_causeway: { x: 17.0, z: -7.5, linkedWallId: 'sunken_colonnade_causeway', label: 'Cistern Sightline Colonnade' },
      stanchion_arcade: { x: -17.0, z: 5.5, linkedWallId: 'sunken_colonnade_arcade', label: 'Bazaar Sightline Colonnade' },
      split_hedge: { x: -10.0, z: 9.0, linkedWallId: 'sunken_colonnade_split', label: 'Basilica Sightline Colonnade' },
    };
    const spec = colonnadeSpecs[templateId];
    if (spec) {
      const spot = findNearestClearSpot(spec.x, spec.z, C.colonnadeRadius, true);
      if (spot) {
        const obsIdx = addObstacle(spot[0], spot[1], C.colonnadeRadius, 'colonnade');
        out.push({
          kind: 'colonnade',
          x: spot[0],
          z: spot[1],
          radius: C.colonnadeRadius,
          obstacleIndex: obsIdx,
          hp: 160,
          variantTag: 'sunken_breakable_colonnade',
          linkedWallId: spec.linkedWallId,
          label: spec.label,
        });
      }
    }
  } else if (deckId === 'emerald_weald') {
    if (
      templateId === 'split_hedge' ||
      templateId === 'twin_causeway' ||
      templateId === 'stanchion_arcade' ||
      templateId === 'promenade_cloister' ||
      templateId === 'roundabout_hub' ||
      templateId === 'switchback_pit'
    ) {
      const spotA = findNearestClearSpot(-13.5, -13.5, 1.2);
      if (spotA) {
        out.push({
          kind: 'glowcap_brush',
          x: spotA[0],
          z: spotA[1],
          radius: C.brushRadius,
          obstacleIndex: null,
          variantTag: 'weald_hedge_maze_brush_a',
          label: 'Weald Hedge-Maze Brush',
        });
      }
      const spotB = findNearestClearSpot(13.5, 13.5, 1.2);
      if (spotB) {
        out.push({
          kind: 'glowcap_brush',
          x: spotB[0],
          z: spotB[1],
          radius: C.brushRadius,
          obstacleIndex: null,
          variantTag: 'weald_hedge_maze_brush_b',
          label: 'Weald Hedge-Maze Brush',
        });
      }
    }
  }

  return out;
}

/** Plain-English one-liner per set-piece, for tooltips and the tile-draft card. */
export const TILE_FEATURE_LABELS: Record<TileFeatureKind, string> = {
  glowcap_brush: 'Glowcap Brush: stand in it to hide. Attacking, or a rival within 4 paces, gives you away.',
  tippable_brazier: 'Tippable Brazier: hit it to spill a burning puddle for 4 seconds.',
  alchemy_vat: 'Alchemy Vat: hit it to spill a slowing puddle for 4 seconds.',
  breakable_stall: 'Market Stall: smash it for a little gold and a clearer line of fire.',
  toppling_statue: 'Pompous Statue: hit it to topple it into a wall for 10 seconds.',
  colonnade: 'Marble Colonnade: solid hard cover that blocks enemy bolts and sightlines.',
  slag_crucible: 'Slag Crucible: strike it to spill molten slag across the forge floor.',
  steam_vent: 'Steam Vent: erupts in a scalding mist cloud that obscures and pushes foes.',
  ice_sheet: 'Glacial Ice Sheet: slick footing that accelerates dashes while chilling foes.',
  signal_beacon: 'Signal Beacon: ignite it to clear nearby fog and ward off the chill.',
  tidal_sluice: 'Tidal Sluice: smash the gate to loose a sweeping brine wave down the lane.',
  choke_switch: 'Choke Switch: strike or interact to slam a linked gate or shift a hazard lane.',
  rhythmic_hazard: 'Boiler Hazard: whistles with a clear telegraph before erupting across the lane.',
  terrain_gizmo: 'Terrain Gizmo: step on or trigger to launch across chasms or vault walls to a safe apron.',
  scout_bell: 'Scout Bell: ring it to send a revealing chime across nearby fog and stealth brush.',
  bargain_kiosk: 'Bargain Kiosk: tap for a brisk field buff paired with a conspicuous caveat.',
  destructible_barricade: 'Flank Barricade: smash through the barricade plug to punch open a new ambush lane.',
  directional_vane: 'Directional Vane: strike the signpost to reverse the rotary slipstream flow.',
};

// ---- Tile centrepieces ----------------------------------------------------------------------
/** The big landmark each card tile is recognised by. Solid: heroes and shots go around it. */
export type CentrepieceKind =
  | 'hollow_oak'
  | 'sarcophagus'
  | 'toll_booth'
  | 'grand_statue'
  | 'moonwell'
  | 'iron_barrow'
  | 'rift_crown'
  | 'obsidian_cooling_spire'
  | 'magma_siphon_forge'
  | 'deep_shaft_lift'
  | 'runic_ward_pillar'
  | 'hearthfire_beacon'
  | 'dragonslayer_ballista'
  | 'gale_rider_shrine'
  | 'frost_ward_monolith'
  | 'gilt_exchequer'
  | 'harbor_breakwater'
  | 'lighthouse_of_the_lost'
  | 'seawall_obelisk';

/**
 * Solid radius of each centrepiece. Kept at or under 2.6 so a hero can still stand close
 * enough to the tile's middle to claim a Crown Reliquary (which needs to be within 3.8).
 */
export const CENTREPIECE_RADIUS: Record<CentrepieceKind, number> = {
  hollow_oak: 1.9,
  sarcophagus: 2.3,
  toll_booth: 2.2,
  grand_statue: 2.6,
  moonwell: 2.6,
  iron_barrow: 2.6,
  rift_crown: 2.6,
  obsidian_cooling_spire: 2.5,
  magma_siphon_forge: 2.6,
  deep_shaft_lift: 2.4,
  runic_ward_pillar: 2.4,
  hearthfire_beacon: 2.5,
  dragonslayer_ballista: 2.6,
  gale_rider_shrine: 2.4,
  frost_ward_monolith: 2.4,
  gilt_exchequer: 2.5,
  harbor_breakwater: 2.6,
  lighthouse_of_the_lost: 2.5,
  seawall_obelisk: 2.4,
};

const ACE_CARD_ID_TO_CENTREPIECE: Record<string, CentrepieceKind> = {
  // Emerald Weald Aces
  emerald_weald_09: 'rift_crown',
  emerald_weald_10: 'moonwell',
  emerald_weald_11: 'grand_statue',
  emerald_weald_12: 'iron_barrow',
  // Ironpeak Delve Aces
  ironpeak_delve_09: 'obsidian_cooling_spire',
  ironpeak_delve_10: 'magma_siphon_forge',
  ironpeak_delve_11: 'deep_shaft_lift',
  ironpeak_delve_12: 'runic_ward_pillar',
  // Frostpeak Spire Aces
  frostpeak_spire_09: 'hearthfire_beacon',
  frostpeak_spire_10: 'dragonslayer_ballista',
  frostpeak_spire_11: 'gale_rider_shrine',
  frostpeak_spire_12: 'frost_ward_monolith',
  // Sunken Empire Aces
  sunken_empire_09: 'gilt_exchequer',
  sunken_empire_10: 'harbor_breakwater',
  sunken_empire_11: 'lighthouse_of_the_lost',
  sunken_empire_12: 'seawall_obelisk',
};

const ACE_NAME_TO_CENTREPIECE: ReadonlyArray<readonly [string, CentrepieceKind]> = [
  // Ironpeak Delve Aces
  ['Obsidian Cooling Spire', 'obsidian_cooling_spire'],
  ['Magma-Siphon Forge', 'magma_siphon_forge'],
  ['Deep-Shaft Lift', 'deep_shaft_lift'],
  ['Runic Ward-Pillar', 'runic_ward_pillar'],
  // Frostpeak Spire Aces
  ['Hearthfire Beacon', 'hearthfire_beacon'],
  ['Dragonslayer Ballista', 'dragonslayer_ballista'],
  ['Gale-Rider Shrine', 'gale_rider_shrine'],
  ['Frost-Ward Monolith', 'frost_ward_monolith'],
  // Sunken Empire Aces
  ['Gilt Exchequer', 'gilt_exchequer'],
  ['Harbor Breakwater', 'harbor_breakwater'],
  ['Lighthouse of the Lost', 'lighthouse_of_the_lost'],
  ['Seawall Obelisk', 'seawall_obelisk'],
  // Emerald Weald / Legacy Landmarks
  ['Moonwell', 'moonwell'],
  ['Abyssal Wardstone', 'moonwell'],
  ["Lantern-Keepers' Wardstone", 'moonwell'],
  ['Barrow of Iron Kings', 'iron_barrow'],
  ['War-Forge Crucible', 'iron_barrow'],
  ['Guild-Bonded Field Anvil', 'iron_barrow'],
  ['Rift of the First Crown', 'rift_crown'],
  ['Boss-Bane Obelisk', 'rift_crown'],
  ["Grommak's Disputed Boundary Obelisk", 'rift_crown'],
  ['Slipstream Conduit', 'grand_statue'],
  ['The Express Post-Chute', 'grand_statue'],
];

/**
 * Generic fallback centrepiece spots (tile-local), tried after template-specific focal anchors
 * or when no `CompiledTileTopology` is present. Never sits dead centre (`0, 0`) so lanes and
 * the Crown Reliquary stay walkable.
 */
export const CENTREPIECE_SPOTS: ReadonlyArray<readonly [number, number]> = [
  [5.2, -4.8],
  [-5.2, 4.8],
  [4.8, 5.2],
  [-4.8, -5.2],
  [7.2, -6.4],
  [-7.2, 6.4],
  [7.2, 6.4],
  [-7.2, -6.4],
  [0, -6.5],
  [0, 6.5],
  [6.5, 0],
  [-6.5, 0],
  [9.5, -5.5],
  [-9.5, 5.5],
  [9.5, 5.5],
  [-9.5, -5.5],
];

/**
 * Unrotated template-tailored focal anchor lists for each of the 9 micro-topology templates.
 * Ordered from the architecturally ideal focal point outward so each tile archetype frames
 * its landmark centrepiece harmoniously against its walls, sightlines, and chasms rather than
 * uniformly stamping NW `[-4.2, -4.2]`.
 */
export const TEMPLATE_FOCAL_ANCHORS: Readonly<
  Record<TopologyTemplateId, ReadonlyArray<readonly [number, number]>>
> = {
  // Sunlit NE plaza opposite the NW briar hedge spine
  split_hedge: [
    [6.0, -5.5],
    [-6.0, 5.5],
    [6.2, 4.8],
    [0.0, 5.8],
    [9.5, -6.0],
  ],
  // Northern causeway overlook above the twin spans & southern chasm basin
  twin_causeway: [
    [0.0, -5.8],
    [5.8, -4.5],
    [-5.8, -4.5],
    [6.5, 4.8],
    [-6.5, 4.8],
  ],
  // SW bazaar alcove flanking the parallel merchant stanchion aisles
  stanchion_arcade: [
    [-5.0, 4.8],
    [5.0, -4.8],
    [-5.0, -4.8],
    [5.0, 4.8],
    [-12.5, -5.0],
  ],
  // Eastern nave gallery facing the triple-arched western cloister colonnade
  promenade_cloister: [
    [6.2, 0.0],
    [5.8, 5.5],
    [5.8, -5.5],
    [-5.8, -5.5],
    [-5.8, 5.5],
  ],
  // SE rotary shoulder inside the clockwise slipstream ring
  roundabout_hub: [
    [4.8, 4.8],
    [-4.8, 4.8],
    [4.8, -4.8],
    [-4.8, -4.8],
    [0.0, 5.6],
  ],
  // NW bridgehead bastion overlooking the central 5u hourglass choke
  hourglass_choke: [
    [-5.5, -10.5],
    [5.5, -10.5],
    [-5.5, 10.5],
    [5.5, 10.5],
    [-10.5, 10.5],
  ],
  // Treasury dais inside the vaulted northern rotunda
  horseshoe_vault: [
    [0.0, -4.5],
    [5.8, -5.0],
    [-5.8, -5.0],
    [5.5, 4.5],
    [-5.5, 4.5],
  ],
  // NW proving-pit overlook framing the staggered S-curve baffles
  switchback_pit: [
    [-5.8, -4.5],
    [5.8, -4.5],
    [5.5, 6.0],
    [-5.5, 6.0],
    [0.0, 6.2],
  ],
  // Fallback for Ace Sanctum when variant is omitted
  ace_sanctum: [
    [5.6, -5.6],
    [-5.6, 5.6],
    [5.6, 5.6],
    [-5.6, -5.6],
  ],
};

/** Unrotated focal anchors specialized for each of the 4 Ace Sanctum sub-variants. */
export const ACE_VARIANT_FOCAL_ANCHORS: Readonly<
  Record<AceSanctumVariant, ReadonlyArray<readonly [number, number]>>
> = {
  // Fortified southern trade-yard between the stanchion wings
  forward_shop: [
    [0.0, 6.2],
    [5.5, 5.5],
    [-5.5, 5.5],
    [5.6, -5.2],
    [-5.6, -5.2],
  ],
  // NE bastion counterbalancing the NW/SE parapets and NE/SW chasm pits
  siege_terrace: [
    [5.6, -5.6],
    [-5.6, 5.6],
    [6.2, 5.6],
    [-6.2, -5.6],
    [0.0, -6.2],
  ],
  // SE terminal island flanking the central launch pad inside the slipstream ring
  express_runway: [
    [5.0, 5.0],
    [-5.0, -5.0],
    [5.0, -5.0],
    [-5.0, 5.0],
    [5.8, 0.0],
  ],
  // NW chapel nave framed by the western sanctuary walls & dual arches
  dual_arch_sanctum: [
    [-5.6, -5.2],
    [-5.6, 5.2],
    [5.6, -5.2],
    [5.6, 5.2],
    [0.0, -6.2],
  ],
};

/** Returns the unrotated focal anchor candidates tailored to `(templateId, aceVariant)`. */
export function getTemplateFocalAnchors(
  templateId: TopologyTemplateId,
  aceVariant?: AceSanctumVariant
): ReadonlyArray<readonly [number, number]> {
  if (templateId === 'ace_sanctum' && aceVariant) {
    return ACE_VARIANT_FOCAL_ANCHORS[aceVariant];
  }
  return TEMPLATE_FOCAL_ANCHORS[templateId];
}

/** Free walking room a centrepiece keeps from other solid things. */
export const CENTREPIECE_WALK_GAP = 1.5;

export function centrepieceKindFor(
  biome: PlayableBiome | string,
  tileName: string,
  cardId?: string,
  explicitKind?: string
): CentrepieceKind {
  if (explicitKind && Object.prototype.hasOwnProperty.call(CENTREPIECE_RADIUS, explicitKind)) {
    return explicitKind as CentrepieceKind;
  }
  if (cardId) {
    const baseId = cardId.replace(/_[a-d]$/, '');
    const byId = ACE_CARD_ID_TO_CENTREPIECE[baseId];
    if (byId) return byId;
  }
  for (const [needle, kind] of ACE_NAME_TO_CENTREPIECE) {
    if (tileName.includes(needle)) return kind;
  }
  if (biome === 'whispering_forest') return 'hollow_oak';
  if (biome === 'mossy_cavern') return 'sarcophagus';
  if (biome === 'sunken_courtyard') return 'grand_statue';
  return 'toll_booth';
}

function isFocalCandidateValid(
  rx: number,
  rz: number,
  radius: number,
  blockers: ReadonlyArray<{ x: number; z: number; r: number }>,
  compiledTopology?: CompiledTileTopology | null
): boolean {
  // Never sit dead centre (lanes cross at 0,0 and Crown Reliquary needs walking room)
  if (Math.hypot(rx, rz) <= radius + 0.75) return false;
  // Stay strictly inside the perimeter seam-safe interior band
  if (
    Math.abs(rx) + radius >= TOPOLOGY_SEAM_SAFE_LIMIT ||
    Math.abs(rz) + radius >= TOPOLOGY_SEAM_SAFE_LIMIT
  ) {
    return false;
  }
  // Check circular blockers (obstacles, chest, banner, spawners, pickups, shrine)
  for (const b of blockers) {
    if (Math.hypot(rx - b.x, rz - b.z) < radius + b.r) {
      return false;
    }
  }
  // Validate against compiledTopology standing walls and recessed chasm_pit zones
  if (compiledTopology) {
    if (
      isLocalPointBlockedByTopology(
        compiledTopology,
        rx,
        rz,
        radius + 0.65,
        TOPOLOGY_MASK.MOVE
      )
    ) {
      return false;
    }
    for (const z of compiledTopology.zones) {
      if (z.kind === 'chasm_pit' && isPointInTopologyZone(z, rx, rz)) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Picks the centrepiece's focal spot on a finished tile.
 *
 * When `compiledTopology` is provided, tries the template's tailored focal anchors first
 * (rotated by `compiledTopology.rotation`), validating every candidate against `blockers`
 * as well as `compiledTopology` walls, `chasm_pit` voids, and seam-safety bounds.
 * Returns null only when no candidate fits.
 */
export function pickCentrepieceSpot(
  radius: number,
  blockers: ReadonlyArray<{ x: number; z: number; r: number }>,
  compiledTopology?: CompiledTileTopology | null
): readonly [number, number] | null {
  if (compiledTopology) {
    const rot = compiledTopology.rotation;
    const primary = getTemplateFocalAnchors(
      compiledTopology.templateId,
      compiledTopology.aceVariant
    );
    for (const [ux, uz] of primary) {
      const [rx, rz] = rotateLocalPoint(ux, uz, rot);
      if (isFocalCandidateValid(rx, rz, radius, blockers, compiledTopology)) {
        return [rx, rz];
      }
    }
    for (const [ux, uz] of CENTREPIECE_SPOTS) {
      const [rx, rz] = rotateLocalPoint(ux, uz, rot);
      if (isFocalCandidateValid(rx, rz, radius, blockers, compiledTopology)) {
        return [rx, rz];
      }
    }
    return null;
  }

  for (const spot of CENTREPIECE_SPOTS) {
    if (isFocalCandidateValid(spot[0], spot[1], radius, blockers)) {
      return spot;
    }
  }
  return null;
}
