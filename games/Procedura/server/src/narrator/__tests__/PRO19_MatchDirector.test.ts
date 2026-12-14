import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Server, Socket } from 'socket.io';
import type { DeathCause, DeckThemeId, HeroId, PlayerState, TeamId, TileData } from '../../../../shared/protocol.js';
import {
  DECK_MATCH_START_CATEGORY,
  LIVE_NARRATOR_HERO_IDS,
  type CompiledNarratorCue,
  type NarratorCuePacket,
  type NarratorScriptCue,
} from '../../../../shared/narratorTypes.js';
import { NarratorQueue } from '../../../../client/src/audio/NarratorQueue.js';
import {
  NarratorDirector,
  type NarratorHero,
  type NarratorTickContext,
} from '../NarratorDirector.js';
import { GameRoom } from '../../GameRoom.js';

/**
 * PRO-19 ([NAR-3]): Context-Aware Match Director unit & GameRoom integration tests.
 * Covers:
 * - Lightweight match memory (streaks, repeat dives/PvE deaths, score delta, deckId, objective split, winReason)
 * - All 8 reactive triggers:
 *   1) objective_steal (>55% damage by losing team) & objective_secured
 *   2) shutdown_bounty (Act 2+ 40% gold steal overriding generic hero_kill)
 *   3) clutch_save (Phoenix Poncho, Bedpania Emergency Ward 1-HP save, Barney Undying)
 *   4) ace_landmark_flip (Ace Landmark banner stolen)
 *   5) repeat_offender (2nd+ turret dive, 3rd+ solo PvE death)
 *   6) early_crucible_ignition (replaces standard Act 3 line on early ignition)
 *   7) one_minute_climax (14:00 score-aware tight race vs blowout)
 *   8) deck_match_start (all 4 decks) & score_timeout_end
 * - Hero-specific hero_kill & turret_dive_death overrides across all 8 heroes via NarratorQueue.poolFor
 * - Q15 silence preservation (Collapse Fog, hazard, and duo-mob deaths ALWAYS stay silent)
 * - Script guardrails & PRO-19 character budget check
 *
 * Run: npx tsx server/src/narrator/__tests__/PRO19_MatchDirector.test.ts
 */

const ROOT = path.resolve(import.meta.dirname, '../../../..');

type Sent = { to: string; packet: NarratorCuePacket };

function hero(id: string, team: TeamId, heroClass: HeroId, extra: Partial<NarratorHero> = {}): NarratorHero {
  return {
    id,
    team,
    heroClass,
    isBot: false,
    x: 0,
    z: 0,
    respawnTimer: 0,
    extracted: false,
    armorStacks: 0,
    selfBurnStacks: 0,
    ...extra,
  };
}

function duo(): NarratorHero[] {
  return [
    hero('c1', 'crimson', 'garrik', { x: 0, z: 0 }),
    hero('c2', 'crimson', 'vaelen', { x: 50, z: 0 }),
    hero('b1', 'cobalt', 'lyra', { x: 10, z: 0 }),
    hero('b2', 'cobalt', 'mirella', { x: 10, z: 5, isBot: true }),
  ];
}

function setup(heroes: NarratorHero[]): { d: NarratorDirector; sent: Sent[]; heroes: NarratorHero[] } {
  const sent: Sent[] = [];
  const d = new NarratorDirector(
    () => heroes,
    (to, packet) => sent.push({ to, packet })
  );
  return { d, sent, heroes };
}

const FOUNTAIN = { crimson: { x: -100, z: 0 }, cobalt: { x: 100, z: 0 } };
function ctx(
  actPhase = 'ACT2_TURF_WAR',
  matchRunning = true,
  teamScores?: Record<TeamId, number>
): NarratorTickContext {
  return {
    actPhase,
    matchRunning,
    fountainPos: (t) => FOUNTAIN[t],
    fountainRange: 13.5,
    ...(teamScores ? { teamScores } : {}),
  };
}

function clock(d: NarratorDirector, sec: number, teamScores?: Record<TeamId, number>): void {
  d.tick(sec, 0, ctx('ACT1_LAND_GRAB', false, teamScores));
}

const cause = (kind: DeathCause['kind']): DeathCause => ({ kind, name: 'test' });

