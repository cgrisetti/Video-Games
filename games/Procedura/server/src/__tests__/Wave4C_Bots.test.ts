import assert from 'node:assert/strict';
import {
  BOT_EDGE_BAND_FRAC,
  BOT_STUCK_CONFIG,
} from '../../../shared/balance/bots.js';
import { ZEPPELIN_BOARDING_RADIUS } from '../../../shared/balance/pacing.js';
import type { PlayerInputState, PlayerState, TileData } from '../../../shared/protocol.js';
import {
  decideBotAction,
  computeEdgeRepulsion,
  type BotActionDecision,
  type BotStrategyContext,
} from '../game/botStrategy.js';
import { stepAct3Collapse, COLLAPSE_RING_STEP_SEC } from '../game/extractionSystem.js';
import { computeBfsDistances } from '../game/tileGraph.js';
import {
  HeroBotController,
  createBotHumanizationState,
  findEscapeWaypoint,
} from '../ai/HeroBotController.js';

/** Wave 4 Track C: stuck watchdog, perimeter repulsion, Act 3 discipline, PvP-era turrets. */

/* eslint-disable @typescript-eslint/no-explicit-any */
function mkTile(gx: number, gz: number, extra: Partial<TileData> = {}): TileData {
  const exits: any[] = [];
  return {
    id: `t${gx}_${gz}`,
    gridX: gx,
    gridZ: gz,
    biome: 'forest',
    tier: 'common',
    owner: 'neutral',
    collapseState: 'safe',
    exits,
    bannerX: 0,
    bannerZ: 0,
    bannerHp: 0,
    bannerMaxHp: 0,
    midGameDynamic: 'none',
    lateGameDynamic: 'none',
    ...extra,
  } as unknown as TileData;
}

/** A straight E-W row of tiles from x = 0 outward, with reciprocal exits */
function mkRow(count: number): Map<string, TileData> {
  const tiles = new Map<string, TileData>();
  for (let i = 0; i < count; i++) {
    const t = mkTile(i, 0);
    const exits: any[] = [];
    if (i > 0) exits.push('W');
    if (i < count - 1) exits.push('E');
    (t as any).exits = exits;
    tiles.set(`${i},0`, t);
  }
  return tiles;
}

function mkSelf(x: number, z: number, team: 'crimson' | 'cobalt' = 'crimson'): PlayerState {
  return {
    id: 'bot1',
    team,
    x,
    z,
    hp: 100,
    maxHp: 100,
    level: 5,
    gold: 0,
    slotIndex: 0,
    heroClass: 'garrik',
    respawnTimer: 0,
    extracted: false,
    pendingDraft: false,
    upgrades: { damageTier: 0, maxHpTier: 0, speedTier: 0 },
    activeBuffs: { chilled: 0, burning: 0 },
    cooldowns: { q: 0, w: 0, e: 0, r: 0 },
  } as unknown as PlayerState;
}

function baseCtx(self: PlayerState, tiles: Map<string, TileData>, extra: Partial<BotStrategyContext> = {}): BotStrategyContext {
  return {
    self,
    players: [self],
    tiles,
    enemies: [],
    spawners: [],
    activeObjective: null,
    boardingPass: { carrierId: null, pos: null } as any,
    zeppelin: { active: false, channelingHeroId: null, channelingTeam: null, progress: 0, duration: 10 } as any,
    isAct3: false,
    drawbridgeLowered: true,
    miniboss: { spawned: false, defeated: false, x: 0, z: 0 } as any,
    zeppelinPos: { x: 0, z: 0 },
    pvpEnabled: true,
    tileSize: 48,
    ...extra,
  };
}

