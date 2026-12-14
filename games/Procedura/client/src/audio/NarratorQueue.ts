/**
 * Commentary booth queue: pure decision logic, no browser code (unit-tested in __tests__).
 *
 * - Shuffle bag per (category, heroId): every line plays before any repeats, never the same twice in a row.
 *   A hero with no lines of its own falls back to the generic lines for that category.
 * - critical: always plays; interrupts whatever is on and clears any queued high cue.
 * - high: plays when idle, otherwise waits in a 1-slot queue for up to 2.5 s.
 * - flavor: dropped when the booth is busy or less than 8 s after the last banter ended.
 * - high: 22 s client cooldown per category (aligned with server NARRATOR_DIRECTOR_CONFIG.high.perCategorySec).
 * - flavor: 35 s client cooldown per category.
 */
import {
  DEFAULT_TURN_GAP_MS,
  PLACECRAFT_NARRATOR_DEFAULTS,
  computeTurnTimeline,
  estimateTurnDurationMs,
  type CompiledNarratorCue,
  type NarratorCategory,
  type NarratorCuePacket,
  type NarratorPriority,
} from '../../../shared/narratorTypes';
import {
  resolveCardDiscoveryCue,
  resolveCardSpecialist,
} from '../../../shared/decks/specialEnemies';

/**
 * Compiles a subtitle-only `CompiledNarratorCue` (strictly `audioFile: ''` on every turn,
 * so `NarratorManager` never attempts audio fetch/decode) from `packet.customTurns`,
 * `tile_discovery` card registry, or `specialist_gag` card registry.
 */
export function buildSubtitleOnlyCue(packet: NarratorCuePacket): CompiledNarratorCue | null {
  if (packet.customTurns && packet.customTurns.length > 0) {
    const turns = packet.customTurns.map((t, turnIndex) => ({
      turnIndex,
      speaker: t.speaker,
      text: t.text,
      audioFile: '',
      durationMs: estimateTurnDurationMs(t.text),
      gapMs:
        turnIndex === 0
          ? 0
          : packet.category === 'tile_discovery'
            ? -120
            : DEFAULT_TURN_GAP_MS,
      hash: `sub_${packet.category}_${packet.cardId ?? packet.bossId ?? 'custom'}_${turnIndex}`,
    }));
    const timeline = computeTurnTimeline(turns);
    return {
      id: `sub_${packet.category}_${packet.cardId ?? packet.bossId ?? 'custom'}`,
      category: packet.category,
      priority: packet.priority,
      ...(packet.bossId ? { bossId: packet.bossId } : {}),
      turns,
      totalDurationMs: timeline.totalMs,
    };
  }

  if (packet.category === 'tile_discovery' && packet.cardId) {
    const script = resolveCardDiscoveryCue(packet.cardId);
    if (!script || script.turns.length === 0) return null;
    const turns = script.turns.map((t, turnIndex) => ({
      turnIndex,
      speaker: t.speaker,
      text: t.text,
      audioFile: '',
      durationMs: estimateTurnDurationMs(t.text),
      gapMs: turnIndex === 0 ? 0 : (t.gapMs ?? DEFAULT_TURN_GAP_MS),
      hash: `sub_${script.id}_${turnIndex}`,
    }));
    const timeline = computeTurnTimeline(turns);
    return {
      id: script.id,
      category: 'tile_discovery',
      priority: script.priority,
      cooldownSec: script.cooldownSec ?? PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
      turns,
      totalDurationMs: timeline.totalMs,
    };
  }

  if (packet.category === 'specialist_gag' && packet.cardId) {
    const assignment = resolveCardSpecialist(packet.cardId);
    if (!assignment?.gagLine) return null;
    const line = `${assignment.displayName}: ${assignment.gagLine}`;
    const durationMs = estimateTurnDurationMs(line);
    return {
      id: `specialist_gag_${assignment.cardId}`,
      category: 'specialist_gag',
      priority: packet.priority,
      cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
      turns: [
        {
          turnIndex: 0,
          speaker: 'chaos',
          text: line,
          audioFile: '',
          durationMs,
          gapMs: 0,
          hash: `sub_gag_${assignment.cardId}_0`,
        },
      ],
      totalDurationMs: durationMs,
    };
  }

  return null;
}

export const NARRATOR_QUEUE_CONFIG = {
  highQueueTtlMs: 2500,
  flavorQuietAfterMs: 8000,
  highCategoryCooldownMs: 22000,
  flavorCategoryCooldownMs: 35000,
  /** @deprecated Prefer highCategoryCooldownMs / flavorCategoryCooldownMs */
  clientCategoryCooldownMs: 35000,
  /** First turn starts this long after "now" on the audio clock */
  leadInSec: 0.02,
  /** A turn never starts sooner than this after the previous turn started */
  minTurnSpacingSec: 0.15,
} as const;

