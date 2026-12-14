import * as THREE from 'three';
import type {
  DeckThemeId,
  EnemyEliteAffix,
  EnemyType,
  SpecialEnemyId,
} from '../../../shared/protocol';
import { AFFIX_VISUAL_SPECS } from '../../../shared/decks/enemyVariants';

/**
 * Canonical Mixamo bone socket names used for enemy Tier I-III & realm-identity gear.
 * Matching is prefix-tolerant (`mixamorig:Head` == `Head`) via `normalizeEnemyBoneKey`.
 */
export const MIXAMO_GEAR_BONES = {
  HEAD: 'mixamorig:Head',
  SPINE2: 'mixamorig:Spine2',
  LEFT_ARM: 'mixamorig:LeftArm',
  RIGHT_ARM: 'mixamorig:RightArm',
  LEFT_FOREARM: 'mixamorig:LeftForeArm',
  RIGHT_HAND: 'mixamorig:RightHand',
} as const;

export interface GearSocketMount {
  readonly boneName: string;
  readonly group: THREE.Group;
}

export interface EnemyGearAttachment {
  readonly kind: EnemyType;
  readonly deckId: DeckThemeId;
  readonly tier: 1 | 2 | 3;
  readonly isElite: boolean;
  readonly affix: EnemyEliteAffix | null;
  readonly specialistId: SpecialEnemyId | null;
  readonly sockets: readonly GearSocketMount[];
  readonly isDisposed: () => boolean;
  dispose(): void;
}

export interface SpecialistGearAttachment {
  readonly specialistId: SpecialEnemyId;
  readonly tier: 1 | 2 | 3;
  readonly sockets: readonly GearSocketMount[];
  readonly isDisposed: () => boolean;
  dispose(): void;
}

interface DeckGearPalette {
  readonly primary: number;
  readonly secondary: number;
  readonly metal: number;
  readonly accent: number;
  readonly emissive: number;
  readonly emissiveIntensity: number;
}

const DECK_GEAR_PALETTES: Record<DeckThemeId, DeckGearPalette> = {
  emerald_weald: {
    primary: 0x3f6e34,
    secondary: 0x4d3824,
    metal: 0x5c636a,
    accent: 0x4ade80,
    emissive: 0x2f5e2e,
    emissiveIntensity: 0.16,
  },
  ironpeak_delve: {
    primary: 0x3b302e,
    secondary: 0x7c2d12,
    metal: 0x57534e,
    accent: 0xf97316,
    emissive: 0xea580c,
    emissiveIntensity: 0.45,
  },
  frostpeak_spire: {
    primary: 0x3b5875,
    secondary: 0xdbeafe,
    metal: 0x94a3b8,
    accent: 0x7dd3fc,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.35,
  },
  sunken_empire: {
    primary: 0x1e5c57,
    secondary: 0xb48a3e,
    metal: 0xc29b48,
    accent: 0x2dd4bf,
    emissive: 0x14b8a6,
    emissiveIntensity: 0.3,
  },
};

function resolveGearDeckId(deckId?: DeckThemeId | null): DeckThemeId {
  if (
    typeof deckId === 'string' &&
    Object.prototype.hasOwnProperty.call(DECK_GEAR_PALETTES, deckId)
  ) {
    return deckId as DeckThemeId;
  }
  const msg = `Unknown deck "${String(deckId)}" in EnemyGearSockets`;
  if (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production') {
    throw new Error(`[DECK_FALLBACK] ${msg}`);
  }
  console.error('[DECK_FALLBACK]', msg, '- falling back to emerald_weald');
  return 'emerald_weald';
}

function normalizeTier(tier?: number): 1 | 2 | 3 {
  if (tier === 3) return 3;
  if (tier === 2) return 2;
  return 1;
}

/**
 * Normalizes Mixamo / Armature bone names so `mixamorig:Spine2`, `mixamorig_Spine2`,
 * and `Spine2` map to the same canonical key (`spine2`).
 */
export function normalizeEnemyBoneKey(rawName: string): string {
  return (rawName || '')
    .trim()
    .toLowerCase()
    .replace(/^armature[:_|]?/, '')
    .replace(/^mixamorig[:_]?/, '')
    .replace(/^bip001[:_\s]?/, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Selective painterly PBR tinting using a luminance/saturation mask (patterned after
 * `PropModels.tintPaleCloth`). Keeps pale bone, ivory teeth, and warm skin readable
 * instead of applying a flat whole-mesh wash, with zero cel-shaded outlines.
 */
export function applySelectiveEnemyTint(
  mat: THREE.Material | null | undefined,
  tintColor: number,
  tintStrength: number,
  emissiveColor: number,
  emissiveIntensity: number
): boolean {
  const std = mat as THREE.MeshStandardMaterial | null | undefined;
  if (!std || !std.isMeshStandardMaterial) return false;

  const hadEmissive = std.emissive.getHex() !== 0;
  // Preserve already bright emissive features (eyes, arcane orbs, flame tips)
  if (hadEmissive && (std.emissiveIntensity ?? 1) >= 1.2) return false;

  const clampedStrength = Math.max(0, Math.min(0.85, tintStrength));
  const clampedEmissive = Math.max(0, Math.min(0.45, emissiveIntensity));
  const tintVec = new THREE.Color(tintColor);
  const emVec = new THREE.Color(emissiveColor);

  if (!hadEmissive) {
    std.emissive.copy(emVec);
    std.emissiveIntensity = clampedEmissive;
  } else {
    std.emissive.lerp(emVec, 0.45);
    std.emissiveIntensity = Math.max(std.emissiveIntensity ?? 0, clampedEmissive);
  }

  std.onBeforeCompile = (shader) => {
    shader.uniforms.uEnemyTintColor = { value: tintVec };
    shader.uniforms.uEnemyTintStrength = { value: clampedStrength };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vEnemyTintMaskHint;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvEnemyTintMaskHint = clamp(position.y * 0.65, 0.0, 1.0);'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uEnemyTintColor;\nuniform float uEnemyTintStrength;\nvarying float vEnemyTintMaskHint;'
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  float hi = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
  float lo = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
  float sat = (hi - lo) / max(hi, 0.001);
  float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  // Preserve pale bone/ivory highlights (high luma + low sat) and deep shadow crevices
  float boneProtect = smoothstep(0.62, 0.88, luma) * (1.0 - smoothstep(0.16, 0.42, sat));
  float midtoneGate = smoothstep(0.08, 0.24, luma) * (1.0 - boneProtect * 0.78);
  float selectiveMask = clamp(midtoneGate * mix(0.75, 1.0, vEnemyTintMaskHint) * uEnemyTintStrength, 0.0, 0.68);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * mix(vec3(1.0), uEnemyTintColor * 1.45, 0.72), selectiveMask);
}`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  float eHi = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
  float eLo = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
  float eSat = (eHi - eLo) / max(eHi, 0.001);
  float eLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  float eBoneProtect = smoothstep(0.65, 0.90, eLuma) * (1.0 - smoothstep(0.16, 0.40, eSat));
  totalEmissiveRadiance *= mix(0.28, 1.0, 1.0 - eBoneProtect * 0.75);
}`
      );
  };
  std.customProgramCacheKey = () => 'procedura-enemy-selective-tint-v1';
  std.userData.selectiveEnemyTint = {
    tintColor,
    tintStrength: clampedStrength,
    emissiveColor,
    emissiveIntensity: clampedEmissive,
  };
  std.needsUpdate = true;
  return true;
}

