import { DeckThemeId, ExpeditionRelicId, HeroId, PlayerState, TileData } from '../../../shared/protocol';
import { HERO_ROSTER } from '../../../shared/heroData';
import {
  DECK_THEME_LIST,
  getCardById,
  getDeckCards,
  isKnownDeckId,
} from '../../../shared/themedDecks';

export interface ExpeditionRelicMeta {
  id: ExpeditionRelicId;
  name: string;
  cost: number;
  summary: string;
  flavor: string;
  accentColor: string;
  /** All Sanctum Vault keepsakes are 100% cosmetic prestige badges with zero match modifiers. */
  cosmeticOnly: true;
}

export interface SanctumTitleMeta {
  id: string;
  name: string;
  cost: number;
  badgeColor: string;
  subtitle: string;
}

export interface HeroMasteryTitleMeta {
  id: string;
  heroId: HeroId;
  name: string;
  badgeColor: string;
  subtitle: string;
  minRuns?: number;
  minWins?: number;
  minExtractions?: number;
}

export interface HeroMasteryEntry {
  heroId: HeroId;
  runs: number;
  wins: number;
  extractions: number;
  unlockedTitles: string[];
}

export interface MatchHistoryEntry {
  timestamp: number;
  deckId: DeckThemeId;
  heroId: HeroId;
  won: boolean;
  winReason: string;
  score: number;
  gold: number;
  kills: number;
  deaths: number;
}

export interface MetaProfile {
  crowns: number;
  totalRuns: number;
  totalExtractions: number;
  bestScore: number;
  unlockedRelics: ExpeditionRelicId[];
  equippedRelicId: ExpeditionRelicId;
  unlockedTitles: string[];
  equippedTitleId: string;
  discoveredCardIds: string[];
  matchHistory: MatchHistoryEntry[];
  heroMastery: Record<HeroId, HeroMasteryEntry>;
}

export interface MatchPayoutContext {
  deckId?: DeckThemeId | null;
  won?: boolean;
  winReason?: string | null;
  timestamp?: number;
}

export interface MatchPayoutBreakdown {
  scoreCrowns: number;
  goldCrowns: number;
  extractionCrowns: number;
  totalEarned: number;
  newCrownsBalance: number;
  newlyDiscoveredCount: number;
  newlyUnlockedTitles?: string[];
}

export const EXPEDITION_RELICS: ExpeditionRelicMeta[] = [
  {
    id: 'none',
    name: 'Unadorned Crest',
    cost: 0,
    summary: 'Cosmetic Keepsake • Bare Sanctum banner with no decorative keepsake pinned.',
    flavor: 'Zero gameplay buffs—every explorer enters the frontier on identical footing.',
    accentColor: '#9e8f7b',
    cosmeticOnly: true,
  },
  {
    id: 'scavenger_satchel',
    name: "Scavenger's Satchel",
    cost: 180,
    summary: 'Cosmetic Keepsake • Brass-clasped satchel crest displayed on your Sanctum banner.',
    flavor: 'Purely ceremonial prestige heirloom—grants zero in-match gold or stat modifiers.',
    accentColor: '#fbbf24',
    cosmeticOnly: true,
  },
  {
    id: 'wayfarer_lantern',
    name: "Wayfarer's Lantern",
    cost: 260,
    summary: 'Cosmetic Keepsake • Tarnished silver lantern crest displayed on your Sanctum banner.',
    flavor: 'Purely ceremonial veteran badge—grants zero vision or fog-damage modifiers.',
    accentColor: '#c084fc',
    cosmeticOnly: true,
  },
  {
    id: 'bounty_seal',
    name: "Warden's Bounty Seal",
    cost: 340,
    summary: 'Cosmetic Keepsake • Wax-stamped gilded seal displayed on your Sanctum banner.',
    flavor: 'Purely ceremonial trophy crest—grants zero gold, bounty, or score modifiers.',
    accentColor: '#fde047',
    cosmeticOnly: true,
  },
  {
    id: 'cartographer_quill',
    name: "Cartographer's Quill",
    cost: 300,
    summary: 'Cosmetic Keepsake • Ink-dipped brass quill emblem displayed on your Sanctum banner.',
    flavor: 'Purely ceremonial chronicler crest—grants zero XP or progression modifiers.',
    accentColor: '#38bdf8',
    cosmeticOnly: true,
  },
];

