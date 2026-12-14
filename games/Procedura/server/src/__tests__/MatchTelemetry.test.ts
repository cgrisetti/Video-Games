import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { PlayerState, TileData } from '../../../shared/protocol.js';
import { BALANCE_PATCH_ID } from '../../../shared/telemetry.js';
import { GameRoom } from '../GameRoom.js';
import { evaluatePacingDiagnostics } from '../telemetry/diagnostics.js';
import {
  MatchTelemetryRecorder,
  TELEMETRY_MATCHES_DIR,
  TelemetryRepository,
} from '../telemetry/MatchTelemetryRecorder.js';

function makeMockPlayer(overrides: Partial<PlayerState> & { id: string }): PlayerState {
  return {
    id: overrides.id,
    name: overrides.name || overrides.id,
    heroClass: overrides.heroClass || 'garrik',
    team: overrides.team || 'crimson',
    slotIndex: overrides.slotIndex ?? 0,
    isBot: overrides.isBot ?? false,
    connected: true,
    ready: true,
    x: overrides.x ?? 0,
    z: overrides.z ?? 0,
    vx: overrides.vx ?? 0,
    vz: overrides.vz ?? 0,
    aimAngle: 0,
    hp: overrides.hp ?? 150,
    maxHp: overrides.maxHp ?? 150,
    level: overrides.level ?? 1,
    xp: overrides.xp ?? 0,
    xpToNext: 90,
    gold: overrides.gold ?? 30,
    bankedScore: 0,
    attackDamage: 38,
    moveSpeed: 8.0,
    armorStacks: overrides.armorStacks ?? 0,
    selfBurnStacks: overrides.selfBurnStacks ?? 0,
    selfBurnTimer: overrides.selfBurnTimer ?? 0,
    rehealTimer: overrides.rehealTimer ?? 0,
    selfChillTimer: overrides.selfChillTimer ?? 0,
    respawnTimer: overrides.respawnTimer ?? 0,
    extracted: false,
    extractionOrder: 0,
    isPlacingTile: false,
    pendingDraft: null,
    skillNodes: [],
    skillPoints: 1,
    hasBoardingPass: false,
    hasBounty: false,
    currentKillStreak: 0,
    kills: overrides.kills ?? 0,
    deaths: overrides.deaths ?? 0,
    animState: 'idle',
    cooldowns: { lmb: 0, q: 0, w: 0, e: 0, r: 0 },
    upgrades: { damageTier: 0, maxHpTier: 0, speedTier: 0 },
    activeBuffs: { speed: 0, damage: 0, shield: 0, chilled: 0, burning: 0 },
    cards: [],
    score: {
      farmingScore: 0,
      spawnerKills: 0,
      mobKills: 0,
      tilesExplored: 0,
      bossHunterScore: 0,
      minibossDamage: 0,
      minibossKillBonus: 0,
      sabotageScore: 0,
      sabotagePlays: 0,
      sabotagedCount: 0,
      extractionBonus: 0,
      killStreakBest: 0,
      levelsGained: 0,
      totalScore: 0,
    },
  };
}

function makeMockTile(id: string, owner: TileData['owner'] = 'neutral'): TileData {
  return {
    id,
    cardId: id,
    cardNumber: 1,
    name: `Tile ${id}`,
    biome: 'whispering_forest',
    tier: 'frontier',
    strategicTag: 'Test',
    midGameDynamic: 'none',
    midGameLabel: '',
    midGameAwakened: false,
    lateGameDynamic: 'none',
    lateGameLabel: '',
    lateGameAwakened: false,
    sightlines: '',
    lore: '',
    mobDensity: 'Moderate',
    gridX: 0,
    gridZ: 0,
    rotation: 0,
    exits: ['N', 'E', 'S', 'W'],
    edgeFeatures: {
      N: 'open_clearing',
      E: 'open_clearing',
      S: 'open_clearing',
      W: 'open_clearing',
    },
    discoveredBy: 'Test',
    placedAt: Date.now(),
    placedByTeam: 'crimson',
    teamHalf: 'crimson',
    owner,
    bannerHp: 150,
    bannerMaxHp: 150,
    bannerX: 0,
    bannerZ: 0,
    turretCooldown: 0,
    corrupted: false,
    fogState: 'none',
    fogAnchorSpawnerIds: [],
    collapseState: 'safe',
    chestId: null,
    chestActive: false,
    chestOpened: false,
    chestLocked: false,
    chestGuardsRemaining: 0,
    chestChannelPlayerId: null,
    chestChannelProgress: 0,
    chestX: 0,
    chestZ: 0,
    obstacles: [],
  };
}

console.log('=== Running Match Telemetry, Pacing Diagnostics & 3-Way Replay Logger Tests ===');

