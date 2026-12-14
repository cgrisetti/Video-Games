import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { GameRoom } from '../GameRoom.js';
import {
  HERO_ROSTER,
  TILE_WORLD_SIZE,
  type DeckThemeId,
  type HeroId,
  type PlayerInputState,
  type PlayerState,
  type TileCardDefinition,
  type TileFeatureState,
} from '../../../shared/protocol.js';
import { getDeckCards } from '../../../shared/themedDecks.js';
import {
  TILE_FEATURE_CONFIG as C,
  isNonObstacleFeatureKind,
  planTileFeatures,
} from '../../../shared/tileFeatures.js';
import { TileGenerator } from '../TileGenerator.js';
import { AbilityInputHandler } from '../game/inputHandler.js';
import { PlayerPhysics } from '../game/playerPhysics.js';
import { decideBotAction } from '../game/botStrategy.js';
import { isConcealedFrom, setPvpDamageEnabled } from '../game/teamRules.js';
import {
  BOT_STEER_CONFIG,
  HeroBotController,
  createBotHumanizationState,
  steerAroundObstacles,
} from '../ai/HeroBotController.js';

const DECK_IDS: DeckThemeId[] = ['emerald_weald', 'ironpeak_delve', 'sunken_empire'];
const ALL_CARDS: TileCardDefinition[] = DECK_IDS.flatMap((id) => getDeckCards(id));
const TEST_GRID_X = -1;
const TEST_GRID_Z = -1;

function createMockIo(): Server {
  return { to: () => ({ emit: () => undefined }) } as unknown as Server;
}

function createMockSocket(id: string): Socket {
  return { id, join: () => undefined } as unknown as Socket;
}

function idleInput(): PlayerInputState {
  return {
    moveX: 0,
    moveZ: 0,
    aimAngle: 0,
    aimWorldX: 0,
    aimWorldZ: 0,
    primaryAttack: false,
    abilityQ: false,
    abilityW: false,
    abilityE: false,
    abilityR: false,
    interact: false,
  };
}

function cardWithFeature(kind: TileFeatureState['kind']): TileCardDefinition {
  const card = ALL_CARDS.find((c) => planTileFeatures(c).features.some((f) => f.kind === kind));
  assert.ok(card, `some card must plan a ${kind}`);
  return card;
}

interface Arena {
  room: GameRoom;
  r: any;
  h1: PlayerState; // crimson
  h2: PlayerState; // cobalt
  features: TileFeatureState[];
  tile: any;
  internal: (feat: TileFeatureState) => any;
  step: (seconds: number, dt?: number) => void;
  close: () => void;
}

/** A live room with one test tile mounted, two human heroes on opposing teams, and nothing else moving. */
function createArena(card: TileCardDefinition, h1Hero: HeroId = 'garrik', h2Hero: HeroId = 'garrik'): Arena {
  const room = new GameRoom(createMockIo(), 'FEAT');
  const r = room as any;
  clearInterval(r.tickInterval);
  room.addPlayer(createMockSocket('h1'));
  room.addPlayer(createMockSocket('h2'));
  room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: h1Hero, ready: true });
  room.handleLobbyUpdate('h2', { team: 'cobalt', heroClass: h2Hero, ready: true });
  r.phase = 'playing';
  // Keep the world quiet: no patrols, chests, fog, monsters or wandering bots
  r.nextPatrolSec = 99999;
  r.nextWaystoneSeconds = 99999;
  r.fogSpreadTimer = 99999;
  r.enemies.clear();
  r.spawners.clear();
  for (const ip of r.players.values()) {
    if (ip.state.isBot) ip.state.extracted = true;
  }

  const bundle = TileGenerator.buildTileFromCard(card, TEST_GRID_X, TEST_GRID_Z, 0, 'h1');
  r.mountBuiltTileBundle(bundle, false);
  r.spawners.clear();

  const h1 = r.players.get('h1').state as PlayerState;
  const h2 = r.players.get('h2').state as PlayerState;
  assert.equal(h1.team, 'crimson');
  assert.equal(h2.team, 'cobalt');

  return {
    room,
    r,
    h1,
    h2,
    features: bundle.features,
    tile: bundle.tile,
    internal: (feat) => r.hittableFeatures.find((f: any) => f.state.id === feat.id),
    step: (seconds, dt = 0.05) => {
      const n = Math.round(seconds / dt);
      for (let i = 0; i < n; i++) r.update(dt);
    },
    close: () => room.destroy(),
  };
}

function countObstacles(tile: any, kind: string): number {
  return tile.obstacles.filter((o: any) => o.kind === kind).length;
}

// =============================================================================
// 1. The plan: every card in every deck
// =============================================================================
/**
 * Shortfalls of the shared planner itself (shared/tileFeatures.ts): collected so the rest of the
 * file still runs, then reported as a failure at the very end.
 */
const planShortfalls: string[] = [];
let chokePairsSeen = 0;
let cavernCards = 0;

