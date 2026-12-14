import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { Server as SocketIOServer, Socket } from 'socket.io';
import { EventCardDeck } from '../EventCardDeck.js';
import { GameRoom } from '../GameRoom.js';
import {
  DECK_SIGNATURE_SHOP_ITEMS,
  SHOP_ITEMS,
  SHOPS,
  getDeckShopConfig,
  getTileShopAnchor,
  type LandmarkShopId,
} from '../../../shared/shopCatalog.js';
import { HERO_ROSTER } from '../../../shared/heroData.js';
import type {
  DeckThemeId,
  EventCardType,
  HeroId,
  PlayerState,
  TileData,
} from '../../../shared/protocol.js';
import { SHOP_ICONS } from '../../../client/src/ui/ShopIcons.js';
import {
  HERO_MASTERY_TITLES,
  MAX_MATCH_HISTORY,
  equipTitle,
  getEquippedTitle,
  getHeroMastery,
  getHeroMasteryTitles,
  getMatchHistory,
  loadMetaProfile,
  recordMatchPayout,
  resetMetaProfileCache,
} from '../../../client/src/ui/MetaProgressionStore.js';

const ALL_DECKS: DeckThemeId[] = [
  'emerald_weald',
  'ironpeak_delve',
  'frostpeak_spire',
  'sunken_empire',
];

const ALL_CARD_KINDS: EventCardType[] = [
  'ambush',
  'barricade',
  'second_wind',
  'greed',
  'haste_banner',
  'thunder_scroll',
];

const LANDMARK_SHOPS: LandmarkShopId[] = ['war_forge', 'wellspring', 'vein', 'champion'];

function createMockSocket(id: string): Socket {
  const s = new EventEmitter() as unknown as Socket & {
    id: string;
    data: Record<string, unknown>;
    join: () => void;
    leave: () => void;
  };
  s.id = id;
  s.data = {};
  s.join = () => {};
  s.leave = () => {};
  return s;
}

function createMockIo(sent: Array<{ event: string; payload: unknown }>): SocketIOServer {
  const io = {
    to: () => ({
      emit: (event: string, payload: unknown) => {
        sent.push({ event, payload });
      },
    }),
    emit: (event: string, payload: unknown) => {
      sent.push({ event, payload });
    },
  };
  return io as unknown as SocketIOServer;
}

function makeTestPlayer(heroClass: HeroId, overrides: Partial<PlayerState> = {}): PlayerState {
  const meta = HERO_ROSTER[heroClass];
  return {
    id: `p_${heroClass}`,
    name: meta.shortName,
    heroClass,
    ready: true,
    connected: true,
    isBot: false,
    slotIndex: 0,
    team: 'crimson',
    kills: 4,
    deaths: 1,
    hasBounty: false,
    hasBoardingPass: false,
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    aimAngle: 0,
    animState: 'idle',
    isPlacingTile: false,
    hp: meta.maxHp,
    maxHp: meta.maxHp,
    armorStacks: 0,
    selfBurnStacks: 0,
    selfBurnTimer: 0,
    rehealTimer: 0,
    selfChillTimer: 0,
    shieldHp: 0,
    shieldMaxHp: 0,
    shieldTimer: 0,
    rootTimer: 0,
    hiccupStacks: 0,
    hiccupDecayTimer: 0,
    hiccupVulnerableTimer: 0,
    wardImmortalTimer: 0,
    armorShredTimer: 0,
    armorShredPct: 0,
    grievousBurnTimer: 0,
    shopCooldowns: {},
    level: 5,
    xp: 0,
    xpToNext: 200,
    gold: 250,
    bankedScore: 100,
    moveSpeed: meta.moveSpeed,
    attackDamage: meta.baseDamage,
    respawnTimer: 0,
    cooldowns: { lmb: 0, q: 0, w: 0, e: 0, r: 0 },
    activeBuffs: { speed: 0, damage: 0, shield: 0, chilled: 0, burning: 0 },
    skillNodes: [],
    skillPoints: 0,
    skillTimers: {},
    skillStacks: {},
    upgrades: { damageTier: 0, maxHpTier: 0, speedTier: 0 },
    cards: [],
    pendingDraft: null,
    extracted: true,
    extractionOrder: 1,
    currentKillStreak: 2,
    relicId: 'none',
    score: {
      mobKills: 12,
      killStreakBest: 2,
      spawnerKills: 2,
      farmingScore: 300,
      tilesExplored: 4,
      levelsGained: 4,
      minibossDamage: 500,
      minibossKillBonus: 200,
      bossHunterScore: 700,
      sabotagePlays: 1,
      sabotagedCount: 0,
      sabotageScore: 120,
      extractionBonus: 400,
      totalScore: 1520,
    },
    ...overrides,
  };
}

