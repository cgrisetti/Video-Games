import * as THREE from 'three';
import {
  RigAnimationMode,
  enhancePbrTextureQuality,
  normalizeBoneName,
} from './AssetManager';

export const BRINEMANTLE_TARGET_HEIGHT = 4.5;
export const BRINEMANTLE_NAMEPLATE_Y = 5.35;

/**
 * Exact 23 skeletal bone names exported in `client/public/models/bosses/brinemantle.glb`.
 */
export const BRINEMANTLE_BONE_NAMES = [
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
  'Cape',
] as const;

export type BrinemantleBoneName = (typeof BRINEMANTLE_BONE_NAMES)[number];

export interface BrinemantleBoneMap {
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
  cape: THREE.Bone | null;
}

export interface BrinemantleWetMossShaderHandle {
  material: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
  baseRoughness: number;
  uniforms: {
    uTime: { value: number };
    uWetness: { value: number };
    uKelpPulse: { value: number };
    uGiltSheen: { value: number };
    uSheenColor: { value: THREE.Color };
    uGiltColor: { value: THREE.Color };
  };
  dispose: () => void;
}

export interface BrinemantleInstanceBundle {
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  animations: THREE.AnimationClip[];
  materials: THREE.MeshStandardMaterial[];
  wetMossHandles: BrinemantleWetMossShaderHandle[];
  bones: BrinemantleBoneMap;
  allBones: THREE.Bone[];
  boneCount: number;
  animationMode: RigAnimationMode;
  isRigged: boolean;
  isProceduralFallback: boolean;
  normalizedHeight: number;
  boundingBox: THREE.Box3;
  dispose: () => void;
}

/**
 * Zero-allocation per-frame VFX cue passed from `BrinemantleAnimationController` into `BrinemantleRig`.
 */
export interface BrinemantleRigCue {
  crownDripBurst: number;
  sporeBurst: number;
  kelpPulseBoost: number;
  wetnessBoost: number;
  tidalAuraIntensity: number;
  handOrigin: 'left' | 'right' | 'both';
}

const DEFAULT_RIG_CUE: BrinemantleRigCue = {
  crownDripBurst: 0,
  sporeBurst: 0,
  kelpPulseBoost: 0,
  wetnessBoost: 0,
  tidalAuraIntensity: 0,
  handOrigin: 'both',
};

const SEAWATER_DRIP_COUNT = 34;
const SPORE_PARTICLE_COUNT = 26;

const WETNESS_RISE_RATE = 5.2;
const WETNESS_SETTLE_RATE = 2.0;
const KELP_RISE_RATE = 6.5;
const KELP_DECAY_RATE = 2.6;

/**
 * Resolves all 23 exact Emperor Brinemantle bones from a GLB or procedural hierarchy.
 */
export function resolveBrinemantleBones(root: THREE.Object3D): {
  bones: BrinemantleBoneMap;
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
        if (k.endsWith(c)) return bone;
      }
    }
    return null;
  };

  const bones: BrinemantleBoneMap = {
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
    cape: pick('cape'),
  };

  return { bones, allBones };
}

/**
 * Attaches custom `onBeforeCompile` wet-moss specular sheen & bioluminescent kelp-pulse
 * shader hook onto a cloned `MeshStandardMaterial`, with full `.dispose()` cleanup.
 */