function runPlanTests(): void {
  assert.ok(ALL_CARDS.length > 0);
  const biomesSeen = new Set<string>();

  for (const card of ALL_CARDS) {
    biomesSeen.add(card.biome);
    const plan = planTileFeatures(card);
    const again = planTileFeatures(card);
    assert.deepEqual(plan, again, `${card.id}: plan must be deterministic`);
    const kinds = plan.features.map((f) => f.kind);

    // Every brazier a card already has is tippable, whatever the biome
    card.obstacles.forEach((o, idx) => {
      if (o.kind !== 'brazier') return;
      const linked = plan.features.filter((f) => f.kind === 'tippable_brazier' && f.obstacleIndex === idx);
      assert.equal(linked.length, 1, `${card.id}: card brazier ${idx} must be tippable`);
      assert.equal(linked[0].radius, C.brazierPuddleRadius);
    });
    const cardBrazierCount = card.obstacles.filter((o) => o.kind === 'brazier').length;
    const addedBraziers = plan.extraObstacles.filter((o) => o.kind === 'brazier').length;
    assert.equal(
      kinds.filter((k) => k === 'tippable_brazier').length,
      cardBrazierCount + addedBraziers,
      `${card.id}: one tippable feature per brazier`
    );
    assert.ok(
      addedBraziers === 0 || (card.biome === 'mossy_cavern' && cardBrazierCount === 0),
      `${card.id}: a brazier is only added to a cavern card that has none`
    );
    const allObstacles = [...card.obstacles, ...plan.extraObstacles];

    if (card.biome === 'whispering_forest') {
      if (kinds.filter((k) => k === 'glowcap_brush').length < 1) {
        planShortfalls.push(`${card.id}: forest card gets no glowcap_brush`);
      }
    } else if (card.biome === 'mossy_cavern') {
      assert.ok(kinds.filter((k) => k === 'tippable_brazier').length >= 1, `${card.id}: cavern needs a brazier`);
      cavernCards += 1;
      // Stalagmite choke: the two added spires leave a walking gap of chokeGap
      const spires = plan.extraObstacles.filter((o) => o.kind === 'stalagmite');
      assert.ok(spires.length === 0 || spires.length === 2, `${card.id}: choke spires come in pairs`);
      if (spires.length === 2) {
        chokePairsSeen += 1;
        const gap =
          Math.hypot(spires[0].x - spires[1].x, spires[0].z - spires[1].z) -
          spires[0].radius -
          spires[1].radius;
        assert.ok(Math.abs(gap - C.chokeGap) <= 0.05, `${card.id}: choke gap ${gap} must be ${C.chokeGap}`);
      }
    } else if (card.biome === 'ruined_market') {
      const stalls = card.obstacles.filter((o) => o.kind === 'market_stall').length;
      assert.equal(
        kinds.filter((k) => k === 'breakable_stall').length,
        stalls,
        `${card.id}: one breakable stall per market_stall obstacle`
      );
      const vats = plan.features.filter((f) => f.kind === 'alchemy_vat');
      assert.ok(vats.length <= 1);
      assert.equal(
        vats.length,
        plan.extraObstacles.filter((o) => o.kind === 'alchemy_vat').length,
        `${card.id}: a vat feature exists exactly when a vat spot was found`
      );
    } else if (card.biome === 'sunken_courtyard') {
      const statueCount = kinds.filter((k) => k === 'toppling_statue').length;
      if (card.authoredFeatures && card.authoredFeatures.length > 0) {
        assert.ok(statueCount >= 1, `${card.id}: authored courtyard needs at least 1 toppling_statue`);
      } else {
        assert.equal(statueCount, 1, `${card.id}: courtyard needs a statue`);
      }
    }

    // obstacleIndex points at the right kind of obstacle (non-obstacle authored/zone features keep null)
    for (const f of plan.features) {
      if (isNonObstacleFeatureKind(f.kind)) {
        assert.equal(f.obstacleIndex, null, `${card.id}: ${f.kind} should not bind to card.obstacles`);
        continue;
      }
      assert.ok(f.obstacleIndex !== null && f.obstacleIndex < allObstacles.length, `${card.id}: bad obstacleIndex`);
      const obs = allObstacles[f.obstacleIndex!];
      assert.ok(Math.hypot(obs.x - f.x, obs.z - f.z) < 0.01, `${card.id}: ${f.kind} sits on its obstacle`);
    }

    // Nothing new overlaps a card obstacle, a spawner slot or the chest; extras stay inside the playable interior
    const newThings: Array<{ x: number; z: number; r: number; label: string; ownIndex: number | null }> = [];
    plan.extraObstacles.forEach((o, i) =>
      newThings.push({ x: o.x, z: o.z, r: o.radius, label: `extra ${o.kind}`, ownIndex: card.obstacles.length + i })
    );
    for (const f of plan.features) {
      // Features drawn from one of the card's own obstacles (stalls, a card statue) sit on it by design
      if (f.obstacleIndex !== null) continue;
      newThings.push({ x: f.x, z: f.z, r: 0, label: f.kind, ownIndex: null });
    }
    for (const t of newThings) {
      for (const o of card.obstacles) {
        assert.ok(
          Math.hypot(t.x - o.x, t.z - o.z) >= t.r + o.radius,
          `${card.id}: ${t.label} overlaps card obstacle ${o.kind}`
        );
      }
      for (const [sx, sz] of card.spawnerSlots) {
        assert.ok(Math.hypot(t.x - sx, t.z - sz) > t.r, `${card.id}: ${t.label} overlaps a spawner slot`);
      }
      assert.ok(
        Math.hypot(t.x - card.chestOffset[0], t.z - card.chestOffset[1]) > t.r,
        `${card.id}: ${t.label} overlaps the chest`
      );
    }
    for (const o of plan.extraObstacles) {
      // Playable interior half-extent is 24 - 1.75 (see GameRoom.isPointWalkable)
      const interior = TILE_WORLD_SIZE / 2 - 1.75;
      assert.ok(
        Math.abs(o.x) + o.radius <= interior && Math.abs(o.z) + o.radius <= interior,
        `${card.id}: extra ${o.kind} must be inside the playable interior`
      );
    }

    // Built tile: obstacle ids continue the card's numbering and features point at them, at every rotation
    for (let rot = 0; rot < 4; rot++) {
      const bundle = TileGenerator.buildTileFromCard(card, 3, -2, rot, 'test');
      // The solid centrepiece is appended last (when the layout has room) and never sits dead centre
      const numbered = bundle.tile.obstacles.filter((o) => o.kind !== 'centrepiece');
      const centrepieces = bundle.tile.obstacles.filter((o) => o.kind === 'centrepiece');
      assert.equal(numbered.length, allObstacles.length);
      assert.ok(centrepieces.length <= 1, `${card.id}: at most one centrepiece`);
      for (const piece of centrepieces) {
        assert.ok(Math.hypot(piece.x, piece.z) > piece.radius + 0.75, `${card.id}: tile centre stays walkable`);
        for (const o of numbered) {
          assert.ok(
            Math.hypot(piece.x - o.x, piece.z - o.z) >= piece.radius + o.radius + 1.49,
            `${card.id}: centrepiece keeps a walking gap from ${o.kind}`
          );
        }
      }
      assert.equal(bundle.features.length, plan.features.length);
      bundle.features.forEach((feat, i) => {
        assert.equal(feat.id, `tile_3_-2_feat_${i}`);
        assert.equal(feat.phase, 'ready');
        assert.equal(feat.timer, 0);
        assert.equal(feat.fxX, feat.x);
        assert.equal(feat.fxZ, feat.z);
        if (plan.features[i].facing === undefined) {
          assert.equal(feat.angle, 0);
        }
        const expectedHp =
          feat.kind === 'breakable_stall'
            ? C.stallHp
            : feat.kind === 'destructible_barricade'
              ? (plan.features[i].hp ?? C.barricadeHp)
              : feat.kind === 'colonnade'
                ? 160
                : 0;
        assert.equal(feat.hp, expectedHp);
        assert.equal(feat.maxHp, feat.hp);
        if (plan.features[i].obstacleIndex === null) {
          assert.equal(feat.obstacleId, null);
        } else {
          const obs = bundle.tile.obstacles.find((o) => o.id === feat.obstacleId);
          assert.ok(obs, `${card.id}: feature obstacleId must exist on the tile`);
          assert.ok(
            Math.hypot(3 * TILE_WORLD_SIZE + obs.x - feat.x, -2 * TILE_WORLD_SIZE + obs.z - feat.z) < 0.02,
            `${card.id} rot ${rot}: feature must sit on its (rotated) obstacle`
          );
        }
      });
    }
  }

  for (const biome of ['whispering_forest', 'mossy_cavern', 'ruined_market', 'sunken_courtyard']) {
    assert.ok(biomesSeen.has(biome), `decks must include ${biome}`);
  }
  console.log(`  ok  plan: ${ALL_CARDS.length} cards across ${DECK_IDS.length} decks`);
}