class GearResourceTracker {
  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly materials = new Set<THREE.Material>();
  private readonly groups = new Map<string, THREE.Group>();
  private disposed = false;

  public getSocketGroup(boneName: string): THREE.Group {
    let grp = this.groups.get(boneName);
    if (!grp) {
      grp = new THREE.Group();
      grp.name = `EnemyGearSocket_${normalizeEnemyBoneKey(boneName)}`;
      grp.userData.targetBone = boneName;
      this.groups.set(boneName, grp);
    }
    return grp;
  }

  public addMesh(
    boneName: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    pos?: [number, number, number],
    rot?: [number, number, number],
    name?: string
  ): THREE.Mesh {
    this.geometries.add(geometry);
    this.materials.add(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    if (name) mesh.name = name;
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    this.getSocketGroup(boneName).add(mesh);
    return mesh;
  }

  public registerMaterial<T extends THREE.Material>(mat: T): T {
    this.materials.add(mat);
    return mat;
  }

  public toMounts(): GearSocketMount[] {
    const out: GearSocketMount[] = [];
    for (const [boneName, group] of this.groups.entries()) {
      out.push({ boneName, group });
    }
    return out;
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const grp of this.groups.values()) {
      if (grp.parent) grp.parent.remove(grp);
    }
    for (const geo of this.geometries) {
      geo.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose();
    }
    this.geometries.clear();
    this.materials.clear();
    this.groups.clear();
  }
}

function makeStandardMat(
  tracker: GearResourceTracker,
  params: THREE.MeshStandardMaterialParameters
): THREE.MeshStandardMaterial {
  return tracker.registerMaterial(
    new THREE.MeshStandardMaterial({
      roughness: 0.58,
      metalness: 0.25,
      ...params,
    })
  );
}

function appendDeckIdentitySockets(
  tracker: GearResourceTracker,
  deckId: DeckThemeId,
  palette: DeckGearPalette,
  tier: 1 | 2 | 3,
  skipHead = false
): void {
  const tierScale = tier === 3 ? 1.16 : tier === 2 ? 1.08 : 1.0;

  if (deckId === 'emerald_weald') {
    const antlerMat = makeStandardMat(tracker, {
      color: palette.secondary,
      roughness: 0.82,
      metalness: 0.08,
    });
    const mossMat = makeStandardMat(tracker, {
      color: palette.primary,
      emissive: palette.emissive,
      emissiveIntensity: palette.emissiveIntensity,
      roughness: 0.86,
      metalness: 0.04,
    });
    if (!skipHead) {
      // Briar-antlers on Head
      for (const side of [-1, 1] as const) {
        tracker.addMesh(
          MIXAMO_GEAR_BONES.HEAD,
          new THREE.ConeGeometry(0.032 * tierScale, 0.28 * tierScale, 6),
          antlerMat,
          [side * 0.13, 0.22, -0.02],
          [0.18, 0, -side * 0.42],
          side < 0 ? 'WealdBriarAntlerL' : 'WealdBriarAntlerR'
        );
        tracker.addMesh(
          MIXAMO_GEAR_BONES.HEAD,
          new THREE.ConeGeometry(0.02 * tierScale, 0.14 * tierScale, 5),
          antlerMat,
          [side * 0.21, 0.28, 0.02],
          [0.12, 0, -side * 0.85]
        );
      }
    }
    // Moss mantle on Spine2
    tracker.addMesh(
      MIXAMO_GEAR_BONES.SPINE2,
      new THREE.CylinderGeometry(0.22 * tierScale, 0.29 * tierScale, 0.16, 10),
      mossMat,
      [0, 0.08, -0.02],
      [0.12, 0, 0],
      'WealdMossMantle'
    );
    return;
  }

  if (deckId === 'ironpeak_delve') {
    const ironMat = makeStandardMat(tracker, {
      color: palette.metal,
      metalness: 0.72,
      roughness: 0.42,
    });
    const emberMat = makeStandardMat(tracker, {
      color: palette.accent,
      emissive: palette.emissive,
      emissiveIntensity: 0.75,
      roughness: 0.35,
      metalness: 0.18,
    });
    // Slag-gorget on Spine2
    tracker.addMesh(
      MIXAMO_GEAR_BONES.SPINE2,
      new THREE.TorusGeometry(0.18 * tierScale, 0.048, 6, 12),
      ironMat,
      [0, 0.16, 0.02],
      [Math.PI / 2 - 0.15, 0, 0],
      'IronpeakSlagGorget'
    );
    // Ember brazier pack on Spine2
    tracker.addMesh(
      MIXAMO_GEAR_BONES.SPINE2,
      new THREE.CylinderGeometry(0.12 * tierScale, 0.1 * tierScale, 0.22, 8),
      ironMat,
      [0, 0.04, -0.2],
      [0.15, 0, 0],
      'IronpeakBrazierPack'
    );
    tracker.addMesh(
      MIXAMO_GEAR_BONES.SPINE2,
      new THREE.OctahedronGeometry(0.08 * tierScale, 0),
      emberMat,
      [0, 0.17, -0.22],
      [0, 0, 0],
      'IronpeakBrazierCore'
    );
    return;
  }

  if (deckId === 'frostpeak_spire') {
    const iceMat = makeStandardMat(tracker, {
      color: palette.accent,
      emissive: palette.emissive,
      emissiveIntensity: 0.42,
      roughness: 0.22,
      metalness: 0.3,
    });
    const furMat = makeStandardMat(tracker, {
      color: palette.secondary,
      roughness: 0.9,
      metalness: 0.04,
    });
    // Fur trim collar on Spine2
    tracker.addMesh(
      MIXAMO_GEAR_BONES.SPINE2,
      new THREE.TorusGeometry(0.2 * tierScale, 0.06, 7, 12),
      furMat,
      [0, 0.14, 0],
      [Math.PI / 2, 0, 0],
      'FrostpeakFurTrim'
    );
    // Jagged ice-crest pauldrons on LeftArm & RightArm
    for (const [bone, side] of [
      [MIXAMO_GEAR_BONES.LEFT_ARM, 1],
      [MIXAMO_GEAR_BONES.RIGHT_ARM, -1],
    ] as const) {
      tracker.addMesh(
        bone,
        new THREE.ConeGeometry(0.065 * tierScale, 0.26 * tierScale, 5),
        iceMat,
        [side * 0.04, 0.1, 0],
        [0, 0, side * 0.48],
        side > 0 ? 'FrostpeakIceCrestL' : 'FrostpeakIceCrestR'
      );
      tracker.addMesh(
        bone,
        new THREE.ConeGeometry(0.045 * tierScale, 0.18 * tierScale, 5),
        iceMat,
        [side * 0.09, 0.04, -0.04],
        [-0.2, 0, side * 0.85]
      );
    }
    return;
  }

  // sunken_empire: barnacle-encrusted shell, coral finial, brass trim
  const brassMat = makeStandardMat(tracker, {
    color: palette.metal,
    metalness: 0.78,
    roughness: 0.34,
  });
  const shellMat = makeStandardMat(tracker, {
    color: palette.primary,
    emissive: palette.emissive,
    emissiveIntensity: 0.22,
    roughness: 0.62,
    metalness: 0.2,
  });
  const coralMat = makeStandardMat(tracker, {
    color: 0xfb7185,
    emissive: 0x14b8a6,
    emissiveIntensity: 0.25,
    roughness: 0.55,
    metalness: 0.1,
  });
  const barnacleMat = makeStandardMat(tracker, {
    color: 0xd6d3c9,
    roughness: 0.85,
    metalness: 0.05,
  });

  // Barnacle-encrusted shell on Spine2
  tracker.addMesh(
    MIXAMO_GEAR_BONES.SPINE2,
    new THREE.SphereGeometry(0.2 * tierScale, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6),
    shellMat,
    [0, 0.04, -0.15],
    [-Math.PI / 2, 0, 0],
    'SunkenBarnacleShell'
  );
  for (const [bx, by, bz] of [
    [-0.08, 0.1, -0.25],
    [0.09, 0.03, -0.24],
    [0.0, -0.06, -0.26],
  ]) {
    tracker.addMesh(
      MIXAMO_GEAR_BONES.SPINE2,
      new THREE.CylinderGeometry(0.025, 0.042, 0.05, 6),
      barnacleMat,
      [bx, by, bz],
      [-Math.PI / 2, 0, 0]
    );
  }
  if (!skipHead) {
    // Coral finial on Head
    tracker.addMesh(
      MIXAMO_GEAR_BONES.HEAD,
      new THREE.ConeGeometry(0.045 * tierScale, 0.2 * tierScale, 6),
      coralMat,
      [0, 0.24, 0.02],
      [0.12, 0, 0.15],
      'SunkenCoralFinial'
    );
  }
  // Brass trim rings on LeftArm & RightArm
  for (const [bone, side] of [
    [MIXAMO_GEAR_BONES.LEFT_ARM, 1],
    [MIXAMO_GEAR_BONES.RIGHT_ARM, -1],
  ] as const) {
    tracker.addMesh(
      bone,
      new THREE.TorusGeometry(0.09 * tierScale, 0.022, 6, 10),
      brassMat,
      [side * 0.02, 0.03, 0],
      [0, Math.PI / 2, 0],
      side > 0 ? 'SunkenBrassTrimL' : 'SunkenBrassTrimR'
    );
  }
}

