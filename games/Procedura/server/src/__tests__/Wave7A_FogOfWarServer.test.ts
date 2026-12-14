import assert from 'node:assert/strict';
import {
  ACE_VISION_RADIUS,
  BEACON_VISION_RADIUS,
  COLLAPSE_VISION_MULT,
  COMBAT_REVEAL_RADIUS,
  COMBAT_REVEAL_SEC,
  FOUNTAIN_VISION_RADIUS,
  FOW_CELL_SIZE,
  FOW_GRID_SIZE,
  FOW_TOTAL_CELLS,
  FOW_WORLD_HALF,
  HERO_VISION_RADIUS,
  INTERN_VISION_BONUS_PER_STACK,
  TURRET_VISION_RADIUS,
  createFowGrid,
  decodeFowMask,
  encodeFowMask,
  fowCellToWorld,
  getFowStateAtWorld,
  worldToFowCell,
} from '../../../shared/fow.js';
import {
  TILE_WORLD_SIZE,
  type CardinalDir,
  type GroundTelegraphState,
  type LootState,
  type ObstacleData,
  type PlayerState,
  type ResourceNodeState,
  type ShrineHazardState,
  type SpineGateState,
  type SpawnerState,
  type TeamId,
  type TileData,
  type TileFeatureState,
  type WorldSnapshot,
} from '../../../shared/protocol.js';
import {
  FogOfWarSystem,
  computeHeroVisionRadius,
  isTallLosObstacle,
} from '../game/FogOfWarSystem.js';
import {
  REGINALD_BOT_RESERVE_ACT1,
  REGINALD_BOT_RESERVE_ACT2_3,
  decideBotAction,
  findUnexploredFrontierTarget,
  getBotShopGoldReserve,
  getBotUpgradeGoldReserve,
  type BotStrategyContext,
} from '../game/botStrategy.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

function makeGates(drawbridgeLowered = true): SpineGateState {
  return {
    drawbridgeLowered,
    drawbridgeDropProgress: drawbridgeLowered ? 1 : 0,
    bossTransitionUnlocked: false,
    zeppelinUnlocked: false,
    btBossDamageByTeam: { crimson: 0, cobalt: 0 },
    btBossAdvantageTeam: null,
  };
}

function makeTile(
  gx: number,
  gz: number,
  exits: CardinalDir[] = ['N', 'E', 'S', 'W'],
  extra: Partial<TileData> = {}
): TileData {
  return {
    id: `tile_${gx}_${gz}`,
    cardId: 'test_card',
    cardNumber: 1,
    gridX: gx,
    gridZ: gz,
    biome: 'whispering_forest',
    name: `Tile ${gx},${gz}`,
    tier: 'frontier',
    midGameDynamic: 'none',
    midGameLabel: '',
    lateGameDynamic: 'none',
    lateGameLabel: '',
    strategicTag: '',
    lore: '',
    sightlines: '',
    mobDensity: 'Low',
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
    chestActive: false,
    chestLocked: false,
    chestGuardsRemaining: 0,
    chestChannelProgress: 0,
    chestChannelPlayerId: null,
    discoveredBy: null,
    placedAt: 0,
    owner: 'neutral',
    bannerHp: 0,
    bannerMaxHp: 0,
    turretCooldown: 0,
    bannerX: 0,
    bannerZ: 0,
    collapseState: 'safe',
    ...extra,
  } as TileData;
}

function makePlayer(
  id: string,
  team: TeamId,
  x: number,
  z: number,
  extra: Partial<PlayerState> = {}
): PlayerState {
  return {
    id,
    name: id,
    heroClass: 'garrik',
    ready: true,
    connected: true,
    isBot: false,
    slotIndex: team === 'crimson' ? 0 : 2,
    team,
    kills: 2,
    deaths: 1,
    hasBounty: false,
    hasBoardingPass: false,
    x,
    z,
    vx: 0,
    vz: 0,
    aimAngle: 0,
    animState: 'idle',
    isPlacingTile: false,
    concealed: false,
    hp: 400,
    maxHp: 400,
    armorStacks: 0,
    level: 4,
    xp: 0,
    xpToNext: 100,
    gold: 320,
    bankedScore: 0,
    moveSpeed: 7,
    attackDamage: 40,
    respawnTimer: 0,
    cooldowns: { lmb: 0, q: 0, w: 0, e: 0, r: 0 },
    activeBuffs: { speed: 0, damage: 0, shield: 0, chilled: 0, burning: 0 },
    skillNodes: ['garrik_1a'],
    skillPoints: 1,
    upgrades: { damageTier: 0, maxHpTier: 0, speedTier: 0 },
    cards: [
      {
        id: 'c1',
        kind: 'ambush',
        name: 'Ambush',
        subtitle: 'Trap',
        description: 'Secret card',
        accentColor: '#ff0000',
      },
    ],
    pendingDraft: {
      id: 'draft_1',
      playerId: id,
      options: [],
      selectedIndex: 0,
      rotation: 0,
      source: 'chest',
    },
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
    ...extra,
  } as PlayerState;
}

