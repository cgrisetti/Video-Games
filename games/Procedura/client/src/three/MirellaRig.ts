import * as THREE from 'three';
import { AssetManager, MIRELLA_TARGET_HEIGHT, MirellaInstanceBundle } from './AssetManager';

/**
 * Calibrated nameplate height above Brrr-gitta's silver-and-sapphire tiara:
 * - Brrr-gitta normalized world-space height: 2.35 units (HeadTop_End ≈ 2.335 units)
 * - Clearance: +0.73 units (matches Fungalina's 3.18 over 2.45 and Barney's 2.25 over 1.55)
 */
export const MIRELLA_NAMEPLATE_Y = 3.08;

const FROST_FLAKE_COUNT = 28;
const COLD_BREATH_COUNT = 12;

const CHILL_ONSET_RATE = 5.5; // ~0.18s frost-over ramp when Self-Chill activates
const CHILL_THAW_RATE = 1.85; // ~0.54s smooth thaw back to normal materials

/**
 * Zero-allocation per-frame VFX cue passed from `MirellaAnimationController` into `MirellaRig`
 * to synchronize cast anticipation/release bursts and comedic idle beats (breath puffs,
 * accidental palm crystallization, tiara frost glint, and shiver flake bursts).
 */
export interface MirellaRigCue {
  breathBurst: number;
  palmFrostBurst: number;
  palmFrostHand: 'left' | 'right' | 'both';
  shiverFlakeBurst: number;
  crownGlint: number;
  castAnticipation: number;
  showTeacup?: boolean;
}

const DEFAULT_RIG_CUE: MirellaRigCue = {
  breathBurst: 0,
  palmFrostBurst: 0,
  palmFrostHand: 'both',
  shiverFlakeBurst: 0,
  crownGlint: 0,
  castAnticipation: 0,
  showTeacup: false,
};

/**
 * Procedural fallback royal silver teacup + saucer + frozen solid tea cube + upright spoon
 * used in headless tests or before `/models/mirella/silver_teacup.glb` finishes loading.
 */
function buildProceduralSilverTeacup(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'ProceduralSilverTeacup';

  const silverMat = new THREE.MeshStandardMaterial({
    color: 0xdce6f2,
    metalness: 0.92,
    roughness: 0.22,
  });
  const frozenTeaMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: 0x0284c7,
    emissiveIntensity: 0.35,
    roughness: 0.14,
    transparent: true,
    opacity: 0.88,
  });

  const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.06, 0.024, 12), silverMat);
  saucer.position.y = 0.012;
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.044, 0.11, 12), silverMat);
  cup.position.y = 0.074;
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.008, 6, 10, Math.PI * 1.3), silverMat);
  handle.position.set(0.075, 0.08, 0);
  handle.rotation.z = -Math.PI * 0.5;
  const frozenTea = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.046, 0.06, 8), frozenTeaMat);
  frozenTea.position.y = 0.088;
  const iceCube = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.04), frozenTeaMat);
  iceCube.position.set(-0.01, 0.122, 0.008);
  iceCube.rotation.set(0.1, 0.45, 0.14);
  const spoon = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, 0.145, 6), silverMat);
  spoon.position.set(0.012, 0.14, 0);
  spoon.rotation.z = 0.24;

  g.add(saucer, cup, handle, frozenTea, iceCube, spoon);
  return g;
}

let cachedFrostFlakeTex: THREE.Texture | null = null;
let cachedBreathMistTex: THREE.Texture | null = null;

