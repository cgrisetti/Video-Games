import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { DeckThemeId } from '../../../shared/protocol';
import type { CentrepieceKind } from '../../../shared/tileFeatures';

/**
 * Static prop models (Meshy .glb files with no rig).
 *
 * Every model the game knows about is in the list below. If a file is there it replaces the
 * code-built piece; if it is missing the code-built piece simply stays. So new art appears as
 * soon as the file is dropped into client/public/models/ (run `npm run compress-models` first
 * so it is small enough to ship).
 */
export const PROP_MODEL_FILES = {
  // --- props/ ---
  zeppelin: 'props/zeppelin.glb',
  banner_turret: 'props/banner_turret.glb',
  chest_rare: 'props/chest_rare.glb',
  tax_carriage: 'props/tax_carriage.glb',
  alchemical_vault: 'props/alchemical_vault.glb',
  cursed_idol: 'props/cursed_idol.glb',
  fountain: 'props/fountain.glb',
  // Resource nodes
  ore_mithril: 'props/ore_mithril.glb',
  arcane_crystal: 'props/arcane_crystal.glb',
  sunpetal_herb: 'props/sunpetal_herb.glb',
  relic_cache: 'props/relic_cache.glb',
  // Sculptural accent props (mounted on Wave B & market set-pieces)
  clockwork_owl: 'props/clockwork_owl.glb',
  traveler_backpack: 'props/traveler_backpack.glb',
  pottery_baskets: 'props/pottery_baskets.glb',
  // --- landmarks/ ---
  moonwell: 'landmarks/moonwell.glb',
  elf_statue: 'landmarks/elf_statue.glb',
  iron_king_statue: 'landmarks/iron_king_statue.glb',
  rift_obelisk: 'landmarks/rift_obelisk.glb',
  crown_chest: 'landmarks/crown_chest.glb',
  // Non-Weald Ace showcase landmarks (PRO-17 pre-wired slots; `.glb`s generated in PRO-22)
  magma_siphon_forge: 'landmarks/magma_siphon_forge.glb',
  obsidian_cooling_spire: 'landmarks/obsidian_cooling_spire.glb',
  hearthfire_beacon: 'landmarks/hearthfire_beacon.glb',
  frost_ward_monolith: 'landmarks/frost_ward_monolith.glb',
  gilt_exchequer: 'landmarks/gilt_exchequer.glb',
  lighthouse_of_the_lost: 'landmarks/lighthouse_of_the_lost.glb',
} as const;

export type PropModelName = keyof typeof PROP_MODEL_FILES;

export type NonWealdLandmarkModelName =
  | 'magma_siphon_forge'
  | 'obsidian_cooling_spire'
  | 'hearthfire_beacon'
  | 'frost_ward_monolith'
  | 'gilt_exchequer'
  | 'lighthouse_of_the_lost';

export interface DeckLandmarkSlotSpec {
  readonly model: NonWealdLandmarkModelName;
  readonly deckId: Exclude<DeckThemeId, 'emerald_weald'>;
  readonly centrepieceKind: CentrepieceKind;
  readonly fit: PropFit;
  /** Target max shipped compressed `.glb` budget in MiB (PRO-17 / PRO-22). */
  readonly maxBudgetMiB: number;
  /** Flip to `true` in PRO-22 once the plinth-stripped, WebP-compressed `.glb` lands on disk. */
  readonly shipped: boolean;
  readonly trackingIssue: 'PRO-22';
}

/**
 * Strictly deck-isolated drop-in slots for the 6 non-Weald Ace showcase landmarks.
 * While `shipped: false`, `PropModels` skips preloading/fetching (zero 404s) and
 * `FountainTileBuilder` keeps the deck's procedural diorama fallback.
 */