function appendTierArmorSockets(
  tracker: GearResourceTracker,
  kind: EnemyType,
  palette: DeckGearPalette,
  tier: 1 | 2 | 3,
  hasSpecialist = false
): void {
  if (tier < 2) return;

  const ironArmorMat = makeStandardMat(tracker, {
    color: 0x64748b,
    metalness: 0.78,
    roughness: 0.34,
  });
  const trimMat = makeStandardMat(tracker, {
    color: palette.metal,
    metalness: 0.72,
    roughness: 0.38,
  });

  // Tier II: Iron shoulder pauldrons & reinforced weapon cap
  for (const [bone, side] of [
    [MIXAMO_GEAR_BONES.LEFT_ARM, 1],
    [MIXAMO_GEAR_BONES.RIGHT_ARM, -1],
  ] as const) {
    tracker.addMesh(
      bone,
      new THREE.SphereGeometry(0.13, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      ironArmorMat,
      [side * 0.02, 0.04, 0],
      [0, 0, -side * 0.28],
      side > 0 ? 'Tier2PauldronL' : 'Tier2PauldronR'
    );
  }
  if (!hasSpecialist) {
    tracker.addMesh(
      MIXAMO_GEAR_BONES.RIGHT_HAND,
      new THREE.CylinderGeometry(0.065, 0.075, 0.14, 8),
      trimMat,
      [0, 0.05, 0.02],
      [0, 0, Math.PI * 0.5],
      'Tier2WeaponCap'
    );
  }

  if (tier < 3) return;

  if (!hasSpecialist) {
    // Tier III: Spiked war-helm on Head
    const warHelmMat = makeStandardMat(tracker, {
      color: 0x475569,
      metalness: 0.82,
      roughness: 0.28,
    });
    tracker.addMesh(
      MIXAMO_GEAR_BONES.HEAD,
      new THREE.SphereGeometry(0.19, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
      warHelmMat,
      [0, 0.06, 0],
      [0, 0, 0],
      'Tier3WarHelm'
    );
    tracker.addMesh(
      MIXAMO_GEAR_BONES.HEAD,
      new THREE.ConeGeometry(0.042, 0.22, 6),
      trimMat,
      [0, 0.27, 0.02],
      [0.12, 0, 0],
      'Tier3WarHelmSpike'
    );
  }

  // Tier III: Glowing buckler on skeleton LeftForeArm (telegraphing shield_slam)
  if (kind === 'skeleton') {
    const bucklerGlowMat = makeStandardMat(tracker, {
      color: 0xfacc15,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.85,
      metalness: 0.55,
      roughness: 0.3,
    });
    tracker.addMesh(
      MIXAMO_GEAR_BONES.LEFT_FOREARM,
      new THREE.CylinderGeometry(0.24, 0.24, 0.05, 12),
      ironArmorMat,
      [0.06, 0.04, 0.08],
      [0, 0, Math.PI * 0.5],
      'Tier3SkeletonBuckler'
    );
    tracker.addMesh(
      MIXAMO_GEAR_BONES.LEFT_FOREARM,
      new THREE.TorusGeometry(0.22, 0.025, 6, 14),
      bucklerGlowMat,
      [0.09, 0.04, 0.08],
      [0, Math.PI / 2, 0],
      'Tier3SkeletonBucklerRim'
    );
  }

  // Tier III: Volatile fuse-cask backpack on goblin_archer Spine2 (telegraphing fire_pot)
  if (kind === 'goblin_archer') {
    const kegMat = makeStandardMat(tracker, {
      color: 0x7c2d12,
      roughness: 0.72,
      metalness: 0.22,
    });
    const sparkMat = makeStandardMat(tracker, {
      color: 0xfef08a,
      emissive: 0xf97316,
      emissiveIntensity: 1.25,
      roughness: 0.25,
    });
    tracker.addMesh(
      MIXAMO_GEAR_BONES.SPINE2,
      new THREE.CylinderGeometry(0.14, 0.13, 0.28, 10),
      kegMat,
      [0, 0.04, -0.2],
      [0.2, 0, 0],
      'Tier3GoblinFuseCask'
    );
    tracker.addMesh(
      MIXAMO_GEAR_BONES.SPINE2,
      new THREE.SphereGeometry(0.06, 8, 8),
      sparkMat,
      [0.05, 0.23, -0.24],
      [0, 0, 0],
      'Tier3GoblinFuseSpark'
    );
  }
}

function appendEliteAndAffixSockets(
  tracker: GearResourceTracker,
  palette: DeckGearPalette,
  tier: 1 | 2 | 3,
  isElite: boolean,
  affix: EnemyEliteAffix | null
): void {
  if (isElite) {
    if (tier >= 3) {
      // Tier III Crown + Champion back-banner
      const goldMat = makeStandardMat(tracker, {
        color: 0xf0c25d,
        emissive: 0xd97706,
        emissiveIntensity: 0.28,
        metalness: 0.82,
        roughness: 0.28,
      });
      const bannerMat = makeStandardMat(tracker, {
        color: palette.accent,
        emissive: palette.emissive,
        emissiveIntensity: 0.35,
        roughness: 0.72,
        metalness: 0.1,
        side: THREE.DoubleSide,
      });
      tracker.addMesh(
        MIXAMO_GEAR_BONES.HEAD,
        new THREE.CylinderGeometry(0.17, 0.18, 0.07, 10, 1, true),
        goldMat,
        [0, 0.22, 0],
        [0, 0, 0],
        'EliteTier3CrownBand'
      );
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2;
        tracker.addMesh(
          MIXAMO_GEAR_BONES.HEAD,
          new THREE.ConeGeometry(0.035, 0.12, 5),
          goldMat,
          [Math.cos(ang) * 0.15, 0.29, Math.sin(ang) * 0.15]
        );
      }
      tracker.addMesh(
        MIXAMO_GEAR_BONES.SPINE2,
        new THREE.CylinderGeometry(0.02, 0.022, 0.85, 6),
        goldMat,
        [0, 0.38, -0.22],
        [-0.12, 0, 0],
        'ChampionBannerPole'
      );
      tracker.addMesh(
        MIXAMO_GEAR_BONES.SPINE2,
        new THREE.PlaneGeometry(0.32, 0.48),
        bannerMat,
        [0, 0.56, -0.26],
        [-0.12, 0, 0],
        'ChampionBackBanner'
      );
    } else if (tier === 2) {
      // Tier II Iron crest
      const crestMat = makeStandardMat(tracker, {
        color: 0x9fb4c8,
        metalness: 0.78,
        roughness: 0.32,
      });
      tracker.addMesh(
        MIXAMO_GEAR_BONES.HEAD,
        new THREE.BoxGeometry(0.05, 0.16, 0.26),
        crestMat,
        [0, 0.22, 0],
        [0, 0, 0],
        'EliteTier2IronCrest'
      );
    } else {
      const browMat = makeStandardMat(tracker, {
        color: 0x94a3b8,
        metalness: 0.72,
        roughness: 0.38,
      });
      tracker.addMesh(
        MIXAMO_GEAR_BONES.HEAD,
        new THREE.TorusGeometry(0.16, 0.022, 6, 12),
        browMat,
        [0, 0.14, 0],
        [Math.PI / 2, 0, 0],
        'EliteTier1BrowBand'
      );
    }
  }

  if (affix && affix in AFFIX_VISUAL_SPECS) {
    const spec = AFFIX_VISUAL_SPECS[affix];
    const sigilMat = makeStandardMat(tracker, {
      color: spec.accentColor,
      emissive: spec.emissiveColor,
      emissiveIntensity: 0.55,
      metalness: 0.45,
      roughness: 0.35,
    });
    tracker.addMesh(
      MIXAMO_GEAR_BONES.SPINE2,
      new THREE.OctahedronGeometry(0.075, 0),
      sigilMat,
      [0, 0.06, 0.18],
      [0, 0, 0],
      `AffixChestSigil_${affix}`
    );
    tracker.addMesh(
      MIXAMO_GEAR_BONES.LEFT_ARM,
      new THREE.OctahedronGeometry(0.055, 0),
      sigilMat,
      [0.09, 0.07, 0.02],
      [0, 0, 0],
      `AffixShoulderSigil_${affix}`
    );
  }
}

type SpecialistSocketAppender = (tracker: GearResourceTracker, scale: number) => void;

function appendTollKeeperSockets(tracker: GearResourceTracker, scale: number): void {
  const navyClothMat = makeStandardMat(tracker, {
    color: 0x1e293b,
    roughness: 0.84,
    metalness: 0.06,
  });
  const leatherMat = makeStandardMat(tracker, {
    color: 0x3b2618,
    roughness: 0.72,
    metalness: 0.12,
  });
  const brassMat = makeStandardMat(tracker, {
    color: 0xd4a857,
    emissive: 0x6b4a12,
    emissiveIntensity: 0.18,
    metalness: 0.82,
    roughness: 0.3,
  });
  const crimsonPaintMat = makeStandardMat(tracker, {
    color: 0xb91c1c,
    roughness: 0.68,
    metalness: 0.08,
  });
  const creamPaintMat = makeStandardMat(tracker, {
    color: 0xf3e5c8,
    roughness: 0.72,
    metalness: 0.05,
  });
  const woodMat = makeStandardMat(tracker, {
    color: 0x5c3a21,
    roughness: 0.78,
    metalness: 0.08,
  });

  // HEAD: oversized flat Victorian customs cap with lacquered visor & brass tariff crest
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.CylinderGeometry(0.28 * scale, 0.21 * scale, 0.13 * scale, 12),
    navyClothMat,
    [0, 0.2 * scale, 0],
    [0.06, 0, 0],
    'TollKeeperCustomsCapCrown'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.CylinderGeometry(0.22 * scale, 0.22 * scale, 0.045 * scale, 12),
    brassMat,
    [0, 0.13 * scale, 0],
    [0.06, 0, 0],
    'TollKeeperCustomsCapBand'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.BoxGeometry(0.32 * scale, 0.028 * scale, 0.19 * scale),
    leatherMat,
    [0, 0.115 * scale, 0.17 * scale],
    [0.24, 0, 0],
    'TollKeeperCustomsCapVisor'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.CylinderGeometry(0.055 * scale, 0.055 * scale, 0.025 * scale, 10),
    brassMat,
    [0, 0.2 * scale, 0.23 * scale],
    [Math.PI / 2, 0, 0],
    'TollKeeperCustomsBadge'
  );

  // RIGHT_HAND: striped timber toll-pole (heraldic crimson & cream bands + brass finial)
  const segLen = 0.21 * scale;
  for (let i = 0; i < 6; i++) {
    tracker.addMesh(
      MIXAMO_GEAR_BONES.RIGHT_HAND,
      new THREE.CylinderGeometry(0.046 * scale, 0.046 * scale, segLen, 8),
      i % 2 === 0 ? crimsonPaintMat : creamPaintMat,
      [0, (i - 1.5) * segLen, 0.04 * scale],
      [0, 0, 0],
      i === 0 ? 'TollKeeperStripedTollPole' : undefined
    );
  }
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.SphereGeometry(0.078 * scale, 10, 8),
    brassMat,
    [0, 4.7 * segLen - 1.5 * segLen, 0.04 * scale],
    [0, 0, 0],
    'TollKeeperTollPoleFinial'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.ConeGeometry(0.058 * scale, 0.095 * scale, 8),
    brassMat,
    [0.08 * scale, 3.6 * segLen - 1.5 * segLen, 0.04 * scale],
    [0, 0, -0.3],
    'TollKeeperTollPoleBell'
  );

  // SPINE2: brass stamp-box pack with leather straps & tariff scroll
  tracker.addMesh(
    MIXAMO_GEAR_BONES.SPINE2,
    new THREE.BoxGeometry(0.36 * scale, 0.3 * scale, 0.22 * scale),
    woodMat,
    [0, 0.04 * scale, -0.24 * scale],
    [0.08, 0, 0],
    'TollKeeperStampBoxPack'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.SPINE2,
    new THREE.BoxGeometry(0.39 * scale, 0.05 * scale, 0.24 * scale),
    brassMat,
    [0, 0.16 * scale, -0.24 * scale],
    [0.08, 0, 0],
    'TollKeeperStampBoxTrimTop'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.SPINE2,
    new THREE.BoxGeometry(0.39 * scale, 0.05 * scale, 0.24 * scale),
    brassMat,
    [0, -0.08 * scale, -0.24 * scale],
    [0.08, 0, 0],
    'TollKeeperStampBoxTrimBottom'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.SPINE2,
    new THREE.CylinderGeometry(0.052 * scale, 0.052 * scale, 0.34 * scale, 8),
    creamPaintMat,
    [0, 0.23 * scale, -0.23 * scale],
    [0, 0, Math.PI / 2],
    'TollKeeperTariffScroll'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.SPINE2,
    new THREE.CylinderGeometry(0.04 * scale, 0.062 * scale, 0.12 * scale, 8),
    brassMat,
    [0.12 * scale, 0.22 * scale, -0.3 * scale],
    [0.3, 0, -0.2],
    'TollKeeperWaxStamp'
  );
}

