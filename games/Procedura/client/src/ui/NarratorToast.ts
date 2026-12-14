/**
 * Living Zeppelin Commentary Booth HUD (PRO-20 / NAR-4):
 *
 * - Alistair's painterly WebP portrait on the left, Cecil's on the right, framed in Procedura's
 *   Victorian antique-brass bezels (`CONFLICT_RESOLUTIONS.md §4`) and `#120E0A` design tokens.
 * - Live Web Audio `AnalyserNode` VU ring + subtle speech-synced portrait bob (`--vu-level`),
 *   strictly honoring `prefers-reduced-motion: reduce`.
 * - Crisp transform-only interruption-slide transition when a negative-gap cut-in (`gapMs < 0`)
 *   interrupts the prior speaker (`STYLE_AND_FEEL.md §2`).
 * - Non-disappearing compact fallback anchor: when live HUD panels (`#skill-panel`, `#shop-panel`,
 *   `.death-card`, `#voice-callout-toast`, `#hud-cards-dock`, etc.) would overlap the primary
 *   bottom-left slot, smoothly docks via transform-only glide into an unobstructed upper-left
 *   compact pill rather than vanishing mid-sentence at `opacity: 0`.
 *
 * Also builds the booth controls (Commentary on/off, Subtitles on/off, volume) in the HUD ⋮ drawer.
 */
import '../styles/narrator.css';
import { BOOTH_SPEAKERS, type BoothSpeaker, type CompiledNarratorCue } from '../../../shared/narratorTypes';
import type {
  NarratorDisplay,
  NarratorManager,
  NarratorTurnDisplayOptions,
} from '../audio/NarratorManager';

export interface BoothPortraitAsset {
  src: string;
  alt: string;
  monogram: string;
}

/** 1:1 frameless painterly WebP booth portraits framed via Victorian brass CSS. */
export const BOOTH_PORTRAITS: Record<BoothSpeaker, BoothPortraitAsset> = {
  straight: {
    src: '/portraits/alistair.webp',
    alt: `${BOOTH_SPEAKERS.straight.name}, ${BOOTH_SPEAKERS.straight.role}`,
    monogram: 'A',
  },
  chaos: {
    src: '/portraits/cecil.webp',
    alt: `${BOOTH_SPEAKERS.chaos.name}, ${BOOTH_SPEAKERS.chaos.role}`,
    monogram: 'C',
  },
};

/** HUD elements the commentary toast must never cover. */
export const TOAST_BLOCKERS = [
  '#skill-panel',
  '#shop-panel',
  '.death-card',
  '#tier-banner',
  '#hud-world-echo-strip',
  '#hud-top-command-banner',
  '#moba-skillbar-container',
  '#shop-prompt',
  '#btn-open-chest',
  '#voice-callout-toast',
  '#hud-cards-dock',
] as const;

export type NarratorAnchorMode = 'primary' | 'compact-top-left';

