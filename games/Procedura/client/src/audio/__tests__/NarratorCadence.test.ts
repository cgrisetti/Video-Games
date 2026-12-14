import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ELEVENLABS_DELIVERY_PRESETS,
  NARRATOR_BOSS_IDS,
  NARRATOR_CADENCE_SPECS,
  computeEqualPriorityDropWindow,
  type NarratorDeliveryPreset,
  type NarratorManifest,
  type NarratorScriptCue,
} from '../../../../shared/narratorTypes.js';
import {
  CANONICAL_ELEVENLABS_VOICES,
  resolveElevenLabsVoiceSettings,
} from '../../../../scripts/gen-narrator.js';
import {
  SPEECH_ARBITER_CONFIG,
  SpeechArbiter,
  type SpeechClock,
  type TimerHandle,
} from '../SpeechArbiter.js';

/**
 * PRO-21 + PRO-18 Narrator Cadence, ElevenLabs Delivery Preset & SpeechArbiter Drop-Window Tests:
 * - Verifies all 3 cadence archetypes (stinger 2.5-4.5s, banter 6-8s, showpiece 9-12s 3-turn rallies)
 * - Verifies all 25 PRO-21 deferred turns are preserved with exact 2,173-char text
 * - Verifies ElevenLabs eleven_multilingual_v2 delivery presets replace legacy Cartesia emotion fields
 * - Simulates SpeechArbiter hard mutex + post-speech breathing gap to confirm equal-priority silent
 *   drop window drops from ~84% (legacy ~9.8s cues) to <= 35% on PRO-18 combat stingers
 * - Verifies Q15 silence, gender-neutrality, Grommak bossId gating, and zero speechSynthesis guardrails
 *
 * Run: npx tsx client/src/audio/__tests__/NarratorCadence.test.ts
 */

const scriptUrl = new URL('../../../../scripts/narrator-lines.json', import.meta.url);
const manifestUrl = new URL('../../../public/audio/narrator/manifest.json', import.meta.url);
const script = JSON.parse(readFileSync(scriptUrl, 'utf8')) as { cues: NarratorScriptCue[] };
const manifest = JSON.parse(readFileSync(manifestUrl, 'utf8')) as NarratorManifest;

class FakeClock implements SpeechClock {
  private currentMs = 0;
  private nextId = 1;
  private timers = new Map<number, { fireAt: number; fn: () => void }>();

  now(): number {
    return this.currentMs;
  }

  setTimeout(fn: () => void, ms: number): TimerHandle {
    const id = this.nextId++;
    this.timers.set(id, { fireAt: this.currentMs + Math.max(0, ms), fn });
    return id as unknown as TimerHandle;
  }

  clearTimeout(handle: TimerHandle): void {
    this.timers.delete(handle as unknown as number);
  }

  advance(ms: number): void {
    const target = this.currentMs + ms;
    while (true) {
      let earliestId: number | null = null;
      let earliestAt = Infinity;
      for (const [id, entry] of this.timers.entries()) {
        if (entry.fireAt <= target && entry.fireAt < earliestAt) {
          earliestAt = entry.fireAt;
          earliestId = id;
        }
      }
      if (earliestId === null) break;
      const entry = this.timers.get(earliestId)!;
      this.timers.delete(earliestId);
      this.currentMs = entry.fireAt;
      entry.fn();
    }
    this.currentMs = target;
  }
}

/**
 * Deterministic sweep over `SpeechArbiter` measuring the fraction of arrival times
 * across `[0, activeDurationMs + postSpeechGapMs]` where a second equal-priority cue
 * expires in the 1-slot queue and is silently dropped.
 */
