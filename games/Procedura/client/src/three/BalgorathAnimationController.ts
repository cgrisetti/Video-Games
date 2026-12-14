import * as THREE from 'three';
import { RigAnimationMode } from './AssetManager';
import {
  BalgorathBoneMap,
  BalgorathInstanceBundle,
  BalgorathRig,
  BalgorathRigCue,
} from './BalgorathRig';

export type BalgorathAnimState =
  | 'spawn_breach'
  | 'idle'
  | 'walk_stomp'
  | 'attack_cleave'
  | 'cast_cinder_lash'
  | 'cast_molten_fissure'
  | 'cast_superheated_nova'
  | 'hit'
  | 'die';

export type BalgorathIdleFidgetId =
  | 'ember_cough'
  | 'soot_brush_off'
  | 'overheated_stretch';

export const BALGORATH_IDLE_FIDGET_ORDER: readonly BalgorathIdleFidgetId[] = [
  'ember_cough',
  'soot_brush_off',
  'overheated_stretch',
];

export const BALGORATH_IDLE_FIDGET_DURATIONS: Record<BalgorathIdleFidgetId, number> = {
  ember_cough: 4.2,
  soot_brush_off: 4.4,
  overheated_stretch: 4.6,
};

const GAMEPLAY_FIDGET_DELAYS = [4.5, 5.2, 4.8];
const PREVIEW_FIDGET_DELAYS = [1.8, 2.2, 2.0];

export const BALGORATH_CROSSFADE_DURATION = 0.15;

export interface BalgorathSyncInput {
  state?: 'idle' | 'chase' | 'attack' | 'stunned' | 'patrol' | 'return' | 'spawning' | string;
  animState?: BalgorathAnimState | string;
  activeAbility?: 'molten_fissure' | 'cinder_lash_pull' | 'superheated_nova' | 'cleave' | string;
  telegraphKind?: string;
  vx?: number;
  vz?: number;
  hp: number;
  aimAngle?: number;
  windupProgress?: number;
  novaRampStacks?: number;
  hitFlash?: boolean;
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

export const BALGORATH_CLIP_MATCHERS: Record<BalgorathAnimState, string[]> = {
  spawn_breach: ['spawn_breach', 'spawn', 'breach', 'emerge'],
  idle: ['idle', 'stand', 'breath'],
  walk_stomp: ['walk_stomp', 'walk', 'stomp', 'run'],
  attack_cleave: ['attack_cleave', 'cleave', 'attack', 'slash'],
  cast_cinder_lash: ['cast_cinder_lash', 'cinder_lash', 'lash', 'whip'],
  cast_molten_fissure: ['cast_molten_fissure', 'molten_fissure', 'fissure', 'slam'],
  cast_superheated_nova: ['cast_superheated_nova', 'superheated_nova', 'nova'],
  hit: ['hit', 'stagger', 'hurt'],
  die: ['die', 'death', 'fall'],
};

export const BALGORATH_FIDGET_CLIP_MATCHERS: Record<BalgorathIdleFidgetId, string[]> = {
  ember_cough: ['idle_fidget_ember_cough', 'ember_cough'],
  soot_brush_off: ['idle_fidget_soot_brush_off', 'soot_brush_off'],
  overheated_stretch: ['idle_fidget_overheated_stretch', 'overheated_stretch'],
};

const VALID_STATES: ReadonlySet<string> = new Set<BalgorathAnimState>([
  'spawn_breach',
  'idle',
  'walk_stomp',
  'attack_cleave',
  'cast_cinder_lash',
  'cast_molten_fissure',
  'cast_superheated_nova',
  'hit',
  'die',
]);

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
 * 9-state skeletal animation controller for Balgorath, the Cinder-Scourge:
 * - Binds all 24 Balrog bones (including `Root`, `Jaw`, `WingL`, `WingR`)
 * - Smooth ~0.15s quaternion slerp crossfade on every transition & fidget cancel
 * - Hybrid clip-ready + zero-alloc procedural bone state machine
 * - 3-phase anticipation / release / follow-through curves for every ability
 * - 3 Terry Pratchett deadpan idles (Ember Cough, Soot Brush-Off, Overheated Stretch)
 */
export class BalgorathAnimationController {
  public readonly mode: RigAnimationMode;
  public readonly boneCount: number;
  public readonly rig: BalgorathRig;

  private readonly bundle: BalgorathInstanceBundle;
  private readonly mixer: THREE.AnimationMixer | null;
  private readonly clipActions: Map<BalgorathAnimState, THREE.AnimationAction> = new Map();
  private readonly fidgetClipActions: Map<BalgorathIdleFidgetId, THREE.AnimationAction> =
    new Map();
  private readonly boneRecords: Map<keyof BalgorathBoneMap, BoneRestRecord> = new Map();
  private readonly allBoneRecords: BoneRestRecord[] = [];

  private currentState: BalgorathAnimState = 'idle';
  private stateElapsed = 0;
  private totalElapsed = 0;
  private transitionElapsed = BALGORATH_CROSSFADE_DURATION;
  private transitionStartHipsY = 0;
  private activeMixerState: BalgorathAnimState | null = null;

  // Terry Pratchett deadpan comedic idle scheduler state
  private previewMode = false;
  private idleStillnessTime = 0;
  private nextFidgetIndex = 0;
  private nextFidgetDelay = GAMEPLAY_FIDGET_DELAYS[0];
  private activeIdleFidget: BalgorathIdleFidgetId | null = null;
  private idleFidgetElapsed = 0;
  private completedIdleFidgetCount = 0;

  // Pre-allocated scratch math & VFX cue objects (strictly zero per-frame allocations)
  private readonly _qStep = new THREE.Quaternion();
  private readonly _qTarget = new THREE.Quaternion();
  private readonly rigCue: BalgorathRigCue = {
    emberBurst: 0,
    ashPuff: 0,
    mouthSparkBurst: 0,
    whipFlare: 0,
    clawHeat: 0,
    furnacePulse: 0,
    castAnticipation: 0,
  };