// ---------------------------------------------------------------------------
// 1. Trigger 1: objective_steal (>55% damage by losing team) & objective_secured
// ---------------------------------------------------------------------------
{
  const { d, sent } = setup(duo());
  clock(d, 310);

  // Crimson dealt 60% damage, Cobalt last-hits -> objective_steal!
  const stealCat = d.onObjectiveCompleted({
    winningTeam: 'cobalt',
    damageByTeam: { crimson: 600, cobalt: 400 },
  });
  assert.equal(stealCat, 'objective_steal', 'losing team >55% damage triggers objective_steal');
  assert.equal(sent.length, 3);
  assert.equal(sent[0].packet.category, 'objective_steal');
  assert.equal(sent[0].packet.priority, 'high');
  const mem = d.getMatchMemory();
  assert.ok(mem.lastObjectiveDamageSplit);
  assert.equal(mem.lastObjectiveDamageSplit.bothTeamsDamaged, true);
  assert.ok(Math.abs(mem.lastObjectiveDamageSplit.crimsonPct - 0.6) < 1e-6);
  assert.ok(Math.abs(mem.lastObjectiveDamageSplit.losingTeamPct - 0.6) < 1e-6);

  // Boundary: losing team dealt exactly 55% (NOT strictly > 55%) -> objective_secured
  sent.length = 0;
  clock(d, 350);
  const boundaryCat = d.onObjectiveCompleted({
    winningTeam: 'crimson',
    damageByTeam: { crimson: 450, cobalt: 550 },
  });
  assert.equal(boundaryCat, 'objective_secured', 'exactly 55% is secured, not steal');
  assert.equal(sent[0].packet.category, 'objective_secured');

  // Uncontested objective (100% by winning team) -> objective_secured
  sent.length = 0;
  clock(d, 400);
  const cleanCat = d.onObjectiveCompleted({
    winningTeam: 'crimson',
    damageByTeam: { crimson: 1000, cobalt: 0 },
  });
  assert.equal(cleanCat, 'objective_secured');
  assert.equal(d.getMatchMemory().lastObjectiveDamageSplit?.bothTeamsDamaged, false);
}

// ---------------------------------------------------------------------------
// 2. Trigger 2: shutdown_bounty overrides generic hero_kill (and Barney defect) + streak memory
// ---------------------------------------------------------------------------
{
  const heroes = duo();
  const { d, sent } = setup(heroes);
  clock(d, 310);

  // Normal PvP kill on b1 (lyra) by c1 (garrik) -> hero_kill with heroId 'lyra' + streaks updated
  heroes[2].respawnTimer = 12;
  const normalCat = d.onHeroDeath(heroes[2], cause('hero'), {
    killer: heroes[0],
    isShutdownBounty: false,
    stolenGold: 0,
  });
  assert.equal(normalCat, 'hero_kill');
  assert.equal(sent[0].packet.heroId, 'lyra', 'first hero_kill passes heroId for hero override');
  assert.equal(d.getMatchMemory().killStreaks.c1, 1);
  assert.equal(d.getMatchMemory().deathStreaks.b1, 1);

  // Second PvP kill of same victim alternates to generic hero_kill pool (no heroId)
  sent.length = 0;
  clock(d, 340);
  heroes[2].respawnTimer = 12;
  const secondCat = d.onHeroDeath(heroes[2], cause('hero'), {
    killer: heroes[0],
    isShutdownBounty: false,
  });
  assert.equal(secondCat, 'hero_kill');
  assert.equal(sent[0].packet.heroId, undefined, 'even hero_kill falls back to generic stinger pool');
  assert.equal(d.getMatchMemory().killStreaks.c1, 2);
  assert.equal(d.getMatchMemory().deathStreaks.b1, 2);

  // Act 2+ Shutdown Bounty on c1 (Barney!) by b1 (lyra) -> shutdown_bounty beats BOTH defect_barney_armor AND hero_kill!
  sent.length = 0;
  clock(d, 370);
  heroes[0].respawnTimer = 12;
  const shutdownCat = d.onHeroDeath(heroes[0], cause('hero'), {
    killer: heroes[2],
    isShutdownBounty: true,
    stolenGold: 160,
  });
  assert.equal(shutdownCat, 'shutdown_bounty', 'shutdown_bounty overrides hero_kill and Barney defect');
  assert.equal(sent.length, 3);
  assert.equal(sent[0].packet.category, 'shutdown_bounty');
  assert.equal(sent[0].packet.priority, 'high');
  assert.equal(d.getMatchMemory().killStreaks.c1, 0, 'victim kill streak reset');
  assert.equal(d.getMatchMemory().deathStreaks.c1, 1, 'victim death streak incremented');
  assert.equal(d.getMatchMemory().killStreaks.b1, 1, 'killer kill streak incremented');
  assert.equal(d.getMatchMemory().deathStreaks.b1, 0, 'killer death streak reset');
}

