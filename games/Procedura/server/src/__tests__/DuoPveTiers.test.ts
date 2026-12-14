import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import type { PlayerState, TileData } from '../../../shared/protocol.js';
import {
  BUDDY_AURA_CONFIG,
  FARM_SHARE_CONFIG,
  LEVEL_SCALING_CONFIG,
  MAX_HERO_LEVEL,
  SPAWNER_CONFIG,
  TILE_TIERS,
  XP_TO_NEXT_LEVEL,
  computeRespawnSeconds,
  computeTileDangerTier,
} from '../../../shared/balanceConfig.js';
import { ENEMY_CONFIGS } from '../game/enemyPackAI.js';

/**
 * Patch 0.5.0 duo PvE: tile tiers, sleeping spawners and wards, shared farm, Buddy Aura,
 * slower XP with a level cap, passable aggro and act-scaled respawns.
 */

function createMockIo(): Server {
  return { to: () => ({ emit: () => undefined }) } as unknown as Server;
}
function createMockSocket(id: string): Socket {
  return { id, join: () => undefined } as unknown as Socket;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function startRoom(code: string): { room: GameRoom; r: any; crimson: PlayerState[]; cobalt: PlayerState[] } {
  const room = new GameRoom(createMockIo(), code);
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('h1'));
  room.addPlayer(createMockSocket('h2'));
  room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'garrik', ready: true });
  room.handleLobbyUpdate('h2', { team: 'cobalt', heroClass: 'lyra', ready: true });
  room.handleDevFastForward({ targetElapsedSec: 5 });
  const r = room as any;
  clearInterval(r.tickInterval);
  const states: PlayerState[] = Array.from(r.players.values()).map((p: any) => p.state);
  return {
    room,
    r,
    crimson: states.filter((s) => s.team === 'crimson'),
    cobalt: states.filter((s) => s.team === 'cobalt'),
  };
}

function parkAllHeroes(r: any): void {
  // Move everyone far away (and out of bot control) so tests set exact positions
  for (const p of r.players.values()) {
    p.state.isBot = false;
    p.state.x = 900 + Math.random();
    p.state.z = 900;
    p.state.hp = p.state.maxHp;
  }
}

// 1. Tier rule
{
  const fountains = [
    { gridX: -2, gridZ: 0 },
    { gridX: 2, gridZ: 0 },
  ];
  assert.equal(computeTileDangerTier(-1, 0, false, fountains), 1, 'buffer tile is Tier I');
  assert.equal(computeTileDangerTier(-2, 1, false, fountains), 1, 'tile touching a fountain is Tier I');
  assert.equal(computeTileDangerTier(-1, 1, false, fountains), 2, 'distance 2 is Tier II');
  assert.equal(computeTileDangerTier(-1, -2, false, fountains), 3, 'distance 3 is Tier III');
  assert.equal(computeTileDangerTier(-2, 1, true, fountains), 2, 'a landmark beside a fountain is Tier II');
  assert.equal(computeTileDangerTier(-1, 1, true, fountains), 3, 'a landmark further out is Tier III');
  assert.ok(TILE_TIERS[3].spawnerHp > TILE_TIERS[2].spawnerHp && TILE_TIERS[2].spawnerHp > TILE_TIERS[1].spawnerHp);
  console.log('PASS tier rule');
}

// 2. XP curve, cap and respawn formula
{
  assert.equal(MAX_HERO_LEVEL, 10, 'level cap is 10');
  const total = XP_TO_NEXT_LEVEL.reduce((a, b) => a + b, 0);
  // Wave 4: Lv7->10 steps steepened +42.5% (713 / 827 / 969), so the cap needs ~4,080 XP
  assert.ok(total >= 4000 && total <= 4200, `Lv10 needs ~4,080 XP (got ${total})`);
  assert.equal(LEVEL_SCALING_CONFIG.ultimateUnlockLevel, 4, 'ultimate unlocks at Lv4 for everyone');
  assert.ok(computeRespawnSeconds(1, 1) >= 10 && computeRespawnSeconds(1, 3) <= 13, 'Act 1 ~10-12s');
  assert.ok(computeRespawnSeconds(2, 4) >= 16 && computeRespawnSeconds(2, 8) <= 22, 'Act 2 ~16-22s');
  assert.ok(computeRespawnSeconds(3, 8) >= 25 && computeRespawnSeconds(3, 10) === 30, 'Act 3 ~25-30s, capped');
  console.log('PASS XP curve and respawn formula');
}

