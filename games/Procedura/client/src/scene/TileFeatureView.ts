import * as THREE from 'three';
import type { DeckThemeId, TileData, TileFeatureKind, TileFeatureState } from '../../../shared/protocol';
import { TILE_FEATURE_CONFIG } from '../../../shared/tileFeatures';
import { SetPieces } from './SetPieces';
import {
  buildLaunchArcRibbonGeometry,
  createAlchemyFrothMaterial,
  createBoilerSteamPlumeMaterial,
  createBoilerVentGrateMaterial,
  createCausticBrineWaveMaterial,
  createLaunchArcRibbonMaterial,
  createLaunchTelegraphMaterial,
  createMoltenSlagPoolMaterial,
  createPerimeterAuraMaterial,
  createScoutingWavefrontMaterial,
  createSlipstreamChevronRingMaterial,
} from './TileFeatureShaders';
import { WorldProps } from './WorldProps';
import { frostpeakSpireDioramaFactory } from './decks/frostpeakSpireDioramas';
import { ironpeakDelveDioramaFactory } from './decks/ironpeakDelveDioramas';
import { sunkenEmpireDioramaFactory } from './decks/sunkenEmpireDioramas';
import type { DeckDioramaFactory } from './decks/types';

/**
 * Draws a tile's interactive set-pieces & Wave B Special Spots and animates their state changes
 * using custom GLSL ShaderMaterials (zero unshaded flat primitive stand-ins) and
 * burnished antique-brass interactive prop silhouettes.
 *
 * Supports all 18 TileFeatureKinds:
 *  - Legacy + Wave 5: glowcap_brush, tippable_brazier, alchemy_vat, breakable_stall,
 *    toppling_statue, colonnade, slag_crucible, steam_vent, ice_sheet, signal_beacon, tidal_sluice
 *  - Wave B Special Spots: choke_switch, rhythmic_hazard, terrain_gizmo, scout_bell,
 *    bargain_kiosk, destructible_barricade, directional_vane
 */

// ---- Tunables -------------------------------------------------------------------------------
const STATUE_FALL_SEC = 0.35;
const TIPPED_LEAN = 1.3;
const STAND_BACK_UP_SEC = 1.0;
const TOPPLE_HINT_LEAN = 0.14;

const BRUSH_PRIMARY_HEX = 0x14b8a6;
const BRUSH_ACCENT_HEX = 0x67e8f9;
const ICE_PRIMARY_HEX = 0x0284c7;
const ICE_ACCENT_HEX = 0xbae6fd;
const COLONNADE_PRIMARY_HEX = 0xc9963e;
const COLONNADE_ACCENT_HEX = 0xfef08a;
const BRASS_IDLE_PRIMARY = 0xc9963e;
const BRASS_IDLE_ACCENT = 0xfde68a;

const FEATURE_FACTORIES: Partial<Record<DeckThemeId, DeckDioramaFactory>> = {
  ironpeak_delve: ironpeakDelveDioramaFactory,
  frostpeak_spire: frostpeakSpireDioramaFactory,
  sunken_empire: sunkenEmpireDioramaFactory,
};

interface FeatureEntry {
  kind: TileFeatureKind;
  lastPhase: TileFeatureState['phase'] | null;
  phaseStart: number;
  extras: THREE.Object3D[];
  ownedGeos: THREE.BufferGeometry[];
  ownedMats: THREE.ShaderMaterial[];
  idleShimmerMat?: THREE.ShaderMaterial;
  propGroup?: THREE.Group;
  propSpinner?: THREE.Group;
  propGlow?: THREE.Object3D | null;
  puddle?: THREE.Mesh;
  puddleShaderMat?: THREE.ShaderMaterial;
  puddleFire?: THREE.Group;
  fxGroup?: THREE.Group;
  fxShaderMat?: THREE.ShaderMaterial;
  secondaryShaderMat?: THREE.ShaderMaterial;
  grateMesh?: THREE.Mesh;
  plumeMesh?: THREE.Mesh;
  landingRingMesh?: THREE.Mesh;
  launchArcMesh?: THREE.Mesh;
  slipstreamMesh?: THREE.Mesh;
  wreck?: THREE.Group;
  fallen?: THREE.Group;
}

/** Props the tile builder tags so this class can pose them. */
export interface PosableObstacle {
  body?: THREE.Object3D;
  glow?: THREE.Object3D | null;
  tip?: THREE.Object3D;
  figure?: THREE.Object3D;
  facing?: number;
  update?: (elapsed: number) => void;
}

function hashId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

/** Creates a UV-mapped flat ground quad sized to diameter `radius * 2` for radial GLSL shaders. */
function createGroundQuadGeo(radius: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2, 1, 1);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/** Creates an open-ended tapered plume shell for volumetric rising steam/smoke shaders. */
function createSteamPlumeGeo(radius: number, height: number): THREE.CylinderGeometry {
  const geo = new THREE.CylinderGeometry(radius * 0.85, radius * 0.36, height, 18, 6, true);
  geo.translate(0, height * 0.5, 0);
  return geo;
}

export class TileFeatureView {
  private readonly entries = new Map<string, FeatureEntry>();
  private readonly tmpVec = new THREE.Vector3();

  constructor(
    private readonly tileRoot: THREE.Group,
    private readonly tileWorldX: number,
    private readonly tileWorldZ: number,
    private readonly deckId: DeckThemeId = 'emerald_weald',
    private readonly tileData?: TileData
  ) {}

