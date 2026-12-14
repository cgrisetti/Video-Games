/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { TILE_WORLD_SIZE, type PlayerState, type TileData } from '../../../shared/protocol.js';
import {
  ACT2_START_SEC,
  ACT2_WARNING_SEC,
  ACT3_START_SEC,
  ACT3_TELEGRAPH_SEC,
  BASE_CHANNEL_DURATION,
  COLLAPSE_FULL_DPS,
  COLLAPSE_WARNING_DPS,
  CRUCIBLE_TELEGRAPH_DURATION_SEC,
  EARLY_IGNITION_REQUIRED_ACES,
  MATCH_HARD_CAP_SEC,
  MINIBOSS_SPAWN_SEC,
  OBJECTIVE_TELEGRAPH_SEC,
  OBJECTIVE_TIMES,
  ONE_MINUTE_WARNING_SEC,
  PASS_CHANNEL_DURATION,
} from '../../../shared/balance/pacing.js';
import {
  EARLY_IGNITION_REQUIRED_TILES,
  ZEPPELIN_ZONE_CENTER,
  computeActPhase,
  computeCollapseFogDps,
  stepZeppelinChannel,
} from '../game/extractionSystem.js';
import { MatchStateMachine } from '../game/MatchStateMachine.js';
import {
  TURRET_BASE_DAMAGE,
  TURRET_DAMAGE_GROWTH_START_SEC,
  computeTurretHeroDamage,
} from '../game/territorySystem.js';
import { GameRoom } from '../GameRoom.js';
import { NarratorDirector } from '../narrator/NarratorDirector.js';

function createMockIo(): Server {
  return { to: () => ({ emit: () => undefined }) } as unknown as Server;
}
function createMockSocket(id: string): Socket {
  return { id, join: () => undefined } as unknown as Socket;
}

function startRoom(code: string): { room: GameRoom; r: any } {
  const room = new GameRoom(createMockIo(), code);
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('h1'));
  room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'garrik', ready: true });
  room.handleDevFastForward({});
  const r = room as any;
  clearInterval(r.tickInterval);
  assert.equal(r.phase, 'playing');
  return { room, r };
}

console.log('=== Wave 4 Track A: Pacing, Objectives, PvP Window, Channel & Collapse Fog ===');

// A1. Act timers
{
  assert.equal(ACT2_WARNING_SEC, 250);
  assert.equal(ACT2_START_SEC, 270);
  assert.equal(ACT3_TELEGRAPH_SEC, 705);
  assert.equal(ACT3_START_SEC, 720);
  assert.equal(ONE_MINUTE_WARNING_SEC, 840);
  assert.equal(MATCH_HARD_CAP_SEC, 900);
  assert.equal(MINIBOSS_SPAWN_SEC, 720);
  assert.equal(computeActPhase(269.9, false), 'ACT1_LAND_GRAB');
  assert.equal(computeActPhase(270, false), 'ACT2_TURF_WAR');
  assert.equal(computeActPhase(719.9, false), 'ACT2_TURF_WAR');
  assert.equal(computeActPhase(720, false), 'ACT3_EXTRACTION');
  assert.equal(computeActPhase(100, true), 'FINISHED');

  // Drawbridge warning fires 20s before it drops
  const sm = new MatchStateMachine();
  assert.equal(sm.step(249.9, 0.1).drawbridgeWarningJustFired, false);
  const warn = sm.step(250, 0.1);
  assert.equal(warn.drawbridgeWarningJustFired, true);
  assert.equal(warn.drawbridgeJustDropped, false);
  assert.equal(ACT2_START_SEC - ACT2_WARNING_SEC, 20);
  assert.equal(sm.step(269.9, 0.1).drawbridgeJustDropped, false);
  assert.equal(sm.step(270, 0.1).drawbridgeJustDropped, true);

  // Normal Act 3: telegraph at 705, start at 720
  const sm2 = new MatchStateMachine();
  assert.equal(sm2.step(704.9, 0.1).crucibleTelegraphJustStarted, false);
  const tele = sm2.step(705, 0.1);
  assert.equal(tele.crucibleTelegraphJustStarted, true);
  assert.equal(tele.earlyIgnitionJustTriggered, false);
  assert.equal(sm2.step(719.9, 0.1).act3JustStarted, false);
  assert.equal(sm2.step(720, 0.1).act3JustStarted, true);
  console.log('PASS A1: Act timers 250 / 270 / 705 / 720 / 840 / 900 and phase boundaries.');
}

