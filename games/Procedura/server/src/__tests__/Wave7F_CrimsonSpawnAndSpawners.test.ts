import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SPAWNER_CONFIG, TILE_TIERS, computeTileDangerTier } from '../../../shared/balance/pve.js';
import type { DeckThemeId, SpawnerState } from '../../../shared/protocol.js';
import { DECK_THEME_LIST, getCardById, getDeckCards } from '../../../shared/themedDecks.js';
import { MapGridAndSpineBuilder, SPINE_COORDS } from '../game/MapGridAndSpineBuilder.js';
import {
  SPAWNER_FOG_ANCHOR_HP_BAR_Y,
  SPAWNER_HP_BAR_PROXIMITY_RADIUS,
  SPAWNER_HP_BAR_Y,
  SpawnerHealthBar,
} from '../../../client/src/entities/SpawnerHealthBar.js';

console.log('=== Wave 7F: Crimson North Spawn & Mob Spawn Camp Health Bars ===');

// 1. MapGridAndSpineBuilder: seed-varied, Tier I, deck-isolated, symmetric (-1,-2) & (+1,+2)
{
  const decks = DECK_THEME_LIST.map((d) => d.id) as DeckThemeId[];
  const fountains = [
    { gridX: SPINE_COORDS.RED_FOUNTAIN.gridX, gridZ: SPINE_COORDS.RED_FOUNTAIN.gridZ },
    { gridX: SPINE_COORDS.BLUE_FOUNTAIN.gridX, gridZ: SPINE_COORDS.BLUE_FOUNTAIN.gridZ },
  ];

  for (const deck of decks) {
    const deckCardIds = new Set(getDeckCards(deck).map((c) => c.id));

    // Backward-compatible call without seed
    const noSeed = MapGridAndSpineBuilder.buildCoreSpineAndFountains(deck);
    assert.equal(noSeed.starterBundles.length, 2, `${deck}: expected 2 starter bundles`);
    const noSeedRed = noSeed.starterBundles[0];
    const noSeedBlue = noSeed.starterBundles[1];
    assert.ok(deckCardIds.has(noSeedRed.tile.cardId), `${deck}: no-seed red starter belongs to deck`);
    assert.ok(deckCardIds.has(noSeedBlue.tile.cardId), `${deck}: no-seed blue starter belongs to deck`);
    for (const req of ['W', 'E', 'S'] as const) {
      assert.ok(noSeedRed.tile.exits.includes(req), `${deck}: no-seed (-1,-2) includes ${req}`);
    }
    for (const req of ['E', 'W', 'N'] as const) {
      assert.ok(noSeedBlue.tile.exits.includes(req), `${deck}: no-seed (+1,+2) includes ${req}`);
    }

    const seenCards = new Set<string>();
    const seenBiomes = new Set<string>();
    const seenRotations = new Set<number>();

    for (let i = 0; i < 48; i++) {
      const seed = 1000 + i * 7919;
      const { starterBundles } = MapGridAndSpineBuilder.buildCoreSpineAndFountains(deck, seed);
      const rb = starterBundles.find((b) => b.tile.gridX === -1 && b.tile.gridZ === -2);
      const bb = starterBundles.find((b) => b.tile.gridX === 1 && b.tile.gridZ === 2);
      assert.ok(rb && bb, `${deck} seed=${seed}: both (-1,-2) and (+1,+2) starter bundles present`);

      assert.ok(deckCardIds.has(rb.tile.cardId), `${deck}: starter card ${rb.tile.cardId} isolated to deck`);
      const card = getCardById(deck, rb.tile.cardId)!;
      assert.ok(card, `${deck}: starter card resolves via deck-scoped lookup`);
      assert.equal(card.tier, 'frontier', `${deck}: starter card ${card.id} must be frontier`);
      assert.ok(!card.forceDangerTier || card.forceDangerTier === 1, `${deck}: starter card ${card.id} cannot force Tier II/III`);
      assert.ok(card.spawnerCount <= 2, `${deck}: starter card ${card.id} excludes 3-spawner gauntlets`);
      assert.ok(card.baseExits.length >= 3, `${deck}: starter card ${card.id} has 3+ exits`);

      // Tier I check
      const redTier = computeTileDangerTier(rb.tile.gridX, rb.tile.gridZ, rb.tile.tier === 'landmark', fountains);
      const blueTier = computeTileDangerTier(bb.tile.gridX, bb.tile.gridZ, bb.tile.tier === 'landmark', fountains);
      assert.equal(redTier, 1, `${deck}: (-1,-2) stays Tier I`);
      assert.equal(blueTier, 1, `${deck}: (+1,+2) stays Tier I`);

      // Symmetric fairness across teams
      assert.equal(rb.tile.cardId, bb.tile.cardId, `${deck} seed=${seed}: Crimson and Cobalt share cardId`);
      assert.equal(rb.tile.biome, bb.tile.biome, `${deck} seed=${seed}: Crimson and Cobalt share biome`);
      assert.equal(bb.tile.rotation, (rb.tile.rotation + 2) % 4, `${deck} seed=${seed}: Cobalt rotates +180deg from Crimson`);
      assert.equal(rb.spawners.length, bb.spawners.length, `${deck} seed=${seed}: symmetric spawner count`);

      // Required exits never dropped
      for (const req of ['W', 'E', 'S'] as const) {
        assert.ok(rb.tile.exits.includes(req), `${deck} seed=${seed}: (-1,-2) covers ${req}`);
      }
      for (const req of ['E', 'W', 'N'] as const) {
        assert.ok(bb.tile.exits.includes(req), `${deck} seed=${seed}: (+1,+2) covers ${req}`);
      }

      // Flavor preserved in tile.name & strategicTag
      assert.ok(rb.tile.name.includes(card.name), `${deck}: (-1,-2) tile.name includes card name (${rb.tile.name})`);
      assert.ok(bb.tile.name.includes(card.name), `${deck}: (+1,+2) tile.name includes card name (${bb.tile.name})`);
      assert.ok(rb.tile.strategicTag.includes(card.strategicTag), `${deck}: (-1,-2) strategicTag preserves card flavor`);

      seenCards.add(rb.tile.cardId);
      seenBiomes.add(rb.tile.biome);
      seenRotations.add(rb.tile.rotation);
    }

    assert.ok(seenCards.size >= 4, `${deck}: (-1,-2) varied across matches (saw ${seenCards.size} cards)`);
    assert.ok(seenBiomes.size >= 3, `${deck}: (-1,-2) varied across biomes (saw ${seenBiomes.size} biomes)`);
    assert.ok(seenRotations.size >= 2, `${deck}: (-1,-2) varied across rotations (saw ${seenRotations.size} rotations)`);
  }

  console.log('PASS 1: All 4 decks vary (-1,-2) across seeds, stay Tier I, mirror (+1,+2), and keep required exits.');
}

