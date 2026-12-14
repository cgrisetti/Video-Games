import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { CHILL_SLOW_MULT } from '../../../shared/balance/combat.js';
import {
  EMERALD_WEALD_CARD_SPECIALISTS,
  EMERALD_WEALD_DISCOVERY_CUES,
  SPECIAL_ENEMY_SPECS,
  resolveCardSpecialistSpec,
} from '../../../shared/decks/specialEnemies.js';
import { getFowStateAtWorld } from '../../../shared/fow.js';
import type { NarratorCuePacket } from '../../../shared/narratorTypes.js';
import {
  TILE_WORLD_SIZE,
  type PlayerState,
  type SpineGateState,
  type TileData,
} from '../../../shared/protocol.js';
import { getCardById, getDeckCards } from '../../../shared/themedDecks.js';
import { TILE_FEATURE_CONFIG as C } from '../../../shared/tileFeatures.js';
import {
  TOPOLOGY_SLIPSTREAM_HASTE_MULT,
  compileTileTopology,
  getTopologyZoneSpeedMult,
} from '../../../shared/tileTopology.js';
import { GameRoom } from '../GameRoom.js';
import { TileGenerator } from '../TileGenerator.js';
import { ENEMY_CONFIGS } from '../game/enemyPackAI.js';
import { selectAggroTarget } from '../game/mobAggro.js';
import { serializeEnemiesForSnapshot } from '../game/snapshotBuilder.js';
import {
  resolveSpecialistSpawnStats,
  stepSpecialistBehavior,
} from '../game/specialEnemyAI.js';
import { TILE_TIERS } from '../../../shared/balance/pve.js';
import { NarratorDirector, type NarratorHero } from '../narrator/NarratorDirector.js';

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
function createWealdRoom(code: string) {
  const room = new GameRoom(createMockIo(), code);
  const r = room as any;
  clearInterval(r.tickInterval);
  room.addPlayer(createMockSocket('h1'));
  room.addPlayer(createMockSocket('h2'));
  room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'garrik', ready: true });
  room.handleLobbyUpdate('h2', { team: 'cobalt', heroClass: 'lyra', ready: true });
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
  return { room, r, h1, h2 };
}

function mountCard(r: any, cardId: string, gx = 1, gz = 0, rot = 0) {
  const card = getCardById('emerald_weald', cardId);
  assert.ok(card, `card ${cardId} must exist in emerald_weald`);
  const bundle = TileGenerator.buildTileFromCard(card, gx, gz, rot, 'h1');
  r.mountBuiltTileBundle(bundle, false);
  return {
    bundle,
    cx: gx * TILE_WORLD_SIZE,
    cz: gz * TILE_WORLD_SIZE,
  };
}

console.log('--- Running Wave B Emerald Weald Server Gameplay Tests ---');

// =============================================================================
// 1. TileGenerator: specialSpotLabel, specialistLabel & Wave B feature metadata
// =============================================================================
{
  const wealdCards = getDeckCards('emerald_weald');
  assert.equal(wealdCards.length, 12, 'emerald_weald has 12 canonical archetypes');
  for (const card of wealdCards) {
    const bundle = TileGenerator.buildTileFromCard(card, 1, 0, 1, 'tester');
    assert.ok(bundle.tile.specialSpotLabel && bundle.tile.specialSpotLabel.length > 0, `${card.id}: specialSpotLabel set`);
    assert.ok(bundle.tile.specialistLabel && bundle.tile.specialistLabel.length > 0, `${card.id}: specialistLabel set`);
    const spec = EMERALD_WEALD_CARD_SPECIALISTS[card.id];
    assert.equal(bundle.tile.specialistLabel, spec.displayName, `${card.id}: specialistLabel matches named specialist`);

    const gizmos = bundle.features.filter((f) => f.kind === 'terrain_gizmo');
    for (const gz of gizmos) {
      assert.equal(typeof gz.targetX, 'number', `${card.id}: terrain_gizmo has rotated targetX`);
      assert.equal(typeof gz.targetZ, 'number', `${card.id}: terrain_gizmo has rotated targetZ`);
    }
    const barricades = bundle.features.filter((f) => f.kind === 'destructible_barricade');
    for (const b of barricades) {
      assert.equal(b.hp, C.barricadeHp, `${card.id}: barricade has 180 HP`);
      assert.equal(b.maxHp, C.barricadeHp);
      assert.ok(b.linkedWallId, `${card.id}: barricade links to wall`);
    }
  }
  console.log('  ok  1. TileGenerator placecraft labels & rotated Wave B feature metadata');
}

