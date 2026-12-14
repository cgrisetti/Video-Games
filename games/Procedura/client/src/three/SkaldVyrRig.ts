import * as THREE from 'three';
import { createSoftFrostParticleTexture } from './BossVfx_SkaldVyr';

export const SKALD_VYR_TARGET_HEIGHT = 5.1;
export const SKALD_VYR_NAMEPLATE_Y = 5.95;

/**
 * Exact 21 wyrm joint names exported in `client/public/models/bosses/skald_vyr.glb`.
 */
export const SKALD_VYR_BONE_NAMES = [
  'Root',
  'Hips',
  'Spine',
  'Chest',
  'Neck1',
  'Neck2',
  'Head',
  'Jaw',
  'WingL_Base',
  'WingL_Mid',
  'WingL_Tip',
  'WingR_Base',
  'WingR_Mid',
  'WingR_Tip',
  'Tail1',
  'Tail2',
  'Tail3',
  'FrontLegL',
  'FrontLegR',
  'BackLegL',
  'BackLegR',
] as const;

export type SkaldVyrBoneName = (typeof SKALD_VYR_BONE_NAMES)[number];

export type SkaldVyrBoneMap = Record<SkaldVyrBoneName, THREE.Bone | null>;

export interface SkaldVyrHoarfrostShaderHandle {
  material: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
  uniforms: {
    uHoarfrostGlow: { value: number };
    uFrostTime: { value: number };
    uBreathCharge: { value: number };
    uShatterCrack: { value: number };
  };
}

export interface SkaldVyrInstanceBundle {
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  bones: SkaldVyrBoneMap;
  allBones: THREE.Bone[];
  boneCount: number;
  isRigged: boolean;
  isProceduralFallback: boolean;
  animations: THREE.AnimationClip[];
  materials: THREE.MeshStandardMaterial[];
  hoarfrostHandles: SkaldVyrHoarfrostShaderHandle[];
  ownedGeometries: THREE.BufferGeometry[];
  ownedTextures: THREE.Texture[];
  boundingBox: THREE.Box3;
  normalizedHeight: number;
}

/**
 * Zero-allocation per-frame VFX cue passed from `SkaldVyrAnimationController` into `SkaldVyrRig`
 * to drive breath vapor puffs, wing-downdraft snow swirls, chest/jaw frost glow,
 * harpoon-stagger armor crack sheen, and comedic idle beats.
 */
export interface SkaldVyrRigCue {
  breathVaporBurst: number;
  wingDowndraftBurst: number;
  wingSide: 'left' | 'right' | 'both';
  frostChargeGlow: number;
  hoarfrostIntensity: number;
  harpoonStaggerCrack: number;
  snoutStalactiteVisible: boolean;
  wingIcicleVisible: boolean;
}

const DEFAULT_SKALD_CUE: SkaldVyrRigCue = {
  breathVaporBurst: 0,
  wingDowndraftBurst: 0,
  wingSide: 'both',
  frostChargeGlow: 0,
  hoarfrostIntensity: 0.45,
  harpoonStaggerCrack: 0,
  snoutStalactiteVisible: false,
  wingIcicleVisible: false,
};

const BREATH_VAPOR_COUNT = 28;
const WING_DOWNDRAFT_COUNT = 44;

function enhanceWyrmTextureQuality(mat: THREE.MeshStandardMaterial): void {
  const maps = [
    mat.map,
    mat.normalMap,
    mat.roughnessMap,
    mat.metalnessMap,
    mat.emissiveMap,
    mat.aoMap,
  ];
  for (const tex of maps) {
    if (!tex) continue;
    tex.anisotropy = Math.max(tex.anisotropy || 1, 8);
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
  }
}

/**
 * Attaches a custom `onBeforeCompile` hoarfrost rim-glow shader hook onto a wyrm
 * `MeshStandardMaterial` with per-instance uniforms (`uHoarfrostGlow`, `uFrostTime`,
 * `uBreathCharge`, `uShatterCrack`).
 */
