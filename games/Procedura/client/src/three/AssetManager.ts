import * as THREE from 'three';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export type GarrikAnimationMode = 'clip-based' | 'procedural-rig';
export type RigAnimationMode = GarrikAnimationMode;

export interface GarrikBoneMap {
  hips: THREE.Bone | null;
  spine: THREE.Bone | null;
  spine1: THREE.Bone | null;
  spine2: THREE.Bone | null;
  neck: THREE.Bone | null;
  head: THREE.Bone | null;
  leftShoulder: THREE.Bone | null;
  leftArm: THREE.Bone | null;
  leftForeArm: THREE.Bone | null;
  leftHand: THREE.Bone | null;
  rightShoulder: THREE.Bone | null;
  rightArm: THREE.Bone | null;
  rightForeArm: THREE.Bone | null;
  rightHand: THREE.Bone | null;
  leftUpLeg: THREE.Bone | null;
  leftLeg: THREE.Bone | null;
  leftFoot: THREE.Bone | null;
  rightUpLeg: THREE.Bone | null;
  rightLeg: THREE.Bone | null;
  rightFoot: THREE.Bone | null;
}

export type HumanoidBoneMap = GarrikBoneMap;

export interface GarrikInstanceBundle {
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  weaponSocket: THREE.Object3D;
  weaponMesh: THREE.Object3D;
  motionBlurArc: THREE.Mesh;
  animations: THREE.AnimationClip[];
  mithrilMaterials: THREE.MeshStandardMaterial[];
  bones: GarrikBoneMap;
  allBones: THREE.Bone[];
  boneCount: number;
  animationMode: GarrikAnimationMode;
  isRigged: boolean;
}

export interface LyraInstanceBundle {
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  shieldBowMesh: THREE.Object3D;
  animations: THREE.AnimationClip[];
  bones: HumanoidBoneMap;
  allBones: THREE.Bone[];
  boneCount: number;
  animationMode: RigAnimationMode;
  isRigged: boolean;
}

const REQUIRED_CLIP_PATTERNS: Record<string, string[]> = {
  idle: ['idle', 'stand', 'breath'],
  run: ['run', 'running', 'sprint', 'walk', 'dash'],
  attack_cleave: ['attack_cleave', 'cleave', 'attack_light', 'attack_heavy', 'slash', 'attack'],
  skill_slam: ['skill_slam', 'slam', 'earthquake', 'jump'],
  die: ['die', 'death', 'fall'],
};

/**
 * Normalizes Mixamo / SmartRig / Auto-Rig bone names by stripping common prefixes
 * (e.g., `mixamorig:RightHand`, `mixamorig_RightHand`, `mixamorigRightHand` -> `righthand`).
 */
export function normalizeBoneName(rawName: string): string {
  return rawName
    .toLowerCase()
    .replace(/^mixamorig[:_]?/, '')
    .replace(/^armature[:_]?/, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Defensively resolves standard humanoid / Mixamo bones from a rigged scene hierarchy.
 */
export function resolveGarrikBones(root: THREE.Object3D): {
  bones: GarrikBoneMap;
  allBones: THREE.Bone[];
} {
  const allBones: THREE.Bone[] = [];
  const byNorm = new Map<string, THREE.Bone>();

  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      const bone = obj as THREE.Bone;
      allBones.push(bone);
      const norm = normalizeBoneName(bone.name || '');
      if (norm && !byNorm.has(norm)) {
        byNorm.set(norm, bone);
      }
    }
  });

  const pick = (...candidates: string[]): THREE.Bone | null => {
    for (const c of candidates) {
      const exact = byNorm.get(c);
      if (exact) return exact;
    }
    for (const c of candidates) {
      for (const [k, bone] of byNorm.entries()) {
        if (k.endsWith(c) || k === c) return bone;
      }
    }
    return null;
  };

  const bones: GarrikBoneMap = {
    hips: pick('hips', 'pelvis', 'root'),
    spine: pick('spine'),
    spine1: pick('spine1'),
    spine2: pick('spine2', 'chest'),
    neck: pick('neck'),
    head: pick('head'),
    leftShoulder: pick('leftshoulder', 'claviclel', 'shoulderl'),
    leftArm: pick('leftarm', 'upperarml', 'arml'),
    leftForeArm: pick('leftforearm', 'lowerarml', 'forearml'),
    leftHand: pick('lefthand', 'handl'),
    rightShoulder: pick('rightshoulder', 'clavicler', 'shoulderr'),
    rightArm: pick('rightarm', 'upperarmr', 'armr'),
    rightForeArm: pick('rightforearm', 'lowerarmr', 'forearmr'),
    rightHand: pick('righthand', 'handr'),
    leftUpLeg: pick('leftupleg', 'thighl', 'uplegl'),
    leftLeg: pick('leftleg', 'calfl', 'shinl', 'legl'),
    leftFoot: pick('leftfoot', 'footl'),
    rightUpLeg: pick('rightupleg', 'thighr', 'uplegr'),
    rightLeg: pick('rightleg', 'calfr', 'shinr', 'legr'),
    rightFoot: pick('rightfoot', 'footr'),
  };

  return { bones, allBones };
}