// =============================================================================
// 2. choke_switch: Toll-Boom slam, push+stun, Duo Highlight, Vault one-time bullion, Collapse auto-unlock
// =============================================================================
{
  const { room, r, h1, h2 } = createWealdRoom('WB_CHOKE');
  const { bundle, cx, cz } = mountCard(r, 'emerald_weald_06', 1, 0, 0);
  bundle.tile.obstacles = [];
  r.spawners.clear();

  const boomSwitch = bundle.features.find((f) => f.kind === 'choke_switch')!;
  assert.equal(boomSwitch.linkedWallId, 'toll_boom');

  // Bridge throat (local 0, 0) starts OPEN
  assert.equal(room.isPointWalkable(cx, cz, 0.55), true, 'toll_boom starts open');

  // Place cobalt rival hero and a goblin right inside the bridge choke
  h1.x = boomSwitch.x - 1.0;
  h1.z = boomSwitch.z;
  h2.x = cx;
  h2.z = cz;
  h2.rootTimer = 0;
  h2.activeBuffs.chilled = 0;
  r.spawnEnemy('goblin', cx + 0.5, cz, null, undefined, true, { tier: 1 });
  const mob = Array.from(r.enemies.values())[0] as any;
  mob.spawnTimer = 0;

  // Trigger via [F] interact
  const interacted = room.handleInteractFeature('h1');
  assert.equal(interacted, true, '[F] triggers nearby choke_switch');
  assert.equal(boomSwitch.phase, 'active');
  assert.equal((boomSwitch.flags ?? 0) & 1, 1);
  assert.equal(room.isPointWalkable(cx, cz, 0.55), false, 'toll_boom slams closed blocking choke');
  assert.equal(room.isPointWalkable(h2.x, h2.z, 0.55), true, 'rival pushed cleanly out of solid gate');
  assert.equal(room.isPointWalkable(mob.x, mob.z, 0.45), true, 'mob pushed cleanly out of solid gate');
  assert.ok((h2.rootTimer ?? 0) >= 1.0, 'rival caught in choke receives 1.0s root');
  assert.ok(mob.stunTimer >= 1.0, 'mob caught in choke receives 1.0s stun');
  assert.ok(
    r.floatingEvents.some((ev: any) => ev.text === 'TOLL COLLECTED!'),
    'Duo Contraption Highlight emits TOLL COLLECTED!'
  );

  // CRITICAL Guardrail: Act 3 Collapse Warning immediately auto-opens & disables choke_switch!
  bundle.tile.collapseState = 'warning';
  r.tileFeatureSystem.update(0.1);
  assert.equal(room.isPointWalkable(cx, cz, 0.55), true, 'Collapse Warning immediately auto-opens toll_boom');
  assert.equal(boomSwitch.phase, 'spent', 'choke_switch disabled during Collapse Warning');
  assert.equal(r.tileFeatureSystem.isFeatureHittable(boomSwitch), false, 'choke_switch cannot be re-closed in Collapse');

  // Vault Grate Latch (emerald_weald_07): ONE-TIME bullion bonus (never repeatable, zero ground orbs)
  const vault = mountCard(r, 'emerald_weald_07', -1, 0, 0);
  const latch = vault.bundle.features.find((f) => f.kind === 'choke_switch')!;
  h1.gold = 0;
  const lootBefore = r.loot.size;
  r.tileFeatureSystem.damageFeatureById(latch.id, 10, h1);
  assert.equal(h1.gold, 35, 'Vault Grate Latch grants one-time +35g bullion directly');
  assert.equal(r.loot.size, lootBefore, 'Vault Grate Latch spawns ZERO ground pickup clusters');
  // Cycle active -> spent -> ready and trigger a second time: NO repeat gold!
  r.tileFeatureSystem.update(C.chokeSwitchActiveSec + 0.1);
  r.tileFeatureSystem.update(C.chokeSwitchCooldownSec + 0.1);
  assert.equal(latch.phase, 'ready');
  r.tileFeatureSystem.damageFeatureById(latch.id, 10, h1);
  assert.equal(h1.gold, 35, 'Vault Grate Latch bullion is strictly one-time per tile');

  room.destroy();
  console.log('  ok  2. choke_switch (Toll-Boom, push+stun, Highlight, 1-time Vault bullion, Collapse auto-unlock)');
}

