import assert from 'node:assert/strict';
import { HERO_LIST, HERO_ROSTER, type HeroId } from '../../../shared/heroData.js';
import type { PlayerState } from '../../../shared/protocol.js';
import { XP_TO_NEXT_LEVEL, LEVEL_SCALING_CONFIG, BARNEY_BASE_ARMOR, MAX_HERO_LEVEL, xpToNextLevel } from '../../../shared/balance/heroes.js';
import { applyHeroStats, applyLevelUpHeal, computeInitialMoveSpeed, SPEED_UPGRADE_PER_TIER } from '../game/heroStats.js';
import { REGINALD_CONFIG } from '../game/heroes/reginald.js';
import { BARNABY_CONFIG } from '../game/heroes/barnaby.js';
import { SNEAKSWORTH_CONFIG } from '../game/heroes/sneaksworth.js';
import { BEDPANIA_CONFIG } from '../game/heroes/bedpania.js';
import { SKILL_TREES } from '../../../shared/skillTrees.js';

function fakeState(hero: HeroId, level = 1): PlayerState {
  const meta = HERO_ROSTER[hero];
  return {
    heroClass: hero,
    level,
    hp: meta.maxHp,
    maxHp: meta.maxHp,
    attackDamage: meta.baseDamage,
    moveSpeed: meta.moveSpeed,
    upgrades: { maxHpTier: 0, damageTier: 0, speedTier: 0 },
    skillNodes: [],
  } as unknown as PlayerState;
}

// 1. Stat guardrails (Q8): every hero inside HP 150-224, speed 5.10-6.12, LMB DPS 55-72
{
  assert.equal(HERO_LIST.length, 8);
  for (const meta of HERO_LIST) {
    assert.ok(meta.maxHp >= 150 && meta.maxHp <= 224, `${meta.id} HP ${meta.maxHp} in 150-224`);
    assert.ok(meta.moveSpeed >= 5.1 && meta.moveSpeed <= 6.12, `${meta.id} speed ${meta.moveSpeed} in 5.10-6.12`);
    const lmb = meta.abilities.lmb;
    assert.equal(lmb.damage, meta.baseDamage, `${meta.id} LMB damage is the base damage`);
    const dps = lmb.damage / lmb.cooldown;
    // Barney's 42 dmg at 0.575s tunes to 72.4 DPS, which the design table lists as 72
    assert.ok(Math.round(dps) >= 55 && Math.round(dps) <= 72, `${meta.id} LMB DPS ${dps.toFixed(1)} in 55-72`);
  }
  console.log('PASS 1: all 8 heroes inside HP 150-224, speed 5.10-6.12, LMB DPS 55-72');
}

// 2. Final L1 values for heroes 5-8 are set directly (Q8)
{
  const b = HERO_ROSTER.bedpania;
  assert.deepEqual([b.maxHp, b.baseArmor, b.moveSpeed, b.abilities.lmb.damage, b.abilities.lmb.cooldown], [175, 0, 5.45, 32, 0.56]);
  const r = HERO_ROSTER.reginald;
  assert.deepEqual([r.maxHp, r.baseArmor, r.moveSpeed, r.abilities.lmb.damage, r.abilities.lmb.cooldown], [215, 0.08, 5.1, 44, 0.74]);
  const n = HERO_ROSTER.barnaby;
  assert.deepEqual([n.maxHp, n.baseArmor, n.moveSpeed, n.abilities.lmb.damage, n.abilities.lmb.cooldown], [165, 0, 5.2, 29, 0.5]);
  const s = HERO_ROSTER.sneaksworth;
  assert.deepEqual([s.maxHp, s.baseArmor, s.moveSpeed, s.abilities.lmb.damage, s.abilities.lmb.cooldown], [162, 0, 5.95, 31, 0.44]);
  // Kit configs agree with the roster, so the get*Scale helpers divide by the real LMB damage
  assert.equal(BEDPANIA_CONFIG.leechDamage, b.abilities.lmb.damage);
  assert.equal(BEDPANIA_CONFIG.leechCooldown, b.abilities.lmb.cooldown);
  assert.equal(REGINALD_CONFIG.wallopDamage, r.abilities.lmb.damage);
  assert.equal(REGINALD_CONFIG.wallopCooldown, r.abilities.lmb.cooldown);
  assert.equal(BARNABY_CONFIG.boltDamage, n.abilities.lmb.damage);
  assert.equal(BARNABY_CONFIG.boltCooldown, n.abilities.lmb.cooldown);
  assert.equal(SNEAKSWORTH_CONFIG.daggerDamage, s.abilities.lmb.damage);
  assert.equal(SNEAKSWORTH_CONFIG.daggerCooldown, s.abilities.lmb.cooldown);
  // Heroes 1-4 keep their helper-tuned values
  assert.deepEqual([HERO_ROSTER.garrik.maxHp, HERO_ROSTER.garrik.moveSpeed, HERO_ROSTER.garrik.baseDamage], [224, 5.1, 42]);
  assert.deepEqual([HERO_ROSTER.lyra.maxHp, HERO_ROSTER.lyra.moveSpeed, HERO_ROSTER.lyra.baseDamage], [155, 6.12, 28]);
  assert.deepEqual([HERO_ROSTER.vaelen.maxHp, HERO_ROSTER.vaelen.moveSpeed, HERO_ROSTER.vaelen.baseDamage], [150, 5.24, 38]);
  assert.deepEqual([HERO_ROSTER.mirella.maxHp, HERO_ROSTER.mirella.moveSpeed, HERO_ROSTER.mirella.baseDamage], [150, 5.37, 31]);
  console.log('PASS 2: heroes 5-8 final L1 stats set directly, kit configs agree, heroes 1-4 untouched');
}