function appendVaultBailiffSockets(tracker: GearResourceTracker, scale: number): void {
  const forgedIronMat = makeStandardMat(tracker, {
    color: 0x3b424c,
    metalness: 0.84,
    roughness: 0.34,
  });
  const rivetedSteelMat = makeStandardMat(tracker, {
    color: 0x64748b,
    metalness: 0.82,
    roughness: 0.28,
  });
  const antiqueBrassMat = makeStandardMat(tracker, {
    color: 0xe0b246,
    emissive: 0x7c5312,
    emissiveIntensity: 0.22,
    metalness: 0.86,
    roughness: 0.26,
  });
  const oakMat = makeStandardMat(tracker, {
    color: 0x4b301c,
    roughness: 0.8,
    metalness: 0.08,
  });

  // HEAD: iron ledger-crown with crenellated battlements & brass keyhole crest
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.CylinderGeometry(0.23 * scale, 0.24 * scale, 0.12 * scale, 10, 1, true),
    forgedIronMat,
    [0, 0.17 * scale, 0],
    [0, 0, 0],
    'VaultBailiffLedgerCrown'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.TorusGeometry(0.235 * scale, 0.024 * scale, 6, 14),
    antiqueBrassMat,
    [0, 0.12 * scale, 0],
    [Math.PI / 2, 0, 0],
    'VaultBailiffCrownRim'
  );
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    tracker.addMesh(
      MIXAMO_GEAR_BONES.HEAD,
      new THREE.BoxGeometry(0.085 * scale, 0.12 * scale, 0.055 * scale),
      forgedIronMat,
      [Math.cos(ang) * 0.21 * scale, 0.26 * scale, Math.sin(ang) * 0.21 * scale],
      [0, -ang, 0]
    );
  }
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.CylinderGeometry(0.055 * scale, 0.055 * scale, 0.03 * scale, 10),
    antiqueBrassMat,
    [0, 0.2 * scale, 0.24 * scale],
    [Math.PI / 2, 0, 0],
    'VaultBailiffKeyholeCrest'
  );

  // LEFT_ARM: riveted vault-door buckler with 3-spoke brass combination wheel
  tracker.addMesh(
    MIXAMO_GEAR_BONES.LEFT_ARM,
    new THREE.CylinderGeometry(0.36 * scale, 0.36 * scale, 0.085 * scale, 14),
    forgedIronMat,
    [0.14 * scale, -0.08 * scale, 0.1 * scale],
    [0, 0, Math.PI / 2],
    'VaultBailiffVaultBuckler'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.LEFT_ARM,
    new THREE.TorusGeometry(0.35 * scale, 0.036 * scale, 8, 16),
    antiqueBrassMat,
    [0.18 * scale, -0.08 * scale, 0.1 * scale],
    [0, Math.PI / 2, 0],
    'VaultBailiffBucklerRim'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.LEFT_ARM,
    new THREE.TorusGeometry(0.14 * scale, 0.025 * scale, 6, 12),
    antiqueBrassMat,
    [0.22 * scale, -0.08 * scale, 0.1 * scale],
    [0, Math.PI / 2, 0],
    'VaultBailiffVaultWheel'
  );
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    tracker.addMesh(
      MIXAMO_GEAR_BONES.LEFT_ARM,
      new THREE.SphereGeometry(0.028 * scale, 6, 6),
      rivetedSteelMat,
      [0.19 * scale, -0.08 * scale + Math.cos(ang) * 0.27 * scale, 0.1 * scale + Math.sin(ang) * 0.27 * scale]
    );
  }
  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI;
    tracker.addMesh(
      MIXAMO_GEAR_BONES.LEFT_ARM,
      new THREE.BoxGeometry(0.028 * scale, 0.26 * scale, 0.028 * scale),
      antiqueBrassMat,
      [0.22 * scale, -0.08 * scale, 0.1 * scale],
      [ang, 0, 0]
    );
  }

  // RIGHT_HAND: heavy brass coin-key ceremonial mace
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.CylinderGeometry(0.044 * scale, 0.05 * scale, 0.96 * scale, 8),
    oakMat,
    [0, 0.22 * scale, 0.04 * scale],
    [0, 0, 0],
    'VaultBailiffCoinKeyMace'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.TorusGeometry(0.18 * scale, 0.048 * scale, 8, 14),
    antiqueBrassMat,
    [0, 0.78 * scale, 0.04 * scale],
    [0, 0, 0],
    'VaultBailiffKeyBow'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.CylinderGeometry(0.12 * scale, 0.12 * scale, 0.055 * scale, 12),
    antiqueBrassMat,
    [0, 0.78 * scale, 0.04 * scale],
    [Math.PI / 2, 0, 0],
    'VaultBailiffBullionCoinCore'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.BoxGeometry(0.18 * scale, 0.09 * scale, 0.06 * scale),
    antiqueBrassMat,
    [0.12 * scale, 0.54 * scale, 0.04 * scale],
    [0, 0, 0],
    'VaultBailiffKeyTeeth'
  );
}