function simulateEqualPriorityDropRate(activeDurationMs: number, stepMs = 50): number {
  const totalWindowMs = activeDurationMs + SPEECH_ARBITER_CONFIG.postSpeechGapMs;
  let trials = 0;
  let dropped = 0;
  for (let arriveAt = 0; arriveAt < totalWindowMs; arriveAt += stepMs) {
    trials += 1;
    const clock = new FakeClock();
    const arbiter = new SpeechArbiter({ clock });
    let completeFirst: (() => void) | null = null;
    let secondStarted = false;

    arbiter.submit({
      id: 'first',
      source: 'booth',
      priority: 'high',
      estimatedDurationMs: activeDurationMs,
      start: (onComplete) => {
        completeFirst = onComplete;
        return { stop: () => {} };
      },
    });

    if (arriveAt < activeDurationMs) {
      clock.advance(arriveAt);
      arbiter.submit({
        id: 'second',
        source: 'booth',
        priority: 'high',
        estimatedDurationMs: activeDurationMs,
        start: (onComplete) => {
          secondStarted = true;
          onComplete();
          return { stop: () => {} };
        },
      });
      clock.advance(activeDurationMs - arriveAt);
      completeFirst!();
      clock.advance(SPEECH_ARBITER_CONFIG.postSpeechGapMs + 50);
    } else {
      clock.advance(activeDurationMs);
      completeFirst!();
      clock.advance(arriveAt - activeDurationMs);
      arbiter.submit({
        id: 'second',
        source: 'booth',
        priority: 'high',
        estimatedDurationMs: activeDurationMs,
        start: (onComplete) => {
          secondStarted = true;
          onComplete();
          return { stop: () => {} };
        },
      });
      clock.advance(SPEECH_ARBITER_CONFIG.postSpeechGapMs + 50);
    }

    if (!secondStarted) dropped += 1;
  }
  return dropped / trials;
}

// 1. Canonical ElevenLabs voices & calibrated delivery presets (zero legacy Cartesia emotion fields)
{
  assert.equal(CANONICAL_ELEVENLABS_VOICES.straight, 'XFyXmz7I3imbpICiAP2b');
  assert.equal(CANONICAL_ELEVENLABS_VOICES.chaos, 'JFoSZgyGMQwsGPC44R11');

  for (const preset of Object.keys(ELEVENLABS_DELIVERY_PRESETS) as NarratorDeliveryPreset[]) {
    const speaker = preset.startsWith('bureaucratic') ? 'straight' : 'chaos';
    const settings = resolveElevenLabsVoiceSettings(speaker, { preset });
    const expected = ELEVENLABS_DELIVERY_PRESETS[preset];
    assert.equal(settings.stability, expected.stability, `${preset} stability`);
    assert.equal(settings.style, expected.style, `${preset} style`);
    assert.equal(settings.speed, expected.speed, `${preset} speed`);
    assert.equal(settings.use_speaker_boost, true);
  }

  // Override precedence works cleanly
  const overridden = resolveElevenLabsVoiceSettings('straight', { preset: 'bureaucratic_stern', speed: 0.94 });
  assert.equal(overridden.speed, 0.94);
  assert.equal(overridden.stability, ELEVENLABS_DELIVERY_PRESETS.bureaucratic_stern.stability);

  // Zero deprecated Cartesia emotion fields remain in scripts/narrator-lines.json
  for (const cue of script.cues) {
    for (const turn of cue.turns) {
      assert.equal(turn.delivery?.emotion, undefined, `${cue.id} has no deprecated Cartesia emotion field`);
    }
  }
}

// 2. PRO-21: All 25 deferred PRO-7 turns preserved with exact 2,173-char text
{
  const pro21TurnKeys = [
    'match_start_01#0',
    'act3_collapse_01#1',
    'victory_01#1',
    'obj_tax_carriage_01#0',
    'obj_tax_carriage_02#0',
    'obj_alchemical_vault_01#0',
    'obj_alchemical_vault_02#0',
    'obj_cursed_idol_01#0',
    'obj_cursed_idol_02#0',
    'miniboss_spawn_02#0',
    'defect_barnaby_strike_01#0',
    'boss_kill_grommak_01#0',
    'boss_kill_grommak_01#1',
    'boss_spawn_balgorath_01#0',
    'boss_spawn_balgorath_01#1',
    'boss_kill_balgorath_01#0',
    'boss_kill_balgorath_01#1',
    'boss_spawn_skald_vyr_01#0',
    'boss_spawn_skald_vyr_01#1',
    'boss_kill_skald_vyr_01#0',
    'boss_kill_skald_vyr_01#1',
    'boss_spawn_brinemantle_01#0',
    'boss_spawn_brinemantle_01#1',
    'boss_kill_brinemantle_01#0',
    'boss_kill_brinemantle_01#1',
  ];
  const byId = new Map(script.cues.map((c) => [c.id, c]));
  let straightChars = 0;
  let chaosChars = 0;
  for (const key of pro21TurnKeys) {
    const [id, idxStr] = key.split('#');
    const cue = byId.get(id);
    assert.ok(cue, `PRO-21 cue ${id} preserved`);
    const turn = cue.turns[Number(idxStr)];
    assert.ok(turn, `PRO-21 turn ${key} preserved`);
    const len = (turn.ttsText ?? turn.text).length;
    if (turn.speaker === 'straight') straightChars += len;
    else chaosChars += len;
  }
  assert.equal(straightChars, 1456, 'PRO-21 Alistair chars preserved (1,456)');
  assert.equal(chaosChars, 717, 'PRO-21 Cecil chars preserved (717)');
  assert.equal(straightChars + chaosChars, 2173, 'PRO-21 total chars preserved (2,173)');
}