// ============================================================================
// 1. EventCardDeck per-deck Gotcha card flavor & backward compatibility
// ============================================================================
{
  const defaultDrawn = Array.from({ length: 6 }, () => EventCardDeck.drawCard());
  const defaultKinds = new Set(defaultDrawn.map((c) => c.kind));
  assert.equal(defaultKinds.size, 6, 'drawCard() cycles all 6 EventCardType kinds');
  for (const kind of ALL_CARD_KINDS) {
    assert.ok(defaultKinds.has(kind), `Default drawCard() includes ${kind}`);
  }
  const defaultAmbush = defaultDrawn.find((c) => c.kind === 'ambush')!;
  assert.equal(defaultAmbush.name, 'Ambush!', 'No-arg drawCard() keeps backward-compatible name');
  assert.equal(defaultAmbush.subtitle, 'Zombies!!! Gotcha Card');

  for (const deckId of ALL_DECKS) {
    const deckCards = Array.from({ length: 6 }, () => EventCardDeck.drawCard(deckId));
    const kinds = new Set(deckCards.map((c) => c.kind));
    assert.equal(kinds.size, 6, `${deckId} cycles all 6 existing EventCardType kinds`);
    for (const c of deckCards) {
      assert.ok(ALL_CARD_KINDS.includes(c.kind), `Card kind ${c.kind} must remain a valid EventCardType`);
      assert.ok(c.name.length > 0 && c.subtitle.length > 0 && c.description.length > 0);
    }
    const ambush = deckCards.find((c) => c.kind === 'ambush')!;
    assert.notEqual(
      ambush.name,
      defaultAmbush.name,
      `${deckId} ambush card should have realm-flavored name override`
    );
  }

  // Distinct names across all 4 decks for the same card kind
  const ambushNames = new Set(ALL_DECKS.map((d) => EventCardDeck.getCardTemplate('ambush', d).name));
  assert.equal(ambushNames.size, 4, 'All 4 decks have distinct Ambush flavor names');
}

