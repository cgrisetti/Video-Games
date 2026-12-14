import type { ActionSlotTooltipData } from './actionBarSlots.js';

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

/**
 * Floating rich hover tooltip for the 5-slot MOBA skillbar.
 * Displays ability name, keycap/input hint, cast mode badge, cooldown, range, and full copy.
 */
export class SkillbarTooltipController {
  private readonly el: HTMLDivElement;
  private lastSig = '';

  constructor(parent: HTMLElement = document.body) {
    const el = document.createElement('div');
    el.id = 'skillbar-ability-tooltip';
    el.className = 'skillbar-ability-tooltip hidden';
    el.setAttribute('role', 'tooltip');
    parent.appendChild(el);
    this.el = el;
  }

  public show(data: ActionSlotTooltipData, anchorEl: HTMLElement): void {
    const sig = `${data.title}|${data.keycap}|${data.castModeBadge}|${data.cooldownText}|${data.lockedReason ?? ''}`;
    if (sig !== this.lastSig) {
      this.lastSig = sig;
      const modeCls = data.castMode === 'indicator' ? 'is-indicator' : 'is-instant';
      this.el.innerHTML = `
        <div class="sbt-head">
          <span class="sbt-title">${escapeHtml(data.title)}</span>
          <span class="sbt-mode-badge ${modeCls}">${escapeHtml(data.castModeBadge)}</span>
        </div>
        <div class="sbt-meta tabular">
          <span class="sbt-key-pill">${escapeHtml(data.inputHint)}</span>
          <span class="sbt-cd-pill">${escapeHtml(data.cooldownText)}</span>
          <span class="sbt-range-pill">${escapeHtml(data.rangeText)}</span>
        </div>
        <div class="sbt-summary">${escapeHtml(data.summary)}</div>
        <div class="sbt-details">${escapeHtml(data.details)}</div>
        <div class="sbt-cast-hint">${escapeHtml(data.castModeHint)}</div>
        ${data.lockedReason ? `<div class="sbt-locked">${escapeHtml(data.lockedReason)}</div>` : ''}
      `;
    }

    this.el.classList.remove('hidden');
    const rect = anchorEl.getBoundingClientRect();
    const tipWidth = Math.min(310, window.innerWidth - 24);
    const centerX = rect.left + rect.width * 0.5;
    const clampedLeft = Math.max(12, Math.min(window.innerWidth - tipWidth - 12, centerX - tipWidth * 0.5));
    const bottomOffset = Math.max(16, window.innerHeight - rect.top + 12);
    this.el.style.left = `${Math.round(clampedLeft)}px`;
    this.el.style.bottom = `${Math.round(bottomOffset)}px`;
  }

  public hide(): void {
    if (!this.el.classList.contains('hidden')) {
      this.el.classList.add('hidden');
    }
  }
}

/**
 * Immediate in-match WebSocket disconnect / reconnecting banner.
 * Appears synchronously on socket `disconnect`, updates with reconnect attempts,
 * and confirms restoration on `connect` / `welcome`.
 */
export class DisconnectBannerController {
  private readonly el: HTMLDivElement;
  private readonly titleEl: HTMLSpanElement;
  private readonly subEl: HTMLSpanElement;
  private readonly reloadBtn: HTMLButtonElement;
  private disconnected = false;
  private hideTimer: number | null = null;

  constructor(parent: HTMLElement = document.body) {
    const el = document.createElement('div');
    el.id = 'ws-disconnect-banner';
    el.className = 'ws-disconnect-banner hidden';
    el.setAttribute('role', 'alert');
    el.setAttribute('aria-live', 'assertive');
    el.innerHTML = `
      <span class="ws-disconnect-dot" aria-hidden="true"></span>
      <div class="ws-disconnect-copy">
        <span class="ws-disconnect-title">Connection Lost — Reconnecting...</span>
        <span class="ws-disconnect-sub">Hold tight! Attempting to restore your Expedition link.</span>
      </div>
      <button type="button" class="btn-secondary ws-disconnect-reload">Reload</button>
    `;
    parent.appendChild(el);
    this.el = el;
    this.titleEl = el.querySelector('.ws-disconnect-title') as HTMLSpanElement;
    this.subEl = el.querySelector('.ws-disconnect-sub') as HTMLSpanElement;
    this.reloadBtn = el.querySelector('.ws-disconnect-reload') as HTMLButtonElement;
    this.reloadBtn.addEventListener('click', () => window.location.reload());
  }

  public showDisconnected(reason?: string): void {
    this.disconnected = true;
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    this.el.classList.remove('hidden', 'is-reconnected');
    this.titleEl.textContent = 'Connection Lost — Reconnecting...';
    this.subEl.textContent = reason
      ? `Socket closed (${reason}). Reconnecting to server...`
      : 'Attempting to restore your Expedition connection...';
  }

  public updateReconnectAttempt(attempt: number): void {
    if (!this.disconnected) this.showDisconnected();
    this.subEl.textContent = `Reconnecting to Expedition server (attempt #${attempt})...`;
  }

  public showReconnected(): void {
    if (!this.disconnected) {
      this.el.classList.add('hidden');
      return;
    }
    this.disconnected = false;
    this.el.classList.remove('hidden');
    this.el.classList.add('is-reconnected');
    this.titleEl.textContent = 'Connection Restored';
    this.subEl.textContent = 'Synced back into the Expedition.';
    if (this.hideTimer !== null) window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      this.el.classList.add('hidden');
      this.el.classList.remove('is-reconnected');
      this.hideTimer = null;
    }, 1800);
  }

  public isShowingDisconnected(): boolean {
    return this.disconnected;
  }
}