function makeRawSnapshot(
  players: PlayerState[],
  tiles: Map<string, TileData>,
  gates: SpineGateState,
  overrides: Partial<WorldSnapshot> = {}
): WorldSnapshot {
  const tileList = Array.from(tiles.values());
  return {
    roomCode: 'TEST',
    phase: 'playing',
    countdownSeconds: 0,
    matchElapsedSeconds: 120,
    maxMapTiles: 17,
    lockedDeckId: 'emerald_weald',
    lockedDeckName: 'Whispering Weald',
    activeBossId: 'grommak',
    deckRemainingCount: 10,
    deckTotalCount: 18,
    deckVote: {
      active: false,
      secondsRemaining: 0,
      votesByPlayer: {},
      lockedPlayerIds: [],
      lockedDeckId: 'emerald_weald',
      deckSeed: 1,
    },
    openingDraft: {
      active: false,
      secondsRemaining: 0,
      totalPicks: 4,
      completedPicks: 4,
      currentTurnIndex: 0,
      currentPickerId: null,
      currentPickerName: '',
      awaitingAiFifth: false,
      aiRevealSeconds: 0,
      hand: [],
      selectedHandIndex: 0,
      rotation: 0,
      aiDecision: null,
      placedOrder: [],
    },
    players,
    tilesRevision: 1,
    tiles: tileList,
    tileLive: tileList.map((t) => ({
      id: t.id,
      bannerHp: t.bannerHp,
      turretCooldown: t.turretCooldown,
      turretTargetId: t.turretTargetId,
      turretTargetKind: t.turretTargetKind,
      turretYaw: t.turretYaw,
      turretHeat: t.turretHeat,
      turretShotSeq: t.turretShotSeq,
      chestChannelProgress: t.chestChannelProgress,
      chestChannelPlayerId: t.chestChannelPlayerId,
    })),
    tileFeatureLive: [],
    openExits: [],
    tileEnvyIntel: [],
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
    miniboss: {
      spawned: true,
      defeated: false,
      bossId: 'boss_1',
      worldBossId: 'grommak',
      name: 'Grommak',
      title: 'Briar Colossus',
      hp: 4000,
      maxHp: 5000,
      x: 0,
      z: 0,
    },
    zeppelin: {
      arrived: false,
      tileGridX: 0,
      tileGridZ: 0,
      worldX: 0,
      worldZ: 0,
      countdownSeconds: 0,
      corruptedRingRadius: 200,
      extractedPlayerIds: [],
    },
    matchState: {
      phase: 'ACT2_TURF_WAR',
      elapsedSec: 120,
      tileCap: 17,
      fastMatch: false,
      winnerTeam: null,
      winReason: null,
      activeBossId: 'grommak',
      teams: {
        crimson: { id: 'crimson', name: 'Crimson', color: '#D93829', score: 0, tilesOwned: 1, kills: 0, goldEarned: 0 },
        cobalt: { id: 'cobalt', name: 'Cobalt', color: '#2B7CE9', score: 0, tilesOwned: 1, kills: 0, goldEarned: 0 },
      },
      spineGates: gates,
      activeObjective: null,
      nextObjectiveSec: 60,
      nextPatrolSec: 30,
      miniboss: {
        spawned: true,
        defeated: false,
        bossId: 'boss_1',
        worldBossId: 'grommak',
        name: 'Grommak',
        title: 'Briar Colossus',
        hp: 4000,
        maxHp: 5000,
        x: 0,
        z: 0,
      },
      boardingPass: { carrierId: null, pos: { x: 2, z: 2, y: 0 } },
      zeppelin: { active: false, channelingHeroId: null, channelingTeam: null, progress: 0, duration: 10 },
    },
    banner: null,
    superlatives: [],
    ...overrides,
  };
}

// ----------------------------------------------------------------------------
// 1. encodeFowMask / decodeFowMask roundtrip & grid geometry
// ----------------------------------------------------------------------------
{
  assert.equal(FOW_GRID_SIZE, 112);
  assert.equal(FOW_CELL_SIZE, 4);
  assert.equal(FOW_WORLD_HALF, 224);
  assert.equal(FOW_TOTAL_CELLS, 12544);

  const grid = createFowGrid(0);
  grid[0] = 2;
  grid[1] = 1;
  grid[2] = 1;
  grid[3] = 2;
  grid[5000] = 2;
  grid[5001] = 2;
  grid[FOW_TOTAL_CELLS - 1] = 1;

  const encoded = encodeFowMask(grid);
  const out = new Uint8Array(FOW_TOTAL_CELLS);
  const decoded = decodeFowMask(encoded, out);
  assert.equal(decoded, out, 'decodeFowMask reuses caller buffer with zero allocation');
  for (let i = 0; i < FOW_TOTAL_CELLS; i++) {
    assert.equal(decoded[i], grid[i], `cell ${i} roundtrips cleanly`);
  }

  const c0 = worldToFowCell(0, 0);
  const w0 = fowCellToWorld(c0.cx, c0.cz);
  assert.ok(Math.abs(w0.x - 2) <= FOW_CELL_SIZE && Math.abs(w0.z - 2) <= FOW_CELL_SIZE);
  console.log('PASS 1: encodeFowMask / decodeFowMask roundtrip & grid coords');
}

