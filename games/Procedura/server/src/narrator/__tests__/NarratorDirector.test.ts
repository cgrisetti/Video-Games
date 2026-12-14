import assert from 'node:assert/strict';
import type { Server, Socket } from 'socket.io';
import type { DeathCause, HeroId, PlayerState, TeamId } from '../../../../shared/protocol.js';
import type { NarratorCuePacket } from '../../../../shared/narratorTypes.js';
import { NarratorDirector, type NarratorHero, type NarratorTickContext } from '../NarratorDirector.js';
import { GameRoom } from '../../GameRoom.js';

/**
 * Commentary booth cue director: priority bypass, per-recipient cooldowns, scoping, bot exclusion,
 * death classification and the per-tick triggers (match start, stack thresholds, shop lingering).
 * Run: npx tsx server/src/narrator/__tests__/NarratorDirector.test.ts
 */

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

function setup(heroes: NarratorHero[]): { d: NarratorDirector; sent: Sent[]; heroes: NarratorHero[] } {
  const sent: Sent[] = [];
  const d = new NarratorDirector(
    () => heroes,
    (to, packet) => sent.push({ to, packet })
  );
  return { d, sent, heroes };
}

const FOUNTAIN = { crimson: { x: -100, z: 0 }, cobalt: { x: 100, z: 0 } };
function ctx(actPhase = 'ACT2_TURF_WAR', matchRunning = true): NarratorTickContext {
  return { actPhase, matchRunning, fountainPos: (t) => FOUNTAIN[t], fountainRange: 13.5 };
}

/** Advance the director clock without running the per-tick checks (match not running). */
function clock(d: NarratorDirector, sec: number): void {
  d.tick(sec, 0, ctx('ACT1_LAND_GRAB', false));
}

const cats = (sent: Sent[]): string[] => sent.map((s) => s.packet.category);

// A standard 2v2: crimson = 2 humans, cobalt = 1 human + 1 bot
function duo(): NarratorHero[] {
  return [
    hero('c1', 'crimson', 'garrik', { x: 0, z: 0 }),
    hero('c2', 'crimson', 'vaelen', { x: 50, z: 0 }),
    hero('b1', 'cobalt', 'lyra', { x: 10, z: 0 }),
    hero('bot', 'cobalt', 'mirella', { x: 10, z: 5, isBot: true }),
  ];
}

// 1. match_start fires once, 2 s in, critical + global, never to the bot
{
  const { d, sent } = setup(duo());
  d.tick(1.9, 0.1, ctx('ACT1_LAND_GRAB'));
  assert.equal(sent.length, 0, 'nothing before 2 s');
  d.tick(2.0, 0.1, ctx('ACT1_LAND_GRAB'));
  assert.deepEqual(cats(sent), ['match_start', 'match_start', 'match_start'], 'one per human');
  assert.ok(!sent.some((s) => s.to === 'bot'), 'bots never receive cues');
  assert.equal(sent[0].packet.priority, 'critical');
  assert.equal(sent[0].packet.scope, 'global');
  d.tick(10, 0.1, ctx('ACT1_LAND_GRAB'));
  assert.equal(sent.length, 3, 'match_start only once');
  // Not before the match is running
  const s2 = setup(duo());
  s2.d.tick(5, 0.1, ctx('ACT1_LAND_GRAB', false));
  assert.equal(s2.sent.length, 0, 'no cues while the match is not running');
}

// 2. Critical bypasses cooldowns; high respects 7 s since any cue and 22 s per category
{
  const { d, sent } = setup(duo());
  clock(d, 100);
  d.onMinibossSpawn(); // high
  assert.equal(sent.length, 3);
  clock(d, 101);
  d.onDrawbridge(); // critical: plays 1 s later anyway
  assert.equal(sent.length, 6, 'critical always plays');
  clock(d, 105);
  d.onBoardingPass('pickup'); // high, 4 s after the last cue
  assert.equal(sent.length, 6, 'high blocked within 7 s of any cue');
  clock(d, 108.5);
  d.onBoardingPass('pickup');
  assert.equal(sent.length, 9, 'high plays 7 s after the last cue');
  clock(d, 120);
  d.onBoardingPass('pickup'); // 11.5 s after the same category
  assert.equal(sent.length, 9, 'high blocked within 22 s of the same category');
  clock(d, 131);
  d.onBoardingPass('pickup');
  assert.equal(sent.length, 12, 'high plays again after 22 s');
}

