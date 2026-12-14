import * as THREE from 'three';
import {
  DeckThemeId,
  EnemyState,
  GroundTelegraphState,
  MatchActPhase,
  MatchState,
  OpenExitSlot,
  PendingTileDraftOption,
  PlayerState,
  TILE_WORLD_SIZE,
  TileData,
  TileFeatureState,
  WorldSnapshot,
  cardCanAttachToSlot,
  countSlotConnections,
} from '../../../shared/protocol';
import type { WorldBossId } from '../../../shared/worldBosses';
import { isKnownDeckId } from '../../../shared/themedDecks';
import { setMatchDeckId } from '../art/GroundSurfaces';
import {
  BoardingPassPickupMesh,
  EnemyMesh,
  FrontierGhostMesh,
  GroundTelegraphMesh,
  HoveredTilePreviewMesh,
  LocalAimTelegraphMesh,
  LootMesh,
  ObjectiveMesh,
  ProjectileMesh,
  ResourceNodeMesh,
  ShrineHazardMesh,
  SpawnerMesh,
  TeamBannerMesh,
} from '../entities/DungeonEntities';
import { HeroMesh } from '../entities/HeroMesh';
import type { AimPreviewSlot } from '../entities/HeroAimPreview';
import {
  TargetHoverHighlighter,
  pickHoveredWorldTarget,
} from '../entities/TargetHoverHighlighter';
import { MAX_CAMERA_CURSOR_LEAD, computeBoundedCursorLead } from './cameraCursorLead';
import { AssetManager } from '../three/AssetManager';
import { EarthquakeShockwaveFX } from '../three/ShockwaveFX';
import {
  FrostNovaShockwaveFX,
  FrostShatterBurstFX,
  type TransientFrostFX,
} from '../three/FrostVfx';
import {
  CinderLashFX,
  MoltenFissureFX,
  SuperheatedNovaFX,
} from '../three/BossVfx_Balgorath';
import {
  BrinemantleBrinyMistBurstFX,
  BrinemantleKelpTendrilSurgeFX,
  BrinemantleScepterCleaveArcFX,
  BrinemantleTidalRingFX,
} from '../three/BossVfx_Brinemantle';
import {
  GlacialSquallVortexFX,
  HarpoonStaggerShatterFX,
  SkaldVyrFrostBreathFX,
} from '../three/BossVfx_SkaldVyr';
import { NeighborMap } from './EdgeBlendingSolver';
import { FogAndEdgeBlendingRenderer } from './FogAndEdgeBlendingRenderer';
import { AnimatedTileProps, FountainTileBuilder } from './FountainTileBuilder';
import { MistFogSystem } from './MistFogSystem';
import { SetPieces } from './SetPieces';
import { WorldProps } from './WorldProps';

/** Live 3D placement state pushed from the placement HUD each frame (null = not placing). */
export interface PlacementSceneContext {
  option: PendingTileDraftOption | undefined;
  rotation: number;
  openExits: OpenExitSlot[];
  canAct: boolean;
  /** Keyboard/gamepad-selected slot key "gx,gz" (mouse hover takes priority) */
  selectedSlotKey: string | null;
}

const BOSS_CAST_TELEGRAPH_KINDS: ReadonlySet<GroundTelegraphState['kind']> = new Set([
  'boss_molten_fissure',
  'boss_cinder_lash',
  'boss_superheated_nova',
  'boss_glacial_spire',
  'boss_frost_breath',
  'boss_gale_buffet',
  'tidal_edict',
  'drowned_grasp',
  'gilded_tithe',
]);

interface TransientBossVfx {
  readonly root: THREE.Object3D;
  update(dt: number): boolean;
  dispose(): void;
}

const slotKeyOf = (s: { gridX: number; gridZ: number }): string => `${s.gridX},${s.gridZ}`;

// ---- Tunables: world lighting -----------------------------------------------------------------
/** A destroyed monster camp takes this long to sink into the ground, and sinks this deep. */
/** Colour of the ring shown under your hero while Glowcap Brush is hiding you. */
const STEALTH_CUE_COLOR = 0x67e8f9;
const CAMP_CRUMBLE_SEC = 0.7;
const CAMP_CRUMBLE_DEPTH = 3.6;
const FOW_FADE_OUT_SEC = 0.25;
const WEATHER_PARTICLE_COUNT = 160;
const WEATHER_VOLUME_HALF_XZ = 36;
const WEATHER_VOLUME_HEIGHT = 16;
const BASE_CAMERA_FOV = 44;

const FOCAL_LANDMARK_LIGHT_COLORS: Record<DeckThemeId, number> = {
  emerald_weald: 0xffe08a,
  ironpeak_delve: 0xff8b3d,
  frostpeak_spire: 0x93d5ff,
  sunken_empire: 0x6ee7c8,
};
const FOCAL_LANDMARK_LIGHT_BASE_INTENSITY = 2.4;

export interface EnemyRemovalCheck {
  id: string;
  fowActive: boolean;
  deadEnemyIds?: readonly string[];
  lastX: number;
  lastZ: number;
  lastHp: number;
  isVisible: (x: number, z: number) => boolean;
}

/**
 * Distinguishes true enemy death (play topple + death animation) from FoW/brush exit
 * (rapid scale/fade-out with zero death SFX or topple).
 */
export function shouldPlayEnemyDeath(check: EnemyRemovalCheck): boolean {
  if (!check.fowActive) return true;
  if (check.deadEnemyIds?.includes(check.id)) return true;
  return check.lastHp <= 0 && check.isVisible(check.lastX, check.lastZ);
}

export interface SpawnerRemovalCheck {
  fowActive: boolean;
  x: number;
  z: number;
  isVisible: (x: number, z: number) => boolean;
}

/**
 * Only play the camp crumble animation when a spawner is destroyed in active vision
 * (or when FoW is inactive); spawners exiting FoW disappear cleanly.
 */
export function shouldPlaySpawnerCrumble(check: SpawnerRemovalCheck): boolean {
  if (!check.fowActive) return true;
  return check.isVisible(check.x, check.z);
}

export type PhaseTransitionCueKind = 'drawbridge_drop' | 'collapse_ignition';

export interface PhaseTransitionVisualState {
  actPhase: MatchActPhase;
  activeCue: PhaseTransitionCueKind | null;
  cueTimer: number;
  cueDuration: number;
  /** 0..1 normalized pulse envelope (smooth rise, quadratic decay). */
  cuePulse: number;
  /** Multiplier applied to key directional light intensity. */
  keyIntensityMult: number;
  /** Additive intensity boost applied to rim light. */
  rimIntensityAdd: number;
  /** Hex tint blended subtly into rim light during/after transition (null = deck default). */
  rimTintHex: number | null;
  /** 0..1 blend weight for rimTintHex. */
  rimTintMix: number;
  /** Multiplier applied to scene fog density. */
  fogDensityMult: number;
  /** Motion-safe camera trauma amplitude (0 when reduced-motion is preferred). */
  cameraTrauma: number;
  /** Motion-safe FOV pulse in degrees (0 when reduced-motion is preferred). */
  fovPulseDeg: number;
  /** True when reduced-motion preference suppressed camera shake/FOV pulse. */
  reducedMotion: boolean;
  /** Number of Act 1->2 drawbridge drop cues fired this match. */
  drawbridgeCueCount: number;
  /** Number of Act 2->3 collapse ignition cues fired this match. */
  collapseCueCount: number;
}

