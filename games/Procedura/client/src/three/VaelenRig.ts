import * as THREE from 'three';
import { AssetManager, HERO_WEAPON_PROP_URLS, VaelenInstanceBundle } from './AssetManager';
import { buildSalveJarMesh } from './HeroAbilityMeshes';

const HAT_EMBER_COUNT = 16;
const PONCHO_SMOKE_COUNT = 22;
const REHEAL_MIST_COUNT = 26;

let cachedEmberTex: THREE.Texture | null = null;
let cachedSmokeTex: THREE.Texture | null = null;
let cachedMistTex: THREE.Texture | null = null;

function createRadialParticleTexture(stops: Array<[number, string]>): THREE.Texture | null {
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

function getEmberTexture(): THREE.Texture | null {
  if (!cachedEmberTex) {
    cachedEmberTex = createRadialParticleTexture([
      [0, 'rgba(255, 250, 210, 1.0)'],
      [0.35, 'rgba(251, 146, 60, 0.9)'],
      [0.75, 'rgba(234, 88, 12, 0.4)'],
      [1, 'rgba(234, 88, 12, 0)'],
    ]);
  }
  return cachedEmberTex;
}

function getSmokeTexture(): THREE.Texture | null {
  if (!cachedSmokeTex) {
    cachedSmokeTex = createRadialParticleTexture([
      [0, 'rgba(210, 195, 180, 0.72)'],
      [0.45, 'rgba(130, 118, 110, 0.42)'],
      [1, 'rgba(70, 62, 58, 0)'],
    ]);
  }
  return cachedSmokeTex;
}

function getMistTexture(): THREE.Texture | null {
  if (!cachedMistTex) {
    cachedMistTex = createRadialParticleTexture([
      [0, 'rgba(240, 253, 244, 0.95)'],
      [0.4, 'rgba(74, 222, 128, 0.75)'],
      [0.75, 'rgba(250, 204, 21, 0.35)'],
      [1, 'rgba(34, 197, 94, 0)'],
    ]);
  }
  return cachedMistTex;
}

/**
 * Owns Abuelo's bone-anchored comedic VFX and hand sockets with zero per-frame allocations:
 * - Flickering ember/flame emitter anchored to his crooked hat tip (`HeadTop_End` / `Head` offset)
 * - Subtle smoldering ash/smoke puffs from `Spine2` (Andean poncho shoulders), intensifying with Self-Burn stacks
 * - World-space `RightHand` & `LeftHand` muzzle anchors + glowing bare-handed cast sparks
 * - Optional empty `RightHand` prop socket hook for future weapon/staff attachments
 * - Cool-green/gold herbal mist during Cooling Salve (`reheal_salve`)
 */
export class VaelenRig {
  public readonly bundle: VaelenInstanceBundle;
  public readonly hatAnchor: THREE.Object3D;
  public readonly ponchoAnchor: THREE.Object3D;
  public readonly rightHandMuzzle: THREE.Object3D;
  public readonly leftHandMuzzle: THREE.Object3D;
  public readonly rightHandPropSocket: THREE.Group;
  public readonly salveJarProp: THREE.Group;

  public readonly hatEmberPoints: THREE.Points;
  public readonly ponchoSmokePoints: THREE.Points;
  public readonly rehealMistPoints: THREE.Points;

  private readonly hatCoreMesh: THREE.Mesh;
  private readonly hatCoreMat: THREE.MeshBasicMaterial;
  private readonly rightPalmSpark: THREE.Mesh;
  private readonly leftPalmSpark: THREE.Mesh;
  private readonly palmSparkMat: THREE.MeshBasicMaterial;

  // Pre-allocated particle attribute buffers (zero per-frame heap allocations)
  private readonly hatPositions: Float32Array;
  private readonly hatPosAttr: THREE.BufferAttribute;
  private readonly hatPhases: Float32Array;
  private readonly hatMat: THREE.PointsMaterial;

  private readonly smokePositions: Float32Array;
  private readonly smokePosAttr: THREE.BufferAttribute;
  private readonly smokePhases: Float32Array;
  private readonly smokeSides: Float32Array;
  private readonly smokeMat: THREE.PointsMaterial;

  private readonly mistPositions: Float32Array;
  private readonly mistPosAttr: THREE.BufferAttribute;
  private readonly mistPhases: Float32Array;
  private readonly mistMat: THREE.PointsMaterial;

  // Pre-allocated scratch math objects (strictly zero per-frame GC)
  private readonly _tmpHatWorld = new THREE.Vector3();
  private readonly _tmpHatLocal = new THREE.Vector3();
  private readonly _tmpPonchoWorld = new THREE.Vector3();
  private readonly _tmpPonchoLocal = new THREE.Vector3();

  private elapsed = 0;

  constructor(bundle: VaelenInstanceBundle) {
    this.bundle = bundle;

    // 1. Hat-tip anchor (`mixamorig:HeadTop_End` preferred, `Head` + [0, 0.32, 0] fallback)
    this.hatAnchor = new THREE.Object3D();
    this.hatAnchor.name = 'VaelenHatTipAnchor';
    if (bundle.headTopBone) {
      this.hatAnchor.position.set(0, 0.03, 0);
      bundle.headTopBone.add(this.hatAnchor);
    } else if (bundle.bones.head) {
      this.hatAnchor.position.set(0, 0.32, 0);
      bundle.bones.head.add(this.hatAnchor);
    } else {
      this.hatAnchor.position.set(0, 1.62, 0);
      bundle.modelRoot.add(this.hatAnchor);
    }

    // Subtle glowing ember core sitting right on the smoldering hat tip
    this.hatCoreMat = new THREE.MeshBasicMaterial({
      color: 0xff9f1c,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.hatCoreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), this.hatCoreMat);
    this.hatCoreMesh.name = 'VaelenHatTipEmberCore';
    this.hatAnchor.add(this.hatCoreMesh);

    // 2. Poncho shoulder anchor (`Spine2` preferred, `Spine1` fallback)
    this.ponchoAnchor = new THREE.Object3D();
    this.ponchoAnchor.name = 'VaelenPonchoShoulderAnchor';
    const torsoBone = bundle.bones.spine2 ?? bundle.bones.spine1 ?? bundle.bones.spine;
    if (torsoBone) {
      this.ponchoAnchor.position.set(0, 0.08, -0.02);
      torsoBone.add(this.ponchoAnchor);
    } else {
      this.ponchoAnchor.position.set(0, 1.15, 0);
      bundle.modelRoot.add(this.ponchoAnchor);
    }

    // 3. Hand muzzles + bare-handed glowing cast sparks + optional RightHand prop socket hook
    this.rightHandMuzzle = new THREE.Object3D();
    this.rightHandMuzzle.name = 'VaelenRightHandMuzzle';
    this.rightHandPropSocket = new THREE.Group();
    this.rightHandPropSocket.name = 'VaelenRightHandPropSocket';

    if (bundle.bones.rightHand) {
      this.rightHandMuzzle.position.set(0, 0.09, 0.03);
      bundle.bones.rightHand.add(this.rightHandMuzzle, this.rightHandPropSocket);
    } else {
      this.rightHandMuzzle.position.set(-0.35, 1.0, 0.25);
      bundle.modelRoot.add(this.rightHandMuzzle, this.rightHandPropSocket);
    }

    // Mount 3D Cooling Salve Jar onto RightHand prop socket (visible during reheal_salve)
    this.salveJarProp = AssetManager.getInstance().mountHeroWeaponProp(
      this.rightHandPropSocket,
      HERO_WEAPON_PROP_URLS.salve_jar,
      buildSalveJarMesh,
      { targetSize: 0.34, position: [0, 0.05, 0.03] }
    );
    this.salveJarProp.name = 'VaelenSalveJarProp';
    this.salveJarProp.visible = false;

    this.leftHandMuzzle = new THREE.Object3D();
    this.leftHandMuzzle.name = 'VaelenLeftHandMuzzle';
    if (bundle.bones.leftHand) {
      this.leftHandMuzzle.position.set(0, 0.09, 0.03);
      bundle.bones.leftHand.add(this.leftHandMuzzle);
    } else {
      this.leftHandMuzzle.position.set(0.35, 1.0, 0.25);
      bundle.modelRoot.add(this.leftHandMuzzle);
    }

    this.palmSparkMat = new THREE.MeshBasicMaterial({
      color: 0xfdba74,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sparkGeo = new THREE.OctahedronGeometry(0.055, 0);
    this.rightPalmSpark = new THREE.Mesh(sparkGeo, this.palmSparkMat);
    this.leftPalmSpark = new THREE.Mesh(sparkGeo, this.palmSparkMat);
    this.rightHandMuzzle.add(this.rightPalmSpark);
    this.leftHandMuzzle.add(this.leftPalmSpark);

    // 4. Hat-tip flame/ember particle emitter (positions updated in bundle.root space for clean upward drift)
    this.hatPositions = new Float32Array(HAT_EMBER_COUNT * 3);
    this.hatPhases = new Float32Array(HAT_EMBER_COUNT);
    for (let i = 0; i < HAT_EMBER_COUNT; i++) {
      this.hatPhases[i] = i / HAT_EMBER_COUNT;
    }
    this.hatPosAttr = new THREE.BufferAttribute(this.hatPositions, 3);
    this.hatPosAttr.setUsage(THREE.DynamicDrawUsage);
    const hatGeo = new THREE.BufferGeometry();
    hatGeo.setAttribute('position', this.hatPosAttr);
    const emberTex = getEmberTexture();
    this.hatMat = new THREE.PointsMaterial({
      color: 0xffa94d,
      map: emberTex,
      size: emberTex ? 0.22 : 0.09,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.hatEmberPoints = new THREE.Points(hatGeo, this.hatMat);
    this.hatEmberPoints.name = 'VaelenHatEmberEmitter';
    this.hatEmberPoints.frustumCulled = false;
    bundle.root.add(this.hatEmberPoints);

    // 5. Poncho ash/smoke & self-burn ember emitter
    this.smokePositions = new Float32Array(PONCHO_SMOKE_COUNT * 3);
    this.smokePhases = new Float32Array(PONCHO_SMOKE_COUNT);
    this.smokeSides = new Float32Array(PONCHO_SMOKE_COUNT);
    for (let i = 0; i < PONCHO_SMOKE_COUNT; i++) {
      this.smokePhases[i] = i / PONCHO_SMOKE_COUNT;
      this.smokeSides[i] = i % 2 === 0 ? 1 : -1;
    }
    this.smokePosAttr = new THREE.BufferAttribute(this.smokePositions, 3);
    this.smokePosAttr.setUsage(THREE.DynamicDrawUsage);
    const smokeGeo = new THREE.BufferGeometry();
    smokeGeo.setAttribute('position', this.smokePosAttr);
    const smokeTex = getSmokeTexture();
    this.smokeMat = new THREE.PointsMaterial({
      color: 0xb8aca2,
      map: smokeTex,
      size: smokeTex ? 0.28 : 0.11,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.ponchoSmokePoints = new THREE.Points(smokeGeo, this.smokeMat);
    this.ponchoSmokePoints.name = 'VaelenPonchoSmokeEmitter';
    this.ponchoSmokePoints.frustumCulled = false;
    bundle.root.add(this.ponchoSmokePoints);

    // 6. Cooling Salve herbal mist emitter (cool-green / gold)
    this.mistPositions = new Float32Array(REHEAL_MIST_COUNT * 3);
    this.mistPhases = new Float32Array(REHEAL_MIST_COUNT);
    for (let i = 0; i < REHEAL_MIST_COUNT; i++) {
      this.mistPhases[i] = (i / REHEAL_MIST_COUNT) * Math.PI * 2;
    }
    this.mistPosAttr = new THREE.BufferAttribute(this.mistPositions, 3);
    this.mistPosAttr.setUsage(THREE.DynamicDrawUsage);
    const mistGeo = new THREE.BufferGeometry();
    mistGeo.setAttribute('position', this.mistPosAttr);
    const mistTex = getMistTexture();
    this.mistMat = new THREE.PointsMaterial({
      color: 0x6ee7b7,
      map: mistTex,
      size: mistTex ? 0.34 : 0.13,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.rehealMistPoints = new THREE.Points(mistGeo, this.mistMat);
    this.rehealMistPoints.name = 'VaelenRehealMistEmitter';
    this.rehealMistPoints.visible = false;
    this.rehealMistPoints.frustumCulled = false;
    bundle.root.add(this.rehealMistPoints);

    bundle.root.updateMatrixWorld(true);
    this.updateEffects(0.016, 0, false, 0, false);
  }

  /**
   * Writes the world-space position of Abuelo's RightHand or LeftHand muzzle anchor into `out`.
   * Zero per-frame allocations.
   */
  public getHandWorldPosition(side: 'right' | 'left', out: THREE.Vector3): THREE.Vector3 {
    const anchor = side === 'left' ? this.leftHandMuzzle : this.rightHandMuzzle;
    anchor.getWorldPosition(out);
    return out;
  }

  /**
   * Writes the world-space position of Abuelo's hat-tip flame anchor into `out`.
   */
  public getHatTipWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.hatAnchor.getWorldPosition(out);
    return out;
  }

  /**
   * Updates bone-anchored hat-tip flame, poncho ash/smoke, self-burn flare, palm cast sparks,
   * and Cooling Salve herbal mist with strictly zero heap allocations.
   */
  public updateEffects(
    dt: number,
    selfBurnStacks: number,
    rehealActive: boolean,
    castIntensity: number,
    isDead: boolean,
    showSalveJar = false
  ): void {
    const safeDt = Math.min(0.08, Math.max(0, dt));
    this.elapsed += safeDt;

    this.salveJarProp.visible = !isDead && showSalveJar;

    const burnLevel = isDead ? 0 : Math.max(0, Math.min(3, selfBurnStacks));

    // Resolve hat-tip and poncho shoulder coordinates in bundle.root local space
    this.hatAnchor.getWorldPosition(this._tmpHatWorld);
    this._tmpHatLocal.copy(this._tmpHatWorld);
    this.bundle.root.worldToLocal(this._tmpHatLocal);

    this.ponchoAnchor.getWorldPosition(this._tmpPonchoWorld);
    this._tmpPonchoLocal.copy(this._tmpPonchoWorld);
    this.bundle.root.worldToLocal(this._tmpPonchoLocal);

    // 1. Hat-tip ember core flicker (dims to soot when dead)
    const flicker = 0.85 + Math.sin(this.elapsed * 14.3) * 0.18 + Math.cos(this.elapsed * 23.1) * 0.1;
    const hatScale = isDead ? 0.2 : (0.9 + burnLevel * 0.32) * flicker;
    this.hatCoreMesh.scale.setScalar(hatScale);
    this.hatCoreMat.opacity = isDead ? 0.15 : Math.min(1, 0.72 + burnLevel * 0.1);
    this.hatCoreMesh.visible = !isDead;

    // Update hat-tip rising flames / death soot puff
    const riseHeight = isDead ? 0.55 : 0.36 + burnLevel * 0.14;
    const riseSpeed = isDead ? 0.45 : 1.15 + burnLevel * 0.38;
    for (let i = 0; i < HAT_EMBER_COUNT; i++) {
      const cycle = (this.hatPhases[i] + this.elapsed * riseSpeed) % 1;
      const angle = i * 2.39996 + this.elapsed * 2.8;
      const spread = (0.035 + cycle * (isDead ? 0.14 : 0.085 + burnLevel * 0.03));
      const idx = i * 3;
      this.hatPositions[idx] = this._tmpHatLocal.x + Math.cos(angle) * spread;
      this.hatPositions[idx + 1] = this._tmpHatLocal.y + cycle * riseHeight;
      this.hatPositions[idx + 2] = this._tmpHatLocal.z + Math.sin(angle) * spread;
    }
    this.hatPosAttr.needsUpdate = true;
    this.hatMat.color.setHex(isDead ? 0x7a736e : burnLevel >= 2 ? 0xff6b1a : 0xffa94d);
    this.hatMat.opacity = isDead ? 0.42 : Math.min(0.98, 0.75 + burnLevel * 0.08);
    this.hatMat.size = isDead ? 0.28 : 0.21 + burnLevel * 0.04;

    // 2. Poncho shoulder ash / panicked Self-Burn smoke & ember swirl
    const smokeSpeed = 0.45 + burnLevel * 0.45;
    const smokeHeight = 0.38 + burnLevel * 0.24;
    for (let i = 0; i < PONCHO_SMOKE_COUNT; i++) {
      const cycle = (this.smokePhases[i] + this.elapsed * smokeSpeed) % 1;
      const side = this.smokeSides[i];
      const swirlAngle = this.elapsed * (1.2 + burnLevel * 0.8) + i * 1.15;
      const baseShoulderX = side * (0.24 + (i % 3) * 0.04);
      const radialSpread = burnLevel > 0 ? 0.16 + cycle * (0.18 + burnLevel * 0.06) : 0.07 + cycle * 0.12;
      const idx = i * 3;
      this.smokePositions[idx] =
        this._tmpPonchoLocal.x + baseShoulderX + Math.cos(swirlAngle) * radialSpread;
      this.smokePositions[idx + 1] =
        this._tmpPonchoLocal.y - 0.08 + cycle * smokeHeight;
      this.smokePositions[idx + 2] =
        this._tmpPonchoLocal.z + Math.sin(swirlAngle) * radialSpread;
    }
    this.smokePosAttr.needsUpdate = true;
    if (burnLevel > 0) {
      this.smokeMat.color.setHex(burnLevel >= 2 ? 0xff7b29 : 0xf59e0b);
      this.smokeMat.opacity = Math.min(0.86, 0.46 + burnLevel * 0.14);
      this.smokeMat.size = 0.29 + burnLevel * 0.06;
    } else {
      this.smokeMat.color.setHex(0xb8aca2);
      this.smokeMat.opacity = isDead ? 0.22 : 0.26;
      this.smokeMat.size = 0.24;
    }

    // 3. Bare-handed palm cast sparks
    const clampedCast = isDead ? 0 : Math.max(0, Math.min(1, castIntensity));
    const rightScale = (0.75 + clampedCast * 1.35) * (0.92 + Math.sin(this.elapsed * 16) * 0.12);
    const leftScale = (0.35 + clampedCast * 1.45) * (0.92 + Math.cos(this.elapsed * 14) * 0.12);
    this.rightPalmSpark.visible = !isDead;
    this.leftPalmSpark.visible = !isDead && clampedCast > 0.15;
    this.rightPalmSpark.scale.setScalar(rightScale);
    this.leftPalmSpark.scale.setScalar(leftScale);
    this.palmSparkMat.opacity = 0.38 + clampedCast * 0.58;

    // 4. Cooling Salve soothing cool-green/gold herbal mist
    this.rehealMistPoints.visible = !isDead && rehealActive;
    if (this.rehealMistPoints.visible) {
      for (let i = 0; i < REHEAL_MIST_COUNT; i++) {
        const phase = this.mistPhases[i] + this.elapsed * 2.6;
        const heightCycle = ((i / REHEAL_MIST_COUNT) + this.elapsed * 0.72) % 1;
        const radius = 0.42 + Math.sin(phase * 2.0) * 0.14;
        const idx = i * 3;
        this.mistPositions[idx] = Math.cos(phase) * radius;
        this.mistPositions[idx + 1] = 0.25 + heightCycle * 1.35;
        this.mistPositions[idx + 2] = Math.sin(phase) * radius;
      }
      this.mistPosAttr.needsUpdate = true;
      this.mistMat.opacity = 0.72 + Math.sin(this.elapsed * 7.5) * 0.14;
    } else {
      this.mistMat.opacity = 0;
    }
  }
}