  public sync(
    features: TileFeatureState[] | undefined,
    obstacleProps: Map<string, THREE.Group>,
    elapsed: number
  ): void {
    if (!features) return;
    for (const f of features) {
      let entry = this.entries.get(f.id);
      if (!entry) {
        entry = {
          kind: f.kind,
          lastPhase: null,
          phaseStart: -999,
          extras: [],
          ownedGeos: [],
          ownedMats: [],
        };
        this.entries.set(f.id, entry);
        this.mountInitialFeatureVisuals(f, entry);
      }

      if (entry.lastPhase !== f.phase) {
        entry.phaseStart = entry.lastPhase === null ? -999 : elapsed;
        entry.lastPhase = f.phase;
      }

      // Advance shared idle brass shimmer / perimeter aura shader time
      if (entry.idleShimmerMat) {
        entry.idleShimmerMat.uniforms.uTime.value = elapsed;
      }

      const prop = f.obstacleId ? obstacleProps.get(f.obstacleId) : undefined;
      const pose = prop ? (prop.userData as PosableObstacle) : undefined;
      pose?.update?.(elapsed);

      this.tmpVec.set(f.x - this.tileWorldX, 0, f.z - this.tileWorldZ);
      const lx = this.tmpVec.x;
      const lz = this.tmpVec.z;

      switch (f.kind) {
        case 'tippable_brazier':
        case 'alchemy_vat':
        case 'slag_crucible':
          this.syncPuddleProp(f, entry, pose, lx, lz, elapsed);
          break;
        case 'breakable_stall':
          if (f.phase === 'spent' && !entry.wreck) {
            entry.wreck = SetPieces.create('stall_wreck', this.deckId).group;
            entry.wreck.position.set(lx, 0, lz);
            entry.wreck.rotation.y = (hashId(f.id) % 628) / 100;
            this.tileRoot.add(entry.wreck);
          }
          break;
        case 'toppling_statue':
          this.syncStatue(f, entry, pose, lx, lz, elapsed);
          break;
        case 'steam_vent':
          this.syncSteamVent(f, entry, pose, lx, lz, elapsed);
          break;
        case 'signal_beacon':
          this.syncSignalBeacon(f, entry, pose, lx, lz, elapsed);
          break;
        case 'tidal_sluice':
          this.syncTidalSluice(f, entry, pose, lx, lz, elapsed);
          break;
        case 'choke_switch':
          this.syncChokeSwitch(f, entry, elapsed);
          break;
        case 'rhythmic_hazard':
          this.syncRhythmicHazard(f, entry, elapsed);
          break;
        case 'terrain_gizmo':
          this.syncTerrainGizmo(f, entry, elapsed);
          break;
        case 'scout_bell':
          this.syncScoutBell(f, entry, elapsed);
          break;
        case 'bargain_kiosk':
          this.syncBargainKiosk(f, entry, elapsed);
          break;
        case 'destructible_barricade':
          this.syncDestructibleBarricade(f, entry, elapsed);
          break;
        case 'directional_vane':
          this.syncDirectionalVane(f, entry, elapsed);
          break;
        case 'glowcap_brush':
        case 'ice_sheet':
        case 'colonnade':
          break;
      }
    }
  }

  private mountInitialFeatureVisuals(f: TileFeatureState, entry: FeatureEntry): void {
    switch (f.kind) {
      case 'glowcap_brush':
        this.buildBrush(f, entry);
        break;
      case 'ice_sheet':
        this.buildIceSheet(f, entry);
        break;
      case 'colonnade':
        this.buildColonnadeHalo(f, entry);
        break;
      case 'choke_switch':
        this.buildChokeSwitch(f, entry);
        break;
      case 'rhythmic_hazard':
        this.buildRhythmicHazard(f, entry);
        break;
      case 'terrain_gizmo':
        this.buildTerrainGizmo(f, entry);
        break;
      case 'scout_bell':
        this.buildScoutBell(f, entry);
        break;
      case 'bargain_kiosk':
        this.buildBargainKiosk(f, entry);
        break;
      case 'destructible_barricade':
        this.buildDestructibleBarricade(f, entry);
        break;
      case 'directional_vane':
        this.buildDirectionalVane(f, entry);
        break;
      default:
        break;
    }
  }

  /** Helper: mounts a subtle burnished antique-brass GLSL idle shimmer under an interactive spot. */
  private mountInteractiveBrassShimmer(
    entry: FeatureEntry,
    lx: number,
    lz: number,
    radius: number,
    primaryHex = BRASS_IDLE_PRIMARY,
    accentHex = BRASS_IDLE_ACCENT
  ): void {
    const geo = createGroundQuadGeo(Math.max(1.4, radius));
    const mat = createPerimeterAuraMaterial(primaryHex, accentHex, 0.56, 0.76, 3.0);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(lx, 0.055, lz);
    this.tileRoot.add(mesh);
    entry.idleShimmerMat = mat;
    entry.extras.push(mesh);
    entry.ownedGeos.push(geo);
    entry.ownedMats.push(mat);
  }

  /** Subtle deterministic variant yaw/scale offset from variantTag + feature id for twin cards. */
  private variantYaw(f: TileFeatureState): number {
    const seed = hashId(`${f.variantTag ?? ''}:${f.id}`);
    return f.angle !== 0 ? f.angle : ((seed % 628) / 100);
  }

  // ---- Legacy + Wave 5 Set-Pieces (Upgraded to Pure Custom GLSL) ------------------------------

  private buildBrush(f: TileFeatureState, entry: FeatureEntry): void {
    const lx = f.x - this.tileWorldX;
    const lz = f.z - this.tileWorldZ;
    const brush = SetPieces.create('glowcap_brush', this.deckId).group;
    brush.position.set(lx, 0, lz);
    brush.rotation.y = this.variantYaw(f);
    this.tileRoot.add(brush);

    const auraGeo = createGroundQuadGeo(f.radius);
    const auraMat = createPerimeterAuraMaterial(BRUSH_PRIMARY_HEX, BRUSH_ACCENT_HEX, 0.34, 0.88, 2.0);
    const aura = new THREE.Mesh(auraGeo, auraMat);
    aura.position.set(lx, 0.06, lz);
    this.tileRoot.add(aura);

    entry.idleShimmerMat = auraMat;
    entry.extras.push(brush, aura);
    entry.ownedGeos.push(auraGeo);
    entry.ownedMats.push(auraMat);
  }

