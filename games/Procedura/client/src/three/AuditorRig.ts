import * as THREE from 'three';
import { enhancePbrTextureQuality, normalizeBoneName } from './AssetManager';

export const AUDITOR_MODEL_URL = '/models/barnaby/auditor.glb';
export const AUDITOR_TARGET_HEIGHT = 3.20;
export const AUDITOR_NAMEPLATE_Y = 3.95;

/**
 * Exact 24 exported bones in `client/public/models/barnaby/auditor.glb`
 * (height 3.2000, grounded min.y = 0, facing +Z).
 */
export const AUDITOR_BONE_NAMES = [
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
  'TopHat',
  'Cape',
] as const;

export type AuditorBoneName = (typeof AUDITOR_BONE_NAMES)[number];
export type AuditorBoneMap = Record<AuditorBoneName, THREE.Bone | null>;

/**
 * Zero-allocation per-frame VFX cue passed from `AuditorAnimationController` into `AuditorRig`
 * to synchronize red-ink stamp bursts, gavel impacts, swirling parchment-ledger particles,
 * monocle glints, top-hat steam vents, and the Pocket-Watch Sigh prop.
 */
export interface AuditorRigCue {
  stampBurst: number;
  gavelImpact: number;
  parchmentSwirl: number;
  monocleGlint: number;
  topHatSteam: number;
  spectralIntensity: number;
  showPocketWatch: boolean;
  ledgerFlipPhase: number;
}

const DEFAULT_AUDITOR_RIG_CUE: AuditorRigCue = {
  stampBurst: 0,
  gavelImpact: 0,
  parchmentSwirl: 0.22,
  monocleGlint: 0,
  topHatSteam: 0,
  spectralIntensity: 0.45,
  showPocketWatch: false,
  ledgerFlipPhase: 0,
};

export interface AuditorSpectralShaderHandle {
  material: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
  uniforms: {
    uSpectralSheen: { value: number };
    uAuditTime: { value: number };
    uStampPulse: { value: number };
  };
}

const PARCHMENT_PARTICLE_COUNT = 36;
const RED_INK_STAMP_COUNT = 6;
const STEAM_PUFF_COUNT = 10;

let cachedParchmentTex: THREE.Texture | null = null;
let cachedRedStampTex: THREE.Texture | null = null;
let cachedSteamTex: THREE.Texture | null = null;

function createCanvasRadialTexture(stops: Array<[number, string]>): THREE.Texture | null {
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

function getParchmentMoteTexture(): THREE.Texture | null {
  if (!cachedParchmentTex) {
    cachedParchmentTex = createCanvasRadialTexture([
      [0, 'rgba(254, 243, 199, 1.0)'],
      [0.45, 'rgba(245, 208, 138, 0.78)'],
      [0.85, 'rgba(16, 185, 129, 0.25)'],
      [1, 'rgba(16, 185, 129, 0)'],
    ]);
  }
  return cachedParchmentTex;
}

function getSteamTexture(): THREE.Texture | null {
  if (!cachedSteamTex) {
    cachedSteamTex = createCanvasRadialTexture([
      [0, 'rgba(236, 253, 245, 0.75)'],
      [0.5, 'rgba(209, 250, 229, 0.35)'],
      [1, 'rgba(167, 243, 208, 0)'],
    ]);
  }
  return cachedSteamTex;
}

function getRedInkStampTexture(): THREE.Texture | null {
  if (cachedRedStampTex) return cachedRedStampTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, 256, 128);
  ctx.fillStyle = 'rgba(127, 29, 29, 0.22)';
  ctx.fillRect(10, 14, 236, 100);
  ctx.strokeStyle = 'rgba(239, 68, 68, 0.95)';
  ctx.lineWidth = 7;
  ctx.strokeRect(10, 14, 236, 100);
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 22, 220, 84);

  ctx.font = 'bold 42px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(248, 113, 113, 0.96)';
  ctx.fillText('AUDITED', 128, 65);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedRedStampTex = tex;
  return tex;
}

/**
 * Attaches unified anisotropic/trilinear PBR filtering and a custom `onBeforeCompile`
 * brass-and-sepia spectral sheen shader hook onto an Auditor `MeshStandardMaterial`.
 * Safe in headless Node tests (does not require WebGL).
 */
