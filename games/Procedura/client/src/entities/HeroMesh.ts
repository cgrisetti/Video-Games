import * as THREE from 'three';
import { HERO_ROSTER, HeroId, PlayerState } from '../../../shared/protocol';
import { AnimationController, GarrikSyncInput } from '../three/AnimationController';
import { AssetManager } from '../three/AssetManager';
import { DirectionalLocomotionState } from '../three/LocomotionBlender';
import { LyraAnimationController, LyraSyncInput } from '../three/LyraAnimationController';
import { LyraRig } from '../three/LyraRig';
import {
  MirellaAnimationController,
  MirellaSyncInput,
} from '../three/MirellaAnimationController';
import { MIRELLA_NAMEPLATE_Y, MirellaRig } from '../three/MirellaRig';
import {
  BedpaniaAnimationController,
  BedpaniaSyncInput,
} from '../three/BedpaniaAnimationController';
import { BEDPANIA_NAMEPLATE_Y, BedpaniaRig } from '../three/BedpaniaRig';
import {
  SneaksworthAnimationController,
  SneaksworthSyncInput,
} from '../three/SneaksworthAnimationController';
import { SNEAKSWORTH_NAMEPLATE_Y, SneaksworthRig } from '../three/SneaksworthRig';
import {
  BarnabyAnimationController,
  BarnabySyncInput,
} from '../three/BarnabyAnimationController';
import { BARNABY_NAMEPLATE_Y, BarnabyRig } from '../three/BarnabyRig';
import {
  ReginaldAnimationController,
  ReginaldSyncInput,
} from '../three/ReginaldAnimationController';
import { REGINALD_NAMEPLATE_Y, ReginaldRig } from '../three/ReginaldRig';
import {
  VaelenAnimationController,
  VaelenSyncInput,
} from '../three/VaelenAnimationController';
import { VaelenRig } from '../three/VaelenRig';
import { buildBandageRibbonRing } from '../three/HeroAbilityMeshes';
import { updateViewerContext } from './DungeonEntities';

// ---- Hero HP bar (billboarded, drawn over the world) ----
/** Gap between the nameplate's bottom edge and the HP bar's top edge (world units). */
const HP_BAR_NAMEPLATE_HALF_HEIGHT = 0.31; // nameplate sprite is 0.62 tall
const HP_BAR_GAP = 0.04;
const HP_BAR_MIN_WIDTH = 1.5; // at HP_BAR_MIN_WIDTH_HP max HP
const HP_BAR_MAX_WIDTH = 1.9; // at HP_BAR_MAX_WIDTH_HP max HP and above
const HP_BAR_MIN_WIDTH_HP = 150;
const HP_BAR_MAX_WIDTH_HP = 300;
const HP_BAR_INNER_HEIGHT = 0.13;
const HP_BAR_FRAME_PAD = 0.02; // dark frame around the inner bar
const HP_BAR_EDGE_PAD = 0.02; // thin gold-dim edge around the frame
const HP_BAR_EDGE_COLOR = 0x8a6a35;
const HP_BAR_FRAME_COLOR = 0x1a1410;
const HP_BAR_BG_COLOR = 0x0b0806;
const HP_BAR_CHIP_COLOR = 0xfef3c7;
const HP_BAR_SELF_COLOR = 0x2dd4bf;
const HP_BAR_ALLY_COLOR = 0x3b82f6;
const HP_BAR_ENEMY_COLOR = 0xef4444;
const HP_BAR_TICK_HP = 100; // one notch every 100 HP
const HP_BAR_TICK_WIDTH = 0.022;
const HP_BAR_TICK_COLOR = 0x1a1410;
/** Chip ("recent damage") segment holds its width this long after a hit, then drains. */
const HP_BAR_CHIP_HOLD = 0.35;
/** Exponential drain rate of the chip toward the fill (per second). */
const HP_BAR_CHIP_DRAIN_RATE = 6;
const HP_BAR_STATUS_ICON_SIZE = 0.28;
const HP_BAR_STATUS_ICON_GAP = 0.05;
/** Above this NDC y the bar gets pushed down along the camera's up so it stays on screen. */
const HP_BAR_MAX_NDC_Y = 0.92;
/** Draw above enemy bars (40-43), enemy badges (50), nameplates and projectiles (0). */
const HP_BAR_RENDER_ORDER = 60;

type HeroStatusIcon = 'selfBurn' | 'selfChill' | 'boardingPass';

const statusIconTextures = new Map<HeroStatusIcon, THREE.Texture>();

function drawFlameIcon(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#f97316';
  ctx.beginPath();
  ctx.moveTo(32, 8);
  ctx.bezierCurveTo(40, 20, 50, 26, 48, 40);
  ctx.bezierCurveTo(47, 50, 40, 56, 32, 56);
  ctx.bezierCurveTo(24, 56, 17, 50, 16, 40);
  ctx.bezierCurveTo(15, 31, 21, 26, 24, 20);
  ctx.bezierCurveTo(26, 27, 28, 29, 30, 30);
  ctx.bezierCurveTo(29, 22, 30, 15, 32, 8);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.moveTo(32, 28);
  ctx.bezierCurveTo(37, 35, 41, 40, 39, 46);
  ctx.bezierCurveTo(38, 51, 35, 53, 32, 53);
  ctx.bezierCurveTo(29, 53, 25, 51, 25, 46);
  ctx.bezierCurveTo(25, 40, 30, 36, 32, 28);
  ctx.closePath();
  ctx.fill();
}

