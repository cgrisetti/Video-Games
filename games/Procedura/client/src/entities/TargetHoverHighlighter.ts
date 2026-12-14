import * as THREE from 'three';
import {
  TILE_WORLD_SIZE,
  type EnemyState,
  type PlayerState,
  type TeamId,
  type TileData,
  type TileFeatureKind,
  type TileFeatureState,
  type WorldSnapshot,
} from '../../../shared/protocol';
import { TILE_FEATURE_CONFIG } from '../../../shared/tileFeatures';

export type HoverTargetKind = 'enemy' | 'rival' | 'chest' | 'feature';

export interface HoveredWorldTarget {
  kind: HoverTargetKind;
  id: string;
  x: number;
  z: number;
  radius: number;
  colorHex: number;
}

const PASSIVE_FEATURE_KINDS: ReadonlySet<TileFeatureKind> = new Set<TileFeatureKind>([
  'glowcap_brush',
  'ice_sheet',
  'rhythmic_hazard',
]);

function featurePickRadius(kind: TileFeatureKind): number {
  const C = TILE_FEATURE_CONFIG;
  switch (kind) {
    case 'tippable_brazier':
      return C.brazierHitRadius;
    case 'alchemy_vat':
      return C.vatHitRadius;
    case 'breakable_stall':
      return C.stallHitRadius;
    case 'toppling_statue':
      return C.statueHitRadius;
    case 'colonnade':
      return C.colonnadeRadius;
    case 'slag_crucible':
      return C.slagCrucibleObstacleRadius + 0.4;
    case 'steam_vent':
      return C.steamVentObstacleRadius + 0.4;
    case 'signal_beacon':
      return C.signalBeaconObstacleRadius + 0.4;
    case 'tidal_sluice':
      return C.tidalSluiceObstacleRadius + 0.4;
    case 'choke_switch':
      return C.chokeSwitchHitRadius;
    case 'terrain_gizmo':
      return C.terrainGizmoRadius;
    case 'scout_bell':
      return C.scoutBellHitRadius;
    case 'bargain_kiosk':
      return C.bargainKioskHitRadius;
    case 'destructible_barricade':
      return C.barricadeHitRadius;
    case 'directional_vane':
      return C.directionalVaneHitRadius;
    default:
      return 0;
  }
}

function isInteractiveFeatureHoverable(feat: TileFeatureState): boolean {
  if (PASSIVE_FEATURE_KINDS.has(feat.kind)) return false;
  if (feat.phase !== 'ready') return false;
  if (
    feat.kind === 'breakable_stall' ||
    feat.kind === 'destructible_barricade' ||
    feat.kind === 'colonnade'
  ) {
    return feat.hp > 0;
  }
  return true;
}

/**
 * Picks the nearest targetable world entity under `(aimWorldX, aimWorldZ)`:
 * targetable enemies, visible rival heroes, active Waystone Chests, or interactive tile features.
 */
