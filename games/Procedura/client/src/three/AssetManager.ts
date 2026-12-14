import * as THREE from 'three';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { WorldBossId } from '../../../shared/worldBosses';
import {
  ALL_SHARED_ANIMATION_PACKS,
  ClipRole,
  HERO_CLIP_ROLES,
  SharedAnimationPackId,
  loadSharedAnimationPack,
  mergeAnimationClipsByRole,
  resolveClipRoleMap,
} from './ClipAnimationAdapter';

export type GarrikAnimationMode = 'clip-based' | 'procedural-rig';
export type RigAnimationMode = GarrikAnimationMode;

/**
 * Hero world-space height normalization targets (~1.53 world units per real meter so heroes
 * read crisply from the angled 3/4 isometric MOBA camera):
 * - Fungalina (~1.60m tall Briar-Ranger): 2.45 world units (58% taller than stout Dwarf Barney)
 * - Brrr-gitta (~1.55m Scandinavian princess Frostbinder): 2.35 world units
 * - Barney McBare (~1.01m stout Dwarf Vanguard): 1.55 world units
 * Pure GPU matrix scaling preserves 100% of original `.glb` vertex & PBR texture resolution.
 */
export const LYRA_TARGET_HEIGHT = 2.45;
export const MIRELLA_TARGET_HEIGHT = 2.35;
export const BEDPANIA_TARGET_HEIGHT = 2.38;
export const SNEAKSWORTH_TARGET_HEIGHT = 2.28;
export const BARNABY_TARGET_HEIGHT = 2.24;
export const REGINALD_TARGET_HEIGHT = 2.54;
export const GARRIK_TARGET_HEIGHT = 1.55;
export const VAELEN_TARGET_HEIGHT = 1.65;

export const HERO_WEAPON_PROP_URLS = {
  brass_dagger: '/models/sneaksworth/brass_dagger.glb',
  steamer_trunk: '/models/reginald/steamer_trunk.glb',
  brass_bedpan: '/models/bedpania/brass_bedpan.glb',
  form12b_stamp: '/models/barnaby/form12b_stamp.glb',
  salve_jar: '/models/vaelen/salve_jar.glb',
} as const;

export const MIRELLA_ASSET_URLS = {
  ice_shard: '/models/mirella/ice_shard.glb',
  glacial_pillar: '/models/mirella/glacial_pillar.glb',
  frozen_cage: '/models/mirella/frozen_cage.glb',
  silver_teacup: '/models/mirella/silver_teacup.glb',
} as const;

export type MirellaAssetKind = keyof typeof MIRELLA_ASSET_URLS;

export const BARNABY_SUMMON_MODEL_URLS = {
  intern: '/models/barnaby/intern.glb',
  auditor: '/models/barnaby/auditor.glb',
} as const;

export type BarnabySummonModelKind = keyof typeof BARNABY_SUMMON_MODEL_URLS;

/**
 * Barnaby summon models wired in code whose `.glb` files are not yet generated/shipped.
 * Remove an entry once its `.glb` is placed in `client/public/models/barnaby/` so
 * `preloadBarnabySummons()` and `loadBarnabySummonModel()` avoid 404 requests in the meantime.
 */
export const PENDING_BARNABY_SUMMON_MODELS: ReadonlySet<BarnabySummonModelKind> = new Set([]);

export const WORLD_BOSS_MODEL_URLS = {
  grommak: '/models/bosses/grommak.glb',
  balgorath: '/models/bosses/balgorath.glb',
  skald_vyr: '/models/bosses/skald_vyr.glb',
  brinemantle: '/models/bosses/brinemantle.glb',
} as const;

export type WorldBossModelId = keyof typeof WORLD_BOSS_MODEL_URLS;
export type DedicatedWorldBossId = 'balgorath' | 'skald_vyr' | 'brinemantle';

export const CUSTOM_ENEMY_MODEL_URLS = {
  mosswood_bulwark: '/models/enemies/mosswood_bulwark.glb',
  fernwood_alchemist: '/models/enemies/fernwood_alchemist.glb',
  skullcap_siren: '/models/enemies/skullcap_siren.glb',
} as const;

export type CustomEnemyModelId = keyof typeof CUSTOM_ENEMY_MODEL_URLS;

export function enhancePbrTextureQuality(mat: THREE.MeshStandardMaterial): void {
  const maps = [
    mat.map,
    mat.normalMap,
    mat.roughnessMap,
    mat.metalnessMap,
    mat.aoMap,
    mat.emissiveMap,
  ];
  for (const tex of maps) {
    if (!tex) continue;
    tex.anisotropy = Math.max(tex.anisotropy || 1, 8);
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
  }
}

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
  clipMap?: Map<ClipRole, THREE.AnimationClip>;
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
  clipMap?: Map<ClipRole, THREE.AnimationClip>;
  bones: HumanoidBoneMap;
  allBones: THREE.Bone[];
  boneCount: number;
  animationMode: RigAnimationMode;
  isRigged: boolean;
}

export interface VaelenInstanceBundle {
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  headTopBone: THREE.Bone | null;
  animations: THREE.AnimationClip[];
  clipMap?: Map<ClipRole, THREE.AnimationClip>;
  bones: HumanoidBoneMap;
  allBones: THREE.Bone[];
  boneCount: number;
  animationMode: RigAnimationMode;
  isRigged: boolean;
}

export interface MirellaSelfChillShaderHandle {
  material: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
  baseRoughness: number;
  uniforms: {
    uSelfChill: { value: number };
    uChillTime: { value: number };
  };
}

export interface MirellaInstanceBundle {
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  headTopBone: THREE.Bone | null;
  headFrontNode: THREE.Object3D | null;
  animations: THREE.AnimationClip[];
  clipMap?: Map<ClipRole, THREE.AnimationClip>;
  materials: THREE.MeshStandardMaterial[];
  selfChillHandles: MirellaSelfChillShaderHandle[];
  bones: HumanoidBoneMap;
  allBones: THREE.Bone[];
  boneCount: number;
  animationMode: RigAnimationMode;
  isRigged: boolean;
  normalizedHeight: number;
  scaleFactor: number;
  boundingBox: THREE.Box3;
}

export interface BedpaniaTonicShaderHandle {
  material: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
  baseRoughness: number;
  uniforms: {
    uHiccupPulse: { value: number };
    uTonicTime: { value: number };
  };
}

export interface BedpaniaInstanceBundle {
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  headTopBone: THREE.Bone | null;
  headFrontNode: THREE.Object3D | null;
  animations: THREE.AnimationClip[];
  clipMap?: Map<ClipRole, THREE.AnimationClip>;
  materials: THREE.MeshStandardMaterial[];
  tonicHandles: BedpaniaTonicShaderHandle[];
  bones: HumanoidBoneMap;
  allBones: THREE.Bone[];
  boneCount: number;
  animationMode: RigAnimationMode;
  isRigged: boolean;
  normalizedHeight: number;
  scaleFactor: number;
  boundingBox: THREE.Box3;
}

export interface Batch4HeroInstanceBundle {
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  headTopBone: THREE.Bone | null;
  headFrontNode: THREE.Object3D | null;
  animations: THREE.AnimationClip[];
  clipMap?: Map<ClipRole, THREE.AnimationClip>;
  materials: THREE.MeshStandardMaterial[];
  bones: HumanoidBoneMap;
  allBones: THREE.Bone[];
  boneCount: number;
  animationMode: RigAnimationMode;
  isRigged: boolean;
  normalizedHeight: number;
  scaleFactor: number;
  boundingBox: THREE.Box3;
}

export type SneaksworthInstanceBundle = Batch4HeroInstanceBundle;
export type BarnabyInstanceBundle = Batch4HeroInstanceBundle;
export type ReginaldInstanceBundle = Batch4HeroInstanceBundle;

