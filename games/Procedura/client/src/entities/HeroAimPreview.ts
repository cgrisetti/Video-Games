import * as THREE from 'three';
import { HERO_ROSTER, type PlayerState } from '../../../shared/protocol';
import { hasSkill, skillMod } from '../../../shared/skillTrees';
import { createAimTelegraphMaterial } from '../three/FrostVfx';

export type AimPreviewShape = 'cone' | 'line' | 'circle' | 'self_ring' | 'wall';
export type AimPreviewSlot = 'lmb' | 'q' | 'w' | 'e' | 'r';

export interface AimPreviewSpec {
  shape: AimPreviewShape;
  range: number;
  radius: number;
  arcDegrees: number;
  width: number;
  wallLength: number;
  wallThickness: number;
  showCursorReticle: boolean;
}

const DEFAULT_WALL_LENGTH = 6.0;
const DEFAULT_WALL_THICKNESS = 2.3; // 2 * VAELEN_CONFIG.wallHalfThickness (1.15)

/**
 * Clamps a world-space aim target to `maxRange` from `(playerX, playerZ)` matching
 * server-side `getClampedGroundTarget`.
 */
export function clampAimTarget(
  playerX: number,
  playerZ: number,
  aimWorldX: number,
  aimWorldZ: number,
  aimAngle: number,
  maxRange: number,
  out?: { x: number; z: number }
): { x: number; z: number } {
  const target = out ?? { x: 0, z: 0 };
  if (maxRange <= 0) {
    target.x = playerX;
    target.z = playerZ;
    return target;
  }
  const dx = aimWorldX - playerX;
  const dz = aimWorldZ - playerZ;
  const dist = Math.hypot(dx, dz);
  if (dist <= 0.01) {
    const fallbackDist = Math.min(4.0, maxRange);
    target.x = playerX + Math.sin(aimAngle) * fallbackDist;
    target.z = playerZ + Math.cos(aimAngle) * fallbackDist;
    return target;
  }
  const clamped = Math.min(dist, maxRange);
  target.x = playerX + (dx / dist) * clamped;
  target.z = playerZ + (dz / dist) * clamped;
  return target;
}

/**
 * Resolves the authoritative ground aim preview geometry spec for a hero and ability slot,
 * incorporating skill-tree geometry modifiers (wide cones, Flame Wall length, AoE radii).
 */
export function resolveAimPreviewSpec(
  player: Pick<PlayerState, 'heroClass' | 'skillNodes'>,
  slot: AimPreviewSlot = 'lmb'
): AimPreviewSpec {
  const meta = HERO_ROSTER[player.heroClass] || HERO_ROSTER.garrik;
  const desc = meta.abilities[slot] ?? meta.abilities.lmb;

  // Abuelo W: Flame Wall renders a perpendicular 6m / 9m wall at clamped cursor point
  if (player.heroClass === 'vaelen' && slot === 'w') {
    const wallLength = DEFAULT_WALL_LENGTH + skillMod(player, 'wallLength');
    return {
      shape: 'wall',
      range: desc.range || 8.5,
      radius: wallLength * 0.5,
      arcDegrees: 0,
      width: DEFAULT_WALL_THICKNESS,
      wallLength,
      wallThickness: DEFAULT_WALL_THICKNESS,
      showCursorReticle: true,
    };
  }

  let range = desc.range;
  let radius = desc.radius;
  let arcDegrees = desc.arcDegrees ?? 115;

  if (player.heroClass === 'garrik') {
    if (slot === 'lmb') {
      arcDegrees = hasSkill(player, 'garrik_B1b') ? 140 : 115;
    } else if (slot === 'w') {
      arcDegrees = 180;
    }
  } else if (player.heroClass === 'bedpania') {
    if (slot === 'w') {
      radius = 3.2; // Widened ally-snap tolerance in Wave 7D
    } else if (slot === 'e') {
      arcDegrees = 110 + skillMod(player, 'bedsideArcBonus'); // 110° base / 130° with Heavy Bedpan
    }
  } else if (player.heroClass === 'vaelen' && slot === 'q') {
    radius += skillMod(player, 'novaRadius');
  } else if (player.heroClass === 'lyra') {
    if (slot === 'lmb') {
      range *= 1 + skillMod(player, 'arrowRangePct');
    } else if (slot === 'q') {
      radius += skillMod(player, 'snareRadius');
    }
  } else if (player.heroClass === 'mirella' && slot === 'q') {
    radius += skillMod(player, 'ringRadius');
  } else if (player.heroClass === 'reginald' && slot === 'w') {
    if (hasSkill(player, 'reginald_B4k')) radius += 1.2;
  } else if (player.heroClass === 'sneaksworth' && slot === 'r') {
    radius += skillMod(player, 'curtainRadiusBonus');
  }

  const shape: AimPreviewShape = desc.telegraphShape;
  if (shape === 'cone') {
    return {
      shape: 'cone',
      range,
      radius: radius || range,
      arcDegrees,
      width: 0,
      wallLength: 0,
      wallThickness: 0,
      showCursorReticle: true,
    };
  }
  if (shape === 'circle') {
    return {
      shape: 'circle',
      range,
      radius: Math.max(0.5, radius),
      arcDegrees: 0,
      width: 0,
      wallLength: 0,
      wallThickness: 0,
      showCursorReticle: true,
    };
  }
  if (shape === 'self_ring') {
    return {
      shape: 'self_ring',
      range: 0,
      radius: Math.max(0.5, radius),
      arcDegrees: 0,
      width: 0,
      wallLength: 0,
      wallThickness: 0,
      showCursorReticle: true,
    };
  }

  // 'line'
  const lineWidth = Math.max(0.55, radius >= 0.8 ? radius * 2 : 0.65);
  const lineLen = Math.max(1.0, range || 8.0);
  return {
    shape: 'line',
    range: lineLen,
    radius,
    arcDegrees: 0,
    width: lineWidth,
    wallLength: 0,
    wallThickness: 0,
    showCursorReticle: true,
  };
}