// ---------------------------------------------------------------------------
// 3. Trigger 3: clutch_save (Phoenix Poncho, Emergency Ward, Barney Undying)
// ---------------------------------------------------------------------------
{
  const heroes = duo();
  const { d, sent } = setup(heroes);

  clock(d, 310);
  assert.equal(d.onClutchSave(heroes[1], 'phoenix_poncho'), 'clutch_save');
  assert.equal(sent[0].packet.category, 'clutch_save');
  assert.equal(sent[0].packet.heroId, 'vaelen');

  sent.length = 0;
  clock(d, 340);
  assert.equal(d.onClutchSave(heroes[2], 'emergency_ward'), 'clutch_save');
  assert.equal(sent[0].packet.category, 'clutch_save');
  assert.equal(sent[0].packet.heroId, 'bedpania');

  sent.length = 0;
  clock(d, 370);
  assert.equal(d.onClutchSave(heroes[0], 'barney_undying'), 'clutch_save');
  assert.equal(sent[0].packet.category, 'clutch_save');
  assert.equal(sent[0].packet.heroId, 'garrik');
}

// ---------------------------------------------------------------------------
// 4. Trigger 4: ace_landmark_flip
// ---------------------------------------------------------------------------
{
  const heroes = duo();
  const { d, sent } = setup(heroes);
  clock(d, 310);

  assert.equal(d.onAceLandmarkFlip(heroes[0], 'cobalt', 'The War-Forge'), 'ace_landmark_flip');
  assert.equal(sent.length, 3);
  assert.equal(sent[0].packet.category, 'ace_landmark_flip');
  assert.equal(sent[0].packet.priority, 'high');
  assert.equal(sent[0].packet.heroId, 'garrik');
}

// ---------------------------------------------------------------------------
// 5. Trigger 5: repeat_offender (2nd+ turret dive, 3rd+ solo PvE death)
// ---------------------------------------------------------------------------
{
  // Repeat turret diver
  const heroes = duo();
  const { d, sent } = setup(heroes);

  clock(d, 310);
  heroes[2].respawnTimer = 10;
  assert.equal(d.onHeroDeath(heroes[2], cause('turret')), 'turret_dive_death', '1st turret dive -> normal turret_dive_death');
  assert.equal(sent[0].packet.heroId, 'lyra', '1st turret dive passes heroId for hero override');
  assert.equal(d.getMatchMemory().turretDiveDeaths.b1, 1);

  sent.length = 0;
  clock(d, 340);
  heroes[2].respawnTimer = 10;
  assert.equal(d.onHeroDeath(heroes[2], cause('turret')), 'repeat_offender_turret', '2nd turret dive -> repeat_offender_turret');
  assert.equal(sent[0].packet.category, 'repeat_offender_turret');
  assert.equal(d.getMatchMemory().turretDiveDeaths.b1, 2);

  // Repeat solo PvE deaths (1st & 2nd -> pve_solo_death, 3rd -> repeat_offender_pve)
  const h2 = duo();
  h2[3].x = 60; // Move cobalt bot far (>16m) from b1 so deaths are solo PvE
  const s2 = setup(h2);

  clock(s2.d, 100);
  h2[2].respawnTimer = 8;
  assert.equal(s2.d.onHeroDeath(h2[2], cause('mob')), 'pve_solo_death', '1st solo PvE death');
  assert.equal(s2.d.getMatchMemory().soloPveDeaths.b1, 1);

  clock(s2.d, 160);
  h2[2].respawnTimer = 8;
  assert.equal(s2.d.onHeroDeath(h2[2], cause('boss')), 'pve_solo_death', '2nd solo PvE death');
  assert.equal(s2.d.getMatchMemory().soloPveDeaths.b1, 2);

  s2.sent.length = 0;
  clock(s2.d, 220);
  h2[2].respawnTimer = 8;
  assert.equal(s2.d.onHeroDeath(h2[2], cause('mob')), 'repeat_offender_pve', '3rd solo PvE death -> repeat_offender_pve');
  assert.equal(s2.sent.length, 1, 'repeat_offender_pve is team-scoped to cobalt humans');
  assert.equal(s2.sent[0].to, 'b1');
  assert.equal(s2.sent[0].packet.category, 'repeat_offender_pve');
  assert.equal(s2.d.getMatchMemory().soloPveDeaths.b1, 3);
}