function createRadialTexture(stops: Array<[number, string]>): THREE.Texture | null {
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

function getFrostFlakeTexture(): THREE.Texture | null {
  if (!cachedFrostFlakeTex) {
    cachedFrostFlakeTex = createRadialTexture([
      [0, 'rgba(240, 249, 255, 1.0)'],
      [0.32, 'rgba(125, 211, 252, 0.88)'],
      [0.72, 'rgba(56, 189, 248, 0.35)'],
      [1, 'rgba(56, 189, 248, 0)'],
    ]);
  }
  return cachedFrostFlakeTex;
}

function getColdBreathTexture(): THREE.Texture | null {
  if (!cachedBreathMistTex) {
    cachedBreathMistTex = createRadialTexture([
      [0, 'rgba(224, 242, 254, 0.62)'],
      [0.45, 'rgba(186, 230, 253, 0.32)'],
      [1, 'rgba(125, 211, 252, 0)'],
    ]);
  }
  return cachedBreathMistTex;
}

/**
 * Owns Brrr-gitta ("The Royal Ice-Cube")'s bone-anchored sockets, Self-Chill material/shader
 * interpolation, and zero-allocation frost VFX:
 * - `leftHandSocket` / `rightHandSocket` + palm anchors for bare-handed frost casts & optional props
 * - `torsoAnchor` (`Spine2` / cloak center) for Self-Chill rime/frost-flake particle swirl
 * - `crownAnchor` (`HeadTop_End` / tiara top) for nameplate height alignment
 * - `breathAnchor` (`headfront` / `Head`) for subtle cold breath puffs
 * - Smoothly interpolated Self-Chill rim-tint & frost-crust material hook (activates on Poor
 *   Circulation / Chilled windows and smoothly thaws back to normal without blowing out white fur)
 */
export class MirellaRig {
  public readonly bundle: MirellaInstanceBundle;
  public readonly leftHandSocket: THREE.Group;
  public readonly rightHandSocket: THREE.Group;
  public readonly leftPalmAnchor: THREE.Object3D;
  public readonly rightPalmAnchor: THREE.Object3D;
  public readonly torsoAnchor: THREE.Object3D;
  public readonly crownAnchor: THREE.Object3D;
  public readonly breathAnchor: THREE.Object3D;

  public readonly frostFlakePoints: THREE.Points;
  public readonly coldBreathPoints: THREE.Points;
  public readonly leftPalmSpark: THREE.Mesh;
  public readonly rightPalmSpark: THREE.Mesh;
  public readonly leftPalmCrystalRing: THREE.Mesh;
  public readonly rightPalmCrystalRing: THREE.Mesh;
  public readonly crownSpark: THREE.Mesh;
  public readonly teacupGroup: THREE.Group;

  private readonly leftPalmSparkMat: THREE.MeshBasicMaterial;
  private readonly rightPalmSparkMat: THREE.MeshBasicMaterial;
  private readonly palmCrystalRingMat: THREE.MeshBasicMaterial;
  private readonly crownSparkMat: THREE.MeshBasicMaterial;
  private readonly frostFlakePositions: Float32Array;
  private readonly frostFlakePosAttr: THREE.BufferAttribute;
  private readonly frostFlakePhases: Float32Array;
  private readonly frostFlakeRadii: Float32Array;
  private readonly frostFlakeMat: THREE.PointsMaterial;

  private readonly breathPositions: Float32Array;
  private readonly breathPosAttr: THREE.BufferAttribute;
  private readonly breathPhases: Float32Array;
  private readonly breathMat: THREE.PointsMaterial;

  // Pre-allocated scratch math objects (strictly zero per-frame heap allocations)
  private readonly _tmpTorsoWorld = new THREE.Vector3();
  private readonly _tmpTorsoLocal = new THREE.Vector3();
  private readonly _tmpBreathWorld = new THREE.Vector3();
  private readonly _tmpBreathLocal = new THREE.Vector3();
  private readonly _tmpColor = new THREE.Color();
  private readonly _iceEmissiveTarget = new THREE.Color(0x38bdf8);
  private readonly _iceTintTarget = new THREE.Color(0xdcf4ff);

  private selfChillLevel = 0;
  private elapsed = 0;

  constructor(bundle: MirellaInstanceBundle) {
    this.bundle = bundle;

    // Strictly validate bare-hand casting bones exist (mirroring Fungalina's defensive bone check)
    if (!bundle.bones.leftHand && !bundle.bones.rightHand) {
      throw new Error(
        '[MirellaRig] Missing LeftHand and RightHand bones on Brrr-gitta skeleton. Refusing root-mesh socket workaround.'
      );
    }

    // 1. Left & right bare-palm sockets (casting VFX origins + optional future scepter/hand-warmer hooks)
    this.leftHandSocket = new THREE.Group();
    this.leftHandSocket.name = 'MirellaLeftHandSocket';
    this.leftPalmAnchor = new THREE.Object3D();
    this.leftPalmAnchor.name = 'MirellaLeftPalmAnchor';
    this.leftPalmAnchor.position.set(0, 0.085, 0.03);
    this.leftHandSocket.add(this.leftPalmAnchor);

    if (bundle.bones.leftHand) {
      bundle.bones.leftHand.add(this.leftHandSocket);
    } else {
      this.leftHandSocket.position.set(0.62, 1.3, 0.12);
      bundle.modelRoot.add(this.leftHandSocket);
    }

    this.rightHandSocket = new THREE.Group();
    this.rightHandSocket.name = 'MirellaRightHandSocket';
    this.rightPalmAnchor = new THREE.Object3D();
    this.rightPalmAnchor.name = 'MirellaRightPalmAnchor';
    this.rightPalmAnchor.position.set(0, 0.085, 0.03);
    this.rightHandSocket.add(this.rightPalmAnchor);

    if (bundle.bones.rightHand) {
      bundle.bones.rightHand.add(this.rightHandSocket);
    } else {
      this.rightHandSocket.position.set(-0.62, 1.3, 0.12);
      bundle.modelRoot.add(this.rightHandSocket);
    }

    // 1b. Miniature Royal Silver Teacup (Frozen Solid) socketed to rightHandSocket;
    // visible ONLY during the `royal_tea_service` comedic idle routine.
    this.teacupGroup = new THREE.Group();
    this.teacupGroup.name = 'MirellaRoyalTeacupProp';
    this.teacupGroup.position.set(0.0, 0.08, 0.045);
    this.teacupGroup.rotation.set(0.18, 0.0, -Math.PI * 0.45);
    this.teacupGroup.scale.setScalar(1.05);
    this.teacupGroup.visible = false;

    const cachedTeacup = AssetManager.getInstance().getMirellaAssetMesh('silver_teacup');
    if (cachedTeacup) {
      this.teacupGroup.add(cachedTeacup);
      this.teacupGroup.userData.fromGlb = true;
    } else {
      const fallbackTeacup = buildProceduralSilverTeacup();
      this.teacupGroup.add(fallbackTeacup);
      void AssetManager.getInstance()
        .loadMirellaAsset('silver_teacup')
        .then((loaded) => {
          if (!loaded) return;
          fallbackTeacup.visible = false;
          this.teacupGroup.add(loaded);
          this.teacupGroup.userData.fromGlb = true;
        });
    }
    this.rightHandSocket.add(this.teacupGroup);

    // 2. Torso / cloak center anchor (`Spine2` preferred -> `Spine1` -> `Spine`)
    this.torsoAnchor = new THREE.Object3D();
    this.torsoAnchor.name = 'MirellaTorsoCloakAnchor';
    const torsoBone = bundle.bones.spine2 ?? bundle.bones.spine1 ?? bundle.bones.spine;
    if (torsoBone) {
      this.torsoAnchor.position.set(0, 0.04, 0.0);
      torsoBone.add(this.torsoAnchor);
    } else {
      this.torsoAnchor.position.set(0, MIRELLA_TARGET_HEIGHT * 0.68, 0);
      bundle.modelRoot.add(this.torsoAnchor);
    }

    // 3. Crown / head top anchor (`mixamorig:HeadTop_End` preferred -> `Head` + offset)
    this.crownAnchor = new THREE.Object3D();
    this.crownAnchor.name = 'MirellaCrownAnchor';
    if (bundle.headTopBone) {
      this.crownAnchor.position.set(0, 0.015, 0);
      bundle.headTopBone.add(this.crownAnchor);
    } else if (bundle.bones.head) {
      this.crownAnchor.position.set(0, 0.25, 0);
      bundle.bones.head.add(this.crownAnchor);
    } else {
      this.crownAnchor.position.set(0, MIRELLA_TARGET_HEIGHT, 0);
      bundle.modelRoot.add(this.crownAnchor);
    }

    // 4. Cold breath anchor near face (`headfront` preferred -> `Head` + forward offset)
    this.breathAnchor = new THREE.Object3D();
    this.breathAnchor.name = 'MirellaColdBreathAnchor';
    if (bundle.headFrontNode) {
      this.breathAnchor.position.set(0, -0.02, 0.03);
      bundle.headFrontNode.add(this.breathAnchor);
    } else if (bundle.bones.head) {
      this.breathAnchor.position.set(0, 0.0, 0.15);
      bundle.bones.head.add(this.breathAnchor);
    } else {
      this.breathAnchor.position.set(0, MIRELLA_TARGET_HEIGHT * 0.82, 0.24);
      bundle.modelRoot.add(this.breathAnchor);
    }

    // 5. Bare-palm crystalline frost casting glints + secondary crystallization rings
    this.leftPalmSparkMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.rightPalmSparkMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sparkGeo = new THREE.OctahedronGeometry(0.055, 0);
    this.leftPalmSpark = new THREE.Mesh(sparkGeo, this.leftPalmSparkMat);
    this.leftPalmSpark.name = 'MirellaLeftPalmFrostSpark';
    this.rightPalmSpark = new THREE.Mesh(sparkGeo, this.rightPalmSparkMat);
    this.rightPalmSpark.name = 'MirellaRightPalmFrostSpark';
    this.leftPalmAnchor.add(this.leftPalmSpark);
    this.rightPalmAnchor.add(this.rightPalmSpark);

    this.palmCrystalRingMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const crystalRingGeo = new THREE.RingGeometry(0.048, 0.088, 6);
    this.leftPalmCrystalRing = new THREE.Mesh(crystalRingGeo, this.palmCrystalRingMat);
    this.leftPalmCrystalRing.name = 'MirellaLeftPalmCrystalRing';
    this.leftPalmCrystalRing.visible = false;
    this.rightPalmCrystalRing = new THREE.Mesh(crystalRingGeo, this.palmCrystalRingMat);
    this.rightPalmCrystalRing.name = 'MirellaRightPalmCrystalRing';
    this.rightPalmCrystalRing.visible = false;
    this.leftPalmAnchor.add(this.leftPalmCrystalRing);
    this.rightPalmAnchor.add(this.rightPalmCrystalRing);

    // 5b. Crown / tiara frost glint (triggers during Tiara Adjustment frozen tug & Victory)
    this.crownSparkMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const crownSparkGeo = new THREE.OctahedronGeometry(0.048, 0);
    this.crownSpark = new THREE.Mesh(crownSparkGeo, this.crownSparkMat);
    this.crownSpark.name = 'MirellaCrownFrostGlint';
    this.crownSpark.position.set(0.06, 0.02, 0.04);
    this.crownSpark.visible = false;
    this.crownAnchor.add(this.crownSpark);

    // 6. Self-Chill rime & frost-flake burst emitter around cloak/shoulders
    this.frostFlakePositions = new Float32Array(FROST_FLAKE_COUNT * 3);
    this.frostFlakePhases = new Float32Array(FROST_FLAKE_COUNT);
    this.frostFlakeRadii = new Float32Array(FROST_FLAKE_COUNT);
    for (let i = 0; i < FROST_FLAKE_COUNT; i++) {
      this.frostFlakePhases[i] = i / FROST_FLAKE_COUNT;
      this.frostFlakeRadii[i] = 0.28 + (i % 5) * 0.095;
    }
    this.frostFlakePosAttr = new THREE.BufferAttribute(this.frostFlakePositions, 3);
    this.frostFlakePosAttr.setUsage(THREE.DynamicDrawUsage);
    const flakeGeo = new THREE.BufferGeometry();
    flakeGeo.setAttribute('position', this.frostFlakePosAttr);
    const flakeTex = getFrostFlakeTexture();
    this.frostFlakeMat = new THREE.PointsMaterial({
      color: 0x7dd3fc,
      map: flakeTex,
      size: flakeTex ? 0.28 : 0.1,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.frostFlakePoints = new THREE.Points(flakeGeo, this.frostFlakeMat);
    this.frostFlakePoints.name = 'MirellaSelfChillFrostEmitter';
    this.frostFlakePoints.visible = false;
    this.frostFlakePoints.frustumCulled = false;
    bundle.root.add(this.frostFlakePoints);

    // 7. Wispy cold-breath particle emitter near face
    this.breathPositions = new Float32Array(COLD_BREATH_COUNT * 3);
    this.breathPhases = new Float32Array(COLD_BREATH_COUNT);
    for (let i = 0; i < COLD_BREATH_COUNT; i++) {
      this.breathPhases[i] = i / COLD_BREATH_COUNT;
    }
    this.breathPosAttr = new THREE.BufferAttribute(this.breathPositions, 3);
    this.breathPosAttr.setUsage(THREE.DynamicDrawUsage);
    const breathGeo = new THREE.BufferGeometry();
    breathGeo.setAttribute('position', this.breathPosAttr);
    const breathTex = getColdBreathTexture();
    this.breathMat = new THREE.PointsMaterial({
      color: 0xe0f2fe,
      map: breathTex,
      size: breathTex ? 0.24 : 0.08,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    this.coldBreathPoints = new THREE.Points(breathGeo, this.breathMat);
    this.coldBreathPoints.name = 'MirellaColdBreathEmitter';
    this.coldBreathPoints.frustumCulled = false;
    bundle.root.add(this.coldBreathPoints);

    bundle.root.updateMatrixWorld(true);
    this.updateEffects(0.016, false, 0, false, 'both');
  }

  public getSelfChillLevel(): number {
    return this.selfChillLevel;
  }

  /**
   * Immediately sets the interpolated Self-Chill level (0 = thawed, 1 = full frost rime).
   * Used for instant respawn thaw or deterministic rig verification.
   */
  public setSelfChillImmediate(level: number): void {
    this.selfChillLevel = Math.max(0, Math.min(1, level));
    this.applySelfChillMaterials(this.selfChillLevel);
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

  public getCrownWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.crownAnchor.getWorldPosition(out);
    return out;
  }

  private applySelfChillMaterials(chill: number): void {
    const handles = this.bundle.selfChillHandles;
    for (let i = 0; i < handles.length; i++) {
      const h = handles[i];
      h.uniforms.uSelfChill.value = chill;
      h.uniforms.uChillTime.value = this.elapsed;

      // Subtle cool color blend (capped low so bright white wolf fur never blows out)
      this._tmpColor.copy(h.baseColor).lerp(this._iceTintTarget, chill * 0.14);
      h.material.color.copy(this._tmpColor);

      // Gentle icy emissive rim sheen that smoothly thaws back to baseEmissive
      this._tmpColor.copy(h.baseEmissive).lerp(this._iceEmissiveTarget, chill);
      h.material.emissive.copy(this._tmpColor);
      h.material.emissiveIntensity = h.baseEmissiveIntensity + chill * 0.22;
    }
  }

  /**
   * Updates Brrr-gitta's interpolated Self-Chill shader/material rime, cloak frost-flake burst,
   * cold breath puffs, tiara glint, and bare-palm frost sparks with zero per-frame heap allocations.
   */
  public updateEffects(
    dt: number,
    selfChillActive: boolean,
    castIntensity: number,
    isDead: boolean,
    castHand: 'left' | 'right' | 'both' = 'both',
    cue: MirellaRigCue = DEFAULT_RIG_CUE
  ): void {
    const safeDt = Math.min(0.08, Math.max(0, dt));
    this.elapsed += safeDt;

    // 1. Smoothly interpolate Self-Chill level (fast freeze onset, smooth natural thaw)
    const targetChill = !isDead && selfChillActive ? 1.0 : 0.0;
    const rate = targetChill > this.selfChillLevel ? CHILL_ONSET_RATE : CHILL_THAW_RATE;
    const delta = targetChill - this.selfChillLevel;
    const step = Math.sign(delta) * Math.min(Math.abs(delta), rate * safeDt);
    this.selfChillLevel = Math.max(0, Math.min(1, this.selfChillLevel + step));

    this.applySelfChillMaterials(this.selfChillLevel);

    // Resolve bone anchor positions in bundle.root space
    this.torsoAnchor.getWorldPosition(this._tmpTorsoWorld);
    this._tmpTorsoLocal.copy(this._tmpTorsoWorld);
    this.bundle.root.worldToLocal(this._tmpTorsoLocal);

    this.breathAnchor.getWorldPosition(this._tmpBreathWorld);
    this._tmpBreathLocal.copy(this._tmpBreathWorld);
    this.bundle.root.worldToLocal(this._tmpBreathLocal);

    const clampedCast = isDead ? 0 : Math.max(0, Math.min(1, castIntensity));
    const breathBurst = isDead ? 0 : Math.max(0, Math.min(1, cue.breathBurst));
    const palmFrostBurst = isDead ? 0 : Math.max(0, Math.min(1, cue.palmFrostBurst));
    const shiverFlakeBurst = isDead ? 0 : Math.max(0, Math.min(1, cue.shiverFlakeBurst));
    const crownGlint = isDead ? 0 : Math.max(0, Math.min(1, cue.crownGlint));
    const castAnticipation = isDead ? 0 : Math.max(0, Math.min(1, cue.castAnticipation));

    // 2. Self-Chill rime / frost-flake burst around cloak & shoulders (also fires on comedic chatter/shake)
    const flakeDrive = Math.max(this.selfChillLevel, shiverFlakeBurst * 0.92);
    const showFrost = !isDead && flakeDrive > 0.015;
    this.frostFlakePoints.visible = showFrost;
    if (showFrost) {
      const swirlSpeed = 1.15 + flakeDrive * 1.1 + clampedCast * 0.65 + shiverFlakeBurst * 1.35;
      const radialBoost = 1.0 + shiverFlakeBurst * 0.28 + clampedCast * 0.14;
      for (let i = 0; i < FROST_FLAKE_COUNT; i++) {
        const cycle = (this.frostFlakePhases[i] + this.elapsed * (0.62 + (i % 3) * 0.12 + shiverFlakeBurst * 0.45)) % 1;
        const angle = i * 2.39996 + this.elapsed * swirlSpeed;
        const radial = this.frostFlakeRadii[i] * (0.75 + cycle * 0.85) * (0.65 + flakeDrive * 0.45) * radialBoost;
        const idx = i * 3;
        this.frostFlakePositions[idx] = this._tmpTorsoLocal.x + Math.cos(angle) * radial;
        this.frostFlakePositions[idx + 1] =
          this._tmpTorsoLocal.y + 0.18 - cycle * 0.84 + Math.sin(angle * 2.0) * 0.065;
        this.frostFlakePositions[idx + 2] = this._tmpTorsoLocal.z + Math.sin(angle) * radial;
      }
      this.frostFlakePosAttr.needsUpdate = true;
      this.frostFlakeMat.opacity = Math.min(
        0.92,
        flakeDrive * (0.68 + Math.sin(this.elapsed * 7.0) * 0.12)
      );
      this.frostFlakeMat.size = 0.22 + flakeDrive * 0.15;
    } else {
      this.frostFlakeMat.opacity = 0;
    }

    // 3. Cold breath puff (subtle periodic exhale in idle, brisk in Self-Chill, surged on comedic exhales)
    const exhalePulse = 0.5 + 0.5 * Math.sin(this.elapsed * (this.selfChillLevel > 0.1 ? 3.8 : 1.7));
    this.coldBreathPoints.visible =
      !isDead && (this.selfChillLevel > 0.05 || breathBurst > 0.05 || exhalePulse > 0.35);
    if (this.coldBreathPoints.visible) {
      const puffSpeed = 0.72 + this.selfChillLevel * 0.55 + breathBurst * 0.75;
      const forwardReach = 0.38 + breathBurst * 0.22;
      for (let i = 0; i < COLD_BREATH_COUNT; i++) {
        const cycle = (this.breathPhases[i] + this.elapsed * puffSpeed) % 1;
        const driftX = Math.sin(i * 1.9 + this.elapsed * 2.2) * (0.04 + cycle * (0.12 + breathBurst * 0.06));
        const idx = i * 3;
        this.breathPositions[idx] = this._tmpBreathLocal.x + driftX;
        this.breathPositions[idx + 1] = this._tmpBreathLocal.y + cycle * (0.22 - breathBurst * 0.06);
        this.breathPositions[idx + 2] = this._tmpBreathLocal.z + 0.06 + cycle * forwardReach;
      }
      this.breathPosAttr.needsUpdate = true;
      this.breathMat.opacity = Math.min(
        0.82,
        (0.16 + this.selfChillLevel * 0.42 + breathBurst * 0.48) *
          (breathBurst > 0.1 ? 0.85 + exhalePulse * 0.15 : 0.55 + exhalePulse * 0.45)
      );
      this.breathMat.size = 0.18 + this.selfChillLevel * 0.12 + breathBurst * 0.14;
    } else {
      this.breathMat.opacity = 0;
    }

    // 4. Bare-palm crystalline frost casting glints + crystallization burst rings
    const shimmerFreq = castAnticipation > 0.1 ? 26.0 : 15.0;
    const shimmerL = 0.9 + Math.sin(this.elapsed * shimmerFreq) * 0.16;
    const shimmerR = 0.9 + Math.cos(this.elapsed * shimmerFreq) * 0.16;
    const castLeft = castHand === 'right' ? clampedCast * 0.28 : clampedCast;
    const castRight = castHand === 'left' ? clampedCast * 0.28 : clampedCast;
    const burstLeft = cue.palmFrostHand === 'right' ? 0 : palmFrostBurst;
    const burstRight = cue.palmFrostHand === 'left' ? 0 : palmFrostBurst;

    const leftWeight = Math.max(castLeft, burstLeft * 1.05);
    const rightWeight = Math.max(castRight, burstRight * 1.05);

    this.leftPalmSpark.visible = !isDead && (leftWeight > 0.08 || this.selfChillLevel > 0.15);
    this.rightPalmSpark.visible = !isDead && (rightWeight > 0.08 || this.selfChillLevel > 0.15);

    // During cast anticipation, tighten & pulse core before release flare
    const anticipationTighten = 1.0 - castAnticipation * 0.22;
    this.leftPalmSpark.scale.setScalar(
      (0.35 + leftWeight * 1.38 + this.selfChillLevel * 0.35) * anticipationTighten * shimmerL
    );
    this.rightPalmSpark.scale.setScalar(
      (0.35 + rightWeight * 1.38 + this.selfChillLevel * 0.35) * anticipationTighten * shimmerR
    );
    const spinRate = 3.8 + (clampedCast + palmFrostBurst + castAnticipation) * 5.2;
    this.leftPalmSpark.rotation.y += safeDt * spinRate;
    this.leftPalmSpark.rotation.z += safeDt * (spinRate * 0.45);
    this.rightPalmSpark.rotation.y -= safeDt * spinRate;
    this.rightPalmSpark.rotation.z -= safeDt * (spinRate * 0.45);

    this.leftPalmSparkMat.opacity = Math.min(
      0.96,
      0.24 + leftWeight * 0.7 + this.selfChillLevel * 0.18
    );
    this.rightPalmSparkMat.opacity = Math.min(
      0.96,
      0.24 + rightWeight * 0.7 + this.selfChillLevel * 0.18
    );

    const ringLeft = Math.max(castLeft * (1 - castAnticipation * 0.6), burstLeft);
    const ringRight = Math.max(castRight * (1 - castAnticipation * 0.6), burstRight);
    this.leftPalmCrystalRing.visible = !isDead && ringLeft > 0.25;
    this.rightPalmCrystalRing.visible = !isDead && ringRight > 0.25;
    if (this.leftPalmCrystalRing.visible) {
      this.leftPalmCrystalRing.scale.setScalar(0.65 + ringLeft * 1.15);
      this.leftPalmCrystalRing.rotation.z += safeDt * 4.5;
    }
    if (this.rightPalmCrystalRing.visible) {
      this.rightPalmCrystalRing.scale.setScalar(0.65 + ringRight * 1.15);
      this.rightPalmCrystalRing.rotation.z -= safeDt * 4.5;
    }
    this.palmCrystalRingMat.opacity = Math.min(0.85, Math.max(ringLeft, ringRight) * 0.78);

    // 5. Crown / tiara frost glint
    this.crownSpark.visible = !isDead && crownGlint > 0.05;
    if (this.crownSpark.visible) {
      const glintPulse = 0.85 + Math.sin(this.elapsed * 22.0) * 0.22;
      this.crownSpark.scale.setScalar((0.5 + crownGlint * 1.15) * glintPulse);
      this.crownSpark.rotation.y += safeDt * 5.2;
      this.crownSparkMat.opacity = Math.min(0.95, crownGlint * 0.9);
    } else {
      this.crownSparkMat.opacity = 0;
    }

    // 6. Royal Silver Teacup (visible ONLY while `royal_tea_service` comedic idle is active)
    this.teacupGroup.visible = !isDead && Boolean(cue.showTeacup);
  }
}
