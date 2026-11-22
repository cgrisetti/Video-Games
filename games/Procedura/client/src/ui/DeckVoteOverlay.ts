import { DeckThemeId, WorldSnapshot } from '../../../shared/protocol';
import { DECK_THEMES, DECK_THEME_LIST, getDeckCards } from '../../../shared/themedDecks';
import { OverlayNavActions } from '../input/InputManager';

export interface DeckVoteCallbacks {
  onVote: (deckId: DeckThemeId, lock: boolean) => void;
  onBackToLobby: () => void;
}

export class DeckVoteOverlay {
  private readonly root: HTMLElement;
  private readonly timerEl: HTMLElement;
  private readonly decksGridEl: HTMLElement;
  private readonly codexTitleEl: HTMLElement;
  private readonly codexListEl: HTMLElement;
  private readonly lockBtn: HTMLButtonElement;
  private readonly statusEl: HTMLElement;

  private readonly callbacks: DeckVoteCallbacks;
  private selectedDeckId: DeckThemeId = 'emerald_weald';
  private lastRenderSig = '';

  constructor(callbacks: DeckVoteCallbacks) {
    this.callbacks = callbacks;
    this.root = document.getElementById('deck-vote-overlay')!;
    this.timerEl = document.getElementById('deck-vote-timer')!;
    this.decksGridEl = document.getElementById('deck-vote-grid')!;
    this.codexTitleEl = document.getElementById('deck-codex-title')!;
    this.codexListEl = document.getElementById('deck-codex-list')!;
    this.lockBtn = document.getElementById('btn-lock-deck-vote') as HTMLButtonElement;
    this.statusEl = document.getElementById('deck-vote-status')!;

    this.lockBtn.addEventListener('click', () => {
      this.callbacks.onVote(this.selectedDeckId, true);
    });

    const backBtn = document.getElementById('btn-deck-vote-back');
    if (backBtn) {
      backBtn.addEventListener('click', () => this.callbacks.onBackToLobby());
    }
  }

  public isVisible(): boolean {
    return !this.root.classList.contains('hidden');
  }

  public handleOverlayNav(nav: OverlayNavActions, snapshot: WorldSnapshot, localPlayerId: string | null): void {
    if (snapshot.phase !== 'deck_vote') return;
    const ids: DeckThemeId[] = DECK_THEME_LIST.map((d) => d.id);
    const curIdx = Math.max(0, ids.indexOf(this.selectedDeckId));

    const delta = nav.moveDirX !== 0 ? nav.moveDirX : nav.cycleCardDelta;
    if (delta !== 0) {
      const next = ids[(curIdx + delta + ids.length) % ids.length];
      this.selectedDeckId = next;
      this.callbacks.onVote(next, false);
    }
    if (nav.confirm) {
      const locked = Boolean(
        localPlayerId && snapshot.deckVote.lockedPlayerIds.includes(localPlayerId)
      );
      if (!locked) {
        this.callbacks.onVote(this.selectedDeckId, true);
      }
    }
  }

  public sync(snapshot: WorldSnapshot, localPlayerId: string | null): void {
    const active = snapshot.phase === 'deck_vote';
    this.root.classList.toggle('hidden', !active);
    if (!active) {
      this.lastRenderSig = '';
      return;
    }

    const vote = snapshot.deckVote;
    if (localPlayerId && vote.votesByPlayer[localPlayerId]) {
      this.selectedDeckId = vote.votesByPlayer[localPlayerId];
    }

    this.timerEl.textContent = `${Math.ceil(vote.secondsRemaining)}s`;

    const isLocked = Boolean(localPlayerId && vote.lockedPlayerIds.includes(localPlayerId));
    this.lockBtn.disabled = isLocked;
    this.lockBtn.textContent = isLocked
      ? `Vote Locked (${DECK_THEMES[this.selectedDeckId].name}) — Waiting...`
      : `Lock Vote: ${DECK_THEMES[this.selectedDeckId].name} & Begin 60s Draft`;

    const humanCount = snapshot.players.filter((p) => !p.isBot).length;
    this.statusEl.textContent = `${vote.lockedPlayerIds.length} / ${humanCount} human heroes locked • Seed #${vote.deckSeed} • Gamepad: D-Pad/Stick choose, [A] Lock`;

    const sig = `${this.selectedDeckId}|${JSON.stringify(vote.votesByPlayer)}|${vote.lockedPlayerIds.join(',')}`;
    if (sig === this.lastRenderSig) return;
    this.lastRenderSig = sig;

    this.renderDeckCards(snapshot);
    this.renderDeckCodex(this.selectedDeckId);
  }

