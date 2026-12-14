import {
  ACT2_START_SEC,
} from '../../../shared/balance/pacing.js';
import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import { TileGenerator } from '../TileGenerator.js';
import {
  MAX_MAP_TILES,
  TILE_WORLD_SIZE,
  type CardinalDir,
  type PlayerState,
  type TileData,
} from '../../../shared/protocol.js';
import { getDeckCards } from '../../../shared/themedDecks.js';
import {
  buildPathWaypointsToFountain,
  computeBfsDistances,
  getOutermostFrontierTiles,
} from '../game/tileGraph.js';

function createMockIo(): Server {
  return {
    to: () => ({
      emit: () => undefined,
    }),
  } as unknown as Server;
}

function createMockSocket(id: string): Socket {
  return {
    id,
    join: () => undefined,
  } as unknown as Socket;
}

function makeStubTile(
  gridX: number,
  gridZ: number,
  exits: CardinalDir[],
  biome: TileData['biome'] = 'whispering_forest'
): TileData {
  return {
    id: `tile_${gridX}_${gridZ}`,
    cardId: `card_${gridX}_${gridZ}`,
    cardNumber: 1,
    gridX,
    gridZ,
    biome,
    name: `Tile (${gridX},${gridZ})`,
    tier: 'frontier',
    midGameDynamic: 'none',
    midGameLabel: '',
    lateGameDynamic: 'none',
    lateGameLabel: '',
    strategicTag: 'lane',
    lore: '',
    sightlines: '',
    mobDensity: 'Moderate',
    exits,
    edgeFeatures: {
      N: 'open_clearing',
      E: 'open_clearing',
      S: 'open_clearing',
      W: 'open_clearing',
    },
    rotation: 0,
    obstacles: [],
    chestId: null,
    chestX: 0,
    chestZ: 0,
    chestOpened: false,
    discoveredBy: null,
    placedAt: Date.now(),
    owner: 'neutral',
    bannerHp: 0,
    bannerMaxHp: 150,
    turretCooldown: 0,
    bannerX: 0,
    bannerZ: 0,
    collapseState: 'safe',
  };
}

