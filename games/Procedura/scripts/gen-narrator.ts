/**
 * Commentary booth audio builder.
 *
 * Reads scripts/narrator-lines.json, makes one clip per turn with the speaker's TTS voice
 * (Cartesia Sonic or ElevenLabs), masters it with ffmpeg when available, and writes
 * per-turn .mp3 files plus manifest.json to client/public/audio/narrator/.
 *
 *   npm run gen:narrator -- --voice-guide     how to set up the two voices
 *   npm run gen:narrator -- --dry-run         what would be generated, character counts per voice
 *   npm run gen:narrator -- --manifest-only   manifest with estimated durations, no API calls
 *   npm run gen:narrator                      generate (needs an API key in .env)
 *
 * Other flags: --force, --new-only / --only-missing, --only <cueId>, --speaker <straight|chaos>, --category <cat>,
 * --concurrency <n> (default 2), --keep-orphans.
 */
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BOOTH_SPEAKERS,
  DEFAULT_TURN_GAP_MS,
  DEFECT_CATEGORY_HERO,
  ELEVENLABS_DELIVERY_PRESETS,
  NARRATOR_BOSS_CATEGORIES,
  NARRATOR_BOSS_IDS,
  NARRATOR_CADENCES,
  NARRATOR_CATEGORIES,
  NARRATOR_HERO_IDS,
  NARRATOR_PLACECRAFT_CATEGORIES,
  computeTurnTimeline,
  estimateTurnDurationMs,
  type BoothSpeaker,
  type CompiledNarratorCue,
  type CompiledNarratorTurn,
  type NarratorCadence,
  type NarratorDelivery,
  type NarratorManifest,
  type NarratorScriptCue,
} from '../shared/narratorTypes.js';

// ---------------------------------------------------------------------------
// Paths, env, flags
// ---------------------------------------------------------------------------

function findRoot(): string {
  const candidates = [process.cwd(), path.resolve(path.dirname(process.argv[1] ?? '.'), '..')];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'scripts', 'narrator-lines.json'))) return c;
  }
  throw new Error('Could not find scripts/narrator-lines.json. Run from the Procedura folder.');
}

const ROOT = findRoot();
const LINES_PATH = path.join(ROOT, 'scripts', 'narrator-lines.json');
const OUT_DIR = path.join(ROOT, 'client', 'public', 'audio', 'narrator');
const MANIFEST_PATH = path.join(OUT_DIR, 'manifest.json');
const MANIFEST_VERSION = 1;

