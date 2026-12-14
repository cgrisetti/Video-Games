import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import {
  type DeckThemeId,
  TILE_WORLD_SIZE,
  type TileData,
  type TileFeatureKind,
  type TileFeatureState,
  rotateExits,
} from '../../../../shared/protocol.js';
import { getDeckCards } from '../../../../shared/themedDecks.js';
import {
  ALL_TOPOLOGY_TEMPLATE_IDS,
  TILE_TOPOLOGY_TEMPLATES,
  TOPOLOGY_SEAM_SAFE_LIMIT,
  TOPOLOGY_WALL_MAX_HEIGHT,
  type TopologyTemplateId,
} from '../../../../shared/tileTopology.js';
import { setMatchDeckId } from '../../art/GroundSurfaces.js';
import {
  CLOSED_BORDER_RELIEF_LIMIT,
  EdgeBlendingSolver,
} from '../EdgeBlendingSolver.js';
import { FountainTileBuilder } from '../FountainTileBuilder.js';
import { TileFeatureView } from '../TileFeatureView.js';
import {
  TopologyWallMeshBuilder,
  isScreenSouthCutawayPosition,
} from '../TopologyWallMeshBuilder.js';
import { WorldProps } from '../WorldProps.js';

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const ALL_DECKS: readonly DeckThemeId[] = [
  'emerald_weald',
  'ironpeak_delve',
  'frostpeak_spire',
  'sunken_empire',
];

const WAVE_B_FEATURE_KINDS: readonly TileFeatureKind[] = [
  'choke_switch',
  'rhythmic_hazard',
  'terrain_gizmo',
  'scout_bell',
  'bargain_kiosk',
  'destructible_barricade',
  'directional_vane',
];

function makeTopologyTile(
  templateId: TopologyTemplateId,
  rotation = 0,
  overrides: Partial<TileData> = {}
): TileData {
  const tmpl = TILE_TOPOLOGY_TEMPLATES[templateId];
  const exits = rotateExits([...tmpl.defaultExits], rotation);
  return {
    id: `tile_${templateId}_r${rotation}`,
    cardId: 'emerald_weald_01',
    cardNumber: 1,
    gridX: 1,
    gridZ: 0,
    biome: 'whispering_forest',
    name: tmpl.label,
    tier: templateId === 'ace_sanctum' ? 'landmark' : 'frontier',
    midGameDynamic: 'none',
    midGameLabel: '',
    lateGameDynamic: templateId === 'ace_sanctum' ? 'boss_bane_obelisk' : 'none',
    lateGameLabel: '',
    strategicTag: '',
    lore: '',
    sightlines: '',
    mobDensity: 'Moderate',
    exits,
    edgeFeatures: {
      N: 'open_clearing',
      E: 'open_clearing',
      S: 'open_clearing',
      W: 'open_clearing',
    },
    rotation,
    obstacles: [
      {
        id: 'cp_0',
        x: -4.2,
        z: -4.2,
        radius: 2.0,
        kind: 'centrepiece',
        scale: 1,
      },
    ],
    chestId: 'chest_test',
    chestX: 0,
    chestZ: -11,
    chestOpened: false,
    chestActive: true,
    discoveredBy: 'tester',
    placedAt: 0,
    owner: 'neutral',
    bannerHp: 0,
    bannerMaxHp: 700,
    turretCooldown: 0,
    bannerX: 0,
    bannerZ: 0,
    collapseState: 'safe',
    topologyId: templateId,
    ...overrides,
  };
}

