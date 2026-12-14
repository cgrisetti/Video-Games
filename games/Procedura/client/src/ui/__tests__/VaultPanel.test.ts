import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HERO_ROSTER } from '../../../../shared/heroData.js';
import type { DeckThemeId, HeroId, PlayerState, TileData } from '../../../../shared/protocol.js';
import { DECK_THEME_LIST } from '../../../../shared/themedDecks.js';
import {
  EXPEDITION_RELICS,
  HERO_MASTERY_TITLES,
  MAX_MATCH_HISTORY,
  PRESTIGE_KEEPSAKES,
  TOTAL_CODEX_CARDS,
  equipTitle,
  getEquippedTitle,
  getMasteryStats,
  loadMetaProfile,
  recordMatchPayout,
  resetMetaProfileCache,
} from '../MetaProgressionStore.js';
import {
  VaultPanel,
  buildVaultViewModel,
  renderVaultHtml,
} from '../VaultPanel.js';

function makePlayer(overrides: Partial<PlayerState>): PlayerState {
  return {
    id: 'p1',
    name: 'Hero',
    heroClass: 'garrik',
    team: 'crimson',
    slotIndex: 0,
    isBot: false,
    connected: true,
    ready: true,
    x: -128,
    z: -128,
    aimAngle: 0,
    vx: 0,
    vz: 0,
    animState: 'idle',
    isPlacingTile: false,
    hp: 300,
    maxHp: 300,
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
    level: 4,
    xp: 0,
    xpToNext: 200,
    gold: 240,
    bankedScore: 300,
    kills: 4,
    deaths: 1,
    hasBounty: false,
    hasBoardingPass: false,
    moveSpeed: 9,
    attackDamage: 30,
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
    extracted: false,
    extractionOrder: 0,
    currentKillStreak: 0,
    relicId: 'none',
    score: {
      mobKills: 8,
      killStreakBest: 3,
      spawnerKills: 2,
      farmingScore: 220,
      tilesExplored: 4,
      levelsGained: 3,
      minibossDamage: 400,
      minibossKillBonus: 0,
      bossHunterScore: 400,
      sabotagePlays: 1,
      sabotagedCount: 0,
      sabotageScore: 80,
      extractionBonus: 0,
      totalScore: 850,
    },
    ...overrides,
  };
}

function makeFakeContainer() {
  const listeners = new Map<string, Array<(ev: Event) => void>>();
  const el = {
    innerHTML: '',
    addEventListener(type: string, fn: (ev: Event) => void) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    removeEventListener(type: string, fn: (ev: Event) => void) {
      const list = listeners.get(type) ?? [];
      listeners.set(
        type,
        list.filter((l) => l !== fn)
      );
    },
    dispatchClick(dataset: Record<string, string>) {
      const fakeBtn = {
        dataset,
        closest(selector: string) {
          return selector === '[data-vault-action]' ? fakeBtn : null;
        },
      };
      const fakeEv = { target: fakeBtn } as unknown as Event;
      for (const fn of listeners.get('click') ?? []) {
        fn(fakeEv);
      }
    },
  };
  return el as unknown as HTMLElement & {
    dispatchClick: (dataset: Record<string, string>) => void;
  };
}

const hadStorage = 'localStorage' in globalThis;
const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => {
    mem.set(k, v);
  },
  removeItem: (k: string) => {
    mem.delete(k);
  },
  clear: () => {
    mem.clear();
  },
};

