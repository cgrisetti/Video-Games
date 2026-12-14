import { HERO_ROSTER } from '../../../shared/heroData';
import type { DeckThemeId, ExpeditionRelicId, HeroId } from '../../../shared/protocol';
import { DECK_THEMES, DECK_THEME_LIST, getDeckCards } from '../../../shared/themedDecks';
import {
  EXPEDITION_RELICS,
  HERO_MASTERY_TITLES,
  MAX_MATCH_HISTORY,
  SANCTUM_TITLES,
  TOTAL_CODEX_CARDS,
  equipRelic,
  equipTitle,
  getEquippedRelic,
  getEquippedTitle,
  getMasteryStats,
  loadMetaProfile,
  normalizeCodexCardId,
  purchaseRelic,
  purchaseTitle,
  type ExpeditionRelicMeta,
  type HeroMasteryEntry,
  type HeroMasteryTitleMeta,
  type MatchHistoryEntry,
  type MetaProfile,
  type SanctumTitleMeta,
} from './MetaProgressionStore';
import { PortraitCache } from './PortraitCache';

export type VaultTabId = 'titles' | 'history' | 'keepsakes' | 'codex';

export interface MasteryTitleRowView {
  meta: HeroMasteryTitleMeta;
  unlocked: boolean;
  equipped: boolean;
  progressLabel: string;
}

export interface HeroMasteryGroupView {
  heroId: HeroId;
  heroName: string;
  accentColor: string;
  portraitUrl: string;
  stats: HeroMasteryEntry;
  titles: MasteryTitleRowView[];
}

export interface SanctumTitleView {
  meta: SanctumTitleMeta;
  unlocked: boolean;
  equipped: boolean;
  canAfford: boolean;
}

export interface KeepsakeView {
  meta: ExpeditionRelicMeta;
  unlocked: boolean;
  equipped: boolean;
  canAfford: boolean;
}

export interface MatchHistoryRowView {
  entry: MatchHistoryEntry;
  heroName: string;
  heroAccent: string;
  deckName: string;
  deckAccent: string;
  winReasonLabel: string;
  dateLabel: string;
}

export interface CodexCardChipView {
  archetypeId: string;
  cardNumber: number;
  name: string;
  discovered: boolean;
}

export interface CodexDeckGroupView {
  deckId: DeckThemeId;
  name: string;
  accentColor: string;
  discovered: number;
  total: number;
  cards: CodexCardChipView[];
}

export interface VaultViewModel {
  profile: MetaProfile;
  equippedTitle: SanctumTitleMeta;
  equippedKeepsake: ExpeditionRelicMeta;
  codexDiscovered: number;
  codexTotal: number;
  unlockedMasteryCount: number;
  totalMasteryCount: number;
  heroMasteryGroups: HeroMasteryGroupView[];
  sanctumTitles: SanctumTitleView[];
  matchHistory: MatchHistoryRowView[];
  keepsakes: KeepsakeView[];
  codexDecks: CodexDeckGroupView[];
}

