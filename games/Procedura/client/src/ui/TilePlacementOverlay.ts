import {
  BiomeType,
  CardinalDir,
  DeckThemeId,
  OpenExitSlot,
  PendingTileDraftOption,
  TILE_WORLD_SIZE,
  WorldSnapshot,
  cardCanAttachToSlot,
  countSlotConnections,
  rotateExits,
  rotateLocalPoint,
} from '../../../shared/protocol';
import { DECK_THEMES } from '../../../shared/themedDecks';
import {
  type AceSanctumVariant,
  type CompiledTileTopology,
  TILE_TOPOLOGY_TEMPLATES,
  TOPOLOGY_GRID_SIZE,
  TOPOLOGY_MASK,
  type TopologyCardLike,
  type TopologyTemplateId,
  compileTileTopology,
  getCardPlacecraftSummary,
  resolveCardAceVariant,
  resolveCardTopologyId,
} from '../../../shared/tileTopology';
import { OverlayNavActions } from '../input/InputManager';
import type { PlacementSceneContext } from '../scene/DungeonScene';

export const MINI_CARD_CSS_SIZE = 112;
export const MINI_CARD_DPR = 2;

export interface ResolvedDraftCardPlacecraft {
  topologyId: TopologyTemplateId;
  aceVariant?: AceSanctumVariant;
  /** Short 1-word shape chip (CHOKE, SPLIT, ROTARY, VAULT, GAUNTLET, CLOISTER, ACE, CAUSEWAY, ARCADE). */
  topologyShapeChip: string;
  topologyLabel: string;
  specialSpotBadge: string;
  specialistBadge: string;
  loreTag: string;
  adversarialHint: string;
  specialSpotIconSvg: string;
  specialistIconSvg: string;
}

const SHORT_TOPOLOGY_SHAPE_CHIP: Readonly<Record<TopologyTemplateId, string>> = {
  split_hedge: 'SPLIT',
  twin_causeway: 'SPLIT',
  stanchion_arcade: 'ARCADE',
  promenade_cloister: 'CLOISTER',
  roundabout_hub: 'ROTARY',
  hourglass_choke: 'CHOKE',
  horseshoe_vault: 'VAULT',
  switchback_pit: 'GAUNTLET',
  ace_sanctum: 'ACE',
};

function getSpecialSpotIconSvg(topologyId: TopologyTemplateId, spotLabel: string): string {
  const lower = spotLabel.toLowerCase();
  if (lower.includes('bell') || lower.includes('clock')) {
    return '<svg class="lp-chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5a3.5 3.5 0 0 1 3.5 3.5v2.6l1.3 1.9H3.2l1.3-1.9V6A3.5 3.5 0 0 1 8 2.5Z" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round"/><path d="M6.4 12.2a1.7 1.7 0 0 0 3.2 0" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>';
  }
  if (lower.includes('gate') || lower.includes('boom') || lower.includes('grate') || lower.includes('latch')) {
    return '<svg class="lp-chip-svg" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="3" width="11" height="10" rx="1.5" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M6 3v10M10 3v10M2.5 8h11" stroke="currentColor" stroke-width="1.4"/></svg>';
  }
  if (lower.includes('vane') || lower.includes('rotary') || lower.includes('semaphore') || topologyId === 'roundabout_hub') {
    return '<svg class="lp-chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M12.5 8a4.5 4.5 0 1 1-1.3-3.2" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/><path d="M11.2 2.4v2.6H8.6" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  if (lower.includes('shop') || lower.includes('anvil') || lower.includes('tap') || lower.includes('stove') || lower.includes('exchequer')) {
    return '<svg class="lp-chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6.5h11l-1.5 3.5H5L3.8 13h8.4" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  if (lower.includes('lantern') || lower.includes('lamp') || lower.includes('ward') || lower.includes('beacon')) {
    return '<svg class="lp-chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2l1.6 3.7L13.5 7l-3.2 2.4.9 3.9L8 11.2 4.8 13.3l.9-3.9L2.5 7l3.9-1.3Z" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linejoin="round"/></svg>';
  }
  if (lower.includes('valve') || lower.includes('wheel') || lower.includes('crank') || lower.includes('damper') || lower.includes('sluice')) {
    return '<svg class="lp-chip-svg" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.6" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M8 3.4v9.2M3.4 8h9.2" stroke="currentColor" stroke-width="1.4"/></svg>';
  }
  return '<svg class="lp-chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2L13 8l-5 5.8L3 8Z" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round"/><circle cx="8" cy="8" r="1.5" fill="currentColor"/></svg>';
}

const SPECIALIST_CREST_SVG =
  '<svg class="lp-chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2l4.8 2v3.7c0 3-2 4.9-4.8 5.9-2.8-1-4.8-2.9-4.8-5.9V4.2Z" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round"/><circle cx="8" cy="7.4" r="1.4" fill="currentColor"/></svg>';

export function resolveDraftCardPlacecraft(
  opt: PendingTileDraftOption,
  deckId?: DeckThemeId | null
): ResolvedDraftCardPlacecraft {
  const cardLike: TopologyCardLike = {
    id: opt.cardId || opt.id,
    deckId: deckId ?? undefined,
    archetypeId: opt.archetypeId,
    cardArchitecture: opt.cardArchitecture,
    name: opt.name,
    cardNumber: opt.cardNumber,
    baseExits: opt.baseExits,
    biome: opt.biome,
    tier: opt.tier,
    lateGameDynamic: opt.lateGameDynamic,
  };
  const summary = getCardPlacecraftSummary(cardLike);
  const topologyId: TopologyTemplateId =
    opt.topologyId && opt.topologyId in TILE_TOPOLOGY_TEMPLATES
      ? (opt.topologyId as TopologyTemplateId)
      : summary.topologyId;
  const aceVariant =
    topologyId === 'ace_sanctum' ? resolveCardAceVariant(cardLike) : undefined;
  const topologyShapeChip = SHORT_TOPOLOGY_SHAPE_CHIP[topologyId] ?? summary.topologyBadge;
  const specialSpotBadge = opt.specialSpotBadge?.trim() || summary.specialSpotBadge;
  const specialistBadge = opt.specialistBadge?.trim() || summary.specialistBadge;
  const loreTag = opt.loreTag?.trim() || summary.loreTag || opt.lore || opt.strategicTag;
  const topologyLabel = opt.topologyLabel?.trim() || summary.topologyLabel;

  return {
    topologyId,
    ...(aceVariant ? { aceVariant } : {}),
    topologyShapeChip,
    topologyLabel,
    specialSpotBadge,
    specialistBadge,
    loreTag,
    adversarialHint: summary.adversarialHint,
    specialSpotIconSvg: getSpecialSpotIconSvg(topologyId, specialSpotBadge),
    specialistIconSvg: SPECIALIST_CREST_SVG,
  };
}

export interface TilePlacementCallbacks {
  onSelectCard: (index: number) => void;
  onRotate: (delta: 1 | -1) => void;
  onPlaceTile: (gridX: number, gridZ: number, rotation: number) => void;
  onAiAssistOrSkip: () => void;
  onCenterMap?: () => void;
}

export interface TileMiniPalette {
  fill: string;
  stroke: string;
  accent: string;
}