  private buildIceSheet(f: TileFeatureState, entry: FeatureEntry): void {
    const lx = f.x - this.tileWorldX;
    const lz = f.z - this.tileWorldZ;
    const factory = FEATURE_FACTORIES[this.deckId];
    const custom =
      factory && this.tileData
        ? factory.createFeatureProp?.('ice_sheet', { deckId: this.deckId, tile: this.tileData })
        : null;
    const sheetGroup = custom ? custom.group : SetPieces.create('ice_sheet', this.deckId).group;
    sheetGroup.position.set(lx, 0, lz);
    sheetGroup.rotation.y = this.variantYaw(f);
    this.tileRoot.add(sheetGroup);

    const auraGeo = createGroundQuadGeo(f.radius);
    const auraMat = createPerimeterAuraMaterial(ICE_PRIMARY_HEX, ICE_ACCENT_HEX, 0.44, 0.86, 2.4);
    const aura = new THREE.Mesh(auraGeo, auraMat);
    aura.position.set(lx, 0.06, lz);
    this.tileRoot.add(aura);

    entry.idleShimmerMat = auraMat;
    entry.extras.push(sheetGroup, aura);
    entry.ownedGeos.push(auraGeo);
    entry.ownedMats.push(auraMat);
  }

  private buildColonnadeHalo(f: TileFeatureState, entry: FeatureEntry): void {
    const lx = f.x - this.tileWorldX;
    const lz = f.z - this.tileWorldZ;
    const auraGeo = createGroundQuadGeo(f.radius);
    const auraMat = createPerimeterAuraMaterial(COLONNADE_PRIMARY_HEX, COLONNADE_ACCENT_HEX, 0.28, 0.84, 1.8);
    const aura = new THREE.Mesh(auraGeo, auraMat);
    aura.position.set(lx, 0.05, lz);
    this.tileRoot.add(aura);

    entry.idleShimmerMat = auraMat;
    entry.extras.push(aura);
    entry.ownedGeos.push(auraGeo);
    entry.ownedMats.push(auraMat);
  }

  private syncPuddleProp(
    f: TileFeatureState,
    entry: FeatureEntry,
    pose: PosableObstacle | undefined,
    lx: number,
    lz: number,
    elapsed: number
  ): void {
    const isFiery = f.kind === 'tippable_brazier' || f.kind === 'slag_crucible';
    const tipped = f.phase === 'active' || (f.phase === 'spent' && f.timer > STAND_BACK_UP_SEC);

    if (pose?.body) {
      pose.body.rotation.order = 'YXZ';
      if (tipped) {
        pose.body.rotation.y = Math.atan2(f.fxX - f.x, f.fxZ - f.z);
        pose.body.rotation.x = TIPPED_LEAN;
      } else {
        pose.body.rotation.set(0, 0, 0);
      }
    }
    if (pose?.glow) pose.glow.visible = f.phase === 'ready';

    if (f.phase === 'active') {
      if (!entry.puddle) {
        const geo = createGroundQuadGeo(f.radius * 1.08);
        const mat = isFiery
          ? createMoltenSlagPoolMaterial(
              f.kind === 'slag_crucible' ? 0x1c1214 : 0x2d1610,
              f.kind === 'slag_crucible' ? 0xff5a1f : 0xf97316,
              0xfef08a
            )
          : createAlchemyFrothMaterial(0x0f766e, 0x4ade80);
        entry.puddleShaderMat = mat;
        entry.puddle = new THREE.Mesh(geo, mat);
        this.tileRoot.add(entry.puddle);
        entry.ownedGeos.push(geo);
        entry.ownedMats.push(mat);

        if (isFiery) {
          entry.puddleFire = new THREE.Group();
          for (let i = 0; i < 3; i++) {
            const fire = SetPieces.create('flame_wall', this.deckId).group;
            fire.rotation.y = (i * Math.PI) / 3;
            fire.scale.set(f.radius / 1.9, 0.75, 1);
            entry.puddleFire.add(fire);
          }
          this.tileRoot.add(entry.puddleFire);
        }
      }
      const px = lx + (f.fxX - f.x);
      const pz = lz + (f.fxZ - f.z);
      const fade = Math.min(1, Math.max(0.15, f.timer / 1.0));
      entry.puddle.visible = true;
      entry.puddle.position.set(px, 0.07, pz);
      if (entry.puddleShaderMat) {
        entry.puddleShaderMat.uniforms.uTime.value = elapsed;
        entry.puddleShaderMat.uniforms.uOpacity.value = 0.92 * fade;
      }
      if (entry.puddleFire) {
        entry.puddleFire.visible = true;
        entry.puddleFire.position.set(px, 0, pz);
        entry.puddleFire.scale.y = (0.85 + Math.sin(elapsed * 13) * 0.15) * fade;
        entry.puddleFire.rotation.y = elapsed * 0.4;
      }
    } else {
      if (entry.puddle) entry.puddle.visible = false;
      if (entry.puddleFire) entry.puddleFire.visible = false;
    }
  }