export function attachBrinemantleWetMossHook(
  std: THREE.MeshStandardMaterial
): BrinemantleWetMossShaderHandle {
  std.envMapIntensity = 1.25;
  enhancePbrTextureQuality(std);

  const prevOnBeforeCompile = std.onBeforeCompile;
  const prevCustomProgramCacheKey = std.customProgramCacheKey;

  const uniforms = {
    uTime: { value: 0.0 },
    uWetness: { value: 0.68 },
    uKelpPulse: { value: 0.22 },
    uGiltSheen: { value: 0.35 },
    uSheenColor: { value: new THREE.Color(0x2dd4bf) },
    uGiltColor: { value: new THREE.Color(0xfacc15) },
  };

  std.customProgramCacheKey = () => 'brinemantle-wet-moss-kelp-v1';
  std.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWetness = uniforms.uWetness;
    shader.uniforms.uKelpPulse = uniforms.uKelpPulse;
    shader.uniforms.uGiltSheen = uniforms.uGiltSheen;
    shader.uniforms.uSheenColor = uniforms.uSheenColor;
    shader.uniforms.uGiltColor = uniforms.uGiltColor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBrineLocalPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vBrineLocalPos = position;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uWetness;
uniform float uKelpPulse;
uniform float uGiltSheen;
uniform vec3 uSheenColor;
uniform vec3 uGiltColor;
varying vec3 vBrineLocalPos;`
      )
      .replace(
        '#include <dithering_fragment>',
        `{
  vec3 bNorm = normalize(vNormal);
  vec3 bView = normalize(vViewPosition);
  float bNdotV = clamp(abs(dot(bNorm, bView)), 0.0, 1.0);
  float bFresnel = pow(1.0 - bNdotV, 2.35);

  // Slick wet-moss water-film specular sheen + animated downward seawater rivulets
  vec3 bLightDir = normalize(vec3(0.38, 0.86, 0.34));
  vec3 bHalf = normalize(bLightDir + bView);
  float bWetSpec = pow(max(dot(bNorm, bHalf), 0.0), 42.0) * (0.28 + uWetness * 0.48);
  float bRivulet = 0.5 + 0.5 * sin(vBrineLocalPos.y * 9.5 + uTime * 3.4 + sin(vBrineLocalPos.x * 7.0) * 1.4);
  float bFilm = clamp(bFresnel * (0.25 + uWetness * 0.52) * (0.72 + 0.28 * bRivulet), 0.0, 0.72);

  // Bioluminescent kelp-vein pulse creeping upward across moss and barnacle plates
  float bVeinWave = 0.5 + 0.5 * sin(vBrineLocalPos.y * 5.2 - uTime * 2.8 + vBrineLocalPos.x * 6.4 + vBrineLocalPos.z * 5.1);
  float bKelpGlow = pow(bVeinWave, 3.0) * uKelpPulse * (0.35 + 0.65 * bFresnel);

  // Faint drowned-gilt metallic edge sparkle
  float bGiltEdge = bFresnel * uGiltSheen * pow(0.5 + 0.5 * cos(vBrineLocalPos.y * 11.0 - uTime * 1.6), 4.0);

  gl_FragColor.rgb += uSheenColor * (bFilm * 0.34 + bKelpGlow * 0.62)
                    + vec3(0.72, 0.96, 0.94) * bWetSpec * 0.32
                    + uGiltColor * bGiltEdge * 0.24;
}
#include <dithering_fragment>`
      );
  };
  std.needsUpdate = true;

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    std.onBeforeCompile = prevOnBeforeCompile;
    std.customProgramCacheKey = prevCustomProgramCacheKey;
    std.needsUpdate = true;
  };

  return {
    material: std,
    baseColor: std.color.clone(),
    baseEmissive: std.emissive.clone(),
    baseEmissiveIntensity: std.emissiveIntensity,
    baseRoughness: std.roughness,
    uniforms,
    dispose,
  };
}

/**
 * Builds a deterministic 23-bone procedural Emperor Brinemantle skeleton + representative
 * skinned mesh matching `client/public/models/bosses/brinemantle.glb` (height 4.50, facing +Z).
 * Used cleanly in headless Node unit tests and if the GLB has not finished preloading.
 */
