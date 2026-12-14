import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  AnimationController,
  CROSSFADE_DURATION,
  GarrikSyncInput,
} from '../AnimationController.js';
import {
  GarrikInstanceBundle,
  detectAnimationMode,
  normalizeBoneName,
  resolveGarrikBones,
} from '../AssetManager.js';

function createSyntheticMixamoGarrikBundle(
  useMixamoPrefix: boolean,
  clips: THREE.AnimationClip[] = []
): {
  bundle: GarrikInstanceBundle;
  restQuats: Map<string, THREE.Quaternion>;
} {
  const prefix = useMixamoPrefix ? 'mixamorig:' : '';
  const root = new THREE.Group();
  const modelRoot = new THREE.Group();
  root.add(modelRoot);

  const makeBone = (name: string, parent: THREE.Object3D, pos: [number, number, number]): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = `${prefix}${name}`;
    b.position.set(pos[0], pos[1], pos[2]);
    parent.add(b);
    return b;
  };

  const hips = makeBone('Hips', modelRoot, [0, 0.75, 0]);
  const spine = makeBone('Spine', hips, [0, 0.14, 0]);
  const spine1 = makeBone('Spine1', spine, [0, 0.14, 0]);
  const spine2 = makeBone('Spine2', spine1, [0, 0.14, 0]);
  const neck = makeBone('Neck', spine2, [0, 0.12, 0]);
  makeBone('Head', neck, [0, 0.12, 0]);

  const lShoulder = makeBone('LeftShoulder', spine2, [0.08, 0.12, 0]);
  const lArm = makeBone('LeftArm', lShoulder, [0.28, 0, 0]);
  const lForeArm = makeBone('LeftForeArm', lArm, [0.3, 0, 0]);
  makeBone('LeftHand', lForeArm, [0.28, 0, 0]);

  const rShoulder = makeBone('RightShoulder', spine2, [-0.08, 0.12, 0]);
  const rArm = makeBone('RightArm', rShoulder, [-0.28, 0, 0]);
  const rForeArm = makeBone('RightForeArm', rArm, [-0.3, 0, 0]);
  const rHand = makeBone('RightHand', rForeArm, [-0.28, 0, 0]);

  const lUpLeg = makeBone('LeftUpLeg', hips, [0.18, -0.08, 0]);
  const lLeg = makeBone('LeftLeg', lUpLeg, [0, -0.3, 0]);
  makeBone('LeftFoot', lLeg, [0, -0.3, 0]);

  const rUpLeg = makeBone('RightUpLeg', hips, [-0.18, -0.08, 0]);
  const rLeg = makeBone('RightLeg', rUpLeg, [0, -0.3, 0]);
  makeBone('RightFoot', rLeg, [0, -0.3, 0]);

  root.updateMatrixWorld(true);

  const { bones, allBones } = resolveGarrikBones(modelRoot);
  const restQuats = new Map<string, THREE.Quaternion>();
  for (const b of allBones) {
    restQuats.set(b.name, b.quaternion.clone());
  }

  const weaponSocket = new THREE.Group();
  rHand.add(weaponSocket);
  const weaponMesh = new THREE.Group();
  weaponSocket.add(weaponMesh);
  const motionBlurArc = new THREE.Mesh(
    new THREE.RingGeometry(1, 2, 8),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 })
  );

  const bundle: GarrikInstanceBundle = {
    root,
    modelRoot,
    weaponSocket,
    weaponMesh,
    motionBlurArc,
    animations: clips,
    mithrilMaterials: [],
    bones,
    allBones,
    boneCount: allBones.length,
    animationMode: detectAnimationMode(clips),
    isRigged: true,
  };

  return { bundle, restQuats };
}