// =============================================================================
// 2. Brazier, vat, stall, statue in a real room
// =============================================================================
function runBrazierTest(): void {
  const a = createArena(cardWithFeature('tippable_brazier'));
  const brazier = a.features.find((f) => f.kind === 'tippable_brazier')!;
  assert.equal(
    a.room.getSnapshot().tileFeatures.filter((f) => f.tileId === a.tile.id).length,
    a.features.length,
    'snapshot carries the features'
  );

  // Barney stands just west of the brazier and swings at it (a real melee hit through the combat context)
  a.h1.x = brazier.x - 2.2;
  a.h1.z = brazier.z;
  a.h1.aimAngle = Math.PI / 2;
  a.h1.cooldowns.lmb = 0;
  const swing = idleInput();
  swing.primaryAttack = true;
  swing.aimAngle = Math.PI / 2;
  swing.aimWorldX = brazier.x;
  swing.aimWorldZ = brazier.z;
  AbilityInputHandler.evaluateCombatInput(a.h1, swing, { value: false }, a.r.createCombatContext());

  assert.equal(brazier.phase, 'active', 'a melee hit tips the brazier');
  assert.equal(brazier.timer, C.brazierBurnSec);
  assert.ok(Math.abs(brazier.fxX - (brazier.x + C.brazierPuddleOffset)) < 1e-6, 'puddle spills away from the attacker');
  assert.ok(Math.abs(brazier.fxZ - brazier.z) < 1e-6);
  assert.ok(
    Math.hypot(a.h1.x - brazier.fxX, a.h1.z - brazier.fxZ) > C.brazierPuddleRadius,
    'the hero who tipped it stands clear of the puddle'
  );

  // A rival hero and a monster stand in the puddle
  a.h2.x = brazier.fxX;
  a.h2.z = brazier.fxZ;
  a.r.spawnEnemy('orc', brazier.fxX + 0.5, brazier.fxZ + 0.5);
  const mob = Array.from(a.r.enemies.values())[0] as any;
  const mobHp0 = mob.hp;
  const hp0 = a.h2.hp;
  a.step(0.05);
  assert.ok(a.h2.hp < hp0, 'hero in the puddle burns on the first tick');
  assert.ok(mob.hp < mobHp0, 'monster in the puddle takes damage');
  assert.equal(mob.burning, true, 'monster in the puddle is set alight');
  assert.ok(mob.burnTimer >= C.brazierMobBurnSec - 0.06);
  a.r.enemies.clear();

  // An ally of the attacker burns too (both teams): move h1 in for one tick
  const h1x = a.h1.x;
  a.h1.x = brazier.fxX;
  a.h1.hp = a.h1.maxHp;
  a.step(C.brazierTickSec);
  assert.ok(a.h1.hp < a.h1.maxHp, 'the puddle burns heroes of both teams');
  a.h1.x = h1x;

  // Keep the rival planted in the puddle for the rest of the burn
  const keepIn = (seconds: number): void => {
    const n = Math.round(seconds / 0.05);
    for (let i = 0; i < n; i++) {
      a.h2.x = brazier.fxX;
      a.h2.z = brazier.fxZ;
      a.r.update(0.05);
    }
  };
  keepIn(C.brazierBurnSec - 0.05 - C.brazierTickSec + 0.1);
  assert.equal(brazier.phase, 'spent', 'burn ends after brazierBurnSec');
  assert.ok(brazier.timer > C.brazierRelightSec - 0.5);
  const expectedTicks = Math.round(C.brazierBurnSec / C.brazierTickSec);
  const lost = hp0 - a.h2.hp;
  // Armour trims each tick a little, and the first tick lands at once, so allow one tick either way
  assert.ok(
    lost > 0 && lost <= (expectedTicks + 1) * C.brazierHeroTickDamage,
    `burn total ${lost} is bounded by the burn time`
  );

  const hpAfterBurn = a.h2.hp;
  keepIn(2.0);
  assert.ok(a.h2.hp >= hpAfterBurn, 'no more burning once the puddle is out');

  // Spent braziers ignore hits, then relight
  a.r.damageFeature(a.internal(brazier), 50, a.h1);
  assert.equal(brazier.phase, 'spent');
  a.h2.x = brazier.x + 30;
  a.step(C.brazierRelightSec, 0.1);
  assert.equal(brazier.phase, 'ready', 'brazier relights');
  assert.equal(brazier.timer, 0);
  assert.equal(brazier.fxX, brazier.x);
  assert.equal(brazier.fxZ, brazier.z);

  // A hero projectile tips it too, even though the brazier stands on a solid obstacle
  a.h1.x = brazier.x;
  a.h1.z = brazier.z - 6;
  a.r.createCombatContext().spawnProjectile({
    ownerId: 'h1',
    kind: 'arrow',
    x: brazier.x,
    z: brazier.z - 5,
    vx: 0,
    vz: 18,
    aimAngle: 0,
    radius: 0.3,
    ttl: 1.5,
    color: '#fff',
    damage: 20,
  });
  a.step(0.5);
  assert.equal(brazier.phase, 'active', 'a projectile tips the brazier before the solid obstacle eats it');
  assert.ok(brazier.fxZ > brazier.z + 1, 'puddle spills away from the shooter');
  assert.equal(
    Array.from(a.r.projectiles.values()).filter((p: any) => p.kind === 'arrow').length,
    0,
    'the projectile is consumed'
  );
  a.close();
  console.log('  ok  tippable brazier');
}

