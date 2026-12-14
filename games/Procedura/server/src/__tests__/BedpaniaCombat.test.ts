import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import { AbilityInputHandler } from '../game/inputHandler.js';
import { PlayerPhysics } from '../game/playerPhysics.js';
import { decideBotAction } from '../game/botStrategy.js';
import { HeroBotController, createBotHumanizationState } from '../ai/HeroBotController.js';
import { HERO_ROSTER, type PlayerInputState, type PlayerState } from '../../../shared/protocol.js';
import { SKILL_TREES } from '../../../shared/skillTrees.js';
import { BEDPANIA_CONFIG } from '../game/heroes/bedpania.js';

function createMockIo(emitted?: Array<{ event: string; payload: unknown }>): Server {
  return {
    to: () => ({
      emit: (event: string, payload: unknown) => {
        emitted?.push({ event, payload });
      },
    }),
  } as unknown as Server;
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
    aimWorldZ: 3,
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
function startBedpaniaRoom(code: string): {
  r: any;
  me: PlayerState;
  ally: PlayerState;
  emitted: Array<{ event: string; payload: unknown }>;
} {
  const emitted: Array<{ event: string; payload: unknown }> = [];
  const room = new GameRoom(createMockIo(emitted), code);
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('b1'));
  room.handleLobbyUpdate('b1', { team: 'crimson', heroClass: 'bedpania', ready: true });
  room.handleDevFastForward({ targetElapsedSec: 5 });
  const r = room as any;
  clearInterval(r.tickInterval);
  const states: PlayerState[] = Array.from(r.players.values()).map((p: any) => p.state);
  const me = states.find((st) => st.id === 'b1')!;
  const ally = states.find((st) => st.team === me.team && st.id !== me.id)!;
  ally.isBot = false;
  me.x = 0;
  me.z = 0;
  ally.x = 0;
  ally.z = 2.0;
  // Clear enemies near origin for deterministic assertions
  r.enemies.clear();
  return { r, me, ally, emitted };
}

// 1. Base stats & roster registration
{
  const meta = HERO_ROSTER.bedpania;
  assert.equal(meta.name, 'Sister Bedpania');
  assert.equal(meta.maxHp, 175);
  assert.equal(meta.baseArmor, 0);
  assert.equal(meta.moveSpeed, 5.45);
  assert.equal(meta.baseDamage, 32);
  assert.equal(meta.abilities.lmb.damage, 32);
  assert.equal(meta.abilities.lmb.range, 10.5);
  assert.equal(meta.abilities.lmb.cooldown, 0.56);
  assert.equal(meta.abilities.q.cooldown, 6.5);
  assert.equal(meta.abilities.w?.cooldown, 9.0);
  assert.equal(meta.abilities.e!.cooldown, 10.0);
  assert.equal(meta.abilities.r.cooldown, 48.0);
  assert.equal(meta.modelPath, '/models/bedpania/bedpania.glb');
  console.log('PASS 1: Sister Bedpania base stats & 5-skill kit metadata');
}

// 2. Passive (+12% cooldown haste + 5m +6 HP/s healing aura)
{
  const { r, me, ally } = startBedpaniaRoom('BED2');
  me.cooldowns.q = 5.0;
  ally.hp = ally.maxHp - 40;
  me.hp = me.maxHp - 20;

  // Step 1.0s in 10 x 0.1s increments
  for (let i = 0; i < 10; i++) r.update(0.1);

  // Cooldown haste: 5.0 - 1.0 * 1.12 = 3.88
  assert.ok(
    Math.abs(me.cooldowns.q - 3.88) < 0.05,
    `expected +12% haste cooldown ~3.88s, got ${me.cooldowns.q}`
  );
  // Aura healed +6 HP/s over 1.0s
  assert.ok(ally.hp >= ally.maxHp - 35, `expected passive aura heal on ally (hp=${ally.hp})`);
  assert.ok(me.hp >= me.maxHp - 15, `expected passive aura heal on self (hp=${me.hp})`);
  console.log('PASS 2: Passive +12% cooldown haste & 5m +6 HP/s healing aura');
}

