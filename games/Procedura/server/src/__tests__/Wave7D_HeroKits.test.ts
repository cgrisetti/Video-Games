import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import {
  HERO_ROSTER,
  type HeroId,
  type ObjectiveState,
  type PlayerInputState,
  type PlayerState,
} from '../../../shared/protocol.js';
import { SKILL_TREES } from '../../../shared/skillTrees.js';
import { AbilityInputHandler, type CombatContext } from '../game/inputHandler.js';
import type { EnemyLike } from '../game/playerPhysics.js';
import { setPvpDamageEnabled } from '../game/teamRules.js';
import { VAELEN_CONFIG, castVaelenCinderNova, castVaelenCoolingSalve, castVaelenFirebolt } from '../game/heroes/vaelen.js';
import {
  BEDPANIA_CONFIG,
  castBedpaniaStarchyBandageWrap,
  computeEmergencyWardHealRate,
} from '../game/heroes/bedpania.js';
import {
  REGINALD_CONFIG,
  castReginaldBaggageClaim,
  castReginaldExcessBaggage,
} from '../game/heroes/reginald.js';
import {
  BARNABY_CONFIG,
  castBarnabyHostileTakeover,
  fireBarnabyInternVolley,
} from '../game/heroes/barnaby.js';
import {
  SNEAKSWORTH_CONFIG,
  castSneaksworthCurtainCall,
  castSneaksworthShadowLunge,
  castSneaksworthSmokeAndSpurs,
} from '../game/heroes/sneaksworth.js';
import { HeroBotController, createBotHumanizationState } from '../ai/HeroBotController.js';
import type { BotActionDecision } from '../game/botStrategy.js';
import {
  HeroAimPreview,
  clampAimTarget,
  resolveAimPreviewSpec,
} from '../../../client/src/entities/HeroAimPreview.js';

function blankInput(overrides: Partial<PlayerInputState> = {}): PlayerInputState {
  return {
    moveX: 0,
    moveZ: 0,
    aimAngle: 0,
    aimWorldX: 0,
    aimWorldZ: 5,
    primaryAttack: false,
    abilityQ: false,
    abilityW: false,
    abilityE: false,
    abilityR: false,
    interact: false,
    ...overrides,
  };
}

function makeHero(
  id: string,
  heroClass: HeroId,
  team: 'crimson' | 'cobalt',
  overrides: Partial<PlayerState> = {}
): PlayerState {
  const meta = HERO_ROSTER[heroClass];
  return {
    id,
    name: meta.name,
    heroClass,
    ready: true,
    connected: true,
    slotIndex: 0,
    team,
    kills: 0,
    deaths: 0,
    hasBounty: false,
    hasBoardingPass: false,
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    aimAngle: 0,
    animState: 'idle',
    isPlacingTile: false,
    hp: meta.maxHp,
    maxHp: meta.maxHp,
    armorStacks: 0,
    level: 5,
    xp: 0,
    xpToNext: 100,
    gold: 0,
    bankedScore: 0,
    moveSpeed: meta.moveSpeed,
    attackDamage: meta.baseDamage,
    respawnTimer: 0,
    cooldowns: { lmb: 0, q: 0, w: 0, e: 0, r: 0 },
    activeBuffs: { speed: 0, damage: 0, shield: 0, chilled: 0, burning: 0 },
    skillNodes: [],
    skillPoints: 0,
    upgrades: { damageTier: 0, maxHpTier: 0, speedTier: 0 },
    cards: [],
    pendingDraft: null,
    extracted: false,
    extractionOrder: 0,
    currentKillStreak: 0,
    score: {
      mobKills: 0,
      killStreakBest: 0,
      spawnerKills: 0,
      farmingScore: 0,
      tilesExplored: 0,
      levelsGained: 0,
      minibossDamage: 0,
      minibossKillBonus: 0,
      bossHunterScore: 0,
      sabotagePlays: 0,
      sabotagedCount: 0,
      sabotageScore: 0,
      extractionBonus: 0,
      totalScore: 0,
    },
    ...overrides,
  };
}

function makeEnemy(id: string, x: number, z: number, overrides: Partial<EnemyLike> = {}): EnemyLike {
  return {
    id,
    x,
    z,
    hp: 400,
    scale: 1,
    state: 'chase',
    stunTimer: 0,
    slowTimer: 0,
    ...overrides,
  };
}

