import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import { TILE_WORLD_SIZE, type GroundTelegraphState, type PlayerInputState, type PlayerState } from '../../../shared/protocol.js';
import { getDeckCards } from '../../../shared/themedDecks.js';
import {
  WORLD_BOSSES,
  WORLD_ECHOES,
  getWorldBossById,
  getWorldBossForDeck,
} from '../../../shared/worldBosses.js';
import { GameRoom } from '../GameRoom.js';
import { TileGenerator } from '../TileGenerator.js';
import {
  HeroBotController,
  createBotHumanizationState,
} from '../ai/HeroBotController.js';
import {
  WORLD_BOSS_COMBAT_CONFIG,
  buildBossArenaPreviewSpecs,
  computeGildedTitheDamage,
} from '../game/objectiveSystem.js';
import { claimTileForTeam } from '../game/territorySystem.js';
import {
  applySlipstreamRespawnEcho,
  computeWardstoneSafeTileIds,
  computeWorldEchoStates,
  getGildedTitheDamageMultiplier,
  getKnockbackResistMultiplier,
  isTeamImmuneToTidalChill,
} from '../game/worldEchoSystem.js';

function createMockIo(): Server {
  return {
    to: () => ({ emit: () => undefined }),
  } as unknown as Server;
}

function createMockSocket(id: string): Socket {
  return { id, join: () => undefined } as unknown as Socket;
}

function makePlayerInput(): PlayerInputState {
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

function launchBrinemantleRoom(code: string): GameRoom {
  const room = new GameRoom(createMockIo(), code);
  room.setFastMatch(true);
  room.addPlayer(createMockSocket('h1'));
  room.addPlayer(createMockSocket('h2'));
  room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'garrik', ready: true });
  room.handleLobbyUpdate('h2', { team: 'cobalt', heroClass: 'lyra', ready: true });
  const r = room as any;
  if (r.phase === 'deck_vote') {
    room.handleCastDeckVote('h1', { deckId: 'emerald_weald', lock: true });
  }
  room.handleDevFastForward({ targetElapsedSec: 5 });
  // Lock sunken_empire deck ID cleanly so syncActiveBossForDeck() resolves to 'brinemantle',
  // and unlock Act 3 drawbridge at (0,0) as in real Act 3 combat.
  r.deckManager.voteState.lockedDeckId = 'sunken_empire';
  r.syncActiveBossForDeck();
  r.stateMachine.forceUnlockAct3();
  clearInterval(r.tickInterval);
  return room;
}

function makeSyntheticSunkenAceTile(
  dyn: 'gilt_exchequer' | 'harbor_breakwater' | 'lighthouse_of_the_lost' | 'seawall_obelisk',
  gridX: number,
  gridZ: number,
  owner: 'crimson' | 'cobalt'
) {
  const base = getDeckCards('emerald_weald')[0];
  const card = {
    ...base,
    id: `test_${dyn}`,
    cardNumber: 1,
    deckId: 'sunken_empire' as const,
    pokerRank: 'A' as const,
    pokerSuit: 'spades' as const,
    pokerRole: 'ace_landmark' as const,
    name: WORLD_ECHOES[dyn].name,
    biome: 'sunken_courtyard' as const,
    tier: 'landmark' as const,
    baseExits: ['N', 'E', 'S', 'W'] as const,
    spawnerCount: 0,
    spawnerSlots: [] as [number, number][],
    obstacles: [],
    resourceNodes: [],
    chestOffset: [0, 4] as [number, number],
    lateGameDynamic: dyn,
  };
  const bundle = TileGenerator.buildTileFromCard(card as any, gridX, gridZ, 0, owner, {
    forceOpenExits: ['N', 'E', 'S', 'W'],
  });
  claimTileForTeam(bundle.tile, owner);
  bundle.tile.lateGameAwakened = true;
  return bundle;
}

console.log('=== Running Wave 5A Sunken Empire & Emperor Brinemantle Tests ===');