export function attachSkaldVyrHoarfrostHook(
  std: THREE.MeshStandardMaterial
): SkaldVyrHoarfrostShaderHandle {
  std.envMapIntensity = 1.25;
  enhanceWyrmTextureQuality(std);

  const uniforms = {
    uHoarfrostGlow: { value: 0.45 },
    uFrostTime: { value: 0.0 },
    uBreathCharge: { value: 0.0 },
    uShatterCrack: { value: 0.0 },
  };

  std.customProgramCacheKey = () => 'skald-vyr-hoarfrost-v1';
  std.onBeforeCompile = (shader) => {
    shader.uniforms.uHoarfrostGlow = uniforms.uHoarfrostGlow;
    shader.uniforms.uFrostTime = uniforms.uFrostTime;
    shader.uniforms.uBreathCharge = uniforms.uBreathCharge;
    shader.uniforms.uShatterCrack = uniforms.uShatterCrack;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSkaldLocalPos;
varying float vSkaldWorldY;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vSkaldLocalPos = position;
vSkaldWorldY = (modelMatrix * vec4(position, 1.0)).y;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uHoarfrostGlow;
uniform float uFrostTime;
uniform float uBreathCharge;
uniform float uShatterCrack;
varying vec3 vSkaldLocalPos;
varying float vSkaldWorldY;`
      )
      .replace(
        '#include <dithering_fragment>',
        `if (uHoarfrostGlow > 0.001 || uBreathCharge > 0.001 || uShatterCrack > 0.001) {
  vec3 sNorm = normalize(vNormal);
  vec3 sView = normalize(vViewPosition);
  float sFresnel = pow(1.0 - clamp(abs(dot(sNorm, sView)), 0.0, 1.0), 2.35);
  float sRidgeSparkle = 0.85 + 0.15 * sin(uFrostTime * 4.6 + vSkaldLocalPos.x * 9.0 + vSkaldLocalPos.y * 7.0 + vSkaldLocalPos.z * 8.0);
  float sRimMask = clamp(sFresnel * uHoarfrostGlow * sRidgeSparkle, 0.0, 0.85);
  vec3 sIceRimCol = vec3(0.45, 0.86, 1.0);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.78 + sIceRimCol * 0.52, sRimMask);

  // Glacial chest/throat internal charge pulse during Absolute Zero Breath & Glacial Squall
  if (uBreathCharge > 0.001) {
    float sChestBand = smoothstep(2.6, 3.6, vSkaldWorldY) * (1.0 - smoothstep(4.2, 4.9, vSkaldWorldY));
    float sPulse = 0.75 + 0.25 * sin(uFrostTime * 12.0 + vSkaldLocalPos.z * 6.0);
    gl_FragColor.rgb += vec3(0.22, 0.76, 1.0) * (sChestBand * 0.42 + sFresnel * 0.28) * uBreathCharge * sPulse;
  }

  // Harpoon-stagger golden fracture seams & cracked ice armor flash
  if (uShatterCrack > 0.001) {
    float sCrackBand = pow(abs(sin(vSkaldLocalPos.x * 14.0 + vSkaldLocalPos.y * 11.0 - vSkaldLocalPos.z * 9.0)), 10.0);
    gl_FragColor.rgb += mix(vec3(0.35, 0.85, 1.0), vec3(0.98, 0.82, 0.22), 0.42) * sCrackBand * uShatterCrack * 0.65;
  }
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
    uniforms,
  };
}

/**
 * Resolves the exact 21 wyrm bones from any Three.js object hierarchy (GLB or procedural).
 */
export function resolveSkaldVyrBones(root: THREE.Object3D): {
  bones: SkaldVyrBoneMap;
  allBones: THREE.Bone[];
} {
  const allBones: THREE.Bone[] = [];
  const byExact = new Map<string, THREE.Bone>();
  const byLower = new Map<string, THREE.Bone>();

  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      const b = obj as THREE.Bone;
      allBones.push(b);
      byExact.set(b.name, b);
      byLower.set(b.name.toLowerCase(), b);
    }
  });

  const bones = {} as SkaldVyrBoneMap;
  for (const name of SKALD_VYR_BONE_NAMES) {
    bones[name] = byExact.get(name) ?? byLower.get(name.toLowerCase()) ?? null;
  }

  return { bones, allBones };
}

/**
 * Attaches PBR filtering + hoarfrost rim-glow shader hooks to every `MeshStandardMaterial`
 * on the Skald-Vyr model root (cloning materials for safe per-instance mutation & disposal).
 */
export function applySkaldVyrHoarfrostMaterials(root: THREE.Object3D): {
  materials: THREE.MeshStandardMaterial[];
  hoarfrostHandles: SkaldVyrHoarfrostShaderHandle[];
} {
  const materials: THREE.MeshStandardMaterial[] = [];
  const hoarfrostHandles: SkaldVyrHoarfrostShaderHandle[] = [];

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
          const handle = attachSkaldVyrHoarfrostHook(std);
          materials.push(std);
          hoarfrostHandles.push(handle);
        }
        clonedMats.push(cloned);
      }

      mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
    }
  });

  return { materials, hoarfrostHandles };
}

/**
 * Builds a deterministic 21-bone procedural fallback wyrm rig matching `skald_vyr.glb`'s
 * exact bone hierarchy, local offsets, and 5.10-unit height (+Z forward) for headless
 * tests and graceful fallback before GLB finishes loading.
 */