// 3. Flavor needs 14 s since any cue and 45 s per category
{
  const { d, sent } = setup(duo());
  clock(d, 300);
  d.onGotchaCard();
  assert.equal(sent.length, 3);
  clock(d, 310);
  d.onMinibossSpawn(); // high plays (10 s gap)
  assert.equal(sent.length, 6);
  clock(d, 320);
  d.onGotchaCard(); // 10 s after any cue
  assert.equal(sent.length, 6, 'flavor blocked within 14 s of any cue');
  clock(d, 340);
  d.onGotchaCard(); // 30 s after the last gotcha
  assert.equal(sent.length, 6, 'flavor blocked within 45 s of the same category');
  clock(d, 346);
  d.onGotchaCard();
  assert.equal(sent.length, 9, 'flavor plays after 45 s');
}

// 4. Scoping: team cues go to that team's humans; player cues to one player; cooldowns are per recipient
{
  const { d, sent } = setup(duo());
  clock(d, 300);
  d.onMatchEnd('crimson');
  const victory = sent.filter((s) => s.packet.category === 'victory').map((s) => s.to).sort();
  const defeat = sent.filter((s) => s.packet.category === 'defeat').map((s) => s.to);
  assert.deepEqual(victory, ['c1', 'c2'], 'victory to the winning team');
  assert.deepEqual(defeat, ['b1'], 'defeat to the losing team (bot excluded)');
  assert.equal(sent[0].packet.scope, 'team');
  assert.equal(sent[0].packet.targetTeam, 'crimson');

  // Per-recipient cooldown: cobalt's human heard nothing recent from a flavor team cue
  const s2 = setup(duo());
  clock(s2.d, 400);
  s2.d.onUltimateCast('bot'); // Brrr-gitta bot casts R: cobalt team flavor
  assert.deepEqual(s2.sent.map((s) => s.to), ['b1'], 'defect cue goes to the hero team humans only');
  assert.equal(s2.sent[0].packet.heroId, 'mirella');
  s2.d.onMinibossSpawn(); // same second
  assert.deepEqual(
    s2.sent.slice(1).map((s) => s.to).sort(),
    ['c1', 'c2'],
    'b1 is on cooldown (7 s since any cue); crimson humans still hear it'
  );
  s2.d.onUltimateCast('c1'); // Barney's R: no booth line
  assert.equal(s2.sent.length, 3, 'only Brrr-gitta R has a line');
}

// 5. Death classification and precedence
{
  const cause = (kind: DeathCause['kind']): DeathCause => ({ kind, name: 'x' });

  // Team wipe beats turret, defect and everything else
  {
    const heroes = duo();
    const { d, sent } = setup(heroes);
    clock(d, 500);
    heroes[1].respawnTimer = 10; // Abuelo already dead
    heroes[0].respawnTimer = 10; // Barney just died
    assert.equal(d.onHeroDeath(heroes[0], cause('turret')), 'team_wipe');
    assert.equal(sent.length, 3, 'global');
  }
  // Turret dive (teammate alive)
  {
    const heroes = duo();
    const { d } = setup(heroes);
    clock(d, 500);
    heroes[0].respawnTimer = 10;
    assert.equal(d.onHeroDeath(heroes[0], cause('turret')), 'turret_dive_death');
  }
  // Barney's death joke beats solo PvE and hero kill
  {
    const heroes = duo();
    const { d, sent } = setup(heroes);
    clock(d, 500);
    heroes[0].respawnTimer = 10;
    assert.equal(d.onHeroDeath(heroes[0], cause('mob')), 'defect_barney_armor');
    assert.deepEqual(sent.map((s) => s.to).sort(), ['c1', 'c2'], 'defects are team-scoped');
    // ...but when the joke is on cooldown, fall through to the next fitting cue
    clock(d, 520); // 20 s later: flavor category cooldown (45 s) still active
    heroes[0].respawnTimer = 10;
    assert.equal(d.onHeroDeath(heroes[0], cause('hero')), 'hero_kill', 'falls through to hero kill');
  }
  // Abuelo: only his self-burn death gets the joke
  {
    const heroes = duo();
    const { d } = setup(heroes);
    clock(d, 500);
    heroes[1].respawnTimer = 10;
    assert.equal(d.onHeroDeath(heroes[1], cause('self_burn')), 'defect_abuelo_burn');
    const s2 = setup(duo());
    clock(s2.d, 500);
    s2.heroes[1].respawnTimer = 10;
    assert.equal(s2.d.onHeroDeath(s2.heroes[1], cause('fog')), null, 'fog death is silent');
  }
  // Solo PvE death: teammate more than 16 m away -> flavor, team
  {
    const heroes = duo();
    const { d, sent } = setup(heroes);
    clock(d, 500);
    const fung = heroes[2]; // b1 at x=10; the bot teammate is 5 m away
    fung.respawnTimer = 10;
    assert.equal(d.onHeroDeath(fung, cause('mob')), null, 'duo mob death (buddy within 16 m) is silent');
    heroes[3].x = 40; // bot teammate now 30 m away
    assert.equal(d.onHeroDeath(fung, cause('boss')), 'pve_solo_death');
    assert.deepEqual(sent.map((s) => s.to), ['b1'], 'team-scoped to cobalt humans');
    assert.equal(sent[0].packet.priority, 'flavor');
  }
  // Hero kill; hazard silent
  {
    const heroes = duo();
    const { d } = setup(heroes);
    clock(d, 500);
    heroes[2].respawnTimer = 10;
    assert.equal(d.onHeroDeath(heroes[2], cause('hazard')), null, 'hazard death is silent');
    assert.equal(d.onHeroDeath(heroes[2], cause('hero')), 'hero_kill');
  }
  // Precedence list order
  {
    const heroes = duo();
    const { d } = setup(heroes);
    heroes[0].respawnTimer = 10;
    heroes[1].respawnTimer = 10;
    const order = d.classifyDeath(heroes[0], cause('turret')).map((c) => c.category);
    assert.deepEqual(order, ['team_wipe', 'turret_dive_death', 'defect_barney_armor']);
  }
}

