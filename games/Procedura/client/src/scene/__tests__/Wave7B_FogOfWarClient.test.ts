import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import {
  FOW_GRID_SIZE,
  FOW_TOTAL_CELLS,
  FOW_WORLD_HALF,
  FOW_WORLD_SPAN,
  createFowGrid,
  encodeFowMask,
  fowCellIndex,
  worldToFowCell,
} from '../../../../shared/fow.js';
import type { TileData, WorldSnapshot } from '../../../../shared/protocol.js';
import {
  GroundSurfaces,
  SHARED_FOW_UNIFORMS,
  STRUCTURAL_PALETTE,
  deckPaletteForCard,
} from '../../art/GroundSurfaces.js';
import { MinimapWidget } from '../../ui/MinimapWidget.js';
import {
  shouldPlayEnemyDeath,
  shouldPlaySpawnerCrumble,
} from '../DungeonScene.js';
import { MistFogSystem } from '../MistFogSystem.js';
import { TileAssetPool } from '../TileAssetPool.js';
import { WorldProps } from '../WorldProps.js';

function makeTile(gridX: number, gridZ: number, corrupted = false): TileData {
  return {
    id: `tile_${gridX}_${gridZ}`,
    cardId: 'fountain_red',
    cardNumber: 0,
    gridX,
    gridZ,
    biome: 'whispering_forest',
    name: 'Test Tile',
    tier: 'frontier',
    midGameDynamic: 'none',
    midGameLabel: '',
    lateGameDynamic: 'none',
    lateGameLabel: '',
    strategicTag: '',
    lore: '',
    sightlines: '',
    mobDensity: 'Low',
    exits: ['N', 'E', 'S', 'W'],
    edgeFeatures: {
      N: 'open_clearing',
      E: 'open_clearing',
      S: 'open_clearing',
      W: 'open_clearing',
    },
    rotation: 0,
    obstacles: [],
    chestId: null,
    chestX: 0,
    chestZ: 0,
    chestOpened: false,
    corrupted,
    discoveredBy: null,
    placedAt: 0,
    owner: 'crimson',
    bannerHp: 700,
    bannerMaxHp: 700,
    turretCooldown: 0,
    bannerX: 0,
    bannerZ: 0,
    collapseState: 'safe',
  };
}

// Install minimal headless DOM canvas shim when running in Node
function withCanvasShim(fn: () => void): void {
  const hadDocument = 'document' in globalThis;
  const prevDocument = (globalThis as { document?: unknown }).document;
  if (!hadDocument) {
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
      drawImage() {},
      putImageData() {},
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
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
    };
    (globalThis as { document?: unknown }).document = {
      getElementById: () => null,
      createElement: (tag: string) =>
        tag === 'canvas' ? { width: 256, height: 256, getContext: () => stubCtx } : {},
    };
  }
  try {
    fn();
  } finally {
    if (!hadDocument) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDocument;
    }
  }
}

