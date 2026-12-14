import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import type { DeckThemeId, TileData } from '../../../../shared/protocol.js';
import { getDeckCards } from '../../../../shared/themedDecks.js';
import {
  TOPOLOGY_MASK,
  resolveCardTopologyId,
  sampleTopologyGridMask,
} from '../../../../shared/tileTopology.js';
import { FloorDecals, type FloorDecalKind } from '../../art/GroundSurfaces.js';
import {
  NON_WEALD_LANDMARK_SLOTS,
  type NonWealdLandmarkModelName,
  PROP_MODEL_FILES,
  PropModels,
} from '../../three/PropModels.js';
import { EdgeBlendingSolver } from '../EdgeBlendingSolver.js';
import { FountainTileBuilder } from '../FountainTileBuilder.js';
import { resolveTileCompiledTopology } from '../TopologyWallMeshBuilder.js';

const ALL_DECKS: readonly DeckThemeId[] = [
  'emerald_weald',
  'ironpeak_delve',
  'frostpeak_spire',
  'sunken_empire',
];

const DECAL_KINDS: readonly FloorDecalKind[] = ['medallion', 'runner'];

function makeTileFromCard(deckId: DeckThemeId, cardIdx: number, rotation = 0): TileData {
  const card = getDeckCards(deckId)[cardIdx];
  return {
    id: `tile_${deckId}_${cardIdx}_r${rotation}`,
    cardId: card.id,
    archetypeId: card.archetypeId,
    pokerRole: card.pokerRole,
    forceDangerTier: card.forceDangerTier,
    cardNumber: card.cardNumber,
    gridX: 1,
    gridZ: 0,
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
    rotation,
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
    topologyId: card.topologyId ?? resolveCardTopologyId(card),
  };
}

// 1. Deck-isolated floor decal textures exist on disk & carry distinct deck motifs
{
  const expectedMotifs: Record<DeckThemeId, Record<FloorDecalKind, string>> = {
    emerald_weald: { medallion: 'sun_dial_mosaic', runner: 'moss_stone_runner' },
    ironpeak_delve: { medallion: 'forge_grate_plate', runner: 'iron_grate_walkway' },
    frostpeak_spire: { medallion: 'cracked_ice_plate', runner: 'frost_slate_plate' },
    sunken_empire: { medallion: 'sunken_mosaic', runner: 'timber_chasm_bridge' },
  };

  for (const deckId of ALL_DECKS) {
    for (const kind of DECAL_KINDS) {
      const paths = FloorDecals.getTexturePaths(deckId, kind);
      assert.ok(
        paths.diffuse.startsWith(`/textures/${deckId}/`),
        `Diffuse decal path must stay isolated to ${deckId}: ${paths.diffuse}`
      );
      assert.ok(
        paths.normal.startsWith(`/textures/${deckId}/`),
        `Normal decal path must stay isolated to ${deckId}: ${paths.normal}`
      );
      for (const url of [paths.diffuse, paths.normal]) {
        const diskPath = resolve(process.cwd(), 'client', 'public', url.slice(1));
        assert.ok(existsSync(diskPath), `Missing baked floor decal texture: ${diskPath}`);
      }
      assert.equal(FloorDecals.getMotifLabel(deckId, kind), expectedMotifs[deckId][kind]);

      const mat = FloorDecals.getMaterial(deckId, kind);
      assert.ok(mat instanceof THREE.MeshStandardMaterial);
      assert.equal(mat.transparent, true);
      assert.equal(mat.depthWrite, false);
      assert.equal(mat.polygonOffset, true);
      assert.equal(mat.userData.deckId, deckId);
      assert.equal(mat.userData.motifLabel, expectedMotifs[deckId][kind]);
    }
  }
  assert.equal(FloorDecals.getCacheSize(), 8, 'Expected 4 decks x 2 decal kinds cached');
  FloorDecals.dispose();
  assert.equal(FloorDecals.getCacheSize(), 0, 'FloorDecals.dispose() must clear cached materials');
  console.log('PASS 1: Deck-isolated painterly floor decals & disposal verified.');
}