function appendGamekeeperSockets(tracker: GearResourceTracker, scale: number): void {
  const forestFeltMat = makeStandardMat(tracker, {
    color: 0x224c2a,
    roughness: 0.88,
    metalness: 0.04,
  });
  const leatherMat = makeStandardMat(tracker, {
    color: 0x5c381e,
    roughness: 0.78,
    metalness: 0.1,
  });
  const brassMat = makeStandardMat(tracker, {
    color: 0xd9a94b,
    emissive: 0x6b4a12,
    emissiveIntensity: 0.18,
    metalness: 0.82,
    roughness: 0.3,
  });
  const featherCrimsonMat = makeStandardMat(tracker, {
    color: 0xdc2626,
    emissive: 0x7f1d1d,
    emissiveIntensity: 0.2,
    roughness: 0.65,
    metalness: 0.05,
  });
  const featherGoldMat = makeStandardMat(tracker, {
    color: 0xf59e0b,
    roughness: 0.65,
    metalness: 0.08,
  });
  const steelMat = makeStandardMat(tracker, {
    color: 0x64748b,
    metalness: 0.78,
    roughness: 0.34,
  });
  const hempNetMat = makeStandardMat(tracker, {
    color: 0xc2a878,
    roughness: 0.92,
    metalness: 0.02,
  });

  // HEAD: oversized feathered warden hat
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.CylinderGeometry(0.36 * scale, 0.38 * scale, 0.036 * scale, 14),
    forestFeltMat,
    [0, 0.14 * scale, 0],
    [0.08, 0, -0.06],
    'GamekeeperWardenHatBrim'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.ConeGeometry(0.22 * scale, 0.34 * scale, 12),
    forestFeltMat,
    [0, 0.3 * scale, -0.02 * scale],
    [-0.14, 0, -0.06],
    'GamekeeperWardenHatCrown'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.TorusGeometry(0.21 * scale, 0.028 * scale, 6, 12),
    leatherMat,
    [0, 0.17 * scale, -0.01 * scale],
    [Math.PI / 2 + 0.06, 0, 0],
    'GamekeeperHatBand'
  );
  // Jaunty layered pheasant plume
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.ConeGeometry(0.055 * scale, 0.44 * scale, 6),
    featherCrimsonMat,
    [0.19 * scale, 0.38 * scale, -0.06 * scale],
    [-0.28, 0, -0.45],
    'GamekeeperHatPlume'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.ConeGeometry(0.036 * scale, 0.32 * scale, 6),
    featherGoldMat,
    [0.24 * scale, 0.34 * scale, -0.03 * scale],
    [-0.18, 0, -0.68]
  );

  // SPINE2: coiled Victorian brass hunting horn slung on back
  tracker.addMesh(
    MIXAMO_GEAR_BONES.SPINE2,
    new THREE.TorusGeometry(0.18 * scale, 0.032 * scale, 8, 16),
    brassMat,
    [0.08 * scale, 0.04 * scale, -0.22 * scale],
    [0.2, 0.3, 0.25],
    'GamekeeperBrassHorn'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.SPINE2,
    new THREE.ConeGeometry(0.11 * scale, 0.22 * scale, 10, 1, true),
    brassMat,
    [-0.12 * scale, 0.16 * scale, -0.26 * scale],
    [0.3, 0.2, 0.85],
    'GamekeeperBrassHornBell'
  );

  // RIGHT_HAND: net-caster crossbow with bundled hemp net canister
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.BoxGeometry(0.09 * scale, 0.1 * scale, 0.66 * scale),
    leatherMat,
    [0, 0.04 * scale, 0.22 * scale],
    [0, 0, 0],
    'GamekeeperNetCrossbowStock'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.TorusGeometry(0.32 * scale, 0.032 * scale, 6, 14, Math.PI),
    steelMat,
    [0, 0.05 * scale, 0.48 * scale],
    [Math.PI / 2, 0, Math.PI],
    'GamekeeperNetCrossbowProd'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.CylinderGeometry(0.085 * scale, 0.075 * scale, 0.22 * scale, 10),
    hempNetMat,
    [0, 0.1 * scale, 0.44 * scale],
    [Math.PI / 2, 0, 0],
    'GamekeeperNetCanister'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.TorusGeometry(0.088 * scale, 0.02 * scale, 6, 10),
    brassMat,
    [0, 0.1 * scale, 0.52 * scale],
    [0, 0, 0],
    'GamekeeperNetBrassCollar'
  );
}

