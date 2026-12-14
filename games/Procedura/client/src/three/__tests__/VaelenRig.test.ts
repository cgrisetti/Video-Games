import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  VAELEN_TARGET_HEIGHT,
  VaelenInstanceBundle,
  detectVaelenAnimationMode,
  normalizeBoneName,
  resolveHumanoidBones,
} from '../AssetManager';
import { VaelenRig } from '../VaelenRig';
import {
  VAELEN_CROSSFADE_DURATION,
  VaelenAnimationController,
  VaelenSyncInput,
} from '../VaelenAnimationController';

/**
 * Builds a deterministic 22-bone Mixamo humanoid rig matching vaelen.glb's inspected hierarchy
 * (including mixamorig:HeadTop_End, Spine2, RightHand, LeftHand) for headless Three.js unit testing.
 */
function buildSyntheticVaelenBundle(): VaelenInstanceBundle {
  const root = new THREE.Group();
  const modelRoot = new THREE.Group();
  root.add(modelRoot);

  const mkBone = (name: string, x: number, y: number, z: number, parent: THREE.Object3D): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };

  const hips = mkBone('mixamorig:Hips', 0, 0.74, 0.02, modelRoot);
  const spine = mkBone('mixamorig:Spine', 0, 0.11, 0, hips);
  const spine1 = mkBone('mixamorig:Spine1', 0, 0.11, 0, spine);
  const spine2 = mkBone('mixamorig:Spine2', 0, 0.12, 0, spine1);
  const neck = mkBone('mixamorig:Neck', 0, 0.08, 0, spine2);
  const head = mkBone('mixamorig:Head', 0, 0.07, 0, neck);
  const headTop = mkBone('mixamorig:HeadTop_End', 0, 0.32, 0, head);

  const lShoulder = mkBone('mixamorig:LeftShoulder', 0.05, 0.06, 0, spine2);
  const lArm = mkBone('mixamorig:LeftArm', 0.18, 0, 0, lShoulder);
  const lForeArm = mkBone('mixamorig:LeftForeArm', 0.2, 0, 0, lArm);
  mkBone('mixamorig:LeftHand', 0.23, 0, 0, lForeArm);

  const rShoulder = mkBone('mixamorig:RightShoulder', -0.05, 0.06, 0, spine2);
  const rArm = mkBone('mixamorig:RightArm', -0.18, 0, 0, rShoulder);
  const rForeArm = mkBone('mixamorig:RightForeArm', -0.18, 0, 0, rArm);
  mkBone('mixamorig:RightHand', -0.24, 0, 0, rForeArm);

  const lUpLeg = mkBone('mixamorig:LeftUpLeg', 0.1, -0.07, 0, hips);
  const lLeg = mkBone('mixamorig:LeftLeg', 0, -0.28, 0, lUpLeg);
  mkBone('mixamorig:LeftFoot', 0, -0.27, 0, lLeg);

  const rUpLeg = mkBone('mixamorig:RightUpLeg', -0.1, -0.07, 0, hips);
  const rLeg = mkBone('mixamorig:RightLeg', 0, -0.28, 0, rUpLeg);
  mkBone('mixamorig:RightFoot', 0, -0.27, 0, rLeg);

  root.updateMatrixWorld(true);
  const { bones, allBones } = resolveHumanoidBones(modelRoot);

  return {
    root,
    modelRoot,
    headTopBone: headTop,
    animations: [],
    bones,
    allBones,
    boneCount: allBones.length,
    animationMode: detectVaelenAnimationMode([]),
    isRigged: true,
  };
}

function makeInput(overrides: Partial<VaelenSyncInput> = {}): VaelenSyncInput {
  return {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 130,
    respawnTimer: 0,
    selfBurnStacks: 0,
    rehealTimer: 0,
    aimAngle: 0,
    ...overrides,
  };
}