// 1. Brinemantle metadata, subtitle timestamps & Q3 fallback enforcement
{
  assert.equal(WORLD_BOSSES.brinemantle.stats.maxHp, 3550);
  assert.equal(WORLD_BOSSES.brinemantle.deckId, 'sunken_empire');
  assert.equal(getWorldBossForDeck('sunken_empire').id, 'brinemantle');

  for (const bossId of ['balgorath', 'skald_vyr', 'brinemantle'] as const) {
    const firstTurn = WORLD_BOSSES[bossId].spawnSubtitleTurns[0]?.text ?? '';
    assert.ok(firstTurn.includes('Twelve minutes:'), `${bossId} spawn subtitle uses Twelve minutes`);
    assert.ok(!firstTurn.includes('Seven minutes:'), `${bossId} does not have stale Seven minutes`);
  }

  const prev = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'test';
    assert.throws(() => getWorldBossForDeck(null), /DECK_FALLBACK/);
    assert.throws(() => getWorldBossForDeck(undefined), /DECK_FALLBACK/);
    assert.throws(() => getWorldBossById('unknown_boss' as any), /DECK_FALLBACK/);
    assert.throws(() => getWorldBossById(null), /DECK_FALLBACK/);

    process.env.NODE_ENV = 'production';
    const origErr = console.error;
    let logs = 0;
    console.error = () => {
      logs += 1;
    };
    try {
      assert.equal(getWorldBossForDeck(null).id, 'grommak');
      assert.equal(getWorldBossById('unknown_boss' as any).id, 'grommak');
    } finally {
      console.error = origErr;
    }
    assert.equal(logs, 2);
  } finally {
    process.env.NODE_ENV = prev;
  }

  const specs = buildBossArenaPreviewSpecs('brinemantle', 0, 0);
  assert.equal(specs.length, 3, 'Brinemantle preview includes outer ring + tidal wave + tithe ring');
  assert.equal(computeGildedTitheDamage(0), 78);
  assert.equal(computeGildedTitheDamage(1), Math.round(78 * 1.15));
  assert.equal(computeGildedTitheDamage(2), Math.round(78 * 1.3));
  console.log('PASS 5A-B1: Brinemantle specs, Twelve-minute subtitles & Q3 fallbacks verified.');
}

