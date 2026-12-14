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
  SUNKEN_EMPIRE_CARD_SPECS,
  SUNKEN_EMPIRE_CUSTOM_LAYOUTS,
  SUNKEN_EMPIRE_DECK_ID,
} from '../../../shared/decks/sunkenEmpire.js';
import type { CardinalDir, TileCardDefinition } from '../../../shared/protocol.js';
import { THEMED_DECK_CARDS } from '../../../shared/themedDecks.js';
import {
  CENTREPIECE_RADIUS,
  centrepieceKindFor,
  planTileFeatures,
} from '../../../shared/tileFeatures.js';
import { WORLD_BOSSES, WORLD_ECHOES } from '../../../shared/worldBosses.js';
import { sunkenEmpireDioramaFactory } from '../../../client/src/scene/decks/sunkenEmpireDioramas.js';
import { TileGenerator } from '../TileGenerator.js';
import { claimTileForTeam } from '../game/territorySystem.js';
import {
  WORLD_ECHO_CONFIG,
  applySlipstreamRespawnEcho,
  computeWardstoneSafeTileIds,
  computeWorldEchoStates,
  getKnockbackResistMultiplier,
  teamHasEchoCapability,
} from '../game/worldEchoSystem.js';

function compileSpecForTest(spec: CardSeedSpec, idx: number): TileCardDefinition {
  const cardNumber = idx + 1;
  const numStr = String(cardNumber).padStart(2, '0');
  const id = `${SUNKEN_EMPIRE_DECK_ID}_${numStr}`;
  const b = BIOME_DEFAULTS[spec.biome];
  const layout = spec.customLayout!;
  const edgeBase = {
    N: spec.exits.includes('N') ? b.secondaryEdge : b.primaryEdge,
    E: spec.exits.includes('E') ? b.secondaryEdge : b.primaryEdge,
    S: spec.exits.includes('S') ? b.secondaryEdge : b.primaryEdge,
    W: spec.exits.includes('W') ? b.secondaryEdge : b.primaryEdge,
  };
  return {
    id,
    archetypeId: id,
    deckId: SUNKEN_EMPIRE_DECK_ID,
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
    description: `${spec.sightlines} Drops ${layout.resourceNodes.length}x ${RESOURCE_INFO[spec.resourceKind].name}.`,
    lore: spec.lore,
    sightlines: spec.sightlines,
    mobDensity: spec.mobDensity,
    baseExits: [...spec.exits],
    edgeFeatures: spec.edgeOverride ? { ...edgeBase, ...spec.edgeOverride } : edgeBase,
    spawnerKind: b.spawnerKind,
    spawnerName: b.spawnerName,
    spawnerCount: spec.spawnerCount,
    spawnerSlots: layout.spawnerSlots.slice(0, spec.spawnerCount),
    bonusGoldCache: spec.bonusGold,
    obstacles: layout.obstacles.map((o) => ({ ...o })),
    resourceNodes: layout.resourceNodes.map((r) => ({ ...r })),
    shrineHazard: layout.shrineHazard
      ? { ...layout.shrineHazard }
      : spec.shrineKind
        ? {
            kind: spec.shrineKind,
            name: SHRINE_INFO[spec.shrineKind].name,
            description: SHRINE_INFO[spec.shrineKind].description,
            x: 0,
            z: 0,
            radius: SHRINE_INFO[spec.shrineKind].radius,
            isHazard: SHRINE_INFO[spec.shrineKind].isHazard,
          }
        : null,
    chestOffset: layout.chestOffset ?? [0, -5.5],
    accentColor: b.accentColor,
    centrepieceKind: spec.centrepieceKind,
    cardArchitecture: spec.cardArchitecture,
  };
}

function exitLaneClearWidth(card: TileCardDefinition, dir: CardinalDir): number {
  let minLat = Infinity;
  for (const o of card.obstacles) {
    const r = o.radius * o.scale;
    const inExitCorridor =
      (dir === 'N' && o.z <= -6) ||
      (dir === 'S' && o.z >= 6) ||
      (dir === 'W' && o.x <= -6) ||
      (dir === 'E' && o.x >= 6);
    if (!inExitCorridor) continue;
    const lateral = dir === 'N' || dir === 'S' ? Math.abs(o.x) - r : Math.abs(o.z) - r;
    if (lateral < minLat) minLat = lateral;
  }
  return minLat === Infinity ? 52 : minLat * 2;
}

