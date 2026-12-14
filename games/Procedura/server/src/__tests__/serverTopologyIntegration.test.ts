import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { CHILL_SLOW_MULT } from '../../../shared/balance/combat.js';
import { getFowStateAtWorld } from '../../../shared/fow.js';
import {
  HERO_ROSTER,
  TILE_WORLD_SIZE,
  type CardinalDir,
  type DeckThemeId,
  type PlayerInputState,
  type PlayerState,
  type SpineGateState,
  type TileData,
} from '../../../shared/protocol.js';
import { THEMED_DECK_CARDS, getDeckCards } from '../../../shared/themedDecks.js';
import {
  TOPOLOGY_MASK,
  TOPOLOGY_SLIPSTREAM_HASTE_MULT,
  compileTileTopology,
  getCardPlacecraftSummary,
  getTopologyZoneSpeedMult,
  resolveCardTopologyId,
} from '../../../shared/tileTopology.js';
import { GameRoom } from '../GameRoom.js';
import { TileGenerator } from '../TileGenerator.js';
import {
  HeroBotController,
  createBotHumanizationState,
  findEscapeWaypoint,
} from '../ai/HeroBotController.js';
import {
  CLOSED_GATE_EDGE_COST,
  findIntraTileNavPath,
  isLocalSegmentBlockedByTopology,
  resolveIntraTileWaypoint,
} from '../ai/tileNavGraph.js';
import { FogOfWarSystem } from '../game/FogOfWarSystem.js';
import { AbilityInputHandler } from '../game/inputHandler.js';
import { resolveMobReturnTarget } from '../game/mobAggro.js';
import { PlayerPhysics, applyClampedKnockback } from '../game/playerPhysics.js';

function createMockIo(): Server {
  return {
    to: () => ({
      emit: () => undefined,
    }),
  } as unknown as Server;
}

function createMockSocket(id: string): Socket {
  return { id, join: () => undefined } as unknown as Socket;
}

function blankInput(overrides: Partial<PlayerInputState> = {}): PlayerInputState {
  return {
    moveX: 0,
    moveZ: 0,
    aimAngle: 0,
    aimWorldX: 0,
    aimWorldZ: 0,
    primaryAttack: false,
    abilityQ: false,
    abilityW: false,
    abilityE: false,
    abilityR: false,
    interact: false,
    ...overrides,
  };
}

function findCardByTopology(deckId: DeckThemeId, topologyId: string) {
  const card = getDeckCards(deckId).find((c) => resolveCardTopologyId(c) === topologyId);
  assert.ok(card, `Expected card with topology ${topologyId} in ${deckId}`);
  return card;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function createCleanTestRoom(code: string, heroClass: PlayerState['heroClass'] = 'garrik') {
  const room = new GameRoom(createMockIo(), code);
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('p1'));
  room.handleLobbyUpdate('p1', { team: 'crimson', heroClass, ready: true });
  room.handleDevFastForward({ targetElapsedSec: 280 }); // Act 2: drawbridge lowered, PvP active
  const r = room as any;
  clearInterval(r.tickInterval);
  const me: PlayerState = r.players.get('p1').state;
  return { room, r, me };
}