// =============================================================================
// 3. rhythmic_hazard + Damper Wheel flip + symmetric eruption & Grommak crack
// =============================================================================
{
  const { room, r, h1, h2 } = createWealdRoom('WB_RHYTHM');
  const { bundle, cx, cz } = mountCard(r, 'emerald_weald_02', 1, 0, 0);
  bundle.tile.obstacles = [];
  r.spawners.clear();

  const vent = bundle.features.find((f) => f.kind === 'rhythmic_hazard')!;
  const damper = bundle.features.find((f) => f.kind === 'choke_switch' && f.variantTag === 'chimney_damper')!;
  assert.ok(vent && damper, 'emerald_weald_02 has rhythmic_hazard and chimney_damper');

  const initialFxX = vent.fxX;
  r.tileFeatureSystem.damageFeatureById(damper.id, 10, h1);
  assert.equal((vent.flags ?? 0) & 1, 1, 'chimney_damper flips rhythmic_hazard lane bit 0');
  assert.notEqual(vent.fxX, initialFxX, 'flipped rhythmic_hazard shifts active lane position');

  // Place rival hero and Grommak inside the flipped vent lane
  h2.x = vent.fxX;
  h2.z = vent.fxZ;
  h2.hp = h2.maxHp;
  r.spawnEnemy('world_boss', vent.fxX + 0.5, vent.fxZ, null, undefined, true, { tier: 1 });
  const boss = Array.from(r.enemies.values())[0] as any;
  boss.isBoss = true;
  boss.worldBossId = 'grommak';
  boss.ironhideCracked = false;
  boss.spawnTimer = 0;
  const bossHpBefore = boss.hp;

  // Advance 3.5s idle -> warning (flags & 2)
  r.tileFeatureSystem.update(3.55);
  assert.equal((vent.flags ?? 0) & 2, 2, 'rhythmic_hazard enters 1.0s warning telegraph');
  assert.equal(vent.phase, 'ready');

  // Advance 1.0s warning -> active symmetric eruption
  r.tileFeatureSystem.update(1.05);
  assert.equal(vent.phase, 'active', 'rhythmic_hazard enters 1.0s active eruption');
  assert.ok(h2.hp < h2.maxHp, 'eruption damages hero symmetrically');
  assert.ok(h2.activeBuffs.chilled > 0, 'eruption applies canonical chill');
  assert.ok(boss.hp < bossHpBefore, 'eruption damages mob/boss symmetrically');
  assert.equal(boss.ironhideCracked, true, 'eruption cracks Grommak Ironhide');

  // Advance 1.0s eruption -> back to idle
  r.tileFeatureSystem.update(1.05);
  assert.equal(vent.phase, 'ready', 'rhythmic_hazard cycles back to idle');
  assert.equal((vent.flags ?? 0) & 2, 0, 'warning flag cleared in idle');

  room.destroy();
  console.log('  ok  3. rhythmic_hazard cycle, damper flip, symmetric damage/chill & Grommak crack');
}