export function attachBedpaniaTonicHook(
  std: THREE.MeshStandardMaterial
): BedpaniaTonicShaderHandle {
  // Keep envMapIntensity balanced (1.18) so her starched white nurse's apron/cap never blow out under ACES
  std.envMapIntensity = 1.18;
  enhancePbrTextureQuality(std);

  const uniforms = {
    uHiccupPulse: { value: 0.0 },
    uTonicTime: { value: 0.0 },
  };

  std.customProgramCacheKey = () => 'bedpania-tonic-hiccup-v1';
  std.onBeforeCompile = (shader) => {
    shader.uniforms.uHiccupPulse = uniforms.uHiccupPulse;
    shader.uniforms.uTonicTime = uniforms.uTonicTime;

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uHiccupPulse;
uniform float uTonicTime;`
      )
      .replace(
        '#include <dithering_fragment>',
        `if (uHiccupPulse > 0.001) {
  vec3 bNorm = normalize(vNormal);
  vec3 bView = normalize(vViewPosition);
  float bFresnel = pow(1.0 - clamp(abs(dot(bNorm, bView)), 0.0, 1.0), 2.2);
  float bFizz = 0.85 + 0.15 * sin(uTonicTime * 11.0);
  float bMask = clamp(bFresnel * 0.78 * uHiccupPulse * bFizz, 0.0, 0.65);
  vec3 bTonicCol = vec3(0.32, 0.92, 0.82);
  float bLuma = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
  float bGuard = 1.0 - smoothstep(0.72, 0.98, bLuma) * 0.55;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.8 + bTonicCol * 0.42, bMask * bGuard);
}
#include <dithering_fragment>`
      );
  };
  std.needsUpdate = true;

  return {
    material: std,
    baseColor: std.color.clone(),
    baseEmissive: std.emissive.clone(),
    baseEmissiveIntensity: std.emissiveIntensity,
    baseRoughness: std.roughness,
    uniforms,
  };
}

export function applyBedpaniaMaterialFiltering(root: THREE.Object3D): {
  materials: THREE.MeshStandardMaterial[];
  tonicHandles: BedpaniaTonicShaderHandle[];
} {
  const materials: THREE.MeshStandardMaterial[] = [];
  const tonicHandles: BedpaniaTonicShaderHandle[] = [];

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const clonedMats: THREE.Material[] = [];

      for (const m of mats) {
        const cloned = m.clone();
        if ((cloned as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const std = cloned as THREE.MeshStandardMaterial;
          const handle = attachBedpaniaTonicHook(std);
          materials.push(std);
          tonicHandles.push(handle);
        }
        clonedMats.push(cloned);
      }

      mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
    }
  });

  return { materials, tonicHandles };
}

/**
 * Attaches unified anisotropic/trilinear PBR filtering, balanced dungeon lighting contrast
 * (preserving matte plush wolf fur & quilted cloth alongside crisp metallic silver/sapphire highlights
 * without blowing out white fur), and a lightweight interpolated Self-Chill Fresnel rim/frost-crust
 * shader hook onto a cloned Brrr-gitta MeshStandardMaterial.
 */
export function attachMirellaSelfChillHook(
  std: THREE.MeshStandardMaterial
): MirellaSelfChillShaderHandle {
  // Keep envMapIntensity balanced (1.15) so silver filigree/sapphires stay crisp via the
  // baked metallic-roughness map while her bright white wolf-fur collar never blows out under ACES.
  std.envMapIntensity = 1.15;
  enhancePbrTextureQuality(std);

  const uniforms = {
    uSelfChill: { value: 0.0 },
    uChillTime: { value: 0.0 },
  };

  std.customProgramCacheKey = () => 'mirella-self-chill-v1';
  std.onBeforeCompile = (shader) => {
    shader.uniforms.uSelfChill = uniforms.uSelfChill;
    shader.uniforms.uChillTime = uniforms.uChillTime;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vMirellaLocalY;
varying vec3 vMirellaLocalPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vMirellaLocalY = position.y;
vMirellaLocalPos = position;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uSelfChill;
uniform float uChillTime;
varying float vMirellaLocalY;
varying vec3 vMirellaLocalPos;`
      )
      .replace(
        '#include <dithering_fragment>',
        `if (uSelfChill > 0.001) {
  vec3 mNorm = normalize(vNormal);
  vec3 mView = normalize(vViewPosition);
  float mFresnel = pow(1.0 - clamp(abs(dot(mNorm, mView)), 0.0, 1.0), 2.45);
  // Bias frost-crust toward coat, shoulders, and collar rim without washing out her rosy face
  float mCloakBand = smoothstep(0.32, 1.18, vMirellaLocalY) * (1.0 - smoothstep(1.26, 1.44, vMirellaLocalY));
  float mSparkle = 0.88 + 0.12 * sin(uChillTime * 5.2 + vMirellaLocalPos.x * 18.0 + vMirellaLocalPos.y * 14.0);
  float mFrostMask = clamp((mFresnel * 0.85 + mCloakBand * 0.28) * uSelfChill * mSparkle, 0.0, 0.72);
  vec3 mIceTint = vec3(0.56, 0.86, 1.0);
  // Gently cap bright white fur additive lift to avoid highlight blowout
  float mLuma = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
  float mHighlightGuard = 1.0 - smoothstep(0.68, 0.96, mLuma) * 0.55;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.76 + mIceTint * 0.42, mFrostMask * mHighlightGuard);
}
#include <dithering_fragment>`
      );
  };
  std.needsUpdate = true;

  return {
    material: std,
    baseColor: std.color.clone(),
    baseEmissive: std.emissive.clone(),
    baseEmissiveIntensity: std.emissiveIntensity,
    baseRoughness: std.roughness,
    uniforms,
  };
}

export function applyMirellaMaterialFiltering(root: THREE.Object3D): {
  materials: THREE.MeshStandardMaterial[];
  selfChillHandles: MirellaSelfChillShaderHandle[];
} {
  const materials: THREE.MeshStandardMaterial[] = [];
  const selfChillHandles: MirellaSelfChillShaderHandle[] = [];

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const clonedMats: THREE.Material[] = [];

      for (const m of mats) {
        const cloned = m.clone();
        if ((cloned as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const std = cloned as THREE.MeshStandardMaterial;
          const handle = attachMirellaSelfChillHook(std);
          materials.push(std);
          selfChillHandles.push(handle);
        }
        clonedMats.push(cloned);
      }

      mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
    }
  });

  return { materials, selfChillHandles };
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

const _tmpBonePosA = new THREE.Vector3();
const _tmpBonePosB = new THREE.Vector3();

/**
 * C-31: Computes anatomical feet-to-brow height strictly from skeletal joint transforms
 * (`LeftFoot`/`RightFoot` -> `Head`/`headfront`), never raw mesh `Box3.size.y` so tall hats,
 * crowns, flames, or plumes never shrink a hero's body scale.
 */
export function computeFeetToBrowHeight(
  root: THREE.Object3D,
  bones: HumanoidBoneMap,
  headFrontNode?: THREE.Object3D | null
): { feetY: number; browY: number; bodyHeight: number; statureEstimate: number } {
  root.updateMatrixWorld(true);

  let feetY = 0;
  if (bones.leftFoot && bones.rightFoot) {
    bones.leftFoot.getWorldPosition(_tmpBonePosA);
    bones.rightFoot.getWorldPosition(_tmpBonePosB);
    feetY = (_tmpBonePosA.y + _tmpBonePosB.y) * 0.5 - 0.14;
  } else if (bones.leftFoot || bones.rightFoot) {
    (bones.leftFoot ?? bones.rightFoot)!.getWorldPosition(_tmpBonePosA);
    feetY = _tmpBonePosA.y - 0.14;
  } else if (bones.leftLeg && bones.rightLeg) {
    bones.leftLeg.getWorldPosition(_tmpBonePosA);
    bones.rightLeg.getWorldPosition(_tmpBonePosB);
    feetY = (_tmpBonePosA.y + _tmpBonePosB.y) * 0.5 - 0.42;
  } else if (bones.hips) {
    bones.hips.getWorldPosition(_tmpBonePosA);
    feetY = _tmpBonePosA.y - 0.78;
  }

  let browY = feetY + 1.4;
  if (headFrontNode) {
    headFrontNode.getWorldPosition(_tmpBonePosA);
    browY = _tmpBonePosA.y + 0.12;
  } else if (bones.head) {
    bones.head.getWorldPosition(_tmpBonePosA);
    browY = _tmpBonePosA.y + 0.16;
  } else if (bones.neck) {
    bones.neck.getWorldPosition(_tmpBonePosA);
    browY = _tmpBonePosA.y + 0.24;
  }

  const bodyHeight = Math.max(0.4, browY - feetY);
  // Crown/hat-base stature is ~1.11x sole-to-brow across humanoid rigs.
  const statureEstimate = bodyHeight * 1.11;
  return { feetY, browY, bodyHeight, statureEstimate };
}

