/**
 * Commentary booth cue director (one per GameRoom).
 *
 * GameRoom calls one `on...` method per event (each a single line there) plus `tick()` once per
 * server tick. The director decides which booth category fits, applies per-recipient cooldowns
 * and scoping, and sends a tiny `narrator_cue` packet (no audio) to each human who should hear it.
 * Bots never receive cues.
 */
import type {
  DeathCause,
  DeckThemeId,
  HeroId,
  ObjectiveKind,
  PlayerState,
  TeamId,
  WorldBossId,
} from '../../../shared/protocol.js';
import {
  DECK_MATCH_START_CATEGORY,
  PLACECRAFT_NARRATOR_DEFAULTS,
  type BoothSpeaker,
  type NarratorCategory,
  type NarratorCuePacket,
  type NarratorPriority,
  type NarratorScope,
} from '../../../shared/narratorTypes.js';
import {
  resolveCardDiscoveryCue,
  resolveCardSpecialist,
} from '../../../shared/decks/specialEnemies.js';
import { getWorldBossById } from '../../../shared/worldBosses.js';
import {
  ACT2_START_SEC,
  ACT2_WARNING_SEC,
  ACT3_START_SEC,
  ACT3_TELEGRAPH_SEC,
  MATCH_HARD_CAP_SEC,
  OBJECTIVE_TELEGRAPH_SEC,
  OBJECTIVE_TIMES,
  ONE_MINUTE_WARNING_SEC,
} from '../../../shared/balance/pacing.js';

/** The slice of PlayerState the director reads */
export type NarratorHero = Pick<
  PlayerState,
  'id' | 'team' | 'heroClass' | 'isBot' | 'x' | 'z' | 'respawnTimer' | 'extracted' | 'armorStacks' | 'selfBurnStacks'
>;

export type MatchWinReason = 'extraction' | 'score_timeout';
export type ClutchSaveKind = 'phoenix_poncho' | 'emergency_ward' | 'barney_undying';

export interface ObjectiveCompletionInfo {
  winningTeam: TeamId;
  damageByTeam: Record<TeamId, number>;
}

export interface ObjectiveDamageSplit {
  bothTeamsDamaged: boolean;
  crimsonPct: number;
  cobaltPct: number;
  winnerTeam: TeamId;
  losingTeamPct: number;
}

export interface HeroDeathContext {
  killer?: NarratorHero | null;
  /** True when an Act 2+ bounty shutdown (40% gold steal) triggered on this PvP kill. */
  isShutdownBounty?: boolean;
  stolenGold?: number;
}

export interface MatchDirectorMemorySnapshot {
  killStreaks: Record<string, number>;
  deathStreaks: Record<string, number>;
  turretDiveDeaths: Record<string, number>;
  soloPveDeaths: Record<string, number>;
  teamScores: Record<TeamId, number>;
  teamScoreDelta: number;
  activeDeckId: DeckThemeId | null;
  lastObjectiveDamageSplit: ObjectiveDamageSplit | null;
  winReason: MatchWinReason | null;
  earlyCrucibleIgnited: boolean;
}

export interface NarratorTickContext {
  /** Act phase: shop_linger only counts in Act 2 and Act 3 */
  actPhase: string;
  /** True while the match is running (not lobby, draft, countdown or game over) */
  matchRunning: boolean;
  fountainPos: (team: TeamId) => { x: number; z: number };
  fountainRange: number;
  /** Live combined team scores for score-delta tracking (tight race vs blowout). */
  teamScores?: Record<TeamId, number>;
}

export const NARRATOR_DIRECTOR_CONFIG = {
  matchStartDelaySec: 2,
  high: { sinceAnySec: 7, perCategorySec: 22 },
  flavor: { sinceAnySec: 14, perCategorySec: 45 },
  /**
   * Scheduled match phase/objective beats (15-minute / 900s match clock):
   * 4:10 (250) drawbridge warning, 4:30 (270) drawbridge open,
   * 4:35 / 7:05 / 9:35 (275 / 425 / 575) objective 25s warnings,
   * 11:45 (705) World Boss telegraph, 12:00 (720) Act 3 Crucible,
   * 14:00 (840) 1-minute warning, 15:00 (900) hard cap.
   */
  scheduledBeatsSec: [
    ACT2_WARNING_SEC,
    ACT2_START_SEC,
    ...OBJECTIVE_TIMES.map((t) => t - OBJECTIVE_TELEGRAPH_SEC),
    ACT3_TELEGRAPH_SEC,
    ACT3_START_SEC,
    ONE_MINUTE_WARNING_SEC,
    MATCH_HARD_CAP_SEC,
  ] as readonly number[],
  /** Pre-beat suppression lead window (sec): stop banter right before a guaranteed phase/timer announcement. */
  preBeatSuppressionSec: {
    flavor: 8,
    high: 5,
  },
  /** pve_solo_death: the victim's teammate is further than this (or dead) */
  soloDeathTeammateDistance: 16,
  shopLingerSec: 12,
  barneyStackThreshold: 5,
  abueloBurnThreshold: 3,
  /** Losing team dealt strictly more than 55% damage when the winning team last-hits an objective. */
  objectiveStealLosingTeamThreshold: 0.55,
  /** Repeat-offender thresholds per player per match. */
  repeatTurretDiveThreshold: 2,
  repeatSoloPveThreshold: 3,
  /** Tight race vs blowout score-delta thresholds for the 14:00 one-minute climax. */
  tightRaceScoreDelta: 500,
  tightRaceScoreRatio: 0.15,
} as const;