export function buildProceduralBrinemantleModel(): {
  modelRoot: THREE.Group;
  ownedGeometries: THREE.BufferGeometry[];
  ownedMaterials: THREE.Material[];
  ownedTextures: THREE.Texture[];
} {
  const modelRoot = new THREE.Group();
  modelRoot.name = 'ProceduralBrinemantleModel';

  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const ownedTextures: THREE.Texture[] = [];

  const mkBone = (
    name: BrinemantleBoneName,
    parent: THREE.Object3D,
    t: [number, number, number]
  ): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(t[0], t[1], t[2]);
    parent.add(b);
    return b;
  };

  // Exact 23-bone hierarchy & bind-pose translations matching brinemantle.glb
  const rootBone = mkBone('Root', modelRoot, [0, 0, 0]);
  const hips = mkBone('Hips', rootBone, [0, 1.89, 0.09]);
  const spine = mkBone('Spine', hips, [0, 0.36, 0]);
  const spine1 = mkBone('Spine1', spine, [0, 0.315, 0]);
  const spine2 = mkBone('Spine2', spine1, [0, 0.36, 0]);
  const neck = mkBone('Neck', spine2, [0, 0.36, 0]);
  const head = mkBone('Head', neck, [0, 0.27, 0.045]);
  mkBone('Jaw', head, [0, -0.18, 0.225]);

  const lShoulder = mkBone('LeftShoulder', spine2, [0.45, 0.09, 0]);
  const lArm = mkBone('LeftArm', lShoulder, [0.315, -0.135, 0.045]);
  const lForeArm = mkBone('LeftForeArm', lArm, [0.225, -0.36, 0.09]);
  mkBone('LeftHand', lForeArm, [0.18, -0.36, 0.18]);

  const rShoulder = mkBone('RightShoulder', spine2, [-0.45, 0.09, 0]);
  const rArm = mkBone('RightArm', rShoulder, [-0.315, -0.135, 0.045]);
  const rForeArm = mkBone('RightForeArm', rArm, [-0.225, -0.36, 0.09]);
  mkBone('RightHand', rForeArm, [-0.18, -0.36, 0.18]);

  const lUpLeg = mkBone('LeftUpLeg', hips, [0.45, -0.18, 0]);
  const lLeg = mkBone('LeftLeg', lUpLeg, [0.045, -0.765, -0.045]);
  mkBone('LeftFoot', lLeg, [0, -0.72, 0.09]);

  const rUpLeg = mkBone('RightUpLeg', hips, [-0.45, -0.18, 0]);
  const rLeg = mkBone('RightLeg', rUpLeg, [-0.045, -0.765, -0.045]);
  mkBone('RightFoot', rLeg, [0, -0.72, 0.09]);

  mkBone('Cape', spine1, [0, -0.09, -0.405]);

  // Representative PBR material + mesh grounded at y = 0, height = 4.50
  const baseMap = new THREE.DataTexture(new Uint8Array([24, 94, 86, 255]), 1, 1);
  baseMap.needsUpdate = true;
  const normalMap = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  normalMap.needsUpdate = true;
  const roughMap = new THREE.DataTexture(new Uint8Array([90, 140, 180, 255]), 1, 1);
  roughMap.needsUpdate = true;
  ownedTextures.push(baseMap, normalMap, roughMap);

  const mat = new THREE.MeshStandardMaterial({
    name: 'BrinemantleProceduralMossMaterial',
    color: 0x134e4a,
    map: baseMap,
    normalMap,
    roughnessMap: roughMap,
    metalnessMap: roughMap,
    roughness: 0.42,
    metalness: 0.25,
  });
  ownedMaterials.push(mat);

  const bodyGeo = new THREE.BoxGeometry(2.58, BRINEMANTLE_TARGET_HEIGHT, 1.28);
  bodyGeo.translate(0, BRINEMANTLE_TARGET_HEIGHT * 0.5, 0);
  const vertCount = bodyGeo.attributes.position.count;
  const skinIndices = new Uint16Array(vertCount * 4);
  const skinWeights = new Float32Array(vertCount * 4);
  for (let i = 0; i < vertCount; i++) {
    skinIndices[i * 4] = 0;
    skinWeights[i * 4] = 1.0;
  }
  bodyGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  bodyGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  ownedGeometries.push(bodyGeo);

  const allBones: THREE.Bone[] = [];
  modelRoot.traverse((o) => {
    if ((o as THREE.Bone).isBone) allBones.push(o as THREE.Bone);
  });

  const mesh = new THREE.SkinnedMesh(bodyGeo, mat);
  mesh.name = 'BrinemantleProceduralMesh';
  const skeleton = new THREE.Skeleton(allBones);
  mesh.add(rootBone);
  modelRoot.updateMatrixWorld(true);
  mesh.bind(skeleton);
  modelRoot.add(mesh);

  return {
    modelRoot,
    ownedGeometries,
    ownedMaterials,
    ownedTextures,
  };
}

/**
 * Inspects animation clips (if present) to determine whether Brinemantle runs in
 * `clip-based` mode or `procedural-rig` mode.
 */
export function detectBrinemantleAnimationMode(
  clips: THREE.AnimationClip[]
): RigAnimationMode {
  if (!clips || clips.length === 0) return 'procedural-rig';
  const names = clips.map((c) => (c.name || '').toLowerCase());
  const hasCore = (patterns: string[]) =>
    names.some((n) => !n.includes('fidget') && patterns.some((p) => n.includes(p)));
  const hasIdle = hasCore(['idle', 'stand']);
  const hasWalk = hasCore(['walk', 'lumber']);
  const hasCleave = hasCore(['cleave', 'scepter', 'attack']);
  return hasIdle && hasWalk && hasCleave ? 'clip-based' : 'procedural-rig';
}

/**
 * Wraps a loaded `brinemantle.glb` `THREE.Object3D` (or builds the headless 23-bone
 * procedural skeleton when `model` is omitted/null) with wet-moss `onBeforeCompile`
 * shader hooks and resolved bone maps.
 */
