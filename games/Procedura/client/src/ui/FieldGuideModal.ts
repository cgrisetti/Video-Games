/**
 * Collapsible 3-Panel Field Guide [?] Modal (PRO-11).
 * Accessible from both the Lobby header and the in-match utility drawer (⋮).
 * Zero in-match tutorial popups or tip rails; transform-only entrance.
 */
import {
  ACT2_START_SEC,
  ACT3_START_SEC,
  BASE_CHANNEL_DURATION,
  COLLAPSE_FULL_DPS,
  COLLAPSE_WARNING_DPS,
  EARLY_IGNITION_REQUIRED_ACES,
  MATCH_DECK_CONFIG,
  MATCH_HARD_CAP_SEC,
  OBJECTIVE_TELEGRAPH_SEC,
  OBJECTIVE_TIMES,
  PASS_CHANNEL_DURATION,
} from '../../../shared/balance/pacing.js';
import { ALL_DECK_THEMES_LIST } from '../../../shared/themedDecks.js';
import { getWorldBossForDeck } from '../../../shared/worldBosses.js';

export type FieldGuidePanelId = 'pacing' | 'decks' | 'extraction';

export interface FieldGuideControlBind {
  keys: string;
  action: string;
}

export interface FieldGuideDeckSummary {
  id: string;
  name: string;
  bossName: string;
  accentColor: string;
}

export interface FieldGuideData {
  activeDeckCount: number;
  archetypesPerDeck: number;
  cardsPerShoe: number;
  totalArchetypes: number;
  acesPerDeck: number;
  mapSocketCount: number;
  mapTileCap: number;
  mapChasmCount: number;
  act1Range: string;
  act2Range: string;
  act3Range: string;
  drawbridgeTime: string;
  hardCapTime: string;
  objectiveTimesFormatted: string[];
  objectiveTelegraphSec: number;
  earlyIgnitionAces: number;
  collapseWarningDps: number;
  collapseFullDps: number;
  boardingPassSec: number;
  stealChannelSec: number;
  decks: FieldGuideDeckSummary[];
  controls: FieldGuideControlBind[];
}