// =============================================================================
// 4. terrain_gizmo, scout_bell, bargain_kiosk, destructible_barricade, directional_vane, slag & colonnade
// =============================================================================
{
  const { room, r, h1, h2 } = createWealdRoom('WB_SPOTS');

  // 4a. terrain_gizmo (Wine-Chute Escape on emerald_weald_07)
  const vault = mountCard(r, 'emerald_weald_07', 1, 0, 0);
  const chute = vault.bundle.features.find((f) => f.kind === 'terrain_gizmo')!;
  h1.x = chute.x;
  h1.z = chute.z;
  r.tileFeatureSystem.damageFeatureById(chute.id, 1, h1);
  assert.equal(chute.phase, 'active');
  assert.equal(chute.timer, C.terrainGizmoTelegraphSec, '0.6s landing telegraph active');
  r.tileFeatureSystem.update(C.terrainGizmoTelegraphSec + 0.05);
  assert.equal(chute.phase, 'spent');
  assert.equal(chute.timer, 18.0, 'terrain_gizmo enters 18s cooldown');
  assert.ok(Math.hypot(h1.x - chute.fxX, h1.z - chute.fxZ) < 1.0, 'hero launched to clamped landing apron');
  assert.equal(room.isPointWalkable(h1.x, h1.z, 0.72), true, 'landing spot is strictly walkable');

  // 4b. scout_bell (Brass Stile-Bell on emerald_weald_01)
  const hedge = mountCard(r, 'emerald_weald_01', -1, 0, 0);
  const bell = hedge.bundle.features.find((f) => f.kind === 'scout_bell')!;
  const brush = hedge.bundle.features.find((f) => f.kind === 'glowcap_brush')!;
  h2.x = brush.x;
  h2.z = brush.z;
  r.tileFeatureSystem.updateBrushConcealment(0.1);
  assert.equal(h2.concealed, true, 'rival concealed inside Glowcap Brush before bell');
  // Move h2 within 14u of the bell while concealed
  h2.x = bell.x + 5.0;
  h2.z = bell.z;
  h2.concealed = true;
  r.floatingEvents = [];
  r.tileFeatureSystem.damageFeatureById(bell.id, 1, h1);
  assert.equal(bell.phase, 'active');
  assert.equal(h2.concealed, false, 'scout_bell flushes concealed rival');
  assert.ok(
    (r.tileFeatureSystem.brushRevealTimers.get(h2.id) ?? 0) >= C.scoutBellRevealSec - 0.1,
    'scout_bell sets 3.5s brushRevealTimer'
  );
  assert.ok(
    r.floatingEvents.some((ev: any) => ev.text === 'CAUGHT IN THE FERNS!'),
    'scout_bell flush emits Duo Contraption Highlight'
  );

  // 4c. bargain_kiosk: Thrift Elixir Tap (+45 HP, zero ground orbs) + Shift-Change Horn (4s Tea Break)
  const market = mountCard(r, 'emerald_weald_03', 0, -1, 0);
  const elixirTap = market.bundle.features.find((f) => f.kind === 'bargain_kiosk')!;
  h1.hp = h1.maxHp - 80;
  const lootPreKiosk = r.loot.size;
  r.tileFeatureSystem.damageFeatureById(elixirTap.id, 1, h1);
  assert.equal(h1.hp, h1.maxHp - 80 + C.bargainKioskHeal, 'Thrift Elixir Tap heals +45 HP directly');
  assert.equal(r.loot.size, lootPreKiosk, 'Thrift Elixir Tap spawns zero ground pickup orbs');

  const pit = mountCard(r, 'emerald_weald_08', 0, 1, 0);
  const horn = pit.bundle.features.find((f) => f.kind === 'bargain_kiosk')!;
  const barricade = pit.bundle.features.find((f) => f.kind === 'destructible_barricade')!;
  r.enemies.clear();
  r.spawnEnemy('goblin', horn.x + 2, horn.z, null, undefined, true, { tier: 1 });
  const pitMob = Array.from(r.enemies.values())[0] as any;
  pitMob.spawnTimer = 0;
  pitMob.provoked = true;
  r.tileFeatureSystem.damageFeatureById(horn.id, 1, h1);
  assert.ok((pitMob.pacifiedTimer ?? 0) >= C.bargainKioskTeaBreakSec - 0.05, 'Shift-Change Horn pacifies Tier I/II mob for 4s');
  assert.equal(pitMob.provoked, false);
  // Striking pacified mob immediately ends Tea Break!
  r.damageEnemy(pitMob, 10, h1, false);
  assert.equal(pitMob.pacifiedTimer, 0, 'striking pacified mob immediately cancels Tea Break');

  // 4d. destructible_barricade (180 HP -> opens gauntlet_breach wall & FoW LOS)
  pit.bundle.tile.obstacles = []; // isolate topology breach wall from decorative pillar LoS
  const breachWorldX = pit.cx + 12.0;
  const breachWorldZ = pit.cz + 4.5;
  assert.equal(room.isPointWalkable(breachWorldX, breachWorldZ, 0.55), false, 'gauntlet_breach starts closed');
  r.tileFeatureSystem.damageFeatureById(barricade.id, 100, h1);
  assert.equal(barricade.hp, 80);
  assert.equal(room.isPointWalkable(breachWorldX, breachWorldZ, 0.55), false, 'still closed at 80 HP');
  r.tileFeatureSystem.damageFeatureById(barricade.id, 100, h1);
  assert.equal(barricade.hp, 0);
  assert.equal(barricade.phase, 'spent');
  assert.equal(room.isPointWalkable(breachWorldX, breachWorldZ, 0.55), true, 'smashing barricade opens gauntlet_breach');

  // Verify FoW LOS rebuild opens sightlines through the breached barricade!
  const gates: SpineGateState = {
    drawbridgeLowered: true,
    drawbridgeDropProgress: 1,
    bossTransitionUnlocked: false,
    zeppelinUnlocked: false,
    btBossDamageByTeam: { crimson: 0, cobalt: 0 },
    btBossAdvantageTeam: null,
  };
  r.fow.rebuildLosBlockedGrid(
    r.tiles,
    gates,
    undefined,
    undefined,
    r.openTopologyFeatureIds,
    r.closedTopologyFeatureIds
  );
  h1.x = pit.cx + 12.0;
  h1.z = pit.cz - 2.0;
  r.fow.updateTeamVision('crimson', { players: [h1], tiles: r.tiles, spineGates: gates });
  const beyondBreach = getFowStateAtWorld(r.fow.getTeamState('crimson').stateGrid, pit.cx + 12.0, pit.cz + 10.0);
  assert.equal(beyondBreach, 2, 'FoW LoS passes cleanly through breached barricade');

  // 4e. directional_vane (Three-Spoke Weathervane on emerald_weald_05)
  const rotary = mountCard(r, 'emerald_weald_05', -1, -1, 0);
  const vane = rotary.bundle.features.find((f) => f.kind === 'directional_vane')!;
  const compiledRotary = room.getCompiledTileTopology(rotary.bundle.tile)!;
  assert.equal(
    getTopologyZoneSpeedMult(compiledRotary, 10, 0, 0, -1, r.reversedSlipstreamTiles.has(rotary.bundle.tile.id)),
    1.0,
    'before flip, CCW is 1.0x'
  );
  r.tileFeatureSystem.damageFeatureById(vane.id, 1, h1);
  assert.equal((vane.flags ?? 0) & 1, 1);
  assert.equal(r.reversedSlipstreamTiles.has(rotary.bundle.tile.id), true, 'vane reverses Roundabout slipstream');
  assert.equal(
    getTopologyZoneSpeedMult(compiledRotary, 10, 0, 0, -1, true),
    TOPOLOGY_SLIPSTREAM_HASTE_MULT,
    'reversed slipstream grants +20% CCW'
  );
  r.tileFeatureSystem.update(C.directionalVaneFlipSec + 0.1);
  assert.equal(r.reversedSlipstreamTiles.has(rotary.bundle.tile.id), false, 'vane restores CW after 12s');
  assert.equal(vane.timer, 14.0, 'directional_vane enters 14s cooldown');

  // 4f. Bonus parity: destructible colonnade & distinct slag_crucible
  const col = market.bundle.features.find((f) => f.kind === 'colonnade')!;
  assert.equal(col.hp, 160, 'colonnade spawns with 160 destructible HP');
  const obsCountPre = market.bundle.tile.obstacles.length;
  r.tileFeatureSystem.damageFeatureById(col.id, 160, h1);
  assert.equal(col.phase, 'spent');
  assert.equal(market.bundle.tile.obstacles.length, obsCountPre - 1, 'smashing colonnade removes solid cover');

  room.destroy();
  console.log('  ok  4. terrain_gizmo, scout_bell, bargain_kiosk, barricade+FoW, directional_vane & colonnade');
}

