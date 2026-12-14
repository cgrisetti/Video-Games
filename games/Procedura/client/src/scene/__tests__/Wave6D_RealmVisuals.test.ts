import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  DECK_ENEMY_VARIANTS,
  REGULAR_ENEMY_TYPES,
  getEnemyDisplayName,
  getEnemyVariant,
} from '../../../../shared/decks/enemyVariants.js';
import type {
  DeckThemeId,
  EnemyState,
  MatchState,
  SpineGateState,
  TileData,
} from '../../../../shared/protocol.js';
import { TILE_WORLD_SIZE } from '../../../../shared/protocol.js';
import { setMatchDeckId } from '../../art/GroundSurfaces.js';
import { EnemyMesh } from '../../entities/DungeonEntities.js';
import { PhaseTransitionController } from '../DungeonScene.js';
import { FountainTileBuilder } from '../FountainTileBuilder.js';
import { WorldProps } from '../WorldProps.js';
import { createCrucibleDressing } from '../decks/crucibleDressing.js';

const ALL_DECKS: readonly DeckThemeId[] = [
  'emerald_weald',
  'ironpeak_delve',
  'frostpeak_spire',
  'sunken_empire',
];

function makeEnemy(overrides: Partial<EnemyState> = {}): EnemyState {
  return {
    id: 'en_test',
    kind: 'goblin',
    role: 'melee',
    name: 'Goblin',
    x: 0,
    z: 0,
    aimAngle: 0,
    hp: 100,
    maxHp: 100,
    scale: 1,
    state: 'idle',
    tier: 1,
    ...overrides,
  };
}

function makeSpineTile(biome: 'drawbridge' | 'fountain', gridX = 0, gridZ = 0): TileData {
  return {
    id: `tile_${biome}_${gridX}_${gridZ}`,
    cardId: biome === 'drawbridge' ? 'spine_drawbridge' : 'fountain_red',
    cardNumber: 0,
    name: biome === 'drawbridge' ? 'Crucible' : 'Sanctum Fountain',
    biome,
    spineRole: biome === 'drawbridge' ? 'drawbridge' : 'red_fountain',
    gridX,
    gridZ,
    exits: ['N', 'E', 'S', 'W'],
    rotation: 0,
    owner: 'neutral',
    bannerHp: 0,
    bannerMaxHp: 700,
    obstacles: [],
    spawnerCount: 0,
    chestId: null,
    chestX: 0,
    chestZ: 0,
    chestActive: false,
    chestOpened: false,
    chestLocked: false,
    chestChannelProgress: 0,
    collapseState: 'safe',
    turretYaw: 0,
    turretTargetId: null,
    turretShotSeq: 0,
    tier: 'spine',
  } as unknown as TileData;
}

