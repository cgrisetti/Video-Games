import assert from 'node:assert/strict';
import type { Server } from 'socket.io';
import {
  HERO_ROSTER,
  TILE_WORLD_SIZE,
  type CombatFloatingEvent,
  type GameAudioEvent,
  type LootType,
  type ObstacleData,
  type PlayerState,
  type TileData,
  type TileFeatureState,
} from '../../../shared/protocol.js';
import { TILE_FEATURE_CONFIG as C } from '../../../shared/tileFeatures.js';
import { GameRoom } from '../GameRoom.js';
import { WORLD_BOSS_COMBAT_CONFIG } from '../game/objectiveSystem.js';
import {
  TileFeatureSystem,
  computeFeatureHitRadius,
  isFeatureHittable,
  type TileFeatureEnemyLike,
  type TileFeatureHost,
} from '../game/tileFeatureSystem.js';

function createMockIo(): Server {
  const emitter = { emit: () => {} };
  return {
    to: () => emitter,
    emit: () => {},
  } as unknown as Server;
}

function makePlayer(overrides: Partial<PlayerState> & { id: string }): PlayerState {
  return {
    name: overrides.name ?? overrides.id,
    team: overrides.team ?? 'crimson',
    heroClass: overrides.heroClass ?? 'garrik',
    x: overrides.x ?? 0,
    z: overrides.z ?? 0,
    aimAngle: overrides.aimAngle ?? 0,
    hp: overrides.hp ?? 300,
    maxHp: overrides.maxHp ?? 300,
    shield: 0,
    level: 1,
    xp: 0,
    xpToNext: 100,
    gold: 0,
    score: 0,
    bankedScore: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    monsterKills: 0,
    isBot: false,
    ready: true,
    extracted: false,
    isPlacingTile: false,
    concealed: false,
    respawnTimer: 0,
    rootTimer: 0,
    stunTimer: 0,
    slowTimer: 0,
    animState: 'idle',
    abilityCooldowns: { lmb: 0, rmb: 0, q: 0, w: 0, r: 0 },
    abilityMaxCooldowns: { lmb: 0.5, rmb: 3, q: 6, w: 8, r: 25 },
    activeBuffs: { speed: 0, power: 0, shield: 0, chilled: 0 },
    upgrades: { weapon: 0, armor: 0, boots: 0, artifact: 0 },
    skillPoints: 0,
    unlockedSkills: [],
    pendingDraft: null,
    selectedDeck: 'emerald_weald',
    ...overrides,
  } as PlayerState;
}

function makeEnemy(overrides: Partial<TileFeatureEnemyLike> & { id: string }): TileFeatureEnemyLike {
  return {
    id: overrides.id,
    x: overrides.x ?? 0,
    z: overrides.z ?? 0,
    hp: overrides.hp ?? 100,
    isBoss: overrides.isBoss ?? false,
    worldBossId: overrides.worldBossId,
    ironhideCracked: overrides.ironhideCracked ?? false,
    burning: overrides.burning ?? false,
    burnTimer: overrides.burnTimer ?? 0,
    slowed: overrides.slowed ?? false,
    slowTimer: overrides.slowTimer ?? 0,
  };
}

function makeFeature(overrides: Partial<TileFeatureState> & { id: string; kind: TileFeatureState['kind'] }): TileFeatureState {
  const x = overrides.x ?? 0;
  const z = overrides.z ?? 0;
  return {
    id: overrides.id,
    tileId: overrides.tileId ?? 'tile_0_0',
    kind: overrides.kind,
    x,
    z,
    radius: overrides.radius ?? 2.5,
    hp: overrides.hp ?? 0,
    maxHp: overrides.maxHp ?? 0,
    phase: overrides.phase ?? 'ready',
    timer: overrides.timer ?? 0,
    fxX: overrides.fxX ?? x,
    fxZ: overrides.fxZ ?? z,
    angle: overrides.angle ?? 0,
    obstacleId: overrides.obstacleId ?? null,
  };
}

