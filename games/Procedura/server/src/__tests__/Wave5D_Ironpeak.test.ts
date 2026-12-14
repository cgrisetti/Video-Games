import assert from 'node:assert/strict';
import {
  IRONPEAK_DELVE_CARD_SPECS,
  IRONPEAK_DELVE_CUSTOM_LAYOUTS,
  IRONPEAK_DELVE_DECK_ID,
} from '../../../shared/decks/ironpeakDelve.js';
import {
  BIOME_DEFAULTS,
  type CardSeedSpec,
  LAYOUT_SAFE_HALF,
  RESOURCE_INFO,
  isWithin64PlayableBounds,
} from '../../../shared/decks/types.js';
import {
  DECK_THEMES,
  expandDeckToShoe,
  getDeckCards,
} from '../../../shared/themedDecks.js';
import {
  CENTREPIECE_RADIUS,
  centrepieceKindFor,
  planTileFeatures,
} from '../../../shared/tileFeatures.js';
import type { TileCardDefinition } from '../../../shared/protocol.js';
import { TileGenerator } from '../TileGenerator.js';

function compileSpecForTest(spec: CardSeedSpec, idx: number): TileCardDefinition {
  const cardNumber = idx + 1;
  const numStr = String(cardNumber).padStart(2, '0');
  const id = `${IRONPEAK_DELVE_DECK_ID}_${numStr}`;
  const b = BIOME_DEFAULTS[spec.biome];
  const layout = spec.customLayout!;
  return {
    id,
    archetypeId: id,
    deckId: IRONPEAK_DELVE_DECK_ID,
    cardNumber,
    copiesInShoe: spec.copiesInShoe ?? 1,
    pokerRole: spec.pokerRole,
    forceDangerTier: spec.forceDangerTier,
    name: spec.name,
    biome: spec.biome,
    tier: spec.explicitTier ?? 'frontier',
    midGameDynamic: spec.explicitMidDynamic ?? 'none',
    midGameLabel: spec.explicitMidDynamic ?? 'none',
    lateGameDynamic: spec.explicitLateDynamic ?? 'none',
    lateGameLabel: spec.explicitLateDynamic ?? 'none',
    strategicTag: spec.strategicTagOverride ?? spec.name,
    description: `${spec.sightlines} (${RESOURCE_INFO[spec.resourceKind].name})`,
    lore: spec.lore,
    sightlines: spec.sightlines,
    mobDensity: spec.mobDensity,
    baseExits: [...spec.exits],
    edgeFeatures: {
      N: spec.edgeOverride?.N ?? (spec.exits.includes('N') ? b.secondaryEdge : b.primaryEdge),
      E: spec.edgeOverride?.E ?? (spec.exits.includes('E') ? b.secondaryEdge : b.primaryEdge),
      S: spec.edgeOverride?.S ?? (spec.exits.includes('S') ? b.secondaryEdge : b.primaryEdge),
      W: spec.edgeOverride?.W ?? (spec.exits.includes('W') ? b.secondaryEdge : b.primaryEdge),
    },
    spawnerKind: b.spawnerKind,
    spawnerName: b.spawnerName,
    spawnerCount: spec.spawnerCount,
    spawnerSlots: layout.spawnerSlots.map(([x, z]) => [x, z]),
    bonusGoldCache: spec.bonusGold,
    obstacles: layout.obstacles.map((o) => ({ ...o })),
    resourceNodes: layout.resourceNodes.map((r) => ({ ...r })),
    shrineHazard: layout.shrineHazard ? { ...layout.shrineHazard } : null,
    chestOffset: layout.chestOffset ? [layout.chestOffset[0], layout.chestOffset[1]] : [0, -5.5],
    accentColor: b.accentColor,
    centrepieceKind: spec.centrepieceKind,
    cardArchitecture: spec.cardArchitecture,
  };
}

console.log('=== Running Wave 5D-2 Verification: Ironpeak Delve 12 Poker Archetypes & 64x64 Layouts ===');

