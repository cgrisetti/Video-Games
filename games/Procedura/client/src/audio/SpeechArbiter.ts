/**
 * Unified spoken-audio arbiter (hard mutex) and reference-counted world SFX ducking controller.
 *
 * All client spoken audio — Alistair & Cecil commentary booth clips (`NarratorManager`),
 * hero/system TTS callouts (`VoiceSystem`), and any timer/phase/fog/drawbridge announcements —
 * MUST acquire playback through a single `SpeechArbiter` instance.
 *
 * Guarantees:
 * - Hard mutual exclusion: at most one spoken cue outputs audio at any instant.
 *   (Intentional intra-cue overlaps, like Cecil cutting Alistair off inside one booth cue,
 *   live inside a single arbiter lease and are preserved intact.)
 * - Explicit 4-tier priority model (`critical` > `high` > `normal` > `low`).
 * - Higher-priority arrivals either cleanly fade-cut lower-priority speech (clearing its toast)
 *   or wait briefly if the active line has less than `shortGraceRemainingMs` (<1 s) remaining.
 * - Lower-priority arrivals queue subject to per-priority TTL and are dropped silently when stale.
 * - Mandatory post-speech breathing gap (`postSpeechGapMs`) between consecutive cues.
 * - Reference-counted world SFX ducking so preemptions never pop, leak, or prematurely unduck.
 */

export type SpeechPriority = 'critical' | 'high' | 'normal' | 'low';
export type SpeechSource = 'booth' | 'voice' | 'timer' | 'system';

export const SPEECH_PRIORITY_RANK: Record<SpeechPriority, number> = {
  low: 0,
  normal: 1,
  high: 2,
  critical: 3,
};

export const SPEECH_ARBITER_CONFIG = {
  /** Mandatory breathing gap (ms) after any spoken cue finishes before the next queued cue begins. */
  postSpeechGapMs: 900,
  /** If an active lower-priority cue has less than this remaining (ms), let it finish before starting higher priority. */
  shortGraceRemainingMs: 950,
  /** Fade-cut duration (sec) when preempting an active lower-priority cue. */
  preemptFadeSec: 0.08,
  /** Semantic dedupe window (ms) so duplicate booth + hero TTS triggers on the same beat don't double-announce. */
  dedupeWindowMs: 4000,
  /** Per-priority TTL (ms) for a queued cue waiting behind active speech or a breathing gap. */
  ttlMs: {
    critical: 6000,
    high: 2500,
    normal: 2500,
    low: 0,
  } as Record<SpeechPriority, number>,
  /** Default world-audio ducking parameters. */
  duckLevel: 0.62,
  duckAttackSec: 0.12,
  duckReleaseSec: 0.45,
} as const;

// ---------------------------------------------------------------------------
// Reference-counted SFX ducking controller
// ---------------------------------------------------------------------------

export type DuckApplyFn = (target: number, rampSec: number) => void;

interface DuckEntry {
  level: number;
  releaseSec: number;
}

/**
 * Reference-counted ducking state machine.
 * Multiple overlapping callers (e.g., an incoming preempting cue acquiring duck before the
 * outgoing cue releases) keep world audio smoothly ducked without popping or leaking.
 */
export class DuckController {
  private nextId = 1;
  private active = new Map<number, DuckEntry>();
  private currentTarget = 1;

  constructor(private readonly apply: DuckApplyFn) {}

  get count(): number {
    return this.active.size;
  }

  get target(): number {
    return this.currentTarget;
  }

  /** Acquire a duck token and return an idempotent release callback. */
  acquire(
    level: number = SPEECH_ARBITER_CONFIG.duckLevel,
    attackSec: number = SPEECH_ARBITER_CONFIG.duckAttackSec,
    releaseSec: number = SPEECH_ARBITER_CONFIG.duckReleaseSec
  ): () => void {
    const id = this.nextId++;
    const clamped = Math.max(0, Math.min(1, level));
    this.active.set(id, { level: clamped, releaseSec });
    this.sync(attackSec);

    let released = false;
    return () => {
      if (released) return;
      released = true;
      const entry = this.active.get(id);
      if (!entry) return;
      this.active.delete(id);
      this.sync(entry.releaseSec);
    };
  }