function assertNoNaN(bones: THREE.Bone[], label: string): void {
  for (const b of bones) {
    assert.ok(
      Number.isFinite(b.quaternion.x) &&
        Number.isFinite(b.quaternion.y) &&
        Number.isFinite(b.quaternion.z) &&
        Number.isFinite(b.quaternion.w),
      `${label}: NaN quaternion on ${b.name}`
    );
    assert.ok(
      Number.isFinite(b.position.x) &&
        Number.isFinite(b.position.y) &&
        Number.isFinite(b.position.z),
      `${label}: NaN position on ${b.name}`
    );
  }
}

function runTests(): void {
  console.log('=== Barney McBare AnimationController Deterministic Tests ===');

  // Test 0: Defensive bone name normalization (Mixamo prefix & stripped names)
  assert.equal(normalizeBoneName('mixamorig:RightHand'), 'righthand');
  assert.equal(normalizeBoneName('mixamorig_LeftUpLeg'), 'leftupleg');
  assert.equal(normalizeBoneName('Spine1'), 'spine1');

  const stripped = createSyntheticMixamoGarrikBundle(false);
  assert.ok(stripped.bundle.bones.hips && stripped.bundle.bones.rightHand, 'Stripped bones resolved');

  // Test AC1: Rig initialization, zero-bone rejection, mode detection, and Zero T-Pose on spawn
  const emptyBundle = { ...stripped.bundle, boneCount: 0, isRigged: false };
  assert.throws(() => new AnimationController(emptyBundle), /Cannot initialize without a rigged skeleton/);

  const singleClip = [new THREE.AnimationClip('Running', 0.633, [])];
  assert.equal(detectAnimationMode(singleClip), 'procedural-rig');

  const fiveClips = [
    new THREE.AnimationClip('Idle', 1, []),
    new THREE.AnimationClip('Running', 0.6, []),
    new THREE.AnimationClip('attack_cleave', 0.4, []),
    new THREE.AnimationClip('skill_slam', 0.7, []),
    new THREE.AnimationClip('die', 0.6, []),
  ];
  assert.equal(detectAnimationMode(fiveClips), 'clip-based');

  const { bundle, restQuats } = createSyntheticMixamoGarrikBundle(true);
  const ctrl = new AnimationController(bundle);
  assert.equal(ctrl.mode, 'procedural-rig');
  assert.equal(ctrl.getState(), 'idle');
  assert.equal(ctrl.boneCount, 20);

  // Verify Zero T-Pose on Frame 0: LeftArm & RightArm MUST deviate immediately from bind restQuat
  const leftArmRest = restQuats.get('mixamorig:LeftArm')!;
  const rightArmRest = restQuats.get('mixamorig:RightArm')!;
  assert.ok(
    bundle.bones.leftArm!.quaternion.angleTo(leftArmRest) > 0.25,
    'AC1: LeftArm must leave T-Pose immediately on spawn'
  );
  assert.ok(
    bundle.bones.rightArm!.quaternion.angleTo(rightArmRest) > 0.25,
    'AC1: RightArm must leave T-Pose immediately on spawn'
  );
  console.log('PASS AC1: Rig inspection, bone lookup, mode detection, and zero T-Pose on spawn.');

  // Test AC2: Locomotion transition (idle -> run with 0.15s crossfade -> idle)
  const baseInput: GarrikSyncInput = {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 195,
    respawnTimer: 0,
    armorStacks: 2,
  };
  ctrl.update(0.05, { ...baseInput, vx: 5.0, vz: 0 });
  assert.equal(ctrl.getState(), 'run');
  assert.ok(
    ctrl.getTransitionProgress() > 0 && ctrl.getTransitionProgress() < 1,
    'AC2: Crossfade must be mid-blend at 0.05s (< 0.15s)'
  );
  ctrl.update(CROSSFADE_DURATION, { ...baseInput, vx: 5.0, vz: 0 });
  assert.equal(ctrl.getTransitionProgress(), 1, 'AC2: Crossfade completes after 0.15s');
  assertNoNaN(bundle.allBones, 'AC2 run');

  ctrl.update(0.05, { ...baseInput, vx: 0, vz: 0, animState: 'idle' });
  assert.equal(ctrl.getState(), 'idle', 'AC2: Smoothly returns to idle when horizontal speed <= 0.1');
  console.log('PASS AC2: Smooth 0.15s crossfade between idle and run.');

  // Test AC3: Combat — distinct attack_light (LMB), attack_heavy (W), skill_charge (Q), plus hit & victory
  ctrl.update(0.05, { ...baseInput, animState: 'attack_light' });
  assert.equal(ctrl.getState(), 'attack_light');
  // Advance to wind-up peak (~0.11s) and capture spine quaternion
  ctrl.update(0.06, { ...baseInput, animState: 'attack_light' });
  const spineWindup = bundle.bones.spine!.quaternion.clone();
  // Advance through horizontal sweep (~0.30s) and verify significant torso twist delta
  ctrl.update(0.19, { ...baseInput, animState: 'attack_light' });
  const spineFollowThrough = bundle.bones.spine!.quaternion.clone();
  assert.ok(
    spineWindup.angleTo(spineFollowThrough) > 0.35,
    'AC3: attack_light must produce strong torso twist across horizontal sweep'
  );
  assertNoNaN(bundle.allBones, 'AC3 attack_light');

  ctrl.update(0.12, { ...baseInput, animState: 'attack_heavy' });
  assert.equal(ctrl.getState(), 'attack_heavy');
  assertNoNaN(bundle.allBones, 'AC3 attack_heavy');

  ctrl.update(0.12, { ...baseInput, animState: 'skill_charge' });
  assert.equal(ctrl.getState(), 'skill_charge');
  assertNoNaN(bundle.allBones, 'AC3 skill_charge');

  ctrl.update(0.12, { ...baseInput, animState: 'hit' });
  assert.equal(ctrl.getState(), 'hit');
  ctrl.update(0.12, { ...baseInput, animState: 'victory' });
  assert.equal(ctrl.getState(), 'victory');

  // Blends back cleanly to run when combat state ends
  ctrl.update(0.05, { ...baseInput, vx: 4.5, animState: 'run' });
  assert.equal(ctrl.getState(), 'run');
  console.log('PASS AC3: Distinct attack_light, attack_heavy, skill_charge, hit, victory & clean return to locomotion.');

  // Test AC4: Combat — skill_slam (Earthquake Slam) upward hop + overhead slam (at 60 FPS steps)
  const restHipsY = bundle.bones.hips!.position.y;
  for (let i = 0; i < 15; i++) {
    ctrl.update(1 / 60, { ...baseInput, animState: 'skill_slam' }); // 0.25s -> hop apex
  }
  assert.equal(ctrl.getState(), 'skill_slam');
  const hopHipsY = bundle.bones.hips!.position.y;
  assert.ok(hopHipsY > restHipsY + 0.2, 'AC4: skill_slam wind-up must elevate Hips in a hop');
  for (let i = 0; i < 12; i++) {
    ctrl.update(1 / 60, { ...baseInput, animState: 'skill_slam' }); // 0.45s -> impact squat
  }
  const slamHipsY = bundle.bones.hips!.position.y;
  assert.ok(slamHipsY < hopHipsY - 0.35, 'AC4: skill_slam must smash downward into slam squat');
  assertNoNaN(bundle.allBones, 'AC4 skill_slam');
  console.log('PASS AC4: skill_slam upward wind-up hop and downward ground smash.');

  // Test AC5: Death holds final frame (no looping) & clean reset to idle on respawn
  ctrl.update(0.05, { ...baseInput, hp: 0, respawnTimer: 5.0, animState: 'die' });
  assert.equal(ctrl.getState(), 'die');
  // Advance well past 0.58s death flop duration
  for (let i = 0; i < 15; i++) {
    ctrl.update(0.08, { ...baseInput, hp: 0, respawnTimer: 3.5, animState: 'dead' });
  }
  const deadHipsQuat1 = bundle.bones.hips!.quaternion.clone();
  const deadHipsY1 = bundle.bones.hips!.position.y;

  // Advance another 1.5s and verify bone pose is 100% clamped (no looping!)
  for (let i = 0; i < 15; i++) {
    ctrl.update(0.1, { ...baseInput, hp: 0, respawnTimer: 2.0, animState: 'dead' });
  }
  assert.ok(
    deadHipsQuat1.angleTo(bundle.bones.hips!.quaternion) < 0.0001,
    'AC5: die pose must hold final frame without looping'
  );
  assert.ok(
    Math.abs(deadHipsY1 - bundle.bones.hips!.position.y) < 0.0001,
    'AC5: dead Hips Y must hold steady on the floor'
  );
  assert.ok(
    deadHipsQuat1.angleTo(restQuats.get('mixamorig:Hips')!) > 1.2,
    'AC5: Barney must be flopped flat on his back (~90 deg)'
  );

  // Respawn at Fountain -> cleanly resets back to idle!
  ctrl.update(0.05, { ...baseInput, hp: 195, respawnTimer: 0, animState: 'idle' });
  assert.equal(ctrl.getState(), 'idle');
  ctrl.update(CROSSFADE_DURATION, { ...baseInput, hp: 195, respawnTimer: 0, animState: 'idle' });
  assert.ok(
    bundle.bones.hips!.position.y > deadHipsY1 + 0.35,
    'AC5: Respawn must lift Barney upright cleanly back into idle'
  );
  assertNoNaN(bundle.allBones, 'AC5 respawn idle');
  console.log('PASS AC5: die holds final frame (no looping) and cleanly resets to idle on respawn.');

  // Test AC6: 8-Way Directional Locomotion (Forward, Strafe Left/Right, Diagonal, Backpedal)
  const checkDirPose = (vx: number, vz: number, aimAngle: number, expectedDir: string) => {
    const dirInput: GarrikSyncInput = { ...baseInput, animState: 'run', vx, vz, aimAngle };
    for (let i = 0; i < 18; i++) {
      ctrl.update(0.016, dirInput);
    }
    assert.equal(ctrl.getState(), 'run');
    assert.equal(
      ctrl.getLocomotionDirection(),
      expectedDir,
      `Barney locomotion direction mismatch for vx=${vx}, vz=${vz}, aim=${aimAngle}`
    );
    assertNoNaN(bundle.allBones, `AC6 ${expectedDir}`);
    return {
      hips: bundle.bones.hips!.quaternion.clone(),
      spine: bundle.bones.spine!.quaternion.clone(),
      leftLeg: bundle.bones.leftUpLeg!.quaternion.clone(),
    };
  };

  const fwdPose = checkDirPose(0, 5.5, 0, 'run_forward');
  const strafeLPose = checkDirPose(5.5, 0, 0, 'strafe_left');
  const strafeRPose = checkDirPose(-5.5, 0, 0, 'strafe_right');
  const diagFRPose = checkDirPose(-4.0, 4.0, 0, 'run_forward_right');
  const backPose = checkDirPose(0, -5.5, 0, 'backpedal');

  assert.ok(
    fwdPose.hips.angleTo(strafeLPose.hips) > 0.15 &&
      strafeLPose.hips.angleTo(strafeRPose.hips) > 0.25,
    'AC6: Pelvis orientation must distinguish forward, strafe_left, and strafe_right'
  );
  assert.ok(
    fwdPose.hips.angleTo(diagFRPose.hips) > 0.12 && fwdPose.spine.angleTo(backPose.spine) > 0.15,
    'AC6: Diagonal & backpedal poses must visibly differ from forward run'
  );
  console.log('PASS AC6: 8-way directional locomotion verified on Barney (forward, strafe, diagonal, backpedal).');

  console.log('ALL 6 DETERMINISTIC STATE-MACHINE & BONE RIG TESTS PASSED!');
}

runTests();