interface RecordedCalls {
  projectiles: Array<Parameters<CombatContext['spawnProjectile']>[0]>;
  visuals: Array<{ kind: string; x: number; z: number; aimAngle: number; radius: number }>;
  telegraphs: Array<Parameters<CombatContext['spawnTelegraph']>[0]>;
  obstacles: Array<{ wx: number; wz: number; kind: string; radius: number; durationMs: number }>;
  blasts: Array<Parameters<NonNullable<CombatContext['scheduleBlast']>>[0]>;
  interruptCalls: Array<{ cx: number; cz: number; radius: number }>;
  backstabDamage: number;
}

function makeCtx(
  enemies: EnemyLike[],
  otherPlayers: PlayerState[] = [],
  extras: {
    spawners?: Array<{ id: string; x: number; z: number; hp: number }>;
    banners?: Array<{ tileId: string; x: number; z: number; hp: number; owner: 'neutral' | 'crimson' | 'cobalt' }>;
    objective?: ObjectiveState | null;
    isWalkable?: (wx: number, wz: number, radius?: number) => boolean;
  } = {}
): { ctx: CombatContext; calls: RecordedCalls } {
  const calls: RecordedCalls = {
    projectiles: [],
    visuals: [],
    telegraphs: [],
    obstacles: [],
    blasts: [],
    interruptCalls: [],
    backstabDamage: 0,
  };

  const ctx: CombatContext = {
    enemies,
    spawners: extras.spawners ?? [],
    banners: extras.banners ?? [],
    objective: extras.objective ?? null,
    otherPlayers,
    isWalkable: extras.isWalkable ?? (() => true),
    damageEnemy: (en, amount) => {
      en.hp -= amount;
    },
    damageSpawner: (sp, amount) => {
      sp.hp -= amount;
    },
    damageHero: (victim, amount) => {
      victim.hp -= amount;
      if (victim.hp <= 0) victim.respawnTimer = 10;
    },
    spawnProjectile: (opts) => {
      calls.projectiles.push(opts);
    },
    spawnVisualEffect: (_ownerId, kind, x, z, aimAngle, radius) => {
      calls.visuals.push({ kind, x, z, aimAngle, radius });
    },
    spawnTelegraph: (opts) => {
      calls.telegraphs.push(opts);
    },
    placeTemporaryObstacle: (wx, wz, kind, radius, durationMs) => {
      calls.obstacles.push({ wx, wz, kind, radius, durationMs });
    },
    scheduleBlast: (opts) => {
      calls.blasts.push(opts);
    },
    interruptBossChanneling: (_attacker, cx, cz, radius) => {
      calls.interruptCalls.push({ cx, cz, radius });
      return true;
    },
    pushFloatingEvent: () => undefined,
    emitSoundEvent: () => undefined,
    setPlayerAnimLock: () => undefined,
    onSneaksworthBackstab: (_id, dmg) => {
      calls.backstabDamage += dmg;
    },
  };

  return { ctx, calls };
}

// =========================================================================
// 1. Barney (garrik): Q boss interrupt + PvP root/KB, R PvP root, W 0.35m stagger
// =========================================================================
{
  setPvpDamageEnabled(true);
  try {
    const barney = makeHero('gar1', 'garrik', 'crimson', { aimAngle: 0 });
    const boss = makeEnemy('boss1', 0, 4, { hp: 2000, isBoss: true, channeling: true });
    const rival = makeHero('riv1', 'vaelen', 'cobalt', { x: 0, z: 5, hp: 200 });
    const { ctx, calls } = makeCtx([boss], [rival]);

    AbilityInputHandler.evaluateCombatInput(barney, blankInput({ abilityQ: true }), { value: false }, ctx);
    assert.ok(calls.interruptCalls.length >= 1, 'Barney Q calls interruptBossChanneling on impact');
    assert.equal(boss.channeling, false, 'Barney Q clears channeling on impacted boss');
    assert.ok((rival.rootTimer ?? 0) >= 0.5, 'Barney Q applies 0.5s PvP root/interrupt');
    assert.ok(Math.abs(rival.z - (5 + 1.8)) < 0.05, `Barney Q applies 1.8m knockback (z=${rival.z})`);

    // R Earthquake Slam applies 1.1s PvP root in addition to dmg/chill
    const barneyR = makeHero('gar2', 'garrik', 'crimson', { level: 5 });
    const rivalR = makeHero('riv2', 'vaelen', 'cobalt', { x: 2, z: 2, hp: 300 });
    const { ctx: rCtx } = makeCtx([], [rivalR]);
    AbilityInputHandler.evaluateCombatInput(barneyR, blankInput({ abilityR: true }), { value: false }, rCtx);
    assert.ok((rivalR.rootTimer ?? 0) >= 1.1, 'Barney R applies 1.1s PvP rootTimer');
    assert.ok(rivalR.activeBuffs.chilled >= 1.5, 'Barney R applies chill to rival heroes');

    // W Unburdened Cleave: default 0.35m stagger vs Big Hug -1.5m pull
    const barneyW = makeHero('gar3', 'garrik', 'crimson', { aimAngle: 0 });
    const mobStagger = makeEnemy('m_stg', 0, 2.5);
    const { ctx: wCtx } = makeCtx([mobStagger]);
    AbilityInputHandler.evaluateCombatInput(barneyW, blankInput({ abilityW: true }), { value: false }, wCtx);
    assert.ok(Math.abs(mobStagger.z - 2.85) < 0.02, `Default W cleave stagger is 0.35m (z=${mobStagger.z})`);

    const barneyHug = makeHero('gar4', 'garrik', 'crimson', { aimAngle: 0, skillNodes: ['garrik_A5a'] });
    const mobPull = makeEnemy('m_pull', 0, 3.5);
    const { ctx: hugCtx } = makeCtx([mobPull]);
    AbilityInputHandler.evaluateCombatInput(barneyHug, blankInput({ abilityW: true }), { value: false }, hugCtx);
    assert.ok(Math.abs(mobPull.z - 2.0) < 0.02, `Big Hug keeps -1.5m pull (z=${mobPull.z})`);
  } finally {
    setPvpDamageEnabled(false);
  }
  console.log('PASS 1: Barney Q/W/R alignments');
}