function makeMatchState(
  phase: MatchState['phase'],
  overrides: Partial<MatchState> = {},
  spineOverrides: Partial<SpineGateState> = {}
): MatchState {
  return {
    phase,
    elapsedSec: 120,
    tileCap: 17,
    fastMatch: false,
    winnerTeam: null,
    winReason: null,
    activeBossId: 'grommak',
    teams: {
      crimson: { id: 'crimson', name: 'Crimson', color: '#D93829', score: 0, tilesOwned: 1, kills: 0, goldEarned: 0 },
      cobalt: { id: 'cobalt', name: 'Cobalt', color: '#2B7CE9', score: 0, tilesOwned: 1, kills: 0, goldEarned: 0 },
    },
    spineGates: {
      drawbridgeLowered: phase !== 'ACT1_LAND_GRAB',
      drawbridgeDropProgress: phase === 'ACT1_LAND_GRAB' ? 0 : 1,
      bossTransitionUnlocked: phase === 'ACT3_EXTRACTION',
      zeppelinUnlocked: false,
      btBossDamageByTeam: { crimson: 0, cobalt: 0 },
      btBossAdvantageTeam: null,
      ...spineOverrides,
    },
    activeObjective: null,
    nextObjectiveSec: 60,
    nextPatrolSec: 60,
    miniboss: {
      spawned: false,
      defeated: false,
      bossId: null,
      worldBossId: 'grommak',
      name: '',
      title: '',
      hp: 0,
      maxHp: 0,
      x: 0,
      z: 0,
    },
    boardingPass: { carrierId: null, pos: null },
    zeppelin: { active: false, channelingHeroId: null, channelingTeam: null, progress: 0, duration: 5 },
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. All 4 decks enemy variant coverage & EnemyMesh integration
// ---------------------------------------------------------------------------
{
  for (const deckId of ALL_DECKS) {
    const table = DECK_ENEMY_VARIANTS[deckId];
    assert.ok(table, `Missing variant table for ${deckId}`);
    const seenNames = new Set<string>();
    for (const kind of REGULAR_ENEMY_TYPES) {
      const spec = getEnemyVariant(deckId, kind);
      assert.ok(spec, `Expected variant for (${deckId}, ${kind})`);
      assert.equal(spec.deckId, deckId);
      assert.equal(spec.enemyType, kind);
      assert.ok(spec.displayName.length > 0);
      assert.ok(spec.accentTag.length > 0);
      assert.ok(spec.tintStrength > 0 && spec.tintStrength <= 0.6);
      assert.ok(spec.emissiveIntensity >= 0 && spec.emissiveIntensity <= 0.5);
      assert.ok(!seenNames.has(spec.displayName), `Duplicate name in ${deckId}: ${spec.displayName}`);
      seenNames.add(spec.displayName);
      assert.equal(getEnemyDisplayName(deckId, kind, 'Fallback'), spec.displayName);
    }
  }

  // Spot-check canonical deck-flavored names
  assert.equal(getEnemyDisplayName('ironpeak_delve', 'goblin'), 'Magma-Imp');
  assert.equal(getEnemyDisplayName('ironpeak_delve', 'goblin_archer'), 'Cinder-Archer');
  assert.equal(getEnemyDisplayName('ironpeak_delve', 'skeleton'), 'Slag-Skeleton');
  assert.equal(getEnemyDisplayName('ironpeak_delve', 'cultist'), 'Forge-Cultist');
  assert.equal(getEnemyDisplayName('ironpeak_delve', 'orc'), 'Forgesmith-Orc');

  assert.equal(getEnemyDisplayName('frostpeak_spire', 'goblin'), 'Frost-Goblin');
  assert.equal(getEnemyDisplayName('frostpeak_spire', 'goblin_archer'), 'Rime-Archer');
  assert.equal(getEnemyDisplayName('frostpeak_spire', 'skeleton'), 'Ice-Draugr');
  assert.equal(getEnemyDisplayName('frostpeak_spire', 'cultist'), 'Glacial-Cultist');
  assert.equal(getEnemyDisplayName('frostpeak_spire', 'orc'), 'Frost-Stalker-Orc');

  assert.equal(getEnemyDisplayName('sunken_empire', 'goblin'), 'Barnacle-Imp');
  assert.equal(getEnemyDisplayName('sunken_empire', 'goblin_archer'), 'Harpoon-Goblin');
  assert.equal(getEnemyDisplayName('sunken_empire', 'skeleton'), 'Drowned-Marine');
  assert.equal(getEnemyDisplayName('sunken_empire', 'cultist'), 'Coral-Cultist');
  assert.equal(getEnemyDisplayName('sunken_empire', 'orc'), 'Brine-Brute');

  // Bosses preserve their own identity
  assert.equal(getEnemyVariant('ironpeak_delve', 'miniboss_ogre'), null);
  assert.equal(getEnemyVariant('sunken_empire', 'world_boss'), null);
  assert.equal(getEnemyDisplayName('sunken_empire', 'world_boss', 'Brinemantle'), 'Brinemantle');

  // EnemyMesh applies realm displayName & subtle PBR tinting across decks + disposes cleanly
  setMatchDeckId('ironpeak_delve');
  const magmaImp = new EnemyMesh(makeEnemy({ kind: 'goblin', name: 'Goblin' }));
  assert.equal(magmaImp.displayName, 'Magma-Imp');
  assert.equal(magmaImp.root.userData.displayName, 'Magma-Imp');
  assert.equal(magmaImp.root.userData.accentTag, 'magma');
  assert.equal(magmaImp.deckId, 'ironpeak_delve');

  // Verify material received subtle emissive accent without neon blowout
  let tintedStandardCount = 0;
  magmaImp.root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && (mesh.material as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
      const m = mesh.material as THREE.MeshStandardMaterial;
      if (m.emissiveIntensity > 0 && m.emissiveIntensity <= 0.5) tintedStandardCount++;
    }
  });
  assert.ok(tintedStandardCount > 0, 'Expected regular enemy materials to receive subtle PBR emissive accent');
  magmaImp.sync(makeEnemy({ kind: 'goblin', hp: 50 }), 0.016);
  magmaImp.dispose();

  // Tier III crown root-children invariant still holds
  const emT2 = new EnemyMesh(makeEnemy({ id: 't2', kind: 'orc', tier: 2, elite: true }), 'frostpeak_spire');
  const emT3 = new EnemyMesh(makeEnemy({ id: 't3', kind: 'orc', tier: 3, elite: true }), 'frostpeak_spire');
  assert.equal(emT2.displayName, 'Frost-Stalker-Orc');
  assert.equal(emT3.root.children.length, emT2.root.children.length + 1);
  emT2.dispose();
  emT3.dispose();
  setMatchDeckId(null);

  console.log('PASS 1: 4-deck enemy variants & EnemyMesh integration verified');
}