function runPhaseBTests(): void {
  console.log(
    '--- Running MOBA Phase B Tests (TileGraph, Patrols, 2-Biome Draft, Objectives, Boarding Pass) ---'
  );

  // 1. TileGraph reciprocal exits, BFS distances, frontier tiles & seam midpoint pathing
  {
    const tiles = new Map<string, TileData>();
    tiles.set('0,0', makeStubTile(0, 0, ['N', 'E', 'S', 'W'], 'fountain'));
    tiles.set('0,-1', makeStubTile(0, -1, ['S', 'E']));
    tiles.set('1,-1', makeStubTile(1, -1, ['W']));
    // (1,0) lacks 'W', so (0,0)->(1,0) is NON-reciprocal and must be ignored!
    tiles.set('1,0', makeStubTile(1, 0, ['E']));

    const bfs = computeBfsDistances(tiles);
    assert.equal(bfs.get('0,0'), 0);
    assert.equal(bfs.get('0,-1'), 1);
    assert.equal(bfs.get('1,-1'), 2);
    assert.equal(bfs.has('1,0'), false, 'Non-reciprocal seam must NOT be traversable');

    const frontier = getOutermostFrontierTiles(tiles, bfs);
    assert.equal(frontier.length, 1);
    assert.equal(frontier[0].gridX, 1);
    assert.equal(frontier[0].gridZ, -1);

    const wps = buildPathWaypointsToFountain(frontier[0], tiles);
    assert.deepEqual(
      wps,
      [
        { x: 0.5 * TILE_WORLD_SIZE, z: -TILE_WORLD_SIZE },
        { x: 0, z: -TILE_WORLD_SIZE },
        { x: 0, z: -0.5 * TILE_WORLD_SIZE },
        { x: 0, z: 0 },
      ],
      'Waypoints must route cleanly through seam midpoints back to (0,0)'
    );
  }

  // 2. 60s Living Lanes Patrol Wave progresses along connected tiles without stalling
  {
    const room = new GameRoom(createMockIo(), 'P2PT');
    room.setFastMatch(true);
    room.addPlayer(createMockSocket('h1'));
    room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'garrik', ready: true });
    room.handleDevFastForward({ targetElapsedSec: ACT2_START_SEC + 1 });

    const r = room as any;
    assert.equal(r.phase, 'playing');

    // Build an unobstructed neutral lane (0,-2) -> (0,-1) -> (0,0) and neutralize banner turrets so patrol marches undisturbed
    const deckCards = getDeckCards('emerald_weald').filter((c) => c.baseExits.length === 4);
    const tN = TileGenerator.buildTileFromCard(deckCards[0], 0, -1, 0, 'h1');
    const tN2 = TileGenerator.buildTileFromCard(deckCards[0], 0, -2, 0, 'h1');
    tN.tile.obstacles = [];
    tN2.tile.obstacles = [];
    r.mountBuiltTileBundle(tN, false);
    r.mountBuiltTileBundle(tN2, false);
    for (const tile of r.tiles.values() as Iterable<TileData>) {
      tile.owner = 'neutral';
      tile.bannerHp = 0;
      if (tile.gridX !== 0 || tile.gridZ !== 0) {
        tile.obstacles = [];
      }
    }

    // Clear initial enemies so only patrol wave mobs exist
    r.enemies.clear();

    // Advance 60s to trigger patrol spawn (1.2s diegetic spawn_portal telegraph -> materialize)
    r.nextPatrolSec = 0.05;
    r.update(0.1);
    const portals = Array.from(r.telegraphs.values()).filter((t: any) => t.kind === 'spawn_portal');
    assert.ok(portals.length >= 3, 'AC3: Patrol wave opens 1.2s spawn_portal telegraphs on frontier');
    for (let i = 0; i < 13; i++) r.update(0.1);

    const patrols = Array.from(r.enemies.values()).filter((e: any) => e.isPatrol) as any[];
    assert.ok(patrols.length >= 3, 'AC3: 60s patrol wave spawns neutral pack on frontier');

    // Patrols follow seam waypoints, so the route can detour sideways before turning toward the Fountain.
    // Measure progress as the remaining distance along the waypoint route to (0,0), not straight-line distance.
    const remainingRoute = (en: any): number => {
      const wps = en.patrolWaypoints as Array<{ x: number; z: number }>;
      const idx = en.patrolWaypointIndex ?? 0;
      let total = Math.hypot(wps[idx].x - en.x, wps[idx].z - en.z);
      for (let k = idx; k < wps.length - 1; k++) {
        total += Math.hypot(wps[k + 1].x - wps[k].x, wps[k + 1].z - wps[k].z);
      }
      return total;
    };
    const startDist = remainingRoute(patrols[0]);
    for (let i = 0; i < 30; i++) {
      // Keep human/bots parked far outside the 5x5 board (-500, -500) so patrols never aggro onto them
      for (const pl of r.players.values()) {
        (pl as any).state.x = -500;
        (pl as any).state.z = -500;
        (pl as any).input.moveX = 0;
        (pl as any).input.moveZ = 0;
        (pl as any).input.primaryAttack = false;
      }
      r.update(0.1);
    }
    const endDist = remainingRoute(patrols[0]);
    assert.ok(
      endDist < startDist - 4.0,
      `AC3: Patrol wave must march inward across tiles toward (0,0) (${startDist.toFixed(1)} -> ${endDist.toFixed(1)})`
    );

    clearInterval(r.tickInterval);
  }

  // 3. Exploration Chest 2s Interaction Shield + 2 Distinct-Biome Cards up to Tile Cap
  {
    const room = new GameRoom(createMockIo(), 'P2CH');
    room.setFastMatch(true);
    room.addPlayer(createMockSocket('h1'));
    room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'lyra', ready: true });
    room.handleDevFastForward({});

    const r = room as any;
    r.spawnGuardedWaystoneChest();
    const chestTile = (Array.from(r.tiles.values()) as TileData[]).find(
      (t) => t.id === r.activeWaystoneTileId
    )!;
    assert.ok(chestTile);

    // Unlock ward by clearing guardians and ambient mobs on the chest tile so channel is uninterrupted
    const p1 = r.players.get('h1').state as PlayerState;
    r.enemies.clear();
    chestTile.chestLocked = false;
    chestTile.chestGuardsRemaining = 0;

    p1.x = chestTile.gridX * TILE_WORLD_SIZE + chestTile.chestX;
    p1.z = chestTile.gridZ * TILE_WORLD_SIZE + chestTile.chestZ;
    p1.activeBuffs.shield = 0;

    room.handleOpenChest('h1');
    assert.ok(
      p1.activeBuffs.shield >= 1.9,
      'Interacting (F) with chest must grant 2-second interaction shield'
    );

    // Complete 2s channel -> enters 2-tile distinct-biome draft
    for (let i = 0; i < 22; i++) r.update(0.1);
    assert.ok(p1.pendingDraft, 'Chest must open tile draft');
    assert.equal(p1.pendingDraft!.options.length, 2, 'Chest draft must present 2 tile choices');
    assert.notEqual(
      p1.pendingDraft!.options[0].biome,
      p1.pendingDraft!.options[1].biome,
      'Strategic 2-tile draft should offer 2 distinct biomes when available'
    );
    assert.equal(r.getSnapshot().matchState.tileCap, MAX_MAP_TILES);

    clearInterval(r.tickInterval);
  }

  // 4. Contested Objective (5:00 / 25s Telegraph) & Miniboss (12:00) + Captain's Boarding Pass
  {
    const room = new GameRoom(createMockIo(), 'P2OB');
    room.setFastMatch(true);
    room.addPlayer(createMockSocket('h1'));
    room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'vaelen', ready: true });
    room.handleDevFastForward({ trigger: 'objective' });

    const r = room as any;
    let snap = room.getSnapshot();
    const obj = snap.matchState.activeObjective!;
    assert.ok(obj, 'AC4: 5:00 objective enters 25s countdown at 275s elapsed');
    assert.equal(obj.status, 'countdown');
    assert.ok(obj.countdownSeconds > 20 && obj.countdownSeconds <= 25);
    assert.ok(
      snap.telegraphs.some((t) => t.kind === 'objective_beacon'),
      'AC4: 25s countdown emits objective_beacon ground telegraph'
    );

    // Advance 25s to activate objective (advance step-by-step only countdown via 26 ticks of dt=1.0)
    for (let i = 0; i < 26; i++) {
      r.update(1.0);
    }
    snap = room.getSnapshot();
    assert.equal(snap.matchState.activeObjective!.status, 'active', 'Objective must activate after 25s countdown');

    const crimsonPlayer = r.players.get('h1').state as PlayerState;
    const goldBeforeObj = crimsonPlayer.gold;
    r.damageActiveObjective(obj.maxHp + 50, crimsonPlayer);
    snap = room.getSnapshot();
    assert.equal(snap.matchState.activeObjective, null, 'Defeated objective clears activeObjective');
    assert.ok(crimsonPlayer.gold >= goldBeforeObj + 120, 'Winning team receives +120g per hero');
    assert.ok(crimsonPlayer.activeBuffs.damage >= 7.5, 'Winning team receives fury buff');

    // Fast-forward to Miniboss at 12:00 (720s)
    room.handleDevFastForward({ trigger: 'miniboss' });
    snap = room.getSnapshot();
    assert.equal(snap.miniboss.spawned, true, 'AC5: Miniboss spawns at 12:00 (720s)');
    const boss = r.enemies.get(snap.miniboss.bossId!)!;
    assert.ok(boss);
    boss.spawnTimer = 0;
    boss.state = 'idle';

    // Kill Miniboss -> drops Captain's Boarding Pass on the ground (does NOT trigger Act 3 early!)
    const ex = boss.x;
    const ez = boss.z;
    r.damageEnemy(boss, boss.hp * 2, crimsonPlayer, true);
    snap = room.getSnapshot();
    assert.equal(snap.miniboss.defeated, true);
    assert.ok(
      snap.matchState.boardingPass.pos,
      'AC5: Killing Miniboss drops Boarding Pass on the ground'
    );
    assert.equal(
      snap.matchState.boardingPass.carrierId,
      null,
      'Dropped pass starts uncarried'
    );

    // Move Crimson hero onto pass -> picks it up
    crimsonPlayer.x = ex;
    crimsonPlayer.z = ez;
    crimsonPlayer.isPlacingTile = false;
    crimsonPlayer.respawnTimer = 0;
    r.update(0.1);
    snap = room.getSnapshot();
    assert.equal(
      snap.matchState.boardingPass.carrierId,
      crimsonPlayer.id,
      'AC5: Hero within 2.5u claims Boarding Pass'
    );
    assert.equal(crimsonPlayer.hasBoardingPass, true);

    // Enemy damage kills carrier -> Pass drops back to ground
    crimsonPlayer.hp = 5;
    r.damagePlayer(crimsonPlayer, 200, 'enemy');
    snap = room.getSnapshot();
    assert.equal(crimsonPlayer.hasBoardingPass, false, 'Carrier loses Boarding Pass upon death');
    assert.equal(snap.matchState.boardingPass.carrierId, null);
    assert.ok(snap.matchState.boardingPass.pos, 'AC5: Boarding Pass drops on ground if carrier dies');

    clearInterval(r.tickInterval);
  }

  console.log('MOBA Phase B Tests Passed!');
}

runPhaseBTests();
