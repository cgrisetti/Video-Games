import assert from 'node:assert/strict';
import { HERO_ROSTER, type HeroId, type PlayerInputState, type PlayerState } from '../../../shared/protocol.js';
import { CHILL_SLOW_MULT } from '../../../shared/balance/combat.js';
import { SKILL_TREES } from '../../../shared/skillTrees.js';
import {
  AbilityInputHandler,
  buildIcicleSplinterProjectiles,
  getArmedTrapConcealedTeam,
  getLyraDownwindDamageMult,
  isMeleeHero,
  type CombatContext,
} from '../game/inputHandler.js';
import { PlayerPhysics, type EnemyLike } from '../game/playerPhysics.js';
import {
  SNEAKSWORTH_CONFIG,
  applyWeaponizedJingle,
  castSneaksworthCurtainCall,
  castSneaksworthShadowLunge,
  triggerSneaksworthLungeTakedown,
} from '../game/heroes/sneaksworth.js';
import {
  BARNABY_CONFIG,
  computeBarnabyTakeoverTickDamage,
  createBarnabyRuntimeState,
  fireBarnabyInternVolley,
  resetBarnabyState,
  tickBarnabyPassive,
} from '../game/heroes/barnaby.js';
import {
  VAELEN_CONFIG,
  computeVaelenCraterTickDamage,
  spawnVaelenMeteorCrater,
} from '../game/heroes/vaelen.js';
import {
  REGINALD_CONFIG,
  castReginaldBaggageClaim,
  castReginaldExcessBaggage,
  castReginaldVaultDrop,
  castReginaldWallop,
} from '../game/heroes/reginald.js';
import {
  castBedpaniaPoulticeSplash,
  castBedpaniaStarchyBandageWrap,
} from '../game/heroes/bedpania.js';
import { setPvpDamageEnabled } from '../game/teamRules.js';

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
    level: 4,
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
    hp: 300,
    scale: 1,
    state: 'chase',
    stunTimer: 0,
    slowTimer: 0,
    ...overrides,
  };
}

interface RecordedCalls {
  projectiles: Array<Parameters<CombatContext['spawnProjectile']>[0]>;
  visuals: Array<{ kind: string; x: number; z: number; radius: number }>;
  telegraphs: Array<Parameters<CombatContext['spawnTelegraph']>[0]>;
  featureHits: Array<{ id: string; amount: number }>;
  spawnerHits: Array<{ id: string; amount: number }>;
  bannerHits: Array<{ tileId: string; amount: number }>;
  triageEconomyCalls: number;
  bossInterrupted: boolean;
  backstabDamage: number;
}

function makeCtx(
  enemies: EnemyLike[],
  otherPlayers: PlayerState[] = [],
  extras: {
    spawners?: Array<{ id: string; x: number; z: number; hp: number }>;
    features?: Array<{ id: string; x: number; z: number; hitRadius: number }>;
    banners?: Array<{ tileId: string; x: number; z: number; hp: number; owner: 'neutral' | 'crimson' | 'cobalt' }>;
  } = {}
): { ctx: CombatContext; calls: RecordedCalls } {
  const calls: RecordedCalls = {
    projectiles: [],
    visuals: [],
    telegraphs: [],
    featureHits: [],
    spawnerHits: [],
    bannerHits: [],
    triageEconomyCalls: 0,
    bossInterrupted: false,
    backstabDamage: 0,
  };

  const ctx: CombatContext = {
    enemies,
    spawners: extras.spawners ?? [],
    features: extras.features ?? [],
    banners: extras.banners ?? [],
    otherPlayers,
    isWalkable: () => true,
    damageEnemy: (en, amount) => {
      en.hp -= amount;
    },
    damageSpawner: (sp, amount) => {
      sp.hp -= amount;
      calls.spawnerHits.push({ id: sp.id, amount });
    },
    damageFeature: (id, amount) => {
      calls.featureHits.push({ id, amount });
    },
    damageHero: (victim, amount) => {
      victim.hp -= amount;
      if (victim.hp <= 0) victim.respawnTimer = 10;
    },
    damageBanner: (tileId, amount) => {
      calls.bannerHits.push({ tileId, amount });
    },
    spawnProjectile: (opts) => {
      calls.projectiles.push(opts);
    },
    spawnVisualEffect: (_ownerId, kind, x, z, _aimAngle, radius) => {
      calls.visuals.push({ kind, x, z, radius });
    },
    spawnTelegraph: (opts) => {
      calls.telegraphs.push(opts);
    },
    placeTemporaryObstacle: () => undefined,
    interruptBossChanneling: () => {
      calls.bossInterrupted = true;
      return true;
    },
    pushFloatingEvent: () => undefined,
    emitSoundEvent: () => undefined,
    setPlayerAnimLock: (playerId, anim) => {
      if (playerId === 'me') {
        // callers check player.animState directly via AbilityInputHandler or hero cast
      }
      void anim;
    },
    onSneaksworthBackstab: (_id, dmg) => {
      calls.backstabDamage += dmg;
    },
    onBedpaniaTriageEconomy: () => {
      calls.triageEconomyCalls += 1;
    },
  };

  return { ctx, calls };
}