function layoutSignature(obstacles: ReadonlyArray<{ x: number; z: number; kind: string }>): string {
  return obstacles
    .map((o) => `${o.kind}@${o.x.toFixed(1)},${o.z.toFixed(1)}`)
    .sort()
    .join('|');
}

function coordSignature(obstacles: ReadonlyArray<{ x: number; z: number }>): string {
  return obstacles
    .map((o) => `${o.x.toFixed(1)},${o.z.toFixed(1)}`)
    .sort()
    .join('|');
}

console.log('=== Running Wave 5D-4 Verification: Sunken Empire 12/18 Poker Deck, Brinemantle Echoes & 3D Dioramas ===');

// -----------------------------------------------------------------------------
// 1. 12 Archetypes -> 18-Card Poker Shoe
// -----------------------------------------------------------------------------
{
  assert.equal(SUNKEN_EMPIRE_DECK_ID, 'sunken_empire');
  assert.equal(SUNKEN_EMPIRE_CARD_SPECS.length, 12, 'Sunken Empire must define exactly 12 Poker archetypes');
  assert.equal(Object.keys(SUNKEN_EMPIRE_CUSTOM_LAYOUTS).length, 12, 'All 12 Sunken cards must have customLayouts');

  const shoeCount = SUNKEN_EMPIRE_CARD_SPECS.reduce((sum, s) => sum + (s.copiesInShoe ?? 1), 0);
  assert.equal(shoeCount, 18, '12 Sunken archetypes must expand to an 18-card match shoe');

  const workhorses = SUNKEN_EMPIRE_CARD_SPECS.filter((s) => s.pokerRole === 'suit_workhorse');
  const faces = SUNKEN_EMPIRE_CARD_SPECS.filter((s) => s.pokerRole === 'face_geometry');
  const aces = SUNKEN_EMPIRE_CARD_SPECS.filter((s) => s.pokerRole === 'ace_landmark');

  assert.equal(workhorses.length, 4, '4 Suit Workhorses');
  assert.equal(faces.length, 4, '4 Face Card Geometry/Risk archetypes');
  assert.equal(aces.length, 4, '4 Ace Named Landmarks');

  for (const w of workhorses) {
    assert.equal(w.copiesInShoe, 2, `${w.name}: Workhorse must have 2 copies in shoe`);
    assert.ok(w.exits.length >= 3, `${w.name}: Workhorse must have >= 3 exits`);
    assert.equal(w.explicitTier, 'frontier');
  }

  const byName = new Map(SUNKEN_EMPIRE_CARD_SPECS.map((s) => [s.name, s]));
  const mint = byName.get('Twilight Mint Courtyard')!;
  assert.equal(mint.copiesInShoe, 2);
  assert.equal(mint.exits.length, 4);

  const gorge = byName.get('Aqueduct Arch Gorge')!;
  assert.equal(gorge.copiesInShoe, 2);
  assert.equal(gorge.exits.length, 2);

  const vault = byName.get('Sunken Crown Vault')!;
  assert.equal(vault.copiesInShoe, 1);
  assert.equal(vault.exits.length, 1);
  assert.equal(vault.forceDangerTier, 3);
  assert.equal(vault.spawnerCount, 3);

  const gauntlet = byName.get('Crownfall Proving Court')!;
  assert.equal(gauntlet.copiesInShoe, 1);
  assert.equal(gauntlet.spawnerCount, 3);

  const biomesSeen = new Set(SUNKEN_EMPIRE_CARD_SPECS.map((s) => s.biome));
  for (const b of ['whispering_forest', 'mossy_cavern', 'ruined_market', 'sunken_courtyard'] as const) {
    assert.ok(biomesSeen.has(b), `Sunken Empire must cover biome ${b}`);
  }
  console.log('PASS 5D-4.1: 12 Sunken Empire Poker archetypes -> 18-card shoe verified.');
}