function runVatTest(): void {
  const a = createArena(cardWithFeature('alchemy_vat'));
  const vat = a.features.find((f) => f.kind === 'alchemy_vat')!;
  a.h1.x = vat.x;
  a.h1.z = vat.z - 3;
  a.r.damageFeature(a.internal(vat), 10, a.h1);
  assert.equal(vat.phase, 'active');
  assert.equal(vat.timer, C.vatSlowSec);
  assert.ok(Math.abs(vat.fxZ - (vat.z + C.vatPuddleOffset)) < 1e-6);

  a.r.spawnEnemy('orc', vat.fxX + 0.5, vat.fxZ);
  const mob = Array.from(a.r.enemies.values())[0] as any;
  const hp0 = a.h2.maxHp;
  a.h2.hp = hp0;
  for (let i = 0; i < 20; i++) {
    a.h2.x = vat.fxX;
    a.h2.z = vat.fxZ;
    a.r.update(0.05);
    if (i === 0) {
      assert.ok(mob.slowTimer > 0, 'monster in the puddle is slowed');
    }
    assert.ok(a.h2.activeBuffs.chilled > 0, 'hero in the puddle keeps the chilled slow');
  }
  a.r.enemies.clear();
  assert.equal(a.h2.hp, hp0, 'the vat deals no damage');

  a.h2.x = vat.fxX;
  a.h2.z = vat.fxZ;
  a.step(C.vatSlowSec - 1.0 + 0.1);
  assert.equal(vat.phase, 'spent');
  a.step(C.vatHeroSlowRefreshSec + 0.2);
  assert.equal(a.h2.activeBuffs.chilled, 0, 'slow wears off after the puddle is gone');
  a.h2.x = vat.x + 30;
  a.step(C.vatRefillSec, 0.1);
  assert.equal(vat.phase, 'ready');
  a.close();
  console.log('  ok  alchemy vat');
}

function runStallTest(): void {
  const a = createArena(cardWithFeature('breakable_stall'), 'lyra');
  const stall = a.features.find((f) => f.kind === 'breakable_stall')!;
  assert.equal(stall.hp, C.stallHp);
  assert.ok(stall.obstacleId);
  assert.ok(a.tile.obstacles.some((o: any) => o.id === stall.obstacleId));
  assert.equal(a.room.isPointWalkable(stall.x, stall.z), false, 'the stall is solid');

  // First chunk of damage arrives as a hero projectile flying into the solid stall
  const hit1 = 50;
  a.h1.x = stall.x;
  a.h1.z = stall.z - 8;
  a.r.createCombatContext().spawnProjectile({
    ownerId: 'h1',
    kind: 'arrow',
    x: stall.x,
    z: stall.z - 6,
    vx: 0,
    vz: 18,
    aimAngle: 0,
    radius: 0.3,
    ttl: 1.5,
    color: '#fff',
    damage: hit1,
  });
  a.step(0.6);
  assert.equal(stall.hp, C.stallHp - hit1, 'a projectile damages the stall exactly once');
  assert.equal(stall.phase, 'ready');
  assert.equal(a.r.loot.size, 0);

  a.r.damageFeature(a.internal(stall), C.stallHp - hit1 - 1, a.h1);
  assert.equal(stall.hp, 1, 'still standing with 1 hp left');
  assert.ok(a.tile.obstacles.some((o: any) => o.id === stall.obstacleId));

  a.r.damageFeature(a.internal(stall), 1, a.h1);
  assert.equal(stall.hp, 0, `stall breaks after exactly stallHp (${C.stallHp}) damage`);
  assert.equal(stall.phase, 'spent');
  assert.equal(stall.timer, 0);
  assert.ok(!a.tile.obstacles.some((o: any) => o.id === stall.obstacleId), 'its obstacle is removed');
  assert.equal(a.room.isPointWalkable(stall.x, stall.z), true, 'where the stall stood is now walkable');
  const gold = Array.from(a.r.loot.values()).filter((l: any) => l.kind === 'gold_pile') as any[];
  assert.equal(gold.length, 1, 'gold drops');
  assert.ok(gold[0].value >= C.stallGoldMin && gold[0].value <= C.stallGoldMax);
  assert.ok(Number.isInteger(gold[0].value));

  // Permanently gone
  a.r.damageFeature(a.internal(stall), 999, a.h1);
  a.h1.x = stall.x + 30;
  a.h2.x = stall.x + 30;
  a.step(45, 0.1);
  assert.equal(stall.phase, 'spent', 'a smashed stall never comes back');
  assert.equal(Array.from(a.r.loot.values()).filter((l: any) => l.kind === 'gold_pile').length, 1);
  a.close();
  console.log('  ok  breakable stall');
}

