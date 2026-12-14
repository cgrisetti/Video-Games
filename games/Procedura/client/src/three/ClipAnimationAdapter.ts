import * as THREE from 'three';
import { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const CLIP_CROSSFADE_SEC = 0.15;

export const HERO_CLIP_ROLES = [
  'idle',
  'walk',
  'run',
  'attack1',
  'abilityQ',
  'abilityW',
  'abilityE',
  'abilityR',
  'hit',
  'death',
  'victory',
  'defect',
] as const;

export const ENEMY_CLIP_ROLES = [
  'idle',
  'walk',
  'run',
  'meleeAttack',
  'bowDrawFire',
  'darkMagicCast',
  'heavyWindup',
  'stagger',
  'hit',
  'death',
] as const;

export type HeroClipRole = (typeof HERO_CLIP_ROLES)[number];
export type EnemyClipRole = (typeof ENEMY_CLIP_ROLES)[number];
export type ClipRole = HeroClipRole | EnemyClipRole;

export const CANONICAL_CLIP_ROLES: readonly ClipRole[] = Array.from(
  new Set<ClipRole>([...HERO_CLIP_ROLES, ...ENEMY_CLIP_ROLES])
);

const LOOPING_ROLES: ReadonlySet<ClipRole> = new Set<ClipRole>([
  'idle',
  'walk',
  'run',
  'stagger',
]);

const CLAMP_ON_FINISH_ROLES: ReadonlySet<ClipRole> = new Set<ClipRole>([
  'death',
  'victory',
  'heavyWindup',
]);

/**
 * Case-insensitive alias table for canonical clip roles.
 * Entries are matched against normalized clip names (with `mixamorig:` / `armature|` prefixes stripped).
 */
export const CLIP_ROLE_ALIASES: Record<ClipRole, readonly string[]> = {
  idle: ['idle', 'stand', 'standing', 'breath', 'breathing', 'guard'],
  walk: ['walk', 'walking', 'stride', 'patrol'],
  run: ['run', 'running', 'sprint', 'jog', 'dash'],
  attack1: [
    'attack1',
    'attack_1',
    'attack_light',
    'attack_cleave',
    'lightattack',
    'primaryattack',
    'meleeattack',
    'melee_attack',
    'lmb',
    'slash',
    'cleave',
    'swing',
    'punch',
    'attack',
  ],
  abilityQ: [
    'abilityq',
    'ability_q',
    'skill_q',
    'skillq',
    'skill_charge',
    'charge',
    'skill_slam',
    'cast_q',
    'q_ability',
  ],
  abilityW: [
    'abilityw',
    'ability_w',
    'skill_w',
    'skillw',
    'heavyattack',
    'heavy_attack',
    'attack_heavy',
    'cast_w',
    'w_ability',
    'rmb',
  ],
  abilityE: [
    'abilitye',
    'ability_e',
    'skill_e',
    'skille',
    'spellcast',
    'spell_cast',
    'cast_e',
    'e_ability',
    'cast',
  ],
  abilityR: [
    'abilityr',
    'ability_r',
    'skill_r',
    'skillr',
    'ultimate',
    'ult',
    'slam',
    'cast_r',
    'r_ability',
    'meteor',
    'takeover',
    'ward',
  ],
  hit: ['hit', 'hitreact', 'hit_react', 'hurt', 'damage', 'flinch', 'recoil', 'impact'],
  death: ['death', 'die', 'dying', 'dead', 'fall', 'collapse'],
  victory: ['victory', 'win', 'cheer', 'celebrate', 'triumph'],
  defect: ['defect', 'quirk', 'hiccup', 'waddle', 'shiver', 'fumble', 'emote'],
  meleeAttack: [
    'meleeattack',
    'melee_attack',
    'melee',
    'slash',
    'cleave',
    'swipe',
    'bite',
    'strike',
    'attack',
  ],
  bowDrawFire: [
    'bowdrawfire',
    'bow_draw_fire',
    'bowdraw',
    'bow_draw',
    'drawfire',
    'shoot',
    'bow',
    'archery',
    'aim_snipe',
    'fire',
  ],
  darkMagicCast: [
    'darkmagiccast',
    'dark_magic_cast',
    'darkmagic',
    'magiccast',
    'spellcast',
    'cast_spell',
    'cast',
  ],
  heavyWindup: [
    'heavywindup',
    'heavy_windup',
    'windup',
    'wind_up',
    'charge_heavy',
    'overhead',
    'slam_windup',
    'heavy',
  ],
  stagger: ['stagger', 'stun', 'stunned', 'daze', 'dazed', 'dizzy', 'slump'],
};

/**
 * Shared animation pack paths under `client/public/models/animations/`.
 * Entries listed in `PENDING_SHARED_ANIMATION_PACKS` return `[]` immediately without HTTP requests
 * so missing packs never produce 404s.
 */
export const SHARED_ANIMATION_PACK_FILES = {
  humanoid_core: '/models/animations/humanoid_core.glb',
  hero_combat: '/models/animations/hero_combat.glb',
  enemy_core: '/models/animations/enemy_core.glb',
} as const;

export type SharedAnimationPackId = keyof typeof SHARED_ANIMATION_PACK_FILES;

export const PENDING_SHARED_ANIMATION_PACKS: ReadonlySet<SharedAnimationPackId> = new Set([]);

export const ALL_SHARED_ANIMATION_PACKS: readonly SharedAnimationPackId[] = [
  'humanoid_core',
  'hero_combat',
  'enemy_core',
];

const sharedPackLoader = new GLTFLoader();
const sharedPackCache = new Map<SharedAnimationPackId, Promise<THREE.AnimationClip[]>>();

/**
 * Strips Mixamo / Armature prefixes defensively and returns a lowercase alphanumeric token
 * for deterministic bone and clip name comparisons.
 */
export function stripMixamorigPrefix(rawName: string): string {
  return (rawName || '')
    .trim()
    .replace(/^armature\|/i, '')
    .replace(/^armature[:_]/i, '')
    .replace(/^mixamorig[:_]?/i, '')
    .replace(/^bip001[:_\s]?/i, '');
}

function normalizeClipToken(rawName: string): string {
  return stripMixamorigPrefix(rawName)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function normalizeTrackNodeKey(rawName: string): string {
  return stripMixamorigPrefix(rawName)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Resolves a single clip against canonical role aliases.
 * Exact normalized canonical matches win before substring/alias matches.
 */
export function matchClipToRole(
  clipName: string,
  roles: readonly ClipRole[] = CANONICAL_CLIP_ROLES
): ClipRole | null {
  const cleaned = stripMixamorigPrefix(clipName).toLowerCase();
  const compact = cleaned.replace(/[^a-z0-9]/g, '');
  if (!compact) return null;

  // Pass 1: exact canonical role match (e.g. "mixamorig:Idle" -> "idle", "BowDrawFire" -> "bowDrawFire")
  for (const role of roles) {
    if (compact === role.toLowerCase()) return role;
  }

  // Pass 2: exact alias token match (e.g. "Running", "attack_light", "Die")
  for (const role of roles) {
    for (const alias of CLIP_ROLE_ALIASES[role]) {
      if (compact === alias.replace(/[^a-z0-9]/g, '')) {
        return role;
      }
    }
  }

  // Pass 3: substring / word-boundary alias match (e.g. "Skeleton_HeavyWindup_v2")
  const spaced = cleaned.replace(/[^a-z0-9]+/g, ' ').trim();
  for (const role of roles) {
    for (const alias of CLIP_ROLE_ALIASES[role]) {
      const aliasNorm = alias.replace(/[^a-z0-9]/g, '');
      const aliasWords = alias.replace(/[^a-z0-9]+/g, ' ').trim();
      if (
        (aliasWords.length >= 3 && spaced.includes(aliasWords)) ||
        (aliasNorm.length >= 4 && compact.includes(aliasNorm))
      ) {
        return role;
      }
    }
  }

  return null;
}

/**
 * Maps embedded `.glb` animation clips to canonical roles using case-insensitive alias matching.
 * Exact canonical/alias hits take priority over loose substring hits.
 */
export function resolveClipRoleMap(
  clips: readonly THREE.AnimationClip[],
  roles: readonly ClipRole[] = CANONICAL_CLIP_ROLES
): Map<ClipRole, THREE.AnimationClip> {
  const map = new Map<ClipRole, THREE.AnimationClip>();
  if (!clips || clips.length === 0) return map;

  const scoreClip = (clip: THREE.AnimationClip, role: ClipRole): number => {
    const compact = normalizeClipToken(clip.name || '');
    if (!compact) return 0;
    if (compact === role.toLowerCase()) return 3;
    const aliases = CLIP_ROLE_ALIASES[role];
    for (const alias of aliases) {
      if (compact === alias.replace(/[^a-z0-9]/g, '')) return 2;
    }
    for (const alias of aliases) {
      const aliasNorm = alias.replace(/[^a-z0-9]/g, '');
      if (aliasNorm.length >= 3 && compact.includes(aliasNorm)) return 1;
    }
    return 0;
  };

  for (const role of roles) {
    let bestClip: THREE.AnimationClip | null = null;
    let bestScore = 0;
    for (const clip of clips) {
      const s = scoreClip(clip, role);
      if (s > bestScore) {
        bestScore = s;
        bestClip = clip;
      }
    }
    if (bestClip) {
      map.set(role, bestClip);
    }
  }

  return map;
}

/**
 * Defensively aligns track bone names (stripping/mapping `mixamorig:` prefixes) to the
 * actual node names present on `root`. Never mutates the input clip.
 */
export function normalizeClipTracksForRoot(
  clip: THREE.AnimationClip,
  root: THREE.Object3D
): THREE.AnimationClip {
  const exactNames = new Set<string>();
  const normToExact = new Map<string, string>();
  root.traverse((obj) => {
    if (!obj.name) return;
    exactNames.add(obj.name);
    const key = normalizeTrackNodeKey(obj.name);
    if (key && !normToExact.has(key)) {
      normToExact.set(key, obj.name);
    }
  });

  if (exactNames.size === 0 || clip.tracks.length === 0) return clip;

  let needsClone = false;
  for (const track of clip.tracks) {
    const dot = track.name.indexOf('.');
    const nodeName = dot >= 0 ? track.name.slice(0, dot) : track.name;
    if (!exactNames.has(nodeName)) {
      const mapped = normToExact.get(normalizeTrackNodeKey(nodeName));
      if (mapped && mapped !== nodeName) {
        needsClone = true;
        break;
      }
    }
  }

  if (!needsClone) return clip;

  const cloned = clip.clone();
  for (const track of cloned.tracks) {
    const dot = track.name.indexOf('.');
    const nodeName = dot >= 0 ? track.name.slice(0, dot) : track.name;
    const propSuffix = dot >= 0 ? track.name.slice(dot) : '';
    if (!exactNames.has(nodeName)) {
      const mapped = normToExact.get(normalizeTrackNodeKey(nodeName));
      if (mapped) {
        track.name = `${mapped}${propSuffix}`;
      }
    }
  }
  return cloned;
}

export function isSharedAnimationPackEnabled(packId: SharedAnimationPackId): boolean {
  return !PENDING_SHARED_ANIMATION_PACKS.has(packId);
}

/** Clears the in-memory shared animation pack cache (primarily for deterministic unit tests). */
export function clearSharedAnimationPackCache(): void {
  sharedPackCache.clear();
}

/**
 * Merges embedded `.glb` clips with shared animation pack clips, preserving embedded clips
 * (such as `Walking`/`Running`) over shared fallbacks while augmenting missing canonical roles.
 */
export function mergeAnimationClipsByRole(
  embeddedClips: readonly THREE.AnimationClip[],
  sharedClips: readonly THREE.AnimationClip[],
  roles: readonly ClipRole[] = CANONICAL_CLIP_ROLES
): { animations: THREE.AnimationClip[]; clipMap: Map<ClipRole, THREE.AnimationClip> } {
  const animations: THREE.AnimationClip[] = [...(embeddedClips || [])];
  const clipMap = resolveClipRoleMap(animations, roles);
  if (!sharedClips || sharedClips.length === 0) {
    return { animations, clipMap };
  }

  const sharedResolved = resolveClipRoleMap(sharedClips, roles);
  const included = new Set<THREE.AnimationClip>(animations);
  for (const [role, clip] of sharedResolved.entries()) {
    if (clipMap.has(role)) continue;
    clipMap.set(role, clip);
    if (!included.has(clip)) {
      animations.push(clip);
      included.add(clip);
    }
  }

  return { animations, clipMap };
}

/**
 * Preloads one or more shared animation packs in parallel.
 * Safe in headless Node environments (resolves empty arrays with zero network requests).
 */
export async function preloadSharedAnimationPacks(
  packIds: readonly SharedAnimationPackId[] = ALL_SHARED_ANIMATION_PACKS
): Promise<Map<SharedAnimationPackId, THREE.AnimationClip[]>> {
  const results = await Promise.all(
    packIds.map(async (packId) => [packId, await loadSharedAnimationPack(packId)] as const)
  );
  return new Map(results);
}

/**
 * Loads an optional shared animation pack from `/models/animations/*.glb`.
 * Respects `PENDING_SHARED_ANIMATION_PACKS` (returns `[]` with zero HTTP requests / zero 404s)
 * and resolves `[]` safely in headless Node environments.
 */
export function loadSharedAnimationPack(
  packId: SharedAnimationPackId
): Promise<THREE.AnimationClip[]> {
  if (
    PENDING_SHARED_ANIMATION_PACKS.has(packId) ||
    typeof (globalThis as { window?: unknown }).window === 'undefined' ||
    typeof fetch !== 'function'
  ) {
    return Promise.resolve([]);
  }

  let pending = sharedPackCache.get(packId);
  if (!pending) {
    const url = SHARED_ANIMATION_PACK_FILES[packId];
    pending = (async () => {
      try {
        const res = await fetch(url, { method: 'HEAD' });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (!res.ok || ct.includes('text/html')) return [];

        return await new Promise<THREE.AnimationClip[]>((resolve) => {
          sharedPackLoader.load(
            url,
            (gltf: GLTF) => resolve(gltf.animations || []),
            undefined,
            () => resolve([])
          );
        });
      } catch {
        return [];
      }
    })();
    sharedPackCache.set(packId, pending);
  }

  return pending;
}

export interface ClipTransitionOptions {
  timeScale?: number;
  forceRestart?: boolean;
  loop?: boolean;
  clampWhenFinished?: boolean;
}

export interface ClipAdapterOptions {
  roles?: readonly ClipRole[];
  defaultCrossfadeSec?: number;
  mixer?: THREE.AnimationMixer;
}

/**
 * Reusable Three.js `AnimationMixer` adapter mapping canonical clip roles from embedded `.glb`
 * clips (plus optional shared animation packs), driving smooth 0.15s `crossFadeTo` transitions,
 * and reporting `hasClip(role)` so procedural bone rigs seamlessly handle unbaked roles.
 */
export class ClipAnimationAdapter {
  public readonly root: THREE.Object3D;
  public readonly mixer: THREE.AnimationMixer;
  public readonly defaultCrossfadeSec: number;

  private readonly roles: readonly ClipRole[];
  private readonly clipMap = new Map<ClipRole, THREE.AnimationClip>();
  private readonly actions = new Map<ClipRole, THREE.AnimationAction>();
  private currentRole: ClipRole | null = null;
  private lastCrossfadeDuration = 0;
  private disposed = false;

  constructor(
    root: THREE.Object3D,
    clips: readonly THREE.AnimationClip[] = [],
    options: ClipAdapterOptions = {}
  ) {
    this.root = root;
    this.roles = options.roles ?? CANONICAL_CLIP_ROLES;
    this.defaultCrossfadeSec = options.defaultCrossfadeSec ?? CLIP_CROSSFADE_SEC;
    this.mixer = options.mixer ?? new THREE.AnimationMixer(root);

    this.bindClips(clips, true);
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  /**
   * Binds embedded or shared-pack clips to canonical roles.
   * When `overwrite` is false, existing hero/enemy-specific clips are preserved over shared fallbacks.
   */
  public bindClips(clips: readonly THREE.AnimationClip[], overwrite = false): number {
    if (this.disposed || !clips || clips.length === 0) return 0;
    const resolved = resolveClipRoleMap(clips, this.roles);
    let added = 0;

    for (const [role, rawClip] of resolved.entries()) {
      if (!overwrite && this.clipMap.has(role)) continue;
      const boundClip = normalizeClipTracksForRoot(rawClip, this.root);
      const action = this.mixer.clipAction(boundClip);

      if (LOOPING_ROLES.has(role)) {
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.clampWhenFinished = false;
      } else {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = CLAMP_ON_FINISH_ROLES.has(role);
      }

      this.clipMap.set(role, boundClip);
      this.actions.set(role, action);
      added++;
    }

    return added;
  }

  /** Merges optional shared pack clips without replacing hero/enemy-specific clips. */
  public mergeSharedClips(clips: readonly THREE.AnimationClip[]): number {
    return this.bindClips(clips, false);
  }

  /** Asynchronous helper to attach an enabled shared animation pack when available. */
  public async attachSharedPack(packId: SharedAnimationPackId): Promise<number> {
    if (this.disposed) return 0;
    const clips = await loadSharedAnimationPack(packId);
    if (this.disposed) return 0;
    return this.mergeSharedClips(clips);
  }

  /** Attaches multiple shared animation packs in priority order without overwriting embedded clips. */
  public async attachSharedPacks(packIds: readonly SharedAnimationPackId[]): Promise<number> {
    if (this.disposed || packIds.length === 0) return 0;
    const loadedPacks = await Promise.all(packIds.map((id) => loadSharedAnimationPack(id)));
    if (this.disposed) return 0;
    let totalAdded = 0;
    for (const clips of loadedPacks) {
      totalAdded += this.mergeSharedClips(clips);
    }
    return totalAdded;
  }

  public hasClip(role: ClipRole): boolean {
    return this.actions.has(role);
  }

  public getClip(role: ClipRole): THREE.AnimationClip | null {
    return this.clipMap.get(role) ?? null;
  }

  public getAction(role: ClipRole): THREE.AnimationAction | null {
    return this.actions.get(role) ?? null;
  }

  public getBoundRoles(): ClipRole[] {
    return Array.from(this.clipMap.keys());
  }

  public getClipMap(): Map<ClipRole, THREE.AnimationClip> {
    return new Map(this.clipMap);
  }

  public getCurrentRole(): ClipRole | null {
    return this.currentRole;
  }

  public getLastCrossfadeDuration(): number {
    return this.lastCrossfadeDuration;
  }

  /**
   * Crossfades to `role` over `duration` seconds (default 0.15s).
   * Returns `false` if `role` has no baked clip so procedural fallback can take over.
   */
  public crossFadeTo(
    role: ClipRole,
    duration = this.defaultCrossfadeSec,
    opts: ClipTransitionOptions = {}
  ): boolean {
    if (this.disposed) return false;
    const nextAction = this.actions.get(role);
    if (!nextAction) return false;

    const fadeSec = Math.max(0, duration);

    if (this.currentRole === role && !opts.forceRestart) {
      if (opts.timeScale !== undefined) {
        nextAction.setEffectiveTimeScale(opts.timeScale);
      }
      return true;
    }

    const prevAction = this.currentRole ? this.actions.get(this.currentRole) ?? null : null;

    if (opts.loop !== undefined) {
      nextAction.setLoop(opts.loop ? THREE.LoopRepeat : THREE.LoopOnce, opts.loop ? Infinity : 1);
    }
    if (opts.clampWhenFinished !== undefined) {
      nextAction.clampWhenFinished = opts.clampWhenFinished;
    }

    nextAction.reset();
    nextAction.enabled = true;
    nextAction.setEffectiveTimeScale(opts.timeScale ?? 1);
    nextAction.setEffectiveWeight(1);
    nextAction.play();

    if (prevAction && prevAction !== nextAction) {
      if (fadeSec > 0) {
        prevAction.crossFadeTo(nextAction, fadeSec, true);
      } else {
        prevAction.stop();
      }
    } else if (fadeSec > 0 && this.currentRole === null) {
      nextAction.fadeIn(fadeSec);
    }

    this.currentRole = role;
    this.lastCrossfadeDuration = fadeSec;
    return true;
  }

  /**
   * Fades out the currently active baked clip so a procedural bone pose can take over
   * cleanly over `duration` seconds (default 0.15s).
   */
  public fadeOutToProcedural(duration = this.defaultCrossfadeSec): void {
    if (this.disposed || !this.currentRole) return;
    const active = this.actions.get(this.currentRole);
    if (active) {
      if (duration > 0) active.fadeOut(duration);
      else active.stop();
    }
    this.currentRole = null;
    this.lastCrossfadeDuration = Math.max(0, duration);
  }

  public update(dt: number): void {
    if (this.disposed) return;
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.mixer.update(safeDt);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.actions.clear();
    this.clipMap.clear();
    this.currentRole = null;
  }
}
