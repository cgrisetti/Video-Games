/**
 * The [K] skill tree panel (patch 0.5.0, Step 3). Two contrasting paths side by side, six rows each
 * (keystones on Lv 3 / 6 / 9 rows), node states (learned / ready / locked), tooltips with exact effects,
 * and one-click learning. The game keeps running behind it; K or Esc closes it instantly.
 *
 * main.ts owns the socket: it calls update() on every snapshot, forwards 'skill_result' to
 * handleResult(), and sends 'unlock_skill_node' from onUnlock.
 */
import { HERO_ROSTER, type PlayerState, type SkillNodeResultPayload } from '../../../shared/protocol';
import {
  SKILL_ROWS,
  SKILL_TREES,
  canUnlockSkillNode,
  pointsInPath,
  unspentSkillPoints,
  type SkillNodeDef,
  type SkillPathDef,
  type SkillPathId,
  type SkillRow,
} from '../../../shared/skillTrees';
import { SoundEffects } from '../audio/SoundEffects';
import { shopIcon } from './ShopIcons';
import { HERO_SKILL_CREST, skillIcon } from './SkillTreeIcons';

export interface SkillTreeCallbacks {
  onUnlock: (nodeId: string) => void;
  onClose: () => void;
}

/** Two contrasting colours per hero so the paths read apart at a glance. */
export const PATH_COLORS: Record<string, Record<SkillPathId, string>> = {
  garrik: { A: '#93c5fd', B: '#ef4444' },
  lyra: { A: '#a3e635', B: '#fbbf24' },
  vaelen: { A: '#fb923c', B: '#4ade80' },
  mirella: { A: '#38bdf8', B: '#c4b5fd' },
  bedpania: { A: '#2dd4bf', B: '#f59e0b' },
  sneaksworth: { A: '#a855f7', B: '#f59e0b' },
  barnaby: { A: '#22c55e', B: '#ef4444' },
  reginald: { A: '#f59e0b', B: '#fb7185' },
};

const PENDING_TIMEOUT_MS = 1500;
const STATUS_MS = 2400;

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);

interface NodeRefs {
  def: SkillNodeDef;
  el: HTMLButtonElement;
}

export class SkillTreePanel {
  private root: HTMLElement;
  private callbacks: SkillTreeCallbacks;
  private tooltip: HTMLElement;
  private me: PlayerState | null = null;
  private heroBuilt: string | null = null;
  private nodes = new Map<string, NodeRefs>();
  private pending: { nodeId: string; timer: number } | null = null;
  private stateSig = '';
  private hoverId: string | null = null;
  private pointsEl: HTMLElement | null = null;
  private statusEl: HTMLElement | null = null;
  private statusTimer: number | null = null;
  private pathHeads = new Map<SkillPathId, HTMLElement>();

  constructor(root: HTMLElement, callbacks: SkillTreeCallbacks) {
    this.root = root;
    this.callbacks = callbacks;
    this.tooltip = document.createElement('div');
    this.tooltip.className = 'shop-tooltip skill-tooltip hidden';
    document.body.appendChild(this.tooltip);
  }

  public isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  public toggle(me: PlayerState): void {
    if (this.isOpen()) this.close();
    else this.open(me);
  }

  public open(me: PlayerState): void {
    this.me = me;
    if (this.heroBuilt !== me.heroClass) this.build(me);
    this.stateSig = '';
    this.refresh();
    this.root.classList.remove('hidden');
    this.root.classList.remove('skill-panel--enter');
    void this.root.offsetWidth;
    this.root.classList.add('skill-panel--enter');
    window.setTimeout(() => this.root.classList.remove('skill-panel--enter'), 260);
  }

  public close(): void {
    if (!this.isOpen()) return;
    this.root.classList.add('hidden');
    this.hideTooltip();
    this.callbacks.onClose();
  }

  /** Call on every snapshot (cheap when nothing changed). */
  public update(me: PlayerState): void {
    this.me = me;
    if (!this.isOpen()) return;
    if (this.heroBuilt !== me.heroClass) this.build(me);
    this.refresh();
  }