function makeFeatureState(
  kind: TileFeatureKind,
  overrides: Partial<TileFeatureState> = {}
): TileFeatureState {
  return {
    id: `feat_${kind}`,
    tileId: 'tile_test',
    kind,
    x: 64 + 4,
    z: 0 - 3,
    radius: 3.4,
    hp: 180,
    maxHp: 180,
    phase: 'ready',
    timer: 0,
    fxX: 64 + 6,
    fxZ: 0 - 1,
    angle: 0.4,
    obstacleId: null,
    variantTag: `tag_${kind}`,
    flags: 0,
    targetX: 64 - 5,
    targetZ: 0 + 12,
    cycleSec: 5.5,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. TopologyWallMeshBuilder: <= 2 static meshes, height <= 2.2u, Q3 deck isolation,
//    post-rotation screen-south cutaway, dynamic gates/barricades, & clean dispose
// ---------------------------------------------------------------------------
{
  const sharedPainted = WorldProps.getPaintedMaterial();
  const sharedGlow = WorldProps.getGlowMaterial();
  let sharedDisposed = 0;
  const onSharedDispose = () => {
    sharedDisposed++;
  };
  sharedPainted.addEventListener('dispose', onSharedDispose);
  sharedGlow.addEventListener('dispose', onSharedDispose);

  for (const templateId of ALL_TOPOLOGY_TEMPLATE_IDS) {
    for (let rot = 0; rot < 4; rot++) {
      const tile = makeTopologyTile(templateId, rot);
      const built = TopologyWallMeshBuilder.buildForTile(tile, 'emerald_weald');
      assert.ok(built, `Expected built topology walls for ${templateId} rot=${rot}`);
      assert.ok(
        built.staticMeshCount <= 2,
        `${templateId} rot=${rot} static walls must merge into <= 2 meshes (got ${built.staticMeshCount})`
      );

      // Verify strict height cap <= 2.2u across all static & dynamic interior walls
      const bounds = new THREE.Box3().setFromObject(built.root);
      assert.ok(
        bounds.max.y <= TOPOLOGY_WALL_MAX_HEIGHT + 0.01,
        `${templateId} rot=${rot} interior wall max.y=${bounds.max.y.toFixed(3)} exceeds ${TOPOLOGY_WALL_MAX_HEIGHT}u`
      );

      // Verify strict Q3 deck PBR material binding
      const pbrMesh = built.staticMeshes[0];
      assert.ok(pbrMesh, `${templateId} rot=${rot} should have batched static PBR wall mesh`);
      const pbrMat = pbrMesh.material as THREE.MeshStandardMaterial;
      assert.equal(pbrMat.isMeshStandardMaterial, true, 'Wall mesh must use MeshStandardMaterial PBR');
      assert.equal(pbrMat.userData.deckId, 'emerald_weald', 'Wall material must belong strictly to active deck');
      assert.ok(pbrMat.map && pbrMat.normalMap && pbrMat.roughnessMap, 'Wall PBR material must bind diffuse/normal/roughness maps');

      // Track owned geometries and verify 100% disposal
      const ownedGeos = new Set<THREE.BufferGeometry>();
      built.root.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh && m.geometry) ownedGeos.add(m.geometry);
      });
      let geoDisposed = 0;
      for (const g of ownedGeos) g.addEventListener('dispose', () => { geoDisposed++; });
      built.dispose();
      assert.equal(
        geoDisposed,
        ownedGeos.size,
        `${templateId} rot=${rot} TopologyWallMeshBuilder.dispose() must dispose all owned geometries`
      );
    }
  }

  // Screen-south cutaway sanity check: S and W exits (z - x > 0) are camera-facing front
  assert.equal(isScreenSouthCutawayPosition(0, 25.4), true, 'S exit is screen-south cutaway');
  assert.equal(isScreenSouthCutawayPosition(-25.4, 0), true, 'W exit is screen-south cutaway');
  assert.equal(isScreenSouthCutawayPosition(0, -25.4), false, 'N exit is screen-north');
  assert.equal(isScreenSouthCutawayPosition(25.4, 0), false, 'E exit is screen-north');

  // Strict Q3 deck isolation: distinct cached wall materials per deck
  const deckMats = new Set<THREE.Material>();
  for (const deckId of ALL_DECKS) {
    const built = TopologyWallMeshBuilder.buildForTile(makeTopologyTile('split_hedge', 0), deckId)!;
    const mat = built.staticMeshes[0].material as THREE.MeshStandardMaterial;
    assert.equal(mat.userData.deckId, deckId);
    deckMats.add(mat);
    built.dispose();
  }
  assert.equal(deckMats.size, ALL_DECKS.length, 'Each of the 4 decks must own an isolated PBR wall material');

  // Dynamic gates & destructible barricades sync cleanly with TileFeatureState
  {
    const chokeWalls = TopologyWallMeshBuilder.buildForTile(makeTopologyTile('hourglass_choke', 0), 'emerald_weald')!;
    assert.ok(chokeWalls.dynamicWalls.some((w) => w.linkedFeatureId === 'toll_boom'), 'hourglass_choke builds dynamic toll_boom');
    chokeWalls.sync([makeFeatureState('choke_switch', { linkedWallId: 'toll_boom', phase: 'active' })], 1.0);
    chokeWalls.sync([makeFeatureState('choke_switch', { linkedWallId: 'toll_boom', phase: 'ready' })], 2.0);
    chokeWalls.dispose();

    const vaultWalls = TopologyWallMeshBuilder.buildForTile(makeTopologyTile('horseshoe_vault', 0), 'emerald_weald')!;
    assert.ok(vaultWalls.dynamicWalls.some((w) => w.linkedFeatureId === 'vault_gate'), 'horseshoe_vault builds dynamic vault_gate');
    vaultWalls.sync([makeFeatureState('choke_switch', { linkedWallId: 'vault_gate', phase: 'active' })], 1.0);
    vaultWalls.dispose();

    const pitWalls = TopologyWallMeshBuilder.buildForTile(makeTopologyTile('switchback_pit', 0), 'emerald_weald')!;
    assert.ok(pitWalls.dynamicWalls.some((w) => w.linkedFeatureId === 'gauntlet_breach'), 'switchback_pit builds destructible gauntlet_breach');
    pitWalls.sync([makeFeatureState('destructible_barricade', { linkedWallId: 'gauntlet_breach', phase: 'ready', hp: 90, maxHp: 180 })], 1.0);
    pitWalls.sync([makeFeatureState('destructible_barricade', { linkedWallId: 'gauntlet_breach', phase: 'spent', hp: 0, maxHp: 180 })], 2.0);
    pitWalls.dispose();
  }

  sharedPainted.removeEventListener('dispose', onSharedDispose);
  sharedGlow.removeEventListener('dispose', onSharedDispose);
  assert.equal(sharedDisposed, 0, 'TopologyWallMeshBuilder must never dispose shared scene materials');

  console.log('PASS 1: TopologyWallMeshBuilder batching (<=2 meshes), height cap (<=2.2u), Q3 isolation & dynamic gates verified');
}