/** Canonical alias for cosmetic prestige keepsakes (legacy storage keys preserved). */
export const PRESTIGE_KEEPSAKES: ExpeditionRelicMeta[] = EXPEDITION_RELICS;

export const SANCTUM_TITLES: SanctumTitleMeta[] = [
  {
    id: 'initiate',
    name: 'Sanctum Initiate',
    cost: 0,
    badgeColor: '#d4a857',
    subtitle: 'Sworn of the Sanctum Fountain',
  },
  {
    id: 'mist_walker',
    name: 'Veil-Breaker',
    cost: 120,
    badgeColor: '#c084fc',
    subtitle: 'Scourge of Abyssal Fog Anchors',
  },
  {
    id: 'crown_seeker',
    name: 'Crown Seeker',
    cost: 240,
    badgeColor: '#fde047',
    subtitle: 'Plunderer of Late-Game Reliquaries',
  },
  {
    id: 'grand_cartographer',
    name: 'Grand Cartographer',
    cost: 450,
    badgeColor: '#4ade80',
    subtitle: 'Master of the 17-Tile Frontier',
  },
  {
    id: 'abyss_conqueror',
    name: 'Abyss Conqueror',
    cost: 650,
    badgeColor: '#f87171',
    subtitle: 'Vanquisher of the Ironhide Warlord',
  },
];

const STORAGE_KEY = 'procedura_meta_v1';
/** 4 active Poker decks × 12 signature tile archetypes = 48 total codex archetypes. */
export const TOTAL_CODEX_CARDS = DECK_THEME_LIST.reduce(
  (sum, deck) => sum + getDeckCards(deck.id).length,
  0
);
export const MAX_MATCH_HISTORY = 20;

const ACTIVE_CODEX_ARCHETYPE_IDS = new Set<string>(
  DECK_THEME_LIST.flatMap((deck) =>
    getDeckCards(deck.id).map((card) => card.archetypeId || card.id)
  )
);

export function normalizeCodexCardId(cardId: string): string {
  const card = getCardById(cardId);
  if (card) return card.archetypeId || card.id;
  return cardId.replace(/_[a-d]$/, '');
}

const ALL_HERO_IDS = Object.keys(HERO_ROSTER) as HeroId[];