  private syncSteamVent(
    f: TileFeatureState,
    entry: FeatureEntry,
    pose: PosableObstacle | undefined,
    lx: number,
    lz: number,
    elapsed: number
  ): void {
    if (pose?.glow) {
      pose.glow.visible = f.phase !== 'spent';
    }
    if (f.phase === 'active') {
      if (!entry.fxGroup) {
        entry.fxGroup = new THREE.Group();
        const grateGeo = createGroundQuadGeo(f.radius);
        const grateMat = createBoilerVentGrateMaterial();
        const plumeGeo = createSteamPlumeGeo(f.radius * 0.72, 3.6);
        const plumeMat = createBoilerSteamPlumeMaterial(0xfdba74, 0xf1f5f9);
        const grateMesh = new THREE.Mesh(grateGeo, grateMat);
        const plumeMesh = new THREE.Mesh(plumeGeo, plumeMat);
        entry.fxGroup.add(grateMesh, plumeMesh);
        this.tileRoot.add(entry.fxGroup);

        entry.fxShaderMat = grateMat;
        entry.secondaryShaderMat = plumeMat;
        entry.ownedGeos.push(grateGeo, plumeGeo);
        entry.ownedMats.push(grateMat, plumeMat);
      }
      const px = lx + (f.fxX - f.x);
      const pz = lz + (f.fxZ - f.z);
      const fade = Math.min(1, Math.max(0.15, f.timer / 1.0));
      entry.fxGroup.visible = true;
      entry.fxGroup.position.set(px, 0.08, pz);
      if (entry.fxShaderMat) {
        entry.fxShaderMat.uniforms.uTime.value = elapsed;
        entry.fxShaderMat.uniforms.uTelegraph.value = 1.0;
        entry.fxShaderMat.uniforms.uErupt.value = 1.0;
        entry.fxShaderMat.uniforms.uOpacity.value = 0.9 * fade;
      }
      if (entry.secondaryShaderMat) {
        entry.secondaryShaderMat.uniforms.uTime.value = elapsed;
        entry.secondaryShaderMat.uniforms.uErupt.value = 1.0;
        entry.secondaryShaderMat.uniforms.uOpacity.value = 0.85 * fade;
      }
    } else if (entry.fxGroup) {
      entry.fxGroup.visible = false;
    }
  }

  private syncSignalBeacon(
    f: TileFeatureState,
    entry: FeatureEntry,
    pose: PosableObstacle | undefined,
    lx: number,
    lz: number,
    elapsed: number
  ): void {
    if (pose?.glow) {
      pose.glow.visible = true;
      const pulse =
        f.phase === 'active'
          ? 1.2 + Math.sin(elapsed * 8) * 0.12
          : 0.95 + Math.sin(elapsed * 4) * 0.06;
      pose.glow.scale.set(pulse, pulse, pulse);
    }
    if (f.phase === 'active') {
      if (!entry.fxGroup) {
        entry.fxGroup = new THREE.Group();
        const waveGeo = createGroundQuadGeo(f.radius);
        const waveMat = createScoutingWavefrontMaterial(0xf59e0b, 0xfef08a);
        const waveMesh = new THREE.Mesh(waveGeo, waveMat);
        entry.fxGroup.add(waveMesh);
        this.tileRoot.add(entry.fxGroup);

        entry.fxShaderMat = waveMat;
        entry.ownedGeos.push(waveGeo);
        entry.ownedMats.push(waveMat);
      }
      entry.fxGroup.visible = true;
      entry.fxGroup.position.set(lx, 0.08, lz);
      if (entry.fxShaderMat) {
        entry.fxShaderMat.uniforms.uTime.value = elapsed;
        entry.fxShaderMat.uniforms.uProgress.value = (elapsed * 0.45) % 1.0;
        entry.fxShaderMat.uniforms.uOpacity.value = 0.85;
      }
    } else if (entry.fxGroup) {
      entry.fxGroup.visible = false;
    }
  }

  private syncTidalSluice(
    f: TileFeatureState,
    entry: FeatureEntry,
    pose: PosableObstacle | undefined,
    lx: number,
    lz: number,
    elapsed: number
  ): void {
    if (pose?.glow) {
      pose.glow.visible = f.phase !== 'spent';
    }
    if (f.phase === 'active') {
      if (!entry.fxGroup) {
        entry.fxGroup = new THREE.Group();
        const waveGeo = createGroundQuadGeo(f.radius * 1.08);
        const waveMat = createCausticBrineWaveMaterial();
        const waveMesh = new THREE.Mesh(waveGeo, waveMat);
        const plumeGeo = createSteamPlumeGeo(f.radius * 0.65, 1.85);
        const crestMat = createBoilerSteamPlumeMaterial(0x0d9488, 0xccfbf1);
        const crestMesh = new THREE.Mesh(plumeGeo, crestMat);
        entry.fxGroup.add(waveMesh, crestMesh);
        this.tileRoot.add(entry.fxGroup);

        entry.fxShaderMat = waveMat;
        entry.secondaryShaderMat = crestMat;
        entry.ownedGeos.push(waveGeo, plumeGeo);
        entry.ownedMats.push(waveMat, crestMat);
      }
      const px = lx + (f.fxX - f.x);
      const pz = lz + (f.fxZ - f.z);
      const fade = Math.min(1, Math.max(0.15, f.timer / 1.0));
      entry.fxGroup.visible = true;
      entry.fxGroup.position.set(px, 0.08, pz);
      entry.fxGroup.rotation.y = f.angle;
      if (entry.fxShaderMat) {
        entry.fxShaderMat.uniforms.uTime.value = elapsed;
        entry.fxShaderMat.uniforms.uOpacity.value = 0.92 * fade;
      }
      if (entry.secondaryShaderMat) {
        entry.secondaryShaderMat.uniforms.uTime.value = elapsed;
        entry.secondaryShaderMat.uniforms.uErupt.value = 0.85;
        entry.secondaryShaderMat.uniforms.uOpacity.value = 0.72 * fade;
      }
    } else if (entry.fxGroup) {
      entry.fxGroup.visible = false;
    }
  }