// -----------------------------------------------------------------------------
// 1. 12 Archetypes expanding to 18-card shoe
// -----------------------------------------------------------------------------
{
  assert.equal(DECK_THEMES.ironpeak_delve.cardCount, 12);
  assert.equal(DECK_THEMES.ironpeak_delve.shoeSize, 18);
  assert.equal(IRONPEAK_DELVE_CARD_SPECS.length, 12, 'Must author all 12 Ironpeak Delve archetypes');
  assert.equal(
    Object.keys(IRONPEAK_DELVE_CUSTOM_LAYOUTS).length,
    12,
    'Must define 12 bespoke entries in IRONPEAK_DELVE_CUSTOM_LAYOUTS'
  );

  const totalShoeCopies = IRONPEAK_DELVE_CARD_SPECS.reduce(
    (sum, spec) => sum + (spec.copiesInShoe ?? 1),
    0
  );
  assert.equal(totalShoeCopies, 18, '12 Ironpeak archetypes must expand to an 18-card shoe');

  const workhorses = IRONPEAK_DELVE_CARD_SPECS.filter((s) => s.pokerRole === 'suit_workhorse');
  const faces = IRONPEAK_DELVE_CARD_SPECS.filter((s) => s.pokerRole === 'face_geometry');
  const aces = IRONPEAK_DELVE_CARD_SPECS.filter((s) => s.pokerRole === 'ace_landmark');
  assert.equal(workhorses.length, 4, '4 Suit Workhorses');
  assert.equal(faces.length, 4, '4 Face Card Geometry/Risk tiles');
  assert.equal(aces.length, 4, '4 Named Ace Landmarks');

  for (const w of workhorses) {
    assert.equal(w.copiesInShoe, 2, `Workhorse ${w.name} must have copiesInShoe: 2`);
    assert.ok(w.exits.length >= 3, `Workhorse ${w.name} must have >= 3 exits`);
  }

  const byName = new Map(IRONPEAK_DELVE_CARD_SPECS.map((s) => [s.name, s]));
  assert.equal(byName.get('Ironpeak Gatehouse')!.copiesInShoe, 2);
  assert.equal(byName.get('Ironpeak Gatehouse')!.exits.length, 4);
  assert.equal(byName.get('Obsidian Gorge Choke')!.copiesInShoe, 2);
  assert.equal(byName.get('Obsidian Gorge Choke')!.exits.length, 2);
  assert.equal(byName.get('Vault of Molten Bullion')!.copiesInShoe, 1);
  assert.equal(byName.get('Vault of Molten Bullion')!.exits.length, 1);
  assert.equal(byName.get('Vault of Molten Bullion')!.forceDangerTier, 3);
  assert.equal(byName.get('Vault of Molten Bullion')!.spawnerCount, 3);
  assert.equal(byName.get('Cinderforge Proving Pit')!.copiesInShoe, 1);
  assert.equal(byName.get('Cinderforge Proving Pit')!.spawnerCount, 3);

  for (const ace of aces) {
    assert.equal(ace.copiesInShoe, 1, `Ace ${ace.name} must have copiesInShoe: 1`);
    assert.equal(ace.explicitTier, 'landmark', `Ace ${ace.name} must have tier 'landmark'`);
  }

  // Verify themedDecks registry expansion as well
  const deckArchetypes = getDeckCards('ironpeak_delve');
  assert.equal(deckArchetypes.length, 12);
  const deckShoe = expandDeckToShoe('ironpeak_delve');
  assert.equal(deckShoe.length, 18);

  console.log('PASS 1: 12 Ironpeak Delve archetypes -> 18-card Poker shoe verified.');
}

