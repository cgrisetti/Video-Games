import assert from 'node:assert/strict';
import {
  DuckController,
  SPEECH_ARBITER_CONFIG,
  SpeechArbiter,
  type SpeechClock,
  type SpeechRequest,
  type TimerHandle,
} from '../SpeechArbiter.js';
import { buildTurnSchedule } from '../NarratorQueue.js';
import { mapNarratorSpeechPriority, narratorDedupeKey } from '../NarratorManager.js';
import { mapVoiceSpeechPriority } from '../VoiceSystem.js';

/**
 * Unified SpeechArbiter & reference-counted DuckController tests:
 * - Hard mutual exclusion across timer, drawbridge, fog, voice, and booth sources
 * - Priority preemption (CRITICAL > HIGH > NORMAL > LOW), short <1 s grace window, forceImmediate
 * - Stale-cue TTL expiration & no low-priority backlog
 * - Post-speech breathing gap spacing
 * - Semantic dedupe between booth and hero TTS on shared beats (Grommak, Act 3)
 * - Reference-counted SFX ducking (zero pops/leaks on preemption, chaining, or cancellation)
 * - Preserved intra-cue Alistair/Cecil negative-gap comedic cut-ins inside a single arbiter lease
 *
 * Run: npx tsx client/src/audio/__tests__/SpeechArbiter.test.ts
 */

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

interface HarnessCue {
  id: string;
  startedAt: number;
  stoppedAt: number | null;
  completedAt: number | null;
  fadeSec?: number;
  complete: () => void;
  updateDuration: (ms: number) => void;
}

function createHarness() {
  const clock = new FakeClock();
  const duckEvents: Array<{ at: number; target: number; rampSec: number }> = [];
  const duck = new DuckController((target, rampSec) => {
    duckEvents.push({ at: clock.now(), target, rampSec });
  });
  const arbiter = new SpeechArbiter({
    clock,
    acquireDuck: (level, attackSec, releaseSec) => duck.acquire(level, attackSec, releaseSec),
  });

  const live = new Set<string>();
  let maxConcurrent = 0;
  const records = new Map<string, HarnessCue>();

  function makeReq(
    id: string,
    source: SpeechRequest['source'],
    priority: SpeechRequest['priority'],
    estimatedDurationMs: number,
    extra: Partial<Omit<SpeechRequest, 'id' | 'source' | 'priority' | 'estimatedDurationMs' | 'start'>> = {}
  ): SpeechRequest {
    return {
      id,
      source,
      priority,
      estimatedDurationMs,
      ...extra,
      start: (onComplete, updateDuration) => {
        live.add(id);
        maxConcurrent = Math.max(maxConcurrent, live.size);
        assert.equal(live.size, 1, `Hard mutex violated when starting ${id}; active: ${[...live].join(', ')}`);

        const rec: HarnessCue = {
          id,
          startedAt: clock.now(),
          stoppedAt: null,
          completedAt: null,
          complete: () => {
            if (live.delete(id)) {
              rec.completedAt = clock.now();
              onComplete();
            }
          },
          updateDuration,
        };
        records.set(id, rec);

        return {
          stop: (fadeSec?: number) => {
            if (live.delete(id)) {
              rec.stoppedAt = clock.now();
              rec.fadeSec = fadeSec;
            }
          },
        };
      },
    };
  }

  return { clock, duck, duckEvents, arbiter, live, records, makeReq, getMaxConcurrent: () => maxConcurrent };
}

