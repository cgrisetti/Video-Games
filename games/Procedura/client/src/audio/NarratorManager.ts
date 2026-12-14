/**
 * Commentary booth audio engine.
 *
 * Plays the pre-baked Alistair / Cecil clips listed in /audio/narrator/manifest.json when the server
 * sends a `narrator_cue`. All spoken playback is coordinated through the unified `SpeechArbiter`
 * hard mutex so booth clips never overlap hero TTS, fog/drawbridge/timer callouts, or other cues,
 * while preserving Alistair & Cecil's scripted negative-gap comedic cut-ins within a single cue.
 *
 * Graph: source -> fadeGain -> AnalyserNode (fftSize=128) -> StereoPanner (-0.18 / +0.18) -> boothGain (0.85 x volume) -> compressor -> destination.
 * World audio (SFX) ducking is reference-counted via `SpeechArbiter` -> `SoundEffects.acquireDuck`.
 */
import {
  BOOTH_SPEAKERS,
  resolveBossNarratorCues,
  type BoothSpeaker,
  type CompiledNarratorCue,
  type NarratorCategory,
  type NarratorCuePacket,
  type NarratorManifest,
  type NarratorPriority,
} from '../../../shared/narratorTypes';
import type { WorldBossId } from '../../../shared/protocol';
import { NarratorQueue, buildSubtitleOnlyCue, buildTurnSchedule } from './NarratorQueue';
import { SoundEffects } from './SoundEffects';
import { SpeechArbiter, type SpeechPriority } from './SpeechArbiter';

export interface NarratorPrefs {
  volume: number;
  muted: boolean;
  subtitles: boolean;
}

export interface NarratorTurnDisplayOptions {
  /** True when this turn cuts in early over the prior speaker (`gapMs < 0`). */
  interrupted?: boolean;
}

/** What the subtitle toast needs from the manager */
export interface NarratorDisplay {
  beginCue(cue: CompiledNarratorCue): void;
  showTurn(cue: CompiledNarratorCue, turnIndex: number, options?: NarratorTurnDisplayOptions): void;
  endCue(): void;
  setPhase?(phase: string): void;
  setVuLevels?(straight: number, chaos: number): void;
}

const PREFS_KEY = 'procedura_narrator_prefs';
const DEFAULT_PREFS: NarratorPrefs = { volume: 0.85, muted: false, subtitles: true };
const MANIFEST_URL = '/audio/narrator/manifest.json';
const AUDIO_BASE = '/audio/narrator/';

const BOOTH_GAIN = 0.85;
const INTERRUPT_FADE_SEC = 0.08;

/** Lightweight AnalyserNode FFT size (128-byte reusable time-domain buffer per speaker). */
export const NARRATOR_ANALYSER_FFT_SIZE = 128;
const VU_NOISE_FLOOR = 0.02;
const VU_GAIN = 3.4;
const VU_ATTACK_ALPHA = 0.45;
const VU_RELEASE_ALPHA = 0.22;
const VU_ZERO_EPSILON = 0.005;

/**
 * Computes a normalized [0, 1] speech amplitude level from Web Audio
 * `AnalyserNode.getByteTimeDomainData` unsigned 8-bit PCM samples (silence = 128).
 */
export function computeRmsLevelFromTimeDomain(samples: Uint8Array): number {
  const len = samples.length;
  if (len === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const norm = (samples[i] - 128) / 128;
    sumSq += norm * norm;
  }
  const rms = Math.sqrt(sumSq / len);
  if (rms <= VU_NOISE_FLOOR) return 0;
  const scaled = (rms - VU_NOISE_FLOOR) * VU_GAIN;
  return scaled >= 1 ? 1 : scaled;
}

function smoothVu(prev: number, next: number): number {
  const alpha = next > prev ? VU_ATTACK_ALPHA : VU_RELEASE_ALPHA;
  const value = prev + (next - prev) * alpha;
  return value < VU_ZERO_EPSILON ? 0 : value > 1 ? 1 : value;
}

/** Categories whose high-priority server cues represent combat/death banter rather than urgent objectives. */
const NORMAL_PRIORITY_CATEGORIES = new Set<NarratorCategory>([
  'hero_kill',
  'team_wipe',
  'turret_dive_death',
]);

