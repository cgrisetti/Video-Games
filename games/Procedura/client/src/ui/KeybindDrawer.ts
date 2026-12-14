/**
 * Compact Keybind & Cast-Mode Customization Drawer (PRO-13).
 *
 * Accessible from both the Lobby header and the in-match utility drawer (⋮).
 * Uses canonical #120E0A warm soot-slate / antique-brass styling with
 * transform-only entrance (zero opacity fade-in). All edits persist and
 * take effect immediately.
 */
import '../styles/keybind-drawer.css';
import {
  ABILITY2_PRESET_CODES,
  ABILITY3_PRESET_CODES,
  CAST_MODE_CHANGED_EVENT,
  CAST_MODE_OPTIONS,
  CAST_MODE_STORAGE_KEY,
  KEYBIND_STORAGE_KEY,
  formatKeycap,
  mouseButtonToCode,
  type BindMutationResult,
  type BindingSlot,
  type CastMode,
  type KeybindStore,
  type RebindableAction,
} from '../input/KeybindStore';

interface CaptureTarget {
  action: RebindableAction;
  slot: BindingSlot;
}

interface NoticeState {
  tone: 'info' | 'warn';
  text: string;
}

export class KeybindDrawer {
  private readonly store: KeybindStore;
  private readonly backdrop: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private captureTarget: CaptureTarget | null = null;
  private notice: NoticeState | null = null;
  private openState = false;
  private unsubscribeStore: (() => void) | null = null;

  private readonly onCaptureKeyDown = (e: KeyboardEvent): void => {
    if (!this.captureTarget) return;
    e.preventDefault();
    e.stopImmediatePropagation();

    if (e.code === 'Escape') {
      this.captureTarget = null;
      this.notice = { tone: 'info', text: 'Rebind cancelled.' };
      this.render();
      return;
    }

    const { action, slot } = this.captureTarget;
    this.captureTarget = null;
    const result = this.store.setBinding(action, slot, e.code);
    this.applyMutationNotice(result);
    this.render();
  };

  private readonly onCaptureMouseDown = (e: MouseEvent): void => {
    if (!this.captureTarget) return;
    e.preventDefault();
    e.stopImmediatePropagation();

    const code = mouseButtonToCode(e.button);
    const { action, slot } = this.captureTarget;
    this.captureTarget = null;

    if (!code) {
      this.notice = { tone: 'warn', text: 'Unsupported mouse button.' };
      this.render();
      return;
    }

    const result = this.store.setBinding(action, slot, code);
    this.applyMutationNotice(result);
    this.render();
  };