// 6. Stack thresholds fire on the rising edge only
{
  const heroes = duo();
  const { d, sent } = setup(heroes);
  d.tick(2, 0, ctx('ACT1_LAND_GRAB')); // match_start out of the way
  sent.length = 0;
  heroes[0].armorStacks = 4;
  d.tick(601, 0.1, ctx('ACT1_LAND_GRAB'));
  assert.equal(sent.length, 0);
  heroes[0].armorStacks = 5;
  d.tick(602, 0.1, ctx('ACT1_LAND_GRAB'));
  assert.deepEqual(cats(sent), ['defect_barney_armor', 'defect_barney_armor'], 'Barney at 5 stacks');
  d.tick(650, 0.1, ctx('ACT1_LAND_GRAB'));
  assert.equal(sent.length, 2, 'staying at 5 does not repeat');

  heroes[1].selfBurnStacks = 3;
  d.tick(651, 0.1, ctx('ACT1_LAND_GRAB'));
  assert.deepEqual(cats(sent).slice(2), ['defect_abuelo_burn', 'defect_abuelo_burn'], 'Abuelo at 3 Self-Burn');
}

// 7. Shop lingering: a human in Fountain range for more than 12 s, Act 2 / 3 only, player-scoped
{
  const heroes = duo();
  heroes[0].x = FOUNTAIN.crimson.x + 3; // c1 at their fountain
  const { d, sent } = setup(heroes);
  d.tick(2, 0, ctx('ACT1_LAND_GRAB')); // match_start out of the way
  sent.length = 0;
  let t = 800;
  for (let i = 0; i < 130; i++) d.tick((t += 0.1), 0.1, ctx('ACT1_LAND_GRAB'));
  assert.equal(sent.filter((s) => s.packet.category === 'shop_linger').length, 0, 'not in Act 1');
  for (let i = 0; i < 115; i++) d.tick((t += 0.1), 0.1, ctx('ACT2_TURF_WAR'));
  assert.equal(sent.length, 0, 'not before 12 s');
  for (let i = 0; i < 10; i++) d.tick((t += 0.1), 0.1, ctx('ACT2_TURF_WAR'));
  assert.deepEqual(sent.map((s) => [s.to, s.packet.category, s.packet.scope]), [['c1', 'shop_linger', 'player']]);
  // A bot lingering never triggers it
  const s2 = setup([hero('bot', 'cobalt', 'lyra', { isBot: true, x: FOUNTAIN.cobalt.x })]);
  for (let i = 0; i < 200; i++) s2.d.tick(900 + i * 0.1, 0.1, ctx('ACT3_EXTRACTION'));
  assert.equal(s2.sent.length, 0, 'bots never linger-trigger');
}

