import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type {
  DeckThemeId,
  EnemyEliteAffix,
  EnemyState,
  EnemyType,
  GroundTelegraphState,
  SpecialEnemyId,
} from '../../../shared/protocol';
import {
  DECK_CHAMPION_VISUALS,
  getChampionVisualSpec,
  getEnemyVariant,
  isRegularEnemyType,
} from '../../../shared/decks/enemyVariants';
import { WORLD_BOSSES, type WorldBossId } from '../../../shared/worldBosses';
import {
  AssetManager,
  CUSTOM_ENEMY_MODEL_URLS,
  type DedicatedWorldBossId,
  WORLD_BOSS_MODEL_URLS,
} from './AssetManager';
import {
  BALGORATH_NAMEPLATE_Y,
  BalgorathRig,
  buildBalgorathBundle,
} from './BalgorathRig';
import { BalgorathAnimationController } from './BalgorathAnimationController';
import {
  BRINEMANTLE_NAMEPLATE_Y,
  BrinemantleRig,
  createBrinemantleBundle,
} from './BrinemantleRig';
import { BrinemantleAnimationController } from './BrinemantleAnimationController';
import {
  SKALD_VYR_NAMEPLATE_Y,
  SkaldVyrRig,
  createSkaldVyrBundle,
} from './SkaldVyrRig';
import {
  type SkaldVyrAnimState,
  SkaldVyrAnimationController,
} from './SkaldVyrAnimationController';
import {
  ClipAnimationAdapter,
  ClipRole,
  ENEMY_CLIP_ROLES,
  loadSharedAnimationPack,
} from './ClipAnimationAdapter';
import {
  EnemyGearAttachment,
  applySelectiveEnemyTint,
  createEnemyGearAttachment,
  normalizeEnemyBoneKey,
} from './EnemyGearSockets';

/**
 * Rigged enemy models (Meshy + Mixamo rig, with Walking/Running and optional baked action clips).
 *
 * When a `.glb` embeds baked Idle, MeleeAttack/BowDrawFire/DarkMagicCast, HeavyWindup, Stagger,
 * or Death clips, `EnemyRig` binds them via `ClipAnimationAdapter` with 0.15s crossfades.
 * Any state without a baked clip seamlessly falls back to procedural bone posing on top of the
 * locomotion/stand clips. If a model file is missing, the code-built enemy stays (see EnemyMesh).
 */

// ---- Tunables -------------------------------------------------------------------------------
/** World-unit height of each enemy at its normal size. Heroes stand 1.55 to 2.45 units tall. */
export const ENEMY_MODEL_HEIGHT: Record<EnemyType, number> = {
  goblin: 1.6,
  goblin_archer: 1.6,
  skeleton: 2.0,
  skeleton_archer: 1.9,
  cultist: 2.15,
  orc: 3.1,
  miniboss_ogre: 4.4,
  /** World bosses reuse the ogre rig until per-boss models land (Wave 4 P0-6) */
  world_boss: 4.4,
};
/** The server's size number for a normal enemy of each kind; bigger (champions) scale the model up. */
const NORMAL_SERVER_SCALE: Record<EnemyType, number> = {
  goblin: 1.0,
  goblin_archer: 0.98,
  skeleton: 1.08,
  skeleton_archer: 1.02,
  cultist: 1.05,
  orc: 1.35,
  miniboss_ogre: 1.9,
  world_boss: 1.9,
};

/**
 * World boss render table (Wave 4 D6). One row per boss:
 * - `rigKind`: reuse an existing enemy rig (grommak is the ogre).
 * - `glb`: dedicated model, used when the file exists. When it does not, the caller keeps its
 *   procedural silhouette as a PLACEHOLDER (not final art) and one `[ASSET_MISSING]` warning is logged.
 */
export const BOSS_RIG_TABLE: Record<WorldBossId, { rigKind?: EnemyType; glb?: string }> = {
  grommak: { glb: WORLD_BOSS_MODEL_URLS.grommak },
  balgorath: { glb: WORLD_BOSS_MODEL_URLS.balgorath },
  skald_vyr: { glb: WORLD_BOSS_MODEL_URLS.skald_vyr },
  brinemantle: { glb: WORLD_BOSS_MODEL_URLS.brinemantle },
};

export interface EnemyModelResolveOptions {
  worldBossId?: WorldBossId;
  deckId?: DeckThemeId | null;
  isTileChampion?: boolean;
}

export interface ResolvedEnemyModel {
  cacheKey: string;
  url: string;
  rigKind: EnemyType;
  fallbackUrl?: string;
  isWorldBoss: boolean;
  worldBossId?: WorldBossId;
}

/**
 * Resolves the `.glb` URL and cache key for any enemy or world boss.
 * - World bosses resolve through `BOSS_RIG_TABLE` (including Grommak -> `/models/bosses/grommak.glb`).
 * - Deck-specific custom enemy/champion variants resolve through `DECK_ENEMY_VARIANTS` / `DECK_CHAMPION_VISUALS`
 *   with an automatic fallback to the base enemy `.glb`.
 */