// ----------------------------------------------------------------------------
// 2. LoS occlusion across pillars, closed borders, 19u doorways & Act 1 drawbridge
// ----------------------------------------------------------------------------
{
  const fow = new FogOfWarSystem();
  const tiles = new Map<string, TileData>();
  // (-1,0) connects East to (0,0) drawbridge; (0,0) connects East to (1,0)
  const tLeft = makeTile(-1, 0, ['E'], {
    obstacles: [
      // Tall pillar at (-64 + 14, 0) = (-50, 0)
      { id: 'pil_1', x: 14, z: 0, radius: 2.2, kind: 'pillar', scale: 1 },
      // Low brazier at (-64 - 10, 0) = (-74, 0) -> should NOT block LoS
      { id: 'brz_1', x: -10, z: 0, radius: 1.5, kind: 'brazier', scale: 1 },
    ],
  });
  const tDrawbridge = makeTile(0, 0, ['N', 'E', 'S', 'W'], {
    biome: 'drawbridge',
    spineRole: 'drawbridge',
  });
  const tRight = makeTile(1, 0, ['W']);
  tiles.set('-1,0', tLeft);
  tiles.set('0,0', tDrawbridge);
  tiles.set('1,0', tRight);

  // 2a. Raised drawbridge blocks vision across (0,0) in Act 1
  const raisedGates = makeGates(false);
  fow.rebuildLosBlockedGrid(tiles, raisedGates);
  const crimsonAtDoor = makePlayer('c1', 'crimson', -38, 0);
  fow.updateTeamVision('crimson', { players: [crimsonAtDoor], tiles, spineGates: raisedGates });
  assert.equal(
    fow.isPointVisible('crimson', -26, 0),
    false,
    'raised Act 1 drawbridge blocks vision into (0,0)'
  );
  assert.equal(
    fow.isPointVisible('crimson', -42, 0),
    true,
    'hero sees their own tile side of the raised drawbridge'
  );

  // 2b. Lowered drawbridge opens the 19u doorway, while closed wall outside ±9.5 stays blocked
  fow.reset();
  const loweredGates = makeGates(true);
  fow.rebuildLosBlockedGrid(tiles, loweredGates);
  // Hero near doorway at (-42, 0) looks through 19u doorway into (0,0),
  // while hero at (-42, 20) faces the closed border (|z|=20 > 9.5)
  const cDoor = makePlayer('c1', 'crimson', -42, 0);
  fow.updateTeamVision('crimson', { players: [cDoor], tiles, spineGates: loweredGates });
  assert.equal(
    fow.isPointVisible('crimson', -26, 0),
    true,
    'lowered drawbridge reveals through the 19u doorway'
  );
  assert.equal(
    fow.isPointVisible('crimson', -26, 20),
    false,
    'closed border wall outside 19u doorway blocks LoS into neighbor tile'
  );

  // 2c. Tall pillar blocks LoS behind it; low brazier does NOT block LoS
  fow.reset();
  fow.rebuildLosBlockedGrid(tiles, loweredGates);
  const cCenter = makePlayer('c1', 'crimson', -64, 0);
  fow.updateTeamVision('crimson', { players: [cCenter], tiles, spineGates: loweredGates });
  // Behind pillar at (-50, 0) -> (-42, 0) is occluded!
  assert.equal(
    fow.isPointVisible('crimson', -42, 0),
    false,
    'tall pillar occludes cells directly behind it'
  );
  // Behind low brazier at (-74, 0) -> (-82, 0) stays visible!
  assert.equal(
    fow.isPointVisible('crimson', -82, 0),
    true,
    'low brazier does NOT occlude LoS behind it'
  );

  // 2d. Toppled statue (fallen_statue) blocks LoS, standing statue does not; dynamicObstacles block LoS
  assert.equal(isTallLosObstacle({ kind: 'statue', radius: 1.65, scale: 1 }), false);
  assert.equal(isTallLosObstacle({ kind: 'fallen_statue', radius: 1.25, scale: 1 }), true);
  assert.equal(isTallLosObstacle({ kind: 'centrepiece', radius: 2.2, scale: 1 }), true);
  assert.equal(isTallLosObstacle({ kind: 'centrepiece', radius: 1.2, scale: 1 }), false);
  assert.equal(isTallLosObstacle({ kind: 'deadfall_log', radius: 1.6, scale: 1 }), false);
  assert.equal(isTallLosObstacle({ kind: 'market_stall', radius: 2.3, scale: 1 }), false);

  fow.reset();
  fow.rebuildLosBlockedGrid(tiles, loweredGates, [
    { x: -52, z: 0, radius: 2.0, kind: 'fallen_statue' },
  ]);
  fow.updateTeamVision('crimson', {
    players: [cCenter],
    tiles,
    spineGates: loweredGates,
    dynamicObstacles: [{ x: -52, z: 0, radius: 2.0, kind: 'fallen_statue' }],
  });
  assert.equal(
    fow.isPointVisible('crimson', -42, 0),
    false,
    'dynamic fallen_statue wall blocks LoS behind it'
  );
  console.log('PASS 2: LoS occlusion across walls, 19u doorways, pillars, toppled statues & Act 1 drawbridge');
}