const BIOME_COLORS: Record<BiomeType, TileMiniPalette> = {
  fountain: { fill: '#4e4132', stroke: '#f0b84a', accent: '#67e8f9' },
  whispering_forest: { fill: '#284024', stroke: '#4ade80', accent: '#86efac' },
  mossy_cavern: { fill: '#283142', stroke: '#60a5fa', accent: '#5eead4' },
  ruined_market: { fill: '#523b26', stroke: '#f59e0b', accent: '#fde047' },
  sunken_courtyard: { fill: '#253d3a', stroke: '#2dd4bf', accent: '#99f6e4' },
  waterfall: { fill: '#1b354d', stroke: '#38bdf8', accent: '#7dd3fc' },
  drawbridge: { fill: '#4d3b27', stroke: '#d97706', accent: '#fbbf24' },
  boss_transition: { fill: '#3b1d2e', stroke: '#ef4444', accent: '#f87171' },
  zeppelin_zone: { fill: '#233b42', stroke: '#38bdf8', accent: '#bae6fd' },
};

export const DECK_BIOME_PALETTES: Record<DeckThemeId, Partial<Record<BiomeType, TileMiniPalette>>> = {
  emerald_weald: {
    whispering_forest: { fill: '#284024', stroke: '#4ade80', accent: '#86efac' },
    mossy_cavern: { fill: '#273a32', stroke: '#34d399', accent: '#6ee7b7' },
    ruined_market: { fill: '#4a3d24', stroke: '#d4a857', accent: '#fde047' },
    sunken_courtyard: { fill: '#253d34', stroke: '#2dd4bf', accent: '#99f6e4' },
  },
  ironpeak_delve: {
    whispering_forest: { fill: '#2c3038', stroke: '#f97316', accent: '#fb923c' },
    mossy_cavern: { fill: '#252830', stroke: '#ea580c', accent: '#fdba74' },
    ruined_market: { fill: '#332b28', stroke: '#f59e0b', accent: '#fde047' },
    sunken_courtyard: { fill: '#292e36', stroke: '#fb923c', accent: '#fed7aa' },
  },
  frostpeak_spire: {
    whispering_forest: { fill: '#1e3246', stroke: '#38bdf8', accent: '#bae6fd' },
    mossy_cavern: { fill: '#192b3d', stroke: '#7dd3fc', accent: '#e0f2fe' },
    ruined_market: { fill: '#293544', stroke: '#60a5fa', accent: '#dbeafe' },
    sunken_courtyard: { fill: '#1a2e42', stroke: '#67e8f9', accent: '#cffafe' },
  },
  sunken_empire: {
    whispering_forest: { fill: '#173836', stroke: '#2dd4bf', accent: '#facc15' },
    mossy_cavern: { fill: '#142f38', stroke: '#14b8a6', accent: '#fde047' },
    ruined_market: { fill: '#2b342b', stroke: '#eab308', accent: '#5eead4' },
    sunken_courtyard: { fill: '#163b3b', stroke: '#2dd4bf', accent: '#fef08a' },
  },
};

export function getDeckBiomePalette(
  deckId: DeckThemeId | null | undefined,
  biome: BiomeType
): TileMiniPalette {
  if (deckId && DECK_BIOME_PALETTES[deckId]?.[biome]) {
    return DECK_BIOME_PALETTES[deckId][biome]!;
  }
  return BIOME_COLORS[biome] || BIOME_COLORS.whispering_forest;
}

interface InteractiveSlotHit {
  slot: OpenExitSlot;
  cx: number;
  cy: number;
  halfDiag: number;
}

interface ActivePlacementContext {
  mode: 'opening_draft' | 'in_game_frozen';
  canAct: boolean;
  awaitingAiFifth: boolean;
  options: PendingTileDraftOption[];
  selectedIndex: number;
  rotation: number;
  openExits: OpenExitSlot[];
}

export class TilePlacementOverlay {
  private readonly root: HTMLElement;
  private readonly modeBadgeEl: HTMLElement;
  private readonly ruleBadgeEl: HTMLElement | null;
  private readonly titleEl: HTMLElement;
  private readonly subtitleEl: HTMLElement;
  private readonly timerBadgeEl: HTMLElement;
  private readonly deckCounterEl: HTMLElement;
  private readonly aiBreakdownBox: HTMLElement;
  private readonly activePreviewCanvas: HTMLCanvasElement | null;
  private readonly activeMetaEl: HTMLElement | null;
  private readonly interactiveMapCanvas: HTMLCanvasElement | null;
  private readonly cardHandEl: HTMLElement;
  private readonly slotStatusEl: HTMLElement;
  private readonly btnRotateCcw: HTMLButtonElement;
  private readonly btnRotateCw: HTMLButtonElement;
  private readonly btnConfirmPlace: HTMLButtonElement;
  private readonly btnAiAssist: HTMLButtonElement;
  private readonly btnCenterMap: HTMLButtonElement | null;
  private readonly inputModeBadgeEl: HTMLElement;

  private readonly callbacks: TilePlacementCallbacks;
  private selectedSlotKey: string | null = null;
  private hoveredSlotKey: string | null = null;
  private mapSlotHits: InteractiveSlotHit[] = [];
  private lastSnapshot: WorldSnapshot | null = null;
  private lastLocalPlayerId: string | null = null;
  private lastHandSig = '';

