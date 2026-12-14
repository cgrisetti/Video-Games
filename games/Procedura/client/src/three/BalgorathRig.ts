import * as THREE from 'three';
import {
  RigAnimationMode,
  enhancePbrTextureQuality,
  normalizeBoneName,
} from './AssetManager';

/**
 * Balgorath, the Cinder-Scourge ("Shadow-Flame Balrog of the Deep Delve"):
 * - World-space height: 5.00 units (matching `shared/worldBosses.ts` & `balgorath.glb`)
 * - Grounded at min.y = 0, centered XZ, facing +Z
 * - Nameplate clearance above horns/crown: 5.85 units
 */
export const BALGORATH_TARGET_HEIGHT = 5.0;
export const BALGORATH_NAMEPLATE_Y = 5.85;

/**
 * Exact 24-bone skeletal joint list exported in `client/public/models/bosses/balgorath.glb`.
 */
export const BALGORATH_BONE_NAMES = [
  'Root',
  'Hips',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  'Jaw',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
  'WingL',
  'WingR',
] as const;

export type BalgorathBoneName = (typeof BALGORATH_BONE_NAMES)[number];

export interface BalgorathBoneMap {
  root: THREE.Bone | null;
  hips: THREE.Bone | null;
  spine: THREE.Bone | null;
  spine1: THREE.Bone | null;
  spine2: THREE.Bone | null;
  neck: THREE.Bone | null;
  head: THREE.Bone | null;
  jaw: THREE.Bone | null;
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
  wingL: THREE.Bone | null;
  wingR: THREE.Bone | null;
}

export interface BalgorathMoltenShaderHandle {
  material: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
  uniforms: {
    uNovaHeat: { value: number };
    uMagmaTime: { value: number };
    uFurnaceFlare: { value: number };
  };
  dispose: () => void;
}

/**
 * Zero-allocation per-frame VFX cue passed from `BalgorathAnimationController` into `BalgorathRig`
 * to synchronize stomp/cast surges and deadpan Balrog idle beats (Ember Cough mouth sparks,
 * Soot Brush-Off ash puffs, and Overheated Stretch furnace flares).
 */
export interface BalgorathRigCue {
  emberBurst: number;
  ashPuff: number;
  mouthSparkBurst: number;
  whipFlare: number;
  clawHeat: number;
  furnacePulse: number;
  castAnticipation: number;
}

const DEFAULT_RIG_CUE: BalgorathRigCue = {
  emberBurst: 0,
  ashPuff: 0,
  mouthSparkBurst: 0,
  whipFlare: 0,
  clawHeat: 0,
  furnacePulse: 0,
  castAnticipation: 0,
};

export interface BalgorathInstanceBundle {
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  animations: THREE.AnimationClip[];
  materials: THREE.MeshStandardMaterial[];
  moltenHandles: BalgorathMoltenShaderHandle[];
  bones: BalgorathBoneMap;
  allBones: THREE.Bone[];
  boneCount: number;
  animationMode: RigAnimationMode;
  isRigged: boolean;
  isProceduralFallback: boolean;
  normalizedHeight: number;
  scaleFactor: number;
  boundingBox: THREE.Box3;
  ownedGeometries: THREE.BufferGeometry[];
  ownedTextures: THREE.Texture[];
  ownedMaterials: THREE.Material[];
}

const EMBER_PARTICLE_COUNT = 36;
const ASH_PARTICLE_COUNT = 18;
const MOUTH_SPARK_COUNT = 14;

const HEAT_RISE_RATE = 3.2;
const HEAT_COOL_RATE = 1.6;

const REQUIRED_BALGORATH_CLIPS: Record<string, string[]> = {
  idle: ['idle', 'stand', 'breath'],
  walk_stomp: ['walk_stomp', 'walk', 'stomp', 'run'],
  attack_cleave: ['attack_cleave', 'cleave', 'attack'],
  cast_cinder_lash: ['cinder_lash', 'lash', 'whip'],
  cast_molten_fissure: ['molten_fissure', 'fissure', 'slam'],
  cast_superheated_nova: ['superheated_nova', 'nova'],
  die: ['die', 'death'],
};

export function detectBalgorathAnimationMode(
  clips: THREE.AnimationClip[]
): RigAnimationMode {
  if (!clips || clips.length === 0) return 'procedural-rig';
  const lowerNames = clips
    .map((c) => (c.name || '').toLowerCase())
    .filter((n) => !n.includes('fidget'));
  const hasAll = Object.values(REQUIRED_BALGORATH_CLIPS).every((patterns) =>
    lowerNames.some((name) => patterns.some((p) => name.includes(p)))
  );
  return hasAll ? 'clip-based' : 'procedural-rig';
}

/**
 * Resolves all 24 Balgorath skeletal bones (`Root` through `WingR`) by normalized bone name.
 */