/** Minimal .env loader (no dependency). Real environment variables win. */
function loadDotEnv(): void {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

interface Flags {
  voiceGuide: boolean;
  dryRun: boolean;
  force: boolean;
  newOnly: boolean;
  manifestOnly: boolean;
  keepOrphans: boolean;
  only?: string;
  speaker?: BoothSpeaker;
  category?: string;
  concurrency: number;
}

function parseFlags(argv: string[]): Flags {
  const flags: Flags = {
    voiceGuide: false,
    dryRun: false,
    force: false,
    newOnly: false,
    manifestOnly: false,
    keepOrphans: false,
    concurrency: 2,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = (): string => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--voice-guide') flags.voiceGuide = true;
    else if (a === '--dry-run') flags.dryRun = true;
    else if (a === '--force') flags.force = true;
    else if (a === '--new-only' || a === '--only-missing') flags.newOnly = true;
    else if (a === '--manifest-only') flags.manifestOnly = true;
    else if (a === '--keep-orphans') flags.keepOrphans = true;
    else if (a === '--only') flags.only = next();
    else if (a === '--speaker') {
      const s = next();
      if (s !== 'straight' && s !== 'chaos') throw new Error('--speaker must be straight or chaos');
      flags.speaker = s;
    } else if (a === '--category') {
      const c = next();
      const validCats: readonly string[] = [...NARRATOR_CATEGORIES, ...NARRATOR_BOSS_CATEGORIES];
      if (!validCats.includes(c)) {
        throw new Error(`Unknown --category ${c}. Known: ${validCats.join(', ')}`);
      }
      flags.category = c;
    } else if (a === '--concurrency') {
      flags.concurrency = Math.max(1, Math.min(8, Number.parseInt(next(), 10) || 2));
    } else {
      throw new Error(`Unknown flag ${a}`);
    }
  }
  return flags;
}

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

type ProviderId = 'cartesia' | 'elevenlabs' | 'estimate';

interface ProviderConfig {
  id: ProviderId;
  apiKey: string;
  modelId: string;
  voices: Record<BoothSpeaker, string>;
}

export const CANONICAL_ELEVENLABS_VOICES: Record<BoothSpeaker, string> = {
  straight: 'XFyXmz7I3imbpICiAP2b',
  chaos: 'JFoSZgyGMQwsGPC44R11',
};

const ELEVEN_DEFAULTS: Record<BoothSpeaker, { stability: number; similarity_boost: number; style: number; speed?: number }> = {
  straight: { stability: 0.48, similarity_boost: 0.8, style: 0.38 },
  chaos: { stability: 0.36, similarity_boost: 0.78, style: 0.58 },
};

/**
 * Map a turn's delivery beat (`preset` + optional overrides) to calibrated ElevenLabs
 * `eleven_multilingual_v2` voice_settings (`stability`, `similarity_boost`, `style`, `speed`).
 */
export function resolveElevenLabsVoiceSettings(
  speaker: BoothSpeaker,
  delivery?: NarratorDelivery
): { stability: number; similarity_boost: number; style: number; use_speaker_boost: true; speed?: number } {
  const presetKey = delivery?.preset;
  const preset = presetKey ? ELEVENLABS_DELIVERY_PRESETS[presetKey] : undefined;
  const base = preset ?? ELEVEN_DEFAULTS[speaker];
  const speed = delivery?.speed ?? preset?.speed;
  const settings: {
    stability: number;
    similarity_boost: number;
    style: number;
    use_speaker_boost: true;
    speed?: number;
  } = {
    stability: delivery?.stability ?? base.stability,
    similarity_boost: base.similarity_boost,
    style: delivery?.style ?? base.style,
    use_speaker_boost: true,
  };
  if (speed !== undefined) settings.speed = speed;
  return settings;
}

function resolveProvider(): ProviderConfig {
  const env = process.env;
  let id = (env.NARRATOR_TTS_PROVIDER ?? '').trim().toLowerCase() as ProviderId | '';
  if (!id) {
    if (env.CARTESIA_API_KEY) id = 'cartesia';
    else if (env.ELEVENLABS_API_KEY) id = 'elevenlabs';
    else id = 'estimate';
  }
  if (id === 'cartesia') {
    return {
      id,
      apiKey: env.CARTESIA_API_KEY ?? '',
      modelId: env.CARTESIA_MODEL_ID || 'sonic-3',
      voices: { straight: env.CARTESIA_VOICE_STRAIGHT ?? '', chaos: env.CARTESIA_VOICE_CHAOS ?? '' },
    };
  }
  if (id === 'elevenlabs') {
    return {
      id,
      apiKey: env.ELEVENLABS_API_KEY ?? '',
      modelId: env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2',
      voices: {
        straight: env.ELEVENLABS_VOICE_STRAIGHT || CANONICAL_ELEVENLABS_VOICES.straight,
        chaos: env.ELEVENLABS_VOICE_CHAOS || CANONICAL_ELEVENLABS_VOICES.chaos,
      },
    };
  }
  if (id !== 'estimate') throw new Error(`NARRATOR_TTS_PROVIDER must be cartesia or elevenlabs (got "${id}")`);
  return { id: 'estimate', apiKey: '', modelId: '', voices: { straight: '', chaos: '' } };
}

function missingProviderSettings(p: ProviderConfig): string[] {
  if (p.id === 'estimate') return ['an API key (CARTESIA_API_KEY or ELEVENLABS_API_KEY)'];
  const prefix = p.id === 'cartesia' ? 'CARTESIA' : 'ELEVENLABS';
  const missing: string[] = [];
  if (!p.apiKey) missing.push(`${prefix}_API_KEY`);
  if (!p.voices.straight) missing.push(`${prefix}_VOICE_STRAIGHT`);
  if (!p.voices.chaos) missing.push(`${prefix}_VOICE_CHAOS`);
  return missing;
}

class HttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

async function synthCartesia(
  p: ProviderConfig,
  speaker: BoothSpeaker,
  text: string,
  delivery: NarratorDelivery | undefined,
  wantWav: boolean
): Promise<Buffer> {
  const body: Record<string, unknown> = {
    model_id: p.modelId,
    transcript: text,
    voice: { mode: 'id', id: p.voices[speaker] },
    language: 'en',
    output_format: wantWav
      ? { container: 'wav', encoding: 'pcm_s16le', sample_rate: 44100 }
      : { container: 'mp3', sample_rate: 44100, bit_rate: 128000 },
  };
  const gen: Record<string, unknown> = {};
  if (delivery?.speed !== undefined) gen.speed = delivery.speed;
  if (delivery?.emotion) gen.emotion = delivery.emotion;
  if (Object.keys(gen).length > 0) body.generation_config = gen;
  const res = await fetch('https://api.cartesia.ai/tts/bytes', {
    method: 'POST',
    headers: {
      'Cartesia-Version': '2025-04-16',
      'X-API-Key': p.apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new HttpError(res.status, `Cartesia ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return Buffer.from(await res.arrayBuffer());
}

async function synthElevenLabs(
  p: ProviderConfig,
  speaker: BoothSpeaker,
  text: string,
  delivery: NarratorDelivery | undefined
): Promise<Buffer> {
  const voiceSettings = resolveElevenLabsVoiceSettings(speaker, delivery);
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(p.voices[speaker])}?output_format=mp3_44100_128`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'xi-api-key': p.apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text, model_id: p.modelId, voice_settings: voiceSettings }),
  });
  if (!res.ok) throw new HttpError(res.status, `ElevenLabs ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return Buffer.from(await res.arrayBuffer());
}

async function withRetry<T>(label: string, fn: () => Promise<T>, attempts = 5): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const status = err instanceof HttpError ? err.status : 0;
      const retryable = status === 429 || status >= 500 || status === 0;
      if (!retryable || i === attempts - 1) break;
      const waitMs = 800 * 2 ** i + Math.floor(Math.random() * 250);
      console.warn(`  retry ${label} in ${waitMs} ms (${status || 'network'})`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastErr;
}

// ---------------------------------------------------------------------------
// ffmpeg mastering
// ---------------------------------------------------------------------------

function hasBinary(bin: string): boolean {
  return spawnSync(bin, ['-version'], { stdio: 'ignore' }).status === 0;
}

const MASTER_FILTER = [
  'silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=-1:stop_duration=0.18:stop_threshold=-45dB',
  'apad=pad_dur=0.03',
  'highpass=f=85',
  'equalizer=f=3200:t=q:w=1.2:g=2.0',
  'acompressor=threshold=-18dB:ratio=2.5:attack=10:release=120',
  'loudnorm=I=-16:TP=-1.5:LRA=9',
].join(',');

function masterFilterFor(_speaker?: BoothSpeaker): string {
  return MASTER_FILTER;
}

function masterClip(input: string, output: string, speaker: BoothSpeaker): void {
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-i',
      input,
      '-af',
      masterFilterFor(speaker),
      '-ac',
      '1',
      '-ar',
      '44100',
      '-codec:a',
      'libmp3lame',
      '-b:a',
      '128k',
      output,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
}

function probeDurationMs(file: string): number {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], {
    encoding: 'utf8',
  });
  const sec = Number.parseFloat(out.trim());
  return Number.isFinite(sec) ? Math.round(sec * 1000) : 0;
}

// ---------------------------------------------------------------------------
// Script, hashing, manifest
// ---------------------------------------------------------------------------

function loadScript(): NarratorScriptCue[] {
  const data = JSON.parse(fs.readFileSync(LINES_PATH, 'utf8')) as { cues: NarratorScriptCue[] };
  const seen = new Set<string>();
  for (const cue of data.cues) {
    if (!/^[a-z0-9_]+$/.test(cue.id)) throw new Error(`Cue id "${cue.id}" must be lowercase letters, digits and _`);
    if (seen.has(cue.id)) throw new Error(`Duplicate cue id ${cue.id}`);
    seen.add(cue.id);
    if (
      ![
        ...NARRATOR_CATEGORIES,
        ...NARRATOR_BOSS_CATEGORIES,
        ...NARRATOR_PLACECRAFT_CATEGORIES,
      ].includes(cue.category)
    ) {
      throw new Error(`Cue ${cue.id} has unknown category ${cue.category}`);
    }
    if (!['critical', 'high', 'flavor'].includes(cue.priority)) throw new Error(`Cue ${cue.id} has bad priority`);
    if (cue.cadence !== undefined && !NARRATOR_CADENCES.includes(cue.cadence)) {
      throw new Error(`Cue ${cue.id} has unknown cadence "${cue.cadence}". Known: ${NARRATOR_CADENCES.join(', ')}`);
    }
    if (cue.heroId !== undefined && !NARRATOR_HERO_IDS.includes(cue.heroId)) {
      throw new Error(`Cue ${cue.id} has unknown heroId ${cue.heroId}. Known: ${NARRATOR_HERO_IDS.join(', ')}`);
    }
    if (cue.bossId !== undefined && !NARRATOR_BOSS_IDS.includes(cue.bossId)) {
      throw new Error(`Cue ${cue.id} has unknown bossId ${cue.bossId}. Known: ${NARRATOR_BOSS_IDS.join(', ')}`);
    }
    if ((cue.category === 'boss_spawn' || cue.category === 'boss_kill') && !cue.bossId) {
      throw new Error(`Cue ${cue.id} (${cue.category}) must specify a bossId`);
    }
    const defectHero = DEFECT_CATEGORY_HERO[cue.category];
    if (defectHero && cue.heroId !== defectHero) {
      throw new Error(`Cue ${cue.id} (${cue.category}) must have heroId "${defectHero}"`);
    }
    if (!cue.turns?.length) throw new Error(`Cue ${cue.id} has no turns`);
    const validPresets = new Set<string>(Object.keys(ELEVENLABS_DELIVERY_PRESETS));
    for (const t of cue.turns) {
      if (t.speaker !== 'straight' && t.speaker !== 'chaos') throw new Error(`Cue ${cue.id}: bad speaker ${t.speaker}`);
      if (!t.text?.trim()) throw new Error(`Cue ${cue.id}: empty turn text`);
      if (/[*_]/.test(t.text)) throw new Error(`Cue ${cue.id}: subtitle text has markdown (* or _): ${t.text}`);
      if (t.delivery?.emotion !== undefined) {
        throw new Error(
          `Cue ${cue.id}: deprecated Cartesia field delivery.emotion ("${t.delivery.emotion}") is forbidden; use ElevenLabs delivery.preset`
        );
      }
      if (t.delivery?.preset !== undefined && !validPresets.has(t.delivery.preset)) {
        throw new Error(
          `Cue ${cue.id}: unknown delivery.preset "${t.delivery.preset}". Known: ${[...validPresets].join(', ')}`
        );
      }
      if (/\bthe Captain\b(?!'s)/i.test(t.text)) {
        throw new Error(`Cue ${cue.id}: must not call Grommak "the Captain": ${t.text}`);
      }
      if (cue.bossId && cue.bossId !== 'grommak' && /grommak/i.test(`${t.text} ${t.ttsText ?? ''}`)) {
        throw new Error(`Cue ${cue.id} (${cue.bossId}): non-Grommak boss cue must not mention Grommak`);
      }
      if (
        !cue.heroId &&
        (cue.category === 'turret_dive_death' || cue.category === 'pve_solo_death') &&
        /\b(he|she|his|her|him)\b/i.test(`${t.text} ${t.ttsText ?? ''}`)
      ) {
        throw new Error(`Cue ${cue.id} (${cue.category}): generic line must stay strictly gender-neutral: ${t.text}`);
      }
    }
  }
  return data.cues;
}

function loadPreviousManifest(): NarratorManifest | null {
  if (!fs.existsSync(MANIFEST_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as NarratorManifest;
  } catch {
    return null;
  }
}

function turnHash(p: ProviderConfig, speaker: BoothSpeaker, ttsText: string, delivery?: NarratorDelivery): string {
  const effectiveDelivery =
    p.id === 'elevenlabs'
      ? resolveElevenLabsVoiceSettings(speaker, delivery)
      : delivery
        ? {
            ...(delivery.preset ? { preset: delivery.preset } : {}),
            ...(delivery.speed !== undefined ? { speed: delivery.speed } : {}),
            ...(delivery.stability !== undefined ? { stability: delivery.stability } : {}),
            ...(delivery.style !== undefined ? { style: delivery.style } : {}),
          }
        : null;
  return createHash('sha256')
    .update(
      JSON.stringify({
        provider: p.id,
        voiceId: p.voices[speaker],
        modelId: p.modelId,
        speaker,
        text: ttsText,
        delivery: effectiveDelivery,
        master: masterFilterFor(speaker),
      })
    )
    .digest('hex');
}

interface TurnJob {
  cue: NarratorScriptCue;
  turnIndex: number;
  speaker: BoothSpeaker;
  text: string;
  ttsText: string;
  delivery?: NarratorDelivery;
  gapMs: number;
  hash: string;
  fileName: string;
  /** Selected by --only / --speaker / --category */
  selected: boolean;
  previous?: CompiledNarratorTurn;
  action: 'generate' | 'cached' | 'estimate' | 'carry';
  durationMs: number;
  audioFile: string;
}

function isSelected(flags: Flags, cue: NarratorScriptCue, speaker: BoothSpeaker): boolean {
  if (flags.only && cue.id !== flags.only) return false;
  if (flags.category && cue.category !== flags.category) return false;
  if (flags.speaker && speaker !== flags.speaker) return false;
  return true;
}

function planJobs(flags: Flags, provider: ProviderConfig, cues: NarratorScriptCue[], prev: NarratorManifest | null): TurnJob[] {
  const prevTurns = new Map<string, CompiledNarratorTurn>();
  for (const c of prev?.cues ?? []) for (const t of c.turns) prevTurns.set(`${c.id}#${t.turnIndex}`, t);

  const diskMp3Files = fs.existsSync(OUT_DIR) ? fs.readdirSync(OUT_DIR).filter((f) => f.endsWith('.mp3')) : [];

  const jobs: TurnJob[] = [];
  for (const cue of cues) {
    cue.turns.forEach((turn, turnIndex) => {
      const ttsText = turn.ttsText ?? turn.text;
      const hash = turnHash(provider, turn.speaker, ttsText, turn.delivery);
      const fileName = `${cue.id}_${turnIndex}_${hash.slice(0, 10)}.mp3`;
      const previous = prevTurns.get(`${cue.id}#${turnIndex}`);
      const prevBase = previous?.audioFile ? path.basename(previous.audioFile) : '';
      const prevExists = Boolean(prevBase && fs.existsSync(path.join(OUT_DIR, prevBase)));
      const prevTextMatches = !!previous && previous.speaker === turn.speaker && previous.text === turn.text;
      const cachedOk = !!previous && previous.hash === hash && prevExists && prevTextMatches;
      const diskAudioFile =
        prevExists && prevTextMatches
          ? prevBase
          : !previous
            ? (diskMp3Files.find((f) => f.startsWith(`${cue.id}_${turnIndex}_`)) ?? '')
            : '';
      const preserveInManifestOnly = flags.manifestOnly && prevExists && prevTextMatches;
      const skipExistingNewOnly = flags.newOnly && Boolean(diskAudioFile);
      const selected = isSelected(flags, cue, turn.speaker);

      let action: TurnJob['action'];
      if (skipExistingNewOnly || preserveInManifestOnly) action = 'cached';
      else if (provider.id === 'estimate' || flags.manifestOnly) action = cachedOk ? 'cached' : 'estimate';
      else if (!selected) action = cachedOk ? 'cached' : 'carry';
      else action = cachedOk && !flags.force ? 'cached' : 'generate';

      const reusePrevious = (cachedOk || skipExistingNewOnly || preserveInManifestOnly) && Boolean(diskAudioFile);
      jobs.push({
        cue,
        turnIndex,
        speaker: turn.speaker,
        text: turn.text,
        ttsText,
        delivery: turn.delivery,
        gapMs: turn.gapMs ?? DEFAULT_TURN_GAP_MS,
        hash: (skipExistingNewOnly || preserveInManifestOnly) && previous?.hash ? previous.hash : hash,
        fileName,
        selected,
        previous,
        action,
        durationMs: reusePrevious && previous ? previous.durationMs : estimateTurnDurationMs(turn.text),
        audioFile: reusePrevious ? (previous?.audioFile && prevExists ? previous.audioFile : diskAudioFile) : '',
      });
    });
  }
  return jobs;
}

async function runPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await worker(item);
    }
  });
  await Promise.all(runners);
}