export function formatGuideClock(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/** Returns true only when ?dev=1 is present in the URL query string. */
export function isDevTelemetryEnabled(search: string): boolean {
  try {
    return new URLSearchParams(search).get('dev') === '1';
  } catch {
    return false;
  }
}

export function buildFieldGuideData(): FieldGuideData {
  const activeDeckCount = ALL_DECK_THEMES_LIST.length;
  const archetypesPerDeck = MATCH_DECK_CONFIG.pokerArchetypeCount;
  const cardsPerShoe = MATCH_DECK_CONFIG.curatedDeckSize;
  const acesPerDeck = MATCH_DECK_CONFIG.targetLandmarks;
  const totalArchetypes = activeDeckCount * archetypesPerDeck;

  const drawbridgeTime = formatGuideClock(ACT2_START_SEC);
  const act3StartTime = formatGuideClock(ACT3_START_SEC);
  const hardCapTime = formatGuideClock(MATCH_HARD_CAP_SEC);

  const decks: FieldGuideDeckSummary[] = ALL_DECK_THEMES_LIST.map((deck) => ({
    id: deck.id,
    name: deck.name.replace(/^The\s+/i, ''),
    bossName: getWorldBossForDeck(deck.id).name.split(',')[0].split(' the ')[0],
    accentColor: deck.accentColor,
  }));

  const controls: FieldGuideControlBind[] = [
    { keys: 'WASD', action: 'Move Hero' },
    { keys: 'LMB', action: 'Basic Attack' },
    { keys: 'Q / RMB', action: 'Skill 1 / Skill 2' },
    { keys: 'E / R', action: 'Skill 3 / Ult (Lv 4)' },
    { keys: 'F', action: 'Interact / Waystone' },
    { keys: 'K', action: 'Skill Tree' },
    { keys: '1 / 2', action: 'Quick-Learn Branch' },
    { keys: 'B', action: 'Fountain Shop' },
    { keys: 'G / H', action: 'Play Event Cards' },
    { keys: 'M / T', action: 'Map / Rotate Tile' },
  ];

  return {
    activeDeckCount,
    archetypesPerDeck,
    cardsPerShoe,
    totalArchetypes,
    acesPerDeck,
    mapSocketCount: 19,
    mapTileCap: 17,
    mapChasmCount: 2,
    act1Range: `0:00–${drawbridgeTime}`,
    act2Range: `${drawbridgeTime}–${act3StartTime}`,
    act3Range: `${act3StartTime}–${hardCapTime}`,
    drawbridgeTime,
    hardCapTime,
    objectiveTimesFormatted: OBJECTIVE_TIMES.map((s) => formatGuideClock(s)),
    objectiveTelegraphSec: OBJECTIVE_TELEGRAPH_SEC,
    earlyIgnitionAces: EARLY_IGNITION_REQUIRED_ACES,
    collapseWarningDps: COLLAPSE_WARNING_DPS,
    collapseFullDps: COLLAPSE_FULL_DPS,
    boardingPassSec: PASS_CHANNEL_DURATION,
    stealChannelSec: BASE_CHANNEL_DURATION,
    decks,
    controls,
  };
}

function escapeHtml(str: string): string {
  return str.replace(/[&<>"']/g, (ch) => {
    const map: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return map[ch] ?? ch;
  });
}

const COMPASS_CREST_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true">
  <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="1.6"/>
  <path d="M12 3.5L14.2 9.8L20.5 12L14.2 14.2L12 20.5L9.8 14.2L3.5 12L9.8 9.8Z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
  <circle cx="12" cy="12" r="1.8" fill="currentColor"/>
</svg>`;

export function renderFieldGuideMarkup(data: FieldGuideData = buildFieldGuideData()): string {
  const deckChipsHtml = data.decks
    .map(
      (deck) => `
      <div class="fg-deck-chip" style="--deck-accent: ${escapeHtml(deck.accentColor)};">
        <div class="fg-deck-chip-name">${escapeHtml(deck.name)}</div>
        <div class="fg-deck-chip-boss">Boss: ${escapeHtml(deck.bossName)}</div>
      </div>`
    )
    .join('');

  const bindsHtml = data.controls
    .map(
      (bind) => `
      <div class="fg-bind-row">
        <span class="fg-keycap">${escapeHtml(bind.keys)}</span>
        <span class="fg-bind-desc">${escapeHtml(bind.action)}</span>
      </div>`
    )
    .join('');

  return `
    <div class="field-guide-modal" role="dialog" aria-modal="true" aria-labelledby="fg-modal-title">
      <div class="fg-modal-header">
        <div class="fg-brand">
          <div class="fg-crest">${COMPASS_CREST_SVG}</div>
          <div>
            <h2 id="fg-modal-title" class="fg-title">EXPEDITION FIELD GUIDE</h2>
            <div class="fg-subtitle">2v2 Extraction Brawler &bull; ${data.mapSocketCount}-Tile Hex-Diamond (${data.mapTileCap}-Tile Cap) &bull; ${data.hardCapTime} Cap</div>
          </div>
        </div>
        <div class="fg-header-actions">
          <button type="button" class="fg-toggle-all-btn" data-fg-action="toggle-all">Collapse All</button>
          <button type="button" class="fg-close-btn" data-fg-action="close" aria-label="Close Field Guide">&times;</button>
        </div>
      </div>

      <div class="fg-panels-grid">
        <!-- PANEL I: ACT 1-3 TIMELINE -->
        <section class="fg-panel" data-fg-panel="pacing">
          <button type="button" class="fg-panel-head" aria-expanded="true" data-fg-toggle="pacing">
            <span class="fg-panel-head-left">
              <span class="fg-panel-num">I</span>
              <span class="fg-panel-title">Act 1&ndash;3 Timeline</span>
            </span>
            <span class="fg-panel-chevron" aria-hidden="true">&#9662;</span>
          </button>
          <div class="fg-panel-body">
            <div class="fg-timeline-bar" aria-hidden="true">
              <span class="fg-timeline-seg act1"></span>
              <span class="fg-timeline-seg act2"></span>
              <span class="fg-timeline-seg act3"></span>
            </div>

            <div class="fg-act-card act1">
              <div class="fg-act-head">
                <span class="fg-act-name">Act 1 &middot; Land Grab</span>
                <span class="fg-act-time">${escapeHtml(data.act1Range)}</span>
              </div>
              <ul class="fg-bullets">
                <li>Hemisphere-locked PvE: clear camps, claim Waystones, hit Lv 4 Ult.</li>
                <li>Drawbridge at <strong>(0, 0)</strong> drops at <strong>${escapeHtml(data.drawbridgeTime)}</strong>.</li>
              </ul>
            </div>

            <div class="fg-act-card act2">
              <div class="fg-act-head">
                <span class="fg-act-name">Act 2 &middot; Turf War</span>
                <span class="fg-act-time">${escapeHtml(data.act2Range)}</span>
              </div>
              <ul class="fg-bullets">
                <li>Cross-map PvP &amp; midline auto-bridges open.</li>
                <li>Objectives spawn at <strong>${escapeHtml(data.objectiveTimesFormatted.join(' / '))}</strong> (${data.objectiveTelegraphSec}s warning).</li>
                <li>Early Crucible Ignition: <strong>${data.mapTileCap}</strong> tiles + <strong>${data.earlyIgnitionAces}/${data.acesPerDeck} Aces</strong> claimed.</li>
              </ul>
            </div>

            <div class="fg-act-card act3">
              <div class="fg-act-head">
                <span class="fg-act-name">Act 3 &middot; Crucible &amp; Collapse Fog</span>
                <span class="fg-act-time">${escapeHtml(data.act3Range)}</span>
              </div>
              <ul class="fg-bullets">
                <li>World Boss awakens at <strong>(0, 0)</strong>; Collapse Fog ramps <strong>${data.collapseWarningDps} &rarr; ${data.collapseFullDps} HP/s</strong>.</li>
                <li>Board the Sky-Zeppelin or win the <strong>${escapeHtml(data.hardCapTime)}</strong> Manifest Score cap.</li>
              </ul>
            </div>
          </div>
        </section>

        <!-- PANEL II: 18-CARD POKER DECK & WAYSTONE DRAFTING -->
        <section class="fg-panel" data-fg-panel="decks">
          <button type="button" class="fg-panel-head" aria-expanded="true" data-fg-toggle="decks">
            <span class="fg-panel-head-left">
              <span class="fg-panel-num">II</span>
              <span class="fg-panel-title">Poker Decks &amp; Waystones</span>
            </span>
            <span class="fg-panel-chevron" aria-hidden="true">&#9662;</span>
          </button>
          <div class="fg-panel-body">
            <div class="fg-stat-grid">
              <div class="fg-stat-box">
                <div class="fg-stat-val">${data.activeDeckCount} Decks &middot; ${data.totalArchetypes}</div>
                <div class="fg-stat-lbl">${data.archetypesPerDeck} archetypes / ${data.cardsPerShoe}-card shoe</div>
              </div>
              <div class="fg-stat-box">
                <div class="fg-stat-val">${data.mapSocketCount}-Tile Diamond</div>
                <div class="fg-stat-lbl">${data.mapTileCap}-tile cap &middot; ${data.mapChasmCount} chasms</div>
              </div>
            </div>

            <div class="fg-subhead">${data.cardsPerShoe}-Card Poker Shoe</div>
            <ul class="fg-bullets">
              <li><strong>8 Workhorses</strong> (4&times;2) &middot; <strong>6 Face Cards</strong> &middot; <strong>${data.acesPerDeck} Named Aces</strong> (World Echoes).</li>
              <li>Opening draft places initial frontier tiles; Waystone Chests <strong>[F]</strong> draft tiles in stasis up to the <strong>${data.mapTileCap}-tile cap</strong>.</li>
              <li>Rotate tiles with <strong>[Q]</strong> / <strong>[T]</strong> or scroll wheel to create flank loops.</li>
            </ul>

            <div class="fg-subhead">${data.activeDeckCount} Active Themed Decks</div>
            <div class="fg-deck-chips">${deckChipsHtml}</div>
          </div>
        </section>

        <!-- PANEL III: CRUCIBLE BOSS, ZEPPELIN & CONTROLS -->
        <section class="fg-panel" data-fg-panel="extraction">
          <button type="button" class="fg-panel-head" aria-expanded="true" data-fg-toggle="extraction">
            <span class="fg-panel-head-left">
              <span class="fg-panel-num">III</span>
              <span class="fg-panel-title">Crucible, Zeppelin &amp; Controls</span>
            </span>
            <span class="fg-panel-chevron" aria-hidden="true">&#9662;</span>
          </button>
          <div class="fg-panel-body">
            <div class="fg-subhead">Sky-Zeppelin Extraction at (0, 0)</div>
            <div class="fg-channel-compare">
              <div class="fg-channel-pill pass">
                <div class="fg-channel-time">${data.boardingPassSec.toFixed(1)}s</div>
                <div class="fg-channel-label">Boarding Pass</div>
                <div class="fg-channel-note">Dropped by World Boss</div>
              </div>
              <div class="fg-channel-pill steal">
                <div class="fg-channel-time">${data.stealChannelSec.toFixed(1)}s</div>
                <div class="fg-channel-label">Unassisted Steal</div>
                <div class="fg-channel-note">Contest without Pass</div>
              </div>
            </div>
            <ul class="fg-bullets">
              <li>Claimed Ace Landmarks grant Act 3 <strong>World Echoes</strong> &amp; Fog safe-corridors.</li>
            </ul>

            <div class="fg-subhead">Core Keybinds</div>
            <div class="fg-binds-grid">${bindsHtml}</div>
          </div>
        </section>
      </div>

      <div class="fg-modal-footer">
        <span>Click any panel header to collapse or expand &bull; Available anytime via Lobby [?] or in-match &#8942; menu.</span>
        <span>Press <strong>Esc</strong> or <strong>?</strong> to close</span>
      </div>
    </div>
  `;
}

export class FieldGuideModal {
  private readonly backdrop: HTMLDivElement;
  private readonly modalEl: HTMLElement;
  private readonly toggleAllBtn: HTMLButtonElement | null;
  private readonly collapsed = new Set<FieldGuidePanelId>();
  private openState = false;

  constructor(parent: HTMLElement = document.body, data: FieldGuideData = buildFieldGuideData()) {
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'field-guide-modal';
    this.backdrop.className = 'field-guide-backdrop hidden';
    this.backdrop.innerHTML = renderFieldGuideMarkup(data);
    parent.appendChild(this.backdrop);

    this.modalEl = this.backdrop.querySelector('.field-guide-modal') as HTMLElement;
    this.toggleAllBtn = this.backdrop.querySelector(
      '[data-fg-action="toggle-all"]'
    ) as HTMLButtonElement | null;

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) {
        this.close();
      }
    });

    const closeBtn = this.backdrop.querySelector('[data-fg-action="close"]');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => this.close());
    }

    if (this.toggleAllBtn) {
      this.toggleAllBtn.addEventListener('click', () => this.toggleAllPanels());
    }

    const panelToggleBtns = this.backdrop.querySelectorAll<HTMLButtonElement>('[data-fg-toggle]');
    panelToggleBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const panelId = btn.dataset.fgToggle as FieldGuidePanelId | undefined;
        if (panelId) this.togglePanel(panelId);
      });
    });
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public open(): void {
    if (this.openState) return;
    this.openState = true;
    this.backdrop.classList.remove('hidden');
    if (this.modalEl) {
      this.modalEl.classList.remove('field-guide-modal--enter');
      void this.modalEl.offsetWidth;
      this.modalEl.classList.add('field-guide-modal--enter');
    }
  }

  public close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.backdrop.classList.add('hidden');
  }

  public toggle(): void {
    if (this.openState) this.close();
    else this.open();
  }

  public isPanelCollapsed(panelId: FieldGuidePanelId): boolean {
    return this.collapsed.has(panelId);
  }

  public setPanelCollapsed(panelId: FieldGuidePanelId, isCollapsed: boolean): void {
    if (isCollapsed) this.collapsed.add(panelId);
    else this.collapsed.delete(panelId);

    const panelEl = this.backdrop.querySelector(`[data-fg-panel="${panelId}"]`);
    const btnEl = this.backdrop.querySelector(`[data-fg-toggle="${panelId}"]`);
    if (panelEl) {
      panelEl.classList.toggle('is-collapsed', isCollapsed);
    }
    if (btnEl) {
      btnEl.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
    }
    this.syncToggleAllLabel();
  }

  public togglePanel(panelId: FieldGuidePanelId): void {
    this.setPanelCollapsed(panelId, !this.collapsed.has(panelId));
  }

  public toggleAllPanels(): void {
    const allIds: FieldGuidePanelId[] = ['pacing', 'decks', 'extraction'];
    const shouldCollapse = this.collapsed.size < allIds.length;
    for (const id of allIds) {
      this.setPanelCollapsed(id, shouldCollapse);
    }
  }

  private syncToggleAllLabel(): void {
    if (!this.toggleAllBtn) return;
    this.toggleAllBtn.textContent = this.collapsed.size >= 3 ? 'Expand All' : 'Collapse All';
  }
}
