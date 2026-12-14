import * as THREE from 'three';
import { EnemyState, GroundTelegraphState } from '../../../shared/protocol';
import { RigAnimationMode } from './AssetManager';
import {
  BrinemantleBoneMap,
  BrinemantleInstanceBundle,
  BrinemantleRig,
  BrinemantleRigCue,
} from './BrinemantleRig';
import { DirectionalLocomotionState, LocomotionDirection } from './LocomotionBlender';

export type BrinemantleAnimState =
  | 'spawn_rise'
  | 'idle'
  | 'walk_lumber'
  | 'attack_scepter_cleave'
  | 'cast_tidal_court'
  | 'cast_undertow'
  | 'hit'
  | 'die';

export type BrinemantleIdleFidgetId =
  | 'soggy_crown_drain'
  | 'barnacle_inspection'
  | 'damp_decree';

export const BRINEMANTLE_IDLE_FIDGET_ORDER: readonly BrinemantleIdleFidgetId[] = [
  'soggy_crown_drain',
  'barnacle_inspection',
  'damp_decree',
];

export const BRINEMANTLE_IDLE_FIDGET_DURATIONS: Record<BrinemantleIdleFidgetId, number> = {
  soggy_crown_drain: 4.6,
  barnacle_inspection: 4.4,
  damp_decree: 4.8,
};

const GAMEPLAY_FIDGET_DELAYS = [4.2, 5.0, 4.6];
const PREVIEW_FIDGET_DELAYS = [1.8, 2.4, 2.2];

export const BRINEMANTLE_CROSSFADE_DURATION = 0.15;

export const BRINEMANTLE_CLIP_MATCHERS: Record<BrinemantleAnimState, string[]> = {
  spawn_rise: ['spawn', 'rise', 'emerge'],
  idle: ['idle', 'stand', 'breath'],
  walk_lumber: ['walk', 'lumber', 'stride', 'run'],
  attack_scepter_cleave: ['cleave', 'scepter', 'attack', 'slash'],
  cast_tidal_court: ['tidal', 'court', 'edict', 'cast'],
  cast_undertow: ['undertow', 'grasp', 'kelp', 'summon'],
  hit: ['hit', 'stagger', 'flinch', 'hurt'],
  die: ['die', 'death', 'collapse'],
};

export const BRINEMANTLE_FIDGET_CLIP_MATCHERS: Record<BrinemantleIdleFidgetId, string[]> = {
  soggy_crown_drain: ['idle_fidget_crown_drain', 'crown_drain', 'soggy_crown'],
  barnacle_inspection: ['idle_fidget_barnacle', 'barnacle_inspection'],
  damp_decree: ['idle_fidget_damp_decree', 'damp_decree'],
};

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

export interface BrinemantleSyncInput {
  animState?: BrinemantleAnimState | 'dead';
  enemyState?: EnemyState['state'];
  telegraphKind?: GroundTelegraphState['kind'];
  vx: number;
  vz: number;
  hp: number;
  aimAngle?: number;
  windupProgress?: number;
  flinch?: number;
}

interface BoneRestRecord {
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

/**
 * 8-state hybrid clip-ready + 23-bone procedural animation controller for
 * Emperor Brinemantle the Sodden (height 4.50, facing +Z):
 * - States: `spawn_rise`, `idle`, `walk_lumber`, `attack_scepter_cleave`,
 *   `cast_tidal_court`, `cast_undertow`, `hit`, `die`
 * - Zero raw bind-pose on spawn: enters waterlogged imperial `idle` immediately
 * - Smooth 0.15s quaternion slerp crossfading + zero per-frame heap allocations
 * - 3-phase anticipation / release / follow-through attack & cast curves
 * - 3 Terry Pratchett deadpan comedic idle routines that cancel immediately on combat/movement
 */
export class BrinemantleAnimationController {
  public readonly mode: RigAnimationMode;
  public readonly boneCount: number;
  public readonly rig: BrinemantleRig;

  private readonly bundle: BrinemantleInstanceBundle;
  private readonly mixer: THREE.AnimationMixer | null;
  private readonly clipActions: Map<BrinemantleAnimState, THREE.AnimationAction> = new Map();
  private readonly fidgetClipActions: Map<BrinemantleIdleFidgetId, THREE.AnimationAction> = new Map();
  private readonly boneRecords: Map<keyof BrinemantleBoneMap, BoneRestRecord> = new Map();
  private readonly allBoneRecords: BoneRestRecord[] = [];

  private currentState: BrinemantleAnimState = 'idle';
  private stateElapsed = 0;
  private totalElapsed = 0;
  private transitionElapsed = BRINEMANTLE_CROSSFADE_DURATION;
  private transitionStartHipsY = 0;
  private activeMixerState: BrinemantleAnimState | null = null;
  private readonly locomotion = new DirectionalLocomotionState();

  // Terry Pratchett deadpan comedic idle scheduler state
  private previewMode = false;
  private idleStillnessTime = 0;
  private nextFidgetIndex = 0;
  private nextFidgetDelay = GAMEPLAY_FIDGET_DELAYS[0];
  private activeIdleFidget: BrinemantleIdleFidgetId | null = null;
  private idleFidgetElapsed = 0;
  private completedIdleFidgetCount = 0;

  // Pre-allocated scratch math & VFX cue (strictly zero per-frame allocations)
  private readonly _qStep = new THREE.Quaternion();
  private readonly _qTarget = new THREE.Quaternion();
  private readonly rigCue: BrinemantleRigCue = {
    crownDripBurst: 0,
    sporeBurst: 0,
    kelpPulseBoost: 0,
    wetnessBoost: 0,
    tidalAuraIntensity: 0,
    handOrigin: 'both',
  };