// ---------------------------------------------------------------------------
// 2. EdgeBlendingSolver: non-walkable N/E closed border relief strictly outside
//    |x|,|z| > 27.5 (with S/W & playable floor flat y=0), expanded chasm_pit
//    carving < -1.0u, & deck-native abyss shaders
// ---------------------------------------------------------------------------
{
  setMatchDeckId('emerald_weald');

  const CHASM_TEMPLATES = new Set<TopologyTemplateId>([
    'twin_causeway',
    'hourglass_choke',
    'promenade_cloister',
    'horseshoe_vault',
    'switchback_pit',
    'ace_sanctum',
  ]);

  let sawNorthEastRelief = 0;

  for (const templateId of ALL_TOPOLOGY_TEMPLATE_IDS) {
    for (let rot = 0; rot < 4; rot++) {
      const tile = makeTopologyTile(templateId, rot);
      const geo = new THREE.PlaneGeometry(TILE_WORLD_SIZE, TILE_WORLD_SIZE, 32, 32);
      geo.rotateX(-Math.PI / 2);
      EdgeBlendingSolver.applyBlendedTerrainColors(geo, tile, {}, 'emerald_weald');

      const closedN = !tile.exits.includes('N');
      const closedE = !tile.exits.includes('E');
      const pos = geo.attributes.position;
      let minY = Infinity;
      let maxPlayableY = -Infinity;
      let maxNorthEastReliefY = 0;

      for (let i = 0; i < pos.count; i++) {
        const lx = pos.getX(i);
        const ly = pos.getY(i);
        const lz = pos.getZ(i);
        if (ly < minY) minY = ly;

        const insidePlayable =
          Math.abs(lx) <= CLOSED_BORDER_RELIEF_LIMIT &&
          Math.abs(lz) <= CLOSED_BORDER_RELIEF_LIMIT;
        const onClosedNorthRim = closedN && lz < -CLOSED_BORDER_RELIEF_LIMIT;
        const onClosedEastRim = closedE && lx > CLOSED_BORDER_RELIEF_LIMIT;

        if (insidePlayable) {
          if (ly > maxPlayableY) maxPlayableY = ly;
          assert.ok(
            ly <= 0.0001,
            `${templateId} rot=${rot} playable floor vertex (${lx.toFixed(1)}, ${lz.toFixed(1)}) must remain flat y <= 0 (got ${ly})`
          );
        } else if (onClosedNorthRim || onClosedEastRim) {
          if (ly > maxNorthEastReliefY) maxNorthEastReliefY = ly;
          assert.ok(
            ly > 0 && ly <= 1.0001,
            `${templateId} rot=${rot} closed N/E outer rim (${lx.toFixed(1)}, ${lz.toFixed(1)}) must rise in (0, 1.0] (got ${ly})`
          );
        } else {
          // Open exits and screen-south (S/W) borders must remain strictly y = 0 for unobstructed camera sightlines
          assert.equal(
            ly,
            0,
            `${templateId} rot=${rot} open or screen-south S/W perimeter vertex (${lx.toFixed(1)}, ${lz.toFixed(1)}) must stay strictly y=0 (got ${ly})`
          );
        }

        // Chasm depressions never leak past TOPOLOGY_SEAM_SAFE_LIMIT
        if (Math.abs(lx) >= TOPOLOGY_SEAM_SAFE_LIMIT || Math.abs(lz) >= TOPOLOGY_SEAM_SAFE_LIMIT) {
          assert.ok(
            ly >= -0.0001,
            `${templateId} rot=${rot} seam vertex (${lx.toFixed(1)}, ${lz.toFixed(1)}) must not depress below 0 (got ${ly})`
          );
        }
      }

      assert.ok(
        maxPlayableY <= 0.0001,
        `${templateId} rot=${rot} playable combat floor must remain flat y <= 0 (got maxPlayableY=${maxPlayableY})`
      );

      if (closedN || closedE) {
        assert.ok(
          maxNorthEastReliefY >= 0.55,
          `${templateId} rot=${rot} closed N/E outer border must raise diorama cliff rim >= 0.55u (got ${maxNorthEastReliefY})`
        );
        sawNorthEastRelief++;
      }

      if (CHASM_TEMPLATES.has(templateId)) {
        assert.ok(
          minY < -1.0,
          `${templateId} rot=${rot} must carve chasm_pit vertices below -1.0u (got minY=${minY.toFixed(3)})`
        );
      }
      geo.dispose();
    }
  }

  assert.ok(sawNorthEastRelief >= 12, 'Verified closed N/E outer border relief across multiple rotated templates');

  // Verify deck-native sunken chasm abyss GLSL shaders across all 4 decks and clean disposal
  const expectedDeckModes: Record<DeckThemeId, { mode: number; visualKind: string }> = {
    emerald_weald: { mode: 0, visualKind: 'briar_mire' },
    ironpeak_delve: { mode: 1, visualKind: 'slag_trough' },
    frostpeak_spire: { mode: 2, visualKind: 'glacial_crevasse' },
    sunken_empire: { mode: 3, visualKind: 'tidal_basin' },
  };
  const chasmTile = makeTopologyTile('hourglass_choke', 0);
  const seenDeckModes = new Set<number>();
  const seenAccentHexes = new Set<string>();
  for (const deckId of ALL_DECKS) {
    const abyss = EdgeBlendingSolver.buildChasmAbyssPlane(chasmTile, deckId);
    assert.ok(abyss, `${deckId} hourglass_choke must build sunken chasm abyss plane`);
    assert.equal(abyss.mesh.position.y, -1.2, 'Sunken abyss plane sits at y = -1.2u');
    const mat = abyss.mesh.material as THREE.ShaderMaterial;
    assert.equal(mat.isShaderMaterial, true, 'Sunken abyss plane uses custom GLSL ShaderMaterial');
    assert.equal(mat.uniforms.uDeckMode.value, expectedDeckModes[deckId].mode, `${deckId} uses bespoke abyss shader mode`);
    assert.equal(mat.userData.deckId, deckId);
    assert.equal(mat.userData.chasmVisualKind, expectedDeckModes[deckId].visualKind);
    seenDeckModes.add(mat.uniforms.uDeckMode.value as number);
    seenAccentHexes.add((mat.uniforms.uAccentColor.value as THREE.Color).getHexString());

    let abyssGeoDisposed = 0;
    let abyssMatDisposed = 0;
    abyss.mesh.geometry.addEventListener('dispose', () => { abyssGeoDisposed++; });
    mat.addEventListener('dispose', () => { abyssMatDisposed++; });
    abyss.update(1.5);
    abyss.dispose();
    assert.equal(abyssGeoDisposed, 1, `${deckId} abyss plane geometry disposed`);
    assert.equal(abyssMatDisposed, 1, `${deckId} abyss plane ShaderMaterial disposed`);
  }
  assert.equal(seenDeckModes.size, 4, 'All 4 decks bind distinct abyss GLSL shader modes');
  assert.equal(seenAccentHexes.size, 4, 'All 4 decks bind distinct abyss accent palettes');

  // Non-chasm tile returns null for abyss plane
  assert.equal(
    EdgeBlendingSolver.buildChasmAbyssPlane(makeTopologyTile('split_hedge', 0), 'emerald_weald'),
    null,
    'Non-chasm tile should not create an unused abyss plane'
  );

  setMatchDeckId(null);
  console.log('PASS 2: EdgeBlendingSolver N/E closed border relief (>27.5), flat S/W & playable floor, 6/12 chasm carving, & 4-deck abyss shaders verified');
}