// T1 & T2 & T3: 15s Snapshots, Discrete Events & All 4 Heroes' Comedy-Defect Metrics
{
  const recorder = new MatchTelemetryRecorder();
  const garrik = makeMockPlayer({
    id: 'p_garrik',
    heroClass: 'garrik',
    team: 'crimson',
    isBot: false,
    armorStacks: 3,
  });
  const lyra = makeMockPlayer({
    id: 'p_lyra',
    heroClass: 'lyra',
    team: 'crimson',
    isBot: true,
  });
  const vaelen = makeMockPlayer({
    id: 'p_vaelen',
    heroClass: 'vaelen',
    team: 'cobalt',
    isBot: false,
  });
  const mirella = makeMockPlayer({
    id: 'p_mirella',
    heroClass: 'mirella',
    team: 'cobalt',
    isBot: true,
    selfChillTimer: 2.0,
  });

  const players = [garrik, lyra, vaelen, mirella];
  const tiles = [
    makeMockTile('t1', 'crimson'),
    makeMockTile('t2', 'cobalt'),
    makeMockTile('t3', 'neutral'),
  ];

  recorder.startMatch('TEST', players, tiles, 15);
  assert.equal(recorder.isRecording(), true);

  // Step 30 seconds across 1s ticks (should produce t=0, t=15, t=30 snapshots)
  for (let sec = 1; sec <= 30; sec++) {
    garrik.vx = 4;
    garrik.gold += 5;
    vaelen.gold += 3;
    if (sec <= 10) {
      recorder.markPlayerCombatInteraction(garrik.id, sec);
    }
    recorder.recordTick({
      dt: 1.0,
      elapsedSec: sec,
      phase: sec < 15 ? 'ACT1_LAND_GRAB' : 'ACT2_TURF_WAR',
      players,
      tiles,
      zeppelinChannelHeroId: null,
      activeWaystoneChannelPlayerId: null,
    });
  }

  // Record discrete events & hero comedy-defect metrics
  recorder.recordEvent(12.4, 'TILE_DRAFTED', garrik.id, 'crimson', 't4');
  recorder.recordEvent(45.0, 'BANNER_CLAIMED', garrik.id, 'crimson', 't3');
  recorder.recordEvent(160.2, 'BANNER_FLIPPED', vaelen.id, 'cobalt', 't1');
  recorder.recordEvent(180.0, 'OBJECTIVE_SPAWNED', undefined, undefined, 't2', {
    objectiveId: 'obj_1',
  });
  recorder.recordHeroDamageDealt(garrik, 185.0, 'objective', 120, {
    objectiveId: 'obj_1',
    bothTeamsDamagedObjective: true,
  });
  recorder.recordHeroDamageDealt(vaelen, 190.0, 'spawner_banner', 240);
  recorder.recordHeroDamageDealt(lyra, 425.0, 'miniboss', 310);
  recorder.recordEvent(440.0, 'MINIBOSS_KILLED', lyra.id, 'crimson');
  recorder.recordEvent(442.0, 'BOARDING_PASS_TRANSFERRED', lyra.id, 'crimson');
  recorder.recordTalentPicked(110.0, vaelen, 2, 1, 'vaelen_2a');
  recorder.recordGotchaCardPlayed(210.0, mirella, 'ambush');

  // Fungalina shield block & BO reveal
  recorder.recordLyraBoReveal(lyra.id, 95.0, 3);
  recorder.recordHeroDamageTaken({
    victim: lyra,
    elapsedSec: 96.0,
    finalDamage: 18,
    shieldBlockedDamage: 22,
    source: 'enemy',
    attacker: vaelen,
  });

  // Abuelo self-burn, Cooling Salve heal & accidental self-kill
  vaelen.hp = 0;
  recorder.recordHeroDamageTaken({
    victim: vaelen,
    elapsedSec: 200.0,
    finalDamage: 24,
    shieldBlockedDamage: 0,
    source: 'self_burn',
  });
  vaelen.hp = 130;
  recorder.recordVaelenSalveHeal(vaelen.id, 220.0, 85);

  // Barney death at low stacks (0 stacks)
  garrik.armorStacks = 0;
  garrik.hp = 0;
  recorder.recordHeroDamageTaken({
    victim: garrik,
    elapsedSec: 250.0,
    finalDamage: 60,
    shieldBlockedDamage: 0,
    source: 'enemy',
    attacker: mirella,
  });

  // Brrr-gitta CC inflicted
  recorder.recordMirellaCcInflicted(mirella.id, 260.0, 14.5);

  // Zeppelin events
  recorder.recordEvent(520.0, 'ZEPPELIN_CHANNEL_START', lyra.id, 'crimson');
  recorder.recordEvent(522.0, 'ZEPPELIN_CHANNEL_INTERRUPT', lyra.id, 'crimson');
  recorder.recordEvent(540.0, 'ZEPPELIN_EXTRACT_WIN', lyra.id, 'crimson');

  const report = recorder.finalizeMatch({
    endReason: 'EXTRACTION',
    winnerTeam: 'crimson',
    elapsedSec: 540,
    phase: 'FINISHED',
    players,
    tiles,
  });

  assert.ok(report, 'Finalized telemetry report must be returned');
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.balancePatchId, BALANCE_PATCH_ID);
  assert.equal(report.winnerTeam, 'crimson');
  assert.equal(report.endReason, 'EXTRACTION');
  assert.ok(report.snapshots.length >= 3, 'Captured t=0, t=15, t=30, and final snapshots');
  assert.equal(report.snapshots[0].t, 0);
  assert.equal(report.snapshots[1].t, 15);
  assert.equal(report.snapshots[2].t, 30);

  const gSummary = report.heroes.find((h) => h.heroId === 'garrik')!;
  assert.equal(gSummary.defectMetrics.hero, 'garrik');
  assert.ok(gSummary.defectMetrics.avgCombatStacks > 0, 'Barney avgCombatStacks tracked');
  assert.equal(gSummary.defectMetrics.deathsAtLowStacks, 1, 'Barney low-stack death tracked');

  const lSummary = report.heroes.find((h) => h.heroId === 'lyra')!;
  assert.equal(lSummary.defectMetrics.hero, 'lyra');
  assert.equal(lSummary.defectMetrics.shieldDamageBlocked, 22);
  assert.equal(lSummary.defectMetrics.boRevealCount, 3);

  const vSummary = report.heroes.find((h) => h.heroId === 'vaelen')!;
  assert.equal(vSummary.defectMetrics.hero, 'vaelen');
  assert.equal(vSummary.defectMetrics.selfBurnDamageTaken, 24);
  assert.equal(vSummary.defectMetrics.coolingSalveHealed, 85);
  assert.equal(vSummary.defectMetrics.accidentalSelfKills, 1);

  const mSummary = report.heroes.find((h) => h.heroId === 'mirella')!;
  assert.equal(mSummary.defectMetrics.hero, 'mirella');
  assert.equal(mSummary.defectMetrics.enemyCcSecInflicted, 14.5);
  assert.ok(mSummary.defectMetrics.selfChillSecSuffered >= 25, 'Brrr-gitta self-chill duration tracked');

  // Verify diagnostics & persistence
  assert.equal(report.diagnostics.objectiveContestRate, 100);
  assert.equal(report.diagnostics.bannerFlipsCount, 1);
  assert.equal(report.diagnostics.zeppelinInterruptsCount, 1);
  assert.ok(report.diagnostics.payloadSizeBytes > 200);
  assert.ok(
    report.diagnostics.flags.some((f) => f.metric.includes('vaelen.accidentalSelfKills')),
    'Diagnostics flags Abuelo accidental self-kill with suggested tuning lever'
  );

  await TelemetryRepository.getInstance().flushWrites();
  const diskPath = path.join(TELEMETRY_MATCHES_DIR, `${report.matchId}.json`);
  assert.equal(fs.existsSync(diskPath), true, 'Report JSON written to server/data/matches/');

  const repoMatch = TelemetryRepository.getInstance().getMatch(report.matchId);
  assert.ok(repoMatch, 'TelemetryRepository retrieves saved match by ID');

  const agg = TelemetryRepository.getInstance().getAggregateSummary(BALANCE_PATCH_ID);
  assert.ok(agg.totalMatches >= 1);
  assert.ok(agg.heroStats.vaelen.defectSummary.totalAccidentalSelfKills >= 1);

  // Clean up synthetic test file
  try {
    fs.unlinkSync(diskPath);
  } catch {
    // Ignore
  }
  console.log('PASS T1-T5: 15s Snapshots, Events, 4-Hero Defects, Diagnostics & Disk/Repo Verified.');
}

