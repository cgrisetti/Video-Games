import * as THREE from 'three';
import { DangerTier, SPAWNER_CONFIG, TILE_TIERS } from '../../../shared/balance/pve.js';
import type { SpawnerState } from '../../../shared/protocol.js';

export const SPAWNER_HP_BAR_Y = 5.25;
export const SPAWNER_FOG_ANCHOR_HP_BAR_Y = 5.55;
export const SPAWNER_HP_BAR_PROXIMITY_RADIUS = SPAWNER_CONFIG.wakeRadius;

const BAR_WIDTH_BY_TIER: Record<DangerTier, number> = {
  1: 1.85,
  2: 2.1,
  3: 2.35,
};

const TIER_FRAME_COLORS: Record<DangerTier, number> = {
  1: 0x8a6a35,
  2: 0x9fb4c8,
  3: 0xe05a3a,
};

const TIER_FRAME_HEX: Record<DangerTier, string> = {
  1: '#8a6a35',
  2: '#9fb4c8',
  3: '#e05a3a',
};

const TIER_NUMERAL: Record<DangerTier, string> = {
  1: 'I',
  2: 'II',
  3: 'III',
};

const BAR_INNER_HEIGHT = 0.17;
const BAR_FRAME_PAD = 0.035;
const BAR_HALO_PAD = 0.055;
const BAR_BG_COLOR = 0x0b0806;
const BAR_CHIP_COLOR = 0xfef3c7;
const BAR_FILL_COLOR = 0xe04836;
const BAR_FOG_HALO_COLOR = 0xd946ef;
const BAR_NOTCH_HP = 250;
const BAR_NOTCH_WIDTH = 0.024;
const BAR_NOTCH_COLOR = 0x1a1410;
const HALF_WAVE_TICK_WIDTH = 0.036;
const HALF_WAVE_TICK_COLOR = 0xfde047;

const CHIP_HOLD_SEC = 0.35;
const CHIP_DRAIN_RATE = 6;

const PIP_WIDTH = 0.24;
const PIP_HEIGHT = 0.072;
const PIP_GAP = 0.06;
const PIP_PAD = 0.028;
const PIP_LIT_COLOR = 0xfbbf24;
const PIP_SPENT_COLOR = 0x1e293b;
const MAX_POOLED_NOTCHES = 16;
const MAX_POOLED_PIPS = 6;

const WARD_RING_COLOR = 0xa855f7;

type Canvas2DContextLike = {
  clearRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  roundRect?: (x: number, y: number, w: number, h: number, r: number) => void;
  rect(x: number, y: number, w: number, h: number): void;
  fill(): void;
  stroke(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, r: number, start: number, end: number, ccw?: boolean): void;
  closePath(): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  font: string;
  textAlign: string;
  textBaseline: string;
};

type DocumentLike = {
  createElement(tag: string): {
    width: number;
    height: number;
    getContext(id: '2d'): Canvas2DContextLike | null;
  };
};

const tierBadgeMaterials = new Map<DangerTier, THREE.SpriteMaterial>();
const awakeBadgeMaterials = new Map<'awake' | 'sleeping', THREE.SpriteMaterial>();
let wardBadgeMaterial: THREE.SpriteMaterial | null = null;

function getDocumentLike(): DocumentLike | undefined {
  return (globalThis as { document?: DocumentLike }).document;
}

function drawRoundedRect(
  ctx: Canvas2DContextLike,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
}