// =============================================================================
// 5. All 5 Core Specialist AIs + Safe-Lane aggroMode + Spawner #0 Specialist Spawn
// =============================================================================
{
  const { room, r, h1 } = createWealdRoom('WB_SPEC');
  const { bundle, cx, cz } = mountCard(r, 'emerald_weald_06', 1, 0, 0);
  bundle.tile.obstacles = [];

  // 5a. Safe-lane aggroMode: toll_ring (5.5u anchor ring) & brush_watcher
  const tollEn = {
    x: cx,
    z: cz,
    homeX: cx,
    homeZ: cz,
    provoked: false,
    aggroMode: 'toll_ring' as const,
    aggroRadiusOverride: 5.5,
  };
  h1.x = cx + 7.5;
  h1.z = cz;
  const outsideToll = selectAggroTarget(tollEn, [h1], { tileSize: TILE_WORLD_SIZE });
  assert.equal(outsideToll.canAcquire, false, 'toll_ring ignores passerby outside 5.5u anchor ring');
  h1.x = cx + 4.0;
  const insideToll = selectAggroTarget(tollEn, [h1], { tileSize: TILE_WORLD_SIZE });
  assert.equal(insideToll.canAcquire, true, 'toll_ring acquires hero inside 5.5u anchor ring');

  const splitCompiled = compileTileTopology('split_hedge', 0);
  const watcher = {
    x: 0,
    z: 0,
    homeX: 0,
    homeZ: 0,
    provoked: false,
    aggroMode: 'brush_watcher' as const,
    aggroRadiusOverride: 8.0,
  };
  const safeHero = { ...h1, id: 'safe_h', x: 0, z: 6.0, concealed: false }; // inside split_safe_ns safe_lane
  const brushHero = { ...h1, id: 'brush_h', x: -6.5, z: 2.0, concealed: true }; // off safe_lane in brush
  const safeOnly = selectAggroTarget(watcher, [safeHero], {
    tileSize: TILE_WORLD_SIZE,
    getCompiledTopology: () => splitCompiled,
  });
  assert.equal(safeOnly.canAcquire, false, 'brush_watcher ignores hero staying on safe_lane beyond 4.2u');
  const mixed = selectAggroTarget(watcher, [safeHero, brushHero], {
    tileSize: TILE_WORLD_SIZE,
    getCompiledTopology: () => splitCompiled,
    isHeroInBrush: (p) => p.id === 'brush_h',
  });
  assert.equal(mixed.target?.id, 'brush_h', 'brush_watcher prioritizes hero off safe_lane / in brush');
  assert.equal(mixed.canAcquire, true);

  // 5b. Test all 5 Specialist signature moves & detonations
  const specHost = r.createSpecialistAIHost();

  // 1) toll_keeper: Audit Cleave -> 4m clamped knockback
  r.telegraphs.clear();
  h1.x = cx;
  h1.z = cz - 3.0;
  const pudge: any = {
    id: 'spec_pudge',
    x: cx,
    z: cz - 6.0,
    homeX: cx,
    homeZ: cz - 6.0,
    aimAngle: 0,
    contactDamage: 20,
    specialistId: 'toll_keeper',
    specialistTitle: 'Bridge Maintenance Collector',
    specialistCooldown: 0,
    attackCooldown: 0,
    channeling: false,
    state: 'chase',
  };
  assert.equal(stepSpecialistBehavior(pudge, h1, 3.0, 0.05, specHost), true, 'toll_keeper casts Audit Cleave');
  const pudgeTg = Array.from(r.telegraphs.values())[0] as any;
  assert.equal(pudgeTg.ttl, SPECIAL_ENEMY_SPECS.toll_keeper.telegraphSec);
  const zPreAudit = h1.z;
  r.updateGroundTelegraphs(1.2);
  assert.ok(h1.z > zPreAudit + 2.0, 'Audit Cleave knocks hero back along choke');
  assert.equal(room.isPointWalkable(h1.x, h1.z, 0.72), true, 'Audit Cleave knockback is clamped walkable');

  // 2) vault_bailiff: Foreclosure Slam -> inward shove toward tile center + 1.5s Chill
  r.telegraphs.clear();
  h1.x = cx;
  h1.z = cz + 10.0; // south of tile center -> inward is -Z
  h1.activeBuffs.chilled = 0;
  const bailiff: any = {
    id: 'spec_bailiff',
    x: cx,
    z: cz + 7.5,
    homeX: cx,
    homeZ: cz + 7.5,
    aimAngle: 0,
    contactDamage: 22,
    specialistId: 'vault_bailiff',
    specialistTitle: 'Tax-Evasion Cellar Bailiff',
    specialistCooldown: 0,
    attackCooldown: 0,
    channeling: false,
    state: 'chase',
  };
  assert.equal(stepSpecialistBehavior(bailiff, h1, 2.5, 0.05, specHost), true, 'vault_bailiff casts Foreclosure Slam');
  r.updateGroundTelegraphs(1.3);
  assert.ok(h1.z < cz + 9.0, 'Foreclosure Slam shoves trespasser INWARD toward tile center');
  assert.ok(h1.activeBuffs.chilled >= 1.5, 'Foreclosure Slam applies 1.5s canonical Chill');
  void CHILL_SLOW_MULT;

  // 3) gamekeeper: Flush-Net -> reveals stealth 2.5s + 1.0s root
  r.telegraphs.clear();
  h1.x = cx;
  h1.z = cz - 14.0;
  h1.concealed = true;
  h1.rootTimer = 0;
  const grubb: any = {
    id: 'spec_grubb',
    x: cx,
    z: cz - 19.0,
    homeX: cx,
    homeZ: cz - 19.0,
    aimAngle: 0,
    contactDamage: 16,
    specialistId: 'gamekeeper',
    specialistTitle: 'Hedge & Permit Warden',
    specialistCooldown: 0,
    attackCooldown: 0,
    channeling: false,
    state: 'chase',
  };
  assert.equal(stepSpecialistBehavior(grubb, h1, 5.0, 0.05, specHost), true, 'gamekeeper casts Flush-Net');
  r.updateGroundTelegraphs(1.1);
  assert.equal(h1.concealed, false, 'Flush-Net reveals brush stealth');
  assert.ok((r.tileFeatureSystem.brushRevealTimers.get(h1.id) ?? 0) >= 2.4, 'Flush-Net sets 2.5s reveal');
  assert.ok((h1.rootTimer ?? 0) >= 1.0, 'Flush-Net applies 1.0s root');

  // 4) safety_sapper: Citation Flare opposite active rhythmic vent + kicks nearby brazier
  const marsh = mountCard(r, 'emerald_weald_02', -1, 0, 0);
  const marshVent = marsh.bundle.features.find((f) => f.kind === 'rhythmic_hazard')!;
  const marshBrazier = marsh.bundle.features.find((f) => f.kind === 'tippable_brazier')!;
  marshVent.phase = 'active';
  marshVent.fxX = marsh.cx + 6.0;
  marshVent.fxZ = marsh.cz + 4.5;
  r.telegraphs.clear();
  h1.x = marshBrazier.x + 2.0;
  h1.z = marshBrazier.z;
  const fizz: any = {
    id: 'spec_fizz',
    x: marshBrazier.x - 1.5,
    z: marshBrazier.z,
    homeX: marshBrazier.x,
    homeZ: marshBrazier.z,
    aimAngle: 0,
    contactDamage: 17,
    specialistId: 'safety_sapper',
    specialistTitle: 'Boiler-Marsh Inspector',
    specialistCooldown: 0,
    attackCooldown: 0,
    channeling: false,
    state: 'chase',
  };
  assert.equal(stepSpecialistBehavior(fizz, h1, 3.5, 0.05, specHost), true, 'safety_sapper casts Citation Flare');
  assert.equal(marshBrazier.phase, 'active', 'Foreman Fizz kicks nearby ready brazier!');
  const fizzTg = Array.from(r.telegraphs.values())[0] as any;
  assert.ok(fizzTg.x < marsh.cx, 'Citation Flare placed in lane opposite active rhythmic vent');

  // 5) traffic_warden: Right-of-Way Wallop CCW arc around Roundabout
  const rot = mountCard(r, 'emerald_weald_05', 0, 1, 0);
  r.telegraphs.clear();
  // At (rot.cx + 10, rot.cz), CCW tangent is (0, -1) -> -Z
  h1.x = rot.cx + 10.0;
  h1.z = rot.cz - 2.5;
  h1.activeBuffs.chilled = 0;
  const clonk: any = {
    id: 'spec_clonk',
    x: rot.cx + 10.0,
    z: rot.cz,
    homeX: rot.cx + 10.0,
    homeZ: rot.cz,
    aimAngle: 0,
    contactDamage: 21,
    specialistId: 'traffic_warden',
    specialistTitle: 'Rotary Semaphore Warden',
    specialistCooldown: 0,
    attackCooldown: 0,
    channeling: false,
    state: 'chase',
  };
  assert.equal(stepSpecialistBehavior(clonk, h1, 2.5, 0.05, specHost), true, 'traffic_warden casts Right-of-Way Wallop');
  const clonkZPre = h1.z;
  r.updateGroundTelegraphs(1.2);
  assert.ok(h1.z < clonkZPre - 1.5, 'Right-of-Way Wallop knocks wrong-way cutter back along CCW arc');
  assert.ok(h1.activeBuffs.chilled >= 1.5, 'Right-of-Way Wallop applies canonical chill');

  // 5c. Spawner #0 Emerald Weald Specialist spawn + HP band (NEVER 3,600 HP boss!) + Snapshot serialization
  const vaultSpawn = mountCard(r, 'emerald_weald_07', -1, 1, 0);
  r.enemies.clear();
  r.telegraphs.clear();
  const sp0 = Array.from(r.spawners.values()).find((sp: any) => sp.id === `spawner_-1_1_0`) as any;
  assert.ok(sp0, 'vault spawner #0 mounted');
  r.spawnSpawnerPack(sp0, false, 30, false);
  r.updateGroundTelegraphs(1.5); // materialize spawn portals
  const spawnedSpec = Array.from(r.enemies.values()).find((en: any) => en.specialistId === 'vault_bailiff') as any;
  assert.ok(spawnedSpec, 'spawner #0 spawned Bailiff Barrel-Gut (vault_bailiff)');
  assert.equal(spawnedSpec.specialistTitle, 'Tax-Evasion Cellar Bailiff');
  assert.ok(spawnedSpec.maxHp < 1500, `vault_bailiff HP (${spawnedSpec.maxHp}) is tier-scaled mob, NOT 3,600 HP boss`);

  const serialized = serializeEnemiesForSnapshot([spawnedSpec]);
  assert.equal(serialized[0].specialistId, 'vault_bailiff', 'snapshot serializes specialistId');
  assert.equal(serialized[0].specialistTitle, 'Tax-Evasion Cellar Bailiff', 'snapshot serializes specialistTitle');

  // Verify resolveSpecialistSpawnStats across all 5 specialists
  for (const id of Object.keys(SPECIAL_ENEMY_SPECS) as Array<keyof typeof SPECIAL_ENEMY_SPECS>) {
    const s = SPECIAL_ENEMY_SPECS[id];
    const stats = resolveSpecialistSpawnStats(s, ENEMY_CONFIGS[s.baseKind], TILE_TIERS[1]);
    assert.ok(stats.hp >= 150 && stats.hp <= 600, `${id} Tier I HP (${stats.hp}) stays inside regular-mob band`);
  }
  assert.ok(resolveCardSpecialistSpec('emerald_weald_06_b'), 'shoe copy suffix resolves cleanly');

  room.destroy();
  console.log('  ok  5. 5 Core Specialist AIs, safe-lane aggroMode, spawner #0 & snapshot serialization');
}

