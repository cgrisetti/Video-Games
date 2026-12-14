import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CHILL_SLOW_MULT } from '../../../shared/balanceConfig.js';
import {
  AFFIX_COMBAT_TUNING,
  DECK_COMBAT_MODIFIERS,
  resolvePackEnemyKind,
} from '../../../shared/decks/deckEnemyRosters.js';
import type {
  DeckThemeId,
  EnemyEliteAffix,
  EnemyState,
  PlayerState,
  SpawnerType,
} from '../../../shared/protocol.js';
import {
  ENEMY_CONFIGS,
  assignMeleeSurroundGoals,
  applyDeckEnemyCombatModifier,
  applyEliteAffixEffect,
  computeRangedMovement,
  computeSeparationForce,
  resolveDeckPackRoles,
  resolveTileChampionSpawn,
} from '../game/enemyPackAI.js';
import {
  MIXAMO_GEAR_BONES,
  applySelectiveEnemyTint,
  buildBrinemantleSilhouette,
  createEnemyGearAttachment,
} from '../../../client/src/three/EnemyGearSockets.js';

function makeMockHero(id = 'hero_1', x = 0, z = 0): PlayerState {
  return {
    id,
    name: 'Tester',
    heroClass: 'garrik',
    ready: true,
    connected: true,
    slotIndex: 0,
    team: 'crimson',
    kills: 0,
    deaths: 0,
    hasBounty: false,
    hasBoardingPass: false,
    x,
    z,
    vx: 0,
    vz: 0,
    aimAngle: 0,
    animState: 'idle',
    isPlacingTile: false,
    hp: 300,
    maxHp: 300,
    armorStacks: 0,
    rootTimer: 0,
    level: 1,
    xp: 0,
    xpToNext: 100,
    gold: 50,
    bankedScore: 0,
    moveSpeed: 6,
    attackDamage: 30,
    respawnTimer: 0,
    cooldowns: { lmb: 0, q: 0, w: 0, e: 0, r: 0 },
    activeBuffs: { speed: 0, damage: 0, shield: 0, chilled: 0, burning: 0 },
    skillNodes: [],
    skillPoints: 0,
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
}

function buildSyntheticEnemyLoadedAsset() {
  const root = new THREE.Group();
  const mkBone = (name: string, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const hips = mkBone('mixamorig:Hips', root, 0, 0.9, 0);
  const spine = mkBone('mixamorig:Spine', hips, 0, 0.2, 0);
  const spine2 = mkBone('mixamorig:Spine2', spine, 0, 0.3, 0);
  mkBone('mixamorig:Head', spine2, 0, 0.25, 0);
  const leftArm = mkBone('mixamorig:LeftArm', spine2, 0.22, 0.1, 0);
  mkBone('mixamorig:LeftForeArm', leftArm, 0.25, 0, 0);
  const rightArm = mkBone('mixamorig:RightArm', spine2, -0.22, 0.1, 0);
  const rightForeArm = mkBone('mixamorig:RightForeArm', rightArm, -0.25, 0, 0);
  mkBone('mixamorig:RightHand', rightForeArm, -0.22, 0, 0);

  const meshGeo = new THREE.BoxGeometry(0.4, 1.0, 0.3);
  const meshMat = new THREE.MeshStandardMaterial({ color: 0xcfc4ab, roughness: 0.7 });
  const bodyMesh = new THREE.Mesh(meshGeo, meshMat);
  bodyMesh.position.y = 1.0;
  root.add(bodyMesh);
  root.updateMatrixWorld(true);

  return {
    scene: root,
    clips: [],
    height: 2.0,
    standTime: null,
  };
}

console.log('=== Running Wave 7C Deck+Tile Enemy & Gear Socket Tests ===');

// 1. All 4 decks produce distinct spawner pack rosters & variant names per spawner type
{
  const decks: DeckThemeId[] = [
    'emerald_weald',
    'ironpeak_delve',
    'frostpeak_spire',
    'sunken_empire',
  ];
  const spawners: SpawnerType[] = ['goblin_camp', 'crypt_mound', 'cult_portal'];

  const spawnerNames = new Set<string>();
  const packSignaturesBySpawner = new Map<SpawnerType, Set<string>>();

  for (const spawner of spawners) {
    packSignaturesBySpawner.set(spawner, new Set<string>());
    for (const deck of decks) {
      const packT3 = resolveDeckPackRoles(deck, spawner, 3, false);
      spawnerNames.add(packT3.spawnerVariantName);
      assert.equal(packT3.members.length, 5, `${deck}/${spawner} Tier 3 pack has 5 members`);
      for (const m of packT3.members) {
        assert.equal(m.deckId, deck);
        assert.ok(m.variantName.length > 0, `${deck}/${spawner} member has variantName`);
      }
      const sig = packT3.members.map((m) => `${m.kind}:${m.variantName}`).join('|');
      packSignaturesBySpawner.get(spawner)!.add(sig);

      const reinforce = resolveDeckPackRoles(deck, spawner, 2, true);
      assert.equal(reinforce.members.length, 2, `${deck}/${spawner} reinforce pack has 2 members`);
      assert.deepEqual(
        reinforce.members.map((m) => m.role),
        ['melee', 'ranged']
      );
    }
    assert.equal(
      packSignaturesBySpawner.get(spawner)!.size,
      4,
      `${spawner} produces 4 distinct deck pack rosters across the 4 decks`
    );
  }
  assert.equal(spawnerNames.size, 12, 'All 4 decks x 3 spawners have unique spawnerVariantName');

  // Backward compatibility check on existing enemyPackAI exports
  assert.ok(ENEMY_CONFIGS.goblin.hp > 0 && ENEMY_CONFIGS.orc.hp > 0);
  const hero = makeMockHero('h1', 0, 0);
  const goals = assignMeleeSurroundGoals(
    [
      {
        id: 'e1',
        kind: 'goblin',
        role: 'melee',
        name: 'Goblin',
        x: 3,
        z: 0,
        aimAngle: 0,
        hp: 100,
        maxHp: 100,
        scale: 1,
        state: 'chase',
        moveSpeed: 4,
        contactDamage: 15,
        stunTimer: 0,
      },
    ],
    [hero]
  );
  assert.equal(goals.get('e1')?.targetPlayerId, 'h1');
  const sep = computeSeparationForce(
    {
      id: 'e1',
      kind: 'goblin',
      role: 'melee',
      name: 'G',
      x: 0,
      z: 0,
      aimAngle: 0,
      hp: 100,
      maxHp: 100,
      scale: 1,
      state: 'chase',
      moveSpeed: 4,
      contactDamage: 15,
      stunTimer: 0,
    },
    []
  );
  assert.deepEqual(sep, [0, 0]);
  const rangedMove = computeRangedMovement(
    {
      id: 'r1',
      kind: 'goblin_archer',
      role: 'ranged',
      name: 'GA',
      x: 10,
      z: 0,
      aimAngle: 0,
      hp: 100,
      maxHp: 100,
      scale: 1,
      state: 'chase',
      moveSpeed: 4,
      contactDamage: 15,
      stunTimer: 0,
    },
    hero,
    0,
    0
  );
  assert.equal(rangedMove.inSweetSpot, true);
  console.log('PASS 7C-1: Distinct per-deck spawner rosters & backward-compatible AI verified.');
}

// 2. Card / PokerRole-specific named mini-bosses & affixes + Q3 strict deck guard
{
  const wealdFace = resolveTileChampionSpawn(
    'emerald_weald',
    { pokerRole: 'face_geometry', dangerTier: 2 },
    true
  );
  assert.equal(wealdFace.variantName, 'Briarwood Toll-Ogre');
  assert.equal(wealdFace.affix, 'briar_thorns');

  const wealdAce = resolveTileChampionSpawn(
    'emerald_weald',
    { pokerRole: 'ace_landmark', dangerTier: 3 },
    true
  );
  assert.equal(wealdAce.variantName, 'Grove Warden');

  const ironFace = resolveTileChampionSpawn(
    'ironpeak_delve',
    { cardId: 'ironpeak_delve_07_a', dangerTier: 2 },
    true
  );
  assert.equal(ironFace.variantName, 'Ironpeak Forgesmith');
  assert.equal(ironFace.affix, 'cinder_bound');

  const ironAce = resolveTileChampionSpawn(
    'ironpeak_delve',
    { cardId: 'ironpeak_delve_10_b', pokerRole: 'ace_landmark', dangerTier: 3 },
    true
  );
  assert.equal(ironAce.variantName, 'Cinder-Forge Overseer');

  const frostAce = resolveTileChampionSpawn(
    'frostpeak_spire',
    { pokerRole: 'ace_landmark', dangerTier: 3 },
    true
  );
  assert.equal(frostAce.variantName, 'Rime-Jarl');
  assert.equal(frostAce.affix, 'rime_plated');

  const frostFace = resolveTileChampionSpawn(
    'frostpeak_spire',
    { pokerRole: 'face_geometry', dangerTier: 2 },
    true
  );
  assert.equal(frostFace.variantName, 'Glacier Executioner');

  const sunkenAce = resolveTileChampionSpawn(
    'sunken_empire',
    { pokerRole: 'ace_landmark', dangerTier: 3 },
    true
  );
  assert.equal(sunkenAce.variantName, 'Gilded Brine-Warden');
  assert.equal(sunkenAce.affix, 'gilded');
  assert.ok(sunkenAce.goldBonus > wealdAce.goldBonus, 'Gilded champion yields highest gold bonus');
  assert.ok(sunkenAce.xpBonus > 0 && sunkenAce.scaleMult > 1.0 && sunkenAce.hpMult > 1.0 && sunkenAce.dmgMult > 1.0);

  const sunkenFace = resolveTileChampionSpawn(
    'sunken_empire',
    { pokerRole: 'face_geometry', dangerTier: 2 },
    true
  );
  assert.equal(sunkenFace.variantName, 'Abyssal Tax-Bailiff');

  // Non-champion elite fallback when isTileChampion = false
  const nonChamp = resolveTileChampionSpawn('ironpeak_delve', { pokerRole: 'ace_landmark' }, false);
  assert.equal(nonChamp.isTileChampion, false);
  assert.equal(nonChamp.variantName, 'Forgesmith-Orc');

  // Strict Q3 deck isolation in non-prod
  const prevEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'test';
    assert.throws(() => resolveDeckPackRoles('bad_deck' as any, 'goblin_camp', 1), /DECK_FALLBACK/);
    assert.throws(() => resolveTileChampionSpawn(null, null, true), /DECK_FALLBACK/);
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
  console.log('PASS 7C-2: Named tile champions, pokerRole/cardId overrides & Q3 strict guard verified.');
}

// 3. Future-archetype extensibility (resolvePackEnemyKind)
{
  const slotResult = resolvePackEnemyKind(
    { enemyType: 'cultist', futureRoleTag: 'shaman' },
    new Set(['shaman'])
  );
  assert.equal(slotResult, 'shaman');

  const expandedPack = resolveDeckPackRoles(
    'emerald_weald',
    'cult_portal',
    3,
    false,
    ['shaman', 'warden', 'stalker']
  );
  const kinds = expandedPack.members.map((m) => m.kind as string);
  assert.ok(kinds.includes('stalker'), 'Future stalker promotes seamlessly when available');
  assert.ok(kinds.includes('shaman'), 'Future shaman promotes seamlessly when available');
  assert.ok(kinds.includes('warden'), 'Future warden promotes seamlessly when available');

  const futureChamp = resolveTileChampionSpawn(
    'emerald_weald',
    { pokerRole: 'ace_landmark', dangerTier: 3 },
    true,
    ['warden']
  );
  assert.equal(futureChamp.kind as string, 'warden');
  console.log('PASS 7C-3: Future EnemyType extensibility via availableEnemyTypes verified.');
}

// 4. Deck combat modifiers (burning, canonical CHILL_SLOW_MULT, root-tether, inward pull)
{
  // Ironpeak: burning on regular hits & hexes
  const hIron = makeMockHero('h_iron');
  let burnDmg = 0;
  const rIron = applyDeckEnemyCombatModifier('ironpeak_delve', 'goblin', hIron, false, {
    applyDamage: (_t, amt) => {
      burnDmg += amt;
    },
  });
  assert.equal(rIron.applied, true);
  assert.equal(rIron.statusApplied, 'burning');
  assert.ok(hIron.activeBuffs.burning >= DECK_COMBAT_MODIFIERS.ironpeak_delve.onHitEffect.durationSec);
  assert.equal(burnDmg, DECK_COMBAT_MODIFIERS.ironpeak_delve.onHitEffect.dpsOrPct);

  // Frostpeak: canonical CHILL_SLOW_MULT via activeBuffs.chilled
  const hFrost = makeMockHero('h_frost');
  const rFrost = applyDeckEnemyCombatModifier('frostpeak_spire', 'skeleton', hFrost, false);
  assert.equal(rFrost.applied, true);
  assert.equal(rFrost.chillMult, CHILL_SLOW_MULT);
  assert.ok(hFrost.activeBuffs.chilled > 0);

  // Weald: eliteOnly on-hit skipped for trash mob, applied for elite/hex with root-tether
  const hWeald = makeMockHero('h_weald');
  const rWealdTrash = applyDeckEnemyCombatModifier('emerald_weald', 'goblin', hWeald, false);
  assert.equal(rWealdTrash.applied, false);
  assert.equal(hWeald.rootTimer, 0);

  const rWealdElite = applyDeckEnemyCombatModifier('emerald_weald', 'orc', hWeald, false);
  assert.equal(rWealdElite.applied, true);
  assert.equal(rWealdElite.statusApplied, 'root_tether');
  assert.ok((hWeald.rootTimer ?? 0) > 0 && hWeald.activeBuffs.chilled > 0);
  assert.equal(rWealdElite.chillMult, CHILL_SLOW_MULT);

  // Sunken: inward pull + canonical chill on elite / hex
  const hSunken = makeMockHero('h_sunken', 10, 0);
  let pulledDist = 0;
  const rSunken = applyDeckEnemyCombatModifier('sunken_empire', 'cultist', hSunken, true, {
    sourceX: 2,
    sourceZ: 0,
    pullToward: (hero, ox, oz, dist) => {
      pulledDist = dist;
      const d = Math.hypot(ox - hero.x, oz - hero.z) || 1;
      hero.x += ((ox - hero.x) / d) * dist;
    },
  });
  assert.equal(rSunken.applied, true);
  assert.equal(rSunken.statusApplied, 'inward_pull');
  assert.ok(pulledDist > 1.0 && hSunken.x < 10);
  assert.ok(hSunken.activeBuffs.chilled > 0);
  console.log('PASS 7C-4: Deck combat modifiers (burn, canonical chill, root-tether, pull) verified.');
}

// 5. Elite affix combat effects (cinder_bound, rime_plated, briar_thorns, gilded)
{
  const hero = makeMockHero('h_affix', 1, 1);
  const enemy = {
    id: 'el1',
    kind: 'orc',
    role: 'melee',
    name: 'Champion',
    x: 1.5,
    z: 1.0,
    aimAngle: 0,
    hp: 500,
    maxHp: 500,
    scale: 1.4,
    state: 'chase',
  } as EnemyState;

  // briar_thorns light reflect
  const startHp = hero.hp;
  const briarRes = applyEliteAffixEffect('briar_thorns', hero, enemy, {
    trigger: 'on_hit_taken',
    damageDealt: 100,
  });
  assert.equal(briarRes.reflectedDamage, Math.round(100 * AFFIX_COMBAT_TUNING.briar_thorns.thornsReflectPct));
  assert.equal(hero.hp, startHp - briarRes.reflectedDamage);

  // rime_plated chills attacker
  const rimeRes = applyEliteAffixEffect('rime_plated', hero, enemy, { trigger: 'on_hit_taken', damageDealt: 50 });
  assert.ok(rimeRes.chilledAttackerSec > 0 && hero.activeBuffs.chilled > 0);

  // cinder_bound death ember burst
  let burstTriggered = false;
  const cinderRes = applyEliteAffixEffect('cinder_bound', hero, enemy, {
    trigger: 'on_death',
    aoeEmberBurst: (_x, _z, radius, dmg) => {
      burstTriggered = radius > 0 && dmg > 0;
    },
  });
  assert.equal(burstTriggered, true);
  assert.ok(cinderRes.emberBurstDamage > 0 && cinderRes.emberBurstRadius > 0);

  // gilded bonus armor + bonus gold
  const startGold = hero.gold;
  const gildedSpawn = applyEliteAffixEffect('gilded', hero, enemy, { trigger: 'on_spawn' });
  assert.ok(gildedSpawn.armorMitigationMult < 1.0);
  const gildedDeath = applyEliteAffixEffect('gilded', hero, enemy, { trigger: 'on_death' });
  assert.equal(gildedDeath.bonusGold, AFFIX_COMBAT_TUNING.gilded.bonusGold);
  assert.equal(hero.gold, startGold + AFFIX_COMBAT_TUNING.gilded.bonusGold);
  console.log('PASS 7C-5: All 4 elite affix combat hooks verified.');
}

// 6. EnemyGearSockets, selective tint, Brinemantle silhouette, EnemyRig bone sockets & disposal
{
  const decks: DeckThemeId[] = [
    'emerald_weald',
    'ironpeak_delve',
    'frostpeak_spire',
    'sunken_empire',
  ];
  const affixes: EnemyEliteAffix[] = ['briar_thorns', 'cinder_bound', 'rime_plated', 'gilded'];

  for (let i = 0; i < decks.length; i++) {
    const deck = decks[i];
    const affix = affixes[i];
    const att = createEnemyGearAttachment('skeleton', deck, 3, true, affix);
    assert.ok(att.sockets.length >= 4, `${deck} Tier 3 elite skeleton mounts multiple Mixamo bones`);
    const boneNames = att.sockets.map((s) => s.boneName);
    assert.ok(boneNames.includes(MIXAMO_GEAR_BONES.HEAD), `${deck} attaches to Head`);
    assert.ok(boneNames.includes(MIXAMO_GEAR_BONES.SPINE2), `${deck} attaches to Spine2`);
    assert.ok(boneNames.includes(MIXAMO_GEAR_BONES.LEFT_FOREARM), 'Tier 3 skeleton has buckler on LeftForeArm');

    // Verify painterly PBR (no BackSide cel outline meshes)
    let meshCount = 0;
    for (const s of att.sockets) {
      s.group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (!m.isMesh) return;
        meshCount++;
        const mat = m.material as THREE.MeshStandardMaterial;
        assert.equal(mat.isMeshStandardMaterial, true, 'Gear attachments use MeshStandardMaterial PBR');
        assert.notEqual(mat.side, THREE.BackSide, 'Zero cel-shaded BackSide outline meshes');
      });
    }
    assert.ok(meshCount > 0);
    att.dispose();
    assert.equal(att.isDisposed(), true, `${deck} attachment disposes cleanly`);
  }

  // Tier III goblin_archer fuse-cask backpack on Spine2
  const archerAtt = createEnemyGearAttachment('goblin_archer', 'ironpeak_delve', 3, false);
  const spineSocket = archerAtt.sockets.find((s) => s.boneName === MIXAMO_GEAR_BONES.SPINE2);
  assert.ok(spineSocket, 'goblin_archer mounts Spine2 socket');
  const hasFuseCask = spineSocket.group.children.some((c) => c.name === 'Tier3GoblinFuseCask');
  assert.equal(hasFuseCask, true, 'Tier III goblin_archer carries volatile fuse-cask backpack');
  archerAtt.dispose();

  // Selective PBR tint preserves pale bone & attaches shader mask without flat color wash
  const boneMat = new THREE.MeshStandardMaterial({ color: 0xd8ceb8, roughness: 0.65 });
  const initialColorHex = boneMat.color.getHex();
  const tinted = applySelectiveEnemyTint(boneMat, 0xb44c28, 0.34, 0xf97316, 0.2);
  assert.equal(tinted, true);
  assert.equal(boneMat.color.getHex(), initialColorHex, 'Base material color is not flat-washed');
  assert.equal(typeof boneMat.onBeforeCompile, 'function');
  assert.equal(boneMat.customProgramCacheKey(), 'procedura-enemy-selective-tint-v1');
  boneMat.dispose();

  // Brinemantle drowned emperor silhouette
  const brimeMats: THREE.Material[] = [];
  const brimeGroup = buildBrinemantleSilhouette(brimeMats);
  assert.equal(brimeGroup.name, 'BrinemantleSilhouette');
  assert.ok(brimeGroup.children.length >= 12, 'Brinemantle silhouette has crown, mantle, pauldrons, scepter');
  assert.ok(brimeMats.length >= 6, 'Brinemantle registers created materials for disposal');
  for (const m of brimeMats) m.dispose();
  brimeGroup.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
  });

  // EnemyRig bone lookup + attachGearAndVariants + enabled enemy_core pack + dispose()
  const enemyModelsPath = '../../../client/src/three/' + 'EnemyModels.js';
  const clipAdapterPath = '../../../client/src/three/' + 'ClipAnimationAdapter.js';
  const enemyModelsMod = await import(/* @vite-ignore */ enemyModelsPath);
  const clipAdapterMod = await import(/* @vite-ignore */ clipAdapterPath);

  assert.equal(
    clipAdapterMod.isSharedAnimationPackEnabled('enemy_core'),
    true,
    'enemy_core.glb is now shipped and enabled in ClipAnimationAdapter'
  );
  const rig = new enemyModelsMod.EnemyRig(buildSyntheticEnemyLoadedAsset(), 'skeleton', 1.08);
  assert.ok(rig.getBone('mixamorig:Head') !== null);
  assert.ok(rig.getBone('Spine2') !== null);
  assert.ok(rig.getBone('LeftForeArm') !== null);
  assert.ok(rig.getBone('RightHand') !== null);

  const attached = rig.attachGearAndVariants('sunken_empire', 3, true, 'gilded');
  assert.equal(rig.getGearAttachment(), attached);
  assert.equal(attached.isDisposed(), false);
  assert.ok(rig.getBone('LeftForeArm')!.children.length > 0, 'Buckler mounted onto LeftForeArm bone');

  rig.dispose();
  assert.equal(attached.isDisposed(), true, 'EnemyRig.dispose() disposes attached socket geometries & materials');
  assert.equal(rig.getGearAttachment(), null);
  assert.equal(rig.getBone('LeftForeArm')!.children.length, 0, 'Detached socket group from bone on dispose');

  // Q3 strict deck isolation on EnemyGearSockets (throws in non-prod, logs + falls back in prod)
  const prevGearEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'test';
    assert.throws(() => createEnemyGearAttachment('goblin', null, 1), /DECK_FALLBACK/);
    assert.throws(
      () => createEnemyGearAttachment('goblin', 'unknown_deck' as any, 1),
      /DECK_FALLBACK/
    );
    const rig2 = new enemyModelsMod.EnemyRig(buildSyntheticEnemyLoadedAsset(), 'skeleton', 1.08);
    assert.throws(() => rig2.attachGearAndVariants(null, 1, false), /DECK_FALLBACK/);
    rig2.dispose();

    process.env.NODE_ENV = 'production';
    const origErr = console.error;
    let fallbackLogs = 0;
    console.error = () => {
      fallbackLogs += 1;
    };
    try {
      const prodAtt = createEnemyGearAttachment('goblin', null, 1);
      assert.equal(prodAtt.deckId, 'emerald_weald');
      prodAtt.dispose();
    } finally {
      console.error = origErr;
    }
    assert.equal(fallbackLogs, 1);
  } finally {
    process.env.NODE_ENV = prevGearEnv;
  }
  console.log('PASS 7C-6: EnemyGearSockets, selective tint, Brinemantle silhouette & EnemyRig disposal verified.');
}

console.log('=== Wave 7C Deck+Tile Enemy & Gear Socket Tests PASSED ===');