export function resolveEnemyModelUrl(
  kind: EnemyType,
  options?: EnemyModelResolveOptions
): ResolvedEnemyModel {
  const worldBossId = options?.worldBossId;
  const row =
    worldBossId && (kind === 'world_boss' || kind === 'miniboss_ogre')
      ? BOSS_RIG_TABLE[worldBossId]
      : undefined;
  if (row?.glb && worldBossId) {
    return {
      cacheKey: `boss_${worldBossId}`,
      url: row.glb,
      rigKind: 'world_boss',
      isWorldBoss: true,
      worldBossId,
    };
  }

  const deckId = options?.deckId;
  if (deckId) {
    if (options?.isTileChampion || kind === 'miniboss_ogre') {
      const champSpec = DECK_CHAMPION_VISUALS[deckId];
      if (champSpec?.customModelUrl) {
        const baseKind: EnemyType = kind === 'world_boss' ? 'miniboss_ogre' : kind;
        return {
          cacheKey: `custom_${champSpec.customModelUrl}`,
          url: champSpec.customModelUrl,
          rigKind: baseKind,
          fallbackUrl: `/models/enemies/${baseKind}.glb`,
          isWorldBoss: false,
        };
      }
    }
    if (isRegularEnemyType(kind)) {
      const variantSpec = getEnemyVariant(deckId, kind);
      if (variantSpec?.customModelUrl) {
        return {
          cacheKey: `custom_${variantSpec.customModelUrl}`,
          url: variantSpec.customModelUrl,
          rigKind: kind,
          fallbackUrl: `/models/enemies/${kind}.glb`,
          isWorldBoss: false,
        };
      }
    }
  }

  const rigKind: EnemyType = row?.rigKind ?? (kind === 'world_boss' ? 'miniboss_ogre' : kind);
  return {
    cacheKey: rigKind,
    url: `/models/enemies/${rigKind}.glb`,
    rigKind,
    isWorldBoss: false,
  };
}

export function isDedicatedWorldBossId(
  bossId: WorldBossId | string | null | undefined
): bossId is DedicatedWorldBossId {
  return bossId === 'balgorath' || bossId === 'skald_vyr' || bossId === 'brinemantle';
}

const warnedMissingBossAssets = new Set<string>();

/** Logs `[ASSET_MISSING] boss_<id>.glb` once per session. Returns true the first time. */
export function warnBossAssetMissing(id: string): boolean {
  if (warnedMissingBossAssets.has(id)) return false;
  warnedMissingBossAssets.add(id);
  console.warn(`[ASSET_MISSING] boss_${id}.glb`);
  return true;
}

/** Seconds to blend between clips and poses. */
const BLEND_SEC = 0.15;
/** How far the torso leans back at full windup, and lunges forward on the strike (radians). */
const WINDUP_LEAN_BACK = 0.38;
const STRIKE_LUNGE = 0.6;
/** Radians a melee enemy lifts its weapon arm at full windup (and swings it forward on the strike), and a ranged one raises and draws its bow. */
const WINDUP_ARM_RAISE = 2.4;
const STRIKE_ARM_FORWARD = 0.9;
const BOW_ARM_RAISE = 1.4;
const BOW_DRAW_BACK = 1.5;
const FLINCH_LEAN = 0.32;
const STUN_SLUMP = 0.42;

export type EnemyMove = 'stand' | 'walk' | 'run';

export interface EnemyPose {
  move: EnemyMove;
  /** 0..1 attack windup. */
  windup: number;
  /** 1 at the moment of the strike, fading to 0. */
  strike: number;
  /** 1 when just hit, fading to 0. */
  flinch: number;
  stunned: boolean;
  ranged: boolean;
  /** Optional explicit caster hint for darkMagicCast selection. */
  caster?: boolean;
  /** Optional explicit death state for baked Death clip playback. */
  dead?: boolean;
}

export interface EnemyLoadedAsset {
  scene: THREE.Object3D;
  clips: THREE.AnimationClip[];
  height: number;
  standTime: number | null;
}

type State =
  | { status: 'loading'; waiters: Array<(l: EnemyLoadedAsset | null) => void> }
  | { status: 'ready'; loaded: EnemyLoadedAsset }
  | { status: 'missing' };

const tmpQ = new THREE.Quaternion();
const tmpWorldScale = new THREE.Vector3();
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

/**
 * Resolves a bone by name on any rigged object hierarchy, normalizing Mixamo / Armature prefixes.
 */
export function findEnemyRigBone(root: THREE.Object3D, boneName: string): THREE.Bone | null {
  const key = normalizeEnemyBoneKey(boneName);
  if (!key) return null;
  let match: THREE.Bone | null = null;
  root.traverse((obj) => {
    if (match || !(obj as THREE.Bone).isBone) return;
    const objKey = normalizeEnemyBoneKey(obj.name);
    if (objKey === key || objKey.endsWith(key)) {
      match = obj as THREE.Bone;
    }
  });
  return match;
}

/** A bone plus the extra turn code has added on top of the clip this frame. */
interface PosedBone {
  bone: THREE.Bone;
  added: THREE.Quaternion;
  /**
   * The bone's own axis that matches the body's left-right axis while standing. Turning an
   * arm about it swings the arm forward and up (negative) or back (positive), whichever way
   * the rig's bones happen to be oriented.
   */
  lift: THREE.Vector3;
}

function turn(p: PosedBone | null, axis: THREE.Vector3, angle: number): void {
  if (!p || angle === 0) return;
  tmpQ.setFromAxisAngle(axis, angle);
  p.bone.quaternion.multiply(tmpQ);
  p.added.multiply(tmpQ);
}