// -----------------------------------------------------------------------------
// 2. Unique 64x64 layouts within -26..+26, clear >=10u lanes, & TileGenerator build
// -----------------------------------------------------------------------------
{
  const layoutSigs = new Set<string>();
  const archNames = new Set<string>();
  const compiledCards = IRONPEAK_DELVE_CARD_SPECS.map((spec, idx) => compileSpecForTest(spec, idx));

  for (let i = 0; i < IRONPEAK_DELVE_CARD_SPECS.length; i++) {
    const spec = IRONPEAK_DELVE_CARD_SPECS[i];
    const card = compiledCards[i];
    const expectedLayout = IRONPEAK_DELVE_CUSTOM_LAYOUTS[card.id];
    assert.ok(spec.customLayout, `${card.id} (${spec.name}) must define customLayout`);
    assert.equal(
      spec.customLayout,
      expectedLayout,
      `${card.id} customLayout must match IRONPEAK_DELVE_CUSTOM_LAYOUTS['${card.id}']`
    );
    assert.ok(spec.cardArchitecture, `${card.id} must define distinct cardArchitecture`);
    assert.ok(!archNames.has(spec.cardArchitecture!), `Duplicate cardArchitecture: ${spec.cardArchitecture}`);
    archNames.add(spec.cardArchitecture!);

    const layout = spec.customLayout!;
    assert.ok(layout.obstacles.length >= 8, `${card.id} should have rich bespoke cover obstacles`);
    assert.ok(
      layout.spawnerSlots.length >= spec.spawnerCount,
      `${card.id} must supply at least spawnerCount (${spec.spawnerCount}) spawnerSlots`
    );

    // 64x64 bounds check (-26..+26)
    for (const o of layout.obstacles) {
      assert.ok(
        isWithin64PlayableBounds(o.x, o.z, o.radius * o.scale),
        `${card.id} obstacle ${o.kind} at (${o.x},${o.z}) r=${o.radius * o.scale} exceeds ±${LAYOUT_SAFE_HALF}`
      );
      // Keep open exit corridors >= 10u wide (|perp| - effRadius >= 5.0 along exit half-axis)
      const effR = o.radius * o.scale;
      if (spec.exits.includes('N') && o.z < -8) {
        assert.ok(Math.abs(o.x) - effR >= 5.0, `${card.id} obstacle blocks North >=10u exit lane at (${o.x},${o.z})`);
      }
      if (spec.exits.includes('S') && o.z > 8) {
        assert.ok(Math.abs(o.x) - effR >= 5.0, `${card.id} obstacle blocks South >=10u exit lane at (${o.x},${o.z})`);
      }
      if (spec.exits.includes('E') && o.x > 8) {
        assert.ok(Math.abs(o.z) - effR >= 5.0, `${card.id} obstacle blocks East >=10u exit lane at (${o.x},${o.z})`);
      }
      if (spec.exits.includes('W') && o.x < -8) {
        assert.ok(Math.abs(o.z) - effR >= 5.0, `${card.id} obstacle blocks West >=10u exit lane at (${o.x},${o.z})`);
      }
    }

    for (const r of layout.resourceNodes) {
      assert.ok(isWithin64PlayableBounds(r.x, r.z, 1.5), `${card.id} resource (${r.x},${r.z}) out of bounds`);
    }
    if (layout.shrineHazard) {
      assert.ok(
        isWithin64PlayableBounds(layout.shrineHazard.x, layout.shrineHazard.z, layout.shrineHazard.radius),
        `${card.id} shrine (${layout.shrineHazard.x},${layout.shrineHazard.z}) out of bounds`
      );
    }
    for (const [sx, sz] of layout.spawnerSlots) {
      assert.ok(isWithin64PlayableBounds(sx, sz, 2.0), `${card.id} spawner (${sx},${sz}) out of bounds`);
    }

    // Check full 64x64 reach (at least one element uses outer > 16.5 band)
    const maxAbs = Math.max(
      ...layout.obstacles.flatMap((o) => [Math.abs(o.x), Math.abs(o.z)]),
      ...layout.spawnerSlots.flatMap(([sx, sz]) => [Math.abs(sx), Math.abs(sz)]),
      ...layout.resourceNodes.flatMap((r) => [Math.abs(r.x), Math.abs(r.z)])
    );
    assert.ok(maxAbs >= 17.0, `${card.id} must use full 64x64 space (maxAbs=${maxAbs})`);

    const sig = layout.obstacles
      .map((o) => `${o.x}:${o.z}:${o.kind}`)
      .sort()
      .join('|');
    assert.ok(!layoutSigs.has(sig), `Duplicate obstacle layout signature on ${card.id}`);
    layoutSigs.add(sig);

    // Ensure TileGenerator builds each card cleanly with a placed centrepiece & planned features
    const bundle = TileGenerator.buildTileFromCard(card, 1, 1, 0, 'test_player');
    assert.ok(
      bundle.tile.obstacles.some((o) => o.kind === 'centrepiece'),
      `${card.id} must have room for its centrepiece`
    );
    const featPlan = planTileFeatures(card);
    assert.ok(featPlan.features.length >= 1, `${card.id} should produce interactive tile features`);
  }

  console.log('PASS 2: All 12 unique 64x64 (-26..+26) layouts, >=10u lanes & centrepiece placement verified.');
}