/**
 * Normalizes a cloned hero GLB via pure transform scaling from skeletal feet-to-brow height
 * and grounds boot soles flush at `y = 0.0000` (centered on X/Z).
 */
export function normalizeHeroScaleAndGround(
  clonedScene: THREE.Object3D,
  bones: HumanoidBoneMap,
  targetHeight: number,
  fallbackRawHeight = 1.55,
  headFrontNode?: THREE.Object3D | null
): { scaleFactor: number; boundingBox: THREE.Box3; normalizedHeight: number } {
  clonedScene.updateMatrixWorld(true);
  const { statureEstimate } = computeFeetToBrowHeight(clonedScene, bones, headFrontNode);
  const scaleFactor =
    statureEstimate > 0.01 ? targetHeight / statureEstimate : targetHeight / fallbackRawHeight;

  const rawBox = new THREE.Box3().setFromObject(clonedScene);
  const rawCenter = new THREE.Vector3();
  rawBox.getCenter(rawCenter);
  const minY = Number.isFinite(rawBox.min.y) ? rawBox.min.y : 0;

  clonedScene.scale.setScalar(scaleFactor);
  clonedScene.position.set(
    -rawCenter.x * scaleFactor,
    -minY * scaleFactor,
    -rawCenter.z * scaleFactor
  );
  clonedScene.updateMatrixWorld(true);

  const boundingBox = new THREE.Box3().setFromObject(clonedScene);
  const normalizedSize = new THREE.Vector3();
  boundingBox.getSize(normalizedSize);

  return {
    scaleFactor,
    boundingBox,
    normalizedHeight: normalizedSize.y,
  };
}

const REQUIRED_LYRA_CLIP_PATTERNS: Record<string, string[]> = {
  idle: ['idle', 'stand', 'breath'],
  run: ['run', 'running', 'sprint', 'walk'],
  aim_snipe: ['aim', 'snipe', 'draw', 'bow'],
  fire: ['fire', 'shoot', 'release'],
  toss_herb: ['toss', 'throw', 'cast', 'herb'],
  vault: ['vault', 'dash', 'hop', 'jump'],
  die: ['die', 'death', 'fall'],
};

const REQUIRED_VAELEN_CLIP_PATTERNS: Record<string, string[]> = {
  idle: ['idle', 'stand', 'breath'],
  run: ['run', 'running', 'sprint', 'walk'],
  cast_firebolt: ['firebolt', 'bolt', 'attack'],
  cast_nova: ['nova', 'blast', 'burst'],
  cast_wall: ['wall', 'sweep', 'barrier'],
  reheal_salve: ['salve', 'reheal', 'heal'],
  cast_meteor: ['meteor', 'summon', 'ultimate'],
  die: ['die', 'death', 'fall'],
};

export const MIRELLA_CLIP_MATCHERS: Record<string, string[]> = {
  idle: ['idle', 'stand', 'breath'],
  run: ['run', 'running', 'sprint', 'walk'],
  cast_frost: ['frost', 'shard', 'cast', 'attack'],
  cast_freeze: ['freeze', 'ring', 'nova'],
  cast_pillar: ['pillar', 'slam', 'glacial'],
  cast_blizzard: ['blizzard', 'storm', 'tempest'],
  self_chill: ['chill', 'shiver', 'cold'],
  hit: ['hit', 'stagger', 'hurt'],
  die: ['die', 'death', 'fall'],
  victory: ['victory', 'win', 'cheer'],
  idle_fidget_hand_warming: ['idle_fidget_hand_warming', 'idle_fidget_handwarming', 'hand_warming'],
  idle_fidget_tiara_adjustment: ['idle_fidget_tiara_adjustment', 'idle_fidget_tiara', 'tiara_adjustment'],
  idle_fidget_collar_retreat: ['idle_fidget_collar_retreat', 'idle_fidget_collar', 'collar_retreat'],
  idle_fidget_windup_chatter: ['idle_fidget_windup_chatter', 'idle_fidget_chatter', 'windup_chatter'],
  idle_fidget_royal_tea_service: [
    'idle_fidget_royal_tea_service',
    'idle_fidget_tea_service',
    'idle_fidget_tea',
    'royal_tea_service',
  ],
};

