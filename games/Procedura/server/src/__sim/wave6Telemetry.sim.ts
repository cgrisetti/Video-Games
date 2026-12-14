/**
 * Wave 6 deterministic multi-seed 15-minute 4-bot headless telemetry benchmark across all 4 decks.
 * Measures: combatTicksPct, World Boss TTK per deck (incl. Brinemantle), Reginald >=1 Hoard stack uptime,
 * Hero gold & level at match end (~15m), and extraction rate.
 *
 * Run: npx tsx server/src/__sim/wave6Telemetry.sim.ts [seedsPerDeck=2]
 */
import type { Server, Socket } from 'socket.io';
import type { DeckThemeId, PlayerState } from '../../../shared/protocol.js';
import type { MatchTelemetryReport } from '../../../shared/telemetry.js';
import { BALANCE_PATCH_ID } from '../../../shared/balance/world.js';
import { GameRoom } from '../GameRoom.js';
import { TelemetryRepository } from '../telemetry/MatchTelemetryRecorder.js';

const ALL_DECKS: readonly DeckThemeId[] = [
  'emerald_weald',
  'ironpeak_delve',
  'frostpeak_spire',
  'sunken_empire',
];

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

interface SimMatchResult {
  deckId: DeckThemeId;
  seed: number;
  durationSec: number;
  endReason: string;
  extracted: boolean;
  combatTicksPct: number;
  act2CombatTicksPct: number;
  bossId: string;
  bossSpawnedAtSec: number | null;
  bossEngagedAtSec: number | null;
  bossKilledAtSec: number | null;
  bossTtkSec: number | null;
  bossSpawnToKillSec: number | null;
  reginaldHoard1PlusPct: number;
  reginaldWaddlePct: number;
  avgLevel: number;
  minLevel: number;
  maxLevel: number;
  avgGoldEarned: number;
  winAvgGoldEarned: number;
  avgUnspentGold: number;
}

