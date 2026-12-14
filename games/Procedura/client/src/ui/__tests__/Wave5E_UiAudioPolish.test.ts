import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HERO_ROSTER } from '../../../../shared/heroData.js';
import { SKILL_TREES, type SkillNodeDef } from '../../../../shared/skillTrees.js';
import { isForwardUpgradeShopTile } from '../../../../shared/shopCatalog.js';
import type { DeckThemeId, PlayableBiome } from '../../../../shared/protocol.js';
import { SPEECH_ARBITER_CONFIG, SpeechArbiter } from '../../audio/SpeechArbiter.js';
import {
  VoiceSystem,
  mapVoiceSpeechPriority,
  type VoiceTrigger,
} from '../../audio/VoiceSystem.js';
import { SoundEffects } from '../../audio/SoundEffects.js';
import {
  HERO_SKILL_CREST,
  KEYSTONE_ICON_KEYS,
  MINOR_ICON_KEYS,
  hasSkillIcon,
  skillIcon,
} from '../SkillTreeIcons.js';
import { REALM_LANDMARKS } from '../DeckVoteOverlay.js';
import { getDeckBiomePalette } from '../TilePlacementOverlay.js';
import { getSkillSlotInfo } from '../TalentEvolutionHelper.js';
import { VICTORIAN_PORTRAIT_FRAME_CLASS } from '../PortraitCache.js';

// 1. Q12: Exactly 24 unique keystone SVGs (3 per hero) + <=18 minor glyphs; all 144 nodes resolve
assert.equal(KEYSTONE_ICON_KEYS.length, 24, 'Expected exactly 24 unique keystone SVGs');
assert.ok(MINOR_ICON_KEYS.length <= 18, `Minor glyphs (${MINOR_ICON_KEYS.length}) must be <= 18`);

for (const [heroId, crestKey] of Object.entries(HERO_SKILL_CREST)) {
  assert.ok(
    KEYSTONE_ICON_KEYS.includes(crestKey),
    `HERO_SKILL_CREST.${heroId} (${crestKey}) must be one of the 24 keystone SVGs`
  );
}

let nodeCount = 0;
for (const [heroId, tree] of Object.entries(SKILL_TREES)) {
  for (const path of tree.paths) {
    for (const node of path.nodes) {
      nodeCount += 1;
      assert.ok(hasSkillIcon(node.icon), `Missing icon key ${node.icon} on ${node.id}`);
      const svg = skillIcon(node.icon, node.id);
      assert.ok(svg.includes('<svg') && svg.includes('</svg>'), `Invalid SVG for ${heroId}:${node.id}`);
    }
  }
}
assert.equal(nodeCount, 144, 'Expected all 144 skill tree nodes across 8 heroes');

// Verify Heroes 6-8 signature Lv 6 + both Lv 9 capstones resolve to 9 distinct keystone SVGs
const laterHeroKeystones = [
  'sneaksworth_A4k',
  'sneaksworth_A6k',
  'sneaksworth_B6k',
  'barnaby_B4k',
  'barnaby_A6k',
  'barnaby_B6k',
  'reginald_A4k',
  'reginald_A6k',
  'reginald_B6k',
];
const laterHeroSvgs = new Set(
  laterHeroKeystones.map((id) => {
    const hero = id.split('_')[0] as keyof typeof SKILL_TREES;
    const node = SKILL_TREES[hero].paths.flatMap((p) => p.nodes).find((n) => n.id === id)!;
    return skillIcon(node.icon, node.id);
  })
);
assert.equal(laterHeroSvgs.size, 9, 'Heroes 6-8 must render 9 distinct keystone SVGs');

// 2. DeckVoteOverlay: All 4 active decks have dedicated banner paths
const expectedBanners: Record<DeckThemeId, string> = {
  emerald_weald: '/landmarks/moonwell_cloister.webp',
  ironpeak_delve: '/landmarks/barrow_iron_kings.webp',
  frostpeak_spire: '/landmarks/frostpeak_spire.webp',
  sunken_empire: '/landmarks/sunken_empire.webp',
};
assert.equal(Object.keys(REALM_LANDMARKS).length, 4);
for (const [deckId, bannerPath] of Object.entries(expectedBanners)) {
  assert.equal(
    REALM_LANDMARKS[deckId as DeckThemeId].imagePath,
    bannerPath,
    `Deck ${deckId} banner mismatch`
  );
}
assert.equal(new Set(Object.values(REALM_LANDMARKS).map((l) => l.imagePath)).size, 4);

// 3. TilePlacementOverlay: Distinct deck palettes across all 4 decks
const deckIds: DeckThemeId[] = ['emerald_weald', 'ironpeak_delve', 'frostpeak_spire', 'sunken_empire'];
const biomes: PlayableBiome[] = ['whispering_forest', 'mossy_cavern', 'ruined_market', 'sunken_courtyard'];
for (const b of biomes) {
  const fills = new Set(deckIds.map((d) => getDeckBiomePalette(d, b).fill));
  assert.equal(fills.size, 4, `All 4 decks should have distinct fill colors for biome ${b}`);
}

// 4. ShopPanel forward upgrade shop capability (including Sunken Empire's gilt_exchequer)
assert.equal(
  isForwardUpgradeShopTile({
    tier: 'landmark',
    midGameDynamic: 'champion_bounty',
    lateGameDynamic: 'gilt_exchequer',
  }),
  true
);
assert.equal(
  isForwardUpgradeShopTile({
    tier: 'landmark',
    midGameDynamic: 'sanctum_wellspring',
    lateGameDynamic: 'abyssal_wardstone',
  }),
  false
);