export const HERO_MASTERY_TITLES: HeroMasteryTitleMeta[] = [
  // Barney McBare (garrik)
  {
    id: 'mastery_garrik_brawler',
    heroId: 'garrik',
    name: 'Bare-Chested Brawler',
    badgeColor: '#c83e2b',
    subtitle: 'Win 1 expedition as Barney McBare',
    minWins: 1,
  },
  {
    id: 'mastery_garrik_chieftain',
    heroId: 'garrik',
    name: 'Chieftain of Zero Armor',
    badgeColor: '#f87171',
    subtitle: 'Win 3 expeditions & extract twice as Barney McBare',
    minWins: 3,
    minExtractions: 2,
  },
  // Abuelo Char-Beard (vaelen)
  {
    id: 'mastery_vaelen_pyro',
    heroId: 'vaelen',
    name: 'Singed Pyromancer',
    badgeColor: '#fb923c',
    subtitle: 'Win 1 expedition as Abuelo Char-Beard',
    minWins: 1,
  },
  {
    id: 'mastery_vaelen_cinder',
    heroId: 'vaelen',
    name: 'Grand Ash-Beard',
    badgeColor: '#f97316',
    subtitle: 'Win 3 expeditions & extract twice as Abuelo Char-Beard',
    minWins: 3,
    minExtractions: 2,
  },
  // Lady Fungalina Patchouli (lyra)
  {
    id: 'mastery_lyra_botanist',
    heroId: 'lyra',
    name: 'Briar Botanist',
    badgeColor: '#4ade80',
    subtitle: 'Win 1 expedition as Lady Fungalina',
    minWins: 1,
  },
  {
    id: 'mastery_lyra_sovereign',
    heroId: 'lyra',
    name: 'Sovereign of Spores',
    badgeColor: '#22c55e',
    subtitle: 'Win 3 expeditions & extract twice as Lady Fungalina',
    minWins: 3,
    minExtractions: 2,
  },
  // Princess Brrr-gitta (mirella)
  {
    id: 'mastery_mirella_shiver',
    heroId: 'mirella',
    name: 'Frostbitten Royal',
    badgeColor: '#38bdf8',
    subtitle: 'Win 1 expedition as Princess Brrr-gitta',
    minWins: 1,
  },
  {
    id: 'mastery_mirella_glacier',
    heroId: 'mirella',
    name: 'Empress of Permafrost',
    badgeColor: '#60a5fa',
    subtitle: 'Win 3 expeditions & extract twice as Princess Brrr-gitta',
    minWins: 3,
    minExtractions: 2,
  },
  // Sister Bedpania (bedpania)
  {
    id: 'mastery_bedpania_triage',
    heroId: 'bedpania',
    name: 'Field Triage Officer',
    badgeColor: '#f472b6',
    subtitle: 'Win 1 expedition as Sister Bedpania',
    minWins: 1,
  },
  {
    id: 'mastery_bedpania_matron',
    heroId: 'bedpania',
    name: 'Matron of Malpractice',
    badgeColor: '#ec4899',
    subtitle: 'Win 3 expeditions & extract twice as Sister Bedpania',
    minWins: 3,
    minExtractions: 2,
  },
  // Sir Sneaksworth (sneaksworth)
  {
    id: 'mastery_sneaksworth_cutpurse',
    heroId: 'sneaksworth',
    name: 'Squeaky Cutpurse',
    badgeColor: '#a78bfa',
    subtitle: 'Win 1 expedition as Sir Sneaksworth',
    minWins: 1,
  },
  {
    id: 'mastery_sneaksworth_phantom',
    heroId: 'sneaksworth',
    name: 'Six-Dagger Phantom',
    badgeColor: '#c084fc',
    subtitle: 'Win 3 expeditions & extract twice as Sir Sneaksworth',
    minWins: 3,
    minExtractions: 2,
  },
  // Barnaby Cogsworth, Esq. (barnaby)
  {
    id: 'mastery_barnaby_counsel',
    heroId: 'barnaby',
    name: 'Guild Compliance Counsel',
    badgeColor: '#fbbf24',
    subtitle: 'Win 1 expedition as Barnaby Cogsworth, Esq.',
    minWins: 1,
  },
  {
    id: 'mastery_barnaby_partner',
    heroId: 'barnaby',
    name: 'Senior Necro-Partner',
    badgeColor: '#eab308',
    subtitle: 'Win 3 expeditions & extract twice as Barnaby Cogsworth, Esq.',
    minWins: 3,
    minExtractions: 2,
  },
  // Porter Reginald Brassbottom (reginald)
  {
    id: 'mastery_reginald_porter',
    heroId: 'reginald',
    name: 'First-Class Bellhop',
    badgeColor: '#2dd4bf',
    subtitle: 'Win 1 expedition as Porter Reginald',
    minWins: 1,
  },
  {
    id: 'mastery_reginald_customs',
    heroId: 'reginald',
    name: 'Grand Customs Enforcer',
    badgeColor: '#14b8a6',
    subtitle: 'Win 3 expeditions & extract twice as Porter Reginald',
    minWins: 3,
    minExtractions: 2,
  },
];

