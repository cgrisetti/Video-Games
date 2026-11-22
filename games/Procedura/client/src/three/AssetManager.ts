import * as THREE from 'three';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export interface GarrikInstanceBundle {
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  weaponSocket: THREE.Object3D;
  weaponMesh: THREE.Object3D;
  motionBlurArc: THREE.Mesh;
  animations: THREE.AnimationClip[];
  mithrilMaterials: THREE.MeshStandardMaterial[];
  isRigged: boolean;
}

export class AssetManager {
  private static instance: AssetManager | null = null;
  private readonly loader: GLTFLoader;
  private garrikGltfPromise: Promise<GLTF> | null = null;
  private garrikGltf: GLTF | null = null;
  private warhammerGltf: GLTF | null = null;
  private garrikLoadedListeners: Array<() => void> = [];

  private constructor() {
    this.loader = new GLTFLoader();
  }

  public static getInstance(): AssetManager {
    if (!this.instance) {
      this.instance = new AssetManager();
    }
    return this.instance;
  }

  public isGarrikReady(): boolean {
    return this.garrikGltf !== null;
  }

  public onGarrikReady(cb: () => void): void {
    if (this.garrikGltf) {
      cb();
      return;
    }
    this.garrikLoadedListeners.push(cb);
  }

  /**
   * Preloads `/models/garrik/garrik.glb` (and optionally `/models/garrik/warhammer.glb`).
   * Parses once and shares geometry/textures across all Garrik instances.
   */
  public preloadGarrik(): Promise<GLTF> {
    if (this.garrikGltfPromise) return this.garrikGltfPromise;

    this.garrikGltfPromise = new Promise((resolve, reject) => {
      this.loader.load(
        '/models/garrik/garrik.glb',
        (gltf) => {
          this.garrikGltf = gltf;
          console.log(
            `[AssetManager] Loaded garrik.glb (${gltf.animations.length} skeletal clips)`
          );
          for (const listener of this.garrikLoadedListeners) {
            listener();
          }
          this.garrikLoadedListeners = [];
          resolve(gltf);
        },
        undefined,
        (err) => {
          console.warn('[AssetManager] Failed to load /models/garrik/garrik.glb:', err);
          reject(err);
        }
      );

      // Opportunistically preload standalone warhammer.glb only if a real binary GLB exists (skip Vite HTML fallback)
      fetch('/models/garrik/warhammer.glb', { method: 'HEAD' })
        .then((res) => {
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (res.ok && !ct.includes('text/html')) {
            this.loader.load('/models/garrik/warhammer.glb', (wGltf) => {
              this.warhammerGltf = wGltf;
              console.log('[AssetManager] Loaded standalone warhammer.glb');
            });
          }
        })
        .catch(() => {
          // Procedural chunky Dwarven Mithril Warhammer fallback will be used
        });
    });

    return this.garrikGltfPromise;
  }

  /**
   * Instantiates Thane Garrik (The "Unburdened") from the preloaded GLB,
   * configures PBR Mithril materials for torchlight reflection, and attaches the chunky warhammer.
   */
  public createGarrikInstance(): GarrikInstanceBundle | null {
    if (!this.garrikGltf) return null;

    const root = new THREE.Group();
    const clonedScene = SkeletonUtils.clone(this.garrikGltf.scene);
    const mithrilMaterials: THREE.MeshStandardMaterial[] = [];
    let isRigged = false;
    let rightHandBone: THREE.Object3D | null = null;

    // 1. Inspect child meshes (`body`, `armor`, `boots`, `weapon`) & configure PBR materials
    clonedScene.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) {
        isRigged = true;
        const lower = obj.name.toLowerCase();
        if (
          !rightHandBone &&
          (lower.includes('righthand') ||
            lower.includes('hand_r') ||
            lower.includes('hand.r') ||
            lower.includes('r_hand'))
        ) {
          rightHandBone = obj;
        }
      }

      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        const meshName = (mesh.name || '').toLowerCase();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const clonedMats: THREE.Material[] = [];

