import {
  ACT2_START_SEC,
  ACT3_START_SEC,
  BASE_CHANNEL_DURATION,
  CRUCIBLE_TELEGRAPH_DURATION_SEC,
  EARLY_IGNITION_REQUIRED_ACES,
  MATCH_HARD_CAP_SEC,
  PASS_CHANNEL_DURATION,
} from '../../../shared/balance/pacing.js';
import assert from 'node:assert/strict';
import { computeWardstoneSafeTileIds } from '../game/worldEchoSystem.js';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import { TileGenerator } from '../TileGenerator.js';
import { TILE_WORLD_SIZE, type PlayerState } from '../../../shared/protocol.js';
import { getDeckCards } from '../../../shared/themedDecks.js';
import {
  EARLY_IGNITION_REQUIRED_TILES,
  ZEPPELIN_ZONE_CENTER,
  computeActPhase,
  resolveTimeoutWinner,
  stepZeppelinChannel,
} from '../game/extractionSystem.js';
import { MatchStateMachine } from '../game/MatchStateMachine.js';
import { BOSS_BOARDING_WINDOW_SEC } from '../game/objectiveSystem.js';
import { setPvpDamageEnabled } from '../game/teamRules.js';

function createMockIo(): Server {
  return {
    to: () => ({
      emit: () => undefined,
    }),
  } as unknown as Server;
}

function createMockSocket(id: string): Socket {
  return {
    id,
    join: () => undefined,
  } as unknown as Socket;
}

function launchPlayingRoom(code: string): GameRoom {
  const room = new GameRoom(createMockIo(), code);
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('h1'));
  room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'garrik', ready: true });
  room.handleDevFastForward({});
  const r = room as any;
  const deckCards = getDeckCards('emerald_weald').filter((c) => c.baseExits.length === 4);
  // Build continuous Crimson corridor (-2,-1) -> (-1,-1) -> (-1,0) -> (0,0) inside the 19-socket lattice
  r.mountBuiltTileBundle(TileGenerator.buildTileFromCard(deckCards[0], -2, -1, 0, 'h1'), false);
  r.mountBuiltTileBundle(TileGenerator.buildTileFromCard(deckCards[0], -1, -1, 0, 'h1'), false);
  r.mountBuiltTileBundle(TileGenerator.buildTileFromCard(deckCards[0], -1, 0, 0, 'h1'), false);
  return room;
}

function movePlayersFarOutsideRing(r: any, exceptId?: string): void {
  for (const ip of r.players.values()) {
    if (ip.state.id === exceptId) continue;
    ip.state.x = -96;
    ip.state.z = -96;
    ip.state.cooldowns.lmb = 99;
    ip.state.cooldowns.q = 99;
    ip.state.cooldowns.e = 99;
    ip.state.cooldowns.r = 99;
    ip.input.moveX = 0;
    ip.input.moveZ = 0;
    ip.input.primaryAttack = false;
  }
}

/** Unlocks the Sky-Zeppelin at (0,0) by slaying the Act 3 World Boss (respecting Boss = Extraction Lock). */
function slayCrucibleBossForZeppelin(r: any, killerTeam: 'crimson' | 'cobalt'): void {
  const killer = (
    Array.from(r.players.values()) as Array<{ state: PlayerState }>
  ).find((p) => p.state.team === killerTeam)!.state;
  const boss = Array.from(r.enemies.values() as Iterable<any>).find((e) => e.isBoss);
  if (boss) {
    boss.spawnTimer = 0;
    boss.state = 'idle';
    r.damageEnemy(boss, boss.hp * 2, killer, true);
    r.update(0.1);
  }
  r.enemies.clear();
  r.boardingPassPos = null; // Clear dropped pass so tests control pass state explicitly
}

