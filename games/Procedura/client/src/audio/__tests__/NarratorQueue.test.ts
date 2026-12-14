import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NarratorQueue, buildTurnSchedule, NARRATOR_QUEUE_CONFIG } from '../NarratorQueue.js';
import {
  DEFECT_CATEGORY_HERO,
  FUTURE_NARRATOR_HERO_IDS,
  NARRATOR_CATEGORIES,
  NARRATOR_HERO_IDS,
  computeTurnTimeline,
  type CompiledNarratorCue,
  type NarratorCategory,
  type NarratorCuePacket,
  type NarratorManifest,
  type NarratorPriority,
} from '../../../../shared/narratorTypes.js';

/**
 * Commentary booth queue: shuffle bag, critical interrupt, 2.5 s high TTL, flavor drop,
 * hero filtering and the turn timeline (including negative gaps).
 * Run: npx tsx client/src/audio/__tests__/NarratorQueue.test.ts
 */

function cue(id: string, category: NarratorCategory, priority: NarratorPriority, heroId?: string): CompiledNarratorCue {
  return {
    id,
    category,
    priority,
    ...(heroId ? { heroId: heroId as CompiledNarratorCue['heroId'] } : {}),
    turns: [
      { turnIndex: 0, speaker: 'straight', text: `${id} a`, audioFile: '', durationMs: 2000, gapMs: 140, hash: 'h' },
      { turnIndex: 1, speaker: 'chaos', text: `${id} b`, audioFile: '', durationMs: 1500, gapMs: 140, hash: 'h' },
    ],
    totalDurationMs: 3640,
  };
}

const pkt = (category: NarratorCategory, priority: NarratorPriority, heroId?: string): NarratorCuePacket => ({
  category,
  priority,
  scope: 'global',
  timestamp: 0,
  ...(heroId ? { heroId: heroId as NarratorCuePacket['heroId'] } : {}),
});

/** Deterministic RNG */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

// 1. Shuffle bag: every line before a repeat, never the same line twice in a row (across refills too)
{
  const pool = ['k1', 'k2', 'k3', 'k4'].map((id) => cue(id, 'hero_kill', 'high'));
  for (let seed = 1; seed <= 40; seed++) {
    const q = new NarratorQueue(pool, seeded(seed));
    const picks: string[] = [];
    for (let i = 0; i < 40; i++) picks.push(q.pickCue('hero_kill')!.id);
    for (let round = 0; round < 10; round++) {
      const slice = picks.slice(round * 4, round * 4 + 4);
      assert.equal(new Set(slice).size, 4, `seed ${seed} round ${round}: each line once per bag`);
    }
    for (let i = 1; i < picks.length; i++) {
      assert.notEqual(picks[i], picks[i - 1], `seed ${seed}: no back-to-back repeat at ${i}`);
    }
  }
  // A single-line pool just repeats
  const one = new NarratorQueue([cue('solo', 'gotcha_card', 'flavor')]);
  assert.equal(one.pickCue('gotcha_card')?.id, 'solo');
  assert.equal(one.pickCue('gotcha_card')?.id, 'solo');
  assert.equal(one.pickCue('victory'), null, 'no lines -> null');
}

// 2. Hero filtering: hero lines first, generic fallback, never another hero's lines
{
  const q = new NarratorQueue([
    cue('gen1', 'hero_kill', 'high'),
    cue('gen2', 'hero_kill', 'high'),
    cue('barney_kill', 'hero_kill', 'high', 'garrik'),
    cue('abuelo_burn', 'defect_abuelo_burn', 'flavor', 'vaelen'),
  ]);
  for (let i = 0; i < 5; i++) assert.equal(q.pickCue('hero_kill', 'garrik')?.id, 'barney_kill', 'hero lines win');
  const lyra = new Set([q.pickCue('hero_kill', 'lyra')?.id, q.pickCue('hero_kill', 'lyra')?.id]);
  assert.deepEqual([...lyra].sort(), ['gen1', 'gen2'], 'no hero lines -> generic');
  assert.equal(q.pickCue('defect_abuelo_burn', 'garrik'), null, "never another hero's defect lines");
  assert.equal(q.pickCue('defect_abuelo_burn', 'vaelen')?.id, 'abuelo_burn');
  assert.equal(q.pickCue('defect_abuelo_burn')?.id, 'abuelo_burn', 'no hero given -> any line of the category');
}

const allCats = NARRATOR_CATEGORIES.map((c, i) => cue(`c${i}`, c, 'high'));