function appendSafetySapperSockets(tracker: GearResourceTracker, scale: number): void {
  const polishedBrassMat = makeStandardMat(tracker, {
    color: 0xe3b142,
    emissive: 0x784f10,
    emissiveIntensity: 0.2,
    metalness: 0.84,
    roughness: 0.26,
  });
  const darkIronMat = makeStandardMat(tracker, {
    color: 0x2f353d,
    metalness: 0.78,
    roughness: 0.38,
  });
  const amberConeMat = makeStandardMat(tracker, {
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.78,
    roughness: 0.36,
    metalness: 0.22,
  });
  const rubyGlassMat = makeStandardMat(tracker, {
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.05,
    roughness: 0.2,
    metalness: 0.1,
  });
  const timberFrameMat = makeStandardMat(tracker, {
    color: 0x5c3c22,
    roughness: 0.82,
    metalness: 0.08,
  });

  // HEAD: comically oversized riveted Victorian brass hard-hat
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.SphereGeometry(0.28 * scale, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
    polishedBrassMat,
    [0, 0.1 * scale, 0],
    [0, 0, 0],
    'SafetySapperBrassHardHat'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.TorusGeometry(0.29 * scale, 0.042 * scale, 8, 16),
    polishedBrassMat,
    [0, 0.1 * scale, 0],
    [Math.PI / 2, 0, 0],
    'SafetySapperHardHatBrim'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.BoxGeometry(0.068 * scale, 0.11 * scale, 0.44 * scale),
    polishedBrassMat,
    [0, 0.35 * scale, 0],
    [0, 0, 0],
    'SafetySapperHardHatRidge'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.BoxGeometry(0.14 * scale, 0.09 * scale, 0.04 * scale),
    darkIronMat,
    [0, 0.21 * scale, 0.26 * scale],
    [-0.2, 0, 0],
    'SafetySapperInspectPlate'
  );

  // SPINE2: strapped bundle of glowing amber Victorian hazard warning cones
  tracker.addMesh(
    MIXAMO_GEAR_BONES.SPINE2,
    new THREE.BoxGeometry(0.36 * scale, 0.28 * scale, 0.12 * scale),
    timberFrameMat,
    [0, 0.04 * scale, -0.2 * scale],
    [0.08, 0, 0],
    'SafetySapperConePackFrame'
  );
  const coneOffsets: readonly [number, number, number, number][] = [
    [-0.12, 0.12, -0.27, 0.18],
    [0.0, 0.18, -0.29, 0.0],
    [0.12, 0.12, -0.27, -0.18],
  ];
  coneOffsets.forEach(([cx, cy, cz, rz], idx) => {
    tracker.addMesh(
      MIXAMO_GEAR_BONES.SPINE2,
      new THREE.ConeGeometry(0.088 * scale, 0.3 * scale, 8),
      amberConeMat,
      [cx * scale, cy * scale, cz * scale],
      [0.24, 0, rz],
      idx === 0 ? 'SafetySapperWarningCones' : undefined
    );
    tracker.addMesh(
      MIXAMO_GEAR_BONES.SPINE2,
      new THREE.CylinderGeometry(0.1 * scale, 0.1 * scale, 0.035 * scale, 8),
      darkIronMat,
      [cx * scale, (cy - 0.14) * scale, (cz + 0.03) * scale],
      [0.24, 0, rz]
    );
  });

  // RIGHT_HAND: Victorian red-glass signal lantern
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.CylinderGeometry(0.095 * scale, 0.095 * scale, 0.2 * scale, 10),
    rubyGlassMat,
    [0, -0.18 * scale, 0.08 * scale],
    [0, 0, 0],
    'SafetySapperRedLantern'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.ConeGeometry(0.13 * scale, 0.095 * scale, 10),
    darkIronMat,
    [0, -0.04 * scale, 0.08 * scale],
    [0, 0, 0],
    'SafetySapperLanternHood'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.CylinderGeometry(0.115 * scale, 0.125 * scale, 0.065 * scale, 10),
    polishedBrassMat,
    [0, -0.3 * scale, 0.08 * scale],
    [0, 0, 0],
    'SafetySapperLanternBase'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.TorusGeometry(0.075 * scale, 0.018 * scale, 6, 10),
    darkIronMat,
    [0, 0.04 * scale, 0.08 * scale],
    [0, Math.PI / 2, 0],
    'SafetySapperLanternBail'
  );
}