export function resolveBalgorathBones(root: THREE.Object3D): {
  bones: BalgorathBoneMap;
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
        if (k === c || k.endsWith(c)) return bone;
      }
    }
    return null;
  };

  const bones: BalgorathBoneMap = {
    root: pick('root'),
    hips: pick('hips', 'pelvis'),
    spine: pick('spine'),
    spine1: pick('spine1'),
    spine2: pick('spine2', 'chest'),
    neck: pick('neck'),
    head: pick('head'),
    jaw: pick('jaw'),
    leftShoulder: pick('leftshoulder'),
    leftArm: pick('leftarm'),
    leftForeArm: pick('leftforearm'),
    leftHand: pick('lefthand'),
    rightShoulder: pick('rightshoulder'),
    rightArm: pick('rightarm'),
    rightForeArm: pick('rightforearm'),
    rightHand: pick('righthand'),
    leftUpLeg: pick('leftupleg'),
    leftLeg: pick('leftleg'),
    leftFoot: pick('leftfoot'),
    rightUpLeg: pick('rightupleg'),
    rightLeg: pick('rightleg'),
    rightFoot: pick('rightfoot'),
    wingL: pick('wingl'),
    wingR: pick('wingr'),
  };

  return { bones, allBones };
}

/**
 * Attaches Balgorath's animated molten-crack emissive veins + `uNovaHeat` shader hook
 * via `onBeforeCompile`. Safe for headless Node and WebGL environments, and returns
 * a handle with clean `.dispose()`.
 */
export function attachBalgorathMoltenVeinHook(
  std: THREE.MeshStandardMaterial
): BalgorathMoltenShaderHandle {
  std.envMapIntensity = 1.25;
  enhancePbrTextureQuality(std);

  const uniforms = {
    uNovaHeat: { value: 0.0 },
    uMagmaTime: { value: 0.0 },
    uFurnaceFlare: { value: 0.0 },
  };

  const cacheKey = 'balgorath-molten-veins-v1';
  std.customProgramCacheKey = () => cacheKey;
  std.onBeforeCompile = (shader) => {
    shader.uniforms.uNovaHeat = uniforms.uNovaHeat;
    shader.uniforms.uMagmaTime = uniforms.uMagmaTime;
    shader.uniforms.uFurnaceFlare = uniforms.uFurnaceFlare;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBalgorathLocalPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vBalgorathLocalPos = position;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uNovaHeat;
uniform float uMagmaTime;
uniform float uFurnaceFlare;
varying vec3 vBalgorathLocalPos;

float balgorathCrackField(vec3 p, float t) {
  float w1 = sin(p.x * 5.2 + p.y * 3.7 + t * 1.1) * cos(p.z * 4.8 - p.y * 2.9);
  float w2 = sin(p.y * 7.4 - p.z * 5.6 + t * 1.45) * cos(p.x * 6.1 + p.z * 3.3);
  float ridge = 1.0 - abs(w1 * 0.6 + w2 * 0.4);
  return pow(clamp(ridge, 0.0, 1.0), 4.0);
}`
      )
      .replace(
        '#include <dithering_fragment>',
        `{
  float heatDrive = clamp(uNovaHeat + uFurnaceFlare * 0.75, 0.0, 2.0);
  float crack = balgorathCrackField(vBalgorathLocalPos, uMagmaTime);
  // Chest furnace hotspot near Spine2 (+Z torso face around y=3.3)
  float chestDist = length(vBalgorathLocalPos - vec3(0.0, 3.3, 0.45));
  float chestGlow = exp(-chestDist * 1.35) * (0.45 + heatDrive * 0.65);

  float pulse = 0.82 + 0.18 * sin(uMagmaTime * 4.2 + vBalgorathLocalPos.y * 2.5);
  float veinMask = clamp((crack * (0.35 + heatDrive * 0.85) + chestGlow) * pulse, 0.0, 1.35);

  vec3 norm = normalize(vNormal);
  vec3 viewDir = normalize(vViewPosition);
  float fresnel = pow(1.0 - clamp(abs(dot(norm, viewDir)), 0.0, 1.0), 2.3);

  vec3 emberCol = mix(vec3(0.92, 0.22, 0.04), vec3(1.0, 0.62, 0.14), clamp(veinMask * 0.75, 0.0, 1.0));
  vec3 whiteHot = vec3(1.0, 0.94, 0.62);
  vec3 magmaCol = mix(emberCol, whiteHot, clamp((heatDrive - 0.55) * 0.75 * veinMask, 0.0, 0.9));

  gl_FragColor.rgb += magmaCol * veinMask * (0.55 + heatDrive * 0.72);
  gl_FragColor.rgb += vec3(1.0, 0.36, 0.08) * fresnel * (0.12 + heatDrive * 0.48);
}
#include <dithering_fragment>`
      );
  };
  std.needsUpdate = true;

  let disposed = false;
  return {
    material: std,
    baseColor: std.color.clone(),
    baseEmissive: std.emissive.clone(),
    baseEmissiveIntensity: std.emissiveIntensity,
    uniforms,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      std.onBeforeCompile = () => {};
      std.dispose();
    },
  };
}

export function applyBalgorathMoltenMaterials(root: THREE.Object3D): {
  materials: THREE.MeshStandardMaterial[];
  moltenHandles: BalgorathMoltenShaderHandle[];
  ownedMaterials: THREE.Material[];
} {
  const materials: THREE.MeshStandardMaterial[] = [];
  const moltenHandles: BalgorathMoltenShaderHandle[] = [];
  const ownedMaterials: THREE.Material[] = [];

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
        ownedMaterials.push(cloned);
        if ((cloned as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const std = cloned as THREE.MeshStandardMaterial;
          const handle = attachBalgorathMoltenVeinHook(std);
          materials.push(std);
          moltenHandles.push(handle);
        }
        clonedMats.push(cloned);
      }

      mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
    }
  });

  return { materials, moltenHandles, ownedMaterials };
}

