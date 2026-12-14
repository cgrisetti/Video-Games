import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import { HERO_ROSTER, type PlayerState } from '../../../shared/protocol.js';
import { AbilityInputHandler } from '../game/inputHandler.js';
import { scalePvpDamage } from '../game/teamRules.js';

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

/* eslint-disable @typescript-eslint/no-explicit-any */
function setupPvpRoom(code: string, skillNodes: string[]): {
  room: GameRoom;
  r: any;
  mirella: PlayerState;
  rival: PlayerState;
} {
  const room = new GameRoom(createMockIo(), code);
  room.addPlayer(createMockSocket('m1'));
  room.addPlayer(createMockSocket('r1'));
  room.handleLobbyUpdate('m1', { team: 'crimson', heroClass: 'mirella', ready: true });
  room.handleLobbyUpdate('r1', { team: 'cobalt', heroClass: 'lyra', ready: true });
  const r = room as any;
  clearInterval(r.tickInterval);
  r.phase = 'playing';
  r.pvpDamageEnabled = true;

  const mirella = r.players.get('m1').state as PlayerState;
  const rival = r.players.get('r1').state as PlayerState;
  mirella.level = 9;
  mirella.attackDamage = 31 + 8 * 4; // Lv 9 base damage = 63
  mirella.skillNodes = [...skillNodes];
  mirella.x = 0;
  mirella.z = 0;
  mirella.cooldowns.r = 0;

  rival.level = 9;
  rival.maxHp = 1000;
  rival.hp = 1000;
  rival.x = 0;
  rival.z = 4;
  rival.rootTimer = 0;
  rival.activeBuffs.chilled = 0;

  return { room, r, mirella, rival };
}

function castBlizzardAt(r: any, mirella: PlayerState, tx: number, tz: number): void {
  AbilityInputHandler.evaluateCombatInput(
    mirella,
    {
      moveX: 0,
      moveZ: 0,
      aimAngle: 0,
      aimWorldX: tx,
      aimWorldZ: tz,
      primaryAttack: false,
      abilityQ: false,
      abilityW: false,
      abilityE: false,
      abilityR: true,
      interact: false,
    },
    { value: false },
    r.createCombatContext()
  );
}

