/**
 * One reusable shop panel for the Fountain Shop and the four landmark tile shops.
 *
 * main.ts decides which shop is open and whether the hero stands in buying range; this class
 * builds the cards, keeps their states fresh from each snapshot, and plays the purchase feedback
 * when the server answers with 'shop_result'.
 */
import {
  UPGRADE_COSTS,
  type DeckThemeId,
  type PlayerState,
  type ShopResultPayload,
  type TileLateGameDynamic,
  type UpgradeType,
} from '../../../shared/protocol';
import {
  SHOP_ITEMS,
  UPGRADE_SHOP_ITEMS,
  getDeckShopConfig,
  type ShopId,
} from '../../../shared/shopCatalog';
import { WORLD_ECHOES, isWorldEchoId } from '../../../shared/worldBosses';
import { getMatchDeckId } from '../art/GroundSurfaces';
import { SoundEffects } from '../audio/SoundEffects';
import { shopIcon } from './ShopIcons';

/** How long a clicked buy button waits for the server before it unlocks again. */
const PENDING_TIMEOUT_MS = 1500;
/** How long the gold balance takes to count up or down to its new value. */
const GOLD_TICK_MS = 450;
/** How long a purchase message stays in the panel footer. */
const STATUS_MS = 2600;
const UPGRADE_TIER_FIELD: Record<UpgradeType, 'damageTier' | 'maxHpTier' | 'speedTier'> = {
  damage: 'damageTier',
  maxHp: 'maxHpTier',
  speed: 'speedTier',
};

export interface ShopPanelCallbacks {
  onBuyUpgrade: (upgradeType: UpgradeType) => void;
  onBuyItem: (itemId: string, tileId?: string) => void;
  onClose: () => void;
}

interface CardRefs {
  id: string;
  name: string;
  flavor: string;
  upgradeType?: UpgradeType;
  cost: number; // consumable price (upgrades read theirs from UPGRADE_COSTS per tier)
  restock: number;
  root: HTMLElement;
  info: HTMLElement;
  buyBtn: HTMLButtonElement;
  noteEl: HTMLElement;
  pips: HTMLElement[];
  btnKey: string; // last rendered button content, so we only touch the DOM on change
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);

export class ShopPanel {
  private root: HTMLElement;
  private callbacks: ShopPanelCallbacks;
  private tooltip: HTMLElement;
  private shopId: ShopId | null = null;
  private tileId: string | undefined;
  private isForwardShop = false;
  private deckId: DeckThemeId | null = null;
  private cards = new Map<string, CardRefs>();
  private pending = new Map<string, number>();
  private me: PlayerState | null = null;
  private inRange = false;
  private pinnedTipId: string | null = null;

  private balanceNum: HTMLElement | null = null;
  private lockBanner: HTMLElement | null = null;
  private lockDefaultText = '';
  private statusEl: HTMLElement | null = null;
  private statusTimer: number | null = null;
  private goldShown = 0;
  private goldTarget = -1;
  private goldRaf: number | null = null;

  constructor(root: HTMLElement, callbacks: ShopPanelCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.tooltip = document.createElement('div');
    this.tooltip.className = 'shop-tooltip hidden';
    document.body.appendChild(this.tooltip);

    // Tap outside a card's info area unpins its tooltip
    window.addEventListener('pointerdown', (e) => {
      const target = e.target as HTMLElement | null;
      if (this.pinnedTipId && !target?.closest('.shop-card-info')) {
        this.pinnedTipId = null;
        this.hideTooltip();
      }
    });
  }

  public isOpen(): boolean {
    return this.shopId !== null;
  }

  public get openShopId(): ShopId | null {
    return this.shopId;
  }

  public get openTileId(): string | undefined {
    return this.tileId;
  }

  public setDeckId(deckId: DeckThemeId | null): void {
    if (this.deckId === deckId) return;
    this.deckId = deckId;
    if (this.shopId) {
      this.build();
      if (this.me) this.refresh();
    }
  }

