import assert from 'node:assert/strict';
import type { DeckThemeId, PendingTileDraftOption } from '../../../shared/protocol.js';
import {
  THEMED_DECK_CARDS,
  cardToDraftOption,
  getCardById,
  getDeckCards,
} from '../../../shared/themedDecks.js';
import { DeckSessionManager } from '../DeckSessionManager.js';
import { MapGridAndSpineBuilder } from '../game/MapGridAndSpineBuilder.js';
import { MatchTelemetryRecorder } from '../telemetry/MatchTelemetryRecorder.js';
import { TileGenerator } from '../TileGenerator.js';

const DECKS = Object.keys(THEMED_DECK_CARDS) as DeckThemeId[];

console.log('=== Wave 4 Track A: Deck Isolation (Q3) ===');

// No default deck, no cross-deck lookup
{
  assert.throws(() => getDeckCards('not_a_deck' as DeckThemeId), /DECK_UNKNOWN/, 'unknown deck throws, never emerald_weald');
  assert.throws(() => getDeckCards(undefined as unknown as DeckThemeId), /DECK_UNKNOWN/);
  assert.throws(() => getCardById('not_a_deck' as DeckThemeId, 'anything'), /DECK_UNKNOWN/);

  let crossChecked = 0;
  for (const a of DECKS) {
    const ids = new Set(getDeckCards(a).map((c) => c.id));
    for (const card of getDeckCards(a)) {
      assert.equal(getCardById(a, card.id)?.deckId, a, `${card.id} resolves in its own deck`);
    }
    for (const b of DECKS) {
      if (a === b) continue;
      for (const card of getDeckCards(b)) {
        if (ids.has(card.id)) continue;
        assert.equal(getCardById(a, card.id), undefined, `${card.id} (${b}) must not resolve in ${a}`);
        crossChecked += 1;
      }
    }
  }
  assert.ok(crossChecked > 0, 'checked cross-deck lookups');
  // Shoe copy IDs (_a/_b) still resolve inside their own deck
  const archetype = getDeckCards('emerald_weald').find((c) => (c.copiesInShoe ?? 1) > 1)!;
  assert.equal(getCardById('emerald_weald', `${archetype.id}_b`)?.id, `${archetype.id}_b`);
  console.log('PASS D1: getDeckCards has no default and getCardById is deck-scoped.');
}

// Drafting a card from another deck fails loudly (no synthesized emerald_weald card)
{
  const foreign = cardToDraftOption(getDeckCards('ironpeak_delve')[0]);
  const pick = (opt: PendingTileDraftOption) =>
    TileGenerator.buildTileFromDraftOption('emerald_weald', opt, 1, 1, 0, 'Test');
  assert.equal(getCardById('emerald_weald', foreign.cardId), undefined, 'fixture card is foreign to emerald_weald');
  assert.throws(() => pick(foreign), /DECK_CARD_MISSING/);
  const bundle = TileGenerator.buildTileFromDraftOption('ironpeak_delve', foreign, 1, 1, 0, 'Test');
  assert.equal(bundle.tile.cardId, foreign.cardId);
  console.log('PASS D2: drafting a foreign card throws instead of synthesizing one.');
}

// Starter buffers come from the room's own deck
{
  for (const deck of DECKS) {
    const ids = new Set(getDeckCards(deck).map((c) => c.id));
    const { starterBundles } = MapGridAndSpineBuilder.buildCoreSpineAndFountains(deck);
    for (const b of starterBundles) {
      assert.ok(ids.has(b.tile.cardId), `${deck}: starter buffer ${b.tile.cardId} belongs to the deck`);
    }
  }
  console.log('PASS D3: starter buffers are drawn from the locked deck.');
}

// Unknown deck ID: throws outside production; production logs once, flags, uses emerald_weald
{
  const prevEnv = process.env.NODE_ENV;
  const prevErr = console.error;
  try {
    process.env.NODE_ENV = 'test';
    const dev = new DeckSessionManager();
    dev.startVotePhase('DEVR', [], [], 1);
    assert.throws(() => dev.lockDeck('bogus' as DeckThemeId, 1), /DECK_FALLBACK/);
    assert.equal(dev.didDeckFallback(), false);

    process.env.NODE_ENV = 'production';
    const logs: unknown[][] = [];
    console.error = (...args: unknown[]) => {
      logs.push(args);
    };
    const prod = new DeckSessionManager();
    prod.startVotePhase('PRDR', [], [], 1);
    prod.lockDeck('bogus' as DeckThemeId, 1);
    prod.lockDeck(undefined as unknown as DeckThemeId, 2);
    assert.equal(prod.getLockedDeckId(), 'emerald_weald', 'production uses emerald_weald');
    assert.equal(prod.didDeckFallback(), true);
    assert.equal(logs.length, 1, '[DECK_FALLBACK] logs once');
    assert.equal(logs[0][0], '[DECK_FALLBACK]');
    assert.deepEqual(logs[0][1], { roomId: 'PRDR', requested: 'bogus', used: 'emerald_weald' });
  } finally {
    console.error = prevErr;
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }
  console.log('PASS D4: unknown deck throws in dev; production logs [DECK_FALLBACK] once and falls back.');
}

// Telemetry carries deckFallback
{
  const finish = (flag: boolean) => {
    const rec = new MatchTelemetryRecorder();
    rec.startMatch('TEL', [], [], 17);
    rec.setDeckFallback(flag);
    return rec.finalizeMatch({
      endReason: 'RESET',
      winnerTeam: null,
      elapsedSec: 10,
      phase: 'ACT1_LAND_GRAB',
      players: [],
      tiles: [],
    })!;
  };
  assert.equal(finish(true).deckFallback, true);
  assert.equal(finish(false).deckFallback, undefined);
  console.log('PASS D5: match telemetry reports deckFallback.');
}

console.log('ALL WAVE 4A DECK ISOLATION TESTS PASSED!');