  /** Release all active duck tokens and smoothly restore world volume to 1.0. */
  reset(rampSec: number = SPEECH_ARBITER_CONFIG.preemptFadeSec): void {
    this.active.clear();
    if (this.currentTarget !== 1) {
      this.currentTarget = 1;
      this.apply(1, rampSec);
    }
  }

  private sync(rampSec: number): void {
    let desired = 1;
    for (const entry of this.active.values()) {
      if (entry.level < desired) desired = entry.level;
    }
    if (desired !== this.currentTarget) {
      this.currentTarget = desired;
      this.apply(desired, rampSec);
    }
  }
}

// ---------------------------------------------------------------------------
// Clock / timer abstraction for deterministic testing
// ---------------------------------------------------------------------------

export type TimerHandle = ReturnType<typeof setTimeout>;

export interface SpeechClock {
  now(): number;
  setTimeout(fn: () => void, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
}

const DEFAULT_CLOCK: SpeechClock = {
  now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle),
};

// ---------------------------------------------------------------------------
// Arbiter types
// ---------------------------------------------------------------------------

export interface SpeechPlaybackControl {
  /** Cleanly stop audio and dismiss any associated subtitle/callout toast. */
  stop(fadeSec?: number): void;
}

export interface SpeechRequest {
  id: string;
  source: SpeechSource;
  priority: SpeechPriority;
  /** Expected playback duration in ms (used for the <1 s grace-window check). */
  estimatedDurationMs: number;
  /** Optional override for queue TTL in ms. Defaults to `SPEECH_ARBITER_CONFIG.ttlMs[priority]`. */
  ttlMs?: number;
  /** Optional semantic key (e.g. 'miniboss_spawn') to suppress duplicate announcements across sources. */
  dedupeKey?: string;
  /** Whether this cue outputs audible speech that should duck world SFX (default true). */
  ducksWorld?: boolean;
  /** True when this cue renders subtitles only (no audible speech). Voiced cues (normal/high/critical) cleanly preempt it. */
  subtitleOnly?: boolean;
  /** Force immediate preemption even when the active cue has <1 s remaining (e.g. match end). */
  forceImmediate?: boolean;
  /**
   * Invoked only when the arbiter grants the exclusive speech mutex.
   * Call `onComplete()` when playback finishes naturally (never needed after `stop()`).
   * Call `updateDuration(ms)` if real decoded duration differs from `estimatedDurationMs`.
   */
  start(onComplete: () => void, updateDuration: (durationMs: number) => void): SpeechPlaybackControl;
}

export type SubmitOutcome =
  | { status: 'started'; preemptedId?: string }
  | { status: 'queued'; reason: 'busy' | 'grace' | 'breathing_gap' }
  | { status: 'dropped'; reason: 'low_priority_busy' | 'deduped' | 'lower_than_queued' | 'zero_ttl' };

export interface SpeechArbiterOptions {
  clock?: SpeechClock;
  acquireDuck?: (level?: number, attackSec?: number, releaseSec?: number) => () => void;
  postSpeechGapMs?: number;
  shortGraceRemainingMs?: number;
  preemptFadeSec?: number;
  dedupeWindowMs?: number;
}

interface ActiveLease {
  token: number;
  request: SpeechRequest;
  control: SpeechPlaybackControl;
  startedAtMs: number;
  expectedEndAtMs: number;
  releaseDuck: (() => void) | null;
}

interface PendingLease {
  request: SpeechRequest;
  queuedAtMs: number;
  expiresAtMs: number;
}

// ---------------------------------------------------------------------------
// SpeechArbiter
// ---------------------------------------------------------------------------

export class SpeechArbiter {
  private static shared: SpeechArbiter | null = null;

  private readonly clock: SpeechClock;
  private readonly acquireDuckFn: ((level?: number, attackSec?: number, releaseSec?: number) => () => void) | null;
  private readonly postSpeechGapMs: number;
  private readonly shortGraceRemainingMs: number;
  private readonly preemptFadeSec: number;
  private readonly dedupeWindowMs: number;