function runMirellaKitParityTests(): void {
  console.log('=== Running Brrr-gitta Kit Parity & Lv 9 PvP Capstone Tests ===');

  // 1. heroData.ts metadata & tooltip sync
  const meta = HERO_ROSTER.mirella;
  assert.equal(meta.abilities.lmb.damage, 31);
  assert.equal(meta.abilities.lmb.cooldown, 0.53);
  assert.equal(meta.abilities.lmb.range, 24.0, 'Ice Shard range matches live 24m projectile travel');
  assert.equal(meta.abilities.lmb.radius, 0.38, 'Ice Shard radius matches live server projectile');
  assert.ok(meta.abilities.lmb.tooltipDetails.includes('24m'), 'LMB tooltip lists 24m travel');
  assert.ok(meta.abilities.lmb.tooltipDetails.includes('1.8m'), 'LMB tooltip lists 1.8m splash AoE');

  const expectedLv1Q = Math.round(meta.baseDamage * 1.25);
  assert.equal(expectedLv1Q, 39);
  assert.equal(meta.abilities.q.damage, expectedLv1Q, 'Frost Ring base damage matches 1.25x baseDamage');
  assert.ok(meta.abilities.q.tooltipDetails.includes('39'), 'Q tooltip lists 39 Base Damage');
  assert.ok(meta.abilities.q.tooltipDetails.includes('2.0s'), 'Q tooltip lists 2.0s mob Freeze');
  assert.ok(meta.abilities.q.tooltipDetails.includes('0.9s'), 'Q tooltip lists 0.9s PvP Root');

  assert.equal(meta.abilities.w!.damage, 30);
  assert.equal(meta.abilities.w!.range, 8.5);
  assert.equal(meta.abilities.w!.radius, 2.0, 'Glacial Pillar radius stays 2.0m for impact AoE');
  assert.ok(meta.abilities.w!.tooltipDetails.includes('5.5s'), 'W tooltip lists 5.5s obstacle duration');
  assert.ok(meta.abilities.w!.tooltipDetails.includes('1.35m'), 'W tooltip lists 1.35m solid spire radius');
  assert.ok(meta.abilities.w!.tooltipDetails.includes('2.0m'), 'W tooltip lists 2.0m impact AoE');

  const lv1Tick = Math.round(24 + meta.baseDamage * 0.45);
  assert.equal(lv1Tick, 38);
  assert.equal(meta.abilities.r.damage, lv1Tick * 8, 'Blizzard damage matches 8 Lv 1 PvE ticks (304)');
  assert.ok(meta.abilities.r.tooltipDetails.includes('38/tick'), 'R tooltip lists 38/tick');
  assert.ok(meta.abilities.r.tooltipDetails.includes('304'), 'R tooltip lists ~304 total PvE');
  assert.ok(meta.abilities.r.tooltipDetails.includes('0.6× PvP'), 'R tooltip lists 0.6x PvP scaling');
  console.log('PASS 1: heroData.ts metadata & tooltips match live server values');

  // 2. Baseline Blizzard PvP (no Lv 9 capstones): deals 0.6x tick damage and chills, no root
  {
    const { r, mirella, rival } = setupPvpRoom('MPVP0', []);
    const tickDmg = Math.round(24 + mirella.attackDamage * 0.45);
    const expectedPvpTick = Math.max(1, Math.round(scalePvpDamage(Math.round(tickDmg * 0.6))));

    castBlizzardAt(r, mirella, rival.x, rival.z);
    r.update(0.11);

    assert.equal(rival.maxHp - rival.hp, expectedPvpTick, 'Baseline Blizzard deals 0.6x PvP tick damage');
    assert.ok(rival.activeBuffs.chilled > 1.0, 'Baseline Blizzard chills rival hero');
    assert.equal(rival.rootTimer ?? 0, 0, 'Baseline Blizzard does not root rival hero');
    console.log('PASS 2: baseline Blizzard PvP behavior preserved');
  }

  // 3. Absolute Zero (mirella_A6k) in PvP: 0.9s root on land, then 0.6s root every 2s
  {
    const { r, mirella, rival } = setupPvpRoom('MPVP1', ['mirella_A6k']);

    castBlizzardAt(r, mirella, rival.x, rival.z);
    r.update(0.11);

    assert.ok(
      Math.abs((rival.rootTimer ?? 0) - (0.9 - 0.11)) < 1e-6,
      `Absolute Zero applies 0.9s PvP root on landing (got ${rival.rootTimer})`
    );

    // Advance 1.1s so the initial 0.9s root expires before the 2s pulse
    for (let i = 0; i < 11; i++) r.update(0.1);
    assert.equal(rival.rootTimer ?? 0, 0, 'Initial 0.9s PvP root expires before next pulse');

    // Advance until the 2s pulse triggers (pulseTimer starts at 2 and decrements by 0.65 per tick -> fires on 4th tick at ~2.6s)
    let sawPulseRoot = false;
    for (let i = 0; i < 20; i++) {
      r.update(0.1);
      if ((rival.rootTimer ?? 0) >= 0.45 && (rival.rootTimer ?? 0) <= 0.61) {
        sawPulseRoot = true;
        break;
      }
    }
    assert.ok(sawPulseRoot, 'Absolute Zero re-applies 0.6s PvP root on the 2s pulse');
    console.log('PASS 3: Absolute Zero (mirella_A6k) applies 0.9s landing root + 0.6s periodic PvP root');
  }

  // 4. Diamond Dust (mirella_B6k) in PvP: shard wave deals 1.5x PvP tick; shatters rooted+chilled rivals for 1.8x wave and clears root
  {
    // 4a. Unrooted rival: wave + normal tick
    const { r: r1, mirella: m1, rival: riv1 } = setupPvpRoom('MPVP2A', ['mirella_B6k']);
    const tickDmg = Math.round(24 + m1.attackDamage * 0.45);
    const rawPvpTick = Math.round(tickDmg * 0.6);
    const scaledPvpTick = Math.max(1, Math.round(scalePvpDamage(rawPvpTick)));
    const scaledWave = Math.max(1, Math.round(scalePvpDamage(Math.round(rawPvpTick * 1.5))));

    castBlizzardAt(r1, m1, riv1.x, riv1.z);
    r1.update(0.11);

    assert.equal(
      riv1.maxHp - riv1.hp,
      scaledWave + scaledPvpTick,
      'Diamond Dust deals PvP shard wave (1.5x PvP tick) + normal PvP tick to unrooted rival'
    );

    // 4b. Rooted + chilled rival (e.g. caught in Frost Ring): Shatter wave (1.8x) + consumes root
    const { r: r2, mirella: m2, rival: riv2 } = setupPvpRoom('MPVP2B', ['mirella_B6k']);
    riv2.rootTimer = 0.9;
    riv2.activeBuffs.chilled = 2.2;
    const scaledShatterWave = Math.max(1, Math.round(scalePvpDamage(Math.round(rawPvpTick * 1.5 * 1.8))));

    castBlizzardAt(r2, m2, riv2.x, riv2.z);
    r2.update(0.11);

    assert.equal(
      riv2.maxHp - riv2.hp,
      scaledShatterWave + scaledPvpTick,
      'Diamond Dust Shatters rooted+chilled rival for 1.8x PvP wave damage + normal tick'
    );
    assert.ok(scaledShatterWave > scaledWave, 'PvP Shatter wave deals more damage than unrooted wave');
    assert.equal(riv2.rootTimer ?? 0, 0, 'Diamond Dust PvP Shatter consumes the rival root');
    console.log('PASS 4: Diamond Dust (mirella_B6k) triggers PvP shard wave & Shatter cleanly');
  }

  console.log('ALL BRRR-GITTA KIT PARITY & LV 9 PVP CAPSTONE TESTS PASSED!');
}

runMirellaKitParityTests();
