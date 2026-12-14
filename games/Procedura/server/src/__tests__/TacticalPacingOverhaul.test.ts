import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BALANCE_PATCH_ID,
  BOSS_PATTERN_CONFIG,
  BOT_AI_CONFIG,
  COMBAT_PACING,
  MATCH_DECK_CONFIG,
  SPAWN_AND_LEASH_CONFIG,
} from '../../../shared/balanceConfig.js';
import { HERO_ROSTER } from '../../../shared/heroData.js';
import { MATCH_DECK_SIZE, TILE_WORLD_SIZE } from '../../../shared/protocol.js';
import { drawMatchDeck } from '../../../shared/themedDecks.js';
import {
  HeroBotController,
  createBotHumanizationState,
} from '../ai/HeroBotController.js';
import { DeckSessionManager } from '../DeckSessionManager.js';
import { ENEMY_CONFIGS } from '../game/enemyPackAI.js';
import { AbilityInputHandler } from '../game/inputHandler.js';
import { GameRoom } from '../GameRoom.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('=== Running Tactical Pacing Overhaul, Landmarks & Fair AI Verification (AC1-AC7) ===');

// AC1: Centralized Balance Config & Deliberate Combat Pacing
{
  assert.equal(BALANCE_PATCH_ID, '0.6.2-wave6-pve-tuning', 'AC1: balancePatchId tracks the current balance patch');
  assert.equal(HERO_ROSTER.garrik.maxHp, Math.round(195 * COMBAT_PACING.heroBaseHpMult));
  assert.equal(HERO_ROSTER.garrik.moveSpeed, Number((7.5 * COMBAT_PACING.heroMoveSpeedMult).toFixed(2)));
  assert.equal(HERO_ROSTER.lyra.abilities.lmb.cooldown, Number((0.32 * COMBAT_PACING.heroLmbCooldownMult).toFixed(2)));
  // Patch 0.5.0: mob HP and attack interval are final Tier I numbers; movement still uses the pacing mult
  assert.equal(ENEMY_CONFIGS.goblin.hp, 230);
  assert.equal(ENEMY_CONFIGS.orc.hp, 700);
  assert.equal(ENEMY_CONFIGS.goblin.speed, Number((5.4 * COMBAT_PACING.mobMoveSpeedMult).toFixed(2)));
  assert.equal(ENEMY_CONFIGS.goblin.attackCd, 1.5);
  console.log('PASS AC1: Deliberate Combat Pacing, Durability & Balance Patch ID Verified.');
}

