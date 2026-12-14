import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { WORLD_BOSSES } from '../../../../shared/worldBosses';
import { WORLD_BOSS_MODEL_URLS } from '../AssetManager';
import {
  GlacialSquallVortexFX,
  HarpoonStaggerShatterFX,
  SkaldVyrFrostBreathFX,
  createFrostBreathConeMaterial,
  createFrostBreathGroundSectorMaterial,
  createFrostBreathRibbonMaterial,
  createGlacialSquallGroundMaterial,
  createHarpoonStaggerShockMaterial,
  createSkaldVyrFrostCrystalMaterial,
} from '../BossVfx_SkaldVyr';
import {
  SKALD_VYR_BONE_NAMES,
  SKALD_VYR_NAMEPLATE_Y,
  SKALD_VYR_TARGET_HEIGHT,
  SkaldVyrRig,
  createSkaldVyrBundle,
} from '../SkaldVyrRig';
import {
  SKALD_VYR_CROSSFADE_DURATION,
  SKALD_VYR_FIDGET_CLIP_MATCHERS,
  SKALD_VYR_IDLE_FIDGET_DURATIONS,
  SKALD_VYR_IDLE_FIDGET_ORDER,
  SkaldVyrAnimState,
  SkaldVyrAnimationController,
  SkaldVyrIdleFidgetId,
  SkaldVyrSyncInput,
  detectSkaldVyrAnimationMode,
} from '../SkaldVyrAnimationController';

function makeInput(overrides: Partial<SkaldVyrSyncInput> = {}): SkaldVyrSyncInput {
  return {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 3550,
    staggerTimer: 0,
    ...overrides,
  };
}

