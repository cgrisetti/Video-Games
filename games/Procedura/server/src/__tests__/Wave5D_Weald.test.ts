import assert from 'node:assert/strict';
import {
  EMERALD_WEALD_CARD_SPECS,
  EMERALD_WEALD_CUSTOM_LAYOUTS,
  EMERALD_WEALD_DECK_ID,
} from '../../../shared/decks/emeraldWeald.js';
import {
  BIOME_DEFAULTS,
  type CardSeedSpec,
  LAYOUT_SAFE_HALF,
  RESOURCE_INFO,
  SHRINE_INFO,
  isWithin64PlayableBounds,
} from '../../../shared/decks/types.js';
import type {
  CardinalDir,
  TileCardDefinition,
  TileLateGameDynamic,
  TileMidGameDynamic,
} from '../../../shared/protocol.js';
import {
  CENTREPIECE_RADIUS,
  type CentrepieceKind,
  centrepieceKindFor,
  planTileFeatures,
} from '../../../shared/tileFeatures.js';
import { TileGenerator } from '../TileGenerator.js';

function compileWealdCard(spec: CardSeedSpec, idx: number): TileCardDefinition {
  const cardNumber = idx + 1;
  const b = BIOME_DEFAULTS[spec.biome];
  const layout = spec.customLayout!;
  const numStr = String(cardNumber).padStart(2, '0');
  const baseId = `${EMERALD_WEALD_DECK_ID}_${numStr}`;
  const mid: TileMidGameDynamic = spec.explicitMidDynamic ?? 'none';
  const late: TileLateGameDynamic = spec.explicitLateDynamic ?? 'none';

  return {
    id: baseId,
    archetypeId: baseId,
    deckId: EMERALD_WEALD_DECK_ID,
    cardNumber,
    copiesInShoe: spec.copiesInShoe ?? 1,
    pokerRole: spec.pokerRole,
    forceDangerTier: spec.forceDangerTier,
    name: spec.name,
    biome: spec.biome,
    tier: spec.explicitTier ?? 'frontier',
    midGameDynamic: mid,
    midGameLabel: mid,
    lateGameDynamic: late,
    lateGameLabel: late,
    strategicTag: spec.strategicTagOverride ?? spec.name,
    description: `${spec.sightlines} Drops ${layout.resourceNodes.length}x ${RESOURCE_INFO[spec.resourceKind].name}.`,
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
    spawnerSlots: layout.spawnerSlots
      .slice(0, Math.max(1, spec.spawnerCount))
      .map(([x, z]) => [x, z] as [number, number]),
    bonusGoldCache: spec.bonusGold,
    obstacles: layout.obstacles.map((o) => ({ ...o })),
    resourceNodes: layout.resourceNodes.map((r) => ({ ...r })),
    shrineHazard:
      layout.shrineHazard ??
      (spec.shrineKind
        ? {
            kind: spec.shrineKind,
            ...SHRINE_INFO[spec.shrineKind],
            x: 0,
            z: 0,
          }
        : null),
    chestOffset: layout.chestOffset ? [layout.chestOffset[0], layout.chestOffset[1]] : [0, -5.5],
    accentColor: b.accentColor,
    centrepieceKind: spec.centrepieceKind,
    cardArchitecture: spec.cardArchitecture,
    ...(layout.authoredFeatures ? { authoredFeatures: layout.authoredFeatures } : {}),
  };
}

function expandShoe(cards: TileCardDefinition[]): TileCardDefinition[] {
  const shoe: TileCardDefinition[] = [];
  const suffixes = ['a', 'b', 'c', 'd'];
  for (const c of cards) {
    const copies = Math.max(1, c.copiesInShoe ?? 1);
    if (copies === 1) {
      shoe.push(c);
    } else {
      for (let i = 0; i < copies; i++) {
        shoe.push({ ...c, id: `${c.id}_${suffixes[i]}` });
      }
    }
  }
  return shoe;
}

function isExitLaneClear(card: TileCardDefinition, dir: CardinalDir): boolean {
  // Check a >= 10u wide (-5..+5) lane from center out to the tile edge for obstacle intrusions
  const laneHalf = 5.0;
  for (const o of card.obstacles) {
    const r = o.radius * o.scale;
    if (dir === 'N' && o.z < -2 && Math.abs(o.x) < laneHalf + r) return false;
    if (dir === 'S' && o.z > 2 && Math.abs(o.x) < laneHalf + r) return false;
    if (dir === 'E' && o.x > 2 && Math.abs(o.z) < laneHalf + r) return false;
    if (dir === 'W' && o.x < -2 && Math.abs(o.z) < laneHalf + r) return false;
  }
  return true;
}

console.log('=== Running Wave 5D-1 Verification: Emerald Weald 12 Bespoke 64x64 Cards ===');

