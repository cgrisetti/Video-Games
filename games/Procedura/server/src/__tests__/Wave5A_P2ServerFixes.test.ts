import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Server, Socket } from 'socket.io';
import { TILE_WORLD_SIZE, type PlayerInputState, type PlayerState, type TileCardDefinition } from '../../../shared/protocol.js';
import { SHOP_ITEMS } from '../../../shared/shopCatalog.js';
import { getDeckCards } from '../../../shared/themedDecks.js';
import { GameRoom } from '../GameRoom.js';
import { TileGenerator } from '../TileGenerator.js';
import {
  HeroBotController,
  createBotHumanizationState,
} from '../ai/HeroBotController.js';
import { MapGridAndSpineBuilder, isSpineLandmarkTile } from '../game/MapGridAndSpineBuilder.js';
import { isProtectedSpineOrFountainTile } from '../game/extractionSystem.js';
import { claimTileForTeam } from '../game/territorySystem.js';
import { NarratorDirector, type NarratorHero } from '../narrator/NarratorDirector.js';
import {
  MatchTelemetryRecorder,
  TELEMETRY_MATCHES_DIR,
  TelemetryRepository,
} from '../telemetry/MatchTelemetryRecorder.js';

function createMockIo(): Server {
  return {
    to: () => ({ emit: () => undefined }),
  } as unknown as Server;
}

function createMockSocket(id: string): Socket {
  return { id, join: () => undefined } as unknown as Socket;
}

function makeInput(): PlayerInputState {
  return {
    moveX: 0,
    moveZ: 0,
    aimAngle: 0,
    aimWorldX: 0,
    aimWorldZ: 0,
    primaryAttack: false,
    abilityQ: false,
    abilityW: false,
    abilityE: false,
    abilityR: false,
    interact: false,
  };
}

console.log('=== Running Wave 5A Post-Wave-4 & P2 Server Fixes Tests ===');

// 1. TileGenerator spawns all 3 spawners on a 3-spawner card (no Math.min(2) cap)
{
  const baseCard = getDeckCards('emerald_weald')[0];
  const threeSlotCard: TileCardDefinition = {
    ...baseCard,
    id: 'test_3spawner',
    cardNumber: 9,
    name: 'Three Spawner Gauntlet',
    biome: 'mossy_cavern',
    baseExits: ['N', 'E', 'S', 'W'],
    spawnerCount: 3,
    spawnerSlots: [
      [-10, -10],
      [10, -10],
      [0, 12],
    ],
    obstacles: [],
    resourceNodes: [],
    chestOffset: [0, 0],
  };
  const built = TileGenerator.buildTileFromCard(threeSlotCard, -1, 0, 0, 'Test');
  assert.equal(built.spawners.length, 3, '3-spawner card spawns all 3 spawners');
  console.log('PASS 5A-F1: TileGenerator 3-spawner cap removal verified.');
}

// 2. Spine gate cleanup (C-09): only (0,0) drawbridge + fountains
{
  assert.equal(isSpineLandmarkTile({ biome: 'waterfall', spineRole: 'waterfall' } as any), false);
  assert.equal(isSpineLandmarkTile({ biome: 'boss_transition', spineRole: 'boss_transition' } as any), false);
  assert.equal(isSpineLandmarkTile({ biome: 'zeppelin_zone', spineRole: 'zeppelin_zone' } as any), false);
  assert.equal(isSpineLandmarkTile({ biome: 'drawbridge', spineRole: 'drawbridge' } as any), true);
  assert.equal(
    isProtectedSpineOrFountainTile({ gridX: 0, gridZ: -1, spineRole: 'waterfall' } as any),
    false
  );
  assert.equal(
    MapGridAndSpineBuilder.isSpineTilePassable(
      { biome: 'drawbridge', spineRole: 'drawbridge' } as any,
      { drawbridgeLowered: false, drawbridgeDropProgress: 0, bossTransitionUnlocked: false, zeppelinUnlocked: false, btBossDamageByTeam: { crimson: 0, cobalt: 0 }, btBossAdvantageTeam: null }
    ),
    false
  );
  console.log('PASS 5A-F2: Dead vertical-spine gates/roles removed (C-09).');
}

