import assert from 'node:assert/strict';
import {
  HERO_VOICE_PROFILES,
  VoiceCategory,
  VoiceSystem,
} from '../VoiceSystem.js';
import { SpeechArbiter } from '../SpeechArbiter.js';
import { SoundEffects } from '../SoundEffects.js';

// 1. Mirella (Princess Brrr-gitta) is a 4-slot hero: must NOT have dead ability_e lines
const mirella = HERO_VOICE_PROFILES.mirella;
assert.ok(mirella, 'mirella voice profile must exist');
assert.equal(
  mirella.lines.ability_e,
  undefined,
  'mirella must not define unused ability_e voice lines'
);

// 2. All active categories have non-empty, deadpan hypothermic royal lines
const expectedCategories: VoiceCategory[] = [
  'ability_q',
  'ability_w',
  'ability_r',
  'low_hp',
  'heavy_hit',
  'kill_streak',
  'chest_spawn',
  'chest_locked',
  'chest_unlocked',
  'tile_placed',
  'fog_enter',
  'fog_cleared',
  'frontier_fog',
  'level_up',
  'boss_spawn',
  'extraction_start',
];

const allMirellaLines: string[] = [];
for (const cat of expectedCategories) {
  const entries = mirella.lines[cat];
  assert.ok(
    Array.isArray(entries) && entries.length > 0,
    `mirella should have at least one line for ${cat}`
  );
  for (const line of entries) {
    assert.ok(line.trim().length > 0, `mirella ${cat} line must be non-empty`);
    allMirellaLines.push(line);
  }
}

// 3. No generic serious Ice Queen clichés remain
const bannedCliches = [
  /frost claims you/i,
  /perish in the squall/i,
  /winter descends/i,
  /aegis failing/i,
  /power crystallizes/i,
  /cold steel stings/i,
];
for (const line of allMirellaLines) {
  for (const pattern of bannedCliches) {
    assert.ok(
      !pattern.test(line),
      `mirella voice line must not contain banned Ice Queen cliché (${pattern}): "${line}"`
    );
  }
}

// 4. Extraction callout references zero-zero and never Fountain
for (const line of mirella.lines.extraction_start ?? []) {
  assert.ok(line.includes('zero-zero'), `mirella extraction_start must reference zero-zero: "${line}"`);
  assert.ok(!/fountain/i.test(line), `mirella extraction_start must not reference Fountain: "${line}"`);
}

// 5. VoiceSystem runtime dispatch for mirella
const voice = VoiceSystem.getInstance();
const arbiter = new SpeechArbiter();
voice.setArbiter(arbiter);
SoundEffects.voiceEnabled = true;

const emitted: Array<{ heroId: string; line: string }> = [];
voice.setOnCallout((p) => emitted.push({ heroId: p.heroId, line: p.line }));

const origRandom = Math.random;
Math.random = () => 0;
try {
  // Unused ability_e emits nothing
  (voice as unknown as { lastCategorySpeakAt: Map<string, number> }).lastCategorySpeakAt.clear();
  emitted.length = 0;
  voice.speak('mirella', 'ability_e', 'high');
  assert.equal(emitted.length, 0, 'mirella ability_e should not emit a callout');

  // Active ability & event triggers emit mirella lines
  for (const cat of ['ability_q', 'ability_w', 'ability_r', 'kill_streak', 'extraction_start'] as const) {
    (voice as unknown as { lastCategorySpeakAt: Map<string, number> }).lastCategorySpeakAt.clear();
    emitted.length = 0;
    voice.speak('mirella', cat, 'high');
    assert.equal(emitted.length, 1, `mirella ${cat} should emit a callout`);
    assert.equal(emitted[0].heroId, 'mirella');
    arbiter.stopAll();
  }
} finally {
  Math.random = origRandom;
}

// 6. Procedural frost SFX hooks exist and run safely in headless Node
assert.doesNotThrow(() => {
  SoundEffects.playAttack('mirella');
  SoundEffects.playAbility('mirella', 'q');
  SoundEffects.playAbility('mirella', 'w');
  SoundEffects.playAbility('mirella', 'r');
  SoundEffects.playFrostFreezeCrack();
  SoundEffects.playGlacialPillarRise();
  SoundEffects.playBlizzardWind();
  SoundEffects.playFrostShatter();
  SoundEffects.playSelfChillShiver();
});

console.log('MirellaVoiceAndAudio.test.ts: all assertions passed');