// =========================================================================
// 2. Fungalina (lyra): W dash dir, Bot kiting vault, Q PvP root, R 0.55s TTL
// =========================================================================
{
  // Moving left (-1, 0): Vault Dash dashes -X while aim stays +Z (aimAngle = 0)
  const lyraMove = makeHero('lyr1', 'lyra', 'crimson', { x: 0, z: 0, aimAngle: 0 });
  const { ctx: mCtx } = makeCtx([]);
  AbilityInputHandler.evaluateCombatInput(
    lyraMove,
    blankInput({ abilityW: true, moveX: -1, moveZ: 0, aimAngle: 0 }),
    { value: false },
    mCtx
  );
  assert.ok(lyraMove.x < -4.0 && Math.abs(lyraMove.z) < 0.1, `Lyra W dashes along movement input vector (${lyraMove.x}, ${lyraMove.z})`);

  // Stationary (0, 0): Vault Dash dashes in aim direction (aimAngle = 0 -> +Z, per shared/heroData.ts:337)
  const lyraStill = makeHero('lyr2', 'lyra', 'crimson', { x: 0, z: 0, aimAngle: 0 });
  AbilityInputHandler.evaluateCombatInput(
    lyraStill,
    blankInput({ abilityW: true, moveX: 0, moveZ: 0, aimAngle: 0 }),
    { value: false },
    mCtx
  );
  assert.ok(lyraStill.z > 4.0 && Math.abs(lyraStill.x) < 0.1, `Stationary Lyra W dashes in aim direction (${lyraStill.x}, ${lyraStill.z})`);

  // HeroBotController: Fungalina bots vault away when atk.dist < desiredDist (9.0m)
  const ctl = new HeroBotController(() => 0.5);
  const lyraBot = makeHero('lyr_bot', 'lyra', 'crimson', { x: 0, z: 0, level: 4 });
  const stateClose = createBotHumanizationState();
  const inClose = blankInput();
  const closeDecision: BotActionDecision = {
    moveTargetX: 0,
    moveTargetZ: 5,
    attackTarget: { x: 0, z: 5, dist: 5.0, useUltimate: false },
    wantUpgrade: null,
  };
  for (let i = 0; i < 10 && !inClose.abilityW; i++) {
    ctl.step({ bot: lyraBot, state: stateClose, input: inClose, decision: closeDecision, telegraphs: [], isWalkable: () => true, dt: 0.06 });
  }
  assert.equal(inClose.abilityW, true, 'Fungalina bot casts W when atk.dist < desiredDist');
  assert.ok(inClose.moveZ < -0.5, `Fungalina bot vaults away from close threat (moveZ=${inClose.moveZ})`);
  assert.ok(Math.abs(inClose.aimAngle) < 0.3, 'Fungalina bot keeps aim toward target while vaulting away');

  // Far threat (atk.dist >= desiredDist 9.0m): bot should NOT burn W
  const lyraFar = makeHero('lyr_bot2', 'lyra', 'crimson', { x: 0, z: 0, level: 4 });
  const stateFar = createBotHumanizationState();
  const inFar = blankInput();
  const farDecision: BotActionDecision = {
    moveTargetX: 0,
    moveTargetZ: 11,
    attackTarget: { x: 0, z: 11, dist: 11.0, useUltimate: false },
    wantUpgrade: null,
  };
  for (let i = 0; i < 10; i++) {
    ctl.step({ bot: lyraFar, state: stateFar, input: inFar, decision: farDecision, telegraphs: [], isWalkable: () => true, dt: 0.06 });
    if (inFar.abilityQ) lyraFar.cooldowns.q = 5;
  }
  assert.equal(inFar.abilityW, false, 'Fungalina bot does not burn W when atk.dist >= desiredDist');

  // Q PvP rootTimer 1.4s & R TTL 0.55s
  setPvpDamageEnabled(true);
  try {
    const lyraQR = makeHero('lyr3', 'lyra', 'crimson', { level: 5 });
    const rival = makeHero('riv_lyra', 'garrik', 'cobalt', { x: 0, z: 5, hp: 300 });
    const { ctx: qrCtx, calls: qrCalls } = makeCtx([], [rival]);
    AbilityInputHandler.evaluateCombatInput(
      lyraQR,
      blankInput({ abilityQ: true, aimWorldX: 0, aimWorldZ: 5 }),
      { value: false },
      qrCtx
    );
    assert.ok((rival.rootTimer ?? 0) >= 1.4, 'Lyra Q applies 1.4s PvP rootTimer');

    AbilityInputHandler.evaluateCombatInput(
      lyraQR,
      blankInput({ abilityR: true, aimWorldX: 0, aimWorldZ: 10 }),
      { value: false },
      qrCtx
    );
    const markProj = qrCalls.projectiles.find((p) => p.kind === 'hunters_mark');
    assert.ok(markProj, 'Lyra R spawns hunters_mark');
    assert.equal(markProj!.ttl, 0.55, 'Lyra R TTL clamped to 0.55s (~16.5m)');
  } finally {
    setPvpDamageEnabled(false);
  }
  console.log('PASS 2: Fungalina W dash, bot kiting, Q root, R TTL');
}