export interface RectLike {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

export interface AnchorLayoutInput {
  viewportWidth: number;
  viewportHeight: number;
  /** Top edge of `.hero-status-card` in viewport coordinates (0 when hidden). */
  heroCardTop: number;
  /** Bottom edge of `#hud-party-roster` in viewport coordinates (0 when hidden). */
  partyRosterBottom: number;
  /** Last measured height of the toast in primary layout (0 uses safe default). */
  measuredPrimaryHeight: number;
  /** Visible bounding rectangles of active `TOAST_BLOCKERS`. */
  blockerRects: readonly RectLike[];
  /** True on gameover scoreboard phase where in-match HUD is hidden. */
  isGameOver: boolean;
}

export interface AnchorLayoutResult {
  mode: NarratorAnchorMode;
  primaryBottomPx: number;
  compactTopPx: number;
  /** Vertical transform delta (`translate3d(0, dy, 0)`) from primary bottom-left to active anchor. */
  translateYPx: number;
  primaryRect: RectLike;
}

const DEFAULT_PRIMARY_BOTTOM_PX = 170;
const DEFAULT_PRIMARY_HEIGHT_PX = 96;
const COMPACT_DOCK_HEIGHT_PX = 76;
const PRIMARY_LEFT_PX = 12;
const BLOCKER_CLEARANCE_PAD_PX = 6;
const CUT_IN_ANIM_MS = 260;
const LEAVE_ANIM_MS = 220;

export function rectsOverlap(a: RectLike, b: RectLike, pad = 0): boolean {
  return (
    a.left < b.right + pad &&
    a.right + pad > b.left &&
    a.top < b.bottom + pad &&
    a.bottom + pad > b.top
  );
}

/**
 * Pure geometry resolver for Primary (bottom-left above hero card) vs Compact Fallback
 * (upper-left pill beneath `#hud-party-roster`). Always evaluates against the primary rect
 * to guarantee zero oscillation when docked in compact mode.
 */
export function resolveAnchorLayout(input: AnchorLayoutInput): AnchorLayoutResult {
  const vw = Math.max(320, input.viewportWidth);
  const vh = Math.max(320, input.viewportHeight);
  const primaryBottomPx =
    input.heroCardTop > 0
      ? Math.max(120, Math.round(vh - input.heroCardTop + 10))
      : DEFAULT_PRIMARY_BOTTOM_PX;
  const primaryWidth = Math.min(560, Math.max(280, Math.round(vw * 0.5 - 312)));
  const primaryHeight = Math.max(
    84,
    Math.round(input.measuredPrimaryHeight > 0 ? input.measuredPrimaryHeight : DEFAULT_PRIMARY_HEIGHT_PX)
  );
  const primaryBottomY = vh - primaryBottomPx;
  const primaryRect: RectLike = {
    left: PRIMARY_LEFT_PX,
    right: PRIMARY_LEFT_PX + primaryWidth,
    top: primaryBottomY - primaryHeight,
    bottom: primaryBottomY,
    width: primaryWidth,
    height: primaryHeight,
  };

  let blocked = false;
  if (!input.isGameOver) {
    for (const r of input.blockerRects) {
      if (r.width <= 0 || r.height <= 0) continue;
      if (rectsOverlap(primaryRect, r, BLOCKER_CLEARANCE_PAD_PX)) {
        blocked = true;
        break;
      }
    }
  }

  const compactTopPx = Math.max(
    84,
    input.partyRosterBottom > 0 ? Math.round(input.partyRosterBottom + 8) : 92
  );

  if (!blocked) {
    return {
      mode: 'primary',
      primaryBottomPx,
      compactTopPx,
      translateYPx: 0,
      primaryRect,
    };
  }

  const untransformedCompactTop = vh - primaryBottomPx - COMPACT_DOCK_HEIGHT_PX;
  const translateYPx = Math.min(0, Math.round(compactTopPx - untransformedCompactTop));
  return {
    mode: 'compact-top-left',
    primaryBottomPx,
    compactTopPx,
    translateYPx,
    primaryRect,
  };
}

function buildMedallionMarkup(speaker: BoothSpeaker): string {
  const info = BOOTH_SPEAKERS[speaker];
  const portrait = BOOTH_PORTRAITS[speaker];
  return `
    <div class="narrator-medallion" data-speaker="${speaker}" title="${info.name}" style="--vu-level: 0;">
      <span class="narrator-vu-ring" aria-hidden="true"></span>
      <div class="narrator-portrait-frame victorian-portrait-frame" data-monogram="${portrait.monogram}">
        <img
          class="narrator-portrait-img"
          src="${portrait.src}"
          alt="${portrait.alt}"
          decoding="async"
          draggable="false"
        />
      </div>
    </div>`;
}

export class NarratorToast implements NarratorDisplay {
  private readonly root: HTMLDivElement;
  private readonly header: HTMLDivElement;
  private readonly lines: [HTMLDivElement, HTMLDivElement];
  private readonly medallions: Record<BoothSpeaker, HTMLDivElement>;
  private readonly portraitFrames: Record<BoothSpeaker, HTMLDivElement>;
  private readonly lastVuSent: Record<BoothSpeaker, string> = { straight: '0.000', chaos: '0.000' };
  private readonly lastVuNumeric: Record<BoothSpeaker, number> = { straight: 0, chaos: 0 };
  private lineFlip = 0;
  private hideTimer: number | null = null;
  private guardTimer: number | null = null;
  private cutInTimer: number | null = null;
  private activeSpeaker: BoothSpeaker | null = null;
  private currentAnchor: NarratorAnchorMode = 'primary';
  private measuredPrimaryHeight = DEFAULT_PRIMARY_HEIGHT_PX;
  private isGameOver = false;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'narrator-toast hidden';
    this.root.dataset.anchor = 'primary';
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'polite');
    this.root.innerHTML = `
      <div class="narrator-header"></div>
      ${buildMedallionMarkup('straight')}
      <div class="narrator-lines">
        <div class="narrator-line"></div>
        <div class="narrator-line"></div>
      </div>
      ${buildMedallionMarkup('chaos')}
    `;
    parent.appendChild(this.root);
    this.header = this.root.querySelector('.narrator-header') as HTMLDivElement;
    const lineEls = this.root.querySelectorAll<HTMLDivElement>('.narrator-line');
    this.lines = [lineEls[0], lineEls[1]];
    this.medallions = {
      straight: this.root.querySelector('.narrator-medallion[data-speaker="straight"]') as HTMLDivElement,
      chaos: this.root.querySelector('.narrator-medallion[data-speaker="chaos"]') as HTMLDivElement,
    };
    this.portraitFrames = {
      straight: this.medallions.straight.querySelector('.narrator-portrait-frame') as HTMLDivElement,
      chaos: this.medallions.chaos.querySelector('.narrator-portrait-frame') as HTMLDivElement,
    };

