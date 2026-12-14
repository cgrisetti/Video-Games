import * as THREE from 'three';
import { AssetManager, BEDPANIA_TARGET_HEIGHT, BedpaniaInstanceBundle, HERO_WEAPON_PROP_URLS } from './AssetManager';
import { buildBrassBedpanMesh } from './HeroAbilityMeshes';

/**
 * Calibrated nameplate height above Sister Bedpania's starched nurse's cap:
 * - Normalized world-space height: 2.38 units (HeadTop_End ≈ 2.371 units)
 * - Clearance: +0.74 units (cleanly sits between Brrr-gitta's 3.08 and Fungalina's 3.18)
 */
export const BEDPANIA_NAMEPLATE_Y = 3.12;

const HICCUP_BUBBLE_COUNT = 22;
const AURA_MOTE_COUNT = 16;

const PULSE_ONSET_RATE = 8.0;
const PULSE_DECAY_RATE = 2.4;

let cachedBubbleTex: THREE.Texture | null = null;
let cachedAuraMoteTex: THREE.Texture | null = null;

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

function getBubbleTexture(): THREE.Texture | null {
  if (!cachedBubbleTex) {
    cachedBubbleTex = createRadialTexture([
      [0, 'rgba(255, 255, 255, 1.0)'],
      [0.35, 'rgba(94, 234, 212, 0.92)'],
      [0.72, 'rgba(251, 191, 36, 0.45)'],
      [1, 'rgba(20, 184, 166, 0)'],
    ]);
  }
  return cachedBubbleTex;
}

function getAuraMoteTexture(): THREE.Texture | null {
  if (!cachedAuraMoteTex) {
    cachedAuraMoteTex = createRadialTexture([
      [0, 'rgba(236, 253, 245, 0.92)'],
      [0.45, 'rgba(52, 211, 153, 0.55)'],
      [1, 'rgba(16, 185, 129, 0)'],
    ]);
  }
  return cachedAuraMoteTex;
}

/**
 * Owns Sister Bedpania's bone-anchored sockets, Tonic Hiccups shader/bubble burst VFX,
 * and subtle passive triage-aura healing motes:
 * - `leftHandSocket` / `rightHandSocket` + palm anchors for projectile/poultice/bandage cast origins
 * - `torsoAnchor` (`Spine2`) for triage aura & hiccup pulse center
 * - `crownAnchor` (`HeadTop_End`) for nameplate alignment
 * - `mouthAnchor` (`headfront`) for comedic tonic bubble pops on 3-stack hiccups
 */
export class BedpaniaRig {
  public readonly bundle: BedpaniaInstanceBundle;
  public readonly leftHandSocket: THREE.Group;
  public readonly rightHandSocket: THREE.Group;
  public readonly bedpanProp: THREE.Group;
  public readonly leftPalmAnchor: THREE.Object3D;
  public readonly rightPalmAnchor: THREE.Object3D;
  public readonly torsoAnchor: THREE.Object3D;
  public readonly crownAnchor: THREE.Object3D;
  public readonly mouthAnchor: THREE.Object3D;

  public readonly hiccupBubblePoints: THREE.Points;
  public readonly auraMotePoints: THREE.Points;
  public readonly leftPalmSpark: THREE.Mesh;
  public readonly rightPalmSpark: THREE.Mesh;

  private readonly palmSparkMat: THREE.MeshBasicMaterial;
  private readonly bubblePositions: Float32Array;
  private readonly bubblePosAttr: THREE.BufferAttribute;
  private readonly bubblePhases: Float32Array;
  private readonly bubbleAngles: Float32Array;
  private readonly bubbleMat: THREE.PointsMaterial;

  private readonly motePositions: Float32Array;
  private readonly motePosAttr: THREE.BufferAttribute;
  private readonly motePhases: Float32Array;
  private readonly moteMat: THREE.PointsMaterial;

  private readonly _tmpMouthWorld = new THREE.Vector3();
  private readonly _tmpMouthLocal = new THREE.Vector3();
  private readonly _tmpTorsoWorld = new THREE.Vector3();
  private readonly _tmpTorsoLocal = new THREE.Vector3();
  private readonly _tonicTintTarget = new THREE.Color(0xdcfce7);
  private readonly _tonicEmissiveTarget = new THREE.Color(0x2dd4bf);

