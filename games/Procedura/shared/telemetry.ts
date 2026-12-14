import { BALANCE_PATCH_ID } from './balanceConfig.js';

export type TeamId = 'crimson' | 'cobalt';
export type HeroId =
  | 'garrik'
  | 'lyra'
  | 'vaelen'
  | 'mirella'
  | 'bedpania'
  | 'sneaksworth'
  | 'barnaby'
  | 'reginald';
export type MatchPhase = 'ACT1_LAND_GRAB' | 'ACT2_TURF_WAR' | 'ACT3_EXTRACTION' | 'FINISHED';

export { BALANCE_PATCH_ID };
export const MATCH_TELEMETRY_STORAGE_KEY = 'cota_match_telemetry_v1';

export interface MatchTelemetryReport {
  schemaVersion: 1;
  balancePatchId: string;
  commitHash: string;
  matchId: string;
  roomCode: string;
  startedAt: string; // ISO 8601
  endedAt: string; // ISO 8601
  durationSec: number;
  endReason: 'EXTRACTION' | 'TIMEOUT' | 'RESET' | 'ABORTED';
  winnerTeam: TeamId | 'draw' | null;
  tileCap: number;
  snapshots: TelemetrySnapshot[];
  events: TelemetryEvent[];
  heroes: HeroTelemetrySummary[];
  diagnostics: PacingDiagnostics;
  /** True when the match used the production `[DECK_FALLBACK]` deck instead of the requested one (Q3) */
  deckFallback?: boolean;
  /** True when discrete events were trimmed to stay under the 48KB telemetry payload budget (Q14) */
  truncated?: boolean;
  /** Count of discrete events dropped per event type when truncated (Q14) */
  droppedEventCounts?: Record<string, number>;
}

/** Sampled every 15 seconds on the authoritative server (~48 per 12m match) */
export interface TelemetrySnapshot {
  t: number; // elapsed seconds (0, 15, 30, ...)
  phase: MatchPhase;
  crimsonGold: number;
  cobaltGold: number;
  teamGoldDiff: number; // crimson - cobalt
  crimsonXp: number;
  cobaltXp: number;
  teamXpDiff: number; // crimson - cobalt
  combatTicksPct: number; // 0-100: % of 15s window players spent in combat, drafting, or contesting banners
  walkingOnlySec: number; // avg seconds per human player spent moving without combat/objective/draft interaction
  tilesPlaced: number;
  crimsonBanners: number;
  cobaltBanners: number;
  neutralTiles: number;
  avgHeroLevel: number;
  upgradesPurchased: number;
}

export type TelemetryEventType =
  | 'TILE_DRAFTED'
  | 'BANNER_CLAIMED'
  | 'BANNER_FLIPPED'
  | 'OBJECTIVE_SPAWNED'
  | 'OBJECTIVE_CONTESTED'
  | 'PVP_TAKEDOWN'
  | 'MINIBOSS_ENGAGED'
  | 'MINIBOSS_KILLED'
  | 'BOARDING_PASS_TRANSFERRED'
  | 'COLLAPSE_DEATH'
  | 'ZEPPELIN_CHANNEL_START'
  | 'ZEPPELIN_CHANNEL_INTERRUPT'
  | 'ZEPPELIN_EXTRACT_WIN'
  | 'TALENT_PICKED'
  | 'GOTCHA_CARD_PLAYED';

export interface TelemetryEvent {
  t: number; // elapsed seconds (rounded to 1 decimal)
  type: TelemetryEventType;
  actorId?: string;
  team?: TeamId;
  tileId?: string;
  meta?: Record<string, string | number | boolean | null>;
}

export interface HeroTelemetrySummary {
  playerId: string;
  heroId: HeroId;
  team: TeamId;
  isBot: boolean;
  won: boolean;
  finalLevel: number;
  totalGoldEarned: number;
  kills: number;
  deaths: number;
  assists: number;
  heroDamage: number;
  spawnerBannerDamage: number;
  damageTaken: number;
  fogDamageTaken: number;
  talentsPicked: Array<{ level: number; choice: 1 | 2; talentId: string }>;
  gotchaCardsPlayed: Record<string, number>;
  defectMetrics:
    | { hero: 'garrik'; avgCombatStacks: number; deathsAtLowStacks: number; deathsAtHighStacks: number }
    | { hero: 'lyra'; shieldDamageBlocked: number; boRevealCount: number }
    | { hero: 'vaelen'; selfBurnDamageTaken: number; coolingSalveHealed: number; accidentalSelfKills: number }
    | { hero: 'mirella'; enemyCcSecInflicted: number; selfChillSecSuffered: number }
    | { hero: 'bedpania'; allyHealingDone: number; shieldDamageBlocked: number; hiccupTriggers: number }
    | { hero: 'sneaksworth'; backstabDamage: number; bootJingleTriggers: number }
    | { hero: 'barnaby'; internDamage: number; laborStrikeTriggers: number }
    | { hero: 'reginald'; avgHoardStacks: number; luggageWaddleSec: number };
}

export interface PacingDiagnosticFlag {
  metric: string;
  actual: number | string;
  targetBand: string;
  suggestedLever: string;
}

export interface PacingDiagnostics {
  act2DeadAirPct: number;
  objectiveContestRate: number | null; // 0-100
  minute4LeaderTeam: TeamId | 'tie' | null;
  minute4LeaderWon: boolean | null;
  bannerFlipsCount: number;
  zeppelinInterruptsCount: number;
  payloadSizeBytes: number;
  flags: PacingDiagnosticFlag[];
}

export interface MatchTelemetryListItem {
  matchId: string;
  roomCode: string;
  balancePatchId: string;
  commitHash: string;
  startedAt: string;
  endedAt: string;
  durationSec: number;
  endReason: MatchTelemetryReport['endReason'];
  winnerTeam: MatchTelemetryReport['winnerTeam'];
  act2DeadAirPct: number;
  bannerFlipsCount: number;
  flagsCount: number;
}

export interface PatchTelemetryAggregateSummary {
  balancePatchId: string;
  totalMatches: number;
  completedMatches: number;
  winRatesByTeam: { crimson: number; cobalt: number; draw: number };
  avgDurationSec: number;
  avgAct2DeadAirPct: number;
  avgObjectiveContestRate: number | null;
  minute4SnowballRate: number | null;
  avgBannerFlips: number;
  avgZeppelinInterrupts: number;
  heroStats: Record<
    HeroId,
    {
      humanPicks: number;
      botPicks: number;
      humanWinRate: number | null;
      botWinRate: number | null;
      avgKills: number;
      avgDeaths: number;
      avgHeroDamage: number;
      avgSpawnerBannerDamage: number;
      defectSummary: Record<string, number>;
    }
  >;
}