// =========================================================================
// 1. Sir Sneaksworth fixes
// =========================================================================
{
  const sneak = makeHero('snk', 'sneaksworth', 'crimson', { stealthTimer: 3.0 });
  const lowMob = makeEnemy('m1', 0, 3.0, { hp: 50 });
  const { ctx, calls } = makeCtx([lowMob]);

  const origRand = Math.random;
  Math.random = () => 0.99;
  try {
    castSneaksworthShadowLunge(sneak, 1.0, 0.15, ctx);
  } finally {
    Math.random = origRand;
  }

  assert.equal(sneak.stealthTimer, 0, 'Q Shadow Lunge clears stealthTimer');
  assert.ok(calls.backstabDamage > SNEAKSWORTH_CONFIG.lungeDamage, 'Q Shadow Lunge applies Backstab bonus from stealth');
  assert.equal(
    sneak.cooldowns.q,
    Number((SNEAKSWORTH_CONFIG.lungeCooldown * 0.6).toFixed(3)),
    'Q Shadow Lunge shaves 40% CD on immediate takedown'
  );

  // Delayed takedown window when target survives initial lunge
  const sneak2 = makeHero('snk2', 'sneaksworth', 'crimson', { stealthTimer: 0 });
  const tankMob = makeEnemy('m2', 0, 3.0, { hp: 500 });
  const { ctx: ctx2 } = makeCtx([tankMob]);
  Math.random = () => 0.99;
  try {
    castSneaksworthShadowLunge(sneak2, 1.0, 0, ctx2);
  } finally {
    Math.random = origRand;
  }
  assert.equal(sneak2.cooldowns.q, SNEAKSWORTH_CONFIG.lungeCooldown, 'No shave when target survives');
  assert.equal(tankMob.chilled, true, 'Q Shadow Lunge applies canonical Chill (C-26)');
  assert.equal(tankMob.slowed, undefined, 'No legacy en.slowed on Shadow Lunge');
  assert.equal(triggerSneaksworthLungeTakedown(sneak2), true, 'Takedown window triggers 40% Q CD shave');
  assert.equal(
    sneak2.cooldowns.q,
    Number((SNEAKSWORTH_CONFIG.lungeCooldown * 0.6).toFixed(3)),
    'Delayed takedown shaves 40% of Q CD'
  );
  assert.equal(triggerSneaksworthLungeTakedown(sneak2), false, 'Takedown window is consumed once');

  // Weaponized Jingle scales with getSneaksworthScale and hits rival heroes as well as mobs
  setPvpDamageEnabled(true);
  try {
    const jingleSneak = makeHero('snk3', 'sneaksworth', 'crimson', {
      attackDamage: SNEAKSWORTH_CONFIG.daggerDamage * 2, // 2x scale
      skillNodes: ['sneaksworth_B2k'],
    });
    const mob = makeEnemy('m3', 2, 0, { hp: 300 });
    const rival = makeHero('riv', 'garrik', 'cobalt', { x: -2, z: 0, hp: 200 });
    const { ctx: jCtx } = makeCtx([mob], [rival]);
    const dealt = applyWeaponizedJingle(jingleSneak, jCtx, 1.0);
    assert.equal(dealt, SNEAKSWORTH_CONFIG.weaponizedJingleDamage * 2, 'Weaponized Jingle scales with getSneaksworthScale');
    assert.equal(mob.hp, 300 - dealt, 'Weaponized Jingle damages mobs');
    assert.equal(mob.chilled, true, 'Weaponized Jingle applies canonical Chill to mobs');
    assert.ok(rival.hp < 200 && rival.activeBuffs.chilled > 0, 'Weaponized Jingle damages and chills rival heroes');
  } finally {
    setPvpDamageEnabled(false);
  }

  // Curtain Call iterates ctx.features
  const curtainSneak = makeHero('snk4', 'sneaksworth', 'crimson');
  const { ctx: cCtx, calls: cCalls } = makeCtx([], [], {
    features: [{ id: 'feat_stall', x: 0, z: 2, hitRadius: 1.0 }],
  });
  castSneaksworthCurtainCall(curtainSneak, blankInput({ aimWorldX: 0, aimWorldZ: 2 }), 1.0, 0, cCtx);
  assert.equal(cCalls.featureHits.length, 1, 'Curtain Call iterates ctx.features');
  console.log('PASS 1: Sir Sneaksworth fixes');
}