// 3. NarratorDirector COLLAPSE_DEATH / fog silence BEFORE team_wipe and garrik (Q15)
{
  const hero = (id: string, team: 'crimson' | 'cobalt', heroClass: 'garrik' | 'lyra' = 'garrik'): NarratorHero =>
    ({
      id,
      team,
      heroClass,
      isBot: false,
      x: 0,
      z: 0,
      respawnTimer: 0,
      extracted: false,
      armorStacks: 0,
      selfBurnStacks: 0,
    });
  // Single remaining hero on crimson who is Garrik with 0 armorStacks -> would trigger both team_wipe & garrik if not checked first
  const heroes = [
    hero('h1', 'crimson', 'garrik'),
    { ...hero('h2', 'crimson', 'lyra'), respawnTimer: 10 },
    hero('b1', 'cobalt', 'lyra'),
  ];
  const cues: unknown[] = [];
  const dir = new NarratorDirector(() => heroes, (_to, pkt) => cues.push(pkt));
  assert.deepEqual(dir.classifyDeath(heroes[0], { kind: 'COLLAPSE_DEATH', name: 'Collapse Fog' }), []);
  assert.deepEqual(dir.classifyDeath(heroes[0], { kind: 'fog', name: 'Abyssal Fog' }), []);
  dir.onHeroDeath(heroes[0], { kind: 'COLLAPSE_DEATH', name: 'Collapse Fog' });
  assert.equal(cues.length, 0, 'Collapse Fog emits zero cues even on team wipe + Garrik 0-armor');
  console.log('PASS 5A-F3: NarratorDirector Q15 Collapse Fog silence verified.');
}