  private token = 0;
  private active: ActiveLease | null = null;
  private pending: PendingLease | null = null;
  private cooldownUntilMs = 0;
  private cooldownTimer: TimerHandle | null = null;
  private recentDedupe = new Map<string, { atMs: number; priority: SpeechPriority; source: SpeechSource }>();

  constructor(options: SpeechArbiterOptions = {}) {
    this.clock = options.clock ?? DEFAULT_CLOCK;
    this.acquireDuckFn = options.acquireDuck ?? null;
    this.postSpeechGapMs = options.postSpeechGapMs ?? SPEECH_ARBITER_CONFIG.postSpeechGapMs;
    this.shortGraceRemainingMs = options.shortGraceRemainingMs ?? SPEECH_ARBITER_CONFIG.shortGraceRemainingMs;
    this.preemptFadeSec = options.preemptFadeSec ?? SPEECH_ARBITER_CONFIG.preemptFadeSec;
    this.dedupeWindowMs = options.dedupeWindowMs ?? SPEECH_ARBITER_CONFIG.dedupeWindowMs;
  }

  /** Singleton used by the live client across NarratorManager and VoiceSystem. */
  public static getShared(): SpeechArbiter {
    if (!this.shared) {
      this.shared = new SpeechArbiter();
    }
    return this.shared;
  }

  /** Configure or replace the shared arbiter (e.g., wiring SoundEffects.acquireDuck at boot). */
  public static configureShared(options: SpeechArbiterOptions): SpeechArbiter {
    this.shared?.stopAll();
    this.shared = new SpeechArbiter(options);
    return this.shared;
  }

  get activeRequest(): SpeechRequest | null {
    return this.active?.request ?? null;
  }

  get pendingRequest(): SpeechRequest | null {
    return this.pending?.request ?? null;
  }

  get isSpeaking(): boolean {
    return this.active !== null;
  }

  get cooldownRemainingMs(): number {
    return Math.max(0, this.cooldownUntilMs - this.clock.now());
  }

  submit(request: SpeechRequest): SubmitOutcome {
    const now = this.clock.now();
    this.pruneExpiredPending(now);
    this.pruneDedupe(now);

    // Semantic deduplication: prevent lower/equal-priority duplicate alerts across sources
    // (e.g., hero TTS repeating Grommak spawn or Act 3 extraction on the exact tick Alistair & Cecil fire)
    if (request.dedupeKey) {
      const prev = this.recentDedupe.get(request.dedupeKey);
      if (prev && now - prev.atMs < this.dedupeWindowMs) {
        const incomingRank = SPEECH_PRIORITY_RANK[request.priority];
        const prevRank = SPEECH_PRIORITY_RANK[prev.priority];
        const boothBeatsVoice = prev.source === 'booth' && request.source === 'voice';
        if (incomingRank < prevRank || (incomingRank === prevRank && (boothBeatsVoice || prev.source === request.source))) {
          return { status: 'dropped', reason: 'deduped' };
        }
      }
    }

    // Case 1: Nothing active right now
    if (!this.active) {
      if (now >= this.cooldownUntilMs) {
        this.startLease(request, now);
        return { status: 'started' };
      }
      // Inside post-speech breathing gap
      if (request.priority === 'low') {
        return { status: 'dropped', reason: 'low_priority_busy' };
      }
      const queued = this.enqueuePending(request, now);
      if (!queued.ok) return { status: 'dropped', reason: queued.reason };
      this.scheduleCooldownDrain(now);
      return { status: 'queued', reason: 'breathing_gap' };
    }

    // Case 2: Another cue is currently active
    const incomingRank = SPEECH_PRIORITY_RANK[request.priority];
    const activeRank = SPEECH_PRIORITY_RANK[this.active.request.priority];

    // Zero-starvation rule: voiced normal/high/critical cues immediately preempt active unvoiced
    // subtitle-only cues (e.g., tile_discovery or unbaked boss subtitle fallbacks) so urgent
    // voiced callouts like boarding_pass_pickup or hero_kill are never starved.
    const preemptsUnvoicedSubtitle =
      this.active.request.subtitleOnly === true &&
      !request.subtitleOnly &&
      incomingRank >= SPEECH_PRIORITY_RANK.normal;

    if (
      preemptsUnvoicedSubtitle ||
      incomingRank > activeRank ||
      (request.forceImmediate && incomingRank >= activeRank)
    ) {
      const remainingMs = Math.max(0, this.active.expectedEndAtMs - now);
      // Grace window: if the current voiced line has <1 s left and incoming doesn't force immediate cut,
      // let it finish cleanly rather than chopping the final syllable mid-word.
      // Unvoiced subtitle-only cues have no audible syllable to chop, so preempt them immediately.
      if (
        !preemptsUnvoicedSubtitle &&
        !request.forceImmediate &&
        remainingMs > 0 &&
        remainingMs < this.shortGraceRemainingMs
      ) {
        const queued = this.enqueuePending(request, now);
        if (!queued.ok) return { status: 'dropped', reason: queued.reason };
        return { status: 'queued', reason: 'grace' };
      }

      // Preempt lower-priority (or unvoiced subtitle-only) active cue cleanly without overlap or ducking pop
      const preemptedId = this.active.request.id;
      if (request.priority === 'critical') {
        // Critical clears any stale lower-priority backlog
        if (this.pending && SPEECH_PRIORITY_RANK[this.pending.request.priority] < incomingRank) {
          this.pending = null;
        }
      }
      this.preemptActiveAndStart(request, now);
      return { status: 'started', preemptedId };
    }

    // Equal or lower priority while busy
    if (request.priority === 'low') {
      return { status: 'dropped', reason: 'low_priority_busy' };
    }

    const queued = this.enqueuePending(request, now);
    if (!queued.ok) return { status: 'dropped', reason: queued.reason };
    return { status: 'queued', reason: 'busy' };
  }