/**
 * Builds a deterministic 24-bone procedural Balrog fallback skeleton matching
 * `client/public/models/bosses/balgorath.glb` (height 5.00, min.y = 0, facing +Z).
 */
export function createProceduralBalgorathBundle(): BalgorathInstanceBundle {
  const root = new THREE.Group();
  root.name = 'BalgorathRoot';
  const modelRoot = new THREE.Group();
  modelRoot.name = 'BalgorathModelRoot';
  root.add(modelRoot);

  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedTextures: THREE.Texture[] = [];
  const ownedMaterials: THREE.Material[] = [];

  const bodyGeo = new THREE.BoxGeometry(2.6, BALGORATH_TARGET_HEIGHT, 1.9);
  bodyGeo.translate(0, BALGORATH_TARGET_HEIGHT * 0.5, 0);
  ownedGeometries.push(bodyGeo);

  const baseMat = new THREE.MeshStandardMaterial({
    name: 'BalgorathProceduralObsidian',
    color: 0x1f1417,
    emissive: 0x9a3412,
    emissiveIntensity: 0.28,
    roughness: 0.68,
    metalness: 0.25,
  });
  const bodyMesh = new THREE.Mesh(bodyGeo, baseMat);
  bodyMesh.name = 'balgorath_ProceduralMesh';
  modelRoot.add(bodyMesh);

  const mkBone = (
    name: BalgorathBoneName,
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number
  ): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };

  // Exact relative joint transforms from `balgorath.glb` (facing +Z, 5.00 units tall)
  const skelRoot = mkBone('Root', modelRoot, 0, 0, 0);
  const hips = mkBone('Hips', skelRoot, 0, 2.1, 0.2);
  const spine = mkBone('Spine', hips, 0, 0.4, 0.05);
  const spine1 = mkBone('Spine1', spine, 0, 0.4, 0);
  const spine2 = mkBone('Spine2', spine1, 0, 0.4, 0);
  const neck = mkBone('Neck', spine2, 0, 0.4, 0.1);
  const head = mkBone('Head', neck, 0, 0.35, 0.15);
  mkBone('Jaw', head, 0, -0.25, 0.35);

  const leftShoulder = mkBone('LeftShoulder', spine2, 0.7, 0, -0.05);
  const leftArm = mkBone('LeftArm', leftShoulder, 0.55, -0.3, 0);
  const leftForeArm = mkBone('LeftForeArm', leftArm, 0.6, -0.5, 0.1);
  mkBone('LeftHand', leftForeArm, 0.55, -0.4, 0.15);

  const rightShoulder = mkBone('RightShoulder', spine2, -0.7, 0, -0.05);
  const rightArm = mkBone('RightArm', rightShoulder, -0.55, -0.3, 0);
  const rightForeArm = mkBone('RightForeArm', rightArm, -0.6, -0.5, 0.1);
  mkBone('RightHand', rightForeArm, -0.55, -0.4, 0.15);

  const leftUpLeg = mkBone('LeftUpLeg', hips, 0.65, -0.25, -0.05);
  const leftLeg = mkBone('LeftLeg', leftUpLeg, 0.1, -0.85, -0.05);
  mkBone('LeftFoot', leftLeg, 0.05, -0.75, 0.15);

  const rightUpLeg = mkBone('RightUpLeg', hips, -0.65, -0.25, -0.05);
  const rightLeg = mkBone('RightLeg', rightUpLeg, -0.1, -0.85, -0.05);
  mkBone('RightFoot', rightLeg, -0.05, -0.75, 0.15);

  mkBone('WingL', spine2, 0.8, 0, -0.7);
  mkBone('WingR', spine2, -0.8, 0, -0.7);

  const { materials, moltenHandles, ownedMaterials: clonedMats } =
    applyBalgorathMoltenMaterials(modelRoot);
  baseMat.dispose();
  ownedMaterials.push(...clonedMats);

  root.updateMatrixWorld(true);
  const boundingBox = new THREE.Box3().setFromObject(modelRoot);
  const normalizedSize = new THREE.Vector3();
  boundingBox.getSize(normalizedSize);

  const { bones, allBones } = resolveBalgorathBones(modelRoot);

  return {
    root,
    modelRoot,
    animations: [],
    materials,
    moltenHandles,
    bones,
    allBones,
    boneCount: allBones.length,
    animationMode: 'procedural-rig',
    isRigged: allBones.length > 0,
    isProceduralFallback: true,
    normalizedHeight: normalizedSize.y,
    scaleFactor: 1.0,
    boundingBox,
    ownedGeometries,
    ownedTextures,
    ownedMaterials,
  };
}

/**
 * Wraps a loaded `balgorath.glb` `THREE.Object3D` (or falls back cleanly to the procedural
 * 24-bone skeleton when `model` is null/undefined) into a normalized `BalgorathInstanceBundle`.
 */
