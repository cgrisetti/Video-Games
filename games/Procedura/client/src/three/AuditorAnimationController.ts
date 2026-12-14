import * as THREE from 'three';
import { RigAnimationMode } from './AssetManager';
import {
  AUDITOR_BONE_NAMES,
  AuditorBoneName,
  AuditorRig,
  AuditorRigCue,
} from './AuditorRig';
import { DirectionalLocomotionState, LocomotionDirection } from './LocomotionBlender';

export type AuditorAnimState =
  | 'spawn_summon'
  | 'idle'
  | 'hover_patrol'
  | 'cast_audit_stamp'
  | 'cast_gavel_strike'
  | 'despawn_file_away';

export const AUDITOR_ANIM_STATES: readonly AuditorAnimState[] = [
  'spawn_summon',
  'idle',
  'hover_patrol',
  'cast_audit_stamp',
  'cast_gavel_strike',
  'despawn_file_away',
];

export type AuditorIdleFidgetId =
  | 'top_hat_tip_monocle_polish'
  | 'ledger_tally'
  | 'pocket_watch_sigh';

export const AUDITOR_IDLE_FIDGET_ORDER: readonly AuditorIdleFidgetId[] = [
  'top_hat_tip_monocle_polish',
  'ledger_tally',
  'pocket_watch_sigh',
];

export const AUDITOR_IDLE_FIDGET_DURATIONS: Record<AuditorIdleFidgetId, number> = {
  top_hat_tip_monocle_polish: 4.2,
  ledger_tally: 4.6,
  pocket_watch_sigh: 4.4,
};

const GAMEPLAY_FIDGET_DELAYS = [2.8, 3.6, 3.2];
const PREVIEW_FIDGET_DELAYS = [1.4, 2.0, 1.8];

export const AUDITOR_CROSSFADE_DURATION = 0.15;

export const AUDITOR_CLIP_MATCHERS: Record<AuditorAnimState, string[]> = {
  spawn_summon: ['spawn', 'summon', 'appear'],
  idle: ['idle', 'stand'],
  hover_patrol: ['patrol', 'hover_patrol', 'walk', 'run', 'glide'],
  cast_audit_stamp: ['audit_stamp', 'stamp', 'cast', 'audit'],
  cast_gavel_strike: ['gavel', 'strike', 'slam', 'attack'],
  despawn_file_away: ['despawn', 'file_away', 'vanish', 'dismiss'],
};

export function detectAuditorAnimationMode(clips: THREE.AnimationClip[]): RigAnimationMode {
  if (!clips || clips.length === 0) return 'procedural-rig';
  const matched = AUDITOR_ANIM_STATES.filter((state) => {
    const patterns = AUDITOR_CLIP_MATCHERS[state];
    return clips.some((clip) => {
      const lower = (clip.name || '').toLowerCase();
      if (state === 'idle' && (lower.includes('fidget') || lower.includes('patrol'))) return false;
      return patterns.some((p) => lower.includes(p));
    });
  });
  return matched.length >= AUDITOR_ANIM_STATES.length ? 'clip-based' : 'procedural-rig';
}

export interface AuditorSyncInput {
  animState?: AuditorAnimState;
  vx?: number;
  vz?: number;
  aimAngle?: number;
  spectralIntensity?: number;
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
 * 6-state hybrid skeletal animation controller for The Auditor (Steampunk Top-Hat Bureaucrat):
 * - States: `spawn_summon`, `idle`, `hover_patrol`, `cast_audit_stamp`, `cast_gavel_strike`, `despawn_file_away`
 * - Zero raw bind-pose frames on spawn (starts posed immediately on frame 0)
 * - Smooth ~0.15s quaternion slerp crossfade across all state & fidget transitions
 * - 3-phase anticipation / release / follow-through cast & gavel strike curves
 * - 3 Terry Pratchett deadpan comedic idle routines that cancel immediately on combat/movement
 * - Strictly zero per-frame heap allocations in `update()`
 */
export class AuditorAnimationController {
  public mode: RigAnimationMode = 'procedural-rig';
  public boneCount = 0;
  public readonly rig: AuditorRig;

  private mixer: THREE.AnimationMixer | null = null;
  private readonly clipActions: Map<AuditorAnimState, THREE.AnimationAction> = new Map();
  private readonly boneRecords: Map<AuditorBoneName, BoneRestRecord> = new Map();
  private readonly allBoneRecords: BoneRestRecord[] = [];
  private readonly locomotion = new DirectionalLocomotionState();

  private currentState: AuditorAnimState = 'idle';
  private stateElapsed = 0;
  private totalElapsed = 0;
  private transitionElapsed = AUDITOR_CROSSFADE_DURATION;
  private transitionStartHipsY = 0;
  private activeMixerState: AuditorAnimState | null = null;

  // Terry Pratchett deadpan comedic idle fidget scheduler state
  private previewMode = false;
  private idleStillnessTime = 0;
  private nextFidgetIndex = 0;
  private nextFidgetDelay = GAMEPLAY_FIDGET_DELAYS[0];
  private activeIdleFidget: AuditorIdleFidgetId | null = null;
  private idleFidgetElapsed = 0;
  private completedIdleFidgetCount = 0;

