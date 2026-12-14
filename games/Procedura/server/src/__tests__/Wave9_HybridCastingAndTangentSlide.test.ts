import assert from 'node:assert/strict';
import {
  HERO_ROSTER,
  type AbilityCastMode,
  type HeroId,
  type PlayerInputState,
  type PlayerState,
} from '../../../shared/protocol.js';
import {
  computeTangentSlideStep,
  estimateObstacleNormal,
  integratePlayerMovement,
} from '../../../shared/playerPhysics.js';
import { PlayerPhysics } from '../game/playerPhysics.js';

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

function makeHero(heroClass: HeroId, x = 0, z = 0): PlayerState {
  const meta = HERO_ROSTER[heroClass];
  return {
    id: `test_${heroClass}`,
    name: meta.shortName,
    heroClass,
    ready: true,
    connected: true,
    isBot: false,
    slotIndex: 0,
    team: 'crimson',
    kills: 0,
    deaths: 0,
    hasBounty: false,
    hasBoardingPass: false,
    x,
    z,
    vx: 0,
    vz: 0,
    aimAngle: 0,
    lastProcessedInputSeq: 0,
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
  };
}

// =========================================================================
// 1. Hybrid castMode metadata across all 8 heroes
// =========================================================================
{
  const validModes = new Set<AbilityCastMode>(['instant', 'indicator']);
  const heroIds = Object.keys(HERO_ROSTER) as HeroId[];
  assert.equal(heroIds.length, 8, 'Expected all 8 heroes in HERO_ROSTER');

  for (const id of heroIds) {
    const hero = HERO_ROSTER[id];
    const entries = Object.entries(hero.abilities).filter(([, desc]) => Boolean(desc));
    assert.ok(entries.length >= 4, `${id} has at least 4 abilities`);
    assert.equal(hero.abilities.lmb.castMode, 'instant', `${id}.lmb must be instant`);
    for (const [slot, desc] of entries) {
      assert.ok(
        desc && validModes.has(desc.castMode),
        `${id}.${slot} must define a valid castMode ('instant' | 'indicator')`
      );
    }
  }

  // Spot-check locked Hybrid defaults for dashes/cleaves/self-casts vs ground-placed AoEs/walls/summons
  assert.equal(HERO_ROSTER.garrik.abilities.q.castMode, 'instant', 'Barney Charge is instant');
  assert.equal(HERO_ROSTER.garrik.abilities.w?.castMode, 'instant', 'Barney Cleave is instant');
  assert.equal(HERO_ROSTER.garrik.abilities.r.castMode, 'instant', 'Barney Earthquake Slam is instant');

  assert.equal(HERO_ROSTER.vaelen.abilities.q.castMode, 'instant', 'Abuelo Cinder Nova is instant');
  assert.equal(HERO_ROSTER.vaelen.abilities.w?.castMode, 'indicator', 'Abuelo Flame Wall is indicator');
  assert.equal(HERO_ROSTER.vaelen.abilities.e?.castMode, 'instant', 'Abuelo Cooling Salve is instant');
  assert.equal(HERO_ROSTER.vaelen.abilities.r.castMode, 'indicator', 'Abuelo Meteor Call is indicator');

  assert.equal(HERO_ROSTER.lyra.abilities.q.castMode, 'indicator', 'Fungalina Briar Snare is indicator');
  assert.equal(HERO_ROSTER.lyra.abilities.w?.castMode, 'instant', 'Fungalina Vault Dash is instant');

  assert.equal(HERO_ROSTER.mirella.abilities.q.castMode, 'instant', 'Brrr-gitta Frost Ring is instant');
  assert.equal(HERO_ROSTER.mirella.abilities.w?.castMode, 'indicator', 'Brrr-gitta Glacial Pillar is indicator');
  assert.equal(HERO_ROSTER.mirella.abilities.r.castMode, 'indicator', 'Brrr-gitta Blizzard is indicator');

  assert.equal(HERO_ROSTER.bedpania.abilities.q.castMode, 'indicator', 'Bedpania Poultice Splash is indicator');
  assert.equal(HERO_ROSTER.bedpania.abilities.w?.castMode, 'indicator', 'Bedpania Bandage Wrap is indicator');
  assert.equal(HERO_ROSTER.bedpania.abilities.e?.castMode, 'instant', 'Bedpania Bedside Manner cone is instant');
  assert.equal(HERO_ROSTER.bedpania.abilities.r.castMode, 'indicator', 'Bedpania Emergency Ward is indicator');

  assert.equal(HERO_ROSTER.sneaksworth.abilities.q.castMode, 'instant', 'Sneaksworth Shadow Lunge is instant');
  assert.equal(HERO_ROSTER.sneaksworth.abilities.w?.castMode, 'instant', 'Sneaksworth Smoke & Spurs is instant');
  assert.equal(HERO_ROSTER.sneaksworth.abilities.r.castMode, 'indicator', 'Sneaksworth Curtain Call is indicator');

  assert.equal(HERO_ROSTER.barnaby.abilities.q.castMode, 'indicator', 'Barnaby Unpaid Internship is indicator');
  assert.equal(HERO_ROSTER.barnaby.abilities.w?.castMode, 'indicator', 'Barnaby Form 12-B Stamp is indicator');
  assert.equal(HERO_ROSTER.barnaby.abilities.r.castMode, 'indicator', 'Barnaby Hostile Takeover is indicator');

  assert.equal(HERO_ROSTER.reginald.abilities.q.castMode, 'instant', 'Reginald Baggage Claim is instant');
  assert.equal(HERO_ROSTER.reginald.abilities.w?.castMode, 'indicator', 'Reginald Excess Baggage Toss is indicator');
  assert.equal(HERO_ROSTER.reginald.abilities.r.castMode, 'instant', 'Reginald Vault Drop is instant');

  console.log('PASS 1: Hybrid castMode metadata across all 8 heroes');
}