export const NON_WEALD_LANDMARK_SLOTS: Readonly<Record<NonWealdLandmarkModelName, DeckLandmarkSlotSpec>> = {
  magma_siphon_forge: {
    model: 'magma_siphon_forge',
    deckId: 'ironpeak_delve',
    centrepieceKind: 'magma_siphon_forge',
    fit: { across: 5.2, maxHeight: 5.4, groundFlush: true },
    maxBudgetMiB: 1.5,
    shipped: false,
    trackingIssue: 'PRO-22',
  },
  obsidian_cooling_spire: {
    model: 'obsidian_cooling_spire',
    deckId: 'ironpeak_delve',
    centrepieceKind: 'obsidian_cooling_spire',
    fit: { across: 5.0, maxHeight: 6.6, groundFlush: true },
    maxBudgetMiB: 1.5,
    shipped: false,
    trackingIssue: 'PRO-22',
  },
  hearthfire_beacon: {
    model: 'hearthfire_beacon',
    deckId: 'frostpeak_spire',
    centrepieceKind: 'hearthfire_beacon',
    fit: { across: 5.0, maxHeight: 5.6, groundFlush: true },
    maxBudgetMiB: 1.5,
    shipped: false,
    trackingIssue: 'PRO-22',
  },
  frost_ward_monolith: {
    model: 'frost_ward_monolith',
    deckId: 'frostpeak_spire',
    centrepieceKind: 'frost_ward_monolith',
    fit: { across: 4.8, maxHeight: 6.5, groundFlush: true },
    maxBudgetMiB: 1.5,
    shipped: false,
    trackingIssue: 'PRO-22',
  },
  gilt_exchequer: {
    model: 'gilt_exchequer',
    deckId: 'sunken_empire',
    centrepieceKind: 'gilt_exchequer',
    fit: { across: 5.0, maxHeight: 5.4, groundFlush: true },
    maxBudgetMiB: 1.5,
    shipped: false,
    trackingIssue: 'PRO-22',
  },
  lighthouse_of_the_lost: {
    model: 'lighthouse_of_the_lost',
    deckId: 'sunken_empire',
    centrepieceKind: 'lighthouse_of_the_lost',
    fit: { across: 5.0, maxHeight: 6.8, groundFlush: true },
    maxBudgetMiB: 1.5,
    shipped: false,
    trackingIssue: 'PRO-22',
  },
};

/**
 * Models wired up in code whose `.glb` files are not yet generated/shipped.
 * Driven automatically from `NON_WEALD_LANDMARK_SLOTS` (`shipped: false`), so
 * `preloadAll()` and `swapInto()` make zero 404 requests until `PRO-22` flips `shipped: true`.
 */
const PENDING_PROP_MODELS: ReadonlySet<PropModelName> = new Set(
  (Object.values(NON_WEALD_LANDMARK_SLOTS) as readonly DeckLandmarkSlotSpec[])
    .filter((slot) => !slot.shipped)
    .map((slot) => slot.model)
);

// ---- Tunables -------------------------------------------------------------------------------
/**
 * Meshy props are authored in metres against a 1.7 m hero. One metre is this many world units,
 * which makes a "6 m" fountain exactly fill its 3.45-unit solid footprint.
 */
export const PROP_METERS_TO_UNITS = 1.15;
const MODEL_BASE_URL = '/models/';

/** How big to draw a model. Give one; with none it is drawn at its authored metre size. */
export interface PropFit {
  /** World units across its longest horizontal side. */
  across?: number;
  /** World units tall. */
  height?: number;
  /** Optional ceiling in world units (clamps tall spire silhouettes without stretching). */
  maxHeight?: number;
  /** Authored metres across its longest horizontal side (converted with PROP_METERS_TO_UNITS). */
  acrossMeters?: number;
  /** Shift Y so bounding-box min.y rests flush on y = 0.0000 (STYLE_AND_FEEL.md §1). */
  groundFlush?: boolean;
}

interface Template {
  scene: THREE.Object3D;
  size: THREE.Vector3;
  minY: number;
}

type LoadState = { status: 'loading'; waiters: Array<(t: Template | null) => void> } | { status: 'ready'; template: Template } | { status: 'missing' };

export class PropModels {
  private static readonly loader = new GLTFLoader();
  private static readonly states = new Map<PropModelName, LoadState>();
  /** Milliseconds each model took to load, for the load-time check (dev aid). */
  public static readonly loadMs: Partial<Record<PropModelName, number>> = {};

  /** Starts fetching every listed model so they are ready before the match needs them. */
  public static preloadAll(): void {
    for (const name of Object.keys(PROP_MODEL_FILES) as PropModelName[]) {
      if (!PENDING_PROP_MODELS.has(name)) this.request(name, () => undefined);
    }
  }

  /** Returns false for models wired up in code whose `.glb` files are not yet shipped. */
  public static isEnabled(name: PropModelName): boolean {
    return !PENDING_PROP_MODELS.has(name);
  }

  public static isReady(name: PropModelName): boolean {
    return this.states.get(name)?.status === 'ready';
  }

  /**
   * Swaps a model into `group` in place of what is there now. Until the file has loaded (or if
   * it is missing) the group keeps its code-built children, so nothing ever pops to empty.
   *
   * @param keep children of `group` to leave visible beside the model (lights, glows, rings)
   * @param onReady called with the placed model and its size in world units, e.g. to tint it or add glow
   */
  public static swapInto(
    group: THREE.Object3D,
    name: PropModelName,
    fit: PropFit = {},
    keep: THREE.Object3D[] = [],
    onReady?: (model: THREE.Object3D, size: THREE.Vector3) => void
  ): void {
    const fallback = group.children.filter((c) => !keep.includes(c));
    this.request(name, (template) => {
      if (!template || group.userData.__disposed) return;
      const model = this.instantiate(template, fit);
      for (const child of fallback) child.visible = false;
      group.add(model);
      onReady?.(model, template.size.clone().multiplyScalar(model.scale.x));
    });
  }