  // Pre-allocated scratch math & VFX cue objects (zero per-frame allocations)
  private readonly _qStep = new THREE.Quaternion();
  private readonly _qTarget = new THREE.Quaternion();
  private readonly _rootWorldQuat = new THREE.Quaternion();
  private readonly _invRootWorldQuat = new THREE.Quaternion();
  private readonly _boneWorldQuat = new THREE.Quaternion();
  private readonly _invBoneCharQuat = new THREE.Quaternion();

  private readonly rigCue: AuditorRigCue = {
    stampBurst: 0,
    gavelImpact: 0,
    parchmentSwirl: 0.25,
    monocleGlint: 0,
    topHatSteam: 0,
    spectralIntensity: 0.45,
    showPocketWatch: false,
    ledgerFlipPhase: 0,
  };

  constructor(
    rig: AuditorRig,
    animations: THREE.AnimationClip[] = [],
    initialState: AuditorAnimState = 'idle'
  ) {
    this.rig = rig;
    this.rebindRig(animations);
    this.currentState = initialState;
    this.stateElapsed = 0;
    this.transitionElapsed = AUDITOR_CROSSFADE_DURATION;
    this.applyImmediatePose(initialState);
  }

  /**
   * Captures exact bind-pose quaternions and character-space local axes for all 24 bones
   * and binds embedded clips if present. Safe to re-run after `rig.hotSwapModel()`.
   */
  public rebindRig(animations: THREE.AnimationClip[] = []): void {
    this.boneRecords.clear();
    this.allBoneRecords.length = 0;
    this.clipActions.clear();
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }

    this.rig.modelRoot.updateMatrixWorld(true);
    this.rig.modelRoot.getWorldQuaternion(this._rootWorldQuat);
    this._invRootWorldQuat.copy(this._rootWorldQuat).invert();

    const seen = new Set<THREE.Bone>();
    const registerBone = (bone: THREE.Bone): BoneRestRecord => {
      bone.getWorldQuaternion(this._boneWorldQuat);
      this._invBoneCharQuat.copy(this._invRootWorldQuat).multiply(this._boneWorldQuat).invert();

      const rec: BoneRestRecord = {
        bone,
        restQuat: bone.quaternion.clone(),
        restPos: bone.position.clone(),
        localAxisX: CHAR_X.clone().applyQuaternion(this._invBoneCharQuat).normalize(),
        localAxisY: CHAR_Y.clone().applyQuaternion(this._invBoneCharQuat).normalize(),
        localAxisZ: CHAR_Z.clone().applyQuaternion(this._invBoneCharQuat).normalize(),
        transitionStartQuat: bone.quaternion.clone(),
      };
      this.allBoneRecords.push(rec);
      seen.add(bone);
      return rec;
    };

    for (const name of AUDITOR_BONE_NAMES) {
      const b = this.rig.bones[name];
      if (b) {
        this.boneRecords.set(name, registerBone(b));
      }
    }
    for (const b of this.rig.allBones) {
      if (!seen.has(b)) {
        registerBone(b);
      }
    }

    this.boneCount = this.allBoneRecords.length;
    const hipsRec = this.boneRecords.get('Hips');
    this.transitionStartHipsY = hipsRec ? hipsRec.restPos.y : 1.408;

    this.mode = detectAuditorAnimationMode(animations);
    if (animations && animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(this.rig.modelRoot);
      this.bindEmbeddedClips(animations);
    }

    this.evaluateProceduralPose(this.currentState, this.stateElapsed, this.totalElapsed);
    this.rig.root.updateMatrixWorld(true);
  }