// 1. Hard mutual exclusion across timer, drawbridge, fog, voice, and booth sources
{
  const h = createHarness();
  const r1 = h.arbiter.submit(h.makeReq('booth_banter', 'booth', 'normal', 4000));
  assert.equal(r1.status, 'started');
  assert.equal(h.duck.count, 1);
  assert.equal(h.duck.target, SPEECH_ARBITER_CONFIG.duckLevel);

  // Fog alert (HIGH) preempts normal banter cleanly because > 1 s remains (4000 ms left)
  h.clock.advance(500);
  const r2 = h.arbiter.submit(h.makeReq('fog_alert', 'voice', 'high', 3000));
  assert.deepEqual(r2, { status: 'started', preemptedId: 'booth_banter' });
  assert.equal(h.records.get('booth_banter')?.stoppedAt, 500, 'booth banter stopped cleanly');
  assert.equal(h.records.get('fog_alert')?.startedAt, 500);
  assert.equal(h.getMaxConcurrent(), 1, 'never more than 1 concurrent spoken cue');

  // Verify ducking did NOT bounce back to 1.0 during preemption handover!
  assert.equal(h.duck.count, 1, 'exactly 1 active duck token after handover');
  assert.deepEqual(
    h.duckEvents.map((e) => e.target),
    [SPEECH_ARBITER_CONFIG.duckLevel],
    'zero unduck/pop during preemption handover'
  );

  // Drawbridge (CRITICAL) arrives while fog_alert still has 2500 ms remaining -> preempts fog_alert
  h.clock.advance(500);
  const r3 = h.arbiter.submit(h.makeReq('drawbridge', 'booth', 'critical', 5000));
  assert.deepEqual(r3, { status: 'started', preemptedId: 'fog_alert' });
  assert.equal(h.records.get('fog_alert')?.stoppedAt, 1000);
  assert.equal(h.duck.count, 1);

  // Timer callout (HIGH) arrives while CRITICAL drawbridge plays -> queued, not overlapping
  h.clock.advance(1000);
  const r4 = h.arbiter.submit(h.makeReq('timer_20s', 'timer', 'high', 2000));
  assert.deepEqual(r4, { status: 'queued', reason: 'busy' });
  assert.equal(h.live.size, 1);

  // Low-priority hero quip while busy -> dropped silently
  const r5 = h.arbiter.submit(h.makeReq('hero_q', 'voice', 'low', 1500));
  assert.deepEqual(r5, { status: 'dropped', reason: 'low_priority_busy' });

  // Drawbridge finishes -> duck releases, then timer_20s starts ONLY after postSpeechGapMs (900 ms)
  h.clock.advance(1500); // t = 3500 (timer_20s queued at 2000, TTL 2500 -> expires at 4500)
  h.records.get('drawbridge')!.complete();
  assert.equal(h.duck.count, 0, 'duck released when active cue finishes');
  assert.equal(h.duck.target, 1, 'world audio returns to 1.0');
  assert.equal(h.records.has('timer_20s'), false, 'queued cue respects breathing gap');

  h.clock.advance(SPEECH_ARBITER_CONFIG.postSpeechGapMs - 1);
  assert.equal(h.records.has('timer_20s'), false, 'still inside breathing gap at gap - 1 ms');

  h.clock.advance(1);
  assert.equal(h.records.get('timer_20s')?.startedAt, 3500 + SPEECH_ARBITER_CONFIG.postSpeechGapMs);
  assert.equal(h.duck.count, 1, 'duck re-acquired cleanly for next cue');
  h.records.get('timer_20s')!.complete();
  assert.equal(h.duck.count, 0);
  assert.equal(h.getMaxConcurrent(), 1);
}

// 2. Short grace window (< 950 ms remaining): wait instead of mid-word chopping; forceImmediate cuts anyway
{
  const h = createHarness();
  h.arbiter.submit(h.makeReq('banter', 'booth', 'normal', 2000));
  h.clock.advance(1400); // 600 ms remaining (< 950 ms grace)
  const r = h.arbiter.submit(h.makeReq('obj_warn', 'booth', 'high', 3000));
  assert.deepEqual(r, { status: 'queued', reason: 'grace' }, 'waits cleanly when < 1 s remains');
  assert.equal(h.records.get('banter')?.stoppedAt, null, 'active line not chopped mid-word');

  // Active finishes 600 ms later; obj_warn starts after breathing gap
  h.clock.advance(600);
  h.records.get('banter')!.complete();
  h.clock.advance(SPEECH_ARBITER_CONFIG.postSpeechGapMs);
  assert.equal(h.records.get('obj_warn')?.startedAt, 2000 + SPEECH_ARBITER_CONFIG.postSpeechGapMs);

  // forceImmediate (e.g. Victory) cuts immediately even with < 500 ms remaining
  h.clock.advance(2600); // 400 ms remaining
  const rWin = h.arbiter.submit(h.makeReq('victory', 'booth', 'critical', 4000, { forceImmediate: true }));
  assert.deepEqual(rWin, { status: 'started', preemptedId: 'obj_warn' });
  assert.equal(h.records.get('obj_warn')?.stoppedAt, h.clock.now());
  assert.equal(h.getMaxConcurrent(), 1);
}