  constructor(bundle: BrinemantleInstanceBundle, rig: BrinemantleRig) {
    if (!bundle.isRigged || bundle.boneCount === 0) {
      throw new Error(
        '[BrinemantleAnimationController] Cannot initialize without a rigged skeleton (boneCount === 0).'
      );
    }

    this.bundle = bundle;
    this.rig = rig;
    this.boneCount = bundle.boneCount;
    this.mode = bundle.animationMode;

    // 1. Capture exact bind-pose quaternions & character-space local axes for all 23 bones
    bundle.modelRoot.updateMatrixWorld(true);
    const rootWorldQuat = new THREE.Quaternion();
    bundle.modelRoot.getWorldQuaternion(rootWorldQuat);
    const invRootWorldQuat = rootWorldQuat.clone().invert();

    const boneWorldQuat = new THREE.Quaternion();
    const invBoneCharQuat = new THREE.Quaternion();
    const seenBones = new Set<THREE.Bone>();

    const registerBone = (bone: THREE.Bone): BoneRestRecord => {
      bone.getWorldQuaternion(boneWorldQuat);
      invBoneCharQuat.copy(invRootWorldQuat).multiply(boneWorldQuat).invert();

      const rec: BoneRestRecord = {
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

    (Object.keys(bundle.bones) as (keyof BrinemantleBoneMap)[]).forEach((key) => {
      const b = bundle.bones[key];
      if (b) {
        const rec = registerBone(b);
        this.boneRecords.set(key, rec);
      }
    });

    for (const b of bundle.allBones) {
      if (!seenBones.has(b)) {
        registerBone(b);
      }
    }

    const hipsRec = this.boneRecords.get('hips');
    this.transitionStartHipsY = hipsRec ? hipsRec.restPos.y : 1.89;

    // 2. Bind embedded clips if present
    if (bundle.animations && bundle.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(bundle.modelRoot);
      this.bindEmbeddedClips(bundle.animations);
    } else {
      this.mixer = null;
    }

    // 3. Apply immediate imperial sodden `idle` pose on frame 0
    this.applyImmediateIdlePose();
  }

  private bindEmbeddedClips(clips: THREE.AnimationClip[]): void {
    if (!this.mixer) return;
    (Object.keys(BRINEMANTLE_CLIP_MATCHERS) as BrinemantleAnimState[]).forEach((state) => {
      const patterns = BRINEMANTLE_CLIP_MATCHERS[state];
      const match = clips.find((clip) => {
        const lower = (clip.name || '').toLowerCase();
        if (state === 'idle' && lower.includes('fidget')) return false;
        return patterns.some((p) => lower.includes(p));
      });
      if (match && this.mixer) {
        const action = this.mixer.clipAction(match);
        if (state !== 'idle' && state !== 'walk_lumber') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = state === 'die';
        }
        this.clipActions.set(state, action);
      }
    });

    (Object.keys(BRINEMANTLE_FIDGET_CLIP_MATCHERS) as BrinemantleIdleFidgetId[]).forEach(
      (fidgetId) => {
        const patterns = BRINEMANTLE_FIDGET_CLIP_MATCHERS[fidgetId];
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
      }
    );
  }

  private applyImmediateIdlePose(): void {
    this.currentState = 'idle';
    this.stateElapsed = 0;
    this.transitionElapsed = BRINEMANTLE_CROSSFADE_DURATION;
    this.evaluateProceduralPose('idle', 0, 0);
    this.bundle.root.updateMatrixWorld(true);
    this.rig.updateEffects(0, 0, false, this.rigCue);
  }

  public getState(): BrinemantleAnimState {
    return this.currentState;
  }

  public getStateElapsed(): number {
    return this.stateElapsed;
  }

  public getTransitionProgress(): number {
    return Math.min(1, this.transitionElapsed / BRINEMANTLE_CROSSFADE_DURATION);
  }

  public getLocomotionDirection(): LocomotionDirection {
    return this.locomotion.direction;
  }

  public getActiveIdleFidget(): BrinemantleIdleFidgetId | null {
    return this.activeIdleFidget;
  }

  public getIdleFidgetProgress(): number {
    if (!this.activeIdleFidget) return 0;
    const dur = BRINEMANTLE_IDLE_FIDGET_DURATIONS[this.activeIdleFidget];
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
    this.rigCue.crownDripBurst = 0;
    this.rigCue.sporeBurst = 0;
    this.rigCue.kelpPulseBoost = 0;
    this.rigCue.wetnessBoost = 0;
    this.rigCue.tidalAuraIntensity = 0;
    this.rigCue.handOrigin = 'both';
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
      const duration = BRINEMANTLE_IDLE_FIDGET_DURATIONS[this.activeIdleFidget];
      if (this.idleFidgetElapsed >= duration) {
        this.activeIdleFidget = null;
        this.idleFidgetElapsed = 0;
        this.idleStillnessTime = 0;
        this.completedIdleFidgetCount++;
        this.nextFidgetIndex = (this.nextFidgetIndex + 1) % BRINEMANTLE_IDLE_FIDGET_ORDER.length;
        const table = this.previewMode ? PREVIEW_FIDGET_DELAYS : GAMEPLAY_FIDGET_DELAYS;
        this.nextFidgetDelay = table[this.nextFidgetIndex % table.length];
      }
      return;
    }

    this.idleStillnessTime += dt;
    if (this.idleStillnessTime >= this.nextFidgetDelay) {
      this.activeIdleFidget = BRINEMANTLE_IDLE_FIDGET_ORDER[this.nextFidgetIndex];
      this.idleFidgetElapsed = 0;
      this.idleStillnessTime = 0;
    }
  }

  private snapshotBonesForCrossfade(): void {
    for (let i = 0; i < this.allBoneRecords.length; i++) {
      const rec = this.allBoneRecords[i];
      rec.transitionStartQuat.copy(rec.bone.quaternion);
    }
    const hipsRec = this.boneRecords.get('hips');
    if (hipsRec) {
      this.transitionStartHipsY = hipsRec.bone.position.y;
    }
    this.transitionElapsed = 0;
  }

  /**
   * Maps server boss snapshot / sync input to one of Brinemantle's 8 states.
   */
  public static resolveStateFromInput(input: BrinemantleSyncInput): BrinemantleAnimState {
    if (input.hp <= 0 || input.animState === 'die' || input.animState === 'dead') {
      return 'die';
    }
    if (input.animState === 'spawn_rise' || input.enemyState === 'spawning') {
      return 'spawn_rise';
    }
    if (input.animState === 'hit' || (input.flinch ?? 0) > 0.15) {
      return 'hit';
    }
    if (input.animState === 'cast_undertow' || input.telegraphKind === 'drowned_grasp') {
      return 'cast_undertow';
    }
    if (
      input.animState === 'cast_tidal_court' ||
      input.telegraphKind === 'tidal_edict' ||
      input.telegraphKind === 'gilded_tithe'
    ) {
      return 'cast_tidal_court';
    }
    if (
      input.animState === 'attack_scepter_cleave' ||
      input.enemyState === 'attack' ||
      (input.windupProgress ?? 0) > 0.02
    ) {
      return 'attack_scepter_cleave';
    }
    const speed = Math.hypot(input.vx, input.vz);
    if (
      input.animState === 'walk_lumber' ||
      input.enemyState === 'chase' ||
      input.enemyState === 'patrol' ||
      input.enemyState === 'return' ||
      speed > 0.1
    ) {
      return 'walk_lumber';
    }
    return 'idle';
  }