// =========================================================================
// 2. Princess Brrr-gitta fixes
// =========================================================================
{
  const mirella = makeHero('mir', 'mirella', 'crimson', { level: 5 });
  const mob = makeEnemy('m1', 0, 5, { hp: 200 });
  const { ctx, calls } = makeCtx([mob]);
  // Wire setPlayerAnimLock to update mirella.animState
  ctx.setPlayerAnimLock = (_id, anim) => {
    mirella.animState = anim;
  };

  // W Glacial Pillar deals listed 30 scaled base damage (2.0m radius)
  AbilityInputHandler.evaluateCombatInput(
    mirella,
    blankInput({ abilityW: true, aimWorldX: 0, aimWorldZ: 5 }),
    { value: false },
    ctx
  );
  assert.ok(mob.hp <= 200 - 30, `Glacial Pillar deals 30 scaled base damage (hp=${mob.hp})`);
  assert.equal(mob.chilled, true, 'Glacial Pillar chills enemy on hit');

  // R Blizzard emits 'blizzard_storm'
  AbilityInputHandler.evaluateCombatInput(
    mirella,
    blankInput({ abilityR: true, aimWorldX: 0, aimWorldZ: 5 }),
    { value: false },
    ctx
  );
  assert.equal(calls.telegraphs[0]?.kind, 'blizzard_storm', "Blizzard emits 'blizzard_storm' telegraph kind");

  // Icicle Splinter (mirella_B1b) works in piercing mode (aoeRadius === 0 from Cold Hands, Colder Heart)
  mirella.skillNodes = ['mirella_B1b', 'mirella_B4k'];
  const splinters = buildIcicleSplinterProjectiles(
    {
      ownerId: mirella.id,
      kind: 'ice_shard',
      x: 0,
      z: 3,
      aimAngle: 0,
      color: '#38bdf8',
      damage: 44,
    },
    mirella,
    true
  );
  assert.equal(splinters.length, 2, 'Icicle Splinter produces 2 split shards on direct hit');
  assert.equal(splinters[0].damage, 22, 'Split shards deal 50% damage');
  assert.equal(splinters[0].noSplit, true, 'Split shards mark noSplit=true');
  console.log('PASS 2: Princess Brrr-gitta fixes');
}

// =========================================================================
// 3. Barney McBare fixes
// =========================================================================
{
  const barney = makeHero('gar', 'garrik', 'crimson', { hp: 100 });
  PlayerPhysics.applyOutOfCombatRegen(barney, 6.0, 1.0);
  assert.equal(barney.hp, 114, 'Barney OOC regen uses meta.outOfCombatRegen (14 HP/s)');

  const ally = makeHero('ally', 'lyra', 'crimson', { x: 1, z: 0 });
  const rival = makeHero('riv', 'vaelen', 'cobalt', { x: 0, z: 2 });
  assert.equal(
    PlayerPhysics.computeResilienceStacks(barney, [], [ally]),
    0,
    'Allies never grant Overconfident Resilience stacks'
  );
  assert.equal(
    PlayerPhysics.computeResilienceStacks(barney, [], [ally, rival]),
    1,
    'Rival heroes within 6m grant Resilience stacks'
  );

  // Distinct animStates on LMB (attack_light), Q (skill_charge), W (attack_heavy)
  const { ctx } = makeCtx([]);
  ctx.setPlayerAnimLock = (_id, anim) => {
    barney.animState = anim;
  };
  AbilityInputHandler.evaluateCombatInput(barney, blankInput({ primaryAttack: true }), { value: false }, ctx);
  assert.equal(barney.animState, 'attack_light', 'Garrik LMB emits attack_light');
  AbilityInputHandler.evaluateCombatInput(barney, blankInput({ abilityQ: true }), { value: false }, ctx);
  assert.equal(barney.animState, 'skill_charge', 'Garrik Q emits skill_charge');
  AbilityInputHandler.evaluateCombatInput(barney, blankInput({ abilityW: true }), { value: false }, ctx);
  assert.equal(barney.animState, 'attack_heavy', 'Garrik W emits attack_heavy');
  console.log('PASS 3: Barney McBare fixes');
}

