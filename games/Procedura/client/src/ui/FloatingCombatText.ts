import * as THREE from 'three';
import { CombatFloatingEvent } from '../../../shared/protocol';

interface PooledTextNode {
  el: HTMLDivElement;
  timer: number | null;
  inUse: boolean;
}

interface PooledParticleNode {
  el: HTMLDivElement;
  timer: number | null;
  anim: Animation | null;
  inUse: boolean;
}

const MAX_TEXT_POOL = 64;
const MAX_PARTICLE_POOL = 48;

export class FloatingCombatText {
  private readonly layer: HTMLElement;
  private readonly vignetteEl: HTMLElement | null;
  private readonly seenIds = new Set<string>();
  private readonly seenQueue: string[] = [];
  private readonly textPool: PooledTextNode[] = [];
  private readonly particlePool: PooledParticleNode[] = [];
  private textCursor = 0;
  private particleCursor = 0;
  private vignetteTimer: number | null = null;
  private currentHpRatio = 1;

  constructor(layer: HTMLElement, vignetteEl: HTMLElement | null = null) {
    this.layer = layer;
    this.vignetteEl = vignetteEl;
  }

  private acquireTextNode(): PooledTextNode {
    const free = this.textPool.find((n) => !n.inUse);
    if (free) {
      free.inUse = true;
      return free;
    }
    if (this.textPool.length < MAX_TEXT_POOL) {
      const el = document.createElement('div');
      el.style.display = 'none';
      this.layer.appendChild(el);
      const node: PooledTextNode = { el, timer: null, inUse: true };
      this.textPool.push(node);
      return node;
    }
    const recycled = this.textPool[this.textCursor % this.textPool.length];
    this.textCursor = (this.textCursor + 1) % this.textPool.length;
    if (recycled.timer !== null) {
      window.clearTimeout(recycled.timer);
      recycled.timer = null;
    }
    recycled.inUse = true;
    return recycled;
  }

  private releaseTextNode(node: PooledTextNode): void {
    if (node.timer !== null) {
      window.clearTimeout(node.timer);
      node.timer = null;
    }
    node.inUse = false;
    node.el.style.display = 'none';
    node.el.className = 'floating-text hidden';
  }

  private acquireParticleNode(): PooledParticleNode {
    const free = this.particlePool.find((n) => !n.inUse);
    if (free) {
      free.inUse = true;
      return free;
    }
    if (this.particlePool.length < MAX_PARTICLE_POOL) {
      const el = document.createElement('div');
      el.style.display = 'none';
      this.layer.appendChild(el);
      const node: PooledParticleNode = { el, timer: null, anim: null, inUse: true };
      this.particlePool.push(node);
      return node;
    }
    const recycled = this.particlePool[this.particleCursor % this.particlePool.length];
    this.particleCursor = (this.particleCursor + 1) % this.particlePool.length;
    if (recycled.timer !== null) {
      window.clearTimeout(recycled.timer);
      recycled.timer = null;
    }
    recycled.anim?.cancel();
    recycled.anim = null;
    recycled.inUse = true;
    return recycled;
  }

  private releaseParticleNode(node: PooledParticleNode): void {
    if (node.timer !== null) {
      window.clearTimeout(node.timer);
      node.timer = null;
    }
    node.anim?.cancel();
    node.anim = null;
    node.inUse = false;
    node.el.style.display = 'none';
  }

  /**
   * Industry-standard graduated health blood blur thresholds:
   * - > 50% HP: 0% blood vignette (clear screen)
   * - <= 50% HP: mild amber-crimson periphery (.vignette-tier-50)
   * - <= 25% HP: pronounced crimson periphery (.vignette-tier-25)
   * - <= 10% HP: critical pulsing blood blur (.vignette-tier-10)
   */
  public updateHealthVignette(hpRatio: number, active: boolean): void {
    this.currentHpRatio = hpRatio;
    if (!this.vignetteEl) return;

    if (!active || hpRatio > 0.5) {
      this.vignetteEl.classList.remove(
        'vignette-tier-50',
        'vignette-tier-25',
        'vignette-tier-10',
        'vignette-hit-bump',
        'active'
      );
      return;
    }

    const tier50 = hpRatio > 0.25 && hpRatio <= 0.5;
    const tier25 = hpRatio > 0.1 && hpRatio <= 0.25;
    const tier10 = hpRatio <= 0.1;

    this.vignetteEl.classList.toggle('vignette-tier-50', tier50);
    this.vignetteEl.classList.toggle('vignette-tier-25', tier25);
    this.vignetteEl.classList.toggle('vignette-tier-10', tier10);
  }

