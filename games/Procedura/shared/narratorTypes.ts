/**
 * Commentary booth: two announcers trade pre-baked lines when the server sends a tiny `narrator_cue`.
 *
 * - Alistair (straight man, Match Arbitrator) sits left in the stereo field.
 * - Cecil (chaos agent, Color Commentator) sits right.
 *
 * Audio is generated offline by `scripts/gen-narrator.ts` into `client/public/audio/narrator/`.
 * The server never sends audio, only the category to play.
 */
import type { HeroId, TeamId, WorldBossId } from './protocol.js';

/** Socket event name, server -> client. Payload: {@link NarratorCuePacket}. */
export const NARRATOR_CUE_EVENT = 'narrator_cue' as const;

/** Heroes in the game today */
export const LIVE_NARRATOR_HERO_IDS = [
  'garrik',
  'lyra',
  'vaelen',
  'mirella',
  'bedpania',
  'sneaksworth',
  'barnaby',
  'reginald',
] as const satisfies readonly HeroId[];
/** Upcoming roster: their booth lines exist so voices can be batch-generated now. No server hooks yet. */
export const FUTURE_NARRATOR_HERO_IDS = [] as const;
export type FutureNarratorHeroId = (typeof FUTURE_NARRATOR_HERO_IDS)[number];
/** Any hero a script line can be written for (live or upcoming) */
export type NarratorHeroId = HeroId | FutureNarratorHeroId;
export const NARRATOR_HERO_IDS: readonly NarratorHeroId[] = [...LIVE_NARRATOR_HERO_IDS, ...FUTURE_NARRATOR_HERO_IDS];

/** World Bosses that can have boss-scoped booth cues */
export const NARRATOR_BOSS_IDS = [
  'grommak',
  'balgorath',
  'skald_vyr',
  'brinemantle',
] as const satisfies readonly WorldBossId[];

export type BoothSpeaker = 'straight' | 'chaos';
export type NarratorPriority = 'critical' | 'high' | 'flavor';
export type NarratorScope = 'global' | 'team' | 'player';

export interface BoothSpeakerInfo {
  id: BoothSpeaker;
  name: string;
  role: string;
  /** StereoPanner value, -1 (left) .. +1 (right) */
  pan: number;
}

export const BOOTH_SPEAKERS: Record<BoothSpeaker, BoothSpeakerInfo> = {
  straight: { id: 'straight', name: 'Alistair', role: 'Match Arbitrator', pan: -0.18 },
  chaos: { id: 'chaos', name: 'Cecil', role: 'Color Commentator', pan: 0.18 },
};

export const NARRATOR_CATEGORIES = [
  // Pacing and objectives
  'match_start',
  'act2_drawbridge',
  'obj_tax_carriage',
  'obj_alchemical_vault',
  'obj_cursed_idol',
  'miniboss_spawn',
  'boarding_pass_pickup',
  'boarding_pass_drop',
  'act3_collapse',
  'victory',
  'defeat',
  // Combat
  'turret_dive_death',
  'pve_solo_death',
  'hero_kill',
  'team_wipe',
  'channel_interrupt',
  // Economy
  'shop_linger',
  'gotcha_card',
  // Hero joke defects
  'defect_barney_armor',
  'defect_abuelo_burn',
  'defect_fungalina_smell',
  'defect_brrrgitta_chill',
  'defect_bedpania_hiccups',
  'defect_sneaksworth_boots',
  'defect_barnaby_strike',
  'defect_reginald_luggage',
  // PRO-19: Context-aware Match Director reactive triggers
  'objective_steal',
  'objective_secured',
  'shutdown_bounty',
  'clutch_save',
  'ace_landmark_flip',
  'repeat_offender_turret',
  'repeat_offender_pve',
  'early_crucible_ignition',
  'one_minute_climax_tight',
  'one_minute_climax_blowout',
  'deck_match_start_emerald_weald',
  'deck_match_start_ironpeak_delve',
  'deck_match_start_frostpeak_spire',
  'deck_match_start_sunken_empire',
  'score_timeout_end',
] as const;