/**
 * Shape-accurate, zero-per-frame-GC ground aim preview helper supporting melee cone,
 * directional line, cursor circle AoE, self_ring, perpendicular Flame Wall, and wide
 * Bedside Manner cones (110° / 130°). Ready to mount inside DungeonEntities / DungeonScene.
 */
export class HeroAimPreview {
  public readonly root: THREE.Group;

  private readonly coneMesh: THREE.Mesh;
  private readonly lineMesh: THREE.Mesh;
  private readonly circleMesh: THREE.Mesh;
  private readonly selfRingMesh: THREE.Mesh;
  private readonly wallMesh: THREE.Mesh;
  private readonly rangeMesh: THREE.Mesh;
  private readonly cursorMesh: THREE.Mesh;

  private readonly coneMat: THREE.ShaderMaterial;
  private readonly lineMat: THREE.ShaderMaterial;
  private readonly circleMat: THREE.ShaderMaterial;
  private readonly selfRingMat: THREE.ShaderMaterial;
  private readonly wallMat: THREE.ShaderMaterial;
  private readonly rangeMat: THREE.ShaderMaterial;
  private readonly cursorMat: THREE.ShaderMaterial;

  private readonly coneGeoCache = new Map<string, THREE.CircleGeometry>();
  private readonly accentColor = new THREE.Color();
  private readonly clampedPos = { x: 0, z: 0 };

  private coneKey = '';
  private activeShape: AimPreviewShape | null = null;
  private currentSpec: AimPreviewSpec | null = null;
  private lastAccentHex = '';

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'hero_aim_preview';

    // 1. Frontal Cone (feathered glowing arc + directional chevrons)
    this.coneMat = createAimTelegraphMaterial('cone', 0xf59e0b);
    const initConeGeo = this.getOrBuildConeGeo(3.5, 115);
    this.coneKey = '3.5:115';
    this.coneMesh = new THREE.Mesh(initConeGeo, this.coneMat);
    this.coneMesh.position.y = 0.04;
    this.coneMesh.renderOrder = 10;
    this.coneMesh.userData = { radius: 3.5, arcDegrees: 115 };

    // 2. Directional Line (unit 1x1 plane from z=0 to z=1, animated forward chevrons)
    this.lineMat = createAimTelegraphMaterial('line', 0x38bdf8);
    const lineGeo = new THREE.PlaneGeometry(1, 1);
    lineGeo.translate(0, 0.5, 0);
    lineGeo.rotateX(Math.PI / 2);
    this.lineMesh = new THREE.Mesh(lineGeo, this.lineMat);
    this.lineMesh.position.y = 0.04;
    this.lineMesh.renderOrder = 10;

    // 3. Cursor Circle AoE (feathered pulsing frost/arcane ring shader, radius 1 scaled per frame)
    this.circleMat = createAimTelegraphMaterial('circle', 0xf59e0b);
    const unitCirclePlane = new THREE.PlaneGeometry(2, 2);
    unitCirclePlane.rotateX(-Math.PI / 2);
    this.circleMesh = new THREE.Mesh(unitCirclePlane, this.circleMat);
    this.circleMesh.position.y = 0.045;
    this.circleMesh.renderOrder = 10;

