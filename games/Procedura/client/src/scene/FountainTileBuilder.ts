import * as THREE from 'three';
import { ObstacleData, TILE_WORLD_SIZE, TileData } from '../../../shared/protocol';
import { PainterlyTextures } from '../art/PainterlyTextures';
import { EdgeBlendingSolver, NeighborMap } from './EdgeBlendingSolver';
import { TileAssetPool } from './TileAssetPool';

export interface AnimatedTileProps {
  root: THREE.Group;
  restitch: (tileData: TileData, neighbors: NeighborMap) => void;
  update: (elapsed: number, tileData: TileData, zeppelinOverFountain?: boolean) => void;
}

export class FountainTileBuilder {
  public static build(tile: TileData, neighbors: NeighborMap): AnimatedTileProps {
    TileAssetPool.ensureInit();
    if (tile.biome === 'fountain') {
      return this.buildFountainTile(tile, neighbors);
    }
    return this.buildBiomeTile(tile, neighbors);
  }

  private static createBlendedGroundMesh(
    tile: TileData,
    neighbors: NeighborMap
  ): { mesh: THREE.Mesh; geo: THREE.PlaneGeometry } {
    const geo = new THREE.PlaneGeometry(TILE_WORLD_SIZE, TILE_WORLD_SIZE, 16, 16);
    geo.rotateX(-Math.PI / 2);
    EdgeBlendingSolver.applyBlendedTerrainColors(geo, tile, neighbors);

    const mesh = new THREE.Mesh(geo, TileAssetPool.matTerrainBlended);
    mesh.position.y = 0;
    mesh.receiveShadow = true;
    return { mesh, geo };
  }

  private static buildFountainTile(
    tile: TileData,
    neighbors: NeighborMap
  ): AnimatedTileProps {
    const root = new THREE.Group();
    root.position.set(tile.gridX * TILE_WORLD_SIZE, 0, tile.gridZ * TILE_WORLD_SIZE);

    const wallMat = TileAssetPool.matWall;
    const bronzeMat = TileAssetPool.matBronze;

    // 1. Blended 48x48 Organic Ground Plane (feathers smoothly into all 4 starting cross arms!)
    const { mesh: groundMesh, geo: groundGeo } = this.createBlendedGroundMesh(tile, neighbors);
    root.add(groundMesh);

    // Sculpted Sanctum Stone Courtyard Overlay (painterly flagstone hub at center)
    const plazaMat = new THREE.MeshStandardMaterial({
      map: PainterlyTextures.getBiomeFloorTexture('fountain'),
      roughness: 0.86,
      metalness: 0.08,
    });
    const plazaRing = new THREE.Mesh(
      new THREE.CylinderGeometry(14.5, 15.4, 0.14, 24),
      plazaMat
    );
    plazaRing.position.y = 0.02;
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
    innerInlay.position.y = 0.11;
    root.add(innerInlay);

    // 4 Corner Sanctuary Bastions (tucked cleanly into ±19.2 corners of 48x48 footprint)
    const cornerPositions: [number, number][] = [
      [-19.2, -19.2],
      [19.2, -19.2],
      [-19.2, 19.2],
      [19.2, 19.2],
    ];
    for (const [cx, cz] of cornerPositions) {
      const bastion = new THREE.Mesh(new THREE.BoxGeometry(8.2, 2.8, 8.2), wallMat);
      bastion.position.set(cx, 1.3, cz);
      bastion.castShadow = true;
      bastion.receiveShadow = true;

      const cap = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.3, 8.6), bronzeMat);
      cap.position.set(cx, 2.75, cz);
      root.add(bastion, cap);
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