export type QueueDecision =
  | { action: 'play'; cue: CompiledNarratorCue; interrupt: boolean }
  | { action: 'queued' }
  | { action: 'drop'; reason: 'cooldown' | 'busy' | 'quiet' | 'no_lines' };

interface Playing {
  cue: CompiledNarratorCue;
  priority: NarratorPriority;
}

interface Queued {
  packet: NarratorCuePacket;
  expiresAt: number;
}

export class NarratorQueue {
  private cues: CompiledNarratorCue[] = [];
  private bags = new Map<string, string[]>();
  private lastPicked = new Map<string, string>();
  private lastPlayedAt = new Map<NarratorCategory, number>();
  private seenDiscoveryCards = new Set<string>();
  private playing: Playing | null = null;
  private queued: Queued | null = null;
  private lastBanterEndAt = Number.NEGATIVE_INFINITY;

  constructor(
    cues: CompiledNarratorCue[] = [],
    private readonly rng: () => number = Math.random
  ) {
    this.setCues(cues);
  }

  setCues(cues: CompiledNarratorCue[]): void {
    this.cues = cues;
    this.bags.clear();
    this.lastPicked.clear();
  }

  get isBusy(): boolean {
    return this.playing !== null;
  }

  get current(): CompiledNarratorCue | null {
    return this.playing?.cue ?? null;
  }

  get hasQueued(): boolean {
    return this.queued !== null;
  }

  /** The pool a (category, hero) pair draws from: the hero's own lines, else the generic ones. */
  poolFor(category: NarratorCategory, heroId?: string): CompiledNarratorCue[] {
    const ofCat = this.cues.filter((c) => c.category === category);
    if (heroId) {
      const own = ofCat.filter((c) => c.heroId === heroId);
      if (own.length > 0) return own;
    }
    const generic = ofCat.filter((c) => !c.heroId);
    return generic.length > 0 ? generic : heroId ? [] : ofCat;
  }