export function attachAuditorSpectralSheenHook(
  std: THREE.MeshStandardMaterial
): AuditorSpectralShaderHandle {
  std.envMapIntensity = 1.2;
  enhancePbrTextureQuality(std);

  const uniforms = {
    uSpectralSheen: { value: 0.45 },
    uAuditTime: { value: 0.0 },
    uStampPulse: { value: 0.0 },
  };

  std.customProgramCacheKey = () => 'auditor-brass-sepia-spectral-v1';
  std.onBeforeCompile = (shader) => {
    shader.uniforms.uSpectralSheen = uniforms.uSpectralSheen;
    shader.uniforms.uAuditTime = uniforms.uAuditTime;
    shader.uniforms.uStampPulse = uniforms.uStampPulse;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vAuditorLocalPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vAuditorLocalPos = position;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uSpectralSheen;
uniform float uAuditTime;
uniform float uStampPulse;
varying vec3 vAuditorLocalPos;`
      )
      .replace(
        '#include <dithering_fragment>',
        `if (uSpectralSheen > 0.001 || uStampPulse > 0.001) {
  vec3 aNorm = normalize(vNormal);
  vec3 aView = normalize(vViewPosition);
  float aFresnel = pow(1.0 - clamp(abs(dot(aNorm, aView)), 0.0, 1.0), 2.25);
  float aFiligree = 0.78 + 0.22 * sin(vAuditorLocalPos.y * 14.0 - uAuditTime * 3.4 + vAuditorLocalPos.x * 8.0);
  float aSepiaBand = smoothstep(0.15, 2.75, vAuditorLocalPos.y);
  vec3 aBrassCol = vec3(0.92, 0.72, 0.30);
  vec3 aSepiaEctoplasm = vec3(0.24, 0.78, 0.58);
  vec3 aRedInk = vec3(0.95, 0.26, 0.22);
  vec3 aSheenCol = mix(aSepiaEctoplasm, aBrassCol, 0.45 + 0.35 * aSepiaBand);
  aSheenCol = mix(aSheenCol, aRedInk, clamp(uStampPulse * 0.75, 0.0, 0.75));
  float aMask = clamp((aFresnel * 0.85 + 0.12) * max(uSpectralSheen, uStampPulse) * aFiligree, 0.0, 0.72);
  float aLuma = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
  float aGuard = 1.0 - smoothstep(0.72, 0.98, aLuma) * 0.52;
  gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.78 + aSheenCol * 0.44, aMask * aGuard);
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

function createEmptyBoneMap(): AuditorBoneMap {
  return {
    Root: null,
    Hips: null,
    Spine: null,
    Spine1: null,
    Spine2: null,
    Neck: null,
    Head: null,
    Jaw: null,
    LeftShoulder: null,
    LeftArm: null,
    LeftForeArm: null,
    LeftHand: null,
    RightShoulder: null,
    RightArm: null,
    RightForeArm: null,
    RightHand: null,
    LeftUpLeg: null,
    LeftLeg: null,
    LeftFoot: null,
    RightUpLeg: null,
    RightLeg: null,
    RightFoot: null,
    TopHat: null,
    Cape: null,
  };
}

/**
 * Resolves the exact 24 exported Auditor bones from a GLB `Object3D` or procedural skeleton.
 */
export function resolveAuditorBones(root: THREE.Object3D): {
  bones: AuditorBoneMap;
  allBones: THREE.Bone[];
  boundCount: number;
} {
  const bones = createEmptyBoneMap();
  const allBones: THREE.Bone[] = [];
  const exactMap = new Map<string, THREE.Bone>();
  const normMap = new Map<string, THREE.Bone>();

  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      const b = obj as THREE.Bone;
      allBones.push(b);
      if (b.name) {
        if (!exactMap.has(b.name)) exactMap.set(b.name, b);
        const norm = normalizeBoneName(b.name);
        if (!normMap.has(norm)) normMap.set(norm, b);
      }
    }
  });

  let boundCount = 0;
  for (const name of AUDITOR_BONE_NAMES) {
    const matched = exactMap.get(name) ?? normMap.get(normalizeBoneName(name)) ?? null;
    bones[name] = matched;
    if (matched) boundCount++;
  }

  return { bones, allBones, boundCount };
}

/**
 * Builds a deterministic 24-bone procedural steampunk top-hat bureaucrat skeleton
 * matching `auditor.glb`'s exact bone hierarchy, transforms, height (3.20), and +Z facing.
 * Used in headless unit tests and as an immediate zero-stall visual before GLB load completes.
 */