// A2. Early Ignition window: 270 <= t <= 705, >= 17 tiles, >= 3 Aces
{
  assert.equal(EARLY_IGNITION_REQUIRED_TILES, 17);
  assert.equal(EARLY_IGNITION_REQUIRED_ACES, 3);
  const ready = { placedTiles: 17, claimedAces: 3 };

  const tooEarly = new MatchStateMachine();
  assert.equal(tooEarly.step(269.9, 0.1, false, ready).earlyIgnitionJustTriggered, false, 'no ignition before 270');

  const atStart = new MatchStateMachine();
  const startEv = atStart.step(270, 0.1, false, ready);
  assert.equal(startEv.earlyIgnitionJustTriggered, true, 'ignition allowed at exactly 270');
  assert.equal(atStart.getEffectiveAct3StartSec(), 270 + CRUCIBLE_TELEGRAPH_DURATION_SEC, 'Act 3 begins 15s later');

  const atEnd = new MatchStateMachine();
  assert.equal(atEnd.step(705, 0.1, false, ready).earlyIgnitionJustTriggered, true, 'ignition allowed at exactly 705');

  const tooLate = new MatchStateMachine();
  const lateEv = tooLate.step(705.5, 0.1, false, ready);
  assert.equal(lateEv.earlyIgnitionJustTriggered, false, 'no ignition after 705');
  assert.equal(tooLate.isEarlyCrucibleIgnited(), false);

  const fewTiles = new MatchStateMachine();
  assert.equal(fewTiles.step(300, 0.1, false, { placedTiles: 16, claimedAces: 3 }).earlyIgnitionJustTriggered, false);
  const fewAces = new MatchStateMachine();
  assert.equal(fewAces.step(300, 0.1, false, { placedTiles: 17, claimedAces: 2 }).earlyIgnitionJustTriggered, false);
  console.log('PASS A2: Early Ignition needs 270 <= t <= 705, 17 tiles and 3 Aces.');
}

// A3. Channel durations and contest pause
{
  assert.equal(BASE_CHANNEL_DURATION, 6.5);
  assert.equal(PASS_CHANNEL_DURATION, 3.5);
  const mk = (id: string, team: 'crimson' | 'cobalt', pass: boolean, dx: number): PlayerState =>
    ({
      id,
      team,
      respawnTimer: 0,
      extracted: false,
      isPlacingTile: false,
      hasBoardingPass: pass,
      x: ZEPPELIN_ZONE_CENTER.x + dx,
      z: ZEPPELIN_ZONE_CENTER.z,
    }) as PlayerState;
  const fresh = () => ({
    active: true,
    channelingHeroId: null as string | null,
    channelingTeam: null as 'crimson' | 'cobalt' | null,
    progress: 0,
    duration: BASE_CHANNEL_DURATION,
  });

  const noPass = fresh();
  stepZeppelinChannel(noPass, [mk('c1', 'crimson', false, 1)], 6.4);
  assert.equal(noPass.duration, BASE_CHANNEL_DURATION);
  assert.equal(stepZeppelinChannel(noPass, [mk('c1', 'crimson', false, 1)], 0.2).completed, true, '6.5s without a Pass');

  const withPass = fresh();
  stepZeppelinChannel(withPass, [mk('b1', 'cobalt', true, 1)], 3.4);
  assert.equal(withPass.duration, PASS_CHANNEL_DURATION);
  assert.equal(stepZeppelinChannel(withPass, [mk('b1', 'cobalt', true, 1)], 0.2).completed, true, '3.5s with the Pass');

  const contested = fresh();
  stepZeppelinChannel(contested, [mk('b1', 'cobalt', true, 1)], 1.0);
  const paused = stepZeppelinChannel(contested, [mk('b1', 'cobalt', true, 1), mk('c1', 'crimson', false, -1)], 5.0);
  assert.equal(paused.contested, true);
  assert.equal(paused.completed, false);
  assert.equal(contested.progress, 1.0, 'contested channel still pauses');
  console.log('PASS A3: Channel is 6.5s (contest/steal) / 3.5s (Pass), contested still pauses.');
}

