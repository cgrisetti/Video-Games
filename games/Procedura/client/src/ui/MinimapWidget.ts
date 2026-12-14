import {
  FOW_GRID_SIZE,
  FOW_TOTAL_CELLS,
  FOW_WORLD_HALF,
  FOW_WORLD_SPAN,
  decodeFowMask,
  getFowStateAtWorld,
} from '../../../shared/fow';
import {
  BiomeType,
  PlayableBiome,
  TILE_WORLD_SIZE,
  TileData,
  WorldSnapshot,
} from '../../../shared/protocol';
import {
  type CompiledTileTopology,
  TILE_TOPOLOGY_TEMPLATES,
  TOPOLOGY_GRID_SIZE,
  TOPOLOGY_MASK,
  type TopologyCardLike,
  type TopologyTemplateId,
  compileTileTopology,
  resolveCardAceVariant,
  resolveCardTopologyId,
} from '../../../shared/tileTopology';

const PLAYABLE_BIOMES: ReadonlySet<string> = new Set<PlayableBiome>([
  'whispering_forest',
  'mossy_cavern',
  'ruined_market',
  'sunken_courtyard',
]);

/**
 * Resolves and compiles a placed tile's rotated 16x16 topology silhouette for the 45° minimap.
 * Returns null for spine landmarks (fountains, drawbridge, boss transition, zeppelin zone).
 */
export function resolveMinimapTileTopology(tile: TileData): CompiledTileTopology | null {
  if (tile.spineRole && tile.spineRole !== 'none' && tile.spineRole !== 'buffer') {
    return null;
  }
  if (
    tile.biome === 'fountain' ||
    tile.biome === 'drawbridge' ||
    tile.biome === 'boss_transition' ||
    tile.biome === 'zeppelin_zone'
  ) {
    return null;
  }

  const playableBiome: PlayableBiome = PLAYABLE_BIOMES.has(tile.biome)
    ? (tile.biome as PlayableBiome)
    : 'whispering_forest';

  const cardLike: TopologyCardLike = {
    id: tile.cardId || tile.id,
    archetypeId: tile.archetypeId,
    cardArchitecture: tile.cardArchitecture,
    cardNumber: tile.cardNumber || 1,
    baseExits: tile.exits,
    biome: playableBiome,
    tier: tile.tier,
    lateGameDynamic: tile.lateGameDynamic ?? 'none',
  };

  const topologyId: TopologyTemplateId =
    tile.topologyId && tile.topologyId in TILE_TOPOLOGY_TEMPLATES
      ? (tile.topologyId as TopologyTemplateId)
      : resolveCardTopologyId(cardLike);

  const aceVariant =
    topologyId === 'ace_sanctum' ? resolveCardAceVariant(cardLike) : undefined;

  return compileTileTopology(topologyId, tile.rotation ?? 0, tile.exits, aceVariant);
}

const MINIMAP_BIOME_PALETTE: Record<BiomeType, { fill: string; border: string; path: string }> = {
  fountain: { fill: '#3f3428', border: '#e5b869', path: '#705d44' },
  whispering_forest: { fill: '#1c3320', border: '#3f8a4c', path: '#2e5734' },
  mossy_cavern: { fill: '#1e283b', border: '#4b74b8', path: '#2e4163' },
  ruined_market: { fill: '#3c2c1d', border: '#b87a2d', path: '#614830' },
  sunken_courtyard: { fill: '#1b3332', border: '#2aa198', path: '#2b5553' },
  waterfall: { fill: '#162c3d', border: '#38bdf8', path: '#1e425c' },
  drawbridge: { fill: '#453421', border: '#f59e0b', path: '#7c5d37' },
  boss_transition: { fill: '#311a28', border: '#ef4444', path: '#5c263d' },
  zeppelin_zone: { fill: '#1e323c', border: '#38bdf8', path: '#2f5463' },
};

const VALID_DIAGONAL_SOCKETS: ReadonlyArray<[number, number]> = (() => {
  const out: Array<[number, number]> = [];
  for (let gz = -2; gz <= 2; gz++) {
    for (let gx = -2; gx <= 2; gx++) {
      if (Math.abs(gx - gz) <= 2) out.push([gx, gz]);
    }
  }
  return out;
})();

const FOW_HALF_TILES = FOW_WORLD_HALF / TILE_WORLD_SIZE; // 3.5 tiles
const FOW_SPAN_TILES = FOW_WORLD_SPAN / TILE_WORLD_SIZE; // 7.0 tiles