  private syncStatue(
    f: TileFeatureState,
    entry: FeatureEntry,
    pose: PosableObstacle | undefined,
    lx: number,
    lz: number,
    elapsed: number
  ): void {
    const fallT =
      f.phase === 'active' ? Math.min(1, (elapsed - entry.phaseStart) / STATUE_FALL_SEC) : 0;
    const landed = f.phase === 'active' && fallT >= 1;

    if (pose?.tip && pose.figure) {
      pose.figure.visible = f.phase === 'ready' || (f.phase === 'active' && !landed);
      if (f.phase === 'active' && !landed) {
        const yaw = f.angle - (pose.facing ?? 0);
        pose.tip.rotation.order = 'YXZ';
        pose.tip.rotation.y = yaw;
        pose.tip.rotation.x = fallT * fallT * (Math.PI / 2);
        pose.figure.rotation.y = -yaw;
      } else {
        pose.tip.rotation.set(0, 0, f.phase === 'ready' ? TOPPLE_HINT_LEAN : 0);
        pose.figure.rotation.y = 0;
      }
    }

    if (entry.extras.length === 0) {
      const sign = SetPieces.create('warning_sign', this.deckId).group;
      sign.position.set(lx + 1.5, 0, lz + 1.7);
      sign.rotation.y = -0.3;
      this.tileRoot.add(sign);
      entry.extras.push(sign);
    }

    if (landed) {
      if (!entry.fallen) {
        entry.fallen = SetPieces.create('statue_fallen', this.deckId).group;
        this.tileRoot.add(entry.fallen);
      }
      entry.fallen.visible = true;
      entry.fallen.position.set(lx, 0, lz);
      entry.fallen.rotation.y = f.angle;
    } else if (entry.fallen) {
      entry.fallen.visible = false;
    }
  }

  // ---- Wave B Composable Special Spots (Antique-Brass Silhouette + Custom GLSL) ---------------

  private buildChokeSwitch(f: TileFeatureState, entry: FeatureEntry): void {
    const lx = f.x - this.tileWorldX;
    const lz = f.z - this.tileWorldZ;
    const piece = SetPieces.create('choke_switch_prop', this.deckId);
    piece.group.position.set(lx, 0, lz);
    piece.group.rotation.y = this.variantYaw(f);
    this.tileRoot.add(piece.group);

    entry.propGroup = piece.group;
    entry.propGlow = piece.glow;
    entry.extras.push(piece.group);
    this.mountInteractiveBrassShimmer(entry, lx, lz, Math.max(1.75, f.radius));
  }

  private syncChokeSwitch(f: TileFeatureState, entry: FeatureEntry, elapsed: number): void {
    if (entry.propGroup) {
      // Visually throw the lever housing forward when gate/damper is active
      const targetTilt = f.phase === 'active' ? -0.35 : 0;
      entry.propGroup.rotation.x += (targetTilt - entry.propGroup.rotation.x) * 0.22;
    }
    if (entry.propGlow) {
      entry.propGlow.visible = f.phase !== 'spent';
      const pulse = f.phase === 'active' ? 1.32 + Math.sin(elapsed * 12) * 0.16 : 1.0;
      entry.propGlow.scale.setScalar(pulse);
    }
    if (entry.idleShimmerMat) {
      entry.idleShimmerMat.uniforms.uOpacity.value =
        f.phase === 'active' ? 0.85 : f.phase === 'spent' ? 0.2 : 0.56;
    }
  }

  private resolveRhythmicVentLocalPos(f: TileFeatureState): [number, number] {
    const hasFx =
      Number.isFinite(f.fxX) &&
      Number.isFinite(f.fxZ) &&
      (f.fxX !== 0 || f.fxZ !== 0 || Boolean((f.flags ?? 0) & 1) || (f.x === 0 && f.z === 0));
    const vx = hasFx ? f.fxX : f.x;
    const vz = hasFx ? f.fxZ : f.z;
    return [vx - this.tileWorldX, vz - this.tileWorldZ];
  }

  private buildRhythmicHazard(f: TileFeatureState, entry: FeatureEntry): void {
    const lx = f.x - this.tileWorldX;
    const lz = f.z - this.tileWorldZ;
    const [vx, vz] = this.resolveRhythmicVentLocalPos(f);

    const piece = SetPieces.create('boiler_grate_prop', this.deckId);
    piece.group.position.set(lx, 0, lz);
    piece.group.rotation.y = this.variantYaw(f);
    this.tileRoot.add(piece.group);

    const grateGeo = createGroundQuadGeo(Math.max(2.2, f.radius));
    const grateMat = createBoilerVentGrateMaterial();
    const grateMesh = new THREE.Mesh(grateGeo, grateMat);
    grateMesh.name = `rhythmic_grate_${f.id}`;
    grateMesh.position.set(vx, 0.065, vz);
    this.tileRoot.add(grateMesh);

    const plumeGeo = createSteamPlumeGeo(Math.max(1.6, f.radius * 0.68), 4.1);
    const plumeMat = createBoilerSteamPlumeMaterial(0xfb923c, 0xf8fafc);
    const plumeMesh = new THREE.Mesh(plumeGeo, plumeMat);
    plumeMesh.name = `rhythmic_plume_${f.id}`;
    plumeMesh.position.set(vx, 0.12, vz);
    plumeMesh.visible = false;
    this.tileRoot.add(plumeMesh);

    entry.propGroup = piece.group;
    entry.propGlow = piece.glow;
    entry.fxShaderMat = grateMat;
    entry.secondaryShaderMat = plumeMat;
    entry.grateMesh = grateMesh;
    entry.plumeMesh = plumeMesh;
    entry.extras.push(piece.group, grateMesh, plumeMesh);
    entry.ownedGeos.push(grateGeo, plumeGeo);
    entry.ownedMats.push(grateMat, plumeMat);
  }