function createEmptyHeroMastery(): Record<HeroId, HeroMasteryEntry> {
  const map = {} as Record<HeroId, HeroMasteryEntry>;
  for (const heroId of ALL_HERO_IDS) {
    map[heroId] = {
      heroId,
      runs: 0,
      wins: 0,
      extractions: 0,
      unlockedTitles: [],
    };
  }
  return map;
}

function createDefaultProfile(): MetaProfile {
  return {
    crowns: 120, // Starter stipend so first-time testers can engage immediately or save for higher tiers
    totalRuns: 0,
    totalExtractions: 0,
    bestScore: 0,
    unlockedRelics: ['none'],
    equippedRelicId: 'none',
    unlockedTitles: ['initiate'],
    equippedTitleId: 'initiate',
    discoveredCardIds: [],
    matchHistory: [],
    heroMastery: createEmptyHeroMastery(),
  };
}

let cachedProfile: MetaProfile | null = null;

export function resetMetaProfileCache(): void {
  cachedProfile = null;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getStorageObj(): StorageLike | null {
  try {
    const g = globalThis as {
      window?: { localStorage?: StorageLike };
      localStorage?: StorageLike;
    };
    if (g.window?.localStorage) {
      return g.window.localStorage;
    }
    if (g.localStorage) {
      return g.localStorage;
    }
  } catch {
    // Ignore storage restrictions
  }
  return null;
}

function readStorage(): string | null {
  try {
    return getStorageObj()?.getItem(STORAGE_KEY) ?? null;
  } catch {
    // Ignore storage restrictions
  }
  return null;
}

function writeStorage(profile: MetaProfile): void {
  try {
    getStorageObj()?.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage restrictions
  }
}

function nonNegInt(val: unknown, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? Math.floor(val) : fallback;
}

function sanitizeMatchHistory(raw: unknown): MatchHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const validHeroes = new Set<string>(ALL_HERO_IDS);
  const out: MatchHistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<MatchHistoryEntry>;
    const heroId = typeof rec.heroId === 'string' && validHeroes.has(rec.heroId)
      ? (rec.heroId as HeroId)
      : 'garrik';
    const deckId = isKnownDeckId(rec.deckId) ? rec.deckId : 'emerald_weald';
    out.push({
      timestamp: nonNegInt(rec.timestamp, 0),
      deckId,
      heroId,
      won: Boolean(rec.won),
      winReason: typeof rec.winReason === 'string' && rec.winReason.length > 0 ? rec.winReason : 'time_limit',
      score: nonNegInt(rec.score, 0),
      gold: nonNegInt(rec.gold, 0),
      kills: nonNegInt(rec.kills, 0),
      deaths: nonNegInt(rec.deaths, 0),
    });
    if (out.length >= MAX_MATCH_HISTORY) break;
  }
  return out;
}

function titleRequirementMet(title: HeroMasteryTitleMeta, entry: HeroMasteryEntry): boolean {
  if (title.minRuns !== undefined && entry.runs < title.minRuns) return false;
  if (title.minWins !== undefined && entry.wins < title.minWins) return false;
  if (title.minExtractions !== undefined && entry.extractions < title.minExtractions) return false;
  return true;
}

function syncHeroMasteryTitles(
  heroId: HeroId,
  entry: HeroMasteryEntry,
  profileUnlockedTitles: string[]
): string[] {
  const newlyUnlocked: string[] = [];
  const entrySet = new Set(entry.unlockedTitles);
  const profileSet = new Set(profileUnlockedTitles);
  for (const title of HERO_MASTERY_TITLES) {
    if (title.heroId !== heroId) continue;
    if (titleRequirementMet(title, entry)) {
      if (!entrySet.has(title.id)) {
        entrySet.add(title.id);
        entry.unlockedTitles.push(title.id);
        newlyUnlocked.push(title.id);
      }
      if (!profileSet.has(title.id)) {
        profileSet.add(title.id);
        profileUnlockedTitles.push(title.id);
      }
    }
  }
  return newlyUnlocked;
}

