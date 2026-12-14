import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { HeroId, TeamId, WorldBossId } from '../../../../shared/protocol.js';
import {
  NARRATOR_BOSS_CATEGORIES,
  NARRATOR_BOSS_IDS,
  NARRATOR_CATEGORIES,
  hasVoicedNarratorAudio,
  resolveBossNarratorCues,
  type CompiledNarratorCue,
  type NarratorCuePacket,
  type NarratorManifest,
  type NarratorScriptCue,
} from '../../../../shared/narratorTypes.js';
import { WORLD_BOSSES } from '../../../../shared/worldBosses.js';
import { NarratorDirector, type NarratorHero, type NarratorTickContext } from '../NarratorDirector.js';

/**
 * Wave 6C: World Boss Voice Cue Pipeline & Routing Tests
 * - Cue routing across all 4 bosses (grommak, balgorath, skald_vyr, brinemantle)
 * - Zero Grommak misnaming & STYLE_AND_FEEL.md §3 tone guardrails
 * - Client boss cue resolution & customTurns fallback behavior
 * - scripts/narrator-lines.json schema + gen-narrator --dry-run / --new-only validation
 *
 * Run: npx tsx server/src/narrator/__tests__/Wave6C_BossVoiceCues.test.ts
 */

const ROOT = path.resolve(import.meta.dirname, '../../../..');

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

function tickCtx(actPhase = 'ACT3_EXTRACTION', matchRunning = false): NarratorTickContext {
  return {
    actPhase,
    matchRunning,
    fountainPos: (t) => (t === 'crimson' ? { x: -100, z: 0 } : { x: 100, z: 0 }),
    fountainRange: 13.5,
  };
}

// -----------------------------------------------------------------------------
// 1. Cue routing for all 4 World Bosses (grommak, balgorath, skald_vyr, brinemantle)
// -----------------------------------------------------------------------------
{
  const heroes = [
    hero('h1', 'crimson', 'garrik'),
    hero('h2', 'cobalt', 'lyra'),
    hero('bot1', 'cobalt', 'mirella', { isBot: true }),
  ];
  const packets: Array<{ to: string; packet: NarratorCuePacket }> = [];
  const dir = new NarratorDirector(
    () => heroes,
    (to, packet) => packets.push({ to, packet })
  );

  // Grommak preserves legacy 'miniboss_spawn' audio cue and emits snappy 'boss_kill' stinger (without blocking boarding_pass_pickup)
  dir.tick(705, 0, tickCtx('ACT2_TURF_WAR'));
  dir.setActiveBossId('grommak');
  packets.length = 0;
  dir.onMinibossSpawn('grommak');
  assert.equal(packets.length, 2, 'only humans receive Grommak spawn cue');
  assert.ok(packets.every((p) => p.packet.category === 'miniboss_spawn'));
  assert.ok(packets.every((p) => p.packet.bossId === 'grommak'));
  assert.ok(packets.every((p) => p.packet.subtitleOnly === undefined));

  packets.length = 0;
  dir.tick(750, 0, tickCtx('ACT3_EXTRACTION'));
  dir.onBossKill('grommak');
  assert.equal(packets.length, 2, 'Grommak kill emits boss_kill stinger to humans only');
  assert.ok(packets.every((p) => p.packet.category === 'boss_kill' && p.packet.bossId === 'grommak'));
  assert.ok(packets.every((p) => p.packet.subtitleOnly === undefined));
  // Preserve immediate boarding_pass_pickup timing (preserveAnyCooldown: true)
  dir.onBoardingPass('pickup');
  assert.equal(packets.length, 4, 'Grommak boss_kill does not block immediate boarding_pass_pickup');

  // Non-Grommak bosses emit boss_spawn / boss_kill with bossId + subtitleOnly + customTurns fallback
  for (const bossId of ['balgorath', 'skald_vyr', 'brinemantle'] as const satisfies readonly WorldBossId[]) {
    assert.equal(
      WORLD_BOSSES[bossId].usesLegacyGrommakAudio,
      false,
      `${bossId} keeps usesLegacyGrommakAudio: false until audio is baked`
    );

    dir.reset();
    dir.setActiveBossId(bossId);
    dir.tick(705, 0, tickCtx('ACT2_TURF_WAR'));
    assert.equal(dir.isSuppressed('high', 'boss_spawn'), false, 'boss_spawn is a scheduled beat (never suppressed)');

    packets.length = 0;
    dir.onMinibossSpawn(); // uses activeBossId
    assert.equal(packets.length, 2, `${bossId} spawn cue sent to humans only`);
    for (const { packet } of packets) {
      assert.equal(packet.category, 'boss_spawn');
      assert.equal(packet.bossId, bossId);
      assert.equal(packet.priority, 'high');
      assert.equal(packet.scope, 'global');
      assert.equal(packet.subtitleOnly, true);
      assert.deepEqual(packet.customTurns, WORLD_BOSSES[bossId].spawnSubtitleTurns);
      const text = (packet.customTurns ?? []).map((t) => t.text).join(' ');
      assert.ok(!/grommak/i.test(text), `${bossId} spawn customTurns never mention Grommak`);
      assert.ok(text.includes(WORLD_BOSSES[bossId].shortName), `${bossId} spawn customTurns name ${bossId}`);
    }

    packets.length = 0;
    dir.tick(760, 0, tickCtx('ACT3_EXTRACTION'));
    dir.onBossKill(); // uses activeBossId
    assert.equal(packets.length, 2, `${bossId} kill cue sent to humans only`);
    for (const { packet } of packets) {
      assert.equal(packet.category, 'boss_kill');
      assert.equal(packet.bossId, bossId);
      assert.equal(packet.priority, 'high');
      assert.equal(packet.scope, 'global');
      assert.equal(packet.subtitleOnly, true);
      assert.deepEqual(packet.customTurns, WORLD_BOSSES[bossId].killSubtitleTurns);
      const text = (packet.customTurns ?? []).map((t) => t.text).join(' ');
      assert.ok(!/grommak/i.test(text), `${bossId} kill customTurns never mention Grommak`);
      assert.ok(text.includes(WORLD_BOSSES[bossId].shortName), `${bossId} kill customTurns name ${bossId}`);
    }
  }
  assert.equal(WORLD_BOSSES.grommak.usesLegacyGrommakAudio, true);
}