function runSingleMatch(deckId: DeckThemeId, deckIndex: number, seed: number): SimMatchResult {
  const numericSeed = (deckIndex + 1) * 100003 + seed * 7919;
  const origRandom = Math.random;
  Math.random = createSeededRandom(numericSeed);

  const roomCode = `W6D${deckIndex}S${seed}`;
  const room = new GameRoom(createMockIo(), roomCode);
  room.setFastMatch(true);

  try {
    room.addPlayer(createMockSocket('h1'));
    room.handleLobbyUpdate('h1', {
      team: seed % 2 === 0 ? 'crimson' : 'cobalt',
      heroClass: 'reginald',
      ready: true,
    });

    /* eslint-disable @typescript-eslint/no-explicit-any */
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
    let bossSpawnedAtSec: number | null = null;
    let regTotalTicks = 0;
    let regHoard1PlusTicks = 0;

    for (let step = 0; step < 9200 && r.phase !== 'gameover'; step++) {
      r.update(dt);

      if (bossSpawnedAtSec === null && r.miniboss?.spawned) {
        bossSpawnedAtSec = r.matchElapsedSeconds;
      }

      for (const p of r.players.values()) {
        const s = p.state as PlayerState;
        if (s.heroClass === 'reginald') {
          regTotalTicks += 1;
          if ((s.hoardStacks ?? 0) >= 1) {
            regHoard1PlusTicks += 1;
          }
        }
      }
    }

    const report: MatchTelemetryReport | null = r.lastTelemetryReport ?? null;
    const snapshots = report?.snapshots ?? [];
    const combatTicksPct =
      snapshots.length > 0
        ? snapshots.reduce((sum, s) => sum + s.combatTicksPct, 0) / snapshots.length
        : 0;
    const act2Snaps = snapshots.filter((s) => s.phase === 'ACT2_TURF_WAR');
    const act2CombatTicksPct =
      act2Snaps.length > 0
        ? act2Snaps.reduce((sum, s) => sum + s.combatTicksPct, 0) / act2Snaps.length
        : combatTicksPct;

    const events = report?.events ?? [];
    const engagedEv = events.find((e) => e.type === 'MINIBOSS_ENGAGED');
    const killedEv = events.find((e) => e.type === 'MINIBOSS_KILLED');
    const bossEngagedAtSec = engagedEv ? engagedEv.t : null;
    const bossKilledAtSec = killedEv ? killedEv.t : null;
    const bossTtkSec =
      bossEngagedAtSec !== null && bossKilledAtSec !== null
        ? Math.max(0, bossKilledAtSec - bossEngagedAtSec)
        : null;
    const bossSpawnToKillSec =
      bossSpawnedAtSec !== null && bossKilledAtSec !== null
        ? Math.max(0, bossKilledAtSec - bossSpawnedAtSec)
        : null;

    const heroes = report?.heroes ?? [];
    const regHero = heroes.find((h) => h.heroId === 'reginald');
    const durationSec = report?.durationSec ?? r.matchElapsedSeconds;
    const regWaddleSec =
      regHero && regHero.defectMetrics.hero === 'reginald'
        ? regHero.defectMetrics.luggageWaddleSec
        : 0;

    const levels = Array.from(r.players.values()).map((p: any) => p.state.level as number);
    const unspentGolds = Array.from(r.players.values()).map((p: any) => p.state.gold as number);
    const avgLevel = levels.reduce((a, b) => a + b, 0) / Math.max(1, levels.length);
    const avgUnspentGold = unspentGolds.reduce((a, b) => a + b, 0) / Math.max(1, unspentGolds.length);

    const avgGoldEarned =
      heroes.length > 0
        ? heroes.reduce((a, h) => a + h.totalGoldEarned, 0) / heroes.length
        : 0;
    const winners = heroes.filter((h) => h.won);
    const winAvgGoldEarned =
      winners.length > 0
        ? winners.reduce((a, h) => a + h.totalGoldEarned, 0) / winners.length
        : avgGoldEarned;

    return {
      deckId,
      seed,
      durationSec,
      endReason: report?.endReason ?? r.winReason ?? r.phase,
      extracted: report?.endReason === 'EXTRACTION',
      combatTicksPct,
      act2CombatTicksPct,
      bossId: String(r.activeBossId ?? 'unknown'),
      bossSpawnedAtSec,
      bossEngagedAtSec,
      bossKilledAtSec,
      bossTtkSec,
      bossSpawnToKillSec,
      reginaldHoard1PlusPct: regTotalTicks > 0 ? (regHoard1PlusTicks / regTotalTicks) * 100 : 0,
      reginaldWaddlePct: durationSec > 0 ? (regWaddleSec / durationSec) * 100 : 0,
      avgLevel,
      minLevel: Math.min(...levels),
      maxLevel: Math.max(...levels),
      avgGoldEarned,
      winAvgGoldEarned,
      avgUnspentGold,
    };
  } finally {
    clearInterval((room as any).tickInterval);
    Math.random = origRandom;
  }
}

function avg(nums: number[]): number {
  return nums.length > 0 ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
}