interface TestHarness {
  sys: TileFeatureSystem<TileFeatureEnemyLike>;
  players: Map<string, PlayerState>;
  enemies: Map<string, TileFeatureEnemyLike>;
  tiles: Map<string, TileData>;
  lootDrops: Array<{ kind: LootType; x: number; z: number; value: number }>;
  floatingEvents: Array<{ x: number; z: number; text: string; kind: CombatFloatingEvent['kind'] }>;
  soundEvents: Array<Omit<GameAudioEvent, 'id'>>;
  heals: Array<{ playerId: string; amount: number }>;
  playerDamages: Array<{ playerId: string; amount: number; attackerId?: string }>;
  enemyDamages: Array<{ enemyId: string; amount: number; attackerId: string }>;
  chilledEnemies: Array<{ enemyId: string; seconds: number }>;
  unownedKills: string[];
  crackedBosses: Array<{ bossId: string; reason: string }>;
  directionalPushes: Array<{ playerId: string; dirX: number; dirZ: number; dist: number }>;
  radialPushes: Array<{ playerId: string; ox: number; oz: number; dist: number }>;
  pvpEnabled: boolean;
  setWalkable: (fn: (wx: number, wz: number, r?: number, ignoreId?: string) => boolean) => void;
}

function createHarness(): TestHarness {
  const players = new Map<string, PlayerState>();
  const enemies = new Map<string, TileFeatureEnemyLike>();
  const tiles = new Map<string, TileData>();
  const lootDrops: TestHarness['lootDrops'] = [];
  const floatingEvents: TestHarness['floatingEvents'] = [];
  const soundEvents: TestHarness['soundEvents'] = [];
  const heals: TestHarness['heals'] = [];
  const playerDamages: TestHarness['playerDamages'] = [];
  const enemyDamages: TestHarness['enemyDamages'] = [];
  const chilledEnemies: TestHarness['chilledEnemies'] = [];
  const unownedKills: string[] = [];
  const crackedBosses: TestHarness['crackedBosses'] = [];
  const directionalPushes: TestHarness['directionalPushes'] = [];
  const radialPushes: TestHarness['radialPushes'] = [];
  let tempCounter = 1;
  let customWalkable: ((wx: number, wz: number, r?: number, ignoreId?: string) => boolean) | null = null;

  const harness: TestHarness = {
    sys: null as unknown as TileFeatureSystem<TileFeatureEnemyLike>,
    players,
    enemies,
    tiles,
    lootDrops,
    floatingEvents,
    soundEvents,
    heals,
    playerDamages,
    enemyDamages,
    chilledEnemies,
    unownedKills,
    crackedBosses,
    directionalPushes,
    radialPushes,
    pvpEnabled: true,
    setWalkable: (fn) => {
      customWalkable = fn;
    },
  };

  const defaultWalkable = (wx: number, wz: number, r = 0.55, ignoreId?: string): boolean => {
    for (const tile of tiles.values()) {
      const lx = wx - tile.gridX * TILE_WORLD_SIZE;
      const lz = wz - tile.gridZ * TILE_WORLD_SIZE;
      if (Math.abs(lx) > TILE_WORLD_SIZE / 2 || Math.abs(lz) > TILE_WORLD_SIZE / 2) continue;
      for (const obs of tile.obstacles) {
        if (obs.kind === 'iron_banner') continue;
        if (ignoreId !== undefined && obs.id === ignoreId) continue;
        const minR = obs.radius * (obs.scale ?? 1) + r;
        if (Math.hypot(lx - obs.x, lz - obs.z) < minR) return false;
      }
      return true;
    }
    return false;
  };

  const host: TileFeatureHost<TileFeatureEnemyLike> = {
    getPlayers: () => players.values(),
    getPlayerById: (id) => players.get(id),
    getEnemies: () => enemies.values(),
    getTileById: (tileId) => {
      for (const t of tiles.values()) {
        if (t.id === tileId) return t;
      }
      return undefined;
    },
    isPvpDamageEnabled: () => harness.pvpEnabled,
    isPointWalkable: (wx, wz, r, ignoreId) =>
      customWalkable ? customWalkable(wx, wz, r, ignoreId) : defaultWalkable(wx, wz, r, ignoreId),
    placeTemporaryObstacle: (wx, wz, kind, radius, durationMs) => {
      const gx = Math.round(wx / TILE_WORLD_SIZE);
      const gz = Math.round(wz / TILE_WORLD_SIZE);
      const tile = tiles.get(`${gx},${gz}`);
      if (!tile) return null;
      const id = `tmp_${tempCounter++}`;
      tile.obstacles.push({
        id,
        x: wx - gx * TILE_WORLD_SIZE,
        z: wz - gz * TILE_WORLD_SIZE,
        radius,
        kind,
        scale: 1,
        expiresAt: Date.now() + durationMs,
      });
      return id;
    },
    spawnLoot: (kind, x, z, value) => lootDrops.push({ kind, x, z, value }),
    applyPlayerHeal: (hero, amount) => {
      const before = hero.hp;
      hero.hp = Math.min(hero.maxHp, hero.hp + amount);
      heals.push({ playerId: hero.id, amount });
      return hero.hp - before;
    },
    damagePlayer: (player, rawDamage, _source, attacker) => {
      player.hp = Math.max(0, player.hp - rawDamage);
      playerDamages.push({ playerId: player.id, amount: rawDamage, attackerId: attacker?.id });
    },
    damageEnemy: (enemy, rawAmount, attacker) => {
      enemy.hp -= rawAmount;
      enemyDamages.push({ enemyId: enemy.id, amount: rawAmount, attackerId: attacker.id });
    },
    chillEnemy: (enemy, _attacker, seconds) => {
      enemy.slowed = true;
      enemy.slowTimer = Math.max(enemy.slowTimer, seconds);
      chilledEnemies.push({ enemyId: enemy.id, seconds });
    },
    killUnownedEnemy: (enemy) => {
      enemies.delete(enemy.id);
      unownedKills.push(enemy.id);
    },
    crackBossIronhide: (boss, reason) => {
      boss.ironhideCracked = true;
      crackedBosses.push({ bossId: boss.id, reason });
    },
    pushHeroDirectional: (hero, dirX, dirZ, dist) => {
      directionalPushes.push({ playerId: hero.id, dirX, dirZ, dist });
      hero.x += dirX * dist;
      hero.z += dirZ * dist;
    },
    pushHeroRadial: (hero, ox, oz, dist) => {
      radialPushes.push({ playerId: hero.id, ox, oz, dist });
    },
    pushFloatingEvent: (x, z, text, _color, kind) => floatingEvents.push({ x, z, text, kind }),
    emitSoundEvent: (ev) => soundEvents.push(ev),
    random: () => 0.5,
  };

  harness.sys = new TileFeatureSystem(host);
  return harness;
}

