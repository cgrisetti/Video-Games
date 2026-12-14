import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import { AbilityInputHandler } from '../game/inputHandler.js';
import { HERO_ROSTER, TILE_WORLD_SIZE, type PlayerInputState, type PlayerState } from '../../../shared/protocol.js';
import { SKILL_TREES } from '../../../shared/skillTrees.js';
import {
  SNEAKSWORTH_CONFIG,
  resetSneaksworthState,
  tickSneaksworthPassive,
  triggerSneaksworthEncore,
} from '../game/heroes/sneaksworth.js';
import { setPvpDamageEnabled } from '../game/teamRules.js';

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
function startSneaksworthRoom(code: string): { r: any; me: PlayerState } {
  const room = new GameRoom(createMockIo(), code);
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('s1'));
  room.handleLobbyUpdate('s1', { team: 'crimson', heroClass: 'sneaksworth', ready: true });
  room.handleDevFastForward({ targetElapsedSec: 5 });
  const r = room as any;
  clearInterval(r.tickInterval);
  const states: PlayerState[] = Array.from(r.players.values()).map((p: any) => p.state);
  const me = states.find((st) => st.id === 's1')!;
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
  const meta = HERO_ROSTER.sneaksworth;
  assert.equal(meta.id, 'sneaksworth');
  assert.equal(meta.abilities.lmb.damage, SNEAKSWORTH_CONFIG.daggerDamage);
  assert.equal(meta.abilities.lmb.cooldown, SNEAKSWORTH_CONFIG.daggerCooldown);
  assert.equal(meta.abilities.q.cooldown, SNEAKSWORTH_CONFIG.lungeCooldown);
  assert.equal(meta.abilities.w!.cooldown, SNEAKSWORTH_CONFIG.smokeCooldown);
  assert.equal(meta.abilities.r.cooldown, SNEAKSWORTH_CONFIG.curtainCooldown);
  assert.equal(meta.modelPath, '/models/sneaksworth/sneaksworth.glb');
  console.log('PASS 1: Sneaksworth base stats & roster metadata');
}

// 2. Velvet Lining (speedPct: 0.08) + Smoke & Spurs + 40-lb Brass Boots Jingle Defect
{
  const { r, me } = startSneaksworthRoom('SNK2');
  resetSneaksworthState(me);

  // Velvet Lining speedPct node
  const baseSpeed = me.moveSpeed;
  me.level = 1;
  me.skillNodes = [SKILL_TREES.sneaksworth.paths[0].nodes[0].id];
  r.recalculatePlayerStats(me, false);
  assert.ok(me.moveSpeed > baseSpeed, `Velvet Lining speedPct increases moveSpeed (${baseSpeed} -> ${me.moveSpeed})`);

  // E Smoke & Spurs grants stealth + speed
  me.cooldowns.w = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityW: true }),
    { value: false },
    r.createCombatContext()
  );
  assert.equal(me.stealthTimer, SNEAKSWORTH_CONFIG.smokeStealthSec);
  assert.ok(me.activeBuffs.speed >= SNEAKSWORTH_CONFIG.smokeSpeedSec - 0.05);

  // Sprinting in stealth triggers 40-lb Brass Boots Jingle after jingleSprintThresholdSec
  let jingled = false;
  me.vx = 4.0;
  me.vz = 0;
  tickSneaksworthPassive(me, SNEAKSWORTH_CONFIG.jingleSprintThresholdSec + 0.05, {
    onBootJingle: () => {
      jingled = true;
    },
  });
  assert.equal(jingled, true, 'Sprinting in stealth triggers Brass Boot Jingle');
  assert.equal(me.stealthTimer, 0, 'Boot Jingle breaks stealth');
  assert.equal(me.bootJingleTimer, SNEAKSWORTH_CONFIG.jingleDurationSec);

  // Oiled Hinges (A2k) extends stealth & delays boot jingle threshold by +1.0s
  me.level = 3;
  me.skillNodes = SKILL_TREES.sneaksworth.paths[0].nodes.slice(0, 3).map((n) => n.id);
  me.bootJingleTimer = 0;
  me.cooldowns.w = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityW: true }),
    { value: false },
    r.createCombatContext()
  );
  assert.equal(
    me.stealthTimer,
    SNEAKSWORTH_CONFIG.smokeStealthSec + SNEAKSWORTH_CONFIG.oiledHingesStealthBonus,
    'Oiled Hinges extends Smoke & Spurs stealth'
  );
  let jingledEarly = false;
  tickSneaksworthPassive(me, SNEAKSWORTH_CONFIG.jingleSprintThresholdSec + 0.1, {
    onBootJingle: () => {
      jingledEarly = true;
    },
  });
  assert.equal(jingledEarly, false, 'Oiled Hinges delays Boot Jingle beyond base threshold');
  console.log('PASS 2: Velvet Lining speedPct, Smoke & Spurs, & Brass Boot Jingle defect');
}

