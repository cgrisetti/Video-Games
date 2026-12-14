import assert from 'node:assert/strict';
import {
  createFowGrid,
  encodeFowMask,
  fowCellIndex,
  worldToFowCell,
} from '../../../../shared/fow.js';
import type { PlayerState, WorldSnapshot } from '../../../../shared/protocol.js';
import { MinimapWidget } from '../MinimapWidget.js';
import { loadMetaProfile, recordMatchPayout } from '../MetaProgressionStore.js';

function makePlayer(overrides: Partial<PlayerState>): PlayerState {
  return {
    id: 'p1',
    name: 'Hero',
    heroClass: 'garrik',
    team: 'crimson',
    slotIndex: 0,
    isBot: false,
    connected: true,
    ready: true,
    x: -128,
    z: -128,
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
    level: 1,
    xp: 0,
    xpToNext: 100,
    gold: 100,
    bankedScore: 0,
    kills: 2,
    deaths: 1,
    hasBounty: false,
    hasBoardingPass: false,
    moveSpeed: 9,
    attackDamage: 30,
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
      mobKills: 5,
      killStreakBest: 2,
      spawnerKills: 1,
      farmingScore: 150,
      tilesExplored: 3,
      levelsGained: 2,
      minibossDamage: 0,
      minibossKillBonus: 0,
      bossHunterScore: 0,
      sabotagePlays: 0,
      sabotagedCount: 0,
      sabotageScore: 0,
      extractionBonus: 0,
      totalScore: 500,
    },
    ...overrides,
  };
}

function makeSnapshot(players: PlayerState[], fowMask: string, carrierId: string | null = null): WorldSnapshot {
  return {
    roomCode: 'UX01',
    phase: 'playing',
    countdownSeconds: 0,
    matchElapsedSeconds: 120,
    maxMapTiles: 17,
    lockedDeckId: 'emerald_weald',
    lockedDeckName: 'Emerald Weald',
    activeBossId: 'grommak',
    deckRemainingCount: 10,
    deckTotalCount: 18,
    deckVote: { secondsRemaining: 0, votesByPlayer: {}, lockedPlayerIds: [], winnerDeckId: 'emerald_weald' },
    openingDraft: {
      active: false,
      secondsRemaining: 0,
      totalPicks: 4,
      completedPicks: 4,
      currentTurnIndex: 0,
      currentPickerId: null,
      currentPickerName: '',
      awaitingAiFifth: false,
      aiRevealSeconds: 0,
      hand: [],
      selectedHandIndex: 0,
      rotation: 0,
      aiDecision: null,
      placedOrder: [],
    },
    players,
    fowMask,
    fowRevision: 1,
    tiles: [],
    openExits: [],
    tileEnvyIntel: [],
    resources: [],
    shrines: [],
    tileFeatures: [],
    spawners: [],
    enemies: [],
    projectiles: [],
    telegraphs: [],
    loot: [],
    floatingEvents: [],
    soundEvents: [],
    nextWaystoneSeconds: 0,
    activeWaystoneTileId: null,
    miniboss: {
      spawned: false,
      defeated: false,
      bossId: null,
      worldBossId: 'grommak',
      name: '',
      title: '',
      hp: 0,
      maxHp: 0,
      x: 0,
      z: 0,
    },
    zeppelin: {
      arrived: false,
      tileGridX: 0,
      tileGridZ: 0,
      worldX: 0,
      worldZ: 0,
      countdownSeconds: 0,
      corruptedRingRadius: 0,
      extractedPlayerIds: [],
    },
    matchState: {
      phase: 'ACT2_TURF_WAR',
      elapsedSec: 120,
      tileCap: 17,
      fastMatch: false,
      winnerTeam: null,
      winReason: null,
      activeBossId: 'grommak',
      teams: {
        crimson: { id: 'crimson', name: 'Crimson', color: '#D93829', score: 0, tilesOwned: 1, kills: 0, goldEarned: 0 },
        cobalt: { id: 'cobalt', name: 'Cobalt', color: '#2B7CE9', score: 0, tilesOwned: 1, kills: 0, goldEarned: 0 },
      },
      spineGates: {
        drawbridgeLowered: true,
        drawbridgeDropProgress: 1,
        bossTransitionUnlocked: false,
        zeppelinUnlocked: false,
        btBossDamageByTeam: { crimson: 0, cobalt: 0 },
        btBossAdvantageTeam: null,
      },
      activeObjective: null,
      nextObjectiveSec: 0,
      nextPatrolSec: 0,
      miniboss: {
        spawned: false,
        defeated: false,
        bossId: null,
        worldBossId: 'grommak',
        name: '',
        title: '',
        hp: 0,
        maxHp: 0,
        x: 0,
        z: 0,
      },
      boardingPass: { carrierId, pos: null },
      zeppelin: { active: false, channelingHeroId: null, channelingTeam: null, progress: 0, duration: 5 },
      aceRumors: [],
    },
    banner: null,
    superlatives: [],
  } as unknown as WorldSnapshot;
}