export function buildProceduralSkaldVyrModel(): {
  modelRoot: THREE.Group;
  ownedGeometries: THREE.BufferGeometry[];
} {
  const modelRoot = new THREE.Group();
  modelRoot.name = 'ProceduralSkaldVyrModel';
  const ownedGeometries: THREE.BufferGeometry[] = [];

  const mkBone = (
    name: SkaldVyrBoneName,
    parent: THREE.Object3D,
    t: [number, number, number]
  ): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(t[0], t[1], t[2]);
    parent.add(b);
    return b;
  };

  // Exact bind-pose bone hierarchy & translations inspected from skald_vyr.glb
  const rootBone = mkBone('Root', modelRoot, [0, 0, 0]);
  const hips = mkBone('Hips', rootBone, [0, 1.938, 0.255]);
  const spine = mkBone('Spine', hips, [0, 0.612, -0.051]);
  const chest = mkBone('Chest', spine, [0, 0.663, 0]);
  const neck1 = mkBone('Neck1', chest, [0, 0.51, 0.102]);
  const neck2 = mkBone('Neck2', neck1, [0, 0.357, 0.204]);
  const head = mkBone('Head', neck2, [0, 0.306, 0.204]);
  const jaw = mkBone('Jaw', head, [0, -0.255, 0.102]);

  const wingLBase = mkBone('WingL_Base', chest, [0.612, 0.102, -0.408]);
  const wingLMid = mkBone('WingL_Mid', wingLBase, [0.612, 0.306, -0.306]);
  const wingLTip = mkBone('WingL_Tip', wingLMid, [0.459, -0.714, -0.306]);

  const wingRBase = mkBone('WingR_Base', chest, [-0.612, 0.102, -0.408]);
  const wingRMid = mkBone('WingR_Mid', wingRBase, [-0.612, 0.306, -0.306]);
  const wingRTip = mkBone('WingR_Tip', wingRMid, [-0.459, -0.714, -0.306]);

  const tail1 = mkBone('Tail1', hips, [0, 0.306, -0.459]);
  const tail2 = mkBone('Tail2', tail1, [0, -0.051, -0.153]);
  const tail3 = mkBone('Tail3', tail2, [0, -0.051, -0.204]);

  const frontLegL = mkBone('FrontLegL', chest, [0.816, -0.204, 0.255]);
  const frontLegR = mkBone('FrontLegR', chest, [-0.816, -0.204, 0.255]);
  const backLegL = mkBone('BackLegL', hips, [0.714, -0.459, 0.051]);
  const backLegR = mkBone('BackLegR', hips, [-0.714, -0.459, 0.051]);

  // Procedural wyrm hull attached to bones so fallback matches 5.10 height and +Z facing
  const scaleMat = new THREE.MeshStandardMaterial({
    name: 'SkaldVyrProceduralScales',
    color: 0x1e3a5f,
    roughness: 0.42,
    metalness: 0.38,
  });
  const iceMat = new THREE.MeshStandardMaterial({
    name: 'SkaldVyrProceduralIce',
    color: 0xbae6fd,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.45,
    roughness: 0.22,
    metalness: 0.25,
  });

  const addPart = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    parent: THREE.Object3D,
    pos: [number, number, number] = [0, 0, 0],
    rot: [number, number, number] = [0, 0, 0]
  ) => {
    ownedGeometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    parent.add(mesh);
  };

  addPart(new THREE.CylinderGeometry(0.55, 0.72, 1.3, 8), scaleMat, chest, [0, -0.2, 0]);
  addPart(new THREE.CylinderGeometry(0.3, 0.45, 0.9, 8), scaleMat, neck1, [0, 0.2, 0.05], [0.25, 0, 0]);
  addPart(new THREE.BoxGeometry(0.58, 0.44, 0.92), scaleMat, head, [0, 0.08, 0.28]);
  addPart(new THREE.BoxGeometry(0.44, 0.2, 0.76), scaleMat, jaw, [0, 0, 0.25]);
  addPart(new THREE.ConeGeometry(0.18, 0.72, 5), iceMat, head, [0, 0.45, -0.05], [-0.45, 0, 0]);

  addPart(new THREE.BoxGeometry(0.95, 0.14, 0.65), iceMat, wingLMid, [0.25, -0.2, -0.15]);
  addPart(new THREE.BoxGeometry(0.85, 0.12, 0.55), iceMat, wingLTip, [0.3, -0.25, -0.1]);
  addPart(new THREE.BoxGeometry(0.95, 0.14, 0.65), iceMat, wingRMid, [-0.25, -0.2, -0.15]);
  addPart(new THREE.BoxGeometry(0.85, 0.12, 0.55), iceMat, wingRTip, [-0.3, -0.25, -0.1]);

  addPart(new THREE.ConeGeometry(0.32, 0.85, 6), scaleMat, tail1, [0, 0, -0.2], [-Math.PI / 2, 0, 0]);
  addPart(new THREE.ConeGeometry(0.2, 0.75, 6), scaleMat, tail3, [0, 0, -0.25], [-Math.PI / 2, 0, 0]);

  addPart(new THREE.CylinderGeometry(0.22, 0.18, 1.35, 6), scaleMat, frontLegL, [0, -0.68, 0]);
  addPart(new THREE.CylinderGeometry(0.22, 0.18, 1.35, 6), scaleMat, frontLegR, [0, -0.68, 0]);
  addPart(new THREE.CylinderGeometry(0.26, 0.2, 1.48, 6), scaleMat, backLegL, [0, -0.74, 0]);
  addPart(new THREE.CylinderGeometry(0.26, 0.2, 1.48, 6), scaleMat, backLegR, [0, -0.74, 0]);

  // Grounding marker plane at y=0 and horn crest at y=5.10 for accurate bounding box
  const footGeo = new THREE.BoxGeometry(0.1, 0.02, 0.1);
  addPart(footGeo, scaleMat, rootBone, [0, 0.01, 0]);

  return { modelRoot, ownedGeometries };
}

