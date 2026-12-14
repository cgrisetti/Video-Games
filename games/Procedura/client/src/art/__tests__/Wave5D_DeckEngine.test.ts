import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import type { DeckThemeId, PlayableBiome, TileData, TileFeatureState } from '../../../../shared/protocol.js';
import {
  DECK_THEMES,
  DECK_THEME_LIST,
  cardToDraftOption,
  drawMatchDeck,
  expandDeckToShoe,
  getDeckCards,
} from '../../../../shared/themedDecks.js';
import { isWithin64PlayableBounds, scale48To64 } from '../../../../shared/decks/types.js';
import { type CentrepieceKind, planTileFeatures } from '../../../../shared/tileFeatures.js';
import { GroundSurfaces, deckPaletteForDeck, groundTintForBiome } from '../GroundSurfaces.js';
import { PLAYABLE_BIOMES, PainterlyTextures, TEXTURE_RESOLUTION } from '../PainterlyTextures.js';
import { DECK_ATMOSPHERE } from '../../scene/DungeonScene.js';
import { EdgeBlendingSolver } from '../../scene/EdgeBlendingSolver.js';
import { FountainTileBuilder } from '../../scene/FountainTileBuilder.js';
import { MistFogSystem } from '../../scene/MistFogSystem.js';
import { SetPieces } from '../../scene/SetPieces.js';
import { TileFeatureView } from '../../scene/TileFeatureView.js';
import { WorldProps } from '../../scene/WorldProps.js';

function makeTileFromCard(deckId: DeckThemeId, cardIdx: number, gridX = 1, gridZ = 0): TileData {
  const card = getDeckCards(deckId)[cardIdx];
  return {
    id: `tile_${deckId}_${cardIdx}`,
    cardId: card.id,
    archetypeId: card.archetypeId,
    pokerRole: card.pokerRole,
    forceDangerTier: card.forceDangerTier,
    cardNumber: card.cardNumber,
    gridX,
    gridZ,
    biome: card.biome,
    name: card.name,
    tier: card.tier,
    midGameDynamic: card.midGameDynamic,
    midGameLabel: card.midGameLabel,
    lateGameDynamic: card.lateGameDynamic,
    lateGameLabel: card.lateGameLabel,
    strategicTag: card.strategicTag,
    lore: card.lore,
    sightlines: card.sightlines,
    mobDensity: card.mobDensity,
    exits: [...card.baseExits],
    edgeFeatures: { ...card.edgeFeatures },
    rotation: 0,
    obstacles: [
      ...card.obstacles.map((o, i) => ({
        id: `obs_${i}`,
        x: o.x,
        z: o.z,
        radius: o.radius,
        kind: o.kind,
        scale: o.scale,
      })),
      { id: 'cp_0', x: -4.2, z: -4.2, radius: 2.5, kind: 'centrepiece', scale: 1 },
    ],
    chestId: 'chest_1',
    chestX: card.chestOffset[0],
    chestZ: card.chestOffset[1],
    chestOpened: false,
    chestActive: true,
    discoveredBy: null,
    placedAt: 0,
    owner: 'neutral',
    bannerHp: 0,
    bannerMaxHp: 700,
    turretCooldown: 0,
    bannerX: 0,
    bannerZ: 0,
    collapseState: 'safe',
    centrepieceKind: card.centrepieceKind,
    cardArchitecture: card.cardArchitecture,
  };
}

