import assert from 'node:assert/strict';
import type { LootState, PlayerState, TeamId } from '../../../shared/protocol.js';
import {
  PVP_DROP_CLAIM_SEC,
  PVP_DROP_DESPAWN_SEC,
  PVP_GOLD_DROP_PCT,
  PVP_KILL_BONUS_GOLD,
  SHUTDOWN_BONUS_GOLD,
  SHUTDOWN_STEAL_PCT,
} from '../../../shared/balance/economy.js';
import { canCollectLoot, resolveHeroDeathGold } from '../game/teamRules.js';

function hero(team: TeamId, gold: number, extra: Partial<PlayerState> = {}): PlayerState {
  return {
    id: `${team}-${gold}`,
    team,
    gold,
    kills: 0,
    deaths: 0,
    currentKillStreak: 0,
    hasBounty: false,
    score: { killStreakBest: 0 },
    ...extra,
  } as unknown as PlayerState;
}

// Constants (Q5)
assert.equal(PVP_GOLD_DROP_PCT, 0.25);
assert.equal(SHUTDOWN_STEAL_PCT, 0.4);
assert.equal(PVP_DROP_CLAIM_SEC, 3);
assert.equal(PVP_DROP_DESPAWN_SEC, 20);
assert.equal(PVP_KILL_BONUS_GOLD, 30);
assert.equal(SHUTDOWN_BONUS_GOLD, 60);

// 1. Standard PvP kill: killer +30g direct, 25% drops as one pile, killer's team claims for 3s, gone after 20s
{
  const victim = hero('cobalt', 200, { currentKillStreak: 2 });
  const killer = hero('crimson', 50);
  const out = resolveHeroDeathGold({ victim, killer, actPhase: 'ACT1_LAND_GRAB', nowSec: 100 });
  assert.equal(out.pvp, true);
  assert.equal(out.killerGold, 30);
  assert.equal(out.stolenGold, 0);
  assert.equal(killer.gold, 80, 'killer gets only the flat +30g');
  assert.equal(victim.gold, 150, 'victim loses exactly the 25% pile');
  assert.deepEqual(out.pile, { gold: 50, claimTeam: 'crimson', claimUntilSec: 103, expiresAtSec: 120 });
  assert.equal(victim.deaths, 1);
  assert.equal(victim.currentKillStreak, 0);
  assert.equal(killer.kills, 1);
  assert.equal(killer.currentKillStreak, 1);
  assert.equal(killer.score.killStreakBest, 1);
  console.log('PASS 1: standard PvP kill pays +30g and drops a 25% pile with a 3s claim and 20s despawn');
}

// 2. A victim with a bounty is a shutdown only in Act 2+
{
  const victimA1 = hero('cobalt', 200, { hasBounty: true });
  const killerA1 = hero('crimson', 0);
  const a1 = resolveHeroDeathGold({ victim: victimA1, killer: killerA1, actPhase: 'ACT1_LAND_GRAB', nowSec: 10 });
  assert.equal(a1.killerGold, 30, 'Act 1 bounty carrier is a normal kill');
  assert.ok(a1.pile && a1.pile.gold === 50);
  assert.equal(victimA1.hasBounty, false, 'bounty skull is cleared on death');

  for (const act of ['ACT2_TURF_WAR', 'ACT3_EXTRACTION'] as const) {
    const victim = hero('cobalt', 201, { hasBounty: true, currentKillStreak: 3 });
    const killer = hero('crimson', 10);
    const out = resolveHeroDeathGold({ victim, killer, actPhase: act, nowSec: 500 });
    assert.equal(out.pvp, true);
    assert.equal(out.stolenGold, 80, `${act}: 40% of 201 rounded down`);
    assert.equal(out.killerGold, 80 + 60, `${act}: 40% + 60g direct`);
    assert.equal(killer.gold, 10 + 140);
    assert.equal(victim.gold, 201 - 80);
    assert.equal(out.pile, null, `${act}: shutdown pays instead of dropping`);
    assert.equal(victim.currentKillStreak, 0);
    assert.equal(killer.kills, 1);
  }

  // Act 2, victim has no bounty: standard drop
  const plain = hero('cobalt', 100);
  const k = hero('crimson', 0);
  const std = resolveHeroDeathGold({ victim: plain, killer: k, actPhase: 'ACT2_TURF_WAR', nowSec: 400 });
  assert.equal(std.killerGold, 30);
  assert.equal(std.pile?.gold, 25);
  console.log('PASS 2: Act 2+ bounty kill steals 40% + 60g with no pile; Act 1 and non-bounty kills drop a pile');
}

// 3. Non-PvP death (mob, fog, hazard, self): nothing drops and gold is kept
{
  for (const killer of [null, hero('cobalt', 0)]) {
    const victim = hero('cobalt', 300, { hasBounty: true, currentKillStreak: 4 });
    const out = resolveHeroDeathGold({ victim, killer, actPhase: 'ACT2_TURF_WAR', nowSec: 200 });
    assert.equal(out.pvp, false);
    assert.equal(out.killerGold, 0);
    assert.equal(out.stolenGold, 0);
    assert.equal(out.pile, null);
    assert.equal(victim.gold, 300, 'gold is kept');
    assert.equal(victim.deaths, 1);
    assert.equal(victim.currentKillStreak, 0);
    assert.equal(victim.hasBounty, false);
  }
  console.log('PASS 3: non-PvP deaths keep all gold and drop nothing');
}

// 4. Tiny gold: no empty pile
{
  const victim = hero('cobalt', 3);
  const out = resolveHeroDeathGold({ victim, killer: hero('crimson', 0), actPhase: 'ACT1_LAND_GRAB', nowSec: 0 });
  assert.equal(out.pile, null);
  assert.equal(victim.gold, 3);
  console.log('PASS 4: no pile when 25% rounds to 0');
}

// 5. canCollectLoot: other team blocked until claimUntilSec
{
  const loot: LootState = {
    id: 'l1',
    kind: 'gold_pile',
    x: 0,
    z: 0,
    value: 50,
    claimTeam: 'crimson',
    claimUntilSec: 103,
    expiresAtSec: 120,
  };
  const crimson = hero('crimson', 0);
  const cobalt = hero('cobalt', 0);
  assert.equal(canCollectLoot(loot, crimson, 101), true, 'killer team can collect during the claim window');
  assert.equal(canCollectLoot(loot, cobalt, 101), false, 'other team is blocked during the claim window');
  assert.equal(canCollectLoot(loot, cobalt, 102.99), false);
  assert.equal(canCollectLoot(loot, cobalt, 103), true, 'anyone can collect once the claim window ends');
  assert.equal(canCollectLoot({ ...loot, claimTeam: null }, cobalt, 101), true, 'unclaimed loot is open');
  console.log('PASS 5: canCollectLoot blocks the other team until claimUntilSec');
}

console.log('=== Wave4B_DeathGold: all passed ===');