// =========================================================================
// 3. Abuelo (vaelen): Q 2.0m peel + PvP burnTimer, E cleanses Chill, LMB critChance
// =========================================================================
{
  setPvpDamageEnabled(true);
  try {
    const vaelen = makeHero('vae1', 'vaelen', 'crimson', {
      x: 0,
      z: 0,
      selfBurnStacks: 2,
      selfBurnTimer: 3.0,
    });
    vaelen.activeBuffs.chilled = 2.5;
    const diverMob = makeEnemy('m_dive', 0, 1.5);
    const rival = makeHero('riv_vae', 'garrik', 'cobalt', { x: 2.0, z: 0, hp: 300 });
    const { ctx, calls } = makeCtx([diverMob], [rival]);

    castVaelenCinderNova(vaelen, 1.0, 0, ctx);
    assert.ok(Math.abs(diverMob.z - 3.5) < 0.05, `Cinder Nova applies 2.0m anti-dive peel (z=${diverMob.z})`);
    assert.ok(
      rival.activeBuffs.burning >= VAELEN_CONFIG.fireboltBurnDuration - 0.05,
      'Cinder Nova applies burnTimer to rival heroes'
    );

    castVaelenCoolingSalve(vaelen, ctx);
    assert.equal(vaelen.selfBurnStacks, 0, 'Cooling Salve cleanses Self-Burn');
    assert.equal(vaelen.activeBuffs.chilled, 0, 'Cooling Salve cleanses Chill consistently');

    // LMB Firebolt passes critChance (including empowered +0.12 bonus)
    const vaelenLmb = makeHero('vae2', 'vaelen', 'crimson');
    AbilityInputHandler.evaluateCombatInput(
      vaelenLmb,
      blankInput({ primaryAttack: true }),
      { value: true },
      ctx
    );
    const fb = calls.projectiles.find((p) => p.kind === 'fireball');
    assert.ok(fb && Math.abs((fb.critChance ?? 0) - 0.27) < 1e-6, `Firebolt passes critChance (${fb?.critChance})`);

    // Direct castVaelenFirebolt still works with default critChance
    castVaelenFirebolt(vaelenLmb, VAELEN_CONFIG.fireboltDamage, ctx);
    const fbDefault = calls.projectiles[calls.projectiles.length - 1];
    assert.ok(Math.abs((fbDefault.critChance ?? 0) - 0.15) < 1e-6, 'Default Firebolt critChance is 0.15');
  } finally {
    setPvpDamageEnabled(false);
  }
  console.log('PASS 3: Abuelo Q peel/PvP burn, E chill cleanse, LMB critChance');
}