  public handleResult(res: SkillNodeResultPayload): void {
    if (this.pending?.nodeId === res.nodeId) {
      window.clearTimeout(this.pending.timer);
      this.pending = null;
    }
    const refs = this.nodes.get(res.nodeId);
    if (res.ok) {
      SoundEffects.playSkillLearn();
      if (refs) {
        this.restartAnim(refs.el, 'skill-node--learned');
        const burst = document.createElement('span');
        burst.className = 'skill-burst';
        refs.el.appendChild(burst);
        window.setTimeout(() => burst.remove(), 700);
      }
      this.showStatus(`${refs?.def.kind === 'keystone' ? 'Keystone' : 'Learned'}: ${res.message}`, true);
    } else {
      SoundEffects.playShopDenied();
      this.restartAnim(refs?.el ?? this.root, 'shop-shake');
      this.showStatus(res.message, false);
    }
    this.stateSig = '';
    if (this.me && this.isOpen()) this.refresh();
  }

  // -----------------------------------------------------------------------------------------

  private build(me: PlayerState): void {
    const meta = HERO_ROSTER[me.heroClass] || HERO_ROSTER.garrik;
    const tree = SKILL_TREES[me.heroClass];
    const colors = PATH_COLORS[me.heroClass] ?? PATH_COLORS.garrik;
    this.heroBuilt = me.heroClass;
    this.nodes.clear();
    this.pathHeads.clear();
    this.root.style.setProperty('--skill-accent', meta.accentColor);
    this.root.style.setProperty('--path-a', colors.A);
    this.root.style.setProperty('--path-b', colors.B);

    this.root.innerHTML = `
      <div class="skill-head">
        <div class="skill-crest">${skillIcon(HERO_SKILL_CREST[me.heroClass] ?? 'crit')}</div>
        <div class="skill-head-text">
          <div class="skill-title">${esc(meta.shortName)}’s Skill Tree</div>
          <div class="skill-subtitle">${esc(meta.epithet)}</div>
        </div>
        <div class="skill-points" title="Unspent skill points (1 per level)">
          <span class="skill-points-num tabular">0</span>
          <span class="skill-points-label">points</span>
        </div>
        <button class="shop-close skill-close" type="button" aria-label="Close skill tree" title="Close [K]">${shopIcon('close')}</button>
      </div>
      <div class="skill-keys">
        <span>Click a glowing skill or press <span class="key-badge">1</span> / <span class="key-badge">2</span> to quick-learn</span>
        <span><span class="key-badge">K</span> or <span class="key-badge">Esc</span> close</span>
      </div>
      <div class="skill-paths"></div>
      <div class="shop-status skill-status"></div>
    `;
    this.pointsEl = this.root.querySelector('.skill-points-num');
    this.statusEl = this.root.querySelector('.skill-status');
    this.root.querySelector('.skill-close')?.addEventListener('click', () => this.close());
    const pathsEl = this.root.querySelector('.skill-paths') as HTMLElement;
    for (const p of tree.paths) pathsEl.appendChild(this.buildPath(p));
  }

  private buildPath(p: SkillPathDef): HTMLElement {
    const col = document.createElement('div');
    col.className = `skill-path skill-path--${p.id.toLowerCase()}`;
    const head = document.createElement('div');
    head.className = 'skill-path-head';
    head.innerHTML = `
      <div class="skill-path-title"><span class="key-badge">${p.id === 'A' ? '1' : '2'}</span> ${esc(p.title)}</div>
      <div class="skill-path-tagline">${esc(p.tagline)}</div>
      <div class="skill-path-count tabular"></div>
    `;
    this.pathHeads.set(p.id, head);
    col.appendChild(head);

    for (const row of [1, 2, 3, 4, 5, 6] as SkillRow[]) {
      const rowNodes = p.nodes.filter((n) => n.row === row);
      const isKeystoneRow = rowNodes[0]?.kind === 'keystone';
      const rowEl = document.createElement('div');
      rowEl.className = `skill-row${isKeystoneRow ? ' skill-row--keystone' : ''}`;
      rowEl.dataset.row = String(row);
      const lv = document.createElement('div');
      lv.className = 'skill-row-level';
      lv.innerHTML = isKeystoneRow ? `&#9733; Lv ${SKILL_ROWS[row].minLevel}` : `Lv ${SKILL_ROWS[row].minLevel}`;
      rowEl.appendChild(lv);
      const nodesEl = document.createElement('div');
      nodesEl.className = 'skill-row-nodes';
      for (const n of rowNodes) nodesEl.appendChild(this.buildNode(n));
      rowEl.appendChild(nodesEl);
      col.appendChild(rowEl);
    }
    return col;
  }

