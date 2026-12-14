import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { PlayerState, TileData } from '../../../shared/protocol.js';
import {
  BALANCE_PATCH_ID,
  HeroId,
  HeroTelemetrySummary,
  MatchPhase,
  MatchTelemetryListItem,
  MatchTelemetryReport,
  PatchTelemetryAggregateSummary,
  TeamId,
  TelemetryEvent,
  TelemetryEventType,
  TelemetrySnapshot,
} from '../../../shared/telemetry.js';
import { evaluatePacingDiagnostics, TUNING_THRESHOLDS } from './diagnostics.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverRoot =
  path.basename(path.resolve(__dirname, '../../..')) === 'dist'
    ? path.resolve(__dirname, '../../../..')
    : path.resolve(__dirname, '../..');
export const TELEMETRY_MATCHES_DIR = path.resolve(serverRoot, 'data/matches');
export const SNAPSHOT_INTERVAL_SEC = 15;

function resolveCommitHash(): string {
  const envCommit = process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT;
  if (envCommit && envCommit.trim().length > 0) {
    return envCommit.trim().slice(0, 8);
  }
  try {
    return execSync('git rev-parse --short HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim() || 'dev';
  } catch {
    return 'dev';
  }
}

export const SERVER_COMMIT_HASH = resolveCommitHash();

interface HeroRuntimeTracker {
  playerId: string;
  heroId: HeroId;
  team: TeamId;
  isBot: boolean;
  lastKnownGold: number;
  totalGoldEarned: number;
  cumulativeXp: number;
  lastKnownLevel: number;
  lastKnownXp: number;
  kills: number;
  deaths: number;
  assists: number;
  heroDamage: number;
  spawnerBannerDamage: number;
  damageTaken: number;
  fogDamageTaken: number;
  talentsPicked: Array<{ level: number; choice: 1 | 2; talentId: string }>;
  gotchaCardsPlayed: Record<string, number>;
  recentAttackerTimestamps: Map<string, number>; // attackerId -> elapsedSec

  // Per-hero comedy-defect accumulators
  garrikStackWeightedSum: number;
  garrikCombatSampleSec: number;
  garrikDeathsLowStacks: number;
  garrikDeathsHighStacks: number;

  lyraShieldBlocked: number;
  lyraBoReveals: number;

  vaelenSelfBurnTaken: number;
  vaelenCoolingSalveHealed: number;
  vaelenAccidentalSelfKills: number;

  mirellaEnemyCcSec: number;
  mirellaSelfChillSec: number;
  bedpaniaAllyHealing: number;
  bedpaniaShieldBlocked: number;
  bedpaniaHiccupTriggers: number;
  sneaksworthBackstabDamage: number;
  sneaksworthBootJingles: number;
  barnabyInternDamage: number;
  barnabyLaborStrikes: number;
  reginaldHoardStackWeightedSum: number;
  reginaldWaddleSec: number;

  // 15s window activity tracking
  lastActionAtSec: number;
}

let matchCounter = 0;

export class MatchTelemetryRecorder {
  private active = false;
  private matchId = '';
  private roomCode = 'ABYS';
  private startedAtIso = '';
  private tileCap = 15;
  private nextSnapshotSec = 0;

  private readonly snapshots: TelemetrySnapshot[] = [];
  private readonly events: TelemetryEvent[] = [];
  private readonly heroTrackers = new Map<string, HeroRuntimeTracker>();
  private readonly contestedObjectiveIds = new Set<string>();
  private minibossEngagedRecorded = false;
  private deckFallback = false;

  // 15s window accumulators
  private windowTotalDt = 0;
  private windowActiveCombatDt = 0;
  private windowHumanWalkingOnlyDtSum = 0;
  private windowHumanCountMax = 0;

  public isRecording(): boolean {
    return this.active;
  }

  /** Q3: flags the match when the production deck fallback was used. */
  public setDeckFallback(used: boolean): void {
    this.deckFallback = used;
  }

  public getMatchId(): string {
    return this.matchId;
  }

  public startMatch(
    roomCode: string,
    players: Iterable<PlayerState>,
    tiles: Iterable<TileData>,
    tileCap = 15
  ): void {
    matchCounter += 1;
    this.active = true;
    this.roomCode = roomCode;
    this.startedAtIso = new Date().toISOString();
    this.matchId = `m_${Date.now()}_${roomCode.toLowerCase()}_${matchCounter}`;
    this.tileCap = tileCap;
    this.nextSnapshotSec = SNAPSHOT_INTERVAL_SEC;

    this.snapshots.length = 0;
    this.events.length = 0;
    this.heroTrackers.clear();
    this.contestedObjectiveIds.clear();
    this.minibossEngagedRecorded = false;
    this.deckFallback = false;
    this.resetWindowAccumulators();

    for (const p of players) {
      this.ensureHeroTracker(p);
    }

    // Record initial t = 0 snapshot immediately
    this.captureSnapshot(0, 'ACT1_LAND_GRAB', players, tiles);
  }

  private resetWindowAccumulators(): void {
    this.windowTotalDt = 0;
    this.windowActiveCombatDt = 0;
    this.windowHumanWalkingOnlyDtSum = 0;
    this.windowHumanCountMax = 0;
  }

  private ensureHeroTracker(p: PlayerState): HeroRuntimeTracker {
    let tr = this.heroTrackers.get(p.id);
    if (!tr) {
      tr = {
        playerId: p.id,
        heroId: p.heroClass,
        team: p.team,
        isBot: Boolean(p.isBot),
        lastKnownGold: p.gold,
        totalGoldEarned: Math.max(0, p.gold),
        cumulativeXp: Math.max(0, p.xp),
        lastKnownLevel: p.level,
        lastKnownXp: p.xp,
        kills: p.kills,
        deaths: p.deaths,
        assists: 0,
        heroDamage: 0,
        spawnerBannerDamage: 0,
        damageTaken: 0,
        fogDamageTaken: 0,
        talentsPicked: [],
        gotchaCardsPlayed: {},
        recentAttackerTimestamps: new Map(),
        garrikStackWeightedSum: 0,
        garrikCombatSampleSec: 0,
        garrikDeathsLowStacks: 0,
        garrikDeathsHighStacks: 0,
        lyraShieldBlocked: 0,
        lyraBoReveals: 0,
        vaelenSelfBurnTaken: 0,
        vaelenCoolingSalveHealed: 0,
        vaelenAccidentalSelfKills: 0,
        mirellaEnemyCcSec: 0,
        mirellaSelfChillSec: 0,
        bedpaniaAllyHealing: 0,
        bedpaniaShieldBlocked: 0,
        bedpaniaHiccupTriggers: 0,
        sneaksworthBackstabDamage: 0,
        sneaksworthBootJingles: 0,
        barnabyInternDamage: 0,
        barnabyLaborStrikes: 0,
        reginaldHoardStackWeightedSum: 0,
        reginaldWaddleSec: 0,
        lastActionAtSec: -10,
      };
      this.heroTrackers.set(p.id, tr);
    } else {
      tr.heroId = p.heroClass;
      tr.team = p.team;
      tr.isBot = Boolean(p.isBot);
      if (p.gold > tr.lastKnownGold) {
        tr.totalGoldEarned += p.gold - tr.lastKnownGold;
      }
      tr.lastKnownGold = p.gold;

      if (p.level > tr.lastKnownLevel) {
        tr.cumulativeXp += Math.max(20, p.xp + 90 * (p.level - tr.lastKnownLevel));
      } else if (p.xp > tr.lastKnownXp) {
        tr.cumulativeXp += p.xp - tr.lastKnownXp;
      }
      tr.lastKnownLevel = p.level;
      tr.lastKnownXp = p.xp;
      tr.kills = p.kills;
      tr.deaths = p.deaths;
    }
    return tr;
  }

  public markPlayerCombatInteraction(playerId: string, elapsedSec: number): void {
    const tr = this.heroTrackers.get(playerId);
    if (tr) {
      tr.lastActionAtSec = elapsedSec;
    }
  }

  public recordTick(params: {
    dt: number;
    elapsedSec: number;
    phase: MatchPhase;
    players: Iterable<PlayerState>;
    tiles: Iterable<TileData>;
    zeppelinChannelHeroId: string | null;
    activeWaystoneChannelPlayerId: string | null;
  }): void {
    if (!this.active) return;
    const {
      dt,
      elapsedSec,
      phase,
      players,
      tiles,
      zeppelinChannelHeroId,
      activeWaystoneChannelPlayerId,
    } = params;

    const clampedDt = Math.max(0, Math.min(1.0, dt));
    const playerArr = Array.from(players);

    let anyPlayerInActiveEngagement = false;
    let humanCount = 0;
    let humanWalkingOnlyThisTick = 0;

    for (const p of playerArr) {
      const tr = this.ensureHeroTracker(p);

      // Brrr-gitta Self-Chill duration accumulator
      if (p.heroClass === 'mirella' && (p.selfChillTimer ?? 0) > 0 && p.respawnTimer <= 0) {
        tr.mirellaSelfChillSec += clampedDt;
      }

      const recentlyInCombat = elapsedSec - tr.lastActionAtSec <= 2.5;
      const isInteracting =
        Boolean(p.isPlacingTile) ||
        Boolean(p.pendingDraft) ||
        zeppelinChannelHeroId === p.id ||
        activeWaystoneChannelPlayerId === p.id;

      // Barney average stacks during active combat or when surrounded
      if (p.heroClass === 'garrik' && p.respawnTimer <= 0 && (recentlyInCombat || p.armorStacks > 0)) {
        tr.garrikStackWeightedSum += p.armorStacks * clampedDt;
        tr.garrikCombatSampleSec += clampedDt;
      }

      if (recentlyInCombat || isInteracting) {
        anyPlayerInActiveEngagement = true;
      }

      if (!p.isBot) {
        humanCount += 1;
        const speedSq = p.vx * p.vx + p.vz * p.vz;
        const isMoving = speedSq > 0.25 || p.animState === 'run';
        if (isMoving && !recentlyInCombat && !isInteracting && p.respawnTimer <= 0) {
          humanWalkingOnlyThisTick += clampedDt;
        }
      }
    }

    this.windowTotalDt += clampedDt;
    if (anyPlayerInActiveEngagement) {
      this.windowActiveCombatDt += clampedDt;
    }
    if (humanCount > 0) {
      this.windowHumanCountMax = Math.max(this.windowHumanCountMax, humanCount);
      this.windowHumanWalkingOnlyDtSum += humanWalkingOnlyThisTick / humanCount;
    }

    while (elapsedSec >= this.nextSnapshotSec) {
      this.captureSnapshot(this.nextSnapshotSec, phase, playerArr, tiles);
      this.nextSnapshotSec += SNAPSHOT_INTERVAL_SEC;
    }
  }

  private captureSnapshot(
    tSec: number,
    phase: MatchPhase,
    players: Iterable<PlayerState>,
    tiles: Iterable<TileData>
  ): void {
    const playerArr = Array.from(players);
    const tileArr = Array.from(tiles);

    let crimsonGold = 0;
    let cobaltGold = 0;
    let crimsonXp = 0;
    let cobaltXp = 0;
    let levelSum = 0;
    let upgradesPurchased = 0;

    for (const p of playerArr) {
      const tr = this.ensureHeroTracker(p);
      if (p.team === 'crimson') {
        crimsonGold += tr.totalGoldEarned;
        crimsonXp += tr.cumulativeXp;
      } else {
        cobaltGold += tr.totalGoldEarned;
        cobaltXp += tr.cumulativeXp;
      }
      levelSum += p.level;
      upgradesPurchased +=
        p.upgrades.damageTier + p.upgrades.maxHpTier + p.upgrades.speedTier;
    }

    let crimsonBanners = 0;
    let cobaltBanners = 0;
    let neutralTiles = 0;
    for (const tile of tileArr) {
      if (tile.owner === 'crimson') crimsonBanners += 1;
      else if (tile.owner === 'cobalt') cobaltBanners += 1;
      else neutralTiles += 1;
    }

    const combatTicksPct =
      this.windowTotalDt > 0
        ? Number(
            Math.max(0, Math.min(100, (this.windowActiveCombatDt / this.windowTotalDt) * 100)).toFixed(1)
          )
        : 0;

    const walkingOnlySec = Number(
      Math.max(0, Math.min(SNAPSHOT_INTERVAL_SEC, this.windowHumanWalkingOnlyDtSum)).toFixed(2)
    );

    this.snapshots.push({
      t: Math.round(tSec),
      phase,
      crimsonGold: Math.round(crimsonGold),
      cobaltGold: Math.round(cobaltGold),
      teamGoldDiff: Math.round(crimsonGold - cobaltGold),
      crimsonXp: Math.round(crimsonXp),
      cobaltXp: Math.round(cobaltXp),
      teamXpDiff: Math.round(crimsonXp - cobaltXp),
      combatTicksPct,
      walkingOnlySec,
      tilesPlaced: tileArr.length,
      crimsonBanners,
      cobaltBanners,
      neutralTiles,
      avgHeroLevel:
        playerArr.length > 0 ? Number((levelSum / playerArr.length).toFixed(2)) : 1,
      upgradesPurchased,
    });

    this.resetWindowAccumulators();
  }

  public recordEvent(
    elapsedSec: number,
    type: TelemetryEventType,
    actorId?: string,
    team?: TeamId,
    tileId?: string,
    meta?: Record<string, string | number | boolean | null>
  ): void {
    if (!this.active) return;
    if (actorId) {
      this.markPlayerCombatInteraction(actorId, elapsedSec);
    }
    const ev: TelemetryEvent = {
      t: Number(Math.max(0, elapsedSec).toFixed(1)),
      type,
    };
    if (actorId !== undefined) ev.actorId = actorId;
    if (team !== undefined) ev.team = team;
    if (tileId !== undefined) ev.tileId = tileId;
    if (meta !== undefined && Object.keys(meta).length > 0) ev.meta = meta;
    this.events.push(ev);
  }

  public recordHeroDamageDealt(
    attacker: PlayerState,
    elapsedSec: number,
    targetKind: 'hero' | 'spawner_banner' | 'enemy' | 'miniboss' | 'objective',
    amount: number,
    meta?: { objectiveId?: string; bothTeamsDamagedObjective?: boolean }
  ): void {
    if (!this.active || amount <= 0) return;
    const tr = this.ensureHeroTracker(attacker);
    tr.lastActionAtSec = elapsedSec;

    if (targetKind === 'hero') {
      tr.heroDamage += Math.round(amount);
    } else if (targetKind === 'spawner_banner') {
      tr.spawnerBannerDamage += Math.round(amount);
    } else if (targetKind === 'miniboss') {
      if (!this.minibossEngagedRecorded) {
        this.minibossEngagedRecorded = true;
        this.recordEvent(elapsedSec, 'MINIBOSS_ENGAGED', attacker.id, attacker.team);
      }
    } else if (targetKind === 'objective' && meta?.objectiveId) {
      if (
        meta.bothTeamsDamagedObjective &&
        !this.contestedObjectiveIds.has(meta.objectiveId)
      ) {
        this.contestedObjectiveIds.add(meta.objectiveId);
        this.recordEvent(elapsedSec, 'OBJECTIVE_CONTESTED', attacker.id, attacker.team, undefined, {
          objectiveId: meta.objectiveId,
        });
      }
    }
  }

  public recordHeroDamageTaken(params: {
    victim: PlayerState;
    elapsedSec: number;
    finalDamage: number;
    shieldBlockedDamage: number;
    source: 'enemy' | 'fog' | 'self_burn';
    attacker?: PlayerState;
    isCollapseTile?: boolean;
  }): void {
    if (!this.active) return;
    const {
      victim,
      elapsedSec,
      finalDamage,
      shieldBlockedDamage,
      source,
      attacker,
      isCollapseTile,
    } = params;

    const tr = this.ensureHeroTracker(victim);
    tr.lastActionAtSec = elapsedSec;
    tr.damageTaken += Math.max(0, Math.round(finalDamage));

    if (source === 'fog') {
      tr.fogDamageTaken += Math.max(0, Math.round(finalDamage));
    } else if (source === 'self_burn' && victim.heroClass === 'vaelen') {
      tr.vaelenSelfBurnTaken += Math.max(0, Math.round(finalDamage));
    }

    if (victim.heroClass === 'lyra' && shieldBlockedDamage > 0) {
      tr.lyraShieldBlocked += Math.round(shieldBlockedDamage);
    }

    if (attacker && attacker.id !== victim.id && attacker.team !== victim.team) {
      tr.recentAttackerTimestamps.set(attacker.id, elapsedSec);
      this.recordHeroDamageDealt(attacker, elapsedSec, 'hero', finalDamage);
    }

    if (victim.hp <= 0) {
      // Hero died on this damage tick!
      if (victim.heroClass === 'garrik') {
        if (victim.armorStacks <= 1) {
          tr.garrikDeathsLowStacks += 1;
        } else if (victim.armorStacks >= 3) {
          tr.garrikDeathsHighStacks += 1;
        }
      }

      if (source === 'self_burn' && victim.heroClass === 'vaelen') {
        tr.vaelenAccidentalSelfKills += 1;
      }

      if (source === 'fog' && isCollapseTile) {
        this.recordEvent(elapsedSec, 'COLLAPSE_DEATH', victim.id, victim.team);
      }

      if (attacker && attacker.team !== victim.team) {
        // Credit assists to other enemies who damaged victim within last 10s
        let assistCount = 0;
        for (const [otherAttackerId, hitSec] of tr.recentAttackerTimestamps.entries()) {
          if (otherAttackerId !== attacker.id && elapsedSec - hitSec <= 10.0) {
            const assistTr = this.heroTrackers.get(otherAttackerId);
            if (assistTr && assistTr.team === attacker.team) {
              assistTr.assists += 1;
              assistCount += 1;
            }
          }
        }
        this.recordEvent(elapsedSec, 'PVP_TAKEDOWN', attacker.id, attacker.team, undefined, {
          victimId: victim.id,
          victimHero: victim.heroClass,
          assists: assistCount,
        });
      }
      tr.recentAttackerTimestamps.clear();
    }
  }

  public recordVaelenSalveHeal(playerId: string, elapsedSec: number, healedAmount: number): void {
    if (!this.active || healedAmount <= 0) return;
    const tr = this.heroTrackers.get(playerId);
    if (tr) {
      tr.lastActionAtSec = elapsedSec;
      tr.vaelenCoolingSalveHealed += Math.round(healedAmount);
    }
  }

  public recordLyraBoReveal(playerId: string, elapsedSec: number, targetsCount = 1): void {
    if (!this.active || targetsCount <= 0) return;
    const tr = this.heroTrackers.get(playerId);
    if (tr) {
      tr.lastActionAtSec = elapsedSec;
      tr.lyraBoReveals += targetsCount;
    }
  }

  public recordMirellaCcInflicted(playerId: string, elapsedSec: number, ccDurationSec: number): void {
    if (!this.active || ccDurationSec <= 0) return;
    const tr = this.heroTrackers.get(playerId);
    if (tr) {
      tr.lastActionAtSec = elapsedSec;
      tr.mirellaEnemyCcSec += ccDurationSec;
    }
  }

  public recordBedpaniaAllyHeal(playerId: string, elapsedSec: number, amount: number): void {
    if (!this.active || amount <= 0) return;
    const tr = this.heroTrackers.get(playerId);
    if (tr) {
      tr.lastActionAtSec = elapsedSec;
      tr.bedpaniaAllyHealing += amount;
    }
  }

  public recordBedpaniaHiccup(playerId: string, elapsedSec: number): void {
    if (!this.active) return;
    const tr = this.heroTrackers.get(playerId);
    if (tr) {
      tr.lastActionAtSec = elapsedSec;
      tr.bedpaniaHiccupTriggers += 1;
    }
  }

  public recordSneaksworthBackstab(playerId: string, elapsedSec: number, damage: number): void {
    if (!this.active || damage <= 0) return;
    const tr = this.heroTrackers.get(playerId);
    if (tr) {
      tr.lastActionAtSec = elapsedSec;
      tr.sneaksworthBackstabDamage += damage;
    }
  }

  public recordSneaksworthBootJingle(playerId: string, elapsedSec: number): void {
    if (!this.active) return;
    const tr = this.heroTrackers.get(playerId);
    if (tr) {
      tr.lastActionAtSec = elapsedSec;
      tr.sneaksworthBootJingles += 1;
    }
  }

  public recordBarnabyInternDamage(playerId: string, elapsedSec: number, damage: number): void {
    if (!this.active || damage <= 0) return;
    const tr = this.heroTrackers.get(playerId);
    if (tr) {
      tr.lastActionAtSec = elapsedSec;
      tr.barnabyInternDamage += damage;
    }
  }

  public recordBarnabyLaborStrike(playerId: string, elapsedSec: number): void {
    if (!this.active) return;
    const tr = this.heroTrackers.get(playerId);
    if (tr) {
      tr.lastActionAtSec = elapsedSec;
      tr.barnabyLaborStrikes += 1;
    }
  }

  public recordReginaldWaddle(playerId: string, hoardStacks: number, dt: number): void {
    if (!this.active || dt <= 0) return;
    const tr = this.heroTrackers.get(playerId);
    if (tr) {
      tr.reginaldHoardStackWeightedSum += hoardStacks * dt;
      tr.reginaldWaddleSec += dt;
    }
  }

  public recordTalentPicked(
    elapsedSec: number,
    player: PlayerState,
    level: number,
    choice: 1 | 2,
    talentId: string
  ): void {
    if (!this.active) return;
    const tr = this.ensureHeroTracker(player);
    tr.talentsPicked.push({ level, choice, talentId });
    this.recordEvent(elapsedSec, 'TALENT_PICKED', player.id, player.team, undefined, {
      level,
      choice,
      talentId,
    });
  }

  public recordGotchaCardPlayed(
    elapsedSec: number,
    player: PlayerState,
    cardKind: string
  ): void {
    if (!this.active) return;
    const tr = this.ensureHeroTracker(player);
    tr.gotchaCardsPlayed[cardKind] = (tr.gotchaCardsPlayed[cardKind] || 0) + 1;
    this.recordEvent(elapsedSec, 'GOTCHA_CARD_PLAYED', player.id, player.team, undefined, {
      cardKind,
    });
  }

  public finalizeMatch(params: {
    endReason: MatchTelemetryReport['endReason'];
    winnerTeam: MatchTelemetryReport['winnerTeam'];
    elapsedSec: number;
    phase: MatchPhase;
    players: Iterable<PlayerState>;
    tiles: Iterable<TileData>;
  }): MatchTelemetryReport | null {
    if (!this.active) return null;
    this.active = false;

    const { endReason, winnerTeam, elapsedSec, phase, players, tiles } = params;
    const playerArr = Array.from(players);
    const tileArr = Array.from(tiles);

    // Ensure final player stats are synced
    for (const p of playerArr) {
      this.ensureHeroTracker(p);
    }

    // Capture a final snapshot if > 3s since last snapshot
    const lastSnap = this.snapshots[this.snapshots.length - 1];
    if (!lastSnap || elapsedSec - lastSnap.t >= 3) {
      this.captureSnapshot(Math.round(elapsedSec), phase, playerArr, tileArr);
    }

    const heroes: HeroTelemetrySummary[] = Array.from(this.heroTrackers.values()).map((tr) => {
      const latestPlayer = playerArr.find((p) => p.id === tr.playerId);
      const finalLevel = latestPlayer ? latestPlayer.level : tr.lastKnownLevel;
      const kills = latestPlayer ? latestPlayer.kills : tr.kills;
      const deaths = latestPlayer ? latestPlayer.deaths : tr.deaths;
      const won = winnerTeam === tr.team;

      let defectMetrics: HeroTelemetrySummary['defectMetrics'];
      if (tr.heroId === 'garrik') {
        const avgStacks =
          tr.garrikCombatSampleSec > 0
            ? Number((tr.garrikStackWeightedSum / tr.garrikCombatSampleSec).toFixed(2))
            : 0;
        defectMetrics = {
          hero: 'garrik',
          avgCombatStacks: avgStacks,
          deathsAtLowStacks: tr.garrikDeathsLowStacks,
          deathsAtHighStacks: tr.garrikDeathsHighStacks,
        };
      } else if (tr.heroId === 'lyra') {
        defectMetrics = {
          hero: 'lyra',
          shieldDamageBlocked: Math.round(tr.lyraShieldBlocked),
          boRevealCount: tr.lyraBoReveals,
        };
      } else if (tr.heroId === 'vaelen') {
        defectMetrics = {
          hero: 'vaelen',
          selfBurnDamageTaken: Math.round(tr.vaelenSelfBurnTaken),
          coolingSalveHealed: Math.round(tr.vaelenCoolingSalveHealed),
          accidentalSelfKills: tr.vaelenAccidentalSelfKills,
        };
      } else if (tr.heroId === 'mirella') {
        defectMetrics = {
          hero: 'mirella',
          enemyCcSecInflicted: Number(tr.mirellaEnemyCcSec.toFixed(1)),
          selfChillSecSuffered: Number(tr.mirellaSelfChillSec.toFixed(1)),
        };
      } else if (tr.heroId === 'bedpania') {
        defectMetrics = {
          hero: 'bedpania',
          allyHealingDone: Math.round(tr.bedpaniaAllyHealing),
          shieldDamageBlocked: Math.round(tr.bedpaniaShieldBlocked),
          hiccupTriggers: tr.bedpaniaHiccupTriggers,
        };
      } else if (tr.heroId === 'sneaksworth') {
        defectMetrics = {
          hero: 'sneaksworth',
          backstabDamage: Math.round(tr.sneaksworthBackstabDamage),
          bootJingleTriggers: tr.sneaksworthBootJingles,
        };
      } else if (tr.heroId === 'barnaby') {
        defectMetrics = {
          hero: 'barnaby',
          internDamage: Math.round(tr.barnabyInternDamage),
          laborStrikeTriggers: tr.barnabyLaborStrikes,
        };
      } else {
        defectMetrics = {
          hero: 'reginald',
          avgHoardStacks:
            tr.reginaldWaddleSec > 0
              ? Number((tr.reginaldHoardStackWeightedSum / tr.reginaldWaddleSec).toFixed(2))
              : 0,
          luggageWaddleSec: Number(tr.reginaldWaddleSec.toFixed(1)),
        };
      }

      return {
        playerId: tr.playerId,
        heroId: tr.heroId,
        team: tr.team,
        isBot: tr.isBot,
        won,
        finalLevel,
        totalGoldEarned: Math.round(tr.totalGoldEarned),
        kills,
        deaths,
        assists: tr.assists,
        heroDamage: Math.round(tr.heroDamage),
        spawnerBannerDamage: Math.round(tr.spawnerBannerDamage),
        damageTaken: Math.round(tr.damageTaken),
        fogDamageTaken: Math.round(tr.fogDamageTaken),
        talentsPicked: [...tr.talentsPicked],
        gotchaCardsPlayed: { ...tr.gotchaCardsPlayed },
        defectMetrics,
      };
    });

    const durationSec = Number(Math.max(0, elapsedSec).toFixed(1));
    const endedAt = new Date().toISOString();
    const diagnostics = evaluatePacingDiagnostics({
      durationSec,
      endReason,
      winnerTeam,
      snapshots: this.snapshots,
      events: this.events,
      heroes,
    });

    const report: MatchTelemetryReport = {
      schemaVersion: 1,
      balancePatchId: BALANCE_PATCH_ID,
      commitHash: SERVER_COMMIT_HASH,
      matchId: this.matchId,
      roomCode: this.roomCode,
      startedAt: this.startedAtIso || endedAt,
      endedAt,
      durationSec,
      endReason,
      winnerTeam,
      tileCap: this.tileCap,
      snapshots: [...this.snapshots],
      events: [...this.events],
      heroes,
      diagnostics,
      ...(this.deckFallback ? { deckFallback: true } : {}),
    };

    const TELEMETRY_PAYLOAD_CAP_BYTES = 48 * 1024;
    const DROP_PRIORITY_TIERS: readonly TelemetryEvent['type'][][] = [
      ['GOTCHA_CARD_PLAYED', 'TALENT_PICKED', 'TILE_DRAFTED'],
      [
        'COLLAPSE_DEATH',
        'BOARDING_PASS_TRANSFERRED',
        'ZEPPELIN_CHANNEL_START',
        'ZEPPELIN_CHANNEL_INTERRUPT',
      ],
      [
        'BANNER_CLAIMED',
        'BANNER_FLIPPED',
        'OBJECTIVE_SPAWNED',
        'OBJECTIVE_CONTESTED',
        'MINIBOSS_ENGAGED',
        'MINIBOSS_KILLED',
        'PVP_TAKEDOWN',
        'ZEPPELIN_EXTRACT_WIN',
      ],
    ];

    let payloadSizeBytes = Buffer.byteLength(JSON.stringify(report), 'utf8');
    if (payloadSizeBytes > TELEMETRY_PAYLOAD_CAP_BYTES) {
      const droppedEventCounts: Record<string, number> = {};
      for (const tier of DROP_PRIORITY_TIERS) {
        const tierSet = new Set<string>(tier);
        while (payloadSizeBytes > TELEMETRY_PAYLOAD_CAP_BYTES) {
          let dropIdx = -1;
          for (let i = 0; i < report.events.length; i++) {
            if (tierSet.has(report.events[i].type)) {
              dropIdx = i;
              break;
            }
          }
          if (dropIdx === -1) break;
          const [removed] = report.events.splice(dropIdx, 1);
          droppedEventCounts[removed.type] = (droppedEventCounts[removed.type] ?? 0) + 1;
          report.truncated = true;
          report.droppedEventCounts = droppedEventCounts;
          payloadSizeBytes = Buffer.byteLength(JSON.stringify(report), 'utf8');
        }
        if (payloadSizeBytes <= TELEMETRY_PAYLOAD_CAP_BYTES) break;
      }

      // Catch-all if any unexpected event type remains while still > 48KB
      while (payloadSizeBytes > TELEMETRY_PAYLOAD_CAP_BYTES && report.events.length > 0) {
        const removed = report.events.shift()!;
        droppedEventCounts[removed.type] = (droppedEventCounts[removed.type] ?? 0) + 1;
        report.truncated = true;
        report.droppedEventCounts = droppedEventCounts;
        payloadSizeBytes = Buffer.byteLength(JSON.stringify(report), 'utf8');
      }

      // Last-resort summary-only fallback only if snapshots alone push past 48KB
      if (payloadSizeBytes > TELEMETRY_PAYLOAD_CAP_BYTES && report.snapshots.length > 0) {
        report.snapshots = [];
        report.truncated = true;
        report.droppedEventCounts = droppedEventCounts;
        payloadSizeBytes = Buffer.byteLength(JSON.stringify(report), 'utf8');
      }
    }

    report.diagnostics.payloadSizeBytes = payloadSizeBytes;

    if (payloadSizeBytes > TUNING_THRESHOLDS.payloadSizeBytes.max) {
      report.diagnostics.flags.push({
        metric: 'payloadSizeBytes',
        actual: payloadSizeBytes,
        targetBand: TUNING_THRESHOLDS.payloadSizeBytes.label,
        suggestedLever: 'Prune verbose event metadata or increase snapshot sampling interval',
      });
    }

    if (report.durationSec >= 30 && report.endReason !== 'ABORTED' && report.endReason !== 'RESET') {
      TelemetryRepository.getInstance().saveReport(report);
    }
    return report;
  }
}

export class TelemetryRepository {
  private static instance: TelemetryRepository | null = null;
  private static readonly MAX_STORED_REPORTS = 50;
  private readonly reports = new Map<string, MatchTelemetryReport>();
  private readonly pendingWrites = new Set<Promise<void>>();
  private diskHydrated = false;

  public static getInstance(): TelemetryRepository {
    if (!TelemetryRepository.instance) {
      TelemetryRepository.instance = new TelemetryRepository();
    }
    return TelemetryRepository.instance;
  }

  public async flushWrites(): Promise<void> {
    if (this.pendingWrites.size === 0) return;
    await Promise.all(Array.from(this.pendingWrites));
  }

  private enforceRingBuffer(): void {
    while (this.reports.size > TelemetryRepository.MAX_STORED_REPORTS) {
      let oldestId: string | null = null;
      let oldestEndedAt = '';
      for (const [id, r] of this.reports.entries()) {
        if (oldestId === null || r.endedAt < oldestEndedAt) {
          oldestId = id;
          oldestEndedAt = r.endedAt;
        }
      }
      if (oldestId !== null) {
        this.reports.delete(oldestId);
      } else {
        break;
      }
    }
  }

  private hydrateFromDiskOnce(): void {
    if (this.diskHydrated) return;
    this.diskHydrated = true;
    try {
      fs.mkdirSync(TELEMETRY_MATCHES_DIR, { recursive: true });
      const files = fs
        .readdirSync(TELEMETRY_MATCHES_DIR)
        .filter((f) => f.endsWith('.json'));
      for (const file of files) {
        try {
          const raw = fs.readFileSync(path.join(TELEMETRY_MATCHES_DIR, file), 'utf8');
          const parsed = JSON.parse(raw) as MatchTelemetryReport;
          if (parsed && parsed.schemaVersion === 1 && parsed.matchId) {
            this.reports.set(parsed.matchId, parsed);
          }
        } catch {
          // Ignore malformed file
        }
      }
      this.enforceRingBuffer();
    } catch {
      // Ignore directory access issues
    }
  }

  public saveReport(report: MatchTelemetryReport): void {
    if (report.durationSec < 30 || report.endReason === 'ABORTED' || report.endReason === 'RESET') {
      return;
    }
    this.hydrateFromDiskOnce();
    this.reports.set(report.matchId, report);
    this.enforceRingBuffer();

    const compactLine = JSON.stringify(report);
    // 1. Emit single parseable stdout log line for Render log drains (suppressed during unit tests unless opted in)
    if (process.env.NODE_ENV !== 'test' || process.env.LOG_MATCH_TELEMETRY === '1') {
      console.log(`[MATCH_TELEMETRY] ${compactLine}`);
    }

    // 2. Async write formatted JSON file to server/data/matches/<matchId>.json
    const filePath = path.join(TELEMETRY_MATCHES_DIR, `${report.matchId}.json`);
    const writePromise = fs.promises
      .mkdir(TELEMETRY_MATCHES_DIR, { recursive: true })
      .then(() => fs.promises.writeFile(filePath, JSON.stringify(report, null, 2), 'utf8'))
      .catch((err) => {
        console.warn('[TelemetryRepository] Could not write match file to disk:', err);
      })
      .finally(() => {
        this.pendingWrites.delete(writePromise);
      });
    this.pendingWrites.add(writePromise);
  }

  public getMatch(matchId: string): MatchTelemetryReport | undefined {
    this.hydrateFromDiskOnce();
    return this.reports.get(matchId);
  }

  public listMatches(limit = 50, patchFilter?: string): MatchTelemetryListItem[] {
    this.hydrateFromDiskOnce();
    const all = Array.from(this.reports.values())
      .filter((r) => !patchFilter || r.balancePatchId === patchFilter)
      .sort((a, b) => b.endedAt.localeCompare(a.endedAt))
      .slice(0, limit);

    return all.map((r) => ({
      matchId: r.matchId,
      roomCode: r.roomCode,
      balancePatchId: r.balancePatchId,
      commitHash: r.commitHash,
      startedAt: r.startedAt,
      endedAt: r.endedAt,
      durationSec: r.durationSec,
      endReason: r.endReason,
      winnerTeam: r.winnerTeam,
      act2DeadAirPct: r.diagnostics.act2DeadAirPct,
      bannerFlipsCount: r.diagnostics.bannerFlipsCount,
      flagsCount: r.diagnostics.flags.length,
    }));
  }

  public getAggregateSummary(patchId = BALANCE_PATCH_ID): PatchTelemetryAggregateSummary {
    this.hydrateFromDiskOnce();
    const matching = Array.from(this.reports.values()).filter(
      (r) => !patchId || r.balancePatchId === patchId
    );
    const completed = matching.filter(
      (r) => r.endReason === 'EXTRACTION' || r.endReason === 'TIMEOUT'
    );
    const pool = completed.length > 0 ? completed : matching;

    let crimsonWins = 0;
    let cobaltWins = 0;
    let draws = 0;
    let durationSum = 0;
    let deadAirSum = 0;
    let contestRateSum = 0;
    let contestRateCount = 0;
    let min4LeaderWins = 0;
    let min4LeaderTotal = 0;
    let bannerFlipsSum = 0;
    let zepInterruptsSum = 0;

    for (const r of pool) {
      if (r.winnerTeam === 'crimson') crimsonWins += 1;
      else if (r.winnerTeam === 'cobalt') cobaltWins += 1;
      else draws += 1;

      durationSum += r.durationSec;
      deadAirSum += r.diagnostics.act2DeadAirPct;
      if (r.diagnostics.objectiveContestRate !== null) {
        contestRateSum += r.diagnostics.objectiveContestRate;
        contestRateCount += 1;
      }
      if (r.diagnostics.minute4LeaderWon !== null) {
        min4LeaderTotal += 1;
        if (r.diagnostics.minute4LeaderWon) min4LeaderWins += 1;
      }
      bannerFlipsSum += r.diagnostics.bannerFlipsCount;
      zepInterruptsSum += r.diagnostics.zeppelinInterruptsCount;
    }

    const n = Math.max(1, pool.length);
    const heroIds: HeroId[] = [
      'garrik',
      'lyra',
      'vaelen',
      'mirella',
      'bedpania',
      'sneaksworth',
      'barnaby',
      'reginald',
    ];
    const heroStats = {} as PatchTelemetryAggregateSummary['heroStats'];

    for (const hId of heroIds) {
      const entries = pool.flatMap((r) => r.heroes.filter((h) => h.heroId === hId));
      const humans = entries.filter((h) => !h.isBot);
      const bots = entries.filter((h) => h.isBot);
      const totalH = Math.max(1, entries.length);

      const defectSummary: Record<string, number> = {};
      if (hId === 'garrik') {
        defectSummary.avgCombatStacks = Number(
          (
            entries.reduce(
              (acc, e) =>
                acc + (e.defectMetrics.hero === 'garrik' ? e.defectMetrics.avgCombatStacks : 0),
              0
            ) / totalH
          ).toFixed(2)
        );
        defectSummary.totalLowStackDeaths = entries.reduce(
          (acc, e) =>
            acc + (e.defectMetrics.hero === 'garrik' ? e.defectMetrics.deathsAtLowStacks : 0),
          0
        );
      } else if (hId === 'lyra') {
        defectSummary.avgShieldDamageBlocked = Math.round(
          entries.reduce(
            (acc, e) =>
              acc + (e.defectMetrics.hero === 'lyra' ? e.defectMetrics.shieldDamageBlocked : 0),
            0
          ) / totalH
        );
        defectSummary.avgBoRevealCount = Number(
          (
            entries.reduce(
              (acc, e) =>
                acc + (e.defectMetrics.hero === 'lyra' ? e.defectMetrics.boRevealCount : 0),
              0
            ) / totalH
          ).toFixed(1)
        );
      } else if (hId === 'vaelen') {
        defectSummary.avgSelfBurnDamageTaken = Math.round(
          entries.reduce(
            (acc, e) =>
              acc + (e.defectMetrics.hero === 'vaelen' ? e.defectMetrics.selfBurnDamageTaken : 0),
            0
          ) / totalH
        );
        defectSummary.avgCoolingSalveHealed = Math.round(
          entries.reduce(
            (acc, e) =>
              acc + (e.defectMetrics.hero === 'vaelen' ? e.defectMetrics.coolingSalveHealed : 0),
            0
          ) / totalH
        );
        defectSummary.totalAccidentalSelfKills = entries.reduce(
          (acc, e) =>
            acc + (e.defectMetrics.hero === 'vaelen' ? e.defectMetrics.accidentalSelfKills : 0),
          0
        );
      } else if (hId === 'mirella') {
        defectSummary.avgEnemyCcSecInflicted = Number(
          (
            entries.reduce(
              (acc, e) =>
                acc + (e.defectMetrics.hero === 'mirella' ? e.defectMetrics.enemyCcSecInflicted : 0),
              0
            ) / totalH
          ).toFixed(1)
        );
        defectSummary.avgSelfChillSecSuffered = Number(
          (
            entries.reduce(
              (acc, e) =>
                acc + (e.defectMetrics.hero === 'mirella' ? e.defectMetrics.selfChillSecSuffered : 0),
              0
            ) / totalH
          ).toFixed(1)
        );
      } else if (hId === 'bedpania') {
        defectSummary.avgAllyHealingDone = Math.round(
          entries.reduce(
            (acc, e) =>
              acc + (e.defectMetrics.hero === 'bedpania' ? e.defectMetrics.allyHealingDone : 0),
            0
          ) / totalH
        );
        defectSummary.avgHiccupTriggers = Number(
          (
            entries.reduce(
              (acc, e) =>
                acc + (e.defectMetrics.hero === 'bedpania' ? e.defectMetrics.hiccupTriggers : 0),
              0
            ) / totalH
          ).toFixed(1)
        );
      } else if (hId === 'sneaksworth') {
        defectSummary.avgBackstabDamage = Math.round(
          entries.reduce(
            (acc, e) =>
              acc + (e.defectMetrics.hero === 'sneaksworth' ? e.defectMetrics.backstabDamage : 0),
            0
          ) / totalH
        );
        defectSummary.avgBootJingleTriggers = Number(
          (
            entries.reduce(
              (acc, e) =>
                acc +
                (e.defectMetrics.hero === 'sneaksworth' ? e.defectMetrics.bootJingleTriggers : 0),
              0
            ) / totalH
          ).toFixed(1)
        );
      } else if (hId === 'barnaby') {
        defectSummary.avgInternDamage = Math.round(
          entries.reduce(
            (acc, e) =>
              acc + (e.defectMetrics.hero === 'barnaby' ? e.defectMetrics.internDamage : 0),
            0
          ) / totalH
        );
        defectSummary.avgLaborStrikeTriggers = Number(
          (
            entries.reduce(
              (acc, e) =>
                acc +
                (e.defectMetrics.hero === 'barnaby' ? e.defectMetrics.laborStrikeTriggers : 0),
              0
            ) / totalH
          ).toFixed(1)
        );
      } else {
        defectSummary.avgHoardStacks = Number(
          (
            entries.reduce(
              (acc, e) =>
                acc + (e.defectMetrics.hero === 'reginald' ? e.defectMetrics.avgHoardStacks : 0),
              0
            ) / totalH
          ).toFixed(2)
        );
        defectSummary.avgLuggageWaddleSec = Number(
          (
            entries.reduce(
              (acc, e) =>
                acc + (e.defectMetrics.hero === 'reginald' ? e.defectMetrics.luggageWaddleSec : 0),
              0
            ) / totalH
          ).toFixed(1)
        );
      }

      heroStats[hId] = {
        humanPicks: humans.length,
        botPicks: bots.length,
        humanWinRate:
          humans.length > 0
            ? Number(((humans.filter((h) => h.won).length / humans.length) * 100).toFixed(1))
            : null,
        botWinRate:
          bots.length > 0
            ? Number(((bots.filter((h) => h.won).length / bots.length) * 100).toFixed(1))
            : null,
        avgKills: Number(
          (entries.reduce((acc, e) => acc + e.kills, 0) / totalH).toFixed(2)
        ),
        avgDeaths: Number(
          (entries.reduce((acc, e) => acc + e.deaths, 0) / totalH).toFixed(2)
        ),
        avgHeroDamage: Math.round(
          entries.reduce((acc, e) => acc + e.heroDamage, 0) / totalH
        ),
        avgSpawnerBannerDamage: Math.round(
          entries.reduce((acc, e) => acc + e.spawnerBannerDamage, 0) / totalH
        ),
        defectSummary,
      };
    }

    return {
      balancePatchId: patchId,
      totalMatches: matching.length,
      completedMatches: completed.length,
      winRatesByTeam: {
        crimson: pool.length > 0 ? Number(((crimsonWins / n) * 100).toFixed(1)) : 0,
        cobalt: pool.length > 0 ? Number(((cobaltWins / n) * 100).toFixed(1)) : 0,
        draw: pool.length > 0 ? Number(((draws / n) * 100).toFixed(1)) : 0,
      },
      avgDurationSec: pool.length > 0 ? Number((durationSum / n).toFixed(1)) : 0,
      avgAct2DeadAirPct: pool.length > 0 ? Number((deadAirSum / n).toFixed(1)) : 0,
      avgObjectiveContestRate:
        contestRateCount > 0 ? Number((contestRateSum / contestRateCount).toFixed(1)) : null,
      minute4SnowballRate:
        min4LeaderTotal > 0 ? Number(((min4LeaderWins / min4LeaderTotal) * 100).toFixed(1)) : null,
      avgBannerFlips: pool.length > 0 ? Number((bannerFlipsSum / n).toFixed(2)) : 0,
      avgZeppelinInterrupts: pool.length > 0 ? Number((zepInterruptsSum / n).toFixed(2)) : 0,
      heroStats,
    };
  }
}