// -----------------------------------------------------------------------------
// 3. All 4 Aces map to Ironpeak centrepieceKinds
// -----------------------------------------------------------------------------
{
  const expectedAces: ReadonlyArray<readonly [string, string, string]> = [
    ['ironpeak_delve_09', 'Obsidian Cooling Spire', 'obsidian_cooling_spire'],
    ['ironpeak_delve_10', 'Magma-Siphon Forge', 'magma_siphon_forge'],
    ['ironpeak_delve_11', 'Deep-Shaft Lift', 'deep_shaft_lift'],
    ['ironpeak_delve_12', 'Runic Ward-Pillar', 'runic_ward_pillar'],
  ];

  for (const [id, name, expectedKind] of expectedAces) {
    const spec = IRONPEAK_DELVE_CARD_SPECS.find((s) => s.name === name);
    assert.ok(spec, `Missing Ace spec ${name}`);
    assert.equal(spec.centrepieceKind, expectedKind, `${name} spec.centrepieceKind must be ${expectedKind}`);
    assert.equal(spec.explicitLateDynamic, expectedKind, `${name} explicitLateDynamic must match ${expectedKind}`);

    const resolvedFromExplicit = centrepieceKindFor(spec.biome, spec.name, id, spec.centrepieceKind);
    const resolvedFromId = centrepieceKindFor(spec.biome, spec.name, id);
    const resolvedFromName = centrepieceKindFor(spec.biome, spec.name);
    assert.equal(resolvedFromExplicit, expectedKind);
    assert.equal(resolvedFromId, expectedKind);
    assert.equal(resolvedFromName, expectedKind);
    assert.ok(
      CENTREPIECE_RADIUS[resolvedFromId] > 0 && CENTREPIECE_RADIUS[resolvedFromId] <= 2.6,
      `${expectedKind} radius must fit <= 2.6`
    );
  }

  console.log('PASS 3: All 4 Ironpeak Ace centrepieceKinds verified.');
}

// -----------------------------------------------------------------------------
// 4. Zero overlap with Weald obstacle coordinates
// -----------------------------------------------------------------------------
{
  const wealdCards = getDeckCards('emerald_weald');
  const wealdCoords = new Set<string>();
  const wealdSigs = new Set<string>();
  for (const wc of wealdCards) {
    for (const o of wc.obstacles) {
      wealdCoords.add(`${o.x.toFixed(2)},${o.z.toFixed(2)}`);
    }
    wealdSigs.add(
      wc.obstacles
        .map((o) => `${o.x}:${o.z}:${o.kind}`)
        .sort()
        .join('|')
    );
  }

  for (const [cardId, layout] of Object.entries(IRONPEAK_DELVE_CUSTOM_LAYOUTS)) {
    const sig = layout.obstacles
      .map((o) => `${o.x}:${o.z}:${o.kind}`)
      .sort()
      .join('|');
    assert.ok(!wealdSigs.has(sig), `${cardId} must not duplicate any Weald layout`);
    for (const o of layout.obstacles) {
      const key = `${o.x.toFixed(2)},${o.z.toFixed(2)}`;
      assert.ok(
        !wealdCoords.has(key),
        `${cardId} obstacle (${key}) overlaps with Weald obstacle coordinates`
      );
    }
  }

  console.log('PASS 4: Zero overlap with Weald obstacle coordinates verified.');
}