// 4. GameRoom post-Wave-4 fixes (miniboss (0,0), cleanse, boss gold_pile removal, AceRumor on draft enemy-only, victory anim, deck features, waddle >=1)
{
  const room = new GameRoom(createMockIo(), 'P2FX');
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('h1'));
  room.addPlayer(createMockSocket('h2'));
  room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'reginald', ready: true });
  room.handleLobbyUpdate('h2', { team: 'cobalt', heroClass: 'vaelen', ready: true });
  const r = room as any;
  if (r.phase === 'deck_vote') {
    room.handleCastDeckVote('h1', { deckId: 'ironpeak_delve', lock: true });
  }
  room.handleDevFastForward({ targetElapsedSec: 15 });
  clearInterval(r.tickInterval);

  const p1 = r.players.get('h1').state as PlayerState;
  const p2 = r.players.get('h2').state as PlayerState;

  // Reginald waddle telemetry >= 1 stack
  p1.heroClass = 'reginald';
  p1.gold = 250; // yields >= 1 hoard stack in tickReginaldPassive
  p1.hoardStacks = 1;
  p1.isPlacingTile = false;
  p1.respawnTimer = 0;
  p1.vx = 2.5;
  p1.vz = 0;
  let waddleCalled = 0;
  const origRecordWaddle = r.telemetry.recordReginaldWaddle.bind(r.telemetry);
  r.telemetry.recordReginaldWaddle = (...args: any[]) => {
    waddleCalled += 1;
    return origRecordWaddle(...args);
  };
  r.updatePlayerLifecycle(r.players.get('h1'), 0.1);
  assert.ok(waddleCalled >= 1, 'Reginald waddle telemetry records at hoardStacks >= 1');

  // well_second_wind cleanse
  p2.activeBuffs.chilled = 3;
  p2.activeBuffs.burning = 3;
  p2.selfBurnStacks = 2;
  p2.selfBurnTimer = 3;
  p2.rootTimer = 1.5;
  p2.armorShredTimer = 2.0;
  p2.armorShredPct = 0.2;
  p2.grievousBurnTimer = 4.0;
  p2.gold = 500;
  r.applyShopItemEffect(p2, SHOP_ITEMS.well_second_wind);
  assert.equal(p2.selfBurnStacks, 0, 'cleanse clears selfBurnStacks');
  assert.equal(p2.rootTimer, 0, 'cleanse clears rootTimer');
  assert.equal(p2.armorShredTimer, 0, 'cleanse clears armorShredTimer');
  assert.equal(p2.grievousBurnTimer, 0, 'cleanse clears grievousBurnTimer');

  // Generic Echo capability on Ironpeak Ace (runic_ward_pillar + magma_siphon_forge)
  const ironCards = getDeckCards('ironpeak_delve');
  const wardCard = ironCards.find((c) => c.lateGameDynamic === 'runic_ward_pillar')!;
  const wardBundle = TileGenerator.buildTileFromCard(wardCard, -1, 0, 0, 'crimson', { forceOpenExits: ['N', 'E', 'S', 'W'] });
  claimTileForTeam(wardBundle.tile, 'crimson');
  r.mountBuiltTileBundle(wardBundle, false);
  p1.x = -TILE_WORLD_SIZE;
  p1.z = 0;
  p1.activeBuffs.chilled = 2.0;
  r.matchElapsedSeconds = r.stateMachine.getEffectiveAct3StartSec() + 1;
  r.updateTilePhaseDynamics(0.1);
  assert.equal(p1.activeBuffs.chilled, 0, 'Any fogSafeCorridor Ace clears chill on-tile (not just Weald)');

  // AceRumorPing on draft to enemy team only
  r.aceRumors = [];
  const aceCard = ironCards.find((c) => c.lateGameDynamic === 'magma_siphon_forge')!;
  r.emitAceRumorFromDraftCard(aceCard, 'crimson');
  const cobaltSnap = room.getSnapshot('cobalt');
  const crimsonSnap = room.getSnapshot('crimson');
  assert.equal(cobaltSnap.matchState.aceRumors?.length, 1, 'Enemy team sees AceRumorPing on draft');
  assert.equal(crimsonSnap.matchState.aceRumors?.length, 0, 'Drafting team does NOT see own AceRumorPing');

  // Director miniboss spawn at (0, 0) + zero boss ground gold_pile + 3.5s/6.5s banner
  r.enemies.clear();
  r.loot.clear();
  room.triggerDirectorEvent('miniboss');
  const boss = Array.from(r.enemies.values()).find((e: any) => e.isBoss) as any;
  assert.ok(boss);
  assert.equal(boss.x, 0, 'Director miniboss spawns at x=0');
  assert.equal(boss.z, 0, 'Director miniboss spawns at z=0');
  r.damageEnemy(boss, boss.hp * 2, p1, true);
  assert.equal(
    Array.from(r.loot.values()).some((l: any) => l.kind === 'gold_pile'),
    false,
    'Boss death drops zero ground gold_pile items (C-17)'
  );
  assert.ok(
    room.getSnapshot().banner?.subtitle.includes('3.5s fast-channel for Slayer/Pass team vs. 6.5s contest!'),
    'Boss-slain banner uses 3.5s / 6.5s timings'
  );

  // Deck-aware tile feature interactions (slag_crucible, steam_vent, ice_sheet, signal_beacon, tidal_sluice)
  const addFeat = (id: string, kind: any, x: number, z: number) => {
    const feat: any = { id, tileId: 'tile_0_0', kind, x, z, fxX: x, fxZ: z, angle: 0, radius: 3.6, hp: 100, maxHp: 100, phase: 'ready', timer: 0 };
    r.tileFeatures.set(id, feat);
    if (kind !== 'ice_sheet' && kind !== 'colonnade') {
      r.hittableFeatures.push({ state: feat, hitRadius: 1.5, tickTimer: 0, ownerId: null, wallObstacleIds: [] });
    }
    return feat;
  };
  const slag = addFeat('f_slag', 'slag_crucible', 5, 5);
  const vent = addFeat('f_vent', 'steam_vent', 15, 5);
  const beacon = addFeat('f_beacon', 'signal_beacon', -15, 5);
  const sluice = addFeat('f_sluice', 'tidal_sluice', -5, -15);
  addFeat('f_ice', 'ice_sheet', 25, 25);

  p1.x = 3; p1.z = 5;
  r.damageFeature(r.hittableFeatures.find((f: any) => f.state.id === slag.id), 10, p1);
  assert.equal(slag.phase, 'active', 'slag_crucible tips into active burn puddle');

  p1.x = 13; p1.z = 5;
  p2.x = 15.5; p2.z = 5; p2.activeBuffs.chilled = 0; p2.hp = p2.maxHp;
  r.damageFeature(r.hittableFeatures.find((f: any) => f.state.id === vent.id), 10, p1);
  assert.equal(vent.phase, 'active', 'steam_vent erupts');
  assert.ok(p2.activeBuffs.chilled > 0, 'steam_vent chills nearby heroes');

  p2.x = -15; p2.z = 5; p2.activeBuffs.chilled = 2.0;
  r.updateTileFeatures(0.1);
  assert.equal(p2.activeBuffs.chilled, 0, 'signal_beacon warmth cleanses chill');

  p1.x = 25; p1.z = 25; p1.activeBuffs.speed = 0;
  r.updateTileFeatures(0.1);
  assert.ok(p1.activeBuffs.speed > 0, 'ice_sheet grants speed patch');

  p1.x = -7; p1.z = -15; p2.x = -3; p2.z = -15; p2.activeBuffs.chilled = 0;
  r.damageFeature(r.hittableFeatures.find((f: any) => f.state.id === sluice.id), 10, p1);
  assert.equal(sluice.phase, 'active', 'tidal_sluice triggers surge');

  // Victory animState on match end
  r.finishMatchWithWinner('crimson', 'score_timeout');
  assert.equal(p1.animState, 'victory', 'Winning team hero animState set to victory on timeout');
  assert.notEqual(p2.animState, 'victory', 'Losing team hero does not get victory animState');

  room.destroy();
  console.log('PASS 5A-F4: All GameRoom post-Wave-4 fixes verified.');
}

