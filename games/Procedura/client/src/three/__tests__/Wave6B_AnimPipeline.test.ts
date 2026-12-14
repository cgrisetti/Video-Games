import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import * as THREE from 'three';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  CLIP_CROSSFADE_SEC,
  ClipAnimationAdapter,
  ENEMY_CLIP_ROLES,
  HERO_CLIP_ROLES,
  isSharedAnimationPackEnabled,
  loadSharedAnimationPack,
  normalizeClipTracksForRoot,
  resolveClipRoleMap,
  stripMixamorigPrefix,
} from '../ClipAnimationAdapter';
import {
  AssetManager,
  BARNABY_SUMMON_MODEL_URLS,
  PENDING_BARNABY_SUMMON_MODELS,
} from '../AssetManager';
import { EnemyLoadedAsset, EnemyRig } from '../EnemyModels';
import { DirectionalLocomotionState, LOCOMOTION_CROSSFADE_SEC } from '../LocomotionBlender';

function buildSyntheticHumanoidRoot(useMixamoPrefix = true): {
  root: THREE.Group;
  bones: Record<string, THREE.Bone>;
  restQuats: Record<string, THREE.Quaternion>;
} {
  const prefix = useMixamoPrefix ? 'mixamorig:' : '';
  const root = new THREE.Group();
  const mk = (name: string, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = `${prefix}${name}`;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };

  const hips = mk('Hips', root, 0, 0.9, 0);
  const spine = mk('Spine', hips, 0, 0.15, 0);
  const spine2 = mk('Spine2', spine, 0, 0.25, 0);
  const head = mk('Head', spine2, 0, 0.25, 0);
  const leftArm = mk('LeftArm', spine2, 0.2, 0.1, 0);
  const leftForeArm = mk('LeftForeArm', leftArm, 0.25, 0, 0);
  const rightArm = mk('RightArm', spine2, -0.2, 0.1, 0);
  const rightForeArm = mk('RightForeArm', rightArm, -0.25, 0, 0);
  const leftUpLeg = mk('LeftUpLeg', hips, 0.1, -0.05, 0);
  const leftLeg = mk('LeftLeg', leftUpLeg, 0, -0.4, 0);
  const leftFoot = mk('LeftFoot', leftLeg, 0, -0.4, 0);
  const rightUpLeg = mk('RightUpLeg', hips, -0.1, -0.05, 0);
  const rightLeg = mk('RightLeg', rightUpLeg, 0, -0.4, 0);
  const rightFoot = mk('RightFoot', rightLeg, 0, -0.4, 0);

  root.updateMatrixWorld(true);
  const bones = {
    hips,
    spine,
    spine2,
    head,
    leftArm,
    leftForeArm,
    rightArm,
    rightForeArm,
    leftFoot,
    rightFoot,
  };
  const restQuats: Record<string, THREE.Quaternion> = {};
  for (const [k, b] of Object.entries(bones)) {
    restQuats[k] = b.quaternion.clone();
  }
  return { root, bones, restQuats };
}

function makeDummyClip(name: string, trackNodeName = 'mixamorig:Spine', angle = 0.35): THREE.AnimationClip {
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle);
  const track = new THREE.QuaternionKeyframeTrack(
    `${trackNodeName}.quaternion`,
    [0, 0.5, 1.0],
    [q0.x, q0.y, q0.z, q0.w, q1.x, q1.y, q1.z, q1.w, q0.x, q0.y, q0.z, q0.w]
  );
  return new THREE.AnimationClip(name, 1.0, [track]);
}