// ---------------------------------------------------------------------------
// 2. Crucible & Fountain dressing creation, painterly PBR check, & .dispose()
// ---------------------------------------------------------------------------
{
  const sharedPainted = WorldProps.getPaintedMaterial();
  const sharedGlow = WorldProps.getGlowMaterial();
  let sharedPaintedDisposed = 0;
  let sharedGlowDisposed = 0;
  sharedPainted.addEventListener('dispose', () => { sharedPaintedDisposed++; });
  sharedGlow.addEventListener('dispose', () => { sharedGlowDisposed++; });

  const hadDocument = 'document' in globalThis;
  const prevDocument = (globalThis as { document?: unknown }).document;
  if (!hadDocument) {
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
        createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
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
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({
        width: 256,
        height: 256,
        getContext: () => ctxProxy,
      }),
    };
  }

  try {
    for (const deckId of ALL_DECKS) {
      setMatchDeckId(deckId);
      for (const tileKind of ['drawbridge', 'fountain'] as const) {
        // Resolves automatically from getMatchDeckId() when deckId param is omitted
        const dressing = createCrucibleDressing(tileKind);
        assert.equal(dressing.deckId, deckId);
        assert.equal(dressing.tileKind, tileKind);
        assert.ok(dressing.group.children.length > 0, `${deckId}/${tileKind} dressing has meshes`);

        const trackedGeos = new Set<THREE.BufferGeometry>();
        const trackedMats = new Set<THREE.Material>();
        dressing.group.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          assert.ok(mesh.geometry, 'Dressing mesh must have geometry');
          trackedGeos.add(mesh.geometry);
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            // Painterly PBR rule: NO cel outlines / BackSide outline shells / ToonMaterial
            assert.notEqual(m.type, 'MeshToonMaterial', 'No cel-shaded toon materials allowed');
            assert.notEqual(m.side, THREE.BackSide, 'No BackSide cel-outline shells allowed');
            if (m !== sharedPainted && m !== sharedGlow) trackedMats.add(m);
          }
        });

        let disposedGeoCount = 0;
        let disposedMatCount = 0;
        for (const g of trackedGeos) g.addEventListener('dispose', () => { disposedGeoCount++; });
        for (const m of trackedMats) m.addEventListener('dispose', () => { disposedMatCount++; });

        dressing.update(0.5);
        dressing.update(1.75);
        dressing.dispose();

        assert.equal(disposedGeoCount, trackedGeos.size, `${deckId}/${tileKind} disposed all owned geometries`);
        assert.equal(disposedMatCount, trackedMats.size, `${deckId}/${tileKind} disposed all owned materials`);

        // Full FountainTileBuilder integration test (zero collision/obstacle mutation + clean dispose)
        const tile = makeSpineTile(tileKind, tileKind === 'drawbridge' ? 0 : -2, 0);
        assert.equal(tile.obstacles.length, 0);
        const built = FountainTileBuilder.build(tile, {});
        assert.equal(tile.obstacles.length, 0, 'Crucible dressing must not mutate tile collision obstacles');
        const dressingChild = built.root.getObjectByName(`crucible_dressing_${tileKind}_${deckId}`);
        assert.ok(dressingChild, `FountainTileBuilder mounted crucible_dressing_${tileKind}_${deckId}`);
        built.update(1.0, tile, false, {
          drawbridgeLowered: true,
          drawbridgeDropProgress: 1,
          bossTransitionUnlocked: false,
          zeppelinUnlocked: false,
          btBossDamageByTeam: { crimson: 0, cobalt: 0 },
          btBossAdvantageTeam: null,
        });
        built.dispose();
      }
    }
  } finally {
    if (!hadDocument) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDocument;
    }
  }

  assert.equal(sharedPaintedDisposed, 0, 'Shared WorldProps painted material must never be disposed');
  assert.equal(sharedGlowDisposed, 0, 'Shared WorldProps glow material must never be disposed');
  setMatchDeckId(null);

  console.log('PASS 2: Crucible & Fountain dressing creation, painterly PBR & .dispose() verified');
}

