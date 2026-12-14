/**
 * PRO-20 ([NAR-4]: Living Zeppelin Booth HUD) client unit tests.
 * Verifies:
 *  1. Painterly WebP portraits (/portraits/alistair.webp, /portraits/cecil.webp) + Victorian brass frame (zero inline SVG)
 *  2. Web Audio AnalyserNode VU metering, zero idle RAF leaks, --vu-level updates & prefers-reduced-motion handling
 *  3. Negative-gap cut-in interruption-slide class trigger (transform-only)
 *  4. Non-disappearing compact fallback anchor on 1280x720 & 1920x1080 alongside HUD blockers (zero opacity: 0 hiding)
 *  5. Canonical #120E0A design tokens & UX-2 z-index contract in narrator.css
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import type { CompiledNarratorCue } from '../../../../shared/narratorTypes.js';
import {
  NARRATOR_ANALYSER_FFT_SIZE,
  NarratorManager,
  computeRmsLevelFromTimeDomain,
  type NarratorDisplay,
  type NarratorTurnDisplayOptions,
} from '../../audio/NarratorManager.js';
import { SoundEffects } from '../../audio/SoundEffects.js';
import { SpeechArbiter } from '../../audio/SpeechArbiter.js';

// Allow Node/tsx to import NarratorToast.ts without choking on Vite's static CSS import
registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) {
      return { format: 'module', source: 'export {};', shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const {
  BOOTH_PORTRAITS,
  NarratorToast,
  TOAST_BLOCKERS,
  resolveAnchorLayout,
} = await import('../NarratorToast.js');

// ---------------------------------------------------------------------------
// Minimal deterministic DOM harness for headless Node verification
// ---------------------------------------------------------------------------

class FakeClassList {
  private set = new Set<string>();
  constructor(initial = '') {
    this.setFromString(initial);
  }
  setFromString(cls: string): void {
    this.set = new Set(cls.split(/\s+/).filter(Boolean));
  }
  toString(): string {
    return Array.from(this.set).join(' ');
  }
  add(...tokens: string[]): void {
    for (const t of tokens) if (t) this.set.add(t);
  }
  remove(...tokens: string[]): void {
    for (const t of tokens) this.set.delete(t);
  }
  contains(token: string): boolean {
    return this.set.has(token);
  }
  toggle(token: string, force?: boolean): boolean {
    if (force === true) {
      this.set.add(token);
      return true;
    }
    if (force === false) {
      this.set.delete(token);
      return false;
    }
    if (this.set.has(token)) {
      this.set.delete(token);
      return false;
    }
    this.set.add(token);
    return true;
  }
}

class FakeStyle {
  private props = new Map<string, string>();
  setProperty(name: string, value: string): void {
    this.props.set(name, value);
  }
  getPropertyValue(name: string): string {
    return this.props.get(name) ?? '';
  }
}

class FakeElement {
  public tagName: string;
  public id = '';
  public classList = new FakeClassList();
  public dataset: Record<string, string> = {};
  public style = new FakeStyle();
  public attributes = new Map<string, string>();
  public children: FakeElement[] = [];
  public parentElement: FakeElement | null = null;
  public textContent = '';
  public offsetWidth = 320;
  public rect = { left: 12, right: 340, top: 454, bottom: 550, width: 328, height: 96 };
  private listeners = new Map<string, Array<() => void>>();
  private _innerHTML = '';

  constructor(tagName = 'div') {
    this.tagName = tagName.toUpperCase();
  }

  get className(): string {
    return this.classList.toString();
  }
  set className(v: string) {
    this.classList.setFromString(v);
  }

  get innerHTML(): string {
    return this._innerHTML;
  }
  set innerHTML(html: string) {
    this._innerHTML = html;
    this.children = [];
    parseSimpleMarkup(html, this);
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === 'id') this.id = value;
    if (name === 'class') this.className = value;
    if (name.startsWith('data-')) {
      const key = name.slice(5).replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
      this.dataset[key] = value;
    }
    if (name === 'style') {
      for (const decl of value.split(';')) {
        const idx = decl.indexOf(':');
        if (idx > 0) {
          this.style.setProperty(decl.slice(0, idx).trim(), decl.slice(idx + 1).trim());
        }
      }
    }
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  appendChild(child: FakeElement): FakeElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  addEventListener(type: string, fn: () => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  dispatch(type: string): void {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }

  getBoundingClientRect(): { left: number; right: number; top: number; bottom: number; width: number; height: number } {
    return { ...this.rect };
  }

  closest(selector: string): FakeElement | null {
    let cur: FakeElement | null = this;
    while (cur) {
      if (matchesSelector(cur, selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (node: FakeElement): void => {
      for (const child of node.children) {
        if (matchesSelector(child, selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
}

function matchesSelector(el: FakeElement, selector: string): boolean {
  const s = selector.trim();
  if (s.startsWith('#')) return el.id === s.slice(1);
  // Support compound class + [attr="val"] selectors
  const attrMatch = s.match(/\[([^\]=]+)="([^"]+)"\]/);
  const base = s.replace(/\[[^\]]+\]/g, '');
  if (attrMatch) {
    const attrName = attrMatch[1];
    const attrVal = attrMatch[2];
    if (el.getAttribute(attrName) !== attrVal) return false;
  }
  if (!base) return true;
  if (base.startsWith('.')) {
    return base
      .slice(1)
      .split('.')
      .every((cls) => el.classList.contains(cls));
  }
  return el.tagName.toLowerCase() === base.toLowerCase();
}

function parseSimpleMarkup(html: string, root: FakeElement): void {
  const stack: FakeElement[] = [root];
  const tokenRe = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(html)) !== null) {
    const isClose = match[1] === '/';
    const tag = match[2].toLowerCase();
    const attrsRaw = match[3];
    const selfClosing = attrsRaw.trim().endsWith('/') || tag === 'img';
    if (isClose) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const el = new FakeElement(tag);
    const attrRe = /([a-zA-Z0-9-:]+)="([^"]*)"/g;
    let aMatch: RegExpExecArray | null;
    while ((aMatch = attrRe.exec(attrsRaw)) !== null) {
      el.setAttribute(aMatch[1], aMatch[2]);
    }
    stack[stack.length - 1].appendChild(el);
    if (!selfClosing) stack.push(el);
  }
}

const sampleCue: CompiledNarratorCue = {
  id: 'cut_in_test_cue',
  category: 'hero_kill',
  priority: 'high',
  totalDurationMs: 3600,
  turns: [
    {
      turnIndex: 0,
      speaker: 'straight',
      text: 'Form 12-B explicitly forbids leaping onto an enemy turret at level two.',
      audioFile: 'alistair_0.mp3',
      durationMs: 2100,
      gapMs: 0,
      hash: 'h0',
    },
    {
      turnIndex: 1,
      speaker: 'chaos',
      text: 'And yet the sheer theatrical commitment deserves a standing ovation!',
      audioFile: 'cecil_1.mp3',
      durationMs: 1700,
      gapMs: -220,
      hash: 'h1',
    },
    {
      turnIndex: 2,
      speaker: 'straight',
      text: 'Cecil, stop encouraging them before I confiscate the goblet.',
      audioFile: 'alistair_2.mp3',
      durationMs: 1500,
      gapMs: -150,
      hash: 'h2',
    },
  ],
};

// ---------------------------------------------------------------------------
// 1. Painterly WebP Portraits + Victorian Brass Frame (Zero Inline SVG)
// ---------------------------------------------------------------------------
{
  assert.ok(existsSync(resolve('client/public/portraits/alistair.webp')), 'alistair.webp must exist');
  assert.ok(existsSync(resolve('client/public/portraits/cecil.webp')), 'cecil.webp must exist');
  assert.equal(BOOTH_PORTRAITS.straight.src, '/portraits/alistair.webp');
  assert.equal(BOOTH_PORTRAITS.chaos.src, '/portraits/cecil.webp');

  const domRoot = new FakeElement('body');
  let reducedMotion = false;
  const scheduledTimeouts = new Map<number, () => void>();
  let nextTimerId = 1;

  (globalThis as unknown as Record<string, unknown>).document = {
    createElement: (tag: string) => new FakeElement(tag),
    querySelector: (sel: string) => domRoot.querySelector(sel),
    querySelectorAll: (sel: string) => domRoot.querySelectorAll(sel),
  };
  (globalThis as unknown as Record<string, unknown>).window = {
    innerWidth: 1280,
    innerHeight: 720,
    setTimeout: (fn: () => void) => {
      const id = nextTimerId++;
      scheduledTimeouts.set(id, fn);
      return id;
    },
    clearTimeout: (id: number) => {
      scheduledTimeouts.delete(id);
    },
    setInterval: () => nextTimerId++,
    clearInterval: () => {},
    matchMedia: (q: string) => ({ matches: q.includes('prefers-reduced-motion') && reducedMotion }),
  };

  const toast = new NarratorToast(domRoot as unknown as HTMLElement);
  const root = toast.element as unknown as FakeElement;
  assert.ok(!root.innerHTML.includes('<svg'), 'NarratorToast must replace inline SVG medallions with WebP <img>');

  const imgs = root.querySelectorAll('img');
  assert.equal(imgs.length, 2, 'Expected two portrait <img> elements');
  assert.equal(imgs[0].getAttribute('src'), '/portraits/alistair.webp');
  assert.equal(imgs[1].getAttribute('src'), '/portraits/cecil.webp');
  assert.equal(imgs[0].getAttribute('decoding'), 'async');
  assert.equal(imgs[1].getAttribute('decoding'), 'async');
  assert.ok((imgs[0].getAttribute('alt') ?? '').includes('Alistair'));
  assert.ok((imgs[1].getAttribute('alt') ?? '').includes('Cecil'));

  const frames = root.querySelectorAll('.victorian-portrait-frame');
  assert.equal(frames.length, 2, 'Both portraits must use Procedura Victorian brass frame class');
  assert.equal(frames[0].getAttribute('data-monogram'), 'A');
  assert.equal(frames[1].getAttribute('data-monogram'), 'C');

  // Verify safe error fallback styling
  imgs[0].dispatch('error');
  assert.ok(frames[0].classList.contains('is-portrait-fallback'), 'Portrait error adds safe fallback class');

  // -------------------------------------------------------------------------
  // 2. VU Ring Updates + Reduced Motion Handling on NarratorToast
  // -------------------------------------------------------------------------
  toast.beginCue(sampleCue);
  toast.showTurn(sampleCue, 0, { interrupted: false });
  toast.setVuLevels(0.68, 0.12);

  const straightMedallion = root.querySelector('[data-speaker="straight"]')!;
  const chaosMedallion = root.querySelector('[data-speaker="chaos"]')!;
  assert.equal(straightMedallion.style.getPropertyValue('--vu-level'), '0.680');
  assert.equal(chaosMedallion.style.getPropertyValue('--vu-level'), '0.120');
  assert.ok(straightMedallion.classList.contains('is-speaking'));
  assert.ok(chaosMedallion.classList.contains('is-listening'));

  // Under prefers-reduced-motion: reduce, VU motion clamps to 0 while keeping active-speaker highlight
  reducedMotion = true;
  toast.setVuLevels(0.95, 0.5);
  assert.equal(straightMedallion.style.getPropertyValue('--vu-level'), '0.000');
  assert.equal(chaosMedallion.style.getPropertyValue('--vu-level'), '0.000');
  assert.ok(
    straightMedallion.classList.contains('is-speaking'),
    'Active speaker highlight must stay intact under reduced motion'
  );
  reducedMotion = false;

  // -------------------------------------------------------------------------
  // 3. Interruption-Slide Class Trigger (Cecil -> right, Alistair -> left)
  // -------------------------------------------------------------------------
  assert.ok(!root.classList.contains('is-cut-in'), 'Turn 0 must not trigger cut-in class');

  // Cecil cuts in (gapMs = -220)
  toast.showTurn(sampleCue, 1, { interrupted: true });
  assert.ok(root.classList.contains('is-cut-in'), 'Negative-gap cut-in must add is-cut-in');
  assert.ok(root.classList.contains('cut-in-from-right'), 'Cecil cut-in must slide from right');
  assert.ok(chaosMedallion.classList.contains('is-cut-in'));

  // Alistair cuts back in (gapMs = -150, auto-detected even without explicit options)
  toast.showTurn(sampleCue, 2);
  assert.ok(root.classList.contains('is-cut-in'), 'Negative gapMs auto-triggers cut-in');
  assert.ok(root.classList.contains('cut-in-from-left'), 'Alistair cut-in must slide from left');
  assert.ok(!root.classList.contains('cut-in-from-right'), 'Previous direction class cleared');
  assert.ok(straightMedallion.classList.contains('is-cut-in'));

  // -------------------------------------------------------------------------
  // 4. Non-Disappearing Compact Fallback Anchor (DOM + Pure Layout)
  // -------------------------------------------------------------------------
  const heroCard = new FakeElement('div');
  heroCard.className = 'hero-status-card';
  heroCard.rect = { left: 13, right: 283, top: 556, bottom: 707, width: 270, height: 151 };
  domRoot.appendChild(heroCard);

  const partyRoster = new FakeElement('div');
  partyRoster.id = 'hud-party-roster';
  partyRoster.rect = { left: 13, right: 310, top: 79, bottom: 118, width: 297, height: 39 };
  domRoot.appendChild(partyRoster);

  const skillPanel = new FakeElement('div');
  skillPanel.id = 'skill-panel';
  skillPanel.className = 'skill-panel hidden';
  // Simulate <= 1280px overlap encroaching on primary bottom-left slot
  skillPanel.rect = { left: 290, right: 870, top: 80, bottom: 560, width: 580, height: 480 };
  domRoot.appendChild(skillPanel);

  // Clear state -> primary bottom-left
  assert.equal(toast.updateAnchor(), 'primary');
  assert.equal(root.dataset.anchor, 'primary');
  assert.ok(!root.classList.contains('is-compact-dock'));
  assert.ok(!root.classList.contains('is-blocked'), 'Must never use legacy opacity:0 .is-blocked');

  // Open skill panel overlapping primary slot -> smoothly docks to compact-top-left (never hidden)
  skillPanel.classList.remove('hidden');
  assert.equal(toast.updateAnchor(), 'compact-top-left');
  assert.equal(root.dataset.anchor, 'compact-top-left');
  assert.ok(root.classList.contains('is-compact-dock'));
  assert.ok(!root.classList.contains('is-blocked'));
  assert.ok(!root.classList.contains('hidden'), 'Toast must never vanish mid-sentence');
  const dy = Number(root.style.getPropertyValue('--narrator-anchor-dy').replace('px', ''));
  assert.ok(dy < -200, `Expected negative transform translateY into upper-left rail, got ${dy}`);

  // Re-running updateAnchor while docked must NOT oscillate back to primary
  assert.equal(toast.updateAnchor(), 'compact-top-left', 'Docked toast must not oscillate');

  // Closing skill panel returns smoothly to primary
  skillPanel.classList.add('hidden');
  assert.equal(toast.updateAnchor(), 'primary');
  assert.equal(root.style.getPropertyValue('--narrator-anchor-dy'), '0px');

  console.log('PASS 1: Painterly WebP portraits, Victorian brass frame, VU clamping, cut-in & compact dock verified');
}

// ---------------------------------------------------------------------------
// 5. Pure Layout Verification Across 1280x720 & 1920x1080 Blockers
// ---------------------------------------------------------------------------
{
  // 1280x720 clear
  const clear1280 = resolveAnchorLayout({
    viewportWidth: 1280,
    viewportHeight: 720,
    heroCardTop: 556,
    partyRosterBottom: 118,
    measuredPrimaryHeight: 96,
    blockerRects: [
      { left: 997, right: 1267, top: 520, bottom: 707, width: 270, height: 187 }, // #hud-cards-dock right
      { left: 923, right: 1267, top: 79, bottom: 520, width: 344, height: 441 }, // #shop-panel right
    ],
    isGameOver: false,
  });
  assert.equal(clear1280.mode, 'primary');
  assert.equal(clear1280.translateYPx, 0);

  // 1280x720 with overlapping voice-callout / modal encroaching on primary slot
  const blocked1280 = resolveAnchorLayout({
    viewportWidth: 1280,
    viewportHeight: 720,
    heroCardTop: 556,
    partyRosterBottom: 118,
    measuredPrimaryHeight: 96,
    blockerRects: [
      { left: 320, right: 760, top: 500, bottom: 550, width: 440, height: 50 }, // #voice-callout-toast
    ],
    isGameOver: false,
  });
  assert.equal(blocked1280.mode, 'compact-top-left');
  assert.equal(blocked1280.compactTopPx, 126);
  assert.ok(blocked1280.translateYPx < 0, 'Compact dock glides upward via negative translateY');

  // 1920x1080 with overlapping death card / wide modal
  const blocked1920 = resolveAnchorLayout({
    viewportWidth: 1920,
    viewportHeight: 1080,
    heroCardTop: 910,
    partyRosterBottom: 120,
    measuredPrimaryHeight: 98,
    blockerRects: [
      { left: 500, right: 1420, top: 180, bottom: 860, width: 920, height: 680 },
    ],
    isGameOver: false,
  });
  assert.equal(blocked1920.mode, 'compact-top-left');
  assert.equal(blocked1920.compactTopPx, 128);
  assert.ok(blocked1920.translateYPx < -500);

  // Verify all canonical blockers remain tracked
  for (const sel of ['#hud-cards-dock', '#voice-callout-toast', '#shop-panel', '#skill-panel', '.death-card']) {
    assert.ok((TOAST_BLOCKERS as readonly string[]).includes(sel), `TOAST_BLOCKERS includes ${sel}`);
  }

  console.log('PASS 2: 1280x720 & 1920x1080 non-disappearing fallback anchor geometry verified');
}

// ---------------------------------------------------------------------------
// 6. Web Audio AnalyserNode VU Metering, Zero Idle RAF Leak & Cut-In Dispatch
// ---------------------------------------------------------------------------
{
  // Pure RMS math verification
  const silence = new Uint8Array(NARRATOR_ANALYSER_FFT_SIZE).fill(128);
  assert.equal(computeRmsLevelFromTimeDomain(silence), 0, 'Silence (128) yields 0');

  const subNoise = new Uint8Array(NARRATOR_ANALYSER_FFT_SIZE).fill(129);
  assert.equal(computeRmsLevelFromTimeDomain(subNoise), 0, 'Sub-floor noise gates to 0');

  const moderateVoice = new Uint8Array(NARRATOR_ANALYSER_FFT_SIZE);
  for (let i = 0; i < moderateVoice.length; i++) {
    moderateVoice[i] = Math.round(128 + Math.sin(i * 0.5) * 32);
  }
  const modLevel = computeRmsLevelFromTimeDomain(moderateVoice);
  assert.ok(modLevel > 0.4 && modLevel < 0.85, `Expected moderate voice VU in (0.4, 0.85), got ${modLevel}`);

  const loudVoice = new Uint8Array(NARRATOR_ANALYSER_FFT_SIZE).fill(255);
  assert.equal(computeRmsLevelFromTimeDomain(loudVoice), 1, 'Full-scale signal clamps to 1');

  // Mock Web AudioContext with AnalyserNode + RAF queue to verify zero idle RAF leaks
  let currentSpeakerSample = 128;
  const createdAnalysers: Array<{ fftSize: number; smoothingTimeConstant: number; reads: number }> = [];
  let rafCallbacks = new Map<number, () => void>();
  let nextRafId = 1;
  let cancelledRafs = 0;

  const mockNode = (): { connect: () => void } => ({ connect: () => {} });
  const mockAudioCtx = {
    state: 'running',
    currentTime: 10,
    destination: mockNode(),
    createDynamicsCompressor: () => ({
      threshold: { value: 0 },
      ratio: { value: 1 },
      attack: { value: 0 },
      release: { value: 0 },
      connect: () => {},
    }),
    createGain: () => ({
      gain: {
        value: 1,
        setTargetAtTime: () => {},
        cancelScheduledValues: () => {},
        setValueAtTime: () => {},
        linearRampToValueAtTime: () => {},
      },
      connect: () => {},
    }),
    createStereoPanner: () => ({
      pan: { value: 0 },
      connect: () => {},
    }),
    createAnalyser: () => {
      const tracker = { fftSize: 2048, smoothingTimeConstant: 0.8, reads: 0 };
      createdAnalysers.push(tracker);
      return {
        get fftSize() {
          return tracker.fftSize;
        },
        set fftSize(v: number) {
          tracker.fftSize = v;
        },
        get smoothingTimeConstant() {
          return tracker.smoothingTimeConstant;
        },
        set smoothingTimeConstant(v: number) {
          tracker.smoothingTimeConstant = v;
        },
        connect: () => {},
        getByteTimeDomainData: (arr: Uint8Array) => {
          tracker.reads += 1;
          arr.fill(currentSpeakerSample);
        },
      };
    },
    createBufferSource: () => ({
      buffer: null as unknown,
      connect: () => {},
      start: () => {},
      stop: () => {},
    }),
    decodeAudioData: async () => ({ duration: 1.2 }),
  };

  const origEnsure = SoundEffects.ensureAudioContext;
  const origFetch = globalThis.fetch;
  const scheduled = new Map<number, { fn: () => void; delay: number }>();
  let timerSeq = 1;

  (SoundEffects as unknown as { ensureAudioContext: () => unknown }).ensureAudioContext = () => mockAudioCtx;
  (globalThis as unknown as { fetch: unknown }).fetch = async () => ({
    ok: true,
    arrayBuffer: async () => new ArrayBuffer(16),
    json: async () => ({ cues: [] }),
  });
  (globalThis as unknown as Record<string, unknown>).window = {
    localStorage: { getItem: () => null, setItem: () => {} },
    addEventListener: () => {},
    removeEventListener: () => {},
    setTimeout: (fn: () => void, delay = 0) => {
      const id = timerSeq++;
      scheduled.set(id, { fn, delay });
      return id;
    },
    clearTimeout: (id: number) => {
      scheduled.delete(id);
    },
    requestAnimationFrame: (cb: () => void) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id: number) => {
      if (rafCallbacks.delete(id)) cancelledRafs += 1;
    },
  };

  const vuLog: Array<[number, number]> = [];
  const turnLog: Array<{ idx: number; opts?: NarratorTurnDisplayOptions }> = [];
  const display: NarratorDisplay = {
    beginCue: () => {},
    showTurn: (_cue, idx, opts) => {
      turnLog.push({ idx, opts });
    },
    endCue: () => {},
    setVuLevels: (s, c) => {
      vuLog.push([s, c]);
    },
  };

  const arbiter = new SpeechArbiter();
  const manager = new NarratorManager(display, arbiter);
  manager.setManifestCues([sampleCue]);

  assert.equal(manager.isVuMeteringActive, false, 'VU RAF loop must be idle before playback');
  assert.equal(manager.getSpeakerLevel('straight'), 0, 'Idle speaker level must be 0');

  manager.handleCue({
    category: 'hero_kill',
    priority: 'high',
    scope: 'global',
    timestamp: 100,
  });

  // Flush async buffer decode microtasks
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  assert.equal(createdAnalysers.length, 2, 'Should attach one lightweight AnalyserNode per speaker');
  assert.equal(createdAnalysers[0].fftSize, NARRATOR_ANALYSER_FFT_SIZE);
  assert.equal(createdAnalysers[1].fftSize, NARRATOR_ANALYSER_FFT_SIZE);
  assert.equal(manager.isVuMeteringActive, true, 'VU RAF loop active during voiced playback');
  assert.equal(rafCallbacks.size, 1, 'Exactly one RAF frame queued');

  // Drive two active speech frames
  currentSpeakerSample = 192; // loud wave
  const firstRaf = Array.from(rafCallbacks.entries())[0];
  rafCallbacks.delete(firstRaf[0]);
  firstRaf[1]();
  assert.ok(vuLog.length > 0 && vuLog[vuLog.length - 1][0] > 0.3, 'Live audio drives non-zero VU level');

  // Fire turn timers and verify negative-gap cut-in flag propagation
  const turnTimers = Array.from(scheduled.values()).sort((a, b) => a.delay - b.delay);
  // First 3 timers are the 3 turns; 4th timer is finish()
  turnTimers[0].fn();
  turnTimers[1].fn();
  turnTimers[2].fn();
  assert.deepEqual(
    turnLog.map((t) => ({ idx: t.idx, interrupted: t.opts?.interrupted })),
    [
      { idx: 0, interrupted: false },
      { idx: 1, interrupted: true },
      { idx: 2, interrupted: true },
    ],
    'Negative-gap turns propagate { interrupted: true } to display.showTurn'
  );

  // Fire finish() timer -> RAF MUST stop immediately (zero idle CPU leak)
  turnTimers[3].fn();
  assert.equal(manager.isVuMeteringActive, false, 'VU RAF loop must stop immediately when cue finishes');
  assert.equal(rafCallbacks.size, 0, 'Zero lingering RAF callbacks after cue end');
  assert.ok(cancelledRafs >= 1, 'Pending RAF handle cancelled cleanly');
  assert.deepEqual(vuLog[vuLog.length - 1], [0, 0], 'VU levels reset to [0, 0] on idle');
  assert.equal(manager.getSpeakerLevel('straight'), 0, 'Speaker level returns 0 after finish');

  // Restore globals
  (SoundEffects as unknown as { ensureAudioContext: unknown }).ensureAudioContext = origEnsure;
  (globalThis as unknown as { fetch: unknown }).fetch = origFetch;

  console.log('PASS 3: Web Audio AnalyserNode VU loop, cut-in flags & zero idle RAF leak verified');
}

// ---------------------------------------------------------------------------
// 7. CSS Contract Verification (narrator.css)
// ---------------------------------------------------------------------------
{
  const css = readFileSync(new URL('../../styles/narrator.css', import.meta.url), 'utf8');

  assert.ok(!css.includes('.is-blocked'), 'narrator.css must remove legacy mid-sentence .is-blocked hiding');
  assert.ok(css.includes('.narrator-toast.is-compact-dock'), 'narrator.css defines compact fallback dock');
  assert.ok(css.includes('--vu-level'), 'narrator.css drives VU ring & portrait bob via --vu-level');
  assert.ok(css.includes('translateY(calc(var(--vu-level'), 'narrator.css binds speech-synced portrait bob');
  assert.ok(css.includes('var(--bg-obsidian, #120E0A)'), 'narrator.css uses canonical #120E0A token');
  assert.ok(css.includes('var(--z-hud'), 'narrator.css uses --z-hud in-match');
  assert.ok(css.includes('var(--z-toast'), 'narrator.css uses --z-toast on gameover');
  assert.ok(/@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(css), 'narrator.css enforces reduced motion');

  // Verify cut-in keyframes are strictly transform-only (zero opacity: 0)
  for (const kf of [
    'narratorCutInFromRight',
    'narratorCutInFromLeft',
    'narratorPortraitCutInRight',
    'narratorPortraitCutInLeft',
  ]) {
    const m = css.match(new RegExp(`@keyframes\\s+${kf}\\s*\\{[\\s\\S]*?\\n\\}`));
    assert.ok(m, `Expected keyframe ${kf}`);
    assert.ok(!/opacity\s*:\s*0/.test(m[0]), `${kf} must be transform-only (no opacity: 0)`);
  }

  // Verify narrator-toast never uses opacity: 0 for hiding
  const toastRules = css.match(/\.narrator-toast(?:\.[a-z-]+)?\s*\{[^}]*\}/g) ?? [];
  assert.ok(toastRules.length >= 3, 'Expected narrator-toast rules in narrator.css');
  for (const rule of toastRules) {
    assert.ok(!/opacity\s*:\s*0(?:\.0+)?\s*;/.test(rule), `Narrator toast rule must not use opacity: 0 hiding:\n${rule}`);
  }

  console.log('PASS 4: narrator.css tokens, transform-only cut-ins, VU bindings & UX-2 contract verified');
}

console.log('ALL PRO-20 LIVING ZEPPELIN BOOTH HUD TESTS PASSED');