// ============================================================================
// 2. Landmark Shop configs, backward-compat SHOP_ITEMS, and GameRoom integration
// ============================================================================
{
  const expectedBaseKeys = [
    'haste_tonic',
    'might_draught',
    'aegis_charm',
    'healing_draught',
    'forge_whetstone',
    'forge_battle_brew',
    'forge_spare_anvil',
    'well_clean_water',
    'well_second_wind',
    'well_bath_salts',
    'vein_pocket_mithril',
    'vein_crystal_shard',
    'vein_ore_boots',
    'champ_pauldrons',
    'champ_brag_ribbon',
    'champ_half_portion',
  ];
  for (const key of expectedBaseKeys) {
    assert.ok(SHOP_ITEMS[key], `Existing SHOP_ITEMS key ${key} must remain intact`);
  }
  assert.equal(SHOPS.war_forge.itemIds.length, 3, 'Base SHOPS.war_forge remains 3 items');
  assert.equal(SHOPS.fountain.itemIds.length, 4, 'Base SHOPS.fountain remains 4 items');

  // Verify each deck has a valid signature item with existing ShopItemEffect fields & icon
  const validEffectKeys = new Set([
    'heal',
    'cleanse',
    'speed',
    'damage',
    'shield',
    'xp',
    'resetCooldowns',
  ]);
  for (const deckId of ALL_DECKS) {
    const sigId = DECK_SIGNATURE_SHOP_ITEMS[deckId];
    const sigItem = SHOP_ITEMS[sigId];
    assert.ok(sigItem, `${deckId} signature item ${sigId} must exist in SHOP_ITEMS`);
    assert.ok(SHOP_ICONS[sigItem.icon], `${sigId} icon ${sigItem.icon} must exist in SHOP_ICONS`);
    const fxKeys = Object.keys(sigItem.effect);
    assert.ok(fxKeys.length > 0, `${sigId} must define at least one effect`);
    for (const k of fxKeys) {
      assert.ok(validEffectKeys.has(k), `${sigId} effect key ${k} must be an existing ShopItemEffect field`);
    }

    // Fountain stays standard
    const fountainCfg = getDeckShopConfig('fountain', deckId);
    assert.deepEqual(fountainCfg.itemIds, SHOPS.fountain.itemIds);

    // Every landmark shop gets realm-flavored header + signature item
    for (const shopId of LANDMARK_SHOPS) {
      const cfg = getDeckShopConfig(shopId, deckId);
      assert.notEqual(cfg.title, SHOPS[shopId].title, `${deckId}/${shopId} should have realm-flavored title`);
      assert.equal(cfg.signatureItemId, sigId);
      assert.ok(cfg.itemIds.includes(sigId), `${deckId}/${shopId} includes signature item ${sigId}`);
      for (const baseId of SHOPS[shopId].itemIds) {
        assert.ok(cfg.itemIds.includes(baseId), `${deckId}/${shopId} keeps base item ${baseId}`);
      }
      assert.ok(SHOP_ICONS[cfg.emblem], `${deckId}/${shopId} emblem ${cfg.emblem} exists in SHOP_ICONS`);
    }
  }

  // Fallback with null deckId keeps base SHOPS config
  assert.equal(getDeckShopConfig('war_forge', null).title, SHOPS.war_forge.title);
  assert.deepEqual(getDeckShopConfig('war_forge', null).itemIds, SHOPS.war_forge.itemIds);

  // GameRoom integration: locked deck Gotcha cards + deck-signature shop purchases
  const sent: Array<{ event: string; payload: unknown }> = [];
  const room = new GameRoom(createMockIo(sent), 'W6E1');
  const r = room as any;
  clearInterval(r.tickInterval);
  room.addPlayer(createMockSocket('h1'));
  room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'vaelen', ready: true });
  room.handleCastDeckVote('h1', { deckId: 'ironpeak_delve', lock: true });

  // Force through opening draft into playing
  r.startOpeningDraft('ironpeak_delve');
  const me: PlayerState = r.players.get('h1').state;
  const ironpeakStarterCardNames = new Set(
    EventCardDeck.getDeckTemplates('ironpeak_delve').map((t) => t.name)
  );
  assert.ok(
    me.cards.length === 1 && ironpeakStarterCardNames.has(me.cards[0].name),
    'Starter card drawn at match start uses locked deck flavor'
  );
  r.giveCardToPlayer(me);
  assert.equal(me.cards.length, 2);
  assert.ok(
    ironpeakStarterCardNames.has(me.cards[1].name),
    'Mid-match drawn card uses locked deck flavor'
  );

  // Landmark shop accepts Ironpeak signature item, rejects Sunken Empire signature item
  r.phase = 'playing';
  const tile = Array.from(r.tiles.values() as Iterable<TileData>).find((t) => t.gridX < 0)!;
  tile.tier = 'landmark';
  tile.midGameDynamic = 'war_forge_aura';
  tile.owner = 'crimson';
  const anchor = getTileShopAnchor(tile);
  me.x = anchor.x;
  me.z = anchor.z;
  me.gold = 500;
  me.activeBuffs.chilled = 3;

  room.handleBuyShopItem('h1', { itemId: 'sunken_brine_ambrosia', tileId: tile.id });
  let shopRes = sent.filter((m) => m.event === 'shop_result').at(-1)!.payload as { ok: boolean };
  assert.equal(shopRes.ok, false, 'Cannot buy another deck signature item at Ironpeak War Forge');

  room.handleBuyShopItem('h1', { itemId: 'ironpeak_cinder_draught', tileId: tile.id });
  shopRes = sent.filter((m) => m.event === 'shop_result').at(-1)!.payload as { ok: boolean };
  assert.equal(shopRes.ok, true, 'Can buy Ironpeak signature item at claimed landmark');
  assert.ok(me.activeBuffs.damage >= 16, 'Ironpeak signature item applies damage buff');
  assert.equal(me.activeBuffs.chilled, 0, 'Ironpeak signature item cleanses Chill');
}