// AC2 & AC3: Strategic 3-Beat Boss Loop, 1.2s Spawn Portal Telegraph & Explicit Leashing
{
  const fakeIo = {
    to: () => ({ emit: () => {} }),
    emit: () => {},
  } as any;
  const room = new GameRoom(fakeIo, 'TEST');
  const anyRoom = room as any;

  // Test Diegetic 1.2s Spawn Portal Telegraph (AC3)
  anyRoom.enemies.clear();
  anyRoom.telegraphs.clear();
  anyRoom.queueSpawnPortal('goblin', 0, 0);
  assert.equal(anyRoom.enemies.size, 0, 'AC3: Mob must NOT materialize instantaneously before portal finishes');
  assert.equal(anyRoom.telegraphs.size, 1, 'AC3: 1.2s spawn_portal telegraph created');
  const portal = Array.from(anyRoom.telegraphs.values())[0] as any;
  assert.equal(portal.kind, 'spawn_portal');
  assert.equal(portal.maxTtl, SPAWN_AND_LEASH_CONFIG.spawnPortalTelegraphSec);

  anyRoom.updateGroundTelegraphs(SPAWN_AND_LEASH_CONFIG.spawnPortalTelegraphSec + 0.05);
  assert.equal(anyRoom.enemies.size, 1, 'AC3: Mob materializes cleanly after 1.2s spawn portal completes');

  // Test Explicit Leashing > 1.2 tile widths (AC3)
  const mob = Array.from(anyRoom.enemies.values())[0] as any;
  mob.homeX = 0;
  mob.homeZ = 0;
  mob.hp = Math.floor(mob.maxHp * 0.5);
  mob.provoked = true;
  mob.x = TILE_WORLD_SIZE * 1.3; // > 1.2 tile widths
  mob.z = 0;

  // Add a dummy player so updateEnemies runs active branch
  anyRoom.players.set('p1', {
    state: {
      id: 'p1',
      name: 'Tester',
      heroClass: 'garrik',
      team: 'crimson',
      x: mob.x + 2,
      z: 0,
      hp: 200,
      maxHp: 200,
      respawnTimer: 0,
      extracted: false,
      isPlacingTile: false,
      armorStacks: 0,
      activeBuffs: { speed: 0, damage: 0, shield: 0, chilled: 0, burning: 0 },
      skillNodes: [],
      skillPoints: 1,
      score: { mobKills: 0, minibossDamage: 0, totalScore: 0 },
    },
    input: {},
  });

  anyRoom.updateEnemies(0.1);
  assert.equal(mob.leashing, true, 'AC3: Over-pulled mob enters visible LEASHING state instead of vanishing');
  assert.equal(mob.state, 'return');
  assert.equal(anyRoom.enemies.has(mob.id), true, 'AC3: Mob does not despawn');

  // Damage immunity while leashing
  const hpBeforeHit = mob.hp;
  anyRoom.damageEnemy(mob, 50, anyRoom.players.get('p1').state, false);
  assert.equal(mob.hp, hpBeforeHit, 'AC3: Leashing mob is immune to damage until it arrives home');

  // Arriving home heals to full and clears leashing
  mob.x = 0.5;
  mob.z = 0;
  anyRoom.updateEnemies(0.1);
  assert.equal(mob.leashing, false, 'AC3: Leashing ends on arrival home');
  assert.equal(mob.hp, mob.maxHp, 'AC3: Mob heals to full upon arriving home');

  // Test Boss 3-Beat Telegraph Loop (AC2)
  anyRoom.enemies.clear();
  anyRoom.telegraphs.clear();
  // Last argument: already through its arrival portal, so the pattern can start at once
  anyRoom.spawnEnemy('miniboss_ogre', 0, 0, null, undefined, true);
  const boss = Array.from(anyRoom.enemies.values())[0] as any;
  boss.isBoss = true;
  boss.provoked = true;
  boss.attackCooldown = 0;
  anyRoom.players.get('p1').state.x = 3.5;
  anyRoom.players.get('p1').state.z = 0;

  // Beat 1: Sweeping Cleave (1.1s cone)
  anyRoom.updateEnemies(0.05);
  const beat1Tg = Array.from(anyRoom.telegraphs.values()).find((t: any) => t.kind === 'boss_cleave') as any;
  assert.ok(beat1Tg, 'AC2: Boss Beat 1 launches boss_cleave cone telegraph');
  assert.equal(beat1Tg.maxTtl, BOSS_PATTERN_CONFIG.cleaveWindupSec);

  // Resolve Beat 1 & advance cooldown -> Beat 2: Seismic Ring (1.3s ring w/ inner safe pocket)
  anyRoom.updateGroundTelegraphs(BOSS_PATTERN_CONFIG.cleaveWindupSec + 0.05);
  boss.attackCooldown = 0;
  anyRoom.updateEnemies(0.05);
  const beat2Tg = Array.from(anyRoom.telegraphs.values()).find((t: any) => t.kind === 'boss_seismic_ring') as any;
  assert.ok(beat2Tg, 'AC2: Boss Beat 2 launches boss_seismic_ring telegraph');
  assert.equal(beat2Tg.maxTtl, BOSS_PATTERN_CONFIG.seismicWindupSec);
  assert.ok((beat2Tg.innerRadius ?? 0) > 0, 'AC2: Seismic ring exposes an inner safe pocket');

  // Resolve Beat 2 -> Beat 3: 2.0s Vulnerable Window (+20% damage taken)
  anyRoom.updateGroundTelegraphs(BOSS_PATTERN_CONFIG.seismicWindupSec + 0.05);
  assert.equal(boss.vulnerable, true, 'AC2: Boss enters 2.0s Vulnerable recovery window after Beat 2');
  const bossHpBefore = boss.hp;
  anyRoom.damageEnemy(boss, 100, anyRoom.players.get('p1').state, false);
  assert.equal(bossHpBefore - boss.hp, Math.round(100 * COMBAT_PACING.vulnerableDamageMult), 'AC2: Vulnerable boss takes +20% damage');

  if (anyRoom.tickInterval) clearInterval(anyRoom.tickInterval);
  console.log('PASS AC2 & AC3: 3-Beat Boss Loop, 1.2s Spawn Portals & Explicit Leashing Verified.');
}