// 8. Fungalina's snare flushing a rival out of brush -> her team hears the smell joke
{
  const { d, sent } = setup(duo());
  clock(d, 1000);
  d.onFungalinaBrushReveal('c1'); // not Fungalina: ignored
  assert.equal(sent.length, 0);
  d.onFungalinaBrushReveal('b1');
  assert.deepEqual(sent.map((s) => [s.to, s.packet.category, s.packet.heroId]), [['b1', 'defect_fungalina_smell', 'lyra']]);
}

// 9. Objective warnings map to their categories
{
  const { d, sent } = setup(duo());
  clock(d, 1100);
  d.onObjectiveWarning('cursed_idol');
  assert.equal(sent[0].packet.category, 'obj_cursed_idol');
  assert.equal(sent[0].packet.priority, 'high');
}

// 10. Integration: a real GameRoom sends match_start to the human socket and nothing to bots
{
  const emitted: { to: string; event: string; packet: NarratorCuePacket }[] = [];
  const io = {
    to: (to: string) => ({
      emit: (event: string, packet: NarratorCuePacket) => {
        if (event === 'narrator_cue') emitted.push({ to, event, packet });
      },
    }),
  } as unknown as Server;
  const room = new GameRoom(io, 'NARR');
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const r = room as any;
  room.setFastMatch(true);
  room.addPlayer({ id: 'h1', join: () => undefined } as unknown as Socket);
  room.handleLobbyUpdate('h1', { team: 'crimson', heroClass: 'garrik', ready: true });
  room.handleDevFastForward({});
  clearInterval(r.tickInterval);
  assert.equal(r.phase, 'playing');
  for (let i = 0; i < 25; i++) r.update(0.1);
  const starts = emitted.filter(
    (e) => e.packet.category === 'match_start' || e.packet.category.startsWith('deck_match_start_')
  );
  assert.equal(starts.length, 1, 'one deck-aware match start for the one human');
  assert.equal(starts[0].packet.category, 'deck_match_start_emerald_weald');
  assert.equal(starts[0].to, 'h1');
  const states: PlayerState[] = Array.from(r.players.values()).map((p: any) => p.state);
  assert.ok(states.some((s) => s.isBot), 'room has bots');
  assert.ok(emitted.every((e) => e.to === 'h1'), 'bots never receive cues');
  // Drawbridge at 4:30 (270s)
  r.matchElapsedSeconds = 269.95;
  r.update(0.1);
  assert.ok(emitted.some((e) => e.packet.category === 'act2_drawbridge'), 'drawbridge cue at 4:30');

  // Grommak dropping the pass on death is not a "drop" cue: the killer picks it up at once,
  // and the "claimed" line should be the one players hear.
  const me = states.find((s) => s.id === 'h1')!;
  r.matchElapsedSeconds = 280;
  r.update(0.05);
  emitted.length = 0;
  r.spawnMiniboss(me.x + 1, me.z);
  const boss = Array.from(r.enemies.values()).find((e: any) => e.isBoss) as any;
  assert.ok(boss, 'Grommak spawned');
  r.matchElapsedSeconds = 310; // past the high-priority cooldowns from the spawn cue
  r.update(0.05);
  boss.leashing = false;
  r.damageEnemy(boss, 999999, me, false);
  r.update(0.05);
  r.update(0.05);
  const afterKill = emitted.map((e) => e.packet.category);
  assert.ok(!afterKill.includes('boarding_pass_drop'), `no drop cue when Grommak dies (got ${afterKill.join(', ')})`);
  assert.ok(me.hasBoardingPass, 'the killer standing on the pass picks it up');
  assert.ok(afterKill.includes('boarding_pass_pickup'), 'players hear the "claimed" line');

  // A hero carrying the pass who dies does trigger the drop cue
  emitted.length = 0;
  r.matchElapsedSeconds = 350;
  r.update(0.05);
  r.damagePlayer(me, 99999, 'enemy', undefined, { kind: 'mob', name: 'a Goblin' });
  assert.ok(
    emitted.some((e) => e.packet.category === 'boarding_pass_drop'),
    'carrier death plays boarding_pass_drop'
  );

  // Fog corruption opens a server-side suppression window blocking immediate low-priority banter
  r.matchElapsedSeconds = 380;
  r.update(0.05);
  r.corruptOuterTileWithAbyssalFog();
  assert.ok(
    r.narrator.isSuppressed('flavor', 'gotcha_card'),
    'fog corruption suppresses flavor banter during dynamic window'
  );
  room.destroy();
}