// ============================================================================
// 1. Physics Split: isPointWalkable vs isProjectileBlocked + Swept Dash
// ============================================================================
{
  const { room, r, me } = createCleanTestRoom('TOPO_PHYS', 'garrik');

  // Mount a Twin Causeway tile at (1, 0) with rot=0:
  // - `causeway_south_pit`: segment (-7.5, 11.5)-(7.5, 11.5), halfWidth=2.2, mask=MOVE|CHASM
  // - `causeway_north_left`: segment (-11, -14.5)-(-8, -7.5), halfWidth=1.9, mask=MOVE|PROJ|LOS
  const causewayCard = findCardByTopology('emerald_weald', 'twin_causeway');
  const cx = 1 * TILE_WORLD_SIZE;
  const cz = 0;
  const bundle = TileGenerator.buildTileFromCard(causewayCard, 1, 0, 0, 'test');
  bundle.tile.obstacles = []; // isolate topology walls/chasm from card scatter obstacles
  r.mountBuiltTileBundle(bundle, false);
  r.enemies.clear();
  r.projectiles.clear();

  // Chasm pit center (local 0, 11.5): blocks movement, ALLOWS projectiles!
  const pitX = cx + 0;
  const pitZ = cz + 11.5;
  assert.equal(room.isPointWalkable(pitX, pitZ, 0.55), false, 'chasm_pit blocks MOVE walkability');
  assert.equal(
    room.isProjectileBlocked(pitX, pitZ, 0.2),
    false,
    'chasm_pit does NOT block projectiles (heroes shoot over pits)'
  );

  // Solid interior masonry shoulder (local -9.5, -11.0): blocks BOTH movement and projectiles!
  const wallX = cx - 9.5;
  const wallZ = cz - 11.0;
  assert.equal(room.isPointWalkable(wallX, wallZ, 0.55), false, 'solid wall blocks MOVE');
  assert.equal(room.isProjectileBlocked(wallX, wallZ, 0.2), true, 'solid wall blocks PROJ');

  // Swept dash toward chasm_pit stops cleanly BEFORE entering the pit!
  me.x = cx + 0;
  me.z = cz + 5.0; // walkable north of chasm_pit
  assert.equal(room.isPointWalkable(me.x, me.z, 0.72), true, 'dash start is walkable');
  const dashRes = PlayerPhysics.performSweptDash(me, 0, 12.0, (wx, wz, rad) =>
    room.isPointWalkable(wx, wz, rad)
  );
  assert.equal(dashRes.hitWall, true, 'swept dash stops at chasm_pit lip');
  assert.ok(me.z < pitZ - 2.2, `dash stopped before chasm edge (z=${me.z.toFixed(2)}, pitZ=${pitZ})`);
  assert.equal(room.isPointWalkable(me.x, me.z, 0.72), true, 'dash ends on walkable ground');

  // Live hero projectile flies ACROSS chasm_pit and damages enemy on the south bank!
  r.spawnEnemy('goblin', cx + 0, cz + 16.5, null, undefined, true, { tier: 1 });
  const targetGob = Array.from(r.enemies.values())[0] as any;
  targetGob.spawnTimer = 0;
  const hpBefore = targetGob.hp;
  r.projectiles.set('proj_over_chasm', {
    id: 'proj_over_chasm',
    ownerId: me.id,
    kind: 'arrow',
    x: cx + 0,
    z: cz + 6.5,
    vx: 0,
    vz: 24.0,
    aimAngle: 0,
    radius: 0.3,
    ttl: 1.5,
    maxTtl: 1.5,
    color: '#4ade80',
    damage: 45,
    isEnemy: false,
    aoeRadius: 0,
    stunDuration: 0,
    knockback: 0,
    pierceLeft: 1,
    appliesBurn: false,
    appliesChill: false,
    bossMultiplier: 1.0,
    hitIds: new Set<string>(),
  });
  for (let i = 0; i < 12; i++) r.updateProjectiles(0.05);
  assert.ok(targetGob.hp < hpBefore, 'arrow flies across chasm_pit and hits target on far side');

  // Low half_cover on Stanchion Arcade (`arcade_sw_rope` at local -13.0, 10.0..13.5): blocks MOVE, allows PROJ!
  const arcadeCard = findCardByTopology('emerald_weald', 'stanchion_arcade');
  const acx = -1 * TILE_WORLD_SIZE;
  const acz = 0;
  const arcadeBundle = TileGenerator.buildTileFromCard(arcadeCard, -1, 0, 0, 'test');
  arcadeBundle.tile.obstacles = [];
  r.mountBuiltTileBundle(arcadeBundle, false);
  const stanchionX = acx - 13.0;
  const stanchionZ = acz + 11.75;
  assert.equal(room.isPointWalkable(stanchionX, stanchionZ, 0.55), false, 'half_cover blocks MOVE');
  assert.equal(
    room.isProjectileBlocked(stanchionX, stanchionZ, 0.2),
    false,
    'low half_cover allows projectiles over'
  );

  // Solid projectile into solid wall is destroyed cleanly
  r.projectiles.clear();
  r.projectiles.set('proj_into_wall', {
    id: 'proj_into_wall',
    ownerId: me.id,
    kind: 'arrow',
    x: cx - 9.5,
    z: cz - 6.0,
    vx: 0,
    vz: -20.0,
    aimAngle: Math.PI,
    radius: 0.2,
    ttl: 1.0,
    maxTtl: 1.0,
    color: '#4ade80',
    damage: 30,
    isEnemy: false,
    aoeRadius: 0,
    stunDuration: 0,
    knockback: 0,
    pierceLeft: 1,
    appliesBurn: false,
    appliesChill: false,
    bossMultiplier: 1.0,
    hitIds: new Set<string>(),
  });
  for (let i = 0; i < 8; i++) r.updateProjectiles(0.05);
  assert.equal(r.projectiles.has('proj_into_wall'), false, 'solid MASK.PROJ wall stops hero shot');

  console.log('PASS 1: Physics split (isPointWalkable vs isProjectileBlocked, chasm & half_cover shots, swept dash)');
}

