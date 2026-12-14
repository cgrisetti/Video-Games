import * as THREE from 'three';
import {
  AssetManager,
  HERO_WEAPON_PROP_URLS,
  SNEAKSWORTH_TARGET_HEIGHT,
  SneaksworthInstanceBundle,
} from './AssetManager';
import { buildBrassDaggerMesh } from './HeroAbilityMeshes';

export const SNEAKSWORTH_NAMEPLATE_Y = 3.04;

export class SneaksworthRig {
  public readonly bundle: SneaksworthInstanceBundle;
  public readonly leftHandSocket: THREE.Group;
  public readonly rightHandSocket: THREE.Group;
  public readonly leftDaggerProp: THREE.Group;
  public readonly rightDaggerProp: THREE.Group;
  public readonly torsoAnchor: THREE.Object3D;
  public readonly crownAnchor: THREE.Object3D;
  public readonly jingleRing: THREE.Mesh;
  public readonly jingleInnerRing: THREE.Mesh;
  public readonly jingleBellsGroup: THREE.Group;

  private readonly jingleMat: THREE.MeshBasicMaterial;
  private readonly jingleInnerMat: THREE.MeshBasicMaterial;
  private elapsed = 0;

  constructor(bundle: SneaksworthInstanceBundle) {
    this.bundle = bundle;
    if (!bundle.bones.leftHand && !bundle.bones.rightHand) {
      throw new Error('[SneaksworthRig] Missing LeftHand and RightHand bones.');
    }

    this.leftHandSocket = new THREE.Group();
    this.leftHandSocket.name = 'SneaksworthLeftHandSocket';
    if (bundle.bones.leftHand) {
      bundle.bones.leftHand.add(this.leftHandSocket);
    } else {
      this.leftHandSocket.position.set(0.5, 1.2, 0.1);
      bundle.modelRoot.add(this.leftHandSocket);
    }

    this.rightHandSocket = new THREE.Group();
    this.rightHandSocket.name = 'SneaksworthRightHandSocket';
    if (bundle.bones.rightHand) {
      bundle.bones.rightHand.add(this.rightHandSocket);
    } else {
      this.rightHandSocket.position.set(-0.5, 1.2, 0.1);
      bundle.modelRoot.add(this.rightHandSocket);
    }

    // Socket Twin 3D Brass Daggers in BOTH hands (procedural PBR fallback + async brass_dagger.glb)
    const assets = AssetManager.getInstance();
    this.leftDaggerProp = assets.mountHeroWeaponProp(
      this.leftHandSocket,
      HERO_WEAPON_PROP_URLS.brass_dagger,
      buildBrassDaggerMesh,
      { targetSize: 0.62, position: [0, 0.06, 0.03], rotation: [0.2, 0, Math.PI * 0.5] }
    );
    this.leftDaggerProp.name = 'SneaksworthLeftBrassDagger';

    this.rightDaggerProp = assets.mountHeroWeaponProp(
      this.rightHandSocket,
      HERO_WEAPON_PROP_URLS.brass_dagger,
      buildBrassDaggerMesh,
      { targetSize: 0.62, position: [0, 0.06, 0.03], rotation: [0.2, 0, -Math.PI * 0.5] }
    );
    this.rightDaggerProp.name = 'SneaksworthRightBrassDagger';

    this.torsoAnchor = new THREE.Object3D();
    this.torsoAnchor.name = 'SneaksworthTorsoAnchor';
    const torsoBone = bundle.bones.spine2 ?? bundle.bones.spine1 ?? bundle.bones.spine;
    if (torsoBone) {
      torsoBone.add(this.torsoAnchor);
    } else {
      this.torsoAnchor.position.set(0, SNEAKSWORTH_TARGET_HEIGHT * 0.62, 0);
      bundle.modelRoot.add(this.torsoAnchor);
    }

    this.crownAnchor = new THREE.Object3D();
    this.crownAnchor.name = 'SneaksworthCrownAnchor';
    if (bundle.headTopBone) {
      this.crownAnchor.position.set(0, 0.015, 0);
      bundle.headTopBone.add(this.crownAnchor);
    } else if (bundle.bones.head) {
      this.crownAnchor.position.set(0, 0.24, 0);
      bundle.bones.head.add(this.crownAnchor);
    } else {
      this.crownAnchor.position.set(0, SNEAKSWORTH_TARGET_HEIGHT, 0);
      bundle.modelRoot.add(this.crownAnchor);
    }

    this.jingleMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringGeo = new THREE.RingGeometry(0.42, 0.56, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.jingleRing = new THREE.Mesh(ringGeo, this.jingleMat);
    this.jingleRing.name = 'SneaksworthBootJingleRing';
    this.jingleRing.position.y = 0.08;
    this.jingleRing.visible = false;
    bundle.root.add(this.jingleRing);

    this.jingleInnerMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const innerGeo = new THREE.RingGeometry(0.24, 0.34, 24);
    innerGeo.rotateX(-Math.PI / 2);
    this.jingleInnerRing = new THREE.Mesh(innerGeo, this.jingleInnerMat);
    this.jingleInnerRing.position.y = 0.09;
    this.jingleInnerRing.visible = false;
    bundle.root.add(this.jingleInnerRing);

    // 4 animated 3D brass boot-bell nodes around ankles when passive jingle triggers
    this.jingleBellsGroup = new THREE.Group();
    this.jingleBellsGroup.name = 'SneaksworthBootJingleBells';
    const bellMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.5,
      metalness: 0.85,
      roughness: 0.2,
    });
    const bellGeo = new THREE.SphereGeometry(0.085, 8, 8);
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(bellGeo, bellMat);
      this.jingleBellsGroup.add(b);
    }
    this.jingleBellsGroup.visible = false;
    bundle.root.add(this.jingleBellsGroup);
  }

  public getHandWorldPosition(side: 'left' | 'right', target: THREE.Vector3): THREE.Vector3 {
    const anchor = side === 'left' ? this.leftHandSocket : this.rightHandSocket;
    anchor.updateWorldMatrix(true, false);
    return anchor.getWorldPosition(target);
  }

  public updateVfx(
    dt: number,
    opts: { stealthed: boolean; bootJingleActive: boolean; isDead: boolean }
  ): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.elapsed += safeDt;

    for (const mat of this.bundle.materials) {
      const targetOpacity = opts.isDead ? 1.0 : opts.stealthed ? 0.42 : 1.0;
      mat.transparent = targetOpacity < 0.99;
      mat.opacity = targetOpacity;
    }

    const active = !opts.isDead && opts.bootJingleActive;
    this.jingleRing.visible = active;
    this.jingleInnerRing.visible = active;
    this.jingleBellsGroup.visible = active;
    if (active) {
      const pulse = (this.elapsed * 3.5) % 1;
      const scale = 0.7 + pulse * 1.9;
      this.jingleRing.scale.setScalar(scale);
      this.jingleMat.opacity = (1 - pulse) * 0.75;

      const innerPulse = (this.elapsed * 3.5 + 0.5) % 1;
      this.jingleInnerRing.scale.setScalar(0.6 + innerPulse * 1.6);
      this.jingleInnerMat.opacity = (1 - innerPulse) * 0.65;

      const bells = this.jingleBellsGroup.children;
      for (let i = 0; i < bells.length; i++) {
        const ang = this.elapsed * 7.5 + (i * Math.PI * 2) / bells.length;
        const r = 0.42 + pulse * 0.48;
        bells[i].position.set(
          Math.cos(ang) * r,
          0.2 + Math.abs(Math.sin(this.elapsed * 16 + i)) * 0.24,
          Math.sin(ang) * r
        );
      }
    }
  }
}