export class EnemyRig {
  public readonly root: THREE.Group;
  public readonly modelRoot: THREE.Object3D;
  public readonly kind: EnemyType;
  public readonly serverScale: number;
  public readonly isRigged: boolean;
  public readonly animationMode: 'rigged' | 'tabletop';
  public readonly clipAdapter: ClipAnimationAdapter;
  private readonly mixer: THREE.AnimationMixer;
  private readonly standFallback: THREE.AnimationAction | null;
  private readonly isCaster: boolean;
  private readonly baseModelScale: number;
  private readonly baseModelPos = new THREE.Vector3();
  private readonly boneIndex = new Map<string, THREE.Bone>();
  private readonly spine: PosedBone | null;
  private readonly chest: PosedBone | null;
  private readonly head: PosedBone | null;
  private readonly leftArm: PosedBone | null;
  private readonly rightArm: PosedBone | null;
  private readonly leftForeArm: PosedBone | null;
  private readonly rightForeArm: PosedBone | null;
  private readonly posed: PosedBone[] = [];
  private gearAttachment: EnemyGearAttachment | null = null;
  private readonly ownedVariantMaterials: THREE.Material[] = [];
  private wStandFallback = 0;
  private clock = Math.random() * 10;
  // Smoothed pose amounts
  private windup = 0;
  private stun = 0;
  private deathProgress = 0;
  private wasStriking = false;
  private isDead = false;
  private disposed = false;

  constructor(loaded: EnemyLoadedAsset, kind: EnemyType, serverScale: number) {
    this.root = new THREE.Group();
    this.root.name = `EnemyRig_${kind}`;
    this.modelRoot = SkeletonUtils.clone(loaded.scene);
    this.root.add(this.modelRoot);
    this.kind = kind;
    this.serverScale = serverScale;
    this.isCaster = kind === 'cultist';

    this.modelRoot.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(this.modelRoot);
    const hasFiniteBounds =
      !rawBox.isEmpty() && Number.isFinite(rawBox.min.y) && Number.isFinite(rawBox.max.y);
    const measuredHeight = hasFiniteBounds ? Math.max(0.01, rawBox.max.y - rawBox.min.y) : 1;
    const refHeight = loaded.height > 0.01 ? loaded.height : measuredHeight;
    const size =
      (ENEMY_MODEL_HEIGHT[kind] / refHeight) * (serverScale / NORMAL_SERVER_SCALE[kind]);
    this.baseModelScale = size;
    this.modelRoot.scale.setScalar(size);

    if (hasFiniteBounds) {
      const rawCenter = new THREE.Vector3();
      rawBox.getCenter(rawCenter);
      this.baseModelPos.set(
        -rawCenter.x * size,
        -rawBox.min.y * size,
        -rawCenter.z * size
      );
      this.modelRoot.position.copy(this.baseModelPos);
    }

    this.modelRoot.traverse((o) => {
      if ((o as THREE.Bone).isBone && o.name) {
        const key = normalizeEnemyBoneKey(o.name);
        if (key && !this.boneIndex.has(key)) {
          this.boneIndex.set(key, o as THREE.Bone);
        }
      }
    });
    this.isRigged = this.boneIndex.size > 0;
    this.animationMode = this.isRigged ? 'rigged' : 'tabletop';

    const bone = (suffix: string): PosedBone | null => {
      const found = this.getBone(suffix);
      if (!found) return null;
      const posed = { bone: found, added: new THREE.Quaternion(), lift: new THREE.Vector3(1, 0, 0) };
      this.posed.push(posed);
      return posed;
    };
    this.spine = bone('Spine');
    this.chest = bone('Spine2');
    this.head = bone('Head');
    this.leftArm = bone('LeftArm');
    this.rightArm = bone('RightArm');
    this.leftForeArm = bone('LeftForeArm');
    this.rightForeArm = bone('RightForeArm');

    this.mixer = new THREE.AnimationMixer(this.modelRoot);
    this.clipAdapter = new ClipAnimationAdapter(this.modelRoot, loaded.clips, {
      roles: ENEMY_CLIP_ROLES,
      defaultCrossfadeSec: BLEND_SEC,
      mixer: this.mixer,
    });
    // Attach shared Mixamo packs (`enemy_core` first, `humanoid_core` fallback) for rigged mobs;
    // embedded Walking/Running clips stay preferred and headless Node stays zero-404 safe.
    if (this.isRigged) {
      void this.clipAdapter.attachSharedPacks(['enemy_core', 'humanoid_core']).then((added) => {
        if (this.disposed && added > 0) {
          this.clipAdapter.dispose();
        }
      });
    }

    const walkClip = this.clipAdapter.getClip('walk');
    if (this.clipAdapter.hasClip('idle')) {
      this.standFallback = null;
      this.clipAdapter.crossFadeTo('idle', 0);
    } else if (walkClip) {
      // Fallback for Walk/Run-only models: freeze walk clip on the frame where feet are closest together
      this.standFallback = this.mixer.clipAction(walkClip.clone());
      this.standFallback.play();
      if (loaded.standTime === null) loaded.standTime = this.findStandTime(walkClip.duration);
      this.standFallback.time = loaded.standTime;
      this.standFallback.timeScale = 0;
      this.standFallback.setEffectiveWeight(1);
      this.wStandFallback = 1;
    } else {
      this.standFallback = null;
    }
    this.mixer.update(0);

    // Work out each arm's lift axis from the standing pose
    this.root.updateMatrixWorld(true);
    const rootQ = this.root.getWorldQuaternion(new THREE.Quaternion());
    const boneQ = new THREE.Quaternion();
    for (const p of [this.leftArm, this.rightArm, this.leftForeArm, this.rightForeArm]) {
      if (!p) continue;
      p.bone.getWorldQuaternion(boneQ);
      p.lift.set(1, 0, 0).applyQuaternion(rootQ).applyQuaternion(boneQ.invert()).normalize();
    }
  }