// 2. Live Brinemantle mechanics (Tidal Edict, Drowned Grasp + interrupt, Gilded Tithe split + ramp)
{
  const room = launchBrinemantleRoom('BRN1');
  const r = room as any;
  r.enemies.clear();
  r.telegraphs.clear();

  // Mount Harbor Breakwater for crimson and Gilt Exchequer for cobalt
  r.mountBuiltTileBundle(makeSyntheticSunkenAceTile('harbor_breakwater', -1, 0, 'crimson'), false);
  r.mountBuiltTileBundle(makeSyntheticSunkenAceTile('gilt_exchequer', 1, 0, 'cobalt'), false);
  r.mountBuiltTileBundle(makeSyntheticSunkenAceTile('lighthouse_of_the_lost', 0, -1, 'crimson'), false);
  r.mountBuiltTileBundle(makeSyntheticSunkenAceTile('seawall_obelisk', 0, 1, 'cobalt'), false);

  const h1 = r.players.get('h1').state as PlayerState; // crimson (harbor_breakwater holder)
  const h2 = r.players.get('h2').state as PlayerState; // cobalt (gilt_exchequer holder)
  for (const pl of r.players.values()) {
    pl.state.isPlacingTile = false;
    pl.state.extracted = false;
    pl.state.respawnTimer = 0;
    if (pl.state.isBot) pl.state.respawnTimer = 999;
  }

  r.spawnMiniboss(0, 0);
  const boss = Array.from(r.enemies.values()).find((e: any) => e.isBoss) as any;
  assert.ok(boss);
  assert.equal(boss.worldBossId, 'brinemantle');
  boss.spawnTimer = 0;

  // Test Beat 0: Tidal Edict (4m wave, knockback 6 * resist, 1.5s Chill vs Breakwater immunity)
  h1.x = 0;
  h1.z = 5.0;
  h1.hp = h1.maxHp;
  h1.activeBuffs.chilled = 0;
  h2.x = 0;
  h2.z = 6.0;
  h2.hp = h2.maxHp;
  h2.activeBuffs.chilled = 0;

  boss.aimAngle = 0; // +Z direction
  boss.bossBeat = 0;
  boss.attackCooldown = 0;
  boss.gildedTitheTimer = 25;
  r.updateEnemies(0.05);

  const tidalTg = Array.from(r.telegraphs.values()).find((t: any) => t.kind === 'tidal_edict') as any;
  assert.ok(tidalTg, 'Brinemantle Beat 0 spawns tidal_edict');
  assert.equal(tidalTg.radius, 2.0, 'Tidal Edict half-width 2.0m => 4m wave width');
  assert.equal(tidalTg.maxTtl, 1.4, 'Tidal Edict 1.4s windup');

  r.updateGroundTelegraphs(1.45);
  assert.ok(h1.hp < h1.maxHp, 'Tidal Edict damages hero in line');
  assert.equal(h1.activeBuffs.chilled, 0, 'Harbor Breakwater grants Chill immunity to crimson');
  assert.ok(h2.activeBuffs.chilled >= 1.4, 'Non-Breakwater hero receives 1.5s Chill');
  // h1 knockback is 6 * 0.2 = 1.2 (vs h2 knockback 6.0)
  assert.ok(h1.z - 5.0 > 0.5 && h1.z - 5.0 < 1.6, `Harbor Breakwater reduces Tidal Edict knockback (delta=${(h1.z - 5.0).toFixed(2)})`);
  assert.ok(h2.z - 6.0 >= 5.0, `Non-Breakwater hero knocked back ~6m (delta=${(h2.z - 6.0).toFixed(2)})`);

  // Test Beat 1: Drowned Grasp targets 2 farthest heroes in (0,0), roots 1.2s, and is interruptible
  h1.x = -12;
  h1.z = 0;
  h2.x = 14;
  h2.z = 0;
  h1.rootTimer = 0;
  h2.rootTimer = 0;
  boss.bossBeat = 1;
  boss.attackCooldown = 0;
  r.updateEnemies(0.05);
  const grasps = Array.from(r.telegraphs.values()).filter((t: any) => t.kind === 'drowned_grasp') as any[];
  assert.equal(grasps.length, 2, 'Drowned Grasp spawns circles under 2 heroes inside (0,0)');
  assert.equal(grasps[0].maxTtl, 1.2, 'Drowned Grasp 1.2s windup');
  r.updateGroundTelegraphs(1.25);
  assert.ok((h1.rootTimer ?? 0) >= 1.1 && (h2.rootTimer ?? 0) >= 1.1, 'Drowned Grasp applies 1.2s root');

  // Verify Drowned Grasp is interruptible via interruptBossChanneling
  boss.vulnerableTimer = 0;
  boss.vulnerable = false;
  boss.bossBeat = 1;
  boss.attackCooldown = 0;
  r.updateEnemies(0.05);
  assert.ok(
    Array.from(r.telegraphs.values()).some((t: any) => t.kind === 'drowned_grasp'),
    'Drowned Grasp armed before interrupt'
  );
  const interrupted = r.createCombatContext().interruptBossChanneling(h1, boss.x, boss.z, 10);
  assert.equal(interrupted, true, 'interruptBossChanneling cancels Brinemantle Drowned Grasp');
  assert.equal(
    Array.from(r.telegraphs.values()).some((t: any) => t.kind === 'drowned_grasp'),
    false,
    'Cancelled Drowned Grasp telegraphs removed'
  );

  // Test Gilded Tithe 30s mark on top-gold hero + ally split + Gilt Exchequer -50%
  const cobaltBot = Array.from(r.players.values() as Iterable<any>).find(
    (p) => p.state.team === 'cobalt' && p.state.id !== h2.id
  )!.state as PlayerState;
  cobaltBot.respawnTimer = 0;
  cobaltBot.isPlacingTile = false;
  cobaltBot.extracted = false;
  h1.gold = 100;
  h2.gold = 950; // richest hero in (0,0)
  cobaltBot.gold = 50;
  h2.x = 2.0;
  h2.z = 0;
  cobaltBot.x = 3.2; // within 3m circle to body-block & split!
  cobaltBot.z = 0;
  h2.hp = h2.maxHp;
  cobaltBot.hp = cobaltBot.maxHp;

  boss.gildedTitheTimer = 0.02;
  boss.gildedTitheCasts = 0;
  r.updateEnemies(0.05);
  const titheTg = Array.from(r.telegraphs.values()).find((t: any) => t.kind === 'gilded_tithe') as any;
  assert.ok(titheTg, 'Gilded Tithe fires every 30s on richest hero');
  assert.equal(titheTg.targetPlayerId, h2.id, 'Top-gold hero marked');
  assert.equal(titheTg.radius, 3.0, 'Gilded Tithe 3m circle');
  assert.equal(titheTg.maxTtl, 1.6, 'Gilded Tithe 1.6s telegraph');
  assert.equal(titheTg.damage, 78);

  const hpBeforeTithe2 = h2.hp;
  const hpBeforeTitheBot = cobaltBot.hp;
  r.updateGroundTelegraphs(1.65);
  // Split among 2 allies (78 / 2 = 39) * Gilt Exchequer 0.5 = 20 pre-armor (vs ~39 unmitigated or ~78 solo)
  const h2Loss = hpBeforeTithe2 - h2.hp;
  const botLoss = hpBeforeTitheBot - cobaltBot.hp;
  assert.ok(h2Loss >= 14 && h2Loss <= 22, `Gilded Tithe splits evenly + applies Gilt Exchequer -50% (h2Loss=${h2Loss})`);
  assert.ok(botLoss >= 14 && botLoss <= 24, `Body-blocking ally splits Gilded Tithe equally (botLoss=${botLoss})`);

  // Second cast escalates +15% (90 dmg) and solo crimson (no Gilt Exchequer) takes full unsplit ~90
  boss.gildedTitheTimer = 0.02;
  r.updateEnemies(0.05);
  const titheTg2 = Array.from(r.telegraphs.values()).find((t: any) => t.kind === 'gilded_tithe') as any;
  assert.equal(titheTg2.damage, Math.round(78 * 1.15), 'Second Gilded Tithe escalates +15%');

  // Verify Sunken Echo predicates directly
  const echoStates = computeWorldEchoStates(r.tiles.values(), true);
  assert.ok(echoStates.some((e) => e.id === 'gilt_exchequer' && e.active));
  assert.ok(echoStates.some((e) => e.id === 'harbor_breakwater' && e.active));
  assert.equal(getKnockbackResistMultiplier(r.tiles.values(), 'crimson'), 0.2);
  assert.equal(isTeamImmuneToTidalChill(r.tiles.values(), 'crimson'), true);
  assert.equal(getGildedTitheDamageMultiplier(r.tiles.values(), 'cobalt'), 0.5);
  h1.activeBuffs.speed = 0;
  assert.equal(applySlipstreamRespawnEcho(h1, r.tiles.values(), true), true, 'Lighthouse of the Lost respawn haste');
  assert.ok(computeWardstoneSafeTileIds(r.tiles).size >= 1, 'Seawall Obelisk carves Fog safe-corridor');

  room.destroy();
  console.log('PASS 5A-B2: Brinemantle Tidal Edict, Drowned Grasp + interrupt, Gilded Tithe & 4 Sunken Echoes verified.');
}