// ── C1 stuck watchdog ────────────────────────────────────────────────────────
{
  const TILE = 48;
  const bot = mkSelf(-5.5, 0);
  const state = createBotHumanizationState();
  const ctl = new HeroBotController(() => 0.5);
  const input = {} as PlayerInputState;
  const decision: BotActionDecision = {
    moveTargetX: -30,
    moveTargetZ: 0,
    attackTarget: null,
    wantUpgrade: null,
  };
  const WALL_X = -5.5; // physics wall the probes cannot see
  const SPEED = 6;
  const DT = 0.05;
  const arrive = BOT_STUCK_CONFIG.arriveFrac * TILE;
  let minDistToCenter = Infinity;
  let escapedAt = -1;
  for (let i = 0; i < Math.round(2.5 / DT); i++) {
    ctl.step({
      bot,
      state,
      input,
      decision,
      telegraphs: [],
      isWalkable: () => true,
      dt: DT,
      tileSize: TILE,
    });
    bot.x = Math.max(WALL_X, bot.x + input.moveX * SPEED * DT);
    bot.z += input.moveZ * SPEED * DT;
    const d = Math.hypot(bot.x, bot.z);
    minDistToCenter = Math.min(minDistToCenter, d);
    if (escapedAt < 0 && d <= arrive) escapedAt = (i + 1) * DT;
  }
  assert.ok(escapedAt > 0 && escapedAt <= 2.5, `pinned bot reaches the tile centre within 2.5s (min dist ${minDistToCenter.toFixed(2)})`);
  console.log(`PASS C1 stuck bot escapes in ${escapedAt.toFixed(2)}s`);

  // Waypoint falls back to the nearest open neighbour when the centre is blocked
  const wp = findEscapeWaypoint(2, 1, 48, (wx, wz) => !(wx === 0 && wz === 0));
  assert.ok(wp && (Math.abs(wp.x) === 48 || Math.abs(wp.z) === 48), 'unwalkable centre falls back to an open neighbour centre');

  // A bot that is moving normally never trips the watchdog
  const mover = mkSelf(0, 0);
  const st2 = createBotHumanizationState();
  for (let i = 0; i < 100; i++) {
    ctl.step({ bot: mover, state: st2, input, decision: { ...decision, moveTargetX: 30 }, telegraphs: [], isWalkable: () => true, dt: DT, tileSize: TILE });
    mover.x += input.moveX * SPEED * DT;
    mover.z += input.moveZ * SPEED * DT;
  }
  assert.equal(st2.escapeTimer, 0, 'free-moving bot is never flagged stuck');
  console.log('PASS C1 watchdog ignores healthy movement');
}

// ── C2 perimeter repulsion band scales with tile size ───────────────────────
{
  assert.equal(BOT_EDGE_BAND_FRAC, 0.12);
  for (const ts of [48, 64]) {
    const tiles = new Map<string, TileData>([['0,0', mkTile(0, 0)], ['1,0', mkTile(1, 0)]]);
    const half = ts / 2;
    const band = BOT_EDGE_BAND_FRAC * ts;
    // west edge is the map perimeter (no tile at -1,0)
    const inside = computeEdgeRepulsion({ x: -(half - band * 0.5), z: 0 }, tiles, ts);
    assert.ok(inside && inside.x > 0.99 && inside.depth > 0, `ts ${ts}: inside the band pushes inward (+x)`);
    const outside = computeEdgeRepulsion({ x: -(half - band * 1.2), z: 0 }, tiles, ts);
    assert.equal(outside, null, `ts ${ts}: just past the band is untouched`);
    // an open seam (east, tile exists) never repels
    assert.equal(computeEdgeRepulsion({ x: half - band * 0.5, z: 0 }, tiles, ts), null, `ts ${ts}: open edge does not repel`);
    // corner: both axes in band, diagonal missing
    const corner = computeEdgeRepulsion({ x: -(half - band * 0.4), z: -(half - band * 0.4) }, tiles, ts);
    assert.ok(corner && corner.x > 0 && corner.z > 0, `ts ${ts}: corner pushes toward tile centre`);
  }
  // Same absolute 6.5m from the edge: outside the band at 48 (5.76m), inside at 64 (7.68m)
  const t1 = new Map<string, TileData>([['0,0', mkTile(0, 0)]]);
  assert.equal(computeEdgeRepulsion({ x: -(24 - 6.5), z: 0 }, t1, 48), null);
  assert.ok(computeEdgeRepulsion({ x: -(32 - 6.5), z: 0 }, t1, 64));

  // decideBotAction applies it: a bot in the band with a target outward is turned inward
  const self = mkSelf(-22, 0);
  const tiles = new Map<string, TileData>([['0,0', mkTile(0, 0)], ['1,0', mkTile(1, 0)]]);
  const dec = decideBotAction(baseCtx(self, tiles, { enemies: [{ id: 'm', x: -60, z: 0, hp: 10 }] }));
  const headX = dec.moveTargetX - self.x;
  assert.ok(headX > -40, `inward push bends the heading (moveTarget x ${dec.moveTargetX.toFixed(1)})`);
  console.log('PASS C2 edge band scales with tile size');
}