// -----------------------------------------------------------------------------
// 2. All 4 Emperor Brinemantle World Echoes Wired Properly
// -----------------------------------------------------------------------------
{
  const brinemantle = WORLD_BOSSES.brinemantle;
  assert.ok(brinemantle, 'Emperor Brinemantle boss definition exists');
  assert.equal(brinemantle.deckId, 'sunken_empire');

  const expectedAces = [
    {
      name: 'Gilt Exchequer',
      mid: 'war_forge_aura',
      late: 'gilt_exchequer',
      centrepiece: 'gilt_exchequer',
    },
    {
      name: 'Harbor Breakwater',
      mid: 'champion_bounty',
      late: 'harbor_breakwater',
      centrepiece: 'harbor_breakwater',
    },
    {
      name: 'Lighthouse of the Lost',
      mid: 'vein_rebloom',
      late: 'lighthouse_of_the_lost',
      centrepiece: 'lighthouse_of_the_lost',
    },
    {
      name: 'Seawall Obelisk',
      mid: 'sanctum_wellspring',
      late: 'seawall_obelisk',
      centrepiece: 'seawall_obelisk',
    },
  ] as const;

  const byName = new Map(SUNKEN_EMPIRE_CARD_SPECS.map((s, idx) => [s.name, { spec: s, idx }]));
  for (const exp of expectedAces) {
    const entry = byName.get(exp.name);
    assert.ok(entry, `Missing Ace ${exp.name}`);
    const { spec, idx } = entry;
    assert.equal(spec.copiesInShoe, 1);
    assert.equal(spec.explicitTier, 'landmark');
    assert.equal(spec.explicitMidDynamic, exp.mid);
    assert.equal(spec.explicitLateDynamic, exp.late);
    assert.equal(spec.centrepieceKind, exp.centrepiece);

    const cardId = `sunken_empire_${String(idx + 1).padStart(2, '0')}`;
    assert.equal(
      centrepieceKindFor(spec.biome, spec.name, cardId, spec.centrepieceKind),
      exp.centrepiece
    );
    assert.ok(brinemantle.echoIds.includes(exp.late), `${exp.late} must be registered on Brinemantle`);
  }

  assert.equal(WORLD_ECHOES.gilt_exchequer.capabilities.forwardShop, true);
  assert.equal(WORLD_ECHOES.gilt_exchequer.capabilities.gildedTitheResistPct, 0.5);
  assert.equal(WORLD_ECHOES.harbor_breakwater.capabilities.knockbackResistMult, 0.2);
  assert.equal(WORLD_ECHOES.harbor_breakwater.capabilities.tidalChillImmune, true);
  assert.equal(WORLD_ECHOES.lighthouse_of_the_lost.capabilities.respawnHaste, true);
  assert.equal(WORLD_ECHOES.seawall_obelisk.capabilities.fogSafeCorridor, true);

  // Verify live worldEchoSystem behavior with compiled Sunken Ace tiles
  const compiled = SUNKEN_EMPIRE_CARD_SPECS.map(compileSpecForTest);
  const exchequerCard = compiled.find((c) => c.lateGameDynamic === 'gilt_exchequer')!;
  const breakwaterCard = compiled.find((c) => c.lateGameDynamic === 'harbor_breakwater')!;
  const lighthouseCard = compiled.find((c) => c.lateGameDynamic === 'lighthouse_of_the_lost')!;
  const seawallCard = compiled.find((c) => c.lateGameDynamic === 'seawall_obelisk')!;

  const b1 = TileGenerator.buildTileFromCard(exchequerCard, -1, 0, 0, 'crimson');
  const b2 = TileGenerator.buildTileFromCard(breakwaterCard, 1, 0, 0, 'cobalt');
  const b3 = TileGenerator.buildTileFromCard(lighthouseCard, 0, 1, 0, 'cobalt');
  const b4 = TileGenerator.buildTileFromCard(seawallCard, -1, -1, 0, 'crimson');
  claimTileForTeam(b1.tile, 'crimson');
  claimTileForTeam(b2.tile, 'cobalt');
  claimTileForTeam(b3.tile, 'cobalt');
  claimTileForTeam(b4.tile, 'crimson');

  const tileMap = new Map([
    ['0,0', TileGenerator.buildFountainTile()],
    ['-1,0', b1.tile],
    ['1,0', b2.tile],
    ['0,1', b3.tile],
    ['-1,-1', b4.tile],
  ]);

  const echoes = computeWorldEchoStates(tileMap.values(), true, 'sunken_empire');
  assert.equal(echoes.length, 4);
  assert.ok(echoes.every((e) => e.active === true));
  assert.equal(teamHasEchoCapability(tileMap.values(), 'crimson', (c) => Boolean(c.forwardShop)), true);
  assert.equal(getKnockbackResistMultiplier(tileMap.values(), 'cobalt'), 0.2);
  assert.equal(getKnockbackResistMultiplier(tileMap.values(), 'crimson'), 1.0);
  const safeIds = computeWardstoneSafeTileIds(tileMap);
  assert.ok(safeIds.has(b4.tile.id) && safeIds.has(b1.tile.id), 'Seawall Obelisk protects corridor to (0,0)');

  const mockHero = {
    team: 'cobalt',
    activeBuffs: { speed: 0 },
  } as unknown as Parameters<typeof applySlipstreamRespawnEcho>[0];
  assert.equal(applySlipstreamRespawnEcho(mockHero, tileMap.values(), true), true);
  assert.ok(mockHero.activeBuffs.speed >= WORLD_ECHO_CONFIG.slipstreamRespawnHasteSec);

  console.log('PASS 5D-4.2: All 4 Brinemantle World Echoes wired & verified.');
}