/**
 * Wraps a loaded `skald_vyr.glb` scene OR builds the procedural 21-bone wyrm fallback,
 * attaches `onBeforeCompile` hoarfrost rim-glow hooks, resolves all 21 bones, and measures
 * grounded bounds.
 */
export function createSkaldVyrBundle(
  loadedModel?: THREE.Object3D | null,
  animations: THREE.AnimationClip[] = []
): SkaldVyrInstanceBundle {
  const root = new THREE.Group();
  root.name = 'SkaldVyrRigRoot';

  let modelRoot: THREE.Object3D;
  let ownedGeometries: THREE.BufferGeometry[] = [];
  let isProceduralFallback = false;

  if (loadedModel) {
    modelRoot = loadedModel;
  } else {
    const proc = buildProceduralSkaldVyrModel();
    modelRoot = proc.modelRoot;
    ownedGeometries = proc.ownedGeometries;
    isProceduralFallback = true;
  }

  root.add(modelRoot);

  const { materials, hoarfrostHandles } = applySkaldVyrHoarfrostMaterials(modelRoot);
  const { bones, allBones } = resolveSkaldVyrBones(modelRoot);

  root.updateMatrixWorld(true);
  const boundingBox = new THREE.Box3().setFromObject(modelRoot);
  const size = new THREE.Vector3();
  boundingBox.getSize(size);

  return {
    root,
    modelRoot,
    bones,
    allBones,
    boneCount: allBones.length,
    isRigged: allBones.length > 0,
    isProceduralFallback,
    animations,
    materials,
    hoarfrostHandles,
    ownedGeometries,
    ownedTextures: [],
    boundingBox,
    normalizedHeight: size.y,
  };
}

/**
 * Owns Skald-Vyr ("The Hoarfrost Wyrm")'s 21-bone skeletal sockets, `onBeforeCompile`
 * hoarfrost rim-glow shader uniforms, breath-vapor & wing-downdraft snow particle emitters,
 * and deadpan comedic props (snout stalactite & dangling wingtip icicle).
 */
export class SkaldVyrRig {
  public readonly bundle: SkaldVyrInstanceBundle;

  // Required bone-anchored sockets
  public readonly mouthAnchor: THREE.Object3D;
  public readonly leftWingTip: THREE.Object3D;
  public readonly rightWingTip: THREE.Object3D;
  public readonly tailTip: THREE.Object3D;
  public readonly chestAnchor: THREE.Object3D;

  // Particle emitters & ambient frost glints
  public readonly breathVaporPoints: THREE.Points;
  public readonly wingDowndraftPoints: THREE.Points;
  public readonly chestFrostGlowMesh: THREE.Mesh;
  public readonly snoutStalactiteMesh: THREE.Mesh;
  public readonly wingIcicleMesh: THREE.Mesh;

  private readonly breathMat: THREE.PointsMaterial;
  private readonly wingDowndraftMat: THREE.PointsMaterial;
  private readonly chestGlowMat: THREE.MeshBasicMaterial;
  private readonly propIceMat: THREE.MeshStandardMaterial;

  private readonly breathPositions: Float32Array;
  private readonly breathPhases: Float32Array;
  private readonly breathPosAttr: THREE.BufferAttribute;

  private readonly downdraftPositions: Float32Array;
  private readonly downdraftPhases: Float32Array;
  private readonly downdraftPosAttr: THREE.BufferAttribute;

  private readonly rigOwnedGeometries: THREE.BufferGeometry[] = [];
  private readonly rigOwnedTextures: THREE.Texture[] = [];

