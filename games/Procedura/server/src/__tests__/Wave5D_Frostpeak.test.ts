import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  BIOME_DEFAULTS,
  type CardSeedSpec,
  LAYOUT_SAFE_HALF,
  RESOURCE_INFO,
  SHRINE_INFO,
  isWithin64PlayableBounds,
} from '../../../shared/decks/types.js';
import {
  FROSTPEAK_SPIRE_CARD_SPECS,
  FROSTPEAK_SPIRE_CUSTOM_LAYOUTS,
  FROSTPEAK_SPIRE_DECK_ID,
} from '../../../shared/decks/frostpeakSpire.js';
import { EMERALD_WEALD_CUSTOM_LAYOUTS } from '../../../shared/decks/emeraldWeald.js';
import { IRONPEAK_DELVE_CUSTOM_LAYOUTS } from '../../../shared/decks/ironpeakDelve.js';
import { getDeckCards } from '../../../shared/themedDecks.js';
import { centrepieceKindFor, planTileFeatures } from '../../../shared/tileFeatures.js';
import type { TileCardDefinition } from '../../../shared/protocol.js';
import { TileGenerator } from '../TileGenerator.js';
import {
  FROSTPEAK_SPIRE_PROP_THEME,
  frostpeakSpireDioramaFactory,
} from '../../../client/src/scene/decks/frostpeakSpireDioramas.js';

console.log('=== Running Wave 5D Frostpeak Spire Verification ===');

function compileFrostpeakSpec(spec: CardSeedSpec, idx: number): TileCardDefinition {
  const cardNumber = idx + 1;
  const numStr = String(cardNumber).padStart(2, '0');
  const id = `${FROSTPEAK_SPIRE_DECK_ID}_${numStr}`;
  const b = BIOME_DEFAULTS[spec.biome];
  const custom = spec.customLayout!;
  return {
    id,
    archetypeId: id,
    deckId: FROSTPEAK_SPIRE_DECK_ID,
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
    description: spec.sightlines,
    lore: spec.lore,
    sightlines: spec.sightlines,
    mobDensity: spec.mobDensity,
    baseExits: [...spec.exits],
    edgeFeatures: {
      N: spec.exits.includes('N') ? b.secondaryEdge : b.primaryEdge,
      E: spec.exits.includes('E') ? b.secondaryEdge : b.primaryEdge,
      S: spec.exits.includes('S') ? b.secondaryEdge : b.primaryEdge,
      W: spec.exits.includes('W') ? b.secondaryEdge : b.primaryEdge,
      ...(spec.edgeOverride ?? {}),
    },
    spawnerKind: b.spawnerKind,
    spawnerName: b.spawnerName,
    spawnerCount: spec.spawnerCount,
    spawnerSlots: custom.spawnerSlots.slice(0, spec.spawnerCount),
    bonusGoldCache: spec.bonusGold,
    obstacles: custom.obstacles,
    resourceNodes: custom.resourceNodes,
    shrineHazard:
      custom.shrineHazard ??
      (spec.shrineKind
        ? {
            kind: spec.shrineKind,
            name: SHRINE_INFO[spec.shrineKind].name,
            description: SHRINE_INFO[spec.shrineKind].description,
            x: 0,
            z: 0,
            radius: SHRINE_INFO[spec.shrineKind].radius,
            isHazard: SHRINE_INFO[spec.shrineKind].isHazard,
          }
        : null),
    chestOffset: custom.chestOffset ?? [0, -5.5],
    accentColor: b.accentColor,
    centrepieceKind: spec.centrepieceKind,
    cardArchitecture: spec.cardArchitecture,
  };
}

function obstacleSignature(obstacles: readonly { x: number; z: number }[]): string {
  return obstacles
    .map((o) => `${o.x.toFixed(2)},${o.z.toFixed(2)}`)
    .sort()
    .join('|');
}

// -----------------------------------------------------------------------------
// 1. 12 Archetypes -> 18-Card Poker Shoe Composition
// -----------------------------------------------------------------------------
assert.equal(FROSTPEAK_SPIRE_DECK_ID, 'frostpeak_spire');
assert.equal(FROSTPEAK_SPIRE_CARD_SPECS.length, 12, 'Must author all 12 Frostpeak archetypes');
assert.equal(
  Object.keys(FROSTPEAK_SPIRE_CUSTOM_LAYOUTS).length,
  12,
  'Must export 12 custom layouts in FROSTPEAK_SPIRE_CUSTOM_LAYOUTS'
);

