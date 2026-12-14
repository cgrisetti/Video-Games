import assert from 'node:assert/strict';
import {
  HERO_ROSTER,
  TILE_WORLD_SIZE,
  normalizeRotation,
  oppositeDir,
  type CardinalDir,
  type HeroId,
} from '../protocol.js';
import {
  DECK_THEME_LIST,
  THEMED_DECK_CARDS,
  expandDeckToShoe,
  getDeckCards,
  isKnownDeckId,
} from '../themedDecks.js';
import {
  DECK_WORLD_BOSS_MAP,
  WORLD_BOSSES,
  WORLD_ECHOES,
  getWorldBossById,
  getWorldBossForDeck,
  getWorldBossIdForDeck,
} from '../worldBosses.js';
import {
  SKILL_TREES,
  unspentSkillPoints,
} from '../skillTrees.js';
import {
  MAX_HERO_LEVEL,
  computeRespawnSeconds,
  xpToNextLevel,
} from '../balanceConfig.js';

// 1. Canonical geometry & protocol helpers
{
  assert.equal(TILE_WORLD_SIZE, 64, 'Post-Wave 4 canonical TILE_WORLD_SIZE must be 64');
  assert.equal(normalizeRotation(0), 0);
  assert.equal(normalizeRotation(1), 1);
  assert.equal(normalizeRotation(4), 0);
  assert.equal(normalizeRotation(-1), 3);
  assert.equal(normalizeRotation(5), 1);

  const pairs: Array<[CardinalDir, CardinalDir]> = [
    ['N', 'S'],
    ['S', 'N'],
    ['E', 'W'],
    ['W', 'E'],
  ];
  for (const [dir, opp] of pairs) {
    assert.equal(oppositeDir(dir), opp);
  }
}

// 2. Hero roster & skill tree parity (all 8 heroes)
{
  const heroIds = Object.keys(HERO_ROSTER) as HeroId[];
  assert.equal(heroIds.length, 8, 'Expected 8 playable heroes in HERO_ROSTER');

  for (const heroId of heroIds) {
    const hero = HERO_ROSTER[heroId];
    assert.ok(hero.name.length > 0, `Hero ${heroId} must have a non-empty name`);
    assert.ok(
      hero.abilities.lmb && hero.abilities.q && hero.abilities.w && hero.abilities.r,
      `Hero ${heroId} must define lmb/q/w/r abilities`
    );
    const tree = SKILL_TREES[heroId];
    assert.ok(tree, `Hero ${heroId} must have a matching entry in SKILL_TREES`);
    assert.equal(tree.paths.length, 2, `Hero ${heroId} skill tree must define 2 paths`);
    const totalNodes = tree.paths.reduce((sum, path) => sum + path.nodes.length, 0);
    assert.ok(totalNodes >= 12, `Hero ${heroId} skill tree must define nodes across both paths`);
  }

  assert.equal(unspentSkillPoints({ heroClass: 'garrik', level: 1, skillNodes: [] }), 1);
  assert.equal(unspentSkillPoints({ heroClass: 'garrik', level: 4, skillNodes: ['a'] }), 3);
}

// 3. Active 4-deck Poker shoe & World Boss parity
{
  assert.equal(DECK_THEME_LIST.length, 4, 'Expected 4 active themed decks');
  assert.equal(isKnownDeckId('sunken_empire'), true, 'sunken_empire must be an active deck');
  assert.equal(isKnownDeckId('nonexistent_deck'), false);

  for (const deck of DECK_THEME_LIST) {
    const cards = getDeckCards(deck.id);
    assert.ok(cards.length >= 12, `Deck ${deck.id} must define at least 12 distinct cards`);
    assert.equal(THEMED_DECK_CARDS[deck.id].length, cards.length);

    const shoe = expandDeckToShoe(deck.id);
    assert.ok(shoe.length >= cards.length, `Expanded shoe for ${deck.id} must be >= card defs`);

    const bossId = getWorldBossIdForDeck(deck.id);
    assert.equal(DECK_WORLD_BOSS_MAP[deck.id], bossId);
    const boss = getWorldBossForDeck(deck.id);
    assert.equal(boss.id, bossId);
    assert.equal(getWorldBossById(bossId).deckId, deck.id);
    assert.equal(boss.abilities.length, 3, `Boss ${bossId} must define 3 abilities`);
    assert.ok(boss.stats.maxHp > 0 && boss.stats.moveSpeed > 0);
  }

  assert.equal(Object.keys(WORLD_BOSSES).length, 4);
  assert.equal(Object.keys(WORLD_ECHOES).length, 16);
}

// 4. Balance progression invariants
{
  let prevXp = 0;
  for (let lvl = 1; lvl < MAX_HERO_LEVEL; lvl++) {
    const req = xpToNextLevel(lvl);
    assert.ok(req > prevXp, `xpToNextLevel(${lvl})=${req} must increase monotonically`);
    prevXp = req;
  }

  const earlyRespawn = computeRespawnSeconds(1, 1);
  const lateRespawn = computeRespawnSeconds(3, 10);
  assert.ok(earlyRespawn > 0 && lateRespawn >= earlyRespawn);
}

console.log('[SharedContracts.test] PASS (protocol, hero/skill, 4-deck/boss, balance invariants verified)');
