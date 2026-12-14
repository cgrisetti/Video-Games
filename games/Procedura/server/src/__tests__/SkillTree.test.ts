import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import { AbilityInputHandler } from '../game/inputHandler.js';
import type { HeroId, PlayerState } from '../../../shared/protocol.js';
import { XP_TO_NEXT_LEVEL } from '../../../shared/balanceConfig.js';
import {
  SKILL_ROWS,
  SKILL_TREES,
  canUnlockSkillNode,
  getHeroSkillNodes,
  pointsInPath,
  unspentSkillPoints,
  type SkillHolder,
} from '../../../shared/skillTrees.js';

/**
 * Patch 0.5.0 Step 2: per-hero skill trees. Data shape, unlock rules (levels, path points,
 * keystones at Lv 3 / 6 / 9), no respec, dead-state spending, bot spending and sample keystones.
 */

function createMockIo(): Server {
  return { to: () => ({ emit: () => undefined }) } as unknown as Server;
}
function createMockSocket(id: string): Socket {
  return { id, join: () => undefined } as unknown as Socket;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function startRoom(code: string, hero: HeroId): { r: any; me: PlayerState; ally: PlayerState } {
  const room = new GameRoom(createMockIo(), code);
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('h1'));
  room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: hero, ready: true });
  room.handleDevFastForward({ targetElapsedSec: 5 });
  const r = room as any;
  clearInterval(r.tickInterval);
  const states: PlayerState[] = Array.from(r.players.values()).map((p: any) => p.state);
  for (const st of states) {
    st.x = 900 + Math.random() * 5;
    st.z = 900;
  }
  const me = states.find((st) => st.id === 'h1')!;
  const ally = states.find((st) => st.team === me.team && st.id !== me.id)!;
  ally.isBot = false; // keep the test in control of every point
  return { r, me, ally };
}

const holder = (heroClass: HeroId, level: number, skillNodes: string[] = []): SkillHolder => ({
  heroClass,
  level,
  skillNodes,
});

// 1. Data: 8 heroes x 2 paths x 9 nodes, 3 keystones per path on rows 2 / 4 / 6
{
  const ids = new Set<string>();
  let keystones = 0;
  for (const hero of [
    'garrik',
    'lyra',
    'vaelen',
    'mirella',
    'bedpania',
    'sneaksworth',
    'barnaby',
    'reginald',
  ] as HeroId[]) {
    const tree = SKILL_TREES[hero];
    assert.equal(tree.paths.length, 2, `${hero} has two paths`);
    for (const p of tree.paths) {
      assert.equal(p.nodes.length, 9, `${hero} ${p.id} has 9 nodes`);
      assert.ok(p.title.length > 0 && p.tagline.length > 0);
      for (const n of p.nodes) {
        assert.ok(!ids.has(n.id), `unique id ${n.id}`);
        ids.add(n.id);
        assert.ok(n.short.length > 0 && n.short.length <= 40, `${n.id} short text is punchy (${n.short.length})`);
        assert.ok(n.detail.length > 0 && n.icon.length > 0);
        if (n.kind === 'keystone') {
          keystones += 1;
          assert.ok([2, 4, 6].includes(n.row), 'keystones sit on rows 2, 4, 6');
          if (!['sneaksworth', 'barnaby', 'reginald'].includes(hero)) {
            assert.ok(n.icon.startsWith('ks_'), 'keystones have their own icon');
          }
        }
      }
    }
  }
  assert.equal(ids.size, 144);
  assert.equal(keystones, 48);
  assert.deepEqual(
    [SKILL_ROWS[2].minLevel, SKILL_ROWS[4].minLevel, SKILL_ROWS[6].minLevel],
    [3, 6, 9],
    'keystones open at Lv 3, 6 and 9'
  );
  console.log('PASS skill tree data');
}

