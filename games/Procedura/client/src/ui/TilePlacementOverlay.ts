import {
  BiomeType,
  CardinalDir,
  OpenExitSlot,
  PendingTileDraftOption,
  PlayerState,
  TILE_WORLD_SIZE,
  TileData,
  WorldSnapshot,
  cardCanAttachToSlot,
  countSlotConnections,
  rotateExits,
  rotateLocalPoint,
} from '../../../shared/protocol';
import { OverlayNavActions } from '../input/InputManager';

export interface TilePlacementCallbacks {
  onSelectCard: (index: number) => void;
  onRotate: (delta: 1 | -1) => void;
  onPlaceTile: (gridX: number, gridZ: number, rotation: number) => void;
  onAiAssistOrSkip: () => void;
}

interface ScreenSlotRect {
  slot: OpenExitSlot;
  x: number;
  y: number;
  size: number;
  valid: boolean;
  connections: number;
}

const BIOME_COLORS: Record<BiomeType, { fill: string; stroke: string; accent: string }> = {
  fountain: { fill: '#4e4132', stroke: '#f0b84a', accent: '#67e8f9' },
  whispering_forest: { fill: '#284024', stroke: '#4ade80', accent: '#86efac' },
  mossy_cavern: { fill: '#283142', stroke: '#60a5fa', accent: '#5eead4' },
  ruined_market: { fill: '#523b26', stroke: '#f59e0b', accent: '#fde047' },
  sunken_courtyard: { fill: '#253d3a', stroke: '#2dd4bf', accent: '#99f6e4' },
};

export class TilePlacementOverlay {
  private readonly root: HTMLElement;
  private readonly modeBadgeEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly subtitleEl: HTMLElement;
  private readonly timerBadgeEl: HTMLElement;
  private readonly deckCounterEl: HTMLElement;
  private readonly cardTabsEl: HTMLElement;
  private readonly cardCanvas: HTMLCanvasElement;
  private readonly cardNameEl: HTMLElement;
  private readonly cardMetaEl: HTMLElement;
  private readonly cardSightlinesEl: HTMLElement;
  private readonly cardLoreEl: HTMLElement;
  private readonly aiBreakdownBox: HTMLElement;
  private readonly btnRotateCcw: HTMLButtonElement;
  private readonly btnRotateCw: HTMLButtonElement;
  private readonly btnConfirmPlace: HTMLButtonElement;
  private readonly btnAiAssist: HTMLButtonElement;

  private readonly mapCanvas: HTMLCanvasElement;
  private readonly mapSlotStatusEl: HTMLElement;
  private readonly slotChipListEl: HTMLElement;
  private readonly inputModeBadgeEl: HTMLElement;

  private readonly callbacks: TilePlacementCallbacks;
  private selectedSlotKey: string | null = null;
  private hoveredSlotKey: string | null = null;
  private screenSlotRects: ScreenSlotRect[] = [];
  private lastSnapshot: WorldSnapshot | null = null;
  private lastLocalPlayerId: string | null = null;
  private lastTabsSig = '';

  constructor(callbacks: TilePlacementCallbacks) {
    this.callbacks = callbacks;

    this.root = document.getElementById('split-placement-overlay')!;
    this.modeBadgeEl = document.getElementById('sp-mode-badge')!;
    this.titleEl = document.getElementById('sp-title')!;
    this.subtitleEl = document.getElementById('sp-subtitle')!;
    this.timerBadgeEl = document.getElementById('sp-timer-badge')!;
    this.deckCounterEl = document.getElementById('sp-deck-counter')!;
    this.cardTabsEl = document.getElementById('sp-card-tabs')!;
    this.cardCanvas = document.getElementById('sp-card-canvas') as HTMLCanvasElement;
    this.cardNameEl = document.getElementById('sp-card-name')!;
    this.cardMetaEl = document.getElementById('sp-card-meta')!;
    this.cardSightlinesEl = document.getElementById('sp-card-sightlines')!;
    this.cardLoreEl = document.getElementById('sp-card-lore')!;
    this.aiBreakdownBox = document.getElementById('sp-ai-breakdown')!;
    this.btnRotateCcw = document.getElementById('sp-btn-rot-ccw') as HTMLButtonElement;
    this.btnRotateCw = document.getElementById('sp-btn-rot-cw') as HTMLButtonElement;
    this.btnConfirmPlace = document.getElementById('sp-btn-confirm') as HTMLButtonElement;
    this.btnAiAssist = document.getElementById('sp-btn-ai-assist') as HTMLButtonElement;

    this.mapCanvas = document.getElementById('sp-map-canvas') as HTMLCanvasElement;
    this.mapSlotStatusEl = document.getElementById('sp-slot-status')!;
    this.slotChipListEl = document.getElementById('sp-slot-chips')!;
    this.inputModeBadgeEl = document.getElementById('sp-input-badge')!;

    this.bindEvents();
  }

