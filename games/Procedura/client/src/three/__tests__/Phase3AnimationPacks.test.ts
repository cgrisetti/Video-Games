import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  ALL_SHARED_ANIMATION_PACKS,
  CLIP_CROSSFADE_SEC,
  ClipAnimationAdapter,
  ENEMY_CLIP_ROLES,
  HERO_CLIP_ROLES,
  PENDING_SHARED_ANIMATION_PACKS,
  SHARED_ANIMATION_PACK_FILES,
  clearSharedAnimationPackCache,
  isSharedAnimationPackEnabled,
  loadSharedAnimationPack,
  matchClipToRole,
  mergeAnimationClipsByRole,
  preloadSharedAnimationPacks,
} from '../ClipAnimationAdapter';
import { AssetManager } from '../AssetManager';
import { EnemyLoadedAsset, EnemyModels, EnemyRig } from '../EnemyModels';

function buildRiggedHumanoid(useMixamoPrefix = true): THREE.Group {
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
  mk('Head', spine2, 0, 0.25, 0);
  const leftArm = mk('LeftArm', spine2, 0.2, 0.1, 0);
  mk('LeftForeArm', leftArm, 0.25, 0, 0);
  const rightArm = mk('RightArm', spine2, -0.2, 0.1, 0);
  mk('RightForeArm', rightArm, -0.25, 0, 0);
  const leftUpLeg = mk('LeftUpLeg', hips, 0.1, -0.05, 0);
  const leftLeg = mk('LeftLeg', leftUpLeg, 0, -0.4, 0);
  mk('LeftFoot', leftLeg, 0, -0.4, 0);
  const rightUpLeg = mk('RightUpLeg', hips, -0.1, -0.05, 0);
  const rightLeg = mk('RightLeg', rightUpLeg, 0, -0.4, 0);
  mk('RightFoot', rightLeg, 0, -0.4, 0);

  root.updateMatrixWorld(true);
  return root;
}

function buildUnriggedTabletopMesh(): THREE.Group {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 1.4, 0.8),
    new THREE.MeshStandardMaterial({ color: 0x6b7280 })
  );
  mesh.position.y = 0.7;
  root.add(mesh);
  root.updateMatrixWorld(true);
  return root;
}

function makeClip(name: string, bone = 'mixamorig:Spine', angle = 0.35): THREE.AnimationClip {
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle);
  const track = new THREE.QuaternionKeyframeTrack(
    `${bone}.quaternion`,
    [0, 0.4, 0.8],
    [q0.x, q0.y, q0.z, q0.w, q1.x, q1.y, q1.z, q1.w, q0.x, q0.y, q0.z, q0.w]
  );
  return new THREE.AnimationClip(name, 0.8, [track]);
}

