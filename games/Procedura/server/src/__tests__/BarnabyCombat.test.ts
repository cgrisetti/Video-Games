import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import { AbilityInputHandler } from '../game/inputHandler.js';
import { HERO_ROSTER, type PlayerInputState, type PlayerState } from '../../../shared/protocol.js';
import { SKILL_TREES } from '../../../shared/skillTrees.js';
import {
  BARNABY_CONFIG,
  createBarnabyRuntimeState,
  getBarnabyMaxInterns,
  resetBarnabyState,
  tickBarnabyPassive,
} from '../game/heroes/barnaby.js';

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
function startBarnabyRoom(code: string): {
  r: any;
  me: PlayerState;
  emitted: Array<{ event: string; payload: unknown }>;
} {
  const emitted: Array<{ event: string; payload: unknown }> = [];
  const room = new GameRoom(createMockIo(emitted), code);
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('b1'));
  room.handleLobbyUpdate('b1', { team: 'crimson', heroClass: 'barnaby', ready: true });
  room.handleDevFastForward({ targetElapsedSec: 5 });
  const r = room as any;
  clearInterval(r.tickInterval);
  const states: PlayerState[] = Array.from(r.players.values()).map((p: any) => p.state);
  const me = states.find((st) => st.id === 'b1')!;
  me.x = 0;
  me.z = 0;
  me.aimAngle = 0;
  r.enemies.clear();
  r.projectiles.clear();
  r.telegraphs.clear();
  return { r, me, emitted };
}

// 1. Base stats & roster registration
{
  const meta = HERO_ROSTER.barnaby;
  assert.equal(meta.id, 'barnaby');
  assert.equal(meta.abilities.lmb.damage, BARNABY_CONFIG.boltDamage);
  assert.equal(meta.abilities.lmb.cooldown, BARNABY_CONFIG.boltCooldown);
  assert.equal(meta.abilities.q.cooldown, BARNABY_CONFIG.internCooldown);
  assert.equal(meta.abilities.w!.cooldown, BARNABY_CONFIG.stampCooldown);
  assert.equal(meta.abilities.r.cooldown, BARNABY_CONFIG.takeoverCooldown);
  assert.equal(meta.modelPath, '/models/barnaby/barnaby.glb');
  console.log('PASS 1: Barnaby base stats & roster metadata');
}

// 2. Passive state, LMB Red-Tape Bolt intern scaling, & strike suppression
{
  const { r, me } = startBarnabyRoom('BAR2');
  const runtime = createBarnabyRuntimeState();
  resetBarnabyState(me, runtime);
  assert.equal(me.internStacks, 1, 'Starts with 1 loyal unpaid intern');
  assert.equal(me.internGrievanceStacks, 0);
  assert.equal(me.auditStrikeTimer, 0);

  me.internStacks = 3;
  me.cooldowns.lmb = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ primaryAttack: true }),
    { value: false },
    r.createCombatContext()
  );
  const boltWithInterns = Array.from(r.projectiles.values())[0] as any;
  assert.equal(boltWithInterns.kind, 'ink_bolt');
  assert.equal(
    boltWithInterns.damage,
    BARNABY_CONFIG.boltDamage + 3 * BARNABY_CONFIG.internBoltBonusPerStack,
    'Red-Tape Bolt scales with active interns'
  );

  // During Guild Labor Audit Strike, interns stop assisting LMB
  r.projectiles.clear();
  me.cooldowns.lmb = 0;
  me.auditStrikeTimer = 2.0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ primaryAttack: true }),
    { value: false },
    r.createCombatContext()
  );
  const boltOnStrike = Array.from(r.projectiles.values())[0] as any;
  assert.equal(
    boltOnStrike.damage,
    BARNABY_CONFIG.boltDamage,
    'Active Labor Strike suppresses intern LMB bonus'
  );
  console.log('PASS 2: Red-Tape Bolt intern scaling & strike suppression');
}

// 3. Q Unpaid Internship, Grievance -> Labor Strike, & E Form 12-B Stamp resolution
{
  const { r, me } = startBarnabyRoom('BAR3');
  resetBarnabyState(me);
  r.spawnEnemy('goblin', 0, 4, null, undefined, true, { tier: 1 });
  const mob = Array.from(r.enemies.values())[0] as any;
  mob.spawnTimer = 0;
  const hpBefore = mob.hp;

  // Cast Q #1 -> +1 intern (to 2), +1 grievance
  me.cooldowns.q = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityQ: true, aimWorldX: 0, aimWorldZ: 4 }),
    { value: false },
    r.createCombatContext()
  );
  assert.ok(mob.hp < hpBefore, 'Unpaid Internship deals AoE damage');
  assert.equal(me.internStacks, 2);
  assert.equal(me.internGrievanceStacks, 1);

  // Cast Q #2 -> +1 intern (to 3 cap), +1 grievance (2)
  me.cooldowns.q = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityQ: true, aimWorldX: 0, aimWorldZ: 4 }),
    { value: false },
    r.createCombatContext()
  );
  assert.equal(me.internStacks, 3);
  assert.equal(me.internGrievanceStacks, 2);

  // Cast Q #3 -> reaches grievanceMaxStacks (3) -> triggers Guild Labor Audit Strike!
  me.cooldowns.q = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityQ: true, aimWorldX: 0, aimWorldZ: 4 }),
    { value: false },
    r.createCombatContext()
  );
  assert.equal(me.internGrievanceStacks, 0);
  assert.equal(me.auditStrikeTimer, BARNABY_CONFIG.auditStrikeDurationSec);

  // Cast E (Form 12-B Stamp) -> resolves strike & stuns enemy
  me.cooldowns.w = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityW: true, aimWorldX: 0, aimWorldZ: 4 }),
    { value: false },
    r.createCombatContext()
  );
  assert.equal(me.auditStrikeTimer, 0, 'Form 12-B Stamp immediately ends Labor Strike');
  assert.ok(mob.stunTimer >= BARNABY_CONFIG.stampRootSec - 0.05, 'Form 12-B Stamp stuns/roots target');
  console.log('PASS 3: Unpaid Internship, Grievance Strike, & Form 12-B Stamp');
}