// 2. Unlock rules
{
  const A = SKILL_TREES.garrik.paths[0].nodes;
  const B = SKILL_TREES.garrik.paths[1].nodes;
  assert.equal(unspentSkillPoints(holder('garrik', 1)), 1, 'one point at Lv 1');
  assert.ok(canUnlockSkillNode(holder('garrik', 1), A[0].id).ok, 'row 1 open at Lv 1');
  const k1 = canUnlockSkillNode(holder('garrik', 1, [A[0].id]), A[1].id);
  assert.equal(k1.ok, false);
  assert.equal(k1.ok ? '' : k1.reason, 'no_points', 'no points left at Lv 1 after one pick');
  const k1Level = canUnlockSkillNode(holder('garrik', 2, [A[0].id]), A[2].id);
  assert.equal(k1Level.ok ? '' : k1Level.reason, 'level', 'Keystone I waits for Lv 3');
  const k1Path = canUnlockSkillNode(holder('garrik', 3, [A[0].id, B[0].id]), A[2].id);
  assert.equal(k1Path.ok ? '' : k1Path.reason, 'path_points', 'Keystone I needs 2 points in its own path');
  assert.ok(canUnlockSkillNode(holder('garrik', 3, [A[0].id, A[1].id]), A[2].id).ok, 'Keystone I at Lv 3');
  assert.equal(
    (canUnlockSkillNode(holder('garrik', 5, A.slice(0, 5).map((n) => n.id)), A[5].id) as any).reason,
    'level',
    'Keystone II waits for Lv 6'
  );
  assert.ok(canUnlockSkillNode(holder('garrik', 6, A.slice(0, 5).map((n) => n.id)), A[5].id).ok, 'Keystone II at Lv 6');
  assert.ok(canUnlockSkillNode(holder('garrik', 9, A.slice(0, 8).map((n) => n.id)), A[8].id).ok, 'Keystone III at Lv 9');
  const owned = canUnlockSkillNode(holder('garrik', 3, [A[0].id]), A[0].id);
  assert.equal(owned.ok ? '' : owned.reason, 'owned', 'no double buys');
  const wrong = canUnlockSkillNode(holder('lyra', 3), A[0].id);
  assert.equal(wrong.ok ? '' : wrong.reason, 'wrong_hero');

  // Full specialist: 9 in A by Lv 9, Lv 10 dips into B row 1
  const spec = holder('garrik', 10, A.map((n) => n.id));
  assert.equal(pointsInPath(spec, 'A'), 9);
  assert.ok(canUnlockSkillNode(spec, B[0].id).ok, 'Lv 10 point dips into the other path');
  assert.equal((canUnlockSkillNode(spec, B[2].id) as any).reason, 'path_points', 'one dip point is not a keystone');
  // Hybrid 6 + 4: Keystone II in A plus Keystone I in B
  const hybrid = holder('garrik', 10, [...A.slice(0, 6).map((n) => n.id), B[0].id, B[1].id]);
  assert.ok(canUnlockSkillNode(hybrid, B[2].id).ok, 'hybrid reaches Keystone I in the second path');
  console.log('PASS unlock rules');
}

// 3. Room: spending, no respec, dead-state spending, stat nodes
{
  const { r, me } = startRoom('SKT3', 'garrik');
  const A = SKILL_TREES.garrik.paths[0].nodes;
  assert.equal(me.skillPoints, 1, 'a new hero starts with 1 point');
  const hp0 = me.maxHp;
  let res = r.handleUnlockSkillNode('h1', { nodeId: A[0].id });
  assert.equal(res.ok, true);
  assert.equal(me.maxHp, hp0 + 40, 'Thick Chest Hair: +40 max HP');
  assert.equal(me.skillPoints, 0);
  res = r.handleUnlockSkillNode('h1', { nodeId: A[1].id });
  assert.equal(res.ok, false, 'no point, no node');

  // Level to 3 through XP: points arrive with levels
  const xpToLv3 = XP_TO_NEXT_LEVEL[0] + XP_TO_NEXT_LEVEL[1];
  r.grantXp(me, xpToLv3);
  assert.equal(me.level, 3);
  assert.equal(me.skillPoints, 2);

  // Dead heroes can still spend
  me.hp = 1;
  r.damagePlayer(me, 999, 'enemy', undefined, { kind: 'mob', name: 'Goblin Raider', tier: 1 });
  assert.ok(me.respawnTimer > 0, 'hero is dead');
  assert.equal(r.handleUnlockSkillNode('h1', { nodeId: A[1].id }).ok, true, 'spend while dead');
  assert.equal(r.handleUnlockSkillNode('h1', { nodeId: A[2].id }).ok, true, 'Keystone I while dead at Lv 3');
  assert.deepEqual(me.skillNodes, [A[0].id, A[1].id, A[2].id]);
  assert.equal(typeof (r as any).handleRespec, 'undefined', 'no respec');
  console.log('PASS room spending (incl. while dead)');
}