// ---------------------------------------------------------------------------
// 3. TileFeatureView: zero MeshBasicMaterial primitive stand-ins + all 7 Wave B
//    TileFeatureKinds mount, animate, and dispose cleanly
// ---------------------------------------------------------------------------
{
  // Static guard: verify TileFeatureView.ts contains zero MeshBasicMaterial stand-ins
  const tfvSource = readFileSync(resolve(THIS_DIR, '../TileFeatureView.ts'), 'utf8');
  assert.equal(
    /\bMeshBasicMaterial\b/.test(tfvSource),
    false,
    'TileFeatureView.ts must contain zero raw MeshBasicMaterial primitive stand-ins'
  );

  const sharedPainted = WorldProps.getPaintedMaterial();
  const sharedGlow = WorldProps.getGlowMaterial();
  let sharedDisposed = 0;
  const onSharedDispose = () => {
    sharedDisposed++;
  };
  sharedPainted.addEventListener('dispose', onSharedDispose);
  sharedGlow.addEventListener('dispose', onSharedDispose);

  const root = new THREE.Group();
  const view = new TileFeatureView(root, 64, 0, 'emerald_weald');

  // Mount & sync all 7 Wave B feature kinds + legacy active VFX features
  const allFeatures: TileFeatureState[] = [
    ...WAVE_B_FEATURE_KINDS.map((kind, i) =>
      makeFeatureState(kind, {
        id: `wb_${kind}`,
        x: 64 + (i - 3) * 4,
        z: (i % 2 === 0 ? -5 : 5),
        phase: 'ready',
        linkedWallId: kind === 'destructible_barricade' ? 'gauntlet_breach' : undefined,
      })
    ),
    makeFeatureState('glowcap_brush', { id: 'leg_brush', phase: 'ready' }),
    makeFeatureState('ice_sheet', { id: 'leg_ice', phase: 'ready' }),
    makeFeatureState('colonnade', { id: 'leg_col', phase: 'ready' }),
    makeFeatureState('tippable_brazier', { id: 'leg_brazier', phase: 'active', timer: 3.0 }),
    makeFeatureState('alchemy_vat', { id: 'leg_vat', phase: 'active', timer: 3.0 }),
    makeFeatureState('slag_crucible', { id: 'leg_slag', phase: 'active', timer: 3.0 }),
    makeFeatureState('steam_vent', { id: 'leg_steam', phase: 'active', timer: 2.0 }),
    makeFeatureState('signal_beacon', { id: 'leg_beacon', phase: 'active', timer: 4.0 }),
    makeFeatureState('tidal_sluice', { id: 'leg_tidal', phase: 'active', timer: 2.0 }),
  ];

  const emptyObs = new Map<string, THREE.Group>();
  view.sync(allFeatures, emptyObs, 0.5);

  // Transition all 7 Wave B features through active (including reversed vane flag) and spent
  const activeWaveB = allFeatures.map((f) =>
    WAVE_B_FEATURE_KINDS.includes(f.kind)
      ? {
          ...f,
          phase: 'active' as const,
          timer: 1.5,
          flags: f.kind === 'directional_vane' ? 1 : f.flags,
        }
      : f
  );
  view.sync(activeWaveB, emptyObs, 1.2);

  // Verify every non-shared VFX mesh uses ShaderMaterial (zero unshaded MeshBasicMaterial!)
  let shaderMatCount = 0;
  let bannedBasicCount = 0;
  const ownedShaderMats = new Set<THREE.ShaderMaterial>();
  const ownedGeos = new Set<THREE.BufferGeometry>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.Material;
    if (mat === sharedPainted || mat === sharedGlow) return;
    if ((mat as THREE.ShaderMaterial).isShaderMaterial) {
      shaderMatCount++;
      ownedShaderMats.add(mat as THREE.ShaderMaterial);
      if (mesh.geometry) ownedGeos.add(mesh.geometry);
    } else if ((mat as THREE.MeshBasicMaterial).isMeshBasicMaterial) {
      bannedBasicCount++;
    }
  });

  assert.equal(bannedBasicCount, 0, 'TileFeatureView must mount zero unshaded MeshBasicMaterial VFX meshes');
  assert.ok(
    shaderMatCount >= 16,
    `Expected >= 16 custom GLSL ShaderMaterial VFX meshes across Wave B + legacy spots (got ${shaderMatCount})`
  );

  // Transition Wave B features to spent
  const spentWaveB = allFeatures.map((f) =>
    WAVE_B_FEATURE_KINDS.includes(f.kind)
      ? { ...f, phase: 'spent' as const, timer: 5.0, hp: 0 }
      : f
  );
  view.sync(spentWaveB, emptyObs, 2.5);

  // Verify 100% disposal of owned ShaderMaterials & BufferGeometries
  let matsDisposed = 0;
  let geosDisposed = 0;
  for (const m of ownedShaderMats) m.addEventListener('dispose', () => { matsDisposed++; });
  for (const g of ownedGeos) g.addEventListener('dispose', () => { geosDisposed++; });

  view.dispose();
  assert.equal(matsDisposed, ownedShaderMats.size, 'TileFeatureView.dispose() must dispose all owned ShaderMaterials');
  assert.equal(geosDisposed, ownedGeos.size, 'TileFeatureView.dispose() must dispose all owned BufferGeometries');
  assert.equal(root.children.length, 0, 'TileFeatureView.dispose() must detach all feature objects from tileRoot');

  sharedPainted.removeEventListener('dispose', onSharedDispose);
  sharedGlow.removeEventListener('dispose', onSharedDispose);
  assert.equal(sharedDisposed, 0, 'TileFeatureView.dispose() must never dispose shared WorldProps materials');

  console.log('PASS 3: Zero MeshBasicMaterial stand-ins + all 7 Wave B Special Spots mount, animate & dispose cleanly');
}