// =========================================================================
// 4. Brrr-gitta (mirella): R cast_blizzard, Q 0.9s PvP root, W 5.5s duration
// =========================================================================
{
  setPvpDamageEnabled(true);
  try {
    const mirella = makeHero('mir1', 'mirella', 'crimson', { level: 5, skillNodes: ['mirella_B5b'] });
    const animLocks: string[] = [];
    const rival = makeHero('riv_mir', 'garrik', 'cobalt', { x: 0, z: 3.0, hp: 300 });
    const { ctx, calls } = makeCtx([], [rival]);
    ctx.setPlayerAnimLock = (_id, anim) => {
      mirella.animState = anim;
      animLocks.push(anim);
    };

    AbilityInputHandler.evaluateCombatInput(mirella, blankInput({ abilityQ: true }), { value: false }, ctx);
    assert.ok((rival.rootTimer ?? 0) >= 0.9, 'Brrr-gitta Q applies 0.9s PvP rootTimer');

    AbilityInputHandler.evaluateCombatInput(
      mirella,
      blankInput({ abilityW: true, aimWorldX: 0, aimWorldZ: 5 }),
      { value: false },
      ctx
    );
    assert.equal(calls.obstacles[0]?.durationMs, 5500, 'Glacial Pillar duration shortened to 5.5s (5500ms)');
    assert.equal(calls.blasts[0]?.delaySec, 5.5, 'Avalanche detonates at 5.5s inside live skirmishes');

    AbilityInputHandler.evaluateCombatInput(
      mirella,
      blankInput({ abilityR: true, aimWorldX: 0, aimWorldZ: 5 }),
      { value: false },
      ctx
    );
    assert.equal(mirella.animState, 'cast_blizzard', "Brrr-gitta R sets 'cast_blizzard' anim lock");
    assert.ok(animLocks.includes('cast_blizzard'));
  } finally {
    setPvpDamageEnabled(false);
  }
  console.log('PASS 4: Brrr-gitta R cast_blizzard, Q PvP root, W 5.5s');
}

// =========================================================================
// 5. Bedpania: W 3.2m ally-snap tolerance + computeEmergencyWardHealRate
// =========================================================================
{
  assert.equal(BEDPANIA_CONFIG.bandageRadius, 3.2, 'Bandage Wrap radius widened to 3.2m');
  const bed = makeHero('bed1', 'bedpania', 'crimson', { x: 0, z: 0 });
  // Ally at x=3.1 from cursor (0, 6) -> outside old 2.5+0.55=3.05m, inside new 3.2+0.55=3.75m
  const ally = makeHero('ally_bed', 'garrik', 'crimson', { x: 3.1, z: 6.0 });
  const { ctx } = makeCtx([], [ally]);
  const res = castBedpaniaStarchyBandageWrap(
    bed,
    blankInput({ abilityW: true, aimWorldX: 0, aimWorldZ: 6.0 }),
    1.0,
    0,
    ctx
  );
  assert.equal(res.wrappedCount, 1);
  assert.equal(ally.shieldHp, 90, 'Widened 3.2m snap wraps ally at 3.1m offset');
  assert.equal(bed.shieldHp ?? 0, 0, 'Does not fall back to self when ally is within 3.2m tolerance');

  assert.equal(computeEmergencyWardHealRate(1, 0), 35);
  assert.ok(Math.abs(computeEmergencyWardHealRate(6, 2) - 35 * (1 + 0.06 * 5)) < 1e-9);
  console.log('PASS 5: Bedpania 3.2m snap & computeEmergencyWardHealRate');
}