/** Categories that ARE scheduled phase/objective beats themselves (never blocked by pre-beat windows). */
const SCHEDULED_BEAT_CATEGORIES = new Set<NarratorCategory>([
  'match_start',
  'deck_match_start_emerald_weald',
  'deck_match_start_ironpeak_delve',
  'deck_match_start_frostpeak_spire',
  'deck_match_start_sunken_empire',
  'act2_drawbridge',
  'act3_collapse',
  'early_crucible_ignition',
  'one_minute_climax_tight',
  'one_minute_climax_blowout',
  'victory',
  'defeat',
  'score_timeout_end',
  'obj_tax_carriage',
  'obj_alchemical_vault',
  'obj_cursed_idol',
  'miniboss_spawn',
  'boss_spawn',
]);

const OBJECTIVE_CATEGORY: Record<ObjectiveKind, NarratorCategory> = {
  tax_carriage: 'obj_tax_carriage',
  alchemical_vault: 'obj_alchemical_vault',
  cursed_idol: 'obj_cursed_idol',
};

interface CueRequest {
  category: NarratorCategory;
  priority: NarratorPriority;
  scope: NarratorScope;
  heroId?: HeroId;
  bossId?: WorldBossId;
  cardId?: string;
  subtitleOnly?: boolean;
  customTurns?: Array<{ speaker: BoothSpeaker; text: string }>;
  /** Optional per-category cooldown override (e.g. 40s for tile_discovery / specialist_gag). */
  cooldownSecOverride?: number;
  /** When true, emitting this cue does not block an immediate follow-up cue (e.g. boarding_pass_pickup) */
  preserveAnyCooldown?: boolean;
  targetTeam?: TeamId;
  targetPlayerId?: string;
}

export type NarratorSend = (playerId: string, packet: NarratorCuePacket) => void;

function isDead(h: NarratorHero): boolean {
  return h.respawnTimer > 0;
}

export class NarratorDirector {
  private lastAnyAt = new Map<string, number>();
  private lastCategoryAt = new Map<string, Map<NarratorCategory, number>>();
  private prevArmorStacks = new Map<string, number>();
  private prevBurnStacks = new Map<string, number>();
  private lingerSec = new Map<string, number>();
  private matchStartSent = false;
  private now = 0;
  private flavorSuppressedUntil = 0;
  private highSuppressedUntil = 0;
  private activeBossId: string = 'grommak';
  /** Per-player set of iconic card archetype IDs whose subtitle-first tile_discovery banter already fired this match. */
  private discoveredCardIds = new Map<string, Set<string>>();

  // PRO-19 lightweight match memory
  private killStreaks = new Map<string, number>();
  private deathStreaks = new Map<string, number>();
  private turretDiveDeaths = new Map<string, number>();
  private soloPveDeaths = new Map<string, number>();
  private pvpDeathsByPlayer = new Map<string, number>();
  private teamScores: Record<TeamId, number> = { crimson: 0, cobalt: 0 };
  private activeDeckId: DeckThemeId | null = null;
  private lastObjectiveDamageSplit: ObjectiveDamageSplit | null = null;
  private winReason: MatchWinReason | null = null;
  private earlyCrucibleIgnited = false;

  constructor(
    private readonly getHeroes: () => Iterable<NarratorHero>,
    private readonly send: NarratorSend
  ) {}

  /** Sets the active World Boss ID so Grommak-named booth audio only fires for Grommak. */
  setActiveBossId(bossId: string): void {
    this.activeBossId = bossId || 'grommak';
  }

  getActiveBossId(): string {
    return this.activeBossId;
  }

  /** Sets the active Poker deck ID so match_start routes to that deck's bespoke opening. */
  setActiveDeckId(deckId: DeckThemeId | null): void {
    this.activeDeckId = deckId ?? null;
  }

  getActiveDeckId(): DeckThemeId | null {
    return this.activeDeckId;
  }