// 1. Q4 + C-11 + 64x64 layout support in shared/themedDecks.ts
{
  assert.equal(DECK_THEME_LIST.length, 4, 'All 4 Poker World Decks are votable');
  assert.deepEqual(
    DECK_THEME_LIST.map((d) => d.id),
    ['emerald_weald', 'ironpeak_delve', 'frostpeak_spire', 'sunken_empire']
  );

  assert.equal(DECK_THEMES.sunken_empire.cardCount, 12);
  assert.equal(DECK_THEMES.sunken_empire.shoeSize, 18);
  assert.equal(DECK_THEMES.sunken_empire.worldBossId, 'brinemantle');

  for (const meta of DECK_THEME_LIST) {
    assert.equal(meta.shoeSize, 18, `${meta.id} is a 12/18 Poker deck`);
    const cards = getDeckCards(meta.id);
    assert.equal(cards.length, 12, `${meta.id} compiles 12 archetypes`);
    const shoe = expandDeckToShoe(meta.id);
    assert.equal(shoe.length, 18, `${meta.id} expands to 18-card shoe`);
    const dealt = drawMatchDeck(meta.id, 1337);
    assert.equal(dealt.length, 18, `${meta.id} deals 18-card match deck`);
    const opening = dealt.slice(0, 6);
    assert.ok(opening.every((c) => c.baseExits.length >= 3), `${meta.id} opening 6 all have >=3 exits`);
    assert.ok(opening.filter((c) => c.tier === 'landmark').length <= 1, `${meta.id} <=1 Ace in opening 6`);

    for (const card of cards) {
      for (const obs of card.obstacles) {
        assert.ok(
          isWithin64PlayableBounds(obs.x, obs.z, 0),
          `${card.id} obstacle (${obs.x}, ${obs.z}) within 64x64 -26..+26 bounds`
        );
      }
      const opt = cardToDraftOption(card);
      assert.equal(opt.centrepieceKind, card.centrepieceKind, 'cardToDraftOption preserves centrepieceKind');
      assert.equal(opt.cardArchitecture, card.cardArchitecture, 'cardToDraftOption preserves cardArchitecture');
    }
  }

  assert.equal(scale48To64(12, 0), 16, 'scale48To64 scales 12 * (64/48) = 16');
  assert.equal(scale48To64(30, 1.5), 24.5, 'scale48To64 clamps to 26 - margin');
  console.log('PASS 1: All 4 Poker decks, Sunken Empire Q4 conversion, C-11 cleanup & 64x64 scaling verified.');
}

// 2. Per-deck 1024px PBR texture sets + headless fallback + Q3 palettes + C-09
{
  assert.equal(TEXTURE_RESOLUTION, 1024);
  assert.equal(GroundSurfaces.getTextureSize(), 1024);

  const decks: DeckThemeId[] = ['emerald_weald', 'ironpeak_delve', 'frostpeak_spire', 'sunken_empire'];
  for (const deck of decks) {
    for (const biome of PLAYABLE_BIOMES as readonly PlayableBiome[]) {
      const paths = PainterlyTextures.getDeckBiomeTexturePaths(deck, biome);
      assert.equal(paths.diffuse, `/textures/${deck}/${biome}/diffuse.webp`);
      assert.equal(paths.normal, `/textures/${deck}/${biome}/normal.webp`);
      assert.equal(paths.roughness, `/textures/${deck}/${biome}/roughness.webp`);

      for (const url of [paths.diffuse, paths.normal, paths.roughness]) {
        const diskPath = resolve(process.cwd(), 'client', 'public', url.slice(1));
        assert.ok(existsSync(diskPath), `Texture exists on disk: ${diskPath}`);
      }

      const set = PainterlyTextures.getDeckBiomePbrSet(deck, biome);
      assert.equal(set.size, 1024);
      assert.equal(set.diffuse.image.width, 1024);
      assert.equal(set.normal.image.width, 1024);
      assert.equal(set.roughness.image.width, 1024);
      assert.equal(set.diffuseData.length, 1024 * 1024 * 4);
    }
  }

  const groundMat = GroundSurfaces.getMaterial('ironpeak_delve');
  assert.ok(groundMat instanceof THREE.MeshStandardMaterial);

  const c = new THREE.Color();
  deckPaletteForDeck('ironpeak_delve', c, true);
  assert.ok(c.b > c.r, 'Ironpeak ground palette is cool slate');
  groundTintForBiome('boss_transition', c);
  assert.deepEqual(c.toArray(), [1, 1, 1], 'C-09 no vertical-spine tint');
  console.log('PASS 2: 16x 1024px PBR texture sets, headless fallbacks, Q3 palettes & C-09 verified.');
}