// ----------------------------------------------------------------------------
// 3. Vision sources: Hero modifiers (Interns, Collapse; zero cosmetic keepsake bonus), Fountain, Turret, Ace, Beacon, Takeover, TempReveals
// ----------------------------------------------------------------------------
{
  const cSafe = makePlayer('b1', 'crimson', 0, 0, {
    heroClass: 'barnaby',
    internStacks: 3,
    auditStrikeTimer: 0,
    relicId: 'wayfarer_lantern',
  });
  const cSafeNone = makePlayer('b1_none', 'crimson', 0, 0, {
    heroClass: 'barnaby',
    internStacks: 3,
    auditStrikeTimer: 0,
    relicId: 'none',
  });
  assert.equal(
    computeHeroVisionRadius(cSafe, { collapseState: 'safe' }),
    HERO_VISION_RADIUS + 3 * INTERN_VISION_BONUS_PER_STACK,
    'wayfarer_lantern keepsake must grant zero vision bonus'
  );
  assert.equal(
    computeHeroVisionRadius(cSafe, { collapseState: 'safe' }),
    computeHeroVisionRadius(cSafeNone, { collapseState: 'safe' }),
    'cosmetic keepsake player and fresh player have identical vision radius'
  );
  const cStrike = makePlayer('b2', 'crimson', 0, 0, {
    heroClass: 'barnaby',
    internStacks: 4,
    auditStrikeTimer: 2.0,
  });
  assert.equal(
    computeHeroVisionRadius(cStrike, { collapseState: 'safe' }),
    HERO_VISION_RADIUS,
    'Barnaby audit strike suppresses intern vision bonus'
  );
  assert.equal(
    computeHeroVisionRadius(cStrike, { collapseState: 'warning' }),
    HERO_VISION_RADIUS * COLLAPSE_VISION_MULT,
    'Warning/collapsed tile scales hero vision by COLLAPSE_VISION_MULT (0.6)'
  );

  const fow = new FogOfWarSystem();
  const tiles = new Map<string, TileData>([
    ['-2,-2', makeTile(-2, -2, ['E', 'S'], { biome: 'fountain', spineRole: 'red_fountain' })],
    ['-1,-2', makeTile(-1, -2, ['W', 'E', 'S'])],
    ['0,0', makeTile(0, 0, ['N', 'E', 'S', 'W'], { biome: 'drawbridge', spineRole: 'drawbridge' })],
    [
      '1,-1',
      makeTile(1, -1, ['N', 'E', 'S', 'W'], {
        owner: 'crimson',
        bannerHp: 400,
        bannerMaxHp: 400,
        pokerRole: 'ace_landmark',
        lateGameDynamic: 'abyssal_wardstone',
      }),
    ],
    ['-1,1', makeTile(-1, 1, ['N', 'E', 'S', 'W'])],
  ]);
  const gates = makeGates(true);
  fow.rebuildLosBlockedGrid(tiles, gates);

  const beaconFeature: TileFeatureState = {
    id: 'feat_beacon_1',
    tileId: 'tile_-1_1',
    kind: 'signal_beacon',
    x: -64,
    z: 64,
    radius: 4.5,
    hp: 100,
    maxHp: 100,
    phase: 'active',
    timer: 6,
    fxX: -64,
    fxZ: 64,
    angle: 0,
    obstacleId: null,
  };
  const takeoverTg: GroundTelegraphState = {
    id: 'tg_takeover',
    ownerId: 'c1',
    kind: 'hostile_takeover',
    x: -64,
    z: -128,
    radius: 6,
    ttl: 2,
    maxTtl: 2,
    color: '#fbbf24',
  };
  const c1 = makePlayer('c1', 'crimson', -128, -128);
  fow.triggerBossArenaWarningReveal(0, 0, 15, 18);
  fow.recordCombatReveal('crimson', -64, 64 + BEACON_VISION_RADIUS + 2, COMBAT_REVEAL_RADIUS, COMBAT_REVEAL_SEC);

  fow.updateTeamVision('crimson', {
    players: [c1],
    tiles,
    spineGates: gates,
    tileFeatures: [beaconFeature],
    featureOwnerTeamById: new Map([['feat_beacon_1', 'crimson']]),
    telegraphs: [takeoverTg],
  });

  // Fountain at (-128, -128) has 32u vision
  assert.equal(fow.isPointVisible('crimson', -128 + FOUNTAIN_VISION_RADIUS - 3, -128), true);
  // Ace landmark at (64, -64) has 24u vision
  assert.equal(fow.isPointVisible('crimson', 64 + ACE_VISION_RADIUS - 3, -64), true);
  assert.equal(fow.isPointVisible('crimson', 64 + TURRET_VISION_RADIUS - 2, -64), true);
  // Signal beacon at (-64, 64) has 14u vision
  assert.equal(fow.isPointVisible('crimson', -64 + BEACON_VISION_RADIUS - 2, 64), true);
  // Hostile takeover telegraph at (-64, -128) grants 12u vision; test at (-64, -64) away from fountain
  const takeoverRemote: GroundTelegraphState = {
    id: 'tg_takeover_2',
    ownerId: 'c1',
    kind: 'hostile_takeover',
    x: -64,
    z: 64,
    radius: 6,
    ttl: 2,
    maxTtl: 2,
    color: '#fbbf24',
  };
  fow.updateTeamVision('crimson', {
    players: [c1],
    tiles,
    spineGates: gates,
    telegraphs: [takeoverRemote],
  });
  assert.equal(fow.isPointVisible('crimson', -64 + 10, 64), true, 'hostile_takeover grants 12u vision');
  // Boss arena warning tempReveal at (0,0) has 18u vision
  assert.equal(fow.isPointVisible('crimson', 16, 0), true);
  // Combat reveal at (-64, 64 + 16) grants 6u vision for 2.5s
  assert.equal(fow.isPointVisible('crimson', -64, 64 + BEACON_VISION_RADIUS + 4), true);
  // Temp reveal expires after dt > duration
  fow.stepTempReveals(20);
  fow.updateTeamVision('crimson', {
    players: [c1],
    tiles,
    spineGates: gates,
  });
  assert.equal(fow.isPointVisible('crimson', 16, 0), false, 'Boss Arena Warning tempReveal expires cleanly');
  assert.equal(fow.getCellStateAtWorld('crimson', 16, 0), 1, 'Expired tempReveal leaves EXPLORED_SHROUD (1)');
  console.log('PASS 3: All vision sources, Hero modifiers & timed tempReveals verified');
}