  /** Updates live team score memory for score-aware triggers (tight race vs blowout). */
  setTeamScores(crimson: number, cobalt: number): void {
    this.teamScores = {
      crimson: Math.max(0, Math.round(crimson)),
      cobalt: Math.max(0, Math.round(cobalt)),
    };
  }

  getTeamScoreDelta(): number {
    return Math.abs(this.teamScores.crimson - this.teamScores.cobalt);
  }

  isTightScoreRace(): boolean {
    const delta = this.getTeamScoreDelta();
    const leader = Math.max(this.teamScores.crimson, this.teamScores.cobalt);
    if (delta <= NARRATOR_DIRECTOR_CONFIG.tightRaceScoreDelta) return true;
    return leader > 0 && delta / leader <= NARRATOR_DIRECTOR_CONFIG.tightRaceScoreRatio;
  }

  /** Returns a read-only snapshot of PRO-19 match memory (for telemetry & tests). */
  getMatchMemory(): MatchDirectorMemorySnapshot {
    return {
      killStreaks: Object.fromEntries(this.killStreaks),
      deathStreaks: Object.fromEntries(this.deathStreaks),
      turretDiveDeaths: Object.fromEntries(this.turretDiveDeaths),
      soloPveDeaths: Object.fromEntries(this.soloPveDeaths),
      teamScores: { ...this.teamScores },
      teamScoreDelta: this.getTeamScoreDelta(),
      activeDeckId: this.activeDeckId,
      lastObjectiveDamageSplit: this.lastObjectiveDamageSplit ? { ...this.lastObjectiveDamageSplit } : null,
      winReason: this.winReason,
      earlyCrucibleIgnited: this.earlyCrucibleIgnited,
    };
  }

  /** New match: forget cooldowns and edge state. */
  reset(): void {
    this.lastAnyAt.clear();
    this.lastCategoryAt.clear();
    this.prevArmorStacks.clear();
    this.prevBurnStacks.clear();
    this.lingerSec.clear();
    this.matchStartSent = false;
    this.now = 0;
    this.flavorSuppressedUntil = 0;
    this.highSuppressedUntil = 0;
    this.activeBossId = 'grommak';
    this.discoveredCardIds.clear();
    this.killStreaks.clear();
    this.deathStreaks.clear();
    this.turretDiveDeaths.clear();
    this.soloPveDeaths.clear();
    this.pvpDeathsByPlayer.clear();
    this.teamScores = { crimson: 0, cobalt: 0 };
    this.activeDeckId = null;
    this.lastObjectiveDamageSplit = null;
    this.winReason = null;
    this.earlyCrucibleIgnited = false;
  }

  /**
   * Open a dynamic blackout window (e.g., around fog corruption, Act 3 ring shifts, or countdown banners)
   * so lower-priority banter does not collide with an active phase/system callout.
   */
  suppressFor(durationSec: number, upToPriority: 'flavor' | 'high' = 'flavor'): void {
    if (durationSec <= 0) return;
    const until = this.now + durationSec;
    if (until > this.flavorSuppressedUntil) this.flavorSuppressedUntil = until;
    if (upToPriority === 'high' && until > this.highSuppressedUntil) {
      this.highSuppressedUntil = until;
    }
  }