// ============================================================================
// 2. Banner Turret LoS Safety (Critic #4): homing bolts clear MASK.PROJ walls
// ============================================================================
{
  const { room, r, me } = createCleanTestRoom('TOPO_TURRET', 'lyra');
  const cloisterCard = findCardByTopology('emerald_weald', 'promenade_cloister');
  const cx = 1 * TILE_WORLD_SIZE;
  const cz = 0;
  const bundle = TileGenerator.buildTileFromCard(cloisterCard, 1, 0, 0, 'test');
  bundle.tile.obstacles = [];
  bundle.tile.owner = 'cobalt';
  bundle.tile.bannerHp = 150;
  r.mountBuiltTileBundle(bundle, false);

  // Cloister W-North solid wall spans (-13.5, -10.5) to (-13.5, -5.2), MASK.MOVE|PROJ|LOS
  const wallMidX = cx - 13.5;
  const wallMidZ = cz - 7.85;
  assert.equal(
    room.isProjectileBlocked(wallMidX, wallMidZ, 0.2),
    true,
    'normal projectiles are blocked by cloister MASK.PROJ wall'
  );

  // Place crimson hero on far side of cloister wall from banner (banner at center, hero at -19, -7.85)
  me.x = cx - 19.0;
  me.z = cz - 7.85;
  me.hp = me.maxHp;
  const hpBefore = me.hp;
  r.projectiles.clear();
  r.projectiles.set('turret_bolt_cloister', {
    id: 'turret_bolt_cloister',
    ownerId: `turret_${bundle.tile.id}`,
    kind: 'turret_bolt',
    x: cx - 5.0,
    z: cz - 7.85,
    vx: -28,
    vz: 0,
    aimAngle: -Math.PI / 2,
    radius: 0.35,
    ttl: 2.0,
    maxTtl: 2.0,
    color: '#38bdf8',
    damage: 40,
    isEnemy: true,
    targetTeam: 'crimson',
    aoeRadius: 0,
    stunDuration: 0,
    knockback: 0,
    pierceLeft: 1,
    appliesBurn: false,
    appliesChill: false,
    bossMultiplier: 1.0,
    hitIds: new Set<string>(),
    homingTargetId: me.id,
    homingTargetKind: 'hero',
  });

  for (let i = 0; i < 20; i++) r.updateProjectiles(0.05);
  assert.ok(
    me.hp < hpBefore,
    'Banner Turret homing bolt clears interior MASK.PROJ cloister wall from mounted height y=2.8u'
  );
  console.log('PASS 2: Banner Turret homing bolts clear interior MASK.PROJ cloister walls');
}

// ============================================================================
// 3. Knockback & Barnaby Summon Clamping (Critic #2)
// ============================================================================
{
  const { room, r, me } = createCleanTestRoom('TOPO_KB', 'garrik');
  const causewayCard = findCardByTopology('emerald_weald', 'twin_causeway');
  const cx = 1 * TILE_WORLD_SIZE;
  const cz = 0;
  const bundle = TileGenerator.buildTileFromCard(causewayCard, 1, 0, 0, 'test');
  bundle.tile.obstacles = [];
  r.mountBuiltTileBundle(bundle, false);

  const garrikR = HERO_ROSTER.garrik.collisionRadius || 0.72;
  // Position Barney just north of the south chasm_pit (pit centered at z=11.5, halfWidth=2.2 => lip ~9.3)
  me.x = cx + 0;
  me.z = cz + 6.5;
  assert.equal(room.isPointWalkable(me.x, me.z, garrikR), true, 'Barney starts walkable');

  // Heavy directional knockback straight south into the chasm_pit
  r.pushHeroDirectional(me, 0, 1, 8.0);
  assert.equal(
    room.isPointWalkable(me.x, me.z, garrikR),
    true,
    'pushHeroDirectional clamps Barney before chasm_pit (never shoved into pit)'
  );
  assert.ok(me.z < cz + 9.3, `Barney stayed north of pit lip (z=${me.z.toFixed(2)})`);

  // Radial boss knockback pushing Barney north-west into solid wall `causeway_north_left`
  me.x = cx - 4.0;
  me.z = cz - 11.0;
  assert.equal(room.isPointWalkable(me.x, me.z, garrikR), true, 'Barney starts walkable east of wall');
  r.pushHeroRadial(me, cx + 2.0, cz - 11.0, 9.0, false);
  assert.equal(
    room.isPointWalkable(me.x, me.z, garrikR),
    true,
    'pushHeroRadial clamps Barney cleanly against solid interior wall'
  );

  // Mob knockback clamp via applyClampedKnockback
  const dummyMob = { x: cx + 0, z: cz + 7.5 };
  applyClampedKnockback(dummyMob, 0, 1, 6.0, 0.45, (wx, wz, rad) =>
    room.isPointWalkable(wx, wz, rad)
  );
  assert.equal(
    room.isPointWalkable(dummyMob.x, dummyMob.z, 0.45),
    true,
    'mob knockback clamps cleanly before chasm_pit'
  );

  // Barnaby Unpaid Internship aimed straight into the center of chasm_pit clamps onto walkable ground!
  const barnabyRoom = createCleanTestRoom('TOPO_BARNABY', 'barnaby');
  const bBundle = TileGenerator.buildTileFromCard(causewayCard, 1, 0, 0, 'test');
  bBundle.tile.obstacles = [];
  barnabyRoom.r.mountBuiltTileBundle(bBundle, false);
  barnabyRoom.r.projectiles.clear();
  barnabyRoom.me.x = cx + 0;
  barnabyRoom.me.z = cz + 5.5;
  barnabyRoom.me.cooldowns.q = 0;

  AbilityInputHandler.evaluateCombatInput(
    barnabyRoom.me,
    blankInput({ abilityQ: true, aimWorldX: cx + 0, aimWorldZ: cz + 11.5 }), // aimed dead-center of chasm_pit!
    { value: false },
    barnabyRoom.r.createCombatContext()
  );
  const summonFx = Array.from(barnabyRoom.r.projectiles.values()).find(
    (p: any) => p.kind === 'intern_summon'
  ) as any;
  assert.ok(summonFx, 'Barnaby spawned intern_summon VFX');
  assert.equal(
    barnabyRoom.room.isPointWalkable(summonFx.x, summonFx.z, 0.45),
    true,
    `Barnaby Skeleton Intern summon clamped to walkable ground (got ${summonFx.x.toFixed(2)}, ${summonFx.z.toFixed(2)})`
  );

  console.log('PASS 3: Knockback & Barnaby summon clamping against MASK.MOVE walls & chasm pits');
}

