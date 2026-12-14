import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import { AbilityInputHandler } from '../game/inputHandler.js';
import { HERO_ROSTER, TILE_WORLD_SIZE, type PlayerInputState, type PlayerState } from '../../../shared/protocol.js';
import { SKILL_TREES } from '../../../shared/skillTrees.js';
import {
  REGINALD_CONFIG,
  computeReginaldHoardArmor,
  computeReginaldHoardStacks,
  createReginaldRuntimeState,
  resetReginaldState,
  tickReginaldPassive,
} from '../game/heroes/reginald.js';

function createMockIo(): Server {
  return { to: () => ({ emit: () => undefined }) } as unknown as Server;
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
    aimWorldZ: 4,
    primaryAttack: false,
    abilityQ: false,
    abilityW: false,
    abilityE: false,
    abilityR: false,
    interact: false,
    ...overrides,
  };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function startReginaldRoom(code: string): { r: any; me: PlayerState } {
  const room = new GameRoom(createMockIo(), code);
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('r1'));
  room.handleLobbyUpdate('r1', { team: 'crimson', heroClass: 'reginald', ready: true });
  room.handleDevFastForward({ targetElapsedSec: 5 });
  const r = room as any;
  clearInterval(r.tickInterval);
  const states: PlayerState[] = Array.from(r.players.values()).map((p: any) => p.state);
  const me = states.find((st) => st.id === 'r1')!;
  me.x = -2 * TILE_WORLD_SIZE;
  me.z = -2 * TILE_WORLD_SIZE;
  me.aimAngle = 0;
  r.enemies.clear();
  const fountainTile = r.tiles.get('-2,-2');
  if (fountainTile) fountainTile.obstacles = [];
  return { r, me };
}

// 1. Base stats & roster registration
{
  const meta = HERO_ROSTER.reginald;
  assert.equal(meta.id, 'reginald');
  assert.equal(meta.abilities.lmb.damage, REGINALD_CONFIG.wallopDamage);
  assert.equal(meta.abilities.lmb.cooldown, REGINALD_CONFIG.wallopCooldown);
  assert.equal(meta.abilities.q.cooldown, REGINALD_CONFIG.baggageCooldown);
  assert.equal(meta.abilities.w!.cooldown, REGINALD_CONFIG.valiseCooldown);
  assert.equal(meta.abilities.r.cooldown, REGINALD_CONFIG.vaultCooldown);
  assert.equal(meta.modelPath, '/models/reginald/reginald.glb');
  console.log('PASS 1: Reginald base stats & roster metadata');
}

// 2. Hoard passive (stacks, armor, slow penalty, Compound Interest A4k, VIP Express A6k, Brisk Waddle speedPct)
{
  const { r, me } = startReginaldRoom('REG2');
  const runtime = createReginaldRuntimeState();
  me.gold = 1000;
  resetReginaldState(me, runtime);
  assert.equal(REGINALD_CONFIG.goldPerHoardStack, 250);
  assert.equal(REGINALD_CONFIG.maxHoardStacks, 4);
  assert.equal(computeReginaldHoardStacks(249), 0);
  assert.equal(computeReginaldHoardStacks(250), 1);
  assert.equal(computeReginaldHoardStacks(1000), 4);
  assert.equal(computeReginaldHoardStacks(5000), 4, 'stacks cap at 4');
  assert.equal(computeReginaldHoardStacks(0, true), 1, 'Boarding Pass counts as +1 stack');
  assert.equal(computeReginaldHoardStacks(500, true), 3);
  assert.equal(computeReginaldHoardStacks(1000, true), 4, 'Pass cannot push past the cap');
  assert.equal(me.hoardStacks, 4);
  assert.equal(me.hoardSpeedPenalty, 4 * REGINALD_CONFIG.slowPerHoardStack);
  assert.equal(computeReginaldHoardArmor(me), 4 * REGINALD_CONFIG.armorPerHoardStack);
  assert.ok(Math.abs(4 * REGINALD_CONFIG.armorPerHoardStack - 0.24) < 1e-9, 'max +24% armor');
  assert.ok(Math.abs(4 * REGINALD_CONFIG.slowPerHoardStack - 0.16) < 1e-9, 'max -16% speed');
  me.gold = 0;
  me.hasBoardingPass = true;
  resetReginaldState(me);
  assert.equal(me.hoardStacks, 1, 'carrying the Pass is one stack even with no gold');
  me.hasBoardingPass = false;
  me.gold = 1000;
  resetReginaldState(me, runtime);

  // Brisk Waddle (reginald_A5) speedPct node (+8% moveSpeed)
  const baseSpeed = me.moveSpeed;
  me.level = 6;
  me.skillNodes = SKILL_TREES.reginald.paths[0].nodes.slice(0, 5).map((n) => n.id);
  r.recalculatePlayerStats(me, false);
  assert.ok(me.moveSpeed > baseSpeed, `Brisk Waddle speedPct increases moveSpeed (${baseSpeed} -> ${me.moveSpeed})`);

  // Compound Interest (A4k) needs >= 2 hoard stacks (500+ gold)
  me.skillNodes = SKILL_TREES.reginald.paths[0].nodes.slice(0, 6).map((n) => n.id);
  const goldBefore = me.gold;
  let interestAwarded = 0;
  tickReginaldPassive(me, runtime, REGINALD_CONFIG.compoundInterestIntervalSec + 0.1, {
    onCompoundInterest: (_p, g) => {
      interestAwarded += g;
    },
  });
  assert.equal(interestAwarded, REGINALD_CONFIG.compoundInterestGold);
  assert.equal(me.gold, goldBefore + REGINALD_CONFIG.compoundInterestGold);

  // VIP Express (A6k) ignores Hoard slow while speed buff is active
  me.skillNodes = SKILL_TREES.reginald.paths[0].nodes.map((n) => n.id);
  me.activeBuffs.speed = 2.0;
  tickReginaldPassive(me, runtime, 0.1, {});
  assert.equal(me.hoardSpeedPenalty, 0, 'VIP Express ignores Hoard speed penalty during Haste');
  console.log('PASS 2: Overstuffed Steamer Trunk Hoard passive & Brisk Waddle speedPct');
}