// ---------------------------------------------------------------------------
// 1. MistFogSystem: 112x112 R/G/B packing, applyFowMask RLE roundtrip, zero GC
// ---------------------------------------------------------------------------
{
  const mist = new MistFogSystem();
  const uniforms = mist.getFowShaderUniforms();
  assert.equal(uniforms.uFowWorldHalf.value, FOW_WORLD_HALF);
  assert.equal(uniforms.uFowWorldSpan.value, FOW_WORLD_SPAN);
  assert.equal(uniforms.uFowWorldHalf.value, 224);
  assert.equal(uniforms.uFowWorldSpan.value, 448);

  const maskTex = uniforms.uFowTex.value as THREE.DataTexture;
  assert.equal(maskTex.image.width, FOW_GRID_SIZE);
  assert.equal(maskTex.image.height, FOW_GRID_SIZE);
  assert.equal(maskTex.format, THREE.RGBAFormat);
  assert.equal(maskTex.magFilter, THREE.LinearFilter);
  assert.equal(maskTex.minFilter, THREE.LinearFilter);

  const bytesRef = maskTex.image.data as Uint8Array;
  assert.equal(bytesRef.length, FOW_TOTAL_CELLS * 4);
  assert.equal(SHARED_FOW_UNIFORMS.uFowTex.value, maskTex, 'MistFogSystem registers maskTex globally');

  // Construct 3-state grid:
  // (-180, -180) = 0 (unexplored)
  // (0, 0)       = 1 (explored shroud, on corrupted tile -> B channel = 255)
  // (64, 64)     = 2 (active vision)
  const grid = createFowGrid(0);
  const cExplored = worldToFowCell(0, 0);
  const cVisible = worldToFowCell(64, 64);
  const cUnexplored = worldToFowCell(-180, -180);
  grid[fowCellIndex(cExplored.cx, cExplored.cz)] = 1;
  grid[fowCellIndex(cVisible.cx, cVisible.cz)] = 2;

  const rleMask = encodeFowMask(grid);
  mist.applyFowMask(rleMask, 1, true);

  assert.equal(mist.isWorldPointExplored(-180, -180), false);
  assert.equal(mist.isWorldPointVisible(-180, -180), false);
  assert.equal(mist.isWorldPointExplored(0, 0), true);
  assert.equal(mist.isWorldPointVisible(0, 0), false);
  assert.equal(mist.isWorldPointExplored(64, 64), true);
  assert.equal(mist.isWorldPointVisible(64, 64), true);

  const tiles = [makeTile(0, 0, true), makeTile(1, 1, false)];
  const cam = new THREE.PerspectiveCamera();
  mist.syncTiles(tiles, true);
  mist.update(1.0, 0.016, cam);

  // Verify R=explored, G=vision, B=corrupt packing
  const idxU = fowCellIndex(cUnexplored.cx, cUnexplored.cz) * 4;
  assert.equal(bytesRef[idxU], 0, 'Unexplored R=0');
  assert.equal(bytesRef[idxU + 1], 0, 'Unexplored G=0');
  assert.equal(bytesRef[idxU + 2], 0, 'Unexplored B=0');
  assert.equal(bytesRef[idxU + 3], 255, 'Alpha=255');

  const idxE = fowCellIndex(cExplored.cx, cExplored.cz) * 4;
  assert.equal(bytesRef[idxE], 255, 'Explored shroud R=255');
  assert.equal(bytesRef[idxE + 1], 0, 'Explored shroud G=0');
  assert.equal(bytesRef[idxE + 2], 255, 'Corrupted tile B=255 (moved out of G)');

  const idxV = fowCellIndex(cVisible.cx, cVisible.cz) * 4;
  assert.equal(bytesRef[idxV], 255, 'Active vision R=255');
  assert.equal(bytesRef[idxV + 1], 255, 'Active vision G=255');
  assert.equal(bytesRef[idxV + 2], 0, 'Uncorrupted tile B=0');

  // Verify buffer identity is preserved across updates (zero per-frame allocations)
  for (let frame = 0; frame < 5; frame++) {
    mist.applyFowMask(rleMask, 1);
    mist.update(1.0 + frame * 0.016, 0.016, cam);
  }
  assert.equal(
    mist.getFowShaderUniforms().uFowTex.value.image.data,
    bytesRef,
    'texBytes buffer reused with zero per-frame reallocation'
  );

  // Fallback gracefully to tile-based reveal when fowMask is absent
  mist.applyFowMask(undefined);
  mist.syncTiles([makeTile(0, 0, false)], true);
  assert.equal(mist.isWorldPointExplored(0, 0), true, 'Tile fallback marks placed tile explored');
  assert.equal(mist.isWorldPointVisible(0, 0), true, 'Tile fallback marks placed tile visible');
  assert.equal(mist.isWorldPointExplored(-180, -180), false, 'Tile fallback keeps unplaced void unexplored');

  // Disposing restores the global 1x1 full-vision fallback texture
  mist.dispose();
  assert.notEqual(
    SHARED_FOW_UNIFORMS.uFowTex.value,
    maskTex,
    'Disposing MistFogSystem detaches disposed texture from global uniforms'
  );

  console.log('PASS 1: MistFogSystem 112x112 R/G/B packing, RLE roundtrip & zero-GC verified');
}

