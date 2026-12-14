/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import {
  MAX_MAP_TILES,
  TILES_SYNC_EVENT,
  type TileData,
  type TilesSyncPayload,
} from '../../../shared/protocol.js';
import { getDeckCards } from '../../../shared/themedDecks.js';
import { GameRoom } from '../GameRoom.js';
import { MapGridAndSpineBuilder } from '../game/MapGridAndSpineBuilder.js';
import { TileDeckAndPlacementSystem } from '../game/TileDeckAndPlacementSystem.js';
import { TileGenerator } from '../TileGenerator.js';

console.log('=== Wave 4 Track A: Seam Bridges (Q2) and Static Tile Sync (C-13) ===');

// Builds a tile map with both fountains, the Crucible, and a fully open path for both teams.
function buildBoard(extraCoords: Array<[number, number]>): {
  tiles: Map<string, TileData>;
  sys: TileDeckAndPlacementSystem;
} {
  const sys = new TileDeckAndPlacementSystem();
  sys.deckManager.lockDeck('emerald_weald', 9001);
  const cards = getDeckCards('emerald_weald');
  const spine = MapGridAndSpineBuilder.buildCoreSpineAndFountains('emerald_weald');
  const tiles = new Map<string, TileData>();
  for (const t of spine.tiles) tiles.set(`${t.gridX},${t.gridZ}`, t);
  for (const b of spine.starterBundles) tiles.set(`${b.tile.gridX},${b.tile.gridZ}`, b.tile);
  extraCoords.forEach(([gx, gz], i) => {
    const b = TileGenerator.buildTileFromCard(cards[i % cards.length], gx, gz, 0, 'Test', {
      forceOpenExits: ['N', 'E', 'S', 'W'],
    });
    b.tile.teamHalf = gx + gz < 0 ? 'crimson' : 'cobalt';
    tiles.set(`${gx},${gz}`, b.tile);
  });
  for (const t of tiles.values()) {
    if (t.spineRole === 'red_fountain' || t.spineRole === 'blue_fountain') continue;
    if (t.gridX === 0 && t.gridZ === 0) continue;
    for (const d of ['N', 'E', 'S', 'W'] as const) if (!t.exits.includes(d)) t.exits.push(d);
  }
  return { tiles, sys };
}

// A6: a seam bordered on both sides is bridged; a one-sided seam stays draftable
{
  // Crimson reaches the Crucible through (-1,-1),(-1,0); Cobalt through (1,1),(1,0). (0,-1) also crimson.
  const { tiles, sys } = buildBoard([
    [-1, -1],
    [-1, 0],
    [0, -1],
    [1, 1],
    [1, 0],
  ]);
  assert.equal(tiles.has('1,-1'), false);
  assert.equal(tiles.has('-1,1'), false);
  const before = tiles.size;
  const res = sys.ensureMistLiftConnectivity(tiles);
  assert.ok(tiles.has('1,-1'), 'NE seam has placed tiles on both diagonal sides, so it gets a Mist Bridge');
  assert.equal(tiles.has('-1,1'), false, 'SW seam only borders Crimson, so it stays draftable');
  assert.equal(tiles.get('1,-1')!.discoveredBy, 'Mist Bridge');
  assert.ok(tiles.size <= MAX_MAP_TILES);
  assert.equal(res.addedBundles.some((b) => b.tile.gridX === 1 && b.tile.gridZ === -1), true);
  assert.ok(tiles.size > before);
  // Not repeated on a second call, and Act 3 style calls can skip seam bridges entirely
  const again = sys.ensureMistLiftConnectivity(tiles);
  assert.equal(again.addedBundles.length, 0);
  console.log('PASS S1: two-sided seam bridged, one-sided seam left open.');
}

// A6: both seams bridge when both are two-sided (the old "at most one" rule is gone)
{
  const { tiles, sys } = buildBoard([
    [-1, -1],
    [-1, 0],
    [0, -1],
    [1, 1],
    [1, 0],
    [0, 1],
  ]);
  sys.ensureMistLiftConnectivity(tiles);
  assert.ok(tiles.has('1,-1'), 'NE seam bridged');
  assert.ok(tiles.has('-1,1'), 'SW seam bridged too (no "only one wing" rule)');
  console.log('PASS S2: every two-sided seam is bridged.');
}