// 3. Critical interrupts and clears a queued high cue
{
  const q = new NarratorQueue(allCats);
  let d = q.offer(pkt('hero_kill', 'high'), 0);
  assert.equal(d.action, 'play');
  d = q.offer(pkt('miniboss_spawn', 'high'), 100);
  assert.equal(d.action, 'queued', 'high waits while busy');
  assert.ok(q.hasQueued);
  d = q.offer(pkt('act2_drawbridge', 'critical'), 200);
  assert.equal(d.action, 'play');
  assert.ok(d.action === 'play' && d.interrupt, 'critical interrupts');
  assert.ok(!q.hasQueued, 'critical clears the queued high cue');
  assert.equal(q.current?.category, 'act2_drawbridge');
  assert.equal(q.complete(4000), null, 'nothing left to play');
  // Critical ignores the client category cooldown
  d = q.offer(pkt('act2_drawbridge', 'critical'), 5000);
  assert.ok(d.action === 'play' && !d.interrupt, 'critical plays again, no interrupt when idle');
}

// 4. High: 1-slot queue with a 2.5 s TTL; newest replaces the slot
{
  const q = new NarratorQueue(allCats);
  q.offer(pkt('hero_kill', 'high'), 0);
  q.offer(pkt('miniboss_spawn', 'high'), 1000);
  q.offer(pkt('team_wipe', 'high'), 1500); // replaces miniboss in the single slot
  const next = q.complete(1500 + NARRATOR_QUEUE_CONFIG.highQueueTtlMs - 1);
  assert.equal(next?.category, 'team_wipe', 'fresh queued high plays when the booth frees up');
  assert.equal(q.current?.category, 'team_wipe');

  const q2 = new NarratorQueue(allCats);
  q2.offer(pkt('hero_kill', 'high'), 0);
  q2.offer(pkt('miniboss_spawn', 'high'), 1000);
  assert.equal(q2.complete(1000 + NARRATOR_QUEUE_CONFIG.highQueueTtlMs + 1), null, 'stale (> 2.5 s) queued high is dropped');
  assert.ok(!q2.isBusy);
}

// 5. Flavor drops when busy or within 8 s after banter ends; cooldown parity: 22 s high vs 35 s flavor
{
  assert.equal(NARRATOR_QUEUE_CONFIG.highCategoryCooldownMs, 22000, 'high client category cooldown matches server 22 s');
  assert.equal(NARRATOR_QUEUE_CONFIG.flavorCategoryCooldownMs, 35000, 'flavor client category cooldown stays 35 s');

  const q = new NarratorQueue(allCats);
  q.offer(pkt('hero_kill', 'high'), 0);
  let d = q.offer(pkt('gotcha_card', 'flavor'), 500);
  assert.deepEqual(d, { action: 'drop', reason: 'busy' });
  q.complete(4000);
  d = q.offer(pkt('gotcha_card', 'flavor'), 4000 + 7999);
  assert.deepEqual(d, { action: 'drop', reason: 'quiet' }, 'quiet window after banter');
  d = q.offer(pkt('gotcha_card', 'flavor'), 4000 + 8000);
  assert.equal(d.action, 'play', 'flavor plays once the quiet window passes');
  q.complete(20000);
  d = q.offer(pkt('gotcha_card', 'flavor'), 12000 + 34999);
  assert.deepEqual(d, { action: 'drop', reason: 'cooldown' }, '35 s client cooldown per flavor category');
  d = q.offer(pkt('gotcha_card', 'flavor'), 12000 + 35000);
  assert.equal(d.action, 'play');

  // High uses 22 s client cooldown (aligned with server NARRATOR_DIRECTOR_CONFIG.high.perCategorySec)
  const q2 = new NarratorQueue(allCats);
  q2.offer(pkt('hero_kill', 'high'), 0);
  q2.complete(3000);
  assert.deepEqual(q2.offer(pkt('hero_kill', 'high'), 21999), { action: 'drop', reason: 'cooldown' });
  assert.equal(q2.offer(pkt('hero_kill', 'high'), 22000).action, 'play', 'high replays at 22 s');

  // canAccept / recordStarted (SpeechArbiter path) enforces identical 22 s high vs 35 s flavor parity
  const qArb = new NarratorQueue(allCats);
  assert.deepEqual(qArb.canAccept(pkt('boarding_pass_pickup', 'high'), 10000), { ok: true });
  qArb.recordStarted('boarding_pass_pickup', 10000);
  assert.deepEqual(qArb.canAccept(pkt('boarding_pass_pickup', 'high'), 31999), { ok: false, reason: 'cooldown' });
  assert.deepEqual(qArb.canAccept(pkt('boarding_pass_pickup', 'high'), 32000), { ok: true });

  qArb.recordStarted('gotcha_card', 10000);
  assert.deepEqual(qArb.canAccept(pkt('gotcha_card', 'flavor'), 44999), { ok: false, reason: 'cooldown' });
  assert.deepEqual(qArb.canAccept(pkt('gotcha_card', 'flavor'), 45000), { ok: true });

  // Unknown lines are dropped, not queued
  const q3 = new NarratorQueue([cue('x', 'hero_kill', 'high')]);
  assert.deepEqual(q3.offer(pkt('victory', 'critical'), 0), { action: 'drop', reason: 'no_lines' });
}