  /** Stop active speech for a specific source only (e.g., user toggling Hero Voice off). */
  stopSource(source: SpeechSource, fadeSec = this.preemptFadeSec): void {
    const now = this.clock.now();
    if (this.pending && this.pending.request.source === source) {
      this.pending = null;
    }
    if (this.active && this.active.request.source === source) {
      const outgoing = this.active;
      this.active = null;
      this.token += 1;
      try {
        outgoing.control.stop(fadeSec);
      } finally {
        outgoing.releaseDuck?.();
      }
      this.cooldownUntilMs = now + this.postSpeechGapMs;
      this.scheduleCooldownDrain(now);
    }
  }

  /** Stop all active speech, clear any queued cue, and release ducking (e.g., returning to lobby). */
  stopAll(fadeSec = this.preemptFadeSec): void {
    this.token += 1;
    this.clearCooldownTimer();
    this.pending = null;
    this.cooldownUntilMs = 0;
    this.recentDedupe.clear();
    if (this.active) {
      const outgoing = this.active;
      this.active = null;
      try {
        outgoing.control.stop(fadeSec);
      } finally {
        outgoing.releaseDuck?.();
      }
    }
  }

  // -------------------------------------------------------------------------
  // Internal helpers
  // -------------------------------------------------------------------------

  private enqueuePending(
    request: SpeechRequest,
    now: number
  ): { ok: true } | { ok: false; reason: 'zero_ttl' | 'lower_than_queued' } {
    const ttl = request.ttlMs ?? SPEECH_ARBITER_CONFIG.ttlMs[request.priority];
    if (ttl <= 0) return { ok: false, reason: 'zero_ttl' };

    if (this.pending) {
      const inRank = SPEECH_PRIORITY_RANK[request.priority];
      const qRank = SPEECH_PRIORITY_RANK[this.pending.request.priority];
      if (inRank < qRank) {
        return { ok: false, reason: 'lower_than_queued' };
      }
    }

    this.pending = {
      request,
      queuedAtMs: now,
      expiresAtMs: now + ttl,
    };
    return { ok: true };
  }