// A6: nothing is bridged when the 17-tile cap is already reached, or when seamBridges is false
{
  const { tiles, sys } = buildBoard([
    [-1, -1],
    [-1, 0],
    [0, -1],
    [1, 1],
    [1, 0],
    [0, 1],
  ]);
  const off = sys.ensureMistLiftConnectivity(tiles, { seamBridges: false });
  assert.equal(off.addedBundles.length, 0);
  assert.equal(tiles.has('1,-1'), false);

  // Fill to the cap with filler tiles outside the seams
  const cards = getDeckCards('emerald_weald');
  const filler: Array<[number, number]> = [
    [-2, -1],
    [-2, 0],
    [0, -2],
    [-1, 2],
    [2, 0],
    [2, 1],
    [0, 2],
    [1, 2],
    [-2, 1],
    [2, -1],
    [-1, -2],
    [-2, 2],
  ];
  let i = 0;
  for (const [gx, gz] of filler) {
    if (tiles.size >= MAX_MAP_TILES) break;
    const key = `${gx},${gz}`;
    if (tiles.has(key)) continue;
    tiles.set(key, TileGenerator.buildTileFromCard(cards[i++ % cards.length], gx, gz, 0, 'Test').tile);
  }
  assert.equal(tiles.size, MAX_MAP_TILES, 'board is at the 17-tile cap');
  sys.ensureMistLiftConnectivity(tiles);
  assert.equal(tiles.has('1,-1'), false, 'no bridge past the 17-tile cap');
  assert.equal(tiles.has('-1,1'), false);
  console.log('PASS S3: no seam bridge past the cap or when disabled.');
}

// A8: tiles_sync on join, and after every placement / collapse / feature change
{
  const events: Array<{ target: string; event: string; payload: any }> = [];
  const io = {
    to: (target: string) => ({
      emit: (event: string, payload: unknown) => {
        events.push({ target, event, payload });
      },
    }),
  } as unknown as Server;
  const room = new GameRoom(io, 'SYNC');
  const r = room as any;
  clearInterval(r.tickInterval);
  room.addPlayer({ id: 'h1', join: () => undefined } as unknown as Socket);

  const syncs = () => events.filter((e) => e.event === TILES_SYNC_EVENT);
  assert.equal(syncs().length >= 1, true, 'joining socket receives tiles_sync');
  assert.equal(syncs()[0].target, 'h1', 'join sync goes to the joining socket');
  const joinPayload = syncs()[0].payload as TilesSyncPayload;
  assert.equal(joinPayload.tiles.length, r.tiles.size);

  const snap = room.getSnapshot();
  assert.equal(typeof snap.tilesRevision, 'number', 'snapshot carries tilesRevision');
  assert.equal(snap.tilesRevision, joinPayload.revision);
  assert.ok(snap.tiles.length > 0, 'getSnapshot() stays complete (the broadcast is what drops static tiles)');

  // Quiet broadcast: nothing changed, so no new tiles_sync
  events.length = 0;
  room.broadcastSnapshot();
  assert.equal(syncs().length, 0, 'no tiles_sync without a change');
  assert.equal(events.filter((e) => e.event === 'world_snapshot').length, 1);

  // Placement
  const cards = getDeckCards('emerald_weald');
  const bundle = TileGenerator.buildTileFromCard(cards[0], -1, -1, 0, 'Test');
  r.mountBuiltTileBundle(bundle, false);
  room.broadcastSnapshot();
  assert.equal(syncs().length, 1, 'placement emits tiles_sync to the room');
  assert.equal(syncs()[0].target, 'SYNC');
  const placed = syncs()[0].payload as TilesSyncPayload;
  assert.equal(placed.revision, joinPayload.revision + 1, 'revision bumps by one per change');
  assert.ok(placed.tiles.some((t) => t.gridX === -1 && t.gridZ === -1));
  assert.equal(room.getSnapshot().tilesRevision, placed.revision, 'snapshot revision matches the sync');

  // Collapse-state change
  events.length = 0;
  (r.tiles.get('-1,-1') as TileData).collapseState = 'warning';
  room.broadcastSnapshot();
  assert.equal(syncs().length, 1, 'collapse-state change emits tiles_sync');
  assert.equal((syncs()[0].payload as TilesSyncPayload).revision, placed.revision + 1);

  // Tile-feature state change (phase), but not per-tick timer noise
  events.length = 0;
  r.tileFeatures.set('feat_x', {
    id: 'feat_x',
    tileId: 'tile_-1_-1',
    kind: 'tippable_brazier',
    x: 0,
    z: 0,
    radius: 1,
    hp: 10,
    maxHp: 10,
    phase: 'ready',
    timer: 0,
    fxX: 0,
    fxZ: 0,
    angle: 0,
    obstacleId: null,
  });
  room.broadcastSnapshot();
  assert.equal(syncs().length, 1, 'new feature emits tiles_sync');
  events.length = 0;
  r.tileFeatures.get('feat_x').timer = 3.2;
  room.broadcastSnapshot();
  assert.equal(syncs().length, 0, 'a feature timer tick alone does not resync');
  r.tileFeatures.get('feat_x').phase = 'burning';
  room.broadcastSnapshot();
  assert.equal(syncs().length, 1, 'feature phase change emits tiles_sync');

  room.destroy();
  console.log('PASS Y1: tiles_sync on join and on every placement, collapse and feature-state change.');
}

console.log('ALL WAVE 4A MAP & SYNC TESTS PASSED!');