// -----------------------------------------------------------------------------
// 3. Unique 64x64 (-26..+26) Custom Layouts, Walkable Lanes >= 10u & Zero Overlap
// -----------------------------------------------------------------------------
{
  const compiled = SUNKEN_EMPIRE_CARD_SPECS.map(compileSpecForTest);
  const seenArch = new Set<string>();
  const seenLayoutSigs = new Set<string>();
  const seenCoordSigs = new Set<string>();

  const otherDeckCoordSigs = new Set<string>();
  for (const deckId of ['emerald_weald', 'ironpeak_delve', 'frostpeak_spire'] as const) {
    for (const c of THEMED_DECK_CARDS[deckId]) {
      otherDeckCoordSigs.add(coordSignature(c.obstacles));
    }
  }

  for (const card of compiled) {
    assert.ok(card.cardArchitecture, `${card.id}: must define cardArchitecture`);
    assert.ok(!seenArch.has(card.cardArchitecture!), `${card.id}: cardArchitecture must be unique`);
    seenArch.add(card.cardArchitecture!);

    const layout = SUNKEN_EMPIRE_CUSTOM_LAYOUTS[card.id];
    assert.ok(layout, `${card.id}: missing SUNKEN_EMPIRE_CUSTOM_LAYOUTS entry`);
    assert.ok(card.obstacles.length >= 6, `${card.id}: must have >= 6 obstacles`);
    assert.ok(card.resourceNodes.length >= 2, `${card.id}: must have >= 2 resource nodes`);
    assert.ok(card.lore.length > 20, `${card.id}: lore must be populated`);
    assert.ok(card.sightlines.length > 10, `${card.id}: sightlines must be populated`);

    // Uniqueness within Sunken Empire and zero overlap with other decks' footprints
    const lSig = layoutSignature(card.obstacles);
    const cSig = coordSignature(card.obstacles);
    assert.ok(!seenLayoutSigs.has(lSig), `${card.id}: duplicate obstacle layout`);
    assert.ok(!seenCoordSigs.has(cSig), `${card.id}: duplicate obstacle coordinates`);
    assert.ok(!otherDeckCoordSigs.has(cSig), `${card.id}: overlaps another deck's layout coordinates`);
    seenLayoutSigs.add(lSig);
    seenCoordSigs.add(cSig);

    // Full 64x64 (-26..+26) boundary checks
    for (const o of card.obstacles) {
      assert.ok(
        isWithin64PlayableBounds(o.x, o.z, o.radius * o.scale),
        `${card.id}: obstacle ${o.kind} (${o.x}, ${o.z}) exceeds -26..+26 playable bounds`
      );
    }
    for (const [sx, sz] of card.spawnerSlots) {
      assert.ok(
        isWithin64PlayableBounds(sx, sz, 1.5),
        `${card.id}: spawner (${sx}, ${sz}) exceeds -26..+26 bounds`
      );
    }
    for (const r of card.resourceNodes) {
      assert.ok(
        isWithin64PlayableBounds(r.x, r.z, 1.2),
        `${card.id}: resource (${r.x}, ${r.z}) exceeds -26..+26 bounds`
      );
    }
    if (card.shrineHazard) {
      assert.ok(
        Math.abs(card.shrineHazard.x) <= LAYOUT_SAFE_HALF && Math.abs(card.shrineHazard.z) <= LAYOUT_SAFE_HALF,
        `${card.id}: shrine exceeds -26..+26 bounds`
      );
    }
    assert.ok(
      isWithin64PlayableBounds(card.chestOffset[0], card.chestOffset[1], 1.5),
      `${card.id}: chestOffset exceeds -26..+26 bounds`
    );

    // Walkable exit lanes >= 10u
    for (const dir of card.baseExits) {
      const width = exitLaneClearWidth(card, dir);
      assert.ok(width >= 10.0, `${card.id} exit ${dir}: lane clear width ${width.toFixed(2)}u < 10u`);
    }

    // TileFeaturePlan & TileGenerator rotation checks
    const plan = planTileFeatures(card);
    assert.ok(plan.features.length >= 1, `${card.id}: should produce >= 1 tile feature`);
    for (let rot = 0; rot < 4; rot++) {
      const bundle = TileGenerator.buildTileFromCard(card, 2, -1, rot, 'tester');
      const centrepieces = bundle.tile.obstacles.filter((o) => o.kind === 'centrepiece');
      assert.equal(centrepieces.length, 1, `${card.id} rot ${rot}: centrepiece must place cleanly`);
    }
  }

  console.log('PASS 5D-4.3: All 12 bespoke 64x64 layouts, >=10u lanes, and zero overlap verified.');
}