// ----------------------------------------------------------------------------
// 4. Glowcap Brush asymmetry & ExploredTileMemory freeze in shroud
// ----------------------------------------------------------------------------
{
  const fow = new FogOfWarSystem();
  const tiles = new Map<string, TileData>([
    ['-1,0', makeTile(-1, 0, ['E'])],
    ['0,0', makeTile(0, 0, ['W', 'E'])],
    ['1,0', makeTile(1, 0, ['W'])],
  ]);
  const gates = makeGates(true);
  fow.rebuildLosBlockedGrid(tiles, gates);

  const crimsonHero = makePlayer('c1', 'crimson', -14, 0); // 14u away from (0,0)
  const cobaltBrushHero = makePlayer('b1', 'cobalt', 0, 0, { concealed: true });

  // Spawner & resource on (-1,0) observed while Crimson is at (-64, 0)
  const spawner1: SpawnerState = {
    id: 'sp_1',
    tileId: 'tile_-1_0',
    kind: 'goblin_camp',
    name: 'Camp',
    x: -64,
    z: 8,
    hp: 300,
    maxHp: 300,
  };
  const resource1: ResourceNodeState = {
    id: 'res_1',
    tileId: 'tile_-1_0',
    kind: 'mithril_ore',
    name: 'Mithril',
    x: -64,
    z: -8,
    value: 50,
    collected: false,
  };
  const shrine1: ShrineHazardState = {
    id: 'shr_1',
    tileId: 'tile_-1_0',
    kind: 'healing_shrine',
    name: 'Shrine',
    description: 'Heals',
    x: -56,
    z: 0,
    radius: 3,
    isHazard: false,
    cooldown: 0,
  };

  // Tick 1: Crimson stands on (-1,0) so (-1,0) is in active vision
  crimsonHero.x = -64;
  fow.updateTeamVision('crimson', {
    players: [crimsonHero, cobaltBrushHero],
    tiles,
    spineGates: gates,
    spawners: [spawner1],
    resources: [resource1],
    shrines: [shrine1],
    nowSec: 50,
  });

  // Tick 2: Crimson walks to (1,0) at (64, 0); (-1,0) leaves active vision into EXPLORED_SHROUD.
  // Meanwhile Cobalt kills spawner1, collects resource1, puts shrine1 on cooldown, and captures (-1,0)!
  crimsonHero.x = 64;
  fow.updateTeamVision('crimson', {
    players: [crimsonHero, cobaltBrushHero],
    tiles,
    spineGates: gates,
    spawners: [], // destroyed while Crimson isn't looking!
    resources: [{ ...resource1, collected: true }],
    shrines: [{ ...shrine1, cooldown: 30 }],
    nowSec: 80,
  });
  tiles.get('-1,0')!.owner = 'cobalt';
  tiles.get('-1,0')!.bannerHp = 500;

  const rawSnap = makeRawSnapshot([crimsonHero, cobaltBrushHero], tiles, gates, {
    spawners: [],
    resources: [{ ...resource1, collected: true }],
    shrines: [{ ...shrine1, cooldown: 30 }],
    enemies: [
      {
        id: 'en_hidden',
        kind: 'goblin',
        role: 'melee',
        name: 'Goblin',
        x: -64,
        z: 0,
        aimAngle: 0,
        hp: 100,
        maxHp: 100,
        scale: 1,
        state: 'idle',
      },
      {
        id: 'en_visible',
        kind: 'goblin',
        role: 'melee',
        name: 'Goblin',
        x: 68,
        z: 0,
        aimAngle: 0,
        hp: 100,
        maxHp: 100,
        scale: 1,
        state: 'idle',
      },
    ],
  });

  const filteredCrimson = fow.filterSnapshotForTeam('crimson', rawSnap, [crimsonHero, cobaltBrushHero], {
    deadEnemyIds: ['dead_1'],
  });

  // Frozen ExploredTileMemory assertions!
  const memTile = filteredCrimson.tiles.find((t) => t.id === 'tile_-1_0')!;
  assert.equal(memTile.owner, 'neutral', 'Shroud tile keeps frozen owner=neutral while out of sight');
  assert.equal(filteredCrimson.spawners.length, 1, 'Destroyed spawner stays frozen in ExploredTileMemory until observed');
  assert.equal(filteredCrimson.spawners[0].hp, 300);
  assert.equal(filteredCrimson.resources[0].collected, false, 'Collected resource stays frozen as uncollected in shroud');
  assert.equal(filteredCrimson.shrines[0].cooldown, 0, 'Shrine cooldown stays frozen at 0 in shroud');

  // Enemy filtering
  assert.deepEqual(filteredCrimson.enemies.map((e) => e.id), ['en_visible'], 'Unseen enemies omitted');
  assert.equal(filteredCrimson.miniboss.hp, 4000, 'Global miniboss status stays on snapshot');
  assert.deepEqual(filteredCrimson.matchState.boardingPass.pos, { x: 2, z: 2, y: 0 }, 'Global boardingPass stays on matchState');

  // Glowcap Brush asymmetry: Crimson at (-12, 0) has (0,0) in active 22u vision,
  // yet concealed Cobalt hero at (0,0) stays hidden because dist=12 > 4.0u
  crimsonHero.x = -12;
  fow.updateTeamVision('crimson', {
    players: [crimsonHero, cobaltBrushHero],
    tiles,
    spineGates: gates,
  });
  assert.equal(fow.isPointVisible('crimson', 0, 0), true);
  assert.equal(
    fow.isEntityVisibleToTeam('crimson', cobaltBrushHero.x, cobaltBrushHero.z, true, 0),
    false,
    'Concealed hero in Glowcap Brush stays hidden at 12u despite active tile vision'
  );
  // Stepping within 4.0u reveals concealed hero
  crimsonHero.x = -3.5;
  fow.updateTeamVision('crimson', {
    players: [crimsonHero, cobaltBrushHero],
    tiles,
    spineGates: gates,
  });
  assert.equal(
    fow.isEntityVisibleToTeam('crimson', cobaltBrushHero.x, cobaltBrushHero.z, true, 0),
    true,
    'Allied hero within 4.0u reveals concealed rival in Glowcap Brush'
  );
  // Visible rival hero has sensitive fields stripped
  const snapVisibleRival = fow.filterSnapshotForTeam('crimson', makeRawSnapshot([crimsonHero, cobaltBrushHero], tiles, gates), [crimsonHero, cobaltBrushHero]);
  const seenRival = snapVisibleRival.players.find((p) => p.id === 'b1')!;
  assert.ok(seenRival, 'Visible rival included once within 4.0u');
  assert.equal(seenRival.gold, 0, 'Visible rival gold stripped');
  assert.equal(seenRival.cards.length, 0, 'Visible rival cards stripped');
  assert.equal(seenRival.pendingDraft, null, 'Visible rival pendingDraft stripped');
  assert.equal(seenRival.skillNodes.length, 0, 'Visible rival skillNodes stripped');

  // TeamRosterStub zero-leak verification
  assert.ok(snapVisibleRival.teamRoster && snapVisibleRival.teamRoster.length === 2);
  const stub = snapVisibleRival.teamRoster.find((r) => r.id === 'b1')!;
  assert.equal('x' in stub, false, 'TeamRosterStub has no x');
  assert.equal('z' in stub, false, 'TeamRosterStub has no z');
  assert.equal('hp' in stub, false, 'TeamRosterStub has no hp');
  assert.equal('aimAngle' in stub, false, 'TeamRosterStub has no aimAngle');
  assert.equal('gold' in stub, false, 'TeamRosterStub has no gold');
  assert.equal('cards' in stub, false, 'TeamRosterStub has no cards');
  assert.ok(typeof snapVisibleRival.fowMask === 'string' && snapVisibleRival.fowMask.length > 0);
  assert.ok((snapVisibleRival.fowRevision ?? 0) >= 1);
  assert.deepEqual(
    decodeFowMask(snapVisibleRival.fowMask!).length,
    FOW_TOTAL_CELLS
  );
  console.log('PASS 4: Glowcap brush asymmetry, ExploredTileMemory freeze & TeamRosterStub zero-leak');
}