  private syncRhythmicHazard(f: TileFeatureState, entry: FeatureEntry, elapsed: number): void {
    const [vx, vz] = this.resolveRhythmicVentLocalPos(f);
    if (entry.grateMesh) {
      entry.grateMesh.position.set(vx, 0.065, vz);
    }
    if (entry.plumeMesh) {
      entry.plumeMesh.position.set(vx, 0.12, vz);
    }

    const erupting = f.phase === 'active';
    const telegraphWindow = TILE_FEATURE_CONFIG.rhythmicHazardTelegraphSec;
    const telegraphing = !erupting && Boolean((f.flags ?? 0) & 2);
    const telegraphWeight = erupting
      ? 1.0
      : telegraphing
        ? Math.max(0.25, Math.min(1.0, 1.0 - f.timer / Math.max(0.1, telegraphWindow)))
        : 0.0;

    if (entry.fxShaderMat) {
      entry.fxShaderMat.uniforms.uTime.value = elapsed;
      entry.fxShaderMat.uniforms.uTelegraph.value = telegraphWeight;
      entry.fxShaderMat.uniforms.uErupt.value = erupting ? 1.0 : 0.0;
      entry.fxShaderMat.uniforms.uOpacity.value = erupting ? 0.94 : telegraphing ? 0.85 : 0.42;
    }

    if (entry.plumeMesh && entry.secondaryShaderMat) {
      const showPlume = erupting || telegraphing;
      entry.plumeMesh.visible = showPlume;
      if (showPlume) {
        entry.secondaryShaderMat.uniforms.uTime.value = elapsed;
        entry.secondaryShaderMat.uniforms.uErupt.value = erupting ? 1.0 : 0.28;
        entry.secondaryShaderMat.uniforms.uOpacity.value = erupting ? 0.9 : 0.35 * telegraphWeight;
        const scaleY = erupting ? 1.0 + Math.sin(elapsed * 16) * 0.12 : 0.32 + telegraphWeight * 0.28;
        entry.plumeMesh.scale.set(erupting ? 1.05 : 0.6, scaleY, erupting ? 1.05 : 0.6);
      }
    }

    if (entry.propGlow) {
      const pulse = erupting ? 1.25 : telegraphing ? 1.1 + Math.sin(elapsed * 18) * 0.15 : 0.92;
      entry.propGlow.scale.setScalar(pulse);
    }
  }

  private buildTerrainGizmo(f: TileFeatureState, entry: FeatureEntry): void {
    const lx = f.x - this.tileWorldX;
    const lz = f.z - this.tileWorldZ;
    const hasTarget = f.targetX !== undefined && f.targetZ !== undefined;
    const dx = hasTarget ? f.targetX! - f.x : Math.sin(f.angle) * 10;
    const dz = hasTarget ? f.targetZ! - f.z : Math.cos(f.angle) * 10;
    const launchYaw = Math.atan2(dx, dz);

    const piece = SetPieces.create('terrain_gizmo_prop', this.deckId);
    piece.group.position.set(lx, 0, lz);
    piece.group.rotation.y = launchYaw;
    this.tileRoot.add(piece.group);
    entry.propGroup = piece.group;
    entry.propGlow = piece.glow;
    entry.extras.push(piece.group);

    this.mountInteractiveBrassShimmer(entry, lx, lz, Math.max(1.9, f.radius), 0xd9a441, 0x7dd3fc);

    // Animated 0.6s landing telegraph ring at target apron
    const landingGeo = createGroundQuadGeo(2.35);
    const landingMat = createLaunchTelegraphMaterial(0xd9a441, 0x5eead4);
    const landingMesh = new THREE.Mesh(landingGeo, landingMat);
    landingMesh.position.set(lx + dx, 0.07, lz + dz);
    this.tileRoot.add(landingMesh);
    entry.landingRingMesh = landingMesh;
    entry.fxShaderMat = landingMat;
    entry.extras.push(landingMesh);
    entry.ownedGeos.push(landingGeo);
    entry.ownedMats.push(landingMat);

    // Parabolic launch arc ribbon connecting spring pad to landing apron
    const arcGeo = buildLaunchArcRibbonGeometry(dx, dz, 3.3, 0.52, 18);
    const arcMat = createLaunchArcRibbonMaterial(0xd9a441, 0x7dd3fc);
    const arcMesh = new THREE.Mesh(arcGeo, arcMat);
    arcMesh.position.set(lx, 0, lz);
    this.tileRoot.add(arcMesh);
    entry.launchArcMesh = arcMesh;
    entry.secondaryShaderMat = arcMat;
    entry.extras.push(arcMesh);
    entry.ownedGeos.push(arcGeo);
    entry.ownedMats.push(arcMat);
  }

