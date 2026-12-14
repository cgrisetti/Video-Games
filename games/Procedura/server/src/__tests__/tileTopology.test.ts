import test from 'node:test';
import assert from 'node:assert/strict';
import { CHILL_SLOW_MULT } from '../../../shared/balance/combat.js';
import { FOW_CELL_SIZE } from '../../../shared/fow.js';
import {
  type CardinalDir,
  type DeckThemeId,
  type TileCardDefinition,
  rotateExits,
  rotateLocalPoint,
} from '../../../shared/protocol.js';
import { THEMED_DECK_CARDS } from '../../../shared/themedDecks.js';
import { TileGenerator } from '../TileGenerator.js';
import {
  CENTREPIECE_RADIUS,
  centrepieceKindFor,
  pickCentrepieceSpot,
  planTileFeatures,
} from '../../../shared/tileFeatures.js';
import {
  ALL_CARD_DISCOVERY_CUES,
  ALL_CARD_SPECIALISTS,
  EMERALD_WEALD_CARD_SPECIALISTS,
  EMERALD_WEALD_DISCOVERY_CUES,
  FROSTPEAK_SPIRE_CARD_SPECIALISTS,
  FROSTPEAK_SPIRE_DISCOVERY_CUES,
  IRONPEAK_DELVE_CARD_SPECIALISTS,
  IRONPEAK_DELVE_DISCOVERY_CUES,
  SPECIAL_ENEMY_IDS,
  SPECIAL_ENEMY_SPECS,
  SUNKEN_EMPIRE_CARD_SPECIALISTS,
  SUNKEN_EMPIRE_DISCOVERY_CUES,
  resolveCardDiscoveryCue,
  resolveCardSpecialist,
  resolveCardSpecialistSpec,
} from '../../../shared/decks/specialEnemies.js';
import {
  ALL_TOPOLOGY_TEMPLATE_IDS,
  type CompiledTileTopology,
  DECK_TOPOLOGY_BIAS,
  TILE_TOPOLOGY_TEMPLATES,
  TOPOLOGY_BARNEY_INFLATED_RADIUS,
  TOPOLOGY_GRID_CELLS,
  TOPOLOGY_GRID_SIZE,
  TOPOLOGY_MASK,
  TOPOLOGY_SEAM_SAFE_LIMIT,
  TOPOLOGY_SLIPSTREAM_HASTE_MULT,
  TOPOLOGY_TILE_HALF,
  TOPOLOGY_WALL_MAX_HEIGHT,
  TOPOLOGY_WALL_MIN_HALF_WIDTH,
  TOPOLOGY_WALL_MIN_HEIGHT,
  compileTileTopology,
  getCardPlacecraftSummary,
  getTopologyZoneSpeedMult,
  isLocalPointBlockedByTopology,
  isPointInTopologyZone,
  resolveCardAceVariant,
  resolveCardTopologyId,
  sampleTopologyGridMask,
} from '../../../shared/tileTopology.js';

const ALL_DECKS: readonly DeckThemeId[] = [
  'emerald_weald',
  'ironpeak_delve',
  'frostpeak_spire',
  'sunken_empire',
];
const ALL_DIRS: readonly CardinalDir[] = ['N', 'E', 'S', 'W'];

// 32x32 fine verification grid (2.0u cells spanning [-32, +32])
const FINE_GRID_SIZE = 32;
const FINE_CELL_SIZE = (TOPOLOGY_TILE_HALF * 2) / FINE_GRID_SIZE; // 2.0u

function fineCoordToIndex(lx: number, lz: number): { gx: number; gz: number; idx: number } {
  const gx = Math.max(0, Math.min(FINE_GRID_SIZE - 1, Math.floor((lx + TOPOLOGY_TILE_HALF) / FINE_CELL_SIZE)));
  const gz = Math.max(0, Math.min(FINE_GRID_SIZE - 1, Math.floor((lz + TOPOLOGY_TILE_HALF) / FINE_CELL_SIZE)));
  return { gx, gz, idx: gz * FINE_GRID_SIZE + gx };
}

function buildInflatedWalkableGrid(compiled: CompiledTileTopology, radius: number): Uint8Array {
  const walkable = new Uint8Array(FINE_GRID_SIZE * FINE_GRID_SIZE);
  for (let gz = 0; gz < FINE_GRID_SIZE; gz++) {
    const lz = -TOPOLOGY_TILE_HALF + (gz + 0.5) * FINE_CELL_SIZE;
    for (let gx = 0; gx < FINE_GRID_SIZE; gx++) {
      const lx = -TOPOLOGY_TILE_HALF + (gx + 0.5) * FINE_CELL_SIZE;
      const blocked = isLocalPointBlockedByTopology(compiled, lx, lz, radius, TOPOLOGY_MASK.MOVE);
      walkable[gz * FINE_GRID_SIZE + gx] = blocked ? 0 : 1;
    }
  }
  return walkable;
}