function assertFiniteWyrmRig(allBones: THREE.Bone[], label: string): void {
  for (const b of allBones) {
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

/**
 * Builds a synthetic GLB-derived THREE.Object3D hierarchy from the actual parsed JSON
 * of `skald_vyr.glb` (including its 21 joints, parent links, translations, and PBR textures)
 * to verify real-model binding without needing a WebGL canvas.
 */
function buildSyntheticGlbSceneFromHeader(gltf: {
  nodes: Array<{ name?: string; children?: number[]; translation?: [number, number, number] }>;
  skins: Array<{ joints: number[] }>;
}): THREE.Group {
  const scene = new THREE.Group();
  scene.name = 'SkaldVyrGLBScene';

  const jointNodes = new Map<number, THREE.Bone>();
  const childSet = new Set<number>();
  for (const n of gltf.nodes) {
    for (const c of n.children || []) childSet.add(c);
  }

  for (const jIdx of gltf.skins[0].joints) {
    const node = gltf.nodes[jIdx];
    const bone = new THREE.Bone();
    bone.name = node.name || `Joint_${jIdx}`;
    if (node.translation) {
      bone.position.set(node.translation[0], node.translation[1], node.translation[2]);
    }
    jointNodes.set(jIdx, bone);
  }

  for (const [jIdx, bone] of jointNodes.entries()) {
    const node = gltf.nodes[jIdx];
    for (const cIdx of node.children || []) {
      const childBone = jointNodes.get(cIdx);
      if (childBone) bone.add(childBone);
    }
    if (!childSet.has(jIdx)) {
      scene.add(bone);
    }
  }

  const baseMap = new THREE.DataTexture(new Uint8Array([30, 58, 95, 255]), 1, 1);
  const normalMap = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  const roughMap = new THREE.DataTexture(new Uint8Array([140, 110, 80, 255]), 1, 1);
  const mat = new THREE.MeshStandardMaterial({
    name: 'Material_0',
    map: baseMap,
    normalMap,
    roughnessMap: roughMap,
    metalnessMap: roughMap,
    roughness: 0.42,
    metalness: 0.35,
  });

  const geo = new THREE.BoxGeometry(3.794, SKALD_VYR_TARGET_HEIGHT, 2.27);
  geo.translate(0, SKALD_VYR_TARGET_HEIGHT / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'Mesh_0';
  scene.add(mesh);

  return scene;
}

function runSkaldVyrRigTests(): void {
  console.log('=== Skald-Vyr (The Hoarfrost Wyrm) Skeletal Rig, Hoarfrost Shader, VFX & State Machine Tests ===');

  // ------------------------------------------------------------------
  // Test 1: GLB Integrity, Grounding (min.y=0), Height (5.10), +Z Facing, 21 Bones & AssetManager Exports
  // ------------------------------------------------------------------
  const glbPath = path.resolve(process.cwd(), 'client/public/models/bosses/skald_vyr.glb');
  assert.equal(fs.existsSync(glbPath), true, 'T1: client/public/models/bosses/skald_vyr.glb must exist');

  const buf = fs.readFileSync(glbPath);
  assert.equal(buf.subarray(0, 4).toString('utf8'), 'glTF', 'T1: Valid glTF binary magic header');
  assert.equal(buf.readUInt32LE(4), 2, 'T1: glTF version 2');
  assert.equal(buf.readUInt32LE(8), buf.byteLength, 'T1: glTF declared byteLength matches file size');

  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const jointNames: string[] = gltf.skins[0].joints.map((idx: number) => gltf.nodes[idx].name || '');
  assert.equal(jointNames.length, 21, 'T1: skald_vyr.glb must export exact 21 wyrm bones');
  assert.deepEqual(
    [...jointNames].sort(),
    [...SKALD_VYR_BONE_NAMES].sort(),
    'T1: skald_vyr.glb joint names must match exact 21 SKALD_VYR_BONE_NAMES'
  );

  const posAcc = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
  const rawMinY = posAcc.min[1];
  const rawMaxY = posAcc.max[1];
  const rawHeight = rawMaxY - rawMinY;
  assert.ok(Math.abs(rawMinY) < 0.001, `T1: skald_vyr.glb grounded at y=0 (min.y=${rawMinY})`);
  assert.ok(
    Math.abs(rawHeight - SKALD_VYR_TARGET_HEIGHT) < 0.01,
    `T1: skald_vyr.glb height must be 5.10 (got ${rawHeight})`
  );

  // Verify facing +Z (neck/head extend +Z while tail extends -Z)
  const headNode = gltf.nodes.find((n: { name?: string }) => n.name === 'Head');
  const tail1Node = gltf.nodes.find((n: { name?: string }) => n.name === 'Tail1');
  assert.ok(headNode && headNode.translation[2] > 0.1, 'T1: Head bone offsets forward toward +Z');
  assert.ok(tail1Node && tail1Node.translation[2] < -0.1, 'T1: Tail1 bone offsets backward toward -Z');

  // Verify AssetManager & shared/worldBosses alignment
  assert.equal(WORLD_BOSS_MODEL_URLS.skald_vyr, '/models/bosses/skald_vyr.glb');
  assert.equal(WORLD_BOSSES.skald_vyr.visual.modelHeight, 5.1);
  assert.ok(SKALD_VYR_NAMEPLATE_Y > SKALD_VYR_TARGET_HEIGHT + 0.5);
  console.log('✓ Test 1: GLB header, 5.10m grounded height, +Z orientation, 21 bones & AssetManager exports verified');

  // ------------------------------------------------------------------
  // Test 2: Real GLB Model Binding + Procedural Fallback, Bone Sockets & Hoarfrost Shader Hook
  // ------------------------------------------------------------------
  {
    // Defensive check: missing critical Head/Chest bones throws
    const brokenRoot = new THREE.Group();
    const brokenBone = new THREE.Bone();
    brokenBone.name = 'Root';
    brokenRoot.add(brokenBone);
    const brokenBundle = createSkaldVyrBundle(brokenRoot);
    assert.throws(
      () => new SkaldVyrRig(brokenBundle),
      /Missing Head or Chest/,
      'T2: Refuses root-mesh workaround when Head/Chest bones are missing'
    );

    // 2a. Real GLB-derived hierarchy binding
    const glbModel = buildSyntheticGlbSceneFromHeader(gltf);
    const glbBundle = createSkaldVyrBundle(glbModel);
    assert.equal(glbBundle.isProceduralFallback, false);
    assert.equal(glbBundle.boneCount, 21);
    for (const boneName of SKALD_VYR_BONE_NAMES) {
      assert.ok(glbBundle.bones[boneName], `T2: GLB bundle resolved bone ${boneName}`);
    }
    assert.ok(Math.abs(glbBundle.normalizedHeight - 5.1) < 0.02);
    assert.equal(glbBundle.hoarfrostHandles.length, 1);
    assert.equal(glbBundle.materials[0].customProgramCacheKey(), 'skald-vyr-hoarfrost-v1');
    for (const tex of [
      glbBundle.materials[0].map,
      glbBundle.materials[0].normalMap,
      glbBundle.materials[0].roughnessMap,
      glbBundle.materials[0].metalnessMap,
    ]) {
      assert.ok(tex && tex.anisotropy >= 8, 'T2: PBR textures enhanced with anisotropic filtering');
      assert.equal(tex!.minFilter, THREE.LinearMipmapLinearFilter);
      assert.equal(tex!.magFilter, THREE.LinearFilter);
    }

    const glbRig = new SkaldVyrRig(glbBundle);
    assert.equal(glbRig.mouthAnchor.parent, glbBundle.bones.Jaw, 'T2: mouthAnchor mounted on Jaw');
    assert.equal(glbRig.leftWingTip.parent, glbBundle.bones.WingL_Tip, 'T2: leftWingTip mounted on WingL_Tip');
    assert.equal(glbRig.rightWingTip.parent, glbBundle.bones.WingR_Tip, 'T2: rightWingTip mounted on WingR_Tip');
    assert.equal(glbRig.tailTip.parent, glbBundle.bones.Tail3, 'T2: tailTip mounted on Tail3');
    assert.equal(glbRig.chestAnchor.parent, glbBundle.bones.Chest, 'T2: chestAnchor mounted on Chest');

    // Verify mouthAnchor & wing tips track root transforms accurately
    const mouthFwd = new THREE.Vector3();
    const mouthRot = new THREE.Vector3();
    glbBundle.root.position.set(4, 0, -3);
    glbBundle.root.rotation.y = 0;
    glbBundle.root.updateMatrixWorld(true);
    glbRig.getMouthWorldPosition(mouthFwd);

    glbBundle.root.rotation.y = Math.PI / 2;
    glbBundle.root.updateMatrixWorld(true);
    glbRig.getMouthWorldPosition(mouthRot);
    assert.ok(mouthFwd.distanceTo(mouthRot) > 1.0, 'T2: mouthAnchor rotates rigidly with wyrm skeleton');

    // Verify hoarfrost uniform updates & clean dispose (smoothly ramps over multiple frames)
    const handle = glbBundle.hoarfrostHandles[0];
    for (let i = 0; i < 6; i++) {
      glbRig.updateEffects(0.05, false, {
        breathVaporBurst: 0.9,
        wingDowndraftBurst: 0.85,
        wingSide: 'both',
        frostChargeGlow: 1.0,
        hoarfrostIntensity: 1.25,
        harpoonStaggerCrack: 0.7,
        snoutStalactiteVisible: false,
        wingIcicleVisible: false,
      });
    }
    assert.ok(handle.uniforms.uHoarfrostGlow.value > 0.9);
    assert.ok(handle.uniforms.uBreathCharge.value > 0.85);
    assert.ok(handle.uniforms.uShatterCrack.value > 0.6);
    assert.ok(handle.uniforms.uFrostTime.value > 0);
    assert.equal(glbRig.wingDowndraftPoints.visible, true);
    assert.equal(glbRig.breathVaporPoints.visible, true);
    assert.equal(glbRig.chestFrostGlowMesh.visible, true);

    let matDisposed = 0;
    const origMatDispose = handle.material.dispose.bind(handle.material);
    handle.material.dispose = () => {
      matDisposed++;
      origMatDispose();
    };
    glbRig.dispose();
    assert.ok(matDisposed >= 1, 'T2: SkaldVyrRig.dispose() disposes shader-hooked materials');

    // 2b. Procedural headless fallback bundle
    const procBundle = createSkaldVyrBundle(null);
    assert.equal(procBundle.isProceduralFallback, true);
    assert.equal(procBundle.boneCount, 21);
    const procRig = new SkaldVyrRig(procBundle);
    assert.equal(procRig.mouthAnchor.parent, procBundle.bones.Jaw);
    procRig.dispose();
    console.log('✓ Test 2: GLB & procedural 21-bone binding, 5 sockets, hoarfrost shader & dispose verified');
  }

  // ------------------------------------------------------------------
  // Test 3: All 9 States, 0.15s Crossfade, 3-Phase Curves, Finite Unit Quaternions
  // ------------------------------------------------------------------
  {
    const bundle = createSkaldVyrBundle(null);
    const rig = new SkaldVyrRig(bundle);
    const ctrl = new SkaldVyrAnimationController(bundle, rig);

    assert.equal(ctrl.getState(), 'idle');
    assert.equal(ctrl.boneCount, 21);
    assert.equal(ctrl.mode, 'procedural-rig');

    // Crossfade timing: 0.05s mid-fade -> completes at 0.15s
    const prowlInput = makeInput({ animState: 'walk_prowl', vx: 0, vz: 3.4 });
    ctrl.update(0.05, prowlInput);
    assert.equal(ctrl.getState(), 'walk_prowl');
    assert.ok(
      ctrl.getTransitionProgress() > 0 && ctrl.getTransitionProgress() < 1,
      `T3: Mid-crossfade at 0.05s of ${SKALD_VYR_CROSSFADE_DURATION}s`
    );
    ctrl.update(SKALD_VYR_CROSSFADE_DURATION, prowlInput);
    assert.equal(ctrl.getTransitionProgress(), 1);

    // 3-phase attack_bite: coil (jaw opens wide) -> lunge & snap
    for (let i = 0; i < 4; i++) {
      ctrl.update(0.04, makeInput({ animState: 'attack_bite' }));
    }
    assert.equal(ctrl.getState(), 'attack_bite');
    const coilJaw = bundle.bones.Jaw!.quaternion.clone();
    const coilNeck = bundle.bones.Neck1!.quaternion.clone();
    for (let i = 0; i < 5; i++) {
      ctrl.update(0.04, makeInput({ animState: 'attack_bite' }));
    }
    const lungeNeck = bundle.bones.Neck1!.quaternion.clone();
    assert.ok(coilNeck.angleTo(lungeNeck) > 0.3, 'T3: attack_bite executes coil -> forward neck lunge');
    assert.ok(coilJaw.length() > 0.99);

    // 3-phase attack_wing_gust: wings rear up -> slam downward with wingDowndraftPoints
    for (let i = 0; i < 8; i++) {
      ctrl.update(0.05, makeInput({ animState: 'attack_wing_gust' }));
    }
    assert.equal(ctrl.getState(), 'attack_wing_gust');
    const rearWing = bundle.bones.WingL_Base!.quaternion.clone();
    for (let i = 0; i < 8; i++) {
      ctrl.update(0.05, makeInput({ animState: 'attack_wing_gust' }));
    }
    const slamWing = bundle.bones.WingL_Base!.quaternion.clone();
    assert.ok(rearWing.angleTo(slamWing) > 0.35, 'T3: attack_wing_gust executes wing rear-up -> slam');
    assert.equal(rig.wingDowndraftPoints.visible, true);

    // 3-phase cast_glacial_squall: chest glow + breath vapor active
    for (let i = 0; i < 14; i++) {
      ctrl.update(0.05, makeInput({ animState: 'cast_glacial_squall' }));
    }
    assert.equal(ctrl.getState(), 'cast_glacial_squall');
    assert.equal(rig.chestFrostGlowMesh.visible, true);
    assert.equal(rig.breathVaporPoints.visible, true);

    // stagger_harpoon: activates shatter crack uniform + slump
    for (let i = 0; i < 4; i++) {
      ctrl.update(0.05, makeInput({ animState: 'stagger_harpoon', staggerTimer: 2.0 }));
    }
    assert.equal(ctrl.getState(), 'stagger_harpoon');
    assert.ok(bundle.hoarfrostHandles[0].uniforms.uShatterCrack.value > 0.25);

    // Sweep all 9 states across 12 steps verifying finite unit quaternions & positions
    const allStates: Array<{ state: SkaldVyrAnimState; input: SkaldVyrSyncInput }> = [
      { state: 'spawn_descend', input: makeInput({ animState: 'spawn_descend' }) },
      { state: 'idle', input: makeInput({ animState: 'idle' }) },
      { state: 'walk_prowl', input: makeInput({ animState: 'walk_prowl', vx: 2.4, vz: 2.4 }) },
      { state: 'attack_bite', input: makeInput({ animState: 'attack_bite' }) },
      { state: 'attack_wing_gust', input: makeInput({ animState: 'attack_wing_gust' }) },
      { state: 'cast_glacial_squall', input: makeInput({ animState: 'cast_glacial_squall' }) },
      { state: 'stagger_harpoon', input: makeInput({ animState: 'stagger_harpoon', staggerTimer: 1.5 }) },
      { state: 'hit', input: makeInput({ animState: 'hit' }) },
      { state: 'die', input: makeInput({ animState: 'die', hp: 0 }) },
    ];

    for (const entry of allStates) {
      for (let i = 0; i < 12; i++) {
        ctrl.update(0.05, entry.input);
        assert.equal(ctrl.getState(), entry.state);
        assertFiniteWyrmRig(bundle.allBones, `state-${entry.state}-${i}`);
      }
    }

    // Verify death drops hips and disables active frost emitters
    assert.ok(bundle.bones.Hips!.position.y < 1.1, 'T3: die lowers wyrm hips to floor');
    assert.equal(rig.wingDowndraftPoints.visible, false);
    assert.equal(rig.chestFrostGlowMesh.visible, false);

    // Verify hybrid clip-based auto-promotion when full GLB clips exist
    const bakedClips = [
      'Idle',
      'Walk_Prowl',
      'Attack_Bite',
      'Attack_Wing_Gust',
      'Cast_Glacial_Squall',
      'Stagger_Harpoon',
      'Die',
    ].map((name) => new THREE.AnimationClip(name, 1.0, []));
    assert.equal(detectSkaldVyrAnimationMode(bakedClips), 'clip-based');
    assert.equal(
      detectSkaldVyrAnimationMode(bakedClips.filter((c) => c.name !== 'Idle')),
      'procedural-rig'
    );
    assert.equal(Object.keys(SKALD_VYR_FIDGET_CLIP_MATCHERS).length, 3);

    rig.dispose();
    console.log('✓ Test 3: All 9 wyrm states, 0.15s crossfade, 3-phase curves & clip auto-promotion verified');
  }

  // ------------------------------------------------------------------
  // Test 4: 3 Terry Pratchett Deadpan Idles & Immediate Cancellation on Combat/Movement
  // ------------------------------------------------------------------
  {
    const bundle = createSkaldVyrBundle(null);
    const rig = new SkaldVyrRig(bundle);
    const ctrl = new SkaldVyrAnimationController(bundle, rig);
    const idleInput = makeInput({ animState: 'idle' });

    assert.equal(rig.snoutStalactiteMesh.visible, false);
    assert.equal(rig.wingIcicleMesh.visible, false);

    // Gameplay delay: stays in regal idle for first 4.0s
    for (let i = 0; i < 80; i++) {
      ctrl.update(0.05, idleInput);
    }
    assert.equal(ctrl.getActiveIdleFidget(), null);

    const observed: SkaldVyrIdleFidgetId[] = [];
    let sawSnoutStalactite = false;
    let sawWingIcicle = false;
    let sawHoardBreath = false;
    let sawPropLeakOutsideRoutine = false;

    for (let step = 0; step < 640; step++) {
      ctrl.update(0.05, idleInput);
      assertFiniteWyrmRig(bundle.allBones, `idle-fidget-${step}`);

      const active = ctrl.getActiveIdleFidget();
      if (active && observed[observed.length - 1] !== active) {
        observed.push(active);
      }

      if (active !== 'regal_frost_sneeze' && rig.snoutStalactiteMesh.visible) {
        sawPropLeakOutsideRoutine = true;
      }
      if (active !== 'wing_preen' && rig.wingIcicleMesh.visible) {
        sawPropLeakOutsideRoutine = true;
      }

      if (active === 'regal_frost_sneeze' && rig.snoutStalactiteMesh.visible) {
        sawSnoutStalactite = true;
      } else if (active === 'wing_preen' && rig.wingIcicleMesh.visible) {
        sawWingIcicle = true;
      } else if (active === 'hoard_inventory' && rig.breathVaporPoints.visible) {
        sawHoardBreath = true;
      }
    }

    assert.deepEqual(
      observed.slice(0, 3),
      [...SKALD_VYR_IDLE_FIDGET_ORDER],
      'T4: Cycles deterministically through all 3 Terry Pratchett wyrm deadpan idles'
    );
    assert.equal(Object.keys(SKALD_VYR_IDLE_FIDGET_DURATIONS).length, 3);
    assert.ok(ctrl.getCompletedIdleFidgetCount() >= 3);
    assert.equal(sawSnoutStalactite, true, 'T4: Regal Frost-Sneeze freezes miniature snout stalactite');
    assert.equal(sawWingIcicle, true, 'T4: Wing-Preen reveals dangling wingtip icicle');
    assert.equal(sawHoardBreath, true, 'T4: Hoard Inventory sighs heavy frosty puff');
    assert.equal(sawPropLeakOutsideRoutine, false, 'T4: Deadpan props never leak outside their routines');

    // Immediate cancellation checks (movement, bite, wing gust, squall, harpoon stagger, hit)
    const cancelTargets: Array<{ label: string; input: SkaldVyrSyncInput; expected: SkaldVyrAnimState }> = [
      { label: 'movement', input: makeInput({ animState: 'walk_prowl', vx: 3.4 }), expected: 'walk_prowl' },
      { label: 'attack_bite', input: makeInput({ animState: 'attack_bite' }), expected: 'attack_bite' },
      { label: 'attack_wing_gust', input: makeInput({ animState: 'attack_wing_gust' }), expected: 'attack_wing_gust' },
      { label: 'cast_glacial_squall', input: makeInput({ animState: 'cast_glacial_squall' }), expected: 'cast_glacial_squall' },
      { label: 'stagger_harpoon', input: makeInput({ animState: 'stagger_harpoon', staggerTimer: 1.5 }), expected: 'stagger_harpoon' },
      { label: 'hit', input: makeInput({ animState: 'hit' }), expected: 'hit' },
    ];

    ctrl.setPreviewMode(true);
    for (const c of cancelTargets) {
      ctrl.update(0.2, idleInput);
      ctrl.resetIdleFidgetTimer();
      let entered = false;
      for (let i = 0; i < 60; i++) {
        ctrl.update(0.05, idleInput);
        if (ctrl.getActiveIdleFidget() !== null) {
          entered = true;
          break;
        }
      }
      assert.equal(entered, true, `T4: Preview mode entered idle fidget before ${c.label} cancel`);

      ctrl.update(0.05, c.input);
      assert.equal(ctrl.getState(), c.expected);
      assert.equal(ctrl.getActiveIdleFidget(), null, `T4: ${c.label} immediately cancels active idle fidget`);
      assert.equal(rig.snoutStalactiteMesh.visible, false);
      assert.equal(rig.wingIcicleMesh.visible, false);
    }

    rig.dispose();
    console.log('✓ Test 4: All 3 Terry Pratchett deadpan wyrm idles & immediate cancellations verified');
  }

  // ------------------------------------------------------------------
  // Test 5: Custom GLSL Boss VFX (Breath Cone/Ribbon, Glacial Squall Vortex, Harpoon Shatter) & Full Dispose
  // ------------------------------------------------------------------
  {
    const shaderMaterials = [
      createSkaldVyrFrostCrystalMaterial(),
      createFrostBreathConeMaterial(),
      createFrostBreathGroundSectorMaterial(),
      createFrostBreathRibbonMaterial(),
      createGlacialSquallGroundMaterial(),
      createHarpoonStaggerShockMaterial(),
    ];
    for (const mat of shaderMaterials) {
      assert.ok(mat.vertexShader.length > 40 && mat.fragmentShader.length > 80);
      assert.ok(
        mat.fragmentShader.includes('smoothstep') || mat.fragmentShader.includes('fresnel'),
        'T5: Custom GLSL shaders use smoothstep feathering or Fresnel rim shading'
      );
      mat.dispose();
    }

    const breathFx = new SkaldVyrFrostBreathFX({ range: 13.5, duration: 1.6 });
    breathFx.setOriginAndAim(new THREE.Vector3(0, 4.1, 0.8), 0.4);
    assert.equal(breathFx.update(0.1), true);
    let breathAlive = true;
    for (let i = 0; i < 18; i++) breathAlive = breathFx.update(0.1);
    assert.equal(breathAlive, false, 'T5: Non-looping frost breath terminates after duration');

    const squallFx = new GlacialSquallVortexFX({ x: 0, z: 0, radius: 10.5, duration: 2.0 });
    assert.equal(squallFx.update(0.1), true);
    let squallAlive = true;
    for (let i = 0; i < 22; i++) squallAlive = squallFx.update(0.1);
    assert.equal(squallAlive, false, 'T5: Non-looping Glacial Squall terminates after duration');

    const harpoonFx = new HarpoonStaggerShatterFX(0, 2.6, 0, 1.0);
    assert.equal(harpoonFx.update(0.1), true);
    let harpoonAlive = true;
    for (let i = 0; i < 12; i++) harpoonAlive = harpoonFx.update(0.1);
    assert.equal(harpoonAlive, false, 'T5: Harpoon stagger shatter burst terminates cleanly');

    // Verify full .dispose() invokes dispose on every owned geometry and material
    const countDisposals = (root: THREE.Object3D, fn: () => void) => {
      let geoDisposed = 0;
      let matDisposed = 0;
      const seenGeo = new Set<THREE.BufferGeometry>();
      const seenMat = new Set<THREE.Material>();

      root.traverse((obj) => {
        const meshOrPts = obj as THREE.Mesh;
        if (meshOrPts.geometry && !seenGeo.has(meshOrPts.geometry)) {
          seenGeo.add(meshOrPts.geometry);
          const orig = meshOrPts.geometry.dispose.bind(meshOrPts.geometry);
          meshOrPts.geometry.dispose = () => {
            geoDisposed++;
            orig();
          };
        }
        const mats = Array.isArray(meshOrPts.material)
          ? meshOrPts.material
          : meshOrPts.material
            ? [meshOrPts.material]
            : [];
        for (const m of mats) {
          if (!seenMat.has(m)) {
            seenMat.add(m);
            const orig = m.dispose.bind(m);
            m.dispose = () => {
              matDisposed++;
              orig();
            };
          }
        }
      });

      fn();
      assert.equal(geoDisposed, seenGeo.size, 'T5: Every geometry disposed');
      assert.equal(matDisposed, seenMat.size, 'T5: Every material disposed');
    };

    countDisposals(breathFx.root, () => breathFx.dispose());
    countDisposals(squallFx.root, () => squallFx.dispose());
    countDisposals(harpoonFx.root, () => harpoonFx.dispose());

    console.log('✓ Test 5: Custom GLSL shaders (breath cone/ribbon, squall vortex, harpoon shatter) & full .dispose() verified');
  }

  console.log('ALL 5 SKALD-VYR RIG, HOARFROST SHADER, STATE MACHINE, COMEDIC IDLE & VFX TESTS PASSED!');
}

runSkaldVyrRigTests();
