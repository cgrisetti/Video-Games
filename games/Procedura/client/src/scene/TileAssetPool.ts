import * as THREE from 'three';
import { BiomeType } from '../../../shared/protocol';
import { injectFowIntoMaterial } from '../art/GroundSurfaces';
import { PainterlyTextures } from '../art/PainterlyTextures';
import { ProceduralTextures } from '../rendering/ProceduralTextures';

/**
 * Shared geometry & PBR material pool for 2x (48x48) tiles, organic edge-blending props,
 * and landmarks so draw memory stays lean and frame times stay smooth.
 */
export class TileAssetPool {
  private static initialized = false;

  public static matTerrainBlended = null as unknown as THREE.MeshStandardMaterial;
  public static matWall = null as unknown as THREE.MeshStandardMaterial;
  public static matBronze = null as unknown as THREE.MeshStandardMaterial;
  public static matCrimson = null as unknown as THREE.MeshStandardMaterial;
  public static matBark = null as unknown as THREE.MeshStandardMaterial;
  public static matFoliageDeep = null as unknown as THREE.MeshStandardMaterial;
  public static matFoliageBright = null as unknown as THREE.MeshStandardMaterial;
  public static matPineNeedle = null as unknown as THREE.MeshStandardMaterial;
  public static matRockSlate = null as unknown as THREE.MeshStandardMaterial;
  public static matRockMoss = null as unknown as THREE.MeshStandardMaterial;
  public static matCavernCrystal = null as unknown as THREE.MeshStandardMaterial;
  public static matWood = null as unknown as THREE.MeshStandardMaterial;
  public static matRuinedStone = null as unknown as THREE.MeshStandardMaterial;
  public static matGrassTuft = null as unknown as THREE.MeshStandardMaterial;
  public static matPathDirt = null as unknown as THREE.MeshStandardMaterial;
  public static matLanternGlow = null as unknown as THREE.MeshStandardMaterial;
  public static matWater = null as unknown as THREE.MeshStandardMaterial;

  // Shared geometries
  public static geoTrunk = null as unknown as THREE.CylinderGeometry;
  public static geoCrownBig = null as unknown as THREE.DodecahedronGeometry;
  public static geoCrownSmall = null as unknown as THREE.DodecahedronGeometry;
  public static geoPineCone = null as unknown as THREE.ConeGeometry;
  public static geoBoulder = null as unknown as THREE.DodecahedronGeometry;
  public static geoCliffSpire = null as unknown as THREE.ConeGeometry;
  public static geoCrystal = null as unknown as THREE.OctahedronGeometry;
  public static geoPillar = null as unknown as THREE.CylinderGeometry;
  public static geoBrokenWall = null as unknown as THREE.BoxGeometry;
  public static geoArchBeam = null as unknown as THREE.BoxGeometry;
  public static geoGrassTuft = null as unknown as THREE.ConeGeometry;
  public static geoPathStone = null as unknown as THREE.CylinderGeometry;