  public transitionTo(nextState: BrinemantleAnimState): void {
    if (nextState === this.currentState) return;

    const prevState = this.currentState;
    this.snapshotBonesForCrossfade();

    if (prevState === 'idle' && nextState !== 'idle') {
      this.cancelIdleFidget();
    }

    if (this.activeMixerState && this.mixer) {
      const prevAction = this.clipActions.get(this.activeMixerState);
      if (prevAction) {
        if (this.mode === 'clip-based' && this.clipActions.has(nextState)) {
          const nextAction = this.clipActions.get(nextState)!;
          nextAction.reset().play();
          prevAction.crossFadeTo(nextAction, BRINEMANTLE_CROSSFADE_DURATION, false);
          this.activeMixerState = nextState;
        } else {
          prevAction.stop();
          this.activeMixerState = null;
        }
      }
    }

    const nextAction = this.clipActions.get(nextState);
    if (nextAction && this.mixer && (this.mode === 'clip-based' || nextState === 'walk_lumber')) {
      nextAction.reset().setEffectiveWeight(1).play();
      this.activeMixerState = nextState;
    }

    this.currentState = nextState;
    this.stateElapsed = 0;
    this.transitionElapsed = 0;

    // Restore upright hip baseline if rising from death
    if (prevState === 'die' && nextState !== 'die') {
      const hipsRec = this.boneRecords.get('hips');
      if (hipsRec) {
        hipsRec.bone.position.copy(hipsRec.restPos);
        this.transitionStartHipsY = hipsRec.restPos.y;
      }
    }
  }

  public update(dt: number, input: BrinemantleSyncInput): void {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.totalElapsed += safeDt;

    const targetState = BrinemantleAnimationController.resolveStateFromInput(input);
    if (targetState !== this.currentState) {
      this.transitionTo(targetState);
    }

    this.locomotion.update(
      safeDt,
      input.vx,
      input.vz,
      input.aimAngle ?? 0,
      this.currentState === 'walk_lumber'
    );

    this.stateElapsed += safeDt;
    this.transitionElapsed = Math.min(
      BRINEMANTLE_CROSSFADE_DURATION,
      this.transitionElapsed + safeDt
    );

    const isDead = this.currentState === 'die';
    this.resetRigCue();
    this.updateIdleFidgetScheduler(safeDt);

    if (this.mode === 'clip-based' && this.mixer && this.activeMixerState === this.currentState) {
      this.mixer.update(safeDt);
    } else if (
      this.mode !== 'clip-based' &&
      this.mixer &&
      this.activeMixerState === 'walk_lumber' &&
      this.currentState === 'walk_lumber' &&
      this.locomotion.isPureForward() &&
      this.clipActions.has('walk_lumber')
    ) {
      this.mixer.update(safeDt * 0.92);
      this.applyCrossfadeBlend();
    } else {
      this.evaluateProceduralPose(this.currentState, this.stateElapsed, this.totalElapsed);
      this.applyCrossfadeBlend();
    }

    let castIntensity = 0.0;
    if (this.currentState === 'attack_scepter_cleave') {
      castIntensity = this.stateElapsed < 0.38 ? 0.45 : Math.max(0.2, 1.0 - (this.stateElapsed - 0.38) * 1.4);
    } else if (this.currentState === 'cast_tidal_court') {
      castIntensity = this.stateElapsed < 0.42 ? 0.72 : 1.0;
    } else if (this.currentState === 'cast_undertow') {
      castIntensity = this.stateElapsed < 0.36 ? 0.68 : 1.0;
    } else if (this.currentState === 'spawn_rise') {
      castIntensity = 0.75 * (1 - smoothstep(0.9, 1.4, this.stateElapsed));
    }

    this.bundle.root.updateMatrixWorld(true);
    this.rig.updateEffects(safeDt, castIntensity, isDead, this.rigCue);
  }

  private applyCrossfadeBlend(): void {
    if (this.transitionElapsed >= BRINEMANTLE_CROSSFADE_DURATION) return;

    const rawT = this.transitionElapsed / BRINEMANTLE_CROSSFADE_DURATION;
    const t = rawT * rawT * (3 - 2 * rawT);

    for (let i = 0; i < this.allBoneRecords.length; i++) {
      const rec = this.allBoneRecords[i];
      this._qTarget.copy(rec.bone.quaternion);
      rec.bone.quaternion.copy(rec.transitionStartQuat).slerp(this._qTarget, t);
    }

    const hipsRec = this.boneRecords.get('hips');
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
    const hipsRec = this.boneRecords.get('hips');
    if (hipsRec) {
      hipsRec.bone.position.copy(hipsRec.restPos);
    }
  }

