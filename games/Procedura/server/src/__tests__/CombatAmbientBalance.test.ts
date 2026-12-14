import {
  ACT2_START_SEC,
} from '../../../shared/balance/pacing.js';
import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { TILE_WORLD_SIZE, type PlayerState } from '../../../shared/protocol.js';
import { GameRoom } from '../GameRoom.js';
import { ENEMY_CONFIGS } from '../game/enemyPackAI.js';
import { MapGridAndSpineBuilder } from '../game/MapGridAndSpineBuilder.js';
import { PVP_DAMAGE_MULTIPLIER, scalePvpDamage } from '../game/teamRules.js';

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

function runCombatAmbientBalanceTests(): void {
  console.log('=== Running Combat Balance & Ambient Tethered AI Verification ===');

  // ------------------------------------------------------------------
  // 1. Nerfed ENEMY_CONFIGS & Extended PvP TTK Multiplier
  // ------------------------------------------------------------------
  // Patch 0.5.0 duo PvE: Tier I archetype stats (higher tiers multiply these, see TILE_TIERS)
  assert.equal(ENEMY_CONFIGS.goblin.hp, 230, 'B1: Goblin Raider Tier I HP is 230');
  assert.equal(ENEMY_CONFIGS.goblin.dmg, 17, 'B1: Goblin Raider Tier I damage is 17');
  assert.equal(ENEMY_CONFIGS.orc.hp, 700, 'B1: Toll Ogre Tier I HP is 700');
  assert.equal(ENEMY_CONFIGS.orc.dmg, 30, 'B1: Toll Ogre Tier I damage is 30');
  assert.equal(ENEMY_CONFIGS.miniboss_ogre.hp, 3600, 'B1: Miniboss HP is 3600');
  assert.equal(ENEMY_CONFIGS.miniboss_ogre.dmg, 34, 'B1: Miniboss damage is 34');
  assert.equal(PVP_DAMAGE_MULTIPLIER, 0.46, 'B1: PvP damage multiplier set to 0.46 for longer fights');
  assert.equal(scalePvpDamage(100), 46, 'B1: scalePvpDamage scales raw 100 PvP hit to 46');

  const room = new GameRoom(createMockIo(), 'AMB1');
  room.setFastMatch(true);

  try {
    room.addPlayer(createMockSocket('red_human'));
    room.addPlayer(createMockSocket('blue_human'));
    room.handleLobbyUpdate('red_human', { team: 'crimson', heroClass: 'lyra', ready: true });
    room.handleLobbyUpdate('blue_human', { team: 'cobalt', heroClass: 'vaelen', ready: true });

    // Fast-forward into Act 2 so PvP is enabled
    room.handleDevFastForward({ targetElapsedSec: ACT2_START_SEC + 1 });

    const r = room as unknown as {
      players: Map<string, { state: PlayerState }>;
      enemies: Map<
        string,
        {
          id: string;
          kind: string;
          x: number;
          z: number;
          homeX: number;
          homeZ: number;
          aimAngle: number;
          hp: number;
          state: string;
          provoked: boolean;
          isBoss?: boolean;
        }
      >;
      update: (dt: number) => void;
      damagePlayer: (
        p: PlayerState,
        rawDamage: number,
        source?: 'enemy' | 'fog',
        attacker?: PlayerState
      ) => void;
      damageEnemy: (en: unknown, amt: number, attacker: PlayerState, isCrit?: boolean) => void;
      spawnEnemy: (
        kind: import('../../../shared/protocol.js').EnemyType,
        x: number,
        z: number,
        guardChestTileId?: string | null
      ) => void;
      spawnMiniboss: (wx: number, wz: number) => void;
    };

    const redP = r.players.get('red_human')!.state;
    const blueP = r.players.get('blue_human')!.state;
    redP.activeBuffs.shield = 0;
    blueP.activeBuffs.shield = 0;

    // PvE hit uses full raw damage (0 baseArmor for Abuelo -> 40 dmg)
    blueP.hp = blueP.maxHp;
    const hpBeforePve = blueP.hp;
    r.damagePlayer(blueP, 40, 'enemy');
    const pveLoss = hpBeforePve - blueP.hp;
    assert.equal(pveLoss, 40, 'B1: PvE damage remains unscaled by PvP multiplier');

    // PvP hit scales via PVP_DAMAGE_MULTIPLIER (40 -> 18 dmg)
    blueP.hp = blueP.maxHp;
    const hpBeforePvp = blueP.hp;
    r.damagePlayer(blueP, 40, 'enemy', redP);
    const pvpLoss = hpBeforePvp - blueP.hp;
    assert.equal(pvpLoss, scalePvpDamage(40), 'B1: PvP damage is scaled down for longer TTK');

    console.log('PASS B1: Enemy Configs Rebalanced & Extended PvP TTK Verified.');

    // ------------------------------------------------------------------
    // 2. Ambient Idle Spawn, Stay-Put Lookout, & Isolated Boss State
    // ------------------------------------------------------------------
    r.enemies.clear();
    // Park all players at their fountains away from center camps; freeze bots cleanly
    for (const pl of r.players.values()) {
      pl.state.isPlacingTile = false;
      pl.state.extracted = false;
      if (pl.state.isBot) {
        pl.state.respawnTimer = 999;
      }
    }
    const rfPos = MapGridAndSpineBuilder.getTeamFountainWorldPos('crimson');
    const bfPos = MapGridAndSpineBuilder.getTeamFountainWorldPos('cobalt');
    redP.respawnTimer = 0;
    blueP.respawnTimer = 0;
    redP.x = rfPos.x;
    redP.z = rfPos.z;
    blueP.x = bfPos.x;
    blueP.z = bfPos.z;

    // Crimson Starter Buffer sits at (-1, -2) -> world center (-TILE_WORLD_SIZE, -2 * TILE_WORLD_SIZE)
    const starterBuf = (room as unknown as { tiles: Map<string, { obstacles: unknown[] }> }).tiles.get('-1,-2');
    if (starterBuf) starterBuf.obstacles = [];
    const campHomeX = -TILE_WORLD_SIZE;
    const campHomeZ = -2 * TILE_WORLD_SIZE;
    r.spawnEnemy('goblin', campHomeX, campHomeZ, null);
    r.spawnEnemy('goblin_archer', campHomeX + 3, campHomeZ, null);
    r.spawnEnemy('orc', campHomeX + 18, campHomeZ, null);
    r.spawnMiniboss(0, 0);

    const mobs = Array.from(r.enemies.values());
    const campGoblin = mobs.find((e) => e.kind === 'goblin')!;
    const campArcher = mobs.find((e) => e.kind === 'goblin_archer')!;
    const farOrc = mobs.find((e) => e.kind === 'orc')!;
    const btBoss = mobs.find((e) => e.isBoss)!;

    // Every spawn now stands inert in its arrival portal for the 1.2s telegraph, then goes idle
    assert.equal(campGoblin.state, 'spawning', 'B2: Non-patrol mob arrives through a portal');
    assert.equal(btBoss.state, 'spawning', 'B2: Boss arrives through a portal');
    for (let i = 0; i < 13; i++) r.update(0.1);
    assert.equal(campGoblin.state, 'idle', 'B2: Non-patrol mob is idle once its portal closes');
    assert.equal(campGoblin.provoked, false, 'B2: Mob starts unprovoked');
    assert.equal(btBoss.state, 'idle', 'B2: Boss is idle once its portal closes');
    assert.equal(btBoss.provoked, false, 'B2: Boss starts unprovoked');

    const startAim = campGoblin.aimAngle;
    for (let i = 0; i < 40; i++) r.update(0.1);

    assert.equal(campGoblin.state, 'idle', 'B2: Distant mobs stay idle instead of chasing across tiles');
    assert.equal(campArcher.state, 'idle', 'B2: Distant archers stay idle at camp');
    assert.equal(btBoss.state, 'idle', 'B2: Distant boss stays idle');
    assert.ok(
      Math.hypot(campGoblin.x - campHomeX, campGoblin.z - campHomeZ) <= 0.1,
      'B2: Unprovoked mob remains at home anchor rather than waiting at doorways'
    );
    assert.notEqual(campGoblin.aimAngle, startAim, 'B2: Idle mob performs ambient lookout turns');

    console.log('PASS B2: Idle Spawn, Camp Anchoring & Ambient Lookouts Verified.');

    // ------------------------------------------------------------------
    // 3. Provocation by Attack (+Packmate Alert) & Tight Proximity
    // ------------------------------------------------------------------
    r.damageEnemy(campGoblin, 12, redP, false);
    assert.equal(campGoblin.provoked, true, 'B3: Attacking mob provokes it');
    assert.equal(campGoblin.state, 'chase', 'B3: Attacked mob switches to chase');
    assert.equal(campArcher.provoked, true, 'B3: Attack alerts nearby campmate within 10.5u');
    assert.equal(farOrc.provoked, false, 'B3: Distant camp (>10.5u) stays unprovoked');
    assert.equal(farOrc.state, 'idle', 'B3: Distant camp stays idle');

    // Walk within close proximity (5.0u <= 7.5u) of farOrc
    // (this spot is inside a Glowcap Brush patch on the starter tile, which would hide the hero from
    // the orc; brush stealth has its own tests in TileFeatures.test.ts, so take the brush away here)
    (room as unknown as { brushFeatures: unknown[] }).brushFeatures.length = 0;
    redP.x = campHomeX + 13;
    redP.z = campHomeZ;
    r.update(0.1);
    assert.equal(farOrc.provoked, true, 'B3: Walking within 7.5u provokes camp mob');
    assert.equal(farOrc.state, 'chase', 'B3: Proximity-provoked mob begins chasing');

    console.log('PASS B3: Attack Provocation, Pack Alert & Close-Range Aggro Verified.');

    // ------------------------------------------------------------------
    // 4. Tether Leash & Smooth Return to Idle Home
    // ------------------------------------------------------------------
    // Pull hero far away & place campGoblin 26u west along open RF<->RB seam (-74, -96) -> past 22u leash
    redP.x = bfPos.x;
    redP.z = bfPos.z;
    campGoblin.x = campHomeX - 26;
    r.update(0.1);

    assert.equal(campGoblin.provoked, false, 'B4: Exceeding leash clears provoked state');
    assert.equal(campGoblin.state, 'return', 'B4: Leashed mob enters return state');
    assert.equal(farOrc.provoked, false, 'B4: Out-of-range enemy de-aggros');

    for (let i = 0; i < 90; i++) r.update(0.1);
    assert.ok(
      Math.hypot(campGoblin.x - campHomeX, campGoblin.z - campHomeZ) <= 1.25,
      'B4: Returning mob walks back to its home anchor'
    );
    assert.equal(campGoblin.state, 'idle', 'B4: Returned mob resumes ambient idle state');

    console.log('PASS B4: Leash De-Aggro, Home Return & Idle Reset Verified.');
    console.log('ALL COMBAT BALANCE & AMBIENT AI TESTS PASSED!');
  } finally {
    clearInterval((room as unknown as { tickInterval: NodeJS.Timeout }).tickInterval);
  }
}

runCombatAmbientBalanceTests();
