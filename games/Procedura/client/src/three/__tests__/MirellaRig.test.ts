import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { HERO_ROSTER, PlayerState } from '../../../../shared/protocol';
import {
  GARRIK_TARGET_HEIGHT,
  LYRA_TARGET_HEIGHT,
  MIRELLA_ASSET_URLS,
  MIRELLA_CLIP_MATCHERS,
  MIRELLA_TARGET_HEIGHT,
  MirellaInstanceBundle,
  applyMirellaMaterialFiltering,
  detectMirellaAnimationMode,
  normalizeBoneName,
  resolveHumanoidBones,
} from '../AssetManager';
import { MIRELLA_NAMEPLATE_Y, MirellaRig } from '../MirellaRig';
import {
  MIRELLA_CROSSFADE_DURATION,
  MIRELLA_FIDGET_CLIP_MATCHERS,
  MIRELLA_IDLE_FIDGET_DURATIONS,
  MIRELLA_IDLE_FIDGET_ORDER,
  MirellaAnimState,
  MirellaAnimationController,
  MirellaIdleFidgetId,
  MirellaSyncInput,
} from '../MirellaAnimationController';
import { getHeroNameplateY } from '../../entities/HeroMesh';
import { ProjectileMesh } from '../../entities/DungeonEntities';

/**
 * Builds a deterministic A-pose humanoid rig matching `mirella.glb`'s exact inspected
 * Mixamo bone hierarchy (including `mixamorig:HeadTop_End`, `headfront`, `Spine2`,
 * `LeftHand`, `RightHand`) and a PBR material with embedded textures so scaling,
 * filtering, sockets, Self-Chill shader interpolation, and all 9 animation states
 * can be verified headlessly in Node.
 */
function buildSyntheticMirellaBundle(omitHandBones = false): {
  bundle: MirellaInstanceBundle;
  restQuats: Map<string, THREE.Quaternion>;
} {
  const root = new THREE.Group();
  const modelRoot = new THREE.Group();
  root.add(modelRoot);

  const armature = new THREE.Group();
  armature.name = 'Armature';
  const rawHeight = 1.55;
  const scaleFactor = MIRELLA_TARGET_HEIGHT / rawHeight;
  armature.scale.setScalar(scaleFactor);
  modelRoot.add(armature);

  // Add a representative mesh whose raw bounds match mirella.glb (1.1304 x 1.55 x 0.5665, min.y = 0)
  const baseMap = new THREE.DataTexture(new Uint8Array([220, 230, 255, 255]), 1, 1);
  const normalMap = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  const roughMap = new THREE.DataTexture(new Uint8Array([200, 180, 40, 255]), 1, 1);
  const bakedMat = new THREE.MeshStandardMaterial({
    name: 'BakedMaterial',
    map: baseMap,
    normalMap,
    roughnessMap: roughMap,
    metalnessMap: roughMap,
    roughness: 1.0,
    metalness: 0.25,
  });
  const bodyGeo = new THREE.BoxGeometry(1.13042, rawHeight, 0.56645);
  bodyGeo.translate(0, rawHeight / 2, 0);
  const mesh = new THREE.Mesh(bodyGeo, bakedMat);
  mesh.name = 'Mesh0';
  armature.add(mesh);

  const mkBone = (
    name: string,
    parent: THREE.Object3D,
    t: [number, number, number],
    q: [number, number, number, number] = [0, 0, 0, 1]
  ): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(t[0], t[1], t[2]);
    b.quaternion.set(q[0], q[1], q[2], q[3]);
    parent.add(b);
    return b;
  };

  // Exact bind-pose transforms inspected from mirella.glb (A-pose unarmed princess)
  const hips = mkBone('mixamorig:Hips', armature, [0, 0.9007, 0.0396], [-0.019, 0, 0, 0.9998]);
  const spine = mkBone('mixamorig:Spine', hips, [0, 0.0912, 0]);
  const spine1 = mkBone('mixamorig:Spine1', spine, [0, 0.0912, 0]);
  const spine2 = mkBone('mixamorig:Spine2', spine1, [0, 0.094, 0]);
  const neck = mkBone('mixamorig:Neck', spine2, [0, 0.0564, 0]);
  const head = mkBone('mixamorig:Head', neck, [0, 0.062, 0], [0.0762, -0.0355, -0.0369, 0.9958]);
  const headTop = mkBone('mixamorig:HeadTop_End', head, [0, 0.2474, 0]);

  const headFront = new THREE.Object3D();
  headFront.name = 'headfront';
  headFront.position.set(0.0098, 0.0168, 0.1424);
  head.add(headFront);

  const lShoulder = mkBone(
    'mixamorig:LeftShoulder',
    spine2,
    [0.0435, 0.0228, 0],
    [-0.504, -0.4762, -0.4949, 0.5237]
  );
  const lArm = mkBone(
    'mixamorig:LeftArm',
    lShoulder,
    [0, 0.1741, 0],
    [-0.4704, 0.4281, -0.2319, 0.736]
  );
  const lForeArm = mkBone(
    'mixamorig:LeftForeArm',
    lArm,
    [0, 0.2027, 0],
    [0.2005, 0.1726, 0.0452, 0.9633]
  );
  if (!omitHandBones) {
    mkBone('mixamorig:LeftHand', lForeArm, [0, 0.2148, 0], [-0.0481, -0.0749, -0.0713, 0.9935]);
  }

  const rShoulder = mkBone(
    'mixamorig:RightShoulder',
    spine2,
    [-0.0428, 0.0261, 0],
    [-0.5433, 0.4309, 0.4478, 0.5645]
  );
  const rArm = mkBone(
    'mixamorig:RightArm',
    rShoulder,
    [0, 0.1758, 0],
    [-0.4299, -0.4095, 0.3519, 0.7236]
  );
  const rForeArm = mkBone(
    'mixamorig:RightForeArm',
    rArm,
    [0, 0.213, 0],
    [0.1443, -0.2417, -0.1312, 0.9506]
  );
  if (!omitHandBones) {
    mkBone('mixamorig:RightHand', rForeArm, [0, 0.2134, 0], [-0.0799, 0.1556, 0.1345, 0.9753]);
  }

  const lUpLeg = mkBone(
    'mixamorig:LeftUpLeg',
    hips,
    [0.1327, -0.0806, -0.0031],
    [0.9805, 0.1227, 0.1274, 0.0851]
  );
  const lLeg = mkBone(
    'mixamorig:LeftLeg',
    lUpLeg,
    [0, 0.3406, 0],
    [0.2258, -0.06, 0.1007, 0.9671]
  );
  mkBone('mixamorig:LeftFoot', lLeg, [0, 0.371, 0], [-0.3708, 0.276, -0.3944, 0.7943]);

  const rUpLeg = mkBone(
    'mixamorig:RightUpLeg',
    hips,
    [-0.1383, -0.0819, -0.0031],
    [0.9795, -0.1275, -0.1325, 0.0818]
  );
  const rLeg = mkBone(
    'mixamorig:RightLeg',
    rUpLeg,
    [0, 0.3467, 0],
    [0.2249, 0.0809, -0.1201, 0.9636]
  );
  mkBone('mixamorig:RightFoot', rLeg, [0, 0.3602, 0], [-0.4398, -0.2345, 0.3338, 0.8]);

  const { materials, selfChillHandles } = applyMirellaMaterialFiltering(modelRoot);
  root.updateMatrixWorld(true);
  const boundingBox = new THREE.Box3().setFromObject(modelRoot);
  const normalizedSize = new THREE.Vector3();
  boundingBox.getSize(normalizedSize);

  const { bones, allBones } = resolveHumanoidBones(modelRoot);
  const restQuats = new Map<string, THREE.Quaternion>();
  for (const b of allBones) {
    restQuats.set(normalizeBoneName(b.name), b.quaternion.clone());
  }

  const bundle: MirellaInstanceBundle = {
    root,
    modelRoot,
    headTopBone: headTop,
    headFrontNode: headFront,
    animations: [],
    materials,
    selfChillHandles,
    bones,
    allBones,
    boneCount: allBones.length,
    animationMode: detectMirellaAnimationMode([]),
    isRigged: allBones.length > 0,
    normalizedHeight: normalizedSize.y,
    scaleFactor,
    boundingBox,
  };

  return { bundle, restQuats };
}