// 3. Bot Brinemantle reactions: Tidal Edict perpendicular dodge & Gilded Tithe >50% HP body-block
{
  const ctrl = new HeroBotController(() => 0.1); // deterministic < dodgeProb
  const bot = {
    id: 'bot_1',
    team: 'cobalt',
    heroClass: 'garrik',
    hp: 180,
    maxHp: 200,
    x: 0,
    z: 0,
    level: 4,
    gold: 100,
    respawnTimer: 0,
    extracted: false,
    isPlacingTile: false,
    cooldowns: { q: 5, w: 5, e: 5, r: 5 },
    activeBuffs: { speed: 0, damage: 0, shield: 0, chilled: 0, burning: 0 },
  } as unknown as PlayerState;

  const state = createBotHumanizationState();
  const input = makePlayerInput();
  const tidalTg: GroundTelegraphState = {
    id: 'tg_tidal_1',
    ownerId: 'boss_1',
    kind: 'tidal_edict',
    x: 0,
    z: 0,
    radius: 2.0,
    length: 26,
    angle: 0, // wave moves along +Z, so safe dodge is +/-X (PI/2)
    ttl: 1.0,
    maxTtl: 1.4,
    color: '#2dd4bf',
  };
  ctrl.step({
    bot,
    state,
    input,
    decision: { moveTargetX: 0, moveTargetZ: 20, attackTarget: null, wantUpgrade: null },
    telegraphs: [tidalTg],
    isWalkable: () => true,
    dt: 0.05,
  });
  assert.ok(Math.abs(input.moveX) > 0.7, `Bot sidesteps Tidal Edict line wave perpendicularly (moveX=${input.moveX.toFixed(2)})`);

  // Healthy bot (>50% HP) body-blocks ally Gilded Tithe
  const ally = { ...bot, id: 'ally_rich', x: 6, z: 0 } as PlayerState;
  const titheTg: GroundTelegraphState = {
    id: 'gilded_tithe_cobalt_1',
    ownerId: 'boss_1',
    kind: 'gilded_tithe',
    x: 6,
    z: 0,
    radius: 3.0,
    ttl: 1.2,
    maxTtl: 1.6,
    color: '#facc15',
  };
  const healthyInput = makePlayerInput();
  ctrl.step({
    bot,
    state: createBotHumanizationState(),
    input: healthyInput,
    decision: { moveTargetX: -10, moveTargetZ: 0, attackTarget: null, wantUpgrade: null },
    telegraphs: [titheTg],
    allies: [bot, ally],
    isWalkable: () => true,
    dt: 0.05,
  });
  assert.ok(healthyInput.moveX > 0.7, `Healthy bot (>50% HP) moves toward ally Gilded Tithe to split (moveX=${healthyInput.moveX.toFixed(2)})`);

  // Low HP bot (<=50% HP) steps OUT of Gilded Tithe instead of body-blocking
  const lowBot = { ...bot, hp: 90, maxHp: 200, x: 4.5, z: 0 } as PlayerState;
  const lowInput = makePlayerInput();
  ctrl.step({
    bot: lowBot,
    state: createBotHumanizationState(),
    input: lowInput,
    decision: { moveTargetX: 6, moveTargetZ: 0, attackTarget: null, wantUpgrade: null },
    telegraphs: [titheTg],
    allies: [lowBot, ally],
    isWalkable: () => true,
    dt: 0.05,
  });
  assert.ok(lowInput.moveX < 0, `Wounded bot (<=50% HP) dodges OUT of Gilded Tithe (moveX=${lowInput.moveX.toFixed(2)})`);
  console.log('PASS 5A-B3: Bot Tidal Edict dodge & Gilded Tithe >50% HP body-block verified.');
}

console.log('ALL WAVE 5A SUNKEN & BRINEMANTLE TESTS PASSED!');
process.exit(0);