export function buildProceduralAuditorFallbackModel(): {
  modelRoot: THREE.Group;
  bones: AuditorBoneMap;
  allBones: THREE.Bone[];
} {
  const modelRoot = new THREE.Group();
  modelRoot.name = 'ProceduralAuditorFallback';

  const makeBone = (
    name: AuditorBoneName,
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

  // Exact bone hierarchy & translations matching client/public/models/barnaby/auditor.glb
  const Root = makeBone('Root', modelRoot, 0, 0, 0);
  const Hips = makeBone('Hips', Root, 0, 1.408, 0.128);
  const Spine = makeBone('Spine', Hips, 0, 0.224, 0);
  const Spine1 = makeBone('Spine1', Spine, 0, 0.224, 0);
  const Spine2 = makeBone('Spine2', Spine1, 0, 0.224, 0);
  const Neck = makeBone('Neck', Spine2, 0, 0.224, -0.032);
  const Head = makeBone('Head', Neck, 0, 0.16, 0);
  const Jaw = makeBone('Jaw', Head, 0, -0.096, 0.128);
  const TopHat = makeBone('TopHat', Head, 0, 0.224, 0);
  const Cape = makeBone('Cape', Spine1, 0, -0.192, -0.352);

  const LeftShoulder = makeBone('LeftShoulder', Spine2, 0.288, 0.032, -0.064);
  const LeftArm = makeBone('LeftArm', LeftShoulder, 0.224, -0.128, 0.032);
  const LeftForeArm = makeBone('LeftForeArm', LeftArm, 0.224, -0.288, 0.032);
  const LeftHand = makeBone('LeftHand', LeftForeArm, 0.192, -0.288, 0);

  const RightShoulder = makeBone('RightShoulder', Spine2, -0.288, 0.032, -0.064);
  const RightArm = makeBone('RightArm', RightShoulder, -0.224, -0.128, 0.032);
  const RightForeArm = makeBone('RightForeArm', RightArm, -0.224, -0.288, 0.032);
  const RightHand = makeBone('RightHand', RightForeArm, -0.192, -0.288, 0);

  const LeftUpLeg = makeBone('LeftUpLeg', Hips, 0.32, -0.16, -0.064);
  const LeftLeg = makeBone('LeftLeg', LeftUpLeg, 0.032, -0.544, -0.032);
  const LeftFoot = makeBone('LeftFoot', LeftLeg, 0, -0.544, 0.096);

  const RightUpLeg = makeBone('RightUpLeg', Hips, -0.32, -0.16, -0.064);
  const RightLeg = makeBone('RightLeg', RightUpLeg, -0.032, -0.544, -0.032);
  const RightFoot = makeBone('RightFoot', RightLeg, 0, -0.544, 0.096);

  // Articulated procedural steampunk bureaucrat silhouette attached directly to bones
  const coatMat = new THREE.MeshStandardMaterial({
    color: 0x162b24,
    emissive: 0x064e3b,
    emissiveIntensity: 0.38,
    roughness: 0.65,
    metalness: 0.15,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd99b38,
    emissive: 0x92400e,
    emissiveIntensity: 0.45,
    roughness: 0.28,
    metalness: 0.84,
  });
  const skullMat = new THREE.MeshStandardMaterial({
    color: 0xd9e4cf,
    emissive: 0x10b981,
    emissiveIntensity: 0.35,
    roughness: 0.52,
    metalness: 0.1,
  });

  const coatTail = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.64, 1.32, 10), coatMat);
  coatTail.position.set(0, -0.58, -0.04);
  Hips.add(coatTail);

  const torsoMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.28, 0.68, 10), coatMat);
  torsoMesh.position.set(0, 0.16, 0);
  Spine1.add(torsoMesh);

  const collarMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.3, 0.24, 10, 1, true), brassMat);
  collarMesh.position.set(0, 0.12, 0);
  Spine2.add(collarMesh);

  const capeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.48, 0.08), coatMat);
  capeMesh.position.set(0, -0.62, -0.04);
  Cape.add(capeMesh);

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), skullMat);
  headMesh.position.set(0, 0.04, 0.02);
  Head.add(headMesh);

  const jawMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.16), skullMat);
  jawMesh.position.set(0, -0.02, 0.02);
  Jaw.add(jawMesh);

  const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.045, 14), coatMat);
  hatBrim.position.set(0, 0.04, 0);
  const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.08, 12), brassMat);
  hatBand.position.set(0, 0.1, 0);
  const hatCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.3, 0.56, 12), coatMat);
  hatCrown.position.set(0, 0.38, 0);
  TopHat.add(hatBrim, hatBand, hatCrown);

  const sleeveGeo = new THREE.CylinderGeometry(0.1, 0.12, 0.34, 8);
  const lUpper = new THREE.Mesh(sleeveGeo, coatMat);
  lUpper.position.set(0.11, -0.14, 0.01);
  lUpper.rotation.z = 0.65;
  LeftArm.add(lUpper);

  const lFore = new THREE.Mesh(sleeveGeo, coatMat);
  lFore.position.set(0.1, -0.14, 0);
  lFore.rotation.z = 0.55;
  LeftForeArm.add(lFore);

  const rUpper = new THREE.Mesh(sleeveGeo, coatMat);
  rUpper.position.set(-0.11, -0.14, 0.01);
  rUpper.rotation.z = -0.65;
  RightArm.add(rUpper);

  const rFore = new THREE.Mesh(sleeveGeo, coatMat);
  rFore.position.set(-0.1, -0.14, 0);
  rFore.rotation.z = -0.55;
  RightForeArm.add(rFore);

  const legGeo = new THREE.CylinderGeometry(0.12, 0.1, 0.54, 8);
  const lThigh = new THREE.Mesh(legGeo, coatMat);
  lThigh.position.set(0, -0.26, 0);
  LeftUpLeg.add(lThigh);
  const lShin = new THREE.Mesh(legGeo, coatMat);
  lShin.position.set(0, -0.26, 0);
  LeftLeg.add(lShin);
  const lBoot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.28), brassMat);
  lBoot.position.set(0, -0.06, 0.06);
  LeftFoot.add(lBoot);

  const rThigh = new THREE.Mesh(legGeo, coatMat);
  rThigh.position.set(0, -0.26, 0);
  RightUpLeg.add(rThigh);
  const rShin = new THREE.Mesh(legGeo, coatMat);
  rShin.position.set(0, -0.26, 0);
  RightLeg.add(rShin);
  const rBoot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.28), brassMat);
  rBoot.position.set(0, -0.06, 0.06);
  RightFoot.add(rBoot);

  const { bones, allBones } = resolveAuditorBones(modelRoot);
  return { modelRoot, bones, allBones };
}