// 2. Per-template floor decal placement & tile lifecycle disposal
{
  if (typeof (globalThis as { document?: unknown }).document === 'undefined') {
    const ctxProxy = new Proxy(
      {
        createImageData: (w: number, h: number) => ({
          data: new Uint8ClampedArray(w * h * 4),
          width: w,
          height: h,
        }),
        getImageData: (_x: number, _y: number, w: number, h: number) => ({
          data: new Uint8ClampedArray(w * h * 4),
          width: w,
          height: h,
        }),
        createLinearGradient: () => ({ addColorStop() {} }),
        createRadialGradient: () => ({ addColorStop() {} }),
      },
      {
        get(target, prop) {
          if (prop in target) return (target as Record<PropertyKey, unknown>)[prop];
          return () => {};
        },
      }
    );
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({
        width: 256,
        height: 256,
        getContext: () => ctxProxy,
      }),
    };
  }

  for (const deckId of ALL_DECKS) {
    const cards = getDeckCards(deckId);
    for (let i = 0; i < cards.length; i++) {
      const tile = makeTileFromCard(deckId, i, i % 4);
      const placements = FountainTileBuilder.computeTileFloorDecalPlacements(tile, deckId);
      assert.ok(
        placements.length >= 1,
        `Expected >= 1 floor decal placement for ${deckId}/${cards[i].id}`
      );
      for (const p of placements) {
        assert.ok(
          Math.abs(p.x) <= 23.5 && Math.abs(p.z) <= 23.5,
          `Decal (${p.x}, ${p.z}) exceeded playable inset bounds on ${cards[i].id}`
        );
        assert.ok(
          p.y > 0 && p.y <= 0.05,
          `Decal y=${p.y} must stay flush on flat y=0 floor on ${cards[i].id}`
        );
      }
    }

    // Build and cleanly dispose an Ace and a Workhorse tile per deck
    for (const idx of [0, 8]) {
      const tile = makeTileFromCard(deckId, idx, 0);
      const built = FountainTileBuilder.build(tile, {}, deckId);
      const decalGroup = built.root.getObjectByName('tile_floor_decals');
      assert.ok(decalGroup, `tile_floor_decals group missing on ${deckId} card ${idx}`);
      assert.ok(decalGroup.children.length >= 1, `Expected mounted decal meshes on ${deckId} card ${idx}`);
      let disposedGeos = 0;
      for (const child of decalGroup.children) {
        assert.equal(child.userData.deckId, deckId, `Decal deck isolation violated on ${deckId}`);
        const mesh = child as THREE.Mesh;
        const origDispose = mesh.geometry.dispose.bind(mesh.geometry);
        mesh.geometry.dispose = () => {
          disposedGeos++;
          origDispose();
        };
      }
      built.dispose();
      assert.equal(
        disposedGeos,
        decalGroup.children.length,
        `Every floor decal PlaneGeometry must dispose on tile teardown (${deckId} card ${idx})`
      );
    }
  }
  FloorDecals.dispose();
  console.log('PASS 2: Per-template floor decal placements & clean tile disposal verified across all 48 cards.');
}

// 3. SAFE_LANE ground dressing scatter alignment (replaces hardcoded center cross)
{
  // 3a. promenade_cloister has an outer ring safe_lane (innerR=16.5..outerR=24.5) outside the old 7.5u cross
  const cloisterTile = makeTileFromCard('emerald_weald', 3, 0);
  const cloisterTopo = resolveTileCompiledTopology(cloisterTile);
  assert.ok(cloisterTopo && cloisterTopo.templateId === 'promenade_cloister');
  assert.equal(
    EdgeBlendingSolver.isGroundDressingPointClearOfLanes(cloisterTopo, 14.5, 14.5),
    false,
    'Outer cloister ring SAFE_LANE point (14.5, 14.5) must be kept clear of ground dressing'
  );

  // 3b. horseshoe_vault has south-only safe_lane; south entry must be rejected
  const vaultTile = makeTileFromCard('ironpeak_delve', 6, 0);
  const vaultTopo = resolveTileCompiledTopology(vaultTile);
  assert.ok(vaultTopo && vaultTopo.templateId === 'horseshoe_vault');
  assert.equal(
    EdgeBlendingSolver.isGroundDressingPointClearOfLanes(vaultTopo, 0, 14),
    false,
    'Vault south SAFE_LANE entry point (0, 14) must be rejected'
  );

  // 3c. Exhaustive invariant across all 48 cards: no accepted scatter point ever lands on SAFE_LANE, MOVE, or CHASM
  let totalAccepted = 0;
  let acceptedInsideLegacyCross = 0;
  for (const deckId of ALL_DECKS) {
    const cards = getDeckCards(deckId);
    for (let i = 0; i < cards.length; i++) {
      const tile = makeTileFromCard(deckId, i, 0);
      const topo = resolveTileCompiledTopology(tile);
      assert.ok(topo, `Missing compiled topology for ${cards[i].id}`);
      for (let gx = -24; gx <= 24; gx += 4) {
        for (let gz = -24; gz <= 24; gz += 4) {
          if (EdgeBlendingSolver.isGroundDressingPointClearOfLanes(topo, gx, gz, 0, 0)) {
            totalAccepted++;
            if (Math.abs(gx) < 7.5 || Math.abs(gz) < 7.5) {
              acceptedInsideLegacyCross++;
            }
            const mask = sampleTopologyGridMask(topo, gx, gz);
            assert.equal(
              mask & (TOPOLOGY_MASK.SAFE_LANE | TOPOLOGY_MASK.MOVE | TOPOLOGY_MASK.CHASM),
              0,
              `Accepted scatter point (${gx},${gz}) on ${cards[i].id} violated SAFE_LANE/MOVE/CHASM mask=${mask}`
            );
          }
        }
      }
    }
  }
  assert.ok(totalAccepted > 500, `Expected substantial valid scatter area, got ${totalAccepted}`);
  assert.ok(
    acceptedInsideLegacyCross > 0,
    'Expected non-SAFE_LANE points inside legacy |x|<7.5||z|<7.5 cross to be eligible on asymmetric templates'
  );
  console.log(
    `PASS 3: SAFE_LANE scatter verified (${totalAccepted} valid cells, ${acceptedInsideLegacyCross} unlocked from legacy center cross).`
  );
}