  public open(
    shopId: ShopId,
    tileId?: string,
    forwardShopOrDynamic: boolean | TileLateGameDynamic = false,
    deckId?: DeckThemeId | null
  ): void {
    const forwardFromDynamic =
      typeof forwardShopOrDynamic === 'string' &&
      isWorldEchoId(forwardShopOrDynamic) &&
      Boolean(WORLD_ECHOES[forwardShopOrDynamic].capabilities.forwardShop);
    const nextForwardShop =
      shopId === 'war_forge' || forwardShopOrDynamic === true || forwardFromDynamic;
    const nextDeckId = deckId !== undefined ? deckId : getMatchDeckId();
    if (
      this.shopId === shopId &&
      this.tileId === tileId &&
      this.isForwardShop === nextForwardShop &&
      this.deckId === nextDeckId
    ) {
      return;
    }
    this.clearPending();
    this.shopId = shopId;
    this.tileId = tileId;
    this.isForwardShop = nextForwardShop;
    this.deckId = nextDeckId;
    this.build();
    this.root.classList.remove('hidden');
    this.root.classList.remove('shop-panel--enter');
    void this.root.offsetWidth;
    this.root.classList.add('shop-panel--enter');
    // Drop the entrance class so a later shake doesn't replay the slide-in
    window.setTimeout(() => this.root.classList.remove('shop-panel--enter'), 260);
    if (this.me) this.refresh();
  }

  public close(): void {
    if (this.shopId === null) return;
    this.shopId = null;
    this.tileId = undefined;
    this.isForwardShop = false;
    this.deckId = null;
    this.clearPending();
    this.pinnedTipId = null;
    this.hideTooltip();
    this.root.classList.add('hidden');
    this.callbacks.onClose();
  }

  /** Call on every snapshot while open. `inRange` = the hero can buy from here. */
  public update(me: PlayerState, inRange: boolean): void {
    this.me = me;
    this.inRange = inRange;
    if (this.shopId) this.refresh();
  }

  /** Server answer to a purchase attempt (also arrives for upgrades as upg_damage etc.). */
  public handleResult(res: ShopResultPayload): void {
    const timer = this.pending.get(res.itemId);
    if (timer !== undefined) window.clearTimeout(timer);
    this.pending.delete(res.itemId);

    const card = this.cards.get(res.itemId);
    if (res.ok) {
      SoundEffects.playShopBuy();
      if (card && this.shopId) {
        this.restartAnim(card.root, 'shop-card--flash');
        const stamp = document.createElement('div');
        stamp.className = 'shop-stamp';
        stamp.textContent = '+ Bought!';
        card.root.appendChild(stamp);
        window.setTimeout(() => stamp.remove(), 1300);
      }
      this.showStatus(res.message || `Bought ${card?.name ?? 'it'}!`, true);
    } else {
      SoundEffects.playShopDenied();
      if (this.shopId) this.restartAnim(card?.root ?? this.root, 'shop-shake');
      this.showStatus(res.message || 'The shopkeeper shakes their head.', false);
    }
    if (this.shopId && this.me) this.refresh();
  }

  // ---------------------------------------------------------------------------