  constructor(callbacks: TilePlacementCallbacks) {
    this.callbacks = callbacks;

    this.root = document.getElementById('live-placement-hud')!;
    this.modeBadgeEl = document.getElementById('lp-mode-badge')!;
    this.ruleBadgeEl = document.getElementById('lp-rule-badge');
    this.titleEl = document.getElementById('lp-title')!;
    this.subtitleEl = document.getElementById('lp-subtitle')!;
    this.timerBadgeEl = document.getElementById('lp-timer-badge')!;
    this.deckCounterEl = document.getElementById('lp-deck-counter')!;
    this.aiBreakdownBox = document.getElementById('lp-ai-breakdown')!;
    this.activePreviewCanvas = document.getElementById('lp-active-preview-canvas') as HTMLCanvasElement | null;
    this.activeMetaEl = document.getElementById('lp-active-meta');
    this.interactiveMapCanvas = document.getElementById('lp-interactive-map') as HTMLCanvasElement | null;
    this.cardHandEl = document.getElementById('lp-card-hand')!;
    this.slotStatusEl = document.getElementById('lp-slot-status')!;
    this.btnRotateCcw = document.getElementById('lp-btn-rot-ccw') as HTMLButtonElement;
    this.btnRotateCw = document.getElementById('lp-btn-rot-cw') as HTMLButtonElement;
    this.btnConfirmPlace = document.getElementById('lp-btn-confirm') as HTMLButtonElement;
    this.btnAiAssist = document.getElementById('lp-btn-ai-assist') as HTMLButtonElement;
    this.btnCenterMap = document.getElementById('lp-btn-center-map') as HTMLButtonElement | null;
    this.inputModeBadgeEl = document.getElementById('lp-input-badge')!;

    this.btnRotateCcw.addEventListener('click', () => this.callbacks.onRotate(-1));
    this.btnRotateCw.addEventListener('click', () => this.callbacks.onRotate(1));
    this.btnConfirmPlace.addEventListener('click', () => this.confirmSelectedSlot());
    this.btnAiAssist.addEventListener('click', () => this.callbacks.onAiAssistOrSkip());
    if (this.btnCenterMap) {
      this.btnCenterMap.addEventListener('click', () => this.callbacks.onCenterMap?.());
    }

    if (this.interactiveMapCanvas) {
      this.interactiveMapCanvas.addEventListener('mousemove', (e) => {
        const hit = this.pickInteractiveSlot(e.clientX, e.clientY);
        this.setHoveredSlotFromScene(hit ? hit.slot : null);
      });
      this.interactiveMapCanvas.addEventListener('mouseleave', () => {
        this.setHoveredSlotFromScene(null);
      });
      this.interactiveMapCanvas.addEventListener('click', (e) => {
        const hit = this.pickInteractiveSlot(e.clientX, e.clientY);
        if (!hit) return;
        this.placeAtSlotFromScene(hit.slot);
      });
    }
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
  ): ActivePlacementContext | null {
    const me = localPlayerId
      ? snapshot.players.find((p) => p.id === localPlayerId)
      : undefined;
    const drawbridgeLowered = Boolean(snapshot.matchState?.spineGates?.drawbridgeLowered);
    const filterExitsForTeam = (team: string | undefined, exits: OpenExitSlot[]): OpenExitSlot[] => {
      if (drawbridgeLowered || !team) return exits;
      return exits.filter((s) =>
        team === 'crimson' ? s.gridX + s.gridZ <= -1 : s.gridX + s.gridZ >= 1
      );
    };

    if (snapshot.phase === 'opening_draft') {
      const od = snapshot.openingDraft;
      const canAct = !od.awaitingAiFifth && od.currentPickerId === localPlayerId;
      return {
        mode: 'opening_draft',
        canAct,
        awaitingAiFifth: od.awaitingAiFifth,
        options: od.hand,
        selectedIndex: od.selectedHandIndex,
        rotation: od.rotation,
        openExits: filterExitsForTeam(me?.team, snapshot.openExits),
      };
    }

    if (me && me.isPlacingTile && me.pendingDraft) {
      return {
        mode: 'in_game_frozen',
        canAct: true,
        awaitingAiFifth: false,
        options: me.pendingDraft.options,
        selectedIndex: me.pendingDraft.selectedIndex,
        rotation: me.pendingDraft.rotation,
        openExits: filterExitsForTeam(me.team, snapshot.openExits),
      };
    }

    return null;
  }

  /** Supplies the live 3D camera + frontier hover system with the current card, rotation & open slots. */
  public getSceneContext(
    snapshot: WorldSnapshot | null,
    localPlayerId: string | null
  ): PlacementSceneContext | null {
    if (!snapshot) return null;
    const ctx = this.getActiveContext(snapshot, localPlayerId);
    if (!ctx) return null;
    const option = ctx.options[ctx.selectedIndex] || ctx.options[0];
    return {
      option,
      rotation: ctx.rotation,
      openExits: ctx.openExits,
      canAct: ctx.canAct,
      selectedSlotKey: this.selectedSlotKey,
    };
  }

  /** Syncs 3D viewport hover feedback into the floating status bar and Confirm button. */
  public setHoveredSlotFromScene(slot: OpenExitSlot | null): void {
    this.hoveredSlotKey = slot ? `${slot.gridX},${slot.gridZ}` : null;
    if (!this.lastSnapshot) return;
    const ctx = this.getActiveContext(this.lastSnapshot, this.lastLocalPlayerId);
    if (!ctx) return;

    const chosen = ctx.options[ctx.selectedIndex] || ctx.options[0];
    if (slot && chosen && cardCanAttachToSlot(chosen.baseExits, ctx.rotation, slot)) {
      this.selectedSlotKey = this.hoveredSlotKey;
    }
    this.updateSlotStatusUi(ctx, chosen);
  }

  /** Places the chosen tile card directly when the player clicks a valid 3D frontier slot. */
  public placeAtSlotFromScene(slot: OpenExitSlot): void {
    if (!this.lastSnapshot) return;
    const ctx = this.getActiveContext(this.lastSnapshot, this.lastLocalPlayerId);
    if (!ctx || !ctx.canAct) return;
    const chosen = ctx.options[ctx.selectedIndex] || ctx.options[0];
    if (!chosen) return;
    if (!cardCanAttachToSlot(chosen.baseExits, ctx.rotation, slot)) return;
    this.selectedSlotKey = `${slot.gridX},${slot.gridZ}`;
    this.callbacks.onPlaceTile(slot.gridX, slot.gridZ, ctx.rotation);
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
      this.updateSlotStatusUi(ctx, chosen);
    }