/** Boss-scoped categories for non-Grommak World Bosses (not yet required in legacy 48-cue manifest.json) */
export const NARRATOR_BOSS_CATEGORIES = ['boss_spawn', 'boss_kill'] as const;
export type NarratorBossCategory = (typeof NARRATOR_BOSS_CATEGORIES)[number];

/** Subtitle-first Wave B placecraft & specialist flavor categories (not required in legacy 48/54-cue banks). */
export const NARRATOR_PLACECRAFT_CATEGORIES = ['tile_discovery', 'specialist_gag'] as const;
export type NarratorPlacecraftCategory = (typeof NARRATOR_PLACECRAFT_CATEGORIES)[number];

/** Shared defaults for tile discovery and specialist flavor cues (zero hardcoded balance numbers in VO). */
export const PLACECRAFT_NARRATOR_DEFAULTS = {
  priority: 'flavor' as const satisfies NarratorPriority,
  cooldownSec: 40,
} as const;

export type NarratorCategory =
  | (typeof NARRATOR_CATEGORIES)[number]
  | NarratorBossCategory
  | NarratorPlacecraftCategory;

/** Which hero each joke-defect category belongs to (the script builder checks cues against this). */
export const DEFECT_CATEGORY_HERO: Partial<Record<NarratorCategory, NarratorHeroId>> = {
  defect_barney_armor: 'garrik',
  defect_abuelo_burn: 'vaelen',
  defect_fungalina_smell: 'lyra',
  defect_brrrgitta_chill: 'mirella',
  defect_bedpania_hiccups: 'bedpania',
  defect_sneaksworth_boots: 'sneaksworth',
  defect_barnaby_strike: 'barnaby',
  defect_reginald_luggage: 'reginald',
};

/**
 * Cadence archetypes controlling cue length, turn structure, and SpeechArbiter occupancy.
 * - `stinger`: 2.5–4.5s, 1–2 punchy overlapping turns (`gapMs` -150 to -250) for high-frequency combat beats
 * - `banter`: 6–8s, 2-turn back-and-forth (mixed Alistair-first & Cecil-first) for mid-frequency beats
 * - `showpiece`: 9–12s, 3-turn rallies (A->C->A or C->A->C) for landmark match beats
 */
export type NarratorCadence = 'stinger' | 'banter' | 'showpiece';

export const NARRATOR_CADENCES = ['stinger', 'banter', 'showpiece'] as const satisfies readonly NarratorCadence[];

export interface NarratorCadenceSpec {
  id: NarratorCadence;
  minDurationMs: number;
  maxDurationMs: number;
  minTurns: number;
  maxTurns: number;
}

export const NARRATOR_CADENCE_SPECS: Record<NarratorCadence, NarratorCadenceSpec> = {
  stinger: { id: 'stinger', minDurationMs: 2500, maxDurationMs: 4500, minTurns: 1, maxTurns: 2 },
  banter: { id: 'banter', minDurationMs: 5500, maxDurationMs: 8500, minTurns: 2, maxTurns: 2 },
  showpiece: { id: 'showpiece', minDurationMs: 8500, maxDurationMs: 12500, minTurns: 3, maxTurns: 3 },
};

/**
 * Named ElevenLabs (`eleven_multilingual_v2`) delivery presets calibrated per speaker beat.
 * Replaces ignored Cartesia `emotion` fields with real stability/style/speed tuning.
 */
export type NarratorDeliveryPreset =
  | 'bureaucratic_dry'
  | 'bureaucratic_stern'
  | 'bureaucratic_clipped'
  | 'bureaucratic_urgent'
  | 'theatrical_gleeful'
  | 'theatrical_purr'
  | 'theatrical_stinger'
  | 'theatrical_grand';

export interface ElevenLabsVoicePreset {
  stability: number;
  similarity_boost: number;
  style: number;
  speed: number;
}