    // Safe fallback styling if a portrait asset fails to decode/load
    for (const sp of ['straight', 'chaos'] as const) {
      const img = this.portraitFrames[sp].querySelector<HTMLImageElement>('.narrator-portrait-img');
      if (img) {
        img.addEventListener('error', () => {
          this.portraitFrames[sp].classList.add('is-portrait-fallback');
        });
      }
    }
  }

  get element(): HTMLDivElement {
    return this.root;
  }

  get anchorMode(): NarratorAnchorMode {
    return this.currentAnchor;
  }

  get currentSpeaker(): BoothSpeaker | null {
    return this.activeSpeaker;
  }

  get vuLevels(): Record<BoothSpeaker, number> {
    return { ...this.lastVuNumeric };
  }

  beginCue(_cue: CompiledNarratorCue): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    this.clearCutInClasses();
    this.root.classList.remove('hidden', 'is-leaving');
    for (const l of this.lines) {
      l.textContent = '';
      l.classList.remove('is-current', 'is-cut-in');
    }
    this.setSpeaker(null);
    this.setVuLevels(0, 0);
    this.updateAnchor();
    if (this.guardTimer === null) {
      this.guardTimer = window.setInterval(() => this.updateAnchor(), 250);
    }
  }

  showTurn(
    cue: CompiledNarratorCue,
    turnIndex: number,
    options?: NarratorTurnDisplayOptions
  ): void {
    const turn = cue.turns[turnIndex];
    if (!turn) return;
    if (this.root.classList.contains('hidden')) this.beginCue(cue);

    const isCutIn = Boolean(options?.interrupted) || (turnIndex > 0 && turn.gapMs < 0);
    const info = BOOTH_SPEAKERS[turn.speaker];
    this.header.textContent = `${info.name} • ${info.role}`;
    this.header.dataset.speaker = turn.speaker;
    this.setSpeaker(turn.speaker);

    // Swap active line slot (transform-only entrance, zero mid-sentence opacity hiding)
    this.lineFlip = 1 - this.lineFlip;
    const next = this.lines[this.lineFlip];
    const prev = this.lines[1 - this.lineFlip];
    next.textContent = turn.text;
    next.dataset.speaker = turn.speaker;
    prev.classList.remove('is-current', 'is-cut-in');
    next.classList.add('is-current');

    this.clearCutInClasses();
    if (isCutIn) {
      // Force layout flush when running in a browser so consecutive cut-ins replay cleanly
      void this.root.offsetWidth;
      const dirClass = turn.speaker === 'chaos' ? 'cut-in-from-right' : 'cut-in-from-left';
      this.root.classList.add('is-cut-in', dirClass);
      this.medallions[turn.speaker].classList.add('is-cut-in');
      next.classList.add('is-cut-in');
      this.cutInTimer = window.setTimeout(() => {
        this.clearCutInClasses();
      }, CUT_IN_ANIM_MS);
    }

    this.updateAnchor();
  }

  endCue(): void {
    if (this.root.classList.contains('hidden')) return;
    this.clearCutInClasses();
    this.setVuLevels(0, 0);
    this.root.classList.add('is-leaving');
    if (this.hideTimer !== null) window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      if (this.guardTimer !== null) {
        window.clearInterval(this.guardTimer);
        this.guardTimer = null;
      }
      this.root.classList.add('hidden');
      this.root.classList.remove('is-leaving');
      this.setSpeaker(null);
      this.hideTimer = null;
    }, LEAVE_ANIM_MS);
  }

  /** At game over the HUD hides; the toast stays up (above the scoreboard) for victory / defeat banter. */
  setPhase(phase: string): void {
    this.isGameOver = phase === 'gameover';
    this.root.classList.toggle('is-gameover', this.isGameOver);
    if (!this.root.classList.contains('hidden')) {
      this.updateAnchor();
    }
  }

  /**
   * Drives per-speaker `--vu-level` CSS custom property for the Victorian brass VU ring
   * and speech-synced portrait bob. Respects `prefers-reduced-motion: reduce`.
   */
  setVuLevels(straight: number, chaos: number): void {
    const reduced = this.prefersReducedMotion();
    const values: Record<BoothSpeaker, number> = {
      straight: reduced ? 0 : Math.min(1, Math.max(0, straight)),
      chaos: reduced ? 0 : Math.min(1, Math.max(0, chaos)),
    };
    for (const sp of ['straight', 'chaos'] as const) {
      this.lastVuNumeric[sp] = values[sp];
      const formatted = values[sp].toFixed(3);
      if (formatted !== this.lastVuSent[sp]) {
        this.lastVuSent[sp] = formatted;
        this.medallions[sp].style.setProperty('--vu-level', formatted);
      }
    }
  }

  /**
   * Re-evaluates whether the primary bottom-left slot collides with any live HUD blocker.
   * When blocked, smoothly docks via transform-only transition into the unobstructed
   * upper-left compact pill rather than vanishing with `opacity: 0`.
   */
  updateAnchor(): NarratorAnchorMode {
    if (this.root.classList.contains('hidden')) return this.currentAnchor;

    if (this.currentAnchor === 'primary') {
      const ownRect = this.root.getBoundingClientRect();
      if (ownRect.height >= 64) {
        this.measuredPrimaryHeight = ownRect.height;
      }
    }

    const card = document.querySelector<HTMLElement>('.hero-status-card');
    const heroCardTop =
      card && !card.classList.contains('hidden') && !card.closest('.hidden')
        ? card.getBoundingClientRect().top
        : 0;

    const party = document.querySelector<HTMLElement>('#hud-party-roster');
    const partyRect =
      party && !party.classList.contains('hidden') && !party.closest('.hidden')
        ? party.getBoundingClientRect()
        : null;
    const partyRosterBottom = partyRect && partyRect.height > 0 ? partyRect.bottom : 0;

    const blockerRects: RectLike[] = [];
    for (const sel of TOAST_BLOCKERS) {
      for (const el of document.querySelectorAll<HTMLElement>(sel)) {
        if (el.classList.contains('hidden') || el.closest('.hidden')) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        blockerRects.push(r);
      }
    }

    const layout = resolveAnchorLayout({
      viewportWidth: typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1280,
      viewportHeight: typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 720,
      heroCardTop,
      partyRosterBottom,
      measuredPrimaryHeight: this.measuredPrimaryHeight,
      blockerRects,
      isGameOver: this.isGameOver,
    });

    this.currentAnchor = layout.mode;
    this.root.dataset.anchor = layout.mode;
    this.root.style.setProperty('--narrator-primary-bottom', `${layout.primaryBottomPx}px`);
    this.root.style.setProperty('--narrator-anchor-dy', `${layout.translateYPx}px`);
    this.root.classList.toggle('is-compact-dock', layout.mode === 'compact-top-left');
    return layout.mode;
  }

  private setSpeaker(speaker: BoothSpeaker | null): void {
    this.activeSpeaker = speaker;
    this.root.dataset.activeSpeaker = speaker ?? '';
    for (const sp of ['straight', 'chaos'] as const) {
      this.medallions[sp].classList.toggle('is-speaking', speaker === sp);
      this.medallions[sp].classList.toggle('is-listening', speaker !== null && speaker !== sp);
    }
  }

  private clearCutInClasses(): void {
    if (this.cutInTimer !== null) {
      window.clearTimeout(this.cutInTimer);
      this.cutInTimer = null;
    }
    this.root.classList.remove('is-cut-in', 'cut-in-from-left', 'cut-in-from-right');
    this.medallions.straight.classList.remove('is-cut-in');
    this.medallions.chaos.classList.remove('is-cut-in');
    for (const l of this.lines) {
      l.classList.remove('is-cut-in');
    }
  }

  private prefersReducedMotion(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
}

