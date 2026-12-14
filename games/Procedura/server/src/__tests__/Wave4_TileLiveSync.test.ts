/* eslint-disable @typescript-eslint/no-explicit-any */
// C-13 follow-up: world snapshots stop resending static tiles; per-tick tile fields ride `tileLive`.
import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import {
  TILE_FEATURE_LIVE_KEYS,
  TILE_LIVE_KEYS,
  TILES_SYNC_EVENT,
  type TileData,
  type TilesSyncPayload,
} from '../../../shared/protocol.js';
import { GameRoom } from '../GameRoom.js';

console.log('=== C-13: static tiles once per change, live tile fields every snapshot ===');

const events: Array<{ target: string; event: string; payload: any }> = [];
const io = {
  to: (target: string) => ({
    emit: (event: string, payload: unknown) => {
      events.push({ target, event, payload });
    },
  }),
} as unknown as Server;
const room = new GameRoom(io, 'LIVE');
const r = room as any;
clearInterval(r.tickInterval);
room.addPlayer({ id: 'h1', join: () => undefined } as unknown as Socket);

const syncs = () => events.filter((e) => e.event === TILES_SYNC_EVENT);
const wires = () => events.filter((e) => e.event === 'world_snapshot').map((e) => e.payload);

// 1. The wire snapshot carries no static tiles, but carries one live entry per tile and per set-piece
{
  events.length = 0;
  room.broadcastSnapshot();
  const wire = wires()[0];
  assert.ok(wire, 'a world_snapshot was broadcast');
  assert.equal(wire.tiles, undefined, 'wire snapshot omits static tiles');
  assert.equal(wire.tileFeatures, undefined, 'wire snapshot omits static set-pieces');
  assert.equal(wire.tileLive.length, r.tiles.size, 'one live entry per tile');
  assert.equal(wire.tileFeatureLive.length, r.tileFeatures.size, 'one live entry per set-piece');
  for (const live of wire.tileLive) {
    assert.deepEqual(
      Object.keys(live).sort(),
      ['id', ...TILE_LIVE_KEYS].sort(),
      'tile live entries carry exactly the live keys'
    );
  }
  assert.ok(room.getSnapshot().tiles.length > 0, 'getSnapshot() itself stays complete');
  console.log('PASS L1: wire snapshot = no static tiles + live lists.');
}

// 2. Live-only changes never trigger tiles_sync, and show up in the next snapshot
{
  const tile = r.tiles.values().next().value as TileData;
  events.length = 0;
  tile.bannerHp = 123;
  tile.turretYaw = 1.25;
  tile.turretShotSeq = (tile.turretShotSeq ?? 0) + 1;
  tile.turretTargetId = 'h1';
  room.broadcastSnapshot();
  assert.equal(syncs().length, 0, 'turret / banner changes do not resync static tiles');
  const live = wires()[0].tileLive.find((l: any) => l.id === tile.id);
  assert.equal(live.bannerHp, 123);
  assert.equal(live.turretYaw, 1.25);
  assert.equal(live.turretTargetId, 'h1');

  // A breakable market stall with HP to spare (added the same way Wave4A_MapSync adds a feature)
  const tileForFeat = r.tiles.values().next().value as TileData;
  r.tileFeatures.set('feat_live', {
    id: 'feat_live',
    tileId: tileForFeat.id,
    kind: 'breakable_stall',
    x: 0,
    z: 0,
    radius: 1,
    hp: 120,
    maxHp: 120,
    phase: 'ready',
    timer: 0,
    fxX: 0,
    fxZ: 0,
    angle: 0,
    obstacleId: null,
  });
  room.broadcastSnapshot(); // the new set-piece itself is a static change
  const feat = r.tileFeatures.get('feat_live');
  {
    events.length = 0;
    feat.timer = 2.5;
    feat.hp = Math.max(1, feat.maxHp - 1);
    room.broadcastSnapshot();
    assert.equal(syncs().length, 0, 'set-piece timer / hp ticks do not resync');
    const fl = wires()[0].tileFeatureLive.find((l: any) => l.id === feat.id);
    assert.equal(fl.timer, 2.5);
    assert.deepEqual(Object.keys(fl).sort(), ['id', ...TILE_FEATURE_LIVE_KEYS].sort());

    // Breaking a set-piece (hp reaches 0) is a static change
    events.length = 0;
    feat.hp = 0;
    room.broadcastSnapshot();
    assert.equal(syncs().length, 1, 'a set-piece breaking emits tiles_sync');
  }
  console.log('PASS L2: live fields stream every snapshot without resyncing.');
}

// 3. ANY non-live field change resyncs (the fingerprint covers every field, not a hand-picked list)
{
  const tile = r.tiles.values().next().value as TileData;
  for (const mutate of [
    () => (tile.midGameAwakened = !tile.midGameAwakened),
    () => (tile.owner = tile.owner === 'crimson' ? 'cobalt' : 'crimson'),
    () => (tile.lore = `${tile.lore} (revised)`),
    () => tile.obstacles.push({ ...(tile.obstacles[0] ?? ({} as any)), id: 'probe_obstacle' } as any),
  ]) {
    events.length = 0;
    const before = room.getSnapshot().tilesRevision!;
    mutate();
    room.broadcastSnapshot();
    assert.equal(syncs().length, 1, 'static change emits exactly one tiles_sync');
    const payload = syncs()[0].payload as TilesSyncPayload;
    assert.equal(payload.revision, before + 1, 'revision bumps by one');
  }
  console.log('PASS L3: every static field is covered by the tiles_sync fingerprint.');
}

room.destroy();
console.log('ALL C-13 TILE LIVE SYNC TESTS PASSED!');