// =============================================================================
// 6. Subtitle-First Alistair & Cecil tile_discovery & specialist_gag Cues
// =============================================================================
{
  const sent: Array<{ playerId: string; packet: NarratorCuePacket }> = [];
  const heroes: NarratorHero[] = [
    {
      id: 'human_1',
      team: 'crimson',
      heroClass: 'garrik',
      isBot: false,
      x: 0,
      z: 0,
      respawnTimer: 0,
      extracted: false,
      armorStacks: 0,
    },
    {
      id: 'bot_1',
      team: 'cobalt',
      heroClass: 'lyra',
      isBot: true,
      x: 0,
      z: 0,
      respawnTimer: 0,
      extracted: false,
      armorStacks: 0,
    },
  ];
  const director = new NarratorDirector(
    () => heroes,
    (playerId, packet) => sent.push({ playerId, packet })
  );
  director.tick(60, 0.1, {
    actPhase: 'ACT1_LAND_GRAB',
    matchRunning: true,
    fountainPos: () => ({ x: -128, z: -128 }),
    fountainRange: 14,
  });
  sent.length = 0; // clear match_start

  // Bots are ignored
  assert.equal(director.onTileDiscovery(heroes[1], 'emerald_weald_06'), false, 'bots never trigger tile_discovery');
  assert.equal(sent.length, 0);

  // Advance past flavor sinceAnySec (14s) after match_start
  director.tick(80, 0.1, {
    actPhase: 'ACT1_LAND_GRAB',
    matchRunning: true,
    fountainPos: () => ({ x: -128, z: -128 }),
    fountainRange: 14,
  });

  // First human entry fires subtitleOnly tile_discovery
  assert.equal(director.onTileDiscovery(heroes[0], 'emerald_weald_06_a'), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].packet.category, 'tile_discovery');
  assert.equal(sent[0].packet.priority, 'flavor');
  assert.equal(sent[0].packet.subtitleOnly, true);
  assert.equal(sent[0].packet.cardId, 'emerald_weald_06');
  assert.ok((sent[0].packet.customTurns?.length ?? 0) === 2, '2-turn Alistair & Cecil banter attached');

  // Re-entering same cardId later in match NEVER fires twice!
  director.tick(140, 0.1, {
    actPhase: 'ACT1_LAND_GRAB',
    matchRunning: true,
    fountainPos: () => ({ x: -128, z: -128 }),
    fountainRange: 14,
  });
  assert.equal(director.onTileDiscovery(heroes[0], 'emerald_weald_06_b'), false, 'max once per match per cardId');

  // 40s per-category cooldown honored before a second card discovery fires
  director.tick(100, 0.1, {
    actPhase: 'ACT1_LAND_GRAB',
    matchRunning: true,
    fountainPos: () => ({ x: -128, z: -128 }),
    fountainRange: 14,
  });
  assert.equal(director.onTileDiscovery(heroes[0], 'emerald_weald_07'), false, '40s cooldown blocks rapid tile_discovery');

  director.tick(130, 0.1, {
    actPhase: 'ACT1_LAND_GRAB',
    matchRunning: true,
    fountainPos: () => ({ x: -128, z: -128 }),
    fountainRange: 14,
  });
  assert.equal(director.onTileDiscovery(heroes[0], 'emerald_weald_07'), true, 'second card fires after 40s cooldown');

  // Verify ZERO hardcoded numbers/percentages across all 12 discovery cues
  for (const [cid, cue] of Object.entries(EMERALD_WEALD_DISCOVERY_CUES)) {
    for (const turn of cue.turns) {
      assert.equal(/\d|%/.test(turn.text), false, `${cid}: discovery cue has zero hardcoded numbers/percentages`);
    }
  }

  // specialist_gag flavor cue
  director.tick(150, 0.1, {
    actPhase: 'ACT1_LAND_GRAB',
    matchRunning: true,
    fountainPos: () => ({ x: -128, z: -128 }),
    fountainRange: 14,
  });
  assert.equal(director.onSpecialistGag(heroes[0], 'emerald_weald_06'), true, 'specialist_gag fires subtitle-only flavor cue');
  const gag = sent[sent.length - 1].packet;
  assert.equal(gag.category, 'specialist_gag');
  assert.equal(gag.subtitleOnly, true);

  console.log('  ok  6. Subtitle-first tile_discovery & specialist_gag cues (40s CD, once/card, bots ignored, 0 numbers)');
}

console.log('=== waveBWealdGameplay: ALL PASSED ===');