// 3. Stale-cue TTL expiration & priority preservation in pending slot
{
  const h = createHarness();
  h.arbiter.submit(h.makeReq('act2', 'booth', 'critical', 8000));
  h.clock.advance(500);
  // Queue a HIGH cue (TTL 2500 ms -> expires at 3000)
  assert.deepEqual(h.arbiter.submit(h.makeReq('chest_spawn', 'voice', 'high', 2000)), {
    status: 'queued',
    reason: 'busy',
  });
  // Lower-priority NORMAL cue cannot displace a waiting HIGH cue
  assert.deepEqual(h.arbiter.submit(h.makeReq('hero_kill', 'booth', 'normal', 3000)), {
    status: 'dropped',
    reason: 'lower_than_queued',
  });
  // Active finishes at t = 4500 (past chest_spawn's TTL of 4000) -> dropped silently, no stale backlog
  h.clock.advance(4000);
  h.records.get('act2')!.complete();
  h.clock.advance(2000);
  assert.equal(h.records.has('chest_spawn'), false, 'expired queued cue dropped silently');
  assert.equal(h.duck.count, 0);
}

// 4. Semantic deduplication: booth + hero TTS on the same beat (Grommak spawn & Act 3 extraction)
{
  const h = createHarness();
  const bossBooth = h.arbiter.submit(
    h.makeReq('booth_grommak', 'booth', 'high', 5000, { dedupeKey: 'miniboss_spawn' })
  );
  assert.equal(bossBooth.status, 'started');
  // Same tick: VoiceSystem hero TTS tries to announce boss_spawn
  const bossVoice = h.arbiter.submit(
    h.makeReq('voice_grommak', 'voice', 'high', 2500, { dedupeKey: 'miniboss_spawn' })
  );
  assert.deepEqual(bossVoice, { status: 'dropped', reason: 'deduped' });
  assert.equal(h.arbiter.pendingRequest, null, 'duplicate hero TTS does not queue behind booth');
  h.records.get('booth_grommak')!.complete();
  h.clock.advance(SPEECH_ARBITER_CONFIG.postSpeechGapMs);

  // Act 3 collapse (booth) + extraction_start (voice) on the same tick
  const act3Booth = h.arbiter.submit(
    h.makeReq('booth_act3', 'booth', 'critical', 6000, { dedupeKey: 'act3_extraction' })
  );
  assert.equal(act3Booth.status, 'started');
  const act3Voice = h.arbiter.submit(
    h.makeReq('voice_extract', 'voice', 'critical', 2500, { dedupeKey: 'act3_extraction' })
  );
  assert.deepEqual(act3Voice, { status: 'dropped', reason: 'deduped' });
}

// 5. stopSource & stopAll release ducking cleanly and never leak even with double-release
{
  const h = createHarness();
  const rel = h.duck.acquire(0.62, 0.12, 0.45);
  assert.equal(h.duck.count, 1);
  rel();
  rel(); // idempotent double release
  assert.equal(h.duck.count, 0);
  assert.equal(h.duck.target, 1);

  h.arbiter.submit(h.makeReq('voice_fog', 'voice', 'high', 3000));
  assert.equal(h.duck.count, 1);
  h.arbiter.stopSource('booth'); // different source: voice keeps playing
  assert.equal(h.arbiter.isSpeaking, true);
  assert.equal(h.duck.count, 1);
  h.arbiter.stopSource('voice'); // matching source: stops and releases duck
  assert.equal(h.arbiter.isSpeaking, false);
  assert.equal(h.duck.count, 0);
  assert.equal(h.duck.target, 1);

  // Stale completion callback after stopAll is ignored and cannot corrupt subsequent cues
  h.clock.advance(1000);
  h.arbiter.submit(h.makeReq('cue_a', 'booth', 'normal', 4000));
  const recA = h.records.get('cue_a')!;
  h.arbiter.stopAll();
  assert.equal(h.duck.count, 0);
  h.arbiter.submit(h.makeReq('cue_b', 'booth', 'high', 4000));
  recA.complete(); // stale completion from cue_a
  assert.equal(h.arbiter.activeRequest?.id, 'cue_b', 'stale completion cannot cancel cue_b');
  assert.equal(h.duck.count, 1);
  h.arbiter.stopAll();
  assert.equal(h.duck.count, 0);
}

