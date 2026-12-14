import * as THREE from 'three';
import {
  SKALD_VYR_BONE_NAMES,
  SkaldVyrBoneName,
  SkaldVyrInstanceBundle,
  SkaldVyrRig,
  SkaldVyrRigCue,
} from './SkaldVyrRig';

export type SkaldVyrAnimState =
  | 'spawn_descend'
  | 'idle'
  | 'walk_prowl'
  | 'attack_bite'
  | 'attack_wing_gust'
  | 'cast_glacial_squall'
  | 'stagger_harpoon'
  | 'hit'
  | 'die';

export type SkaldVyrIdleFidgetId =
  | 'regal_frost_sneeze'
  | 'wing_preen'
  | 'hoard_inventory';

export const SKALD_VYR_IDLE_FIDGET_ORDER: readonly SkaldVyrIdleFidgetId[] = [
  'regal_frost_sneeze',
  'wing_preen',
  'hoard_inventory',
];

export const SKALD_VYR_IDLE_FIDGET_DURATIONS: Record<SkaldVyrIdleFidgetId, number> = {
  regal_frost_sneeze: 4.4,
  wing_preen: 4.8,
  hoard_inventory: 4.6,
};

export const SKALD_VYR_CROSSFADE_DURATION = 0.15;

export type SkaldVyrAnimationMode = 'clip-based' | 'procedural-rig';

const GAMEPLAY_FIDGET_DELAYS = [4.5, 5.2, 4.9];
const PREVIEW_FIDGET_DELAYS = [1.8, 2.2, 2.0];

export const SKALD_VYR_CLIP_MATCHERS: Record<SkaldVyrAnimState, string[]> = {
  spawn_descend: ['spawn_descend', 'spawn', 'descend', 'land'],
  idle: ['idle', 'stand', 'hover'],
  walk_prowl: ['walk_prowl', 'walk', 'prowl', 'run', 'locomotion'],
  attack_bite: ['attack_bite', 'bite', 'snap', 'attack'],
  attack_wing_gust: ['attack_wing_gust', 'wing_gust', 'gale', 'wing_buffet'],
  cast_glacial_squall: ['cast_glacial_squall', 'glacial_squall', 'squall', 'breath', 'cast'],
  stagger_harpoon: ['stagger_harpoon', 'harpoon', 'stagger', 'stun'],
  hit: ['hit', 'flinch', 'hurt'],
  die: ['die', 'death', 'collapse'],
};

export const SKALD_VYR_FIDGET_CLIP_MATCHERS: Record<SkaldVyrIdleFidgetId, string[]> = {
  regal_frost_sneeze: ['idle_fidget_frost_sneeze', 'frost_sneeze', 'sneeze'],
  wing_preen: ['idle_fidget_wing_preen', 'wing_preen', 'preen'],
  hoard_inventory: ['idle_fidget_hoard_inventory', 'hoard_inventory', 'appraise'],
};

export interface SkaldVyrSyncInput {
  animState?: SkaldVyrAnimState | string;
  vx?: number;
  vz?: number;
  hp?: number;
  staggerTimer?: number;
  activeAbilityId?: string;
}

interface WyrmBoneRecord {
  bone: THREE.Bone;
  restQuat: THREE.Quaternion;
  restPos: THREE.Vector3;
  localAxisX: THREE.Vector3;
  localAxisY: THREE.Vector3;
  localAxisZ: THREE.Vector3;
  transitionStartQuat: THREE.Quaternion;
}