// -----------------------------------------------------------------------------
// 2. scripts/narrator-lines.json schema, 6 new boss cues & STYLE_AND_FEEL §3 guardrails
// -----------------------------------------------------------------------------
{
  const scriptPath = path.join(ROOT, 'scripts', 'narrator-lines.json');
  const script = JSON.parse(readFileSync(scriptPath, 'utf8')) as { cues: NarratorScriptCue[] };
  assert.ok(script.cues.length >= 55, 'at least 55 cues (48 legacy + 7 boss + Wave 11 expansions)');
  assert.equal(new Set(script.cues.map((c) => c.id)).size, script.cues.length, 'all cue IDs unique');

  // Legacy Grommak spawn cues + PRO-18 3-turn showpiece rally + Grommak boss_kill stinger
  const legacyGrommak = script.cues.filter((c) => c.category === 'miniboss_spawn');
  assert.deepEqual(
    legacyGrommak.map((c) => c.id),
    ['miniboss_spawn_01', 'miniboss_spawn_02', 'miniboss_spawn_03']
  );
  const grommakKill = script.cues.filter((c) => c.category === 'boss_kill' && c.bossId === 'grommak');
  assert.equal(grommakKill.length, 1, 'Grommak has 1 snappy boss_kill stinger');
  assert.equal(grommakKill[0].id, 'boss_kill_grommak_01');
  {
    const combined = grommakKill[0].turns.map((t) => `${t.text} ${t.ttsText ?? ''}`).join(' ');
    assert.ok(combined.includes('Grommak'), 'boss_kill_grommak_01 names Grommak');
    assert.ok(!/\bthe Captain\b(?!'s)/i.test(combined), 'boss_kill_grommak_01 never calls Grommak "the Captain"');
    assert.ok(!/\b(he|she|his|her)\b/i.test(combined), 'boss_kill_grommak_01 is gender-neutral');
  }

  // Zero literal "(0,0)" or hardcoded "Twelve minutes:" anywhere in scripts/narrator-lines.json
  for (const cue of script.cues) {
    for (const t of cue.turns) {
      const both = `${t.text} ${t.ttsText ?? ''}`;
      assert.ok(!/\(0,0\)/.test(both), `${cue.id} uses "the Crucible" instead of literal "(0,0)"`);
      assert.ok(!/Twelve minutes:/i.test(both), `${cue.id} has no hardcoded "Twelve minutes:" prefix`);
    }
  }

  // Every category in NARRATOR_CATEGORIES + NARRATOR_BOSS_CATEGORIES is covered
  for (const cat of [...NARRATOR_CATEGORIES, ...NARRATOR_BOSS_CATEGORIES]) {
    assert.ok(script.cues.some((c) => c.category === cat), `category ${cat} exists in script`);
  }

  // All 3 non-Grommak bosses have baseline + PRO-18 showpiece spawn cues and kill cues adhering to tone guardrails
  for (const bossId of ['balgorath', 'skald_vyr', 'brinemantle'] as const) {
    const spawnCues = script.cues.filter((c) => c.category === 'boss_spawn' && c.bossId === bossId);
    const killCues = script.cues.filter((c) => c.category === 'boss_kill' && c.bossId === bossId);
    assert.ok(spawnCues.length >= 2, `${bossId} has baseline + showpiece boss_spawn cues (got ${spawnCues.length})`);
    assert.equal(killCues.length, 1, `${bossId} has 1 boss_kill cue`);
    assert.ok(
      spawnCues.some((c) => c.turns.some((t) => (t.gapMs ?? 140) < 0)),
      `${bossId} spawn cues include a comedic negative cut-in gapMs`
    );

    for (const cue of [...spawnCues, ...killCues]) {
      assert.ok(NARRATOR_BOSS_IDS.includes(cue.bossId!), `valid bossId ${cue.bossId}`);
      assert.ok(cue.turns.length === 2 || cue.turns.length === 3, `${cue.id} has 2-3 turns`);
      assert.ok(cue.turns.some((t) => t.speaker === 'straight') && cue.turns.some((t) => t.speaker === 'chaos'), `${cue.id} uses both Alistair and Cecil`);
      const combined = cue.turns.map((t) => `${t.text} ${t.ttsText ?? ''}`).join(' ');
      assert.ok(!/grommak/i.test(combined), `${cue.id} never mentions Grommak`);
      assert.ok(!/\bthe Captain\b(?!'s)/i.test(combined), `${cue.id} never calls Grommak "the Captain"`);
      assert.ok(!/\b(he|she|his|her)\b/i.test(combined), `${cue.id} uses strictly gender-neutral pronouns`);
      assert.ok(combined.includes(WORLD_BOSSES[bossId].shortName), `${cue.id} names ${WORLD_BOSSES[bossId].shortName}`);
      for (const t of cue.turns) {
        assert.ok(!/[*_]/.test(t.text), `${cue.id} has no markdown formatting`);
      }
    }
  }
}

// -----------------------------------------------------------------------------
// 3. Client boss cue resolution & customTurns fallback vs voiced manifest cues
// -----------------------------------------------------------------------------
{
  const manifestPath = path.join(ROOT, 'client', 'public', 'audio', 'narrator', 'manifest.json');
  const shippedManifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as NarratorManifest;
  assert.ok(shippedManifest.cues.length >= 55, 'shipped manifest includes at least all 55 baseline cues');

  // Deferred TTS bake: all 4 bosses have truthful subtitle-only boss_kill entries (and 3 non-Grommak boss_spawn),
  // with audioFile: '' so NarratorManager cleanly falls back to subtitle-only without 404s.
  assert.equal(resolveBossNarratorCues(shippedManifest.cues, 'boss_kill', 'grommak', false).length, 1);
  assert.deepEqual(resolveBossNarratorCues(shippedManifest.cues, 'boss_kill', 'grommak', true), []);
  for (const bossId of ['balgorath', 'skald_vyr', 'brinemantle'] as const) {
    assert.ok(resolveBossNarratorCues(shippedManifest.cues, 'boss_spawn', bossId, false).length >= 2);
    assert.equal(resolveBossNarratorCues(shippedManifest.cues, 'boss_kill', bossId, false).length, 1);
    assert.deepEqual(resolveBossNarratorCues(shippedManifest.cues, 'boss_spawn', bossId, true), []);
    assert.deepEqual(resolveBossNarratorCues(shippedManifest.cues, 'boss_kill', bossId, true), []);
  }

  // Synthetic manifest with baked audio for Balgorath spawn + unvoiced estimate for Skald-Vyr
  const nonBossCues = shippedManifest.cues.filter((c) => c.category !== 'boss_spawn' && c.category !== 'boss_kill');
  const syntheticCues: CompiledNarratorCue[] = [
    ...nonBossCues,
    {
      id: 'boss_spawn_balgorath_01',
      category: 'boss_spawn',
      priority: 'high',
      bossId: 'balgorath',
      turns: [
        { turnIndex: 0, speaker: 'straight', text: 'Balgorath arrives.', audioFile: 'bal_0.mp3', durationMs: 2000, gapMs: 140, hash: 'a' },
        { turnIndex: 1, speaker: 'chaos', text: 'Watch the magma!', audioFile: 'bal_1.mp3', durationMs: 2000, gapMs: -120, hash: 'b' },
      ],
      totalDurationMs: 3880,
    },
    {
      id: 'boss_spawn_skald_vyr_01',
      category: 'boss_spawn',
      priority: 'high',
      bossId: 'skald_vyr',
      turns: [
        { turnIndex: 0, speaker: 'straight', text: 'Skald-Vyr arrives.', audioFile: '', durationMs: 2000, gapMs: 140, hash: 'c' },
      ],
      totalDurationMs: 2000,
    },
  ];

  const balVoiced = resolveBossNarratorCues(syntheticCues, 'boss_spawn', 'balgorath', true);
  assert.equal(balVoiced.length, 1);
  assert.equal(balVoiced[0].id, 'boss_spawn_balgorath_01');
  assert.equal(hasVoicedNarratorAudio(balVoiced[0]), true);

  // Strict bossId isolation: Skald-Vyr unvoiced cue is NOT returned as voiced and never borrows Balgorath's cue
  assert.deepEqual(resolveBossNarratorCues(syntheticCues, 'boss_spawn', 'skald_vyr', true), []);
  assert.deepEqual(resolveBossNarratorCues(syntheticCues, 'boss_spawn', 'brinemantle', true), []);
  assert.equal(resolveBossNarratorCues(syntheticCues, 'boss_spawn', 'skald_vyr', false).length, 1);
}

// -----------------------------------------------------------------------------
// 4. gen-narrator --dry-run and --dry-run --new-only CLI validation
// -----------------------------------------------------------------------------
{
  const scriptCount = (
    JSON.parse(readFileSync(path.join(ROOT, 'scripts', 'narrator-lines.json'), 'utf8')) as {
      cues: NarratorScriptCue[];
    }
  ).cues;
  const totalTurns = scriptCount.reduce((n, c) => n + c.turns.length, 0);
  const fullDryRun = execFileSync('npx', ['tsx', 'scripts/gen-narrator.ts', '--dry-run'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.ok(
    fullDryRun.includes(`${scriptCount.length} cues, ${totalTurns} turns`),
    `dry-run validates all ${scriptCount.length} cues / ${totalTurns} turns`
  );
  for (const id of [
    'boss_kill_grommak_01',
    'boss_spawn_balgorath_01',
    'boss_kill_balgorath_01',
    'boss_spawn_skald_vyr_01',
    'boss_kill_skald_vyr_01',
    'boss_spawn_brinemantle_01',
    'boss_kill_brinemantle_01',
  ]) {
    assert.ok(fullDryRun.includes(`${id}#0`), `dry-run lists ${id}#0`);
    assert.ok(fullDryRun.includes(`${id}#1`), `dry-run lists ${id}#1`);
  }

  const newOnlyDryRun = execFileSync('npx', ['tsx', 'scripts/gen-narrator.ts', '--dry-run', '--new-only'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  const generateLines = newOnlyDryRun.split('\n').filter((l) => l.trimStart().startsWith('GENERATE'));
  assert.ok(generateLines.length >= 25, '--new-only targets at least the 25 deferred TTS turns');
}

console.log('Wave6C_BossVoiceCues tests passed');
