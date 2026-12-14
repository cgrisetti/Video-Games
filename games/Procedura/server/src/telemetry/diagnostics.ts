import type {
  HeroTelemetrySummary,
  MatchTelemetryReport,
  PacingDiagnosticFlag,
  PacingDiagnostics,
  TeamId,
  TelemetryEvent,
  TelemetrySnapshot,
} from '../../../shared/telemetry.js';

export const TUNING_THRESHOLDS = {
  act2DeadAirPct: {
    min: 15,
    max: 35,
    label: '15% - 35%',
  },
  objectiveContestRate: {
    min: 50,
    max: 100,
    label: '50% - 100%',
  },
  bannerFlipsCount: {
    min: 2,
    max: 10,
    label: '2 - 10 flips',
  },
  zeppelinInterruptsCount: {
    min: 1,
    max: 5,
    label: '1 - 5 interrupts',
  },
  payloadSizeBytes: {
    max: 48_000,
    label: '<= 48 KB',
  },
} as const;

export function evaluatePacingDiagnostics(input: {
  durationSec: number;
  endReason: MatchTelemetryReport['endReason'];
  winnerTeam: MatchTelemetryReport['winnerTeam'];
  snapshots: TelemetrySnapshot[];
  events: TelemetryEvent[];
  heroes: HeroTelemetrySummary[];
}): PacingDiagnostics {
  const { durationSec, endReason, winnerTeam, snapshots, events, heroes } = input;
  const flags: PacingDiagnosticFlag[] = [];

  // 1. Act 2 Dead Air % (100 - avg combatTicksPct across ACT2_TURF_WAR snapshots, fallback to all snapshots)
  const act2Snaps = snapshots.filter((s) => s.phase === 'ACT2_TURF_WAR');
  const activeSnaps = act2Snaps.length > 0 ? act2Snaps : snapshots;
  let act2DeadAirPct = 0;
  if (activeSnaps.length > 0) {
    const avgCombatPct =
      activeSnaps.reduce((acc, s) => acc + s.combatTicksPct, 0) / activeSnaps.length;
    act2DeadAirPct = Number(Math.max(0, Math.min(100, 100 - avgCombatPct)).toFixed(1));
  }

  if (act2Snaps.length > 0 || durationSec >= 180) {
    if (act2DeadAirPct > TUNING_THRESHOLDS.act2DeadAirPct.max) {
      flags.push({
        metric: 'act2DeadAirPct',
        actual: act2DeadAirPct,
        targetBand: TUNING_THRESHOLDS.act2DeadAirPct.label,
        suggestedLever:
          'Increase Living Lanes patrol cadence (60s -> 45s) or reduce Waystone Chest cooldown in Act 2',
      });
    } else if (act2DeadAirPct < TUNING_THRESHOLDS.act2DeadAirPct.min && activeSnaps.length >= 2) {
      flags.push({
        metric: 'act2DeadAirPct',
        actual: act2DeadAirPct,
        targetBand: TUNING_THRESHOLDS.act2DeadAirPct.label,
        suggestedLever:
          'Slightly widen camp leash distance or increase out-of-combat breathing window between patrol waves',
      });
    }
  }

  // 2. Objective Contest Rate (0 - 100 or null if no objectives spawned)
  const spawnedObjectives = events.filter((e) => e.type === 'OBJECTIVE_SPAWNED');
  const contestedObjectives = events.filter((e) => e.type === 'OBJECTIVE_CONTESTED');
  let objectiveContestRate: number | null = null;
  if (spawnedObjectives.length > 0) {
    const distinctSpawnedIds = new Set(
      spawnedObjectives.map((e, idx) => String(e.meta?.objectiveId ?? idx))
    );
    const distinctContestedIds = new Set(
      contestedObjectives.map((e, idx) => String(e.meta?.objectiveId ?? idx))
    );
    const ratio = Math.min(1, distinctContestedIds.size / Math.max(1, distinctSpawnedIds.size));
    objectiveContestRate = Number((ratio * 100).toFixed(1));

    if (objectiveContestRate < TUNING_THRESHOLDS.objectiveContestRate.min) {
      flags.push({
        metric: 'objectiveContestRate',
        actual: objectiveContestRate,
        targetBand: TUNING_THRESHOLDS.objectiveContestRate.label,
        suggestedLever:
          'Increase Contested Objective gold/buff payout or extend global telegraph to 25s',
      });
    }
  }

  // 3. Minute-4 Leader & Snowball Conversion
  let minute4LeaderTeam: TeamId | 'tie' | null = null;
  let minute4LeaderWon: boolean | null = null;

  const snapNear4m = snapshots
    .filter((s) => s.t >= 210 && s.t <= 270)
    .sort((a, b) => Math.abs(a.t - 240) - Math.abs(b.t - 240))[0];

  if (snapNear4m) {
    const compositeDiff = snapNear4m.teamGoldDiff + snapNear4m.teamXpDiff * 0.5;
    if (Math.abs(compositeDiff) < 25) {
      minute4LeaderTeam = 'tie';
      minute4LeaderWon = null;
    } else {
      minute4LeaderTeam = compositeDiff > 0 ? 'crimson' : 'cobalt';
      if (winnerTeam === 'crimson' || winnerTeam === 'cobalt') {
        minute4LeaderWon = winnerTeam === minute4LeaderTeam;
      }
    }

    if (
      minute4LeaderWon === true &&
      Math.abs(snapNear4m.teamGoldDiff) >= 350
    ) {
      flags.push({
        metric: 'minute4GoldLeadSnowball',
        actual: Math.abs(snapNear4m.teamGoldDiff),
        targetBand: '< 350g lead at 4:00',
        suggestedLever:
          'Increase Act 2 PvP shutdown bounty gold steal (30% -> 40%) or boost underdog Waystone XP catch-up',
      });
    }
  }

  // 4. Banner Flips Count
  const bannerFlipsCount = events.filter((e) => e.type === 'BANNER_FLIPPED').length;
  if (durationSec >= 180) {
    if (bannerFlipsCount < TUNING_THRESHOLDS.bannerFlipsCount.min) {
      flags.push({
        metric: 'bannerFlipsCount',
        actual: bannerFlipsCount,
        targetBand: TUNING_THRESHOLDS.bannerFlipsCount.label,
        suggestedLever: 'Reduce Iron Banner HP (260 -> 210) or turret bolt damage to encourage turf flips',
      });
    } else if (bannerFlipsCount > TUNING_THRESHOLDS.bannerFlipsCount.max) {
      flags.push({
        metric: 'bannerFlipsCount',
        actual: bannerFlipsCount,
        targetBand: TUNING_THRESHOLDS.bannerFlipsCount.label,
        suggestedLever: 'Increase Iron Banner HP or fortify newly flipped banners for 15s',
      });
    }
  }

  // 5. Zeppelin Interrupts Count
  const zeppelinInterruptsCount = events.filter(
    (e) => e.type === 'ZEPPELIN_CHANNEL_INTERRUPT'
  ).length;
  if (endReason === 'EXTRACTION' || endReason === 'TIMEOUT') {
    if (zeppelinInterruptsCount > TUNING_THRESHOLDS.zeppelinInterruptsCount.max) {
      flags.push({
        metric: 'zeppelinInterruptsCount',
        actual: zeppelinInterruptsCount,
        targetBand: TUNING_THRESHOLDS.zeppelinInterruptsCount.label,
        suggestedLever:
          'Shorten base Zeppelin channel duration (5.0s -> 4.2s) or grant 25% damage-threshold interrupt armor',
      });
    }
  }

  // 6. Hero Comedy-Defect Risk/Reward Checks
  for (const h of heroes) {
    if (h.defectMetrics.hero === 'vaelen') {
      if (h.defectMetrics.accidentalSelfKills >= 1) {
        flags.push({
          metric: `vaelen.accidentalSelfKills (${h.isBot ? 'bot' : 'human'})`,
          actual: h.defectMetrics.accidentalSelfKills,
          targetBand: '0 accidental self-kills',
          suggestedLever:
            'Reduce Abuelo 3-stack Self-Burn tick damage (8 -> 6 HP/s) or lower Cooling Salve cooldown (8s -> 6.5s)',
        });
      }
    } else if (h.defectMetrics.hero === 'garrik') {
      if (
        h.defectMetrics.deathsAtLowStacks >= 2 &&
        h.defectMetrics.deathsAtLowStacks > h.defectMetrics.deathsAtHighStacks
      ) {
        flags.push({
          metric: `garrik.deathsAtLowStacks (${h.isBot ? 'bot' : 'human'})`,
          actual: h.defectMetrics.deathsAtLowStacks,
          targetBand: '<= 1 low-stack hubris death',
          suggestedLever:
            'Soften Barney 0-stack baseArmor penalty (-15% -> -10%) or widen Resilience detection radius (6m -> 7m)',
        });
      }
    } else if (h.defectMetrics.hero === 'mirella') {
      if (
        h.defectMetrics.selfChillSecSuffered > 25 &&
        h.defectMetrics.selfChillSecSuffered > h.defectMetrics.enemyCcSecInflicted * 1.25
      ) {
        flags.push({
          metric: `mirella.selfChillSecSuffered (${h.isBot ? 'bot' : 'human'})`,
          actual: Number(h.defectMetrics.selfChillSecSuffered.toFixed(1)),
          targetBand: '<= enemyCcSecInflicted',
          suggestedLever:
            'Reduce Brrr-gitta self-chill duration after heavy casts or increase Frost Ring freeze duration',
        });
      }
    }
  }

  return {
    act2DeadAirPct,
    objectiveContestRate,
    minute4LeaderTeam,
    minute4LeaderWon,
    bannerFlipsCount,
    zeppelinInterruptsCount,
    payloadSizeBytes: 0, // Populated after full report JSON serialization
    flags,
  };
}