function sanitizeHeroMastery(
  raw: unknown,
  profileUnlockedTitles: string[]
): Record<HeroId, HeroMasteryEntry> {
  const result = createEmptyHeroMastery();
  const validMasteryTitleIds = new Set(HERO_MASTERY_TITLES.map((t) => t.id));
  if (raw && typeof raw === 'object') {
    const rawMap = raw as Partial<Record<HeroId, Partial<HeroMasteryEntry>>>;
    for (const heroId of ALL_HERO_IDS) {
      const src = rawMap[heroId];
      if (!src || typeof src !== 'object') continue;
      const entry = result[heroId];
      entry.runs = nonNegInt(src.runs, 0);
      entry.wins = nonNegInt(src.wins, 0);
      entry.extractions = nonNegInt(src.extractions, 0);
      if (Array.isArray(src.unlockedTitles)) {
        entry.unlockedTitles = Array.from(
          new Set(
            src.unlockedTitles.filter(
              (id): id is string => typeof id === 'string' && validMasteryTitleIds.has(id)
            )
          )
        );
      }
    }
  }
  for (const heroId of ALL_HERO_IDS) {
    syncHeroMasteryTitles(heroId, result[heroId], profileUnlockedTitles);
  }
  return result;
}

export function loadMetaProfile(): MetaProfile {
  if (cachedProfile) return cachedProfile;
  const defaults = createDefaultProfile();
  const raw = readStorage();
  if (!raw) {
    cachedProfile = defaults;
    return cachedProfile;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<MetaProfile>;
    const validRelics = new Set(EXPEDITION_RELICS.map((r) => r.id));
    const validTitles = new Set([
      ...SANCTUM_TITLES.map((t) => t.id),
      ...HERO_MASTERY_TITLES.map((t) => t.id),
    ]);
    const unlockedRelics = Array.isArray(parsed.unlockedRelics)
      ? parsed.unlockedRelics.filter((id): id is ExpeditionRelicId => validRelics.has(id))
      : defaults.unlockedRelics;
    if (!unlockedRelics.includes('none')) unlockedRelics.unshift('none');

    const unlockedTitles = Array.isArray(parsed.unlockedTitles)
      ? parsed.unlockedTitles.filter((id): id is string => validTitles.has(id))
      : [...defaults.unlockedTitles];
    if (!unlockedTitles.includes('initiate')) unlockedTitles.unshift('initiate');

    const heroMastery = sanitizeHeroMastery(parsed.heroMastery, unlockedTitles);
    const matchHistory = sanitizeMatchHistory(parsed.matchHistory);

    cachedProfile = {
      crowns: typeof parsed.crowns === 'number' && parsed.crowns >= 0 ? Math.floor(parsed.crowns) : defaults.crowns,
      totalRuns: typeof parsed.totalRuns === 'number' && parsed.totalRuns >= 0 ? Math.floor(parsed.totalRuns) : 0,
      totalExtractions:
        typeof parsed.totalExtractions === 'number' && parsed.totalExtractions >= 0
          ? Math.floor(parsed.totalExtractions)
          : 0,
      bestScore: typeof parsed.bestScore === 'number' && parsed.bestScore >= 0 ? Math.floor(parsed.bestScore) : 0,
      unlockedRelics,
      equippedRelicId:
        parsed.equippedRelicId && unlockedRelics.includes(parsed.equippedRelicId)
          ? parsed.equippedRelicId
          : 'none',
      unlockedTitles,
      equippedTitleId:
        parsed.equippedTitleId && unlockedTitles.includes(parsed.equippedTitleId)
          ? parsed.equippedTitleId
          : 'initiate',
      discoveredCardIds: Array.isArray(parsed.discoveredCardIds)
        ? Array.from(new Set(parsed.discoveredCardIds.filter((s): s is string => typeof s === 'string')))
        : [],
      matchHistory,
      heroMastery,
    };
  } catch {
    cachedProfile = defaults;
  }
  return cachedProfile;
}