    // 4. Self Ring (feathered pulsing radial wave centered on caster, radius 1 scaled per frame)
    this.selfRingMat = createAimTelegraphMaterial('self_ring', 0xf59e0b);
    const selfRingPlane = new THREE.PlaneGeometry(2, 2);
    selfRingPlane.rotateX(-Math.PI / 2);
    this.selfRingMesh = new THREE.Mesh(selfRingPlane, this.selfRingMat);
    this.selfRingMesh.position.y = 0.045;
    this.selfRingMesh.renderOrder = 10;

    // 5. Perpendicular Wall (unit 1x1 XZ plane centered at target, scaled X=length, Z=thickness)
    this.wallMat = createAimTelegraphMaterial('wall', 0xf97316);
    const wallGeo = new THREE.PlaneGeometry(1, 1);
    wallGeo.rotateX(-Math.PI / 2);
    this.wallMesh = new THREE.Mesh(wallGeo, this.wallMat);
    this.wallMesh.position.y = 0.045;
    this.wallMesh.renderOrder = 10;

    // 5b. Cast Range Boundary Shader (PlaneGeometry + custom GLSL, zero RingGeometry)
    this.rangeMat = createAimTelegraphMaterial('range', 0xd4a857);
    const rangeGeo = new THREE.PlaneGeometry(2, 2);
    rangeGeo.rotateX(-Math.PI / 2);
    this.rangeMesh = new THREE.Mesh(rangeGeo, this.rangeMat);
    this.rangeMesh.position.y = 0.036;
    this.rangeMesh.renderOrder = 9;

    // 6. Ground Cursor Target Reticle (animated segmented ring + crosshair shader)
    this.cursorMat = createAimTelegraphMaterial('cursor', 0xfbbf24);
    const cursorGeo = new THREE.PlaneGeometry(2.6, 2.6);
    cursorGeo.rotateX(-Math.PI / 2);
    this.cursorMesh = new THREE.Mesh(cursorGeo, this.cursorMat);
    this.cursorMesh.position.y = 0.05;
    this.cursorMesh.renderOrder = 12;