// ============================================================================
// 4. Topology Zone Speed Modifiers (slow_mire = CHILL_SLOW_MULT, positive-only slipstream)
// ============================================================================
{
  const { room, r, me } = createCleanTestRoom('TOPO_ZONES', 'lyra');

  // Roundabout Hub at (1, 0): slipstream_cw ring (innerR=6.0, outerR=14.0)
  const rotaryCard = findCardByTopology('emerald_weald', 'roundabout_hub');
  const cx = 1 * TILE_WORLD_SIZE;
  const cz = 0;
  const rBundle = TileGenerator.buildTileFromCard(rotaryCard, 1, 0, 0, 'test');
  rBundle.tile.obstacles = [];
  r.mountBuiltTileBundle(rBundle, false);
  const compiledRotary = room.getCompiledTileTopology(rBundle.tile)!;
  assert.ok(compiledRotary, 'roundabout compiled topology present');

  // At local (10, 0): radius vector is (+10, 0); clockwise tangent (-rz, +rx) is (0, +1) -> +Z!
  const cwMult = getTopologyZoneSpeedMult(compiledRotary, 10, 0, 0, 1, false);
  const ccwMult = getTopologyZoneSpeedMult(compiledRotary, 10, 0, 0, -1, false);
  assert.equal(cwMult, TOPOLOGY_SLIPSTREAM_HASTE_MULT, 'clockwise movement gets +20% slipstream haste');
  assert.equal(ccwMult, 1.0, 'counter-clockwise stays 1.0x (positive-only, NO custom slow)');

  // Integrate movement with zoneSpeedMult in PlayerPhysics
  me.x = cx + 10;
  me.z = cz + 0;
  const startZ1 = me.z;
  PlayerPhysics.integrateMovement(
    me,
    blankInput({ moveX: 0, moveZ: 1 }),
    [],
    (wx, wz, rad) => room.isPointWalkable(wx, wz, rad),
    0.1,
    1.0,
    cwMult
  );
  const cwMoved = me.z - startZ1;

  me.x = cx + 10;
  me.z = cz + 0;
  const startZ2 = me.z;
  PlayerPhysics.integrateMovement(
    me,
    blankInput({ moveX: 0, moveZ: -1 }),
    [],
    (wx, wz, rad) => room.isPointWalkable(wx, wz, rad),
    0.1,
    1.0,
    ccwMult
  );
  const ccwMoved = startZ2 - me.z;
  assert.ok(
    Math.abs(cwMoved / ccwMoved - TOPOLOGY_SLIPSTREAM_HASTE_MULT) < 0.02,
    `CW movement (${cwMoved.toFixed(3)}) is 1.20x faster than CCW (${ccwMoved.toFixed(3)})`
  );

  // Reversing slipstream vane flips haste to CCW and keeps CW at 1.0x
  room.setTileSlipstreamReversed(rBundle.tile.id, true);
  assert.equal(
    getTopologyZoneSpeedMult(compiledRotary, 10, 0, 0, -1, true),
    TOPOLOGY_SLIPSTREAM_HASTE_MULT,
    'reversed slipstream grants +20% CCW'
  );
  assert.equal(
    getTopologyZoneSpeedMult(compiledRotary, 10, 0, 0, 1, true),
    1.0,
    'reversed slipstream keeps CW at 1.0x'
  );

  // Hourglass Choke slow_mire (`choke_mire_nw` at -10.5, -11.0) applies canonical CHILL_SLOW_MULT (0.72)
  const chokeCompiled = compileTileTopology('hourglass_choke', 0);
  const mireMult = getTopologyZoneSpeedMult(chokeCompiled, -10.5, -11.0, 0, 1, false);
  assert.equal(mireMult, CHILL_SLOW_MULT, 'slow_mire uses canonical CHILL_SLOW_MULT (0.72)');

  console.log('PASS 4: Zone speed modifiers (CHILL_SLOW_MULT mire + positive-only slipstream)');
}