async function runTests(): Promise<void> {
  console.log('=== Phase 3 Shared Animation Packs Tests ===');

  // 1. PENDING_SHARED_ANIMATION_PACKS retired for all 3 packs
  assert.equal(PENDING_SHARED_ANIMATION_PACKS.size, 0, 'All Phase 3 shared packs must be retired from PENDING');
  for (const packId of ALL_SHARED_ANIMATION_PACKS) {
    assert.equal(
      PENDING_SHARED_ANIMATION_PACKS.has(packId),
      false,
      `${packId} must not be blocked by PENDING_SHARED_ANIMATION_PACKS`
    );
    assert.equal(
      isSharedAnimationPackEnabled(packId),
      true,
      `isSharedAnimationPackEnabled('${packId}') must be true`
    );
    assert.ok(
      SHARED_ANIMATION_PACK_FILES[packId].startsWith('/models/animations/'),
      `${packId} must point to /models/animations/*.glb`
    );
  }
  console.log('PASS 1: humanoid_core, hero_combat, and enemy_core are enabled (PENDING retired).');

  // 2. Headless Node zero-404 safety preserved
  clearSharedAnimationPackCache();
  let fetchCalls = 0;
  const origFetch = globalThis.fetch;
  (globalThis as unknown as { fetch: typeof fetch }).fetch = (async () => {
    fetchCalls++;
    throw new Error('Headless Node must not perform network fetch for shared animation packs');
  }) as unknown as typeof fetch;

  try {
    assert.equal(typeof (globalThis as { window?: unknown }).window, 'undefined');
    for (const packId of ALL_SHARED_ANIMATION_PACKS) {
      const clips = await loadSharedAnimationPack(packId);
      assert.deepEqual(clips, [], `Headless loadSharedAnimationPack('${packId}') must resolve []`);
    }
    const preloaded = await preloadSharedAnimationPacks();
    assert.equal(preloaded.size, 3);
    const assetPacks = await AssetManager.getInstance().preloadSharedAnimationPacks();
    assert.equal(assetPacks.size, 3);
    EnemyModels.preloadAll();
    assert.equal(fetchCalls, 0, 'Headless Node must make zero fetch calls (zero 404s)');
  } finally {
    (globalThis as unknown as { fetch: typeof fetch }).fetch = origFetch;
  }
  console.log('PASS 2: Headless Node zero-404 safety preserved across all shared pack loaders.');

  // 3. Alias resolution & embedded preference for hero + enemy shared pack clip sets
  assert.equal(matchClipToRole('Idle', HERO_CLIP_ROLES), 'idle');
  assert.equal(matchClipToRole('HitReact', HERO_CLIP_ROLES), 'hit');
  assert.equal(matchClipToRole('Death', HERO_CLIP_ROLES), 'death');
  assert.equal(matchClipToRole('Victory', HERO_CLIP_ROLES), 'victory');
  assert.equal(matchClipToRole('MeleeAttack', HERO_CLIP_ROLES), 'attack1');
  assert.equal(matchClipToRole('Charge', HERO_CLIP_ROLES), 'abilityQ');
  assert.equal(matchClipToRole('HeavyAttack', HERO_CLIP_ROLES), 'abilityW');
  assert.equal(matchClipToRole('SpellCast', HERO_CLIP_ROLES), 'abilityE');
  assert.equal(matchClipToRole('Slam', HERO_CLIP_ROLES), 'abilityR');

  assert.equal(matchClipToRole('Idle', ENEMY_CLIP_ROLES), 'idle');
  assert.equal(matchClipToRole('Windup', ENEMY_CLIP_ROLES), 'heavyWindup');
  assert.equal(matchClipToRole('Attack', ENEMY_CLIP_ROLES), 'meleeAttack');
  assert.equal(matchClipToRole('Cast', ENEMY_CLIP_ROLES), 'darkMagicCast');
  assert.equal(matchClipToRole('HitReact', ENEMY_CLIP_ROLES), 'hit');
  assert.equal(matchClipToRole('Stagger', ENEMY_CLIP_ROLES), 'stagger');
  assert.equal(matchClipToRole('Death', ENEMY_CLIP_ROLES), 'death');

  // Embedded Walking/Running stay preferred when merging humanoid_core + hero_combat
  const embeddedWalk = makeClip('Walking', 'mixamorig:LeftFoot', 0.25);
  const embeddedRun = makeClip('Running', 'mixamorig:LeftFoot', 0.45);
  const sharedWalkDuplicate = makeClip('Walk', 'mixamorig:LeftFoot', 0.99);
  const humanoidCoreClips = [
    makeClip('Idle', 'mixamorig:Spine', 0.1),
    makeClip('HitReact', 'mixamorig:Spine', 0.3),
    makeClip('Death', 'mixamorig:Hips', 0.8),
    makeClip('Victory', 'mixamorig:RightArm', 0.7),
    sharedWalkDuplicate,
  ];
  const heroCombatClips = [
    makeClip('MeleeAttack', 'mixamorig:RightArm', 0.6),
    makeClip('HeavyAttack', 'mixamorig:RightArm', 0.9),
    makeClip('SpellCast', 'mixamorig:LeftArm', 0.5),
    makeClip('Charge', 'mixamorig:Spine', 0.4),
    makeClip('Slam', 'mixamorig:Spine2', 0.85),
  ];

  const mergedHero = mergeAnimationClipsByRole(
    [embeddedWalk, embeddedRun],
    [...humanoidCoreClips, ...heroCombatClips],
    HERO_CLIP_ROLES
  );
  assert.equal(mergedHero.clipMap.get('walk'), embeddedWalk, 'Embedded Walking must stay preferred');
  assert.equal(mergedHero.clipMap.get('run'), embeddedRun, 'Embedded Running must stay preferred');
  for (const role of ['idle', 'walk', 'run', 'attack1', 'abilityQ', 'abilityW', 'abilityE', 'abilityR', 'hit', 'death', 'victory'] as const) {
    assert.ok(mergedHero.clipMap.has(role), `Merged hero clipMap must contain role "${role}"`);
  }

  // Bind on ClipAnimationAdapter with unprefixed skeleton (tests prefix normalization + 0.15s crossfade + dispose)
  const heroRoot = buildRiggedHumanoid(false);
  const heroAdapter = new ClipAnimationAdapter(heroRoot, [embeddedWalk, embeddedRun], {
    roles: HERO_CLIP_ROLES,
  });
  const addedCore = heroAdapter.mergeSharedClips(humanoidCoreClips);
  const addedCombat = heroAdapter.mergeSharedClips(heroCombatClips);
  assert.equal(addedCore, 4, 'humanoid_core adds Idle, HitReact, Death, Victory without overwriting embedded Walk');
  assert.equal(addedCombat, 5, 'hero_combat adds MeleeAttack, HeavyAttack, SpellCast, Charge, Slam');
  assert.equal(heroAdapter.getClip('walk')?.name, 'Walking', 'Embedded Walking preserved on adapter');
  assert.equal(heroAdapter.getClip('run')?.name, 'Running', 'Embedded Running preserved on adapter');
  assert.equal(heroAdapter.getClip('idle')?.tracks[0].name, 'Spine.quaternion', 'mixamorig: prefix normalized');

  assert.equal(CLIP_CROSSFADE_SEC, 0.15);
  assert.equal(heroAdapter.crossFadeTo('idle', 0), true);
  heroAdapter.update(0.05);
  assert.equal(heroAdapter.crossFadeTo('attack1'), true);
  assert.equal(heroAdapter.getLastCrossfadeDuration(), 0.15);
  assert.equal(heroAdapter.getCurrentRole(), 'attack1');
  heroAdapter.update(0.075);
  const idleMid = heroAdapter.getAction('idle')!.getEffectiveWeight();
  const atkMid = heroAdapter.getAction('attack1')!.getEffectiveWeight();
  assert.ok(idleMid > 0 && idleMid < 1, `Expected smooth 0.15s fade-out on idle, got ${idleMid}`);
  assert.ok(atkMid > 0 && atkMid < 1, `Expected smooth 0.15s fade-in on attack1, got ${atkMid}`);

  // Clean disposal
  assert.equal(heroAdapter.isDisposed(), false);
  heroAdapter.dispose();
  assert.equal(heroAdapter.isDisposed(), true);
  assert.equal(heroAdapter.getCurrentRole(), null);
  assert.equal(heroAdapter.getBoundRoles().length, 0);
  assert.equal(heroAdapter.crossFadeTo('idle'), false, 'Disposed adapter refuses transitions');
  assert.equal(heroAdapter.mergeSharedClips(humanoidCoreClips), 0, 'Disposed adapter refuses new clip bindings');
  console.log('PASS 3: Shared pack alias binding, embedded preservation, 0.15s crossfade, and clean dispose.');

  // 4. Procedural fallback for missing clips AND unrigged tabletop meshes
  const partialAdapter = new ClipAnimationAdapter(buildRiggedHumanoid(true), [
    makeClip('Walking'),
    makeClip('Running'),
  ], { roles: HERO_CLIP_ROLES });
  assert.equal(partialAdapter.hasClip('defect'), false);
  assert.equal(partialAdapter.crossFadeTo('defect'), false, 'Missing clip signals procedural fallback');
  assert.equal(partialAdapter.crossFadeTo('run', 0), true);
  partialAdapter.fadeOutToProcedural(0.15);
  assert.equal(partialAdapter.getCurrentRole(), null);
  partialAdapter.dispose();

  // EnemyRig with enemy_core clips merged on top of embedded Walking/Running
  const enemyCoreClips = [
    makeClip('Idle', 'mixamorig:Spine', 0.12),
    makeClip('Windup', 'mixamorig:Spine', 0.4),
    makeClip('Attack', 'mixamorig:RightArm', 0.7),
    makeClip('Cast', 'mixamorig:LeftArm', 0.6),
    makeClip('HitReact', 'mixamorig:Spine', 0.25),
    makeClip('Stagger', 'mixamorig:Head', 0.3),
    makeClip('Death', 'mixamorig:Hips', 0.9),
  ];
  const riggedEnemyAsset: EnemyLoadedAsset = {
    scene: buildRiggedHumanoid(true),
    clips: [makeClip('Walking', 'mixamorig:LeftFoot', 0.1), makeClip('Running', 'mixamorig:LeftFoot', 0.2)],
    height: 2.0,
    standTime: null,
  };
  const riggedEnemy = new EnemyRig(riggedEnemyAsset, 'skeleton', 1.08);
  const enemyAdded = riggedEnemy.clipAdapter.mergeSharedClips(enemyCoreClips);
  assert.equal(enemyAdded, 7, 'enemy_core binds all 7 enemy action roles');
  riggedEnemy.update(0.05, { move: 'stand', windup: 0.7, strike: 0, flinch: 0, stunned: false, ranged: false });
  assert.equal(riggedEnemy.getActiveClipRole(), 'heavyWindup');
  riggedEnemy.update(0.05, { move: 'stand', windup: 0, strike: 1.0, flinch: 0, stunned: false, ranged: false });
  assert.equal(riggedEnemy.getActiveClipRole(), 'meleeAttack');
  riggedEnemy.update(0.05, { move: 'stand', windup: 0, strike: 0, flinch: 0, stunned: true, ranged: false });
  assert.equal(riggedEnemy.getActiveClipRole(), 'stagger');
  assert.equal(riggedEnemy.playDeath(), true);
  assert.equal(riggedEnemy.getActiveClipRole(), 'death');
  riggedEnemy.dispose();
  assert.equal(riggedEnemy.clipAdapter.isDisposed(), true);

  // Unrigged tabletop fallback (0 bones, 0 clips)
  const tabletopAsset: EnemyLoadedAsset = {
    scene: buildUnriggedTabletopMesh(),
    clips: [],
    height: 1.4,
    standTime: null,
  };
  const tabletopEnemy = new EnemyRig(tabletopAsset, 'orc', 1.35);
  assert.equal(tabletopEnemy.isRigged, false);
  assert.equal(tabletopEnemy.animationMode, 'tabletop');
  tabletopEnemy.update(0.05, { move: 'run', windup: 0, strike: 0.8, flinch: 0, stunned: false, ranged: false });
  assert.ok(tabletopEnemy.modelRoot.position.z > 0, 'Unrigged tabletop enemy applies procedural strike lunge');
  tabletopEnemy.update(0.2, { move: 'stand', windup: 0, strike: 0, flinch: 0, stunned: false, ranged: false, dead: true });
  assert.ok(tabletopEnemy.modelRoot.rotation.z > 0.1, 'Unrigged tabletop enemy applies procedural death tilt');
  tabletopEnemy.dispose();
  console.log('PASS 4: Procedural fallback works cleanly for missing clips and unrigged tabletop meshes.');

  console.log('ALL PHASE 3 SHARED ANIMATION PACK TESTS PASSED!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
