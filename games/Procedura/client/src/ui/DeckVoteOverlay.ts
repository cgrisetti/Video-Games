import { DeckThemeId, HERO_ROSTER, WorldSnapshot } from '../../../shared/protocol';
import { ALL_DECK_THEMES_LIST } from '../../../shared/themedDecks';
import { getWorldBossForDeck } from '../../../shared/worldBosses';
import { OverlayNavActions } from '../input/InputManager';
import { PortraitCache, VICTORIAN_PORTRAIT_FRAME_CLASS } from './PortraitCache';

export interface DeckVoteCallbacks {
  onVote: (deckId: DeckThemeId, lock: boolean) => void;
  onBackToLobby: () => void;
}

export interface RealmLandmarkShowcase {
  imagePath: string;
  landmarkName: string;
  landmarkPerk: string;
  realmClass: 'realm-weald' | 'realm-ironpeak' | 'realm-frostpeak' | 'realm-sunken';
}

export const REALM_LANDMARKS: Record<DeckThemeId, RealmLandmarkShowcase> = {
  emerald_weald: {
    imagePath: '/landmarks/moonwell_cloister.webp',
    landmarkName: 'Boss-Bane Obelisk',
    landmarkPerk: 'Grommak the Ironhide Ogre • +25% Boss Dmg, Fog Safe-Lane & Crucible Shield',
    realmClass: 'realm-weald',
  },
  ironpeak_delve: {
    imagePath: '/landmarks/barrow_iron_kings.webp',
    landmarkName: 'Obsidian Cooling Spire',
    landmarkPerk: 'Balgorath, Cinder-Scourge • 50% Magma Resist, Fire-Shred Forge & Deep-Shaft Lift',
    realmClass: 'realm-ironpeak',
  },
  frostpeak_spire: {
    imagePath: '/landmarks/frostpeak_spire.webp',
    landmarkName: 'Dragonslayer Ballista',
    landmarkPerk: 'Skald-Vyr, Hoarfrost Wyrm • Ice Pillar Cover, Warmth Beacon & Wyrm Harpoons',
    realmClass: 'realm-frostpeak',
  },
  sunken_empire: {
    imagePath: '/landmarks/sunken_empire.webp',
    landmarkName: 'Gilt Exchequer & Lighthouse',
    landmarkPerk: 'Emperor Brinemantle • Gilt Exchequer Shop, Tide Breakwater & Seawall Safe-Lane',
    realmClass: 'realm-sunken',
  },
};

export class DeckVoteOverlay {
  private readonly root: HTMLElement;
  private readonly timerEl: HTMLElement;
  private readonly timerFillEl: HTMLElement | null;
  private readonly decksGridEl: HTMLElement;
  private readonly lockBtn: HTMLButtonElement;
  private readonly statusEl: HTMLElement;

  private readonly callbacks: DeckVoteCallbacks;
  private selectedDeckId: DeckThemeId = 'emerald_weald';
  private lastRenderSig = '';

  constructor(callbacks: DeckVoteCallbacks) {
    this.callbacks = callbacks;
    this.root = document.getElementById('deck-vote-overlay')!;
    this.timerEl = document.getElementById('deck-vote-timer')!;
    this.timerFillEl = document.getElementById('deck-vote-timer-fill');
    this.decksGridEl = document.getElementById('deck-vote-grid')!;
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
    const ids: DeckThemeId[] = ALL_DECK_THEMES_LIST.map((d) => d.id);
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

    const secRem = Math.max(0, Math.ceil(vote.secondsRemaining));
    this.timerEl.textContent = `${secRem}s`;
    if (this.timerFillEl) {
      const pct = Math.max(0, Math.min(100, (vote.secondsRemaining / 25) * 100));
      this.timerFillEl.style.width = `${pct}%`;
    }

    const isLocked = Boolean(localPlayerId && vote.lockedPlayerIds.includes(localPlayerId));
    this.lockBtn.disabled = isLocked;
    this.lockBtn.classList.toggle('is-ready', isLocked);
    this.lockBtn.textContent = isLocked ? 'Voted ✓' : 'Vote';

    const humanCount = Math.max(1, snapshot.players.filter((p) => !p.isBot).length);
    this.statusEl.textContent = `Party Votes Cast: ${vote.lockedPlayerIds.length} / ${humanCount}`;

    const sig = `${this.selectedDeckId}|${isLocked}|${JSON.stringify(vote.votesByPlayer)}|${vote.lockedPlayerIds.join(',')}`;
    if (sig === this.lastRenderSig) return;
    this.lastRenderSig = sig;

    this.renderDeckCards(snapshot, localPlayerId, isLocked);
  }