// 3. LMB Twin Brass Daggers, Backstab from Stealth, & Backstab Etiquette (A4k)
{
  const { r, me } = startSneaksworthRoom('SNK3');
  r.spawnEnemy('skeleton', me.x, me.z + 2.0, null, undefined, true, { tier: 1 });
  const mob = Array.from(r.enemies.values())[0] as any;
  mob.spawnTimer = 0;

  // Normal LMB
  const hp0 = mob.hp;
  me.stealthTimer = 0;
  me.cooldowns.lmb = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ primaryAttack: true }),
    { value: false },
    r.createCombatContext()
  );
  const normalDmg = hp0 - mob.hp;

  // Backstab from Stealth with Backstab Etiquette (A4k)
  me.level = 6;
  me.skillNodes = SKILL_TREES.sneaksworth.paths[0].nodes.slice(0, 6).map((n) => n.id);
  me.stealthTimer = 3.0;
  mob.hp = mob.maxHp;
  me.cooldowns.lmb = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ primaryAttack: true }),
    { value: false },
    r.createCombatContext()
  );
  const backstabDmg = mob.maxHp - mob.hp;
  const minExpectedBackstab = Math.round(
    SNEAKSWORTH_CONFIG.daggerDamage *
      (1 + SNEAKSWORTH_CONFIG.backstabBonusMult + SNEAKSWORTH_CONFIG.backstabEtiquetteBonus)
  );
  assert.ok(
    backstabDmg >= minExpectedBackstab,
    `Backstab deals heavy bonus damage (${backstabDmg} >= ${minExpectedBackstab}, normal was ${normalDmg})`
  );
  assert.equal(me.stealthTimer, 0, 'Backstab consumes stealth');
  console.log('PASS 3: Twin Brass Daggers & Backstab Etiquette');
}

// 4. Q Shadow Lunge, R Cutthroat Curtain Call, & Encore (sneaksworth_A6k)
{
  const { r, me } = startSneaksworthRoom('SNK4');
  me.level = 10;
  me.skillNodes = [
    ...SKILL_TREES.sneaksworth.paths[0].nodes.map((n) => n.id),
    ...SKILL_TREES.sneaksworth.paths[1].nodes.map((n) => n.id),
  ];

  r.spawnEnemy('skeleton', me.x, me.z + 3.0, null, undefined, true, { tier: 1 });
  const mob = Array.from(r.enemies.values())[0] as any;
  mob.spawnTimer = 0;
  mob.hp = 500;
  mob.maxHp = 500;

  // Q Shadow Lunge + Brass Spur Gouge (B4k)
  me.cooldowns.q = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityQ: true }),
    { value: false },
    r.createCombatContext()
  );
  assert.ok(me.z > -2 * TILE_WORLD_SIZE + 5, 'Shadow Lunge dashes forward');
  assert.ok(mob.chilled && mob.armorShredTimer > 0, 'Shadow Lunge chills & Gouge shreds armor');

  // R Cutthroat Curtain Call + Grand Finale (B6k) execute & stun
  mob.hp = 100; // 20% HP -> below 40% execute threshold
  me.cooldowns.r = 0;
  AbilityInputHandler.evaluateCombatInput(
    me,
    blankInput({ abilityR: true, aimWorldX: me.x, aimWorldZ: me.z - 2.0 }),
    { value: false },
    r.createCombatContext()
  );
  assert.ok(mob.hp <= 0 || mob.stunTimer >= SNEAKSWORTH_CONFIG.grandFinaleStunSec - 0.05);

  // Encore (sneaksworth_A6k): unit helper & real GameRoom hero/elite kill reset Q and grant 2.0s Stealth
  me.cooldowns.q = 5.0;
  me.stealthTimer = 0;
  assert.equal(triggerSneaksworthEncore(me), true);
  assert.equal(me.cooldowns.q, 0, 'Encore resets Shadow Lunge cooldown');
  assert.equal(me.stealthTimer, SNEAKSWORTH_CONFIG.encoreStealthSec, 'Encore grants 2.0s Stealth');

  // Verify real GameRoom hero takedown triggers Encore
  const rival = (
    Array.from(r.players.values()) as Array<{ state: PlayerState }>
  ).find((p) => p.state.team === 'cobalt')!.state;
  me.cooldowns.q = 4.5;
  me.stealthTimer = 0;
  rival.x = me.x;
  rival.z = me.z;
  rival.hp = 1;
  rival.shieldHp = 0;
  rival.respawnTimer = 0;
  setPvpDamageEnabled(true);
  const prevRoomPvp = r.pvpDamageEnabled;
  r.pvpDamageEnabled = true;
  try {
    r.damagePlayer(rival, 999, 'enemy', me);
  } finally {
    r.pvpDamageEnabled = prevRoomPvp;
    setPvpDamageEnabled(false);
  }
  assert.equal(me.cooldowns.q, 0, 'Hero takedown in GameRoom triggers Encore Q reset');
  assert.ok((me.stealthTimer ?? 0) >= SNEAKSWORTH_CONFIG.encoreStealthSec - 0.05, 'Hero takedown grants Encore stealth');
  console.log('PASS 4: Shadow Lunge, Curtain Call, & Encore (sneaksworth_A6k)');
}

console.log('=== SneaksworthCombat: all passed ===');
