import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import { AbilityInputHandler } from '../game/inputHandler.js';
import type { HeroId } from '../../../shared/heroData.js';
import { TILE_WORLD_SIZE, type PlayerInputState, type PlayerState } from '../../../shared/protocol.js';

/**
 * Wave 4 Track B (B3): the L1 stat re-base must not change any Q / W / R damage.
 * Numbers below were recorded on the pre-Wave-4 kits (commit 87aea08) at Lv.1, no upgrades,
 * no skill nodes, 0 gold, no crits, against a 1,000,000 HP skeleton.
 */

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

type Slot = 'q' | 'w' | 'r';

/* eslint-disable @typescript-eslint/no-explicit-any */
function measure(hero: HeroId, slot: Slot): number {
  const room = new GameRoom(createMockIo(), `PAR${hero.slice(0, 3)}${slot}`);
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('p1'));
  room.handleLobbyUpdate('p1', { team: 'crimson', heroClass: hero, ready: true });
  room.handleDevFastForward({ targetElapsedSec: 5 });
  const r = room as any;
  clearInterval(r.tickInterval);
  const me: PlayerState = (Array.from(r.players.values()) as any[]).map((p) => p.state).find((s) => s.id === 'p1');
  me.x = -2 * TILE_WORLD_SIZE;
  me.z = -2 * TILE_WORLD_SIZE;
  me.aimAngle = 0;
  me.gold = 0;
  r.enemies.clear();
  const fountainTile = r.tiles.get('-2,-2');
  if (fountainTile) fountainTile.obstacles = [];

  r.spawnEnemy('skeleton', me.x, me.z + 3.0, null, undefined, true, { tier: 1 });
  const mob = Array.from(r.enemies.values())[0] as any;
  mob.spawnTimer = 0;
  mob.hp = 1_000_000;
  mob.maxHp = 1_000_000;
  me.level = 4; // unlocks the ultimate without recalculating L1 attackDamage
  me.hp = me.maxHp;

  const origRandom = Math.random;
  Math.random = () => 0.999; // never crit
  try {
    me.cooldowns.q = 0;
    me.cooldowns.w = 0;
    me.cooldowns.e = 0;
    me.cooldowns.r = 0;
    const inputs: Partial<PlayerInputState> = {
      aimWorldX: mob.x,
      aimWorldZ: mob.z,
      abilityQ: slot === 'q',
      abilityR: slot === 'r',
      // Pre-Wave-4 kits fire on E or W; post-Wave-4 kits fire on W only.
      abilityW: slot === 'w',
      abilityE: slot === 'w',
    };
    AbilityInputHandler.evaluateCombatInput(me, blankInput(inputs), { value: false }, r.createCombatContext());
  } finally {
    Math.random = origRandom;
  }
  return mob.maxHp - mob.hp;
}

const BASELINE: Record<string, number> = {
  'bedpania.q': 45,
  'bedpania.w': 55,
  'bedpania.r': 0,
  'reginald.q': 75,
  'reginald.w': 95,
  'reginald.r': 260,
  'barnaby.q': 50,
  'barnaby.w': 65,
  'barnaby.r': 0,
  'sneaksworth.q': 85,
  'sneaksworth.w': 0,
  'sneaksworth.r': 220,
};

const heroes: HeroId[] = ['bedpania', 'reginald', 'barnaby', 'sneaksworth'];
const slots: Slot[] = ['q', 'w', 'r'];
for (const h of heroes) {
  for (const sl of slots) {
    const key = `${h}.${sl}`;
    assert.equal(measure(h, sl), BASELINE[key], `${key} L1 damage must match the pre-Wave-4 value`);
  }
}
console.log('PASS: Q/W/R damage at Lv.1 is identical to pre-Wave-4 for Bedpania, Reginald, Barnaby and Sneaksworth');
console.log('=== Wave4B_AbilityParity: all passed ===');
process.exit(0);
