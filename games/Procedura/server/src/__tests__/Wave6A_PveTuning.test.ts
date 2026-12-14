import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BALANCE_PATCH_ID as BARREL_PATCH_ID,
  MOB_AGGRO_RADIUS as BARREL_AGGRO,
  MOB_AGGRO_RADIUS_BOSS as BARREL_AGGRO_BOSS,
  SPAWNER_CONFIG as BARREL_SPAWNER_CONFIG,
  TILE_SIZE as BARREL_TILE_SIZE,
  TILE_TIERS as BARREL_TILE_TIERS,
} from '../../../shared/balanceConfig.js';
import {
  LEASH_TILE_INSET_FRAC,
  MOB_AGGRO_RADIUS,
  MOB_AGGRO_RADIUS_BOSS,
  MOB_DROP_AGGRO_DIST,
  MOB_DROP_AGGRO_DIST_BOSS,
  SPAWN_AND_LEASH_CONFIG,
  SPAWNER_CONFIG,
  TILE_TIERS,
  computeTileDangerTier,
} from '../../../shared/balance/pve.js';
import { BALANCE_PATCH_ID, TILE_SIZE } from '../../../shared/balance/world.js';
import {
  getAggroRadius,
  getDropAggroDistance,
  shouldLeash,
} from '../game/mobAggro.js';

test('Wave6A: patch ID bumped and world tile size remains 64', () => {
  assert.equal(BALANCE_PATCH_ID, '0.6.2-wave6-pve-tuning');
  assert.equal(BARREL_PATCH_ID, BALANCE_PATCH_ID);
  assert.equal(TILE_SIZE, 64);
  assert.equal(BARREL_TILE_SIZE, 64);
});

test('Wave6A: aggro radii reflect Wave 6 ~30-35% cuts and mobAggro resolves them', () => {
  assert.equal(MOB_AGGRO_RADIUS, 5.0);
  assert.equal(MOB_AGGRO_RADIUS_BOSS, 6.5);
  assert.equal(BARREL_AGGRO, 5.0);
  assert.equal(BARREL_AGGRO_BOSS, 6.5);

  assert.equal(getAggroRadius({ x: 0, z: 0, homeX: 0, homeZ: 0 }), 5.0);
  assert.equal(getAggroRadius({ x: 0, z: 0, homeX: 0, homeZ: 0, isBoss: true }), 6.5);
  assert.equal(getAggroRadius({ x: 0, z: 0, homeX: 0, homeZ: 0, championTileId: 'tile_1' }), 6.5);
  assert.equal(getDropAggroDistance({ x: 0, z: 0, homeX: 0, homeZ: 0 }), MOB_DROP_AGGRO_DIST);
  assert.equal(getDropAggroDistance({ x: 0, z: 0, homeX: 0, homeZ: 0, isBoss: true }), MOB_DROP_AGGRO_DIST_BOSS);
});

test('Wave6A: TILE_TIERS apply thinned density, longer respawns, and reduced mob XP/gold', () => {
  assert.deepEqual([1, 2, 3].map((t) => TILE_TIERS[t as 1 | 2 | 3].maxLiveMobs), [3, 4, 5]);
  assert.deepEqual([1, 2, 3].map((t) => TILE_TIERS[t as 1 | 2 | 3].reinforceSec), [18, 15, 13]);
  assert.deepEqual([1, 2, 3].map((t) => TILE_TIERS[t as 1 | 2 | 3].mobXp), [4, 8, 14]);
  assert.deepEqual([1, 2, 3].map((t) => TILE_TIERS[t as 1 | 2 | 3].mobGold), [3, 5, 9]);
  assert.strictEqual(BARREL_TILE_TIERS, TILE_TIERS);

  // Monotonic progression across Tiers 1 -> 2 -> 3
  assert.ok(TILE_TIERS[1].hpMult < TILE_TIERS[2].hpMult && TILE_TIERS[2].hpMult < TILE_TIERS[3].hpMult);
  assert.ok(TILE_TIERS[1].spawnerXp < TILE_TIERS[2].spawnerXp && TILE_TIERS[2].spawnerXp < TILE_TIERS[3].spawnerXp);
  assert.ok(TILE_TIERS[1].spawnerGold < TILE_TIERS[2].spawnerGold && TILE_TIERS[2].spawnerGold < TILE_TIERS[3].spawnerGold);
});

test('Wave6A: SPAWNER_CONFIG caps stay proportional to thinned camps', () => {
  assert.strictEqual(BARREL_SPAWNER_CONFIG, SPAWNER_CONFIG);
  assert.equal(SPAWNER_CONFIG.maxEnemies, 24);
  assert.equal(SPAWNER_CONFIG.maxEnemiesZeppelin, 32);
  assert.ok(SPAWNER_CONFIG.maxEnemiesZeppelin > SPAWNER_CONFIG.maxEnemies);
});

test('Wave6A: tile-bound camp leashing stays inside TILE_SIZE=64 footprint and exempts patrols', () => {
  const tileCenterX = 2 * TILE_SIZE;
  const tileCenterZ = -1 * TILE_SIZE;
  const halfInset = TILE_SIZE * (0.5 - LEASH_TILE_INSET_FRAC);
  const backstop = SPAWN_AND_LEASH_CONFIG.leashMaxTileWidths * TILE_SIZE;

  assert.ok(SPAWN_AND_LEASH_CONFIG.leashMaxTileWidths <= 0.5);
  assert.equal(shouldLeash({ x: tileCenterX, z: tileCenterZ, homeX: tileCenterX, homeZ: tileCenterZ }, TILE_SIZE), false);
  assert.equal(
    shouldLeash({ x: tileCenterX + backstop - 0.5, z: tileCenterZ, homeX: tileCenterX, homeZ: tileCenterZ }, TILE_SIZE),
    false
  );
  assert.equal(
    shouldLeash({ x: tileCenterX + backstop + 0.5, z: tileCenterZ, homeX: tileCenterX, homeZ: tileCenterZ }, TILE_SIZE),
    true
  );
  assert.equal(
    shouldLeash({
      x: tileCenterX,
      z: tileCenterZ + halfInset + 0.2,
      homeX: tileCenterX,
      homeZ: tileCenterZ + halfInset - 2,
    }, TILE_SIZE),
    true
  );
  // Patrols never tile-leash
  assert.equal(
    shouldLeash({ x: tileCenterX + TILE_SIZE, z: tileCenterZ, homeX: tileCenterX, homeZ: tileCenterZ }, TILE_SIZE, true),
    false
  );
});

test('Wave6A: computeTileDangerTier preserves ring and landmark rules', () => {
  const fountains = [
    { gridX: -2, gridZ: 0 },
    { gridX: 2, gridZ: 0 },
  ];
  assert.equal(computeTileDangerTier(-1, 0, false, fountains), 1);
  assert.equal(computeTileDangerTier(-1, 1, false, fountains), 2);
  assert.equal(computeTileDangerTier(0, 2, false, fountains), 3);
  assert.equal(computeTileDangerTier(-1, 0, true, fountains), 2);
  assert.equal(computeTileDangerTier(-1, 1, true, fountains), 3);
});
