import * as THREE from 'three';
import { HERO_ROSTER, HeroId, PlayerState } from '../../../shared/protocol';
import { AnimationController, GarrikSyncInput } from '../three/AnimationController';
import { AssetManager } from '../three/AssetManager';
import { LyraAnimationController, LyraSyncInput } from '../three/LyraAnimationController';
import { LyraRig } from '../three/LyraRig';

export class HeroMesh {
  public readonly root: THREE.Group;
  private readonly bodyGroup: THREE.Group;
  private readonly weaponArm: THREE.Group;
  private readonly offhandArm: THREE.Group;
  private readonly armorAuraRing: THREE.Mesh;
  private readonly armorAuraMat: THREE.MeshBasicMaterial;
  private readonly stasisGroup: THREE.Group;
  private readonly stasisHalo: THREE.Mesh;
  private nameplateSprite: THREE.Sprite;

  private garrikAnimController: AnimationController | null = null;
  private usingGarrikGlb = false;
  // Pre-allocated sync structs (zero per-frame allocations)
  private readonly garrikSyncInput: GarrikSyncInput = {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 100,
    respawnTimer: 0,
    armorStacks: 0,
  };

  private lyraRig: LyraRig | null = null;
  private lyraAnimController: LyraAnimationController | null = null;
  private usingLyraGlb = false;
  private readonly lyraSyncInput: LyraSyncInput = {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 100,
    respawnTimer: 0,
  };

  private currentName = '';
  private currentLevel = 1;
  private currentClass: HeroId;
  private walkPhase = 0;
  private attackPhase = 0;

  constructor(player: PlayerState, isLocal: boolean) {
    this.root = new THREE.Group();
    this.bodyGroup = new THREE.Group();
    this.weaponArm = new THREE.Group();
    this.offhandArm = new THREE.Group();
    this.currentClass = player.heroClass;
    this.currentLevel = player.level;

    // Ground selection ring under hero (wider for Garrik's large collision radius!)
    const ringInner = player.heroClass === 'garrik' ? 0.68 : 0.58;
    const ringOuter = player.heroClass === 'garrik' ? 0.88 : 0.76;
    const ringGeo = new THREE.RingGeometry(ringInner, ringOuter, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: isLocal ? 0xf09c32 : 0x8c6a38,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isLocal ? 0.88 : 0.48,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.03;
    this.root.add(ring);

    // Passive "Overconfident Resilience" Mithril Shimmer Ground Ring
    const auraGeo = new THREE.RingGeometry(0.92, 1.12, 32);
    auraGeo.rotateX(-Math.PI / 2);
    this.armorAuraMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.5,
    });
    this.armorAuraRing = new THREE.Mesh(auraGeo, this.armorAuraMat);
    this.armorAuraRing.position.y = 0.05;
    this.armorAuraRing.visible = false;
    this.root.add(this.armorAuraRing);