function runPhaseCTests(): void {
  console.log(
    '--- Running MOBA Phase C Tests (Act 1/2/3 Pacing, Wardstone Corridor, Crucible 6.5s/3.5s Channel, 15m Tiebreak, Play Again) ---'
  );

  // 1. Act Transitions + Outer Ring Collapse & Abyssal Wardstone Safe-Corridor toward (0,0)
  {
    const room = launchPlayingRoom('P3AC');
    const r = room as any;
    assert.equal(room.getSnapshot().matchState.phase, 'ACT1_LAND_GRAB');

    r.matchElapsedSeconds = ACT2_START_SEC;
    r.update(0.1);
    assert.equal(room.getSnapshot().matchState.phase, 'ACT2_TURF_WAR', 'Act 2 starts at ACT2_START_SEC');

    // Claimed Abyssal Wardstone at (-2,-1) carves a safe-corridor through (-1,-1) -> (-1,0) -> (0,0),
    // while unclaimed outer starter buffer at (1,2) collapses!
    const wardTile = r.tiles.get('-2,-1');
    wardTile.tier = 'landmark';
    wardTile.lateGameDynamic = 'abyssal_wardstone';
    wardTile.lateGameAwakened = true;
    wardTile.owner = 'crimson';
    wardTile.bannerHp = 200;

    const corridorMid = r.tiles.get('-1,-1');

    r.matchElapsedSeconds = ACT3_START_SEC;
    r.update(0.1);

    const snap = room.getSnapshot();
    assert.equal(snap.matchState.phase, 'ACT3_EXTRACTION', 'AC6: Act 3 starts at ACT3_START_SEC');
    assert.equal(
      snap.zeppelin.arrived,
      false,
      'Boss = Extraction Lock: Zeppelin waits until World Boss at (0,0) is slain'
    );
    // The outermost unprotected ring warns first. Which tiles that is depends on the random opening draft
    // (usually the Cobalt buffer (1,2), sometimes a drafted tile one hop farther out), so use whichever warned.
    const warnedTiles = Array.from(r.tiles.values()).filter((t: any) => t.collapseState === 'warning') as any[];
    assert.ok(warnedTiles.length > 0, 'AC6: Unprotected outer tile enters warning state');
    // Prefer the Cobalt buffer (1,2), the tile this test was written around; on seeds where Wave 4 seam
    // bridges shorten its BFS route, fall back to another warned tile outside the Crimson Wardstone corridor.
    const corridorIds = computeWardstoneSafeTileIds(r.tiles);
    const exposedOuter =
      warnedTiles.find((t: any) => t.gridX === 1 && t.gridZ === 2) ??
      warnedTiles.find((t: any) => !corridorIds.has(t.id) && t.gridX + t.gridZ > 0) ??
      warnedTiles.find((t: any) => !corridorIds.has(t.id));
    assert.ok(exposedOuter, 'AC6: an unprotected warned tile exists outside the Wardstone corridor');
    assert.ok(exposedOuter !== wardTile && exposedOuter !== corridorMid, 'AC6: warning ring skips the Wardstone corridor');
    assert.equal(wardTile.collapseState, 'safe', 'Claimed Abyssal Wardstone resists collapse');
    assert.equal(corridorMid.collapseState, 'safe', 'Wardstone safe-corridor protects path toward (0,0)');
    assert.equal(r.tiles.get('-2,-2').collapseState, 'safe', 'Crimson Fountain (-2,-2) never collapses');
    assert.equal(r.tiles.get('2,2').collapseState, 'safe', 'Cobalt Fountain (2,2) never collapses');
    assert.equal(r.tiles.get('0,0').collapseState, 'safe', 'Central Crucible (0,0) never collapses');

    // Step 15.5s to transition warning -> collapsed
    for (let i = 0; i < 16; i++) {
      movePlayersFarOutsideRing(r);
      r.update(1.0);
    }
    assert.equal(
      exposedOuter.collapseState,
      'collapsed',
      'AC6: Warning tile collapses after 15s into damaging fog'
    );

    // Standing on collapsed tile deals fog damage
    const p1 = r.players.get('h1').state as PlayerState;
    p1.x = exposedOuter.gridX * TILE_WORLD_SIZE;
    p1.z = exposedOuter.gridZ * TILE_WORLD_SIZE;
    p1.hp = p1.maxHp;
    p1.respawnTimer = 0;
    const hpPreCollapseFog = p1.hp;
    r.collapseFogTickTimer = 0.05;
    r.update(0.1);
    assert.ok(p1.hp < hpPreCollapseFog, 'AC6: Collapsed tile deals periodic fog damage');

    clearInterval(r.tickInterval);
  }

  // 2. Crucible (0,0) 6.5s Contest Extraction Channel, Exit Interrupt, Enemy Hero Damage Interrupt, & Immediate Win
  {
    const room = launchPlayingRoom('P3Z5');
    const r = room as any;
    r.matchElapsedSeconds = ACT3_START_SEC + 5;
    r.update(0.1);
    // Cobalt slays Boss (or 20s window expires) so Crimson h1 without Boarding Pass tests the 6.5s contest channel!
    slayCrucibleBossForZeppelin(r, 'cobalt');
    r.boardingWindowSec = 0;

    const p1 = r.players.get('h1').state as PlayerState;
    const rival = (
      Array.from(r.players.values()) as Array<{ state: PlayerState }>
    ).find((p) => p.state.team === 'cobalt')!.state;
    p1.hasBoardingPass = false;
    p1.respawnTimer = 0;

    // Stand inside Central Crucible (0, 0) boarding ring for 2.6s -> must still be channeling (< 6.5s)
    for (let i = 0; i < 26; i++) {
      movePlayersFarOutsideRing(r, 'h1');
      p1.x = ZEPPELIN_ZONE_CENTER.x + 3;
      p1.z = ZEPPELIN_ZONE_CENTER.z;
      p1.hp = p1.maxHp;
      r.update(0.1);
    }
    let snap = room.getSnapshot();
    assert.equal(snap.phase, 'extraction', 'Without Pass or Slayer Window, 2.6s must NOT finish 6.5s channel');
    assert.equal(snap.matchState.zeppelin.channelingHeroId, 'h1');
    assert.equal(snap.matchState.zeppelin.duration, BASE_CHANNEL_DURATION);
    assert.ok(snap.matchState.zeppelin.progress >= 2.4);

    // Leaving ring resets channel progress to 0!
    p1.x = ZEPPELIN_ZONE_CENTER.x;
    p1.z = ZEPPELIN_ZONE_CENTER.z - 18;
    movePlayersFarOutsideRing(r, 'h1');
    r.update(0.1);
    snap = room.getSnapshot();
    assert.equal(snap.matchState.zeppelin.progress, 0, 'AC6: Leaving boarding ring resets channel');
    assert.equal(snap.matchState.zeppelin.channelingHeroId, null);

    // Re-enter ring for 2.0s, then take enemy hero damage -> resets channel to 0!
    for (let i = 0; i < 20; i++) {
      movePlayersFarOutsideRing(r, 'h1');
      p1.x = ZEPPELIN_ZONE_CENTER.x + 3;
      p1.z = ZEPPELIN_ZONE_CENTER.z;
      r.update(0.1);
    }
    assert.ok(room.getSnapshot().matchState.zeppelin.progress >= 1.8);
    setPvpDamageEnabled(true);
    try {
      r.damagePlayer(p1, 25, 'enemy', rival);
    } finally {
      setPvpDamageEnabled(false);
    }
    snap = room.getSnapshot();
    assert.equal(
      snap.matchState.zeppelin.progress,
      0,
      'AC6: Enemy hero damage resets Zeppelin extraction channel'
    );

    // Complete uninterrupted 6.5s channel -> Crimson wins immediately!
    for (let i = 0; i < 70; i++) {
      movePlayersFarOutsideRing(r, 'h1');
      p1.x = ZEPPELIN_ZONE_CENTER.x + 3;
      p1.z = ZEPPELIN_ZONE_CENTER.z;
      p1.hp = p1.maxHp;
      r.update(0.1);
      if (room.getSnapshot().phase === 'gameover') break;
    }
    snap = room.getSnapshot();
    assert.equal(snap.phase, 'gameover', 'AC6: Completing channel ends match immediately');
    assert.equal(snap.matchState.phase, 'FINISHED');
    assert.equal(snap.matchState.winnerTeam, 'crimson');
    assert.equal(snap.matchState.winReason, 'extraction');

    clearInterval(r.tickInterval);
  }

  // 3. Captain's Boarding Pass Doubles Extraction Channel Speed (3.5s) at (0,0)
  {
    const room = launchPlayingRoom('P3BP');
    const r = room as any;
    r.matchElapsedSeconds = ACT3_START_SEC + 5;
    r.update(0.1);
    slayCrucibleBossForZeppelin(r, 'cobalt');
    r.boardingWindowSec = 0; // Even outside 20s Slayer Window, holding Boarding Pass gives 3.5s speed!

    const p1 = r.players.get('h1').state as PlayerState;
    r.boardingPassCarrierId = 'h1';
    p1.hasBoardingPass = true;

    for (let i = 0; i < 40; i++) {
      movePlayersFarOutsideRing(r, 'h1');
      p1.x = ZEPPELIN_ZONE_CENTER.x + 3;
      p1.z = ZEPPELIN_ZONE_CENTER.z;
      p1.hp = p1.maxHp;
      r.update(0.1);
      if (room.getSnapshot().phase === 'gameover') break;
    }

    const snap = room.getSnapshot();
    assert.equal(
      snap.matchState.zeppelin.duration,
      PASS_CHANNEL_DURATION,
      'AC5/AC6: Boarding Pass sets channel duration to 3.5s'
    );
    assert.equal(snap.phase, 'gameover', 'AC6: 3.5s channel with Boarding Pass wins immediately');
    assert.equal(snap.matchState.winnerTeam, 'crimson');
    assert.equal(snap.matchState.winReason, 'extraction');

    clearInterval(r.tickInterval);
  }

  // 4. Hard Cap Timeout Score Tiebreak + Play Again Reset
  {
    const room = launchPlayingRoom('P3TO');
    const r = room as any;
    r.matchElapsedSeconds = MATCH_HARD_CAP_SEC - 0.1;
    r.teamBonusScore.cobalt += 2500;

    const tieWinner = resolveTimeoutWinner(room.getSnapshot().matchState.teams);
    assert.equal(tieWinner, 'cobalt');

    movePlayersFarOutsideRing(r);
    r.update(0.2);

    let snap = room.getSnapshot();
    assert.equal(snap.phase, 'gameover', 'AC6: Hard-cap timeout ends match');
    assert.equal(snap.matchState.phase, 'FINISHED');
    assert.equal(snap.matchState.winnerTeam, 'cobalt');
    assert.equal(snap.matchState.winReason, 'score_timeout');

    // Play Again reset
    room.resetToLobby();
    snap = room.getSnapshot();
    assert.equal(snap.phase, 'lobby');
    assert.equal(snap.matchState.phase, 'ACT1_LAND_GRAB');
    assert.equal(snap.matchState.winnerTeam, null);
    assert.equal(snap.matchState.winReason, null);
    assert.equal(snap.tiles.length, 5, 'Reset returns board to 5 core/starter diagonal tiles');
    assert.equal(snap.matchState.boardingPass.carrierId, null);
    assert.equal(snap.zeppelin.arrived, false);

    clearInterval(r.tickInterval);
  }

  // 5. 20s Slayer Window Grants 3.5s Fast Channel to Boss-Slaying Team (Reverting to 6.5s on Expiry)
  {
    const room = launchPlayingRoom('P3SW');
    const r = room as any;
    r.matchElapsedSeconds = ACT3_START_SEC + 5;
    r.update(0.1);
    slayCrucibleBossForZeppelin(r, 'crimson');

    const p1 = r.players.get('h1').state as PlayerState;
    p1.hasBoardingPass = false;
    assert.ok(
      r.boardingWindowSec >= BOSS_BOARDING_WINDOW_SEC - 0.5,
      'Slaying Crucible Boss opens 20s Slayer Boarding Window'
    );

    for (let i = 0; i < 40; i++) {
      movePlayersFarOutsideRing(r, 'h1');
      p1.x = ZEPPELIN_ZONE_CENTER.x + 2;
      p1.z = ZEPPELIN_ZONE_CENTER.z;
      p1.hp = p1.maxHp;
      r.update(0.1);
      if (room.getSnapshot().phase === 'gameover') break;
    }

    const snap = room.getSnapshot();
    assert.equal(snap.matchState.zeppelin.duration, PASS_CHANNEL_DURATION, 'Slayer Window sets 3.5s channel');
    assert.equal(snap.phase, 'gameover', 'Boss-slaying team extracts in 3.5s during 20s Slayer Window');
    assert.equal(snap.matchState.winnerTeam, 'crimson');
    clearInterval(r.tickInterval);
  }

  // 6. Boarding Pass Drop-on-Death & Pickup
  {
    const room = launchPlayingRoom('P3PD');
    const r = room as any;
    r.matchElapsedSeconds = ACT3_START_SEC + 5;
    r.update(0.1);
    slayCrucibleBossForZeppelin(r, 'crimson');

    const p1 = r.players.get('h1').state as PlayerState;
    const rival = (
      Array.from(r.players.values()) as Array<{ state: PlayerState }>
    ).find((p) => p.state.team === 'cobalt')!.state;
    movePlayersFarOutsideRing(r);

    // Give p1 the Boarding Pass and kill them
    p1.x = 12;
    p1.z = 8;
    p1.hasBoardingPass = true;
    r.boardingPassCarrierId = p1.id;
    r.boardingPassPos = null;
    p1.hp = 10;
    setPvpDamageEnabled(true);
    try {
      r.damagePlayer(p1, 999, 'enemy', rival);
    } finally {
      setPvpDamageEnabled(false);
    }

    assert.equal(p1.hasBoardingPass, false, 'Dead carrier loses Boarding Pass flag');
    assert.equal(r.boardingPassCarrierId, null, 'Carrier ID cleared on death');
    assert.ok(r.boardingPassPos, 'Boarding Pass drops at death coordinates');
    assert.equal(Math.round(r.boardingPassPos.x), 12);
    assert.equal(Math.round(r.boardingPassPos.z), 8);

    // Rival walks onto dropped pass -> picks it up
    rival.x = r.boardingPassPos.x;
    rival.z = r.boardingPassPos.z;
    rival.respawnTimer = 0;
    r.update(0.1);

    assert.equal(rival.hasBoardingPass, true, 'Living hero walking over dropped pass picks it up');
    assert.equal(r.boardingPassCarrierId, rival.id);
    assert.equal(r.boardingPassPos, null);
    clearInterval(r.tickInterval);
  }

  // 7. Early Crucible Ignition (17 Placed Tiles + >= 3 Named Aces in Act 2)
  {
    const sm = new MatchStateMachine();
    // Below threshold: 17 tiles but only 2 aces -> no early ignition
    const noIgnite = sm.step(ACT2_START_SEC + 10, 0.1, false, {
      placedTiles: EARLY_IGNITION_REQUIRED_TILES,
      claimedAces: EARLY_IGNITION_REQUIRED_ACES - 1,
    });
    assert.equal(noIgnite.earlyIgnitionJustTriggered, false);
    assert.equal(
      computeActPhase(ACT2_START_SEC + 10, false, sm.getEffectiveAct3StartSec()),
      'ACT2_TURF_WAR'
    );

    // Meeting threshold: 17 tiles & 3 aces -> triggers 15s telegraph & schedules Act 3 at t + 15s
    const tTrigger = ACT2_START_SEC + 20;
    const ignited = sm.step(tTrigger, 0.1, false, {
      placedTiles: EARLY_IGNITION_REQUIRED_TILES,
      claimedAces: EARLY_IGNITION_REQUIRED_ACES,
    });
    assert.equal(ignited.earlyIgnitionJustTriggered, true);
    assert.equal(ignited.crucibleTelegraphJustStarted, true);
    assert.equal(sm.isEarlyCrucibleIgnited(), true);
    assert.equal(sm.getEffectiveAct3StartSec(), tTrigger + CRUCIBLE_TELEGRAPH_DURATION_SEC);

    const act3 = sm.step(tTrigger + CRUCIBLE_TELEGRAPH_DURATION_SEC + 0.1, 0.1, false, {
      placedTiles: EARLY_IGNITION_REQUIRED_TILES,
      claimedAces: EARLY_IGNITION_REQUIRED_ACES,
    });
    assert.equal(act3.act3JustStarted, true);
    assert.equal(
      computeActPhase(tTrigger + CRUCIBLE_TELEGRAPH_DURATION_SEC + 0.1, false, sm.getEffectiveAct3StartSec()),
      'ACT3_EXTRACTION'
    );
  }

  // 8. Contested Zeppelin Channel Blocks Start & Pauses Progress Until Uncontested
  {
    const channel = {
      active: true,
      channelingHeroId: null as string | null,
      channelingTeam: null as 'crimson' | 'cobalt' | null,
      progress: 0,
      duration: BASE_CHANNEL_DURATION,
    };
    const crimsonNoPass = {
      id: 'c1',
      team: 'crimson',
      respawnTimer: 0,
      extracted: false,
      isPlacingTile: false,
      hasBoardingPass: false,
      x: ZEPPELIN_ZONE_CENTER.x + 1,
      z: ZEPPELIN_ZONE_CENTER.z,
    } as PlayerState;
    const cobaltWithPass = {
      id: 'b1',
      team: 'cobalt',
      respawnTimer: 0,
      extracted: false,
      isPlacingTile: false,
      hasBoardingPass: true,
      x: ZEPPELIN_ZONE_CENTER.x - 1,
      z: ZEPPELIN_ZONE_CENTER.z,
    } as PlayerState;

    // Both teams in ring: channel cannot start while contested
    const contestedStart = stepZeppelinChannel(channel, [crimsonNoPass, cobaltWithPass], 1.0);
    assert.equal(contestedStart.completed, false);
    assert.equal(contestedStart.contested, true);
    assert.equal(channel.channelingHeroId, null, 'Contested ring blocks new channel start');

    // Cobalt alone starts 3.5s Boarding Pass channel
    const soloStep = stepZeppelinChannel(channel, [cobaltWithPass], 1.0);
    assert.equal(soloStep.contested, false);
    assert.equal(channel.channelingHeroId, 'b1');
    assert.equal(channel.duration, PASS_CHANNEL_DURATION);
    assert.equal(channel.progress, 1.0);

    // Crimson enters ring: progress pauses while contested
    const pausedStep = stepZeppelinChannel(channel, [crimsonNoPass, cobaltWithPass], 1.0);
    assert.equal(pausedStep.contested, true);
    assert.equal(pausedStep.completed, false);
    assert.equal(channel.progress, 1.0, 'Contested ring pauses channel progress');

    // Crimson leaves ring: Cobalt finishes 3.5s channel
    const finishStep = stepZeppelinChannel(channel, [cobaltWithPass], 2.5);
    assert.equal(finishStep.contested, false);
    assert.equal(finishStep.completed, true);
    assert.equal(finishStep.winnerTeam, 'cobalt');
  }

  console.log('MOBA Phase C Tests Passed!');
}

runPhaseCTests();