        for (const m of mats) {
          const clonedMat = m.clone();
          if ((clonedMat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const std = clonedMat as THREE.MeshStandardMaterial;

            // Calibrate PBR response so Meshy AI's textured Mithril arm/leg plate catches warm torchlight!
            std.envMapIntensity = 1.65;
            if (meshName.includes('armor') || meshName.includes('boots') || meshName.includes('weapon')) {
              std.metalness = Math.max(std.metalness, 0.85);
              std.roughness = Math.min(std.roughness, 0.34);
              mithrilMaterials.push(std);
            } else if (meshName.includes('body')) {
              std.metalness = Math.min(std.metalness, 0.12);
              std.roughness = Math.max(std.roughness, 0.72);
            } else {
              // Unified Meshy AI single-mesh texture: preserve metallicRoughnessTexture and boost luminance
              std.roughness = Math.min(std.roughness, 0.82);
              mithrilMaterials.push(std);
            }
            std.needsUpdate = true;
          }
          clonedMats.push(clonedMat);
        }

        mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
      }
    });

    // 2. Normalize bounding box so Garrik stands 2.1 world units tall with boots grounded at y = 0
    const box = new THREE.Box3().setFromObject(clonedScene);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const targetHeight = 2.15;
    const scale = size.y > 0.01 ? targetHeight / size.y : 1.5;
    clonedScene.scale.setScalar(scale);
    clonedScene.position.set(
      -center.x * scale,
      -box.min.y * scale,
      -center.z * scale
    );

    const modelRoot = new THREE.Group();
    modelRoot.add(clonedScene);
    root.add(modelRoot);

    // 3. Weapon Attachment (standalone warhammer.glb or chunky Dwarven Mithril Warhammer)
    const weaponMesh = this.buildChunkyWarhammer(mithrilMaterials);

    // Motion-blur swing trail attached to the warhammer head
    const trailGeo = new THREE.RingGeometry(0.95, 2.35, 24, 1, -Math.PI * 0.45, Math.PI * 0.9);
    trailGeo.rotateX(-Math.PI / 2);
    const trailMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    const motionBlurArc = new THREE.Mesh(trailGeo, trailMat);
    motionBlurArc.position.set(0, 1.05, 0.45);
    root.add(motionBlurArc);

    let weaponSocket: THREE.Object3D;
    if (rightHandBone) {
      weaponSocket = new THREE.Group();
      weaponSocket.add(weaponMesh);
      (rightHandBone as THREE.Object3D).add(weaponSocket);
    } else {
      // Calibrated right-hand gauntlet socket pivot for Meshy A-pose (+Z facing => Right Hand is -X)
      weaponSocket = new THREE.Group();
      weaponSocket.position.set(-0.84, 0.96, 0.18);
      weaponSocket.rotation.set(0.32, -0.15, 0.35);
      weaponSocket.add(weaponMesh);
      modelRoot.add(weaponSocket);
    }

    return {
      root,
      modelRoot,
      weaponSocket,
      weaponMesh,
      motionBlurArc,
      animations: this.garrikGltf.animations || [],
      mithrilMaterials,
      isRigged,
    };
  }

  private buildChunkyWarhammer(
    mithrilMaterials: THREE.MeshStandardMaterial[]
  ): THREE.Object3D {
    if (this.warhammerGltf) {
      const cloned = this.warhammerGltf.scene.clone(true);
      cloned.scale.setScalar(1.0);
      return cloned;
    }

    // Comically chunky Dwarven Mithril Warhammer (oversized hammerhead + burnished bronze runes)
    const hammer = new THREE.Group();

    const haftMat = new THREE.MeshStandardMaterial({
      color: 0x4f3018,
      roughness: 0.82,
      metalness: 0.1,
    });
    const mithrilMat = new THREE.MeshStandardMaterial({
      color: 0xd4dde8,
      metalness: 0.9,
      roughness: 0.24,
      envMapIntensity: 1.85,
    });
    const bronzeMat = new THREE.MeshStandardMaterial({
      color: 0xd49c42,
      metalness: 0.78,
      roughness: 0.3,
      envMapIntensity: 1.5,
    });
    mithrilMaterials.push(mithrilMat);

    // Long heavy haft
    const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 1.85, 10), haftMat);
    haft.position.y = 0.55;
    haft.castShadow = true;

    // Pommel cap
    const pommel = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 0), bronzeMat);
    pommel.position.y = -0.38;

    // Comically Chunky Mithril Hammerhead
    const headCore = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.52, 0.96), mithrilMat);
    headCore.position.y = 1.48;
    headCore.castShadow = true;

    // Beveled striking faces front & back
    const faceGeo = new THREE.CylinderGeometry(0.32, 0.36, 0.14, 8);
    faceGeo.rotateX(Math.PI / 2);
    const frontFace = new THREE.Mesh(faceGeo, mithrilMat);
    frontFace.position.set(0, 1.48, 0.52);
    const backFace = new THREE.Mesh(faceGeo, mithrilMat);
    backFace.position.set(0, 1.48, -0.52);

    // Burnished Bronze Dwarven Bands & Crown Spike
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.61, 0.57, 0.24), bronzeMat);
    band.position.y = 1.48;
    const crownSpike = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.32, 6), bronzeMat);
    crownSpike.position.y = 1.88;

    hammer.add(haft, pommel, headCore, frontFace, backFace, band, crownSpike);
    // Tilt forward so the warhammer reads aggressively from the 3/4 isometric camera
    hammer.rotation.x = Math.PI * 0.38;
    return hammer;
  }
}