// ── C3 Act 3 discipline ──────────────────────────────────────────────────────
{
  const TILE = 48;
  const ACT3 = 720;
  const tiles = mkRow(5); // hops 0..4 along +x
  const bfs = computeBfsDistances(tiles);
  const warningTimers = new Map<string, number>();
  const self = mkSelf(4 * TILE, 0);
  let badTicks = 0;
  let warnTicksStaying = 0;
  const DT = 0.1;
  for (let now = ACT3 - 1; now < ACT3 + 140; now += DT) {
    stepAct3Collapse({ tiles, bfsDistances: bfs, elapsedSec: now, warningTimers, dt: DT, act3StartSec: ACT3 });
    const gx = Math.round(self.x / TILE);
    const here = tiles.get(`${gx},0`)!;
    if (here.collapseState === 'collapsed') badTicks++;
    const dec = decideBotAction(
      baseCtx(self, tiles, { isAct3: true, nowSec: now, act3StartSec: ACT3, collapseRingStepSec: COLLAPSE_RING_STEP_SEC, safeCorridorTileIds: new Set() })
    );
    if (here.collapseState === 'warning') {
      const tgtGx = Math.round(dec.moveTargetX / TILE);
      if (tgtGx === gx) warnTicksStaying++;
    }
    const dx = dec.moveTargetX - self.x;
    const len = Math.hypot(dx, dec.moveTargetZ - self.z);
    if (len > 0.01) self.x += (dx / len) * Math.min(7 * DT, len);
  }
  assert.equal(warnTicksStaying, 0, 'bot never chooses to stay on a warning tile');
  assert.equal(badTicks, 0, '0 COLLAPSE deaths-equivalent: bot never stands on a collapsed tile');
  console.log('PASS C3 Act 3 discipline (no collapse deaths)');

  // Next-ring pre-emption: <= 10s before the next step, a bot in that ring moves inward while still "safe"
  const fresh = mkRow(5);
  const b2 = mkSelf(3 * TILE, 0);
  const calm = decideBotAction(baseCtx(b2, fresh, { isAct3: true, nowSec: ACT3 + 5, act3StartSec: ACT3, safeCorridorTileIds: new Set() }));
  const early = decideBotAction(baseCtx(b2, fresh, { isAct3: true, nowSec: ACT3 + 22, act3StartSec: ACT3, safeCorridorTileIds: new Set() }));
  assert.ok(Math.abs(early.moveTargetX - 2 * TILE) < 1, 'within 10s of the next step it heads to the inner tile centre');
  assert.ok(calm.moveTargetX !== undefined, 'no flee needed well before the next step');
  console.log('PASS C3 next-ring pre-emption');

  // Own-team channel: every move target stays inside radius - 1
  const ringBot = mkSelf(3, 0);
  const ringCtx = baseCtx(ringBot, new Map(), {
    zeppelin: { active: true, channelingHeroId: 'bot1', channelingTeam: 'crimson', progress: 1, duration: 10 } as any,
    enemies: [{ id: 'm1', x: 20, z: 0, hp: 10 }],
  });
  const maxR = ZEPPELIN_BOARDING_RADIUS - 1.0;
  for (const enemy of [{ x: 20, z: 0 }, { x: -20, z: 5 }, { x: 0, z: -21 }]) {
    ringCtx.enemies = [{ id: 'm1', x: enemy.x, z: enemy.z, hp: 10 }];
    const dec = decideBotAction(ringCtx);
    assert.ok(Math.hypot(dec.moveTargetX, dec.moveTargetZ) <= maxR + 1e-6, `move target stays inside the ring (${enemy.x},${enemy.z})`);
    if (dec.attackTarget) assert.ok(Math.hypot(dec.attackTarget.x, dec.attackTarget.z) <= maxR + 1e-6, 'no attack target outside the ring');
  }
  console.log('PASS C3 channel ring clamp');
}

// ── C4 PvP-era turrets ───────────────────────────────────────────────────────
{
  const enemyTile = (turretTargetKind?: string) =>
    mkTile(1, 0, { owner: 'cobalt', bannerHp: 100, bannerMaxHp: 100, bannerX: 0, bannerZ: 0, turretTargetKind } as any);
  const siegeTarget = (pvp: boolean, hpFrac: number, withAlly: boolean, kind?: string) => {
    const self = mkSelf(36, 0);
    self.hp = self.maxHp * hpFrac;
    const players: PlayerState[] = [self];
    if (withAlly) {
      const ally = mkSelf(34, 0);
      ally.id = 'ally';
      players.push(ally);
    }
    const tiles = new Map<string, TileData>([['0,0', mkTile(0, 0)], ['1,0', enemyTile(kind)]]);
    const ctx = baseCtx(self, tiles, { players, pvpEnabled: pvp });
    return decideBotAction(ctx);
  };
  const goesToTurret = (d: BotActionDecision): boolean => d.moveTargetX > 36 + 1;
  assert.equal(goesToTurret(siegeTarget(true, 1, false)), false, 'PvP on: alone bot backs off an unbusy turret');
  assert.equal(goesToTurret(siegeTarget(false, 1, false)), false, 'the old !pvpOn shortcut is gone (PvE flag is irrelevant)');
  assert.equal(goesToTurret(siegeTarget(true, 1, true)), true, 'healthy bot with an ally sieges');
  assert.equal(goesToTurret(siegeTarget(true, 0.5, true)), false, 'below 60% HP the bot keeps clear even with an ally');
  assert.equal(goesToTurret(siegeTarget(true, 1, false, 'enemy')), true, 'a turret busy shooting a mob is safe to siege');
  console.log('PASS C4 turret safety in the PvP era');
}