function appendTrafficWardenSockets(tracker: GearResourceTracker, scale: number): void {
  const constableNavyMat = makeStandardMat(tracker, {
    color: 0x162238,
    roughness: 0.72,
    metalness: 0.18,
  });
  const brassMat = makeStandardMat(tracker, {
    color: 0xd9ad4e,
    emissive: 0x6b4a12,
    emissiveIntensity: 0.18,
    metalness: 0.84,
    roughness: 0.28,
  });
  const haltCrimsonMat = makeStandardMat(tracker, {
    color: 0xc81e1e,
    emissive: 0x7f1d1d,
    emissiveIntensity: 0.24,
    roughness: 0.5,
    metalness: 0.16,
  });
  const proceedEmeraldMat = makeStandardMat(tracker, {
    color: 0x16a34a,
    emissive: 0x15803d,
    emissiveIntensity: 0.28,
    roughness: 0.48,
    metalness: 0.16,
  });
  const creamEnamelMat = makeStandardMat(tracker, {
    color: 0xf4e8cf,
    roughness: 0.62,
    metalness: 0.08,
  });
  const leatherBeltMat = makeStandardMat(tracker, {
    color: 0x3b2517,
    roughness: 0.8,
    metalness: 0.1,
  });
  const amberLensMat = makeStandardMat(tracker, {
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.9,
    roughness: 0.22,
  });

  // HEAD: pointed Victorian constable helm with brass star & finial spike
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.SphereGeometry(0.22 * scale, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
    constableNavyMat,
    [0, 0.1 * scale, 0],
    [0, 0, 0],
    'TrafficWardenConstableHelm'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.CylinderGeometry(0.25 * scale, 0.27 * scale, 0.04 * scale, 12),
    constableNavyMat,
    [0, 0.09 * scale, 0],
    [0.06, 0, 0],
    'TrafficWardenHelmBrim'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.ConeGeometry(0.045 * scale, 0.2 * scale, 8),
    brassMat,
    [0, 0.38 * scale, 0],
    [0, 0, 0],
    'TrafficWardenHelmSpike'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.HEAD,
    new THREE.OctahedronGeometry(0.055 * scale, 0),
    brassMat,
    [0, 0.19 * scale, 0.22 * scale],
    [0, 0, 0],
    'TrafficWardenHelmStar'
  );

  // RIGHT_HAND: Victorian railway HALT / PROCEED heraldic semaphore paddle
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.CylinderGeometry(0.036 * scale, 0.04 * scale, 1.05 * scale, 8),
    leatherBeltMat,
    [0, 0.28 * scale, 0.05 * scale],
    [0, 0, 0],
    'TrafficWardenSemaphorePole'
  );
  // Heraldic railway signal disc with gilded brass bezel
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.CylinderGeometry(0.25 * scale, 0.25 * scale, 0.045 * scale, 8),
    haltCrimsonMat,
    [0, 0.86 * scale, 0.05 * scale],
    [Math.PI / 2, Math.PI / 8, 0],
    'TrafficWardenSemaphorePaddle'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.TorusGeometry(0.25 * scale, 0.032 * scale, 6, 8),
    brassMat,
    [0, 0.86 * scale, 0.05 * scale],
    [0, 0, Math.PI / 8],
    'TrafficWardenSemaphoreBezel'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.BoxGeometry(0.36 * scale, 0.08 * scale, 0.056 * scale),
    creamEnamelMat,
    [0, 0.86 * scale, 0.05 * scale],
    [0, 0, 0],
    'TrafficWardenSemaphoreStripe'
  );
  // Twin railway semaphore arms (left HALT horizontal crimson, right PROCEED angled emerald)
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.BoxGeometry(0.26 * scale, 0.068 * scale, 0.032 * scale),
    haltCrimsonMat,
    [-0.18 * scale, 1.12 * scale, 0.05 * scale],
    [0, 0, 0.08],
    'TrafficWardenHaltWing'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.RIGHT_HAND,
    new THREE.BoxGeometry(0.26 * scale, 0.068 * scale, 0.032 * scale),
    proceedEmeraldMat,
    [0.18 * scale, 1.15 * scale, 0.05 * scale],
    [0, 0, 0.55],
    'TrafficWardenProceedWing'
  );

  // SPINE2: brass lantern belt with twin bullseye signal lanterns
  tracker.addMesh(
    MIXAMO_GEAR_BONES.SPINE2,
    new THREE.TorusGeometry(0.24 * scale, 0.036 * scale, 6, 14),
    leatherBeltMat,
    [0, -0.06 * scale, 0],
    [Math.PI / 2, 0, 0],
    'TrafficWardenLanternBelt'
  );
  tracker.addMesh(
    MIXAMO_GEAR_BONES.SPINE2,
    new THREE.BoxGeometry(0.1 * scale, 0.09 * scale, 0.05 * scale),
    brassMat,
    [0, -0.06 * scale, 0.25 * scale],
    [0, 0, 0],
    'TrafficWardenBeltBuckle'
  );
  for (const [side, lensMat, label] of [
    [-1, amberLensMat, 'TrafficWardenLanternL'],
    [1, proceedEmeraldMat, 'TrafficWardenLanternR'],
  ] as const) {
    tracker.addMesh(
      MIXAMO_GEAR_BONES.SPINE2,
      new THREE.CylinderGeometry(0.068 * scale, 0.072 * scale, 0.14 * scale, 8),
      brassMat,
      [side * 0.24 * scale, -0.08 * scale, -0.1 * scale],
      [0, 0, 0],
      label
    );
    tracker.addMesh(
      MIXAMO_GEAR_BONES.SPINE2,
      new THREE.SphereGeometry(0.048 * scale, 8, 8),
      lensMat,
      [side * 0.24 * scale, -0.08 * scale, -0.16 * scale],
      [0, 0, 0]
    );
  }
}

const SPECIALIST_APPENDERS: Readonly<Record<SpecialEnemyId, SpecialistSocketAppender>> = {
  toll_keeper: appendTollKeeperSockets,
  vault_bailiff: appendVaultBailiffSockets,
  gamekeeper: appendGamekeeperSockets,
  safety_sapper: appendSafetySapperSockets,
  traffic_warden: appendTrafficWardenSockets,
};

function buildStandaloneSpecialistAttachment(
  specialistId: SpecialEnemyId,
  tier: 1 | 2 | 3 = 1
): SpecialistGearAttachment {
  const resolvedTier = normalizeTier(tier);
  const scale = resolvedTier === 3 ? 1.12 : resolvedTier === 2 ? 1.06 : 1.0;
  const tracker = new GearResourceTracker();
  SPECIALIST_APPENDERS[specialistId](tracker, scale);
  return {
    specialistId,
    tier: resolvedTier,
    sockets: tracker.toMounts(),
    isDisposed: () => tracker.isDisposed(),
    dispose: () => tracker.dispose(),
  };
}

/**
 * Bone-socket builders for the 5 Wave B Core Card Specialists.
 * Mounts chunky, readable painterly-PBR Victorian-brass props onto Mixamo bones
 * (`HEAD`, `SPINE2`, `LEFT_ARM`, `RIGHT_HAND`) with strict `.dispose()` cleanup.
 */
export const SPECIALIST_SOCKET_BUILDERS: Readonly<
  Record<SpecialEnemyId, (tier?: 1 | 2 | 3) => SpecialistGearAttachment>
> = {
  toll_keeper: (tier = 1) => buildStandaloneSpecialistAttachment('toll_keeper', tier),
  vault_bailiff: (tier = 1) => buildStandaloneSpecialistAttachment('vault_bailiff', tier),
  gamekeeper: (tier = 1) => buildStandaloneSpecialistAttachment('gamekeeper', tier),
  safety_sapper: (tier = 1) => buildStandaloneSpecialistAttachment('safety_sapper', tier),
  traffic_warden: (tier = 1) => buildStandaloneSpecialistAttachment('traffic_warden', tier),
};

export function createSpecialistGearAttachment(
  specialistId: SpecialEnemyId,
  tier: 1 | 2 | 3 = 1
): SpecialistGearAttachment {
  return SPECIALIST_SOCKET_BUILDERS[specialistId](tier);
}

/**
 * Builds bone-socketed Tier I-III, 4-deck, and optional Wave B Specialist gear attachments
 * anchored to Mixamo bone names (`mixamorig:Head`, `Spine2`, `LeftArm`, `RightArm`,
 * `LeftForeArm`, `RightHand`). Uses painterly PBR materials only (zero cel outlines) and
 * exposes a full `dispose()` method.
 */