function runStatueTest(): void {
  // Every courtyard card: the statue can be toppled from any side into a legal wall
  let toppledCount = 0;
  let crushedCount = 0;
  let attempts = 0;
  for (const card of ALL_CARDS.filter((c) => c.biome === 'sunken_courtyard')) {
    for (let dir = 0; dir < 8; dir++) {
      attempts += 1;
      const a = createArena(card);
      const statue = a.features.find((f) => f.kind === 'toppling_statue')!;
      const ang = (dir / 8) * Math.PI * 2;
      a.h1.x = statue.x + Math.sin(ang) * 3;
      a.h1.z = statue.z + Math.cos(ang) * 3;
      // Barney (the widest hero) stands where the second chunk lands if the statue falls straight back
      const garrikR = HERO_ROSTER.garrik.collisionRadius;
      const victimAlong = C.statueWallFirstOffset + C.statueWallSpacing;
      a.h2.x = statue.x - Math.sin(ang) * victimAlong;
      a.h2.z = statue.z - Math.cos(ang) * victimAlong;
      a.h2.hp = a.h2.maxHp;
      const victimStoodOnGround = a.room.isPointWalkable(a.h2.x, a.h2.z, garrikR);
      a.r.damageFeature(a.internal(statue), 10, a.h1);
      if (statue.phase === 'active') {
        toppledCount += 1;
        if (a.h2.hp < a.h2.maxHp) {
          crushedCount += 1;
          assert.equal(
            a.room.isPointWalkable(a.h2.x, a.h2.z, garrikR),
            true,
            `${card.id} dir ${dir}: a crushed Barney must end on ground he can walk on`
          );
        } else if (victimStoodOnGround) {
          assert.equal(a.room.isPointWalkable(a.h2.x, a.h2.z, garrikR), true, 'nobody is left inside the wall');
        }
        const walls = a.tile.obstacles.filter((o: any) => o.kind === 'fallen_statue');
        assert.equal(walls.length, C.statueWallSegments);
        for (const w of walls) {
          assert.ok(
            Math.abs(w.x) <= C.statueWallMaxLocal + 1e-6 && Math.abs(w.z) <= C.statueWallMaxLocal + 1e-6,
            `${card.id}: wall chunk must stay inside the tile interior`
          );
        }
      } else {
        assert.equal(statue.phase, 'ready', 'a statue with no room to fall stays up');
        assert.equal(countObstacles(a.tile, 'fallen_statue'), 0);
      }
      a.close();
    }
  }
  assert.ok(toppledCount > 0 && crushedCount > 0);
  console.log(`    statue toppled in ${toppledCount}/${attempts} card x direction tries, crushed a hero in ${crushedCount}`);

  // h2 is Fungalina (no armour quirks), so the crush damage can be checked exactly
  const a = createArena(cardWithFeature('toppling_statue'), 'garrik', 'lyra');
  const statue = a.features.find((f) => f.kind === 'toppling_statue')!;
  const statueObstacle = a.tile.obstacles.find((o: any) => o.id === statue.obstacleId);
  assert.ok(statueObstacle, 'statue has a solid obstacle');

  // Pick an attacker side from which the statue falls straight away from the attacker
  let attackAng = 0;
  for (let dir = 0; dir < 8; dir++) {
    attackAng = (dir / 8) * Math.PI * 2;
    a.h1.x = statue.x + Math.sin(attackAng) * 3;
    a.h1.z = statue.z + Math.cos(attackAng) * 3;
    a.h2.x = statue.x + 60;
    a.r.damageFeature(a.internal(statue), 10, a.h1);
    assert.equal(statue.phase, 'active', 'statue topples');
    const expected = Math.atan2(statue.x - a.h1.x, statue.z - a.h1.z);
    const straight = Math.abs(Math.sin(statue.angle - expected)) < 1e-6 && Math.cos(statue.angle - expected) > 0;
    if (straight) break;
    a.step(C.statueWallSec + C.statueResetSec + 0.5, 0.1);
    assert.equal(statue.phase, 'ready');
  }
  const fallAngle = statue.angle;
  const dirX = Math.sin(fallAngle);
  const dirZ = Math.cos(fallAngle);
  assert.equal(statue.timer, C.statueWallSec);
  assert.equal(countObstacles(a.tile, 'fallen_statue'), C.statueWallSegments, 'wall chunks are laid');
  const lastAlong = C.statueWallFirstOffset + (C.statueWallSegments - 1) * C.statueWallSpacing;
  assert.ok(Math.abs(statue.fxX - (statue.x + dirX * lastAlong)) < 1e-6, 'fx marks the far end of the wall');
  assert.ok(Math.abs(statue.fxZ - (statue.z + dirZ * lastAlong)) < 1e-6);
  for (let i = 0; i < C.statueWallSegments; i++) {
    const along = C.statueWallFirstOffset + i * C.statueWallSpacing;
    assert.equal(
      a.room.isPointWalkable(statue.x + dirX * along, statue.z + dirZ * along),
      false,
      'each wall chunk is solid'
    );
  }

  // A second hit while it is down does nothing
  a.r.damageFeature(a.internal(statue), 10, a.h1);
  assert.equal(countObstacles(a.tile, 'fallen_statue'), C.statueWallSegments);

  // The wall lasts statueWallSec, then clears; the plinth stays solid throughout
  a.step(C.statueWallSec - 0.5, 0.1);
  assert.equal(statue.phase, 'active');
  assert.equal(countObstacles(a.tile, 'fallen_statue'), C.statueWallSegments, 'wall still up just before it expires');
  a.step(0.6, 0.1);
  assert.equal(statue.phase, 'spent');
  assert.equal(countObstacles(a.tile, 'fallen_statue'), 0, 'wall expires after statueWallSec');
  assert.ok(a.tile.obstacles.includes(statueObstacle), 'the standing statue obstacle is never removed');
  a.r.damageFeature(a.internal(statue), 10, a.h1);
  assert.equal(statue.phase, 'spent', 'cannot topple while it is being stood back up');
  a.step(C.statueResetSec, 0.1);
  assert.equal(statue.phase, 'ready');
  assert.equal(statue.angle, 0, 'angle resets');
  assert.equal(statue.fxX, statue.x);

  // Topple it again onto a rival hero and a monster standing where it lands
  const victimAlong = C.statueWallFirstOffset + C.statueWallSpacing; // dead centre of the second chunk
  a.h2.x = statue.x + dirX * victimAlong;
  a.h2.z = statue.z + dirZ * victimAlong;
  a.h2.hp = a.h2.maxHp;
  assert.equal(a.room.isPointWalkable(a.h2.x, a.h2.z), true);
  a.r.spawnEnemy('orc', statue.x + dirX * lastAlong + 0.3, statue.z + dirZ * lastAlong - 0.2);
  const mob = Array.from(a.r.enemies.values())[0] as any;
  const mobHp0 = mob.hp;
  a.r.damageFeature(a.internal(statue), 10, a.h1);
  assert.equal(statue.phase, 'active');
  assert.ok(Math.abs(statue.angle - fallAngle) < 1e-9, 'falls the same way from the same side');
  assert.ok(a.h2.hp < a.h2.maxHp, 'a hero under the falling statue is crushed');
  assert.ok(a.h2.hp >= a.h2.maxHp - C.statueCrushDamage);
  assert.equal(
    a.room.isPointWalkable(a.h2.x, a.h2.z, HERO_ROSTER[a.h2.heroClass].collisionRadius),
    true,
    'the crushed hero is pushed out onto walkable ground'
  );
  assert.ok(mob.hp < mobHp0, 'a monster under it is crushed');
  assert.equal(a.room.isPointWalkable(mob.x, mob.z, 0.45), true, 'the crushed monster is pushed out too');
  a.r.enemies.clear();

  // ...and can actually walk away afterwards (not wedged)
  const ip2 = a.r.players.get('h2');
  const startX = a.h2.x;
  const startZ = a.h2.z;
  const side = (a.h2.x - statue.x) * dirZ + (a.h2.z - statue.z) * -dirX >= 0 ? 1 : -1;
  ip2.input = { ...idleInput(), moveX: dirZ * side, moveZ: -dirX * side };
  a.step(0.5);
  ip2.input = idleInput();
  assert.ok(Math.hypot(a.h2.x - startX, a.h2.z - startZ) > 1.0, 'the crushed hero can move again');
  a.close();
  console.log('  ok  toppling statue');
}

