import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { WORLD_BOSSES } from '../../../../shared/worldBosses';
import { WORLD_BOSS_MODEL_URLS, normalizeBoneName } from '../AssetManager';
import {
  BRINEMANTLE_BONE_NAMES,
  BRINEMANTLE_NAMEPLATE_Y,
  BRINEMANTLE_TARGET_HEIGHT,
  BrinemantleRig,
  buildProceduralBrinemantleModel,
  createBrinemantleBundle,
  detectBrinemantleAnimationMode,
} from '../BrinemantleRig';
import {
  BRINEMANTLE_CROSSFADE_DURATION,
  BRINEMANTLE_IDLE_FIDGET_DURATIONS,
  BRINEMANTLE_IDLE_FIDGET_ORDER,
  BrinemantleAnimState,
  BrinemantleAnimationController,
  BrinemantleIdleFidgetId,
  BrinemantleSyncInput,
} from '../BrinemantleAnimationController';
import {
  BrinemantleBrinyMistBurstFX,
  BrinemantleKelpTendrilSurgeFX,
  BrinemantleScepterCleaveArcFX,
  BrinemantleTidalRingFX,
  TransientBrinemantleVfx,
} from '../BossVfx_Brinemantle';

function makeInput(overrides: Partial<BrinemantleSyncInput> = {}): BrinemantleSyncInput {
  return {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 3550,
    aimAngle: 0,
    ...overrides,
  };
}

function assertFiniteRig(bones: THREE.Bone[], label: string): void {
  for (const b of bones) {
    assert.ok(
      Number.isFinite(b.quaternion.x) &&
        Number.isFinite(b.quaternion.y) &&
        Number.isFinite(b.quaternion.z) &&
        Number.isFinite(b.quaternion.w) &&
        Math.abs(b.quaternion.length() - 1) < 0.01,
      `${label}: bone ${b.name} quaternion must be finite and unit-length`
    );
    assert.ok(
      Number.isFinite(b.position.x) &&
        Number.isFinite(b.position.y) &&
        Number.isFinite(b.position.z),
      `${label}: bone ${b.name} position must be finite`
    );
  }
}