    if (nav.confirm) {
      this.confirmSelectedSlot();
    }
  }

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
      // Project grid delta into 45° diamond screen space (+x+z Right, +z-x Down)
      const sdx = (dx + dz) * Math.SQRT1_2;
      const sdy = (dz - dx) * Math.SQRT1_2;
      const dot = sdx * dirX + sdy * dirZ;
      if (dot <= 0) continue;
      const perp = Math.abs(sdx * dirZ - sdy * dirX);
      const dist = Math.hypot(sdx, sdy);
      const score = dist + perp * 1.15 - dot * 0.25;
      if (score < bestScore) {
        bestScore = score;
        best = candidate;
      }
    }

    if (best) {
      this.selectedSlotKey = `${best.gridX},${best.gridZ}`;
    } else {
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
      validSlots.find((s) => `${s.gridX},${s.gridZ}` === (this.hoveredSlotKey ?? this.selectedSlotKey)) ||
      validSlots.find((s) => `${s.gridX},${s.gridZ}` === this.selectedSlotKey) ||
      validSlots[0];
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
      this.lastHandSig = '';
      this.hoveredSlotKey = null;
      return;
    }

    this.inputModeBadgeEl.textContent = inputModeLabel;
    this.deckCounterEl.textContent = `${snapshot.lockedDeckName} • Tiles ${snapshot.tiles.length}/${snapshot.maxMapTiles} • Deck ${snapshot.deckRemainingCount}/${snapshot.deckTotalCount}`;

    const drawbridgeLowered = Boolean(snapshot.matchState?.spineGates?.drawbridgeLowered);
    if (this.ruleBadgeEl) {
      if (drawbridgeLowered) {
        this.ruleBadgeEl.textContent = 'ACT 2+ • CROSS-MAP FLANKS UNLOCKED';
        this.ruleBadgeEl.className = 'lp-rule-badge unlocked';
      } else {
        const myTeam = snapshot.players.find((p) => p.id === localPlayerId)?.team;
        this.ruleBadgeEl.textContent =
          myTeam === 'cobalt'
            ? 'ACT 1 • BLUE HALF LOCKED (DB RAISED)'
            : myTeam === 'crimson'
              ? 'ACT 1 • RED HALF LOCKED (DB RAISED)'
              : 'ACT 1 • SIDE-LOCKED HALVES (DB RAISED)';
        this.ruleBadgeEl.className = 'lp-rule-badge locked';
      }
    }

    const chosen = ctx.options[ctx.selectedIndex] || ctx.options[0];
    const validSlots = this.getValidSlotsForContext(chosen, ctx.rotation, ctx.openExits);

    if (
      validSlots.length > 0 &&
      (!this.selectedSlotKey ||
        !validSlots.some((s) => `${s.gridX},${s.gridZ}` === this.selectedSlotKey))
    ) {
      this.selectedSlotKey = `${validSlots[0].gridX},${validSlots[0].gridZ}`;
    } else if (validSlots.length === 0) {
      this.selectedSlotKey = null;
    }

    if (ctx.mode === 'opening_draft') {
      const od = snapshot.openingDraft;
      const placedCount = snapshot.tiles.length;
      const remainingCount = Math.max(0, snapshot.maxMapTiles - placedCount);
      if (od.awaitingAiFifth) {
        this.modeBadgeEl.textContent = `OPENING DRAFT COMPLETE (${placedCount} / ${snapshot.maxMapTiles} TILES)`;
        this.modeBadgeEl.className = 'lp-mode-badge ai';
        this.titleEl.textContent = `Opening Frontier Locked (${placedCount} / ${snapshot.maxMapTiles}) — Entering Dungeon`;
        this.subtitleEl.textContent = `Launching 5-to-1 countdown in ${od.aiRevealSeconds.toFixed(1)}s. Waystone Chests unlock up to ${remainingCount} more tiles (${snapshot.maxMapTiles}-tile cap).`;
        this.timerBadgeEl.textContent = `${placedCount} / ${snapshot.maxMapTiles} SET`;
      } else {
        const pickNum = Math.min(od.totalPicks, od.completedPicks + 1);
        this.modeBadgeEl.textContent = ctx.canAct
          ? `YOUR DRAFT TURN • PICK ${pickNum} OF ${od.totalPicks}`
          : `WAITING ON ${od.currentPickerName.toUpperCase()} • PICK ${pickNum} OF ${od.totalPicks}`;
        this.modeBadgeEl.className = 'lp-mode-badge draft';
        this.titleEl.textContent = `Shape Your Opening Frontier`;
        this.subtitleEl.textContent = `Hover & click any glowing 3D grid • Drag dark space to pan N/S/E/W • Wheel/RMB rotates.`;
        this.timerBadgeEl.textContent = `${Math.ceil(od.secondsRemaining)}s`;
      }
      this.btnAiAssist.classList.remove('hidden');
      this.btnAiAssist.textContent = od.awaitingAiFifth
        ? 'Start Countdown Now [Enter]'
        : 'AI Auto-Place';
      this.btnAiAssist.disabled = !od.awaitingAiFifth && !ctx.canAct;
    } else {
      this.modeBadgeEl.textContent = 'WAYSTONE DRAFT • HERO INVULNERABLE IN STASIS';
      this.modeBadgeEl.className = 'lp-mode-badge frozen';
      this.titleEl.textContent = `Unveil Frontier Tile (${snapshot.tiles.length + 1} / ${snapshot.maxMapTiles})`;
      this.subtitleEl.textContent = `Hover glowing 3D grid to preview & click to place • Drag dark space to pan N/S/E/W • Wheel/RMB rotates.`;
      this.timerBadgeEl.textContent = `STASIS ON`;
      this.btnAiAssist.classList.add('hidden');
    }

    if (ctx.mode === 'opening_draft' && snapshot.openingDraft.aiDecision) {
      const ai = snapshot.openingDraft.aiDecision;
      const b = ai.breakdown;
      this.aiBreakdownBox.classList.remove('hidden');
      this.aiBreakdownBox.innerHTML = `
        <div class="lp-ai-head">AI Tactical Completion • Score ${ai.totalScore}</div>
        <div class="lp-ai-summary">${this.escapeHtml(ai.summary)}</div>
        <div class="ai-score-pills">
          <span>Loops +${b.loopScore}</span>
          <span>Spacing +${b.spacingScore}</span>
          <span>Biomes +${b.resourceScore}</span>
          <span>Variety +${b.noveltyScore}</span>
        </div>
      `;
    } else {
      this.aiBreakdownBox.classList.add('hidden');
    }

    const handSig = `${ctx.mode}|${ctx.canAct}|${ctx.selectedIndex}|${ctx.rotation}|${ctx.options
      .map((o) => o.id)
      .join(',')}`;
    if (handSig !== this.lastHandSig) {
      this.lastHandSig = handSig;
      this.renderCardHand(ctx.options, ctx.selectedIndex, ctx.rotation, ctx.canAct);
    }

    this.btnRotateCcw.disabled = !ctx.canAct;
    this.btnRotateCw.disabled = !ctx.canAct;
    this.btnConfirmPlace.disabled = !ctx.canAct || validSlots.length === 0;
    this.updateSlotStatusUi(ctx, chosen);
    this.renderSplitCardPreview(chosen, ctx.rotation);
    this.renderInteractiveMap(snapshot, ctx, chosen);
  }

  private renderSplitCardPreview(
    chosen: PendingTileDraftOption | undefined,
    rotation: number
  ): void {
    const deckId = this.lastSnapshot?.lockedDeckId;
    if (this.activePreviewCanvas && chosen) {
      const targetPx = MINI_CARD_CSS_SIZE * MINI_CARD_DPR;
      if (this.activePreviewCanvas.width !== targetPx || this.activePreviewCanvas.height !== targetPx) {
        this.activePreviewCanvas.width = targetPx;
        this.activePreviewCanvas.height = targetPx;
      }
      this.drawMiniCardDiagram(this.activePreviewCanvas, chosen, rotation);
    }
    if (!this.activeMetaEl) return;
    if (!chosen) {
      this.activeMetaEl.innerHTML = '<div style="color:var(--muted);">No tile card selected.</div>';
      return;
    }
    const rotDeg = ((rotation % 4) * 90 + 360) % 360;
    const rotatedExits = rotateExits(chosen.baseExits, rotation).join(' · ');
    const placecraft = resolveDraftCardPlacecraft(chosen, deckId);
    const isLandmark = chosen.tier === 'landmark';
    this.activeMetaEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
        <div style="font-family:var(--font-display);font-size:0.88rem;font-weight:700;color:#fff2d6;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
          #${String(chosen.cardNumber).padStart(2, '0')} ${this.escapeHtml(chosen.name)}
        </div>
        <span class="lp-shape-badge ${isLandmark ? 'ace' : ''}">${isLandmark ? '&#9733; ' : ''}${this.escapeHtml(placecraft.topologyShapeChip)}</span>
      </div>
      <div class="lp-chip-row">
        <span class="lp-chip lp-chip-spot">${placecraft.specialSpotIconSvg}<span>${this.escapeHtml(placecraft.specialSpotBadge)}</span></span>
        <span class="lp-chip lp-chip-specialist">${placecraft.specialistIconSvg}<span>${this.escapeHtml(placecraft.specialistBadge)}</span></span>
      </div>
      <div class="lp-card-lore">${this.escapeHtml(placecraft.loreTag)}</div>
      <div style="font-size:0.68rem;color:#e5d7be;display:flex;justify-content:space-between;gap:6px;">
        <span>Exits: <strong style="color:#fde047;">${rotatedExits}</strong> &bull; <strong style="color:#7dd3fc;">${rotDeg}&deg;</strong></span>
        <span style="color:var(--gold-bright);font-weight:700;">+${chosen.bonusGoldCache}g</span>
      </div>
    `;
  }

  private pickInteractiveSlot(clientX: number, clientY: number): InteractiveSlotHit | null {
    if (!this.interactiveMapCanvas) return null;
    const rect = this.interactiveMapCanvas.getBoundingClientRect();
    const lx = ((clientX - rect.left) / Math.max(1, rect.width)) * this.interactiveMapCanvas.width;
    const ly = ((clientY - rect.top) / Math.max(1, rect.height)) * this.interactiveMapCanvas.height;
    for (const hit of this.mapSlotHits) {
      if (Math.abs(lx - hit.cx) + Math.abs(ly - hit.cy) <= hit.halfDiag) {
        return hit;
      }
    }
    return null;
  }

  private renderInteractiveMap(
    snapshot: WorldSnapshot,
    ctx: ActivePlacementContext,
    chosen: PendingTileDraftOption | undefined
  ): void {
    if (!this.interactiveMapCanvas) return;
    const canvas = this.interactiveMapCanvas;
    const c = canvas.getContext('2d');
    if (!c) return;

    const W = canvas.width;
    const H = canvas.height;
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#09080f';
    c.fillRect(0, 0, W, H);

    // 45° Widescreen Diamond Map: RF (-2,-2) Left, DB (0,0) Center, BF (+2,+2) Right
    const centerX = W * 0.5;
    const centerY = H * 0.5;
    const pad = 10;
    const cell = Math.max(
      14,
      Math.min((W - pad * 2) / (10.2 * Math.SQRT1_2), (H - pad * 2) / (6.4 * Math.SQRT1_2))
    );
    const halfDiag = cell * Math.SQRT1_2;
    const gridToScreen = (gx: number, gz: number): [number, number] => [
      centerX + (gx + gz) * Math.SQRT1_2 * cell,
      centerY + (gz - gx) * Math.SQRT1_2 * cell,
    ];

    const deckId = snapshot.lockedDeckId;
    const deckAccent = deckId ? DECK_THEMES[deckId]?.accentColor : undefined;

    c.save();
    c.translate(centerX, centerY);
    c.rotate(-Math.PI / 4);

    // Subtle 19-socket lattice background
    c.strokeStyle = deckAccent ? `${deckAccent}24` : 'rgba(212, 168, 87, 0.1)';
    c.lineWidth = 1;
    for (let gz = -2; gz <= 2; gz++) {
      for (let gx = -2; gx <= 2; gx++) {
        if (Math.abs(gx - gz) > 2) continue;
        c.strokeRect((gx - 0.5) * cell + 1.5, (gz - 0.5) * cell + 1.5, cell - 3, cell - 3);
      }
    }

    // Placed tiles as 45° diamonds (with compiled 16x16 topology silhouette cutouts)
    for (const t of snapshot.tiles) {
      const px = (t.gridX - 0.5) * cell + 2;
      const py = (t.gridZ - 0.5) * cell + 2;
      const sz = cell - 4;
      const pal = getDeckBiomePalette(deckId, t.biome);
      c.fillStyle = pal.fill;
      c.fillRect(px, py, sz, sz);

      if (!t.spineRole || t.spineRole === 'none' || t.spineRole === 'buffer') {
        const topoId: TopologyTemplateId =
          t.topologyId && t.topologyId in TILE_TOPOLOGY_TEMPLATES
            ? (t.topologyId as TopologyTemplateId)
            : resolveCardTopologyId({
                id: t.cardId,
                archetypeId: t.archetypeId,
                cardArchitecture: t.cardArchitecture,
                cardNumber: t.cardNumber,
                baseExits: t.exits,
                biome:
                  t.biome === 'mossy_cavern' ||
                  t.biome === 'ruined_market' ||
                  t.biome === 'sunken_courtyard' ||
                  t.biome === 'whispering_forest'
                    ? t.biome
                    : 'whispering_forest',
                tier: t.tier,
                lateGameDynamic: t.lateGameDynamic,
              });
        const aceVar =
          topoId === 'ace_sanctum'
            ? resolveCardAceVariant({
                id: t.cardId,
                cardNumber: t.cardNumber,
                baseExits: t.exits,
                biome: 'whispering_forest',
                tier: t.tier,
                lateGameDynamic: t.lateGameDynamic,
              })
            : undefined;
        const compiled = compileTileTopology(topoId, t.rotation ?? 0, t.exits, aceVar);
        const sub = sz / TOPOLOGY_GRID_SIZE;
        for (let gz = 0; gz < TOPOLOGY_GRID_SIZE; gz++) {
          for (let gx = 0; gx < TOPOLOGY_GRID_SIZE; gx++) {
            const bits = compiled.grid[gz * TOPOLOGY_GRID_SIZE + gx];
            if ((bits & TOPOLOGY_MASK.CHASM) !== 0) {
              c.fillStyle = 'rgba(4, 3, 8, 0.92)';
              c.fillRect(px + gx * sub, py + gz * sub, sub + 0.3, sub + 0.3);
            } else if ((bits & TOPOLOGY_MASK.MOVE) !== 0) {
              c.fillStyle = 'rgba(10, 8, 16, 0.72)';
              c.fillRect(px + gx * sub, py + gz * sub, sub + 0.3, sub + 0.3);
            }
          }
        }
      }

      c.strokeStyle =
        t.spineRole === 'red_fountain'
          ? '#D93829'
          : t.spineRole === 'blue_fountain'
            ? '#2B7CE9'
            : pal.stroke;
      c.lineWidth = t.spineRole && t.spineRole !== 'none' ? 2 : 1;
      c.strokeRect(px, py, sz, sz);
    }

    // Selectable open frontier slots as 45° diamonds
    this.mapSlotHits = [];
    const activeKey = this.hoveredSlotKey ?? this.selectedSlotKey;
    for (const slot of ctx.openExits) {
      const px = (slot.gridX - 0.5) * cell + 2;
      const py = (slot.gridZ - 0.5) * cell + 2;
      const sz = cell - 4;
      const key = `${slot.gridX},${slot.gridZ}`;
      const canAttach = chosen ? cardCanAttachToSlot(chosen.baseExits, ctx.rotation, slot) : false;
      const isSelected = key === activeKey;

      const [scx, scy] = gridToScreen(slot.gridX, slot.gridZ);
      this.mapSlotHits.push({ slot, cx: scx, cy: scy, halfDiag: halfDiag * 0.92 });

      c.fillStyle = isSelected
        ? canAttach
          ? 'rgba(74, 222, 128, 0.38)'
          : 'rgba(248, 113, 113, 0.34)'
        : canAttach
          ? 'rgba(56, 189, 248, 0.16)'
          : 'rgba(148, 163, 184, 0.08)';
      c.fillRect(px, py, sz, sz);
      c.strokeStyle = isSelected
        ? canAttach
          ? '#4ade80'
          : '#f87171'
        : canAttach
          ? '#38bdf8'
          : '#475569';
      c.lineWidth = isSelected ? 2.2 : 1.1;
      c.strokeRect(px, py, sz, sz);

      // Ghost rotated exit ticks on the selected/hovered diamond slot!
      if (isSelected && chosen) {
        const rotExits = rotateExits(chosen.baseExits, ctx.rotation);
        const cxLocal = slot.gridX * cell;
        const czLocal = slot.gridZ * cell;
        c.fillStyle = canAttach ? '#fde047' : '#f87171';
        for (const d of rotExits) {
          if (d === 'N') c.fillRect(cxLocal - 3, py - 2, 6, 4);
          else if (d === 'S') c.fillRect(cxLocal - 3, py + sz - 2, 6, 4);
          else if (d === 'W') c.fillRect(px - 2, czLocal - 3, 4, 6);
          else c.fillRect(px + sz - 2, czLocal - 3, 4, 6);
        }
      }
    }

    c.restore();

    // Upright spine labels (RF, DB, BF) and [+] slot indicators
    for (const t of snapshot.tiles) {
      const tag =
        t.spineRole === 'red_fountain'
          ? 'RF'
          : t.spineRole === 'blue_fountain'
            ? 'BF'
            : t.spineRole === 'drawbridge'
              ? 'DB'
              : '';
      if (!tag) continue;
      const [scx, scy] = gridToScreen(t.gridX, t.gridZ);
      c.fillStyle = '#fde68a';
      c.font = `bold ${Math.max(8, Math.floor(cell * 0.3))}px Cinzel, Georgia, serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(tag, scx, scy);
    }

    for (const slot of ctx.openExits) {
      const [scx, scy] = gridToScreen(slot.gridX, slot.gridZ);
      const canAttach = chosen ? cardCanAttachToSlot(chosen.baseExits, ctx.rotation, slot) : false;
      c.fillStyle = canAttach ? '#e0f2fe' : '#64748b';
      c.font = `bold ${Math.max(8, Math.floor(cell * 0.26))}px Inter, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('+', scx, scy);
    }
  }

  private updateSlotStatusUi(
    ctx: ActivePlacementContext,
    chosen: PendingTileDraftOption | undefined
  ): void {
    const validSlots = this.getValidSlotsForContext(chosen, ctx.rotation, ctx.openExits);
    const hoveredSlot = this.hoveredSlotKey
      ? ctx.openExits.find((s) => `${s.gridX},${s.gridZ}` === this.hoveredSlotKey)
      : undefined;

    if (hoveredSlot && chosen && !cardCanAttachToSlot(chosen.baseExits, ctx.rotation, hoveredSlot)) {
      this.slotStatusEl.textContent = `Blocked at ${hoveredSlot.label} — Scroll Wheel / RMB / [Q][T] to rotate exits`;
      this.btnConfirmPlace.textContent = `Rotate to Fit Slot`;
      return;
    }

    const activeSlot =
      (hoveredSlot && chosen && cardCanAttachToSlot(chosen.baseExits, ctx.rotation, hoveredSlot)
        ? hoveredSlot
        : undefined) ||
      validSlots.find((s) => `${s.gridX},${s.gridZ}` === this.selectedSlotKey) ||
      validSlots[0];

    if (activeSlot && chosen) {
      const conns = countSlotConnections(chosen.baseExits, ctx.rotation, activeSlot);
      const loopTag = conns >= 2 ? ` • Loop x${conns}!` : '';
      const isMidline =
        activeSlot.gridX + activeSlot.gridZ === 0 &&
        !(activeSlot.gridX === 0 && activeSlot.gridZ === 0);
      this.btnConfirmPlace.textContent = `Place at ${activeSlot.label}${conns >= 2 ? ` (Loop x${conns})` : ''}`;
      if (isMidline) {
        const placecraft = resolveDraftCardPlacecraft(chosen, this.lastSnapshot?.lockedDeckId);
        this.slotStatusEl.textContent = `MIDLINE SEAM ${activeSlot.label}${loopTag} • Press [T] to redirect rival approach lanes — ${placecraft.adversarialHint}`;
      } else {
        this.slotStatusEl.textContent = `Target: ${activeSlot.label} (${activeSlot.flankTag || 'Open'}${loopTag}) • Click glowing slot on 3D map, [T]/Wheel rotates`;
      }
    } else if (ctx.awaitingAiFifth) {
      const placedCount = this.lastSnapshot?.tiles.length ?? 0;
      const maxTiles = this.lastSnapshot?.maxMapTiles ?? 17;
      this.btnConfirmPlace.textContent = 'Preparing Dungeon...';
      this.slotStatusEl.textContent = `Opening frontier locked (${placedCount} / ${maxTiles} tiles)! Preparing 3D world generation...`;
    } else {
      this.btnConfirmPlace.textContent = 'No Valid Slot — Rotate';
      this.slotStatusEl.textContent = `Rotate card [T / Q / Wheel / RMB] to match an adjacent corridor exit.`;
    }
  }

  private renderCardHand(
    options: PendingTileDraftOption[],
    selectedIndex: number,
    rotation: number,
    canAct: boolean
  ): void {
    this.cardHandEl.innerHTML = '';
    const deckId = this.lastSnapshot?.lockedDeckId;
    options.forEach((opt, idx) => {
      const isSelected = idx === selectedIndex;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `lp-card ${isSelected ? 'selected' : ''}`;
      card.style.setProperty('--card-accent', opt.accentColor);
      card.disabled = !canAct;

      const cardRot = isSelected ? rotation : 0;
      const placecraft = resolveDraftCardPlacecraft(opt, deckId);
      const exitsStr = rotateExits(opt.baseExits, cardRot).join('·');
      const isLandmark = opt.tier === 'landmark';

      // Pareto 80/20 rule (STYLE_AND_FEEL.md): raw numbers & detailed mechanics live in hover tooltip
      const tooltipParts = [
        `${opt.name} (${placecraft.topologyLabel})`,
        `Exits: ${exitsStr} | Mobs: ${opt.mobDensity} | Cache: +${opt.bonusGoldCache}g`,
        opt.resourceSummary ? `Resources: ${opt.resourceSummary}` : '',
        opt.strategicTag ? `Tactic: ${opt.strategicTag}` : '',
        isLandmark && opt.midGameLabel ? `Mid: ${opt.midGameLabel.replace(/^Mid:\s*/i, '')}` : '',
        isLandmark && opt.lateGameLabel ? `Late: ${opt.lateGameLabel.replace(/^Late:\s*/i, '')}` : '',
        `Tip: ${placecraft.adversarialHint}`,
      ].filter(Boolean);
      card.title = tooltipParts.join('\n');

      // 112x112 CSS logical size at 2x DPR (224x224 crisp backing canvas) rotating live on [T]
      const canvas = document.createElement('canvas');
      canvas.width = MINI_CARD_CSS_SIZE * MINI_CARD_DPR;
      canvas.height = MINI_CARD_CSS_SIZE * MINI_CARD_DPR;
      canvas.className = 'lp-card-mini-canvas';
      this.drawMiniCardDiagram(canvas, opt, cardRot);

      const info = document.createElement('div');
      info.className = 'lp-card-info';
      const shapeBadge = isLandmark
        ? `<span class="lp-shape-badge ace">&#9733; ${this.escapeHtml(placecraft.topologyShapeChip)}</span>`
        : `<span class="lp-shape-badge">${this.escapeHtml(placecraft.topologyShapeChip)}</span>`;

      info.innerHTML = `
        <div class="lp-card-top">
          <span class="lp-card-num" style="color:${opt.accentColor}">#${String(opt.cardNumber).padStart(2, '0')} · ${exitsStr}</span>
          <div style="display:flex;align-items:center;gap:4px;">
            ${shapeBadge}
            <span class="key-badge">${idx + 1}</span>
          </div>
        </div>
        <div class="lp-card-name">${this.escapeHtml(opt.name)}</div>
        <div class="lp-chip-row">
          <span class="lp-chip lp-chip-spot">${placecraft.specialSpotIconSvg}<span>${this.escapeHtml(placecraft.specialSpotBadge)}</span></span>
          <span class="lp-chip lp-chip-specialist">${placecraft.specialistIconSvg}<span>${this.escapeHtml(placecraft.specialistBadge)}</span></span>
        </div>
        <div class="lp-card-lore">${this.escapeHtml(placecraft.loreTag)}</div>
      `;

      card.appendChild(canvas);
      card.appendChild(info);
      card.addEventListener('click', () => {
        if (canAct) this.callbacks.onSelectCard(idx);
      });
      this.cardHandEl.appendChild(card);
    });
  }

  private drawMiniCardDiagram(
    canvas: HTMLCanvasElement,
    card: PendingTileDraftOption,
    rotation: number
  ): void {
    const deckId = (card as { deckId?: DeckThemeId }).deckId ?? this.lastSnapshot?.lockedDeckId;
    renderMiniCardTopologyDiagram(canvas, card, rotation, deckId);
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

function drawStarMarker(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number
): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawFlowChevron2D(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angleRad: number,
  len: number,
  color: string
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angleRad);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, len * 0.24);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-len * 0.45, -len * 0.45);
  ctx.lineTo(len * 0.45, 0);
  ctx.lineTo(-len * 0.45, len * 0.45);
  ctx.stroke();
  ctx.restore();
}

