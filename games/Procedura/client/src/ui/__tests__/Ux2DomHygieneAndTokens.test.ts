import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { PlayerState, WorldSnapshot } from '../../../../shared/protocol.js';
import {
  DirtySignatureGuard,
  buildEventCardsDockSignature,
  buildFinalScoreboardSignature,
  buildLobbyPartySlotsSignature,
} from '../domHygiene.js';

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    id: 'p1',
    name: 'Barney',
    heroClass: 'garrik',
    team: 'crimson',
    slotIndex: 0,
    isBot: false,
    connected: true,
    ready: false,
    x: 0,
    z: 0,
    aimAngle: 0,
    vx: 0,
    vz: 0,
    animState: 'idle',
    isPlacingTile: false,
    hp: 300,
    maxHp: 300,
    armorStacks: 0,
    selfBurnStacks: 0,
    selfBurnTimer: 0,
    rehealTimer: 0,
    selfChillTimer: 0,
    shieldHp: 0,
    shieldMaxHp: 0,
    shieldTimer: 0,
    rootTimer: 0,
    hiccupStacks: 0,
    hiccupDecayTimer: 0,
    hiccupVulnerableTimer: 0,
    wardImmortalTimer: 0,
    armorShredTimer: 0,
    armorShredPct: 0,
    grievousBurnTimer: 0,
    level: 4,
    xp: 40,
    xpToNext: 120,
    gold: 80,
    bankedScore: 100,
    kills: 2,
    deaths: 1,
    hasBounty: false,
    hasBoardingPass: false,
    moveSpeed: 9,
    attackDamage: 34,
    respawnTimer: 0,
    cooldowns: { lmb: 0, q: 0, w: 0, e: 0, r: 0 },
    activeBuffs: { speed: 0, damage: 0, shield: 0, chilled: 0, burning: 0 },
    skillNodes: [],
    skillPoints: 0,
    skillTimers: {},
    skillStacks: {},
    upgrades: { damageTier: 0, maxHpTier: 0, speedTier: 0 },
    cards: [],
    pendingDraft: null,
    extracted: false,
    extractionOrder: 0,
    currentKillStreak: 0,
    relicId: 'none',
    score: {
      mobKills: 8,
      killStreakBest: 2,
      spawnerKills: 2,
      farmingScore: 220,
      tilesExplored: 5,
      levelsGained: 3,
      minibossDamage: 400,
      minibossKillBonus: 0,
      bossHunterScore: 120,
      sabotagePlays: 1,
      sabotagedCount: 0,
      sabotageScore: 75,
      extractionBonus: 0,
      totalScore: 415,
    },
    ...overrides,
  };
}

function makeGameoverSnapshot(players: PlayerState[]): WorldSnapshot {
  return {
    roomCode: 'UX02',
    phase: 'gameover',
    countdownSeconds: 0,
    matchElapsedSeconds: 900,
    maxMapTiles: 17,
    lockedDeckId: 'emerald_weald',
    lockedDeckName: 'Emerald Weald',
    activeBossId: 'grommak',
    deckRemainingCount: 4,
    deckTotalCount: 18,
    players,
    teamRoster: players.map((p) => ({
      id: p.id,
      name: p.name,
      team: p.team,
      heroClass: p.heroClass,
      isBot: p.isBot,
      level: p.level,
      kills: p.kills,
      deaths: p.deaths,
      respawnTimer: p.respawnTimer,
      extracted: p.extracted,
    })),
    matchState: {
      phase: 'GAME_OVER',
      elapsedSec: 900,
      tileCap: 17,
      fastMatch: false,
      winnerTeam: 'crimson',
      winReason: 'score_timeout',
      activeBossId: 'grommak',
      teams: {
        crimson: { id: 'crimson', name: 'Crimson', color: '#D93829', score: 920, tilesOwned: 6, kills: 5, goldEarned: 600 },
        cobalt: { id: 'cobalt', name: 'Cobalt', color: '#2B7CE9', score: 740, tilesOwned: 4, kills: 3, goldEarned: 520 },
      },
      spineGates: {
        drawbridgeLowered: true,
        drawbridgeDropProgress: 1,
        bossTransitionUnlocked: true,
        zeppelinUnlocked: true,
        btBossDamageByTeam: { crimson: 500, cobalt: 300 },
        btBossAdvantageTeam: 'crimson',
      },
      activeObjective: null,
      nextObjectiveSec: 0,
      nextPatrolSec: 0,
      miniboss: {
        spawned: true,
        defeated: true,
        bossId: 'grommak',
        worldBossId: 'grommak',
        name: 'Grommak',
        title: 'Ironhide',
        hp: 0,
        maxHp: 3000,
        x: 0,
        z: 0,
      },
      boardingPass: { carrierId: null, pos: null },
      zeppelin: { active: false, channelingHeroId: null, channelingTeam: null, progress: 0, duration: 5 },
      aceRumors: [],
    },
    superlatives: [
      {
        id: 'farmer',
        title: 'Master Harvester',
        heroId: 'p1',
        heroName: 'Barney',
        valueText: '220 pts',
        subtitle: 'Cleared the most spawners',
        accentColor: '#4ade80',
      },
    ],
  } as unknown as WorldSnapshot;
}