// 5. C-37: SpeechArbiter ttlMs.high is 2500ms
assert.equal(SPEECH_ARBITER_CONFIG.ttlMs.high, 2500);

// 6. VoiceSystem: ability_w trigger, mapVoiceSpeechPriority, and zero-zero extraction callouts
const wTrigger: VoiceTrigger = 'ability_w';
assert.equal(mapVoiceSpeechPriority(wTrigger, 'med').priority, 'normal');
assert.equal(mapVoiceSpeechPriority(wTrigger, 'high').priority, 'high');
assert.equal(mapVoiceSpeechPriority(wTrigger, 'low').priority, 'low');

const voice = VoiceSystem.getInstance();
const arbiter = new SpeechArbiter();
voice.setArbiter(arbiter);
SoundEffects.voiceEnabled = true;

const seenLines: Array<{ heroId: string; line: string }> = [];
voice.setOnCallout((p) => seenLines.push({ heroId: p.heroId, line: p.line }));

// Force deterministic Math.random = 0 so ability_w probabilistic filter always passes in test
const origRandom = Math.random;
Math.random = () => 0;
try {
  voice.speak('garrik', wTrigger, 'high');
  assert.equal(seenLines.length, 1, 'ability_w should trigger a hero callout');
  arbiter.stopAll();

  for (const heroId of ['garrik', 'vaelen', 'lyra'] as const) {
    (voice as unknown as { lastCategorySpeakAt: Map<string, number> }).lastCategorySpeakAt.clear();
    seenLines.length = 0;
    voice.speak(heroId, 'extraction_start', 'high');
    assert.equal(seenLines.length, 1, `extraction_start should emit for ${heroId}`);
    assert.ok(
      seenLines[0].line.includes('zero-zero'),
      `${heroId} extraction_start should say zero-zero (got: ${seenLines[0].line})`
    );
    assert.ok(
      !/fountain/i.test(seenLines[0].line),
      `${heroId} extraction_start must not reference Fountain`
    );
    arbiter.stopAll();
  }
} finally {
  Math.random = origRandom;
}

// 7. TalentEvolutionHelper: abilities.e is optional for 4-slot heroes
const garrikNode: SkillNodeDef = SKILL_TREES.garrik.paths[0].nodes[1];
const garrikInfo = getSkillSlotInfo(
  'garrik',
  garrikNode,
  HERO_ROSTER.garrik.abilities,
  HERO_ROSTER.garrik.passiveName
);
assert.equal(garrikInfo.slot, 'q');

const fourSlotNoEInfo = getSkillSlotInfo(
  'sneaksworth',
  SKILL_TREES.sneaksworth.paths[0].nodes[2],
  {
    lmb: HERO_ROSTER.sneaksworth.abilities.lmb,
    q: HERO_ROSTER.sneaksworth.abilities.q,
    w: HERO_ROSTER.sneaksworth.abilities.w,
    r: HERO_ROSTER.sneaksworth.abilities.r,
  },
  HERO_ROSTER.sneaksworth.passiveName
);
assert.equal(fourSlotNoEInfo.slot, 'w');

// 8. C-27, C-32, C-36, C-35 CSS/HTML/Script sanity assertions
const css = readFileSync(new URL('../../styles/design-system.css', import.meta.url), 'utf8');
assert.ok(css.includes(`.${VICTORIAN_PORTRAIT_FRAME_CLASS}`), 'Shared .victorian-portrait-frame class exists');
assert.ok(css.includes('--crimson: #D93829'), 'Crimson token updated to #D93829');
assert.ok(css.includes('--cobalt: #2B7CE9'), 'Cobalt token #2B7CE9 defined');
const shopKeyframesMatch = css.match(/@keyframes\s+shopPanelIn\s*\{[\s\S]*?\n\}/);
assert.ok(shopKeyframesMatch && !/opacity\s*:\s*0/.test(shopKeyframesMatch[0]), 'shopPanelIn must not use opacity: 0');
assert.ok(
  /body\.is-hero-dead\s+#floating-combat-layer\s*\{[^}]*opacity:\s*0\s*;/.test(css),
  'Floating combat text fades out cleanly to opacity: 0 while dead'
);

const genNarrator = readFileSync(new URL('../../../../scripts/gen-narrator.ts', import.meta.url), 'utf8');
assert.ok(genNarrator.includes('-45dB') && genNarrator.includes('0.18'));
assert.ok(genNarrator.includes('equalizer=f=3200:t=q:w=1.2:g=2.0'));
assert.ok(genNarrator.includes('loudnorm=I=-16:TP=-1.5:LRA=9'));
assert.ok(genNarrator.includes("'128k'"));
assert.ok(!genNarrator.includes('adelay=25'));
assert.ok(!genNarrator.includes('-14.5') && !genNarrator.includes('-17.5'));

const narratorLines = readFileSync(new URL('../../../../scripts/narrator-lines.json', import.meta.url), 'utf8');
assert.ok(narratorLines.includes('fifteen minutes'));
assert.ok(narratorLines.includes('Twenty-five seconds'));
assert.ok(narratorLines.includes('The Crucible awakens—Grommak arrives'));
assert.ok(narratorLines.includes('the Crucible'));
assert.ok(!narratorLines.includes('(0,0)'));
assert.ok(!narratorLines.includes('Twelve minutes:'));
assert.ok(!narratorLines.includes('twelve minutes'));
assert.ok(!narratorLines.includes('Seven minutes:'));

console.log('Wave5E_UiAudioPolish: ok');
