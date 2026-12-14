import * as THREE from 'three';
import {
  type CardinalDir,
  type DeckThemeId,
  type OpenExitSlot,
  type PlayableBiome,
  type PokerCardRole,
  TILE_WORLD_SIZE,
  type TileCardDefinition,
  type TileData,
  type TileFeatureKind,
  type TileLateGameDynamic,
  type TileTier,
  normalizeRotation,
  oppositeDir,
  rotateExits,
  rotateLocalPoint,
} from '../../../shared/protocol';
import { computeTileDangerTier } from '../../../shared/balance/pve';
import { planTileFeatures } from '../../../shared/tileFeatures';
import {
  type CardPlacecraftSummary,
  type CompiledTileTopology,
  DECK_TOPOLOGY_BIAS,
  TILE_TOPOLOGY_TEMPLATES,
  TOPOLOGY_MASK,
  TOPOLOGY_WALL_MAX_HEIGHT,
  TOPOLOGY_WALL_MIN_HEIGHT,
  type TopologyCardLike,
  type TopologyTemplateId,
  type TopologyWallMaterialKind,
  compileTileTopology,
  getCardPlacecraftSummary,
  resolveCardAceVariant,
  resolveCardTopologyId,
} from '../../../shared/tileTopology';

/** Matches TURRET_RANGE in server/src/game/territorySystem.ts and DungeonEntities.ts. */
export const PREVIEW_TURRET_RANGE = 13.5;

const HALF_TILE = TILE_WORLD_SIZE / 2;

const DIR_OFFSETS: Record<CardinalDir, { dx: number; dz: number }> = {
  N: { dx: 0, dz: -1 },
  E: { dx: 1, dz: 0 },
  S: { dx: 0, dz: 1 },
  W: { dx: -1, dz: 0 },
};

const KNOWN_DECK_IDS: readonly DeckThemeId[] = [
  'emerald_weald',
  'ironpeak_delve',
  'frostpeak_spire',
  'sunken_empire',
];