export function getEquippedRelic(): ExpeditionRelicMeta {
  const p = loadMetaProfile();
  return EXPEDITION_RELICS.find((r) => r.id === p.equippedRelicId) || EXPEDITION_RELICS[0];
}

export function getEquippedTitle(): SanctumTitleMeta {
  const p = loadMetaProfile();
  const sanctum = SANCTUM_TITLES.find((t) => t.id === p.equippedTitleId);
  if (sanctum) return sanctum;
  const mastery = HERO_MASTERY_TITLES.find((t) => t.id === p.equippedTitleId);
  if (mastery) {
    return {
      id: mastery.id,
      name: mastery.name,
      cost: 0,
      badgeColor: mastery.badgeColor,
      subtitle: mastery.subtitle,
    };
  }
  return SANCTUM_TITLES[0];
}

export function purchaseRelic(id: ExpeditionRelicId): boolean {
  const profile = loadMetaProfile();
  const relic = EXPEDITION_RELICS.find((r) => r.id === id);
  if (!relic) return false;
  if (profile.unlockedRelics.includes(id)) {
    profile.equippedRelicId = id;
    writeStorage(profile);
    return true;
  }
  if (profile.crowns < relic.cost) return false;
  profile.crowns -= relic.cost;
  profile.unlockedRelics.push(id);
  profile.equippedRelicId = id;
  writeStorage(profile);
  return true;
}

export function equipRelic(id: ExpeditionRelicId): boolean {
  const profile = loadMetaProfile();
  if (!profile.unlockedRelics.includes(id)) return false;
  profile.equippedRelicId = id;
  writeStorage(profile);
  return true;
}

export function purchaseTitle(id: string): boolean {
  const profile = loadMetaProfile();
  const title = SANCTUM_TITLES.find((t) => t.id === id);
  if (!title) return false;
  if (profile.unlockedTitles.includes(id)) {
    profile.equippedTitleId = id;
    writeStorage(profile);
    return true;
  }
  if (profile.crowns < title.cost) return false;
  profile.crowns -= title.cost;
  profile.unlockedTitles.push(id);
  profile.equippedTitleId = id;
  writeStorage(profile);
  return true;
}

export function equipTitle(id: string): boolean {
  const profile = loadMetaProfile();
  const inMastery = Object.values(profile.heroMastery).some((m) => m.unlockedTitles.includes(id));
  if (!profile.unlockedTitles.includes(id)) {
    if (!inMastery) return false;
    profile.unlockedTitles.push(id);
  }
  profile.equippedTitleId = id;
  writeStorage(profile);
  return true;
}

export interface DeckCodexProgress {
  deckId: DeckThemeId;
  name: string;
  accentColor: string;
  discovered: number;
  total: number;
}

export function getMasteryStats(): { discovered: number; total: number } {
  const profile = loadMetaProfile();
  const uniqueArchetypes = new Set<string>();
  for (const rawId of profile.discoveredCardIds) {
    const norm = normalizeCodexCardId(rawId);
    if (ACTIVE_CODEX_ARCHETYPE_IDS.has(norm)) {
      uniqueArchetypes.add(norm);
    }
  }
  return {
    discovered: Math.min(TOTAL_CODEX_CARDS, uniqueArchetypes.size),
    total: TOTAL_CODEX_CARDS,
  };
}

export function getDeckCodexProgress(): DeckCodexProgress[] {
  const profile = loadMetaProfile();
  const discoveredSet = new Set(profile.discoveredCardIds.map(normalizeCodexCardId));
  return DECK_THEME_LIST.map((deck) => {
    const cards = getDeckCards(deck.id);
    let discovered = 0;
    for (const card of cards) {
      const archId = card.archetypeId || card.id;
      if (discoveredSet.has(archId)) discovered++;
    }
    return {
      deckId: deck.id,
      name: deck.name,
      accentColor: deck.accentColor,
      discovered,
      total: cards.length,
    };
  });
}

