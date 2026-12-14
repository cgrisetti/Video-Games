import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import { HERO_ROSTER, type PlayerState, type TileData } from '../../../shared/protocol.js';
import { COMBAT_PACING } from '../../../shared/balanceConfig.js';
import { SHOP_ITEMS, SHOPS, getTileShopAnchor } from '../../../shared/shopCatalog.js';
import { MapGridAndSpineBuilder, getSocketHemisphere } from '../game/MapGridAndSpineBuilder.js';
import { setPvpDamageEnabled } from '../game/teamRules.js';
import {
  BANNER_MAX_HP,
  TURRET_COOLDOWN,
  TURRET_RANGE,
  computeTurretHeroDamage,
  stepTerritoryTick,
  type HeroAggressionLog,
} from '../game/territorySystem.js';

function createMockIo(sent: Array<{ event: string; payload: unknown }> = []): Server {
  return {
    to: () => ({
      emit: (event: string, payload: unknown) => {
        sent.push({ event, payload });
      },
    }),
  } as unknown as Server;
}

function createMockSocket(id: string): Socket {
  return { id, join: () => undefined } as unknown as Socket;
}

function makeTurretTile(owner: 'crimson' | 'cobalt'): TileData {
  return {
    id: 'tile_t',
    gridX: 0,
    gridZ: 0,
    bannerX: 0,
    bannerZ: 0,
    owner,
    bannerHp: BANNER_MAX_HP,
    bannerMaxHp: BANNER_MAX_HP,
    turretCooldown: 0,
    collapseState: 'stable',
  } as unknown as TileData;
}

function makeHero(id: string, team: 'crimson' | 'cobalt', x: number, z: number): PlayerState {
  return {
    id,
    team,
    x,
    z,
    hp: 150,
    maxHp: 150,
    respawnTimer: 0,
    extracted: false,
    isPlacingTile: false,
  } as unknown as PlayerState;
}

/** Ticks one turret until it fires (it has to turn to face the target first). */
function tickUntilShot(
  tile: TileData,
  players: PlayerState[],
  enemies: Array<{ id: string; x: number; z: number; hp: number }>,
  elapsedSec: number,
  aggression?: HeroAggressionLog
) {
  for (let i = 0; i < 120; i++) {
    const res = stepTerritoryTick({
      dt: 0.05,
      dripTimer: 99,
      tiles: [tile],
      players,
      enemies,
      elapsedSec,
      aggression,
    });
    if (res.turretShots.length > 0) return res.turretShots[0];
  }
  return null;
}

function runTurretTests(): void {
  // Numbers: 4-6 bolts kill a squishy hero
  const squishyLv3 = 150 + 2 * 18; // Abuelo/Brrr-gitta at 2:30
  let dealt = 0;
  let bolts = 0;
  while (dealt < squishyLv3) dealt += computeTurretHeroDamage(150, bolts++);
  assert.ok(bolts >= 4 && bolts <= 6, `squishy at 2:30 dies to ${bolts} bolts (want 4-6)`);
  const squishyLate = 150 + 5 * 18 + 32;
  dealt = 0;
  bolts = 0;
  while (dealt < squishyLate) dealt += computeTurretHeroDamage(510, bolts++);
  assert.ok(bolts >= 4 && bolts <= 6, `squishy at 8:30 dies to ${bolts} bolts (want 4-6)`);
  assert.equal(computeTurretHeroDamage(150, 99), computeTurretHeroDamage(150, 0) * 3, 'ramp caps at 3x');
  assert.ok(BANNER_MAX_HP >= 3.5 * 170 && BANNER_MAX_HP <= 5 * 170, 'turret HP is 3.5x-5x hero average');

  // Priority: mobs before heroes; heroes ignored while PvP is off (Act 1)
  setPvpDamageEnabled(false);
  {
    const tile = makeTurretTile('crimson');
    const rival = makeHero('rival', 'cobalt', 4, 0);
    const shot = tickUntilShot(tile, [rival], [], 60);
    assert.equal(shot, null, 'Act 1: turrets never shoot heroes');
    const mobShot = tickUntilShot(tile, [rival], [{ id: 'mob1', x: 0, z: 6, hp: 50 }], 60);
    assert.equal(mobShot?.targetKind, 'enemy', 'Act 1: turrets shoot mobs');
  }

  setPvpDamageEnabled(true);
  {
    const tile = makeTurretTile('crimson');
    const rival = makeHero('rival', 'cobalt', 3, 0);
    const shot = tickUntilShot(tile, [rival], [{ id: 'mob1', x: 0, z: 10, hp: 50 }], 200);
    assert.equal(shot?.targetKind, 'enemy', 'closest mob beats an idle enemy hero');
  }
  {
    // An enemy hero hitting our ally gets shot first, switching at once
    const tile = makeTurretTile('crimson');
    const rival = makeHero('rival', 'cobalt', 3, 0);
    const ally = makeHero('ally', 'crimson', 5, 0);
    const aggression: HeroAggressionLog = new Map([['rival', { victimId: 'ally', at: 200 }]]);
    const shot = tickUntilShot(tile, [rival, ally], [{ id: 'mob1', x: 0, z: 2, hp: 50 }], 200, aggression);
    assert.equal(shot?.targetId, 'rival', 'aggressor hero overrides the mob target');
    const muzzleDist = Math.hypot(shot!.originX, shot!.originZ);
    assert.ok(muzzleDist > 1.4 && muzzleDist < 1.8, 'bolt leaves from the muzzle tip');
  }
  {
    // Ramp: consecutive hits on the same hero grow by 25%
    const tile = makeTurretTile('crimson');
    const rival = makeHero('rival', 'cobalt', 0, 5);
    const first = tickUntilShot(tile, [rival], [], 150)!;
    const second = tickUntilShot(tile, [rival], [], 150 + TURRET_COOLDOWN)!;
    assert.equal(second.damage, Math.round(first.damage * 1.25), 'second bolt does 25% more');
    // Out of range: no shot
    rival.x = TURRET_RANGE + 2;
    assert.equal(tickUntilShot(tile, [rival], [], 155), null, 'out-of-range heroes are safe');
  }
  {
    // The ballista turns smoothly (capped rate), it doesn't snap
    const tile = makeTurretTile('crimson');
    tile.turretYaw = 0;
    const rival = makeHero('rival', 'cobalt', 0, -6); // directly behind (yaw = pi)
    stepTerritoryTick({ dt: 0.05, dripTimer: 99, tiles: [tile], players: [rival], elapsedSec: 200 });
    assert.ok(Math.abs(tile.turretYaw!) < 0.5, 'one tick turns only a little');
  }
  setPvpDamageEnabled(false);
  console.log('PASS: Banner turret numbers, target priority, ramp, muzzle and smooth turning.');
}