/** Map server narrator cues into the unified 4-tier client SpeechArbiter priority hierarchy. */
export function mapNarratorSpeechPriority(
  category: NarratorCategory,
  packetPriority: NarratorPriority
): SpeechPriority {
  if (packetPriority === 'critical') return 'critical';
  if (packetPriority === 'flavor') return 'low';
  if (NORMAL_PRIORITY_CATEGORIES.has(category)) return 'normal';
  return 'high';
}

/** Semantic dedupe key shared with VoiceSystem so the same beat isn't double-announced. */
export function narratorDedupeKey(category: NarratorCategory): string | undefined {
  if (category === 'miniboss_spawn' || category === 'boss_spawn') return 'miniboss_spawn';
  if (category === 'act3_collapse') return 'act3_extraction';
  if (category === 'act2_drawbridge') return 'act2_drawbridge';
  return undefined;
}

export function loadNarratorPrefs(): NarratorPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const p = JSON.parse(raw) as Partial<NarratorPrefs>;
    return {
      volume: typeof p.volume === 'number' ? Math.min(1, Math.max(0, p.volume)) : DEFAULT_PREFS.volume,
      muted: typeof p.muted === 'boolean' ? p.muted : DEFAULT_PREFS.muted,
      subtitles: typeof p.subtitles === 'boolean' ? p.subtitles : DEFAULT_PREFS.subtitles,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function saveNarratorPrefs(p: NarratorPrefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* storage blocked: prefs last for this page only */
  }
}

interface ActivePlayback {
  token: number;
  sources: AudioBufferSourceNode[];
  /** Per-speaker gains for this cue, so an interrupt fades just this cue */
  fadeGains: GainNode[];
}

export class NarratorManager {
  private readonly queue = new NarratorQueue();
  private readonly arbiter: SpeechArbiter;
  private prefs: NarratorPrefs = loadNarratorPrefs();
  private manifestLoaded = false;
  private manifestCues: CompiledNarratorCue[] = [];
  private bossCueBags = new Map<string, string[]>();
  private bossLastPicked = new Map<string, string>();
  private timers: number[] = [];
  private token = 0;
  private requestSeq = 0;
  private active: ActivePlayback | null = null;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private preloadingPriority = false;
  private phase = '';

  // Booth graph (built on first voiced cue)
  private ctx: AudioContext | null = null;
  private boothGain: GainNode | null = null;
  private panners: Partial<Record<BoothSpeaker, StereoPannerNode>> = {};
  private analysers: Partial<Record<BoothSpeaker, AnalyserNode>> = {};
  private analyserBuffers: Partial<Record<BoothSpeaker, Uint8Array<ArrayBuffer>>> = {};
  private speakerInputs: Partial<Record<BoothSpeaker, AudioNode>> = {};
  private vuRafId: number | null = null;
  private smoothedVu: Record<BoothSpeaker, number> = { straight: 0, chaos: 0 };

  constructor(private readonly display: NarratorDisplay, arbiter?: SpeechArbiter) {
    this.arbiter = arbiter ?? SpeechArbiter.getShared();
    void this.loadManifest();
    // Browsers only start audio after a user gesture
    if (typeof window !== 'undefined') {
      const unlock = (): void => {
        const ctx = SoundEffects.ensureAudioContext();
        if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
        this.maybePreloadPriorityClips();
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
      };
      window.addEventListener('pointerdown', unlock);
      window.addEventListener('keydown', unlock);
    }
  }

  get preferences(): NarratorPrefs {
    return { ...this.prefs };
  }

  setPrefs(patch: Partial<NarratorPrefs>): void {
    this.prefs = { ...this.prefs, ...patch };
    saveNarratorPrefs(this.prefs);
    if (this.boothGain && this.ctx) {
      this.boothGain.gain.setTargetAtTime(BOOTH_GAIN * this.prefs.volume, this.ctx.currentTime, 0.03);
    }
    if (this.prefs.muted && this.active) {
      this.stopVuMetering();
      // Silence the current clips; if subtitles are also off, release the speech arbiter right away
      if (!this.prefs.subtitles) {
        this.arbiter.stopSource('booth', INTERRUPT_FADE_SEC);
      } else {
        this.fadeOutActive(INTERRUPT_FADE_SEC);
      }
    }
    if (!this.prefs.subtitles) {
      this.stopVuMetering();
      this.display.endCue();
      if (this.prefs.muted) {
        this.arbiter.stopSource('booth', INTERRUPT_FADE_SEC);
      }
    }
    if (!this.prefs.muted) {
      this.maybePreloadPriorityClips();
    }
  }