// 4. Pre-wired non-Weald `.glb` landmark slots (PRO-17 -> PRO-22): strict deck isolation & zero 404s
{
  const expectedSlots: ReadonlyArray<{
    model: NonWealdLandmarkModelName;
    deckId: DeckThemeId;
    relPath: string;
  }> = [
    { model: 'magma_siphon_forge', deckId: 'ironpeak_delve', relPath: 'landmarks/magma_siphon_forge.glb' },
    { model: 'obsidian_cooling_spire', deckId: 'ironpeak_delve', relPath: 'landmarks/obsidian_cooling_spire.glb' },
    { model: 'hearthfire_beacon', deckId: 'frostpeak_spire', relPath: 'landmarks/hearthfire_beacon.glb' },
    { model: 'frost_ward_monolith', deckId: 'frostpeak_spire', relPath: 'landmarks/frost_ward_monolith.glb' },
    { model: 'gilt_exchequer', deckId: 'sunken_empire', relPath: 'landmarks/gilt_exchequer.glb' },
    { model: 'lighthouse_of_the_lost', deckId: 'sunken_empire', relPath: 'landmarks/lighthouse_of_the_lost.glb' },
  ];

  assert.equal(Object.keys(NON_WEALD_LANDMARK_SLOTS).length, 6, 'Expected 6 pre-wired non-Weald landmark slots');

  let loadCalls = 0;
  const loaderRef = (PropModels as unknown as { loader: { load: (...args: unknown[]) => void } }).loader;
  const origLoad = loaderRef.load;
  loaderRef.load = () => {
    loadCalls++;
  };

  try {
    for (const entry of expectedSlots) {
      assert.equal(PROP_MODEL_FILES[entry.model], entry.relPath);
      const slot = NON_WEALD_LANDMARK_SLOTS[entry.model];
      assert.ok(slot, `Missing NON_WEALD_LANDMARK_SLOTS entry for ${entry.model}`);
      assert.equal(slot.deckId, entry.deckId);
      assert.equal(slot.shipped, false, `${entry.model} should remain shipped:false until PRO-22 lands .glb`);
      assert.equal(slot.fit.groundFlush, true, `${entry.model} must ground flush at y = 0.0000`);
      assert.ok(slot.maxBudgetMiB <= 1.5, `${entry.model} budget must stay <= 1.5 MiB`);
      assert.equal(PropModels.isEnabled(entry.model), false, `${entry.model} must be disabled while unshipped`);

      // Strict deck isolation: resolves ONLY on its own deck, never on other 3 decks
      const matched = FountainTileBuilder.resolveLandmarkModelSlot(slot.centrepieceKind, entry.deckId);
      assert.equal(matched?.model, entry.model);
      for (const otherDeck of ALL_DECKS) {
        if (otherDeck === entry.deckId) continue;
        assert.equal(
          FountainTileBuilder.resolveLandmarkModelSlot(slot.centrepieceKind, otherDeck),
          null,
          `Cross-deck landmark leak: ${entry.model} resolved on ${otherDeck}`
        );
      }

      // Calling swapInto directly on an unshipped slot must keep procedural fallback & issue ZERO fetches
      const group = new THREE.Group();
      const fallbackChild = new THREE.Group();
      group.add(fallbackChild);
      PropModels.swapInto(group, entry.model, slot.fit);
      assert.equal(fallbackChild.visible, true, `Procedural fallback must stay visible for ${entry.model}`);
    }

    assert.equal(loadCalls, 0, 'Unshipped PRO-22 landmark slots must never trigger GLTFLoader.load / 404 fetches');
  } finally {
    loaderRef.load = origLoad;
  }

  console.log('PASS 4: 6 pre-wired non-Weald landmark slots, strict deck isolation & zero-404 fallback verified.');
}
