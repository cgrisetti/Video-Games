import {
  ACT2_START_SEC,
  ACT3_START_SEC,
  PASS_CHANNEL_DURATION,
} from '../../../shared/balance/pacing.js';
import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { TILE_SIZE } from '../../../shared/balance/world.js';
import {
  MAX_GRID_SOCKETS,
  MAX_MAP_TILES,
  TILE_WORLD_SIZE,
  rotateExits,
  type OpenExitSlot,
  type PlayerState,
  type TileData,
} from '../../../shared/protocol.js';
import { GameRoom } from '../GameRoom.js';
import { MatchStateMachine } from '../game/MatchStateMachine.js';
import {
  ALL_DIAGONAL_SOCKETS,
  MapGridAndSpineBuilder,
  SPINE_COORDS,
  isValidDiagonalSocket,
} from '../game/MapGridAndSpineBuilder.js';
import { TileDeckAndPlacementSystem } from '../game/TileDeckAndPlacementSystem.js';
import { PlayerPhysics } from '../game/playerPhysics.js';
import { canHeroDamageHero, isPvpDamageEnabled } from '../game/teamRules.js';
import {
  ZEPPELIN_ZONE_CENTER,
} from '../game/extractionSystem.js';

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

function pickBestRotation(
  slot: OpenExitSlot,
  baseExits: ('N' | 'E' | 'S' | 'W')[]
): 0 | 1 | 2 | 3 {
  for (const rot of [0, 1, 2, 3] as const) {
    const rotated = rotateExits(baseExits, rot);
    if (slot.requiredExits.every((req) => rotated.includes(req))) {
      return rot;
    }
  }
  return 0;
}

function moveOthersOutsideCrucible(
  playersMap: Map<string, { state: PlayerState; input: Record<string, unknown> }>,
  exceptId: string
): void {
  for (const ip of playersMap.values()) {
    if (ip.state.id === exceptId) continue;
    ip.state.x = -2 * TILE_WORLD_SIZE;
    ip.state.z = -2 * TILE_WORLD_SIZE;
    ip.state.cooldowns.lmb = 99;
    ip.state.cooldowns.q = 99;
    ip.state.cooldowns.e = 99;
    ip.state.cooldowns.r = 99;
    ip.input.moveX = 0;
    ip.input.moveZ = 0;
    ip.input.primaryAttack = false;
  }
}