export function isReducedMotionPreferred(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Tracks Act 1->2 Drawbridge drop and Act 2->3 Collapse ignition transitions,
 * producing non-blocking, motion-safe lighting + camera trauma/pulse cues.
 */
export class PhaseTransitionController {
  private initialized = false;
  private lastActPhase: MatchActPhase = 'ACT1_LAND_GRAB';
  private lastDrawbridgeLowered = false;
  private lastCollapseIgnited = false;
  private activeCue: PhaseTransitionCueKind | null = null;
  private cueTimer = 0;
  private cueDuration = 0;
  private traumaTimer = 0;
  private traumaDuration = 0;
  private drawbridgeCueCount = 0;
  private collapseCueCount = 0;
  public readonly reducedMotion: boolean;

  constructor(reducedMotion = isReducedMotionPreferred()) {
    this.reducedMotion = reducedMotion;
  }

  public trigger(kind: PhaseTransitionCueKind): void {
    this.activeCue = kind;
    if (kind === 'drawbridge_drop') {
      this.cueDuration = 1.6;
      this.cueTimer = 1.6;
      this.traumaDuration = 0.65;
      this.traumaTimer = this.reducedMotion ? 0 : 0.65;
      this.drawbridgeCueCount += 1;
    } else {
      this.cueDuration = 2.0;
      this.cueTimer = 2.0;
      this.traumaDuration = 0.8;
      this.traumaTimer = this.reducedMotion ? 0 : 0.8;
      this.collapseCueCount += 1;
    }
  }

  public sync(
    matchState: MatchState | undefined,
    tiles: readonly TileData[] | undefined,
    dt: number
  ): PhaseTransitionVisualState {
    if (matchState) {
      const act = matchState.phase;
      const drawbridgeLowered =
        Boolean(matchState.spineGates?.drawbridgeLowered) ||
        act === 'ACT2_TURF_WAR' ||
        act === 'ACT3_EXTRACTION';
      const collapseIgnited =
        act === 'ACT3_EXTRACTION' ||
        Boolean(matchState.earlyCrucibleIgnited) ||
        Boolean(tiles?.some((t) => t.collapseState === 'warning' || t.collapseState === 'collapsed'));

      if (!this.initialized) {
        this.initialized = true;
        this.lastActPhase = act;
        this.lastDrawbridgeLowered = drawbridgeLowered;
        this.lastCollapseIgnited = collapseIgnited;
      } else {
        // Clean reset if a new match starts on the same scene instance
        if (act === 'ACT1_LAND_GRAB' && this.lastActPhase !== 'ACT1_LAND_GRAB' && !drawbridgeLowered && !collapseIgnited) {
          this.activeCue = null;
          this.cueTimer = 0;
          this.traumaTimer = 0;
          this.lastDrawbridgeLowered = false;
          this.lastCollapseIgnited = false;
        }
        if (!this.lastDrawbridgeLowered && drawbridgeLowered) {
          this.trigger('drawbridge_drop');
        }
        if (!this.lastCollapseIgnited && collapseIgnited) {
          this.trigger('collapse_ignition');
        }
        this.lastActPhase = act;
        this.lastDrawbridgeLowered = drawbridgeLowered;
        this.lastCollapseIgnited = collapseIgnited;
      }
    }

    const safeDt = Math.max(0, dt);
    if (this.cueTimer > 0) {
      this.cueTimer = Math.max(0, this.cueTimer - safeDt);
      if (this.cueTimer === 0) this.activeCue = null;
    }
    if (this.traumaTimer > 0) {
      this.traumaTimer = Math.max(0, this.traumaTimer - safeDt);
    }

    return this.getState();
  }

  public getState(): PhaseTransitionVisualState {
    let cuePulse = 0;
    if (this.cueTimer > 0 && this.cueDuration > 0) {
      const remaining = this.cueTimer / this.cueDuration;
      const progress = 1 - remaining;
      const rise = Math.min(1, progress / 0.14);
      cuePulse = rise * remaining * remaining;
    }

    let keyIntensityMult = 1;
    let rimIntensityAdd = 0;
    let rimTintHex: number | null = null;
    let rimTintMix = 0;
    let fogDensityMult = 1;

    if (this.lastCollapseIgnited || this.lastActPhase === 'ACT3_EXTRACTION') {
      const pulse = this.activeCue === 'collapse_ignition' ? cuePulse : 0;
      keyIntensityMult = 0.95 + pulse * 0.18;
      rimIntensityAdd = 0.18 + pulse * 0.34;
      rimTintHex = 0xc084fc;
      rimTintMix = 0.22 + pulse * 0.48;
      fogDensityMult = 1.08 + pulse * 0.12;
    } else if (this.lastDrawbridgeLowered || this.lastActPhase === 'ACT2_TURF_WAR') {
      const pulse = this.activeCue === 'drawbridge_drop' ? cuePulse : 0;
      keyIntensityMult = 1.04 + pulse * 0.16;
      rimIntensityAdd = 0.08 + pulse * 0.24;
      rimTintHex = pulse > 0 ? 0xfbbf24 : null;
      rimTintMix = pulse * 0.45;
      fogDensityMult = 0.96;
    }

    let cameraTrauma = 0;
    if (!this.reducedMotion && this.traumaTimer > 0 && this.traumaDuration > 0) {
      const frac = this.traumaTimer / this.traumaDuration;
      const peak = this.activeCue === 'collapse_ignition' ? 0.48 : 0.38;
      cameraTrauma = peak * frac * frac;
    }

    const fovPulseDeg = this.reducedMotion
      ? 0
      : cuePulse * (this.activeCue === 'collapse_ignition' ? 1.1 : 0.75);

    return {
      actPhase: this.lastActPhase,
      activeCue: this.activeCue,
      cueTimer: this.cueTimer,
      cueDuration: this.cueDuration,
      cuePulse,
      keyIntensityMult,
      rimIntensityAdd,
      rimTintHex,
      rimTintMix,
      fogDensityMult,
      cameraTrauma,
      fovPulseDeg,
      reducedMotion: this.reducedMotion,
      drawbridgeCueCount: this.drawbridgeCueCount,
      collapseCueCount: this.collapseCueCount,
    };
  }
}

export type AmbientWeatherKind = 'pollen' | 'embers' | 'snow' | 'sea_mist';

export interface DeckAtmospherePreset {
  deckId: DeckThemeId;
  backgroundColor: number;
  fogColor: number;
  fogDensity: number;
  keyLightColor: number;
  keyLightIntensity: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  rimLightColor: number;
  rimLightIntensity: number;
  envBgColor: number;
  envWarmColor: number;
  envAccentColor: number;
  envCoolColor: number;
  mist: {
    abyssFloor: number;
    wispColor: number;
    layers: readonly [
      { shadow: number; mist: number; abyss: number },
      { shadow: number; mist: number; abyss: number },
      { shadow: number; mist: number; abyss: number },
    ];
  };
  weather: {
    kind: AmbientWeatherKind;
    color: number;
    secondaryColor: number;
    size: number;
    opacity: number;
    speedY: number;
    driftX: number;
    driftZ: number;
    swirlAmp: number;
  };
}

export const DECK_ATMOSPHERE: Record<DeckThemeId, DeckAtmospherePreset> = {
  emerald_weald: {
    deckId: 'emerald_weald',
    backgroundColor: 0x0b0f0c,
    fogColor: 0x0e150f,
    fogDensity: 0.0048,
    keyLightColor: 0xffdfae,
    keyLightIntensity: 1.74,
    hemiSkyColor: 0xb6d2ae,
    hemiGroundColor: 0x1e2a1b,
    hemiIntensity: 0.72,
    rimLightColor: 0x8fb2ff,
    rimLightIntensity: 0.55,
    envBgColor: 0x151e16,
    envWarmColor: 0xffc86b,
    envAccentColor: 0xa3e635,
    envCoolColor: 0x7aa2d4,
    mist: {
      abyssFloor: 0x080c09,
      wispColor: 0x627c6a,
      layers: [
        { shadow: 0x090d0a, mist: 0x1e2c22, abyss: 0x7e22ce },
        { shadow: 0x101712, mist: 0x344a3a, abyss: 0xa855f7 },
        { shadow: 0x18211b, mist: 0x4f6d57, abyss: 0xc084fc },
      ],
    },
    weather: {
      kind: 'pollen',
      color: 0xfde047,
      secondaryColor: 0xbef264,
      size: 0.32,
      opacity: 0.72,
      speedY: 0.42,
      driftX: 0.55,
      driftZ: 0.3,
      swirlAmp: 0.65,
    },
  },
  ironpeak_delve: {
    deckId: 'ironpeak_delve',
    backgroundColor: 0x0e0b0f,
    fogColor: 0x130e12,
    fogDensity: 0.0052,
    // Warm ember key light over cool desaturated slate ground (Q3)
    keyLightColor: 0xffa85c,
    keyLightIntensity: 1.88,
    hemiSkyColor: 0x8d9bb0,
    hemiGroundColor: 0x2c1714,
    hemiIntensity: 0.68,
    rimLightColor: 0xff7838,
    rimLightIntensity: 0.64,
    envBgColor: 0x181318,
    envWarmColor: 0xff8c3a,
    envAccentColor: 0xf97316,
    envCoolColor: 0x7c8aa1,
    mist: {
      abyssFloor: 0x0a080c,
      wispColor: 0x6e6066,
      layers: [
        { shadow: 0x0b090d, mist: 0x262229, abyss: 0xd97706 },
        { shadow: 0x141016, mist: 0x413942, abyss: 0xf97316 },
        { shadow: 0x1d171f, mist: 0x5d5058, abyss: 0xfbbf24 },
      ],
    },
    weather: {
      kind: 'embers',
      color: 0xf97316,
      secondaryColor: 0xfacc15,
      size: 0.34,
      opacity: 0.85,
      speedY: 2.3,
      driftX: 0.7,
      driftZ: -0.45,
      swirlAmp: 0.9,
    },
  },
  frostpeak_spire: {
    deckId: 'frostpeak_spire',
    backgroundColor: 0x08111c,
    fogColor: 0x0c1929,
    fogDensity: 0.005,
    keyLightColor: 0xe0eeff,
    keyLightIntensity: 1.68,
    hemiSkyColor: 0xa5d8ff,
    hemiGroundColor: 0x132238,
    hemiIntensity: 0.78,
    rimLightColor: 0x67e8f9,
    rimLightIntensity: 0.68,
    envBgColor: 0x0e1b2c,
    envWarmColor: 0xe0f2fe,
    envAccentColor: 0x38bdf8,
    envCoolColor: 0x93c5fd,
    mist: {
      abyssFloor: 0x070e18,
      wispColor: 0x79a2cc,
      layers: [
        { shadow: 0x08101b, mist: 0x1c314b, abyss: 0x0284c7 },
        { shadow: 0x0f1c2e, mist: 0x315075, abyss: 0x38bdf8 },
        { shadow: 0x162740, mist: 0x4c739e, abyss: 0x7dd3fc },
      ],
    },
    weather: {
      kind: 'snow',
      color: 0xe0f2fe,
      secondaryColor: 0xffffff,
      size: 0.36,
      opacity: 0.82,
      speedY: -2.5,
      driftX: 1.4,
      driftZ: 0.65,
      swirlAmp: 0.85,
    },
  },
  sunken_empire: {
    deckId: 'sunken_empire',
    backgroundColor: 0x071214,
    fogColor: 0x0a191c,
    fogDensity: 0.005,
    keyLightColor: 0xffd78a,
    keyLightIntensity: 1.74,
    hemiSkyColor: 0x75c7be,
    hemiGroundColor: 0x10282a,
    hemiIntensity: 0.74,
    rimLightColor: 0x2dd4bf,
    rimLightIntensity: 0.62,
    envBgColor: 0x0a1b1d,
    envWarmColor: 0xfacc15,
    envAccentColor: 0x2dd4bf,
    envCoolColor: 0x5eead4,
    mist: {
      abyssFloor: 0x061012,
      wispColor: 0x55948f,
      layers: [
        { shadow: 0x061012, mist: 0x16383a, abyss: 0x0d9488 },
        { shadow: 0x0b1b1e, mist: 0x265656, abyss: 0x2dd4bf },
        { shadow: 0x122629, mist: 0x3b7874, abyss: 0x5eead4 },
      ],
    },
    weather: {
      kind: 'sea_mist',
      color: 0x5eead4,
      secondaryColor: 0xfde68a,
      size: 0.42,
      opacity: 0.56,
      speedY: 0.22,
      driftX: 1.25,
      driftZ: 0.5,
      swirlAmp: 0.75,
    },
  },
};

function createSoftParticleTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    const size = 16;
    const data = new Uint8Array(new ArrayBuffer(size * size * 4));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) * 2;
        const a = Math.max(0, 1 - d);
        const o = (y * size + x) * 4;
        data[o] = 255;
        data[o + 1] = 255;
        data[o + 2] = 255;
        data[o + 3] = Math.round(a * a * 255);
      }
    }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.65)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function disposeNonSharedTree(root: THREE.Object3D): void {
  const sharedPainted = WorldProps.getPaintedMaterial();
  const sharedGlow = WorldProps.getGlowMaterial();
  root.traverse((obj) => {
    if ((obj as THREE.InstancedMesh).isInstancedMesh) {
      (obj as THREE.InstancedMesh).dispose();
      return;
    }
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      if (mat.every((m) => m === sharedPainted || m === sharedGlow)) return;
      for (const m of mat) {
        if (m !== sharedPainted && m !== sharedGlow) m.dispose();
      }
      mesh.geometry?.dispose();
    } else if (mat && mat !== sharedPainted && mat !== sharedGlow) {
      mesh.geometry?.dispose();
      mat.dispose();
    }
  });
}

function disposeRemovedBannerRoot(root: THREE.Object3D): void {
  // TeamBannerMesh shares geometries in ballistaGeoCache (ring, aimLine, yawGroup parts)
  // and PropModels template geometries inside body, so dispose per-instance materials safely
  // and only geometries owned by unique per-banner meshes.
  const body = root.children[0];
  const uniqueGeoRoots = new Set<THREE.Object3D>();
  for (let i = 1; i < root.children.length; i++) {
    const child = root.children[i];
    // children 1..4 are orbMesh, aura, hpBg, hpFillMesh (unique geometry); 5..6 are ring, aimLine (shared geo)
    if (i <= 4) uniqueGeoRoots.add(child);
  }
  if (body) {
    // first 3 children of body are baseStone, pole, cloth (unique geometry)
    for (let i = 0; i < Math.min(3, body.children.length); i++) {
      uniqueGeoRoots.add(body.children[i]);
    }
  }
  root.traverse((obj) => {
    if (obj.type === 'Line') {
      const line = obj as THREE.Line;
      line.geometry?.dispose();
      if (Array.isArray(line.material)) {
        for (const m of line.material) m.dispose();
      } else {
        line.material?.dispose();
      }
      return;
    }
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (uniqueGeoRoots.has(mesh)) {
      mesh.geometry?.dispose();
    }
    // Skip disposing PropModels template materials/textures if an uncloned model child exists,
    // while disposing per-banner MeshBasicMaterial / MeshStandardMaterial created in constructor.
    const isPropModelSubtree =
      body &&
      obj !== body &&
      body.children.slice(4).some((m) => m === obj || m.getObjectById(obj.id) !== undefined);
    if (!isPropModelSubtree) {
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) m.dispose();
      } else {
        mesh.material?.dispose();
      }
    }
  });
}

export class DungeonScene {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  private readonly dirLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  /** Single pooled dynamic micro-light smoothly tracking the local hero's current tile focal landmark. */
  private readonly focalLandmarkLight: THREE.PointLight;
  private readonly tmpFocalLightTarget = new THREE.Vector3(0, 3.6, 0);
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private activeDeckId: DeckThemeId | null = null;
  private activeAtmosphere: DeckAtmospherePreset = DECK_ATMOSPHERE.emerald_weald;
  private readonly weatherGeo: THREE.BufferGeometry;
  private readonly weatherMat: THREE.PointsMaterial;
  private readonly weatherPoints: THREE.Points;
  private readonly weatherPos: Float32Array;
  private readonly weatherColor: Float32Array;
  private readonly weatherPhase: Float32Array;
  private readonly weatherTex: THREE.Texture;
  private readonly groundPlane: THREE.Plane;
  private readonly raycaster: THREE.Raycaster;
  private readonly mouseNdc: THREE.Vector2;
  private readonly tmpAimHitPoint: THREE.Vector3 = new THREE.Vector3();