function drawSnowflakeIcon(ctx: CanvasRenderingContext2D): void {
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.translate(32, 32);
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -21);
    ctx.moveTo(0, -12);
    ctx.lineTo(-7, -18);
    ctx.moveTo(0, -12);
    ctx.lineTo(7, -18);
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = '#e0f2fe';
  ctx.beginPath();
  ctx.arc(0, 0, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function drawTicketIcon(ctx: CanvasRenderingContext2D): void {
  // Golden ticket: rectangle with round notches bitten out of the short sides
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.moveTo(10, 18);
  ctx.lineTo(54, 18);
  ctx.lineTo(54, 26);
  ctx.arc(54, 32, 6, -Math.PI / 2, Math.PI / 2, true);
  ctx.lineTo(54, 46);
  ctx.lineTo(10, 46);
  ctx.lineTo(10, 38);
  ctx.arc(10, 32, 6, Math.PI / 2, -Math.PI / 2, true);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Perforation line and a star stamp
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(22, 20);
  ctx.lineTo(22, 44);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#b45309';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 8 : 3.5;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = 38 + Math.cos(a) * r;
    const y = 32 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

function getStatusIconTexture(kind: HeroStatusIcon): THREE.Texture {
  const cached = statusIconTextures.get(kind);
  if (cached) return cached;
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    tex.needsUpdate = true;
    statusIconTextures.set(kind, tex);
    return tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  // Dark badge with the HUD's gold-dim edge
  ctx.fillStyle = 'rgba(26, 20, 16, 0.92)';
  ctx.strokeStyle = '#8a6a35';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(3, 3, 58, 58, 10);
  ctx.fill();
  ctx.stroke();
  if (kind === 'selfBurn') drawFlameIcon(ctx);
  else if (kind === 'selfChill') drawSnowflakeIcon(ctx);
  else drawTicketIcon(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  statusIconTextures.set(kind, tex);
  return tex;
}

function getHeroHpBarWidth(maxHp: number): number {
  const t = THREE.MathUtils.clamp(
    (maxHp - HP_BAR_MIN_WIDTH_HP) / (HP_BAR_MAX_WIDTH_HP - HP_BAR_MIN_WIDTH_HP),
    0,
    1
  );
  return HP_BAR_MIN_WIDTH + (HP_BAR_MAX_WIDTH - HP_BAR_MIN_WIDTH) * t;
}

function makeHpBarMaterial(color: number): THREE.MeshBasicMaterial {
  // transparent so it sorts with (and after) projectiles and other see-through effects
  return new THREE.MeshBasicMaterial({
    color,
    side: THREE.DoubleSide,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}

// Shared unit-width geometries; each bar scales them on x.
const hpBarUnitPlane = new THREE.PlaneGeometry(1, 1);
const hpBarTickMaterial = makeHpBarMaterial(HP_BAR_TICK_COLOR);
const hpBarTmpVec = new THREE.Vector3();
const hpBarTmpUp = new THREE.Vector3();

export function getHeroNameplateY(heroClass: HeroId): number {
  if (heroClass === 'lyra') return 3.18;
  if (heroClass === 'bedpania') return BEDPANIA_NAMEPLATE_Y;
  if (heroClass === 'sneaksworth') return SNEAKSWORTH_NAMEPLATE_Y;
  if (heroClass === 'barnaby') return BARNABY_NAMEPLATE_Y;
  if (heroClass === 'reginald') return REGINALD_NAMEPLATE_Y;
  if (heroClass === 'mirella') return MIRELLA_NAMEPLATE_Y;
  if (heroClass === 'garrik') return 2.25;
  return 2.9;
}

export class HeroMesh {
  public readonly root: THREE.Group;
  private readonly bodyGroup: THREE.Group;
  private readonly lowerBodyGroup: THREE.Group;
  private readonly upperBodyGroup: THREE.Group;
  private readonly leftLegPivot: THREE.Group;
  private readonly rightLegPivot: THREE.Group;
  private readonly weaponArm: THREE.Group;
  private readonly offhandArm: THREE.Group;
  private readonly teamRingMat: THREE.MeshBasicMaterial;
  private readonly teamRingMesh: THREE.Mesh;
  private readonly armorAuraRing: THREE.Mesh;
  private readonly armorAuraMat: THREE.MeshBasicMaterial;
  private readonly shieldBandageGroup: THREE.Group;
  private readonly capstoneAuraGroup: THREE.Group;
  private capstoneKey = '';
  private readonly stasisGroup: THREE.Group;
  private readonly stasisHalo: THREE.Mesh;
  private readonly bountyGroup: THREE.Group;
  private readonly boardingPassGroup: THREE.Group;
  private nameplateSprite: THREE.Sprite;

  // HP bar overlay
  private readonly hpBarGroup: THREE.Group;
  private readonly hpBarEdge: THREE.Mesh;
  private readonly hpBarFrame: THREE.Mesh;
  private readonly hpBarBg: THREE.Mesh;
  private readonly hpBarChip: THREE.Mesh;
  private readonly hpBarFill: THREE.Mesh;
  private readonly hpBarFillMat: THREE.MeshBasicMaterial;
  private readonly hpBarShield: THREE.Mesh;
  private readonly hpBarTicks: THREE.Mesh[] = [];
  private readonly hiccupPipGroup: THREE.Group;
  private readonly hiccupPipMats: THREE.MeshBasicMaterial[] = [];
  private readonly hoardPipGroup: THREE.Group;
  private readonly hoardPipMats: THREE.MeshBasicMaterial[] = [];
  private readonly hpBarStatusSprite: THREE.Sprite;
  private readonly hpBarStatusMat: THREE.SpriteMaterial;
  private hpBarStatusKind: HeroStatusIcon | null = null;
  private hpBarWidth = HP_BAR_MIN_WIDTH;
  private hpBarMaxHp = -1;
  private hpBarBaseY = 0;
  private hpBarLastPct = 1;
  private hpBarChipPct = 1;
  private hpBarChipHold = 0;

  private garrikAnimController: AnimationController | null = null;
  private usingGarrikGlb = false;
  // Pre-allocated sync structs (zero per-frame allocations)
  private readonly garrikSyncInput: GarrikSyncInput = {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 100,
    respawnTimer: 0,
    armorStacks: 0,
    aimAngle: 0,
  };

  private lyraRig: LyraRig | null = null;
  private lyraAnimController: LyraAnimationController | null = null;
  private usingLyraGlb = false;
  private readonly lyraSyncInput: LyraSyncInput = {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 100,
    respawnTimer: 0,
    aimAngle: 0,
  };

  private vaelenRig: VaelenRig | null = null;
  private vaelenAnimController: VaelenAnimationController | null = null;
  private usingVaelenGlb = false;
  private readonly vaelenSyncInput: VaelenSyncInput = {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 130,
    respawnTimer: 0,
    selfBurnStacks: 0,
    rehealTimer: 0,
    aimAngle: 0,
  };

  private mirellaRig: MirellaRig | null = null;
  private mirellaAnimController: MirellaAnimationController | null = null;
  private usingMirellaGlb = false;
  private readonly mirellaSyncInput: MirellaSyncInput = {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 130,
    respawnTimer: 0,
    selfChillActive: false,
    selfChillTimer: 0,
    chilledTimer: 0,
    aimAngle: 0,
  };

  private bedpaniaRig: BedpaniaRig | null = null;
  private bedpaniaAnimController: BedpaniaAnimationController | null = null;
  private usingBedpaniaGlb = false;
  private readonly bedpaniaSyncInput: BedpaniaSyncInput = {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 175,
    respawnTimer: 0,
    hiccupStacks: 0,
    rootTimer: 0,
    aimAngle: 0,
  };

  private sneaksworthRig: SneaksworthRig | null = null;
  private sneaksworthAnimController: SneaksworthAnimationController | null = null;
  private usingSneaksworthGlb = false;
  private readonly sneaksworthSyncInput: SneaksworthSyncInput = {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 162,
    respawnTimer: 0,
    stealthTimer: 0,
    bootJingleTimer: 0,
    aimAngle: 0,
  };

  private barnabyRig: BarnabyRig | null = null;
  private barnabyAnimController: BarnabyAnimationController | null = null;
  private usingBarnabyGlb = false;
  private readonly barnabySyncInput: BarnabySyncInput = {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 165,
    respawnTimer: 0,
    internStacks: 1,
    auditStrikeTimer: 0,
    aimAngle: 0,
  };

  private reginaldRig: ReginaldRig | null = null;
  private reginaldAnimController: ReginaldAnimationController | null = null;
  private usingReginaldGlb = false;
  private readonly reginaldSyncInput: ReginaldSyncInput = {
    animState: 'idle',
    vx: 0,
    vz: 0,
    hp: 215,
    respawnTimer: 0,
    hoardStacks: 0,
    aimAngle: 0,
  };

  private readonly proceduralLocomotion = new DirectionalLocomotionState();
  private currentName = '';
  private currentLevel = 1;
  private currentTeam: PlayerState['team'];
  private currentClass: HeroId;
  private attackPhase = 0;

  constructor(player: PlayerState, isLocal: boolean) {
    this.root = new THREE.Group();
    this.bodyGroup = new THREE.Group();
    this.lowerBodyGroup = new THREE.Group();
    this.upperBodyGroup = new THREE.Group();
    this.leftLegPivot = new THREE.Group();
    this.rightLegPivot = new THREE.Group();
    this.weaponArm = new THREE.Group();
    this.offhandArm = new THREE.Group();
    this.currentClass = player.heroClass;
    this.currentLevel = player.level;
    this.currentTeam = player.team || 'crimson';

    // Ground selection ring under hero tinted by team (#D93829 Crimson vs #2B7CE9 Cobalt)
    const ringInner = player.heroClass === 'garrik' ? 0.68 : 0.58;
    const ringOuter = player.heroClass === 'garrik' ? 0.92 : 0.80;
    const ringGeo = new THREE.RingGeometry(ringInner, ringOuter, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.teamRingMat = new THREE.MeshBasicMaterial({
      color: this.currentTeam === 'crimson' ? 0xd93829 : 0x2b7ce9,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: isLocal ? 0.92 : 0.68,
    });
    this.teamRingMesh = new THREE.Mesh(ringGeo, this.teamRingMat);
    this.teamRingMesh.position.y = 0.035;
    this.root.add(this.teamRingMesh);

    // Floating Bounty Skull indicator (kill streak / gold leader)
    this.bountyGroup = new THREE.Group();
    const skullCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.26, 0),
      new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xdc2626,
        emissiveIntensity: 1.8,
        roughness: 0.25,
      })
    );
    const skullRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.035, 6, 20),
      new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.85 })
    );
    skullRing.rotation.x = Math.PI / 2;
    this.bountyGroup.add(skullCore, skullRing);
    this.bountyGroup.position.set(0, this.getNameplateY(player.heroClass) + 0.58, 0);
    this.bountyGroup.visible = Boolean(player.hasBounty);
    this.root.add(this.bountyGroup);

    // Floating Golden Captain's Boarding Pass aura/crown
    this.boardingPassGroup = new THREE.Group();
    const passDiamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.3, 0),
      new THREE.MeshStandardMaterial({
        color: 0xfde047,
        emissive: 0xf59e0b,
        emissiveIntensity: 2.2,
        metalness: 0.8,
        roughness: 0.15,
      })
    );
    passDiamond.scale.set(0.85, 1.35, 0.35);
    const passAura = new THREE.Mesh(
      new THREE.RingGeometry(1.05, 1.25, 32),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
      })
    );
    passAura.rotation.x = -Math.PI / 2;
    passAura.position.y = 0.05;
    passDiamond.position.y = this.getNameplateY(player.heroClass) + 0.95;
    this.boardingPassGroup.add(passDiamond, passAura);
    this.boardingPassGroup.visible = Boolean(player.hasBoardingPass);
    this.root.add(this.boardingPassGroup);

    // Passive "Overconfident Resilience" Mithril Shimmer Ground Ring
    const auraGeo = new THREE.RingGeometry(0.92, 1.12, 32);
    auraGeo.rotateX(-Math.PI / 2);
    this.armorAuraMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.5,
    });
    this.armorAuraRing = new THREE.Mesh(auraGeo, this.armorAuraMat);
    this.armorAuraRing.position.y = 0.05;
    this.armorAuraRing.visible = false;
    this.root.add(this.armorAuraRing);

    // 3D orbiting linen bandage ribbons when protected by Bedpania's shield
    this.shieldBandageGroup = buildBandageRibbonRing(0.84);
    this.shieldBandageGroup.name = 'shield_bandage_ribbons';
    this.shieldBandageGroup.position.y = 0.95;
    this.shieldBandageGroup.visible = false;
    this.root.add(this.shieldBandageGroup);

    // Level 9 Capstone Visual Evolutions (Path A / Path B aura & orbiting crests)
    this.capstoneAuraGroup = new THREE.Group();
    this.capstoneAuraGroup.name = 'capstone_aura';
    this.capstoneAuraGroup.visible = false;
    this.root.add(this.capstoneAuraGroup);

    // Invincible Frozen Stasis Dome while player is charting/placing a tile!
    this.stasisGroup = new THREE.Group();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1.38, 20, 16),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.24,
        wireframe: false,
        depthWrite: false,
      })
    );
    dome.position.y = 1.25;
    const cage = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.42, 1),
      new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.45,
        wireframe: true,
        depthWrite: false,
      })
    );
    cage.position.y = 1.25;
    this.stasisHalo = new THREE.Mesh(
      new THREE.TorusGeometry(1.48, 0.06, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.85 })
    );
    this.stasisHalo.rotation.x = Math.PI / 2;
    this.stasisHalo.position.y = 0.14;
    this.stasisGroup.add(dome, cage, this.stasisHalo);
    this.stasisGroup.visible = false;
    this.root.add(this.stasisGroup);

    this.root.add(this.bodyGroup);
    this.buildClassSilhouette(player.heroClass);

    this.nameplateSprite = this.createNameplate(
      player.name,
      player.heroClass,
      player.level,
      player.team || 'crimson',
      isLocal
    );
    this.nameplateSprite.position.set(0, this.getNameplateY(player.heroClass), 0);
    this.root.add(this.nameplateSprite);
    this.currentName = player.name;

    // Billboarded HP bar just under the nameplate: gold-dim edge, dark frame, bg, chip, fill, ticks
    this.hpBarGroup = new THREE.Group();
    this.hpBarEdge = new THREE.Mesh(hpBarUnitPlane, makeHpBarMaterial(HP_BAR_EDGE_COLOR));
    this.hpBarEdge.scale.y = HP_BAR_INNER_HEIGHT + (HP_BAR_FRAME_PAD + HP_BAR_EDGE_PAD) * 2;
    this.hpBarEdge.renderOrder = HP_BAR_RENDER_ORDER;
    this.hpBarFrame = new THREE.Mesh(hpBarUnitPlane, makeHpBarMaterial(HP_BAR_FRAME_COLOR));
    this.hpBarFrame.scale.y = HP_BAR_INNER_HEIGHT + HP_BAR_FRAME_PAD * 2;
    this.hpBarFrame.renderOrder = HP_BAR_RENDER_ORDER + 1;
    this.hpBarBg = new THREE.Mesh(hpBarUnitPlane, makeHpBarMaterial(HP_BAR_BG_COLOR));
    this.hpBarBg.scale.y = HP_BAR_INNER_HEIGHT;
    this.hpBarBg.renderOrder = HP_BAR_RENDER_ORDER + 2;
    this.hpBarChip = new THREE.Mesh(hpBarUnitPlane, makeHpBarMaterial(HP_BAR_CHIP_COLOR));
    this.hpBarChip.scale.y = HP_BAR_INNER_HEIGHT;
    this.hpBarChip.renderOrder = HP_BAR_RENDER_ORDER + 3;
    this.hpBarFillMat = makeHpBarMaterial(isLocal ? HP_BAR_SELF_COLOR : HP_BAR_ENEMY_COLOR);
    this.hpBarFill = new THREE.Mesh(hpBarUnitPlane, this.hpBarFillMat);
    this.hpBarFill.scale.y = HP_BAR_INNER_HEIGHT;
    this.hpBarFill.renderOrder = HP_BAR_RENDER_ORDER + 4;
    this.hpBarShield = new THREE.Mesh(hpBarUnitPlane, makeHpBarMaterial(0xe2f8f5));
    this.hpBarShield.scale.y = HP_BAR_INNER_HEIGHT * 0.72;
    this.hpBarShield.position.y = HP_BAR_INNER_HEIGHT * 0.14;
    this.hpBarShield.renderOrder = HP_BAR_RENDER_ORDER + 5;
    this.hpBarShield.visible = false;

    // 3-pip Tonic Hiccups indicator beneath Sister Bedpania's HP bar (readable by both teams)
    this.hiccupPipGroup = new THREE.Group();
    this.hiccupPipGroup.position.set(0, -(HP_BAR_INNER_HEIGHT / 2 + HP_BAR_FRAME_PAD + 0.085), 0);
    const pipW = 0.24;
    const pipH = 0.068;
    const pipGap = 0.06;
    for (let i = 0; i < 3; i++) {
      const px = (i - 1) * (pipW + pipGap);
      const frame = new THREE.Mesh(hpBarUnitPlane, makeHpBarMaterial(HP_BAR_FRAME_COLOR));
      frame.scale.set(pipW + 0.03, pipH + 0.03, 1);
      frame.position.set(px, 0, 0);
      frame.renderOrder = HP_BAR_RENDER_ORDER + 5;
      const mat = makeHpBarMaterial(0x1e293b);
      const fill = new THREE.Mesh(hpBarUnitPlane, mat);
      fill.scale.set(pipW, pipH, 1);
      fill.position.set(px, 0, 0);
      fill.renderOrder = HP_BAR_RENDER_ORDER + 6;
      this.hiccupPipMats.push(mat);
      this.hiccupPipGroup.add(frame, fill);
    }
    this.hiccupPipGroup.visible = player.heroClass === 'bedpania';

    // 4-pip Hoard Stacks indicator beneath Reginald's HP bar (readable by both teams)
    this.hoardPipGroup = new THREE.Group();
    this.hoardPipGroup.name = 'hoard_pips';
    this.hoardPipGroup.position.set(0, -(HP_BAR_INNER_HEIGHT / 2 + HP_BAR_FRAME_PAD + 0.085), 0);
    const hoardPipW = 0.21;
    const hoardPipH = 0.068;
    const hoardPipGap = 0.05;
    for (let i = 0; i < 4; i++) {
      const px = (i - 1.5) * (hoardPipW + hoardPipGap);
      const frame = new THREE.Mesh(hpBarUnitPlane, makeHpBarMaterial(HP_BAR_FRAME_COLOR));
      frame.scale.set(hoardPipW + 0.03, hoardPipH + 0.03, 1);
      frame.position.set(px, 0, 0);
      frame.renderOrder = HP_BAR_RENDER_ORDER + 5;
      const mat = makeHpBarMaterial(0x1e293b);
      const fill = new THREE.Mesh(hpBarUnitPlane, mat);
      fill.scale.set(hoardPipW, hoardPipH, 1);
      fill.position.set(px, 0, 0);
      fill.renderOrder = HP_BAR_RENDER_ORDER + 6;
      this.hoardPipMats.push(mat);
      this.hoardPipGroup.add(frame, fill);
    }
    this.hoardPipGroup.visible = player.heroClass === 'reginald';

    this.hpBarStatusMat = new THREE.SpriteMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.hpBarStatusSprite = new THREE.Sprite(this.hpBarStatusMat);
    this.hpBarStatusSprite.scale.set(HP_BAR_STATUS_ICON_SIZE, HP_BAR_STATUS_ICON_SIZE, 1);
    this.hpBarStatusSprite.renderOrder = HP_BAR_RENDER_ORDER + 6;
    this.hpBarStatusSprite.visible = false;
    this.hpBarGroup.add(
      this.hpBarEdge,
      this.hpBarFrame,
      this.hpBarBg,
      this.hpBarChip,
      this.hpBarFill,
      this.hpBarShield,
      this.hiccupPipGroup,
      this.hoardPipGroup,
      this.hpBarStatusSprite
    );
    this.hpBarBaseY = this.getHpBarY(player.heroClass);
    this.hpBarGroup.position.set(0, this.hpBarBaseY, 0);
    this.layoutHpBar(player.maxHp);
    this.hpBarLastPct = this.hpBarChipPct = this.getHpPct(player);
    this.root.add(this.hpBarGroup);

    this.root.position.set(player.x, 0, player.z);
  }

  private getHpBarY(heroClass: HeroId): number {
    const barHalfHeight = HP_BAR_INNER_HEIGHT / 2 + HP_BAR_FRAME_PAD + HP_BAR_EDGE_PAD;
    return this.getNameplateY(heroClass) - HP_BAR_NAMEPLATE_HALF_HEIGHT - HP_BAR_GAP - barHalfHeight;
  }

  private getHpPct(player: PlayerState): number {
    return player.maxHp > 0 ? THREE.MathUtils.clamp(player.hp / player.maxHp, 0, 1) : 0;
  }

  /** Sizes the bar for this max HP and rebuilds the 100-HP notch ticks. */
  private layoutHpBar(maxHp: number): void {
    this.hpBarMaxHp = maxHp;
    const w = getHeroHpBarWidth(maxHp);
    this.hpBarWidth = w;
    this.hpBarEdge.scale.x = w + (HP_BAR_FRAME_PAD + HP_BAR_EDGE_PAD) * 2;
    this.hpBarFrame.scale.x = w + HP_BAR_FRAME_PAD * 2;
    this.hpBarBg.scale.x = w;
    this.hpBarStatusSprite.position.x =
      -(this.hpBarEdge.scale.x / 2) - HP_BAR_STATUS_ICON_GAP - HP_BAR_STATUS_ICON_SIZE / 2;

    for (const tick of this.hpBarTicks) this.hpBarGroup.remove(tick);
    this.hpBarTicks.length = 0;
    if (maxHp <= 0) return;
    for (let hp = HP_BAR_TICK_HP; hp < maxHp; hp += HP_BAR_TICK_HP) {
      const tick = new THREE.Mesh(hpBarUnitPlane, hpBarTickMaterial);
      tick.scale.set(HP_BAR_TICK_WIDTH, HP_BAR_INNER_HEIGHT, 1);
      tick.position.x = -w / 2 + w * (hp / maxHp);
      tick.renderOrder = HP_BAR_RENDER_ORDER + 5;
      this.hpBarTicks.push(tick);
      this.hpBarGroup.add(tick);
    }
  }

  private setHpBarSegment(mesh: THREE.Mesh, pct: number): void {
    const w = this.hpBarWidth;
    mesh.visible = pct > 0.0005;
    mesh.scale.x = Math.max(0.0001, w * pct);
    mesh.position.x = -w / 2 + (w * pct) / 2;
  }

  /** Per-frame HP bar: colour, fill, chip, status icon, billboard and top-edge clamp. */
  private updateHpBar(
    player: PlayerState,
    isLocal: boolean,
    dt: number,
    camera?: THREE.Camera,
    localTeam?: PlayerState['team'] | null
  ): void {
    const pct = this.getHpPct(player);
    const show = player.respawnTimer <= 0 && !player.extracted && this.root.visible;
    this.hpBarGroup.visible = show;
    if (!show) {
      this.hpBarLastPct = this.hpBarChipPct = pct;
      this.hpBarChipHold = 0;
      return;
    }

    if (player.maxHp !== this.hpBarMaxHp) {
      this.layoutHpBar(player.maxHp);
      this.hpBarLastPct = this.hpBarChipPct = pct; // max HP change isn't damage
      this.hpBarChipHold = 0;
    }

    const relationColor = isLocal
      ? HP_BAR_SELF_COLOR
      : localTeam && player.team === localTeam
        ? HP_BAR_ALLY_COLOR
        : HP_BAR_ENEMY_COLOR;
    if (this.hpBarFillMat.color.getHex() !== relationColor) {
      this.hpBarFillMat.color.setHex(relationColor);
    }

    // Chip: hold after damage, then drain toward the fill. Heals snap it.
    if (pct < this.hpBarLastPct - 1e-6) {
      this.hpBarChipHold = HP_BAR_CHIP_HOLD;
    } else if (pct > this.hpBarLastPct + 1e-6) {
      this.hpBarChipPct = pct;
      this.hpBarChipHold = 0;
    }
    this.hpBarLastPct = pct;
    if (this.hpBarChipPct <= pct) {
      this.hpBarChipPct = pct;
    } else if (this.hpBarChipHold > 0) {
      this.hpBarChipHold = Math.max(0, this.hpBarChipHold - dt);
    } else {
      this.hpBarChipPct = pct + (this.hpBarChipPct - pct) * Math.exp(-HP_BAR_CHIP_DRAIN_RATE * dt);
      if (this.hpBarChipPct - pct < 0.002) this.hpBarChipPct = pct;
    }
    this.setHpBarSegment(this.hpBarFill, pct);
    this.setHpBarSegment(this.hpBarChip, this.hpBarChipPct);

    // Absorb shield bar (Starchy Bandage Wrap): crisp ivory-teal overlay segment
    const shieldHp = player.shieldHp ?? 0;
    if (shieldHp > 0 && player.maxHp > 0) {
      const shieldFrac = THREE.MathUtils.clamp(shieldHp / player.maxHp, 0, 1);
      const w = this.hpBarWidth;
      const segW = Math.max(0.0001, w * shieldFrac);
      // Anchor shield visually from the right edge of current HP (or right-aligned if full HP)
      const rightEdge = Math.min(w / 2, -w / 2 + w * pct + segW);
      this.hpBarShield.visible = true;
      this.hpBarShield.scale.x = segW;
      this.hpBarShield.position.x = rightEdge - segW / 2;
    } else {
      this.hpBarShield.visible = false;
    }

    // 3-pip Tonic Hiccups overhead indicator on Sister Bedpania
    const isBedpania = player.heroClass === 'bedpania';
    this.hiccupPipGroup.visible = isBedpania;
    if (isBedpania) {
      const stacks = player.hiccupStacks ?? 0;
      const isRooted = (player.rootTimer ?? 0) > 0;
      for (let i = 0; i < 3; i++) {
        const lit = i < stacks || (isRooted && i < 3);
        const hex = !lit
          ? 0x1e293b
          : isRooted || stacks >= 3
            ? 0xf97316
            : stacks === 2
              ? 0xfbbf24
              : 0x2dd4bf;
        this.hiccupPipMats[i].color.setHex(hex);
      }
    }

    // 4-pip Hoard Stacks overhead indicator on Reginald
    const isReginald = player.heroClass === 'reginald';
    this.hoardPipGroup.visible = isReginald;
    if (isReginald) {
      const stacks = Math.max(0, Math.min(4, player.hoardStacks ?? 0));
      for (let i = 0; i < 4; i++) {
        const lit = i < stacks;
        const hex = !lit ? 0x1e293b : stacks >= 4 ? 0xfef08a : 0xfbbf24;
        this.hoardPipMats[i].color.setHex(hex);
      }
    }

    // One status icon, by priority
    let kind: HeroStatusIcon | null = null;
    if ((player.selfBurnStacks ?? 0) > 0 || (player.selfBurnTimer ?? 0) > 0) kind = 'selfBurn';
    else if ((player.selfChillTimer ?? 0) > 0) kind = 'selfChill';
    else if (player.hasBoardingPass) kind = 'boardingPass';
    if (kind !== this.hpBarStatusKind) {
      this.hpBarStatusKind = kind;
      this.hpBarStatusSprite.visible = kind !== null;
      if (kind) {
        this.hpBarStatusMat.map = getStatusIconTexture(kind);
        this.hpBarStatusMat.needsUpdate = true;
      }
    }

    // Billboard + keep the bar inside the top edge of the view
    this.hpBarGroup.position.set(0, this.hpBarBaseY, 0);
    if (!camera) return;
    this.hpBarGroup.quaternion.copy(camera.quaternion);
    const cam = camera as THREE.PerspectiveCamera;
    if (!cam.isPerspectiveCamera) return;
    // root sits directly in the scene (no parent transform), so world = root.position + local offset
    hpBarTmpVec
      .set(this.root.position.x, this.root.position.y + this.hpBarBaseY, this.root.position.z)
      .applyMatrix4(cam.matrixWorldInverse);
    const depth = -hpBarTmpVec.z;
    if (depth <= 0.01) return;
    const halfHeight = (depth * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)) / cam.zoom;
    const ndcY = hpBarTmpVec.y / halfHeight;
    if (ndcY > HP_BAR_MAX_NDC_Y) {
      const push = (ndcY - HP_BAR_MAX_NDC_Y) * halfHeight;
      hpBarTmpUp.set(0, 1, 0).applyQuaternion(cam.quaternion).multiplyScalar(-push);
      this.hpBarGroup.position.add(hpBarTmpUp);
    }
  }

  private clearBody(): void {
    this.garrikAnimController = null;
    this.usingGarrikGlb = false;
    this.lyraRig = null;
    this.lyraAnimController = null;
    this.usingLyraGlb = false;
    this.vaelenRig = null;
    this.vaelenAnimController = null;
    this.usingVaelenGlb = false;
    this.mirellaRig = null;
    this.mirellaAnimController = null;
    this.usingMirellaGlb = false;
    this.bedpaniaRig = null;
    this.bedpaniaAnimController = null;
    this.usingBedpaniaGlb = false;
    this.sneaksworthRig = null;
    this.sneaksworthAnimController = null;
    this.usingSneaksworthGlb = false;
    this.barnabyRig = null;
    this.barnabyAnimController = null;
    this.usingBarnabyGlb = false;
    this.reginaldRig = null;
    this.reginaldAnimController = null;
    this.usingReginaldGlb = false;

    while (this.bodyGroup.children.length > 0) {
      this.bodyGroup.remove(this.bodyGroup.children[0]);
    }
    this.lowerBodyGroup.clear();
    this.upperBodyGroup.clear();
    this.leftLegPivot.clear();
    this.rightLegPivot.clear();
    this.lowerBodyGroup.rotation.set(0, 0, 0);
    this.upperBodyGroup.rotation.set(0, 0, 0);
    this.leftLegPivot.rotation.set(0, 0, 0);
    this.rightLegPivot.rotation.set(0, 0, 0);
    this.proceduralLocomotion.reset();
    while (this.weaponArm.children.length > 0) {
      this.weaponArm.remove(this.weaponArm.children[0]);
    }
    while (this.offhandArm.children.length > 0) {
      this.offhandArm.remove(this.offhandArm.children[0]);
    }
  }

  private tryMountGarrikGlb(): boolean {
    const assets = AssetManager.getInstance();
    if (!assets.isGarrikReady()) return false;

    const bundle = assets.createGarrikInstance();
    if (!bundle) return false;

    this.clearBody();
    this.bodyGroup.add(bundle.root);
    this.garrikAnimController = new AnimationController(bundle);
    this.usingGarrikGlb = true;
    return true;
  }

  private tryMountLyraGlb(): boolean {
    const assets = AssetManager.getInstance();
    if (!assets.isLyraReady()) return false;

    const bundle = assets.createLyraInstance();
    if (!bundle) return false;

    this.clearBody();
    this.bodyGroup.add(bundle.root);
    this.lyraRig = new LyraRig(bundle);
    this.lyraAnimController = new LyraAnimationController(bundle, this.lyraRig);
    this.usingLyraGlb = true;
    return true;
  }

  private tryMountVaelenGlb(): boolean {
    const assets = AssetManager.getInstance();
    if (!assets.isVaelenReady()) return false;

    const bundle = assets.createVaelenInstance();
    if (!bundle) return false;

    this.clearBody();
    this.bodyGroup.add(bundle.root);
    this.vaelenRig = new VaelenRig(bundle);
    this.vaelenAnimController = new VaelenAnimationController(bundle, this.vaelenRig);
    this.usingVaelenGlb = true;
    return true;
  }

  private tryMountMirellaGlb(): boolean {
    const assets = AssetManager.getInstance();
    if (!assets.isMirellaReady()) return false;

    const bundle = assets.createMirellaInstance();
    if (!bundle) return false;

    this.clearBody();
    this.bodyGroup.add(bundle.root);
    this.mirellaRig = new MirellaRig(bundle);
    this.mirellaAnimController = new MirellaAnimationController(bundle, this.mirellaRig);
    this.usingMirellaGlb = true;
    return true;
  }

  private tryMountBedpaniaGlb(): boolean {
    const assets = AssetManager.getInstance();
    if (!assets.isBedpaniaReady()) return false;

    const bundle = assets.createBedpaniaInstance();
    if (!bundle) return false;

    this.clearBody();
    this.bodyGroup.add(bundle.root);
    this.bedpaniaRig = new BedpaniaRig(bundle);
    this.bedpaniaAnimController = new BedpaniaAnimationController(bundle, this.bedpaniaRig);
    this.usingBedpaniaGlb = true;
    return true;
  }

  private tryMountSneaksworthGlb(): boolean {
    const assets = AssetManager.getInstance();
    if (!assets.isSneaksworthReady()) return false;
    const bundle = assets.createSneaksworthInstance();
    if (!bundle) return false;
    this.clearBody();
    this.bodyGroup.add(bundle.root);
    this.sneaksworthRig = new SneaksworthRig(bundle);
    this.sneaksworthAnimController = new SneaksworthAnimationController(bundle, this.sneaksworthRig);
    this.usingSneaksworthGlb = true;
    return true;
  }

  private tryMountBarnabyGlb(): boolean {
    const assets = AssetManager.getInstance();
    if (!assets.isBarnabyReady()) return false;
    const bundle = assets.createBarnabyInstance();
    if (!bundle) return false;
    this.clearBody();
    this.bodyGroup.add(bundle.root);
    this.barnabyRig = new BarnabyRig(bundle);
    this.barnabyAnimController = new BarnabyAnimationController(bundle, this.barnabyRig);
    this.usingBarnabyGlb = true;
    return true;
  }

  private tryMountReginaldGlb(): boolean {
    const assets = AssetManager.getInstance();
    if (!assets.isReginaldReady()) return false;
    const bundle = assets.createReginaldInstance();
    if (!bundle) return false;
    this.clearBody();
    this.bodyGroup.add(bundle.root);
    this.reginaldRig = new ReginaldRig(bundle);
    this.reginaldAnimController = new ReginaldAnimationController(bundle, this.reginaldRig);
    this.usingReginaldGlb = true;
    return true;
  }

  /**
   * Writes the world-space projectile muzzle position into `out`:
   * - Fungalina: shield-bow aiming notch (`muzzleAnchor`)
   * - Abuelo: `RightHand` bone-anchored spell muzzle
   * - Brrr-gitta: active bare-palm frost casting socket (`leftHandSocket` / `rightHandSocket`)
   */
  public getMuzzleWorldPosition(out: THREE.Vector3): boolean {
    if (this.lyraRig) {
      this.root.updateMatrixWorld(true);
      this.lyraRig.getMuzzleWorldPosition(out);
      return true;
    }
    if (this.vaelenRig) {
      this.root.updateMatrixWorld(true);
      this.vaelenRig.getHandWorldPosition('right', out);
      return true;
    }
    if (this.mirellaRig) {
      this.root.updateMatrixWorld(true);
      const side = this.mirellaAnimController?.getActiveCastHand() ?? 'right';
      this.mirellaRig.getHandWorldPosition(side, out);
      return true;
    }
    if (this.bedpaniaRig) {
      this.root.updateMatrixWorld(true);
      const side = this.bedpaniaAnimController?.getActiveCastHand() ?? 'right';
      this.bedpaniaRig.getHandWorldPosition(side, out);
      return true;
    }
    if (this.sneaksworthRig) {
      this.root.updateMatrixWorld(true);
      this.sneaksworthRig.getHandWorldPosition('right', out);
      return true;
    }
    if (this.barnabyRig) {
      this.root.updateMatrixWorld(true);
      this.barnabyRig.getHandWorldPosition('right', out);
      return true;
    }
    if (this.reginaldRig) {
      this.root.updateMatrixWorld(true);
      this.reginaldRig.getHandWorldPosition('right', out);
      return true;
    }
    return false;
  }

  private buildClassSilhouette(heroClass: HeroId): void {
    this.clearBody();
    this.currentClass = heroClass;

    if (heroClass === 'garrik') {
      if (this.tryMountGarrikGlb()) {
        return;
      }
      // Subscribe so the moment garrik.glb finishes streaming, swap seamlessly from placeholder to GLB!
      AssetManager.getInstance().onGarrikReady(() => {
        if (this.currentClass === 'garrik' && !this.usingGarrikGlb) {
          this.tryMountGarrikGlb();
        }
      });
    } else if (heroClass === 'lyra') {
      if (this.tryMountLyraGlb()) {
        return;
      }
      // Subscribe so the moment lyra.glb & shield_bow.glb finish streaming, swap seamlessly!
      AssetManager.getInstance().onLyraReady(() => {
        if (this.currentClass === 'lyra' && !this.usingLyraGlb) {
          this.tryMountLyraGlb();
        }
      });
    } else if (heroClass === 'vaelen') {
      if (this.tryMountVaelenGlb()) {
        return;
      }
      AssetManager.getInstance().onVaelenReady(() => {
        if (this.currentClass === 'vaelen' && !this.usingVaelenGlb) {
          this.tryMountVaelenGlb();
        }
      });
    } else if (heroClass === 'mirella') {
      if (this.tryMountMirellaGlb()) {
        return;
      }
      AssetManager.getInstance().onMirellaReady(() => {
        if (this.currentClass === 'mirella' && !this.usingMirellaGlb) {
          this.tryMountMirellaGlb();
        }
      });
    } else if (heroClass === 'bedpania') {
      if (this.tryMountBedpaniaGlb()) {
        return;
      }
      AssetManager.getInstance().onBedpaniaReady(() => {
        if (this.currentClass === 'bedpania' && !this.usingBedpaniaGlb) {
          this.tryMountBedpaniaGlb();
        }
      });
    } else if (heroClass === 'sneaksworth') {
      if (this.tryMountSneaksworthGlb()) {
        return;
      }
      AssetManager.getInstance().onSneaksworthReady(() => {
        if (this.currentClass === 'sneaksworth' && !this.usingSneaksworthGlb) {
          this.tryMountSneaksworthGlb();
        }
      });
    } else if (heroClass === 'barnaby') {
      if (this.tryMountBarnabyGlb()) {
        return;
      }
      AssetManager.getInstance().onBarnabyReady(() => {
        if (this.currentClass === 'barnaby' && !this.usingBarnabyGlb) {
          this.tryMountBarnabyGlb();
        }
      });
    } else if (heroClass === 'reginald') {
      if (this.tryMountReginaldGlb()) {
        return;
      }
      AssetManager.getInstance().onReginaldReady(() => {
        if (this.currentClass === 'reginald' && !this.usingReginaldGlb) {
          this.tryMountReginaldGlb();
        }
      });
    }

    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd9a982, roughness: 0.7 });
    const bronzeMat = new THREE.MeshStandardMaterial({
      color: 0xc89646,
      metalness: 0.65,
      roughness: 0.35,
    });
    const leatherMat = new THREE.MeshStandardMaterial({ color: 0x4a3221, roughness: 0.85 });

    // Split procedural hero silhouette into articulated lowerBody (legs + skirt twist) & upperBody (aim-tracking chest/head/arms)
    this.bodyGroup.add(this.lowerBodyGroup, this.upperBodyGroup);

    // Boots / Legs inside hip pivots so 8-way strafing & backpedaling stride cleanly
    const bootGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.55, 10);
    this.leftLegPivot.position.set(0.2, 0.52, 0);
    const leftBoot = new THREE.Mesh(bootGeo, leatherMat);
    leftBoot.position.set(0, -0.24, 0);
    leftBoot.castShadow = true;
    this.leftLegPivot.add(leftBoot);

    this.rightLegPivot.position.set(-0.2, 0.52, 0);
    const rightBoot = new THREE.Mesh(bootGeo, leatherMat);
    rightBoot.position.set(0, -0.24, 0);
    rightBoot.castShadow = true;
    this.rightLegPivot.add(rightBoot);

    this.lowerBodyGroup.add(this.leftLegPivot, this.rightLegPivot);

    this.weaponArm.position.set(0.48, 1.15, 0);
    this.offhandArm.position.set(-0.48, 1.15, 0);
    this.upperBodyGroup.add(this.weaponArm, this.offhandArm);

    if (heroClass === 'garrik') {
      // Bare-chested "Unburdened" placeholder while garrik.glb finishes streaming
      const mithrilMat = new THREE.MeshStandardMaterial({
        color: 0xcfd8e3,
        metalness: 0.88,
        roughness: 0.25,
      });
      const beardMat = new THREE.MeshStandardMaterial({ color: 0x9e3b1b, roughness: 0.85 });

      // Bare unarmored muscular torso
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.38, 0.9, 12), skinMat);
      torso.position.y = 0.98;
      torso.castShadow = true;
      this.upperBodyGroup.add(torso);

      // Oversized Mithril Arm Gauntlets & Pauldrons
      const pauldronGeo = new THREE.SphereGeometry(0.32, 12, 10);
      const leftPauldron = new THREE.Mesh(pauldronGeo, mithrilMat);
      leftPauldron.position.set(-0.56, 1.32, 0);
      const rightPauldron = new THREE.Mesh(pauldronGeo, mithrilMat);
      rightPauldron.position.set(0.56, 1.32, 0);
      this.upperBodyGroup.add(leftPauldron, rightPauldron);

      // Head & Braided Ironbeard
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 12), skinMat);
      head.position.y = 1.66;
      const beard = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.52, 8), beardMat);
      beard.position.set(0, 1.4, 0.22);
      beard.rotation.x = Math.PI;
      this.upperBodyGroup.add(head, beard);

      // Chunky Warhammer in right hand (no shield!)
      const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.45, 8), leatherMat);
      haft.rotation.x = Math.PI / 2;
      haft.position.set(0.08, -0.05, 0.55);
      const hammerHead = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.42, 0.72), mithrilMat);
      hammerHead.position.set(0.08, -0.05, 1.25);
      hammerHead.castShadow = true;
      this.weaponArm.add(haft, hammerHead);
    } else if (heroClass === 'lyra') {
      const cloakMat = new THREE.MeshStandardMaterial({ color: 0x325e37, roughness: 0.82 });
      const tunicMat = new THREE.MeshStandardMaterial({ color: 0x5c4328, roughness: 0.8 });
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x805327, roughness: 0.65 });

      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.3, 0.88, 12), tunicMat);
      torso.position.y = 0.96;
      torso.castShadow = true;
      this.upperBodyGroup.add(torso);

      const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.52, 1.18, 10, 1, true), cloakMat);
      cloak.position.set(0, 0.95, -0.1);
      this.upperBodyGroup.add(cloak);

      const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.65, 10), leatherMat);
      quiver.position.set(0.16, 1.15, -0.34);
      quiver.rotation.z = -0.25;
      this.upperBodyGroup.add(quiver);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), skinMat);
      head.position.y = 1.62;
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.29, 0.45, 10), cloakMat);
      hood.position.set(0, 1.82, -0.04);
      hood.rotation.x = -0.2;
      this.upperBodyGroup.add(head, hood);

      const bowArc = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.038, 8, 20, Math.PI * 0.85),
        woodMat
      );
      bowArc.rotation.y = Math.PI / 2;
      bowArc.rotation.x = -Math.PI * 0.42;
      bowArc.position.set(-0.22, -0.05, 0.38);
      this.offhandArm.add(bowArc);

      const arrowShaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.018, 0.85, 6),
        bronzeMat
      );
      arrowShaft.rotation.x = Math.PI / 2;
      arrowShaft.position.set(-0.22, -0.05, 0.45);
      this.weaponArm.add(arrowShaft);
    } else if (heroClass === 'vaelen') {
      const robeMat = new THREE.MeshStandardMaterial({ color: 0x451a14, roughness: 0.78 });
      const mantleMat = new THREE.MeshStandardMaterial({ color: 0xb43c18, roughness: 0.68 });
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x3b2313, roughness: 0.8 });
      const orbMat = new THREE.MeshStandardMaterial({
        color: 0xff9f1c,
        emissive: 0xf97316,
        emissiveIntensity: 1.7,
        roughness: 0.2,
      });

      const robeSkirt = new THREE.Mesh(new THREE.ConeGeometry(0.54, 1.38, 14), robeMat);
      robeSkirt.position.y = 0.72;
      robeSkirt.castShadow = true;
      this.lowerBodyGroup.add(robeSkirt);

      const mantle = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.38, 12), mantleMat);
      mantle.position.y = 1.24;
      this.upperBodyGroup.add(mantle);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), skinMat);
      head.position.y = 1.62;
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.04, 16), robeMat);
      brim.position.y = 1.78;
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.62, 12), mantleMat);
      cone.position.set(0, 2.08, -0.05);
      cone.rotation.x = -0.15;
      this.upperBodyGroup.add(head, brim, cone);

      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.035, 1.85, 8), woodMat);
      staff.position.set(0.05, 0.15, 0.34);
      staff.rotation.x = 0.18;
      const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), orbMat);
      crown.position.set(0.05, 1.08, 0.5);
      this.weaponArm.add(staff, crown);
    } else {
      const robeMat = new THREE.MeshStandardMaterial({ color: 0x1b2e4b, roughness: 0.74 });
      const mantleMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.6 });
      const staffMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        metalness: 0.65,
        roughness: 0.3,
      });
      const iceMat = new THREE.MeshStandardMaterial({
        color: 0x7dd3fc,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.8,
        roughness: 0.15,
      });

      const robeSkirt = new THREE.Mesh(new THREE.ConeGeometry(0.52, 1.38, 14), robeMat);
      robeSkirt.position.y = 0.72;
      robeSkirt.castShadow = true;
      this.lowerBodyGroup.add(robeSkirt);

      const mantle = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.46, 0.38, 12), mantleMat);
      mantle.position.y = 1.24;
      this.upperBodyGroup.add(mantle);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), skinMat);
      head.position.y = 1.62;
      const tiara = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.48, 8), iceMat);
      tiara.position.set(0, 1.92, -0.02);
      this.upperBodyGroup.add(head, tiara);

      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.032, 1.88, 8), staffMat);
      staff.position.set(0.05, 0.15, 0.34);
      staff.rotation.x = 0.18;
      const prism = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), iceMat);
      prism.position.set(0.05, 1.1, 0.5);
      this.weaponArm.add(staff, prism);
    }
  }

  private createNameplate(
    name: string,
    heroClass: HeroId,
    level: number,
    team: PlayerState['team'],
    isLocal: boolean
  ): THREE.Sprite {
    if (typeof document === 'undefined') {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ transparent: true, depthWrite: false })
      );
      sprite.scale.set(2.55, 0.62, 1);
      return sprite;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 272;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = 'rgba(18, 14, 12, 0.85)';
    ctx.strokeStyle = team === 'crimson' ? '#D93829' : '#2B7CE9';
    ctx.lineWidth = isLocal ? 4 : 2.5;
    ctx.beginPath();
    ctx.roundRect(6, 6, 260, 52, 8);
    ctx.fill();
    ctx.stroke();

    ctx.font = 'bold 19px Georgia, serif';
    ctx.fillStyle = isLocal ? '#ffe6b3' : '#efe3c8';
    ctx.textAlign = 'center';
    ctx.fillText(`Lv.${level} ${name}`, 136, 28);

    const meta = HERO_ROSTER[heroClass] || HERO_ROSTER.garrik;
    ctx.font = 'italic 13px Georgia, serif';
    ctx.fillStyle = meta.accentColor;
    ctx.fillText(
      `${team === 'crimson' ? 'CRIMSON' : 'COBALT'} • ${meta.shortName}`,
      136,
      48
    );

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(2.65, 0.62, 1);
    return sprite;
  }

  private getNameplateY(heroClass: HeroId): number {
    return getHeroNameplateY(heroClass);
  }

  /**
   * @param camera optional: billboards the HP bar and keeps it inside the top of the view
   * @param localTeam optional: the local player's team, so the HP bar can colour allies vs enemies
   */
  public syncFromState(
    player: PlayerState,
    isLocal: boolean,
    dt: number,
    camera?: THREE.Camera,
    localTeam?: PlayerState['team'] | null
  ): void {
    const nextTeam = player.team || 'crimson';
    if (
      player.heroClass !== this.currentClass ||
      player.name !== this.currentName ||
      player.level !== this.currentLevel ||
      nextTeam !== this.currentTeam
    ) {
      if (player.heroClass !== this.currentClass) {
        this.buildClassSilhouette(player.heroClass);
      }
      this.currentTeam = nextTeam;
      this.teamRingMat.color.setHex(nextTeam === 'crimson' ? 0xd93829 : 0x2b7ce9);
      this.root.remove(this.nameplateSprite);
      const oldNameplateMat = this.nameplateSprite.material;
      oldNameplateMat.map?.dispose();
      oldNameplateMat.dispose();
      this.nameplateSprite = this.createNameplate(
        player.name,
        player.heroClass,
        player.level,
        nextTeam,
        isLocal
      );
      this.nameplateSprite.position.set(0, this.getNameplateY(player.heroClass), 0);
      this.bountyGroup.position.y = this.getNameplateY(player.heroClass) + 0.58;
      this.boardingPassGroup.children[0].position.y = this.getNameplateY(player.heroClass) + 0.95;
      this.hpBarBaseY = this.getHpBarY(player.heroClass);
      this.root.add(this.nameplateSprite);
      this.currentName = player.name;
      this.currentLevel = player.level;
    }

    const alive = player.respawnTimer <= 0 && !player.extracted;
    updateViewerContext(player, isLocal, localTeam);
    this.teamRingMesh.visible = alive;
    this.teamRingMat.opacity = isLocal ? 0.92 : 0.68;

    this.bountyGroup.visible = alive && Boolean(player.hasBounty);
    if (this.bountyGroup.visible) {
      this.bountyGroup.rotation.y += dt * 2.4;
    }

    this.boardingPassGroup.visible = alive && Boolean(player.hasBoardingPass);
    if (this.boardingPassGroup.visible) {
      this.boardingPassGroup.children[0].rotation.y += dt * 3.0;
    }

    // Invincible Frozen Stasis Dome when player is placing a tile
    this.stasisGroup.visible = Boolean(player.isPlacingTile);
    if (player.isPlacingTile) {
      this.stasisGroup.rotation.y += dt * 1.4;
      this.stasisHalo.rotation.z -= dt * 2.2;
    }

    // Mithril Shimmer / Bandage Shield / Emergency Ward halo under hero
    const hasWardImmortal = (player.wardImmortalTimer ?? 0) > 0;
    const hasBandageShield = (player.shieldHp ?? 0) > 0;
    const hasAura =
      player.armorStacks > 0 || player.activeBuffs.shield > 0 || hasBandageShield || hasWardImmortal;
    this.armorAuraRing.visible = hasAura;
    if (hasAura) {
      const intensity = hasWardImmortal
        ? 0.92
        : hasBandageShield
          ? 0.72
          : Math.max(0.25, player.armorStacks * 0.16);
      this.armorAuraMat.opacity = Math.min(0.92, intensity);
      this.armorAuraMat.color.setHex(
        hasWardImmortal
          ? 0xfef08a
          : hasBandageShield
            ? 0x99f6e4
            : player.armorStacks >= 4
              ? 0xfbbf24
              : 0x7dd3fc
      );
    }

    this.shieldBandageGroup.visible = alive && hasBandageShield;
    if (this.shieldBandageGroup.visible) {
      this.shieldBandageGroup.rotation.y += dt * 2.1;
    }

    this.syncCapstoneEvolution(player, alive, dt);

    if (isLocal) {
      // Local hero position is driven by client-side prediction + smooth <=80ms reconciliation.
      this.root.position.x = player.x;
      this.root.position.z = player.z;
    } else {
      const lerpFactor = Math.min(1, dt * 16);
      this.root.position.x += (player.x - this.root.position.x) * lerpFactor;
      this.root.position.z += (player.z - this.root.position.z) * lerpFactor;
    }
    this.bodyGroup.rotation.y = player.aimAngle;

    this.updateHpBar(player, isLocal, dt, camera, localTeam);

    if (this.garrikAnimController) {
      this.garrikSyncInput.animState = player.animState;
      this.garrikSyncInput.vx = player.vx;
      this.garrikSyncInput.vz = player.vz;
      this.garrikSyncInput.hp = player.hp;
      this.garrikSyncInput.respawnTimer = player.respawnTimer;
      this.garrikSyncInput.armorStacks = player.armorStacks;
      this.garrikSyncInput.aimAngle = player.aimAngle;
      this.garrikAnimController.update(dt, this.garrikSyncInput);
      return;
    }

    if (this.lyraAnimController) {
      this.lyraSyncInput.animState = player.animState;
      this.lyraSyncInput.vx = player.vx;
      this.lyraSyncInput.vz = player.vz;
      this.lyraSyncInput.hp = player.hp;
      this.lyraSyncInput.respawnTimer = player.respawnTimer;
      this.lyraSyncInput.aimAngle = player.aimAngle;
      this.lyraAnimController.update(dt, this.lyraSyncInput);
      return;
    }

    if (this.vaelenAnimController) {
      this.vaelenSyncInput.animState = player.animState;
      this.vaelenSyncInput.vx = player.vx;
      this.vaelenSyncInput.vz = player.vz;
      this.vaelenSyncInput.hp = player.hp;
      this.vaelenSyncInput.respawnTimer = player.respawnTimer;
      this.vaelenSyncInput.selfBurnStacks = player.selfBurnStacks ?? 0;
      this.vaelenSyncInput.rehealTimer = player.rehealTimer ?? 0;
      this.vaelenSyncInput.aimAngle = player.aimAngle;
      this.vaelenAnimController.update(dt, this.vaelenSyncInput);
      return;
    }

    if (this.mirellaAnimController) {
      this.mirellaSyncInput.animState = player.animState;
      this.mirellaSyncInput.vx = player.vx;
      this.mirellaSyncInput.vz = player.vz;
      this.mirellaSyncInput.hp = player.hp;
      this.mirellaSyncInput.respawnTimer = player.respawnTimer;
      this.mirellaSyncInput.selfChillTimer = player.selfChillTimer ?? 0;
      this.mirellaSyncInput.chilledTimer = player.activeBuffs.chilled;
      this.mirellaSyncInput.selfChillActive =
        player.animState === 'self_chill' ||
        (player.selfChillTimer ?? 0) > 0 ||
        player.activeBuffs.chilled > 0;
      this.mirellaSyncInput.aimAngle = player.aimAngle;
      this.mirellaAnimController.update(dt, this.mirellaSyncInput);
      return;
    }

    if (this.bedpaniaAnimController) {
      this.bedpaniaSyncInput.animState = player.animState;
      this.bedpaniaSyncInput.vx = player.vx;
      this.bedpaniaSyncInput.vz = player.vz;
      this.bedpaniaSyncInput.hp = player.hp;
      this.bedpaniaSyncInput.respawnTimer = player.respawnTimer;
      this.bedpaniaSyncInput.hiccupStacks = player.hiccupStacks ?? 0;
      this.bedpaniaSyncInput.rootTimer = player.rootTimer ?? 0;
      this.bedpaniaSyncInput.aimAngle = player.aimAngle;
      this.bedpaniaAnimController.update(dt, this.bedpaniaSyncInput);
      return;
    }

    if (this.sneaksworthAnimController) {
      this.sneaksworthSyncInput.animState = player.animState;
      this.sneaksworthSyncInput.vx = player.vx;
      this.sneaksworthSyncInput.vz = player.vz;
      this.sneaksworthSyncInput.hp = player.hp;
      this.sneaksworthSyncInput.respawnTimer = player.respawnTimer;
      this.sneaksworthSyncInput.stealthTimer = player.stealthTimer ?? 0;
      this.sneaksworthSyncInput.bootJingleTimer = player.bootJingleTimer ?? 0;
      this.sneaksworthSyncInput.aimAngle = player.aimAngle;
      this.sneaksworthAnimController.update(dt, this.sneaksworthSyncInput);
      return;
    }

    if (this.barnabyAnimController) {
      this.barnabySyncInput.animState = player.animState;
      this.barnabySyncInput.vx = player.vx;
      this.barnabySyncInput.vz = player.vz;
      this.barnabySyncInput.hp = player.hp;
      this.barnabySyncInput.respawnTimer = player.respawnTimer;
      this.barnabySyncInput.internStacks = player.internStacks ?? 1;
      this.barnabySyncInput.auditStrikeTimer = player.auditStrikeTimer ?? 0;
      this.barnabySyncInput.aimAngle = player.aimAngle;
      this.barnabyAnimController.update(dt, this.barnabySyncInput);
      return;
    }

    if (this.reginaldAnimController) {
      this.reginaldSyncInput.animState = player.animState;
      this.reginaldSyncInput.vx = player.vx;
      this.reginaldSyncInput.vz = player.vz;
      this.reginaldSyncInput.hp = player.hp;
      this.reginaldSyncInput.respawnTimer = player.respawnTimer;
      this.reginaldSyncInput.hoardStacks = player.hoardStacks ?? 0;
      this.reginaldSyncInput.aimAngle = player.aimAngle;
      this.reginaldAnimController.update(dt, this.reginaldSyncInput);
      return;
    }

    // Procedural 8-way animation for Abuelo, Brrr-gitta (and Barney/Fungalina fallback placeholders)
    const isRunning = player.animState === 'run';
    this.proceduralLocomotion.update(dt, player.vx, player.vz, player.aimAngle, isRunning);

    if (isRunning) {
      const phase = this.proceduralLocomotion.stridePhase;
      const sinP = Math.sin(phase);
      const cosP = Math.cos(phase);
      const absF = Math.abs(this.proceduralLocomotion.forward);
      const absR = Math.abs(this.proceduralLocomotion.right);

      this.bodyGroup.position.y = Math.abs(sinP) * 0.11;
      this.lowerBodyGroup.rotation.y = this.proceduralLocomotion.hipYaw;
      this.upperBodyGroup.rotation.y = -this.proceduralLocomotion.hipYaw * 0.88;
      this.upperBodyGroup.rotation.x = this.proceduralLocomotion.leanPitch * 0.72;
      this.upperBodyGroup.rotation.z = this.proceduralLocomotion.leanRoll * 0.72;

      this.leftLegPivot.rotation.x = sinP * (0.28 + 0.45 * absF);
      this.leftLegPivot.rotation.z = cosP * (0.36 * absR);
      this.rightLegPivot.rotation.x = -sinP * (0.28 + 0.45 * absF);
      this.rightLegPivot.rotation.z = -cosP * (0.36 * absR);

      this.weaponArm.rotation.x = sinP * (0.18 + 0.22 * absF);
      this.offhandArm.rotation.x = -sinP * (0.16 + 0.16 * absF);
    } else {
      const damp = Math.exp(-dt * 14);
      this.bodyGroup.position.y *= damp;
      this.lowerBodyGroup.rotation.y *= damp;
      this.upperBodyGroup.rotation.y *= damp;
      this.upperBodyGroup.rotation.x *= damp;
      this.upperBodyGroup.rotation.z *= damp;
      this.leftLegPivot.rotation.x *= damp;
      this.leftLegPivot.rotation.z *= damp;
      this.rightLegPivot.rotation.x *= damp;
      this.rightLegPivot.rotation.z *= damp;
      this.weaponArm.rotation.x *= damp;
      this.offhandArm.rotation.x *= damp;
    }

    if (
      player.animState === 'attack' ||
      player.animState === 'attack_light' ||
      player.animState === 'attack_heavy' ||
      player.animState === 'cast' ||
      player.animState === 'skill_slam'
    ) {
      this.attackPhase += dt * 18;
      this.weaponArm.rotation.x = -Math.sin(this.attackPhase) * 0.85;
    }
  }

  private syncCapstoneEvolution(player: PlayerState, alive: boolean, dt: number): void {
    const nodes = player.skillNodes ?? [];
    const hasA = nodes.includes(`${player.heroClass}_A6k`);
    const hasB = nodes.includes(`${player.heroClass}_B6k`);
    if (!alive || (!hasA && !hasB)) {
      this.capstoneAuraGroup.visible = false;
      return;
    }
    const nextKey = `${player.heroClass}:${hasA ? 'A' : ''}${hasB ? 'B' : ''}`;
    if (nextKey !== this.capstoneKey) {
      this.capstoneKey = nextKey;
      while (this.capstoneAuraGroup.children.length > 0) {
        const child = this.capstoneAuraGroup.children[0];
        this.capstoneAuraGroup.remove(child);
        child.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.geometry?.dispose();
          const m = mesh.material;
          if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
          else m?.dispose();
        });
      }

      const PATH_A_COLORS: Record<HeroId, number> = {
        garrik: 0xf97316,
        lyra: 0x22c55e,
        vaelen: 0xf97316,
        mirella: 0x38bdf8,
        bedpania: 0xfde047,
        sneaksworth: 0xe11d48,
        barnaby: 0xfb7185,
        reginald: 0xfacc15,
      };
      const PATH_B_COLORS: Record<HeroId, number> = {
        garrik: 0xfbbf24,
        lyra: 0xfacc15,
        vaelen: 0xfbbf24,
        mirella: 0xa5f3fc,
        bedpania: 0x34d399,
        sneaksworth: 0xf59e0b,
        barnaby: 0x38bdf8,
        reginald: 0xd97706,
      };

      const buildOrbitingCrest = (colorHex: number, radius: number, count: number, y: number) => {
        const ringGeo = new THREE.RingGeometry(radius - 0.05, radius + 0.05, 32);
        ringGeo.rotateX(-Math.PI / 2);
        const ring = new THREE.Mesh(
          ringGeo,
          new THREE.MeshBasicMaterial({
            color: colorHex,
            transparent: true,
            opacity: 0.7,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        ring.position.y = 0.06;
        this.capstoneAuraGroup.add(ring);

        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2;
          const gem = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.11, 0),
            new THREE.MeshStandardMaterial({
              color: colorHex,
              emissive: colorHex,
              emissiveIntensity: 1.8,
              metalness: 0.5,
              roughness: 0.2,
            })
          );
          gem.position.set(Math.cos(ang) * radius, y, Math.sin(ang) * radius);
          this.capstoneAuraGroup.add(gem);
        }
      };

      if (hasA) buildOrbitingCrest(PATH_A_COLORS[player.heroClass], 1.18, 3, 1.35);
      if (hasB) buildOrbitingCrest(PATH_B_COLORS[player.heroClass], 1.28, 3, 1.05);
    }

    this.capstoneAuraGroup.visible = true;
    this.capstoneAuraGroup.rotation.y += dt * 1.35;
  }

  public dispose(): void {
    const nameplateMat = this.nameplateSprite.material;
    nameplateMat.map?.dispose();
    nameplateMat.dispose();

    // Dispose per-hero indicator groups/meshes (geometries + materials are unique per HeroMesh).
    const ownGroups: THREE.Object3D[] = [
      this.teamRingMesh,
      this.bountyGroup,
      this.boardingPassGroup,
      this.armorAuraRing,
      this.shieldBandageGroup,
      this.capstoneAuraGroup,
      this.stasisGroup,
    ];
    const usingGlb =
      this.usingGarrikGlb ||
      this.usingLyraGlb ||
      this.usingVaelenGlb ||
      this.usingMirellaGlb ||
      this.usingBedpaniaGlb ||
      this.usingSneaksworthGlb ||
      this.usingBarnabyGlb ||
      this.usingReginaldGlb;
    if (!usingGlb) {
      // Procedural fallback body owns its geometries/materials; GLB clones share AssetManager geometries/textures.
      ownGroups.push(this.bodyGroup);
    }

    for (const group of ownGroups) {
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry?.dispose();
        const mat = mesh.material;
        if (Array.isArray(mat)) {
          for (const m of mat) m.dispose();
        } else {
          mat?.dispose();
        }
      });
    }

    // HP bar uses shared hpBarUnitPlane geometry, shared hpBarTickMaterial, and shared statusIconTextures.
    const hpBarOwnMeshes: THREE.Mesh[] = [
      this.hpBarEdge,
      this.hpBarFrame,
      this.hpBarBg,
      this.hpBarChip,
      this.hpBarFill,
      this.hpBarShield,
    ];
    for (const mesh of hpBarOwnMeshes) {
      const mat = mesh.material;
      if (Array.isArray(mat)) {
        for (const m of mat) m.dispose();
      } else {
        mat?.dispose();
      }
    }
    this.hiccupPipGroup.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material;
      if (Array.isArray(mat)) {
        for (const m of mat) m.dispose();
      } else {
        mat?.dispose();
      }
    });
    this.hoardPipGroup.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material;
      if (Array.isArray(mat)) {
        for (const m of mat) m.dispose();
      } else {
        mat?.dispose();
      }
    });
    this.hpBarStatusMat.dispose();
  }
}