function runSplitSpineMobaTests(): void {
  console.log('=== Running 19-Socket Diagonal Lattice (17/19 Cap) & Unified Act 3 Crucible Verification ===');

  // Verify lattice geometry constants upfront
  assert.equal(MAX_GRID_SOCKETS, 19, 'T0: Symmetric |x - z| <= 2 lattice has 19 valid sockets');
  assert.equal(MAX_MAP_TILES, 17, 'T0: Map placement cap is 17 tiles (leaving 2 permanent unbuilt voids)');
  assert.equal(ALL_DIAGONAL_SOCKETS.length, 19, 'T0: ALL_DIAGONAL_SOCKETS enumerates exactly 19 sockets');
  assert.equal(isValidDiagonalSocket(2, -2), false, 'T0: Dead NE corner (+2,-2) rejected');
  assert.equal(isValidDiagonalSocket(-2, 2), false, 'T0: Dead SW corner (-2,+2) rejected');
  assert.equal(isValidDiagonalSocket(1, -1), true, 'T0: Top Wing seam (+1,-1) valid');
  assert.equal(isValidDiagonalSocket(-1, 1), true, 'T0: Bottom Wing seam (-1,+1) valid');

  const room = new GameRoom(createMockIo(), 'SPINE1');
  room.setFastMatch(true);
  const updateFn = (room as unknown as { update: (dt: number) => void }).update.bind(room);
  const damageFn = (
    room as unknown as { damagePlayer: (p: PlayerState, dmg: number) => void }
  ).damagePlayer.bind(room);
  const damageEnemyFn = (
    room as unknown as {
      damageEnemy: (en: unknown, amt: number, attacker: PlayerState, isCrit?: boolean) => void;
    }
  ).damageEnemy.bind(room);

  try {
    // ------------------------------------------------------------------
    // 1. Setup 2v2 Teams, Cast Deck Vote -> Opening Draft -> Countdown -> Act 1
    // ------------------------------------------------------------------
    const redHuman = room.addPlayer(createMockSocket('red_human'))!;
    const blueHuman = room.addPlayer(createMockSocket('blue_human'))!;
    assert.ok(redHuman && blueHuman);

    room.handleLobbyUpdate('red_human', { team: 'crimson', heroClass: 'garrik', ready: true });
    room.handleLobbyUpdate('blue_human', { team: 'cobalt', heroClass: 'lyra', ready: true });
    room.handleCastDeckVote('red_human', { deckId: 'emerald_weald', lock: true });
    room.handleCastDeckVote('blue_human', { deckId: 'emerald_weald', lock: true });

    let snap = room.getSnapshot();
    assert.equal(TILE_WORLD_SIZE, TILE_SIZE, 'T1: TILE_WORLD_SIZE must alias TILE_SIZE');
    assert.equal(TILE_SIZE, 64, 'T1: 2x tile footprint must equal 64 world units');
    assert.ok(
      snap.phase === 'opening_draft' || snap.phase === 'countdown' || snap.phase === 'playing',
      `T1: Locked deck vote starts opening_draft/countdown progression (got ${snap.phase})`
    );

    // Complete opening draft + AI wildcards + 5-to-1 countdown cleanly
    for (let step = 0; step < 120; step++) {
      snap = room.getSnapshot();
      if (snap.phase === 'playing') break;
      const draft = snap.openingDraft;
      if (snap.phase === 'opening_draft' && draft?.active && draft.currentPickerId && !draft.awaitingAiFifth) {
        const picker = snap.players.find((p) => p.id === draft.currentPickerId);
        if (picker && !picker.isBot) {
          const card = draft.hand[draft.selectedHandIndex] || draft.hand[0];
          const validSlots = snap.openExits.filter((s) =>
            picker.team === 'crimson' ? s.gridX + s.gridZ <= -1 : s.gridX + s.gridZ >= 1
          );
          const slot = validSlots[0] || snap.openExits[0];
          if (slot && card) {
            const rot = pickBestRotation(slot, card.baseExits);
            room.handleOpeningDraftPlace(picker.id, {
              gridX: slot.gridX,
              gridZ: slot.gridZ,
              rotation: rot,
            });
          }
        }
      }
      updateFn(0.5);
    }

    snap = room.getSnapshot();
    assert.equal(snap.phase, 'playing', 'T1: Match must reach active playing phase after countdown');
    assert.equal(snap.matchState.phase, 'ACT1_LAND_GRAB', 'T1: Starts in Act 1 PvE Opening');

    // ------------------------------------------------------------------
    // 2. Verify Diagonal Core Anchors, Starter Buffers & 9-Tile Opening State
    // ------------------------------------------------------------------
    const tileMap = new Map<string, TileData>();
    for (const t of snap.tiles) tileMap.set(`${t.gridX},${t.gridZ}`, t);

    const rf = tileMap.get(`${SPINE_COORDS.RED_FOUNTAIN.gridX},${SPINE_COORDS.RED_FOUNTAIN.gridZ}`);
    const rb = tileMap.get(`${SPINE_COORDS.RED_BUFFER.gridX},${SPINE_COORDS.RED_BUFFER.gridZ}`);
    const db = tileMap.get(`${SPINE_COORDS.DRAWBRIDGE.gridX},${SPINE_COORDS.DRAWBRIDGE.gridZ}`);
    const bb = tileMap.get(`${SPINE_COORDS.BLUE_BUFFER.gridX},${SPINE_COORDS.BLUE_BUFFER.gridZ}`);
    const bf = tileMap.get(`${SPINE_COORDS.BLUE_FOUNTAIN.gridX},${SPINE_COORDS.BLUE_FOUNTAIN.gridZ}`);

    assert.ok(rf && rf.spineRole === 'red_fountain' && rf.biome === 'fountain', 'T2: RF (-2,-2) present');
    assert.deepEqual([...rf!.exits].sort(), ['E', 'S'], 'T2: RF (-2,-2) has diagonal corner exits E, S');
    assert.ok(rb && rb.spineRole === 'buffer' && rb.teamHalf === 'crimson', 'T2: Red Buffer (-1,-2) present');
    assert.ok(db && db.spineRole === 'drawbridge' && db.biome === 'drawbridge', 'T2: Central Crucible DB (0,0) present');
    assert.equal(db!.exits.length, 4, 'T2: Central Crucible (0,0) supports 4-way cardinal entry');
    assert.ok(bb && bb.spineRole === 'buffer' && bb.teamHalf === 'cobalt', 'T2: Blue Buffer (1,2) present');
    assert.ok(bf && bf.spineRole === 'blue_fountain' && bf.biome === 'fountain', 'T2: BF (2,2) present');
    assert.deepEqual([...bf!.exits].sort(), ['N', 'W'], 'T2: BF (2,2) has diagonal corner exits N, W');
    assert.equal(snap.tiles.length, 9, 'T2: 5 core/starter tiles + 3 picks + 1 AI wildcard = 9 starting tiles');
    assert.ok(
      snap.tiles.every((t) => isValidDiagonalSocket(t.gridX, t.gridZ)),
      'T2: Every placed tile sits strictly inside the 19-socket |x - z| <= 2 lattice'
    );

    console.log('PASS T1 & T2: Deck Vote, Opening Draft + AI Wildcard & 19-Socket Diagonal Lattice Verified.');

    // ------------------------------------------------------------------
    // 3. Act 1 Isolation: Mist-Sealed (0,0) & Midline Seams, Hemisphere Locking, PvE Only
    // ------------------------------------------------------------------
    assert.equal(snap.matchState.spineGates?.drawbridgeLowered, false, 'T3: DB (0,0) starts sealed in Act 1');
    assert.equal(room.isPointWalkable(0, 0, 0.5), false, 'T3: Mist-sealed Crucible DB (0,0) impassable in Act 1');

    const redExitsAct1 = room.computeOpenExits('crimson');
    const blueExitsAct1 = room.computeOpenExits('cobalt');
    assert.ok(
      redExitsAct1.length > 0 && redExitsAct1.every((s) => s.gridX + s.gridZ <= -1),
      'T3: Act 1 locks Crimson placements to NW hemisphere (x + z <= -1)'
    );
    assert.ok(
      blueExitsAct1.length > 0 && blueExitsAct1.every((s) => s.gridX + s.gridZ >= 1),
      'T3: Act 1 locks Cobalt placements to SE hemisphere (x + z >= +1)'
    );

    assert.equal(isPvpDamageEnabled(), false, 'T3: PvP must be disabled in Act 1');
    const redState = snap.players.find((p) => p.id === 'red_human')!;
    const blueState = snap.players.find((p) => p.id === 'blue_human')!;
    assert.equal(canHeroDamageHero(redState, blueState), false, 'T3: Cross-team PvP blocked in Act 1');

    const rfWorld = MapGridAndSpineBuilder.getTeamFountainWorldPos('crimson');
    const bfWorld = MapGridAndSpineBuilder.getTeamFountainWorldPos('cobalt');
    assert.ok(
      Math.hypot(redState.x - rfWorld.x, redState.z - rfWorld.z) < TILE_WORLD_SIZE * 0.5,
      'T3: Crimson hero starts near Red Fountain (-2 tiles, -2 tiles)'
    );
    assert.ok(
      Math.hypot(blueState.x - bfWorld.x, blueState.z - bfWorld.z) < TILE_WORLD_SIZE * 0.5,
      'T3: Cobalt hero starts near Blue Fountain (+2 tiles, +2 tiles)'
    );
    assert.equal(snap.tileEnvyIntel?.length ?? 0, 0, 'T3: No Tile Envy intel before Mist lifts');

    console.log('PASS T3: Act 1 Mist Isolation, Diagonal Hemisphere Locking & Pure PvE Verified.');

    // ------------------------------------------------------------------
    // 4. Mid-Run Invincible Frozen Stasis Placement (before Act 3 fills cap)
    // ------------------------------------------------------------------
    const internalPlayers = (
      room as unknown as {
        players: Map<string, { state: PlayerState; input: Record<string, unknown> }>;
      }
    ).players;
    const blueP = internalPlayers.get('blue_human')!.state;
    const triggerPlacementFn = (
      room as unknown as {
        triggerFrozenTilePlacement: (
          p: { state: PlayerState },
          src: 'chest' | 'scroll',
          x: number,
          z: number
        ) => boolean;
      }
    ).triggerFrozenTilePlacement.bind(room);
    const triggered = triggerPlacementFn({ state: blueP }, 'scroll', blueP.x, blueP.z);
    assert.equal(triggered, true, 'T4: Triggers frozen tile placement draft');
    assert.equal(blueP.isPlacingTile, true, 'T4: Character enters frozen invincible stasis');

    const startHp = blueP.hp;
    const startX = blueP.x;
    const startZ = blueP.z;
    damageFn(blueP, 95);
    room.handleInput('blue_human', {
      moveX: -1,
      moveZ: 1,
      aimAngle: 0,
      aimWorldX: 0,
      aimWorldZ: 0,
      primaryAttack: false,
      abilityQ: false,
      abilityE: false,
      abilityR: false,
      interact: false,
    });
    updateFn(0.2);
    assert.equal(blueP.hp, startHp, 'T4: Invincible stasis blocks incoming damage');
    assert.equal(blueP.x, startX, 'T4: Frozen stasis prevents horizontal movement');
    assert.equal(blueP.z, startZ, 'T4: Frozen stasis prevents vertical movement');

    const blueOpenSlots = room.computeOpenExits('cobalt');
    let placedStasis = false;
    for (const optIdx of [0, 1]) {
      const opt = blueP.pendingDraft?.options[optIdx];
      if (!opt) continue;
      blueP.pendingDraft!.selectedIndex = optIdx;
      for (const s of blueOpenSlots) {
        const rot = pickBestRotation(s, opt.baseExits);
        room.handlePlaceTile('blue_human', { gridX: s.gridX, gridZ: s.gridZ, rotation: rot });
        if (!blueP.isPlacingTile) {
          placedStasis = true;
          break;
        }
      }
      if (placedStasis) break;
    }
    assert.equal(blueP.isPlacingTile, false, 'T4: Placing tile exits frozen stasis back into live combat');
    assert.equal(blueP.pendingDraft, null, 'T4: Pending draft clears on confirm');

    console.log('PASS T4: Mid-Run Invincible Frozen Stasis Placement Verified.');

    // ------------------------------------------------------------------
    // 5. Act 2 Mist Lift (ACT2_START_SEC): Crucible Opens, Wing Seams Unlock, Guaranteed Connectivity
    // ------------------------------------------------------------------
    room.handleDevFastForward({ targetElapsedSec: ACT2_START_SEC + 1 });
    let sawDrawbridgeHorn =
      room.getSnapshot().soundEvents?.some((e) => e.kind === 'drawbridge_horn') ?? false;
    for (let i = 0; i < 30; i++) {
      updateFn(0.1);
      const s = room.getSnapshot();
      if (s.soundEvents?.some((e) => e.kind === 'drawbridge_horn')) {
        sawDrawbridgeHorn = true;
      }
    }

    snap = room.getSnapshot();
    assert.equal(snap.matchState.phase, 'ACT2_TURF_WAR', 'T5: Clock >= ACT2_START_SEC triggers Act 2');
    assert.equal(snap.matchState.spineGates?.drawbridgeLowered, true, 'T5: Crucible Drawbridge lowers in Act 2');
    assert.equal(snap.matchState.spineGates?.drawbridgeDropProgress, 1, 'T5: Drawbridge animation completes to 1');
    assert.ok(sawDrawbridgeHorn, 'T5: drawbridge_horn audio event fires on Act 2 transition');
    assert.equal(room.isPointWalkable(0, 0, 0.5), true, 'T5: Lowered Central Crucible DB (0,0) becomes walkable');
    assert.equal(isPvpDamageEnabled(), true, 'T5: PvP unlocks in Act 2');
    assert.equal(canHeroDamageHero(redState, blueState), true, 'T5: Cross-team PvP allowed in Act 2');

    // Verify ensureMistLiftConnectivity guaranteed a walkable tile chain from BOTH fountains into (0,0)!
    const placementSys = new TileDeckAndPlacementSystem();
    const internalTiles = (room as unknown as { tiles: Map<string, TileData> }).tiles;
    const act2Gates = snap.matchState.spineGates!;
    const hasPathToCrucible = (team: 'crimson' | 'cobalt'): boolean => {
      const start = MapGridAndSpineBuilder.getTeamFountainGrid(team);
      const visited = new Set<string>([`${start.gridX},${start.gridZ}`]);
      const queue = [internalTiles.get(`${start.gridX},${start.gridZ}`)!];
      const dirs: Array<['N' | 'E' | 'S' | 'W', number, number]> = [
        ['N', 0, -1],
        ['E', 1, 0],
        ['S', 0, 1],
        ['W', -1, 0],
      ];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        if (cur.gridX === 0 && cur.gridZ === 0) return true;
        for (const [dir, dx, dz] of dirs) {
          const k = `${cur.gridX + dx},${cur.gridZ + dz}`;
          if (visited.has(k)) continue;
          const nb = internalTiles.get(k);
          if (!nb) continue;
          if (!MapGridAndSpineBuilder.isEdgePassable(cur, nb, dir, act2Gates)) continue;
          visited.add(k);
          queue.push(nb);
        }
      }
      return false;
    };
    assert.equal(hasPathToCrucible('crimson'), true, 'T5: Mist Lift guarantees Crimson Fountain -> (0,0) path');
    assert.equal(hasPathToCrucible('cobalt'), true, 'T5: Mist Lift guarantees Cobalt Fountain -> (0,0) path');
    assert.ok(internalTiles.size <= MAX_MAP_TILES, `T5: Total tiles (${internalTiles.size}) never exceeds 17/19 cap`);

    // Verify Top Wing midline seam (+1, -1) is locked in Act 1 and unlocked in Act 2
    const sampleSource =
      Array.from(internalTiles.values()).find((t) => t.biome !== 'fountain' && !t.isStartingCross) ||
      Array.from(internalTiles.values())[0];
    const mockTiles = new Map<string, TileData>(internalTiles);
    mockTiles.delete('1,-1');
    mockTiles.set('0,-2', {
      ...sampleSource,
      id: 'tile_0_-2',
      gridX: 0,
      gridZ: -2,
      exits: ['N', 'E', 'S', 'W'],
      owner: 'crimson',
      placedByTeam: 'crimson',
      spineRole: undefined,
    });
    mockTiles.set('0,-1', {
      ...sampleSource,
      id: 'tile_0_-1',
      gridX: 0,
      gridZ: -1,
      exits: ['N', 'E', 'S', 'W'],
      owner: 'crimson',
      placedByTeam: 'crimson',
      spineRole: undefined,
    });
    const act1Gates = {
      drawbridgeLowered: false,
      drawbridgeDropProgress: 0,
      bossTransitionUnlocked: false,
      zeppelinUnlocked: false,
      btBossDamageByTeam: { crimson: 0, cobalt: 0 },
      btBossAdvantageTeam: null,
    };
    const slotsLocked = placementSys.computeValidOpenExits(mockTiles, act1Gates, 'crimson');
    const slotsUnlocked = placementSys.computeValidOpenExits(mockTiles, act2Gates, 'crimson');
    assert.equal(
      slotsLocked.some((s) => s.gridX === 1 && s.gridZ === -1),
      false,
      'T5: Top Wing midline seam (+1,-1) must stay locked while Mist is active in Act 1'
    );
    assert.equal(
      slotsUnlocked.some((s) => s.gridX === 1 && s.gridZ === -1),
      true,
      'T5: Top Wing midline seam (+1,-1) unlocks in Act 2 once Mist lifts'
    );

    // Tile Envy intel populated in Act 2 without leaking raw hero coordinates
    const spawnChestFn = (
      room as unknown as { spawnGuardedWaystoneChest: () => void }
    ).spawnGuardedWaystoneChest.bind(room);
    spawnChestFn();
    updateFn(0.1);
    snap = room.getSnapshot();
    const envyIntel = snap.tileEnvyIntel ?? [];
    assert.ok(envyIntel.length > 0, 'T5: Act 2 emits Tile Envy landmark intel');
    assert.ok(
      envyIntel.every(
        (item) =>
          typeof item.gridX === 'number' &&
          typeof item.gridZ === 'number' &&
          !('x' in (item as unknown as Record<string, unknown>)) &&
          !('z' in (item as unknown as Record<string, unknown>))
      ),
      'T5: Tile Envy intel exposes tile landmarks only, never raw hero coordinates'
    );

    console.log('PASS T5: Act 2 Mist Lift, Multi-Seam Wing Unlock, Reciprocal Crucible Guarantee & Tile Envy Verified.');

    // ------------------------------------------------------------------
    // 6. Unified Act 3 Crucible at (0,0): Boss = Extraction Lock -> Boarding Pass + 20s Window
    // ------------------------------------------------------------------
    room.handleDevFastForward({ targetElapsedSec: ACT3_START_SEC + 1 });
    let sawExtractionHorn =
      room.getSnapshot().soundEvents?.some((e) => e.kind === 'extraction_horn') ?? false;
    for (let i = 0; i < 15; i++) {
      updateFn(0.1);
      const s = room.getSnapshot();
      if (s.soundEvents?.some((e) => e.kind === 'extraction_horn')) {
        sawExtractionHorn = true;
      }
    }

    snap = room.getSnapshot();
    assert.equal(snap.matchState.phase, 'ACT3_EXTRACTION', 'T6: Clock >= ACT3_START_SEC triggers Act 3');
    assert.ok(sawExtractionHorn, 'T6: extraction_horn audio event fires on Act 3 ignition');
    assert.equal(ZEPPELIN_ZONE_CENTER.x, 0, 'T6: Unified Crucible Zeppelin X anchored at 0');
    assert.equal(ZEPPELIN_ZONE_CENTER.z, 0, 'T6: Unified Crucible Zeppelin Z anchored at 0');

    // Anti-Third-Party Boss Incentive unit check (<35% steal gives majority team advantage)
    const smTest = new MatchStateMachine();
    smTest.forceUnlockAct3();
    smTest.recordBtBossDamage('crimson', 750);
    smTest.recordBtBossDamage('cobalt', 250);
    assert.equal(
      smTest.resolveBossAdvantageTeam('cobalt'),
      'crimson',
      'T6: Third-party <35% kill steal still awards majority-damage Crimson team the advantage'
    );

    // Verify World Boss spawned directly at (0, 0) AND Sky-Zeppelin is LOCKED until Boss dies!
    const enemiesMap = (
      room as unknown as {
        enemies: Map<
          string,
          { id: string; isBoss?: boolean; hp: number; x: number; z: number; spawnTimer?: number; state?: string }
        >;
      }
    ).enemies;
    const boss = Array.from(enemiesMap.values()).find((e) => e.isBoss);
    assert.ok(boss, 'T6: Act 3 spawns the World Boss inside the Central Crucible');
    assert.ok(
      Math.abs(boss.x) <= TILE_WORLD_SIZE * 0.5 && Math.abs(boss.z) <= TILE_WORLD_SIZE * 0.5,
      `T6: World Boss spawns inside Central Crucible (0, 0), got (${boss.x.toFixed(1)}, ${boss.z.toFixed(1)})`
    );
    assert.equal(
      snap.zeppelin.arrived,
      false,
      'T6: Boss = Extraction Lock — Sky-Zeppelin must NOT arrive while World Boss is alive'
    );

    // Let 1.2s arrival portal close while verifying standing at (0,0) cannot start extraction channel
    const redP = internalPlayers.get('red_human')!.state;
    for (let i = 0; i < 14; i++) {
      moveOthersOutsideCrucible(internalPlayers, 'red_human');
      redP.x = 0;
      redP.z = 0;
      redP.hp = redP.maxHp;
      updateFn(0.1);
    }
    assert.equal(
      room.getSnapshot().matchState.zeppelin.channelingHeroId,
      null,
      'T6: Extraction channel cannot start while World Boss locks the Crucible'
    );

    // Slay the World Boss -> drops Captain's Boarding Pass, summons Zeppelin over (0,0), opens 20s Window!
    redP.hp = Math.max(10, redP.maxHp - 120);
    redP.cooldowns.q = 8;
    redP.cooldowns.e = 10;
    redP.cooldowns.r = 20;
    damageEnemyFn(boss, boss.hp * 2, redP, true);
    updateFn(0.1);

    snap = room.getSnapshot();
    assert.equal(snap.matchState.spineGates?.btBossAdvantageTeam, 'crimson', 'T6: Boss advantage awarded to Crimson');
    assert.ok(redP.activeBuffs.shield >= 7.5, 'T6: Boss kill advantage grants shield burst');
    assert.ok(
      redP.cooldowns.q <= 4.1 && redP.cooldowns.e <= 5.1 && redP.cooldowns.r <= 10.1,
      'T6: Boss kill advantage halves Q/E/R cooldowns'
    );
    assert.equal(snap.zeppelin.arrived, true, 'T6: Slaying World Boss immediately calls Sky-Zeppelin over (0,0)');
    assert.equal(snap.zeppelin.worldX, 0);
    assert.equal(snap.zeppelin.worldZ, 0);
    assert.ok(
      (snap.matchState.boardingWindowSec ?? 0) >= 18.0,
      `T6: Slaying World Boss opens 20s Boarding Window (got ${snap.matchState.boardingWindowSec})`
    );
    assert.equal(snap.matchState.grommakSlayerTeam, 'crimson', 'T6: Crimson recorded as Boss-slaying team');
    assert.ok(
      snap.matchState.boardingPass.pos !== null || snap.matchState.boardingPass.carrierId !== null,
      'T6: Slaying World Boss drops the Captain’s Boarding Pass at (0,0)'
    );

    // Clear ambient mobs & channel at (0,0) during 20s Boarding Window -> 3.5s fast channel extracts & wins!
    enemiesMap.clear();
    for (let i = 0; i < 14; i++) {
      moveOthersOutsideCrucible(internalPlayers, 'red_human');
      redP.x = 2.5;
      redP.z = 0;
      redP.hp = redP.maxHp;
      updateFn(0.25);
      if (room.getSnapshot().phase === 'gameover') break;
    }
    snap = room.getSnapshot();
    assert.equal(
      snap.matchState.zeppelin.duration,
      PASS_CHANNEL_DURATION,
      'T6: Boss-slaying team channels at 3.5s speed during the 20s Boarding Window'
    );
    assert.equal(snap.phase, 'gameover', 'T6: Completing Crucible extraction at (0,0) wins the match');
    assert.equal(snap.matchState.winnerTeam, 'crimson');
    assert.equal(snap.matchState.winReason, 'extraction');

    console.log('PASS T6: Unified Act 3 Crucible (Boss Lock -> Pass Drop + 20s Window + (0,0) Extraction) Verified.');

    // ------------------------------------------------------------------
    // 7. 45° Isometric Doorway Corner-Bevel / Vertex Slide Deflection
    // ------------------------------------------------------------------
    const mockHero: PlayerState = {
      ...redP,
      x: 23.8,
      z: 6.2, // Grazing just past a 12u-wide doorway lip at x=24 (doorway open for |z| <= 6.0)
      vx: 0,
      vz: 0,
      extracted: false,
      isPlacingTile: false,
      respawnTimer: 0,
      rootTimer: 0,
    };
    // Walkability: tile interior x < 24 is open, doorway x >= 24 is open only for |z| <= 6.0!
    const doorwayWalkable = (wx: number, wz: number): boolean => wx < 24.0 || Math.abs(wz) <= 6.0;
    const moved = PlayerPhysics.integrateMovement(
      mockHero,
      {
        // Holding pure Screen-Right ('D') in the 45° diamond basis: (+1/√2, +1/√2), which pushes into the +Z lip if undeflected,
        // or holding NE-ish (+1, -0.15) near the lip -> corner bevel deflects smoothly into the open doorway!
        moveX: Math.SQRT1_2,
        moveZ: -Math.SQRT1_2 * 0.35,
        aimAngle: 0,
        aimWorldX: 30,
        aimWorldZ: 0,
        primaryAttack: false,
        abilityQ: false,
        abilityE: false,
        abilityR: false,
        interact: false,
      },
      [],
      doorwayWalkable,
      0.25,
      1.0
    );
    assert.equal(moved, true, 'T7: Hero keeps moving instead of snagging dead on doorway vertex');
    assert.ok(
      mockHero.x > 24.0 && Math.abs(mockHero.z) <= 6.0,
      `T7: Corner-bevel slide guides hero cleanly into doorway passage (got x=${mockHero.x.toFixed(2)}, z=${mockHero.z.toFixed(2)})`
    );

    console.log('PASS T7: 45° Isometric Doorway Corner-Bevel Slide Deflection Verified.');
    console.log('ALL 19-SOCKET DIAGONAL LATTICE & UNIFIED ACT 3 CRUCIBLE TESTS PASSED!');
  } finally {
    clearInterval((room as unknown as { tickInterval: NodeJS.Timeout }).tickInterval);
  }
}

runSplitSpineMobaTests();