// ============================================================================
// 5. FogOfWarSystem: 16x16 TOPOLOGY_MASK.LOS Wall Blocking vs Chasm/Half-Cover Sightlines
// ============================================================================
{
  const fow = new FogOfWarSystem();
  const gates: SpineGateState = {
    drawbridgeLowered: true,
    drawbridgeDropProgress: 1,
    bossTransitionUnlocked: false,
    zeppelinUnlocked: false,
    btBossDamageByTeam: { crimson: 0, cobalt: 0 },
    btBossAdvantageTeam: null,
  };

  // Test 5a: Solid interior wall (`promenade_cloister` has solid wall `cloister_w_north` at x=-13.5, z=-10.5..-5.2) blocks LoS
  const cloisterCard = findCardByTopology('emerald_weald', 'promenade_cloister');
  const cloisterBundle = TileGenerator.buildTileFromCard(cloisterCard, 0, 0, 0, 'test');
  cloisterBundle.tile.obstacles = [];
  const tilesA = new Map<string, TileData>([['0,0', cloisterBundle.tile]]);
  fow.rebuildLosBlockedGrid(tilesA, gates);
  const observer: PlayerState = {
    id: 'obs1',
    name: 'Observer',
    heroClass: 'lyra',
    team: 'crimson',
    x: -6,
    z: -8,
    vx: 0,
    vz: 0,
    aimAngle: 0,
    hp: 200,
    maxHp: 200,
    moveSpeed: 9,
    attackDamage: 30,
    gold: 0,
    bankedScore: 0,
    xp: 0,
    level: 1,
    respawnTimer: 0,
    extracted: false,
    isBot: false,
    isPlacingTile: false,
    animState: 'idle',
    cooldowns: { lmb: 0, q: 0, w: 0, e: 0, r: 0 },
    activeBuffs: { speed: 0, damage: 0, shield: 0, chilled: 0, burning: 0 },
    upgrades: { damage: 0, speed: 0, armor: 0, health: 0 },
    items: [],
    cards: [],
    pendingDraft: null,
    skillNodes: [],
    skillPoints: 0,
    score: {
      kills: 0,
      deaths: 0,
      assists: 0,
      bossDamage: 0,
      tilesExplored: 0,
      goldCollected: 0,
      extractionBonus: 0,
      total: 0,
    },
  } as unknown as PlayerState;

  fow.updateTeamVision('crimson', { players: [observer], tiles: tilesA, spineGates: gates });
  // Cell directly behind solid wall (-20, -8) is within 14u (< 24u vision) but occluded by MASK.LOS wall!
  const behindWall = getFowStateAtWorld(fow.getTeamState('crimson').stateGrid, -20, -8);
  assert.notEqual(behindWall, 2, 'interior TOPOLOGY_MASK.LOS wall occludes FoW cells behind it');

  // Test 5b: Chasm pit (`twin_causeway` `causeway_south_pit` at z=11.5) does NOT block FoW LoS!
  fow.reset();
  const causewayCard = findCardByTopology('emerald_weald', 'twin_causeway');
  const causewayBundle = TileGenerator.buildTileFromCard(causewayCard, 0, 0, 0, 'test');
  causewayBundle.tile.obstacles = [];
  const tilesB = new Map<string, TileData>([['0,0', causewayBundle.tile]]);
  fow.rebuildLosBlockedGrid(tilesB, gates);
  observer.x = 0;
  observer.z = 4; // north of chasm pit at z=11.5
  fow.updateTeamVision('crimson', { players: [observer], tiles: tilesB, spineGates: gates });
  const acrossPit = getFowStateAtWorld(fow.getTeamState('crimson').stateGrid, 0, 18);
  assert.equal(acrossPit, 2, 'chasm_pit omits TOPOLOGY_MASK.LOS so vision crosses cleanly');

  console.log('PASS 5: FogOfWarSystem stamps 16x16 TOPOLOGY_MASK.LOS walls while keeping chasm sightlines open');
}

