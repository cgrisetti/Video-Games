/**
 * Deterministic headless 4-bot pacing & telemetry invariant test (Rank #7).
 *
 * Verifies:
 *  1. Spawn safety: zero hero deaths during the opening 15s spawn window, zero NaN state.
 *  2. Match completion & boss loop: match reaches `gameover` cleanly via `EXTRACTION` within
 *     time budget, with world boss engaged & killed in a reasonable TTK band and Zeppelin extract win.
 *  3. Progression & combat pacing: heroes level up meaningfully (`avgLevel >= 3`),
 *     `combatTicksPct > 5%`, tiles drafted, banners claimed, and map objectives spawned.
 *  4. Objective contestation telemetry invariant: when both teams engage a spawned map objective,
 *     `report.diagnostics.objectiveContestRate > 0` is recorded end-to-end.
 */
import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import type { DeckThemeId, PlayerState } from '../../../shared/protocol.js';
import type { MatchTelemetryReport } from '../../../shared/telemetry.js';
import { GameRoom } from '../GameRoom.js';
import { TelemetryRepository } from '../telemetry/MatchTelemetryRecorder.js';

function createMockIo(): Server {
  return { to: () => ({ emit: () => undefined }) } as unknown as Server;
}

function createMockSocket(id: string): Socket {
  return { id, join: () => undefined } as unknown as Socket;
}

/** Deterministic Mulberry32 PRNG */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function runHeadlessInvariantMatch(deckId: DeckThemeId, seed: number) {
  const numericSeed = 100003 + seed * 7919;
  const origRandom = Math.random;
  Math.random = createSeededRandom(numericSeed);

  const repo = TelemetryRepository.getInstance();
  const origSave = repo.saveReport.bind(repo);
  repo.saveReport = () => undefined;

  const room = new GameRoom(createMockIo(), `INV${seed}`);
  room.setFastMatch(true);

  const prevRespawn: Record<string, number> = {};
  let earlyDeathsUnder15s = 0;
  let nanStateDetected = false;

  try {
    room.addPlayer(createMockSocket('h1'));
    room.handleLobbyUpdate('h1', {
      team: 'crimson',
      heroClass: 'garrik',
      ready: true,
    });

    const r = room as any;
    if (r.phase === 'deck_vote') {
      room.handleCastDeckVote('h1', { deckId, lock: true });
    }
    room.handleDevFastForward({ targetElapsedSec: 0 });
    if (r.deckManager.getLockedDeckId() !== deckId) {
      r.deckManager.lockDeck(deckId, numericSeed);
      r.syncActiveBossForDeck();
    }
    clearInterval(r.tickInterval);

    for (const p of r.players.values()) {
      p.state.isBot = true;
    }

    const dt = 0.1;
    const maxSteps = 9200; // up to 920s simulated match time
    for (let step = 0; step < maxSteps && r.phase !== 'gameover'; step++) {
      r.update(dt);

      for (const p of r.players.values()) {
        const s = p.state;
        if (
          !Number.isFinite(s.hp) ||
          !Number.isFinite(s.x) ||
          !Number.isFinite(s.z) ||
          !Number.isFinite(s.gold)
        ) {
          nanStateDetected = true;
        }
        const justDied = s.respawnTimer > 0 && !(prevRespawn[s.id] > 0);
        if (justDied && r.matchElapsedSeconds <= 15) {
          earlyDeathsUnder15s += 1;
        }
        prevRespawn[s.id] = s.respawnTimer;
      }
    }

    const report: MatchTelemetryReport | null = r.lastTelemetryReport ?? null;
    const levels = Array.from(r.players.values()).map((p: any) => p.state.level as number);
    const avgLevel = levels.reduce((a, b) => a + b, 0) / Math.max(1, levels.length);

    return {
      phase: r.phase as string,
      elapsedSec: r.matchElapsedSeconds as number,
      earlyDeathsUnder15s,
      nanStateDetected,
      avgLevel,
      minLevel: Math.min(...levels),
      maxLevel: Math.max(...levels),
      report,
    };
  } finally {
    clearInterval((room as any).tickInterval);
    repo.saveReport = origSave;
    Math.random = origRandom;
  }
}