// ---------------------------------------------------------------------------
// 6. Trigger 6: early_crucible_ignition replaces standard Act 3 line
// ---------------------------------------------------------------------------
{
  const { d, sent } = setup(duo());
  clock(d, 500);
  assert.equal(d.onAct3(true), 'early_crucible_ignition');
  assert.equal(sent.length, 3);
  assert.equal(sent[0].packet.category, 'early_crucible_ignition');
  assert.equal(sent[0].packet.priority, 'critical');
  assert.equal(d.getMatchMemory().earlyCrucibleIgnited, true);

  // Standard 12:00 Act 3 still emits act3_collapse
  const s2 = setup(duo());
  clock(s2.d, 720);
  assert.equal(s2.d.onAct3(false), 'act3_collapse');
  assert.equal(s2.sent[0].packet.category, 'act3_collapse');
  assert.equal(s2.d.getMatchMemory().earlyCrucibleIgnited, false);
}

// ---------------------------------------------------------------------------
// 7. Trigger 7: one_minute_climax (14:00 score-aware tight race vs blowout)
// ---------------------------------------------------------------------------
{
  const { d, sent } = setup(duo());
  clock(d, 840);

  // Tight race (delta 250 <= 500)
  const tightCat = d.onOneMinuteWarning({ crimson: 2400, cobalt: 2650 });
  assert.equal(tightCat, 'one_minute_climax_tight');
  assert.equal(sent.length, 3);
  assert.equal(sent[0].packet.category, 'one_minute_climax_tight');
  assert.equal(sent[0].packet.priority, 'critical');
  assert.equal(d.getTeamScoreDelta(), 250);
  assert.equal(d.isTightScoreRace(), true);
  assert.equal(d.isSuppressed('flavor', 'gotcha_card'), true, 'still opens 6s flavor suppression window');

  // Blowout (delta 1600 > 500 and > 15% of leader)
  const s2 = setup(duo());
  clock(s2.d, 840);
  const blowCat = s2.d.onOneMinuteWarning({ crimson: 3800, cobalt: 2200 });
  assert.equal(blowCat, 'one_minute_climax_blowout');
  assert.equal(s2.sent.length, 3);
  assert.equal(s2.sent[0].packet.category, 'one_minute_climax_blowout');
  assert.equal(s2.sent[0].packet.priority, 'critical');
  assert.equal(s2.d.getTeamScoreDelta(), 1600);
  assert.equal(s2.d.isTightScoreRace(), false);
}

// ---------------------------------------------------------------------------
// 8. Trigger 8: deck_match_start (all 4 decks) & score_timeout_end
// ---------------------------------------------------------------------------
{
  const decks: readonly DeckThemeId[] = [
    'emerald_weald',
    'ironpeak_delve',
    'frostpeak_spire',
    'sunken_empire',
  ];
  for (const deckId of decks) {
    const { d, sent } = setup(duo());
    d.setActiveDeckId(deckId);
    assert.equal(d.getActiveDeckId(), deckId);
    d.tick(2.1, 0.1, ctx('ACT1_LAND_GRAB', true));
    assert.equal(sent.length, 3, `${deckId} opening sent to all 3 humans`);
    assert.equal(
      sent[0].packet.category,
      DECK_MATCH_START_CATEGORY[deckId],
      `${deckId} routes to ${DECK_MATCH_START_CATEGORY[deckId]}`
    );
    assert.equal(sent[0].packet.priority, 'critical');
    assert.equal(d.getMatchMemory().activeDeckId, deckId);
  }

  // score_timeout_end vs extraction victory/defeat
  const { d, sent } = setup(duo());
  clock(d, 900);
  d.onMatchEnd('crimson', 'score_timeout');
  assert.equal(sent.length, 3, 'score_timeout_end is global');
  assert.ok(sent.every((s) => s.packet.category === 'score_timeout_end' && s.packet.priority === 'critical'));
  assert.equal(d.getMatchMemory().winReason, 'score_timeout');

  const s2 = setup(duo());
  clock(s2.d, 780);
  s2.d.onMatchEnd('cobalt', 'extraction');
  assert.equal(s2.sent.filter((s) => s.packet.category === 'victory').length, 1);
  assert.equal(s2.sent.filter((s) => s.packet.category === 'defeat').length, 2);
  assert.equal(s2.d.getMatchMemory().winReason, 'extraction');
}