// 1. Roster & 18-card shoe expansion
assert.equal(EMERALD_WEALD_CARD_SPECS.length, 12, 'Must define exactly 12 Emerald Weald archetypes');
assert.equal(Object.keys(EMERALD_WEALD_CUSTOM_LAYOUTS).length, 12, 'Must export 12 custom layouts');

const compiled = EMERALD_WEALD_CARD_SPECS.map((spec, idx) => compileWealdCard(spec, idx));
const shoe = expandShoe(compiled);
assert.equal(shoe.length, 18, '12 archetypes must expand to an 18-card Poker shoe');

const workhorses = compiled.filter((c) => c.pokerRole === 'suit_workhorse');
const faces = compiled.filter((c) => c.pokerRole === 'face_geometry');
const aces = compiled.filter((c) => c.pokerRole === 'ace_landmark');
assert.equal(workhorses.length, 4, '4 Suit Workhorses');
assert.equal(faces.length, 4, '4 Face Cards');
assert.equal(aces.length, 4, '4 Named Ace Landmarks');
assert.ok(
  workhorses.every((c) => (c.copiesInShoe ?? 1) === 2 && c.baseExits.length >= 3),
  'Every Suit Workhorse has 2 copies and >= 3 exits'
);
assert.ok(
  aces.every((c) => (c.copiesInShoe ?? 1) === 1 && c.tier === 'landmark'),
  'Every Ace has 1 copy and tier landmark'
);

// 2. Face card role invariants (Wave B satirical Weald names)
const byId = new Map(compiled.map((c) => [c.id, c]));
const rotary = byId.get('emerald_weald_05')!;
assert.equal(rotary.name, 'The Three-Spoke Weathervane Rotary');
assert.equal(rotary.copiesInShoe, 2);
assert.equal(rotary.baseExits.length, 4);
const tollPlank = byId.get('emerald_weald_06')!;
assert.equal(tollPlank.name, "Grommak's Toll-Plank Crossing");
assert.equal(tollPlank.copiesInShoe, 2);
assert.equal(tollPlank.baseExits.length, 2);
const vault = byId.get('emerald_weald_07')!;
assert.equal(vault.name, "The Baron's Tax-Evasion Cellar");
assert.equal(vault.copiesInShoe, 1);
assert.deepEqual(vault.baseExits, ['S']);
assert.equal(vault.forceDangerTier, 3);
assert.equal(vault.spawnerCount, 3);
const gauntlet = byId.get('emerald_weald_08')!;
assert.equal(gauntlet.name, 'The Unlicensed Tournament Pit');
assert.equal(gauntlet.copiesInShoe, 1);
assert.equal(gauntlet.spawnerCount, 3);

// 3. Unique custom obstacle footprints, unique cardArchitecture, 64x64 (-26..+26) bounds, no overlaps, clear exits
const seenFootprints = new Set<string>();
const seenArchitectures = new Set<string>();