function makeBasicTile(gridX = 0, gridZ = 0, obstacles: ObstacleData[] = []): TileData {
  return {
    id: `tile_${gridX}_${gridZ}`,
    gridX,
    gridZ,
    biome: 'whispering_forest',
    exits: ['N', 'S', 'E', 'W'],
    rotation: 0,
    owner: 'neutral',
    obstacles,
    bannerX: 0,
    bannerZ: 0,
    bannerHp: 0,
    bannerMaxHp: 0,
    chestOpened: false,
    chestX: 0,
    chestZ: 0,
    collapseState: 'safe',
  } as unknown as TileData;
}

console.log('--- Running TileFeatureSystem & Obstacle Scale Collision Tests ---');

// =============================================================================
// 1. GameRoom obs.scale collision fix (isPointWalkable + Ice Pillar parity)
// =============================================================================
{
  const room = new GameRoom(createMockIo(), 'SCAL');
  const r = room as any;
  clearInterval(r.tickInterval);

  const testTile = makeBasicTile(1, 0, [
    { id: 'big_rock', x: 0, z: 0, radius: 1.5, scale: 2.0, kind: 'stalagmite' }, // effective r = 3.0
    { id: 'small_rock', x: 10, z: 0, radius: 2.0, scale: 0.5, kind: 'stalagmite' }, // effective r = 1.0
    { id: 'unscaled_rock', x: -10, z: 0, radius: 1.5, scale: undefined as unknown as number, kind: 'stalagmite' }, // effective r = 1.5
    { id: 'banner_obs', x: 0, z: 10, radius: 2.0, scale: 3.0, kind: 'iron_banner' }, // non-blocking
  ]);
  r.tiles.set('1,0', testTile);

  const tileCx = 1 * TILE_WORLD_SIZE;
  const entityR = 0.55;

  // Scaled up (radius=1.5, scale=2.0 -> 3.0 + 0.55 = 3.55)
  // Previously buggy code checked 1.5 + 0.55 = 2.05 and returned true at dist=2.5!
  assert.equal(
    room.isPointWalkable(tileCx + 2.5, 0, entityR),
    false,
    'scaled-up obstacle blocks within obs.radius * obs.scale + entityRadius'
  );
  assert.equal(
    room.isPointWalkable(tileCx + 3.5, 0, entityR),
    false,
    'scaled-up obstacle still blocks at 3.5 (< 3.55)'
  );
  assert.equal(
    room.isPointWalkable(tileCx + 3.6, 0, entityR),
    true,
    'scaled-up obstacle is walkable just outside 3.55'
  );
  assert.equal(
    room.isPointWalkable(tileCx + 2.5, 0, entityR, 'big_rock'),
    true,
    'ignoreObstacleId bypasses scaled-up obstacle'
  );

  // Scaled down (radius=2.0, scale=0.5 -> 1.0 + 0.55 = 1.55)
  assert.equal(
    room.isPointWalkable(tileCx + 10 + 1.4, 0, entityR),
    false,
    'scaled-down obstacle blocks inside 1.55'
  );
  assert.equal(
    room.isPointWalkable(tileCx + 10 + 1.7, 0, entityR),
    true,
    'scaled-down obstacle is walkable outside 1.55 (previously blocked up to 2.55)'
  );

  // Undefined scale defaults to 1.0 (1.5 + 0.55 = 2.05)
  assert.equal(
    room.isPointWalkable(tileCx - 10 + 1.9, 0, entityR),
    false,
    'undefined scale defaults to 1.0 (blocks at 1.9 < 2.05)'
  );
  assert.equal(
    room.isPointWalkable(tileCx - 10 + 2.2, 0, entityR),
    true,
    'undefined scale defaults to 1.0 (walkable at 2.2 > 2.05)'
  );

  // iron_banner stays non-blocking regardless of scale
  assert.equal(
    room.isPointWalkable(tileCx, 10, entityR),
    true,
    'iron_banner obstacle never blocks walkability even with scale=3.0'
  );

  // Boss Ice Pillar parity: scale=1.45, radius=skaldPillarRadius (1.55) -> effective ~2.2475
  r.spawnBossIcePillar(tileCx, -10);
  const pillars = r.getCrucibleIcePillars();
  assert.equal(pillars.length, 1, 'spawned boss ice pillar is returned');
  const expectedPillarR = WORLD_BOSS_COMBAT_CONFIG.skaldPillarRadius * 1.45;
  assert.ok(
    Math.abs(pillars[0].radius - expectedPillarR) < 0.001,
    `getCrucibleIcePillars returns scaled radius (${pillars[0].radius} vs ${expectedPillarR})`
  );
  // A projectile at distance 2.1 (between unscaled 1.55 and scaled 2.2475) must hit the pillar, not vanish into walkability
  assert.equal(
    r.damageIcePillarAt(tileCx + 2.1, -10, 0.2, 50),
    true,
    'damageIcePillarAt honors obs.scale so grazing shots damage the pillar'
  );

  room.destroy();
  console.log('  ok  obs.scale collision & ice pillar parity');
}

