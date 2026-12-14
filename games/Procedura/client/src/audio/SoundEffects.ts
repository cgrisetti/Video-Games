import { DeckThemeId, HeroId, PokerCardRole } from '../../../shared/protocol';
import { DuckController } from './SpeechArbiter';

export class SoundEffects {
  private static ctx: AudioContext | null = null;
  private static masterGain: GainNode | null = null;
  /** World-audio duck (spoken audio lowers this while someone talks) */
  private static duckGain: GainNode | null = null;
  private static duckController = new DuckController((target, rampSec) => {
    SoundEffects.duckWorld(target, rampSec);
  });
  private static noiseBuffer: AudioBuffer | null = null;
  public static muted = false;
  private static _sfxEnabled = true;
  private static _voiceEnabled = true;
  private static lastLowHealthAt = 0;
  private static lastHoverAt = 0;

  public static get sfxEnabled(): boolean {
    return this._sfxEnabled && !this.muted;
  }

  public static set sfxEnabled(val: boolean) {
    this._sfxEnabled = val;
    this.muted = !val;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(val ? 0.88 : 0, this.ctx.currentTime);
    }
  }

  public static get voiceEnabled(): boolean {
    return this._voiceEnabled;
  }

  public static set voiceEnabled(val: boolean) {
    this._voiceEnabled = val;
  }

  /** The shared AudioContext, created on demand even while SFX are off (the commentary booth uses it). */
  public static ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    this.initContext();
    return this.ctx;
  }

  /** Reference-counted world SFX duck. Returns an idempotent release function. */
  public static acquireDuck(level = 0.62, attackSec = 0.12, releaseSec = 0.45): () => void {
    return this.duckController.acquire(level, attackSec, releaseSec);
  }

  /** Force-release all active duck tokens and restore world volume cleanly. */
  public static resetDucks(rampSec = 0.08): void {
    this.duckController.reset(rampSec);
  }

  public static activeDuckCount(): number {
    return this.duckController.count;
  }

  /** Ramp world audio (SFX) to `target` (1 = normal) over `rampSec`. */
  public static duckWorld(target: number, rampSec: number): void {
    if (!this.ctx || !this.duckGain) return;
    const clamped = Math.max(0, Math.min(1, target));
    const g = this.duckGain.gain;
    const t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(clamped, t + Math.max(0.01, rampSec));
  }

  private static getContext(): { ctx: AudioContext; out: AudioNode } | null {
    if (this.muted || !this._sfxEnabled) return null;
    if (typeof window === 'undefined') return null;
    this.initContext();
    if (!this.ctx) return null;

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (!this.masterGain) return null;
    return { ctx: this.ctx, out: this.masterGain };
  }

  private static initContext(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.setValueAtTime(-16, this.ctx.currentTime);
      comp.knee.setValueAtTime(14, this.ctx.currentTime);
      comp.ratio.setValueAtTime(4, this.ctx.currentTime);
      comp.attack.setValueAtTime(0.004, this.ctx.currentTime);
      comp.release.setValueAtTime(0.18, this.ctx.currentTime);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.88, this.ctx.currentTime);

      this.duckGain = this.ctx.createGain();
      this.duckGain.gain.setValueAtTime(this.duckController.target, this.ctx.currentTime);

      this.masterGain.connect(this.duckGain);
      this.duckGain.connect(comp);
      comp.connect(this.ctx.destination);
    }
  }

  private static getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  private static playTone(
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    volume: number,
    delay = 0
  ): void {
    const audio = this.getContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime + delay;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), t);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
    }

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    osc.connect(gain);
    gain.connect(out);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  private static playFilteredNoise(
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    q: number,
    duration: number,
    volume: number,
    delay = 0
  ): void {
    const audio = this.getContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const t = ctx.currentTime + delay;

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, t);
    filter.frequency.setValueAtTime(Math.max(40, freqStart), t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(t);
    src.stop(t + duration + 0.02);
  }

  public static playAttack(heroClass: HeroId): void {
    if (heroClass === 'garrik') {
      this.playFilteredNoise('bandpass', 620, 180, 1.4, 0.14, 0.14);
      this.playTone('sawtooth', 165, 58, 0.15, 0.12);
    } else if (heroClass === 'lyra') {
      this.playFilteredNoise('highpass', 1800, 900, 1.2, 0.08, 0.09);
      this.playTone('triangle', 580, 210, 0.11, 0.11);
    } else if (heroClass === 'vaelen') {
      this.playFilteredNoise('bandpass', 950, 380, 1.5, 0.16, 0.1);
      this.playTone('sine', 360, 130, 0.18, 0.11);
    } else if (heroClass === 'bedpania') {
      // Sister Bedpania: brisk apothecary vial flick
      this.playTone('sine', 760, 480, 0.1, 0.09);
      this.playFilteredNoise('bandpass', 1700, 920, 2.0, 0.07, 0.07);
    } else if (heroClass === 'sneaksworth') {
      // Sir Sneaksworth: rapid twin brass-dagger slash
      this.playFilteredNoise('highpass', 2400, 1100, 1.4, 0.09, 0.11);
      this.playTone('triangle', 920, 420, 0.07, 0.09);
      this.playTone('triangle', 1080, 520, 0.07, 0.08, 0.045);
    } else if (heroClass === 'barnaby') {
      // Barnaby: spectral red-ink bolt snap
      this.playTone('sawtooth', 460, 220, 0.11, 0.09);
      this.playFilteredNoise('bandpass', 1500, 720, 2.0, 0.09, 0.08);
      this.playTone('sine', 740, 390, 0.09, 0.07, 0.02);
    } else if (heroClass === 'reginald') {
      // Porter Reginald: heavy brass-bound steamer trunk wallop
      this.playFilteredNoise('lowpass', 720, 160, 1.1, 0.17, 0.16);
      this.playTone('triangle', 140, 52, 0.18, 0.16);
      this.playTone('sine', 440, 260, 0.08, 0.07);
    } else {
      // Brrr-gitta Ice Shard: crisp crystalline lance flick + high harmonic chime
      this.playFilteredNoise('highpass', 3200, 1500, 1.8, 0.075, 0.06);
      this.playTone('triangle', 980, 420, 0.12, 0.09);
      this.playTone('sine', 1480, 820, 0.1, 0.07, 0.02);
    }
  }

  public static playAbility(heroClass: HeroId, slot: 'q' | 'w' | 'e' | 'r'): void {
    if (heroClass === 'bedpania') {
      if (slot === 'q') {
        // Poultice Splash: soft herbal lob + bubbly medicinal splash
        this.playFilteredNoise('bandpass', 1200, 460, 1.6, 0.22, 0.13);
        this.playTone('sine', 420, 740, 0.18, 0.11, 0.04);
      } else if (slot === 'w') {
        // Starchy Bandage Wrap: crisp cloth snap + warm protective chime
        this.playFilteredNoise('highpass', 2200, 1100, 1.8, 0.12, 0.12);
        this.playTone('triangle', 587.33, 880, 0.22, 0.12, 0.02);
        this.playTone('sine', 880, 1174.66, 0.24, 0.09, 0.08);
      } else if (slot === 'e') {
        // Bedside Manner: brisk metallic bedpan clang + whoosh
        this.playFilteredNoise('bandpass', 900, 260, 1.4, 0.2, 0.16);
        this.playTone('triangle', 520, 240, 0.22, 0.17);
        this.playTone('sine', 1040, 780, 0.16, 0.1, 0.02);
      } else {
        // Emergency Ward: radiant hospital bell chord
        const chord = [523.25, 659.25, 783.99, 1046.5];
        chord.forEach((f, i) => {
          this.playTone('sine', f, f * 1.01, 0.55, 0.12, i * 0.05);
        });
      }
      return;
    }

    if (heroClass === 'garrik') {
      if (slot === 'q') {
        // Shield-less Charge: war horn burst + rushing wind + heavy stomp
        this.playTone('sawtooth', 146.83, 220, 0.24, 0.16);
        this.playFilteredNoise('lowpass', 900, 220, 1.1, 0.28, 0.18);
        this.playTone('triangle', 95, 42, 0.2, 0.18, 0.14);
      } else if (slot === 'w' || slot === 'e') {
        // Unburdened Cleave: massive sweeping arc
        this.playHeavySwing();
      } else {
        // Earthquake Slam: seismic thunder
        this.playEarthquakeSlam();
      }
      return;
    }

    if (heroClass === 'vaelen') {
      if (slot === 'q') {
        // Cinder Nova
        this.playFilteredNoise('bandpass', 1200, 160, 0.9, 0.34, 0.2);
        this.playTone('sawtooth', 260, 58, 0.32, 0.16);
      } else if (slot === 'w' || slot === 'e') {
        // Flame Wall
        this.playFilteredNoise('bandpass', 720, 1400, 1.8, 0.45, 0.15);
        this.playTone('sawtooth', 180, 240, 0.35, 0.11);
      } else {
        // Meteor Call
        this.playTone('sine', 880, 110, 0.72, 0.16);
        this.playFilteredNoise('lowpass', 2400, 140, 0.8, 0.65, 0.22, 0.3);
        this.playTone('sawtooth', 110, 34, 0.5, 0.22, 0.34);
      }
      return;
    }

    if (heroClass === 'lyra') {
      if (slot === 'q') {
        // Briar Snare Trap
        this.playTone('triangle', 380, 720, 0.12, 0.12);
        this.playFilteredNoise('bandpass', 1600, 620, 2.2, 0.18, 0.14, 0.06);
      } else if (slot === 'w' || slot === 'e') {
        // Vault Dash
        this.playFilteredNoise('highpass', 1100, 2600, 1.0, 0.18, 0.15);
        this.playTone('sine', 420, 760, 0.15, 0.11);
      } else {
        // Hunter's Mark Ult
        this.playTone('sawtooth', 940, 280, 0.25, 0.17);
        this.playTone('triangle', 1420, 660, 0.28, 0.14, 0.03);
        this.playFilteredNoise('highpass', 2000, 800, 1.5, 0.22, 0.14);
      }
      return;
    }

    if (heroClass === 'sneaksworth') {
      if (slot === 'q') {
        // Shadow Lunge: swift velvet-and-brass dash
        this.playFilteredNoise('highpass', 1400, 3200, 1.2, 0.2, 0.15);
        this.playTone('triangle', 520, 980, 0.14, 0.12);
        this.playTone('sine', 1200, 620, 0.12, 0.09, 0.05);
      } else if (slot === 'w' || slot === 'e') {
        // Smoke & Spurs: theatrical smoke cloud + subtle brass spur clink
        this.playFilteredNoise('bandpass', 950, 280, 1.1, 0.28, 0.16);
        this.playTone('sine', 1480, 1760, 0.12, 0.07, 0.04);
      } else {
        // Cutthroat Curtain Call: dagger whirlwind
        this.playFilteredNoise('highpass', 1800, 700, 1.3, 0.42, 0.16);
        this.playTone('sawtooth', 320, 140, 0.34, 0.14);
        this.playTone('triangle', 880, 1320, 0.28, 0.12, 0.08);
        this.playTone('triangle', 1174.66, 587.33, 0.26, 0.12, 0.18);
      }
      return;
    }

    if (heroClass === 'barnaby') {
      if (slot === 'q') {
        // Unpaid Internship: necrotic summoning burst
        this.playTone('sawtooth', 190, 290, 0.22, 0.12);
        this.playFilteredNoise('bandpass', 1100, 480, 2.2, 0.2, 0.12);
        this.playTone('triangle', 523.25, 392, 0.18, 0.1, 0.06);
      } else if (slot === 'w' || slot === 'e') {
        // Form 12-B Stamp: heavy bureaucratic seal slam
        this.playTone('triangle', 260, 75, 0.2, 0.18);
        this.playFilteredNoise('lowpass', 900, 180, 1.2, 0.2, 0.16);
        this.playTone('square', 440, 330, 0.1, 0.06, 0.04);
      } else {
        // Hostile Takeover: ominous spectral board-meeting chord
        this.playTone('sawtooth', 110, 146.83, 0.55, 0.15);
        this.playTone('triangle', 220, 196, 0.55, 0.12, 0.05);
        this.playFilteredNoise('bandpass', 700, 260, 1.5, 0.5, 0.15);
      }
      return;
    }

    if (heroClass === 'reginald') {
      if (slot === 'q') {
        // Baggage Claim: shoulder-heave trunk charge
        this.playFilteredNoise('lowpass', 850, 220, 1.0, 0.28, 0.18);
        this.playTone('sawtooth', 150, 80, 0.24, 0.15);
        this.playTone('triangle', 320, 440, 0.16, 0.1, 0.05);
      } else if (slot === 'w' || slot === 'e') {
        // Excess Baggage Toss: valise lob + heavy thud
        this.playTone('triangle', 280, 520, 0.15, 0.11);
        this.playFilteredNoise('bandpass', 640, 200, 1.5, 0.26, 0.16, 0.12);
        this.playTone('sine', 130, 48, 0.2, 0.15, 0.12);
      } else {
        // First-Class Vault Drop: massive brass trunk shockwave
        this.playEarthquakeSlam();
        this.playTone('triangle', 587.33, 440, 0.3, 0.11, 0.06);
        this.playTone('sine', 1174.66, 880, 0.25, 0.08, 0.1);
      }
      return;
    }

    // Brrr-gitta
    if (slot === 'q') {
      // Frost Ring
      this.playFrostFreezeCrack();
    } else if (slot === 'w' || slot === 'e') {
      // Glacial Pillar
      this.playGlacialPillarRise();
    } else {
      // Blizzard Tempest
      this.playBlizzardWind();
    }
  }

  public static playHitConfirm(isCrit = false): void {
    if (isCrit) {
      this.playTone('triangle', 220, 85, 0.12, 0.16);
      this.playTone('sine', 880, 1320, 0.16, 0.13);
      this.playFilteredNoise('highpass', 2200, 1100, 1.8, 0.1, 0.11);
    } else {
      this.playTone('triangle', 175, 72, 0.08, 0.11);
      this.playFilteredNoise('bandpass', 1200, 480, 1.6, 0.06, 0.08);
    }
  }

  public static playPlayerHurt(heavy = false): void {
    this.playTone('sawtooth', heavy ? 140 : 165, 48, heavy ? 0.24 : 0.14, heavy ? 0.2 : 0.14);
    this.playFilteredNoise('lowpass', 700, 180, 1.0, heavy ? 0.22 : 0.12, heavy ? 0.16 : 0.1);
  }

  public static playEnemyDeath(isBoss = false): void {
    if (isBoss) {
      this.playTone('sawtooth', 180, 40, 0.7, 0.24);
      this.playFilteredNoise('lowpass', 1400, 120, 0.9, 0.65, 0.22);
      this.playTone('triangle', 523.25, 783.99, 0.45, 0.16, 0.2);
    } else {
      this.playTone('triangle', 280, 85, 0.14, 0.11);
      this.playFilteredNoise('bandpass', 900, 260, 1.4, 0.12, 0.09);
    }
  }

  public static playEnemyRangedCast(): void {
    this.playTone('sine', 640, 320, 0.09, 0.07);
  }

  public static playSpawnerDestroy(): void {
    this.playFilteredNoise('lowpass', 1600, 180, 0.9, 0.42, 0.2);
    this.playTone('sawtooth', 160, 52, 0.38, 0.18);
    this.playTone('triangle', 523.25, 659.25, 0.28, 0.14, 0.12);
  }

  public static playHeal(): void {
    this.playTone('sine', 523.25, 659.25, 0.18, 0.11);
    this.playTone('sine', 659.25, 987.77, 0.22, 0.11, 0.08);
  }

  /** Comedic two-stage bubbly pitch-jump pop for Sister Bedpania's Tonic Hiccups! */
  public static playTonicHiccup(): void {
    this.playTone('sine', 240, 680, 0.09, 0.16);
    this.playTone('triangle', 680, 960, 0.07, 0.14, 0.075);
    this.playTone('sine', 420, 840, 0.09, 0.11, 0.16);
    this.playFilteredNoise('bandpass', 1600, 3200, 3.0, 0.08, 0.09, 0.06);
  }

  /** Sizzling ember singe for Vaelen's Self-Burn defect. */
  public static playSelfBurn(): void {
    this.playFilteredNoise('bandpass', 1900, 720, 2.4, 0.18, 0.11);
    this.playTone('sawtooth', 190, 95, 0.14, 0.08);
  }

  /** Bright metallic brass-bell jingle for Sir Sneaksworth's 40-lb Brass Boots defect. */
  public static playBootJingle(): void {
    this.playTone('sine', 2093.0, 2349.32, 0.12, 0.09);
    this.playTone('triangle', 2637.02, 2489.02, 0.14, 0.08, 0.05);
    this.playTone('sine', 3135.96, 2959.96, 0.14, 0.07, 0.1);
    this.playFilteredNoise('highpass', 3600, 5200, 2.5, 0.1, 0.07);
  }

  /** Union picket whistle + bone clatter for Barnaby's Guild Labor Audit Strike defect. */
  public static playLaborStrike(): void {
    this.playTone('triangle', 1174.66, 1396.91, 0.16, 0.1);
    this.playTone('sawtooth', 260, 180, 0.2, 0.09, 0.06);
    this.playFilteredNoise('bandpass', 1400, 600, 2.0, 0.16, 0.1);
  }

  /** Strained leather-and-brass trunk creak for Porter Reginald's Luggage Hoard defect. */
  public static playLuggageCreak(): void {
    this.playTone('sawtooth', 165, 225, 0.18, 0.08);
    this.playTone('triangle', 120, 92, 0.2, 0.09, 0.08);
    this.playFilteredNoise('bandpass', 540, 320, 3.0, 0.2, 0.09);
  }

  /** Crisp snapping ice-crystal freeze crack for Princess Brrr-gitta's Frost Ring (Q) and freeze locks. */
  public static playFrostFreezeCrack(): void {
    this.playFilteredNoise('highpass', 3600, 1400, 2.4, 0.11, 0.13);
    this.playTone('sine', 1046.5, 523.25, 0.26, 0.14);
    this.playTone('triangle', 1567.98, 783.99, 0.28, 0.11, 0.035);
    this.playFilteredNoise('highpass', 2400, 900, 2.0, 0.22, 0.09, 0.04);
  }

  /** Deep glacial rumble + ascending crystalline spire resonance for Glacial Pillar (W). */
  public static playGlacialPillarRise(): void {
    this.playTone('sawtooth', 115, 210, 0.22, 0.1);
    this.playFilteredNoise('bandpass', 480, 1650, 1.5, 0.28, 0.12);
    this.playTone('triangle', 320, 880, 0.24, 0.14, 0.02);
    this.playTone('sine', 1318.5, 1760, 0.22, 0.11, 0.08);
  }

  /** Howling polar wind sweep + wintry crystalline fifths for Blizzard (R). */
  public static playBlizzardWind(): void {
    this.playFilteredNoise('bandpass', 2100, 520, 1.3, 0.72, 0.17);
    this.playFilteredNoise('bandpass', 780, 1620, 2.0, 0.56, 0.11, 0.12);
    this.playTone('sine', 659.25, 587.33, 0.45, 0.12);
    this.playTone('triangle', 987.77, 880, 0.5, 0.1, 0.1);
  }

  /** Brittle ice-and-glass shatter burst for Shatter / Avalanche frost detonations. */
  public static playFrostShatter(): void {
    this.playFilteredNoise('highpass', 4400, 1800, 2.2, 0.16, 0.16);
    this.playTone('triangle', 2093.0, 1174.66, 0.11, 0.12);
    this.playTone('sine', 2637.02, 1567.98, 0.13, 0.1, 0.03);
    this.playTone('triangle', 1760.0, 880.0, 0.15, 0.09, 0.065);
    this.playTone('sawtooth', 180, 62, 0.14, 0.11);
  }

  /** Delicate icy tooth-chatter & frost-spark shiver for Brrr-gitta's Self-Chill defect. */
  public static playSelfChillShiver(): void {
    this.playTone('sine', 1975.53, 2093.0, 0.045, 0.06);
    this.playTone('sine', 2093.0, 1975.53, 0.045, 0.06, 0.055);
    this.playTone('sine', 1975.53, 2217.46, 0.05, 0.055, 0.11);
    this.playFilteredNoise('highpass', 3800, 2600, 2.8, 0.14, 0.05, 0.02);
  }

  public static playLoot(kind?: string): void {
    if (kind === 'gold_pile') {
      this.playTone('sine', 1174.66, 1567.98, 0.12, 0.1);
      this.playTone('sine', 1567.98, 2093.0, 0.14, 0.08, 0.05);
    } else {
      this.playTone('triangle', 659.25, 987.77, 0.15, 0.1);
    }
  }

  public static playLevelUp(): void {
    const notes = [392.0, 493.88, 587.33, 783.99];
    notes.forEach((f, i) => {
      this.playTone('triangle', f, f * 1.02, 0.26, 0.14, i * 0.07);
    });
  }

  /** Crisp arcane-brass chime when unlocking a Skill Tree node or keystone. */
  public static playSkillLearn(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone('sine', f, f * 1.015, 0.22, 0.11, i * 0.045);
    });
    this.playTone('triangle', 1046.5, 1318.5, 0.28, 0.07, 0.14);
  }

  public static playCooldownReady(): void {
    this.playTone('sine', 880, 1174.66, 0.11, 0.06);
  }

  public static playLowHealthPulse(): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastLowHealthAt < 2800) return;
    this.lastLowHealthAt = now;
    this.playTone('sine', 110, 82, 0.16, 0.15);
    this.playTone('sine', 110, 82, 0.18, 0.13, 0.2);
  }

  public static playChestSpawn(): void {
    const notes = [293.66, 369.99, 440.0, 587.33];
    notes.forEach((f, i) => {
      this.playTone('triangle', f, f, 0.28, 0.13, i * 0.08);
    });
  }

  public static playChestWardLocked(): void {
    this.playTone('sawtooth', 190, 135, 0.18, 0.14);
    this.playTone('sawtooth', 165, 110, 0.22, 0.14, 0.1);
  }

  public static playChestWardBroken(): void {
    this.playFilteredNoise('highpass', 1400, 3200, 1.6, 0.26, 0.16);
    this.playTone('triangle', 440, 880, 0.24, 0.15);
    this.playTone('sine', 880, 1318.5, 0.3, 0.14, 0.08);
  }

  public static playChestChannel(): void {
    this.playTone('sine', 330, 523.25, 0.35, 0.09);
  }

  public static playChestInterrupt(): void {
    this.playTone('sawtooth', 260, 95, 0.22, 0.15);
  }

  public static playChestOpen(): void {
    const notes = [330, 440, 554.37, 659.25];
    notes.forEach((freq, idx) => {
      this.playTone('triangle', freq, freq, 0.22, 0.12, idx * 0.06);
    });
  }

  public static playCardCast(): void {
    const notes = [293.66, 440, 587.33];
    notes.forEach((freq, idx) => {
      this.playTone('sine', freq, freq, 0.24, 0.12, idx * 0.05);
    });
  }

  public static playHornAnnouncement(): void {
    this.playTone('sawtooth', 110, 146.83, 0.72, 0.14);
    this.playTone('triangle', 220, 293.66, 0.72, 0.09, 0.05);
  }

  public static playEarthquakeSlam(): void {
    this.playTone('sawtooth', 125, 32, 0.58, 0.24);
    this.playFilteredNoise('lowpass', 1100, 95, 0.8, 0.55, 0.24);
  }

  public static playHeavySwing(): void {
    this.playFilteredNoise('bandpass', 560, 150, 1.3, 0.24, 0.18);
    this.playTone('triangle', 240, 72, 0.23, 0.17);
  }

  public static playCountdownTick(isGo = false): void {
    if (isGo) {
      this.playTone('sawtooth', 523.25, 783.99, 0.42, 0.16);
      this.playTone('triangle', 1046.5, 1046.5, 0.42, 0.11, 0.05);
    } else {
      this.playTone('triangle', 392.0, 392.0, 0.18, 0.12);
    }
  }

  public static playTileHover(): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastHoverAt < 90) return;
    this.lastHoverAt = now;
    this.playTone('sine', 620, 740, 0.05, 0.05);
  }

  public static playTileRotate(): void {
    this.playTone('triangle', 480, 640, 0.08, 0.09);
  }

  public static playTilePlaced(
    role?: PokerCardRole | 'vault' | 'spine' | string,
    deckId?: DeckThemeId
  ): void {
    // Subtle per-deck pitch multiplier so each realm's stonework/brass resonates differently
    const pitchMult =
      deckId === 'ironpeak_delve'
        ? 0.92
        : deckId === 'frostpeak_spire'
          ? 1.08
          : deckId === 'sunken_empire'
            ? 0.97
            : 1.0;

    if (role === 'ace_landmark') {
      // Triumphant brass-timpani fanfare chord for Named Ace Landmarks
      this.playTone('sawtooth', 130.81 * pitchMult, 98.0 * pitchMult, 0.42, 0.16);
      this.playFilteredNoise('lowpass', 720, 120, 1.0, 0.38, 0.18);
      const fanfare = [261.63, 329.63, 392.0, 523.25, 659.25];
      fanfare.forEach((freq, idx) => {
        const f = freq * pitchMult;
        this.playTone(idx < 2 ? 'sawtooth' : 'triangle', f, f * 1.006, 0.45, 0.11, idx * 0.055);
      });
      return;
    }

    if (role === 'vault') {
      // Heavy vault-door timpani thud + ominous brass minor-sixth bullion chord
      this.playTone('sawtooth', 98.0 * pitchMult, 58.0 * pitchMult, 0.44, 0.18);
      this.playFilteredNoise('lowpass', 540, 110, 1.1, 0.34, 0.18);
      const vaultNotes = [220.0, 261.63, 329.63, 415.3];
      vaultNotes.forEach((freq, idx) => {
        const f = freq * pitchMult;
        this.playTone('sawtooth', f, f, 0.36, 0.095, idx * 0.05);
      });
      this.playTone('sine', 1318.5 * pitchMult, 1567.98 * pitchMult, 0.18, 0.07, 0.18);
      return;
    }

    if (role === 'face_geometry') {
      // Bold tactical fifth + timpani strike for Face Geometry tiles
      this.playTone('triangle', 146.83 * pitchMult, 82.41 * pitchMult, 0.28, 0.15);
      this.playFilteredNoise('lowpass', 640, 140, 1.0, 0.28, 0.15);
      const faceNotes = [293.66, 349.23, 440.0, 587.33];
      faceNotes.forEach((freq, idx) => {
        const f = freq * pitchMult;
        this.playTone(idx === 0 ? 'sawtooth' : 'triangle', f, f, 0.28, 0.11, idx * 0.048);
      });
      return;
    }

    if (role === 'suit_workhorse') {
      // Crisp stone-drop + warm Workhorse brass triad
      this.playFilteredNoise('lowpass', 580, 150, 1.0, 0.22, 0.14);
      const workhorseNotes = [261.63, 329.63, 392.0];
      workhorseNotes.forEach((freq, idx) => {
        const f = freq * pitchMult;
        this.playTone('triangle', f, f, 0.22, 0.12, idx * 0.042);
      });
      return;
    }

    // Backward-compatible default chord
    const notes = [261.63, 329.63, 392.0, 523.25];
    notes.forEach((freq, idx) => {
      const f = freq * pitchMult;
      this.playTone('triangle', f, f, 0.24, 0.13, idx * 0.045);
    });
    this.playFilteredNoise('lowpass', 600, 140, 1.0, 0.25, 0.14);
  }

  /** Named Ace mid/late awakening: resonant bell-brass surge + ethereal shimmer. */
  public static playLandmarkAwaken(): void {
    this.playTone('sawtooth', 130.81, 196.0, 0.62, 0.15);
    const notes = [392.0, 493.88, 587.33, 783.99, 987.77];
    notes.forEach((f, i) => {
      this.playTone('triangle', f, f * 1.01, 0.48, 0.11, i * 0.055);
    });
    this.playFilteredNoise('bandpass', 900, 2600, 1.8, 0.45, 0.12, 0.06);
  }

  /** Ancestor War-Drum shrine strike: double timpani boom + brass battle horn. */
  public static playWarDrum(): void {
    this.playTone('triangle', 110, 48, 0.24, 0.22);
    this.playTone('triangle', 130, 54, 0.3, 0.2, 0.13);
    this.playFilteredNoise('lowpass', 480, 110, 1.1, 0.28, 0.18, 0.02);
    this.playTone('sawtooth', 220, 293.66, 0.34, 0.11, 0.14);
  }

  /** Runic Echo Obelisk attunement: crystalline harmonic chord + sweeping shimmer. */
  public static playArcaneObelisk(): void {
    const chord = [587.33, 880.0, 1174.66, 1760.0];
    chord.forEach((f, i) => {
      this.playTone('sine', f, f * 1.015, 0.38, 0.1, i * 0.04);
    });
    this.playFilteredNoise('bandpass', 1800, 3600, 2.8, 0.28, 0.09, 0.03);
  }

  /** Volcanic Cinder Vent eruption: geothermal rumble + upward ember roar. */
  public static playCinderVentErupt(): void {
    this.playTone('sawtooth', 140, 46, 0.42, 0.2);
    this.playFilteredNoise('bandpass', 420, 1950, 1.2, 0.42, 0.2);
    this.playTone('triangle', 680, 220, 0.18, 0.1, 0.08);
  }

  /** Thornmire Briar Snare trigger: woody snap + thorny rustle + low sting. */
  public static playBriarSnare(): void {
    this.playFilteredNoise('highpass', 1900, 740, 2.2, 0.2, 0.14);
    this.playTone('sawtooth', 310, 145, 0.22, 0.13);
    this.playTone('triangle', 520, 240, 0.14, 0.11, 0.03);
  }

  public static playFogCorrupt(): void {
    this.playTone('sawtooth', 98, 65, 0.65, 0.16);
    this.playFilteredNoise('bandpass', 420, 180, 2.0, 0.7, 0.15);
  }

  public static playFogCleared(): void {
    const notes = [392.0, 493.88, 587.33, 783.99, 987.77];
    notes.forEach((f, i) => {
      this.playTone('sine', f, f, 0.3, 0.13, i * 0.06);
    });
  }

  public static playFogBurn(): void {
    this.playFilteredNoise('bandpass', 680, 240, 2.2, 0.22, 0.12);
    this.playTone('sawtooth', 140, 90, 0.2, 0.1);
  }

  public static playBossSpawn(): void {
    this.playTone('sawtooth', 82.41, 110, 0.9, 0.22);
    this.playTone('sawtooth', 123.47, 164.81, 0.9, 0.16, 0.12);
    this.playFilteredNoise('lowpass', 900, 120, 0.9, 0.8, 0.18);
  }

  public static playZeppelinHorn(): void {
    this.playTone('sawtooth', 130.81, 130.81, 0.95, 0.19);
    this.playTone('sawtooth', 196.0, 196.0, 0.95, 0.15, 0.05);
    this.playTone('triangle', 261.63, 261.63, 0.9, 0.12, 0.12);
  }

  public static playDrawbridgeHorn(): void {
    // Low bronze war-horn + mechanical chain rattle
    this.playTone('sawtooth', 98.0, 130.81, 0.85, 0.2);
    this.playTone('triangle', 146.83, 196.0, 0.78, 0.14, 0.08);
    this.playFilteredNoise('bandpass', 520, 220, 1.4, 0.55, 0.16, 0.2);
  }

  public static playExtractionHorn(): void {
    this.playTone('sawtooth', 146.83, 220.0, 0.9, 0.2);
    this.playTone('triangle', 293.66, 293.66, 0.85, 0.14, 0.1);
  }

  // --- Shop ---

  /** Cheerful coin clink: a tiny metallic click, then two quick high notes. */
  public static playShopBuy(): void {
    this.playFilteredNoise('highpass', 4200, 6800, 2.2, 0.05, 0.12);
    this.playTone('triangle', 1318.5, 1318.5, 0.11, 0.12, 0.015);
    this.playTone('sine', 1975.53, 2093.0, 0.2, 0.1, 0.085);
    this.playTone('sine', 2637.02, 2637.02, 0.12, 0.035, 0.09);
  }

  /** Low buzzy "nope" blip for a refused purchase. */
  public static playShopDenied(): void {
    this.playTone('square', 155.56, 130.81, 0.1, 0.07);
    this.playTone('sawtooth', 123.47, 98.0, 0.16, 0.08, 0.09);
  }

  /** Tense two-note horn twang: a banner turret has locked onto you. */
  public static playTurretLock(): void {
    this.playTone('sawtooth', 220.0, 233.08, 0.16, 0.11);
    this.playTone('sawtooth', 311.13, 293.66, 0.26, 0.12, 0.15);
    this.playFilteredNoise('bandpass', 1800, 900, 3.5, 0.08, 0.06, 0.15);
  }

  // --- Wave B Diegetic Contraption Foley (routed through world SFX bus -> auto-ducked to 0.62 during speech) ---

  private static clampSfxScale(volumeScale: number): number {
    if (!Number.isFinite(volumeScale) || volumeScale <= 0.02) return 0;
    return Math.min(1, volumeScale);
  }

  /**
   * Guards ambient/world contraption SFX when AudioContext is absent or still suspended
   * (avoids queueing stale snapshot foley prior to user gesture or in headless Node tests).
   */
  private static isContraptionAudioReady(): boolean {
    if (this.muted || !this._sfxEnabled) return false;
    if (typeof window === 'undefined') return false;
    this.initContext();
    if (!this.ctx || !this.masterGain) return false;
    if (this.ctx.state === 'suspended') {
      try {
        const res = this.ctx.resume?.();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {
        // Ignore resume rejection in restricted environments
      }
      return false;
    }
    return this.ctx.state === 'running';
  }

  /** Heavy metallic-and-timber boom slam (`choke_switch` activate). */
  public static playTollBoomClang(volumeScale = 1): void {
    const v = this.clampSfxScale(volumeScale);
    if (v <= 0 || !this.isContraptionAudioReady()) return;
    // Heavy oak beam slam + forged iron latch impact
    this.playTone('triangle', 124, 46, 0.26, 0.22 * v);
    this.playFilteredNoise('lowpass', 950, 140, 1.1, 0.24, 0.2 * v);
    this.playTone('sawtooth', 520, 210, 0.14, 0.11 * v, 0.015);
    // Resonant iron-collar metallic ring
    this.playTone('sine', 960, 680, 0.24, 0.085 * v, 0.025);
    this.playTone('triangle', 1420, 1180, 0.18, 0.055 * v, 0.03);
  }

  /** Bright antique brass stile / tea-bell chime (`scout_bell`, `bargain_kiosk`). */
  public static playContraptionBellDing(volumeScale = 1): void {
    const v = this.clampSfxScale(volumeScale);
    if (v <= 0 || !this.isContraptionAudioReady()) return;
    // Crisp brass clapper strike + shimmering bell partials
    this.playFilteredNoise('highpass', 3800, 6400, 2.4, 0.045, 0.09 * v);
    this.playTone('sine', 1318.5, 1312.0, 0.36, 0.13 * v);
    this.playTone('triangle', 2637.02, 2610.0, 0.28, 0.08 * v, 0.01);
    this.playTone('sine', 3951.07, 3910.0, 0.18, 0.045 * v, 0.015);
  }

  /** Victorian brass kettle warning whistle (`rhythmic_hazard` telegraph warning). */
  public static playBoilerKettleWhistle(volumeScale = 1): void {
    const v = this.clampSfxScale(volumeScale);
    if (v <= 0 || !this.isContraptionAudioReady()) return;
    // Rising shrill brass kettle dual-tone + airy steam breath
    this.playTone('sine', 1420, 1920, 0.34, 0.1 * v);
    this.playTone('triangle', 2130, 2860, 0.32, 0.055 * v, 0.02);
    this.playFilteredNoise('bandpass', 2400, 3400, 4.2, 0.34, 0.075 * v);
  }

  /** Pressurized steam eruption (`rhythmic_hazard` active / `steam_vent`). */
  public static playSteamVentHiss(volumeScale = 1): void {
    const v = this.clampSfxScale(volumeScale);
    if (v <= 0 || !this.isContraptionAudioReady()) return;
    // Pressure valve pop + sustained scalding steam roar
    this.playTone('triangle', 230, 74, 0.14, 0.15 * v);
    this.playFilteredNoise('bandpass', 2900, 880, 1.35, 0.44, 0.19 * v, 0.02);
    this.playFilteredNoise('highpass', 3600, 1600, 1.6, 0.36, 0.11 * v, 0.04);
  }

  /** Spring/gondola/chute whoosh + bright brass arrival bell (`terrain_gizmo` activate). */
  public static playChuteLaunchWhoosh(volumeScale = 1): void {
    const v = this.clampSfxScale(volumeScale);
    if (v <= 0 || !this.isContraptionAudioReady()) return;
    // Spring-coil release + pneumatic chute whoosh
    this.playTone('triangle', 175, 560, 0.19, 0.14 * v);
    this.playFilteredNoise('bandpass', 380, 2500, 1.3, 0.28, 0.17 * v);
    // Brass arrival bell chime at landing beat
    this.playTone('sine', 1567.98, 1558.0, 0.28, 0.11 * v, 0.21);
    this.playTone('triangle', 2349.32, 2320.0, 0.2, 0.065 * v, 0.22);
  }

  /** Heavy timber splinter crunch (`destructible_barricade` destroy). */
  public static playBarricadeSmash(volumeScale = 1): void {
    const v = this.clampSfxScale(volumeScale);
    if (v <= 0 || !this.isContraptionAudioReady()) return;
    // Cracking plank impact + staggered wood splinters
    this.playTone('sawtooth', 165, 52, 0.28, 0.19 * v);
    this.playFilteredNoise('bandpass', 1150, 240, 1.2, 0.32, 0.22 * v);
    this.playFilteredNoise('highpass', 2600, 950, 2.0, 0.14, 0.14 * v, 0.05);
    this.playFilteredNoise('highpass', 2100, 780, 1.8, 0.16, 0.11 * v, 0.12);
  }

  /** Brass ratcheting spin (`directional_vane` flip). */
  public static playWeathervaneCreak(volumeScale = 1): void {
    const v = this.clampSfxScale(volumeScale);
    if (v <= 0 || !this.isContraptionAudioReady()) return;
    // Metallic ratchet clicks + brass pivot creak
    const clicks = [780, 920, 1080];
    clicks.forEach((freq, idx) => {
      this.playTone('triangle', freq, freq * 0.88, 0.045, 0.095 * v, idx * 0.055);
    });
    this.playTone('sawtooth', 265, 405, 0.22, 0.075 * v, 0.03);
    this.playFilteredNoise('bandpass', 1400, 720, 3.6, 0.24, 0.08 * v, 0.04);
  }

  /** Celebratory micro-chime when a player traps or flushes an enemy hero with a contraption. */
  public static playContraptionHighlightSting(volumeScale = 1): void {
    const v = this.clampSfxScale(volumeScale);
    if (v <= 0 || !this.isContraptionAudioReady()) return;
    const notes = [587.33, 880.0, 1174.66];
    notes.forEach((freq, idx) => {
      this.playTone('triangle', freq, freq * 1.01, 0.2, 0.105 * v, idx * 0.045);
    });
    this.playTone('sine', 1760.0, 1760.0, 0.26, 0.075 * v, 0.12);
  }
}