  private readonly onCaptureContextMenu = (e: MouseEvent): void => {
    if (!this.captureTarget) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  private readonly onDrawerAuxClick = (e: MouseEvent): void => {
    if (!this.openState) return;
    if (e.button >= 3) {
      e.preventDefault();
    }
  };

  private readonly onExternalStorageSync = (e: StorageEvent): void => {
    if (e.key === CAST_MODE_STORAGE_KEY || e.key === KEYBIND_STORAGE_KEY) {
      this.store.syncFromStorage();
      if (this.openState) this.render();
    }
  };

  private readonly onExternalCastModeEvent = (): void => {
    this.store.syncFromStorage();
    if (this.openState) this.render();
  };

  constructor(store: KeybindStore, parent: HTMLElement = document.body) {
    this.store = store;

    this.backdrop = document.createElement('div');
    this.backdrop.id = 'keybind-drawer-backdrop';
    this.backdrop.className = 'keybind-drawer-backdrop hidden';
    this.backdrop.setAttribute('role', 'dialog');
    this.backdrop.setAttribute('aria-modal', 'true');
    this.backdrop.setAttribute('aria-label', 'Controls and Keybinds');

    this.panel = document.createElement('div');
    this.panel.id = 'keybind-drawer';
    this.panel.className = 'keybind-drawer';
    this.backdrop.appendChild(this.panel);
    parent.appendChild(this.backdrop);

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop && !this.captureTarget) {
        this.close();
      }
    });

    this.panel.addEventListener('click', (e) => this.handlePanelClick(e));

    this.unsubscribeStore = this.store.subscribe(() => {
      if (this.openState) this.render();
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', this.onExternalStorageSync);
      window.addEventListener(CAST_MODE_CHANGED_EVENT, this.onExternalCastModeEvent);
      window.addEventListener('auxclick', this.onDrawerAuxClick, true);
    }
  }

  isOpen(): boolean {
    return this.openState;
  }

  isCapturing(): boolean {
    return this.captureTarget !== null;
  }

  open(): void {
    this.store.syncFromStorage();
    this.openState = true;
    this.captureTarget = null;
    this.render();
    this.backdrop.classList.remove('hidden', 'is-entering');
    void this.panel.offsetWidth;
    this.backdrop.classList.add('is-entering');
  }

  close(): void {
    this.stopCaptureListeners();
    this.captureTarget = null;
    this.openState = false;
    this.backdrop.classList.add('hidden');
    this.backdrop.classList.remove('is-entering');
  }

  toggle(): void {
    if (this.openState) {
      this.close();
    } else {
      this.open();
    }
  }

  dispose(): void {
    this.close();
    this.unsubscribeStore?.();
    this.unsubscribeStore = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', this.onExternalStorageSync);
      window.removeEventListener(CAST_MODE_CHANGED_EVENT, this.onExternalCastModeEvent);
      window.removeEventListener('auxclick', this.onDrawerAuxClick, true);
    }
    this.backdrop.remove();
  }

  private startCapture(action: RebindableAction, slot: BindingSlot): void {
    if (
      this.captureTarget &&
      this.captureTarget.action === action &&
      this.captureTarget.slot === slot
    ) {
      this.stopCaptureListeners();
      this.captureTarget = null;
      this.notice = null;
      this.render();
      return;
    }

    this.captureTarget = { action, slot };
    this.notice = {
      tone: 'info',
      text: 'Press any key or mouse button (RMB / Mouse4) to bind, or Esc to cancel.',
    };
    this.startCaptureListeners();
    this.render();
  }

  private startCaptureListeners(): void {
    if (typeof window === 'undefined') return;
    window.addEventListener('keydown', this.onCaptureKeyDown, true);
    window.addEventListener('mousedown', this.onCaptureMouseDown, true);
    window.addEventListener('contextmenu', this.onCaptureContextMenu, true);
  }

  private stopCaptureListeners(): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.onCaptureKeyDown, true);
    window.removeEventListener('mousedown', this.onCaptureMouseDown, true);
    window.removeEventListener('contextmenu', this.onCaptureContextMenu, true);
  }

  private applyMutationNotice(result: BindMutationResult): void {
    this.stopCaptureListeners();
    if (result.status === 'blocked') {
      this.notice = {
        tone: 'warn',
        text: result.warning ?? 'That key cannot be bound.',
      };
    } else if (result.warning) {
      this.notice = {
        tone: 'info',
        text: result.warning,
      };
    } else if (result.status === 'bound') {
      this.notice = null;
    }
  }

  private handlePanelClick(e: MouseEvent): void {
    if (this.captureTarget) return;
    const btn = (e.target as HTMLElement | null)?.closest('button') as HTMLButtonElement | null;
    if (!btn) return;

    const act = btn.dataset.kbCmd;
    if (!act) return;

    if (act === 'close') {
      this.close();
      return;
    }

    if (act === 'reset') {
      this.store.resetToDefaults();
      this.notice = {
        tone: 'info',
        text: 'Restored Stage 3 Q11 defaults (RMB+Shift, E+Space, R, F, G/H, Hybrid).',
      };
      this.render();
      return;
    }

    if (act === 'cast-mode') {
      const mode = btn.dataset.mode as CastMode | undefined;
      if (mode) {
        this.store.setCastMode(mode);
        this.notice = null;
        this.render();
      }
      return;
    }

    if (act === 'event-preset') {
      const preset = btn.dataset.preset as 'gh' | '34' | undefined;
      if (preset) {
        const res = this.store.setEventCardsPreset(preset);
        this.notice = res.warnings.length > 0
          ? { tone: 'info', text: res.warnings.join(' ') }
          : null;
        this.render();
      }
      return;
    }

    if (act === 'preset-key') {
      const action = btn.dataset.action as RebindableAction | undefined;
      const code = btn.dataset.code;
      if (action && code) {
        const result = this.store.setBinding(action, 'primary', code);
        this.applyMutationNotice(result);
        this.render();
      }
      return;
    }

    if (act === 'capture') {
      const action = btn.dataset.action as RebindableAction | undefined;
      const slot = btn.dataset.slot as BindingSlot | undefined;
      if (action && slot) {
        this.startCapture(action, slot);
      }
      return;
    }

    if (act === 'clear-alt') {
      const action = btn.dataset.action as RebindableAction | undefined;
      if (action) {
        const result = this.store.setBinding(action, 'alt', null);
        this.applyMutationNotice(result);
        this.render();
      }
    }
  }

  private renderCaptureBtn(
    action: RebindableAction,
    slot: BindingSlot,
    code: string | null
  ): string {
    const isCapturing =
      this.captureTarget?.action === action && this.captureTarget?.slot === slot;
    const isAlt = slot === 'alt';
    const label = isCapturing
      ? 'Press Key...'
      : code
        ? formatKeycap(code)
        : '+ Alt';
    const classes = [
      'kb-key-btn',
      isAlt ? 'kb-key-btn--alt' : '',
      isAlt && !code ? 'is-empty' : '',
      isCapturing ? 'is-capturing' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const title = isAlt
      ? 'Click to bind alternate key'
      : 'Click to rebind primary key';
    return `<button type="button" class="${classes}" data-kb-cmd="capture" data-action="${action}" data-slot="${slot}" title="${title}">${label}</button>`;
  }

  private render(): void {
    const p = this.store.getProfile();
    const activeCast =
      CAST_MODE_OPTIONS.find((o) => o.mode === p.castMode) ?? CAST_MODE_OPTIONS[0];
    const eventPreset = this.store.getEventCardsPreset();
    const isDefault = this.store.isDefaultProfile();

    const castBtns = CAST_MODE_OPTIONS.map(
      (opt) => `
        <button
          type="button"
          class="kb-seg-btn ${p.castMode === opt.mode ? 'is-active' : ''}"
          data-kb-cmd="cast-mode"
          data-mode="${opt.mode}"
          aria-pressed="${p.castMode === opt.mode}"
        >${opt.label}</button>`
    ).join('');

    const ab2Presets = ABILITY2_PRESET_CODES.map((code) => {
      const active = p.ability2.primary === code;
      const label = code === 'Mouse3' ? 'Mouse4' : formatKeycap(code);
      return `<button type="button" class="kb-preset-pill ${active ? 'is-active' : ''}" data-kb-cmd="preset-key" data-action="ability2" data-code="${code}">${label}</button>`;
    }).join('');

    const ab3Presets = ABILITY3_PRESET_CODES.map((code) => {
      const active = p.ability3.primary === code;
      return `<button type="button" class="kb-preset-pill ${active ? 'is-active' : ''}" data-kb-cmd="preset-key" data-action="ability3" data-code="${code}">${formatKeycap(code)}</button>`;
    }).join('');

    const noticeHtml = this.notice
      ? `<div class="kb-notice tone-${this.notice.tone}" role="status" aria-live="polite">${escapeHtml(this.notice.text)}</div>`
      : '<div class="kb-notice hidden" role="status" aria-live="polite"></div>';

    this.panel.innerHTML = `
      <div class="kb-header">
        <div>
          <h2 class="kb-title">Controls &amp; Keybinds</h2>
          <div class="kb-subtitle">Updates HUD keycaps &amp; casting immediately</div>
        </div>
        <button type="button" class="kb-close-btn" data-kb-cmd="close" aria-label="Close Controls Drawer">&times;</button>
      </div>

      ${noticeHtml}

      <div class="kb-body">
        <section class="kb-section" aria-label="Cast Mode">
          <div class="kb-section-head">
            <span class="kb-section-title">Cast Mode</span>
            <span class="kb-section-hint">Q11 Default: Hybrid</span>
          </div>
          <div class="kb-segmented">${castBtns}</div>
          <div class="kb-cast-summary">${escapeHtml(activeCast.summary)}</div>
        </section>

        <section class="kb-section" aria-label="Protected Core Controls">
          <div class="kb-locked-strip" title="Movement and core attacks are protected from being unbound">
            <span class="kb-locked-chip"><strong>WASD</strong> Move (Locked)</span>
            <span class="kb-locked-chip">&bull; <strong>LMB</strong> Attack</span>
            <span class="kb-locked-chip">&bull; <strong>Q</strong> Ability 1</span>
          </div>
        </section>

        <section class="kb-section" aria-label="Combat & World Bindings">
          <div class="kb-section-head">
            <span class="kb-section-title">Abilities &amp; Interact</span>
            <span class="kb-section-hint">Click any keycap to rebind</span>
          </div>

          <div class="kb-row" data-kb-row="ability2">
            <div class="kb-row-main">
              <div class="kb-row-label">
                <span class="kb-row-name">Ability 2 (W-Slot)</span>
                <span class="kb-row-sub">Q11 Default: RMB + Shift</span>
              </div>
              <div class="kb-bind-controls">
                ${this.renderCaptureBtn('ability2', 'primary', p.ability2.primary)}
                ${this.renderCaptureBtn('ability2', 'alt', p.ability2.alt)}
                ${
                  p.ability2.alt
                    ? '<button type="button" class="kb-clear-alt-btn" data-kb-cmd="clear-alt" data-action="ability2" title="Clear alternate bind">&times;</button>'
                    : ''
                }
              </div>
            </div>
            <div class="kb-presets">
              <span class="kb-presets-label">Quick:</span>
              ${ab2Presets}
            </div>
          </div>

          <div class="kb-row" data-kb-row="ability3">
            <div class="kb-row-main">
              <div class="kb-row-label">
                <span class="kb-row-name">Ability 3 (E-Slot)</span>
                <span class="kb-row-sub">Q11 Default: E + Space</span>
              </div>
              <div class="kb-bind-controls">
                ${this.renderCaptureBtn('ability3', 'primary', p.ability3.primary)}
                ${this.renderCaptureBtn('ability3', 'alt', p.ability3.alt)}
                ${
                  p.ability3.alt
                    ? '<button type="button" class="kb-clear-alt-btn" data-kb-cmd="clear-alt" data-action="ability3" title="Clear alternate bind">&times;</button>'
                    : ''
                }
              </div>
            </div>
            <div class="kb-presets">
              <span class="kb-presets-label">Quick:</span>
              ${ab3Presets}
            </div>
          </div>

          <div class="kb-row" data-kb-row="ultimate">
            <div class="kb-row-main">
              <div class="kb-row-label">
                <span class="kb-row-name">Ultimate (R-Slot)</span>
                <span class="kb-row-sub">Unlocks Lv.4 &bull; Default: R</span>
              </div>
              <div class="kb-bind-controls">
                ${this.renderCaptureBtn('ultimate', 'primary', p.ultimate.primary)}
              </div>
            </div>
          </div>

          <div class="kb-row" data-kb-row="interact">
            <div class="kb-row-main">
              <div class="kb-row-label">
                <span class="kb-row-name">Interact</span>
                <span class="kb-row-sub">Waystone Chests &amp; Landmark Shops &bull; Default: F</span>
              </div>
              <div class="kb-bind-controls">
                ${this.renderCaptureBtn('interact', 'primary', p.interact.primary)}
              </div>
            </div>
          </div>

          <div class="kb-row" data-kb-row="eventCards">
            <div class="kb-row-main">
              <div class="kb-row-label">
                <span class="kb-row-name">Event Cards (1 &amp; 2)</span>
                <span class="kb-row-sub">Q11 Default: G / H (or 3 / 4)</span>
              </div>
              <div class="kb-bind-controls">
                ${this.renderCaptureBtn('eventCard1', 'primary', p.eventCard1.primary)}
                ${this.renderCaptureBtn('eventCard2', 'primary', p.eventCard2.primary)}
              </div>
            </div>
            <div class="kb-segmented kb-segmented--two">
              <button
                type="button"
                class="kb-seg-btn ${eventPreset === 'gh' ? 'is-active' : ''}"
                data-kb-cmd="event-preset"
                data-preset="gh"
                aria-pressed="${eventPreset === 'gh'}"
              >G / H (Default)</button>
              <button
                type="button"
                class="kb-seg-btn ${eventPreset === '34' ? 'is-active' : ''}"
                data-kb-cmd="event-preset"
                data-preset="34"
                aria-pressed="${eventPreset === '34'}"
              >3 / 4</button>
            </div>
          </div>
        </section>
      </div>

      <div class="kb-footer">
        <button
          id="btn-keybind-reset"
          type="button"
          class="kb-reset-btn"
          data-kb-cmd="reset"
          ${isDefault ? 'disabled' : ''}
        >Reset to Defaults</button>
        <button type="button" class="kb-done-btn" data-kb-cmd="close">Done</button>
      </div>
    `;
  }
}