// 2. SpawnerHealthBar: elevation, depthTest=false, renderOrder 46..52, tier styling, badges, chip, pips, 20m visibility, cleanup
{
  const makeSpawner = (overrides: Partial<SpawnerState> = {}): SpawnerState => ({
    id: 'sp_test_1',
    tileId: 'tile_-1_-2',
    kind: 'goblin_camp',
    name: 'Goblin Totem',
    x: 10,
    z: 20,
    hp: 1073,
    maxHp: 1073,
    tier: 2,
    isFogAnchor: false,
    awake: false,
    warded: false,
    wavesSent: 0,
    maxReinforcements: 2,
    halfWaveFired: false,
    ...overrides,
  });

  // Elevation & mounting
  const root = new THREE.Group();
  const bar = new SpawnerHealthBar(makeSpawner({ tier: 2, isFogAnchor: false }));
  bar.mount(root);
  assert.ok(bar.barGroup.position.y >= 5.25, `bar mounts at y >= 5.25 (got ${bar.barGroup.position.y})`);
  assert.equal(bar.barGroup.position.y, SPAWNER_HP_BAR_Y);

  const fogBar = new SpawnerHealthBar(makeSpawner({ tier: 3, isFogAnchor: true, hp: 1815, maxHp: 1815 }));
  assert.equal(fogBar.barGroup.position.y, SPAWNER_FOG_ANCHOR_HP_BAR_Y);
  assert.ok(fogBar.barGroup.position.y >= 5.55);

  // Materials & renderOrder 46..52 on every barGroup element
  bar.barGroup.traverse((obj) => {
    const anyObj = obj as THREE.Mesh & THREE.Sprite;
    if (!anyObj.isMesh && !anyObj.isSprite) return;
    assert.ok(
      anyObj.renderOrder >= 46 && anyObj.renderOrder <= 52,
      `bar element ${anyObj.name || anyObj.type} renderOrder ${anyObj.renderOrder} must be in 46..52`
    );
    const mat = anyObj.material as THREE.Material;
    assert.equal(mat.depthTest, false, `${anyObj.name || anyObj.type} depthTest must be false`);
    assert.equal(mat.depthWrite, false, `${anyObj.name || anyObj.type} depthWrite must be false`);
    assert.equal(mat.transparent, true, `${anyObj.name || anyObj.type} transparent must be true`);
    assert.equal(mat.side, THREE.DoubleSide, `${anyObj.name || anyObj.type} side must be DoubleSide`);
  });

  // Tier widths, frame colors, and Fog Anchor violet halo preserving tier frame
  const fogHalo = fogBar.barGroup.getObjectByName('SpawnerFogHalo')!;
  const fogFrame = fogBar.barGroup.getObjectByName('SpawnerHpFrame') as THREE.Mesh;
  assert.equal(fogHalo.visible, true, 'Fog anchor shows violet outer halo');
  assert.equal(
    (fogFrame.material as THREE.MeshBasicMaterial).color.getHex(),
    0xe05a3a,
    'Fog anchor preserves Tier III frame trim'
  );
  assert.equal(fogBar.getDebugState().barWidth, 2.35, 'Tier III width is 2.35');

  const t1Bar = new SpawnerHealthBar(makeSpawner({ tier: 1, hp: 578, maxHp: 578 }));
  const t1Frame = t1Bar.barGroup.getObjectByName('SpawnerHpFrame') as THREE.Mesh;
  assert.equal((t1Frame.material as THREE.MeshBasicMaterial).color.getHex(), 0x8a6a35);
  assert.equal(t1Bar.getDebugState().barWidth, 1.85);
  assert.equal(t1Bar.barGroup.getObjectByName('SpawnerFogHalo')!.visible, false);
  t1Bar.dispose();

  // 250 HP notches & 50% desperation-wave tick mark
  const visibleNotchesT2 = bar.barGroup.children.filter(
    (c) => c.visible && c.renderOrder === 51 && c.name !== 'SpawnerHalfWaveTick'
  );
  assert.equal(visibleNotchesT2.length, 4, '1073 HP has 4 notches (250, 500, 750, 1000)');
  const halfTick = bar.barGroup.getObjectByName('SpawnerHalfWaveTick')!;
  assert.equal(halfTick.visible, true, '50% tick visible while !halfWaveFired');

  // Proximity visibility widened to SPAWNER_CONFIG.wakeRadius (20m)
  assert.equal(SPAWNER_HP_BAR_PROXIMITY_RADIUS, SPAWNER_CONFIG.wakeRadius);
  assert.equal(SPAWNER_HP_BAR_PROXIMITY_RADIUS, 20);
  let heroPos = { x: 10 + 21, z: 20 }; // 21m away
  const proxBar = new SpawnerHealthBar(makeSpawner({ hp: 1073, maxHp: 1073, awake: false }), {
    isHeroNear: (sx, sz, r) => Math.hypot(heroPos.x - sx, heroPos.z - sz) <= r,
  });
  proxBar.sync(makeSpawner({ hp: 1073, maxHp: 1073, awake: false }), 1.0);
  assert.equal(proxBar.barGroup.visible, false, 'Hidden at 21m when full HP and asleep');

  heroPos = { x: 10 + 19, z: 20 }; // 19m away (< 20m wakeRadius)
  proxBar.sync(makeSpawner({ hp: 1073, maxHp: 1073, awake: false }), 1.1);
  assert.equal(proxBar.barGroup.visible, true, 'Visible at 19m within 20m wakeRadius');

  heroPos = { x: 10 + 35, z: 20 }; // far away, but awake
  proxBar.sync(makeSpawner({ hp: 1073, maxHp: 1073, awake: true }), 1.2);
  assert.equal(proxBar.barGroup.visible, true, 'Visible when awake even beyond 20m');
  proxBar.dispose();

  // Warded shield + ground ring, awake indicator, wave pips, chip trail, billboard
  const camQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.6, 0.78, 0));
  const wardBadge = bar.barGroup.getObjectByName('SpawnerWardBadge') as THREE.Sprite;
  const awakeBadge = bar.barGroup.getObjectByName('SpawnerAwakeBadge') as THREE.Sprite;
  const sleepMat = awakeBadge.material;

  // Burst damage -> chip trail holds then drains, warded + awake + wave pips update
  const spDamaged = makeSpawner({
    hp: 500,
    maxHp: 1073,
    warded: true,
    awake: true,
    wavesSent: 1,
    maxReinforcements: 2,
    halfWaveFired: true,
  });
  bar.sync(spDamaged, 2.0, camQuat, false);
  assert.equal(bar.barGroup.visible, true, 'Visible when damaged');
  assert.ok(bar.barGroup.quaternion.equals(camQuat), 'Billboards barGroup to camera quaternion');
  assert.equal(wardBadge.visible, true, 'WARD -70% sprite visible when warded');
  assert.equal(bar.wardRing.visible, true, 'Pulsing ground ward ring visible when warded');
  assert.notEqual(awakeBadge.material, sleepMat, 'Awake indicator switches material from sleeping');
  assert.equal(halfTick.visible, false, '50% tick hides when halfWaveFired=true');

  // Check wave pips (1 lit amber, 1 spent slate out of 2)
  const pipGroup = bar.barGroup.getObjectByName('SpawnerWavePips')!;
  const visiblePipFills = pipGroup.children.filter((c) => c.visible && c.renderOrder === 50) as THREE.Mesh[];
  assert.equal(visiblePipFills.length, 2, '2 wave pip fills visible for Tier II');
  assert.equal((visiblePipFills[0].material as THREE.MeshBasicMaterial).color.getHex(), 0xfbbf24, 'First pip lit amber');
  assert.equal((visiblePipFills[1].material as THREE.MeshBasicMaterial).color.getHex(), 0x1e293b, 'Second pip spent slate');

  // Graceful omission fallback on wave fields
  const fallbackBar = new SpawnerHealthBar(
    makeSpawner({ tier: 3, wavesSent: undefined, maxReinforcements: undefined })
  );
  assert.equal(
    fallbackBar.getDebugState().maxReinforcements,
    TILE_TIERS[3].maxReinforcements,
    'Falls back to TILE_TIERS[tier].maxReinforcements when omitted'
  );
  fallbackBar.dispose();

  // Chip trail check: right after hit (elapsed 2.0) chipPct == 1.0 while hpPct ~ 0.466; after 1.5s it drains down
  const chipRightAfter = bar.getDebugState().chipPct;
  assert.ok(chipRightAfter > 0.99, `Chip holds at 1.0 immediately on burst damage (got ${chipRightAfter})`);
  bar.sync(spDamaged, 2.2, camQuat, false); // still in 0.35s hold
  assert.ok(bar.getDebugState().chipPct > 0.99, 'Chip still holds during 0.35s window');
  bar.sync(spDamaged, 3.0, camQuat, false); // past hold, draining
  const chipDraining = bar.getDebugState().chipPct;
  assert.ok(
    chipDraining < chipRightAfter && chipDraining > bar.getDebugState().hpPct,
    `Chip drains toward hpPct (${chipDraining} between ${bar.getDebugState().hpPct} and ${chipRightAfter})`
  );

  // Clamping edge case (hp > maxHp or negative hp, maxHp=0)
  bar.sync(makeSpawner({ hp: -50, maxHp: 0 }), 3.1, camQuat, true);
  assert.equal(bar.getDebugState().hpPct, 0, 'Clamps negative HP to 0 without NaN');

  // beginDestroy() hides HUD bar, badges, and ward ring during crumble
  bar.beginDestroy();
  assert.equal(bar.barGroup.visible, false);
  assert.equal(wardBadge.visible, false);
  assert.equal(bar.wardRing.visible, false);
  bar.sync(spDamaged, 3.5, camQuat, true);
  assert.equal(bar.barGroup.visible, false, 'Remains hidden on sync after beginDestroy()');

  // dispose() disposes per-instance geometries/materials without touching shared cached sprites
  const sharedTierMat = (fogBar.barGroup.getObjectByName('SpawnerTierBadge') as THREE.Sprite).material;
  const sharedWardMat = (fogBar.barGroup.getObjectByName('SpawnerWardBadge') as THREE.Sprite).material;
  const sharedAwakeMat = (fogBar.barGroup.getObjectByName('SpawnerAwakeBadge') as THREE.Sprite).material;
  let sharedSpriteDisposed = false;
  const origTierDispose = sharedTierMat.dispose.bind(sharedTierMat);
  const origWardDispose = sharedWardMat.dispose.bind(sharedWardMat);
  const origAwakeDispose = sharedAwakeMat.dispose.bind(sharedAwakeMat);
  sharedTierMat.dispose = () => {
    sharedSpriteDisposed = true;
    origTierDispose();
  };
  sharedWardMat.dispose = () => {
    sharedSpriteDisposed = true;
    origWardDispose();
  };
  sharedAwakeMat.dispose = () => {
    sharedSpriteDisposed = true;
    origAwakeDispose();
  };

  let ownDisposeCalls = 0;
  const origFrameDispose = (fogFrame.material as THREE.Material).dispose.bind(fogFrame.material);
  (fogFrame.material as THREE.Material).dispose = () => {
    ownDisposeCalls++;
    origFrameDispose();
  };

  fogBar.dispose();
  bar.dispose();
  assert.equal(ownDisposeCalls, 1, 'Per-instance material disposed cleanly');
  assert.equal(sharedSpriteDisposed, false, 'Shared cached sprite materials/textures must NOT be disposed');
  assert.equal(root.children.length, 0, 'dispose() detaches barGroup and wardRing from parent');

  console.log('PASS 2: SpawnerHealthBar height, depthTest=false, renderOrder, badges, chip, pips, 20m proximity, and disposal verified.');
}

console.log('ALL WAVE 7F TESTS PASSED!');