// 3. Tonic Hiccups stack/root/-12% armor + Contagious Hiccups 4.5m shockwave + Narrator cue
{
  const { r, me, emitted } = startBedpaniaRoom('BED3');
  me.level = 6;
  // Advance narrator clock past opening match_start flavor cooldown (14s)
  r.narrator.tick(30, 0.1, {
    actPhase: 'ACT1_LAND_GRAB',
    matchRunning: true,
    fountainPos: () => ({ x: -96, z: 0 }),
    fountainRange: 14,
  });
  const emp = { value: false };

  // LMB does NOT build Tonic Hiccups stacks
  AbilityInputHandler.evaluateCombatInput(me, blankInput({ primaryAttack: true }), emp, r.createCombatContext());
  assert.equal(me.hiccupStacks ?? 0, 0, 'LMB must not add hiccup stacks');

  // Cast 1 (Q) -> 1 stack
  AbilityInputHandler.evaluateCombatInput(me, blankInput({ abilityQ: true }), emp, r.createCombatContext());
  assert.equal(me.hiccupStacks, 1);

  // Cast 2 (W) -> 2 stacks
  AbilityInputHandler.evaluateCombatInput(me, blankInput({ abilityW: true }), emp, r.createCombatContext());
  assert.equal(me.hiccupStacks, 2);

  // Unlock Contagious Hiccups (B4k) & place an enemy behind Bedpania within 4.5m channeling
  // (behind her so E's frontal cone does not hit it—proving the 4.5m Contagious Hiccups shockwave does!)
  me.skillNodes = SKILL_TREES.bedpania.paths[1].nodes.slice(0, 6).map((n) => n.id);
  const foe: any = {
    id: 'en_hic',
    kind: 'orc',
    role: 'melee',
    name: 'Orc',
    x: 0,
    z: -3.2,
    aimAngle: 0,
    hp: 300,
    maxHp: 300,
    scale: 1,
    state: 'chase',
    stunTimer: 0,
    burnTimer: 0,
    burnOwnerId: null,
    chillTimer: 0,
    slowTimer: 0,
    attackCooldown: 0,
    moveSpeed: 3,
    contactDamage: 10,
    windupTimer: 0.5,
    windupMax: 0.8,
    homeX: 0,
    homeZ: -3.2,
    provoked: true,
    ambientTimer: 0,
    channeling: true,
  };
  r.enemies.set(foe.id, foe);

  // Cast 3 (E) -> 3 stacks -> triggers 0.6s self-root, -12% armor debuff, shockwave & narrator cue!
  AbilityInputHandler.evaluateCombatInput(me, blankInput({ abilityE: true }), emp, r.createCombatContext());
  assert.equal(me.hiccupStacks, 3);
  assert.ok((me.rootTimer ?? 0) >= BEDPANIA_CONFIG.hiccupRootSec - 0.01, 'self-roots for 0.6s');
  assert.ok((me.hiccupVulnerableTimer ?? 0) >= 2.5, 'applies ~2.8s -12% armor punish window');
  assert.equal(me.animState, 'tonic_hiccup', 'encodes tonic_hiccup animState');
  assert.ok(foe.hp < 300, 'Contagious Hiccups damages nearby enemy');
  assert.ok(foe.stunTimer > 0.5 && !foe.channeling, 'Contagious Hiccups interrupts & stuns');

  // Verify PlayerPhysics enforces hard root (blocks movement)
  const startX = me.x;
  const moved = PlayerPhysics.integrateMovement(
    me,
    blankInput({ moveX: 1, moveZ: 0 }),
    [],
    () => true,
    0.1
  );
  assert.equal(moved, false);
  assert.equal(me.x, startX, 'rooted Bedpania cannot translate');

  // Verify -12% armor increases damage taken during hiccup window
  me.shieldHp = 0;
  me.shieldTimer = 0;
  me.activeBuffs.shield = 0;
  const hpBefore = me.hp;
  r.damagePlayer(me, 100, 'enemy');
  const taken = hpBefore - me.hp;
  assert.ok(taken >= 110, `expected >= 110 dmg with -12% armor, took ${taken}`);

  // Verify NarratorDirector emitted defect_bedpania_hiccups
  const cueSent = emitted.some(
    (e) => e.event === 'narrator_cue' && (e.payload as any)?.category === 'defect_bedpania_hiccups'
  );
  assert.equal(cueSent, true, 'NarratorDirector emits defect_bedpania_hiccups cue');
  console.log('PASS 3: Tonic Hiccups 3-stack self-root, -12% armor, Contagious shockwave & Narrator cue');
}

// 4. W (Starchy Bandage Wrap) 90 HP absorb shield, Double Dosage (140 HP), & debuff cleanse
{
  const { r, me, ally } = startBedpaniaRoom('BED4');
  const ctx = r.createCombatContext();
  const emp = { value: false };

  ally.activeBuffs.chilled = 3.0;
  ally.activeBuffs.burning = 3.0;
  ally.rootTimer = 1.0;
  ally.armorShredTimer = 3.0;
  ally.armorShredPct = 0.18;
  ally.activeBuffs.shield = 0;

  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityW: true, aimWorldX: ally.x, aimWorldZ: ally.z }),
    emp,
    ctx
  );

  assert.equal(ally.shieldHp, 90, 'base W grants 90 HP absorb shield');
  assert.equal(ally.activeBuffs.chilled, 0, 'W cleanses chilled');
  assert.equal(ally.activeBuffs.burning, 0, 'W cleanses burning');
  assert.equal(ally.rootTimer, 0, 'W cleanses root');
  assert.equal(ally.armorShredTimer, 0, 'W cleanses armor shred');

  // Incoming 60 damage should be fully absorbed by the 90 HP shield without touching HP
  const allyHpBefore = ally.hp;
  r.damagePlayer(ally, 60, 'enemy');
  assert.equal(ally.hp, allyHpBefore, 'bandage shield absorbs damage before HP');
  assert.ok((ally.shieldHp ?? 0) < 90 && (ally.shieldHp ?? 0) > 0, 'shield depletes by absorbed damage');

  // Double Dosage keystone (A2k) boosts shield to 140 HP / 5s
  me.skillNodes = SKILL_TREES.bedpania.paths[0].nodes.slice(0, 3).map((n) => n.id);
  me.cooldowns.w = 0;
  ally.shieldHp = 0;
  ally.shieldTimer = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityW: true, aimWorldX: ally.x, aimWorldZ: ally.z }),
    emp,
    r.createCombatContext()
  );
  assert.equal(ally.shieldHp, 140, 'Double Dosage boosts W shield to 140 HP');
  assert.equal(ally.shieldTimer, 5.0, 'Double Dosage extends W shield to 5s');
  console.log('PASS 4: W Starchy Bandage Wrap shield absorption, Double Dosage & debuff cleanse');
}