function inferDeckIdFromCardId(cardId: string | undefined): DeckThemeId | undefined {
  if (!cardId) return undefined;
  for (const deckId of KNOWN_DECK_IDS) {
    if (cardId === deckId || cardId.startsWith(`${deckId}_`)) {
      return deckId;
    }
  }
  return undefined;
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

export type BlueprintCollapsePriority = 'outer_ring' | 'inner_crucible_rim';

export interface BlueprintTopologyWall {
  id: string;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfWidth: number;
  height: number;
  mask: number;
  materialKind: TopologyWallMaterialKind;
  defaultOpen: boolean;
  linkedFeatureId?: string;
}

export interface BlueprintTopologyChasm {
  id: string;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfWidth: number;
}

export type BlueprintFlowArrowKind = 'choke_funnel' | 'slipstream_cw' | 'lane_flow' | 'vault_throat';

export interface BlueprintFlowArrow {
  x: number;
  z: number;
  /** Direction yaw in XZ plane (`Math.atan2(dx, dz)` so +Z is 0, +X is +PI/2). */
  yaw: number;
  kind: BlueprintFlowArrowKind;
  length: number;
}

export interface BlueprintCardInput {
  cardId?: string;
  id?: string;
  deckId?: DeckThemeId | null;
  archetypeId?: string;
  cardArchitecture?: string;
  topologyId?: string;
  name?: string;
  cardNumber: number;
  biome: PlayableBiome;
  tier?: TileTier;
  pokerRole?: PokerCardRole;
  lateGameDynamic?: TileLateGameDynamic;
  forceDangerTier?: 1 | 2 | 3;
  baseExits: CardinalDir[];
  obstacles: ReadonlyArray<{ x: number; z: number; radius: number; kind?: string; scale?: number }>;
  spawnerSlots: ReadonlyArray<readonly [number, number]>;
  shrineHazard: { x: number; z: number; radius: number; isHazard: boolean } | null;
  chestOffset?: readonly [number, number];
  bannerOffset?: { x: number; z: number };
}

export interface TileBlueprintAnalysis {
  resolvedDeckId: DeckThemeId;
  dangerTier: 1 | 2 | 3;
  rotatedExits: CardinalDir[];
  loopBridges: CardinalDir[];
  frontierArrows: CardinalDir[];
  wallSeals: CardinalDir[];
  rotatedBannerOffset: { x: number; z: number };
  turretRangeRadius: number;
  rotatedFeatures: Array<{ kind: TileFeatureKind; x: number; z: number; radius: number }>;
  rotatedChestOffset: { x: number; z: number };
  rotatedShrine: { x: number; z: number; radius: number; isHazard: boolean } | null;
  collapseRingPriority: BlueprintCollapsePriority;
  compiledTopology: CompiledTileTopology;
  placecraft: CardPlacecraftSummary;
  topologyWalls: BlueprintTopologyWall[];
  topologyChasms: BlueprintTopologyChasm[];
  flowArrows: BlueprintFlowArrow[];
  isMidlineSeam: boolean;
  midlineRotationHint: string | null;
}

export interface TileBlueprintContext {
  deckId?: DeckThemeId | null;
  fountains?: ReadonlyArray<{ gridX: number; gridZ: number }>;
  existingTiles?: ReadonlyArray<Pick<TileData, 'gridX' | 'gridZ' | 'exits' | 'collapseState' | 'biome'>>;
}

const DEFAULT_FOUNTAINS: ReadonlyArray<{ gridX: number; gridZ: number }> = [
  { gridX: -2, gridZ: -2 },
  { gridX: 2, gridZ: 2 },
];

/**
 * Mirrors TileGenerator.computeCardBannerOffset deterministically on the client so
 * previewing rotation `T` shows the exact turret range ring shift.
 */
export function computePreviewBannerOffset(card: BlueprintCardInput): { x: number; z: number } {
  if (card.bannerOffset) {
    return { x: card.bannerOffset.x, z: card.bannerOffset.z };
  }
  const isSuitOrFace =
    card.pokerRole === 'suit_workhorse' ||
    card.pokerRole === 'face_geometry' ||
    card.tier === 'frontier';

  if (!isSuitOrFace && !card.shrineHazard) {
    return { x: 0, z: 0 };
  }

  const startIdx = (card.cardNumber * 3) % ASYMMETRIC_BANNER_CANDIDATES.length;
  for (let step = 0; step < ASYMMETRIC_BANNER_CANDIDATES.length; step++) {
    const [cx, cz] =
      ASYMMETRIC_BANNER_CANDIDATES[(startIdx + step) % ASYMMETRIC_BANNER_CANDIDATES.length];
    if (isSuitOrFace && Math.hypot(cx, cz) < 5.0) continue;
    if (Math.hypot(cx - -4.2, cz - -4.2) < 4.2) continue;
    if (card.chestOffset && Math.hypot(cx - card.chestOffset[0], cz - card.chestOffset[1]) < 3.0) {
      continue;
    }
    if (
      card.shrineHazard &&
      Math.hypot(cx - card.shrineHazard.x, cz - card.shrineHazard.z) < card.shrineHazard.radius + 1.4
    ) {
      continue;
    }
    const obsBlocked = card.obstacles.some(
      (o) => Math.hypot(cx - o.x, cz - o.z) < o.radius * (o.scale ?? 1) + 1.8
    );
    if (obsBlocked) continue;
    const spawnerBlocked = card.spawnerSlots.some(([sx, sz]) => Math.hypot(cx - sx, cz - sz) < 3.2);
    if (spawnerBlocked) continue;
    return { x: cx, z: cz };
  }

  return card.shrineHazard ? { x: 4.5, z: -4.5 } : { x: 6.5, z: -4.5 };
}

function classifyCollapseRingPriority(
  slot: OpenExitSlot,
  rotatedExits: CardinalDir[],
  existingTiles?: ReadonlyArray<Pick<TileData, 'gridX' | 'gridZ' | 'exits' | 'collapseState' | 'biome'>>
): BlueprintCollapsePriority {
  if (!existingTiles || existingTiles.length === 0) {
    const manhattan = Math.abs(slot.gridX) + Math.abs(slot.gridZ);
    return manhattan >= 3 || Math.abs(slot.gridX) >= 2 || Math.abs(slot.gridZ) >= 2
      ? 'outer_ring'
      : 'inner_crucible_rim';
  }

  const map = new Map<string, { gridX: number; gridZ: number; exits: CardinalDir[]; biome: string }>();
  for (const t of existingTiles) {
    if (t.collapseState === 'collapsed') continue;
    map.set(`${t.gridX},${t.gridZ}`, {
      gridX: t.gridX,
      gridZ: t.gridZ,
      exits: t.exits,
      biome: t.biome,
    });
  }
  const slotKey = `${slot.gridX},${slot.gridZ}`;
  map.set(slotKey, {
    gridX: slot.gridX,
    gridZ: slot.gridZ,
    exits: rotatedExits,
    biome: 'whispering_forest',
  });

  const originKey = map.has('0,0') ? '0,0' : `${slot.gridX},${slot.gridZ}`;
  const dist = new Map<string, number>();
  const queue: string[] = [originKey];
  dist.set(originKey, 0);
  let head = 0;
  let maxDist = 0;

  while (head < queue.length) {
    const curKey = queue[head++];
    const cur = map.get(curKey);
    if (!cur) continue;
    const d = dist.get(curKey) ?? 0;
    if (d > maxDist) maxDist = d;
    for (const dir of cur.exits) {
      const off = DIR_OFFSETS[dir];
      const nk = `${cur.gridX + off.dx},${cur.gridZ + off.dz}`;
      const nb = map.get(nk);
      if (!nb || !nb.exits.includes(oppositeDir(dir))) continue;
      if (!dist.has(nk)) {
        dist.set(nk, d + 1);
        queue.push(nk);
      }
    }
  }

  const slotHop = dist.get(slotKey);
  if (slotHop === undefined) return 'outer_ring';
  if (slotHop <= 1) return 'inner_crucible_rim';
  if (slotHop >= Math.max(2, maxDist)) return 'outer_ring';
  return 'inner_crucible_rim';
}

/**
 * Pure tactical analysis of placing `card` at `slot` with `rotation`.
 * Drives both the 3D `TileBlueprintPreview` overlay and unit tests.
 */
export function computeTileBlueprintAnalysis(
  card: BlueprintCardInput,
  slot: OpenExitSlot,
  rotation: number,
  context?: TileBlueprintContext
): TileBlueprintAnalysis {
  const normRot = normalizeRotation(rotation);
  const rotatedExits = rotateExits(card.baseExits, normRot);

  const fountains = context?.fountains ?? DEFAULT_FOUNTAINS;
  const computedTier = computeTileDangerTier(
    slot.gridX,
    slot.gridZ,
    card.tier === 'landmark',
    fountains
  );
  const dangerTier = card.forceDangerTier
    ? (Math.max(computedTier, card.forceDangerTier) as 1 | 2 | 3)
    : computedTier;

  const existingByKey = new Map<string, Pick<TileData, 'gridX' | 'gridZ' | 'exits'>>();
  if (context?.existingTiles) {
    for (const t of context.existingTiles) {
      existingByKey.set(`${t.gridX},${t.gridZ}`, t);
    }
  }

  const loopBridges: CardinalDir[] = [];
  const frontierArrows: CardinalDir[] = [];
  const wallSeals: CardinalDir[] = [];

  for (const dir of ['N', 'E', 'S', 'W'] as CardinalDir[]) {
    const off = DIR_OFFSETS[dir];
    const neighborTile = existingByKey.get(`${slot.gridX + off.dx},${slot.gridZ + off.dz}`);
    const neighborWantsExit =
      slot.requiredExits.includes(dir) ||
      Boolean(neighborTile && neighborTile.exits.includes(oppositeDir(dir)));
    const hasExit = rotatedExits.includes(dir);

    if (hasExit && neighborWantsExit) {
      loopBridges.push(dir);
    } else if (hasExit && !neighborTile && !neighborWantsExit) {
      frontierArrows.push(dir);
    } else if (!hasExit && neighborWantsExit) {
      wallSeals.push(dir);
    }
  }

  const baseBanner = computePreviewBannerOffset(card);
  const [bx, bz] = rotateLocalPoint(baseBanner.x, baseBanner.z, normRot);

  const [cx, cz] = card.chestOffset
    ? rotateLocalPoint(card.chestOffset[0], card.chestOffset[1], normRot)
    : [0, -5.5];

  let rotatedShrine: TileBlueprintAnalysis['rotatedShrine'] = null;
  if (card.shrineHazard) {
    const [sx, sz] = rotateLocalPoint(card.shrineHazard.x, card.shrineHazard.z, normRot);
    rotatedShrine = {
      x: sx,
      z: sz,
      radius: card.shrineHazard.radius,
      isHazard: card.shrineHazard.isHazard,
    };
  }

  // Resolve the actual card/match deckId instead of hardcoding emerald_weald
  const resolvedCardId = card.cardId ?? card.id ?? 'unknown_card';
  const resolvedDeckId: DeckThemeId =
    card.deckId ??
    context?.deckId ??
    inferDeckIdFromCardId(card.archetypeId) ??
    inferDeckIdFromCardId(resolvedCardId) ??
    'emerald_weald';

  // Synthesize minimal TileCardDefinition view to reuse shared `planTileFeatures`
  const fullCardStub = {
    id: resolvedCardId,
    deckId: resolvedDeckId,
    archetypeId: card.archetypeId,
    cardArchitecture: card.cardArchitecture,
    cardNumber: card.cardNumber,
    biome: card.biome,
    name: card.name ?? resolvedCardId,
    tier: card.tier ?? 'frontier',
    midGameDynamic: 'none',
    midGameLabel: '',
    lateGameDynamic: card.lateGameDynamic ?? 'none',
    lateGameLabel: '',
    strategicTag: '',
    description: '',
    lore: '',
    sightlines: '',
    mobDensity: 'Moderate',
    baseExits: card.baseExits,
    edgeFeatures: {
      N: 'open_clearing',
      E: 'open_clearing',
      S: 'open_clearing',
      W: 'open_clearing',
    },
    spawnerKind: 'goblin_camp',
    spawnerName: '',
    spawnerCount: card.spawnerSlots.length,
    spawnerSlots: card.spawnerSlots.map(([x, z]) => [x, z] as [number, number]),
    bonusGoldCache: 0,
    obstacles: card.obstacles.map((o) => ({
      x: o.x,
      z: o.z,
      radius: o.radius,
      kind: (o.kind as TileCardDefinition['obstacles'][number]['kind']) ?? 'rubble',
      scale: o.scale ?? 1,
    })),
    resourceNodes: [],
    shrineHazard: card.shrineHazard
      ? {
          kind: 'healing_shrine',
          name: '',
          description: '',
          x: card.shrineHazard.x,
          z: card.shrineHazard.z,
          radius: card.shrineHazard.radius,
          isHazard: card.shrineHazard.isHazard,
        }
      : null,
    chestOffset: card.chestOffset
      ? [card.chestOffset[0], card.chestOffset[1]]
      : [0, -5.5],
    accentColor: '#ffffff',
  } as TileCardDefinition;

  const plan = planTileFeatures(fullCardStub);
  const rotatedFeatures = plan.features.map((f) => {
    const [fx, fz] = rotateLocalPoint(f.x, f.z, normRot);
    return { kind: f.kind, x: fx, z: fz, radius: f.radius };
  });

  const collapseRingPriority = classifyCollapseRingPriority(
    slot,
    rotatedExits,
    context?.existingTiles
  );

  // Compile rotated tile topology + placecraft summary from shared single-source-of-truth
  const cardLike: TopologyCardLike = {
    id: resolvedCardId,
    deckId: resolvedDeckId,
    archetypeId: card.archetypeId,
    cardArchitecture: card.cardArchitecture,
    name: card.name ?? resolvedCardId,
    cardNumber: card.cardNumber,
    baseExits: card.baseExits,
    biome: card.biome,
    tier: card.tier ?? 'frontier',
    lateGameDynamic: card.lateGameDynamic ?? 'none',
  };
  const topologyId: TopologyTemplateId =
    card.topologyId && card.topologyId in TILE_TOPOLOGY_TEMPLATES
      ? (card.topologyId as TopologyTemplateId)
      : resolveCardTopologyId(cardLike);
  const aceVariant =
    topologyId === 'ace_sanctum' ? resolveCardAceVariant(cardLike) : undefined;
  const compiledTopology = compileTileTopology(
    topologyId,
    normRot,
    rotatedExits,
    aceVariant
  );
  const placecraft = getCardPlacecraftSummary(cardLike);
  const deckBias = DECK_TOPOLOGY_BIAS[resolvedDeckId];

  const topologyWalls: BlueprintTopologyWall[] = [];
  const topologyChasms: BlueprintTopologyChasm[] = [];

  for (const w of compiledTopology.walls) {
    if ((w.mask & TOPOLOGY_MASK.CHASM) !== 0 || w.materialKind === 'chasm_pit') {
      topologyChasms.push({
        id: w.id,
        ax: w.ax,
        az: w.az,
        bx: w.bx,
        bz: w.bz,
        halfWidth: w.halfWidth,
      });
    } else {
      const clampedHeight = Math.max(
        TOPOLOGY_WALL_MIN_HEIGHT,
        Math.min(TOPOLOGY_WALL_MAX_HEIGHT, w.height || TOPOLOGY_WALL_MIN_HEIGHT)
      );
      topologyWalls.push({
        id: w.id,
        ax: w.ax,
        az: w.az,
        bx: w.bx,
        bz: w.bz,
        halfWidth: w.halfWidth,
        height: clampedHeight,
        mask: w.mask,
        materialKind: deckBias.wallMaterialMap[w.materialKind] ?? w.materialKind,
        defaultOpen: Boolean(w.defaultOpen),
        ...(w.linkedFeatureId ? { linkedFeatureId: w.linkedFeatureId } : {}),
      });
    }
  }

  // Council Refinement #5: Act 2 midline seam detection (x + z === 0, excluding (0,0) Crucible)
  const isMidlineSeam =
    slot.gridX + slot.gridZ === 0 && !(slot.gridX === 0 && slot.gridZ === 0);

  const flowArrows = buildTopologyFlowArrows(
    compiledTopology,
    rotatedExits,
    normRot,
    isMidlineSeam
  );

  const midlineRotationHint = isMidlineSeam
    ? `MIDLINE SEAM • [T] REDIRECTS RIVAL LANES (${rotatedExits.join('·')})`
    : null;

  return {
    resolvedDeckId,
    dangerTier,
    rotatedExits,
    loopBridges,
    frontierArrows,
    wallSeals,
    rotatedBannerOffset: { x: bx, z: bz },
    turretRangeRadius: PREVIEW_TURRET_RANGE,
    rotatedFeatures,
    rotatedChestOffset: { x: cx, z: cz },
    rotatedShrine,
    collapseRingPriority,
    compiledTopology,
    placecraft,
    topologyWalls,
    topologyChasms,
    flowArrows,
    isMidlineSeam,
    midlineRotationHint,
  };
}

function buildTopologyFlowArrows(
  compiled: CompiledTileTopology,
  rotatedExits: ReadonlyArray<CardinalDir>,
  normRot: number,
  isMidlineSeam: boolean
): BlueprintFlowArrow[] {
  const arrows: BlueprintFlowArrow[] = [];

  // 1. Clockwise slipstream rings (Roundabout Hub, Express Runway Ace)
  for (const zone of compiled.zones) {
    if (zone.kind === 'slipstream_cw' && zone.shape.type === 'ring') {
      const midR = (zone.shape.innerR + zone.shape.outerR) * 0.5;
      const basePhase = normRot * (Math.PI / 2) + Math.PI / 4;
      for (let i = 0; i < 4; i++) {
        const theta = basePhase + (i * Math.PI) / 2;
        const x = Number((zone.shape.x + Math.cos(theta) * midR).toFixed(2));
        const z = Number((zone.shape.z + Math.sin(theta) * midR).toFixed(2));
        // Clockwise tangent in top-down XZ (+X right, +Z down): (-sin, cos)
        const yaw = Math.atan2(-Math.sin(theta), Math.cos(theta));
        arrows.push({ x, z, yaw, kind: 'slipstream_cw', length: 3.4 });
      }
    }
  }

  // 2. Hourglass Choke funnel arrows along the 5.0u central throat
  if (compiled.templateId === 'hourglass_choke') {
    const [nx, nz] = rotateLocalPoint(0, -10.5, normRot);
    const [sx, sz] = rotateLocalPoint(0, 10.5, normRot);
    const [mx, mz] = rotateLocalPoint(0, 0, normRot);
    arrows.push({
      x: nx,
      z: nz,
      yaw: Math.atan2(mx - nx, mz - nz),
      kind: 'choke_funnel',
      length: 4.2,
    });
    arrows.push({
      x: sx,
      z: sz,
      yaw: Math.atan2(mx - sx, mz - sz),
      kind: 'choke_funnel',
      length: 4.2,
    });
    return arrows;
  }

  // 3. Horseshoe Vault single-throat entry & escape chevrons
  if (compiled.templateId === 'horseshoe_vault') {
    const [tx, tz] = rotateLocalPoint(0, 19.5, normRot);
    const [ix, iz] = rotateLocalPoint(0, 7.5, normRot);
    arrows.push({
      x: tx,
      z: tz,
      yaw: Math.atan2(ix - tx, iz - tz),
      kind: 'vault_throat',
      length: 4.2,
    });
    arrows.push({
      x: ix,
      z: iz,
      yaw: Math.atan2(-ix, -iz - 4),
      kind: 'vault_throat',
      length: 3.4,
    });
    return arrows;
  }

  // 4. Open-exit transit / approach flow arrows (rotate live with `T`)
  const laneKind: BlueprintFlowArrowKind = isMidlineSeam ? 'choke_funnel' : 'lane_flow';
  for (const dir of rotatedExits) {
    const off = DIR_OFFSETS[dir];
    const dist = 16.5;
    const x = Number((off.dx * dist).toFixed(2));
    const z = Number((off.dz * dist).toFixed(2));
    // Point outward along the approach/exit axis so midline redirection reads at a glance
    const yaw = Math.atan2(off.dx, off.dz);
    arrows.push({
      x,
      z,
      yaw,
      kind: laneKind,
      length: isMidlineSeam ? 4.0 : 3.2,
    });
  }

  return arrows;
}

function makeBlueprintBadgeSprite(
  label: string,
  sublabel: string,
  borderColor: string,
  fillColor: string,
  textColor: string
): THREE.Sprite | null {
  if (typeof document === 'undefined') {
    // Headless Node test fallback: still create a Sprite with basic SpriteMaterial
    const mat = new THREE.SpriteMaterial({
      color: new THREE.Color(borderColor),
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(9.2, 3.6, 1);
    return sprite;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = fillColor;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 6;
    ctx.fillRect(6, 6, 372, 84);
    ctx.strokeRect(6, 6, 372, 84);
    ctx.fillStyle = textColor;
    ctx.font = 'bold 26px Cinzel, Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 192, 34);
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(sublabel, 192, 68);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(9.2, 3.6, 1);
  return sprite;
}

function positionEdgeMarker(obj: THREE.Object3D, dir: CardinalDir, dist = HALF_TILE - 1.8): void {
  if (dir === 'N') {
    obj.position.set(0, 0.25, -dist);
    obj.rotation.y = 0;
  } else if (dir === 'S') {
    obj.position.set(0, 0.25, dist);
    obj.rotation.y = Math.PI;
  } else if (dir === 'E') {
    obj.position.set(dist, 0.25, 0);
    obj.rotation.y = -Math.PI / 2;
  } else {
    obj.position.set(-dist, 0.25, 0);
    obj.rotation.y = Math.PI / 2;
  }
}

function disposeBlueprintTree(group: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();

  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh & THREE.Line;
    if (mesh.geometry) geos.add(mesh.geometry);
    const sprite = obj as THREE.Sprite;
    if (sprite.isSprite && sprite.material) {
      if (sprite.material.map) texs.add(sprite.material.map);
      mats.add(sprite.material);
      return;
    }
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) {
      for (const m of mat) mats.add(m);
    } else if (mat) {
      mats.add(mat);
    }
  });

  for (const t of texs) t.dispose();
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
}

/**
 * Pure Three.js tactical blueprint overlay for tile placement preview (`T` rotation).
 * Zero per-frame GC allocations; rebuilds only when card/slot/rotation/context changes.
 */
export class TileBlueprintPreview {
  public readonly root: THREE.Group;
  public lastAnalysis: TileBlueprintAnalysis | null = null;
  private content: THREE.Group | null = null;
  private signature = '';
  private turretRingMat: THREE.MeshBasicMaterial | null = null;
  private wallSealMats: THREE.MeshBasicMaterial[] = [];
  private frontierArrowMats: THREE.MeshBasicMaterial[] = [];

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'tile_blueprint_preview';
    this.root.visible = false;
  }

  public hide(): void {
    this.root.visible = false;
  }

  public update(
    card: BlueprintCardInput,
    slot: OpenExitSlot,
    rotation: number,
    valid: boolean,
    context?: TileBlueprintContext
  ): TileBlueprintAnalysis {
    this.root.visible = true;
    this.root.position.set(slot.gridX * TILE_WORLD_SIZE, 0.34, slot.gridZ * TILE_WORLD_SIZE);

    const analysis = computeTileBlueprintAnalysis(card, slot, rotation, context);
    this.lastAnalysis = analysis;

    const reqSig = [...slot.requiredExits].sort().join('');
    const sig = [
      card.cardId ?? card.id ?? 'unknown_card',
      analysis.resolvedDeckId,
      analysis.compiledTopology.templateId,
      analysis.compiledTopology.aceVariant ?? '',
      normalizeRotation(rotation),
      slot.gridX,
      slot.gridZ,
      valid ? 1 : 0,
      reqSig,
      analysis.dangerTier,
      analysis.collapseRingPriority,
      analysis.isMidlineSeam ? 1 : 0,
      analysis.rotatedBannerOffset.x,
      analysis.rotatedBannerOffset.z,
      analysis.rotatedFeatures.length,
    ].join('|');

    if (sig === this.signature) return analysis;
    this.signature = sig;

    this.clearContent();
    const g = new THREE.Group();
    this.content = g;
    this.root.add(g);

    // 1. Danger Tier Badge (I / II / III)
    const roman = analysis.dangerTier === 1 ? 'I' : analysis.dangerTier === 2 ? 'II' : 'III';
    const tierBorder =
      analysis.dangerTier === 1 ? '#8a6a35' : analysis.dangerTier === 2 ? '#38bdf8' : '#ef4444';
    const tierBadge = makeBlueprintBadgeSprite(
      `TIER ${roman} · ${analysis.placecraft.topologyBadge}`,
      analysis.collapseRingPriority === 'outer_ring' ? 'OUTER COLLAPSE RING' : 'INNER CRUCIBLE RIM',
      tierBorder,
      'rgba(18, 14, 10, 0.90)',
      '#fef3c7'
    );
    if (tierBadge) {
      tierBadge.name = 'blueprint_danger_badge';
      tierBadge.position.set(0, 5.4, 0);
      tierBadge.scale.set(11.4, 3.8, 1);
      tierBadge.renderOrder = 45;
      g.add(tierBadge);
    }

    // 1B. Council Refinement #5: Adversarial Midline Seam Rotation Hint Sprite
    if (analysis.isMidlineSeam) {
      const midlineBadge = makeBlueprintBadgeSprite(
        'MIDLINE SEAM · [T] ROTATE',
        `REDIRECTS RIVAL APPROACH (${analysis.rotatedExits.join('·')})`,
        '#f59e0b',
        'rgba(24, 16, 6, 0.94)',
        '#fde68a'
      );
      if (midlineBadge) {
        midlineBadge.name = 'blueprint_midline_hint';
        midlineBadge.position.set(0, 9.2, 0);
        midlineBadge.scale.set(13.6, 3.4, 1);
        midlineBadge.renderOrder = 46;
        g.add(midlineBadge);
      }
    }

    // 2. Act 3 Collapse Ring Priority Perimeter Indicator
    const collapseColor = analysis.isMidlineSeam
      ? 0xf59e0b
      : analysis.collapseRingPriority === 'outer_ring'
        ? 0xa855f7
        : 0x38bdf8;
    const collapseRingGeo = new THREE.RingGeometry(HALF_TILE - 2.3, HALF_TILE - 1.5, 4);
    collapseRingGeo.rotateX(-Math.PI / 2);
    collapseRingGeo.rotateY(Math.PI / 4);
    const collapseRing = new THREE.Mesh(
      collapseRingGeo,
      new THREE.MeshBasicMaterial({
        color: collapseColor,
        transparent: true,
        opacity: analysis.isMidlineSeam ? 0.72 : 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    collapseRing.name = 'blueprint_collapse_ring';
    collapseRing.position.y = 0.05;
    collapseRing.renderOrder = 38;
    g.add(collapseRing);

    // 3. Green Loop Bridges
    const loopGroup = new THREE.Group();
    loopGroup.name = 'blueprint_loop_bridges';
    const isMultiLoop = analysis.loopBridges.length >= 2;
    for (const dir of analysis.loopBridges) {
      const bridgeMat = new THREE.MeshBasicMaterial({
        color: isMultiLoop ? 0x22c55e : 0x4ade80,
        transparent: true,
        opacity: isMultiLoop ? 0.92 : 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const bridgeMesh = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 2.2), bridgeMat);
      bridgeMesh.rotation.x = -Math.PI / 2;
      const pivot = new THREE.Group();
      pivot.add(bridgeMesh);
      positionEdgeMarker(pivot, dir, HALF_TILE - 1.2);
      bridgeMesh.renderOrder = 40;
      loopGroup.add(pivot);
    }
    g.add(loopGroup);

    // 4. Amber Frontier Arrows
    const frontierGroup = new THREE.Group();
    frontierGroup.name = 'blueprint_frontier_arrows';
    for (const dir of analysis.frontierArrows) {
      const arrowMat = new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.frontierArrowMats.push(arrowMat);
      const arrowGeo = new THREE.ConeGeometry(2.1, 3.6, 3);
      arrowGeo.rotateX(-Math.PI / 2);
      const arrowMesh = new THREE.Mesh(arrowGeo, arrowMat);
      arrowMesh.scale.y = 0.15;
      const pivot = new THREE.Group();
      pivot.add(arrowMesh);
      positionEdgeMarker(pivot, dir, HALF_TILE - 2.2);
      arrowMesh.renderOrder = 40;
      frontierGroup.add(pivot);
    }
    g.add(frontierGroup);

    // 5. Red Wall-Seal Bars (blocking an adjacent neighbor's open doorway)
    const sealGroup = new THREE.Group();
    sealGroup.name = 'blueprint_wall_seals';
    for (const dir of analysis.wallSeals) {
      const sealMat = new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.wallSealMats.push(sealMat);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.75, 1.35), sealMat);
      const pivot = new THREE.Group();
      pivot.add(bar);
      positionEdgeMarker(pivot, dir, HALF_TILE - 1.4);
      bar.renderOrder = 41;
      sealGroup.add(pivot);
    }
    g.add(sealGroup);

    // 6. Rotated Banner Turret 13.5u Range Ring & Hub Marker
    const turretGroup = new THREE.Group();
    turretGroup.name = 'blueprint_turret_ring';
    turretGroup.position.set(
      analysis.rotatedBannerOffset.x,
      0.18,
      analysis.rotatedBannerOffset.z
    );
    this.turretRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringGeo = new THREE.RingGeometry(
      analysis.turretRangeRadius - 0.35,
      analysis.turretRangeRadius,
      64
    );
    ringGeo.rotateX(-Math.PI / 2);
    const ringMesh = new THREE.Mesh(ringGeo, this.turretRingMat);
    ringMesh.renderOrder = 39;

    const hubMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.65, 2.2, 8),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      })
    );
    hubMesh.position.y = 1.1;
    hubMesh.renderOrder = 40;
    turretGroup.add(ringMesh, hubMesh);
    g.add(turretGroup);

    // 7. Rotated Stealth / Interactive Feature Positions
    const featGroup = new THREE.Group();
    featGroup.name = 'blueprint_features';
    for (const feat of analysis.rotatedFeatures) {
      const color =
        feat.kind === 'glowcap_brush'
          ? 0x2dd4bf
          : feat.kind === 'tippable_brazier' || feat.kind === 'slag_crucible'
            ? 0xf97316
            : feat.kind === 'alchemy_vat' || feat.kind === 'ice_sheet' || feat.kind === 'tidal_sluice'
              ? 0x38bdf8
              : 0xfacc15;
      const rOuter = Math.max(1.2, Math.min(4.8, feat.radius));
      const rInner = Math.max(0.6, rOuter - 0.45);
      const fGeo = new THREE.RingGeometry(rInner, rOuter, 24);
      fGeo.rotateX(-Math.PI / 2);
      const fMesh = new THREE.Mesh(
        fGeo,
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: feat.kind === 'glowcap_brush' ? 0.62 : 0.5,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      fMesh.position.set(feat.x, 0.14, feat.z);
      fMesh.renderOrder = 38;
      featGroup.add(fMesh);
    }
    g.add(featGroup);

    return analysis;
  }

  public tick(elapsed: number): void {
    if (!this.root.visible) return;
    if (this.turretRingMat) {
      this.turretRingMat.opacity = 0.36 + Math.sin(elapsed * 3.4) * 0.12;
    }
    const sealPulse = 0.68 + Math.sin(elapsed * 7.5) * 0.24;
    for (const m of this.wallSealMats) m.opacity = sealPulse;
    const arrowPulse = 0.64 + Math.sin(elapsed * 4.2) * 0.22;
    for (const m of this.frontierArrowMats) m.opacity = arrowPulse;
  }

  private clearContent(): void {
    this.turretRingMat = null;
    this.wallSealMats.length = 0;
    this.frontierArrowMats.length = 0;
    if (this.content) {
      this.root.remove(this.content);
      disposeBlueprintTree(this.content);
      this.content = null;
    }
  }

  public dispose(): void {
    this.clearContent();
    this.signature = '';
    this.lastAnalysis = null;
  }
}