  /** Shuffle-bag draw. Returns null when the category has no lines at all. */
  pickCue(category: NarratorCategory, heroId?: string): CompiledNarratorCue | null {
    const pool = this.poolFor(category, heroId);
    if (pool.length === 0) return null;
    const key = `${category}|${pool[0].heroId ?? '*'}`;
    let bag = this.bags.get(key);
    if (!bag || bag.length === 0) {
      bag = pool.map((c) => c.id);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      // No back-to-back repeat across a refill: the bag is drawn from the end
      const last = this.lastPicked.get(key);
      if (bag.length > 1 && bag[bag.length - 1] === last) {
        [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
      }
      this.bags.set(key, bag);
    }
    const id = bag.pop()!;
    this.lastPicked.set(key, id);
    return pool.find((c) => c.id === id) ?? null;
  }

  private normalizeDiscoveryCardKey(cardId?: string): string | null {
    if (!cardId) return null;
    return cardId.replace(/_[a-d]$/, '');
  }

  private resolvePacketCue(packet: NarratorCuePacket): CompiledNarratorCue | null {
    if (packet.subtitleOnly || (packet.customTurns && packet.customTurns.length > 0)) {
      const subCue = buildSubtitleOnlyCue(packet);
      if (subCue) return subCue;
    }
    return this.pickCue(packet.category, packet.heroId);
  }

  private hasPacketCue(packet: NarratorCuePacket): boolean {
    if (packet.subtitleOnly || (packet.customTurns && packet.customTurns.length > 0)) {
      if (buildSubtitleOnlyCue(packet)) return true;
    }
    return this.poolFor(packet.category, packet.heroId).length > 0;
  }

  private categoryCooldownMs(priority: NarratorPriority): number {
    return priority === 'high'
      ? NARRATOR_QUEUE_CONFIG.highCategoryCooldownMs
      : NARRATOR_QUEUE_CONFIG.flavorCategoryCooldownMs;
  }

  /** A cue packet arrived. Decides whether to play it now, hold it, or drop it. */
  offer(packet: NarratorCuePacket, nowMs: number): QueueDecision {
    const C = NARRATOR_QUEUE_CONFIG;
    if (packet.category === 'tile_discovery') {
      const cardKey = this.normalizeDiscoveryCardKey(packet.cardId);
      if (cardKey && this.seenDiscoveryCards.has(cardKey)) {
        return { action: 'drop', reason: 'cooldown' };
      }
    }
    if (packet.priority !== 'critical') {
      const last = this.lastPlayedAt.get(packet.category);
      if (last !== undefined && nowMs - last < this.categoryCooldownMs(packet.priority)) {
        return { action: 'drop', reason: 'cooldown' };
      }
    }

    if (packet.priority === 'critical') {
      const cue = this.resolvePacketCue(packet);
      if (!cue) return { action: 'drop', reason: 'no_lines' };
      const interrupt = this.playing !== null;
      this.queued = null;
      this.start(cue, packet.priority, nowMs, packet.cardId);
      return { action: 'play', cue, interrupt };
    }

    if (packet.priority === 'high') {
      if (this.playing) {
        if (!this.hasPacketCue(packet)) return { action: 'drop', reason: 'no_lines' };
        this.queued = { packet, expiresAt: nowMs + C.highQueueTtlMs };
        return { action: 'queued' };
      }
      const cue = this.resolvePacketCue(packet);
      if (!cue) return { action: 'drop', reason: 'no_lines' };
      this.start(cue, packet.priority, nowMs, packet.cardId);
      return { action: 'play', cue, interrupt: false };
    }

    // flavor
    if (this.playing) return { action: 'drop', reason: 'busy' };
    if (nowMs - this.lastBanterEndAt < C.flavorQuietAfterMs) return { action: 'drop', reason: 'quiet' };
    const cue = this.resolvePacketCue(packet);
    if (!cue) return { action: 'drop', reason: 'no_lines' };
    this.start(cue, packet.priority, nowMs, packet.cardId);
    return { action: 'play', cue, interrupt: false };
  }

  /** The current cue finished (or was stopped). Returns the queued high cue to play next, if still fresh. */
  complete(nowMs: number): CompiledNarratorCue | null {
    this.playing = null;
    this.lastBanterEndAt = nowMs;
    const q = this.queued;
    this.queued = null;
    if (!q || nowMs > q.expiresAt) return null;
    const cue = this.resolvePacketCue(q.packet);
    if (!cue) return null;
    this.start(cue, q.packet.priority, nowMs, q.packet.cardId);
    return cue;
  }

  /** Check client cooldown and flavor quiet window without mutating active playback state (used with SpeechArbiter). */
  canAccept(packet: NarratorCuePacket, nowMs: number): { ok: true } | { ok: false; reason: 'cooldown' | 'quiet' | 'no_lines' } {
    const C = NARRATOR_QUEUE_CONFIG;
    if (packet.category === 'tile_discovery') {
      const cardKey = this.normalizeDiscoveryCardKey(packet.cardId);
      if (cardKey && this.seenDiscoveryCards.has(cardKey)) {
        return { ok: false, reason: 'cooldown' };
      }
    }
    if (packet.priority !== 'critical') {
      const last = this.lastPlayedAt.get(packet.category);
      if (last !== undefined && nowMs - last < this.categoryCooldownMs(packet.priority)) {
        return { ok: false, reason: 'cooldown' };
      }
    }
    if (packet.priority === 'flavor' && nowMs - this.lastBanterEndAt < C.flavorQuietAfterMs) {
      return { ok: false, reason: 'quiet' };
    }
    if (!this.hasPacketCue(packet)) {
      return { ok: false, reason: 'no_lines' };
    }
    return { ok: true };
  }

  /** Record that a cue actually began playback (updates per-category cooldown & discovery dedup). */
  recordStarted(category: NarratorCategory, nowMs: number, cardId?: string): void {
    this.lastPlayedAt.set(category, nowMs);
    if (category === 'tile_discovery') {
      const cardKey = this.normalizeDiscoveryCardKey(cardId);
      if (cardKey) this.seenDiscoveryCards.add(cardKey);
    }
  }

  /** Record that a booth cue ended (updates flavor quiet window). */
  recordEnded(nowMs: number): void {
    this.lastBanterEndAt = nowMs;
  }

  /** Forget everything (leaving a match). */
  clear(): void {
    this.playing = null;
    this.queued = null;
    this.lastPlayedAt.clear();
    this.seenDiscoveryCards.clear();
    this.lastBanterEndAt = Number.NEGATIVE_INFINITY;
  }

  private start(cue: CompiledNarratorCue, priority: NarratorPriority, nowMs: number, cardId?: string): void {
    this.playing = { cue, priority };
    this.recordStarted(cue.category, nowMs, cardId);
  }
}

/**
 * Audio-clock schedule for one cue (seconds).
 * start[0] = now + 0.02; start[i] = max(start[i-1] + 0.15, end[i-1] + gapMs/1000).
 * `durationsSec[i]` is the decoded clip length when audio exists, else the manifest estimate.
 */
export function buildTurnSchedule(
  turns: ReadonlyArray<{ gapMs: number; durationMs: number }>,
  nowSec: number,
  durationsSec?: ReadonlyArray<number | null | undefined>
): { starts: number[]; ends: number[]; endSec: number } {
  const C = NARRATOR_QUEUE_CONFIG;
  const starts: number[] = [];
  const ends: number[] = [];
  let endSec = nowSec + C.leadInSec;
  turns.forEach((t, i) => {
    const dur = durationsSec?.[i] ?? t.durationMs / 1000;
    const start =
      i === 0 ? nowSec + C.leadInSec : Math.max(starts[i - 1] + C.minTurnSpacingSec, ends[i - 1] + t.gapMs / 1000);
    starts.push(start);
    ends.push(start + dur);
    endSec = Math.max(endSec, start + dur);
  });
  return { starts, ends, endSec };
}