  private renderDeckCards(snapshot: WorldSnapshot): void {
    const vote = snapshot.deckVote;
    this.decksGridEl.innerHTML = '';

    for (const meta of DECK_THEME_LIST) {
      const voters = snapshot.players.filter((p) => vote.votesByPlayer[p.id] === meta.id);
      const isSelected = this.selectedDeckId === meta.id;

      const card = document.createElement('div');
      card.className = `deck-vote-card ${isSelected ? 'selected' : ''}`;
      card.style.setProperty('--deck-accent', meta.accentColor);

      const mixHtml = meta.biomeMix
        .map(
          (m) =>
            `<span class="deck-mix-pill">${m.count} ${this.escapeHtml(m.label)}</span>`
        )
        .join('');

      const votersHtml =
        voters.length > 0
          ? voters
              .map(
                (v) =>
                  `<span class="deck-voter-chip">${this.escapeHtml(v.name)}${
                    vote.lockedPlayerIds.includes(v.id) ? ' ✓' : ''
                  }</span>`
              )
              .join('')
          : '<span style="font-size:0.7rem;color:#7f7363;">No votes yet</span>';

      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span class="deck-count-badge" style="color:${meta.accentColor};border-color:${meta.accentColor}66;">
            ${meta.cardCount} Fixed Cards
          </span>
          <span style="font-size:0.7rem;color:#c7b79e;font-weight:600;text-transform:uppercase;letter-spacing:0.06em;">
            ${this.escapeHtml(meta.difficultyLabel)}
          </span>
        </div>
        <h3 class="deck-card-title">${this.escapeHtml(meta.name)}</h3>
        <div class="deck-card-focus">${this.escapeHtml(meta.gameplayFocus)}</div>
        <p class="deck-card-lore">${this.escapeHtml(meta.themeLore)}</p>
        <div class="deck-mix-row">${mixHtml}</div>
        <div class="deck-voters-row">${votersHtml}</div>
      `;

      card.addEventListener('click', () => {
        this.selectedDeckId = meta.id;
        this.callbacks.onVote(meta.id, false);
        this.renderDeckCodex(meta.id);
      });

      this.decksGridEl.appendChild(card);
    }
  }

  private renderDeckCodex(deckId: DeckThemeId): void {
    const meta = DECK_THEMES[deckId];
    const cards = getDeckCards(deckId);
    this.codexTitleEl.textContent = `${meta.name} — Deterministic 36-Card Codex (Learn & Plan Across Runs)`;
    this.codexListEl.innerHTML = '';

    for (const c of cards) {
      const item = document.createElement('div');
      item.className = 'codex-mini-card';
      item.style.borderLeftColor = c.accentColor;
      item.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <strong style="color:#fff2d6;font-size:0.76rem;">#${String(c.cardNumber).padStart(2, '0')} ${this.escapeHtml(c.name)}</strong>
          <span style="font-size:0.65rem;color:${c.accentColor};font-weight:700;">${c.baseExits.join('·')}</span>
        </div>
        <div style="font-size:0.67rem;color:#93c5fd;margin-top:2px;">${this.escapeHtml(c.strategicTag)}</div>
        <div style="font-size:0.66rem;color:#b29f82;margin-top:2px;line-height:1.3;">${this.escapeHtml(c.lore)}</div>
      `;
      this.codexListEl.appendChild(item);
    }
  }

  private escapeHtml(str: string): string {
    return str.replace(/[&<>"']/g, (ch) => {
      const map: Record<string, string> = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      };
      return map[ch] || ch;
    });
  }
}
