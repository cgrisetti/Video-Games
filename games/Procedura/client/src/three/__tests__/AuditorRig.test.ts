import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  BARNABY_SUMMON_MODEL_URLS,
  PENDING_BARNABY_SUMMON_MODELS,
  normalizeBoneName,
} from '../AssetManager';
import {
  AUDITOR_BONE_NAMES,
  AUDITOR_MODEL_URL,
  AUDITOR_TARGET_HEIGHT,
  AuditorRig,
  buildProceduralAuditorFallbackModel,
} from '../AuditorRig';
import {
  AUDITOR_ANIM_STATES,
  AUDITOR_CROSSFADE_DURATION,
  AUDITOR_IDLE_FIDGET_ORDER,
  AuditorAnimState,
  AuditorAnimationController,
  AuditorIdleFidgetId,
  detectAuditorAnimationMode,
} from '../AuditorAnimationController';
import { buildAuditorTakeoverVisual } from '../HeroAbilityMeshes';

function assertFiniteBones(rig: AuditorRig, label: string): void {
  for (const bone of rig.allBones) {
    assert.ok(
      Number.isFinite(bone.quaternion.x) &&
        Number.isFinite(bone.quaternion.y) &&
        Number.isFinite(bone.quaternion.z) &&
        Number.isFinite(bone.quaternion.w),
      `${label}: bone ${bone.name} quaternion must have finite components`
    );
    const len = bone.quaternion.length();
    assert.ok(
      Math.abs(len - 1) < 0.01,
      `${label}: bone ${bone.name} quaternion must be unit-length (got ${len})`
    );
    assert.ok(
      Number.isFinite(bone.position.x) &&
        Number.isFinite(bone.position.y) &&
        Number.isFinite(bone.position.z),
      `${label}: bone ${bone.name} position must be finite`
    );
  }
}

function buildSyntheticGlbAuditorObject(): THREE.Group {
  const scene = new THREE.Group();
  scene.name = 'SyntheticAuditorGLB';
  const { modelRoot } = buildProceduralAuditorFallbackModel();
  scene.add(modelRoot);

  // Add a baked PBR material matching auditor.glb's Material_0
  const tex = new THREE.DataTexture(new Uint8Array([190, 210, 175, 255]), 1, 1);
  const mat = new THREE.MeshStandardMaterial({
    name: 'Material_0',
    map: tex,
    normalMap: tex,
    roughnessMap: tex,
    metalnessMap: tex,
    roughness: 0.75,
    metalness: 0.35,
  });
  const bodyGeo = new THREE.BoxGeometry(1.4, AUDITOR_TARGET_HEIGHT, 0.75);
  bodyGeo.translate(0, AUDITOR_TARGET_HEIGHT / 2, 0);
  const bodyMesh = new THREE.Mesh(bodyGeo, mat);
  bodyMesh.name = 'Mesh_0';
  scene.add(bodyMesh);
  return scene;
}