// 6. Timeline math: default gap, negative gap (interruption), the 150 ms floor, decoded durations
{
  const turns = [
    { durationMs: 2000, gapMs: 140 },
    { durationMs: 1500, gapMs: 140 },
  ];
  const s = buildTurnSchedule(turns, 10);
  assert.ok(Math.abs(s.starts[0] - 10.02) < 1e-9, 'turn 0 at now + 0.02');
  assert.ok(Math.abs(s.starts[1] - (10.02 + 2 + 0.14)) < 1e-9, 'turn 1 after turn 0 ends + gap');
  assert.ok(Math.abs(s.endSec - (10.02 + 2 + 0.14 + 1.5)) < 1e-9);

  const cut = buildTurnSchedule(
    [
      { durationMs: 2000, gapMs: 140 },
      { durationMs: 1500, gapMs: -120 },
    ],
    0
  );
  assert.ok(Math.abs(cut.starts[1] - (0.02 + 2 - 0.12)) < 1e-9, 'negative gap starts before the previous turn ends');
  assert.ok(cut.starts[1] < cut.ends[0], 'turns overlap');

  const floor = buildTurnSchedule(
    [
      { durationMs: 100, gapMs: 140 },
      { durationMs: 1000, gapMs: -5000 },
    ],
    0
  );
  assert.ok(Math.abs(floor.starts[1] - (0.02 + 0.15)) < 1e-9, 'never sooner than 150 ms after the previous start');

  // Overlap: a long turn 0 with a short interrupting turn 1 -> the end is turn 0's end
  const overlap = buildTurnSchedule(
    [
      { durationMs: 4000, gapMs: 140 },
      { durationMs: 500, gapMs: -3000 },
    ],
    0
  );
  assert.ok(Math.abs(overlap.endSec - 4.02) < 1e-9, 'end time covers the longest-running turn');

  // Decoded buffer durations win over the manifest estimate
  const decoded = buildTurnSchedule(turns, 0, [1.0, null]);
  assert.ok(Math.abs(decoded.starts[1] - (0.02 + 1.0 + 0.14)) < 1e-9);

  // Shared manifest math matches (relative to turn 0)
  const shared = computeTurnTimeline([
    { durationMs: 2000, gapMs: 140 },
    { durationMs: 1500, gapMs: -120 },
  ]);
  assert.deepEqual(shared.starts, [0, 1880]);
  assert.equal(shared.totalMs, 3380);
}