export interface VaultPanelOptions {
  container: HTMLElement;
  onProfileChange?: (profile: MetaProfile) => void;
  onPlayAudio?: (kind: 'unlock_keepsake' | 'unlock_title' | 'equip') => void;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatWinReason(winReason: string, won: boolean): string {
  switch (winReason) {
    case 'extraction':
      return won ? 'Zeppelin Extraction' : 'Rival Extraction';
    case 'score_timeout':
    case 'time_limit':
    case 'score_tiebreak':
      return won ? '15:00 Manifest Score' : '15:00 Score Defeat';
    case 'forfeit':
      return won ? 'Rival Forfeit' : 'Forfeit';
    default:
      return winReason
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
}

export function formatHistoryTimestamp(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return '—';
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '—';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const mon = months[d.getMonth()] ?? 'Jan';
    const day = d.getDate();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${mon} ${day}, ${hh}:${mm}`;
  } catch {
    return '—';
  }
}

export function formatMasteryRequirement(
  title: HeroMasteryTitleMeta,
  entry: HeroMasteryEntry
): { unlocked: boolean; progressLabel: string } {
  const parts: string[] = [];
  let met = true;
  if (title.minRuns !== undefined) {
    const cur = Math.min(entry.runs, title.minRuns);
    parts.push(`${cur}/${title.minRuns} Run${title.minRuns === 1 ? '' : 's'}`);
    if (entry.runs < title.minRuns) met = false;
  }
  if (title.minWins !== undefined) {
    const cur = Math.min(entry.wins, title.minWins);
    parts.push(`${cur}/${title.minWins} Win${title.minWins === 1 ? '' : 's'}`);
    if (entry.wins < title.minWins) met = false;
  }
  if (title.minExtractions !== undefined) {
    const cur = Math.min(entry.extractions, title.minExtractions);
    parts.push(`${cur}/${title.minExtractions} Ext`);
    if (entry.extractions < title.minExtractions) met = false;
  }
  const unlocked = met || entry.unlockedTitles.includes(title.id);
  return {
    unlocked,
    progressLabel: unlocked ? 'Unlocked' : parts.join(' • '),
  };
}

export function buildVaultViewModel(): VaultViewModel {
  const profile = loadMetaProfile();
  const masteryStats = getMasteryStats();
  const equippedTitle = getEquippedTitle();
  const equippedKeepsake = getEquippedRelic();
  const discoveredSet = new Set(profile.discoveredCardIds.map(normalizeCodexCardId));

  const heroIds = Object.keys(HERO_ROSTER) as HeroId[];
  let unlockedMasteryCount = 0;
  const heroMasteryGroups: HeroMasteryGroupView[] = heroIds.map((heroId) => {
    const heroMeta = HERO_ROSTER[heroId];
    const stats: HeroMasteryEntry = profile.heroMastery[heroId] ?? {
      heroId,
      runs: 0,
      wins: 0,
      extractions: 0,
      unlockedTitles: [],
    };
    const titles: MasteryTitleRowView[] = HERO_MASTERY_TITLES.filter((t) => t.heroId === heroId).map((meta) => {
      const req = formatMasteryRequirement(meta, stats);
      const unlocked = req.unlocked || profile.unlockedTitles.includes(meta.id);
      if (unlocked) unlockedMasteryCount++;
      return {
        meta,
        unlocked,
        equipped: profile.equippedTitleId === meta.id,
        progressLabel: unlocked ? 'Unlocked' : req.progressLabel,
      };
    });
    return {
      heroId,
      heroName: heroMeta.name,
      accentColor: heroMeta.accentColor,
      portraitUrl: PortraitCache.getUrl(heroId),
      stats,
      titles,
    };
  });

  const sanctumTitles: SanctumTitleView[] = SANCTUM_TITLES.map((meta) => ({
    meta,
    unlocked: profile.unlockedTitles.includes(meta.id),
    equipped: profile.equippedTitleId === meta.id,
    canAfford: profile.crowns >= meta.cost,
  }));

  const matchHistory: MatchHistoryRowView[] = profile.matchHistory.slice(0, MAX_MATCH_HISTORY).map((entry) => {
    const hero = HERO_ROSTER[entry.heroId] || HERO_ROSTER.garrik;
    const deck = DECK_THEMES[entry.deckId] || DECK_THEMES.emerald_weald;
    return {
      entry,
      heroName: hero.shortName,
      heroAccent: hero.accentColor,
      deckName: deck.name,
      deckAccent: deck.accentColor,
      winReasonLabel: formatWinReason(entry.winReason, entry.won),
      dateLabel: formatHistoryTimestamp(entry.timestamp),
    };
  });

  const keepsakes: KeepsakeView[] = EXPEDITION_RELICS.map((meta) => ({
    meta,
    unlocked: profile.unlockedRelics.includes(meta.id),
    equipped: profile.equippedRelicId === meta.id,
    canAfford: profile.crowns >= meta.cost,
  }));

  const codexDecks: CodexDeckGroupView[] = DECK_THEME_LIST.map((deck) => {
    const deckCards = getDeckCards(deck.id);
    let discovered = 0;
    const cards: CodexCardChipView[] = deckCards.map((card) => {
      const archetypeId = card.archetypeId || card.id;
      const isFound = discoveredSet.has(archetypeId);
      if (isFound) discovered++;
      return {
        archetypeId,
        cardNumber: card.cardNumber,
        name: card.name,
        discovered: isFound,
      };
    });
    return {
      deckId: deck.id,
      name: deck.name,
      accentColor: deck.accentColor,
      discovered,
      total: deckCards.length,
      cards,
    };
  });

  return {
    profile,
    equippedTitle,
    equippedKeepsake,
    codexDiscovered: masteryStats.discovered,
    codexTotal: TOTAL_CODEX_CARDS,
    unlockedMasteryCount,
    totalMasteryCount: HERO_MASTERY_TITLES.length,
    heroMasteryGroups,
    sanctumTitles,
    matchHistory,
    keepsakes,
    codexDecks,
  };
}

function renderTitlesTab(vm: VaultViewModel): string {
  const heroCardsHtml = vm.heroMasteryGroups
    .map((group) => {
      const rowsHtml = group.titles
        .map((row) => {
          const btnText = row.equipped ? 'Equipped ✓' : row.unlocked ? 'Equip' : 'Locked';
          const btnCls = row.equipped
            ? 'vault-action-btn equipped'
            : row.unlocked
              ? 'vault-action-btn primary'
              : 'vault-action-btn';
          return `
            <div class="vault-mastery-row ${row.unlocked ? 'unlocked' : ''} ${row.equipped ? 'equipped' : ''}"
                 style="--title-accent:${row.meta.badgeColor};"
                 data-mastery-title-id="${escapeHtml(row.meta.id)}">
              <div class="vault-mastery-meta">
                <div class="vault-mastery-title-name" style="color:${row.unlocked ? row.meta.badgeColor : 'var(--vault-parchment)'};">
                  ${escapeHtml(row.meta.name)}
                </div>
                <div class="vault-mastery-req">${escapeHtml(row.meta.subtitle)}</div>
                <div class="vault-mastery-progress">${escapeHtml(row.progressLabel)}</div>
              </div>
              <button type="button"
                      class="${btnCls}"
                      data-vault-action="equip-mastery-title"
                      data-title-id="${escapeHtml(row.meta.id)}"
                      ${!row.unlocked || row.equipped ? 'disabled' : ''}>
                ${btnText}
              </button>
            </div>
          `;
        })
        .join('');

      return `
        <div class="vault-hero-mastery-card" data-hero-mastery="${escapeHtml(group.heroId)}">
          <div class="vault-hero-mastery-head">
            <div class="vault-hero-mastery-ident">
              <div class="vault-hero-thumb" style="--hero-accent:${group.accentColor};">
                <img src="${escapeHtml(group.portraitUrl)}" alt="${escapeHtml(group.heroName)}" />
              </div>
              <div style="min-width:0;">
                <div class="vault-hero-name" style="color:${group.accentColor};">${escapeHtml(group.heroName)}</div>
                <div class="vault-hero-stats">${group.stats.runs} Runs &bull; ${group.stats.wins} Wins &bull; ${group.stats.extractions} Extractions</div>
              </div>
            </div>
          </div>
          <div class="vault-mastery-rows">${rowsHtml}</div>
        </div>
      `;
    })
    .join('');

  const sanctumHtml = vm.sanctumTitles
    .map((t) => {
      const btnText = t.equipped
        ? 'Equipped ✓'
        : t.unlocked
          ? 'Equip'
          : `Unlock (\u265B ${t.meta.cost})`;
      const btnCls = t.equipped
        ? 'vault-action-btn equipped'
        : t.unlocked || t.canAfford
          ? 'vault-action-btn primary'
          : 'vault-action-btn';
      return `
        <div class="vault-sanctum-title-card ${t.equipped ? 'equipped' : ''}" data-sanctum-title-id="${escapeHtml(t.meta.id)}">
          <div class="vault-mastery-meta">
            <div class="vault-mastery-title-name" style="color:${t.meta.badgeColor};">${escapeHtml(t.meta.name)}</div>
            <div class="vault-mastery-req">${escapeHtml(t.meta.subtitle)}</div>
          </div>
          <button type="button"
                  class="${btnCls}"
                  data-vault-action="sanctum-title"
                  data-title-id="${escapeHtml(t.meta.id)}"
                  ${t.equipped || (!t.unlocked && !t.canAfford) ? 'disabled' : ''}>
            ${btnText}
          </button>
        </div>
      `;
    })
    .join('');

  return `
    <section data-vault-section="mastery-titles">
      <div class="vault-section-head">
        <span class="vault-section-title">Hero Mastery Titles (${vm.unlockedMasteryCount} / ${vm.totalMasteryCount})</span>
        <span class="vault-section-sub">Earned through victories &amp; extractions &mdash; equip any unlocked title for Lobby &amp; Scoreboard prestige</span>
      </div>
      <div class="vault-mastery-grid">${heroCardsHtml}</div>
    </section>
    <section data-vault-section="sanctum-titles">
      <div class="vault-section-head">
        <span class="vault-section-title">Sanctum Distinctions (${SANCTUM_TITLES.length})</span>
        <span class="vault-section-sub">Cosmetic banner titles unlocked with Abyssal Crowns</span>
      </div>
      <div class="vault-sanctum-titles">${sanctumHtml}</div>
    </section>
  `;
}

function renderHistoryTab(vm: VaultViewModel): string {
  if (vm.matchHistory.length === 0) {
    return `
      <section data-vault-section="match-history">
        <div class="vault-section-head">
          <span class="vault-section-title">Expedition Ledger (0 / ${MAX_MATCH_HISTORY})</span>
          <span class="vault-section-sub">Your last ${MAX_MATCH_HISTORY} completed 2v2 expeditions</span>
        </div>
        <div class="vault-empty-state">
          <strong>No Expeditions Logged Yet</strong>
          Complete a 2v2 expedition to record your deck, hero, win condition, K/D, gold, and score here.
        </div>
      </section>
    `;
  }

  const rowsHtml = vm.matchHistory
    .map((row, idx) => {
      const e = row.entry;
      return `
        <tr data-history-index="${idx}">
          <td>
            <span class="vault-result-pill ${e.won ? 'win' : 'loss'}">${e.won ? 'Victory' : 'Defeat'}</span>
          </td>
          <td style="font-weight:700;color:${row.heroAccent};">${escapeHtml(row.heroName)}</td>
          <td>
            <span class="vault-deck-tag">
              <span class="vault-deck-dot" style="background:${row.deckAccent};"></span>
              <span>${escapeHtml(row.deckName)}</span>
            </span>
          </td>
          <td>${escapeHtml(row.winReasonLabel)}</td>
          <td class="tabular">${e.kills} / ${e.deaths}</td>
          <td class="tabular" style="color:var(--vault-brass-bright);">${e.gold}g</td>
          <td class="tabular" style="font-weight:700;">${e.score}</td>
          <td class="tabular" style="color:var(--vault-muted);font-size:0.69rem;">${escapeHtml(row.dateLabel)}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <section data-vault-section="match-history">
      <div class="vault-section-head">
        <span class="vault-section-title">Expedition Ledger (${vm.matchHistory.length} / ${MAX_MATCH_HISTORY})</span>
        <span class="vault-section-sub">Most recent ${MAX_MATCH_HISTORY} runs &bull; deck, hero, outcome, K/D, gold &amp; manifest score</span>
      </div>
      <div class="vault-history-table-wrap">
        <table class="vault-history-table">
          <thead>
            <tr>
              <th>Result</th>
              <th>Hero</th>
              <th>World Deck</th>
              <th>Outcome</th>
              <th>K / D</th>
              <th>Gold</th>
              <th>Score</th>
              <th>Logged</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </section>
  `;
}

function renderKeepsakesTab(vm: VaultViewModel): string {
  const cardsHtml = vm.keepsakes
    .map((k) => {
      const btnText = k.equipped
        ? 'Equipped ✓'
        : k.unlocked
          ? 'Equip Keepsake'
          : `Unlock (\u265B ${k.meta.cost})`;
      const btnCls = k.equipped
        ? 'vault-action-btn equipped'
        : k.unlocked || k.canAfford
          ? 'vault-action-btn primary'
          : 'vault-action-btn';
      return `
        <div class="vault-keepsake-card ${k.equipped ? 'equipped' : ''}"
             style="--keepsake-accent:${k.meta.accentColor};"
             data-keepsake-id="${escapeHtml(k.meta.id)}">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <span class="vault-keepsake-name" style="color:${k.meta.accentColor};">${escapeHtml(k.meta.name)}</span>
              <span class="vault-keepsake-badge">${k.equipped ? 'ACTIVE' : 'COSMETIC'}</span>
            </div>
            <div class="vault-keepsake-summary">${escapeHtml(k.meta.summary)}</div>
            <div class="vault-keepsake-flavor">${escapeHtml(k.meta.flavor)}</div>
          </div>
          <button type="button"
                  class="${btnCls}"
                  data-vault-action="keepsake"
                  data-keepsake-id="${escapeHtml(k.meta.id)}"
                  ${k.equipped || (!k.unlocked && !k.canAfford) ? 'disabled' : ''}>
            ${btnText}
          </button>
        </div>
      `;
    })
    .join('');

  return `
    <section data-vault-section="keepsakes">
      <div class="vault-section-head">
        <span class="vault-section-title">Sanctum Prestige Keepsakes</span>
        <span class="vault-section-sub">100% cosmetic banner crests &mdash; zero starting gold, XP, score, vision, or fog-damage buffs</span>
      </div>
      <div class="vault-keepsakes-grid">${cardsHtml}</div>
    </section>
  `;
}

function renderCodexTab(vm: VaultViewModel): string {
  const decksHtml = vm.codexDecks
    .map((deck) => {
      const pct = deck.total > 0 ? Math.round((deck.discovered / deck.total) * 100) : 0;
      const chipsHtml = deck.cards
        .map(
          (card) => `
          <div class="vault-codex-chip ${card.discovered ? 'discovered' : ''}"
               style="--deck-accent:${deck.accentColor};"
               title="${escapeHtml(card.discovered ? card.name : 'Uncharted archetype — reveal this tile in a match')}">
            <span class="vault-codex-num">#${String(card.cardNumber).padStart(2, '0')}</span>
            <span>${escapeHtml(card.discovered ? card.name : 'Uncharted in Mist')}</span>
          </div>
        `
        )
        .join('');
      return `
        <div class="vault-codex-deck-card" data-codex-deck="${escapeHtml(deck.deckId)}">
          <div class="vault-codex-deck-head">
            <span class="vault-codex-deck-name" style="color:${deck.accentColor};">${escapeHtml(deck.name)}</span>
            <span class="tabular" style="font-size:0.74rem;font-weight:700;color:var(--vault-brass-bright);">${deck.discovered} / ${deck.total}</span>
          </div>
          <div class="vault-codex-bar">
            <div class="vault-codex-bar-fill" style="width:${pct}%;background:${deck.accentColor};"></div>
          </div>
          <div class="vault-codex-cards">${chipsHtml}</div>
        </div>
      `;
    })
    .join('');

  return `
    <section data-vault-section="card-codex">
      <div class="vault-section-head">
        <span class="vault-section-title">Frontier Card Codex (${vm.codexDiscovered} / ${vm.codexTotal})</span>
        <span class="vault-section-sub">48 signature tile archetypes across 4 active 12-archetype Poker decks</span>
      </div>
      <div class="vault-codex-grid">${decksHtml}</div>
    </section>
  `;
}

export function renderVaultHtml(vm: VaultViewModel, activeTab: VaultTabId): string {
  const bodyHtml =
    activeTab === 'titles'
      ? renderTitlesTab(vm)
      : activeTab === 'history'
        ? renderHistoryTab(vm)
        : activeTab === 'keepsakes'
          ? renderKeepsakesTab(vm)
          : renderCodexTab(vm);

  return `
    <div class="vault-header-banner">
      <div class="vault-header-title-group">
        <span class="vault-header-title">Sanctum Prestige Vault</span>
        <span class="vault-cosmetic-pill">100% Cosmetic &bull; Zero Match Buffs</span>
      </div>
      <div class="vault-active-loadout">
        <span class="vault-active-chip">
          <span>Title:</span>
          <strong style="color:${vm.equippedTitle.badgeColor};">${escapeHtml(vm.equippedTitle.name)}</strong>
        </span>
        <span class="vault-active-chip">
          <span>Keepsake:</span>
          <strong style="color:${vm.equippedKeepsake.accentColor};">${escapeHtml(vm.equippedKeepsake.name)}</strong>
        </span>
      </div>
    </div>

    <div class="vault-kpi-strip">
      <div class="vault-kpi-card">
        <div class="vault-kpi-label">Abyssal Crowns</div>
        <div id="vault-crowns-val" class="vault-kpi-val">\u265B ${vm.profile.crowns}</div>
      </div>
      <div class="vault-kpi-card">
        <div class="vault-kpi-label">Expeditions</div>
        <div id="vault-runs-val" class="vault-kpi-val">${vm.profile.totalRuns}</div>
      </div>
      <div class="vault-kpi-card">
        <div class="vault-kpi-label">Extractions</div>
        <div id="vault-extractions-val" class="vault-kpi-val">${vm.profile.totalExtractions}</div>
      </div>
      <div class="vault-kpi-card">
        <div class="vault-kpi-label">Best Run Score</div>
        <div id="vault-best-val" class="vault-kpi-val">${vm.profile.bestScore}</div>
      </div>
      <div class="vault-kpi-card">
        <div class="vault-kpi-label">Card Codex</div>
        <div id="vault-mastery-val" class="vault-kpi-val">${vm.codexDiscovered} / ${vm.codexTotal}</div>
      </div>
    </div>

    <div class="vault-subnav" role="tablist" aria-label="Sanctum Vault Sections">
      <button type="button" role="tab" aria-selected="${activeTab === 'titles'}"
              class="vault-subtab-btn ${activeTab === 'titles' ? 'active' : ''}"
              data-vault-action="switch-tab" data-vault-tab="titles">
        <span>Mastery &amp; Titles</span>
        <span class="vault-subtab-badge">${vm.unlockedMasteryCount}/${vm.totalMasteryCount}</span>
      </button>
      <button type="button" role="tab" aria-selected="${activeTab === 'history'}"
              class="vault-subtab-btn ${activeTab === 'history' ? 'active' : ''}"
              data-vault-action="switch-tab" data-vault-tab="history">
        <span>Match History</span>
        <span class="vault-subtab-badge">${vm.matchHistory.length}/${MAX_MATCH_HISTORY}</span>
      </button>
      <button type="button" role="tab" aria-selected="${activeTab === 'keepsakes'}"
              class="vault-subtab-btn ${activeTab === 'keepsakes' ? 'active' : ''}"
              data-vault-action="switch-tab" data-vault-tab="keepsakes">
        <span>Prestige Keepsakes</span>
        <span class="vault-subtab-badge">Cosmetic</span>
      </button>
      <button type="button" role="tab" aria-selected="${activeTab === 'codex'}"
              class="vault-subtab-btn ${activeTab === 'codex' ? 'active' : ''}"
              data-vault-action="switch-tab" data-vault-tab="codex">
        <span>Card Codex</span>
        <span class="vault-subtab-badge">${vm.codexDiscovered}/${vm.codexTotal}</span>
      </button>
    </div>

    <div class="vault-body">${bodyHtml}</div>
  `;
}

export class VaultPanel {
  private readonly container: HTMLElement;
  private readonly onProfileChange?: (profile: MetaProfile) => void;
  private readonly onPlayAudio?: (kind: 'unlock_keepsake' | 'unlock_title' | 'equip') => void;
  private activeTab: VaultTabId = 'titles';
  private readonly handleClickBound: (ev: Event) => void;

  constructor(opts: VaultPanelOptions) {
    this.container = opts.container;
    this.onProfileChange = opts.onProfileChange;
    this.onPlayAudio = opts.onPlayAudio;
    this.handleClickBound = (ev: Event) => this.handleClick(ev);
    this.container.addEventListener('click', this.handleClickBound);
  }

  public getTab(): VaultTabId {
    return this.activeTab;
  }

  public setTab(tab: VaultTabId): void {
    this.activeTab = tab;
    this.render();
  }

  public render(): VaultViewModel {
    const vm = buildVaultViewModel();
    this.container.innerHTML = renderVaultHtml(vm, this.activeTab);
    return vm;
  }

  public dispose(): void {
    this.container.removeEventListener('click', this.handleClickBound);
  }

  private handleClick(ev: Event): void {
    const rawTarget = ev.target as HTMLElement | null;
    const btn = rawTarget?.closest?.('[data-vault-action]') as HTMLElement | null;
    if (!btn) return;
    const action = btn.dataset.vaultAction;

    if (action === 'switch-tab') {
      const tab = btn.dataset.vaultTab as VaultTabId | undefined;
      if (tab === 'titles' || tab === 'history' || tab === 'keepsakes' || tab === 'codex') {
        this.activeTab = tab;
        this.render();
      }
      return;
    }

    if (action === 'equip-mastery-title') {
      const titleId = btn.dataset.titleId;
      if (!titleId) return;
      if (equipTitle(titleId)) {
        this.onPlayAudio?.('equip');
        this.onProfileChange?.(loadMetaProfile());
        this.render();
      }
      return;
    }

    if (action === 'sanctum-title') {
      const titleId = btn.dataset.titleId;
      if (!titleId) return;
      const profile = loadMetaProfile();
      const wasUnlocked = profile.unlockedTitles.includes(titleId);
      const ok = wasUnlocked ? equipTitle(titleId) : purchaseTitle(titleId);
      if (ok) {
        this.onPlayAudio?.(wasUnlocked ? 'equip' : 'unlock_title');
        this.onProfileChange?.(loadMetaProfile());
        this.render();
      }
      return;
    }

    if (action === 'keepsake') {
      const keepsakeId = btn.dataset.keepsakeId as ExpeditionRelicId | undefined;
      if (!keepsakeId) return;
      const profile = loadMetaProfile();
      const wasUnlocked = profile.unlockedRelics.includes(keepsakeId);
      const ok = wasUnlocked ? equipRelic(keepsakeId) : purchaseRelic(keepsakeId);
      if (ok) {
        this.onPlayAudio?.(wasUnlocked ? 'equip' : 'unlock_keepsake');
        this.onProfileChange?.(loadMetaProfile());
        this.render();
      }
    }
  }
}