// 3. DECK_ATMOSPHERE + MistFogSystem + pooled Vector3 check
{
  const expectedWeather: Record<DeckThemeId, string> = {
    emerald_weald: 'pollen',
    ironpeak_delve: 'embers',
    frostpeak_spire: 'snow',
    sunken_empire: 'sea_mist',
  };
  for (const deck of Object.keys(expectedWeather) as DeckThemeId[]) {
    const atm = DECK_ATMOSPHERE[deck];
    assert.ok(atm, `DECK_ATMOSPHERE[${deck}] defined`);
    assert.equal(atm.weather.kind, expectedWeather[deck]);
  }
  const ironKey = new THREE.Color(DECK_ATMOSPHERE.ironpeak_delve.keyLightColor);
  assert.ok(ironKey.r > ironKey.b, 'Ironpeak key light is warm ember over cool slate ground');

  const mist = new MistFogSystem();
  mist.setDeckAtmosphere(DECK_ATMOSPHERE.sunken_empire.mist);
  mist.dispose();

  const sceneSrc = readFileSync(resolve(process.cwd(), 'client', 'src', 'scene', 'DungeonScene.ts'), 'utf8');
  const aimFn = sceneSrc.slice(sceneSrc.indexOf('public getAimRayForPlayer'), sceneSrc.indexOf('private getNeighborsForTile'));
  assert.ok(!aimFn.includes('new THREE.Vector3'), 'M-13: getAimRayForPlayer must pool Vector3 instead of allocating');
  console.log('PASS 3: DECK_ATMOSPHERE, per-deck weather config, MistFogSystem & M-13 Vector3 pooling verified.');
}