// 3. Level growth (B1): +18 max HP and +4 base damage per level, no level-up heal
{
  assert.equal(LEVEL_SCALING_CONFIG.hpPerLevel, 18);
  assert.equal(LEVEL_SCALING_CONFIG.damagePerLevel, 4);
  assert.ok(!Object.keys(LEVEL_SCALING_CONFIG).some((k) => /heal/i.test(k)), 'no level-up heal setting remains');
  assert.ok(!('damagePctPerLevel' in LEVEL_SCALING_CONFIG), 'damagePctPerLevel is gone');

  const meta = HERO_ROSTER.reginald;
  const st = fakeState('reginald', 5);
  applyHeroStats(st, meta);
  assert.equal(st.maxHp, meta.maxHp + 18 * 4);
  assert.equal(st.attackDamage, meta.baseDamage + 4 * 4);

  // Upgrades multiply the level-scaled damage and add flat HP
  st.upgrades.damageTier = 2;
  st.upgrades.maxHpTier = 1;
  applyHeroStats(st, meta);
  assert.equal(st.attackDamage, Math.round((meta.baseDamage + 16) * (1 + 2 * 0.18)));
  assert.equal(st.maxHp, meta.maxHp + 72 + 32);

  // Level-up: current HP rises by the max-HP gain, applyLevelUpHeal adds nothing
  const lv = fakeState('barnaby', 1);
  const bm = HERO_ROSTER.barnaby;
  applyHeroStats(lv, bm);
  lv.hp = 100;
  lv.level = 2;
  applyHeroStats(lv, bm, true);
  assert.equal(lv.maxHp, bm.maxHp + 18);
  assert.equal(lv.hp, 118, 'current HP rises by exactly the +18 max HP gain');
  applyLevelUpHeal(lv);
  assert.equal(lv.hp, 118, 'applyLevelUpHeal is a no-op');
  console.log('PASS 3: +18 HP and +4 dmg per level, no 30% level-up heal');
}

// 4. No tile-tied speed (B2): room speed = (roster + 0.7 x tier) x (1 + speedPct)
{
  for (const meta of HERO_LIST) {
    const st = fakeState(meta.id);
    applyHeroStats(st, meta);
    assert.equal(st.moveSpeed, Number(meta.moveSpeed.toFixed(2)), `${meta.id} room speed equals roster speed`);
    assert.equal(computeInitialMoveSpeed(meta), Number(meta.moveSpeed.toFixed(2)));
  }
  assert.equal(SPEED_UPGRADE_PER_TIER, 0.7);
  const meta = HERO_ROSTER.sneaksworth;
  const st = fakeState('sneaksworth');
  st.upgrades.speedTier = 2;
  applyHeroStats(st, meta);
  assert.equal(st.moveSpeed, Number((5.95 + 2 * 0.7).toFixed(2)));
  // Reginald's Brisk Waddle (speedPct) multiplies the whole sum
  const reg = HERO_ROSTER.reginald;
  const rs = fakeState('reginald', 6);
  rs.skillNodes = SKILL_TREES.reginald.paths[0].nodes.slice(0, 5).map((n) => n.id);
  applyHeroStats(rs, reg);
  assert.ok(rs.moveSpeed > reg.moveSpeed, 'speedPct still applies');
  console.log('PASS 4: hero speed is not scaled by 1.15 or by tile size');
}

// 5. XP curve (B9)
{
  assert.equal(MAX_HERO_LEVEL, 10);
  assert.equal(xpToNextLevel(7), 713);
  assert.equal(xpToNextLevel(8), 827);
  assert.equal(xpToNextLevel(9), 969);
  assert.deepEqual(XP_TO_NEXT_LEVEL.slice(0, 6), [110, 160, 220, 290, 360, 430]);
  assert.equal(LEVEL_SCALING_CONFIG.dripXpPerTile, 1);
  console.log('PASS 5: Lv7-10 XP thresholds 713 / 827 / 969, drip 1 XP per tile');
}

// 6. Barney armor (B5)
{
  assert.equal(BARNEY_BASE_ARMOR, -0.1);
  assert.equal(HERO_ROSTER.garrik.baseArmor, -0.1);
  assert.ok(HERO_ROSTER.garrik.passiveTooltip.includes('-10% base armor'));
  assert.ok(!HERO_ROSTER.garrik.passiveTooltip.includes('-15%'));
  console.log('PASS 6: Barney base armor -10%');
}

console.log('=== Wave4B_StatBands: all passed ===');