async function runTests(): Promise<void> {
  console.log('=== Wave 6B Animation Pipeline Tests ===');

  // 1. Defensive Mixamo prefix stripping & canonical clip alias resolution
  assert.equal(stripMixamorigPrefix('mixamorig:Idle'), 'Idle');
  assert.equal(stripMixamorigPrefix('Armature|mixamorig_BowDrawFire'), 'BowDrawFire');

  const heroSourceClips = [
    makeDummyClip('mixamorig:Standing'),
    makeDummyClip('Walking'),
    makeDummyClip('Running'),
    makeDummyClip('Attack_Cleave'),
    makeDummyClip('Skill_Q'),
    makeDummyClip('Attack_Heavy'),
    makeDummyClip('Cast_E'),
    makeDummyClip('Ultimate'),
    makeDummyClip('Hurt'),
    makeDummyClip('Die'),
    makeDummyClip('Victory_Cheer'),
    makeDummyClip('Hiccup'),
  ];
  const heroMap = resolveClipRoleMap(heroSourceClips, HERO_CLIP_ROLES);
  for (const role of HERO_CLIP_ROLES) {
    assert.ok(heroMap.has(role), `Hero clip role "${role}" must resolve from aliases`);
  }

  const enemySourceClips = [
    makeDummyClip('Idle'),
    makeDummyClip('Walk'),
    makeDummyClip('Run'),
    makeDummyClip('Melee_Attack'),
    makeDummyClip('Bow_Draw_Fire'),
    makeDummyClip('Dark_Magic_Cast'),
    makeDummyClip('Heavy_Windup'),
    makeDummyClip('Stunned'),
    makeDummyClip('Die'),
  ];
  const enemyMap = resolveClipRoleMap(enemySourceClips, ENEMY_CLIP_ROLES);
  for (const role of ['idle', 'walk', 'run', 'meleeAttack', 'bowDrawFire', 'darkMagicCast', 'heavyWindup', 'stagger', 'death'] as const) {
    assert.ok(enemyMap.has(role), `Enemy clip role "${role}" must resolve from aliases`);
  }

  // Track bone-name remapping across prefixed/unprefixed skeletons
  const unprefixed = buildSyntheticHumanoidRoot(false);
  const prefixedClip = makeDummyClip('Idle', 'mixamorig:Spine', 0.4);
  const remapped = normalizeClipTracksForRoot(prefixedClip, unprefixed.root);
  assert.equal(remapped.tracks[0].name, 'Spine.quaternion');
  assert.equal(prefixedClip.tracks[0].name, 'mixamorig:Spine.quaternion', 'Source clip must remain unmutated');
  console.log('PASS 1: Clip alias resolution and Mixamo prefix normalization.');

  // 2. ClipAnimationAdapter 0.15s crossFadeTo transitions & hasClip(role)
  const heroRig = buildSyntheticHumanoidRoot(true);
  const adapter = new ClipAnimationAdapter(heroRig.root, [
    makeDummyClip('Idle', 'mixamorig:Spine', 0.1),
    makeDummyClip('Running', 'mixamorig:Spine', 0.5),
    makeDummyClip('Attack1', 'mixamorig:RightArm', 0.9),
  ]);
  assert.equal(CLIP_CROSSFADE_SEC, 0.15);
  assert.equal(adapter.hasClip('idle'), true);
  assert.equal(adapter.hasClip('run'), true);
  assert.equal(adapter.hasClip('attack1'), true);
  assert.equal(adapter.hasClip('abilityQ'), false);

  assert.equal(adapter.crossFadeTo('idle', 0), true);
  adapter.update(0.05);
  assert.equal(adapter.getCurrentRole(), 'idle');

  assert.equal(adapter.crossFadeTo('attack1'), true);
  assert.equal(adapter.getLastCrossfadeDuration(), 0.15);
  assert.equal(adapter.getCurrentRole(), 'attack1');
  adapter.update(0.075); // midpoint of 0.15s crossfade
  const idleWeightMid = adapter.getAction('idle')!.getEffectiveWeight();
  const atkWeightMid = adapter.getAction('attack1')!.getEffectiveWeight();
  assert.ok(idleWeightMid > 0 && idleWeightMid < 1, `Expected partial idle weight during 0.15s fade, got ${idleWeightMid}`);
  assert.ok(atkWeightMid > 0 && atkWeightMid < 1, `Expected partial attack1 weight during 0.15s fade, got ${atkWeightMid}`);

  assert.equal(adapter.crossFadeTo('abilityQ'), false, 'Missing role returns false for procedural takeover');
  adapter.fadeOutToProcedural(0.15);
  assert.equal(adapter.getCurrentRole(), null);
  console.log('PASS 2: ClipAnimationAdapter 0.15s crossFadeTo and procedural fallback signal.');

  // 3. Shared animation packs enabled & headless zero-404 guards
  let fetchCalls = 0;
  const origFetch = globalThis.fetch;
  (globalThis as unknown as { fetch: typeof fetch }).fetch = (async () => {
    fetchCalls++;
    throw new Error('Unexpected network request in headless Node environment');
  }) as unknown as typeof fetch;

  try {
    assert.equal(isSharedAnimationPackEnabled('humanoid_core'), true);
    assert.equal(isSharedAnimationPackEnabled('hero_combat'), true);
    assert.equal(isSharedAnimationPackEnabled('enemy_core'), true);
    const packClips = await loadSharedAnimationPack('humanoid_core');
    assert.equal(packClips.length, 0);

    const assets = AssetManager.getInstance();
    assert.equal(BARNABY_SUMMON_MODEL_URLS.intern, '/models/barnaby/intern.glb');
    assert.equal(BARNABY_SUMMON_MODEL_URLS.auditor, '/models/barnaby/auditor.glb');
    assert.equal(PENDING_BARNABY_SUMMON_MODELS.has('intern'), false);
    assert.equal(PENDING_BARNABY_SUMMON_MODELS.has('auditor'), false);
    assert.equal(assets.isBarnabySummonEnabled('intern'), true);
    assert.equal(assets.isBarnabySummonEnabled('auditor'), true);
    assets.preloadBarnabySummons();
    assert.equal(await assets.loadBarnabySummonModel('intern'), null);
    assert.equal(await assets.loadBarnabySummonModel('auditor'), null);
    assert.equal(fetchCalls, 0, 'Headless Node guards must make zero fetch calls (zero 404s)');
  } finally {
    (globalThis as unknown as { fetch: typeof fetch }).fetch = origFetch;
  }
  console.log('PASS 3: Shared packs enabled & Barnaby intern/auditor headless zero-404 guards.');

  // 4. LocomotionBlender baked Idle preference vs Walk/Run-only procedural fallback
  assert.equal(LOCOMOTION_CROSSFADE_SEC, 0.15);
  const loco = new DirectionalLocomotionState();
  assert.equal(loco.crossfadeDuration, 0.15);
  loco.update(0.016, 0, 0, 0, false);
  assert.equal(loco.syncClipAdapter(adapter, false, 0.016), 'baked-idle');
  assert.equal(adapter.getCurrentRole(), 'idle');

  const walkRunOnlyRig = buildSyntheticHumanoidRoot(true);
  const walkRunOnlyAdapter = new ClipAnimationAdapter(walkRunOnlyRig.root, [
    makeDummyClip('Walking', 'mixamorig:Spine', 0.2),
    makeDummyClip('Running', 'mixamorig:Spine', 0.4),
  ]);
  assert.equal(loco.syncClipAdapter(walkRunOnlyAdapter, false, 0.016), 'procedural');
  for (let i = 0; i < 12; i++) loco.update(0.016, 0, 5.5, 0, true);
  assert.equal(loco.syncClipAdapter(walkRunOnlyAdapter, true, 0.016), 'baked-run');
  assert.equal(walkRunOnlyAdapter.getCurrentRole(), 'run');
  console.log('PASS 4: LocomotionBlender prefers baked Idle when present and falls back on Walk/Run-only.');

  // 5. EnemyRig Walk/Run-only fallback vs full baked combat clips
  const walkRunEnemyAsset: EnemyLoadedAsset = {
    scene: buildSyntheticHumanoidRoot(true).root,
    clips: [
      makeDummyClip('Walking', 'mixamorig:LeftFoot', 0.1),
      makeDummyClip('Running', 'mixamorig:LeftFoot', 0.2),
    ],
    height: 1.8,
    standTime: null,
  };
  const fallbackEnemy = new EnemyRig(walkRunEnemyAsset, 'skeleton', 1.08);
  assert.equal(fallbackEnemy.hasClip('idle'), false);
  assert.equal(fallbackEnemy.hasClip('walk'), true);
  assert.equal(fallbackEnemy.hasClip('run'), true);
  assert.equal(fallbackEnemy.hasClip('heavyWindup'), false);

  let spineRef: THREE.Bone | null = null;
  fallbackEnemy.root.traverse((o) => {
    if (!spineRef && (o as THREE.Bone).isBone && o.name === 'mixamorig:Spine') spineRef = o as THREE.Bone;
  });
  const restSpineQ = spineRef!.quaternion.clone();
  for (let i = 0; i < 10; i++) {
    fallbackEnemy.update(0.03, {
      move: 'stand',
      windup: 0.9,
      strike: 0,
      flinch: 0,
      stunned: false,
      ranged: false,
    });
  }
  assert.ok(
    spineRef!.quaternion.angleTo(restSpineQ) > 0.15,
    'Walk/Run-only enemy must apply procedural windup pose fallback'
  );

  // Full baked enemy rig (Idle, HeavyWindup, MeleeAttack, BowDrawFire, DarkMagicCast, Stagger, Death)
  const fullEnemyAsset: EnemyLoadedAsset = {
    scene: buildSyntheticHumanoidRoot(true).root,
    clips: [
      makeDummyClip('Idle'),
      makeDummyClip('Walking'),
      makeDummyClip('Running'),
      makeDummyClip('MeleeAttack'),
      makeDummyClip('BowDrawFire'),
      makeDummyClip('DarkMagicCast'),
      makeDummyClip('HeavyWindup'),
      makeDummyClip('Stagger'),
      makeDummyClip('Death'),
    ],
    height: 2.0,
    standTime: null,
  };
  const bakedMelee = new EnemyRig(fullEnemyAsset, 'skeleton', 1.08);
  assert.equal(bakedMelee.hasClip('idle'), true);
  assert.equal(bakedMelee.hasClip('heavyWindup'), true);
  assert.equal(bakedMelee.hasClip('meleeAttack'), true);
  assert.equal(bakedMelee.hasClip('stagger'), true);
  assert.equal(bakedMelee.hasClip('death'), true);
  assert.equal(bakedMelee.getActiveClipRole(), 'idle');

  bakedMelee.update(0.05, { move: 'stand', windup: 0.6, strike: 0, flinch: 0, stunned: false, ranged: false });
  assert.equal(bakedMelee.getActiveClipRole(), 'heavyWindup');
  bakedMelee.update(0.05, { move: 'stand', windup: 0, strike: 1.0, flinch: 0, stunned: false, ranged: false });
  assert.equal(bakedMelee.getActiveClipRole(), 'meleeAttack');
  bakedMelee.update(0.05, { move: 'stand', windup: 0, strike: 1.0, flinch: 0, stunned: false, ranged: true });
  assert.equal(bakedMelee.getActiveClipRole(), 'bowDrawFire');
  bakedMelee.update(0.05, { move: 'stand', windup: 0, strike: 0, flinch: 0, stunned: true, ranged: false });
  assert.equal(bakedMelee.getActiveClipRole(), 'stagger');
  assert.equal(bakedMelee.playDeath(), true);
  assert.equal(bakedMelee.getActiveClipRole(), 'death');

  const bakedCultist = new EnemyRig(fullEnemyAsset, 'cultist', 1.05);
  bakedCultist.update(0.05, { move: 'stand', windup: 0, strike: 1.0, flinch: 0, stunned: false, ranged: true });
  assert.equal(bakedCultist.getActiveClipRole(), 'darkMagicCast');
  console.log('PASS 5: EnemyRig binds baked combat clips and falls back cleanly on Walk/Run-only rigs.');

  // 6. tools/merge-animations.mjs --inspect against shipped garrik.glb + temp GLB merge check
  const repoRoot = resolve(import.meta.dirname, '../../../..');
  const cliPath = join(repoRoot, 'tools/merge-animations.mjs');
  const garrikGlb = join(repoRoot, 'client/public/models/garrik/garrik.glb');
  const inspectRaw = execFileSync(process.execPath, [cliPath, '--inspect', garrikGlb, '--json'], {
    encoding: 'utf8',
  });
  const inspectData = JSON.parse(inspectRaw);
  assert.ok(inspectData.jointCount > 20, `Expected >20 joints in garrik.glb, got ${inspectData.jointCount}`);
  assert.ok(
    inspectData.clips.some((c: { name: string }) => c.name === 'Running'),
    'garrik.glb inspect must list Running clip'
  );
  assert.ok(
    inspectData.clips.some((c: { name: string }) => c.name === 'Walking'),
    'garrik.glb inspect must list Walking clip'
  );

  // Synthetic merge test in temp dir: verify bone validation, XZ root lock (Y kept), plinth strip, and dry-run
  const workDir = mkdtempSync(join(tmpdir(), 'merge-anim-test-'));
  try {
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
    const makeDocWithSkeleton = (withPlinth: boolean) => {
      const doc = new Document();
      const buf = doc.createBuffer();
      const scene = doc.createScene('Scene');
      const hips = doc.createNode('mixamorig:Hips');
      const spine = doc.createNode('mixamorig:Spine');
      const headfront = doc.createNode('headfront');
      hips.addChild(spine);
      spine.addChild(headfront);
      scene.addChild(hips);
      const skin = doc.createSkin('Rig').addJoint(hips).addJoint(spine);
      const meshNode = doc.createNode('HeroMesh').setSkin(skin);
      scene.addChild(meshNode);
      if (withPlinth) {
        const plinthMesh = doc.createMesh('PlinthBase');
        const plinthNode = doc.createNode('Plinth_Disc').setMesh(plinthMesh);
        scene.addChild(plinthNode);
      }
      void buf;
      return doc;
    };

    const targetPath = join(workDir, 'target.glb');
    const sourcePath = join(workDir, 'source_idle.glb');
    const outPath = join(workDir, 'merged.glb');

    const targetDoc = makeDocWithSkeleton(true);
    await io.write(targetPath, targetDoc);

    // Source uses unprefixed Hips with XZ root drift + an unknown extra bone
    const srcDoc = new Document();
    const srcBuf = srcDoc.createBuffer();
    const srcScene = srcDoc.createScene('Scene');
    const srcHips = srcDoc.createNode('Hips');
    const srcSpine = srcDoc.createNode('Spine');
    const srcGhost = srcDoc.createNode('GhostExtraBone');
    srcHips.addChild(srcSpine);
    srcScene.addChild(srcHips).addChild(srcGhost);

    const anim = srcDoc.createAnimation('Armature|mixamo.com|Layer0');
    const times = srcDoc.createAccessor().setType('SCALAR').setArray(new Float32Array([0, 0.5])).setBuffer(srcBuf);
    const hipsPos = srcDoc
      .createAccessor()
      .setType('VEC3')
      .setArray(new Float32Array([1.25, 0.72, -2.5, 2.0, 0.85, -3.0]))
      .setBuffer(srcBuf);
    const posSampler = srcDoc.createAnimationSampler().setInput(times).setOutput(hipsPos);
    anim.addSampler(posSampler);
    anim.addChannel(srcDoc.createAnimationChannel().setTargetNode(srcHips).setTargetPath('translation').setSampler(posSampler));

    const rotOut = srcDoc
      .createAccessor()
      .setType('VEC4')
      .setArray(new Float32Array([0, 0, 0, 1, 0, 0.2, 0, 0.98]))
      .setBuffer(srcBuf);
    const rotSampler = srcDoc.createAnimationSampler().setInput(times).setOutput(rotOut);
    anim.addSampler(rotSampler);
    anim.addChannel(srcDoc.createAnimationChannel().setTargetNode(srcSpine).setTargetPath('rotation').setSampler(rotSampler));
    anim.addChannel(srcDoc.createAnimationChannel().setTargetNode(srcGhost).setTargetPath('rotation').setSampler(rotSampler));
    await io.write(sourcePath, srcDoc);

    // Dry-run first
    const dryRaw = execFileSync(
      process.execPath,
      [
        cliPath,
        '--target',
        targetPath,
        '--source',
        sourcePath,
        '--rename',
        'Armature|mixamo.com|Layer0=Idle',
        '--strip-plinth',
        '--dry-run',
        '--json',
      ],
      { encoding: 'utf8' }
    );
    const dryReport = JSON.parse(dryRaw);
    assert.equal(dryReport.dryRun, true);
    assert.equal(dryReport.mergedClips[0].name, 'Idle');
    assert.equal(dryReport.mergedClips[0].matchedChannels, 2);
    assert.deepEqual(dryReport.mergedClips[0].unmatchedBones, ['GhostExtraBone']);
    assert.ok(dryReport.mergedClips[0].lockedDriftXZ > 2.5);
    assert.deepEqual(dryReport.strippedPlinthNodes, ['Plinth_Disc']);

    // Real merge write to outPath
    execFileSync(
      process.execPath,
      [
        cliPath,
        '--target',
        targetPath,
        '--source',
        sourcePath,
        '--rename',
        'Armature|mixamo.com|Layer0=Idle',
        '--strip-plinth',
        '--out',
        outPath,
      ],
      { encoding: 'utf8' }
    );

    const mergedDoc = await io.read(outPath);
    const mergedAnims = mergedDoc.getRoot().listAnimations();
    assert.equal(mergedAnims.length, 1);
    assert.equal(mergedAnims[0].getName(), 'Idle');
    const hipsChannel = mergedAnims[0]
      .listChannels()
      .find((c) => c.getTargetPath() === 'translation' && c.getTargetNode()?.getName() === 'mixamorig:Hips');
    assert.ok(hipsChannel, 'Target mixamorig:Hips translation channel must be bound');
    const arr = hipsChannel!.getSampler()!.getOutput()!.getArray();
    assert.equal(arr[0], 0);
    assert.ok(Math.abs(arr[1] - 0.72) < 1e-5, 'Y translation must be preserved');
    assert.equal(arr[2], 0);
    assert.equal(arr[3], 0);
    assert.ok(Math.abs(arr[4] - 0.85) < 1e-5, 'Y translation frame 2 must be preserved');
    assert.equal(arr[5], 0);

    const remainingNodes = mergedDoc.getRoot().listNodes().map((n) => n.getName());
    assert.ok(!remainingNodes.includes('Plinth_Disc'), 'Plinth node must be stripped');
    assert.ok(remainingNodes.includes('headfront'), 'headfront marker node must be preserved');
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
  console.log('PASS 6: tools/merge-animations.mjs --inspect, --dry-run, XZ lock, bone check, plinth strip.');

  console.log('ALL WAVE 6B ANIMATION PIPELINE TESTS PASSED!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