export const ELEVENLABS_DELIVERY_PRESETS: Record<NarratorDeliveryPreset, ElevenLabsVoicePreset> = {
  bureaucratic_dry: { stability: 0.52, similarity_boost: 0.8, style: 0.34, speed: 1.0 },
  bureaucratic_stern: { stability: 0.56, similarity_boost: 0.82, style: 0.3, speed: 0.96 },
  bureaucratic_clipped: { stability: 0.46, similarity_boost: 0.8, style: 0.44, speed: 1.12 },
  bureaucratic_urgent: { stability: 0.42, similarity_boost: 0.8, style: 0.48, speed: 1.06 },
  theatrical_gleeful: { stability: 0.3, similarity_boost: 0.78, style: 0.68, speed: 1.08 },
  theatrical_purr: { stability: 0.4, similarity_boost: 0.78, style: 0.54, speed: 0.98 },
  theatrical_stinger: { stability: 0.32, similarity_boost: 0.78, style: 0.64, speed: 1.15 },
  theatrical_grand: { stability: 0.34, similarity_boost: 0.78, style: 0.66, speed: 1.03 },
};

/** Optional TTS delivery hints (used by providers that support them; part of the cache hash). */
export interface NarratorDelivery {
  /** Named ElevenLabs delivery preset (calibrated stability/style/speed for eleven_multilingual_v2). */
  preset?: NarratorDeliveryPreset;
  speed?: number;
  stability?: number;
  style?: number;
  /** @deprecated Legacy Cartesia-only hint; replaced by ElevenLabs `preset` + stability/style/speed. */
  emotion?: string;
}

export interface NarratorScriptTurn {
  speaker: BoothSpeaker;
  /** Subtitle text */
  text: string;
  /** What the TTS engine reads, when it should differ from the subtitle */
  ttsText?: string;
  /** Gap after the previous turn ends, in ms. Default 140. Negative = this turn cuts in early. */
  gapMs?: number;
  delivery?: NarratorDelivery;
}

export interface NarratorScriptCue {
  id: string;
  category: NarratorCategory;
  priority: NarratorPriority;
  /** Cadence archetype (stinger 2.5–4.5s, banter 6–8s, showpiece 9–12s 3-turn rally). */
  cadence?: NarratorCadence;
  /** Hero-specific variant; generic lines have none */
  heroId?: NarratorHeroId;
  /** World-Boss-specific variant (e.g. 'balgorath' | 'skald_vyr' | 'brinemantle') */
  bossId?: WorldBossId;
  /** Optional card archetype ID for tile_discovery cues (e.g. 'emerald_weald_06') */
  cardId?: string;
  cooldownSec?: number;
  turns: NarratorScriptTurn[];
}

export interface CompiledNarratorTurn {
  turnIndex: number;
  speaker: BoothSpeaker;
  text: string;
  /** Path under /audio/narrator/ */
  audioFile: string;
  durationMs: number;
  gapMs: number;
  hash: string;
}

export interface CompiledNarratorCue {
  id: string;
  category: NarratorCategory;
  priority: NarratorPriority;
  cadence?: NarratorCadence;
  heroId?: NarratorHeroId;
  bossId?: WorldBossId;
  cooldownSec?: number;
  turns: CompiledNarratorTurn[];
  /** True end of the last turn, counting overlaps from negative gaps */
  totalDurationMs: number;
}

export interface NarratorManifest {
  version: number;
  generatedAt: string;
  /** 'cartesia' | 'elevenlabs' | 'estimate' (no audio generated) */
  provider: string;
  voices: Record<BoothSpeaker, { voiceId: string; modelId: string }>;
  cues: CompiledNarratorCue[];
}

export interface NarratorCuePacket {
  category: NarratorCategory;
  priority: NarratorPriority;
  scope: NarratorScope;
  heroId?: HeroId;
  bossId?: WorldBossId;
  /** Optional card archetype ID for tile_discovery dedup/routing */
  cardId?: string;
  subtitleOnly?: boolean;
  customTurns?: Array<{ speaker: BoothSpeaker; text: string }>;
  targetTeam?: TeamId;
  targetPlayerId?: string;
  /** Server match clock (seconds) when the cue fired */
  timestamp: number;
}