  private syncTerrainGizmo(f: TileFeatureState, entry: FeatureEntry, elapsed: number): void {
    const active = f.phase === 'active';
    const ready = f.phase === 'ready';
    const telegraphDur = TILE_FEATURE_CONFIG.terrainGizmoTelegraphSec; // 0.6s
    const activeAge = active ? Math.max(0, elapsed - entry.phaseStart) : 0;
    const progress = active
      ? Math.min(1, activeAge / Math.max(0.1, telegraphDur))
      : (elapsed * 0.55) % 1.0;

    if (entry.fxShaderMat) {
      entry.fxShaderMat.uniforms.uTime.value = elapsed;
      entry.fxShaderMat.uniforms.uProgress.value = progress;
      entry.fxShaderMat.uniforms.uOpacity.value = active ? 0.96 : ready ? 0.45 : 0.18;
    }
    if (entry.secondaryShaderMat) {
      entry.secondaryShaderMat.uniforms.uTime.value = elapsed;
      entry.secondaryShaderMat.uniforms.uActive.value = active ? 1.0 : 0.0;
      entry.secondaryShaderMat.uniforms.uOpacity.value = active ? 0.92 : ready ? 0.42 : 0.14;
    }
    if (entry.propGlow) {
      entry.propGlow.visible = f.phase !== 'spent';
      entry.propGlow.scale.setScalar(active ? 1.25 : 1.0 + Math.sin(elapsed * 4.0) * 0.08);
    }
  }

  private buildScoutBell(f: TileFeatureState, entry: FeatureEntry): void {
    const lx = f.x - this.tileWorldX;
    const lz = f.z - this.tileWorldZ;

    const piece = SetPieces.create('scout_bell_prop', this.deckId);
    piece.group.position.set(lx, 0, lz);
    piece.group.rotation.y = this.variantYaw(f);
    this.tileRoot.add(piece.group);
    entry.propGroup = piece.group;
    entry.propGlow = piece.glow;
    entry.extras.push(piece.group);

    this.mountInteractiveBrassShimmer(entry, lx, lz, Math.max(1.8, f.radius), 0xd9a441, 0x38bdf8);

    // Feathered radial scouting wavefront spanning reveal radius
    const revealRadius = Math.max(f.radius * 2.5, TILE_FEATURE_CONFIG.scoutBellRevealRadius);
    const waveGeo = createGroundQuadGeo(revealRadius);
    const waveMat = createScoutingWavefrontMaterial(0x38bdf8, 0xfef08a);
    const waveMesh = new THREE.Mesh(waveGeo, waveMat);
    waveMesh.position.set(lx, 0.08, lz);
    waveMesh.visible = false;

    entry.fxGroup = new THREE.Group();
    entry.fxGroup.add(waveMesh);
    this.tileRoot.add(entry.fxGroup);
    entry.fxShaderMat = waveMat;
    entry.ownedGeos.push(waveGeo);
    entry.ownedMats.push(waveMat);
  }

  private syncScoutBell(f: TileFeatureState, entry: FeatureEntry, elapsed: number): void {
    const active = f.phase === 'active';
    if (entry.propGroup) {
      entry.propGroup.rotation.z = active ? Math.sin(elapsed * 22) * 0.16 : 0;
    }
    if (entry.propGlow) {
      entry.propGlow.visible = f.phase !== 'spent';
      entry.propGlow.scale.setScalar(active ? 1.3 : 1.0);
    }
    if (entry.fxGroup && entry.fxShaderMat) {
      const waveMesh = entry.fxGroup.children[0];
      if (waveMesh) waveMesh.visible = active;
      if (active) {
        const dur = TILE_FEATURE_CONFIG.scoutBellRevealSec;
        const prog = ((elapsed - Math.max(0, entry.phaseStart)) % Math.max(0.8, dur * 0.5)) / Math.max(0.8, dur * 0.5);
        entry.fxShaderMat.uniforms.uTime.value = elapsed;
        entry.fxShaderMat.uniforms.uProgress.value = Math.max(0, Math.min(1, prog));
        entry.fxShaderMat.uniforms.uOpacity.value = 0.88;
      }
    }
  }

  private buildBargainKiosk(f: TileFeatureState, entry: FeatureEntry): void {
    const lx = f.x - this.tileWorldX;
    const lz = f.z - this.tileWorldZ;

    const piece = SetPieces.create('bargain_kiosk_prop', this.deckId);
    piece.group.position.set(lx, 0, lz);
    piece.group.rotation.y = this.variantYaw(f);
    this.tileRoot.add(piece.group);
    entry.propGroup = piece.group;
    entry.propGlow = piece.glow;
    entry.extras.push(piece.group);

    this.mountInteractiveBrassShimmer(entry, lx, lz, Math.max(1.9, f.radius), 0xd9a441, 0x34d399);

    // Swirling emerald elixir froth + smoking chime ring
    const frothGeo = createGroundQuadGeo(Math.max(2.6, f.radius * 1.45));
    const frothMat = createAlchemyFrothMaterial(0x0f766e, 0x6ee7b7);
    const frothMesh = new THREE.Mesh(frothGeo, frothMat);
    frothMesh.position.set(lx, 0.07, lz);
    frothMesh.visible = false;
    this.tileRoot.add(frothMesh);

    const smokeGeo = createSteamPlumeGeo(1.15, 2.8);
    const smokeMat = createBoilerSteamPlumeMaterial(0x10b981, 0xd1fae5);
    const smokeMesh = new THREE.Mesh(smokeGeo, smokeMat);
    smokeMesh.position.set(lx, 1.35, lz);
    smokeMesh.visible = false;
    this.tileRoot.add(smokeMesh);

    entry.fxShaderMat = frothMat;
    entry.secondaryShaderMat = smokeMat;
    entry.plumeMesh = smokeMesh;
    entry.puddle = frothMesh;
    entry.extras.push(frothMesh, smokeMesh);
    entry.ownedGeos.push(frothGeo, smokeGeo);
    entry.ownedMats.push(frothMat, smokeMat);
  }