  public static ensureInit(): void {
    if (this.initialized) return;
    this.initialized = true;

    const organicTex = PainterlyTextures.getOrganicGroundDetailTexture();
    const waterTex = PainterlyTextures.getFountainWaterTexture();
    const cobble = ProceduralTextures.getTextureSet('cobblestone', 4);
    const mossyEarth = ProceduralTextures.getTextureSet('mossy_earth', 4);
    const cryptStone = ProceduralTextures.getTextureSet('crypt_stone', 3);
    const timber = ProceduralTextures.getTextureSet('timber', 2);

    // Vertex-colored blended terrain material with procedural bump/roughness tactile grit!
    this.matTerrainBlended = new THREE.MeshStandardMaterial({
      map: organicTex,
      bumpMap: mossyEarth.bumpMap,
      bumpScale: 0.14,
      roughnessMap: mossyEarth.roughnessMap,
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.05,
    });

    this.matWall = new THREE.MeshStandardMaterial({
      map: cobble.map,
      bumpMap: cobble.bumpMap,
      bumpScale: 0.18,
      roughnessMap: cobble.roughnessMap,
      roughness: 0.88,
      metalness: 0.06,
    });

    this.matBronze = new THREE.MeshStandardMaterial({
      color: 0xc29246,
      roughness: 0.36,
      metalness: 0.68,
    });

    this.matCrimson = new THREE.MeshStandardMaterial({
      color: 0x99261e,
      roughness: 0.72,
    });

    this.matBark = new THREE.MeshStandardMaterial({
      color: 0x4b3320,
      roughness: 0.92,
    });

    this.matFoliageDeep = new THREE.MeshStandardMaterial({
      color: 0x244926,
      roughness: 0.84,
    });

    this.matFoliageBright = new THREE.MeshStandardMaterial({
      color: 0x3b6c33,
      roughness: 0.82,
    });

    this.matPineNeedle = new THREE.MeshStandardMaterial({
      color: 0x1e4029,
      roughness: 0.85,
    });

    this.matRockSlate = new THREE.MeshStandardMaterial({
      color: 0x5c6678,
      map: cryptStone.map,
      bumpMap: cryptStone.bumpMap,
      bumpScale: 0.22,
      roughnessMap: cryptStone.roughnessMap,
      roughness: 0.88,
      metalness: 0.08,
    });

    this.matRockMoss = new THREE.MeshStandardMaterial({
      color: 0x546a5a,
      map: mossyEarth.map,
      bumpMap: mossyEarth.bumpMap,
      bumpScale: 0.16,
      roughness: 0.9,
      metalness: 0.04,
    });

    this.matCavernCrystal = new THREE.MeshStandardMaterial({
      color: 0x5eead4,
      emissive: 0x14b8a6,
      emissiveIntensity: 1.25,
      roughness: 0.2,
    });

    this.matWood = new THREE.MeshStandardMaterial({
      color: 0x8a6440,
      map: timber.map,
      bumpMap: timber.bumpMap,
      bumpScale: 0.16,
      roughnessMap: timber.roughnessMap,
      roughness: 0.85,
    });

    this.matRuinedStone = new THREE.MeshStandardMaterial({
      color: 0x857867,
      map: cobble.map,
      bumpMap: cobble.bumpMap,
      bumpScale: 0.18,
      roughness: 0.88,
      metalness: 0.05,
    });

    this.matGrassTuft = new THREE.MeshStandardMaterial({
      color: 0x4f7a38,
      roughness: 0.88,
    });

    this.matPathDirt = new THREE.MeshStandardMaterial({
      color: 0x6e5a44,
      roughness: 0.94,
    });

    this.matLanternGlow = new THREE.MeshStandardMaterial({
      color: 0xffd36b,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.85,
      roughness: 0.2,
    });

    this.matWater = new THREE.MeshStandardMaterial({
      map: waterTex,
      emissive: 0x1c6e7d,
      emissiveIntensity: 0.65,
      roughness: 0.18,
    });

    const sharedMaterials: THREE.MeshStandardMaterial[] = [
      this.matTerrainBlended,
      this.matWall,
      this.matBronze,
      this.matCrimson,
      this.matBark,
      this.matFoliageDeep,
      this.matFoliageBright,
      this.matPineNeedle,
      this.matRockSlate,
      this.matRockMoss,
      this.matCavernCrystal,
      this.matWood,
      this.matRuinedStone,
      this.matGrassTuft,
      this.matPathDirt,
      this.matLanternGlow,
      this.matWater,
    ];
    for (const mat of sharedMaterials) {
      injectFowIntoMaterial(mat, 'procedura-tile-pool-fow-v1');
    }

    // Shared geometries
    this.geoTrunk = new THREE.CylinderGeometry(0.42, 0.68, 2.8, 7);
    this.geoCrownBig = new THREE.DodecahedronGeometry(1.85, 1);
    this.geoCrownSmall = new THREE.DodecahedronGeometry(1.3, 1);
    this.geoPineCone = new THREE.ConeGeometry(1.6, 3.8, 7);
    this.geoBoulder = new THREE.DodecahedronGeometry(1.4, 0);
    this.geoCliffSpire = new THREE.ConeGeometry(1.35, 4.1, 6);
    this.geoCrystal = new THREE.OctahedronGeometry(0.44, 0);
    this.geoPillar = new THREE.CylinderGeometry(0.68, 0.78, 3.1, 10);
    this.geoBrokenWall = new THREE.BoxGeometry(3.2, 2.1, 1.05);
    this.geoArchBeam = new THREE.BoxGeometry(4.4, 0.7, 1.15);
    this.geoGrassTuft = new THREE.ConeGeometry(0.55, 1.15, 5);
    this.geoPathStone = new THREE.CylinderGeometry(1.25, 1.38, 0.14, 7);
  }

  public static getBiomeGroundColor(biome: BiomeType): THREE.Color {
    switch (biome) {
      case 'fountain':
        return new THREE.Color(0x6b5c49);
      case 'whispering_forest':
        return new THREE.Color(0x3f5e34);
      case 'mossy_cavern':
        return new THREE.Color(0x3e4959);
      case 'ruined_market':
        return new THREE.Color(0x74593e);
      case 'sunken_courtyard':
        return new THREE.Color(0x415e59);
      case 'waterfall':
        return new THREE.Color(0x284d69);
      case 'drawbridge':
        return new THREE.Color(0x5d4833);
      case 'boss_transition':
        return new THREE.Color(0x3a2d45);
      case 'zeppelin_zone':
        return new THREE.Color(0x3b4a56);
    }
  }
}