// ============================================================================
// 3. MetaProgressionStore migration, matchHistory cap (20), and heroMastery
// ============================================================================
{
  const storageMap = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => storageMap.get(k) ?? null,
    setItem: (k: string, v: string) => {
      storageMap.set(k, v);
    },
    removeItem: (k: string) => {
      storageMap.delete(k);
    },
    clear: () => {
      storageMap.clear();
    },
    key: (i: number) => Array.from(storageMap.keys())[i] ?? null,
    get length() {
      return storageMap.size;
    },
  };
  (globalThis as { localStorage?: unknown }).localStorage = mockStorage;

  // Test legacy v1 migration without data loss
  resetMetaProfileCache();
  storageMap.set(
    'procedura_meta_v1',
    JSON.stringify({
      crowns: 777,
      totalRuns: 9,
      totalExtractions: 5,
      bestScore: 2400,
      unlockedRelics: ['none', 'bounty_seal'],
      equippedRelicId: 'bounty_seal',
      unlockedTitles: ['initiate', 'crown_seeker'],
      equippedTitleId: 'crown_seeker',
      discoveredCardIds: ['emerald_weald_01', 'ironpeak_delve_02'],
    })
  );

  const migrated = loadMetaProfile();
  assert.equal(migrated.crowns, 777);
  assert.equal(migrated.totalRuns, 9);
  assert.equal(migrated.totalExtractions, 5);
  assert.equal(migrated.bestScore, 2400);
  assert.equal(migrated.equippedRelicId, 'bounty_seal');
  assert.equal(migrated.equippedTitleId, 'crown_seeker');
  assert.deepEqual(migrated.discoveredCardIds, ['emerald_weald_01', 'ironpeak_delve_02']);
  assert.deepEqual(migrated.matchHistory, []);
  const allHeroes = Object.keys(HERO_ROSTER) as HeroId[];
  assert.equal(allHeroes.length, 8);
  for (const h of allHeroes) {
    assert.ok(migrated.heroMastery[h], `Migrated profile initializes heroMastery for ${h}`);
    assert.equal(migrated.heroMastery[h].runs, 0);
    assert.ok(getHeroMasteryTitles(h).length >= 1, `${h} has unlockable mastery title(s)`);
  }

  // Test matchHistory capping at 20 + heroMastery progression & title unlocks across all 8 heroes
  resetMetaProfileCache();
  storageMap.clear();
  for (let i = 0; i < 25; i++) {
    const heroId = allHeroes[i % allHeroes.length];
    const deckId = ALL_DECKS[i % ALL_DECKS.length];
    const player = makeTestPlayer(heroId, {
      gold: 100 + i,
      kills: i % 6,
      deaths: i % 3,
      extracted: true,
    });
    const fakeTiles = [
      {
        biome: 'whispering_forest',
        cardId: `${deckId}_01`,
      } as TileData,
    ];
    recordMatchPayout(player, fakeTiles, {
      deckId,
      won: true,
      winReason: i % 2 === 0 ? 'extraction' : 'time_limit',
      timestamp: 1000 + i,
    });
  }

  const history = getMatchHistory();
  assert.equal(history.length, MAX_MATCH_HISTORY, 'matchHistory is capped at 20 entries');
  assert.equal(history[0].timestamp, 1024, 'Newest entry is first');
  assert.equal(history[19].timestamp, 1005, 'Oldest retained entry is index 5 (25 total - 20)');
  assert.ok(
    'deckId' in history[0] &&
      'heroId' in history[0] &&
      'won' in history[0] &&
      'winReason' in history[0] &&
      'score' in history[0] &&
      'gold' in history[0] &&
      'kills' in history[0] &&
      'deaths' in history[0],
    'matchHistory entry contains all required compact fields'
  );

  // Every hero played >= 3 times with wins & extractions -> mastery titles unlocked for all 8 heroes!
  for (const h of allHeroes) {
    const mastery = getHeroMastery(h);
    assert.ok(mastery.runs >= 3 && mastery.wins >= 3 && mastery.extractions >= 3, `${h} stats tracked`);
    const titlesForHero = HERO_MASTERY_TITLES.filter((t) => t.heroId === h);
    assert.ok(titlesForHero.length >= 2);
    for (const title of titlesForHero) {
      assert.ok(
        mastery.unlockedTitles.includes(title.id),
        `${h} unlocked mastery title ${title.id}`
      );
    }
  }

  // Equipping a hero mastery title persists across reload
  assert.equal(equipTitle('mastery_reginald_customs'), true);
  resetMetaProfileCache();
  assert.equal(getEquippedTitle().id, 'mastery_reginald_customs');
}

console.log('PASS: Wave6E Deck Gotcha cards, Landmark Shops, and MetaProgressionStore verified.');