// AC5: Curated 18-Tile Match Deck with 3-4 Guaranteed Landmarks
{
  assert.equal(MATCH_DECK_SIZE, 18, 'AC5: MATCH_DECK_SIZE is 18');
  const mgr = new DeckSessionManager();
  mgr.lockDeck('emerald_weald', 4242);
  assert.equal(mgr.getTotalCount(), 18, 'AC5: DeckSessionManager reports 18-card match deck');
  assert.equal(mgr.getRemainingCount(), 18, 'AC5: Fresh locked deck has 18 cards');

  for (const theme of ['emerald_weald', 'ironpeak_delve', 'sunken_empire'] as const) {
    const deck = drawMatchDeck(theme, 1337);
    assert.equal(deck.length, MATCH_DECK_CONFIG.curatedDeckSize, `AC5: ${theme} draws 18 cards`);
    const landmarks = deck.filter((c) => c.tier === 'landmark').length;
    assert.ok(landmarks >= 3 && landmarks <= 4, `AC5: ${theme} has 3-4 guaranteed landmarks (got ${landmarks})`);
  }
  console.log('PASS AC5: Curated 18-Tile Match Deck & Landmark Guarantees Verified.');
}

// AC6: Humanized PvP AI Bot Controller
{
  let seed = 0.5;
  const controller = new HeroBotController(() => {
    seed = (seed + 0.37) % 1;
    return seed;
  });
  const state = createBotHumanizationState();
  const input: any = {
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
  const bot: any = {
    id: 'bot1',
    heroClass: 'lyra',
    x: 0,
    z: 0,
    hp: 150,
    maxHp: 150,
    level: 5,
    cooldowns: { lmb: 0, q: 0, w: 0, e: 0, r: 0 },
  };
  const decision = {
    moveTargetX: 5,
    moveTargetZ: 0,
    attackTarget: { x: 6, z: 0, dist: 6, useUltimate: true },
    wantUpgrade: null,
  };

  // First tick on new target: reaction buffer blocks immediate firing
  controller.step({ bot, state, input, decision, telegraphs: [], isWalkable: () => true, dt: 0.05 });
  assert.ok(state.reactionTimer >= BOT_AI_CONFIG.reactionMinSec - 0.06, 'AC6: Reaction buffer applied on target switch');
  assert.equal(input.primaryAttack, false, 'AC6: Bot does not fire frame-0 during reaction delay');

  // After reaction buffer elapses, bot fires & casts at most ONE ability, then enters 0.9-1.4s ability gap
  controller.step({ bot, state, input, decision, telegraphs: [], isWalkable: () => true, dt: 0.5 });
  assert.equal(input.primaryAttack, true, 'AC6: Bot attacks after human reaction delay');
  const castsFirstTick = [input.abilityQ, input.abilityW, input.abilityE, input.abilityR].filter(Boolean).length;
  assert.equal(castsFirstTick, 1, 'AC6: Bot casts at most 1 ability per tick (no instant Q->W->R dump)');
  assert.ok(state.abilityGapTimer >= BOT_AI_CONFIG.abilityGapMinSec, 'AC6: Ability pacing gap enforced');

  // Next tick 0.2s later: ability gap prevents follow-up cast
  controller.step({ bot, state, input, decision, telegraphs: [], isWalkable: () => true, dt: 0.2 });
  const castsDuringGap = [input.abilityQ, input.abilityW, input.abilityE, input.abilityR].filter(Boolean).length;
  assert.equal(castsDuringGap, 0, 'AC6: No consecutive ability casts during 0.9-1.4s pacing gap');
  console.log('PASS AC6: Humanized Bot Reaction Delay, Aim Jitter & Ability Pacing Verified.');
}

// AC7: Lobby Copy Fix ("Trick 1" / "Trick 2", zero "Party Trick" references)
{
  const mainTsPath = path.resolve(__dirname, '../../../client/src/main.ts');
  const mainSrc = fs.readFileSync(mainTsPath, 'utf8');
  assert.equal(mainSrc.includes('Party Trick'), false, 'AC7: Zero Party Trick references in client/src/main.ts');
  assert.equal(mainSrc.includes("'Trick 1'"), true, 'AC7: Trick 1 label present in client/src/main.ts');
  assert.equal(mainSrc.includes("'Trick 2'"), true, 'AC7: Trick 2 label present in client/src/main.ts');
  console.log('PASS AC7: Lobby UI Copy ("Trick 1" & "Trick 2") Verified.');
}

// AC8: Fungalina arrows disappear immediately on enemy contact & damage; bottom level-up popup removed
{
  const fakeIo = { to: () => ({ emit: () => {} }), emit: () => {} } as any;
  const room = new GameRoom(fakeIo, 'ARRW');
  const r = room as any;
  try {
    room.addPlayer({ id: 'lyra1', join: () => {}, emit: () => {}, data: {} } as any);
    room.handleLobbyUpdate('lyra1', { team: 'crimson', heroClass: 'lyra', ready: true });
    r.phase = 'playing';
    r.enemies.clear();
    r.projectiles.clear();

    const p = r.players.get('lyra1').state;
    // Place on Crimson Buffer tile (-1, -2) -> world (-TILE_WORLD_SIZE, -2 * TILE_WORLD_SIZE) with obstacles cleared for deterministic arrow check
    const redBuf = r.tiles.get('-1,-2');
    if (redBuf) redBuf.obstacles = [];
    const bufX = -TILE_WORLD_SIZE;
    const bufZ = -2 * TILE_WORLD_SIZE;
    p.x = bufX;
    p.z = bufZ;
    p.aimAngle = 0;
    p.cooldowns.lmb = 0;
    // Two enemies lined up along +Z (aimAngle = 0 -> sin=0, cos=1)
    r.spawnEnemy('goblin', bufX, bufZ + 3.0);
    r.spawnEnemy('goblin', bufX, bufZ + 6.0);
    const [e1, e2] = Array.from(r.enemies.values()) as any[];
    e1.spawnTimer = 0;
    e1.state = 'idle';
    e2.spawnTimer = 0;
    e2.state = 'idle';
    const hp1Before = e1.hp;
    const hp2Before = e2.hp;

    AbilityInputHandler.evaluateCombatInput(
      p,
      {
        moveX: 0,
        moveZ: 0,
        aimAngle: 0,
        aimWorldX: bufX,
        aimWorldZ: bufZ + 5.0,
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

    assert.equal(r.projectiles.size, 1, 'Fungalina fires 1 arrow');
    const arrow = Array.from(r.projectiles.values())[0] as any;
    assert.equal(arrow.kind, 'arrow');
    assert.equal(arrow.pierceLeft, 1, 'Fungalina standard arrow has pierceLeft = 1');

    for (let i = 0; i < 6; i++) r.updateProjectiles(0.05);
    assert.ok(
      e1.hp < hp1Before,
      `First enemy takes arrow damage (e1.hp=${e1.hp}/${hp1Before}, projSize=${r.projectiles.size}, arrow=(${arrow.x.toFixed(2)},${arrow.z.toFixed(2)}), walkable=${r.isPointWalkable(6.0, 2.0, 0.2)}, tiles=${Array.from(r.tiles.keys()).join(',')})`
    );
    assert.equal(r.projectiles.size, 0, 'Fungalina arrow disappears immediately upon enemy hit');
    assert.equal(e2.hp, hp2Before, 'Enemy behind is not pierced after arrow disappears');
  } finally {
    if (r.tickInterval) clearInterval(r.tickInterval);
  }

  const indexHtml = fs.readFileSync(path.resolve(__dirname, '../../../client/index.html'), 'utf8');
  const mainSrc = fs.readFileSync(path.resolve(__dirname, '../../../client/src/main.ts'), 'utf8');
  assert.equal(indexHtml.includes('talent-banner-container'), false, 'Bottom pick-1/pick-2 popup removed from HTML');
  assert.equal(mainSrc.includes('renderTalentBanner'), false, 'renderTalentBanner removed from main.ts');
  assert.equal(mainSrc.includes('learnNextSkill'), false, 'Quick-learn [1]/[2] bypass removed from main.ts');
  console.log('PASS AC8: Fungalina Arrow Disappearance on Hit & Bottom Level-Up Modal Removal Verified.');
}

console.log('ALL TACTICAL PACING OVERHAUL TESTS PASSED!');
process.exit(0);