// 4. Bots pick a path and spend along it, keystone at Lv 3
{
  const { r, ally } = startRoom('SKT4', 'vaelen');
  ally.isBot = true;
  r.grantXp(ally, XP_TO_NEXT_LEVEL[0] + XP_TO_NEXT_LEVEL[1]); // Lv 3 = 3 points
  r.botSpendSkillPoints(ally);
  assert.ok(ally.skillPath === 'A' || ally.skillPath === 'B');
  assert.equal(ally.skillNodes.length, 3, 'bot spent all 3 points');
  assert.equal(pointsInPath(ally, ally.skillPath!), 3, 'all on its chosen path');
  const nodes = getHeroSkillNodes(ally.heroClass);
  assert.ok(
    ally.skillNodes.some((id) => nodes.find((n) => n.id === id)?.kind === 'keystone'),
    'bot took Keystone I at Lv 3'
  );
  console.log('PASS bot spending');
}

// 5. Sample keystones
{
  // Nothing to Hide: max-stack Barney flips to +25% armor
  const { r, me } = startRoom('SKT5', 'garrik');
  me.level = 10;
  me.skillNodes = SKILL_TREES.garrik.paths[0].nodes.slice(0, 6).map((n) => n.id);
  me.x = 0; me.z = 300;
  me.armorStacks = 5;
  me.activeBuffs.shield = 0;
  me.hp = me.maxHp;
  r.damagePlayer(me, 100, 'enemy', undefined, { kind: 'hazard', name: 'test' });
  assert.equal(me.maxHp - me.hp, 30, 'Nothing to Hide at 5 stacks: 70% cap on damage cut');

  // Berserk Slam: can't die in the first 3 s
  me.skillNodes = [];
  me.skillTimers = { undying: 3 };
  me.hp = 5;
  r.damagePlayer(me, 500, 'enemy', undefined, { kind: 'hazard', name: 'test' });
  assert.equal(me.hp, 1, 'undying keeps Barney at 1 HP');
  assert.equal(me.respawnTimer, 0);
  console.log('PASS Barney keystones');
}
{
  // Phoenix Poncho
  const { r, me } = startRoom('SKT6', 'vaelen');
  me.level = 10;
  me.skillNodes = SKILL_TREES.vaelen.paths[1].nodes.map((n) => n.id);
  me.x = 0; me.z = 300;
  me.hp = 5;
  r.damagePlayer(me, 500, 'enemy', undefined, { kind: 'hazard', name: 'test' });
  assert.equal(me.respawnTimer, 0, 'Phoenix Poncho cheats death');
  assert.equal(me.hp, Math.round(me.maxHp * 0.3));
  me.hp = 5;
  r.damagePlayer(me, 500, 'enemy', undefined, { kind: 'hazard', name: 'test' });
  assert.ok(me.respawnTimer > 0, 'only once every 90 s');
  console.log('PASS Phoenix Poncho');
}
{
  // Fungal Bloom: a missed snare arms a trap that springs on the first enemy
  const { r, me } = startRoom('SKT7', 'lyra');
  r.enemies.clear();
  r.telegraphs.clear();
  me.level = 6;
  me.skillNodes = SKILL_TREES.lyra.paths[0].nodes.slice(0, 6).map((n) => n.id);
  me.x = 0; me.z = 300;
  r.onBriarSnare(me, 5, 300, 4, 0);
  const trap = Array.from(r.telegraphs.values()).find((t: any) => t.armedTrap) as any;
  assert.ok(trap, 'missed snare arms a trap');
  r.spawnEnemy('goblin', 5.5, 300, null, undefined, true, { tier: 1 });
  const mob = Array.from(r.enemies.values())[0] as any;
  trap.tickTimer = 0;
  r.updateGroundTelegraphs(0.01);
  assert.ok(mob.stunTimer > 2, 'trap roots the first enemy in');
  assert.ok(!Array.from(r.telegraphs.values()).some((t: any) => t.armedTrap && t.id === trap.id && t.ttl > 0), 'trap is spent');
  console.log('PASS Fungal Bloom');
}
{
  // Ice Prison: Glacial Pillar on an enemy freezes it (and so breaks Shield Slams)
  const { r, me } = startRoom('SKT8', 'mirella');
  r.enemies.clear();
  me.level = 3;
  me.skillNodes = SKILL_TREES.mirella.paths[0].nodes.slice(0, 3).map((n) => n.id);
  me.x = 0; me.z = 300; me.aimAngle = 0;
  me.cooldowns.w = 0;
  r.spawnEnemy('skeleton', 0, 306, null, undefined, true, { tier: 2 });
  const mob = Array.from(r.enemies.values())[0] as any;
  AbilityInputHandler.evaluateCombatInput(
    me,
    { moveX: 0, moveZ: 0, aimAngle: 0, aimWorldX: 0, aimWorldZ: 306, primaryAttack: false, abilityQ: false, abilityW: true, abilityE: false, abilityR: false, interact: false },
    { value: false },
    r.createCombatContext()
  );
  assert.ok(mob.stunTimer >= 2.5 && mob.chilled, 'Ice Prison freezes the enemy');
  assert.equal(r.isEnemyFrozen(mob), true);
  console.log('PASS Ice Prison');
}