// ---------------------------------------------------------------------------
// 2. Shader uniform attachment on GroundSurfaces, WorldProps & TileAssetPool
// ---------------------------------------------------------------------------
withCanvasShim(() => {
  const groundMat = GroundSurfaces.getMaterial('emerald_weald');
  const groundShader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  groundMat.onBeforeCompile(groundShader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  assert.ok(groundShader.uniforms.uFowTex, 'GroundSurfaces attaches uFowTex uniform');
  assert.equal(groundShader.uniforms.uFowWorldHalf.value, 224);
  assert.equal(groundShader.uniforms.uFowWorldSpan.value, 448);
  assert.ok(groundShader.vertexShader.includes('vFowWorldXZ'), 'GroundSurfaces emits vFowWorldXZ');
  assert.ok(groundShader.fragmentShader.includes('texture2D(uFowTex, fowUv)'), 'GroundSurfaces samples uFowTex');
  assert.ok(groundShader.fragmentShader.includes('vec3(0.02, 0.02, 0.04)'), 'GroundSurfaces has unexplored abyss color');

  // STRUCTURAL_PALETTE remains clean [1, 1, 1]
  const structuralColor = new THREE.Color();
  deckPaletteForCard('fountain_red', structuralColor);
  assert.deepEqual(structuralColor.toArray(), [...STRUCTURAL_PALETTE]);

  const propsMat = WorldProps.getPaintedMaterial();
  const propsShader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  propsMat.onBeforeCompile(propsShader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  assert.ok(propsShader.uniforms.uFowTex, 'WorldProps.getPaintedMaterial attaches uFowTex');
  assert.ok(propsShader.vertexShader.includes('USE_INSTANCING'), 'WorldProps supports InstancedMesh world XZ');
  assert.ok(propsShader.fragmentShader.includes('uFowWorldSpan'), 'WorldProps samples 3-state FoW');

  TileAssetPool.ensureInit();
  for (const mat of [
    TileAssetPool.matWall,
    TileAssetPool.matBronze,
    TileAssetPool.matRockSlate,
    TileAssetPool.matCavernCrystal,
    TileAssetPool.matWater,
  ]) {
    const s = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    mat.onBeforeCompile(s as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    assert.ok(s.uniforms.uFowTex, 'TileAssetPool shared material attaches uFowTex');
    assert.ok(s.fragmentShader.includes('vFowWorldXZ'), 'TileAssetPool shared material samples vFowWorldXZ');
  }

  console.log('PASS 2: GroundSurfaces, WorldProps & TileAssetPool FoW shader injection verified');
});

// ---------------------------------------------------------------------------
// 3. DungeonScene FoW-exit vs death/crumble lifecycle helpers & dispose hygiene
// ---------------------------------------------------------------------------
{
  // Enemy death vs FoW exit
  assert.equal(
    shouldPlayEnemyDeath({
      id: 'e1',
      fowActive: false,
      lastX: 0,
      lastZ: 0,
      lastHp: 50,
      isVisible: () => false,
    }),
    true,
    'Pre-Stage3 backward compatibility: enemy removal plays death when fowActive=false'
  );
  assert.equal(
    shouldPlayEnemyDeath({
      id: 'e1',
      fowActive: true,
      deadEnemyIds: ['e1'],
      lastX: 100,
      lastZ: 100,
      lastHp: 25,
      isVisible: () => false,
    }),
    true,
    'deadEnemyIds triggers death animation even at FoW edge'
  );
  assert.equal(
    shouldPlayEnemyDeath({
      id: 'e2',
      fowActive: true,
      deadEnemyIds: ['e1'],
      lastX: 0,
      lastZ: 0,
      lastHp: 0,
      isVisible: () => true,
    }),
    true,
    'Enemy at hp <= 0 in active vision plays death animation'
  );
  assert.equal(
    shouldPlayEnemyDeath({
      id: 'e3',
      fowActive: true,
      deadEnemyIds: ['e1'],
      lastX: 40,
      lastZ: 40,
      lastHp: 80,
      isVisible: () => false,
    }),
    false,
    'Alive enemy exiting into FoW uses rapid fade-out, NOT beginDeath()'
  );

  // Spawner crumble vs FoW exit
  assert.equal(
    shouldPlaySpawnerCrumble({ fowActive: false, x: 0, z: 0, isVisible: () => false }),
    true
  );
  assert.equal(
    shouldPlaySpawnerCrumble({ fowActive: true, x: 10, z: 10, isVisible: () => true }),
    true,
    'Destroyed spawner in active vision crumbles'
  );
  assert.equal(
    shouldPlaySpawnerCrumble({ fowActive: true, x: 100, z: 100, isVisible: () => false }),
    false,
    'Spawner leaving active vision via FoW skips crumble animation'
  );

  // Verify DungeonScene.ts disposes spawnerMeshes, fadingOutEnemies, and fadingOutHeroes
  const sceneSrc = readFileSync(
    resolve(process.cwd(), 'client', 'src', 'scene', 'DungeonScene.ts'),
    'utf8'
  );
  assert.ok(sceneSrc.includes('this.spawnerMeshes.clear()'), 'DungeonScene.dispose cleans spawnerMeshes');
  assert.ok(sceneSrc.includes('this.fadingOutEnemies.length = 0'), 'DungeonScene.dispose cleans fadingOutEnemies');
  assert.ok(sceneSrc.includes('this.fadingOutHeroes.clear()'), 'DungeonScene.dispose cleans fadingOutHeroes');

  console.log('PASS 3: DungeonScene FoW-exit vs death/crumble lifecycle & dispose verified');
}

// ---------------------------------------------------------------------------
// 4. MinimapWidget: 112x112 -45° FoW mask + callout draw order above shroud
// ---------------------------------------------------------------------------
{
  const hadDocument = 'document' in globalThis;
  const prevDocument = (globalThis as { document?: unknown }).document;
  const drawEvents: string[] = [];
  let capturedImageData: { width: number; height: number; data: Uint8ClampedArray } | null = null;
  let fowRotated45 = false;

  const mainCanvas = {
    width: 168,
    height: 168,
    getContext: () => {
      let currentRot = 0;
      const rotStack: number[] = [];
      return {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: 'center',
        textBaseline: 'middle',
        save() {
          rotStack.push(currentRot);
        },
        restore() {
          currentRot = rotStack.pop() ?? 0;
        },
        scale() {},
        translate() {},
        rotate(rad: number) {
          currentRot += rad;
        },
        setLineDash() {},
        lineDashOffset: 0,
        createRadialGradient: () => ({ addColorStop() {} }),
        fillRect() {},
        strokeRect() {},
        fillText() {},
        strokeText() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        arc() {},
        fill() {},
        stroke() {
          drawEvents.push(`stroke:${this.strokeStyle}`);
        },
        drawImage(img: unknown) {
          if (img === offscreenCanvas) {
            fowRotated45 = Math.abs(currentRot + Math.PI / 4) < 1e-6;
            drawEvents.push('drawFowShroud');
          }
        },
      };
    },
  };

  const offscreenCanvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      createImageData: (w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      }),
      putImageData: (img: { width: number; height: number; data: Uint8ClampedArray }) => {
        capturedImageData = img;
      },
    }),
  };

  (globalThis as { document?: unknown }).document = {
    getElementById: (id: string) => (id === 'minimap-canvas' ? mainCanvas : null),
    createElement: (tag: string) => (tag === 'canvas' ? offscreenCanvas : {}),
  };

  try {
    const widget = new MinimapWidget();
    const grid = createFowGrid(0);
    const cExplored = worldToFowCell(0, 0);
    const cVisible = worldToFowCell(64, 64);
    const cUnexplored = worldToFowCell(-180, -180);
    grid[fowCellIndex(cExplored.cx, cExplored.cz)] = 1;
    grid[fowCellIndex(cVisible.cx, cVisible.cz)] = 2;

    const snap = {
      roomCode: 'TEST',
      phase: 'playing',
      countdownSeconds: 0,
      matchElapsedSeconds: 60,
      maxMapTiles: 17,
      lockedDeckId: 'emerald_weald',
      lockedDeckName: 'Emerald Weald',
      activeBossId: 'grommak',
      deckRemainingCount: 10,
      deckTotalCount: 18,
      deckVote: {
        active: false,
        secondsRemaining: 0,
        votesByPlayer: {},
        lockedPlayerIds: [],
        lockedDeckId: 'emerald_weald',
        deckSeed: 1,
      },
      openingDraft: {
        active: false,
        secondsRemaining: 0,
        totalPicks: 4,
        completedPicks: 4,
        currentTurnIndex: 0,
        currentPickerId: null,
        currentPickerName: '',
        awaitingAiFifth: false,
        aiRevealSeconds: 0,
        hand: [],
        selectedHandIndex: 0,
        rotation: 0,
        aiDecision: null,
        placedOrder: [],
      },
      players: [],
      fowMask: encodeFowMask(grid),
      fowRevision: 7,
      tiles: [makeTile(0, 0), makeTile(1, 1)],
      openExits: [],
      tileEnvyIntel: [
        { tileId: 't_envy', gridX: -1, gridZ: -1, team: 'cobalt', kind: 'miniboss', label: 'Envy' },
      ],
      resources: [],
      shrines: [],
      tileFeatures: [],
      spawners: [],
      enemies: [],
      projectiles: [],
      telegraphs: [],
      loot: [],
      floatingEvents: [],
      soundEvents: [],
      nextWaystoneSeconds: 0,
      activeWaystoneTileId: null,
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
      zeppelin: {
        arrived: false,
        tileGridX: 0,
        tileGridZ: 0,
        worldX: 0,
        worldZ: 0,
        countdownSeconds: 0,
        corruptedRingRadius: 0,
        extractedPlayerIds: [],
      },
      matchState: {
        phase: 'ACT2_TURF_WAR',
        elapsedSec: 60,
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
          drawbridgeLowered: true,
          drawbridgeDropProgress: 1,
          bossTransitionUnlocked: false,
          zeppelinUnlocked: false,
          btBossDamageByTeam: { crimson: 0, cobalt: 0 },
          btBossAdvantageTeam: null,
        },
        activeObjective: {
          id: 'obj1',
          kind: 'tax_carriage',
          name: 'Tax Carriage',
          description: '',
          status: 'active',
          tileId: 'tile_0_0',
          gridX: 0,
          gridZ: 0,
          x: 0,
          z: 0,
          countdownSeconds: 0,
          hp: 500,
          maxHp: 500,
          damageByTeam: { crimson: 0, cobalt: 0 },
        },
        nextObjectiveSec: 0,
        nextPatrolSec: 0,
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
        boardingPass: { carrierId: null, pos: { x: 10, y: 0, z: 10 } },
        zeppelin: { active: false, channelingHeroId: null, channelingTeam: null, progress: 0, duration: 5 },
        aceRumors: [
          {
            id: 'r1',
            aceId: 'moonwell',
            cardName: 'Moonwell',
            placedByTeam: 'cobalt',
            gridX: 1,
            gridZ: -1,
            accentColor: '#38bdf8',
            createdAtSec: 10,
            expiresAtSec: 30,
          },
        ],
      },
      banner: null,
      superlatives: [],
    } as unknown as WorldSnapshot;

    widget.render(snap, null, 1.0);

    const img = capturedImageData as { width: number; height: number; data: Uint8ClampedArray } | null;
    assert.ok(img, 'MinimapWidget populates 112x112 offscreen FoW imageData');
    assert.equal(img.width, FOW_GRID_SIZE);
    assert.equal(img.height, FOW_GRID_SIZE);
    assert.equal(fowRotated45, true, 'MinimapWidget rotates FoW mask canvas by -45°');

    const pxU = fowCellIndex(cUnexplored.cx, cUnexplored.cz) * 4;
    assert.deepEqual(
      Array.from(img.data.slice(pxU, pxU + 4)),
      [8, 7, 13, 255],
      'Minimap unexplored renders #08070d opaque'
    );

    const pxE = fowCellIndex(cExplored.cx, cExplored.cz) * 4;
    assert.deepEqual(
      Array.from(img.data.slice(pxE, pxE + 4)),
      [8, 7, 13, 140],
      'Minimap explored shroud renders dimmed (~45% brightness)'
    );

    const pxV = fowCellIndex(cVisible.cx, cVisible.cz) * 4;
    assert.deepEqual(
      Array.from(img.data.slice(pxV, pxV + 4)),
      [0, 0, 0, 0],
      'Minimap active vision renders full brightness (transparent shroud)'
    );

    const fowIdx = drawEvents.indexOf('drawFowShroud');
    assert.ok(fowIdx >= 0, 'FoW shroud layer was drawn');
    assert.ok(
      drawEvents.indexOf('stroke:#38bdf8', fowIdx) > fowIdx,
      'aceRumors drawn above FoW shroud layer'
    );
    assert.ok(
      drawEvents.indexOf('stroke:#f87171', fowIdx) > fowIdx,
      'tileEnvyIntel drawn above FoW shroud layer'
    );
    assert.ok(
      drawEvents.indexOf('stroke:#facc15', fowIdx) > fowIdx,
      'activeObjective drawn above FoW shroud layer'
    );
    assert.ok(
      drawEvents.indexOf('stroke:#fde047', fowIdx) > fowIdx,
      'boardingPass drawn above FoW shroud layer'
    );
  } finally {
    if (!hadDocument) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDocument;
    }
  }

  console.log('PASS 4: MinimapWidget 112x112 -45° FoW shroud & above-shroud callouts verified');
}

console.log('ALL WAVE 7B FOG OF WAR CLIENT TESTS PASSED');