// 3. LMB Steamer Trunk Wallop & Heavy Tip (B2k)
{
  const { r, me } = startReginaldRoom('REG3');
  me.gold = 0;
  resetReginaldState(me);
  r.spawnEnemy('skeleton', me.x, me.z + 2.2, null, undefined, true, { tier: 1 });
  const mob = Array.from(r.enemies.values())[0] as any;
  mob.spawnTimer = 0;
  const hp0 = mob.hp;

  me.cooldowns.lmb = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ primaryAttack: true }),
    { value: false },
    r.createCombatContext()
  );
  const plainDmg = hp0 - mob.hp;
  assert.ok(plainDmg >= REGINALD_CONFIG.wallopDamage, 'Trunk Wallop hits melee target');

  // With 4 Hoard stacks + Heavy Tip (B2k)
  me.gold = 1000;
  resetReginaldState(me);
  me.level = 3;
  me.skillNodes = SKILL_TREES.reginald.paths[1].nodes.slice(0, 3).map((n) => n.id);
  mob.hp = mob.maxHp;
  me.cooldowns.lmb = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ primaryAttack: true }),
    { value: false },
    r.createCombatContext()
  );
  const heavyDmg = mob.maxHp - mob.hp;
  assert.ok(heavyDmg > plainDmg, `Hoard + Heavy Tip hits harder (${heavyDmg} vs ${plainDmg})`);
  assert.ok(mob.chilled && (mob.chillTimer ?? 0) >= REGINALD_CONFIG.heavyTipSlowSec - 0.05);
  console.log('PASS 3: Steamer Trunk Wallop & Heavy Tip');
}

// 4. Q Baggage Claim, E Excess Baggage Toss, R First-Class Vault Drop
{
  const { r, me } = startReginaldRoom('REG4');
  me.level = 10;
  me.skillNodes = [
    ...SKILL_TREES.reginald.paths[0].nodes.map((n) => n.id),
    ...SKILL_TREES.reginald.paths[1].nodes.map((n) => n.id),
  ];
  me.gold = 300;
  resetReginaldState(me);

  r.spawnEnemy('orc', me.x, me.z + 3.0, null, undefined, true, { tier: 1 });
  const orc = Array.from(r.enemies.values())[0] as any;
  orc.spawnTimer = 0;

  // Q Baggage Claim: dashes forward, knocks back, grants Reinforced Latches shield (130 HP)
  me.cooldowns.q = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityQ: true }),
    { value: false },
    r.createCombatContext()
  );
  assert.ok(me.z > -2 * TILE_WORLD_SIZE + 4, 'Baggage Claim dashes forward');
  assert.ok(orc.z > -2 * TILE_WORLD_SIZE + 3, 'Baggage Claim knocks back enemy');
  assert.equal(
    me.shieldHp,
    REGINALD_CONFIG.baggageShieldHp + REGINALD_CONFIG.reinforcedShieldBonus,
    'Reinforced Latches boosts Baggage Claim shield'
  );

  // E Excess Baggage Toss + Lost Luggage (B4k)
  orc.x = me.x;
  orc.z = me.z + 4.0;
  const orcHpPreE = orc.hp;
  me.cooldowns.w = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityW: true, aimWorldX: me.x, aimWorldZ: me.z + 4.0 }),
    { value: false },
    r.createCombatContext()
  );
  assert.ok(orc.hp < orcHpPreE, 'Excess Baggage Toss damages target');
  assert.ok(orc.stunTimer >= REGINALD_CONFIG.valiseStunSec - 0.05, 'Excess Baggage Toss stuns');
  assert.ok(orc.armorShredTimer > 0, 'Lost Luggage shreds enemy armor');

  // R First-Class Vault Drop + Custom Duty (B6k) vs Boss
  orc.isBoss = true;
  orc.hp = 2000;
  orc.maxHp = 2000;
  orc.x = me.x;
  orc.z = me.z + 2.0;
  orc.channeling = true;
  const bossHpPreR = orc.hp;
  me.cooldowns.r = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityR: true }),
    { value: false },
    r.createCombatContext()
  );
  assert.ok(orc.hp < bossHpPreR, 'First-Class Vault Drop damages boss');
  assert.equal(orc.channeling, false, 'Vault Drop interrupts boss channeling');
  assert.ok(me.activeBuffs.speed >= REGINALD_CONFIG.vipExpressSpeedSec - 0.1, 'VIP Express grants speed buff');
  console.log('PASS 4: Baggage Claim, Excess Baggage Toss, & First-Class Vault Drop');
}

console.log('=== ReginaldCombat: all passed ===');