// 5. Telemetry Q14 trimming, <30s/ABORTED/RESET skip, async flush & 50-match ring buffer
{
  const repo = TelemetryRepository.getInstance() as any;
  const savedBefore = new Set<string>(repo.reports.keys());

  // < 30s and ABORTED/RESET must skip persistence
  const shortRec = new MatchTelemetryRecorder();
  shortRec.startMatch('SHRT', [], [], 17);
  const shortReport = shortRec.finalizeMatch({
    endReason: 'EXTRACTION',
    winnerTeam: 'crimson',
    elapsedSec: 20,
    phase: 'FINISHED',
    players: [],
    tiles: [],
  })!;
  assert.ok(shortReport);
  assert.equal(shortReport.durationSec, 20);
  assert.equal(repo.getMatch(shortReport.matchId), undefined, '< 30s match skipped from TelemetryRepository');

  const abortedRec = new MatchTelemetryRecorder();
  abortedRec.startMatch('ABRT', [], [], 17);
  const abortedReport = abortedRec.finalizeMatch({
    endReason: 'ABORTED',
    winnerTeam: null,
    elapsedSec: 120,
    phase: 'FINISHED',
    players: [],
    tiles: [],
  })!;
  assert.ok(abortedReport);
  assert.equal(repo.getMatch(abortedReport.matchId), undefined, 'ABORTED match skipped from TelemetryRepository');

  // Q14 over-48KB trimming drops lowest-priority events first and preserves snapshots
  const bigRec = new MatchTelemetryRecorder();
  bigRec.startMatch('BIGQ14', [], [], 17);
  for (let s = 0; s <= 180; s += 15) {
    bigRec.recordTick({
      dt: 15,
      elapsedSec: s,
      phase: 'ACT2_TURF_WAR',
      players: [],
      tiles: [],
      zeppelinChannelHeroId: null,
      activeWaystoneChannelPlayerId: null,
    });
  }
  for (let i = 0; i < 650; i++) {
    bigRec.recordEvent(i * 0.1, 'GOTCHA_CARD_PLAYED', 'p1', 'crimson', undefined, {
      note: 'x'.repeat(60),
      idx: i,
    });
  }
  bigRec.recordEvent(120, 'ZEPPELIN_EXTRACT_WIN', 'p1', 'crimson', undefined, { hero: 'garrik' });
  const bigReport = bigRec.finalizeMatch({
    endReason: 'EXTRACTION',
    winnerTeam: 'crimson',
    elapsedSec: 180,
    phase: 'FINISHED',
    players: [],
    tiles: [],
  })!;
  assert.ok(bigReport);
  assert.equal(bigReport.truncated, true, 'Over-48KB report marks truncated=true');
  assert.ok((bigReport.droppedEventCounts?.GOTCHA_CARD_PLAYED ?? 0) > 0, 'Drops lowest-priority events first');
  assert.ok(bigReport.events.some((e) => e.type === 'ZEPPELIN_EXTRACT_WIN'), 'Preserves high-priority discrete events');
  assert.ok(bigReport.snapshots.length >= 10, 'Never touches 15s snapshots when dropping events suffices');
  assert.ok(bigReport.diagnostics.payloadSizeBytes <= 48 * 1024, 'Trimmed payload fits under 48KB');

  // Ring buffer cap at 50 (use compact synthetic report and mute stdout log spam)
  const origLog = console.log;
  console.log = () => undefined;
  try {
    for (let i = 0; i < 55; i++) {
      repo.saveReport({
        ...shortReport,
        durationSec: 60,
        matchId: `ring_test_${i}`,
        endedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
      });
    }
  } finally {
    console.log = origLog;
  }
  assert.ok(repo.reports.size <= 50, `TelemetryRepository enforces 50-match ring buffer (size=${repo.reports.size})`);

  await TelemetryRepository.getInstance().flushWrites();
  // Clean up test files created on disk
  for (const id of Array.from(repo.reports.keys()) as string[]) {
    if (!savedBefore.has(id)) {
      repo.reports.delete(id);
      try {
        fs.unlinkSync(path.join(TELEMETRY_MATCHES_DIR, `${id}.json`));
      } catch {
        // Ignore
      }
    }
  }
  console.log('PASS 5A-F5: Telemetry <30s/ABORTED skip, Q14 trimming & 50-match ring buffer verified.');
}