// =========================================================================
// 6. Reginald: W interruptBossChanneling, Q swept dash, waddle >= 2, HUD copy
// =========================================================================
{
  const reg = makeHero('reg1', 'reginald', 'crimson', { x: 0, z: 0, aimAngle: 0 });
  const boss = makeEnemy('boss_reg', 0, 5, { hp: 1000, isBoss: true, channeling: true });
  // Wall at z >= 4.0 stops swept dash cleanly
  const { ctx: dashCtx } = makeCtx([boss], [], {
    isWalkable: (_wx, wz) => wz < 4.0,
  });
  castReginaldBaggageClaim(reg, 1.0, 0, dashCtx);
  assert.ok(reg.z > 3.0 && reg.z < 4.0, `Q Baggage Claim swept dash stops cleanly before wall (z=${reg.z})`);

  const bossW = makeEnemy('boss_reg_w', 0, 5, { hp: 1000, isBoss: true, channeling: true });
  const { ctx: wCtx, calls: wCalls } = makeCtx([bossW]);
  castReginaldExcessBaggage(reg, blankInput({ aimWorldX: 0, aimWorldZ: 5 }), 1.0, 0, wCtx);
  assert.equal(wCalls.interruptCalls.length, 1, 'W Excess Baggage Toss calls ctx.interruptBossChanneling');
  assert.equal(wCalls.interruptCalls[0].radius, REGINALD_CONFIG.valiseRadius);

  // ReginaldAnimationController triggers luggage_waddle at >= 2 Hoard stacks
  const regCtrlModPath = '../../../client/src/three/ReginaldAnimationController.js';
  const { ReginaldAnimationController } = (await import(regCtrlModPath)) as {
    ReginaldAnimationController: new (bundle: unknown, rig: unknown) => {
      resolveState: (input: {
        animState: PlayerState['animState'];
        vx: number;
        vz: number;
        hp: number;
        respawnTimer: number;
        hoardStacks?: number;
      }) => string;
    };
  };
  const mockModelRoot = new THREE.Group();
  const hipsBone = new THREE.Bone();
  hipsBone.name = 'mixamorig:Hips';
  mockModelRoot.add(hipsBone);
  const mockBundle = {
    root: new THREE.Group(),
    modelRoot: mockModelRoot,
    isRigged: true,
    boneCount: 1,
    animationMode: 'procedural',
    bones: { hips: hipsBone },
    allBones: [hipsBone],
    animations: [],
  };
  const mockRig = { updateVfx: () => undefined };
  const ctrl = new ReginaldAnimationController(mockBundle, mockRig);

  const mkSync = (hoardStacks: number) => ({
    animState: 'run' as const,
    vx: 3.0,
    vz: 0,
    hp: 215,
    respawnTimer: 0,
    hoardStacks,
  });
  assert.equal(ctrl.resolveState(mkSync(1)), 'run', '1 Hoard stack stays in normal run');
  assert.equal(ctrl.resolveState(mkSync(2)), 'luggage_waddle', '2+ Hoard stacks (500g+) trigger luggage_waddle');
  assert.equal(ctrl.resolveState(mkSync(4)), 'luggage_waddle', '4 Hoard stacks trigger luggage_waddle');

  // Verify client/src/main.ts updated HUD text & teamRoster FoW support
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const mainTsPath = path.resolve(__dirname, '../../../client/src/main.ts');
  const mainTs = fs.readFileSync(mainTsPath, 'utf8');
  assert.ok(mainTs.includes('250g/stack'), 'main.ts Reginald Hoard copy updated to 250g/stack');
  assert.ok(mainTs.includes('/4 (+${hoard * 6}% Armor'), 'main.ts Reginald Hoard copy updated to 4 max & +6% Armor');
  assert.ok(mainTs.includes('snapshot.teamRoster'), 'main.ts reads snapshot.teamRoster cleanly under FoW');
  console.log('PASS 6: Reginald W interrupt, Q swept dash, waddle >=2, HUD copy');
}