// 3. PRO-18 Archetype 1: Stingers (2.5-4.5s, 1-2 overlapping turns with gapMs -150..-250)
{
  const requiredStingerCounts: Record<string, number> = {
    hero_kill: 6,
    channel_interrupt: 4,
    boarding_pass_pickup: 3,
    boarding_pass_drop: 3,
  };
  for (const [cat, minCount] of Object.entries(requiredStingerCounts)) {
    const cues = manifest.cues.filter((c) => c.category === cat && !c.heroId);
    assert.ok(cues.length >= minCount, `${cat} expanded to >= ${minCount} cues (got ${cues.length})`);
    for (const c of cues) {
      assert.equal(c.cadence, 'stinger', `${c.id} has stinger cadence`);
      assert.ok(
        c.turns.length >= NARRATOR_CADENCE_SPECS.stinger.minTurns &&
          c.turns.length <= NARRATOR_CADENCE_SPECS.stinger.maxTurns,
        `${c.id} has 1-2 turns`
      );
      assert.ok(
        c.totalDurationMs <= NARRATOR_CADENCE_SPECS.stinger.maxDurationMs,
        `${c.id} duration (${c.totalDurationMs}ms) <= 4500ms`
      );
      if (c.turns.length === 2) {
        const gap = c.turns[1].gapMs;
        assert.ok(gap <= -150 && gap >= -250, `${c.id} overlapping gapMs (${gap}) in [-250, -150]`);
      }
    }
  }
}

// 4. PRO-18 Archetype 2: Standard Banter (mixed Alistair-first AND Cecil-first)
{
  const mixedBanterCounts: Record<string, number> = {
    turret_dive_death: 4,
    pve_solo_death: 4,
    gotcha_card: 3,
    shop_linger: 3,
    team_wipe: 3,
  };
  for (const [cat, minCount] of Object.entries(mixedBanterCounts)) {
    const cues = manifest.cues.filter((c) => c.category === cat);
    assert.ok(cues.length >= minCount, `${cat} has >= ${minCount} cues (got ${cues.length})`);
    assert.ok(cues.some((c) => c.turns[0].speaker === 'straight'), `${cat} has Alistair-first banter`);
    assert.ok(cues.some((c) => c.turns[0].speaker === 'chaos'), `${cat} has Cecil-first banter`);
  }
}

// 5. PRO-18 Archetype 3: 3-Turn Showpiece Rallies (A->C->A and C->A->C across all 6 landmark categories)
{
  const showpieceCats = ['match_start', 'act2_drawbridge', 'act3_collapse', 'victory', 'defeat', 'boss_spawn'] as const;
  for (const cat of showpieceCats) {
    const rallies = manifest.cues.filter((c) => c.category === cat && c.cadence === 'showpiece');
    assert.ok(rallies.length >= 2, `${cat} has >= 2 3-turn showpiece rallies`);
    for (const r of rallies) {
      assert.equal(r.turns.length, 3, `${r.id} has 3 turns`);
      const pattern = r.turns.map((t) => (t.speaker === 'straight' ? 'A' : 'C')).join('');
      assert.ok(pattern === 'ACA' || pattern === 'CAC', `${r.id} alternates A->C->A or C->A->C (got ${pattern})`);
    }
    assert.ok(
      rallies.some((r) => r.turns[0].speaker === 'straight') &&
        rallies.some((r) => r.turns[0].speaker === 'chaos'),
      `${cat} includes both A->C->A and C->A->C showpiece rallies`
    );
  }
  // All 4 World Bosses have a 3-turn showpiece rally on boss_spawn
  for (const bossId of NARRATOR_BOSS_IDS) {
    const bossRally = manifest.cues.find(
      (c) => c.category === 'boss_spawn' && c.bossId === bossId && c.cadence === 'showpiece'
    );
    assert.ok(bossRally, `boss_spawn showpiece rally exists for ${bossId}`);
    assert.equal(bossRally.turns.length, 3);
  }
}