// 6. Preserved intra-cue Alistair & Cecil negative-gap comedic cut-in inside a single arbiter lease
{
  const h = createHarness();
  let intraStarts: number[] = [];
  let intraEnds: number[] = [];

  h.arbiter.submit({
    id: 'act2_drawbridge_01',
    source: 'booth',
    priority: 'critical',
    estimatedDurationMs: 6868,
    start: (onComplete, updateDuration) => {
      const schedule = buildTurnSchedule(
        [
          { durationMs: 3172, gapMs: 140 }, // Alistair
          { durationMs: 3817, gapMs: -120 }, // Cecil cuts in 120 ms early!
        ],
        10.0
      );
      intraStarts = schedule.starts;
      intraEnds = schedule.ends;
      updateDuration((schedule.endSec - 10.0) * 1000);
      const t = h.clock.setTimeout(onComplete, Math.round((schedule.endSec - 10.0) * 1000));
      return { stop: () => h.clock.clearTimeout(t) };
    },
  });

  // Intentional intra-cue overlap is preserved
  assert.ok(intraStarts[1] < intraEnds[0], 'Cecil cuts in before Alistair ends inside one cue');
  assert.ok(Math.abs(intraEnds[0] - intraStarts[1] - 0.12) < 1e-9, 'exact 120 ms scripted overlap preserved');

  // While this 2-turn cue is playing, no external voice/timer cue can overlap it
  h.clock.advance(3100); // right during Cecil's cut-in
  const ext = h.arbiter.submit(h.makeReq('fog_callout', 'voice', 'high', 2000));
  assert.equal(ext.status, 'queued', 'external callout cannot overlap intra-cue banter');
  assert.equal(h.arbiter.activeRequest?.id, 'act2_drawbridge_01');
}

// 7. Priority mapping & dedupe key sanity across NarratorManager and VoiceSystem
{
  assert.equal(mapNarratorSpeechPriority('victory', 'critical'), 'critical');
  assert.equal(mapNarratorSpeechPriority('act2_drawbridge', 'critical'), 'critical');
  assert.equal(mapNarratorSpeechPriority('obj_tax_carriage', 'high'), 'high');
  assert.equal(mapNarratorSpeechPriority('miniboss_spawn', 'high'), 'high');
  assert.equal(mapNarratorSpeechPriority('hero_kill', 'high'), 'normal');
  assert.equal(mapNarratorSpeechPriority('turret_dive_death', 'high'), 'normal');
  assert.equal(mapNarratorSpeechPriority('shop_linger', 'flavor'), 'low');
  assert.equal(mapNarratorSpeechPriority('defect_barney_armor', 'flavor'), 'low');

  assert.equal(narratorDedupeKey('miniboss_spawn'), 'miniboss_spawn');
  assert.equal(narratorDedupeKey('act3_collapse'), 'act3_extraction');
  assert.equal(mapVoiceSpeechPriority('boss_spawn', 'high').dedupeKey, 'miniboss_spawn');
  assert.equal(mapVoiceSpeechPriority('extraction_start', 'high').dedupeKey, 'act3_extraction');
  assert.equal(mapVoiceSpeechPriority('extraction_start', 'high').priority, 'critical');
  assert.equal(mapVoiceSpeechPriority('fog_enter', 'high').priority, 'high');
  assert.equal(mapVoiceSpeechPriority('tile_placed', 'med').priority, 'normal');
  assert.equal(mapVoiceSpeechPriority('ability_q', 'low').priority, 'low');
}