const shoeSize = FROSTPEAK_SPIRE_CARD_SPECS.reduce((sum, s) => sum + (s.copiesInShoe ?? 1), 0);
assert.equal(shoeSize, 18, '12 Frostpeak archetypes must expand to an 18-card shoe');

const workhorses = FROSTPEAK_SPIRE_CARD_SPECS.filter((s) => s.pokerRole === 'suit_workhorse');
const faces = FROSTPEAK_SPIRE_CARD_SPECS.filter((s) => s.pokerRole === 'face_geometry');
const aces = FROSTPEAK_SPIRE_CARD_SPECS.filter((s) => s.pokerRole === 'ace_landmark');

assert.equal(workhorses.length, 4, '4 Suit Workhorses');
assert.ok(
  workhorses.every((w) => w.copiesInShoe === 2 && w.exits.length >= 3),
  'All 4 Suit Workhorses have copiesInShoe: 2 and >= 3 exits'
);
assert.equal(faces.length, 4, '4 Face Card Geometry/Risk archetypes');
assert.equal(aces.length, 4, '4 Named Ace Landmarks');
assert.ok(
  aces.every((a) => a.copiesInShoe === 1 && a.explicitTier === 'landmark'),
  'All 4 Aces have copiesInShoe: 1 and landmark tier'
);

const byName = new Map(FROSTPEAK_SPIRE_CARD_SPECS.map((s) => [s.name, s]));
assert.equal(byName.get('Wind-Swept Summit Cross')?.copiesInShoe, 2);
assert.equal(byName.get('Wind-Swept Summit Cross')?.exits.length, 4);
assert.equal(byName.get('Rime-Glass Gorge')?.copiesInShoe, 2);
assert.equal(byName.get('Rime-Glass Gorge')?.exits.length, 2);
assert.equal(byName.get('Dragon-Hoard Ice Vault')?.copiesInShoe, 1);
assert.equal(byName.get('Dragon-Hoard Ice Vault')?.exits.length, 1);
assert.equal(byName.get('Dragon-Hoard Ice Vault')?.forceDangerTier, 3);
assert.equal(byName.get('Dragon-Hoard Ice Vault')?.spawnerCount, 3);
assert.equal(byName.get('Wyrm-Tooth Gauntlet')?.copiesInShoe, 1);
assert.equal(byName.get('Wyrm-Tooth Gauntlet')?.spawnerCount, 3);

// -----------------------------------------------------------------------------
// 2. All 4 Aces Map to Exact Frostpeak centrepieceKinds
// -----------------------------------------------------------------------------
const expectedAceKinds = new Map<string, string>([
  ['Hearthfire Beacon', 'hearthfire_beacon'],
  ['Dragonslayer Ballista', 'dragonslayer_ballista'],
  ['Gale-Rider Shrine', 'gale_rider_shrine'],
  ['Frost-Ward Monolith', 'frost_ward_monolith'],
]);

for (const [aceName, expectedKind] of expectedAceKinds) {
  const idx = FROSTPEAK_SPIRE_CARD_SPECS.findIndex((s) => s.name === aceName);
  assert.ok(idx >= 0, `Ace ${aceName} exists`);
  const spec = FROSTPEAK_SPIRE_CARD_SPECS[idx];
  const cardId = `frostpeak_spire_${String(idx + 1).padStart(2, '0')}`;
  assert.equal(spec.centrepieceKind, expectedKind, `${aceName} centrepieceKind matches ${expectedKind}`);
  assert.equal(spec.explicitLateDynamic, expectedKind, `${aceName} explicitLateDynamic matches ${expectedKind}`);
  assert.equal(
    centrepieceKindFor(spec.biome, spec.name, cardId, spec.centrepieceKind),
    expectedKind,
    `centrepieceKindFor(${cardId}) resolves to ${expectedKind}`
  );
}

// -----------------------------------------------------------------------------
// 3. Unique 64x64 (-26..+26) Layouts, Clear Exits, >=10u Lanes & TileGenerator Fit
// -----------------------------------------------------------------------------
const architectures = new Set<string>();
const frostpeakSignatures = new Set<string>();