export function createEnemyGearAttachment(
  kind: EnemyType,
  deckId: DeckThemeId | null | undefined,
  tier: 1 | 2 | 3 = 1,
  isElite = false,
  affix?: EnemyEliteAffix | null,
  specialistId?: SpecialEnemyId | null
): EnemyGearAttachment {
  const resolvedDeck = resolveGearDeckId(deckId);
  const resolvedTier = normalizeTier(tier);
  const resolvedAffix = affix ?? null;
  const resolvedSpecialist: SpecialEnemyId | null =
    specialistId && Object.prototype.hasOwnProperty.call(SPECIALIST_APPENDERS, specialistId)
      ? specialistId
      : null;
  const palette = DECK_GEAR_PALETTES[resolvedDeck];
  const tracker = new GearResourceTracker();

  appendDeckIdentitySockets(tracker, resolvedDeck, palette, resolvedTier, Boolean(resolvedSpecialist));
  appendTierArmorSockets(tracker, kind, palette, resolvedTier, Boolean(resolvedSpecialist));
  appendEliteAndAffixSockets(
    tracker,
    palette,
    resolvedTier,
    isElite && !resolvedSpecialist,
    resolvedAffix
  );

  if (resolvedSpecialist) {
    const specScale = resolvedTier === 3 ? 1.12 : resolvedTier === 2 ? 1.06 : 1.0;
    SPECIALIST_APPENDERS[resolvedSpecialist](tracker, specScale);
  }

  return {
    kind,
    deckId: resolvedDeck,
    tier: resolvedTier,
    isElite,
    affix: resolvedAffix,
    specialistId: resolvedSpecialist,
    sockets: tracker.toMounts(),
    isDisposed: () => tracker.isDisposed(),
    dispose: () => tracker.dispose(),
  };
}

/**
 * Builds Emperor Brinemantle's procedural silhouette (drowned undead emperor with
 * barnacle-encrusted gold crown, sea-teal mantle, gilded pauldrons, coral scepter)
 * ready for Stage 3 `DungeonEntities.ts` so Sunken Empire stops falling back to the
 * generic hammer-ogre.
 */
export function buildBrinemantleSilhouette(materials?: THREE.Material[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'BrinemantleSilhouette';

  const register = <T extends THREE.Material>(mat: T): T => {
    if (Array.isArray(materials)) materials.push(mat);
    return mat;
  };

  const drownedSkinMat = register(
    new THREE.MeshStandardMaterial({
      color: 0x628c83,
      roughness: 0.72,
      metalness: 0.14,
    })
  );
  const mantleMat = register(
    new THREE.MeshStandardMaterial({
      color: 0x0f766e,
      emissive: 0x115e59,
      emissiveIntensity: 0.25,
      roughness: 0.76,
      metalness: 0.1,
      side: THREE.DoubleSide,
    })
  );
  const goldMat = register(
    new THREE.MeshStandardMaterial({
      color: 0xd4a63a,
      emissive: 0x785513,
      emissiveIntensity: 0.15,
      metalness: 0.8,
      roughness: 0.28,
    })
  );
  const barnacleMat = register(
    new THREE.MeshStandardMaterial({
      color: 0xd6d3c9,
      roughness: 0.88,
      metalness: 0.05,
    })
  );
  const coralMat = register(
    new THREE.MeshStandardMaterial({
      color: 0xfb7185,
      emissive: 0xbe123c,
      emissiveIntensity: 0.24,
      roughness: 0.52,
      metalness: 0.12,
    })
  );
  const brineGlowMat = register(
    new THREE.MeshStandardMaterial({
      color: 0x5eead4,
      emissive: 0x2dd4bf,
      emissiveIntensity: 1.6,
      roughness: 0.25,
    })
  );

  // Armored drowned emperor torso & lower coat
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.42, 1.32, 12), mantleMat);
  torso.position.y = 0.94;
  torso.castShadow = true;

  // Sea-teal imperial mantle / cloak + high collar
  const mantle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.82, 1.25, 12, 1, true, Math.PI * 0.65, Math.PI * 0.7),
    mantleMat
  );
  mantle.position.set(0, 0.88, -0.06);
  mantle.castShadow = true;

  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.08, 7, 14, Math.PI * 1.25),
    mantleMat
  );
  collar.position.set(0, 1.56, -0.05);
  collar.rotation.set(Math.PI / 2 - 0.3, 0, Math.PI * 0.88);

  // Undead emperor skull-head & glowing abyssal eyes
  const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), drownedSkinMat);
  head.position.set(0, 1.82, 0.03);
  head.castShadow = true;

  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), brineGlowMat);
  eyeL.position.set(-0.1, 1.85, 0.3);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.1;

  // Barnacle-encrusted gold crown
  const crownBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.31, 0.33, 0.14, 12, 1, true),
    goldMat
  );
  crownBand.position.set(0, 2.08, 0.02);

  group.add(torso, mantle, collar, head, eyeL, eyeR, crownBand);

  const spireGeo = new THREE.ConeGeometry(0.065, 0.24, 5);
  const barnacleGeo = new THREE.CylinderGeometry(0.032, 0.055, 0.07, 6);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    const spire = new THREE.Mesh(spireGeo, goldMat);
    spire.position.set(Math.cos(ang) * 0.28, 2.24, 0.02 + Math.sin(ang) * 0.28);
    group.add(spire);

    const barnacle = new THREE.Mesh(barnacleGeo, barnacleMat);
    barnacle.position.set(Math.cos(ang + 0.35) * 0.33, 2.08, 0.02 + Math.sin(ang + 0.35) * 0.33);
    barnacle.rotation.z = -Math.cos(ang + 0.35) * 0.7;
    barnacle.rotation.x = Math.sin(ang + 0.35) * 0.7;
    group.add(barnacle);
  }

  // Gilded pauldrons with barnacle crust
  for (const side of [-1, 1] as const) {
    const pauldron = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
      goldMat
    );
    pauldron.position.set(side * 0.62, 1.46, 0);
    pauldron.rotation.z = -side * 0.42;
    pauldron.castShadow = true;

    const pBarnacle = new THREE.Mesh(barnacleGeo, barnacleMat);
    pBarnacle.position.set(side * 0.74, 1.56, 0.08);
    pBarnacle.rotation.z = -side * 0.65;
    group.add(pauldron, pBarnacle);
  }

  // Coral scepter in right hand
  const scepterShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 1.95, 8), goldMat);
  scepterShaft.position.set(0.68, 1.12, 0.42);
  scepterShaft.rotation.x = 0.16;
  scepterShaft.castShadow = true;

  const scepterOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), brineGlowMat);
  scepterOrb.position.set(0.68, 2.08, 0.58);

  const coralCrownCenter = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.32, 6), coralMat);
  coralCrownCenter.position.set(0.68, 2.26, 0.6);
  const coralBranchL = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.24, 5), coralMat);
  coralBranchL.position.set(0.56, 2.18, 0.58);
  coralBranchL.rotation.z = 0.55;
  const coralBranchR = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.24, 5), coralMat);
  coralBranchR.position.set(0.8, 2.18, 0.58);
  coralBranchR.rotation.z = -0.55;

  group.add(scepterShaft, scepterOrb, coralCrownCenter, coralBranchL, coralBranchR);

  // Abyssal brine ground aura ring (matches Balgorath / Skald-Vyr boss silhouettes)
  const auraGeo = new THREE.RingGeometry(0.78, 1.0, 28);
  auraGeo.rotateX(-Math.PI / 2);
  const auraMat = register(
    new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.7,
    })
  );
  const aura = new THREE.Mesh(auraGeo, auraMat);
  aura.position.y = 0.06;
  group.add(aura);

  return group;
}