// A5. Objective schedule: 300 / 450 / 600 with a 25s telegraph, nothing before 270
{
  assert.deepEqual([...OBJECTIVE_TIMES], [300, 450, 600]);
  assert.equal(OBJECTIVE_TELEGRAPH_SEC, 25);
  assert.deepEqual(
    OBJECTIVE_TIMES.map((t) => t - OBJECTIVE_TELEGRAPH_SEC),
    [275, 425, 575]
  );
  assert.ok(OBJECTIVE_TIMES[0] - OBJECTIVE_TELEGRAPH_SEC >= ACT2_START_SEC, 'no objective before Act 2');

  const { room, r } = startRoom('W4O1');
  r.matchElapsedSeconds = 274;
  r.update(0.1);
  assert.equal(room.getSnapshot().matchState.activeObjective, null, 'no objective telegraph before 275s');
  r.matchElapsedSeconds = 275.2;
  r.update(0.1);
  const obj = room.getSnapshot().matchState.activeObjective;
  assert.ok(obj, 'objective telegraphs at 275s');
  assert.equal(obj!.status, 'countdown');
  assert.ok(obj!.countdownSeconds > 20 && obj!.countdownSeconds <= 25);
  room.destroy();
  console.log('PASS A5: Objectives at 300/450/600, telegraphs at 275/425/575, none in Act 1.');
}

// A4. PvP opens in Act 2; turret ramp starts at ACT2_START_SEC
{
  const { room, r } = startRoom('W4P1');
  r.matchElapsedSeconds = 100;
  r.update(0.1);
  assert.equal(room.isPvpDamageEnabled(), false, 'PvP off in Act 1 (100s)');
  r.matchElapsedSeconds = ACT2_START_SEC - 0.5;
  r.update(0.1);
  assert.equal(room.isPvpDamageEnabled(), false, 'PvP still off just before 270s');
  r.matchElapsedSeconds = ACT2_START_SEC;
  r.update(0.1);
  assert.equal(room.isPvpDamageEnabled(), true, 'PvP on from 270s');
  room.resetToLobby();
  assert.equal(room.isPvpDamageEnabled(), false, 'PvP restored to off on reset');
  room.destroy();

  assert.equal(TURRET_DAMAGE_GROWTH_START_SEC, ACT2_START_SEC);
  assert.equal(computeTurretHeroDamage(ACT2_START_SEC, 0), TURRET_BASE_DAMAGE);
  assert.equal(computeTurretHeroDamage(ACT2_START_SEC + 60, 0), TURRET_BASE_DAMAGE + 2);
  assert.equal(computeTurretHeroDamage(150, 0), TURRET_BASE_DAMAGE, 'no growth before Act 2');
  console.log('PASS A4: PvP flag false in Act 1, true from 270s, off after reset; turret ramp starts at 270s.');
}