  public hasClip(role: ClipRole): boolean {
    return this.clipAdapter.hasClip(role);
  }

  public getActiveClipRole(): ClipRole | null {
    return this.clipAdapter.getCurrentRole();
  }

  /**
   * Resolves a rig bone by Mixamo or bare name (e.g. `mixamorig:Spine2` or `Spine2`).
   */
  public getBone(boneName: string): THREE.Bone | null {
    const key = normalizeEnemyBoneKey(boneName);
    if (!key) return null;
    const direct = this.boneIndex.get(key);
    if (direct) return direct;
    for (const [k, bone] of this.boneIndex.entries()) {
      if (k.endsWith(key)) return bone;
    }
    return findEnemyRigBone(this.root, boneName);
  }

  /** Returns normalized bone keys discovered on this rig. */
  public getBoneNames(): string[] {
    return Array.from(this.boneIndex.keys());
  }

  public getGearAttachment(): EnemyGearAttachment | null {
    return this.gearAttachment;
  }

  /**
   * Applies selective painterly PBR realm/affix tinting to cloned rig materials and mounts
   * bone-socketed Tier I-III & deck gear attachments via `EnemyGearSockets`.
   */
  public attachGearAndVariants(
    deckId: DeckThemeId | null | undefined,
    tier: 1 | 2 | 3 = 1,
    isElite = false,
    affix?: EnemyEliteAffix | null,
    specialistId?: SpecialEnemyId | null
  ): EnemyGearAttachment {
    if (this.gearAttachment) {
      this.gearAttachment.dispose();
      this.gearAttachment = null;
    }

    const regularSpec = getEnemyVariant(deckId, this.kind);
    const champSpec =
      !regularSpec || isElite || affix
        ? getChampionVisualSpec(deckId, undefined, affix)
        : null;
    const tintSpec = regularSpec ?? champSpec;

    if (tintSpec) {
      this.root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material) return;
        const applyTint = (m: THREE.Material): THREE.Material => {
          const owned = this.ownedVariantMaterials.includes(m) ? m : m.clone();
          if (!this.ownedVariantMaterials.includes(owned)) {
            this.ownedVariantMaterials.push(owned);
          }
          applySelectiveEnemyTint(
            owned,
            tintSpec.tintColor,
            tintSpec.tintStrength,
            tintSpec.emissiveColor,
            tintSpec.emissiveIntensity
          );
          return owned;
        };
        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map(applyTint);
        } else {
          mesh.material = applyTint(mesh.material);
        }
      });
    }

    const attachment = createEnemyGearAttachment(
      this.kind,
      deckId,
      tier,
      isElite,
      affix,
      specialistId
    );
    this.root.updateMatrixWorld(true);
    const targetBodyScale = this.serverScale / (NORMAL_SERVER_SCALE[this.kind] || 1);

    for (const mount of attachment.sockets) {
      const targetBone = this.getBone(mount.boneName);
      if (targetBone) {
        const boneWorldScale = targetBone.getWorldScale(tmpWorldScale).y || 1;
        const compensate = targetBodyScale / boneWorldScale;
        if (Math.abs(compensate - 1) > 0.001) {
          mount.group.scale.multiplyScalar(compensate);
        }
        targetBone.add(mount.group);
      } else {
        this.root.add(mount.group);
      }
    }

    this.gearAttachment = attachment;
    return attachment;
  }

  public playDeath(): boolean {
    this.isDead = true;
    return this.clipAdapter.crossFadeTo('death', BLEND_SEC);
  }

  /** Samples the walk cycle and returns the moment the feet pass each other. */
  private findStandTime(duration: number): number {
    if (!this.standFallback) return 0;
    let leftFoot: THREE.Object3D | null = null;
    let rightFoot: THREE.Object3D | null = null;
    this.root.traverse((o) => {
      const n = o.name.replace(/[^A-Za-z0-9]/g, '');
      if (n.endsWith('mixamorigLeftFoot')) leftFoot = o;
      if (n.endsWith('mixamorigRightFoot')) rightFoot = o;
    });
    if (!leftFoot || !rightFoot) return 0;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    let best = 0;
    let bestGap = Infinity;
    this.standFallback.setEffectiveWeight(1);
    this.standFallback.timeScale = 0;
    for (let i = 0; i < 24; i++) {
      const t = (i / 24) * duration;
      this.standFallback.time = t;
      this.mixer.update(0);
      this.root.updateMatrixWorld(true);
      (leftFoot as THREE.Object3D).getWorldPosition(a);
      (rightFoot as THREE.Object3D).getWorldPosition(b);
      // Feet level with each other front-to-back, and both on the ground
      const gap = Math.abs(a.z - b.z) + Math.abs(a.y - b.y) * 2;
      if (gap < bestGap) {
        bestGap = gap;
        best = t;
      }
    }
    return best;
  }

  public update(dt: number, pose: EnemyPose): void {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.clock += safeDt;
    const k = Math.min(1, safeDt / BLEND_SEC);

    // The mixer only rewrites a bone when its clip value changes (never, while standing), so
    // take last frame's code pose back off first or it would pile up frame on frame
    for (const p of this.posed) {
      p.bone.quaternion.multiply(p.added.invert()).normalize();
      p.added.identity();
    }

    const dead = Boolean(pose.dead) || this.isDead;
    const strikeEdge = pose.strike > 0.5 && !this.wasStriking;
    this.wasStriking = pose.strike > 0.05;
    const attackRole: ClipRole =
      this.isCaster || pose.caster
        ? 'darkMagicCast'
        : pose.ranged
          ? 'bowDrawFire'
          : 'meleeAttack';

    let useStandFallback = false;
    let bakedOwnsAction = false;
    let bakedOwnsIdle = false;

    if (dead && this.clipAdapter.hasClip('death')) {
      this.clipAdapter.crossFadeTo('death', BLEND_SEC);
      bakedOwnsAction = true;
    } else if (pose.stunned && this.clipAdapter.hasClip('stagger')) {
      this.clipAdapter.crossFadeTo('stagger', BLEND_SEC);
      bakedOwnsAction = true;
    } else if (!pose.stunned && pose.windup > 0.02 && this.clipAdapter.hasClip('heavyWindup')) {
      this.clipAdapter.crossFadeTo('heavyWindup', BLEND_SEC);
      bakedOwnsAction = true;
    } else if (pose.strike > 0.05 && this.clipAdapter.hasClip(attackRole)) {
      this.clipAdapter.crossFadeTo(attackRole, BLEND_SEC, { forceRestart: strikeEdge });
      bakedOwnsAction = true;
    } else if (pose.flinch > 0.1 && this.clipAdapter.hasClip('hit')) {
      this.clipAdapter.crossFadeTo('hit', BLEND_SEC);
      bakedOwnsAction = true;
    } else if (pose.move === 'run') {
      const locoRole: ClipRole | null = this.clipAdapter.hasClip('run')
        ? 'run'
        : this.clipAdapter.hasClip('walk')
          ? 'walk'
          : null;
      if (locoRole) this.clipAdapter.crossFadeTo(locoRole, BLEND_SEC);
      else this.clipAdapter.fadeOutToProcedural(BLEND_SEC);
    } else if (pose.move === 'walk') {
      if (this.clipAdapter.hasClip('walk')) this.clipAdapter.crossFadeTo('walk', BLEND_SEC);
      else this.clipAdapter.fadeOutToProcedural(BLEND_SEC);
    } else if (this.clipAdapter.hasClip('idle')) {
      this.clipAdapter.crossFadeTo('idle', BLEND_SEC);
      bakedOwnsIdle = true;
    } else {
      this.clipAdapter.fadeOutToProcedural(BLEND_SEC);
      useStandFallback = true;
    }

    this.wStandFallback += ((useStandFallback ? 1 : 0) - this.wStandFallback) * k;
    this.standFallback?.setEffectiveWeight(this.wStandFallback);
    this.mixer.update(safeDt);

    if (bakedOwnsAction) {
      this.windup += (0 - this.windup) * k;
      this.stun += (0 - this.stun) * k;
      return;
    }

    this.windup += (pose.windup - this.windup) * k;
    this.stun += ((pose.stunned ? 1 : 0) - this.stun) * k;
    const w = this.windup;
    const strike = pose.strike;

    if (!this.isRigged) {
      // Tabletop miniature procedural fallback for unrigged GLB meshes:
      // keeps grounding at y = 0, facing +Z, and delivers crisp idle/walk/attack/stun/death motion.
      const baseScale = this.baseModelScale;
      if (dead) {
        this.deathProgress = Math.min(1, this.deathProgress + safeDt * 3.5);
        this.modelRoot.position.copy(this.baseModelPos);
        this.modelRoot.rotation.set(0, 0, this.deathProgress * Math.PI * 0.45);
        this.modelRoot.scale.setScalar(baseScale);
        return;
      }
      this.deathProgress = 0;

      const isRunning = pose.move === 'run';
      const isWalking = pose.move === 'walk';
      const moveFreq = isRunning ? 10.5 : 7.2;
      const hopAmp = isRunning ? 0.16 : isWalking ? 0.09 : 0;
      const rollAmp = isRunning ? 0.09 : isWalking ? 0.055 : 0;
      const forwardPitch = isRunning ? 0.12 : isWalking ? 0.06 : 0;

      const hopY = hopAmp > 0 ? Math.abs(Math.sin(this.clock * moveFreq)) * hopAmp : 0;
      const breatheScale = 1 + Math.sin(this.clock * 2.4) * 0.025;
      const idleSwayZ = hopAmp === 0 ? Math.sin(this.clock * 1.4) * 0.02 : 0;
      const waddleZ = rollAmp > 0 ? Math.sin(this.clock * moveFreq) * rollAmp : 0;
      const stunWobbleZ = this.stun > 0.01 ? Math.sin(this.clock * 9.2) * 0.16 * this.stun : 0;

      const pitchX =
        forwardPitch -
        w * 0.28 +
        strike * 0.38 -
        pose.flinch * 0.24 +
        this.stun * 0.18;
      const lungeZ = strike * 0.35 - w * 0.12 - pose.flinch * 0.14;

      this.modelRoot.position.set(
        this.baseModelPos.x,
        this.baseModelPos.y + hopY + w * 0.06,
        this.baseModelPos.z + lungeZ
      );
      this.modelRoot.rotation.set(pitchX, 0, idleSwayZ + waddleZ + stunWobbleZ);
      this.modelRoot.scale.set(
        baseScale * (1 - (breatheScale - 1) * 0.35),
        baseScale * breatheScale,
        baseScale * (1 - (breatheScale - 1) * 0.35)
      );
      return;
    }

    const breathe = bakedOwnsIdle ? 0 : Math.sin(this.clock * 2.1) * 0.035 * this.wStandFallback;

    // Torso: breathe (fallback only), lean back to wind up, lunge to strike, recoil when hit, slump when stunned
    turn(this.spine, AXIS_X, breathe - w * WINDUP_LEAN_BACK + strike * STRIKE_LUNGE - pose.flinch * FLINCH_LEAN + this.stun * STUN_SLUMP);
    turn(this.head, AXIS_X, this.stun * 0.5 - pose.flinch * 0.25);
    turn(this.head, AXIS_Z, Math.sin(this.clock * 5.2) * 0.22 * this.stun);
    turn(this.chest, AXIS_Y, pose.ranged ? w * 0.5 : -w * 0.35 + strike * 0.5);

    if (pose.ranged) {
      // Bow arm straight out in front, string hand drawn back to the cheek, then let go
      turn(this.leftArm, this.leftArm?.lift ?? AXIS_X, -w * BOW_ARM_RAISE);
      turn(this.rightArm, this.rightArm?.lift ?? AXIS_X, -w * BOW_ARM_RAISE * 0.85);
      turn(this.rightForeArm, this.rightForeArm?.lift ?? AXIS_X, -w * BOW_DRAW_BACK - strike * 0.3);
    } else {
      // Weapon arm hauled up overhead, then brought down hard in front
      turn(this.rightArm, this.rightArm?.lift ?? AXIS_X, -w * WINDUP_ARM_RAISE - strike * STRIKE_ARM_FORWARD);
      turn(this.rightForeArm, this.rightForeArm?.lift ?? AXIS_X, -w * 0.6);
      turn(this.leftArm, this.leftArm?.lift ?? AXIS_X, -w * 0.5 + strike * 0.4);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.modelRoot);
    if (this.gearAttachment) {
      this.gearAttachment.dispose();
      this.gearAttachment = null;
    }
    for (const mat of this.ownedVariantMaterials) {
      mat.dispose();
    }
    this.ownedVariantMaterials.length = 0;
    this.clipAdapter.dispose();
    if (this.modelRoot.parent === this.root) {
      this.root.remove(this.modelRoot);
    }
  }
}