/** Adds booth controls to the HUD ⋮ drawer (next to SFX and Hero Voice). */
export function mountNarratorControls(drawer: HTMLElement, manager: NarratorManager): void {
  const wrap = document.createElement('div');
  wrap.className = 'narrator-controls';
  wrap.innerHTML = `
    <div class="narrator-controls-title">Commentary Booth</div>
    <button type="button" class="btn-secondary" data-narr="mute"></button>
    <button type="button" class="btn-secondary" data-narr="subs"></button>
    <label class="narrator-volume">Volume
      <input type="range" min="0" max="100" step="5" data-narr="vol" aria-label="Commentary volume" />
    </label>
  `;
  // Sit just above "Summon Miniboss" so the audio toggles stay together
  const anchor = drawer.querySelector('#btn-trigger-boss');
  drawer.insertBefore(wrap, anchor);

  const muteBtn = wrap.querySelector('[data-narr="mute"]') as HTMLButtonElement;
  const subsBtn = wrap.querySelector('[data-narr="subs"]') as HTMLButtonElement;
  const vol = wrap.querySelector('[data-narr="vol"]') as HTMLInputElement;
  const render = (): void => {
    const p = manager.preferences;
    muteBtn.textContent = `Commentary: ${p.muted ? 'OFF' : 'ON'}`;
    subsBtn.textContent = `Subtitles: ${p.subtitles ? 'ON' : 'OFF'}`;
    vol.value = String(Math.round(p.volume * 100));
  };
  muteBtn.addEventListener('click', () => {
    manager.setPrefs({ muted: !manager.preferences.muted });
    render();
  });
  subsBtn.addEventListener('click', () => {
    manager.setPrefs({ subtitles: !manager.preferences.subtitles });
    render();
  });
  vol.addEventListener('input', () => manager.setPrefs({ volume: Number(vol.value) / 100 }));
  render();
}
