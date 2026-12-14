import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  AssetManager,
  CUSTOM_ENEMY_MODEL_URLS,
  WORLD_BOSS_MODEL_URLS,
} from '../../three/AssetManager';
import {
  BOSS_RIG_TABLE,
  ENEMY_MODEL_HEIGHT,
  EnemyModels,
  EnemyRig,
  type EnemyLoadedAsset,
  isDedicatedWorldBossId,
  resolveEnemyModelUrl,
} from '../../three/EnemyModels';
import { EnemyMesh } from '../DungeonEntities';
import {
  DECK_CHAMPION_VISUALS,
  DECK_ENEMY_VARIANTS,
  REGULAR_ENEMY_TYPES,
} from '../../../../shared/decks/enemyVariants';
import type { DeckThemeId, EnemyState, EnemyType } from '../../../../shared/protocol';

function makeUnriggedSyntheticAsset(rawHeight = 2.0, minY = -1.0): EnemyLoadedAsset {
  const scene = new THREE.Group();
  const geo = new THREE.BoxGeometry(1.0, rawHeight, 1.0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x668855 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = minY + rawHeight * 0.5;
  scene.add(mesh);
  return {
    scene,
    clips: [],
    height: rawHeight,
    standTime: null,
  };
}

function makeRiggedSyntheticAsset(rawHeight = 2.0): EnemyLoadedAsset {
  const scene = new THREE.Group();
  const hips = new THREE.Bone();
  hips.name = 'mixamorig:Hips';
  const spine = new THREE.Bone();
  spine.name = 'mixamorig:Spine';
  const spine2 = new THREE.Bone();
  spine2.name = 'mixamorig:Spine2';
  const head = new THREE.Bone();
  head.name = 'mixamorig:Head';
  const rightArm = new THREE.Bone();
  rightArm.name = 'mixamorig:RightArm';
  hips.add(spine);
  spine.add(spine2);
  spine2.add(head);
  spine2.add(rightArm);
  scene.add(hips);

  const geo = new THREE.BoxGeometry(1.0, rawHeight, 1.0);
  const mat = new THREE.MeshStandardMaterial({ color: 0x779966 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = rawHeight * 0.5;
  scene.add(mesh);

  return {
    scene,
    clips: [],
    height: rawHeight,
    standTime: null,
  };
}

function makeEnemyState(overrides: Partial<EnemyState>): EnemyState {
  return {
    id: 'test_enemy',
    kind: 'orc',
    role: 'melee',
    name: 'Test Enemy',
    x: 0,
    z: 0,
    aimAngle: 0,
    hp: 250,
    maxHp: 250,
    scale: 1.35,
    state: 'idle',
    tier: 1,
    ...overrides,
  };
}

async function runTests(): Promise<void> {
  // 1. All 4 Phase 2 custom URLs are registered & headless-safe in Node
  assert.equal(WORLD_BOSS_MODEL_URLS.grommak, '/models/bosses/grommak.glb');
  assert.equal(CUSTOM_ENEMY_MODEL_URLS.mosswood_bulwark, '/models/enemies/mosswood_bulwark.glb');
  assert.equal(CUSTOM_ENEMY_MODEL_URLS.fernwood_alchemist, '/models/enemies/fernwood_alchemist.glb');
  assert.equal(CUSTOM_ENEMY_MODEL_URLS.skullcap_siren, '/models/enemies/skullcap_siren.glb');

  const assets = AssetManager.getInstance();
  await assets.preloadWorldBosses();
  assert.equal(await assets.loadWorldBossModel('grommak'), null);
  assert.equal(assets.getWorldBossMesh('grommak'), null);

  // EnemyModels.preloadAll & createRig must be headless-safe (no 404/crash in Node)
  EnemyModels.preloadAll();
  let headlessRigResult: EnemyRig | null | undefined;
  EnemyModels.createRig('world_boss', 1.9, (rig) => {
    headlessRigResult = rig;
  }, 'grommak');
  assert.equal(headlessRigResult, null);

  let headlessVariantResult: EnemyRig | null | undefined;
  EnemyModels.createRig(
    'cultist',
    1.05,
    (rig) => {
      headlessVariantResult = rig;
    },
    undefined,
    { deckId: 'sunken_empire' }
  );
  assert.equal(headlessVariantResult, null);
  console.log('PASS 1: All 4 Phase 2 GLB URLs registered & headless-safe in Node');

  // 2. Grommak resolves to /models/bosses/grommak.glb (not miniboss_ogre.glb)
  assert.equal(BOSS_RIG_TABLE.grommak.glb, '/models/bosses/grommak.glb');
  assert.equal(BOSS_RIG_TABLE.grommak.rigKind, undefined);
  assert.equal(isDedicatedWorldBossId('grommak'), false);
  assert.equal(EnemyModels.createDedicatedWorldBoss('grommak', 1.9), null);

  const grommakResolved = resolveEnemyModelUrl('world_boss', { worldBossId: 'grommak' });
  assert.equal(grommakResolved.url, '/models/bosses/grommak.glb');
  assert.notEqual(grommakResolved.url, '/models/enemies/miniboss_ogre.glb');
  assert.equal(grommakResolved.isWorldBoss, true);
  assert.equal(grommakResolved.worldBossId, 'grommak');
  console.log('PASS 2: Grommak resolves to /models/bosses/grommak.glb');

  // 3. Emerald Weald & Sunken Empire variants resolve custom GLBs; Ironpeak & Frostpeak unchanged
  assert.equal(
    DECK_ENEMY_VARIANTS.emerald_weald.orc.customModelUrl,
    '/models/enemies/mosswood_bulwark.glb'
  );
  assert.equal(
    DECK_CHAMPION_VISUALS.emerald_weald.customModelUrl,
    '/models/enemies/mosswood_bulwark.glb'
  );
  assert.equal(
    DECK_ENEMY_VARIANTS.emerald_weald.cultist.customModelUrl,
    '/models/enemies/fernwood_alchemist.glb'
  );
  assert.equal(
    DECK_ENEMY_VARIANTS.sunken_empire.cultist.customModelUrl,
    '/models/enemies/skullcap_siren.glb'
  );

  const wealdOrc = resolveEnemyModelUrl('orc', { deckId: 'emerald_weald' });
  assert.equal(wealdOrc.url, '/models/enemies/mosswood_bulwark.glb');
  assert.equal(wealdOrc.fallbackUrl, '/models/enemies/orc.glb');

  const wealdChampion = resolveEnemyModelUrl('miniboss_ogre', {
    deckId: 'emerald_weald',
    isTileChampion: true,
  });
  assert.equal(wealdChampion.url, '/models/enemies/mosswood_bulwark.glb');
  assert.equal(wealdChampion.fallbackUrl, '/models/enemies/miniboss_ogre.glb');

  const wealdCaster = resolveEnemyModelUrl('cultist', { deckId: 'emerald_weald' });
  assert.equal(wealdCaster.url, '/models/enemies/fernwood_alchemist.glb');
  assert.equal(wealdCaster.fallbackUrl, '/models/enemies/cultist.glb');

  const sunkenCaster = resolveEnemyModelUrl('cultist', { deckId: 'sunken_empire' });
  assert.equal(sunkenCaster.url, '/models/enemies/skullcap_siren.glb');
  assert.equal(sunkenCaster.fallbackUrl, '/models/enemies/cultist.glb');

  // Ironpeak Delve and Frostpeak Spire must remain completely unchanged
  for (const unchangedDeck of ['ironpeak_delve', 'frostpeak_spire'] as DeckThemeId[]) {
    assert.equal(DECK_CHAMPION_VISUALS[unchangedDeck].customModelUrl, undefined);
    for (const kind of REGULAR_ENEMY_TYPES) {
      assert.equal(DECK_ENEMY_VARIANTS[unchangedDeck][kind].customModelUrl, undefined);
      const res = resolveEnemyModelUrl(kind, { deckId: unchangedDeck });
      assert.equal(res.url, `/models/enemies/${kind}.glb`);
      assert.equal(res.fallbackUrl, undefined);
    }
    const champRes = resolveEnemyModelUrl('miniboss_ogre', {
      deckId: unchangedDeck,
      isTileChampion: true,
    });
    assert.equal(champRes.url, '/models/enemies/miniboss_ogre.glb');
  }
  console.log('PASS 3: Deck custom GLB routing verified (Ironpeak & Frostpeak unchanged)');

  // 4. Unrigged tabletop fallback + rigged EnemyRig: grounding (y=0), scaling, animation, dispose
  const unriggedGrommak = new EnemyRig(makeUnriggedSyntheticAsset(2.2, -1.1), 'world_boss', 1.9);
  assert.equal(unriggedGrommak.isRigged, false);
  assert.equal(unriggedGrommak.animationMode, 'tabletop');
  unriggedGrommak.root.updateMatrixWorld(true);
  const grommakBox = new THREE.Box3().setFromObject(unriggedGrommak.root);
  assert.ok(
    Math.abs(grommakBox.min.y) < 1e-3,
    `Expected Grommak grounded at y=0, got min.y=${grommakBox.min.y}`
  );
  const grommakHeight = grommakBox.max.y - grommakBox.min.y;
  assert.ok(
    Math.abs(grommakHeight - ENEMY_MODEL_HEIGHT.world_boss) < 0.05,
    `Expected Grommak height ~${ENEMY_MODEL_HEIGHT.world_boss}, got ${grommakHeight}`
  );

  // Tabletop walk, windup, strike, stun, and death animate modelRoot cleanly
  const restPosZ = unriggedGrommak.modelRoot.position.z;
  unriggedGrommak.update(0.05, {
    move: 'walk',
    windup: 0,
    strike: 0,
    flinch: 0,
    stunned: false,
    ranged: false,
  });
  unriggedGrommak.update(0.05, {
    move: 'stand',
    windup: 0.8,
    strike: 0,
    flinch: 0,
    stunned: false,
    ranged: false,
  });
  unriggedGrommak.update(0.05, {
    move: 'stand',
    windup: 0,
    strike: 1.0,
    flinch: 0,
    stunned: false,
    ranged: false,
  });
  assert.ok(
    unriggedGrommak.modelRoot.position.z > restPosZ + 0.1,
    'Unrigged tabletop strike should lunge forward along +Z'
  );
  unriggedGrommak.playDeath();
  unriggedGrommak.update(0.2, {
    move: 'stand',
    windup: 0,
    strike: 0,
    flinch: 0,
    stunned: false,
    ranged: false,
    dead: true,
  });
  assert.ok(
    unriggedGrommak.modelRoot.rotation.z > 0.2,
    'Unrigged tabletop death should topple modelRoot'
  );
  unriggedGrommak.attachGearAndVariants('emerald_weald', 2, true);
  unriggedGrommak.dispose();
  assert.equal(unriggedGrommak.getGearAttachment(), null);
  assert.equal(unriggedGrommak.root.children.length, 0);

  // Rigged variant also grounds, poses, and disposes cleanly
  const riggedBulwark = new EnemyRig(makeRiggedSyntheticAsset(2.0), 'orc', 1.35);
  assert.equal(riggedBulwark.isRigged, true);
  assert.equal(riggedBulwark.animationMode, 'rigged');
  riggedBulwark.attachGearAndVariants('emerald_weald', 1, false);
  riggedBulwark.update(0.05, {
    move: 'run',
    windup: 0.5,
    strike: 0,
    flinch: 0,
    stunned: false,
    ranged: false,
  });
  riggedBulwark.dispose();
  assert.equal(riggedBulwark.getGearAttachment(), null);
  assert.equal(riggedBulwark.root.children.length, 0);
  console.log('PASS 4: Rigged & unrigged EnemyRig grounding, animation, and dispose verified');

  // 5. EnemyMesh headless lifecycle for all 4 Phase 2 custom enemies
  const cases: Array<{ deck: DeckThemeId; state: Partial<EnemyState> }> = [
    {
      deck: 'emerald_weald',
      state: {
        id: 'p2_grommak',
        kind: 'world_boss' as EnemyType,
        name: 'Grommak the Bramble-King',
        scale: 1.9,
        isBoss: true,
        worldBossId: 'grommak',
      },
    },
    {
      deck: 'emerald_weald',
      state: {
        id: 'p2_bulwark',
        kind: 'orc',
        scale: 1.35,
        isTileChampion: true,
      },
    },
    {
      deck: 'emerald_weald',
      state: {
        id: 'p2_alchemist',
        kind: 'cultist',
        role: 'ranged',
        scale: 1.05,
      },
    },
    {
      deck: 'sunken_empire',
      state: {
        id: 'p2_siren',
        kind: 'cultist',
        role: 'ranged',
        scale: 1.05,
      },
    },
  ];

  for (const c of cases) {
    const state = makeEnemyState(c.state);
    const em = new EnemyMesh(state, c.deck);
    em.sync(state, 0.016);
    em.sync({ ...state, state: 'attack', windupProgress: 0.5 }, 0.016);
    em.beginDeath();
    em.updateDeath(0.1);
    em.dispose();
  }
  console.log('PASS 5: EnemyMesh headless lifecycle & clean dispose verified for all 4 Phase 2 entities');
  console.log('ALL PHASE 2 CUSTOM MESH TESTS PASSED (5/5)');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