// =========================================================================
// 7. Barnaby: Bot internGrievanceStacks/auditStrikeTimer, Intern structures, R exempt
// =========================================================================
{
  const ctl = new HeroBotController(() => 0.5);

  // Case A: Active auditStrikeTimer > 0 prioritizes W even if target is outside wRange (9.5m > 8.5m)
  const barnStrike = makeHero('bar_bot1', 'barnaby', 'crimson', { auditStrikeTimer: 2.5 });
  const stStrike = createBotHumanizationState();
  const inStrike = blankInput();
  for (let i = 0; i < 10 && !inStrike.abilityW; i++) {
    ctl.step({
      bot: barnStrike,
      state: stStrike,
      input: inStrike,
      decision: {
        moveTargetX: 0,
        moveTargetZ: 9.5,
        attackTarget: { x: 0, z: 9.5, dist: 9.5, useUltimate: false },
        wantUpgrade: null,
      },
      telegraphs: [],
      isWalkable: () => true,
      dt: 0.06,
    });
  }
  assert.equal(inStrike.abilityW, true, 'Barnaby bot prioritizes W when auditStrikeTimer > 0');

  // Case B: internGrievanceStacks >= 2 prioritizes W
  const barnGriev = makeHero('bar_bot2', 'barnaby', 'crimson', { internGrievanceStacks: 2 });
  const stGriev = createBotHumanizationState();
  const inGriev = blankInput();
  for (let i = 0; i < 10 && !inGriev.abilityW; i++) {
    ctl.step({
      bot: barnGriev,
      state: stGriev,
      input: inGriev,
      decision: {
        moveTargetX: 0,
        moveTargetZ: 7.0,
        attackTarget: { x: 0, z: 7.0, dist: 7.0, useUltimate: false },
        wantUpgrade: null,
      },
      telegraphs: [],
      isWalkable: () => true,
      dt: 0.06,
    });
  }
  assert.equal(inGriev.abilityW, true, 'Barnaby bot reads internGrievanceStacks >= 2 and casts W');

  // fireBarnabyInternVolley targets spawners, active objectives, and enemy banners when no mobs/rivals are closer
  const barnVolley = makeHero('bar_v', 'barnaby', 'crimson', { x: 0, z: 0 });
  const { ctx: spCtx, calls: spCalls } = makeCtx([], [], {
    spawners: [{ id: 'sp1', x: 5, z: 0, hp: 300 }],
  });
  assert.equal(fireBarnabyInternVolley(barnVolley, 20, spCtx), true, 'Intern volley targets nearby spawner');
  assert.equal(spCalls.projectiles[0].kind, 'intern_bolt');

  const obj: ObjectiveState = {
    id: 'obj1',
    kind: 'tax_carriage',
    name: 'Tax Carriage',
    description: '',
    status: 'active',
    tileId: '0,0',
    gridX: 0,
    gridZ: 0,
    x: 0,
    z: 6,
    countdownSeconds: 0,
    hp: 500,
    maxHp: 500,
    damageByTeam: { crimson: 0, cobalt: 0 },
  };
  const { ctx: objCtx } = makeCtx([], [], { objective: obj });
  assert.equal(fireBarnabyInternVolley(barnVolley, 20, objCtx), true, 'Intern volley targets active objective');

  const { ctx: banCtx } = makeCtx([], [], {
    banners: [{ tileId: 't_ban', x: 0, z: 7, hp: 400, owner: 'cobalt' }],
  });
  assert.equal(fireBarnabyInternVolley(barnVolley, 20, banCtx), true, 'Intern volley targets enemy banner');

  // R Hostile Takeover exempt from adding grievance / self-inflicted Labor Strike
  const barnUlt = makeHero('bar_r', 'barnaby', 'crimson', {
    level: 5,
    internGrievanceStacks: BARNABY_CONFIG.grievanceMaxStacks - 1,
    auditStrikeTimer: 0,
  });
  const { ctx: rCtx } = makeCtx([]);
  castBarnabyHostileTakeover(barnUlt, blankInput({ aimWorldX: 0, aimWorldZ: 5 }), 1.0, rCtx);
  assert.equal(barnUlt.internGrievanceStacks, BARNABY_CONFIG.grievanceMaxStacks - 1, 'Barnaby R does not add grievance');
  assert.equal(barnUlt.auditStrikeTimer, 0, 'Barnaby R does not trigger self-inflicted Labor Strike');
  console.log('PASS 7: Barnaby bot grievance/strike, intern structure targeting, R strike exemption');
}

// =========================================================================
// 8. Sneaksworth: R preserves Backstab from stealth, W Chill/disrupt pulse, Q swept dash
// =========================================================================
{
  setPvpDamageEnabled(true);
  try {
    // R Cutthroat Curtain Call from stealth applies Backstab bonus before clearing stealth
    const sneakStealth = makeHero('snk_r1', 'sneaksworth', 'crimson', { level: 5, stealthTimer: 3.0 });
    const sneakPlain = makeHero('snk_r2', 'sneaksworth', 'crimson', { level: 5, stealthTimer: 0 });
    const mobStealth = makeEnemy('m_s', 0, 3, { hp: 1000 });
    const mobPlain = makeEnemy('m_p', 0, 3, { hp: 1000 });
    const { ctx: sCtx, calls: sCalls } = makeCtx([mobStealth]);
    const { ctx: pCtx } = makeCtx([mobPlain]);

    const origRand = Math.random;
    Math.random = () => 0.99;
    try {
      castSneaksworthCurtainCall(sneakStealth, blankInput({ aimWorldX: 0, aimWorldZ: 3 }), 1.0, 0, sCtx);
      castSneaksworthCurtainCall(sneakPlain, blankInput({ aimWorldX: 0, aimWorldZ: 3 }), 1.0, 0, pCtx);
    } finally {
      Math.random = origRand;
    }
    const stealthDmg = 1000 - mobStealth.hp;
    const plainDmg = 1000 - mobPlain.hp;
    assert.ok(stealthDmg > plainDmg, `Curtain Call from stealth deals Backstab bonus (${stealthDmg} > ${plainDmg})`);
    assert.ok(sCalls.backstabDamage >= stealthDmg, 'Curtain Call records Backstab telemetry');
    assert.equal(sneakStealth.stealthTimer, 0, 'Curtain Call clears stealth after applying Backstab');

    // W Smoke & Spurs emits 1.5s 3.0m Chill/disrupt pulse
    const sneakW = makeHero('snk_w', 'sneaksworth', 'crimson', { x: 0, z: 0 });
    const chMob = makeEnemy('m_ch', 2.2, 0, { channeling: true });
    const chRival = makeHero('riv_snk', 'garrik', 'cobalt', { x: -2.5, z: 0 });
    const { ctx: wCtx, calls: wCalls } = makeCtx([chMob], [chRival]);
    castSneaksworthSmokeAndSpurs(sneakW, wCtx);
    assert.equal(chMob.chilled, true, 'Smoke & Spurs chills nearby mobs');
    assert.ok((chMob.chillTimer ?? 0) >= SNEAKSWORTH_CONFIG.smokeChillSec);
    assert.equal(chMob.channeling, false, 'Smoke & Spurs disrupts mob channeling');
    assert.ok(chRival.activeBuffs.chilled >= SNEAKSWORTH_CONFIG.smokeChillSec, 'Smoke & Spurs chills nearby rival heroes');
    assert.ok(wCalls.interruptCalls.length >= 1 && wCalls.interruptCalls[0].radius === 3.0);

    // Q Shadow Lunge uses swept dash and stops cleanly before walls
    const sneakQ = makeHero('snk_q', 'sneaksworth', 'crimson', { x: 0, z: 0, aimAngle: 0 });
    const { ctx: qCtx } = makeCtx([], [], {
      isWalkable: (_wx, wz) => wz < 4.5,
    });
    castSneaksworthShadowLunge(sneakQ, 1.0, 0, qCtx);
    assert.ok(sneakQ.z > 3.5 && sneakQ.z < 4.5, `Shadow Lunge swept dash stops cleanly before wall (z=${sneakQ.z})`);
  } finally {
    setPvpDamageEnabled(false);
  }
  console.log('PASS 8: Sneaksworth R Backstab, W Chill/disrupt, Q swept dash');
}