  private buildNode(def: SkillNodeDef): HTMLElement {
    const wrapEl = document.createElement('div');
    wrapEl.className = 'skill-node-wrap';
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `skill-node${def.kind === 'keystone' ? ' skill-node--keystone' : ''}`;
    el.dataset.node = def.id;
    el.setAttribute('aria-label', `${def.name}: ${def.detail}`);
    el.innerHTML = `<span class="skill-node-icon">${skillIcon(def.icon, def.id)}</span>`;
    const label = document.createElement('div');
    label.className = 'skill-node-name';
    label.textContent = def.name;
    wrapEl.append(el, label);
    const refs: NodeRefs = { def, el };
    this.nodes.set(def.id, refs);

    el.addEventListener('mouseenter', () => {
      this.hoverId = def.id;
      this.showTooltip(refs);
    });
    el.addEventListener('mouseleave', () => {
      this.hoverId = null;
      this.hideTooltip();
    });
    el.addEventListener('focus', () => this.showTooltip(refs));
    el.addEventListener('blur', () => this.hideTooltip());
    el.addEventListener('click', () => this.tryLearn(refs));
    return wrapEl;
  }

  private tryLearn(refs: NodeRefs): void {
    const me = this.me;
    if (!me || this.pending) return;
    const check = canUnlockSkillNode(me, refs.def.id);
    if (!check.ok) {
      if (check.reason !== 'owned') {
        SoundEffects.playShopDenied();
        this.restartAnim(refs.el, 'shop-shake');
        this.showStatus(this.lockText(refs.def), false);
      }
      return;
    }
    this.pending = {
      nodeId: refs.def.id,
      timer: window.setTimeout(() => {
        this.pending = null;
        this.stateSig = '';
        if (this.me) this.refresh();
      }, PENDING_TIMEOUT_MS),
    };
    refs.el.classList.add('is-pending');
    this.callbacks.onUnlock(refs.def.id);
  }

  /** Path the player is building (more points; ties go to A). The next node there gets the spotlight. */
  private activePath(me: PlayerState): SkillPathId {
    return pointsInPath(me, 'B') > pointsInPath(me, 'A') ? 'B' : 'A';
  }

  private refresh(): void {
    const me = this.me;
    if (!me) return;
    const points = unspentSkillPoints(me);
    const sig = `${me.level}|${me.skillNodes.join(',')}|${this.pending?.nodeId ?? ''}`;
    if (sig === this.stateSig) return;
    this.stateSig = sig;

    if (this.pointsEl) this.pointsEl.textContent = String(points);
    this.root.classList.toggle('skill-panel--has-points', points > 0);

    const active = this.activePath(me);
    const tree = SKILL_TREES[me.heroClass];
    let nextId: string | null = null;
    if (points > 0) {
      const order = active === 'A' ? tree.paths : [tree.paths[1], tree.paths[0]];
      for (const p of order) {
        const n = p.nodes.find((x) => canUnlockSkillNode(me, x.id).ok);
        if (n) {
          nextId = n.id;
          break;
        }
      }
    }

    for (const p of tree.paths) {
      const head = this.pathHeads.get(p.id);
      const count = head?.querySelector('.skill-path-count');
      if (count) count.textContent = `${pointsInPath(me, p.id)} / 9`;
      head?.classList.toggle('is-active', p.id === active && me.skillNodes.length > 0);
    }

    // Rows: lit when the hero owns a node there (draws the connecting spine)
    this.root.querySelectorAll<HTMLElement>('.skill-path').forEach((col, idx) => {
      const p = tree.paths[idx];
      col.querySelectorAll<HTMLElement>('.skill-row').forEach((rowEl) => {
        const row = Number(rowEl.dataset.row) as SkillRow;
        const owned = p.nodes.some((n) => n.row === row && me.skillNodes.includes(n.id));
        rowEl.classList.toggle('is-lit', owned);
        rowEl.classList.toggle('is-open', me.level >= SKILL_ROWS[row].minLevel);
      });
    });

    for (const refs of this.nodes.values()) {
      const id = refs.def.id;
      const owned = me.skillNodes.includes(id);
      const check = canUnlockSkillNode(me, id);
      const available = !owned && check.ok;
      // "Reachable" = only waiting on a point (shown warmer than hard-locked nodes)
      const reachable = !owned && !check.ok && check.reason === 'no_points';
      const cl = refs.el.classList;
      cl.toggle('is-owned', owned);
      cl.toggle('is-available', available);
      cl.toggle('is-reachable', reachable);
      cl.toggle('is-locked', !owned && !available && !reachable);
      cl.toggle('is-next', id === nextId);
      cl.toggle('is-pending', this.pending?.nodeId === id);
      refs.el.disabled = false;
    }
    if (this.hoverId) {
      const refs = this.nodes.get(this.hoverId);
      if (refs) this.showTooltip(refs);
    }
  }