try {
  // -------------------------------------------------------------------------
  // 1. 48-Archetype Card Codex Total (4 active decks × 12 archetypes, never 108)
  // -------------------------------------------------------------------------
  mem.clear();
  resetMetaProfileCache();
  assert.equal(DECK_THEME_LIST.length, 4, 'Exactly 4 active Poker decks');
  assert.equal(TOTAL_CODEX_CARDS, 48, 'Total codex archetypes must be 48 (4 decks × 12)');
  assert.equal(getMasteryStats().total, 48, 'getMasteryStats total must report 48');

  // Duplicate shoe copies (_a, _b) must deduplicate to 1 canonical archetype
  recordMatchPayout(
    makePlayer({ heroClass: 'vaelen', extracted: false }),
    [
      { biome: 'whispering_forest', cardId: 'emerald_weald_01_a' } as TileData,
      { biome: 'whispering_forest', cardId: 'emerald_weald_01_b' } as TileData,
      { biome: 'mossy_cavern', cardId: 'ironpeak_delve_02' } as TileData,
    ],
    { deckId: 'emerald_weald', won: false, winReason: 'score_timeout', timestamp: 1700000000000 }
  );
  assert.deepEqual(
    getMasteryStats(),
    { discovered: 2, total: 48 },
    'Shoe copies deduplicate to canonical archetype count out of 48'
  );

  const codexVm = buildVaultViewModel();
  assert.equal(codexVm.codexTotal, 48);
  assert.equal(codexVm.codexDiscovered, 2);
  assert.equal(codexVm.codexDecks.length, 4);
  const codexHtml = renderVaultHtml(codexVm, 'codex');
  assert.ok(codexHtml.includes('2 / 48'), 'Codex header renders accurate 2 / 48 total');
  assert.ok(!codexHtml.includes('108'), 'Codex HTML must never reference stale 108 card count');
  console.log('PASS 1: 48-archetype Card Codex total & shoe-copy deduplication verified');

  // -------------------------------------------------------------------------
  // 2. All 16 HERO_MASTERY_TITLES viewable, unlockable, equippable & persisted
  // -------------------------------------------------------------------------
  mem.clear();
  resetMetaProfileCache();
  assert.equal(HERO_MASTERY_TITLES.length, 16, 'Expected all 16 Hero Mastery Titles');

  const heroIds = Object.keys(HERO_ROSTER) as HeroId[];
  const freshVm = buildVaultViewModel();
  assert.equal(freshVm.totalMasteryCount, 16);
  assert.equal(freshVm.unlockedMasteryCount, 0);
  assert.equal(freshVm.heroMasteryGroups.length, heroIds.length);
  const freshTitlesHtml = renderVaultHtml(freshVm, 'titles');
  for (const title of HERO_MASTERY_TITLES) {
    assert.ok(
      freshTitlesHtml.includes(title.id) && freshTitlesHtml.includes(title.name),
      `Titles tab must surface mastery title ${title.id} (${title.name})`
    );
  }
  assert.equal(
    equipTitle('mastery_vaelen_pyro'),
    false,
    'Locked mastery title cannot be equipped before unlocking'
  );

  // Unlock Abuelo's Tier 1 mastery title (1 win) and Tier 2 (3 wins & 2 extractions)
  const container = makeFakeContainer();
  let profileChangeCount = 0;
  const playedAudio: string[] = [];
  const panel = new VaultPanel({
    container,
    onProfileChange: () => {
      profileChangeCount++;
    },
    onPlayAudio: (kind) => {
      playedAudio.push(kind);
    },
  });

  const payout1 = recordMatchPayout(makePlayer({ heroClass: 'vaelen', extracted: true }), [], {
    deckId: 'ironpeak_delve',
    won: true,
    winReason: 'extraction',
    timestamp: 1700000010000,
  });
  assert.ok(
    payout1.newlyUnlockedTitles?.includes('mastery_vaelen_pyro'),
    'Winning 1 run as Abuelo unlocks Singed Pyromancer'
  );

  panel.render();
  container.dispatchClick({ vaultAction: 'equip-mastery-title', titleId: 'mastery_vaelen_pyro' });
  assert.equal(profileChangeCount, 1, 'Equipping mastery title triggers onProfileChange');
  assert.equal(playedAudio[0], 'equip');
  assert.equal(getEquippedTitle().id, 'mastery_vaelen_pyro');
  assert.equal(getEquippedTitle().name, 'Singed Pyromancer');

  // Verify persistence across cache reset (simulating full page reload)
  resetMetaProfileCache();
  assert.equal(
    loadMetaProfile().equippedTitleId,
    'mastery_vaelen_pyro',
    'Equipped mastery title persists in localStorage across reload'
  );
  assert.equal(getEquippedTitle().name, 'Singed Pyromancer');
  assert.ok(container.innerHTML.includes('Equipped ✓'), 'Equipped mastery title renders Equipped ✓ state');

  // Win 2 more (with 1 more extraction) -> unlocks Tier 2 mastery title (Grand Ash-Beard)
  recordMatchPayout(makePlayer({ heroClass: 'vaelen', extracted: true }), [], {
    deckId: 'ironpeak_delve',
    won: true,
    winReason: 'extraction',
    timestamp: 1700000020000,
  });
  const payout3 = recordMatchPayout(makePlayer({ heroClass: 'vaelen', extracted: false }), [], {
    deckId: 'frostpeak_spire',
    won: true,
    winReason: 'score_timeout',
    timestamp: 1700000030000,
  });
  assert.ok(
    payout3.newlyUnlockedTitles?.includes('mastery_vaelen_cinder'),
    '3 wins & 2 extractions as Abuelo unlocks Grand Ash-Beard'
  );
  container.dispatchClick({ vaultAction: 'equip-mastery-title', titleId: 'mastery_vaelen_cinder' });
  assert.equal(getEquippedTitle().name, 'Grand Ash-Beard');
  console.log('PASS 2: All 16 Hero Mastery Titles view, unlock, equip & reload persistence verified');

  // -------------------------------------------------------------------------
  // 3. Match History Rendering (up to 20 runs: deck, hero, winReason, K/D, gold, score)
  // -------------------------------------------------------------------------
  mem.clear();
  resetMetaProfileCache();

  // Empty state renders cleanly
  const emptyHistoryHtml = renderVaultHtml(buildVaultViewModel(), 'history');
  assert.ok(emptyHistoryHtml.includes('No Expeditions Logged Yet'), 'Empty history shows clean empty state');

  // Log 24 runs -> capped at 20, newest first
  const deckCycle: DeckThemeId[] = [
    'emerald_weald',
    'ironpeak_delve',
    'frostpeak_spire',
    'sunken_empire',
  ];
  for (let i = 0; i < 24; i++) {
    const heroId: HeroId = heroIds[i % heroIds.length];
    const deckId = deckCycle[i % deckCycle.length];
    const won = i % 2 === 0;
    recordMatchPayout(
      makePlayer({
        heroClass: heroId,
        gold: 100 + i * 10,
        kills: i % 7,
        deaths: i % 4,
        extracted: won && i % 4 === 0,
        score: {
          mobKills: 5,
          killStreakBest: 2,
          spawnerKills: 1,
          farmingScore: 100,
          tilesExplored: 2,
          levelsGained: 2,
          minibossDamage: 0,
          minibossKillBonus: 0,
          bossHunterScore: 0,
          sabotagePlays: 0,
          sabotagedCount: 0,
          sabotageScore: 0,
          extractionBonus: 0,
          totalScore: 500 + i * 25,
        },
      }),
      [],
      {
        deckId,
        won,
        winReason: i % 4 === 0 ? 'extraction' : 'score_timeout',
        timestamp: 1700000000000 + i * 60_000,
      }
    );
  }

  panel.setTab('history');
  assert.equal(panel.getTab(), 'history');
  const histVm = buildVaultViewModel();
  assert.equal(histVm.matchHistory.length, MAX_MATCH_HISTORY, 'Match history caps cleanly at 20 runs');
  const histHtml = container.innerHTML;
  const rowMatches = histHtml.match(/data-history-index="/g) ?? [];
  assert.equal(rowMatches.length, 20, 'Match History tab renders all 20 run rows');
  assert.ok(histHtml.includes('Expedition Ledger (20 / 20)'));
  assert.ok(histHtml.includes('The Whispering Weald'), 'Renders deck name');
  assert.ok(histHtml.includes('Zeppelin Extraction'), 'Renders human-readable extraction win reason');
  assert.ok(histHtml.includes('15:00 Manifest Score'), 'Renders human-readable score timeout win reason');
  assert.ok(histHtml.includes(`${100 + 23 * 10}g`), 'Renders newest run gold');
  assert.ok(histHtml.includes(`${500 + 23 * 25}`), 'Renders newest run score');
  console.log('PASS 3: Match History empty state & 20-run ledger rendering verified');

  // -------------------------------------------------------------------------
  // 4. Pure Cosmetic Prestige Keepsakes (Zero Gameplay Buff Promises)
  // -------------------------------------------------------------------------
  assert.equal(EXPEDITION_RELICS.length, 5);
  assert.strictEqual(PRESTIGE_KEEPSAKES, EXPEDITION_RELICS);
  const bannedBuffPatterns = [
    /\+25\s*starting\s*gold/i,
    /-35%/i,
    /\+20%/i,
    /\+15%\s*xp/i,
    /sidegrade/i,
    /starting gold on expedition/i,
    /damage from abyssal fog/i,
  ];
  for (const ks of EXPEDITION_RELICS) {
    assert.equal(ks.cosmeticOnly, true, `${ks.id} must be explicitly marked cosmeticOnly: true`);
    const combined = `${ks.name} ${ks.summary} ${ks.flavor}`;
    for (const rx of bannedBuffPatterns) {
      assert.equal(
        rx.test(combined),
        false,
        `Keepsake ${ks.id} must NOT contain legacy buff copy matching ${rx}: "${combined}"`
      );
    }
  }

  panel.setTab('keepsakes');
  const keepsakeHtml = container.innerHTML;
  assert.ok(keepsakeHtml.includes('100% Cosmetic'), 'Header advertises 100% Cosmetic policy');
  assert.ok(keepsakeHtml.includes('Zero Match Buffs'), 'Header advertises Zero Match Buffs');
  for (const rx of bannedBuffPatterns) {
    assert.equal(rx.test(keepsakeHtml), false, `Keepsakes HTML must not match legacy buff pattern ${rx}`);
  }

  // Purchase & equip a cosmetic keepsake (player has plenty of crowns from the 24 runs above)
  container.dispatchClick({ vaultAction: 'keepsake', keepsakeId: 'wayfarer_lantern' });
  assert.equal(loadMetaProfile().equippedRelicId, 'wayfarer_lantern');
  assert.ok(playedAudio.includes('unlock_keepsake'));
  panel.dispose();
  console.log('PASS 4: Pure cosmetic prestige keepsakes metadata & purchase/equip verified');

  // -------------------------------------------------------------------------
  // 5. Canonical #120E0A Soot-Slate / Brass CSS & Zero Opacity Fade-In Check
  // -------------------------------------------------------------------------
  const css = readFileSync(new URL('../../styles/vault-panel.css', import.meta.url), 'utf8');
  assert.ok(
    css.toLowerCase().includes('#120e0a'),
    'vault-panel.css must use canonical #120E0A warm soot-slate token'
  );
  assert.equal(
    /transition:\s*opacity|@keyframes[^}]*opacity:\s*0/i.test(css),
    false,
    'vault-panel.css must not use opacity fade-in transitions'
  );
  console.log('PASS 5: Canonical #120E0A palette & zero opacity fade-in verified');
} finally {
  if (!hadStorage) {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  } else {
    (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
  }
}

console.log('ALL VAULT PANEL (PRO-12) CLIENT TESTS PASSED!');