for (const card of compiled) {
  const spec = EMERALD_WEALD_CARD_SPECS[card.cardNumber - 1];
  assert.ok(spec.customLayout, `${card.id}: must have bespoke customLayout`);
  assert.ok(card.cardArchitecture && card.cardArchitecture.length > 0, `${card.id}: must have cardArchitecture`);
  assert.ok(
    !seenArchitectures.has(card.cardArchitecture!),
    `${card.id}: duplicate cardArchitecture ${card.cardArchitecture}`
  );
  seenArchitectures.add(card.cardArchitecture!);

  assert.ok(card.obstacles.length >= 8, `${card.id}: must have rich bespoke cover (>= 8 obstacles)`);
  assert.equal(
    card.spawnerSlots.length,
    card.spawnerCount,
    `${card.id}: spawnerSlots count matches spawnerCount`
  );

  // Unique obstacle footprint signature
  const fp = card.obstacles
    .map((o) => `${o.kind}@${o.x.toFixed(1)},${o.z.toFixed(1)}`)
    .sort()
    .join('|');
  assert.ok(!seenFootprints.has(fp), `${card.id}: duplicate obstacle footprint`);
  seenFootprints.add(fp);

  // Bounds (-26..+26) & pairwise non-overlap
  for (let i = 0; i < card.obstacles.length; i++) {
    const o = card.obstacles[i];
    assert.ok(
      isWithin64PlayableBounds(o.x, o.z, o.radius * o.scale),
      `${card.id}: obstacle ${i} (${o.kind} at ${o.x},${o.z}) outside -${LAYOUT_SAFE_HALF}..+${LAYOUT_SAFE_HALF}`
    );
    for (let j = i + 1; j < card.obstacles.length; j++) {
      const b = card.obstacles[j];
      const dist = Math.hypot(o.x - b.x, o.z - b.z);
      assert.ok(
        dist >= o.radius * o.scale + b.radius * b.scale + 1.0,
        `${card.id}: obstacle ${i} overlaps obstacle ${j} (dist=${dist.toFixed(2)})`
      );
    }
  }

  for (const [sx, sz] of card.spawnerSlots) {
    assert.ok(isWithin64PlayableBounds(sx, sz, 2.0), `${card.id}: spawner (${sx},${sz}) out of bounds`);
    for (const o of card.obstacles) {
      assert.ok(
        Math.hypot(sx - o.x, sz - o.z) >= o.radius * o.scale + 2.5,
        `${card.id}: spawner (${sx},${sz}) too close to ${o.kind}`
      );
    }
  }

  for (const r of card.resourceNodes) {
    assert.ok(isWithin64PlayableBounds(r.x, r.z, 1.5), `${card.id}: resource (${r.x},${r.z}) out of bounds`);
    for (const o of card.obstacles) {
      assert.ok(
        Math.hypot(r.x - o.x, r.z - o.z) >= o.radius * o.scale + 1.5,
        `${card.id}: resource (${r.x},${r.z}) overlaps ${o.kind}`
      );
    }
  }

  assert.ok(
    isWithin64PlayableBounds(card.chestOffset[0], card.chestOffset[1], 2.0),
    `${card.id}: chestOffset out of bounds`
  );
  if (card.shrineHazard) {
    assert.ok(
      isWithin64PlayableBounds(card.shrineHazard.x, card.shrineHazard.z, card.shrineHazard.radius),
      `${card.id}: shrine out of bounds`
    );
  }

  // Wide >=10u exit corridors
  for (const dir of card.baseExits) {
    assert.ok(isExitLaneClear(card, dir), `${card.id}: exit ${dir} lane (< 10u) blocked by obstacle`);
  }

  // Valid centrepieceKind + TileGenerator build at all 4 rotations + planTileFeatures
  assert.ok(
    card.centrepieceKind && Object.prototype.hasOwnProperty.call(CENTREPIECE_RADIUS, card.centrepieceKind),
    `${card.id}: invalid centrepieceKind ${card.centrepieceKind}`
  );
  const resolvedKind = centrepieceKindFor(card.biome, card.name, card.id, card.centrepieceKind);
  assert.equal(resolvedKind, card.centrepieceKind, `${card.id}: centrepieceKindFor agrees with explicit kind`);

  const plan = planTileFeatures(card);
  assert.ok(
    card.authoredFeatures && card.authoredFeatures.length >= 1,
    `${card.id}: Wave B Weald card must declare authoredFeatures`
  );
  if (card.biome === 'whispering_forest') {
    assert.ok(
      plan.features.some((f) => f.kind === 'glowcap_brush'),
      `${card.id}: whispering_forest must place glowcap_brush`
    );
  } else if (card.biome === 'mossy_cavern') {
    assert.ok(
      plan.features.some((f) => f.kind === 'tippable_brazier'),
      `${card.id}: mossy_cavern must place tippable_brazier`
    );
  } else if (card.biome === 'ruined_market') {
    assert.ok(
      plan.features.some((f) => f.kind === 'breakable_stall'),
      `${card.id}: ruined_market must place breakable_stall`
    );
  } else if (card.biome === 'sunken_courtyard') {
    assert.ok(
      plan.features.filter((f) => f.kind === 'toppling_statue').length >= 1,
      `${card.id}: sunken_courtyard must place at least 1 toppling_statue`
    );
  }

  for (let rot = 0; rot < 4; rot++) {
    const bundle = TileGenerator.buildTileFromCard(card, 1, -1, rot, 'weald-test');
    const cp = bundle.tile.obstacles.find((o) => o.kind === 'centrepiece');
    assert.ok(cp, `${card.id} rot=${rot}: must place centrepiece obstacle cleanly`);
  }
}

// 4. All 4 Aces carry valid, distinct centrepieceKinds matching their World Echo landmarks
const aceCentrepieces = new Map<string, CentrepieceKind>();
for (const ace of aces) {
  const kind = centrepieceKindFor(ace.biome, ace.name, ace.id, ace.centrepieceKind);
  assert.ok(Object.prototype.hasOwnProperty.call(CENTREPIECE_RADIUS, kind));
  aceCentrepieces.set(ace.lateGameDynamic, kind);
}
assert.equal(aceCentrepieces.get('boss_bane_obelisk'), 'rift_crown');
assert.equal(aceCentrepieces.get('abyssal_wardstone'), 'moonwell');
assert.equal(aceCentrepieces.get('slipstream_conduit'), 'grand_statue');
assert.equal(aceCentrepieces.get('war_forge_crucible'), 'iron_barrow');

console.log(
  `PASS Wave5D_Weald: 12 bespoke 64x64 Weald archetypes -> ${shoe.length}-card shoe, ` +
    `unique layouts & architectures, >=10u exit lanes, and all 4 Ace centrepieces verified.`
);