export interface DedicatedWorldBossSyncInput {
  enemy: EnemyState;
  dt: number;
  vx: number;
  vz: number;
  flinch: number;
  strike: number;
  activeTelegraphKind?: GroundTelegraphState['kind'];
}

/**
 * Owns a dedicated Act 3 World Boss (`skald_vyr`, `brinemantle`, `balgorath`) rig + animation
 * controller. Checks `AssetManager.getWorldBossMesh()` synchronously and mounts a rigged
 * procedural fallback immediately if not yet cached, non-blockingly hot-swapping to the real
 * `.glb` once `loadWorldBossModel()` completes and cleanly disposing the fallback.
 */
export class DedicatedWorldBossInstance {
  public readonly bossId: DedicatedWorldBossId;
  public readonly root: THREE.Group;
  private readonly relativeScale: number;

  private activeMountRoot: THREE.Object3D | null = null;
  private skaldRig: SkaldVyrRig | null = null;
  private skaldCtrl: SkaldVyrAnimationController | null = null;
  private brineRig: BrinemantleRig | null = null;
  private brineCtrl: BrinemantleAnimationController | null = null;
  private balgRig: BalgorathRig | null = null;
  private balgCtrl: BalgorathAnimationController | null = null;

  private usingGlb = false;
  private disposed = false;
  private lastSyncInput: DedicatedWorldBossSyncInput | null = null;

