import * as THREE from 'three';
import { LyraInstanceBundle } from './AssetManager';

export interface ShieldSocketOffset {
  pos: [number, number, number];
  rot: [number, number, number];
  scale: number;
}

/**
 * Dev-friendly alignment config for `shield_bow.glb` mounted onto Fungalina's LeftForeArm bone.
 * Calibrated from `lyra.glb` bind-pose forearm frame & `shield_bow.glb` orthographic relief:
 * - Outer oak bark (`+Z`) faces forward (`+Z`) when braced in `aim_snipe`
 * - Built-in side-bow limb (`+X`) aligns vertically (`+Y`) alongside the bark slab
 */
export const SHIELD_SOCKET_OFFSET: ShieldSocketOffset = {
  pos: [-0.044, 0.256, -0.058],
  rot: [-2.234, -0.141, 0.902],
  scale: 0.58,
};

/**
 * Local anchor points in `shield_bow.glb` coordinate space (verified from vertex bounds):
 * - Shield bark slab: X [-0.55, +0.35], Y [-0.95, +0.95], outer bark face at +Z (+0.35)
 * - Side-bow limb: X [+0.35, +0.62], Y [-0.56, +0.56], Z [+0.02, +0.19]
 */
export const BOW_LOCAL_ANCHORS = {
  topTip: [0.46, 0.56, 0.05] as readonly [number, number, number],
  bottomTip: [0.44, -0.56, 0.05] as readonly [number, number, number],
  restMidpoint: [0.45, 0.0, 0.03] as readonly [number, number, number],
  muzzleAnchor: [0.44, 0.06, 0.34] as readonly [number, number, number],
};

const AROMATIC_PARTICLE_COUNT = 24;

let cachedHazeTexture: THREE.Texture | null = null;