// 3. Level-ups: capped, slower heal, no invisible stat bloat
{
  const { r, crimson } = startRoom('DPV3');
  const hero = crimson[0];
  hero.hp = 10;
  r.grantXp(hero, XP_TO_NEXT_LEVEL[0]);
  assert.equal(hero.level, 2);
  assert.ok(hero.hp < hero.maxHp * 0.5, 'level-up has no 30% heal (only the max-HP gain carries over)');
  r.grantXp(hero, 100000);
  assert.equal(hero.level, MAX_HERO_LEVEL, 'level stops at the cap');
  assert.equal(hero.xpToNext, 0, 'no XP bar at the cap');
  const baseHp = 224; // Barney Lv1
  assert.equal(hero.maxHp, baseHp + 9 * LEVEL_SCALING_CONFIG.hpPerLevel, '+18 HP per level (CR §2)');
  console.log('PASS level-ups');
}

// 4. Spawners sleep, wake with a tiered garrison, and are Warded by their own pack
{
  const { r, crimson } = startRoom('DPV4');
  parkAllHeroes(r);
  r.enemies.clear();
  r.telegraphs.clear();
  const sp = Array.from(r.spawners.values())[0] as any;
  assert.ok(sp, 'a starting tile has a spawner');
  const tile = Array.from(r.tiles.values()).find((t: any) => t.id === sp.tileId) as TileData;
  assert.ok(tile.dangerTier, 'placed tiles carry a danger tier');
  assert.equal(sp.maxHp, TILE_TIERS[tile.dangerTier!].spawnerHp, 'spawner HP comes from its tier');
  assert.equal(sp.awake, false, 'spawners start asleep');

  r.update(0.1);
  assert.equal(r.enemies.size, 0, 'nobody near: no mobs spawn');

  const hero = crimson[0];
  hero.x = sp.x + SPAWNER_CONFIG.wakeRadius - 2;
  hero.z = sp.z;
  r.update(0.1);
  assert.equal(sp.awake, true, 'a hero walking close wakes it');
  for (let i = 0; i < 16; i++) r.update(0.1); // portals take 1.2s
  const own = Array.from(r.enemies.values()).filter((e: any) => e.spawnerId === sp.id) as any[];
  assert.ok(own.length >= 3, `garrison pack arrived (${own.length})`);
  assert.ok(own.every((e) => e.tier === tile.dangerTier), 'garrison mobs carry the tile tier');

  // Ward: own mobs within range -> 70% less damage
  for (const e of own) {
    e.x = sp.x + 1;
    e.z = sp.z;
    e.provoked = false;
  }
  hero.x = sp.x + 30; // far enough that mobs stay idle, close enough to stay awake
  r.updateSpawners(0.05);
  assert.equal(sp.warded, true, 'pack standing close wards the spawner');
  const hpBefore = sp.hp;
  r.damageSpawner(sp, 100, hero);
  assert.equal(hpBefore - sp.hp, Math.round(100 * SPAWNER_CONFIG.wardDamageMult), 'warded damage is cut');
  for (const e of own) r.enemies.delete(e.id);
  r.updateSpawners(0.05);
  assert.equal(sp.warded, false, 'pack gone: ward drops');
  const hpBefore2 = sp.hp;
  r.damageSpawner(sp, 100, hero);
  assert.equal(hpBefore2 - sp.hp, 100, 'unwarded spawner takes full damage');
  console.log('PASS sleeping spawners and wards');
}

// 5. Shared farm: duo kills pay both heroes more than a solo kill in total; no XP orbs on the ground
{
  const { r, crimson } = startRoom('DPV5');
  parkAllHeroes(r);
  r.enemies.clear();
  r.loot.clear();
  const [a, b] = crimson;
  a.level = 1;
  b.level = 1;
  a.xp = 0;
  b.xp = 0;
  a.x = 0; a.z = 300;
  b.x = 900; b.z = 900;
  r.spawnEnemy('goblin', 1, 300, null, undefined, true, { tier: 2 });
  const mob = Array.from(r.enemies.values())[0] as any;
  assert.equal(mob.maxHp, Math.round(ENEMY_CONFIGS.goblin.hp * TILE_TIERS[2].hpMult), 'Tier II HP');
  assert.equal(mob.contactDamage, Math.round(ENEMY_CONFIGS.goblin.dmg * TILE_TIERS[2].dmgMult), 'Tier II damage');
  const goldA = a.gold;
  r.damageEnemy(mob, 99999, a);
  assert.equal(a.xp, TILE_TIERS[2].mobXp, 'solo kill: killer gets 100% XP');
  assert.equal(a.gold - goldA, TILE_TIERS[2].mobGold, 'solo kill: killer gets 100% gold');
  assert.ok(!Array.from(r.loot.values()).some((l: any) => l.kind === 'xp_orb' || l.kind === 'gold_pile'), 'no orbs or piles');

  a.xp = 0; b.xp = 0;
  b.x = 4; b.z = 300;
  r.spawnEnemy('goblin', 1, 300, null, undefined, true, { tier: 2 });
  const mob2 = Array.from(r.enemies.values())[0] as any;
  r.damageEnemy(mob2, 99999, a);
  const share = Math.round(TILE_TIERS[2].mobXp * FARM_SHARE_CONFIG.duoXpShare);
  assert.equal(a.xp, share, 'duo kill: killer gets the duo share');
  assert.equal(b.xp, share, 'duo kill: nearby ally gets the duo share too');
  assert.ok(a.xp + b.xp > TILE_TIERS[2].mobXp, 'duo total beats a solo kill');
  console.log('PASS shared farm');
}