  constructor(bossId: DedicatedWorldBossId, serverScale: number) {
    this.bossId = bossId;
    this.root = new THREE.Group();
    this.root.name = `DedicatedWorldBoss_${bossId}`;
    const canonicalScale = WORLD_BOSSES[bossId]?.stats.scale || 1;
    this.relativeScale = (serverScale || canonicalScale) / canonicalScale;
    this.root.scale.setScalar(this.relativeScale);

    const assets = AssetManager.getInstance();
    const cachedMesh = assets.getWorldBossMesh(bossId);
    if (cachedMesh) {
      this.mountModel(cachedMesh);
    } else {
      this.mountModel(null);
      void assets.loadWorldBossModel(bossId).then((loadedMesh) => {
        if (this.disposed || !loadedMesh || this.usingGlb) return;
        this.mountModel(loadedMesh);
        if (this.lastSyncInput) {
          this.sync({ ...this.lastSyncInput, dt: 0 });
        }
      });
    }
  }

  public getRelativeScale(): number {
    return this.relativeScale;
  }

  public getNameplateY(): number {
    if (this.bossId === 'skald_vyr') return SKALD_VYR_NAMEPLATE_Y;
    if (this.bossId === 'brinemantle') return BRINEMANTLE_NAMEPLATE_Y;
    return BALGORATH_NAMEPLATE_Y;
  }

