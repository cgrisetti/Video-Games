import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  deckPaletteForCard,
  deckPaletteForDeck,
  groundTintForBiome,
  resetDeckFallbackLogForTests,
} from '../GroundSurfaces.js';
import { claimRingColor, isClaimActive } from '../../entities/lootClaim.js';

const c = new THREE.Color();

// Known decks resolve to their own palette (Q3 + M-19)
deckPaletteForDeck('ironpeak_delve', c, true);
assert.ok(c.b > c.r, 'ironpeak ground is cool desaturated slate (under warm ember key light)');
deckPaletteForDeck('frostpeak_spire', c, true);
assert.ok(c.b > c.r, 'frostpeak is cold glacial slate/ice');
deckPaletteForDeck('emerald_weald', c, true);
assert.ok(c.g > c.b, 'emerald weald is warm green-gold');
deckPaletteForDeck('sunken_empire', c, true);
assert.ok(c.g > c.r && c.b > c.r, 'sunken empire has teal-and-gilt cool bias');

// Unknown / missing deck throws in dev
assert.throws(() => deckPaletteForDeck('not_a_deck', c, true), /DECK_FALLBACK/);
assert.throws(() => deckPaletteForDeck(null, c, true), /DECK_FALLBACK/);
assert.throws(() => deckPaletteForDeck(undefined, c, true), /DECK_FALLBACK/);

// Prod: logs once, uses Emerald, never white
const errors: unknown[][] = [];
const origError = console.error;
console.error = (...args: unknown[]) => {
  errors.push(args);
};
try {
  resetDeckFallbackLogForTests();
  deckPaletteForDeck('mystery', c, false);
  const emerald = new THREE.Color();
  deckPaletteForDeck('emerald_weald', emerald, true);
  assert.deepEqual(c.toArray(), emerald.toArray(), 'fallback is the Emerald palette');
  assert.notDeepEqual(c.toArray(), [1, 1, 1], 'never white');
  deckPaletteForDeck('mystery', c, false);
  deckPaletteForDeck(null, c, false);
  assert.equal(errors.length, 1, 'logged once per session');
  assert.equal(errors[0][0], '[DECK_FALLBACK]');
} finally {
  console.error = origError;
}

// Structural tiles (home fountains, (0,0) Drawbridge Crucible) are an explicit neutral wash
resetDeckFallbackLogForTests();
deckPaletteForCard('fountain_crimson', c);
assert.deepEqual(c.toArray(), [1, 1, 1]);
deckPaletteForCard('spine_drawbridge', c);
assert.deepEqual(c.toArray(), [1, 1, 1]);

// C-09: legacy vertical-spine biomes carry no special spine tint
for (const legacySpine of ['waterfall', 'boss_transition', 'zeppelin_zone'] as const) {
  groundTintForBiome(legacySpine, c);
  assert.deepEqual(c.toArray(), [1, 1, 1], `${legacySpine} carries no legacy vertical-spine tint`);
}

// Gold pile claim ring (Q5)
const loot = { claimTeam: 'crimson' as const, claimUntilSec: 100 };
assert.equal(isClaimActive(loot, 99.9), true);
assert.equal(isClaimActive(loot, 100), false);
assert.equal(claimRingColor(loot, 50), 0xd93829);
assert.equal(claimRingColor({ claimTeam: 'cobalt', claimUntilSec: 100 }, 50), 0x2b7ce9);
assert.equal(claimRingColor(loot, 101), null, 'neutral gold after the claim window');
assert.equal(claimRingColor({}, 0), null, 'no claim data means no ring');

console.log('Wave4D_DeckTint: ok');