  setManifestCues(cues: CompiledNarratorCue[]): void {
    this.manifestCues = cues;
    this.queue.setCues(cues);
    this.bossCueBags.clear();
    this.bossLastPicked.clear();
    this.manifestLoaded = true;
    this.maybePreloadPriorityClips();
  }

  private async loadManifest(): Promise<void> {
    try {
      const res = await fetch(MANIFEST_URL, { cache: 'no-cache' });
      if (!res.ok) return;
      const manifest = (await res.json()) as NarratorManifest;
      if (!Array.isArray(manifest.cues)) return;
      this.setManifestCues(manifest.cues);
    } catch {
      /* no manifest: the booth stays quiet */
    }
  }

  private pickBossCue(
    pool: readonly CompiledNarratorCue[],
    category: NarratorCategory,
    bossId?: WorldBossId
  ): CompiledNarratorCue | null {
    if (pool.length === 0) return null;
    const key = `${category}|${bossId ?? '*'}`;
    let bag = this.bossCueBags.get(key);
    if (!bag || bag.length === 0) {
      bag = pool.map((c) => c.id);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      const last = this.bossLastPicked.get(key);
      if (bag.length > 1 && bag[bag.length - 1] === last) {
        [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
      }
      this.bossCueBags.set(key, bag);
    }
    const id = bag.pop()!;
    this.bossLastPicked.set(key, id);
    return pool.find((c) => c.id === id) ?? null;
  }

  private submitBoothCue(
    reqId: string,
    cue: CompiledNarratorCue,
    priority: SpeechPriority,
    ducksWorld: boolean,
    dedupeKey?: string,
    recordStart = false,
    cardId?: string,
    subtitleOnly = !ducksWorld
  ): void {
    this.arbiter.submit({
      id: reqId,
      source: 'booth',
      priority,
      estimatedDurationMs: cue.totalDurationMs + 250,
      dedupeKey,
      ducksWorld,
      subtitleOnly,
      start: (onComplete, updateDuration) => {
        if (recordStart) {
          this.queue.recordStarted(cue.category, performance.now(), cardId);
        }
        const leaseToken = ++this.token;
        void this.play(cue, leaseToken, onComplete, updateDuration);
        return {
          stop: (fadeSec?: number) => {
            if (this.token === leaseToken) {
              this.stopActive(fadeSec ?? INTERRUPT_FADE_SEC);
            }
          },
        };
      },
    });
  }

  /** Server cue arrived */
  handleCue(packet: NarratorCuePacket): void {
    if (!packet?.category) return;

    // Boss-scoped cues (boss_spawn / boss_kill):
    // If manifest.json contains compiled voiced audio for (category, bossId), play the voiced .mp3
    // turns through the Spoken-Audio Arbiter; otherwise fall back cleanly to customTurns subtitles.
    if (packet.category === 'boss_spawn' || packet.category === 'boss_kill') {
      const voicedBossPool = this.manifestLoaded
        ? resolveBossNarratorCues(this.manifestCues, packet.category, packet.bossId, true)
        : [];
      if (voicedBossPool.length > 0) {
        const speechPriority = mapNarratorSpeechPriority(packet.category, packet.priority);
        const dedupeKey = narratorDedupeKey(packet.category);
        const willPlayAudio = !this.prefs.muted;
        if (!willPlayAudio && !this.prefs.subtitles) return;

        const picked = this.pickBossCue(voicedBossPool, packet.category, packet.bossId);
        if (!picked) return;
        const reqId = `booth_${packet.category}_${packet.bossId ?? 'boss'}_${++this.requestSeq}`;
        this.submitBoothCue(
          reqId,
          picked,
          speechPriority,
          willPlayAudio,
          willPlayAudio ? dedupeKey : undefined,
          true,
          undefined,
          !willPlayAudio
        );
        return;
      }
    }

    // Subtitle-only custom / placecraft booth cue (e.g., tile_discovery, specialist_gag, or unbaked boss fallback)
    if (packet.subtitleOnly || (packet.customTurns && packet.customTurns.length > 0)) {
      if (!this.prefs.subtitles) return;
      const isPlacecraftFlavor =
        packet.category === 'tile_discovery' || packet.category === 'specialist_gag';
      if (isPlacecraftFlavor) {
        const check = this.queue.canAccept(packet, performance.now());
        if (!check.ok) return;
      }
      const subtitleCue = buildSubtitleOnlyCue(packet);
      if (!subtitleCue) return;
      const uniqueCue: CompiledNarratorCue = {
        ...subtitleCue,
        id: `${subtitleCue.id}_${++this.requestSeq}`,
      };
      this.submitBoothCue(
        uniqueCue.id,
        uniqueCue,
        mapNarratorSpeechPriority(packet.category, packet.priority),
        false,
        undefined,
        isPlacecraftFlavor,
        packet.cardId,
        true
      );
      return;
    }

    // Never fall through to generic NarratorQueue for boss_spawn/boss_kill (strict bossId isolation)
    if (packet.category === 'boss_spawn' || packet.category === 'boss_kill') {
      if (!this.manifestLoaded || !this.prefs.subtitles) return;
      const unvoicedPool = resolveBossNarratorCues(this.manifestCues, packet.category, packet.bossId, false);
      const picked = this.pickBossCue(unvoicedPool, packet.category, packet.bossId);
      if (!picked) return;
      this.submitBoothCue(
        `booth_${packet.category}_${packet.bossId ?? 'boss'}_${++this.requestSeq}`,
        picked,
        mapNarratorSpeechPriority(packet.category, packet.priority),
        false,
        undefined,
        false,
        undefined,
        true
      );
      return;
    }

    if (!this.manifestLoaded) return;
    const nowMs = performance.now();
    const check = this.queue.canAccept(packet, nowMs);
    if (!check.ok) return;

    const pool = this.queue.poolFor(packet.category, packet.heroId);
    if (pool.length === 0) return;

    const estimatedDurationMs = pool[0].totalDurationMs + 250;
    const speechPriority = mapNarratorSpeechPriority(packet.category, packet.priority);
    const dedupeKey = narratorDedupeKey(packet.category);
    const willPlayAudio =
      !this.prefs.muted && pool.some((c) => c.turns.some((t) => Boolean(t.audioFile)));

    // If both commentary audio and subtitles are disabled, don't claim the speech mutex at all
    if (!willPlayAudio && !this.prefs.subtitles) return;

    const reqId = `booth_${packet.category}_${++this.requestSeq}`;
    this.arbiter.submit({
      id: reqId,
      source: 'booth',
      priority: speechPriority,
      estimatedDurationMs,
      dedupeKey: willPlayAudio ? dedupeKey : undefined,
      ducksWorld: willPlayAudio,
      subtitleOnly: !willPlayAudio,
      forceImmediate: packet.category === 'victory' || packet.category === 'defeat',
      start: (onComplete, updateDuration) => {
        const picked = this.queue.pickCue(packet.category, packet.heroId);
        if (!picked) {
          onComplete();
          return { stop: () => {} };
        }
        this.queue.recordStarted(picked.category, performance.now());
        const leaseToken = ++this.token;
        void this.play(picked, leaseToken, onComplete, updateDuration);
        return {
          stop: (fadeSec?: number) => {
            if (this.token === leaseToken) {
              this.stopActive(fadeSec ?? INTERRUPT_FADE_SEC);
            }
          },
        };
      },
    });
  }

  /** Called with every snapshot phase. Going back to the lobby stops the booth. */
  setPhase(phase: string): void {
    if (phase === this.phase) return;
    this.phase = phase;
    if (phase === 'lobby') {
      this.stop();
    } else if (phase === 'countdown' || phase === 'playing') {
      this.maybePreloadPriorityClips();
    }
    this.display.setPhase?.(phase);
  }

  /**
   * Lazily preload and decode critical + high `.mp3` clips once a match starts (`countdown`/`playing`)
   * so first-play decode latency drops below 50 ms without blocking frame delivery or loading in lobby.
   */
  public preloadPriorityClips(): void {
    this.maybePreloadPriorityClips(true);
  }

  private maybePreloadPriorityClips(force = false): void {
    if (this.preloadingPriority) return;
    if (!this.manifestLoaded || this.prefs.muted) return;
    if (!force && this.phase !== 'countdown' && this.phase !== 'playing') return;
    if (typeof fetch !== 'function') return;
    const ctx = this.ensureGraph();
    if (!ctx) return;

    const orderedFiles: string[] = [];
    const seen = new Set<string>();
    for (const prio of ['critical', 'high'] as const) {
      for (const cue of this.manifestCues) {
        if (cue.priority !== prio) continue;
        for (const turn of cue.turns) {
          if (!turn.audioFile || seen.has(turn.audioFile) || this.buffers.has(turn.audioFile)) continue;
          seen.add(turn.audioFile);
          orderedFiles.push(turn.audioFile);
        }
      }
    }
    if (orderedFiles.length === 0) return;

    this.preloadingPriority = true;
    const BATCH_SIZE = 3;
    const scheduleNext = (idx: number): void => {
      if (idx >= orderedFiles.length || this.prefs.muted) {
        this.preloadingPriority = false;
        return;
      }
      const batch = orderedFiles.slice(idx, idx + BATCH_SIZE);
      void Promise.all(batch.map((file) => this.loadBuffer(ctx, file))).finally(() => {
        if (idx + BATCH_SIZE >= orderedFiles.length || this.prefs.muted) {
          this.preloadingPriority = false;
          return;
        }
        if (typeof window !== 'undefined') {
          window.setTimeout(() => scheduleNext(idx + BATCH_SIZE), 25);
        } else {
          scheduleNext(idx + BATCH_SIZE);
        }
      });
    };
    scheduleNext(0);
  }

  /** Live normalized [0, 1] amplitude for a booth speaker (0 when idle, muted, or unvoiced). */
  getSpeakerLevel(speaker: BoothSpeaker): number {
    if (!this.active || this.prefs.muted) return 0;
    const analyser = this.analysers[speaker];
    const buf = this.analyserBuffers[speaker];
    if (!analyser || !buf) return 0;
    analyser.getByteTimeDomainData(buf);
    return computeRmsLevelFromTimeDomain(buf);
  }

  /** True while the audio-reactive VU RAF loop is running. Always false when idle. */
  get isVuMeteringActive(): boolean {
    return this.vuRafId !== null;
  }

  /** Leaving the match: stop everything and forget cooldowns */
  stop(): void {
    this.arbiter.stopAll(INTERRUPT_FADE_SEC);
    this.stopActive(INTERRUPT_FADE_SEC);
    this.queue.clear();
  }

  // -------------------------------------------------------------------------

  private ensureGraph(): AudioContext | null {
    const ctx = SoundEffects.ensureAudioContext();
    if (!ctx) return null;
    if (this.ctx !== ctx) {
      this.ctx = ctx;
      this.panners = {};
      this.analysers = {};
      this.analyserBuffers = {};
      this.speakerInputs = {};
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 3;
      comp.attack.value = 0.008;
      comp.release.value = 0.15;
      comp.connect(ctx.destination);
      this.boothGain = ctx.createGain();
      this.boothGain.gain.value = BOOTH_GAIN * this.prefs.volume;
      this.boothGain.connect(comp);
      for (const sp of ['straight', 'chaos'] as const) {
        const pan = ctx.createStereoPanner();
        pan.pan.value = BOOTH_SPEAKERS[sp].pan;
        pan.connect(this.boothGain);
        this.panners[sp] = pan;
        if (typeof ctx.createAnalyser === 'function') {
          const analyser = ctx.createAnalyser();
          analyser.fftSize = NARRATOR_ANALYSER_FFT_SIZE;
          analyser.smoothingTimeConstant = 0.72;
          analyser.connect(pan);
          this.analysers[sp] = analyser;
          this.analyserBuffers[sp] = new Uint8Array(new ArrayBuffer(analyser.fftSize));
          this.speakerInputs[sp] = analyser;
        } else {
          this.speakerInputs[sp] = pan;
        }
      }
    }
    return ctx;
  }

  private startVuMetering(): void {
    if (this.vuRafId !== null) return;
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
    if (typeof this.display.setVuLevels !== 'function') return;
    const tick = (): void => {
      this.vuRafId = null;
      if (!this.active || this.prefs.muted || !this.prefs.subtitles) {
        this.resetVuLevels();
        return;
      }
      const rawStraight = this.getSpeakerLevel('straight');
      const rawChaos = this.getSpeakerLevel('chaos');
      this.smoothedVu.straight = smoothVu(this.smoothedVu.straight, rawStraight);
      this.smoothedVu.chaos = smoothVu(this.smoothedVu.chaos, rawChaos);
      this.display.setVuLevels?.(this.smoothedVu.straight, this.smoothedVu.chaos);
      this.vuRafId = window.requestAnimationFrame(tick);
    };
    this.vuRafId = window.requestAnimationFrame(tick);
  }

  private stopVuMetering(): void {
    if (
      this.vuRafId !== null &&
      typeof window !== 'undefined' &&
      typeof window.cancelAnimationFrame === 'function'
    ) {
      window.cancelAnimationFrame(this.vuRafId);
    }
    this.vuRafId = null;
    this.resetVuLevels();
  }

  private resetVuLevels(): void {
    this.smoothedVu.straight = 0;
    this.smoothedVu.chaos = 0;
    this.display.setVuLevels?.(0, 0);
  }

  private loadBuffer(ctx: AudioContext, file: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(file);
    if (!p) {
      p = fetch(AUDIO_BASE + file)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((data) => ctx.decodeAudioData(data))
        .catch(() => null);
      this.buffers.set(file, p);
      // Let a failed load be retried next time
      void p.then((b) => {
        if (!b) this.buffers.delete(file);
      });
    }
    return p;
  }

  private async play(
    cue: CompiledNarratorCue,
    token: number,
    onComplete: () => void,
    updateDuration: (durationMs: number) => void
  ): Promise<void> {
    const wantAudio = !this.prefs.muted && cue.turns.some((t) => !!t.audioFile);
    const ctx = wantAudio ? this.ensureGraph() : null;
    const audioReady = !!ctx && ctx.state === 'running';

    // Prefetch and decode every turn before turn 0 starts
    let buffers: (AudioBuffer | null)[] = cue.turns.map(() => null);
    if (audioReady && ctx) {
      buffers = await Promise.all(cue.turns.map((t) => (t.audioFile ? this.loadBuffer(ctx, t.audioFile) : null)));
      if (token !== this.token) return; // preempted or stopped while loading
    }
    const voiced = buffers.some((b) => !!b);

    const clockNow = voiced && ctx ? ctx.currentTime : performance.now() / 1000;
    // Intra-cue Alistair & Cecil turn timeline (including scripted negative-gap cut-ins)
    const schedule = buildTurnSchedule(
      cue.turns,
      clockNow,
      buffers.map((b) => (b ? b.duration : null))
    );

    const totalMs = Math.max(0, (schedule.endSec - clockNow) * 1000) + 250;
    updateDuration(totalMs);

    const playback: ActivePlayback = { token, sources: [], fadeGains: [] };
    this.active = playback;

    if (voiced && ctx) {
      // source -> per-speaker fade gain -> speaker AnalyserNode -> speaker StereoPanner -> boothGain
      const fades: Partial<Record<BoothSpeaker, GainNode>> = {};
      cue.turns.forEach((t, i) => {
        const buf = buffers[i];
        const inputNode = this.speakerInputs[t.speaker] ?? this.panners[t.speaker];
        if (!buf || !inputNode) return;
        let fade = fades[t.speaker];
        if (!fade) {
          fade = ctx.createGain();
          fade.connect(inputNode);
          fades[t.speaker] = fade;
          playback.fadeGains.push(fade);
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(fade);
        src.start(schedule.starts[i]);
        playback.sources.push(src);
      });
    }

    // UI timers aligned to each turn start
    const toMs = (sec: number): number => Math.max(0, (sec - clockNow) * 1000);
    if (this.prefs.subtitles) this.display.beginCue(cue);
    if (voiced && this.prefs.subtitles && !this.prefs.muted) {
      this.startVuMetering();
    } else {
      this.stopVuMetering();
    }
    cue.turns.forEach((turn, i) => {
      const interrupted = i > 0 && turn.gapMs < 0;
      this.timers.push(
        window.setTimeout(() => {
          if (token !== this.token || !this.prefs.subtitles) return;
          this.display.showTurn(cue, i, { interrupted });
        }, toMs(schedule.starts[i]))
      );
    });
    this.timers.push(
      window.setTimeout(() => {
        if (token !== this.token) return;
        this.finish(onComplete);
      }, totalMs)
    );
  }

  private finish(onComplete: () => void): void {
    this.clearTimers();
    this.active = null;
    this.stopVuMetering();
    this.display.endCue();
    this.queue.recordEnded(performance.now());
    onComplete();
  }

  private stopActive(fadeSec: number): void {
    this.token += 1;
    this.clearTimers();
    this.fadeOutActive(fadeSec);
    this.active = null;
    this.stopVuMetering();
    this.display.endCue();
  }

  private fadeOutActive(fadeSec: number): void {
    const a = this.active;
    if (!a || !this.ctx) return;
    const t = this.ctx.currentTime;
    for (const g of a.fadeGains) {
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0, t + fadeSec);
    }
    for (const s of a.sources) {
      try {
        s.stop(t + fadeSec + 0.01);
      } catch {
        /* already stopped */
      }
    }
  }

  private clearTimers(): void {
    for (const id of this.timers) window.clearTimeout(id);
    this.timers = [];
  }
}