// 6. Buddy Aura: mob hits are softer with an ally close by
{
  const { r, crimson } = startRoom('DPV6');
  parkAllHeroes(r);
  const [a, b] = crimson;
  a.x = 0; a.z = 300; a.armorStacks = 0; a.activeBuffs.shield = 0;
  a.heroClass = 'lyra';
  const cause = { kind: 'mob' as const, name: 'Goblin Raider', tier: 1 as const };
  a.hp = a.maxHp;
  r.damagePlayer(a, 100, 'enemy', undefined, cause);
  const soloLoss = a.maxHp - a.hp;
  b.x = 5; b.z = 300;
  a.hp = a.maxHp;
  r.damagePlayer(a, 100, 'enemy', undefined, cause);
  const duoLoss = a.maxHp - a.hp;
  assert.equal(soloLoss, 100, 'no ally: full mob damage');
  assert.equal(duoLoss, Math.round(100 * BUDDY_AURA_CONFIG.mobDamageMult), 'ally within 14m: 15% less');
  console.log('PASS Buddy Aura');
}

// 7. Aggro you can pass: the target sticks until someone beats its threat by 25%
{
  const { r, crimson } = startRoom('DPV7');
  parkAllHeroes(r);
  r.enemies.clear();
  const [tank, dps] = crimson;
  tank.x = 0; tank.z = 300;
  dps.x = 6; dps.z = 300;
  r.spawnEnemy('goblin', 3, 300, null, undefined, true, { tier: 3 });
  const mob = Array.from(r.enemies.values())[0] as any;
  r.damageEnemy(mob, 50, tank);
  let target = r.pickThreatTarget(mob, [tank, dps], dps);
  assert.equal(target.id, tank.id, 'first hitter holds aggro');
  r.damageEnemy(mob, 60, dps); // tank threat = 50 x 1.6 = 80, dps 60: not enough
  target = r.pickThreatTarget(mob, [tank, dps], dps);
  assert.equal(target.id, tank.id, 'aggro is sticky');
  r.damageEnemy(mob, 60, dps); // dps 120 > 80 x 1.25
  target = r.pickThreatTarget(mob, [tank, dps], tank);
  assert.equal(target.id, dps.id, 'big burst steals aggro');
  mob.tauntTargetId = tank.id;
  mob.tauntTimer = 2;
  target = r.pickThreatTarget(mob, [tank, dps], dps);
  assert.equal(target.id, tank.id, 'a taunt forces the target');
  console.log('PASS passable aggro');
}

// 8. Death: cause recorded, respawn scales, upgrades can be bought while dead
{
  const { r, crimson } = startRoom('DPV8');
  parkAllHeroes(r);
  const hero = crimson[0];
  hero.x = 0; hero.z = 300;
  hero.hp = 5;
  hero.armorStacks = 0;
  hero.activeBuffs.shield = 0;
  r.damagePlayer(hero, 50, 'enemy', undefined, { kind: 'mob', name: 'Watch Crossbowman', tier: 2 });
  assert.ok(hero.respawnTimer >= 10, 'respawn is at least 10s');
  assert.equal(hero.deathCause?.name, 'Watch Crossbowman', 'death overlay knows the killer');
  assert.equal(hero.deathCause?.tier, 2);
  hero.gold = 500;
  r.handleBuyUpgrade(hero.id, { upgradeType: 'damage' });
  assert.equal(hero.upgrades.damageTier, 1, 'dead heroes can buy Fountain upgrades from anywhere');
  console.log('PASS death cause, respawn and dead shopping');
}

console.log('=== DuoPveTiers: all passed ===');