// 7. The shipped manifest is valid: 145 cues (PRO-21 + PRO-18 cadence archetypes + PRO-19 reactive/hero overrides),
//    every category covered, totals match the timeline, 75 preserved voiced .mp3 clips exist on disk (0 orphans)
//    pending ElevenLabs TTS credit top-up, and 0 stale/lying lines remain.
{
  const manifestUrl = new URL('../../../public/audio/narrator/manifest.json', import.meta.url);
  const narratorDir = path.dirname(fileURLToPath(manifestUrl));
  const manifest = JSON.parse(readFileSync(manifestUrl, 'utf8')) as NarratorManifest;
  assert.equal(manifest.cues.length, 145, '145-cue script (PRO-21 + PRO-18 stingers/banter/showpieces + PRO-19 reactive/hero)');
  assert.equal(new Set(manifest.cues.map((m) => m.id)).size, 145, 'unique cue ids');
  assert.equal(manifest.provider, 'elevenlabs', 'manifest preserves elevenlabs provider');
  assert.equal(manifest.voices.straight.voiceId, 'XFyXmz7I3imbpICiAP2b', 'Alistair voice id preserved');
  assert.equal(manifest.voices.chaos.voiceId, 'JFoSZgyGMQwsGPC44R11', 'Cecil voice id preserved');
  for (const c of NARRATOR_CATEGORIES) {
    assert.ok(manifest.cues.some((m) => m.category === c), `category ${c} has lines`);
  }
  const referencedFiles = new Set<string>();
  for (const m of manifest.cues) {
    assert.equal(m.totalDurationMs, computeTurnTimeline(m.turns).totalMs, `${m.id} total matches timeline`);
    assert.ok(m.cadence === 'stinger' || m.cadence === 'banter' || m.cadence === 'showpiece', `${m.id} has valid cadence`);
    for (const t of m.turns) {
      const minTurnMs = m.cadence === 'stinger' ? 600 : 1500;
      assert.ok(t.durationMs >= minTurnMs && t.text.length > 0, `${m.id}#${t.turnIndex} duration/text valid`);
      if (t.audioFile) {
        referencedFiles.add(path.basename(t.audioFile));
        assert.ok(existsSync(path.join(narratorDir, t.audioFile)), `${t.audioFile} exists on disk`);
      }
    }
  }
  const diskMp3s = readdirSync(narratorDir).filter((f) => f.endsWith('.mp3'));
  assert.equal(referencedFiles.size, 75, '75 accurate preserved voiced turns on disk (pending Stage 2 TTS bake)');
  assert.equal(diskMp3s.length, referencedFiles.size, 'zero orphaned .mp3 files in client/public/audio/narrator');
  const drawbridge = manifest.cues.filter((m) => m.category === 'act2_drawbridge');
  assert.ok(drawbridge.some((c) => c.turns.some((t) => t.gapMs === -120)), 'drawbridge banter has a -120 ms interruption');
  // Joke defects: two per hero, all 8 heroes, each tagged with its own hero
  const defects = manifest.cues.filter((m) => m.category.startsWith('defect_'));
  assert.equal(defects.length, 16);
  for (const m of defects) assert.equal(m.heroId, DEFECT_CATEGORY_HERO[m.category], `${m.id} hero matches its category`);
  for (const h of NARRATOR_HERO_IDS) {
    assert.equal(defects.filter((m) => m.heroId === h).length, 2, `${h} has two defect cues`);
  }
  assert.equal(FUTURE_NARRATOR_HERO_IDS.length, 0);
  // Turret & solo PvE lines fit every hero (strictly gender-neutral); pass-drop turn 0 names the fallen carrier
  const turret = manifest.cues.filter((m) => m.category === 'turret_dive_death');
  assert.ok(turret.every((m) => m.turns.every((t) => !/\b(he|she|his|her|him)\b/i.test(t.text))), 'turret lines are gender-neutral');
  const soloPve = manifest.cues.filter((m) => m.category === 'pve_solo_death');
  assert.ok(soloPve.every((m) => m.turns.every((t) => !/\b(he|she|his|her|him)\b/i.test(t.text))), 'solo PvE lines are gender-neutral');
  const passDrop = manifest.cues.filter((m) => m.category === 'boarding_pass_drop');
  assert.ok(passDrop.length >= 3 && passDrop.every((m) => /carrier/i.test(m.turns[0].text)), 'pass-drop lines name the fallen carrier');
  // Only defect cues and PRO-19 hero-override categories carry heroId, and every override category keeps generic fallbacks
  const allowedHeroOverrideCats = new Set(['hero_kill', 'turret_dive_death', 'clutch_save']);
  assert.ok(
    manifest.cues
      .filter((m) => !m.category.startsWith('defect_') && !allowedHeroOverrideCats.has(m.category))
      .every((m) => !m.heroId),
    'non-defect, non-override categories stay hero-agnostic'
  );
  for (const cat of allowedHeroOverrideCats) {
    assert.ok(
      manifest.cues.some((m) => m.category === cat && !m.heroId),
      `${cat} retains generic fallback cues alongside hero-specific overrides`
    );
  }
  // Subtitles carry no markdown emphasis and zero stale/lying text
  for (const m of manifest.cues) for (const t of m.turns) assert.ok(!/[*_]/.test(t.text), `${m.id} subtitle is plain text`);
  const text = manifest.cues.flatMap((m) => m.turns.map((t) => t.text)).join(' ');
  assert.ok(text.includes('Grommak'), 'the miniboss is Grommak');
  assert.ok(!/\bthe Captain\b(?!'s)/.test(text), 'nobody calls Grommak "the Captain"');
  assert.ok(!text.includes('twelve minutes'), 'manifest uses 15 minutes, not stale twelve minutes');
  assert.ok(!text.includes('Seven minutes:'), 'manifest has no stale Seven minutes timing');
  assert.ok(!text.includes('Twelve minutes:'), 'manifest has no hardcoded Twelve minutes boss prefix');
  assert.ok(!text.includes('(0,0)'), 'manifest says the Crucible, not literal (0,0)');
  assert.ok(!text.includes('at the fountain') && !text.includes('cleaning the fountain'), 'manifest says the Crucible, not stale fountain');
  assert.ok(!text.includes('perished at once'), 'manifest uses current Barnaby strike trigger');
}

console.log('NarratorQueue tests passed');