/**
 * Mounts KeybindDrawer entrypoints into BOTH the Lobby header and the in-match
 * utility drawer (⋮), keeping client/index.html untouched for effortless merges.
 */
export function mountKeybindTriggers(
  drawer: KeybindDrawer,
  hudUtilityDrawer: HTMLElement | null
): { lobbyButton: HTMLButtonElement | null; hudButton: HTMLButtonElement | null } {
  let lobbyButton: HTMLButtonElement | null = null;
  let hudButton: HTMLButtonElement | null = null;

  // 1. Lobby header button (placed beside Room popover)
  const roomWrap = document.querySelector('#lobby-overlay .lobby-header .room-popover-wrap');
  if (roomWrap?.parentElement && !document.getElementById('btn-lobby-keybinds')) {
    lobbyButton = document.createElement('button');
    lobbyButton.id = 'btn-lobby-keybinds';
    lobbyButton.type = 'button';
    lobbyButton.className = 'btn-secondary kb-trigger-btn';
    lobbyButton.title = 'Customize Keybinds & Cast Mode';
    lobbyButton.innerHTML = '&#9000; Controls';
    lobbyButton.addEventListener('click', (e) => {
      e.stopPropagation();
      drawer.toggle();
    });
    roomWrap.parentElement.insertBefore(lobbyButton, roomWrap);
  }

  // 2. In-match utility drawer (⋮) button
  if (hudUtilityDrawer && !document.getElementById('btn-hud-keybinds')) {
    hudButton = document.createElement('button');
    hudButton.id = 'btn-hud-keybinds';
    hudButton.type = 'button';
    hudButton.className = 'btn-secondary';
    hudButton.textContent = 'Controls & Keybinds';
    hudButton.addEventListener('click', (e) => {
      e.stopPropagation();
      hudUtilityDrawer.classList.add('hidden');
      drawer.open();
    });
    const anchor = hudUtilityDrawer.querySelector('#btn-return-lobby');
    if (anchor) {
      hudUtilityDrawer.insertBefore(hudButton, anchor);
    } else {
      hudUtilityDrawer.appendChild(hudButton);
    }
  }

  return { lobbyButton, hudButton };
}

function escapeHtml(str: string): string {
  return str.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return ch;
    }
  });
}