  private setBoneCharRotation(
    key: keyof BrinemantleBoneMap,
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

  private blendBoneCharRotation(
    key: keyof BrinemantleBoneMap,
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
    const hipsRec = this.boneRecords.get('hips');
    if (!hipsRec) return;
    hipsRec.bone.position.y = hipsRec.restPos.y + deltaY;
  }

  private addHipsHeightOffset(deltaY: number): void {
    const hipsRec = this.boneRecords.get('hips');
    if (!hipsRec) return;
    hipsRec.bone.position.y += deltaY;
  }

  private evaluateProceduralPose(
    state: BrinemantleAnimState,
    stateTime: number,
    totalTime: number
  ): void {
    this.resetAllBonesToRest();

    if (state === 'spawn_rise') {
      // Rises majestically from the sunken Crucible sarcophagus, shedding silt & seawater
      const rise = easeOutCubic(stateTime / 1.2);
      const siltShake = bell(stateTime, 0.55, 0.8, 1.05, 1.35);
      const decreeFlare = bell(stateTime, 0.75, 0.98, 1.18, 1.45);

      this.rigCue.crownDripBurst = 0.95 * (1 - smoothstep(0.95, 1.45, stateTime));
      this.rigCue.sporeBurst = Math.max(0.4, siltShake * 0.95);
      this.rigCue.tidalAuraIntensity = 0.85 * (1 - smoothstep(1.0, 1.5, stateTime));
      this.rigCue.kelpPulseBoost = 0.82 * rise;

      this.setHipsHeightOffset(-1.45 * (1 - rise));
      this.setBoneCharRotation('hips', 0.34 * (1 - rise), 0, 0);
      this.setBoneCharRotation('spine', 0.42 * (1 - rise) - 0.14 * decreeFlare, 0, 0);
      this.setBoneCharRotation('spine1', 0.25 * (1 - rise), 0, 0);
      this.setBoneCharRotation('spine2', 0.22 * (1 - rise) - 0.1 * decreeFlare, 0, 0);
      this.setBoneCharRotation('head', 0.35 * (1 - rise) - 0.18 * decreeFlare, 0, Math.sin(stateTime * 14) * 0.05 * siltShake);
      this.setBoneCharRotation('jaw', 0.38 * decreeFlare, 0, 0);

      // Arms push upward out of silt then sweep wide in imperial declaration
      this.setBoneCharRotation('leftShoulder', 0, 0, 0.12 * rise);
      this.setBoneCharRotation('rightShoulder', 0, 0, -0.12 * rise);
      this.setBoneCharRotation('leftArm', -0.95 + 0.55 * rise - 0.65 * decreeFlare, 0.18, 0.32 * decreeFlare + 0.12);
      this.setBoneCharRotation('leftForeArm', -0.65 + 0.25 * rise, 0.12, 0);
      this.setBoneCharRotation('rightArm', -0.95 + 0.55 * rise - 0.85 * decreeFlare, -0.18, -0.32 * decreeFlare - 0.12);
      this.setBoneCharRotation('rightForeArm', -0.65 + 0.25 * rise, -0.12, 0);

      this.setBoneCharRotation('leftUpLeg', -0.75 * (1 - rise) - 0.08, 0.05, 0.04);
      this.setBoneCharRotation('leftLeg', 1.15 * (1 - rise) + 0.12, 0, 0);
      this.setBoneCharRotation('rightUpLeg', -0.75 * (1 - rise) - 0.08, -0.05, -0.04);
      this.setBoneCharRotation('rightLeg', 1.15 * (1 - rise) + 0.12, 0, 0);
      this.setBoneCharRotation('cape', 0.48 * decreeFlare + 0.22 * (1 - rise), 0, 0);
      return;
    }

    if (state === 'idle') {
      // Waterlogged undead imperial bearing: slow heavy tidal sway, solemn poise
      const breath = Math.sin(totalTime * 1.45);
      const secondary = Math.sin(totalTime * 1.45 - 0.6);
      const sway = Math.sin(totalTime * 0.68);
      const capeDrift = Math.sin(totalTime * 1.15 - 0.4);

      this.setHipsHeightOffset(-0.025 + breath * 0.018);
      this.setBoneCharRotation('hips', 0.02, 0.06 + sway * 0.03, sway * 0.022);
      this.setBoneCharRotation('spine', 0.05 + breath * 0.02, -0.05 - sway * 0.02, -sway * 0.015);
      this.setBoneCharRotation('spine1', 0.03 + secondary * 0.015, 0, 0);
      this.setBoneCharRotation('spine2', 0.04 + secondary * 0.018, 0, 0);
      this.setBoneCharRotation('neck', -0.03, 0, 0);
      this.setBoneCharRotation('head', -0.05 + secondary * 0.015, Math.sin(totalTime * 0.48) * 0.06, -sway * 0.018);
      this.setBoneCharRotation('jaw', 0.03 + Math.max(0, breath) * 0.045, 0, 0);

      this.setBoneCharRotation('leftShoulder', 0, 0, 0.06 + breath * 0.015);
      this.setBoneCharRotation('rightShoulder', 0, 0, -0.06 - breath * 0.015);

      // Left arm draped regally forward-outward; right scepter arm held with solemn authority
      this.setBoneCharRotation('leftArm', -0.18 + breath * 0.028, 0.08, 0.14);
      this.setBoneCharRotation('leftForeArm', -0.44 + secondary * 0.03, 0.14, 0);
      this.setBoneCharRotation('leftHand', 0.14, 0, 0);

      this.setBoneCharRotation('rightArm', -0.26 - breath * 0.025, -0.1, -0.16);
      this.setBoneCharRotation('rightForeArm', -0.56 - secondary * 0.03, -0.12, 0);
      this.setBoneCharRotation('rightHand', 0.18, 0, 0);

      this.setBoneCharRotation('leftUpLeg', -0.05, 0.06, 0.04);
      this.setBoneCharRotation('leftLeg', 0.08, 0, 0);
      this.setBoneCharRotation('rightUpLeg', -0.04, -0.06, -0.04);
      this.setBoneCharRotation('rightLeg', 0.07, 0, 0);

      // Heavy sodden cape hangs weightily with slow underwater-like inertia
      this.setBoneCharRotation('cape', 0.08 + breath * 0.03, sway * 0.04, capeDrift * 0.03);

      if (this.activeIdleFidget) {
        this.applyIdleFidgetPose(this.activeIdleFidget, this.idleFidgetElapsed);
      }
      return;
    }

    if (state === 'walk_lumber') {
      // Heavy waterlogged imperial lumbering gait with 8-way support & lagging wet cape
      const p = this.locomotion.stridePhase * 0.72;
      const swing = Math.sin(p);
      const cosP = Math.cos(p);
      const stomp = Math.abs(cosP);
      const f = this.locomotion.forward;
      const r = this.locomotion.right;
      const absR = Math.abs(r);

      const lowerYaw = this.locomotion.hipYaw * 0.75;
      const upperCounterYaw = -lowerYaw * 0.72;
      const strideSign = f < -0.25 ? -1 : 1;
      const strideAmp = (0.38 + 0.12 * Math.abs(f)) * strideSign;
      const lateralStep = r * 0.18 * swing;

      // Subtle droplet shake-off on heavy footfalls
      this.rigCue.crownDripBurst = Math.max(0, 1 - stomp * 1.8) * 0.35;
      this.rigCue.wetnessBoost = 0.25;

      this.setHipsHeightOffset(-0.08 + stomp * 0.085);
      this.setBoneCharRotation('hips', 0.07 + this.locomotion.leanPitch * 0.25, lowerYaw + swing * 0.1, -r * 0.06 + swing * 0.07);
      this.setBoneCharRotation('spine', 0.11 + this.locomotion.leanPitch * 0.45, upperCounterYaw * 0.6 - swing * 0.09, r * 0.04 - swing * 0.05);
      this.setBoneCharRotation('spine1', 0.05, upperCounterYaw * 0.25 - swing * 0.04, 0);
      this.setBoneCharRotation('spine2', 0.06, -swing * 0.05, 0);
      this.setBoneCharRotation('neck', -0.05, 0, 0);
      this.setBoneCharRotation('head', -0.1 - stomp * 0.03, -swing * 0.04, -swing * 0.025);
      this.setBoneCharRotation('jaw', 0.06 + (1 - stomp) * 0.05, 0, 0);

      this.setBoneCharRotation('leftShoulder', 0, -swing * 0.06, 0.08 + Math.max(0, swing) * 0.04);
      this.setBoneCharRotation('rightShoulder', 0, swing * 0.06, -0.08 - Math.max(0, -swing) * 0.04);

      this.setBoneCharRotation('leftArm', -0.2 + swing * 0.32, 0.08, 0.16);
      this.setBoneCharRotation('leftForeArm', -0.48 - Math.max(0, swing) * 0.16, 0.12, 0);
      this.setBoneCharRotation('leftHand', 0.12, 0, 0);

      this.setBoneCharRotation('rightArm', -0.28 - swing * 0.24, -0.1, -0.18);
      this.setBoneCharRotation('rightForeArm', -0.58 - Math.max(0, -swing) * 0.14, -0.1, 0);
      this.setBoneCharRotation('rightHand', 0.16, 0, 0);

      this.setBoneCharRotation('leftUpLeg', -swing * strideAmp - 0.06, 0.05, 0.05 + lateralStep + absR * 0.04);
      this.setBoneCharRotation('leftLeg', Math.max(0.08, swing * 0.48 * strideSign + 0.18), 0, 0);
      this.setBoneCharRotation('leftFoot', -swing * 0.2 * strideSign, 0, 0);

      this.setBoneCharRotation('rightUpLeg', swing * strideAmp - 0.06, -0.05, -0.05 - lateralStep - absR * 0.04);
      this.setBoneCharRotation('rightLeg', Math.max(0.08, -swing * 0.48 * strideSign + 0.18), 0, 0);
      this.setBoneCharRotation('rightFoot', swing * 0.2 * strideSign, 0, 0);

      // Heavy sodden cape trails stride phase
      this.setBoneCharRotation('cape', 0.18 + stomp * 0.08, -swing * 0.14, cosP * 0.06);
      return;
    }

    if (state === 'attack_scepter_cleave') {
      // 3-phase: Anticipation coil (0..0.38s) -> Sweeping Scepter Cleave Release (0.38..0.64s) -> Follow-through (0.64..1.05s)
      const windup = easeInOutSine(stateTime / 0.38);
      const release =
        stateTime < 0.38
          ? 0
          : easeOutCubic((stateTime - 0.38) / 0.24);
      const follow = stateTime < 0.64 ? 0 : smoothstep(0.64, 1.05, stateTime);
      const activeArc = release * (1 - follow * 0.72);

      this.rigCue.kelpPulseBoost = Math.max(windup * 0.45, release * (1 - follow));
      this.rigCue.sporeBurst = bell(stateTime, 0.38, 0.46, 0.6, 0.85) * 0.85;
      this.rigCue.wetnessBoost = 0.45 * release;
      this.rigCue.handOrigin = 'right';

      this.setHipsHeightOffset(0.06 * windup * (1 - release) - 0.12 * activeArc);
      this.setBoneCharRotation('hips', 0.06 * activeArc, -0.38 * windup * (1 - release) + 0.56 * activeArc, 0);
      this.setBoneCharRotation('spine', -0.14 * windup * (1 - release) + 0.24 * activeArc, -0.45 * windup * (1 - release) + 0.68 * activeArc, 0.08 * activeArc);
      this.setBoneCharRotation('spine2', -0.08 * windup * (1 - release) + 0.16 * activeArc, -0.25 * windup * (1 - release) + 0.36 * activeArc, 0);
      this.setBoneCharRotation('head', -0.08, 0.32 * windup * (1 - release) - 0.45 * activeArc, 0);
      this.setBoneCharRotation('jaw', 0.28 * bell(stateTime, 0.3, 0.42, 0.62, 0.85), 0, 0);

      // Right scepter arm: sweeps wide back-high -> brutal across-body cleave -> heavy low follow-through
      this.setBoneCharRotation(
        'rightShoulder',
        0,
        -0.25 * windup * (1 - release) + 0.32 * activeArc,
        -0.22 * windup * (1 - release) - 0.1 * activeArc
      );
      this.setBoneCharRotation(
        'rightArm',
        -1.35 * windup * (1 - release) - 0.92 * activeArc - 0.2,
        -0.55 * windup * (1 - release) + 1.05 * activeArc,
        -0.68 * windup * (1 - release) + 0.35 * activeArc - 0.14
      );
      this.setBoneCharRotation('rightForeArm', -0.45 - 0.25 * windup * (1 - release), -0.15 + 0.35 * activeArc, 0);
      this.setBoneCharRotation('rightHand', -0.2 * windup * (1 - release) + 0.48 * activeArc, 0, 0);

      // Left arm counter-balances
      this.setBoneCharRotation('leftArm', -0.25 + 0.22 * activeArc, 0.14, 0.28 + 0.22 * activeArc);
      this.setBoneCharRotation('leftForeArm', -0.52, 0.12, 0);

      // Lunge forward on cleave release
      this.setBoneCharRotation('leftUpLeg', -0.24 * activeArc - 0.05, 0.06, 0.05);
      this.setBoneCharRotation('leftLeg', 0.32 * activeArc + 0.08, 0, 0);
      this.setBoneCharRotation('rightUpLeg', 0.16 * activeArc - 0.04, -0.06, -0.04);
      this.setBoneCharRotation('rightLeg', 0.14, 0, 0);

      // Cape whips behind the heavy cleave swing
      this.setBoneCharRotation('cape', 0.26 * activeArc + 0.12, 0.42 * windup * (1 - release) - 0.52 * activeArc, 0);
      return;
    }

    if (state === 'cast_tidal_court') {
      // 3-phase: Imperial Gather/Raise (0..0.42s) -> Tidal Edict Decree Slam (0.42..0.75s) -> Reverberating Hold (0.75..1.25s)
      const gather = easeInOutSine(stateTime / 0.42);
      const slam = stateTime < 0.42 ? 0 : easeOutCubic((stateTime - 0.42) / 0.26);
      const settle = stateTime < 0.75 ? 0 : smoothstep(0.75, 1.25, stateTime);
      const decree = slam * (1 - settle * 0.55);

      this.rigCue.tidalAuraIntensity = Math.max(gather * 0.7, 1.0 - settle * 0.6);
      this.rigCue.kelpPulseBoost = Math.max(gather * 0.65, 1.0 - settle * 0.5);
      this.rigCue.crownDripBurst = bell(stateTime, 0.38, 0.48, 0.72, 1.05) * 0.88;
      this.rigCue.sporeBurst = bell(stateTime, 0.42, 0.52, 0.78, 1.1) * 0.95;
      this.rigCue.wetnessBoost = 0.85 * (1 - settle * 0.5);
      this.rigCue.handOrigin = 'both';

      this.setHipsHeightOffset(0.14 * gather * (1 - slam) - 0.16 * decree);
      this.setBoneCharRotation('hips', -0.06 * gather * (1 - slam) + 0.14 * decree, 0, 0);
      this.setBoneCharRotation('spine', -0.22 * gather * (1 - slam) + 0.34 * decree, 0, 0);
      this.setBoneCharRotation('spine2', -0.14 * gather * (1 - slam) + 0.18 * decree, 0, 0);
      this.setBoneCharRotation('head', -0.26 * gather * (1 - slam) + 0.12 * decree, 0, 0);
      this.setBoneCharRotation('jaw', 0.42 * bell(stateTime, 0.12, 0.35, 0.72, 1.05), 0, 0);

      this.setBoneCharRotation('leftShoulder', 0, 0, 0.2 * gather * (1 - slam) + 0.08 * decree);
      this.setBoneCharRotation('rightShoulder', 0, 0, -0.2 * gather * (1 - slam) - 0.08 * decree);

      // Both arms sweep high overhead then slam downward-outward to summon Tidal Edict
      const armPitch = -2.15 * gather * (1 - slam) - 0.68 * decree - 0.22;
      const armSpread = 0.46 * gather * (1 - slam) + 0.38 * decree + 0.12;
      this.setBoneCharRotation('leftArm', armPitch, 0.24 * decree, armSpread);
      this.setBoneCharRotation('leftForeArm', -0.35 - 0.25 * gather * (1 - slam), 0.15, 0);
      this.setBoneCharRotation('leftHand', 0.48 * decree, 0, 0);

      this.setBoneCharRotation('rightArm', armPitch, -0.24 * decree, -armSpread);
      this.setBoneCharRotation('rightForeArm', -0.35 - 0.25 * gather * (1 - slam), -0.15, 0);
      this.setBoneCharRotation('rightHand', 0.48 * decree, 0, 0);

      this.setBoneCharRotation('leftUpLeg', -0.26 * decree - 0.06, 0.08, 0.06);
      this.setBoneCharRotation('leftLeg', 0.34 * decree + 0.1, 0, 0);
      this.setBoneCharRotation('rightUpLeg', -0.26 * decree - 0.06, -0.08, -0.06);
      this.setBoneCharRotation('rightLeg', 0.34 * decree + 0.1, 0, 0);

      // Waterlogged cape billows high behind him on the tidal shockwave
      this.setBoneCharRotation('cape', 0.62 * decree + 0.18 * gather, 0, Math.sin(stateTime * 11) * 0.08 * decree);
      return;
    }

    if (state === 'cast_undertow') {
      // 3-phase: Plunge crouch (0..0.36s) -> Haul drowned kelp upward (0.36..0.72s) -> Recoil settle (0.72..1.15s)
      const plunge = easeInOutSine(stateTime / 0.36);
      const haul = stateTime < 0.36 ? 0 : easeOutCubic((stateTime - 0.36) / 0.3);
      const settle = stateTime < 0.72 ? 0 : smoothstep(0.72, 1.15, stateTime);
      const pull = haul * (1 - settle * 0.55);

      this.rigCue.kelpPulseBoost = Math.max(plunge * 0.6, 1.0 - settle * 0.4);
      this.rigCue.sporeBurst = Math.max(0.35 * plunge, pull * 0.95);
      this.rigCue.tidalAuraIntensity = Math.max(0.45 * plunge, pull * 0.85);
      this.rigCue.wetnessBoost = 0.75 * pull;
      this.rigCue.handOrigin = 'both';

      this.setHipsHeightOffset(-0.24 * plunge * (1 - haul) + 0.08 * pull);
      this.setBoneCharRotation('hips', 0.22 * plunge * (1 - haul) - 0.12 * pull, -0.18 * pull, 0);
      this.setBoneCharRotation('spine', 0.38 * plunge * (1 - haul) - 0.24 * pull, -0.24 * pull, 0);
      this.setBoneCharRotation('spine2', 0.22 * plunge * (1 - haul) - 0.12 * pull, 0, 0);
      this.setBoneCharRotation('head', 0.14 * plunge * (1 - haul) - 0.22 * pull, 0.18 * pull, 0);
      this.setBoneCharRotation('jaw', 0.32 * pull, 0, 0);

      // Plunge down toward seabed then yank upward asymmetrically
      this.setBoneCharRotation('leftArm', -0.92 * plunge * (1 - haul) - 1.65 * pull - 0.2, 0.22, 0.26 * pull + 0.14);
      this.setBoneCharRotation('leftForeArm', -0.28 - 0.58 * pull, 0.18, 0);
      this.setBoneCharRotation('rightArm', -0.82 * plunge * (1 - haul) - 1.42 * pull - 0.2, -0.22, -0.26 * pull - 0.14);
      this.setBoneCharRotation('rightForeArm', -0.35 - 0.62 * pull, -0.18, 0);

      this.setBoneCharRotation('leftUpLeg', -0.32 * plunge * (1 - haul) - 0.1, 0.08, 0.06);
      this.setBoneCharRotation('leftLeg', 0.45 * plunge * (1 - haul) + 0.14, 0, 0);
      this.setBoneCharRotation('rightUpLeg', -0.28 * plunge * (1 - haul) - 0.08, -0.08, -0.06);
      this.setBoneCharRotation('rightLeg', 0.42 * plunge * (1 - haul) + 0.12, 0, 0);
      this.setBoneCharRotation('cape', 0.34 * pull + 0.14, -0.16 * pull, 0);
      return;
    }

    if (state === 'hit') {
      const recoil =
        stateTime < 0.11
          ? easeOutCubic(stateTime / 0.11)
          : Math.max(0, 1 - easeInOutSine((stateTime - 0.11) / 0.24));
      const glare = smoothstep(0.18, 0.34, stateTime);

      this.rigCue.sporeBurst = 0.45 * recoil;
      this.rigCue.crownDripBurst = 0.4 * recoil;

      this.setHipsHeightOffset(-0.08 * recoil);
      this.setBoneCharRotation('hips', -0.1 * recoil, 0.1 * recoil, 0.06 * recoil);
      this.setBoneCharRotation('spine', -0.24 * recoil + 0.06 * glare, 0.16 * recoil, 0.08 * recoil);
      this.setBoneCharRotation('spine2', -0.12 * recoil, 0.1 * recoil, 0);
      this.setBoneCharRotation('head', -0.22 * recoil - 0.08 * glare, -0.2 * recoil, 0.12 * recoil);
      this.setBoneCharRotation('jaw', 0.22 * recoil, 0, 0);

      this.setBoneCharRotation('leftShoulder', 0, 0, 0.18 * recoil + 0.06);
      this.setBoneCharRotation('rightShoulder', 0, 0, -0.18 * recoil - 0.06);
      this.setBoneCharRotation('leftArm', -0.45 * recoil - 0.18, 0.12, 0.38 * recoil + 0.12);
      this.setBoneCharRotation('rightArm', -0.38 * recoil - 0.22, -0.12, -0.36 * recoil - 0.12);
      this.setBoneCharRotation('cape', 0.36 * recoil + 0.08, 0.14 * recoil, 0);
      return;
    }

    // state === 'die': Two-beat waterlogged collapse clamped on floor
    const buckle = bell(stateTime, 0.0, 0.16, 0.24, 0.45);
    const fallT = smoothstep(0.1, 0.82, stateTime);
    const hipsRec = this.boneRecords.get('hips');
    const restY = hipsRec ? hipsRec.restPos.y : 1.89;

    this.setHipsHeightOffset(-0.14 * buckle - (restY - 0.28) * fallT);
    this.setBoneCharRotation('hips', -1.42 * fallT + 0.1 * buckle, 0.14 * fallT, 0.1 * fallT);
    this.setBoneCharRotation('spine', 0.22 * buckle - 0.16 * fallT, 0, 0);
    this.setBoneCharRotation('spine2', 0.14 * buckle - 0.08 * fallT, 0, 0);
    this.setBoneCharRotation('head', -0.16 * buckle + 0.24 * fallT, 0.28 * fallT, 0);
    this.setBoneCharRotation('jaw', 0.36 * fallT, 0, 0);

    this.setBoneCharRotation('leftArm', -0.58 * buckle - 0.28 * fallT, 0.2 * fallT, 0.52 * fallT + 0.1);
    this.setBoneCharRotation('leftForeArm', -0.48 * buckle - 0.26 * fallT, 0, 0);
    this.setBoneCharRotation('rightArm', -0.48 * buckle - 0.24 * fallT, -0.2 * fallT, -0.52 * fallT - 0.1);
    this.setBoneCharRotation('rightForeArm', -0.42 * buckle - 0.24 * fallT, 0, 0);

    this.setBoneCharRotation('leftUpLeg', -0.26 * buckle + 0.1 * fallT, 0.12 * fallT, 0.14 * fallT);
    this.setBoneCharRotation('leftLeg', 0.44 * buckle + 0.16 * fallT, 0, 0);
    this.setBoneCharRotation('rightUpLeg', -0.22 * buckle + 0.08 * fallT, -0.12 * fallT, -0.14 * fallT);
    this.setBoneCharRotation('rightLeg', 0.38 * buckle + 0.18 * fallT, 0, 0);
    this.setBoneCharRotation('cape', -0.35 * fallT + 0.18 * buckle, 0, 0);
  }

  /**
   * Evaluates Emperor Brinemantle's 3 Terry Pratchett deadpan comedic idle routines:
   * 1. `soggy_crown_drain`: tilts his mossy imperial crown slightly, a cascade of seawater
   *    droplets pours out (`crownAnchor` drip burst), levels it back with supreme solemnity.
   * 2. `barnacle_inspection`: holds up one heavy moss-draped forearm, peers closely at an
   *    imaginary barnacle/kelp strand, flicks it off with royal disdain.
   * 3. `damp_decree`: strikes a sweeping imperial proclamation pose, pauses as his heavy wet
   *    cloak sags his shoulders down, then stiffly hoists his posture back up.
   */
  private applyIdleFidgetPose(fidget: BrinemantleIdleFidgetId, t: number): void {
    if (fidget === 'soggy_crown_drain') {
      // 1. "The Soggy Crown Drain" (4.6s):
      const tiltW = bell(t, 0.0, 0.65, 2.95, 3.65);
      const pourW = bell(t, 0.65, 1.05, 2.55, 3.15);
      const tapOsc = bell(t, 1.95, 2.1, 2.35, 2.55) * Math.sin(t * 28.0) * 0.06;
      const levelRecoverW = bell(t, 3.45, 3.85, 4.25, 4.6);

      this.rigCue.crownDripBurst = pourW;
      this.rigCue.wetnessBoost = pourW * 0.7;

      if (tiltW > 0) {
        // Slowly tilts head & neck sideways so accumulated seawater pours cleanly off crown rim
        this.blendBoneCharRotation('spine2', 0.02, 0.04, 0.08, tiltW);
        this.blendBoneCharRotation('neck', 0.03, 0.04, 0.14, tiltW);
        this.blendBoneCharRotation('head', 0.06, 0.05, 0.38 + tapOsc, tiltW);
        // Tight deadpan jaw while pouring a gallon of sea out of his hat
        this.blendBoneCharRotation('jaw', -0.02, 0, 0, tiltW);
        // Arms remain composedly dignified at sides
        this.blendBoneCharRotation('leftArm', -0.22, 0.08, 0.18, tiltW);
        this.blendBoneCharRotation('rightArm', -0.26, -0.08, -0.18, tiltW);
      }

      if (levelRecoverW > 0) {
        // Levels crown upright with supreme imperial solemnity
        this.blendBoneCharRotation('spine2', -0.02, 0, 0, levelRecoverW);
        this.blendBoneCharRotation('head', -0.09, 0, 0, levelRecoverW);
      }
      return;
    }

    if (fidget === 'barnacle_inspection') {
      // 2. "The Barnacle Inspection" (4.4s):
      const raiseW = bell(t, 0.0, 0.65, 3.35, 3.95);
      const peerW = bell(t, 0.72, 1.12, 2.15, 2.55);
      const flickW = bell(t, 2.35, 2.52, 2.86, 3.15);
      const disdainW = bell(t, 2.9, 3.25, 3.85, 4.35);

      this.rigCue.sporeBurst = flickW * 0.88;
      this.rigCue.crownDripBurst = flickW * 0.35;
      this.rigCue.handOrigin = 'left';

      if (raiseW > 0) {
        // Holds up moss-draped left forearm near face
        this.blendBoneCharRotation('leftShoulder', 0, 0.08, 0.14, raiseW);
        this.blendBoneCharRotation('leftArm', -1.04, 0.32, 0.16, raiseW);
        this.blendBoneCharRotation('leftForeArm', -1.16, 0.28, 0.06, raiseW);
        this.blendBoneCharRotation('leftHand', 0.18, -0.22, 0, raiseW);
      }

      if (peerW > 0) {
        // Peers closely at imaginary barnacle / kelp strand on sleeve
        this.blendBoneCharRotation('spine2', 0.08, 0.12, 0, peerW);
        this.blendBoneCharRotation('head', 0.16, 0.24, -0.08, peerW);
        this.blendBoneCharRotation('jaw', 0.04, 0, 0, peerW);
      }

      if (flickW > 0) {
        // Brisk disdainful wrist/forearm flick to dislodge the offending barnacle
        const snap = Math.sin((t - 2.35) * 16.0);
        this.blendBoneCharRotation('leftForeArm', -0.82 + snap * 0.2, 0.36, -0.18, flickW);
        this.blendBoneCharRotation('leftHand', -0.45 + snap * 0.42, -0.35, -0.28, flickW);
        // Right hand makes tiny fastidious assist flick or stays poised
        this.blendBoneCharRotation('head', 0.04, 0.18, 0, flickW);
      }

      if (disdainW > 0) {
        // Watches it fall off-stage with royal disdain, then lifts chin
        this.blendBoneCharRotation('head', -0.04, 0.22 * (1 - smoothstep(3.5, 4.2, t)), 0, disdainW);
      }
      return;
    }

    // 3. "The Damp Decree" (4.8s):
    // Strikes sweeping imperial proclamation pose -> pauses as heavy wet cloak sags his shoulders down ->
    // stiffly hoists posture back up.
    const proclaimW = bell(t, 0.0, 0.62, 2.95, 3.65);
    const sagW = bell(t, 1.35, 1.85, 2.85, 3.45);
    const hoistW = bell(t, 3.25, 3.65, 4.35, 4.8);

    // Wet cloak sag squeezes out seawater & spores
    this.rigCue.sporeBurst = sagW * 0.72;
    this.rigCue.crownDripBurst = sagW * 0.55;
    this.rigCue.kelpPulseBoost = bell(t, 0.3, 0.7, 1.35, 1.9) * 0.55;
    this.rigCue.handOrigin = 'right';

    if (proclaimW > 0) {
      // Sweeping imperial proclamation: chest puffed, right arm sweeping up & outward, jaw declaiming
      this.addHipsHeightOffset(0.05 * proclaimW * (1 - sagW));
      this.blendBoneCharRotation('spine', -0.12, -0.1, 0, proclaimW);
      this.blendBoneCharRotation('spine2', -0.1, -0.08, 0, proclaimW);
      this.blendBoneCharRotation('head', -0.18, 0.08, 0, proclaimW);
      this.blendBoneCharRotation('jaw', 0.18 * bell(t, 0.45, 0.75, 1.15, 1.5), 0, 0, proclaimW);
      this.blendBoneCharRotation('rightShoulder', 0, 0, -0.14, proclaimW);
      this.blendBoneCharRotation('rightArm', -1.58, -0.26, -0.44, proclaimW);
      this.blendBoneCharRotation('rightForeArm', -0.34, -0.16, 0, proclaimW);
      this.blendBoneCharRotation('leftArm', -0.38, 0.14, 0.26, proclaimW);
      this.blendBoneCharRotation('cape', 0.28, 0, 0, proclaimW);
    }

    if (sagW > 0) {
      // Heavy waterlogged cloak visibly drags shoulders, spine, and hips downward mid-decree
      this.addHipsHeightOffset(-0.14 * sagW);
      this.blendBoneCharRotation('spine', 0.18, 0, 0, sagW);
      this.blendBoneCharRotation('spine1', 0.14, 0, 0, sagW);
      this.blendBoneCharRotation('spine2', 0.16, 0, 0, sagW);
      this.blendBoneCharRotation('leftShoulder', 0.12, 0, -0.18, sagW);
      this.blendBoneCharRotation('rightShoulder', 0.12, 0, 0.18, sagW);
      this.blendBoneCharRotation('rightArm', -0.68, -0.14, -0.2, sagW);
      this.blendBoneCharRotation('head', 0.08, 0, 0, sagW);
      this.blendBoneCharRotation('jaw', -0.02, 0, 0, sagW);
      this.blendBoneCharRotation('cape', -0.18, 0, 0, sagW);
    }

    if (hoistW > 0) {
      // Stiffly hoists posture and shoulders back up with injured imperial dignity
      this.addHipsHeightOffset(0.04 * hoistW);
      this.blendBoneCharRotation('spine', -0.06, 0, 0, hoistW);
      this.blendBoneCharRotation('spine2', -0.05, 0, 0, hoistW);
      this.blendBoneCharRotation('leftShoulder', 0, 0, 0.1, hoistW);
      this.blendBoneCharRotation('rightShoulder', 0, 0, -0.1, hoistW);
      this.blendBoneCharRotation('head', -0.1, 0, 0, hoistW);
    }
  }
}