function runBrinemantleRigTests(): void {
  console.log('=== Emperor Brinemantle the Sodden — Skeletal Rig, Wet-Moss Shader, Animation & VFX Tests ===');

  // ------------------------------------------------------------------
  // Test 1: GLB Header Integrity, Bounds (4.50, y=0, +Z) & Exact 23 Bones
  // ------------------------------------------------------------------
  {
    const glbPath = path.resolve(process.cwd(), 'client/public/models/bosses/brinemantle.glb');
    assert.equal(fs.existsSync(glbPath), true, 'T1: client/public/models/bosses/brinemantle.glb must exist');

    const buf = fs.readFileSync(glbPath);
    assert.equal(buf.subarray(0, 4).toString('utf8'), 'glTF', 'T1: Valid glTF binary header');
    assert.equal(buf.readUInt32LE(4), 2, 'T1: glTF version 2');
    assert.equal(buf.readUInt32LE(8), buf.byteLength, 'T1: Declared length matches file byteLength');

    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
    assert.ok(Array.isArray(gltf.skins) && gltf.skins.length >= 1, 'T1: Skin present in brinemantle.glb');

    const jointNames: string[] = gltf.skins[0].joints.map((idx: number) => gltf.nodes[idx].name || '');
    assert.equal(jointNames.length, 23, 'T1: brinemantle.glb must contain exact 23 joints');
    assert.deepEqual(
      jointNames,
      [...BRINEMANTLE_BONE_NAMES],
      'T1: brinemantle.glb joint names must match exact 23 exported bone names'
    );

    // Facing +Z check via Jaw forward translation and centered/grounded bounds
    const jawNode = (gltf.nodes || []).find((n: { name?: string }) => n.name === 'Jaw');
    assert.ok(jawNode && jawNode.translation[2] > 0.15, 'T1: brinemantle.glb faces +Z (Jaw forward offset > 0.15)');

    const posAcc = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
    const minY = posAcc.min[1];
    const maxY = posAcc.max[1];
    const height = maxY - minY;
    assert.ok(Math.abs(minY) < 0.001, `T1: Grounded min.y === 0 (got ${minY})`);
    assert.ok(Math.abs(height - 4.5) < 0.01, `T1: Height === 4.50 (got ${height})`);
    assert.ok(
      Math.abs(posAcc.min[0] + posAcc.max[0]) < 0.01 && Math.abs(posAcc.min[2] + posAcc.max[2]) < 0.01,
      'T1: Centered XZ bounds'
    );

    assert.equal(WORLD_BOSS_MODEL_URLS.brinemantle, '/models/bosses/brinemantle.glb');
    assert.equal(WORLD_BOSSES.brinemantle.visual.modelHeight, BRINEMANTLE_TARGET_HEIGHT);
    console.log('✓ Test 1: GLB header, 4.50 height, +Z facing & exact 23 bones verified');
  }

  // ------------------------------------------------------------------
  // Test 2: Headless Fallback Bundle, Sockets, Wet-Moss Shader Hook & Dispose
  // ------------------------------------------------------------------
  {
    // Missing required bones must throw cleanly
    const brokenGroup = new THREE.Group();
    const onlyRoot = new THREE.Bone();
    onlyRoot.name = 'Root';
    brokenGroup.add(onlyRoot);
    assert.throws(
      () => new BrinemantleRig(brokenGroup),
      /Missing required skeleton bones/,
      'T2: Refuses incomplete skeleton without root-mesh socket workaround'
    );

    const bundle = createBrinemantleBundle(null);
    assert.equal(bundle.isProceduralFallback, true);
    assert.equal(bundle.boneCount, 23, 'T2: Procedural fallback builds all 23 bones');
    assert.ok(
      Math.abs(bundle.normalizedHeight - BRINEMANTLE_TARGET_HEIGHT) < 0.01,
      `T2: Normalized height is ${BRINEMANTLE_TARGET_HEIGHT} (got ${bundle.normalizedHeight.toFixed(3)})`
    );
    assert.ok(Math.abs(bundle.boundingBox.min.y) < 0.005, 'T2: Grounded min.y === 0');

    for (const expectedName of BRINEMANTLE_BONE_NAMES) {
      assert.ok(
        bundle.allBones.some((b) => normalizeBoneName(b.name) === normalizeBoneName(expectedName)),
        `T2: Fallback skeleton contains bone ${expectedName}`
      );
    }

    assert.equal(bundle.wetMossHandles.length, 1);
    const mossHandle = bundle.wetMossHandles[0];
    assert.equal(mossHandle.material.customProgramCacheKey(), 'brinemantle-wet-moss-kelp-v1');
    assert.ok(mossHandle.material.map!.anisotropy >= 8, 'T2: Unified anisotropic filtering (>= 8)');

    const rig = new BrinemantleRig(bundle);
    assert.equal(rig.crownAnchor.parent, bundle.bones.head, 'T2: crownAnchor mounted on Head');
    assert.equal(rig.rightHandSocket.parent, bundle.bones.rightHand, 'T2: rightHandSocket mounted on RightHand');
    assert.equal(rig.leftHandSocket.parent, bundle.bones.leftHand, 'T2: leftHandSocket mounted on LeftHand');
    assert.equal(rig.torsoAnchor.parent, bundle.bones.spine2, 'T2: torsoAnchor mounted on Spine2');
    assert.equal(rig.capeAnchor.parent, bundle.bones.cape, 'T2: capeAnchor mounted on Cape');

    const crownWorld = new THREE.Vector3();
    rig.getCrownWorldPosition(crownWorld);
    assert.ok(
      crownWorld.y > 4.2 && crownWorld.y < BRINEMANTLE_NAMEPLATE_Y - 0.5,
      `T2: crownAnchor worldY (${crownWorld.y.toFixed(2)}) sits at imperial crown below nameplate (${BRINEMANTLE_NAMEPLATE_Y})`
    );

    // Rigid rotation tracking for hand sockets
    const handA = new THREE.Vector3();
    const handB = new THREE.Vector3();
    bundle.root.position.set(10, 0, -5);
    bundle.root.rotation.y = 0;
    bundle.root.updateMatrixWorld(true);
    rig.getHandWorldPosition('right', handA);
    bundle.root.rotation.y = Math.PI / 2;
    bundle.root.updateMatrixWorld(true);
    rig.getHandWorldPosition('right', handB);
    assert.ok(handA.distanceTo(handB) > 1.0, 'T2: Hand sockets rotate rigidly with skeleton');

    // Uniform update & clean dispose
    rig.setWetMossImmediate(0.95, 0.85);
    assert.equal(mossHandle.uniforms.uWetness.value, 0.95);
    assert.equal(mossHandle.uniforms.uKelpPulse.value, 0.85);

    rig.dispose();
    assert.notEqual(
      mossHandle.material.customProgramCacheKey(),
      'brinemantle-wet-moss-kelp-v1',
      'T2: dispose() cleanly restores customProgramCacheKey'
    );
    console.log('✓ Test 2: Headless 23-bone bundle, sockets, wet-moss shader hook & dispose verified');
  }

  // ------------------------------------------------------------------
  // Test 3: Real THREE.Object3D GLB-Style Binding & Clip Auto-Promotion
  // ------------------------------------------------------------------
  {
    const { modelRoot } = buildProceduralBrinemantleModel();
    const glbStyleRig = new BrinemantleRig(modelRoot);
    assert.equal(glbStyleRig.bundle.isProceduralFallback, false, 'T3: Passing THREE.Object3D uses external model path');
    assert.equal(glbStyleRig.bundle.boneCount, 23, 'T3: External THREE.Object3D binds all 23 bones');
    assert.equal(glbStyleRig.bundle.wetMossHandles.length, 1, 'T3: External model gets wet-moss onBeforeCompile hook');
    glbStyleRig.dispose();

    const fullClips = [
      'Spawn_Rise',
      'Idle',
      'Walk_Lumber',
      'Attack_Scepter_Cleave',
      'Cast_Tidal_Court',
      'Cast_Undertow',
      'Hit',
      'Die',
    ].map((name) => new THREE.AnimationClip(name, 1.0, []));
    assert.equal(detectBrinemantleAnimationMode(fullClips), 'clip-based', 'T3: Promotes to clip-based when core clips exist');

    const fidgetOnlyClips = ['Idle_Fidget_Crown_Drain', 'Walk_Lumber'].map(
      (name) => new THREE.AnimationClip(name, 1.0, [])
    );
    assert.equal(
      detectBrinemantleAnimationMode(fidgetOnlyClips),
      'procedural-rig',
      'T3: Fidget clips alone do not falsely satisfy base Idle clip requirement'
    );
    console.log('✓ Test 3: External THREE.Object3D binding & clip auto-promotion verified');
  }

  // ------------------------------------------------------------------
  // Test 4: Non-Bind Idle Spawn, 0.15s Crossfade & 8-Way Lumber Gait
  // ------------------------------------------------------------------
  {
    const bundle = createBrinemantleBundle(null);
    const rig = new BrinemantleRig(bundle);
    const ctrl = new BrinemantleAnimationController(bundle, rig);

    assert.equal(ctrl.getState(), 'idle', 'T4: Enters idle immediately on construction');
    const identity = new THREE.Quaternion();
    assert.ok(
      bundle.bones.rightArm!.quaternion.angleTo(identity) > 0.15 &&
        bundle.bones.cape!.quaternion.angleTo(identity) > 0.05,
      'T4: Immediately posed out of raw identity bind pose on frame 0'
    );

    const walkInput = makeInput({ animState: 'walk_lumber', vx: 0, vz: 3.1 });
    ctrl.update(0.05, walkInput);
    assert.equal(ctrl.getState(), 'walk_lumber');
    assert.ok(
      ctrl.getTransitionProgress() > 0 && ctrl.getTransitionProgress() < 1,
      `T4: Mid-crossfade at 0.05s of ${BRINEMANTLE_CROSSFADE_DURATION}s`
    );
    ctrl.update(BRINEMANTLE_CROSSFADE_DURATION, walkInput);
    assert.equal(ctrl.getTransitionProgress(), 1, 'T4: Crossfade finishes cleanly at 0.15s');

    const sampleDir = (vx: number, vz: number, expected: string) => {
      for (let i = 0; i < 16; i++) {
        ctrl.update(0.02, makeInput({ animState: 'walk_lumber', vx, vz, aimAngle: 0 }));
      }
      assert.equal(ctrl.getLocomotionDirection(), expected);
      assertFiniteRig(bundle.allBones, `walk-${expected}`);
      return {
        hips: bundle.bones.hips!.quaternion.clone(),
        spine: bundle.bones.spine!.quaternion.clone(),
      };
    };

    const fwd = sampleDir(0, 3.1, 'run_forward');
    const strafeL = sampleDir(3.1, 0, 'strafe_left');
    const strafeR = sampleDir(-3.1, 0, 'strafe_right');
    const back = sampleDir(0, -3.1, 'backpedal');
    assert.ok(
      strafeL.hips.angleTo(strafeR.hips) > 0.15 && fwd.spine.angleTo(back.spine) > 0.05,
      'T4: 8-way lumbering gait distinguishes forward, strafes, and backpedal'
    );
    rig.dispose();
    console.log('✓ Test 4: Immediate posed idle, 0.15s crossfade & 8-way lumbering gait verified');
  }

  // ------------------------------------------------------------------
  // Test 5: All 8 States, 3-Phase Attack/Cast Curves, Enemy Sync & NaN Sweep
  // ------------------------------------------------------------------
  {
    const bundle = createBrinemantleBundle(null);
    const rig = new BrinemantleRig(bundle);
    const ctrl = new BrinemantleAnimationController(bundle, rig);
    const mossHandle = bundle.wetMossHandles[0];

    // 1. spawn_rise: rises from sunken depth
    ctrl.update(0.15, makeInput({ enemyState: 'spawning' }));
    assert.equal(ctrl.getState(), 'spawn_rise');
    const startY = bundle.bones.hips!.position.y;
    for (let i = 0; i < 20; i++) {
      ctrl.update(0.06, makeInput({ enemyState: 'spawning' }));
    }
    const risenY = bundle.bones.hips!.position.y;
    assert.ok(risenY - startY > 0.8, `T5: spawn_rise lifts hips upward (start=${startY.toFixed(2)}, end=${risenY.toFixed(2)})`);

    // 2. attack_scepter_cleave: 3-phase anticipation -> sweeping cleave release -> follow-through
    ctrl.update(0.2, makeInput({ animState: 'attack_scepter_cleave' }));
    const windupArm = bundle.bones.rightArm!.quaternion.clone();
    for (let i = 0; i < 8; i++) {
      ctrl.update(0.05, makeInput({ animState: 'attack_scepter_cleave' })); // ~0.6s into release
    }
    const releaseArm = bundle.bones.rightArm!.quaternion.clone();
    assert.ok(
      windupArm.angleTo(releaseArm) > 0.6,
      'T5: attack_scepter_cleave executes distinct windup -> sweeping cleave release'
    );

    // 3. cast_tidal_court: telegraphKind mapping + kelp-pulse & spore/drip surge
    ctrl.update(0.2, makeInput({ telegraphKind: 'tidal_edict' }));
    assert.equal(ctrl.getState(), 'cast_tidal_court');
    for (let i = 0; i < 10; i++) {
      ctrl.update(0.05, makeInput({ telegraphKind: 'tidal_edict' }));
    }
    assert.ok(mossHandle.uniforms.uKelpPulse.value > 0.65, 'T5: cast_tidal_court surges uKelpPulse');
    assert.equal(rig.sporeCloudPoints.visible, true, 'T5: cast_tidal_court activates spore/mist emitter');

    // 4. cast_undertow: telegraphKind drowned_grasp mapping
    ctrl.update(0.2, makeInput({ telegraphKind: 'drowned_grasp' }));
    assert.equal(ctrl.getState(), 'cast_undertow');
    for (let i = 0; i < 8; i++) {
      ctrl.update(0.05, makeInput({ telegraphKind: 'drowned_grasp' }));
    }
    assert.ok(mossHandle.uniforms.uKelpPulse.value > 0.65, 'T5: cast_undertow surges uKelpPulse');

    // 5. die & respawn reset
    for (let i = 0; i < 20; i++) {
      ctrl.update(0.05, makeInput({ hp: 0 }));
    }
    assert.equal(ctrl.getState(), 'die');
    assert.ok(bundle.bones.hips!.position.y < 0.45, 'T5: die collapses hips toward floor');
    assert.equal(rig.sporeCloudPoints.visible, false, 'T5: particles hidden when dead');

    ctrl.update(0.2, makeInput({ hp: 3550 }));
    assert.equal(ctrl.getState(), 'idle');
    assert.ok(bundle.bones.hips!.position.y > 1.7, 'T5: Respawn restores upright hips posture');

    // Sweep every single one of the 8 states and verify finite unit quaternions
    const allStates: Array<{ state: BrinemantleAnimState; input: BrinemantleSyncInput }> = [
      { state: 'spawn_rise', input: makeInput({ animState: 'spawn_rise' }) },
      { state: 'idle', input: makeInput({ animState: 'idle' }) },
      { state: 'walk_lumber', input: makeInput({ animState: 'walk_lumber', vx: 2.2, vz: 2.2 }) },
      { state: 'attack_scepter_cleave', input: makeInput({ animState: 'attack_scepter_cleave' }) },
      { state: 'cast_tidal_court', input: makeInput({ animState: 'cast_tidal_court' }) },
      { state: 'cast_undertow', input: makeInput({ animState: 'cast_undertow' }) },
      { state: 'hit', input: makeInput({ animState: 'hit' }) },
      { state: 'die', input: makeInput({ animState: 'die', hp: 0 }) },
    ];
    for (const entry of allStates) {
      for (let i = 0; i < 10; i++) {
        ctrl.update(0.05, entry.input);
        assert.equal(ctrl.getState(), entry.state);
        assertFiniteRig(bundle.allBones, `sweep-${entry.state}-${i}`);
      }
    }

    rig.dispose();
    console.log('✓ Test 5: All 8 states, 3-phase attack/cast curves, EnemyState mapping & NaN sweep verified');
  }

  // ------------------------------------------------------------------
  // Test 6: 3 Terry Pratchett Deadpan Idles & Immediate Combat/Move Cancel
  // ------------------------------------------------------------------
  {
    const bundle = createBrinemantleBundle(null);
    const rig = new BrinemantleRig(bundle);
    const ctrl = new BrinemantleAnimationController(bundle, rig);
    const idleInput = makeInput({ animState: 'idle' });

    // Stays composed for first ~4s in gameplay mode
    for (let i = 0; i < 78; i++) {
      ctrl.update(0.05, idleInput); // 3.9s
    }
    assert.equal(ctrl.getActiveIdleFidget(), null, 'T6: No idle fidget triggers before ~4.2s stillness');

    const observed: BrinemantleIdleFidgetId[] = [];
    let sawCrownDrainHalo = false;
    let sawCrownHeadTilt = false;
    let sawBarnacleFlickSpores = false;
    let sawDampDecreeSagDip = false;
    let sawDampDecreeSpores = false;

    const restHeadQuat = bundle.bones.head!.quaternion.clone();

    for (let step = 0; step < 620; step++) {
      ctrl.update(0.05, idleInput);
      assertFiniteRig(bundle.allBones, `idle-fidget-${step}`);

      const active = ctrl.getActiveIdleFidget();
      if (active && observed[observed.length - 1] !== active) {
        observed.push(active);
      }

      if (active === 'soggy_crown_drain') {
        if (rig.crownDripRing.visible && rig.seawaterDripPoints.visible) {
          sawCrownDrainHalo = true;
        }
        if (bundle.bones.head!.quaternion.angleTo(restHeadQuat) > 0.22) {
          sawCrownHeadTilt = true;
        }
      } else if (active === 'barnacle_inspection') {
        if (rig.sporeCloudPoints.visible) {
          sawBarnacleFlickSpores = true;
        }
      } else if (active === 'damp_decree') {
        if (bundle.bones.hips!.position.y < 1.8) {
          sawDampDecreeSagDip = true;
        }
        if (rig.sporeCloudPoints.visible) {
          sawDampDecreeSpores = true;
        }
      }
    }

    assert.deepEqual(
      observed.slice(0, 3),
      [...BRINEMANTLE_IDLE_FIDGET_ORDER],
      'T6: Cycles deterministically through all 3 Terry Pratchett deadpan idles'
    );
    assert.equal(Object.keys(BRINEMANTLE_IDLE_FIDGET_DURATIONS).length, 3);
    assert.ok(ctrl.getCompletedIdleFidgetCount() >= 3, 'T6: All 3 deadpan idles complete cleanly');
    assert.equal(sawCrownDrainHalo, true, 'T6: Soggy Crown Drain emits crownAnchor drip burst');
    assert.equal(sawCrownHeadTilt, true, 'T6: Soggy Crown Drain visibly tilts crown/head sideways');
    assert.equal(sawBarnacleFlickSpores, true, 'T6: Barnacle Inspection flicks off spore puff');
    assert.equal(sawDampDecreeSagDip, true, 'T6: Damp Decree wet-cloak sag dips shoulders/hips');
    assert.equal(sawDampDecreeSpores, true, 'T6: Damp Decree wet-cloak sag puffs damp spores');

    // Immediate cancellation tests
    const enterFidget = () => {
      ctrl.setPreviewMode(true);
      ctrl.resetIdleFidgetTimer();
      for (let i = 0; i < 55; i++) {
        ctrl.update(0.05, idleInput);
        if (ctrl.getActiveIdleFidget() !== null) return;
      }
      assert.fail('Expected idle fidget to activate in preview mode');
    };

    enterFidget();
    ctrl.update(0.05, makeInput({ animState: 'walk_lumber', vx: 0, vz: 3.1 }));
    assert.equal(ctrl.getState(), 'walk_lumber');
    assert.equal(ctrl.getActiveIdleFidget(), null, 'T6: Movement cancels idle fidget immediately');
    assert.ok(ctrl.getTransitionProgress() > 0 && ctrl.getTransitionProgress() < 1);

    ctrl.update(0.2, idleInput);
    enterFidget();
    ctrl.update(0.05, makeInput({ animState: 'attack_scepter_cleave' }));
    assert.equal(ctrl.getState(), 'attack_scepter_cleave');
    assert.equal(ctrl.getActiveIdleFidget(), null, 'T6: Scepter cleave cancels idle fidget immediately');

    ctrl.update(0.2, idleInput);
    enterFidget();
    ctrl.update(0.05, makeInput({ animState: 'cast_tidal_court' }));
    assert.equal(ctrl.getState(), 'cast_tidal_court');
    assert.equal(ctrl.getActiveIdleFidget(), null, 'T6: Tidal Court cast cancels idle fidget immediately');

    ctrl.update(0.2, idleInput);
    enterFidget();
    ctrl.update(0.05, makeInput({ animState: 'hit' }));
    assert.equal(ctrl.getState(), 'hit');
    assert.equal(ctrl.getActiveIdleFidget(), null, 'T6: Hit cancels idle fidget immediately');

    rig.dispose();
    console.log('✓ Test 6: All 3 Terry Pratchett deadpan idles & immediate combat/move cancellation verified');
  }

  // ------------------------------------------------------------------
  // Test 7: Custom GLSL Boss VFX (`BossVfx_Brinemantle.ts`) & Full `.dispose()`
  // ------------------------------------------------------------------
  {
    const fxInstances: TransientBrinemantleVfx[] = [
      new BrinemantleTidalRingFX(0, 0, 4.0, 0.8),
      new BrinemantleKelpTendrilSurgeFX(3, -2, 2.8, 1.0),
      new BrinemantleBrinyMistBurstFX(-2, 0.2, 4, 1.2, 0.7),
      new BrinemantleScepterCleaveArcFX(0, 1.1, 0, 0.5, 3.4),
    ];

    for (const fx of fxInstances) {
      let meshCount = 0;
      let shaderMatCount = 0;
      let disposedGeoCount = 0;
      let disposedMatCount = 0;
      const trackedGeos = new Set<THREE.BufferGeometry>();
      const trackedMats = new Set<THREE.Material>();

      fx.root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.Points).isPoints) {
          const renderable = obj as THREE.Mesh | THREE.Points;
          if ((obj as THREE.Mesh).isMesh) {
            meshCount++;
          }
          if (renderable.geometry && !trackedGeos.has(renderable.geometry)) {
            trackedGeos.add(renderable.geometry);
            const origGeoDispose = renderable.geometry.dispose.bind(renderable.geometry);
            renderable.geometry.dispose = () => {
              disposedGeoCount++;
              origGeoDispose();
            };
          }
          const mats = Array.isArray(renderable.material) ? renderable.material : [renderable.material];
          for (const mat of mats) {
            if (!mat) continue;
            if ((mat as THREE.ShaderMaterial).isShaderMaterial) {
              shaderMatCount++;
              assert.ok(
                (mat as THREE.ShaderMaterial).fragmentShader.includes('gl_FragColor'),
                `${fx.root.name}: ShaderMaterial must contain custom GLSL fragment shader`
              );
            }
            if (!trackedMats.has(mat)) {
              trackedMats.add(mat);
              const origMatDispose = mat.dispose.bind(mat);
              mat.dispose = () => {
                disposedMatCount++;
                origMatDispose();
              };
            }
          }
        }
      });

      assert.ok(meshCount >= 1, `${fx.root.name}: must contain at least one mesh`);
      assert.ok(shaderMatCount >= 1, `${fx.root.name}: must use custom GLSL ShaderMaterial (no flat solid circles)`);

      assert.equal(fx.update(0.1), true, `${fx.root.name}: active at t=0.1s`);
      let finished = false;
      for (let i = 0; i < 30; i++) {
        if (!fx.update(0.1)) {
          finished = true;
          break;
        }
      }
      assert.equal(finished, true, `${fx.root.name}: terminates cleanly once duration elapses`);

      fx.dispose();
      assert.equal(
        disposedGeoCount,
        trackedGeos.size,
        `${fx.root.name}: dispose() must dispose all ${trackedGeos.size} geometries`
      );
      assert.equal(
        disposedMatCount,
        trackedMats.size,
        `${fx.root.name}: dispose() must dispose all ${trackedMats.size} materials`
      );
    }
    console.log('✓ Test 7: Custom GLSL tidal ring, kelp-tendril surge, briny mist & full .dispose() verified');
  }

  console.log('ALL 7 DETERMINISTIC BRINEMANTLE RIG, GLB, ANIMATION, IDLE & GLSL VFX TESTS PASSED!');
}

runBrinemantleRigTests();
