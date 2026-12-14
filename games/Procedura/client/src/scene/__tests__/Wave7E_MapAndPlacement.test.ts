import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  type DeckThemeId,
  type OpenExitSlot,
  type TileData,
  TILE_WORLD_SIZE,
} from '../../../../shared/protocol.js';
import { getDeckCards } from '../../../../shared/themedDecks.js';
import { centrepieceKindFor } from '../../../../shared/tileFeatures.js';
import { TileGenerator } from '../../../../server/src/TileGenerator.js';
import { SoundEffects } from '../../audio/SoundEffects.js';
import { setMatchDeckId } from '../../art/GroundSurfaces.js';
import {
  ABYSSAL_EDGE_COLORS,
  EdgeBlendingSolver,
  computeClosedBorderRidgeY,
} from '../EdgeBlendingSolver.js';
import {
  DECK_DIORAMA_FACTORIES,
  FountainTileBuilder,
} from '../FountainTileBuilder.js';
import {
  PREVIEW_TURRET_RANGE,
  TileBlueprintPreview,
  computeTileBlueprintAnalysis,
} from '../TileBlueprintPreview.js';
import { WorldProps } from '../WorldProps.js';

const ALL_DECKS: readonly DeckThemeId[] = [
  'emerald_weald',
  'ironpeak_delve',
  'frostpeak_spire',
  'sunken_empire',
];

function installHeadlessCanvasShim(): () => void {
  const g = globalThis as Record<string, unknown>;
  const hadDoc = 'document' in g;
  const prevDoc = g.document;
  if (!hadDoc) {
    const noopGrad = { addColorStop: () => {} };
    const ctxProxy = new Proxy(
      {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        globalAlpha: 1,
        font: '',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        createImageData: (w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * 4),
        }),
        createRadialGradient: () => noopGrad,
        createLinearGradient: () => noopGrad,
      },
      {
        get(target, prop) {
          if (prop in target) return (target as Record<string | symbol, unknown>)[prop];
          return () => {};
        },
      }
    );
    g.document = {
      createElement: () => ({
        width: 256,
        height: 256,
        getContext: () => ctxProxy,
      }),
    };
  }
  return () => {
    if (!hadDoc) delete g.document;
    else g.document = prevDoc;
  };
}

function makeTileFromDeckCard(
  deckId: DeckThemeId,
  cardIndex: number,
  gridX = 1,
  gridZ = 0,
  rotation = 0
): TileData {
  const card = getDeckCards(deckId)[cardIndex];
  const bundle = TileGenerator.buildTileFromCard(card, gridX, gridZ, rotation, 'test_player');
  return bundle.tile;
}

const restoreDoc = installHeadlessCanvasShim();

