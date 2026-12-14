import * as THREE from 'three';
import {
  DeckThemeId,
  ObstacleData,
  SpineGateState,
  TILE_WORLD_SIZE,
  TileData,
  TileFeatureState,
  rotateLocalPoint,
} from '../../../shared/protocol';
import { isForwardUpgradeShopTile } from '../../../shared/shopCatalog';
import {
  type CompiledTileTopology,
  TOPOLOGY_MASK,
  isLocalPointBlockedByTopology,
  sampleTopologyGridMask,
} from '../../../shared/tileTopology';
import {
  type FloorDecalKind,
  FloorDecals,
  GroundSurfaces,
  deckIdForCard,
  getMatchDeckId,
} from '../art/GroundSurfaces';
import { PainterlyTextures } from '../art/PainterlyTextures';
import { EdgeBlendingSolver, NeighborMap } from './EdgeBlendingSolver';
import { CENTREPIECE_RADIUS, type CentrepieceKind, centrepieceKindFor } from '../../../shared/tileFeatures';
import {
  type DeckLandmarkSlotSpec,
  NON_WEALD_LANDMARK_SLOTS,
  PropModelName,
  PropModels,
  glowOrb,
  ownMaterials,
} from '../three/PropModels';
import { type SetPieceName, SetPieces } from './SetPieces';
import { TileAssetPool } from './TileAssetPool';
import { PosableObstacle, TileFeatureView } from './TileFeatureView';
import { type BuiltTopologyWalls, TopologyWallMeshBuilder, resolveTileCompiledTopology } from './TopologyWallMeshBuilder';
import { WorldProps, adaptVertexColorsForDeck, fuse, rockLump } from './WorldProps';
import { emeraldWealdDioramaFactory } from './decks/emeraldWealdDioramas';
import { frostpeakSpireDioramaFactory } from './decks/frostpeakSpireDioramas';
import { ironpeakDelveDioramaFactory } from './decks/ironpeakDelveDioramas';
import { sunkenEmpireDioramaFactory } from './decks/sunkenEmpireDioramas';
import type { DeckDioramaFactory, DeckDioramaInstance } from './decks/types';
import { createCrucibleDressing } from './decks/crucibleDressing';

export const DECK_DIORAMA_FACTORIES: Record<DeckThemeId, DeckDioramaFactory> = {
  emerald_weald: emeraldWealdDioramaFactory,
  ironpeak_delve: ironpeakDelveDioramaFactory,
  frostpeak_spire: frostpeakSpireDioramaFactory,
  sunken_empire: sunkenEmpireDioramaFactory,
};

/** Ground grid resolution per tile side: finer than before so surface blends follow the wavy seams. */
const GROUND_SEGMENTS = 32;
/** The Meshy fountain is drawn this wide: the server's solid basin is 3.45 units in radius. */
const FOUNTAIN_MODEL_ACROSS = 6.9;
/** The extraction airship's length in authored metres (about 18 world units: it spans the boarding ring). */
const ZEPPELIN_LENGTH_METERS = 16;
/** The airship model hangs this far below its hover point, so its boarding ladder just reaches the ground. */
const ZEPPELIN_MODEL_DROP = -7.4;
/** How solid the airship looks (1 = fully). Kept low so the fight under it stays visible. */
const ZEPPELIN_OPACITY = 0.42;
/** Width of the rare chest model on landmark tiles. */
const RARE_CHEST_ACROSS = 1.9;
/** Height of the statue plinth's top, where the bronze figure stands. */
const STATUE_PLINTH_TOP = 1.08;

/** Maps all 19 CentrepieceKinds to an existing SetPieceName until per-deck diorama factories override them. */
const CENTREPIECE_SET_PIECE_FALLBACK: Record<CentrepieceKind, SetPieceName> = {
  hollow_oak: 'hollow_oak',
  sarcophagus: 'sarcophagus',
  toll_booth: 'toll_booth',
  grand_statue: 'grand_statue',
  moonwell: 'moonwell',
  iron_barrow: 'iron_barrow',
  rift_crown: 'rift_crown',
  obsidian_cooling_spire: 'rift_crown',
  magma_siphon_forge: 'iron_barrow',
  deep_shaft_lift: 'toll_booth',
  runic_ward_pillar: 'rift_crown',
  hearthfire_beacon: 'brazier',
  dragonslayer_ballista: 'iron_barrow',
  gale_rider_shrine: 'shrine_drum',
  frost_ward_monolith: 'rift_crown',
  gilt_exchequer: 'toll_booth',
  harbor_breakwater: 'grand_statue',
  lighthouse_of_the_lost: 'moonwell',
  seawall_obelisk: 'rift_crown',
};

export interface AnimatedTileProps {
  root: THREE.Group;
  restitch: (tileData: TileData, neighbors: NeighborMap) => void;
  update: (
    elapsed: number,
    tileData: TileData,
    zeppelinOverTile?: boolean,
    spineGates?: SpineGateState,
    features?: TileFeatureState[]
  ) => void;
  dispose: () => void;
}

function disposeTileOwnedResources(
  root: THREE.Object3D,
  sharedMaterials: Set<THREE.Material>
): void {
  const walk = (obj: THREE.Object3D) => {
    if ((obj as THREE.InstancedMesh).isInstancedMesh) {
      (obj as THREE.InstancedMesh).dispose();
      return;
    }
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      const mat = mesh.material;
      const isShared = (m: THREE.Material) =>
        sharedMaterials.has(m) || Boolean(m.userData?.sharedMaterial);
      if (Array.isArray(mat)) {
        if (!mat.every(isShared)) {
          for (const m of mat) {
            if (!isShared(m)) m.dispose();
          }
          mesh.geometry?.dispose();
        }
      } else if (mat && !isShared(mat)) {
        mesh.geometry?.dispose();
        mat.dispose();
      }
    }
    const fallback = obj.userData?.propModelFallback as Set<THREE.Object3D> | undefined;
    for (const child of obj.children) {
      if (fallback && !fallback.has(child)) continue;
      walk(child);
    }
  };
  walk(root);
}

function getSharedSceneMaterials(): Set<THREE.Material> {
  return new Set<THREE.Material>([
    WorldProps.getPaintedMaterial(),
    WorldProps.getGlowMaterial(),
    GroundSurfaces.getMaterial(),
    TileAssetPool.matWall,
    TileAssetPool.matBronze,
    TileAssetPool.matCrimson,
    TileAssetPool.matRockSlate,
    TileAssetPool.matRockMoss,
    TileAssetPool.matWood,
    TileAssetPool.matWater,
    TileAssetPool.matLanternGlow,
  ]);
}

export class FountainTileBuilder {
  public static build(
    tile: TileData,
    neighbors: NeighborMap,
    deckId?: DeckThemeId
  ): AnimatedTileProps {
    TileAssetPool.ensureInit();
    const resolvedDeckId: DeckThemeId =
      deckId ?? deckIdForCard(tile.cardId) ?? getMatchDeckId() ?? WorldProps.getActiveDeckId();
    if (tile.biome === 'fountain') {
      return this.buildFountainTile(tile, neighbors, resolvedDeckId);
    }
    if (tile.biome === 'waterfall') {
      return this.buildWaterfallTile(tile, neighbors, resolvedDeckId);
    }
    if (tile.biome === 'drawbridge') {
      return this.buildDrawbridgeTile(tile, neighbors, resolvedDeckId);
    }
    if (tile.biome === 'boss_transition') {
      return this.buildBossTransitionTile(tile, neighbors, resolvedDeckId);
    }
    if (tile.biome === 'zeppelin_zone') {
      return this.buildZeppelinZoneTile(tile, neighbors, resolvedDeckId);
    }
    return this.buildBiomeTile(tile, neighbors, resolvedDeckId);
  }

  private static createBlendedGroundMesh(
    tile: TileData,
    neighbors: NeighborMap,
    deckId?: DeckThemeId
  ): { mesh: THREE.Mesh; geo: THREE.PlaneGeometry } {
    const geo = new THREE.PlaneGeometry(TILE_WORLD_SIZE, TILE_WORLD_SIZE, GROUND_SEGMENTS, GROUND_SEGMENTS);
    geo.rotateX(-Math.PI / 2);
    EdgeBlendingSolver.applyBlendedTerrainColors(geo, tile, neighbors, deckId);

    const mesh = new THREE.Mesh(geo, GroundSurfaces.getMaterial());
    mesh.position.y = 0;
    mesh.receiveShadow = true;
    return { mesh, geo };
  }

  private static buildFountainTile(
    tile: TileData,
    neighbors: NeighborMap,
    deckId: DeckThemeId
  ): AnimatedTileProps {
    const root = new THREE.Group();
    root.position.set(tile.gridX * TILE_WORLD_SIZE, 0, tile.gridZ * TILE_WORLD_SIZE);

    const wallMat = TileAssetPool.matWall;
    const bronzeMat = TileAssetPool.matBronze;

    // 1. Blended 64x64 Organic Ground Plane (feathers smoothly into all 4 starting cross arms!)
    const { mesh: groundMesh, geo: groundGeo } = this.createBlendedGroundMesh(tile, neighbors, deckId);
    root.add(groundMesh);

    // Sculpted Sanctum Stone Courtyard Overlay (chamfered stepped flagstone hub at center)
    const plazaMat = new THREE.MeshStandardMaterial({
      map: PainterlyTextures.getBiomeFloorTexture('fountain', deckId),
      roughness: 0.86,
      metalness: 0.08,
    });
    const plazaStep = new THREE.Mesh(
      new THREE.CylinderGeometry(15.6, 16.4, 0.12, 16),
      wallMat
    );
    plazaStep.position.y = 0.01;
    plazaStep.receiveShadow = true;
    root.add(plazaStep);

    const plazaRing = new THREE.Mesh(
      new THREE.CylinderGeometry(14.3, 15.0, 0.16, 24),
      plazaMat
    );
    plazaRing.position.y = 0.05;
    plazaRing.receiveShadow = true;
    root.add(plazaRing);

    const innerInlay = new THREE.Mesh(
      new THREE.RingGeometry(6.8, 7.35, 32),
      new THREE.MeshBasicMaterial({
        color: 0xd4a857,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.45,
      })
    );
    innerInlay.rotation.x = -Math.PI / 2;
    innerInlay.position.y = 0.14;
    root.add(innerInlay);

    // 4 Chamfered Octagonal Corner Sanctuary Bastions (tucked cleanly into ±19.2 corners)
    const cornerPositions: [number, number][] = [
      [-19.2, -19.2],
      [19.2, -19.2],
      [-19.2, 19.2],
      [19.2, 19.2],
    ];
    for (const [cx, cz] of cornerPositions) {
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.0, 0.45, 8), wallMat);
      plinth.rotation.y = Math.PI / 8;
      plinth.position.set(cx, 0.22, cz);
      plinth.receiveShadow = true;

