import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  type DeckThemeId,
  type OpenExitSlot,
  type PendingTileDraftOption,
  type TileCardDefinition,
  type TileData,
} from '../../../../shared/protocol.js';
import { getDeckCards } from '../../../../shared/themedDecks.js';
import {
  TOPOLOGY_GRID_CELLS,
  TOPOLOGY_MASK,
  TOPOLOGY_WALL_MAX_HEIGHT,
  TOPOLOGY_WALL_MIN_HEIGHT,
  getCardPlacecraftSummary,
} from '../../../../shared/tileTopology.js';
import {
  TileBlueprintPreview,
  computeTileBlueprintAnalysis,
} from '../TileBlueprintPreview.js';
import { HoveredTilePreviewMesh } from '../../entities/DungeonEntities.js';
import {
  MINI_CARD_CSS_SIZE,
  MINI_CARD_DPR,
  renderMiniCardTopologyDiagram,
  resolveDraftCardPlacecraft,
} from '../../ui/TilePlacementOverlay.js';
import { resolveMinimapTileTopology } from '../../ui/MinimapWidget.js';

function toDraftOption(card: TileCardDefinition): PendingTileDraftOption {
  return {
    id: card.id,
    cardId: card.id,
    archetypeId: card.archetypeId,
    pokerRole: card.pokerRole,
    forceDangerTier: card.forceDangerTier,
    cardNumber: card.cardNumber,
    biome: card.biome,
    name: card.name,
    tier: card.tier,
    midGameDynamic: card.midGameDynamic,
    midGameLabel: card.midGameLabel,
    lateGameDynamic: card.lateGameDynamic,
    lateGameLabel: card.lateGameLabel,
    strategicTag: card.strategicTag,
    description: card.description,
    lore: card.lore,
    sightlines: card.sightlines,
    mobDensity: card.mobDensity,
    baseExits: card.baseExits,
    edgeFeatures: card.edgeFeatures,
    spawnerCount: card.spawnerCount,
    spawnerName: card.spawnerName,
    bonusGoldCache: card.bonusGoldCache,
    resourceSummary: 'Gold & Gems',
    shrineHazardLabel: card.shrineHazard?.name ?? '',
    accentColor: card.accentColor,
    obstacles: card.obstacles,
    resourceNodes: card.resourceNodes,
    shrineHazard: card.shrineHazard,
    spawnerSlots: card.spawnerSlots,
    chestOffset: card.chestOffset,
    centrepieceKind: card.centrepieceKind,
    cardArchitecture: card.cardArchitecture,
  };
}

const DEFAULT_SLOT: OpenExitSlot = {
  gridX: 1,
  gridZ: 1,
  requiredExits: ['N', 'W'],
  fromDir: 'W',
  label: 'SE Flank',
  adjacentCount: 2,
};

const MIDLINE_SLOT_NE: OpenExitSlot = {
  gridX: 1,
  gridZ: -1,
  requiredExits: ['S', 'W'],
  fromDir: 'S',
  label: 'NE Midline Seam',
  adjacentCount: 2,
};

const MIDLINE_SLOT_SW: OpenExitSlot = {
  gridX: -1,
  gridZ: 1,
  requiredExits: ['N', 'E'],
  fromDir: 'N',
  label: 'SW Midline Seam',
  adjacentCount: 2,
};