    const crystalSpire = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.62, 0),
      new THREE.MeshStandardMaterial({
        color: 0x72f2eb,
        emissive: 0x35b8c4,
        emissiveIntensity: 1.6,
        roughness: 0.15,
      })
    );
    crystalSpire.position.y = 3.65;

    const fountainLight = new THREE.PointLight(0x5fd9e6, 3.2, 26, 1.4);
    fountainLight.position.set(0, 4.2, 0);

    fountainGroup.add(
      outerRim,
      bronzeTrim,
      waterDisc,
      spireBase,
      upperBowl,
      crystalSpire,
      fountainLight
    );
    root.add(fountainGroup);

    // 4 Corner Torchlight Braziers (scaled to ±8.6)
    const brazierCoords: [number, number][] = [
      [-8.6, -8.6],
      [8.6, -8.6],
      [-8.6, 8.6],
      [8.6, 8.6],
    ];
    const flames: THREE.Mesh[] = [];
    const brazierLights: THREE.PointLight[] = [];

    for (const [bx, bz] of brazierCoords) {
      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 1.4, 10), wallMat);
      pedestal.position.set(bx, 0.7, bz);
      pedestal.castShadow = true;

      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.42, 0.44, 12), bronzeMat);
      bowl.position.set(bx, 1.52, bz);

      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.42, 0.95, 8),
        new THREE.MeshStandardMaterial({
          color: 0xffb84d,
          emissive: 0xf57418,
          emissiveIntensity: 2.1,
          roughness: 0.2,
        })
      );
      flame.position.set(bx, 2.08, bz);
      flames.push(flame);

      const light = new THREE.PointLight(0xf59536, 2.8, 22, 1.5);
      light.position.set(bx, 2.7, bz);
      brazierLights.push(light);

      root.add(pedestal, bowl, flame, light);
    }

    // Organic Edge Stitching Container (updates live when neighbors connect!)
    let edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(tile, neighbors);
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
        const prop = this.buildObstacleMesh(obs);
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

    return {
      root,
      restitch: (latestTile: TileData, latestNeighbors: NeighborMap) => {
        EdgeBlendingSolver.applyBlendedTerrainColors(groundGeo, latestTile, latestNeighbors);
        root.remove(edgeGroup);
        edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(latestTile, latestNeighbors);
        root.add(edgeGroup);
      },
      update: (elapsed: number, latestTile: TileData, zeppelinOverFountain = false) => {
        rebuildDynamicObstacles(latestTile.obstacles);

        crystalSpire.rotation.y = elapsed * 1.1;
        crystalSpire.position.y = 3.65 + Math.sin(elapsed * 2.4) * 0.16;
        waterDisc.rotation.y = elapsed * 0.25;

        for (let i = 0; i < flames.length; i++) {
          const flicker = 0.92 + Math.sin(elapsed * 9 + i * 1.7) * 0.12;
          flames[i].scale.set(flicker, 0.9 + Math.cos(elapsed * 11 + i) * 0.16, flicker);
          brazierLights[i].intensity = 2.6 + Math.sin(elapsed * 8 + i * 2.1) * 0.4;
        }

        chestBuild.update(elapsed, latestTile.chestOpened);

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
    };
  }

  private static buildBiomeTile(
    tile: TileData,
    neighbors: NeighborMap
  ): AnimatedTileProps {
    const root = new THREE.Group();
    root.position.set(tile.gridX * TILE_WORLD_SIZE, 0, tile.gridZ * TILE_WORLD_SIZE);

    // 1. Subdivided 48x48 Vertex-Blended Organic Terrain (NO bronze rectangular border, NO boxy walls!)
    const { mesh: groundMesh, geo: groundGeo } = this.createBlendedGroundMesh(tile, neighbors);
    root.add(groundMesh);

    // 2. Organic Neighbor-Stitched Edge Transitions & Natural Borders
    let edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(tile, neighbors);
    root.add(edgeGroup);

    // 3. Deterministic Card Obstacles & Landmarks
    const obstacleContainer = new THREE.Group();
    root.add(obstacleContainer);
    let lastObstacleSig = '';

    const rebuildObstacles = (obstacles: ObstacleData[]) => {
      const sig = obstacles.map((o) => o.id).join(',');
      if (sig === lastObstacleSig) return;
      lastObstacleSig = sig;
      while (obstacleContainer.children.length > 0) {
        obstacleContainer.remove(obstacleContainer.children[0]);
      }
      for (const obs of obstacles) {
        const prop = this.buildObstacleMesh(obs);
        prop.position.set(obs.x, 0, obs.z);
        prop.scale.setScalar(obs.scale || 1);
        obstacleContainer.add(prop);
      }
    };
    rebuildObstacles(tile.obstacles);

    // 4. Waystone Exploration Chest
    const chestBuild = this.buildExplorationChest(tile.chestX, tile.chestZ);
    if (tile.chestId) {
      root.add(chestBuild.group);
    }

    return {
      root,
      restitch: (latestTile: TileData, latestNeighbors: NeighborMap) => {
        EdgeBlendingSolver.applyBlendedTerrainColors(groundGeo, latestTile, latestNeighbors);
        root.remove(edgeGroup);
        edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(latestTile, latestNeighbors);
        root.add(edgeGroup);
      },
      update: (elapsed: number, latestTile: TileData) => {
        rebuildObstacles(latestTile.obstacles);
        chestBuild.update(elapsed, latestTile.chestOpened);
      },
    };
  }

  private static buildObstacleMesh(obs: ObstacleData): THREE.Group {
    const g = new THREE.Group();

    if (obs.kind === 'tree') {
      const trunk = new THREE.Mesh(TileAssetPool.geoTrunk, TileAssetPool.matBark);
      trunk.position.y = 1.4;
      trunk.castShadow = true;

      const crown1 = new THREE.Mesh(TileAssetPool.geoCrownBig, TileAssetPool.matFoliageDeep);
      crown1.position.set(0, 3.45, 0);
      crown1.castShadow = true;

      const crown2 = new THREE.Mesh(TileAssetPool.geoCrownSmall, TileAssetPool.matFoliageBright);
      crown2.position.set(0.85, 2.85, 0.55);
      crown2.castShadow = true;

      g.add(trunk, crown1, crown2);
    } else if (obs.kind === 'stalagmite') {
      const spireMain = new THREE.Mesh(TileAssetPool.geoCliffSpire, TileAssetPool.matRockSlate);
      spireMain.position.y = 2.0;
      spireMain.castShadow = true;

      const crystal = new THREE.Mesh(TileAssetPool.geoCrystal, TileAssetPool.matCavernCrystal);
      crystal.position.set(0.75, 0.85, 0.45);
      g.add(spireMain, crystal);
    } else if (obs.kind === 'market_stall') {
      const counter = new THREE.Mesh(
        new THREE.BoxGeometry(3.0, 1.25, 1.75),
        TileAssetPool.matWood
      );
      counter.position.y = 0.62;
      counter.castShadow = true;

      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(3.3, 0.22, 2.1),
        TileAssetPool.matCrimson
      );
      roof.position.set(0, 2.6, 0);
      roof.rotation.x = 0.16;
      roof.castShadow = true;

      const poleL = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.09, 2.55, 6),
        TileAssetPool.matWood
      );
      poleL.position.set(-1.35, 1.28, -0.7);
      const poleR = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.09, 2.55, 6),
        TileAssetPool.matWood
      );
      poleR.position.set(1.35, 1.28, -0.7);

      g.add(counter, roof, poleL, poleR);
    } else if (obs.kind === 'statue') {
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(1.9, 1.15, 1.9),
        TileAssetPool.matWall
      );
      base.position.y = 0.57;
      base.castShadow = true;

      const figure = new THREE.Mesh(
        new THREE.CylinderGeometry(0.5, 0.62, 2.35, 8),
        TileAssetPool.matBronze
      );
      figure.position.y = 2.32;
      figure.castShadow = true;

      const helm = new THREE.Mesh(
        new THREE.SphereGeometry(0.42, 10, 10),
        TileAssetPool.matBronze
      );
      helm.position.y = 3.72;
      g.add(base, figure, helm);
    } else if (obs.kind === 'brazier') {
      const stand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.52, 0.68, 1.35, 10),
        TileAssetPool.matWall
      );
      stand.position.y = 0.67;
      stand.castShadow = true;

      const bowl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.7, 0.42, 0.42, 12),
        TileAssetPool.matBronze
      );
      bowl.position.y = 1.48;

      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.38, 0.9, 8),
        TileAssetPool.matLanternGlow
      );
      flame.position.y = 2.02;
      g.add(stand, bowl, flame);
    } else if (obs.kind === 'rubble') {
      const mainRock = new THREE.Mesh(TileAssetPool.geoBoulder, TileAssetPool.matRockMoss);
      mainRock.position.y = 0.85;
      mainRock.scale.set(1.15, 0.72, 1.05);
      mainRock.castShadow = true;
      const sideRock = new THREE.Mesh(TileAssetPool.geoBoulder, TileAssetPool.matRockSlate);
      sideRock.position.set(0.85, 0.52, 0.5);
      sideRock.scale.setScalar(0.58);
      g.add(mainRock, sideRock);
    } else if (obs.kind === 'glacial_pillar') {
      const iceMat = new THREE.MeshStandardMaterial({
        color: 0x7dd3fc,
        emissive: 0x0284c7,
        emissiveIntensity: 0.9,
        roughness: 0.15,
        metalness: 0.25,
      });
      const spire = new THREE.Mesh(new THREE.ConeGeometry(1.45, 3.6, 6), iceMat);
      spire.position.y = 1.8;
      spire.castShadow = true;
      g.add(spire);
    } else if (obs.kind === 'flame_wall') {
      const fireMat = new THREE.MeshStandardMaterial({
        color: 0xf97316,
        emissive: 0xea580c,
        emissiveIntensity: 1.8,
        roughness: 0.2,
      });
      const wall = new THREE.Mesh(new THREE.BoxGeometry(3.1, 1.9, 0.85), fireMat);
      wall.position.y = 0.95;
      g.add(wall);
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
      const beam1 = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.38, 0.38), TileAssetPool.matWood);
      beam1.position.y = 0.72;
      beam1.rotation.z = 0.25;
      const beam2 = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.38, 0.38), TileAssetPool.matWood);
      beam2.position.y = 0.72;
      beam2.rotation.z = -0.25;
      const post = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.25, 0.75), TileAssetPool.matWood);
      post.position.y = 0.62;
      post.castShadow = true;
      g.add(post, beam1, beam2);
    } else {
      const pillar = new THREE.Mesh(TileAssetPool.geoPillar, TileAssetPool.matWall);
      pillar.position.y = 1.55;
      pillar.castShadow = true;
      g.add(pillar);
    }

    return g;
  }

  private static buildExplorationChest(
    chestX: number,
    chestZ: number
  ): {
    group: THREE.Group;
    update: (elapsed: number, opened: boolean) => void;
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

    group.add(base, trim, lidPivot, beacon, promptRing);

    return {
      group,
      update: (elapsed: number, opened: boolean) => {
        if (opened) {
          lidPivot.rotation.x = -1.15;
          beacon.visible = false;
          promptRing.visible = false;
        } else {
          lidPivot.rotation.x = 0;
          beacon.visible = true;
          promptRing.visible = true;
          beacon.rotation.y = elapsed * 2.2;
          beacon.position.y = 2.05 + Math.sin(elapsed * 3.5) * 0.22;
          promptRing.scale.setScalar(1 + Math.sin(elapsed * 4) * 0.06);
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

    return { group, propL, propR };
  }
}