  // Pre-allocated scratch math objects (strictly zero per-frame heap allocations)
  private readonly _tmpMouthWorld = new THREE.Vector3();
  private readonly _tmpMouthLocal = new THREE.Vector3();
  private readonly _tmpMouthDir = new THREE.Vector3();
  private readonly _tmpMouthQuat = new THREE.Quaternion();
  private readonly _tmpWingLWorld = new THREE.Vector3();
  private readonly _tmpWingLLocal = new THREE.Vector3();
  private readonly _tmpWingRWorld = new THREE.Vector3();
  private readonly _tmpWingRLocal = new THREE.Vector3();
  private readonly _tmpChestWorld = new THREE.Vector3();
  private readonly _tmpColor = new THREE.Color();
  private readonly _frostEmissiveTarget = new THREE.Color(0x38bdf8);
  private readonly _frostTintTarget = new THREE.Color(0xdcf4ff);

  private elapsed = 0;
  private hoarfrostLevel = 0.45;
  private breathChargeLevel = 0;
  private staggerCrackLevel = 0;
  private disposed = false;

  constructor(bundle: SkaldVyrInstanceBundle) {
    this.bundle = bundle;

    // Validate critical wyrm skeleton bones exist (no root-mesh socket workarounds)
    if (!bundle.bones.Head || !bundle.bones.Chest) {
      throw new Error(
        '[SkaldVyrRig] Missing Head or Chest bone on Skald-Vyr skeleton. Refusing root-mesh workaround.'
      );
    }

    // 1. mouthAnchor mounted on Jaw / Head forward snout
    this.mouthAnchor = new THREE.Object3D();
    this.mouthAnchor.name = 'SkaldVyrMouthAnchor';
    if (bundle.bones.Jaw) {
      this.mouthAnchor.position.set(0, 0.14, 0.42);
      bundle.bones.Jaw.add(this.mouthAnchor);
    } else {
      this.mouthAnchor.position.set(0, -0.1, 0.52);
      bundle.bones.Head.add(this.mouthAnchor);
    }

    // 2. leftWingTip & rightWingTip mounted on WingL_Tip / WingR_Tip
    this.leftWingTip = new THREE.Object3D();
    this.leftWingTip.name = 'SkaldVyrLeftWingTip';
    if (bundle.bones.WingL_Tip) {
      this.leftWingTip.position.set(0.28, -0.12, -0.08);
      bundle.bones.WingL_Tip.add(this.leftWingTip);
    } else if (bundle.bones.WingL_Mid) {
      this.leftWingTip.position.set(0.45, -0.5, -0.2);
      bundle.bones.WingL_Mid.add(this.leftWingTip);
    } else {
      this.leftWingTip.position.set(1.7, 2.8, -0.9);
      bundle.bones.Chest.add(this.leftWingTip);
    }

    this.rightWingTip = new THREE.Object3D();
    this.rightWingTip.name = 'SkaldVyrRightWingTip';
    if (bundle.bones.WingR_Tip) {
      this.rightWingTip.position.set(-0.28, -0.12, -0.08);
      bundle.bones.WingR_Tip.add(this.rightWingTip);
    } else if (bundle.bones.WingR_Mid) {
      this.rightWingTip.position.set(-0.45, -0.5, -0.2);
      bundle.bones.WingR_Mid.add(this.rightWingTip);
    } else {
      this.rightWingTip.position.set(-1.7, 2.8, -0.9);
      bundle.bones.Chest.add(this.rightWingTip);
    }

    // 3. tailTip mounted on Tail3
    this.tailTip = new THREE.Object3D();
    this.tailTip.name = 'SkaldVyrTailTip';
    if (bundle.bones.Tail3) {
      this.tailTip.position.set(0, -0.04, -0.36);
      bundle.bones.Tail3.add(this.tailTip);
    } else if (bundle.bones.Hips) {
      this.tailTip.position.set(0, 0.15, -0.95);
      bundle.bones.Hips.add(this.tailTip);
    } else {
      this.tailTip.position.set(0, 1.8, -1.1);
      bundle.modelRoot.add(this.tailTip);
    }

    // 4. chestAnchor mounted on Chest
    this.chestAnchor = new THREE.Object3D();
    this.chestAnchor.name = 'SkaldVyrChestAnchor';
    this.chestAnchor.position.set(0, 0.12, 0.22);
    bundle.bones.Chest.add(this.chestAnchor);

    // 5. Chest frost core glint (glows during Absolute Zero Breath & Squall windups)
    const glowGeo = new THREE.OctahedronGeometry(0.28, 0);
    this.rigOwnedGeometries.push(glowGeo);
    this.chestGlowMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.chestFrostGlowMesh = new THREE.Mesh(glowGeo, this.chestGlowMat);
    this.chestFrostGlowMesh.name = 'SkaldVyrChestFrostGlow';
    this.chestFrostGlowMesh.visible = false;
    this.chestAnchor.add(this.chestFrostGlowMesh);

    // 6. Deadpan comedic idle props (hidden except during their exact idle routines)
    this.propIceMat = new THREE.MeshStandardMaterial({
      color: 0xdcf4ff,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.55,
      roughness: 0.15,
      metalness: 0.18,
      transparent: true,
      opacity: 0.92,
    });
    const stalactiteGeo = new THREE.ConeGeometry(0.055, 0.24, 5);
    stalactiteGeo.rotateX(Math.PI);
    this.rigOwnedGeometries.push(stalactiteGeo);
    this.snoutStalactiteMesh = new THREE.Mesh(stalactiteGeo, this.propIceMat);
    this.snoutStalactiteMesh.name = 'SkaldVyrSnoutStalactiteProp';
    this.snoutStalactiteMesh.position.set(0, -0.08, 0.08);
    this.snoutStalactiteMesh.visible = false;
    this.mouthAnchor.add(this.snoutStalactiteMesh);

    const icicleGeo = new THREE.ConeGeometry(0.065, 0.34, 5);
    icicleGeo.rotateX(Math.PI);
    this.rigOwnedGeometries.push(icicleGeo);
    this.wingIcicleMesh = new THREE.Mesh(icicleGeo, this.propIceMat);
    this.wingIcicleMesh.name = 'SkaldVyrWingIcicleProp';
    this.wingIcicleMesh.position.set(0.04, -0.16, 0);
    this.wingIcicleMesh.visible = false;
    this.leftWingTip.add(this.wingIcicleMesh);

    // 7. Breath-vapor particle emitter (synced to mouthAnchor)
    this.breathPositions = new Float32Array(BREATH_VAPOR_COUNT * 3);
    this.breathPhases = new Float32Array(BREATH_VAPOR_COUNT);
    for (let i = 0; i < BREATH_VAPOR_COUNT; i++) {
      this.breathPhases[i] = i / BREATH_VAPOR_COUNT;
    }
    this.breathPosAttr = new THREE.BufferAttribute(this.breathPositions, 3);
    this.breathPosAttr.setUsage(THREE.DynamicDrawUsage);
    const breathGeo = new THREE.BufferGeometry();
    breathGeo.setAttribute('position', this.breathPosAttr);
    this.rigOwnedGeometries.push(breathGeo);

    const breathTex = createSoftFrostParticleTexture(
      'rgba(224, 242, 254, 0.85)',
      'rgba(125, 211, 252, 0.42)',
      'rgba(56, 189, 248, 0.0)'
    );
    if (breathTex) this.rigOwnedTextures.push(breathTex);

    this.breathMat = new THREE.PointsMaterial({
      color: 0xe0f2fe,
      map: breathTex,
      size: breathTex ? 0.62 : 0.2,
      transparent: true,
      opacity: 0.25,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.breathVaporPoints = new THREE.Points(breathGeo, this.breathMat);
    this.breathVaporPoints.name = 'SkaldVyrBreathVaporEmitter';
    this.breathVaporPoints.frustumCulled = false;
    bundle.root.add(this.breathVaporPoints);

    // 8. Wing-downdraft snow particle emitter (synced to leftWingTip & rightWingTip)
    this.downdraftPositions = new Float32Array(WING_DOWNDRAFT_COUNT * 3);
    this.downdraftPhases = new Float32Array(WING_DOWNDRAFT_COUNT);
    for (let i = 0; i < WING_DOWNDRAFT_COUNT; i++) {
      this.downdraftPhases[i] = i / WING_DOWNDRAFT_COUNT;
    }
    this.downdraftPosAttr = new THREE.BufferAttribute(this.downdraftPositions, 3);
    this.downdraftPosAttr.setUsage(THREE.DynamicDrawUsage);
    const downdraftGeo = new THREE.BufferGeometry();
    downdraftGeo.setAttribute('position', this.downdraftPosAttr);
    this.rigOwnedGeometries.push(downdraftGeo);

    const snowTex = createSoftFrostParticleTexture();
    if (snowTex) this.rigOwnedTextures.push(snowTex);

    this.wingDowndraftMat = new THREE.PointsMaterial({
      color: 0xbae6fd,
      map: snowTex,
      size: snowTex ? 0.56 : 0.18,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.wingDowndraftPoints = new THREE.Points(downdraftGeo, this.wingDowndraftMat);
    this.wingDowndraftPoints.name = 'SkaldVyrWingDowndraftEmitter';
    this.wingDowndraftPoints.visible = false;
    this.wingDowndraftPoints.frustumCulled = false;
    bundle.root.add(this.wingDowndraftPoints);

    bundle.root.updateMatrixWorld(true);
    this.updateEffects(0.016, false, DEFAULT_SKALD_CUE);
  }

  public getHoarfrostLevel(): number {
    return this.hoarfrostLevel;
  }

  public getMouthWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.mouthAnchor.getWorldPosition(out);
    return out;
  }

  public getWingTipWorldPosition(side: 'left' | 'right', out: THREE.Vector3): THREE.Vector3 {
    const anchor = side === 'left' ? this.leftWingTip : this.rightWingTip;
    anchor.getWorldPosition(out);
    return out;
  }

  public getTailTipWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.tailTip.getWorldPosition(out);
    return out;
  }

  public getChestWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.chestAnchor.getWorldPosition(out);
    return out;
  }

  private applyHoarfrostMaterials(): void {
    const handles = this.bundle.hoarfrostHandles;
    for (let i = 0; i < handles.length; i++) {
      const h = handles[i];
      h.uniforms.uHoarfrostGlow.value = this.hoarfrostLevel;
      h.uniforms.uFrostTime.value = this.elapsed;
      h.uniforms.uBreathCharge.value = this.breathChargeLevel;
      h.uniforms.uShatterCrack.value = this.staggerCrackLevel;

      this._tmpColor.copy(h.baseColor).lerp(this._frostTintTarget, this.hoarfrostLevel * 0.12);
      h.material.color.copy(this._tmpColor);

      const glowDrive = Math.max(this.hoarfrostLevel * 0.5, this.breathChargeLevel);
      this._tmpColor.copy(h.baseEmissive).lerp(this._frostEmissiveTarget, glowDrive * 0.65);
      h.material.emissive.copy(this._tmpColor);
      h.material.emissiveIntensity =
        h.baseEmissiveIntensity + this.hoarfrostLevel * 0.25 + this.breathChargeLevel * 0.55;
    }
  }

  /**
   * Updates Skald-Vyr's `onBeforeCompile` hoarfrost uniforms, breath-vapor & wing-downdraft
   * particle emitters, and comedic idle prop visibility with zero per-frame allocations.
   */
  public updateEffects(
    dt: number,
    isDead: boolean,
    cue: SkaldVyrRigCue = DEFAULT_SKALD_CUE
  ): void {
    if (this.disposed) return;

    const safeDt = Math.min(0.08, Math.max(0, dt));
    this.elapsed += safeDt;

    const targetFrost = isDead ? 0.05 : Math.max(0.15, Math.min(1.5, cue.hoarfrostIntensity));
    const targetCharge = isDead ? 0 : Math.max(0, Math.min(1, cue.frostChargeGlow));
    const targetCrack = isDead ? 0 : Math.max(0, Math.min(1, cue.harpoonStaggerCrack));

    const lerpRate = safeDt > 0 ? Math.min(1, safeDt * 7.5) : 1;
    this.hoarfrostLevel += (targetFrost - this.hoarfrostLevel) * lerpRate;
    this.breathChargeLevel += (targetCharge - this.breathChargeLevel) * lerpRate;
    this.staggerCrackLevel += (targetCrack - this.staggerCrackLevel) * lerpRate;

    this.applyHoarfrostMaterials();

    // Update socket world positions into bundle.root local space
    this.mouthAnchor.getWorldPosition(this._tmpMouthWorld);
    this._tmpMouthLocal.copy(this._tmpMouthWorld);
    this.bundle.root.worldToLocal(this._tmpMouthLocal);

    this.mouthAnchor.getWorldQuaternion(this._tmpMouthQuat);
    this._tmpMouthDir.set(0, 0, 1).applyQuaternion(this._tmpMouthQuat).normalize();

    this.leftWingTip.getWorldPosition(this._tmpWingLWorld);
    this._tmpWingLLocal.copy(this._tmpWingLWorld);
    this.bundle.root.worldToLocal(this._tmpWingLLocal);

    this.rightWingTip.getWorldPosition(this._tmpWingRWorld);
    this._tmpWingRLocal.copy(this._tmpWingRWorld);
    this.bundle.root.worldToLocal(this._tmpWingRLocal);

    const breathBurst = isDead ? 0 : Math.max(0, Math.min(1, cue.breathVaporBurst));
    const wingBurst = isDead ? 0 : Math.max(0, Math.min(1, cue.wingDowndraftBurst));

    // 1. Breath-vapor emitter (ambient cold mist from wyrm nostrils + surges during breath/sigh)
    const ambientBreath = 0.22 + 0.12 * Math.sin(this.elapsed * 1.4);
    const breathDrive = isDead ? 0 : Math.max(ambientBreath, breathBurst);
    this.breathVaporPoints.visible = !isDead && breathDrive > 0.05;
    if (this.breathVaporPoints.visible) {
      const speed = 0.85 + breathBurst * 1.95;
      const reach = 0.72 + breathBurst * 1.85;
      for (let i = 0; i < BREATH_VAPOR_COUNT; i++) {
        const cycle = (this.breathPhases[i] + this.elapsed * speed) % 1;
        const spreadX = Math.sin(i * 2.1 + this.elapsed * 2.6) * (0.08 + cycle * (0.28 + breathBurst * 0.45));
        const spreadY = Math.cos(i * 1.7 + this.elapsed * 2.1) * (0.06 + cycle * 0.22) - cycle * 0.14;
        const idx = i * 3;
        this.breathPositions[idx] = this._tmpMouthLocal.x + this._tmpMouthDir.x * (cycle * reach) + spreadX;
        this.breathPositions[idx + 1] = this._tmpMouthLocal.y + this._tmpMouthDir.y * (cycle * reach) + spreadY;
        this.breathPositions[idx + 2] = this._tmpMouthLocal.z + this._tmpMouthDir.z * (cycle * reach);
      }
      this.breathPosAttr.needsUpdate = true;
      this.breathMat.opacity = Math.min(0.88, 0.2 + breathBurst * 0.65);
      this.breathMat.size = 0.48 + breathBurst * 0.46;
    } else {
      this.breathMat.opacity = 0;
    }

    // 2. Wing-downdraft snow particle emitter (syncs to WingL_Tip / WingR_Tip)
    this.wingDowndraftPoints.visible = !isDead && wingBurst > 0.04;
    if (this.wingDowndraftPoints.visible) {
      const half = WING_DOWNDRAFT_COUNT / 2;
      const downSpeed = 1.05 + wingBurst * 1.75;
      for (let i = 0; i < WING_DOWNDRAFT_COUNT; i++) {
        const isLeft = cue.wingSide === 'left' ? true : cue.wingSide === 'right' ? false : i < half;
        const anchor = isLeft ? this._tmpWingLLocal : this._tmpWingRLocal;
        const cycle = (this.downdraftPhases[i] + this.elapsed * downSpeed) % 1;
        const swirlAngle = i * 2.39996 + this.elapsed * 5.2;
        const radial = 0.18 + cycle * (0.95 + wingBurst * 0.85);
        const idx = i * 3;
        this.downdraftPositions[idx] = anchor.x + Math.cos(swirlAngle) * radial;
        this.downdraftPositions[idx + 1] = Math.max(0.06, anchor.y - cycle * (1.8 + wingBurst * 1.6));
        this.downdraftPositions[idx + 2] = anchor.z + Math.sin(swirlAngle) * radial;
      }
      this.downdraftPosAttr.needsUpdate = true;
      this.wingDowndraftMat.opacity = Math.min(0.9, wingBurst * 0.85);
      this.wingDowndraftMat.size = 0.44 + wingBurst * 0.36;
    } else {
      this.wingDowndraftMat.opacity = 0;
    }

    // 3. Chest frost core glow
    this.chestFrostGlowMesh.visible = !isDead && this.breathChargeLevel > 0.04;
    if (this.chestFrostGlowMesh.visible) {
      const pulse = 0.88 + Math.sin(this.elapsed * 18.0) * 0.16;
      this.chestFrostGlowMesh.scale.setScalar((0.65 + this.breathChargeLevel * 1.15) * pulse);
      this.chestFrostGlowMesh.rotation.y += safeDt * 3.8;
      this.chestGlowMat.opacity = Math.min(0.9, this.breathChargeLevel * 0.78);
    } else {
      this.chestGlowMat.opacity = 0;
    }

    // 4. Deadpan comedic props (strictly hidden unless active & alive)
    this.snoutStalactiteMesh.visible = !isDead && Boolean(cue.snoutStalactiteVisible);
    this.wingIcicleMesh.visible = !isDead && Boolean(cue.wingIcicleVisible);
  }

  /**
   * Cleanly disposes all geometries, materials, textures, and shader hook references owned by this rig.
   */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const geo of this.rigOwnedGeometries) {
      geo.dispose();
    }
    for (const geo of this.bundle.ownedGeometries) {
      geo.dispose();
    }
    for (const tex of this.rigOwnedTextures) {
      tex.dispose();
    }
    for (const tex of this.bundle.ownedTextures) {
      tex.dispose();
    }

    this.breathMat.dispose();
    this.wingDowndraftMat.dispose();
    this.chestGlowMat.dispose();
    this.propIceMat.dispose();

    for (const handle of this.bundle.hoarfrostHandles) {
      handle.material.onBeforeCompile = () => {};
      handle.material.dispose();
    }
    for (const mat of this.bundle.materials) {
      mat.dispose();
    }
  }
}