// ----------------------------------------------------------------------------
// 5. filterSnapshotForTeam omits unseen projectiles, telegraphs, loot, sound/floating events, tileLive
// ----------------------------------------------------------------------------
{
  const fow = new FogOfWarSystem();
  const tiles = new Map<string, TileData>([
    ['-2,-2', makeTile(-2, -2, ['E'], { biome: 'fountain', spineRole: 'red_fountain' })],
    ['2,2', makeTile(2, 2, ['W'], {
      biome: 'fountain',
      spineRole: 'blue_fountain',
      owner: 'cobalt',
      bannerHp: 450,
      bannerMaxHp: 500,
      turretTargetId: 'en_99',
      turretYaw: 1.23,
      turretShotSeq: 9,
      chestChannelProgress: 0.75,
    })],
  ]);
  const gates = makeGates(true);
  fow.rebuildLosBlockedGrid(tiles, gates);

  const c1 = makePlayer('c1', 'crimson', -128, -128);
  const b1 = makePlayer('b1', 'cobalt', 128, 128);
  fow.updateTeamVision('crimson', { players: [c1, b1], tiles, spineGates: gates });

  const raw = makeRawSnapshot([c1, b1], tiles, gates, {
    projectiles: [
      { id: 'p_ally', ownerId: 'c1', kind: 'arrow', x: 120, z: 120, vx: 1, vz: 0, aimAngle: 0, radius: 0.5, ttl: 1, maxTtl: 1, color: '#fff' },
      { id: 'p_enemy_far', ownerId: 'b1', kind: 'fireball', x: 120, z: 120, vx: -1, vz: 0, aimAngle: 0, radius: 0.5, ttl: 1, maxTtl: 1, color: '#f00' },
    ],
    telegraphs: [
      { id: 'tg_trap', ownerId: 'b1', kind: 'briar_snare', x: -120, z: -120, radius: 3, ttl: 5, maxTtl: 5, color: '#0f0', concealedFromTeam: 'crimson' },
      { id: 'tg_far', ownerId: 'b1', kind: 'meteor', x: 128, z: 128, radius: 4, ttl: 1, maxTtl: 1, color: '#f00' },
    ],
    loot: [
      { id: 'l_near', kind: 'gold_pile', x: -126, z: -128, value: 25 },
      { id: 'l_far', kind: 'tile_scroll', x: 128, z: 128, value: 1 },
    ],
    floatingEvents: [
      { id: 'f_far', x: 128, z: 128, text: '999', color: '#fff', kind: 'enemy_hit' },
    ],
    soundEvents: [
      { id: 's_far', kind: 'hit_enemy', x: 128, z: 128 },
      { id: 's_horn', kind: 'boss_spawn', x: 0, z: 0 },
    ],
  });

  const filtered = fow.filterSnapshotForTeam('crimson', raw, [c1, b1]);
  assert.deepEqual(filtered.projectiles.map((p) => p.id), ['p_ally']);
  assert.deepEqual(filtered.telegraphs, []);
  assert.deepEqual(filtered.loot.map((l) => l.id), ['l_near']);
  assert.deepEqual(filtered.floatingEvents, []);
  assert.deepEqual(filtered.soundEvents.map((s) => s.id), ['s_horn']);
  assert.equal(
    filtered.tileLive?.find((tl) => tl.id === 'tile_2_2'),
    undefined,
    'Unexplored rival fountain tileLive is omitted'
  );

  // Explored shroud tileLive masks live turret/chest fields and keeps frozen bannerHp
  const shroudTiles = new Map<string, TileData>([
    ['-2,-2', makeTile(-2, -2, ['E'], { biome: 'fountain', spineRole: 'red_fountain' })],
    ['-1,-2', makeTile(-1, -2, ['W', 'E'], { owner: 'neutral', bannerHp: 0, bannerMaxHp: 400 })],
    ['0,-2', makeTile(0, -2, ['W'])],
  ]);
  const fowShroud = new FogOfWarSystem();
  fowShroud.rebuildLosBlockedGrid(shroudTiles, gates);
  const cScout = makePlayer('c1', 'crimson', -64, -128);
  fowShroud.updateTeamVision('crimson', { players: [cScout], tiles: shroudTiles, spineGates: gates });
  // Move scout back to (-128, -128) so (-1,-2) is now EXPLORED_SHROUD (out of 32u fountain vision at 64u dist)
  cScout.x = -128;
  fowShroud.updateTeamVision('crimson', { players: [cScout], tiles: shroudTiles, spineGates: gates });
  const tMid = shroudTiles.get('-1,-2')!;
  tMid.owner = 'cobalt';
  tMid.bannerHp = 350;
  tMid.turretTargetId = 'c1';
  tMid.turretYaw = 0.75;
  tMid.turretShotSeq = 4;
  tMid.chestChannelProgress = 0.8;

  const shroudSnap = fowShroud.filterSnapshotForTeam(
    'crimson',
    makeRawSnapshot([cScout], shroudTiles, gates),
    [cScout]
  );
  const shroudLive = shroudSnap.tileLive?.find((tl) => tl.id === 'tile_-1_-2');
  assert.ok(shroudLive, 'Explored shroud tile has tileLive entry');
  assert.equal(shroudLive?.bannerHp, 0, 'Explored shroud bannerHp stays frozen from ExploredTileMemory');
  assert.equal(shroudLive?.turretTargetId, null, 'Explored shroud omits live turretTargetId');
  assert.equal(shroudLive?.turretYaw, undefined, 'Explored shroud omits live turretYaw');
  assert.equal(shroudLive?.turretShotSeq, undefined, 'Explored shroud omits live turretShotSeq');
  assert.equal(shroudLive?.chestChannelProgress, 0, 'Explored shroud masks live chestChannelProgress');

  // filterTilesForTeam excludes unexplored neighbor unless includeAdjacentOpenExitNeighbors is true
  const withoutAdj = fowShroud.filterTilesForTeam('crimson', shroudTiles, [], gates);
  assert.equal(withoutAdj.tiles.some((t) => t.id === 'tile_0_-2'), false);
  const withAdj = fowShroud.filterTilesForTeam('crimson', shroudTiles, [], gates, {
    includeAdjacentOpenExitNeighbors: true,
  });
  assert.equal(withAdj.tiles.some((t) => t.id === 'tile_0_-2'), true);
  console.log('PASS 5: Snapshot filtering & shroud tileLive masking verified');
}