// 8. Zero-starvation: voiced normal/high/critical cues immediately preempt active unvoiced subtitleOnly cues
{
  const h = createHarness();

  // 8a. Active unvoiced HIGH subtitleOnly cue (e.g., unbaked boss fallback) is preempted immediately by voiced HIGH boarding_pass_pickup
  const subBoss = h.arbiter.submit(
    h.makeReq('sub_boss_kill', 'booth', 'high', 8000, { ducksWorld: false, subtitleOnly: true })
  );
  assert.equal(subBoss.status, 'started');
  assert.equal(h.duck.count, 0, 'unvoiced subtitleOnly does not duck world SFX');

  h.clock.advance(500);
  const voicedPass = h.arbiter.submit(
    h.makeReq('boarding_pass_pickup', 'booth', 'high', 5000, { ducksWorld: true, subtitleOnly: false })
  );
  assert.deepEqual(voicedPass, { status: 'started', preemptedId: 'sub_boss_kill' });
  assert.equal(h.records.get('sub_boss_kill')?.stoppedAt, 500, 'unvoiced subtitleOnly stopped cleanly');
  assert.equal(h.duck.count, 1, 'voiced cue acquires world SFX ducking cleanly');
  h.records.get('boarding_pass_pickup')!.complete();
  h.clock.advance(SPEECH_ARBITER_CONFIG.postSpeechGapMs);

  // 8b. Active unvoiced HIGH subtitleOnly cue is also preempted by voiced NORMAL hero_kill (never starved!)
  h.arbiter.submit(
    h.makeReq('sub_tile_high', 'booth', 'high', 6000, { ducksWorld: false, subtitleOnly: true })
  );
  h.clock.advance(5500); // only 500 ms remaining (< 950 ms grace) — subtitleOnly still preempts immediately!
  const voicedKill = h.arbiter.submit(
    h.makeReq('hero_kill', 'booth', 'normal', 4000, { ducksWorld: true, subtitleOnly: false })
  );
  assert.deepEqual(
    voicedKill,
    { status: 'started', preemptedId: 'sub_tile_high' },
    'voiced normal hero_kill immediately preempts unvoiced subtitleOnly even inside <950 ms window'
  );
  h.records.get('hero_kill')!.complete();
  h.clock.advance(SPEECH_ARBITER_CONFIG.postSpeechGapMs);

  // 8c. Active unvoiced subtitleOnly cue is preempted immediately by voiced CRITICAL cue
  h.arbiter.submit(
    h.makeReq('sub_discovery', 'booth', 'low', 7000, { ducksWorld: false, subtitleOnly: true })
  );
  h.clock.advance(200);
  const voicedCrit = h.arbiter.submit(
    h.makeReq('act3_collapse', 'booth', 'critical', 5000, { ducksWorld: true, subtitleOnly: false })
  );
  assert.deepEqual(voicedCrit, { status: 'started', preemptedId: 'sub_discovery' });
  h.records.get('act3_collapse')!.complete();
  h.clock.advance(SPEECH_ARBITER_CONFIG.postSpeechGapMs);

  // 8d. Voiced LOW cue does NOT preempt an active subtitleOnly cue (low drops when busy)
  h.arbiter.submit(
    h.makeReq('sub_gag', 'booth', 'low', 5000, { ducksWorld: false, subtitleOnly: true })
  );
  const voicedLow = h.arbiter.submit(
    h.makeReq('shop_linger', 'booth', 'low', 4000, { ducksWorld: true, subtitleOnly: false })
  );
  assert.deepEqual(voicedLow, { status: 'dropped', reason: 'low_priority_busy' });

  // 8e. Unvoiced subtitleOnly natural completion imposes zero post-speech breathing gap
  h.records.get('sub_gag')!.complete();
  assert.equal(h.arbiter.cooldownRemainingMs, 0, 'no audio breathing gap after silent subtitleOnly cue');
  const nextVoiced = h.arbiter.submit(
    h.makeReq('boarding_pass_after_sub', 'booth', 'high', 3000, { ducksWorld: true, subtitleOnly: false })
  );
  assert.equal(nextVoiced.status, 'started', 'voiced cue starts immediately after silent subtitleOnly finishes');
  assert.equal(h.getMaxConcurrent(), 1);
}

console.log('SpeechArbiter tests passed');