// ---------------------------------------------------------------------------
// 1. MinimapWidget renders FoW-visible rival heroes, Boarding Pass/Bounty rings,
//    and preserves [M] button chrome spans on expand/collapse toggle
// ---------------------------------------------------------------------------
{
  const hadDocument = 'document' in globalThis;
  const prevDocument = (globalThis as { document?: unknown }).document;

  interface ArcDraw {
    kind: 'fill' | 'stroke';
    color: string;
    x: number;
    y: number;
    r: number;
  }

  const draws: ArcDraw[] = [];
  let lastArc = { x: 0, y: 0, r: 0 };

  const mainCtx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineDashOffset: 0,
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc(x: number, y: number, r: number) {
      lastArc = { x, y, r };
    },
    fill() {
      draws.push({ kind: 'fill', color: String(this.fillStyle), ...lastArc });
    },
    stroke() {
      draws.push({ kind: 'stroke', color: String(this.strokeStyle), ...lastArc });
    },
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    setLineDash() {},
    drawImage() {},
    createRadialGradient: () => ({ addColorStop() {} }),
  };

  const offscreenCtx = {
    createImageData: (w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(w * h * 4),
    }),
    putImageData() {},
  };

  const cardClasses = new Set<string>();
  const legendClasses = new Set<string>(['hidden']);
  const labelSpan = { textContent: 'Map' };
  const keySpan = { textContent: 'M' };
  let btnRawTextOverwritten = false;
  const attrs = new Map<string, string>();
  const expandBtn = {
    querySelector: (sel: string) => (sel === '.tcb-btn-label' ? labelSpan : sel === '.tcb-btn-key' ? keySpan : null),
    setAttribute: (k: string, v: string) => attrs.set(k, v),
    addEventListener: () => {},
    get textContent() {
      return `${labelSpan.textContent}${keySpan.textContent}`;
    },
    set textContent(_v: string) {
      btnRawTextOverwritten = true;
    },
  };

  const mainCanvas = {
    width: 168,
    height: 168,
    getContext: () => mainCtx,
  };

  const makeClassList = (set: Set<string>) => ({
    toggle: (cls: string, force?: boolean) => {
      if (force === undefined) {
        if (set.has(cls)) set.delete(cls);
        else set.add(cls);
      } else if (force) {
        set.add(cls);
      } else {
        set.delete(cls);
      }
    },
  });

  (globalThis as { document?: unknown }).document = {
    getElementById: (id: string) => {
      if (id === 'minimap-canvas') return mainCanvas;
      if (id === 'minimap-expand-btn') return expandBtn;
      if (id === 'minimap-card') return { classList: makeClassList(cardClasses) };
      if (id === 'minimap-legend') return { classList: makeClassList(legendClasses) };
      return null;
    },
    createElement: (tag: string) =>
      tag === 'canvas' ? { width: 112, height: 112, getContext: () => offscreenCtx } : {},
  };

  try {
    const widget = new MinimapWidget();

    // Verify [M] button chrome preservation across expand -> collapse toggles
    widget.toggleExpanded();
    assert.equal(btnRawTextOverwritten, false, 'toggleExpanded must never overwrite expandBtn.textContent');
    assert.equal(labelSpan.textContent, 'Compact', '.tcb-btn-label updates to Compact when expanded');
    assert.equal(keySpan.textContent, 'M', '.tcb-btn-key remains intact as M');
    assert.equal(attrs.get('aria-pressed'), 'true');
    assert.equal(cardClasses.has('expanded'), true);
    assert.equal(legendClasses.has('hidden'), false);

    widget.toggleExpanded();
    assert.equal(btnRawTextOverwritten, false);
    assert.equal(labelSpan.textContent, 'Map', '.tcb-btn-label reverts to Map when collapsed');
    assert.equal(keySpan.textContent, 'M', '.tcb-btn-key remains intact after collapse');
    assert.equal(attrs.get('aria-pressed'), 'false');
    assert.equal(cardClasses.has('expanded'), false);
    assert.equal(legendClasses.has('hidden'), true);

    // FoW grid: active vision at (0, 0), shroud at (64, 64), unexplored at (128, 128)
    const grid = createFowGrid(0);
    const visCell = worldToFowCell(0, 0);
    const shroudCell = worldToFowCell(64, 64);
    grid[fowCellIndex(visCell.cx, visCell.cz)] = 2;
    grid[fowCellIndex(shroudCell.cx, shroudCell.cz)] = 1;
    const fowMask = encodeFowMask(grid);

    const localCrimson = makePlayer({ id: 'me', team: 'crimson', x: 0, z: 0 });
    const visibleCobaltWithBounty = makePlayer({
      id: 'foe_vis',
      team: 'cobalt',
      x: 0,
      z: 0,
      hasBounty: true,
    });
    const hiddenCobaltWithPass = makePlayer({
      id: 'foe_pass',
      team: 'cobalt',
      x: 128,
      z: 128,
      hasBoardingPass: true,
    });
    const hiddenCobaltUnseen = makePlayer({
      id: 'foe_hidden',
      team: 'cobalt',
      x: 64,
      z: 64,
      hasBoardingPass: false,
      hasBounty: false,
    });

    draws.length = 0;
    const snap = makeSnapshot(
      [localCrimson, visibleCobaltWithBounty, hiddenCobaltWithPass, hiddenCobaltUnseen],
      fowMask,
      'foe_pass'
    );
    widget.render(snap, 'me', 1.0);

    // Count Cobalt hero dots (fill #2B7CE9, r=3.6): should be 2 (foe_vis + foe_pass), NOT 3 (foe_hidden excluded!)
    const cobaltHeroDots = draws.filter(
      (d) => d.kind === 'fill' && d.color === '#2B7CE9' && Math.abs(d.r - 3.6) < 0.01
    );
    assert.equal(
      cobaltHeroDots.length,
      2,
      `Expected 2 rendered Cobalt rival heroes (visible + Boarding Pass carrier), got ${cobaltHeroDots.length}`
    );

    // Both rendered rivals get foe stroke (#ef4444) matching #minimap-legend
    const rivalFoeStrokes = draws.filter(
      (d) => d.kind === 'stroke' && d.color === '#ef4444' && Math.abs(d.r - 3.6) < 0.01
    );
    assert.equal(rivalFoeStrokes.length, 2, 'Rendered rivals have #ef4444 foe border matching legend');

    // Bounty ring (#fbbf24, r=4.8) rendered for foe_vis
    assert.ok(
      draws.some((d) => d.kind === 'stroke' && d.color === '#fbbf24' && Math.abs(d.r - 4.8) < 0.01),
      'Bounty ring rendered on visible rival hero'
    );

    // Boarding Pass pulse ring (#fde047, r > 5) rendered for foe_pass
    assert.ok(
      draws.some((d) => d.kind === 'stroke' && d.color === '#fde047' && d.r > 5),
      'Boarding Pass ring rendered on rival Boarding Pass carrier'
    );
  } finally {
    if (!hadDocument) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDocument;
    }
  }
  console.log('PASS 1: MinimapWidget rival visibility, rings & [M] chrome preservation verified');
}