export const DEFAULT_TURN_GAP_MS = 140;

/** Duration estimate when no audio exists: max(1500, words * 360) ms. */
export function estimateTurnDurationMs(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1500, words * 360);
}

/**
 * Start and end times (ms, relative to turn 0) for each turn.
 * start[0] = 0; start[i] = max(start[i-1] + 150, end[i-1] + gap[i]).
 * A negative gap makes a turn start before the previous one ends (an interruption),
 * but never sooner than 150 ms after the previous turn started.
 */
export function computeTurnTimeline(
  turns: ReadonlyArray<{ durationMs: number; gapMs?: number }>
): { starts: number[]; ends: number[]; totalMs: number } {
  const starts: number[] = [];
  const ends: number[] = [];
  let totalMs = 0;
  turns.forEach((t, i) => {
    const gap = t.gapMs ?? DEFAULT_TURN_GAP_MS;
    const start = i === 0 ? 0 : Math.max(starts[i - 1] + 150, ends[i - 1] + gap);
    starts.push(start);
    ends.push(start + t.durationMs);
    totalMs = Math.max(totalMs, start + t.durationMs);
  });
  return { starts, ends, totalMs };
}

/** True when at least one turn of a compiled cue has a non-empty baked audio file. */
export function hasVoicedNarratorAudio(cue: CompiledNarratorCue): boolean {
  return cue.turns.some((t) => Boolean(t.audioFile));
}

/**
 * Resolve compiled cues matching `(category, bossId)`.
 * Strict boss-name safety: when `bossId` is provided, only cues tagged with that exact `bossId` match
 * (never falls back to another boss or Grommak's legacy `miniboss_spawn` cues).
 */
export function resolveBossNarratorCues(
  cues: readonly CompiledNarratorCue[],
  category: NarratorCategory,
  bossId?: WorldBossId,
  voicedOnly = false
): CompiledNarratorCue[] {
  return cues.filter((c) => {
    if (c.category !== category) return false;
    if (bossId !== undefined && c.bossId !== bossId) return false;
    if (voicedOnly && !hasVoicedNarratorAudio(c)) return false;
    return true;
  });
}

/**
 * Equal-priority silent drop window under SpeechArbiter's hard mutex + post-speech breathing gap.
 * A rival equal-priority cue arriving at time `t` during `[0, durationMs + postSpeechGapMs]`
 * expires in the 1-slot queue iff `t + ttlMs < durationMs + postSpeechGapMs`.
 */
export function computeEqualPriorityDropWindow(
  durationMs: number,
  postSpeechGapMs = 900,
  ttlMs = 2500
): { dropMs: number; activeDropRatio: number; busyGapDropRatio: number } {
  const safeDur = Math.max(1, durationMs);
  const dropMs = Math.max(0, safeDur + postSpeechGapMs - ttlMs);
  return {
    dropMs,
    activeDropRatio: Math.min(1, dropMs / safeDur),
    busyGapDropRatio: Math.min(1, dropMs / (safeDur + postSpeechGapMs)),
  };
}

/** PRO-19: Non-defect categories that may carry hero-specific cue overrides (resolved via NarratorQueue.poolFor). */
export const HERO_OVERRIDE_NARRATOR_CATEGORIES = [
  'hero_kill',
  'turret_dive_death',
  'clutch_save',
] as const satisfies readonly NarratorCategory[];

/** PRO-19: Bespoke deck-opening narrator category for each of the 4 active Poker decks. */
export const DECK_MATCH_START_CATEGORY = {
  emerald_weald: 'deck_match_start_emerald_weald',
  ironpeak_delve: 'deck_match_start_ironpeak_delve',
  frostpeak_spire: 'deck_match_start_frostpeak_spire',
  sunken_empire: 'deck_match_start_sunken_empire',
} as const satisfies Record<
  'emerald_weald' | 'ironpeak_delve' | 'frostpeak_spire' | 'sunken_empire',
  NarratorCategory
>;