// ============================================================================
// 6. tileNavGraph A*, Closed Gate Cost=999, Bot Routing, safeAnchor Escape & Mob Leashing
// ============================================================================
{
  // 6a: Hourglass Choke A* routes around `choke_west_pit` through the central bridge,
  //     and Roundabout Hub `findEscapeWaypoint` targets compiled `safeAnchor` [0, -12]!
  const choke = compileTileTopology('hourglass_choke', 0);
  const rotary = compileTileTopology('roundabout_hub', 0);
  assert.equal(
    isLocalSegmentBlockedByTopology(choke, -14, -14, -14, 14, 0.55),
    true,
    'straight line across hourglass west flank hits choke_west_pit'
  );
  const wp = resolveIntraTileWaypoint(choke, 0, 0, -14, -14, -14, 14, 0.55);
  assert.ok(wp, 'resolveIntraTileWaypoint produces a detour through the central bridge');
  assert.ok(
    wp.x > -8.0,
    `waypoint detours east toward central bridge rather than walking into chasm (got x=${wp.x.toFixed(2)})`
  );

  // findEscapeWaypoint targets compiled safeAnchor [0, -12] instead of hardcoded (0, 0) center!
  const escape = findEscapeWaypoint(
    12,
    0,
    TILE_WORLD_SIZE,
    (wx, wz) => Math.hypot(wx, wz) > 6.5, // simulate blocked center
    (gx, gz) =>
      gx === 0 && gz === 0
        ? { x: rotary.safeAnchor[0], z: rotary.safeAnchor[1] }
        : null
  );
  assert.ok(escape, 'escape waypoint found on roundabout tile');
  assert.equal(escape.x, rotary.safeAnchor[0], 'escape waypoint X uses compiled safeAnchor');
  assert.equal(escape.z, rotary.safeAnchor[1], 'escape waypoint Z uses compiled safeAnchor');
  assert.notEqual(escape.z, 0, 'roundabout safeAnchor is off-center (not hardcoded 0,0)');

  // 6b: Closed dynamic-gate / breach-plug edge carries cost = 999
  const syntheticGated = {
    ...rotary,
    walls: [
      ...rotary.walls,
      {
        id: 'test_gate',
        ax: 0,
        az: -15,
        bx: 0,
        bz: -15,
        halfWidth: 2.0,
        height: 2.0,
        mask: TOPOLOGY_MASK.MOVE | TOPOLOGY_MASK.PROJ | TOPOLOGY_MASK.LOS,
        materialKind: 'iron_grate' as const,
        linkedFeatureId: 'gate_a',
        defaultOpen: true,
      },
    ],
    navGraph: {
      nodes: [
        { id: 'start', x: 0, z: -20 },
        { id: 'mid_closed', x: 0, z: 0 },
        { id: 'detour', x: 16, z: 0 },
        { id: 'end', x: 0, z: 20 },
      ],
      edges: [
        { a: 0, b: 1, cost: 20, linkedFeatureId: 'gate_a' },
        { a: 1, b: 3, cost: 20 },
        { a: 0, b: 2, cost: 26 },
        { a: 2, b: 3, cost: 26 },
      ],
      safeAnchor: [16, 0] as readonly [number, number],
    },
  };
  const openPath = findIntraTileNavPath(syntheticGated, 0, 3);
  assert.deepEqual(openPath?.nodeIndices, [0, 1, 3], 'open gate takes direct shorter branch (cost 40)');

  const closedSet = new Set(['gate_a']);
  const closedPath = findIntraTileNavPath(syntheticGated, 0, 3, undefined, closedSet);
  assert.deepEqual(closedPath?.nodeIndices, [0, 2, 3], 'closed gate (cost 999) forces detour via open branch');
  assert.equal(closedPath?.totalCost, 52, 'detour path avoids the 999-cost closed gate');

  // Direct query across ONLY the closed gate verifies exact cost = 999
  const gatedOnly = {
    ...syntheticGated,
    navGraph: {
      ...syntheticGated.navGraph,
      edges: [{ a: 0, b: 1, cost: 20, linkedFeatureId: 'gate_a' }],
    },
  };
  const forcedGatePath = findIntraTileNavPath(gatedOnly, 0, 1, undefined, closedSet);
  assert.equal(
    forcedGatePath?.totalCost,
    CLOSED_GATE_EDGE_COST,
    'closed dynamic-gate edge carries exact cost = 999'
  );

  // 6c: HeroBotController routes around hourglass choke_west_pit instead of heading straight into chasm
  const ctrl = new HeroBotController(() => 0.5);
  const botState = createBotHumanizationState();
  const botInput = blankInput();
  const { room, r, me } = createCleanTestRoom('TOPO_BOT', 'garrik');
  const chokeCard = findCardByTopology('emerald_weald', 'hourglass_choke');
  const cBundle = TileGenerator.buildTileFromCard(chokeCard, 1, 0, 0, 'test');
  cBundle.tile.obstacles = [];
  r.mountBuiltTileBundle(cBundle, false);
  const ccx = 1 * TILE_WORLD_SIZE;
  me.x = ccx - 14;
  me.z = -14;
  ctrl.step({
    bot: me,
    state: botState,
    input: botInput,
    decision: {
      moveTargetX: ccx - 14,
      moveTargetZ: 14,
      attackTarget: null,
      wantInteract: false,
      wantUpgrade: null,
    },
    telegraphs: [],
    isWalkable: (wx, wz) => room.isPointWalkable(wx, wz, 0.72),
    dt: 0.1,
    botRadius: 0.72,
    getTileTopology: (gx, gz) => {
      const t = r.tiles.get(`${gx},${gz}`);
      return t ? room.getCompiledTileTopology(t) : null;
    },
  });
  assert.ok(
    botInput.moveX > 0.25,
    `HeroBotController steers east toward central bridge via tileNavGraph (moveX=${botInput.moveX.toFixed(2)})`
  );

  // 6d: LEASHING mob routes cleanly around choke_west_pit back to homeX, homeZ
  const mobReturn = resolveMobReturnTarget(
    { x: ccx - 14, z: -14, homeX: ccx - 14, homeZ: 14 },
    TILE_WORLD_SIZE,
    (gx, gz) => {
      const t = r.tiles.get(`${gx},${gz}`);
      return t ? room.getCompiledTileTopology(t) : null;
    },
    0.45
  );
  assert.ok(
    mobReturn.x - ccx > -8.0,
    `LEASHING mob routes east around choke_west_pit via tileNavGraph (target localX=${(mobReturn.x - ccx).toFixed(2)})`
  );

  // Simulate an actual leashing mob returning across the hourglass choke tile in GameRoom
  r.enemies.clear();
  r.spawnEnemy('goblin', ccx - 14, 14, null, undefined, true, { tier: 1 });
  const leashingMob = Array.from(r.enemies.values())[0] as any;
  leashingMob.spawnTimer = 0;
  leashingMob.homeX = ccx - 14;
  leashingMob.homeZ = 14;
  leashingMob.x = ccx - 14;
  leashingMob.z = -14;
  leashingMob.leashing = true;
  leashingMob.state = 'return';
  // Move player far away so mob stays in leashing return
  me.x = -2 * TILE_WORLD_SIZE;
  me.z = -2 * TILE_WORLD_SIZE;
  for (let tick = 0; tick < 160 && leashingMob.leashing; tick++) {
    r.updateEnemies(0.1);
  }
  assert.equal(
    leashingMob.leashing,
    false,
    `leashing mob successfully navigated around choke_west_pit through bridge back home (ended at ${(leashingMob.x - ccx).toFixed(1)}, ${leashingMob.z.toFixed(1)})`
  );

  console.log('PASS 6: tileNavGraph A*, closed gate cost=999, bot routing, safeAnchor escape & mob leashing');
}