const CHAR_X = new THREE.Vector3(1, 0, 0);
const CHAR_Y = new THREE.Vector3(0, 1, 0);
const CHAR_Z = new THREE.Vector3(0, 0, 1);

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function bell(t: number, start: number, peakIn: number, peakOut: number, end: number): number {
  if (t <= start || t >= end) return 0;
  if (t < peakIn) return smoothstep(start, peakIn, t);
  if (t <= peakOut) return 1;
  return 1 - smoothstep(peakOut, end, t);
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

function easeInOutSine(t: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
}

/**
 * Determines whether embedded GLB clips cover all core Skald-Vyr combat states
 * (auto-promoting to `clip-based` when full Blender/Meshy animations exist, otherwise `procedural-rig`).
 */
export function detectSkaldVyrAnimationMode(
  clips: readonly THREE.AnimationClip[]
): SkaldVyrAnimationMode {
  if (!clips || clips.length === 0) return 'procedural-rig';
  const required: SkaldVyrAnimState[] = [
    'idle',
    'walk_prowl',
    'attack_bite',
    'attack_wing_gust',
    'cast_glacial_squall',
    'stagger_harpoon',
    'die',
  ];
  const hasAll = required.every((state) => {
    const patterns = SKALD_VYR_CLIP_MATCHERS[state];
    return clips.some((c) => {
      const lower = (c.name || '').toLowerCase();
      if (state === 'idle' && lower.includes('fidget')) return false;
      return patterns.some((p) => lower.includes(p));
    });
  });
  return hasAll ? 'clip-based' : 'procedural-rig';
}

/**
 * 9-state skeletal animation controller for Skald-Vyr, the Hoarfrost Wyrm:
 * - States: `spawn_descend`, `idle`, `walk_prowl`, `attack_bite`, `attack_wing_gust`,
 *   `cast_glacial_squall`, `stagger_harpoon`, `hit`, `die`
 * - Hybrid clip-ready + full 21-bone procedural wyrm state machine
 * - Smooth 0.15s quaternion slerp crossfade with zero per-frame heap allocations
 * - 3-phase anticipation/release/follow-through attack & cast curves
 * - 3 Terry Pratchett deadpan idles (Regal Frost-Sneeze, Wing-Preen, Hoard Inventory)
 *   that cancel immediately upon any combat, stagger, hit, or movement input.
 */
export class SkaldVyrAnimationController {
  public readonly mode: SkaldVyrAnimationMode;
  public readonly boneCount: number;
  public readonly rig: SkaldVyrRig;

  private readonly bundle: SkaldVyrInstanceBundle;
  private readonly mixer: THREE.AnimationMixer | null;
  private readonly clipActions: Map<SkaldVyrAnimState, THREE.AnimationAction> = new Map();
  private readonly fidgetClipActions: Map<SkaldVyrIdleFidgetId, THREE.AnimationAction> = new Map();
  private readonly boneRecords: Map<SkaldVyrBoneName, WyrmBoneRecord> = new Map();
  private readonly allBoneRecords: WyrmBoneRecord[] = [];

  private currentState: SkaldVyrAnimState = 'idle';
  private stateElapsed = 0;
  private totalElapsed = 0;
  private transitionElapsed = SKALD_VYR_CROSSFADE_DURATION;
  private transitionStartHipsY = 0;
  private activeMixerState: SkaldVyrAnimState | null = null;
  private prowlPhase = 0;

  // Terry Pratchett deadpan idle fidget scheduler
  private previewMode = false;
  private idleStillnessTime = 0;
  private nextFidgetIndex = 0;
  private nextFidgetDelay = GAMEPLAY_FIDGET_DELAYS[0];
  private activeIdleFidget: SkaldVyrIdleFidgetId | null = null;
  private idleFidgetElapsed = 0;
  private completedIdleFidgetCount = 0;

  // Pre-allocated scratch math & VFX cue objects (zero per-frame allocations)
  private readonly _qStep = new THREE.Quaternion();
  private readonly _qTarget = new THREE.Quaternion();
  private readonly rigCue: SkaldVyrRigCue = {
    breathVaporBurst: 0,
    wingDowndraftBurst: 0,
    wingSide: 'both',
    frostChargeGlow: 0,
    hoarfrostIntensity: 0.45,
    harpoonStaggerCrack: 0,
    snoutStalactiteVisible: false,
    wingIcicleVisible: false,
  };

  constructor(bundle: SkaldVyrInstanceBundle, rig: SkaldVyrRig, initialState: SkaldVyrAnimState = 'idle') {
    if (!bundle.isRigged || bundle.boneCount === 0) {
      throw new Error(
        '[SkaldVyrAnimationController] Cannot initialize without a rigged wyrm skeleton (boneCount === 0).'
      );
    }

    this.bundle = bundle;
    this.rig = rig;
    this.boneCount = bundle.boneCount;
    this.mode = detectSkaldVyrAnimationMode(bundle.animations);

    // 1. Capture exact bind-pose quaternions & character-space axes for every wyrm bone
    bundle.modelRoot.updateMatrixWorld(true);
    const rootWorldQuat = new THREE.Quaternion();
    bundle.modelRoot.getWorldQuaternion(rootWorldQuat);
    const invRootWorldQuat = rootWorldQuat.clone().invert();

    const boneWorldQuat = new THREE.Quaternion();
    const invBoneCharQuat = new THREE.Quaternion();
    const seenBones = new Set<THREE.Bone>();

    const registerBone = (bone: THREE.Bone): WyrmBoneRecord => {
      bone.getWorldQuaternion(boneWorldQuat);
      invBoneCharQuat.copy(invRootWorldQuat).multiply(boneWorldQuat).invert();

      const rec: WyrmBoneRecord = {
        bone,
        restQuat: bone.quaternion.clone(),
        restPos: bone.position.clone(),
        localAxisX: CHAR_X.clone().applyQuaternion(invBoneCharQuat).normalize(),
        localAxisY: CHAR_Y.clone().applyQuaternion(invBoneCharQuat).normalize(),
        localAxisZ: CHAR_Z.clone().applyQuaternion(invBoneCharQuat).normalize(),
        transitionStartQuat: bone.quaternion.clone(),
      };
      this.allBoneRecords.push(rec);
      seenBones.add(bone);
      return rec;
    };

    for (const key of SKALD_VYR_BONE_NAMES) {
      const b = bundle.bones[key];
      if (b) {
        const rec = registerBone(b);
        this.boneRecords.set(key, rec);
      }
    }

    for (const b of bundle.allBones) {
      if (!seenBones.has(b)) {
        registerBone(b);
      }
    }

    const hipsRec = this.boneRecords.get('Hips');
    this.transitionStartHipsY = hipsRec ? hipsRec.restPos.y : 1.938;

    // 2. Bind embedded animation clips if present
    if (bundle.animations && bundle.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(bundle.modelRoot);
      this.bindEmbeddedClips(bundle.animations);
    } else {
      this.mixer = null;
    }

    // 3. Enter initial pose immediately (zero raw bind-pose frame)
    this.currentState = initialState;
    this.stateElapsed = 0;
    this.transitionElapsed = SKALD_VYR_CROSSFADE_DURATION;
    this.evaluateProceduralPose(initialState, 0, 0);
    this.bundle.root.updateMatrixWorld(true);
    this.rig.updateEffects(0, initialState === 'die', this.rigCue);
  }

  private bindEmbeddedClips(clips: THREE.AnimationClip[]): void {
    if (!this.mixer) return;
    (Object.keys(SKALD_VYR_CLIP_MATCHERS) as SkaldVyrAnimState[]).forEach((state) => {
      const patterns = SKALD_VYR_CLIP_MATCHERS[state];
      const match = clips.find((clip) => {
        const lower = (clip.name || '').toLowerCase();
        if (state === 'idle' && lower.includes('fidget')) return false;
        return patterns.some((p) => lower.includes(p));
      });
      if (match && this.mixer) {
        const action = this.mixer.clipAction(match);
        if (state !== 'idle' && state !== 'walk_prowl') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = state === 'die' || state === 'stagger_harpoon';
        }
        this.clipActions.set(state, action);
      }
    });

    (Object.keys(SKALD_VYR_FIDGET_CLIP_MATCHERS) as SkaldVyrIdleFidgetId[]).forEach((fidgetId) => {
      const patterns = SKALD_VYR_FIDGET_CLIP_MATCHERS[fidgetId];
      const match = clips.find((clip) => {
        const lower = (clip.name || '').toLowerCase();
        return patterns.some((p) => lower.includes(p));
      });
      if (match && this.mixer) {
        const action = this.mixer.clipAction(match);
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = false;
        this.fidgetClipActions.set(fidgetId, action);
      }
    });
  }

  public getState(): SkaldVyrAnimState {
    return this.currentState;
  }

  public getStateElapsed(): number {
    return this.stateElapsed;
  }

  public getTransitionProgress(): number {
    return Math.min(1, this.transitionElapsed / SKALD_VYR_CROSSFADE_DURATION);
  }

  public getActiveIdleFidget(): SkaldVyrIdleFidgetId | null {
    return this.activeIdleFidget;
  }

  public getIdleFidgetProgress(): number {
    if (!this.activeIdleFidget) return 0;
    const dur = SKALD_VYR_IDLE_FIDGET_DURATIONS[this.activeIdleFidget];
    return dur > 0 ? clamp01(this.idleFidgetElapsed / dur) : 0;
  }

  public getCompletedIdleFidgetCount(): number {
    return this.completedIdleFidgetCount;
  }

  public setPreviewMode(enabled: boolean): void {
    this.previewMode = enabled;
    const table = enabled ? PREVIEW_FIDGET_DELAYS : GAMEPLAY_FIDGET_DELAYS;
    this.nextFidgetDelay = table[this.nextFidgetIndex % table.length];
  }

  public resetIdleFidgetTimer(): void {
    if (this.activeIdleFidget) {
      this.snapshotBonesForCrossfade();
    }
    this.activeIdleFidget = null;
    this.idleFidgetElapsed = 0;
    this.idleStillnessTime = 0;
    const table = this.previewMode ? PREVIEW_FIDGET_DELAYS : GAMEPLAY_FIDGET_DELAYS;
    this.nextFidgetDelay = table[this.nextFidgetIndex % table.length];
  }

  private resetRigCue(): void {
    this.rigCue.breathVaporBurst = 0;
    this.rigCue.wingDowndraftBurst = 0;
    this.rigCue.wingSide = 'both';
    this.rigCue.frostChargeGlow = 0;
    this.rigCue.hoarfrostIntensity = 0.45;
    this.rigCue.harpoonStaggerCrack = 0;
    this.rigCue.snoutStalactiteVisible = false;
    this.rigCue.wingIcicleVisible = false;
  }

  private cancelIdleFidget(): void {
    this.activeIdleFidget = null;
    this.idleFidgetElapsed = 0;
    this.idleStillnessTime = 0;
  }

  private updateIdleFidgetScheduler(dt: number): void {
    if (this.currentState !== 'idle') {
      this.cancelIdleFidget();
      return;
    }

    if (this.activeIdleFidget) {
      this.idleFidgetElapsed += dt;
      const duration = SKALD_VYR_IDLE_FIDGET_DURATIONS[this.activeIdleFidget];
      if (this.idleFidgetElapsed >= duration) {
        this.activeIdleFidget = null;
        this.idleFidgetElapsed = 0;
        this.idleStillnessTime = 0;
        this.completedIdleFidgetCount++;
        this.nextFidgetIndex = (this.nextFidgetIndex + 1) % SKALD_VYR_IDLE_FIDGET_ORDER.length;
        const table = this.previewMode ? PREVIEW_FIDGET_DELAYS : GAMEPLAY_FIDGET_DELAYS;
        this.nextFidgetDelay = table[this.nextFidgetIndex % table.length];
      }
      return;
    }

    this.idleStillnessTime += dt;
    if (this.idleStillnessTime >= this.nextFidgetDelay) {
      this.activeIdleFidget = SKALD_VYR_IDLE_FIDGET_ORDER[this.nextFidgetIndex];
      this.idleFidgetElapsed = 0;
      this.idleStillnessTime = 0;
    }
  }

  private snapshotBonesForCrossfade(): void {
    for (let i = 0; i < this.allBoneRecords.length; i++) {
      const rec = this.allBoneRecords[i];
      rec.transitionStartQuat.copy(rec.bone.quaternion);
    }
    const hipsRec = this.boneRecords.get('Hips');
    if (hipsRec) {
      this.transitionStartHipsY = hipsRec.bone.position.y;
    }
    this.transitionElapsed = 0;
  }

  /**
   * Resolves Skald-Vyr's authoritative animation state from boss telemetry or explicit state name.
   */
  public static resolveState(input: SkaldVyrSyncInput): SkaldVyrAnimState {
    const raw = (input.animState || '').toLowerCase();
    const ability = (input.activeAbilityId || '').toLowerCase();

    if ((input.hp !== undefined && input.hp <= 0) || raw === 'die' || raw === 'dead') {
      return 'die';
    }
    if ((input.staggerTimer ?? 0) > 0 || raw === 'stagger_harpoon' || raw === 'stagger' || raw === 'stun') {
      return 'stagger_harpoon';
    }
    if (raw === 'spawn_descend' || raw === 'spawn' || raw === 'descend') {
      return 'spawn_descend';
    }
    if (raw === 'hit' || raw === 'knockback' || raw === 'flinch') {
      return 'hit';
    }
    if (
      raw === 'cast_glacial_squall' ||
      raw === 'glacial_squall' ||
      raw === 'cast' ||
      ability === 'absolute_zero_breath' ||
      ability === 'glacial_spire_drop' ||
      ability === 'boss_frost_breath' ||
      ability === 'boss_glacial_spire'
    ) {
      return 'cast_glacial_squall';
    }
    if (
      raw === 'attack_wing_gust' ||
      raw === 'wing_gust' ||
      ability === 'gale_wing_buffet' ||
      ability === 'boss_gale_buffet'
    ) {
      return 'attack_wing_gust';
    }
    if (
      raw === 'attack_bite' ||
      raw === 'bite' ||
      raw === 'attack' ||
      raw === 'attack_light' ||
      raw === 'attack_heavy'
    ) {
      return 'attack_bite';
    }

    const speed = Math.hypot(input.vx ?? 0, input.vz ?? 0);
    if (speed > 0.1 || raw === 'walk_prowl' || raw === 'walk' || raw === 'run') {
      return 'walk_prowl';
    }
    return 'idle';
  }

  public transitionTo(nextState: SkaldVyrAnimState): void {
    if (nextState === this.currentState) return;

    const prevState = this.currentState;
    this.snapshotBonesForCrossfade();

    if (prevState === 'idle' && nextState !== 'idle') {
      this.cancelIdleFidget();
    }

    if (this.activeMixerState && this.mixer) {
      const prevAction = this.clipActions.get(this.activeMixerState);
      if (prevAction && nextState !== this.activeMixerState) {
        if (this.mode === 'clip-based' && this.clipActions.has(nextState)) {
          const nextAction = this.clipActions.get(nextState)!;
          nextAction.reset().play();
          prevAction.crossFadeTo(nextAction, SKALD_VYR_CROSSFADE_DURATION, false);
          this.activeMixerState = nextState;
        } else {
          prevAction.stop();
          this.activeMixerState = null;
        }
      }
    }

    const nextAction = this.clipActions.get(nextState);
    if (nextAction && this.mixer && this.mode === 'clip-based') {
      nextAction.reset().setEffectiveWeight(1).play();
      this.activeMixerState = nextState;
    }

    this.currentState = nextState;
    this.stateElapsed = 0;
    this.transitionElapsed = 0;

    if (prevState === 'die' && nextState !== 'die') {
      const hipsRec = this.boneRecords.get('Hips');
      if (hipsRec) {
        hipsRec.bone.position.copy(hipsRec.restPos);
        this.transitionStartHipsY = hipsRec.restPos.y;
      }
    }
  }

  public update(dt: number, input: SkaldVyrSyncInput): void {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.totalElapsed += safeDt;

    const targetState = SkaldVyrAnimationController.resolveState(input);
    if (targetState !== this.currentState) {
      this.transitionTo(targetState);
    }

    if (this.currentState === 'walk_prowl') {
      const speed = Math.max(2.0, Math.hypot(input.vx ?? 0, input.vz ?? 0));
      this.prowlPhase += safeDt * (speed * 1.45);
    }

    this.stateElapsed += safeDt;
    this.transitionElapsed = Math.min(
      SKALD_VYR_CROSSFADE_DURATION,
      this.transitionElapsed + safeDt
    );

    const isDead = this.currentState === 'die';
    this.resetRigCue();
    this.updateIdleFidgetScheduler(safeDt);

    if (this.mode === 'clip-based' && this.mixer && this.activeMixerState === this.currentState) {
      this.mixer.update(safeDt);
    } else {
      this.evaluateProceduralPose(this.currentState, this.stateElapsed, this.totalElapsed);
      this.applyCrossfadeBlend();
    }

    this.bundle.root.updateMatrixWorld(true);
    this.rig.updateEffects(safeDt, isDead, this.rigCue);
  }

  private applyCrossfadeBlend(): void {
    if (this.transitionElapsed >= SKALD_VYR_CROSSFADE_DURATION) return;

    const rawT = this.transitionElapsed / SKALD_VYR_CROSSFADE_DURATION;
    const t = rawT * rawT * (3 - 2 * rawT);

    for (let i = 0; i < this.allBoneRecords.length; i++) {
      const rec = this.allBoneRecords[i];
      this._qTarget.copy(rec.bone.quaternion);
      rec.bone.quaternion.copy(rec.transitionStartQuat).slerp(this._qTarget, t);
    }

    const hipsRec = this.boneRecords.get('Hips');
    if (hipsRec) {
      const targetY = hipsRec.bone.position.y;
      hipsRec.bone.position.y =
        this.transitionStartHipsY + (targetY - this.transitionStartHipsY) * t;
    }
  }

  private resetAllBonesToRest(): void {
    for (let i = 0; i < this.allBoneRecords.length; i++) {
      const rec = this.allBoneRecords[i];
      rec.bone.quaternion.copy(rec.restQuat);
    }
    const hipsRec = this.boneRecords.get('Hips');
    if (hipsRec) {
      hipsRec.bone.position.copy(hipsRec.restPos);
    }
  }

  private setBoneCharRotation(
    key: SkaldVyrBoneName,
    rx: number,
    ry: number,
    rz: number
  ): void {
    const rec = this.boneRecords.get(key);
    if (!rec) return;

    rec.bone.quaternion.copy(rec.restQuat);
    if (ry !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisY, ry);
      rec.bone.quaternion.multiply(this._qStep);
    }
    if (rx !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisX, rx);
      rec.bone.quaternion.multiply(this._qStep);
    }
    if (rz !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisZ, rz);
      rec.bone.quaternion.multiply(this._qStep);
    }
  }

  private applyAdditionalCharRotation(
    key: SkaldVyrBoneName,
    rx: number,
    ry: number,
    rz: number
  ): void {
    const rec = this.boneRecords.get(key);
    if (!rec) return;

    if (ry !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisY, ry);
      rec.bone.quaternion.multiply(this._qStep);
    }
    if (rx !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisX, rx);
      rec.bone.quaternion.multiply(this._qStep);
    }
    if (rz !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisZ, rz);
      rec.bone.quaternion.multiply(this._qStep);
    }
  }

  private blendBoneCharRotation(
    key: SkaldVyrBoneName,
    rx: number,
    ry: number,
    rz: number,
    weight: number
  ): void {
    const w = clamp01(weight);
    if (w <= 0) return;
    const rec = this.boneRecords.get(key);
    if (!rec) return;

    this._qTarget.copy(rec.restQuat);
    if (ry !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisY, ry);
      this._qTarget.multiply(this._qStep);
    }
    if (rx !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisX, rx);
      this._qTarget.multiply(this._qStep);
    }
    if (rz !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisZ, rz);
      this._qTarget.multiply(this._qStep);
    }
    rec.bone.quaternion.slerp(this._qTarget, w);
  }

  private setHipsHeightOffset(deltaY: number): void {
    const hipsRec = this.boneRecords.get('Hips');
    if (!hipsRec) return;
    hipsRec.bone.position.y = hipsRec.restPos.y + deltaY;
  }

  private addHipsHeightOffset(deltaY: number): void {
    const hipsRec = this.boneRecords.get('Hips');
    if (!hipsRec) return;
    hipsRec.bone.position.y += deltaY;
  }

  /**
   * Helper for symmetric wyrm wing posing (`lift` lifts upward, `sweepBack` sweeps toward -Z).
   */
  private setWingsSymmetric(
    baseLift: number,
    baseSweepBack: number,
    midBend: number,
    tipFlare: number,
    pitch = 0
  ): void {
    this.setBoneCharRotation('WingL_Base', pitch, baseSweepBack, baseLift);
    this.setBoneCharRotation('WingL_Mid', pitch * 0.5, baseSweepBack * 0.35, midBend);
    this.setBoneCharRotation('WingL_Tip', 0, baseSweepBack * 0.2, tipFlare);

    this.setBoneCharRotation('WingR_Base', pitch, -baseSweepBack, -baseLift);
    this.setBoneCharRotation('WingR_Mid', pitch * 0.5, -baseSweepBack * 0.35, -midBend);
    this.setBoneCharRotation('WingR_Tip', 0, -baseSweepBack * 0.2, -tipFlare);
  }

  private evaluateProceduralPose(
    state: SkaldVyrAnimState,
    stateTime: number,
    totalTime: number
  ): void {
    this.resetAllBonesToRest();

    if (state === 'spawn_descend') {
      // 3-phase Crucible arrival (1.5s): aerial glide descent -> heavy wing-brake flare -> seismic touch-down settle
      const hover = 1 - smoothstep(0.0, 0.92, stateTime);
      const flare = bell(stateTime, 0.48, 0.78, 0.96, 1.24);
      const impactDrop = bell(stateTime, 0.88, 0.98, 1.08, 1.38);
      const wingFlap = Math.sin(stateTime * 10.5) * 0.34 * hover;

      this.rigCue.wingDowndraftBurst = Math.max(0.55 * hover, flare * 0.98);
      this.rigCue.breathVaporBurst = flare * 0.65;
      this.rigCue.hoarfrostIntensity = 0.75 + flare * 0.45;
      this.rigCue.frostChargeGlow = flare * 0.55;

      this.setHipsHeightOffset(2.15 * hover - 0.34 * impactDrop);
      this.setBoneCharRotation('Hips', -0.22 * hover + 0.14 * impactDrop, 0, 0);
      this.setBoneCharRotation('Spine', -0.18 * hover + 0.16 * impactDrop, 0, 0);
      this.setBoneCharRotation('Chest', 0.12 * hover + 0.18 * impactDrop, 0, 0);
      this.setBoneCharRotation('Neck1', 0.16 * hover - 0.18 * flare, 0, 0);
      this.setBoneCharRotation('Neck2', 0.12 * hover - 0.15 * flare, 0, 0);
      this.setBoneCharRotation('Head', 0.1 * hover - 0.26 * flare + 0.12 * impactDrop, 0, 0);
      this.setBoneCharRotation('Jaw', 0.42 * flare, 0, 0);

      this.setWingsSymmetric(
        0.58 * hover + 0.42 * flare + wingFlap - 0.14 * impactDrop,
        -0.25 * hover + 0.44 * flare,
        0.26 * hover - 0.24 * flare,
        0.18 * hover + 0.16 * flare,
        -0.28 * flare
      );

      this.setBoneCharRotation('Tail1', -0.32 * hover + 0.18 * impactDrop, Math.sin(stateTime * 3.5) * 0.12, 0);
      this.setBoneCharRotation('Tail2', -0.24 * hover, Math.cos(stateTime * 3.5) * 0.14, 0);
      this.setBoneCharRotation('Tail3', -0.18 * hover, Math.sin(stateTime * 3.5) * 0.16, 0);

      // Talons extended downward before bracing on landing
      this.setBoneCharRotation('FrontLegL', -0.45 * hover + 0.28 * impactDrop, 0, 0.12);
      this.setBoneCharRotation('FrontLegR', -0.45 * hover + 0.28 * impactDrop, 0, -0.12);
      this.setBoneCharRotation('BackLegL', 0.35 * hover + 0.24 * impactDrop, 0, 0.08);
      this.setBoneCharRotation('BackLegR', 0.35 * hover + 0.24 * impactDrop, 0, -0.08);
      return;
    }

    if (state === 'idle') {
      // Imperious ancient hoarfrost wyrm stance: slow glacial breathing, folded wings, sinuous tail sway
      const breath = Math.sin(totalTime * 1.55);
      const secondaryBreath = Math.sin(totalTime * 1.55 - 0.6);
      const tailWave1 = Math.sin(totalTime * 1.25);
      const tailWave2 = Math.sin(totalTime * 1.25 - 0.9);
      const headScan = Math.sin(totalTime * 0.48) * 0.09;

      this.rigCue.hoarfrostIntensity = 0.45 + 0.08 * breath;
      this.rigCue.breathVaporBurst = Math.max(0, -breath) * 0.24;

      this.setHipsHeightOffset(breath * 0.038);
      this.setBoneCharRotation('Hips', 0.02, Math.sin(totalTime * 0.55) * 0.03, 0);
      this.setBoneCharRotation('Spine', 0.05 + breath * 0.025, 0, 0);
      this.setBoneCharRotation('Chest', 0.06 + secondaryBreath * 0.03, 0, 0);
      this.setBoneCharRotation('Neck1', -0.05 + secondaryBreath * 0.025, headScan * 0.45, 0);
      this.setBoneCharRotation('Neck2', -0.06 - secondaryBreath * 0.02, headScan * 0.55, 0);
      this.setBoneCharRotation('Head', 0.04 + breath * 0.02, headScan, Math.sin(totalTime * 0.48) * 0.03);
      this.setBoneCharRotation('Jaw', Math.max(0, -breath) * 0.06 + 0.03, 0, 0);

      // Regal semi-furled wings gently breathing
      this.setWingsSymmetric(
        0.16 + breath * 0.045,
        0.26 + secondaryBreath * 0.03,
        -0.28 + breath * 0.03,
        -0.16,
        0.04
      );

      // Serpentine tail counter-sway
      this.setBoneCharRotation('Tail1', -0.08 + breath * 0.03, tailWave1 * 0.14, 0);
      this.setBoneCharRotation('Tail2', 0.06, tailWave2 * 0.18, 0);
      this.setBoneCharRotation('Tail3', 0.1, Math.sin(totalTime * 1.25 - 1.7) * 0.22, 0);

      // Grounded wyrm talons
      this.setBoneCharRotation('FrontLegL', -0.04, 0, 0.05);
      this.setBoneCharRotation('FrontLegR', -0.04, 0, -0.05);
      this.setBoneCharRotation('BackLegL', 0.04, 0, 0.04);
      this.setBoneCharRotation('BackLegR', 0.04, 0, -0.04);

      if (this.activeIdleFidget) {
        this.applyIdleFidgetPose(this.activeIdleFidget, this.idleFidgetElapsed);
      }
      return;
    }

    if (state === 'walk_prowl') {
      // Heavy quadrupedal wyrm prowl: diagonal gait, S-curve spine/tail, low predatory neck, wing balance
      const p = this.prowlPhase;
      const stride = Math.sin(p);
      const stepLiftL = Math.max(0, Math.cos(p));
      const stepLiftR = Math.max(0, -Math.cos(p));
      const heave = Math.abs(Math.sin(p)) * 0.095;

      this.rigCue.hoarfrostIntensity = 0.52;
      this.rigCue.wingDowndraftBurst = 0.14;

      this.setHipsHeightOffset(-0.12 + heave);
      this.setBoneCharRotation('Hips', 0.08, stride * 0.09, Math.cos(p) * 0.04);
      this.setBoneCharRotation('Spine', 0.1, -stride * 0.11, 0);
      this.setBoneCharRotation('Chest', 0.12, stride * 0.12, -Math.cos(p) * 0.04);
      // Head lowers and weaves predatorily forward
      this.setBoneCharRotation('Neck1', 0.14, -stride * 0.08, 0);
      this.setBoneCharRotation('Neck2', 0.08, stride * 0.06, 0);
      this.setBoneCharRotation('Head', -0.14 - heave * 0.35, -stride * 0.07, 0);
      this.setBoneCharRotation('Jaw', 0.08 + Math.abs(stride) * 0.05, 0, 0);

      // Wings tucked slightly higher with rhythmic counterbalance sway
      this.setWingsSymmetric(
        0.24 + heave * 0.45,
        0.34,
        -0.36 + stride * 0.05,
        -0.2,
        0.08
      );

      // Whipping tail counter-balance
      this.setBoneCharRotation('Tail1', 0.04, -stride * 0.22, 0);
      this.setBoneCharRotation('Tail2', 0.08, -Math.sin(p - 0.8) * 0.26, 0);
      this.setBoneCharRotation('Tail3', 0.12, -Math.sin(p - 1.5) * 0.3, 0);

      // Diagonal quadruped stride (FrontL + BackR in phase, FrontR + BackL opposite)
      this.setBoneCharRotation('FrontLegL', -stride * 0.44 - stepLiftL * 0.14, 0, 0.07);
      this.setBoneCharRotation('BackLegR', -stride * 0.42 - stepLiftL * 0.12, 0, -0.06);
      this.setBoneCharRotation('FrontLegR', stride * 0.44 - stepLiftR * 0.14, 0, -0.07);
      this.setBoneCharRotation('BackLegL', stride * 0.42 - stepLiftR * 0.12, 0, 0.06);
      return;
    }

    if (state === 'attack_bite') {
      // 3-phase Frost Wyrm Bite (0.72s):
      // Phase 1 (0.00-0.22s): Anticipation — coil neck back, flare jaws wide, shift weight back
      // Phase 2 (0.22-0.42s): Release — violent forward neck lunge & jaw snap shut
      // Phase 3 (0.42-0.72s): Follow-through — predatory head shake & recoil settle
      const coil = bell(stateTime, 0.0, 0.14, 0.22, 0.3);
      const lunge =
        stateTime < 0.2
          ? 0
          : stateTime < 0.36
            ? easeOutCubic((stateTime - 0.2) / 0.16)
            : Math.max(0, 1 - easeInOutSine((stateTime - 0.36) / 0.34));
      const snapShut = smoothstep(0.27, 0.35, stateTime) * (1 - smoothstep(0.45, 0.68, stateTime));
      const shake = bell(stateTime, 0.36, 0.45, 0.56, 0.72) * Math.sin(stateTime * 32.0);

      this.rigCue.frostChargeGlow = Math.max(coil * 0.6, lunge * 0.85);
      this.rigCue.breathVaporBurst = lunge * 0.75;
      this.rigCue.hoarfrostIntensity = 0.6 + lunge * 0.45;

      this.setHipsHeightOffset(0.08 * coil - 0.18 * lunge);
      this.setBoneCharRotation('Hips', -0.1 * coil + 0.14 * lunge, -0.08 * coil + 0.1 * lunge, 0);
      this.setBoneCharRotation('Spine', -0.18 * coil + 0.24 * lunge, 0, 0);
      this.setBoneCharRotation('Chest', -0.14 * coil + 0.22 * lunge, 0, shake * 0.08);
      this.setBoneCharRotation('Neck1', -0.44 * coil + 0.56 * lunge, shake * 0.12, 0);
      this.setBoneCharRotation('Neck2', -0.32 * coil + 0.44 * lunge, shake * 0.14, 0);
      this.setBoneCharRotation('Head', 0.22 * coil - 0.26 * lunge, shake * 0.18, shake * 0.1);
      // Wide predatory jaw gape on coil/lunge -> sharp clamp shut at bite peak
      this.setBoneCharRotation('Jaw', 0.68 * coil + 0.42 * lunge * (1 - snapShut), 0, 0);

      this.setWingsSymmetric(
        0.38 * coil + 0.22 * lunge,
        0.42 * coil + 0.18 * lunge,
        -0.18,
        -0.1,
        0
      );
      this.setBoneCharRotation('Tail1', 0.14 * coil - 0.18 * lunge, -shake * 0.15, 0);
      this.setBoneCharRotation('FrontLegL', 0.18 * coil - 0.24 * lunge, 0, 0.1);
      this.setBoneCharRotation('FrontLegR', 0.18 * coil - 0.24 * lunge, 0, -0.1);
      return;
    }

    if (state === 'attack_wing_gust') {
      // 3-phase Gale Wing-Buffet (1.2s windup -> gale slam -> follow-through):
      // Phase 1 (0.00-0.55s): Anticipation — rear chest up, draw colossal wings high and back
      // Phase 2 (0.55-0.85s): Release — violent forward-downward wing sweep slamming gale outward
      // Phase 3 (0.85-1.25s): Follow-through — recoil bounce & wing refurl
      const rearUp = bell(stateTime, 0.0, 0.36, 0.54, 0.68);
      const wingSlam =
        stateTime < 0.52
          ? 0
          : stateTime < 0.78
            ? easeOutCubic((stateTime - 0.52) / 0.26)
            : Math.max(0, 1 - easeInOutSine((stateTime - 0.78) / 0.45));
      const gustRebound = bell(stateTime, 0.75, 0.88, 1.0, 1.25);

      this.rigCue.wingDowndraftBurst = Math.max(rearUp * 0.35, wingSlam * 1.0, gustRebound * 0.45);
      this.rigCue.wingSide = 'both';
      this.rigCue.hoarfrostIntensity = 0.65 + wingSlam * 0.65;
      this.rigCue.breathVaporBurst = wingSlam * 0.45;

      this.setHipsHeightOffset(0.28 * rearUp - 0.22 * wingSlam);
      this.setBoneCharRotation('Hips', -0.26 * rearUp + 0.18 * wingSlam, 0, 0);
      this.setBoneCharRotation('Spine', -0.28 * rearUp + 0.26 * wingSlam, 0, 0);
      this.setBoneCharRotation('Chest', -0.22 * rearUp + 0.32 * wingSlam, 0, 0);
      this.setBoneCharRotation('Neck1', -0.22 * rearUp + 0.28 * wingSlam, 0, 0);
      this.setBoneCharRotation('Neck2', -0.16 * rearUp + 0.2 * wingSlam, 0, 0);
      this.setBoneCharRotation('Head', -0.24 * rearUp + 0.14 * wingSlam, 0, 0);
      this.setBoneCharRotation('Jaw', 0.45 * wingSlam + 0.15 * rearUp, 0, 0);

      // Massive wings draw high & wide back, then thunder forward-downward
      const wLift = 0.88 * rearUp - 0.64 * wingSlam + 0.24 * gustRebound;
      const wSweep = 0.62 * rearUp - 0.98 * wingSlam;
      const wMid = 0.26 * rearUp - 0.42 * wingSlam;
      const wTip = 0.22 * rearUp - 0.34 * wingSlam;
      this.setWingsSymmetric(wLift, wSweep, wMid, wTip, -0.35 * rearUp + 0.42 * wingSlam);

      this.setBoneCharRotation('Tail1', -0.26 * rearUp + 0.24 * wingSlam, 0, 0);
      this.setBoneCharRotation('Tail2', -0.16 * rearUp + 0.18 * wingSlam, 0, 0);
      this.setBoneCharRotation('FrontLegL', -0.32 * rearUp + 0.2 * wingSlam, 0, 0.14);
      this.setBoneCharRotation('FrontLegR', -0.32 * rearUp + 0.2 * wingSlam, 0, -0.14);
      this.setBoneCharRotation('BackLegL', 0.18 * rearUp - 0.12 * wingSlam, 0, 0.08);
      this.setBoneCharRotation('BackLegR', 0.18 * rearUp - 0.12 * wingSlam, 0, -0.08);
      return;
    }

    if (state === 'cast_glacial_squall') {
      // 3-phase Absolute Zero Breath / Glacial Squall Cast (1.6s):
      // Phase 1 (0.00-0.55s): Anticipation — deep chest inhale, neck coils back skyward, chest frost veins ignite
      // Phase 2 (0.55-1.35s): Release — sweeping lateral breath/roar arc with open jaw & flaring frost wings
      // Phase 3 (1.35-1.75s): Follow-through — proud recovery & residual breath vapor
      const inhale = bell(stateTime, 0.0, 0.34, 0.52, 0.66);
      const release =
        stateTime < 0.5
          ? 0
          : stateTime < 1.35
            ? smoothstep(0.5, 0.66, stateTime)
            : Math.max(0, 1 - smoothstep(1.35, 1.75, stateTime));
      const sweepYaw = release * Math.sin((stateTime - 0.55) * 4.2) * 0.48;

      this.rigCue.frostChargeGlow = Math.max(inhale * 0.95, release * 1.0);
      this.rigCue.breathVaporBurst = Math.max(inhale * 0.25, release * 1.0);
      this.rigCue.wingDowndraftBurst = release * 0.72;
      this.rigCue.hoarfrostIntensity = 0.75 + Math.max(inhale, release) * 0.68;

      this.setHipsHeightOffset(0.16 * inhale - 0.1 * release);
      this.setBoneCharRotation('Hips', -0.14 * inhale + 0.08 * release, sweepYaw * 0.22, 0);
      this.setBoneCharRotation('Spine', -0.22 * inhale + 0.16 * release, sweepYaw * 0.32, 0);
      this.setBoneCharRotation('Chest', -0.24 * inhale + 0.22 * release, sweepYaw * 0.42, 0);
      this.setBoneCharRotation('Neck1', -0.42 * inhale + 0.34 * release, sweepYaw * 0.58, 0);
      this.setBoneCharRotation('Neck2', -0.34 * inhale + 0.28 * release, sweepYaw * 0.64, 0);
      this.setBoneCharRotation('Head', -0.38 * inhale + 0.18 * release, sweepYaw * 0.75, 0);
      this.setBoneCharRotation('Jaw', 0.18 * inhale + 0.64 * release, 0, 0);

      // Wings flare majestically wide to anchor the glacial storm
      this.setWingsSymmetric(
        0.52 * inhale + 0.42 * release + Math.sin(stateTime * 6.0) * 0.08 * release,
        0.48 * inhale - 0.12 * release,
        0.14 * inhale - 0.08 * release,
        0.16 * release,
        -0.18 * inhale
      );

      this.setBoneCharRotation('Tail1', -0.12 * inhale + 0.14 * release, -sweepYaw * 0.45, 0);
      this.setBoneCharRotation('Tail2', 0.08, -sweepYaw * 0.55, 0);
      this.setBoneCharRotation('FrontLegL', -0.12 * release, 0, 0.14);
      this.setBoneCharRotation('FrontLegR', -0.12 * release, 0, -0.14);
      return;
    }

    if (state === 'stagger_harpoon') {
      // Dragonslayer Ballista Harpoon-Stagger (~2.0s): violent chest yank/recoil, cracked hoarfrost armor flash,
      // heavy dizzy sway & drooping wings before bracing back up
      const impactJolt = bell(stateTime, 0.0, 0.08, 0.22, 0.44);
      const dizzySway = Math.sin(totalTime * 6.4) * 0.11;
      const tremor = Math.sin(totalTime * 36.0) * 0.028;
      const slump = Math.max(0.45, 1 - smoothstep(1.5, 2.0, stateTime));

      this.rigCue.harpoonStaggerCrack = Math.max(0.35, 1 - smoothstep(0.25, 1.85, stateTime));
      this.rigCue.hoarfrostIntensity = 0.95 * impactJolt + 0.35;
      this.rigCue.wingDowndraftBurst = impactJolt * 0.75;
      this.rigCue.breathVaporBurst = impactJolt * 0.55;

      this.setHipsHeightOffset(-0.34 * slump - 0.14 * impactJolt);
      this.setBoneCharRotation('Hips', -0.18 * impactJolt + 0.12 * slump, dizzySway * 0.4, tremor);
      this.setBoneCharRotation('Spine', -0.26 * impactJolt + 0.22 * slump, -dizzySway * 0.55, tremor);
      this.setBoneCharRotation('Chest', -0.22 * impactJolt + 0.24 * slump, dizzySway * 0.65, -tremor);
      this.setBoneCharRotation('Neck1', 0.26 * slump - 0.22 * impactJolt, -dizzySway * 0.8, dizzySway * 0.3);
      this.setBoneCharRotation('Neck2', 0.28 * slump, dizzySway * 0.9, -dizzySway * 0.35);
      this.setBoneCharRotation('Head', 0.32 * slump - 0.18 * impactJolt, dizzySway * 1.1, tremor * 1.5);
      this.setBoneCharRotation('Jaw', 0.32 * impactJolt + 0.16 * slump, 0, 0);

      // Wings sag heavily in stagger after initial recoil flare
      this.setWingsSymmetric(
        0.54 * impactJolt - 0.28 * slump,
        0.38 * impactJolt + 0.14 * slump,
        -0.46 * slump,
        -0.38 * slump,
        0.18 * slump
      );

      this.setBoneCharRotation('Tail1', -0.18 * slump, dizzySway * 0.6, 0);
      this.setBoneCharRotation('FrontLegL', 0.22 * slump, 0, 0.18);
      this.setBoneCharRotation('FrontLegR', 0.22 * slump, 0, -0.18);
      this.setBoneCharRotation('BackLegL', 0.18 * slump, 0, 0.12);
      this.setBoneCharRotation('BackLegR', 0.18 * slump, 0, -0.12);
      return;
    }

    if (state === 'hit') {
      // Sharp wyrm flinch recoil + offended glare recovery
      const recoil =
        stateTime < 0.1
          ? easeOutCubic(stateTime / 0.1)
          : Math.max(0, 1 - easeInOutSine((stateTime - 0.1) / 0.24));

      this.rigCue.hoarfrostIntensity = 0.55 + recoil * 0.45;
      this.rigCue.breathVaporBurst = recoil * 0.4;

      this.setHipsHeightOffset(-0.14 * recoil);
      this.setBoneCharRotation('Hips', -0.1 * recoil, 0.1 * recoil, 0.05 * recoil);
      this.setBoneCharRotation('Spine', -0.2 * recoil, 0.14 * recoil, 0.06 * recoil);
      this.setBoneCharRotation('Chest', -0.16 * recoil, 0.12 * recoil, 0);
      this.setBoneCharRotation('Neck1', -0.18 * recoil, -0.14 * recoil, 0);
      this.setBoneCharRotation('Head', -0.22 * recoil, -0.18 * recoil, 0.12 * recoil);
      this.setBoneCharRotation('Jaw', 0.24 * recoil, 0, 0);
      this.setWingsSymmetric(0.28 * recoil + 0.14, 0.32 * recoil + 0.2, -0.22, -0.12, 0);
      return;
    }

    // state === 'die': Two-beat majestic wyrm collapse onto Crucible floor, clamped flat
    const deathThroes = bell(stateTime, 0.0, 0.18, 0.34, 0.58);
    const collapseT = smoothstep(0.16, 0.95, stateTime);
    const hipsRec = this.boneRecords.get('Hips');
    const restY = hipsRec ? hipsRec.restPos.y : 1.938;

    this.rigCue.hoarfrostIntensity = 0.08 * (1 - collapseT);
    this.rigCue.wingDowndraftBurst = deathThroes * 0.6;

    this.setHipsHeightOffset(0.12 * deathThroes - (restY - 0.48) * collapseT);
    this.setBoneCharRotation('Hips', -0.24 * deathThroes + 0.42 * collapseT, 0.18 * collapseT, 0.52 * collapseT);
    this.setBoneCharRotation('Spine', -0.22 * deathThroes + 0.34 * collapseT, 0, 0.14 * collapseT);
    this.setBoneCharRotation('Chest', -0.18 * deathThroes + 0.32 * collapseT, 0, 0.12 * collapseT);
    this.setBoneCharRotation('Neck1', -0.35 * deathThroes + 0.46 * collapseT, 0.22 * collapseT, 0.16 * collapseT);
    this.setBoneCharRotation('Neck2', 0.34 * collapseT, 0.24 * collapseT, 0);
    this.setBoneCharRotation('Head', -0.28 * deathThroes + 0.38 * collapseT, 0.32 * collapseT, 0.24 * collapseT);
    this.setBoneCharRotation('Jaw', 0.42 * deathThroes + 0.22 * collapseT, 0, 0);

    // Wings sprawl heavily onto stone floor
    this.setWingsSymmetric(
      0.56 * deathThroes - 0.62 * collapseT,
      0.34 * deathThroes - 0.15 * collapseT,
      -0.38 * collapseT,
      -0.25 * collapseT,
      0.24 * collapseT
    );

    this.setBoneCharRotation('Tail1', 0.12 * collapseT, -0.32 * collapseT, 0);
    this.setBoneCharRotation('Tail2', 0.08 * collapseT, -0.26 * collapseT, 0);
    this.setBoneCharRotation('FrontLegL', 0.45 * collapseT, 0, 0.35 * collapseT);
    this.setBoneCharRotation('FrontLegR', 0.52 * collapseT, 0, -0.35 * collapseT);
    this.setBoneCharRotation('BackLegL', 0.38 * collapseT, 0, 0.28 * collapseT);
    this.setBoneCharRotation('BackLegR', 0.44 * collapseT, 0, -0.28 * collapseT);
  }

  /**
   * Evaluates Skald-Vyr's 3 Terry Pratchett deadpan comedic idle routines on top of
   * the base imperious wyrm `idle` pose, syncing zero-alloc `SkaldVyrRigCue` triggers.
   */
  private applyIdleFidgetPose(fidget: SkaldVyrIdleFidgetId, t: number): void {
    if (fidget === 'regal_frost_sneeze') {
      // (a) The Regal Frost-Sneeze (4.4s):
      // Inhales grandly -> suppresses a tiny sneeze that freezes a miniature stalactite off its
      // own snout -> freezes in cross-eyed disbelief -> shakes head in offended wyrm dignity.
      const inhaleW = bell(t, 0.0, 0.72, 1.3, 1.55);
      const suppressJolt = bell(t, 1.38, 1.48, 1.62, 1.82);
      const stareW = bell(t, 1.68, 1.95, 2.75, 3.05);
      const shakeW = bell(t, 2.95, 3.15, 3.72, 3.98);
      const dignityW = bell(t, 3.82, 4.05, 4.25, 4.4);

      // Miniature snout stalactite appears at the suppressed sneeze (1.52s) until shaken off (3.45s)
      this.rigCue.snoutStalactiteVisible = t >= 1.52 && t <= 3.45;
      this.rigCue.breathVaporBurst = Math.max(
        bell(t, 1.4, 1.52, 1.68, 1.95) * 0.72,
        shakeW * 0.55
      );
      this.rigCue.wingDowndraftBurst = shakeW * 0.35;
      this.rigCue.frostChargeGlow = inhaleW * 0.45;

      if (inhaleW > 0) {
        this.addHipsHeightOffset(0.1 * inhaleW);
        this.blendBoneCharRotation('Chest', -0.18, 0, 0, inhaleW);
        this.blendBoneCharRotation('Neck1', -0.26, 0, 0, inhaleW);
        this.blendBoneCharRotation('Neck2', -0.2, 0, 0, inhaleW);
        this.blendBoneCharRotation('Head', -0.3, 0, 0, inhaleW);
        this.blendBoneCharRotation('Jaw', 0.24, 0, 0, inhaleW);
        this.blendBoneCharRotation('WingL_Base', 0, 0.28, 0.42, inhaleW);
        this.blendBoneCharRotation('WingR_Base', 0, -0.28, -0.42, inhaleW);
      }

      if (suppressJolt > 0) {
        // Tiny compressed "pff!" sneeze recoil
        this.addHipsHeightOffset(-0.08 * suppressJolt);
        this.blendBoneCharRotation('Chest', 0.14, 0, 0, suppressJolt);
        this.blendBoneCharRotation('Neck1', 0.24, 0, 0, suppressJolt);
        this.blendBoneCharRotation('Head', 0.22, 0, 0, suppressJolt);
        this.blendBoneCharRotation('Jaw', -0.02, 0, 0, suppressJolt);
      }

      if (stareW > 0) {
        // Deadpan stare downward at the tiny stalactite frozen onto its own snout
        this.blendBoneCharRotation('Neck1', 0.08, 0.06, 0, stareW);
        this.blendBoneCharRotation('Neck2', 0.16, -0.04, 0, stareW);
        this.blendBoneCharRotation('Head', 0.36, 0.04, 0.14, stareW);
        this.blendBoneCharRotation('Jaw', 0.14, 0, 0, stareW);
      }

      if (shakeW > 0) {
        const whip = Math.sin(t * 48.0);
        this.blendBoneCharRotation('Neck1', -0.04, whip * 0.22, 0, shakeW);
        this.blendBoneCharRotation('Neck2', -0.06, whip * 0.28, whip * 0.14, shakeW);
        this.blendBoneCharRotation('Head', -0.04, whip * 0.42, whip * 0.28, shakeW);
        this.blendBoneCharRotation('Jaw', 0.05, 0, 0, shakeW);
      }

      if (dignityW > 0) {
        // Imperious chin-up recovery pretending nothing happened
        this.blendBoneCharRotation('Neck1', -0.14, 0, 0, dignityW);
        this.blendBoneCharRotation('Head', -0.2, 0, 0, dignityW);
      }
      return;
    }

    if (fidget === 'wing_preen') {
      // (b) The Wing-Preen (Stuck Feather/Icicle) (4.8s):
      // Extends one great wing (left), notices an icicle dangling from wingtip, turns head to snap
      // at it, misses slightly, and folds the wing smoothly back as if merely inspecting the horizon.
      const extendW = bell(t, 0.0, 0.68, 3.35, 4.15);
      const noticeW = bell(t, 0.85, 1.2, 3.05, 3.45);
      const snap1W = bell(t, 1.55, 1.72, 1.88, 2.15);
      const missPauseW = bell(t, 2.05, 2.25, 2.75, 3.05);
      const horizonW = bell(t, 3.35, 3.75, 4.35, 4.8);

      this.rigCue.wingIcicleVisible = t >= 0.45 && t <= 3.55;
      this.rigCue.wingDowndraftBurst = Math.max(bell(t, 0.2, 0.55, 0.95, 1.35) * 0.48, snap1W * 0.32);
      this.rigCue.wingSide = 'left';

      if (extendW > 0) {
        // Extend left wing proudly outward & forward within neck reach
        this.blendBoneCharRotation('Chest', 0.04, 0.14, -0.06, extendW);
        this.blendBoneCharRotation('WingL_Base', 0.18, -0.52, 0.58, extendW);
        this.blendBoneCharRotation('WingL_Mid', 0.12, -0.28, 0.22, extendW);
        this.blendBoneCharRotation('WingL_Tip', 0.0, -0.16, 0.14, extendW);
      }

      if (noticeW > 0) {
        // Turn neck & head over left shoulder to eye the dangling icicle
        this.blendBoneCharRotation('Neck1', 0.14, 0.46, 0.12, noticeW);
        this.blendBoneCharRotation('Neck2', 0.22, 0.52, 0.14, noticeW);
        this.blendBoneCharRotation('Head', 0.26, 0.44, 0.18, noticeW);
      }

      if (snap1W > 0) {
        // Quick snap lunge toward WingL_Tip — deliberately offset by yaw so it misses slightly!
        const bite = smoothstep(1.55, 1.72, t);
        const clampShut = smoothstep(1.74, 1.84, t);
        this.blendBoneCharRotation('Neck2', 0.34, 0.66 * bite, 0.16, snap1W);
        this.blendBoneCharRotation('Head', 0.32, 0.62 * bite, 0.12, snap1W);
        this.blendBoneCharRotation('Jaw', 0.52 * (1 - clampShut), 0, 0, snap1W);
      }

      if (missPauseW > 0) {
        // Deadpan pause of offended aristocratic disbelief after snapping empty air
        this.blendBoneCharRotation('Head', 0.18, 0.42, 0.26, missPauseW);
        this.blendBoneCharRotation('Jaw', 0.04, 0, 0, missPauseW);
      }

      if (horizonW > 0) {
        // Folds wing cleanly & sweeps gaze smoothly across the far horizon as if intentional
        const pan = Math.sin((t - 3.35) * 2.2) * 0.28;
        this.blendBoneCharRotation('Neck1', -0.08, -0.15 + pan * 0.5, 0, horizonW);
        this.blendBoneCharRotation('Neck2', -0.08, -0.18 + pan * 0.6, 0, horizonW);
        this.blendBoneCharRotation('Head', -0.16, -0.2 + pan, 0, horizonW);
      }
      return;
    }

    // (c) The Hoard Inventory (4.6s):
    // Lowers head to inspect the Crucible floor like an unimpressed appraiser, scans left-right,
    // sighs a heavy frosty puff, and rises back to full imperious wyrm height.
    const stoopW = bell(t, 0.0, 0.85, 3.1, 3.9);
    const scanSweep = Math.sin(clamp01((t - 0.85) / 1.9) * Math.PI * 2.0) * 0.34;
    const sighBurst = bell(t, 2.25, 2.55, 3.05, 3.45);
    const riseW = bell(t, 3.55, 4.0, 4.35, 4.6);

    this.rigCue.breathVaporBurst = sighBurst * 0.95;
    this.rigCue.hoarfrostIntensity = 0.42 + sighBurst * 0.24;

    if (stoopW > 0) {
      this.addHipsHeightOffset(-0.24 * stoopW);
      this.blendBoneCharRotation('Hips', 0.12, 0, 0, stoopW);
      this.blendBoneCharRotation('Spine', 0.26, scanSweep * 0.18, 0, stoopW);
      this.blendBoneCharRotation('Chest', 0.3, scanSweep * 0.24, 0, stoopW);
      this.blendBoneCharRotation('Neck1', 0.42, scanSweep * 0.38, 0, stoopW);
      this.blendBoneCharRotation('Neck2', 0.44, scanSweep * 0.48, 0, stoopW);
      this.blendBoneCharRotation('Head', 0.34 + sighBurst * 0.1, scanSweep * 0.55, 0.08 * Math.sign(scanSweep || 1), stoopW);
      this.blendBoneCharRotation('Jaw', 0.06 + sighBurst * 0.24, 0, 0, stoopW);
      // Wings tuck neatly overhead while appraiser tail twitches unimpressed
      this.blendBoneCharRotation('WingL_Base', 0.08, 0.34, 0.26, stoopW);
      this.blendBoneCharRotation('WingR_Base', 0.08, -0.34, -0.26, stoopW);
      this.blendBoneCharRotation('Tail1', 0.14, Math.sin(t * 4.2) * 0.22, 0, stoopW);
      this.blendBoneCharRotation('Tail2', 0.18, Math.cos(t * 4.2) * 0.28, 0, stoopW);
    }

    if (riseW > 0) {
      this.addHipsHeightOffset(0.08 * riseW);
      this.blendBoneCharRotation('Chest', -0.08, 0, 0, riseW);
      this.blendBoneCharRotation('Neck1', -0.14, 0, 0, riseW);
      this.blendBoneCharRotation('Head', -0.16, 0, 0, riseW);
    }
  }
}