// =========================================================================
// 2. Obstacle-normal tangent sliding (flat wall, 45° diagonal wall, circular pillar)
// =========================================================================
{
  const radius = HERO_ROSTER.lyra.collisionRadius;

  // 2a. Axis-aligned wall x < 10 - radius
  const wallWalkable = (wx: number, _wz: number, r: number) => wx + r < 10.0;
  const nWall = estimateObstacleNormal(10.0 - radius, 0, radius, wallWalkable);
  assert.ok(nWall, 'Normal should be estimated at flat wall');
  assert.ok(nWall.nx < -0.95 && Math.abs(nWall.nz) < 0.1, `Wall normal must point -X (got ${JSON.stringify(nWall)})`);

  const heroWall = makeHero('lyra', 9.2, 0);
  const diagInput = blankInput({ moveX: Math.SQRT1_2, moveZ: Math.SQRT1_2 });
  for (let i = 0; i < 15; i++) {
    PlayerPhysics.integrateMovement(heroWall, diagInput, [], wallWalkable, 1 / 30);
    assert.ok(wallWalkable(heroWall.x, heroWall.z, radius), 'Hero must remain walkable along wall');
  }
  assert.ok(heroWall.z > 1.5, `Hero must slide smoothly along +Z along wall (z=${heroWall.z})`);

  // 2b. 45° diagonal wall: x + z < 10 (outward normal = (-1/sqrt2, -1/sqrt2))
  const diagWall = (wx: number, wz: number, r: number) => wx + wz + r * Math.SQRT2 < 10.0;
  const nDiag = estimateObstacleNormal(5.0 - radius * Math.SQRT1_2, 5.0 - radius * Math.SQRT1_2, radius, diagWall);
  assert.ok(nDiag, 'Normal should be estimated on 45° diagonal wall');
  assert.ok(
    Math.abs(nDiag.nx + Math.SQRT1_2) < 0.15 && Math.abs(nDiag.nz + Math.SQRT1_2) < 0.15,
    `Diagonal wall normal must point (-0.707, -0.707), got (${nDiag.nx.toFixed(3)}, ${nDiag.nz.toFixed(3)})`
  );

  // Moving pure +X into the 45° wall should project onto tangent (+0.5, -0.5)
  const heroDiag = makeHero('lyra', 4.4, 4.4);
  const eastInput = blankInput({ moveX: 1, moveZ: 0 });
  const startDiagX = heroDiag.x;
  const startDiagZ = heroDiag.z;
  for (let i = 0; i < 20; i++) {
    PlayerPhysics.integrateMovement(heroDiag, eastInput, [], diagWall, 1 / 30);
    assert.ok(diagWall(heroDiag.x, heroDiag.z, radius), 'Hero must remain outside diagonal wall');
  }
  assert.ok(
    heroDiag.x > startDiagX + 1.0 && heroDiag.z < startDiagZ - 1.0,
    `Hero pushing +X into x+z=10 wall must glide along (+x, -z) tangent (dx=${(heroDiag.x - startDiagX).toFixed(2)}, dz=${(heroDiag.z - startDiagZ).toFixed(2)})`
  );

  // 2c. Circular pillar obstacle at (5, 0), radius 2.0
  const pillarWalkable = (wx: number, wz: number, r: number) =>
    Math.hypot(wx - 5.0, wz) >= 2.0 + r;
  const heroPillar = makeHero('lyra', 2.2, 0.55);
  const srvPillar = makeHero('lyra', 2.2, 0.55);
  for (let i = 0; i < 35; i++) {
    PlayerPhysics.integrateMovement(srvPillar, eastInput, [], pillarWalkable, 1 / 30);
    integratePlayerMovement(heroPillar, eastInput, [], pillarWalkable, 1 / 30);
    assert.ok(pillarWalkable(srvPillar.x, srvPillar.z, radius), 'Hero must not penetrate pillar');
  }
  assert.ok(
    srvPillar.x > 4.2 && srvPillar.z > 1.2,
    `Hero approaching circular pillar off-center must curve smoothly around it (x=${srvPillar.x.toFixed(2)}, z=${srvPillar.z.toFixed(2)})`
  );
  assert.ok(
    Math.hypot(srvPillar.x - heroPillar.x, srvPillar.z - heroPillar.z) < 1e-6,
    'Server PlayerPhysics and shared integratePlayerMovement must stay bit-identical'
  );

  // 2d. Direct head-on into flat wall stops cleanly without lateral drift
  const headOnSlide = computeTangentSlideStep(9.4, 0, 7.0, 0, 1 / 30, radius, wallWalkable);
  assert.ok(Math.abs(headOnSlide.z) < 1e-4, `Head-on flat wall push must not drift laterally (z=${headOnSlide.z})`);
  assert.ok(wallWalkable(headOnSlide.x, headOnSlide.z, radius), 'Head-on slide result stays walkable');

  console.log('PASS 2: Obstacle-normal tangent sliding (flat wall, 45° wall, circular pillar, head-on)');
}

console.log('ALL Wave9_HybridCastingAndTangentSlide server tests PASSED');