    // Invincible Frozen Stasis Dome while player is charting/placing a tile!
    this.stasisGroup = new THREE.Group();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1.38, 20, 16),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.24,
        wireframe: false,
        depthWrite: false,
      })
    );
    dome.position.y = 1.25;
    const cage = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.42, 1),
      new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.45,
        wireframe: true,
        depthWrite: false,
      })
    );
    cage.position.y = 1.25;
    this.stasisHalo = new THREE.Mesh(
      new THREE.TorusGeometry(1.48, 0.06, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.85 })
    );
    this.stasisHalo.rotation.x = Math.PI / 2;
    this.stasisHalo.position.y = 0.14;
    this.stasisGroup.add(dome, cage, this.stasisHalo);
    this.stasisGroup.visible = false;
    this.root.add(this.stasisGroup);

    this.root.add(this.bodyGroup);
    this.buildClassSilhouette(player.heroClass);

    this.nameplateSprite = this.createNameplate(
      player.name,
      player.heroClass,
      player.level,
      isLocal
    );
    this.nameplateSprite.position.set(0, 2.9, 0);
    this.root.add(this.nameplateSprite);
    this.currentName = player.name;

    this.root.position.set(player.x, 0, player.z);
  }

  private clearBody(): void {
    this.garrikAnimController = null;
    this.usingGarrikGlb = false;
    this.lyraRig = null;
    this.lyraAnimController = null;
    this.usingLyraGlb = false;

    while (this.bodyGroup.children.length > 0) {
      this.bodyGroup.remove(this.bodyGroup.children[0]);
    }
    while (this.weaponArm.children.length > 0) {
      this.weaponArm.remove(this.weaponArm.children[0]);
    }
    while (this.offhandArm.children.length > 0) {
      this.offhandArm.remove(this.offhandArm.children[0]);
    }
  }

  private tryMountGarrikGlb(): boolean {
    const assets = AssetManager.getInstance();
    if (!assets.isGarrikReady()) return false;

    const bundle = assets.createGarrikInstance();
    if (!bundle) return false;

    this.clearBody();
    this.bodyGroup.add(bundle.root);
    this.garrikAnimController = new AnimationController(bundle);
    this.usingGarrikGlb = true;
    return true;
  }

  private tryMountLyraGlb(): boolean {
    const assets = AssetManager.getInstance();
    if (!assets.isLyraReady()) return false;

    const bundle = assets.createLyraInstance();
    if (!bundle) return false;

    this.clearBody();
    this.bodyGroup.add(bundle.root);
    this.lyraRig = new LyraRig(bundle);
    this.lyraAnimController = new LyraAnimationController(bundle, this.lyraRig);
    this.usingLyraGlb = true;
    return true;
  }

  /**
   * Writes the world-space position of Lyra's shield-bow aiming notch (`muzzleAnchor`)
   * into `out`. Returns `true` when Lyra's rigged shield-bow is active.
   */
  public getMuzzleWorldPosition(out: THREE.Vector3): boolean {
    if (!this.lyraRig) return false;
    this.root.updateMatrixWorld(true);
    this.lyraRig.getMuzzleWorldPosition(out);
    return true;
  }

  private buildClassSilhouette(heroClass: HeroId): void {
    this.clearBody();
    this.currentClass = heroClass;

    if (heroClass === 'garrik') {
      if (this.tryMountGarrikGlb()) {
        return;
      }
      // Subscribe so the moment garrik.glb finishes streaming, swap seamlessly from placeholder to GLB!
      AssetManager.getInstance().onGarrikReady(() => {
        if (this.currentClass === 'garrik' && !this.usingGarrikGlb) {
          this.tryMountGarrikGlb();
        }
      });
    } else if (heroClass === 'lyra') {
      if (this.tryMountLyraGlb()) {
        return;
      }
      // Subscribe so the moment lyra.glb & shield_bow.glb finish streaming, swap seamlessly!
      AssetManager.getInstance().onLyraReady(() => {
        if (this.currentClass === 'lyra' && !this.usingLyraGlb) {
          this.tryMountLyraGlb();
        }
      });
    }

    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd9a982, roughness: 0.7 });
    const bronzeMat = new THREE.MeshStandardMaterial({
      color: 0xc89646,
      metalness: 0.65,
      roughness: 0.35,
    });
    const leatherMat = new THREE.MeshStandardMaterial({ color: 0x4a3221, roughness: 0.85 });

    // Boots / Legs
    const bootGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.55, 10);
    const leftBoot = new THREE.Mesh(bootGeo, leatherMat);
    leftBoot.position.set(-0.2, 0.28, 0);
    leftBoot.castShadow = true;
    const rightBoot = new THREE.Mesh(bootGeo, leatherMat);
    rightBoot.position.set(0.2, 0.28, 0);
    rightBoot.castShadow = true;
    this.bodyGroup.add(leftBoot, rightBoot);

    this.weaponArm.position.set(0.48, 1.15, 0);
    this.offhandArm.position.set(-0.48, 1.15, 0);
    this.bodyGroup.add(this.weaponArm, this.offhandArm);

    if (heroClass === 'garrik') {
      // Bare-chested "Unburdened" placeholder while garrik.glb finishes streaming
      const mithrilMat = new THREE.MeshStandardMaterial({
        color: 0xcfd8e3,
        metalness: 0.88,
        roughness: 0.25,
      });
      const beardMat = new THREE.MeshStandardMaterial({ color: 0x9e3b1b, roughness: 0.85 });

      // Bare unarmored muscular torso
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.38, 0.9, 12), skinMat);
      torso.position.y = 0.98;
      torso.castShadow = true;
      this.bodyGroup.add(torso);

      // Oversized Mithril Arm Gauntlets & Pauldrons
      const pauldronGeo = new THREE.SphereGeometry(0.32, 12, 10);
      const leftPauldron = new THREE.Mesh(pauldronGeo, mithrilMat);
      leftPauldron.position.set(-0.56, 1.32, 0);
      const rightPauldron = new THREE.Mesh(pauldronGeo, mithrilMat);
      rightPauldron.position.set(0.56, 1.32, 0);
      this.bodyGroup.add(leftPauldron, rightPauldron);

      // Head & Braided Ironbeard
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 12), skinMat);
      head.position.y = 1.66;
      const beard = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.52, 8), beardMat);
      beard.position.set(0, 1.4, 0.22);
      beard.rotation.x = Math.PI;
      this.bodyGroup.add(head, beard);

      // Chunky Warhammer in right hand (no shield!)
      const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.45, 8), leatherMat);
      haft.rotation.x = Math.PI / 2;
      haft.position.set(0.08, -0.05, 0.55);
      const hammerHead = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.42, 0.72), mithrilMat);
      hammerHead.position.set(0.08, -0.05, 1.25);
      hammerHead.castShadow = true;
      this.weaponArm.add(haft, hammerHead);
    } else if (heroClass === 'lyra') {
      const cloakMat = new THREE.MeshStandardMaterial({ color: 0x325e37, roughness: 0.82 });
      const tunicMat = new THREE.MeshStandardMaterial({ color: 0x5c4328, roughness: 0.8 });
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x805327, roughness: 0.65 });

      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.3, 0.88, 12), tunicMat);
      torso.position.y = 0.96;
      torso.castShadow = true;
      this.bodyGroup.add(torso);

      const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.52, 1.18, 10, 1, true), cloakMat);
      cloak.position.set(0, 0.95, -0.1);
      this.bodyGroup.add(cloak);

      const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.65, 10), leatherMat);
      quiver.position.set(0.16, 1.15, -0.34);
      quiver.rotation.z = -0.25;
      this.bodyGroup.add(quiver);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), skinMat);
      head.position.y = 1.62;
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.29, 0.45, 10), cloakMat);
      hood.position.set(0, 1.82, -0.04);
      hood.rotation.x = -0.2;
      this.bodyGroup.add(head, hood);

      const bowArc = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.038, 8, 20, Math.PI * 0.85),
        woodMat
      );
      bowArc.rotation.y = Math.PI / 2;
      bowArc.rotation.x = -Math.PI * 0.42;
      bowArc.position.set(-0.22, -0.05, 0.38);
      this.offhandArm.add(bowArc);

      const arrowShaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.018, 0.85, 6),
        bronzeMat
      );
      arrowShaft.rotation.x = Math.PI / 2;
      arrowShaft.position.set(-0.22, -0.05, 0.45);
      this.weaponArm.add(arrowShaft);
    } else if (heroClass === 'vaelen') {
      const robeMat = new THREE.MeshStandardMaterial({ color: 0x451a14, roughness: 0.78 });
      const mantleMat = new THREE.MeshStandardMaterial({ color: 0xb43c18, roughness: 0.68 });
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x3b2313, roughness: 0.8 });
      const orbMat = new THREE.MeshStandardMaterial({
        color: 0xff9f1c,
        emissive: 0xf97316,
        emissiveIntensity: 1.7,
        roughness: 0.2,
      });

      const robeSkirt = new THREE.Mesh(new THREE.ConeGeometry(0.54, 1.38, 14), robeMat);
      robeSkirt.position.y = 0.72;
      robeSkirt.castShadow = true;

      const mantle = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.38, 12), mantleMat);
      mantle.position.y = 1.24;
      this.bodyGroup.add(robeSkirt, mantle);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), skinMat);
      head.position.y = 1.62;
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.04, 16), robeMat);
      brim.position.y = 1.78;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.62, 12), mantleMat);
      cone.position.set(0, 2.08, -0.05);
      cone.rotation.x = -0.15;
      this.bodyGroup.add(head, brim, cone);

      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.035, 1.85, 8), woodMat);
      staff.position.set(0.05, 0.15, 0.34);
      staff.rotation.x = 0.18;
      const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), orbMat);
      crown.position.set(0.05, 1.08, 0.5);
      this.weaponArm.add(staff, crown);
    } else {
      const robeMat = new THREE.MeshStandardMaterial({ color: 0x1b2e4b, roughness: 0.74 });
      const mantleMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.6 });
      const staffMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        metalness: 0.65,
        roughness: 0.3,
      });
      const iceMat = new THREE.MeshStandardMaterial({
        color: 0x7dd3fc,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.8,
        roughness: 0.15,
      });

      const robeSkirt = new THREE.Mesh(new THREE.ConeGeometry(0.52, 1.38, 14), robeMat);
      robeSkirt.position.y = 0.72;
      robeSkirt.castShadow = true;

      const mantle = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.46, 0.38, 12), mantleMat);
      mantle.position.y = 1.24;
      this.bodyGroup.add(robeSkirt, mantle);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), skinMat);
      head.position.y = 1.62;
      const tiara = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.48, 8), iceMat);
      tiara.position.set(0, 1.92, -0.02);
      this.bodyGroup.add(head, tiara);

      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.032, 1.88, 8), staffMat);
      staff.position.set(0.05, 0.15, 0.34);
      staff.rotation.x = 0.18;
      const prism = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), iceMat);
      prism.position.set(0.05, 1.1, 0.5);
      this.weaponArm.add(staff, prism);
    }
  }

  private createNameplate(
    name: string,
    heroClass: HeroId,
    level: number,
    isLocal: boolean
  ): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 272;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = 'rgba(18, 14, 12, 0.85)';
    ctx.strokeStyle = isLocal ? '#f09c32' : '#8c6a38';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(6, 6, 260, 52, 8);
    ctx.fill();
    ctx.stroke();

    ctx.font = 'bold 19px Georgia, serif';
    ctx.fillStyle = isLocal ? '#ffe6b3' : '#efe3c8';
    ctx.textAlign = 'center';
    ctx.fillText(`Lv.${level} ${name}`, 136, 28);

    const meta = HERO_ROSTER[heroClass] || HERO_ROSTER.garrik;
    ctx.font = 'italic 13px Georgia, serif';
    ctx.fillStyle = meta.accentColor;
    ctx.fillText(`${meta.name} • ${meta.epithet}`, 136, 48);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(2.65, 0.62, 1);
    return sprite;
  }

  public syncFromState(player: PlayerState, isLocal: boolean, dt: number): void {
    if (
      player.heroClass !== this.currentClass ||
      player.name !== this.currentName ||
      player.level !== this.currentLevel
    ) {
      if (player.heroClass !== this.currentClass) {
        this.buildClassSilhouette(player.heroClass);
      }
      this.root.remove(this.nameplateSprite);
      this.nameplateSprite = this.createNameplate(
        player.name,
        player.heroClass,
        player.level,
        isLocal
      );
      this.nameplateSprite.position.set(0, 2.9, 0);
      this.root.add(this.nameplateSprite);
      this.currentName = player.name;
      this.currentLevel = player.level;
    }

    // Invincible Frozen Stasis Dome when player is placing a tile
    this.stasisGroup.visible = Boolean(player.isPlacingTile);
    if (player.isPlacingTile) {
      this.stasisGroup.rotation.y += dt * 1.4;
      this.stasisHalo.rotation.z -= dt * 2.2;
    }

    // Mithril Shimmer aura ring intensity scales with Overconfident Resilience stacks (0..5)
    const hasAura = player.armorStacks > 0 || player.activeBuffs.shield > 0;
    this.armorAuraRing.visible = hasAura;
    if (hasAura) {
      const intensity = Math.max(0.25, player.armorStacks * 0.16);
      this.armorAuraMat.opacity = Math.min(0.85, intensity);
      this.armorAuraMat.color.setHex(player.armorStacks >= 4 ? 0xfbbf24 : 0x7dd3fc);
    }

    const lerpFactor = Math.min(1, dt * 16);
    this.root.position.x += (player.x - this.root.position.x) * lerpFactor;
    this.root.position.z += (player.z - this.root.position.z) * lerpFactor;
    this.bodyGroup.rotation.y = player.aimAngle;

    if (this.garrikAnimController) {
      this.garrikSyncInput.animState = player.animState;
      this.garrikSyncInput.vx = player.vx;
      this.garrikSyncInput.vz = player.vz;
      this.garrikSyncInput.hp = player.hp;
      this.garrikSyncInput.respawnTimer = player.respawnTimer;
      this.garrikSyncInput.armorStacks = player.armorStacks;
      this.garrikAnimController.update(dt, this.garrikSyncInput);
      return;
    }

    if (this.lyraAnimController) {
      this.lyraSyncInput.animState = player.animState;
      this.lyraSyncInput.vx = player.vx;
      this.lyraSyncInput.vz = player.vz;
      this.lyraSyncInput.hp = player.hp;
      this.lyraSyncInput.respawnTimer = player.respawnTimer;
      this.lyraAnimController.update(dt, this.lyraSyncInput);
      return;
    }

    // Procedural animation for Vaelen, Lyra, Mirella (and Garrik placeholder)
    if (player.animState === 'run') {
      this.walkPhase += dt * 12;
      this.bodyGroup.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.12;
      this.weaponArm.rotation.x = Math.sin(this.walkPhase) * 0.35;
      this.offhandArm.rotation.x = -Math.sin(this.walkPhase) * 0.25;
    } else {
      this.bodyGroup.position.y *= 0.85;
      this.weaponArm.rotation.x *= 0.85;
      this.offhandArm.rotation.x *= 0.85;
    }

    if (
      player.animState === 'attack' ||
      player.animState === 'attack_light' ||
      player.animState === 'attack_heavy' ||
      player.animState === 'cast' ||
      player.animState === 'skill_slam'
    ) {
      this.attackPhase += dt * 18;
      this.weaponArm.rotation.x = -Math.sin(this.attackPhase) * 0.85;
    }
  }
}