// =============================================================================
// 2. TileFeatureSystem: mount, categorize, replace, clear
// =============================================================================
{
  const h = createHarness();
  const brush = makeFeature({ id: 'b1', tileId: 'tile_0_0', kind: 'glowcap_brush', x: 1, z: 1 });
  const colonnade = makeFeature({ id: 'c1', tileId: 'tile_0_0', kind: 'colonnade', x: 2, z: 2 });
  const ice = makeFeature({ id: 'i1', tileId: 'tile_0_0', kind: 'ice_sheet', x: 3, z: 3 });
  const brazier = makeFeature({ id: 'br1', tileId: 'tile_0_0', kind: 'tippable_brazier', x: 4, z: 4 });
  const otherTileFeat = makeFeature({ id: 'br2', tileId: 'tile_1_0', kind: 'alchemy_vat', x: 64, z: 0 });

  h.sys.mountTileFeatures('tile_0_0', [brush, colonnade, ice, brazier]);
  h.sys.mountTileFeatures('tile_1_0', [otherTileFeat]);

  assert.equal(h.sys.tileFeatures.size, 5, 'all mounted features tracked in tileFeatures');
  assert.equal(h.sys.brushFeatures.length, 1, 'glowcap_brush tracked in brushFeatures');
  assert.equal(h.sys.hittableFeatures.length, 3, 'hittable features (colonnade + brazier + vat) tracked');
  assert.equal(h.sys.hittableFeatureTargets.length, 3, 'hittableFeatureTargets mirrors hittableFeatures');
  assert.equal(h.sys.hittableFeatures[0].hitRadius, computeFeatureHitRadius('colonnade'));
  assert.equal(computeFeatureHitRadius('glowcap_brush'), 0);
  assert.equal(computeFeatureHitRadius('colonnade'), C.colonnadeRadius);
  assert.equal(computeFeatureHitRadius('ice_sheet'), 0);

  // Re-mounting tile_0_0 replaces its features without touching tile_1_0
  const stall = makeFeature({ id: 'st1', tileId: 'tile_0_0', kind: 'breakable_stall', hp: C.stallHp, maxHp: C.stallHp });
  h.sys.mountTileFeatures('tile_0_0', [stall]);
  assert.equal(h.sys.tileFeatures.size, 2);
  assert.equal(h.sys.brushFeatures.length, 0);
  assert.equal(h.sys.hittableFeatures.length, 2);
  assert.ok(h.sys.tileFeatures.has('br2'), 'other tile features preserved on remount');

  h.sys.clear();
  assert.equal(h.sys.tileFeatures.size, 0);
  assert.equal(h.sys.hittableFeatures.length, 0);
  assert.equal(h.sys.hittableFeatureTargets.length, 0);
  console.log('  ok  mountTileFeatures, categorization, remount & clear');
}