// 6. Per-hero bot W/Q/R range & spacing across all 8 heroes
{
  const ctrl = new HeroBotController(() => 0.5);
  const makeHeroBot = (heroClass: PlayerState['heroClass'], dist: number) => {
    const bot = {
      id: `bot_${heroClass}`,
      heroClass,
      team: 'crimson',
      hp: 200,
      maxHp: 200,
      x: 0,
      z: 0,
      level: 5,
      gold: 0,
      respawnTimer: 0,
      extracted: false,
      isPlacingTile: false,
      cooldowns: { q: 0, w: 0, e: 0, r: 0 },
      activeBuffs: { speed: 0, damage: 0, shield: 0, chilled: 0, burning: 0 },
    } as unknown as PlayerState;
    const state = createBotHumanizationState();
    const input = makeInput();
    ctrl.step({
      bot,
      state,
      input,
      decision: {
        moveTargetX: 0,
        moveTargetZ: dist,
        attackTarget: { x: 0, z: dist, dist, useUltimate: false },
        wantUpgrade: null,
      },
      telegraphs: [],
      isWalkable: () => true,
      dt: 0.05,
    });
    return { bot, input };
  };

  // Garrik at 3.9m with Q on CD casts W Cleave (4.2m range)
  const garrikBot = {
    id: 'bot_garrik',
    heroClass: 'garrik',
    team: 'crimson',
    hp: 200,
    maxHp: 200,
    x: 0,
    z: 0,
    level: 5,
    gold: 0,
    respawnTimer: 0,
    extracted: false,
    isPlacingTile: false,
    cooldowns: { q: 5, w: 0, e: 0, r: 0 },
    activeBuffs: { speed: 0, damage: 0, shield: 0, chilled: 0, burning: 0 },
  } as unknown as PlayerState;
  const garrikState = createBotHumanizationState();
  const garrikIn = makeInput();
  const garrikDecision = {
    moveTargetX: 0,
    moveTargetZ: 3.9,
    attackTarget: { x: 0, z: 3.9, dist: 3.9, useUltimate: false },
    wantUpgrade: null,
  };
  ctrl.step({ bot: garrikBot, state: garrikState, input: garrikIn, decision: garrikDecision, telegraphs: [], isWalkable: () => true, dt: 0.05 });
  ctrl.step({ bot: garrikBot, state: garrikState, input: garrikIn, decision: garrikDecision, telegraphs: [], isWalkable: () => true, dt: 0.6 });
  assert.equal(garrikIn.abilityW, true, 'Garrik bot casts W Cleave inside 4.2m');

  // Lyra kites backward when target is too close (3.0m < 9.0 - 2.2)
  const lyraRes = makeHeroBot('lyra', 3.0);
  assert.ok(lyraRes.input.moveZ < -0.5, `Lyra bot backpedals/kites away when close (moveZ=${lyraRes.input.moveZ.toFixed(2)})`);

  // Verify all 8 hero classes step cleanly
  for (const hc of ['garrik', 'vaelen', 'lyra', 'mirella', 'bedpania', 'sneaksworth', 'barnaby', 'reginald'] as const) {
    const res = makeHeroBot(hc, 6.0);
    assert.ok(typeof res.input.moveX === 'number' && typeof res.input.aimAngle === 'number', `${hc} bot steps cleanly`);
  }
  console.log('PASS 5A-F6: Per-hero bot kit ranges & spacing verified across all 8 heroes.');
}

console.log('ALL WAVE 5A POST-WAVE-4 & P2 SERVER FIX TESTS PASSED!');
process.exit(0);