async function runTests(): Promise<void> {
  // ---------------------------------------------------------------------------
  // 1. Non-emerald_weald deck IDs flow through TileBlueprintPreview (bugfix)
  // ---------------------------------------------------------------------------
  {
    const deckExpectations: Array<{
      deckId: DeckThemeId;
      expectedFeatures: ReadonlySet<string>;
    }> = [
      {
        deckId: 'ironpeak_delve',
        expectedFeatures: new Set(['slag_crucible', 'steam_vent']),
      },
      {
        deckId: 'frostpeak_spire',
        expectedFeatures: new Set(['ice_sheet', 'signal_beacon']),
      },
      {
        deckId: 'sunken_empire',
        expectedFeatures: new Set(['colonnade', 'tidal_sluice']),
      },
    ];

    for (const { deckId, expectedFeatures } of deckExpectations) {
      const cards = getDeckCards(deckId);
      let sawDeckFeature = false;
      for (const card of cards) {
        // Omit deckId on input, supply via context.deckId to test both paths
        const analysis = computeTileBlueprintAnalysis(
          {
            cardId: card.id,
            archetypeId: card.archetypeId,
            cardArchitecture: card.cardArchitecture,
            cardNumber: card.cardNumber,
            biome: card.biome,
            tier: card.tier,
            pokerRole: card.pokerRole,
            lateGameDynamic: card.lateGameDynamic,
            baseExits: card.baseExits,
            obstacles: card.obstacles,
            spawnerSlots: card.spawnerSlots,
            shrineHazard: card.shrineHazard,
            chestOffset: card.chestOffset,
          },
          DEFAULT_SLOT,
          0,
          { deckId }
        );
        assert.equal(
          analysis.resolvedDeckId,
          deckId,
          `resolvedDeckId should preserve ${deckId} instead of hardcoding emerald_weald`
        );
        if (analysis.rotatedFeatures.some((f) => expectedFeatures.has(f.kind))) {
          sawDeckFeature = true;
        }
      }
      assert.equal(
        sawDeckFeature,
        true,
        `${deckId} blueprint preview must emit its real deck-aware features`
      );

      // Also verify prefix inference when neither card.deckId nor context.deckId is passed
      const inferred = computeTileBlueprintAnalysis(
        {
          cardId: cards[0].id,
          cardNumber: cards[0].cardNumber,
          biome: cards[0].biome,
          baseExits: cards[0].baseExits,
          obstacles: cards[0].obstacles,
          spawnerSlots: cards[0].spawnerSlots,
          shrineHazard: cards[0].shrineHazard,
        },
        DEFAULT_SLOT,
        0
      );
      assert.equal(
        inferred.resolvedDeckId,
        deckId,
        `Deck ID inferred cleanly from cardId prefix (${cards[0].id})`
      );
    }

    console.log('PASS 1: Non-emerald_weald deck IDs flow through TileBlueprintPreview');
  }

  // ---------------------------------------------------------------------------
  // 2. Topology walls, chasm cutouts & directional flow arrows rotate across 0..3
  // ---------------------------------------------------------------------------
  {
    const ironpeakCards = getDeckCards('ironpeak_delve');
    const chokeCard = ironpeakCards.find((c) => c.baseExits.length === 2);
    assert.ok(chokeCard, 'Ironpeak deck includes a 2-exit hourglass_choke card');

    const chokeAnalyses = [0, 1, 2, 3].map((rot) =>
      computeTileBlueprintAnalysis(chokeCard, DEFAULT_SLOT, rot, { deckId: 'ironpeak_delve' })
    );

    // Chasm cutouts rotate across all 4 rotations and are distinct from standing walls
    for (const a of chokeAnalyses) {
      assert.equal(a.compiledTopology.templateId, 'hourglass_choke');
      assert.ok(a.topologyChasms.length >= 2, 'Hourglass choke emits twin chasm cutouts');
      assert.ok(a.topologyWalls.length >= 2, 'Hourglass choke emits standing walls');
      assert.ok(a.flowArrows.length >= 2, 'Hourglass choke emits directional funnel arrows');
      for (const w of a.topologyWalls) {
        assert.ok(
          w.height >= TOPOLOGY_WALL_MIN_HEIGHT && w.height <= TOPOLOGY_WALL_MAX_HEIGHT,
          `Standing wall height ${w.height} stays within 1.8..2.2u`
        );
      }
    }

    // Wall midpoints shift across all 4 rotations
    const wallSignatures = new Set(
      chokeAnalyses.map((a) =>
        a.topologyWalls.map((w) => `${w.ax.toFixed(1)},${w.az.toFixed(1)}`).join(';')
      )
    );
    assert.equal(wallSignatures.size, 4, 'Topology walls produce 4 distinct orientations across T=0..3');

    // Chasm orientations flip between N-S (rot 0/2) and E-W (rot 1/3)
    const chasm0 = chokeAnalyses[0].topologyChasms[0];
    const chasm1 = chokeAnalyses[1].topologyChasms[0];
    assert.ok(
      Math.abs(chasm0.ax - chasm1.ax) > 1 || Math.abs(chasm0.az - chasm1.az) > 1,
      'Chasm cutout rotates 90 degrees on T press'
    );

    // Roundabout emits 4 clockwise slipstream arrows rotating across 0..3
    const rotaryCard = ironpeakCards.find((c) => c.cardNumber === 5);
    assert.ok(rotaryCard, 'Deck includes card #5 roundabout_hub');
    const rotary0 = computeTileBlueprintAnalysis(rotaryCard, DEFAULT_SLOT, 0, {
      deckId: 'ironpeak_delve',
    });
    const rotary1 = computeTileBlueprintAnalysis(rotaryCard, DEFAULT_SLOT, 1, {
      deckId: 'ironpeak_delve',
    });
    const slip0 = rotary0.flowArrows.filter((f) => f.kind === 'slipstream_cw');
    const slip1 = rotary1.flowArrows.filter((f) => f.kind === 'slipstream_cw');
    assert.equal(slip0.length, 4, 'Roundabout emits 4 clockwise slipstream flow arrows');
    assert.notEqual(
      `${slip0[0].x},${slip0[0].z}`,
      `${slip1[0].x},${slip1[0].z}`,
      'Roundabout slipstream arrows rotate live on T press'
    );

    console.log('PASS 2: Topology walls, chasms & flow arrows rotate cleanly across 0..3');
  }

  // ---------------------------------------------------------------------------
  // 3. HoveredTilePreviewMesh 3D Hologram Walls, Midline Seam & Clean .dispose()
  // ---------------------------------------------------------------------------
  {
    const frostCards = getDeckCards('frostpeak_spire');
    const chokeCard = frostCards.find((c) => c.baseExits.length === 2)!;
    const opt = toDraftOption(chokeCard);
    const hoverMesh = new HoveredTilePreviewMesh();

    // Non-midline placement first
    hoverMesh.show(opt, DEFAULT_SLOT, 0, true, { deckId: 'frostpeak_spire' });
    assert.equal(hoverMesh.lastAnalysis?.isMidlineSeam, false);
    assert.equal(hoverMesh.lastAnalysis?.midlineRotationHint, null);
    assert.ok(hoverMesh.root.getObjectByName('hologram_topology_walls'));
    assert.ok(hoverMesh.root.getObjectByName('hologram_chasm_cutouts'));
    assert.ok(hoverMesh.root.getObjectByName('hologram_flow_arrows'));
    assert.equal(hoverMesh.root.getObjectByName('blueprint_midline_hint'), undefined);

    // Act 2 Midline seam (+1,-1) and (-1,+1) — Council Refinement #5
    hoverMesh.show(opt, MIDLINE_SLOT_NE, 1, true, { deckId: 'frostpeak_spire' });
    const neAnalysis = hoverMesh.lastAnalysis;
    assert.ok(neAnalysis, 'Midline analysis populated');
    assert.equal(neAnalysis.isMidlineSeam, true);
    assert.ok(
      neAnalysis.midlineRotationHint?.includes('MIDLINE SEAM'),
      'Midline seam emits adversarial [T] rotation hint'
    );
    assert.ok(
      hoverMesh.root.getObjectByName('blueprint_midline_hint'),
      'Midline seam mounts blueprint_midline_hint sprite'
    );

    const flowGroup = hoverMesh.root.getObjectByName('hologram_flow_arrows') as THREE.Group;
    assert.ok(flowGroup && flowGroup.children.length >= 2);
    const firstArrow = flowGroup.children[0] as THREE.Mesh;
    const arrowMat = firstArrow.material as THREE.MeshBasicMaterial;
    assert.equal(
      arrowMat.color.getHex(),
      0xfde047,
      'Midline seam emphasizes approach arrows in antique-gold'
    );

    hoverMesh.show(opt, MIDLINE_SLOT_SW, 2, true, { deckId: 'frostpeak_spire' });
    assert.equal(hoverMesh.lastAnalysis?.isMidlineSeam, true);
    hoverMesh.update(0.75);

    // Track every unique geometry & material owned by HoveredTilePreviewMesh before dispose
    const ownedGeos = new Set<THREE.BufferGeometry>();
    const ownedMats = new Set<THREE.Material>();
    hoverMesh.root.traverse((obj) => {
      const m = obj as THREE.Mesh & THREE.Line;
      if (m.geometry) ownedGeos.add(m.geometry);
      if (m.material) {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) ownedMats.add(mat);
      }
    });
    let disposedCount = 0;
    for (const g of ownedGeos) g.addEventListener('dispose', () => { disposedCount++; });
    for (const m of ownedMats) m.addEventListener('dispose', () => { disposedCount++; });

    hoverMesh.dispose();
    assert.equal(
      disposedCount,
      ownedGeos.size + ownedMats.size,
      'HoveredTilePreviewMesh.dispose cleans up every hologram geometry & material'
    );

    // Also verify TileBlueprintPreview direct update/dispose with midline sprite
    const bp = new TileBlueprintPreview();
    bp.update(chokeCard, MIDLINE_SLOT_NE, 0, true, { deckId: 'frostpeak_spire' });
    assert.ok(bp.root.getObjectByName('blueprint_midline_hint'));
    bp.dispose();

    console.log('PASS 3: HoveredTilePreviewMesh 3D hologram prisms, midline clarity & .dispose() verified');
  }

  // ---------------------------------------------------------------------------
  // 4. getCardPlacecraftSummary & Draft Card 112x112 (2x DPR) Diagram + Pareto Chips
  // ---------------------------------------------------------------------------
  {
    const decks: DeckThemeId[] = [
      'emerald_weald',
      'ironpeak_delve',
      'frostpeak_spire',
      'sunken_empire',
    ];
    let totalChecked = 0;
    for (const deckId of decks) {
      const cards = getDeckCards(deckId);
      for (const card of cards) {
        const summary = getCardPlacecraftSummary(card);
        assert.ok(summary.topologyBadge.length > 0, `${card.id}: topologyBadge populated`);
        assert.ok(summary.specialSpotBadge.length > 0, `${card.id}: specialSpotBadge populated`);
        assert.ok(summary.specialistBadge.length > 0, `${card.id}: specialistBadge populated`);
        assert.ok(summary.loreTag.length > 0, `${card.id}: loreTag populated`);
        assert.ok(summary.adversarialHint.length > 0, `${card.id}: adversarialHint populated`);

        const opt = toDraftOption(card);
        const resolved = resolveDraftCardPlacecraft(opt, deckId);
        assert.ok(resolved.topologyShapeChip.length > 0);
        assert.ok(resolved.specialSpotIconSvg.includes('<svg'));
        assert.ok(resolved.specialistIconSvg.includes('<svg'));
        assert.equal(resolved.loreTag, summary.loreTag);
        totalChecked++;
      }
    }
    assert.equal(totalChecked, 48, 'All 48 cards across 4 decks populate Placecraft badges cleanly');

    // Test 112x112 (2x DPR -> 224x224) diagram live rotation on mock canvas
    const ops: string[] = [];
    let rotatedMinus45 = false;
    const mockCtx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      save() {},
      restore() {},
      clearRect() {},
      fillRect() { ops.push(`fillRect:${this.fillStyle}`); },
      strokeRect() { ops.push(`strokeRect:${this.strokeStyle}`); },
      translate() {},
      rotate(r: number) {
        if (Math.abs(r + Math.PI / 4) < 1e-6) rotatedMinus45 = true;
      },
      beginPath() {},
      closePath() {},
      rect() {},
      clip() {},
      arc() {},
      moveTo() {},
      lineTo() {},
      setLineDash() {},
      fill() { ops.push(`fill:${this.fillStyle}`); },
      stroke() { ops.push(`stroke:${this.strokeStyle}`); },
    };
    const mockCanvas = {
      width: MINI_CARD_CSS_SIZE * MINI_CARD_DPR,
      height: MINI_CARD_CSS_SIZE * MINI_CARD_DPR,
      getContext: () => mockCtx,
    } as unknown as HTMLCanvasElement;

    const sunkenChoke = getDeckCards('sunken_empire').find((c) => c.baseExits.length === 2)!;
    const compiled0 = renderMiniCardTopologyDiagram(mockCanvas, toDraftOption(sunkenChoke), 0, 'sunken_empire');
    const compiled1 = renderMiniCardTopologyDiagram(mockCanvas, toDraftOption(sunkenChoke), 1, 'sunken_empire');
    assert.ok(compiled0 && compiled1);
    assert.equal(rotatedMinus45, true, 'Mini card diagram renders in -45 deg diamond orientation');
    assert.notEqual(compiled0.rotation, compiled1.rotation, 'Mini card diagram rotates live on T');
    assert.ok(ops.includes('stroke:#05040a'), 'Mini card diagram draws dark negative-space chasm cutouts');
    assert.ok(ops.includes('fill:#fde047'), 'Mini card diagram draws gold star & exit chevrons');
    assert.ok(ops.includes('fill:#ef4444'), 'Mini card diagram draws crimson specialist pip');

    console.log('PASS 4: All 48 Placecraft summaries & 112x112 2x DPR topology diagram verified');
  }

  // ---------------------------------------------------------------------------
  // 5. 45° Minimap 16x16 Topology Silhouette Resolution & Rotation Alignment
  // ---------------------------------------------------------------------------
  {
    const baseTile: TileData = {
      id: 't_choke',
      cardId: 'ironpeak_delve_06',
      cardNumber: 6,
      gridX: 1,
      gridZ: 0,
      biome: 'mossy_cavern',
      name: 'Obsidian Gorge',
      tier: 'frontier',
      midGameDynamic: 'none',
      midGameLabel: '',
      lateGameDynamic: 'none',
      lateGameLabel: '',
      strategicTag: '',
      lore: '',
      sightlines: '',
      mobDensity: 'Moderate',
      exits: ['N', 'S'],
      edgeFeatures: { N: 'open_clearing', E: 'open_clearing', S: 'open_clearing', W: 'open_clearing' },
      rotation: 0,
      obstacles: [],
      chestId: null,
      chestX: 0,
      chestZ: 0,
      chestOpened: false,
      discoveredBy: null,
      placedAt: 0,
      owner: 'neutral',
      bannerHp: 500,
      bannerMaxHp: 500,
      turretCooldown: 0,
      bannerX: 0,
      bannerZ: 0,
      collapseState: 'safe',
      spineRole: 'none',
      topologyId: 'hourglass_choke',
    };

    const topo0 = resolveMinimapTileTopology(baseTile);
    const topo1 = resolveMinimapTileTopology({ ...baseTile, rotation: 1, exits: ['E', 'W'] });
    assert.ok(topo0 && topo1);
    assert.equal(topo0.grid.length, TOPOLOGY_GRID_CELLS);
    assert.ok(
      Array.from(topo0.grid).some((b) => (b & TOPOLOGY_MASK.CHASM) !== 0),
      'Minimap silhouette grid contains CHASM cutout cells'
    );
    assert.ok(
      Array.from(topo0.grid).some((b) => (b & TOPOLOGY_MASK.MOVE) !== 0),
      'Minimap silhouette grid contains MOVE wall cutout cells'
    );
    assert.notDeepEqual(
      Array.from(topo0.grid),
      Array.from(topo1.grid),
      'Minimap 16x16 silhouette rotates when tile.rotation changes'
    );

    // Spine landmarks skip micro-topology overlay
    const fountainTile: TileData = { ...baseTile, biome: 'fountain', spineRole: 'red_fountain' };
    assert.equal(resolveMinimapTileTopology(fountainTile), null);

    console.log('PASS 5: Minimap 16x16 topology silhouette resolution & rotation verified');
  }

  console.log('ALL TILE BLUEPRINT PREVIEW & CLIENT READABILITY TESTS PASSED');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