// ---------------------------------------------------------------------------
// 3b. rhythmic_hazard wire-parity regression: strict flags & 2 telegraph gate +
//     active-lane (fxX, fxZ) sync for grateMesh & plumeMesh when chimney_damper flips
// ---------------------------------------------------------------------------
{
  const root = new THREE.Group();
  const tileWorldX = 64;
  const tileWorldZ = 0;
  const view = new TileFeatureView(root, tileWorldX, tileWorldZ, 'emerald_weald');
  const emptyObs = new Map<string, THREE.Group>();

  const baseVent = makeFeatureState('rhythmic_hazard', {
    id: 'wb_boiler_parity',
    x: tileWorldX + 4,
    z: tileWorldZ - 3,
    fxX: tileWorldX + 4,
    fxZ: tileWorldZ - 3,
    phase: 'ready',
    flags: 0,
    timer: 0.5,
  });

  // (a) idle with timer = 0.5 and flags = 0 must NOT activate telegraph
  view.sync([baseVent], emptyObs, 1.0);
  const grateMesh = root.getObjectByName('rhythmic_grate_wb_boiler_parity') as THREE.Mesh | undefined;
  const plumeMesh = root.getObjectByName('rhythmic_plume_wb_boiler_parity') as THREE.Mesh | undefined;
  assert.ok(grateMesh && plumeMesh, 'rhythmic_hazard must mount grateMesh and plumeMesh');
  const grateMat = grateMesh.material as THREE.ShaderMaterial;

  assert.equal(grateMat.uniforms.uTelegraph.value, 0, 'idle (flags=0, timer=0.5) must NOT telegraph');
  assert.equal(grateMat.uniforms.uErupt.value, 0, 'idle must not erupt');
  assert.equal(plumeMesh.visible, false, 'idle must keep plumeMesh hidden');
  assert.equal(grateMesh.position.x, 4, 'initial grateMesh local X matches unflipped vent');
  assert.equal(grateMesh.position.z, -3, 'initial grateMesh local Z matches unflipped vent');
  assert.equal(plumeMesh.position.x, 4, 'initial plumeMesh local X matches unflipped vent');
  assert.equal(plumeMesh.position.z, -3, 'initial plumeMesh local Z matches unflipped vent');

  // (b) warning with flags = 2 MUST activate telegraph
  view.sync([{ ...baseVent, phase: 'ready', flags: 2, timer: 0.6 }], emptyObs, 1.5);
  assert.ok(
    (grateMat.uniforms.uTelegraph.value as number) > 0,
    'warning (flags=2) must activate uTelegraph'
  );
  assert.equal(grateMat.uniforms.uErupt.value, 0, 'warning must not set uErupt');
  assert.equal(plumeMesh.visible, true, 'warning must show telegraphing plumeMesh');

  // (c) flipping chimney_damper (flags = 1) with shifted (fxX, fxZ) moves BOTH grate & plume to active lane
  const shiftedFxX = baseVent.x - 6.5;
  const shiftedFxZ = baseVent.z + 1.5;
  view.sync(
    [{ ...baseVent, phase: 'ready', flags: 1, timer: 0.5, fxX: shiftedFxX, fxZ: shiftedFxZ }],
    emptyObs,
    2.0
  );
  assert.equal(grateMat.uniforms.uTelegraph.value, 0, 'damper flip alone (flags=1) during idle must NOT telegraph');
  assert.equal(plumeMesh.visible, false, 'damper flip alone during idle must keep plumeMesh hidden');
  assert.equal(grateMesh.position.x, shiftedFxX - tileWorldX, 'grateMesh local X follows flipped fxX');
  assert.equal(grateMesh.position.z, shiftedFxZ - tileWorldZ, 'grateMesh local Z follows flipped fxZ');
  assert.equal(plumeMesh.position.x, shiftedFxX - tileWorldX, 'plumeMesh local X follows flipped fxX');
  assert.equal(plumeMesh.position.z, shiftedFxZ - tileWorldZ, 'plumeMesh local Z follows flipped fxZ');

  // Active eruption while flipped stays on active lane with uErupt = 1
  view.sync(
    [{ ...baseVent, phase: 'active', flags: 1, timer: 0.8, fxX: shiftedFxX, fxZ: shiftedFxZ }],
    emptyObs,
    2.5
  );
  assert.equal(grateMat.uniforms.uErupt.value, 1, 'erupting phase sets uErupt=1');
  assert.equal(plumeMesh.visible, true, 'erupting phase shows plumeMesh');
  assert.equal(grateMesh.position.x, shiftedFxX - tileWorldX, 'erupting grateMesh stays at flipped fxX');
  assert.equal(plumeMesh.position.x, shiftedFxX - tileWorldX, 'erupting plumeMesh stays at flipped fxX');

  view.dispose();
  assert.equal(root.children.length, 0, 'TileFeatureView.dispose() detaches rhythmic_hazard meshes cleanly');
  console.log('PASS 3b: rhythmic_hazard flags&2 telegraph gate & active-lane (fxX, fxZ) sync verified');
}