export class MinimapWidget {
  private readonly cardEl: HTMLElement | null;
  private readonly canvas: HTMLCanvasElement | null;
  private readonly expandBtn: HTMLButtonElement | null;
  private readonly legendEl: HTMLElement | null;
  private expanded = false;

  // Reusable 112x112 offscreen FoW mask canvas (zero per-frame allocations)
  private fowCanvas: HTMLCanvasElement | null = null;
  private fowCtx: CanvasRenderingContext2D | null = null;
  private fowImageData: ImageData | null = null;
  private readonly fowDecodedBuf: Uint8Array = new Uint8Array(FOW_TOTAL_CELLS);
  private lastFowRevision = -1;
  private lastFowMask = '';
  private hasValidFowMask = false;

  constructor() {
    this.cardEl = document.getElementById('minimap-card');
    this.canvas = document.getElementById('minimap-canvas') as HTMLCanvasElement | null;
    this.expandBtn = document.getElementById('minimap-expand-btn') as HTMLButtonElement | null;
    this.legendEl = document.getElementById('minimap-legend');

    if (this.expandBtn) {
      this.expandBtn.addEventListener('click', () => this.toggleExpanded());
    }
  }

  public isExpanded(): boolean {
    return this.expanded;
  }

  public toggleExpanded(): void {
    this.expanded = !this.expanded;
    if (this.cardEl) {
      this.cardEl.classList.toggle('expanded', this.expanded);
    }
    if (this.legendEl) {
      this.legendEl.classList.toggle('hidden', !this.expanded);
    }
    if (this.expandBtn) {
      const labelEl =
        typeof this.expandBtn.querySelector === 'function'
          ? this.expandBtn.querySelector<HTMLElement>('.tcb-btn-label')
          : null;
      if (labelEl) {
        labelEl.textContent = this.expanded ? 'Compact' : 'Map';
      } else {
        this.expandBtn.textContent = this.expanded ? 'Compact [M]' : 'Map [M]';
      }
      if (typeof this.expandBtn.setAttribute === 'function') {
        this.expandBtn.setAttribute('aria-pressed', String(this.expanded));
      }
    }
  }

  private ensureFowCanvas(): boolean {
    if (this.fowCanvas && this.fowCtx && this.fowImageData) return true;
    if (typeof document === 'undefined') return false;
    const offscreen = document.createElement('canvas');
    offscreen.width = FOW_GRID_SIZE;
    offscreen.height = FOW_GRID_SIZE;
    const ctx = offscreen.getContext('2d');
    if (!ctx || typeof ctx.createImageData !== 'function') return false;
    this.fowCanvas = offscreen;
    this.fowCtx = ctx;
    this.fowImageData = ctx.createImageData(FOW_GRID_SIZE, FOW_GRID_SIZE);
    return true;
  }

  private updateFowMaskCanvas(fowMask?: string, fowRevision?: number): boolean {
    if (!fowMask) {
      this.hasValidFowMask = false;
      this.lastFowRevision = -1;
      this.lastFowMask = '';
      return false;
    }

    if (
      this.hasValidFowMask &&
      ((fowRevision !== undefined && fowRevision === this.lastFowRevision) ||
        (fowRevision === undefined && fowMask === this.lastFowMask))
    ) {
      return this.ensureFowCanvas();
    }

    if (!this.ensureFowCanvas() || !this.fowCtx || !this.fowImageData) {
      return false;
    }

    try {
      decodeFowMask(fowMask, this.fowDecodedBuf);
    } catch {
      this.hasValidFowMask = false;
      return false;
    }

    const data = this.fowImageData.data;
    for (let i = 0; i < FOW_TOTAL_CELLS; i++) {
      const state = this.fowDecodedBuf[i];
      const off = i * 4;
      if (state === 0) {
        // Unexplored: opaque #08070d
        data[off] = 8;
        data[off + 1] = 7;
        data[off + 2] = 13;
        data[off + 3] = 255;
      } else if (state === 1) {
        // Explored Shroud: ~45% brightness veil over static terrain/ownership/spawners
        data[off] = 8;
        data[off + 1] = 7;
        data[off + 2] = 13;
        data[off + 3] = 140;
      } else {
        // Active Vision: crystal clear
        data[off] = 0;
        data[off + 1] = 0;
        data[off + 2] = 0;
        data[off + 3] = 0;
      }
    }

    this.fowCtx.putImageData(this.fowImageData, 0, 0);
    this.hasValidFowMask = true;
    this.lastFowRevision = fowRevision ?? -1;
    this.lastFowMask = fowRevision !== undefined ? '' : fowMask;
    return true;
  }