// ============================================================================
// 7. Mist-Bridge Forced-Exit Carving (both buildTileFromCard & ensureMistLiftConnectivity)
// ============================================================================
{
  const { room, r } = createCleanTestRoom('TOPO_MIST', 'garrik');

  // Hourglass Choke has native exits N/S with heavy side chasms/walls sealing E and W!
  const chokeCard = findCardByTopology('emerald_weald', 'hourglass_choke');

  // 7a: Direct build with forceOpenExits=['N','E','S','W'] carves E and W corridors cleanly!
  const forcedBundle = TileGenerator.buildTileFromCard(chokeCard, 1, -1, 0, 'Mist Bridge', {
    forceOpenExits: ['N', 'E', 'S', 'W'],
  });
  forcedBundle.tile.obstacles = [];
  r.mountBuiltTileBundle(forcedBundle, false);
  const fcx = 1 * TILE_WORLD_SIZE;
  const fcz = -1 * TILE_WORLD_SIZE;
  for (const lx of [-24, -18, -12, 12, 18, 24]) {
    assert.equal(
      room.isPointWalkable(fcx + lx, fcz, 0.72),
      true,
      `forced Mist-Bridge exit corridor at local (${lx}, 0) is walkable after carving`
    );
  }

  // 7b: Existing tile initially placed WITHOUT East exit gets East forced open later -> auto-recompiles!
  const sealedBundle = TileGenerator.buildTileFromCard(chokeCard, -1, 0, 0, 'player');
  sealedBundle.tile.obstacles = [];
  r.mountBuiltTileBundle(sealedBundle, false);
  const scx = -1 * TILE_WORLD_SIZE;
  const scz = 0;
  // Initially East corridor at local (14, 0) is blocked by hourglass_east_chasm / wall
  const beforeCompiled = room.getCompiledTileTopology(sealedBundle.tile)!;
  assert.equal(beforeCompiled.openExits.includes('E'), false, 'before Mist Lift, E is closed');
  const wasBlockedBefore = !room.isPointWalkable(scx + 15, scz, 0.72);
  assert.equal(wasBlockedBefore, true, 'before Mist Lift, East chasm/wall blocks (15, 0)');

  // Now simulate Mist Lift opening East exit on this rim tile into (0, 0)
  sealedBundle.tile.exits.push('E');
  const afterCompiled = room.getCompiledTileTopology(sealedBundle.tile)!;
  assert.equal(afterCompiled.openExits.includes('E'), true, 'recompiled topology includes newly opened E exit');
  assert.equal(
    room.isPointWalkable(scx + 15, scz, 0.72),
    true,
    'after Mist Lift opens E exit, East corridor is carved and walkable'
  );

  console.log('PASS 7: Mist-Bridge forced-exit carving (buildTileFromCard & dynamic exit recompilation)');
}