export function buildBalgorathBundle(
  model?: THREE.Object3D | null,
  animations: THREE.AnimationClip[] = []
): BalgorathInstanceBundle {
  if (!model) {
    return createProceduralBalgorathBundle();
  }

  const root = new THREE.Group();
  root.name = 'BalgorathRoot';
  const modelRoot = new THREE.Group();
  modelRoot.name = 'BalgorathModelRoot';
  modelRoot.add(model);
  root.add(modelRoot);

  root.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(modelRoot);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);

  let scaleFactor = 1.0;
  if (rawSize.y > 0.01 && Math.abs(rawSize.y - BALGORATH_TARGET_HEIGHT) > 0.05) {
    scaleFactor = BALGORATH_TARGET_HEIGHT / rawSize.y;
    model.scale.multiplyScalar(scaleFactor);
    root.updateMatrixWorld(true);
  }

  const groundedBox = new THREE.Box3().setFromObject(modelRoot);
  if (Number.isFinite(groundedBox.min.y) && Math.abs(groundedBox.min.y) > 0.002) {
    model.position.y -= groundedBox.min.y;
    root.updateMatrixWorld(true);
  }

  const { materials, moltenHandles, ownedMaterials } =
    applyBalgorathMoltenMaterials(modelRoot);
  const { bones, allBones } = resolveBalgorathBones(modelRoot);
  const boundingBox = new THREE.Box3().setFromObject(modelRoot);
  const normalizedSize = new THREE.Vector3();
  boundingBox.getSize(normalizedSize);

  return {
    root,
    modelRoot,
    animations,
    materials,
    moltenHandles,
    bones,
    allBones,
    boneCount: allBones.length,
    animationMode: detectBalgorathAnimationMode(animations),
    isRigged: allBones.length > 0,
    isProceduralFallback: false,
    normalizedHeight: normalizedSize.y,
    scaleFactor,
    boundingBox,
    ownedGeometries: [],
    ownedTextures: [],
    ownedMaterials,
  };
}

function createSoftEmberTexture(stops: Array<[number, string]>): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function isBalgorathBundle(
  arg: BalgorathInstanceBundle | THREE.Object3D | null | undefined
): arg is BalgorathInstanceBundle {
  return Boolean(
    arg &&
      typeof arg === 'object' &&
      'modelRoot' in arg &&
      'moltenHandles' in arg &&
      'bones' in arg
  );
}

/**
 * Owns Balgorath, the Cinder-Scourge's 24-bone skeletal sockets, molten-crack `onBeforeCompile`
 * shader uniform interpolation (`uNovaHeat`), and zero-allocation rising ember/ash & mouth spark
 * particle emitters:
 * - `rightWhipSocket` (`RightHand`): fiery whip grip & flame-arc origin
 * - `leftClawSocket` (`LeftHand`): clawed off-hand slam & soot-brush origin
 * - `chestFurnaceAnchor` (`Spine2`): 1200C molten chest furnace core
 * - `mouthAnchor` (`Jaw` -> `Head` fallback): polite Ember Cough spark puffs & roar embers
 */
export class BalgorathRig {
  public readonly bundle: BalgorathInstanceBundle;
  public readonly rightWhipSocket: THREE.Group;
  public readonly leftClawSocket: THREE.Group;
  public readonly chestFurnaceAnchor: THREE.Object3D;
  public readonly mouthAnchor: THREE.Object3D;

  public readonly whipSpark: THREE.Mesh;
  public readonly leftClawSpark: THREE.Mesh;
  public readonly chestFurnaceCore: THREE.Mesh;
  public readonly emberPoints: THREE.Points;
  public readonly ashPoints: THREE.Points;
  public readonly mouthSparkPoints: THREE.Points;

  private readonly whipSparkMat: THREE.MeshBasicMaterial;
  private readonly leftClawSparkMat: THREE.MeshBasicMaterial;
  private readonly chestFurnaceMat: THREE.MeshBasicMaterial;

  private readonly emberPositions: Float32Array;
  private readonly emberPosAttr: THREE.BufferAttribute;
  private readonly emberPhases: Float32Array;
  private readonly emberRadii: Float32Array;
  private readonly emberMat: THREE.PointsMaterial;

  private readonly ashPositions: Float32Array;
  private readonly ashPosAttr: THREE.BufferAttribute;
  private readonly ashPhases: Float32Array;
  private readonly ashMat: THREE.PointsMaterial;

  private readonly mouthSparkPositions: Float32Array;
  private readonly mouthSparkPosAttr: THREE.BufferAttribute;
  private readonly mouthSparkPhases: Float32Array;
  private readonly mouthSparkMat: THREE.PointsMaterial;

  private readonly ownGeometries: THREE.BufferGeometry[] = [];
  private readonly ownMaterials: THREE.Material[] = [];
  private readonly ownTextures: THREE.Texture[] = [];

  // Pre-allocated scratch math objects (strictly zero per-frame heap allocations)
  private readonly _tmpFurnaceWorld = new THREE.Vector3();
  private readonly _tmpFurnaceLocal = new THREE.Vector3();
  private readonly _tmpMouthWorld = new THREE.Vector3();
  private readonly _tmpMouthLocal = new THREE.Vector3();
  private readonly _tmpClawWorld = new THREE.Vector3();
  private readonly _tmpClawLocal = new THREE.Vector3();
  private readonly _tmpColor = new THREE.Color();
  private readonly _novaEmissiveTarget = new THREE.Color(0xff5a1f);