  public render(
    snapshot: WorldSnapshot | null,
    localPlayerId: string | null,
    elapsedSec: number
  ): void {
    if (!this.canvas || !snapshot) return;

    const cssSize = this.expanded ? 340 : 168;
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const pxSize = Math.round(cssSize * dpr);

    if (this.canvas.width !== pxSize || this.canvas.height !== pxSize) {
      this.canvas.width = pxSize;
      this.canvas.height = pxSize;
    }

    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Dark obsidian radial backdrop
    const centerPx = cssSize * 0.5;
    const bgGrad = ctx.createRadialGradient(
      centerPx,
      centerPx,
      cssSize * 0.1,
      centerPx,
      centerPx,
      cssSize * 0.72
    );
    bgGrad.addColorStop(0, '#14111d');
    bgGrad.addColorStop(1, '#08070d');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cssSize, cssSize);

    // 2. 45° Isometric Diamond Projection:
    //    (+x + z) -> Screen-Right: RF (-2,-2) dead Left, DB (0,0) dead Center, BF (+2,+2) dead Right
    //    (x - z)  -> Screen-Up:    NW (+1,-1) Top Wing, SW (-1,+1) Bottom Wing
    const pad = 10;
    let maxDiagExtent = 5.15; // spans [-2.5..-2.5] to [+2.5..+2.5] -> 10 * SQRT1_2 ≈ 7.07 total width
    for (const t of snapshot.tiles) {
      maxDiagExtent = Math.max(
        maxDiagExtent,
        Math.abs(t.gridX + t.gridZ) + 1.15,
        Math.abs(t.gridZ - t.gridX) + 1.15
      );
    }
    const cellPx = (cssSize - pad * 2) / (maxDiagExtent * 2 * Math.SQRT1_2);

    const worldToPx = (wx: number, wz: number): [number, number] => {
      const gx = wx / TILE_WORLD_SIZE;
      const gz = wz / TILE_WORLD_SIZE;
      return [
        centerPx + (gx + gz) * Math.SQRT1_2 * cellPx,
        centerPx + (gz - gx) * Math.SQRT1_2 * cellPx,
      ];
    };
    const gridCenterToPx = (gx: number, gz: number): [number, number] => [
      centerPx + (gx + gz) * Math.SQRT1_2 * cellPx,
      centerPx + (gz - gx) * Math.SQRT1_2 * cellPx,
    ];

    const placedKeys = new Set(snapshot.tiles.map((t) => `${t.gridX},${t.gridZ}`));

    // 3. Rotated -45° layer: 19-socket lattice outlines, open frontier diamonds, and placed tiles
    ctx.save();
    ctx.translate(centerPx, centerPx);
    ctx.rotate(-Math.PI / 4);

    // 3A. Subtle 19-socket lattice & permanent void chasm silhouettes
    ctx.strokeStyle = 'rgba(212, 168, 87, 0.08)';
    ctx.lineWidth = 0.9;
    for (const [gx, gz] of VALID_DIAGONAL_SOCKETS) {
      const rx = (gx - 0.5) * cellPx + 1.5;
      const ry = (gz - 0.5) * cellPx + 1.5;
      const rw = cellPx - 3;
      if (!placedKeys.has(`${gx},${gz}`) && snapshot.tiles.length >= snapshot.maxMapTiles) {
        // Permanent unbuilt chasm void (2 per match at 17/19 cap)
        ctx.fillStyle = 'rgba(5, 6, 12, 0.85)';
        ctx.fillRect(rx, ry, rw, rw);
      }
      ctx.strokeRect(rx, ry, rw, rw);
    }

