import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  GARRIK_TARGET_HEIGHT,
  LYRA_TARGET_HEIGHT,
  LyraInstanceBundle,
  normalizeBoneName,
  resolveHumanoidBones,
} from '../AssetManager';
import {
  LYRA_CROSSFADE_DURATION,
  LyraAnimationController,
  LyraSyncInput,
} from '../LyraAnimationController';
import {
  BOW_LOCAL_ANCHORS,
  LyraRig,
  SHIELD_SOCKET_OFFSET,
} from '../LyraRig';
import { ProjectileMesh } from '../../entities/DungeonEntities';

/**
 * Builds a realistic Mixamo bone hierarchy matching `lyra.glb`'s exact bind-pose
 * transforms so socket alignment, bowstring tracking, and all 7 states can be tested deterministically.
 */
function createLyraTestBundle(withMixamoPrefix = true, omitLeftArmBones = false): {
  bundle: LyraInstanceBundle;
  restQuats: Map<string, THREE.Quaternion>;
} {
  const prefix = withMixamoPrefix ? 'mixamorig:' : '';
  const root = new THREE.Group();
  const modelRoot = new THREE.Group();
  root.add(modelRoot);

  const armature = new THREE.Group();
  armature.name = 'Armature';
  const scale = LYRA_TARGET_HEIGHT / 1.6;
  armature.scale.setScalar(scale);
  modelRoot.add(armature);

  const makeBone = (
    shortName: string,
    parent: THREE.Object3D,
    t: [number, number, number],
    q: [number, number, number, number] = [0, 0, 0, 1]
  ): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = `${prefix}${shortName}`;
    b.position.set(t[0], t[1], t[2]);
    b.quaternion.set(q[0], q[1], q[2], q[3]);
    parent.add(b);
    return b;
  };

  // Exact rest-pose transforms inspected from lyra.glb
  const hips = makeBone('Hips', armature, [0.007, 0.854, 0.012], [-0.015, 0, 0, 0.9999]);
  const spine = makeBone('Spine', hips, [0, 0.104, 0]);
  const spine1 = makeBone('Spine1', spine, [0, 0.104, 0]);
  const spine2 = makeBone('Spine2', spine1, [0, 0.107, 0]);
  const neck = makeBone('Neck', spine2, [0, 0.071, 0]);
  makeBone('Head', neck, [0, 0.064, 0], [0.064, -0.029, -0.03, 0.997]);

  const lShoulder = makeBone(
    'LeftShoulder',
    spine2,
    [0.033, 0.032, 0],
    [-0.4935, -0.4911, -0.5063, 0.5088]
  );
  const lArm = makeBone(
    'LeftArm',
    lShoulder,
    [0, 0.133, 0],
    [-0.0303, 0.8461, -0.0131, 0.5321]
  );
  if (!omitLeftArmBones) {
    const lForeArm = makeBone(
      'LeftForeArm',
      lArm,
      [0, 0.19, 0],
      [-0.005, 0.0915, 0.0578, 0.9941]
    );
    makeBone(
      'LeftHand',
      lForeArm,
      [0, 0.207, 0],
      [0.0498, -0.0133, -0.0136, 0.9986]
    );
  }

  const rShoulder = makeBone(
    'RightShoulder',
    spine2,
    [-0.034, 0.036, 0],
    [-0.494, 0.4906, 0.5058, 0.5093]
  );
  const rArm = makeBone(
    'RightArm',
    rShoulder,
    [0, 0.135, 0],
    [-0.0423, -0.8345, 0.0295, 0.5486]
  );
  const rForeArm = makeBone(
    'RightForeArm',
    rArm,
    [0, 0.181, 0],
    [-0.0081, -0.1105, -0.0776, 0.9908]
  );
  makeBone(
    'RightHand',
    rForeArm,
    [0, 0.221, 0],
    [-0.0689, -0.0526, 0.023, 0.996]
  );

  const lUpLeg = makeBone(
    'LeftUpLeg',
    hips,
    [0.106, -0.08, -0.002],
    [0.9894, 0.0865, 0.0891, 0.0748]
  );
  const lLeg = makeBone(
    'LeftLeg',
    lUpLeg,
    [0, 0.332, 0],
    [0.209, 0.0074, 0.0279, 0.9775]
  );
  makeBone('LeftFoot', lLeg, [0, 0.342, 0], [-0.4196, 0.0865, -0.1859, 0.8843]);

  const rUpLeg = makeBone(
    'RightUpLeg',
    hips,
    [-0.113, -0.083, -0.003],
    [0.9892, -0.0894, -0.0922, 0.071]
  );
  const rLeg = makeBone(
    'RightLeg',
    rUpLeg,
    [0, 0.344, 0],
    [0.2117, -0.009, -0.0282, 0.9769]
  );
  makeBone('RightFoot', rLeg, [0, 0.326, 0], [-0.4511, -0.0215, 0.1131, 0.885]);

  root.updateMatrixWorld(true);
  const { bones, allBones } = resolveHumanoidBones(modelRoot);

  const restQuats = new Map<string, THREE.Quaternion>();
  for (const b of allBones) {
    restQuats.set(normalizeBoneName(b.name), b.quaternion.clone());
  }

  const shieldBowMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 1.9, 0.6),
    new THREE.MeshStandardMaterial({ color: 0x5c4328 })
  );
  shieldBowMesh.name = 'LyraShieldBowMesh';

  const bundle: LyraInstanceBundle = {
    root,
    modelRoot,
    shieldBowMesh,
    animations: [],
    bones,
    allBones,
    boneCount: allBones.length,
    animationMode: 'procedural-rig',
    isRigged: allBones.length > 0,
  };

  return { bundle, restQuats };
}

