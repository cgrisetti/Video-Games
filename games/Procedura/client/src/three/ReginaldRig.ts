import * as THREE from 'three';
import {
  AssetManager,
  HERO_WEAPON_PROP_URLS,
  REGINALD_TARGET_HEIGHT,
  ReginaldInstanceBundle,
} from './AssetManager';
import { buildSteamerTrunkMesh, getSoftGlowParticleTexture } from './HeroAbilityMeshes';

export const REGINALD_NAMEPLATE_Y = 3.28;

const COIN_PARTICLE_COUNT = 18;

export class ReginaldRig {
  public readonly bundle: ReginaldInstanceBundle;
  public readonly leftHandSocket: THREE.Group;
  public readonly rightHandSocket: THREE.Group;
  public readonly torsoAnchor: THREE.Object3D;
  public readonly crownAnchor: THREE.Object3D;
  public readonly hoardAuraRing: THREE.Mesh;
  public readonly trunkProp: THREE.Group;
  public readonly coinPoints: THREE.Points;

  private readonly auraMat: THREE.MeshBasicMaterial;
  private readonly coinPositions: Float32Array;
  private readonly coinPosAttr: THREE.BufferAttribute;
  private readonly coinPhases: Float32Array;
  private readonly coinMat: THREE.PointsMaterial;
  private elapsed = 0;

  constructor(bundle: ReginaldInstanceBundle) {
    this.bundle = bundle;
    if (!bundle.bones.leftHand && !bundle.bones.rightHand) {
      throw new Error('[ReginaldRig] Missing LeftHand and RightHand bones.');
    }

    this.leftHandSocket = new THREE.Group();
    this.leftHandSocket.name = 'ReginaldLeftHandSocket';
    if (bundle.bones.leftHand) bundle.bones.leftHand.add(this.leftHandSocket);
    else bundle.modelRoot.add(this.leftHandSocket);

    this.rightHandSocket = new THREE.Group();
    this.rightHandSocket.name = 'ReginaldRightHandSocket';
    if (bundle.bones.rightHand) bundle.bones.rightHand.add(this.rightHandSocket);
    else bundle.modelRoot.add(this.rightHandSocket);

    // Brass-Bound Steamer Trunk socketed in RightHand (scales visibly with Hoard Stacks!)
    this.trunkProp = AssetManager.getInstance().mountHeroWeaponProp(
      this.rightHandSocket,
      HERO_WEAPON_PROP_URLS.steamer_trunk,
      buildSteamerTrunkMesh,
      { targetSize: 0.78, position: [0, 0.08, 0.14], rotation: [0.1, 0, -Math.PI * 0.5] }
    );
    this.trunkProp.name = 'ReginaldSteamerTrunkProp';

    this.torsoAnchor = new THREE.Object3D();
    this.torsoAnchor.name = 'ReginaldTorsoAnchor';
    const torsoBone = bundle.bones.spine2 ?? bundle.bones.spine1 ?? bundle.bones.spine;
    if (torsoBone) torsoBone.add(this.torsoAnchor);
    else {
      this.torsoAnchor.position.set(0, REGINALD_TARGET_HEIGHT * 0.6, 0);
      bundle.modelRoot.add(this.torsoAnchor);
    }

    this.crownAnchor = new THREE.Object3D();
    this.crownAnchor.name = 'ReginaldCrownAnchor';
    if (bundle.headTopBone) {
      this.crownAnchor.position.set(0, 0.015, 0);
      bundle.headTopBone.add(this.crownAnchor);
    } else if (bundle.bones.head) {
      this.crownAnchor.position.set(0, 0.25, 0);
      bundle.bones.head.add(this.crownAnchor);
    } else {
      this.crownAnchor.position.set(0, REGINALD_TARGET_HEIGHT, 0);
      bundle.modelRoot.add(this.crownAnchor);
    }

    this.auraMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringGeo = new THREE.RingGeometry(0.62, 0.78, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.hoardAuraRing = new THREE.Mesh(ringGeo, this.auraMat);
    this.hoardAuraRing.name = 'ReginaldHoardAuraRing';
    this.hoardAuraRing.position.y = 0.07;
    this.hoardAuraRing.visible = false;
    bundle.root.add(this.hoardAuraRing);

    // Spilling gold coin particles when Hoard Stacks >= 1
    this.coinPositions = new Float32Array(COIN_PARTICLE_COUNT * 3);
    this.coinPhases = new Float32Array(COIN_PARTICLE_COUNT);
    for (let i = 0; i < COIN_PARTICLE_COUNT; i++) {
      this.coinPhases[i] = i / COIN_PARTICLE_COUNT;
    }
    this.coinPosAttr = new THREE.BufferAttribute(this.coinPositions, 3);
    this.coinPosAttr.setUsage(THREE.DynamicDrawUsage);
    const coinGeo = new THREE.BufferGeometry();
    coinGeo.setAttribute('position', this.coinPosAttr);
    this.coinMat = new THREE.PointsMaterial({
      color: 0xfde047,
      map: getSoftGlowParticleTexture(),
      size: 0.22,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.coinPoints = new THREE.Points(coinGeo, this.coinMat);
    this.coinPoints.name = 'ReginaldHoardCoinSpill';
    this.coinPoints.visible = false;
    this.coinPoints.frustumCulled = false;
    bundle.root.add(this.coinPoints);
  }

  public getHandWorldPosition(side: 'left' | 'right', target: THREE.Vector3): THREE.Vector3 {
    const anchor = side === 'left' ? this.leftHandSocket : this.rightHandSocket;
    anchor.updateWorldMatrix(true, false);
    return anchor.getWorldPosition(target);
  }

  public updateVfx(dt: number, opts: { hoardStacks: number; isDead: boolean }): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.elapsed += safeDt;
    const stacks = opts.isDead ? 0 : Math.min(5, Math.max(0, opts.hoardStacks));

    // Scale Steamer Trunk visibly with Hoard Stacks (1.0x .. 1.56x)
    const trunkScale = 1.0 + Math.min(4, stacks) * 0.14;
    this.trunkProp.scale.setScalar(trunkScale);

    this.hoardAuraRing.visible = stacks >= 1;
    if (this.hoardAuraRing.visible) {
      const pulse = 1 + Math.sin(this.elapsed * 3.0) * 0.05;
      this.hoardAuraRing.scale.setScalar((0.88 + stacks * 0.06) * pulse);
      this.auraMat.opacity = 0.18 + stacks * 0.11;
    }

    // Spilling gold coins from overstuffed trunk
    this.coinPoints.visible = stacks >= 1;
    if (this.coinPoints.visible) {
      const speed = 1.2 + stacks * 0.35;
      for (let i = 0; i < COIN_PARTICLE_COUNT; i++) {
        const life = (this.coinPhases[i] + this.elapsed * speed) % 1;
        const ang = i * 2.39996 + this.elapsed * 1.4;
        const rad = 0.35 + life * (0.45 + stacks * 0.08);
        const arcY = 1.15 + Math.sin(life * Math.PI) * 0.55 - life * 0.95;
        const idx = i * 3;
        this.coinPositions[idx] = Math.cos(ang) * rad;
        this.coinPositions[idx + 1] = Math.max(0.08, arcY);
        this.coinPositions[idx + 2] = Math.sin(ang) * rad;
      }
      this.coinPosAttr.needsUpdate = true;
      this.coinMat.opacity = Math.min(0.95, 0.45 + stacks * 0.12);
    }
  }
}