// T6: End-to-End GameRoom Telemetry Lifecycle Hook Verification
{
  const emittedEvents: Array<{ event: string; payload: unknown }> = [];
  const mockIo = {
    to: () => ({
      emit: (event: string, payload: unknown) => {
        emittedEvents.push({ event, payload });
      },
    }),
  } as unknown as ConstructorParameters<typeof GameRoom>[0];

  const room = new GameRoom(mockIo, 'TLMT');
  room.setFastMatch(true);
  const mockSocket = {
    id: 'p_human_1',
    join: () => undefined,
  } as unknown as Parameters<typeof room.addPlayer>[0];
  room.addPlayer(mockSocket);
  room.handleLobbyUpdate('p_human_1', { ready: true });
  room.handleDevFastForward({ targetElapsedSec: 35 });
  assert.equal(room.getSnapshot().phase, 'playing');

  // Reset room to verify early-reset telemetry report emission
  room.resetToLobby();
  const lastReport = room.getLastTelemetryReport();
  assert.ok(lastReport, 'GameRoom finalizes and caches telemetry report on resetToLobby');
  assert.equal(lastReport.roomCode, 'TLMT');
  assert.equal(lastReport.endReason, 'RESET');
  assert.ok(
    emittedEvents.some((e) => e.event === 'match:telemetry'),
    'GameRoom emits match:telemetry over Socket.io'
  );

  // Skip persistence check: RESET matches are not written to disk/repo
  await TelemetryRepository.getInstance().flushWrites();
  assert.equal(
    fs.existsSync(path.join(TELEMETRY_MATCHES_DIR, `${lastReport.matchId}.json`)),
    false,
    'RESET match telemetry is not persisted to disk'
  );
  console.log('PASS T6: End-to-End GameRoom Telemetry Recording & Socket Emission Verified.');
}

console.log('ALL MATCH TELEMETRY & PACING DIAGNOSTICS TESTS PASSED!');
process.exit(0);