export function getHeroMastery(heroId: HeroId): HeroMasteryEntry {
  const profile = loadMetaProfile();
  return profile.heroMastery[heroId];
}

export function getHeroMasteryTitles(heroId?: HeroId): HeroMasteryTitleMeta[] {
  if (!heroId) return [...HERO_MASTERY_TITLES];
  return HERO_MASTERY_TITLES.filter((t) => t.heroId === heroId);
}

export function getMatchHistory(): MatchHistoryEntry[] {
  return [...loadMetaProfile().matchHistory];
}

function inferDeckIdFromTiles(tiles: TileData[]): DeckThemeId {
  for (const t of tiles) {
    if (t.biome === 'fountain' || !t.cardId) continue;
    const card = getCardById(t.cardId);
    if (card && isKnownDeckId(card.deckId)) return card.deckId;
  }
  return 'emerald_weald';
}

export function recordMatchPayout(
  player: PlayerState,
  tiles: TileData[],
  context?: MatchPayoutContext
): MatchPayoutBreakdown {
  const profile = loadMetaProfile();
  const scoreCrowns = Math.floor((player.score.totalScore || 0) / 25);
  const goldCrowns = Math.floor((player.gold || 0) / 10);
  const extractionCrowns = player.extracted ? 45 : 0;
  const totalEarned = Math.max(10, scoreCrowns + goldCrowns + extractionCrowns);

  profile.crowns += totalEarned;
  profile.totalRuns += 1;
  if (player.extracted) profile.totalExtractions += 1;
  profile.bestScore = Math.max(profile.bestScore, player.score.totalScore || 0);

  let newlyDiscoveredCount = 0;
  const known = new Set(profile.discoveredCardIds.map(normalizeCodexCardId));
  for (const t of tiles) {
    if (t.biome !== 'fountain' && t.cardId) {
      const normId = normalizeCodexCardId(t.cardId);
      if (ACTIVE_CODEX_ARCHETYPE_IDS.has(normId) && !known.has(normId)) {
        known.add(normId);
        newlyDiscoveredCount++;
      }
    }
  }
  profile.discoveredCardIds = Array.from(known);

  const heroId: HeroId = HERO_ROSTER[player.heroClass] ? player.heroClass : 'garrik';
  const deckId: DeckThemeId =
    context?.deckId && isKnownDeckId(context.deckId) ? context.deckId : inferDeckIdFromTiles(tiles);
  const won = context?.won !== undefined ? Boolean(context.won) : Boolean(player.extracted);
  const winReason =
    context?.winReason && context.winReason.length > 0
      ? context.winReason
      : player.extracted
        ? 'extraction'
        : 'time_limit';

  const historyEntry: MatchHistoryEntry = {
    timestamp: nonNegInt(context?.timestamp, Date.now()),
    deckId,
    heroId,
    won,
    winReason,
    score: nonNegInt(player.score.totalScore, 0),
    gold: nonNegInt(player.gold, 0),
    kills: nonNegInt(player.kills, 0),
    deaths: nonNegInt(player.deaths, 0),
  };
  profile.matchHistory = [historyEntry, ...profile.matchHistory].slice(0, MAX_MATCH_HISTORY);

  const mastery = profile.heroMastery[heroId];
  mastery.runs += 1;
  if (won) mastery.wins += 1;
  if (player.extracted) mastery.extractions += 1;
  const newlyUnlockedTitles = syncHeroMasteryTitles(heroId, mastery, profile.unlockedTitles);

  writeStorage(profile);

  return {
    scoreCrowns,
    goldCrowns,
    extractionCrowns,
    totalEarned,
    newCrownsBalance: profile.crowns,
    newlyDiscoveredCount,
    newlyUnlockedTitles,
  };
}
