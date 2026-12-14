/**
 * Death / respawn overlay (patch 0.5.0, Step 3). While the local hero is down: the world fades to grey,
 * a Cinzel countdown ring shows the seconds left, a line says what killed you, and two buttons open the
 * skill tree [K] and the Fountain Shop [B] (upgrades can be bought while dead).
 */
import { HERO_ROSTER, type DeathCause, type PlayerState } from '../../../shared/protocol';
import { unspentSkillPoints } from '../../../shared/skillTrees';
import { PortraitCache, VICTORIAN_PORTRAIT_FRAME_CLASS } from './PortraitCache';
import { shopIcon } from './ShopIcons';
import { skillIcon } from './SkillTreeIcons';

export interface DeathOverlayCallbacks {
  onSkills: () => void;
  onShop: () => void;
}

const TIER_LABEL: Record<number, string> = { 1: 'Tier I', 2: 'Tier II', 3: 'Tier III' };
const RING_R = 44;
const RING_LEN = 2 * Math.PI * RING_R;

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);

/** Headline, cause line and a short tip for each way to die. */
export function describeDeath(cause: DeathCause | null | undefined): { title: string; line: string; tip: string } {
  if (!cause) return { title: 'You Were Slain', line: 'Something got you.', tip: 'Stick with your partner.' };
  const name = esc(cause.name);
  switch (cause.kind) {
    case 'hero':
      return {
        title: 'You Were Slain',
        line: `Slain by <strong>${name}</strong>`,
        tip: 'They earned your bounty. Get it back with your partner.',
      };
    case 'boss':
      return { title: 'Crushed', line: `Crushed by <strong>${name}</strong>`, tip: 'Step inside the ring, out of the cleave.' };
    case 'turret':
      return { title: 'Skewered', line: 'Shot by <strong>an enemy Ballista</strong>', tip: 'Ballistas ramp up. Don’t stand in their range.' };
    case 'fog':
      return { title: 'Lost in the Fog', line: 'Swallowed by <strong>the Fog</strong>', tip: 'Break the Fog Anchors, or stay out.' };
    case 'COLLAPSE_DEATH':
      return {
        title: 'Swallowed by the Collapse',
        line: 'Consumed by <strong>the Collapse Fog</strong>',
        tip: 'The fog burns harder every second. Stay ahead of the edge and head for extraction.',
      };
    case 'self_burn':
      return { title: 'Extra Crispy', line: 'Burned to a crisp by <strong>your own spells</strong>', tip: 'Cooling Salve [E] puts you out.' };
    case 'hazard':
      return { title: 'Flattened', line: `Done in by <strong>${name}</strong>`, tip: 'Mind the scenery.' };
    case 'mob':
    default: {
      const tier = cause.tier ?? 1;
      const tip =
        tier >= 3
          ? 'Tier III tiles want a full duo, gear and keystones.'
          : tier === 2
            ? 'Tier II packs hit hard. Bring your partner.'
            : 'Dodge the glowing wind-ups and fight next to your partner.';
      return { title: 'You Were Slain', line: `Slain by <strong>${name}</strong>`, tip };
    }
  }
}

export class DeathOverlay {
  private root: HTMLElement;
  private shown = false;
  private causeKey = '';
  private ringFg: SVGCircleElement | null = null;
  private secondsEl: HTMLElement | null = null;
  private skillBadge: HTMLElement | null = null;

  constructor(root: HTMLElement, callbacks: DeathOverlayCallbacks) {
    this.root = root;
    root.innerHTML = `
      <div class="death-vignette"></div>
      <div class="death-card" role="status" aria-live="polite">
        <div class="death-title"></div>
        <div class="death-cause"></div>
        <div class="death-ring">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle class="death-ring-bg" cx="50" cy="50" r="${RING_R}"/>
            <circle class="death-ring-fg" cx="50" cy="50" r="${RING_R}" stroke-dasharray="${RING_LEN.toFixed(1)}" stroke-dashoffset="0"/>
          </svg>
          <div class="death-ring-num tabular">0</div>
        </div>
        <div class="death-sub">Back at your fountain soon</div>
        <div class="death-actions">
          <button class="death-btn death-btn--skills" type="button">
            <span class="death-btn-icon">${skillIcon('crit')}</span>
            <span>Skills <span class="key-badge">K</span></span>
            <span class="skill-hud-badge hidden">0</span>
          </button>
          <button class="death-btn death-btn--shop" type="button">
            <span class="death-btn-icon">${shopIcon('coin')}</span>
            <span>Upgrades <span class="key-badge">B</span></span>
          </button>
        </div>
        <div class="death-tip"></div>
      </div>
    `;
    this.ringFg = root.querySelector('.death-ring-fg');
    this.secondsEl = root.querySelector('.death-ring-num');
    this.skillBadge = root.querySelector('.death-btn--skills .skill-hud-badge');
    root.querySelector('.death-btn--skills')?.addEventListener('click', () => callbacks.onSkills());
    root.querySelector('.death-btn--shop')?.addEventListener('click', () => callbacks.onShop());
  }

  public isShown(): boolean {
    return this.shown;
  }

  public update(me: PlayerState | undefined): void {
    const dead = Boolean(me && me.respawnTimer > 0 && !me.extracted);
    if (!dead || !me) {
      if (this.shown) {
        this.shown = false;
        this.root.classList.add('hidden');
        document.body.classList.remove('is-hero-dead');
        this.causeKey = '';
      }
      return;
    }
    if (!this.shown) {
      this.shown = true;
      this.root.classList.remove('hidden');
      document.body.classList.add('is-hero-dead');
      this.root.classList.remove('death-overlay--enter');
      void this.root.offsetWidth;
      this.root.classList.add('death-overlay--enter');
    }

    const key = JSON.stringify(me.deathCause ?? null);
    if (key !== this.causeKey) {
      this.causeKey = key;
      const d = describeDeath(me.deathCause);
      (this.root.querySelector('.death-title') as HTMLElement).textContent = d.title;
      const cause = me.deathCause;
      const portrait =
        cause?.kind === 'hero' && cause.heroClass
          ? `<span class="${VICTORIAN_PORTRAIT_FRAME_CLASS} death-cause-portrait"><img src="${PortraitCache.getUrl(cause.heroClass)}" alt="${esc(
              HERO_ROSTER[cause.heroClass]?.shortName ?? ''
            )}" /></span>`
          : '';
      const tierChip =
        cause?.kind === 'mob' && cause.tier
          ? `<span class="death-tier-chip tier-${cause.tier}">${TIER_LABEL[cause.tier]}</span>`
          : '';
      (this.root.querySelector('.death-cause') as HTMLElement).innerHTML = `${portrait}<span>${d.line}</span>${tierChip}`;
      (this.root.querySelector('.death-tip') as HTMLElement).textContent = d.tip;
    }

    const total = Math.max(me.respawnTotal ?? me.respawnTimer, 0.1);
    const frac = Math.max(0, Math.min(1, me.respawnTimer / total));
    if (this.ringFg) this.ringFg.style.strokeDashoffset = `${(RING_LEN * (1 - frac)).toFixed(1)}`;
    if (this.secondsEl) this.secondsEl.textContent = String(Math.ceil(me.respawnTimer));
    if (this.skillBadge) {
      const pts = unspentSkillPoints(me);
      this.skillBadge.textContent = String(pts);
      this.skillBadge.classList.toggle('hidden', pts <= 0);
    }
  }
}