function makeInput(overrides: Partial<MirellaSyncInput> = {}): MirellaSyncInput {
  return {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 130,
    respawnTimer: 0,
    selfChillActive: false,
    selfChillTimer: 0,
    chilledTimer: 0,
    aimAngle: 0,
    ...overrides,
  };
}

function runMirellaRigTests(): void {
  console.log('=== Brrr-gitta (The Royal Ice-Cube) Skeletal Rig, PBR Filtering, Self-Chill & Sync Tests ===');

  // ------------------------------------------------------------------
  // Test 1 (AC1): GLB Integrity, Grounding, Height Ratios, PBR Filtering & Registry
  // ------------------------------------------------------------------
  {
    const glbPath = path.resolve(process.cwd(), 'client/public/models/mirella/mirella.glb');
    assert.equal(fs.existsSync(glbPath), true, 'AC1: client/public/models/mirella/mirella.glb must exist');

    const buf = fs.readFileSync(glbPath);
    assert.equal(buf.subarray(0, 4).toString('utf8'), 'glTF', 'AC1: Valid binary glTF header');
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));

    const jointNames: string[] = gltf.skins[0].joints.map((idx: number) => gltf.nodes[idx].name || '');
    assert.equal(jointNames.length, 28, 'AC1: mirella.glb must contain 28 humanoid joints');
    for (const reqBone of ['hips', 'spine2', 'lefthand', 'righthand', 'head', 'headtopend']) {
      assert.ok(
        jointNames.some((n) => normalizeBoneName(n) === reqBone),
        `AC1: mirella.glb must expose required bone "${reqBone}"`
      );
    }

    // Verify forward-facing +Z axis via headfront node and boot-sole grounding at y = 0
    const headFrontNode = (gltf.nodes || []).find((n: { name?: string }) => n.name === 'headfront');
    assert.ok(headFrontNode && headFrontNode.translation[2] > 0.05, 'AC1: mirella.glb faces +Z');

    const posAcc = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
    const rawMinY = posAcc.min[1];
    const rawMaxY = posAcc.max[1];
    const rawHeight = rawMaxY - rawMinY;
    assert.ok(Math.abs(rawMinY) < 0.001, `AC1: mirella.glb boot soles rest at y = 0 (minY=${rawMinY})`);
    assert.ok(Math.abs(rawHeight - 1.55) < 0.01, `AC1: raw mirella.glb height is ~1.55 (got ${rawHeight})`);

    // Pure transform scaling height-ratio assertions relative to Barney (1.55) & Fungalina (2.45)
    assert.equal(MIRELLA_TARGET_HEIGHT, 2.35, 'AC1: MIRELLA_TARGET_HEIGHT must be 2.35 units');
    assert.ok(
      MIRELLA_TARGET_HEIGHT > GARRIK_TARGET_HEIGHT * 1.45,
      `AC1: Brrr-gitta (${MIRELLA_TARGET_HEIGHT}) must stand visibly taller than Barney (${GARRIK_TARGET_HEIGHT})`
    );
    const lyraRatio = MIRELLA_TARGET_HEIGHT / LYRA_TARGET_HEIGHT;
    assert.ok(
      MIRELLA_TARGET_HEIGHT < LYRA_TARGET_HEIGHT && lyraRatio >= 0.9 && lyraRatio <= 0.99,
      `AC1: Brrr-gitta (${MIRELLA_TARGET_HEIGHT}) must be slightly shorter than Fungalina (${LYRA_TARGET_HEIGHT}) in human range (ratio=${lyraRatio.toFixed(3)})`
    );

    // Registry & nameplate clearance
    assert.equal(HERO_ROSTER.mirella.modelPath, '/models/mirella/mirella.glb');
    assert.equal(getHeroNameplateY('mirella'), MIRELLA_NAMEPLATE_Y);
    assert.ok(
      MIRELLA_NAMEPLATE_Y > MIRELLA_TARGET_HEIGHT + 0.55 &&
        MIRELLA_NAMEPLATE_Y < getHeroNameplateY('lyra'),
      `AC1: Brrr-gitta nameplate (${MIRELLA_NAMEPLATE_Y}) must sit cleanly above her ${MIRELLA_TARGET_HEIGHT} tiara and below Fungalina's`
    );

    // PBR texture filtering & Self-Chill shader hook verification
    const { bundle } = buildSyntheticMirellaBundle();
    assert.ok(
      Math.abs(bundle.normalizedHeight - MIRELLA_TARGET_HEIGHT) < 0.01,
      `AC1: Normalized world height must be ${MIRELLA_TARGET_HEIGHT} (got ${bundle.normalizedHeight.toFixed(3)})`
    );
    assert.ok(
      Math.abs(bundle.boundingBox.min.y) < 0.005,
      `AC1: Normalized boot soles must rest flush at y = 0 (min.y=${bundle.boundingBox.min.y.toFixed(4)})`
    );
    assert.equal(bundle.materials.length, 1);
    const mat = bundle.materials[0];
    assert.ok(mat.envMapIntensity <= 1.25, 'AC1: Balanced envMapIntensity avoids blowing out white wolf fur');
    for (const tex of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap]) {
      assert.ok(tex, 'PBR texture present');
      assert.ok(tex!.anisotropy >= 8, 'Unified anisotropic filtering (>= 8)');
      assert.equal(tex!.minFilter, THREE.LinearMipmapLinearFilter, 'Trilinear minFilter');
      assert.equal(tex!.magFilter, THREE.LinearFilter, 'Linear magFilter');
    }
    assert.equal(bundle.selfChillHandles.length, 1, 'Self-Chill shader handle registered');
    assert.equal(mat.customProgramCacheKey(), 'mirella-self-chill-v1');
    console.log('✓ Test 1 (AC1): GLB bounds, height ratios, PBR filtering, shader hook & registry verified');
  }

  // ------------------------------------------------------------------
  // Test 2 (AC2): Bone Sockets (Hands, Torso, Crown) & World-Space Ice Shard Muzzle
  // ------------------------------------------------------------------
  {
    const missingHands = buildSyntheticMirellaBundle(true);
    assert.throws(
      () => new MirellaRig(missingHands.bundle),
      /Missing LeftHand and RightHand/,
      'AC2: MirellaRig must refuse root-mesh workaround when hand bones are missing'
    );

    const { bundle } = buildSyntheticMirellaBundle(false);
    const rig = new MirellaRig(bundle);

    assert.equal(rig.leftHandSocket.parent, bundle.bones.leftHand, 'AC2: leftHandSocket mounted on LeftHand');
    assert.equal(rig.rightHandSocket.parent, bundle.bones.rightHand, 'AC2: rightHandSocket mounted on RightHand');
    assert.equal(rig.torsoAnchor.parent, bundle.bones.spine2, 'AC2: torsoAnchor mounted on Spine2');
    assert.equal(rig.crownAnchor.parent, bundle.headTopBone, 'AC2: crownAnchor mounted on HeadTop_End');
    assert.equal(rig.breathAnchor.parent, bundle.headFrontNode, 'AC2: breathAnchor mounted on headfront');

    const crownPos = new THREE.Vector3();
    rig.getCrownWorldPosition(crownPos);
    assert.ok(
      crownPos.y > 2.25 && crownPos.y < MIRELLA_NAMEPLATE_Y - 0.5,
      `AC2: Crown anchor (${crownPos.y.toFixed(2)}) sits cleanly below nameplate (${MIRELLA_NAMEPLATE_Y})`
    );

    // Verify palm world position tracks root rotation & Ice Shard ProjectileMesh spawns directly at palm
    const palmForward = new THREE.Vector3();
    const palmRotated = new THREE.Vector3();
    bundle.root.position.set(6, 0, -4);
    bundle.root.rotation.y = 0;
    bundle.root.updateMatrixWorld(true);
    rig.getHandWorldPosition('right', palmForward);

    bundle.root.rotation.y = Math.PI / 2;
    bundle.root.updateMatrixWorld(true);
    rig.getHandWorldPosition('right', palmRotated);
    assert.ok(
      palmForward.distanceTo(palmRotated) > 0.5,
      'AC2: Bare-palm socket must rotate rigidly with Brrr-gitta skeleton'
    );

    const shardMesh = new ProjectileMesh(
      {
        id: 'proj-ice-1',
        ownerId: 'mirella-1',
        kind: 'ice_shard',
        x: 6.85,
        z: -4.0,
        vx: 20,
        vz: 0,
        aimAngle: Math.PI / 2,
        radius: 0.38,
        ttl: 1.2,
        maxTtl: 1.2,
        color: '#38bdf8',
      },
      palmRotated
    );
    assert.ok(
      shardMesh.root.position.distanceTo(palmRotated) < 0.001,
      'AC2: Ice Shard ProjectileMesh spawns directly at Brrr-gitta palm anchor'
    );
    console.log('✓ Test 2 (AC2): Hand/torso/crown sockets & palm Ice Shard spawn anchor verified');
  }

  // ------------------------------------------------------------------
  // Test 3 (AC3): Zero A/T-Pose Spawn, Idle <-> Run 0.15s Crossfade & 8-Way Locomotion
  // ------------------------------------------------------------------
  {
    const { bundle, restQuats } = buildSyntheticMirellaBundle();
    const rig = new MirellaRig(bundle);
    const ctrl = new MirellaAnimationController(bundle, rig);

    assert.equal(ctrl.getState(), 'idle', 'AC3: Immediately enters idle on frame 0');
    const rightArmDelta = bundle.bones.rightArm!.quaternion.angleTo(restQuats.get('rightarm')!);
    assert.ok(
      rightArmDelta > 0.25,
      `AC3: Arms posed out of raw A-pose immediately on spawn (delta=${rightArmDelta.toFixed(3)} rad)`
    );

    const runInput = makeInput({ animState: 'run', vx: 0, vz: 6.0 });
    ctrl.update(0.05, runInput);
    assert.equal(ctrl.getState(), 'run');
    assert.ok(
      ctrl.getTransitionProgress() > 0 && ctrl.getTransitionProgress() < 1,
      `AC3: Mid-crossfade at 0.05s of ${MIRELLA_CROSSFADE_DURATION}s`
    );
    ctrl.update(MIRELLA_CROSSFADE_DURATION, runInput);
    assert.equal(ctrl.getTransitionProgress(), 1, 'AC3: Crossfade completes cleanly after 0.15s');

    const sampleDir = (vx: number, vz: number, expected: string) => {
      for (let i = 0; i < 16; i++) {
        ctrl.update(0.016, makeInput({ animState: 'run', vx, vz, aimAngle: 0 }));
      }
      assert.equal(ctrl.getLocomotionDirection(), expected);
      for (const b of bundle.allBones) {
        assert.ok(!Number.isNaN(b.quaternion.x) && Math.abs(b.quaternion.length() - 1) < 0.01);
      }
      return {
        hips: bundle.bones.hips!.quaternion.clone(),
        spine: bundle.bones.spine!.quaternion.clone(),
      };
    };

    const fwd = sampleDir(0, 5.5, 'run_forward');
    const strafeL = sampleDir(5.5, 0, 'strafe_left');
    const strafeR = sampleDir(-5.5, 0, 'strafe_right');
    const back = sampleDir(0, -5.5, 'backpedal');
    assert.ok(
      strafeL.hips.angleTo(strafeR.hips) > 0.2 &&
        fwd.spine.angleTo(back.spine) > 0.1,
      'AC3: 8-way winter stride distinguishes forward, left/right strafe & backpedal'
    );
    console.log('✓ Test 3 (AC3): Zero A-pose spawn, 0.15s crossfade & 8-way winter stride verified');
  }

  // ------------------------------------------------------------------
  // Test 4 (AC4): Frost Cast, Freeze Cast, Glacial Pillar Slam, Hit/Stagger & Victory
  // ------------------------------------------------------------------
  {
    const { bundle } = buildSyntheticMirellaBundle();
    const rig = new MirellaRig(bundle);
    const ctrl = new MirellaAnimationController(bundle, rig);

    // LMB Ice Shard (cast_frost)
    ctrl.update(0.08, makeInput({ animState: 'cast_frost' }));
    assert.equal(ctrl.getState(), 'cast_frost');
    assert.equal(rig.leftPalmSpark.visible || rig.rightPalmSpark.visible, true);

    // Q / R Freeze Cast (cast_freeze)
    ctrl.update(0.18, makeInput({ animState: 'cast_freeze' }));
    assert.equal(ctrl.getState(), 'cast_freeze');
    assert.equal(rig.leftPalmSpark.visible && rig.rightPalmSpark.visible, true);

    // E / W Glacial Pillar Slam (cast_pillar: lift -> slam)
    ctrl.update(0.08, makeInput({ animState: 'cast_pillar' }));
    assert.equal(ctrl.getState(), 'cast_pillar');
    const liftArmQuat = bundle.bones.rightArm!.quaternion.clone();
    for (let i = 0; i < 6; i++) {
      ctrl.update(0.04, makeInput({ animState: 'cast_pillar' }));
    }
    const slamArmQuat = bundle.bones.rightArm!.quaternion.clone();
    assert.ok(
      liftArmQuat.angleTo(slamArmQuat) > 0.4,
      'AC4: Glacial Pillar executes clear overhead lift -> downward palm slam'
    );

    // Hit / Stagger (knockback -> hit)
    ctrl.update(0.08, makeInput({ animState: 'knockback' }));
    assert.equal(ctrl.getState(), 'hit', 'AC4: knockback maps cleanly to hit/stagger');

    // Victory / Extracted
    ctrl.update(0.2, makeInput({ animState: 'extracted' }));
    assert.equal(ctrl.getState(), 'victory', 'AC4: extracted maps cleanly to victory flourish');

    // Return to idle
    ctrl.update(0.2, makeInput({ animState: 'idle' }));
    assert.equal(ctrl.getState(), 'idle');
    console.log('✓ Test 4 (AC4): Frost Cast, Freeze Cast, Glacial Pillar Slam, Hit & Victory verified');
  }

  // ------------------------------------------------------------------
  // Test 5 (AC5): Self-Chill ("Poor Circulation") Shiver, Shader Ramp & Smooth Thaw
  // ------------------------------------------------------------------
  {
    const { bundle } = buildSyntheticMirellaBundle();
    const rig = new MirellaRig(bundle);
    const ctrl = new MirellaAnimationController(bundle, rig);
    const chillHandle = bundle.selfChillHandles[0];

    assert.equal(rig.getSelfChillLevel(), 0, 'Starts completely thawed');
    assert.equal(rig.frostFlakePoints.visible, false, 'Frost-flake burst hidden when thawed');

    // Activate Self-Chill window (Poor Circulation)
    for (let i = 0; i < 6; i++) {
      ctrl.update(0.05, makeInput({ animState: 'self_chill', selfChillTimer: 2.0 }));
    }
    assert.equal(ctrl.getState(), 'self_chill', 'AC5: Standing while self-chilled enters self_chill');
    assert.ok(
      rig.getSelfChillLevel() > 0.85,
      `AC5: Self-Chill level ramps smoothly toward 1.0 (got ${rig.getSelfChillLevel().toFixed(2)})`
    );
    assert.ok(
      chillHandle.uniforms.uSelfChill.value > 0.85,
      'AC5: Self-Chill Fresnel shader uniform uSelfChill tracks chill intensity'
    );
    assert.ok(
      chillHandle.material.emissiveIntensity > chillHandle.baseEmissiveIntensity + 0.12,
      'AC5: Material emissive icy sheen activates cleanly'
    );
    assert.equal(rig.frostFlakePoints.visible, true, 'AC5: Frost-flake rime burst activates');

    // Verify smooth thaw back to normal once Self-Chill ends
    for (let i = 0; i < 4; i++) {
      ctrl.update(0.05, makeInput({ animState: 'idle', selfChillTimer: 0, chilledTimer: 0 }));
    }
    const midThaw = rig.getSelfChillLevel();
    assert.ok(midThaw > 0.1 && midThaw < 0.9, `AC5: Thaws gradually rather than popping (mid=${midThaw.toFixed(2)})`);

    for (let i = 0; i < 16; i++) {
      ctrl.update(0.05, makeInput({ animState: 'idle', selfChillTimer: 0, chilledTimer: 0 }));
    }
    assert.equal(rig.getSelfChillLevel(), 0, 'AC5: Completes smooth thaw back to 0');
    assert.equal(chillHandle.uniforms.uSelfChill.value, 0);
    assert.equal(rig.frostFlakePoints.visible, false, 'AC5: Frost-flake burst hides once thawed');
    console.log('✓ Test 5 (AC5): Self-Chill shiver, shader frost ramp & smooth thaw verified');
  }

  // ------------------------------------------------------------------
  // Test 6 (AC6): Death Clamp, Fountain Respawn Reset & Multiplayer Snapshot Sync
  // ------------------------------------------------------------------
  {
    const { bundle } = buildSyntheticMirellaBundle();
    const rig = new MirellaRig(bundle);
    const ctrl = new MirellaAnimationController(bundle, rig);

    // Self-chill active right before death
    ctrl.update(0.1, makeInput({ animState: 'self_chill', selfChillTimer: 2.0 }));
    for (let i = 0; i < 16; i++) {
      ctrl.update(0.05, makeInput({ animState: 'die', hp: 0, respawnTimer: 4.5 }));
    }
    assert.equal(ctrl.getState(), 'die');
    const fallenHipsY = bundle.bones.hips!.position.y;
    assert.ok(fallenHipsY < 0.35, `AC6: Death collapse lowers hips to floor (got ${fallenHipsY.toFixed(2)})`);
    assert.equal(rig.frostFlakePoints.visible, false, 'AC6: Frost particles hidden while defeated');

    // Respawn resets cleanly to standing idle & immediate thaw
    for (let i = 0; i < 6; i++) {
      ctrl.update(0.05, makeInput({ animState: 'idle', hp: 130, respawnTimer: 0 }));
    }
    assert.equal(ctrl.getState(), 'idle');
    assert.equal(rig.getSelfChillLevel(), 0, 'AC6: Respawn resets Self-Chill cleanly');
    assert.ok(bundle.bones.hips!.position.y > 0.8, 'AC6: Respawn restores upright idle posture');

    // Remote snapshot interpolation flow: cast_pillar -> self_chill -> run (shiver overlay) -> idle (thaw)
    const remotePlayer: PlayerState = {
      id: 'remote-mirella',
      name: 'MirellaRemote',
      heroClass: 'mirella',
      ready: true,
      connected: true,
      slotIndex: 2,
      team: 'cobalt',
      kills: 0,
      deaths: 0,
      hasBounty: false,
      hasBoardingPass: false,
      x: 4,
      z: -2,
      vx: 0,
      vz: 0,
      aimAngle: 0.4,
      animState: 'cast_pillar',
      isPlacingTile: false,
      hp: 130,
      maxHp: 130,
      armorStacks: 0,
      selfChillTimer: 2.0,
      level: 5,
      xp: 0,
      xpToNext: 90,
      gold: 35,
      bankedScore: 0,
      moveSpeed: 7.9,
      attackDamage: 31,
      respawnTimer: 0,
      cooldowns: { lmb: 0, q: 0, w: 0, e: 8.5, r: 0 },
      activeBuffs: { speed: 0, damage: 0, shield: 0, chilled: 0, burning: 0 },
      skillNodes: [],
      skillPoints: 1,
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
    };
    const syncRemote = (dt: number) =>
      ctrl.update(dt, {
        animState: remotePlayer.animState,
        vx: remotePlayer.vx,
        vz: remotePlayer.vz,
        hp: remotePlayer.hp,
        respawnTimer: remotePlayer.respawnTimer,
        selfChillTimer: remotePlayer.selfChillTimer,
        chilledTimer: remotePlayer.activeBuffs.chilled,
        aimAngle: remotePlayer.aimAngle,
      });

    for (let i = 0; i < 4; i++) syncRemote(0.05);
    assert.equal(ctrl.getState(), 'cast_pillar');
    assert.ok(rig.getSelfChillLevel() > 0.5, 'AC6: Remote cast_pillar starts Self-Chill frost ramp');

    remotePlayer.animState = 'self_chill';
    for (let i = 0; i < 4; i++) syncRemote(0.05);
    assert.equal(ctrl.getState(), 'self_chill', 'AC6: Remote client transitions to self_chill shiver');
    assert.ok(rig.getSelfChillLevel() > 0.9);

    remotePlayer.animState = 'run';
    remotePlayer.vx = 0;
    remotePlayer.vz = 5.0;
    syncRemote(0.05);
    assert.equal(ctrl.getState(), 'run', 'AC6: Remote client runs while retaining Self-Chill frost');
    assert.ok(rig.getSelfChillLevel() > 0.9);

    remotePlayer.animState = 'idle';
    remotePlayer.vx = 0;
    remotePlayer.vz = 0;
    remotePlayer.selfChillTimer = 0;
    for (let i = 0; i < 20; i++) syncRemote(0.05);
    assert.equal(ctrl.getState(), 'idle');
    assert.equal(rig.getSelfChillLevel(), 0, 'AC6: Remote client thaws smoothly back to idle');
    console.log('✓ Test 6 (AC6): Death clamp, respawn reset & remote snapshot sync verified');
  }

  // ------------------------------------------------------------------
  // Test 7 (AC7): Terry Pratchett 5-Routine Comedic Idle Fidget Cycle & Rig Cues
  // ------------------------------------------------------------------
  {
    const { bundle } = buildSyntheticMirellaBundle();
    const rig = new MirellaRig(bundle);
    const ctrl = new MirellaAnimationController(bundle, rig);
    const idleInput = makeInput({ animState: 'idle' });

    assert.equal(rig.teacupGroup.parent, rig.rightHandSocket, 'AC7: teacupGroup socketed to rightHandSocket');
    assert.equal(rig.teacupGroup.visible, false, 'AC7: teacupGroup hidden during composed idle');

    const assertFiniteRig = (label: string) => {
      for (const b of bundle.allBones) {
        assert.ok(
          Number.isFinite(b.quaternion.x) &&
            Number.isFinite(b.quaternion.y) &&
            Number.isFinite(b.quaternion.z) &&
            Number.isFinite(b.quaternion.w) &&
            Math.abs(b.quaternion.length() - 1) < 0.01,
          `${label}: bone ${b.name} quaternion must be finite unit-length`
        );
        assert.ok(
          Number.isFinite(b.position.x) &&
            Number.isFinite(b.position.y) &&
            Number.isFinite(b.position.z),
          `${label}: bone ${b.name} position must be finite`
        );
      }
    };

    // Gameplay delay: should stay in composed regal idle for the first ~4s
    for (let i = 0; i < 80; i++) {
      ctrl.update(0.05, idleInput); // 4.0s
    }
    assert.equal(ctrl.getActiveIdleFidget(), null, 'AC7: No fidget triggers before 4s stillness');
    assert.equal(rig.teacupGroup.visible, false, 'AC7: Teacup remains hidden before royal_tea_service');

    const observedFidgets: MirellaIdleFidgetId[] = [];
    let sawHandWarmPalmCrystal = false;
    let sawHandWarmBreath = false;
    let sawTiaraCrownGlint = false;
    let sawCollarBreath = false;
    let sawChatterFlakesWithoutSelfChill = false;
    let sawRoyalTeacupVisible = false;
    let sawRoyalTeaShakeFlakes = false;
    let sawTeacupOutsideTeaService = false;

    // Step through ~55s of stillness to observe all 5 deterministic comedic idle routines
    for (let step = 0; step < 1100; step++) {
      ctrl.update(0.05, idleInput);
      assertFiniteRig(`fidget-step-${step}`);

      const active = ctrl.getActiveIdleFidget();
      if (active && observedFidgets[observedFidgets.length - 1] !== active) {
        observedFidgets.push(active);
      }
      if (active !== 'royal_tea_service' && rig.teacupGroup.visible) {
        sawTeacupOutsideTeaService = true;
      }
      if (active === 'diplomatic_hand_warming') {
        if (rig.coldBreathPoints.visible) sawHandWarmBreath = true;
        if (rig.leftPalmSpark.visible && rig.rightPalmSpark.visible && rig.leftPalmCrystalRing.visible) {
          sawHandWarmPalmCrystal = true;
        }
      } else if (active === 'tiara_adjustment') {
        if (rig.crownSpark.visible) sawTiaraCrownGlint = true;
      } else if (active === 'collar_retreat') {
        if (rig.coldBreathPoints.visible) sawCollarBreath = true;
      } else if (active === 'polite_windup_chatter') {
        if (rig.frostFlakePoints.visible && rig.getSelfChillLevel() === 0) {
          sawChatterFlakesWithoutSelfChill = true;
        }
      } else if (active === 'royal_tea_service') {
        if (rig.teacupGroup.visible) sawRoyalTeacupVisible = true;
        if (rig.frostFlakePoints.visible && rig.getSelfChillLevel() === 0) {
          sawRoyalTeaShakeFlakes = true;
        }
      }
    }

    assert.deepEqual(
      observedFidgets.slice(0, 5),
      [...MIRELLA_IDLE_FIDGET_ORDER],
      'AC7: Cycles deterministically through all 5 Terry Pratchett comedic idle routines'
    );
    assert.ok(ctrl.getCompletedIdleFidgetCount() >= 5, 'AC7: All 5 comedic idles complete cleanly');
    assert.equal(sawHandWarmBreath, true, 'AC7: Diplomatic Hand-Warming exhales frost breath');
    assert.equal(
      sawHandWarmPalmCrystal,
      true,
      'AC7: Diplomatic Hand-Warming triggers palm frost crystallization burst'
    );
    assert.equal(sawTiaraCrownGlint, true, 'AC7: Tiara Adjustment triggers crown frost glint');
    assert.equal(sawCollarBreath, true, 'AC7: Collar Retreat emits cozy breath puff');
    assert.equal(
      sawChatterFlakesWithoutSelfChill,
      true,
      'AC7: Polite Wind-Up Chatter scatters frost flakes without activating Self-Chill tint'
    );
    assert.equal(
      sawRoyalTeacupVisible,
      true,
      'AC7: Royal Tea Service reveals miniature silver teacup in rightHandSocket'
    );
    assert.equal(
      sawRoyalTeaShakeFlakes,
      true,
      'AC7: Royal Tea Service dignified shake emits frost flake burst'
    );
    assert.equal(
      sawTeacupOutsideTeaService,
      false,
      'AC7: Silver teacup is NEVER visible outside royal_tea_service'
    );

    // Preview mode triggers brisker (~2.0s) so character-select immediately showcases comedic idles
    const { bundle: previewBundle } = buildSyntheticMirellaBundle();
    const previewRig = new MirellaRig(previewBundle);
    const previewCtrl = new MirellaAnimationController(previewBundle, previewRig);
    previewCtrl.setPreviewMode(true);
    previewCtrl.resetIdleFidgetTimer();
    assert.equal(previewCtrl.getActiveIdleFidget(), null);
    for (let i = 0; i < 45; i++) {
      previewCtrl.update(0.05, idleInput); // 2.25s
    }
    assert.ok(previewCtrl.getActiveIdleFidget() !== null, 'AC7: Preview mode enters comedic idle within ~2.25s');
    console.log('✓ Test 7 (AC7): All 5 Terry Pratchett comedic idle routines & teacup rig cues verified');
  }

  // ------------------------------------------------------------------
  // Test 8 (AC8): Immediate Fidget Cancellation & All 10 States Finite Bone Verification
  // ------------------------------------------------------------------
  {
    const { bundle } = buildSyntheticMirellaBundle();
    const rig = new MirellaRig(bundle);
    const ctrl = new MirellaAnimationController(bundle, rig);
    const idleInput = makeInput({ animState: 'idle' });

    const triggerFidget = () => {
      ctrl.setPreviewMode(true);
      ctrl.resetIdleFidgetTimer();
      for (let i = 0; i < 50; i++) {
        ctrl.update(0.05, idleInput);
        if (ctrl.getActiveIdleFidget() !== null) return;
      }
      assert.fail('Expected comedic idle fidget to activate');
    };

    // Cancel mid-fidget via movement (run)
    triggerFidget();
    ctrl.update(0.05, makeInput({ animState: 'run', vx: 0, vz: 5.5 }));
    assert.equal(ctrl.getState(), 'run');
    assert.equal(ctrl.getActiveIdleFidget(), null, 'AC8: Movement immediately cancels active idle fidget');
    assert.ok(
      ctrl.getTransitionProgress() > 0 && ctrl.getTransitionProgress() < 1,
      'AC8: Smooth crossfade active when cancelling fidget into run'
    );

    // Cancel mid-fidget via ability cast (cast_frost)
    ctrl.update(0.2, idleInput);
    triggerFidget();
    ctrl.update(0.05, makeInput({ animState: 'cast_frost' }));
    assert.equal(ctrl.getState(), 'cast_frost');
    assert.equal(ctrl.getActiveIdleFidget(), null, 'AC8: Cast immediately cancels active idle fidget');

    // Cancel mid-fidget via hit
    ctrl.update(0.2, idleInput);
    triggerFidget();
    ctrl.update(0.05, makeInput({ animState: 'hit' }));
    assert.equal(ctrl.getState(), 'hit');
    assert.equal(ctrl.getActiveIdleFidget(), null, 'AC8: Hit immediately cancels active idle fidget');

    // Sweep every single one of the 10 MirellaAnimState values and verify finite unit quaternions
    const allStates: Array<{ state: MirellaAnimState; input: MirellaSyncInput }> = [
      { state: 'idle', input: makeInput({ animState: 'idle' }) },
      { state: 'run', input: makeInput({ animState: 'run', vx: 3.5, vz: 3.5 }) },
      { state: 'cast_frost', input: makeInput({ animState: 'cast_frost' }) },
      { state: 'cast_freeze', input: makeInput({ animState: 'cast_freeze' }) },
      { state: 'cast_pillar', input: makeInput({ animState: 'cast_pillar' }) },
      { state: 'cast_blizzard', input: makeInput({ animState: 'cast_blizzard' }) },
      { state: 'self_chill', input: makeInput({ animState: 'self_chill', selfChillTimer: 2.0 }) },
      { state: 'hit', input: makeInput({ animState: 'hit' }) },
      { state: 'victory', input: makeInput({ animState: 'victory' }) },
      { state: 'die', input: makeInput({ animState: 'die', hp: 0, respawnTimer: 4.0 }) },
    ];

    for (const entry of allStates) {
      for (let i = 0; i < 12; i++) {
        ctrl.update(0.05, entry.input);
        assert.equal(ctrl.getState(), entry.state);
        for (const b of bundle.allBones) {
          assert.ok(
            Number.isFinite(b.quaternion.x) &&
              Number.isFinite(b.quaternion.y) &&
              Number.isFinite(b.quaternion.z) &&
              Number.isFinite(b.quaternion.w) &&
              Math.abs(b.quaternion.length() - 1) < 0.01,
            `AC8: ${entry.state} bone ${b.name} quaternion finite & unit-length`
          );
          assert.ok(
            Number.isFinite(b.position.x) &&
              Number.isFinite(b.position.y) &&
              Number.isFinite(b.position.z),
            `AC8: ${entry.state} bone ${b.name} position finite`
          );
        }
      }
    }

    assert.equal(
      Object.keys(MIRELLA_IDLE_FIDGET_DURATIONS).length,
      5,
      'AC8: Exactly 5 comedic idle fidget durations registered'
    );

    // Explicitly advance into `royal_tea_service` and verify immediate teacup hide on run/cast/hit
    {
      const { bundle: teaBundle } = buildSyntheticMirellaBundle();
      const teaRig = new MirellaRig(teaBundle);
      const teaCtrl = new MirellaAnimationController(teaBundle, teaRig);
      teaCtrl.setPreviewMode(true);

      const enterRoyalTea = () => {
        for (let step = 0; step < 900; step++) {
          teaCtrl.update(0.05, idleInput);
          if (teaCtrl.getActiveIdleFidget() === 'royal_tea_service' && teaRig.teacupGroup.visible) {
            return;
          }
        }
        assert.fail('Expected royal_tea_service comedic idle to activate with visible teacup');
      };

      enterRoyalTea();
      assert.equal(teaRig.teacupGroup.visible, true, 'AC8: Teacup visible during royal_tea_service');
      teaCtrl.update(0.05, makeInput({ animState: 'run', vx: 0, vz: 5.5 }));
      assert.equal(teaCtrl.getActiveIdleFidget(), null);
      assert.equal(teaRig.teacupGroup.visible, false, 'AC8: Movement immediately hides teacup');

      teaCtrl.update(0.2, idleInput);
      enterRoyalTea();
      teaCtrl.update(0.05, makeInput({ animState: 'cast_frost' }));
      assert.equal(teaRig.teacupGroup.visible, false, 'AC8: Cast immediately hides teacup');

      teaCtrl.update(0.2, idleInput);
      enterRoyalTea();
      teaCtrl.update(0.05, makeInput({ animState: 'hit' }));
      assert.equal(teaRig.teacupGroup.visible, false, 'AC8: Hit immediately hides teacup');
    }

    console.log('✓ Test 8 (AC8): Fidget cancellation (incl. teacup instant hide) & all 10 states verified');
  }

  // ------------------------------------------------------------------
  // Test 9 (AC9): Sculpted AAA Prop/VFX GLB Headers & Clip-Based Auto-Promotion
  // ------------------------------------------------------------------
  {
    const expectedGlbs: Array<{ key: keyof typeof MIRELLA_ASSET_URLS; maxBytes: number; minMeshes: number }> = [
      { key: 'ice_shard', maxBytes: 120 * 1024, minMeshes: 2 },
      { key: 'glacial_pillar', maxBytes: 250 * 1024, minMeshes: 1 },
      { key: 'frozen_cage', maxBytes: 120 * 1024, minMeshes: 1 },
      { key: 'silver_teacup', maxBytes: 250 * 1024, minMeshes: 4 },
    ];

    for (const item of expectedGlbs) {
      const relUrl = MIRELLA_ASSET_URLS[item.key].replace(/^\//, '');
      const absPath = path.resolve(process.cwd(), 'client/public', relUrl);
      assert.equal(fs.existsSync(absPath), true, `AC9: ${relUrl} must exist on disk`);

      const buf = fs.readFileSync(absPath);
      assert.ok(buf.byteLength > 256, `AC9: ${relUrl} must be non-empty (${buf.byteLength} bytes)`);
      assert.ok(
        buf.byteLength <= item.maxBytes,
        `AC9: ${relUrl} must be compact (got ${buf.byteLength} bytes, limit ${item.maxBytes})`
      );
      assert.equal(buf.subarray(0, 4).toString('utf8'), 'glTF', `AC9: ${relUrl} valid glTF magic header`);
      assert.equal(buf.readUInt32LE(4), 2, `AC9: ${relUrl} must be glTF version 2`);
      assert.equal(buf.readUInt32LE(8), buf.byteLength, `AC9: ${relUrl} declared length matches file size`);

      const jsonLen = buf.readUInt32LE(12);
      const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
      assert.ok(
        Array.isArray(gltf.meshes) && gltf.meshes.length >= item.minMeshes,
        `AC9: ${relUrl} must contain >= ${item.minMeshes} meshes (got ${gltf.meshes?.length ?? 0})`
      );
    }

    // Verify MIRELLA_CLIP_MATCHERS supports all 5 Idle_Fidget_* clip names & auto-promotes to clip-based
    assert.equal(Object.keys(MIRELLA_FIDGET_CLIP_MATCHERS).length, 5);
    for (const key of [
      'idle_fidget_hand_warming',
      'idle_fidget_tiara_adjustment',
      'idle_fidget_collar_retreat',
      'idle_fidget_windup_chatter',
      'idle_fidget_royal_tea_service',
    ]) {
      assert.ok(Array.isArray(MIRELLA_CLIP_MATCHERS[key]), `AC9: MIRELLA_CLIP_MATCHERS includes ${key}`);
    }

    const blenderBakedClips = [
      'Idle',
      'Run',
      'Cast_Frost',
      'Cast_Freeze',
      'Cast_Pillar',
      'Cast_Blizzard',
      'Self_Chill',
      'Hit',
      'Die',
      'Victory',
      'Idle_Fidget_Hand_Warming',
      'Idle_Fidget_Tiara_Adjustment',
      'Idle_Fidget_Collar_Retreat',
      'Idle_Fidget_Windup_Chatter',
      'Idle_Fidget_Royal_Tea_Service',
    ].map((name) => new THREE.AnimationClip(name, 1.0, []));

    assert.equal(
      detectMirellaAnimationMode(blenderBakedClips),
      'clip-based',
      'AC9: Future Blender-baked mirella.glb auto-promotes to clip-based mode'
    );

    // Ensure Idle_Fidget_* clips alone do NOT satisfy base `idle`
    const missingBaseIdle = blenderBakedClips.filter((c) => c.name !== 'Idle');
    assert.equal(
      detectMirellaAnimationMode(missingBaseIdle),
      'procedural-rig',
      'AC9: Idle_Fidget_* clips must not falsely satisfy base Idle clip requirement'
    );

    console.log('✓ Test 9 (AC9): All 4 sculpted GLB headers & clip-based auto-promotion verified');
  }

  console.log('ALL 9 DETERMINISTIC BRRR-GITTA RIG, GLB ASSET, ANIMATION & COMEDIC IDLE TESTS PASSED!');
}

runMirellaRigTests();