// ---------------------------------------------------------------------------
// 4. Distinct Emerald Weald Non-Ace Showcase Centrepieces & FountainTileBuilder integration
// ---------------------------------------------------------------------------
{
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
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({
        width: 256,
        height: 256,
        getContext: () => ctxProxy,
      }),
    };
  }

  try {
    setMatchDeckId('emerald_weald');
    const wealdCards = getDeckCards('emerald_weald');
    const expectedShowcaseIds: Record<string, string> = {
      emerald_weald_02: 'centrepiece_weald_boiler_chimney',
      emerald_weald_03: 'centrepiece_weald_apothecary_kiosk',
      emerald_weald_05: 'centrepiece_weald_weathervane_rotary',
      emerald_weald_06: 'centrepiece_weald_toll_crossing',
      emerald_weald_07: 'centrepiece_weald_cellar_vault',
    };

    for (const [cardId, expectedGroupName] of Object.entries(expectedShowcaseIds)) {
      const card = wealdCards.find((c) => c.id === cardId);
      assert.ok(card, `Expected card ${cardId} in emerald_weald deck`);
      const tile = makeTopologyTile((card.topologyId as TopologyTemplateId) ?? 'split_hedge', 0, {
        cardId: `${cardId}_a`,
        cardNumber: card.cardNumber,
        biome: card.biome,
        name: card.name,
        tier: card.tier,
        centrepieceKind: card.centrepieceKind,
        exits: [...card.baseExits],
      });
      const built = FountainTileBuilder.build(tile, {}, 'emerald_weald');
      assert.ok(
        built.root.getObjectByName(expectedGroupName),
        `${cardId} must mount distinct Weald showcase centrepiece "${expectedGroupName}"`
      );
      assert.ok(
        built.root.getObjectByName(`topology_walls_${tile.topologyId}`),
        `${cardId} must mount batched topology walls`
      );
      built.update(1.0, tile, false, undefined, [
        makeFeatureState('choke_switch', { id: `f_${cardId}`, phase: 'active' }),
      ]);
      // Verify forced-exit restitch rebuilds topology walls cleanly
      built.restitch({ ...tile, exits: ['N', 'E', 'S', 'W'] }, {});
      built.dispose();
    }

    setMatchDeckId(null);
    console.log('PASS 4: Distinct Emerald Weald showcase centrepieces & full FountainTileBuilder integration verified');
  } finally {
    if (!hadDocument) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDocument;
    }
  }
}

