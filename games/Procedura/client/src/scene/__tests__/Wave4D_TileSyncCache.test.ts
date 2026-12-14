import assert from 'node:assert/strict';
import type { TileData, WorldSnapshot } from '../../../../shared/protocol.js';
import { TileSyncCache } from '../TileSyncCache.js';

const tile = (id: string): TileData => ({ id, gridX: 0, gridZ: 0 }) as unknown as TileData;
const snap = (extra: Record<string, unknown> = {}): WorldSnapshot =>
  ({ players: [], ...extra }) as unknown as WorldSnapshot;

const cache = new TileSyncCache();

// Before any sync: tile-less snapshots get empty lists, never undefined
const s0 = cache.resolve(snap());
assert.deepEqual(s0.tiles, []);
assert.deepEqual(s0.tileFeatures, []);
assert.equal(cache.hasCachedTiles(), false);

// tiles_sync revision 1
const t1 = [tile('a'), tile('b')];
assert.equal(cache.applySync({ tiles: t1, tileFeatures: [], revision: 1 }), true);
const s1 = cache.resolve(snap());
assert.equal(s1.tiles, t1, 'tile-less snapshot uses the cached array');
const s1b = cache.resolve(snap());
assert.equal(s1b.tiles, s1.tiles, 'same reference while the revision is unchanged (no rebuild)');

// Same or older revision is ignored
assert.equal(cache.applySync({ tiles: [tile('x')], tileFeatures: [], revision: 1 }), false);
assert.equal(cache.applySync({ tiles: [tile('x')], tileFeatures: [], revision: 0 }), false);
assert.equal(cache.resolve(snap()).tiles, t1);

// Newer revision replaces
const t2 = [tile('a'), tile('b'), tile('c')];
assert.equal(cache.applySync({ tiles: t2, tileFeatures: [], revision: 2 }), true);
assert.equal(cache.getRevision(), 2);
assert.equal(cache.resolve(snap()).tiles, t2);

// Snapshot that still carries tiles wins and is used as is (flag off)
const inline = [tile('z')];
const s3 = cache.resolve(snap({ tiles: inline, tileFeatures: [], tilesRevision: 3 }));
assert.equal(s3.tiles, inline);
assert.equal(cache.getRevision(), 3);
assert.equal(cache.resolve(snap()).tiles, inline, 'inline tiles are mirrored so a later tile-less snapshot matches');

// Server sends an empty list when it stops inlining tiles: keep the cached map, never blank it
assert.equal(cache.resolve(snap({ tiles: [], tileFeatures: [] })).tiles, inline, 'empty tiles list falls back to the cache');

// C-13: live turret / banner / set-piece fields from tileLive are written into the cached tiles in place
{
  const live = new TileSyncCache();
  const base = { id: 'T', gridX: 0, gridZ: 0, bannerHp: 700, turretYaw: 0, turretShotSeq: 0 } as unknown as TileData;
  const feature = { id: 'F', tileId: 'T', hp: 120, timer: 0, phase: 'ready' } as any;
  live.applySync({ tiles: [base], tileFeatures: [feature], revision: 1 });
  const tick1 = live.resolve(
    snap({
      tileLive: [{ id: 'T', bannerHp: 650, turretYaw: 1.5, turretShotSeq: 3, turretTargetId: 'h2' }],
      tileFeatureLive: [{ id: 'F', hp: 90, timer: 2.5 }],
    })
  );
  assert.equal(tick1.tiles[0].bannerHp, 650, 'banner HP updates without a tiles_sync');
  assert.equal(tick1.tiles[0].turretYaw, 1.5, 'ballista aim updates every tick');
  assert.equal(tick1.tiles[0].turretShotSeq, 3, 'recoil sequence updates every tick');
  assert.equal((tick1.tileFeatures[0] as any).timer, 2.5, 'set-piece timers keep animating');
  assert.equal((tick1.tileFeatures[0] as any).phase, 'ready', 'static set-piece fields are untouched');
  const tick2 = live.resolve(snap({ tileLive: [{ id: 'T', bannerHp: 600 }] }));
  assert.equal(tick2.tiles, tick1.tiles, 'same array reference across ticks, so the map is not rebuilt');
  assert.equal(tick2.tiles[0].bannerHp, 600);
  // A live entry for an unknown tile (e.g. before its tiles_sync arrives) is ignored, not invented
  const tick3 = live.resolve(snap({ tileLive: [{ id: 'NOPE', bannerHp: 1 }] }));
  assert.equal(tick3.tiles.length, 1);
  // A new tiles_sync replaces the objects, and live fields land on the new ones
  live.applySync({ tiles: [{ ...base, bannerHp: 700 } as TileData], tileFeatures: [feature], revision: 2 });
  assert.equal(live.resolve(snap({ tileLive: [{ id: 'T', bannerHp: 333 }] })).tiles[0].bannerHp, 333);
}

// Regression: after a tiles_sync, refreshing the held snapshot must not roll the cache back to old tiles
{
  const c2 = new TileSyncCache();
  c2.applySync({ tiles: [tile('a')], tileFeatures: [], revision: 4 });
  const held = c2.resolve(snap({ tilesRevision: 4 }));
  c2.applySync({ tiles: [tile('a'), tile('b'), tile('c')], tileFeatures: [], revision: 5 });
  c2.refresh(held);
  assert.equal(held.tiles.length, 3, 'held snapshot now shows the new tiles');
  assert.equal(c2.getRevision(), 5, 'cache keeps the new revision');
  assert.equal(c2.resolve(snap({ tilesRevision: 5 })).tiles.length, 3, 'next tick still has the new tiles');
}

console.log('Wave4D_TileSyncCache: ok');