      const bastion = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5.1, 2.35, 8), wallMat);
      bastion.rotation.y = Math.PI / 8;
      bastion.position.set(cx, 1.58, cz);
      bastion.castShadow = true;
      bastion.receiveShadow = true;

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(4.9, 4.75, 0.34, 8), bronzeMat);
      cap.rotation.y = Math.PI / 8;
      cap.position.set(cx, 2.9, cz);

      const coping = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.4, 0.28, 8), wallMat);
      coping.rotation.y = Math.PI / 8;
      coping.position.set(cx, 3.2, cz);
      root.add(plinth, bastion, cap, coping);
    }

    // Grand 2x-Scaled Central Stone Fountain of Renewal
    const fountainGroup = new THREE.Group();
    const outerRim = new THREE.Mesh(new THREE.CylinderGeometry(3.35, 3.6, 1.05, 28), wallMat);
    outerRim.position.y = 0.52;
    outerRim.castShadow = true;
    outerRim.receiveShadow = true;

    const bronzeTrim = new THREE.Mesh(new THREE.TorusGeometry(3.38, 0.14, 10, 32), bronzeMat);
    bronzeTrim.rotation.x = Math.PI / 2;
    bronzeTrim.position.y = 1.05;

    const waterDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(3.1, 3.1, 0.12, 28),
      TileAssetPool.matWater
    );
    waterDisc.position.y = 0.96;

    const spireBase = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.05, 2.25, 14), wallMat);
    spireBase.position.y = 1.45;
    spireBase.castShadow = true;

    const upperBowl = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 0.62, 0.54, 18), bronzeMat);
    upperBowl.position.y = 2.65;

    const isCrimson = tile.spineRole === 'red_fountain' || tile.owner === 'crimson';
    const isCobalt = tile.spineRole === 'blue_fountain' || tile.owner === 'cobalt';
    // C-35: Canonical team Crimson #D93829 and Cobalt #2B7CE9
    const crystalHex = isCrimson ? 0xd93829 : isCobalt ? 0x2b7ce9 : 0x72f2eb;
    const emissiveHex = isCrimson ? 0xd93829 : isCobalt ? 0x2b7ce9 : 0x35b8c4;

    const crystalSpire = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.62, 0),
      new THREE.MeshStandardMaterial({
        color: crystalHex,
        emissive: emissiveHex,
        emissiveIntensity: 1.7,
        roughness: 0.15,
      })
    );
    crystalSpire.position.y = 3.65;

    const fountainLight = new THREE.PointLight(crystalHex, 3.4, 28, 1.4);
    fountainLight.position.set(0, 4.2, 0);

    // Brass Zeppelin Mooring Ring & Anchor Posts around the Central Fountain
    const mooringRing = new THREE.Mesh(
      new THREE.TorusGeometry(6.2, 0.16, 10, 40),
      bronzeMat
    );
    mooringRing.rotation.x = Math.PI / 2;
    mooringRing.position.y = 0.24;
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const bollard = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.36, 0.85, 8),
        bronzeMat
      );
      bollard.position.set(Math.cos(ang) * 6.2, 0.42, Math.sin(ang) * 6.2);
      bollard.castShadow = true;
      fountainGroup.add(bollard);
    }
    fountainGroup.add(mooringRing);

    // Team Crest Ring around Fountain plaza
    const teamCrestRing = new THREE.Mesh(
      new THREE.RingGeometry(13.6, 14.3, 32),
      new THREE.MeshBasicMaterial({
        color: isCrimson ? 0xd93829 : isCobalt ? 0x2b7ce9 : 0xd4a857,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.55,
      })
    );
    teamCrestRing.rotation.x = -Math.PI / 2;
    teamCrestRing.position.y = 0.12;
    root.add(teamCrestRing);

    // The basin itself is swapped for the Meshy fountain when that file is present
    const basin = new THREE.Group();
    basin.add(outerRim, bronzeTrim, waterDisc, spireBase, upperBowl);
    let crystalBaseY = 3.65;
    const waterGlow = glowOrb(crystalHex, 2.4, 0.16);
    waterGlow.scale.y = 0.18;
    waterGlow.position.y = 1.0;
    waterGlow.visible = false;
    basin.userData.propModelFallback = new Set(basin.children);
    if (typeof window !== 'undefined') {
      PropModels.swapInto(basin, 'fountain', { across: FOUNTAIN_MODEL_ACROSS }, [], (_model, size) => {
        // Float the team crystal above the model's top, and let the water shimmer in team colour
        crystalBaseY = size.y + 0.9;
        fountainLight.position.y = crystalBaseY + 0.5;
        waterGlow.visible = true;
      });
    }
    fountainGroup.add(basin, waterGlow, crystalSpire, fountainLight);
    root.add(fountainGroup);

    // 4 Corner Torchlight Braziers (scaled to ±8.6)
    const brazierCoords: [number, number][] = [
      [-8.6, -8.6],
      [8.6, -8.6],
      [-8.6, 8.6],
      [8.6, 8.6],
    ];
    const flames: THREE.Object3D[] = [];
    const brazierLights: THREE.PointLight[] = [];

    for (const [bx, bz] of brazierCoords) {
      const brazier = SetPieces.create('brazier', deckId);
      brazier.group.position.set(bx, 0, bz);
      brazier.group.scale.setScalar(1.18);
      if (brazier.glow) flames.push(brazier.glow);

      const light = new THREE.PointLight(0xf59536, 2.8, 22, 1.5);
      light.position.set(bx, 2.7, bz);
      brazierLights.push(light);

      root.add(brazier.group, light);
    }

    // Organic Edge Stitching Container (updates live when neighbors connect!)
    let edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(tile, neighbors, deckId);
    root.add(edgeGroup);

    // Dynamic Obstacles container (temporary skill walls/banners/barricades placed on Fountain)
    const dynamicObsContainer = new THREE.Group();
    root.add(dynamicObsContainer);
    let lastDynamicSig = '';

    const rebuildDynamicObstacles = (obstacles: ObstacleData[]) => {
      const sig = obstacles.map((o) => o.id).join(',');
      if (sig === lastDynamicSig) return;
      lastDynamicSig = sig;
      while (dynamicObsContainer.children.length > 0) {
        dynamicObsContainer.remove(dynamicObsContainer.children[0]);
      }
      for (const obs of obstacles) {
        if (obs.id === 'fountain_center' || obs.id.startsWith('brazier_')) continue;
        const prop = this.buildObstacleMesh(obs, deckId, tile);
        prop.position.set(obs.x, 0, obs.z);
        prop.scale.setScalar(obs.scale || 1);
        dynamicObsContainer.add(prop);
      }
    };

    // Waystone Chest on Fountain Tile
    const chestBuild = this.buildExplorationChest(tile.chestX, tile.chestZ);
    if (tile.chestId) {
      root.add(chestBuild.group);
    }

    // Grand Extraction Zeppelin descending over the Central Fountain
    const builtZep = this.buildZeppelinAirship(bronzeMat);
    builtZep.group.visible = false;
    builtZep.group.position.y = 18.0;
    root.add(builtZep.group);

    // Per-deck realm dressing for the Fountain tile (mossy lanterns/briar, magma grates/chains, etc.)
    const crucibleDressing = createCrucibleDressing('fountain', deckId);
    root.add(crucibleDressing.group);

    return {
      root,
      restitch: (latestTile: TileData, latestNeighbors: NeighborMap) => {
        EdgeBlendingSolver.applyBlendedTerrainColors(groundGeo, latestTile, latestNeighbors, deckId);
        root.remove(edgeGroup);
        EdgeBlendingSolver.disposeEdgeGroup(edgeGroup);
        edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(latestTile, latestNeighbors, deckId);
        root.add(edgeGroup);
      },
      update: (elapsed: number, latestTile: TileData, zeppelinOverFountain = false) => {
        rebuildDynamicObstacles(latestTile.obstacles);
        crucibleDressing.update(elapsed);

        crystalSpire.rotation.y = elapsed * 1.1;
        crystalSpire.position.y = crystalBaseY + Math.sin(elapsed * 2.4) * 0.16;
        (waterGlow.material as THREE.MeshBasicMaterial).opacity = 0.14 + Math.sin(elapsed * 1.7) * 0.05;
        fountainLight.intensity = 3.4 + Math.sin(elapsed * 2.1) * 0.5;
        waterDisc.rotation.y = elapsed * 0.25;

        for (let i = 0; i < flames.length; i++) {
          // Flames sit above the bowl, so only breathe sideways (height changes would lift them off)
          const flicker = 0.94 + Math.sin(elapsed * 9 + i * 1.7) * 0.1;
          flames[i].scale.set(flicker, 1 + Math.cos(elapsed * 11 + i) * 0.03, flicker);
          brazierLights[i].intensity = 2.6 + Math.sin(elapsed * 8 + i * 2.1) * 0.4;
        }

        chestBuild.update(elapsed, latestTile);

        if (zeppelinOverFountain) {
          builtZep.group.visible = true;
          const hoverY = 7.4 + Math.sin(elapsed * 1.8) * 0.42;
          builtZep.group.position.y += (hoverY - builtZep.group.position.y) * 0.08;
          builtZep.group.rotation.z = Math.sin(elapsed * 0.9) * 0.03;
          builtZep.propL.rotation.z = elapsed * 16;
          builtZep.propR.rotation.z = -elapsed * 16;
        } else {
          builtZep.group.visible = false;
          builtZep.group.position.y = 18.0;
        }
      },
      dispose: () => {
        crucibleDressing.dispose();
        EdgeBlendingSolver.disposeEdgeGroup(edgeGroup);
        groundGeo.dispose();
        disposeTileOwnedResources(root, getSharedSceneMaterials());
      },
    };
  }

  private static buildBiomeTile(
    tile: TileData,
    neighbors: NeighborMap,
    deckId: DeckThemeId
  ): AnimatedTileProps {
    const root = new THREE.Group();
    root.position.set(tile.gridX * TILE_WORLD_SIZE, 0, tile.gridZ * TILE_WORLD_SIZE);

    // 1. Subdivided 64x64 Vertex-Blended Organic Terrain (NO bronze rectangular border, NO boxy walls!)
    const { mesh: groundMesh, geo: groundGeo } = this.createBlendedGroundMesh(tile, neighbors, deckId);
    root.add(groundMesh);

    // 1b. Deck-themed Sunken Chasm Abyss Plane (y = -1.2u underneath carved chasm_pit depressions)
    let chasmAbyss = EdgeBlendingSolver.buildChasmAbyssPlane(tile, deckId);
    if (chasmAbyss) {
      root.add(chasmAbyss.mesh);
    }

    // 1c. Per-Template Painterly Floor Medallions & Decals (breaks 11u tiling; strictly flat y = 0)
    const floorDecals = this.buildTileFloorDecals(tile, deckId);
    root.add(floorDecals.group);

    // 2. Organic Neighbor-Stitched Edge Transitions & Natural Borders
    let edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(tile, neighbors, deckId);
    root.add(edgeGroup);

    // 2b. Wave B Batched Painterly PBR Interior Topology Walls & Dynamic Gates/Barricades
    let topoWalls: BuiltTopologyWalls | null = TopologyWallMeshBuilder.buildForTile(tile, deckId);
    let lastTopoExitSig = [...tile.exits].sort().join('');
    if (topoWalls) {
      root.add(topoWalls.root);
    }

    // 3. Deterministic Card Obstacles & Landmarks
    const obstacleContainer = new THREE.Group();
    root.add(obstacleContainer);
    let lastObstacleSig = '';

    // Props are kept by obstacle id: unchanged ones survive, so a wall appearing next to a
    // statue does not rebuild (and reset) the statue
    const obstacleProps = new Map<string, THREE.Group>();
    const rebuildObstacles = (obstacles: ObstacleData[]) => {
      let sig = '';
      for (const o of obstacles) sig += o.id + ',';
      if (sig === lastObstacleSig) return;
      lastObstacleSig = sig;
      const wanted = new Set<string>();
      for (const obs of obstacles) {
        wanted.add(obs.id);
        if (obstacleProps.has(obs.id)) continue;
        const prop = this.buildObstacleMesh(obs, deckId, tile);
        prop.position.set(obs.x, 0, obs.z);
        prop.scale.setScalar(obs.scale || 1);
        obstacleContainer.add(prop);
        obstacleProps.set(obs.id, prop);
      }
      for (const [id, prop] of obstacleProps) {
        if (!wanted.has(id)) {
          obstacleContainer.remove(prop);
          obstacleProps.delete(id);
        }
      }
    };
    rebuildObstacles(tile.obstacles);

    // 3a. Interactive set-pieces (brush, brazier, vat, stalls, toppling statue + Wave 5 deck props)
    const featureView = new TileFeatureView(root, root.position.x, root.position.z, deckId, tile);

    // 3b. Bold 3D Biome Silhouette Centerpiece & Textured Floor Pad (dispatched via DeckDioramaFactory)
    const centerpiece = this.buildBiomeLandmarkCenterpiece(tile, deckId);
    root.add(centerpiece.group);

    // 4. Waystone Exploration Chest
    const chestBuild = this.buildExplorationChest(tile.chestX, tile.chestZ, tile.tier === 'landmark');
    if (tile.chestId) {
      root.add(chestBuild.group);
    }

    // 5. Claimable Territory Perimeter Trim + Act 3 Collapse Warning/Fog Veil
    const trimOuter = TILE_WORLD_SIZE * 0.496;
    const trimInner = trimOuter - 0.85;
    const trimGeo = new THREE.RingGeometry(trimInner, trimOuter, 4);
    trimGeo.rotateX(-Math.PI / 2);
    trimGeo.rotateY(Math.PI / 4);
    const trimMat = new THREE.MeshBasicMaterial({
      color: 0xd93829,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    const turfTrim = new THREE.Mesh(trimGeo, trimMat);
    turfTrim.position.y = 0.065;
    turfTrim.visible = false;
    root.add(turfTrim);

    const collapseVeilMat = new THREE.MeshBasicMaterial({
      color: 0x6b21a8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    const collapseVeil = new THREE.Mesh(
      new THREE.PlaneGeometry(TILE_WORLD_SIZE - 0.6, TILE_WORLD_SIZE - 0.6),
      collapseVeilMat
    );
    collapseVeil.rotation.x = -Math.PI / 2;
    collapseVeil.position.y = 0.09;
    collapseVeil.visible = false;
    root.add(collapseVeil);

    // 6. Named Landmark Awakening Sigil, Shockwave Burst, Act 3 Ley-Line Tether & Role Accents
    const roleAccents = this.buildTileRoleAccents(tile, deckId);
    root.add(roleAccents.group);

    let landmarkRingMat: THREE.MeshBasicMaterial | null = null;
    let landmarkRing: THREE.Mesh | null = null;
    let crownPrism: THREE.Group | null = null;
    let shockwaveRingMat: THREE.MeshBasicMaterial | null = null;
    let shockwaveRing: THREE.Mesh | null = null;
    let shockwaveBeamMat: THREE.MeshBasicMaterial | null = null;
    let shockwaveBeam: THREE.Mesh | null = null;
    let leyLineGroup: THREE.Group | null = null;
    let leyLineMat: THREE.MeshBasicMaterial | null = null;
    let leyPulseOrb: THREE.Mesh | null = null;
    let prevMidAwakened = Boolean(tile.midGameAwakened);
    let prevLateAwakened = Boolean(tile.lateGameAwakened);
    let shockwaveStartAt = -1;
    const SHOCKWAVE_DURATION = 1.4;

    if (tile.tier === 'landmark') {
      const ringGeo = new THREE.RingGeometry(2.6, 3.18, 32);
      ringGeo.rotateX(-Math.PI / 2);
      landmarkRingMat = new THREE.MeshBasicMaterial({
        color: 0x8c6a38,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      landmarkRing = new THREE.Mesh(ringGeo, landmarkRingMat);
      landmarkRing.position.y = 0.08;
      root.add(landmarkRing);

      // Pre-allocated Awakening shockwave ring & light column (zero per-frame GC)
      const swGeo = new THREE.RingGeometry(2.2, 3.3, 36);
      swGeo.rotateX(-Math.PI / 2);
      shockwaveRingMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      shockwaveRing = new THREE.Mesh(swGeo, shockwaveRingMat);
      shockwaveRing.position.y = 0.16;
      shockwaveRing.visible = false;
      root.add(shockwaveRing);

      shockwaveBeamMat = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      shockwaveBeam = new THREE.Mesh(
        new THREE.CylinderGeometry(1.1, 2.2, 11.0, 16, 1, true),
        shockwaveBeamMat
      );
      shockwaveBeam.position.y = 5.5;
      shockwaveBeam.visible = false;
      root.add(shockwaveBeam);

      // Act 3 Ley-line tether toward Crucible (0,0)
      if (tile.gridX !== 0 || tile.gridZ !== 0) {
        const toCrucibleAngle = Math.atan2(-tile.gridX, -tile.gridZ);
        leyLineGroup = new THREE.Group();
        leyLineGroup.name = 'ley_line_tether';
        leyLineGroup.rotation.y = toCrucibleAngle;

        leyLineMat = new THREE.MeshBasicMaterial({
          color: 0xfacc15,
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const tetherLen = 27.5;
        const tetherRibbon = new THREE.Mesh(new THREE.PlaneGeometry(0.65, tetherLen), leyLineMat);
        tetherRibbon.rotation.x = -Math.PI / 2;
        tetherRibbon.position.set(0, 0.14, tetherLen / 2 + 2.4);

        leyPulseOrb = new THREE.Mesh(
          new THREE.SphereGeometry(0.32, 8, 6),
          new THREE.MeshBasicMaterial({
            color: 0xfef08a,
            transparent: true,
            opacity: 0.78,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        leyPulseOrb.position.set(0, 0.45, 3.0);

        leyLineGroup.add(tetherRibbon, leyPulseOrb);
        leyLineGroup.visible = Boolean(tile.lateGameAwakened && tile.collapseState !== 'collapsed');
        root.add(leyLineGroup);
      }

      crownPrism = new THREE.Group();
      crownPrism.add(
        new THREE.Mesh(
          new THREE.OctahedronGeometry(0.95, 0),
          new THREE.MeshStandardMaterial({
            color: 0xfde047,
            emissive: 0xf59e0b,
            emissiveIntensity: 1.8,
            roughness: 0.2,
            metalness: 0.85,
          })
        )
      );
      // The Crown Reliquary becomes the Meshy crown chest when that file is present
      if (typeof window !== 'undefined' && PropModels.isEnabled('crown_chest')) {
        PropModels.swapInto(crownPrism, 'crown_chest', { across: 1.8 });
      }
      crownPrism.position.y = 2.1;
      crownPrism.visible = Boolean(tile.crownCacheAvailable);
      root.add(crownPrism);
    }

    return {
      root,
      restitch: (latestTile: TileData, latestNeighbors: NeighborMap) => {
        EdgeBlendingSolver.applyBlendedTerrainColors(groundGeo, latestTile, latestNeighbors, deckId);
        root.remove(edgeGroup);
        EdgeBlendingSolver.disposeEdgeGroup(edgeGroup);
        edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(latestTile, latestNeighbors, deckId);
        root.add(edgeGroup);

        const nextExitSig = [...latestTile.exits].sort().join('');
        if (nextExitSig !== lastTopoExitSig) {
          lastTopoExitSig = nextExitSig;
          if (topoWalls) {
            root.remove(topoWalls.root);
            topoWalls.dispose();
          }
          topoWalls = TopologyWallMeshBuilder.buildForTile(latestTile, deckId);
          if (topoWalls) {
            root.add(topoWalls.root);
          }
          if (chasmAbyss) {
            root.remove(chasmAbyss.mesh);
            chasmAbyss.dispose();
            chasmAbyss = null;
          }
          chasmAbyss = EdgeBlendingSolver.buildChasmAbyssPlane(latestTile, deckId);
          if (chasmAbyss) {
            root.add(chasmAbyss.mesh);
          }
        }
      },
      update: (
        elapsed: number,
        latestTile: TileData,
        _zeppelinOverTile?: boolean,
        _spineGates?: SpineGateState,
        features?: TileFeatureState[]
      ) => {
        rebuildObstacles(latestTile.obstacles);
        featureView.sync(features, obstacleProps, elapsed);
        topoWalls?.sync(features, elapsed);
        chasmAbyss?.update(elapsed);
        chestBuild.update(elapsed, latestTile);
        centerpiece.update(elapsed);
        roleAccents.update(elapsed, latestTile);

        if (latestTile.owner !== 'neutral' && latestTile.collapseState !== 'collapsed') {
          turfTrim.visible = true;
          trimMat.color.setHex(latestTile.owner === 'cobalt' ? 0x2b7ce9 : 0xd93829);
          trimMat.opacity = 0.72 + Math.sin(elapsed * 2.5) * 0.1;
        } else {
          turfTrim.visible = false;
        }

        if (latestTile.collapseState === 'warning') {
          collapseVeil.visible = true;
          collapseVeilMat.color.setHex(0xf97316);
          collapseVeilMat.opacity = 0.16 + Math.sin(elapsed * 7.5) * 0.12;
        } else if (latestTile.collapseState === 'collapsed') {
          collapseVeil.visible = true;
          collapseVeilMat.color.setHex(0x581c87);
          collapseVeilMat.opacity = 0.44 + Math.sin(elapsed * 2.0) * 0.06;
        } else {
          collapseVeil.visible = false;
        }

        if (landmarkRing && landmarkRingMat) {
          if (latestTile.lateGameAwakened) {
            landmarkRingMat.color.setHex(0xfde047);
            landmarkRingMat.opacity = 0.65 + Math.sin(elapsed * 3.8) * 0.22;
            landmarkRing.scale.setScalar(1 + Math.sin(elapsed * 3.2) * 0.06);
          } else if (latestTile.midGameAwakened) {
            landmarkRingMat.color.setHex(0x38bdf8);
            landmarkRingMat.opacity = 0.52 + Math.sin(elapsed * 2.8) * 0.16;
            landmarkRing.scale.setScalar(1 + Math.sin(elapsed * 2.4) * 0.04);
          } else {
            landmarkRingMat.color.setHex(0x8c6a38);
            landmarkRingMat.opacity = 0.24;
            landmarkRing.scale.setScalar(1);
          }
        }

        // Non-blocking Awakening shockwave burst on mid/late transition
        if (shockwaveRing && shockwaveRingMat && shockwaveBeam && shockwaveBeamMat) {
          const curMid = Boolean(latestTile.midGameAwakened);
          const curLate = Boolean(latestTile.lateGameAwakened);
          if (curLate && !prevLateAwakened) {
            shockwaveStartAt = elapsed;
            shockwaveRingMat.color.setHex(0xfde047);
            shockwaveBeamMat.color.setHex(0xfef08a);
          } else if (curMid && !prevMidAwakened) {
            shockwaveStartAt = elapsed;
            shockwaveRingMat.color.setHex(0x38bdf8);
            shockwaveBeamMat.color.setHex(0x7dd3fc);
          }
          prevMidAwakened = curMid;
          prevLateAwakened = curLate;

          if (shockwaveStartAt >= 0) {
            const age = elapsed - shockwaveStartAt;
            if (age >= 0 && age < SHOCKWAVE_DURATION) {
              const t = age / SHOCKWAVE_DURATION;
              shockwaveRing.visible = true;
              shockwaveRing.scale.setScalar(1 + t * 5.2);
              shockwaveRingMat.opacity = (1 - t) * 0.78;
              shockwaveBeam.visible = true;
              shockwaveBeam.scale.set(1 + t * 0.6, 1 - t * 0.25, 1 + t * 0.6);
              shockwaveBeamMat.opacity = (1 - t) * 0.42;
            } else {
              shockwaveRing.visible = false;
              shockwaveBeam.visible = false;
              shockwaveStartAt = -1;
            }
          }
        }

        // Act 3 Ley-line tether toward Crucible (0,0)
        if (leyLineGroup && leyLineMat && leyPulseOrb) {
          const showLey = Boolean(latestTile.lateGameAwakened && latestTile.collapseState !== 'collapsed');
          leyLineGroup.visible = showLey;
          if (showLey) {
            leyLineMat.opacity = 0.3 + Math.sin(elapsed * 3.4) * 0.14;
            const travel = (elapsed * 0.65) % 1;
            leyPulseOrb.position.z = 2.6 + travel * 27.0;
            leyPulseOrb.scale.setScalar(0.85 + Math.sin(travel * Math.PI) * 0.45);
          }
        }

        if (crownPrism) {
          crownPrism.visible = Boolean(latestTile.crownCacheAvailable && !latestTile.crownCacheClaimed);
          if (crownPrism.visible) {
            crownPrism.rotation.y = elapsed * 2.2;
            crownPrism.position.y = 2.1 + Math.sin(elapsed * 3.4) * 0.32;
          }
        }
      },
      dispose: () => {
        if (topoWalls) {
          root.remove(topoWalls.root);
          topoWalls.dispose();
          topoWalls = null;
        }
        if (chasmAbyss) {
          root.remove(chasmAbyss.mesh);
          chasmAbyss.dispose();
          chasmAbyss = null;
        }
        root.remove(floorDecals.group);
        floorDecals.dispose();
        root.remove(roleAccents.group);
        roleAccents.dispose();
        featureView.dispose();
        EdgeBlendingSolver.disposeEdgeGroup(edgeGroup);
        groundGeo.dispose();
        disposeTileOwnedResources(root, getSharedSceneMaterials());
      },
    };
  }

  /**
   * Builds visual role accents for special tile archetypes:
   * - 1-Exit Vaults (`_07`): iron portcullis archway + GLSL treasury floor seal
   * - 3-Spawner Gauntlets (`_08`): ritual brazier pylons with GLSL flames + GLSL hex proving seal
   * - 2-Exit Canyons (`_06`): elevated `y=2.5..4.5` sculpted multi-strata flanking gorge crags
   * - 4-Exit Crossroads (`_05`): 4-way stone milestone obelisk
   * - Forward Shop Aces: merchant stall / anvil signpost
   */
  private static buildTileRoleAccents(
    tile: TileData,
    deckId: DeckThemeId
  ): {
    group: THREE.Group;
    update: (elapsed: number, latestTile: TileData) => void;
    dispose: () => void;
  } {
    const group = new THREE.Group();
    group.name = 'tile_role_accents';
    const baseCardId = tile.cardId?.replace(/_[a-d]$/, '') ?? '';
    const wallMat = TileAssetPool.matWall;
    const bronzeMat = TileAssetPool.matBronze;

    const ownedGeometries: THREE.BufferGeometry[] = [];
    const ownedMaterials: THREE.Material[] = [];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      ownedGeometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      ownedMaterials.push(m);
      return m;
    };

    let vaultSigilMat: THREE.ShaderMaterial | null = null;
    let gauntletSigilMat: THREE.ShaderMaterial | null = null;
    let brazierFlameMat: THREE.ShaderMaterial | null = null;
    let shopSignPivot: THREE.Group | null = null;

    const isVault =
      baseCardId.endsWith('_07') ||
      (tile.exits.length === 1 && tile.tier === 'frontier') ||
      Boolean(tile.cardArchitecture?.includes('vault'));
    const isGauntlet =
      !isVault &&
      (baseCardId.endsWith('_08') ||
        Boolean(tile.cardArchitecture?.includes('gauntlet')) ||
        Boolean(tile.cardArchitecture?.includes('proving')));
    const isCanyon =
      !isVault &&
      (baseCardId.endsWith('_06') ||
        (tile.exits.length === 2 && tile.tier === 'frontier'));
    const isCrossroads =
      baseCardId.endsWith('_05') ||
      (tile.exits.length === 4 && tile.tier === 'frontier');

    // 1. 1-Exit Vaults (_07): Heavy iron portcullis archway & GLSL treasury floor seal
    if (isVault) {
      const vaultGroup = new THREE.Group();
      vaultGroup.name = 'vault_accent';
      const exitDir = tile.exits[0] ?? 'S';
      const archPivot = new THREE.Group();
      if (exitDir === 'N') archPivot.position.set(0, 0, -28.8);
      else if (exitDir === 'S') archPivot.position.set(0, 0, 28.8);
      else if (exitDir === 'E') {
        archPivot.position.set(28.8, 0, 0);
        archPivot.rotation.y = Math.PI / 2;
      } else {
        archPivot.position.set(-28.8, 0, 0);
        archPivot.rotation.y = Math.PI / 2;
      }

      const ironMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x333740,
          metalness: 0.78,
          roughness: 0.34,
        })
      );
      const pierGeo = trackGeo(new THREE.CylinderGeometry(0.95, 1.25, 6.2, 8));
      const capGeo = trackGeo(new THREE.CylinderGeometry(1.18, 1.0, 0.45, 8));
      for (const sx of [-6.8, 6.8]) {
        const pier = new THREE.Mesh(pierGeo, wallMat);
        pier.position.set(sx, 3.1, 0);
        pier.castShadow = true;
        const cap = new THREE.Mesh(capGeo, bronzeMat);
        cap.position.set(sx, 6.35, 0);
        archPivot.add(pier, cap);
      }
      const lintelGeo = trackGeo(new THREE.BoxGeometry(15.2, 0.95, 1.35));
      const lintel = new THREE.Mesh(lintelGeo, ironMat);
      lintel.position.set(0, 6.0, 0);
      lintel.castShadow = true;
      archPivot.add(lintel);

      const barGeo = trackGeo(new THREE.CylinderGeometry(0.09, 0.09, 1.85, 6));
      const collarGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 6));
      const pikeGeo = trackGeo(new THREE.OctahedronGeometry(0.14, 0));
      pikeGeo.scale(1.0, 2.1, 0.72);
      for (let i = -5; i <= 5; i++) {
        const bar = new THREE.Mesh(barGeo, ironMat);
        bar.position.set(i * 1.1, 5.0, 0);
        const collar = new THREE.Mesh(collarGeo, bronzeMat);
        collar.position.set(i * 1.1, 4.14, 0);
        const pike = new THREE.Mesh(pikeGeo, bronzeMat);
        pike.position.set(i * 1.1, 3.84, 0);
        archPivot.add(bar, collar, pike);
      }
      vaultGroup.add(archPivot);

      const vaultPalette =
        deckId === 'frostpeak_spire'
          ? { inner: 0xfef08a, outer: 0x38bdf8 }
          : deckId === 'sunken_empire'
            ? { inner: 0xfacc15, outer: 0x2dd4bf }
            : { inner: 0xfef08a, outer: 0xd97706 };

      vaultSigilMat = trackMat(
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uTime: { value: 0 },
            uColorInner: { value: new THREE.Color(vaultPalette.inner) },
            uColorOuter: { value: new THREE.Color(vaultPalette.outer) },
          },
          vertexShader: /* glsl */ `
            varying vec2 vUv;
            void main() {
              vUv = uv * 2.0 - 1.0;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: /* glsl */ `
            uniform float uTime;
            uniform vec3 uColorInner;
            uniform vec3 uColorOuter;
            varying vec2 vUv;
            void main() {
              float r = length(vUv);
              if (r > 1.0) discard;
              float ang = atan(vUv.y, vUv.x);
              float outerBand = exp(-pow((r - 0.78) * 11.5, 2.0));
              float innerBand = exp(-pow((r - 0.58) * 14.0, 2.0));
              float runes = 0.55 + 0.45 * sin(ang * 16.0 - uTime * 1.25);
              float ticks = smoothstep(0.35, 0.9, sin(ang * 24.0 + uTime * 0.75));
              float sweep = 0.75 + 0.25 * sin(ang * 3.0 + uTime * 1.9 + r * 6.0);
              float spark = pow(max(0.0, sin(ang * 11.0 - uTime * 2.3) * sin(r * 19.0 - uTime * 2.7)), 4.0);
              float intensity = outerBand * (0.55 + 0.45 * runes) + innerBand * (0.38 + 0.42 * ticks) + spark * 0.35 * outerBand;
              float pulse = 0.76 + 0.24 * sin(uTime * 2.8);
              float alpha = clamp(intensity * sweep * pulse * 0.52, 0.0, 0.65);
              if (alpha < 0.01) discard;
              vec3 col = mix(uColorOuter, uColorInner, clamp(innerBand + spark * 0.7 + 0.25 * runes, 0.0, 1.0));
              gl_FragColor = vec4(col, alpha);
            }
          `,
        })
      );
      const shimmerGeo = trackGeo(new THREE.PlaneGeometry(14.4, 14.4));
      shimmerGeo.rotateX(-Math.PI / 2);
      const vaultShimmer = new THREE.Mesh(shimmerGeo, vaultSigilMat);
      vaultShimmer.position.y = 0.07;
      vaultGroup.add(vaultShimmer);
      group.add(vaultGroup);
    }

    // 2. 3-Spawner Gauntlets (_08): Ritual brazier pylons (GLSL flames) & GLSL hex proving seal
    if (isGauntlet) {
      const gauntletGroup = new THREE.Group();
      gauntletGroup.name = 'gauntlet_accent';

      const flamePalette =
        deckId === 'frostpeak_spire'
          ? { core: 0xe0f2fe, tip: 0x0284c7 }
          : deckId === 'sunken_empire'
            ? { core: 0xccfbf1, tip: 0x0d9488 }
            : { core: 0xfef08a, tip: 0xdc2626 };

      brazierFlameMat = trackMat(
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uTime: { value: 0 },
            uColorCore: { value: new THREE.Color(flamePalette.core) },
            uColorTip: { value: new THREE.Color(flamePalette.tip) },
          },
          vertexShader: /* glsl */ `
            uniform float uTime;
            varying vec2 vUv;
            void main() {
              vUv = uv;
              vec3 pos = position;
              float sway = sin(uTime * 7.2 + uv.y * 5.0 + modelMatrix[3][0] * 0.7) * 0.08 * uv.y;
              pos.x += sway;
              pos.z += cos(uTime * 6.4 + uv.y * 4.5 + modelMatrix[3][2] * 0.7) * 0.06 * uv.y;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
            }
          `,
          fragmentShader: /* glsl */ `
            uniform float uTime;
            uniform vec3 uColorCore;
            uniform vec3 uColorTip;
            varying vec2 vUv;
            void main() {
              float x = abs(vUv.x * 2.0 - 1.0);
              float y = vUv.y;
              float width = mix(0.88, 0.06, pow(y, 0.85));
              float wave = sin(y * 9.0 - uTime * 8.5) * 0.14 + sin(y * 16.0 - uTime * 12.0 + vUv.x * 4.0) * 0.08;
              float body = smoothstep(width + wave, max(0.0, width * 0.25), x);
              float bottomFade = smoothstep(0.0, 0.16, y);
              float topFade = smoothstep(1.0, 0.62, y);
              float alpha = body * bottomFade * topFade * 0.92;
              if (alpha < 0.02) discard;
              float coreMask = smoothstep(0.68, 0.08, y) * smoothstep(0.55, 0.0, x);
              vec3 col = mix(uColorTip, uColorCore, clamp(coreMask * 1.15, 0.0, 1.0));
              gl_FragColor = vec4(col, alpha);
            }
          `,
        })
      );

      const pylonGeo = trackGeo(new THREE.CylinderGeometry(0.55, 0.78, 3.1, 6));
      const bowlGeo = trackGeo(new THREE.CylinderGeometry(0.75, 0.42, 0.45, 8));
      const flameA = new THREE.PlaneGeometry(0.86, 1.32, 2, 6);
      flameA.translate(0, 0.62, 0);
      const flameB = new THREE.PlaneGeometry(0.86, 1.32, 2, 6);
      flameB.rotateY(Math.PI / 2);
      flameB.translate(0, 0.62, 0);
      const flameGeo = trackGeo(fuse([flameA, flameB]));
      flameA.dispose();
      flameB.dispose();

      for (const [px, pz] of [
        [-16.2, -16.2],
        [16.2, -16.2],
        [-16.2, 16.2],
        [16.2, 16.2],
      ]) {
        const pylon = new THREE.Mesh(pylonGeo, wallMat);
        pylon.position.set(px, 1.55, pz);
        pylon.castShadow = true;
        const bowl = new THREE.Mesh(bowlGeo, bronzeMat);
        bowl.position.set(px, 3.25, pz);
        const flame = new THREE.Mesh(flameGeo, brazierFlameMat);
        flame.position.set(px, 3.4, pz);
        gauntletGroup.add(pylon, bowl, flame);
      }

      const runePalette =
        deckId === 'frostpeak_spire'
          ? { primary: 0x38bdf8, accent: 0xef4444 }
          : deckId === 'sunken_empire'
            ? { primary: 0x2dd4bf, accent: 0xfacc15 }
            : { primary: 0xef4444, accent: 0xf97316 };

      gauntletSigilMat = trackMat(
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uTime: { value: 0 },
            uColorPrimary: { value: new THREE.Color(runePalette.primary) },
            uColorAccent: { value: new THREE.Color(runePalette.accent) },
          },
          vertexShader: /* glsl */ `
            varying vec2 vUv;
            void main() {
              vUv = uv * 2.0 - 1.0;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: /* glsl */ `
            uniform float uTime;
            uniform vec3 uColorPrimary;
            uniform vec3 uColorAccent;
            varying vec2 vUv;
            float hexDist(vec2 p) {
              p = abs(p);
              return max(p.x * 0.8660254 + p.y * 0.5, p.y);
            }
            void main() {
              float c = cos(-uTime * 0.16);
              float s = sin(-uTime * 0.16);
              vec2 p = mat2(c, -s, s, c) * vUv;
              float hd = hexDist(p);
              if (hd > 0.98) discard;
              float ang = atan(p.y, p.x);
              float outerHex = exp(-pow((hd - 0.82) * 20.0, 2.0));
              float innerHex = exp(-pow((hd - 0.72) * 26.0, 2.0));
              float runeDash = 0.5 + 0.5 * sin(ang * 18.0 + uTime * 2.2);
              float cornerFlare = pow(max(0.0, cos(ang * 3.0)), 6.0) * outerHex;
              float wave = 0.72 + 0.28 * sin(uTime * 3.4 - hd * 10.0);
              float alpha = clamp((outerHex * (0.55 + 0.45 * runeDash) + innerHex * 0.42 + cornerFlare * 0.55) * wave * 0.58, 0.0, 0.7);
              if (alpha < 0.01) discard;
              vec3 col = mix(uColorPrimary, uColorAccent, clamp(innerHex + cornerFlare * 0.8, 0.0, 1.0));
              gl_FragColor = vec4(col, alpha);
            }
          `,
        })
      );
      const runeGeo = trackGeo(new THREE.PlaneGeometry(20.4, 20.4));
      runeGeo.rotateX(-Math.PI / 2);
      const gauntletRune = new THREE.Mesh(runeGeo, gauntletSigilMat);
      gauntletRune.position.y = 0.06;
      gauntletGroup.add(gauntletRune);
      group.add(gauntletGroup);
    }

    // 3. 2-Exit Canyons (_06): Elevated y=2.5..4.5 sculpted multi-strata flanking gorge crags
    if (isCanyon) {
      const canyonGroup = new THREE.Group();
      canyonGroup.name = 'canyon_accent';
      const closedDirs = (['N', 'E', 'S', 'W'] as const).filter((d) => !tile.exits.includes(d));
      const paintedMat = WorldProps.getPaintedMaterial();

      for (const dir of closedDirs) {
        for (let i = -2; i <= 2; i++) {
          const along = i * 9.5;
          const seed = 600 + dir.charCodeAt(0) * 17 + (i + 3) * 13;
          const height = 2.6 + ((Math.abs(i) + dir.charCodeAt(0)) % 3) * 0.85;
          const baseButtress = rockLump(2.25, 1.15, 0.62, 1.05, seed, deckId === 'emerald_weald', false);
          const midShoulder = rockLump(1.55, 0.88, 1.15, 0.85, seed + 3, false, false);
          midShoulder.translate(0.55 * (i % 2 === 0 ? 1 : -1), height * 0.28, 0.35);
          const peakSpire = rockLump(1.05, 0.68, height * 0.58, 0.68, seed + 7, false, false);
          peakSpire.translate(-0.25 * (i % 2 === 0 ? 1 : -1), height * 0.56, -0.2);

          const cragGeo = trackGeo(fuse([baseButtress, midShoulder, peakSpire]));
          baseButtress.dispose();
          midShoulder.dispose();
          peakSpire.dispose();
          cragGeo.computeBoundingBox();
          const cragBox = cragGeo.boundingBox;
          if (cragBox && cragBox.max.y > cragBox.min.y) {
            const rawH = cragBox.max.y - cragBox.min.y;
            cragGeo.translate(0, -cragBox.min.y, 0);
            cragGeo.scale(1, height / rawH, 1);
            cragGeo.computeBoundingBox();
            cragGeo.computeBoundingSphere();
          }
          adaptVertexColorsForDeck(cragGeo, deckId);
          const crag = new THREE.Mesh(cragGeo, paintedMat);
          crag.castShadow = true;
          crag.receiveShadow = true;
          crag.rotation.y = ((i + 2) * 0.72) % (Math.PI * 2);
          if (dir === 'E') crag.position.set(28.5, 0, along);
          else if (dir === 'W') crag.position.set(-28.5, 0, along);
          else if (dir === 'S') crag.position.set(along, 0, 28.5);
          else crag.position.set(along, 0, -28.5);
          canyonGroup.add(crag);
        }
      }
      group.add(canyonGroup);
    }

    // 4. 4-Exit Crossroads (_05): 4-way stone milestone obelisk
    if (isCrossroads) {
      const crossGroup = new THREE.Group();
      crossGroup.name = 'crossroads_accent';
      const spots: [number, number][] = [
        [-9.2, -9.2],
        [9.2, -9.2],
        [-9.2, 9.2],
        [9.2, 9.2],
      ];
      let mx = -9.2;
      let mz = -9.2;
      for (const [sx, sz] of spots) {
        const clear = tile.obstacles.every((o) => Math.hypot(o.x - sx, o.z - sz) > o.radius + 1.8);
        if (clear) {
          mx = sx;
          mz = sz;
          break;
        }
      }
      const base = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.95, 1.15, 0.35, 4)), wallMat);
      base.rotation.y = Math.PI / 4;
      base.position.set(mx, 0.175, mz);
      const shaft = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.28, 0.44, 3.2, 4)), wallMat);
      shaft.rotation.y = Math.PI / 4;
      shaft.position.set(mx, 1.95, mz);
      shaft.castShadow = true;
      const armNS = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.26, 0.24, 1.75)), bronzeMat);
      armNS.position.set(mx, 2.9, mz);
      const armEW = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.75, 0.24, 0.26)), bronzeMat);
      armEW.position.set(mx, 2.55, mz);
      const finial = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.26, 0)), bronzeMat);
      finial.position.set(mx, 3.72, mz);
      crossGroup.add(base, shaft, armNS, armEW, finial);
      group.add(crossGroup);
    }

    // 5. Forward Shop Aces: visible merchant stall / anvil signpost
    if (isForwardUpgradeShopTile(tile)) {
      const shopGroup = new THREE.Group();
      shopGroup.name = 'forward_shop_accent';
      const sx = tile.chestX + (tile.chestX >= 0 ? -2.4 : 2.4);
      const sz = tile.chestZ + (tile.chestZ >= 0 ? -1.4 : 1.4);
      shopGroup.position.set(sx, 0, sz);

      const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.1, 0.13, 3.2, 6)), TileAssetPool.matWood);
      post.position.y = 1.6;
      post.castShadow = true;
      const crossBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.4, 0.14, 0.14)), bronzeMat);
      crossBeam.position.set(0.55, 3.05, 0);

      shopSignPivot = new THREE.Group();
      shopSignPivot.position.set(0.95, 2.95, 0);
      const plaque = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.85, 0.65, 0.1)), TileAssetPool.matWood);
      plaque.position.y = -0.45;
      const anvilBadge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 0.26, 0.14)), bronzeMat);
      anvilBadge.position.y = -0.45;
      const lantern = new THREE.Mesh(
        trackGeo(new THREE.OctahedronGeometry(0.18, 0)),
        TileAssetPool.matLanternGlow
      );
      lantern.position.set(0.45, -0.25, 0);
      shopSignPivot.add(plaque, anvilBadge, lantern);

      const stump = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.35, 0.42, 0.55, 7)), TileAssetPool.matWood);
      stump.position.set(-0.45, 0.275, 0.25);
      const anvil = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.62, 0.24, 0.34)), bronzeMat);
      anvil.position.set(-0.45, 0.66, 0.25);

      shopGroup.add(post, crossBeam, shopSignPivot, stump, anvil);
      group.add(shopGroup);
    }

    return {
      group,
      update: (elapsed: number, _latestTile: TileData) => {
        if (vaultSigilMat) {
          vaultSigilMat.uniforms.uTime.value = elapsed;
        }
        if (gauntletSigilMat) {
          gauntletSigilMat.uniforms.uTime.value = elapsed;
        }
        if (brazierFlameMat) {
          brazierFlameMat.uniforms.uTime.value = elapsed;
        }
        if (shopSignPivot) {
          shopSignPivot.rotation.z = Math.sin(elapsed * 2.1) * 0.08;
        }
      },
      dispose: () => {
        for (const g of ownedGeometries) g.dispose();
        for (const m of ownedMaterials) m.dispose();
      },
    };
  }

  /**
   * Computes deterministic per-template, per-deck floor medallion & runner placements
   * to break up the 11u repeating ground texture without disturbing flat `y = 0` combat
   * floors, seam aprons, or chasm voids.
   */
  public static computeTileFloorDecalPlacements(
    tile: TileData,
    deckId: DeckThemeId,
    compiledTopo: CompiledTileTopology | null = resolveTileCompiledTopology(tile)
  ): Array<{
    kind: FloorDecalKind;
    motifLabel: string;
    x: number;
    z: number;
    width: number;
    depth: number;
    yaw: number;
    y: number;
  }> {
    if (
      tile.biome !== 'whispering_forest' &&
      tile.biome !== 'mossy_cavern' &&
      tile.biome !== 'ruined_market' &&
      tile.biome !== 'sunken_courtyard'
    ) {
      return [];
    }

    type RawSpec = {
      kind: FloorDecalKind;
      lx: number;
      lz: number;
      width: number;
      depth: number;
      yaw: number;
      allowNearChasm?: boolean;
    };

    const specs: RawSpec[] = [];
    const rot = ((tile.rotation % 4) + 4) % 4;
    const isSunken = deckId === 'sunken_empire';
    const templateId = compiledTopo?.templateId;

    switch (templateId) {
      case 'roundabout_hub':
        specs.push(
          { kind: 'medallion', lx: 0, lz: 0, width: 12.6, depth: 12.6, yaw: 0.2 },
          { kind: 'runner', lx: 0, lz: -15.5, width: 9.2, depth: 5.4, yaw: Math.PI / 2 },
          { kind: 'runner', lx: 0, lz: 15.5, width: 9.2, depth: 5.4, yaw: Math.PI / 2 }
        );
        break;
      case 'hourglass_choke':
        specs.push(
          { kind: 'medallion', lx: 0, lz: 0, width: 9.4, depth: 9.4, yaw: 0 },
          { kind: 'runner', lx: 0, lz: -13.5, width: 10.4, depth: 5.2, yaw: Math.PI / 2, allowNearChasm: isSunken },
          { kind: 'runner', lx: 0, lz: 13.5, width: 10.4, depth: 5.2, yaw: Math.PI / 2, allowNearChasm: isSunken }
        );
        break;
      case 'twin_causeway':
        specs.push(
          { kind: 'runner', lx: -11.5, lz: 0, width: 11.6, depth: 5.4, yaw: 0, allowNearChasm: isSunken },
          { kind: 'runner', lx: 11.5, lz: 0, width: 11.6, depth: 5.4, yaw: 0, allowNearChasm: isSunken },
          { kind: 'medallion', lx: 0, lz: -12.5, width: 10.2, depth: 10.2, yaw: 0.35 }
        );
        break;
      case 'split_hedge':
        specs.push(
          { kind: 'medallion', lx: 0, lz: 0, width: 10.6, depth: 10.6, yaw: 0.15 },
          { kind: 'runner', lx: 12.5, lz: 0, width: 9.8, depth: 5.2, yaw: 0 },
          { kind: 'medallion', lx: -12.0, lz: -11.5, width: 8.8, depth: 8.8, yaw: -0.4 }
        );
        break;
      case 'stanchion_arcade':
        specs.push(
          { kind: 'medallion', lx: 0, lz: 0, width: 11.2, depth: 11.2, yaw: Math.PI / 4 },
          { kind: 'runner', lx: -13.0, lz: 0, width: 10.2, depth: 5.2, yaw: 0 },
          { kind: 'runner', lx: 13.0, lz: 0, width: 10.2, depth: 5.2, yaw: 0 }
        );
        break;
      case 'promenade_cloister':
        specs.push(
          { kind: 'medallion', lx: 0, lz: 0, width: 11.4, depth: 11.4, yaw: 0 },
          { kind: 'medallion', lx: 0, lz: -19.0, width: 8.6, depth: 8.6, yaw: 0.45 },
          { kind: 'medallion', lx: 0, lz: 19.0, width: 8.6, depth: 8.6, yaw: -0.45 }
        );
        break;
      case 'horseshoe_vault':
        specs.push(
          { kind: 'medallion', lx: 0, lz: -2.0, width: 12.0, depth: 12.0, yaw: 0 },
          { kind: 'runner', lx: 0, lz: 15.0, width: 10.4, depth: 5.4, yaw: Math.PI / 2 }
        );
        break;
      case 'switchback_pit':
        specs.push(
          { kind: 'runner', lx: 0, lz: 0, width: 12.2, depth: 5.6, yaw: 0, allowNearChasm: isSunken },
          { kind: 'medallion', lx: -12.5, lz: 0, width: 9.2, depth: 9.2, yaw: 0.25 },
          { kind: 'medallion', lx: 12.5, lz: 0, width: 9.2, depth: 9.2, yaw: -0.25 }
        );
        break;
      case 'ace_sanctum': {
        const variant = compiledTopo?.aceVariant;
        if (variant === 'forward_shop') {
          specs.push(
            { kind: 'medallion', lx: 0, lz: 0, width: 13.8, depth: 13.8, yaw: 0 },
            { kind: 'runner', lx: -13.5, lz: 0, width: 10.6, depth: 5.6, yaw: 0 },
            { kind: 'runner', lx: 13.5, lz: 0, width: 10.6, depth: 5.6, yaw: 0 }
          );
        } else if (variant === 'express_runway') {
          specs.push(
            { kind: 'medallion', lx: 0, lz: 0, width: 13.0, depth: 13.0, yaw: Math.PI / 8 },
            { kind: 'runner', lx: 0, lz: -14.5, width: 11.4, depth: 5.8, yaw: Math.PI / 2, allowNearChasm: isSunken },
            { kind: 'runner', lx: 0, lz: 14.5, width: 11.4, depth: 5.8, yaw: Math.PI / 2, allowNearChasm: isSunken }
          );
        } else {
          specs.push(
            { kind: 'medallion', lx: 0, lz: 0, width: 13.4, depth: 13.4, yaw: 0.3 },
            { kind: 'runner', lx: 0, lz: -14.0, width: 10.4, depth: 5.4, yaw: Math.PI / 2 },
            { kind: 'runner', lx: 14.0, lz: 0, width: 10.4, depth: 5.4, yaw: 0 }
          );
        }
        break;
      }
      default:
        specs.push(
          { kind: 'medallion', lx: 0, lz: 0, width: 11.0, depth: 11.0, yaw: (tile.cardNumber % 6) * 0.26 },
          { kind: 'runner', lx: 0, lz: 13.5, width: 9.6, depth: 5.2, yaw: Math.PI / 2 }
        );
        break;
    }

    const out: Array<{
      kind: FloorDecalKind;
      motifLabel: string;
      x: number;
      z: number;
      width: number;
      depth: number;
      yaw: number;
      y: number;
    }> = [];
    const rotYaw = -(rot * Math.PI) / 2;

    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      const [rx, rz] = rotateLocalPoint(sp.lx, sp.lz, rot);
      if (Math.abs(rx) > 23.5 || Math.abs(rz) > 23.5) continue;

      if (compiledTopo) {
        const mask = sampleTopologyGridMask(compiledTopo, rx, rz);
        // Never float medallions over carved -1.8u chasm voids or through solid interior walls
        if ((mask & TOPOLOGY_MASK.CHASM) !== 0 && !sp.allowNearChasm) continue;
        if (isLocalPointBlockedByTopology(compiledTopo, rx, rz, 0.5, TOPOLOGY_MASK.MOVE)) {
          if (!sp.allowNearChasm || (mask & TOPOLOGY_MASK.CHASM) === 0) continue;
        }
      }

      out.push({
        kind: sp.kind,
        motifLabel: FloorDecals.getMotifLabel(deckId, sp.kind),
        x: rx,
        z: rz,
        width: sp.width,
        depth: sp.depth,
        yaw: sp.yaw + rotYaw,
        y: 0.02 + i * 0.002,
      });
    }

    return out;
  }

  /**
   * Instantiates deck-native painterly floor medallions/decals for a playable tile.
   * Uses shared deck-isolated materials from `FloorDecals` and tracks per-tile geometries
   * for deterministic GPU disposal.
   */
  private static buildTileFloorDecals(
    tile: TileData,
    deckId: DeckThemeId
  ): {
    group: THREE.Group;
    dispose: () => void;
  } {
    const group = new THREE.Group();
    group.name = 'tile_floor_decals';
    const ownedGeos: THREE.BufferGeometry[] = [];
    const placements = this.computeTileFloorDecalPlacements(tile, deckId);

    for (const p of placements) {
      const geo = new THREE.PlaneGeometry(p.width, p.depth);
      geo.rotateX(-Math.PI / 2);
      ownedGeos.push(geo);
      const mat = FloorDecals.getMaterial(deckId, p.kind);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `floor_decal_${p.motifLabel}`;
      mesh.position.set(p.x, p.y, p.z);
      mesh.rotation.y = p.yaw;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.renderOrder = 1;
      mesh.userData.decalKind = p.kind;
      mesh.userData.motifLabel = p.motifLabel;
      mesh.userData.deckId = deckId;
      group.add(mesh);
    }

    return {
      group,
      dispose: () => {
        for (const g of ownedGeos) g.dispose();
        ownedGeos.length = 0;
      },
    };
  }

  /**
   * Resolves a CentrepieceKind strictly through the tile's own `deckId` DeckDioramaFactory.
   * Never falls through to another deck's factory (eliminates cross-deck Weald leaks).
   */
  public static resolveCentrepieceDiorama(
    kind: CentrepieceKind,
    deckId: DeckThemeId,
    tile: TileData
  ): DeckDioramaInstance | null {
    const primary = DECK_DIORAMA_FACTORIES[deckId];
    if (primary?.canBuild(kind)) {
      const built = primary.createCentrepiece(kind, { deckId, tile });
      if (built) return built;
    }
    return null;
  }

  /**
   * Builds distinct deck-isolated architectural silhouette dressing for `_b` twin copies
   * so duplicated Poker cards read immediately apart on the board while staying flush at y = 0
   * and within the centrepiece's solid collision envelope.
   */
  private static buildTwinBCentrepieceDressing(
    kind: CentrepieceKind,
    deckId: DeckThemeId
  ): {
    group: THREE.Group;
    update: (elapsed: number) => void;
  } {
    const paletteByDeck: Record<
      DeckThemeId,
      { stone: number; metal: number; accent: number; glow: number }
    > = {
      emerald_weald: { stone: 0x5c6d56, metal: 0x9a7840, accent: 0x2f5e3b, glow: 0x4ade80 },
      ironpeak_delve: { stone: 0x3f383a, metal: 0xb45309, accent: 0x7c2d12, glow: 0xf97316 },
      frostpeak_spire: { stone: 0x627385, metal: 0x7dd3fc, accent: 0x1e3a5f, glow: 0x38bdf8 },
      sunken_empire: { stone: 0xb5b0a2, metal: 0xc59d45, accent: 0x115e59, glow: 0x2dd4bf },
    };
    const pal = paletteByDeck[deckId];
    const dressing = new THREE.Group();
    dressing.name = 'twin_b_centrepiece_dressing';
    dressing.userData.twinVariant = 'b';
    dressing.userData.deckId = deckId;
    dressing.userData.centrepieceKind = kind;

    const stoneMat = new THREE.MeshStandardMaterial({
      color: pal.stone,
      roughness: 0.86,
      metalness: 0.08,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: pal.metal,
      roughness: 0.42,
      metalness: 0.62,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: pal.accent,
      roughness: 0.72,
      metalness: 0.16,
    });
    const glowMat = new THREE.MeshBasicMaterial({
      color: pal.glow,
      transparent: true,
      opacity: 0.88,
    });

    const baseR = Math.min(CENTREPIECE_RADIUS[kind], 2.55);
    const animatedFinials: THREE.Mesh[] = [];

    // Grounded stepped masonry collar flush at y = 0
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(baseR * 0.92, baseR * 1.02, 0.22, 8),
      stoneMat
    );
    collar.position.y = 0.11;
    collar.castShadow = true;
    collar.receiveShadow = true;
    dressing.add(collar);

    const trimRing = new THREE.Mesh(
      new THREE.TorusGeometry(baseR * 0.94, 0.055, 6, 20),
      metalMat
    );
    trimRing.rotation.x = Math.PI / 2;
    trimRing.position.y = 0.23;
    dressing.add(trimRing);

    const addFlankPylon = (x: number, z: number, height: number, withCrossArm = false) => {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.16, height, 7),
        metalMat
      );
      post.position.set(x, height / 2, z);
      post.castShadow = true;
      dressing.add(post);

      const foot = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.26, 0.42),
        stoneMat
      );
      foot.position.set(x, 0.13, z);
      dressing.add(foot);

      let lanternX = x;
      let lanternY = height + 0.22;
      let lanternZ = z;
      if (withCrossArm) {
        const dirX = x >= 0 ? -1 : 1;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.09, 0.09), metalMat);
        arm.position.set(x + dirX * 0.28, height - 0.18, z);
        dressing.add(arm);
        lanternX = x + dirX * 0.56;
        lanternY = height - 0.44;
      }

      const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.19, 0), glowMat);
      finial.position.set(lanternX, lanternY, lanternZ);
      finial.userData.baseY = lanternY;
      finial.userData.phase = x * 0.7 + z * 0.5;
      dressing.add(finial);
      animatedFinials.push(finial);
    };

    if (kind === 'hollow_oak') {
      // Twin cantilevered brass waymarker lantern posts framing the canopy silhouette
      addFlankPylon(-baseR * 0.88, baseR * 0.35, 3.0, true);
      addFlankPylon(baseR * 0.88, -baseR * 0.35, 2.7, true);
      const bench = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.34, 0.42), accentMat);
      bench.position.set(0, 0.17, baseR * 0.86);
      dressing.add(bench);
    } else if (kind === 'toll_booth') {
      // Overhead striped gantry signpost + cantilevered lantern + flanking trade barrels
      addFlankPylon(-baseR * 0.84, 0, 3.25, false);
      addFlankPylon(baseR * 0.84, 0, 3.25, false);
      const gantryBeam = new THREE.Mesh(
        new THREE.BoxGeometry(baseR * 1.85, 0.18, 0.22),
        accentMat
      );
      gantryBeam.position.set(0, 3.15, 0);
      gantryBeam.castShadow = true;
      dressing.add(gantryBeam);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.68, 8), accentMat);
      barrel.position.set(baseR * 0.72, 0.34, baseR * 0.55);
      dressing.add(barrel);
    } else if (kind === 'grand_statue') {
      // Twin flanking victory obelisk-pylons with floating diamond finials
      addFlankPylon(-baseR * 0.86, baseR * 0.42, 2.85, false);
      addFlankPylon(baseR * 0.86, -baseR * 0.42, 2.85, false);
      const crestA = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.62, 4), accentMat);
      crestA.position.set(-baseR * 0.86, 2.55, baseR * 0.42);
      const crestB = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.62, 4), accentMat);
      crestB.position.set(baseR * 0.86, 2.55, -baseR * 0.42);
      dressing.add(crestA, crestB);
    } else {
      // Sarcophagus / hearth / fallback: twin flanking brazier-standards + raised keystone frame
      addFlankPylon(-baseR * 0.88, -baseR * 0.25, 2.55, false);
      addFlankPylon(baseR * 0.88, baseR * 0.25, 2.55, false);
      const arch = new THREE.Mesh(new THREE.TorusGeometry(baseR * 0.72, 0.08, 6, 16, Math.PI), metalMat);
      arch.position.set(0, 2.1, 0);
      dressing.add(arch);
    }

    return {
      group: dressing,
      update: (elapsed: number) => {
        for (const f of animatedFinials) {
          const baseY = (f.userData.baseY as number) ?? 2.2;
          const phase = (f.userData.phase as number) ?? 0;
          f.position.y = baseY + Math.sin(elapsed * 2.6 + phase) * 0.08;
          f.rotation.y = elapsed * 1.4 + phase;
        }
      },
    };
  }

  /**
   * Resolves a pre-wired non-Weald Meshy `.glb` landmark slot strictly within `deckId`.
   * Never leaks a landmark across decks; returns `null` if no slot matches `(deckId, kind)`.
   */
  public static resolveLandmarkModelSlot(
    kind: CentrepieceKind,
    deckId: DeckThemeId
  ): DeckLandmarkSlotSpec | null {
    for (const slot of Object.values(NON_WEALD_LANDMARK_SLOTS)) {
      if (slot.deckId === deckId && slot.centrepieceKind === kind) {
        return slot;
      }
    }
    return null;
  }

  /**
   * Each tile's central diorama landmark (16 Named Ace Landmarks + 4 base biome pieces).
   */
  private static buildBiomeLandmarkCenterpiece(
    tile: TileData,
    deckId: DeckThemeId
  ): {
    group: THREE.Group;
    update: (elapsed: number) => void;
  } {
    const group = new THREE.Group();
    const updaters: Array<(elapsed: number) => void> = [];

    // The server decides where it stands (it is a solid obstacle); a tile with no room has none
    const spot = tile.obstacles.find((o) => o.kind === 'centrepiece');
    if (spot) {
      const kind = centrepieceKindFor(tile.biome, tile.name, tile.cardId, tile.centrepieceKind);
      const isTwinB = tile.copyVariant === 'b' || Boolean(tile.cardId?.endsWith('_b'));
      group.userData.twinVariant = isTwinB ? 'b' : 'a';
      const twinYawOffset = isTwinB ? Math.PI * 0.5 + 0.34 : 0;
      const yaw = (((tile.cardNumber * 37) % 9) - 4) * 0.09 + twinYawOffset;
      const diorama = this.resolveCentrepieceDiorama(kind, deckId, tile);
      if (diorama) {
        diorama.group.position.set(spot.x, 0, spot.z);
        diorama.group.rotation.y = yaw;
        group.add(diorama.group);
        if (diorama.update) {
          updaters.push(diorama.update);
        }
        // Pre-wired non-Weald `.glb` drop-in slot (PRO-17 / PRO-22): stays on procedural
        // diorama with zero 404 fetches while `slot.shipped === false`.
        const landmarkSlot = this.resolveLandmarkModelSlot(kind, deckId);
        if (
          typeof globalThis !== 'undefined' &&
          'window' in globalThis &&
          landmarkSlot &&
          landmarkSlot.shipped &&
          PropModels.isEnabled(landmarkSlot.model)
        ) {
          diorama.group.userData.propModelFallback = new Set(diorama.group.children);
          PropModels.swapInto(diorama.group, landmarkSlot.model, landmarkSlot.fit);
        }
      } else {
        const piece = SetPieces.create(CENTREPIECE_SET_PIECE_FALLBACK[kind], deckId);
        piece.group.position.set(spot.x, 0, spot.z);
        piece.group.rotation.y = yaw;
        group.add(piece.group);

        // Landmark models replace the code-built centrepiece once their files are present
        const isWeald = deckId === 'emerald_weald';
        const landmarkModel: PropModelName | null =
          kind === 'moonwell'
            ? 'moonwell'
            : kind === 'iron_barrow'
              ? 'iron_king_statue'
              : kind === 'rift_crown'
                ? 'rift_obelisk'
                : kind === 'grand_statue' && isWeald
                  ? 'elf_statue'
                  : null;
        if (typeof window !== 'undefined' && landmarkModel && PropModels.isEnabled(landmarkModel)) {
          piece.group.userData.propModelFallback = new Set(piece.group.children);
          PropModels.swapInto(piece.group, landmarkModel, { across: CENTREPIECE_RADIUS[kind] * 2 });
        }
      }

      if (isTwinB) {
        const twinDressing = this.buildTwinBCentrepieceDressing(kind, deckId);
        twinDressing.group.position.set(spot.x, 0, spot.z);
        twinDressing.group.rotation.y = yaw;
        group.add(twinDressing.group);
        updaters.push(twinDressing.update);
      }
    }

    return {
      group,
      update: (elapsed: number) => {
        for (const fn of updaters) fn(elapsed);
      },
    };
  }

  public static buildObstacleMesh(
    obs: ObstacleData,
    deckId: DeckThemeId = getMatchDeckId() ?? WorldProps.getActiveDeckId(),
    tile?: TileData
  ): THREE.Group {
    const g = new THREE.Group();
    const pose = g.userData as PosableObstacle;

    // Stable per-obstacle variety so the same tree always looks the same
    let idHash = 0;
    for (let i = 0; i < obs.id.length; i++) idHash = (idHash * 31 + obs.id.charCodeAt(i)) >>> 0;
    const pickA = (idHash % 1000) / 1000;
    const spin = ((idHash >>> 10) % 628) / 100;
    // Things with a front (stalls, statues) face the middle of the tile
    const faceCentre = Math.atan2(-obs.x, -obs.z);

    if (obs.kind === 'tree') {
      // No green oaks on Frostpeak or Ironpeak!
      let treeName: 'oak_a' | 'oak_b' | 'oak_c' | 'pine_a' | 'pine_b' | 'spire_a';
      if (deckId === 'frostpeak_spire') {
        treeName = pickA < 0.5 ? 'pine_a' : 'pine_b';
      } else if (deckId === 'ironpeak_delve') {
        treeName = pickA < 0.4 ? 'pine_a' : pickA < 0.75 ? 'pine_b' : 'spire_a';
      } else {
        treeName = pickA < 0.34 ? 'oak_a' : pickA < 0.67 ? 'oak_b' : 'oak_c';
      }
      const tree = WorldProps.createObject(treeName, undefined, deckId);
      tree.rotation.y = spin;
      tree.scale.setScalar(1.12);
      g.add(tree);
    } else if (obs.kind === 'stalagmite') {
      const spire = WorldProps.createObject(pickA < 0.5 ? 'spire_a' : 'spire_b', undefined, deckId);
      spire.rotation.y = spin;
      const crystal = WorldProps.createObject('crystals', undefined, deckId);
      crystal.position.set(Math.cos(spin) * 1.15, 0, Math.sin(spin) * 1.15);
      g.add(spire, crystal);
    } else if (obs.kind === 'market_stall') {
      const stall = SetPieces.create('market_stall', deckId);
      stall.group.rotation.y = faceCentre;
      g.add(stall.group);
    } else if (obs.kind === 'statue') {
      // Plinth and figure are separate so the figure can be toppled off
      const holder = new THREE.Group();
      holder.rotation.y = faceCentre;
      const tip = new THREE.Group();
      tip.position.y = STATUE_PLINTH_TOP;
      const figure = SetPieces.create('statue_figure', deckId).group;
      tip.add(figure);
      holder.add(SetPieces.create('statue_plinth', deckId).group, tip);
      g.add(holder);
      pose.tip = tip;
      pose.figure = figure;
      pose.facing = faceCentre;
    } else if (obs.kind === 'brazier') {
      const brazier = SetPieces.create('brazier', deckId);
      g.add(brazier.group);
      pose.body = brazier.group;
      pose.glow = brazier.glow;
    } else if (obs.kind === 'alchemy_vat') {
      const vat = SetPieces.create('alchemy_vat', deckId);
      g.add(vat.group);
      pose.body = vat.group;
      pose.glow = vat.glow;
    } else if (obs.kind === 'deadfall_log') {
      const log = SetPieces.create('deadfall_log', deckId);
      log.group.rotation.y = spin;
      g.add(log.group);
    } else if (obs.kind === 'crate_stack') {
      const crates = SetPieces.create('crate_stack', deckId);
      crates.group.rotation.y = spin;
      g.add(crates.group);
    } else if (
      obs.kind === 'colonnade' ||
      obs.kind === 'slag_crucible' ||
      obs.kind === 'steam_vent' ||
      obs.kind === 'signal_beacon' ||
      obs.kind === 'tidal_sluice'
    ) {
      const factory = DECK_DIORAMA_FACTORIES[deckId];
      const custom =
        factory && tile
          ? factory.createFeatureProp?.(obs.kind, { deckId, tile })
          : null;
      if (custom) {
        if (obs.kind === 'colonnade' || obs.kind === 'tidal_sluice') {
          custom.group.rotation.y = faceCentre;
        }
        g.add(custom.group);
        pose.body = custom.group;
        pose.update = custom.update;
      } else {
        const piece = SetPieces.create(obs.kind, deckId);
        if (obs.kind === 'colonnade' || obs.kind === 'tidal_sluice') {
          piece.group.rotation.y = faceCentre;
        }
        g.add(piece.group);
        pose.body = piece.group;
        pose.glow = piece.glow;
      }
    } else if (obs.kind === 'centrepiece') {
      // Drawn by buildBiomeLandmarkCenterpiece, which knows which landmark this tile has
    } else if (obs.kind === 'fallen_statue') {
      // Solid on the server, but drawn as one toppled figure by TileFeatureView
    } else if (obs.kind === 'rubble') {
      const rockName =
        deckId === 'ironpeak_delve' || deckId === 'frostpeak_spire'
          ? pickA < 0.5
            ? 'boulder_a'
            : 'boulder_b'
          : pickA < 0.5
            ? 'boulder_moss_a'
            : 'boulder_moss_b';
      const rocks = WorldProps.createObject(rockName, undefined, deckId);
      rocks.rotation.y = spin;
      rocks.scale.set(1.15, 1.0, 1.15);
      g.add(rocks);
    } else if (obs.kind === 'glacial_pillar') {
      g.add(SetPieces.create('ice_spire', deckId).group);
    } else if (obs.kind === 'flame_wall') {
      g.add(SetPieces.create('flame_wall', deckId).group);
    } else if (obs.kind === 'iron_banner') {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.11, 3.2, 8),
        TileAssetPool.matBronze
      );
      pole.position.y = 1.6;
      const flag = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 1.55, 0.12),
        TileAssetPool.matCrimson
      );
      flag.position.set(0.52, 2.3, 0);
      g.add(pole, flag);
    } else if (obs.kind === 'barricade') {
      g.add(SetPieces.create('barricade', deckId).group);
    } else {
      const pillar = WorldProps.createObject(pickA < 0.3 ? 'pillar_broken' : 'pillar', undefined, deckId);
      pillar.rotation.y = spin;
      pillar.scale.setScalar(1.1);
      g.add(pillar);
    }

    return g;
  }

  private static buildExplorationChest(
    chestX: number,
    chestZ: number,
    rare = false
  ): {
    group: THREE.Group;
    update: (elapsed: number, tile: TileData) => void;
  } {
    const group = new THREE.Group();
    group.position.set(chestX, 0, chestZ);

    const woodMat = TileAssetPool.matWood;
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf2b949,
      metalness: 0.75,
      roughness: 0.25,
      emissive: 0x996515,
      emissiveIntensity: 0.4,
    });

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.85, 1.15), woodMat);
    base.position.y = 0.42;
    base.castShadow = true;

    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.9, 0.28), goldMat);
    trim.position.y = 0.44;

    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.85, -0.55);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.38, 1.15), goldMat);
    lid.position.set(0, 0.19, 0.55);
    lid.castShadow = true;
    lidPivot.add(lid);

    const beacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.45, 0),
      TileAssetPool.matLanternGlow
    );
    beacon.position.y = 2.05;

    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.9, 12, 12, 1, true), beamMat);
    beam.position.y = 6.0;

    const ringGeo = new THREE.RingGeometry(1.55, 1.85, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffc44d,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
    });
    const promptRing = new THREE.Mesh(ringGeo, ringMat);
    promptRing.position.y = 0.06;

    // Crimson-Violet Ward Dome & Orbiting Lock Shards when Guardians are still alive
    const wardGroup = new THREE.Group();
    const wardDomeMat = new THREE.MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0.26,
      wireframe: true,
      depthWrite: false,
    });
    const wardDome = new THREE.Mesh(new THREE.IcosahedronGeometry(1.72, 1), wardDomeMat);
    wardDome.position.y = 1.0;
    const wardRing = new THREE.Mesh(
      new THREE.RingGeometry(1.88, 2.15, 28),
      new THREE.MeshBasicMaterial({
        color: 0xe879f9,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
      })
    );
    wardRing.rotation.x = -Math.PI / 2;
    wardRing.position.y = 0.08;
    wardGroup.add(wardDome, wardRing);
    for (let i = 0; i < 3; i++) {
      const ang = (i * Math.PI * 2) / 3;
      const shard = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.24, 0),
        new THREE.MeshStandardMaterial({
          color: 0xd946ef,
          emissive: 0xa21caf,
          emissiveIntensity: 1.6,
        })
      );
      shard.position.set(Math.cos(ang) * 1.9, 1.35, Math.sin(ang) * 1.9);
      wardGroup.add(shard);
    }

    // Channeling progress ring on ground
    const channelRingMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
    });
    const channelRing = new THREE.Mesh(new THREE.RingGeometry(2.0, 2.38, 36), channelRingMat);
    channelRing.rotation.x = -Math.PI / 2;
    channelRing.position.y = 0.1;
    channelRing.visible = false;

    // Landmark tiles hold the rare chest: the Meshy model when its file is present
    const body = new THREE.Group();
    body.add(base, trim, lidPivot);
    let chestModel: THREE.Object3D | null = null;
    if (rare && typeof window !== 'undefined') {
      body.userData.propModelFallback = new Set(body.children);
      PropModels.swapInto(body, 'chest_rare', { across: RARE_CHEST_ACROSS }, [], (model) => {
        chestModel = model;
        const shine = glowOrb(0xffd36b, 0.7, 0.3);
        shine.position.y = 0.9;
        body.add(shine);
      });
    }
    group.add(body, beacon, beam, promptRing, wardGroup, channelRing);

    return {
      group,
      update: (elapsed: number, tile: TileData) => {
        const isActive = Boolean(tile.chestActive);
        const isOpened = Boolean(tile.chestOpened);
        if (!isActive && !isOpened) {
          group.visible = false;
          return;
        }
        group.visible = true;

        // The model has no hinged lid, so it bobs while waiting and settles, tipped, once opened
        const waiting = !(isOpened && !isActive);
        if (chestModel) {
          const m = chestModel as THREE.Object3D;
          m.position.y = waiting ? 0.12 + Math.sin(elapsed * 2.6) * 0.08 : 0;
          m.rotation.z = waiting ? 0 : 0.14;
        }

        if (isOpened && !isActive) {
          lidPivot.rotation.x = -1.15;
          beacon.visible = false;
          beam.visible = false;
          promptRing.visible = false;
          wardGroup.visible = false;
          channelRing.visible = false;
          return;
        }

        lidPivot.rotation.x = 0;
        const locked = Boolean(tile.chestLocked);
        wardGroup.visible = locked;
        beacon.visible = !locked;
        beam.visible = !locked;
        promptRing.visible = !locked;

        if (locked) {
          wardGroup.rotation.y = elapsed * 1.3;
          wardDomeMat.opacity = 0.2 + Math.sin(elapsed * 4.5) * 0.08;
        } else {
          beacon.rotation.y = elapsed * 2.2;
          beacon.position.y = 2.05 + Math.sin(elapsed * 3.5) * 0.22;
          beamMat.opacity = 0.18 + Math.sin(elapsed * 3.0) * 0.08;
          promptRing.scale.setScalar(1 + Math.sin(elapsed * 4) * 0.06);
        }

        const prog = tile.chestChannelProgress || 0;
        if (prog > 0.01 && !locked) {
          channelRing.visible = true;
          channelRing.scale.setScalar(0.35 + prog * 0.85);
        } else {
          channelRing.visible = false;
        }
      },
    };
  }

  private static buildZeppelinAirship(bronzeMat: THREE.Material): {
    group: THREE.Group;
    propL: THREE.Mesh;
    propR: THREE.Mesh;
  } {
    const group = new THREE.Group();
    group.position.set(0, 7.4, 0);

    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x9e2b22,
      roughness: 0.65,
      metalness: 0.15,
    });
    const woodMat = TileAssetPool.matWood;

    const envelope = new THREE.Mesh(new THREE.SphereGeometry(4.2, 22, 16), hullMat);
    envelope.scale.set(1.18, 0.96, 2.4);
    envelope.position.y = 3.2;
    envelope.castShadow = true;

    const rib1 = new THREE.Mesh(new THREE.TorusGeometry(4.15, 0.16, 10, 26), bronzeMat);
    rib1.position.set(0, 3.2, -2.2);
    const rib2 = new THREE.Mesh(new THREE.TorusGeometry(4.15, 0.16, 10, 26), bronzeMat);
    rib2.position.set(0, 3.2, 2.2);

    const gondola = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.75, 8.2), woodMat);
    gondola.position.y = -1.4;
    gondola.castShadow = true;

    const propL = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.28, 0.14), bronzeMat);
    propL.position.set(-2.45, -1.0, -3.2);
    const propR = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.28, 0.14), bronzeMat);
    propR.position.set(2.45, -1.0, -3.2);

    const searchlight = new THREE.PointLight(0x63f5ef, 5.2, 32, 1.3);
    searchlight.position.set(0, -2.6, 0);

    group.add(envelope, rib1, rib2, gondola, propL, propR, searchlight);

    // Meshy airship when the file is present, with lantern glow the baked texture cannot give
    group.userData.propModelFallback = new Set(group.children);
    if (typeof window !== 'undefined') {
      PropModels.swapInto(group, 'zeppelin', { acrossMeters: ZEPPELIN_LENGTH_METERS }, [searchlight], (model) => {
        model.position.y = ZEPPELIN_MODEL_DROP;
        // The balloon would hide everyone boarding beneath it, so it is drawn see-through
        for (const mat of ownMaterials(model)) {
          mat.transparent = true;
          mat.opacity = ZEPPELIN_OPACITY;
        }
        for (const side of [-1, 1]) {
          const lantern = glowOrb(0xffc46b, 0.55, 0.6);
          lantern.position.set(side * 4.2, ZEPPELIN_MODEL_DROP + 4.6, 1.6);
          group.add(lantern);
        }
      });
    }

    return { group, propL, propR };
  }

  private static buildWaterfallTile(
    tile: TileData,
    neighbors: NeighborMap,
    deckId: DeckThemeId
  ): AnimatedTileProps {
    const root = new THREE.Group();
    root.position.set(tile.gridX * TILE_WORLD_SIZE, 0, tile.gridZ * TILE_WORLD_SIZE);

    const { mesh: groundMesh, geo: groundGeo } = this.createBlendedGroundMesh(tile, neighbors);
    root.add(groundMesh);

    const rockMat = TileAssetPool.matRockSlate;
    const mossMat = TileAssetPool.matRockMoss;
    const waterMat = TileAssetPool.matWater;

    // Towering northern cliff massif
    const cliff = new THREE.Mesh(new THREE.DodecahedronGeometry(11.5, 1), rockMat);
    cliff.position.set(0, 4.2, -5.0);
    cliff.scale.set(1.45, 1.15, 0.95);
    cliff.castShadow = true;
    cliff.receiveShadow = true;

    const shoulderL = new THREE.Mesh(new THREE.DodecahedronGeometry(7.0, 0), mossMat);
    shoulderL.position.set(-12.5, 2.2, 1.5);
    shoulderL.castShadow = true;
    const shoulderR = new THREE.Mesh(new THREE.DodecahedronGeometry(7.0, 0), mossMat);
    shoulderR.position.set(12.5, 2.2, 1.5);
    shoulderR.castShadow = true;

    // Animated rushing waterfall sheet & splash basin
    const cascade = new THREE.Mesh(
      new THREE.BoxGeometry(10.5, 9.6, 1.8),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.9,
        transparent: true,
        opacity: 0.78,
        roughness: 0.15,
      })
    );
    cascade.position.set(0, 4.8, 3.2);

    const pool = new THREE.Mesh(new THREE.CylinderGeometry(12.2, 13.0, 0.16, 28), waterMat);
    pool.position.set(0, 0.08, 7.5);
    pool.receiveShadow = true;

    const foamRing = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 7.6, 24),
      new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.55,
      })
    );
    foamRing.rotation.x = -Math.PI / 2;
    foamRing.position.set(0, 0.2, 5.2);

    let edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(tile, neighbors, deckId);
    root.add(cliff, shoulderL, shoulderR, cascade, pool, foamRing, edgeGroup);

    return {
      root,
      restitch: (latestTile: TileData, latestNeighbors: NeighborMap) => {
        EdgeBlendingSolver.applyBlendedTerrainColors(groundGeo, latestTile, latestNeighbors, deckId);
        root.remove(edgeGroup);
        EdgeBlendingSolver.disposeEdgeGroup(edgeGroup);
        edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(latestTile, latestNeighbors, deckId);
        root.add(edgeGroup);
      },
      update: (elapsed: number) => {
        cascade.scale.x = 1 + Math.sin(elapsed * 7.5) * 0.04;
        foamRing.scale.setScalar(1 + Math.sin(elapsed * 5.0) * 0.14);
        (foamRing.material as THREE.MeshBasicMaterial).opacity = 0.42 + Math.sin(elapsed * 4.2) * 0.16;
        pool.rotation.y = elapsed * 0.18;
      },
      dispose: () => {
        EdgeBlendingSolver.disposeEdgeGroup(edgeGroup);
        groundGeo.dispose();
        disposeTileOwnedResources(root, getSharedSceneMaterials());
      },
    };
  }

  private static buildDrawbridgeTile(
    tile: TileData,
    neighbors: NeighborMap,
    deckId: DeckThemeId
  ): AnimatedTileProps {
    const root = new THREE.Group();
    root.position.set(tile.gridX * TILE_WORLD_SIZE, 0, tile.gridZ * TILE_WORLD_SIZE);

    const { mesh: groundMesh, geo: groundGeo } = this.createBlendedGroundMesh(tile, neighbors, deckId);
    root.add(groundMesh);

    const wallMat = TileAssetPool.matWall;
    const bronzeMat = TileAssetPool.matBronze;
    const woodMat = TileAssetPool.matWood;

    // Dark stepped chasm channel running N-S underneath the Iron Span (y = 0 -> -6)
    const chasm = new THREE.Mesh(
      new THREE.BoxGeometry(15.5, 0.3, TILE_WORLD_SIZE),
      new THREE.MeshBasicMaterial({ color: 0x05060b })
    );
    chasm.position.y = -5.85;
    root.add(chasm);
    for (const sx of [-7.9, 7.9]) {
      const cliffWall = new THREE.Mesh(new THREE.BoxGeometry(1.2, 6.0, TILE_WORLD_SIZE), wallMat);
      cliffWall.position.set(sx, -3.0, 0);
      cliffWall.receiveShadow = true;
      root.add(cliffWall);
    }

    // 4-Way Central Drawbridge Crucible: chamfered stone abutments + central ritual Crucible hub
    const abutmentW = new THREE.Mesh(new THREE.BoxGeometry(15.5, 0.44, 19.0), wallMat);
    abutmentW.position.set(-16.25, 0.2, 0);
    abutmentW.receiveShadow = true;
    const abutmentE = new THREE.Mesh(new THREE.BoxGeometry(15.5, 0.44, 19.0), wallMat);
    abutmentE.position.set(16.25, 0.2, 0);
    abutmentE.receiveShadow = true;
    const spurN = new THREE.Mesh(new THREE.BoxGeometry(19.0, 0.42, 15.5), wallMat);
    spurN.position.set(0, 0.18, -16.25);
    spurN.receiveShadow = true;
    const spurS = new THREE.Mesh(new THREE.BoxGeometry(19.0, 0.42, 15.5), wallMat);
    spurS.position.set(0, 0.18, 16.25);
    spurS.receiveShadow = true;

    // Chamfered bronze coping curbs & hinge brackets at x = ±8.4
    for (const hx of [-8.4, 8.4]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.56, 19.4), bronzeMat);
      curb.position.set(hx, 0.28, 0);
      root.add(curb);
      for (const hz of [-7.2, 0, 7.2]) {
        const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.85, 8), bronzeMat);
        hinge.rotation.x = Math.PI / 2;
        hinge.position.set(hx, 0.48, hz);
        root.add(hinge);
      }
    }

    const crucibleRing = new THREE.Mesh(
      new THREE.RingGeometry(9.6, 10.6, 40),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.48,
      })
    );
    crucibleRing.rotation.x = -Math.PI / 2;
    crucibleRing.position.y = 0.42;
    root.add(abutmentW, abutmentE, spurN, spurS, crucibleRing);

    // 4 Chamfered Corner Gatehouse Pylons with stepped octagonal plinths
    for (const [px, pz] of [
      [-13.2, -13.2],
      [13.2, -13.2],
      [-13.2, 13.2],
      [13.2, 13.2],
    ]) {
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.6, 0.48, 8), wallMat);
      plinth.rotation.y = Math.PI / 8;
      plinth.position.set(px, 0.24, pz);
      const pylon = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.2, 5.2, 8), wallMat);
      pylon.position.set(px, 2.6, pz);
      pylon.castShadow = true;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 1.8, 0.5, 8), bronzeMat);
      cap.position.set(px, 5.3, pz);
      root.add(plinth, pylon, cap);
    }

    // Two hinged Drawbridge Leaves hinged at x = -8.4 and x = +8.4 that swing down cleanly!
    const deckMat = woodMat.clone();
    const leafW = new THREE.Group();
    leafW.position.set(-8.4, 0.36, 0);
    const leafWMesh = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.48, 18.8), deckMat);
    leafWMesh.position.set(4.3, 0, 0);
    leafWMesh.castShadow = true;
    leafWMesh.receiveShadow = true;
    leafW.add(leafWMesh);

    const leafE = new THREE.Group();
    leafE.position.set(8.4, 0.36, 0);
    const leafEMesh = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.48, 18.8), deckMat);
    leafEMesh.position.set(-4.3, 0, 0);
    leafEMesh.castShadow = true;
    leafEMesh.receiveShadow = true;
    leafE.add(leafEMesh);

    // Cargo crates around the Crucible mooring ring: solid line-of-sight cover during extraction
    for (const obs of tile.obstacles) {
      if (obs.kind !== 'crate_stack') continue;
      const crates = this.buildObstacleMesh(obs, deckId, tile);
      crates.position.set(obs.x, 0, obs.z);
      crates.scale.setScalar(obs.scale || 1);
      root.add(crates);
    }

    // Sky-Zeppelin airship moored above (0,0) once the World Boss falls in Act 3!
    const builtZep = this.buildZeppelinAirship(bronzeMat);
    builtZep.group.visible = false;
    builtZep.group.position.y = 22.0;

    // Per-deck realm dressing for the (0,0) Crucible (mossy lanterns & briar arches, magma moat & chains, etc.)
    const crucibleDressing = createCrucibleDressing('drawbridge', deckId);

    root.add(leafW, leafE, builtZep.group, crucibleDressing.group);

    let edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(tile, neighbors, deckId);
    root.add(edgeGroup);

    return {
      root,
      restitch: (latestTile: TileData, latestNeighbors: NeighborMap) => {
        EdgeBlendingSolver.applyBlendedTerrainColors(groundGeo, latestTile, latestNeighbors, deckId);
        root.remove(edgeGroup);
        EdgeBlendingSolver.disposeEdgeGroup(edgeGroup);
        edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(latestTile, latestNeighbors, deckId);
        root.add(edgeGroup);
      },
      update: (elapsed: number, _latestTile: TileData, zeppelinOverCrucible = false, spineGates?: SpineGateState) => {
        crucibleDressing.update(elapsed);
        const drop = spineGates ? spineGates.drawbridgeDropProgress : 0;
        const raisedAngle = 1.24 * (1 - drop);
        leafW.rotation.z = raisedAngle;
        leafE.rotation.z = -raisedAngle;
        crucibleRing.scale.setScalar(1 + Math.sin(elapsed * 2.8) * 0.025);

        if (zeppelinOverCrucible) {
          builtZep.group.visible = true;
          const hoverY = 7.4 + Math.sin(elapsed * 1.8) * 0.42;
          builtZep.group.position.y += (hoverY - builtZep.group.position.y) * 0.08;
          builtZep.group.rotation.z = Math.sin(elapsed * 0.9) * 0.03;
          builtZep.propL.rotation.z = elapsed * 16;
          builtZep.propR.rotation.z = -elapsed * 16;
        } else {
          builtZep.group.visible = false;
          builtZep.group.position.y = 22.0;
        }
      },
      dispose: () => {
        crucibleDressing.dispose();
        EdgeBlendingSolver.disposeEdgeGroup(edgeGroup);
        groundGeo.dispose();
        disposeTileOwnedResources(root, getSharedSceneMaterials());
      },
    };
  }

  private static buildBossTransitionTile(
    tile: TileData,
    neighbors: NeighborMap,
    deckId: DeckThemeId
  ): AnimatedTileProps {
    const root = new THREE.Group();
    root.position.set(tile.gridX * TILE_WORLD_SIZE, 0, tile.gridZ * TILE_WORLD_SIZE);

    const { mesh: groundMesh, geo: groundGeo } = this.createBlendedGroundMesh(tile, neighbors);
    root.add(groundMesh);

    const wallMat = TileAssetPool.matWall;
    const bronzeMat = TileAssetPool.matBronze;

    // Crimson ritual boss circle in the center of BT
    const arenaRing = new THREE.Mesh(
      new THREE.RingGeometry(8.2, 9.4, 36),
      new THREE.MeshBasicMaterial({
        color: 0xd93829,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.62,
      })
    );
    arenaRing.rotation.x = -Math.PI / 2;
    arenaRing.position.y = 0.08;
    root.add(arenaRing);

    // Flanking stone pillars & N/E/S/W iron portcullises (retract in Act 3!)
    const gateMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.72,
      roughness: 0.35,
    });
    const gates: THREE.Mesh[] = [];
    const gatePlacements: Array<{ x: number; z: number; rotY: number }> = [
      { x: 0, z: -22.2, rotY: 0 },
      { x: 0, z: 22.2, rotY: 0 },
      { x: -22.2, z: 0, rotY: Math.PI / 2 },
      { x: 22.2, z: 0, rotY: Math.PI / 2 },
    ];
    for (const gp of gatePlacements) {
      const gate = new THREE.Mesh(new THREE.BoxGeometry(15.5, 4.2, 0.7), gateMat);
      gate.position.set(gp.x, 2.1, gp.z);
      gate.rotation.y = gp.rotY;
      gate.castShadow = true;
      gates.push(gate);
      root.add(gate);
    }

    for (const [px, pz] of [
      [-13, -13],
      [13, -13],
      [-13, 13],
      [13, 13],
    ]) {
      const col = WorldProps.createObject('pillar', undefined, deckId);
      col.position.set(px, 0, pz);
      col.rotation.y = px * 0.3 + pz * 0.2;
      col.scale.setScalar(1.6);
      root.add(col);
    }

    let edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(tile, neighbors, deckId);
    root.add(edgeGroup);

    return {
      root,
      restitch: (latestTile: TileData, latestNeighbors: NeighborMap) => {
        EdgeBlendingSolver.applyBlendedTerrainColors(groundGeo, latestTile, latestNeighbors, deckId);
        root.remove(edgeGroup);
        EdgeBlendingSolver.disposeEdgeGroup(edgeGroup);
        edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(latestTile, latestNeighbors, deckId);
        root.add(edgeGroup);
      },
      update: (elapsed: number, _latestTile: TileData, _zep?: boolean, spineGates?: SpineGateState) => {
        const unlocked = Boolean(spineGates?.bossTransitionUnlocked);
        const targetY = unlocked ? -2.4 : 2.1;
        for (const gate of gates) {
          gate.position.y += (targetY - gate.position.y) * 0.12;
          gate.visible = gate.position.y > -1.8;
        }
        arenaRing.scale.setScalar(1 + Math.sin(elapsed * 2.5) * 0.03);
      },
      dispose: () => {
        EdgeBlendingSolver.disposeEdgeGroup(edgeGroup);
        groundGeo.dispose();
        disposeTileOwnedResources(root, getSharedSceneMaterials());
      },
    };
  }

  private static buildZeppelinZoneTile(
    tile: TileData,
    neighbors: NeighborMap,
    deckId: DeckThemeId
  ): AnimatedTileProps {
    const root = new THREE.Group();
    root.position.set(tile.gridX * TILE_WORLD_SIZE, 0, tile.gridZ * TILE_WORLD_SIZE);

    const { mesh: groundMesh, geo: groundGeo } = this.createBlendedGroundMesh(tile, neighbors);
    root.add(groundMesh);

    const wallMat = TileAssetPool.matWall;
    const bronzeMat = TileAssetPool.matBronze;

    const mooringPad = new THREE.Mesh(
      new THREE.CylinderGeometry(14.5, 15.6, 0.28, 32),
      wallMat
    );
    mooringPad.position.y = 0.14;
    mooringPad.receiveShadow = true;

    const skyBeaconRing = new THREE.Mesh(
      new THREE.RingGeometry(10.0, 10.9, 36),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.7,
      })
    );
    skyBeaconRing.rotation.x = -Math.PI / 2;
    skyBeaconRing.position.y = 0.3;

    const braziers: THREE.Object3D[] = [];
    for (const [bx, bz] of [
      [-11.5, -11.5],
      [11.5, -11.5],
      [-11.5, 11.5],
      [11.5, 11.5],
    ]) {
      const brazier = SetPieces.create('brazier', deckId);
      brazier.group.position.set(bx, 0, bz);
      brazier.group.scale.setScalar(1.25);
      if (brazier.glow) braziers.push(brazier.glow);
      root.add(brazier.group);
    }

    // Cargo waiting for the airship: solid cover around the mooring pad
    for (const obs of tile.obstacles) {
      if (obs.kind !== 'crate_stack') continue;
      const crates = this.buildObstacleMesh(obs, deckId, tile);
      crates.position.set(obs.x, 0, obs.z);
      crates.scale.setScalar(obs.scale || 1);
      root.add(crates);
    }

    const builtZep = this.buildZeppelinAirship(bronzeMat);
    builtZep.group.visible = false;
    builtZep.group.position.y = 22.0;
    root.add(mooringPad, skyBeaconRing, builtZep.group);

    let edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(tile, neighbors, deckId);
    root.add(edgeGroup);

    return {
      root,
      restitch: (latestTile: TileData, latestNeighbors: NeighborMap) => {
        EdgeBlendingSolver.applyBlendedTerrainColors(groundGeo, latestTile, latestNeighbors, deckId);
        root.remove(edgeGroup);
        EdgeBlendingSolver.disposeEdgeGroup(edgeGroup);
        edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(latestTile, latestNeighbors, deckId);
        root.add(edgeGroup);
      },
      update: (elapsed: number, _latestTile: TileData, zeppelinOverZone = false) => {
        skyBeaconRing.scale.setScalar(1 + Math.sin(elapsed * 3.0) * 0.03);
        for (let i = 0; i < braziers.length; i++) {
          const f = 0.94 + Math.sin(elapsed * 10 + i * 1.4) * 0.1;
          braziers[i].scale.set(f, 1, f);
        }

        if (zeppelinOverZone) {
          builtZep.group.visible = true;
          const hoverY = 7.4 + Math.sin(elapsed * 1.8) * 0.42;
          builtZep.group.position.y += (hoverY - builtZep.group.position.y) * 0.08;
          builtZep.group.rotation.z = Math.sin(elapsed * 0.9) * 0.03;
          builtZep.propL.rotation.z = elapsed * 16;
          builtZep.propR.rotation.z = -elapsed * 16;
        } else {
          builtZep.group.visible = false;
          builtZep.group.position.y = 22.0;
        }
      },
      dispose: () => {
        EdgeBlendingSolver.disposeEdgeGroup(edgeGroup);
        groundGeo.dispose();
        disposeTileOwnedResources(root, getSharedSceneMaterials());
      },
    };
  }
}