  private renderDeckCards(
    snapshot: WorldSnapshot,
    localPlayerId: string | null,
    localIsLocked: boolean
  ): void {
    const vote = snapshot.deckVote;
    this.decksGridEl.innerHTML = '';

    for (const meta of ALL_DECK_THEMES_LIST) {
      const voters = snapshot.players.filter((p) => vote.votesByPlayer[p.id] === meta.id);
      const isSelected = this.selectedDeckId === meta.id;
      const isLockedOnThis = localIsLocked && isSelected;
      const landmark = REALM_LANDMARKS[meta.id];

      const card = document.createElement('div');
      card.className = `deck-vote-card ${landmark.realmClass} ${isSelected ? 'selected' : ''} ${
        isLockedOnThis ? 'is-voted' : ''
      }`;
      card.dataset.deckId = meta.id;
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
              .map((v) => {
                const heroMeta = HERO_ROSTER[v.heroClass] || HERO_ROSTER.garrik;
                const locked = vote.lockedPlayerIds.includes(v.id);
                const isMe = v.id === localPlayerId;
                return `
                  <span class="deck-voter-chip ${locked ? 'locked' : ''}">
                    <span class="${VICTORIAN_PORTRAIT_FRAME_CLASS} deck-voter-avatar"><img src="${PortraitCache.getUrl(v.heroClass)}" alt="${this.escapeHtml(heroMeta.name)}" /></span>
                    <span>${this.escapeHtml(v.name)}${isMe ? ' (You)' : ''}</span>
                    <span class="deck-voter-state">${locked ? '✓' : '…'}</span>
                  </span>
                `;
              })
              .join('')
          : '<span class="deck-no-votes">No votes cast yet</span>';

      const boss = getWorldBossForDeck(meta.id);
      card.innerHTML = `
        <div class="world-card-art">
          <img src="${landmark.imagePath}" class="world-card-art-img" alt="${this.escapeHtml(landmark.landmarkName)}" />
          <div class="world-card-art-vignette"></div>
          <span class="world-difficulty-pill" style="border-color:${meta.accentColor}88;">
            ${this.escapeHtml(meta.difficultyLabel)}
          </span>
          <div class="world-landmark-callout">
            <div class="world-landmark-tag">&#9760; World Boss &bull; ${this.escapeHtml(boss.name)}</div>
            <div class="world-landmark-perk">${this.escapeHtml(boss.element)} &bull; ${this.escapeHtml(boss.archetype)}</div>
          </div>
        </div>

        <div class="world-card-body">
          <div class="world-card-title-row">
            <h3 class="deck-card-title">${this.escapeHtml(meta.name)}</h3>
            <span class="world-card-tile-pill">18-Card Poker Shoe</span>
          </div>
          <div class="deck-card-focus">${this.escapeHtml(boss.tacticalPreview[0])}</div>
          <p class="deck-card-lore">${this.escapeHtml(meta.themeLore)}</p>
          <div class="deck-mix-row">${mixHtml}</div>
        </div>

        <div class="world-card-footer">
          <div class="world-voters-block">
            <div class="world-voters-heading">Voting for this World:</div>
            <div class="deck-voters-row">${votersHtml}</div>
          </div>
          <button type="button" class="btn-card-vote ${isLockedOnThis ? 'voted' : isSelected ? 'active' : ''}" ${
            localIsLocked ? 'disabled' : ''
          }>
            ${isLockedOnThis ? 'Voted ✓' : 'Vote'}
          </button>
        </div>
      `;

      card.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('.btn-card-vote')) return;
        this.selectedDeckId = meta.id;
        this.callbacks.onVote(meta.id, false);
      });

      const cardVoteBtn = card.querySelector('.btn-card-vote') as HTMLButtonElement | null;
      if (cardVoteBtn) {
        cardVoteBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.selectedDeckId = meta.id;
          this.callbacks.onVote(meta.id, true);
        });
      }

      this.decksGridEl.appendChild(card);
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