// =============================================================================
// 3. Glowcap Brush stealth
// =============================================================================
function runBrushTest(): void {
  const a = createArena(cardWithFeature('glowcap_brush'), 'garrik', 'lyra');
  const brush = a.features.find((f) => f.kind === 'glowcap_brush')!;
  const far = (): void => {
    a.h2.x = brush.x + 14;
    a.h2.z = brush.z;
  };

  a.h1.x = brush.x + 1;
  a.h1.z = brush.z;
  far();
  a.step(0.05);
  assert.equal(a.h1.concealed, true, 'a hero standing in brush is concealed');
  assert.equal(a.h2.concealed, false, 'a hero outside brush is not');
  assert.equal(a.room.getSnapshot().players.find((p) => p.id === 'h1')!.concealed, true);

  // Just outside the brush radius: not hidden
  a.h1.x = brush.x + C.brushRadius + 0.2;
  a.step(0.05);
  assert.equal(a.h1.concealed, false);
  a.h1.x = brush.x + 1;

  // A rival within brushProximityReveal sees through it; an ally does not
  a.h2.x = a.h1.x + C.brushProximityReveal - 0.1;
  a.h2.z = a.h1.z;
  a.step(0.05);
  assert.equal(a.h1.concealed, false, 'a rival close by reveals the hero');
  a.h2.x = a.h1.x + C.brushProximityReveal + 0.2;
  a.step(0.05);
  assert.equal(a.h1.concealed, true, 'just out of reveal range the hero is hidden again');
  far();
  const ally = Array.from(a.r.players.values()).find((ip: any) => ip.state.team === 'crimson' && ip.state.id !== 'h1') as any;
  ally.state.extracted = false;
  ally.state.isPlacingTile = true; // frozen so the bot does not wander or fight
  ally.state.x = a.h1.x + 1;
  ally.state.z = a.h1.z;
  a.step(0.05);
  assert.equal(a.h1.concealed, true, 'an ally standing close does not reveal');
  ally.state.isPlacingTile = false;
  ally.state.extracted = true;

  // Mobs and bots ignore a concealed hero beyond the reveal range
  assert.equal(isConcealedFrom(a.h1, a.h1.x + 6, a.h1.z), true);
  assert.equal(isConcealedFrom(a.h1, a.h1.x + C.brushProximityReveal - 0.5, a.h1.z), false);
  a.r.spawnEnemy('goblin', a.h1.x - 6, a.h1.z);
  const mob = Array.from(a.r.enemies.values())[0] as any;
  mob.homeX = mob.x;
  mob.homeZ = mob.z;
  a.step(1.0);
  assert.equal(mob.provoked, false, 'a monster 6 units away does not aggro a concealed hero');
  assert.ok(Math.hypot(mob.x - (a.h1.x - 6), mob.z - a.h1.z) < 1.5, 'and does not walk toward them');

  setPvpDamageEnabled(true);
  const rivalBot = { ...a.h2, isBot: true };
  const botCtx = () => ({
    self: rivalBot,
    players: [a.h1, rivalBot],
    tiles: a.r.tiles,
    enemies: [],
    spawners: [],
    activeObjective: null,
    boardingPass: { carrierId: null, pos: null },
    zeppelin: { active: false, channelingHeroId: null, channelingTeam: null, progress: 0, duration: 5 },
    isAct3: false,
    drawbridgeLowered: true,
    miniboss: a.r.miniboss,
  });
  rivalBot.x = a.h1.x + 6;
  rivalBot.z = a.h1.z;
  const hiddenDecision = decideBotAction(botCtx());
  assert.equal(hiddenDecision.attackTarget, null, 'a rival bot does not target a concealed hero');
  assert.ok(
    Math.hypot(hiddenDecision.moveTargetX - a.h1.x, hiddenDecision.moveTargetZ - a.h1.z) > 0.01,
    'and does not path toward them'
  );
  a.h1.concealed = false;
  const seenDecision = decideBotAction(botCtx());
  assert.ok(seenDecision.attackTarget, 'the same bot does target the hero once visible');
  assert.ok(Math.hypot(seenDecision.attackTarget!.x - a.h1.x, seenDecision.attackTarget!.z - a.h1.z) < 0.01);
  setPvpDamageEnabled(false);
  a.step(0.05);
  assert.equal(a.h1.concealed, true);

  // Dealing damage reveals for brushAttackRevealSec, then stealth returns
  const ctx = a.r.createCombatContext();
  ctx.damageEnemy(mob, 1, a.h1, false);
  assert.equal(a.h1.concealed, false, 'dealing damage reveals at once');
  a.r.enemies.clear();
  a.step(C.brushAttackRevealSec - 0.2);
  assert.equal(a.h1.concealed, false, 'still revealed inside the reveal window');
  a.step(0.3);
  assert.equal(a.h1.concealed, true, 'stealth returns after brushAttackRevealSec');

  // A real attack input (swing / shot) reveals too
  a.h1.cooldowns.lmb = 0;
  const swing = idleInput();
  swing.primaryAttack = true;
  AbilityInputHandler.evaluateCombatInput(a.h1, swing, { value: false }, a.r.createCombatContext());
  assert.equal(a.h1.concealed, false, 'attacking from brush reveals');
  a.step(C.brushAttackRevealSec + 0.1);
  assert.equal(a.h1.concealed, true);

  // Fungalina's caltrop trap (her BO reveal) flushes a concealed rival out
  assert.equal(a.h2.heroClass, 'lyra');
  assert.ok(Math.hypot(a.h2.x - a.h1.x, a.h2.z - a.h1.z) > C.brushProximityReveal);
  a.r.spawnVisualEffect('h2', 'caltrop_trap', a.h1.x + 1, a.h1.z, 0, 3.5, '#fff', 0.3);
  assert.equal(a.h1.concealed, false, "Fungalina's caltrop trap reveals a concealed rival");
  a.step(C.brushLyraRevealSec - 0.2);
  assert.equal(a.h1.concealed, false);
  a.step(0.3);
  assert.equal(a.h1.concealed, true, 'stealth returns after brushLyraRevealSec');
  // A trap that misses reveals nobody
  a.r.spawnVisualEffect('h2', 'caltrop_trap', a.h1.x + 9, a.h1.z, 0, 3.5, '#fff', 0.3);
  assert.equal(a.h1.concealed, true);

  // Dead heroes are never concealed
  a.h1.respawnTimer = 3;
  a.step(0.05);
  assert.equal(a.h1.concealed, false);
  a.close();
  console.log('  ok  glowcap brush');
}

