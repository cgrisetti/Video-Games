import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { WORLD_BOSSES } from '../../../../shared/worldBosses';
import { WORLD_BOSS_MODEL_URLS } from '../AssetManager';
import {
  BALGORATH_BONE_NAMES,
  BALGORATH_NAMEPLATE_Y,
  BALGORATH_TARGET_HEIGHT,
  BalgorathRig,
  buildBalgorathBundle,
  detectBalgorathAnimationMode,
} from '../BalgorathRig';
import {
  BALGORATH_CROSSFADE_DURATION,
  BALGORATH_IDLE_FIDGET_DURATIONS,
  BALGORATH_IDLE_FIDGET_ORDER,
  BalgorathAnimState,
  BalgorathAnimationController,
  BalgorathIdleFidgetId,
  BalgorathSyncInput,
} from '../BalgorathAnimationController';
import {
  CinderLashFX,
  MoltenFissureFX,
  SuperheatedNovaFX,
  createCinderLashTelegraphMaterial,
  createCinderLashWhipMaterial,
  createMoltenFissureGroundMaterial,
  createSuperheatedNovaDomeMaterial,
  createSuperheatedNovaShockwaveMaterial,
} from '../BossVfx_Balgorath';

function buildSyntheticGlbLikeObject(omitHands = false): THREE.Group {
  const scene = new THREE.Group();
  scene.name = 'balgorath_SyntheticGLB';

  const geo = new THREE.BoxGeometry(2.8, 5.0, 2.0);
  geo.translate(0, 2.5, 0);
  const mat = new THREE.MeshStandardMaterial({
    name: 'balgorath_BakedMat',
    color: 0x1f1417,
    roughness: 0.72,
    metalness: 0.22,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'balgorath_Mesh';
  scene.add(mesh);

  const mk = (name: string, parent: THREE.Object3D, x: number, y: number, z: number) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };

  const root = mk('Root', scene, 0, 0, 0);
  const hips = mk('Hips', root, 0, 2.1, 0.2);
  const spine = mk('Spine', hips, 0, 0.4, 0.05);
  const spine1 = mk('Spine1', spine, 0, 0.4, 0);
  const spine2 = mk('Spine2', spine1, 0, 0.4, 0);
  const neck = mk('Neck', spine2, 0, 0.4, 0.1);
  const head = mk('Head', neck, 0, 0.35, 0.15);
  mk('Jaw', head, 0, -0.25, 0.35);

  const lShoulder = mk('LeftShoulder', spine2, 0.7, 0, -0.05);
  const lArm = mk('LeftArm', lShoulder, 0.55, -0.3, 0);
  const lFore = mk('LeftForeArm', lArm, 0.6, -0.5, 0.1);
  if (!omitHands) mk('LeftHand', lFore, 0.55, -0.4, 0.15);

  const rShoulder = mk('RightShoulder', spine2, -0.7, 0, -0.05);
  const rArm = mk('RightArm', rShoulder, -0.55, -0.3, 0);
  const rFore = mk('RightForeArm', rArm, -0.6, -0.5, 0.1);
  if (!omitHands) mk('RightHand', rFore, -0.55, -0.4, 0.15);

  const lUp = mk('LeftUpLeg', hips, 0.65, -0.25, -0.05);
  const lLeg = mk('LeftLeg', lUp, 0.1, -0.85, -0.05);
  mk('LeftFoot', lLeg, 0.05, -0.75, 0.15);

  const rUp = mk('RightUpLeg', hips, -0.65, -0.25, -0.05);
  const rLeg = mk('RightLeg', rUp, -0.1, -0.85, -0.05);
  mk('RightFoot', rLeg, -0.05, -0.75, 0.15);

  mk('WingL', spine2, 0.8, 0, -0.7);
  mk('WingR', spine2, -0.8, 0, -0.7);

  return scene;
}

function makeBossInput(overrides: Partial<BalgorathSyncInput> = {}): BalgorathSyncInput {
  return {
    state: 'idle',
    hp: 3500,
    vx: 0,
    vz: 0,
    aimAngle: 0,
    novaRampStacks: 0,
    hitFlash: false,
    ...overrides,
  };
}

function assertFiniteSkeleton(bones: THREE.Bone[], label: string): void {
  for (const b of bones) {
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
}

function runBalgorathRigTests(): void {
  console.log('=== Balgorath, the Cinder-Scourge AAA Skeletal Rig, Molten Shader, VFX & Idle Tests ===');

  // ------------------------------------------------------------------
  // Test 1: GLB Binary Header, Exact 24 Bones, Height/Grounding & Registry
  // ------------------------------------------------------------------
  {
    const glbPath = path.resolve(process.cwd(), 'client/public/models/bosses/balgorath.glb');
    assert.equal(fs.existsSync(glbPath), true, 'balgorath.glb must exist on disk');

    const buf = fs.readFileSync(glbPath);
    assert.equal(buf.subarray(0, 4).toString('utf8'), 'glTF', 'Valid binary glTF header');
    assert.equal(buf.readUInt32LE(4), 2, 'glTF version 2');
    assert.equal(buf.readUInt32LE(8), buf.byteLength, 'GLB declared length matches file size');

    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
    const jointNames: string[] = gltf.skins[0].joints.map((idx: number) => gltf.nodes[idx].name || '');

    assert.equal(jointNames.length, 24, 'balgorath.glb must export exact 24 joints');
    assert.deepEqual(
      jointNames,
      [...BALGORATH_BONE_NAMES],
      'balgorath.glb joint list must match exact 24 BALGORATH_BONE_NAMES'
    );

    const posAcc = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
    const minY = posAcc.min[1];
    const maxY = posAcc.max[1];
    assert.ok(Math.abs(minY) < 0.005, `balgorath.glb grounded at y=0 (minY=${minY})`);
    assert.ok(Math.abs(maxY - minY - 5.0) < 0.02, `balgorath.glb height is 5.00 (got ${maxY - minY})`);

    const jawNode = (gltf.nodes || []).find((n: { name?: string }) => n.name === 'Jaw');
    assert.ok(jawNode && jawNode.translation[2] > 0.2, 'balgorath.glb Jaw faces +Z');

    assert.equal(WORLD_BOSS_MODEL_URLS.balgorath, '/models/bosses/balgorath.glb');
    assert.equal(WORLD_BOSSES.balgorath.visual.modelHeight, BALGORATH_TARGET_HEIGHT);
    assert.ok(BALGORATH_NAMEPLATE_Y > BALGORATH_TARGET_HEIGHT + 0.5);
    console.log('✓ Test 1: balgorath.glb header, exact 24 bones, height 5.00, +Z facing & registry verified');
  }

  // ------------------------------------------------------------------
  // Test 2: Procedural Fallback, Real Object3D Binding & 4 Bone Sockets
  // ------------------------------------------------------------------
  {
    const missingHandsObj = buildSyntheticGlbLikeObject(true);
    assert.throws(
      () => new BalgorathRig(missingHandsObj),
      /Missing LeftHand and RightHand/,
      'Refuses rigged model missing both hand bones'
    );

    // A) Headless procedural fallback rig
    const procRig = new BalgorathRig();
    assert.equal(procRig.bundle.isProceduralFallback, true);
    assert.equal(procRig.bundle.boneCount, 24);
    for (const name of BALGORATH_BONE_NAMES) {
      assert.ok(
        procRig.bundle.allBones.some((b) => b.name === name),
        `Procedural bundle includes bone ${name}`
      );
    }
    assert.ok(
      Math.abs(procRig.bundle.normalizedHeight - BALGORATH_TARGET_HEIGHT) < 0.02,
      `Procedural fallback height is ${BALGORATH_TARGET_HEIGHT}`
    );
    procRig.dispose();
    assert.equal(procRig.isDisposed(), true);

    // B) Real Object3D model binding & bone-anchored sockets
    const glbObj = buildSyntheticGlbLikeObject(false);
    const rig = new BalgorathRig(buildBalgorathBundle(glbObj));
    assert.equal(rig.bundle.isProceduralFallback, false);
    assert.equal(rig.bundle.boneCount, 24);

    assert.equal(rig.rightWhipSocket.parent, rig.bundle.bones.rightHand, 'rightWhipSocket on RightHand');
    assert.equal(rig.leftClawSocket.parent, rig.bundle.bones.leftHand, 'leftClawSocket on LeftHand');
    assert.equal(rig.chestFurnaceAnchor.parent, rig.bundle.bones.spine2, 'chestFurnaceAnchor on Spine2');
    assert.equal(rig.mouthAnchor.parent, rig.bundle.bones.jaw, 'mouthAnchor on Jaw');

    const whipOriginA = new THREE.Vector3();
    const whipOriginB = new THREE.Vector3();
    rig.bundle.root.position.set(4, 0, -3);
    rig.bundle.root.rotation.y = 0;
    rig.bundle.root.updateMatrixWorld(true);
    rig.getRightWhipWorldPosition(whipOriginA);

    rig.bundle.root.rotation.y = Math.PI * 0.5;
    rig.bundle.root.updateMatrixWorld(true);
    rig.getRightWhipWorldPosition(whipOriginB);
    assert.ok(
      whipOriginA.distanceTo(whipOriginB) > 1.0,
      'rightWhipSocket rigidly tracks Balgorath skeletal/root rotation'
    );

    const chestPos = new THREE.Vector3();
    const mouthPos = new THREE.Vector3();
    rig.getChestFurnaceWorldPosition(chestPos);
    rig.getMouthWorldPosition(mouthPos);
    assert.ok(chestPos.y > 2.8 && chestPos.y < 3.9, `Chest furnace height reasonable (${chestPos.y.toFixed(2)})`);
    assert.ok(mouthPos.y > chestPos.y, `Mouth anchor (${mouthPos.y.toFixed(2)}) sits above chest furnace`);

    rig.dispose();
    console.log('✓ Test 2: Procedural fallback, Object3D binding & 4 bone-anchored sockets verified');
  }

  // ------------------------------------------------------------------
  // Test 3: onBeforeCompile Molten-Crack Shader, uNovaHeat Escalation & Clean Dispose
  // ------------------------------------------------------------------
  {
    const rig = new BalgorathRig();
    assert.equal(rig.bundle.moltenHandles.length, 1);
    const handle = rig.bundle.moltenHandles[0];
    assert.equal(handle.material.customProgramCacheKey(), 'balgorath-molten-veins-v1');

    // Baseline 0 stacks
    for (let i = 0; i < 6; i++) rig.updateEffects(0.05, 0, 0, false);
    const heat0 = rig.getNovaHeat();
    const emissive0 = handle.material.emissiveIntensity;
    assert.ok(heat0 < 0.05, `Heat starts near 0 at 0 stacks (got ${heat0.toFixed(3)})`);

    // Escalate with Superheated Nova stacks = 3 and 6
    for (let i = 0; i < 16; i++) rig.updateEffects(0.05, 3, 0, false);
    const heat3 = rig.getNovaHeat();
    const emissive3 = handle.material.emissiveIntensity;
    assert.ok(heat3 > 0.65, `uNovaHeat escalates at 3 stacks (got ${heat3.toFixed(3)})`);
    assert.ok(emissive3 > emissive0 + 0.4, 'Emissive intensity ramps with Nova stacks');

    for (let i = 0; i < 16; i++) rig.updateEffects(0.05, 6, 0.4, false);
    const heat6 = rig.getNovaHeat();
    assert.ok(heat6 > heat3 + 0.35, `uNovaHeat escalates further at 6 stacks (got ${heat6.toFixed(3)})`);
    assert.equal(handle.uniforms.uNovaHeat.value, heat6);

    // Death extinguishes heat & hides particle emitters
    for (let i = 0; i < 30; i++) rig.updateEffects(0.05, 6, 0, true);
    assert.equal(rig.getNovaHeat(), 0, 'Death cools uNovaHeat to 0');
    assert.equal(rig.emberPoints.visible, false, 'Embers extinguish on death');

    // Track dispose calls on geometries, materials, handles
    let disposedCount = 0;
    const origGeoDispose = THREE.BufferGeometry.prototype.dispose;
    const origMatDispose = THREE.Material.prototype.dispose;
    THREE.BufferGeometry.prototype.dispose = function () {
      disposedCount++;
      return origGeoDispose.call(this);
    };
    THREE.Material.prototype.dispose = function () {
      disposedCount++;
      return origMatDispose.call(this);
    };
    try {
      rig.dispose();
      assert.equal(rig.isDisposed(), true);
      assert.ok(disposedCount >= 8, `rig.dispose() cleaned geometries & materials (count=${disposedCount})`);
      // Idempotent second call
      const prevCount = disposedCount;
      rig.dispose();
      assert.equal(disposedCount, prevCount, 'rig.dispose() is idempotent');
    } finally {
      THREE.BufferGeometry.prototype.dispose = origGeoDispose;
      THREE.Material.prototype.dispose = origMatDispose;
    }
    console.log('✓ Test 3: onBeforeCompile molten veins, uNovaHeat escalation & clean dispose verified');
  }

  // ------------------------------------------------------------------
  // Test 4: 9 States, Zero A/T-Pose Spawn, 0.15s Crossfade & 3-Phase Cast Curves
  // ------------------------------------------------------------------
  {
    const rig = new BalgorathRig();
    const ctrl = new BalgorathAnimationController(rig.bundle, rig);
    const restQuat = new THREE.Quaternion(); // identity rest in balgorath.glb

    assert.equal(ctrl.getState(), 'idle', 'Enters imposing idle on frame 0');
    assert.ok(
      rig.bundle.bones.leftArm!.quaternion.angleTo(restQuat) > 0.15,
      'Poses out of raw bind pose immediately on spawn'
    );

    // Smooth ~0.15s crossfade verification (idle -> walk_stomp)
    const walkInput = makeBossInput({ state: 'chase', vx: 0, vz: 3.3 });
    ctrl.update(0.05, walkInput);
    assert.equal(ctrl.getState(), 'walk_stomp');
    assert.ok(
      ctrl.getTransitionProgress() > 0 && ctrl.getTransitionProgress() < 1,
      `Mid-crossfade at 0.05s / ${BALGORATH_CROSSFADE_DURATION}s`
    );
    ctrl.update(BALGORATH_CROSSFADE_DURATION, walkInput);
    assert.equal(ctrl.getTransitionProgress(), 1, 'Crossfade completes cleanly after 0.15s');

    // 3-phase Molten Fissure: overhead lift (~0.35s) -> ground slam (~0.70s)
    for (let i = 0; i < 7; i++) {
      ctrl.update(0.05, makeBossInput({ state: 'attack', activeAbility: 'molten_fissure' }));
    }
    assert.equal(ctrl.getState(), 'cast_molten_fissure');
    const liftY = rig.bundle.bones.hips!.position.y;
    const liftArmQuat = rig.bundle.bones.rightArm!.quaternion.clone();
    for (let i = 0; i < 7; i++) {
      ctrl.update(0.05, makeBossInput({ state: 'attack', activeAbility: 'molten_fissure' }));
    }
    const slamY = rig.bundle.bones.hips!.position.y;
    const slamArmQuat = rig.bundle.bones.rightArm!.quaternion.clone();
    assert.ok(
      liftY - slamY > 0.45 && liftArmQuat.angleTo(slamArmQuat) > 0.8,
      `Molten Fissure executes lift (${liftY.toFixed(2)}) -> slam (${slamY.toFixed(2)})`
    );

    // 3-phase Cinder-Lash: coil back (~0.35s) -> explosive forward whip snap (~0.75s)
    ctrl.update(0.05, makeBossInput({ state: 'idle' }));
    for (let i = 0; i < 7; i++) {
      ctrl.update(0.05, makeBossInput({ state: 'attack', activeAbility: 'cinder_lash_pull' }));
    }
    assert.equal(ctrl.getState(), 'cast_cinder_lash');
    const coilArmQuat = rig.bundle.bones.rightArm!.quaternion.clone();
    for (let i = 0; i < 8; i++) {
      ctrl.update(0.05, makeBossInput({ state: 'attack', activeAbility: 'cinder_lash_pull' }));
    }
    const snapArmQuat = rig.bundle.bones.rightArm!.quaternion.clone();
    assert.ok(
      coilArmQuat.angleTo(snapArmQuat) > 0.5,
      'Cinder-Lash executes clear coil -> whip-crack arc'
    );

    // 3-phase Superheated Nova: inward crucible charge (~0.45s) -> outward wing/jaw eruption (~1.05s)
    ctrl.update(0.05, makeBossInput({ state: 'idle' }));
    for (let i = 0; i < 9; i++) {
      ctrl.update(0.05, makeBossInput({ state: 'attack', activeAbility: 'superheated_nova', novaRampStacks: 2 }));
    }
    assert.equal(ctrl.getState(), 'cast_superheated_nova');
    const chargeWingQuat = rig.bundle.bones.wingL!.quaternion.clone();
    for (let i = 0; i < 12; i++) {
      ctrl.update(0.05, makeBossInput({ state: 'attack', activeAbility: 'superheated_nova', novaRampStacks: 2 }));
    }
    const flareWingQuat = rig.bundle.bones.wingL!.quaternion.clone();
    assert.ok(
      chargeWingQuat.angleTo(flareWingQuat) > 0.5,
      'Superheated Nova flares wings wide on detonation'
    );

    // Sweep all 9 BalgorathAnimState values and verify finite unit quaternions
    const allStates: Array<{ state: BalgorathAnimState; input: BalgorathSyncInput }> = [
      { state: 'spawn_breach', input: makeBossInput({ state: 'spawning' }) },
      { state: 'idle', input: makeBossInput({ state: 'idle' }) },
      { state: 'walk_stomp', input: makeBossInput({ state: 'chase', vx: 2.0, vz: 2.5 }) },
      { state: 'attack_cleave', input: makeBossInput({ state: 'attack', activeAbility: 'cleave' }) },
      { state: 'cast_cinder_lash', input: makeBossInput({ telegraphKind: 'boss_cinder_lash' }) },
      { state: 'cast_molten_fissure', input: makeBossInput({ telegraphKind: 'boss_molten_fissure' }) },
      { state: 'cast_superheated_nova', input: makeBossInput({ telegraphKind: 'boss_superheated_nova' }) },
      { state: 'hit', input: makeBossInput({ hitFlash: true }) },
      { state: 'die', input: makeBossInput({ hp: 0 }) },
    ];

    for (const entry of allStates) {
      for (let i = 0; i < 12; i++) {
        ctrl.update(0.05, entry.input);
        assert.equal(ctrl.getState(), entry.state);
        assertFiniteSkeleton(rig.bundle.allBones, `state-${entry.state}-${i}`);
      }
    }

    assert.ok(
      rig.bundle.bones.hips!.position.y < 0.9,
      `Die collapse lowers Hips to Crucible floor (got ${rig.bundle.bones.hips!.position.y.toFixed(2)})`
    );

    // Clip-based auto-promotion verification
    const allClips = [
      'Spawn_Breach',
      'Idle',
      'Walk_Stomp',
      'Attack_Cleave',
      'Cast_Cinder_Lash',
      'Cast_Molten_Fissure',
      'Cast_Superheated_Nova',
      'Hit',
      'Die',
    ].map((name) => new THREE.AnimationClip(name, 1.0, []));
    assert.equal(detectBalgorathAnimationMode(allClips), 'clip-based');
    assert.equal(
      detectBalgorathAnimationMode(allClips.filter((c) => c.name !== 'Cast_Superheated_Nova')),
      'procedural-rig'
    );

    rig.dispose();
    console.log('✓ Test 4: All 9 states, 0.15s crossfade, 3-phase cast curves & clip auto-promotion verified');
  }

  // ------------------------------------------------------------------
  // Test 5: 3 Terry Pratchett Deadpan Idles, RigCues & Immediate Cancellation
  // ------------------------------------------------------------------
  {
    const rig = new BalgorathRig();
    const ctrl = new BalgorathAnimationController(rig.bundle, rig);
    const idleInput = makeBossInput({ state: 'idle', novaRampStacks: 0 });

    const observed: BalgorathIdleFidgetId[] = [];
    let sawEmberCoughSparks = false;
    let sawSootBrushAsh = false;
    let sawOverheatedStretchHeatPulse = false;

    for (let step = 0; step < 640; step++) {
      ctrl.update(0.05, idleInput);
      assertFiniteSkeleton(rig.bundle.allBones, `fidget-${step}`);

      const active = ctrl.getActiveIdleFidget();
      if (active && observed[observed.length - 1] !== active) {
        observed.push(active);
      }

      if (active === 'ember_cough' && rig.mouthSparkPoints.visible) {
        sawEmberCoughSparks = true;
      } else if (active === 'soot_brush_off' && rig.ashPoints.visible) {
        sawSootBrushAsh = true;
      } else if (active === 'overheated_stretch' && rig.getNovaHeat() > 0.2) {
        sawOverheatedStretchHeatPulse = true;
      }
    }

    assert.deepEqual(
      observed.slice(0, 3),
      [...BALGORATH_IDLE_FIDGET_ORDER],
      'Cycles deterministically through all 3 Terry Pratchett Balrog deadpan idles'
    );
    assert.equal(Object.keys(BALGORATH_IDLE_FIDGET_DURATIONS).length, 3);
    assert.ok(ctrl.getCompletedIdleFidgetCount() >= 3);
    assert.equal(sawEmberCoughSparks, true, 'Ember Cough belches polite sparks from mouthAnchor');
    assert.equal(sawSootBrushAsh, true, 'Soot Brush-Off triggers ash puff while brushing shoulder');
    assert.equal(sawOverheatedStretchHeatPulse, true, 'Overheated Stretch pulses uNovaHeat furnace flare');

    // Immediate cancellation on combat / movement / hit
    const enterAnyFidget = () => {
      ctrl.setPreviewMode(true);
      ctrl.resetIdleFidgetTimer();
      for (let i = 0; i < 50; i++) {
        ctrl.update(0.05, idleInput);
        if (ctrl.getActiveIdleFidget() !== null) return;
      }
      assert.fail('Expected Balgorath comedic idle to activate');
    };

    enterAnyFidget();
    ctrl.update(0.05, makeBossInput({ state: 'chase', vx: 3.3, vz: 0 }));
    assert.equal(ctrl.getState(), 'walk_stomp');
    assert.equal(ctrl.getActiveIdleFidget(), null, 'Movement immediately cancels idle fidget');

    ctrl.update(0.2, idleInput);
    enterAnyFidget();
    ctrl.update(0.05, makeBossInput({ state: 'attack', activeAbility: 'cinder_lash_pull' }));
    assert.equal(ctrl.getState(), 'cast_cinder_lash');
    assert.equal(ctrl.getActiveIdleFidget(), null, 'Combat cast immediately cancels idle fidget');

    ctrl.update(0.2, idleInput);
    enterAnyFidget();
    ctrl.update(0.05, makeBossInput({ hitFlash: true }));
    assert.equal(ctrl.getState(), 'hit');
    assert.equal(ctrl.getActiveIdleFidget(), null, 'Hit immediately cancels idle fidget');

    rig.dispose();
    console.log('✓ Test 5: 3 Terry Pratchett deadpan idles, cues & immediate combat/move cancel verified');
  }

  // ------------------------------------------------------------------
  // Test 6: BossVfx_Balgorath Custom GLSL Shaders, Update Loops & Full Dispose
  // ------------------------------------------------------------------
  {
    const shaders = [
      createMoltenFissureGroundMaterial(),
      createMoltenFissureGroundMaterial({ stripMode: true }),
      createCinderLashWhipMaterial(),
      createCinderLashTelegraphMaterial(),
      createSuperheatedNovaShockwaveMaterial(),
      createSuperheatedNovaDomeMaterial(),
    ];
    for (const mat of shaders) {
      assert.ok(mat.fragmentShader.includes('smoothstep'), 'Custom GLSL uses feathered smoothstep');
      assert.ok(mat.fragmentShader.includes('discard'), 'Custom GLSL discards outside feathered boundary');
      mat.dispose();
    }

    const fissure = new MoltenFissureFX(2, -3, 0.4, 2.2, 9.0, 1.0);
    const lash = new CinderLashFX(
      new THREE.Vector3(-2.4, 2.1, 0.4),
      new THREE.Vector3(0, 0.5, 11.0),
      0.7,
      0.6
    );
    const nova = new SuperheatedNovaFX(0, 0, 11.0, 4);

    // Step through full lifecycles verifying finite buffers and clean expiry
    let fissureSteps = 0;
    while (fissure.update(0.1)) fissureSteps++;
    assert.ok(fissureSteps >= 8 && fissureSteps <= 12);

    let lashSteps = 0;
    const liveOrigin = new THREE.Vector3(-2.2, 2.2, 0.6);
    while (lash.update(0.08, liveOrigin)) lashSteps++;
    assert.ok(lashSteps >= 7 && lashSteps <= 11);

    let novaSteps = 0;
    while (nova.update(0.1)) novaSteps++;
    assert.ok(novaSteps >= 8 && novaSteps <= 12);

    for (const fx of [fissure, lash, nova]) {
      fx.root.traverse((obj) => {
        const mesh = obj as THREE.Mesh | THREE.Points;
        if (mesh.geometry) {
          const pos = mesh.geometry.getAttribute('position');
          if (pos) {
            for (let i = 0; i < pos.count; i++) {
              assert.ok(
                Number.isFinite(pos.getX(i)) &&
                  Number.isFinite(pos.getY(i)) &&
                  Number.isFinite(pos.getZ(i)),
                `${fx.root.name} vertex ${i} must be finite`
              );
            }
          }
        }
      });
    }

    // Verify full .dispose() of all geometries & materials across all 3 VFX classes
    let vfxDisposed = 0;
    const origGeoDispose = THREE.BufferGeometry.prototype.dispose;
    const origMatDispose = THREE.Material.prototype.dispose;
    THREE.BufferGeometry.prototype.dispose = function () {
      vfxDisposed++;
      return origGeoDispose.call(this);
    };
    THREE.Material.prototype.dispose = function () {
      vfxDisposed++;
      return origMatDispose.call(this);
    };
    try {
      fissure.dispose();
      lash.dispose();
      nova.dispose();
      assert.equal(fissure.isDisposed(), true);
      assert.equal(lash.isDisposed(), true);
      assert.equal(nova.isDisposed(), true);
      // 2 geos + 2 mats (fissure), 2 geos + 2 mats (lash), 3 geos + 3 mats (nova) = 14
      assert.ok(vfxDisposed >= 14, `Expected >=14 geometry/material disposals, got ${vfxDisposed}`);
    } finally {
      THREE.BufferGeometry.prototype.dispose = origGeoDispose;
      THREE.Material.prototype.dispose = origMatDispose;
    }

    console.log('✓ Test 6: BossVfx_Balgorath GLSL shaders, finite updates & full dispose verified');
  }

  console.log('ALL 6 DETERMINISTIC BALGORATH RIG, SHADER, ANIMATION, IDLE & VFX TESTS PASSED!');
}

runBalgorathRigTests();