function runVaelenRigTests(): void {
  console.log('=== Abuelo ("The Accidental Ash-Maker") Skeletal Rig, Bone VFX & Animation Tests ===');

  // Test 1 (AC1): Real vaelen.glb asset exists on disk with 28 joints, HeadTop_End, 1.65 height & +Z facing
  {
    const glbPath = path.resolve(process.cwd(), 'client/public/models/vaelen/vaelen.glb');
    assert.ok(fs.existsSync(glbPath), 'AC1: client/public/models/vaelen/vaelen.glb exists');
    const buf = fs.readFileSync(glbPath);
    assert.equal(buf.subarray(0, 4).toString('utf8'), 'glTF', 'Valid binary glTF magic header');
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
    const jointNames: string[] = gltf.skins[0].joints.map((idx: number) => gltf.nodes[idx].name);
    assert.equal(jointNames.length, 28, 'vaelen.glb has 28 skeletal joints');
    assert.ok(
      jointNames.some((n) => normalizeBoneName(n) === 'headtopend'),
      'vaelen.glb exposes mixamorig:HeadTop_End bone for hat-tip ember emitter'
    );
    assert.equal(VAELEN_TARGET_HEIGHT, 1.65, 'VAELEN_TARGET_HEIGHT matches approved 1.65 scale');
    console.log('✓ Test 1 (AC1): vaelen.glb disk integrity, 28 joints, HeadTop_End & 1.65 scale verified');
  }

  // Test 2 (AC1 & AC2): Zero T-Pose on spawn, hat-tip anchor, hand muzzles, and 0.15s idle <-> run crossfade
  {
    const bundle = buildSyntheticVaelenBundle();
    const restRightArmQuat = bundle.bones.rightArm!.quaternion.clone();
    const rig = new VaelenRig(bundle);
    const ctrl = new VaelenAnimationController(bundle, rig);

    assert.equal(ctrl.getState(), 'idle', 'AC1: Immediately enters idle on frame 0');
    const angleDiff = bundle.bones.rightArm!.quaternion.angleTo(restRightArmQuat);
    assert.ok(angleDiff > 0.4, `AC1: Arms lowered out of T-Pose on frame 0 (diff=${angleDiff.toFixed(2)} rad)`);
    assert.equal(rig.hatAnchor.parent, bundle.headTopBone, 'AC1: Hat flame anchored to HeadTop_End bone');
    assert.equal(rig.rightHandPropSocket.parent, bundle.bones.rightHand, 'Optional RightHand prop socket mounted');

    // Crossfade idle -> run
    ctrl.update(0.05, makeInput({ animState: 'run', vx: 0, vz: 6.0 }));
    assert.equal(ctrl.getState(), 'run');
    assert.ok(
      ctrl.getTransitionProgress() > 0 && ctrl.getTransitionProgress() < 1,
      'AC2: Mid-crossfade at 0.05s of 0.15s transition'
    );
    ctrl.update(VAELEN_CROSSFADE_DURATION, makeInput({ animState: 'run', vx: 0, vz: 6.0 }));
    assert.equal(ctrl.getTransitionProgress(), 1, 'Crossfade completes cleanly after 0.15s');

    // 8-way strafing direction check (facing +Z: +X is character-left, -X is character-right)
    ctrl.update(0.08, makeInput({ animState: 'run', vx: 6.0, vz: 0, aimAngle: 0 }));
    assert.equal(ctrl.getLocomotionDirection(), 'strafe_left', '8-way locomotion detects strafe_left');
    ctrl.update(0.08, makeInput({ animState: 'run', vx: -6.0, vz: 0, aimAngle: 0 }));
    assert.equal(ctrl.getLocomotionDirection(), 'strafe_right', '8-way locomotion detects strafe_right');
    console.log('✓ Test 2 (AC1/AC2): Zero T-Pose spawn, hat-tip anchor, & 0.15s idle <-> run crossfade verified');
  }

  // Test 3 (AC2 & AC3): Bone-anchored RightHand muzzle world position & cast states + Self-Burn VFX
  {
    const bundle = buildSyntheticVaelenBundle();
    const rig = new VaelenRig(bundle);
    const ctrl = new VaelenAnimationController(bundle, rig);

    const handA = new THREE.Vector3();
    const handB = new THREE.Vector3();
    rig.getHandWorldPosition('right', handA);

    bundle.root.rotation.y = Math.PI / 2;
    ctrl.update(0.1, makeInput({ animState: 'cast_firebolt' }));
    assert.equal(ctrl.getState(), 'cast_firebolt');
    rig.getHandWorldPosition('right', handB);
    assert.ok(handA.distanceTo(handB) > 0.15, 'AC2: RightHand world muzzle tracks bone transform cleanly');

    // Verify Q, W, R states and Self-Burn smoke intensification
    ctrl.update(0.08, makeInput({ animState: 'cast_nova', selfBurnStacks: 1 }));
    assert.equal(ctrl.getState(), 'cast_nova');
    const burnOpacity1 = (rig.ponchoSmokePoints.material as THREE.PointsMaterial).opacity;

    ctrl.update(0.15, makeInput({ animState: 'cast_wall', selfBurnStacks: 2 }));
    assert.equal(ctrl.getState(), 'cast_wall');

    ctrl.update(0.25, makeInput({ animState: 'cast_meteor', selfBurnStacks: 3 }));
    assert.equal(ctrl.getState(), 'cast_meteor');
    const burnOpacity3 = (rig.ponchoSmokePoints.material as THREE.PointsMaterial).opacity;
    assert.ok(burnOpacity3 > burnOpacity1, 'AC3: Self-Burn smoke/embers intensify from 1x -> 3x stacks');
    console.log('✓ Test 3 (AC2/AC3): Hand muzzle world tracking, Q/W/R animations & Self-Burn VFX verified');
  }

  // Test 4 (AC4): Cooling Salve reheal_salve animation & herbal mist VFX
  {
    const bundle = buildSyntheticVaelenBundle();
    const rig = new VaelenRig(bundle);
    const ctrl = new VaelenAnimationController(bundle, rig);

    assert.equal(rig.rehealMistPoints.visible, false, 'Herbal mist hidden when not rehealing');
    ctrl.update(0.22, makeInput({ animState: 'reheal_salve', rehealTimer: 1.3 }));
    assert.equal(ctrl.getState(), 'reheal_salve');
    assert.equal(rig.rehealMistPoints.visible, true, 'AC4: Cooling Salve activates cool-green herbal mist VFX');
    console.log('✓ Test 4 (AC4): Cooling Salve reheal_salve animation & herbal mist VFX verified');
  }

  // Test 5 (AC5): Death backward topple clamp & clean Fountain respawn reset to idle
  {
    const bundle = buildSyntheticVaelenBundle();
    const rig = new VaelenRig(bundle);
    const ctrl = new VaelenAnimationController(bundle, rig);

    // Step realistic 50ms ticks (update clamps single-frame dt to 0.1s) for 0.8s death topple
    for (let i = 0; i < 16; i++) {
      ctrl.update(0.05, makeInput({ animState: 'die', hp: 0, respawnTimer: 4.5 }));
    }
    assert.equal(ctrl.getState(), 'die');
    const fallenHipsY = bundle.bones.hips!.position.y;
    assert.ok(fallenHipsY < 0.3, `AC5: Comic death topple drops hips to ground (got ${fallenHipsY.toFixed(2)})`);

    // Respawn resets cleanly to idle & standing hips height after crossfade
    for (let i = 0; i < 6; i++) {
      ctrl.update(0.05, makeInput({ animState: 'idle', hp: 130, respawnTimer: 0 }));
    }
    assert.equal(ctrl.getState(), 'idle');
    assert.ok(bundle.bones.hips!.position.y > 0.65, `AC5: Respawn cleanly restores standing idle posture (got ${bundle.bones.hips!.position.y.toFixed(2)})`);
    console.log('✓ Test 5 (AC5): Death topple clamp & clean Fountain respawn reset verified');
  }

  console.log('ALL 5 DETERMINISTIC ABUELO RIG & ANIMATION TESTS PASSED!');
}

runVaelenRigTests();