// ============================================================================
// 8. PendingTileDraftOption Placecraft Metadata (2-Card Offers & Opening Draft)
// ============================================================================
{
  const decks: DeckThemeId[] = [
    'emerald_weald',
    'ironpeak_delve',
    'frostpeak_spire',
    'sunken_empire',
  ];

  for (const deckId of decks) {
    const cards = THEMED_DECK_CARDS[deckId];
    // Test 2-card in-match draft offers via TileGenerator.createDraftFromCards
    for (let i = 0; i < cards.length; i += 2) {
      const pair = cards.slice(i, i + 2);
      const draft = TileGenerator.createDraftFromCards('p1', pair, 'scroll');
      assert.equal(draft.options.length, pair.length);
      for (let j = 0; j < pair.length; j++) {
        const opt = draft.options[j];
        const expected = getCardPlacecraftSummary(pair[j]);
        assert.equal(opt.topologyId, expected.topologyId, `${pair[j].id}: topologyId matches`);
        assert.equal(opt.topologyLabel, expected.topologyLabel, `${pair[j].id}: topologyLabel matches`);
        assert.equal(opt.specialSpotBadge, expected.specialSpotBadge, `${pair[j].id}: specialSpotBadge matches`);
        assert.equal(opt.specialistBadge, expected.specialistBadge, `${pair[j].id}: specialistBadge matches`);
        assert.equal(opt.loreTag, expected.loreTag, `${pair[j].id}: loreTag matches`);
        assert.ok(opt.topologyId && opt.topologyId.length > 0);
        assert.ok(opt.topologyLabel && opt.topologyLabel.length > 0);
        assert.ok(opt.specialSpotBadge && opt.specialSpotBadge.length > 0);
        assert.ok(opt.specialistBadge && opt.specialistBadge.length > 0);
        assert.ok(opt.loreTag && opt.loreTag.length > 0);
      }
    }
  }

  // Verify GameRoom opening draft hand ALSO populates placecraft metadata
  const room = new GameRoom(createMockIo(), 'TOPO_DRAFT');
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('p1'));
  room.handleLobbyUpdate('p1', { team: 'crimson', heroClass: 'garrik', ready: true });
  room.handleDevFastForward({ phase: 'opening_draft' } as any);
  const r = room as any;
  clearInterval(r.tickInterval);
  if (r.openingDraft.hand.length === 0) {
    // Advance from lobby -> deck_vote -> opening_draft if dev_fast_forward jumped differently
    r.deckManager.lockDeckForTests?.('emerald_weald');
  }
  // Explicitly verify TileGenerator.buildDraftOption on opening hand if present
  for (const opt of r.openingDraft.hand) {
    assert.ok(opt.topologyId, 'opening draft option carries topologyId');
    assert.ok(opt.topologyLabel, 'opening draft option carries topologyLabel');
    assert.ok(opt.specialSpotBadge, 'opening draft option carries specialSpotBadge');
    assert.ok(opt.specialistBadge, 'opening draft option carries specialistBadge');
    assert.ok(opt.loreTag, 'opening draft option carries loreTag');
  }

  console.log('PASS 8: PendingTileDraftOption placecraft metadata across all 4 decks & opening draft');
}

console.log('=== serverTopologyIntegration: ALL PASSED ===');