// ---------------------------------------------------------------------------
// 1. DirtySignatureGuard + 20Hz DOM Hygiene: Event Cards Dock
// ---------------------------------------------------------------------------
{
  const guard = new DirtySignatureGuard();
  let domBuilds = 0;

  // Initial empty hand commits once, then steady empty ticks skip
  for (let tick = 0; tick < 20; tick++) {
    if (guard.shouldRender(buildEventCardsDockSignature([]))) domBuilds++;
  }
  assert.equal(domBuilds, 1, 'Empty Event Cards Dock should commit once and skip steady 20Hz ticks');

  const cardA: PlayerState['cards'][number] = {
    id: 'c1',
    kind: 'ambush',
    name: 'Fog Snare',
    subtitle: 'Sabotage',
    description: 'Slows rivals on target tile.',
    accentColor: '#c026d3',
  };
  const cardB: PlayerState['cards'][number] = {
    id: 'c2',
    kind: 'second_wind',
    name: 'Gilded Tonic',
    subtitle: 'Boon',
    description: 'Restores health instantly.',
    accentColor: '#d4a857',
  };

  for (let tick = 0; tick < 20; tick++) {
    if (guard.shouldRender(buildEventCardsDockSignature([cardA, cardB]))) domBuilds++;
  }
  assert.equal(domBuilds, 2, 'Steady 2-card hand should rebuild once across 20 snapshots');

  // Reordering cards changes key badges [G]/[H] and must rebuild
  assert.equal(guard.shouldRender(buildEventCardsDockSignature([cardB, cardA])), true);

  // Removing a card must rebuild
  assert.equal(guard.shouldRender(buildEventCardsDockSignature([cardB])), true);

  // Reset allows re-rendering the same signature on next match
  guard.reset();
  assert.equal(guard.shouldRender(buildEventCardsDockSignature([cardB])), true);
}

// ---------------------------------------------------------------------------
// 2. 20Hz DOM Hygiene: Lobby Party Slots
// ---------------------------------------------------------------------------
{
  const guard = new DirtySignatureGuard();
  const p1 = makePlayer({ id: 'p1', slotIndex: 0, name: 'Barney', team: 'crimson', heroClass: 'garrik', ready: false });
  const p2 = makePlayer({ id: 'p2', slotIndex: 2, name: 'Mirella', team: 'cobalt', heroClass: 'mirella', ready: false });

  let slotBuilds = 0;
  for (let tick = 0; tick < 40; tick++) {
    // Non-lobby fields like x/z/hp changing must NOT rebuild lobby slots
    const movingP1 = { ...p1, x: tick * 2, hp: 300 - tick };
    if (guard.shouldRender(buildLobbyPartySlotsSignature([movingP1, p2], 'p1'))) slotBuilds++;
  }
  assert.equal(slotBuilds, 1, 'Unchanged Lobby Party Slots should rebuild once across 40 snapshots');

  // Ready state toggle must trigger rebuild
  assert.equal(
    guard.shouldRender(buildLobbyPartySlotsSignature([{ ...p1, ready: true }, p2], 'p1')),
    true
  );
  // Hero class switch must trigger rebuild
  assert.equal(
    guard.shouldRender(buildLobbyPartySlotsSignature([{ ...p1, ready: true, heroClass: 'vaelen' }, p2], 'p1')),
    true
  );
  // Team switch must trigger rebuild
  assert.equal(
    guard.shouldRender(buildLobbyPartySlotsSignature([{ ...p1, ready: true, heroClass: 'vaelen', team: 'cobalt' }, p2], 'p1')),
    true
  );
  // Player leave must trigger rebuild
  assert.equal(
    guard.shouldRender(buildLobbyPartySlotsSignature([{ ...p1, ready: true, heroClass: 'vaelen', team: 'cobalt' }], 'p1')),
    true
  );
}