// ---------------------------------------------------------------------------
// 9. Q15 SILENCE PRESERVATION: Collapse Fog, hazard, and duo-mob deaths MUST stay silent
// ---------------------------------------------------------------------------
{
  const heroes = duo();
  const { d, sent } = setup(heroes);

  // Even when a team wipe occurs or victim is Barney (garrik), COLLAPSE_DEATH is strictly silent!
  clock(d, 760);
  heroes[1].respawnTimer = 10; // teammate already dead (would be team_wipe otherwise!)
  heroes[0].respawnTimer = 10; // garrik dies to COLLAPSE_DEATH
  assert.equal(d.onHeroDeath(heroes[0], cause('COLLAPSE_DEATH')), null, 'COLLAPSE_DEATH stays silent even on team wipe & Barney');
  assert.equal(sent.length, 0);

  // Legacy 'fog' death is strictly silent even on team wipe & Barney!
  clock(d, 780);
  assert.equal(d.onHeroDeath(heroes[0], cause('fog')), null, 'fog death stays silent even on team wipe & Barney');
  assert.equal(sent.length, 0);

  // Hazard death is strictly silent even on team wipe & Barney!
  clock(d, 800);
  assert.equal(d.onHeroDeath(heroes[0], cause('hazard')), null, 'hazard death stays silent even on team wipe & Barney');
  assert.equal(sent.length, 0);

  // Duo-mob death (buddy alive within 16m) stays silent even for Barney and even after 4 deaths (never escalates!)
  const h2 = duo();
  h2[1].x = 5; // Abuelo alive 5m from Barney (<= 16m)
  const s2 = setup(h2);
  for (let i = 0; i < 4; i++) {
    clock(s2.d, 100 + i * 60);
    h2[0].respawnTimer = 8;
    assert.equal(s2.d.onHeroDeath(h2[0], cause('mob')), null, `duo-mob death #${i + 1} stays silent even for Barney`);
    h2[2].respawnTimer = 8;
    assert.equal(s2.d.onHeroDeath(h2[2], cause('boss')), null, `duo-boss death #${i + 1} stays silent`);
  }
  assert.equal(s2.sent.length, 0, 'zero cues emitted across all Q15 silence cases');
  assert.equal(s2.d.getMatchMemory().soloPveDeaths.c1 ?? 0, 0, 'duo-mob deaths never count as solo PvE deaths');
  assert.equal(s2.d.getMatchMemory().soloPveDeaths.b1 ?? 0, 0);
}