// =========================================================================
// 4. Barnaby Cogsworth, Esq. fixes
// =========================================================================
{
  assert.equal(HERO_ROSTER.barnaby.name, 'Barnaby Cogsworth, Esq.');

  const barnaby = makeHero('bar', 'barnaby', 'crimson', {
    attackDamage: BARNABY_CONFIG.boltDamage * 2, // 2x scale
    skillNodes: ['barnaby_A6k'],
  });
  const runtime = createBarnabyRuntimeState();
  resetBarnabyState(barnaby, runtime);

  // Grievance decays after 7.0s when not casting rapidly
  barnaby.internGrievanceStacks = 2;
  tickBarnabyPassive(barnaby, runtime, 4.0, {});
  assert.equal(barnaby.internGrievanceStacks, 2, 'Grievances stay before 7.0s decay');
  tickBarnabyPassive(barnaby, runtime, 3.1, {});
  assert.equal(barnaby.internGrievanceStacks, 0, 'Grievances decay to 0 after 7.0s window');

  // Intern volley & Hostile Takeover DoT scale with getBarnabyScale + spawn 'intern_bolt'
  let volleyDmg = 0;
  barnaby.internStacks = 2;
  tickBarnabyPassive(barnaby, runtime, 1.05, {
    onInternVolley: (_p, dmg) => {
      volleyDmg = dmg;
    },
  });
  assert.equal(volleyDmg, 2 * BARNABY_CONFIG.internDpsBase * 2, 'Intern volley scales with getBarnabyScale');
  assert.equal(
    computeBarnabyTakeoverTickDamage(barnaby),
    Math.round(BARNABY_CONFIG.takeoverDps * BARNABY_CONFIG.takeoverTickInterval * 2),
    'Hostile Takeover DoT scales with getBarnabyScale'
  );

  const mob = makeEnemy('m1', 0, 4, { hp: 300 });
  const { ctx, calls } = makeCtx([mob], [], {
    spawners: [{ id: 'sp1', x: 0, z: 4, hp: 500 }],
    features: [{ id: 'ft1', x: 0, z: 4, hitRadius: 1.0 }],
    banners: [{ tileId: 't1', x: 0, z: 4, hp: 500, owner: 'cobalt' }],
  });
  assert.equal(fireBarnabyInternVolley(barnaby, volleyDmg, ctx), true);
  assert.equal(calls.projectiles[0]?.kind, 'intern_bolt', "Intern volley spawns visible 'intern_bolt' projectile");

  // Q & R iterate ctx.features and damage spawners/banners; R emits 'auditor_takeover'
  AbilityInputHandler.evaluateCombatInput(barnaby, blankInput({ abilityQ: true, aimWorldX: 0, aimWorldZ: 4 }), { value: false }, ctx);
  assert.equal(calls.featureHits.length, 1, 'Barnaby Q iterates ctx.features');
  assert.equal(calls.spawnerHits.length, 1, 'Barnaby Q damages spawners');
  assert.equal(calls.bannerHits.length, 1, 'Barnaby Q damages banners');

  AbilityInputHandler.evaluateCombatInput(barnaby, blankInput({ abilityR: true, aimWorldX: 0, aimWorldZ: 4 }), { value: false }, ctx);
  assert.equal(calls.telegraphs[0]?.kind, 'auditor_takeover', "Barnaby R emits 'auditor_takeover' telegraph");
  assert.equal(calls.featureHits.length, 2, 'Barnaby R iterates ctx.features');
  assert.equal(calls.spawnerHits.length, 2, 'Barnaby R damages spawners');
  assert.equal(calls.bannerHits.length, 2, 'Barnaby R damages banners');
  console.log('PASS 4: Barnaby Cogsworth, Esq. fixes');
}