function main(): void {
  const seedsPerDeck = Math.max(1, Number(process.argv[2] ?? 2));

  // Prevent headless benchmark from spamming stdout [MATCH_TELEMETRY] or writing files to server/data/matches
  const repo = TelemetryRepository.getInstance();
  const origSave = repo.saveReport.bind(repo);
  repo.saveReport = () => undefined;

  const results: SimMatchResult[] = [];
  try {
    for (let di = 0; di < ALL_DECKS.length; di++) {
      const deckId = ALL_DECKS[di];
      for (let seed = 1; seed <= seedsPerDeck; seed++) {
        const res = runSingleMatch(deckId, di, seed);
        results.push(res);
      }
    }
  } finally {
    repo.saveReport = origSave;
  }

  console.log(`\n=== Wave 6 PvE Telemetry Benchmark (${BALANCE_PATCH_ID}, ${seedsPerDeck} seeds/deck, ${results.length} matches) ===`);
  console.log(
    'Deck             | Boss        | Combat% | Act2Cbt% | BossTTK | Reg>=1% | RegWad% | WinGold | AvgGold | AvgLv (Range) | Extract%'
  );
  console.log(
    '-----------------+-------------+---------+----------+---------+---------+---------+---------+---------+---------------+---------'
  );

  for (const deckId of ALL_DECKS) {
    const rows = results.filter((r) => r.deckId === deckId);
    const bossTtkVals = rows.map((r) => r.bossTtkSec).filter((v): v is number => v !== null);
    const ttkStr =
      bossTtkVals.length > 0 ? `${avg(bossTtkVals).toFixed(1)}s` : 'DNF';
    const extractPct = (rows.filter((r) => r.extracted).length / rows.length) * 100;
    const minLv = Math.min(...rows.map((r) => r.minLevel));
    const maxLv = Math.max(...rows.map((r) => r.maxLevel));

    console.log(
      `${deckId.padEnd(16)} | ${rows[0].bossId.padEnd(11)} | ` +
        `${avg(rows.map((r) => r.combatTicksPct)).toFixed(1).padStart(6)}% | ` +
        `${avg(rows.map((r) => r.act2CombatTicksPct)).toFixed(1).padStart(7)}% | ` +
        `${ttkStr.padStart(7)} | ` +
        `${avg(rows.map((r) => r.reginaldHoard1PlusPct)).toFixed(1).padStart(6)}% | ` +
        `${avg(rows.map((r) => r.reginaldWaddlePct)).toFixed(1).padStart(6)}% | ` +
        `${Math.round(avg(rows.map((r) => r.winAvgGoldEarned))).toString().padStart(6)}g | ` +
        `${Math.round(avg(rows.map((r) => r.avgGoldEarned))).toString().padStart(6)}g | ` +
        `${avg(rows.map((r) => r.avgLevel)).toFixed(1).padStart(5)} (${minLv}-${maxLv})  | ` +
        `${extractPct.toFixed(0).padStart(6)}%`
    );
  }

  const allBossTtk = results.map((r) => r.bossTtkSec).filter((v): v is number => v !== null);
  const overallExtract = (results.filter((r) => r.extracted).length / results.length) * 100;
  console.log(
    '-----------------+-------------+---------+----------+---------+---------+---------+---------+---------+---------------+---------'
  );
  console.log(
    `OVERALL          | all 4       | ` +
      `${avg(results.map((r) => r.combatTicksPct)).toFixed(1).padStart(6)}% | ` +
      `${avg(results.map((r) => r.act2CombatTicksPct)).toFixed(1).padStart(7)}% | ` +
      `${(allBossTtk.length > 0 ? `${avg(allBossTtk).toFixed(1)}s` : 'DNF').padStart(7)} | ` +
      `${avg(results.map((r) => r.reginaldHoard1PlusPct)).toFixed(1).padStart(6)}% | ` +
      `${avg(results.map((r) => r.reginaldWaddlePct)).toFixed(1).padStart(6)}% | ` +
      `${Math.round(avg(results.map((r) => r.winAvgGoldEarned))).toString().padStart(6)}g | ` +
      `${Math.round(avg(results.map((r) => r.avgGoldEarned))).toString().padStart(6)}g | ` +
      `${avg(results.map((r) => r.avgLevel)).toFixed(1).padStart(5)} (${Math.min(...results.map((r) => r.minLevel))}-${Math.max(...results.map((r) => r.maxLevel))})  | ` +
      `${overallExtract.toFixed(0).padStart(6)}%`
  );
  console.log('\nPer-seed details:');
  for (const r of results) {
    console.log(
      `  ${r.deckId} #${r.seed}: dur=${r.durationSec}s end=${r.endReason} cbt=${r.combatTicksPct.toFixed(1)}% ` +
        `bossSpawn=${r.bossSpawnedAtSec?.toFixed(1) ?? 'none'} bossEng=${r.bossEngagedAtSec?.toFixed(1) ?? 'none'} ` +
        `bossKill=${r.bossKilledAtSec?.toFixed(1) ?? 'none'} ttk=${r.bossTtkSec?.toFixed(1) ?? 'DNF'}s ` +
        `reg>=1=${r.reginaldHoard1PlusPct.toFixed(1)}% winGold=${Math.round(r.winAvgGoldEarned)}g lv=${r.avgLevel.toFixed(1)}`
    );
  }
}

main();