FROSTPEAK_SPIRE_CARD_SPECS.forEach((spec, idx) => {
  const cardId = `frostpeak_spire_${String(idx + 1).padStart(2, '0')}`;
  assert.ok(spec.customLayout, `${cardId} must have customLayout`);
  assert.equal(
    spec.customLayout,
    FROSTPEAK_SPIRE_CUSTOM_LAYOUTS[cardId],
    `${cardId} customLayout matches FROSTPEAK_SPIRE_CUSTOM_LAYOUTS[${cardId}]`
  );
  assert.ok(spec.cardArchitecture && spec.cardArchitecture.length > 0, `${cardId} has cardArchitecture`);
  assert.ok(!architectures.has(spec.cardArchitecture!), `${cardId} cardArchitecture is unique`);
  architectures.add(spec.cardArchitecture!);

  const layout = spec.customLayout!;
  assert.ok(layout.obstacles.length >= 6, `${cardId} has >= 6 obstacles`);
  assert.ok(layout.resourceNodes.length >= 2, `${cardId} has >= 2 resource nodes`);
  assert.ok(
    layout.spawnerSlots.length >= spec.spawnerCount,
    `${cardId} has enough spawnerSlots (${layout.spawnerSlots.length} >= ${spec.spawnerCount})`
  );

  // Bounds check (-26..+26)
  for (const o of layout.obstacles) {
    assert.ok(
      isWithin64PlayableBounds(o.x, o.z, o.radius * o.scale),
      `${cardId} obstacle (${o.kind} at ${o.x},${o.z}) within -${LAYOUT_SAFE_HALF}..+${LAYOUT_SAFE_HALF}`
    );
  }
  for (const r of layout.resourceNodes) {
    assert.ok(isWithin64PlayableBounds(r.x, r.z, 1.5), `${cardId} resource within bounds`);
    assert.ok(RESOURCE_INFO[r.kind], `${cardId} valid resource kind`);
  }
  for (const [sx, sz] of layout.spawnerSlots) {
    assert.ok(isWithin64PlayableBounds(sx, sz, 1.5), `${cardId} spawner slot (${sx},${sz}) within bounds`);
  }
  if (layout.shrineHazard) {
    assert.ok(
      isWithin64PlayableBounds(layout.shrineHazard.x, layout.shrineHazard.z, layout.shrineHazard.radius),
      `${cardId} shrine within bounds`
    );
  }

  // Unique layout footprint among Frostpeak cards
  const sig = obstacleSignature(layout.obstacles);
  assert.ok(!frostpeakSignatures.has(sig), `${cardId} has unique obstacle layout`);
  frostpeakSignatures.add(sig);

  // Pairwise obstacle non-overlap & exit lane clearance (>= 10u wide: half-lane >= 5.0)
  for (let i = 0; i < layout.obstacles.length; i++) {
    const a = layout.obstacles[i];
    const ra = a.radius * a.scale;
    for (let j = i + 1; j < layout.obstacles.length; j++) {
      const b = layout.obstacles[j];
      const rb = b.radius * b.scale;
      assert.ok(
        Math.hypot(a.x - b.x, a.z - b.z) >= ra + rb + 0.5,
        `${cardId} obstacles ${i} and ${j} must not overlap`
      );
    }
    // Check 10u exit corridor clearance along every open exit
    if (spec.exits.includes('N') && a.z < -6) {
      assert.ok(Math.abs(a.x) - ra >= 5.0, `${cardId} N exit corridor >= 10u clear (obs ${a.kind} at ${a.x},${a.z})`);
    }
    if (spec.exits.includes('S') && a.z > 6) {
      assert.ok(Math.abs(a.x) - ra >= 5.0, `${cardId} S exit corridor >= 10u clear (obs ${a.kind} at ${a.x},${a.z})`);
    }
    if (spec.exits.includes('E') && a.x > 6) {
      assert.ok(Math.abs(a.z) - ra >= 5.0, `${cardId} E exit corridor >= 10u clear (obs ${a.kind} at ${a.x},${a.z})`);
    }
    if (spec.exits.includes('W') && a.x < -6) {
      assert.ok(Math.abs(a.z) - ra >= 5.0, `${cardId} W exit corridor >= 10u clear (obs ${a.kind} at ${a.x},${a.z})`);
    }
  }

  // Compile & verify planTileFeatures + TileGenerator placement across all 4 rotations
  const compiled = compileFrostpeakSpec(spec, idx);
  const plan = planTileFeatures(compiled);
  assert.ok(plan.features.length >= 1, `${cardId} plans interactive features`);
  for (let rot = 0; rot < 4; rot++) {
    const bundle = TileGenerator.buildTileFromCard(compiled, 1, -1, rot, 'test');
    assert.ok(
      bundle.tile.obstacles.some((o) => o.kind === 'centrepiece'),
      `${cardId} rot=${rot} must fit its solid centrepiece diorama`
    );
  }
});