// ----------------------------------------------------------------------------
// 6. filterBotContextForTeam + Bot frontier exploration + Reginald 500g/1000g reserve
// ----------------------------------------------------------------------------
{
  const fow = new FogOfWarSystem();
  const tiles = new Map<string, TileData>([
    ['-2,-2', makeTile(-2, -2, ['E'], { biome: 'fountain', spineRole: 'red_fountain' })],
    ['-1,-2', makeTile(-1, -2, ['W', 'E', 'S'])],
    ['0,-2', makeTile(0, -2, ['W'])], // placed but UNEXPLORED initially
    ['2,2', makeTile(2, 2, ['W'], { biome: 'fountain', spineRole: 'blue_fountain', owner: 'cobalt' })],
  ]);
  const gates = makeGates(true);
  fow.rebuildLosBlockedGrid(tiles, gates);

  const bot = makePlayer('bot_c', 'crimson', -64, -128, { isBot: true }); // on (-1,-2)
  const hiddenRival = makePlayer('b1', 'cobalt', 128, 128);
  fow.updateTeamVision('crimson', { players: [bot, hiddenRival], tiles, spineGates: gates });

  const rawBotCtx: BotStrategyContext = {
    self: bot,
    players: [bot, hiddenRival],
    tiles,
    enemies: [
      { id: 'far_mob', x: 128, z: 128, hp: 100 },
    ],
    spawners: [
      { id: 'far_sp', tileId: 'tile_2_2', x: 128, z: 128, hp: 300 },
    ],
    activeObjective: null,
    boardingPass: { carrierId: null, pos: null },
    zeppelin: { active: false, channelingHeroId: null, channelingTeam: null, progress: 0, duration: 10 },
    isAct3: false,
    drawbridgeLowered: true,
    miniboss: {
      spawned: false,
      defeated: false,
      bossId: null,
      worldBossId: 'grommak',
      name: 'Grommak',
      title: 'Boss',
      hp: 0,
      maxHp: 0,
      x: 0,
      z: 0,
    },
    loot: [{ kind: 'tile_scroll', x: 128, z: 128 }],
    tileSize: TILE_WORLD_SIZE,
  };

  const filteredCtx = fow.filterBotContextForTeam('crimson', rawBotCtx);
  assert.equal(Array.from(filteredCtx.enemies).length, 0, 'Bot cannot see enemy in unexplored fog');
  assert.equal(Array.from(filteredCtx.spawners).length, 0, 'Bot cannot see spawner on unexplored tile');
  assert.equal(Array.from(filteredCtx.loot ?? []).length, 0, 'Bot cannot see loot in unexplored fog');
  assert.equal(Array.from(filteredCtx.players).length, 1, 'Bot cannot see rival hero in fog');
  assert.equal(filteredCtx.tiles.has('2,2'), false, 'Bot cannot see unexplored rival tile');

  // Unexplored frontier scouting bias: bot at (-64, -128) on (-1,-2) with open exits E (to 0,-2) and S (to -1,-1)
  // walks toward one of the unexplored frontier coordinates rather than staying at (-64, -128)
  const frontier = findUnexploredFrontierTarget(filteredCtx, TILE_WORLD_SIZE, true);
  assert.ok(frontier !== null, 'Frontier target found when open exits lead into unexplored space');
  const decision = decideBotAction(filteredCtx);
  assert.ok(
    Math.hypot(decision.moveTargetX - bot.x, decision.moveTargetZ - bot.z) > 10,
    'Bot actively scouts toward unexplored frontier instead of standing idle on cleared tile'
  );

  // Reginald 500g (Act 1) / 1000g (Act 2/3) reserve
  const regLv2 = makePlayer('r2', 'crimson', -128, -128, { heroClass: 'reginald', level: 2, gold: 100 });
  assert.equal(getBotUpgradeGoldReserve(regLv2, false), 0, 'Lv 2 Reginald has 0 reserve');

  const regLv3 = makePlayer('r3', 'crimson', -128, -128, { heroClass: 'reginald', level: 3, gold: 520 });
  assert.equal(getBotUpgradeGoldReserve(regLv3, false), REGINALD_BOT_RESERVE_ACT1);
  assert.equal(getBotUpgradeGoldReserve(regLv3, true), REGINALD_BOT_RESERVE_ACT2_3);

  const act1HoldDec = decideBotAction({
    ...rawBotCtx,
    self: regLv3,
    players: [regLv3],
    drawbridgeLowered: false,
    isAct3: false,
  });
  assert.equal(act1HoldDec.wantUpgrade, null, 'Reginald Lv3 with 520g in Act 1 reserves 500g instead of buying 30g/35g upgrade');

  const regAct1Spend = makePlayer('r3s', 'crimson', -128, -128, { heroClass: 'reginald', level: 3, gold: 540 });
  const act1BuyDec = decideBotAction({
    ...rawBotCtx,
    self: regAct1Spend,
    players: [regAct1Spend],
    drawbridgeLowered: false,
    isAct3: false,
  });
  assert.ok(act1BuyDec.wantUpgrade !== null, 'Reginald Lv3 buys upgrade once gold >= cost + 500g reserve');

  const regAct2Hold = makePlayer('r4', 'crimson', -128, -128, { heroClass: 'reginald', level: 5, gold: 900 });
  const act2HoldDec = decideBotAction({
    ...rawBotCtx,
    self: regAct2Hold,
    players: [regAct2Hold],
    drawbridgeLowered: true,
    isAct3: false,
  });
  assert.equal(act2HoldDec.wantUpgrade, null, 'Reginald Lv5 with 900g in Act 2 reserves 1000g');

  // Emergency <35% HP bypasses reserve for maxHp / healing potion
  const regLowHp = makePlayer('r_low', 'crimson', -128, -128, {
    heroClass: 'reginald',
    level: 4,
    hp: 100,
    maxHp: 400, // 25% HP < 35%
    gold: 200,
  });
  assert.equal(getBotUpgradeGoldReserve(regLowHp, true, 'maxHp'), 0, 'Emergency maxHp bypasses reserve below 35% HP');
  assert.equal(getBotShopGoldReserve(regLowHp, true, true), 0, 'Emergency heal potion bypasses reserve below 35% HP');
  assert.equal(getBotShopGoldReserve(regLowHp, true, false), REGINALD_BOT_RESERVE_ACT2_3, 'Non-heal shop item still respects 1000g reserve');

  console.log('PASS 6: filterBotContextForTeam, frontier scouting bias & Reginald 500g/1000g reserve');
}

console.log('ALL WAVE 7A FOG OF WAR SERVER & BOT FAIRNESS TESTS PASSED!');