export function createBrinemantleBundle(
  model?: THREE.Object3D | null,
  animations: THREE.AnimationClip[] = []
): BrinemantleInstanceBundle {
  const root = new THREE.Group();
  root.name = 'BrinemantleRoot';

  let modelRoot: THREE.Object3D;
  let isProceduralFallback = false;
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedFallbackMaterials: THREE.Material[] = [];
  const ownedTextures: THREE.Texture[] = [];

  if (model) {
    modelRoot = model;
  } else {
    isProceduralFallback = true;
    const proc = buildProceduralBrinemantleModel();
    modelRoot = proc.modelRoot;
    ownedGeometries.push(...proc.ownedGeometries);
    ownedFallbackMaterials.push(...proc.ownedMaterials);
    ownedTextures.push(...proc.ownedTextures);
  }
  root.add(modelRoot);

  const materials: THREE.MeshStandardMaterial[] = [];
  const wetMossHandles: BrinemantleWetMossShaderHandle[] = [];
  const clonedMaterials: THREE.Material[] = [];

  modelRoot.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats: THREE.Material[] = [];

      for (const m of mats) {
        if (!m) continue;
        const cloned = m.clone();
        clonedMaterials.push(cloned);
        if ((cloned as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const std = cloned as THREE.MeshStandardMaterial;
          const handle = attachBrinemantleWetMossHook(std);
          materials.push(std);
          wetMossHandles.push(handle);
        }
        nextMats.push(cloned);
      }
      if (nextMats.length > 0) {
        mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
      }
    }
  });

  root.updateMatrixWorld(true);
  const boundingBox = new THREE.Box3().setFromObject(modelRoot);
  const size = new THREE.Vector3();
  boundingBox.getSize(size);

  const { bones, allBones } = resolveBrinemantleBones(modelRoot);

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const h of wetMossHandles) h.dispose();
    for (const m of clonedMaterials) m.dispose();
    for (const m of ownedFallbackMaterials) m.dispose();
    for (const g of ownedGeometries) g.dispose();
    for (const t of ownedTextures) t.dispose();
  };

  return {
    root,
    modelRoot,
    animations,
    materials,
    wetMossHandles,
    bones,
    allBones,
    boneCount: allBones.length,
    animationMode: detectBrinemantleAnimationMode(animations),
    isRigged: allBones.length > 0,
    isProceduralFallback,
    normalizedHeight: size.y,
    boundingBox,
    dispose,
  };
}

function createDropletTexture(ownedTextures: THREE.Texture[]): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(204, 251, 241, 1.0)');
  grad.addColorStop(0.38, 'rgba(45, 212, 191, 0.85)');
  grad.addColorStop(0.78, 'rgba(15, 118, 110, 0.35)');
  grad.addColorStop(1, 'rgba(15, 118, 110, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  ownedTextures.push(tex);
  return tex;
}

function createSporeTexture(ownedTextures: THREE.Texture[]): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(254, 249, 195, 0.95)');
  grad.addColorStop(0.35, 'rgba(94, 234, 212, 0.82)');
  grad.addColorStop(0.72, 'rgba(20, 184, 166, 0.3)');
  grad.addColorStop(1, 'rgba(13, 148, 136, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  ownedTextures.push(tex);
  return tex;
}

/**
 * Owns Emperor Brinemantle the Sodden's 23-bone skeletal sockets, wet-moss / bioluminescent
 * kelp-pulse shader interpolation, and zero-allocation seawater drip & spore emitters:
 * - `crownAnchor`: top/rim of his mossy imperial crown (crown drain cascade & nameplate alignment)
 * - `rightHandSocket`: scepter-hand weapon & cast origin (`RightHand`)
 * - `leftHandSocket`: off-hand abyssal cast origin (`LeftHand`)
 * - `torsoAnchor`: moss-draped torso center (`Spine2` -> `Spine1` -> `Spine`)
 * - `capeAnchor`: heavy waterlogged cape (`Cape`)
 */
export class BrinemantleRig {
  public readonly bundle: BrinemantleInstanceBundle;
  public readonly crownAnchor: THREE.Object3D;
  public readonly rightHandSocket: THREE.Group;
  public readonly leftHandSocket: THREE.Group;
  public readonly torsoAnchor: THREE.Object3D;
  public readonly capeAnchor: THREE.Object3D;
  public readonly leftPalmAnchor: THREE.Object3D;
  public readonly rightPalmAnchor: THREE.Object3D;

  public readonly seawaterDripPoints: THREE.Points;
  public readonly sporeCloudPoints: THREE.Points;
  public readonly leftHandGlow: THREE.Mesh;
  public readonly rightHandGlow: THREE.Mesh;
  public readonly crownDripRing: THREE.Mesh;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private readonly dripPositions: Float32Array;
  private readonly dripPosAttr: THREE.BufferAttribute;
  private readonly dripPhases: Float32Array;
  private readonly dripAngles: Float32Array;
  private readonly dripMat: THREE.PointsMaterial;

  private readonly sporePositions: Float32Array;
  private readonly sporePosAttr: THREE.BufferAttribute;
  private readonly sporePhases: Float32Array;
  private readonly sporeRadii: Float32Array;
  private readonly sporeMat: THREE.PointsMaterial;

  private readonly leftHandGlowMat: THREE.MeshBasicMaterial;
  private readonly rightHandGlowMat: THREE.MeshBasicMaterial;
  private readonly crownDripRingMat: THREE.MeshBasicMaterial;

  // Pre-allocated scratch math objects (strictly zero per-frame allocations)
  private readonly _tmpCrownWorld = new THREE.Vector3();
  private readonly _tmpCrownLocal = new THREE.Vector3();
  private readonly _tmpTorsoWorld = new THREE.Vector3();
  private readonly _tmpTorsoLocal = new THREE.Vector3();
  private readonly _tmpCapeWorld = new THREE.Vector3();
  private readonly _tmpCapeLocal = new THREE.Vector3();
  private readonly _tmpColor = new THREE.Color();
  private readonly _kelpEmissiveColor = new THREE.Color(0x2dd4bf);

