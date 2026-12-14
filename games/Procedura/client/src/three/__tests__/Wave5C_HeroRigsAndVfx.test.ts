import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  GroundTelegraphState,
  PlayerState,
  ProjectileKind,
  ProjectileState,
  SpawnerState,
  EnemyState,
} from '../../../../shared/protocol';
import {
  AssetManager,
  HERO_WEAPON_PROP_URLS,
  LYRA_TARGET_HEIGHT,
  LyraInstanceBundle,
  VaelenInstanceBundle,
  BedpaniaInstanceBundle,
  Batch4HeroInstanceBundle,
  MirellaInstanceBundle,
  GarrikInstanceBundle,
  computeFeetToBrowHeight,
  normalizeHeroScaleAndGround,
  resolveHumanoidBones,
} from '../AssetManager';
import { AnimationController, GarrikSyncInput } from '../AnimationController';
import { LyraRig } from '../LyraRig';
import { LyraAnimationController, LyraSyncInput } from '../LyraAnimationController';
import { VaelenRig } from '../VaelenRig';
import { VaelenAnimationController, VaelenSyncInput } from '../VaelenAnimationController';
import { MirellaRig } from '../MirellaRig';
import { MirellaAnimationController, MirellaSyncInput } from '../MirellaAnimationController';
import { BedpaniaRig } from '../BedpaniaRig';
import { BedpaniaAnimationController, BedpaniaSyncInput } from '../BedpaniaAnimationController';
import { SneaksworthRig } from '../SneaksworthRig';
import { SneaksworthAnimationController, SneaksworthSyncInput } from '../SneaksworthAnimationController';
import { BarnabyRig } from '../BarnabyRig';
import { BarnabyAnimationController, BarnabySyncInput } from '../BarnabyAnimationController';
import { ReginaldRig } from '../ReginaldRig';
import { ReginaldAnimationController, ReginaldSyncInput } from '../ReginaldAnimationController';
import { buildBrassDaggerMesh } from '../HeroAbilityMeshes';
import { HeroMesh } from '../../entities/HeroMesh';
import {
  EnemyMesh,
  GroundTelegraphMesh,
  LocalAimTelegraphMesh,
  ProjectileMesh,
  SpawnerMesh,
  clearViewerContext,
  setViewerLocalTeam,
} from '../../entities/DungeonEntities';

function buildStandardSkeleton(root: THREE.Object3D, footY: number, browY: number, hatMeshTopY?: number): {
  modelRoot: THREE.Group;
  bones: ReturnType<typeof resolveHumanoidBones>['bones'];
  allBones: THREE.Bone[];
} {
  const modelRoot = new THREE.Group();
  root.add(modelRoot);

  // Body mesh from footY to 1.60 + optional tall hat extending much higher
  const bodyGeo = new THREE.BoxGeometry(0.6, browY - footY, 0.4);
  bodyGeo.translate(0, (browY + footY) * 0.5, 0);
  modelRoot.add(new THREE.Mesh(bodyGeo, new THREE.MeshStandardMaterial({ color: 0x94a3b8 })));

  if (hatMeshTopY && hatMeshTopY > browY) {
    const hatGeo = new THREE.ConeGeometry(0.3, hatMeshTopY - browY, 8);
    hatGeo.translate(0, (hatMeshTopY + browY) * 0.5, 0);
    modelRoot.add(new THREE.Mesh(hatGeo, new THREE.MeshStandardMaterial({ color: 0x334155 })));
  }

  const mkBone = (name: string, parent: THREE.Object3D, x: number, y: number, z: number): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };

  const hipsY = footY + (browY - footY) * 0.52;
  const hips = mkBone('mixamorig:Hips', modelRoot, 0, hipsY, 0);
  const spine = mkBone('mixamorig:Spine', hips, 0, 0.14, 0);
  const spine1 = mkBone('mixamorig:Spine1', spine, 0, 0.14, 0);
  const spine2 = mkBone('mixamorig:Spine2', spine1, 0, 0.14, 0);
  const neck = mkBone('mixamorig:Neck', spine2, 0, 0.09, 0);
  const head = mkBone('mixamorig:Head', neck, 0, 0.08, 0);
  mkBone('mixamorig:HeadTop_End', head, 0, browY - (hipsY + 0.59), 0);

  const lShoulder = mkBone('mixamorig:LeftShoulder', spine2, 0.08, 0.05, 0);
  const lArm = mkBone('mixamorig:LeftArm', lShoulder, 0.15, 0, 0);
  const lFore = mkBone('mixamorig:LeftForeArm', lArm, 0.18, 0, 0);
  mkBone('mixamorig:LeftHand', lFore, 0.18, 0, 0);

  const rShoulder = mkBone('mixamorig:RightShoulder', spine2, -0.08, 0.05, 0);
  const rArm = mkBone('mixamorig:RightArm', rShoulder, -0.15, 0, 0);
  const rFore = mkBone('mixamorig:RightForeArm', rArm, -0.18, 0, 0);
  mkBone('mixamorig:RightHand', rFore, -0.18, 0, 0);

  const legDrop = (hipsY - footY) * 0.48;
  const lUp = mkBone('mixamorig:LeftUpLeg', hips, 0.11, -0.04, 0);
  const lLeg = mkBone('mixamorig:LeftLeg', lUp, 0, -legDrop, 0);
  mkBone('mixamorig:LeftFoot', lLeg, 0, -legDrop, 0);

  const rUp = mkBone('mixamorig:RightUpLeg', hips, -0.11, -0.04, 0);
  const rLeg = mkBone('mixamorig:RightLeg', rUp, 0, -legDrop, 0);
  mkBone('mixamorig:RightFoot', rLeg, 0, -legDrop, 0);

  modelRoot.updateMatrixWorld(true);
  const { bones, allBones } = resolveHumanoidBones(modelRoot);
  return { modelRoot, bones, allBones };
}

function makeMockPlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    id: 'p1',
    name: 'Tester',
    heroClass: 'garrik',
    ready: true,
    connected: true,
    slotIndex: 0,
    team: 'crimson',
    kills: 0,
    deaths: 0,
    hasBounty: false,
    hasBoardingPass: false,
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    aimAngle: 0,
    animState: 'idle',
    isPlacingTile: false,
    hp: 200,
    maxHp: 200,
    armorStacks: 0,
    level: 9,
    xp: 0,
    xpToNext: 100,
    gold: 0,
    bankedScore: 0,
    moveSpeed: 5,
    attackDamage: 20,
    respawnTimer: 0,
    cooldowns: { lmb: 0, q: 0, w: 0, e: 0, r: 0 },
    activeBuffs: { speed: 0, damage: 0, shield: 0, chilled: 0, burning: 0 },
    skillNodes: [],
    skillPoints: 0,
    upgrades: { damageTier: 0, maxHpTier: 0, speedTier: 0 },
    cards: [],
    pendingDraft: null,
    extracted: false,
    extractionOrder: 0,
    currentKillStreak: 0,
    score: {
      mobKills: 0,
      killStreakBest: 0,
      spawnerKills: 0,
      farmingScore: 0,
      tilesExplored: 0,
      levelsGained: 0,
      minibossDamage: 0,
      minibossKillBonus: 0,
      bossHunterScore: 0,
      sabotagePlays: 0,
      sabotagedCount: 0,
      sabotageScore: 0,
      extractionBonus: 0,
      totalScore: 0,
    },
    ...overrides,
  };
}