// =============================================================================
// 3. Brazier / Slag Crucible & Alchemy Vat puddle spill, ticks, boss crack & reset
// =============================================================================
{
  const h = createHarness();
  const hero = makePlayer({ id: 'p1', team: 'crimson', x: -3, z: 0 });
  const grommak = makeEnemy({
    id: 'boss_1',
    x: C.brazierPuddleOffset,
    z: 0,
    hp: 1000,
    isBoss: true,
    worldBossId: 'grommak',
  });
  h.players.set(hero.id, hero);
  h.enemies.set(grommak.id, grommak);

  const brazier = makeFeature({ id: 'br1', kind: 'tippable_brazier', x: 0, z: 0 });
  h.sys.mountTileFeatures('tile_0_0', [brazier]);
  assert.equal(isFeatureHittable(brazier), true);

  h.sys.damageFeatureById('br1', 25, hero);
  assert.equal(brazier.phase, 'active');
  assert.equal(brazier.timer, C.brazierBurnSec);
  assert.ok(Math.abs(brazier.fxX - C.brazierPuddleOffset) < 0.001, 'brazier spills away from attacker (+X)');
  assert.equal(isFeatureHittable(brazier), false, 'active brazier ignores further hits');

  // Tick fires immediately on first update because tickTimer starts at 0
  h.sys.update(0.1);
  assert.equal(grommak.burning, true, 'brazier tick ignites enemy in puddle');
  assert.equal(grommak.ironhideCracked, true, 'brazier tick cracks Grommak ironhide');
  assert.equal(h.crackedBosses[0]?.reason, 'Brazier');
  assert.equal(h.enemyDamages.length, 1);
  assert.equal(h.enemyDamages[0].amount, C.brazierMobTickDamage);

  // Unowned brazier kills regular mob via killUnownedEnemy, never kills a boss
  h.sys.hittableFeatures[0].ownerId = null;
  const frailMob = makeEnemy({ id: 'm1', x: C.brazierPuddleOffset, z: 0, hp: 5 });
  h.enemies.set(frailMob.id, frailMob);
  grommak.hp = 5;
  h.sys.update(C.brazierTickSec);
  assert.equal(h.unownedKills.includes('m1'), true, 'unowned brazier kills non-boss mob');
  assert.equal(grommak.hp, 1, 'unowned brazier never lands killing blow on boss');

  // Advance through burn + relight -> ready
  h.sys.update(C.brazierBurnSec + 0.1);
  assert.equal(brazier.phase, 'spent');
  assert.equal(brazier.timer, C.brazierRelightSec);
  h.sys.update(C.brazierRelightSec + 0.1);
  assert.equal(brazier.phase, 'ready');
  assert.equal(brazier.fxX, brazier.x);

  // Alchemy Vat slows enemy, chills hero, cracks Grommak, resets after refill
  const vat = makeFeature({ id: 'vat1', kind: 'alchemy_vat', x: 0, z: 10 });
  const victimHero = makePlayer({ id: 'p2', team: 'cobalt', x: C.vatPuddleOffset, z: 10 });
  const grommak2 = makeEnemy({
    id: 'boss_2',
    x: C.vatPuddleOffset,
    z: 10,
    hp: 500,
    isBoss: true,
    worldBossId: 'grommak',
  });
  h.players.set(victimHero.id, victimHero);
  h.enemies.set(grommak2.id, grommak2);
  hero.x = -3;
  hero.z = 10;
  h.sys.mountTileFeatures('tile_0_0', [vat]);
  h.sys.damageFeatureById('vat1', 10, hero);
  assert.equal(vat.phase, 'active');
  assert.equal(vat.timer, C.vatSlowSec);
  h.sys.update(0.1);
  assert.ok(victimHero.activeBuffs.chilled >= C.vatHeroSlowRefreshSec, 'vat chills hero in puddle');
  assert.equal(grommak2.slowed, true, 'vat slows enemy in puddle');
  assert.equal(grommak2.ironhideCracked, true, 'vat cracks Grommak ironhide');
  h.sys.update(C.vatSlowSec + 0.1);
  assert.equal(vat.phase, 'spent');
  assert.equal(vat.timer, C.vatRefillSec);
  console.log('  ok  brazier & alchemy vat lifecycle');
}

