import assert from 'node:assert/strict';
import { HERO_ROSTER } from '../../../../shared/heroData.js';
import type { AbilityDescriptor } from '../../../../shared/heroData.js';
import {
  ACTION_SLOT_KEYCAP,
  ACTION_SLOT_ORDER,
  buildActionSockets,
  socketCooldown,
} from '../actionBarSlots.js';

const ab = (key: AbilityDescriptor['key'], displayKey: AbilityDescriptor['displayKey'], name: string): AbilityDescriptor => ({
  key,
  displayKey,
  gamepadBind: 'RB',
  name,
  cooldown: 4,
  damage: 10,
  shortSummary: '',
  tooltipDetails: '',
  description: '',
  telegraphShape: 'cone',
  castMode: 'instant',
  range: 1,
  radius: 1,
});

// Keycap table
assert.deepEqual(ACTION_SLOT_KEYCAP, { LMB: 'LMB', Q: 'Q', W: 'RMB', E: 'E', R: 'R' });
assert.deepEqual([...ACTION_SLOT_ORDER], ['lmb', 'q', 'w', 'e', 'r']);

// Legacy shape: second ability stored as abilities.e with displayKey 'W'
const legacy = buildActionSockets({
  lmb: ab('LMB', 'LMB', 'Hit'),
  q: ab('Q', 'Q', 'Dash'),
  e: ab('E', 'W', 'Cleave'),
  r: ab('R', 'R', 'Ult'),
});
assert.equal(legacy.length, 5);
assert.deepEqual(legacy.map((s) => s.slot), ['lmb', 'q', 'w', 'e', 'r']);
assert.deepEqual(legacy.map((s) => s.keycap), ['LMB', 'Q', 'RMB', 'E', 'R']);
assert.equal(legacy[2].ability?.name, 'Cleave');
assert.equal(legacy[3].ability, null, 'E socket is empty for 4-slot heroes');
assert.equal(legacy[3].cooldownKey, null);
// Cooldown follows the ability's own key (legacy: cooldowns.e)
assert.equal(socketCooldown(legacy[2], { e: 3.5, w: 9 }), 3.5);
assert.equal(socketCooldown(legacy[3], { e: 3.5, w: 9 }), 0, 'empty socket never has a cooldown');

// New shape: abilities.w with key 'W'
const modern = buildActionSockets({
  lmb: ab('LMB', 'LMB', 'Hit'),
  q: ab('Q', 'Q', 'Dash'),
  w: ab('W', 'W', 'Cleave'),
  r: ab('R', 'R', 'Ult'),
});
assert.deepEqual(modern.map((s) => s.ability?.name ?? null), ['Hit', 'Dash', 'Cleave', null, 'Ult']);
assert.equal(socketCooldown(modern[2], { e: 3.5, w: 2 }), 2);

// Five-skill hero fills every socket
const five = buildActionSockets({
  lmb: ab('LMB', 'LMB', 'a'),
  q: ab('Q', 'Q', 'b'),
  w: ab('W', 'W', 'c'),
  e: ab('E', 'E', 'd'),
  r: ab('R', 'R', 'f'),
});
assert.ok(five.every((s) => s.ability !== null));

// Every real hero (whatever shape the data is in today) gets exactly 5 ordered sockets,
// a populated LMB/Q/W/R and a dimmed-empty or filled E.
for (const [id, meta] of Object.entries(HERO_ROSTER)) {
  const socks = buildActionSockets(meta.abilities);
  assert.equal(socks.length, 5, id);
  assert.deepEqual(socks.map((s) => s.slot), ['lmb', 'q', 'w', 'e', 'r'], id);
  for (const slot of ['lmb', 'q', 'w', 'r'] as const) {
    assert.ok(socks.find((s) => s.slot === slot)?.ability, `${id} has ${slot}`);
  }
}

console.log('Wave4D_ActionBarSlots: ok');