function buildManifest(
  provider: ProviderConfig,
  cues: NarratorScriptCue[],
  jobs: TurnJob[],
  prev?: NarratorManifest | null
): NarratorManifest {
  const compiled: CompiledNarratorCue[] = cues.map((cue) => {
    const turns: CompiledNarratorTurn[] = jobs
      .filter((j) => j.cue === cue)
      .map((j) => ({
        turnIndex: j.turnIndex,
        speaker: j.speaker,
        text: j.text,
        audioFile: j.audioFile,
        durationMs: j.durationMs,
        gapMs: j.gapMs,
        hash: j.hash,
      }));
    const { totalMs } = computeTurnTimeline(turns);
    const resolvedCadence =
      cue.cadence ?? (turns.length >= 3 ? 'showpiece' : totalMs <= 4500 ? 'stinger' : 'banter');
    return {
      id: cue.id,
      category: cue.category,
      priority: cue.priority,
      cadence: resolvedCadence,
      ...(cue.heroId ? { heroId: cue.heroId } : {}),
      ...(cue.bossId ? { bossId: cue.bossId } : {}),
      ...(cue.cooldownSec !== undefined ? { cooldownSec: cue.cooldownSec } : {}),
      turns,
      totalDurationMs: totalMs,
    };
  });
  const preservePrevMeta = provider.id === 'estimate' && prev && prev.provider !== 'estimate';
  return {
    version: MANIFEST_VERSION,
    generatedAt: new Date().toISOString(),
    provider: preservePrevMeta ? prev.provider : provider.id,
    voices: preservePrevMeta
      ? prev.voices
      : {
          straight: { voiceId: provider.voices.straight, modelId: provider.modelId },
          chaos: { voiceId: provider.voices.chaos, modelId: provider.modelId },
        },
    cues: compiled,
  };
}