  private static instantiate(template: Template, fit: PropFit): THREE.Object3D {
    // Geometry and textures are shared between copies; only the transform is new
    const model = template.scene.clone(true);
    const across = Math.max(template.size.x, template.size.z) || 1;
    let scale = PROP_METERS_TO_UNITS;
    if (fit.across !== undefined) scale = fit.across / across;
    else if (fit.acrossMeters !== undefined) scale = (fit.acrossMeters * PROP_METERS_TO_UNITS) / across;
    else if (fit.height !== undefined) scale = fit.height / (template.size.y || 1);
    if (fit.maxHeight !== undefined && template.size.y > 0) {
      scale = Math.min(scale, fit.maxHeight / template.size.y);
    }
    model.scale.setScalar(scale);
    if (fit.groundFlush) {
      model.position.y = -template.minY * scale;
    }
    return model;
  }

  private static request(name: PropModelName, cb: (t: Template | null) => void): void {
    if (PENDING_PROP_MODELS.has(name)) {
      this.states.set(name, { status: 'missing' });
      return cb(null);
    }
    const state = this.states.get(name);
    if (state?.status === 'ready') return cb(state.template);
    if (state?.status === 'missing') return cb(null);
    if (state?.status === 'loading') {
      state.waiters.push(cb);
      return;
    }
    const waiters = [cb];
    this.states.set(name, { status: 'loading', waiters });
    const started = performance.now();
    const finish = (template: Template | null) => {
      this.states.set(name, template ? { status: 'ready', template } : { status: 'missing' });
      for (const w of waiters) w(template);
    };
    this.loader.load(
      MODEL_BASE_URL + PROP_MODEL_FILES[name],
      (gltf) => {
        const scene = gltf.scene;
        scene.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const mat = mesh.material as THREE.MeshStandardMaterial;
          for (const tex of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap]) {
            if (tex) tex.anisotropy = 8;
          }
          // Baked Meshy textures look chalky under strong reflections
          mat.envMapIntensity = 0.5;
        });
        const box = new THREE.Box3().setFromObject(scene);
        const size = box.getSize(new THREE.Vector3());
        const minY = Number.isFinite(box.min.y) ? box.min.y : 0;
        this.loadMs[name] = Math.round(performance.now() - started);
        finish({ scene, size, minY });
      },
      undefined,
      // A missing file is normal (art still to come): keep the code-built piece, say nothing
      () => finish(null)
    );
  }
}

/**
 * Gives a model its own copy of its material(s) so it can be tinted without changing every
 * other copy. Returns the new materials.
 */
export function ownMaterials(model: THREE.Object3D): THREE.MeshStandardMaterial[] {
  const out: THREE.MeshStandardMaterial[] = [];
  model.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
    mesh.material = mat;
    out.push(mat);
  });
  return out;
}

/**
 * Makes the pale cloth on a model take a team colour. Meshy bakes everything into one
 * texture, so the cloth is found by its look (light and only faintly coloured, i.e. cream)
 * and by height: only parts above `minY` (in the model's own metres) count, which keeps
 * pale stonework at the base out of it. Returns the colour to change later with `.set(...)`.
 */
export function tintPaleCloth(
  mat: THREE.MeshStandardMaterial,
  color: THREE.ColorRepresentation,
  minY: number
): THREE.Color {
  const team = new THREE.Color(color);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTeamCloth = { value: team };
    shader.uniforms.uClothMinY = { value: minY };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vModelY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvModelY = position.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTeamCloth;\nuniform float uClothMinY;\nvarying float vModelY;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  float hi = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
  float lo = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
  float sat = (hi - lo) / max(hi, 0.001);
  float cloth = smoothstep(0.22, 0.38, hi) * (1.0 - smoothstep(0.5, 0.66, sat)) * smoothstep(uClothMinY, uClothMinY + 0.15, vModelY);
  diffuseColor.rgb = mix(diffuseColor.rgb, uTeamCloth * (0.3 + hi * 1.1), cloth);
}`
      );
  };
  mat.customProgramCacheKey = () => 'procedura-team-cloth-v2';
  mat.needsUpdate = true;
  return team;
}

/** A soft additive glow ball, for lamps, runes and treasure that baked textures cannot light. */
export function glowOrb(color: THREE.ColorRepresentation, radius: number, opacity = 0.55): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.SphereGeometry(radius, 12, 8),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
}