// ---------------------------------------------------------------------------
// 3. 20Hz DOM Hygiene: Final Scoreboard
// ---------------------------------------------------------------------------
{
  const guard = new DirtySignatureGuard();
  const p1 = makePlayer({ id: 'p1', slotIndex: 0 });
  const p2 = makePlayer({
    id: 'p2',
    slotIndex: 2,
    name: 'Mirella',
    team: 'cobalt',
    heroClass: 'mirella',
    extracted: true,
    extractionOrder: 1,
  });

  let sbBuilds = 0;
  for (let tick = 0; tick < 40; tick++) {
    const snap = makeGameoverSnapshot([p1, p2]);
    snap.matchElapsedSeconds = 900 + tick;
    if (guard.shouldRender(buildFinalScoreboardSignature(snap, 'p1'))) sbBuilds++;
  }
  assert.equal(sbBuilds, 1, 'Unchanged Final Scoreboard should rebuild once across 40 snapshots');

  // Score change must trigger rebuild
  const updatedP1 = { ...p1, score: { ...p1.score, totalScore: p1.score.totalScore + 50 } };
  assert.equal(
    guard.shouldRender(buildFinalScoreboardSignature(makeGameoverSnapshot([updatedP1, p2]), 'p1')),
    true
  );

  // Winner change must trigger rebuild
  const cobaltWinSnap = makeGameoverSnapshot([updatedP1, p2]);
  cobaltWinSnap.matchState!.winnerTeam = 'cobalt';
  assert.equal(guard.shouldRender(buildFinalScoreboardSignature(cobaltWinSnap, 'p1')), true);
}