export function pickHoveredWorldTarget(
  aimWorldX: number,
  aimWorldZ: number,
  snapshot: Pick<WorldSnapshot, 'enemies' | 'players' | 'tiles' | 'tileFeatures'>,
  localPlayerId: string | null,
  localTeam: TeamId | null
): HoveredWorldTarget | null {
  let best: HoveredWorldTarget | null = null;
  let bestScore = Infinity;

  // 1. Targetable enemies (and world boss)
  for (const en of snapshot.enemies as EnemyState[]) {
    if (en.hp <= 0 || en.state === 'spawning') continue;
    const hitR = (en.isBoss ? 2.4 : 1.05) * Math.max(0.75, en.scale) + 0.55;
    const dist = Math.hypot(aimWorldX - en.x, aimWorldZ - en.z);
    if (dist <= hitR && dist < bestScore) {
      bestScore = dist;
      best = {
        kind: 'enemy',
        id: en.id,
        x: en.x,
        z: en.z,
        radius: Math.max(1.0, (en.isBoss ? 2.5 : 0.95) * Math.max(0.85, en.scale)),
        colorHex: en.isBoss ? 0xf97316 : 0xef4444,
      };
    }
  }

  // 2. Visible rival heroes
  for (const pl of snapshot.players as PlayerState[]) {
    if (pl.id === localPlayerId) continue;
    if (localTeam !== null && pl.team === localTeam) continue;
    if (pl.respawnTimer > 0 || pl.extracted || pl.concealed) continue;
    const hitR = 1.45;
    const dist = Math.hypot(aimWorldX - pl.x, aimWorldZ - pl.z);
    if (dist <= hitR && dist < bestScore) {
      bestScore = dist;
      best = {
        kind: 'rival',
        id: pl.id,
        x: pl.x,
        z: pl.z,
        radius: 1.15,
        colorHex: 0xef4444,
      };
    }
  }

  // 3. Active unopened Waystone Chests
  for (const tile of snapshot.tiles as TileData[]) {
    if (!tile.chestActive || tile.chestOpened) continue;
    const cx = tile.gridX * TILE_WORLD_SIZE + tile.chestX;
    const cz = tile.gridZ * TILE_WORLD_SIZE + tile.chestZ;
    const dist = Math.hypot(aimWorldX - cx, aimWorldZ - cz);
    if (dist <= 2.45 && dist < bestScore) {
      bestScore = dist;
      best = {
        kind: 'chest',
        id: tile.chestId || tile.id,
        x: cx,
        z: cz,
        radius: 1.65,
        colorHex: tile.chestLocked ? 0xc084fc : 0xfbbf24,
      };
    }
  }

  // 4. Interactive tile features (braziers, vats, stalls, switches, bells, kiosks, vanes, statues)
  for (const feat of snapshot.tileFeatures || []) {
    if (!isInteractiveFeatureHoverable(feat)) continue;
    const baseR = featurePickRadius(feat.kind);
    if (baseR <= 0) continue;
    const pickR = baseR + 0.65;
    const dist = Math.hypot(aimWorldX - feat.x, aimWorldZ - feat.z);
    if (dist <= pickR && dist < bestScore) {
      bestScore = dist;
      best = {
        kind: 'feature',
        id: feat.id,
        x: feat.x,
        z: feat.z,
        radius: Math.max(1.25, baseR + 0.3),
        colorHex: 0x38bdf8,
      };
    }
  }

  return best;
}

/**
 * Custom GLSL target hover outline ring & corner bracket shader (PlaneGeometry, zero RingGeometry).
 * Renders cleanly underneath hovered enemies, chests, and interactive tile features.
 */
export class TargetHoverHighlighter {
  public readonly root: THREE.Group;
  private readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  private readonly color = new THREE.Color(0xef4444);
  private currentTarget: HoveredWorldTarget | null = null;
  private lastColorHex = -1;

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'target_hover_highlighter';

    const geo = new THREE.PlaneGeometry(2, 2);
    geo.rotateX(-Math.PI / 2);

    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xef4444) },
        uTime: { value: 0.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uTime;
        varying vec2 vUv;

        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          if (r > 1.0) discard;

          float angle = atan(p.y, p.x);
          float pulse = 0.88 + 0.12 * sin(uTime * 6.0);

          // Crisp rotating 4-arc target selection brackets + soft inner outline aura
          float rot = angle - uTime * 1.65;
          float bracketMask = smoothstep(-0.12, 0.18, cos(rot * 4.0));
          float outerBracket = (1.0 - smoothstep(0.025, 0.075, abs(r - 0.88))) * (0.28 + 0.72 * bracketMask);
          float innerGlow = smoothstep(0.55, 0.88, r) * (1.0 - smoothstep(0.88, 1.0, r)) * 0.28;
          float coreHalo = (1.0 - smoothstep(0.65, 0.92, r)) * 0.08;

          float alpha = clamp((outerBracket * 0.92 + innerGlow + coreHalo) * pulse, 0.0, 0.94);
          if (alpha < 0.01) discard;

          vec3 col = mix(uColor, vec3(1.0, 0.96, 0.86), clamp(outerBracket * 0.5, 0.0, 0.55));
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.position.y = 0.055;
    this.mesh.renderOrder = 11;
    this.root.add(this.mesh);
    this.root.visible = false;
  }

  public getTarget(): HoveredWorldTarget | null {
    return this.currentTarget;
  }

  public update(
    target: HoveredWorldTarget | null,
    elapsedSec: number
  ): void {
    this.currentTarget = target;
    if (!target) {
      this.root.visible = false;
      return;
    }

    if (this.lastColorHex !== target.colorHex) {
      this.lastColorHex = target.colorHex;
      this.color.setHex(target.colorHex);
      this.mat.uniforms.uColor.value.copy(this.color);
    }

    this.mat.uniforms.uTime.value = elapsedSec;
    this.root.visible = true;
    this.root.position.set(target.x, 0, target.z);
    this.mesh.scale.setScalar(target.radius);
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