// =========================================================================
// 9. HeroAimPreview: all shapes, modifiers, clamping, and clean dispose
// =========================================================================
{
  const preview = new HeroAimPreview();

  const barney = makeHero('p_gar', 'garrik', 'crimson', { skillNodes: ['garrik_B1b'] });
  preview.update(barney, 0, 5, 0, true, 'lmb');
  assert.equal(preview.getActiveShape(), 'cone');
  assert.deepEqual(preview.getConeConfig(), { radius: 3.5, arcDegrees: 140 });

  const longWallId = SKILL_TREES.vaelen.paths[0].nodes.find((n) => n.name === 'Long Wall')!.id;
  const vaelen = makeHero('p_vae', 'vaelen', 'crimson', { skillNodes: [longWallId] });
  const wallSpec = resolveAimPreviewSpec(vaelen, 'w');
  assert.equal(wallSpec.shape, 'wall');
  assert.equal(wallSpec.wallLength, 9.0, 'Flame Wall length includes Long Wall +3m modifier');
  preview.update(vaelen, 0, 20, 0, true, 'w');
  assert.equal(preview.getActiveShape(), 'wall');

  preview.update(vaelen, 0, 20, 0, true, 'q');
  assert.equal(preview.getActiveShape(), 'self_ring');

  preview.update(vaelen, 0, 20, 0, true, 'r');
  assert.equal(preview.getActiveShape(), 'circle');

  const heavyBedpanId = SKILL_TREES.bedpania.paths[1].nodes.find((n) => n.name === 'Heavy Bedpan')!.id;
  const bed = makeHero('p_bed', 'bedpania', 'crimson', { skillNodes: [heavyBedpanId] });
  preview.update(bed, 0, 5, 0, true, 'e');
  assert.equal(preview.getActiveShape(), 'cone');
  assert.deepEqual(preview.getConeConfig(), { radius: 4.2, arcDegrees: 130 });

  const bedBase = makeHero('p_bed0', 'bedpania', 'crimson');
  preview.update(bedBase, 0, 5, 0, true, 'e');
  assert.deepEqual(preview.getConeConfig(), { radius: 4.2, arcDegrees: 110 });

  const lyra = makeHero('p_lyr', 'lyra', 'crimson');
  preview.update(lyra, 0, 10, 0, true, 'lmb');
  assert.equal(preview.getActiveShape(), 'line');

  const clamped = clampAimTarget(0, 0, 0, 30, 0, 8.5);
  assert.ok(Math.abs(clamped.z - 8.5) < 1e-6);

  preview.dispose();
  console.log('PASS 9: HeroAimPreview shapes, wide cones, Flame Wall, clamping & dispose');
}

console.log('=== Wave7D_HeroKits: ALL PASSED ===');