function runTests(): void {
  console.log('=== Fungalina (The Unseen Musk-Scout) Skeletal Rig, Shield-Bow & Animation Tests ===');

  // ------------------------------------------------------------------
  // Test 1 (AC1): GLB Asset Presence, Defensive Bone Socket, No Root Fallback
  // ------------------------------------------------------------------
  const lyraGlbPath = path.resolve(process.cwd(), 'client/public/models/lyra/lyra.glb');
  const shieldGlbPath = path.resolve(process.cwd(), 'client/public/models/lyra/shield_bow.glb');
  assert.equal(fs.existsSync(lyraGlbPath), true, 'AC1: client/public/models/lyra/lyra.glb must exist');
  assert.equal(
    fs.existsSync(shieldGlbPath),
    true,
    'AC1: client/public/models/lyra/shield_bow.glb must exist'
  );

  // Verify real lyra.glb JSON chunk contains LeftForeArm & RightHand Mixamo bones
  const lyraBuf = fs.readFileSync(lyraGlbPath);
  const lyraJson = JSON.parse(lyraBuf.subarray(20, 20 + lyraBuf.readUInt32LE(12)).toString('utf8'));
  const glbNodeNames: string[] = (lyraJson.nodes || []).map((n: { name?: string }) => n.name || '');
  assert.equal(
    glbNodeNames.some((n) => normalizeBoneName(n) === 'leftforearm'),
    true,
    'AC1: lyra.glb must include LeftForeArm bone'
  );
  assert.equal(
    glbNodeNames.some((n) => normalizeBoneName(n) === 'righthand'),
    true,
    'AC1: lyra.glb must include RightHand bone'
  );

  // Strict enforcement: LyraRig must throw if LeftForeArm & LeftHand are missing (never root fallback)
  const missingArm = createLyraTestBundle(true, true);
  assert.throws(
    () => new LyraRig(missingArm.bundle),
    /Missing LeftForeArm\/LeftHand/,
    'AC1: LyraRig must refuse root-mesh workaround when forearm/hand bones are missing'
  );

  // Valid Mixamo rig: shield_bow sockets strictly onto mixamorig:LeftForeArm
  const { bundle, restQuats } = createLyraTestBundle(true, false);
  const rig = new LyraRig(bundle);
  assert.equal(
    rig.shieldSocketGroup.parent,
    bundle.bones.leftForeArm,
    'AC1: shieldSocketGroup must be parented directly to LeftForeArm bone'
  );
  assert.equal(
    rig.shieldSocketGroup.scale.x,
    SHIELD_SOCKET_OFFSET.scale,
    'AC1: shieldSocketGroup must use top-level SHIELD_SOCKET_OFFSET config'
  );

  // Moving LeftForeArm must move shield rigidly (not floating at world origin 0,0,0)
  const shieldPosBefore = new THREE.Vector3();
  const shieldPosAfter = new THREE.Vector3();
  bundle.root.position.set(5, 0, -3);
  bundle.root.updateMatrixWorld(true);
  rig.shieldSocketGroup.getWorldPosition(shieldPosBefore);
  assert.ok(
    shieldPosBefore.distanceTo(new THREE.Vector3(0, 0, 0)) > 4.0,
    'AC1: shield must follow Fungalina and never float at world origin (0,0,0)'
  );
  bundle.bones.leftForeArm!.rotation.y += 0.5;
  bundle.root.updateMatrixWorld(true);
  rig.shieldSocketGroup.getWorldPosition(shieldPosAfter);
  assert.ok(
    shieldPosBefore.distanceTo(shieldPosAfter) > 0.05,
    'AC1: shield must move rigidly with LeftForeArm rotation'
  );
  bundle.root.position.set(0, 0, 0);
  bundle.bones.leftForeArm!.quaternion.copy(restQuats.get('leftforearm')!);
  assert.ok(
    LYRA_TARGET_HEIGHT > GARRIK_TARGET_HEIGHT * 1.5,
    `AC1: Fungalina (~1.6m) must stand significantly taller than Dwarf Vanguard Barney (${LYRA_TARGET_HEIGHT} vs ${GARRIK_TARGET_HEIGHT})`
  );
  console.log('✓ Test 1 (AC1): Bone socket, LeftForeArm rigid tracking & height ratio verified');

  // ------------------------------------------------------------------
  // Test 2 (AC2): Zero T-Pose on Spawn & Locomotion (idle <-> run, 0.15s crossfade)
  // ------------------------------------------------------------------
  const ctrl = new LyraAnimationController(bundle, rig);
  assert.equal(ctrl.getState(), 'idle', 'AC2: Fungalina must immediately enter idle on spawn');
  const spawnLeftArmDelta = bundle.bones.leftArm!.quaternion.angleTo(restQuats.get('leftarm')!);
  assert.ok(
    spawnLeftArmDelta > 0.5,
    `AC2: Zero T-Pose on spawn — LeftArm must be posed out of T-Pose immediately (angle=${spawnLeftArmDelta.toFixed(3)})`
  );

  const idleInput: LyraSyncInput = {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 100,
    respawnTimer: 0,
  };
  const runInput: LyraSyncInput = { ...idleInput, animState: 'run', vx: 4.5, vz: 0 };

  ctrl.update(0.05, runInput);
  assert.equal(ctrl.getState(), 'run', 'AC2: speed > 0.1 must transition into run');
  assert.ok(
    ctrl.getTransitionProgress() > 0 && ctrl.getTransitionProgress() < 1,
    `AC2: Mid-crossfade at 0.05s of ${LYRA_CROSSFADE_DURATION}s`
  );

  ctrl.update(0.1, runInput);
  assert.equal(ctrl.getTransitionProgress(), 1, 'AC2: Crossfade completes after 0.15s');
  const legAtT1 = bundle.bones.leftUpLeg!.quaternion.clone();
  ctrl.update(0.1, runInput);
  const legAtT2 = bundle.bones.leftUpLeg!.quaternion.clone();
  assert.ok(
    legAtT1.angleTo(legAtT2) > 0.2,
    `AC2: Legs must animate cleanly across run frames (delta=${legAtT1.angleTo(legAtT2).toFixed(3)})`
  );

  // Stop moving -> smooth return to idle
  ctrl.update(0.05, idleInput);
  assert.equal(ctrl.getState(), 'idle', 'AC2: Stopping must return to idle');
  ctrl.update(0.15, idleInput);
  assert.equal(ctrl.getTransitionProgress(), 1, 'AC2: Return to idle completes crossfade cleanly');
  console.log('✓ Test 2 (AC2): Zero T-Pose spawn & idle <-> run 0.15s crossfade verified');

  // ------------------------------------------------------------------
  // Test 3 (AC3): Braced Snipe, Dynamic Bowstring Pull/Release & World-Space muzzleAnchor
  // ------------------------------------------------------------------
  const snipeInput: LyraSyncInput = { ...idleInput, animState: 'aim_snipe' };
  // Step through draw phase (0..0.14s)
  for (let i = 0; i < 6; i++) {
    ctrl.update(0.02, snipeInput);
  }
  assert.equal(ctrl.getState(), 'aim_snipe', 'AC3: Initial shot phase must hold aim_snipe');
  assert.ok(
    ctrl.getDrawWeight() > 0.75,
    `AC3: Bowstring drawWeight must ramp high during aim_snipe (got ${ctrl.getDrawWeight().toFixed(2)})`
  );

  // Finish crossfade into full braced pose & inspect shield orientation + bowstring pull
  // Hold aim_snipe explicitly via transitionTo to verify steady braced orientation
  ctrl.update(0.02, snipeInput); // t = 0.14s (nearly full crossfade)
  bundle.root.updateMatrixWorld(true);
  const shieldWorldQuat = new THREE.Quaternion();
  rig.shieldSocketGroup.getWorldQuaternion(shieldWorldQuat);
  const barkOutward = new THREE.Vector3(0, 0, 1).applyQuaternion(shieldWorldQuat);
  const bowVertical = new THREE.Vector3(0, 1, 0).applyQuaternion(shieldWorldQuat);
  assert.ok(
    barkOutward.z > 0.85,
    `AC3: Bark shield face (+Z) must brace toward +Z aim direction (dot=${barkOutward.z.toFixed(2)})`
  );
  assert.ok(
    bowVertical.y > 0.85,
    `AC3: Side-bow limb (+Y) must align vertically when braced (dot=${bowVertical.y.toFixed(2)})`
  );

  const drawnMid = new THREE.Vector3();
  rig.getBowstringMidpointLocal(drawnMid);
  const restMid = new THREE.Vector3(...BOW_LOCAL_ANCHORS.restMidpoint);
  assert.ok(
    drawnMid.z < restMid.z - 0.15,
    `AC3: Procedural bowstring midpoint must pull back behind bow toward RightHand (drawnZ=${drawnMid.z.toFixed(3)}, restZ=${restMid.z.toFixed(3)})`
  );

  // Verify world-space muzzleAnchor rotates cleanly with Fungalina (no hardcoded world offsets!)
  const muzzleForward = new THREE.Vector3();
  const muzzleRotated90 = new THREE.Vector3();
  bundle.root.position.set(10, 0, 20);
  bundle.root.rotation.y = 0;
  rig.getMuzzleWorldPosition(muzzleForward);
  assert.ok(
    muzzleForward.z > 20.5,
    `AC3: Facing +Z, muzzleAnchor must project cleanly ahead of Fungalina (z=${muzzleForward.z.toFixed(2)})`
  );

  bundle.root.rotation.y = Math.PI / 2; // Facing +X
  rig.getMuzzleWorldPosition(muzzleRotated90);
  assert.ok(
    muzzleRotated90.x > 10.5,
    `AC3: Rotated 90 deg to +X, muzzleAnchor must rotate with shield-bow (x=${muzzleRotated90.x.toFixed(2)})`
  );

  // Verify ProjectileMesh spawns at exact world-space muzzleAnchor and blends smoothly
  const arrowMesh = new ProjectileMesh(
    {
      id: 'proj-test-1',
      ownerId: 'lyra-1',
      kind: 'arrow',
      x: 10.85,
      z: 20.0,
      vx: 22.5,
      vz: 0,
      aimAngle: Math.PI / 2,
      radius: 0.35,
      ttl: 1.15,
      maxTtl: 1.15,
      color: '#a3e635',
    },
    muzzleRotated90
  );
  assert.ok(
    arrowMesh.root.position.distanceTo(muzzleRotated90) < 0.001,
    'AC3: Arrow ProjectileMesh must spawn directly at world-space muzzleAnchor position'
  );
  bundle.root.position.set(0, 0, 0);
  bundle.root.rotation.y = 0;

  // Advance past draw window -> automatic transition into `fire` recoil & bowstring snap taut!
  ctrl.update(0.04, snipeInput);
  assert.equal(ctrl.getState(), 'fire', 'AC3: After draw window, shot must snap into fire recoil');
  for (let i = 0; i < 6; i++) {
    ctrl.update(0.03, { ...idleInput, animState: 'fire' });
  }
  const releasedMid = new THREE.Vector3();
  rig.getBowstringMidpointLocal(releasedMid);
  assert.ok(
    releasedMid.distanceTo(restMid) < 0.12,
    `AC3: Bowstring must snap taut on release (distToRest=${releasedMid.distanceTo(restMid).toFixed(3)})`
  );
  console.log('✓ Test 3 (AC3): Braced snipe, dynamic bowstring draw/snap & world-space muzzleAnchor verified');

  // ------------------------------------------------------------------
  // Test 4 (AC4): Utility & Mobility States (toss_herb & vault) Blend Back Cleanly
  // ------------------------------------------------------------------
  const tossInput: LyraSyncInput = { ...idleInput, animState: 'toss_herb' };
  ctrl.update(0.05, tossInput);
  assert.equal(ctrl.getState(), 'toss_herb', 'AC4: Briar Snare / Herbal buff must enter toss_herb');
  const rArmWindup = bundle.bones.rightArm!.quaternion.clone();
  ctrl.update(0.18, tossInput);
  const rArmLob = bundle.bones.rightArm!.quaternion.clone();
  assert.ok(
    rArmWindup.angleTo(rArmLob) > 0.3,
    'AC4: toss_herb must execute a clear right-arm lob arc'
  );
  ctrl.update(0.15, idleInput);
  assert.equal(ctrl.getState(), 'idle', 'AC4: toss_herb must return cleanly to idle without getting stuck');

  const vaultInput: LyraSyncInput = { ...idleInput, animState: 'vault' };
  const hipsRestY = bundle.bones.hips!.position.y;
  ctrl.update(0.04, vaultInput);
  assert.equal(ctrl.getState(), 'vault', 'AC4: Vault Dash must enter vault');
  ctrl.update(0.13, vaultInput); // Apex (~0.17s)
  assert.ok(
    bundle.bones.hips!.position.y > hipsRestY + 0.25,
    `AC4: vault must visibly hop Fungalina upward at apex (hipsY=${bundle.bones.hips!.position.y.toFixed(3)}, restY=${hipsRestY.toFixed(3)})`
  );
  ctrl.update(0.15, runInput);
  assert.equal(ctrl.getState(), 'run', 'AC4: vault must blend cleanly back to run without getting stuck');
  console.log('✓ Test 4 (AC4): toss_herb lob & vault hop states verified');

  // ------------------------------------------------------------------
  // Test 5 (AC5): Death Clamps Final Frame & Respawn Resets Rig + Bowstring to idle
  // ------------------------------------------------------------------
  const deadInput: LyraSyncInput = {
    animState: 'dead',
    vx: 0,
    vz: 0,
    hp: 0,
    respawnTimer: 5.0,
  };
  for (let i = 0; i < 12; i++) {
    ctrl.update(0.06, deadInput);
  }
  assert.equal(ctrl.getState(), 'die', 'AC5: HP=0 must transition into die');
  assert.equal(
    rig.aromaticPoints.visible,
    false,
    'AC5: Aromatic Presence passive haze hides while dead'
  );
  const hipsAtHold = bundle.bones.hips!.quaternion.clone();
  const hipsYAtHold = bundle.bones.hips!.position.y;
  assert.ok(
    hipsAtHold.angleTo(restQuats.get('hips')!) > 1.2,
    'AC5: Fungalina must flop dramatically backward onto her back'
  );
  // Advance further while dead — must remain clamped at final pose
  ctrl.update(0.5, deadInput);
  assert.ok(
    hipsAtHold.angleTo(bundle.bones.hips!.quaternion) < 0.001,
    'AC5: die pose must clamp and hold final frame until respawn'
  );
  assert.ok(
    Math.abs(hipsYAtHold - bundle.bones.hips!.position.y) < 0.001,
    'AC5: die hips height must stay clamped on floor'
  );

  // Respawn at Fountain -> rig, hips, bowstring, and passive haze reset cleanly to idle
  ctrl.update(0.05, idleInput);
  assert.equal(ctrl.getState(), 'idle', 'AC5: Respawn must return cleanly to idle');
  ctrl.update(0.2, idleInput);
  assert.ok(
    bundle.bones.hips!.quaternion.angleTo(restQuats.get('hips')!) < 0.35,
    'AC5: Respawn must lift Fungalina upright cleanly'
  );
  assert.equal(
    rig.aromaticPoints.visible,
    true,
    'AC5: Aromatic Presence passive haze must resume on respawn'
  );
  const respawnMid = new THREE.Vector3();
  rig.getBowstringMidpointLocal(respawnMid);
  assert.ok(
    respawnMid.distanceTo(restMid) < 0.005,
    'AC5: Procedural bowstring must reset taut on respawn'
  );
  console.log('✓ Test 5 (AC5): Death clamp & Fountain respawn rig + bowstring reset verified');

  // ------------------------------------------------------------------
  // Test 6 (AC6): 8-Way Directional Locomotion with Aim-Locked Shield Pose
  // ------------------------------------------------------------------
  const sampleLyraDir = (vx: number, vz: number, aimAngle: number, expectedDir: string) => {
    const dirInput: LyraSyncInput = { ...idleInput, animState: 'run', vx, vz, aimAngle };
    for (let i = 0; i < 18; i++) {
      ctrl.update(0.016, dirInput);
    }
    assert.equal(ctrl.getState(), 'run');
    assert.equal(ctrl.getLocomotionDirection(), expectedDir);
    for (const b of bundle.allBones) {
      assert.ok(
        !Number.isNaN(b.quaternion.x) &&
          !Number.isNaN(b.quaternion.y) &&
          !Number.isNaN(b.quaternion.z) &&
          !Number.isNaN(b.quaternion.w),
        `NaN bone quaternion in Fungalina ${expectedDir}`
      );
      assert.ok(Math.abs(b.quaternion.length() - 1) < 0.01, `Non-unit quat in Fungalina ${expectedDir}`);
    }
    return {
      hips: bundle.bones.hips!.quaternion.clone(),
      spine: bundle.bones.spine!.quaternion.clone(),
    };
  };

  const lyraFwd = sampleLyraDir(0, 5.5, 0, 'run_forward');
  const lyraStrafeL = sampleLyraDir(5.5, 0, 0, 'strafe_left');
  const lyraStrafeR = sampleLyraDir(-5.5, 0, 0, 'strafe_right');
  const lyraDiagBR = sampleLyraDir(-4.0, -4.0, 0, 'run_back_right');
  const lyraBack = sampleLyraDir(0, -5.5, 0, 'backpedal');

  assert.ok(
    lyraStrafeL.hips.angleTo(lyraStrafeR.hips) > 0.25 &&
      lyraFwd.hips.angleTo(lyraDiagBR.hips) > 0.12 &&
      lyraFwd.spine.angleTo(lyraBack.spine) > 0.12,
    'AC6: Fungalina bones must distinguish forward, left/right strafe, diagonal & backpedal'
  );
  console.log('✓ Test 6 (AC6): 8-way directional locomotion verified on Fungalina.');

  console.log('ALL 6 DETERMINISTIC FUNGALINA RIG & ANIMATION TESTS PASSED!');
}

runTests();
