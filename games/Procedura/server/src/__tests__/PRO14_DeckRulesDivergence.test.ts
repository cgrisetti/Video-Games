import test from 'node:test';
import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { CHILL_SLOW_MULT } from '../../../shared/balance/combat.js';
import { OBJECTIVE_TIMES } from '../../../shared/balance/pacing.js';
import {
  TILE_WORLD_SIZE,
  type CardinalDir,
  type DeckThemeId,
  type PlayerState,
  rotateExits,
  rotateLocalPoint,
} from '../../../shared/protocol.js';
import { THEMED_DECK_CARDS, getCardById } from '../../../shared/themedDecks.js';
import { planTileFeatures } from '../../../shared/tileFeatures.js';
import {
  DECK_TOPOLOGY_BIAS,
  DECK_TOPOLOGY_MUTATION_IDS,
  SUNKEN_TIDE_CYCLE_SEC,
  TOPOLOGY_BARNEY_INFLATED_RADIUS,
  TOPOLOGY_MASK,
  TOPOLOGY_SEAM_SAFE_LIMIT,
  TOPOLOGY_SLIPSTREAM_HASTE_MULT,
  TOPOLOGY_TILE_HALF,
  TOPOLOGY_WALL_MAX_HEIGHT,
  TOPOLOGY_WALL_MIN_HALF_WIDTH,
  TOPOLOGY_WALL_MIN_HEIGHT,
  compileTileTopology,
  getTopologyZoneSpeedMult,
  isLocalPointBlockedByTopology,
  isPointInTopologyZone,
  isSunkenHighTide,
  resolveCardAceVariant,
  resolveCardTopologyId,
  type CompiledTileTopology,
} from '../../../shared/tileTopology.js';
import {
  DECK_AMBUSH_CONFIG,
  DECK_BARRICADE_CONFIG,
  EventCardDeck,
} from '../EventCardDeck.js';
import { GameRoom } from '../GameRoom.js';
import { TileGenerator } from '../TileGenerator.js';
import {
  DECK_OBJECTIVE_TWISTS,
  computeDeckObjectiveReward,
  createObjectiveCountdown,
} from '../game/objectiveSystem.js';

const ALL_DECKS: readonly DeckThemeId[] = [
  'emerald_weald',
  'ironpeak_delve',
  'frostpeak_spire',
  'sunken_empire',
];
const ALL_DIRS: readonly CardinalDir[] = ['N', 'E', 'S', 'W'];

const FINE_GRID_SIZE = 32;
const FINE_CELL_SIZE = (TOPOLOGY_TILE_HALF * 2) / FINE_GRID_SIZE;

function fineCoordToIndex(lx: number, lz: number): { idx: number } {
  const gx = Math.max(0, Math.min(FINE_GRID_SIZE - 1, Math.floor((lx + TOPOLOGY_TILE_HALF) / FINE_CELL_SIZE)));
  const gz = Math.max(0, Math.min(FINE_GRID_SIZE - 1, Math.floor((lz + TOPOLOGY_TILE_HALF) / FINE_CELL_SIZE)));
  return { idx: gz * FINE_GRID_SIZE + gx };
}

function buildWalkableGrid(compiled: CompiledTileTopology, radius: number): Uint8Array {
  const walkable = new Uint8Array(FINE_GRID_SIZE * FINE_GRID_SIZE);
  for (let gz = 0; gz < FINE_GRID_SIZE; gz++) {
    const lz = -TOPOLOGY_TILE_HALF + (gz + 0.5) * FINE_CELL_SIZE;
    for (let gx = 0; gx < FINE_GRID_SIZE; gx++) {
      const lx = -TOPOLOGY_TILE_HALF + (gx + 0.5) * FINE_CELL_SIZE;
      walkable[gz * FINE_GRID_SIZE + gx] = isLocalPointBlockedByTopology(
        compiled,
        lx,
        lz,
        radius,
        TOPOLOGY_MASK.MOVE
      )
        ? 0
        : 1;
    }
  }
  return walkable;
}