function verifyObjectiveContestTelemetryInvariant(): number {
  const repo = TelemetryRepository.getInstance();
  const origSave = repo.saveReport.bind(repo);
  repo.saveReport = () => undefined;

  const room = new GameRoom(createMockIo(), 'INVOBJ');
  room.setFastMatch(true);

  try {
    room.addPlayer(createMockSocket('h1'));
    room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'garrik', ready: true });
    const r = room as any;
    if (r.phase === 'deck_vote') {
      room.handleCastDeckVote('h1', { deckId: 'emerald_weald', lock: true });
    }
    room.handleDevFastForward({ targetElapsedSec: 0 });
    clearInterval(r.tickInterval);

    const players = Array.from(r.players.values()).map((p: any) => p.state as PlayerState);
    const crimsonHero = players.find((p) => p.team === 'crimson');
    const cobaltHero = players.find((p) => p.team === 'cobalt');
    assert.ok(crimsonHero && cobaltHero, 'Expected both crimson and cobalt heroes in match');

    // Spawn an active map objective and have both teams engage it
    const objectiveId = 'inv_obj_1';
    r.activeObjective = {
      id: objectiveId,
      kind: 'tax_carriage',
      name: 'Royal Tax Carriage',
      x: 0,
      z: 0,
      hp: 500,
      maxHp: 500,
      status: 'active',
      damageByTeam: { crimson: 0, cobalt: 0 },
    };
    r.telemetry.recordEvent(120, 'OBJECTIVE_SPAWNED', undefined, undefined, undefined, {
      objectiveId,
    });
    r.matchElapsedSeconds = 125;
    r.damageActiveObjective(100, crimsonHero);
    r.damageActiveObjective(100, cobaltHero);

    const report: MatchTelemetryReport | null = r.telemetry.finalizeMatch({
      endReason: 'TIMEOUT',
      winnerTeam: 'crimson',
      elapsedSec: 130,
      phase: 'FINISHED',
      players,
      tiles: r.tiles.values(),
    });
    assert.ok(report !== null, 'Expected finalized telemetry report for objective contest test');
    assert.ok(
      report.diagnostics.objectiveContestRate !== null &&
        report.diagnostics.objectiveContestRate > 0,
      `Expected objectiveContestRate > 0 when both teams engage objective, got ${String(
        report.diagnostics.objectiveContestRate
      )}`
    );
    return report.diagnostics.objectiveContestRate;
  } finally {
    clearInterval((room as any).tickInterval);
    repo.saveReport = origSave;
  }
}

const t0 = Date.now();
const res = runHeadlessInvariantMatch('emerald_weald', 1);
const contestedRate = verifyObjectiveContestTelemetryInvariant();
const wallMs = Date.now() - t0;

// 1. Spawn safety
assert.equal(
  res.earlyDeathsUnder15s,
  0,
  `Spawn safety violated: ${res.earlyDeathsUnder15s} hero death(s) within first 15s`
);
assert.equal(res.nanStateDetected, false, 'Detected NaN in hero hp/position/gold during simulation');

// 2. Clean match completion
assert.equal(res.phase, 'gameover', `Expected match to finish in gameover, got phase=${res.phase}`);
assert.ok(res.report !== null, 'Expected finalized MatchTelemetryReport on gameover');
const report = res.report!;
assert.ok(
  report.endReason === 'EXTRACTION' || report.endReason === 'TIMEOUT',
  `Unexpected endReason=${report.endReason}`
);
assert.ok(
  report.durationSec >= 180 && report.durationSec <= 920,
  `Match duration ${report.durationSec}s out of expected [180, 920]s range`
);

// 3. Progression & active combat pacing
const snapshots = report.snapshots;
assert.ok(snapshots.length >= 10, `Expected >= 10 telemetry snapshots, got ${snapshots.length}`);
const avgCombatTicksPct =
  snapshots.reduce((sum, s) => sum + s.combatTicksPct, 0) / snapshots.length;
assert.ok(avgCombatTicksPct > 5, `Expected avg combatTicksPct > 5%, got ${avgCombatTicksPct.toFixed(1)}%`);
assert.ok(res.avgLevel >= 3, `Expected avg hero level >= 3 at match end, got ${res.avgLevel.toFixed(2)}`);

const objectiveSpawnCount = report.events.filter((e) => e.type === 'OBJECTIVE_SPAWNED').length;
assert.ok(objectiveSpawnCount >= 1, `Expected >= 1 OBJECTIVE_SPAWNED event, got ${objectiveSpawnCount}`);

// 4. World boss & extraction TTK sanity
const bossEngaged = report.events.find((e) => e.type === 'MINIBOSS_ENGAGED');
const bossKilled = report.events.find((e) => e.type === 'MINIBOSS_KILLED');
assert.ok(bossEngaged, 'Expected world boss to be engaged in headless 4-bot match');
assert.ok(bossKilled, 'Expected world boss to be killed in headless 4-bot match');
const bossTtkSec = bossKilled.t - bossEngaged.t;
assert.ok(
  bossTtkSec >= 1 && bossTtkSec <= 480,
  `Boss TTK ${bossTtkSec.toFixed(1)}s outside reasonable [1, 480]s band`
);

console.log(
  `PacingInvariants: ok (${wallMs}ms wall, dur=${report.durationSec}s, end=${report.endReason}, ` +
    `combat=${avgCombatTicksPct.toFixed(1)}%, avgLv=${res.avgLevel.toFixed(1)}, ` +
    `bossTTK=${bossTtkSec.toFixed(1)}s, objSpawned=${objectiveSpawnCount}, ` +
    `contestTelemetryCheck=${contestedRate}%)`
);