  public spawnFromSnapshot(
    events: CombatFloatingEvent[] | undefined,
    camera: THREE.Camera,
    localPlayerId: string | null,
    localPos?: { x: number; z: number } | null
  ): void {
    if (!events || events.length === 0) return;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (this.seenIds.has(ev.id)) continue;
      this.seenIds.add(ev.id);
      this.seenQueue.push(ev.id);
      if (this.seenQueue.length > 300) {
        const oldest = this.seenQueue.shift();
        if (oldest) this.seenIds.delete(oldest);
      }

      const heightOffset =
        ev.kind === 'player_hit'
          ? 2.4
          : ev.kind === 'crit'
            ? 2.25
            : ev.kind === 'status' || ev.kind === 'level'
              ? 2.7
              : 1.85;

      const vec = new THREE.Vector3(ev.x, heightOffset, ev.z);
      vec.project(camera);
      if (vec.z > 1) continue;

      const jitterX = ((i % 5) - 2) * 14 + (Math.random() - 0.5) * 14;
      const jitterY = Math.floor(i / 5) * -10 + (Math.random() - 0.5) * 8;
      const screenX = (vec.x * 0.5 + 0.5) * window.innerWidth + jitterX;
      const screenY = (-(vec.y * 0.5) + 0.5) * window.innerHeight + jitterY;

      const kindClass =
        ev.kind === 'crit'
          ? 'flt-crit'
          : ev.kind === 'player_hit'
            ? 'flt-player-hit'
            : ev.kind === 'enemy_hit'
              ? 'flt-enemy-hit'
              : ev.kind === 'heal'
                ? 'flt-heal'
                : ev.kind === 'level'
                  ? 'flt-level'
                  : 'flt-status';

      // Shared kill rewards for this hero: coins (gold) and sparkles (XP) fly from the kill into the hero
      if (ev.kind === 'loot' && ev.targetId && ev.targetId === localPlayerId && localPos) {
        const hv = new THREE.Vector3(localPos.x, 1.2, localPos.z).project(camera);
        if (hv.z <= 1) {
          const heroX = (hv.x * 0.5 + 0.5) * window.innerWidth;
          const heroY = (-(hv.y * 0.5) + 0.5) * window.innerHeight;
          this.spawnRewardMagnet(screenX - jitterX, screenY - jitterY, heroX, heroY, (ev.amount ?? 0) > 0);
        }
      }

      const node = this.acquireTextNode();
      const el = node.el;
      el.style.animation = 'none';
      el.style.display = '';
      el.className = `floating-text ${kindClass}`;
      el.style.left = `${screenX}px`;
      el.style.top = `${screenY}px`;
      el.style.color = ev.color;
      el.textContent = ev.text;
      void el.offsetWidth;
      el.style.animation = '';

      if (
        ev.kind === 'player_hit' &&
        ev.targetId === localPlayerId &&
        this.vignetteEl &&
        this.currentHpRatio <= 0.5
      ) {
        this.pulseDamageVignette();
      }

      node.timer = window.setTimeout(() => {
        this.releaseTextNode(node);
      }, 1150);
    }
  }

  /** A handful of coins and XP sparkles arc from (fromX, fromY) into the hero at (toX, toY). */
  private spawnRewardMagnet(fromX: number, fromY: number, toX: number, toY: number, withGold: boolean): void {
    const count = withGold ? 6 : 4;
    for (let i = 0; i < count; i++) {
      const isCoin = withGold && i % 2 === 0;
      const node = this.acquireParticleNode();
      const p = node.el;
      p.className = isCoin ? 'flt-coin' : 'flt-spark';
      p.style.display = '';
      const sx = fromX + (Math.random() - 0.5) * 34;
      const sy = fromY + (Math.random() - 0.5) * 22;
      p.style.left = `${sx}px`;
      p.style.top = `${sy}px`;
      // Burst outward a little, then get pulled into the hero
      const burstX = (Math.random() - 0.5) * 60;
      const burstY = -20 - Math.random() * 30;
      const dur = 620 + i * 55;
      if (typeof p.animate === 'function') {
        const anim = p.animate(
          [
            { transform: 'translate(0, 0) scale(0.6)', opacity: 0.2 },
            { transform: `translate(${burstX}px, ${burstY}px) scale(1.1)`, opacity: 1, offset: 0.3 },
            { transform: `translate(${toX - sx}px, ${toY - sy}px) scale(0.35)`, opacity: 0.9 },
          ],
          { duration: dur, easing: 'cubic-bezier(0.45, 0, 0.75, 1)', fill: 'forwards' }
        );
        node.anim = anim;
        anim.onfinish = () => this.releaseParticleNode(node);
      }
      node.timer = window.setTimeout(() => this.releaseParticleNode(node), dur + 200);
    }
  }

  private pulseDamageVignette(): void {
    if (!this.vignetteEl || this.currentHpRatio > 0.5) return;
    this.vignetteEl.classList.add('vignette-hit-bump');
    if (this.vignetteTimer !== null) {
      window.clearTimeout(this.vignetteTimer);
    }
    this.vignetteTimer = window.setTimeout(() => {
      this.vignetteEl?.classList.remove('vignette-hit-bump');
      this.vignetteTimer = null;
    }, 200);
  }
}