function floodFill(walkable: Uint8Array, sx: number, sz: number): Uint8Array {
  const visited = new Uint8Array(FINE_GRID_SIZE * FINE_GRID_SIZE);
  const start = fineCoordToIndex(sx, sz);
  if (!walkable[start.idx]) return visited;
  const q = new Int32Array(FINE_GRID_SIZE * FINE_GRID_SIZE);
  let head = 0;
  let tail = 0;
  visited[start.idx] = 1;
  q[tail++] = start.idx;
  while (head < tail) {
    const cur = q[head++];
    const gx = cur % FINE_GRID_SIZE;
    const gz = (cur - gx) / FINE_GRID_SIZE;
    if (gx > 0 && walkable[cur - 1] && !visited[cur - 1]) {
      visited[cur - 1] = 1;
      q[tail++] = cur - 1;
    }
    if (gx + 1 < FINE_GRID_SIZE && walkable[cur + 1] && !visited[cur + 1]) {
      visited[cur + 1] = 1;
      q[tail++] = cur + 1;
    }
    if (gz > 0 && walkable[cur - FINE_GRID_SIZE] && !visited[cur - FINE_GRID_SIZE]) {
      visited[cur - FINE_GRID_SIZE] = 1;
      q[tail++] = cur - FINE_GRID_SIZE;
    }
    if (gz + 1 < FINE_GRID_SIZE && walkable[cur + FINE_GRID_SIZE] && !visited[cur + FINE_GRID_SIZE]) {
      visited[cur + FINE_GRID_SIZE] = 1;
      q[tail++] = cur + FINE_GRID_SIZE;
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

function createMockIo(): Server {
  return {
    to: () => ({ emit: () => undefined }),
    emit: () => undefined,
  } as unknown as Server;
}

function createMockSocket(id: string): Socket {
  return { id, join: () => undefined } as unknown as Socket;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function createLockedDeckRoom(code: string, deckId: DeckThemeId) {
  const room = new GameRoom(createMockIo(), code);
  const r = room as any;
  clearInterval(r.tickInterval);
  room.addPlayer(createMockSocket('h1'));
  room.addPlayer(createMockSocket('h2'));
  room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'garrik', ready: true });
  room.handleLobbyUpdate('h2', { team: 'cobalt', heroClass: 'lyra', ready: true });
  r.deckManager.lockDeck(deckId, 1337);
  r.syncActiveBossForDeck();
  r.phase = 'playing';
  r.setRoomPvpDamageEnabled(true);
  r.nextPatrolSec = 99999;
  r.nextWaystoneSeconds = 99999;
  r.fogSpreadTimer = 99999;
  r.enemies.clear();
  r.spawners.clear();
  for (const ip of r.players.values()) {
    if (ip.state.isBot) ip.state.extracted = true;
  }
  const h1 = r.players.get('h1').state as PlayerState;
  const h2 = r.players.get('h2').state as PlayerState;
  const card = getCardById(deckId, `${deckId}_05`)!;
  const bundle = TileGenerator.buildTileFromCard(card, 0, 1, 0, 'h1');
  bundle.tile.obstacles = [];
  r.mountBuiltTileBundle(bundle, false);
  const cx = 0;
  const cz = TILE_WORLD_SIZE;
  h1.x = cx - 4;
  h1.z = cz;
  h1.aimAngle = Math.PI / 2;
  h1.gold = 200;
  h2.x = cx + 4;
  h2.z = cz;
  h2.aimAngle = -Math.PI / 2;
  h2.gold = 200;
  return { room, r, h1, h2, cx, cz, tile: bundle.tile };
}

test('PRO-14.1: Ironpeak breach_plug wallMaterialMap fix & 2 deck-exclusive topology mutations per deck', () => {
  // Ironpeak primaryWallMaterial mapping fix
  const ironBias = DECK_TOPOLOGY_BIAS.ironpeak_delve;
  assert.equal(ironBias.primaryWallMaterial, 'breach_plug');
  assert.equal(
    ironBias.wallMaterialMap.hedge,
    'breach_plug',
    'Ironpeak wallMaterialMap must map hedge -> breach_plug so Ironpeak spawns breach walls'
  );
  assert.equal(ironBias.wallMaterialMap.breach_plug, 'breach_plug');

  // Every deck applies both of its 2 deck-exclusive topology mutations across its 12-card pool
  for (const deckId of ALL_DECKS) {
    const expectedPair = DECK_TOPOLOGY_MUTATION_IDS[deckId];
    assert.equal(expectedPair.length, 2, `${deckId} declares 2 deck-exclusive topology mutations`);
    const observed = new Set<string>();
    const cards = THEMED_DECK_CARDS[deckId];
    assert.equal(cards.length, 12, `${deckId} preserves 12-archetype Poker countability`);

    for (const card of cards) {
      const tplId = resolveCardTopologyId(card);
      const aceVar = resolveCardAceVariant(card);
      const plan = planTileFeatures(card);

      for (let rot = 0; rot < 4; rot++) {
        const openExits = rotateExits(card.baseExits, rot);
        const compiled = compileTileTopology(tplId, rot, openExits, aceVar, deckId);
        assert.equal(compiled.deckId, deckId);
        for (const m of compiled.deckMutations ?? []) observed.add(m);

        // Flat y = 0 & <= 2.2u interior wall cap & seam safety band
        for (const w of compiled.walls) {
          assert.ok(w.halfWidth >= TOPOLOGY_WALL_MIN_HALF_WIDTH);
          if (w.materialKind === 'chasm_pit') {
            assert.equal(w.height, 0);
            assert.equal(w.mask & (TOPOLOGY_MASK.PROJ | TOPOLOGY_MASK.LOS), 0);
          } else {
            assert.ok(w.height >= TOPOLOGY_WALL_MIN_HEIGHT && w.height <= TOPOLOGY_WALL_MAX_HEIGHT);
          }
          assert.ok(Math.max(Math.abs(w.ax), Math.abs(w.bx)) + w.halfWidth < TOPOLOGY_SEAM_SAFE_LIMIT);
          assert.ok(Math.max(Math.abs(w.az), Math.abs(w.bz)) + w.halfWidth < TOPOLOGY_SEAM_SAFE_LIMIT);
        }

        // Barney 1.02u inflated flood-fill: every open exit, safeAnchor, navGraph node, spawner, chest, shrine reachable
        const walkable = buildWalkableGrid(compiled, TOPOLOGY_BARNEY_INFLATED_RADIUS);
        const [sx, sz] = portalPoint(openExits[0]);
        const reachable = floodFill(walkable, sx, sz);
        for (const dir of openExits) {
          const [px, pz] = portalPoint(dir);
          assert.equal(reachable[fineCoordToIndex(px, pz).idx], 1, `${card.id}@${rot} exit ${dir} reachable`);
        }
        assert.equal(
          reachable[fineCoordToIndex(compiled.safeAnchor[0], compiled.safeAnchor[1]).idx],
          1,
          `${card.id}@${rot} safeAnchor reachable`
        );
        for (const node of compiled.navGraph.nodes) {
          assert.equal(
            reachable[fineCoordToIndex(node.x, node.z).idx],
            1,
            `${card.id}@${rot} navNode ${node.id} reachable`
          );
        }
        for (const [spX, spZ] of card.spawnerSlots) {
          const [rx, rz] = rotateLocalPoint(spX, spZ, rot);
          assert.equal(
            isLocalPointBlockedByTopology(compiled, rx, rz, TOPOLOGY_BARNEY_INFLATED_RADIUS, TOPOLOGY_MASK.MOVE),
            false,
            `${card.id}@${rot} spawner clear`
          );
        }
        const [chX, chZ] = rotateLocalPoint(card.chestOffset[0], card.chestOffset[1], rot);
        assert.equal(
          isLocalPointBlockedByTopology(compiled, chX, chZ, TOPOLOGY_BARNEY_INFLATED_RADIUS, TOPOLOGY_MASK.MOVE),
          false,
          `${card.id}@${rot} chest clear`
        );

        // Mist-Bridge forced exit carving works cleanly with deck mutations enabled
        const closedDirs = ALL_DIRS.filter((d) => !openExits.includes(d));
        if (closedDirs.length > 0) {
          const forced = compileTileTopology(tplId, rot, ALL_DIRS, aceVar, deckId);
          const fWalk = buildWalkableGrid(forced, TOPOLOGY_BARNEY_INFLATED_RADIUS);
          const fReach = floodFill(fWalk, 0, -29);
          for (const dir of ALL_DIRS) {
            const [px, pz] = portalPoint(dir);
            assert.equal(fReach[fineCoordToIndex(px, pz).idx], 1, `${card.id}@${rot} MistBridge ${dir} reachable`);
          }
        }
      }

      // Every deck-mutated linked wall has a matching planned feature
      const compiled0 = compileTileTopology(tplId, 0, card.baseExits, aceVar, deckId);
      for (const wall of compiled0.walls) {
        if (!wall.linkedFeatureId) continue;
        const linkedFeat = plan.features.find((f) => f.linkedWallId === wall.linkedFeatureId);
        assert.ok(
          linkedFeat,
          `${card.id}: linked wall ${wall.id} (${wall.linkedFeatureId}) must have a planned feature`
        );
      }
    }

    for (const mutId of expectedPair) {
      assert.ok(observed.has(mutId), `${deckId} must apply deck-exclusive mutation ${mutId}`);
    }
  }
});

test('PRO-14.2: Deck-specific topology runtime mechanics (Ironpeak breaches, Frostpeak crevasse/ice/gondola, Sunken tide/colonnade, Weald hedge/brush)', () => {
  // 1) Ironpeak: 3 workhorses spawn destructible breach_plug walls + magma-trough chasm_pit splits
  const ironWorkhorseBreaches = ['ironpeak_delve_01', 'ironpeak_delve_02', 'ironpeak_delve_03'].map((id) => {
    const card = getCardById('ironpeak_delve', id)!;
    const compiled = compileTileTopology(resolveCardTopologyId(card), 0, card.baseExits, undefined, 'ironpeak_delve');
    const breachWalls = compiled.walls.filter((w) => w.materialKind === 'breach_plug' && w.linkedFeatureId);
    const plan = planTileFeatures(card);
    const barricades = plan.features.filter((f) => f.kind === 'destructible_barricade' && f.linkedWallId);
    return { id, breachWalls, barricades };
  });
  for (const row of ironWorkhorseBreaches) {
    assert.ok(row.breachWalls.length >= 1, `${row.id} spawns extra destructible breach_plug wall`);
    assert.ok(row.barricades.length >= 1, `${row.id} plans matching destructible_barricade trigger`);
  }
  const ironCloister = compileTileTopology('promenade_cloister', 0, undefined, undefined, 'ironpeak_delve');
  assert.ok(
    ironCloister.walls.some((w) => w.materialKind === 'chasm_pit'),
    'Ironpeak promenade_cloister adds magma-trough chasm_pit split'
  );

  // 2) Frostpeak: wider glacial chasm_pit crevasse + ice_slide (+20%) + ice_sheet & gondola terrain_gizmo
  const baseCauseway = compileTileTopology('twin_causeway', 0);
  const frostCauseway = compileTileTopology('twin_causeway', 0, undefined, undefined, 'frostpeak_spire');
  const basePit = baseCauseway.walls.find((w) => w.id === 'causeway_south_pit')!;
  const frostPit = frostCauseway.walls.find((w) => w.id === 'causeway_south_pit')!;
  assert.ok(frostPit.halfWidth > basePit.halfWidth, 'Frostpeak widens glacial chasm_pit crevasse');
  assert.equal(
    getTopologyZoneSpeedMult(frostCauseway, -10, 0, 1, 0),
    TOPOLOGY_SLIPSTREAM_HASTE_MULT,
    'Frostpeak ice_slide lane grants positive-only +20% momentum'
  );
  const frost02Plan = planTileFeatures(getCardById('frostpeak_spire', 'frostpeak_spire_02')!);
  assert.ok(frost02Plan.features.some((f) => f.kind === 'ice_sheet'), 'Frostpeak _02 has ice_sheet slide lane');
  assert.ok(
    frost02Plan.features.some((f) => f.kind === 'terrain_gizmo' && f.variantTag === 'alpine_gondola_zip'),
    'Frostpeak _02 has terrain_gizmo gondola zip'
  );

  // 3) Sunken Empire: periodic high/low tide slow_mire strictly using canonical CHILL_SLOW_MULT = 0.72 + breakable colonnade sightline
  assert.equal(isSunkenHighTide(5), false, 'Low tide during first half of 30s cycle');
  assert.equal(isSunkenHighTide(20), true, 'High tide during second half of 30s cycle');
  assert.equal(isSunkenHighTide(5 + SUNKEN_TIDE_CYCLE_SEC), false);
  assert.equal(isSunkenHighTide(20 + SUNKEN_TIDE_CYCLE_SEC), true);
  const sunkenCloister = compileTileTopology('promenade_cloister', 0, undefined, undefined, 'sunken_empire');
  assert.equal(
    getTopologyZoneSpeedMult(sunkenCloister, 0, 0, 1, 0, false, false),
    1.0,
    'Sunken tidal slow_mire drains to 1.0x during low tide'
  );
  assert.equal(
    getTopologyZoneSpeedMult(sunkenCloister, 0, 0, 1, 0, false, true),
    CHILL_SLOW_MULT,
    'Sunken tidal slow_mire applies strictly canonical CHILL_SLOW_MULT (0.72) during high tide'
  );
  assert.equal(CHILL_SLOW_MULT, 0.72);

  // Smashing a Sunken breakable colonnade opens its linked sightline wall
  const { room, r, h1 } = createLockedDeckRoom('P14_SUNKEN_COL', 'sunken_empire');
  const sunkenCard = getCardById('sunken_empire', 'sunken_empire_01')!;
  const sBundle = TileGenerator.buildTileFromCard(sunkenCard, 1, 0, 0, 'h1');
  r.mountBuiltTileBundle(sBundle, false);
  const colFeat = sBundle.features.find((f) => f.kind === 'colonnade' && f.linkedWallId === 'sunken_colonnade_cloister');
  assert.ok(colFeat, 'Sunken _01 mounts breakable colonnade linked to sunken_colonnade_cloister');
  const sx = TILE_WORLD_SIZE + 10.5;
  const sz = 0;
  assert.equal(room.isPointWalkable(sx, sz, 0.55), false, 'Sunken colonnade sightline blocks before breaking');
  r.tileFeatureSystem.damageFeatureById(colFeat!.id, 160, h1);
  assert.equal(colFeat!.phase, 'spent');
  assert.equal(room.isPointWalkable(sx, sz, 0.55), true, 'Breaking Sunken colonnade opens sightline wall');
  room.destroy();

  // 4) Emerald Weald: dense glowcap_brush FoW hedge mazes
  const wealdSplit = compileTileTopology('split_hedge', 0, undefined, undefined, 'emerald_weald');
  assert.ok(
    wealdSplit.walls.some((w) => w.id === 'weald_hedge_spur_ne' && (w.mask & TOPOLOGY_MASK.LOS) !== 0),
    'Weald adds FoW-blocking hedge maze spur'
  );
  assert.ok(
    wealdSplit.zones.some((z) => z.kind === 'brush_cover'),
    'Weald adds brush_cover zones'
  );
  const weald02Plan = planTileFeatures(getCardById('emerald_weald', 'emerald_weald_02')!);
  assert.ok(
    weald02Plan.features.filter((f) => f.kind === 'glowcap_brush').length >= 2,
    'Weald adds dense glowcap_brush pockets onto hedge maze tiles'
  );
});

test('PRO-14.3: Divergent Gotcha Event Cards (ambush & barricade) mechanically diverge across all 4 decks', () => {
  // Metadata & spec uniqueness across all 4 decks
  assert.equal(new Set(ALL_DECKS.map((d) => DECK_AMBUSH_CONFIG[d].raiderAffix)).size, 4);
  assert.equal(new Set(ALL_DECKS.map((d) => DECK_AMBUSH_CONFIG[d].twistKind)).size, 4);
  assert.equal(new Set(ALL_DECKS.map((d) => DECK_BARRICADE_CONFIG[d].twistKind)).size, 4);
  assert.equal(new Set(ALL_DECKS.map((d) => EventCardDeck.getCardTemplate('ambush', d).description)).size, 4);
  assert.equal(new Set(ALL_DECKS.map((d) => EventCardDeck.getCardTemplate('barricade', d).description)).size, 4);

  // Test AMBUSH across all 4 decks
  for (const deckId of ALL_DECKS) {
    const { room, r, h1, h2 } = createLockedDeckRoom(`P14_AMB_${deckId}`, deckId);
    const ambushTpl = EventCardDeck.getCardTemplate('ambush', deckId);
    h1.cards = [{ id: `amb_${deckId}`, ...ambushTpl }];
    h2.concealed = true;
    h2.stealthTimer = 3.0;
    h2.rootTimer = 0;
    h2.armorShredTimer = 0;
    h2.activeBuffs.chilled = 0;
    const h2PreX = h2.x;
    const h2PreZ = h2.z;
    const h2PreGold = h2.gold;
    const h1PreGold = h1.gold;

    room.handlePlayCard('h1', { cardId: `amb_${deckId}` });

    const spawned = Array.from(r.enemies.values()) as any[];
    assert.equal(spawned.length, 3, `${deckId} ambush spawns 3 raiders`);
    const spec = DECK_AMBUSH_CONFIG[deckId];
    assert.deepEqual(
      spawned.map((e) => e.kind),
      [...spec.raiderKinds],
      `${deckId} ambush spawns deck-native raider roster`
    );
    assert.ok(
      spawned.every((e) => e.affix === spec.raiderAffix),
      `${deckId} ambush raiders carry native affix ${spec.raiderAffix}`
    );

    if (deckId === 'emerald_weald') {
      assert.equal(h2.concealed, false, 'Weald ambush flushes brush concealment');
      assert.equal(h2.stealthTimer, 0, 'Weald ambush strips stealth');
      assert.ok((h2.rootTimer ?? 0) >= 1.0, 'Weald ambush snares rival');
    } else if (deckId === 'ironpeak_delve') {
      assert.ok((h2.armorShredTimer ?? 0) >= 4.0, 'Ironpeak ambush sunders rival armor');
      assert.ok((h2.armorShredPct ?? 0) >= 0.15);
    } else if (deckId === 'frostpeak_spire') {
      assert.ok(h2.activeBuffs.chilled >= 3.0, 'Frostpeak ambush applies canonical 3s Chill (0.72x)');
    } else if (deckId === 'sunken_empire') {
      assert.ok(Math.hypot(h2.x - h2PreX, h2.z - h2PreZ) > 0.5, 'Sunken ambush undertow jolts rival');
      assert.ok(h2.gold < h2PreGold && h1.gold > h1PreGold, 'Sunken ambush skims unbanked gold');
    }
    room.destroy();
  }

  // Test BARRICADE across all 4 decks
  // 1) Ironpeak Scorch Bulkhead
  {
    const { room, r, h1, h2 } = createLockedDeckRoom('P14_BAR_IRON', 'ironpeak_delve');
    const barTpl = EventCardDeck.getCardTemplate('barricade', 'ironpeak_delve');
    h1.cards = [{ id: 'bar_iron', ...barTpl }];
    // Barricade spawns at h1.x - sin(aim)*2.2 = h1.x - 2.2
    const bx = h1.x - 2.2;
    const bz = h1.z;
    h2.x = bx + 1.5;
    h2.z = bz;
    const h2PreHp = h2.hp;
    r.spawnEnemy('orc', bx - 1.5, bz, null, undefined, true, { tier: 1 });
    const mob = Array.from(r.enemies.values())[0] as any;
    const mobPreHp = mob.hp;
    room.handlePlayCard('h1', { cardId: 'bar_iron' });
    assert.ok(mob.burning, 'Ironpeak barricade ignites nearby mob');
    assert.ok(mob.hp < mobPreHp, 'Ironpeak barricade scorches nearby mob');
    assert.ok(h2.hp < h2PreHp, 'Ironpeak barricade scorches nearby rival hero');
    room.destroy();
  }

  // 2) Frostpeak Chill Shatter Bulwark (canonical CHILL_SLOW_MULT = 0.72)
  {
    const { room, r, h1, h2 } = createLockedDeckRoom('P14_BAR_FROST', 'frostpeak_spire');
    const barTpl = EventCardDeck.getCardTemplate('barricade', 'frostpeak_spire');
    h1.cards = [{ id: 'bar_frost', ...barTpl }];
    const bx = h1.x - 2.2;
    const bz = h1.z;
    h2.x = bx + 2.0;
    h2.z = bz;
    h2.activeBuffs.chilled = 0;
    r.spawnEnemy('orc', bx - 2.0, bz, null, undefined, true, { tier: 1 });
    const mob = Array.from(r.enemies.values())[0] as any;
    room.handlePlayCard('h1', { cardId: 'bar_frost' });
    assert.ok(h2.activeBuffs.chilled >= 1.5, 'Frostpeak barricade chills nearby rival on impact');
    const mobPreShatterHp = mob.hp;
    h2.activeBuffs.chilled = 0;
    r.updateActiveEventBarricades(18.5);
    assert.ok(h2.activeBuffs.chilled >= 3.0, 'Frostpeak barricade shatter applies 3s canonical Chill');
    assert.ok(mob.hp < mobPreShatterHp, 'Frostpeak barricade shatter damages nearby mob');
    room.destroy();
  }

  // 3) Emerald Weald FoW Briar Wall
  {
    const { room, r, h1, h2 } = createLockedDeckRoom('P14_BAR_WEALD', 'emerald_weald');
    const barTpl = EventCardDeck.getCardTemplate('barricade', 'emerald_weald');
    h1.cards = [{ id: 'bar_weald', ...barTpl }];
    const bx = h1.x - 2.2;
    const bz = h1.z;
    h2.x = bx + 2.0;
    h2.z = bz;
    h2.rootTimer = 0;
    const brushPre = r.tileFeatureSystem.brushFeatures.length;
    room.handlePlayCard('h1', { cardId: 'bar_weald' });
    assert.equal(
      r.tileFeatureSystem.brushFeatures.length,
      brushPre + 1,
      'Emerald Weald barricade mounts temporary FoW Glowcap Brush stealth patch'
    );
    assert.ok((h2.rootTimer ?? 0) >= 0.8, 'Emerald Weald barricade roots close rival');
    // Move rival away and confirm h1 conceals inside the briar patch
    h2.x = bx + 20;
    h1.x = bx + 0.5;
    h1.z = bz;
    r.tileFeatureSystem.updateBrushConcealment(0.1);
    assert.equal(h1.concealed, true, 'Allied hero conceals inside Living Bramble FoW patch');
    r.updateActiveEventBarricades(18.5);
    assert.equal(
      r.tileFeatureSystem.brushFeatures.length,
      brushPre,
      'Temporary FoW brush cleans up on barricade expiry'
    );
    room.destroy();
  }

  // 4) Sunken Empire Knockback Pulse Sea-Gate
  {
    const { room, r, h1, h2 } = createLockedDeckRoom('P14_BAR_SUNKEN', 'sunken_empire');
    const barTpl = EventCardDeck.getCardTemplate('barricade', 'sunken_empire');
    h1.cards = [{ id: 'bar_sunken', ...barTpl }];
    const bx = h1.x - 2.2;
    const bz = h1.z;
    h2.x = bx + 2.0;
    h2.z = bz;
    h2.activeBuffs.chilled = 0;
    const preDist = Math.hypot(h2.x - bx, h2.z - bz);
    room.handlePlayCard('h1', { cardId: 'bar_sunken' });
    const postDist = Math.hypot(h2.x - bx, h2.z - bz);
    assert.ok(postDist > preDist + 1.5, 'Sunken barricade knockback pulse pushes rival outward');
    assert.ok(h2.activeBuffs.chilled >= 1.5, 'Sunken barricade pulse applies canonical Chill');
    room.destroy();
  }
});

test('PRO-14.4: Act 2 Global Objective Deck Twists preserve Q1 OBJECTIVE_TIMES [300, 450, 600] and diverge per deck', () => {
  // Q1 strict preservation
  assert.deepEqual([...OBJECTIVE_TIMES], [300, 450, 600], 'Q1 OBJECTIVE_TIMES must remain [300, 450, 600]');

  // All 4 decks define unique objective twists
  assert.equal(new Set(ALL_DECKS.map((d) => DECK_OBJECTIVE_TWISTS[d].id)).size, 4);

  for (const deckId of ALL_DECKS) {
    const { room, r, h1, tile } = createLockedDeckRoom(`P14_OBJ_${deckId}`, deckId);
    const obj = createObjectiveCountdown(`obj_${deckId}`, 'tax_carriage', tile, deckId);
    assert.equal(obj.deckTwistId, DECK_OBJECTIVE_TWISTS[deckId].id);
    assert.ok(obj.deckTwistLabel && obj.deckTwistSummary);

    obj.status = 'active';
    r.activeObjective = obj;
    r.objectiveTwistPulseTimer = 0.05;
    h1.x = obj.x + 2.0;
    h1.z = obj.z;
    h1.concealed = true;
    h1.stealthTimer = 3.0;
    h1.activeBuffs.chilled = 0;
    h1.activeBuffs.damage = 0;
    h1.activeBuffs.speed = 0;
    h1.activeBuffs.shield = 0;
    const preHp = h1.hp;
    const preX = h1.x;

    // Pulse the objective's deck-native tactical hazard aura
    r.tickActiveObjectiveDeckTwist(0.1);
    assert.ok(h1.hp < preHp, `${deckId} objective aura deals hazard tick to hero inside ring`);
    if (deckId === 'emerald_weald') {
      assert.equal(h1.concealed, false, 'Weald objective aura reveals stealth');
    } else if (deckId === 'frostpeak_spire') {
      assert.ok(h1.activeBuffs.chilled >= 1.8, 'Frostpeak objective aura applies canonical Chill');
    } else if (deckId === 'sunken_empire') {
      assert.ok(h1.x > preX + 0.5, 'Sunken objective aura shoves contenders');
      assert.ok(h1.activeBuffs.chilled >= 1.4, 'Sunken objective aura applies canonical Chill');
    }

    // Claim objective and verify deck-specific reward modifier
    const preGold = h1.gold;
    const expected = computeDeckObjectiveReward(deckId);
    r.damageActiveObjective(obj.maxHp, h1);
    assert.equal(r.activeObjective, null, 'Objective completes at 0 HP');
    assert.equal(h1.gold - preGold, expected.goldPerHero, `${deckId} pays expected gold (${expected.goldPerHero}g)`);
    assert.equal(h1.activeBuffs.damage, expected.damageBuffSec);
    assert.equal(h1.activeBuffs.speed, expected.speedBuffSec);
    assert.equal(h1.activeBuffs.shield, expected.shieldBuffSec);

    room.destroy();
  }
});