function buildSteampunkGavelProp(): {
  group: THREE.Group;
  spark: THREE.Mesh;
  sparkMat: THREE.MeshBasicMaterial;
} {
  const group = new THREE.Group();
  group.name = 'AuditorBrassGavelProp';

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xb45309,
    emissiveIntensity: 0.75,
    metalness: 0.85,
    roughness: 0.22,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: 0x10b981,
    emissiveIntensity: 1.45,
    roughness: 0.25,
  });
  const handleMat = new THREE.MeshStandardMaterial({
    color: 0x3f2412,
    roughness: 0.78,
    metalness: 0.15,
  });

  const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.92, 8), handleMat);
  haft.position.set(0, 0.26, 0.34);
  haft.rotation.x = 0.72;

  const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), brassMat);
  pommel.position.set(0, -0.04, 0.02);

  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.5, 10), brassMat);
  head.rotation.z = Math.PI / 2;
  head.position.set(0, 0.56, 0.65);

  const sealBand = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.14, 10), trimMat);
  sealBand.rotation.z = Math.PI / 2;
  sealBand.position.copy(head.position);

  const sparkMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), sparkMat);
  spark.name = 'AuditorGavelImpactSpark';
  spark.position.copy(head.position);
  spark.visible = false;

  group.add(haft, pommel, head, sealBand, spark);
  return { group, spark, sparkMat };
}

function buildAuditLedgerProp(): {
  group: THREE.Group;
  coverMesh: THREE.Mesh;
  pageRibbon: THREE.Mesh;
} {
  const group = new THREE.Group();
  group.name = 'AuditorLedgerProp';

  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x3b1f12,
    emissive: 0x451a03,
    emissiveIntensity: 0.25,
    roughness: 0.7,
    metalness: 0.2,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 0.85,
    metalness: 0.85,
    roughness: 0.24,
  });
  const pageMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0x10b981,
    emissiveIntensity: 0.45,
    roughness: 0.8,
  });

  const backCover = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 0.05), leatherMat);
  const pages = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.54, 0.08), pageMat);
  pages.position.z = 0.03;

  const coverMesh = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 0.03), brassMat);
  coverMesh.position.set(0, 0, 0.075);

  const pageRibbon = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.5), pageMat);
  pageRibbon.position.set(0, 0, 0.095);

  group.add(backCover, pages, coverMesh, pageRibbon);
  group.position.set(0.06, -0.02, 0.22);
  group.rotation.set(-0.42, 0.25, 0.12);
  return { group, coverMesh, pageRibbon };
}

function buildMonocleProp(): {
  group: THREE.Group;
  glintMesh: THREE.Mesh;
  glintMat: THREE.MeshBasicMaterial;
} {
  const group = new THREE.Group();
  group.name = 'AuditorBrassMonocleProp';

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xb45309,
    emissiveIntensity: 0.9,
    metalness: 0.9,
    roughness: 0.2,
  });
  const lensMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const glintMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.014, 6, 16), brassMat);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.062, 14), lensMat);
  const glintMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), glintMat);
  glintMesh.name = 'AuditorMonocleGlint';
  glintMesh.position.set(0.03, 0.03, 0.02);
  glintMesh.visible = false;

  group.add(ring, lens, glintMesh);
  return { group, glintMesh, glintMat };
}

function buildPocketWatchProp(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'AuditorPocketWatchProp';

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 0.9,
    metalness: 0.9,
    roughness: 0.2,
  });
  const dialMat = new THREE.MeshBasicMaterial({
    color: 0xfef3c7,
  });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 14), brassMat);
  body.rotation.x = Math.PI / 2;
  const dial = new THREE.Mesh(new THREE.CircleGeometry(0.088, 14), dialMat);
  dial.position.z = 0.022;
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 8), brassMat);
  crown.position.y = 0.13;

  group.add(body, dial, crown);
  group.position.set(-0.08, 0.04, 0.24);
  group.visible = false;
  return group;
}

/**
 * Owns The Auditor's 24-bone skeletal binding, bone-anchored sockets
 * (`topHatAnchor`, `rightGavelSocket`, `leftLedgerSocket`, `monocleAnchor`),
 * custom `onBeforeCompile` brass-and-sepia spectral sheen shader hooks,
 * and zero-allocation floating red-ink stamps + swirling parchment-ledger particles.
 */
export class AuditorRig {
  public readonly root: THREE.Group;
  public modelRoot: THREE.Object3D;
  public bones: AuditorBoneMap;
  public allBones: THREE.Bone[];
  public boneCount: number;
  public isProceduralFallback: boolean;

  // Bone-anchored sockets
  public readonly topHatAnchor: THREE.Group;
  public readonly rightGavelSocket: THREE.Group;
  public readonly leftLedgerSocket: THREE.Group;
  public readonly monocleAnchor: THREE.Group;

  // Socketed props & VFX
  public readonly gavelPropGroup: THREE.Group;
  public readonly gavelArmProxy: THREE.Group;
  public readonly gavelImpactSpark: THREE.Mesh;
  public readonly ledgerPropGroup: THREE.Group;
  public readonly monoclePropGroup: THREE.Group;
  public readonly monocleGlintMesh: THREE.Mesh;
  public readonly pocketWatchGroup: THREE.Group;
  public readonly parchmentPoints: THREE.Points;
  public readonly topHatSteamPoints: THREE.Points;
  public readonly stampMeshes: THREE.Mesh[] = [];

  private readonly shaderHandles: AuditorSpectralShaderHandle[] = [];
  private readonly gavelSparkMat: THREE.MeshBasicMaterial;
  private readonly monocleGlintMat: THREE.MeshBasicMaterial;
  private readonly ledgerCoverMesh: THREE.Mesh;
  private readonly ledgerPageRibbon: THREE.Mesh;