// =============================================================================
// 4. Breakable Stall: HP wear-down, obstacle removal, gold drop, permanently spent
// =============================================================================
{
  const h = createHarness();
  const tile = makeBasicTile(0, 0, [
    { id: 'stall_obs', x: 5, z: 5, radius: 1.5, scale: 1, kind: 'market_stall' },
  ]);
  h.tiles.set('0,0', tile);
  const hero = makePlayer({ id: 'p1', x: 2, z: 5 });
  h.players.set(hero.id, hero);
  const stall = makeFeature({
    id: 'st1',
    tileId: tile.id,
    kind: 'breakable_stall',
    x: 5,
    z: 5,
    hp: C.stallHp,
    maxHp: C.stallHp,
    obstacleId: 'stall_obs',
  });
  h.sys.mountTileFeatures(tile.id, [stall]);

  h.sys.damageFeatureById('st1', C.stallHp - 10, hero);
  assert.equal(stall.phase, 'ready');
  assert.equal(stall.hp, 10);
  assert.equal(tile.obstacles.length, 1);

  h.sys.damageFeatureById('st1', 15, hero);
  assert.equal(stall.phase, 'spent');
  assert.equal(stall.hp, 0);
  assert.equal(tile.obstacles.length, 0, 'smashing stall removes its blocking obstacle');
  assert.equal(h.lootDrops.length, 1, 'smashing stall drops gold pile');
  assert.ok(
    h.lootDrops[0].value >= C.stallGoldMin && h.lootDrops[0].value <= C.stallGoldMax,
    'dropped gold within configured stall bounds'
  );

  // Stays permanently spent after long ticks
  h.sys.update(100);
  assert.equal(stall.phase, 'spent', 'breakable stall never respawns');
  console.log('  ok  breakable stall destruction & permanence');
}