const REQUIRED_MIRELLA_CLIP_PATTERNS: Record<string, string[]> = {
  idle: MIRELLA_CLIP_MATCHERS.idle,
  run: MIRELLA_CLIP_MATCHERS.run,
  cast_frost: MIRELLA_CLIP_MATCHERS.cast_frost,
  cast_freeze: ['freeze', 'ring', 'blizzard', 'nova'],
  cast_pillar: MIRELLA_CLIP_MATCHERS.cast_pillar,
  self_chill: MIRELLA_CLIP_MATCHERS.self_chill,
  hit: MIRELLA_CLIP_MATCHERS.hit,
  die: MIRELLA_CLIP_MATCHERS.die,
  victory: MIRELLA_CLIP_MATCHERS.victory,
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

export function detectVaelenAnimationMode(clips: THREE.AnimationClip[]): RigAnimationMode {
  if (!clips || clips.length === 0) return 'procedural-rig';
  const matchedStates = Object.values(REQUIRED_VAELEN_CLIP_PATTERNS).filter((patterns) =>
    clips.some((clip) => {
      const lower = (clip.name || '').toLowerCase();
      return patterns.some((p) => lower.includes(p));
    })
  );
  return matchedStates.length >= 8 ? 'clip-based' : 'procedural-rig';
}

export function detectMirellaAnimationMode(clips: THREE.AnimationClip[]): RigAnimationMode {
  if (!clips || clips.length === 0) return 'procedural-rig';
  const matchedStates = Object.entries(REQUIRED_MIRELLA_CLIP_PATTERNS).filter(([state, patterns]) =>
    clips.some((clip) => {
      const lower = (clip.name || '').toLowerCase();
      if (state === 'idle' && lower.includes('fidget')) return false;
      return patterns.some((p) => lower.includes(p));
    })
  );
  return matchedStates.length >= 9 ? 'clip-based' : 'procedural-rig';
}

export function detectBedpaniaAnimationMode(clips: THREE.AnimationClip[]): RigAnimationMode {
  if (!clips || clips.length === 0) return 'procedural-rig';
  const required = [
    ['idle', 'stand'],
    ['run', 'running', 'walk'],
    ['leech', 'attack', 'cast'],
    ['poultice', 'throw'],
    ['bandage', 'wrap'],
    ['bedside', 'swat'],
    ['ward', 'ult'],
    ['hiccup'],
    ['die', 'death'],
  ];
  const matched = required.filter((patterns) =>
    clips.some((clip) => {
      const lower = (clip.name || '').toLowerCase();
      return patterns.some((p) => lower.includes(p));
    })
  );
  return matched.length >= 9 ? 'clip-based' : 'procedural-rig';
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

  private vaelenLoadPromise: Promise<GLTF> | null = null;
  private vaelenGltf: GLTF | null = null;
  private vaelenLoadedListeners: Array<() => void> = [];

  private mirellaLoadPromise: Promise<GLTF> | null = null;
  private mirellaGltf: GLTF | null = null;
  private mirellaLoadedListeners: Array<() => void> = [];

  private bedpaniaLoadPromise: Promise<GLTF> | null = null;
  private bedpaniaGltf: GLTF | null = null;
  private bedpaniaLoadedListeners: Array<() => void> = [];

  private sneaksworthLoadPromise: Promise<GLTF> | null = null;
  private sneaksworthGltf: GLTF | null = null;
  private sneaksworthLoadedListeners: Array<() => void> = [];

  private barnabyLoadPromise: Promise<GLTF> | null = null;
  private barnabyGltf: GLTF | null = null;
  private barnabyLoadedListeners: Array<() => void> = [];

  private reginaldLoadPromise: Promise<GLTF> | null = null;
  private reginaldGltf: GLTF | null = null;
  private reginaldLoadedListeners: Array<() => void> = [];

  private readonly heroWeaponPropCache = new Map<string, Promise<GLTF | null>>();
  private readonly barnabySummonCache = new Map<BarnabySummonModelKind, Promise<GLTF | null>>();
  private readonly mirellaAssetScenes = new Map<MirellaAssetKind, THREE.Object3D>();
  private readonly mirellaAssetPromises = new Map<MirellaAssetKind, Promise<THREE.Object3D | null>>();
  private readonly worldBossScenes = new Map<WorldBossModelId, THREE.Object3D>();
  private readonly worldBossPromises = new Map<WorldBossModelId, Promise<THREE.Object3D | null>>();
  private readonly sharedAnimationPacks = new Map<SharedAnimationPackId, THREE.AnimationClip[]>();

  private constructor() {
    this.loader = new GLTFLoader();
  }

  public static getInstance(): AssetManager {
    if (!this.instance) {
      this.instance = new AssetManager();
    }
    return this.instance;
  }

  /**
   * Preloads shared Mixamo animation packs (`humanoid_core`, `hero_combat`, `enemy_core`)
   * into memory so hero and enemy instances seamlessly augment their embedded clips.
   * Headless-Node safe (zero network requests / zero 404s when `window` or `fetch` is unavailable).
   */
  public async preloadSharedAnimationPacks(
    packIds: readonly SharedAnimationPackId[] = ALL_SHARED_ANIMATION_PACKS
  ): Promise<Map<SharedAnimationPackId, THREE.AnimationClip[]>> {
    const entries = await Promise.all(
      packIds.map(async (packId) => {
        const clips = await loadSharedAnimationPack(packId);
        if (clips.length > 0) {
          this.sharedAnimationPacks.set(packId, clips);
        }
        return [packId, clips] as const;
      })
    );
    return new Map(entries);
  }

  /** Returns cached shared animation pack clips synchronously in priority order. */
  public getSharedAnimationClips(packIds: readonly SharedAnimationPackId[]): THREE.AnimationClip[] {
    const out: THREE.AnimationClip[] = [];
    for (const packId of packIds) {
      const clips = this.sharedAnimationPacks.get(packId);
      if (clips && clips.length > 0) {
        out.push(...clips);
      }
    }
    return out;
  }

  private resolveHeroAnimations(
    embeddedClips: readonly THREE.AnimationClip[]
  ): { animations: THREE.AnimationClip[]; clipMap: Map<ClipRole, THREE.AnimationClip> } {
    return mergeAnimationClipsByRole(
      embeddedClips,
      this.getSharedAnimationClips(['humanoid_core', 'hero_combat']),
      HERO_CLIP_ROLES
    );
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

  public isVaelenReady(): boolean {
    return this.vaelenGltf !== null;
  }

  public onVaelenReady(cb: () => void): void {
    if (this.vaelenGltf) {
      cb();
      return;
    }
    this.vaelenLoadedListeners.push(cb);
  }

  public isMirellaReady(): boolean {
    return this.mirellaGltf !== null;
  }

  public onMirellaReady(cb: () => void): void {
    if (this.mirellaGltf) {
      cb();
      return;
    }
    this.mirellaLoadedListeners.push(cb);
  }

  public isBedpaniaReady(): boolean {
    return this.bedpaniaGltf !== null;
  }

  public onBedpaniaReady(cb: () => void): void {
    if (this.bedpaniaGltf) {
      cb();
      return;
    }
    this.bedpaniaLoadedListeners.push(cb);
  }

  public isSneaksworthReady(): boolean {
    return this.sneaksworthGltf !== null;
  }

  public onSneaksworthReady(cb: () => void): void {
    if (this.sneaksworthGltf) {
      cb();
      return;
    }
    this.sneaksworthLoadedListeners.push(cb);
  }

  public isBarnabyReady(): boolean {
    return this.barnabyGltf !== null;
  }

  public onBarnabyReady(cb: () => void): void {
    if (this.barnabyGltf) {
      cb();
      return;
    }
    this.barnabyLoadedListeners.push(cb);
  }

  public isReginaldReady(): boolean {
    return this.reginaldGltf !== null;
  }

  public onReginaldReady(cb: () => void): void {
    if (this.reginaldGltf) {
      cb();
      return;
    }
    this.reginaldLoadedListeners.push(cb);
  }

  public preloadSneaksworth(): Promise<GLTF> {
    void this.preloadSharedAnimationPacks(['humanoid_core', 'hero_combat']);
    if (this.sneaksworthLoadPromise) return this.sneaksworthLoadPromise;
    this.sneaksworthLoadPromise = new Promise((resolve, reject) => {
      this.loader.load(
        '/models/sneaksworth/sneaksworth.glb',
        (gltf) => {
          this.sneaksworthGltf = gltf;
          for (const listener of this.sneaksworthLoadedListeners) listener();
          this.sneaksworthLoadedListeners = [];
          resolve(gltf);
        },
        undefined,
        (err) => {
          console.warn('[AssetManager] Failed to load /models/sneaksworth/sneaksworth.glb:', err);
          this.sneaksworthLoadPromise = null;
          reject(err);
        }
      );
    });
    return this.sneaksworthLoadPromise;
  }

  public preloadBarnaby(): Promise<GLTF> {
    void this.preloadSharedAnimationPacks(['humanoid_core', 'hero_combat']);
    if (this.barnabyLoadPromise) return this.barnabyLoadPromise;
    this.barnabyLoadPromise = new Promise((resolve, reject) => {
      this.loader.load(
        '/models/barnaby/barnaby.glb',
        (gltf) => {
          this.barnabyGltf = gltf;
          for (const listener of this.barnabyLoadedListeners) listener();
          this.barnabyLoadedListeners = [];
          resolve(gltf);
        },
        undefined,
        (err) => {
          console.warn('[AssetManager] Failed to load /models/barnaby/barnaby.glb:', err);
          this.barnabyLoadPromise = null;
          reject(err);
        }
      );
    });
    return this.barnabyLoadPromise;
  }

  public preloadReginald(): Promise<GLTF> {
    void this.preloadSharedAnimationPacks(['humanoid_core', 'hero_combat']);
    if (this.reginaldLoadPromise) return this.reginaldLoadPromise;
    this.reginaldLoadPromise = new Promise((resolve, reject) => {
      this.loader.load(
        '/models/reginald/reginald.glb',
        (gltf) => {
          this.reginaldGltf = gltf;
          for (const listener of this.reginaldLoadedListeners) listener();
          this.reginaldLoadedListeners = [];
          resolve(gltf);
        },
        undefined,
        (err) => {
          console.warn('[AssetManager] Failed to load /models/reginald/reginald.glb:', err);
          this.reginaldLoadPromise = null;
          reject(err);
        }
      );
    });
    return this.reginaldLoadPromise;
  }

  private createBatch4HeroInstance(
    gltf: GLTF | null,
    heroLabel: string,
    targetHeight: number,
    fallbackRawHeight: number
  ): Batch4HeroInstanceBundle | null {
    if (!gltf) return null;

    const root = new THREE.Group();
    const clonedScene = SkeletonUtils.clone(gltf.scene);
    const { bones, allBones } = resolveHumanoidBones(clonedScene);
    const boneCount = allBones.length;

    if (boneCount === 0) {
      console.error(`[AssetManager] ERROR: ${heroLabel}.glb contains 0 bones.`);
      return null;
    }

    const headTopBone =
      allBones.find((b) => {
        const norm = normalizeBoneName(b.name || '');
        return norm === 'headtopend' || norm.endsWith('headtopend');
      }) ?? null;

    let headFrontNode: THREE.Object3D | null = null;
    const materials: THREE.MeshStandardMaterial[] = [];
    clonedScene.traverse((obj) => {
      if (!headFrontNode && normalizeBoneName(obj.name || '') === 'headfront') {
        headFrontNode = obj;
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const cloned = mats.map((m) => {
          const c = m.clone();
          if ((c as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const std = c as THREE.MeshStandardMaterial;
            std.envMapIntensity = 1.22;
            enhancePbrTextureQuality(std);
            materials.push(std);
          }
          return c;
        });
        mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0];
      }
    });

    const { scaleFactor } = normalizeHeroScaleAndGround(
      clonedScene,
      bones,
      targetHeight,
      fallbackRawHeight,
      headFrontNode
    );

    const modelRoot = new THREE.Group();
    modelRoot.add(clonedScene);
    root.add(modelRoot);
    root.updateMatrixWorld(true);

    const normalizedBox = new THREE.Box3().setFromObject(modelRoot);
    const normalizedSize = new THREE.Vector3();
    normalizedBox.getSize(normalizedSize);
    const { animations, clipMap } = this.resolveHeroAnimations(gltf.animations || []);

    return {
      root,
      modelRoot,
      headTopBone,
      headFrontNode,
      animations,
      clipMap,
      materials,
      bones,
      allBones,
      boneCount,
      animationMode: 'procedural-rig',
      isRigged: true,
      normalizedHeight: normalizedSize.y,
      scaleFactor,
      boundingBox: normalizedBox,
    };
  }

  public createSneaksworthInstance(): SneaksworthInstanceBundle | null {
    return this.createBatch4HeroInstance(
      this.sneaksworthGltf,
      'sneaksworth',
      SNEAKSWORTH_TARGET_HEIGHT,
      1.6
    );
  }

  public createBarnabyInstance(): BarnabyInstanceBundle | null {
    return this.createBatch4HeroInstance(
      this.barnabyGltf,
      'barnaby',
      BARNABY_TARGET_HEIGHT,
      1.5
    );
  }

  public createReginaldInstance(): ReginaldInstanceBundle | null {
    return this.createBatch4HeroInstance(
      this.reginaldGltf,
      'reginald',
      REGINALD_TARGET_HEIGHT,
      1.75
    );
  }

  /**
   * Preloads `/models/bedpania/bedpania.glb`.
   */
  public preloadBedpania(): Promise<GLTF> {
    void this.preloadSharedAnimationPacks(['humanoid_core', 'hero_combat']);
    if (this.bedpaniaLoadPromise) return this.bedpaniaLoadPromise;

    this.bedpaniaLoadPromise = new Promise((resolve, reject) => {
      this.loader.load(
        '/models/bedpania/bedpania.glb',
        (gltf) => {
          this.bedpaniaGltf = gltf;
          const { allBones } = resolveHumanoidBones(gltf.scene);
          const mode = detectBedpaniaAnimationMode(gltf.animations || []);
          const clipNames = (gltf.animations || []).map((c) => c.name).join(', ') || 'none';
          console.log(
            `[AssetManager] Loaded bedpania.glb: ${allBones.length} bones, mode="${mode}" (embedded clips: ${clipNames})`
          );
          for (const listener of this.bedpaniaLoadedListeners) {
            listener();
          }
          this.bedpaniaLoadedListeners = [];
          resolve(gltf);
        },
        undefined,
        (err) => {
          console.warn('[AssetManager] Failed to load /models/bedpania/bedpania.glb:', err);
          this.bedpaniaLoadPromise = null;
          reject(err);
        }
      );
    });

    return this.bedpaniaLoadPromise;
  }

  /**
   * Instantiates Sister Bedpania from the preloaded rigged GLB:
   * - Pure transform scaling ONLY to BEDPANIA_TARGET_HEIGHT (2.38 world units)
   * - Boot soles grounded flush at y = 0, centered X/Z, facing +Z
   * - Unified anisotropic/trilinear PBR filtering + Tonic Hiccups shader hook
   */
  public createBedpaniaInstance(): BedpaniaInstanceBundle | null {
    if (!this.bedpaniaGltf) return null;

    const root = new THREE.Group();
    const clonedScene = SkeletonUtils.clone(this.bedpaniaGltf.scene);
    const { bones, allBones } = resolveHumanoidBones(clonedScene);
    const boneCount = allBones.length;

    if (boneCount === 0) {
      console.error(
        '[AssetManager] ERROR: bedpania.glb contains 0 bones (static unrigged mesh).'
      );
      return null;
    }

    const headTopBone =
      allBones.find((b) => {
        const norm = normalizeBoneName(b.name || '');
        return norm === 'headtopend' || norm.endsWith('headtopend');
      }) ?? null;

    let headFrontNode: THREE.Object3D | null = null;
    clonedScene.traverse((obj) => {
      if (!headFrontNode && normalizeBoneName(obj.name || '') === 'headfront') {
        headFrontNode = obj;
      }
    });

    const { animations, clipMap } = this.resolveHeroAnimations(this.bedpaniaGltf.animations || []);
    const animationMode = detectBedpaniaAnimationMode(animations);
    const { materials, tonicHandles } = applyBedpaniaMaterialFiltering(clonedScene);

    const { scaleFactor } = normalizeHeroScaleAndGround(
      clonedScene,
      bones,
      BEDPANIA_TARGET_HEIGHT,
      1.5,
      headFrontNode
    );

    const modelRoot = new THREE.Group();
    modelRoot.add(clonedScene);
    root.add(modelRoot);
    root.updateMatrixWorld(true);

    const normalizedBox = new THREE.Box3().setFromObject(modelRoot);
    const normalizedSize = new THREE.Vector3();
    normalizedBox.getSize(normalizedSize);

    return {
      root,
      modelRoot,
      headTopBone,
      headFrontNode,
      animations,
      clipMap,
      materials,
      tonicHandles,
      bones,
      allBones,
      boneCount,
      animationMode,
      isRigged: true,
      normalizedHeight: normalizedSize.y,
      scaleFactor,
      boundingBox: normalizedBox,
    };
  }

  /**
   * Preloads `/models/mirella/mirella.glb` and Brrr-gitta's 4 sculpted prop/VFX `.glb` assets
   * (`ice_shard`, `glacial_pillar`, `frozen_cage`, `silver_teacup`).
   * Parses once and shares underlying BufferGeometry & Textures across all Brrr-gitta instances.
   */
  public preloadMirella(): Promise<GLTF> {
    void this.preloadSharedAnimationPacks(['humanoid_core', 'hero_combat']);
    void this.preloadMirellaAssets();
    if (this.mirellaLoadPromise) return this.mirellaLoadPromise;

    this.mirellaLoadPromise = new Promise((resolve, reject) => {
      this.loader.load(
        '/models/mirella/mirella.glb',
        (gltf) => {
          this.mirellaGltf = gltf;
          const { allBones } = resolveHumanoidBones(gltf.scene);
          const mode = detectMirellaAnimationMode(gltf.animations || []);
          const clipNames = (gltf.animations || []).map((c) => c.name).join(', ') || 'none';
          console.log(
            `[AssetManager] Loaded mirella.glb: ${allBones.length} bones, mode="${mode}" (embedded clips: ${clipNames})`
          );
          for (const listener of this.mirellaLoadedListeners) {
            listener();
          }
          this.mirellaLoadedListeners = [];
          resolve(gltf);
        },
        undefined,
        (err) => {
          console.warn('[AssetManager] Failed to load /models/mirella/mirella.glb:', err);
          this.mirellaLoadPromise = null;
          reject(err);
        }
      );
    });

    return this.mirellaLoadPromise;
  }

  /**
   * Instantiates Brrr-gitta ("The Royal Ice-Cube") from the preloaded rigged GLB:
   * - Pure transform scaling ONLY to MIRELLA_TARGET_HEIGHT (2.35 world units)
   * - Boot soles grounded flush at y = 0, centered X/Z, facing +Z
   * - Unified anisotropic/trilinear PBR filtering + Self-Chill Fresnel shader hook
   */
  public createMirellaInstance(): MirellaInstanceBundle | null {
    if (!this.mirellaGltf) return null;

    const root = new THREE.Group();
    const clonedScene = SkeletonUtils.clone(this.mirellaGltf.scene);
    const { bones, allBones } = resolveHumanoidBones(clonedScene);
    const boneCount = allBones.length;

    if (boneCount === 0) {
      console.error(
        '[AssetManager] ERROR: mirella.glb contains 0 bones (static unrigged mesh). Refusing to fake skeletal animation.'
      );
      return null;
    }

    const headTopBone =
      allBones.find((b) => {
        const norm = normalizeBoneName(b.name || '');
        return norm === 'headtopend' || norm.endsWith('headtopend');
      }) ?? null;

    let headFrontNode: THREE.Object3D | null = null;
    clonedScene.traverse((obj) => {
      if (!headFrontNode && normalizeBoneName(obj.name || '') === 'headfront') {
        headFrontNode = obj;
      }
    });

    const { animations, clipMap } = this.resolveHeroAnimations(this.mirellaGltf.animations || []);
    const animationMode = detectMirellaAnimationMode(animations);

    const { materials, selfChillHandles } = applyMirellaMaterialFiltering(clonedScene);

    // Pure GPU transform scaling from skeletal feet-to-brow height grounded flush at y = 0, facing +Z
    const { scaleFactor } = normalizeHeroScaleAndGround(
      clonedScene,
      bones,
      MIRELLA_TARGET_HEIGHT,
      1.55,
      headFrontNode
    );

    const modelRoot = new THREE.Group();
    modelRoot.add(clonedScene);
    root.add(modelRoot);
    root.updateMatrixWorld(true);

    const boundingBox = new THREE.Box3().setFromObject(modelRoot);
    const normalizedSize = new THREE.Vector3();
    boundingBox.getSize(normalizedSize);

    console.log(
      `[AssetManager] Spawned Brrr-gitta rig: ${boneCount} bones, mode="${animationMode}", height=${normalizedSize.y.toFixed(3)}, scale=${scaleFactor.toFixed(4)}, headTopBone="${headTopBone?.name ?? 'fallback:Head'}"`
    );

    return {
      root,
      modelRoot,
      headTopBone,
      headFrontNode,
      animations,
      clipMap,
      materials,
      selfChillHandles,
      bones,
      allBones,
      boneCount,
      animationMode,
      isRigged: true,
      normalizedHeight: normalizedSize.y,
      scaleFactor,
      boundingBox,
    };
  }

  /**
   * Preloads `/models/vaelen/vaelen.glb`.
   * Parses once and shares underlying BufferGeometry & Textures across all Abuelo instances.
   */
  public preloadVaelen(): Promise<GLTF> {
    void this.preloadSharedAnimationPacks(['humanoid_core', 'hero_combat']);
    if (this.vaelenLoadPromise) return this.vaelenLoadPromise;

    this.vaelenLoadPromise = new Promise((resolve, reject) => {
      this.loader.load(
        '/models/vaelen/vaelen.glb',
        (gltf) => {
          this.vaelenGltf = gltf;
          const { allBones } = resolveHumanoidBones(gltf.scene);
          const mode = detectVaelenAnimationMode(gltf.animations || []);
          const clipNames = (gltf.animations || []).map((c) => c.name).join(', ') || 'none';
          console.log(
            `[AssetManager] Loaded vaelen.glb: ${allBones.length} bones, mode="${mode}" (embedded clips: ${clipNames})`
          );
          for (const listener of this.vaelenLoadedListeners) {
            listener();
          }
          this.vaelenLoadedListeners = [];
          resolve(gltf);
        },
        undefined,
        (err) => {
          console.warn('[AssetManager] Failed to load /models/vaelen/vaelen.glb:', err);
          this.vaelenLoadPromise = null;
          reject(err);
        }
      );
    });

    return this.vaelenLoadPromise;
  }

  /**
   * Instantiates Abuelo ("The Accidental Ash-Maker") from the preloaded rigged GLB,
   * normalized to VAELEN_TARGET_HEIGHT (1.65) grounded flush at y = 0, facing +Z.
   */
  public createVaelenInstance(): VaelenInstanceBundle | null {
    if (!this.vaelenGltf) return null;

    const root = new THREE.Group();
    const clonedScene = SkeletonUtils.clone(this.vaelenGltf.scene);
    const { bones, allBones } = resolveHumanoidBones(clonedScene);
    const boneCount = allBones.length;

    if (boneCount === 0) {
      console.error(
        '[AssetManager] ERROR: vaelen.glb contains 0 bones (static unrigged mesh). Refusing to fake skeletal animation.'
      );
      return null;
    }

    const headTopBone =
      allBones.find((b) => {
        const norm = normalizeBoneName(b.name || '');
        return norm === 'headtopend' || norm.endsWith('headtopend');
      }) ?? null;

    const { animations, clipMap } = this.resolveHeroAnimations(this.vaelenGltf.animations || []);
    const animationMode = detectVaelenAnimationMode(animations);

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
            std.envMapIntensity = 1.35;
            enhancePbrTextureQuality(std);
            std.needsUpdate = true;
          }
        }
      }
    });

    // Normalize stooped elder Ash-Mage height via feet-to-brow bones (immune to tall crooked hat)
    normalizeHeroScaleAndGround(clonedScene, bones, VAELEN_TARGET_HEIGHT, 1.5);

    const modelRoot = new THREE.Group();
    modelRoot.add(clonedScene);
    root.add(modelRoot);
    root.updateMatrixWorld(true);

    console.log(
      `[AssetManager] Spawned Abuelo rig: ${boneCount} bones, mode="${animationMode}", headTopBone="${headTopBone?.name ?? 'fallback:Head'}"`
    );

    return {
      root,
      modelRoot,
      headTopBone,
      animations,
      clipMap,
      bones,
      allBones,
      boneCount,
      animationMode,
      isRigged: true,
    };
  }

  /**
   * Preloads `/models/lyra/lyra.glb` and `/models/lyra/shield_bow.glb` in parallel.
   * Parses once and shares underlying geometry/textures across all Fungalina instances.
   */
  public preloadLyra(): Promise<{ lyra: GLTF; shieldBow: GLTF }> {
    void this.preloadSharedAnimationPacks(['humanoid_core', 'hero_combat']);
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
        console.warn('[AssetManager] Failed to load Fungalina GLB assets:', err);
        this.lyraLoadPromise = null;
        throw err;
      });

    return this.lyraLoadPromise;
  }

  /**
   * Instantiates Fungalina (The Unseen Musk-Scout) normalized to ~1.75 world units tall grounded at y = 0,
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

    const { animations, clipMap } = this.resolveHeroAnimations(this.lyraGltf.animations || []);
    const animationMode = detectLyraAnimationMode(animations);

    // 1. Configure shadows & warm painterly lighting response on Fungalina's SkinnedMesh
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
            std.envMapIntensity = 1.35;
            enhancePbrTextureQuality(std);
            std.needsUpdate = true;
          }
        }
      }
    });

    // 2. Normalize Fungalina (~1.6m tall) via feet-to-brow bones grounded flush at y = 0, facing +Z
    normalizeHeroScaleAndGround(clonedScene, bones, LYRA_TARGET_HEIGHT, 1.6);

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

        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const std = m as THREE.MeshStandardMaterial;
            std.envMapIntensity = 1.3;
            enhancePbrTextureQuality(std);
            std.needsUpdate = true;
          }
        }
      }
    });

    root.updateMatrixWorld(true);

    return {
      root,
      modelRoot,
      shieldBowMesh,
      animations,
      clipMap,
      bones,
      allBones,
      boneCount,
      animationMode,
      isRigged: true,
    };
  }

  /**
   * Cached async loader for hero weapon/prop GLBs (`/models/sneaksworth/brass_dagger.glb`,
   * `/models/reginald/steamer_trunk.glb`, `/models/bedpania/brass_bedpan.glb`,
   * `/models/barnaby/form12b_stamp.glb`, `/models/vaelen/salve_jar.glb`).
   * Safe in headless Node (`tsx`) with no browser/fetch/WebGL: resolves `null` immediately.
   */
  public loadHeroWeaponProp(url: string): Promise<THREE.Object3D | null> {
    if (typeof (globalThis as { window?: unknown }).window === 'undefined' || typeof fetch !== 'function') {
      return Promise.resolve(null);
    }

    let pending = this.heroWeaponPropCache.get(url);
    if (!pending) {
      pending = (async () => {
        try {
          const res = await fetch(url, { method: 'HEAD' });
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (!res.ok || ct.includes('text/html')) return null;

          return await new Promise<GLTF | null>((resolve) => {
            this.loader.load(
              url,
              (gltf) => {
                gltf.scene.traverse((obj) => {
                  if ((obj as THREE.Mesh).isMesh) {
                    const m = obj as THREE.Mesh;
                    m.castShadow = true;
                    m.receiveShadow = true;
                    const mats = Array.isArray(m.material) ? m.material : [m.material];
                    for (const mat of mats) {
                      if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                        const std = mat as THREE.MeshStandardMaterial;
                        std.envMapIntensity = 1.35;
                        enhancePbrTextureQuality(std);
                        std.needsUpdate = true;
                      }
                    }
                  }
                });
                resolve(gltf);
              },
              undefined,
              () => resolve(null)
            );
          });
        } catch {
          return null;
        }
      })();
      this.heroWeaponPropCache.set(url, pending);
    }

    return pending.then((gltf) => (gltf ? gltf.scene.clone(true) : null));
  }

  /**
   * Synchronously mounts a procedural fallback prop onto `parent`, then asynchronously
   * hot-swaps the Meshy `.glb` in browser when present without ever blocking or failing in Node.
   */
  public mountHeroWeaponProp(
    parent: THREE.Object3D,
    url: string,
    buildFallback: () => THREE.Object3D,
    opts?: {
      targetSize?: number;
      position?: [number, number, number];
      rotation?: [number, number, number];
    }
  ): THREE.Group {
    const holder = new THREE.Group();
    const fallback = buildFallback();
    holder.add(fallback);
    if (opts?.position) holder.position.set(...opts.position);
    if (opts?.rotation) holder.rotation.set(...opts.rotation);
    parent.add(holder);

    void this.loadHeroWeaponProp(url).then((glbClone) => {
      if (!glbClone) return;
      if (opts?.targetSize && opts.targetSize > 0) {
        const box = new THREE.Box3().setFromObject(glbClone);
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxDim = Math.max(size.x, size.y, size.z, 0.01);
        glbClone.scale.setScalar(opts.targetSize / maxDim);
      }
      fallback.visible = false;
      holder.add(glbClone);
    });

    return holder;
  }

  /**
   * Preloads all 4 sculpted Brrr-gitta prop & VFX `.glb` assets in parallel
   * (`ice_shard`, `glacial_pillar`, `frozen_cage`, `silver_teacup`).
   * Safe in headless Node environments (resolves immediately with no network requests).
   */
  public preloadMirellaAssets(): Promise<void> {
    if (typeof (globalThis as { window?: unknown }).window === 'undefined' || typeof fetch !== 'function') {
      return Promise.resolve();
    }
    const kinds = Object.keys(MIRELLA_ASSET_URLS) as MirellaAssetKind[];
    return Promise.all(kinds.map((k) => this.loadMirellaAsset(k))).then(() => undefined);
  }

  /**
   * Cached async loader for Brrr-gitta's sculpted prop & VFX `.glb` assets.
   * Populates the synchronous `getMirellaAssetMesh()` cache on load and returns a cloned scene.
   */
  public loadMirellaAsset(kind: MirellaAssetKind): Promise<THREE.Object3D | null> {
    const cached = this.mirellaAssetScenes.get(kind);
    if (cached) {
      return Promise.resolve(cached.clone(true));
    }
    if (typeof (globalThis as { window?: unknown }).window === 'undefined' || typeof fetch !== 'function') {
      return Promise.resolve(null);
    }

    let pending = this.mirellaAssetPromises.get(kind);
    if (!pending) {
      const url = MIRELLA_ASSET_URLS[kind];
      pending = (async () => {
        try {
          const res = await fetch(url, { method: 'HEAD' });
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (!res.ok || ct.includes('text/html')) return null;

          return await new Promise<THREE.Object3D | null>((resolve) => {
            this.loader.load(
              url,
              (gltf) => {
                gltf.scene.traverse((obj) => {
                  if ((obj as THREE.Mesh).isMesh) {
                    const m = obj as THREE.Mesh;
                    m.castShadow = kind === 'silver_teacup';
                    m.receiveShadow = kind === 'silver_teacup';
                    const mats = Array.isArray(m.material) ? m.material : [m.material];
                    for (const mat of mats) {
                      if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                        const std = mat as THREE.MeshStandardMaterial;
                        std.envMapIntensity = 1.35;
                        enhancePbrTextureQuality(std);
                        std.needsUpdate = true;
                      }
                    }
                  }
                });
                this.mirellaAssetScenes.set(kind, gltf.scene);
                resolve(gltf.scene);
              },
              undefined,
              () => resolve(null)
            );
          });
        } catch {
          return null;
        }
      })();
      this.mirellaAssetPromises.set(kind, pending);
    }

    return pending.then((scene) => (scene ? scene.clone(true) : null));
  }

  /**
   * Synchronously returns a cloned Three.js hierarchy for a preloaded Brrr-gitta `.glb` asset
   * (`ice_shard`, `glacial_pillar`, `frozen_cage`, `silver_teacup`), or `null` if not yet
   * loaded (while kicking off a non-blocking background load in browsers).
   */
  public getMirellaAssetMesh(kind: MirellaAssetKind): THREE.Object3D | null {
    const cached = this.mirellaAssetScenes.get(kind);
    if (cached) {
      return cached.clone(true);
    }
    if (typeof (globalThis as { window?: unknown }).window !== 'undefined' && typeof fetch === 'function') {
      void this.loadMirellaAsset(kind);
    }
    return null;
  }

  private isWorldBossModelId(bossId: string): bossId is WorldBossModelId {
    return Object.prototype.hasOwnProperty.call(WORLD_BOSS_MODEL_URLS, bossId);
  }

  /**
   * Preloads all 4 World Boss `.glb` assets in parallel
   * (`grommak`, `balgorath`, `skald_vyr`, `brinemantle`).
   * Safe in headless Node environments (resolves immediately with no network requests).
   */
  public preloadWorldBosses(): Promise<void> {
    if (typeof (globalThis as { window?: unknown }).window === 'undefined' || typeof fetch !== 'function') {
      return Promise.resolve();
    }
    const bossIds = Object.keys(WORLD_BOSS_MODEL_URLS) as WorldBossModelId[];
    return Promise.all(bossIds.map((id) => this.loadWorldBossModel(id))).then(() => undefined);
  }

  /**
   * Cached async loader for `/models/bosses/{grommak,balgorath,skald_vyr,brinemantle}.glb`.
   * Populates the synchronous `getWorldBossMesh()` cache on load and returns a skeleton-cloned scene.
   */
  public loadWorldBossModel(bossId: WorldBossId | string): Promise<THREE.Object3D | null> {
    if (!this.isWorldBossModelId(bossId)) {
      return Promise.resolve(null);
    }
    const cached = this.worldBossScenes.get(bossId);
    if (cached) {
      return Promise.resolve(SkeletonUtils.clone(cached));
    }
    if (typeof (globalThis as { window?: unknown }).window === 'undefined' || typeof fetch !== 'function') {
      return Promise.resolve(null);
    }

    let pending = this.worldBossPromises.get(bossId);
    if (!pending) {
      const url = WORLD_BOSS_MODEL_URLS[bossId];
      pending = (async () => {
        try {
          const res = await fetch(url, { method: 'HEAD' });
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (!res.ok || ct.includes('text/html')) return null;

          return await new Promise<THREE.Object3D | null>((resolve) => {
            this.loader.load(
              url,
              (gltf) => {
                gltf.scene.traverse((obj) => {
                  if ((obj as THREE.Mesh).isMesh) {
                    const m = obj as THREE.Mesh;
                    m.castShadow = true;
                    m.receiveShadow = true;
                    m.frustumCulled = false;
                    const mats = Array.isArray(m.material) ? m.material : [m.material];
                    for (const mat of mats) {
                      if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                        const std = mat as THREE.MeshStandardMaterial;
                        std.envMapIntensity = 1.25;
                        enhancePbrTextureQuality(std);
                        std.needsUpdate = true;
                      }
                    }
                  }
                });
                this.worldBossScenes.set(bossId, gltf.scene);
                resolve(gltf.scene);
              },
              undefined,
              () => resolve(null)
            );
          });
        } catch {
          return null;
        }
      })();
      this.worldBossPromises.set(bossId, pending);
    }

    return pending.then((scene) => (scene ? SkeletonUtils.clone(scene) : null));
  }

  /**
   * Synchronously returns a skeleton-cloned Three.js hierarchy for a preloaded World Boss `.glb`
   * (`grommak`, `balgorath`, `skald_vyr`, `brinemantle`), or `null` if not yet loaded (kicking off
   * a non-blocking background load in browsers).
   */
  public getWorldBossMesh(bossId: WorldBossId | string): THREE.Object3D | null {
    if (!this.isWorldBossModelId(bossId)) {
      return null;
    }
    const cached = this.worldBossScenes.get(bossId);
    if (cached) {
      return SkeletonUtils.clone(cached);
    }
    if (typeof (globalThis as { window?: unknown }).window !== 'undefined' && typeof fetch === 'function') {
      void this.loadWorldBossModel(bossId);
    }
    return null;
  }

  /**
   * Returns false while Barnaby's summon `.glb` (`intern.glb` / `auditor.glb`) is in
   * `PENDING_BARNABY_SUMMON_MODELS` so callers avoid 404 fetches until Meshy exports land.
   */
  public isBarnabySummonEnabled(kind: BarnabySummonModelKind): boolean {
    return !PENDING_BARNABY_SUMMON_MODELS.has(kind);
  }

  /** Preloads any enabled Barnaby summon `.glb` files (skips PENDING entries cleanly). */
  public preloadBarnabySummons(): void {
    for (const kind of Object.keys(BARNABY_SUMMON_MODEL_URLS) as BarnabySummonModelKind[]) {
      if (!PENDING_BARNABY_SUMMON_MODELS.has(kind)) {
        void this.loadBarnabySummonModel(kind);
      }
    }
  }

  /**
   * Cached async loader for `/models/barnaby/intern.glb` and `/models/barnaby/auditor.glb`.
   * Respects `PENDING_BARNABY_SUMMON_MODELS` (zero 404s) and headless Node environments.
   */
  public loadBarnabySummonModel(
    kind: BarnabySummonModelKind
  ): Promise<{
    scene: THREE.Object3D;
    animations: THREE.AnimationClip[];
    clipMap: Map<ClipRole, THREE.AnimationClip>;
  } | null> {
    if (
      PENDING_BARNABY_SUMMON_MODELS.has(kind) ||
      typeof (globalThis as { window?: unknown }).window === 'undefined' ||
      typeof fetch !== 'function'
    ) {
      return Promise.resolve(null);
    }

    const url = BARNABY_SUMMON_MODEL_URLS[kind];
    let pending = this.barnabySummonCache.get(kind);
    if (!pending) {
      pending = (async () => {
        try {
          const res = await fetch(url, { method: 'HEAD' });
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (!res.ok || ct.includes('text/html')) return null;

          return await new Promise<GLTF | null>((resolve) => {
            this.loader.load(
              url,
              (gltf) => {
                gltf.scene.traverse((obj) => {
                  if ((obj as THREE.Mesh).isMesh) {
                    const m = obj as THREE.Mesh;
                    m.castShadow = true;
                    m.receiveShadow = true;
                    m.frustumCulled = false;
                    const mats = Array.isArray(m.material) ? m.material : [m.material];
                    for (const mat of mats) {
                      if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                        const std = mat as THREE.MeshStandardMaterial;
                        std.envMapIntensity = 1.25;
                        enhancePbrTextureQuality(std);
                        std.needsUpdate = true;
                      }
                    }
                  }
                });
                resolve(gltf);
              },
              undefined,
              () => resolve(null)
            );
          });
        } catch {
          return null;
        }
      })();
      this.barnabySummonCache.set(kind, pending);
    }

    return pending.then((gltf) => {
      if (!gltf) return null;
      const animations = gltf.animations || [];
      return {
        scene: SkeletonUtils.clone(gltf.scene),
        animations,
        clipMap: resolveClipRoleMap(animations),
      };
    });
  }

  /**
   * Preloads `/models/garrik/garrik.glb` AND `/models/garrik/warhammer.glb` in parallel
   * so listeners & `createGarrikInstance()` never race ahead of `warhammer.glb`.
   */
  public preloadGarrik(): Promise<GLTF> {
    void this.preloadSharedAnimationPacks(['humanoid_core', 'hero_combat']);
    if (this.garrikGltfPromise) return this.garrikGltfPromise;

    const garrikPromise = new Promise<GLTF>((resolve, reject) => {
      this.loader.load(
        '/models/garrik/garrik.glb',
        (gltf) => {
          const { allBones } = resolveGarrikBones(gltf.scene);
          const mode = detectAnimationMode(gltf.animations || []);
          const clipNames = (gltf.animations || []).map((c) => c.name).join(', ') || 'none';
          console.log(
            `[AssetManager] Loaded garrik.glb: ${allBones.length} bones, mode="${mode}" (embedded clips: ${clipNames})`
          );
          resolve(gltf);
        },
        undefined,
        (err) => {
          console.warn('[AssetManager] Failed to load /models/garrik/garrik.glb:', err);
          reject(err);
        }
      );
    });

    const warhammerPromise: Promise<GLTF | null> =
      typeof fetch === 'function'
        ? fetch('/models/garrik/warhammer.glb', { method: 'HEAD' })
            .then((res) => {
              const ct = (res.headers.get('content-type') || '').toLowerCase();
              if (!res.ok || ct.includes('text/html')) return null;
              return new Promise<GLTF | null>((resolve) => {
                this.loader.load(
                  '/models/garrik/warhammer.glb',
                  (wGltf) => {
                    this.warhammerGltf = wGltf;
                    console.log('[AssetManager] Loaded standalone warhammer.glb');
                    resolve(wGltf);
                  },
                  undefined,
                  () => resolve(null)
                );
              });
            })
            .catch(() => null)
        : Promise.resolve(null);

    this.garrikGltfPromise = Promise.all([garrikPromise, warhammerPromise])
      .then(([gltf]) => {
        this.garrikGltf = gltf;
        for (const listener of this.garrikLoadedListeners) {
          listener();
        }
        this.garrikLoadedListeners = [];
        return gltf;
      })
      .catch((err) => {
        this.garrikGltfPromise = null;
        throw err;
      });

    return this.garrikGltfPromise;
  }

  /**
   * Instantiates Barney McBare (Chieftain of Clan Soft-Spot) from the preloaded rigged GLB,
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

    const { animations, clipMap } = this.resolveHeroAnimations(this.garrikGltf.animations || []);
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
            enhancePbrTextureQuality(std);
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

    // 2. Normalize stout Dwarf Vanguard height via feet-to-brow bones grounded flush at y = 0, facing +Z
    normalizeHeroScaleAndGround(clonedScene, bones, GARRIK_TARGET_HEIGHT, 1.55);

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
      weaponSocket.scale.setScalar(0.86); // Keep chunky warhammer proportional to stout dwarf frame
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
      `[AssetManager] Spawned Barney rig: ${boneCount} bones, mode="${animationMode}", rightHandSocket="${bones.rightHand?.name ?? 'none'}"`
    );

    return {
      root,
      modelRoot,
      weaponSocket,
      weaponMesh,
      motionBlurArc,
      animations,
      clipMap,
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
      cloned.scale.setScalar(1.45);
      cloned.position.set(0, 0.42, 0);
      cloned.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          const clonedMats = mats.map((mat) => {
            const c = mat.clone();
            if ((c as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
              const std = c as THREE.MeshStandardMaterial;
              std.envMapIntensity = 1.65;
              enhancePbrTextureQuality(std);
              mithrilMaterials.push(std);
              std.needsUpdate = true;
            }
            return c;
          });
          m.material = Array.isArray(m.material) ? clonedMats : clonedMats[0];
        }
      });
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