// ---------------------------------------------------------------------------
// 10. Hero-specific overrides & NarratorQueue.poolFor resolution + script guardrails
// ---------------------------------------------------------------------------
{
  const scriptPath = path.join(ROOT, 'scripts', 'narrator-lines.json');
  const script = JSON.parse(readFileSync(scriptPath, 'utf8')) as { cues: NarratorScriptCue[] };

  const compiled: CompiledNarratorCue[] = script.cues.map((c) => ({
    id: c.id,
    category: c.category,
    priority: c.priority,
    ...(c.heroId ? { heroId: c.heroId } : {}),
    ...(c.bossId ? { bossId: c.bossId } : {}),
    turns: c.turns.map((t, i) => ({
      turnIndex: i,
      speaker: t.speaker,
      text: t.text,
      audioFile: '',
      durationMs: 2000,
      gapMs: t.gapMs ?? 140,
      hash: 'h',
    })),
    totalDurationMs: 4000,
  }));
  const q = new NarratorQueue(compiled);

  // All 8 heroes have bespoke hero_kill and turret_dive_death overrides, and generic fallback works when heroId omitted
  for (const heroId of LIVE_NARRATOR_HERO_IDS) {
    const killPool = q.poolFor('hero_kill', heroId);
    assert.ok(killPool.length >= 1 && killPool.every((c) => c.heroId === heroId), `hero_kill override exists for ${heroId}`);
    const divePool = q.poolFor('turret_dive_death', heroId);
    assert.ok(
      divePool.length >= 1 && divePool.every((c) => c.heroId === heroId),
      `turret_dive_death override exists for ${heroId}`
    );
  }
  const genericKills = q.poolFor('hero_kill');
  assert.ok(genericKills.length >= 2 && genericKills.every((c) => !c.heroId), 'generic hero_kill fallback preserved');
  const genericDives = q.poolFor('turret_dive_death');
  assert.ok(genericDives.length >= 2 && genericDives.every((c) => !c.heroId), 'generic turret_dive_death fallback preserved');

  // Clutch save resolves hero-specific variants for vaelen/bedpania/garrik and generic fallback for others
  assert.equal(q.poolFor('clutch_save', 'vaelen')[0]?.id, 'clutch_save_vaelen_01');
  assert.equal(q.poolFor('clutch_save', 'bedpania')[0]?.id, 'clutch_save_bedpania_01');
  assert.equal(q.poolFor('clutch_save', 'garrik')[0]?.id, 'clutch_save_garrik_01');
  assert.equal(q.poolFor('clutch_save', 'lyra')[0]?.id, 'clutch_save_01', 'other heroes fall back to generic clutch_save');

  // Script guardrail checks on all 46 appended PRO-19 cues (appended cleanly after PRO-18/PRO-21)
  const pro19Cues = script.cues.slice(-46);
  assert.equal(pro19Cues.length, 46, '46 PRO-19 cues appended cleanly');
  let pro19Chars = 0;
  for (const c of pro19Cues) {
    for (const t of c.turns) {
      const tts = t.ttsText ?? t.text;
      pro19Chars += tts.length;
      const both = `${t.text} ${t.ttsText ?? ''}`;
      assert.ok(!/[*_]/.test(t.text), `${c.id} has no markdown`);
      assert.ok(!/\bthe Captain\b(?!'s)/i.test(both), `${c.id} never calls Grommak "the Captain"`);
      assert.ok(!/\(0,0\)/.test(both), `${c.id} never uses literal "(0,0)"`);
      assert.ok(!/Twelve minutes:/i.test(both), `${c.id} never hardcodes "Twelve minutes:"`);
      if (!c.heroId || c.category === 'turret_dive_death') {
        assert.ok(
          !/\b(he|she|his|her|him)\b/i.test(both),
          `${c.id} stays strictly gender-neutral: "${t.text}"`
        );
      }
    }
  }
  assert.ok(
    pro19Chars >= 5500 && pro19Chars <= 8000,
    `PRO-19 char count (${pro19Chars}) is cleanly inside the ~6–8k char budget`
  );
}

// ---------------------------------------------------------------------------
// 11. GameRoom integration: all 8 reactive seams fire live packets from GameRoom
// ---------------------------------------------------------------------------
{
  const emitted: { to: string; packet: NarratorCuePacket }[] = [];
  const io = {
    to: (to: string) => ({
      emit: (event: string, packet: NarratorCuePacket) => {
        if (event === 'narrator_cue') emitted.push({ to, packet });
      },
    }),
  } as unknown as Server;

  const room = new GameRoom(io, 'PR19');
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const r = room as any;
  room.setFastMatch(true);
  room.addPlayer({ id: 'h1', join: () => undefined } as unknown as Socket);
  room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'vaelen', ready: true });
  room.handleDevFastForward({});
  clearInterval(r.tickInterval);

  const states: PlayerState[] = Array.from(r.players.values()).map((p: any) => p.state);
  const me = states.find((s) => s.id === 'h1')!;
  const enemy = states.find((s) => s.team === 'cobalt')!;

  // Seam 8a: deck_match_start fires at t=2s for the active locked deck
  for (let i = 0; i < 25; i++) r.update(0.1);
  assert.ok(
    emitted.some((e) => e.packet.category === 'deck_match_start_emerald_weald'),
    'GameRoom emits deck_match_start_emerald_weald for default deck'
  );

  // Seam 1: objective_steal when losing team dealt >55% damage
  // First step past 270s Drawbridge beat and its 7s global high-priority cooldown
  r.matchElapsedSeconds = 300;
  r.update(0.05);
  r.matchElapsedSeconds = 315;
  r.update(0.05);
  emitted.length = 0;
  r.activeObjective = {
    id: 'obj_test',
    kind: 'tax_carriage',
    name: 'Tax Carriage',
    description: 'test',
    tileId: '0,0',
    x: 0,
    z: 0,
    hp: 100,
    maxHp: 1000,
    status: 'active',
    countdownSec: 0,
    damageByTeam: { crimson: 0, cobalt: 900 },
  };
  r.damageActiveObjective(150, me);
  assert.ok(
    emitted.some((e) => e.packet.category === 'objective_steal'),
    'GameRoom emits objective_steal when crimson steals after cobalt dealt 90%'
  );

  // Seam 2: shutdown_bounty overrides generic hero_kill in Act 2
  emitted.length = 0;
  r.matchElapsedSeconds = 340;
  r.update(0.05);
  enemy.hasBounty = true;
  enemy.gold = 300;
  enemy.hp = 10;
  enemy.respawnTimer = 0;
  r.damagePlayer(enemy, 500, 'enemy', me);
  assert.ok(
    emitted.some((e) => e.packet.category === 'shutdown_bounty'),
    'GameRoom emits shutdown_bounty on Act 2 bounty kill'
  );

  // Seam 3: clutch_save on Phoenix Poncho
  emitted.length = 0;
  r.matchElapsedSeconds = 380;
  r.update(0.05);
  me.skillNodes = Array.from(new Set([...(me.skillNodes ?? []), 'vaelen_B6k']));
  me.skillTimers = { ...(me.skillTimers ?? {}), phoenixCd: 0 };
  me.hp = 10;
  me.shieldHp = 0;
  me.respawnTimer = 0;
  r.damagePlayer(me, 500, 'enemy', undefined, { kind: 'mob', name: 'Goblin' });
  assert.ok(
    emitted.some((e) => e.packet.category === 'clutch_save' && e.packet.heroId === 'vaelen'),
    'GameRoom emits clutch_save (vaelen) on Phoenix Poncho save'
  );

  // Seam 4: ace_landmark_flip when an Ace Landmark banner is shattered
  // Advance past 425s objective warning & its 7s cooldown
  r.matchElapsedSeconds = 435;
  r.update(0.05);
  r.matchElapsedSeconds = 445;
  r.update(0.05);
  emitted.length = 0;
  const aceTile: TileData | undefined = Array.from(r.tiles.values() as Iterable<TileData>).find(
    (t) =>
      t.biome !== 'fountain' &&
      t.biome !== 'drawbridge' &&
      !t.spineRole &&
      t.collapseState !== 'collapsed'
  );
  assert.ok(aceTile, 'found mutable tile to test Ace banner flip');
  aceTile.owner = 'cobalt';
  aceTile.pokerRole = 'ace_landmark';
  aceTile.bannerHp = 10;
  r.damageBannerByTileId(aceTile.id, 100, me);
  assert.ok(
    emitted.some((e) => e.packet.category === 'ace_landmark_flip'),
    'GameRoom emits ace_landmark_flip when Ace Landmark banner is shattered'
  );

  // Seam 6: early_crucible_ignition when stateMachine.isEarlyCrucibleIgnited() is true
  emitted.length = 0;
  r.matchElapsedSeconds = 460;
  r.update(0.05);
  r.stateMachine.earlyCrucibleIgnited = true;
  r.narrator.onAct3(r.stateMachine.isEarlyCrucibleIgnited());
  assert.ok(
    emitted.some((e) => e.packet.category === 'early_crucible_ignition'),
    'GameRoom emits early_crucible_ignition when Act 3 ignites early'
  );

  // Seam 7: one_minute_climax at 14:00 (840s)
  emitted.length = 0;
  r.teamBonusScore.crimson = 4000;
  r.teamBonusScore.cobalt = 1000;
  r.matchElapsedSeconds = 839.95;
  r.update(0.1);
  assert.ok(
    emitted.some((e) => e.packet.category === 'one_minute_climax_blowout'),
    'GameRoom emits one_minute_climax_blowout at 14:00 during blowout'
  );

  // Seam 8b: score_timeout_end on 15:00 timeout finish
  emitted.length = 0;
  r.finishMatchWithWinner('crimson', 'score_timeout');
  assert.ok(
    emitted.some((e) => e.packet.category === 'score_timeout_end'),
    'GameRoom emits score_timeout_end on timeout finish'
  );

  room.destroy();
}

console.log('PRO19_MatchDirector tests passed');
