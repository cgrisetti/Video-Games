import * as THREE from 'three';
import {
  AssetManager,
  BARNABY_TARGET_HEIGHT,
  BarnabyInstanceBundle,
  HERO_WEAPON_PROP_URLS,
} from './AssetManager';
import { EnemyModels, EnemyRig } from './EnemyModels';
import {
  SkeletonInternRig,
  buildForm12BStampMesh,
  buildWoodenClipboardMesh,
} from './HeroAbilityMeshes';

export const BARNABY_NAMEPLATE_Y = 3.0;

export class BarnabyRig {
  public readonly bundle: BarnabyInstanceBundle;
  public readonly leftHandSocket: THREE.Group;
  public readonly rightHandSocket: THREE.Group;
  public readonly torsoAnchor: THREE.Object3D;
  public readonly crownAnchor: THREE.Object3D;
  public readonly internOrbGroup: THREE.Group;
  public readonly internRigs: SkeletonInternRig[] = [];
  public readonly clipboardProp: THREE.Group;
  public readonly stampProp: THREE.Group;

  private readonly riggedInternMixers: Array<EnemyRig | null> = [null, null, null, null];
  private elapsed = 0;

  constructor(bundle: BarnabyInstanceBundle) {
    this.bundle = bundle;
    if (!bundle.bones.leftHand && !bundle.bones.rightHand) {
      throw new Error('[BarnabyRig] Missing LeftHand and RightHand bones.');
    }

    this.leftHandSocket = new THREE.Group();
    this.leftHandSocket.name = 'BarnabyLeftHandSocket';
    if (bundle.bones.leftHand) bundle.bones.leftHand.add(this.leftHandSocket);
    else bundle.modelRoot.add(this.leftHandSocket);

    this.rightHandSocket = new THREE.Group();
    this.rightHandSocket.name = 'BarnabyRightHandSocket';
    if (bundle.bones.rightHand) bundle.bones.rightHand.add(this.rightHandSocket);
    else bundle.modelRoot.add(this.rightHandSocket);

    // Barnaby's own wooden clipboard on LeftHand + Form 12-B Rubber Stamp on RightHand
    this.clipboardProp = buildWoodenClipboardMesh();
    this.clipboardProp.scale.setScalar(0.85);
    this.clipboardProp.position.set(0, 0.05, 0.04);
    this.leftHandSocket.add(this.clipboardProp);

    this.stampProp = AssetManager.getInstance().mountHeroWeaponProp(
      this.rightHandSocket,
      HERO_WEAPON_PROP_URLS.form12b_stamp,
      buildForm12BStampMesh,
      { targetSize: 0.45, position: [0, 0.05, 0.04], rotation: [0.2, 0, -Math.PI * 0.5] }
    );
    this.stampProp.name = 'BarnabyForm12BStampProp';
    this.stampProp.visible = false;

    this.torsoAnchor = new THREE.Object3D();
    this.torsoAnchor.name = 'BarnabyTorsoAnchor';
    const torsoBone = bundle.bones.spine2 ?? bundle.bones.spine1 ?? bundle.bones.spine;
    if (torsoBone) torsoBone.add(this.torsoAnchor);
    else {
      this.torsoAnchor.position.set(0, BARNABY_TARGET_HEIGHT * 0.62, 0);
      bundle.modelRoot.add(this.torsoAnchor);
    }

    this.crownAnchor = new THREE.Object3D();
    this.crownAnchor.name = 'BarnabyCrownAnchor';
    if (bundle.headTopBone) {
      this.crownAnchor.position.set(0, 0.015, 0);
      bundle.headTopBone.add(this.crownAnchor);
    } else if (bundle.bones.head) {
      this.crownAnchor.position.set(0, 0.24, 0);
      bundle.bones.head.add(this.crownAnchor);
    } else {
      this.crownAnchor.position.set(0, BARNABY_TARGET_HEIGHT, 0);
      bundle.modelRoot.add(this.crownAnchor);
    }

    // Real 3D Skeleton Interns (capped at 4 visible, preserving internOrbGroup.children count = 4)
    this.internOrbGroup = new THREE.Group();
    this.internOrbGroup.name = 'BarnabySkeletonInterns';
    for (let i = 0; i < 4; i++) {
      const intern = new SkeletonInternRig(i);
      intern.root.visible = false;
      this.internOrbGroup.add(intern.root);
      this.internRigs.push(intern);

      // In browser, asynchronously swap in cloned & 0.6x-scaled rigged skeleton.glb
      if (typeof window !== 'undefined' && typeof fetch === 'function') {
        const slotIdx = i;
        EnemyModels.createRig('skeleton', 0.65, (enemyRig) => {
          if (!enemyRig) return;
          let rHand: THREE.Bone | null = null;
          enemyRig.root.traverse((o) => {
            if (!rHand && (o as THREE.Bone).isBone && /righthand/i.test(o.name)) {
              rHand = o as THREE.Bone;
            }
          });
          this.riggedInternMixers[slotIdx] = enemyRig;
          intern.attachRiggedSkeleton(enemyRig.root, rHand);
        });
      }
    }
    bundle.root.add(this.internOrbGroup);
  }

  public getHandWorldPosition(side: 'left' | 'right', target: THREE.Vector3): THREE.Vector3 {
    const anchor = side === 'left' ? this.leftHandSocket : this.rightHandSocket;
    anchor.updateWorldMatrix(true, false);
    return anchor.getWorldPosition(target);
  }

  public updateVfx(
    dt: number,
    opts: { internStacks: number; auditStrikeActive: boolean; isDead: boolean; showStamp?: boolean }
  ): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.elapsed += safeDt;

    this.clipboardProp.visible = !opts.isDead;
    this.stampProp.visible = !opts.isDead && Boolean(opts.showStamp);

    const count = opts.isDead ? 0 : Math.min(4, Math.max(0, opts.internStacks));
    for (let i = 0; i < this.internRigs.length; i++) {
      const intern = this.internRigs[i];
      intern.root.visible = i < count;
      if (intern.root.visible) {
        const ang = opts.auditStrikeActive
          ? ((i - (count - 1) * 0.5) * 0.72)
          : this.elapsed * 1.45 + (i * Math.PI * 2) / Math.max(1, count);
        const rad = opts.auditStrikeActive ? 1.45 : 1.35;
        intern.root.position.set(Math.cos(ang) * rad, 0, Math.sin(ang) * rad);
        intern.root.rotation.y = opts.auditStrikeActive ? 0 : -ang;
        intern.update(this.elapsed, i * 1.6, opts.auditStrikeActive);

        const rigged = this.riggedInternMixers[i];
        if (rigged) {
          rigged.update(safeDt, {
            move: opts.auditStrikeActive ? 'stand' : 'walk',
            windup: opts.auditStrikeActive ? 0.65 : 0,
            strike: opts.auditStrikeActive ? Math.max(0, Math.sin(this.elapsed * 8 + i)) : 0,
            flinch: 0,
            stunned: false,
            ranged: false,
          });
        }
      }
    }
  }
}
