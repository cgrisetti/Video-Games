import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import {
  HERO_ROSTER,
  TILE_WORLD_SIZE,
  type PlayerInputState,
  type PlayerState,
} from '../../../shared/protocol.js';
import {
  compileSharedTopologyForTile,
  computeTileFeatureTopologyOverrides,
  integratePlayerMovement,
  isWorldPointWalkable,
} from '../../../shared/playerPhysics.js';
import type { CompiledTileTopology } from '../../../shared/tileTopology.js';
import { GameRoom } from '../GameRoom.js';
import { AbilityInputHandler, type CombatContext } from '../game/inputHandler.js';
import { PlayerPhysics } from '../game/playerPhysics.js';

function createFakeIo(): Server {
  const emitter = {
    emit: () => undefined,
  };
  return {
    to: () => emitter,
    emit: () => undefined,
  } as unknown as Server;
}

function createFakeSocket(id: string): Socket {
  return {
    id,
    join: () => undefined,
    emit: () => undefined,
  } as unknown as Socket;
}

function blankInput(overrides: Partial<PlayerInputState> = {}): PlayerInputState {
  return {
    moveX: 0,
    moveZ: 0,
    aimAngle: 0,
    aimWorldX: 0,
    aimWorldZ: 5,
    primaryAttack: false,
    abilityQ: false,
    abilityW: false,
    abilityE: false,
    abilityR: false,
    interact: false,
    ...overrides,
  };
}

function makeHero(
  id: string,
  heroClass: PlayerState['heroClass'],
  overrides: Partial<PlayerState> = {}
): PlayerState {
  const meta = HERO_ROSTER[heroClass];
  return {
    id,
    name: meta.shortName,
    heroClass,
    ready: true,
    connected: true,
    isBot: false,
    slotIndex: 0,
    team: 'crimson',
    kills: 0,
    deaths: 0,
    hasBounty: false,
    hasBoardingPass: false,
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    aimAngle: 0,
    lastProcessedInputSeq: 0,
    animState: 'idle',
    isPlacingTile: false,
    hp: meta.maxHp,
    maxHp: meta.maxHp,
    armorStacks: 0,
    level: 1,
    xp: 0,
    xpToNext: 100,
    gold: 0,
    bankedScore: 0,
    moveSpeed: meta.moveSpeed,
    attackDamage: meta.baseDamage,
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
    ...overrides,
  };
}

function stepRoom(room: GameRoom, dt: number): void {
  (room as unknown as { update: (delta: number) => void }).update(dt);
}

function makeStubCombatCtx(): CombatContext {
  return {
    enemies: [],
    spawners: [],
    otherPlayers: [],
    isWalkable: () => true,
    spawnProjectile: () => undefined,
    spawnVisualEffect: () => undefined,
    spawnTelegraph: () => undefined,
    placeTemporaryObstacle: () => undefined,
    interruptBossChanneling: () => false,
    damageEnemy: () => undefined,
    damageSpawner: () => undefined,
    damageHero: () => undefined,
    damageBanner: () => undefined,
    damageObjective: () => undefined,
    setPlayerAnimLock: () => undefined,
    pushFloatingEvent: () => undefined,
    emitSoundEvent: () => undefined,
  };
}

// =========================================================================
// 1. Monotonic seq tracking & lastProcessedInputSeq on GameRoom
// =========================================================================
{
  const room = new GameRoom(createFakeIo(), 'CTRL');
  const sock = createFakeSocket('p_ctrl_1');
  room.addPlayer(sock);
  room.handleLobbyUpdate(sock.id, { heroClass: 'lyra', ready: true });
  room.handleDevFastForward({});
  // Advance past countdown into playing phase
  for (let i = 0; i < 60; i++) {
    stepRoom(room, 0.1);
  }

  let snap = room.getSnapshot();
  assert.equal(snap.phase, 'playing', 'Room should be in playing phase');
  const me0 = snap.players.find((p) => p.id === sock.id)!;
  assert.equal(me0.lastProcessedInputSeq ?? 0, 0, 'Initial lastProcessedInputSeq is 0');

  // Send monotonic inputs seq 1 -> 2 -> 3
  room.handleInput(sock.id, blankInput({ seq: 1, moveX: 1, moveZ: 0 }));
  stepRoom(room, 1 / 30);
  snap = room.getSnapshot();
  assert.equal(
    snap.players.find((p) => p.id === sock.id)!.lastProcessedInputSeq,
    1,
    'Server acknowledges seq=1 after simulation tick'
  );

  room.handleInput(sock.id, blankInput({ seq: 2, moveX: 1, moveZ: 0 }));
  room.handleInput(sock.id, blankInput({ seq: 3, moveX: 0, moveZ: 1 }));
  stepRoom(room, 1 / 30);
  snap = room.getSnapshot();
  const me3 = snap.players.find((p) => p.id === sock.id)!;
  assert.equal(me3.lastProcessedInputSeq, 3, 'Server advances lastProcessedInputSeq to 3');

  // Send stale out-of-order seq=1 packet; must be ignored
  const zBefore = me3.z;
  room.handleInput(sock.id, blankInput({ seq: 1, moveX: 0, moveZ: -1 }));
  stepRoom(room, 1 / 30);
  snap = room.getSnapshot();
  const meAfterStale = snap.players.find((p) => p.id === sock.id)!;
  assert.equal(
    meAfterStale.lastProcessedInputSeq,
    3,
    'Stale seq packet must not regress lastProcessedInputSeq'
  );
  assert.ok(
    meAfterStale.z >= zBefore,
    `Stale reverse packet must be ignored (z before=${zBefore}, after=${meAfterStale.z})`
  );

  room.destroy();
  console.log('PASS 1: Monotonic input seq & lastProcessedInputSeq tracking');
}