function findOrphans(manifest: NarratorManifest): string[] {
  if (!fs.existsSync(OUT_DIR)) return [];
  const keep = new Set<string>();
  for (const c of manifest.cues) for (const t of c.turns) if (t.audioFile) keep.add(path.basename(t.audioFile));
  return fs.readdirSync(OUT_DIR).filter((f) => f.endsWith('.mp3') && !keep.has(f));
}

// ---------------------------------------------------------------------------
// Voice guide
// ---------------------------------------------------------------------------

const VOICE_PROMPTS: Record<BoothSpeaker, string> = {
  straight:
    'A crisp, exasperated middle-aged British male announcer with posh Received Pronunciation and a sharp, authoritative baritone. Clipped consonants, pedantic phrasing, dry bureaucratic disapproval, and the strained politeness of a man trying to read official rules during a riot. Studio broadcast clarity.',
  chaos:
    'A richly theatrical, mischievous British male commentator with a resonant, velvety baritone and cheeky musical cadence. Deliciously dramatic vowels, wry purring amusement, gleefully unhinged stage-actor energy, and effortless comic timing. Studio broadcast clarity.',
};

function printVoiceGuide(): void {
  const s = BOOTH_SPEAKERS;
  console.log(`
COMMENTARY BOOTH VOICE GUIDE
============================

The booth has two voices:
  ${s.straight.name} (straight)  ${s.straight.role}, panned left
  ${s.chaos.name} (chaos)     ${s.chaos.role}, panned right

1. Pick one provider: Cartesia (Sonic) or ElevenLabs.
2. Design both voices in that provider's voice-design tool with the prompts below,
   save them, and copy each voice ID.
3. Put the settings in games/Procedura/.env (git ignores it):

   # Optional: force a provider. Otherwise it is picked from whichever key is set.
   NARRATOR_TTS_PROVIDER=cartesia        # or elevenlabs

   # Cartesia
   CARTESIA_API_KEY=...
   CARTESIA_VOICE_STRAIGHT=...           # Alistair's voice ID
   CARTESIA_VOICE_CHAOS=...              # Cecil's voice ID
   CARTESIA_MODEL_ID=sonic-3             # optional, default sonic-3

   # ElevenLabs
   ELEVENLABS_API_KEY=...
   ELEVENLABS_VOICE_STRAIGHT=...
   ELEVENLABS_VOICE_CHAOS=...
   ELEVENLABS_MODEL_ID=eleven_multilingual_v2   # optional

4. Check the cost first:   npm run gen:narrator -- --dry-run
5. Generate the clips:    npm run gen:narrator
   Unchanged lines are skipped (cached by hash). Install ffmpeg for mastering (loudness, EQ, trimmed silence).

Without any key the game still works: the booth runs in subtitle-only mode from
   npm run gen:narrator -- --manifest-only

VOICE DESIGN PROMPTS
--------------------
${s.straight.name}:
  ${VOICE_PROMPTS.straight}

${s.chaos.name}:
  ${VOICE_PROMPTS.chaos}
`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const flags = parseFlags(process.argv.slice(2));
  if (flags.voiceGuide) {
    printVoiceGuide();
    return;
  }
  loadDotEnv();

  const provider = resolveProvider();
  const cues = loadScript();
  if (flags.only && !cues.some((c) => c.id === flags.only)) throw new Error(`No cue with id ${flags.only}`);
  const prev = loadPreviousManifest();
  const ffmpeg = hasBinary('ffmpeg') && hasBinary('ffprobe');
  const jobs = planJobs(flags, provider, cues, prev);
  const toGenerate = jobs.filter((j) => j.action === 'generate');

  const missing = missingProviderSettings(provider);
  const canCallApi = provider.id !== 'estimate' && missing.length === 0;

  console.log(
    `Narrator booth: ${cues.length} cues, ${jobs.length} turns. Provider: ${provider.id}${
      provider.modelId ? ` (${provider.modelId})` : ''
    }. ffmpeg: ${ffmpeg ? 'yes (mastering on)' : 'no (raw mp3, estimated durations)'}.`
  );

  if (flags.dryRun) {
    const chars: Record<BoothSpeaker, number> = { straight: 0, chaos: 0 };
    const allChars: Record<BoothSpeaker, number> = { straight: 0, chaos: 0 };
    const cadenceChars: Record<NarratorCadence | 'unset', { turns: number; chars: number }> = {
      stinger: { turns: 0, chars: 0 },
      banter: { turns: 0, chars: 0 },
      showpiece: { turns: 0, chars: 0 },
      unset: { turns: 0, chars: 0 },
    };
    let generateTurnCount = 0;
    let cachedTurnCount = 0;
    for (const j of jobs) {
      allChars[j.speaker] += j.ttsText.length;
      const wouldGenerate = provider.id === 'estimate' ? j.selected && j.action !== 'cached' : j.action === 'generate';
      if (wouldGenerate) {
        chars[j.speaker] += j.ttsText.length;
        generateTurnCount += 1;
        const bucket = cadenceChars[j.cue.cadence ?? 'unset'];
        bucket.turns += 1;
        bucket.chars += j.ttsText.length;
      } else if (j.action === 'cached') {
        cachedTurnCount += 1;
      }
      const label = wouldGenerate ? 'GENERATE' : j.action === 'cached' ? 'skip (cached)' : 'skip';
      console.log(`  ${label.padEnd(14)} ${`${j.cue.id}#${j.turnIndex}`.padEnd(30)} ${BOOTH_SPEAKERS[j.speaker].name.padEnd(9)} ${j.ttsText.length} chars`);
    }
    console.log(`\nTurns to generate: ${generateTurnCount} (cached: ${cachedTurnCount})`);
    console.log('Cadence breakdown (to generate):');
    for (const key of ['stinger', 'banter', 'showpiece', 'unset'] as const) {
      const b = cadenceChars[key];
      if (b.turns > 0) console.log(`  ${key.padEnd(10)} ${String(b.turns).padStart(3)} turns, ${b.chars} chars`);
    }
    console.log('\nCharacters to generate per voice:');
    for (const sp of ['straight', 'chaos'] as const) {
      console.log(`  ${BOOTH_SPEAKERS[sp].name.padEnd(9)} ${chars[sp]} (whole script: ${allChars[sp]})`);
    }
    console.log(`  Total     ${chars.straight + chars.chaos} (whole script: ${allChars.straight + allChars.chaos})`);
    if (!canCallApi) console.log(`\nNo API calls possible yet. Missing: ${missing.join(', ')}. See --voice-guide.`);
    const manifest = buildManifest(provider, cues, jobs, prev);
    const orphans = findOrphans(manifest);
    if (orphans.length) console.log(`\nWould delete ${orphans.length} orphaned mp3: ${orphans.join(', ')}`);
    console.log('\nDry run: nothing written, no API calls.');
    return;
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });

  if (!flags.manifestOnly && toGenerate.length > 0) {
    if (!canCallApi) {
      throw new Error(
        `Cannot generate audio: missing ${missing.join(', ')}. Run with --voice-guide, or use --manifest-only for subtitle-only mode.`
      );
    }
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'narrator-'));
    let done = 0;
    try {
      await runPool(toGenerate, flags.concurrency, async (job) => {
        const label = `${job.cue.id}#${job.turnIndex}`;
        const audio = await withRetry(label, () =>
          provider.id === 'cartesia'
            ? synthCartesia(provider, job.speaker, job.ttsText, job.delivery, ffmpeg)
            : synthElevenLabs(provider, job.speaker, job.ttsText, job.delivery)
        );
        const outFile = path.join(OUT_DIR, job.fileName);
        if (ffmpeg) {
          const raw = path.join(tmpDir, `${job.fileName}.${provider.id === 'cartesia' ? 'wav' : 'mp3'}`);
          fs.writeFileSync(raw, audio);
          masterClip(raw, outFile, job.speaker);
          job.durationMs = probeDurationMs(outFile) || estimateTurnDurationMs(job.text);
        } else {
          fs.writeFileSync(outFile, audio);
          job.durationMs = estimateTurnDurationMs(job.text);
        }
        job.audioFile = job.fileName;
        done += 1;
        console.log(`  [${done}/${toGenerate.length}] ${label} ${BOOTH_SPEAKERS[job.speaker].name} ${job.durationMs} ms`);
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  const manifest = buildManifest(provider, cues, jobs, prev);
  fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);

  const orphans = findOrphans(manifest);
  if (orphans.length && !flags.keepOrphans) {
    for (const f of orphans) fs.rmSync(path.join(OUT_DIR, f));
    console.log(`Deleted ${orphans.length} orphaned mp3.`);
  } else if (orphans.length) {
    console.log(`Kept ${orphans.length} orphaned mp3 (--keep-orphans).`);
  }

  const withAudio = manifest.cues.reduce((n, c) => n + c.turns.filter((t) => t.audioFile).length, 0);
  console.log(
    `Wrote ${path.relative(ROOT, MANIFEST_PATH)}: ${manifest.cues.length} cues, ${withAudio}/${jobs.length} turns with audio${
      withAudio < jobs.length ? ' (the rest play as subtitles only)' : ''
    }.`
  );
}

const isDirectCli =
  typeof process !== 'undefined' &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectCli) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
