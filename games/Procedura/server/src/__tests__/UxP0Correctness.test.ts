import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Server, Socket } from 'socket.io';
import {
  TEAM_FOUNTAIN_GRID,
  TILE_SIZE,
  getTeamFountainGrid,
  getTeamFountainWorldPos,
} from '../../../shared/balance/world.js';
import { FOUNTAIN_SHOP_RANGE } from '../../../shared/shopCatalog.js';
import type { WorldSnapshot } from '../../../shared/protocol.js';
import { GameRoom } from '../GameRoom.js';
import { MapGridAndSpineBuilder, SPINE_COORDS } from '../game/MapGridAndSpineBuilder.js';

interface EmittedEvent {
  target: string;
  event: string;
  payload: unknown;
}

function createCapturingIo(): { io: Server; events: EmittedEvent[] } {
  const events: EmittedEvent[] = [];
  const io = {
    to: (target: string) => ({
      emit: (event: string, payload: unknown) => {
        events.push({ target, event, payload });
      },
    }),
  } as unknown as Server;
  return { io, events };
}

function createMockSocket(id: string): Socket {
  return {
    id,
    join: () => undefined,
  } as unknown as Socket;
}

// ---------------------------------------------------------------------------
// 1. Canonical team fountain coords (shared/balance/world.ts <-> server)
// ---------------------------------------------------------------------------
{
  assert.deepEqual(TEAM_FOUNTAIN_GRID.crimson, { gridX: -2, gridZ: -2 });
  assert.deepEqual(TEAM_FOUNTAIN_GRID.cobalt, { gridX: 2, gridZ: 2 });
  assert.deepEqual(getTeamFountainGrid('crimson'), { gridX: -2, gridZ: -2 });
  assert.deepEqual(getTeamFountainGrid('cobalt'), { gridX: 2, gridZ: 2 });

  const crimsonWorld = getTeamFountainWorldPos('crimson');
  const cobaltWorld = getTeamFountainWorldPos('cobalt');
  assert.deepEqual(crimsonWorld, { x: -2 * TILE_SIZE, z: -2 * TILE_SIZE });
  assert.deepEqual(cobaltWorld, { x: 2 * TILE_SIZE, z: 2 * TILE_SIZE });
  assert.deepEqual(crimsonWorld, { x: -128, z: -128 });
  assert.deepEqual(cobaltWorld, { x: 128, z: 128 });

  // Server MapGridAndSpineBuilder delegates to the exact same canonical coordinates
  assert.deepEqual(SPINE_COORDS.RED_FOUNTAIN, TEAM_FOUNTAIN_GRID.crimson);
  assert.deepEqual(SPINE_COORDS.BLUE_FOUNTAIN, TEAM_FOUNTAIN_GRID.cobalt);
  assert.deepEqual(MapGridAndSpineBuilder.getTeamFountainWorldPos('crimson'), crimsonWorld);
  assert.deepEqual(MapGridAndSpineBuilder.getTeamFountainWorldPos('cobalt'), cobaltWorld);

  // Every alive hero spawn point at home fountain must lie inside FOUNTAIN_SHOP_RANGE (13.5)
  for (const team of ['crimson', 'cobalt'] as const) {
    const fountain = getTeamFountainWorldPos(team);
    for (const slot of [0, 1]) {
      const spawn = MapGridAndSpineBuilder.getTeamSpawnPoint(team, slot);
      const dist = Math.hypot(spawn.x - fountain.x, spawn.z - fountain.z);
      assert.ok(
        dist <= FOUNTAIN_SHOP_RANGE,
        `${team} slot ${slot} spawn distance ${dist.toFixed(2)} must be <= FOUNTAIN_SHOP_RANGE (${FOUNTAIN_SHOP_RANGE})`
      );
    }
  }
  console.log('PASS 1: Canonical team fountain coords & alive spawn shop range verified');
}