  /** True when a non-critical cue falls inside a scheduled pre-beat or dynamic suppression window. */
  isSuppressed(priority: NarratorPriority, category: NarratorCategory): boolean {
    if (priority === 'critical') return false;
    if (priority === 'flavor' && this.now < this.flavorSuppressedUntil) return true;
    if (priority === 'high' && !SCHEDULED_BEAT_CATEGORIES.has(category) && this.now < this.highSuppressedUntil) {
      return true;
    }
    if (SCHEDULED_BEAT_CATEGORIES.has(category)) return false;

    const leadSec =
      priority === 'flavor'
        ? NARRATOR_DIRECTOR_CONFIG.preBeatSuppressionSec.flavor
        : NARRATOR_DIRECTOR_CONFIG.preBeatSuppressionSec.high;
    for (const beat of NARRATOR_DIRECTOR_CONFIG.scheduledBeatsSec) {
      if (this.now >= beat - leadSec && this.now < beat) return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // Per-tick checks: match start, stack thresholds, shop lingering
  // -------------------------------------------------------------------------

  tick(nowSec: number, dt: number, ctx: NarratorTickContext): void {
    this.now = nowSec;
    if (ctx.teamScores) {
      this.setTeamScores(ctx.teamScores.crimson, ctx.teamScores.cobalt);
    }
    if (!ctx.matchRunning) return;
    const C = NARRATOR_DIRECTOR_CONFIG;

    if (!this.matchStartSent && nowSec >= C.matchStartDelaySec) {
      this.matchStartSent = true;
      const startCategory: NarratorCategory = this.activeDeckId
        ? DECK_MATCH_START_CATEGORY[this.activeDeckId]
        : 'match_start';
      this.emit({ category: startCategory, priority: 'critical', scope: 'global' });
    }

    const lingerAllowed = ctx.actPhase === 'ACT2_TURF_WAR' || ctx.actPhase === 'ACT3_EXTRACTION';
    for (const h of this.getHeroes()) {
      // Barney at full Resilience stacks (his torso is still bare)
      if (h.heroClass === 'garrik') {
        const prev = this.prevArmorStacks.get(h.id) ?? 0;
        if (prev < C.barneyStackThreshold && h.armorStacks >= C.barneyStackThreshold && !isDead(h)) {
          this.defect('defect_barney_armor', 'garrik', h.team);
        }
        this.prevArmorStacks.set(h.id, h.armorStacks);
      }
      // Abuelo reaches max Self-Burn
      if (h.heroClass === 'vaelen') {
        const stacks = h.selfBurnStacks ?? 0;
        const prev = this.prevBurnStacks.get(h.id) ?? 0;
        if (prev < C.abueloBurnThreshold && stacks >= C.abueloBurnThreshold && !isDead(h)) {
          this.defect('defect_abuelo_burn', 'vaelen', h.team);
        }
        this.prevBurnStacks.set(h.id, stacks);
      }
      // A human idling at their own Fountain in Act 2 / 3
      if (h.isBot) continue;
      const fp = ctx.fountainPos(h.team);
      const inRange =
        lingerAllowed && !isDead(h) && !h.extracted && Math.hypot(h.x - fp.x, h.z - fp.z) <= ctx.fountainRange;
      if (!inRange) {
        this.lingerSec.delete(h.id);
        continue;
      }
      const t = (this.lingerSec.get(h.id) ?? 0) + dt;
      if (t > C.shopLingerSec) {
        this.emit({ category: 'shop_linger', priority: 'flavor', scope: 'player', targetPlayerId: h.id });
        this.lingerSec.set(h.id, 0);
      } else {
        this.lingerSec.set(h.id, t);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Event hooks (one line each in GameRoom)
  // -------------------------------------------------------------------------

  onDrawbridgeWarning(): void {
    // Open a clean pre-lift suppression window ahead of the 4:30 Drawbridge horn
    this.suppressFor(8, 'flavor');
  }

  onDrawbridge(): void {
    this.emit({ category: 'act2_drawbridge', priority: 'critical', scope: 'global' });
  }

  onAct3(earlyIgnition = false): NarratorCategory {
    if (earlyIgnition) {
      this.earlyCrucibleIgnited = true;
      this.emit({ category: 'early_crucible_ignition', priority: 'critical', scope: 'global' });
      return 'early_crucible_ignition';
    }
    this.emit({ category: 'act3_collapse', priority: 'critical', scope: 'global' });
    return 'act3_collapse';
  }

  /** Trigger 6: 17 tiles + 3 Aces ignited Act 3 early (replaces standard Act 3 line). */
  onEarlyCrucibleIgnition(): NarratorCategory {
    return this.onAct3(true);
  }

  /** Trigger 7: 14:00 score-aware climax (tight race vs blowout). */
  onOneMinuteWarning(teamScores?: Record<TeamId, number>): NarratorCategory {
    if (teamScores) {
      this.setTeamScores(teamScores.crimson, teamScores.cobalt);
    }
    this.suppressFor(6, 'flavor');
    const category: NarratorCategory = this.isTightScoreRace()
      ? 'one_minute_climax_tight'
      : 'one_minute_climax_blowout';
    this.emit({ category, priority: 'critical', scope: 'global' });
    return category;
  }

  /** At the 25 s objective warning, so players can rotate */
  onObjectiveWarning(kind: ObjectiveKind): void {
    this.emit({ category: OBJECTIVE_CATEGORY[kind], priority: 'high', scope: 'global' });
  }

  /**
   * Trigger 1: Contested objective defeated.
   * Emits `objective_steal` when both teams damaged it and the losing team dealt >55% of total damage;
   * otherwise emits `objective_secured`.
   */
  onObjectiveCompleted(info: ObjectiveCompletionInfo): NarratorCategory | null {
    const crimsonDmg = Math.max(0, info.damageByTeam.crimson);
    const cobaltDmg = Math.max(0, info.damageByTeam.cobalt);
    const totalDmg = crimsonDmg + cobaltDmg;
    const bothTeamsDamaged = crimsonDmg > 0 && cobaltDmg > 0;
    const crimsonPct = totalDmg > 0 ? crimsonDmg / totalDmg : 0;
    const cobaltPct = totalDmg > 0 ? cobaltDmg / totalDmg : 0;
    const losingTeam: TeamId = info.winningTeam === 'crimson' ? 'cobalt' : 'crimson';
    const losingTeamPct = losingTeam === 'crimson' ? crimsonPct : cobaltPct;
    this.lastObjectiveDamageSplit = {
      bothTeamsDamaged,
      crimsonPct,
      cobaltPct,
      winnerTeam: info.winningTeam,
      losingTeamPct,
    };

    const category: NarratorCategory =
      bothTeamsDamaged && losingTeamPct > NARRATOR_DIRECTOR_CONFIG.objectiveStealLosingTeamThreshold
        ? 'objective_steal'
        : 'objective_secured';
    return this.emit({ category, priority: 'high', scope: 'global' }) > 0 ? category : null;
  }

  /**
   * Trigger 3: Clutch death-prevention save (Phoenix Poncho, Bedpania Emergency Ward 1-HP floor,
   * or Barney's Berserk Slam Undying floor). Routes hero-specific variant via `NarratorQueue.poolFor`.
   */
  onClutchSave(_savedHero: NarratorHero, kind: ClutchSaveKind): NarratorCategory | null {
    const heroId: HeroId =
      kind === 'phoenix_poncho' ? 'vaelen' : kind === 'barney_undying' ? 'garrik' : 'bedpania';
    const sent = this.emit({
      category: 'clutch_save',
      priority: 'high',
      scope: 'global',
      heroId,
    });
    return sent > 0 ? 'clutch_save' : null;
  }

  /** Trigger 4: An Ace Landmark banner was shattered and stolen by the rival team. */
  onAceLandmarkFlip(
    attacker: NarratorHero,
    _previousOwner?: TeamId,
    _tileName?: string
  ): NarratorCategory | null {
    const sent = this.emit({
      category: 'ace_landmark_flip',
      priority: 'high',
      scope: 'global',
      heroId: attacker.heroClass,
    });
    return sent > 0 ? 'ace_landmark_flip' : null;
  }

  onMinibossSpawn(bossId?: WorldBossId): void {
    const resolved = (bossId ?? this.activeBossId ?? 'grommak') as WorldBossId;
    // Guard Grommak-named voice lines: only emit 'miniboss_spawn' booth audio for Grommak;
    // non-Grommak World Bosses emit boss-scoped 'boss_spawn' packets with customTurns fallback
    // so Alistair & Cecil never misname Balgorath, Skald-Vyr, or Brinemantle as "Grommak".
    if (resolved !== 'grommak') {
      const boss = getWorldBossById(resolved);
      this.suppressFor(8, 'flavor');
      this.emit({
        category: 'boss_spawn',
        priority: 'high',
        scope: 'global',
        bossId: resolved,
        subtitleOnly: !boss.usesLegacyGrommakAudio,
        customTurns: boss.spawnSubtitleTurns,
        preserveAnyCooldown: true,
      });
      return;
    }
    this.emit({ category: 'miniboss_spawn', priority: 'high', scope: 'global', bossId: 'grommak' });
  }

  onBossKill(bossId?: WorldBossId): void {
    const resolved = (bossId ?? this.activeBossId ?? 'grommak') as WorldBossId;
    const boss = getWorldBossById(resolved);
    this.emit({
      category: 'boss_kill',
      priority: 'high',
      scope: 'global',
      bossId: resolved,
      subtitleOnly: !boss.usesLegacyGrommakAudio,
      customTurns: boss.killSubtitleTurns,
      preserveAnyCooldown: true,
    });
  }

  onBoardingPass(event: 'pickup' | 'drop'): void {
    this.emit({
      category: event === 'pickup' ? 'boarding_pass_pickup' : 'boarding_pass_drop',
      priority: 'high',
      scope: 'global',
    });
  }

  onMatchEnd(winnerTeam: TeamId, winReason: MatchWinReason = 'extraction'): void {
    this.winReason = winReason;
    if (winReason === 'score_timeout') {
      this.emit({ category: 'score_timeout_end', priority: 'critical', scope: 'global' });
      return;
    }
    const loser: TeamId = winnerTeam === 'crimson' ? 'cobalt' : 'crimson';
    this.emit({ category: 'victory', priority: 'critical', scope: 'team', targetTeam: winnerTeam });
    this.emit({ category: 'defeat', priority: 'critical', scope: 'team', targetTeam: loser });
  }

  onGotchaCard(): void {
    this.emit({ category: 'gotcha_card', priority: 'flavor', scope: 'global' });
  }

  /** The Zeppelin boarding channel was broken by enemy damage */
  onChannelInterrupt(): void {
    this.emit({ category: 'channel_interrupt', priority: 'high', scope: 'global' });
  }

  /** Fungalina's snare flushed a rival out of Glowcap Brush (the smell gave her away) */
  onFungalinaBrushReveal(fungalinaId: string): void {
    const f = this.findHero(fungalinaId);
    if (f?.heroClass === 'lyra') this.defect('defect_fungalina_smell', 'lyra', f.team);
  }

  /** Any R cast; only Brrr-gitta's Blizzard has a booth line */
  onUltimateCast(playerId: string): void {
    const h = this.findHero(playerId);
    if (h?.heroClass === 'mirella') this.defect('defect_brrrgitta_chill', 'mirella', h.team);
  }

  /** Sister Bedpania hit 3 Tonic Hiccups stacks and self-rooted mid-brawl */
  onBedpaniaHiccup(playerId: string): void {
    const h = this.findHero(playerId);
    if (h?.heroClass === 'bedpania' && !isDead(h)) {
      this.defect('defect_bedpania_hiccups', 'bedpania', h.team);
    }
  }

  /** Sir Sneaksworth sprinted too long in stealth and his 40-lb brass boots jingled */
  onSneaksworthBoots(playerId: string): void {
    const h = this.findHero(playerId);
    if (h?.heroClass === 'sneaksworth' && !isDead(h)) {
      this.defect('defect_sneaksworth_boots', 'sneaksworth', h.team);
    }
  }

  /** Barnaby's Skeleton Interns called a Guild Labor Audit strike */
  onBarnabyStrike(playerId: string): void {
    const h = this.findHero(playerId);
    if (h?.heroClass === 'barnaby' && !isDead(h)) {
      this.defect('defect_barnaby_strike', 'barnaby', h.team);
    }
  }

  /** Porter Reginald is hauling >= 4 Hoard Stacks and waddling at glacial speed */
  onReginaldLuggage(playerId: string): void {
    const h = this.findHero(playerId);
    if (h?.heroClass === 'reginald' && !isDead(h)) {
      this.defect('defect_reginald_luggage', 'reginald', h.team);
    }
  }

  /**
   * Wave B subtitle-first Alistair & Cecil `tile_discovery` cue when a human hero first enters an
   * iconic Emerald Weald tile (`EMERALD_WEALD_DISCOVERY_CUES`). Max once per match per `(playerId, cardId)`,
   * bots ignored, priority `'flavor'`, `cooldownSec: 40`, zero hardcoded numbers.
   */
  onTileDiscovery(hero: NarratorHero, cardId: string): boolean {
    if (!hero || hero.isBot || !cardId) return false;
    const baseCardId = cardId.replace(/_[a-d]$/, '');
    const playerSeen = this.discoveredCardIds.get(hero.id);
    if (playerSeen?.has(baseCardId)) return false;
    const cue = resolveCardDiscoveryCue(baseCardId);
    if (!cue) return false;
    const sent = this.emit({
      category: 'tile_discovery',
      priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
      scope: 'player',
      targetPlayerId: hero.id,
      cardId: baseCardId,
      subtitleOnly: true,
      customTurns: cue.turns.map((t) => ({ speaker: t.speaker, text: t.text })),
      cooldownSecOverride: cue.cooldownSec ?? PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    });
    if (sent > 0) {
      let seen = playerSeen;
      if (!seen) {
        seen = new Set<string>();
        this.discoveredCardIds.set(hero.id, seen);
      }
      seen.add(baseCardId);
      return true;
    }
    return false;
  }

  /**
   * Wave B subtitle-first `specialist_gag` flavor cue fired when a player lands a contraption
   * highlight (e.g. slamming a Toll-Boom or ringing a Scout Bell on an enemy hero).
   */
  onSpecialistGag(hero: NarratorHero, cardId: string, customLine?: string): boolean {
    if (!hero || hero.isBot || !cardId) return false;
    const baseCardId = cardId.replace(/_[a-d]$/, '');
    const assignment = resolveCardSpecialist(baseCardId);
    const rawLine = customLine ?? assignment?.gagLine;
    if (!rawLine) return false;
    const prefix = assignment?.displayName ? `${assignment.displayName}:` : '';
    const attributedLine =
      prefix && !rawLine.startsWith(prefix) ? `${prefix} ${rawLine}` : rawLine;
    const sent = this.emit({
      category: 'specialist_gag',
      priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
      scope: 'team',
      targetTeam: hero.team,
      cardId: baseCardId,
      subtitleOnly: true,
      customTurns: [{ speaker: 'chaos', text: attributedLine }],
      cooldownSecOverride: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    });
    return sent > 0;
  }

  private findHero(id: string): NarratorHero | undefined {
    for (const h of this.getHeroes()) if (h.id === id) return h;
    return undefined;
  }

  /**
   * A hero just died (call after `deathCause` and `respawnTimer` are set).
   * Precedence: team wipe > repeat turret dive / turret dive > shutdown bounty >
   * repeat solo PvE > Barney / Abuelo death jokes > solo PvE death > hero kill.
   * Each step only wins if someone actually hears it (off cooldown); otherwise the next one is tried.
   * Q15: Collapse Fog, hazard, and duo mob deaths ALWAYS stay silent.
   */
  onHeroDeath(
    victim: NarratorHero,
    cause: DeathCause | null | undefined,
    deathCtx?: HeroDeathContext
  ): NarratorCategory | null {
    const kind = cause?.kind;

    // Update lightweight kill/death streak memory for every death
    this.killStreaks.set(victim.id, 0);
    this.deathStreaks.set(victim.id, (this.deathStreaks.get(victim.id) ?? 0) + 1);
    if (deathCtx?.killer && deathCtx.killer.id !== victim.id && deathCtx.killer.team !== victim.team) {
      this.killStreaks.set(deathCtx.killer.id, (this.killStreaks.get(deathCtx.killer.id) ?? 0) + 1);
      this.deathStreaks.set(deathCtx.killer.id, 0);
    }

    // Q15 silence guard: Collapse Fog & hazard deaths never fire cues or repeat-offender escalations.
    if (kind === 'COLLAPSE_DEATH' || kind === 'fog' || kind === 'hazard') {
      return null;
    }

    if (kind === 'turret') {
      this.turretDiveDeaths.set(victim.id, (this.turretDiveDeaths.get(victim.id) ?? 0) + 1);
    } else if (kind === 'mob' || kind === 'boss') {
      if (this.isSoloPveDeath(victim)) {
        this.soloPveDeaths.set(victim.id, (this.soloPveDeaths.get(victim.id) ?? 0) + 1);
      } else {
        // Q15: duo mob/boss death (teammate alive within 16m) stays silent
        return null;
      }
    } else if (kind === 'hero') {
      this.pvpDeathsByPlayer.set(victim.id, (this.pvpDeathsByPlayer.get(victim.id) ?? 0) + 1);
    }

    const candidates = this.classifyDeath(victim, cause, deathCtx);
    for (const c of candidates) {
      if (this.emit(c) > 0) return c.category;
    }
    return null;
  }

  private isSoloPveDeath(victim: NarratorHero): boolean {
    const C = NARRATOR_DIRECTOR_CONFIG;
    const heroes = Array.from(this.getHeroes());
    const teammates = heroes.filter((h) => h.team === victim.team && h.id !== victim.id);
    if (teammates.length === 0) return false;
    const buddyNear = teammates.some(
      (m) => !isDead(m) && !m.extracted && Math.hypot(m.x - victim.x, m.z - victim.z) <= C.soloDeathTeammateDistance
    );
    return !buddyNear;
  }

  /** Death cue candidates in precedence order (exported for tests through the public method above). */
  classifyDeath(
    victim: NarratorHero,
    cause: DeathCause | null | undefined,
    deathCtx?: HeroDeathContext
  ): CueRequest[] {
    const C = NARRATOR_DIRECTOR_CONFIG;
    const out: CueRequest[] = [];
    const heroes = Array.from(this.getHeroes());
    const team = heroes.filter((h) => h.team === victim.team);
    const teammates = team.filter((h) => h.id !== victim.id);
    const kind = cause?.kind;

    // Q15: Collapse Fog and hazard deaths ALWAYS stay silent — check before team_wipe / garrik.
    if (kind === 'COLLAPSE_DEATH' || kind === 'fog' || kind === 'hazard') {
      return out;
    }

    const isMobOrBoss = kind === 'mob' || kind === 'boss';
    const buddyNear = isMobOrBoss
      ? teammates.some(
          (m) => !isDead(m) && !m.extracted && Math.hypot(m.x - victim.x, m.z - victim.z) <= C.soloDeathTeammateDistance
        )
      : false;
    // Q15: duo mob/boss death (teammate alive & within 16m) ALWAYS stays silent.
    if (isMobOrBoss && buddyNear) {
      return out;
    }

    if (teammates.length > 0 && team.every((h) => h.id === victim.id || isDead(h))) {
      out.push({ category: 'team_wipe', priority: 'high', scope: 'global', heroId: victim.heroClass });
    }
    if (kind === 'turret') {
      if ((this.turretDiveDeaths.get(victim.id) ?? 0) >= C.repeatTurretDiveThreshold) {
        out.push({ category: 'repeat_offender_turret', priority: 'high', scope: 'global', heroId: victim.heroClass });
      }
      out.push({ category: 'turret_dive_death', priority: 'high', scope: 'global', heroId: victim.heroClass });
    }
    // Trigger 2: Act 2+ shutdown bounty (40% gold steal) overrides generic hero_kill & flavor defects
    if (kind === 'hero' && deathCtx?.isShutdownBounty) {
      out.push({ category: 'shutdown_bounty', priority: 'high', scope: 'global', heroId: victim.heroClass });
    }
    // Trigger 5: 3rd+ solo PvE death escalates to repeat_offender_pve
    if (isMobOrBoss && teammates.length > 0 && !buddyNear) {
      if ((this.soloPveDeaths.get(victim.id) ?? 0) >= C.repeatSoloPveThreshold) {
        out.push({
          category: 'repeat_offender_pve',
          priority: 'flavor',
          scope: 'team',
          targetTeam: victim.team,
          heroId: victim.heroClass,
        });
      }
    }
    if (victim.heroClass === 'garrik') {
      out.push(this.defectRequest('defect_barney_armor', 'garrik', victim.team));
    }
    if (victim.heroClass === 'vaelen' && kind === 'self_burn') {
      out.push(this.defectRequest('defect_abuelo_burn', 'vaelen', victim.team));
    }
    if (isMobOrBoss && teammates.length > 0 && !buddyNear) {
      out.push({
        category: 'pve_solo_death',
        priority: 'flavor',
        scope: 'team',
        targetTeam: victim.team,
        heroId: victim.heroClass,
      });
    }
    if (kind === 'hero') {
      // Alternate hero-specific override (1st, 3rd, ...) and generic hero_kill pool (2nd, 4th, ...)
      // so hero overrides fire naturally without starving the generic hero_kill stinger pool.
      const pvpDeathCount = this.pvpDeathsByPlayer.get(victim.id) ?? 0;
      const useHeroOverride = pvpDeathCount === 0 || pvpDeathCount % 2 === 1;
      out.push({
        category: 'hero_kill',
        priority: 'high',
        scope: 'global',
        ...(useHeroOverride ? { heroId: victim.heroClass } : {}),
      });
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // Delivery
  // -------------------------------------------------------------------------

  private defectRequest(category: NarratorCategory, heroId: HeroId, team: TeamId): CueRequest {
    return { category, priority: 'flavor', scope: 'team', targetTeam: team, heroId };
  }

  private defect(category: NarratorCategory, heroId: HeroId, team: TeamId): void {
    this.emit(this.defectRequest(category, heroId, team));
  }

  private recipientsFor(req: CueRequest): NarratorHero[] {
    const humans = Array.from(this.getHeroes()).filter((h) => !h.isBot);
    if (req.scope === 'team') return humans.filter((h) => h.team === req.targetTeam);
    if (req.scope === 'player') return humans.filter((h) => h.id === req.targetPlayerId);
    return humans;
  }

  private canHear(playerId: string, req: CueRequest): boolean {
    if (req.priority === 'critical') return true;
    const rules = req.priority === 'high' ? NARRATOR_DIRECTOR_CONFIG.high : NARRATOR_DIRECTOR_CONFIG.flavor;
    const lastAny = this.lastAnyAt.get(playerId);
    if (lastAny !== undefined && this.now - lastAny < rules.sinceAnySec) return false;
    const lastCat = this.lastCategoryAt.get(playerId)?.get(req.category);
    const perCatSec = req.cooldownSecOverride ?? rules.perCategorySec;
    if (lastCat !== undefined && this.now - lastCat < perCatSec) return false;
    return true;
  }

  /** Sends to every eligible recipient; returns how many heard it. */
  private emit(req: CueRequest): number {
    if (this.isSuppressed(req.priority, req.category)) return 0;
    let sent = 0;
    for (const h of this.recipientsFor(req)) {
      if (!this.canHear(h.id, req)) continue;
      if (!req.preserveAnyCooldown) {
        this.lastAnyAt.set(h.id, this.now);
      }
      let perCat = this.lastCategoryAt.get(h.id);
      if (!perCat) {
        perCat = new Map();
        this.lastCategoryAt.set(h.id, perCat);
      }
      if (!req.preserveAnyCooldown) {
        perCat.set(req.category, this.now);
      }
      const packet: NarratorCuePacket = {
        category: req.category,
        priority: req.priority,
        scope: req.scope,
        timestamp: Math.round(this.now * 100) / 100,
      };
      if (req.heroId) packet.heroId = req.heroId;
      if (req.bossId) packet.bossId = req.bossId;
      if (req.cardId) packet.cardId = req.cardId;
      if (req.subtitleOnly) packet.subtitleOnly = true;
      if (req.customTurns) packet.customTurns = req.customTurns;
      if (req.targetTeam) packet.targetTeam = req.targetTeam;
      if (req.targetPlayerId) packet.targetPlayerId = req.targetPlayerId;
      this.send(h.id, packet);
      sent += 1;
    }
    return sent;
  }
}
