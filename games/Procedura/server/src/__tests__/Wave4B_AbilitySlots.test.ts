import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import { AbilityInputHandler } from '../game/inputHandler.js';
import { PlayerPhysics } from '../game/playerPhysics.js';
import { createReginaldRuntimeState, tickReginaldPassive } from '../game/heroes/reginald.js';
import { HERO_ROSTER, type HeroId } from '../../../shared/heroData.js';
import type { PlayerInputState, PlayerState } from '../../../shared/protocol.js';
import { CHILL_SLOW_MULT } from '../../../shared/balance/combat.js';
import { SKILL_TREES } from '../../../shared/skillTrees.js';

const FOUR_SLOT: HeroId[] = ['garrik', 'lyra', 'mirella', 'reginald', 'barnaby', 'sneaksworth'];
const FIVE_SLOT: HeroId[] = ['vaelen', 'bedpania'];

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

// 1. Roster data: second ability lives in `w` (key W, display W) for the six 4-slot heroes
for (const id of FOUR_SLOT) {
  const ab = HERO_ROSTER[id].abilities;
  assert.ok(ab.w, `${id} has a W ability`);
  assert.equal(ab.w!.key, 'W');
  assert.equal(ab.w!.displayKey, 'W');
  assert.equal(ab.e, undefined, `${id} has no E ability`);
  assert.ok(!/Also bound to E/.test(ab.w!.tooltipDetails), `${id} W tooltip no longer claims an E binding`);
}
for (const id of FIVE_SLOT) {
  const ab = HERO_ROSTER[id].abilities;
  assert.ok(ab.w && ab.e, `${id} keeps both W and E`);
  assert.equal(ab.e!.key, 'E');
  assert.equal(ab.e!.displayKey, 'E');
}
console.log('PASS 1: six 4-slot heroes use abilities.w; Abuelo and Bedpania keep W and E');

// 2. Skill trees: no 'e' ability tags or cdE mods left on the six heroes; Abuelo and Bedpania keep theirs
for (const id of FOUR_SLOT) {
  for (const path of SKILL_TREES[id].paths) {
    for (const node of path.nodes) {
      assert.notEqual(node.ability, 'e', `${node.id} still tagged e`);
      assert.ok(!node.mods || !('cdE' in node.mods), `${node.id} still has a cdE mod`);
    }
  }
}
const cdWNodes = FOUR_SLOT.flatMap((id) => SKILL_TREES[id].paths.flatMap((p) => p.nodes)).filter((n) => n.mods && 'cdW' in n.mods);
assert.equal(cdWNodes.length, 6, 'one cooldown node per 4-slot hero (Cleave Through, Second Vault, Ice Quarry, Smoke Screen, Rubber Stamp, Quick Toss)');
const vaelenE = SKILL_TREES.vaelen.paths.flatMap((p) => p.nodes).filter((n) => n.ability === 'e');
assert.ok(vaelenE.length > 0 && vaelenE.some((n) => n.mods && 'cdE' in n.mods), 'Abuelo keeps E nodes');
console.log('PASS 2: skill trees use W / cdW for the six heroes');

// 3. Server: W fires the second ability and sets cooldowns.w; E does nothing for these heroes
/* eslint-disable @typescript-eslint/no-explicit-any */
function startRoom(code: string, hero: HeroId): { r: any; me: PlayerState } {
  const room = new GameRoom(createMockIo(), code);
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('p1'));
  room.handleLobbyUpdate('p1', { team: 'crimson', heroClass: hero, ready: true });
  room.handleDevFastForward({ targetElapsedSec: 5 });
  const r = room as any;
  clearInterval(r.tickInterval);
  const me: PlayerState = (Array.from(r.players.values()) as any[]).map((p) => p.state).find((s) => s.id === 'p1');
  me.x = -96;
  me.z = -96;
  me.aimAngle = 0;
  r.enemies.clear();
  const fountainTile = r.tiles.get('-2,-2');
  if (fountainTile) fountainTile.obstacles = [];
  return { r, me };
}

for (const id of FOUR_SLOT) {
  const { r, me } = startRoom(`SLOT${id.slice(0, 3).toUpperCase()}`, id);
  const base = HERO_ROSTER[id].abilities.w!.cooldown;

  me.cooldowns.w = 0;
  me.cooldowns.e = 0;
  AbilityInputHandler.evaluateCombatInput(me, blankInput({ abilityE: true }), { value: false }, r.createCombatContext());
  assert.equal(me.cooldowns.w, 0, `${id}: E input does not fire the W ability`);
  assert.equal(me.cooldowns.e, 0, `${id}: E input does nothing`);

  AbilityInputHandler.evaluateCombatInput(me, blankInput({ abilityW: true }), { value: false }, r.createCombatContext());
  assert.ok(me.cooldowns.w > 0 && me.cooldowns.w <= base, `${id}: W input starts the W cooldown (${me.cooldowns.w})`);
  assert.equal(me.cooldowns.e, 0, `${id}: cooldowns.e is never touched`);
}
console.log('PASS 3: W input fires ability 2 and uses cooldowns.w for the six 4-slot heroes; E is inert');

