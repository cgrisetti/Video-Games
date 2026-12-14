import { HERO_ROSTER, HeroId } from '../../../shared/protocol';
import { SoundEffects } from './SoundEffects';
import { SpeechArbiter, type SpeechPriority, type SpeechSource } from './SpeechArbiter';

export type VoiceCategory =
  | 'ability_q'
  | 'ability_w'
  | 'ability_e'
  | 'ability_r'
  | 'low_hp'
  | 'heavy_hit'
  | 'kill_streak'
  | 'chest_spawn'
  | 'chest_locked'
  | 'chest_unlocked'
  | 'tile_placed'
  | 'fog_enter'
  | 'fog_cleared'
  | 'frontier_fog'
  | 'level_up'
  | 'boss_spawn'
  | 'extraction_start';

export type VoiceTrigger = VoiceCategory;

export type VoicePriority = 'low' | 'med' | 'high';

export interface HeroVoiceProfile {
  pitch: number;
  rate: number;
  lines: Partial<Record<VoiceCategory, string[]>>;
}

export const HERO_VOICE_PROFILES: Record<HeroId, HeroVoiceProfile> = {
  garrik: {
    pitch: 0.72,
    rate: 1.02,
    lines: {
      ability_q: ['Comin’ through!', 'Outta the way!', 'No shield needed!'],
      ability_w: ['Feel the steel!', 'Clear the deck!', 'Sweep ’em flat!'],
      ability_e: ['Feel the steel!', 'Clear the deck!', 'Sweep ’em flat!'],
      ability_r: ['EARTHQUAKE! Break the stone!', 'Feel the mountain drop!'],
      low_hp: ['Gah! Need a breather—watch the health bar!', 'Bleeding hard!'],
      heavy_hit: ['Oof! That one left a dent!'],
      chest_spawn: ['A Waystone Chest! Guarded—let’s crack those skulls!'],
      chest_locked: ['Chest is warded! Slay the guardians first!'],
      chest_unlocked: ['Ward’s shattered! Crack the chest open!'],
      tile_placed: ['Fresh ground ahead! Let’s carve through!'],
      fog_enter: ['Abyssal fog burns! Smash that violet spawner to clear it!'],
      fog_cleared: ['Fog’s banished! Good riddance!'],
      frontier_fog: ['Dense frontier mist—unlock a Waystone to push further!'],
      level_up: ['Stronger by the swing!'],
      boss_spawn: ['The World Boss is here! Save Earthquake Slam to break the smash!'],
      extraction_start: ['Zeppelin’s overhead! Fight back to zero-zero!'],
    },
  },
  vaelen: {
    pitch: 0.92,
    rate: 1.05,
    lines: {
      ability_q: ['Ignite!', 'Ashes to ashes!'],
      ability_w: ['None cross the pyre!', 'Burn in the barrier!'],
      ability_e: ['Cooling Salve! Much better!', 'Putting myself out!'],
      ability_r: ['Witness the falling star!', 'Cinder and ruin!'],
      low_hp: ['My flames falter—retreat and recover!'],
      heavy_hit: ['That struck too deep!'],
      chest_spawn: ['A Waystone manifests! Burn away its ward!'],
      chest_locked: ['Arcane seal holds! Eliminate the chest’s defenders!'],
      chest_unlocked: ['The seal breaks! Claim the Waystone!'],
      tile_placed: ['New frontier kindled!'],
      fog_enter: ['Abyssal fog! Destroy the glowing anchor spawner to purge it!'],
      fog_cleared: ['The violet pall yields to fire!'],
      frontier_fog: ['Uncharted mist blocks the edge. Open a Waystone to expand!'],
      level_up: ['The furnace grows hotter!'],
      boss_spawn: ['The Warlord arrives! Keep your distance from his slam!'],
      extraction_start: ['The skyship calls! Return to zero-zero!'],
    },
  },
  lyra: {
    pitch: 1.18,
    rate: 1.1,
    lines: {
      ability_q: ['Rooted right there!', 'Watch your step!'],
      ability_w: ['Too slow!', 'Catch the wind!'],
      ability_e: ['Too slow!', 'Catch the wind!'],
      ability_r: ['Heartseeker locked!', 'Right between the eyes!'],
      low_hp: ['Taking heavy fire—kite back!'],
      heavy_hit: ['Watch the flank!'],
      chest_spawn: ['Waystone spotted! Clear its guards to open it!'],
      chest_locked: ['Still locked—finish off the remaining guardians!'],
      chest_unlocked: ['Clear shot on the chest! Channel it now!'],
      tile_placed: ['Path charted! Keep moving!'],
      fog_enter: ['Abyssal fog is choking this tile! Take out the anchor spawner!'],
      fog_cleared: ['Air’s clear again! Nice shot!'],
      frontier_fog: ['Frontier edge ahead—we need a Waystone to map beyond!'],
      level_up: ['Eyes sharper, stride faster!'],
      boss_spawn: ['Big ugly incoming! Kite him cleanly!'],
      extraction_start: ['Zeppelin’s docked over zero-zero! Run!'],
    },
  },
  mirella: {
    pitch: 1.06,
    rate: 0.98,
    lines: {
      ability_q: [
        'Kindly remain stationary. My fingers are already numb.',
        'A brief pause for decorum—and frostbite.',
        'Do hold still. It is far too cold for chasing.',
      ],
      ability_w: [
        'This corridor is now closed by royal decree.',
        'I have erected a boundary. Kindly respect it.',
        'A modest glacier—mostly to block the draft.',
      ],
      ability_r: [
        'I did ask someone to close a window.',
        'A localized blizzard. Do forgive the chattering.',
        'Sub-zero weather—and I left my mittens at court.',
      ],
      low_hp: [
        'I cannot feel my toes, and now my pulse is joining them.',
        'Retreat is not cowardice; it is basic thermal management.',
      ],
      heavy_hit: [
        'Mind the tiara—it is frozen to my scalp.',
        'How terribly rude. And on a brisk day, too.',
        'You have ruffled my wolf-fur collar.',
      ],
      kill_streak: [
        'Efficient, tidy, and my hands are still purple.',
        'One does not linger in this draft.',
      ],
      chest_spawn: ['A Waystone Chest. Dismiss its uninvited escort first.'],
      chest_locked: ['Still warded. One cannot open luggage with guards loitering.'],
      chest_unlocked: ['The ward has thawed. Open the Waystone before my fingers lock.'],
      tile_placed: [
        'Fresh stone ahead—and naturally, no fireplace.',
        'Another drafty wing added to the estate.',
      ],
      fog_enter: [
        'Abyssal Fog—damp, violet, and dreadful for circulation. Break that anchor spawner!',
      ],
      fog_cleared: ['The fog has cleared. Still chilly, naturally.'],
      frontier_fog: ['Uncharted mist ahead. Fetch a Waystone before we proceed.'],
      level_up: [
        'Stronger frost, same deplorable circulation.',
        'Royal bearing improved; core temperature unchanged.',
      ],
      boss_spawn: ['The Crucible Boss arrives. Keep a dignified distance.'],
      extraction_start: ['The airship waits at zero-zero—do tell me it has a heater.'],
    },
  },
  bedpania: {
    pitch: 1.08,
    rate: 1.06,
    lines: {
      ability_q: ['Apply poultice immediately!', 'Fresh herbs—stand still!'],
      ability_w: ['Wrap it tight!', 'Fresh bandages—hold still!'],
      ability_e: ['Step back from my patient!', 'Mind your bedside manners!'],
      ability_r: ['Emergency Ward open! Nobody dies on my shift!', 'Triage perimeter established!'],
      low_hp: ['Nurse requires assistance! Maintain composure!'],
      heavy_hit: ['Unacceptable bedside conduct!'],
      chest_spawn: ['A Waystone Chest! Clear its unruly attendants!'],
      chest_locked: ['Still warded—dispense with the guards first!'],
      chest_unlocked: ['Ward cleared! Open that Waystone at once!'],
      tile_placed: ['New wing opened. Keep it sanitary!'],
      fog_enter: ['Abyssal miasma! Excise that violet anchor spawner!'],
      fog_cleared: ['Ventilation restored! Carry on!'],
      frontier_fog: ['Uncharted mist ahead—we require a Waystone!'],
      level_up: ['Medical credentials upgraded!'],
      boss_spawn: ['World Boss inbound! Stay inside my Emergency Ward!'],
      extraction_start: ['Zeppelin docked! Orderly evacuation to zero-zero!'],
    },
  },
  sneaksworth: {
    pitch: 1.02,
    rate: 1.12,
    lines: {
      ability_q: ['Silent as a brass chandelier!', 'Shadow Lunge! Mind the spurs!'],
      ability_w: ['Vanishing into the mist! Try not to listen!', 'Smoke and spurs!'],
      ability_e: ['Vanishing into the mist! Try not to listen!', 'Smoke and spurs!'],
      ability_r: ['Cutthroat Curtain Call! Take a bow!', 'Encore!'],
      low_hp: ['My boots are slowing me down—need cover!'],
      heavy_hit: ['You scuffed my brass!'],
      chest_spawn: ['A Waystone Chest! Time for a quiet heist!'],
      chest_locked: ['Guards first, then the vault!'],
      chest_unlocked: ['Clear! Grab the Waystone!'],
      tile_placed: ['New shadows to lurk in!'],
      fog_enter: ['Abyssal Fog—cut down that violet spawner!'],
      fog_cleared: ['Fog lifted!'],
      frontier_fog: ['Uncharted mist—needs a Waystone!'],
      level_up: ['Even shinier spurs!'],
      boss_spawn: ['World Boss inbound! Watch the flanks!'],
      extraction_start: ['Zeppelin docked! Dash to zero-zero!'],
    },
  },
  barnaby: {
    pitch: 0.94,
    rate: 1.0,
    lines: {
      ability_q: ['Welcome aboard, unpaid intern!', 'Onboarding new skeleton!'],
      ability_w: ['Form Twelve-B stamped! Back to work!', 'Grievance denied!'],
      ability_e: ['Form Twelve-B stamped! Back to work!', 'Grievance denied!'],
      ability_r: ['Hostile Takeover! Mandatory all-hands meeting!', 'Quarterly downsizing!'],
      low_hp: ['Filing an emergency HR ticket!'],
      heavy_hit: ['That is a workplace violation!'],
      chest_spawn: ['A Waystone Chest! Send the interns to clear it!'],
      chest_locked: ['Cleared pending guard termination!'],
      chest_unlocked: ['Approved! Open the Waystone!'],
      tile_placed: ['New branch office opened!'],
      fog_enter: ['Unsafe working conditions—destroy the fog spawner!'],
      fog_cleared: ['Air quality compliant!'],
      frontier_fog: ['Unmapped territory—requires a Waystone!'],
      level_up: ['Promoted to Senior Middle-Manager!'],
      boss_spawn: ['World Boss ahead! Prepare the audit!'],
      extraction_start: ['Zeppelin arrived! Clocking out at zero-zero!'],
    },
  },
  reginald: {
    pitch: 0.86,
    rate: 0.94,
    lines: {
      ability_q: ['Make way for First-Class luggage!', 'Baggage Claim coming through!'],
      ability_w: ['Excess baggage surcharge!', 'Mind the valise!'],
      ability_e: ['Excess baggage surcharge!', 'Mind the valise!'],
      ability_r: ['First-Class Vault Drop! Stand clear!', 'Heavy cargo incoming!'],
      low_hp: ['Protect the steamer trunk!'],
      heavy_hit: ['Careful—that is antique brass!'],
      chest_spawn: ['A Waystone Chest! More room in the trunk!'],
      chest_locked: ['Clear the baggage handlers first!'],
      chest_unlocked: ['Checked in! Open the Waystone!'],
      tile_placed: ['New terminal wing opened!'],
      fog_enter: ['Abyssal Fog—smash that violet spawner!'],
      fog_cleared: ['Clear skies for boarding!'],
      frontier_fog: ['Uncharted mist—needs a Waystone!'],
      level_up: ['Extra luggage compartment unlocked!'],
      boss_spawn: ['World Boss inbound! Ready the trunk!'],
      extraction_start: ['Zeppelin boarding! Waddle to zero-zero!'],
    },
  },
};