// =============================================================================
// 4. Bots get round walls
// =============================================================================
function runBotPathingTests(): void {
  // 4a. The real thing: a toppled statue wall between a bot and where it wants to go
  {
    const a = createArena(cardWithFeature('toppling_statue'));
    const statue = a.features.find((f) => f.kind === 'toppling_statue')!;
    a.h2.x = statue.x + 60;
    let toppled = false;
    for (let dir = 0; dir < 8 && !toppled; dir++) {
      const ang = (dir / 8) * Math.PI * 2;
      a.h1.x = statue.x + Math.sin(ang) * 3;
      a.h1.z = statue.z + Math.cos(ang) * 3;
      a.r.damageFeature(a.internal(statue), 10, a.h1);
      toppled = statue.phase === 'active';
    }
    assert.ok(toppled);
    a.h1.x = statue.x + 60;
    const dirX = Math.sin(statue.angle);
    const dirZ = Math.cos(statue.angle);
    const perpX = dirZ;
    const perpZ = -dirX;
    const midAlong = C.statueWallFirstOffset + 0.5 * (C.statueWallSegments - 1) * C.statueWallSpacing;
    const midX = statue.x + dirX * midAlong;
    const midZ = statue.z + dirZ * midAlong;
    // Barney is the widest hero; the room probes for a bot with that hero's own body radius
    assert.equal(a.h2.heroClass, 'garrik');
    const bodyR = HERO_ROSTER.garrik.collisionRadius;
    const isWalkable = (wx: number, wz: number): boolean => a.room.isPointWalkable(wx, wz, bodyR);
    const sideOf = (x: number, z: number): number => (x - statue.x) * perpX + (z - statue.z) * perpZ;

    // Try both crossing directions, each from the first walkable start/goal pair either side of the wall middle
    let runs = 0;
    for (const sgn of [1, -1]) {
      let startOff = 0;
      let goalOff = 0;
      for (let off = 2.4; off <= 6; off += 0.4) {
        if (!startOff && isWalkable(midX + perpX * off * sgn, midZ + perpZ * off * sgn)) startOff = off;
        if (!goalOff && isWalkable(midX - perpX * off * sgn, midZ - perpZ * off * sgn)) goalOff = off;
      }
      if (!startOff || !goalOff) continue;
      runs += 1;
      const bot: PlayerState = { ...a.h2, id: `bot_${sgn}`, isBot: true };
      bot.x = midX + perpX * startOff * sgn;
      bot.z = midZ + perpZ * startOff * sgn;
      const goalX = midX - perpX * goalOff * sgn;
      const goalZ = midZ - perpZ * goalOff * sgn;
      let seed = 7;
      const rng = (): number => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      const controller = new HeroBotController(rng);
      const state = createBotHumanizationState();
      const input = idleInput();
      const dt = 1 / 30;
      const limitSec = 8;
      let crossedAt = -1;
      let windowX = bot.x;
      let windowZ = bot.z;
      for (let t = 0; t < limitSec / dt; t++) {
        controller.step({
          bot,
          state,
          input,
          decision: { moveTargetX: goalX, moveTargetZ: goalZ, attackTarget: null, wantUpgrade: null },
          telegraphs: [],
          isWalkable,
          dt,
        });
        PlayerPhysics.integrateMovement(bot, input, [], (wx, wz, rad) => a.room.isPointWalkable(wx, wz, rad), dt);
        assert.equal(isWalkable(bot.x, bot.z), true, 'bot never ends up inside something solid');
        if (Math.hypot(bot.x - goalX, bot.z - goalZ) < 1.3) {
          crossedAt = t * dt;
          break;
        }
        if ((t + 1) % 30 === 0) {
          assert.ok(
            Math.hypot(bot.x - windowX, bot.z - windowZ) > 1.0,
            `bot must keep moving (stuck near ${bot.x.toFixed(1)}, ${bot.z.toFixed(1)} at t=${(t * dt).toFixed(1)}s)`
          );
          windowX = bot.x;
          windowZ = bot.z;
        }
      }
      assert.ok(crossedAt >= 0, `bot must get round the statue wall within ${limitSec}s`);
      assert.ok(sideOf(bot.x, bot.z) * sgn < 0, 'bot ends on the far side of the wall line');
    }
    assert.ok(runs >= 1, 'at least one crossing direction is testable on this tile');
    a.close();
  }

  // 4b. The steering function alone, against a wall built from a line of circles
  {
    const wallR = C.statueWallSegmentRadius;
    const bodyR = 0.55;
    const speed = 5.5;
    const dt = 1 / 30;
    const makeWorld = (circles: Array<[number, number]>, maxX: number) => {
      return (wx: number, wz: number): boolean => {
        if (wx > maxX) return false;
        for (const [cx, cz] of circles) {
          if (Math.hypot(wx - cx, wz - cz) < wallR + bodyR) return false;
        }
        return true;
      };
    };
    const simulate = (
      isWalkable: (wx: number, wz: number) => boolean,
      start: [number, number],
      goal: [number, number],
      limitSec: number,
      label: string
    ): number => {
      const state = createBotHumanizationState();
      let [x, z] = start;
      let windowX = x;
      let windowZ = z;
      let sideFlips = 0;
      let lastSide = 0;
      const windowSteps = Math.round(1.5 / dt);
      for (let t = 0; t < limitSec / dt; t++) {
        const desired = Math.atan2(goal[0] - x, goal[1] - z);
        const heading = steerAroundObstacles(x, z, desired, state, isWalkable, dt);
        if (state.steerSide !== 0 && lastSide !== 0 && state.steerSide !== lastSide) sideFlips += 1;
        if (state.steerSide !== 0) lastSide = state.steerSide;
        // Same axis-separated movement the game uses for heroes
        const nx = x + Math.sin(heading) * speed * dt;
        const nz = z + Math.cos(heading) * speed * dt;
        if (isWalkable(nx, z)) x = nx;
        if (isWalkable(x, nz)) z = nz;
        if (Math.hypot(x - goal[0], z - goal[1]) < 1.0) {
          assert.ok(sideFlips <= 1, `${label}: bot must not ping-pong between sides (${sideFlips} flips)`);
          return t * dt;
        }
        if ((t + 1) % windowSteps === 0) {
          assert.ok(Math.hypot(x - windowX, z - windowZ) > 1.0, `${label}: bot stuck at ${x.toFixed(1)}, ${z.toFixed(1)}`);
          windowX = x;
          windowZ = z;
        }
      }
      assert.fail(`${label}: bot did not reach its goal within ${limitSec}s (ended at ${x.toFixed(1)}, ${z.toFixed(1)})`);
    };

    // A long straight wall (three statues' worth), goal straight behind its middle
    const longWall: Array<[number, number]> = [];
    for (let i = -6; i <= 6; i++) longWall.push([i * C.statueWallSpacing, 0]);
    const open = makeWorld(longWall, Infinity);
    simulate(open, [0, -4], [0, 4], 12, 'head-on');
    simulate(open, [5, -3], [-6, 3], 12, 'oblique');
    simulate(open, [-11, -2.5], [9, 2.5], 12, 'near one end');

    // One end of the wall is sealed against an impassable edge: the first side tried may be a dead end
    const sealedWall: Array<[number, number]> = [];
    for (let i = -3; i <= 4; i++) sealedWall.push([i * C.statueWallSpacing, 0]);
    const sealedAt = 4 * C.statueWallSpacing + 0.6;
    const sealed = makeWorld(sealedWall, sealedAt);
    simulate(sealed, [3, -4], [3, 4], 16, 'dead-end right');
    simulate(sealed, [6, -2.5], [6, 3], 16, 'in the pocket');

    // With nothing in the way the heading is untouched and no side is held
    const state = createBotHumanizationState();
    assert.equal(steerAroundObstacles(0, -20, 0.3, state, open, dt), 0.3);
    assert.equal(state.steerSide, 0);
    assert.ok(BOT_STEER_CONFIG.commitSec >= 0.8 && BOT_STEER_CONFIG.commitSec <= 1.2);
  }
  console.log('  ok  bot pathing round walls');
}