  public isUsingGlb(): boolean {
    return this.usingGlb;
  }

  private clearMountedRig(): void {
    if (this.activeMountRoot && this.activeMountRoot.parent === this.root) {
      this.root.remove(this.activeMountRoot);
    }
    this.activeMountRoot = null;
    if (this.skaldRig) {
      this.skaldRig.dispose();
      this.skaldRig = null;
    }
    this.skaldCtrl = null;
    if (this.brineRig) {
      this.brineRig.dispose();
      this.brineRig = null;
    }
    this.brineCtrl = null;
    if (this.balgRig) {
      this.balgRig.dispose();
      this.balgRig = null;
    }
    this.balgCtrl = null;
  }

  private mountModel(model: THREE.Object3D | null): void {
    this.clearMountedRig();
    this.usingGlb = Boolean(model);

    if (this.bossId === 'skald_vyr') {
      const bundle = createSkaldVyrBundle(model, []);
      const rig = new SkaldVyrRig(bundle);
      const ctrl = new SkaldVyrAnimationController(bundle, rig);
      this.skaldRig = rig;
      this.skaldCtrl = ctrl;
      this.activeMountRoot = bundle.root;
      this.root.add(bundle.root);
    } else if (this.bossId === 'brinemantle') {
      const bundle = createBrinemantleBundle(model, []);
      const rig = new BrinemantleRig(bundle);
      const ctrl = new BrinemantleAnimationController(bundle, rig);
      this.brineRig = rig;
      this.brineCtrl = ctrl;
      this.activeMountRoot = bundle.root;
      this.root.add(bundle.root);
    } else {
      const bundle = buildBalgorathBundle(model, []);
      const rig = new BalgorathRig(bundle);
      const ctrl = new BalgorathAnimationController(bundle, rig);
      this.balgRig = rig;
      this.balgCtrl = ctrl;
      this.activeMountRoot = bundle.root;
      this.root.add(bundle.root);
    }
  }

  public sync(input: DedicatedWorldBossSyncInput): void {
    if (this.disposed) return;
    this.lastSyncInput = input;

    const { enemy, dt, vx, vz, flinch, strike, activeTelegraphKind } = input;
    const castingOrAttacking =
      Boolean(activeTelegraphKind) || Boolean(enemy.channeling) || enemy.state === 'attack';
    const effectiveFlinch = castingOrAttacking ? 0 : flinch;

    if (this.skaldCtrl) {
      let animState: SkaldVyrAnimState | undefined;
      if (enemy.hp <= 0) {
        animState = 'die';
      } else if (enemy.state === 'stunned' || enemy.frozen) {
        animState = 'stagger_harpoon';
      } else if (enemy.state === 'spawning') {
        animState = 'spawn_descend';
      } else if (!activeTelegraphKind && effectiveFlinch > 0.45) {
        animState = 'hit';
      } else if (
        !activeTelegraphKind &&
        (enemy.state === 'attack' || (enemy.windupProgress ?? 0) > 0.02 || strike > 0.05)
      ) {
        animState = 'attack_bite';
      } else if (
        !activeTelegraphKind &&
        (enemy.state === 'chase' || enemy.state === 'patrol' || enemy.state === 'return')
      ) {
        animState = 'walk_prowl';
      }

      this.skaldCtrl.update(dt, {
        animState,
        vx,
        vz,
        hp: enemy.hp,
        staggerTimer: enemy.state === 'stunned' || enemy.frozen ? 1 : 0,
        activeAbilityId: activeTelegraphKind,
      });
    } else if (this.brineCtrl) {
      this.brineCtrl.update(dt, {
        animState:
          enemy.hp <= 0
            ? 'die'
            : !activeTelegraphKind && strike > 0.05
              ? 'attack_scepter_cleave'
              : undefined,
        enemyState: enemy.state,
        telegraphKind: activeTelegraphKind,
        vx,
        vz,
        hp: enemy.hp,
        aimAngle: enemy.aimAngle,
        windupProgress: enemy.windupProgress ?? 0,
        flinch: effectiveFlinch,
      });
    } else if (this.balgCtrl) {
      this.balgCtrl.update(dt, {
        state: enemy.state,
        animState: enemy.hp <= 0 ? 'die' : undefined,
        telegraphKind: activeTelegraphKind,
        vx,
        vz,
        hp: enemy.hp,
        aimAngle: enemy.aimAngle,
        windupProgress: enemy.windupProgress ?? 0,
        novaRampStacks: enemy.novaRampStacks ?? 0,
        hitFlash: effectiveFlinch > 0.45,
      });
    }
  }

  public updateDeath(dt: number): void {
    if (this.disposed) return;
    if (this.skaldCtrl) {
      this.skaldCtrl.update(dt, { animState: 'die', hp: 0, vx: 0, vz: 0 });
    } else if (this.brineCtrl) {
      this.brineCtrl.update(dt, { animState: 'die', hp: 0, vx: 0, vz: 0 });
    } else if (this.balgCtrl) {
      this.balgCtrl.update(dt, {
        animState: 'die',
        hp: 0,
        vx: 0,
        vz: 0,
        novaRampStacks: 0,
      });
    }
  }