  private readonly mistFogSystem: MistFogSystem;
  private readonly fogAndEdgeRenderer: FogAndEdgeBlendingRenderer;
  private heroMeshes: Map<string, HeroMesh> = new Map();
  private featuresByTile: Map<string, TileFeatureState[]> = new Map();
  private tileCardSigs: Map<string, string> = new Map();
  private readonly stealthCueMat = new THREE.MeshBasicMaterial({
    color: STEALTH_CUE_COLOR,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  });
  private readonly stealthCue = new THREE.Mesh(
    new THREE.RingGeometry(0.95, 1.12, 8).rotateX(-Math.PI / 2),
    this.stealthCueMat
  );
  private crumblingCamps: { root: THREE.Group; t: number }[] = [];
  private dyingEnemies: EnemyMesh[] = [];
  private fadingOutEnemies: { mesh: EnemyMesh; t: number; startScale: number }[] = [];
  private fadingOutHeroes: Map<string, { mesh: HeroMesh; t: number; startScale: number }> = new Map();
  private enemyLastKnown: Map<string, { x: number; z: number; hp: number }> = new Map();
  private tileGroups: Map<string, AnimatedTileProps> = new Map();
  private tileNeighborSigs: Map<string, string> = new Map();
  private lastTilesRef: TileData[] | null = null;
  private lastTilesLen = -1;
  private activeTileIds: Set<string> = new Set();
  private tileMapCache: Map<string, TileData> = new Map();
  private resourceMeshes: Map<string, ResourceNodeMesh> = new Map();
  private shrineMeshes: Map<string, ShrineHazardMesh> = new Map();
  private spawnerMeshes: Map<string, SpawnerMesh> = new Map();
  private enemyMeshes: Map<string, EnemyMesh> = new Map();
  private projectileMeshes: Map<string, ProjectileMesh> = new Map();
  private telegraphMeshes: Map<string, GroundTelegraphMesh> = new Map();
  private spawnedShockwaveIds: Set<string> = new Set();
  private activeShockwaves: EarthquakeShockwaveFX[] = [];
  private activeFrostVfx: TransientFrostFX[] = [];
  private activeBossVfx: TransientBossVfx[] = [];
  private activeFissureVfx: Map<string, MoltenFissureFX> = new Map();
  private prevBossTelegraphs: Map<string, GroundTelegraphState> = new Map();
  private prevBossStates: Map<string, { state: EnemyState['state']; worldBossId?: WorldBossId }> =
    new Map();
  private readonly tmpBossCastOrigin = new THREE.Vector3();
  private readonly tmpBossCastTarget = new THREE.Vector3();
  private activeLevelUpBursts: Array<{
    group: THREE.Group;
    ringMat: THREE.MeshBasicMaterial;
    beamMat: THREE.MeshBasicMaterial;
    age: number;
    duration: number;
  }> = [];
  private cameraShakeTimer = 0;
  private readonly phaseTransition = new PhaseTransitionController();
  private readonly tmpRimColor = new THREE.Color();
  private lootMeshes: Map<string, LootMesh> = new Map();
  private bannerMeshes: Map<string, TeamBannerMesh> = new Map();
  private objectiveMesh: ObjectiveMesh | null = null;
  private boardingPassMesh: BoardingPassPickupMesh;
  private frontierGhosts: Map<string, FrontierGhostMesh> = new Map();
  private boardingZoneRing: THREE.Mesh;
  private boardingProgressGroup: THREE.Group;
  private boardingProgressMat: THREE.MeshBasicMaterial;
  private boardingProgressRatio = -1;
  private localAimTelegraph: LocalAimTelegraphMesh;
  private targetHoverHighlighter: TargetHoverHighlighter;
  private activeAimSlot: AimPreviewSlot = 'lmb';
  private cursorLeadEnabled = true;
  private readonly cursorLeadOffset = { x: 0, z: 0 };
  private readonly tmpCursorLead = { x: 0, z: 0 };

  private cameraTarget: THREE.Vector3 = new THREE.Vector3(0, 0, 0);
  /** Developer aid (dev builds only, via window.__procedura): pin the camera to a world spot. */
  public debugCameraFocus: { x: number; z: number } | null = null;
  private latestAimPoint: THREE.Vector3 = new THREE.Vector3(0, 0, -6);
  private readonly tmpMuzzlePos: THREE.Vector3 = new THREE.Vector3();
  private elapsed = 0;
  private hadTilesSyncedBefore = false;
  public onFrontierTileClicked: ((slot: OpenExitSlot) => void) | null = null;
  /** Fired when the mouse hovers a different frontier slot in the live 3D placement view */
  public onFrontierSlotHovered: ((slot: OpenExitSlot | null) => void) | null = null;
  /** Fired on Wheel / Right-Click while placing (+1 = clockwise) */
  public onPlacementRotateRequested: ((delta: 1 | -1) => void) | null = null;

  // Live overhead placement state
  private placementCtx: PlacementSceneContext | null = null;
  private hoveredSlotKey: string | null = null;
  private readonly hoverPreview: HoveredTilePreviewMesh;
  private placementBlend = 0; // 0 = combat follow cam, 1 = full tactical overhead
  private readonly overheadCenter = new THREE.Vector3();
  private overheadHeight = 120;
  private lastWheelRotateAt = 0;
  private readonly lookTarget = new THREE.Vector3();
  private readonly tmpProjVec = new THREE.Vector3();

  // Click-and-drag panning state in overhead placement view
  private isPanning = false;
  private panMoved = false;
  private panStartX = 0;
  private panStartY = 0;
  private panStartOffsetX = 0;
  private panStartOffsetZ = 0;
  private panOffsetX = 0;
  private panOffsetZ = 0;
  private panClampHalfX = TILE_WORLD_SIZE * 2;
  private panClampHalfZ = TILE_WORLD_SIZE * 2;

  constructor(container: HTMLElement) {
    const initAtm = DECK_ATMOSPHERE.emerald_weald;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(initAtm.backgroundColor);
    // Gentle distance fog so the multi-layered hovering MistFogSystem commands the atmosphere
    this.scene.fog = new THREE.FogExp2(initAtm.fogColor, initAtm.fogDensity);
    this.stealthCue.visible = false;
    this.scene.add(this.stealthCue);

    this.camera = new THREE.PerspectiveCamera(
      44,
      window.innerWidth / window.innerHeight,
      0.5,
      520
    );
    // 45° Isometric Diamond MOBA camera: (+x + z) points Screen-Right, (x - z) points Screen-Up
    this.camera.position.set(-22.0 * Math.SQRT1_2, 27.0, 22.0 * Math.SQRT1_2);
    this.camera.lookAt(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    container.appendChild(this.renderer.domElement);

    AssetManager.getInstance().preloadGarrik().catch(() => {});
    AssetManager.getInstance().preloadLyra().catch(() => {});
    AssetManager.getInstance().preloadVaelen().catch(() => {});
    AssetManager.getInstance().preloadMirella().catch(() => {});
    AssetManager.getInstance().preloadBedpania().catch(() => {});
    AssetManager.getInstance().preloadSneaksworth().catch(() => {});
    AssetManager.getInstance().preloadBarnaby().catch(() => {});
    AssetManager.getInstance().preloadReginald().catch(() => {});
    AssetManager.getInstance().preloadWorldBosses().catch(() => {});
    this.buildMithrilEnvironmentMap(initAtm);

    // Cool twilight fill from above, deep bounce from below
    this.hemiLight = new THREE.HemisphereLight(
      initAtm.hemiSkyColor,
      initAtm.hemiGroundColor,
      initAtm.hemiIntensity
    );
    this.scene.add(this.hemiLight);

    // Warm key light (the only shadow caster)
    this.dirLight = new THREE.DirectionalLight(initAtm.keyLightColor, initAtm.keyLightIntensity);
    this.dirLight.position.set(22, 38, 18);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.width = 2048;
    this.dirLight.shadow.mapSize.height = 2048;
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 160;
    this.dirLight.shadow.bias = -0.0004;
    this.dirLight.shadow.normalBias = 0.035;
    this.dirLight.shadow.radius = 3;
    const d = 54;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;

    // Rim light from behind, so heroes and props get a crisp edge against the floor
    this.rimLight = new THREE.DirectionalLight(initAtm.rimLightColor, initAtm.rimLightIntensity);
    this.rimLight.position.set(-16, 22, -26);
    this.scene.add(this.rimLight);
    this.scene.add(this.dirLight);

    // Pooled focal landmark PointLight (1 total; zero per-tile PointLight spam)
    this.focalLandmarkLight = new THREE.PointLight(
      FOCAL_LANDMARK_LIGHT_COLORS.emerald_weald,
      FOCAL_LANDMARK_LIGHT_BASE_INTENSITY,
      28,
      1.5
    );
    this.focalLandmarkLight.position.set(0, 3.6, 0);
    this.scene.add(this.focalLandmarkLight);

    // Multi-layered Hovering Mist & Shadow Fog of War System + Edge Blending Renderer
    this.mistFogSystem = new MistFogSystem();
    this.mistFogSystem.setDeckAtmosphere(initAtm.mist);
    this.fogAndEdgeRenderer = new FogAndEdgeBlendingRenderer(this.mistFogSystem);
    this.scene.add(this.fogAndEdgeRenderer.root);

    // Per-deck ambient weather particles (pollen, embers, snow, sea-mist)
    this.weatherPos = new Float32Array(WEATHER_PARTICLE_COUNT * 3);
    this.weatherColor = new Float32Array(WEATHER_PARTICLE_COUNT * 3);
    this.weatherPhase = new Float32Array(WEATHER_PARTICLE_COUNT);
    for (let i = 0; i < WEATHER_PARTICLE_COUNT; i++) {
      this.weatherPos[i * 3] = (Math.random() - 0.5) * WEATHER_VOLUME_HALF_XZ * 2;
      this.weatherPos[i * 3 + 1] = 0.5 + Math.random() * WEATHER_VOLUME_HEIGHT;
      this.weatherPos[i * 3 + 2] = (Math.random() - 0.5) * WEATHER_VOLUME_HALF_XZ * 2;
      this.weatherPhase[i] = Math.random() * Math.PI * 2;
    }
    this.weatherGeo = new THREE.BufferGeometry();
    this.weatherGeo.setAttribute('position', new THREE.BufferAttribute(this.weatherPos, 3));
    this.weatherGeo.setAttribute('color', new THREE.BufferAttribute(this.weatherColor, 3));
    this.weatherTex = createSoftParticleTexture();
    this.weatherMat = new THREE.PointsMaterial({
      size: initAtm.weather.size,
      map: this.weatherTex,
      vertexColors: true,
      transparent: true,
      opacity: initAtm.weather.opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.weatherPoints = new THREE.Points(this.weatherGeo, this.weatherMat);
    this.weatherPoints.frustumCulled = false;
    this.weatherPoints.renderOrder = 32;
    this.scene.add(this.weatherPoints);
    this.syncWeatherColors(initAtm);

    // 2x-Scaled Extraction Zone (Z) Zeppelin Boarding Ring (radius 10.5 matches server!)
    const ringGeo = new THREE.RingGeometry(9.4, 10.5, 64);
    ringGeo.rotateX(-Math.PI / 2);
    this.boardingZoneRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
      })
    );
    this.boardingZoneRing.position.y = 0.14;
    this.boardingZoneRing.visible = false;
    this.scene.add(this.boardingZoneRing);

    this.boardingProgressGroup = new THREE.Group();
    this.boardingProgressGroup.position.y = 0.16;
    this.boardingProgressGroup.visible = false;
    this.boardingProgressMat = new THREE.MeshBasicMaterial({
      color: 0xd93829,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
    });
    this.scene.add(this.boardingProgressGroup);

    this.boardingPassMesh = new BoardingPassPickupMesh();
    this.scene.add(this.boardingPassMesh.root);

    this.localAimTelegraph = new LocalAimTelegraphMesh();
    this.scene.add(this.localAimTelegraph.root);

    this.targetHoverHighlighter = new TargetHoverHighlighter();
    this.scene.add(this.targetHoverHighlighter.root);

    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.raycaster = new THREE.Raycaster();
    this.mouseNdc = new THREE.Vector2(0, 0);

    window.addEventListener('resize', () => this.onResize());
    window.addEventListener('mousemove', (e) => {
      this.mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
    });

    this.hoverPreview = new HoveredTilePreviewMesh();
    this.scene.add(this.hoverPreview.root);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('mousedown', (e) => {
      if (!this.placementCtx || (e.button !== 0 && e.button !== 1)) return;
      this.isPanning = true;
      this.panMoved = false;
      this.panStartX = e.clientX;
      this.panStartY = e.clientY;
      this.panStartOffsetX = this.panOffsetX;
      this.panStartOffsetZ = this.panOffsetZ;
      this.renderer.domElement.style.cursor = 'grabbing';
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.isPanning || !this.placementCtx) return;
      const dxPx = e.clientX - this.panStartX;
      const dyPx = e.clientY - this.panStartY;
      if (Math.hypot(dxPx, dyPx) > 5) {
        this.panMoved = true;
      }
      if (!this.panMoved) return;
      const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
      const worldPerPx =
        (2 * this.overheadHeight * Math.tan(fovRad * 0.5)) / Math.max(1, window.innerHeight);
      const panWorldDx = (-dxPx + dyPx) * Math.SQRT1_2 * worldPerPx;
      const panWorldDz = (-dxPx - dyPx) * Math.SQRT1_2 * worldPerPx;
      this.panOffsetX = THREE.MathUtils.clamp(
        this.panStartOffsetX + panWorldDx,
        -this.panClampHalfX,
        this.panClampHalfX
      );
      this.panOffsetZ = THREE.MathUtils.clamp(
        this.panStartOffsetZ + panWorldDz,
        -this.panClampHalfZ,
        this.panClampHalfZ
      );
    });