// -----------------------------------------------------------------------------
// 4. Bespoke 3D Painterly PBR Animated Dioramas (sunkenEmpireDioramaFactory)
// -----------------------------------------------------------------------------
{
  assert.equal(sunkenEmpireDioramaFactory.deckId, 'sunken_empire');
  const aces = [
    'gilt_exchequer',
    'harbor_breakwater',
    'lighthouse_of_the_lost',
    'seawall_obelisk',
  ] as const;

  for (const kind of aces) {
    assert.equal(sunkenEmpireDioramaFactory.canBuild(kind), true, `canBuild(${kind}) must be true`);
    const inst = sunkenEmpireDioramaFactory.createCentrepiece(kind);
    assert.ok(inst, `createCentrepiece(${kind}) must return a diorama instance`);
    assert.ok(inst.group.children.length > 0, `${kind} diorama must contain 3D meshes`);
    assert.equal(typeof inst.update, 'function', `${kind} diorama must expose update(elapsed)`);
    inst.update!(0);
    inst.update!(1.75);

    const box = new THREE.Box3().setFromObject(inst.group);
    assert.ok(
      box.min.y >= -0.02 && box.min.y <= 0.1,
      `${kind} diorama must be grounded flush at y = 0 (min.y=${box.min.y.toFixed(3)})`
    );
    assert.ok(CENTREPIECE_RADIUS[kind] >= 2.4, `${kind} radius registered`);
  }

  assert.equal(sunkenEmpireDioramaFactory.canBuild('obsidian_cooling_spire'), false);
  assert.equal(sunkenEmpireDioramaFactory.createCentrepiece('obsidian_cooling_spire'), null);

  for (const featKind of ['colonnade', 'tidal_sluice'] as const) {
    const prop = sunkenEmpireDioramaFactory.createFeatureProp?.(featKind);
    assert.ok(prop, `createFeatureProp(${featKind}) must return an instance`);
    assert.ok(prop.group.children.length > 0, `${featKind} prop must contain meshes`);
    prop.update?.(1.2);
    const box = new THREE.Box3().setFromObject(prop.group);
    assert.ok(
      box.min.y >= -0.02 && box.min.y <= 0.1,
      `${featKind} feature prop must sit flush at y = 0 (min.y=${box.min.y.toFixed(3)})`
    );
  }

  console.log('PASS 5D-4.4: Sunken Empire 3D PBR animated Ace dioramas & feature props verified.');
}