export interface CalloutToastPayload {
  heroId: HeroId;
  heroName: string;
  accentColor: string;
  line: string;
}

/** Map a VoiceSystem category + legacy priority into the unified 4-tier SpeechArbiter priority. */
export function mapVoiceSpeechPriority(
  category: VoiceCategory,
  priority: VoicePriority
): { priority: SpeechPriority; source: SpeechSource; dedupeKey?: string } {
  if (category === 'extraction_start') {
    return { priority: 'critical', source: 'voice', dedupeKey: 'act3_extraction' };
  }
  if (category === 'boss_spawn') {
    return { priority: 'high', source: 'voice', dedupeKey: 'miniboss_spawn' };
  }
  if (
    category === 'fog_enter' ||
    category === 'fog_cleared' ||
    category === 'chest_spawn' ||
    category === 'chest_unlocked' ||
    category === 'low_hp'
  ) {
    return { priority: 'high', source: 'voice' };
  }
  if (
    category === 'chest_locked' ||
    category === 'tile_placed' ||
    category === 'level_up' ||
    category === 'ability_r' ||
    category === 'kill_streak' ||
    category === 'frontier_fog'
  ) {
    return { priority: priority === 'high' ? 'high' : 'normal', source: 'voice' };
  }
  return {
    priority: priority === 'high' ? 'high' : priority === 'med' ? 'normal' : 'low',
    source: 'voice',
  };
}