// ---------------------------------------------------------------------------
// 3. Phase Transition Drama hooks (Act 1->2 Drawbridge drop & Act 2->3 Collapse ignition)
// ---------------------------------------------------------------------------
{
  const pt = new PhaseTransitionController(false);
  const safeTiles = [makeSpineTile('drawbridge', 0, 0)];

  // Initial Act 1 snapshot establishes baseline with no cue
  const s0 = pt.sync(makeMatchState('ACT1_LAND_GRAB'), safeTiles, 0.016);
  assert.equal(s0.actPhase, 'ACT1_LAND_GRAB');
  assert.equal(s0.activeCue, null);
  assert.equal(s0.cameraTrauma, 0);
  assert.equal(s0.keyIntensityMult, 1);
  assert.equal(s0.drawbridgeCueCount, 0);
  assert.equal(s0.collapseCueCount, 0);

  // Act 1 -> Act 2 Drawbridge drop fires once with subtle lighting shift + brief trauma/pulse
  const sAct2 = pt.sync(makeMatchState('ACT2_TURF_WAR'), safeTiles, 0.12);
  assert.equal(sAct2.actPhase, 'ACT2_TURF_WAR');
  assert.equal(sAct2.activeCue, 'drawbridge_drop');
  assert.equal(sAct2.drawbridgeCueCount, 1);
  assert.ok(sAct2.keyIntensityMult > 1.04, 'Act 1->2 triggers subtle key light lift');
  assert.ok(sAct2.rimIntensityAdd > 0.08, 'Act 1->2 triggers subtle rim pulse');
  assert.ok(sAct2.cameraTrauma > 0, 'Act 1->2 emits brief camera trauma');
  assert.ok(sAct2.fovPulseDeg > 0, 'Act 1->2 emits subtle FOV pulse');

  // Subsequent Act 2 ticks decay trauma/pulse back to 0 without re-triggering
  const sAct2Decayed = pt.sync(makeMatchState('ACT2_TURF_WAR'), safeTiles, 2.0);
  assert.equal(sAct2Decayed.drawbridgeCueCount, 1);
  assert.equal(sAct2Decayed.activeCue, null);
  assert.equal(sAct2Decayed.cameraTrauma, 0);
  assert.equal(sAct2Decayed.fovPulseDeg, 0);

  // Act 2 -> Act 3 Collapse ignition fires once with dramatic lighting shift + trauma/pulse
  const sAct3 = pt.sync(makeMatchState('ACT3_EXTRACTION'), safeTiles, 0.14);
  assert.equal(sAct3.actPhase, 'ACT3_EXTRACTION');
  assert.equal(sAct3.activeCue, 'collapse_ignition');
  assert.equal(sAct3.collapseCueCount, 1);
  assert.ok(sAct3.rimTintHex !== null && sAct3.rimTintMix > 0.2, 'Act 2->3 shifts rim tint');
  assert.ok(sAct3.fogDensityMult > 1.08, 'Act 2->3 subtly tightens fog density');
  assert.ok(sAct3.cameraTrauma > 0, 'Act 2->3 emits brief camera trauma');
  assert.ok(sAct3.fovPulseDeg > 0, 'Act 2->3 emits subtle FOV pulse');

  // Motion-safe mode suppresses camera trauma & FOV pulse while keeping subtle lighting shifts
  const ptReduced = new PhaseTransitionController(true);
  ptReduced.sync(makeMatchState('ACT1_LAND_GRAB'), safeTiles, 0.016);
  const rAct2 = ptReduced.sync(makeMatchState('ACT2_TURF_WAR'), safeTiles, 0.12);
  assert.equal(rAct2.reducedMotion, true);
  assert.equal(rAct2.activeCue, 'drawbridge_drop');
  assert.equal(rAct2.cameraTrauma, 0, 'Motion-safe suppresses camera trauma');
  assert.equal(rAct2.fovPulseDeg, 0, 'Motion-safe suppresses FOV pulse');
  assert.ok(rAct2.keyIntensityMult > 1.04, 'Motion-safe keeps subtle lighting shift');

  // Joining mid-match directly in Act 2 does not spuriously fire transition trauma
  const ptMidJoin = new PhaseTransitionController(false);
  const midSnap = ptMidJoin.sync(makeMatchState('ACT2_TURF_WAR'), safeTiles, 0.016);
  assert.equal(midSnap.drawbridgeCueCount, 0);
  assert.equal(midSnap.cameraTrauma, 0);

  void TILE_WORLD_SIZE;
  console.log('PASS 3: Phase transition drama hooks & motion-safe behavior verified');
}

console.log('ALL WAVE 6D REALM VISUALS TESTS PASSED');