  private wetnessLevel = 0.68;
  private kelpPulseLevel = 0.22;
  private elapsed = 0;
  private disposed = false;

  constructor(source?: BrinemantleInstanceBundle | THREE.Object3D | null) {
    if (source && 'isRigged' in source && 'wetMossHandles' in source) {
      this.bundle = source;
    } else {
      this.bundle = createBrinemantleBundle(source ?? null);
    }

    const { bones } = this.bundle;
    if (!bones.hips || !bones.head || (!bones.leftHand && !bones.rightHand)) {
      throw new Error(
        '[BrinemantleRig] Missing required skeleton bones (Hips, Head, LeftHand/RightHand). Refusing root-mesh socket workaround.'
      );
    }

    // 1. Crown anchor (`Head` + crown height offset so worldY sits at ~4.48 near crown top)
    this.crownAnchor = new THREE.Object3D();
    this.crownAnchor.name = 'BrinemantleCrownAnchor';
    this.crownAnchor.position.set(0, 0.92, 0.02);
    bones.head.add(this.crownAnchor);

    // 2. Right & Left hand sockets
    this.rightHandSocket = new THREE.Group();
    this.rightHandSocket.name = 'BrinemantleRightHandSocket';
    this.rightPalmAnchor = new THREE.Object3D();
    this.rightPalmAnchor.name = 'BrinemantleRightPalmAnchor';
    this.rightPalmAnchor.position.set(-0.04, -0.14, 0.16);
    this.rightHandSocket.add(this.rightPalmAnchor);
    if (bones.rightHand) {
      bones.rightHand.add(this.rightHandSocket);
    } else {
      this.rightHandSocket.position.set(-1.17, 2.07, 0.36);
      this.bundle.modelRoot.add(this.rightHandSocket);
    }

    this.leftHandSocket = new THREE.Group();
    this.leftHandSocket.name = 'BrinemantleLeftHandSocket';
    this.leftPalmAnchor = new THREE.Object3D();
    this.leftPalmAnchor.name = 'BrinemantleLeftPalmAnchor';
    this.leftPalmAnchor.position.set(0.04, -0.14, 0.16);
    this.leftHandSocket.add(this.leftPalmAnchor);
    if (bones.leftHand) {
      bones.leftHand.add(this.leftHandSocket);
    } else {
      this.leftHandSocket.position.set(1.17, 2.07, 0.36);
      this.bundle.modelRoot.add(this.leftHandSocket);
    }

    // 3. Torso anchor (`Spine2` -> `Spine1` -> `Spine`)
    this.torsoAnchor = new THREE.Object3D();
    this.torsoAnchor.name = 'BrinemantleTorsoAnchor';
    const torsoBone = bones.spine2 ?? bones.spine1 ?? bones.spine;
    if (torsoBone) {
      this.torsoAnchor.position.set(0, 0.08, 0.04);
      torsoBone.add(this.torsoAnchor);
    } else {
      this.torsoAnchor.position.set(0, BRINEMANTLE_TARGET_HEIGHT * 0.65, 0);
      this.bundle.modelRoot.add(this.torsoAnchor);
    }

    // 4. Waterlogged Cape anchor (`Cape` -> `Spine1`)
    this.capeAnchor = new THREE.Object3D();
    this.capeAnchor.name = 'BrinemantleCapeAnchor';
    if (bones.cape) {
      this.capeAnchor.position.set(0, -0.55, -0.15);
      bones.cape.add(this.capeAnchor);
    } else {
      this.capeAnchor.position.set(0, -0.45, -0.45);
      this.torsoAnchor.add(this.capeAnchor);
    }

    // 5. Hand bioluminescent kelp glints + crown drip halo
    const handGlowGeo = new THREE.OctahedronGeometry(0.14, 0);
    this.ownedGeometries.push(handGlowGeo);
    this.leftHandGlowMat = new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.25,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.rightHandGlowMat = new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.25,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ownedMaterials.push(this.leftHandGlowMat, this.rightHandGlowMat);

    this.leftHandGlow = new THREE.Mesh(handGlowGeo, this.leftHandGlowMat);
    this.leftHandGlow.name = 'BrinemantleLeftHandKelpGlow';
    this.rightHandGlow = new THREE.Mesh(handGlowGeo, this.rightHandGlowMat);
    this.rightHandGlow.name = 'BrinemantleRightHandKelpGlow';
    this.leftPalmAnchor.add(this.leftHandGlow);
    this.rightPalmAnchor.add(this.rightHandGlow);

    const crownRingGeo = new THREE.RingGeometry(0.18, 0.28, 12);
    this.ownedGeometries.push(crownRingGeo);
    this.crownDripRingMat = new THREE.MeshBasicMaterial({
      color: 0x5eead4,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ownedMaterials.push(this.crownDripRingMat);
    this.crownDripRing = new THREE.Mesh(crownRingGeo, this.crownDripRingMat);
    this.crownDripRing.name = 'BrinemantleCrownDripHalo';
    this.crownDripRing.rotation.x = -Math.PI / 2;
    this.crownDripRing.visible = false;
    this.crownAnchor.add(this.crownDripRing);

    // 6. Dripping seawater particle emitter (crown drain + soaked cloak & shoulders)
    this.dripPositions = new Float32Array(SEAWATER_DRIP_COUNT * 3);
    this.dripPhases = new Float32Array(SEAWATER_DRIP_COUNT);
    this.dripAngles = new Float32Array(SEAWATER_DRIP_COUNT);
    for (let i = 0; i < SEAWATER_DRIP_COUNT; i++) {
      this.dripPhases[i] = i / SEAWATER_DRIP_COUNT;
      this.dripAngles[i] = i * 2.39996;
    }
    this.dripPosAttr = new THREE.BufferAttribute(this.dripPositions, 3);
    this.dripPosAttr.setUsage(THREE.DynamicDrawUsage);
    const dripGeo = new THREE.BufferGeometry();
    dripGeo.setAttribute('position', this.dripPosAttr);
    this.ownedGeometries.push(dripGeo);

    const dripTex = createDropletTexture(this.ownedTextures);
    this.dripMat = new THREE.PointsMaterial({
      color: 0x99f6e4,
      map: dripTex,
      size: dripTex ? 0.3 : 0.12,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ownedMaterials.push(this.dripMat);

    this.seawaterDripPoints = new THREE.Points(dripGeo, this.dripMat);
    this.seawaterDripPoints.name = 'BrinemantleSeawaterDripEmitter';
    this.seawaterDripPoints.frustumCulled = false;
    this.bundle.root.add(this.seawaterDripPoints);

    // 7. Bioluminescent moss-spore cloud emitter around torso & cloak
    this.sporePositions = new Float32Array(SPORE_PARTICLE_COUNT * 3);
    this.sporePhases = new Float32Array(SPORE_PARTICLE_COUNT);
    this.sporeRadii = new Float32Array(SPORE_PARTICLE_COUNT);
    for (let i = 0; i < SPORE_PARTICLE_COUNT; i++) {
      this.sporePhases[i] = i / SPORE_PARTICLE_COUNT;
      this.sporeRadii[i] = 0.65 + (i % 5) * 0.22;
    }
    this.sporePosAttr = new THREE.BufferAttribute(this.sporePositions, 3);
    this.sporePosAttr.setUsage(THREE.DynamicDrawUsage);
    const sporeGeo = new THREE.BufferGeometry();
    sporeGeo.setAttribute('position', this.sporePosAttr);
    this.ownedGeometries.push(sporeGeo);

    const sporeTex = createSporeTexture(this.ownedTextures);
    this.sporeMat = new THREE.PointsMaterial({
      color: 0x5eead4,
      map: sporeTex,
      size: sporeTex ? 0.36 : 0.14,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ownedMaterials.push(this.sporeMat);

    this.sporeCloudPoints = new THREE.Points(sporeGeo, this.sporeMat);
    this.sporeCloudPoints.name = 'BrinemantleKelpSporeEmitter';
    this.sporeCloudPoints.visible = false;
    this.sporeCloudPoints.frustumCulled = false;
    this.bundle.root.add(this.sporeCloudPoints);

    this.bundle.root.updateMatrixWorld(true);
    this.updateEffects(0.016, 0, false);
  }

  public getWetnessLevel(): number {
    return this.wetnessLevel;
  }

  public getKelpPulseLevel(): number {
    return this.kelpPulseLevel;
  }

  public setWetMossImmediate(wetness: number, kelpPulse: number): void {
    this.wetnessLevel = Math.max(0, Math.min(1, wetness));
    this.kelpPulseLevel = Math.max(0, Math.min(1, kelpPulse));
    this.applyWetMossMaterials(this.wetnessLevel, this.kelpPulseLevel);
  }

  public getCrownWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.crownAnchor.getWorldPosition(out);
    return out;
  }

  public getHandWorldPosition(side: 'left' | 'right', out: THREE.Vector3): THREE.Vector3 {
    const anchor = side === 'left' ? this.leftPalmAnchor : this.rightPalmAnchor;
    anchor.getWorldPosition(out);
    return out;
  }

  public getTorsoWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.torsoAnchor.getWorldPosition(out);
    return out;
  }

  private applyWetMossMaterials(wetness: number, kelpPulse: number): void {
    const handles = this.bundle.wetMossHandles;
    for (let i = 0; i < handles.length; i++) {
      const h = handles[i];
      h.uniforms.uTime.value = this.elapsed;
      h.uniforms.uWetness.value = wetness;
      h.uniforms.uKelpPulse.value = kelpPulse;

      // Subtle glossy wet-moss roughness modulation & bioluminescent emissive lift
      h.material.roughness = Math.max(0.18, h.baseRoughness - wetness * 0.16);
      this._tmpColor.copy(h.baseEmissive).lerp(this._kelpEmissiveColor, kelpPulse * 0.72);
      h.material.emissive.copy(this._tmpColor);
      h.material.emissiveIntensity = h.baseEmissiveIntensity + kelpPulse * 0.45;
    }
  }

  /**
   * Updates wet-moss shader uniforms, seawater drips (including Soggy Crown Drain cascade),
   * spore cloud puffs, and bioluminescent hand glints with zero per-frame heap allocations.
   */
  public updateEffects(
    dt: number,
    castIntensity: number,
    isDead: boolean,
    cue: BrinemantleRigCue = DEFAULT_RIG_CUE
  ): void {
    if (this.disposed) return;

    const safeDt = Math.min(0.08, Math.max(0, dt));
    this.elapsed += safeDt;

    const clampedCast = isDead ? 0 : Math.max(0, Math.min(1, castIntensity));
    const crownDripBurst = isDead ? 0 : Math.max(0, Math.min(1, cue.crownDripBurst));
    const sporeBurst = isDead ? 0 : Math.max(0, Math.min(1, cue.sporeBurst));
    const kelpPulseBoost = isDead ? 0 : Math.max(0, Math.min(1, cue.kelpPulseBoost));
    const wetnessBoost = isDead ? 0 : Math.max(0, Math.min(1, cue.wetnessBoost));
    const tidalAura = isDead ? 0 : Math.max(0, Math.min(1, cue.tidalAuraIntensity));

    // 1. Interpolate wet-moss sheen & bioluminescent kelp-pulse uniforms
    const targetWetness = isDead ? 0.25 : Math.min(1.0, 0.68 + wetnessBoost * 0.25 + crownDripBurst * 0.28 + clampedCast * 0.18);
    const wetRate = targetWetness > this.wetnessLevel ? WETNESS_RISE_RATE : WETNESS_SETTLE_RATE;
    const wetDelta = targetWetness - this.wetnessLevel;
    this.wetnessLevel = Math.max(
      0,
      Math.min(1, this.wetnessLevel + Math.sign(wetDelta) * Math.min(Math.abs(wetDelta), wetRate * safeDt))
    );

    const idlePulse = 0.22 + 0.08 * Math.sin(this.elapsed * 2.1);
    const targetKelp = isDead
      ? 0.0
      : Math.min(1.0, Math.max(idlePulse, clampedCast * 0.85, kelpPulseBoost, tidalAura * 0.9));
    const kelpRate = targetKelp > this.kelpPulseLevel ? KELP_RISE_RATE : KELP_DECAY_RATE;
    const kelpDelta = targetKelp - this.kelpPulseLevel;
    this.kelpPulseLevel = Math.max(
      0,
      Math.min(1, this.kelpPulseLevel + Math.sign(kelpDelta) * Math.min(Math.abs(kelpDelta), kelpRate * safeDt))
    );

    this.applyWetMossMaterials(this.wetnessLevel, this.kelpPulseLevel);

    // Resolve bone anchors in bundle.root local space
    this.crownAnchor.getWorldPosition(this._tmpCrownWorld);
    this._tmpCrownLocal.copy(this._tmpCrownWorld);
    this.bundle.root.worldToLocal(this._tmpCrownLocal);

    this.torsoAnchor.getWorldPosition(this._tmpTorsoWorld);
    this._tmpTorsoLocal.copy(this._tmpTorsoWorld);
    this.bundle.root.worldToLocal(this._tmpTorsoLocal);

    this.capeAnchor.getWorldPosition(this._tmpCapeWorld);
    this._tmpCapeLocal.copy(this._tmpCapeWorld);
    this.bundle.root.worldToLocal(this._tmpCapeLocal);

    // 2. Dripping seawater emitter (steady ambient drips + dense crown cascade on Soggy Crown Drain)
    const showDrips = !isDead;
    this.seawaterDripPoints.visible = showDrips;
    if (showDrips) {
      const fallSpeed = 0.65 + crownDripBurst * 0.95 + tidalAura * 0.45;
      for (let i = 0; i < SEAWATER_DRIP_COUNT; i++) {
        const cycle = (this.dripPhases[i] + this.elapsed * (fallSpeed + (i % 4) * 0.09)) % 1;
        const idx = i * 3;
        // First half pour directly from crownAnchor when crownDripBurst is active; others drip from cape/shoulders
        const fromCrown = crownDripBurst > 0.08 && i < Math.floor(SEAWATER_DRIP_COUNT * 0.65);
        if (fromCrown) {
          const a = this.dripAngles[i] * 0.25;
          const spillX = 0.36 + Math.cos(a) * 0.14;
          const spillZ = 0.12 + Math.sin(a) * 0.14;
          this.dripPositions[idx] = this._tmpCrownLocal.x + spillX + cycle * 0.24;
          this.dripPositions[idx + 1] = this._tmpCrownLocal.y - 0.08 - cycle * cycle * 3.1;
          this.dripPositions[idx + 2] = this._tmpCrownLocal.z + spillZ;
        } else if (i % 2 === 0) {
          const a = this.dripAngles[i];
          const r = 0.45 + (i % 3) * 0.25;
          this.dripPositions[idx] = this._tmpCapeLocal.x + Math.cos(a) * r;
          this.dripPositions[idx + 1] = this._tmpCapeLocal.y + 0.35 - cycle * cycle * 2.15;
          this.dripPositions[idx + 2] = this._tmpCapeLocal.z + Math.sin(a) * r * 0.6;
        } else {
          const a = this.dripAngles[i];
          const r = 0.55 + (i % 4) * 0.22;
          this.dripPositions[idx] = this._tmpTorsoLocal.x + Math.cos(a) * r;
          this.dripPositions[idx + 1] = this._tmpTorsoLocal.y + 0.25 - cycle * cycle * 2.4;
          this.dripPositions[idx + 2] = this._tmpTorsoLocal.z + Math.sin(a) * r;
        }
      }
      this.dripPosAttr.needsUpdate = true;
      this.dripMat.opacity = Math.min(0.95, 0.36 + crownDripBurst * 0.55 + tidalAura * 0.32);
      this.dripMat.size = (this.dripMat.map ? 0.28 : 0.12) + crownDripBurst * 0.14;
    } else {
      this.dripMat.opacity = 0;
    }

    // 3. Bioluminescent kelp-spore & briny mist cloud (barnacle flick, damp decree sag, tidal/undertow casts)
    const sporeDrive = Math.max(sporeBurst, tidalAura * 0.85, clampedCast * 0.55);
    this.sporeCloudPoints.visible = !isDead && sporeDrive > 0.02;
    if (this.sporeCloudPoints.visible) {
      const swirlRate = 0.85 + sporeDrive * 1.45;
      for (let i = 0; i < SPORE_PARTICLE_COUNT; i++) {
        const cycle = (this.sporePhases[i] + this.elapsed * (0.48 + (i % 3) * 0.14)) % 1;
        const angle = i * 2.39996 + this.elapsed * swirlRate;
        const radial = this.sporeRadii[i] * (0.75 + cycle * 0.85) * (0.8 + sporeDrive * 0.45);
        const idx = i * 3;
        this.sporePositions[idx] = this._tmpTorsoLocal.x + Math.cos(angle) * radial;
        this.sporePositions[idx + 1] = this._tmpTorsoLocal.y - 0.6 + cycle * 1.85 + Math.sin(angle * 2.0) * 0.12;
        this.sporePositions[idx + 2] = this._tmpTorsoLocal.z + Math.sin(angle) * radial;
      }
      this.sporePosAttr.needsUpdate = true;
      this.sporeMat.opacity = Math.min(0.92, sporeDrive * 0.85);
      this.sporeMat.size = (this.sporeMat.map ? 0.34 : 0.14) + sporeDrive * 0.18;
    } else {
      this.sporeMat.opacity = 0;
    }

    // 4. Hand kelp-bioluminescent glints & crown drip ring
    const leftWeight = cue.handOrigin === 'right' ? clampedCast * 0.25 : Math.max(clampedCast, kelpPulseBoost);
    const rightWeight = cue.handOrigin === 'left' ? clampedCast * 0.25 : Math.max(clampedCast, kelpPulseBoost);
    const pulseL = 0.88 + Math.sin(this.elapsed * 12.0) * 0.16;
    const pulseR = 0.88 + Math.cos(this.elapsed * 12.0) * 0.16;

    this.leftHandGlow.visible = !isDead && (leftWeight > 0.08 || this.kelpPulseLevel > 0.18);
    this.rightHandGlow.visible = !isDead && (rightWeight > 0.08 || this.kelpPulseLevel > 0.18);
    this.leftHandGlow.scale.setScalar((0.45 + leftWeight * 1.25) * pulseL);
    this.rightHandGlow.scale.setScalar((0.45 + rightWeight * 1.25) * pulseR);
    this.leftHandGlow.rotation.y += safeDt * 3.6;
    this.rightHandGlow.rotation.y -= safeDt * 3.6;
    this.leftHandGlowMat.opacity = Math.min(0.92, 0.18 + leftWeight * 0.72);
    this.rightHandGlowMat.opacity = Math.min(0.92, 0.18 + rightWeight * 0.72);

    this.crownDripRing.visible = !isDead && crownDripBurst > 0.06;
    if (this.crownDripRing.visible) {
      this.crownDripRing.scale.setScalar(0.8 + crownDripBurst * 0.85);
      this.crownDripRing.rotation.z += safeDt * 2.5;
      this.crownDripRingMat.opacity = Math.min(0.75, crownDripBurst * 0.72);
    } else {
      this.crownDripRingMat.opacity = 0;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
    this.ownedTextures.length = 0;
    this.bundle.dispose();
  }
}