{
  // Shatter: an Ice Shard on a frozen enemy ends the freeze for big damage
  const run = (withShatter: boolean): { dmg: number; stun: number } => {
    const { r, me } = startRoom(withShatter ? 'SKT9' : 'SKT10', 'mirella');
    r.enemies.clear();
    r.projectiles.clear();
    me.level = 3;
    me.skillNodes = withShatter ? SKILL_TREES.mirella.paths[1].nodes.slice(0, 3).map((n) => n.id) : [];
    me.x = 0; me.z = 300;
    r.spawnEnemy('skeleton', 0, 303, null, undefined, true, { tier: 3 });
    const mob = Array.from(r.enemies.values())[0] as any;
    mob.spawnTimer = 0;
    mob.stunTimer = 2;
    mob.chillTimer = 3;
    mob.chilled = true;
    r.createCombatContext().spawnProjectile({
      ownerId: me.id, kind: 'ice_shard', x: 0, z: 302.6, vx: 0, vz: 20, aimAngle: 0,
      radius: 0.38, ttl: 1, color: '#38bdf8', damage: 40, aoeRadius: 1.8, pierceLeft: 1, appliesChill: true,
    });
    const before = mob.hp;
    r.updateProjectiles(0.02);
    return { dmg: before - mob.hp, stun: mob.stunTimer };
  };
  const plain = run(false);
  const shattered = run(true);
  assert.ok(shattered.dmg >= plain.dmg * 2.4, `Shatter hits much harder (${shattered.dmg} vs ${plain.dmg})`);
  assert.equal(shattered.stun, 0, 'Shatter ends the freeze');
  console.log('PASS Shatter');
}

console.log('=== SkillTree: all passed ===');