// ---------------------------------------------------------------------------
// 2. recordMatchPayout logs both Extraction and 15:00 VP-timeout wins accurately
// ---------------------------------------------------------------------------
{
  const hadStorage = 'localStorage' in globalThis;
  const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
  const mem = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
    removeItem: (k: string) => {
      mem.delete(k);
    },
    clear: () => {
      mem.clear();
    },
  };

  try {
    // 15:00 VP-timeout victory (extracted: false, won: true, winReason: 'score_timeout')
    const vpWinner = makePlayer({ heroClass: 'garrik', extracted: false });
    recordMatchPayout(vpWinner, [], {
      deckId: 'ironpeak_delve',
      won: true,
      winReason: 'score_timeout',
    });

    let profile = loadMetaProfile();
    assert.equal(profile.matchHistory[0].won, true, '15:00 VP-timeout victory logs as won=true');
    assert.equal(profile.matchHistory[0].winReason, 'score_timeout');
    assert.equal(profile.matchHistory[0].deckId, 'ironpeak_delve');
    assert.equal(profile.heroMastery.garrik.wins, 1, 'Hero mastery wins increments on VP-timeout win');

    // Extraction victory (extracted: true, won: true, winReason: 'extraction')
    const extWinner = makePlayer({ heroClass: 'garrik', extracted: true });
    recordMatchPayout(extWinner, [], {
      deckId: 'frostpeak_spire',
      won: true,
      winReason: 'extraction',
    });

    profile = loadMetaProfile();
    assert.equal(profile.matchHistory[0].won, true, 'Extraction victory logs as won=true');
    assert.equal(profile.matchHistory[0].winReason, 'extraction');
    assert.equal(profile.matchHistory[0].deckId, 'frostpeak_spire');
    assert.equal(profile.heroMastery.garrik.wins, 2, 'Hero mastery wins increments on extraction win');

    // VP-timeout defeat (extracted: false, won: false, winReason: 'score_timeout')
    const loser = makePlayer({ heroClass: 'garrik', extracted: false });
    recordMatchPayout(loser, [], {
      deckId: 'sunken_empire',
      won: false,
      winReason: 'score_timeout',
    });

    profile = loadMetaProfile();
    assert.equal(profile.matchHistory[0].won, false, 'Defeat logs as won=false');
    assert.equal(profile.heroMastery.garrik.wins, 2, 'Hero mastery wins does not increment on loss');
  } finally {
    if (!hadStorage) {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    } else {
      (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
    }
  }
  console.log('PASS 2: recordMatchPayout VP-timeout & extraction win logging verified');
}

console.log('ALL UX-P0 CLIENT TESTS PASSED');
