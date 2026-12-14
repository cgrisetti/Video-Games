import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import { HERO_ROSTER, type PlayerState } from '../../../shared/protocol.js';
import { AbilityInputHandler } from '../game/inputHandler.js';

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

function runMirellaSyncTests(): void {
  console.log('=== Running Brrr-gitta (The Royal Ice-Cube) Multiplayer Snapshot Sync Tests ===');

  const meta = HERO_ROSTER.mirella;
  assert.equal(meta.modelPath, '/models/mirella/mirella.glb');
  assert.equal(meta.abilities.lmb.damage, 31, 'Combat math preserved: Ice Shard base damage');
  assert.equal(meta.abilities.lmb.cooldown, 0.53, 'Tactical pacing: Ice Shard cooldown');
  assert.equal(meta.abilities.q.cooldown, 5.2, 'Combat math preserved: Frost Ring cooldown');
  assert.equal(meta.abilities.w!.cooldown, 8.5, 'Combat math preserved: Glacial Pillar cooldown');
  assert.equal(meta.abilities.r.cooldown, 18.0, 'Combat math preserved: Blizzard cooldown');

  const room = new GameRoom(createMockIo(), 'MIRE');
  room.addPlayer(createMockSocket('m1'));
  room.handleLobbyUpdate('m1', { team: 'crimson', heroClass: 'mirella', ready: true });
  const r = room as any;
  r.phase = 'playing';

  const pl = r.players.get('m1');
  const mirella = pl.state as PlayerState;
  mirella.level = 5;
  mirella.x = 0;
  mirella.z = 0;

  // 1. LMB Ice Shard -> cast_frost (zero Self-Chill)
  mirella.cooldowns.lmb = 0;
  mirella.selfChillTimer = 0;
  AbilityInputHandler.evaluateCombatInput(
    mirella,
    {
      moveX: 0,
      moveZ: 0,
      aimAngle: 0,
      aimWorldX: 0,
      aimWorldZ: 6,
      primaryAttack: true,
      abilityQ: false,
      abilityE: false,
      abilityR: false,
      interact: false,
    },
    { value: false },
    r.createCombatContext()
  );
  assert.equal(mirella.animState, 'cast_frost', 'LMB Ice Shard encodes cast_frost');
  assert.equal(mirella.cooldowns.lmb, 0.53, 'LMB cooldown tuned');

  // 2. W Glacial Pillar -> cast_pillar + visual selfChillTimer
  mirella.cooldowns.w = 0;
  AbilityInputHandler.evaluateCombatInput(
    mirella,
    {
      moveX: 0,
      moveZ: 0,
      aimAngle: 0,
      aimWorldX: 0,
      aimWorldZ: 5,
      primaryAttack: false,
      abilityQ: false,
      abilityW: true,
      abilityE: false,
      abilityR: false,
      interact: false,
    },
    { value: false },
    r.createCombatContext()
  );
  assert.equal(mirella.animState, 'cast_pillar', 'W Glacial Pillar encodes cast_pillar');
  assert.ok((mirella.selfChillTimer ?? 0) >= 2.0, 'Glacial Pillar triggers visual Self-Chill window');

  // 3. Q Frost Ring -> cast_freeze
  mirella.cooldowns.q = 0;
  AbilityInputHandler.evaluateCombatInput(
    mirella,
    {
      moveX: 0,
      moveZ: 0,
      aimAngle: 0,
      aimWorldX: 0,
      aimWorldZ: 3,
      primaryAttack: false,
      abilityQ: true,
      abilityE: false,
      abilityR: false,
      interact: false,
    },
    { value: false },
    r.createCombatContext()
  );
  assert.equal(mirella.animState, 'cast_freeze', 'Q Frost Ring encodes cast_freeze');

  // 4. R Blizzard -> cast_blizzard
  mirella.cooldowns.r = 0;
  AbilityInputHandler.evaluateCombatInput(
    mirella,
    {
      moveX: 0,
      moveZ: 0,
      aimAngle: 0,
      aimWorldX: 0,
      aimWorldZ: 5,
      primaryAttack: false,
      abilityQ: false,
      abilityE: false,
      abilityR: true,
      interact: false,
    },
    { value: false },
    r.createCombatContext()
  );
  assert.equal(mirella.animState, 'cast_blizzard', 'R Blizzard encodes cast_blizzard');
  assert.ok((mirella.selfChillTimer ?? 0) >= 3.0, 'Blizzard triggers visual Self-Chill window');

  // 5. Snapshot transitions cast_freeze -> self_chill -> idle thaw cleanly
  pl.input = {
    moveX: 0,
    moveZ: 0,
    aimAngle: 0,
    aimWorldX: 0,
    aimWorldZ: 5,
    primaryAttack: false,
    abilityQ: false,
    abilityE: false,
    abilityR: false,
    interact: false,
  };
  for (let i = 0; i < 8; i++) {
    r.update(0.08);
  }
  const chillSnap = room.getSnapshot().players.find((p) => p.id === 'm1')!;
  assert.equal(chillSnap.animState, 'self_chill', 'Snapshot encodes self_chill after cast lock');
  assert.ok((chillSnap.selfChillTimer ?? 0) > 0, 'Snapshot carries remaining selfChillTimer');

  // Advance until Self-Chill thaws completely
  for (let i = 0; i < 45; i++) {
    r.update(0.08);
  }
  const thawedSnap = room.getSnapshot().players.find((p) => p.id === 'm1')!;
  assert.equal(thawedSnap.animState, 'idle', 'Snapshot returns smoothly to idle after thaw');
  assert.equal(thawedSnap.selfChillTimer, 0, 'selfChillTimer decays cleanly to 0');

  clearInterval(r.tickInterval);
  console.log('ALL BRRR-GITTA MULTIPLAYER SNAPSHOT SYNC TESTS PASSED!');
}

runMirellaSyncTests();