export const resolveHumanoidBones = resolveGarrikBones;

const REQUIRED_LYRA_CLIP_PATTERNS: Record<string, string[]> = {
  idle: ['idle', 'stand', 'breath'],
  run: ['run', 'running', 'sprint', 'walk'],
  aim_snipe: ['aim', 'snipe', 'draw', 'bow'],
  fire: ['fire', 'shoot', 'release'],
  toss_herb: ['toss', 'throw', 'cast', 'herb'],
  vault: ['vault', 'dash', 'hop', 'jump'],
  die: ['die', 'death', 'fall'],
};

/**
 * Determines whether all 5 required states have embedded animation clips (`clip-based`)
 * or whether the skeletal rig should run in bone-driven `procedural-rig` mode.
 */
export function detectAnimationMode(clips: THREE.AnimationClip[]): GarrikAnimationMode {
  if (!clips || clips.length === 0) return 'procedural-rig';
  const matchedStates = Object.values(REQUIRED_CLIP_PATTERNS).filter((patterns) =>
    clips.some((clip) => {
      const lower = (clip.name || '').toLowerCase();
      return patterns.some((p) => lower.includes(p));
    })
  );
  return matchedStates.length >= 5 ? 'clip-based' : 'procedural-rig';
}

export function detectLyraAnimationMode(clips: THREE.AnimationClip[]): RigAnimationMode {
  if (!clips || clips.length === 0) return 'procedural-rig';
  const matchedStates = Object.values(REQUIRED_LYRA_CLIP_PATTERNS).filter((patterns) =>
    clips.some((clip) => {
      const lower = (clip.name || '').toLowerCase();
      return patterns.some((p) => lower.includes(p));
    })
  );
  return matchedStates.length >= 7 ? 'clip-based' : 'procedural-rig';
}

export class AssetManager {
  private static instance: AssetManager | null = null;
  private readonly loader: GLTFLoader;
  private garrikGltfPromise: Promise<GLTF> | null = null;
  private garrikGltf: GLTF | null = null;
  private warhammerGltf: GLTF | null = null;
  private garrikLoadedListeners: Array<() => void> = [];

  private lyraLoadPromise: Promise<{ lyra: GLTF; shieldBow: GLTF }> | null = null;
  private lyraGltf: GLTF | null = null;
  private shieldBowGltf: GLTF | null = null;
  private lyraLoadedListeners: Array<() => void> = [];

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

  public isLyraReady(): boolean {
    return this.lyraGltf !== null && this.shieldBowGltf !== null;
  }

  public onLyraReady(cb: () => void): void {
    if (this.isLyraReady()) {
      cb();
      return;
    }
    this.lyraLoadedListeners.push(cb);
  }

  /**
   * Preloads `/models/lyra/lyra.glb` and `/models/lyra/shield_bow.glb` in parallel.
   * Parses once and shares underlying geometry/textures across all Lyra instances.
   */
  public preloadLyra(): Promise<{ lyra: GLTF; shieldBow: GLTF }> {
    if (this.lyraLoadPromise) return this.lyraLoadPromise;

    const loadGltf = (url: string): Promise<GLTF> =>
      new Promise((resolve, reject) => {
        this.loader.load(url, resolve, undefined, reject);
      });

    this.lyraLoadPromise = Promise.all([
      loadGltf('/models/lyra/lyra.glb'),
      loadGltf('/models/lyra/shield_bow.glb'),
    ])
      .then(([lyra, shieldBow]) => {
        this.lyraGltf = lyra;
        this.shieldBowGltf = shieldBow;
        const { bones, allBones } = resolveHumanoidBones(lyra.scene);
        const mode = detectLyraAnimationMode(lyra.animations || []);
        const clipNames = (lyra.animations || []).map((c) => c.name).join(', ') || 'none';
        const socketName = bones.leftForeArm?.name ?? bones.leftHand?.name ?? 'MISSING';
        console.log(
          `[AssetManager] Loaded lyra.glb & shield_bow.glb: ${allBones.length} bones, socketCandidate="${socketName}", mode="${mode}" (embedded clips: ${clipNames})`
        );
        for (const listener of this.lyraLoadedListeners) {
          listener();
        }
        this.lyraLoadedListeners = [];
        return { lyra, shieldBow };
      })
      .catch((err) => {
        console.warn('[AssetManager] Failed to load Lyra GLB assets:', err);
        this.lyraLoadPromise = null;
        throw err;
      });

    return this.lyraLoadPromise;
  }