// =========================================================================
// 2. Shared movement & walkability parity across tile seam and 45° bevel
// =========================================================================
{
  const room = new GameRoom(createFakeIo(), 'SEAM');
  const sock = createFakeSocket('p_seam_1');
  room.addPlayer(sock);
  room.handleLobbyUpdate(sock.id, { heroClass: 'garrik', ready: true });
  room.handleDevFastForward({});
  for (let i = 0; i < 60; i++) stepRoom(room, 0.1);

  const snap = room.getSnapshot();
  const tileMap = new Map(snap.tiles.map((t) => [`${t.gridX},${t.gridZ}`, t]));
  const topoCache = new Map<string, CompiledTileTopology | null>();
  const getCompiled = (t: (typeof snap.tiles)[number]): CompiledTileTopology | null => {
    if (topoCache.has(t.id)) return topoCache.get(t.id)!;
    const c = compileSharedTopologyForTile(t);
    topoCache.set(t.id, c);
    return c;
  };
  const overrides = computeTileFeatureTopologyOverrides(snap.tileFeatures);
  const sharedWalkable = (wx: number, wz: number, r: number): boolean =>
    isWorldPointWalkable(wx, wz, r, {
      getTile: (gx, gz) => tileMap.get(`${gx},${gz}`),
      gates: snap.matchState.spineGates,
      getCompiledTopology: getCompiled,
      getOpenTopologyFeatureIds: (t) => overrides.openFeatureIdsByTile.get(t.id),
      getClosedTopologyFeatureIds: (t) => overrides.closedFeatureIdsByTile.get(t.id),
    });

  // Start near the east seam of crimson fountain (-2, -2) walking east into (-1, -2) buffer
  const seamStartX = -2 * TILE_WORLD_SIZE + TILE_WORLD_SIZE / 2 - 4.0;
  const seamStartZ = -2 * TILE_WORLD_SIZE;
  const serverHero = makeHero('h_srv', 'garrik', { x: seamStartX, z: seamStartZ });
  const clientHero = makeHero('h_cli', 'garrik', { x: seamStartX, z: seamStartZ });

  const walkEast = blankInput({ moveX: 1, moveZ: 0, aimAngle: Math.PI / 2 });
  for (let i = 0; i < 45; i++) {
    PlayerPhysics.integrateMovement(
      serverHero,
      walkEast,
      [],
      (wx, wz, r) => room.isPointWalkable(wx, wz, r),
      1 / 30
    );
    integratePlayerMovement(clientHero, walkEast, [], sharedWalkable, 1 / 30);
  }
  assert.ok(
    serverHero.x > -2 * TILE_WORLD_SIZE + TILE_WORLD_SIZE / 2 + 1.0,
    `Hero should cross east tile seam cleanly (x=${serverHero.x})`
  );
  assert.ok(
    Math.hypot(serverHero.x - clientHero.x, serverHero.z - clientHero.z) < 1e-6,
    `Shared & server tile seam crossing must match identically (delta=${Math.hypot(
      serverHero.x - clientHero.x,
      serverHero.z - clientHero.z
    )})`
  );

  // Test 45° corner bevel slide near fountain doorway jamb
  const jambX = -2 * TILE_WORLD_SIZE + 14.8;
  const jambZ = -2 * TILE_WORLD_SIZE + 14.8;
  const srvBevel = makeHero('b_srv', 'lyra', { x: jambX, z: jambZ });
  const cliBevel = makeHero('b_cli', 'lyra', { x: jambX, z: jambZ });
  const diagD = blankInput({ moveX: Math.SQRT1_2, moveZ: Math.SQRT1_2, aimAngle: 0.785 });
  for (let i = 0; i < 20; i++) {
    PlayerPhysics.integrateMovement(
      srvBevel,
      diagD,
      [],
      (wx, wz, r) => room.isPointWalkable(wx, wz, r),
      1 / 30
    );
    integratePlayerMovement(cliBevel, diagD, [], sharedWalkable, 1 / 30);
  }
  assert.ok(
    Math.hypot(srvBevel.x - cliBevel.x, srvBevel.z - cliBevel.z) < 1e-6,
    'Shared & server 45° corner bevel slide must match identically'
  );

  room.destroy();
  console.log('PASS 2: Shared & server movement parity across tile seams and 45° bevels');
}