  private novaHeat = 0;
  private furnaceFlare = 0;
  private elapsed = 0;
  private disposed = false;

  constructor(source?: BalgorathInstanceBundle | THREE.Object3D | null) {
    this.bundle = isBalgorathBundle(source) ? source : buildBalgorathBundle(source);

    if (!this.bundle.bones.leftHand && !this.bundle.bones.rightHand) {
      throw new Error(
        '[BalgorathRig] Missing LeftHand and RightHand bones on Balgorath skeleton. Refusing root-mesh socket workaround.'
      );
    }

    // 1. Right Whip Socket (RightHand)
    this.rightWhipSocket = new THREE.Group();
    this.rightWhipSocket.name = 'BalgorathRightWhipSocket';
    this.rightWhipSocket.position.set(0, -0.08, 0.14);
    if (this.bundle.bones.rightHand) {
      this.bundle.bones.rightHand.add(this.rightWhipSocket);
    } else {
      this.rightWhipSocket.position.set(-2.4, 2.02, 0.59);
      this.bundle.modelRoot.add(this.rightWhipSocket);
    }

    // 2. Left Claw Socket (LeftHand)
    this.leftClawSocket = new THREE.Group();
    this.leftClawSocket.name = 'BalgorathLeftClawSocket';
    this.leftClawSocket.position.set(0, -0.06, 0.14);
    if (this.bundle.bones.leftHand) {
      this.bundle.bones.leftHand.add(this.leftClawSocket);
    } else {
      this.leftClawSocket.position.set(2.4, 2.04, 0.59);
      this.bundle.modelRoot.add(this.leftClawSocket);
    }

    // 3. Chest Furnace Anchor (Spine2)
    this.chestFurnaceAnchor = new THREE.Object3D();
    this.chestFurnaceAnchor.name = 'BalgorathChestFurnaceAnchor';
    const chestBone =
      this.bundle.bones.spine2 ?? this.bundle.bones.spine1 ?? this.bundle.bones.spine;
    if (chestBone) {
      this.chestFurnaceAnchor.position.set(0, 0.05, 0.52);
      chestBone.add(this.chestFurnaceAnchor);
    } else {
      this.chestFurnaceAnchor.position.set(0, 3.35, 0.77);
      this.bundle.modelRoot.add(this.chestFurnaceAnchor);
    }

    // 4. Mouth Anchor (Jaw preferred -> Head fallback)
    this.mouthAnchor = new THREE.Object3D();
    this.mouthAnchor.name = 'BalgorathMouthAnchor';
    if (this.bundle.bones.jaw) {
      this.mouthAnchor.position.set(0, 0.08, 0.16);
      this.bundle.bones.jaw.add(this.mouthAnchor);
    } else if (this.bundle.bones.head) {
      this.mouthAnchor.position.set(0, -0.17, 0.51);
      this.bundle.bones.head.add(this.mouthAnchor);
    } else {
      this.mouthAnchor.position.set(0, 3.88, 1.01);
      this.bundle.modelRoot.add(this.mouthAnchor);
    }

    // 5. Socket Glow Cores (Whip hilt ember, Left claw heat glint, Chest furnace core)
    const sparkGeo = new THREE.OctahedronGeometry(0.14, 0);
    const coreGeo = new THREE.IcosahedronGeometry(0.24, 1);
    this.ownGeometries.push(sparkGeo, coreGeo);

    this.whipSparkMat = new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.leftClawSparkMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.chestFurnaceMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ownMaterials.push(
      this.whipSparkMat,
      this.leftClawSparkMat,
      this.chestFurnaceMat
    );

    this.whipSpark = new THREE.Mesh(sparkGeo, this.whipSparkMat);
    this.whipSpark.name = 'BalgorathRightWhipSpark';
    this.rightWhipSocket.add(this.whipSpark);

    this.leftClawSpark = new THREE.Mesh(sparkGeo, this.leftClawSparkMat);
    this.leftClawSpark.name = 'BalgorathLeftClawSpark';
    this.leftClawSocket.add(this.leftClawSpark);

    this.chestFurnaceCore = new THREE.Mesh(coreGeo, this.chestFurnaceMat);
    this.chestFurnaceCore.name = 'BalgorathChestFurnaceCore';
    this.chestFurnaceAnchor.add(this.chestFurnaceCore);

    // 6. Rising Ember Particle Emitter (around chest furnace & obsidian body)
    const emberTex = createSoftEmberTexture([
      [0, 'rgba(254, 240, 138, 1.0)'],
      [0.35, 'rgba(249, 115, 22, 0.85)'],
      [0.75, 'rgba(220, 38, 38, 0.35)'],
      [1, 'rgba(220, 38, 38, 0.0)'],
    ]);
    const ashTex = createSoftEmberTexture([
      [0, 'rgba(180, 160, 150, 0.72)'],
      [0.55, 'rgba(87, 83, 78, 0.38)'],
      [1, 'rgba(41, 37, 36, 0.0)'],
    ]);
    if (emberTex) this.ownTextures.push(emberTex);
    if (ashTex) this.ownTextures.push(ashTex);

    this.emberPositions = new Float32Array(EMBER_PARTICLE_COUNT * 3);
    this.emberPhases = new Float32Array(EMBER_PARTICLE_COUNT);
    this.emberRadii = new Float32Array(EMBER_PARTICLE_COUNT);
    for (let i = 0; i < EMBER_PARTICLE_COUNT; i++) {
      this.emberPhases[i] = i / EMBER_PARTICLE_COUNT;
      this.emberRadii[i] = 0.55 + (i % 6) * 0.24;
    }
    this.emberPosAttr = new THREE.BufferAttribute(this.emberPositions, 3);
    this.emberPosAttr.setUsage(THREE.DynamicDrawUsage);
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', this.emberPosAttr);
    this.emberMat = new THREE.PointsMaterial({
      color: 0xfb923c,
      map: emberTex,
      size: emberTex ? 0.34 : 0.14,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ownGeometries.push(emberGeo);
    this.ownMaterials.push(this.emberMat);
    this.emberPoints = new THREE.Points(emberGeo, this.emberMat);
    this.emberPoints.name = 'BalgorathRisingEmbers';
    this.emberPoints.frustumCulled = false;
    this.bundle.root.add(this.emberPoints);

    // 7. Rising Ash / Soot Mote Emitter
    this.ashPositions = new Float32Array(ASH_PARTICLE_COUNT * 3);
    this.ashPhases = new Float32Array(ASH_PARTICLE_COUNT);
    for (let i = 0; i < ASH_PARTICLE_COUNT; i++) {
      this.ashPhases[i] = i / ASH_PARTICLE_COUNT;
    }
    this.ashPosAttr = new THREE.BufferAttribute(this.ashPositions, 3);
    this.ashPosAttr.setUsage(THREE.DynamicDrawUsage);
    const ashGeo = new THREE.BufferGeometry();
    ashGeo.setAttribute('position', this.ashPosAttr);
    this.ashMat = new THREE.PointsMaterial({
      color: 0xa8a29e,
      map: ashTex,
      size: ashTex ? 0.32 : 0.12,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    this.ownGeometries.push(ashGeo);
    this.ownMaterials.push(this.ashMat);
    this.ashPoints = new THREE.Points(ashGeo, this.ashMat);
    this.ashPoints.name = 'BalgorathAshEmitter';
    this.ashPoints.frustumCulled = false;
    this.bundle.root.add(this.ashPoints);

    // 8. Mouth Spark Emitter (Ember Cough polite belch & breach/nova roars)
    this.mouthSparkPositions = new Float32Array(MOUTH_SPARK_COUNT * 3);
    this.mouthSparkPhases = new Float32Array(MOUTH_SPARK_COUNT);
    for (let i = 0; i < MOUTH_SPARK_COUNT; i++) {
      this.mouthSparkPhases[i] = i / MOUTH_SPARK_COUNT;
    }
    this.mouthSparkPosAttr = new THREE.BufferAttribute(this.mouthSparkPositions, 3);
    this.mouthSparkPosAttr.setUsage(THREE.DynamicDrawUsage);
    const mouthGeo = new THREE.BufferGeometry();
    mouthGeo.setAttribute('position', this.mouthSparkPosAttr);
    this.mouthSparkMat = new THREE.PointsMaterial({
      color: 0xfef08a,
      map: emberTex,
      size: emberTex ? 0.28 : 0.12,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ownGeometries.push(mouthGeo);
    this.ownMaterials.push(this.mouthSparkMat);
    this.mouthSparkPoints = new THREE.Points(mouthGeo, this.mouthSparkMat);
    this.mouthSparkPoints.name = 'BalgorathMouthSparkEmitter';
    this.mouthSparkPoints.visible = false;
    this.mouthSparkPoints.frustumCulled = false;
    this.bundle.root.add(this.mouthSparkPoints);

    this.bundle.root.updateMatrixWorld(true);
    this.updateEffects(0.016, 0, 0, false, DEFAULT_RIG_CUE);
  }

  public getNovaHeat(): number {
    return this.novaHeat;
  }

  public getFurnaceFlare(): number {
    return this.furnaceFlare;
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  /**
   * Immediately sets `uNovaHeat` (0 = baseline molten veins, 1+ = Superheated Nova overdrive).
   */
  public setNovaHeatImmediate(heat: number): void {
    this.novaHeat = Math.max(0, Math.min(2.0, heat));
    this.applyMoltenShaderUniforms(this.novaHeat, this.furnaceFlare);
  }

  public getRightWhipWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.rightWhipSocket.getWorldPosition(out);
    return out;
  }

  public getLeftClawWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.leftClawSocket.getWorldPosition(out);
    return out;
  }

  public getChestFurnaceWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.chestFurnaceAnchor.getWorldPosition(out);
    return out;
  }

  public getMouthWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.mouthAnchor.getWorldPosition(out);
    return out;
  }

  private applyMoltenShaderUniforms(heat: number, flare: number): void {
    const handles = this.bundle.moltenHandles;
    const totalDrive = Math.min(2.0, heat + flare * 0.65);
    for (let i = 0; i < handles.length; i++) {
      const h = handles[i];
      h.uniforms.uNovaHeat.value = heat;
      h.uniforms.uMagmaTime.value = this.elapsed;
      h.uniforms.uFurnaceFlare.value = flare;

      this._tmpColor.copy(h.baseEmissive).lerp(this._novaEmissiveTarget, Math.min(1, totalDrive * 0.65));
      h.material.emissive.copy(this._tmpColor);
      h.material.emissiveIntensity = h.baseEmissiveIntensity + totalDrive * 0.85;
    }
  }

  /**
   * Updates Balgorath's `uNovaHeat` molten-crack shader, rising ember/ash emitters,
   * mouth spark puffs, and bone-anchored socket glints with zero per-frame allocations.
   */
  public updateEffects(
    dt: number,
    novaRampStacks: number,
    castIntensity: number,
    isDead: boolean,
    cue: BalgorathRigCue = DEFAULT_RIG_CUE
  ): void {
    if (this.disposed) return;

    const safeDt = Math.min(0.08, Math.max(0, dt));
    this.elapsed += safeDt;

    const stacks = Math.max(0, novaRampStacks);
    const clampedCast = isDead ? 0 : Math.max(0, Math.min(1, castIntensity));
    const emberBurst = isDead ? 0 : Math.max(0, Math.min(1.5, cue.emberBurst));
    const ashPuff = isDead ? 0 : Math.max(0, Math.min(1, cue.ashPuff));
    const mouthSparkBurst = isDead ? 0 : Math.max(0, Math.min(1, cue.mouthSparkBurst));
    const whipFlare = isDead ? 0 : Math.max(0, Math.min(1, cue.whipFlare));
    const clawHeat = isDead ? 0 : Math.max(0, Math.min(1, cue.clawHeat));
    const furnacePulse = isDead ? 0 : Math.max(0, Math.min(1.2, cue.furnacePulse));
    const castAnticipation = isDead ? 0 : Math.max(0, Math.min(1, cue.castAnticipation));

    // 1. Escalate uNovaHeat smoothly with Superheated Nova stacks + furnace pulse
    const targetHeat = isDead
      ? 0
      : Math.min(1.85, stacks * 0.24 + furnacePulse * 0.55 + clampedCast * 0.25);
    const heatRate = targetHeat > this.novaHeat ? HEAT_RISE_RATE : HEAT_COOL_RATE;
    const heatDelta = targetHeat - this.novaHeat;
    const heatStep = Math.sign(heatDelta) * Math.min(Math.abs(heatDelta), heatRate * safeDt);
    this.novaHeat = Math.max(0, Math.min(2.0, this.novaHeat + heatStep));

    this.furnaceFlare = isDead
      ? 0
      : Math.max(furnacePulse, clampedCast * 0.85, castAnticipation * 0.65);

    this.applyMoltenShaderUniforms(this.novaHeat, this.furnaceFlare);

    // Resolve bone anchor positions in bundle.root local space
    this.chestFurnaceAnchor.getWorldPosition(this._tmpFurnaceWorld);
    this._tmpFurnaceLocal.copy(this._tmpFurnaceWorld);
    this.bundle.root.worldToLocal(this._tmpFurnaceLocal);

    this.mouthAnchor.getWorldPosition(this._tmpMouthWorld);
    this._tmpMouthLocal.copy(this._tmpMouthWorld);
    this.bundle.root.worldToLocal(this._tmpMouthLocal);

    this.leftClawSocket.getWorldPosition(this._tmpClawWorld);
    this._tmpClawLocal.copy(this._tmpClawWorld);
    this.bundle.root.worldToLocal(this._tmpClawLocal);

    // 2. Rising ember swirl around chest furnace, shoulders & wings
    const emberDrive = isDead
      ? 0
      : Math.min(1.6, 0.28 + this.novaHeat * 0.48 + emberBurst * 0.72 + clampedCast * 0.35);
    this.emberPoints.visible = !isDead && emberDrive > 0.02;
    if (this.emberPoints.visible) {
      const riseSpeed = 0.55 + this.novaHeat * 0.42 + emberBurst * 0.85;
      const swirlSpeed = 0.85 + emberDrive * 0.7;
      for (let i = 0; i < EMBER_PARTICLE_COUNT; i++) {
        const cycle = (this.emberPhases[i] + this.elapsed * (riseSpeed + (i % 4) * 0.12)) % 1;
        const angle = i * 2.39996 + this.elapsed * swirlSpeed;
        const radial = this.emberRadii[i] * (0.7 + cycle * 0.8) * (0.85 + emberBurst * 0.35);
        const idx = i * 3;
        this.emberPositions[idx] = this._tmpFurnaceLocal.x + Math.cos(angle) * radial;
        this.emberPositions[idx + 1] =
          this._tmpFurnaceLocal.y - 1.35 + cycle * (3.1 + emberBurst * 0.9);
        this.emberPositions[idx + 2] = this._tmpFurnaceLocal.z + Math.sin(angle) * radial;
      }
      this.emberPosAttr.needsUpdate = true;
      this.emberMat.opacity = Math.min(0.95, 0.32 + emberDrive * 0.52);
      this.emberMat.size = 0.26 + emberDrive * 0.14;
    } else {
      this.emberMat.opacity = 0;
    }

    // 3. Drifting charcoal ash / soot motes (intensifies around claw during Soot Brush-Off)
    this.ashPoints.visible = !isDead && (this.novaHeat > 0.05 || ashPuff > 0.04 || emberBurst > 0.15);
    if (this.ashPoints.visible) {
      const ashSpeed = 0.36 + ashPuff * 0.75 + emberBurst * 0.35;
      const originX = ashPuff > 0.15 ? this._tmpClawLocal.x : this._tmpFurnaceLocal.x;
      const originY = ashPuff > 0.15 ? this._tmpClawLocal.y : this._tmpFurnaceLocal.y;
      const originZ = ashPuff > 0.15 ? this._tmpClawLocal.z : this._tmpFurnaceLocal.z;
      for (let i = 0; i < ASH_PARTICLE_COUNT; i++) {
        const cycle = (this.ashPhases[i] + this.elapsed * ashSpeed) % 1;
        const angle = i * 1.9 + this.elapsed * 0.75;
        const spread = (0.35 + cycle * 0.95) * (0.75 + ashPuff * 0.65);
        const idx = i * 3;
        this.ashPositions[idx] = originX + Math.cos(angle) * spread;
        this.ashPositions[idx + 1] = originY - 0.3 + cycle * 1.8;
        this.ashPositions[idx + 2] = originZ + Math.sin(angle) * spread;
      }
      this.ashPosAttr.needsUpdate = true;
      this.ashMat.opacity = Math.min(0.75, 0.14 + ashPuff * 0.52 + this.novaHeat * 0.14);
    } else {
      this.ashMat.opacity = 0;
    }

    // 4. Mouth spark burst (Ember Cough polite belch & breach/nova roars)
    this.mouthSparkPoints.visible = !isDead && mouthSparkBurst > 0.04;
    if (this.mouthSparkPoints.visible) {
      const puffSpeed = 1.15 + mouthSparkBurst * 1.1;
      for (let i = 0; i < MOUTH_SPARK_COUNT; i++) {
        const cycle = (this.mouthSparkPhases[i] + this.elapsed * puffSpeed) % 1;
        const spreadAngle = i * 2.1 + this.elapsed * 3.0;
        const coneR = 0.06 + cycle * (0.28 + mouthSparkBurst * 0.2);
        const idx = i * 3;
        this.mouthSparkPositions[idx] = this._tmpMouthLocal.x + Math.cos(spreadAngle) * coneR;
        this.mouthSparkPositions[idx + 1] =
          this._tmpMouthLocal.y + cycle * 0.38 + Math.sin(spreadAngle) * 0.06;
        this.mouthSparkPositions[idx + 2] =
          this._tmpMouthLocal.z + 0.08 + cycle * (0.55 + mouthSparkBurst * 0.45);
      }
      this.mouthSparkPosAttr.needsUpdate = true;
      this.mouthSparkMat.opacity = Math.min(0.95, mouthSparkBurst * 0.9);
      this.mouthSparkMat.size = 0.22 + mouthSparkBurst * 0.14;
    } else {
      this.mouthSparkMat.opacity = 0;
    }

    // 5. Socket glints (RightWhip, LeftClaw, ChestFurnace)
    const whipDrive = Math.max(whipFlare, clampedCast * 0.85, this.novaHeat * 0.25);
    this.whipSpark.visible = !isDead;
    this.whipSpark.scale.setScalar(
      (0.45 + whipDrive * 1.25) * (0.9 + 0.12 * Math.sin(this.elapsed * 16.0))
    );
    this.whipSpark.rotation.y += safeDt * (3.2 + whipDrive * 5.0);
    this.whipSparkMat.opacity = isDead ? 0 : Math.min(0.95, 0.28 + whipDrive * 0.62);

    const clawDrive = Math.max(clawHeat, clampedCast * 0.65, this.novaHeat * 0.22);
    this.leftClawSpark.visible = !isDead && clawDrive > 0.06;
    this.leftClawSpark.scale.setScalar(0.35 + clawDrive * 1.15);
    this.leftClawSpark.rotation.y -= safeDt * (2.6 + clawDrive * 4.2);
    this.leftClawSparkMat.opacity = isDead ? 0 : Math.min(0.9, clawDrive * 0.82);

    const furnaceDrive = Math.max(this.novaHeat * 0.75, furnacePulse, castAnticipation * 0.7);
    this.chestFurnaceCore.visible = !isDead;
    const pulseScale = 0.75 + furnaceDrive * 0.95 + Math.sin(this.elapsed * 9.0) * 0.08;
    this.chestFurnaceCore.scale.setScalar(Math.max(0.35, pulseScale));
    this.chestFurnaceCore.rotation.y += safeDt * 1.8;
    this.chestFurnaceMat.opacity = isDead ? 0 : Math.min(0.92, 0.22 + furnaceDrive * 0.56);
  }

  /**
   * Cleanly disposes all rig-owned and procedural-bundle geometries, materials, shader hooks,
   * and generated canvas textures. Idempotent.
   */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const h of this.bundle.moltenHandles) {
      h.dispose();
    }
    for (const geo of this.ownGeometries) {
      geo.dispose();
    }
    for (const mat of this.ownMaterials) {
      mat.dispose();
    }
    for (const tex of this.ownTextures) {
      tex.dispose();
    }
    for (const geo of this.bundle.ownedGeometries) {
      geo.dispose();
    }
    for (const mat of this.bundle.ownedMaterials) {
      mat.dispose();
    }
    for (const tex of this.bundle.ownedTextures) {
      tex.dispose();
    }
  }
}