async function runTests(): Promise<void> {
  // -------------------------------------------------------------------------
  // 1. C-31: Feet-to-brow height normalization + boot-sole grounding
  // -------------------------------------------------------------------------
  {
    const rootNoHat = new THREE.Group();
    const skNoHat = buildStandardSkeleton(rootNoHat, 0.25, 1.85);
    const statureNoHat = computeFeetToBrowHeight(skNoHat.modelRoot, skNoHat.bones);
    assert.ok(statureNoHat.bodyHeight > 1.4 && statureNoHat.statureEstimate > 1.5, `Expected valid stature, got ${statureNoHat.statureEstimate}`);

    const rootTallHat = new THREE.Group();
    const skTallHat = buildStandardSkeleton(rootTallHat, 0.25, 1.85, 3.45);
    const statureTallHat = computeFeetToBrowHeight(skTallHat.modelRoot, skTallHat.bones);
    assert.ok(
      Math.abs(statureTallHat.statureEstimate - statureNoHat.statureEstimate) < 0.02,
      `Tall hat must not alter feet-to-brow stature (${statureTallHat.statureEstimate} vs ${statureNoHat.statureEstimate})`
    );

    const res = normalizeHeroScaleAndGround(skTallHat.modelRoot, skTallHat.bones, LYRA_TARGET_HEIGHT);
    assert.ok(Math.abs(res.boundingBox.min.y) < 0.001, `Boot soles must sit at y=0, got ${res.boundingBox.min.y}`);
    const expectedScale = LYRA_TARGET_HEIGHT / statureNoHat.statureEstimate;
    assert.ok(
      Math.abs(res.scaleFactor - expectedScale) < 0.05,
      `Scale should derive from feet-to-brow (${res.scaleFactor} vs ${expectedScale}), not full hat box`
    );
    console.log('PASS 1: C-31 feet-to-brow bone stature normalization & y=0 grounding verified');
  }

  // -------------------------------------------------------------------------
  // 2. AssetManager.loadHeroWeaponProp & mountHeroWeaponProp Node-safe procedural fallbacks
  // -------------------------------------------------------------------------
  {
    const assets = AssetManager.getInstance();
    for (const url of Object.values(HERO_WEAPON_PROP_URLS)) {
      const prop = await assets.loadHeroWeaponProp(url);
      assert.equal(prop, null, `${url} returns null cleanly in headless Node without hanging`);
    }
    const mounted = new THREE.Group();
    const holder = assets.mountHeroWeaponProp(
      mounted,
      HERO_WEAPON_PROP_URLS.brass_dagger,
      buildBrassDaggerMesh
    );
    assert.ok(holder.children.length > 0, 'mountHeroWeaponProp must populate procedural fallback immediately');
    console.log('PASS 2: All 5 HERO_WEAPON_PROP_URLS Node-safe & mountHeroWeaponProp immediate fallback verified');
  }

  // -------------------------------------------------------------------------
  // 3. Full Animation Parity Across All 8 Heroes + No Shared Ability Animations
  // -------------------------------------------------------------------------
  {
    // 3a. Garrik
    const gRoot = new THREE.Group();
    const gSk = buildStandardSkeleton(gRoot, 0, 1.55);
    const gBundle: GarrikInstanceBundle = {
      root: gRoot,
      modelRoot: gSk.modelRoot,
      weaponSocket: new THREE.Group(),
      weaponMesh: new THREE.Group(),
      motionBlurArc: new THREE.Mesh(),
      animations: [],
      mithrilMaterials: [],
      bones: gSk.bones,
      allBones: gSk.allBones,
      boneCount: gSk.allBones.length,
      animationMode: 'procedural-rig',
      isRigged: true,
    };
    const gCtrl = new AnimationController(gBundle);
    const gBase: GarrikSyncInput = { animState: 'idle', vx: 0, vz: 0, hp: 200, respawnTimer: 0, armorStacks: 0 };
    for (const st of ['attack_light', 'attack_heavy', 'skill_charge', 'skill_slam', 'hit', 'victory'] as const) {
      gCtrl.update(0.1, { ...gBase, animState: st });
      assert.equal(gCtrl.getState(), st);
    }

    // 3b. Lyra (aim_deadeye, hit, victory)
    const lRoot = new THREE.Group();
    const lSk = buildStandardSkeleton(lRoot, 0, 1.6);
    const lBundle: LyraInstanceBundle = {
      root: lRoot,
      modelRoot: lSk.modelRoot,
      shieldBowMesh: new THREE.Group(),
      animations: [],
      bones: lSk.bones,
      allBones: lSk.allBones,
      boneCount: lSk.allBones.length,
      animationMode: 'procedural-rig',
      isRigged: true,
    };
    const lRig = new LyraRig(lBundle);
    const lCtrl = new LyraAnimationController(lBundle, lRig);
    const lBase: LyraSyncInput = { animState: 'idle', vx: 0, vz: 0, hp: 140, respawnTimer: 0 };
    lCtrl.update(0.2, { ...lBase, animState: 'aim_deadeye' });
    assert.equal(lCtrl.getState(), 'aim_deadeye');
    lCtrl.update(0.1, { ...lBase, animState: 'hit' });
    assert.equal(lCtrl.getState(), 'hit');
    lCtrl.update(0.1, { ...lBase, animState: 'victory' });
    assert.equal(lCtrl.getState(), 'victory');

    // 3c. Vaelen (salveJarProp on reheal_salve, hit, victory)
    const vRoot = new THREE.Group();
    const vSk = buildStandardSkeleton(vRoot, 0, 1.55);
    const vBundle: VaelenInstanceBundle = {
      root: vRoot,
      modelRoot: vSk.modelRoot,
      headTopBone: null,
      animations: [],
      bones: vSk.bones,
      allBones: vSk.allBones,
      boneCount: vSk.allBones.length,
      animationMode: 'procedural-rig',
      isRigged: true,
    };
    const vRig = new VaelenRig(vBundle);
    const vCtrl = new VaelenAnimationController(vBundle, vRig);
    const vBase: VaelenSyncInput = { animState: 'idle', vx: 0, vz: 0, hp: 160, respawnTimer: 0, selfBurnStacks: 0, rehealTimer: 0 };
    vCtrl.update(0.1, vBase);
    assert.equal(vRig.salveJarProp.visible, false);
    vCtrl.update(0.1, { ...vBase, animState: 'reheal_salve' });
    assert.equal(vRig.salveJarProp.visible, true, 'salveJarProp must be visible during reheal_salve');
    for (const st of ['hit', 'victory'] as const) {
      vCtrl.update(0.1, { ...vBase, animState: st });
      assert.equal(vCtrl.getState(), st);
    }

    // 3d. Mirella (cast_blizzard, hit, victory)
    const mRoot = new THREE.Group();
    const mSk = buildStandardSkeleton(mRoot, 0, 1.55);
    const mBundle: MirellaInstanceBundle = {
      root: mRoot,
      modelRoot: mSk.modelRoot,
      headTopBone: null,
      headFrontNode: null,
      animations: [],
      materials: [],
      selfChillHandles: [],
      bones: mSk.bones,
      allBones: mSk.allBones,
      boneCount: mSk.allBones.length,
      animationMode: 'procedural-rig',
      isRigged: true,
      normalizedHeight: 2.35,
      scaleFactor: 1.5,
      boundingBox: new THREE.Box3(),
    };
    const mRig = new MirellaRig(mBundle);
    const mCtrl = new MirellaAnimationController(mBundle, mRig);
    const mBase: MirellaSyncInput = { animState: 'idle', vx: 0, vz: 0, hp: 140, respawnTimer: 0, selfChillActive: false };
    for (const st of ['cast_frost', 'cast_freeze', 'cast_pillar', 'cast_blizzard', 'hit', 'victory'] as const) {
      mCtrl.update(0.1, { ...mBase, animState: st });
      assert.equal(mCtrl.getState(), st);
    }

    // 3e. Bedpania (bedpanProp on cast_bedside & victory, hit)
    const bdRoot = new THREE.Group();
    const bdSk = buildStandardSkeleton(bdRoot, 0, 1.55);
    const bdBundle: BedpaniaInstanceBundle = {
      root: bdRoot,
      modelRoot: bdSk.modelRoot,
      headTopBone: null,
      headFrontNode: null,
      animations: [],
      materials: [],
      tonicHandles: [],
      bones: bdSk.bones,
      allBones: bdSk.allBones,
      boneCount: bdSk.allBones.length,
      animationMode: 'procedural-rig',
      isRigged: true,
      normalizedHeight: 2.38,
      scaleFactor: 1.5,
      boundingBox: new THREE.Box3(),
    };
    const bdRig = new BedpaniaRig(bdBundle);
    const bdCtrl = new BedpaniaAnimationController(bdBundle, bdRig);
    const bdBase: BedpaniaSyncInput = { animState: 'idle', vx: 0, vz: 0, hp: 175, respawnTimer: 0 };
    bdCtrl.update(0.1, bdBase);
    assert.equal(bdRig.bedpanProp.visible, false);
    bdCtrl.update(0.1, { ...bdBase, animState: 'cast_bedside' });
    assert.equal(bdRig.bedpanProp.visible, true, 'bedpanProp must appear during cast_bedside');
    bdCtrl.update(0.1, { ...bdBase, animState: 'hit' });
    assert.equal(bdCtrl.getState(), 'hit');
    bdCtrl.update(0.1, { ...bdBase, animState: 'victory' });
    assert.equal(bdCtrl.getState(), 'victory');
    assert.equal(bdRig.bedpanProp.visible, true, 'bedpanProp must appear during victory');

    // 3f. Sneaksworth (twin brass daggers, split cast_smoke vs cast_curtain, 8-way kinematics, hit, victory)
    const snRoot = new THREE.Group();
    const snSk = buildStandardSkeleton(snRoot, 0, 1.55);
    const snBundle: Batch4HeroInstanceBundle = {
      root: snRoot,
      modelRoot: snSk.modelRoot,
      headTopBone: null,
      headFrontNode: null,
      animations: [],
      materials: [],
      bones: snSk.bones,
      allBones: snSk.allBones,
      boneCount: snSk.allBones.length,
      animationMode: 'procedural-rig',
      isRigged: true,
      normalizedHeight: 2.28,
      scaleFactor: 1.45,
      boundingBox: new THREE.Box3(),
    };
    const snRig = new SneaksworthRig(snBundle);
    assert.ok(snRig.leftDaggerProp.children.length > 0 && snRig.rightDaggerProp.children.length > 0);
    assert.equal(snRig.jingleBellsGroup.children.length, 4);
    const snCtrl = new SneaksworthAnimationController(snBundle, snRig);
    const snBase: SneaksworthSyncInput = { animState: 'idle', vx: 0, vz: 0, hp: 162, respawnTimer: 0 };
    snCtrl.update(0.15, { ...snBase, animState: 'run', vx: 4.5, vz: 0, aimAngle: 0 });
    assert.equal(snCtrl.getState(), 'run');
    snCtrl.update(0.12, { ...snBase, animState: 'cast_smoke' });
    const smokeHipsY = snSk.bones.hips!.position.y;
    snCtrl.update(0.18, { ...snBase, animState: 'cast_curtain' });
    const curtainHipsY = snSk.bones.hips!.position.y;
    assert.ok(curtainHipsY > smokeHipsY, 'cast_curtain leap must raise hips above cast_smoke crouch');
    snCtrl.update(0.1, { ...snBase, animState: 'hit' });
    assert.equal(snCtrl.getState(), 'hit');
    snCtrl.update(0.1, { ...snBase, animState: 'victory' });
    assert.equal(snCtrl.getState(), 'victory');

    // 3g. Barnaby (4 SkeletonInternRig + clipboard/picket sign + split cast_intern vs cast_takeover + hit + victory)
    const baRoot = new THREE.Group();
    const baSk = buildStandardSkeleton(baRoot, 0, 1.55);
    const baBundle: Batch4HeroInstanceBundle = {
      root: baRoot,
      modelRoot: baSk.modelRoot,
      headTopBone: null,
      headFrontNode: null,
      animations: [],
      materials: [],
      bones: baSk.bones,
      allBones: baSk.allBones,
      boneCount: baSk.allBones.length,
      animationMode: 'procedural-rig',
      isRigged: true,
      normalizedHeight: 2.24,
      scaleFactor: 1.44,
      boundingBox: new THREE.Box3(),
    };
    const baRig = new BarnabyRig(baBundle);
    assert.equal(baRig.internRigs.length, 4);
    const baCtrl = new BarnabyAnimationController(baBundle, baRig);
    const baBase: BarnabySyncInput = { animState: 'idle', vx: 0, vz: 0, hp: 165, respawnTimer: 0, internStacks: 3 };
    baCtrl.update(0.1, { ...baBase, auditStrikeTimer: 2.0 });
    assert.equal(baRig.internRigs[0].picketSignMesh.visible, true, 'interns must raise picket signs during auditStrikeTimer');
    baCtrl.update(0.15, { ...baBase, animState: 'cast_intern' });
    assert.equal(baCtrl.getState(), 'cast_intern');
    baCtrl.update(0.15, { ...baBase, animState: 'cast_takeover' });
    assert.equal(baCtrl.getState(), 'cast_takeover');
    assert.equal(baRig.stampProp.visible, true, 'stampProp visible during cast_takeover');
    baCtrl.update(0.1, { ...baBase, animState: 'hit' });
    assert.equal(baCtrl.getState(), 'hit');
    baCtrl.update(0.1, { ...baBase, animState: 'victory' });
    assert.equal(baCtrl.getState(), 'victory');

    // 3h. Reginald (Hoard-scaled trunkProp + coinPoints + multi-bone cast_valise + hit + victory)
    const rgRoot = new THREE.Group();
    const rgSk = buildStandardSkeleton(rgRoot, 0, 1.6);
    const rgBundle: Batch4HeroInstanceBundle = {
      root: rgRoot,
      modelRoot: rgSk.modelRoot,
      headTopBone: null,
      headFrontNode: null,
      animations: [],
      materials: [],
      bones: rgSk.bones,
      allBones: rgSk.allBones,
      boneCount: rgSk.allBones.length,
      animationMode: 'procedural-rig',
      isRigged: true,
      normalizedHeight: 2.54,
      scaleFactor: 1.58,
      boundingBox: new THREE.Box3(),
    };
    const rgRig = new ReginaldRig(rgBundle);
    const rgCtrl = new ReginaldAnimationController(rgBundle, rgRig);
    const rgBase: ReginaldSyncInput = { animState: 'idle', vx: 0, vz: 0, hp: 215, respawnTimer: 0, hoardStacks: 0 };
    rgCtrl.update(0.1, { ...rgBase, hoardStacks: 0 });
    const scale0 = rgRig.trunkProp.scale.x;
    assert.equal(rgRig.coinPoints.visible, false);
    rgCtrl.update(0.1, { ...rgBase, hoardStacks: 4 });
    assert.ok(rgRig.trunkProp.scale.x > scale0, 'trunkProp must scale up with Hoard stacks');
    assert.equal(rgRig.coinPoints.visible, true, 'coinPoints must spill at high Hoard stacks');
    const restLeftArm = rgSk.bones.leftArm!.quaternion.clone();
    const restSpine = rgSk.bones.spine!.quaternion.clone();
    rgCtrl.update(0.18, { ...rgBase, animState: 'cast_valise' });
    assert.ok(rgSk.bones.leftArm!.quaternion.angleTo(restLeftArm) > 0.1, 'cast_valise must articulate leftArm too');
    assert.ok(rgSk.bones.spine!.quaternion.angleTo(restSpine) > 0.05, 'cast_valise must articulate spine');
    rgCtrl.update(0.1, { ...rgBase, animState: 'hit' });
    assert.equal(rgCtrl.getState(), 'hit');
    rgCtrl.update(0.1, { ...rgBase, animState: 'victory' });
    assert.equal(rgCtrl.getState(), 'victory');

    console.log('PASS 3: Full 8-hero animation parity, weapon sockets & no shared ability states verified');
  }

  // -------------------------------------------------------------------------
  // 4. HeroMesh: Reginald 4-pip Hoard bar, Bandage Ribbons, Lv 9 Capstone Evolutions
  // -------------------------------------------------------------------------
  {
    const regPlayer = makeMockPlayer({
      heroClass: 'reginald',
      hp: 215,
      maxHp: 215,
      hoardStacks: 3,
      shieldHp: 45,
      skillNodes: ['reginald_A6k'],
    });
    const heroMesh = new HeroMesh(regPlayer, true);
    heroMesh.syncFromState(regPlayer, true, 0.016);

    const hoardPips = heroMesh.root.getObjectByName('hoard_pips');
    assert.ok(hoardPips && hoardPips.visible, 'Reginald 4-pip Hoard bar must be visible');
    const fillMeshes = hoardPips.children.filter((_, i) => i % 2 === 1) as THREE.Mesh[];
    assert.equal(fillMeshes.length, 4);
    const c2 = (fillMeshes[2].material as THREE.MeshBasicMaterial).color.getHex();
    const c3 = (fillMeshes[3].material as THREE.MeshBasicMaterial).color.getHex();
    assert.equal(c2, 0xfbbf24);
    assert.equal(c3, 0x1e293b);

    const bandages = heroMesh.root.getObjectByName('shield_bandage_ribbons');
    assert.ok(bandages && bandages.visible, 'Orbiting bandage ribbons visible while shieldHp > 0');

    const capstone = heroMesh.root.getObjectByName('capstone_aura');
    assert.ok(capstone && capstone.visible && capstone.children.length > 0, 'Lv 9 capstone aura visible');

    heroMesh.dispose();
    clearViewerContext();
    console.log('PASS 4: HeroMesh Hoard pips, orbiting bandage ribbons & Lv 9 capstone evolution verified');
  }

  // -------------------------------------------------------------------------
  // 5. DungeonEntities: Projectiles, C-33 Darkened Telegraphs, Brinemantle, Concealment, M-12, M-13, Aim Cones
  // -------------------------------------------------------------------------
  {
    // 5a. Projectiles
    const projKinds: ProjectileKind[] = [
      'arrow',
      'hunters_mark',
      'briar_pod',
      'vault_dash_trail',
      'fireball',
      'ice_shard',
      'leech_bolt',
      'poultice_jar',
      'poultice_splash',
      'intern_bolt',
      'form_stamp',
      'valise_arc',
      'valise_toss',
      'vault_drop_meteor',
      'curtain_call',
      'shadow_lunge',
      'smoke_bomb',
      'boot_jingle_ring',
      'unburdened_cleave',
      'shield_bash',
    ];
    for (const kind of projKinds) {
      const p: ProjectileState = {
        id: `pr_${kind}`,
        ownerId: 'p1',
        kind,
        x: 1,
        z: 2,
        vx: 4,
        vz: 0,
        aimAngle: 0.4,
        radius: 2.2,
        ttl: 0.4,
        maxTtl: 1.0,
        color: '#f59e0b',
      };
      const pm = new ProjectileMesh(p);
      assert.ok(pm.root.children.length > 0, `ProjectileMesh(${kind}) must build 3D geometry`);
      pm.sync(p, 0.016);
      pm.dispose();
    }

    // 5b. GroundTelegraphMesh: C-33 dark floor, Brinemantle 3 telegraphs, 3D blizzard, Auditor, concealment
    setViewerLocalTeam('crimson');
    const concealedTg: GroundTelegraphState = {
      id: 'tg_trap',
      ownerId: 'p2',
      kind: 'briar_snare',
      x: 5,
      z: 5,
      radius: 2.6,
      ttl: 3.0,
      maxTtl: 4.0,
      color: '#4ade80',
      concealedFromTeam: 'crimson',
    };
    const trapMesh = new GroundTelegraphMesh(concealedTg);
    assert.equal(trapMesh.root.visible, false, 'Concealed trap hidden from enemy team');
    trapMesh.sync(concealedTg, 'cobalt');
    assert.equal(trapMesh.root.visible, true, 'Concealed trap visible to allied team');
    trapMesh.dispose();

    for (const kind of [
      'tidal_edict',
      'drowned_grasp',
      'gilded_tithe',
      'boss_smash',
      'blizzard_storm',
      'auditor_takeover',
      'emergency_ward',
      'meteor_crater',
      'flame_wall',
    ] as const) {
      const tg: GroundTelegraphState = {
        id: `tg_${kind}`,
        ownerId: 'boss',
        kind,
        x: 0,
        z: 0,
        radius: 3.5,
        length: kind === 'tidal_edict' ? 22 : kind === 'flame_wall' ? 6 : undefined,
        ttl: 1.2,
        maxTtl: 2.0,
        color: '#14b8a6',
      };
      const tm = new GroundTelegraphMesh(tg);
      if (kind === 'tidal_edict' || kind === 'drowned_grasp' || kind === 'gilded_tithe' || kind === 'boss_smash') {
        assert.ok(tm.root.getObjectByName('telegraph_dark_floor'), `C-33 dark floor expected on ${kind}`);
      }
      if (kind === 'blizzard_storm') {
        assert.ok(tm.root.getObjectByName('BlizzardStorm3D'), '3D blizzard storm expected');
      }
      if (kind === 'auditor_takeover') {
        assert.ok(tm.root.getObjectByName('AuditorTakeover3D'), '3D Auditor takeover expected');
      }
      tm.sync(tg);
      tm.dispose();
    }

    // 5c. LocalAimTelegraphMesh cones
    const aim = new LocalAimTelegraphMesh();
    aim.update(makeMockPlayer({ heroClass: 'sneaksworth' }), 2, 0, 0, true);
    assert.deepEqual(aim.getConeConfig(), { radius: 3.0, arcDegrees: 100 });
    aim.update(makeMockPlayer({ heroClass: 'reginald' }), 2, 0, 0, true);
    assert.deepEqual(aim.getConeConfig(), { radius: 3.4, arcDegrees: 115 });
    aim.update(makeMockPlayer({ heroClass: 'garrik', skillNodes: ['garrik_B1b'] }), 2, 0, 0, true);
    assert.deepEqual(aim.getConeConfig(), { radius: 3.5, arcDegrees: 140 });
    aim.update(makeMockPlayer({ heroClass: 'lyra' }), 5, 0, 0, true);
    assert.equal(aim.getConeConfig(), null);

    // 5d. M-12 SpawnerMesh proximity/damage visibility & EnemyMesh Tier III crown + M-13 dispose
    const spawner: SpawnerState = {
      id: 'sp1',
      tileId: 't1',
      kind: 'goblin_camp',
      name: 'Camp',
      x: 50,
      z: 50,
      hp: 400,
      maxHp: 400,
      tier: 3,
      awake: false,
    };
    const spMesh = new SpawnerMesh(spawner);
    spMesh.sync(spawner, 1.0, undefined, false);
    const barWhenHidden = spMesh.root.children.find((c) => c.position.y > 2);
    assert.ok(barWhenHidden && barWhenHidden.visible === false, 'M-12 spawner HP bar hidden at full HP out of range');
    spMesh.sync(spawner, 1.1, undefined, true);
    assert.equal(barWhenHidden!.visible, true, 'M-12 spawner HP bar visible when hero in range');
    spMesh.sync({ ...spawner, hp: 200 }, 1.2, undefined, false);
    assert.equal(barWhenHidden!.visible, true, 'M-12 spawner HP bar visible when damaged');

    const eliteT2: EnemyState = {
      id: 'e2',
      kind: 'orc',
      role: 'melee',
      name: 'Tier2 Champion',
      x: 0,
      z: 0,
      aimAngle: 0,
      hp: 300,
      maxHp: 300,
      scale: 1.2,
      state: 'idle',
      tier: 2,
      elite: true,
    };
    const em2 = new EnemyMesh(eliteT2);
    // Tier II elite has no crown; Tier III elite gets gold crown (more root children)
    const em3 = new EnemyMesh({ ...eliteT2, id: 'e3', tier: 3 });
    assert.equal(em3.root.children.length, em2.root.children.length + 1, 'M-12 gold crown gated on Tier III elites');
    em2.dispose();
    em3.dispose();

    // 5e. Dedicated Act 3 World Bosses (skald_vyr, brinemantle, balgorath) wire rigged controllers & dispose cleanly
    const bossOrigin = new THREE.Vector3();
    for (const [bossId, tgKind] of [
      ['skald_vyr', 'boss_frost_breath'],
      ['brinemantle', 'tidal_edict'],
      ['balgorath', 'boss_superheated_nova'],
    ] as const) {
      const bossState: EnemyState = {
        id: `wb_${bossId}`,
        kind: 'world_boss',
        role: 'melee',
        name: bossId,
        x: 0,
        z: 0,
        aimAngle: 0,
        hp: 3500,
        maxHp: 3500,
        scale: 2.1,
        state: 'spawning',
        isBoss: true,
        worldBossId: bossId,
        novaRampStacks: 2,
      };
      const bossMesh = new EnemyMesh(bossState);
      assert.equal(
        bossMesh.getWorldBossCastOrigin(bossOrigin),
        true,
        `${bossId} EnemyMesh must mount DedicatedWorldBossInstance with valid cast socket`
      );
      bossMesh.sync(bossState, 0.05);
      bossMesh.sync({ ...bossState, state: 'chase', x: 1.5, z: 0.5 }, 0.05);
      bossMesh.sync({ ...bossState, state: 'attack', channeling: true, windupProgress: 0.6 }, 0.05, undefined, tgKind);
      bossMesh.sync({ ...bossState, state: 'stunned', hp: 3100 }, 0.05);
      bossMesh.beginDeath();
      bossMesh.updateDeath(0.2);
      bossMesh.dispose();
    }

    console.log('PASS 5: DungeonEntities telegraphs, Brinemantle, projectiles, M-12 & M-13 verified');
  }

  console.log('ALL WAVE 5C HERO RIGS & VFX TESTS PASSED (5/5)');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