  constructor(bundle: BalgorathInstanceBundle, rig: BalgorathRig) {
    if (!bundle.isRigged || bundle.boneCount === 0) {
      throw new Error(
        '[BalgorathAnimationController] Cannot initialize without a rigged 24-bone skeleton.'
      );
    }

    this.bundle = bundle;
    this.rig = rig;
    this.boneCount = bundle.boneCount;
    this.mode = bundle.animationMode;

    // 1. Capture exact bind-pose transforms & character-space local axes for all 24 bones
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

    (Object.keys(bundle.bones) as (keyof BalgorathBoneMap)[]).forEach((key) => {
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
    this.transitionStartHipsY = hipsRec ? hipsRec.restPos.y : 2.1;

    // 2. Bind embedded AnimationClips if present
    if (bundle.animations && bundle.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(bundle.modelRoot);
      this.bindEmbeddedClips(bundle.animations);
    } else {
      this.mixer = null;
    }

    // 3. Immediately pose out of raw bind pose on frame 0
    this.applyImmediateIdlePose();
  }

  private bindEmbeddedClips(clips: THREE.AnimationClip[]): void {
    if (!this.mixer) return;

    (Object.keys(BALGORATH_CLIP_MATCHERS) as BalgorathAnimState[]).forEach((state) => {
      const patterns = BALGORATH_CLIP_MATCHERS[state];
      const match = clips.find((clip) => {
        const lower = (clip.name || '').toLowerCase();
        if (state === 'idle' && lower.includes('fidget')) return false;
        return patterns.some((p) => lower.includes(p));
      });
      if (match && this.mixer) {
        const action = this.mixer.clipAction(match);
        if (state !== 'idle' && state !== 'walk_stomp') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = state === 'die';
        }
        this.clipActions.set(state, action);
      }
    });

    (Object.keys(BALGORATH_FIDGET_CLIP_MATCHERS) as BalgorathIdleFidgetId[]).forEach(
      (fidgetId) => {
        const patterns = BALGORATH_FIDGET_CLIP_MATCHERS[fidgetId];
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
    this.transitionElapsed = BALGORATH_CROSSFADE_DURATION;
    this.evaluateProceduralPose('idle', 0, 0, 0);
    this.bundle.root.updateMatrixWorld(true);
    this.rig.updateEffects(0, 0, 0, false, this.rigCue);
  }

  public getState(): BalgorathAnimState {
    return this.currentState;
  }

  public getStateElapsed(): number {
    return this.stateElapsed;
  }

  public getTransitionProgress(): number {
    return Math.min(1, this.transitionElapsed / BALGORATH_CROSSFADE_DURATION);
  }

  public getActiveIdleFidget(): BalgorathIdleFidgetId | null {
    return this.activeIdleFidget;
  }

  public getIdleFidgetProgress(): number {
    if (!this.activeIdleFidget) return 0;
    const dur = BALGORATH_IDLE_FIDGET_DURATIONS[this.activeIdleFidget];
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
    this.rigCue.emberBurst = 0;
    this.rigCue.ashPuff = 0;
    this.rigCue.mouthSparkBurst = 0;
    this.rigCue.whipFlare = 0;
    this.rigCue.clawHeat = 0;
    this.rigCue.furnacePulse = 0;
    this.rigCue.castAnticipation = 0;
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
      const duration = BALGORATH_IDLE_FIDGET_DURATIONS[this.activeIdleFidget];
      if (this.idleFidgetElapsed >= duration) {
        this.activeIdleFidget = null;
        this.idleFidgetElapsed = 0;
        this.idleStillnessTime = 0;
        this.completedIdleFidgetCount++;
        this.nextFidgetIndex =
          (this.nextFidgetIndex + 1) % BALGORATH_IDLE_FIDGET_ORDER.length;
        const table = this.previewMode ? PREVIEW_FIDGET_DELAYS : GAMEPLAY_FIDGET_DELAYS;
        this.nextFidgetDelay = table[this.nextFidgetIndex % table.length];
      }
      return;
    }

    this.idleStillnessTime += dt;
    if (this.idleStillnessTime >= this.nextFidgetDelay) {
      this.activeIdleFidget = BALGORATH_IDLE_FIDGET_ORDER[this.nextFidgetIndex];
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
   * Maps authoritative enemy/boss snapshot state + active ability/telegraph to one of
   * Balgorath's 9 skeletal animation states.
   */
  public static resolveStateFromBoss(input: BalgorathSyncInput): BalgorathAnimState {
    if (input.hp <= 0 || input.animState === 'die' || input.animState === 'dead') {
      return 'die';
    }
    if (input.animState && VALID_STATES.has(input.animState)) {
      return input.animState as BalgorathAnimState;
    }
    if (input.state === 'spawning') {
      return 'spawn_breach';
    }
    if (input.hitFlash || input.state === 'stunned') {
      return 'hit';
    }

    const ability = (input.activeAbility || input.telegraphKind || '').toLowerCase();
    if (ability.includes('superheated_nova') || ability.includes('nova')) {
      return 'cast_superheated_nova';
    }
    if (ability.includes('molten_fissure') || ability.includes('fissure')) {
      return 'cast_molten_fissure';
    }
    if (ability.includes('cinder_lash') || ability.includes('lash')) {
      return 'cast_cinder_lash';
    }
    if (input.state === 'attack' || ability.includes('cleave')) {
      return 'attack_cleave';
    }

    const speed = Math.hypot(input.vx ?? 0, input.vz ?? 0);
    if (
      speed > 0.1 ||
      input.state === 'chase' ||
      input.state === 'patrol' ||
      input.state === 'return'
    ) {
      return 'walk_stomp';
    }

    return 'idle';
  }

  public transitionTo(nextState: BalgorathAnimState): void {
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
          prevAction.crossFadeTo(nextAction, BALGORATH_CROSSFADE_DURATION, false);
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
      const hipsRec = this.boneRecords.get('hips');
      if (hipsRec) {
        hipsRec.bone.position.copy(hipsRec.restPos);
        this.transitionStartHipsY = hipsRec.restPos.y;
      }
    }
  }

  public update(dt: number, input: BalgorathSyncInput): void {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.totalElapsed += safeDt;

    const targetState = BalgorathAnimationController.resolveStateFromBoss(input);
    if (targetState !== this.currentState) {
      this.transitionTo(targetState);
    }

    this.stateElapsed += safeDt;
    this.transitionElapsed = Math.min(
      BALGORATH_CROSSFADE_DURATION,
      this.transitionElapsed + safeDt
    );

    const isDead = this.currentState === 'die';
    const novaStacks = input.novaRampStacks ?? 0;

    this.resetRigCue();
    this.updateIdleFidgetScheduler(safeDt);

    if (
      this.mode === 'clip-based' &&
      this.mixer &&
      this.activeMixerState === this.currentState
    ) {
      this.mixer.update(safeDt);
    } else {
      this.evaluateProceduralPose(
        this.currentState,
        this.stateElapsed,
        this.totalElapsed,
        input.windupProgress ?? 0
      );
      this.applyCrossfadeBlend();
    }

    let castIntensity = 0;
    if (this.currentState === 'spawn_breach') {
      castIntensity = bell(this.stateElapsed, 0.25, 0.55, 1.05, 1.45) * 0.9;
    } else if (this.currentState === 'attack_cleave') {
      castIntensity = bell(this.stateElapsed, 0.05, 0.28, 0.45, 0.72) * 0.78;
    } else if (this.currentState === 'cast_cinder_lash') {
      castIntensity = this.stateElapsed < 0.45 ? 0.7 : 0.95;
    } else if (this.currentState === 'cast_molten_fissure') {
      castIntensity = this.stateElapsed < 0.4 ? 0.76 : 1.0;
    } else if (this.currentState === 'cast_superheated_nova') {
      castIntensity = 1.0;
    }

    this.bundle.root.updateMatrixWorld(true);
    this.rig.updateEffects(safeDt, novaStacks, castIntensity, isDead, this.rigCue);
  }

  private applyCrossfadeBlend(): void {
    if (this.transitionElapsed >= BALGORATH_CROSSFADE_DURATION) return;

    const rawT = this.transitionElapsed / BALGORATH_CROSSFADE_DURATION;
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
    key: keyof BalgorathBoneMap,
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
    key: keyof BalgorathBoneMap,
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
    state: BalgorathAnimState,
    stateTime: number,
    totalTime: number,
    windupProgress: number
  ): void {
    this.resetAllBonesToRest();

    if (state === 'spawn_breach') {
      // Phase 1 (0..0.45s): crouches rising through molten Crucible breach
      // Phase 2 (0.45..1.1s): towering Balrog roar with wings flared & Jaw open
      // Phase 3 (1.1..1.6s): settles into imposing Balrog guard stance
      const riseT = easeOutCubic(stateTime / 0.55);
      const roarW = bell(stateTime, 0.38, 0.62, 1.02, 1.48);

      this.rigCue.emberBurst = 0.75 + roarW * 0.75;
      this.rigCue.furnacePulse = roarW * 0.95;
      this.rigCue.mouthSparkBurst = roarW * 0.88;
      this.rigCue.whipFlare = roarW * 0.7;

      this.setHipsHeightOffset(-0.68 * (1 - riseT) + 0.08 * roarW);
      this.setBoneCharRotation('hips', 0.24 * (1 - riseT) - 0.06 * roarW, 0, 0);
      this.setBoneCharRotation('spine', 0.28 * (1 - riseT) - 0.22 * roarW, 0, 0);
      this.setBoneCharRotation('spine1', 0.14 * (1 - riseT) - 0.1 * roarW, 0, 0);
      this.setBoneCharRotation('spine2', 0.1 * (1 - riseT) - 0.08 * roarW, 0, 0);
      this.setBoneCharRotation('head', -0.22 * roarW + 0.15 * (1 - riseT), 0, 0);
      this.setBoneCharRotation('jaw', 0.58 * roarW, 0, 0);

      this.setBoneCharRotation('leftShoulder', 0, 0, 0.18 * roarW);
      this.setBoneCharRotation('rightShoulder', 0, 0, -0.18 * roarW);
      this.setBoneCharRotation('leftArm', 0, -0.18 - 0.18 * roarW, 0.52 * roarW - 0.12);
      this.setBoneCharRotation('leftForeArm', -0.25, -0.24, 0.22 * roarW);
      this.setBoneCharRotation('rightArm', 0, 0.18 + 0.18 * roarW, -0.52 * roarW + 0.12);
      this.setBoneCharRotation('rightForeArm', -0.25, 0.24, -0.22 * roarW);

      this.setBoneCharRotation('wingL', -0.08 * roarW, -0.45 * roarW, 0.42 * roarW);
      this.setBoneCharRotation('wingR', -0.08 * roarW, 0.45 * roarW, -0.42 * roarW);

      this.setBoneCharRotation('leftUpLeg', -0.35 * (1 - riseT) - 0.12, 0.08, 0.06);
      this.setBoneCharRotation('leftLeg', 0.62 * (1 - riseT) + 0.18, 0, 0);
      this.setBoneCharRotation('rightUpLeg', -0.35 * (1 - riseT) - 0.12, -0.08, -0.06);
      this.setBoneCharRotation('rightLeg', 0.62 * (1 - riseT) + 0.18, 0, 0);
      return;
    }

    if (state === 'idle') {
      // Imposing shadow-flame Balrog guard stance with slow furnace breath & wing pulse
      const breath = Math.sin(totalTime * 1.65);
      const secondary = Math.sin(totalTime * 1.65 - 0.55);
      const wingSway = Math.sin(totalTime * 1.15);

      this.setHipsHeightOffset(breath * 0.035);
      this.setBoneCharRotation('hips', 0.04, 0.05, 0);
      this.setBoneCharRotation('spine', 0.09 + breath * 0.025, -0.05, 0);
      this.setBoneCharRotation('spine1', 0.06 + secondary * 0.02, 0, 0);
      this.setBoneCharRotation('spine2', 0.05 + secondary * 0.018, 0, 0);
      this.setBoneCharRotation('neck', 0.04, 0, 0);
      this.setBoneCharRotation('head', -0.09 + secondary * 0.022, Math.sin(totalTime * 0.45) * 0.06, 0);
      this.setBoneCharRotation('jaw', 0.08 + Math.max(0, breath) * 0.05, 0, 0);

      // Massive shoulders & clawed/whip arms poised aggressively
      this.setBoneCharRotation('leftShoulder', 0, 0, 0.06 + breath * 0.015);
      this.setBoneCharRotation('rightShoulder', 0, 0, -0.06 - breath * 0.015);

      this.setBoneCharRotation('leftArm', 0.08, -0.22 + breath * 0.03, -0.18);
      this.setBoneCharRotation('leftForeArm', -0.28, -0.42, -0.08);
      this.setBoneCharRotation('leftHand', 0.12, -0.1, 0);

      this.setBoneCharRotation('rightArm', 0.12, 0.24 - breath * 0.03, 0.16);
      this.setBoneCharRotation('rightForeArm', -0.32, 0.44, 0.08);
      this.setBoneCharRotation('rightHand', 0.16, 0.12, 0);

      // Bat-like shadow wings slowly flexing
      this.setBoneCharRotation('wingL', 0.04, 0.12 + wingSway * 0.09, 0.08 + breath * 0.04);
      this.setBoneCharRotation('wingR', 0.04, -0.12 - wingSway * 0.09, -0.08 - breath * 0.04);

      // Wide grounded horned-beast stance
      this.setBoneCharRotation('leftUpLeg', -0.14, 0.1, 0.08);
      this.setBoneCharRotation('leftLeg', 0.22, 0, 0);
      this.setBoneCharRotation('leftFoot', -0.08, 0, 0);

      this.setBoneCharRotation('rightUpLeg', -0.12, -0.1, -0.08);
      this.setBoneCharRotation('rightLeg', 0.2, 0, 0);
      this.setBoneCharRotation('rightFoot', -0.08, 0, 0);

      if (this.activeIdleFidget) {
        this.applyIdleFidgetPose(this.activeIdleFidget, this.idleFidgetElapsed);
      }
      return;
    }

    if (state === 'walk_stomp') {
      // Heavy seismic Balrog stride with ground-shaking footfalls
      const phase = totalTime * 4.6;
      const swing = Math.sin(phase);
      const cosP = Math.cos(phase);
      const stompImpact = Math.pow(Math.max(0, -cosP), 6);

      this.rigCue.emberBurst = stompImpact * 0.65;

      this.setHipsHeightOffset(-0.08 + Math.abs(cosP) * 0.14);
      this.setBoneCharRotation('hips', 0.08, swing * 0.14, swing * 0.045);
      this.setBoneCharRotation('spine', 0.14, -swing * 0.12, -swing * 0.03);
      this.setBoneCharRotation('spine1', 0.07, -swing * 0.08, 0);
      this.setBoneCharRotation('spine2', 0.06, -swing * 0.06, 0);
      this.setBoneCharRotation('head', -0.12 - stompImpact * 0.05, -swing * 0.06, 0);
      this.setBoneCharRotation('jaw', 0.12 + stompImpact * 0.1, 0, 0);

      this.setBoneCharRotation('leftShoulder', 0, -swing * 0.08, 0.08);
      this.setBoneCharRotation('rightShoulder', 0, swing * 0.08, -0.08);

      this.setBoneCharRotation('leftArm', 0.1, -0.18 - swing * 0.34, -0.14);
      this.setBoneCharRotation('leftForeArm', -0.26, -0.38 - Math.max(0, swing) * 0.18, 0);
      this.setBoneCharRotation('rightArm', 0.1, 0.18 - swing * 0.34, 0.14);
      this.setBoneCharRotation('rightForeArm', -0.26, 0.38 - Math.max(0, -swing) * 0.18, 0);

      this.setBoneCharRotation('wingL', 0.08, 0.14 + Math.abs(cosP) * 0.14, 0.12 + swing * 0.06);
      this.setBoneCharRotation('wingR', 0.08, -0.14 - Math.abs(cosP) * 0.14, -0.12 + swing * 0.06);

      this.setBoneCharRotation('leftUpLeg', -0.14 - swing * 0.44, 0.06, 0.07);
      this.setBoneCharRotation('leftLeg', Math.max(0.12, swing * 0.56 + 0.24), 0, 0);
      this.setBoneCharRotation('leftFoot', -swing * 0.2, 0, 0);

      this.setBoneCharRotation('rightUpLeg', -0.14 + swing * 0.44, -0.06, -0.07);
      this.setBoneCharRotation('rightLeg', Math.max(0.12, -swing * 0.56 + 0.24), 0, 0);
      this.setBoneCharRotation('rightFoot', swing * 0.2, 0, 0);
      return;
    }

    if (state === 'attack_cleave') {
      // 3-phase: Anticipation coil (0..0.28s) -> Sweeping heavy cleave (0.28..0.52s) -> Follow-through (0.52..0.85s)
      const windup = bell(stateTime, 0.0, 0.14, 0.24, 0.34);
      const strike =
        stateTime < 0.24
          ? 0
          : stateTime < 0.46
            ? easeOutCubic((stateTime - 0.24) / 0.22)
            : Math.max(0, 1 - easeInOutSine((stateTime - 0.46) / 0.34));
      const follow = bell(stateTime, 0.42, 0.54, 0.64, 0.85);

      this.rigCue.castAnticipation = windup;
      this.rigCue.clawHeat = Math.max(windup * 0.5, strike);
      this.rigCue.whipFlare = strike * 0.85;
      this.rigCue.emberBurst = strike * 0.6;

      this.setHipsHeightOffset(0.06 * windup - 0.16 * strike);
      this.setBoneCharRotation('hips', 0.08 * strike, -0.35 * windup + 0.48 * strike, 0);
      this.setBoneCharRotation(
        'spine',
        -0.1 * windup + 0.32 * strike + 0.1 * follow,
        -0.42 * windup + 0.64 * strike,
        0
      );
      this.setBoneCharRotation('spine2', 0.12 * strike, -0.24 * windup + 0.38 * strike, 0);
      this.setBoneCharRotation('head', -0.08, 0.35 * windup - 0.42 * strike, 0);
      this.setBoneCharRotation('jaw', 0.38 * strike + 0.15 * windup, 0, 0);

      // Right whip/cleave arm draws back wide then slashes diagonally across +Z
      this.setBoneCharRotation(
        'rightArm',
        -0.18 * strike,
        -0.95 * windup + 1.35 * strike + 0.22 * follow,
        -0.55 * windup + 0.25 * strike
      );
      this.setBoneCharRotation('rightForeArm', -0.22, 0.25 * windup + 0.65 * strike, 0);
      this.setBoneCharRotation('rightHand', 0.1, 0.35 * strike, 0);

      // Left claw arm braces & counter-sweeps
      this.setBoneCharRotation('leftArm', 0.12, -0.35 + 0.45 * windup - 0.6 * strike, -0.22);
      this.setBoneCharRotation('leftForeArm', -0.34, -0.45, 0);

      this.setBoneCharRotation('wingL', 0.05, -0.28 * windup + 0.25 * strike, 0.28 * windup + 0.15);
      this.setBoneCharRotation('wingR', 0.05, 0.28 * windup - 0.25 * strike, -0.28 * windup - 0.15);

      this.setBoneCharRotation('leftUpLeg', -0.22 * strike - 0.12, 0.1, 0.08);
      this.setBoneCharRotation('leftLeg', 0.32 * strike + 0.2, 0, 0);
      this.setBoneCharRotation('rightUpLeg', 0.12 * strike - 0.12, -0.1, -0.08);
      this.setBoneCharRotation('rightLeg', 0.2, 0, 0);
      return;
    }

    if (state === 'cast_cinder_lash') {
      // 1.2s whip line cast:
      // Phase 1 (0..0.55s): draws right whip arm far back & coils torso
      // Phase 2 (0.55..0.9s): explosive forward whip crack toward +Z
      // Phase 3 (0.9..1.35s): sharp yank pullback follow-through
      const t = windupProgress > 0 && stateTime < 0.05 ? windupProgress * 0.55 : stateTime;
      const coil = bell(t, 0.0, 0.28, 0.52, 0.68);
      const snap =
        t < 0.5
          ? 0
          : t < 0.78
            ? easeOutCubic((t - 0.5) / 0.28)
            : Math.max(0, 1 - easeInOutSine((t - 0.78) / 0.42));
      const yank = bell(t, 0.76, 0.94, 1.08, 1.32);

      this.rigCue.castAnticipation = coil;
      this.rigCue.whipFlare = Math.max(coil * 0.45, snap);
      this.rigCue.emberBurst = snap * 0.85;

      this.setHipsHeightOffset(0.05 * coil - 0.14 * snap - 0.08 * yank);
      this.setBoneCharRotation('hips', 0.06 * snap - 0.1 * yank, -0.44 * coil + 0.52 * snap, 0);
      this.setBoneCharRotation('spine', -0.14 * coil + 0.3 * snap - 0.18 * yank, -0.48 * coil + 0.65 * snap, 0);
      this.setBoneCharRotation('spine2', -0.08 * coil + 0.14 * snap, -0.26 * coil + 0.34 * snap, 0);
      this.setBoneCharRotation('head', -0.08, 0.48 * coil - 0.54 * snap, 0);
      this.setBoneCharRotation('jaw', 0.22 * coil + 0.44 * snap, 0, 0);

      // Right arm coils wide/high behind, snaps aggressively forward toward +Z, then yanks back
      this.setBoneCharRotation(
        'rightArm',
        -0.25 * snap,
        -1.08 * coil + 1.48 * snap - 0.55 * yank,
        -0.68 * coil + 0.18 * snap - 0.2 * yank
      );
      this.setBoneCharRotation('rightForeArm', -0.2, 0.15 * coil + 0.85 * snap + 0.25 * yank, 0);
      this.setBoneCharRotation('rightHand', -0.22 * coil + 0.48 * snap, 0.24 * snap, 0);

      // Left claw counter-anchors for the yank
      this.setBoneCharRotation('leftArm', 0.1, -0.22 + 0.38 * snap - 0.42 * yank, -0.2);
      this.setBoneCharRotation('leftForeArm', -0.35, -0.52, 0);

      this.setBoneCharRotation('wingL', 0.04, -0.35 * coil + 0.35 * snap, 0.32 * coil + 0.16);
      this.setBoneCharRotation('wingR', 0.04, 0.35 * coil - 0.35 * snap, -0.32 * coil - 0.16);

      this.setBoneCharRotation('leftUpLeg', -0.28 * snap - 0.12, 0.08, 0.08);
      this.setBoneCharRotation('leftLeg', 0.36 * snap + 0.2, 0, 0);
      this.setBoneCharRotation('rightUpLeg', 0.14 * yank - 0.14, -0.08, -0.08);
      this.setBoneCharRotation('rightLeg', 0.24, 0, 0);
      return;
    }

    if (state === 'cast_molten_fissure') {
      // 1.0s Molten Fissure slam:
      // Phase 1 (0..0.46s): raises both arms & wings towering high overhead, chest furnace charges
      // Phase 2 (0.46..0.78s): crushing two-fisted ground slam carving magma cracks
      // Phase 3 (0.78..1.15s): heavy grounded rebound
      const t = windupProgress > 0 && stateTime < 0.05 ? windupProgress * 0.46 : stateTime;
      const liftDuration = 0.46;
      if (t < liftDuration) {
        const lift = easeOutCubic(t / liftDuration);
        this.rigCue.castAnticipation = lift;
        this.rigCue.furnacePulse = lift * 0.72;
        this.rigCue.clawHeat = lift * 0.85;
        this.rigCue.whipFlare = lift * 0.75;

        this.setHipsHeightOffset(0.18 * lift);
        this.setBoneCharRotation('hips', -0.08 * lift, 0, 0);
        this.setBoneCharRotation('spine', -0.24 * lift, 0, 0);
        this.setBoneCharRotation('spine2', -0.14 * lift, 0, 0);
        this.setBoneCharRotation('head', -0.28 * lift, 0, 0);
        this.setBoneCharRotation('jaw', 0.36 * lift, 0, 0);

        this.setBoneCharRotation('leftShoulder', 0, 0, 0.22 * lift);
        this.setBoneCharRotation('rightShoulder', 0, 0, -0.22 * lift);
        this.setBoneCharRotation('leftArm', 0.1, -0.35 * lift, 1.18 * lift);
        this.setBoneCharRotation('leftForeArm', -0.2, -0.3 * lift, 0.28 * lift);
        this.setBoneCharRotation('rightArm', 0.1, 0.35 * lift, -1.18 * lift);
        this.setBoneCharRotation('rightForeArm', -0.2, 0.3 * lift, -0.28 * lift);

        this.setBoneCharRotation('wingL', -0.08 * lift, -0.45 * lift, 0.54 * lift);
        this.setBoneCharRotation('wingR', -0.08 * lift, 0.45 * lift, -0.54 * lift);

        this.setBoneCharRotation('leftUpLeg', -0.12, 0.1, 0.08);
        this.setBoneCharRotation('leftLeg', 0.18, 0, 0);
        this.setBoneCharRotation('rightUpLeg', -0.12, -0.1, -0.08);
        this.setBoneCharRotation('rightLeg', 0.18, 0, 0);
      } else {
        const slamT = clamp01((t - liftDuration) / 0.24);
        const slam = easeOutCubic(slamT);
        const rebound = bell(t, 0.72, 0.84, 0.94, 1.15) * 0.18;

        this.rigCue.emberBurst = 1.2 * (1 - clamp01((t - liftDuration) / 0.55));
        this.rigCue.clawHeat = 1.0 - slamT * 0.35;
        this.rigCue.whipFlare = 1.0 - slamT * 0.35;
        this.rigCue.furnacePulse = 0.85 * (1 - slamT * 0.5);

        this.setHipsHeightOffset(0.18 - 0.62 * slam + rebound * 0.5);
        this.setBoneCharRotation('hips', 0.28 * slam - rebound, 0, 0);
        this.setBoneCharRotation('spine', -0.24 + 0.72 * slam - rebound, 0, 0);
        this.setBoneCharRotation('spine2', 0.22 * slam, 0, 0);
        this.setBoneCharRotation('head', -0.28 + 0.42 * slam, 0, 0);
        this.setBoneCharRotation('jaw', 0.52 * slam, 0, 0);

        this.setBoneCharRotation('leftArm', 0.15, -0.65 * slam - 0.18, 1.18 - 1.68 * slam + rebound);
        this.setBoneCharRotation('leftForeArm', -0.22, -0.58 * slam, 0);
        this.setBoneCharRotation('rightArm', 0.15, 0.65 * slam + 0.18, -1.18 + 1.68 * slam - rebound);
        this.setBoneCharRotation('rightForeArm', -0.22, 0.58 * slam, 0);

        this.setBoneCharRotation('wingL', 0.12 * slam, 0.42 * slam, 0.54 - 0.42 * slam);
        this.setBoneCharRotation('wingR', 0.12 * slam, -0.42 * slam, -0.54 + 0.42 * slam);

        this.setBoneCharRotation('leftUpLeg', -0.42 * slam - 0.12, 0.12, 0.1);
        this.setBoneCharRotation('leftLeg', 0.66 * slam + 0.2, 0, 0);
        this.setBoneCharRotation('rightUpLeg', -0.42 * slam - 0.12, -0.12, -0.1);
        this.setBoneCharRotation('rightLeg', 0.66 * slam + 0.2, 0, 0);
      }
      return;
    }

    if (state === 'cast_superheated_nova') {
      // 1.4s Superheated Nova:
      // Phase 1 (0..0.68s): hunches tightly inward drawing wings & arms over chest furnace
      // Phase 2 (0.68..1.15s): explosive outward wing/arm radial flare & roaring Jaw
      // Phase 3 (1.15..1.55s): simmering heat-haze follow-through
      const t = windupProgress > 0 && stateTime < 0.05 ? windupProgress * 0.68 : stateTime;
      const chargeDur = 0.68;
      if (t < chargeDur) {
        const g = easeInOutSine(t / chargeDur);
        const tremor = Math.sin(t * 36.0) * 0.03 * g;
        this.rigCue.castAnticipation = g;
        this.rigCue.furnacePulse = 0.5 + 0.65 * g;
        this.rigCue.emberBurst = 0.45 * g;

        this.setHipsHeightOffset(-0.24 * g);
        this.setBoneCharRotation('hips', 0.16 * g, tremor, 0);
        this.setBoneCharRotation('spine', 0.34 * g, -tremor, 0);
        this.setBoneCharRotation('spine2', 0.22 * g, 0, 0);
        this.setBoneCharRotation('head', 0.2 * g, 0, 0);
        this.setBoneCharRotation('jaw', 0.14 * g, 0, 0);

        this.setBoneCharRotation('leftShoulder', 0, -0.22 * g, 0.14 * g);
        this.setBoneCharRotation('rightShoulder', 0, 0.22 * g, -0.14 * g);
        // Fold both arms inward around chest furnace
        this.setBoneCharRotation('leftArm', 0.18 * g, -0.82 * g - 0.18, -0.25);
        this.setBoneCharRotation('leftForeArm', -0.35, -0.88 * g - 0.3, 0);
        this.setBoneCharRotation('rightArm', 0.18 * g, 0.82 * g + 0.18, 0.25);
        this.setBoneCharRotation('rightForeArm', -0.35, 0.88 * g + 0.3, 0);

        // Wings wrap forward like an obsidian crucible
        this.setBoneCharRotation('wingL', 0.12 * g, -0.58 * g, -0.12 * g);
        this.setBoneCharRotation('wingR', 0.12 * g, 0.58 * g, 0.12 * g);

        this.setBoneCharRotation('leftUpLeg', -0.28 * g - 0.12, 0.08, 0.08);
        this.setBoneCharRotation('leftLeg', 0.42 * g + 0.2, 0, 0);
        this.setBoneCharRotation('rightUpLeg', -0.28 * g - 0.12, -0.08, -0.08);
        this.setBoneCharRotation('rightLeg', 0.42 * g + 0.2, 0, 0);
      } else {
        const relT = clamp01((t - chargeDur) / 0.36);
        const burst = easeOutCubic(relT);
        const settle = smoothstep(1.05, 1.55, t);
        const drive = burst * (1 - settle * 0.45);

        this.rigCue.furnacePulse = 1.2 * (1 - settle * 0.4);
        this.rigCue.emberBurst = 1.45 * (1 - settle * 0.5);
        this.rigCue.mouthSparkBurst = (1 - relT * 0.7) * 0.9;
        this.rigCue.whipFlare = drive;
        this.rigCue.clawHeat = drive;

        this.setHipsHeightOffset(-0.24 * (1 - burst) + 0.14 * drive);
        this.setBoneCharRotation('hips', -0.08 * drive, 0, 0);
        this.setBoneCharRotation('spine', 0.34 * (1 - burst) - 0.3 * drive, 0, 0);
        this.setBoneCharRotation('spine2', -0.14 * drive, 0, 0);
        this.setBoneCharRotation('head', -0.32 * drive, 0, 0);
        this.setBoneCharRotation('jaw', 0.65 * drive, 0, 0);

        this.setBoneCharRotation('leftShoulder', 0, 0.14 * drive, 0.24 * drive);
        this.setBoneCharRotation('rightShoulder', 0, -0.14 * drive, -0.24 * drive);

        this.setBoneCharRotation('leftArm', 0, 0.38 * drive, 0.58 * drive);
        this.setBoneCharRotation('leftForeArm', -0.18, -0.18, 0.2 * drive);
        this.setBoneCharRotation('rightArm', 0, -0.38 * drive, -0.58 * drive);
        this.setBoneCharRotation('rightForeArm', -0.18, 0.18, -0.2 * drive);

        // Wings explode wide open!
        this.setBoneCharRotation('wingL', -0.12 * drive, 0.62 * drive, 0.56 * drive);
        this.setBoneCharRotation('wingR', -0.12 * drive, -0.62 * drive, -0.56 * drive);

        this.setBoneCharRotation('leftUpLeg', -0.16, 0.12, 0.12 * drive + 0.08);
        this.setBoneCharRotation('leftLeg', 0.26, 0, 0);
        this.setBoneCharRotation('rightUpLeg', -0.16, -0.12, -0.12 * drive - 0.08);
        this.setBoneCharRotation('rightLeg', 0.26, 0, 0);
      }
      return;
    }

    if (state === 'hit') {
      const recoil =
        stateTime < 0.1
          ? easeOutCubic(stateTime / 0.1)
          : Math.max(0, 1 - easeInOutSine((stateTime - 0.1) / 0.22));
      this.rigCue.emberBurst = recoil * 0.55;

      this.setHipsHeightOffset(-0.12 * recoil);
      this.setBoneCharRotation('hips', -0.1 * recoil, 0.12 * recoil, 0.06 * recoil);
      this.setBoneCharRotation('spine', -0.24 * recoil + 0.08, 0.18 * recoil, 0);
      this.setBoneCharRotation('spine2', -0.12 * recoil, 0.08 * recoil, 0);
      this.setBoneCharRotation('head', -0.2 * recoil, -0.16 * recoil, 0.08 * recoil);
      this.setBoneCharRotation('jaw', 0.28 * recoil, 0, 0);

      this.setBoneCharRotation('leftArm', 0.1, -0.22 + 0.25 * recoil, 0.34 * recoil - 0.14);
      this.setBoneCharRotation('rightArm', 0.1, 0.22 - 0.25 * recoil, -0.34 * recoil + 0.14);
      this.setBoneCharRotation('wingL', 0.08, 0.28 * recoil, 0.26 * recoil);
      this.setBoneCharRotation('wingR', 0.08, -0.28 * recoil, -0.26 * recoil);
      return;
    }

    // state === 'die': Heavy Balrog collapse onto Crucible stone, wings limp, embers extinguished
    const buckle = bell(stateTime, 0.0, 0.16, 0.26, 0.45);
    const fallT = smoothstep(0.1, 0.78, stateTime);
    const hipsRec = this.boneRecords.get('hips');
    const restY = hipsRec ? hipsRec.restPos.y : 2.1;

    this.setHipsHeightOffset(-0.22 * buckle - (restY - 0.42) * fallT);
    this.setBoneCharRotation('hips', 1.38 * fallT - 0.12 * buckle, 0.18 * fallT, 0.14 * fallT);
    this.setBoneCharRotation('spine', 0.22 * buckle + 0.18 * fallT, 0, 0);
    this.setBoneCharRotation('spine2', 0.16 * fallT, 0, 0);
    this.setBoneCharRotation('head', -0.18 * buckle + 0.24 * fallT, 0.22 * fallT, 0);
    this.setBoneCharRotation('jaw', 0.38 * fallT, 0, 0);

    this.setBoneCharRotation('leftArm', 0.22 * fallT, -0.45 * fallT - 0.15, -0.42 * fallT);
    this.setBoneCharRotation('leftForeArm', -0.25 * fallT, -0.3, 0);
    this.setBoneCharRotation('rightArm', 0.22 * fallT, 0.45 * fallT + 0.15, 0.42 * fallT);
    this.setBoneCharRotation('rightForeArm', -0.25 * fallT, 0.3, 0);

    this.setBoneCharRotation('wingL', 0.35 * fallT, 0.48 * fallT, -0.45 * fallT);
    this.setBoneCharRotation('wingR', 0.35 * fallT, -0.48 * fallT, 0.45 * fallT);

    this.setBoneCharRotation('leftUpLeg', -0.36 * buckle - 0.15 * fallT, 0.12 * fallT, 0.14 * fallT);
    this.setBoneCharRotation('leftLeg', 0.62 * buckle + 0.24 * fallT, 0, 0);
    this.setBoneCharRotation('rightUpLeg', -0.32 * buckle - 0.1 * fallT, -0.14 * fallT, -0.16 * fallT);
    this.setBoneCharRotation('rightLeg', 0.56 * buckle + 0.22 * fallT, 0, 0);
  }

  /**
   * Evaluates Balgorath's 3 Terry Pratchett deadpan comedic idle routines layered cleanly
   * atop his imposing guard stance, with synchronized `BalgorathRigCue` VFX beats.
   */
  private applyIdleFidgetPose(fidget: BalgorathIdleFidgetId, t: number): void {
    if (fidget === 'ember_cough') {
      // 1. "The Ember Cough" (4.2s):
      // Subterranean throat-clear heave -> accidental polite belch of sparks from mouthAnchor ->
      // mildly embarrassed pause -> gently pats his own molten chest as if excusing himself.
      const heave1 = bell(t, 0.12, 0.34, 0.46, 0.72);
      const heave2 = bell(t, 0.7, 0.92, 1.04, 1.3);
      const belchW = bell(t, 1.28, 1.48, 1.92, 2.24);
      const patReachW = bell(t, 2.15, 2.52, 3.45, 3.88);
      const patTap = Math.max(
        bell(t, 2.55, 2.7, 2.8, 2.95),
        bell(t, 2.98, 3.12, 3.22, 3.38)
      );
      const recoverW = bell(t, 3.55, 3.8, 3.98, 4.2);

      const heave = Math.max(heave1, heave2 * 1.15);
      this.rigCue.mouthSparkBurst = belchW * 0.95;
      this.rigCue.furnacePulse = heave * 0.25 + belchW * 0.35;

      if (heave > 0) {
        this.addHipsHeightOffset(-0.04 * heave);
        this.blendBoneCharRotation('spine', 0.16 * heave, 0, 0, heave);
        this.blendBoneCharRotation('spine2', 0.12 * heave, 0, 0, heave);
        this.blendBoneCharRotation('head', 0.12 * heave, 0, 0, heave);
        this.blendBoneCharRotation('jaw', 0.08 * heave, 0, 0, heave);
        this.blendBoneCharRotation('leftShoulder', 0, 0, 0.16 * heave, heave);
        this.blendBoneCharRotation('rightShoulder', 0, 0, -0.16 * heave, heave);
      }

      if (belchW > 0) {
        this.blendBoneCharRotation('spine', -0.05, 0, 0, belchW);
        this.blendBoneCharRotation('head', -0.16, 0.05, 0, belchW);
        this.blendBoneCharRotation('jaw', 0.42, 0, 0, belchW);
      }

      if (patReachW > 0) {
        this.blendBoneCharRotation('head', 0.12, 0.08, -0.04, patReachW);
        this.blendBoneCharRotation('jaw', 0.04, 0, 0, patReachW);
        // Giant left clawed hand gently pats chestFurnaceAnchor
        this.blendBoneCharRotation('leftShoulder', 0, -0.14, 0.1, patReachW);
        this.blendBoneCharRotation('leftArm', -0.22, -0.78 - patTap * 0.12, 0.36, patReachW);
        this.blendBoneCharRotation('leftForeArm', -0.15, -0.92 - patTap * 0.14, 0.22, patReachW);
        this.blendBoneCharRotation('leftHand', 0.15, -0.28, 0, patReachW);
      }

      if (recoverW > 0) {
        this.blendBoneCharRotation('head', -0.11, 0, 0, recoverW);
      }
      return;
    }

    if (fidget === 'soot_brush_off') {
      // 2. "The Soot Brush-Off" (4.4s):
      // Glances at smoldering left shoulder -> fastidiously brushes off imaginary ash twice
      // with giant clawed right hand while glowing at 1200C -> satisfied nod.
      const inspectW = bell(t, 0.0, 0.55, 3.45, 4.1);
      const brush1 = bell(t, 0.95, 1.25, 1.55, 1.88);
      const brush2 = bell(t, 1.98, 2.28, 2.58, 2.92);
      const brushSweep = Math.max(brush1, brush2);
      const nodW = bell(t, 3.25, 3.55, 3.85, 4.35);

      this.rigCue.ashPuff = brushSweep * 0.95;
      this.rigCue.clawHeat = inspectW * 0.25;

      if (inspectW > 0) {
        this.blendBoneCharRotation('spine', 0.06, 0.1, -0.04, inspectW);
        this.blendBoneCharRotation('head', 0.2, 0.44, -0.1, inspectW);
        this.blendBoneCharRotation('jaw', 0.04, 0, 0, inspectW);
        // Present left shoulder clearly for inspection
        this.blendBoneCharRotation('leftShoulder', 0, -0.12, 0.14, inspectW);
        this.blendBoneCharRotation('leftArm', 0.08, -0.18, -0.24, inspectW);

        // Right arm lifts across torso toward LeftShoulder
        const stroke = brush1 > 0 ? smoothstep(0.95, 1.65, t) : brush2 > 0 ? smoothstep(1.98, 2.68, t) : 0;
        this.blendBoneCharRotation('rightShoulder', 0, 0.24, -0.18, inspectW);
        this.blendBoneCharRotation(
          'rightArm',
          -0.25 + stroke * 0.16,
          0.92 + stroke * 0.22,
          -0.44 + stroke * 0.18,
          inspectW
        );
        this.blendBoneCharRotation(
          'rightForeArm',
          -0.2 + stroke * 0.14,
          0.86 - stroke * 0.28,
          -0.18,
          inspectW
        );
        this.blendBoneCharRotation('rightHand', 0.18, 0.26 - stroke * 0.35, 0, inspectW);
      }

      if (nodW > 0) {
        const nodDip = bell(t, 3.4, 3.58, 3.72, 3.92);
        this.blendBoneCharRotation('head', -0.08 + nodDip * 0.18, 0.08, 0, nodW);
      }
      return;
    }

    // 3. "The Overheated Stretch" (4.6s):
    // Rolls massive shoulders & wings back with an ominous furnace flare (`uNovaHeat` pulse),
    // exhales smoky heat, then settles back into a bored guard stance.
    const stretchW = bell(t, 0.0, 0.85, 2.35, 3.25);
    const rollPhase = smoothstep(0.35, 2.3, t);
    const flarePeak = bell(t, 0.85, 1.35, 2.05, 2.75);
    const settleW = bell(t, 3.15, 3.65, 4.15, 4.6);

    this.rigCue.furnacePulse = flarePeak * 1.1;
    this.rigCue.emberBurst = flarePeak * 0.95;
    this.rigCue.mouthSparkBurst = bell(t, 2.15, 2.4, 2.75, 3.05) * 0.45;

    if (stretchW > 0) {
      const shoulderRoll = Math.sin(rollPhase * Math.PI * 2) * 0.12;
      this.addHipsHeightOffset(0.12 * stretchW);
      this.blendBoneCharRotation('spine', -0.22, 0, 0, stretchW);
      this.blendBoneCharRotation('spine1', -0.12, 0, 0, stretchW);
      this.blendBoneCharRotation('spine2', -0.1, 0, 0, stretchW);
      this.blendBoneCharRotation('head', -0.24, 0, 0, stretchW);
      this.blendBoneCharRotation('jaw', 0.28, 0, 0, stretchW);

      this.blendBoneCharRotation('leftShoulder', shoulderRoll, -0.24, 0.22, stretchW);
      this.blendBoneCharRotation('rightShoulder', shoulderRoll, 0.24, -0.22, stretchW);

      this.blendBoneCharRotation('leftArm', 0, -0.45, 0.42, stretchW);
      this.blendBoneCharRotation('leftForeArm', -0.25, -0.2, 0.16, stretchW);
      this.blendBoneCharRotation('rightArm', 0, 0.45, -0.42, stretchW);
      this.blendBoneCharRotation('rightForeArm', -0.25, 0.2, -0.16, stretchW);

      this.blendBoneCharRotation('wingL', -0.12, 0.52, 0.44, stretchW);
      this.blendBoneCharRotation('wingR', -0.12, -0.52, -0.44, stretchW);
    }

    if (settleW > 0) {
      this.addHipsHeightOffset(-0.04 * settleW);
      this.blendBoneCharRotation('spine', 0.12, 0, 0, settleW);
      this.blendBoneCharRotation('head', -0.06, 0, 0, settleW);
      this.blendBoneCharRotation('jaw', 0.05, 0, 0, settleW);
    }
  }
}