try {
  // -------------------------------------------------------------------------
  // 1. Zero Cross-Deck Weald Diorama Fallbacks Across All 4 Decks
  // -------------------------------------------------------------------------
  {
    const sunkenCards = getDeckCards('sunken_empire');
    const sunken07 = sunkenCards.find((c) => c.id === 'sunken_empire_07')!;
    assert.ok(sunken07, 'sunken_empire_07 exists');
    assert.equal(sunken07.name, 'Sunken Crown Vault');
    assert.notEqual(
      sunken07.centrepieceKind,
      'rift_crown',
      'sunken_empire_07 must not leak Emerald Weald rift_crown'
    );
    assert.equal(sunken07.centrepieceKind, 'toll_booth');

    for (const deckId of ALL_DECKS) {
      const factory = DECK_DIORAMA_FACTORIES[deckId];
      for (const stdKind of [
        'hollow_oak',
        'grand_statue',
        'toll_booth',
        'sarcophagus',
        'rift_crown',
      ] as const) {
        assert.equal(
          factory.canBuild(stdKind),
          true,
          `${deckId} factory natively builds ${stdKind} without cross-deck fallback`
        );
        const dummyTile = makeTileFromDeckCard(deckId, 0);
        const inst = FountainTileBuilder.resolveCentrepieceDiorama(stdKind, deckId, dummyTile);
        assert.ok(inst, `${deckId} resolveCentrepieceDiorama(${stdKind}) succeeds`);
        assert.ok(inst.group.children.length > 0);
        inst.update?.(0.5);
        const box = new THREE.Box3().setFromObject(inst.group);
        assert.ok(
          box.min.y >= -0.05 && box.min.y <= 0.15,
          `${deckId}:${stdKind} grounded flush at y=0 (min.y=${box.min.y.toFixed(3)})`
        );
      }

      // Verify every single card in every deck resolves natively through its own factory
      const cards = getDeckCards(deckId);
      for (let i = 0; i < cards.length; i++) {
        const tile = makeTileFromDeckCard(deckId, i);
        const kind = centrepieceKindFor(tile.biome, tile.name, tile.cardId, tile.centrepieceKind);
        assert.equal(
          factory.canBuild(kind),
          true,
          `${deckId} card ${tile.cardId} kind=${kind} must be native to ${deckId}`
        );
        const built = FountainTileBuilder.resolveCentrepieceDiorama(kind, deckId, tile);
        assert.ok(built, `${deckId} card ${tile.cardId} resolved diorama natively`);
      }
    }

    // Confirm resolveCentrepieceDiorama NEVER falls back across factories when unsupported
    const dummySunken = makeTileFromDeckCard('sunken_empire', 0);
    assert.equal(
      FountainTileBuilder.resolveCentrepieceDiorama('obsidian_cooling_spire', 'sunken_empire', dummySunken),
      null,
      'resolveCentrepieceDiorama must return null rather than falling back to another deck'
    );
    assert.equal(
      FountainTileBuilder.resolveCentrepieceDiorama('gilt_exchequer', 'emerald_weald', dummySunken),
      null,
      'resolveCentrepieceDiorama must never fall back cross-deck'
    );

    console.log('PASS 1: Zero cross-deck Weald diorama fallbacks & all 4 decks native builders verified');
  }

  // -------------------------------------------------------------------------
  // 2. Frostpeak Painterly Brush PBR Material Wiring
  // -------------------------------------------------------------------------
  {
    const sharedPainted = WorldProps.getPaintedMaterial();
    assert.ok(sharedPainted.map, 'WorldProps.getPaintedMaterial has painterly diffuse brush map');
    assert.ok(sharedPainted.normalMap, 'WorldProps.getPaintedMaterial has painterly brush normalMap');

    const frostFactory = DECK_DIORAMA_FACTORIES.frostpeak_spire;
    const frostTile = makeTileFromDeckCard('frostpeak_spire', 0);
    const frostKinds = [
      'hearthfire_beacon',
      'dragonslayer_ballista',
      'gale_rider_shrine',
      'frost_ward_monolith',
      'hollow_oak',
      'grand_statue',
      'toll_booth',
      'sarcophagus',
      'rift_crown',
    ] as const;

    const seenMaterials = new Set<THREE.Material>();
    let pbrMeshCount = 0;
    for (const kind of frostKinds) {
      const inst = frostFactory.createCentrepiece(kind, { deckId: 'frostpeak_spire', tile: frostTile });
      assert.ok(inst, `Frostpeak creates ${kind}`);
      inst.group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat.vertexColors && mat.isMeshStandardMaterial) {
          pbrMeshCount++;
          assert.equal(
            mat.map,
            sharedPainted.map,
            `Frostpeak ${kind} PBR mesh shares WorldProps brush diffuse map`
          );
          assert.equal(
            mat.normalMap,
            sharedPainted.normalMap,
            `Frostpeak ${kind} PBR mesh shares WorldProps brush normalMap`
          );
          assert.equal(mat.userData.sharedMaterial, true, 'Frostpeak PBR material is shared, not per-mesh');
          seenMaterials.add(mat);
        }
      });
    }
    assert.ok(pbrMeshCount > 10, 'Verified Frostpeak vertex-colored PBR meshes');
    assert.ok(seenMaterials.size <= 8, `Expected shared cached Frostpeak materials, got ${seenMaterials.size}`);
    console.log('PASS 2: Frostpeak painterly brush PBR textures & shared materials verified');
  }

  // -------------------------------------------------------------------------
  // 3. Borders, Abyssal Edge Tints, Chasm Skirts, Bezier Paths & .dispose()
  // -------------------------------------------------------------------------
  {
    const sharedPainted = WorldProps.getPaintedMaterial();
    const sharedGlow = WorldProps.getGlowMaterial();
    let sharedDisposed = 0;
    const onSharedDispose = () => {
      sharedDisposed++;
    };
    sharedPainted.addEventListener('dispose', onSharedDispose);
    sharedGlow.addEventListener('dispose', onSharedDispose);

    // Distinct per-deck abyssal edge colors (no hardcoded shared violet)
    const keys = new Set(
      ALL_DECKS.map((d) => ABYSSAL_EDGE_COLORS[d].getHexString())
    );
    assert.equal(keys.size, 4, 'All 4 decks have distinct abyssal edge tints');
    assert.ok(
      ABYSSAL_EDGE_COLORS.ironpeak_delve.r > ABYSSAL_EDGE_COLORS.ironpeak_delve.b,
      'Ironpeak abyssal edge is warm soot-umber'
    );
    assert.ok(
      ABYSSAL_EDGE_COLORS.frostpeak_spire.b > ABYSSAL_EDGE_COLORS.frostpeak_spire.r,
      'Frostpeak abyssal edge is deep glacier-navy'
    );
    assert.ok(
      ABYSSAL_EDGE_COLORS.sunken_empire.g > ABYSSAL_EDGE_COLORS.sunken_empire.r,
      'Sunken abyssal edge is abyssal sea-teal'
    );

    // Closed border ridge height helper returns 0.55..1.0 at rim
    const rimY = computeClosedBorderRidgeY(0, 1.0);
    assert.ok(rimY >= 0.55 && rimY <= 1.0, `Closed border rim ridge height in 0.55..1.0 (got ${rimY})`);
    assert.equal(computeClosedBorderRidgeY(5.0, 1.0), 0);

    for (const deckId of ALL_DECKS) {
      setMatchDeckId(deckId);
      const tile = makeTileFromDeckCard(deckId, 0, 1, 1);
      const geo = new THREE.PlaneGeometry(TILE_WORLD_SIZE, TILE_WORLD_SIZE, 32, 32);
      geo.rotateX(-Math.PI / 2);
      EdgeBlendingSolver.applyBlendedTerrainColors(geo, tile, {}, deckId);

      // Verify path weights exist (including Bezier spurs toward centrepiece/chest)
      const pathAttr = geo.getAttribute('aPathW') as THREE.BufferAttribute;
      let nonZeroPath = 0;
      for (let i = 0; i < pathAttr.count; i++) {
        if (pathAttr.getX(i) > 0.05) nonZeroPath++;
      }
      assert.ok(nonZeroPath > 20, `${deckId} ground geometry has smooth Bezier & lane path weights`);
      geo.dispose();

      // Build organic edge group with unbuilt edges -> chasm skirts descend to y = -6
      const edgeGroup = EdgeBlendingSolver.buildOrganicEdgeGroup(tile, {}, deckId);
      const box = new THREE.Box3().setFromObject(edgeGroup);
      assert.ok(
        box.min.y <= -5.5,
        `${deckId} unbuilt chasm skirt descends to y=-6 (min.y=${box.min.y.toFixed(2)})`
      );

      const trackedGeos = new Set<THREE.BufferGeometry>();
      const trackedInstanced = new Set<THREE.InstancedMesh>();
      edgeGroup.traverse((obj) => {
        if ((obj as THREE.InstancedMesh).isInstancedMesh) {
          trackedInstanced.add(obj as THREE.InstancedMesh);
        } else if ((obj as THREE.Mesh).isMesh) {
          trackedGeos.add((obj as THREE.Mesh).geometry);
        }
      });
      let disposedCount = 0;
      for (const g of trackedGeos) g.addEventListener('dispose', () => { disposedCount++; });
      for (const im of trackedInstanced) im.addEventListener('dispose', () => { disposedCount++; });

      EdgeBlendingSolver.disposeEdgeGroup(edgeGroup);
      assert.equal(
        disposedCount,
        trackedGeos.size + trackedInstanced.size,
        `${deckId} EdgeBlendingSolver.disposeEdgeGroup disposes all owned buffers`
      );
    }

    sharedPainted.removeEventListener('dispose', onSharedDispose);
    sharedGlow.removeEventListener('dispose', onSharedDispose);
    assert.equal(sharedDisposed, 0, 'disposeEdgeGroup must never dispose shared scene materials');
    setMatchDeckId(null);

    console.log('PASS 3: Per-deck abyssal edges, chasm skirts, Bezier paths & .dispose() verified');
  }

  // -------------------------------------------------------------------------
  // 4. Special Tile Visual Role Accents & Landmark Awakening / Ley-Line Tether
  // -------------------------------------------------------------------------
  {
    setMatchDeckId('sunken_empire');

    // _07 Vault -> portcullis archway + gold floor shimmer
    const vaultTile = makeTileFromDeckCard('sunken_empire', 6, 1, 1);
    const builtVault = FountainTileBuilder.build(vaultTile, {}, 'sunken_empire');
    assert.ok(builtVault.root.getObjectByName('vault_accent'), 'Vault _07 renders portcullis & shimmer');
    builtVault.dispose();

    // _08 Gauntlet -> ritual brazier pylons + floor runes
    const gauntletTile = makeTileFromDeckCard('sunken_empire', 7, -1, 1);
    const builtGauntlet = FountainTileBuilder.build(gauntletTile, {}, 'sunken_empire');
    assert.ok(builtGauntlet.root.getObjectByName('gauntlet_accent'), 'Gauntlet _08 renders braziers & runes');
    builtGauntlet.dispose();

    // _06 Canyon -> elevated gorge crags (y=2.5..4.5)
    const canyonTile = makeTileFromDeckCard('sunken_empire', 5, 1, 0);
    const builtCanyon = FountainTileBuilder.build(canyonTile, {}, 'sunken_empire');
    const canyonAccent = builtCanyon.root.getObjectByName('canyon_accent');
    assert.ok(canyonAccent, 'Canyon _06 renders gorge crags');
    const canyonBox = new THREE.Box3().setFromObject(canyonAccent!);
    assert.ok(canyonBox.max.y >= 2.5 && canyonBox.max.y <= 5.0, 'Canyon crags reach y=2.5..4.5');
    builtCanyon.dispose();

    // _05 Crossroads -> 4-way milestone obelisk
    const crossTile = makeTileFromDeckCard('sunken_empire', 4, 0, 1);
    const builtCross = FountainTileBuilder.build(crossTile, {}, 'sunken_empire');
    assert.ok(builtCross.root.getObjectByName('crossroads_accent'), 'Crossroads _05 renders milestone');
    builtCross.dispose();

    // Forward Shop Ace + Awakening Shockwave + Act 3 Ley-line Tether
    const shopAceTile = makeTileFromDeckCard('sunken_empire', 8, 1, 0); // Gilt Exchequer (forwardShop)
    const builtAce = FountainTileBuilder.build(shopAceTile, {}, 'sunken_empire');
    assert.ok(
      builtAce.root.getObjectByName('forward_shop_accent'),
      'Forward Shop Ace renders visible anvil/stall signpost'
    );
    const tether = builtAce.root.getObjectByName('ley_line_tether');
    assert.ok(tether, 'Named Ace mounts Act 3 ley-line tether');
    assert.equal(tether!.visible, false, 'Ley-line tether stays hidden before lateGameAwakened');

    builtAce.update(1.0, { ...shopAceTile, midGameAwakened: true });
    builtAce.update(2.0, { ...shopAceTile, midGameAwakened: true, lateGameAwakened: true });
    assert.equal(tether!.visible, true, 'Ley-line tether illuminates on lateGameAwakened');
    builtAce.dispose();
    setMatchDeckId(null);

    console.log('PASS 4: Special tile role accents, forward shop signpost & Ace ley-line tether verified');
  }

  // -------------------------------------------------------------------------
  // 5. TileGenerator Rotatable Asymmetric bannerOffset & All-Card Fit
  // -------------------------------------------------------------------------
  {
    for (const deckId of ALL_DECKS) {
      const cards = getDeckCards(deckId);
      for (const card of cards) {
        const spots = new Set<string>();
        for (let rot = 0; rot < 4; rot++) {
          const bundle = TileGenerator.buildTileFromCard(card, 1, 0, rot, 'tester');
          assert.ok(
            bundle.tile.obstacles.some((o) => o.kind === 'centrepiece'),
            `${card.id} rot=${rot} still fits centrepiece cleanly`
          );
          assert.ok(bundle.tile.bannerOffset, `${card.id} exposes bannerOffset`);
          assert.equal(bundle.tile.bannerOffset!.x, bundle.tile.bannerX);
          assert.equal(bundle.tile.bannerOffset!.z, bundle.tile.bannerZ);
          spots.add(`${bundle.tile.bannerX},${bundle.tile.bannerZ}`);
        }
        if (card.pokerRole === 'suit_workhorse' || card.pokerRole === 'face_geometry') {
          assert.equal(
            spots.size,
            4,
            `${card.id} (${card.pokerRole}) rotates turret banner across 4 distinct positions on T`
          );
        }
      }
    }

    console.log('PASS 5: TileGenerator rotatable asymmetric bannerOffset verified across all 48 cards');
  }

  // -------------------------------------------------------------------------
  // 6. TileBlueprintPreview Creation, Update, Analysis & Clean .dispose()
  // -------------------------------------------------------------------------
  {
    const preview = new TileBlueprintPreview();
    const wealdCards = getDeckCards('emerald_weald');
    const card = wealdCards[0]; // 3-exit workhorse
    const slot: OpenExitSlot = {
      gridX: 1,
      gridZ: 1,
      requiredExits: ['N', 'W'],
      fromDir: 'W',
      label: 'SE Flank',
      adjacentCount: 2,
    };

    const existingTiles: Array<Pick<TileData, 'gridX' | 'gridZ' | 'exits' | 'collapseState' | 'biome'>> = [
      { gridX: 0, gridZ: 0, exits: ['N', 'E', 'S', 'W'], collapseState: 'safe', biome: 'drawbridge' },
      { gridX: 1, gridZ: 0, exits: ['W', 'S'], collapseState: 'safe', biome: 'whispering_forest' },
      { gridX: 0, gridZ: 1, exits: ['N', 'E'], collapseState: 'safe', biome: 'whispering_forest' },
    ];

    const analyses = [0, 1, 2, 3].map((rot) =>
      computeTileBlueprintAnalysis(card, slot, rot, { existingTiles })
    );

    // At least one rotation forms 2 green loop bridges (no wall seals); at least one rotation seals a doorway
    assert.ok(
      analyses.some((a) => a.loopBridges.length === 2 && a.wallSeals.length === 0),
      'Rotating finds valid 2-bridge loop placement'
    );
    assert.ok(
      analyses.some((a) => a.wallSeals.length >= 1),
      'Rotating exposes Red Wall-Seal warning when blocking a neighbor doorway'
    );

    // Banner turret ring shifts across rotations and reports 13.5u radius
    const turretPositions = new Set(
      analyses.map((a) => `${a.rotatedBannerOffset.x},${a.rotatedBannerOffset.z}`)
    );
    assert.equal(turretPositions.size, 4, 'Turret 13.5u range ring shifts on every 90-deg T rotation');
    assert.equal(analyses[0].turretRangeRadius, PREVIEW_TURRET_RANGE);
    assert.equal(analyses[0].dangerTier, 2, 'Tile at (1,1) is Tier II');
    assert.equal(analyses[0].collapseRingPriority, 'outer_ring');

    // Outer vs Crucible Rim classification check
    const innerSlot: OpenExitSlot = {
      gridX: 0,
      gridZ: -1,
      requiredExits: ['S'],
      fromDir: 'S',
      label: 'N Rim',
      adjacentCount: 1,
    };
    const innerAnalysis = computeTileBlueprintAnalysis(card, innerSlot, 0, { existingTiles });
    assert.equal(innerAnalysis.collapseRingPriority, 'inner_crucible_rim');

    // Three.js overlay mount, signature reuse, tick, hide & dispose
    const first = preview.update(card, slot, 0, true, { existingTiles });
    assert.equal(preview.root.visible, true);
    assert.ok(preview.root.getObjectByName('blueprint_turret_ring'));
    assert.ok(preview.root.getObjectByName('blueprint_loop_bridges'));
    assert.ok(preview.root.getObjectByName('blueprint_frontier_arrows'));
    assert.ok(preview.root.getObjectByName('blueprint_wall_seals'));
    assert.ok(preview.root.getObjectByName('blueprint_features'));
    assert.ok(preview.root.getObjectByName('blueprint_collapse_ring'));
    assert.equal(first.turretRangeRadius, 13.5);

    preview.tick(0.5);
    preview.update(card, slot, 2, false, { existingTiles });
    preview.tick(1.0);

    const ownedGeos = new Set<THREE.BufferGeometry>();
    const ownedMats = new Set<THREE.Material>();
    preview.root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry) ownedGeos.add(m.geometry);
      if (m.material) {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) ownedMats.add(mat);
      }
    });
    let disposedPreviewCount = 0;
    for (const g of ownedGeos) g.addEventListener('dispose', () => { disposedPreviewCount++; });
    for (const m of ownedMats) m.addEventListener('dispose', () => { disposedPreviewCount++; });

    preview.hide();
    assert.equal(preview.root.visible, false);
    preview.dispose();
    assert.equal(
      disposedPreviewCount,
      ownedGeos.size + ownedMats.size,
      'TileBlueprintPreview.dispose cleans up all geometries & materials'
    );

    console.log('PASS 6: TileBlueprintPreview analysis, 3D overlay, tick & .dispose() verified');
  }

  // -------------------------------------------------------------------------
  // 7. SoundEffects Placement Chords & New Landmark / Shrine / Hazard Cues
  // -------------------------------------------------------------------------
  {
    let oscStarts = 0;
    let noiseStarts = 0;

    const makeParam = () => ({
      value: 1,
      setValueAtTime: () => {},
      linearRampToValueAtTime: () => {},
      exponentialRampToValueAtTime: () => {},
      cancelScheduledValues: () => {},
    });
    const fakeCtx = {
      currentTime: 0,
      sampleRate: 44100,
      state: 'running',
      destination: {},
      resume: async () => {},
      createDynamicsCompressor: () => ({
        threshold: makeParam(),
        knee: makeParam(),
        ratio: makeParam(),
        attack: makeParam(),
        release: makeParam(),
        connect: () => {},
      }),
      createGain: () => ({
        gain: makeParam(),
        connect: () => {},
      }),
      createOscillator: () => ({
        type: 'sine',
        frequency: makeParam(),
        connect: () => {},
        start: () => { oscStarts++; },
        stop: () => {},
      }),
      createBuffer: (_c: number, len: number) => ({
        sampleRate: 44100,
        getChannelData: () => new Float32Array(len),
      }),
      createBufferSource: () => ({
        buffer: null,
        loop: false,
        connect: () => {},
        start: () => { noiseStarts++; },
        stop: () => {},
      }),
      createBiquadFilter: () => ({
        type: 'lowpass',
        Q: makeParam(),
        frequency: makeParam(),
        connect: () => {},
      }),
    };

    const g = globalThis as Record<string, unknown>;
    const hadWindow = 'window' in g;
    const prevWindow = g.window;
    g.window = {
      AudioContext: function MockAudioCtx() {
        return fakeCtx;
      },
    };

    try {
      SoundEffects.muted = false;
      SoundEffects.sfxEnabled = true;

      SoundEffects.playTilePlaced();
      SoundEffects.playTilePlaced('suit_workhorse', 'emerald_weald');
      SoundEffects.playTilePlaced('face_geometry', 'ironpeak_delve');
      SoundEffects.playTilePlaced('vault', 'frostpeak_spire');
      SoundEffects.playTilePlaced('ace_landmark', 'sunken_empire');

      const beforeCues = oscStarts + noiseStarts;
      SoundEffects.playLandmarkAwaken();
      SoundEffects.playWarDrum();
      SoundEffects.playArcaneObelisk();
      SoundEffects.playCinderVentErupt();
      SoundEffects.playBriarSnare();

      assert.ok(oscStarts >= 25, `Expected synthesized oscillator notes across cues (got ${oscStarts})`);
      assert.ok(noiseStarts >= 6, `Expected filtered noise bursts across cues (got ${noiseStarts})`);
      assert.ok(oscStarts + noiseStarts > beforeCues + 10, 'All 5 new SoundEffects cues emit audio');
    } finally {
      if (!hadWindow) delete g.window;
      else g.window = prevWindow;
    }

    console.log('PASS 7: SoundEffects role/deck tile-placement chords & 5 new cues verified');
  }

  console.log('ALL WAVE 7E MAP & PLACEMENT TESTS PASSED');
} finally {
  restoreDoc();
}