// 11. Server-side suppression windows around scheduled phase beats & dynamic events (15-min timeline)
{
  const { d, sent } = setup(duo());

  // 7 s before Act 2 Drawbridge (270 s): flavor (8 s lead) is suppressed, high (5 s lead) still allowed
  clock(d, 263);
  assert.equal(d.isSuppressed('flavor', 'gotcha_card'), true, 'flavor suppressed 7 s before drawbridge');
  assert.equal(d.isSuppressed('high', 'hero_kill'), false, 'high not yet suppressed 7 s before drawbridge');
  d.onGotchaCard();
  assert.equal(sent.length, 0, 'gotcha_card blocked before drawbridge');

  // 3 s before Act 2 Drawbridge (270 s): non-scheduled high (hero_kill) is also suppressed
  clock(d, 267);
  assert.equal(d.isSuppressed('high', 'hero_kill'), true, 'non-scheduled high suppressed 3 s before drawbridge');
  d.onHeroDeath(duo()[0], { kind: 'hero', name: 'rival' });
  assert.equal(sent.length, 0, 'hero_kill blocked 3 s before drawbridge');

  // Scheduled beat itself (act2_drawbridge) is NEVER suppressed
  assert.equal(d.isSuppressed('critical', 'act2_drawbridge'), false);
  clock(d, 270);
  d.onDrawbridge();
  assert.equal(sent.length, 3, 'drawbridge fires right on beat');

  // Pre-beat blackout before the 25 s objective warning (425 s), World Boss telegraph (705 s), Act 3 (720 s), 1-min (840 s)
  clock(d, 419);
  assert.equal(d.isSuppressed('flavor', 'shop_linger'), true, 'flavor suppressed before objective warning');
  assert.equal(d.isSuppressed('high', 'obj_alchemical_vault'), false, 'objective warning itself is not suppressed');
  clock(d, 716);
  assert.equal(d.isSuppressed('high', 'hero_kill'), true, 'hero_kill suppressed 4 s before Act 3');
  assert.equal(d.isSuppressed('critical', 'act3_collapse'), false, 'Act 3 collapse is never suppressed');
  clock(d, 835);
  assert.equal(d.isSuppressed('flavor', 'gotcha_card'), true, 'flavor suppressed 5 s before 1-min warning (840s)');

  // Boss-name guard: Grommak-specific 'miniboss_spawn' audio only fires when activeBossId === 'grommak'
  const bossGuard = setup(duo());
  clock(bossGuard.d, 705);
  bossGuard.d.setActiveBossId('balgorath');
  bossGuard.d.onMinibossSpawn();
  assert.ok(
    bossGuard.sent.every((s) => s.packet.category !== 'miniboss_spawn' && s.packet.subtitleOnly === true),
    'Balgorath must never emit Grommak-named miniboss_spawn audio'
  );
  bossGuard.sent.length = 0;
  bossGuard.d.setActiveBossId('skald_vyr');
  bossGuard.d.onMinibossSpawn();
  assert.ok(
    bossGuard.sent.every((s) => s.packet.category !== 'miniboss_spawn' && s.packet.subtitleOnly === true),
    'Skald-Vyr must never emit Grommak-named miniboss_spawn audio'
  );
  bossGuard.sent.length = 0;
  bossGuard.d.setActiveBossId('grommak');
  bossGuard.d.onMinibossSpawn();
  assert.equal(bossGuard.sent.length, 3, 'Grommak emits miniboss_spawn audio normally');
  assert.ok(bossGuard.sent.every((s) => s.packet.category === 'miniboss_spawn'));

  // Dynamic suppression window (e.g. fog shift) blocks flavor & non-scheduled high until expiry, then clears
  const s2 = setup(duo());
  clock(s2.d, 300);
  s2.d.suppressFor(6, 'high');
  s2.d.onGotchaCard();
  s2.d.onBoardingPass('pickup');
  assert.equal(s2.sent.length, 0, 'dynamic suppression blocks flavor and non-scheduled high');
  s2.d.onDrawbridge(); // critical bypasses dynamic suppression
  assert.equal(s2.sent.length, 3, 'critical bypasses dynamic suppression');
  clock(s2.d, 312); // past the 6 s dynamic window AND the 7 s high cooldown from the drawbridge cue at 300
  s2.d.onBoardingPass('pickup');
  assert.equal(s2.sent.length, 6, 'resumes cleanly once dynamic suppression expires');
  s2.d.reset();
  assert.equal(s2.d.isSuppressed('flavor', 'gotcha_card'), false, 'reset clears suppression windows');
}