function getAromaticHazeTexture(): THREE.Texture | null {
  if (cachedHazeTexture) return cachedHazeTexture;
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
  grad.addColorStop(0, 'rgba(163, 230, 53, 0.85)');
  grad.addColorStop(0.45, 'rgba(74, 222, 128, 0.45)');
  grad.addColorStop(1, 'rgba(34, 197, 94, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedHazeTexture = tex;
  return tex;
}

/**
 * Owns Fungalina's `LeftForeArm`/`LeftHand` shield-bow bone socket, world-space `muzzleAnchor`,
 * zero-allocation dynamic procedural bowstring (`THREE.Line`), and subtle "Aromatic Presence"
 * passive green haze particle emitter.
 */
export class LyraRig {
  public readonly bundle: LyraInstanceBundle;
  public readonly socketBone: THREE.Bone;
  public readonly rightHandBone: THREE.Bone | null;
  public readonly shieldSocketGroup: THREE.Group;
  public readonly topTip: THREE.Object3D;
  public readonly bottomTip: THREE.Object3D;
  public readonly muzzleAnchor: THREE.Object3D;
  public readonly bowstringLine: THREE.Line;
  public readonly aromaticPoints: THREE.Points;

  private readonly bowstringPosAttr: THREE.BufferAttribute;
  private readonly bowstringCoords: Float32Array;
  private readonly restMidpoint = new THREE.Vector3(...BOW_LOCAL_ANCHORS.restMidpoint);

  // Pre-allocated scratch vectors (zero per-frame heap allocations)
  private readonly _tmpRightHandWorld = new THREE.Vector3();
  private readonly _tmpRightHandLocal = new THREE.Vector3();
  private readonly _tmpMidpoint = new THREE.Vector3();

  // Pre-allocated Aromatic Presence particle state
  private readonly aromaticPositions: Float32Array;
  private readonly aromaticPosAttr: THREE.BufferAttribute;
  private readonly aromaticPhases: Float32Array;
  private readonly aromaticRadii: Float32Array;
  private readonly aromaticSpeeds: Float32Array;
  private readonly aromaticMat: THREE.PointsMaterial;

  constructor(
    bundle: LyraInstanceBundle,
    offset: ShieldSocketOffset = SHIELD_SOCKET_OFFSET
  ) {
    this.bundle = bundle;

    // Strictly enforce bone socketing (LeftForeArm preferred, LeftHand fallback; NEVER root mesh)
    const targetBone = bundle.bones.leftForeArm ?? bundle.bones.leftHand;
    if (!targetBone) {
      throw new Error(
        '[LyraRig] Missing LeftForeArm/LeftHand bone on Fungalina skeleton. Refusing root-mesh socket workaround.'
      );
    }
    this.socketBone = targetBone;
    this.rightHandBone = bundle.bones.rightHand;

    // 1. Create configurable offset socket group & parent directly onto LeftForeArm / LeftHand
    this.shieldSocketGroup = new THREE.Group();
    this.shieldSocketGroup.name = 'LyraShieldBowSocket';
    this.applySocketOffset(offset);
    this.shieldSocketGroup.add(bundle.shieldBowMesh);
    this.socketBone.add(this.shieldSocketGroup);

    // 2. Local bow tips and aiming-notch muzzle anchor
    this.topTip = new THREE.Object3D();
    this.topTip.name = 'LyraBowTopTip';
    this.topTip.position.set(...BOW_LOCAL_ANCHORS.topTip);

    this.bottomTip = new THREE.Object3D();
    this.bottomTip.name = 'LyraBowBottomTip';
    this.bottomTip.position.set(...BOW_LOCAL_ANCHORS.bottomTip);

    this.muzzleAnchor = new THREE.Object3D();
    this.muzzleAnchor.name = 'LyraBowMuzzleAnchor';
    this.muzzleAnchor.position.set(...BOW_LOCAL_ANCHORS.muzzleAnchor);

    this.shieldSocketGroup.add(this.topTip, this.bottomTip, this.muzzleAnchor);

    // 3. Lightweight zero-allocation procedural bowstring (3-vertex THREE.Line in bow-local space)
    this.bowstringCoords = new Float32Array([
      BOW_LOCAL_ANCHORS.topTip[0],
      BOW_LOCAL_ANCHORS.topTip[1],
      BOW_LOCAL_ANCHORS.topTip[2],
      BOW_LOCAL_ANCHORS.restMidpoint[0],
      BOW_LOCAL_ANCHORS.restMidpoint[1],
      BOW_LOCAL_ANCHORS.restMidpoint[2],
      BOW_LOCAL_ANCHORS.bottomTip[0],
      BOW_LOCAL_ANCHORS.bottomTip[1],
      BOW_LOCAL_ANCHORS.bottomTip[2],
    ]);
    this.bowstringPosAttr = new THREE.BufferAttribute(this.bowstringCoords, 3);
    this.bowstringPosAttr.setUsage(THREE.DynamicDrawUsage);

    const stringGeo = new THREE.BufferGeometry();
    stringGeo.setAttribute('position', this.bowstringPosAttr);
    const stringMat = new THREE.LineBasicMaterial({
      color: 0xfef3c7,
      transparent: true,
      opacity: 0.94,
    });
    this.bowstringLine = new THREE.Line(stringGeo, stringMat);
    this.bowstringLine.name = 'LyraProceduralBowstring';
    this.bowstringLine.frustumCulled = false;
    this.shieldSocketGroup.add(this.bowstringLine);

    // 4. Subtle looping green wavy particle emitter for "Aromatic Presence" passive
    this.aromaticPositions = new Float32Array(AROMATIC_PARTICLE_COUNT * 3);
    this.aromaticPhases = new Float32Array(AROMATIC_PARTICLE_COUNT);
    this.aromaticRadii = new Float32Array(AROMATIC_PARTICLE_COUNT);
    this.aromaticSpeeds = new Float32Array(AROMATIC_PARTICLE_COUNT);

    for (let i = 0; i < AROMATIC_PARTICLE_COUNT; i++) {
      const frac = i / AROMATIC_PARTICLE_COUNT;
      this.aromaticPhases[i] = frac * Math.PI * 2;
      this.aromaticRadii[i] = 0.52 + (i % 5) * 0.14;
      this.aromaticSpeeds[i] = 0.42 + (i % 4) * 0.12;
    }
    this.aromaticPosAttr = new THREE.BufferAttribute(this.aromaticPositions, 3);
    this.aromaticPosAttr.setUsage(THREE.DynamicDrawUsage);

    const hazeGeo = new THREE.BufferGeometry();
    hazeGeo.setAttribute('position', this.aromaticPosAttr);
    const hazeTex = getAromaticHazeTexture();
    this.aromaticMat = new THREE.PointsMaterial({
      color: 0x86efac,
      map: hazeTex,
      size: hazeTex ? 0.42 : 0.16,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.aromaticPoints = new THREE.Points(hazeGeo, this.aromaticMat);
    this.aromaticPoints.name = 'LyraAromaticPresenceEmitter';
    this.aromaticPoints.frustumCulled = false;
    bundle.root.add(this.aromaticPoints);

    this.updateAromaticPresence(0, true);
    bundle.root.updateMatrixWorld(true);

    console.log(
      `[LyraRig] Mounted shield_bow.glb: bones=${bundle.boneCount}, socketParentBone="${this.socketBone.name}", scale=${offset.scale}`
    );
  }

  public applySocketOffset(offset: ShieldSocketOffset): void {
    this.shieldSocketGroup.position.set(offset.pos[0], offset.pos[1], offset.pos[2]);
    this.shieldSocketGroup.rotation.set(offset.rot[0], offset.rot[1], offset.rot[2]);
    this.shieldSocketGroup.scale.setScalar(offset.scale);
  }

  /**
   * Reads the bowstring midpoint position in shield-bow local space (copies into `out`).
   */
  public getBowstringMidpointLocal(out: THREE.Vector3): THREE.Vector3 {
    return out.set(
      this.bowstringCoords[3],
      this.bowstringCoords[4],
      this.bowstringCoords[5]
    );
  }

  /**
   * Computes the world-space position of the shield-bow aiming notch (`muzzleAnchor`)
   * with zero heap allocations.
   */
  public getMuzzleWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.bundle.root.updateMatrixWorld(true);
    return this.muzzleAnchor.getWorldPosition(out);
  }

  /**
   * Updates the dynamic procedural bowstring midpoint in bow-local space.
   * When `drawWeight > 0`, tracks Fungalina's `RightHand` world position transformed into
   * `shieldSocketGroup` local coordinates; on `fire`, applies high-frequency release twang.
   * Performs ZERO per-frame heap allocations.
   */
  public updateBowstring(drawWeight: number, recoilTwang: number, elapsed: number): void {
    const w = Math.max(0, Math.min(1, drawWeight));
    this._tmpMidpoint.copy(this.restMidpoint);

    if (w > 0.001 && this.rightHandBone) {
      this.bundle.root.updateMatrixWorld(true);
      this.rightHandBone.getWorldPosition(this._tmpRightHandWorld);
      this._tmpRightHandLocal.copy(this._tmpRightHandWorld);
      this.shieldSocketGroup.worldToLocal(this._tmpRightHandLocal);

      // Clamp bow-local draw vector behind the bow stave so the string stretches naturally
      // toward RightHand without ever clipping forward through the outer oak bark slab.
      this._tmpRightHandLocal.x = Math.max(-0.42, Math.min(0.58, this._tmpRightHandLocal.x));
      this._tmpRightHandLocal.y = Math.max(-0.28, Math.min(0.28, this._tmpRightHandLocal.y));
      this._tmpRightHandLocal.z = Math.max(-0.92, Math.min(-0.08, this._tmpRightHandLocal.z));

      this._tmpMidpoint.lerp(this._tmpRightHandLocal, w);
    }

    if (recoilTwang > 0.001) {
      const vib = Math.sin(elapsed * 95) * recoilTwang * 0.065;
      this._tmpMidpoint.z += vib;
      this._tmpMidpoint.x += vib * 0.35;
    }

    // Write midpoint directly into pre-allocated vertex 1 (index 3..5)
    this.bowstringCoords[3] = this._tmpMidpoint.x;
    this.bowstringCoords[4] = this._tmpMidpoint.y;
    this.bowstringCoords[5] = this._tmpMidpoint.z;
    this.bowstringPosAttr.needsUpdate = true;
  }

  /**
   * Immediately snaps the procedural bowstring back to its taut rest midpoint (used on spawn & respawn).
   */
  public resetBowstring(): void {
    this.bowstringCoords[3] = this.restMidpoint.x;
    this.bowstringCoords[4] = this.restMidpoint.y;
    this.bowstringCoords[5] = this.restMidpoint.z;
    this.bowstringPosAttr.needsUpdate = true;
  }

  /**
   * Animates the subtle looping green wavy "Aromatic Presence" particles around Fungalina's base.
   * Performs ZERO per-frame heap allocations.
   */
  public updateAromaticPresence(elapsed: number, isAlive: boolean): void {
    this.aromaticPoints.visible = isAlive;
    if (!isAlive) return;

    this.aromaticMat.opacity = 0.34 + Math.sin(elapsed * 2.4) * 0.08;

    for (let i = 0; i < AROMATIC_PARTICLE_COUNT; i++) {
      const phase = this.aromaticPhases[i];
      const baseR = this.aromaticRadii[i];
      const speed = this.aromaticSpeeds[i];
      const cycle = (elapsed * speed + phase / (Math.PI * 2)) % 1;

      const angle = phase + elapsed * 0.65 + Math.sin(elapsed * 2.1 + phase) * 0.35;
      const radialWave = baseR + Math.sin(cycle * Math.PI * 2 + phase) * 0.14;

      const idx = i * 3;
      this.aromaticPositions[idx] = Math.cos(angle) * radialWave;
      this.aromaticPositions[idx + 1] = 0.08 + cycle * 1.35;
      this.aromaticPositions[idx + 2] = Math.sin(angle) * radialWave;
    }
    this.aromaticPosAttr.needsUpdate = true;
  }
}