  private bindEvents(): void {
    this.btnRotateCcw.addEventListener('click', () => this.callbacks.onRotate(-1));
    this.btnRotateCw.addEventListener('click', () => this.callbacks.onRotate(1));
    this.btnConfirmPlace.addEventListener('click', () => this.confirmSelectedSlot());
    this.btnAiAssist.addEventListener('click', () => this.callbacks.onAiAssistOrSkip());

    this.mapCanvas.addEventListener('mousemove', (e) => {
      const hit = this.hitTestMapCanvas(e.clientX, e.clientY);
      this.hoveredSlotKey = hit ? `${hit.slot.gridX},${hit.slot.gridZ}` : null;
      if (hit && hit.valid) {
        this.selectedSlotKey = this.hoveredSlotKey;
      }
      this.mapCanvas.style.cursor = hit && hit.valid ? 'pointer' : 'default';
      this.redrawCanvases();
    });

    this.mapCanvas.addEventListener('mouseleave', () => {
      this.hoveredSlotKey = null;
      this.redrawCanvases();
    });

    this.mapCanvas.addEventListener('click', (e) => {
      const hit = this.hitTestMapCanvas(e.clientX, e.clientY);
      if (!hit || !hit.valid) return;
      this.selectedSlotKey = `${hit.slot.gridX},${hit.slot.gridZ}`;
      this.confirmSelectedSlot();
    });

    this.mapCanvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.callbacks.onRotate(1);
    });

    this.mapCanvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.callbacks.onRotate(e.deltaY > 0 ? 1 : -1);
      },
      { passive: false }
    );
  }

  public isActive(snapshot: WorldSnapshot | null, localPlayerId: string | null): boolean {
    if (!snapshot) return false;
    if (snapshot.phase === 'opening_draft') return true;
    const me = localPlayerId
      ? snapshot.players.find((p) => p.id === localPlayerId)
      : undefined;
    return Boolean(me && me.isPlacingTile && me.pendingDraft);
  }

  private getActiveContext(
    snapshot: WorldSnapshot,
    localPlayerId: string | null
  ): {
    mode: 'opening_draft' | 'in_game_frozen';
    canAct: boolean;
    awaitingAiFifth: boolean;
    options: PendingTileDraftOption[];
    selectedIndex: number;
    rotation: number;
    openExits: OpenExitSlot[];
  } | null {
    if (snapshot.phase === 'opening_draft') {
      const od = snapshot.openingDraft;
      return {
        mode: 'opening_draft',
        canAct: !od.awaitingAiFifth && od.currentPickerId === localPlayerId,
        awaitingAiFifth: od.awaitingAiFifth,
        options: od.hand,
        selectedIndex: od.selectedHandIndex,
        rotation: od.rotation,
        openExits: snapshot.openExits,
      };
    }

    const me = localPlayerId
      ? snapshot.players.find((p) => p.id === localPlayerId)
      : undefined;
    if (me && me.isPlacingTile && me.pendingDraft) {
      return {
        mode: 'in_game_frozen',
        canAct: true,
        awaitingAiFifth: false,
        options: me.pendingDraft.options,
        selectedIndex: me.pendingDraft.selectedIndex,
        rotation: me.pendingDraft.rotation,
        openExits: snapshot.openExits,
      };
    }

    return null;
  }

  private getValidSlotsForContext(
    option: PendingTileDraftOption | undefined,
    rotation: number,
    openExits: OpenExitSlot[]
  ): OpenExitSlot[] {
    if (!option) return [];
    return openExits.filter((slot) => cardCanAttachToSlot(option.baseExits, rotation, slot));
  }

  public handleOverlayNav(
    nav: OverlayNavActions,
    snapshot: WorldSnapshot,
    localPlayerId: string | null
  ): void {
    const ctx = this.getActiveContext(snapshot, localPlayerId);
    if (!ctx) return;

    if (ctx.awaitingAiFifth) {
      if (nav.confirm) {
        this.callbacks.onAiAssistOrSkip();
      }
      return;
    }

    if (!ctx.canAct) return;

    if (nav.rotateDelta !== 0) {
      this.callbacks.onRotate(nav.rotateDelta);
    }

    if (nav.cycleCardDelta !== 0 && ctx.options.length > 1) {
      const next = (ctx.selectedIndex + nav.cycleCardDelta + ctx.options.length) % ctx.options.length;
      this.callbacks.onSelectCard(next);
    }

    if (nav.moveDirX !== 0 || nav.moveDirZ !== 0) {
      const chosen = ctx.options[ctx.selectedIndex] || ctx.options[0];
      const validSlots = this.getValidSlotsForContext(chosen, ctx.rotation, ctx.openExits);
      this.stepSpatialSlotSelection(validSlots, nav.moveDirX, nav.moveDirZ);
      this.redrawCanvases();
    }

    if (nav.confirm) {
      this.confirmSelectedSlot();
    }
  }

  /**
   * Moves the map cursor spatially toward the best valid attachment slot in `(dirX, dirZ)`.
   * Used by both Gamepad Left Stick / D-Pad and Keyboard WASD / Arrow keys!
   */
  public stepSpatialSlotSelection(
    validSlots: OpenExitSlot[],
    dirX: -1 | 0 | 1,
    dirZ: -1 | 0 | 1
  ): void {
    if (validSlots.length === 0) return;

    const current = validSlots.find(
      (s) => `${s.gridX},${s.gridZ}` === this.selectedSlotKey
    );
    if (!current) {
      this.selectedSlotKey = `${validSlots[0].gridX},${validSlots[0].gridZ}`;
      return;
    }

    let best: OpenExitSlot | null = null;
    let bestScore = Infinity;

    for (const candidate of validSlots) {
      if (candidate.gridX === current.gridX && candidate.gridZ === current.gridZ) continue;
      const dx = candidate.gridX - current.gridX;
      const dz = candidate.gridZ - current.gridZ;
      const dot = dx * dirX + dz * dirZ;
      if (dot <= 0) continue;
      const perp = Math.abs(dx * dirZ - dz * dirX);
      const dist = Math.hypot(dx, dz);
      const score = dist + perp * 1.15 - dot * 0.25;
      if (score < bestScore) {
        bestScore = score;
        best = candidate;
      }
    }

    if (best) {
      this.selectedSlotKey = `${best.gridX},${best.gridZ}`;
    } else {
      // Wrap sequentially if already at outer edge in that direction
      const curIdx = validSlots.findIndex(
        (s) => s.gridX === current.gridX && s.gridZ === current.gridZ
      );
      const step = dirX > 0 || dirZ > 0 ? 1 : -1;
      const next = validSlots[(curIdx + step + validSlots.length) % validSlots.length];
      this.selectedSlotKey = `${next.gridX},${next.gridZ}`;
    }
  }

  public confirmSelectedSlot(): void {
    if (!this.lastSnapshot) return;
    const ctx = this.getActiveContext(this.lastSnapshot, this.lastLocalPlayerId);
    if (!ctx || !ctx.canAct) return;

    const chosen = ctx.options[ctx.selectedIndex] || ctx.options[0];
    if (!chosen) return;

    const validSlots = this.getValidSlotsForContext(chosen, ctx.rotation, ctx.openExits);
    if (validSlots.length === 0) return;

    const target =
      validSlots.find((s) => `${s.gridX},${s.gridZ}` === this.selectedSlotKey) || validSlots[0];
    this.callbacks.onPlaceTile(target.gridX, target.gridZ, ctx.rotation);
  }

  public sync(
    snapshot: WorldSnapshot,
    localPlayerId: string | null,
    inputModeLabel: string
  ): void {
    this.lastSnapshot = snapshot;
    this.lastLocalPlayerId = localPlayerId;

    const ctx = this.getActiveContext(snapshot, localPlayerId);
    const visible = Boolean(ctx);
    this.root.classList.toggle('hidden', !visible);
    if (!visible || !ctx) {
      this.lastTabsSig = '';
      return;
    }

    this.inputModeBadgeEl.textContent = inputModeLabel;
    this.deckCounterEl.textContent = `${snapshot.lockedDeckName} • Deck ${snapshot.deckRemainingCount}/${snapshot.deckTotalCount} • Tiles ${snapshot.tiles.length}/${snapshot.maxMapTiles}`;

    const chosen = ctx.options[ctx.selectedIndex] || ctx.options[0];
    const validSlots = this.getValidSlotsForContext(chosen, ctx.rotation, ctx.openExits);

    // Ensure selectedSlotKey always points to a currently valid slot (defaulting to NE or SW flank if available!)
    if (
      validSlots.length > 0 &&
      (!this.selectedSlotKey ||
        !validSlots.some((s) => `${s.gridX},${s.gridZ}` === this.selectedSlotKey))
    ) {
      this.selectedSlotKey = `${validSlots[0].gridX},${validSlots[0].gridZ}`;
    } else if (validSlots.length === 0) {
      this.selectedSlotKey = null;
    }

    // Header & Mode Styling
    if (ctx.mode === 'opening_draft') {
      const od = snapshot.openingDraft;
      if (od.awaitingAiFifth) {
        this.modeBadgeEl.textContent = 'AI 5TH CARD • REPLAYABILITY PLACEMENT';
        this.modeBadgeEl.className = 'sp-mode-badge ai';
        this.titleEl.textContent = `Opening Draft Complete (5 / 5 Tiles Set)`;
        this.subtitleEl.textContent = `Launching 3D World & 5-to-1 Countdown in ${od.aiRevealSeconds.toFixed(1)}s...`;
        this.timerBadgeEl.textContent = `5/5 SET`;
      } else {
        this.modeBadgeEl.textContent = ctx.canAct
          ? `YOUR DRAFT TURN • PICK ${od.completedPicks + 1} OF 4 (+ AI 5TH)`
          : `WAITING ON ${od.currentPickerName.toUpperCase()} • PICK ${od.completedPicks + 1} OF 4`;
        this.modeBadgeEl.className = 'sp-mode-badge draft';
        this.titleEl.textContent = `60-Second Opening Frontier Draft`;
        this.subtitleEl.textContent = `Extend NE/SW flanks off the 5-tile starting cross or chain onto earlier placements.`;
        this.timerBadgeEl.textContent = `${Math.ceil(od.secondsRemaining)}s`;
      }
      this.btnAiAssist.classList.remove('hidden');
      this.btnAiAssist.textContent = od.awaitingAiFifth
        ? 'Start 5-4-3-2-1 Countdown Now [Enter / A]'
        : 'AI Auto-Place Turn';
      this.btnAiAssist.disabled = !od.awaitingAiFifth && !ctx.canAct;
    } else {
      this.modeBadgeEl.textContent = 'INVINCIBLE FROZEN STASIS — PROTECTED WHILE PLACING';
      this.modeBadgeEl.className = 'sp-mode-badge frozen';
      this.titleEl.textContent = `Unveil New Frontier Tile`;
      this.subtitleEl.textContent = `Your hero is frozen & invincible. Rotate & pick any glowing slot to snap straight back into combat!`;
      this.timerBadgeEl.textContent = `STASIS ON`;
      this.btnAiAssist.classList.add('hidden');
    }

    // AI Replayability Decision Card (shown when AI 5th card lands)
    if (ctx.mode === 'opening_draft' && snapshot.openingDraft.aiDecision) {
      const ai = snapshot.openingDraft.aiDecision;
      const b = ai.breakdown;
      this.aiBreakdownBox.classList.remove('hidden');
      this.aiBreakdownBox.innerHTML = `
        <div style="font-size:0.72rem;font-weight:700;color:#67e8f9;letter-spacing:0.08em;text-transform:uppercase;margin-bottom:4px;">
          AI Replayability Algorithm • Score ${ai.totalScore}
        </div>
        <div style="font-size:0.78rem;color:#efe3c8;line-height:1.35;margin-bottom:6px;">
          ${this.escapeHtml(ai.summary)}
        </div>
        <div class="ai-score-pills">
          <span>Loops +${b.loopScore}</span>
          <span>Spacing +${b.spacingScore}</span>
          <span>Resources/Biomes +${b.resourceScore}</span>
          <span>Match Variety +${b.noveltyScore}</span>
          <span>Frontier +${b.frontierScore}</span>
        </div>
      `;
    } else {
      this.aiBreakdownBox.classList.add('hidden');
    }

    // Card Tabs + Details
    const tabsSig = `${ctx.mode}|${ctx.canAct}|${ctx.selectedIndex}|${ctx.rotation}|${ctx.options
      .map((o) => o.id)
      .join(',')}|${validSlots.map((s) => `${s.gridX},${s.gridZ}`).join(';')}|${this.selectedSlotKey}`;

    if (tabsSig !== this.lastTabsSig) {
      this.lastTabsSig = tabsSig;
      this.renderCardTabs(ctx.options, ctx.selectedIndex, ctx.canAct);
      this.renderCardMetadata(chosen, ctx.rotation);
      this.renderSlotChips(validSlots, chosen, ctx.rotation, ctx.canAct);
    }

    this.btnRotateCcw.disabled = !ctx.canAct;
    this.btnRotateCw.disabled = !ctx.canAct;
    this.btnConfirmPlace.disabled = !ctx.canAct || validSlots.length === 0;

    const activeSlot = validSlots.find(
      (s) => `${s.gridX},${s.gridZ}` === this.selectedSlotKey
    );
    if (activeSlot && chosen) {
      const conns = countSlotConnections(chosen.baseExits, ctx.rotation, activeSlot);
      this.btnConfirmPlace.textContent = `Confirm Place at ${activeSlot.label}${
        conns >= 2 ? ` (LOOP x${conns}!)` : ''
      }`;
      this.mapSlotStatusEl.textContent = `Target: ${activeSlot.label} • ${
        activeSlot.flankTag || 'Open Slot'
      } • ${conns} connected edge(s) • Click slot or press [Enter / Gamepad A]`;
    } else if (ctx.awaitingAiFifth) {
      this.mapSlotStatusEl.textContent = `All 5 opening tiles set! Preparing 3D world generation...`;
    } else {
      this.mapSlotStatusEl.textContent = `Rotate tile [Q/T or LB/RB] to align an exit with a glowing frontier slot.`;
    }

    this.redrawCanvases();
  }

  private renderCardTabs(
    options: PendingTileDraftOption[],
    selectedIndex: number,
    canAct: boolean
  ): void {
    this.cardTabsEl.innerHTML = '';
    options.forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sp-card-tab ${idx === selectedIndex ? 'selected' : ''}`;
      btn.style.setProperty('--tab-accent', opt.accentColor);
      btn.disabled = !canAct;
      btn.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
          <span style="font-size:0.66rem;color:${opt.accentColor};font-weight:700;">#${String(
        opt.cardNumber
      ).padStart(2, '0')}</span>
          <span class="key-badge">${idx + 1}</span>
        </div>
        <div style="font-weight:700;font-size:0.78rem;color:#fff2d6;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
          ${this.escapeHtml(opt.name)}
        </div>
        <div style="font-size:0.65rem;color:#b8a78c;margin-top:2px;">
          ${opt.mobDensity} • +${opt.bonusGoldCache}g
        </div>
      `;
      btn.addEventListener('click', () => {
        if (canAct) this.callbacks.onSelectCard(idx);
      });
      this.cardTabsEl.appendChild(btn);
    });
  }

  private renderCardMetadata(
    card: PendingTileDraftOption | undefined,
    rotation: number
  ): void {
    if (!card) {
      this.cardNameEl.textContent = 'Waiting for deck...';
      this.cardMetaEl.innerHTML = '';
      this.cardSightlinesEl.textContent = '';
      this.cardLoreEl.textContent = '';
      return;
    }

    const rotatedExits = rotateExits(card.baseExits, rotation);
    const rotDeg = ((rotation % 4) + 4) % 4 * 90;
    this.cardNameEl.innerHTML = `
      <span style="color:${card.accentColor};">#${String(card.cardNumber).padStart(2, '0')}</span>
      ${this.escapeHtml(card.name)}
      <span style="font-size:0.74rem;color:#b29f82;font-weight:500;">(${rotDeg}&deg;)</span>
    `;

    this.cardMetaEl.innerHTML = `
      <span class="sp-meta-pill">Exits: <strong>${rotatedExits.join(' · ')}</strong></span>
      <span class="sp-meta-pill">Mobs: <strong>${card.mobDensity} (${card.spawnerCount})</strong></span>
      <span class="sp-meta-pill">Resources: <strong>${this.escapeHtml(card.resourceSummary)}</strong></span>
      <span class="sp-meta-pill">Hook: <strong>${this.escapeHtml(card.shrineHazardLabel)}</strong></span>
    `;
    this.cardSightlinesEl.textContent = `Sightlines: ${card.sightlines}`;
    this.cardLoreEl.textContent = `“${card.lore}”`;
  }

  private renderSlotChips(
    validSlots: OpenExitSlot[],
    card: PendingTileDraftOption | undefined,
    rotation: number,
    canAct: boolean
  ): void {
    this.slotChipListEl.innerHTML = '';
    if (!card) return;
    for (const slot of validSlots.slice(0, 8)) {
      const key = `${slot.gridX},${slot.gridZ}`;
      const isSelected = key === this.selectedSlotKey;
      const conns = countSlotConnections(card.baseExits, rotation, slot);
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `sp-slot-chip ${isSelected ? 'selected' : ''}`;
      chip.disabled = !canAct;
      chip.innerHTML = `
        <span>${this.escapeHtml(slot.label)}</span>
        ${conns >= 2 ? `<span class="sp-loop-tag">LOOP x${conns}</span>` : ''}
      `;
      chip.addEventListener('mouseenter', () => {
        this.selectedSlotKey = key;
        this.redrawCanvases();
      });
      chip.addEventListener('click', () => {
        this.selectedSlotKey = key;
        this.confirmSelectedSlot();
      });
      this.slotChipListEl.appendChild(chip);
    }
  }

  private redrawCanvases(): void {
    if (!this.lastSnapshot) return;
    const ctx = this.getActiveContext(this.lastSnapshot, this.lastLocalPlayerId);
    if (!ctx) return;

    const chosen = ctx.options[ctx.selectedIndex] || ctx.options[0];
    this.drawCardPreviewCanvas(chosen, ctx.rotation);
    this.drawTacticalMapCanvas(this.lastSnapshot, chosen, ctx.rotation, ctx.openExits);
  }

  /**
   * Renders the active deterministic 2x card layout (paths, obstacles, spawners, resources,
   * shrines/hazards, chest, and live rotated exit arrows) on the left pane.
   */
  private drawCardPreviewCanvas(
    card: PendingTileDraftOption | undefined,
    rotation: number
  ): void {
    const c = this.cardCanvas;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const W = c.width;
    const H = c.height;
    ctx.clearRect(0, 0, W, H);

    // Misty twilight backdrop
    ctx.fillStyle = '#0e0c14';
    ctx.fillRect(0, 0, W, H);
    if (!card) return;

    const pad = 26;
    const size = W - pad * 2;
    const pal = BIOME_COLORS[card.biome] || BIOME_COLORS.whispering_forest;
    const rotatedExits = rotateExits(card.baseExits, rotation);

    // Soft feathered outer mist glow
    const grad = ctx.createRadialGradient(W / 2, H / 2, size * 0.28, W / 2, H / 2, W * 0.52);
    grad.addColorStop(0, pal.fill);
    grad.addColorStop(0.78, pal.fill);
    grad.addColorStop(1, 'rgba(14, 12, 20, 0.92)');
    ctx.fillStyle = grad;
    ctx.fillRect(pad - 6, pad - 6, size + 12, size + 12);

    // Subtle biome border frame
    ctx.strokeStyle = pal.stroke;
    ctx.lineWidth = 2;
    ctx.strokeRect(pad, pad, size, size);

    // Wide organic paths connecting exits through center
    ctx.fillStyle = 'rgba(218, 186, 134, 0.24)';
    const pathW = size * 0.26;
    const cx = W / 2;
    const cy = H / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, pathW * 0.82, 0, Math.PI * 2);
    ctx.fill();

    if (rotatedExits.includes('N')) ctx.fillRect(cx - pathW / 2, pad, pathW, size / 2);
    if (rotatedExits.includes('S')) ctx.fillRect(cx - pathW / 2, cy, pathW, size / 2);
    if (rotatedExits.includes('W')) ctx.fillRect(pad, cy - pathW / 2, size / 2, pathW);
    if (rotatedExits.includes('E')) ctx.fillRect(cx, cy - pathW / 2, size / 2, pathW);

    const toPx = (lx: number, lz: number): [number, number] => [
      cx + (lx / (TILE_WORLD_SIZE / 2)) * (size / 2),
      cy + (lz / (TILE_WORLD_SIZE / 2)) * (size / 2),
    ];

    // Obstacles (rotated deterministically!)
    for (const obs of card.obstacles) {
      const [rx, rz] = rotateLocalPoint(obs.x, obs.z, rotation);
      const [px, py] = toPx(rx, rz);
      const pr = Math.max(4, (obs.radius / (TILE_WORLD_SIZE / 2)) * (size / 2));
      ctx.fillStyle =
        obs.kind === 'tree'
          ? '#226b2d'
          : obs.kind === 'stalagmite'
            ? '#64748b'
            : obs.kind === 'market_stall'
              ? '#b45309'
              : '#78716c';
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Shrine or Hazard ring
    if (card.shrineHazard) {
      const [rx, rz] = rotateLocalPoint(card.shrineHazard.x, card.shrineHazard.z, rotation);
      const [px, py] = toPx(rx, rz);
      ctx.strokeStyle = card.shrineHazard.isHazard ? '#fb923c' : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = card.shrineHazard.isHazard
        ? 'rgba(251, 146, 60, 0.25)'
        : 'rgba(56, 189, 248, 0.22)';
      ctx.fill();
    }

    // Resource Nodes (gold/emerald diamonds)
    for (const res of card.resourceNodes) {
      const [rx, rz] = rotateLocalPoint(res.x, res.z, rotation);
      const [px, py] = toPx(rx, rz);
      ctx.fillStyle =
        res.kind === 'sunpetal_herb'
          ? '#4ade80'
          : res.kind === 'arcane_crystal'
            ? '#38bdf8'
            : '#fde047';
      ctx.beginPath();
      ctx.moveTo(px, py - 5);
      ctx.lineTo(px + 5, py);
      ctx.lineTo(px, py + 5);
      ctx.lineTo(px - 5, py);
      ctx.closePath();
      ctx.fill();
    }

    // Spawners (crimson triangles)
    for (const [sx, sz] of card.spawnerSlots) {
      const [rx, rz] = rotateLocalPoint(sx, sz, rotation);
      const [px, py] = toPx(rx, rz);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.moveTo(px, py - 6);
      ctx.lineTo(px + 6, py + 5);
      ctx.lineTo(px - 6, py + 5);
      ctx.closePath();
      ctx.fill();
    }

    // Waystone Chest marker
    const [chX, chZ] = rotateLocalPoint(card.chestOffset[0], card.chestOffset[1], rotation);
    const [cpx, cpy] = toPx(chX, chZ);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(cpx - 4.5, cpy - 4.5, 9, 9);
    ctx.strokeStyle = '#1c1510';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cpx - 4.5, cpy - 4.5, 9, 9);

    // Cardinal Exit Arrows on outside edges
    const drawExitArrow = (dir: CardinalDir) => {
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (dir === 'N') ctx.fillText('▲ N', cx, 13);
      if (dir === 'S') ctx.fillText('▼ S', cx, H - 12);
      if (dir === 'W') ctx.fillText('◀ W', 13, cy);
      if (dir === 'E') ctx.fillText('E ▶', W - 13, cy);
    };
    for (const dir of rotatedExits) drawExitArrow(dir);
  }

  /**
   * Renders the full zoom-fitted tactical dungeon map on the right pane,
   * with hovering mist surround, placed tiles, hero pins, glowing valid attachment slots,
   * and live rotated ghost preview on the active slot!
   */
  private drawTacticalMapCanvas(
    snapshot: WorldSnapshot,
    activeCard: PendingTileDraftOption | undefined,
    rotation: number,
    openExits: OpenExitSlot[]
  ): void {
    const c = this.mapCanvas;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const W = c.width;
    const H = c.height;
    ctx.clearRect(0, 0, W, H);

    // Swirling twilight mist backdrop
    const bg = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.62);
    bg.addColorStop(0, '#181524');
    bg.addColorStop(1, '#090710');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Compute dynamic grid bounding box covering all tiles + open exits with 1-tile breathing room
    let minX = -2;
    let maxX = 2;
    let minZ = -2;
    let maxZ = 2;
    for (const t of snapshot.tiles) {
      minX = Math.min(minX, t.gridX - 1);
      maxX = Math.max(maxX, t.gridX + 1);
      minZ = Math.min(minZ, t.gridZ - 1);
      maxZ = Math.max(maxZ, t.gridZ + 1);
    }
    for (const s of openExits) {
      minX = Math.min(minX, s.gridX);
      maxX = Math.max(maxX, s.gridX);
      minZ = Math.min(minZ, s.gridZ);
      maxZ = Math.max(maxZ, s.gridZ);
    }

    const spanCols = Math.max(5, maxX - minX + 1);
    const spanRows = Math.max(5, maxZ - minZ + 1);
    const pad = 28;
    const cellSize = Math.floor(Math.min((W - pad * 2) / spanCols, (H - pad * 2) / spanRows));
    const gridW = spanCols * cellSize;
    const gridH = spanRows * cellSize;
    const originX = Math.floor((W - gridW) / 2);
    const originY = Math.floor((H - gridH) / 2);

    const cellRect = (gx: number, gz: number) => ({
      x: originX + (gx - minX) * cellSize,
      y: originY + (gz - minZ) * cellSize,
    });

    // Subtle mist-veiled background grid hints
    ctx.strokeStyle = 'rgba(130, 145, 185, 0.09)';
    ctx.lineWidth = 1;
    for (let gx = minX; gx <= maxX; gx++) {
      for (let gz = minZ; gz <= maxZ; gz++) {
        const { x, y } = cellRect(gx, gz);
        ctx.strokeRect(x + 2, y + 2, cellSize - 4, cellSize - 4);
      }
    }

    // 1. Draw Placed Tiles
    for (const tile of snapshot.tiles) {
      const { x, y } = cellRect(tile.gridX, tile.gridZ);
      this.drawMiniTileOnMap(ctx, tile, x, y, cellSize);
    }

    // 2. Draw Valid & Open Attachment Slots + Live Rotated Ghost Tile Preview
    this.screenSlotRects = [];
    const rotatedExits = activeCard ? rotateExits(activeCard.baseExits, rotation) : [];

    for (const slot of openExits) {
      const { x, y } = cellRect(slot.gridX, slot.gridZ);
      const key = `${slot.gridX},${slot.gridZ}`;
      const valid = activeCard
        ? cardCanAttachToSlot(activeCard.baseExits, rotation, slot)
        : false;
      const connections = activeCard
        ? countSlotConnections(activeCard.baseExits, rotation, slot)
        : 0;

      this.screenSlotRects.push({ slot, x, y, size: cellSize, valid, connections });

      const isSelected = key === this.selectedSlotKey && valid;
      const isHovered = key === this.hoveredSlotKey && valid;

      if (valid) {
        // Draw slot highlight
        ctx.fillStyle = isSelected
          ? 'rgba(74, 222, 128, 0.30)'
          : isHovered
            ? 'rgba(74, 222, 128, 0.22)'
            : 'rgba(74, 222, 128, 0.12)';
        ctx.fillRect(x + 3, y + 3, cellSize - 6, cellSize - 6);

        ctx.strokeStyle = isSelected ? '#fde047' : '#4ade80';
        ctx.lineWidth = isSelected ? 3 : 1.75;
        ctx.setLineDash(isSelected ? [] : [5, 4]);
        ctx.strokeRect(x + 3, y + 3, cellSize - 6, cellSize - 6);
        ctx.setLineDash([]);

        // Live Ghost Tile Exit Preview inside the selected slot!
        if (isSelected && activeCard) {
          const pal = BIOME_COLORS[activeCard.biome];
          ctx.fillStyle = `${pal.fill}bb`;
          ctx.fillRect(x + 6, y + 6, cellSize - 12, cellSize - 12);

          ctx.fillStyle = 'rgba(253, 224, 71, 0.65)';
          const pw = Math.max(8, cellSize * 0.22);
          const midX = x + cellSize / 2;
          const midY = y + cellSize / 2;
          if (rotatedExits.includes('N')) ctx.fillRect(midX - pw / 2, y + 4, pw, cellSize / 2 - 4);
          if (rotatedExits.includes('S')) ctx.fillRect(midX - pw / 2, midY, pw, cellSize / 2 - 4);
          if (rotatedExits.includes('W')) ctx.fillRect(x + 4, midY - pw / 2, cellSize / 2 - 4, pw);
          if (rotatedExits.includes('E')) ctx.fillRect(midX, midY - pw / 2, cellSize / 2 - 4, pw);
        }

        // Flank / Chain Label inside slot
        ctx.fillStyle = isSelected ? '#fef08a' : '#bbf7d0';
        ctx.font = `bold ${cellSize >= 76 ? 10 : 9}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const shortTag =
          slot.gridX === 1 && slot.gridZ === -1
            ? 'NE FLANK'
            : slot.gridX === -1 && slot.gridZ === 1
              ? 'SW FLANK'
              : slot.gridX === -1 && slot.gridZ === -1
                ? 'NW FLANK'
                : slot.gridX === 1 && slot.gridZ === 1
                  ? 'SE FLANK'
                  : slot.chainedFrom
                    ? 'CHAIN'
                    : `${slot.gridX},${slot.gridZ}`;
        ctx.fillText(shortTag, x + cellSize / 2, y + cellSize / 2 - (connections >= 2 ? 6 : 0));

        if (connections >= 2) {
          ctx.fillStyle = '#38bdf8';
          ctx.font = 'bold 9px Inter, sans-serif';
          ctx.fillText(`LOOP x${connections}`, x + cellSize / 2, y + cellSize / 2 + 8);
        }
      } else {
        // Non-matching open slot (hint that rotating tile can unlock it!)
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.35)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.strokeRect(x + 4, y + 4, cellSize - 8, cellSize - 8);
        ctx.setLineDash([]);
      }
    }

    // 3. Highlight AI 5th Card beacon if placed!
    if (snapshot.phase === 'opening_draft' && snapshot.openingDraft.aiDecision) {
      const ai = snapshot.openingDraft.aiDecision;
      const { x, y } = cellRect(ai.gridX, ai.gridZ);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(x + 2, y + 2, cellSize - 4, cellSize - 4);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 10px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('★ AI 5TH', x + cellSize / 2, y + 13);
    }

    // 4. Draw Hero Pins during In-Game Frozen Placement
    if (snapshot.phase !== 'opening_draft') {
      for (const p of snapshot.players) {
        if (p.extracted) continue;
        const fx = p.x / TILE_WORLD_SIZE;
        const fz = p.z / TILE_WORLD_SIZE;
        const px = originX + (fx - minX + 0.5) * cellSize;
        const py = originY + (fz - minZ + 0.5) * cellSize;
        const isMe = p.id === this.lastLocalPlayerId;
        ctx.fillStyle = isMe ? '#38bdf8' : '#f59e0b';
        ctx.beginPath();
        ctx.arc(px, py, isMe ? 6 : 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  private drawMiniTileOnMap(
    ctx: CanvasRenderingContext2D,
    tile: TileData,
    x: number,
    y: number,
    size: number
  ): void {
    const pal = BIOME_COLORS[tile.biome] || BIOME_COLORS.whispering_forest;
    ctx.fillStyle = tile.corrupted ? '#4c1d95' : pal.fill;
    ctx.fillRect(x + 2, y + 2, size - 4, size - 4);

    // Draw open corridor bands extending seamlessly to tile edges
    ctx.fillStyle = 'rgba(222, 194, 146, 0.28)';
    const pw = Math.max(8, size * 0.24);
    const midX = x + size / 2;
    const midY = y + size / 2;
    ctx.beginPath();
    ctx.arc(midX, midY, pw * 0.72, 0, Math.PI * 2);
    ctx.fill();
    if (tile.exits.includes('N')) ctx.fillRect(midX - pw / 2, y + 2, pw, size / 2 - 2);
    if (tile.exits.includes('S')) ctx.fillRect(midX - pw / 2, midY, pw, size / 2 - 2);
    if (tile.exits.includes('W')) ctx.fillRect(x + 2, midY - pw / 2, size / 2 - 2, pw);
    if (tile.exits.includes('E')) ctx.fillRect(midX, midY - pw / 2, size / 2 - 2, pw);

    ctx.strokeStyle = tile.isAiFifth ? '#38bdf8' : pal.stroke;
    ctx.lineWidth = tile.biome === 'fountain' || tile.isAiFifth ? 2.5 : 1.25;
    ctx.strokeRect(x + 2, y + 2, size - 4, size - 4);

    // Center marker
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (tile.biome === 'fountain') {
      ctx.fillStyle = '#67e8f9';
      ctx.beginPath();
      ctx.arc(midX, midY, Math.max(5, size * 0.13), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff8e1';
      ctx.font = 'bold 9px Inter, sans-serif';
      ctx.fillText('FOUNTAIN', midX, y + size - 11);
    } else {
      ctx.fillStyle = '#f8edd6';
      ctx.font = `bold ${size >= 76 ? 10 : 9}px Inter, sans-serif`;
      const tag = tile.isStartingCross
        ? 'CROSS'
        : `#${String(tile.cardNumber).padStart(2, '0')}`;
      ctx.fillText(tag, midX, midY);
    }
  }

  private hitTestMapCanvas(clientX: number, clientY: number): ScreenSlotRect | null {
    const rect = this.mapCanvas.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * this.mapCanvas.width;
    const sy = ((clientY - rect.top) / rect.height) * this.mapCanvas.height;

    for (const r of this.screenSlotRects) {
      if (sx >= r.x && sx <= r.x + r.size && sy >= r.y && sy <= r.y + r.size) {
        return r;
      }
    }
    return null;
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