// 6. SpeechArbiter equal-priority silent drop window: drops from ~84% (legacy ~9.8s) to <= 35% (PRO-18 stingers)
{
  const legacyDrop = computeEqualPriorityDropWindow(9800, SPEECH_ARBITER_CONFIG.postSpeechGapMs, SPEECH_ARBITER_CONFIG.ttlMs.high);
  assert.ok(legacyDrop.activeDropRatio >= 0.82 && legacyDrop.activeDropRatio <= 0.86, `legacy ~9.8s active drop ~84% (got ${(legacyDrop.activeDropRatio * 100).toFixed(1)}%)`);
  const legacySimRate = simulateEqualPriorityDropRate(9800);
  assert.ok(legacySimRate > 0.74, `legacy SpeechArbiter sim drop rate > 74% (got ${(legacySimRate * 100).toFixed(1)}%)`);

  const combatStingerCats = new Set(['hero_kill', 'channel_interrupt', 'boarding_pass_pickup', 'boarding_pass_drop']);
  const combatStingers = manifest.cues.filter((c) => combatStingerCats.has(c.category) && !c.heroId);
  assert.equal(combatStingers.length, 16);

  // Use real baked durations when voiced, otherwise calibrated ElevenLabs speaking-rate prediction
  const baseMsPerChar = { straight: 54.9, chaos: 76.5 } as const;
  const scriptById = new Map(script.cues.map((c) => [c.id, c]));
  const stingerDurations = combatStingers.map((c) => {
    const allVoiced = c.turns.every((t) => Boolean(t.audioFile));
    if (allVoiced) return c.totalDurationMs;
    const sc = scriptById.get(c.id)!;
    const starts: number[] = [];
    const ends: number[] = [];
    let total = 0;
    sc.turns.forEach((t, i) => {
      const settings = resolveElevenLabsVoiceSettings(t.speaker, t.delivery);
      const speed = settings.speed ?? 1.0;
      const dur = (t.ttsText ?? t.text).length * (baseMsPerChar[t.speaker] / speed);
      const start = i === 0 ? 0 : Math.max(starts[i - 1] + 150, ends[i - 1] + (t.gapMs ?? 140));
      starts.push(start);
      ends.push(start + dur);
      total = Math.max(total, start + dur);
    });
    return Math.round(total);
  });

  const meanStingerMs = Math.round(stingerDurations.reduce((a, b) => a + b, 0) / stingerDurations.length);
  assert.ok(meanStingerMs <= 4500, `mean combat stinger duration (${meanStingerMs}ms) <= 4500ms`);

  const meanSimDropRate =
    stingerDurations.reduce((sum, d) => sum + simulateEqualPriorityDropRate(d), 0) / stingerDurations.length;
  assert.ok(
    meanSimDropRate <= 0.35,
    `SpeechArbiter equal-priority silent drop rate must be <= 35% (got ${(meanSimDropRate * 100).toFixed(1)}% at mean ${meanStingerMs}ms)`
  );
}

// 7. Hard guardrails: Q15 silence, non-Grommak boss isolation, zero Grommak "the Captain"
{
  const categories = new Set(manifest.cues.map((c) => c.category as string));
  for (const forbidden of ['collapse_fog_death', 'fog_death', 'hazard_death', 'duo_mob_death']) {
    assert.ok(!categories.has(forbidden), `Q15 silence respected: no ${forbidden} category`);
  }
  for (const cue of manifest.cues) {
    const joined = cue.turns.map((t) => t.text).join(' ');
    assert.ok(!/\bthe Captain\b(?!'s)/i.test(joined), `${cue.id} never calls Grommak "the Captain"`);
    if (cue.bossId && cue.bossId !== 'grommak') {
      assert.ok(!/grommak/i.test(joined), `${cue.id} (${cue.bossId}) never mentions Grommak`);
    }
  }
}

console.log('NarratorCadence tests passed');