  private syncBargainKiosk(f: TileFeatureState, entry: FeatureEntry, elapsed: number): void {
    const active = f.phase === 'active';
    const ready = f.phase === 'ready';
    if (entry.puddle && entry.fxShaderMat) {
      entry.puddle.visible = active;
      if (active) {
        entry.fxShaderMat.uniforms.uTime.value = elapsed;
        entry.fxShaderMat.uniforms.uPulse.value = 0.5 + 0.5 * Math.sin(elapsed * 10);
        entry.fxShaderMat.uniforms.uOpacity.value = 0.86;
      }
    }
    if (entry.plumeMesh && entry.secondaryShaderMat) {
      entry.plumeMesh.visible = active || ready;
      entry.secondaryShaderMat.uniforms.uTime.value = elapsed;
      entry.secondaryShaderMat.uniforms.uErupt.value = active ? 1.0 : 0.25;
      entry.secondaryShaderMat.uniforms.uOpacity.value = active ? 0.78 : 0.26;
    }
    if (entry.propGlow) {
      entry.propGlow.visible = f.phase !== 'spent';
      entry.propGlow.scale.setScalar(active ? 1.22 : 0.96 + Math.sin(elapsed * 4.2) * 0.07);
    }
  }

  private buildDestructibleBarricade(f: TileFeatureState, entry: FeatureEntry): void {
    const lx = f.x - this.tileWorldX;
    const lz = f.z - this.tileWorldZ;

    // When linked to a TopologyWall breach plug, show compact brass breach marker so visuals don't double-stack
    const pieceName = f.linkedWallId ? 'flank_barricade_prop' : 'barricade';
    const piece = SetPieces.create(pieceName, this.deckId);
    piece.group.position.set(lx, 0, lz);
    piece.group.rotation.y = this.variantYaw(f);
    this.tileRoot.add(piece.group);

    entry.propGroup = piece.group;
    entry.propGlow = piece.glow;
    entry.extras.push(piece.group);
    this.mountInteractiveBrassShimmer(entry, lx, lz, Math.max(1.8, f.radius), 0xea580c, 0xfde047);
  }

  private syncDestructibleBarricade(f: TileFeatureState, entry: FeatureEntry, elapsed: number): void {
    const broken = f.phase === 'spent' || f.hp <= 0;
    if (entry.propGroup) {
      entry.propGroup.visible = !broken;
      if (!broken && f.maxHp > 0 && f.hp < f.maxHp) {
        const dmg = 1 - f.hp / f.maxHp;
        entry.propGroup.rotation.z = Math.sin(elapsed * 16) * 0.04 * dmg;
      } else {
        entry.propGroup.rotation.z = 0;
      }
    }
    if (entry.idleShimmerMat) {
      entry.idleShimmerMat.uniforms.uOpacity.value = broken ? 0.0 : 0.52;
    }
  }

  private buildDirectionalVane(f: TileFeatureState, entry: FeatureEntry): void {
    const lx = f.x - this.tileWorldX;
    const lz = f.z - this.tileWorldZ;

    const base = SetPieces.create('directional_vane_base', this.deckId);
    base.group.position.set(lx, 0, lz);
    this.tileRoot.add(base.group);

    const head = SetPieces.create('directional_vane_head', this.deckId);
    head.group.position.set(lx, 2.22, lz);
    this.tileRoot.add(head.group);

    entry.propGroup = base.group;
    entry.propSpinner = head.group;
    entry.propGlow = head.glow;
    entry.extras.push(base.group, head.group);
    this.mountInteractiveBrassShimmer(entry, lx, lz, Math.max(1.9, f.radius), 0xc9963e, 0x6ee7b7);

    // Inked-brass directional chevron slipstream ring centered on the tile rotary (0, 0)
    const slipRadius = 16.5;
    const slipGeo = createGroundQuadGeo(slipRadius);
    const slipMat = createSlipstreamChevronRingMaterial(0xc9963e, 0x6ee7b7);
    const slipMesh = new THREE.Mesh(slipGeo, slipMat);
    slipMesh.position.set(0, 0.06, 0);
    this.tileRoot.add(slipMesh);

    entry.slipstreamMesh = slipMesh;
    entry.fxShaderMat = slipMat;
    entry.extras.push(slipMesh);
    entry.ownedGeos.push(slipGeo);
    entry.ownedMats.push(slipMat);
  }

  private syncDirectionalVane(f: TileFeatureState, entry: FeatureEntry, elapsed: number): void {
    // Bit 0 of flags indicates reversed (counter-clockwise) flow
    const reversed = Boolean((f.flags ?? 0) & 1);
    const dir = reversed ? -1 : 1;

    if (entry.propSpinner) {
      const spinSpeed = f.phase === 'active' ? 3.2 : 1.5;
      entry.propSpinner.rotation.y = -dir * elapsed * spinSpeed;
    }
    if (entry.fxShaderMat) {
      entry.fxShaderMat.uniforms.uTime.value = elapsed;
      entry.fxShaderMat.uniforms.uDirection.value = dir;
      entry.fxShaderMat.uniforms.uOpacity.value = f.phase === 'active' ? 0.84 : 0.62;
    }
  }

  public dispose(): void {
    const sharedPainted = WorldProps.getPaintedMaterial();
    const sharedGlow = WorldProps.getGlowMaterial();
    for (const entry of this.entries.values()) {
      for (const obj of entry.extras) {
        this.tileRoot.remove(obj);
        obj.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh) return;
          if (mesh.material === sharedPainted || mesh.material === sharedGlow) return;
        });
      }
      if (entry.puddle) this.tileRoot.remove(entry.puddle);
      if (entry.puddleFire) this.tileRoot.remove(entry.puddleFire);
      if (entry.fxGroup) this.tileRoot.remove(entry.fxGroup);
      if (entry.wreck) this.tileRoot.remove(entry.wreck);
      if (entry.fallen) this.tileRoot.remove(entry.fallen);
      for (const geo of entry.ownedGeos) geo.dispose();
      for (const mat of entry.ownedMats) mat.dispose();
    }
    this.entries.clear();
  }
}