  private preemptActiveAndStart(nextRequest: SpeechRequest, now: number): void {
    const outgoing = this.active;
    this.clearCooldownTimer();
    this.active = null;
    const nextToken = ++this.token;

    // Acquire incoming duck BEFORE releasing outgoing duck so ref-count stays >= 1 (zero pop!)
    const nextDuck =
      nextRequest.ducksWorld !== false && this.acquireDuckFn
        ? this.acquireDuckFn(
            SPEECH_ARBITER_CONFIG.duckLevel,
            SPEECH_ARBITER_CONFIG.duckAttackSec,
            SPEECH_ARBITER_CONFIG.duckReleaseSec
          )
        : null;

    if (outgoing) {
      try {
        outgoing.control.stop(this.preemptFadeSec);
      } finally {
        outgoing.releaseDuck?.();
      }
    }

    this.activateLease(nextRequest, nextToken, now, nextDuck);
  }

  private startLease(request: SpeechRequest, now: number): void {
    this.clearCooldownTimer();
    const nextToken = ++this.token;
    const releaseDuck =
      request.ducksWorld !== false && this.acquireDuckFn
        ? this.acquireDuckFn(
            SPEECH_ARBITER_CONFIG.duckLevel,
            SPEECH_ARBITER_CONFIG.duckAttackSec,
            SPEECH_ARBITER_CONFIG.duckReleaseSec
          )
        : null;
    this.activateLease(request, nextToken, now, releaseDuck);
  }

  private activateLease(
    request: SpeechRequest,
    leaseToken: number,
    now: number,
    releaseDuck: (() => void) | null
  ): void {
    if (request.dedupeKey) {
      this.recentDedupe.set(request.dedupeKey, {
        atMs: now,
        priority: request.priority,
        source: request.source,
      });
    }

    let completedSynchronously = false;
    const lease: ActiveLease = {
      token: leaseToken,
      request,
      control: { stop: () => {} },
      startedAtMs: now,
      expectedEndAtMs: now + Math.max(0, request.estimatedDurationMs),
      releaseDuck,
    };
    this.active = lease;

    const onComplete = (): void => {
      if (!this.active || this.active.token !== leaseToken) return;
      completedSynchronously = true;
      this.completeActive(leaseToken);
    };

    const updateDuration = (durationMs: number): void => {
      if (!this.active || this.active.token !== leaseToken) return;
      this.active.expectedEndAtMs = this.active.startedAtMs + Math.max(0, durationMs);
    };

    try {
      const control = request.start(onComplete, updateDuration);
      if (!completedSynchronously && this.active && this.active.token === leaseToken) {
        this.active.control = control;
      }
    } catch {
      if (this.active && this.active.token === leaseToken) {
        this.completeActive(leaseToken);
      }
    }
  }

  private completeActive(leaseToken: number): void {
    if (!this.active || this.active.token !== leaseToken) return;
    const finished = this.active;
    this.active = null;
    finished.releaseDuck?.();

    const now = this.clock.now();
    this.cooldownUntilMs = finished.request.subtitleOnly ? now : now + this.postSpeechGapMs;
    this.pruneExpiredPending(this.cooldownUntilMs);
    this.scheduleCooldownDrain(now);
  }

  private scheduleCooldownDrain(now: number): void {
    this.clearCooldownTimer();
    if (!this.pending || this.active) return;

    const waitMs = Math.max(0, this.cooldownUntilMs - now);
    if (now + waitMs > this.pending.expiresAtMs) {
      this.pending = null;
      return;
    }

    this.cooldownTimer = this.clock.setTimeout(() => {
      this.cooldownTimer = null;
      if (this.active || !this.pending) return;
      const fireNow = this.clock.now();
      if (fireNow > this.pending.expiresAtMs) {
        this.pending = null;
        return;
      }
      const next = this.pending.request;
      this.pending = null;
      this.startLease(next, fireNow);
    }, waitMs);
  }

  private pruneExpiredPending(now: number): void {
    if (this.pending && now > this.pending.expiresAtMs) {
      this.pending = null;
    }
  }

  private pruneDedupe(now: number): void {
    for (const [key, entry] of this.recentDedupe.entries()) {
      if (now - entry.atMs >= this.dedupeWindowMs) {
        this.recentDedupe.delete(key);
      }
    }
  }

  private clearCooldownTimer(): void {
    if (this.cooldownTimer !== null) {
      this.clock.clearTimeout(this.cooldownTimer);
      this.cooldownTimer = null;
    }
  }
}