  public getCastOriginWorldPosition(out: THREE.Vector3): boolean {
    if (this.disposed) return false;
    this.root.updateMatrixWorld(true);
    if (this.skaldRig) {
      this.skaldRig.getMouthWorldPosition(out);
      return true;
    }
    if (this.brineRig) {
      this.brineRig.getHandWorldPosition('right', out);
      return true;
    }
    if (this.balgRig) {
      this.balgRig.getRightWhipWorldPosition(out);
      return true;
    }
    return false;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearMountedRig();
  }
}

export class EnemyModels {
  private static readonly loader = new GLTFLoader();
  private static readonly states = new Map<string, State>();
  public static readonly loadMs: Record<string, number> = {};

  public static preloadAll(): void {
    if (typeof (globalThis as { window?: unknown }).window === 'undefined') return;
    void loadSharedAnimationPack('enemy_core');
    void loadSharedAnimationPack('humanoid_core');
    for (const kind of Object.keys(ENEMY_MODEL_HEIGHT) as EnemyType[]) {
      if (kind !== 'world_boss') this.request(kind, `/models/enemies/${kind}.glb`, () => undefined);
    }
    for (const url of Object.values(CUSTOM_ENEMY_MODEL_URLS)) {
      this.request(`custom_${url}`, url, () => undefined);
    }
    void AssetManager.getInstance().preloadWorldBosses().catch(() => {});
  }

  /**
   * Creates a dedicated Act 3 World Boss rig + controller instance for
   * `balgorath`, `skald_vyr`, or `brinemantle`, or `null` for `grommak` / regular enemies.
   */
  public static createDedicatedWorldBoss(
    bossId: WorldBossId | string | null | undefined,
    serverScale: number
  ): DedicatedWorldBossInstance | null {
    if (!isDedicatedWorldBossId(bossId)) return null;
    return new DedicatedWorldBossInstance(bossId, serverScale);
  }

  /**
   * Calls back with a ready-to-pose rig, or null when that enemy has no model file.
   * Bosses (kind 'world_boss' or 'miniboss_ogre' with a worldBossId) go through BOSS_RIG_TABLE.
   * Deck-specific custom enemy/champion variants resolve through `resolveEnemyModelUrl` with
   * graceful fallback to the base enemy `.glb`.
   */
  public static createRig(
    kind: EnemyType,
    serverScale: number,
    cb: (rig: EnemyRig | null) => void,
    worldBossId?: WorldBossId,
    options?: Omit<EnemyModelResolveOptions, 'worldBossId'>
  ): void {
    const resolved = resolveEnemyModelUrl(kind, {
      worldBossId,
      deckId: options?.deckId,
      isTileChampion: options?.isTileChampion,
    });

    if (resolved.isWorldBoss && resolved.worldBossId) {
      const id = resolved.worldBossId;
      this.request(resolved.cacheKey, resolved.url, (loaded) => {
        if (!loaded) {
          warnBossAssetMissing(id);
          cb(null);
          return;
        }
        cb(new EnemyRig(loaded, 'world_boss', serverScale));
      });
      return;
    }

    this.request(resolved.cacheKey, resolved.url, (loaded) => {
      if (loaded) {
        cb(new EnemyRig(loaded, resolved.rigKind, serverScale));
        return;
      }
      if (resolved.fallbackUrl) {
        this.request(resolved.rigKind, resolved.fallbackUrl, (fallbackLoaded) =>
          cb(fallbackLoaded ? new EnemyRig(fallbackLoaded, resolved.rigKind, serverScale) : null)
        );
        return;
      }
      cb(null);
    });
  }

  private static request(kind: string, url: string, cb: (l: EnemyLoadedAsset | null) => void): void {
    if (typeof (globalThis as { window?: unknown }).window === 'undefined') {
      cb(null);
      return;
    }
    const state = this.states.get(kind);
    if (state?.status === 'ready') return cb(state.loaded);
    if (state?.status === 'missing') return cb(null);
    if (state?.status === 'loading') {
      state.waiters.push(cb);
      return;
    }
    const waiters = [cb];
    this.states.set(kind, { status: 'loading', waiters });
    const started = performance.now();
    const finish = (loaded: EnemyLoadedAsset | null) => {
      this.states.set(kind, loaded ? { status: 'ready', loaded } : { status: 'missing' });
      for (const w of waiters) w(loaded);
    };
    this.loader.load(
      url,
      (gltf) => {
        gltf.scene.traverse((obj) => {
          const mesh = obj as THREE.SkinnedMesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = false;
          // Skinned meshes move away from their rest-pose bounds: never cull them by mistake
          mesh.frustumCulled = false;
          const mat = mesh.material as THREE.MeshStandardMaterial;
          for (const tex of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap]) {
            if (tex) tex.anisotropy = 4;
          }
          mat.envMapIntensity = 0.5;
        });
        const height = new THREE.Box3().setFromObject(gltf.scene).getSize(new THREE.Vector3()).y || 1;
        this.loadMs[kind] = Math.round(performance.now() - started);
        finish({ scene: gltf.scene, clips: gltf.animations, height, standTime: null });
      },
      undefined,
      () => finish(null)
    );
  }
}