    window.addEventListener('mouseup', () => {
      if (!this.isPanning) return;
      this.isPanning = false;
      if (this.placementCtx) {
        this.updateHoveredSlotFromMouse();
      } else {
        this.renderer.domElement.style.cursor = '';
      }
    });

    canvas.addEventListener('mousemove', () => {
      if (!this.placementCtx || this.isPanning) return;
      this.updateHoveredSlotFromMouse();
    });

    canvas.addEventListener('click', () => {
      if (this.panMoved) {
        this.panMoved = false;
        return;
      }
      if (!this.placementCtx || !this.onFrontierTileClicked) return;
      const slot = this.pickFrontierSlot();
      if (!slot) return;
      const ctx = this.placementCtx;
      if (!ctx.canAct || !ctx.option) return;
      if (!cardCanAttachToSlot(ctx.option.baseExits, ctx.rotation, slot)) return;
      this.onFrontierTileClicked(slot);
    });

    canvas.addEventListener('contextmenu', (e) => {
      if (!this.placementCtx) return;
      e.preventDefault();
      if (this.placementCtx.canAct) this.onPlacementRotateRequested?.(1);
    });

    canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.placementCtx) return;
        e.preventDefault();
        const now = performance.now();
        if (now - this.lastWheelRotateAt < 140 || !this.placementCtx.canAct) return;
        this.lastWheelRotateAt = now;
        this.onPlacementRotateRequested?.(e.deltaY > 0 ? 1 : -1);
      },
      { passive: false }
    );
  }

  /** Push (or clear) the live 3D placement context. Call every frame before syncSnapshot. */
  public setPlacementContext(ctx: PlacementSceneContext | null): void {
    const wasActive = Boolean(this.placementCtx);
    this.placementCtx = ctx;
    if (!ctx && wasActive) {
      this.hoveredSlotKey = null;
      this.isPanning = false;
      this.panMoved = false;
      this.panOffsetX = 0;
      this.panOffsetZ = 0;
      this.onFrontierSlotHovered?.(null);
      this.renderer.domElement.style.cursor = '';
    }
  }

  public resetPlacementPan(): void {
    this.panOffsetX = 0;
    this.panOffsetZ = 0;
  }

  /** Selects which 5-slot ability preview HeroAimPreview renders (`lmb | q | w | e | r`). */
  public setActiveAimSlot(slot: AimPreviewSlot): void {
    this.activeAimSlot = slot;
  }

  /** Disables cursor-lead camera & world hover outlines while the pointer is over HUD chrome. */
  public setPointerOverHud(overHud: boolean): void {
    this.cursorLeadEnabled = !overHud;
  }

  /** Returns true when a world coordinate is visible inside the active viewport frustum. */
  public isWorldPointOnScreen(x: number, z: number): boolean {
    this.tmpProjVec.set(x, 1.5, z).project(this.camera);
    return (
      this.tmpProjVec.z <= 1 &&
      Math.abs(this.tmpProjVec.x) <= 1.05 &&
      Math.abs(this.tmpProjVec.y) <= 1.05
    );
  }

  public isPlacementViewActive(): boolean {
    return Boolean(this.placementCtx);
  }

  public getHoveredSlotKey(): string | null {
    return this.hoveredSlotKey;
  }

  private pickFrontierSlot(): OpenExitSlot | null {
    if (this.frontierGhosts.size === 0) return null;
    this.raycaster.setFromCamera(this.mouseNdc, this.camera);
    const targets: THREE.Object3D[] = [];
    for (const ghost of this.frontierGhosts.values()) {
      for (const child of ghost.root.children) {
        if (child.userData.frontierSlot) targets.push(child);
      }
    }
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;
    return (hits[0].object.userData.frontierSlot as OpenExitSlot | undefined) ?? null;
  }

  private updateHoveredSlotFromMouse(): void {
    const slot = this.pickFrontierSlot();
    const key = slot ? slotKeyOf(slot) : null;
    const ctx = this.placementCtx;
    const valid =
      !!slot && !!ctx && !!ctx.option && ctx.canAct &&
      cardCanAttachToSlot(ctx.option.baseExits, ctx.rotation, slot);
    if (this.isPanning) {
      this.renderer.domElement.style.cursor = 'grabbing';
    } else if (!slot) {
      this.renderer.domElement.style.cursor = ctx ? 'grab' : '';
    } else {
      this.renderer.domElement.style.cursor = valid ? 'pointer' : 'not-allowed';
    }
    if (key !== this.hoveredSlotKey) {
      this.hoveredSlotKey = key;
      this.onFrontierSlotHovered?.(slot);
    }
  }

  private onResize(): void {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  private syncWeatherColors(preset: DeckAtmospherePreset): void {
    const c1 = new THREE.Color(preset.weather.color);
    const c2 = new THREE.Color(preset.weather.secondaryColor);
    const mixed = new THREE.Color();
    for (let i = 0; i < WEATHER_PARTICLE_COUNT; i++) {
      const t = (i % 7) / 6;
      mixed.copy(c1).lerp(c2, t);
      this.weatherColor[i * 3] = mixed.r;
      this.weatherColor[i * 3 + 1] = mixed.g;
      this.weatherColor[i * 3 + 2] = mixed.b;
    }
    const attr = this.weatherGeo.getAttribute('color') as THREE.BufferAttribute;
    attr.needsUpdate = true;
    this.weatherMat.size = preset.weather.size;
    this.weatherMat.opacity = preset.weather.opacity;
  }

  private updateAmbientWeather(dt: number): void {
    const w = this.activeAtmosphere.weather;
    const cx = this.cameraTarget.x;
    const cz = this.cameraTarget.z;
    const minX = cx - WEATHER_VOLUME_HALF_XZ;
    const maxX = cx + WEATHER_VOLUME_HALF_XZ;
    const minZ = cz - WEATHER_VOLUME_HALF_XZ;
    const maxZ = cz + WEATHER_VOLUME_HALF_XZ;
    const span = WEATHER_VOLUME_HALF_XZ * 2;

    for (let i = 0; i < WEATHER_PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const phase = this.weatherPhase[i];
      const swayX = Math.sin(this.elapsed * 1.4 + phase) * w.swirlAmp;
      const swayZ = Math.cos(this.elapsed * 1.1 + phase * 1.3) * w.swirlAmp;

      let px = this.weatherPos[i3] + (w.driftX + swayX) * dt;
      let py = this.weatherPos[i3 + 1] + w.speedY * dt;
      let pz = this.weatherPos[i3 + 2] + (w.driftZ + swayZ) * dt;

      if (px < minX) px += span;
      else if (px > maxX) px -= span;
      if (pz < minZ) pz += span;
      else if (pz > maxZ) pz -= span;

      if (py < 0.25) py += WEATHER_VOLUME_HEIGHT;
      else if (py > WEATHER_VOLUME_HEIGHT + 0.5) py -= WEATHER_VOLUME_HEIGHT;

      this.weatherPos[i3] = px;
      this.weatherPos[i3 + 1] = py;
      this.weatherPos[i3 + 2] = pz;
    }
    const posAttr = this.weatherGeo.getAttribute('position') as THREE.BufferAttribute;
    posAttr.needsUpdate = true;
  }

  public applyDeckAtmosphere(deckId: DeckThemeId): void {
    if (this.activeDeckId === deckId) return;
    const preset = DECK_ATMOSPHERE[deckId];
    if (!preset) return;

    const hadPriorDeck = this.activeDeckId !== null;
    this.activeDeckId = deckId;
    this.activeAtmosphere = preset;

    setMatchDeckId(deckId);
    WorldProps.setActiveDeckId(deckId);
    SetPieces.setActiveDeckId(deckId);

    (this.scene.background as THREE.Color).setHex(preset.backgroundColor);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(preset.fogColor);
      this.scene.fog.density = THREE.MathUtils.lerp(preset.fogDensity, 0.0009, this.placementBlend);
    }

    this.dirLight.color.setHex(preset.keyLightColor);
    this.dirLight.intensity = preset.keyLightIntensity;
    this.hemiLight.color.setHex(preset.hemiSkyColor);
    this.hemiLight.groundColor.setHex(preset.hemiGroundColor);
    this.hemiLight.intensity = preset.hemiIntensity;
    this.rimLight.color.setHex(preset.rimLightColor);
    this.rimLight.intensity = preset.rimLightIntensity;
    this.focalLandmarkLight.color.setHex(FOCAL_LANDMARK_LIGHT_COLORS[deckId]);

    this.buildMithrilEnvironmentMap(preset);
    this.mistFogSystem.setDeckAtmosphere(preset.mist);
    this.syncWeatherColors(preset);

    // If structural tiles (e.g. home fountains) were already built before the deck locked,
    // rebuild them so braziers, edge props, and ground textures match the locked deck.
    if (this.tileGroups.size > 0 || hadPriorDeck) {
      for (const group of this.tileGroups.values()) {
        this.scene.remove(group.root);
        group.dispose();
      }
      this.tileGroups.clear();
      this.tileNeighborSigs.clear();
      this.tileCardSigs.clear();
      this.lastTilesLen = -1;
    }
  }

  private buildMithrilEnvironmentMap(preset: DeckAtmospherePreset = this.activeAtmosphere): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(preset.envBgColor);

    const warmGeo = new THREE.PlaneGeometry(14, 14);
    const warmMat = new THREE.MeshBasicMaterial({ color: preset.envWarmColor, side: THREE.DoubleSide });
    const amberPanel = new THREE.Mesh(warmGeo, warmMat);
    amberPanel.position.set(10, 6, 8);
    amberPanel.lookAt(0, 0, 0);

    const accentGeo = new THREE.PlaneGeometry(10, 10);
    const accentMat = new THREE.MeshBasicMaterial({ color: preset.envAccentColor, side: THREE.DoubleSide });
    const torchPanel2 = new THREE.Mesh(accentGeo, accentMat);
    torchPanel2.position.set(-10, 4, -8);
    torchPanel2.lookAt(0, 0, 0);

    const coolGeo = new THREE.PlaneGeometry(18, 18);
    const coolMat = new THREE.MeshBasicMaterial({ color: preset.envCoolColor, side: THREE.DoubleSide });
    const moonlightPanel = new THREE.Mesh(coolGeo, coolMat);
    moonlightPanel.position.set(0, 14, -4);
    moonlightPanel.lookAt(0, 0, 0);

    envScene.add(amberPanel, torchPanel2, moonlightPanel);
    const envRT = pmrem.fromScene(envScene, 0.04);
    this.envRenderTarget?.dispose();
    this.envRenderTarget = envRT;
    this.scene.environment = envRT.texture;
    warmGeo.dispose();
    warmMat.dispose();
    accentGeo.dispose();
    accentMat.dispose();
    coolGeo.dispose();
    coolMat.dispose();
    pmrem.dispose();
  }

  public getAimRayForPlayer(player: PlayerState | undefined): {
    aimAngle: number;
    aimWorldX: number;
    aimWorldZ: number;
  } {
    if (!player) {
      return { aimAngle: 0, aimWorldX: 0, aimWorldZ: 0 };
    }
    this.raycaster.setFromCamera(this.mouseNdc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.tmpAimHitPoint);
    if (!hit) {
      return {
        aimAngle: player.aimAngle,
        aimWorldX: player.x + Math.sin(player.aimAngle) * 6,
        aimWorldZ: player.z + Math.cos(player.aimAngle) * 6,
      };
    }
    this.latestAimPoint.copy(this.tmpAimHitPoint);
    const aimAngle = Math.atan2(this.tmpAimHitPoint.x - player.x, this.tmpAimHitPoint.z - player.z);
    return {
      aimAngle,
      aimWorldX: Number(this.tmpAimHitPoint.x.toFixed(2)),
      aimWorldZ: Number(this.tmpAimHitPoint.z.toFixed(2)),
    };
  }

  private getNeighborsForTile(
    tile: TileData,
    byCoord: Map<string, TileData>
  ): { neighbors: NeighborMap; sig: string } {
    const N = byCoord.get(`${tile.gridX},${tile.gridZ - 1}`);
    const E = byCoord.get(`${tile.gridX + 1},${tile.gridZ}`);
    const S = byCoord.get(`${tile.gridX},${tile.gridZ + 1}`);
    const W = byCoord.get(`${tile.gridX - 1},${tile.gridZ}`);

    const sig = [N, E, S, W]
      .map((nb) => (nb ? `${nb.id}:${nb.biome}:${nb.exits.join('')}` : '_'))
      .join('|');

    return {
      neighbors: { N, E, S, W },
      sig,
    };
  }

  public syncSnapshot(
    snapshot: WorldSnapshot,
    localPlayerId: string | null,
    dt: number,
    aimOverride?: { aimAngle: number; aimWorldX: number; aimWorldZ: number } | null,
    localPredictedPlayer?: PlayerState | null,
    activeAimSlot?: AimPreviewSlot
  ): void {
    this.elapsed += dt;
    const lockedDeck = snapshot.lockedDeckId ?? snapshot.deckVote?.lockedDeckId ?? null;
    if (lockedDeck && isKnownDeckId(lockedDeck)) {
      this.applyDeckAtmosphere(lockedDeck);
    }
    const resolvedDeck = this.activeDeckId ?? 'emerald_weald';
    const zeppelinOverFountain = Boolean(snapshot.zeppelin && snapshot.zeppelin.arrived);

    // 1. Sync Tiles with Organic Neighbor-Stitching.
    // The static tile list comes from the TileSyncCache: while the revision is unchanged it is the
    // same array reference every tick, so the lookup maps and stitch pass are reused, not rebuilt.
    if (snapshot.tiles !== this.lastTilesRef || snapshot.tiles.length !== this.lastTilesLen) {
      this.lastTilesRef = snapshot.tiles;
      this.lastTilesLen = snapshot.tiles.length;
      this.activeTileIds = new Set<string>();
      this.tileMapCache = new Map<string, TileData>();
      const byCoord = new Map<string, TileData>();

      for (const tile of snapshot.tiles) {
        this.activeTileIds.add(tile.id);
        this.tileMapCache.set(tile.id, tile);
        byCoord.set(`${tile.gridX},${tile.gridZ}`, tile);
      }

      for (const tile of snapshot.tiles) {
        const { neighbors, sig } = this.getNeighborsForTile(tile, byCoord);
        // A new match can reuse a tile id for a different card: rebuild instead of keeping old art
        const cardSig = `${tile.cardId}|${tile.rotation}`;
        const stale = this.tileGroups.get(tile.id);
        if (stale && this.tileCardSigs.get(tile.id) !== cardSig) {
          this.scene.remove(stale.root);
          stale.dispose();
          this.tileGroups.delete(tile.id);
        }
        this.tileCardSigs.set(tile.id, cardSig);
        if (!this.tileGroups.has(tile.id)) {
          const built = FountainTileBuilder.build(tile, neighbors, resolvedDeck);
          this.tileGroups.set(tile.id, built);
          this.tileNeighborSigs.set(tile.id, sig);
          this.scene.add(built.root);
        } else if (this.tileNeighborSigs.get(tile.id) !== sig) {
          // Adjacent tile appeared/changed — organically restitch terrain colors & edge transitions!
          this.tileGroups.get(tile.id)!.restitch(tile, neighbors);
          this.tileNeighborSigs.set(tile.id, sig);
        }
      }
    }
    const activeTileIds = this.activeTileIds;
    const tileMap = this.tileMapCache;

    const spineGates = snapshot.matchState?.spineGates;
    // Group interactive set-pieces by tile (reusing the same lists every frame)
    for (const list of this.featuresByTile.values()) list.length = 0;
    for (const f of snapshot.tileFeatures || []) {
      let list = this.featuresByTile.get(f.tileId);
      if (!list) {
        list = [];
        this.featuresByTile.set(f.tileId, list);
      }
      list.push(f);
    }
    for (const [id, group] of this.tileGroups.entries()) {
      if (!activeTileIds.has(id)) {
        this.scene.remove(group.root);
        group.dispose();
        this.tileGroups.delete(id);
        this.tileNeighborSigs.delete(id);
        this.tileCardSigs.delete(id);
        this.featuresByTile.delete(id);
      } else {
        const latest = tileMap.get(id)!;
        const zepOverTile =
          zeppelinOverFountain &&
          latest.gridX === snapshot.zeppelin.tileGridX &&
          latest.gridZ === snapshot.zeppelin.tileGridZ;
        group.update(this.elapsed, latest, zepOverTile, spineGates, this.featuresByTile.get(id));
      }
    }

    // 1B. Sync Multi-Layered Hovering Mist & Shadow Fog of War via FogAndEdgeBlendingRenderer
    const openExitsForMist = this.placementCtx?.openExits ?? [];
    this.mistFogSystem.applyFowMask(
      snapshot.fowMask,
      snapshot.fowRevision,
      !this.hadTilesSyncedBefore
    );
    this.fogAndEdgeRenderer.setPlacementMode(Boolean(this.placementCtx), openExitsForMist);
    this.fogAndEdgeRenderer.syncWorldFog(
      snapshot.tiles,
      !this.hadTilesSyncedBefore,
      openExitsForMist
    );
    this.hadTilesSyncedBefore = true;
    this.fogAndEdgeRenderer.update(this.elapsed, dt, this.camera);

    // 1C. Sync Resource Nodes & Shrines/Hazards
    const activeResIds = new Set<string>();
    for (const res of snapshot.resources || []) {
      activeResIds.add(res.id);
      let mesh = this.resourceMeshes.get(res.id);
      if (!mesh) {
        mesh = new ResourceNodeMesh(res);
        this.resourceMeshes.set(res.id, mesh);
        this.scene.add(mesh.root);
      }
      mesh.sync(res, this.elapsed);
    }
    for (const [id, mesh] of this.resourceMeshes.entries()) {
      if (!activeResIds.has(id)) {
        this.scene.remove(mesh.root);
        mesh.dispose();
        this.resourceMeshes.delete(id);
      }
    }

    const activeShrineIds = new Set<string>();
    for (const sh of snapshot.shrines || []) {
      activeShrineIds.add(sh.id);
      let mesh = this.shrineMeshes.get(sh.id);
      if (!mesh) {
        mesh = new ShrineHazardMesh(sh);
        this.shrineMeshes.set(sh.id, mesh);
        this.scene.add(mesh.root);
      }
      mesh.sync(sh, this.elapsed);
    }
    for (const [id, mesh] of this.shrineMeshes.entries()) {
      if (!activeShrineIds.has(id)) {
        this.scene.remove(mesh.root);
        mesh.dispose();
        this.shrineMeshes.delete(id);
      }
    }

    // 2. Sync Players
    const activePlayerIds = new Set<string>();
    let localPlayer: PlayerState | undefined;
    let localTeam: PlayerState['team'] | null = null;
    for (const player of snapshot.players) {
      if (player.id === localPlayerId) localTeam = player.team;
    }

    for (const rawPlayer of snapshot.players) {
      const isLocal = rawPlayer.id === localPlayerId;
      const player = isLocal && localPredictedPlayer ? localPredictedPlayer : rawPlayer;
      activePlayerIds.add(player.id);
      if (isLocal) {
        localPlayer = player;
      }

      let mesh = this.heroMeshes.get(player.id);
      let snapPos = false;
      if (!mesh) {
        const fading = this.fadingOutHeroes.get(player.id);
        if (fading) {
          mesh = fading.mesh;
          mesh.root.scale.setScalar(1);
          this.fadingOutHeroes.delete(player.id);
          this.heroMeshes.set(player.id, mesh);
          snapPos = true;
        } else {
          mesh = new HeroMesh(player, isLocal);
          this.heroMeshes.set(player.id, mesh);
          this.scene.add(mesh.root);
        }
      }
      // Rivals hiding in Glowcap Brush are simply not drawn. Team-mates always are.
      const hiddenInBrush = Boolean(player.concealed) && localTeam !== null && player.team !== localTeam;
      const shouldBeVisible = !player.extracted && !hiddenInBrush;
      if (shouldBeVisible && !mesh.root.visible) {
        snapPos = true;
      }
      mesh.root.visible = shouldBeVisible;
      if (snapPos) {
        mesh.root.position.set(player.x, 0, player.z);
      }
      mesh.syncFromState(player, isLocal, dt, this.camera, localTeam);
      if (isLocal) {
        // A soft teal ring under your own hero while the brush is hiding you
        const hidden = Boolean(player.concealed) && !player.extracted;
        this.stealthCue.visible = hidden;
        if (hidden) {
          this.stealthCue.position.set(player.x, 0.09, player.z);
          this.stealthCue.rotation.y = this.elapsed * 0.8;
          this.stealthCueMat.opacity = 0.5 + Math.sin(this.elapsed * 4) * 0.2;
        }
      }
    }

    for (const [id, mesh] of this.heroMeshes.entries()) {
      if (!activePlayerIds.has(id)) {
        this.heroMeshes.delete(id);
        if (mesh.root.visible) {
          this.fadingOutHeroes.set(id, {
            mesh,
            t: 0,
            startScale: mesh.root.scale.x || 1,
          });
        } else {
          this.scene.remove(mesh.root);
          mesh.dispose();
        }
      }
    }
    for (const [id, fading] of this.fadingOutHeroes.entries()) {
      fading.t += dt;
      const k = Math.min(1, fading.t / FOW_FADE_OUT_SEC);
      fading.mesh.root.scale.setScalar(Math.max(0.001, fading.startScale * (1 - k)));
      if (k >= 1) {
        this.scene.remove(fading.mesh.root);
        fading.mesh.dispose();
        this.fadingOutHeroes.delete(id);
      }
    }

    // Update Local Ground-Plane Skillshot Telegraph (hidden during lobby/draft/countdown/frozen placement)
    const showAim =
      Boolean(localPlayer) &&
      (snapshot.phase === 'playing' ||
        snapshot.phase === 'miniboss' ||
        snapshot.phase === 'extraction') &&
      localPlayer!.respawnTimer <= 0 &&
      !localPlayer!.extracted &&
      !localPlayer!.isPlacingTile;

    const aimRay = aimOverride || this.getAimRayForPlayer(localPlayer);
    const resolvedAimSlot = activeAimSlot ?? this.activeAimSlot;
    this.localAimTelegraph.update(
      localPlayer,
      aimRay.aimWorldX,
      aimRay.aimWorldZ,
      aimRay.aimAngle,
      showAim,
      resolvedAimSlot
    );

    const hoveredTarget =
      showAim && this.cursorLeadEnabled && !this.placementCtx
        ? pickHoveredWorldTarget(
            aimRay.aimWorldX,
            aimRay.aimWorldZ,
            snapshot,
            localPlayerId,
            localTeam
          )
        : null;
    this.targetHoverHighlighter.update(hoveredTarget, this.elapsed);

    // 3. Sync Mob Spawners
    const activeSpawnerIds = new Set<string>();
    for (const sp of snapshot.spawners) {
      activeSpawnerIds.add(sp.id);
      let mesh = this.spawnerMeshes.get(sp.id);
      if (!mesh) {
        mesh = new SpawnerMesh(sp);
        this.spawnerMeshes.set(sp.id, mesh);
        this.scene.add(mesh.root);
      }
      mesh.sync(sp, this.elapsed, this.camera.quaternion);
    }
    const spawnerFowActive = snapshot.fowMask !== undefined;
    for (const [id, mesh] of this.spawnerMeshes.entries()) {
      if (!activeSpawnerIds.has(id)) {
        this.spawnerMeshes.delete(id);
        const shouldCrumble = shouldPlaySpawnerCrumble({
          fowActive: spawnerFowActive,
          x: mesh.root.position.x,
          z: mesh.root.position.z,
          isVisible: (x, z) => this.mistFogSystem.isWorldPointVisible(x, z),
        });
        if (shouldCrumble) {
          // Destroyed camps in active vision crumble into the ground instead of blinking out
          this.crumblingCamps.push({ root: mesh.root, t: 0 });
        } else {
          // Spawner exited active vision into FoW: remove/dispose cleanly without crumble animation
          this.scene.remove(mesh.root);
          disposeNonSharedTree(mesh.root);
        }
      }
    }
    for (let i = this.crumblingCamps.length - 1; i >= 0; i--) {
      const camp = this.crumblingCamps[i];
      camp.t += dt;
      const k = Math.min(1, camp.t / CAMP_CRUMBLE_SEC);
      camp.root.position.y = -k * k * CAMP_CRUMBLE_DEPTH;
      camp.root.rotation.z = k * 0.22;
      camp.root.rotation.x = Math.sin(camp.t * 40) * 0.02 * (1 - k);
      if (k >= 1) {
        this.scene.remove(camp.root);
        disposeNonSharedTree(camp.root);
        this.crumblingCamps.splice(i, 1);
      }
    }

    // 4. Sync Enemies & Miniboss
    const activeBossTelegraphByOwner = new Map<string, GroundTelegraphState['kind']>();
    for (const tg of snapshot.telegraphs || []) {
      if (!BOSS_CAST_TELEGRAPH_KINDS.has(tg.kind)) continue;
      if (tg.kind === 'boss_molten_fissure') {
        const elapsedTg = tg.maxTtl - tg.ttl;
        if (elapsedTg <= 1.05) {
          activeBossTelegraphByOwner.set(tg.ownerId, tg.kind);
        }
        if (elapsedTg >= 0.95 && !this.activeFissureVfx.has(tg.id)) {
          const fissureFx = new MoltenFissureFX(
            tg.x,
            tg.z,
            tg.angle ?? 0,
            tg.radius,
            tg.length ?? 10.5,
            Math.max(1.0, tg.ttl)
          );
          this.activeFissureVfx.set(tg.id, fissureFx);
          this.scene.add(fissureFx.root);
        }
      } else {
        activeBossTelegraphByOwner.set(tg.ownerId, tg.kind);
      }
    }

    const activeEnemyIds = new Set<string>();
    const activeBossMap = new Map<string, EnemyState>();
    for (const en of snapshot.enemies) {
      activeEnemyIds.add(en.id);
      if (en.isBoss) {
        activeBossMap.set(en.id, en);
      }
      let last = this.enemyLastKnown.get(en.id);
      if (!last) {
        last = { x: en.x, z: en.z, hp: en.hp };
        this.enemyLastKnown.set(en.id, last);
      } else {
        last.x = en.x;
        last.z = en.z;
        last.hp = en.hp;
      }

      let mesh = this.enemyMeshes.get(en.id);
      if (!mesh) {
        mesh = new EnemyMesh(en, resolvedDeck);
        this.enemyMeshes.set(en.id, mesh);
        this.scene.add(mesh.root);
      }
      mesh.sync(en, dt, this.camera.quaternion, activeBossTelegraphByOwner.get(en.id));

      if (en.isBoss && en.worldBossId) {
        const prevBoss = this.prevBossStates.get(en.id);
        if (en.worldBossId === 'skald_vyr' && en.state === 'stunned' && prevBoss?.state !== 'stunned') {
          const staggerFx = new HarpoonStaggerShatterFX(en.x, 2.5, en.z, 1.15);
          this.activeBossVfx.push(staggerFx);
          this.scene.add(staggerFx.root);
        } else if (
          en.worldBossId === 'brinemantle' &&
          (!prevBoss || (prevBoss.state === 'spawning' && en.state !== 'spawning'))
        ) {
          const mistFx = new BrinemantleBrinyMistBurstFX(en.x, 0.35, en.z, 1.4, 0.85);
          this.activeBossVfx.push(mistFx);
          this.scene.add(mistFx.root);
        }
        if (en.worldBossId === 'brinemantle' && mesh.consumeWorldBossMeleeStrike()) {
          const cleaveFx = new BrinemantleScepterCleaveArcFX(en.x, 0.25, en.z, en.aimAngle, 3.6);
          this.activeBossVfx.push(cleaveFx);
          this.scene.add(cleaveFx.root);
        }
        this.prevBossStates.set(en.id, { state: en.state, worldBossId: en.worldBossId });
      }
    }
    for (const id of this.prevBossStates.keys()) {
      if (!activeEnemyIds.has(id)) {
        this.prevBossStates.delete(id);
      }
    }
    const enemyFowActive =
      snapshot.fowMask !== undefined || snapshot.deadEnemyIds !== undefined;
    for (const [id, mesh] of this.enemyMeshes.entries()) {
      if (!activeEnemyIds.has(id)) {
        const last = this.enemyLastKnown.get(id);
        const lastX = last ? last.x : mesh.root.position.x;
        const lastZ = last ? last.z : mesh.root.position.z;
        const lastHp = last ? last.hp : 1;
        this.enemyLastKnown.delete(id);
        this.enemyMeshes.delete(id);

        if (
          shouldPlayEnemyDeath({
            id,
            fowActive: enemyFowActive,
            deadEnemyIds: snapshot.deadEnemyIds,
            lastX,
            lastZ,
            lastHp,
            isVisible: (x, z) => this.mistFogSystem.isWorldPointVisible(x, z),
          })
        ) {
          mesh.beginDeath();
          this.dyingEnemies.push(mesh);
        } else {
          // Exited active vision into FoW: rapid 0.25s scale/fade-out without death topple/SFX
          this.fadingOutEnemies.push({
            mesh,
            t: 0,
            startScale: mesh.root.scale.x || 1,
          });
        }
      }
    }
    for (let i = this.dyingEnemies.length - 1; i >= 0; i--) {
      const mesh = this.dyingEnemies[i];
      if (!mesh.updateDeath(dt)) {
        this.scene.remove(mesh.root);
        mesh.dispose();
        this.dyingEnemies.splice(i, 1);
      }
    }
    for (let i = this.fadingOutEnemies.length - 1; i >= 0; i--) {
      const entry = this.fadingOutEnemies[i];
      entry.t += dt;
      const k = Math.min(1, entry.t / FOW_FADE_OUT_SEC);
      entry.mesh.root.scale.setScalar(Math.max(0.001, entry.startScale * (1 - k)));
      if (k >= 1) {
        this.scene.remove(entry.mesh.root);
        entry.mesh.dispose();
        this.fadingOutEnemies.splice(i, 1);
      }
    }

    // 5. Sync Projectiles & Slash/Nova VFX
    const activeProjIds = new Set<string>();
    for (const pr of snapshot.projectiles) {
      activeProjIds.add(pr.id);
      let mesh = this.projectileMeshes.get(pr.id);
      if (!mesh) {
        let muzzleOrigin: THREE.Vector3 | undefined;
        if (
          pr.kind === 'arrow' ||
          pr.kind === 'hunters_mark' ||
          pr.kind === 'fireball' ||
          pr.kind === 'ice_shard' ||
          pr.kind === 'leech_bolt'
        ) {
          const ownerMesh = this.heroMeshes.get(pr.ownerId);
          if (ownerMesh && ownerMesh.getMuzzleWorldPosition(this.tmpMuzzlePos)) {
            muzzleOrigin = this.tmpMuzzlePos;
          }
        }
        mesh = new ProjectileMesh(pr, muzzleOrigin);
        this.projectileMeshes.set(pr.id, mesh);
        this.scene.add(mesh.root);
        if (pr.kind === 'frost_nova') {
          const novaFx = new FrostNovaShockwaveFX(pr.x, pr.z, pr.radius);
          this.activeFrostVfx.push(novaFx);
          this.scene.add(novaFx.root);
        }
      }
      mesh.sync(pr, dt);
    }
    for (const [id, mesh] of this.projectileMeshes.entries()) {
      if (!activeProjIds.has(id)) {
        if (mesh.getKind() === 'ice_shard') {
          const shatter = new FrostShatterBurstFX(
            mesh.root.position.x,
            mesh.root.position.y,
            mesh.root.position.z
          );
          this.activeFrostVfx.push(shatter);
          this.scene.add(shatter.root);
        }
        this.scene.remove(mesh.root);
        mesh.dispose();
        this.projectileMeshes.delete(id);
      }
    }

    // 6. Sync Ground Telegraphs & Earthquake Shockwaves
    const activeTgIds = new Set<string>();
    for (const tg of snapshot.telegraphs || []) {
      activeTgIds.add(tg.id);
      if (tg.kind === 'earthquake_shockwave') {
        if (!this.spawnedShockwaveIds.has(tg.id)) {
          this.spawnedShockwaveIds.add(tg.id);
          const fx = new EarthquakeShockwaveFX(tg.x, tg.z, tg.radius);
          this.activeShockwaves.push(fx);
          this.scene.add(fx.root);
          this.cameraShakeTimer = 0.36;
        }
        continue;
      }

      let mesh = this.telegraphMeshes.get(tg.id);
      if (!mesh) {
        mesh = new GroundTelegraphMesh(tg);
        this.telegraphMeshes.set(tg.id, mesh);
        this.scene.add(mesh.root);
      }
      mesh.sync(tg);
    }
    for (const [id, mesh] of this.telegraphMeshes.entries()) {
      if (!activeTgIds.has(id)) {
        this.scene.remove(mesh.root);
        mesh.dispose();
        this.telegraphMeshes.delete(id);
      }
    }
    for (const id of this.spawnedShockwaveIds) {
      if (!activeTgIds.has(id)) {
        this.spawnedShockwaveIds.delete(id);
      }
    }

    // Trigger custom GLSL World Boss VFX as telegraphs erupt/complete
    for (const [id, prevTg] of this.prevBossTelegraphs.entries()) {
      if (activeTgIds.has(id)) continue;
      if (prevTg.ttl <= 0.45 && !snapshot.miniboss?.defeated) {
        const ownerMesh = this.enemyMeshes.get(prevTg.ownerId);
        const ownerEnemy = activeBossMap.get(prevTg.ownerId);
        if (prevTg.kind === 'boss_frost_breath') {
          const arcRad = ((prevTg.arcDegrees ?? 76) * Math.PI) / 180;
          const breathFx = new SkaldVyrFrostBreathFX({
            range: prevTg.radius || 13.5,
            arcRadians: arcRad,
            duration: 1.45,
          });
          if (ownerMesh?.getWorldBossCastOrigin(this.tmpBossCastOrigin)) {
            breathFx.root.position.copy(this.tmpBossCastOrigin);
          } else {
            breathFx.root.position.set(prevTg.x, 1.85, prevTg.z);
          }
          breathFx.root.rotation.y = prevTg.angle ?? ownerEnemy?.aimAngle ?? 0;
          this.activeBossVfx.push(breathFx);
          this.scene.add(breathFx.root);
        } else if (prevTg.kind === 'boss_gale_buffet' || prevTg.kind === 'boss_glacial_spire') {
          const squallFx = new GlacialSquallVortexFX({
            x: prevTg.x,
            z: prevTg.z,
            radius: prevTg.kind === 'boss_gale_buffet' ? prevTg.radius || 10.5 : Math.max(2.6, prevTg.radius),
            duration: prevTg.kind === 'boss_gale_buffet' ? 1.55 : 0.95,
          });
          this.activeBossVfx.push(squallFx);
          this.scene.add(squallFx.root);
        } else if (prevTg.kind === 'tidal_edict') {
          const ringFx = new BrinemantleTidalRingFX(
            prevTg.x,
            prevTg.z,
            Math.max(3.6, (prevTg.radius || 2.0) * 2.1),
            0.95
          );
          const mistFx = new BrinemantleBrinyMistBurstFX(prevTg.x, 0.35, prevTg.z, 1.25, 0.85);
          this.activeBossVfx.push(ringFx, mistFx);
          this.scene.add(ringFx.root, mistFx.root);
        } else if (prevTg.kind === 'gilded_tithe') {
          const ringFx = new BrinemantleTidalRingFX(prevTg.x, prevTg.z, prevTg.radius || 3.0, 0.95);
          this.activeBossVfx.push(ringFx);
          this.scene.add(ringFx.root);
        } else if (prevTg.kind === 'drowned_grasp') {
          const kelpFx = new BrinemantleKelpTendrilSurgeFX(
            prevTg.x,
            prevTg.z,
            prevTg.radius || 2.8,
            1.25
          );
          this.activeBossVfx.push(kelpFx);
          this.scene.add(kelpFx.root);
        } else if (prevTg.kind === 'boss_cinder_lash') {
          const len = prevTg.length ?? 14.5;
          const ang = prevTg.angle ?? 0;
          if (!ownerMesh?.getWorldBossCastOrigin(this.tmpBossCastOrigin)) {
            this.tmpBossCastOrigin.set(
              prevTg.x - Math.sin(ang) * (len * 0.5),
              1.8,
              prevTg.z - Math.cos(ang) * (len * 0.5)
            );
          }
          this.tmpBossCastTarget.set(
            prevTg.x + Math.sin(ang) * (len * 0.5),
            0.65,
            prevTg.z + Math.cos(ang) * (len * 0.5)
          );
          const lashFx = new CinderLashFX(
            this.tmpBossCastOrigin,
            this.tmpBossCastTarget,
            0.72,
            0.55
          );
          this.activeBossVfx.push(lashFx);
          this.scene.add(lashFx.root);
        } else if (prevTg.kind === 'boss_superheated_nova') {
          const novaFx = new SuperheatedNovaFX(
            prevTg.x,
            prevTg.z,
            prevTg.radius || 11.2,
            ownerEnemy?.novaRampStacks ?? snapshot.miniboss?.novaRampStacks ?? 0
          );
          this.activeBossVfx.push(novaFx);
          this.scene.add(novaFx.root);
        }
      }
    }
    this.prevBossTelegraphs.clear();
    for (const tg of snapshot.telegraphs || []) {
      if (BOSS_CAST_TELEGRAPH_KINDS.has(tg.kind)) {
        this.prevBossTelegraphs.set(tg.id, { ...tg });
      }
    }

    for (const [tgId, fissureFx] of this.activeFissureVfx.entries()) {
      if (!activeTgIds.has(tgId) || !fissureFx.update(dt)) {
        this.scene.remove(fissureFx.root);
        fissureFx.dispose();
        this.activeFissureVfx.delete(tgId);
      }
    }

    for (let i = this.activeBossVfx.length - 1; i >= 0; i--) {
      const alive = this.activeBossVfx[i].update(dt);
      if (!alive) {
        this.scene.remove(this.activeBossVfx[i].root);
        this.activeBossVfx[i].dispose();
        this.activeBossVfx.splice(i, 1);
      }
    }

    for (let i = this.activeShockwaves.length - 1; i >= 0; i--) {
      const alive = this.activeShockwaves[i].update(dt);
      if (!alive) {
        this.scene.remove(this.activeShockwaves[i].root);
        this.activeShockwaves[i].dispose();
        this.activeShockwaves.splice(i, 1);
      }
    }

    for (let i = this.activeFrostVfx.length - 1; i >= 0; i--) {
      const alive = this.activeFrostVfx[i].update(dt);
      if (!alive) {
        this.scene.remove(this.activeFrostVfx[i].root);
        this.activeFrostVfx[i].dispose();
        this.activeFrostVfx.splice(i, 1);
      }
    }

    for (let i = this.activeLevelUpBursts.length - 1; i >= 0; i--) {
      const burst = this.activeLevelUpBursts[i];
      burst.age += dt;
      const t = Math.min(1, burst.age / burst.duration);
      const scale = 0.65 + t * 2.1;
      burst.group.scale.set(scale, 1 + t * 1.4, scale);
      burst.ringMat.opacity = (1 - t) * 0.88;
      burst.beamMat.opacity = (1 - t) * 0.42;
      if (t >= 1) {
        this.scene.remove(burst.group);
        burst.group.traverse((child) => {
          const m = child as THREE.Mesh;
          m.geometry?.dispose();
        });
        burst.ringMat.dispose();
        burst.beamMat.dispose();
        this.activeLevelUpBursts.splice(i, 1);
      }
    }

    // 7. Sync Loot & Power-Ups (including tile_scroll pickups!)
    const activeLootIds = new Set<string>();
    for (const lt of snapshot.loot) {
      activeLootIds.add(lt.id);
      let mesh = this.lootMeshes.get(lt.id);
      if (!mesh) {
        mesh = new LootMesh(lt);
        this.lootMeshes.set(lt.id, mesh);
        this.scene.add(mesh.root);
      }
      mesh.update(this.elapsed, lt, snapshot.matchState?.elapsedSec);
    }
    for (const [id, mesh] of this.lootMeshes.entries()) {
      if (!activeLootIds.has(id)) {
        this.scene.remove(mesh.root);
        mesh.dispose();
        this.lootMeshes.delete(id);
      }
    }

    // 8. Sync 3D Frontier Ghost Tiles & Live Hovered Preview during live overhead placement
    const activeGhostKeys = new Set<string>();
    const pCtx = this.placementCtx;
    if (pCtx) {
      const activeKey = this.hoveredSlotKey ?? pCtx.selectedSlotKey;
      let targetSlot: OpenExitSlot | null = null;
      let targetValid = false;

      for (const slot of pCtx.openExits) {
        const key = slotKeyOf(slot);
        activeGhostKeys.add(key);
        let ghost = this.frontierGhosts.get(key);
        if (!ghost || ghost.slot.requiredExits.join(',') !== slot.requiredExits.join(',')) {
          if (ghost) {
            this.scene.remove(ghost.root);
            disposeNonSharedTree(ghost.root);
          }
          ghost = new FrontierGhostMesh(slot);
          this.frontierGhosts.set(key, ghost);
          this.scene.add(ghost.root);
        }
        const valid = Boolean(
          pCtx.option && cardCanAttachToSlot(pCtx.option.baseExits, pCtx.rotation, slot)
        );
        const conns = pCtx.option
          ? countSlotConnections(pCtx.option.baseExits, pCtx.rotation, slot)
          : 0;
        const isTarget = key === activeKey;
        ghost.setVisualState(valid, isTarget, conns);
        ghost.update(this.elapsed);

        if (isTarget) {
          targetSlot = slot;
          targetValid = valid;
        }
      }

      if (pCtx.option && targetSlot) {
        this.hoverPreview.show(pCtx.option, targetSlot, pCtx.rotation, targetValid, {
          deckId: snapshot.lockedDeckId,
          existingTiles: snapshot.tiles,
        });
        this.hoverPreview.update(this.elapsed);
      } else {
        this.hoverPreview.hide();
      }
    } else {
      this.hoverPreview.hide();
    }

    for (const [key, ghost] of this.frontierGhosts.entries()) {
      if (!activeGhostKeys.has(key)) {
        this.scene.remove(ghost.root);
        disposeNonSharedTree(ghost.root);
        this.frontierGhosts.delete(key);
      }
    }

    // 9. Crucible (0,0) Sky-Zeppelin Boarding Zone Ring + Live Channel Arc
    if (zeppelinOverFountain || snapshot.matchState?.zeppelin?.active) {
      this.boardingZoneRing.visible = true;
      this.boardingZoneRing.position.set(
        snapshot.zeppelin.worldX,
        0.14,
        snapshot.zeppelin.worldZ
      );
      this.boardingZoneRing.scale.setScalar(1 + Math.sin(this.elapsed * 4.5) * 0.03);

      const zChannel = snapshot.matchState?.zeppelin;
      if (zChannel && zChannel.channelingHeroId && zChannel.progress > 0.02) {
        const ratio = Math.max(0.02, Math.min(1, zChannel.progress / Math.max(0.1, zChannel.duration)));
        this.boardingProgressMat.color.setHex(
          zChannel.channelingTeam === 'cobalt' ? 0x2b7ce9 : 0xd93829
        );
        (this.boardingZoneRing.material as THREE.MeshBasicMaterial).color.setHex(
          zChannel.channelingTeam === 'cobalt' ? 0x2b7ce9 : 0xd93829
        );
        if (Math.abs(ratio - this.boardingProgressRatio) > 0.025) {
          this.boardingProgressRatio = ratio;
          this.boardingProgressGroup.clear();
          const arcGeo = new THREE.RingGeometry(6.9, 8.05, 48, 1, 0, Math.PI * 2 * ratio);
          arcGeo.rotateX(-Math.PI / 2);
          const arcMesh = new THREE.Mesh(arcGeo, this.boardingProgressMat);
          this.boardingProgressGroup.add(arcMesh);
        }
        this.boardingProgressGroup.position.set(
          snapshot.zeppelin.worldX,
          0.17,
          snapshot.zeppelin.worldZ
        );
        this.boardingProgressGroup.visible = true;
      } else {
        this.boardingProgressGroup.visible = false;
        this.boardingProgressRatio = -1;
        (this.boardingZoneRing.material as THREE.MeshBasicMaterial).color.setHex(0x38bdf8);
      }
    } else {
      this.boardingZoneRing.visible = false;
      this.boardingProgressGroup.visible = false;
    }

    // 9B. Sync 2v2 Territory Banners, Contested Objective, and Dropped Boarding Pass
    const activeBannerTileIds = new Set<string>();
    // Banners need you and the heroes they aim at: for their range ring and aim line
    const bannerCtx = {
      localPlayerId,
      localX: localPlayer ? localPlayer.x : null,
      localZ: localPlayer ? localPlayer.z : null,
      heroPosition: (id: string) => {
        const hero = this.heroMeshes.get(id);
        return hero && hero.root.visible ? hero.root.position : undefined;
      },
    };
    for (const tile of snapshot.tiles) {
      if (tile.owner !== 'neutral' && tile.bannerHp > 0 && tile.collapseState !== 'collapsed') {
        activeBannerTileIds.add(tile.id);
        let bMesh = this.bannerMeshes.get(tile.id);
        if (!bMesh) {
          bMesh = new TeamBannerMesh(tile);
          this.bannerMeshes.set(tile.id, bMesh);
          this.scene.add(bMesh.root);
        }
        bMesh.sync(tile, this.elapsed, bannerCtx);
      }
    }
    for (const [tid, bMesh] of this.bannerMeshes.entries()) {
      if (!activeBannerTileIds.has(tid)) {
        this.scene.remove(bMesh.root);
        disposeRemovedBannerRoot(bMesh.root);
        this.bannerMeshes.delete(tid);
      }
    }

    const activeObj = snapshot.matchState?.activeObjective || null;
    if (activeObj) {
      if (!this.objectiveMesh) {
        this.objectiveMesh = new ObjectiveMesh(activeObj);
        this.scene.add(this.objectiveMesh.root);
      }
      this.objectiveMesh.sync(activeObj, this.elapsed);
    } else if (this.objectiveMesh) {
      this.scene.remove(this.objectiveMesh.root);
      disposeNonSharedTree(this.objectiveMesh.root);
      this.objectiveMesh = null;
    }

    this.boardingPassMesh.sync(snapshot.matchState?.boardingPass?.pos || null, this.elapsed);

    // 10. Angled Isometric 3/4 MOBA Follow Camera + Smooth Live Overhead Tactical Camera
    const isPrePlay =
      snapshot.phase === 'lobby' ||
      snapshot.phase === 'deck_vote' ||
      snapshot.phase === 'opening_draft';
    const isCountdown = snapshot.phase === 'countdown';

    const fallbackX =
      localPlayer?.team === 'cobalt' ? TILE_WORLD_SIZE * 2 : localPlayer?.team === 'crimson' ? -TILE_WORLD_SIZE * 2 : 0;
    const combatTrackingActive = Boolean(
      localPlayer && !isPrePlay && !isCountdown && localPlayer.respawnTimer <= 0
    );
    const leadAllowed = Boolean(
      combatTrackingActive &&
        !this.placementCtx &&
        !localPlayer?.isPlacingTile &&
        !localPlayer?.extracted &&
        !this.debugCameraFocus &&
        this.cursorLeadEnabled
    );
    const desiredLead = computeBoundedCursorLead(
      localPlayer?.x ?? fallbackX,
      localPlayer?.z ?? 0,
      aimRay.aimWorldX,
      aimRay.aimWorldZ,
      leadAllowed,
      MAX_CAMERA_CURSOR_LEAD,
      this.tmpCursorLead
    );
    const leadLerp = Math.min(1, dt * 7.5);
    this.cursorLeadOffset.x += (desiredLead.x - this.cursorLeadOffset.x) * leadLerp;
    this.cursorLeadOffset.z += (desiredLead.z - this.cursorLeadOffset.z) * leadLerp;
    const leadMag = Math.hypot(this.cursorLeadOffset.x, this.cursorLeadOffset.z);
    if (leadMag > MAX_CAMERA_CURSOR_LEAD) {
      const clampScale = MAX_CAMERA_CURSOR_LEAD / leadMag;
      this.cursorLeadOffset.x *= clampScale;
      this.cursorLeadOffset.z *= clampScale;
    }

    const targetX = combatTrackingActive
      ? localPlayer!.x + this.cursorLeadOffset.x
      : fallbackX;
    const targetZ = combatTrackingActive
      ? localPlayer!.z + this.cursorLeadOffset.z
      : 0;

    const camLerp = Math.min(1, dt * 8.5);
    if (this.debugCameraFocus) {
      // Developer aid: look at a chosen spot instead of following the hero
      this.cameraTarget.x = this.debugCameraFocus.x;
      this.cameraTarget.z = this.debugCameraFocus.z;
    } else {
      this.cameraTarget.x += (targetX - this.cameraTarget.x) * camLerp;
      this.cameraTarget.z += (targetZ - this.cameraTarget.z) * camLerp;
    }

    let camOffset = { y: 27.0, z: 22.0 };
    if (isPrePlay && !this.placementCtx) {
      camOffset = { y: 25.0, z: 24.0 };
    } else if (isCountdown) {
      // Dramatic zoom-in from high overview down toward the Fountain during the 5-to-1 countdown!
      const t = Math.max(0, Math.min(1, snapshot.countdownSeconds / 5.0));
      camOffset = {
        y: 27.0 + t * 28.0,
        z: 22.0 + t * 24.0,
      };
    }

    const ptState = this.phaseTransition.sync(snapshot.matchState, snapshot.tiles, dt);

    let shakeX = 0;
    let shakeY = 0;
    if (this.cameraShakeTimer > 0 && !this.phaseTransition.reducedMotion) {
      this.cameraShakeTimer = Math.max(0, this.cameraShakeTimer - dt);
      const amp = (this.cameraShakeTimer / 0.36) * 0.65;
      shakeX = (Math.random() - 0.5) * amp;
      shakeY = (Math.random() - 0.5) * amp;
    }
    if (ptState.cameraTrauma > 0) {
      shakeX += Math.sin(this.elapsed * 42.0) * ptState.cameraTrauma;
      shakeY += Math.cos(this.elapsed * 37.0) * ptState.cameraTrauma * 0.65;
    }

    // Smooth blend into pulled-back overhead tactical view during tile placement
    const blendTarget = this.placementCtx ? 1 : 0;
    this.placementBlend += (blendTarget - this.placementBlend) * Math.min(1, dt * 6.5);
    const sb = this.placementBlend * this.placementBlend * (3 - 2 * this.placementBlend);

    // Compute world-space bounding box of placed tiles + frontier slots
    let minX = 0;
    let maxX = 0;
    let minZ = 0;
    let maxZ = 0;
    let hasBounds = false;
    for (const tile of snapshot.tiles) {
      const wx = tile.gridX * TILE_WORLD_SIZE;
      const wz = tile.gridZ * TILE_WORLD_SIZE;
      if (!hasBounds) {
        minX = maxX = wx;
        minZ = maxZ = wz;
        hasBounds = true;
      } else {
        minX = Math.min(minX, wx);
        maxX = Math.max(maxX, wx);
        minZ = Math.min(minZ, wz);
        maxZ = Math.max(maxZ, wz);
      }
    }
    if (this.placementCtx) {
      for (const slot of this.placementCtx.openExits) {
        const wx = slot.gridX * TILE_WORLD_SIZE;
        const wz = slot.gridZ * TILE_WORLD_SIZE;
        if (!hasBounds) {
          minX = maxX = wx;
          minZ = maxZ = wz;
          hasBounds = true;
        } else {
          minX = Math.min(minX, wx);
          maxX = Math.max(maxX, wx);
          minZ = Math.min(minZ, wz);
          maxZ = Math.max(maxZ, wz);
        }
      }
    }

    this.overheadCenter.set((minX + maxX) * 0.5, 0, (minZ + maxZ) * 0.5);
    this.panClampHalfX = Math.max(TILE_WORLD_SIZE * 1.5, (maxX - minX) * 0.5 + TILE_WORLD_SIZE * 1.2);
    this.panClampHalfZ = Math.max(TILE_WORLD_SIZE * 1.5, (maxZ - minZ) * 0.5 + TILE_WORLD_SIZE * 1.2);
    const span = Math.max(
      maxX - minX + TILE_WORLD_SIZE * 1.4,
      maxZ - minZ + TILE_WORLD_SIZE * 1.4,
      TILE_WORLD_SIZE * 3.0
    );
    this.overheadHeight = THREE.MathUtils.clamp(span * 0.92, 92, 240);

    const combatCamX =
      this.cameraTarget.x - camOffset.z * Math.SQRT1_2 + shakeX * Math.SQRT1_2;
    const combatCamY = camOffset.y + shakeY;
    const combatCamZ =
      this.cameraTarget.z + camOffset.z * Math.SQRT1_2 + shakeX * Math.SQRT1_2;

    const overLookX = this.overheadCenter.x + this.panOffsetX;
    const overLookZ = this.overheadCenter.z + this.panOffsetZ;
    const overTilt = this.overheadHeight * 0.24 * Math.SQRT1_2;
    const overCamX = overLookX - overTilt;
    const overCamY = this.overheadHeight;
    const overCamZ = overLookZ + overTilt;

    this.camera.position.set(
      THREE.MathUtils.lerp(combatCamX, overCamX, sb),
      THREE.MathUtils.lerp(combatCamY, overCamY, sb),
      THREE.MathUtils.lerp(combatCamZ, overCamZ, sb)
    );
    this.lookTarget.set(
      THREE.MathUtils.lerp(this.cameraTarget.x, overLookX, sb),
      THREE.MathUtils.lerp(0.6, 0, sb),
      THREE.MathUtils.lerp(this.cameraTarget.z, overLookZ, sb)
    );
    this.camera.lookAt(this.lookTarget);

    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.density = THREE.MathUtils.lerp(
        this.activeAtmosphere.fogDensity * ptState.fogDensityMult,
        0.0009,
        this.placementBlend
      );
    }

    // Apply non-blocking Act 1->2 / Act 2->3 subtle lighting shift & motion-safe FOV pulse
    this.dirLight.intensity = this.activeAtmosphere.keyLightIntensity * ptState.keyIntensityMult;
    this.rimLight.intensity = this.activeAtmosphere.rimLightIntensity + ptState.rimIntensityAdd;
    this.rimLight.color.setHex(this.activeAtmosphere.rimLightColor);
    if (ptState.rimTintHex !== null && ptState.rimTintMix > 0) {
      this.tmpRimColor.setHex(ptState.rimTintHex);
      this.rimLight.color.lerp(this.tmpRimColor, ptState.rimTintMix);
    }
    const targetFov = BASE_CAMERA_FOV + ptState.fovPulseDeg * (1 - sb);
    if (Math.abs(this.camera.fov - targetFov) > 0.002) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.placementCtx) {
      this.updateHoveredSlotFromMouse();
    }

    this.updateAmbientWeather(dt);

    this.dirLight.position.set(this.cameraTarget.x + 22, 38, this.cameraTarget.z + 18);
    this.dirLight.target.position.set(this.cameraTarget.x, 0, this.cameraTarget.z);
    this.dirLight.target.updateMatrixWorld();

    // Smoothly lerp the single pooled focal PointLight toward the local hero's current tile landmark
    const focusX = localPlayer ? localPlayer.x : this.cameraTarget.x;
    const focusZ = localPlayer ? localPlayer.z : this.cameraTarget.z;
    const heroGridX = Math.round(focusX / TILE_WORLD_SIZE);
    const heroGridZ = Math.round(focusZ / TILE_WORLD_SIZE);
    let currentTile: TileData | undefined;
    for (const t of snapshot.tiles) {
      if (t.gridX === heroGridX && t.gridZ === heroGridZ) {
        currentTile = t;
        break;
      }
    }
    if (currentTile) {
      const originX = currentTile.gridX * TILE_WORLD_SIZE;
      const originZ = currentTile.gridZ * TILE_WORLD_SIZE;
      const cp = currentTile.obstacles.find((o) => o.kind === 'centrepiece');
      this.tmpFocalLightTarget.set(
        originX + (cp ? cp.x : 0),
        3.6,
        originZ + (cp ? cp.z : 0)
      );
      this.focalLandmarkLight.position.lerp(
        this.tmpFocalLightTarget,
        Math.min(1, Math.max(0.02, dt * 4.5))
      );
      const flicker = 0.92 + Math.sin(this.elapsed * 3.1) * 0.08;
      this.focalLandmarkLight.intensity =
        FOCAL_LANDMARK_LIGHT_BASE_INTENSITY * flicker * (1 - sb * 0.7);
    } else {
      this.focalLandmarkLight.intensity = 0;
    }
  }

  public spawnLevelUpBurst(x: number, z: number, colorHex = 0xfde047): void {
    const group = new THREE.Group();
    group.position.set(x, 0.08, z);

    const ringGeo = new THREE.RingGeometry(0.95, 1.45, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);

    const beamGeo = new THREE.CylinderGeometry(0.85, 1.05, 5.0, 20, 1, true);
    beamGeo.translate(0, 2.5, 0);
    const beamMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);

    group.add(ring, beam);
    this.scene.add(group);
    this.activeLevelUpBursts.push({
      group,
      ringMat,
      beamMat,
      age: 0,
      duration: 0.9,
    });
  }

  public getPhaseTransitionState(): Readonly<PhaseTransitionVisualState> {
    return this.phaseTransition.getState();
  }

  public triggerPhaseTransitionCue(kind: PhaseTransitionCueKind): void {
    this.phaseTransition.trigger(kind);
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    for (const group of this.tileGroups.values()) {
      this.scene.remove(group.root);
      group.dispose();
    }
    this.tileGroups.clear();
    for (const hero of this.heroMeshes.values()) {
      this.scene.remove(hero.root);
      hero.dispose();
    }
    this.heroMeshes.clear();
    for (const fadingHero of this.fadingOutHeroes.values()) {
      this.scene.remove(fadingHero.mesh.root);
      fadingHero.mesh.dispose();
    }
    this.fadingOutHeroes.clear();
    for (const spawner of this.spawnerMeshes.values()) {
      this.scene.remove(spawner.root);
      disposeNonSharedTree(spawner.root);
    }
    this.spawnerMeshes.clear();
    for (const camp of this.crumblingCamps) {
      this.scene.remove(camp.root);
      disposeNonSharedTree(camp.root);
    }
    this.crumblingCamps.length = 0;
    for (const enemy of this.enemyMeshes.values()) {
      this.scene.remove(enemy.root);
      enemy.dispose();
    }
    this.enemyMeshes.clear();
    this.enemyLastKnown.clear();
    for (const dying of this.dyingEnemies) {
      this.scene.remove(dying.root);
      dying.dispose();
    }
    this.dyingEnemies.length = 0;
    for (const fading of this.fadingOutEnemies) {
      this.scene.remove(fading.mesh.root);
      fading.mesh.dispose();
    }
    this.fadingOutEnemies.length = 0;
    for (const res of this.resourceMeshes.values()) {
      this.scene.remove(res.root);
      res.dispose();
    }
    this.resourceMeshes.clear();
    for (const sh of this.shrineMeshes.values()) {
      this.scene.remove(sh.root);
      sh.dispose();
    }
    this.shrineMeshes.clear();
    for (const proj of this.projectileMeshes.values()) {
      this.scene.remove(proj.root);
      proj.dispose();
    }
    this.projectileMeshes.clear();
    for (const tg of this.telegraphMeshes.values()) {
      this.scene.remove(tg.root);
      tg.dispose();
    }
    this.telegraphMeshes.clear();
    for (const sw of this.activeShockwaves) {
      this.scene.remove(sw.root);
      sw.dispose();
    }
    this.activeShockwaves.length = 0;
    for (const fx of this.activeFrostVfx) {
      this.scene.remove(fx.root);
      fx.dispose();
    }
    this.activeFrostVfx.length = 0;
    for (const fx of this.activeBossVfx) {
      this.scene.remove(fx.root);
      fx.dispose();
    }
    this.activeBossVfx.length = 0;
    for (const fissureFx of this.activeFissureVfx.values()) {
      this.scene.remove(fissureFx.root);
      fissureFx.dispose();
    }
    this.activeFissureVfx.clear();
    this.prevBossTelegraphs.clear();
    this.prevBossStates.clear();
    for (const lt of this.lootMeshes.values()) {
      this.scene.remove(lt.root);
      lt.dispose();
    }
    this.lootMeshes.clear();
    for (const bMesh of this.bannerMeshes.values()) {
      this.scene.remove(bMesh.root);
      disposeRemovedBannerRoot(bMesh.root);
    }
    this.bannerMeshes.clear();
    for (const ghost of this.frontierGhosts.values()) {
      this.scene.remove(ghost.root);
      disposeNonSharedTree(ghost.root);
    }
    this.frontierGhosts.clear();
    if (this.objectiveMesh) {
      this.scene.remove(this.objectiveMesh.root);
      disposeNonSharedTree(this.objectiveMesh.root);
      this.objectiveMesh = null;
    }
    this.mistFogSystem.dispose();
    this.weatherGeo.dispose();
    this.weatherMat.dispose();
    this.weatherTex.dispose();
    this.envRenderTarget?.dispose();
    this.stealthCue.geometry.dispose();
    this.stealthCueMat.dispose();
    this.localAimTelegraph.dispose();
    this.targetHoverHighlighter.dispose();
    this.scene.remove(this.localAimTelegraph.root);
    this.scene.remove(this.targetHoverHighlighter.root);
    this.scene.remove(this.focalLandmarkLight);
  }
}