// ---------------------------------------------------------------------------
// 4. Unified #120E0A Palette, Z-Index Layer Contract, Reduced Motion & Auth Branding
// ---------------------------------------------------------------------------
{
  const designCss = readFileSync(new URL('../../styles/design-system.css', import.meta.url), 'utf8');
  const narratorCss = readFileSync(new URL('../../styles/narrator.css', import.meta.url), 'utf8');
  const bannerTs = readFileSync(new URL('../PlaceArrivalBanner.ts', import.meta.url), 'utf8');
  const authTs = readFileSync(new URL('../../../../server/src/auth.ts', import.meta.url), 'utf8');

  // Canonical #120E0A tokens + no Crowns of the Abyss branding
  assert.ok(designCss.includes('--bg-soot: #120E0A'), 'design-system.css defines --bg-soot: #120E0A');
  assert.ok(designCss.includes('--bg-obsidian: #120E0A'), 'design-system.css unifies --bg-obsidian onto #120E0A');
  assert.ok(!/CROWNS OF THE ABYSS/i.test(designCss), 'design-system.css has no CROWNS OF THE ABYSS branding');

  // Z-index layer contract: --z-world-fx < --z-hud < --z-modal < --z-tooltip < --z-toast
  const readZToken = (name: string): number => {
    const m = designCss.match(new RegExp(`${name}:\\s*(\\d+)\\s*;`));
    assert.ok(m, `Expected :root token ${name}`);
    return Number(m[1]);
  };
  const zWorldFx = readZToken('--z-world-fx');
  const zHud = readZToken('--z-hud');
  const zModal = readZToken('--z-modal');
  const zTooltip = readZToken('--z-tooltip');
  const zToast = readZToken('--z-toast');
  assert.ok(
    zWorldFx < zHud && zHud < zModal && zModal < zTooltip && zTooltip < zToast,
    `Expected --z-world-fx(${zWorldFx}) < --z-hud(${zHud}) < --z-modal(${zModal}) < --z-tooltip(${zTooltip}) < --z-toast(${zToast})`
  );

  // #hud-overlay must not trap children in a z-index: 25 stacking context
  const hudOverlayRule = designCss.match(/#hud-overlay\s*\{[\s\S]*?\n\}/);
  assert.ok(hudOverlayRule, '#hud-overlay rule found');
  assert.ok(
    /position:\s*absolute\s*;/.test(hudOverlayRule[0]) && /z-index:\s*auto\s*;/.test(hudOverlayRule[0]),
    '#hud-overlay must use position: absolute and z-index: auto to avoid stacking-context trap'
  );

  // World FX layers strictly use --z-world-fx
  const vignetteRule = designCss.match(/#damage-vignette\s*\{[\s\S]*?\n\}/);
  const floatRule = designCss.match(/#floating-combat-layer\s*\{[\s\S]*?\n\}/);
  assert.ok(vignetteRule && vignetteRule[0].includes('var(--z-world-fx)'), '#damage-vignette uses --z-world-fx');
  assert.ok(floatRule && floatRule[0].includes('var(--z-world-fx)'), '#floating-combat-layer uses --z-world-fx');

  // Modals & utility drawer strictly use --z-modal
  assert.ok(/\.side-modal\.shop-panel\s*\{[\s\S]*?var\(--z-modal\)/.test(designCss), '#shop-panel uses --z-modal');
  assert.ok(/\.skill-panel\s*\{[\s\S]*?var\(--z-modal\)/.test(designCss), '#skill-panel uses --z-modal');
  assert.ok(/\.death-overlay\s*\{[\s\S]*?var\(--z-modal\)/.test(designCss), '#death-overlay uses --z-modal');
  assert.ok(/\.hud-utility-drawer\s*\{[\s\S]*?var\(--z-modal\)/.test(designCss), '.hud-utility-drawer uses --z-modal');

  // Modal entrances must remain transform-only (zero opacity: 0)
  for (const kf of ['shopPanelIn', 'skillPanelIn', 'deathCardIn']) {
    const m = designCss.match(new RegExp(`@keyframes\\s+${kf}\\s*\\{[\\s\\S]*?\\n\\}`));
    assert.ok(m && !/opacity\s*:\s*0/.test(m[0]), `${kf} must not animate from opacity: 0`);
  }

  // Narrator CSS: warm soot-slate palette, canonical z-index tokens, reduced motion
  assert.ok(narratorCss.includes('var(--z-hud'), 'narrator.css uses --z-hud for in-match toast');
  assert.ok(narratorCss.includes('var(--z-toast'), 'narrator.css uses --z-toast for gameover toast');
  assert.ok(!narratorCss.includes('rgba(27, 30, 38'), 'narrator.css removes cool blue-slate background');
  assert.ok(/@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(narratorCss), 'narrator.css defines reduced motion');

  // Design system CSS: reduced motion
  assert.ok(
    /@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(designCss),
    'design-system.css defines reduced motion'
  );

  // PlaceArrivalBanner.ts: fixes nonexistent --font-body to --font-ui
  assert.ok(!bannerTs.includes('--font-body'), 'PlaceArrivalBanner.ts must not reference nonexistent --font-body');
  assert.ok(bannerTs.includes('var(--font-ui'), 'PlaceArrivalBanner.ts uses canonical --font-ui');

  // server/src/auth.ts: Legends of Procedura branding & #120E0A palette
  assert.ok(!/CROWNS OF THE ABYSS/i.test(authTs), 'server/src/auth.ts removes CROWNS OF THE ABYSS branding');
  assert.ok(authTs.includes('Legends of Procedura'), 'server/src/auth.ts uses Legends of Procedura title');
  assert.ok(authTs.includes('LEGENDS OF PROCEDURA'), 'server/src/auth.ts uses LEGENDS OF PROCEDURA heading');
  assert.ok(authTs.includes('#120E0A'), 'server/src/auth.ts uses canonical #120E0A soot-slate palette');
  assert.ok(!authTs.includes('#09080f'), 'server/src/auth.ts removes legacy #09080f background');
}

console.log('ALL UX-2 DESIGN SYSTEM, Z-INDEX & 20HZ DOM HYGIENE TESTS PASSED');