  private hiccupLevel = 0;
  private elapsed = 0;

  constructor(bundle: BedpaniaInstanceBundle) {
    this.bundle = bundle;

    if (!bundle.bones.leftHand && !bundle.bones.rightHand) {
      throw new Error(
        '[BedpaniaRig] Missing LeftHand and RightHand bones on Sister Bedpania skeleton.'
      );
    }

    // 1. Left & right hand sockets
    this.leftHandSocket = new THREE.Group();
    this.leftHandSocket.name = 'BedpaniaLeftHandSocket';
    this.leftPalmAnchor = new THREE.Object3D();
    this.leftPalmAnchor.name = 'BedpaniaLeftPalmAnchor';
    this.leftPalmAnchor.position.set(0, 0.085, 0.03);
    this.leftHandSocket.add(this.leftPalmAnchor);
    if (bundle.bones.leftHand) {
      bundle.bones.leftHand.add(this.leftHandSocket);
    } else {
      this.leftHandSocket.position.set(0.58, 1.28, 0.1);
      bundle.modelRoot.add(this.leftHandSocket);
    }

    this.rightHandSocket = new THREE.Group();
    this.rightHandSocket.name = 'BedpaniaRightHandSocket';
    this.rightPalmAnchor = new THREE.Object3D();
    this.rightPalmAnchor.name = 'BedpaniaRightPalmAnchor';
    this.rightPalmAnchor.position.set(0, 0.085, 0.03);
    this.rightHandSocket.add(this.rightPalmAnchor);
    if (bundle.bones.rightHand) {
      bundle.bones.rightHand.add(this.rightHandSocket);
    } else {
      this.rightHandSocket.position.set(-0.58, 1.28, 0.1);
      bundle.modelRoot.add(this.rightHandSocket);
    }

    // Antique Brass Bedpan socketed on RightHand (swung on E Bedside Manner / victory)
    this.bedpanProp = AssetManager.getInstance().mountHeroWeaponProp(
      this.rightHandSocket,
      HERO_WEAPON_PROP_URLS.brass_bedpan,
      buildBrassBedpanMesh,
      { targetSize: 0.72, position: [0, 0.06, 0.04], rotation: [0.15, 0, -Math.PI * 0.45] }
    );
    this.bedpanProp.name = 'BedpaniaBrassBedpanProp';
    this.bedpanProp.visible = false;

    // 2. Torso anchor (`Spine2` preferred)
    this.torsoAnchor = new THREE.Object3D();
    this.torsoAnchor.name = 'BedpaniaTorsoAnchor';
    const torsoBone = bundle.bones.spine2 ?? bundle.bones.spine1 ?? bundle.bones.spine;
    if (torsoBone) {
      this.torsoAnchor.position.set(0, 0.04, 0);
      torsoBone.add(this.torsoAnchor);
    } else {
      this.torsoAnchor.position.set(0, BEDPANIA_TARGET_HEIGHT * 0.65, 0);
      bundle.modelRoot.add(this.torsoAnchor);
    }

    // 3. Crown anchor (`HeadTop_End` preferred)
    this.crownAnchor = new THREE.Object3D();
    this.crownAnchor.name = 'BedpaniaCrownAnchor';
    if (bundle.headTopBone) {
      this.crownAnchor.position.set(0, 0.015, 0);
      bundle.headTopBone.add(this.crownAnchor);
    } else if (bundle.bones.head) {
      this.crownAnchor.position.set(0, 0.24, 0);
      bundle.bones.head.add(this.crownAnchor);
    } else {
      this.crownAnchor.position.set(0, BEDPANIA_TARGET_HEIGHT, 0);
      bundle.modelRoot.add(this.crownAnchor);
    }

    // 4. Mouth anchor (`headfront` preferred) for comedic Tonic Hiccups bubbles
    this.mouthAnchor = new THREE.Object3D();
    this.mouthAnchor.name = 'BedpaniaMouthAnchor';
    if (bundle.headFrontNode) {
      this.mouthAnchor.position.set(0, -0.02, 0.04);
      bundle.headFrontNode.add(this.mouthAnchor);
    } else if (bundle.bones.head) {
      this.mouthAnchor.position.set(0, 0.02, 0.18);
      bundle.bones.head.add(this.mouthAnchor);
    } else {
      this.mouthAnchor.position.set(0, BEDPANIA_TARGET_HEIGHT * 0.8, 0.16);
      bundle.modelRoot.add(this.mouthAnchor);
    }

    // 5. Casting palm sparks
    this.palmSparkMat = new THREE.MeshBasicMaterial({
      color: 0x5eead4,
      transparent: true,
      opacity: 0.12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sparkGeo = new THREE.OctahedronGeometry(0.055, 0);
    this.leftPalmSpark = new THREE.Mesh(sparkGeo, this.palmSparkMat);
    this.leftPalmSpark.name = 'BedpaniaLeftPalmSpark';
    this.leftPalmAnchor.add(this.leftPalmSpark);

    this.rightPalmSpark = new THREE.Mesh(sparkGeo, this.palmSparkMat);
    this.rightPalmSpark.name = 'BedpaniaRightPalmSpark';
    this.rightPalmAnchor.add(this.rightPalmSpark);

    // 6. Tonic Hiccups bubble & sparkle pop burst
    this.bubblePositions = new Float32Array(HICCUP_BUBBLE_COUNT * 3);
    this.bubblePhases = new Float32Array(HICCUP_BUBBLE_COUNT);
    this.bubbleAngles = new Float32Array(HICCUP_BUBBLE_COUNT);
    for (let i = 0; i < HICCUP_BUBBLE_COUNT; i++) {
      this.bubblePhases[i] = i / HICCUP_BUBBLE_COUNT;
      this.bubbleAngles[i] = (i * 2.39996) % (Math.PI * 2);
    }
    const bubbleGeo = new THREE.BufferGeometry();
    this.bubblePosAttr = new THREE.BufferAttribute(this.bubblePositions, 3);
    bubbleGeo.setAttribute('position', this.bubblePosAttr);
    this.bubbleMat = new THREE.PointsMaterial({
      size: 0.24,
      map: getBubbleTexture(),
      color: 0x5eead4,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.hiccupBubblePoints = new THREE.Points(bubbleGeo, this.bubbleMat);
    this.hiccupBubblePoints.name = 'BedpaniaHiccupBubbles';
    this.hiccupBubblePoints.frustumCulled = false;
    this.hiccupBubblePoints.visible = false;
    bundle.root.add(this.hiccupBubblePoints);

    // 7. Gentle passive triage healing aura motes
    this.motePositions = new Float32Array(AURA_MOTE_COUNT * 3);
    this.motePhases = new Float32Array(AURA_MOTE_COUNT);
    for (let i = 0; i < AURA_MOTE_COUNT; i++) {
      this.motePhases[i] = i / AURA_MOTE_COUNT;
    }
    const moteGeo = new THREE.BufferGeometry();
    this.motePosAttr = new THREE.BufferAttribute(this.motePositions, 3);
    moteGeo.setAttribute('position', this.motePosAttr);
    this.moteMat = new THREE.PointsMaterial({
      size: 0.16,
      map: getAuraMoteTexture(),
      color: 0x6ee7b7,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.auraMotePoints = new THREE.Points(moteGeo, this.moteMat);
    this.auraMotePoints.name = 'BedpaniaAuraMotes';
    this.auraMotePoints.frustumCulled = false;
    bundle.root.add(this.auraMotePoints);
  }

  public getHiccupLevel(): number {
    return this.hiccupLevel;
  }

  public getHandWorldPosition(side: 'left' | 'right', target: THREE.Vector3): THREE.Vector3 {
    const anchor = side === 'left' ? this.leftPalmAnchor : this.rightPalmAnchor;
    anchor.updateWorldMatrix(true, false);
    return anchor.getWorldPosition(target);
  }

  public getTorsoWorldPosition(target: THREE.Vector3): THREE.Vector3 {
    this.torsoAnchor.updateWorldMatrix(true, false);
    return this.torsoAnchor.getWorldPosition(target);
  }

  public getCrownWorldPosition(target: THREE.Vector3): THREE.Vector3 {
    this.crownAnchor.updateWorldMatrix(true, false);
    return this.crownAnchor.getWorldPosition(target);
  }

  public updateVfx(
    dt: number,
    opts: {
      hiccupActive: boolean;
      hiccupStacks: number;
      castGlow: number;
      isDead: boolean;
      showBedpan?: boolean;
    }
  ): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.elapsed += safeDt;
    this.bedpanProp.visible = !opts.isDead && Boolean(opts.showBedpan);

    const targetPulse = opts.isDead
      ? 0
      : opts.hiccupActive
        ? 1.0
        : opts.hiccupStacks >= 2
          ? 0.28
          : 0;
    const rate = targetPulse > this.hiccupLevel ? PULSE_ONSET_RATE : PULSE_DECAY_RATE;
    this.hiccupLevel += (targetPulse - this.hiccupLevel) * Math.min(1, safeDt * rate);
    if (this.hiccupLevel < 0.002 && targetPulse === 0) {
      this.hiccupLevel = 0;
    }

    // Update Tonic Hiccups shader/material uniforms cleanly without blowing out white apron
    for (const h of this.bundle.tonicHandles) {
      h.uniforms.uHiccupPulse.value = this.hiccupLevel;
      h.uniforms.uTonicTime.value = this.elapsed;
      h.material.color.copy(h.baseColor).lerp(this._tonicTintTarget, this.hiccupLevel * 0.14);
      h.material.emissive
        .copy(h.baseEmissive)
        .lerp(this._tonicEmissiveTarget, this.hiccupLevel * 0.42);
      h.material.emissiveIntensity = h.baseEmissiveIntensity + this.hiccupLevel * 0.22;
    }

    // Casting palm sparks
    const glow = opts.isDead ? 0 : Math.max(0.08, opts.castGlow);
    this.palmSparkMat.opacity = Math.min(0.95, glow);
    const sparkScale = 0.65 + glow * 1.1;
    this.leftPalmSpark.scale.setScalar(sparkScale);
    this.rightPalmSpark.scale.setScalar(sparkScale);
    this.leftPalmSpark.rotation.y = this.elapsed * 3.2;
    this.rightPalmSpark.rotation.y = -this.elapsed * 3.2;

    // Tonic Hiccups bubble pop particles
    const showBubbles = !opts.isDead && this.hiccupLevel > 0.04;
    this.hiccupBubblePoints.visible = showBubbles;
    if (showBubbles) {
      this.mouthAnchor.getWorldPosition(this._tmpMouthWorld);
      this._tmpMouthLocal.copy(this._tmpMouthWorld);
      this.bundle.root.worldToLocal(this._tmpMouthLocal);

      for (let i = 0; i < HICCUP_BUBBLE_COUNT; i++) {
        const life = (this.bubblePhases[i] + this.elapsed * (opts.hiccupActive ? 2.4 : 1.1)) % 1;
        const ang = this.bubbleAngles[i] + life * 2.2;
        const spread = (opts.hiccupActive ? 0.85 : 0.42) * Math.sin(life * Math.PI * 0.85);
        const rise = life * (opts.hiccupActive ? 1.15 : 0.6);

        const idx = i * 3;
        this.bubblePositions[idx] = this._tmpMouthLocal.x + Math.cos(ang) * spread;
        this.bubblePositions[idx + 1] = this._tmpMouthLocal.y + rise;
        this.bubblePositions[idx + 2] = this._tmpMouthLocal.z + 0.12 + Math.sin(ang) * spread;
      }
      this.bubblePosAttr.needsUpdate = true;
      this.bubbleMat.opacity = Math.min(0.92, this.hiccupLevel * 0.95);
      this.bubbleMat.size = opts.hiccupActive ? 0.28 : 0.18;
    }

    // Gentle passive triage healing motes
    this.auraMotePoints.visible = !opts.isDead;
    if (!opts.isDead) {
      this.torsoAnchor.getWorldPosition(this._tmpTorsoWorld);
      this._tmpTorsoLocal.copy(this._tmpTorsoWorld);
      this.bundle.root.worldToLocal(this._tmpTorsoLocal);

      for (let i = 0; i < AURA_MOTE_COUNT; i++) {
        const life = (this.motePhases[i] + this.elapsed * 0.35) % 1;
        const ang = i * 1.15 + this.elapsed * 0.65;
        const rad = 0.72 + (i % 3) * 0.22;
        const idx = i * 3;
        this.motePositions[idx] = this._tmpTorsoLocal.x + Math.cos(ang) * rad;
        this.motePositions[idx + 1] = 0.2 + life * 1.55;
        this.motePositions[idx + 2] = this._tmpTorsoLocal.z + Math.sin(ang) * rad;
      }
      this.motePosAttr.needsUpdate = true;
    }
  }
}