// =============================================================================
// 5. Toppling Statue: wall placement, crush + push-out, cleanup on expire
// =============================================================================
{
  const h = createHarness();
  const tile = makeBasicTile(0, 0, [
    { id: 'statue_base', x: 0, z: 0, radius: 1.1, scale: 1, kind: 'pillar' },
  ]);
  h.tiles.set('0,0', tile);
  const attacker = makePlayer({ id: 'p1', x: 0, z: -4 }); // hits from -Z -> falls toward +Z
  const victim = makePlayer({ id: 'p2', team: 'cobalt', x: 0, z: C.statueWallFirstOffset, hp: 300 });
  const mob = makeEnemy({ id: 'e1', x: 0, z: C.statueWallFirstOffset + C.statueWallSpacing, hp: 120 });
  h.players.set(attacker.id, attacker);
  h.players.set(victim.id, victim);
  h.enemies.set(mob.id, mob);

  const statue = makeFeature({
    id: 'stat1',
    tileId: tile.id,
    kind: 'toppling_statue',
    x: 0,
    z: 0,
    obstacleId: 'statue_base',
  });
  h.sys.mountTileFeatures(tile.id, [statue]);
  h.sys.damageFeatureById('stat1', 10, attacker);

  assert.equal(statue.phase, 'active');
  assert.equal(statue.timer, C.statueWallSec);
  const fallenObs = tile.obstacles.filter((o) => o.kind === 'fallen_statue');
  assert.equal(fallenObs.length, C.statueWallSegments, 'places configured number of fallen_statue wall segments');
  assert.equal(victim.hp, 300 - C.statueCrushDamage, 'crushes hero under fallen wall');
  const heroBodyR = HERO_ROSTER[victim.heroClass].collisionRadius;
  assert.equal(
    h.sys.host.isPointWalkable(victim.x, victim.z, heroBodyR),
    true,
    'crushed hero is pushed out to walkable ground'
  );
  assert.equal(
    h.sys.host.isPointWalkable(mob.x, mob.z, 0.45),
    true,
    'crushed enemy is pushed out to walkable ground'
  );
  assert.equal(mob.hp, 120 - C.statueCrushDamage, 'crushes enemy under fallen wall');

  // Expiring active phase cleans up wall obstacles and starts reset cooldown
  h.sys.update(C.statueWallSec + 0.1);
  assert.equal(statue.phase, 'spent');
  assert.equal(statue.timer, C.statueResetSec);
  assert.equal(tile.obstacles.filter((o) => o.kind === 'fallen_statue').length, 0, 'wall obstacles cleared on expire');
  console.log('  ok  toppling statue crush, push-out & cleanup');
}