    // 3B. Open frontier slots (dashed emerald diamonds)
    ctx.save();
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.52)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    for (const slot of snapshot.openExits || []) {
      const rx = (slot.gridX - 0.5) * cellPx + 2;
      const ry = (slot.gridZ - 0.5) * cellPx + 2;
      ctx.strokeRect(rx, ry, cellPx - 4, cellPx - 4);
    }
    ctx.restore();

    // 3C. Placed dungeon tiles (each rendered as a 45° diamond)
    const inset = Math.max(1.1, cellPx * 0.04);
    const corridorW = Math.max(3.6, cellPx * 0.28);
    const spineGates = snapshot.matchState?.spineGates;

    for (const tile of snapshot.tiles) {
      const x = (tile.gridX - 0.5) * cellPx;
      const y = (tile.gridZ - 0.5) * cellPx;
      const pal = MINIMAP_BIOME_PALETTE[tile.biome] || MINIMAP_BIOME_PALETTE.whispering_forest;
      const w = cellPx - inset * 2;
      const tx = x + inset;
      const ty = y + inset;
      const tcx = x + cellPx * 0.5;
      const tcy = y + cellPx * 0.5;

      ctx.fillStyle = pal.fill;
      ctx.fillRect(tx, ty, w, w);
      if (tile.owner === 'crimson' && tile.collapseState !== 'collapsed') {
        ctx.fillStyle = 'rgba(217, 56, 41, 0.26)';
        ctx.fillRect(tx, ty, w, w);
      } else if (tile.owner === 'cobalt' && tile.collapseState !== 'collapsed') {
        ctx.fillStyle = 'rgba(43, 124, 233, 0.26)';
        ctx.fillRect(tx, ty, w, w);
      }

      // Corridors along tile.exits
      ctx.fillStyle = pal.path;
      ctx.fillRect(tcx - corridorW * 0.45, tcy - corridorW * 0.45, corridorW * 0.9, corridorW * 0.9);
      for (const dir of tile.exits) {
        if (dir === 'N') ctx.fillRect(tcx - corridorW * 0.5, y, corridorW, cellPx * 0.5);
        else if (dir === 'S') ctx.fillRect(tcx - corridorW * 0.5, tcy, corridorW, cellPx * 0.5);
        else if (dir === 'W') ctx.fillRect(x, tcy - corridorW * 0.5, cellPx * 0.5, corridorW);
        else if (dir === 'E') ctx.fillRect(tcx, tcy - corridorW * 0.5, cellPx * 0.5, corridorW);
      }

      // 3C-ii. Compiled 16x16 Micro-Topology Silhouette Cutouts (rotated by tile.rotation, aligned 1:1 with -45° diamond)
      const compiledTopo = resolveMinimapTileTopology(tile);
      if (compiledTopo) {
        const subCell = w / TOPOLOGY_GRID_SIZE;
        const padCell = subCell + 0.28;
        const grid = compiledTopo.grid;
        for (let gz = 0; gz < TOPOLOGY_GRID_SIZE; gz++) {
          const rowOff = gz * TOPOLOGY_GRID_SIZE;
          const cyCell = ty + gz * subCell;
          for (let gx = 0; gx < TOPOLOGY_GRID_SIZE; gx++) {
            const bits = grid[rowOff + gx];
            if (bits === 0) continue;
            const cxCell = tx + gx * subCell;
            if ((bits & TOPOLOGY_MASK.CHASM) !== 0) {
              // Deep negative-space pit cutout (high-contrast obsidian void)
              ctx.fillStyle = 'rgba(4, 3, 9, 0.94)';
              ctx.fillRect(cxCell, cyCell, padCell, padCell);
            } else if ((bits & TOPOLOGY_MASK.MOVE) !== 0) {
              // Standing interior wall / parapet silhouette cutout
              ctx.fillStyle = 'rgba(11, 9, 18, 0.80)';
              ctx.fillRect(cxCell, cyCell, padCell, padCell);
            } else if ((bits & TOPOLOGY_MASK.SAFE_LANE) !== 0) {
              // Subtle bright transit ribbon contrast
              ctx.fillStyle = 'rgba(243, 224, 181, 0.14)';
              ctx.fillRect(cxCell, cyCell, padCell, padCell);
            }
          }
        }
      }

      ctx.strokeStyle =
        tile.collapseState === 'warning'
          ? '#f97316'
          : tile.owner === 'crimson'
            ? '#D93829'
            : tile.owner === 'cobalt'
              ? '#2B7CE9'
              : pal.border;
      ctx.lineWidth =
        (tile.gridX === 0 && tile.gridZ === 0) || tile.owner !== 'neutral' || tile.collapseState === 'warning'
          ? 1.8
          : 1;
      ctx.strokeRect(tx, ty, w, w);

      // Raised Mist/Drawbridge seal bar during Act 1
      if (tile.spineRole === 'drawbridge' && !spineGates?.drawbridgeLowered) {
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(tx + 2, ty + 2);
        ctx.lineTo(tx + w - 2, ty + w - 2);
        ctx.stroke();
      }

      // Abyssal Fog / Act 3 Collapse overlay
      const isCollapse =
        tile.fogState === 'extraction_collapse' || tile.collapseState === 'collapsed';
      const isFogged = Boolean(tile.corrupted || tile.fogState === 'corrupted' || isCollapse);
      if (isFogged) {
        const pulse = 0.28 + Math.sin(elapsedSec * 3.5) * 0.1;
        ctx.fillStyle = isCollapse
          ? `rgba(220, 38, 38, ${pulse + 0.12})`
          : `rgba(168, 85, 247, ${pulse})`;
        ctx.fillRect(tx, ty, w, w);
        ctx.strokeStyle = isCollapse ? '#f87171' : '#d946ef';
        ctx.lineWidth = 1.4;
        ctx.strokeRect(tx + 0.5, ty + 0.5, w - 1, w - 1);
      }
    }

    ctx.restore(); // Back to upright screen space for crisp labels & static terrain landmarks

    // 4. Upright Tile Badges (RF, DB, BF, Ace Stars & Tier Numerals)
    for (const tile of snapshot.tiles) {
      const [cx, cy] = gridCenterToPx(tile.gridX, tile.gridZ);
      if (tile.spineRole && tile.spineRole !== 'none' && tile.spineRole !== 'buffer') {
        const badgeText =
          tile.spineRole === 'red_fountain'
            ? 'RF'
            : tile.spineRole === 'blue_fountain'
              ? 'BF'
              : tile.spineRole === 'drawbridge'
                ? 'DB'
                : '';
        if (badgeText) {
          ctx.fillStyle =
            tile.spineRole === 'red_fountain'
              ? '#f87171'
              : tile.spineRole === 'blue_fountain'
                ? '#60a5fa'
                : spineGates?.drawbridgeLowered
                  ? '#4ade80'
                  : '#f59e0b';
          ctx.font = `bold ${Math.max(8, Math.floor(cellPx * 0.3))}px Cinzel, Georgia, serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badgeText, cx, cy);
        }
      } else if (tile.tier === 'landmark') {
        const lr = Math.max(3.2, cellPx * 0.13);
        ctx.fillStyle = tile.lateGameAwakened
          ? '#fde047'
          : tile.owner === 'crimson'
            ? '#fca5a5'
            : tile.owner === 'cobalt'
              ? '#93c5fd'
              : '#fbbf24';
        ctx.beginPath();
        ctx.moveTo(cx, cy - lr - 4);
        ctx.lineTo(cx + lr, cy - 4);
        ctx.lineTo(cx, cy + lr - 4);
        ctx.lineTo(cx - lr, cy - 4);
        ctx.closePath();
        ctx.fill();
      }

      if (tile.dangerTier) {
        const tierLabel = tile.dangerTier === 3 ? 'III' : tile.dangerTier === 2 ? 'II' : 'I';
        const tierColor =
          tile.dangerTier === 3 ? '#e05a3a' : tile.dangerTier === 2 ? '#9fb4c8' : '#c8a165';
        ctx.font = `800 ${Math.max(6.5, Math.floor(cellPx * 0.22))}px Cinzel, Georgia, serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = 'rgba(10, 6, 4, 0.9)';
        ctx.strokeText(tierLabel, cx, cy + cellPx * 0.26);
        ctx.fillStyle = tierColor;
        ctx.fillText(tierLabel, cx, cy + cellPx * 0.26);
      }

      if (tile.chestActive && !tile.chestOpened) {
        const [chx, chy] = worldToPx(
          tile.gridX * TILE_WORLD_SIZE + tile.chestX,
          tile.gridZ * TILE_WORLD_SIZE + tile.chestZ
        );
        if (tile.chestLocked) {
          ctx.strokeStyle = '#c084fc';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(chx, chy, Math.max(3.8, cellPx * 0.14), 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#a855f7';
          ctx.fillRect(chx - 2.2, chy - 2.2, 4.4, 4.4);
        } else {
          const beaconR = Math.max(4.6, cellPx * 0.18) + Math.sin(elapsedSec * 5) * 1.6;
          ctx.strokeStyle = 'rgba(253, 224, 71, 0.85)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(chx, chy, beaconR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#fde047';
          ctx.fillRect(chx - 2.8, chy - 2.8, 5.6, 5.6);
        }
      }
    }

    // 5. Shrines & Hazards (static memory visible dimmed under explored shroud)
    for (const sh of snapshot.shrines || []) {
      const [sx, sy] = worldToPx(sh.x, sh.z);
      if (sh.isHazard) {
        ctx.fillStyle = '#fb923c';
        ctx.beginPath();
        ctx.moveTo(sx, sy - 2.8);
        ctx.lineTo(sx + 2.6, sy + 2.0);
        ctx.lineTo(sx - 2.6, sy + 2.0);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 6. Spawners & Fog Anchors (dimmed under explored shroud, hidden in unexplored)
    for (const sp of snapshot.spawners || []) {
      const [sx, sy] = worldToPx(sp.x, sp.z);
      if (sp.isFogAnchor) {
        const pulse = Math.max(4.2, cellPx * 0.14) + Math.sin(elapsedSec * 6) * 1.4;
        ctx.strokeStyle = '#f0abfc';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sx, sy - pulse);
        ctx.lineTo(sx + pulse, sy);
        ctx.lineTo(sx, sy + pulse);
        ctx.lineTo(sx - pulse, sy);
        ctx.closePath();
        ctx.stroke();
      } else {
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(sx - 2.0, sy - 2.0, 4.0, 4.0);
      }
    }

    // 6B. 3-State FoW Shroud Layer (rotated -45° onto the diamond minimap)
    //     Unexplored = #08070d, Explored Shroud = ~45% dimmed memory, Active Vision = full brightness
    if (this.updateFowMaskCanvas(snapshot.fowMask, snapshot.fowRevision) && this.fowCanvas) {
      ctx.save();
      ctx.translate(centerPx, centerPx);
      ctx.rotate(-Math.PI / 4);
      ctx.drawImage(
        this.fowCanvas,
        -FOW_HALF_TILES * cellPx,
        -FOW_HALF_TILES * cellPx,
        FOW_SPAN_TILES * cellPx,
        FOW_SPAN_TILES * cellPx
      );
      ctx.restore();
    }

    // 7. Global MOBA Callouts & Live Entities ABOVE the FoW Shroud Layer
    const localPlayer = localPlayerId
      ? snapshot.players.find((p) => p.id === localPlayerId)
      : undefined;

    // 7A. Ace Fog-Edge "Rumors" (Poker Tells when an Ace Landmark is placed)
    for (const rumor of snapshot.matchState?.aceRumors || []) {
      const [rx, ry] = gridCenterToPx(rumor.gridX, rumor.gridZ);
      const pulse = Math.max(6.5, cellPx * 0.34) + Math.sin(elapsedSec * 5.5) * 2.2;
      ctx.save();
      ctx.strokeStyle = rumor.accentColor || '#fde047';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.arc(rx, ry, pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 7B. Enemies & World Boss (visible units)
    for (const en of snapshot.enemies || []) {
      const [ex, ey] = worldToPx(en.x, en.z);
      if (en.isBoss) {
        const r = 4.8 + Math.sin(elapsedSec * 5) * 0.9;
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(ex, ey, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fef3c7';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        ctx.fillStyle = en.role === 'ranged' ? '#fb923c' : '#ef4444';
        ctx.beginPath();
        ctx.arc(ex, ey, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 8. Zeppelin Extraction return path & beacon at Central Crucible (0,0)
    if (snapshot.zeppelin && snapshot.zeppelin.arrived) {
      const zxWorld = snapshot.zeppelin.worldX ?? 0;
      const zzWorld = snapshot.zeppelin.worldZ ?? 0;
      const [zx, zy] = worldToPx(zxWorld, zzWorld);
      if (localPlayer && !localPlayer.extracted) {
        const [lx, ly] = worldToPx(localPlayer.x, localPlayer.z);
        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([4, 4]);
        ctx.lineDashOffset = -elapsedSec * 18;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(zx, zy);
        ctx.stroke();
        ctx.restore();
      }

      const zPulse = 6 + Math.sin(elapsedSec * 5) * 2.5;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(zx, zy, zPulse, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 8A. Act 2+ "Tile Envy" Intel (above shroud)
    if (snapshot.matchState?.spineGates?.drawbridgeLowered) {
      for (const intel of snapshot.tileEnvyIntel || []) {
        if (localPlayer && intel.team === localPlayer.team) continue;
        const [ix, iy] = gridCenterToPx(intel.gridX, intel.gridZ);
        const pulseR = 5.8 + Math.sin(elapsedSec * 4.5) * 1.6;
        ctx.save();
        ctx.strokeStyle =
          intel.kind === 'miniboss'
            ? '#f87171'
            : intel.kind === 'high_tier_chest'
              ? '#fde047'
              : '#c084fc';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(ix, iy, pulseR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 8B. Global Contested Objective & Captain's Boarding Pass Beacon (above shroud)
    const activeObj = snapshot.matchState?.activeObjective;
    if (activeObj) {
      const [ox, oy] = worldToPx(activeObj.x, activeObj.z);
      const pulse = 5.5 + Math.sin(elapsedSec * 5.2) * 2.0;
      ctx.strokeStyle = activeObj.status === 'active' ? '#facc15' : '#fb923c';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(ox, oy, pulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = activeObj.status === 'active' ? '#fde047' : '#f97316';
      ctx.beginPath();
      ctx.moveTo(ox, oy - 4.2);
      ctx.lineTo(ox + 4.2, oy);
      ctx.lineTo(ox, oy + 4.2);
      ctx.lineTo(ox - 4.2, oy);
      ctx.closePath();
      ctx.fill();
    }

    const passPos = snapshot.matchState?.boardingPass?.pos;
    if (passPos) {
      const [bx, by] = worldToPx(passPos.x, passPos.z);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx, by, 5.2 + Math.sin(elapsedSec * 6) * 1.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.fillRect(bx - 2.5, by - 2.5, 5, 5);
    }

    // 9. Allied & FoW-Visible Rival Heroes
    for (const p of snapshot.players) {
      if (p.extracted || p.respawnTimer > 0) continue;
      if (p.id === localPlayerId) continue;
      const isRival = Boolean(localPlayer && p.team !== localPlayer.team);
      const carryingPass =
        Boolean(p.hasBoardingPass) ||
        snapshot.matchState?.boardingPass?.carrierId === p.id;
      if (isRival) {
        const inActiveVision =
          !this.hasValidFowMask ||
          getFowStateAtWorld(this.fowDecodedBuf, p.x, p.z) === 2;
        if (!inActiveVision && !carryingPass) continue;
      }
      const [px, py] = worldToPx(p.x, p.z);
      const teamColor = p.team === 'cobalt' ? '#2B7CE9' : '#D93829';

      if (carryingPass) {
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(px, py, 6.2 + Math.sin(elapsedSec * 5) * 1.1, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (p.hasBounty) {
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(px, py, 4.8, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.fillStyle = teamColor;
      ctx.beginPath();
      ctx.arc(px, py, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isRival ? '#ef4444' : '#ffffff';
      ctx.lineWidth = isRival ? 1.5 : 1;
      ctx.stroke();
    }

    if (localPlayer && !localPlayer.extracted && localPlayer.respawnTimer <= 0) {
      const [px, py] = worldToPx(localPlayer.x, localPlayer.z);
      if (localPlayer.hasBoardingPass) {
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, 7.2 + Math.sin(elapsedSec * 5) * 1.2, 0, Math.PI * 2);
        ctx.stroke();
      }
      const localTeamCol = localPlayer.team === 'cobalt' ? '#2B7CE9' : '#D93829';
      ctx.strokeStyle = localTeamCol;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(px, py, 5.2, 0, Math.PI * 2);
      ctx.stroke();

      // Forward in world XZ is (sin(aimAngle), cos(aimAngle)), rotated -45° onto diamond screen space
      const dx = Math.sin(localPlayer.aimAngle);
      const dz = Math.cos(localPlayer.aimAngle);
      const screenAngle = Math.atan2(dz - dx, dx + dz);

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(screenAngle);

      const coneLen = Math.max(18, cellPx * 0.55);
      const coneGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, coneLen);
      coneGrad.addColorStop(0, 'rgba(253, 224, 71, 0.36)');
      coneGrad.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = coneGrad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, coneLen, -0.36, 0.36);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = '#0a080f';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(6.2, 0);
      ctx.lineTo(-4.2, 4.2);
      ctx.lineTo(-2.0, 0);
      ctx.lineTo(-4.2, -4.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }
}