  private lockText(def: SkillNodeDef): string {
    const me = this.me;
    if (!me) return '';
    const check = canUnlockSkillNode(me, def.id);
    if (check.ok) return 'Click to learn';
    const pathTitle = SKILL_TREES[me.heroClass].paths.find((p) => p.id === def.path)?.title ?? '';
    switch (check.reason) {
      case 'owned':
        return 'Learned';
      case 'no_points':
        return 'Ready when you level up';
      case 'level':
        return `Unlocks at Lv ${check.needLevel}`;
      case 'path_points':
        return `Needs ${check.needPathPoints} points in ${pathTitle}`;
      default:
        return 'Locked';
    }
  }

  private abilityLabel(def: SkillNodeDef): string {
    const meta = HERO_ROSTER[def.hero];
    if (def.ability === 'stats') return 'Hero stats';
    if (def.ability === 'passive') return `Passive • ${meta.passiveName}`;
    const ab = meta.abilities[def.ability] ?? meta.abilities.w ?? meta.abilities.e;
    return ab ? `${ab.displayKey} • ${ab.name}` : 'Ability';
  }

  private showTooltip(refs: NodeRefs): void {
    const def = refs.def;
    const me = this.me;
    const owned = Boolean(me?.skillNodes.includes(def.id));
    const status = owned ? 'Learned' : this.lockText(def);
    const kindChip =
      def.kind === 'keystone'
        ? `<span class="skill-tip-chip is-keystone">&#9733; Keystone &bull; Lv ${SKILL_ROWS[def.row].minLevel}</span>`
        : `<span class="skill-tip-chip">Lv ${SKILL_ROWS[def.row].minLevel}</span>`;
    this.tooltip.innerHTML = `
      <div class="shop-tooltip-name">${esc(def.name)}</div>
      <div class="skill-tip-meta">${kindChip}<span class="skill-tip-ability">${esc(this.abilityLabel(def))}</span></div>
      <div class="skill-tip-detail">${esc(def.detail)}</div>
      <div class="skill-tip-status ${owned ? 'is-owned' : status === 'Click to learn' ? 'is-ready' : ''}">${esc(status)}</div>
    `;
    this.tooltip.classList.remove('hidden');
    const r = refs.el.getBoundingClientRect();
    const tw = this.tooltip.offsetWidth || 240;
    const th = this.tooltip.offsetHeight || 120;
    let left = r.right + 10;
    if (left + tw > window.innerWidth - 8) left = r.left - tw - 10;
    let top = r.top + r.height / 2 - th / 2;
    top = Math.max(8, Math.min(window.innerHeight - th - 8, top));
    this.tooltip.style.left = `${Math.max(8, left)}px`;
    this.tooltip.style.top = `${top}px`;
  }

  private hideTooltip(): void {
    this.tooltip.classList.add('hidden');
  }

  private showStatus(text: string, ok: boolean): void {
    if (!this.statusEl) return;
    this.statusEl.textContent = text;
    this.statusEl.classList.add('is-visible');
    this.statusEl.classList.toggle('is-ok', ok);
    this.statusEl.classList.toggle('is-bad', !ok);
    if (this.statusTimer !== null) window.clearTimeout(this.statusTimer);
    this.statusTimer = window.setTimeout(() => this.statusEl?.classList.remove('is-visible'), STATUS_MS);
  }

  private restartAnim(el: HTMLElement, cls: string): void {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    window.setTimeout(() => el.classList.remove(cls), 700);
  }
}