    this.root.add(
      this.coneMesh,
      this.lineMesh,
      this.circleMesh,
      this.selfRingMesh,
      this.wallMesh,
      this.rangeMesh,
      this.cursorMesh
    );
    this.hideAllShapes();
  }

  private getOrBuildConeGeo(radius: number, arcDegrees: number): THREE.CircleGeometry {
    const key = `${radius}:${arcDegrees}`;
    let geo = this.coneGeoCache.get(key);
    if (!geo) {
      const arcRad = (arcDegrees * Math.PI) / 180;
      geo = new THREE.CircleGeometry(radius, 24, -arcRad / 2, arcRad);
      geo.rotateX(-Math.PI / 2);
      geo.rotateY(-Math.PI / 2);
      this.coneGeoCache.set(key, geo);
    }
    return geo;
  }

  private hideAllShapes(): void {
    this.coneMesh.visible = false;
    this.lineMesh.visible = false;
    this.circleMesh.visible = false;
    this.selfRingMesh.visible = false;
    this.wallMesh.visible = false;
    this.rangeMesh.visible = false;
    this.cursorMesh.visible = false;
  }

  public getConeConfig(): { radius: number; arcDegrees: number } | null {
    if (!this.coneMesh.visible) return null;
    return this.coneMesh.userData as { radius: number; arcDegrees: number };
  }

  public getActiveShape(): AimPreviewShape | null {
    return this.root.visible ? this.activeShape : null;
  }

  public getCurrentSpec(): AimPreviewSpec | null {
    return this.root.visible ? this.currentSpec : null;
  }

  public update(
    player: PlayerState | undefined,
    aimWorldX: number,
    aimWorldZ: number,
    aimAngle: number,
    visible: boolean,
    activeSlot: AimPreviewSlot = 'lmb'
  ): void {
    this.root.visible = visible;
    if (!visible || !player) {
      this.activeShape = null;
      this.currentSpec = null;
      return;
    }

    const nowSec = performance.now() * 0.001;
    const meta = HERO_ROSTER[player.heroClass] || HERO_ROSTER.garrik;
    if (this.lastAccentHex !== meta.accentColor) {
      this.lastAccentHex = meta.accentColor;
      this.accentColor.set(meta.accentColor);
      this.coneMat.uniforms.uColor.value.copy(this.accentColor);
      this.lineMat.uniforms.uColor.value.copy(this.accentColor);
      this.circleMat.uniforms.uColor.value.copy(this.accentColor);
      this.selfRingMat.uniforms.uColor.value.copy(this.accentColor);
      this.wallMat.uniforms.uColor.value.copy(this.accentColor);
      this.rangeMat.uniforms.uColor.value.copy(this.accentColor);
      this.cursorMat.uniforms.uColor.value.copy(this.accentColor);
    }

    const spec = resolveAimPreviewSpec(player, activeSlot);
    this.currentSpec = spec;
    this.activeShape = spec.shape;
    this.hideAllShapes();

    if (spec.shape === 'cone') {
      const nextKey = `${spec.radius}:${spec.arcDegrees}`;
      if (nextKey !== this.coneKey) {
        this.coneKey = nextKey;
        this.coneMesh.geometry = this.getOrBuildConeGeo(spec.radius, spec.arcDegrees);
      }
      this.coneMesh.userData.radius = spec.radius;
      this.coneMesh.userData.arcDegrees = spec.arcDegrees;
      this.coneMat.uniforms.uTime.value = nowSec;
      this.coneMat.uniforms.uArcRad.value = (spec.arcDegrees * Math.PI) / 180;
      this.coneMesh.visible = true;
      this.coneMesh.position.set(player.x, 0.04, player.z);
      this.coneMesh.rotation.y = aimAngle;
    } else if (spec.shape === 'line') {
      this.lineMat.uniforms.uTime.value = nowSec;
      this.lineMat.uniforms.uLengthRatio.value = spec.range / Math.max(0.5, spec.width);
      this.lineMesh.visible = true;
      this.lineMesh.position.set(player.x, 0.04, player.z);
      this.lineMesh.rotation.y = aimAngle;
      this.lineMesh.scale.set(spec.width, 1, spec.range);
    } else if (spec.shape === 'circle') {
      clampAimTarget(player.x, player.z, aimWorldX, aimWorldZ, aimAngle, spec.range, this.clampedPos);
      this.circleMat.uniforms.uTime.value = nowSec;
      this.circleMesh.visible = true;
      this.circleMesh.position.set(this.clampedPos.x, 0.045, this.clampedPos.z);
      this.circleMesh.scale.setScalar(spec.radius);
      if (spec.range > 0) {
        this.rangeMat.uniforms.uTime.value = nowSec;
        this.rangeMesh.visible = true;
        this.rangeMesh.position.set(player.x, 0.036, player.z);
        this.rangeMesh.scale.setScalar(spec.range);
      }
    } else if (spec.shape === 'self_ring') {
      this.selfRingMat.uniforms.uTime.value = nowSec;
      this.selfRingMesh.visible = true;
      this.selfRingMesh.position.set(player.x, 0.045, player.z);
      this.selfRingMesh.scale.setScalar(spec.radius);
    } else if (spec.shape === 'wall') {
      clampAimTarget(player.x, player.z, aimWorldX, aimWorldZ, aimAngle, spec.range, this.clampedPos);
      this.wallMat.uniforms.uTime.value = nowSec;
      this.wallMesh.visible = true;
      this.wallMesh.position.set(this.clampedPos.x, 0.045, this.clampedPos.z);
      this.wallMesh.rotation.y = aimAngle;
      this.wallMesh.scale.set(spec.wallLength, 1, spec.wallThickness);
      if (spec.range > 0) {
        this.rangeMat.uniforms.uTime.value = nowSec;
        this.rangeMesh.visible = true;
        this.rangeMesh.position.set(player.x, 0.036, player.z);
        this.rangeMesh.scale.setScalar(spec.range);
      }
    }

    if (spec.showCursorReticle) {
      this.cursorMat.uniforms.uTime.value = nowSec;
      this.cursorMesh.visible = true;
      this.cursorMesh.position.set(aimWorldX, 0.05, aimWorldZ);
    }
  }

  public dispose(): void {
    for (const geo of this.coneGeoCache.values()) {
      geo.dispose();
    }
    this.coneGeoCache.clear();
    this.lineMesh.geometry.dispose();
    this.circleMesh.geometry.dispose();
    this.selfRingMesh.geometry.dispose();
    this.wallMesh.geometry.dispose();
    this.rangeMesh.geometry.dispose();
    this.cursorMesh.geometry.dispose();

    this.coneMat.dispose();
    this.lineMat.dispose();
    this.circleMat.dispose();
    this.selfRingMat.dispose();
    this.wallMat.dispose();
    this.rangeMat.dispose();
    this.cursorMat.dispose();
  }
}