function floodFillReachable(walkable: Uint8Array, startX: number, startZ: number): Uint8Array {
  const visited = new Uint8Array(FINE_GRID_SIZE * FINE_GRID_SIZE);
  const start = fineCoordToIndex(startX, startZ);
  if (!walkable[start.idx]) return visited;

  const queue = new Int32Array(FINE_GRID_SIZE * FINE_GRID_SIZE);
  let head = 0;
  let tail = 0;
  visited[start.idx] = 1;
  queue[tail++] = start.idx;

  while (head < tail) {
    const cur = queue[head++];
    const gx = cur % FINE_GRID_SIZE;
    const gz = (cur - gx) / FINE_GRID_SIZE;
    // 4-connected BFS (strict orthogonal connectivity on 2u inflated grid)
    if (gx > 0) {
      const n = cur - 1;
      if (walkable[n] && !visited[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (gx + 1 < FINE_GRID_SIZE) {
      const n = cur + 1;
      if (walkable[n] && !visited[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (gz > 0) {
      const n = cur - FINE_GRID_SIZE;
      if (walkable[n] && !visited[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
    if (gz + 1 < FINE_GRID_SIZE) {
      const n = cur + FINE_GRID_SIZE;
      if (walkable[n] && !visited[n]) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
  }
  return visited;
}

function portalPoint(dir: CardinalDir): readonly [number, number] {
  switch (dir) {
    case 'N':
      return [0, -29];
    case 'E':
      return [29, 0];
    case 'S':
      return [0, 29];
    case 'W':
      return [-29, 0];
  }
}

/** Verifies a single compiled tile variant's connectivity, navGraph, exit aprons, and seam safety. */
function verifyCompiledTopology(
  compiled: CompiledTileTopology,
  label: string,
  card?: TileCardDefinition
): void {
  assert.equal(compiled.grid.length, TOPOLOGY_GRID_CELLS, `${label}: 16x16 grid must have 256 cells`);
  assert.equal(compiled.gridSize, TOPOLOGY_GRID_SIZE);
  assert.equal(compiled.cellSize, FOW_CELL_SIZE);

  // (d) Perimeter seam safety band (|localX| >= 27 or |localZ| >= 27 must stay clear of walls & chasm_pits)
  for (const w of compiled.walls) {
    assert.ok(
      w.halfWidth >= TOPOLOGY_WALL_MIN_HALF_WIDTH,
      `${label} wall ${w.id}: halfWidth ${w.halfWidth} < ${TOPOLOGY_WALL_MIN_HALF_WIDTH}`
    );
    if (w.materialKind === 'chasm_pit') {
      assert.equal(w.height, 0, `${label} chasm wall ${w.id}: height must be 0`);
      assert.equal(
        w.mask & (TOPOLOGY_MASK.PROJ | TOPOLOGY_MASK.LOS),
        0,
        `${label} chasm wall ${w.id}: chasm must allow PROJ and LOS`
      );
      assert.ok((w.mask & TOPOLOGY_MASK.CHASM) !== 0, `${label} chasm wall ${w.id}: must set CHASM bit`);
    } else {
      assert.ok(
        w.height >= TOPOLOGY_WALL_MIN_HEIGHT && w.height <= TOPOLOGY_WALL_MAX_HEIGHT,
        `${label} wall ${w.id}: height ${w.height} outside 1.8-2.2u 45-deg camera safe band`
      );
    }

    const maxExtentX = Math.max(Math.abs(w.ax), Math.abs(w.bx)) + w.halfWidth;
    const maxExtentZ = Math.max(Math.abs(w.az), Math.abs(w.bz)) + w.halfWidth;
    assert.ok(
      maxExtentX < TOPOLOGY_SEAM_SAFE_LIMIT && maxExtentZ < TOPOLOGY_SEAM_SAFE_LIMIT,
      `${label} wall ${w.id} violates seam safety band (${maxExtentX.toFixed(2)}, ${maxExtentZ.toFixed(2)} >= ${TOPOLOGY_SEAM_SAFE_LIMIT})`
    );
  }

  for (const z of compiled.zones) {
    if (z.kind !== 'chasm_pit') continue;
    const s = z.shape;
    if (s.type === 'capsule') {
      const mx = Math.max(Math.abs(s.ax), Math.abs(s.bx)) + s.radius;
      const mz = Math.max(Math.abs(s.az), Math.abs(s.bz)) + s.radius;
      assert.ok(
        mx < TOPOLOGY_SEAM_SAFE_LIMIT && mz < TOPOLOGY_SEAM_SAFE_LIMIT,
        `${label} chasm_pit zone violates seam safety band (${mx.toFixed(2)}, ${mz.toFixed(2)})`
      );
    } else if (s.type === 'circle') {
      assert.ok(
        Math.abs(s.x) + s.radius < TOPOLOGY_SEAM_SAFE_LIMIT &&
          Math.abs(s.z) + s.radius < TOPOLOGY_SEAM_SAFE_LIMIT,
        `${label} chasm_pit circle violates seam safety band`
      );
    }
  }

  // Mandatory blocker-free 10u x 6u exit aprons at every open port
  for (const dir of compiled.openExits) {
    for (let u = -4; u <= 4; u += 2) {
      for (let d = 27; d <= 31; d += 2) {
        const lx = dir === 'E' ? d : dir === 'W' ? -d : u;
        const lz = dir === 'S' ? d : dir === 'N' ? -d : u;
        assert.equal(
          isLocalPointBlockedByTopology(compiled, lx, lz, 0.5, TOPOLOGY_MASK.MOVE),
          false,
          `${label}: exit ${dir} 10x6 apron point (${lx},${lz}) blocked by wall`
        );
      }
    }
  }

  // Build 32x32 (2u) grid inflated by Barney radius + safety margin (1.02u)
  const walkable = buildInflatedWalkableGrid(compiled, TOPOLOGY_BARNEY_INFLATED_RADIUS);

  // (a) All open exits must sit on walkable ground and be mutually reachable
  assert.ok(compiled.openExits.length >= 1, `${label}: must have at least 1 open exit`);
  const [seedX, seedZ] = portalPoint(compiled.openExits[0]);
  const reachable = floodFillReachable(walkable, seedX, seedZ);

  for (const dir of compiled.openExits) {
    const [px, pz] = portalPoint(dir);
    const cell = fineCoordToIndex(px, pz);
    assert.equal(walkable[cell.idx], 1, `${label}: open exit ${dir} (${px},${pz}) not walkable`);
    assert.equal(
      reachable[cell.idx],
      1,
      `${label}: open exit ${dir} (${px},${pz}) NOT reachable from ${compiled.openExits[0]} on 1.02u inflated grid`
    );
  }

  // (b) safeAnchor and all TopologyNavGraph nodes must be walkable, reachable, and graph-connected
  const [saX, saZ] = compiled.safeAnchor;
  assert.equal(
    isLocalPointBlockedByTopology(compiled, saX, saZ, TOPOLOGY_BARNEY_INFLATED_RADIUS, TOPOLOGY_MASK.MOVE),
    false,
    `${label}: safeAnchor (${saX},${saZ}) blocked by MOVE wall`
  );
  const saCell = fineCoordToIndex(saX, saZ);
  assert.equal(reachable[saCell.idx], 1, `${label}: safeAnchor (${saX},${saZ}) not reachable from open exits`);

  const nodes = compiled.navGraph.nodes;
  assert.ok(nodes.length >= 5, `${label}: navGraph must contain junction & portal nodes`);
  for (const node of nodes) {
    assert.equal(
      isLocalPointBlockedByTopology(compiled, node.x, node.z, TOPOLOGY_BARNEY_INFLATED_RADIUS, TOPOLOGY_MASK.MOVE),
      false,
      `${label}: navGraph node ${node.id} (${node.x},${node.z}) blocked by MOVE wall`
    );
    const nCell = fineCoordToIndex(node.x, node.z);
    assert.equal(
      reachable[nCell.idx],
      1,
      `${label}: navGraph node ${node.id} (${node.x},${node.z}) not reachable on inflated grid`
    );
  }

  // Verify navGraph edges connect every open exit's portal node
  const adj: number[][] = Array.from({ length: nodes.length }, () => []);
  for (const e of compiled.navGraph.edges) {
    assert.ok(e.a >= 0 && e.a < nodes.length && e.b >= 0 && e.b < nodes.length, `${label}: nav edge OOB`);
    assert.ok(e.cost > 0, `${label}: nav edge cost must be positive`);
    adj[e.a].push(e.b);
    adj[e.b].push(e.a);
  }
  const portalIndices = compiled.openExits.map((dir) => {
    const idx = nodes.findIndex((n) => n.portalDir === dir);
    assert.ok(idx >= 0, `${label}: navGraph missing portalDir node for open exit ${dir}`);
    return idx;
  });
  const graphSeen = new Set<number>([portalIndices[0]]);
  const stack = [portalIndices[0]];
  while (stack.length > 0) {
    const u = stack.pop()!;
    for (const v of adj[u]) {
      if (!graphSeen.has(v)) {
        graphSeen.add(v);
        stack.push(v);
      }
    }
  }
  for (let i = 0; i < portalIndices.length; i++) {
    assert.ok(
      graphSeen.has(portalIndices[i]),
      `${label}: navGraph portal ${compiled.openExits[i]} disconnected from ${compiled.openExits[0]}`
    );
  }

  // (c) Card spawners, chests, shrines, and centrepiece must NOT be trapped in solid MOVE walls or chasm_pits
  if (card) {
    const rot = compiled.rotation;

    const assertAnchorClear = (kind: string, ux: number, uz: number, clearR: number) => {
      const [rx, rz] = rotateLocalPoint(ux, uz, rot);
      assert.equal(
        isLocalPointBlockedByTopology(compiled, rx, rz, clearR, TOPOLOGY_MASK.MOVE),
        false,
        `${label}: ${kind} at (${rx},${rz}) trapped inside MOVE wall/chasm`
      );
      for (const z of compiled.zones) {
        if (z.kind === 'chasm_pit') {
          assert.equal(
            isPointInTopologyZone(z, rx, rz),
            false,
            `${label}: ${kind} at (${rx},${rz}) sits inside chasm_pit zone`
          );
        }
      }
      const c = fineCoordToIndex(rx, rz);
      assert.equal(
        reachable[c.idx],
        1,
        `${label}: ${kind} at (${rx},${rz}) not reachable from open exits on 1.02u inflated grid`
      );
    };

    card.spawnerSlots.forEach(([sx, sz], i) => {
      assertAnchorClear(`spawner[${i}]`, sx, sz, TOPOLOGY_BARNEY_INFLATED_RADIUS);
    });
    assertAnchorClear('chest', card.chestOffset[0], card.chestOffset[1], TOPOLOGY_BARNEY_INFLATED_RADIUS);
    if (card.shrineHazard) {
      assertAnchorClear('shrine', card.shrineHazard.x, card.shrineHazard.z, TOPOLOGY_BARNEY_INFLATED_RADIUS);
    }

    // Resolve the card's centrepiece spot identically to TileGenerator (rotated blockers + compiled topology)
    const cpKind = centrepieceKindFor(card.biome, card.name, card.archetypeId || card.id, card.centrepieceKind);
    const cpRadius = CENTREPIECE_RADIUS[cpKind];
    const [rChestX, rChestZ] = rotateLocalPoint(card.chestOffset[0], card.chestOffset[1], rot);
    const blockers: Array<{ x: number; z: number; r: number }> = [
      { x: rChestX, z: rChestZ, r: 2.2 },
    ];
    for (const o of card.obstacles) {
      const [ox, oz] = rotateLocalPoint(o.x, o.z, rot);
      blockers.push({ x: ox, z: oz, r: o.radius * o.scale + 0.5 });
    }
    for (const [sx, sz] of card.spawnerSlots) {
      const [rsx, rsz] = rotateLocalPoint(sx, sz, rot);
      blockers.push({ x: rsx, z: rsz, r: 3.0 });
    }
    if (card.shrineHazard) {
      const [shx, shz] = rotateLocalPoint(card.shrineHazard.x, card.shrineHazard.z, rot);
      blockers.push({ x: shx, z: shz, r: 2.0 });
    }

    const cpSpot = pickCentrepieceSpot(cpRadius, blockers, compiled);
    assert.ok(cpSpot, `${label}: centrepiece(${cpKind}) must find a valid topology-aware focal spot`);
    assert.equal(
      isLocalPointBlockedByTopology(compiled, cpSpot[0], cpSpot[1], TOPOLOGY_BARNEY_INFLATED_RADIUS, TOPOLOGY_MASK.MOVE),
      false,
      `${label}: centrepiece(${cpKind}) at (${cpSpot[0]},${cpSpot[1]}) trapped inside MOVE wall/chasm`
    );
    for (const z of compiled.zones) {
      if (z.kind === 'chasm_pit') {
        assert.equal(
          isPointInTopologyZone(z, cpSpot[0], cpSpot[1]),
          false,
          `${label}: centrepiece(${cpKind}) at (${cpSpot[0]},${cpSpot[1]}) sits inside chasm_pit zone`
        );
      }
    }
    const cpCell = fineCoordToIndex(cpSpot[0], cpSpot[1]);
    assert.equal(
      reachable[cpCell.idx],
      1,
      `${label}: centrepiece(${cpKind}) at (${cpSpot[0]},${cpSpot[1]}) not reachable on 1.02u inflated grid`
    );

    // Wave B: verify every authored feature (and terrain_gizmo landing point) is clear of MOVE/CHASM and reachable
    if (card.authoredFeatures && card.authoredFeatures.length > 0) {
      for (let i = 0; i < card.authoredFeatures.length; i++) {
        const af = card.authoredFeatures[i];
        assertAnchorClear(`authoredFeature[${i}](${af.kind})`, af.x, af.z, TOPOLOGY_BARNEY_INFLATED_RADIUS);
        assert.ok(
          Math.abs(af.x) < TOPOLOGY_SEAM_SAFE_LIMIT - 1 && Math.abs(af.z) < TOPOLOGY_SEAM_SAFE_LIMIT - 1,
          `${label}: authoredFeature[${i}](${af.kind}) sits too close to seam/exit apron`
        );
        if (af.targetOffset) {
          const tx = af.x + af.targetOffset[0];
          const tz = af.z + af.targetOffset[1];
          assertAnchorClear(`authoredFeature[${i}](${af.kind}).target`, tx, tz, TOPOLOGY_BARNEY_INFLATED_RADIUS);
          assert.ok(
            Math.abs(tx) < TOPOLOGY_SEAM_SAFE_LIMIT - 1 && Math.abs(tz) < TOPOLOGY_SEAM_SAFE_LIMIT - 1,
            `${label}: authoredFeature[${i}](${af.kind}) target (${tx},${tz}) violates seam safety`
          );
        }
      }
    }
  }
}

test('1. Schema & flat combat plane invariants across all 9 micro-topology templates', () => {
  assert.equal(ALL_TOPOLOGY_TEMPLATE_IDS.length, 9);
  assert.equal(Object.keys(TILE_TOPOLOGY_TEMPLATES).length, 9);
  assert.equal(Object.keys(DECK_TOPOLOGY_BIAS).length, 4);
  assert.equal((TOPOLOGY_MASK as Record<string, unknown>).ELEVATED, undefined, 'No ELEVATED bit on flat combat plane');

  for (const id of ALL_TOPOLOGY_TEMPLATE_IDS) {
    const tpl = TILE_TOPOLOGY_TEMPLATES[id];
    assert.ok(tpl, `Template ${id} defined`);
    for (const z of tpl.zones) {
      assert.notEqual(z.kind as string, 'elevated_deck', `${id}: elevated_deck banned on flat combat plane`);
    }
    for (let rot = 0; rot < 4; rot++) {
      const compiled = compileTileTopology(id, rot);
      verifyCompiledTopology(compiled, `template:${id}@rot${rot}`);
    }
  }
});

test('2. CI Invariant Gate: all 48 cards x 4 rotations (192 variants) + Mist-Bridge forced exits', () => {
  let variantsChecked = 0;
  let forcedExitVariantsChecked = 0;

  for (const deckId of ALL_DECKS) {
    const cards = THEMED_DECK_CARDS[deckId];
    assert.equal(cards.length, 12, `${deckId} has 12 Poker archetypes`);

    for (const card of cards) {
      const templateId = resolveCardTopologyId(card);
      const aceVariant = resolveCardAceVariant(card);

      for (let rot = 0; rot < 4; rot++) {
        const openExits = rotateExits(card.baseExits, rot);
        const compiled = compileTileTopology(templateId, rot, openExits, aceVariant);
        verifyCompiledTopology(compiled, `${card.id}(${templateId})@rot${rot}`, card);
        variantsChecked++;

        // Simulate Act 2 Mist-Bridge / starter buffer forcing each closed cardinal side open
        const closedDirs = ALL_DIRS.filter((d) => !openExits.includes(d));
        for (const extraDir of closedDirs) {
          const forcedExits: CardinalDir[] = [...openExits, extraDir];
          const forcedCompiled = compileTileTopology(templateId, rot, forcedExits, aceVariant);
          verifyCompiledTopology(
            forcedCompiled,
            `${card.id}(${templateId})@rot${rot}+MistBridge(${extraDir})`,
            card
          );
          forcedExitVariantsChecked++;
        }

        // Also test all 4 exits forced open simultaneously
        if (closedDirs.length >= 2) {
          const allOpenCompiled = compileTileTopology(templateId, rot, ALL_DIRS, aceVariant);
          verifyCompiledTopology(
            allOpenCompiled,
            `${card.id}(${templateId})@rot${rot}+MistBridge(ALL)`,
            card
          );
          forcedExitVariantsChecked++;
        }
      }
    }
  }

  assert.equal(variantsChecked, 192, 'Must verify all 48 cards x 4 rotations = 192 variants');
  assert.ok(forcedExitVariantsChecked >= 192, 'Must verify Mist-Bridge forced-exit carving variants');
});

test('3. Runtime zero-alloc queries: chasm LoS/PROJ pass-through, dynamic gates, and zone speeds', () => {
  // Hourglass choke: chasm_pit blocks MOVE only; allows PROJ & LOS; toll_boom toggles via activeClosedFeatureIds
  const choke = compileTileTopology('hourglass_choke', 0);
  assert.equal(isLocalPointBlockedByTopology(choke, -12, 0, 0.5, TOPOLOGY_MASK.MOVE), true);
  assert.equal(isLocalPointBlockedByTopology(choke, -12, 0, 0.5, TOPOLOGY_MASK.PROJ), false);
  assert.equal(isLocalPointBlockedByTopology(choke, -12, 0, 0.5, TOPOLOGY_MASK.LOS), false);
  assert.ok((sampleTopologyGridMask(choke, -12, 0) & TOPOLOGY_MASK.CHASM) !== 0);
  assert.equal(sampleTopologyGridMask(choke, -12, 0) & TOPOLOGY_MASK.LOS, 0);

  // Toll-Boom gate starts open (defaultOpen: true), blocks only when closed
  assert.equal(isLocalPointBlockedByTopology(choke, 0, 0, 0.72, TOPOLOGY_MASK.MOVE), false);
  assert.equal(
    isLocalPointBlockedByTopology(choke, 0, 0, 0.72, TOPOLOGY_MASK.MOVE, undefined, new Set(['toll_boom'])),
    true
  );

  // Switchback pit destructible breach plug starts closed (defaultOpen: false), opens when destroyed
  const pit = compileTileTopology('switchback_pit', 0);
  assert.equal(isLocalPointBlockedByTopology(pit, 12, 4.5, 0.5, TOPOLOGY_MASK.MOVE), true);
  assert.equal(
    isLocalPointBlockedByTopology(pit, 12, 4.5, 0.5, TOPOLOGY_MASK.MOVE, new Set(['gauntlet_breach'])),
    false
  );

  // Slow mire uses canonical CHILL_SLOW_MULT (0.72)
  assert.equal(getTopologyZoneSpeedMult(choke, -10.5, -11.0, 0, 1), CHILL_SLOW_MULT);
  assert.equal(CHILL_SLOW_MULT, 0.72);

  // Roundabout slipstream: +20% CW, positive-only 1.0x CCW (NO custom slow debuffs!), flips on reversed
  const rotary = compileTileTopology('roundabout_hub', 0);
  // At North (0, -12), clockwise movement is East (+1, 0) and counter-clockwise is West (-1, 0)
  assert.equal(getTopologyZoneSpeedMult(rotary, 0, -12, 1, 0, false), TOPOLOGY_SLIPSTREAM_HASTE_MULT);
  assert.equal(getTopologyZoneSpeedMult(rotary, 0, -12, -1, 0, false), 1.0);
  // Reversed by directional_vane: CCW (+20%), CW (1.0x)
  assert.equal(getTopologyZoneSpeedMult(rotary, 0, -12, -1, 0, true), TOPOLOGY_SLIPSTREAM_HASTE_MULT);
  assert.equal(getTopologyZoneSpeedMult(rotary, 0, -12, 1, 0, true), 1.0);
});

test('4. Draft Card Placecraft metadata covers all 48 cards and stays 100% IP-safe', () => {
  const BANNED_IP_TOKENS = [
    'pop... hiss',
    'marsh of polite warnings',
    'loot-bond',
    'escrow vault',
    'insured keystone',
    'quest insurance',
    'company-scrip',
    'cut-rate summit',
    'economy-class',
    'brochure-scout',
    'laminated',
    'dining fork',
    'bureau of second thoughts',
    "pedant's causeway",
    'sovereign puddle',
    'warden snivel',
    'osha',
    'local 404',
    'laser-sight',
    'vip ',
  ];

  for (const deckId of ALL_DECKS) {
    for (const card of THEMED_DECK_CARDS[deckId]) {
      const summary = getCardPlacecraftSummary(card);
      assert.ok(summary.topologyBadge.length >= 3, `${card.id}: topologyBadge present`);
      assert.ok(summary.topologyLabel.length >= 4, `${card.id}: topologyLabel present`);
      assert.ok(summary.specialSpotBadge.length >= 3, `${card.id}: specialSpotBadge present`);
      assert.ok(summary.specialistBadge.length >= 3, `${card.id}: specialistBadge present`);
      assert.ok(summary.loreTag.length >= 8, `${card.id}: loreTag present`);
      assert.ok(summary.adversarialHint.length >= 8, `${card.id}: adversarialHint present`);

      const combined = `${summary.topologyBadge} ${summary.topologyLabel} ${summary.specialSpotBadge} ${summary.specialistBadge} ${summary.loreTag} ${summary.adversarialHint}`.toLowerCase();
      for (const banned of BANNED_IP_TOKENS) {
        assert.equal(
          combined.includes(banned),
          false,
          `${card.id}: Placecraft copy must not contain flagged token "${banned}"`
        );
      }
    }
  }
});

test('5. Regression: sunken_empire_06 resolves to sarcophagus (never legacy rift_crown)', () => {
  const sunken06 = THEMED_DECK_CARDS.sunken_empire.find((c) => c.id === 'sunken_empire_06');
  assert.ok(sunken06, 'sunken_empire_06 exists');
  assert.equal(sunken06.centrepieceKind, 'sarcophagus');

  // Calling centrepieceKindFor WITHOUT explicitKind must NOT fall into legacy rift_crown mapping
  assert.equal(
    centrepieceKindFor(sunken06.biome, sunken06.name, sunken06.id),
    'sarcophagus',
    'sunken_empire_06 without explicitKind must resolve to sarcophagus, not rift_crown'
  );
  assert.equal(
    centrepieceKindFor(sunken06.biome, sunken06.name, `${sunken06.id}_a`),
    'sarcophagus',
    'sunken_empire_06 shoe copy must resolve to sarcophagus'
  );
  assert.equal(
    centrepieceKindFor(sunken06.biome, sunken06.name, sunken06.id, sunken06.centrepieceKind),
    'sarcophagus'
  );

  // Every card across all 4 decks agrees between explicitKind and cardId-only lookup
  for (const deckId of ALL_DECKS) {
    for (const card of THEMED_DECK_CARDS[deckId]) {
      assert.equal(
        centrepieceKindFor(card.biome, card.name, card.id),
        centrepieceKindFor(card.biome, card.name, card.id, card.centrepieceKind),
        `${card.id}: cardId-only centrepieceKindFor matches explicit centrepieceKind`
      );
    }
  }
});

test('6. Wave C 48-card Placecraft parity: authoredFeatures, linked walls, vault escapes, Specialists & discovery cues', () => {
  assert.equal(Object.keys(EMERALD_WEALD_CARD_SPECIALISTS).length, 12);
  assert.equal(Object.keys(IRONPEAK_DELVE_CARD_SPECIALISTS).length, 12);
  assert.equal(Object.keys(FROSTPEAK_SPIRE_CARD_SPECIALISTS).length, 12);
  assert.equal(Object.keys(SUNKEN_EMPIRE_CARD_SPECIALISTS).length, 12);
  assert.equal(Object.keys(ALL_CARD_SPECIALISTS).length, 48);

  assert.equal(Object.keys(EMERALD_WEALD_DISCOVERY_CUES).length, 12);
  assert.equal(Object.keys(IRONPEAK_DELVE_DISCOVERY_CUES).length, 12);
  assert.equal(Object.keys(FROSTPEAK_SPIRE_DISCOVERY_CUES).length, 12);
  assert.equal(Object.keys(SUNKEN_EMPIRE_DISCOVERY_CUES).length, 12);
  assert.equal(Object.keys(ALL_CARD_DISCOVERY_CUES).length, 48);

  // 5 Core Specialists reuse existing Meshy rigs (zero new .glb files)
  assert.equal(SPECIAL_ENEMY_IDS.length, 5);
  const allowedRigs = new Set(['orc', 'miniboss_ogre', 'goblin_archer', 'goblin']);
  for (const id of SPECIAL_ENEMY_IDS) {
    const spec = SPECIAL_ENEMY_SPECS[id];
    assert.ok(allowedRigs.has(spec.baseKind), `${id}: reuses existing Meshy rig ${spec.baseKind}`);
    assert.equal(spec.socketKit, id);
    assert.ok(spec.socketProps.length >= 3, `${id}: defines painterly socket props`);
    assert.ok(spec.telegraphSec >= 1.0 && spec.telegraphSec <= 1.2, `${id}: clean readable telegraph`);
  }

  // Strict Q3/Q4 deck-to-boss isolation guard for discovery cues
  const forbiddenBossesByDeck: Record<DeckThemeId, RegExp[]> = {
    emerald_weald: [/\bbalgorath\b/i, /\bskald[- ]?vyr\b/i, /\bbrinemantle\b/i],
    ironpeak_delve: [/\bgrommak\b/i, /\bskald[- ]?vyr\b/i, /\bbrinemantle\b/i],
    frostpeak_spire: [/\bgrommak\b/i, /\bbalgorath\b/i, /\bbrinemantle\b/i],
    sunken_empire: [/\bgrommak\b/i, /\bbalgorath\b/i, /\bskald[- ]?vyr\b/i],
  };

  let totalCardsVerified = 0;

  for (const deckId of ALL_DECKS) {
    const cards = THEMED_DECK_CARDS[deckId];
    assert.equal(cards.length, 12, `${deckId} has 12 Poker archetypes`);

    for (const card of cards) {
      totalCardsVerified++;
      const summary = getCardPlacecraftSummary(card);

      // (a) Every card across all 4 decks has bespoke authoredFeatures emitted FIRST in planTileFeatures
      assert.ok(
        card.authoredFeatures && card.authoredFeatures.length >= 1,
        `${card.id}: must define bespoke authoredFeatures`
      );
      const authored = card.authoredFeatures!;
      const plan = planTileFeatures(card);
      for (let i = 0; i < authored.length; i++) {
        assert.equal(
          plan.features[i].kind,
          authored[i].kind,
          `${card.id}: emits authoredFeatures[${i}] first in planTileFeatures`
        );
      }

      // (b) Advertised Special Spot badge matches card's authored/planned features
      const badgeLower = summary.specialSpotBadge.toLowerCase();
      const badgeWords = badgeLower.split(/[\s-]+/).filter((w) => w.length >= 4);
      const authoredLabels = authored.map((af) => (af.label ?? '').toLowerCase());
      const matchesLabel = authoredLabels.some(
        (lbl) =>
          lbl === badgeLower ||
          lbl.includes(badgeLower) ||
          badgeWords.some((w) => lbl.includes(w))
      );
      const matchesTopplingStatue =
        badgeLower.startsWith('toppling') && plan.features.some((f) => f.kind === 'toppling_statue');
      const matchesRotaryVane =
        badgeLower.includes('rotary') && authored.some((af) => af.kind === 'directional_vane');
      assert.ok(
        matchesLabel || matchesTopplingStatue || matchesRotaryVane,
        `${card.id}: authored/planned features must match specialSpotBadge "${summary.specialSpotBadge}" (labels: ${authoredLabels.join(', ')})`
      );

      // (c) Linked dynamic walls on _06 (toll_boom), _07 (vault_gate), _08 (gauntlet_breach / baffle_se_breach)
      const compiled = compileTileTopology(
        resolveCardTopologyId(card),
        0,
        card.baseExits,
        resolveCardAceVariant(card)
      );
      for (const wall of compiled.walls) {
        if (!wall.linkedFeatureId) continue;
        const linked = authored.find((af) => af.linkedWallId === wall.linkedFeatureId);
        assert.ok(
          linked,
          `${card.id}: topology wall ${wall.id} (linkedFeatureId=${wall.linkedFeatureId}) must have matching authoredFeature.linkedWallId`
        );
        if (wall.defaultOpen === false) {
          assert.equal(
            linked.kind,
            'destructible_barricade',
            `${card.id}: defaultOpen=false wall ${wall.id} must link to a destructible_barricade so it is breachable`
          );
          assert.ok((linked.hp ?? 0) > 0, `${card.id}: breachable barricade must define positive hp`);
        } else {
          assert.equal(
            linked.kind,
            'choke_switch',
            `${card.id}: defaultOpen=true wall ${wall.id} must link to a choke_switch`
          );
        }
      }

      if (card.id.endsWith('_06')) {
        assert.ok(
          compiled.walls.some((w) => w.linkedFeatureId === 'toll_boom'),
          `${card.id}: _06 choke topology has toll_boom wall`
        );
        assert.ok(
          authored.some((af) => af.kind === 'choke_switch' && af.linkedWallId === 'toll_boom'),
          `${card.id}: _06 choke has choke_switch linked to toll_boom`
        );
      }

      if (card.id.endsWith('_07')) {
        assert.ok(
          compiled.walls.some((w) => w.linkedFeatureId === 'vault_gate'),
          `${card.id}: _07 vault topology has vault_gate wall`
        );
        assert.ok(
          authored.some((af) => af.kind === 'choke_switch' && af.linkedWallId === 'vault_gate'),
          `${card.id}: _07 vault has choke_switch linked to vault_gate`
        );
        const escapeGizmo = authored.find(
          (af) => af.kind === 'terrain_gizmo' && Boolean(af.targetOffset)
        );
        assert.ok(
          escapeGizmo && escapeGizmo.targetOffset,
          `${card.id}: _07 vault must include mandatory 1-way escape terrain_gizmo with targetOffset`
        );
        const landZ = escapeGizmo.z + escapeGizmo.targetOffset[1];
        assert.ok(
          landZ >= 18,
          `${card.id}: _07 vault 1-way escape gizmo must land past the throat on the South entry apron (got z=${landZ})`
        );
      }

      if (card.id.endsWith('_08')) {
        const breachWall = compiled.walls.find((w) => w.id === 'baffle_se_breach');
        assert.ok(breachWall, `${card.id}: _08 pit topology has baffle_se_breach`);
        assert.equal(breachWall.defaultOpen, false, `${card.id}: baffle_se_breach starts closed`);
        assert.equal(breachWall.linkedFeatureId, 'gauntlet_breach');
        assert.ok(
          authored.some(
            (af) => af.kind === 'destructible_barricade' && af.linkedWallId === 'gauntlet_breach'
          ),
          `${card.id}: _08 pit has destructible_barricade linked to gauntlet_breach`
        );
      }

      // (d) Specialist resolution & Placecraft badge parity across all 48 cards + shoe copies
      const resolved = resolveCardSpecialist(card.id);
      const resolvedCopy = resolveCardSpecialist(`${card.id}_a`);
      const withSpec = resolveCardSpecialistSpec(`${card.id}_b`);
      assert.ok(resolved, `${card.id}: resolves Card Specialist`);
      assert.deepEqual(resolvedCopy, resolved, `${card.id}_a: resolves shoe copy specialist`);
      assert.ok(withSpec && withSpec.spec.id === resolved.specialistId);
      assert.equal(
        summary.specialistBadge,
        resolved.displayName,
        `${card.id}: Placecraft specialistBadge matches resolved specialist displayName`
      );

      // (e) Subtitle-first Alistair & Cecil discovery cues across all 48 cards + strict guardrails
      const cue = resolveCardDiscoveryCue(`${card.id}_a`);
      assert.ok(cue, `${card.id}: has Alistair & Cecil discovery cue`);
      assert.equal(cue.category, 'tile_discovery');
      assert.equal(cue.priority, 'flavor');
      assert.equal(cue.cooldownSec, 40);
      assert.equal(cue.turns.length, 2);
      assert.equal(cue.turns[0].speaker, 'straight');
      assert.equal(cue.turns[1].speaker, 'chaos');
      const text = cue.turns.map((t) => t.text).join(' ');
      assert.ok(!/\d/.test(text), `${card.id}: discovery cue contains zero digits/balance numbers`);
      assert.ok(!/\b(percent|seconds?)\b/i.test(text), `${card.id}: discovery cue contains zero patchable units`);
      assert.ok(!/\b(he|she|his|her)\b/i.test(text), `${card.id}: discovery cue is strictly gender-neutral`);
      assert.ok(!/[*_]/.test(text), `${card.id}: discovery cue has no markdown formatting`);
      assert.ok(!/\bthe Captain\b(?!'s)/i.test(text), `${card.id}: never calls Grommak "the Captain"`);
      for (const re of forbiddenBossesByDeck[deckId]) {
        assert.ok(
          !re.test(text),
          `${card.id}: discovery cue must not leak another deck's boss (${re}) — strict Q3/Q4 deck isolation`
        );
      }
    }
  }

  assert.equal(totalCardsVerified, 48, 'All 48 cards across all 4 decks verified');
});

test('7. PRO-16 Pass 2 invariants: 5-6/12 chasm templates & topology-aware focal anchors', () => {
  // (a) Every deck has 5-6/12 base card templates with recessed -1.8u chasm_pit zones & walls
  for (const deckId of ALL_DECKS) {
    const cards = THEMED_DECK_CARDS[deckId];
    let chasmCardCount = 0;
    for (const card of cards) {
      const templateId = resolveCardTopologyId(card);
      const aceVariant = resolveCardAceVariant(card);
      const compiled = compileTileTopology(templateId, 0, card.baseExits, aceVariant);
      const hasChasmZone = compiled.zones.some((z) => z.kind === 'chasm_pit');
      const hasChasmWall = compiled.walls.some((w) => w.materialKind === 'chasm_pit');
      if (hasChasmZone || hasChasmWall) {
        assert.equal(
          hasChasmZone && hasChasmWall,
          true,
          `${card.id}: chasm_pit walls and zones must stay paired`
        );
        chasmCardCount++;
      }
    }
    assert.ok(
      chasmCardCount >= 5 && chasmCardCount <= 6,
      `${deckId}: expected 5-6/12 base card templates with chasm_pit (got ${chasmCardCount}/12)`
    );
  }

  // (b) Topology-aware centrepiece focal anchors break the uniform [-4.2, -4.2] NW stamp,
  //     avoid all walls/chasms/obstacles, and rotate cleanly with tile rotation
  const distinctRot0Spots = new Set<string>();
  let legacyNwStamps = 0;

  for (const deckId of ALL_DECKS) {
    for (const card of THEMED_DECK_CARDS[deckId]) {
      const spotsByRot: Array<readonly [number, number]> = [];
      for (let rot = 0; rot < 4; rot++) {
        const bundle = TileGenerator.buildTileFromCard(card, 1, -1, rot, 'pro16_test');
        const cp = bundle.tile.obstacles.find((o) => o.kind === 'centrepiece');
        assert.ok(cp, `${card.id} rot=${rot}: must place a topology-aware centrepiece`);
        assert.ok(bundle.compiledTopology, `${card.id} rot=${rot}: compiledTopology attached`);

        // Must stay strictly clear of MOVE walls and chasm_pit zones
        assert.equal(
          isLocalPointBlockedByTopology(
            bundle.compiledTopology,
            cp.x,
            cp.z,
            cp.radius + 0.5,
            TOPOLOGY_MASK.MOVE
          ),
          false,
          `${card.id} rot=${rot}: centrepiece (${cp.x},${cp.z}) overlaps topology wall/chasm`
        );
        for (const z of bundle.compiledTopology.zones) {
          if (z.kind === 'chasm_pit') {
            assert.equal(
              isPointInTopologyZone(z, cp.x, cp.z),
              false,
              `${card.id} rot=${rot}: centrepiece sits inside chasm_pit`
            );
          }
        }

        if (cp.x === -4.2 && cp.z === -4.2) legacyNwStamps++;
        if (rot === 0) distinctRot0Spots.add(`${cp.x},${cp.z}`);
        spotsByRot.push([cp.x, cp.z]);
      }

      // Rotating the tile through 0..3 must rotate the focal spot (never pinned to one fixed coordinate)
      const uniqueRotSpots = new Set(spotsByRot.map(([x, z]) => `${x},${z}`));
      assert.ok(
        uniqueRotSpots.size >= 3,
        `${card.id}: centrepiece focal anchor must rotate with tile rotation (got ${uniqueRotSpots.size} unique positions)`
      );
    }
  }

  assert.equal(legacyNwStamps, 0, 'Zero cards should use the hardcoded [-4.2, -4.2] NW stamp');
  assert.ok(
    distinctRot0Spots.size >= 8,
    `Expected >= 8 distinct topology-tailored focal anchor positions across templates at rot=0 (got ${distinctRot0Spots.size})`
  );
});