  private readonly parchmentPositions: Float32Array;
  private readonly parchmentPhases: Float32Array;
  private readonly parchmentRadii: Float32Array;
  private readonly parchmentPosAttr: THREE.BufferAttribute;
  private readonly parchmentMat: THREE.PointsMaterial;

  private readonly steamPositions: Float32Array;
  private readonly steamPhases: Float32Array;
  private readonly steamPosAttr: THREE.BufferAttribute;
  private readonly steamMat: THREE.PointsMaterial;

  private readonly stampMats: THREE.MeshBasicMaterial[] = [];
  private readonly stampGeo: THREE.PlaneGeometry;

  // Pre-allocated scratch math (zero per-frame allocations)
  private readonly _tmpTorsoWorld = new THREE.Vector3();
  private readonly _tmpTorsoLocal = new THREE.Vector3();
  private readonly _tmpHatWorld = new THREE.Vector3();
  private readonly _tmpHatLocal = new THREE.Vector3();
  private readonly _tmpColor = new THREE.Color();
  private readonly _sepiaEmissive = new THREE.Color(0x10b981);
  private readonly _brassEmissive = new THREE.Color(0xd97706);

  private elapsed = 0;
  private spectralLevel = 0.45;
  private stampPulse = 0;
  private disposed = false;