// -----------------------------------------------------------------------------
// 4. Zero Overlap with Emerald Weald / Ironpeak Delve Layouts
// -----------------------------------------------------------------------------
const otherSignatures = new Set<string>();
for (const c of getDeckCards('emerald_weald')) {
  otherSignatures.add(obstacleSignature(c.obstacles));
}
for (const c of getDeckCards('ironpeak_delve')) {
  otherSignatures.add(obstacleSignature(c.obstacles));
}
for (const layout of Object.values(EMERALD_WEALD_CUSTOM_LAYOUTS)) {
  otherSignatures.add(obstacleSignature(layout.obstacles));
}
for (const layout of Object.values(IRONPEAK_DELVE_CUSTOM_LAYOUTS)) {
  otherSignatures.add(obstacleSignature(layout.obstacles));
}
for (const sig of frostpeakSignatures) {
  assert.ok(!otherSignatures.has(sig), 'Frostpeak layout must have zero overlap with Weald/Ironpeak layouts');
}

// -----------------------------------------------------------------------------
// 5. Frostpeak 3D Diorama Factory (4 Aces + signal_beacon + ice_sheet)
// -----------------------------------------------------------------------------
assert.equal(frostpeakSpireDioramaFactory.deckId, 'frostpeak_spire');
assert.equal(frostpeakSpireDioramaFactory.theme, FROSTPEAK_SPIRE_PROP_THEME);
assert.equal(frostpeakSpireDioramaFactory.supportedKinds.length, 9);
assert.equal(frostpeakSpireDioramaFactory.canBuild('hearthfire_beacon'), true);
assert.equal(frostpeakSpireDioramaFactory.canBuild('dragonslayer_ballista'), true);
assert.equal(frostpeakSpireDioramaFactory.canBuild('gale_rider_shrine'), true);
assert.equal(frostpeakSpireDioramaFactory.canBuild('frost_ward_monolith'), true);
assert.equal(frostpeakSpireDioramaFactory.canBuild('moonwell'), false);
assert.equal(frostpeakSpireDioramaFactory.createCentrepiece('moonwell'), null);

const box = new THREE.Box3();
for (const kind of frostpeakSpireDioramaFactory.supportedKinds) {
  const inst = frostpeakSpireDioramaFactory.createCentrepiece(kind);
  assert.ok(inst, `createCentrepiece(${kind}) must return an instance`);
  assert.ok(inst!.group.children.length > 0, `${kind} group must have 3D meshes`);
  assert.equal(typeof inst!.update, 'function', `${kind} must expose update(elapsed)`);

  let hasToon = false;
  inst!.group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if ((m as THREE.Material).type === 'MeshToonMaterial') hasToon = true;
      }
    }
  });
  assert.equal(hasToon, false, `${kind} must use painterly PBR (no MeshToonMaterial cel-shading)`);

  box.setFromObject(inst!.group);
  assert.ok(
    box.min.y >= -0.02 && box.min.y <= 0.05,
    `${kind} must sit flush at y = 0 (got min.y=${box.min.y.toFixed(4)})`
  );

  // Exercise animation update across multiple timestamps
  inst!.update!(0);
  inst!.update!(1.25);
  inst!.update!(4.5);
}

for (const featKind of ['signal_beacon', 'ice_sheet'] as const) {
  const feat = frostpeakSpireDioramaFactory.createFeatureProp?.(featKind);
  assert.ok(feat, `createFeatureProp(${featKind}) must return an instance`);
  assert.ok(feat!.group.children.length > 0, `${featKind} must have 3D meshes`);
  assert.equal(typeof feat!.update, 'function', `${featKind} must expose update(elapsed)`);
  box.setFromObject(feat!.group);
  assert.ok(
    box.min.y >= -0.02 && box.min.y <= 0.06,
    `${featKind} must sit flush at y = 0 (got min.y=${box.min.y.toFixed(4)})`
  );
  feat!.update!(0);
  feat!.update!(2.0);
}

console.log('PASS Wave5D_Frostpeak: 12 cards (18-card shoe), 4 Aces, 64x64 bounds, 10u lanes, zero Weald/Ironpeak overlap, and 3D PBR dioramas verified.');
