import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import { HERO_ROSTER, TILE_WORLD_SIZE, type PlayerState } from '../../../shared/protocol.js';
import { getDeckCards } from '../../../shared/themedDecks.js';
import { TileGenerator } from '../TileGenerator.js';
import { AbilityInputHandler } from '../game/inputHandler.js';
import {
  VAELEN_CONFIG,
  applyVaelenSelfBurn,
  computeCoolingSalveHealTotal,
  pointToFlameWallDistance,
} from '../game/heroes/vaelen.js';
import { PlayerPhysics } from '../game/playerPhysics.js';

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

function runVaelenCombatTests(): void {
  console.log('=== Running Abuelo ("The Accidental Ash-Maker") Server Combat Unit Tests ===');

  // 1. Metadata & Pratchett Copy Check (AC6)
  {
    const meta = HERO_ROSTER.vaelen;
    assert.equal(meta.portraitPath, '/portraits/vaelen.webp');
    assert.equal(meta.modelPath, '/models/vaelen/vaelen.glb');
    assert.equal(meta.passiveName, 'Accidental Pyromaniac');
    assert.ok(meta.abilities.w, 'Abuelo exposes 5th active slot (W Flame Wall)');
    assert.equal(meta.abilities.e!.name, 'Cooling Salve');
    assert.equal(meta.abilities.lmb.cooldown, 0.69);
    assert.equal(meta.abilities.lmb.damage, 38);
    console.log('PASS T1: Abuelo metadata, 5-slot kit, portraitPath & modelPath verified.');
  }

  // 2. Safe Firebolt (LMB): 38 dmg, 0.69s CD, applies Burn, ZERO Self-Burn (AC2)
  {
    const room = new GameRoom(createMockIo(), 'VLN1');
    room.addPlayer(createMockSocket('v1'));
    room.handleLobbyUpdate('v1', { team: 'crimson', heroClass: 'vaelen', ready: true });
    const r = room as any;
    r.phase = 'playing';

    const vaelen = r.players.get('v1').state as PlayerState;
    vaelen.x = 0;
    vaelen.z = 0;
    vaelen.cooldowns.lmb = 0;
    vaelen.selfBurnStacks = 0;

    const projBefore = r.projectiles.size;
    AbilityInputHandler.evaluateCombatInput(
      vaelen,
      {
        moveX: 0,
        moveZ: 0,
        aimAngle: 0,
        aimWorldX: 0,
        aimWorldZ: 8,
        primaryAttack: true,
        abilityQ: false,
        abilityW: false,
        abilityE: false,
        abilityR: false,
        interact: false,
      },
      { value: false },
      r.createCombatContext()
    );

    assert.equal(vaelen.animState, 'cast_firebolt', 'AC2: LMB triggers cast_firebolt anim');
    assert.equal(vaelen.cooldowns.lmb, VAELEN_CONFIG.fireboltCooldown, 'LMB 0.69s CD');
    assert.equal(vaelen.selfBurnStacks, 0, 'AC2: Firebolt applies ZERO Self-Burn');
    assert.ok(r.projectiles.size > projBefore, 'Firebolt spawns fireball projectile');
    const spawned = Array.from(r.projectiles.values()).pop() as any;
    assert.equal(spawned.kind, 'fireball');
    assert.equal(spawned.damage, 38);
    assert.equal(spawned.appliesBurn, true);

    clearInterval(r.tickInterval);
    console.log('PASS T2: Safe Firebolt (38 dmg, 0.69s CD, Burn, 0 Self-Burn) verified.');
  }

  // 3. Cinder Nova (Q): 4.5m ring, +50% spawner/banner bonus, +1 Self-Burn, Friendly Fire OFF (AC3)
  {
    const room = new GameRoom(createMockIo(), 'VLN2');
    room.addPlayer(createMockSocket('v1'));
    room.handleLobbyUpdate('v1', { team: 'crimson', heroClass: 'vaelen', ready: true });
    const r = room as any;
    r.phase = 'playing';

    const vaelen = r.players.get('v1').state as PlayerState;
    const ally = (Array.from(r.players.values()) as Array<{ state: PlayerState }>).find(
      (p) => p.state.team === 'crimson' && p.state.id !== 'v1'
    )!.state;

    vaelen.x = 0;
    vaelen.z = 0;
    ally.x = 1.5;
    ally.z = 0;
    const allyHpBefore = ally.hp;

    // Place a spawner and enemy within 4.5m ring
    r.spawners.set('sp_test', {
      id: 'sp_test',
      tileId: 'tile_test',
      kind: 'goblin_camp',
      name: 'Test Spawner',
      x: 3.0,
      z: 0,
      hp: 500,
      maxHp: 500,
      spawnTimer: 10,
    });
    r.spawnEnemy('orc', 0, 3.2);
    const mob = Array.from(r.enemies.values()).pop() as any;
    mob.hp = 400;
    mob.maxHp = 400;

    AbilityInputHandler.evaluateCombatInput(
      vaelen,
      {
        moveX: 0,
        moveZ: 0,
        aimAngle: 0,
        aimWorldX: 0,
        aimWorldZ: 5,
        primaryAttack: false,
        abilityQ: true,
        abilityW: false,
        abilityE: false,
        abilityR: false,
        interact: false,
      },
      { value: false },
      r.createCombatContext()
    );

    assert.equal(vaelen.animState, 'cast_nova', 'Q triggers cast_nova anim');
    assert.equal(vaelen.cooldowns.q, VAELEN_CONFIG.novaCooldown, 'Q 6.0s CD');
    assert.equal(vaelen.selfBurnStacks, 1, 'Q applies +1 Self-Burn stack');
    assert.equal(ally.hp, allyHpBefore, 'AC3: Friendly teammate takes ZERO damage from Cinder Nova');
    assert.equal(
      r.spawners.get('sp_test').hp,
      500 - Math.round(110 * 1.5),
      'AC3: Cinder Nova deals +50% bonus damage (165) to Mob Spawners'
    );
    assert.ok(mob.burning && mob.hp <= 400 - 110, 'Cinder Nova damages and ignites nearby enemy');

    clearInterval(r.tickInterval);
    console.log('PASS T3: Cinder Nova (4.5m ring, +50% spawner bonus, +1 Self-Burn, 0 friendly fire) verified.');
  }

  // 4. Flame Wall (W): Perpendicular 6m wall, 40 DPS + slow, Self Walk-Through Refresh (AC3)
  {
    assert.ok(
      pointToFlameWallDistance(2.5, 0, 0, 0, 0, 6.0) < 0.01,
      'Point 2.5m along perpendicular X axis lies on north-aimed 6m wall'
    );
    assert.ok(
      pointToFlameWallDistance(0, 3.0, 0, 0, 0, 6.0) > 2.5,
      'Point 3.0m in front of wall is outside wall thickness'
    );

    const room = new GameRoom(createMockIo(), 'VLN3');
    room.addPlayer(createMockSocket('v1'));
    room.handleLobbyUpdate('v1', { team: 'crimson', heroClass: 'vaelen', ready: true });
    const r = room as any;
    r.phase = 'playing';
    r.enemies.clear();

    const vaelen = r.players.get('v1').state as PlayerState;
    const ally = (Array.from(r.players.values()) as Array<{ state: PlayerState }>).find(
      (p) => p.state.team === 'crimson' && p.state.id !== 'v1'
    )!.state;

    vaelen.x = 0;
    vaelen.z = 0;
    vaelen.aimAngle = 0; // +Z aim -> wall runs along X from -3..+3 at z=4
    AbilityInputHandler.evaluateCombatInput(
      vaelen,
      {
        moveX: 0,
        moveZ: 0,
        aimAngle: 0,
        aimWorldX: 0,
        aimWorldZ: 4,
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

    assert.equal(vaelen.animState, 'cast_wall');
    assert.equal(vaelen.cooldowns.w, VAELEN_CONFIG.wallCooldown);
    assert.equal(vaelen.selfBurnStacks, 1, 'W applies +1 Self-Burn stack on cast');

    // Place an enemy and friendly ally directly on the perpendicular wall at (2.2, 4.0)
    r.spawnEnemy('orc', 2.2, 4.0);
    const mob = Array.from(r.enemies.values()).pop() as any;
    const mobHpStart = mob.hp;
    ally.x = -2.0;
    ally.z = 4.0;
    const allyHpStart = ally.hp;

    // Drain Abuelo's Self-Burn timer down to 0.5s, then walk Abuelo through his own Flame Wall
    vaelen.selfBurnTimer = 0.5;
    vaelen.x = 1.0;
    vaelen.z = 4.0;
    r.updateGroundTelegraphs(0.3);

    assert.ok(mob.hp < mobHpStart && mob.burning && mob.slowed, 'Flame Wall burns & slows enemy crossing it');
    assert.equal(ally.hp, allyHpStart, 'Flame Wall never burns friendly teammate');
    assert.equal(
      vaelen.selfBurnTimer,
      VAELEN_CONFIG.selfBurnDuration,
      'Walking through own Flame Wall refreshes Abuelo Self-Burn timer to 4.0s'
    );

    clearInterval(r.tickInterval);
    console.log('PASS T4: Flame Wall (6m perpendicular wall, 40 DPS + slow, self refresh, 0 friendly fire) verified.');
  }

  // 5. Self-Burn Stacking (1..3x, 8 HP/s) & Cooling Salve Cleanse + Reheal Math (AC3 & AC4)
  {
    const room = new GameRoom(createMockIo(), 'VLN4');
    room.addPlayer(createMockSocket('v1'));
    room.handleLobbyUpdate('v1', { team: 'crimson', heroClass: 'vaelen', ready: true });
    const r = room as any;
    r.phase = 'playing';
    r.enemies.clear();

    const vaelen = r.players.get('v1').state as PlayerState;
    // Move Abuelo away from Team Fountain Sanctuary healing aura so Self-Burn DoT is isolated cleanly
    const deckCards = getDeckCards('emerald_weald');
    r.mountBuiltTileBundle(TileGenerator.buildTileFromCard(deckCards[0], 0, -1, 0, 'v1'), false);
    vaelen.x = 0;
    vaelen.z = -TILE_WORLD_SIZE;
    vaelen.hp = 130;
    vaelen.maxHp = 130;

    // Stack up to 3x (cap at 3 even if adding 4)
    applyVaelenSelfBurn(vaelen, 2);
    applyVaelenSelfBurn(vaelen, 2);
    assert.equal(vaelen.selfBurnStacks, 3, 'Self-Burn caps at 3 stacks');

    // Tick 1.5s at 3 stacks * 8 HP/s = 24 HP/s -> 36 damage
    const pInternal = r.players.get('v1');
    for (let i = 0; i < 15; i++) {
      r.updatePlayerLifecycle(pInternal, 0.1);
    }
    assert.equal(vaelen.hp, 130 - 36, 'Self-Burn deals exact 8 HP/s * 3 stacks over 1.5s (36 dmg)');

    // Drop HP low so full 45 + 20*3 = 105 heal is measurable
    vaelen.maxHp = 250;
    vaelen.hp = 80;
    assert.equal(computeCoolingSalveHealTotal(vaelen, 3), 105, '45 base + 20*3 = 105 HP');

    AbilityInputHandler.evaluateCombatInput(
      vaelen,
      {
        moveX: 0,
        moveZ: 0,
        aimAngle: 0,
        aimWorldX: 0,
        aimWorldZ: 0,
        primaryAttack: false,
        abilityQ: false,
        abilityW: false,
        abilityE: true,
        abilityR: false,
        interact: false,
      },
      { value: false },
      r.createCombatContext()
    );

    assert.equal(vaelen.animState, 'reheal_salve', 'AC4: E triggers reheal_salve anim');
    assert.equal(vaelen.selfBurnStacks, 0, 'AC4: Cooling Salve cleanses all Self-Burn stacks immediately');
    assert.equal(vaelen.selfBurnTimer, 0);
    assert.equal(vaelen.cooldowns.e, VAELEN_CONFIG.salveCooldown, 'Cooling Salve 8.0s CD');
    assert.ok((vaelen.rehealTimer ?? 0) > 1.4, 'Cooling Salve starts 1.5s HoT + speed burst');

    // Verify +15% move speed burst while rehealing
    const preX = vaelen.x;
    PlayerPhysics.integrateMovement(
      vaelen,
      {
        moveX: 1,
        moveZ: 0,
        aimAngle: 0,
        aimWorldX: 0,
        aimWorldZ: 0,
        primaryAttack: false,
        abilityQ: false,
        abilityE: false,
        abilityR: false,
        interact: false,
      },
      [],
      () => true,
      0.1
    );
    assert.ok(
      Math.abs(vaelen.x - preX - vaelen.moveSpeed * 1.15 * 0.1) < 0.01,
      'AC4: Cooling Salve grants +15% move speed burst while active'
    );

    // Tick 1.6s to complete full 105 HP heal over 1.5s
    for (let i = 0; i < 16; i++) {
      r.updatePlayerLifecycle(pInternal, 0.1);
    }
    assert.ok(
      vaelen.hp >= 80 + 104 && vaelen.hp <= 80 + 106,
      `AC4: Cooling Salve restores 105 HP over 1.5s (got +${vaelen.hp - 80})`
    );

    clearInterval(r.tickInterval);
    console.log('PASS T5: Self-Burn stacking (3x = 24 HP/s) & Cooling Salve cleanse + 105 HP HoT + 15% haste verified.');
  }

  // 6. Passive (+15% Ignited Amp & 45 AoE Death Detonation) + Lv.5 Meteor Call + Respawn Reset (AC3 & AC5)
  {
    const room = new GameRoom(createMockIo(), 'VLN5');
    room.addPlayer(createMockSocket('v1'));
    room.handleLobbyUpdate('v1', { team: 'crimson', heroClass: 'vaelen', ready: true });
    const r = room as any;
    r.phase = 'playing';
    r.enemies.clear();

    const vaelen = r.players.get('v1').state as PlayerState;

    // Two mobs within 3.0m; ignite mob1 and check +15% damage amp & 45 AoE death detonation
    r.spawnEnemy('goblin', 0, 0);
    r.spawnEnemy('orc', 2.4, 0);
    const [mob1, mob2] = Array.from(r.enemies.values()) as any[];
    mob1.burning = true;
    mob1.burnTimer = 4.0;
    mob1.hp = 100;
    const mob2StartHp = mob2.hp;

    r.damageEnemy(mob1, 50, vaelen, false);
    assert.equal(mob1.hp, 100 - Math.round(50 * 1.15), 'Passive: Ignited enemy takes +15% bonus damage');

    // Kill burning mob1 -> explodes for 45 AoE damage onto mob2 (within 3.0m)
    r.damageEnemy(mob1, 100, vaelen, false);
    assert.equal(mob2.hp, mob2StartHp - 45, 'AC3: Burning enemy detonates on death for 45 AoE damage');

    // Lv.5 Meteor Call check (blocked at Lv.1, casts at Lv.5 with +2 Self-Burn & 280 dmg + 1.2s stun)
    vaelen.level = 1;
    vaelen.cooldowns.r = 0;
    AbilityInputHandler.evaluateCombatInput(
      vaelen,
      {
        moveX: 0,
        moveZ: 0,
        aimAngle: 0,
        aimWorldX: 0,
        aimWorldZ: 5,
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
    assert.equal(vaelen.cooldowns.r, 0, 'Meteor Call locked below Level 5');

    vaelen.x = 0;
    vaelen.z = 0;
    vaelen.level = 5;
    vaelen.selfBurnStacks = 0;
    r.spawnEnemy('orc', 0, 5);
    const bossTarget = Array.from(r.enemies.values()).pop() as any;
    bossTarget.hp = 600;
    AbilityInputHandler.evaluateCombatInput(
      vaelen,
      {
        moveX: 0,
        moveZ: 0,
        aimAngle: 0,
        aimWorldX: 0,
        aimWorldZ: 5,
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
    assert.equal(vaelen.animState, 'cast_meteor');
    assert.equal(vaelen.cooldowns.r, VAELEN_CONFIG.meteorCooldown);
    assert.equal(vaelen.selfBurnStacks, 2, 'Meteor Call applies +2 Self-Burn stacks');

    // Advance telegraph 1.25s -> Meteor impacts for >= 280 dmg + 1.2s stun
    r.updateGroundTelegraphs(1.25);
    assert.ok(bossTarget.hp <= 600 - 280, 'Meteor Call deals >= 280 AoE damage on impact');
    assert.equal(bossTarget.state, 'stunned');
    assert.ok(bossTarget.stunTimer >= 1.2, 'Meteor Call stuns for 1.2s');

    // Death -> Respawn cleanly resets Self-Burn & animState -> idle (AC5)
    vaelen.respawnTimer = 0.05;
    r.updatePlayerLifecycle(r.players.get('v1'), 0.1);
    assert.equal(vaelen.selfBurnStacks, 0, 'AC5: Respawn clears Self-Burn stacks');
    assert.equal(vaelen.rehealTimer, 0, 'AC5: Respawn clears Reheal timer');
    assert.equal(vaelen.animState, 'idle', 'AC5: Respawn resets animState to idle');

    clearInterval(r.tickInterval);
    console.log('PASS T6: Passive +15% amp, 45 AoE explosion, Lv.5 Meteor Call, and Respawn reset verified.');
  }

  console.log('ALL ABUELO SERVER COMBAT UNIT TESTS PASSED!');
}

runVaelenCombatTests();