// 4. R Hostile Takeover & Keystones (A2k Unpaid Overtime, A4k Fast-Track, A6k Severance, B2k Scab Skeletons, B4k Audit Penalty, B6k Executive Bonus)
{
  const { r, me } = startBarnabyRoom('BAR4');
  me.level = 10;
  me.skillNodes = [
    ...SKILL_TREES.barnaby.paths[0].nodes.map((n) => n.id),
    ...SKILL_TREES.barnaby.paths[1].nodes.map((n) => n.id),
  ];
  assert.equal(getBarnabyMaxInterns(me), BARNABY_CONFIG.maxInternsOvertime);

  // Passive volley & Scab Skeletons picket damage
  const runtime = createBarnabyRuntimeState();
  resetBarnabyState(me, runtime);
  me.internStacks = 4;
  let volleyTotal = 0;
  let picketTotal = 0;
  tickBarnabyPassive(me, runtime, 1.05, {
    onInternVolley: (_p, dmg) => {
      volleyTotal += dmg;
    },
    onPicketDamage: (_p, dmg) => {
      picketTotal += dmg;
    },
  });
  assert.equal(
    volleyTotal,
    4 * (BARNABY_CONFIG.internDpsBase + BARNABY_CONFIG.internDpsOvertimeBonus),
    'Unpaid Overtime boosts intern volley DPS'
  );

  me.auditStrikeTimer = 2.0;
  tickBarnabyPassive(me, runtime, 1.05, {
    onPicketDamage: (_p, dmg) => {
      picketTotal += dmg;
    },
  });
  assert.equal(picketTotal, BARNABY_CONFIG.scabPicketDps, 'Scab Skeletons deals picket DPS during strike');

  // Executive Bonus (B6k): Q CD -2s & summons 2 interns
  me.auditStrikeTimer = 0;
  me.internStacks = 1;
  me.cooldowns.q = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityQ: true, aimWorldX: 0, aimWorldZ: 4 }),
    { value: false },
    r.createCombatContext()
  );
  assert.equal(me.internStacks, 3, 'Executive Bonus summons 2 interns per Q cast');
  assert.ok(me.cooldowns.q < BARNABY_CONFIG.internCooldown - 1.5, 'Executive Bonus reduces Q cooldown');

  // Fast-Track Paperwork (A4k) & Audit Penalty (B4k) on Form 12-B Stamp
  r.spawnEnemy('orc', 0, 4, null, undefined, true, { tier: 1 });
  const orc = Array.from(r.enemies.values())[0] as any;
  orc.spawnTimer = 0;
  me.hp = me.maxHp - 60;
  me.activeBuffs.speed = 0;
  me.cooldowns.w = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityW: true, aimWorldX: 0, aimWorldZ: 4 }),
    { value: false },
    r.createCombatContext()
  );
  assert.ok(me.hp > me.maxHp - 60, 'Fast-Track Paperwork heals Barnaby');
  assert.ok(me.activeBuffs.speed >= BARNABY_CONFIG.fastTrackSpeedSec - 0.1);
  assert.ok(orc.armorShredTimer > 0, 'Audit Penalty shreds enemy armor');

  // R Hostile Takeover + Severance Package (A6k)
  const orcHpBefore = orc.hp;
  me.internStacks = 1;
  me.cooldowns.r = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityR: true, aimWorldX: 0, aimWorldZ: 4 }),
    { value: false },
    r.createCombatContext()
  );
  const telegraph = Array.from(r.telegraphs.values()).find((t: any) => t.kind === 'auditor_takeover') as any;
  assert.ok(telegraph, 'Hostile Takeover spawns ground telegraph');
  assert.equal(me.internStacks, BARNABY_CONFIG.maxInternsOvertime, 'Hostile Takeover refills interns to max');
  assert.ok(orc.hp < orcHpBefore, 'Severance Package deals immediate burst damage on R cast');
  console.log('PASS 4: Hostile Takeover & Barnaby keystones');
}

console.log('=== BarnabyCombat: all passed ===');