// 5. R (Emergency Ward) 1-HP death-prevention floor (1.5s) + 35 HP/s healing + Miracle Elixir Q/W reset
{
  const { r, me, ally } = startBedpaniaRoom('BED5');
  me.level = 9;
  me.skillNodes = SKILL_TREES.bedpania.paths[0].nodes.map((n) => n.id); // includes Miracle Elixir A6k
  me.cooldowns.q = 5.0;
  me.cooldowns.w = 7.0;
  ally.hp = 20;
  ally.activeBuffs.shield = 0;
  ally.shieldHp = 0;

  const ctx = r.createCombatContext();
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityR: true, aimWorldX: ally.x, aimWorldZ: ally.z }),
    { value: false },
    ctx
  );

  // Miracle Elixir resets Q & W immediately
  assert.equal(me.cooldowns.q, 0, 'Miracle Elixir resets Q cooldown');
  assert.equal(me.cooldowns.w, 0, 'Miracle Elixir resets W cooldown');

  // Massive lethal blow inside the 1.5s window leaves ally at 1 HP!
  r.damagePlayer(ally, 9999, 'enemy');
  assert.equal(ally.hp, 1, 'Emergency Ward prevents death below 1 HP during first 1.5s');
  assert.equal(ally.respawnTimer, 0, 'ally stays alive at 1 HP');

  // Continuous 35 HP/s healing ticks up over 1.0s
  for (let i = 0; i < 10; i++) r.update(0.1);
  assert.ok(ally.hp >= 30, `Emergency Ward heals continuously (ally hp=${ally.hp})`);
  console.log('PASS 5: R Emergency Ward 1-HP death-prevention floor, 35 HP/s heal & Miracle Elixir');
}

// 6. Bot AI triage decisions (R on critical ally, W on debuffed ally, E on melee diver)
{
  const { r, me, ally } = startBedpaniaRoom('BED6');
  me.isBot = true;
  me.level = 5;
  ally.hp = Math.round(ally.maxHp * 0.25); // critical ally
  const ctrl = new HeroBotController(() => 0.5);
  const st = createBotHumanizationState();
  const input = blankInput();

  const decision = decideBotAction({
    self: me,
    players: [me, ally],
    tiles: r.tiles,
    enemies: [],
    spawners: [],
    activeObjective: null,
    boardingPass: { carrierId: null, pos: null },
    zeppelin: { active: false, channelingHeroId: null, channelingTeam: null, progress: 0, duration: 5 },
    isAct3: false,
    miniboss: r.miniboss,
  });
  assert.ok(decision.supportTarget?.isCritical, 'botStrategy flags critical ally supportTarget');
  ctrl.step({
    bot: me,
    state: st,
    input,
    decision,
    telegraphs: [],
    isWalkable: () => true,
    dt: 0.1,
  });
  assert.equal(input.abilityR, true, 'Bedpania bot drops Emergency Ward (R) on critical ally');

  // Now ally is healthy but debuffed, R on cooldown -> bot casts W
  me.cooldowns.r = 40;
  st.abilityGapTimer = 0;
  ally.hp = ally.maxHp;
  ally.activeBuffs.chilled = 3.0;
  const decW = decideBotAction({
    self: me,
    players: [me, ally],
    tiles: r.tiles,
    enemies: [],
    spawners: [],
    activeObjective: null,
    boardingPass: { carrierId: null, pos: null },
    zeppelin: { active: false, channelingHeroId: null, channelingTeam: null, progress: 0, duration: 5 },
    isAct3: false,
    miniboss: r.miniboss,
  });
  ctrl.step({
    bot: me,
    state: st,
    input,
    decision: decW,
    telegraphs: [],
    isWalkable: () => true,
    dt: 0.1,
  });
  assert.equal(input.abilityW, true, 'Bedpania bot uses W reactively to cleanse debuffed ally');
  console.log('PASS 6: Sister Bedpania Bot AI triage priorities');
}

console.log('ALL BEDPANIA COMBAT TESTS PASSED');