/**
 * Pure 2D blueprint renderer for the 112x112 (2x DPR) Draft Card diagram.
 * Renders directly from `compileTileTopology(topologyId, rotation, rotatedExits)`
 * in the exact -45° diamond orientation matching the 3D viewport and minimap.
 */
export function renderMiniCardTopologyDiagram(
  canvas: HTMLCanvasElement,
  card: PendingTileDraftOption,
  rotation: number,
  deckId?: DeckThemeId | null
): CompiledTileTopology | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const W = canvas.width;
  const H = canvas.height;
  const scale = Math.min(W, H) / MINI_CARD_CSS_SIZE;

  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#120E0A';
  ctx.fillRect(0, 0, W, H);

  const pal = getDeckBiomePalette(deckId, card.biome);
  const rotatedExits = rotateExits(card.baseExits, rotation);
  const placecraft = resolveDraftCardPlacecraft(card, deckId);
  const compiled = compileTileTopology(
    placecraft.topologyId,
    rotation,
    rotatedExits,
    placecraft.aceVariant
  );

  // Exact -45° diamond orientation matching the 3D camera & minimap
  const size = Math.min(W, H) * 0.62;
  const half = size * 0.5;
  const pxPerUnit = half / (TILE_WORLD_SIZE / 2);
  const toPx = (lx: number, lz: number): [number, number] => [lx * pxPerUnit, lz * pxPerUnit];

  ctx.translate(W * 0.5, H * 0.5);
  ctx.rotate(-Math.PI / 4);

  // 1. Base tile fill & subtle inner parchment grid
  ctx.fillStyle = pal.fill;
  ctx.fillRect(-half, -half, size, size);

  // Clip interior topology features cleanly inside the tile square
  ctx.save();
  ctx.beginPath();
  ctx.rect(-half, -half, size, size);
  ctx.clip();

  // 2. Shaded mob_pocket regions (warm crimson risk pockets vs safe transit)
  for (const zone of compiled.zones) {
    if (zone.kind === 'mob_pocket' && zone.shape.type === 'circle') {
      const [zx, zy] = toPx(zone.shape.x, zone.shape.z);
      const zr = zone.shape.radius * pxPerUnit;
      ctx.fillStyle = 'rgba(185, 28, 28, 0.34)';
      ctx.beginPath();
      ctx.arc(zx, zy, zr, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.52)';
      ctx.lineWidth = Math.max(1, 0.9 * scale);
      ctx.setLineDash([2.5 * scale, 2 * scale]);
      ctx.stroke();
      ctx.restore();
    } else if (zone.kind === 'slow_mire') {
      ctx.fillStyle = 'rgba(14, 116, 144, 0.36)';
      if (zone.shape.type === 'circle') {
        const [zx, zy] = toPx(zone.shape.x, zone.shape.z);
        ctx.beginPath();
        ctx.arc(zx, zy, zone.shape.radius * pxPerUnit, 0, Math.PI * 2);
        ctx.fill();
      } else if (zone.shape.type === 'capsule') {
        const [ax, ay] = toPx(zone.shape.ax, zone.shape.az);
        const [bx, by] = toPx(zone.shape.bx, zone.shape.bz);
        ctx.strokeStyle = 'rgba(14, 116, 144, 0.42)';
        ctx.lineCap = 'round';
        ctx.lineWidth = zone.shape.radius * 2 * pxPerUnit;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
    }
  }

  // 3. Bright worn-lane ribbons for SAFE_LANE zones + exit port aprons
  const laneOuterColor = 'rgba(243, 224, 181, 0.40)';
  const laneCoreColor = 'rgba(255, 246, 214, 0.28)';
  ctx.lineCap = 'round';
  for (const zone of compiled.zones) {
    if (zone.kind !== 'safe_lane') continue;
    if (zone.shape.type === 'capsule') {
      const [ax, ay] = toPx(zone.shape.ax, zone.shape.az);
      const [bx, by] = toPx(zone.shape.bx, zone.shape.bz);
      ctx.strokeStyle = laneOuterColor;
      ctx.lineWidth = zone.shape.radius * 2 * pxPerUnit;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      ctx.strokeStyle = laneCoreColor;
      ctx.lineWidth = zone.shape.radius * 0.9 * pxPerUnit;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    } else if (zone.shape.type === 'ring') {
      const [cx, cy] = toPx(zone.shape.x, zone.shape.z);
      const midR = ((zone.shape.innerR + zone.shape.outerR) * 0.5) * pxPerUnit;
      const bandW = (zone.shape.outerR - zone.shape.innerR) * pxPerUnit;
      ctx.strokeStyle = laneOuterColor;
      ctx.lineWidth = bandW;
      ctx.beginPath();
      ctx.arc(cx, cy, midR, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Exit port aprons ensure every open doorway visibly connects to the rim
  const apronW = 9.2 * pxPerUnit;
  ctx.fillStyle = 'rgba(243, 224, 181, 0.34)';
  for (const dir of rotatedExits) {
    if (dir === 'N') ctx.fillRect(-apronW * 0.5, -half, apronW, 7.5 * pxPerUnit);
    else if (dir === 'S') ctx.fillRect(-apronW * 0.5, half - 7.5 * pxPerUnit, apronW, 7.5 * pxPerUnit);
    else if (dir === 'W') ctx.fillRect(-half, -apronW * 0.5, 7.5 * pxPerUnit, apronW);
    else ctx.fillRect(half - 7.5 * pxPerUnit, -apronW * 0.5, 7.5 * pxPerUnit, apronW);
  }

  // 4. Slipstream clockwise ring & directional flow arcs (Roundabouts & Express Runways)
  for (const zone of compiled.zones) {
    if (zone.kind === 'slipstream_cw' && zone.shape.type === 'ring') {
      const [cx, cy] = toPx(zone.shape.x, zone.shape.z);
      const midR = ((zone.shape.innerR + zone.shape.outerR) * 0.5) * pxPerUnit;
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.62)';
      ctx.lineWidth = Math.max(1.4, 2.0 * scale);
      ctx.setLineDash([5 * scale, 3 * scale]);
      ctx.beginPath();
      ctx.arc(cx, cy, midR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const phase = ((rotation % 4) + 4) % 4 * (Math.PI / 2) + Math.PI / 4;
      for (let i = 0; i < 4; i++) {
        const theta = phase + (i * Math.PI) / 2;
        const ax = cx + Math.cos(theta) * midR;
        const ay = cy + Math.sin(theta) * midR;
        // Clockwise tangent in 2D canvas (+X right, +Y down) is theta + PI/2
        drawFlowChevron2D(ctx, ax, ay, theta + Math.PI / 2, 4.4 * scale, '#7dd3fc');
      }
    }
  }

  // 5. High-contrast negative-space CHASM cutouts & solid MOVE|PROJ topology walls
  for (const wall of compiled.walls) {
    const [ax, ay] = toPx(wall.ax, wall.az);
    const [bx, by] = toPx(wall.bx, wall.bz);
    const thickness = Math.max(2.6 * scale, wall.halfWidth * 2 * pxPerUnit);
    const isChasm = (wall.mask & TOPOLOGY_MASK.CHASM) !== 0 || wall.materialKind === 'chasm_pit';
    const isSolid = (wall.mask & TOPOLOGY_MASK.PROJ) !== 0;

    if (isChasm) {
      // Sunken dark void pit cutout with glowing ember/amber drop-lip
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.86)';
      ctx.lineWidth = thickness + 2.0 * scale;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      ctx.strokeStyle = '#05040a';
      ctx.lineWidth = Math.max(1.6 * scale, thickness - 0.5 * scale);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    } else if (wall.defaultOpen) {
      // Interactive dynamic gate (Toll-Boom / Vault Grate)
      ctx.save();
      ctx.lineCap = 'butt';
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = Math.max(2.0 * scale, thickness * 0.62);
      ctx.setLineDash([2.8 * scale, 1.8 * scale]);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.restore();
    } else if (isSolid) {
      // Solid MOVE|PROJ|LOS interior wall cutout with crisp parchment/brass outer rim
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(230, 212, 174, 0.62)';
      ctx.lineWidth = thickness + 1.6 * scale;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      ctx.strokeStyle = '#0d0b12';
      ctx.lineWidth = thickness;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    } else {
      // Half-cover low parapet / stanchion (blocks MOVE, allows projectiles)
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = Math.max(1.8 * scale, thickness * 0.72);
      ctx.setLineDash([3.5 * scale, 2.0 * scale]);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 6. Directional Choke / Vault funnel chevrons (rotating live with `T`)
  if (compiled.templateId === 'hourglass_choke') {
    const [nx, ny] = toPx(...rotateLocalPoint(0, -10.5, rotation));
    const [sx, sy] = toPx(...rotateLocalPoint(0, 10.5, rotation));
    drawFlowChevron2D(ctx, nx, ny, Math.atan2(-ny, -nx), 5.0 * scale, '#fde047');
    drawFlowChevron2D(ctx, sx, sy, Math.atan2(-sy, -sx), 5.0 * scale, '#fde047');
  } else if (compiled.templateId === 'horseshoe_vault') {
    const [tx, ty] = toPx(...rotateLocalPoint(0, 18.5, rotation));
    const [ix, iy] = toPx(...rotateLocalPoint(0, 6.0, rotation));
    drawFlowChevron2D(ctx, tx, ty, Math.atan2(iy - ty, ix - tx), 5.2 * scale, '#fde047');
  }

  // 7. Crimson Specialist Pip (prominent ringed diamond on primary pocket/spawner) + secondary spawner pips
  let specialistPlaced = false;
  for (let i = 0; i < card.spawnerSlots.length; i++) {
    const [sx, sz] = card.spawnerSlots[i];
    const [rx, rz] = rotateLocalPoint(sx, sz, rotation);
    const [px, py] = toPx(rx, rz);
    if (!specialistPlaced) {
      specialistPlaced = true;
      const r = 3.8 * scale;
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = Math.max(1.1, 1.1 * scale);
      ctx.beginPath();
      ctx.moveTo(px, py - r);
      ctx.lineTo(px + r, py);
      ctx.lineTo(px, py + r);
      ctx.lineTo(px - r, py);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.82)';
      ctx.beginPath();
      ctx.arc(px, py, 2.2 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (!specialistPlaced) {
    const pocket = compiled.zones.find((z) => z.kind === 'mob_pocket' && z.shape.type === 'circle');
    if (pocket && pocket.shape.type === 'circle') {
      const [px, py] = toPx(pocket.shape.x, pocket.shape.z);
      const r = 3.8 * scale;
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = Math.max(1.1, 1.1 * scale);
      ctx.beginPath();
      ctx.moveTo(px, py - r);
      ctx.lineTo(px + r, py);
      ctx.lineTo(px, py + r);
      ctx.lineTo(px - r, py);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // 8. Distinct Gold Special Spot Star Marker (shrine/chest/centerpiece landmark anchor)
  const [spotLocalX, spotLocalZ] = card.shrineHazard
    ? rotateLocalPoint(card.shrineHazard.x, card.shrineHazard.z, rotation)
    : card.chestOffset
      ? rotateLocalPoint(card.chestOffset[0], card.chestOffset[1], rotation)
      : compiled.safeAnchor;
  const [spx, spy] = toPx(spotLocalX, spotLocalZ);
  ctx.fillStyle = '#fde047';
  ctx.strokeStyle = '#120E0A';
  ctx.lineWidth = Math.max(1.2, 1.1 * scale);
  drawStarMarker(ctx, spx, spy, 4.6 * scale, 2.1 * scale);

  ctx.restore(); // End tile interior clip

  // 9. Crisp antique-brass diamond border frame
  ctx.strokeStyle = pal.stroke;
  ctx.lineWidth = Math.max(1.6, 1.5 * scale);
  ctx.strokeRect(-half, -half, size, size);

  // 10. Clear Gold Exit Chevrons on each open diamond edge
  ctx.fillStyle = '#fde047';
  ctx.strokeStyle = '#120E0A';
  ctx.lineWidth = Math.max(1.1, 1.0 * scale);
  const arrow = Math.max(5.2 * scale, size * 0.135);
  const drawExitChevron = (dir: CardinalDir) => {
    ctx.beginPath();
    if (dir === 'N') {
      ctx.moveTo(0, -half - arrow * 0.78);
      ctx.lineTo(arrow * 0.68, -half + 1.5 * scale);
      ctx.lineTo(-arrow * 0.68, -half + 1.5 * scale);
    } else if (dir === 'S') {
      ctx.moveTo(0, half + arrow * 0.78);
      ctx.lineTo(arrow * 0.68, half - 1.5 * scale);
      ctx.lineTo(-arrow * 0.68, half - 1.5 * scale);
    } else if (dir === 'W') {
      ctx.moveTo(-half - arrow * 0.78, 0);
      ctx.lineTo(-half + 1.5 * scale, arrow * 0.68);
      ctx.lineTo(-half + 1.5 * scale, -arrow * 0.68);
    } else {
      ctx.moveTo(half + arrow * 0.78, 0);
      ctx.lineTo(half - 1.5 * scale, arrow * 0.68);
      ctx.lineTo(half - 1.5 * scale, -arrow * 0.68);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };
  for (const d of rotatedExits) drawExitChevron(d);

  ctx.restore();
  return compiled;
}