// =============================================================================
// 6. Deck features: Steam Vent, Signal Beacon, Tidal Sluice, Ice Sheet & Brush Stealth
// =============================================================================
{
  const h = createHarness();
  const tile = makeBasicTile(0, 0);
  h.tiles.set('0,0', tile);

  const p1 = makePlayer({ id: 'p1', team: 'crimson', x: 0, z: 0, hp: 200, maxHp: 300 });
  const p2 = makePlayer({ id: 'p2', team: 'cobalt', x: 25, z: 0, hp: 250, maxHp: 300 });
  h.players.set(p1.id, p1);
  h.players.set(p2.id, p2);

  // Steam vent triggers on proximity while ready
  const vent = makeFeature({ id: 'v1', kind: 'steam_vent', x: 0.5, z: 0 });
  h.sys.mountTileFeatures(tile.id, [vent]);
  h.sys.update(0.1);
  assert.equal(vent.phase, 'active', 'steam_vent erupts on hero proximity');
  assert.equal(vent.timer, 3.0, 'steam_vent does not decrement timer on eruption tick');
  assert.ok(h.radialPushes.some((p) => p.playerId === 'p1'), 'steam_vent pushes nearby hero');

  // Signal beacon: hit cleanses & heals ally + heals over time + builds owner team map + passive chill cleanse
  const beacon = makeFeature({ id: 'sig1', kind: 'signal_beacon', x: 10, z: 0 });
  p1.x = 11;
  p1.z = 0;
  p1.hp = 200;
  p1.activeBuffs.chilled = 3.0;
  p1.rootTimer = 1.5;
  h.sys.mountTileFeatures(tile.id, [beacon]);
  h.sys.damageFeatureById('sig1', 10, p1);
  assert.equal(beacon.phase, 'active');
  assert.equal(p1.activeBuffs.chilled, 0, 'signal_beacon cleanses chill on hit');
  assert.equal(p1.rootTimer, 0, 'signal_beacon cleanses root on hit');
  assert.equal(p1.hp, 218, 'signal_beacon bursts +18 heal to ally on hit');
  assert.equal(h.sys.buildFeatureOwnerTeamMap().get('sig1'), 'crimson');
  h.sys.update(1.0);
  assert.equal(p1.hp, 224, 'signal_beacon ticks +6 HP/s to teammates while active');

  // Tidal sluice: surges away from attacker, chills & pushes enemy and PvP-eligible opponent
  const sluice = makeFeature({ id: 'sl1', kind: 'tidal_sluice', x: 0, z: 0 });
  p1.x = -3;
  p1.z = 0;
  p2.x = 2.5;
  p2.z = 0;
  p2.hp = 250;
  const en = makeEnemy({ id: 'e_sl', x: 2.5, z: 0, hp: 100 });
  h.enemies.set(en.id, en);
  h.sys.mountTileFeatures(tile.id, [sluice]);
  h.sys.damageFeatureById('sl1', 10, p1);
  assert.equal(sluice.phase, 'active');
  assert.equal(sluice.timer, 2.5);
  assert.equal(en.hp, 76, 'tidal_sluice deals 24 damage to enemy');
  assert.ok(en.x > 5.0, 'tidal_sluice knocks enemy away from attacker');
  assert.equal(p2.hp, 226, 'tidal_sluice deals 24 PvP damage to opposing hero');
  assert.ok(p2.activeBuffs.chilled >= 2.0, 'tidal_sluice chills opposing hero');

  // Ice sheet passive patch: speeds hero, slows enemy
  const ice = makeFeature({ id: 'ice1', kind: 'ice_sheet', x: -12, z: 0 });
  p1.x = -12;
  p1.z = 0;
  p1.activeBuffs.speed = 0;
  en.x = -12;
  en.z = 0;
  en.slowTimer = 0;
  en.slowed = false;
  h.sys.mountTileFeatures(tile.id, [ice]);
  h.sys.update(0.1);
  assert.ok(p1.activeBuffs.speed >= 0.35, 'ice_sheet grants speed buff to hero');
  assert.equal(en.slowed, true, 'ice_sheet slows enemy');

  // Glowcap Brush concealment, revealHero, and enemy proximity reveal
  const brush = makeFeature({ id: 'br_1', kind: 'glowcap_brush', x: 0, z: -15, radius: 3.5 });
  p1.x = 0;
  p1.z = -15;
  p2.x = 20;
  p2.z = -15;
  h.sys.mountTileFeatures(tile.id, [brush]);
  h.sys.updateBrushConcealment(0.1);
  assert.equal(p1.concealed, true, 'hero inside glowcap_brush becomes concealed');

  h.sys.revealHero(p1.id, 1.5);
  assert.equal(p1.concealed, false, 'revealHero immediately clears concealed');
  h.sys.updateBrushConcealment(1.0);
  assert.equal(p1.concealed, false, 'hero stays revealed while timer > 0');
  h.sys.updateBrushConcealment(0.6);
  assert.equal(p1.concealed, true, 'hero re-conceals once reveal timer expires');

  p2.x = C.brushProximityReveal - 0.5;
  p2.z = -15;
  h.sys.updateBrushConcealment(0.1);
  assert.equal(p1.concealed, false, 'enemy hero within brushProximityReveal breaks concealment');
  console.log('  ok  deck features (vent, beacon, sluice, ice sheet) & brush stealth');
}

console.log('ALL TILE FEATURE SYSTEM & OBSTACLE SCALE TESTS PASSED!');