// A9. Collapse Fog DPS by tile state, COLLAPSE_DEATH cause, silent narrator
{
  assert.equal(COLLAPSE_WARNING_DPS, 12);
  assert.equal(COLLAPSE_FULL_DPS, 40);
  const tile = (over: Partial<TileData>): TileData =>
    ({ id: 't', gridX: -1, gridZ: 1, spineRole: 'none', collapseState: 'safe', ...over }) as TileData;
  const none = new Set<string>();
  assert.equal(computeCollapseFogDps(tile({ collapseState: 'collapsed' }), none, ACT3_START_SEC + 10), 40);
  assert.equal(computeCollapseFogDps(tile({ collapseState: 'warning' }), none, ACT3_START_SEC + 10), 12);
  assert.equal(computeCollapseFogDps(tile({ collapseState: 'safe' }), none, ACT3_START_SEC + 10), 0);
  assert.equal(
    computeCollapseFogDps(tile({ collapseState: 'warning' }), new Set(['t']), ACT3_START_SEC + 10),
    0,
    'Echo safe-corridor tile deals 0'
  );
  assert.equal(
    computeCollapseFogDps(tile({ id: 'core', gridX: 0, gridZ: 0, collapseState: 'collapsed' }), none, ACT3_START_SEC + 10),
    0,
    'Crucible never burns'
  );

  // Room-level: the tick passes 40 on a collapsed tile and 12 on a warning tile, with cause COLLAPSE_DEATH
  const { room, r } = startRoom('W4F1');
  r.matchElapsedSeconds = ACT3_START_SEC + 2;
  r.update(0.1);
  const me = r.players.get('h1').state as PlayerState;
  const target: TileData = r.tiles.get('-1,-2');
  assert.ok(target, 'Crimson buffer tile exists');
  const calls: Array<{ dmg: number; source: string; kind?: string; id: string }> = [];
  const realDamage = r.damagePlayer.bind(r);
  r.damagePlayer = (p: PlayerState, dmg: number, source: string, attacker?: PlayerState, cause?: any) => {
    if (source === 'fog') calls.push({ dmg, source, kind: cause?.kind, id: p.id });
    return realDamage(p, dmg, source, attacker, cause);
  };
  me.x = target.gridX * TILE_WORLD_SIZE;
  me.z = target.gridZ * TILE_WORLD_SIZE;
  target.collapseState = 'collapsed';
  r.collapseFogTickTimer = 0;
  r.update(0.01);
  const full = calls.filter((c) => c.id === 'h1').pop();
  assert.ok(full, 'fog damaged the hero on a collapsed tile');
  assert.equal(full!.dmg, 40, 'collapsed tile = COLLAPSE_FULL_DPS');
  assert.equal(full!.kind, 'COLLAPSE_DEATH');

  calls.length = 0;
  target.collapseState = 'warning';
  me.x = target.gridX * TILE_WORLD_SIZE;
  me.z = target.gridZ * TILE_WORLD_SIZE;
  me.hp = me.maxHp;
  r.collapseFogTickTimer = 0;
  r.update(0.01);
  const warn = calls.filter((c) => c.id === 'h1').pop();
  assert.ok(warn, 'fog damaged the hero on a warning tile');
  assert.equal(warn!.dmg, 12, 'warning tile = COLLAPSE_WARNING_DPS');

  // A fatal collapse tick records COLLAPSE_DEATH (not 'fog') as the death cause
  me.hp = 1;
  me.x = target.gridX * TILE_WORLD_SIZE;
  me.z = target.gridZ * TILE_WORLD_SIZE;
  target.collapseState = 'collapsed';
  r.collapseFogTickTimer = 0;
  r.update(0.01);
  assert.equal(me.deathCause?.kind, 'COLLAPSE_DEATH', 'collapse fog death cause');
  room.destroy();

  // Narrator stays silent for COLLAPSE_DEATH exactly like fog
  const hero = (id: string, team: 'crimson' | 'cobalt') =>
    ({ id, team, heroClass: 'garrik', isBot: false, x: 0, z: 0, respawnTimer: 0, extracted: false, armorStacks: 0, selfBurnStacks: 0 }) as any;
  const heroes = [hero('a', 'crimson'), hero('b', 'cobalt')];
  const d = new NarratorDirector(() => heroes, () => undefined);
  const fogCats = d.classifyDeath(heroes[1], { kind: 'fog', name: 'the Fog' }).map((c) => c.category);
  const collapseCats = d.classifyDeath(heroes[1], { kind: 'COLLAPSE_DEATH', name: 'the Collapse Fog' }).map((c) => c.category);
  assert.deepEqual(collapseCats.filter((c) => c !== 'defect_barney_armor'), fogCats.filter((c) => c !== 'defect_barney_armor'));
  assert.ok(!collapseCats.includes('hero_kill') && !collapseCats.includes('pve_solo_death'));
  console.log('PASS A9: Collapse Fog 40/12/0 DPS, COLLAPSE_DEATH cause, narrator silent.');
}

console.log('ALL WAVE 4A PACING TESTS PASSED!');