function runZeppelinCoverTest(): void {
  const room = new GameRoom(createMockIo(), 'ZEPP');
  const r = room as any;
  clearInterval(r.tickInterval);
  const zz = r.tiles.get('0,0');
  assert.ok(zz, 'central crucible extraction tile exists at (0,0)');
  const crates = zz.obstacles.filter((o: any) => o.kind === 'crate_stack');
  assert.equal(crates.length, 4, 'four crate stacks on the extraction pier');
  for (const c of crates) {
    assert.equal(c.radius, C.crateStackRadius);
    assert.ok(Math.hypot(c.x, c.z) - c.radius >= 4, 'crates keep the centre clear');
    for (const o of zz.obstacles) {
      if (o === c) continue;
      assert.ok(Math.hypot(c.x - o.x, c.z - o.z) > c.radius + o.radius + 1.2, 'crates leave walking room around them');
    }
  }
  room.destroy();
  console.log('  ok  zeppelin crate cover');
}

console.log('--- Running Tile Feature Tests ---');
runPlanTests();
runBrazierTest();
runVatTest();
runStallTest();
runStatueTest();
runBrushTest();
runBotPathingTests();
runZeppelinCoverTest();
console.log(`  stalagmite choke on ${chokePairsSeen}/${cavernCards} mossy_cavern cards`);
assert.ok(chokePairsSeen * 2 >= cavernCards, 'at least half of the mossy_cavern cards must get a choke pair');
if (planShortfalls.length > 0) {
  console.error(`FAILED: planTileFeatures left ${planShortfalls.length} card(s) short:`);
  for (const line of planShortfalls) console.error(`  - ${line}`);
  process.exit(1);
}
console.log('All Tile Feature tests passed.');
process.exit(0);