function lastShop(sent: Array<{ event: string; payload: unknown }>): { ok: boolean; message: string } {
  const hits = sent.filter((m) => m.event === 'shop_result');
  return hits[hits.length - 1].payload as { ok: boolean; message: string };
}

function startPlayingRoom(code: string, sent: Array<{ event: string; payload: unknown }>) {
  const room = new GameRoom(createMockIo(sent), code);
  room.addPlayer(createMockSocket('h1'));
  room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'vaelen', ready: true });
  const r = room as any;
  clearInterval(r.tickInterval);
  return { room, r };
}

function runShopTests(): void {
  const sent: Array<{ event: string; payload: unknown }> = [];
  const { room, r } = startPlayingRoom('SHOP1', sent);
  r.phase = 'playing';
  const me: PlayerState = r.players.get('h1').state;
  const fountain = MapGridAndSpineBuilder.getTeamFountainWorldPos('crimson');

  // Out of range: denied with a reason
  me.x = 0;
  me.z = 0;
  me.gold = 500;
  room.handleBuyShopItem('h1', { itemId: 'healing_draught' });
  let last = lastShop(sent) as { ok: boolean; message: string };
  assert.equal(last.ok, false);
  assert.match(last.message, /fountain/i);

  // In range: bought, gold spent, restock timer set, effect applied
  me.x = fountain.x + 3;
  me.z = fountain.z;
  me.hp = 10;
  room.handleBuyShopItem('h1', { itemId: 'healing_draught' });
  last = lastShop(sent) as { ok: boolean; message: string };
  assert.equal(last.ok, true, last.message);
  assert.equal(me.gold, 500 - SHOP_ITEMS.healing_draught.cost);
  assert.ok(me.hp > 10, 'healing draught heals');
  assert.ok((me.shopCooldowns?.healing_draught ?? 0) > 0, 'restock timer starts');

  // Restocking: denied
  room.handleBuyShopItem('h1', { itemId: 'healing_draught' });
  assert.equal((lastShop(sent) as { ok: boolean }).ok, false);

  // Too poor: denied
  me.gold = 5;
  room.handleBuyShopItem('h1', { itemId: 'aegis_charm' });
  last = lastShop(sent) as { ok: boolean; message: string };
  assert.equal(last.ok, false);
  assert.match(last.message, /gold/i);

  // Upgrades send a result too
  me.gold = 500;
  room.handleBuyUpgrade('h1', { upgradeType: 'damage' });
  last = lastShop(sent) as { ok: boolean; message: string };
  assert.equal(last.ok, true);
  assert.equal(me.upgrades.damageTier, 1);

  // Tile shop: needs a claimed landmark tile and standing at the stall
  const tile = Array.from(r.tiles.values() as Iterable<TileData>).find((t) => t.gridX < 0) as TileData;
  tile.tier = 'landmark';
  tile.midGameDynamic = 'war_forge_aura';
  tile.owner = 'cobalt';
  const anchor = getTileShopAnchor(tile);
  me.x = anchor.x;
  me.z = anchor.z;
  me.gold = 500;
  room.handleBuyShopItem('h1', { itemId: 'forge_whetstone', tileId: tile.id });
  assert.equal((lastShop(sent) as { ok: boolean }).ok, false, 'rival-held tile shop is closed');
  tile.owner = 'crimson';
  room.handleBuyShopItem('h1', { itemId: 'healing_draught', tileId: tile.id });
  assert.equal((lastShop(sent) as { ok: boolean }).ok, false, 'tile shops only sell their own stock');
  room.handleBuyShopItem('h1', { itemId: 'forge_whetstone', tileId: tile.id });
  assert.equal((lastShop(sent) as { ok: boolean }).ok, true, 'claimed War Forge sells its stock');
  assert.ok(me.activeBuffs.damage > 0, 'whetstone grants Might');
  assert.ok(SHOPS.war_forge.itemIds.length === 3);
  console.log('PASS: Fountain and tile shop purchases (range, gold, restock, ownership, effects).');
}