  /**
   * Instantiates Lyra (Briar-Ranger) normalized to ~1.75 world units tall grounded at y = 0,
   * facing +Z, casting shadows, alongside a cloned shield_bow.glb mesh ready for LyraRig socketing.
   * Refuses to instantiate if the humanoid skeleton or LeftForeArm/LeftHand socket bone is missing.
   */
  public createLyraInstance(): LyraInstanceBundle | null {
    if (!this.lyraGltf || !this.shieldBowGltf) return null;

    const root = new THREE.Group();
    const clonedScene = SkeletonUtils.clone(this.lyraGltf.scene);
    const { bones, allBones } = resolveHumanoidBones(clonedScene);
    const boneCount = allBones.length;

    if (boneCount === 0 || (!bones.leftForeArm && !bones.leftHand)) {
      console.error(
        `[AssetManager] ERROR: lyra.glb lacks a valid humanoid skeleton or LeftForeArm/LeftHand bone (bones=${boneCount}). Refusing root-mesh workaround.`
      );
      return null;
    }

    const animations = this.lyraGltf.animations || [];
    const animationMode = detectLyraAnimationMode(animations);

    // 1. Configure shadows & warm painterly lighting response on Lyra's SkinnedMesh
    clonedScene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;

        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const std = m as THREE.MeshStandardMaterial;
            std.envMapIntensity = 1.25;
            std.needsUpdate = true;
          }
        }
      }
    });

    // 2. Normalize height to ~1.75 world units, grounded flush at y = 0, facing +Z
    clonedScene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(clonedScene);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const targetHeight = 1.75;
    const scale = size.y > 0.01 ? targetHeight / size.y : 1.09375;
    clonedScene.scale.setScalar(scale);
    clonedScene.position.set(
      -center.x * scale,
      -box.min.y * scale,
      -center.z * scale
    );

    const modelRoot = new THREE.Group();
    modelRoot.add(clonedScene);
    root.add(modelRoot);

    // 3. Clone shield_bow.glb (shares underlying BufferGeometry & Textures for zero-copy reuse)
    const shieldBowMesh = this.shieldBowGltf.scene.clone(true);
    shieldBowMesh.name = 'LyraShieldBowMesh';
    shieldBowMesh.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
      }
    });

    root.updateMatrixWorld(true);

    return {
      root,
      modelRoot,
      shieldBowMesh,
      animations,
      bones,
      allBones,
      boneCount,
      animationMode,
      isRigged: true,
    };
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
          const { allBones } = resolveGarrikBones(gltf.scene);
          const mode = detectAnimationMode(gltf.animations || []);
          const clipNames = (gltf.animations || []).map((c) => c.name).join(', ') || 'none';
          console.log(
            `[AssetManager] Loaded garrik.glb: ${allBones.length} bones, mode="${mode}" (embedded clips: ${clipNames})`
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

      // Opportunistically preload standalone warhammer.glb only if a real binary GLB exists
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
   * Instantiates Thane Garrik (The "Unburdened") from the preloaded rigged GLB,
   * validates skeleton bones, calibrates PBR Mithril materials, and sockets his warhammer onto RightHand.
   */
  public createGarrikInstance(): GarrikInstanceBundle | null {
    if (!this.garrikGltf) return null;

    const root = new THREE.Group();
    const clonedScene = SkeletonUtils.clone(this.garrikGltf.scene);
    const { bones, allBones } = resolveGarrikBones(clonedScene);
    const boneCount = allBones.length;

    if (boneCount === 0) {
      console.error(
        '[AssetManager] ERROR: garrik.glb contains 0 bones (static unrigged mesh). Refusing to fake skeletal animation.'
      );
      return null;
    }

    const animations = this.garrikGltf.animations || [];
    const animationMode = detectAnimationMode(animations);
    const mithrilMaterials: THREE.MeshStandardMaterial[] = [];

    // 1. Configure SkinnedMesh / Mesh shadows & PBR Mithril response to torchlight
    clonedScene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false; // Prevent skinned mesh culling during animated bounds changes

        const meshName = (mesh.name || '').toLowerCase();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const clonedMats: THREE.Material[] = [];

        for (const m of mats) {
          const clonedMat = m.clone();
          if ((clonedMat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const std = clonedMat as THREE.MeshStandardMaterial;
            std.envMapIntensity = 1.65;
            if (
              meshName.includes('armor') ||
              meshName.includes('boots') ||
              meshName.includes('weapon')
            ) {
              std.metalness = Math.max(std.metalness, 0.85);
              std.roughness = Math.min(std.roughness, 0.34);
              mithrilMaterials.push(std);
            } else if (meshName.includes('body')) {
              std.metalness = Math.min(std.metalness, 0.12);
              std.roughness = Math.max(std.roughness, 0.72);
            } else {
              std.roughness = Math.min(std.roughness, 0.84);
              mithrilMaterials.push(std);
            }
            std.needsUpdate = true;
          }
          clonedMats.push(clonedMat);
        }

        mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
      }
    });

    // 2. Normalize height to 2.15 world units grounded flush at y = 0, facing +Z
    clonedScene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(clonedScene);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const targetHeight = 2.15;
    const scale = size.y > 0.01 ? targetHeight / size.y : 1.25;
    clonedScene.scale.setScalar(scale);
    clonedScene.position.set(
      -center.x * scale,
      -box.min.y * scale,
      -center.z * scale
    );

    const modelRoot = new THREE.Group();
    modelRoot.add(clonedScene);
    root.add(modelRoot);

    // 3. Attach Chunky Dwarven Mithril Warhammer directly to RightHand bone socket
    const weaponMesh = this.buildChunkyWarhammer(mithrilMaterials);
    const weaponSocket = new THREE.Group();
    weaponSocket.name = 'GarrikRightHandWeaponSocket';

    if (bones.rightHand) {
      // RightHand bone localY points along fingers; localX points ~UP in rest pose; localZ points ~FORWARD.
      // Rotating Z by -90 deg aligns the warhammer haft (+Y) cleanly upward & forward out of his right fist!
      weaponSocket.position.set(0.0, 0.08, 0.03);
      weaponSocket.rotation.set(0.15, 0.0, -Math.PI * 0.5);
      weaponSocket.scale.setScalar(0.82); // Compensate for clonedScene scale (~1.26)
      weaponSocket.add(weaponMesh);
      bones.rightHand.add(weaponSocket);
    } else {
      console.warn('[AssetManager] RightHand bone not found; weapon socket attached to modelRoot.');
      weaponSocket.position.set(-0.7, 1.0, 0.25);
      weaponSocket.add(weaponMesh);
      modelRoot.add(weaponSocket);
    }

    // Motion-blur swing ribbon synced to warhammer attacks
    const trailGeo = new THREE.RingGeometry(1.0, 2.55, 28, 1, -Math.PI * 0.5, Math.PI);
    trailGeo.rotateX(-Math.PI / 2);
    const trailMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const motionBlurArc = new THREE.Mesh(trailGeo, trailMat);
    motionBlurArc.position.set(0, 1.05, 0.45);
    root.add(motionBlurArc);

    // Update world matrices once so AnimationController can capture exact rest-pose axes
    root.updateMatrixWorld(true);

    console.log(
      `[AssetManager] Spawned Garrik rig: ${boneCount} bones, mode="${animationMode}", rightHandSocket="${bones.rightHand?.name ?? 'none'}"`
    );

    return {
      root,
      modelRoot,
      weaponSocket,
      weaponMesh,
      motionBlurArc,
      animations,
      mithrilMaterials,
      bones,
      allBones,
      boneCount,
      animationMode,
      isRigged: true,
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

    const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.062, 1.65, 10), haftMat);
    haft.position.y = 0.5;
    haft.castShadow = true;

    const pommel = new THREE.Mesh(new THREE.DodecahedronGeometry(0.1, 0), bronzeMat);
    pommel.position.y = -0.32;

    // Comically Chunky Mithril Hammerhead
    const headCore = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.48, 0.9), mithrilMat);
    headCore.position.y = 1.32;
    headCore.castShadow = true;

    const faceGeo = new THREE.CylinderGeometry(0.28, 0.33, 0.14, 8);
    faceGeo.rotateX(Math.PI / 2);
    const frontFace = new THREE.Mesh(faceGeo, mithrilMat);
    frontFace.position.set(0, 1.32, 0.49);
    const backFace = new THREE.Mesh(faceGeo, mithrilMat);
    backFace.position.set(0, 1.32, -0.49);

    const band = new THREE.Mesh(new THREE.BoxGeometry(0.57, 0.53, 0.22), bronzeMat);
    band.position.y = 1.32;
    const crownSpike = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 6), bronzeMat);
    crownSpike.position.y = 1.7;

    hammer.add(haft, pommel, headCore, frontFace, backFace, band, crownSpike);
    return hammer;
  }
}
