import assert from 'node:assert/strict';
import {
  HERO_ROSTER,
  TILE_WORLD_SIZE,
  type PlayerInputState,
  type PlayerState,
  type TileData,
  type WorldSnapshot,
} from '../../../../shared/protocol';
import {
  MovementPredictor,
  PREDICTION_RING_BUFFER_CAPACITY,
  RECONCILE_SILENT_THRESHOLD,
  RECONCILE_SMOOTH_DURATION_SEC,
} from '../MovementPredictor';
import {
  attachInputResetListeners,
  computeIsometricMoveVector,
  createZeroedCombatInput,
} from '../inputHygiene';

function makeTile(
  id: string,
  gridX: number,
  gridZ: number,
  exits: TileData['exits'],
  biome: TileData['biome'] = 'whispering_forest'
): TileData {
  return {
    id,
    cardId: 'ew_01',
    cardNumber: 1,
    name: id,
    deckTheme: 'emerald_weald',
    deckLabel: 'Emerald Weald',
    biome,
    tier: 'frontier',
    midGameDynamic: 'none',
    midGameLabel: '',
    lateGameDynamic: 'none',
    lateGameLabel: '',
    strategicTag: '',
    lore: '',
    sightlines: '',
    mobDensity: 'low',
    edgeFeatures: { N: 'wall', S: 'wall', E: 'wall', W: 'wall' },
    gridX,
    gridZ,
    rotation: 0,
    exits,
    placedBy: 'System',
    owner: 'neutral',
    bannerHp: 0,
    maxBannerHp: 0,
    obstacles: [],
    chestActive: false,
    chestOpened: false,
    chestX: 0,
    chestZ: 0,
    collapseState: 'safe',
  } as unknown as TileData;
}

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  const meta = HERO_ROSTER.lyra;
  return {
    id: 'local_1',
    name: 'Fungalina',
    heroClass: 'lyra',
    ready: true,
    connected: true,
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

function makeSnapshot(player: PlayerState, tiles: TileData[]): WorldSnapshot {
  const spineGates = {
    drawbridgeLowered: false,
    drawbridgeDropProgress: 0,
    bossTransitionUnlocked: false,
    zeppelinUnlocked: false,
    btBossDamageByTeam: { crimson: 0, cobalt: 0 },
    btBossAdvantageTeam: null,
  };
  return {
    roomCode: 'TEST',
    phase: 'playing',
    countdownSeconds: 0,
    matchElapsedSeconds: 30,
    maxMapTiles: 17,
    lockedDeckId: 'emerald_weald',
    lockedDeckName: 'Emerald Weald',
    activeBossId: 'grommak',
    deckRemainingCount: 10,
    deckTotalCount: 18,
    players: [player],
    tilesRevision: 1,
    tiles,
    openExits: [],
    resources: [],
    shrines: [],
    tileFeatures: [],
    spawners: [],
    enemies: [],
    projectiles: [],
    telegraphs: [],
    loot: [],
    floatingEvents: [],
    soundEvents: [],
    nextWaystoneSeconds: 30,
    activeWaystoneTileId: null,
    matchState: {
      phase: 'ACT1_LAND_GRAB',
      elapsedSec: 30,
      tileCap: 17,
      fastMatch: false,
      winnerTeam: null,
      winReason: null,
      activeBossId: 'grommak',
      teams: {
        crimson: { id: 'crimson', name: 'Crimson', color: '#D93829', score: 0, tilesOwned: 0, kills: 0, goldEarned: 0 },
        cobalt: { id: 'cobalt', name: 'Cobalt', color: '#2B7CE9', score: 0, tilesOwned: 0, kills: 0, goldEarned: 0 },
      },
      spineGates,
      activeObjective: null,
      nextObjectiveSec: 270,
      nextPatrolSec: 60,
      boardingPass: { carrierId: null, pos: null },
      zeppelin: { active: false, channelingHeroId: null, channelingTeam: null, progress: 0, duration: 3.5 },
    },
    banner: null,
    superlatives: [],
  } as unknown as WorldSnapshot;
}

function makeInput(seq: number, moveX: number, moveZ: number, aimAngle = 0): PlayerInputState {
  return {
    seq,
    moveX,
    moveZ,
    aimAngle,
    aimWorldX: 0,
    aimWorldZ: 5,
    primaryAttack: false,
    abilityQ: false,
    abilityW: false,
    abilityE: false,
    abilityR: false,
    interact: false,
  };
}

// =========================================================================
// 1. Immediate <16ms local visual prediction & ring buffer pruning
// =========================================================================
{
  const tiles = [
    makeTile('t_0_0', 0, 0, ['N', 'S', 'E', 'W']),
    makeTile('t_1_0', 1, 0, ['N', 'S', 'E', 'W']),
  ];
  const player = makePlayer({ x: 0, z: 0, lastProcessedInputSeq: 0 });
  const snap = makeSnapshot(player, tiles);

  const predictor = new MovementPredictor();
  predictor.reconcile(snap, 'local_1', 1000);

  // Single 12ms animation frame (<16ms) immediately moves local hero visually
  const pose12ms = predictor.stepFrame(0.012, { moveX: 1, moveZ: 0, aimAngle: 1.57 }, snap, 'local_1')!;
  assert.ok(
    pose12ms.x > 0.05 && Math.abs(pose12ms.z) < 1e-6,
    `Local hero must move immediately within a 12ms frame (x=${pose12ms.x})`
  );
  assert.equal(pose12ms.isMoving, true, 'Local moving flag activates immediately');
  const view = predictor.applyToPlayerState(player);
  assert.equal(view.animState, 'run', 'Local animState switches from idle to run immediately');

  // Ring buffer capacity cap & seq pruning
  for (let seq = 1; seq <= PREDICTION_RING_BUFFER_CAPACITY + 10; seq++) {
    predictor.recordInput(makeInput(seq, 1, 0), snap, 'local_1', 1 / 30);
  }
  assert.equal(
    predictor.getPendingCount(),
    PREDICTION_RING_BUFFER_CAPACITY,
    'Ring buffer caps at PREDICTION_RING_BUFFER_CAPACITY'
  );

  // Acknowledge up to seq 70 -> only 4 remain (71, 72, 73, 74)
  const ackSnap = makeSnapshot(makePlayer({ x: 5, z: 0, lastProcessedInputSeq: 70 }), tiles);
  predictor.reconcile(ackSnap, 'local_1', 1050);
  assert.equal(predictor.getPendingCount(), 4, 'Reconcile prunes all entries with seq <= lastProcessedInputSeq');
  console.log('PASS 1: Immediate <16ms local prediction & ring buffer pruning');
}

// =========================================================================
// 2. Reconciliation thresholds: <0.15u silent accept, 0.15..2.5u smooth <=80ms, >=2.5u forced snap
// =========================================================================
{
  const tiles = [makeTile('t_0_0', 0, 0, ['N', 'S', 'E', 'W'])];
  const basePlayer = makePlayer({ x: 0, z: 0, lastProcessedInputSeq: 0 });
  const snap0 = makeSnapshot(basePlayer, tiles);

  const predictor = new MovementPredictor();
  predictor.reconcile(snap0, 'local_1', 1000);

  // Predict 3 ticks at 30 Hz moving +X
  const dt = 1 / 30;
  for (let seq = 1; seq <= 3; seq++) {
    predictor.recordInput(makeInput(seq, 1, 0), snap0, 'local_1', dt);
  }
  const predictedBefore = predictor.getCurrentPose()!;
  const expectedOneTickX = basePlayer.moveSpeed * dt;

  // 2a. Residual < 0.15u (0.09u drift on seq=1 ack) -> silently accepted with zero offset/snap
  const snapSmallErr = makeSnapshot(
    makePlayer({ x: expectedOneTickX - 0.09, z: 0, lastProcessedInputSeq: 1 }),
    tiles
  );
  const afterSmall = predictor.reconcile(snapSmallErr, 'local_1', 1033)!;
  assert.ok(
    Math.abs(afterSmall.x - predictedBefore.x) < 1e-6,
    `Residual < ${RECONCILE_SILENT_THRESHOLD}u must be silently accepted without shifting visual pos`
  );
  assert.equal(predictor.getSmoothOffset().remainingSec, 0, 'No smoothing triggered for <0.15u residual');

  // 2b. Larger delta (0.9u server discrepancy on seq=3 ack) -> smoothly converges within <=80ms
  const serverAuthoritativeX = predictedBefore.x - 0.9;
  const snapModerateErr = makeSnapshot(
    makePlayer({ x: serverAuthoritativeX, z: 0, lastProcessedInputSeq: 3 }),
    tiles
  );
  const rightAfterModerate = predictor.reconcile(snapModerateErr, 'local_1', 1066)!;
  assert.ok(
    Math.abs(rightAfterModerate.x - predictedBefore.x) < 1e-5,
    'Visual pose stays continuous at start of smooth convergence (no hard pop)'
  );
  const smoothStart = predictor.getSmoothOffset();
  assert.ok(
    smoothStart.remainingSec > 0 && smoothStart.remainingSec <= RECONCILE_SMOOTH_DURATION_SEC + 1e-6,
    `Smoothing window must be <= 80ms (got ${smoothStart.remainingSec}s)`
  );

  // Advance 5 frames of 16ms (= 80ms total) with zero input -> must fully converge to serverAuthoritativeX
  let latestPose = rightAfterModerate;
  for (let f = 0; f < 5; f++) {
    latestPose = predictor.stepFrame(0.016, { moveX: 0, moveZ: 0, aimAngle: 0 }, snapModerateErr, 'local_1')!;
  }
  assert.ok(
    Math.abs(latestPose.x - serverAuthoritativeX) < 0.01,
    `Smooth reconciliation must converge within 80ms (got x=${latestPose.x}, target=${serverAuthoritativeX})`
  );
  assert.equal(predictor.getSmoothOffset().remainingSec, 0, 'Smooth offset fully cleared by 80ms');

  // 2c. Forced server movement (Fungalina 4.8m Vault Dash) -> clean snap/yield with zero rubber-banding
  const snapDash = makeSnapshot(
    makePlayer({
      x: serverAuthoritativeX + 4.8,
      z: 0,
      animState: 'vault',
      lastProcessedInputSeq: 3,
    }),
    tiles
  );
  const afterDash = predictor.reconcile(snapDash, 'local_1', 1100)!;
  assert.ok(
    Math.abs(afterDash.x - (serverAuthoritativeX + 4.8)) < 1e-5,
    'Forced server dash snaps cleanly without fighting or rubber-banding'
  );
  assert.equal(predictor.getSmoothOffset().remainingSec, 0, 'No laggy offset fighting a forced dash');

  console.log('PASS 2: Reconciliation (<0.15u silent, 0.15..2.5u <=80ms smooth, forced dash snap)');
}

// =========================================================================
// 3. Zero rubber-banding across tile seams & 45° bevels
// =========================================================================
{
  const tiles = [
    makeTile('t_0_0', 0, 0, ['E'], 'fountain'),
    makeTile('t_1_0', 1, 0, ['W', 'E'], 'whispering_forest'),
  ];
  const startX = TILE_WORLD_SIZE / 2 - 2.5;
  let serverX = startX;
  const serverZ = 0;
  const player0 = makePlayer({ x: serverX, z: serverZ, lastProcessedInputSeq: 0 });
  const snap0 = makeSnapshot(player0, tiles);

  const predictor = new MovementPredictor();
  predictor.reconcile(snap0, 'local_1', 1000);

  const dt = 1 / 30;
  let seq = 0;
  // Walk continuously across the tile seam with 2 ticks of simulated network latency
  const sentPositions: number[] = [];
  for (let tick = 1; tick <= 30; tick++) {
    seq += 1;
    predictor.recordInput(makeInput(seq, 1, 0), snap0, 'local_1', dt);
    const pose = predictor.getCurrentPose()!;
    sentPositions.push(pose.x);

    // Server catches up 2 ticks behind
    if (tick >= 3) {
      const ackSeq = tick - 2;
      serverX += player0.moveSpeed * dt;
      const srvSnap = makeSnapshot(
        makePlayer({ x: serverX, z: serverZ, lastProcessedInputSeq: ackSeq }),
        tiles
      );
      const reconciled = predictor.reconcile(srvSnap, 'local_1', 1000 + tick * 33)!;
      assert.ok(
        Math.abs(reconciled.x - pose.x) < 0.01,
        `Zero rubber-banding crossing tile seam at tick ${tick} (pred=${pose.x}, rec=${reconciled.x})`
      );
      assert.equal(
        predictor.getSmoothOffset().remainingSec,
        0,
        'No reconciliation snap/smooth needed across tile seam'
      );
    }
  }
  assert.ok(
    predictor.getCurrentPose()!.x > TILE_WORLD_SIZE / 2 + 2.0,
    'Hero crossed tile seam smoothly without rubber-banding'
  );
  console.log('PASS 3: Zero rubber-banding across tile seams under latency');
}

// =========================================================================
// 4. Window blur & document visibilitychange input hygiene reset
// =========================================================================
{
  const winListeners = new Map<string, Set<() => void>>();
  const docListeners = new Map<string, Set<() => void>>();
  const fakeWin = {
    addEventListener: (type: 'blur', fn: () => void) => {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type)!.add(fn);
    },
    removeEventListener: (type: 'blur', fn: () => void) => {
      winListeners.get(type)?.delete(fn);
    },
  };
  const fakeDoc = {
    hidden: false,
    visibilityState: 'visible',
    addEventListener: (type: 'visibilitychange', fn: () => void) => {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type)!.add(fn);
    },
    removeEventListener: (type: 'visibilitychange', fn: () => void) => {
      docListeners.get(type)?.delete(fn);
    },
  };

  const keysPressed = new Set<string>(['KeyW', 'KeyD']);
  let mouseDownLeft = true;
  let mouseDownRight = true;
  const emitted: PlayerInputState[] = [];
  let seq = 10;

  const resetInputs = () => {
    keysPressed.clear();
    mouseDownLeft = false;
    mouseDownRight = false;
    emitted.push(createZeroedCombatInput(++seq, { aimAngle: 0.5, aimWorldX: 2, aimWorldZ: 3 }));
  };

  const detach = attachInputResetListeners(fakeWin, fakeDoc, resetInputs);

  // Verify isometric WASD projection before reset
  const mv = computeIsometricMoveVector(keysPressed);
  assert.ok(mv.moveX > 0.99 && Math.abs(mv.moveZ) < 1e-6, `W+D projects along +X (got ${mv.moveX}, ${mv.moveZ})`);

  // Trigger window blur
  for (const fn of winListeners.get('blur') ?? []) fn();
  assert.equal(keysPressed.size, 0, 'window.blur clears keysPressed');
  assert.equal(mouseDownLeft, false, 'window.blur clears mouseDownLeft');
  assert.equal(mouseDownRight, false, 'window.blur clears mouseDownRight');
  assert.equal(emitted.length, 1, 'window.blur emits zeroed input frame');
  assert.equal(emitted[0].moveX, 0);
  assert.equal(emitted[0].moveZ, 0);
  assert.equal(emitted[0].primaryAttack, false);
  assert.equal(emitted[0].abilityW, false);
  assert.equal(emitted[0].seq, 11);

  // Re-hold keys and fire visibilitychange while visible (must NOT reset)
  keysPressed.add('KeyA');
  mouseDownLeft = true;
  fakeDoc.hidden = false;
  fakeDoc.visibilityState = 'visible';
  for (const fn of docListeners.get('visibilitychange') ?? []) fn();
  assert.equal(keysPressed.has('KeyA'), true, 'visibilitychange=visible must not clear keys');
  assert.equal(emitted.length, 1, 'visibilitychange=visible must not emit reset');

  // Hide tab -> must clear keys & emit zeroed input frame
  fakeDoc.hidden = true;
  fakeDoc.visibilityState = 'hidden';
  for (const fn of docListeners.get('visibilitychange') ?? []) fn();
  assert.equal(keysPressed.size, 0, 'visibilitychange=hidden clears keysPressed');
  assert.equal(mouseDownLeft, false, 'visibilitychange=hidden clears mouseDownLeft');
  assert.equal(emitted.length, 2, 'visibilitychange=hidden emits zeroed input frame');
  assert.equal(emitted[1].seq, 12);

  detach();
  assert.equal(winListeners.get('blur')?.size ?? 0, 0, 'detach removes blur listener');
  assert.equal(docListeners.get('visibilitychange')?.size ?? 0, 0, 'detach removes visibilitychange listener');

  console.log('PASS 4: Window blur & visibilitychange input reset hygiene');
}

console.log('ALL Wave8_MovementPredictionAndHygiene client tests PASSED');
