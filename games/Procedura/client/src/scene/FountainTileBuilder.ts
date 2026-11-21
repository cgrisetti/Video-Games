import * as THREE from 'three';
import { CardinalDir, ObstacleData, TILE_WORLD_SIZE, TileData } from '../../../shared/protocol';
import { PainterlyTextures } from '../art/PainterlyTextures';

export interface AnimatedTileProps {
  root: THREE.Group;
  update: (elapsed: number, tileData: TileData, zeppelinOverFountain?: boolean) => void;
}

export class FountainTileBuilder {
  public static build(tile: TileData): AnimatedTileProps {
    if (tile.biome === 'fountain') {
      return this.buildFountainTile(tile);
    }
    return this.buildBiomeTile(tile);
  }

  private static buildFountainTile(tile: TileData): AnimatedTileProps {
    const root = new THREE.Group();
    root.position.set(tile.gridX * TILE_WORLD_SIZE, 0, tile.gridZ * TILE_WORLD_SIZE);

    const flagstoneTex = PainterlyTextures.getBiomeFloorTexture('fountain');
    const masonryTex = PainterlyTextures.getMossyMasonryTexture();
    const waterTex = PainterlyTextures.getFountainWaterTexture();

    const floorMat = new THREE.MeshStandardMaterial({
      map: flagstoneTex,
      roughness: 0.85,
      metalness: 0.08,
    });

    const wallMat = new THREE.MeshStandardMaterial({
      map: masonryTex,
      roughness: 0.88,
      metalness: 0.06,
    });

    const bronzeMat = new THREE.MeshStandardMaterial({
      color: 0xc29246,
      roughness: 0.38,
      metalness: 0.68,
    });

    const crimsonMat = new THREE.MeshStandardMaterial({
      color: 0x99261e,
      roughness: 0.72,
    });

    // Cross-shaped floor (+ shape)
    const nsFloor = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.4, 24), floorMat);
    nsFloor.position.y = -0.2;
    nsFloor.receiveShadow = true;

    const ewFloor = new THREE.Mesh(new THREE.BoxGeometry(24, 0.4, 8.4), floorMat);
    ewFloor.position.y = -0.195;
    ewFloor.receiveShadow = true;

    const centerPlaza = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.42, 11.2), floorMat);
    centerPlaza.position.y = -0.19;
    centerPlaza.receiveShadow = true;
    root.add(nsFloor, ewFloor, centerPlaza);

    // 4 Corner Bastions
    const cornerPositions: [number, number][] = [
      [-8.3, -8.3],
      [8.3, -8.3],
      [-8.3, 8.3],
      [8.3, 8.3],
    ];
    for (const [cx, cz] of cornerPositions) {
      const bastion = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.5, 7.2), wallMat);
      bastion.position.set(cx, 1.05, cz);
      bastion.castShadow = true;
      bastion.receiveShadow = true;

      const cap = new THREE.Mesh(new THREE.BoxGeometry(7.5, 0.25, 7.5), bronzeMat);
      cap.position.set(cx, 2.35, cz);
      root.add(bastion, cap);
    }

    // Central Stone Fountain of Renewal
    const fountainGroup = new THREE.Group();
    const outerRim = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.45, 0.85, 24), wallMat);
    outerRim.position.y = 0.42;
    outerRim.castShadow = true;
    outerRim.receiveShadow = true;

    const bronzeTrim = new THREE.Mesh(new THREE.TorusGeometry(2.32, 0.1, 10, 28), bronzeMat);
    bronzeTrim.rotation.x = Math.PI / 2;
    bronzeTrim.position.y = 0.85;

    const waterDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(2.12, 2.12, 0.1, 24),
      new THREE.MeshStandardMaterial({
        map: waterTex,
        emissive: 0x1c6e7d,
        emissiveIntensity: 0.65,
        roughness: 0.18,
      })
    );
    waterDisc.position.y = 0.78;

    const spireBase = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, 1.7, 12), wallMat);
    spireBase.position.y = 1.1;
    spireBase.castShadow = true;

    const upperBowl = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 0.45, 0.42, 16), bronzeMat);
    upperBowl.position.y = 1.98;

    const crystalSpire = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 0),
      new THREE.MeshStandardMaterial({
        color: 0x72f2eb,
        emissive: 0x35b8c4,
        emissiveIntensity: 1.5,
        roughness: 0.15,
      })
    );
    crystalSpire.position.y = 2.65;

    const fountainLight = new THREE.PointLight(0x5fd9e6, 2.4, 14, 1.5);
    fountainLight.position.set(0, 2.8, 0);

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

    // 4 Corner Torchlight Braziers
    const brazierCoords: [number, number][] = [
      [-4.4, -4.4],
      [4.4, -4.4],
      [-4.4, 4.4],
      [4.4, 4.4],
    ];
    const flames: THREE.Mesh[] = [];
    const brazierLights: THREE.PointLight[] = [];

    for (const [bx, bz] of brazierCoords) {
      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 1.15, 10), wallMat);
      pedestal.position.set(bx, 0.57, bz);
      pedestal.castShadow = true;

      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.32, 0.35, 12), bronzeMat);
      bowl.position.set(bx, 1.25, bz);

      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.32, 0.75, 8),
        new THREE.MeshStandardMaterial({
          color: 0xffb84d,
          emissive: 0xf57418,
          emissiveIntensity: 2.0,
          roughness: 0.2,
        })
      );
      flame.position.set(bx, 1.68, bz);
      flames.push(flame);

      const light = new THREE.PointLight(0xf59536, 2.2, 13, 1.6);
      light.position.set(bx, 2.1, bz);
      brazierLights.push(light);

      root.add(pedestal, bowl, flame, light);
    }

    // 4 Orthogonal Exit Archway Pillars
    const archConfigs: { x: number; z: number; rotY: number }[] = [
      { x: 0, z: -11.5, rotY: 0 },
      { x: 0, z: 11.5, rotY: Math.PI },
      { x: 11.5, z: 0, rotY: Math.PI / 2 },
      { x: -11.5, z: 0, rotY: -Math.PI / 2 },
    ];

    for (const cfg of archConfigs) {
      const archGroup = new THREE.Group();
      archGroup.position.set(cfg.x, 0, cfg.z);
      archGroup.rotation.y = cfg.rotY;

      const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.85, 3.2, 0.85), wallMat);
      leftPillar.position.set(-3.7, 1.6, 0);
      leftPillar.castShadow = true;

      const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(0.85, 3.2, 0.85), wallMat);
      rightPillar.position.set(3.7, 1.6, 0);
      rightPillar.castShadow = true;

      const leftBanner = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.45, 0.08), crimsonMat);
      leftBanner.position.set(-3.7, 1.85, 0.46);
      const rightBanner = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.45, 0.08), crimsonMat);
      rightBanner.position.set(3.7, 1.85, 0.46);

      archGroup.add(leftPillar, rightPillar, leftBanner, rightBanner);
      root.add(archGroup);
    }

    // Dynamic Obstacles container (e.g. Glacial Pillar, Flame Wall, Iron Banner, Barricade placed on Fountain)
    const dynamicObsContainer = new THREE.Group();
    root.add(dynamicObsContainer);
    let lastDynamicCount = 5;

    const rebuildDynamicObstacles = (obstacles: ObstacleData[]) => {
      while (dynamicObsContainer.children.length > 0) {
        dynamicObsContainer.remove(dynamicObsContainer.children[0]);
      }
      for (const obs of obstacles) {
        if (obs.id === 'fountain_center' || obs.id.startsWith('brazier_')) continue;
        const prop = this.buildObstacleMesh(obs, wallMat, bronzeMat);
        prop.position.set(obs.x, 0, obs.z);
        prop.scale.setScalar(obs.scale || 1);
        dynamicObsContainer.add(prop);
      }
      lastDynamicCount = obstacles.length;
    };

    // Exploration Waystone Chest on the Fountain Tile
    const chestBuild = this.buildExplorationChest(tile.chestX, tile.chestZ);
    if (tile.chestId) {
      root.add(chestBuild.group);
    }

    // Reverse-Dungeon Extraction Zeppelin descending directly over the Central Fountain!
    const builtZep = this.buildZeppelinAirship(bronzeMat);
    builtZep.group.visible = false;
    builtZep.group.position.y = 14.0;
    root.add(builtZep.group);

    return {
      root,
      update: (elapsed: number, latestTile: TileData, zeppelinOverFountain = false) => {
        if (latestTile.obstacles.length !== lastDynamicCount) {
          rebuildDynamicObstacles(latestTile.obstacles);
        }

        crystalSpire.rotation.y = elapsed * 1.1;
        crystalSpire.position.y = 2.65 + Math.sin(elapsed * 2.4) * 0.12;
        waterDisc.rotation.y = elapsed * 0.25;

        for (let i = 0; i < flames.length; i++) {
          const flicker = 0.92 + Math.sin(elapsed * 9 + i * 1.7) * 0.12;
          flames[i].scale.set(flicker, 0.9 + Math.cos(elapsed * 11 + i) * 0.16, flicker);
          brazierLights[i].intensity = 2.0 + Math.sin(elapsed * 8 + i * 2.1) * 0.35;
        }

        chestBuild.update(elapsed, latestTile.chestOpened);

        if (zeppelinOverFountain) {
          builtZep.group.visible = true;
          const hoverY = 5.4 + Math.sin(elapsed * 1.8) * 0.32;
          builtZep.group.position.y += (hoverY - builtZep.group.position.y) * 0.08;
          builtZep.group.rotation.z = Math.sin(elapsed * 0.9) * 0.03;
          builtZep.propL.rotation.z = elapsed * 16;
          builtZep.propR.rotation.z = -elapsed * 16;
        } else {
          builtZep.group.visible = false;
          builtZep.group.position.y = 14.0;
        }
      },
    };
  }

  private static buildBiomeTile(tile: TileData): AnimatedTileProps {
    const root = new THREE.Group();
    root.position.set(tile.gridX * TILE_WORLD_SIZE, 0, tile.gridZ * TILE_WORLD_SIZE);

    const floorTex = PainterlyTextures.getBiomeFloorTexture(tile.biome);
    const masonryTex = PainterlyTextures.getMossyMasonryTexture();

    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.88,
      metalness: 0.06,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      map: masonryTex,
      roughness: 0.88,
      metalness: 0.06,
    });
    const bronzeMat = new THREE.MeshStandardMaterial({
      color: 0xc29246,
      roughness: 0.38,
      metalness: 0.68,
    });

    // 24x24 Modular Board Tile Base
    const baseSlab = new THREE.Mesh(new THREE.BoxGeometry(23.7, 0.4, 23.7), floorMat);
    baseSlab.position.y = -0.2;
    baseSlab.receiveShadow = true;
    root.add(baseSlab);

    // Collapsing Abyssal Hazard Fog overlay (visible when outer tile is corrupted during Minute 10 Extraction)
    const hazardFogMat = new THREE.MeshBasicMaterial({
      color: 0x9333ea,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
    });
    const hazardFogPlane = new THREE.Mesh(new THREE.PlaneGeometry(23.2, 23.2), hazardFogMat);
    hazardFogPlane.rotation.x = -Math.PI / 2;
    hazardFogPlane.position.y = 0.14;
    hazardFogPlane.visible = false;
    root.add(hazardFogPlane);

    // Bronze board-tile border bevel
    const borderEdges: [number, number, number, number][] = [
      [0, -11.82, 23.8, 0.16],
      [0, 11.82, 23.8, 0.16],
      [-11.82, 0, 0.16, 23.8],
      [11.82, 0, 0.16, 23.8],
    ];
    for (const [bx, bz, bw, bd] of borderEdges) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.12, bd), bronzeMat);
      trim.position.set(bx, 0.02, bz);
      root.add(trim);
    }

    // Perimeter Walls on N, E, S, W
    const sides: { dir: CardinalDir; x: number; z: number; rotY: number }[] = [
      { dir: 'N', x: 0, z: -11.55, rotY: 0 },
      { dir: 'S', x: 0, z: 11.55, rotY: Math.PI },
      { dir: 'E', x: 11.55, z: 0, rotY: Math.PI / 2 },
      { dir: 'W', x: -11.55, z: 0, rotY: -Math.PI / 2 },
    ];

    for (const side of sides) {
      const wallGroup = new THREE.Group();
      wallGroup.position.set(side.x, 0, side.z);
      wallGroup.rotation.y = side.rotY;

      if (tile.exits.includes(side.dir)) {
        const leftWing = new THREE.Mesh(new THREE.BoxGeometry(7.5, 2.2, 0.8), wallMat);
        leftWing.position.set(-8.0, 1.1, 0);
        leftWing.castShadow = true;
        leftWing.receiveShadow = true;

        const rightWing = new THREE.Mesh(new THREE.BoxGeometry(7.5, 2.2, 0.8), wallMat);
        rightWing.position.set(8.0, 1.1, 0);
        rightWing.castShadow = true;
        rightWing.receiveShadow = true;

        const postL = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.85, 0.95), wallMat);
        postL.position.set(-4.1, 1.42, 0);
        postL.castShadow = true;
        const postR = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.85, 0.95), wallMat);
        postR.position.set(4.1, 1.42, 0);
        postR.castShadow = true;

        wallGroup.add(leftWing, rightWing, postL, postR);
      } else {
        const fullWall = new THREE.Mesh(new THREE.BoxGeometry(23.5, 2.35, 0.85), wallMat);
        fullWall.position.set(0, 1.17, 0);
        fullWall.castShadow = true;
        fullWall.receiveShadow = true;
        wallGroup.add(fullWall);
      }

      root.add(wallGroup);
    }

    // Build Procedural Biome Obstacles
    const obstacleContainer = new THREE.Group();
    root.add(obstacleContainer);
    let renderedObstacleCount = -1;

    const rebuildObstacles = (obstacles: ObstacleData[]) => {
      while (obstacleContainer.children.length > 0) {
        obstacleContainer.remove(obstacleContainer.children[0]);
      }
      for (const obs of obstacles) {
        const prop = this.buildObstacleMesh(obs, wallMat, bronzeMat);
        prop.position.set(obs.x, 0, obs.z);
        prop.scale.setScalar(obs.scale || 1);
        obstacleContainer.add(prop);
      }
      renderedObstacleCount = obstacles.length;
    };
    rebuildObstacles(tile.obstacles);

    // Exploration Chest
    const chestBuild = this.buildExplorationChest(tile.chestX, tile.chestZ);
    if (tile.chestId) {
      root.add(chestBuild.group);
    }

    return {
      root,
      update: (elapsed: number, latestTile: TileData) => {
        if (latestTile.obstacles.length !== renderedObstacleCount) {
          rebuildObstacles(latestTile.obstacles);
        }
        chestBuild.update(elapsed, latestTile.chestOpened);

        if (latestTile.corrupted) {
          hazardFogPlane.visible = true;
          hazardFogMat.opacity = 0.22 + Math.sin(elapsed * 4) * 0.08;
        } else {
          hazardFogPlane.visible = false;
        }
      },
    };
  }

  private static buildObstacleMesh(
    obs: ObstacleData,
    wallMat: THREE.Material,
    bronzeMat: THREE.Material
  ): THREE.Group {
    const g = new THREE.Group();

    if (obs.kind === 'tree') {
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3320, roughness: 0.9 });
      const foliageMat = new THREE.MeshStandardMaterial({ color: 0x264d29, roughness: 0.82 });
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.65, 2.2, 8), trunkMat);
      trunk.position.y = 1.1;
      trunk.castShadow = true;

      const crown1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.45, 1), foliageMat);
      crown1.position.set(0, 2.75, 0);
      crown1.castShadow = true;

      const crown2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.1, 1), foliageMat);
      crown2.position.set(0.55, 2.25, 0.4);
      crown2.castShadow = true;

      g.add(trunk, crown1, crown2);
    } else if (obs.kind === 'stalagmite') {
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x3a4352, roughness: 0.85 });
      const spireMain = new THREE.Mesh(new THREE.ConeGeometry(0.95, 3.1, 7), rockMat);
      spireMain.position.y = 1.55;
      spireMain.castShadow = true;

      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.35, 0),
        new THREE.MeshStandardMaterial({
          color: 0x55e6c1,
          emissive: 0x209e7f,
          emissiveIntensity: 1.2,
        })
      );
      crystal.position.set(0.55, 0.65, 0.3);
      g.add(spireMain, crystal);
    } else if (obs.kind === 'market_stall') {
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x5e3c1e, roughness: 0.85 });
      const canopyMat = new THREE.MeshStandardMaterial({ color: 0x9c2b23, roughness: 0.75 });
      const counter = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.0, 1.35), woodMat);
      counter.position.y = 0.5;
      counter.castShadow = true;

      const roof = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.18, 1.6), canopyMat);
      roof.position.set(0, 2.15, 0);
      roof.rotation.x = 0.16;
      roof.castShadow = true;

      const poleL = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.1, 6), woodMat);
      poleL.position.set(-1.05, 1.05, -0.55);
      const poleR = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.1, 6), woodMat);
      poleR.position.set(1.05, 1.05, -0.55);

      g.add(counter, roof, poleL, poleR);
    } else if (obs.kind === 'statue') {
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.9, 1.4), wallMat);
      base.position.y = 0.45;
      base.castShadow = true;

      const figure = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.48, 1.85, 8), bronzeMat);
      figure.position.y = 1.82;
      figure.castShadow = true;

      const helm = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 10), bronzeMat);
      helm.position.y = 2.95;
      g.add(base, figure, helm);
    } else if (obs.kind === 'brazier') {
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.56, 1.15, 10), wallMat);
      stand.position.y = 0.57;
      stand.castShadow = true;

      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.34, 0.34, 12), bronzeMat);
      bowl.position.y = 1.24;

      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.3, 0.7, 8),
        new THREE.MeshStandardMaterial({
          color: 0xffb84d,
          emissive: 0xf57418,
          emissiveIntensity: 1.8,
        })
      );
      flame.position.y = 1.65;
      g.add(stand, bowl, flame);
    } else if (obs.kind === 'glacial_pillar') {
      const iceMat = new THREE.MeshStandardMaterial({
        color: 0x7dd3fc,
        emissive: 0x0284c7,
        emissiveIntensity: 0.9,
        roughness: 0.15,
        metalness: 0.25,
      });
      const spire = new THREE.Mesh(new THREE.ConeGeometry(1.35, 3.3, 6), iceMat);
      spire.position.y = 1.65;
      spire.castShadow = true;
      g.add(spire);
    } else if (obs.kind === 'flame_wall') {
      const fireMat = new THREE.MeshStandardMaterial({
        color: 0xf97316,
        emissive: 0xea580c,
        emissiveIntensity: 1.8,
        roughness: 0.2,
      });
      const wall = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.75, 0.75), fireMat);
      wall.position.y = 0.88;
      g.add(wall);
    } else if (obs.kind === 'iron_banner') {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.8, 8), bronzeMat);
      pole.position.y = 1.4;
      const flag = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 1.35, 0.1),
        new THREE.MeshStandardMaterial({
          color: 0xdc2626,
          emissive: 0x991b1b,
          emissiveIntensity: 0.7,
        })
      );
      flag.position.set(0.45, 2.0, 0);
      g.add(pole, flag);
    } else if (obs.kind === 'barricade') {
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.85 });
      const beam1 = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.35, 0.35), woodMat);
      beam1.position.y = 0.65;
      beam1.rotation.z = 0.25;
      const beam2 = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.35, 0.35), woodMat);
      beam2.position.y = 0.65;
      beam2.rotation.z = -0.25;
      const post = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, 0.65), woodMat);
      post.position.y = 0.55;
      post.castShadow = true;
      g.add(post, beam1, beam2);
    } else {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.76, 2.6, 12), wallMat);
      pillar.position.y = 1.3;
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

    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c371b, roughness: 0.75 });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf2b949,
      metalness: 0.75,
      roughness: 0.25,
      emissive: 0x996515,
      emissiveIntensity: 0.35,
    });

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.68, 0.92), woodMat);
    base.position.y = 0.34;
    base.castShadow = true;

    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.72, 0.22), goldMat);
    trim.position.y = 0.35;

    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.68, -0.45);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.32, 0.92), goldMat);
    lid.position.set(0, 0.16, 0.45);
    lid.castShadow = true;
    lidPivot.add(lid);

    const beacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.34, 0),
      new THREE.MeshStandardMaterial({
        color: 0xffd166,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.8,
        roughness: 0.15,
      })
    );
    beacon.position.y = 1.65;

    const ringGeo = new THREE.RingGeometry(1.15, 1.35, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffc44d,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.75,
    });
    const promptRing = new THREE.Mesh(ringGeo, ringMat);
    promptRing.position.y = 0.04;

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
          beacon.position.y = 1.65 + Math.sin(elapsed * 3.5) * 0.18;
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
    group.position.set(0, 5.4, 0);

    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x9e2b22,
      roughness: 0.65,
      metalness: 0.15,
    });
    const woodMat = new THREE.MeshStandardMaterial({
      color: 0x4f331c,
      roughness: 0.8,
    });

    const envelope = new THREE.Mesh(new THREE.SphereGeometry(3.2, 20, 16), hullMat);
    envelope.scale.set(1.15, 0.95, 2.35);
    envelope.position.y = 2.4;
    envelope.castShadow = true;

    const rib1 = new THREE.Mesh(new THREE.TorusGeometry(3.15, 0.12, 10, 24), bronzeMat);
    rib1.position.set(0, 2.4, -1.6);
    const rib2 = new THREE.Mesh(new THREE.TorusGeometry(3.15, 0.12, 10, 24), bronzeMat);
    rib2.position.set(0, 2.4, 1.6);

    const gondola = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.35, 6.4), woodMat);
    gondola.position.y = -1.1;
    gondola.castShadow = true;

    const propL = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.22, 0.12), bronzeMat);
    propL.position.set(-1.85, -0.8, -2.5);
    const propR = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.22, 0.12), bronzeMat);
    propR.position.set(1.85, -0.8, -2.5);

    const searchlight = new THREE.PointLight(0x63f5ef, 4.0, 22, 1.4);
    searchlight.position.set(0, -2.0, 0);

    group.add(envelope, rib1, rib2, gondola, propL, propR, searchlight);

    return { group, propL, propR };
  }
}