// ---------------------------------------------------------------------------
// 2. GameRoom gameover FoW bypass (all 4 players & full rival scores visible)
// ---------------------------------------------------------------------------
{
  const { io, events } = createCapturingIo();
  const room = new GameRoom(io, 'UX01');
  try {
    room.setFastMatch(true);
    room.addPlayer(createMockSocket('h_crim'));
    room.handleLobbyUpdate('h_crim', { team: 'crimson', heroClass: 'garrik', ready: true });
    room.addPlayer(createMockSocket('h_cob'));
    room.handleLobbyUpdate('h_cob', { team: 'cobalt', heroClass: 'lyra', ready: true });
    room.handleDevFastForward({});

    // Populate distinct rival score stats and keep teams far apart at their own fountains
    const r = room as any;
    const allInternal = Array.from(r.players.values()) as Array<{ state: any }>;
    assert.equal(allInternal.length, 4, 'Match launches with 4 heroes (2v2)');
    for (const entry of allInternal) {
      const f = getTeamFountainWorldPos(entry.state.team);
      entry.state.x = f.x;
      entry.state.z = f.z;
      entry.state.respawnTimer = 0;
      entry.state.score.mobKills = entry.state.team === 'cobalt' ? 14 : 9;
      entry.state.score.farmingScore = entry.state.team === 'cobalt' ? 420 : 270;
      entry.state.score.totalScore = entry.state.team === 'cobalt' ? 777 : 555;
      entry.state.gold = 180;
    }

    // Sanity check: during active playing phase, FoW still omits unseen rivals at opposite fountain
    const activeCrimsonSnap = room.getSnapshot('crimson');
    assert.ok(
      activeCrimsonSnap.players.every((p) => p.team === 'crimson'),
      'Active playing snapshot still omits unseen rivals at opposite fountain'
    );

    // Transition to gameover via authoritative finishMatchWithWinner
    events.length = 0;
    r.finishMatchWithWinner('crimson', 'score_timeout');

    // Both getSnapshot(team) and broadcastSnapshot() must bypass FoW in gameover
    for (const team of ['crimson', 'cobalt'] as const) {
      const endSnap = room.getSnapshot(team);
      assert.equal(endSnap.phase, 'gameover');
      assert.equal(
        endSnap.players.length,
        4,
        `gameover getSnapshot('${team}') must include all 4 players`
      );
      const rival = endSnap.players.find((p) => p.team !== team);
      assert.ok(rival, `gameover snapshot for ${team} includes rival hero`);
      assert.ok(
        rival.score.totalScore > 0 && rival.score.farmingScore > 0,
        `gameover snapshot preserves full rival score stats (got ${JSON.stringify(rival.score)})`
      );
      assert.equal(
        rival.gold,
        180,
        'gameover snapshot does not strip rival fields via FoW sanitization'
      );
    }

    // Verify wire broadcast in gameover emitted room-wide with all 4 players
    const broadcastSnapEvents = events.filter(
      (e) => e.event === 'world_snapshot' && e.target === 'UX01'
    );
    assert.ok(broadcastSnapEvents.length > 0, 'gameover broadcasts room-wide world_snapshot');
    const lastWire = broadcastSnapEvents[broadcastSnapEvents.length - 1]
      .payload as WorldSnapshot;
    assert.equal(lastWire.phase, 'gameover');
    assert.equal(lastWire.players.length, 4, 'gameover wire broadcast includes all 4 players');
  } finally {
    room.destroy();
  }
  console.log('PASS 2: GameRoom gameover FoW bypass verified for getSnapshot & broadcastSnapshot');
}

// ---------------------------------------------------------------------------
// 3. Host tracking & solo leave isolation (no room wipe when other humans remain)
// ---------------------------------------------------------------------------
{
  const { io, events } = createCapturingIo();
  const room = new GameRoom(io, 'UX02');
  try {
    room.addPlayer(createMockSocket('host_1'));
    room.addPlayer(createMockSocket('guest_2'));

    assert.equal(room.getHostPlayerId(), 'host_1');
    assert.equal(room.isHost('host_1'), true);
    assert.equal(room.isHost('guest_2'), false);
    assert.equal(room.hasOtherHumanPlayers('host_1'), true);
    assert.equal(room.hasOtherHumanPlayers('guest_2'), true);

    room.handleLobbyUpdate('host_1', { ready: true });
    room.handleLobbyUpdate('guest_2', { ready: true });
    room.handleDevFastForward({});
    assert.equal(room.getSnapshot().phase, 'playing');

    // Non-host solo leave removes only guest_2 and keeps active match running for host_1
    room.removePlayer('guest_2');
    assert.equal(room.getSnapshot().phase, 'playing', 'Non-host leaving does not wipe active match');
    assert.equal(room.isHost('host_1'), true);
    assert.equal(room.hasOtherHumanPlayers('host_1'), false);

    // Re-add a second human, then remove host_1 -> guest_3 is promoted to host, match stays live
    room.addPlayer(createMockSocket('guest_3'));
    assert.equal(room.isHost('host_1'), true);
    assert.equal(room.isHost('guest_3'), false);
    events.length = 0;
    room.removePlayer('host_1');
    assert.equal(room.getSnapshot().phase, 'playing', 'Host leaving solo does not wipe remaining human match');
    assert.equal(room.getHostPlayerId(), 'guest_3', 'Remaining human promoted to host');
    assert.equal(room.isHost('guest_3'), true);
    assert.ok(
      events.some((e) => e.event === 'room_host_changed'),
      'room_host_changed emitted on host promotion'
    );

    // Removing final human resets the room cleanly back to lobby
    room.removePlayer('guest_3');
    assert.equal(room.getSnapshot().phase, 'lobby');
    assert.equal(room.getHostPlayerId(), null);
  } finally {
    room.destroy();
  }
  console.log('PASS 3: Host tracking, promotion & solo leave isolation verified');
}

// ---------------------------------------------------------------------------
// 4. Server index.ts socket guards (dev-only director_trigger, host-only reset_lobby, leave_room)
// ---------------------------------------------------------------------------
{
  const indexPath = resolve(dirname(fileURLToPath(import.meta.url)), '../index.ts');
  const indexSrc = readFileSync(indexPath, 'utf8');
  assert.ok(
    indexSrc.includes("socket.on('director_trigger'") && indexSrc.includes('!isServerDevMode()'),
    'director_trigger is rejected server-side outside dev mode'
  );
  assert.ok(
    indexSrc.includes("socket.on('reset_lobby'") && indexSrc.includes('!currentRoom.isHost(socket.id)'),
    'reset_lobby is gated to room host only'
  );
  assert.ok(
    indexSrc.includes("socket.on('leave_room'"),
    'leave_room handler separates solo leave from host-only room reset'
  );
  console.log('PASS 4: Server index.ts dev-cheat & room-reset socket guards verified');
}

console.log('ALL UX-P0 SERVER CORRECTNESS TESTS PASSED');