function estimateVoiceDurationMs(line: string, rate: number): number {
  const words = line.trim().split(/\s+/).filter(Boolean).length;
  const safeRate = Math.max(0.6, rate || 1);
  return Math.max(1300, Math.min(5500, Math.round((words * 340 + 350) / safeRate)));
}

export class VoiceSystem {
  private static instance: VoiceSystem | null = null;
  private lastGlobalSpeakAt = -Infinity;
  private lastCategorySpeakAt = new Map<string, number>();
  private onCalloutCb: ((payload: CalloutToastPayload) => void) | null = null;
  private onCalloutDismissCb: (() => void) | null = null;
  private arbiter: SpeechArbiter | null = null;
  private requestSeq = 0;

  public static getInstance(): VoiceSystem {
    if (!this.instance) {
      this.instance = new VoiceSystem();
    }
    return this.instance;
  }

  public setArbiter(arbiter: SpeechArbiter): void {
    this.arbiter = arbiter;
  }

  public setOnCallout(cb: (payload: CalloutToastPayload) => void): void {
    this.onCalloutCb = cb;
  }

  public setOnCalloutDismiss(cb: () => void): void {
    this.onCalloutDismissCb = cb;
  }

  public speak(
    heroId: HeroId,
    category: VoiceCategory,
    priority: VoicePriority = 'med',
    customLine?: string
  ): void {
    const profile = HERO_VOICE_PROFILES[heroId] || HERO_VOICE_PROFILES.garrik;
    const candidates = profile.lines[category];
    const line =
      customLine ||
      (candidates && candidates.length > 0
        ? candidates[Math.floor(Math.random() * candidates.length)]
        : '');
    if (!line) return;
    // The "Hero Voice" toggle now gates the subtitle callouts (no spoken audio exists any more).
    if (!SoundEffects.voiceEnabled) return;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const catCooldownMs =
      priority === 'high' ? 16000 : priority === 'med' ? 28000 : 42000;
    const globalCooldownMs = priority === 'high' ? 4500 : priority === 'med' ? 9500 : 14000;

    const lastCat = this.lastCategorySpeakAt.get(category) ?? -Infinity;
    if (now - lastCat < catCooldownMs) return;
    if (priority !== 'high' && now - this.lastGlobalSpeakAt < globalCooldownMs) return;

    // Selective probabilistic filtering for non-custom combat/tile chatter so voices stay meaningful
    if (!customLine) {
      const speakChance =
        category === 'ability_q' || category === 'ability_w' || category === 'ability_e'
          ? 0.25
          : category === 'heavy_hit'
            ? 0.35
            : category === 'tile_placed'
              ? 0.5
              : category === 'ability_r'
                ? 0.75
                : 1.0;
      if (speakChance < 1.0 && Math.random() > speakChance) return;
    }

    const meta = HERO_ROSTER[heroId] || HERO_ROSTER.garrik;
    const mapped = mapVoiceSpeechPriority(category, priority);
    const estimatedDurationMs = estimateVoiceDurationMs(line, profile.rate);
    const arbiter = this.arbiter ?? SpeechArbiter.getShared();
    // Q13: hero callouts are subtitle-only until pre-baked hero voice banks arrive, so they run at 'low'
    // priority (yielding to voiced booth/timer cues) while preserving mapped.source and mapped.dedupeKey.
    const effectivePriority: SpeechPriority =
      mapped.priority === 'low' ? mapped.priority : 'low';
    arbiter.submit({
      id: `voice_${category}_${++this.requestSeq}`,
      source: mapped.source,
      priority: effectivePriority,
      estimatedDurationMs,
      dedupeKey: mapped.dedupeKey,
      ducksWorld: false,
      start: (onComplete) => {
        const startNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this.lastGlobalSpeakAt = startNow;
        this.lastCategorySpeakAt.set(category, startNow);

        if (this.onCalloutCb) {
          this.onCalloutCb({
            heroId,
            heroName: meta.shortName,
            accentColor: meta.accentColor,
            line,
          });
        }

        let settled = false;
        let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

        const clearTimer = (): void => {
          if (fallbackTimer !== null) {
            globalThis.clearTimeout(fallbackTimer);
            fallbackTimer = null;
          }
        };

        const finish = (): void => {
          if (settled) return;
          settled = true;
          clearTimer();
          this.onCalloutDismissCb?.();
          onComplete();
        };

        const stop = (): void => {
          if (settled) return;
          settled = true;
          clearTimer();
          this.onCalloutDismissCb?.();
        };

        // Subtitle-only: hold the arbiter slot for the estimated read time.
        fallbackTimer = globalThis.setTimeout(finish, Math.min(4500, estimatedDurationMs));
        return { stop };
      },
    });
  }
}