function runAct1Tests(): void {
  const sent: Array<{ event: string; payload: unknown }> = [];
  const { room, r } = startPlayingRoom('ACT1B', sent);
  // Finish the opening draft the way a match would (bots take their own turns)
  room.handleCastDeckVote('h1', { deckId: 'ironpeak_delve', lock: true });
  for (let i = 0; i < 400 && r.phase !== 'playing'; i++) {
    if (r.phase === 'opening_draft' && r.openingDraft.currentPickerId === 'h1') {
      room.handleOpeningDraftAiAssist('h1');
    }
    r.update(0.1);
  }
  assert.equal(r.phase, 'playing');
  const placedTeams = r.openingDraft.placedOrder.map((rec: { gridX: number; gridZ: number }) =>
    getSocketHemisphere(rec.gridX, rec.gridZ)
  );
  assert.ok(placedTeams.includes('crimson') && placedTeams.includes('cobalt'), 'opening draft reaches both halves');

  // A cobalt bot is handed a Tile Scroll draft in Act 1: it places on its own half, after thinking
  const bot = Array.from(r.players.values() as Iterable<any>).find(
    (p) => p.state.isBot && p.state.team === 'cobalt'
  );
  const tilesBefore = r.tiles.size;
  const opened = r.triggerFrozenTilePlacement(bot, 'scroll', bot.state.x, bot.state.z);
  assert.equal(opened, true, 'bot gets a draft from a scroll');
  r.updatePlayerLifecycle(bot, 0.1);
  assert.equal(r.tiles.size, tilesBefore, 'bot thinks before placing');
  for (let i = 0; i < 40 && bot.state.pendingDraft; i++) r.updatePlayerLifecycle(bot, 0.1);
  assert.equal(r.tiles.size, tilesBefore + 1, 'bot placed its tile');
  const newest = Array.from(r.tiles.values() as Iterable<TileData>).sort((a, b) => b.placedAt - a.placedAt)[0];
  assert.ok(newest.gridX + newest.gridZ >= 1, 'bot placed on its own (cobalt) diagonal hemisphere');

  // Act 1 spawner kills drop a Tile Scroll, capped and spaced out
  const lootBefore = Array.from(r.loot.values() as Iterable<{ kind: string }>).filter((l) => l.kind === 'tile_scroll').length;
  r.maybeDropAct1TileScroll('cobalt', 60, 0);
  r.maybeDropAct1TileScroll('cobalt', 60, 0);
  const lootAfter = Array.from(r.loot.values() as Iterable<{ kind: string }>).filter((l) => l.kind === 'tile_scroll').length;
  assert.equal(lootAfter - lootBefore, 1, 'second drop waits for the cooldown');

  // Hero speed cut: 0.68 x base, so heroes stay faster than the quickest mob (goblin 4.59)
  assert.equal(COMBAT_PACING.heroMoveSpeedMult, 0.68);
  assert.ok(HERO_ROSTER.garrik.moveSpeed * 1.15 > 4.59);
  console.log('PASS: Act 1 bot drafting (opening turns, scroll drafts, own-half placement) and scroll drops.');
}

runTurretTests();
runShopTests();
runAct1Tests();
console.log('ALL TURRET, SHOP & ACT 1 DRAFTING TESTS PASSED!');
process.exit(0);