// 12. Placecraft narrator bugs: per-player tile_discovery tracking & specialist_gag attribution
{
  const heroes = duo(); // c1 (crimson), c2 (crimson), b1 (cobalt), bot (cobalt bot)
  const { d, sent } = setup(heroes);
  clock(d, 100);

  // Player A (c1) discovers emerald_weald_06_a -> receives subtitleOnly tile_discovery
  assert.equal(d.onTileDiscovery(heroes[0], 'emerald_weald_06_a'), true, 'Player A discovers tile');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'c1');
  assert.equal(sent[0].packet.category, 'tile_discovery');
  assert.equal(sent[0].packet.cardId, 'emerald_weald_06');

  // Player A re-entering another copy (_b) is blocked for the rest of the match
  clock(d, 160);
  assert.equal(d.onTileDiscovery(heroes[0], 'emerald_weald_06_b'), false, 'Player A does not hear same tile twice');

  // Player B (c2) entering the SAME card archetype STILL receives their own tile_discovery cue!
  assert.equal(d.onTileDiscovery(heroes[1], 'emerald_weald_06_a'), true, 'Player B still receives tile_discovery');
  assert.equal(sent.length, 2);
  assert.equal(sent[1].to, 'c2');
  assert.equal(sent[1].packet.category, 'tile_discovery');
  assert.equal(sent[1].packet.cardId, 'emerald_weald_06');

  // Player B re-entering the same card archetype is then blocked
  clock(d, 220);
  assert.equal(d.onTileDiscovery(heroes[1], 'emerald_weald_06_b'), false, 'Player B blocked on repeat');

  // Player C (b1 on opposite team) also receives their own discovery cue
  assert.equal(d.onTileDiscovery(heroes[2], 'emerald_weald_06_a'), true, 'Opponent human also receives tile_discovery');
  assert.equal(sent[sent.length - 1].to, 'b1');

  // reset() clears per-player discovery memory
  d.reset();
  clock(d, 100);
  assert.equal(d.onTileDiscovery(heroes[0], 'emerald_weald_06_a'), true, 'reset clears per-player discovery tracking');

  // Specialist gag preserves `${assignment.displayName}:` attribution
  const g = setup(duo());
  clock(g.d, 120);
  assert.equal(g.d.onSpecialistGag(g.heroes[0], 'emerald_weald_06'), true);
  assert.equal(g.sent.length, 2, 'team-scoped to crimson humans c1 and c2');
  const defaultGagText = g.sent[0].packet.customTurns?.[0]?.text ?? '';
  assert.ok(
    /^[^:]+:\s+.+/.test(defaultGagText) && defaultGagText.includes(': '),
    `specialist_gag preserves "DisplayName: " attribution (got "${defaultGagText}")`
  );

  // Custom line also preserves attribution without double-prefixing
  clock(g.d, 180);
  assert.equal(g.d.onSpecialistGag(g.heroes[0], 'emerald_weald_06', 'Slammed the toll-boom!'), true);
  const customGagText = g.sent[g.sent.length - 1].packet.customTurns?.[0]?.text ?? '';
  const displayNamePrefix = defaultGagText.split(':')[0] + ':';
  assert.equal(customGagText, `${displayNamePrefix} Slammed the toll-boom!`);

  clock(g.d, 240);
  assert.equal(
    g.d.onSpecialistGag(g.heroes[0], 'emerald_weald_06', `${displayNamePrefix} Already attributed!`),
    true
  );
  const preAttributedText = g.sent[g.sent.length - 1].packet.customTurns?.[0]?.text ?? '';
  assert.equal(preAttributedText, `${displayNamePrefix} Already attributed!`, 'never double-prefixes displayName');
}

// 13. Grommak onBossKill emits boss_kill while preserving boarding_pass_pickup timing
{
  const { d, sent } = setup(duo());
  clock(d, 740);
  d.setActiveBossId('grommak');
  d.onBossKill('grommak');
  assert.equal(sent.length, 3, 'Grommak boss_kill sent to all 3 humans');
  assert.ok(sent.every((s) => s.packet.category === 'boss_kill' && s.packet.bossId === 'grommak'));
  // Immediate boarding_pass_pickup on the same tick is NOT blocked by high cooldown (preserveAnyCooldown)
  d.onBoardingPass('pickup');
  assert.equal(sent.length, 6, 'boarding_pass_pickup still fires immediately after Grommak boss_kill');
}

console.log('NarratorDirector tests passed');