function makeHeadlessSpriteMaterial(): THREE.SpriteMaterial {
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  tex.needsUpdate = true;
  return new THREE.SpriteMaterial({
    map: tex,
    side: THREE.DoubleSide,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}

function makeCanvasSpriteMaterial(
  width: number,
  height: number,
  draw: (ctx: Canvas2DContextLike) => void
): THREE.SpriteMaterial {
  const doc = getDocumentLike();
  if (!doc) {
    return makeHeadlessSpriteMaterial();
  }
  const canvas = doc.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return makeHeadlessSpriteMaterial();
  }
  ctx.clearRect(0, 0, width, height);
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas as never);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return new THREE.SpriteMaterial({
    map: tex,
    side: THREE.DoubleSide,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}

function getTierBadgeMaterial(tier: DangerTier): THREE.SpriteMaterial {
  const cached = tierBadgeMaterials.get(tier);
  if (cached) return cached;
  const borderHex = TIER_FRAME_HEX[tier];
  const numeral = TIER_NUMERAL[tier];
  const mat = makeCanvasSpriteMaterial(64, 64, (ctx) => {
    drawRoundedRect(ctx, 4, 4, 56, 56, 12);
    ctx.fillStyle = 'rgba(18, 14, 10, 0.94)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = borderHex;
    ctx.stroke();

    ctx.font = 'bold 34px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#0b0806';
    ctx.lineWidth = 4;
    ctx.strokeText(numeral, 32, 34);
    ctx.fillStyle = tier === 3 ? '#fca5a5' : tier === 2 ? '#e2e8f0' : '#f5deb3';
    ctx.fillText(numeral, 32, 34);
  });
  tierBadgeMaterials.set(tier, mat);
  return mat;
}

function getWardBadgeMaterial(): THREE.SpriteMaterial {
  if (wardBadgeMaterial) return wardBadgeMaterial;
  wardBadgeMaterial = makeCanvasSpriteMaterial(256, 64, (ctx) => {
    drawRoundedRect(ctx, 8, 8, 240, 48, 16);
    ctx.fillStyle = 'rgba(24, 12, 42, 0.94)';
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#c084fc';
    ctx.stroke();

    // Small shield glyph on the left
    ctx.beginPath();
    ctx.moveTo(28, 18);
    ctx.lineTo(44, 18);
    ctx.lineTo(44, 33);
    ctx.lineTo(36, 46);
    ctx.lineTo(28, 33);
    ctx.closePath();
    ctx.fillStyle = '#a855f7';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#f3e8ff';
    ctx.stroke();

    ctx.font = 'bold 24px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f3e8ff';
    ctx.fillText('WARD -70%', 146, 33);
  });
  return wardBadgeMaterial;
}

function getAwakeBadgeMaterial(awake: boolean): THREE.SpriteMaterial {
  const key = awake ? 'awake' : 'sleeping';
  const cached = awakeBadgeMaterials.get(key);
  if (cached) return cached;
  const mat = makeCanvasSpriteMaterial(96, 64, (ctx) => {
    if (awake) {
      // Active glowing ember pill
      drawRoundedRect(ctx, 8, 12, 80, 40, 20);
      ctx.fillStyle = 'rgba(46, 16, 8, 0.95)';
      ctx.fill();
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#fb923c';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(48, 32, 11, 0, Math.PI * 2);
      ctx.fillStyle = '#f97316';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(48, 32, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#fef08a';
      ctx.fill();
    } else {
      // Dormant slate crescent badge
      drawRoundedRect(ctx, 8, 12, 80, 40, 20);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#64748b';
      ctx.stroke();

      // Crescent moon
      ctx.beginPath();
      ctx.arc(44, 32, 11, 0.45, Math.PI * 2 - 0.45, false);
      ctx.arc(50, 29, 9, Math.PI * 2 - 0.8, 0.8, true);
      ctx.closePath();
      ctx.fillStyle = '#94a3b8';
      ctx.fill();
    }
  });
  awakeBadgeMaterials.set(key, mat);
  return mat;
}

function makeBarMaterial(color: number, opacity = 1): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    opacity,
    side: THREE.DoubleSide,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}

function resolveTier(tier: SpawnerState['tier']): DangerTier {
  if (tier === 3) return 3;
  if (tier === 2) return 2;
  return 1;
}

export function isSpawnerHudVisible(
  spawner: Pick<SpawnerState, 'hp' | 'maxHp' | 'awake'>,
  heroInRange: boolean
): boolean {
  const safeMax = Math.max(1, spawner.maxHp);
  return spawner.hp < safeMax || Boolean(spawner.awake) || heroInRange;
}

export interface SpawnerHealthBarOptions {
  /** Optional proximity check used when `heroInRange` is omitted in `sync()`. */
  isHeroNear?: (x: number, z: number, radius: number) => boolean;
}

export interface SpawnerHealthBarDebugState {
  hpPct: number;
  chipPct: number;
  tier: DangerTier;
  barWidth: number;
  hpBarY: number;
  warded: boolean;
  awake: boolean;
  wavesRemaining: number;
  maxReinforcements: number;
  halfWaveFired: boolean;
  visible: boolean;
  destroyed: boolean;
}

/**
 * Unoccluded, zero-GC, billboarded world-space HUD for Mob Spawn Camps.
 * Elevates clear of scaled SetPieces camps, disables depth testing so camp geometry
 * never clips the bar, and renders tier, ward DR, awake state, chip trail, 250 HP
 * notches, 50% desperation tick, and reinforcement wave pips.
 */
export class SpawnerHealthBar {
  public readonly barGroup: THREE.Group;
  public readonly wardRing: THREE.Mesh;

  private readonly isHeroNear?: (x: number, z: number, radius: number) => boolean;
  private readonly ownDisposables: Array<{ dispose(): void }> = [];

  private readonly fogHaloMesh: THREE.Mesh;
  private readonly frameMesh: THREE.Mesh;
  private readonly frameMat: THREE.MeshBasicMaterial;
  private readonly bgMesh: THREE.Mesh;
  private readonly chipMesh: THREE.Mesh;
  private readonly fillMesh: THREE.Mesh;
  private readonly halfTickMesh: THREE.Mesh;
  private readonly notchMeshes: THREE.Mesh[] = [];

  private readonly pipGroup: THREE.Group;
  private readonly pipFrames: THREE.Mesh[] = [];
  private readonly pipFills: THREE.Mesh[] = [];
  private readonly pipFillMats: THREE.MeshBasicMaterial[] = [];

  private readonly tierSprite: THREE.Sprite;
  private readonly wardSprite: THREE.Sprite;
  private readonly awakeSprite: THREE.Sprite;
  private readonly wardRingMat: THREE.MeshBasicMaterial;

  private currentTier: DangerTier;
  private currentBarWidth: number;
  private currentMaxHp: number;
  private currentAwake: boolean;
  private currentMaxWaves = -1;
  private currentRemainingWaves = -1;

  private lastPct: number;
  private chipPct: number;
  private chipHold = 0;
  private lastElapsed: number | null = null;
  private destroyed = false;
  private disposed = false;

  constructor(spawner: SpawnerState, options?: SpawnerHealthBarOptions) {
    this.isHeroNear = options?.isHeroNear;
    this.currentTier = resolveTier(spawner.tier);
    this.currentBarWidth = BAR_WIDTH_BY_TIER[this.currentTier];
    this.currentMaxHp = Math.max(1, spawner.maxHp);
    this.currentAwake = Boolean(spawner.awake);

    const initialPct = THREE.MathUtils.clamp(spawner.hp / this.currentMaxHp, 0, 1);
    this.lastPct = initialPct;
    this.chipPct = initialPct;

    const unitGeo = new THREE.PlaneGeometry(1, 1);
    this.ownDisposables.push(unitGeo);

    this.barGroup = new THREE.Group();
    this.barGroup.name = 'SpawnerHealthBarGroup';
    this.barGroup.position.set(
      0,
      spawner.isFogAnchor ? SPAWNER_FOG_ANCHOR_HP_BAR_Y : SPAWNER_HP_BAR_Y,
      0
    );

    const haloMat = makeBarMaterial(BAR_FOG_HALO_COLOR, 0.85);
    this.ownDisposables.push(haloMat);
    this.fogHaloMesh = new THREE.Mesh(unitGeo, haloMat);
    this.fogHaloMesh.name = 'SpawnerFogHalo';
    this.fogHaloMesh.renderOrder = 46;

    this.frameMat = makeBarMaterial(TIER_FRAME_COLORS[this.currentTier], 1);
    this.ownDisposables.push(this.frameMat);
    this.frameMesh = new THREE.Mesh(unitGeo, this.frameMat);
    this.frameMesh.name = 'SpawnerHpFrame';
    this.frameMesh.renderOrder = 47;

    const bgMat = makeBarMaterial(BAR_BG_COLOR, 0.9);
    this.ownDisposables.push(bgMat);
    this.bgMesh = new THREE.Mesh(unitGeo, bgMat);
    this.bgMesh.name = 'SpawnerHpBg';
    this.bgMesh.renderOrder = 48;

    const chipMat = makeBarMaterial(BAR_CHIP_COLOR, 1);
    this.ownDisposables.push(chipMat);
    this.chipMesh = new THREE.Mesh(unitGeo, chipMat);
    this.chipMesh.name = 'SpawnerHpChip';
    this.chipMesh.renderOrder = 49;

    const fillMat = makeBarMaterial(BAR_FILL_COLOR, 1);
    this.ownDisposables.push(fillMat);
    this.fillMesh = new THREE.Mesh(unitGeo, fillMat);
    this.fillMesh.name = 'SpawnerHpFill';
    this.fillMesh.renderOrder = 50;

    const notchMat = makeBarMaterial(BAR_NOTCH_COLOR, 0.92);
    this.ownDisposables.push(notchMat);
    for (let i = 0; i < MAX_POOLED_NOTCHES; i++) {
      const notch = new THREE.Mesh(unitGeo, notchMat);
      notch.scale.set(BAR_NOTCH_WIDTH, BAR_INNER_HEIGHT, 1);
      notch.renderOrder = 51;
      notch.visible = false;
      this.notchMeshes.push(notch);
      this.barGroup.add(notch);
    }

    const halfTickMat = makeBarMaterial(HALF_WAVE_TICK_COLOR, 0.96);
    this.ownDisposables.push(halfTickMat);
    this.halfTickMesh = new THREE.Mesh(unitGeo, halfTickMat);
    this.halfTickMesh.name = 'SpawnerHalfWaveTick';
    this.halfTickMesh.scale.set(HALF_WAVE_TICK_WIDTH, BAR_INNER_HEIGHT + 0.07, 1);
    this.halfTickMesh.position.set(0, 0, 0);
    this.halfTickMesh.renderOrder = 51;

    this.pipGroup = new THREE.Group();
    this.pipGroup.name = 'SpawnerWavePips';
    const pipFrameMat = makeBarMaterial(BAR_NOTCH_COLOR, 0.95);
    this.ownDisposables.push(pipFrameMat);
    for (let i = 0; i < MAX_POOLED_PIPS; i++) {
      const pFrame = new THREE.Mesh(unitGeo, pipFrameMat);
      pFrame.scale.set(PIP_WIDTH + PIP_PAD, PIP_HEIGHT + PIP_PAD, 1);
      pFrame.renderOrder = 47;
      pFrame.visible = false;

      const pFillMat = makeBarMaterial(PIP_LIT_COLOR, 0.95);
      this.ownDisposables.push(pFillMat);
      const pFill = new THREE.Mesh(unitGeo, pFillMat);
      pFill.scale.set(PIP_WIDTH, PIP_HEIGHT, 1);
      pFill.renderOrder = 50;
      pFill.visible = false;

      this.pipFrames.push(pFrame);
      this.pipFills.push(pFill);
      this.pipFillMats.push(pFillMat);
      this.pipGroup.add(pFrame, pFill);
    }

    this.tierSprite = new THREE.Sprite(getTierBadgeMaterial(this.currentTier));
    this.tierSprite.name = 'SpawnerTierBadge';
    this.tierSprite.scale.set(0.32, 0.32, 1);
    this.tierSprite.renderOrder = 52;

    this.wardSprite = new THREE.Sprite(getWardBadgeMaterial());
    this.wardSprite.name = 'SpawnerWardBadge';
    this.wardSprite.scale.set(1.24, 0.31, 1);
    this.wardSprite.renderOrder = 52;

    this.awakeSprite = new THREE.Sprite(getAwakeBadgeMaterial(this.currentAwake));
    this.awakeSprite.name = 'SpawnerAwakeBadge';
    this.awakeSprite.scale.set(0.38, 0.25, 1);
    this.awakeSprite.renderOrder = 52;

    this.barGroup.add(
      this.fogHaloMesh,
      this.frameMesh,
      this.bgMesh,
      this.chipMesh,
      this.fillMesh,
      this.halfTickMesh,
      this.pipGroup,
      this.tierSprite,
      this.wardSprite,
      this.awakeSprite
    );

    // Ground ward ring sits flat on the floor (never billboarded)
    const wardRingGeo = new THREE.RingGeometry(1.85, 2.15, 36);
    wardRingGeo.rotateX(-Math.PI / 2);
    this.wardRingMat = new THREE.MeshBasicMaterial({
      color: WARD_RING_COLOR,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.ownDisposables.push(wardRingGeo, this.wardRingMat);
    this.wardRing = new THREE.Mesh(wardRingGeo, this.wardRingMat);
    this.wardRing.name = 'SpawnerWardRing';
    this.wardRing.position.set(0, 0.08, 0);
    this.wardRing.renderOrder = 32;

    this.applyBarGeometryLayout(this.currentBarWidth, this.currentMaxHp);
    this.sync(spawner, 0, undefined, false, 0);
  }

  /** Attaches the elevated HUD bar and ground ward ring to a parent group (e.g. SpawnerMesh.root). */
  public mount(parent: THREE.Object3D): void {
    parent.add(this.barGroup, this.wardRing);
  }

  public get isDestroyed(): boolean {
    return this.destroyed;
  }

  public getDebugState(): SpawnerHealthBarDebugState {
    return {
      hpPct: this.lastPct,
      chipPct: this.chipPct,
      tier: this.currentTier,
      barWidth: this.currentBarWidth,
      hpBarY: this.barGroup.position.y,
      warded: this.wardSprite.visible,
      awake: this.currentAwake,
      wavesRemaining: Math.max(0, this.currentRemainingWaves),
      maxReinforcements: Math.max(0, this.currentMaxWaves),
      halfWaveFired: !this.halfTickMesh.visible,
      visible: this.barGroup.visible,
      destroyed: this.destroyed,
    };
  }

  private applyBarGeometryLayout(barWidth: number, maxHp: number): void {
    const frameW = barWidth + BAR_FRAME_PAD * 2;
    const frameH = BAR_INNER_HEIGHT + BAR_FRAME_PAD * 2;
    const haloW = frameW + BAR_HALO_PAD * 2;
    const haloH = frameH + BAR_HALO_PAD * 2;

    this.fogHaloMesh.scale.set(haloW, haloH, 1);
    this.frameMesh.scale.set(frameW, frameH, 1);
    this.bgMesh.scale.set(barWidth, BAR_INNER_HEIGHT, 1);
    this.chipMesh.scale.y = BAR_INNER_HEIGHT;
    this.fillMesh.scale.y = BAR_INNER_HEIGHT;

    this.tierSprite.position.set(-(frameW / 2) - 0.21, 0, 0);
    this.awakeSprite.position.set(frameW / 2 + 0.24, 0, 0);
    this.wardSprite.position.set(0, frameH / 2 + 0.23, 0);
    this.pipGroup.position.set(0, -(frameH / 2 + 0.1), 0);

    // Position 250 HP segment notches
    let used = 0;
    for (let hp = BAR_NOTCH_HP; hp < maxHp && used < this.notchMeshes.length; hp += BAR_NOTCH_HP) {
      const notch = this.notchMeshes[used];
      notch.position.set(-barWidth / 2 + barWidth * (hp / maxHp), 0, 0);
      notch.visible = true;
      used++;
    }
    for (let i = used; i < this.notchMeshes.length; i++) {
      this.notchMeshes[i].visible = false;
    }
  }

  private setBarSegment(mesh: THREE.Mesh, barWidth: number, pct: number): void {
    mesh.visible = pct > 0.0005;
    const segW = Math.max(0.0001, barWidth * pct);
    mesh.scale.x = segW;
    mesh.position.x = -barWidth / 2 + segW / 2;
  }

  private updateWavePips(spawner: SpawnerState, tier: DangerTier): void {
    const rawMax = spawner.maxReinforcements ?? TILE_TIERS[tier].maxReinforcements;
    const maxWaves = Math.min(MAX_POOLED_PIPS, Math.max(0, Math.floor(rawMax)));
    const wavesSent = Math.max(0, Math.floor(spawner.wavesSent ?? 0));
    const remaining = Math.max(0, maxWaves - wavesSent);

    if (maxWaves === this.currentMaxWaves && remaining === this.currentRemainingWaves) {
      return;
    }
    this.currentMaxWaves = maxWaves;
    this.currentRemainingWaves = remaining;
    this.pipGroup.visible = maxWaves > 0;

    for (let i = 0; i < MAX_POOLED_PIPS; i++) {
      const active = i < maxWaves;
      const pFrame = this.pipFrames[i];
      const pFill = this.pipFills[i];
      pFrame.visible = active;
      pFill.visible = active;
      if (!active) continue;

      const px = (i - (maxWaves - 1) / 2) * (PIP_WIDTH + PIP_GAP);
      pFrame.position.set(px, 0, 0);
      pFill.position.set(px, 0, 0);
      const lit = i < remaining;
      this.pipFillMats[i].color.setHex(lit ? PIP_LIT_COLOR : PIP_SPENT_COLOR);
      this.pipFillMats[i].opacity = lit ? 0.96 : 0.72;
    }
  }

  public sync(
    spawner: SpawnerState,
    elapsed: number,
    cameraQuat?: THREE.Quaternion,
    heroInRange?: boolean,
    dtOverride?: number
  ): void {
    if (this.disposed) return;

    if (this.destroyed) {
      this.barGroup.visible = false;
      this.wardRing.visible = false;
      return;
    }

    const dt =
      dtOverride !== undefined
        ? Math.max(0, dtOverride)
        : this.lastElapsed === null
          ? 0
          : Math.min(0.25, Math.max(0, elapsed - this.lastElapsed));
    this.lastElapsed = elapsed;

    const tier = resolveTier(spawner.tier);
    const barWidth = BAR_WIDTH_BY_TIER[tier];
    const safeMaxHp = Math.max(1, spawner.maxHp);

    this.barGroup.position.y = spawner.isFogAnchor ? SPAWNER_FOG_ANCHOR_HP_BAR_Y : SPAWNER_HP_BAR_Y;
    this.fogHaloMesh.visible = Boolean(spawner.isFogAnchor);

    if (tier !== this.currentTier) {
      this.currentTier = tier;
      this.frameMat.color.setHex(TIER_FRAME_COLORS[tier]);
      this.tierSprite.material = getTierBadgeMaterial(tier);
    }

    if (barWidth !== this.currentBarWidth || safeMaxHp !== this.currentMaxHp) {
      const maxHpChanged = safeMaxHp !== this.currentMaxHp;
      this.currentBarWidth = barWidth;
      this.currentMaxHp = safeMaxHp;
      this.applyBarGeometryLayout(barWidth, safeMaxHp);
      if (maxHpChanged) {
        const snapPct = THREE.MathUtils.clamp(spawner.hp / safeMaxHp, 0, 1);
        this.lastPct = snapPct;
        this.chipPct = snapPct;
        this.chipHold = 0;
      }
    }

    const pct = THREE.MathUtils.clamp(spawner.hp / safeMaxHp, 0, 1);
    if (pct < this.lastPct - 1e-6) {
      this.chipHold = CHIP_HOLD_SEC;
    } else if (pct > this.lastPct + 1e-6) {
      this.chipPct = pct;
      this.chipHold = 0;
    }
    this.lastPct = pct;

    if (this.chipPct <= pct) {
      this.chipPct = pct;
    } else if (this.chipHold > 0) {
      this.chipHold = Math.max(0, this.chipHold - dt);
    } else if (dt > 0) {
      this.chipPct = pct + (this.chipPct - pct) * Math.exp(-CHIP_DRAIN_RATE * dt);
      if (this.chipPct - pct < 0.002) {
        this.chipPct = pct;
      }
    }

    this.setBarSegment(this.fillMesh, barWidth, pct);
    this.setBarSegment(this.chipMesh, barWidth, this.chipPct);

    this.halfTickMesh.visible = !spawner.halfWaveFired;

    const awake = Boolean(spawner.awake);
    if (awake !== this.currentAwake) {
      this.currentAwake = awake;
      this.awakeSprite.material = getAwakeBadgeMaterial(awake);
    }

    const warded = Boolean(spawner.warded);
    this.wardSprite.visible = warded;
    this.wardRing.visible = warded;
    if (warded) {
      const pulse = 1 + Math.sin(elapsed * 4.2) * 0.07;
      this.wardRing.scale.setScalar(pulse);
      this.wardRing.rotation.y = elapsed * 0.5;
      this.wardRingMat.opacity = 0.45 + Math.sin(elapsed * 4.2) * 0.25;
    }

    this.updateWavePips(spawner, tier);

    const inRange =
      heroInRange ??
      (this.isHeroNear
        ? this.isHeroNear(spawner.x, spawner.z, SPAWNER_HP_BAR_PROXIMITY_RADIUS)
        : false);
    this.barGroup.visible = isSpawnerHudVisible(spawner, inRange);

    if (cameraQuat) {
      this.barGroup.quaternion.copy(cameraQuat);
    }
  }

  /** Immediately hides the HUD bar, badges, and ward ring while the camp crumbles. */
  public beginDestroy(): void {
    this.destroyed = true;
    this.barGroup.visible = false;
    this.wardSprite.visible = false;
    this.tierSprite.visible = false;
    this.awakeSprite.visible = false;
    this.wardRing.visible = false;
  }

  /** Disposes all per-instance geometries/materials without touching shared cached sprites. */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.beginDestroy();
    this.barGroup.removeFromParent();
    this.wardRing.removeFromParent();
    for (const item of this.ownDisposables) {
      item.dispose();
    }
    this.ownDisposables.length = 0;
  }
}