// 4. cdW skill mod shortens the W cooldown (Reginald: Quick Toss 7.5 -> 6.0)
{
  const { r, me } = startRoom('SLOTCDW', 'reginald');
  me.level = 10;
  const quickToss = SKILL_TREES.reginald.paths.flatMap((p) => p.nodes).find((n) => n.mods && 'cdW' in n.mods)!;
  me.skillNodes = [quickToss.id];
  me.cooldowns.w = 0;
  AbilityInputHandler.evaluateCombatInput(me, blankInput({ abilityW: true }), { value: false }, r.createCombatContext());
  assert.equal(me.cooldowns.w, 6.0);
  console.log('PASS 4: cdW mods apply to the W cooldown');
}

// 5. Chill: hero movement reads CHILL_SLOW_MULT (no 0.72 literal), text says 28%
{
  const src = readFileSync(new URL('../game/playerPhysics.ts', import.meta.url), 'utf8');
  assert.ok(!/\*=\s*0\.72/.test(src), 'playerPhysics.ts has no 0.72 chill literal');
  assert.ok(!src.includes('0.65 = 35%'), 'stale 0.65 comment removed');
  assert.ok(src.includes('CHILL_SLOW_MULT'));

  const { me } = startRoom('SLOTCHL', 'sneaksworth');
  const walk = (chilled: number): number => {
    me.x = -96;
    me.z = -96;
    me.rootTimer = 0;
    me.activeBuffs.speed = 0;
    me.activeBuffs.chilled = chilled;
    me.stealthTimer = 0;
    me.bootJingleTimer = 0;
    PlayerPhysics.integrateMovement(me, blankInput({ moveZ: 1 }), [], () => true, 1.0);
    return me.z + 96;
  };
  const normal = walk(0);
  const chilled = walk(2);
  assert.ok(Math.abs(chilled / normal - CHILL_SLOW_MULT) < 1e-6, `chilled hero moves at ${CHILL_SLOW_MULT}x`);

  const text = (id: HeroId): string => JSON.stringify(HERO_ROSTER[id]) + JSON.stringify(SKILL_TREES[id]);
  assert.ok(HERO_ROSTER.mirella.passiveTooltip.includes('28%'));
  assert.ok(!text('mirella').includes('35%'));
  assert.ok(!text('lyra').includes('35% slower'));
  const find = (id: HeroId, name: string): string => SKILL_TREES[id].paths.flatMap((p) => p.nodes).find((n) => n.name === name)!.detail;
  assert.ok(find('lyra', 'Downwind').includes('28% slower'));
  assert.ok(find('lyra', 'Pin Down').includes('28% slower'));
  assert.equal(find('mirella', 'Cold Snap'), 'Enemies Chilled by Brrr-gitta are slowed 38% instead of 28%.');
  console.log('PASS 5: hero Chill reads CHILL_SLOW_MULT; Chill text says 28% and Cold Snap says 38%');
}

// 6. Tooltips match live behavior (B8)
{
  const lyra = HERO_ROSTER.lyra.passiveTooltip;
  assert.ok(lyra.includes('+24% Move Speed') && lyra.includes('6.5m'));
  assert.ok(lyra.includes('Haste (+35% Move Speed for 3.5s)'));
  assert.ok(!lyra.includes('+25%'));
  assert.ok(HERO_ROSTER.lyra.abilities.q.tooltipDetails.includes('reveals rivals hiding in brush for 1.5s'));
  const mir = HERO_ROSTER.mirella.passiveTooltip;
  assert.ok(mir.includes('3.8s') && mir.includes('1.8s') && mir.includes('3.5s'));
  assert.ok(/cosmetic only/.test(mir) && /never slows/.test(mir));
  console.log('PASS 6: Fungalina and Brrr-gitta tooltips match the live numbers');
}

// 7. Reginald Q6 text and Compound Interest threshold
{
  const passive = HERO_ROSTER.reginald.passiveTooltip;
  for (const needle of ['250 unspent gold', 'max 4', '1,000g', 'Boarding Pass', '+6% Armor', '+24%', '-16%'.replace('-', '−'), '+8%', '20%']) {
    assert.ok(passive.includes(needle), `Reginald passive mentions ${needle}`);
  }
  const ci = SKILL_TREES.reginald.paths.flatMap((p) => p.nodes).find((n) => n.name === 'Compound Interest')!;
  assert.ok(ci.detail.includes('≥2 Hoard Stacks (500+ gold)'));
  assert.ok(ci.short.includes('≥2'));

  const { me } = startRoom('SLOTCI', 'reginald');
  me.skillNodes = SKILL_TREES.reginald.paths[0].nodes.slice(0, 6).map((n) => n.id);
  const runtime = createReginaldRuntimeState();
  let paid = 0;
  const hooks = { onCompoundInterest: (_p: PlayerState, g: number) => (paid += g) };
  me.gold = 400;
  tickReginaldPassive(me, runtime, 11, hooks);
  assert.equal(paid, 0, '1 stack (400g) earns no Compound Interest');
  me.gold = 500;
  tickReginaldPassive(me, runtime, 11, hooks);
  assert.equal(paid, 4, '2 stacks (500g) earn Compound Interest');
  me.gold = 0;
  me.hasBoardingPass = true;
  paid = 0;
  tickReginaldPassive(me, runtime, 11, hooks);
  assert.equal(paid, 0, 'the Pass alone is only 1 stack');
  me.gold = 250;
  tickReginaldPassive(me, runtime, 11, hooks);
  assert.equal(paid, 4, '250g plus the Pass is 2 stacks');
  console.log('PASS 7: Reginald Hoard numbers, Pass stack and Compound Interest threshold');
}

console.log('=== Wave4B_AbilitySlots: all passed ===');
process.exit(0);