  private build(): void {
    const shop = this.shopId ? getDeckShopConfig(this.shopId, this.deckId) : null;
    if (!shop) return;
    this.cards.clear();
    this.goldTarget = -1;
    this.root.style.setProperty('--shop-accent', shop.accent);

    const isFountain = shop.id === 'fountain';
    const lockText = isFountain ? 'Return to the fountain to buy' : 'Walk up to the stall to buy';
    this.lockDefaultText = lockText;
    const realmTagHtml = shop.realmLabel
      ? `<div class="shop-realm-tag" style="font-size:0.65rem;letter-spacing:0.08em;text-transform:uppercase;color:var(--shop-accent);opacity:0.9;">${esc(shop.realmLabel)} Landmark</div>`
      : '';

    this.root.innerHTML = `
      <div class="shop-head">
        <div class="shop-crest">${shopIcon(shop.emblem)}</div>
        <div class="shop-head-text">
          ${realmTagHtml}
          <div class="shop-title">${esc(shop.title)}</div>
          <div class="shop-subtitle">${esc(shop.subtitle)}</div>
        </div>
        <button class="shop-close" type="button" aria-label="Close shop" title="Close [Esc]">${shopIcon('close')}</button>
      </div>
      <div class="shop-balance-row">
        <div class="shop-balance" title="Your gold">
          <span class="shop-balance-coin">${shopIcon('coin')}</span>
          <span class="shop-balance-num tabular">0</span>
        </div>
        <div class="shop-keys">
          ${isFountain ? '<span class="key-badge">B</span>' : '<span class="key-badge">F</span>'}
          <span class="key-badge">Esc</span> close
        </div>
      </div>
      <div class="shop-lock-banner hidden">${shopIcon('lock')}<span>${lockText}</span></div>
      <div class="shop-body"></div>
      <div class="shop-status"></div>
    `;

    this.balanceNum = this.root.querySelector('.shop-balance-num');
    this.lockBanner = this.root.querySelector('.shop-lock-banner');
    this.statusEl = this.root.querySelector('.shop-status');
    this.root.querySelector('.shop-close')?.addEventListener('click', () => this.close());
    const body = this.root.querySelector('.shop-body') as HTMLElement;

    if (isFountain || this.isForwardShop) {
      body.appendChild(
        this.groupTitle(
          isFountain ? 'Permanent Upgrades' : 'Forward Shop — Permanent Upgrades'
        )
      );
      for (const up of UPGRADE_SHOP_ITEMS) {
        body.appendChild(
          this.buildCard({
            id: up.id,
            name: up.name,
            stat: up.stat,
            flavor: up.flavor,
            icon: up.icon,
            cost: UPGRADE_COSTS[up.upgradeType][0],
            restock: 0,
            upgradeType: up.upgradeType,
          })
        );
      }
      body.appendChild(this.groupTitle(isFountain ? 'Consumables' : 'House Specials'));
    } else {
      body.appendChild(this.groupTitle('House Specials'));
    }
    const baseItemIds = shop.signatureItemId
      ? shop.itemIds.filter((id) => id !== shop.signatureItemId)
      : shop.itemIds;
    for (const itemId of baseItemIds) {
      const def = SHOP_ITEMS[itemId];
      if (!def) continue;
      body.appendChild(
        this.buildCard({
          id: def.id,
          name: def.name,
          stat: def.stat,
          flavor: def.flavor,
          icon: def.icon,
          cost: def.cost,
          restock: def.restock,
        })
      );
    }
    if (shop.signatureItemId && shop.itemIds.includes(shop.signatureItemId)) {
      const sigDef = SHOP_ITEMS[shop.signatureItemId];
      if (sigDef) {
        body.appendChild(
          this.groupTitle(shop.realmLabel ? `${shop.realmLabel} Signature` : 'Realm Signature')
        );
        body.appendChild(
          this.buildCard({
            id: sigDef.id,
            name: sigDef.name,
            stat: sigDef.stat,
            flavor: sigDef.flavor,
            icon: sigDef.icon,
            cost: sigDef.cost,
            restock: sigDef.restock,
          })
        );
      }
    }
  }

  private groupTitle(text: string): HTMLElement {
    const el = document.createElement('div');
    el.className = 'shop-group-title';
    el.textContent = text;
    return el;
  }