function runAuditorRigTests(): void {
  console.log('=== The Auditor (Steampunk Top-Hat Bureaucrat) Rig, Shader, Animation & Takeover VFX Tests ===');

  // ------------------------------------------------------------------
  // Test 1: Disk GLB Integrity, 24 Exact Bones, Grounding, Height (3.20) & +Z Facing
  // ------------------------------------------------------------------
  {
    const glbPath = path.resolve(process.cwd(), 'client/public/models/barnaby/auditor.glb');
    assert.equal(fs.existsSync(glbPath), true, 'client/public/models/barnaby/auditor.glb must exist');

    const buf = fs.readFileSync(glbPath);
    assert.equal(buf.subarray(0, 4).toString('utf8'), 'glTF', 'Valid binary glTF header');
    const version = buf.readUInt32LE(4);
    assert.equal(version, 2, 'glTF version 2');

    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));

    const jointNames: string[] = gltf.skins[0].joints.map((idx: number) => gltf.nodes[idx].name || '');
    assert.equal(jointNames.length, 24, 'auditor.glb must export exactly 24 bones');
    assert.deepEqual(jointNames, [...AUDITOR_BONE_NAMES], 'auditor.glb bones must match exact 24 names');

    const posAcc = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
    const minY = posAcc.min[1];
    const maxY = posAcc.max[1];
    const height = maxY - minY;
    assert.ok(Math.abs(minY) < 0.001, `auditor.glb must be grounded at y=0 (got ${minY})`);
    assert.ok(
      Math.abs(height - AUDITOR_TARGET_HEIGHT) < 0.01,
      `auditor.glb height must be ${AUDITOR_TARGET_HEIGHT} (got ${height})`
    );

    const jawNode = gltf.nodes.find((n: { name?: string }) => n.name === 'Jaw');
    const capeNode = gltf.nodes.find((n: { name?: string }) => n.name === 'Cape');
    assert.ok(jawNode && jawNode.translation[2] > 0.05, 'Jaw offsets toward +Z (facing +Z)');
    assert.ok(capeNode && capeNode.translation[2] < -0.2, 'Cape offsets toward -Z (back)');

    assert.equal(BARNABY_SUMMON_MODEL_URLS.auditor, AUDITOR_MODEL_URL);
    assert.equal(PENDING_BARNABY_SUMMON_MODELS.has('auditor'), false);
    console.log('✓ Test 1: auditor.glb header, 24 exact bones, 3.20 height, y=0 grounding & +Z facing verified');
  }

  // ------------------------------------------------------------------
  // Test 2: Procedural Fallback + GLB Rig Binding, Bone Sockets & Spectral Sheen Shader
  // ------------------------------------------------------------------
  {
    // Unrigged object must fail cleanly rather than falling back silently
    const unrigged = new THREE.Group();
    unrigged.add(new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1), new THREE.MeshStandardMaterial()));
    assert.throws(() => new AuditorRig(unrigged), /0 matching Auditor bones/);

    // Procedural fallback rig
    const fallbackRig = new AuditorRig(null);
    assert.equal(fallbackRig.isProceduralFallback, true);
    assert.equal(fallbackRig.boneCount, 24);
    for (const boneName of AUDITOR_BONE_NAMES) {
      assert.ok(fallbackRig.bones[boneName], `Fallback rig must bind ${boneName}`);
    }

    assert.equal(fallbackRig.topHatAnchor.parent, fallbackRig.bones.TopHat);
    assert.equal(fallbackRig.rightGavelSocket.parent, fallbackRig.bones.RightHand);
    assert.equal(fallbackRig.leftLedgerSocket.parent, fallbackRig.bones.LeftHand);
    assert.equal(fallbackRig.monocleAnchor.parent, fallbackRig.bones.Head);

    // Hot-swap into synthetic GLB model
    const glbObj = buildSyntheticGlbAuditorObject();
    const swapped = fallbackRig.hotSwapModel(glbObj);
    assert.equal(swapped, true, 'hotSwapModel should succeed with valid 24-bone GLB');
    assert.equal(fallbackRig.isProceduralFallback, false);
    assert.equal(fallbackRig.boneCount, 24);
    assert.equal(fallbackRig.topHatAnchor.parent, fallbackRig.bones.TopHat);
    assert.equal(fallbackRig.rightGavelSocket.parent, fallbackRig.bones.RightHand);
    assert.equal(fallbackRig.leftLedgerSocket.parent, fallbackRig.bones.LeftHand);
    assert.equal(fallbackRig.monocleAnchor.parent, fallbackRig.bones.Head);

    // World socket positions track root transform
    const gavelA = new THREE.Vector3();
    const gavelB = new THREE.Vector3();
    fallbackRig.root.position.set(4, 0, -3);
    fallbackRig.root.rotation.y = 0;
    fallbackRig.root.updateMatrixWorld(true);
    fallbackRig.getGavelWorldPosition(gavelA);

    fallbackRig.root.rotation.y = Math.PI / 2;
    fallbackRig.root.updateMatrixWorld(true);
    fallbackRig.getGavelWorldPosition(gavelB);
    assert.ok(gavelA.distanceTo(gavelB) > 0.4, 'Right gavel socket rotates rigidly with root');

    // Verify onBeforeCompile brass-and-sepia spectral sheen shader hook & uniform wiring
    const handles = fallbackRig.getShaderHandles();
    assert.ok(handles.length > 0, 'Spectral shader handles registered');
    const h = handles[0];
    assert.equal(h.material.customProgramCacheKey(), 'auditor-brass-sepia-spectral-v1');

    const mockShader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <common>\n#include <begin_vertex>\nvoid main(){}',
      fragmentShader: '#include <common>\n#include <dithering_fragment>\nvoid main(){}',
    };
    h.material.onBeforeCompile(
      mockShader as unknown as THREE.WebGLProgramParametersWithUniforms,
      {} as THREE.WebGLRenderer
    );
    assert.equal(mockShader.uniforms.uSpectralSheen, h.uniforms.uSpectralSheen);
    assert.equal(mockShader.uniforms.uAuditTime, h.uniforms.uAuditTime);
    assert.equal(mockShader.uniforms.uStampPulse, h.uniforms.uStampPulse);
    assert.ok(mockShader.fragmentShader.includes('uSpectralSheen'), 'Fragment shader injects uSpectralSheen');
    assert.ok(mockShader.fragmentShader.includes('uStampPulse'), 'Fragment shader injects uStampPulse');
    assert.ok(mockShader.vertexShader.includes('vAuditorLocalPos'), 'Vertex shader injects vAuditorLocalPos');

    // RigCue VFX trigger verification (red-ink stamps, gavel spark, monocle glint, steam, parchment)
    fallbackRig.updateEffects(0.05, {
      stampBurst: 0.9,
      gavelImpact: 0.85,
      parchmentSwirl: 0.95,
      monocleGlint: 0.88,
      topHatSteam: 0.75,
      spectralIntensity: 0.9,
      showPocketWatch: true,
      ledgerFlipPhase: 0.5,
    });
    assert.equal(fallbackRig.stampMeshes.every((m) => m.visible), true, 'Red-ink stamps visible on stampBurst');
    assert.equal(fallbackRig.gavelImpactSpark.visible, true, 'Gavel impact spark visible');
    assert.equal(fallbackRig.monocleGlintMesh.visible, true, 'Monocle glint visible');
    assert.equal(fallbackRig.topHatSteamPoints.visible, true, 'Top-hat steam visible');
    assert.equal(fallbackRig.pocketWatchGroup.visible, true, 'Pocket watch visible when cued');
    assert.ok(h.uniforms.uStampPulse.value > 0.2, 'uStampPulse uniform updates with stampBurst');

    fallbackRig.dispose();
    console.log('✓ Test 2: 24-bone binding, sockets, hotSwap, spectral shader hook & RigCue VFX verified');
  }

  // ------------------------------------------------------------------
  // Test 3: State Machine, 0.15s Crossfade, 3-Phase Cast Curves & 6-State Finite Quaternions
  // ------------------------------------------------------------------
  {
    const glbObj = buildSyntheticGlbAuditorObject();
    const restQuats = new Map<string, THREE.Quaternion>();
    glbObj.traverse((o) => {
      if ((o as THREE.Bone).isBone) {
        restQuats.set(normalizeBoneName(o.name), o.quaternion.clone());
      }
    });

    const rig = new AuditorRig(glbObj);
    const ctrl = new AuditorAnimationController(rig, [], 'idle');

    assert.equal(ctrl.getState(), 'idle');
    assert.equal(ctrl.mode, 'procedural-rig');
    assert.equal(ctrl.boneCount, 24);

    // Frame-0 idle must already pose bones out of raw bind pose
    const rightArmDelta = rig.bones.RightArm!.quaternion.angleTo(restQuats.get('rightarm')!);
    assert.ok(rightArmDelta > 0.25, `Frame 0 must exit bind pose (delta=${rightArmDelta.toFixed(3)})`);

    // 0.15s slerp crossfade check: idle -> hover_patrol
    ctrl.update(0.05, { animState: 'hover_patrol', vx: 4.5, vz: 2.0 });
    assert.equal(ctrl.getState(), 'hover_patrol');
    assert.ok(
      ctrl.getTransitionProgress() > 0 && ctrl.getTransitionProgress() < 1,
      `Mid-crossfade at 0.05s of ${AUDITOR_CROSSFADE_DURATION}s`
    );
    ctrl.update(AUDITOR_CROSSFADE_DURATION, { animState: 'hover_patrol', vx: 4.5, vz: 2.0 });
    assert.equal(ctrl.getTransitionProgress(), 1);
    assertFiniteBones(rig, 'hover_patrol');

    // 3-phase cast_gavel_strike: windup (t=0.14) vs downward slam (t=0.30)
    ctrl.update(0.08, 'cast_gavel_strike');
    ctrl.update(0.06, 'cast_gavel_strike');
    assert.equal(ctrl.getState(), 'cast_gavel_strike');
    const gavelWindupQuat = rig.bones.RightArm!.quaternion.clone();

    ctrl.update(0.16, 'cast_gavel_strike');
    const gavelSlamQuat = rig.bones.RightArm!.quaternion.clone();
    assert.ok(
      gavelWindupQuat.angleTo(gavelSlamQuat) > 0.5,
      'cast_gavel_strike executes clear overhead windup -> downward slam'
    );
    assert.equal(rig.gavelImpactSpark.visible, true, 'Gavel release fires impact spark');

    // 3-phase cast_audit_stamp: anticipation (t=0.08..0.12) vs stamp slam (t=0.30)
    ctrl.update(0.08, 'cast_audit_stamp');
    ctrl.update(0.04, 'cast_audit_stamp');
    const stampAntQuat = rig.bones.RightArm!.quaternion.clone();
    for (let i = 0; i < 4; i++) {
      ctrl.update(0.05, 'cast_audit_stamp');
    }
    const stampRelQuat = rig.bones.RightArm!.quaternion.clone();
    assert.ok(
      stampAntQuat.angleTo(stampRelQuat) > 0.45,
      'cast_audit_stamp executes clear anticipation -> stamp release'
    );
    assert.equal(rig.stampMeshes[0].visible, true, 'cast_audit_stamp triggers floating red-ink stamps');

    // All 6 states finite verification
    for (const state of AUDITOR_ANIM_STATES) {
      for (let i = 0; i < 12; i++) {
        ctrl.update(0.05, state);
        assertFiniteBones(rig, `state-${state}-step-${i}`);
      }
      assert.equal(ctrl.getState(), state);
    }

    // Embedded clip auto-promotion check
    const bakedClips = [
      'Spawn_Summon',
      'Idle',
      'Hover_Patrol',
      'Cast_Audit_Stamp',
      'Cast_Gavel_Strike',
      'Despawn_File_Away',
    ].map((n) => new THREE.AnimationClip(n, 1.0, []));
    assert.equal(detectAuditorAnimationMode(bakedClips), 'clip-based');
    assert.equal(
      detectAuditorAnimationMode(bakedClips.filter((c) => c.name !== 'Idle')),
      'procedural-rig'
    );

    ctrl.dispose();
    rig.dispose();
    console.log('✓ Test 3: 6-state machine, 0.15s crossfade, 3-phase curves & clip auto-promotion verified');
  }

  // ------------------------------------------------------------------
  // Test 4: 3 Terry Pratchett Deadpan Idles & Immediate Combat/Movement Cancellation
  // ------------------------------------------------------------------
  {
    const rig = new AuditorRig(null);
    const ctrl = new AuditorAnimationController(rig, [], 'idle');

    const observedFidgets: AuditorIdleFidgetId[] = [];
    let sawMonocleGlint = false;
    let sawTopHatSteam = false;
    let sawLedgerFlip = false;
    let sawPocketWatch = false;
    let sawPocketWatchOutside = false;

    for (let step = 0; step < 520; step++) {
      ctrl.update(0.05, 'idle');
      assertFiniteBones(rig, `idle-fidget-${step}`);

      const active = ctrl.getActiveIdleFidget();
      if (active && observedFidgets[observedFidgets.length - 1] !== active) {
        observedFidgets.push(active);
      }

      const cue = ctrl.getLastRigCue();
      if (active !== 'pocket_watch_sigh' && rig.pocketWatchGroup.visible) {
        sawPocketWatchOutside = true;
      }
      if (active === 'top_hat_tip_monocle_polish') {
        if (rig.monocleGlintMesh.visible) sawMonocleGlint = true;
        if (rig.topHatSteamPoints.visible) sawTopHatSteam = true;
      } else if (active === 'ledger_tally') {
        if (cue.ledgerFlipPhase > 0.1) sawLedgerFlip = true;
      } else if (active === 'pocket_watch_sigh') {
        if (rig.pocketWatchGroup.visible) sawPocketWatch = true;
      }
    }

    assert.deepEqual(
      observedFidgets.slice(0, 3),
      [...AUDITOR_IDLE_FIDGET_ORDER],
      'Cycles deterministically through all 3 Terry Pratchett deadpan idles'
    );
    assert.ok(ctrl.getCompletedIdleFidgetCount() >= 3);
    assert.equal(sawMonocleGlint, true, 'Top-Hat Tip & Monocle Polish triggers monocle glint');
    assert.equal(sawTopHatSteam, true, 'Top-Hat Tip vents steampunk steam puff');
    assert.equal(sawLedgerFlip, true, 'Ledger Tally drives ledger page-flip cue');
    assert.equal(sawPocketWatch, true, 'Pocket-Watch Sigh reveals pocket watch prop');
    assert.equal(sawPocketWatchOutside, false, 'Pocket watch never visible outside pocket_watch_sigh');

    // Immediate cancellation on movement & combat (including hiding pocket watch mid-sigh)
    ctrl.setPreviewMode(true);
    ctrl.resetIdleFidgetTimer();
    while (ctrl.getActiveIdleFidget() !== 'pocket_watch_sigh') {
      ctrl.update(0.05, 'idle');
    }
    assert.equal(rig.pocketWatchGroup.visible, true);

    // Cancel via movement
    ctrl.update(0.05, { animState: 'idle', vx: 3.5, vz: 0 });
    assert.equal(ctrl.getState(), 'hover_patrol');
    assert.equal(ctrl.getActiveIdleFidget(), null, 'Movement cancels idle fidget immediately');
    assert.equal(rig.pocketWatchGroup.visible, false, 'Pocket watch hides immediately on movement');

    // Cancel via combat cast
    ctrl.update(0.2, 'idle');
    ctrl.resetIdleFidgetTimer();
    for (let i = 0; i < 40 && ctrl.getActiveIdleFidget() === null; i++) {
      ctrl.update(0.05, 'idle');
    }
    assert.ok(ctrl.getActiveIdleFidget() !== null);
    ctrl.update(0.05, 'cast_gavel_strike');
    assert.equal(ctrl.getState(), 'cast_gavel_strike');
    assert.equal(ctrl.getActiveIdleFidget(), null, 'Combat cast cancels idle fidget immediately');

    ctrl.dispose();
    rig.dispose();
    console.log('✓ Test 4: 3 Terry Pratchett deadpan idles & immediate combat/movement cancel verified');
  }

  // ------------------------------------------------------------------
  // Test 5: buildAuditorTakeoverVisual Headless Fallback, GLSL Vortex & Disposal
  // ------------------------------------------------------------------
  {
    const vis = buildAuditorTakeoverVisual(3.8);
    assert.equal(vis.group.name, 'AuditorTakeover3D');
    assert.equal(vis.auditorGroup.name, 'TheAuditorBody');
    assert.equal(vis.paperGroup.name, 'AuditorPaperworkVortex');
    assert.ok(vis.gavelArm, 'gavelArm proxy exported for DungeonEntities compatibility');
    assert.equal(vis.rig.boneCount, 24, 'Rigged 24-bone Auditor present in takeover visual');
    assert.equal(vis.groundVortexMat.isShaderMaterial, true, 'Ground vortex uses custom GLSL ShaderMaterial');
    assert.equal(vis.groundVortexMesh.geometry instanceof THREE.PlaneGeometry, true, 'No flat CircleGeometry');

    const states: AuditorAnimState[] = ['spawn_summon', 'cast_audit_stamp', 'cast_gavel_strike', 'idle', 'despawn_file_away'];
    for (const s of states) {
      vis.update(0.06, s);
      assertFiniteBones(vis.rig, `takeover-${s}`);
    }
    assert.ok(vis.groundVortexMat.uniforms.uTime.value > 0, 'GLSL ground vortex uTime advances');

    // Full dispose + idempotency check
    vis.dispose();
    vis.dispose();
    console.log('✓ Test 5: buildAuditorTakeoverVisual headless fallback, GLSL vortex & dispose verified');
  }

  console.log('ALL 5 THE AUDITOR RIG, SHADER, ANIMATION & TAKEOVER VFX TESTS PASSED!');
}

runAuditorRigTests();