  private bindEmbeddedClips(clips: THREE.AnimationClip[]): void {
    if (!this.mixer) return;
    for (const state of AUDITOR_ANIM_STATES) {
      const patterns = AUDITOR_CLIP_MATCHERS[state];
      const match = clips.find((clip) => {
        const lower = (clip.name || '').toLowerCase();
        if (state === 'idle' && (lower.includes('fidget') || lower.includes('patrol'))) return false;
        return patterns.some((p) => lower.includes(p));
      });
      if (match) {
        const action = this.mixer.clipAction(match);
        if (state !== 'idle' && state !== 'hover_patrol') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = state === 'despawn_file_away';
        }
        this.clipActions.set(state, action);
      }
    }
  }

  private applyImmediatePose(state: AuditorAnimState): void {
    this.resetRigCue();
    this.evaluateProceduralPose(state, 0, 0);
    this.rig.root.updateMatrixWorld(true);
    this.rig.updateEffects(0, this.rigCue);
  }

  public getState(): AuditorAnimState {
    return this.currentState;
  }

  public getStateElapsed(): number {
    return this.stateElapsed;
  }

  public getTransitionProgress(): number {
    return Math.min(1, this.transitionElapsed / AUDITOR_CROSSFADE_DURATION);
  }

  public getLocomotionDirection(): LocomotionDirection {
    return this.locomotion.direction;
  }

  public getActiveIdleFidget(): AuditorIdleFidgetId | null {
    return this.activeIdleFidget;
  }

  public getIdleFidgetProgress(): number {
    if (!this.activeIdleFidget) return 0;
    const dur = AUDITOR_IDLE_FIDGET_DURATIONS[this.activeIdleFidget];
    return dur > 0 ? clamp01(this.idleFidgetElapsed / dur) : 0;
  }

  public getCompletedIdleFidgetCount(): number {
    return this.completedIdleFidgetCount;
  }

  public getLastRigCue(): Readonly<AuditorRigCue> {
    return this.rigCue;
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
    this.rigCue.stampBurst = 0;
    this.rigCue.gavelImpact = 0;
    this.rigCue.parchmentSwirl = 0.25;
    this.rigCue.monocleGlint = 0;
    this.rigCue.topHatSteam = 0;
    this.rigCue.spectralIntensity = 0.45;
    this.rigCue.showPocketWatch = false;
    this.rigCue.ledgerFlipPhase = 0;
  }

  private cancelIdleFidget(): void {
    this.activeIdleFidget = null;
    this.idleFidgetElapsed = 0;
    this.idleStillnessTime = 0;
    this.rigCue.showPocketWatch = false;
  }

  private updateIdleFidgetScheduler(dt: number): void {
    if (this.currentState !== 'idle') {
      this.cancelIdleFidget();
      return;
    }

    if (this.activeIdleFidget) {
      this.idleFidgetElapsed += dt;
      const duration = AUDITOR_IDLE_FIDGET_DURATIONS[this.activeIdleFidget];
      if (this.idleFidgetElapsed >= duration) {
        this.activeIdleFidget = null;
        this.idleFidgetElapsed = 0;
        this.idleStillnessTime = 0;
        this.completedIdleFidgetCount++;
        this.nextFidgetIndex = (this.nextFidgetIndex + 1) % AUDITOR_IDLE_FIDGET_ORDER.length;
        const table = this.previewMode ? PREVIEW_FIDGET_DELAYS : GAMEPLAY_FIDGET_DELAYS;
        this.nextFidgetDelay = table[this.nextFidgetIndex % table.length];
      }
      return;
    }

    this.idleStillnessTime += dt;
    if (this.idleStillnessTime >= this.nextFidgetDelay) {
      this.activeIdleFidget = AUDITOR_IDLE_FIDGET_ORDER[this.nextFidgetIndex];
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

  public static resolveState(input?: AuditorSyncInput | AuditorAnimState): AuditorAnimState {
    if (!input) return 'idle';
    if (typeof input === 'string') return input;
    if (input.animState) return input.animState;
    const speed = Math.hypot(input.vx ?? 0, input.vz ?? 0);
    if (speed > 0.1) return 'hover_patrol';
    return 'idle';
  }

  public transitionTo(nextState: AuditorAnimState): void {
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
          prevAction.crossFadeTo(nextAction, AUDITOR_CROSSFADE_DURATION, false);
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
  }

  public update(dt: number, input?: AuditorSyncInput | AuditorAnimState): void {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.totalElapsed += safeDt;

    const syncObj = typeof input === 'object' ? input : undefined;
    const vx = syncObj?.vx ?? 0;
    const vz = syncObj?.vz ?? 0;
    const aimAngle = syncObj?.aimAngle ?? 0;

    // Movement immediately cancels idle fidget & promotes idle -> hover_patrol
    let targetState = AuditorAnimationController.resolveState(input);
    if (targetState === 'idle' && Math.hypot(vx, vz) > 0.1) {
      targetState = 'hover_patrol';
    }

    if (targetState !== this.currentState) {
      this.transitionTo(targetState);
    }

    this.locomotion.update(
      safeDt,
      vx,
      vz,
      aimAngle,
      this.currentState === 'hover_patrol'
    );

    this.stateElapsed += safeDt;
    this.transitionElapsed = Math.min(
      AUDITOR_CROSSFADE_DURATION,
      this.transitionElapsed + safeDt
    );

    this.resetRigCue();
    if (syncObj?.spectralIntensity !== undefined) {
      this.rigCue.spectralIntensity = syncObj.spectralIntensity;
    }

    this.updateIdleFidgetScheduler(safeDt);

    if (this.mode === 'clip-based' && this.mixer && this.activeMixerState === this.currentState) {
      this.mixer.update(safeDt);
    } else {
      this.evaluateProceduralPose(this.currentState, this.stateElapsed, this.totalElapsed);
      this.applyCrossfadeBlend();
    }

    this.rig.root.updateMatrixWorld(true);
    this.rig.updateEffects(safeDt, this.rigCue);
  }

  private applyCrossfadeBlend(): void {
    if (this.transitionElapsed >= AUDITOR_CROSSFADE_DURATION) return;

    const rawT = this.transitionElapsed / AUDITOR_CROSSFADE_DURATION;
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
    key: AuditorBoneName,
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
    key: AuditorBoneName,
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
    key: AuditorBoneName,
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

  private evaluateProceduralPose(
    state: AuditorAnimState,
    stateTime: number,
    totalTime: number
  ): void {
    this.resetAllBonesToRest();

    if (state === 'spawn_summon') {
      // 3-phase spectral materialization: emerge from floor -> authoritative hat tip & gavel raise -> settle
      const emerge = easeOutCubic(clamp01(stateTime / 0.24));
      const flourish = bell(stateTime, 0.16, 0.3, 0.42, 0.65);

      this.rigCue.parchmentSwirl = 0.95 - emerge * 0.45;
      this.rigCue.stampBurst = bell(stateTime, 0.2, 0.28, 0.38, 0.56) * 0.8;
      this.rigCue.gavelImpact = bell(stateTime, 0.24, 0.32, 0.4, 0.54) * 0.72;
      this.rigCue.spectralIntensity = 0.92;
      this.rigCue.topHatSteam = flourish * 0.65;

      this.setHipsHeightOffset(-0.48 * (1 - emerge) + 0.06 * flourish);
      this.setBoneCharRotation('Hips', 0.12 * (1 - emerge), -0.35 * (1 - emerge), 0);
      this.setBoneCharRotation('Spine', 0.32 * (1 - emerge) - 0.08 * flourish, 0.12 * (1 - emerge), 0);
      this.setBoneCharRotation('Spine2', 0.18 * (1 - emerge), 0, 0);
      this.setBoneCharRotation('Head', 0.22 * (1 - emerge) - 0.1 * flourish, 0, 0);
      this.setBoneCharRotation('TopHat', -0.18 * flourish, 0, 0.08 * flourish);
      this.setBoneCharRotation('Cape', 0.38 * (1 - emerge) + 0.22 * flourish, 0, Math.sin(stateTime * 12) * 0.08);

      // Left arm cradles ledger upward, right arm sweeps gavel into authoritative ready
      this.setBoneCharRotation('LeftArm', -0.62 - 0.2 * flourish, 0.24, 0.16);
      this.setBoneCharRotation('LeftForeArm', -0.82, 0.28, 0);
      this.setBoneCharRotation('LeftHand', 0.18, 0, 0);

      this.setBoneCharRotation('RightArm', -0.42 - 1.35 * flourish, -0.18, -0.26 * flourish - 0.14);
      this.setBoneCharRotation('RightForeArm', -0.65 + 0.25 * flourish, -0.15, 0);
      this.setBoneCharRotation('RightHand', 0.22, 0, 0);

      this.setBoneCharRotation('LeftUpLeg', 0.12 * (1 - emerge) - 0.04, 0.06, 0.04);
      this.setBoneCharRotation('LeftLeg', 0.18 * (1 - emerge) + 0.06, 0, 0);
      this.setBoneCharRotation('RightUpLeg', 0.12 * (1 - emerge) - 0.04, -0.06, -0.04);
      this.setBoneCharRotation('RightLeg', 0.18 * (1 - emerge) + 0.06, 0, 0);
      return;
    }

    if (state === 'idle') {
      // Imposing, deadpan Victorian bureaucrat hover-poise
      const hover = Math.sin(totalTime * 1.8);
      const secondary = Math.sin(totalTime * 1.8 - 0.6);
      const scan = Math.sin(totalTime * 0.55) * 0.08;

      this.rigCue.parchmentSwirl = 0.24 + 0.08 * Math.sin(totalTime * 1.5);
      this.rigCue.spectralIntensity = 0.45 + 0.08 * hover;

      this.setHipsHeightOffset(0.035 + hover * 0.028);
      this.setBoneCharRotation('Hips', 0.015, 0.04, 0.01 * hover);
      this.setBoneCharRotation('Spine', 0.03 + secondary * 0.014, -0.04, 0);
      this.setBoneCharRotation('Spine1', 0.02, 0, 0);
      this.setBoneCharRotation('Spine2', 0.025 + secondary * 0.012, 0, 0);
      this.setBoneCharRotation('Neck', -0.02, 0, 0);
      this.setBoneCharRotation('Head', -0.055 + secondary * 0.012, scan, 0);
      this.setBoneCharRotation('Jaw', 0.015 * (0.5 + 0.5 * secondary), 0, 0);
      this.setBoneCharRotation('TopHat', -0.04, 0, 0.03);
      this.setBoneCharRotation('Cape', 0.14 + 0.05 * Math.sin(totalTime * 2.4), 0, Math.sin(totalTime * 1.4) * 0.04);

      this.setBoneCharRotation('LeftShoulder', 0, 0, 0.05);
      this.setBoneCharRotation('RightShoulder', 0, 0, -0.05);

      // Left hand carries glowing Audit Ledger poised forward-left
      this.setBoneCharRotation('LeftArm', -0.52 + hover * 0.025, 0.18, 0.16);
      this.setBoneCharRotation('LeftForeArm', -0.82 + secondary * 0.03, 0.26, 0.04);
      this.setBoneCharRotation('LeftHand', 0.18, 0.1, 0);

      // Right hand holds brass gavel poised with bureaucratic authority
      this.setBoneCharRotation('RightArm', -0.44 - hover * 0.025, -0.14, -0.18);
      this.setBoneCharRotation('RightForeArm', -0.68 - secondary * 0.03, -0.18, 0);
      this.setBoneCharRotation('RightHand', 0.14, 0, 0);

      // Slightly buoyant formal footing
      this.setBoneCharRotation('LeftUpLeg', 0.05, 0.06, 0.03);
      this.setBoneCharRotation('LeftLeg', 0.1, 0, 0);
      this.setBoneCharRotation('LeftFoot', 0.12, 0, 0);
      this.setBoneCharRotation('RightUpLeg', 0.06, -0.06, -0.03);
      this.setBoneCharRotation('RightLeg', 0.09, 0, 0);
      this.setBoneCharRotation('RightFoot', 0.12, 0, 0);

      if (this.activeIdleFidget) {
        this.applyIdleFidgetPose(this.activeIdleFidget, this.idleFidgetElapsed);
      }
      return;
    }

    if (state === 'hover_patrol') {
      // Spectral hover-glide across the audit floor with streaming cape & directional lean
      const p = this.locomotion.stridePhase || totalTime * 5.2;
      const glideBob = Math.sin(totalTime * 3.4);
      const swing = Math.sin(p);
      const lean = 0.16 + Math.abs(this.locomotion.forward) * 0.08;
      const bank = -this.locomotion.right * 0.12;

      this.rigCue.parchmentSwirl = 0.56;
      this.rigCue.spectralIntensity = 0.62;

      this.setHipsHeightOffset(0.14 + glideBob * 0.045);
      this.setBoneCharRotation('Hips', lean * 0.45, this.locomotion.hipYaw + swing * 0.04, bank);
      this.setBoneCharRotation('Spine', lean * 0.65, -this.locomotion.hipYaw * 0.55, -bank * 0.5);
      this.setBoneCharRotation('Spine1', 0.05, 0, 0);
      this.setBoneCharRotation('Spine2', 0.06, 0, 0);
      this.setBoneCharRotation('Head', -lean * 0.72, -swing * 0.04, 0);
      this.setBoneCharRotation('TopHat', -0.08, 0, bank * 0.4);
      this.setBoneCharRotation('Cape', 0.42 + Math.sin(totalTime * 6.5) * 0.1, 0, Math.cos(totalTime * 4.8) * 0.07);

      // Left arm keeps ledger tucked steady; right arm swings gavel purposefully
      this.setBoneCharRotation('LeftArm', -0.62, 0.22, 0.14);
      this.setBoneCharRotation('LeftForeArm', -0.88, 0.28, 0);
      this.setBoneCharRotation('LeftHand', 0.16, 0, 0);

      this.setBoneCharRotation('RightArm', -0.35 + swing * 0.24, -0.1, -0.2);
      this.setBoneCharRotation('RightForeArm', -0.62 - Math.max(0, -swing) * 0.18, -0.14, 0);
      this.setBoneCharRotation('RightHand', 0.18, 0, 0);

      // Trailing spectral legs hovering above stone floor
      this.setBoneCharRotation('LeftUpLeg', 0.18 + swing * 0.12, 0.05, 0.03);
      this.setBoneCharRotation('LeftLeg', 0.24 - swing * 0.08, 0, 0);
      this.setBoneCharRotation('LeftFoot', 0.28, 0, 0);

      this.setBoneCharRotation('RightUpLeg', 0.22 - swing * 0.12, -0.05, -0.03);
      this.setBoneCharRotation('RightLeg', 0.26 + swing * 0.08, 0, 0);
      this.setBoneCharRotation('RightFoot', 0.28, 0, 0);
      return;
    }

    if (state === 'cast_audit_stamp') {
      // 3-phase bureaucratic decree stamp:
      // 1. Anticipation (0..0.18s): coils back, charges monocle & ledger
      // 2. Release (0.18..0.38s): slams AUDITED / DENIED red-ink seal forward-downward
      // 3. Follow-through (0.38..0.68s): crisp recoil recovery
      const antEnd = 0.18;
      const relEnd = 0.38;
      const ant = bell(stateTime, 0.0, 0.08, 0.14, 0.22);
      const release =
        stateTime < antEnd
          ? 0
          : stateTime < relEnd
            ? easeOutCubic((stateTime - antEnd) / (relEnd - antEnd))
            : Math.max(0, 1 - easeInOutSine((stateTime - relEnd) / 0.28));
      const follow = bell(stateTime, 0.34, 0.44, 0.52, 0.68);

      this.rigCue.monocleGlint = ant * 0.95;
      this.rigCue.stampBurst = stateTime >= antEnd ? Math.max(0.2, release) : ant * 0.35;
      this.rigCue.parchmentSwirl = 0.85;
      this.rigCue.spectralIntensity = 0.88;

      this.setHipsHeightOffset(0.08 * ant - 0.07 * release + 0.02 * follow);
      this.setBoneCharRotation('Hips', -0.04 * ant + 0.08 * release, -0.22 * ant + 0.26 * release, 0);
      this.setBoneCharRotation('Spine', -0.14 * ant + 0.28 * release - 0.06 * follow, -0.26 * ant + 0.32 * release, 0);
      this.setBoneCharRotation('Spine2', -0.08 * ant + 0.16 * release, 0, 0);
      this.setBoneCharRotation('Head', -0.12 * ant + 0.14 * release, 0.24 * ant - 0.28 * release, 0);
      this.setBoneCharRotation('Jaw', 0.28 * release, 0, 0);
      this.setBoneCharRotation('TopHat', -0.1 * ant + 0.14 * release, 0, 0);
      this.setBoneCharRotation('Cape', 0.26 + 0.24 * release, 0, 0);

      // Left hand thrusts open ledger forward as decree anchor
      this.setBoneCharRotation('LeftArm', -0.68 - 0.55 * release, 0.26, 0.14 + 0.12 * ant);
      this.setBoneCharRotation('LeftForeArm', -0.92 + 0.38 * release, 0.22, 0);
      this.setBoneCharRotation('LeftHand', 0.24 + 0.28 * release, 0, 0);

      // Right hand coils back then punches forward-downward to slam the spectral ink seal
      this.setBoneCharRotation('RightArm', -0.35 + 0.42 * ant - 1.38 * release + 0.18 * follow, -0.16, -0.24);
      this.setBoneCharRotation('RightForeArm', -0.88 * ant - 0.22 + 0.15 * release, -0.18, 0);
      this.setBoneCharRotation('RightHand', -0.25 * ant + 0.55 * release, 0, 0);

      this.setBoneCharRotation('LeftUpLeg', -0.1 * release, 0.08, 0.05);
      this.setBoneCharRotation('LeftLeg', 0.16 * release + 0.08, 0, 0);
      this.setBoneCharRotation('RightUpLeg', 0.1 * release, -0.08, -0.05);
      this.setBoneCharRotation('RightLeg', 0.12, 0, 0);
      return;
    }

    if (state === 'cast_gavel_strike') {
      // 3-phase Gavel Strike:
      // 1. Anticipation (0..0.20s): coils gavel skyward overhead
      // 2. Release (0.20..0.34s): explosive downward gavel smash
      // 3. Follow-through (0.34..0.68s): heavy rebound & crisp wrist recovery
      const antEnd = 0.20;
      const relEnd = 0.34;
      const windup = stateTime < antEnd ? easeOutCubic(stateTime / antEnd) : Math.max(0, 1 - (stateTime - antEnd) / 0.08);
      const smash =
        stateTime < antEnd
          ? 0
          : stateTime < relEnd
            ? easeOutCubic((stateTime - antEnd) / (relEnd - antEnd))
            : Math.max(0, 1 - easeInOutSine((stateTime - relEnd) / 0.34));
      const rebound = bell(stateTime, 0.32, 0.4, 0.48, 0.66) * Math.sin(stateTime * 36.0) * 0.08;

      this.rigCue.gavelImpact = stateTime >= antEnd ? Math.max(0.15, smash) : 0;
      this.rigCue.stampBurst = smash * 0.68;
      this.rigCue.parchmentSwirl = 0.72 + smash * 0.25;
      this.rigCue.spectralIntensity = 0.94;
      this.rigCue.topHatSteam = smash * 0.55;

      this.setHipsHeightOffset(0.11 * windup - 0.11 * smash);
      this.setBoneCharRotation('Hips', -0.05 * windup + 0.12 * smash, -0.26 * windup + 0.24 * smash, 0);
      this.setBoneCharRotation('Spine', -0.2 * windup + 0.38 * smash, -0.28 * windup + 0.28 * smash, 0);
      this.setBoneCharRotation('Spine2', -0.1 * windup + 0.16 * smash, 0, 0);
      this.setBoneCharRotation('Head', -0.16 * windup + 0.22 * smash, 0.22 * windup - 0.22 * smash, 0);
      this.setBoneCharRotation('Jaw', 0.18 * windup, 0, 0);
      this.setBoneCharRotation('TopHat', -0.12 * windup + 0.16 * smash, 0, 0);
      this.setBoneCharRotation('Cape', 0.18 + 0.42 * smash, 0, 0);

      // Right gavel arm arcs high overhead -> explosive downward slam -> rebound
      this.setBoneCharRotation(
        'RightArm',
        -0.44 - 1.82 * windup + 1.15 * smash + rebound,
        -0.14 - 0.18 * windup + 0.16 * smash,
        -0.32 * windup - 0.14
      );
      this.setBoneCharRotation('RightForeArm', -0.32 * windup - 0.55 * (1 - smash) + rebound * 1.4, -0.14, 0);
      this.setBoneCharRotation('RightHand', -0.22 * windup + 0.65 * smash + rebound * 1.8, 0, 0);

      // Left arm braces ledger close against torso
      this.setBoneCharRotation('LeftArm', -0.45 + 0.15 * smash, 0.24, 0.22);
      this.setBoneCharRotation('LeftForeArm', -0.9, 0.3, 0);
      this.setBoneCharRotation('LeftHand', 0.18, 0, 0);

      this.setBoneCharRotation('LeftUpLeg', -0.18 * smash, 0.08, 0.06);
      this.setBoneCharRotation('LeftLeg', 0.28 * smash + 0.08, 0, 0);
      this.setBoneCharRotation('RightUpLeg', -0.14 * smash, -0.08, -0.06);
      this.setBoneCharRotation('RightLeg', 0.22 * smash + 0.08, 0, 0);
      return;
    }

    // state === 'despawn_file_away':
    // 1. Snap ledger shut & curt nod -> 2. Spin & file away into parchment vortex -> 3. Clamp cleanly
    const shutLedger = bell(stateTime, 0.0, 0.1, 0.22, 0.35);
    const vanishT = smoothstep(0.14, 0.62, stateTime);
    const hipsRec = this.boneRecords.get('Hips');
    const restY = hipsRec ? hipsRec.restPos.y : 1.408;

    this.rigCue.parchmentSwirl = 1.0 - vanishT * 0.4;
    this.rigCue.spectralIntensity = Math.max(0.05, 0.85 * (1 - vanishT));
    this.rigCue.topHatSteam = (1 - vanishT) * 0.5;

    this.setHipsHeightOffset(-(restY * 0.52) * vanishT);
    this.setBoneCharRotation('Hips', 0.12 * vanishT, vanishT * 1.85, 0);
    this.setBoneCharRotation('Spine', 0.18 * shutLedger + 0.24 * vanishT, 0, 0);
    this.setBoneCharRotation('Head', 0.24 * shutLedger + 0.18 * vanishT, 0, 0);
    this.setBoneCharRotation('TopHat', 0.14 * shutLedger, 0, 0);
    this.setBoneCharRotation('Cape', 0.55 * vanishT, 0, 0.15 * vanishT);

    this.setBoneCharRotation('LeftArm', -0.78 * shutLedger - 0.35 * vanishT, 0.42 * shutLedger + 0.2, 0.1);
    this.setBoneCharRotation('LeftForeArm', -0.95, 0.34, 0);
    this.setBoneCharRotation('RightArm', -0.78 * shutLedger - 0.35 * vanishT, -0.42 * shutLedger - 0.2, -0.1);
    this.setBoneCharRotation('RightForeArm', -0.95, -0.34, 0);

    this.setBoneCharRotation('LeftUpLeg', 0.22 * vanishT, 0.05, 0.03);
    this.setBoneCharRotation('LeftLeg', 0.34 * vanishT, 0, 0);
    this.setBoneCharRotation('RightUpLeg', 0.22 * vanishT, -0.05, -0.03);
    this.setBoneCharRotation('RightLeg', 0.34 * vanishT, 0, 0);
  }

  /**
   * Evaluates The Auditor's 3 Terry Pratchett deadpan comedic idle routines
   * layered smoothly over his base bureaucratic `idle` pose.
   */
  private applyIdleFidgetPose(fidget: AuditorIdleFidgetId, t: number): void {
    if (fidget === 'top_hat_tip_monocle_polish') {
      // a) The Top-Hat Tip & Monocle Polish (4.2s):
      // Tips his steampunk top hat with crisp Parisian/Victorian precision ->
      // adjusts & polishes his monocle (`monocleAnchor` glint) ->
      // scowls disapprovingly at the battlefield's tax compliance -> snaps erect.
      const hatTipW = bell(t, 0.0, 0.38, 0.92, 1.35);
      const monocleW = bell(t, 1.12, 1.48, 2.28, 2.65);
      const scowlW = bell(t, 2.35, 2.75, 3.65, 4.18);

      const polishScrub = Math.sin(t * 28.0) * bell(t, 1.4, 1.55, 2.15, 2.35);
      this.rigCue.monocleGlint = bell(t, 1.45, 1.75, 2.45, 2.85);
      this.rigCue.topHatSteam = bell(t, 0.3, 0.5, 0.85, 1.15) * 0.72;

      if (hatTipW > 0) {
        this.blendBoneCharRotation('Head', 0.14, 0.06, 0, hatTipW);
        this.blendBoneCharRotation('TopHat', -0.28, 0.12, -0.18, hatTipW);
        this.blendBoneCharRotation('RightShoulder', 0, 0, -0.14, hatTipW);
        this.blendBoneCharRotation('RightArm', -1.88, -0.18, -0.32, hatTipW);
        this.blendBoneCharRotation('RightForeArm', -0.96, -0.24, 0, hatTipW);
        this.blendBoneCharRotation('RightHand', -0.18, 0.12, 0, hatTipW);
      }

      if (monocleW > 0) {
        this.blendBoneCharRotation('Head', -0.04, -0.08, 0.05, monocleW);
        this.blendBoneCharRotation('Jaw', 0.06 * Math.abs(polishScrub), 0, 0, monocleW);
        this.blendBoneCharRotation('RightArm', -1.32 + polishScrub * 0.06, -0.24, -0.2, monocleW);
        this.blendBoneCharRotation('RightForeArm', -1.16 + polishScrub * 0.12, -0.28, 0, monocleW);
        this.blendBoneCharRotation('RightHand', 0.2 + polishScrub * 0.18, 0, 0, monocleW);
      }

      if (scowlW > 0) {
        const scan = Math.sin((t - 2.35) * 3.1) * 0.24;
        this.blendBoneCharRotation('Spine2', 0.08, scan * 0.35, 0, scowlW);
        this.blendBoneCharRotation('Head', 0.12, scan, -0.04, scowlW);
        this.blendBoneCharRotation('Jaw', 0.11, 0, 0, scowlW);
      }
      return;
    }

    if (fidget === 'ledger_tally') {
      // b) The Ledger Tally (4.6s):
      // Raises socketed ledger -> flips pages with rapid bureaucratic wrist flicks ->
      // shakes head in profound fiscal disappointment -> underlines a line aggressively.
      const raiseW = bell(t, 0.0, 0.45, 3.85, 4.55);
      const flipW = bell(t, 0.62, 0.85, 2.05, 2.35);
      const shakeW = bell(t, 2.22, 2.45, 3.12, 3.38);
      const underlineW = bell(t, 3.22, 3.36, 3.68, 3.98);

      this.rigCue.ledgerFlipPhase = flipW > 0 ? clamp01((t - 0.62) / 1.73) : 0;
      this.rigCue.parchmentSwirl = Math.max(this.rigCue.parchmentSwirl, flipW * 0.65);
      this.rigCue.stampBurst = Math.max(this.rigCue.stampBurst, underlineW * 0.45);

      if (raiseW > 0) {
        this.blendBoneCharRotation('Spine', 0.05, 0.04, 0, raiseW);
        this.blendBoneCharRotation('LeftArm', -0.88, 0.32, 0.1, raiseW);
        this.blendBoneCharRotation('LeftForeArm', -1.04, 0.36, 0, raiseW);
        this.blendBoneCharRotation('LeftHand', 0.26, 0.18, 0, raiseW);
      }

      if (flipW > 0) {
        const flick = Math.sin(t * 42.0);
        this.blendBoneCharRotation('Head', 0.24, 0.14, 0, flipW);
        this.blendBoneCharRotation('RightArm', -0.92, -0.34, -0.14, flipW);
        this.blendBoneCharRotation('RightForeArm', -1.02 + flick * 0.14, -0.3, 0, flipW);
        this.blendBoneCharRotation('RightHand', 0.2 + flick * 0.32, flick * 0.22, 0, flipW);
      }

      if (shakeW > 0) {
        const headShake = Math.sin((t - 2.22) * 14.0) * 0.26;
        this.blendBoneCharRotation('Head', 0.2, headShake, 0, shakeW);
        this.blendBoneCharRotation('Jaw', 0.09, 0, 0, shakeW);
        this.blendBoneCharRotation('TopHat', 0, headShake * 0.15, 0, shakeW);
      }

      if (underlineW > 0) {
        const slash = smoothstep(3.28, 3.62, t);
        this.blendBoneCharRotation('Head', 0.22, 0.08, 0, underlineW);
        this.blendBoneCharRotation('RightArm', -0.94 + slash * 0.18, -0.36 + slash * 0.34, -0.12, underlineW);
        this.blendBoneCharRotation('RightForeArm', -0.98 + slash * 0.28, -0.26 + slash * 0.2, 0, underlineW);
        this.blendBoneCharRotation('RightHand', 0.38 - slash * 0.45, 0, 0, underlineW);
      }
      return;
    }

    // c) The Pocket-Watch Sigh (4.4s):
    // Checks his wrist/pocket watch (`showPocketWatch = true`) -> taps the crystal twice
    // as if the enemy team is behind schedule on their own defeat -> deep sigh -> snaps back to erect posture.
    const watchW = bell(t, 0.0, 0.48, 3.45, 3.95);
    const tap1 = bell(t, 1.32, 1.42, 1.5, 1.62);
    const tap2 = bell(t, 1.72, 1.82, 1.9, 2.02);
    const tapPulse = Math.max(tap1, tap2);
    const sighW = bell(t, 2.25, 2.58, 3.12, 3.48);
    const snapErectW = bell(t, 3.65, 3.88, 4.18, 4.4);

    this.rigCue.showPocketWatch = t < 3.82;
    this.rigCue.monocleGlint = Math.max(this.rigCue.monocleGlint, tapPulse * 0.88);
    this.rigCue.topHatSteam = Math.max(this.rigCue.topHatSteam, sighW * 0.85);

    if (watchW > 0) {
      this.blendBoneCharRotation('Spine2', 0.04, -0.06, 0, watchW);
      this.blendBoneCharRotation('Head', 0.24 - tapPulse * 0.06, -0.12, 0.04, watchW);
      this.blendBoneCharRotation('RightArm', -0.82, -0.24, -0.14, watchW);
      this.blendBoneCharRotation('RightForeArm', -0.96, -0.28, 0, watchW);
      this.blendBoneCharRotation('RightHand', 0.18, -0.16, 0, watchW);

      // Left hand taps crystal twice briskly
      this.blendBoneCharRotation('LeftArm', -0.78 + tapPulse * 0.12, 0.32, 0.14, watchW);
      this.blendBoneCharRotation('LeftForeArm', -0.94 + tapPulse * 0.22, 0.32, 0, watchW);
      this.blendBoneCharRotation('LeftHand', 0.22 - tapPulse * 0.32, 0, 0, watchW);
    }

    if (sighW > 0) {
      this.addHipsHeightOffset(-0.045 * sighW);
      this.blendBoneCharRotation('Spine', 0.11, 0, 0, sighW);
      this.blendBoneCharRotation('Spine2', 0.09, 0, 0, sighW);
      this.blendBoneCharRotation('Head', 0.16, 0, 0, sighW);
      this.blendBoneCharRotation('Jaw', 0.16, 0, 0, sighW);
      this.blendBoneCharRotation('LeftShoulder', 0, 0, -0.04, sighW);
      this.blendBoneCharRotation('RightShoulder', 0, 0, 0.04, sighW);
    }

    if (snapErectW > 0) {
      this.addHipsHeightOffset(0.025 * snapErectW);
      this.blendBoneCharRotation('Spine', -0.04, 0, 0, snapErectW);
      this.blendBoneCharRotation('Head', -0.11, 0, 0, snapErectW);
      this.blendBoneCharRotation('TopHat', -0.05, 0, 0, snapErectW);
    }
  }

  public dispose(): void {
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.clipActions.clear();
    this.boneRecords.clear();
    this.allBoneRecords.length = 0;
  }
}