// =========================================================================
// 3. Fungalina Vault Dash discrete trigger (moving vector & stationary aim)
// =========================================================================
{
  const ctx = makeStubCombatCtx();

  // 3a. Moving via discrete trigger: dashes along live (moveX, moveZ), NOT aimAngle or backstep
  const lyraMoving = makeHero('lyr_disc_move', 'lyra', { x: 0, z: 0, aimAngle: 0 });
  AbilityInputHandler.handleDiscreteTrigger(
    lyraMoving,
    { key: 'KeyW', aimAngle: 0, aimWorldX: 0, aimWorldZ: 8, moveX: -1, moveZ: 0 },
    { value: false },
    ctx
  );
  assert.ok(
    lyraMoving.x < -4.0 && Math.abs(lyraMoving.z) < 0.1,
    `Discrete Vault Dash while moving left must dash -X (got x=${lyraMoving.x}, z=${lyraMoving.z})`
  );

  // 3b. Stationary discrete trigger with explicit (0, 0): dashes in aim direction (shared/heroData.ts:337)
  const lyraStill = makeHero('lyr_disc_still', 'lyra', { x: 0, z: 0, aimAngle: 0 });
  AbilityInputHandler.handleDiscreteTrigger(
    lyraStill,
    { key: 'KeyW', aimAngle: 0, aimWorldX: 0, aimWorldZ: 8, moveX: 0, moveZ: 0 },
    { value: false },
    ctx
  );
  assert.ok(
    lyraStill.z > 4.0 && Math.abs(lyraStill.x) < 0.1,
    `Stationary discrete Vault Dash must dash in aim direction +Z (got x=${lyraStill.x}, z=${lyraStill.z})`
  );

  // 3c. Stationary discrete trigger with omitted moveX/moveZ: dashes in aim direction
  const lyraOmitted = makeHero('lyr_disc_omit', 'lyra', { x: 0, z: 0, aimAngle: Math.PI / 2 });
  AbilityInputHandler.handleDiscreteTrigger(
    lyraOmitted,
    { key: 'KeyW', aimAngle: Math.PI / 2, aimWorldX: 8, aimWorldZ: 0 },
    { value: false },
    ctx
  );
  assert.ok(
    lyraOmitted.x > 4.0 && Math.abs(lyraOmitted.z) < 0.1,
    `Stationary discrete Vault Dash with omitted moveX/moveZ must dash along aimAngle +X (got x=${lyraOmitted.x}, z=${lyraOmitted.z})`
  );

  // 3d. End-to-end GameRoom.handleAbilityTrigger uses live moveX/moveZ
  const room = new GameRoom(createFakeIo(), 'LYRA');
  const sock = createFakeSocket('p_lyra');
  room.addPlayer(sock);
  room.handleLobbyUpdate(sock.id, { heroClass: 'lyra', ready: true });
  room.handleDevFastForward({});
  for (let i = 0; i < 60; i++) stepRoom(room, 0.1);

  const meBefore = room.getSnapshot().players.find((p) => p.id === sock.id)!;
  // Place in open center of crimson fountain plaza away from basin
  meBefore.x = -2 * TILE_WORLD_SIZE + 8.0;
  meBefore.z = -2 * TILE_WORLD_SIZE;
  const startX = meBefore.x;
  const startZ = meBefore.z;

  // Hold movement along +Z while aiming along +X (Math.PI / 2), fire discrete KeyW with live moveZ=1
  room.handleAbilityTrigger(sock.id, {
    key: 'KeyW',
    aimAngle: Math.PI / 2,
    aimWorldX: startX + 8,
    aimWorldZ: startZ,
    moveX: 0,
    moveZ: 1,
  });
  const meAfter = room.getSnapshot().players.find((p) => p.id === sock.id)!;
  assert.ok(
    meAfter.z - startZ > 3.5 && Math.abs(meAfter.x - startX) < 0.2,
    `GameRoom.handleAbilityTrigger must dash Fungalina along live moveZ=+1 (dx=${meAfter.x - startX}, dz=${meAfter.z - startZ})`
  );

  room.destroy();
  console.log('PASS 3: Fungalina Vault Dash discrete trigger (moving + stationary fallback)');
}

console.log('ALL Wave8_ControlsAndPrediction server tests PASSED');
