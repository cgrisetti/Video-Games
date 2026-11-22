import * as THREE from 'three';
import {
  BiomeType,
  CardinalDir,
  EdgeFeatureKind,
  TILE_WORLD_SIZE,
  TileData,
  oppositeDir,
} from '../../../shared/protocol';
import { TileAssetPool } from './TileAssetPool';

export type NeighborMap = Partial<Record<CardinalDir, TileData>>;

interface EdgeTransitionProfile {
  dir: CardinalDir;
  neighbor: TileData | undefined;
  isConnected: boolean;
  isOpenToFog: boolean;
  localFeature: EdgeFeatureKind;
  neighborFeature: EdgeFeatureKind | null;
}

const HALF_TILE = TILE_WORLD_SIZE / 2; // 24.0
const PASSAGE_CLEAR_HALF = 10.2; // Leaves wide >19-unit natural opening on connected edges
const SHADOW_EDGE_COLOR = new THREE.Color(0x14111d);
const PATH_COLOR = new THREE.Color(0x7a664b);
const MOSS_PATH_COLOR = new THREE.Color(0x4c5c3b);

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic hash-based PRNG seeded by integer values so both sides of a shared boundary
 * always agree on organic wave offsets and prop placement.
 */
function seededHash(a: number, b: number, c: number): number {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Shared world-space organic wave curve so Tile A and Tile B feather along the exact same
 * sinuous boundary line rather than a straight grid seam.
 */
function worldSeamWave(worldCoord: number): number {
  return Math.sin(worldCoord * 0.19) * 2.6 + Math.cos(worldCoord * 0.41 + 1.1) * 1.25;
}

function worldMottleNoise(wx: number, wz: number): number {
  return (
    Math.sin(wx * 0.14 + wz * 0.09) * 0.45 +
    Math.cos(wx * 0.08 - wz * 0.17) * 0.35 +
    Math.sin((wx + wz) * 0.27) * 0.2
  );
}

export class EdgeBlendingSolver {
  /**
   * Resolves transition metadata for all 4 sides of `tile` given its adjacent `neighbors`.
   */
  public static resolveEdgeProfiles(
    tile: TileData,
    neighbors: NeighborMap
  ): Record<CardinalDir, EdgeTransitionProfile> {
    const dirs: CardinalDir[] = ['N', 'E', 'S', 'W'];
    const result = {} as Record<CardinalDir, EdgeTransitionProfile>;

    for (const dir of dirs) {
      const nb = neighbors[dir];
      const opp = oppositeDir(dir);
      const localHasExit = tile.exits.includes(dir);
      const neighborHasExit = Boolean(nb && nb.exits.includes(opp));
      const isConnected = localHasExit && neighborHasExit;
      const isOpenToFog = localHasExit && !nb;

      result[dir] = {
        dir,
        neighbor: nb,
        isConnected,
        isOpenToFog,
        localFeature: tile.edgeFeatures?.[dir] || this.fallbackFeatureForBiome(tile.biome),
        neighborFeature: nb
          ? nb.edgeFeatures?.[opp] || this.fallbackFeatureForBiome(nb.biome)
          : null,
      };
    }

    return result;
  }

  private static fallbackFeatureForBiome(biome: BiomeType): EdgeFeatureKind {
    switch (biome) {
      case 'whispering_forest':
        return 'forest_canopy';
      case 'mossy_cavern':
        return 'cliff_cave';
      case 'ruined_market':
      case 'sunken_courtyard':
      case 'fountain':
        return 'ruined_colonnade';
    }
  }

  /**
   * Builds (or updates in-place) a 16x16 subdivided 48x48 ground geometry with:
   *  - Seamless cross-boundary biome vertex color feathering along a wavy world-space curve
   *  - Organic trail/path shading connecting open passages across seams
   *  - Soft twilight edge falloff into hovering mist along unrevealed borders
   */
  public static applyBlendedTerrainColors(
    geo: THREE.PlaneGeometry,
    tile: TileData,
    neighbors: NeighborMap
  ): void {
    const pos = geo.attributes.position;
    let colAttr = geo.attributes.color as THREE.BufferAttribute | undefined;
    if (!colAttr) {
      colAttr = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
      geo.setAttribute('color', colAttr);
    }

    const profiles = this.resolveEdgeProfiles(tile, neighbors);
    const baseColor = TileAssetPool.getBiomeGroundColor(tile.biome);
    const worldOriginX = tile.gridX * TILE_WORLD_SIZE;
    const worldOriginZ = tile.gridZ * TILE_WORLD_SIZE;

    const nbColors: Partial<Record<CardinalDir, THREE.Color>> = {};
    for (const dir of ['N', 'E', 'S', 'W'] as CardinalDir[]) {
      const nb = neighbors[dir];
      if (nb) {
        nbColors[dir] = TileAssetPool.getBiomeGroundColor(nb.biome);
      }
    }

    const working = new THREE.Color();
    const blendTarget = new THREE.Color();
    const trailColor =
      tile.biome === 'whispering_forest' || tile.biome === 'mossy_cavern'
        ? MOSS_PATH_COLOR
        : PATH_COLOR;

    const FEATHER_DIST = 11.5;

    for (let i = 0; i < pos.count; i++) {
      // PlaneGeometry rotated -PI/2 around X puts local X = x, local Z = z
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const wx = worldOriginX + lx;
      const wz = worldOriginZ + lz;

      // Start with tile biome color + continuous world-space painterly mottle
      working.copy(baseColor);
      const mottle = worldMottleNoise(wx, wz) * 0.085;
      working.offsetHSL(0, mottle * 0.25, mottle);

      // Feather toward each existing neighbor (reaching exact 50/50 midpoint right at ±24 seam!)
      const edgeChecks: { dir: CardinalDir; distFromEdge: number; alongWorld: number }[] = [
        { dir: 'N', distFromEdge: lz + HALF_TILE, alongWorld: wx },
        { dir: 'S', distFromEdge: HALF_TILE - lz, alongWorld: wx },
        { dir: 'W', distFromEdge: lx + HALF_TILE, alongWorld: wz },
        { dir: 'E', distFromEdge: HALF_TILE - lx, alongWorld: wz },
      ];

      let minUnrevealedDist = 999;

      for (const ec of edgeChecks) {
        const nbCol = nbColors[ec.dir];
        const wave = worldSeamWave(ec.alongWorld);
        const organicDist = ec.distFromEdge + wave * 0.45;

        if (nbCol) {
          // Exact 0.5 blend at distFromEdge = 0 so both adjacent tiles share the exact same color at the seam!
          const t = (1 - smoothstep(0, FEATHER_DIST, Math.max(0, organicDist))) * 0.5;
          if (t > 0.001) {
            blendTarget.copy(nbCol);
            blendTarget.offsetHSL(0, mottle * 0.25, mottle);
            working.lerp(blendTarget, t);
          }
        } else {
          if (ec.distFromEdge < minUnrevealedDist) {
            minUnrevealedDist = ec.distFromEdge;
          }
        }
      }

      // Organic sinuous path tint along open exits
      let pathWeight = 0;
      const swayX = Math.sin(wz * 0.16) * 2.1;
      const swayZ = Math.cos(wx * 0.16) * 2.1;
      if (tile.exits.includes('N') && lz <= 2) {
        pathWeight = Math.max(pathWeight, 1 - smoothstep(3.2, 8.2, Math.abs(lx - swayX)));
      }
      if (tile.exits.includes('S') && lz >= -2) {
        pathWeight = Math.max(pathWeight, 1 - smoothstep(3.2, 8.2, Math.abs(lx - swayX)));
      }
      if (tile.exits.includes('W') && lx <= 2) {
        pathWeight = Math.max(pathWeight, 1 - smoothstep(3.2, 8.2, Math.abs(lz - swayZ)));
      }
      if (tile.exits.includes('E') && lx >= -2) {
        pathWeight = Math.max(pathWeight, 1 - smoothstep(3.2, 8.2, Math.abs(lz - swayZ)));
      }
      // Central clearing warmth
      const centerClear = 1 - smoothstep(6.0, 14.0, Math.hypot(lx, lz));
      pathWeight = Math.max(pathWeight, centerClear * 0.55);

      if (pathWeight > 0.01) {
        working.lerp(trailColor, pathWeight * 0.34);
      }

      // Soft shadow falloff along outer unrevealed border squares so tile dissolves into hovering mist!
      if (minUnrevealedDist < 7.5) {
        const edgeShadow = 1 - smoothstep(0, 7.5, minUnrevealedDist);
        working.lerp(SHADOW_EDGE_COLOR, edgeShadow * 0.72);
      }

      // Subtle edge micro-elevation on closed impassable borders (zero in playable paths/seams!)
      let y = 0;
      for (const ec of edgeChecks) {
        const prof = profiles[ec.dir];
        if (!prof.isConnected && !prof.isOpenToFog && ec.distFromEdge < 4.5) {
          const ridge = 1 - smoothstep(0.0, 4.5, ec.distFromEdge);
          y = Math.max(y, ridge * (0.55 + Math.abs(Math.sin(ec.alongWorld * 0.35)) * 0.45));
        }
      }
      pos.setY(i, y);

      colAttr.setXYZ(i, working.r, working.g, working.b);
    }

    pos.needsUpdate = true;
    colAttr.needsUpdate = true;
    geo.computeVertexNormals();
  }

  /**
   * Builds all organic border/transition props for `tile` based on its live `neighbors`.
   * Called initially and re-invoked whenever an adjacent tile is uncovered so seams feather live!
   */
  public static buildOrganicEdgeGroup(tile: TileData, neighbors: NeighborMap): THREE.Group {
    TileAssetPool.ensureInit();
    const group = new THREE.Group();
    const profiles = this.resolveEdgeProfiles(tile, neighbors);

    const sides: { dir: CardinalDir; rotY: number; edgeX: number; edgeZ: number }[] = [
      { dir: 'N', rotY: 0, edgeX: 0, edgeZ: -HALF_TILE },
      { dir: 'S', rotY: Math.PI, edgeX: 0, edgeZ: HALF_TILE },
      { dir: 'E', rotY: Math.PI / 2, edgeX: HALF_TILE, edgeZ: 0 },
      { dir: 'W', rotY: -Math.PI / 2, edgeX: -HALF_TILE, edgeZ: 0 },
    ];

    for (const side of sides) {
      const prof = profiles[side.dir];
      const sideGroup = new THREE.Group();
      sideGroup.position.set(side.edgeX, 0, side.edgeZ);
      sideGroup.rotation.y = side.rotY;
      // In sideGroup local space:
      //   x along the edge (-24 .. +24)
      //   z = 0 is the exact tile seam; +z goes INWARD into this tile; -z goes slightly across into neighbor

      const sideSeed =
        tile.gridX * 73 + tile.gridZ * 151 + side.dir.charCodeAt(0) * 19 + tile.cardNumber * 7;

      if (prof.isConnected && prof.neighbor) {
        this.populateConnectedTransition(sideGroup, tile, prof, sideSeed);
      } else if (prof.isOpenToFog) {
        this.populateMistFrontierExit(sideGroup, tile, prof, sideSeed);
      } else {
        this.populateClosedOrganicBorder(sideGroup, tile, prof, sideSeed);
      }

      group.add(sideGroup);
    }

    return group;
  }

  /**
   * Connected open passage between two revealed tiles:
   * - Keeps [-10..+10] wide & unobstructed with organic footpath stepping stones / ferns
   * - Feathers flanking biome features smoothly across the seam (trees thinning into cavern stone,
   *   continuous woodland canopies, mossy ruined arches, etc.)
   */
  private static populateConnectedTransition(
    sideGroup: THREE.Group,
    tile: TileData,
    prof: EdgeTransitionProfile,
    seed: number
  ): void {
    const localBiome = tile.biome;
    const nbBiome = prof.neighbor!.biome;
    const isForestToCave =
      (localBiome === 'whispering_forest' && nbBiome === 'mossy_cavern') ||
      (localBiome === 'mossy_cavern' && nbBiome === 'whispering_forest');
    const isForestToForest =
      localBiome === 'whispering_forest' && nbBiome === 'whispering_forest';
    const isCaveSide =
      localBiome === 'mossy_cavern' ||
      prof.localFeature === 'cliff_cave' ||
      prof.neighborFeature === 'cliff_cave';

    // 1. Organic path markers / stepping flagstones straddling the open passage
    for (let i = 0; i < 4; i++) {
      const h1 = seededHash(seed, i, 11);
      const h2 = seededHash(seed, i, 23);
      const px = (h1 - 0.5) * 11.0;
      const pz = 0.6 + h2 * 4.4;
      const stone = new THREE.Mesh(
        TileAssetPool.geoPathStone,
        localBiome === 'whispering_forest' ? TileAssetPool.matPathDirt : TileAssetPool.matRuinedStone
      );
      stone.position.set(px, 0.03, pz);
      stone.scale.set(0.75 + h1 * 0.55, 0.6, 0.75 + h2 * 0.55);
      stone.rotation.y = h1 * Math.PI;
      stone.receiveShadow = true;
      sideGroup.add(stone);
    }

    // 2. Flanking organic transition shoulders on both Left (-22..-11) and Right (+11..+22)
    for (const sign of [-1, 1]) {
      const shoulderPositions = [11.4, 15.2, 18.8, 22.0];

      shoulderPositions.forEach((dist, idx) => {
        const h = seededHash(seed, idx * 3 + (sign > 0 ? 1 : 2), 41);
        const x = sign * (dist + (h - 0.5) * 1.4);
        // Slightly feather props close to & overhanging the seam (z = 0.4 .. 3.4)
        const z = 0.7 + seededHash(seed, idx, sign + 17) * 3.1;

        if (isForestToCave) {
          // Iconic forest-thinning-into-mountain-stone / cave-mouth transition!
          if (idx === 0) {
            // Flanking boulder + natural cave arch stone right beside the clearing
            sideGroup.add(this.makeRockyOutcrop(x, z, 1.05 + h * 0.45, true));
            if (localBiome === 'mossy_cavern') {
              sideGroup.add(this.makeCaveCrystalCluster(x - sign * 1.3, z + 0.8));
            }
          } else if (idx === 1) {
            // Transitional mix: thinned alpine pine beside mossy boulders
            if (localBiome === 'whispering_forest') {
              sideGroup.add(this.makeOrganicTree(x, z + 0.6, 0.82 + h * 0.25, true));
              sideGroup.add(this.makeRockyOutcrop(x - sign * 1.1, z - 0.2, 0.75, true));
            } else {
              sideGroup.add(this.makeCliffSpire(x, z, 0.95 + h * 0.35));
              sideGroup.add(this.makeOrganicTree(x + sign * 1.2, z + 0.4, 0.68, true));
            }
          } else {
            if (localBiome === 'whispering_forest') {
              sideGroup.add(this.makeOrganicTree(x, z, 1.05 + h * 0.35, h > 0.45));
            } else {
              sideGroup.add(this.makeCliffSpire(x, z, 1.15 + h * 0.4));
            }
          }
        } else if (isForestToForest) {
          // Continuous lush woodland canopy continuing naturally across the border!
          sideGroup.add(this.makeOrganicTree(x, z - 0.35, 1.0 + h * 0.42, idx % 2 === 1));
          if (idx === 0) {
            sideGroup.add(this.makeGrassCluster(x - sign * 1.6, z + 0.9));
          }
        } else if (isCaveSide) {
          if (idx === 0) {
            sideGroup.add(this.makeCliffSpire(x, z, 1.15 + h * 0.3));
            sideGroup.add(this.makeCaveCrystalCluster(x - sign * 1.1, z + 1.0));
          } else {
            sideGroup.add(this.makeRockyOutcrop(x, z, 1.05 + h * 0.4, true));
          }
        } else if (
          localBiome === 'fountain' ||
          localBiome === 'sunken_courtyard' ||
          localBiome === 'ruined_market'
        ) {
          if (idx === 0) {
            // Weathered mossy ruin pier / arch fragment framing the wide avenue
            sideGroup.add(this.makeRuinedPillar(x, z + 0.5, 1.05 + h * 0.25, localBiome === 'fountain'));
          } else if (nbBiome === 'whispering_forest' && idx >= 2) {
            // Overgrown trees creeping onto the ruin edge!
            sideGroup.add(this.makeOrganicTree(x, z, 0.9 + h * 0.3, false));
          } else {
            sideGroup.add(this.makeRuinedFragment(x, z, 0.95 + h * 0.3, h));
          }
        } else {
          // Default feathered forest/meadow transition
          sideGroup.add(this.makeOrganicTree(x, z, 0.95 + h * 0.35, idx % 2 === 0));
          if (idx === 0) {
            sideGroup.add(this.makeGrassCluster(x - sign * 1.5, z + 0.8));
          }
        }
      });
    }

    // If transitioning into a cave mouth, add subtle elevated rock arch lintels flanking the high corners
    if (isForestToCave && localBiome === 'mossy_cavern') {
      for (const sign of [-1, 1]) {
        const overhang = new THREE.Mesh(TileAssetPool.geoBoulder, TileAssetPool.matRockSlate);
        overhang.position.set(sign * 10.6, 3.3, 1.1);
        overhang.scale.set(1.5, 0.75, 1.1);
        overhang.rotation.set(0.2, sign * 0.4, sign * -0.25);
        overhang.castShadow = true;
        sideGroup.add(overhang);
      }
    }
  }

  /**
   * Open frontier exit pointing into unrevealed hovering mist:
   * Leaves the wide path open into the mist and places warm glowing trail lanterns + natural cover
   * tapering gently into shadow.
   */
  private static populateMistFrontierExit(
    sideGroup: THREE.Group,
    tile: TileData,
    prof: EdgeTransitionProfile,
    seed: number
  ): void {
    // Glowing Frontier Trail Lantern Posts on either side of the mist threshold
    for (const sign of [-1, 1]) {
      sideGroup.add(this.makeTrailLantern(sign * 9.8, 2.2));
    }

    // Natural organic shoulders tapering into the mist
    for (const sign of [-1, 1]) {
      const slots = [12.4, 16.0, 19.6, 22.5];
      slots.forEach((dist, idx) => {
        const h = seededHash(seed, idx + 31, sign + 9);
        const x = sign * (dist + (h - 0.5) * 1.3);
        const z = 1.2 + seededHash(seed, idx + 7, sign + 3) * 2.8;
        this.addFeatureProp(sideGroup, prof.localFeature, tile.biome, x, z, 0.95 + h * 0.4, h);
      });
    }
  }

  /**
   * Closed impassable perimeter edge:
   * Natural staggered treeline, stepped rocky cliffside, or eroded mossy ruins tapering into the mist
   * instead of a rigid rectangular tabletop wall!
   */
  private static populateClosedOrganicBorder(
    sideGroup: THREE.Group,
    tile: TileData,
    prof: EdgeTransitionProfile,
    seed: number
  ): void {
    // Place 11 staggered organic clusters spanning -21.5..+21.5
    const count = 11;
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const h1 = seededHash(seed, i, 71);
      const h2 = seededHash(seed, i, 97);
      const x = -21.5 + t * 43.0 + (h1 - 0.5) * 1.6;
      const z = 1.1 + h2 * 2.4;
      const scale = 0.95 + h1 * 0.55;
      this.addFeatureProp(sideGroup, prof.localFeature, tile.biome, x, z, scale, h2);
    }
  }

  private static addFeatureProp(
    parent: THREE.Group,
    feature: EdgeFeatureKind,
    biome: BiomeType,
    x: number,
    z: number,
    scale: number,
    variant: number
  ): void {
    if (feature === 'forest_canopy' || (feature === 'open_clearing' && biome === 'whispering_forest')) {
      parent.add(this.makeOrganicTree(x, z, scale, variant > 0.45));
      if (variant > 0.65) {
        parent.add(this.makeRockyOutcrop(x + 1.1, z + 0.8, scale * 0.55, true));
      }
    } else if (feature === 'cliff_cave') {
      parent.add(this.makeCliffSpire(x, z, scale * 1.05));
      if (variant > 0.72) {
        parent.add(this.makeCaveCrystalCluster(x + 0.8, z + 1.1));
      }
    } else if (feature === 'rocky_outcrop') {
      parent.add(this.makeRockyOutcrop(x, z, scale * 1.05, biome !== 'mossy_cavern'));
    } else if (feature === 'ruined_colonnade') {
      if (variant > 0.5) {
        parent.add(this.makeRuinedPillar(x, z, scale * 0.92, biome === 'fountain'));
      } else {
        parent.add(this.makeRuinedFragment(x, z, scale * 0.95, variant));
      }
    } else {
      parent.add(this.makeRockyOutcrop(x, z, scale * 0.8, true));
      parent.add(this.makeGrassCluster(x + 0.9, z + 0.8));
    }
  }

  private static makeOrganicTree(
    x: number,
    z: number,
    scale: number,
    isPine: boolean
  ): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.scale.setScalar(scale);

    const trunk = new THREE.Mesh(TileAssetPool.geoTrunk, TileAssetPool.matBark);
    trunk.position.y = 1.4;
    trunk.castShadow = true;
    g.add(trunk);

    if (isPine) {
      const cone1 = new THREE.Mesh(TileAssetPool.geoPineCone, TileAssetPool.matPineNeedle);
      cone1.position.y = 3.2;
      cone1.castShadow = true;
      const cone2 = new THREE.Mesh(TileAssetPool.geoPineCone, TileAssetPool.matFoliageDeep);
      cone2.position.y = 4.6;
      cone2.scale.setScalar(0.72);
      cone2.castShadow = true;
      g.add(cone1, cone2);
    } else {
      const c1 = new THREE.Mesh(TileAssetPool.geoCrownBig, TileAssetPool.matFoliageDeep);
      c1.position.set(0, 3.4, 0);
      c1.castShadow = true;
      const c2 = new THREE.Mesh(TileAssetPool.geoCrownSmall, TileAssetPool.matFoliageBright);
      c2.position.set(0.85, 2.9, 0.5);
      c2.castShadow = true;
      g.add(c1, c2);
    }
    return g;
  }

  private static makeRockyOutcrop(
    x: number,
    z: number,
    scale: number,
    mossy: boolean
  ): THREE.Mesh {
    const m = new THREE.Mesh(
      TileAssetPool.geoBoulder,
      mossy ? TileAssetPool.matRockMoss : TileAssetPool.matRockSlate
    );
    m.position.set(x, 0.85 * scale, z);
    m.scale.set(scale * 1.15, scale * 0.88, scale * 1.05);
    m.rotation.set(x * 0.3, z * 0.5, 0.2);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  private static makeCliffSpire(x: number, z: number, scale: number): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const spire = new THREE.Mesh(TileAssetPool.geoCliffSpire, TileAssetPool.matRockSlate);
    spire.position.y = 1.9 * scale;
    spire.scale.set(scale * 1.15, scale, scale * 1.1);
    spire.rotation.y = x * 0.7;
    spire.castShadow = true;
    spire.receiveShadow = true;

    const baseRock = new THREE.Mesh(TileAssetPool.geoBoulder, TileAssetPool.matRockMoss);
    baseRock.position.set(0.6 * scale, 0.65 * scale, 0.5 * scale);
    baseRock.scale.setScalar(scale * 0.75);
    baseRock.castShadow = true;

    g.add(spire, baseRock);
    return g;
  }

  private static makeCaveCrystalCluster(x: number, z: number): THREE.Mesh {
    const crystal = new THREE.Mesh(TileAssetPool.geoCrystal, TileAssetPool.matCavernCrystal);
    crystal.position.set(x, 0.75, z);
    crystal.rotation.set(0.25, x, -0.2);
    crystal.scale.set(0.95, 1.6, 0.95);
    return crystal;
  }

  private static makeRuinedPillar(
    x: number,
    z: number,
    scale: number,
    withBanner: boolean
  ): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.scale.setScalar(scale);

    const col = new THREE.Mesh(TileAssetPool.geoPillar, TileAssetPool.matWall);
    col.position.y = 1.55;
    col.castShadow = true;
    col.receiveShadow = true;
    g.add(col);

    const cap = new THREE.Mesh(TileAssetPool.geoPathStone, TileAssetPool.matBronze);
    cap.position.y = 3.12;
    cap.scale.set(0.68, 1.3, 0.68);
    g.add(cap);

    if (withBanner) {
      const banner = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 1.7, 0.08),
        TileAssetPool.matCrimson
      );
      banner.position.set(0, 1.9, 0.72);
      g.add(banner);
    }

    return g;
  }

  private static makeRuinedFragment(
    x: number,
    z: number,
    scale: number,
    variant: number
  ): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = (variant - 0.5) * 0.6;
    g.scale.setScalar(scale);

    const wall = new THREE.Mesh(TileAssetPool.geoBrokenWall, TileAssetPool.matWall);
    wall.position.y = 1.05;
    wall.castShadow = true;
    wall.receiveShadow = true;
    g.add(wall);

    if (variant > 0.55) {
      const moss = new THREE.Mesh(TileAssetPool.geoBoulder, TileAssetPool.matRockMoss);
      moss.position.set(1.1, 0.55, 0.55);
      moss.scale.setScalar(0.5);
      g.add(moss);
    }

    return g;
  }

  private static makeGrassCluster(x: number, z: number): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    for (let i = 0; i < 3; i++) {
      const tuft = new THREE.Mesh(TileAssetPool.geoGrassTuft, TileAssetPool.matGrassTuft);
      tuft.position.set((i - 1) * 0.45, 0.45, (i % 2) * 0.35);
      tuft.rotation.z = (i - 1) * 0.25;
      g.add(tuft);
    }
    return g;
  }

  private static makeTrailLantern(x: number, z: number): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    const post = new THREE.Mesh(TileAssetPool.geoTrunk, TileAssetPool.matWood);
    post.scale.set(0.24, 0.95, 0.24);
    post.position.y = 1.3;
    post.castShadow = true;

    const lantern = new THREE.Mesh(TileAssetPool.geoCrystal, TileAssetPool.matLanternGlow);
    lantern.position.y = 2.65;
    lantern.scale.setScalar(0.68);

    g.add(post, lantern);
    return g;
  }
}
