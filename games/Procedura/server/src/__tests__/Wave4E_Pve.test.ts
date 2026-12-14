import test from 'node:test';
import assert from 'node:assert/strict';
import { getWorldBossSpawnStats } from '../game/worldBossSpawn.js';
import { getAggroRadius, getDropAggroDistance, shouldLeash, getMobChillSpeedMult, applyMobChill } from '../game/mobAggro.js';
import { WORLD_BOSSES, getWorldBossById, getWorldBossForDeck } from '../../../shared/worldBosses.js';
import { ENEMY_CONFIGS } from '../game/enemyPackAI.js';
import { TILE_TIERS, COLD_SNAP_CHILL_MULT, MOB_AGGRO_RADIUS, MOB_AGGRO_RADIUS_BOSS, LEASH_TILE_INSET_FRAC, SPAWN_AND_LEASH_CONFIG } from '../../../shared/balance/pve.js';
import { CHILL_SLOW_MULT } from '../../../shared/balance/combat.js';

test('E1: world boss HP is scaled once at spawn', () => {
  assert.equal(getWorldBossSpawnStats(WORLD_BOSSES.grommak).maxHp, 13500);
  assert.equal(getWorldBossSpawnStats(WORLD_BOSSES.balgorath).maxHp, 13125);
  assert.equal(getWorldBossSpawnStats(WORLD_BOSSES.skald_vyr).maxHp, 13313);
  assert.equal(getWorldBossSpawnStats(WORLD_BOSSES.brinemantle).maxHp, 13313);
  assert.equal(WORLD_BOSSES.grommak.stats.maxHp, 3600);
  assert.equal(ENEMY_CONFIGS.world_boss.hp, 3600);
  assert.equal(ENEMY_CONFIGS.miniboss_ogre.hp, 3600);
});

test('E2: spawner HP by tier', () => {
  assert.deepEqual([1, 2, 3].map((t) => TILE_TIERS[t as 1 | 2 | 3].spawnerHp), [578, 1073, 1815]);
});

test('E3: boss spawns as world_boss', () => {
  for (const b of Object.values(WORLD_BOSSES)) assert.equal(getWorldBossSpawnStats(b).kind, 'world_boss');
});

test('E4: mob chill uses CHILL_SLOW_MULT, Cold Snap 0.62', () => {
  assert.equal(CHILL_SLOW_MULT, 0.72);
  assert.equal(COLD_SNAP_CHILL_MULT, 0.62);
  const en: any = {};
  assert.equal(getMobChillSpeedMult(en), 1);
  applyMobChill(en, { heroClass: 'knight', skills: [] } as any, 3);
  assert.equal(getMobChillSpeedMult(en), CHILL_SLOW_MULT);
  en.chillMult = COLD_SNAP_CHILL_MULT;
  assert.equal(getMobChillSpeedMult(en), 0.62);
});

for (const ts of [48, 64]) {
  test(`E5: leash footprint at tileSize ${ts}`, () => {
    const cx = 3 * ts;
    const cz = -2 * ts;
    const half = ts * (0.5 - LEASH_TILE_INSET_FRAC);
    assert.ok(SPAWN_AND_LEASH_CONFIG.leashMaxTileWidths <= 0.5);
    const mk = (x: number, z: number, hx = cx, hz = cz) => ({ x, z, homeX: hx, homeZ: hz });
    assert.equal(shouldLeash(mk(cx, cz), ts), false);
    assert.equal(shouldLeash(mk(cx + half - 0.1, cz, cx + half - 4, cz), ts), false);
    assert.equal(shouldLeash(mk(cx + half + 0.1, cz, cx + half - 4, cz), ts), true);
    assert.equal(shouldLeash(mk(cx, cz - half - 0.1, cx, cz - half + 4), ts), true);
    assert.equal(shouldLeash(mk(cx + half + 5, cz), ts, true), false);
  });
}

test('E5: aggro radii are fixed constants', () => {
  assert.equal(getAggroRadius({ x: 0, z: 0, homeX: 0, homeZ: 0 }), MOB_AGGRO_RADIUS);
  assert.equal(getAggroRadius({ x: 0, z: 0, homeX: 0, homeZ: 0, isBoss: true }), MOB_AGGRO_RADIUS_BOSS);
  assert.equal(getDropAggroDistance({ x: 0, z: 0, homeX: 0, homeZ: 0 }), 24);
});

test('E6: unknown or null deck/boss throws outside production, falls back in production', () => {
  const prev = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'test';
    assert.throws(() => getWorldBossForDeck('nope' as any), /DECK_FALLBACK/);
    assert.throws(() => getWorldBossForDeck(null), /DECK_FALLBACK/);
    assert.throws(() => getWorldBossForDeck(undefined), /DECK_FALLBACK/);
    assert.throws(() => getWorldBossById('unknown' as any), /DECK_FALLBACK/);
    assert.throws(() => getWorldBossById(null), /DECK_FALLBACK/);
    process.env.NODE_ENV = 'production';
    const orig = console.error;
    let logs = 0;
    console.error = () => { logs += 1; };
    try {
      assert.equal(getWorldBossForDeck('nope' as any).id, 'grommak');
      assert.equal(getWorldBossForDeck(null).id, 'grommak');
      assert.equal(getWorldBossById('unknown' as any).id, 'grommak');
    } finally {
      console.error = orig;
    }
    assert.equal(logs, 3);
  } finally {
    process.env.NODE_ENV = prev;
  }
});