  private buildCard(def: {
    id: string;
    name: string;
    stat: string;
    flavor: string;
    icon: string;
    cost: number;
    restock: number;
    upgradeType?: UpgradeType;
  }): HTMLElement {
    const root = document.createElement('div');
    root.className = 'shop-card';
    root.dataset.item = def.id;
    const pipsHtml = def.upgradeType
      ? `<div class="shop-pips">${'<i class="shop-pip"></i>'.repeat(UPGRADE_COSTS[def.upgradeType].length)}</div>`
      : '';
    root.innerHTML = `
      <div class="shop-card-info" role="button" tabindex="0" aria-label="${esc(def.name)}: ${esc(def.flavor)}">
        <div class="shop-card-icon">${shopIcon(def.icon)}</div>
        <div class="shop-card-text">
          <div class="shop-card-name">${esc(def.name)}</div>
          <div class="shop-card-stat">${esc(def.stat)}</div>
          ${pipsHtml}
          <div class="shop-card-note tabular"></div>
        </div>
      </div>
      <button class="shop-buy-btn tabular" type="button"></button>
    `;
    const refs: CardRefs = {
      id: def.id,
      name: def.name,
      flavor: def.flavor,
      upgradeType: def.upgradeType,
      cost: def.cost,
      restock: def.restock,
      root,
      info: root.querySelector('.shop-card-info') as HTMLElement,
      buyBtn: root.querySelector('.shop-buy-btn') as HTMLButtonElement,
      noteEl: root.querySelector('.shop-card-note') as HTMLElement,
      pips: Array.from(root.querySelectorAll<HTMLElement>('.shop-pip')),
      btnKey: '',
    };
    this.cards.set(def.id, refs);

    refs.buyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.tryBuy(refs);
    });
    root.addEventListener('mouseenter', () => {
      if (!this.pinnedTipId) this.showTooltip(refs);
    });
    root.addEventListener('mouseleave', () => {
      if (!this.pinnedTipId) this.hideTooltip();
    });
    const togglePin = () => {
      if (this.pinnedTipId === refs.id) {
        this.pinnedTipId = null;
        this.hideTooltip();
      } else {
        this.pinnedTipId = refs.id;
        this.showTooltip(refs);
      }
    };
    refs.info.addEventListener('click', togglePin);
    refs.info.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        togglePin();
      }
    });
    return root;
  }

  private tryBuy(card: CardRefs): void {
    const state = this.cardState(card);
    if (state.kind !== 'ready' || !this.inRange || this.pending.has(card.id)) return;
    this.pending.set(
      card.id,
      window.setTimeout(() => {
        this.pending.delete(card.id);
        if (this.me && this.shopId) this.refresh();
      }, PENDING_TIMEOUT_MS)
    );
    if (card.upgradeType) {
      this.callbacks.onBuyUpgrade(card.upgradeType);
    } else {
      this.callbacks.onBuyItem(card.id, this.tileId);
    }
    this.refresh();
  }

  private cardState(card: CardRefs): {
    kind: 'ready' | 'poor' | 'maxed' | 'restocking';
    cost: number;
    tier: number;
    restockLeft: number;
  } {
    const me = this.me;
    if (!me) return { kind: 'poor', cost: card.cost, tier: 0, restockLeft: 0 };
    if (card.upgradeType) {
      const costs = UPGRADE_COSTS[card.upgradeType];
      const tier = me.upgrades[UPGRADE_TIER_FIELD[card.upgradeType]] ?? 0;
      if (tier >= costs.length) return { kind: 'maxed', cost: 0, tier, restockLeft: 0 };
      const cost = costs[tier];
      return { kind: me.gold >= cost ? 'ready' : 'poor', cost, tier, restockLeft: 0 };
    }
    const restockLeft = me.shopCooldowns?.[card.id] ?? 0;
    if (restockLeft > 0) return { kind: 'restocking', cost: card.cost, tier: 0, restockLeft };
    return { kind: me.gold >= card.cost ? 'ready' : 'poor', cost: card.cost, tier: 0, restockLeft: 0 };
  }

  private refresh(): void {
    const me = this.me;
    if (!me) return;
    this.setGold(me.gold);
    this.root.classList.toggle('shop-panel--locked', !this.inRange);

    // While the hero is down only permanent upgrades can be bought (potions would heal a corpse)
    const dead = me.respawnTimer > 0;
    if (this.lockBanner) {
      const span = this.lockBanner.querySelector('span');
      if (span) span.textContent = dead ? 'You’re down: upgrades only until you respawn' : this.lockDefaultText;
      this.lockBanner.classList.toggle('hidden', this.inRange && !dead);
    }
    for (const card of this.cards.values()) {
      const st = this.cardState(card);
      const pending = this.pending.has(card.id);
      const locked = (!this.inRange || (dead && !card.upgradeType)) && st.kind !== 'maxed';
      const cl = card.root.classList;
      cl.toggle('is-affordable', st.kind === 'ready' && !locked);
      cl.toggle('is-poor', st.kind === 'poor');
      cl.toggle('is-maxed', st.kind === 'maxed');
      cl.toggle('is-restocking', st.kind === 'restocking');
      cl.toggle('is-locked', locked);
      cl.toggle('is-pending', pending);

      card.buyBtn.disabled = st.kind !== 'ready' || locked || pending;
      card.buyBtn.title = locked
        ? this.lockBanner?.textContent?.trim() ?? ''
        : st.kind === 'poor'
          ? `Need ${st.cost - me.gold} more gold`
          : '';

      let key: string;
      let html: string;
      if (st.kind === 'maxed') {
        key = 'maxed';
        html = `<span class="shop-btn-icon">${shopIcon('check')}</span><span>MAXED</span>`;
      } else if (st.kind === 'restocking') {
        const secs = Math.ceil(st.restockLeft);
        key = `restock-${secs}`;
        html = `<span class="shop-btn-icon">${shopIcon('hourglass')}</span><span>${secs}s</span>`;
      } else {
        key = `${locked ? 'lock' : 'cost'}-${st.cost}`;
        html = `${locked ? `<span class="shop-btn-icon shop-btn-lock">${shopIcon('lock')}</span>` : ''}<span class="shop-btn-icon">${shopIcon('coin')}</span><span class="shop-cost-num">${st.cost}</span>`;
      }
      if (card.btnKey !== key) {
        card.btnKey = key;
        card.buyBtn.innerHTML = html;
      }

      let note: string;
      if (card.upgradeType) {
        note = st.kind === 'maxed' ? 'Tier 5 of 5. Fully forged.' : `Tier ${st.tier} of ${UPGRADE_COSTS[card.upgradeType].length}`;
        card.pips.forEach((pip, i) => pip.classList.toggle('is-on', i < st.tier));
      } else if (st.kind === 'restocking') {
        note = `Restocking... ${Math.ceil(st.restockLeft)}s`;
      } else {
        note = `Restocks ${card.restock}s after buying`;
      }
      if (card.noteEl.textContent !== note) card.noteEl.textContent = note;
    }
  }

  private setGold(gold: number): void {
    if (!this.balanceNum) return;
    if (this.goldTarget < 0) {
      this.goldTarget = gold;
      this.goldShown = gold;
      this.balanceNum.textContent = `${gold}`;
      return;
    }
    if (gold === this.goldTarget) return;
    const from = this.goldShown;
    const spent = gold < this.goldTarget;
    this.goldTarget = gold;
    const balance = this.balanceNum.parentElement;
    if (balance) {
      balance.classList.remove('is-spent', 'is-gained');
      void balance.offsetWidth;
      balance.classList.add(spent ? 'is-spent' : 'is-gained');
    }
    if (this.goldRaf !== null) cancelAnimationFrame(this.goldRaf);
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / GOLD_TICK_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      this.goldShown = Math.round(from + (gold - from) * eased);
      if (this.balanceNum) this.balanceNum.textContent = `${this.goldShown}`;
      this.goldRaf = t < 1 ? requestAnimationFrame(step) : null;
    };
    this.goldRaf = requestAnimationFrame(step);
  }

  private showStatus(message: string, ok: boolean): void {
    if (!this.statusEl || !this.shopId) return;
    this.statusEl.textContent = message;
    this.statusEl.classList.toggle('is-ok', ok);
    this.statusEl.classList.toggle('is-bad', !ok);
    this.statusEl.classList.add('is-visible');
    if (this.statusTimer !== null) window.clearTimeout(this.statusTimer);
    this.statusTimer = window.setTimeout(() => {
      this.statusEl?.classList.remove('is-visible');
      this.statusTimer = null;
    }, STATUS_MS);
  }

  private showTooltip(card: CardRefs): void {
    this.tooltip.innerHTML = `<div class="shop-tooltip-name">${esc(card.name)}</div><div class="shop-tooltip-flavor">${esc(card.flavor)}</div>`;
    const accent = this.shopId ? getDeckShopConfig(this.shopId, this.deckId).accent : '#d4a857';
    this.tooltip.style.setProperty('--shop-accent', accent);
    this.tooltip.classList.remove('hidden');
    const rect = card.root.getBoundingClientRect();
    const tipW = this.tooltip.offsetWidth;
    const tipH = this.tooltip.offsetHeight;
    if (rect.left - tipW - 10 >= 8) {
      // Beside the card, toward the centre of the screen
      this.tooltip.style.left = `${Math.round(rect.left - tipW - 10)}px`;
      this.tooltip.style.top = `${Math.round(Math.max(8, Math.min(rect.top, window.innerHeight - tipH - 8)))}px`;
    } else {
      // Narrow screens: under the card
      this.tooltip.style.left = `${Math.round(Math.max(8, rect.left))}px`;
      this.tooltip.style.top = `${Math.round(Math.min(rect.bottom + 6, window.innerHeight - tipH - 8))}px`;
    }
  }

  private hideTooltip(): void {
    this.tooltip.classList.add('hidden');
  }

  private restartAnim(el: HTMLElement, cls: string): void {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    window.setTimeout(() => el.classList.remove(cls), 800);
  }

  private clearPending(): void {
    for (const t of this.pending.values()) window.clearTimeout(t);
    this.pending.clear();
  }
}