// ---------------------------------------------------------------------------
// 5. PRO-16 Bespoke Deck Border Silhouettes (WorldProps) & clean .dispose()
// ---------------------------------------------------------------------------
{
  const wealdOak = WorldProps.get('oak_a', 'emerald_weald');
  const wealdBoulder = WorldProps.get('boulder_a', 'emerald_weald');
  assert.ok(wealdOak.painted && wealdBoulder.painted);

  const expectedSilhouettes: Array<{
    deck: DeckThemeId;
    prop: 'oak_a' | 'pine_a' | 'boulder_a';
    tag: string;
  }> = [
    { deck: 'ironpeak_delve', prop: 'oak_a', tag: 'ironpeak_delve:basalt_furnace_stack' },
    { deck: 'ironpeak_delve', prop: 'boulder_a', tag: 'ironpeak_delve:ore_arch' },
    { deck: 'frostpeak_spire', prop: 'pine_a', tag: 'frostpeak_spire:ice_draped_pine' },
    { deck: 'frostpeak_spire', prop: 'boulder_a', tag: 'frostpeak_spire:glacier_wall' },
    { deck: 'sunken_empire', prop: 'oak_a', tag: 'sunken_empire:coral_aqueduct_arch' },
    { deck: 'sunken_empire', prop: 'boulder_a', tag: 'sunken_empire:barnacle_monolith' },
  ];

  const trackedGeos = new Set<THREE.BufferGeometry>();
  for (const { deck, prop, tag } of expectedSilhouettes) {
    const arch = WorldProps.get(prop, deck);
    assert.ok(arch.painted, `${deck}:${prop} must have painted bespoke silhouette geometry`);
    assert.equal(
      arch.painted.userData.deckSilhouette,
      tag,
      `${deck}:${prop} must build bespoke silhouette "${tag}" (not vertex-tinted Weald clone)`
    );
    const wealdBase = prop === 'boulder_a' ? wealdBoulder.painted! : wealdOak.painted!;
    assert.notEqual(
      arch.painted.attributes.position.count,
      wealdBase.attributes.position.count,
      `${deck}:${prop} bespoke geometry must differ structurally from Weald base prop`
    );
    assert.ok(
      arch.painted.boundingBox && Number.isFinite(arch.painted.boundingBox.max.y),
      `${deck}:${prop} bounding box must be finite (zero NaN vertices)`
    );
    trackedGeos.add(arch.painted);
    if (arch.glow) trackedGeos.add(arch.glow);
  }

  let disposedGeos = 0;
  for (const g of trackedGeos) g.addEventListener('dispose', () => { disposedGeos++; });
  const paintedMat = WorldProps.getPaintedMaterial();
  const glowMat = WorldProps.getGlowMaterial();
  let disposedMats = 0;
  paintedMat.addEventListener('dispose', () => { disposedMats++; });
  glowMat.addEventListener('dispose', () => { disposedMats++; });

  WorldProps.dispose();
  assert.equal(disposedGeos, trackedGeos.size, 'WorldProps.dispose() disposes all cached deck silhouette geometries');
  assert.equal(disposedMats, 2, 'WorldProps.dispose() disposes shared painted & glow materials');

  // Verify lazy re-init works cleanly after dispose()
  const rebuilt = WorldProps.get('oak_a', 'ironpeak_delve');
  assert.equal(rebuilt.painted?.userData.deckSilhouette, 'ironpeak_delve:basalt_furnace_stack');

  console.log('PASS 5: Bespoke Ironpeak/Frostpeak/Sunken border silhouettes & WorldProps.dispose() verified');
}

console.log('ALL WAVE B WORLD & VFX CHECKS PASSED');