// =========================================================================
// 5. Abuelo Char-Beard fixes
// =========================================================================
{
  assert.equal(VAELEN_CONFIG.fireboltCooldown, HERO_ROSTER.vaelen.abilities.lmb.cooldown);
  assert.equal(VAELEN_CONFIG.fireboltCooldown, 0.69);

  const vaelen = makeHero('vae', 'vaelen', 'crimson');
  const { ctx, calls } = makeCtx([]);
  spawnVaelenMeteorCrater(vaelen.id, 3, 4, ctx);
  assert.equal(calls.telegraphs[0]?.kind, 'meteor_crater', "Meteor crater uses 'meteor_crater' telegraph");
  assert.equal(calls.telegraphs[0]?.radius, 3.5, 'Meteor crater has 3.5m radius');
  assert.equal(calls.telegraphs[0]?.ttl, 4.0, 'Meteor crater lasts 4.0s');
  assert.ok(computeVaelenCraterTickDamage(vaelen) > 0);
  console.log('PASS 5: Abuelo Char-Beard fixes');
}

// =========================================================================
// 6. Lady Fungalina Patchouli fixes
// =========================================================================
{
  assert.equal(HERO_ROSTER.lyra.modelPath, '/models/lyra/lyra.glb');
  assert.equal(HERO_ROSTER.lyra.weaponPath, '/models/lyra/shield_bow.glb');
  assert.equal(HERO_ROSTER.lyra.abilities.q.damage, 34);
  assert.equal(HERO_ROSTER.lyra.abilities.r.damage, 154);

  const lyra = makeHero('lyr', 'lyra', 'crimson', { skillNodes: ['lyra_B4k'] });
  const { ctx, calls } = makeCtx([]);
  ctx.setPlayerAnimLock = (_id, anim) => {
    lyra.animState = anim;
  };
  AbilityInputHandler.evaluateCombatInput(lyra, blankInput({ abilityQ: true, aimWorldX: 0, aimWorldZ: 5 }), { value: false }, ctx);
  assert.ok(calls.visuals.some((v) => v.kind === 'briar_pod'), "Lyra Q spawns 'briar_pod' visual");

  AbilityInputHandler.evaluateCombatInput(lyra, blankInput({ abilityW: true }), { value: false }, ctx);
  assert.ok(calls.visuals.some((v) => v.kind === 'vault_dash_trail'), "Lyra W spawns 'vault_dash_trail' effect");

  AbilityInputHandler.evaluateCombatInput(lyra, blankInput({ abilityR: true }), { value: false }, ctx);
  assert.equal(lyra.animState, 'aim_deadeye', "Lyra R emits 'aim_deadeye' animState");

  assert.equal(getArmedTrapConcealedTeam('crimson'), 'cobalt');
  assert.equal(isMeleeHero('garrik'), true);
  assert.equal(isMeleeHero('sneaksworth'), true);
  assert.equal(isMeleeHero('vaelen'), false);
  assert.equal(getLyraDownwindDamageMult(lyra, lyra.x, lyra.z + 10), 1.15, 'Downwind +15% beyond 8m');
  assert.equal(getLyraDownwindDamageMult(lyra, lyra.x, lyra.z + 4), 1.0);
  console.log('PASS 6: Lady Fungalina Patchouli fixes');
}