// 4. Deck-aware props (no green oaks on Frostpeak/Ironpeak), 16 Ace dispatch, 6 new features, C-35, dispose
{
  const hasBrightGreenVertices = (geo: THREE.BufferGeometry): boolean => {
    const col = geo.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < col.count; i++) {
      const r = col.getX(i);
      const g = col.getY(i);
      const b = col.getZ(i);
      if (g > r * 1.15 && g > b * 1.15 && g > 0.25) return true;
    }
    return false;
  };

  // Minimal headless canvas shim for unowned TileAssetPool/ProceduralTextures when running in Node
  if (typeof (globalThis as Record<string, unknown>).document === 'undefined') {
    const stubCtx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      fillRect() {},
      strokeRect() {},
      clearRect() {},
      beginPath() {},
      closePath() {},
      arc() {},
      ellipse() {},
      fill() {},
      stroke() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      bezierCurveTo() {},
      save() {},
      restore() {},
      translate() {},
      rotate() {},
      scale() {},
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      putImageData() {},
    };
    (globalThis as Record<string, unknown>).document = {
      createElement: (tag: string) =>
        tag === 'canvas' ? { width: 256, height: 256, getContext: () => stubCtx } : {},
    };
  }

  for (const coldOrDarkDeck of ['ironpeak_delve', 'frostpeak_spire'] as const) {
    for (const propName of ['oak_a', 'pine_a'] as const) {
      const arch = WorldProps.get(propName, coldOrDarkDeck);
      assert.ok(arch.painted, `${propName} painted geo exists`);
      assert.equal(
        hasBrightGreenVertices(arch.painted),
        false,
        `No green foliage vertices on ${coldOrDarkDeck} (${propName})`
      );
    }

    const tile = makeTileFromCard(coldOrDarkDeck, 0);
    const edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(tile, {}, coldOrDarkDeck);
    assert.ok(edgeGroup.children.length > 0);
    EdgeBlendingSolver.disposeEdgeGroup(edgeGroup);
  }

  // C-35 fountain crystal colors (#D93829 / #2B7CE9)
  const ftbSrc = readFileSync(resolve(process.cwd(), 'client', 'src', 'scene', 'FountainTileBuilder.ts'), 'utf8');
  assert.ok(ftbSrc.includes('0xd93829') && ftbSrc.includes('0x2b7ce9'), 'C-35 canonical Crimson & Cobalt crystal colors');

  // All 16 Ace Landmarks build cleanly via buildBiomeTile & resolveCentrepieceDiorama
  const sixteenAces: Array<[DeckThemeId, number, CentrepieceKind]> = [
    ['emerald_weald', 8, 'rift_crown'],
    ['emerald_weald', 9, 'moonwell'],
    ['emerald_weald', 10, 'grand_statue'],
    ['emerald_weald', 11, 'iron_barrow'],
    ['ironpeak_delve', 8, 'obsidian_cooling_spire'],
    ['ironpeak_delve', 9, 'magma_siphon_forge'],
    ['ironpeak_delve', 10, 'deep_shaft_lift'],
    ['ironpeak_delve', 11, 'runic_ward_pillar'],
    ['frostpeak_spire', 8, 'hearthfire_beacon'],
    ['frostpeak_spire', 9, 'dragonslayer_ballista'],
    ['frostpeak_spire', 10, 'gale_rider_shrine'],
    ['frostpeak_spire', 11, 'frost_ward_monolith'],
    ['sunken_empire', 8, 'gilt_exchequer'],
    ['sunken_empire', 9, 'harbor_breakwater'],
    ['sunken_empire', 10, 'lighthouse_of_the_lost'],
    ['sunken_empire', 11, 'seawall_obelisk'],
  ];

  for (const [deckId, cardIdx, expectedKind] of sixteenAces) {
    const tile = makeTileFromCard(deckId, cardIdx);
    const built = FountainTileBuilder.build(tile, {}, deckId);
    assert.ok(built.root.children.length > 0, `Built Ace tile for ${deckId}:${expectedKind}`);
    built.update(1.2, tile);
    built.dispose();
  }

  // All 6 new interactive tile features render in SetPieces, buildObstacleMesh & TileFeatureView
  const newFeatures = [
    'colonnade',
    'slag_crucible',
    'steam_vent',
    'ice_sheet',
    'signal_beacon',
    'tidal_sluice',
  ] as const;

  const sampleTile = makeTileFromCard('sunken_empire', 0);
  const featRoot = new THREE.Group();
  const obstacleMap = new Map<string, THREE.Group>();
  const featureStates: TileFeatureState[] = [];

  for (const kind of newFeatures) {
    const piece = SetPieces.create(kind, 'sunken_empire');
    assert.ok(piece.group.children.length > 0, `SetPieces.create(${kind}) produces geometry`);

    if (kind !== 'ice_sheet') {
      const obsMesh = FountainTileBuilder.buildObstacleMesh(
        { id: `obs_${kind}`, x: 5, z: 5, radius: 1.5, kind, scale: 1 },
        'sunken_empire',
        sampleTile
      );
      assert.ok(obsMesh.children.length > 0, `buildObstacleMesh(${kind}) produces mesh`);
      obstacleMap.set(`obs_${kind}`, obsMesh);
    }

    featureStates.push({
      id: `feat_${kind}`,
      tileId: sampleTile.id,
      kind,
      x: 64 + 5,
      z: 5,
      radius: 3.8,
      hp: 100,
      maxHp: 100,
      phase: 'active',
      timer: 2.5,
      fxX: 64 + 7,
      fxZ: 6,
      angle: 0.4,
      obstacleId: kind === 'ice_sheet' ? null : `obs_${kind}`,
    });
  }

  const view = new TileFeatureView(featRoot, 64, 0, 'sunken_empire', sampleTile);
  view.sync(featureStates, obstacleMap, 1.5);
  assert.ok(featRoot.children.length >= newFeatures.length, 'TileFeatureView renders all 6 new features');
  view.dispose();

  // Also ensure planTileFeatures triggers deck-aware features cleanly
  const ironPlan = planTileFeatures(getDeckCards('ironpeak_delve')[0]);
  assert.ok(ironPlan.features.some((f) => f.kind === 'slag_crucible'));

  console.log('PASS 4: Deck-aware props, 16 Ace dispatch, 6 new features, C-35 & disposal verified.');
}

console.log('Wave5D_DeckEngine: ok');