  constructor(modelOrNull?: THREE.Object3D | null) {
    this.root = new THREE.Group();
    this.root.name = 'AuditorRigRoot';

    if (modelOrNull) {
      const resolved = resolveAuditorBones(modelOrNull);
      if (resolved.boundCount === 0) {
        throw new Error(
          '[AuditorRig] Provided model has 0 matching Auditor bones. Refusing unrigged workaround.'
        );
      }
      this.modelRoot = modelOrNull;
      this.bones = resolved.bones;
      this.allBones = resolved.allBones;
      this.boneCount = resolved.allBones.length;
      this.isProceduralFallback = false;
      this.normalizeModelHeightAndGrounding(this.modelRoot);
    } else {
      const procedural = buildProceduralAuditorFallbackModel();
      this.modelRoot = procedural.modelRoot;
      this.bones = procedural.bones;
      this.allBones = procedural.allBones;
      this.boneCount = procedural.allBones.length;
      this.isProceduralFallback = true;
    }

    this.root.add(this.modelRoot);
    this.bindSpectralSheenMaterials(this.modelRoot);

    // 1. Bone-anchored sockets
    this.topHatAnchor = new THREE.Group();
    this.topHatAnchor.name = 'AuditorTopHatAnchor';

    this.rightGavelSocket = new THREE.Group();
    this.rightGavelSocket.name = 'AuditorRightGavelSocket';

    this.leftLedgerSocket = new THREE.Group();
    this.leftLedgerSocket.name = 'AuditorLeftLedgerSocket';

    this.monocleAnchor = new THREE.Group();
    this.monocleAnchor.name = 'AuditorMonocleAnchor';

    this.attachSocketsToBones();

    // 2. Socketed props
    const gavel = buildSteampunkGavelProp();
    this.gavelArmProxy = new THREE.Group();
    this.gavelArmProxy.name = 'AuditorGavelArmProxy';
    this.gavelPropGroup = gavel.group;
    this.gavelImpactSpark = gavel.spark;
    this.gavelSparkMat = gavel.sparkMat;
    this.gavelArmProxy.add(this.gavelPropGroup);
    this.rightGavelSocket.add(this.gavelArmProxy);

    const ledger = buildAuditLedgerProp();
    this.ledgerPropGroup = ledger.group;
    this.ledgerCoverMesh = ledger.coverMesh;
    this.ledgerPageRibbon = ledger.pageRibbon;
    this.leftLedgerSocket.add(this.ledgerPropGroup);

    const monocle = buildMonocleProp();
    this.monoclePropGroup = monocle.group;
    this.monocleGlintMesh = monocle.glintMesh;
    this.monocleGlintMat = monocle.glintMat;
    this.monocleAnchor.add(this.monoclePropGroup);

    this.pocketWatchGroup = buildPocketWatchProp();
    this.rightGavelSocket.add(this.pocketWatchGroup);

    // 3. Swirling parchment-ledger particles
    this.parchmentPositions = new Float32Array(PARCHMENT_PARTICLE_COUNT * 3);
    this.parchmentPhases = new Float32Array(PARCHMENT_PARTICLE_COUNT);
    this.parchmentRadii = new Float32Array(PARCHMENT_PARTICLE_COUNT);
    for (let i = 0; i < PARCHMENT_PARTICLE_COUNT; i++) {
      this.parchmentPhases[i] = (i / PARCHMENT_PARTICLE_COUNT) * Math.PI * 2;
      this.parchmentRadii[i] = 0.65 + (i % 6) * 0.26;
    }
    this.parchmentPosAttr = new THREE.BufferAttribute(this.parchmentPositions, 3);
    this.parchmentPosAttr.setUsage(THREE.DynamicDrawUsage);
    const parchmentGeo = new THREE.BufferGeometry();
    parchmentGeo.setAttribute('position', this.parchmentPosAttr);
    const parchmentTex = getParchmentMoteTexture();
    this.parchmentMat = new THREE.PointsMaterial({
      color: 0xfef3c7,
      ...(parchmentTex ? { map: parchmentTex } : {}),
      size: parchmentTex ? 0.34 : 0.14,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.parchmentPoints = new THREE.Points(parchmentGeo, this.parchmentMat);
    this.parchmentPoints.name = 'AuditorParchmentParticleEmitter';
    this.parchmentPoints.frustumCulled = false;
    this.root.add(this.parchmentPoints);

    // 4. Steampunk top-hat brass steam puff emitter
    this.steamPositions = new Float32Array(STEAM_PUFF_COUNT * 3);
    this.steamPhases = new Float32Array(STEAM_PUFF_COUNT);
    for (let i = 0; i < STEAM_PUFF_COUNT; i++) {
      this.steamPhases[i] = i / STEAM_PUFF_COUNT;
    }
    this.steamPosAttr = new THREE.BufferAttribute(this.steamPositions, 3);
    this.steamPosAttr.setUsage(THREE.DynamicDrawUsage);
    const steamGeo = new THREE.BufferGeometry();
    steamGeo.setAttribute('position', this.steamPosAttr);
    const steamTex = getSteamTexture();
    this.steamMat = new THREE.PointsMaterial({
      color: 0xd1fae5,
      ...(steamTex ? { map: steamTex } : {}),
      size: steamTex ? 0.26 : 0.1,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.topHatSteamPoints = new THREE.Points(steamGeo, this.steamMat);
    this.topHatSteamPoints.name = 'AuditorTopHatSteamEmitter';
    this.topHatSteamPoints.visible = false;
    this.topHatSteamPoints.frustumCulled = false;
    this.root.add(this.topHatSteamPoints);

    // 5. Floating red-ink AUDITED / DENIED stamp seals
    this.stampGeo = new THREE.PlaneGeometry(0.92, 0.46);
    const stampTex = getRedInkStampTexture();
    for (let i = 0; i < RED_INK_STAMP_COUNT; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: stampTex ? 0xffffff : 0xef4444,
        ...(stampTex ? { map: stampTex } : {}),
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.stampGeo, mat);
      mesh.name = `AuditorRedInkStamp_${i}`;
      mesh.visible = false;
      this.root.add(mesh);
      this.stampMats.push(mat);
      this.stampMeshes.push(mesh);
    }

    this.root.updateMatrixWorld(true);
    this.updateEffects(0.016, DEFAULT_AUDITOR_RIG_CUE);
  }

  private normalizeModelHeightAndGrounding(model: THREE.Object3D): void {
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    if (Number.isFinite(size.y) && size.y > 0.01) {
      const ratio = AUDITOR_TARGET_HEIGHT / size.y;
      if (Math.abs(ratio - 1) > 0.02) {
        model.scale.multiplyScalar(ratio);
        model.updateMatrixWorld(true);
        box.setFromObject(model);
        box.getCenter(center);
      }
      if (Math.abs(box.min.y) > 0.01 || Math.abs(center.x) > 0.05 || Math.abs(center.z) > 0.05) {
        model.position.x -= center.x;
        model.position.y -= box.min.y;
        model.position.z -= center.z;
        model.updateMatrixWorld(true);
      }
    }
  }

  private bindSpectralSheenMaterials(root: THREE.Object3D): void {
    this.shaderHandles.length = 0;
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
            this.shaderHandles.push(attachAuditorSpectralSheenHook(std));
          }
          clonedMats.push(cloned);
        }
        mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
      }
    });
  }

  private attachSocketsToBones(): void {
    if (this.bones.TopHat) {
      this.topHatAnchor.position.set(0, 0.32, 0.02);
      this.bones.TopHat.add(this.topHatAnchor);
    } else if (this.bones.Head) {
      this.topHatAnchor.position.set(0, 0.54, 0.02);
      this.bones.Head.add(this.topHatAnchor);
    } else {
      this.topHatAnchor.position.set(0, AUDITOR_TARGET_HEIGHT, 0);
      this.modelRoot.add(this.topHatAnchor);
    }

    if (this.bones.RightHand) {
      this.rightGavelSocket.position.set(0, -0.02, 0.04);
      this.bones.RightHand.add(this.rightGavelSocket);
    } else if (this.bones.RightForeArm) {
      this.rightGavelSocket.position.set(-0.18, -0.28, 0.04);
      this.bones.RightForeArm.add(this.rightGavelSocket);
    } else {
      this.rightGavelSocket.position.set(-0.78, 1.65, 0.16);
      this.modelRoot.add(this.rightGavelSocket);
    }

    if (this.bones.LeftHand) {
      this.leftLedgerSocket.position.set(0, -0.02, 0.04);
      this.bones.LeftHand.add(this.leftLedgerSocket);
    } else if (this.bones.LeftForeArm) {
      this.leftLedgerSocket.position.set(0.18, -0.28, 0.04);
      this.bones.LeftForeArm.add(this.leftLedgerSocket);
    } else {
      this.leftLedgerSocket.position.set(0.78, 1.65, 0.16);
      this.modelRoot.add(this.leftLedgerSocket);
    }

    if (this.bones.Head) {
      this.monocleAnchor.position.set(-0.085, 0.045, 0.18);
      this.bones.Head.add(this.monocleAnchor);
    } else {
      this.monocleAnchor.position.set(-0.085, 2.52, 0.22);
      this.modelRoot.add(this.monocleAnchor);
    }
  }

  /**
   * Hot-swaps the procedural fallback skeleton with the loaded `auditor.glb` scene
   * while preserving all bone-anchored sockets, props, and shader hooks.
   */
  public hotSwapModel(glbScene: THREE.Object3D): boolean {
    if (this.disposed) return false;
    const resolved = resolveAuditorBones(glbScene);
    if (resolved.boundCount === 0) return false;

    // Detach sockets before disposing procedural fallback
    this.topHatAnchor.removeFromParent();
    this.rightGavelSocket.removeFromParent();
    this.leftLedgerSocket.removeFromParent();
    this.monocleAnchor.removeFromParent();

    const oldModel = this.modelRoot;
    oldModel.removeFromParent();
    oldModel.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) mat?.dispose();
      }
    });

    this.modelRoot = glbScene;
    this.bones = resolved.bones;
    this.allBones = resolved.allBones;
    this.boneCount = resolved.allBones.length;
    this.isProceduralFallback = false;

    this.normalizeModelHeightAndGrounding(this.modelRoot);
    this.root.add(this.modelRoot);
    this.bindSpectralSheenMaterials(this.modelRoot);
    this.attachSocketsToBones();
    this.root.updateMatrixWorld(true);
    return true;
  }

  public getShaderHandles(): readonly AuditorSpectralShaderHandle[] {
    return this.shaderHandles;
  }

  public getSpectralLevel(): number {
    return this.spectralLevel;
  }

  public getGavelWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.rightGavelSocket.getWorldPosition(out);
    return out;
  }

  public getLedgerWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.leftLedgerSocket.getWorldPosition(out);
    return out;
  }

  public getTopHatWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.topHatAnchor.getWorldPosition(out);
    return out;
  }

  public getMonocleWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.monocleAnchor.getWorldPosition(out);
    return out;
  }

  /**
   * Updates the brass-and-sepia spectral sheen shader uniforms, floating red-ink stamp seals,
   * swirling parchment-ledger particles, monocle glint, and pocket-watch prop with zero allocations.
   */
  public updateEffects(dt: number, cue: AuditorRigCue = DEFAULT_AUDITOR_RIG_CUE): void {
    if (this.disposed) return;

    const safeDt = Math.min(0.08, Math.max(0, dt));
    this.elapsed += safeDt;

    const stampBurst = Math.max(0, Math.min(1, cue.stampBurst));
    const gavelImpact = Math.max(0, Math.min(1, cue.gavelImpact));
    const parchmentSwirl = Math.max(0, Math.min(1, cue.parchmentSwirl));
    const monocleGlint = Math.max(0, Math.min(1, cue.monocleGlint));
    const topHatSteam = Math.max(0, Math.min(1, cue.topHatSteam));
    const targetSpectral = Math.max(0, Math.min(1, cue.spectralIntensity));

    // Smoothly interpolate spectral sheen & stamp pulse
    this.spectralLevel += (targetSpectral - this.spectralLevel) * Math.min(1, safeDt * 8.0);
    const targetPulse = Math.max(stampBurst, gavelImpact * 0.65);
    this.stampPulse += (targetPulse - this.stampPulse) * Math.min(1, safeDt * 14.0);

    for (let i = 0; i < this.shaderHandles.length; i++) {
      const h = this.shaderHandles[i];
      h.uniforms.uSpectralSheen.value = this.spectralLevel;
      h.uniforms.uAuditTime.value = this.elapsed;
      h.uniforms.uStampPulse.value = this.stampPulse;

      this._tmpColor
        .copy(h.baseEmissive)
        .lerp(this._sepiaEmissive, this.spectralLevel * 0.45)
        .lerp(this._brassEmissive, this.stampPulse * 0.45);
      h.material.emissive.copy(this._tmpColor);
      h.material.emissiveIntensity =
        h.baseEmissiveIntensity + this.spectralLevel * 0.22 + this.stampPulse * 0.48;
    }

    // Resolve torso & top-hat positions in rig root space
    const torsoNode = this.bones.Spine1 ?? this.bones.Spine ?? this.modelRoot;
    torsoNode.getWorldPosition(this._tmpTorsoWorld);
    this._tmpTorsoLocal.copy(this._tmpTorsoWorld);
    this.root.worldToLocal(this._tmpTorsoLocal);

    this.topHatAnchor.getWorldPosition(this._tmpHatWorld);
    this._tmpHatLocal.copy(this._tmpHatWorld);
    this.root.worldToLocal(this._tmpHatLocal);

    // 1. Swirling parchment-ledger particles
    const swirlDrive = Math.max(0.18, parchmentSwirl);
    const swirlSpeed = 1.2 + swirlDrive * 2.6;
    for (let i = 0; i < PARCHMENT_PARTICLE_COUNT; i++) {
      const a = this.parchmentPhases[i] + this.elapsed * swirlSpeed * (i % 2 === 0 ? 1 : -0.78);
      const cycle = ((i / PARCHMENT_PARTICLE_COUNT) + this.elapsed * (0.28 + swirlDrive * 0.35)) % 1;
      const r = this.parchmentRadii[i] * (0.72 + swirlDrive * 0.48) * (0.75 + 0.35 * Math.sin(cycle * Math.PI));
      const idx = i * 3;
      this.parchmentPositions[idx] = this._tmpTorsoLocal.x + Math.cos(a) * r;
      this.parchmentPositions[idx + 1] = 0.25 + cycle * 2.85 + Math.sin(a * 2.0) * 0.12;
      this.parchmentPositions[idx + 2] = this._tmpTorsoLocal.z + Math.sin(a) * r;
    }
    this.parchmentPosAttr.needsUpdate = true;
    this.parchmentMat.opacity = Math.min(0.95, 0.32 + swirlDrive * 0.6);
    this.parchmentMat.size = 0.24 + swirlDrive * 0.18;

    // 2. Floating red-ink AUDITED / DENIED stamp seals
    const showStamps = stampBurst > 0.04;
    for (let i = 0; i < RED_INK_STAMP_COUNT; i++) {
      const mesh = this.stampMeshes[i];
      const mat = this.stampMats[i];
      mesh.visible = showStamps;
      if (showStamps) {
        const angle = (i / RED_INK_STAMP_COUNT) * Math.PI * 2 + this.elapsed * 0.75;
        const r = 1.15 + (i % 3) * 0.42 + stampBurst * 0.45;
        const y = 0.65 + (i % 3) * 0.72 + Math.sin(this.elapsed * 3.4 + i) * 0.16;
        mesh.position.set(
          this._tmpTorsoLocal.x + Math.cos(angle) * r,
          y,
          this._tmpTorsoLocal.z + Math.sin(angle) * r
        );
        mesh.rotation.set(0.12 * Math.sin(this.elapsed * 2 + i), -angle + Math.PI / 2, (i % 2 === 0 ? 1 : -1) * 0.14);
        const popScale = 0.65 + stampBurst * 0.65;
        mesh.scale.setScalar(popScale);
        mat.opacity = Math.min(0.95, stampBurst * 0.92);
      } else {
        mat.opacity = 0;
      }
    }

    // 3. Steampunk top-hat brass vent steam puffs
    const showSteam = topHatSteam > 0.04;
    this.topHatSteamPoints.visible = showSteam;
    if (showSteam) {
      for (let i = 0; i < STEAM_PUFF_COUNT; i++) {
        const cycle = (this.steamPhases[i] + this.elapsed * 1.15) % 1;
        const idx = i * 3;
        this.steamPositions[idx] = this._tmpHatLocal.x + Math.sin(i * 2.1 + this.elapsed * 3.0) * (0.04 + cycle * 0.16);
        this.steamPositions[idx + 1] = this._tmpHatLocal.y + 0.06 + cycle * 0.68;
        this.steamPositions[idx + 2] = this._tmpHatLocal.z + Math.cos(i * 1.7 + this.elapsed * 2.4) * (0.04 + cycle * 0.14);
      }
      this.steamPosAttr.needsUpdate = true;
      this.steamMat.opacity = Math.min(0.85, topHatSteam * 0.72);
    } else {
      this.steamMat.opacity = 0;
    }

    // 4. Gavel impact spark
    this.gavelImpactSpark.visible = gavelImpact > 0.05;
    if (this.gavelImpactSpark.visible) {
      this.gavelImpactSpark.scale.setScalar(0.55 + gavelImpact * 1.35);
      this.gavelImpactSpark.rotation.y += safeDt * 8.0;
      this.gavelImpactSpark.rotation.z += safeDt * 5.0;
      this.gavelSparkMat.opacity = Math.min(0.95, gavelImpact * 0.92);
    } else {
      this.gavelSparkMat.opacity = 0;
    }

    // 5. Monocle optical glint flare
    this.monocleGlintMesh.visible = monocleGlint > 0.05;
    if (this.monocleGlintMesh.visible) {
      const shimmer = 0.8 + 0.25 * Math.sin(this.elapsed * 24.0);
      this.monocleGlintMesh.scale.setScalar((0.45 + monocleGlint * 1.1) * shimmer);
      this.monocleGlintMesh.rotation.z += safeDt * 6.5;
      this.monocleGlintMat.opacity = Math.min(0.95, monocleGlint * 0.9);
    } else {
      this.monocleGlintMat.opacity = 0;
    }

    // 6. Ledger page-flip flutter & Pocket Watch visibility (Pocket-Watch Sigh idle only)
    const flipWave = Math.sin(cue.ledgerFlipPhase * Math.PI * 6.0);
    this.ledgerCoverMesh.rotation.y = cue.ledgerFlipPhase > 0.01 ? -0.45 - Math.abs(flipWave) * 0.45 : 0;
    this.ledgerPageRibbon.rotation.y = cue.ledgerFlipPhase > 0.01 ? -0.25 + flipWave * 0.55 : 0;
    this.pocketWatchGroup.visible = Boolean(cue.showPocketWatch);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const h of this.shaderHandles) {
      h.uniforms.uSpectralSheen.value = 0;
      h.uniforms.uStampPulse.value = 0;
      h.material.onBeforeCompile = () => {};
    }
    this.shaderHandles.length = 0;

    this.root.traverse((obj) => {
      const anyObj = obj as THREE.Mesh & THREE.Points;
      if (!anyObj.isMesh && !anyObj.isPoints) return;
      anyObj.geometry?.dispose();
      const mats = Array.isArray(anyObj.material) ? anyObj.material : [anyObj.material];
      for (const m of mats) m?.dispose();
    });

    this.stampGeo.dispose();
    this.parchmentPoints.geometry.dispose();
    this.parchmentMat.dispose();
    this.topHatSteamPoints.geometry.dispose();
    this.steamMat.dispose();
  }
}