// =========================================================================
// 7. Porter Reginald fixes
// =========================================================================
{
  const reginald = makeHero('reg', 'reginald', 'crimson', { hoardStacks: 4 });
  const boss = makeEnemy('boss1', 0, 3, { hp: 1000, isBoss: true, channeling: true });
  const mob = makeEnemy('m1', 0, 4, { hp: 500 });
  const { ctx, calls } = makeCtx([boss, mob], [], {
    features: [{ id: 'ft_reg', x: 0, z: 2, hitRadius: 1.0 }],
  });

  // Q Baggage Claim calls ctx.interruptBossChanneling on hit
  castReginaldBaggageClaim(reginald, 1.0, 0, ctx);
  assert.equal(calls.bossInterrupted, true, 'Reginald Q calls ctx.interruptBossChanneling on hit');

  // W Excess Baggage Toss spawns 'valise_arc' & uses canonical Chill (28%)
  castReginaldExcessBaggage(reginald, blankInput({ aimWorldX: 0, aimWorldZ: 4 }), 1.0, 0, ctx);
  assert.ok(calls.visuals.some((v) => v.kind === 'valise_arc'), "Reginald W spawns 'valise_arc'");
  assert.equal(mob.chilled, true, 'Reginald W applies canonical Chill');
  assert.equal(mob.chillMult, undefined, 'Reginald W uses canonical Chill mult (28%)');
  assert.ok(HERO_ROSTER.reginald.abilities.w!.tooltipDetails.includes('28%'), 'Reginald W tooltip says 28%');

  // Heavy Tip skill tree uses canonical applyMobChill
  const tipReg = makeHero('reg2', 'reginald', 'crimson', { skillNodes: ['reginald_B2k'] });
  const tipMob = makeEnemy('m2', 0, 2, { hp: 500 });
  const { ctx: tipCtx } = makeCtx([tipMob]);
  castReginaldWallop(tipReg, REGINALD_CONFIG.wallopDamage, 0, tipCtx);
  assert.equal(tipMob.chilled, true, 'Heavy Tip uses canonical applyMobChill');

  // R First-Class Vault Drop avoids double Hoard scaling, iterates ctx.features, spawns 'vault_drop_meteor'
  const mobSingle = makeEnemy('m_single', 0, 2, { hp: 1000 });
  const { ctx: rCtx, calls: rCalls } = makeCtx([mobSingle], [], {
    features: [{ id: 'ft_vault', x: 0, z: 2, hitRadius: 1.0 }],
  });
  const origRandom = Math.random;
  Math.random = () => 0.99;
  try {
    castReginaldVaultDrop(reginald, 1.0, 0, rCtx);
  } finally {
    Math.random = origRand(origRandom);
  }
  const dealtR = 1000 - mobSingle.hp;
  const expectedSingleScale = REGINALD_CONFIG.vaultDamage + 4 * REGINALD_CONFIG.vaultDamagePerHoard; // 340, NOT 340 * 1.2 = 408
  assert.equal(dealtR, expectedSingleScale, `Vault Drop avoids double Hoard scaling (${dealtR} === ${expectedSingleScale})`);
  assert.equal(rCalls.featureHits.length, 1, 'Reginald R iterates ctx.features');
  assert.ok(rCalls.visuals.some((v) => v.kind === 'vault_drop_meteor'), "Reginald R spawns 'vault_drop_meteor'");
  console.log('PASS 7: Porter Reginald fixes');
}

function origRand(fn: () => number): () => number {
  return fn;
}

// =========================================================================
// 8. Sister Bedpania fixes
// =========================================================================
{
  const bed = makeHero('bed', 'bedpania', 'crimson', { skillNodes: ['bedpania_A4k'] });
  const fullAlly = makeHero('a1', 'garrik', 'crimson', {
    x: 0,
    z: 4,
    hp: HERO_ROSTER.garrik.maxHp,
    shieldHp: 50,
  });
  const hurtAlly = makeHero('a2', 'lyra', 'crimson', {
    x: 0,
    z: 4,
    hp: HERO_ROSTER.lyra.maxHp - 30,
  });

  // Full-HP ally with existing shield must NOT trigger Triage Economy
  const { ctx: fullCtx, calls: fullCalls } = makeCtx([], [fullAlly]);
  castBedpaniaPoulticeSplash(bed, blankInput({ aimWorldX: 0, aimWorldZ: 4 }), 1.0, 0, fullCtx);
  assert.ok(fullCalls.visuals.some((v) => v.kind === 'poultice_jar'), "Bedpania Q spawns 'poultice_jar'");
  assert.equal(fullCalls.triageEconomyCalls, 0, 'Full-HP ally does not trigger Triage Economy on Q');

  castBedpaniaStarchyBandageWrap(bed, blankInput({ aimWorldX: 0, aimWorldZ: 4 }), 1.0, 0, fullCtx);
  assert.equal(fullCalls.triageEconomyCalls, 0, 'Full-HP debuff-free ally does not trigger Triage Economy on W');

  // Hurt ally DOES trigger Triage Economy on Q, and debuffed ally DOES trigger on W
  const { ctx: hurtCtx, calls: hurtCalls } = makeCtx([], [hurtAlly]);
  castBedpaniaPoulticeSplash(bed, blankInput({ aimWorldX: 0, aimWorldZ: 4 }), 1.0, 0, hurtCtx);
  assert.equal(hurtCalls.triageEconomyCalls, 1, 'Real HP healed triggers Triage Economy');

  fullAlly.activeBuffs.chilled = 2.0;
  castBedpaniaStarchyBandageWrap(bed, blankInput({ aimWorldX: 0, aimWorldZ: 4 }), 1.0, 0, fullCtx);
  assert.equal(fullCalls.triageEconomyCalls, 1, 'Cleansing active combat debuff triggers Triage Economy');
  assert.equal(CHILL_SLOW_MULT, 0.72);
  assert.ok(SKILL_TREES.lyra.paths[1].nodes.some((n) => n.id === 'lyra_B4k'));
  console.log('PASS 8: Sister Bedpania fixes');
}

console.log('=== Wave5B_HeroFixes: all passed ===');
