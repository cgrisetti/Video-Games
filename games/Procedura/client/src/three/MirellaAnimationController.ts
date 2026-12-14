import * as THREE from 'three';
import { HeroAnimState } from '../../../shared/protocol';
import { HumanoidBoneMap, MirellaInstanceBundle, RigAnimationMode } from './AssetManager';
import { DirectionalLocomotionState, LocomotionDirection } from './LocomotionBlender';
import { MirellaRig, MirellaRigCue } from './MirellaRig';

export type MirellaAnimState =
  | 'idle'
  | 'run'
  | 'cast_frost'
  | 'cast_freeze'
  | 'cast_pillar'
  | 'cast_blizzard'
  | 'self_chill'
  | 'hit'
  | 'die'
  | 'victory';

export type MirellaIdleFidgetId =
  | 'diplomatic_hand_warming'
  | 'tiara_adjustment'
  | 'collar_retreat'
  | 'polite_windup_chatter'
  | 'royal_tea_service';

export const MIRELLA_IDLE_FIDGET_ORDER: readonly MirellaIdleFidgetId[] = [
  'diplomatic_hand_warming',
  'tiara_adjustment',
  'collar_retreat',
  'polite_windup_chatter',
  'royal_tea_service',
];

export const MIRELLA_IDLE_FIDGET_DURATIONS: Record<MirellaIdleFidgetId, number> = {
  diplomatic_hand_warming: 4.4,
  tiara_adjustment: 4.2,
  collar_retreat: 4.6,
  polite_windup_chatter: 3.8,
  royal_tea_service: 5.0,
};

const GAMEPLAY_FIDGET_DELAYS = [4.4, 5.2, 4.8, 5.6, 5.0];
const PREVIEW_FIDGET_DELAYS = [2.0, 2.8, 2.5, 3.0, 2.6];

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

export interface MirellaSyncInput {
  animState: HeroAnimState;
  vx: number;
  vz: number;
  hp: number;
  respawnTimer: number;
  selfChillActive?: boolean;
  selfChillTimer?: number;
  chilledTimer?: number;
  aimAngle?: number;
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

export const MIRELLA_CROSSFADE_DURATION = 0.15;

const CHAR_X = new THREE.Vector3(1, 0, 0);
const CHAR_Y = new THREE.Vector3(0, 1, 0);
const CHAR_Z = new THREE.Vector3(0, 0, 1);

export const MIRELLA_CLIP_MATCHERS: Record<MirellaAnimState, string[]> = {
  idle: ['idle', 'stand', 'breath'],
  run: ['run', 'running', 'sprint', 'walk'],
  cast_frost: ['frost', 'shard', 'cast', 'attack'],
  cast_freeze: ['freeze', 'ring', 'nova'],
  cast_pillar: ['pillar', 'slam', 'glacial'],
  cast_blizzard: ['blizzard', 'storm', 'tempest'],
  self_chill: ['chill', 'shiver', 'cold'],
  hit: ['hit', 'stagger', 'hurt'],
  die: ['die', 'death', 'fall'],
  victory: ['victory', 'win', 'cheer'],
};

export const MIRELLA_FIDGET_CLIP_MATCHERS: Record<MirellaIdleFidgetId, string[]> = {
  diplomatic_hand_warming: ['idle_fidget_hand_warming', 'idle_fidget_handwarming', 'hand_warming'],
  tiara_adjustment: ['idle_fidget_tiara_adjustment', 'idle_fidget_tiara', 'tiara_adjustment'],
  collar_retreat: ['idle_fidget_collar_retreat', 'idle_fidget_collar', 'collar_retreat'],
  polite_windup_chatter: ['idle_fidget_windup_chatter', 'idle_fidget_chatter', 'windup_chatter'],
  royal_tea_service: [
    'idle_fidget_royal_tea_service',
    'idle_fidget_tea_service',
    'idle_fidget_tea',
    'royal_tea_service',
  ],
};

/**
 * 9-state skeletal animation controller for Brrr-gitta ("The Royal Ice-Cube").
 * Calibrated specifically for Brrr-gitta's unarmed A-pose humanoid skeleton:
 * - Zero A/T-pose on spawn: enters regal cold-hunched `idle` immediately on frame 0
 * - Smooth 0.15s quaternion slerp crossfading across all 9 states
 * - Clean arm clearance around her thick front-draped platinum braid and oversized wolf-fur collar
 * - Hybrid embedded Mixamo `Running` clip for straight forward sprints + 8-way procedural winter stride
 * - Dedicated `self_chill` shiver state PLUS additive procedural upper-body shiver overlay while moving
 * - Zero per-frame heap allocations across all bone pose and VFX updates
 */
export class MirellaAnimationController {
  public readonly mode: RigAnimationMode;
  public readonly boneCount: number;
  public readonly rig: MirellaRig;

  private readonly bundle: MirellaInstanceBundle;
  private readonly mixer: THREE.AnimationMixer | null;
  private readonly clipActions: Map<MirellaAnimState, THREE.AnimationAction> = new Map();
  private readonly fidgetClipActions: Map<MirellaIdleFidgetId, THREE.AnimationAction> = new Map();
  private readonly boneRecords: Map<keyof HumanoidBoneMap, BoneRestRecord> = new Map();
  private readonly allBoneRecords: BoneRestRecord[] = [];

  private currentState: MirellaAnimState = 'idle';
  private stateElapsed = 0;
  private totalElapsed = 0;
  private transitionElapsed = MIRELLA_CROSSFADE_DURATION;
  private transitionStartHipsY = 0;
  private activeMixerState: MirellaAnimState | null = null;
  private readonly locomotion = new DirectionalLocomotionState();
  private usingProceduralRun = false;
  private castHandToggle: 'right' | 'left' = 'right';

  // Terry Pratchett deadpan comedic idle fidget scheduler state
  private previewMode = false;
  private idleStillnessTime = 0;
  private nextFidgetIndex = 0;
  private nextFidgetDelay = GAMEPLAY_FIDGET_DELAYS[0];
  private activeIdleFidget: MirellaIdleFidgetId | null = null;
  private idleFidgetElapsed = 0;
  private completedIdleFidgetCount = 0;

  // Pre-allocated scratch math & VFX cue objects (strictly zero per-frame allocations)
  private readonly _qStep = new THREE.Quaternion();
  private readonly _qTarget = new THREE.Quaternion();
  private readonly rigCue: MirellaRigCue = {
    breathBurst: 0,
    palmFrostBurst: 0,
    palmFrostHand: 'both',
    shiverFlakeBurst: 0,
    crownGlint: 0,
    castAnticipation: 0,
    showTeacup: false,
  };

  constructor(bundle: MirellaInstanceBundle, rig: MirellaRig) {
    if (!bundle.isRigged || bundle.boneCount === 0) {
      throw new Error(
        '[MirellaAnimationController] Cannot initialize without a rigged skeleton (boneCount === 0).'
      );
    }

    this.bundle = bundle;
    this.rig = rig;
    this.boneCount = bundle.boneCount;
    this.mode = bundle.animationMode;

    // 1. Capture exact bind-pose quaternions & character-space local axes for every bone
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

    (Object.keys(bundle.bones) as (keyof HumanoidBoneMap)[]).forEach((key) => {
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
    this.transitionStartHipsY = hipsRec ? hipsRec.restPos.y : 0;

    // 2. Bind embedded Mixamo clips (`Running`, `Walking`, etc.) if present
    if (bundle.animations && bundle.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(bundle.modelRoot);
      this.bindEmbeddedClips(bundle.animations);
    } else {
      this.mixer = null;
    }

    // 3. Immediately enter regal winter `idle` pose on frame 0 (never render raw A-pose)
    this.applyImmediateIdlePose();

    console.log(
      `[MirellaAnimationController] Initialized Brrr-gitta rig: bones=${this.boneCount}, mode="${this.mode}", boundClips=[${Array.from(this.clipActions.keys()).join(', ')}]`
    );
  }

  private bindEmbeddedClips(clips: THREE.AnimationClip[]): void {
    if (!this.mixer) return;
    (Object.keys(MIRELLA_CLIP_MATCHERS) as MirellaAnimState[]).forEach((state) => {
      const patterns = MIRELLA_CLIP_MATCHERS[state];
      const match = clips.find((clip) => {
        const lower = (clip.name || '').toLowerCase();
        // Avoid matching Idle_Fidget_* clips as the base looping idle clip
        if (state === 'idle' && lower.includes('fidget')) return false;
        return patterns.some((p) => lower.includes(p));
      });
      if (match && this.mixer) {
        const action = this.mixer.clipAction(match);
        if (state !== 'idle' && state !== 'run' && state !== 'self_chill') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = state === 'die' || state === 'victory';
        }
        this.clipActions.set(state, action);
      }
    });

    (Object.keys(MIRELLA_FIDGET_CLIP_MATCHERS) as MirellaIdleFidgetId[]).forEach((fidgetId) => {
      const patterns = MIRELLA_FIDGET_CLIP_MATCHERS[fidgetId];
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

  private applyImmediateIdlePose(): void {
    this.currentState = 'idle';
    this.stateElapsed = 0;
    this.transitionElapsed = MIRELLA_CROSSFADE_DURATION;
    this.evaluateProceduralPose('idle', 0, 0);
    this.bundle.root.updateMatrixWorld(true);
    this.rig.updateEffects(0, false, 0, false, 'both');
  }

  public getState(): MirellaAnimState {
    return this.currentState;
  }

  public getStateElapsed(): number {
    return this.stateElapsed;
  }

  public getTransitionProgress(): number {
    return Math.min(1, this.transitionElapsed / MIRELLA_CROSSFADE_DURATION);
  }

  public getLocomotionDirection(): LocomotionDirection {
    return this.locomotion.direction;
  }

  public getActiveCastHand(): 'left' | 'right' {
    return this.castHandToggle;
  }

  public getActiveIdleFidget(): MirellaIdleFidgetId | null {
    return this.activeIdleFidget;
  }

  public getIdleFidgetProgress(): number {
    if (!this.activeIdleFidget) return 0;
    const dur = MIRELLA_IDLE_FIDGET_DURATIONS[this.activeIdleFidget];
    return dur > 0 ? clamp01(this.idleFidgetElapsed / dur) : 0;
  }

  public getCompletedIdleFidgetCount(): number {
    return this.completedIdleFidgetCount;
  }

  /**
   * Enables brisker comedic idle pacing for the 3D character-select preview stage
   * so players immediately see Princess Brrr-gitta's deadpan routines.
   */
  public setPreviewMode(enabled: boolean): void {
    this.previewMode = enabled;
    const table = enabled ? PREVIEW_FIDGET_DELAYS : GAMEPLAY_FIDGET_DELAYS;
    this.nextFidgetDelay = table[this.nextFidgetIndex % table.length];
  }

  /**
   * Resets idle stillness timer (e.g., when re-selecting Brrr-gitta in HeroPreviewStage)
   * without popping her pose.
   */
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
    this.rigCue.breathBurst = 0;
    this.rigCue.palmFrostBurst = 0;
    this.rigCue.palmFrostHand = 'both';
    this.rigCue.shiverFlakeBurst = 0;
    this.rigCue.crownGlint = 0;
    this.rigCue.castAnticipation = 0;
    this.rigCue.showTeacup = false;
  }

  private cancelIdleFidget(): void {
    this.activeIdleFidget = null;
    this.idleFidgetElapsed = 0;
    this.idleStillnessTime = 0;
  }

  private updateIdleFidgetScheduler(dt: number, selfChillActive: boolean): void {
    if (this.currentState !== 'idle' || selfChillActive) {
      this.cancelIdleFidget();
      return;
    }

    if (this.activeIdleFidget) {
      this.idleFidgetElapsed += dt;
      const duration = MIRELLA_IDLE_FIDGET_DURATIONS[this.activeIdleFidget];
      if (this.idleFidgetElapsed >= duration) {
        this.activeIdleFidget = null;
        this.idleFidgetElapsed = 0;
        this.idleStillnessTime = 0;
        this.completedIdleFidgetCount++;
        this.nextFidgetIndex = (this.nextFidgetIndex + 1) % MIRELLA_IDLE_FIDGET_ORDER.length;
        const table = this.previewMode ? PREVIEW_FIDGET_DELAYS : GAMEPLAY_FIDGET_DELAYS;
        this.nextFidgetDelay = table[this.nextFidgetIndex % table.length];
      }
      return;
    }

    this.idleStillnessTime += dt;
    if (this.idleStillnessTime >= this.nextFidgetDelay) {
      this.activeIdleFidget = MIRELLA_IDLE_FIDGET_ORDER[this.nextFidgetIndex];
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

  public static isSelfChillActive(input: MirellaSyncInput): boolean {
    return Boolean(
      input.selfChillActive ||
        input.animState === 'self_chill' ||
        (input.selfChillTimer ?? 0) > 0 ||
        (input.chilledTimer ?? 0) > 0
    );
  }

  /**
   * Maps authoritative server snapshot state to one of Brrr-gitta's 9 animation states.
   */
  public static resolveStateFromPlayer(input: MirellaSyncInput): MirellaAnimState {
    if (
      input.hp <= 0 ||
      input.respawnTimer > 0 ||
      input.animState === 'die' ||
      input.animState === 'dead'
    ) {
      return 'die';
    }
    if (input.animState === 'victory' || input.animState === 'extracted') {
      return 'victory';
    }
    if (input.animState === 'hit' || input.animState === 'knockback') {
      return 'hit';
    }
    if (input.animState === 'cast_blizzard') {
      return 'cast_blizzard';
    }
    if (input.animState === 'cast_pillar' || input.animState === 'skill_slam') {
      return 'cast_pillar';
    }
    if (input.animState === 'cast_freeze') {
      return 'cast_freeze';
    }
    if (
      input.animState === 'cast_frost' ||
      input.animState === 'cast' ||
      input.animState === 'attack_light' ||
      input.animState === 'attack_heavy' ||
      input.animState === 'attack'
    ) {
      return 'cast_frost';
    }
    const speed = Math.hypot(input.vx, input.vz);
    if (speed > 0.1 || input.animState === 'run') {
      return 'run';
    }
    if (MirellaAnimationController.isSelfChillActive(input)) {
      return 'self_chill';
    }
    return 'idle';
  }

  public transitionTo(nextState: MirellaAnimState): void {
    if (nextState === this.currentState) return;

    const prevState = this.currentState;
    this.usingProceduralRun = false;
    this.snapshotBonesForCrossfade();

    if (prevState === 'idle' && nextState !== 'idle') {
      this.cancelIdleFidget();
    }

    if (nextState === 'cast_frost') {
      this.castHandToggle = this.castHandToggle === 'right' ? 'left' : 'right';
    }

    if (this.activeMixerState && this.mixer) {
      const prevAction = this.clipActions.get(this.activeMixerState);
      if (prevAction && nextState !== this.activeMixerState) {
        if (this.mode === 'clip-based' && this.clipActions.has(nextState)) {
          const nextAction = this.clipActions.get(nextState)!;
          nextAction.reset().play();
          prevAction.crossFadeTo(nextAction, MIRELLA_CROSSFADE_DURATION, false);
          this.activeMixerState = nextState;
        } else {
          prevAction.stop();
          this.activeMixerState = null;
        }
      }
    }

    const nextAction = this.clipActions.get(nextState);
    if (nextAction && this.mixer && (this.mode === 'clip-based' || nextState === 'run')) {
      nextAction.reset().setEffectiveWeight(1).play();
      this.activeMixerState = nextState;
    }

    this.currentState = nextState;
    this.stateElapsed = 0;
    this.transitionElapsed = 0;

    // Cleanly reset posture & thaw Self-Chill on Fountain respawn
    if (prevState === 'die' && nextState !== 'die') {
      this.rig.setSelfChillImmediate(0);
      const hipsRec = this.boneRecords.get('hips');
      if (hipsRec) {
        hipsRec.bone.position.copy(hipsRec.restPos);
        this.transitionStartHipsY = hipsRec.restPos.y;
      }
    }
  }

  public update(dt: number, input: MirellaSyncInput): void {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.totalElapsed += safeDt;

    const targetState = MirellaAnimationController.resolveStateFromPlayer(input);
    const prevState = this.currentState;
    if (targetState !== this.currentState) {
      this.transitionTo(targetState);
    }

    this.locomotion.update(
      safeDt,
      input.vx,
      input.vz,
      input.aimAngle ?? 0,
      this.currentState === 'run'
    );

    const canUseHybridMixerRun =
      this.mode !== 'clip-based' &&
      Boolean(this.mixer) &&
      this.activeMixerState === 'run' &&
      this.currentState === 'run' &&
      this.clipActions.has('run');
    const wantProceduralDirRun = canUseHybridMixerRun && !this.locomotion.isPureForward();
    if (canUseHybridMixerRun && wantProceduralDirRun !== this.usingProceduralRun) {
      this.usingProceduralRun = wantProceduralDirRun;
      if (prevState === this.currentState) {
        this.snapshotBonesForCrossfade();
      }
    }

    this.stateElapsed += safeDt;
    this.transitionElapsed = Math.min(
      MIRELLA_CROSSFADE_DURATION,
      this.transitionElapsed + safeDt
    );

    const selfChillActive = MirellaAnimationController.isSelfChillActive(input);
    const isDead = this.currentState === 'die';

    this.resetRigCue();
    this.updateIdleFidgetScheduler(safeDt, selfChillActive);

    if (this.mode === 'clip-based' && this.mixer && this.activeMixerState === this.currentState) {
      this.mixer.update(safeDt);
    } else if (canUseHybridMixerRun && !this.usingProceduralRun) {
      // Slightly slower stride cadence when self-chilled so slowdown reads visually
      const runRate = selfChillActive ? 0.88 : 1.05;
      this.mixer!.update(safeDt * runRate);
      // Keep shoulders lightly bundled and clear of her wolf-fur collar during forward sprint
      this.applyAdditionalCharRotation('spine', 0.08, 0, 0);
      this.applyAdditionalCharRotation('leftShoulder', 0, 0, 0.06);
      this.applyAdditionalCharRotation('rightShoulder', 0, 0, -0.06);
      this.applyCrossfadeBlend();
    } else {
      this.evaluateProceduralPose(this.currentState, this.stateElapsed, this.totalElapsed);
      this.applyCrossfadeBlend();
    }

    // Layer subtle procedural upper-body shiver jitter during Self-Chill even while running/idling
    const chillLevel = this.rig.getSelfChillLevel();
    if (!isDead && chillLevel > 0.04 && this.currentState !== 'self_chill') {
      this.applyAdditiveSelfChillShiver(this.totalElapsed, chillLevel);
    }

    let castIntensity = 0.0;
    if (this.currentState === 'cast_frost') {
      // Ramp up sharply on anticipation -> peak on release -> crisp trail-off
      castIntensity = this.stateElapsed < 0.07 ? 0.68 : Math.max(0.25, 1.0 - (this.stateElapsed - 0.07) * 2.2);
    } else if (this.currentState === 'cast_freeze') {
      castIntensity = this.stateElapsed < 0.13 ? 0.78 : 1.0;
    } else if (this.currentState === 'cast_pillar') {
      castIntensity = this.stateElapsed < 0.17 ? 0.82 : 1.0;
    } else if (this.currentState === 'cast_blizzard') {
      castIntensity = 1.0;
    } else if (this.currentState === 'victory') {
      castIntensity = 0.68;
    }

    const castHand: 'left' | 'right' | 'both' =
      this.currentState === 'cast_frost'
        ? this.castHandToggle
        : this.currentState === 'victory'
          ? 'right'
          : 'both';

    this.bundle.root.updateMatrixWorld(true);
    this.rig.updateEffects(safeDt, selfChillActive, castIntensity, isDead, castHand, this.rigCue);
  }

  private applyAdditiveSelfChillShiver(totalTime: number, weight: number): void {
    const jitter = Math.sin(totalTime * 34.0) * 0.032 * weight;
    const shoulderLift = 0.11 * weight;
    this.applyAdditionalCharRotation('spine2', 0.06 * weight, jitter * 0.7, jitter * 0.45);
    this.applyAdditionalCharRotation('leftShoulder', 0, 0, shoulderLift + jitter * 0.6);
    this.applyAdditionalCharRotation('rightShoulder', 0, 0, -shoulderLift - jitter * 0.6);
    this.applyAdditionalCharRotation('head', 0.06 * weight, -jitter * 0.5, jitter * 0.35);
  }

  private applyCrossfadeBlend(): void {
    if (this.transitionElapsed >= MIRELLA_CROSSFADE_DURATION) return;

    const rawT = this.transitionElapsed / MIRELLA_CROSSFADE_DURATION;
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
    key: keyof HumanoidBoneMap,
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
    key: keyof HumanoidBoneMap,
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

  /**
   * Smoothly slerps a bone from its current pose (e.g., base regal idle) toward a calibrated
   * target character-space rotation `(rx, ry, rz)` by `weight` in `[0..1]`, with zero allocations.
   */
  private blendBoneCharRotation(
    key: keyof HumanoidBoneMap,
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

  /**
   * Evaluates procedural skeletal poses calibrated specifically for Brrr-gitta's A-pose skeleton:
   * - Arms start naturally angled ~64° downward; outward Z clearance (`leftArm rz >= -0.05`,
   *   `rightArm rz <= +0.05`) keeps quilted sleeves clear of her front platinum braid & fur collar.
   */
  private evaluateProceduralPose(
    state: MirellaAnimState,
    stateTime: number,
    totalTime: number
  ): void {
    this.resetAllBonesToRest();

    if (state === 'idle') {
      // Regal hypothermic Scandinavian princess stance: deadpan Haunted Mansion composure
      const breath = Math.sin(totalTime * 1.95);
      const secondaryBreath = Math.sin(totalTime * 1.95 - 0.55);
      const weightShift = Math.sin(totalTime * 0.52);
      const glance = Math.sin(totalTime * 0.62) * 0.075;

      this.setHipsHeightOffset(breath * 0.011);
      this.setBoneCharRotation('hips', 0.01, 0.045 + weightShift * 0.025, weightShift * 0.018);
      this.setBoneCharRotation('spine', 0.035 + breath * 0.016, -0.045 - weightShift * 0.02, -weightShift * 0.014);
      this.setBoneCharRotation('spine1', 0.028 + secondaryBreath * 0.012, 0, 0);
      this.setBoneCharRotation('spine2', 0.025 + secondaryBreath * 0.01, 0, 0);
      this.setBoneCharRotation('neck', -0.02, 0, 0);
      // Aristocratic chin-up bearing despite freezing cold
      this.setBoneCharRotation('head', -0.065 + secondaryBreath * 0.014, glance, -weightShift * 0.015);

      // Shoulders subtly lifted for warmth without pinching her oversized white wolf-fur collar
      this.setBoneCharRotation('leftShoulder', 0, 0, 0.085 + breath * 0.012);
      this.setBoneCharRotation('rightShoulder', 0, 0, -0.085 - breath * 0.012);

      // Bare palms gracefully forward-poised (clear of front platinum braid & fur collar)
      this.setBoneCharRotation('leftArm', -0.35 + breath * 0.028, 0.08, 0.075);
      this.setBoneCharRotation('leftForeArm', -0.58 + secondaryBreath * 0.035, 0.16, 0.04);
      this.setBoneCharRotation('leftHand', 0.16 + secondaryBreath * 0.02, 0, 0);

      this.setBoneCharRotation('rightArm', -0.42 - breath * 0.028, -0.08, -0.075);
      this.setBoneCharRotation('rightForeArm', -0.66 - secondaryBreath * 0.035, -0.16, -0.04);
      this.setBoneCharRotation('rightHand', 0.2 - secondaryBreath * 0.02, 0, 0);

      // Poised winter-boot courtly footing with subtle weight transfer
      this.setBoneCharRotation('leftUpLeg', -0.04 - weightShift * 0.015, 0.055, 0.025);
      this.setBoneCharRotation('leftLeg', 0.06 + Math.max(0, weightShift) * 0.02, 0, 0);
      this.setBoneCharRotation('rightUpLeg', -0.03 + weightShift * 0.015, -0.055, -0.025);
      this.setBoneCharRotation('rightLeg', 0.05 + Math.max(0, -weightShift) * 0.02, 0, 0);

      if (this.activeIdleFidget) {
        this.applyIdleFidgetPose(this.activeIdleFidget, this.idleFidgetElapsed);
      }
      return;
    }

    if (state === 'run') {
      // Bundled winter stride with full 8-way directional strafing, backpedaling & tiara stabilization
      const p = this.locomotion.stridePhase;
      const swing = Math.sin(p);
      const cosP = Math.cos(p);
      const bounce = Math.abs(cosP);
      const f = this.locomotion.forward;
      const r = this.locomotion.right;
      const absR = Math.abs(r);

      const lowerYaw = this.locomotion.hipYaw;
      const upperCounterYaw = -lowerYaw * 0.78;
      const strideSign = f < -0.25 ? -1 : 1;
      const strideAmp = (0.46 + 0.15 * Math.abs(f)) * strideSign;
      const lateralStep = r * 0.22 * swing;

      this.setHipsHeightOffset(-0.032 + bounce * 0.054);
      this.setBoneCharRotation(
        'hips',
        0.055 + this.locomotion.leanPitch * 0.36,
        lowerYaw + swing * 0.06,
        -r * 0.065 + swing * 0.025
      );
      this.setBoneCharRotation(
        'spine',
        0.125 + this.locomotion.leanPitch * 0.68,
        upperCounterYaw * 0.58 + swing * 0.085,
        r * 0.042 - swing * 0.02
      );
      this.setBoneCharRotation('spine1', 0.04, upperCounterYaw * 0.22 + swing * 0.04, 0);
      this.setBoneCharRotation('spine2', 0.05, upperCounterYaw * 0.28 - swing * 0.03, 0);
      // Dignified head stabilization so her silver-and-sapphire tiara glides steadily
      this.setBoneCharRotation('neck', -0.04, 0, 0);
      this.setBoneCharRotation('head', -0.12 - bounce * 0.025, -swing * 0.05, -r * 0.025);

      this.setBoneCharRotation('leftShoulder', 0, -swing * 0.04, 0.08 + Math.max(0, swing) * 0.03);
      this.setBoneCharRotation('rightShoulder', 0, swing * 0.04, -0.08 - Math.max(0, -swing) * 0.03);

      // Bundled arm swing kept slightly outward (rz ±0.11) to avoid clipping fur collar & front braid
      this.setBoneCharRotation('leftArm', -0.28 + swing * 0.38, 0.04, 0.11);
      this.setBoneCharRotation('leftForeArm', -0.58 - Math.max(0, swing) * 0.22, 0.09, 0);
      this.setBoneCharRotation('leftHand', 0.12, 0, 0);

      this.setBoneCharRotation('rightArm', -0.28 - swing * 0.38, -0.04, -0.11);
      this.setBoneCharRotation('rightForeArm', -0.58 - Math.max(0, -swing) * 0.22, -0.09, 0);
      this.setBoneCharRotation('rightHand', 0.12, 0, 0);

      // Winter-boot stride legs with ankle toe-off & heel strike
      this.setBoneCharRotation('leftUpLeg', -swing * strideAmp, 0, 0.04 + lateralStep + absR * 0.04);
      this.setBoneCharRotation('leftLeg', Math.max(0.06, swing * 0.58 * strideSign + 0.16), 0, 0);
      this.setBoneCharRotation('leftFoot', -swing * 0.22 * strideSign, 0, 0);

      this.setBoneCharRotation('rightUpLeg', swing * strideAmp, 0, -0.04 - lateralStep - absR * 0.04);
      this.setBoneCharRotation('rightLeg', Math.max(0.06, -swing * 0.58 * strideSign + 0.16), 0, 0);
      this.setBoneCharRotation('rightFoot', swing * 0.22 * strideSign, 0, 0);
      return;
    }

    if (state === 'cast_frost') {
      // Crisp 3-phase bare-palm frost lance thrust (Ice Shard): coil -> snap thrust -> regal follow-through
      const isRight = this.castHandToggle === 'right';
      const dir = isRight ? 1 : -1;

      const coil = bell(stateTime, 0.0, 0.04, 0.065, 0.1);
      const thrust =
        stateTime < 0.06
          ? 0
          : stateTime < 0.14
            ? easeOutCubic((stateTime - 0.06) / 0.08)
            : Math.max(0, 1 - easeInOutSine((stateTime - 0.14) / 0.18));
      const followFlick = bell(stateTime, 0.12, 0.17, 0.21, 0.3);

      this.rigCue.castAnticipation = coil;
      this.rigCue.palmFrostBurst = bell(stateTime, 0.08, 0.13, 0.18, 0.26) * 0.75;
      this.rigCue.palmFrostHand = this.castHandToggle;

      this.setHipsHeightOffset(-0.028 * thrust + 0.01 * coil);
      this.setBoneCharRotation('hips', 0.03 * thrust, (-0.12 * coil + 0.16 * thrust) * dir, 0);
      this.setBoneCharRotation('spine', 0.09 * thrust - 0.04 * coil, (-0.18 * coil + 0.26 * thrust) * dir, 0);
      this.setBoneCharRotation('spine2', 0.05 * thrust, (-0.1 * coil + 0.18 * thrust) * dir, 0);
      // Eyes stay locked deadpan on target while torso coils and snaps
      this.setBoneCharRotation('head', -0.07, (0.2 * coil - 0.28 * thrust) * dir, 0);

      this.setBoneCharRotation('leftShoulder', 0, 0, 0.08 + (isRight ? 0.04 * thrust : 0.08 * coil));
      this.setBoneCharRotation('rightShoulder', 0, 0, -0.08 - (isRight ? 0.08 * coil : 0.04 * thrust));

      if (isRight) {
        // Right palm coils back then thrusts cleanly forward toward +Z
        this.setBoneCharRotation('rightArm', -0.36 + 0.28 * coil - 1.12 * thrust, 0.14 * coil - 0.12 * thrust, -0.2);
        this.setBoneCharRotation('rightForeArm', -0.68 * coil - 0.14 - 0.28 * (1 - thrust), -0.1 * coil, 0);
        this.setBoneCharRotation('rightHand', -0.18 * coil + 0.54 * thrust + 0.16 * followFlick, 0, 0);
        // Left arm counterbalances poised outward-low
        this.setBoneCharRotation('leftArm', -0.32 - 0.18 * coil + 0.24 * thrust, 0.1, 0.18 + 0.08 * thrust);
        this.setBoneCharRotation('leftForeArm', -0.52 + 0.1 * thrust, 0.14, 0);
        this.setBoneCharRotation('leftHand', 0.18, 0, 0);
        // Subtle forward weight lunge
        this.setBoneCharRotation('leftUpLeg', -0.12 * thrust - 0.04, 0.05, 0.03);
        this.setBoneCharRotation('leftLeg', 0.16 * thrust + 0.06, 0, 0);
        this.setBoneCharRotation('rightUpLeg', 0.08 * thrust - 0.03, -0.05, -0.02);
        this.setBoneCharRotation('rightLeg', 0.08, 0, 0);
      } else {
        // Left palm coils back then thrusts cleanly forward toward +Z
        this.setBoneCharRotation('leftArm', -0.36 + 0.28 * coil - 1.12 * thrust, -0.14 * coil + 0.12 * thrust, 0.2);
        this.setBoneCharRotation('leftForeArm', -0.68 * coil - 0.14 - 0.28 * (1 - thrust), 0.1 * coil, 0);
        this.setBoneCharRotation('leftHand', -0.18 * coil + 0.54 * thrust + 0.16 * followFlick, 0, 0);
        // Right arm counterbalances poised outward-low
        this.setBoneCharRotation('rightArm', -0.32 - 0.18 * coil + 0.24 * thrust, -0.1, -0.18 - 0.08 * thrust);
        this.setBoneCharRotation('rightForeArm', -0.52 + 0.1 * thrust, -0.14, 0);
        this.setBoneCharRotation('rightHand', 0.18, 0, 0);
        // Subtle forward weight lunge
        this.setBoneCharRotation('rightUpLeg', -0.12 * thrust - 0.04, -0.05, -0.03);
        this.setBoneCharRotation('rightLeg', 0.16 * thrust + 0.06, 0, 0);
        this.setBoneCharRotation('leftUpLeg', 0.08 * thrust - 0.03, 0.05, 0.02);
        this.setBoneCharRotation('leftLeg', 0.08, 0, 0);
      }
      return;
    }

    if (state === 'cast_freeze') {
      // Q Frost Ring: deep dual-palm gather anticipation -> expansive radial frost release & reverberation
      const gatherDuration = 0.13;
      if (stateTime <= gatherDuration) {
        const g = easeInOutSine(stateTime / gatherDuration);
        this.rigCue.castAnticipation = g;
        this.setHipsHeightOffset(-0.055 * g);
        this.setBoneCharRotation('hips', 0.05 * g, 0, 0);
        this.setBoneCharRotation('spine', 0.15 * g, 0, 0);
        this.setBoneCharRotation('spine2', 0.08 * g, 0, 0);
        this.setBoneCharRotation('head', -0.05 + 0.04 * g, 0, 0);
        this.setBoneCharRotation('leftShoulder', 0, 0, 0.14 * g + 0.06);
        this.setBoneCharRotation('rightShoulder', 0, 0, -0.14 * g - 0.06);
        // Gather palms cleanly in front of chest (outside front platinum braid)
        this.setBoneCharRotation('leftArm', -0.82 * g - 0.26, 0.22 * g, 0.15);
        this.setBoneCharRotation('leftForeArm', -0.82 * g - 0.1, 0.24 * g, 0);
        this.setBoneCharRotation('leftHand', -0.12 * g, 0, 0);
        this.setBoneCharRotation('rightArm', -0.82 * g - 0.26, -0.22 * g, -0.15);
        this.setBoneCharRotation('rightForeArm', -0.82 * g - 0.1, -0.24 * g, 0);
        this.setBoneCharRotation('rightHand', -0.12 * g, 0, 0);
        this.setBoneCharRotation('leftUpLeg', -0.14 * g, 0.06, 0.04);
        this.setBoneCharRotation('leftLeg', 0.22 * g, 0, 0);
        this.setBoneCharRotation('rightUpLeg', -0.14 * g, -0.06, -0.04);
        this.setBoneCharRotation('rightLeg', 0.22 * g, 0, 0);
      } else {
        const relT = clamp01((stateTime - gatherDuration) / 0.24);
        const ease = easeOutCubic(relT);
        const settle = smoothstep(0.28, 0.48, stateTime);
        const pulse = Math.sin(stateTime * 24.0) * 0.045 * (1 - settle * 0.7);
        this.rigCue.palmFrostBurst = Math.max(0, 1 - relT * 0.7);
        this.rigCue.palmFrostHand = 'both';

        this.setHipsHeightOffset(0.038 * ease * (1 - settle * 0.5));
        this.setBoneCharRotation('spine', -0.14 * ease * (1 - settle * 0.45), 0, 0);
        this.setBoneCharRotation('spine2', -0.09 * ease * (1 - settle * 0.45), 0, 0);
        this.setBoneCharRotation('head', -0.19 * ease * (1 - settle * 0.4), 0, 0);
        this.setBoneCharRotation('leftShoulder', 0, 0, 0.05);
        this.setBoneCharRotation('rightShoulder', 0, 0, -0.05);

        // Thrust BOTH open bare palms wide outward-forward to radiate Frost Ring
        this.setBoneCharRotation('leftArm', (-1.34 * ease - 0.22) * (1 - settle * 0.25), 0.3 * ease, 0.44 * ease + 0.1 + pulse);
        this.setBoneCharRotation('leftForeArm', -0.16 - 0.14 * settle, 0, 0);
        this.setBoneCharRotation('leftHand', 0.56 * ease, 0, 0);

        this.setBoneCharRotation('rightArm', (-1.34 * ease - 0.22) * (1 - settle * 0.25), -0.3 * ease, -0.44 * ease - 0.1 - pulse);
        this.setBoneCharRotation('rightForeArm', -0.16 - 0.14 * settle, 0, 0);
        this.setBoneCharRotation('rightHand', 0.56 * ease, 0, 0);

        this.setBoneCharRotation('leftUpLeg', -0.06, 0.08, 0.06 * ease);
        this.setBoneCharRotation('leftLeg', 0.08, 0, 0);
        this.setBoneCharRotation('rightUpLeg', -0.06, -0.08, -0.06 * ease);
        this.setBoneCharRotation('rightLeg', 0.08, 0, 0);
      }
      return;
    }

    if (state === 'cast_blizzard') {
      // R Blizzard: commanding skyward figure-8 storm weave with regal braced stance
      const lift = easeOutCubic(stateTime / 0.18);
      const swirl = stateTime * 10.5;
      const orbX = Math.sin(swirl) * 0.25;
      const orbZ = Math.cos(swirl * 0.5) * 0.22;
      const pulse = Math.sin(swirl * 2.0) * 0.06;

      this.rigCue.castAnticipation = Math.max(0, 1 - stateTime / 0.18);
      this.rigCue.palmFrostBurst = 0.72 + Math.sin(swirl) * 0.2;
      this.rigCue.palmFrostHand = 'both';
      this.rigCue.crownGlint = 0.45 * lift;

      this.setHipsHeightOffset(0.055 * lift + pulse * 0.15);
      this.setBoneCharRotation('hips', -0.045 * lift, orbX * 0.36, orbZ * 0.12);
      this.setBoneCharRotation('spine', -0.19 * lift, orbX * 0.48, orbZ * 0.24);
      this.setBoneCharRotation('spine1', -0.06 * lift, -orbX * 0.15, 0);
      this.setBoneCharRotation('spine2', -0.12 * lift, -orbX * 0.32, 0);
      this.setBoneCharRotation('head', -0.3 * lift, orbX * 0.24, -orbZ * 0.14);
      this.setBoneCharRotation('leftShoulder', 0, 0, 0.1 * lift);
      this.setBoneCharRotation('rightShoulder', 0, 0, -0.1 * lift);

      // Both arms raised high skyward in counter-phase storm weave, wide clear of collar & tiara
      this.setBoneCharRotation('leftArm', (-2.18 + orbZ * 0.52) * lift, 0.24 + orbX, 0.44 + pulse);
      this.setBoneCharRotation('leftForeArm', -0.34 + orbZ * 0.26, 0.22, 0);
      this.setBoneCharRotation('leftHand', 0.42, orbX * 1.1, 0);

      this.setBoneCharRotation('rightArm', (-2.18 - orbZ * 0.52) * lift, -0.24 + orbX, -0.44 - pulse);
      this.setBoneCharRotation('rightForeArm', -0.34 - orbZ * 0.26, -0.22, 0);
      this.setBoneCharRotation('rightHand', 0.42, -orbX * 1.1, 0);

      // Wide braced winter-boot stance
      this.setBoneCharRotation('leftUpLeg', -0.14 * lift, 0.09, 0.06);
      this.setBoneCharRotation('leftLeg', 0.22 * lift, 0, 0);
      this.setBoneCharRotation('rightUpLeg', -0.14 * lift, -0.09, -0.06);
      this.setBoneCharRotation('rightLeg', 0.22 * lift, 0, 0);
      return;
    }

    if (state === 'cast_pillar') {
      // W Glacial Pillar Slam: regal overhead summon lift -> heavy kinetic slam -> grounded rebound
      const liftDuration = 0.16;
      if (stateTime < liftDuration) {
        const easeLift = easeOutCubic(stateTime / liftDuration);
        this.rigCue.castAnticipation = easeLift;
        this.setHipsHeightOffset(0.05 * easeLift);
        this.setBoneCharRotation('hips', -0.04 * easeLift, 0, 0);
        this.setBoneCharRotation('spine', -0.16 * easeLift, 0, 0);
        this.setBoneCharRotation('spine2', -0.08 * easeLift, 0, 0);
        this.setBoneCharRotation('head', -0.24 * easeLift, 0, 0);
        this.setBoneCharRotation('leftShoulder', 0, 0, 0.1 * easeLift);
        this.setBoneCharRotation('rightShoulder', 0, 0, -0.1 * easeLift);
        // Wide overhead arc clear of wolf-fur collar and tiara
        this.setBoneCharRotation('leftArm', -2.18 * easeLift, 0.14, 0.42);
        this.setBoneCharRotation('leftForeArm', -0.22 * easeLift, 0, 0);
        this.setBoneCharRotation('leftHand', 0.25 * easeLift, 0, 0);
        this.setBoneCharRotation('rightArm', -2.18 * easeLift, -0.14, -0.42);
        this.setBoneCharRotation('rightForeArm', -0.22 * easeLift, 0, 0);
        this.setBoneCharRotation('rightHand', 0.25 * easeLift, 0, 0);
      } else {
        const slamT = clamp01((stateTime - liftDuration) / 0.15);
        const easeSlam = easeOutCubic(slamT);
        const rebound = bell(stateTime, 0.3, 0.36, 0.4, 0.48) * 0.08;
        this.rigCue.palmFrostBurst = bell(stateTime, 0.17, 0.24, 0.31, 0.42);
        this.rigCue.palmFrostHand = 'both';

        this.setHipsHeightOffset(0.05 - 0.14 * easeSlam + rebound * 0.25);
        this.setBoneCharRotation('hips', 0.06 * easeSlam, 0, 0);
        this.setBoneCharRotation('spine', -0.16 + 0.48 * easeSlam - rebound, 0, 0);
        this.setBoneCharRotation('spine2', 0.12 * easeSlam - rebound * 0.5, 0, 0);
        this.setBoneCharRotation('head', -0.24 + 0.32 * easeSlam, 0, 0);
        // Heavy downward bare-palm slam toward ground
        this.setBoneCharRotation('leftArm', -2.18 + 1.54 * easeSlam - rebound * 0.8, 0.08, 0.22);
        this.setBoneCharRotation('leftForeArm', -0.24, 0, 0);
        this.setBoneCharRotation('leftHand', 0.62 * easeSlam, 0, 0);

        this.setBoneCharRotation('rightArm', -2.18 + 1.54 * easeSlam - rebound * 0.8, -0.08, -0.22);
        this.setBoneCharRotation('rightForeArm', -0.24, 0, 0);
        this.setBoneCharRotation('rightHand', 0.62 * easeSlam, 0, 0);

        this.setBoneCharRotation('leftUpLeg', -0.25 * easeSlam, 0.06, 0.05);
        this.setBoneCharRotation('leftLeg', 0.32 * easeSlam, 0, 0);
        this.setBoneCharRotation('rightUpLeg', -0.25 * easeSlam, -0.06, -0.05);
        this.setBoneCharRotation('rightLeg', 0.32 * easeSlam, 0, 0);
      }
      return;
    }

    if (state === 'self_chill') {
      // Poor Circulation Self-Chill: hunched shoulders, rapid rhythmic shiver, warming bare hands near chest
      const shiver = Math.sin(totalTime * 34.0);
      const shiverSpike = 0.75 + 0.45 * Math.max(0, Math.sin(totalTime * 4.2));
      const rub = Math.sin(totalTime * 12.0);
      const footShift = Math.sin(totalTime * 3.1) * 0.03;

      this.setHipsHeightOffset(-0.032 + Math.abs(shiver) * 0.009 * shiverSpike);
      this.setBoneCharRotation('hips', 0.045, shiver * 0.028 * shiverSpike, footShift);
      this.setBoneCharRotation('spine', 0.165, shiver * 0.038 * shiverSpike, shiver * 0.022 - footShift * 0.6);
      this.setBoneCharRotation('spine1', 0.085, -shiver * 0.028 * shiverSpike, 0);
      this.setBoneCharRotation('spine2', 0.065, shiver * 0.048 * shiverSpike, shiver * 0.024);
      this.setBoneCharRotation('neck', 0.06, 0, 0);
      this.setBoneCharRotation(
        'head',
        0.12 + shiver * 0.028 * shiverSpike,
        -shiver * 0.045 * shiverSpike,
        shiver * 0.034
      );

      // Shoulders hunched high into plush white wolf-fur collar
      this.setBoneCharRotation('leftShoulder', 0, 0, 0.22 + shiver * 0.034 * shiverSpike);
      this.setBoneCharRotation('rightShoulder', 0, 0, -0.22 - shiver * 0.034 * shiverSpike);

      // Bare hands raised forward in front of her braid (rx = -0.78 keeps hands forward-clear of braid!)
      this.setBoneCharRotation('leftArm', -0.78 + rub * 0.065, 0.22, 0.085);
      this.setBoneCharRotation('leftForeArm', -0.9 - rub * 0.11, 0.35, 0.06);
      this.setBoneCharRotation('leftHand', 0.12 + rub * 0.14, 0, 0);

      this.setBoneCharRotation('rightArm', -0.78 - rub * 0.065, -0.22, -0.085);
      this.setBoneCharRotation('rightForeArm', -0.9 + rub * 0.11, -0.35, -0.06);
      this.setBoneCharRotation('rightHand', 0.12 - rub * 0.14, 0, 0);

      // Knees drawn slightly together against the chill with subtle weight shift
      this.setBoneCharRotation('leftUpLeg', -0.11 - footShift, 0.04, 0.02);
      this.setBoneCharRotation('leftLeg', 0.17, 0, 0);
      this.setBoneCharRotation('rightUpLeg', -0.11 + footShift, -0.04, -0.02);
      this.setBoneCharRotation('rightLeg', 0.17, 0, 0);
      return;
    }

    if (state === 'hit') {
      // Sharp whip-back stagger recoil followed by brisk offended royal recovery
      const recoil = stateTime < 0.09 ? easeOutCubic(stateTime / 0.09) : Math.max(0, 1 - easeInOutSine((stateTime - 0.09) / 0.19));
      const glareRecover = smoothstep(0.14, 0.26, stateTime);

      this.setHipsHeightOffset(-0.048 * recoil);
      this.setBoneCharRotation('hips', -0.08 * recoil, 0.08 * recoil, 0.04 * recoil);
      this.setBoneCharRotation('spine', -0.25 * recoil + 0.04 * glareRecover, 0.16 * recoil, 0.06 * recoil);
      this.setBoneCharRotation('spine2', -0.1 * recoil, 0.08 * recoil, 0);
      this.setBoneCharRotation('head', -0.22 * recoil - 0.08 * glareRecover, -0.18 * recoil, 0.1 * recoil);

      this.setBoneCharRotation('leftShoulder', 0, 0, 0.16 * recoil + 0.06);
      this.setBoneCharRotation('rightShoulder', 0, 0, -0.16 * recoil - 0.06);
      this.setBoneCharRotation('leftArm', -0.5 * recoil - 0.22, 0.12, 0.36 * recoil + 0.08);
      this.setBoneCharRotation('leftForeArm', -0.58, 0.1, 0);
      this.setBoneCharRotation('rightArm', -0.42 * recoil - 0.22, -0.12, -0.36 * recoil - 0.08);
      this.setBoneCharRotation('rightForeArm', -0.58, -0.1, 0);
      this.setBoneCharRotation('leftUpLeg', 0.1 * recoil - 0.04, 0.04, 0.03);
      this.setBoneCharRotation('leftLeg', 0.14 * recoil + 0.06, 0, 0);
      this.setBoneCharRotation('rightUpLeg', 0.06 * recoil - 0.03, -0.04, -0.03);
      this.setBoneCharRotation('rightLeg', 0.12 * recoil + 0.05, 0, 0);
      return;
    }

    if (state === 'victory') {
      // Regal triumphant princess flourish: poised tall, right palm raised shimmering with frost, tiara glinting
      const sway = Math.sin(totalTime * 2.1) * 0.04;
      const flourish = easeOutCubic(stateTime / 0.36);

      this.rigCue.crownGlint = 0.72 * flourish;
      this.rigCue.palmFrostBurst = 0.55 * flourish;
      this.rigCue.palmFrostHand = 'right';

      this.setHipsHeightOffset(0.025 * flourish);
      this.setBoneCharRotation('hips', -0.02 * flourish, 0.08 * flourish, -0.035 * flourish);
      this.setBoneCharRotation('spine', -0.07 * flourish, -0.1 * flourish, sway * 0.4 + 0.025 * flourish);
      this.setBoneCharRotation('spine2', -0.04 * flourish, -0.05 * flourish, 0);
      this.setBoneCharRotation('head', -0.14 * flourish, 0.1 * flourish, sway * 0.6);

      this.setBoneCharRotation('leftShoulder', 0, 0, 0.04);
      this.setBoneCharRotation('rightShoulder', 0, 0, -0.08 * flourish);

      // Right hand sweeps gracefully skyward with frost flourish (wide clear of collar & tiara)
      this.setBoneCharRotation('rightArm', -1.84 * flourish - 0.2, -0.16, -0.38 * flourish - 0.06);
      this.setBoneCharRotation('rightForeArm', -0.2 + sway * 0.4, -0.12, 0);
      this.setBoneCharRotation('rightHand', 0.38 * flourish, sway * 2.2, 0);

      // Left hand poised regally at hip/waist
      this.setBoneCharRotation('leftArm', -0.2, 0.14, 0.26);
      this.setBoneCharRotation('leftForeArm', -0.58, 0.22, 0);
      this.setBoneCharRotation('leftHand', 0.12, 0, 0);

      // Aristocratic weight-shifted victory footing
      this.setBoneCharRotation('leftUpLeg', -0.06 * flourish, 0.08, 0.04);
      this.setBoneCharRotation('leftLeg', 0.08 * flourish, 0, 0);
      this.setBoneCharRotation('rightUpLeg', -0.02, -0.06, -0.02);
      this.setBoneCharRotation('rightLeg', 0.04, 0, 0);
      return;
    }

    // state === 'die': Two-beat royal swoon/collapse onto floor, clamped cleanly on final frame until respawn
    const buckle = bell(stateTime, 0.0, 0.12, 0.18, 0.34);
    const fallT = smoothstep(0.08, 0.62, stateTime);
    const hipsRec = this.boneRecords.get('hips');
    const restY = hipsRec ? hipsRec.restPos.y : 0.9;

    this.setHipsHeightOffset(-0.08 * buckle - (restY - 0.16) * fallT);
    this.setBoneCharRotation('hips', -1.44 * fallT + 0.08 * buckle, 0.12 * fallT, 0.08 * fallT);
    this.setBoneCharRotation('spine', 0.18 * buckle - 0.12 * fallT, 0, 0);
    this.setBoneCharRotation('head', -0.12 * buckle + 0.18 * fallT, 0.24 * fallT, 0);

    // Brief hand-to-collar swoon before arms settle naturally outward on dungeon stone
    this.setBoneCharRotation('leftArm', -0.65 * buckle - 0.25 * fallT, 0.18 * buckle + 0.15 * fallT, 0.44 * fallT + 0.08);
    this.setBoneCharRotation('leftForeArm', -0.75 * buckle - 0.35 * fallT, 0, 0);
    this.setBoneCharRotation('rightArm', -0.55 * buckle - 0.22 * fallT, -0.18 * buckle - 0.15 * fallT, -0.44 * fallT - 0.08);
    this.setBoneCharRotation('rightForeArm', -0.65 * buckle - 0.35 * fallT, 0, 0);

    this.setBoneCharRotation('leftUpLeg', -0.22 * buckle + 0.08 * fallT, 0.1 * fallT, 0.12 * fallT);
    this.setBoneCharRotation('leftLeg', 0.38 * buckle + 0.14 * fallT, 0, 0);
    this.setBoneCharRotation('rightUpLeg', -0.18 * buckle + 0.06 * fallT, -0.12 * fallT, -0.14 * fallT);
    this.setBoneCharRotation('rightLeg', 0.34 * buckle + 0.18 * fallT, 0, 0);
  }

  /**
   * Evaluates Princess Brrr-gitta's 4 Terry Pratchett-style deadpan comedic idle routines
   * on top of her regal base `idle` pose with smooth crossfade envelopes and synchronized
   * `MirellaRigCue` VFX triggers.
   */
  private applyIdleFidgetPose(fidget: MirellaIdleFidgetId, t: number): void {
    if (fidget === 'diplomatic_hand_warming') {
      // 1. "The Diplomatic Hand-Warming" (4.4s):
      // Lifts both bare palms to breathAnchor -> exhales frost mist -> accidentally crystallizes
      // her own fingers -> stares in deadpan silent betrayal -> briskly shakes them out -> regal recovery.
      const liftW = bell(t, 0.0, 0.62, 1.55, 2.05);
      const inspectW = bell(t, 1.45, 1.72, 2.32, 2.62);
      const shakeW = bell(t, 2.32, 2.52, 3.25, 3.65);
      const recoverChin = bell(t, 3.4, 3.72, 4.05, 4.4);

      const exhaleBurst = bell(t, 0.68, 0.92, 1.38, 1.62);
      const frostCrystal = bell(t, 1.12, 1.32, 2.38, 2.85);
      const shakeFlakes = bell(t, 2.42, 2.6, 3.18, 3.5);

      this.rigCue.breathBurst = exhaleBurst;
      this.rigCue.palmFrostBurst = frostCrystal;
      this.rigCue.palmFrostHand = 'both';
      this.rigCue.shiverFlakeBurst = shakeFlakes * 0.75;

      // Phase A: Regal lift of both bare palms to mouth (breathAnchor), elbows clear of braid
      if (liftW > 0) {
        const dipBreath = bell(t, 0.65, 0.95, 1.35, 1.6);
        this.blendBoneCharRotation('spine', -0.02 + 0.03 * dipBreath, 0, 0, liftW);
        this.blendBoneCharRotation('head', -0.04 + 0.1 * dipBreath, 0, 0, liftW);
        this.blendBoneCharRotation('leftShoulder', 0, 0, 0.12, liftW);
        this.blendBoneCharRotation('rightShoulder', 0, 0, -0.12, liftW);

        this.blendBoneCharRotation('leftArm', -1.06, 0.24, 0.18, liftW);
        this.blendBoneCharRotation('leftForeArm', -0.98, 0.28, 0.04, liftW);
        this.blendBoneCharRotation('leftHand', -0.14, -0.2, 0, liftW);

        this.blendBoneCharRotation('rightArm', -1.06, -0.24, -0.18, liftW);
        this.blendBoneCharRotation('rightForeArm', -0.98, -0.28, -0.04, liftW);
        this.blendBoneCharRotation('rightHand', -0.14, 0.2, 0, liftW);
      }

      // Phase B: Lower palms slightly & stare at freshly frosted fingers in silent betrayal
      if (inspectW > 0) {
        this.blendBoneCharRotation('spine', 0.04, 0, 0, inspectW);
        this.blendBoneCharRotation('head', 0.18, 0.03, 0.06, inspectW);
        this.blendBoneCharRotation('leftArm', -0.82, 0.18, 0.16, inspectW);
        this.blendBoneCharRotation('leftForeArm', -0.74, 0.22, 0.04, inspectW);
        this.blendBoneCharRotation('leftHand', 0.36, -0.12, 0, inspectW);

        this.blendBoneCharRotation('rightArm', -0.82, -0.18, -0.16, inspectW);
        this.blendBoneCharRotation('rightForeArm', -0.74, -0.22, -0.04, inspectW);
        this.blendBoneCharRotation('rightHand', 0.36, 0.12, 0, inspectW);
      }

      // Phase C: Brisk aristocratic wrist shake-out (18 Hz) while keeping spine stiff
      if (shakeW > 0) {
        const flick = Math.sin(t * 113.0);
        this.blendBoneCharRotation('spine', 0.01, 0, 0, shakeW);
        this.blendBoneCharRotation('head', -0.05, 0, 0, shakeW);
        this.blendBoneCharRotation('leftArm', -0.44, 0.06, 0.26 + flick * 0.05, shakeW);
        this.blendBoneCharRotation('leftForeArm', -0.52 + flick * 0.14, 0.08, flick * 0.08, shakeW);
        this.blendBoneCharRotation('leftHand', 0.24 + flick * 0.34, 0, flick * 0.26, shakeW);

        this.blendBoneCharRotation('rightArm', -0.44, -0.06, -0.26 - flick * 0.05, shakeW);
        this.blendBoneCharRotation('rightForeArm', -0.52 - flick * 0.14, -0.08, -flick * 0.08, shakeW);
        this.blendBoneCharRotation('rightHand', 0.24 - flick * 0.34, 0, -flick * 0.26, shakeW);
      }

      // Phase D: Chin lifted extra-high as if nothing happened
      if (recoverChin > 0) {
        this.blendBoneCharRotation('head', -0.11, 0, 0, recoverChin);
      }
      return;
    }

    if (fidget === 'tiara_adjustment') {
      // 2. "The Tiara Adjustment (Frozen Solid)" (4.2s):
      // Reaches up to straighten tiara (crownAnchor) -> tugs firmly -> entire head tilts with it
      // because it is frozen to her scalp -> deadpan pause -> lets go -> straightens spine to
      // pretend the slight list is intentional royal bearing.
      const reachW = bell(t, 0.0, 0.62, 2.25, 2.9);
      const tug1 = smoothstep(0.68, 1.05, t);
      const tug2 = bell(t, 1.15, 1.32, 1.48, 1.65);
      const headTiltFade = 1 - smoothstep(3.35, 4.18, t);
      const headList = (0.25 * tug1 + 0.06 * tug2) * (1 - 0.48 * smoothstep(2.25, 2.95, t)) * headTiltFade;
      const compensateW = bell(t, 2.35, 2.85, 3.55, 4.18);

      this.rigCue.crownGlint = bell(t, 0.65, 0.9, 1.55, 2.1);

      if (reachW > 0) {
        const pullOffset = 0.08 * tug1 + 0.04 * tug2;
        this.blendBoneCharRotation('rightShoulder', 0, 0, -0.14, reachW);
        // Right arm arcs wide clear of wolf-fur collar to reach tiara
        this.blendBoneCharRotation('rightArm', -2.06 + pullOffset, -0.14, -0.35 - pullOffset * 0.5, reachW);
        this.blendBoneCharRotation('rightForeArm', -0.84 - pullOffset * 0.4, -0.22, 0, reachW);
        this.blendBoneCharRotation('rightHand', -0.16, 0.14, 0, reachW);
        // Left arm stays regally poised at side
        this.blendBoneCharRotation('leftArm', -0.24, 0.1, 0.16, reachW);
        this.blendBoneCharRotation('leftForeArm', -0.52, 0.18, 0, reachW);
      }

      // Entire head tilts rigidly with the frozen tiara, then holds a smaller aristocratic list
      if (headList > 0.001) {
        const headW = clamp01(tug1 * headTiltFade);
        this.blendBoneCharRotation('neck', -0.02, 0, headList * 0.38, headW);
        this.blendBoneCharRotation('head', -0.06 - 0.05 * compensateW, 0, headList, headW);
        this.blendBoneCharRotation('spine2', 0.01, 0, headList * 0.16 * (1 - compensateW), headW);
      }

      // Straightens spine tall to pretend the slight tilt is intentional royal bearing
      if (compensateW > 0) {
        this.addHipsHeightOffset(0.014 * compensateW);
        this.blendBoneCharRotation('hips', -0.01, 0.04, 0.025, compensateW);
        this.blendBoneCharRotation('spine', -0.045, -0.04, -0.045, compensateW);
        this.blendBoneCharRotation('spine1', -0.02, 0, -0.02, compensateW);
      }
      return;
    }

    if (fidget === 'collar_retreat') {
      // 3. "The Collar Retreat" (4.6s):
      // Slowly turtles chin & shoulders deep into oversized white wolf-fur collar while holding
      // unbroken forward eye contact -> cozy 1.2s beat with breath puff -> snaps ramrod-straight
      // when she remembers she's in public -> smooths front platinum braid.
      const turtleIn = smoothstep(0.0, 1.05, t);
      const snapStraight = smoothstep(2.35, 2.6, t);
      const turtleW = turtleIn * (1 - snapStraight);
      const ramrodW = bell(t, 2.38, 2.62, 3.85, 4.55);
      const braidSmoothW = bell(t, 2.72, 3.02, 3.72, 4.18);

      // Cozy contented breath puff over the fur collar rim during the 1.2s hold
      this.rigCue.breathBurst = bell(t, 1.18, 1.45, 2.05, 2.35) * 0.88;

      if (turtleW > 0.001) {
        const cozyBreath = Math.sin(t * 2.6) * 0.015;
        this.addHipsHeightOffset(-0.028 * turtleW);
        this.blendBoneCharRotation('spine', 0.07 + cozyBreath, 0, 0, turtleW);
        this.blendBoneCharRotation('spine1', 0.085, 0, 0, turtleW);
        this.blendBoneCharRotation('spine2', 0.11, 0, 0, turtleW);
        // Chin tucked deep into collar while eyes remain locked straight ahead
        this.blendBoneCharRotation('neck', 0.16, 0, 0, turtleW);
        this.blendBoneCharRotation('head', -0.03 + cozyBreath, 0, 0, turtleW);
        // Shoulders elevated snugly around her cheeks
        this.blendBoneCharRotation('leftShoulder', 0, 0, 0.34, turtleW);
        this.blendBoneCharRotation('rightShoulder', 0, 0, -0.34, turtleW);
        // Arms tucked warmly forward-inward (still clear of braid)
        this.blendBoneCharRotation('leftArm', -0.58, 0.16, 0.09, turtleW);
        this.blendBoneCharRotation('leftForeArm', -0.82, 0.24, 0.04, turtleW);
        this.blendBoneCharRotation('rightArm', -0.58, -0.16, -0.09, turtleW);
        this.blendBoneCharRotation('rightForeArm', -0.82, -0.24, -0.04, turtleW);
      }

      // Snap ramrod-straight when she remembers she is in public!
      if (ramrodW > 0) {
        this.addHipsHeightOffset(0.02 * ramrodW);
        this.blendBoneCharRotation('spine', -0.05, 0, 0, ramrodW);
        this.blendBoneCharRotation('spine1', -0.02, 0, 0, ramrodW);
        this.blendBoneCharRotation('spine2', -0.02, 0, 0, ramrodW);
        this.blendBoneCharRotation('neck', -0.03, 0, 0, ramrodW);
        this.blendBoneCharRotation('head', -0.11, 0, 0, ramrodW);
        this.blendBoneCharRotation('leftShoulder', 0, 0, 0.045, ramrodW);
        this.blendBoneCharRotation('rightShoulder', 0, 0, -0.045, ramrodW);
      }

      // Dignified downward smoothing of her front platinum braid
      if (braidSmoothW > 0) {
        const stroke = smoothstep(2.95, 3.68, t);
        this.blendBoneCharRotation('rightArm', -0.72 + stroke * 0.24, -0.26 + stroke * 0.08, -0.1, braidSmoothW);
        this.blendBoneCharRotation('rightForeArm', -0.82 + stroke * 0.38, -0.28 + stroke * 0.1, 0, braidSmoothW);
        this.blendBoneCharRotation('rightHand', 0.16 + stroke * 0.14, 0, 0, braidSmoothW);
        this.blendBoneCharRotation('head', -0.05 + bell(t, 2.85, 3.1, 3.45, 3.75) * 0.12, 0.06 * (1 - stroke), 0, braidSmoothW);
      }
      return;
    }

    if (fidget === 'royal_tea_service') {
      // 5. "The Royal Tea Service (Frozen Solid)" (5.0s):
      // Raises miniature silver teacup with immaculate royal poise -> tilts to take a sip ->
      // nothing pours (tea is frozen solid with upright spoon) -> tilts further in deadpan
      // disbelief -> gives one dignified shake (tiny frost flake burst) -> briskly tucks it away.
      const raiseW = bell(t, 0.0, 0.65, 4.15, 4.65);
      const sipTiltW = bell(t, 1.05, 1.45, 2.05, 2.35);
      const disbeliefTiltW = bell(t, 2.05, 2.42, 3.02, 3.32);
      const shakeW = bell(t, 3.08, 3.24, 3.78, 4.02);
      const tuckRecoverW = bell(t, 4.18, 4.5, 4.78, 5.0);

      // Teacup is visible ONLY while raised/held in this routine (tucked away cleanly at 4.58s)
      this.rigCue.showTeacup = t < 4.58;
      this.rigCue.shiverFlakeBurst = shakeW * 0.58;
      this.rigCue.breathBurst = shakeW * 0.34;

      // Phase A: Immaculate royal poise — right hand lifts silver teacup, left hand poised regally
      if (raiseW > 0) {
        this.blendBoneCharRotation('hips', 0.0, 0.06, -0.02, raiseW);
        this.blendBoneCharRotation('spine', -0.03, -0.05, 0.015, raiseW);
        this.blendBoneCharRotation('head', -0.08, -0.05, 0, raiseW);
        this.blendBoneCharRotation('rightShoulder', 0, 0, -0.1, raiseW);
        this.blendBoneCharRotation('rightArm', -0.96, -0.22, -0.14, raiseW);
        this.blendBoneCharRotation('rightForeArm', -0.92, -0.28, 0.05, raiseW);
        this.blendBoneCharRotation('rightHand', 0.14, 0.12, -0.08, raiseW);

        // Left arm gracefully poised outward-low for royal balance
        this.blendBoneCharRotation('leftArm', -0.28, 0.12, 0.18, raiseW);
        this.blendBoneCharRotation('leftForeArm', -0.62, 0.22, 0, raiseW);
        this.blendBoneCharRotation('leftHand', 0.18, 0, 0, raiseW);
      }

      // Phase B: Polite royal tilt to take a sip — nothing pours (frozen solid)
      if (sipTiltW > 0) {
        this.blendBoneCharRotation('head', 0.04, -0.06, -0.04, sipTiltW);
        this.blendBoneCharRotation('rightArm', -1.12, -0.26, -0.12, sipTiltW);
        this.blendBoneCharRotation('rightForeArm', -1.04, -0.32, 0.12, sipTiltW);
        this.blendBoneCharRotation('rightHand', -0.38, 0.16, -0.36, sipTiltW);
      }

      // Phase C: Tilts teacup even further in deadpan disbelief, staring right into the frozen cup
      if (disbeliefTiltW > 0) {
        this.blendBoneCharRotation('spine', 0.03, -0.04, 0.02, disbeliefTiltW);
        this.blendBoneCharRotation('head', 0.16, -0.12, 0.1, disbeliefTiltW);
        this.blendBoneCharRotation('rightArm', -1.02, -0.22, -0.16, disbeliefTiltW);
        this.blendBoneCharRotation('rightForeArm', -0.94, -0.26, 0.22, disbeliefTiltW);
        this.blendBoneCharRotation('rightHand', -0.82, 0.2, -0.62, disbeliefTiltW);
      }

      // Phase D: One dignified aristocratic shake (tiny frost flake burst)
      if (shakeW > 0) {
        const jiggle = Math.sin(t * 52.0);
        this.blendBoneCharRotation('head', 0.08, -0.08, 0.04, shakeW);
        this.blendBoneCharRotation('rightArm', -0.96, -0.2, -0.16 + jiggle * 0.04, shakeW);
        this.blendBoneCharRotation('rightForeArm', -0.88 + jiggle * 0.12, -0.24, 0.14 + jiggle * 0.08, shakeW);
        this.blendBoneCharRotation('rightHand', -0.58 + jiggle * 0.28, 0.16, -0.42 + jiggle * 0.22, shakeW);
      }

      // Phase E: Briskly tucks teacup away, chin lifted extra high in total regal denial
      if (tuckRecoverW > 0) {
        this.blendBoneCharRotation('spine', -0.04, 0, 0, tuckRecoverW);
        this.blendBoneCharRotation('head', -0.13, 0, 0, tuckRecoverW);
      }
      return;
    }

    // 4. "The Polite Wind-Up Chatter" (3.8s):
    // Impeccably poised aristocratic lower-body stance while a sudden 32 Hz upper-torso/head/shoulder
    // micro-chatter hijacks her for ~0.95s (shaking frost flakes), followed by a stiff throat-clearing
    // nod and chin lifted even higher.
    const stanceW = bell(t, 0.0, 0.45, 3.15, 3.8);
    const chatterW = bell(t, 0.55, 0.64, 1.44, 1.54);
    const nodW = bell(t, 1.72, 1.88, 2.02, 2.22);
    const chinHighW = bell(t, 2.15, 2.48, 3.18, 3.78);

    this.rigCue.shiverFlakeBurst = chatterW * 0.92;
    this.rigCue.breathBurst = chatterW * 0.48;

    // Lower body stays completely aristocratic & statue-still throughout
    if (stanceW > 0) {
      this.blendBoneCharRotation('hips', 0.0, 0.08, -0.04, stanceW);
      this.blendBoneCharRotation('spine', -0.015, -0.07, 0.03, stanceW);
      this.blendBoneCharRotation('leftUpLeg', -0.07, 0.06, 0.05, stanceW);
      this.blendBoneCharRotation('leftLeg', 0.1, 0, 0, stanceW);
      this.blendBoneCharRotation('rightUpLeg', -0.02, -0.05, -0.02, stanceW);
      this.blendBoneCharRotation('rightLeg', 0.03, 0, 0, stanceW);
      this.blendBoneCharRotation('leftArm', -0.32, 0.08, 0.12, stanceW);
      this.blendBoneCharRotation('rightArm', -0.36, -0.08, -0.12, stanceW);
    }

    // High-frequency 32 Hz upper-torso/head/shoulder wind-up chatter hijack (~0.95s)
    if (chatterW > 0) {
      const rapid = Math.sin(t * 201.0); // ~32 Hz
      const subHarm = Math.cos(t * 95.0);
      this.applyAdditionalCharRotation('spine2', 0.03 * chatterW, rapid * 0.055 * chatterW, subHarm * 0.025 * chatterW);
      this.applyAdditionalCharRotation('neck', 0.02 * chatterW, -rapid * 0.045 * chatterW, rapid * 0.03 * chatterW);
      this.applyAdditionalCharRotation('head', rapid * 0.035 * chatterW, rapid * 0.065 * chatterW, subHarm * 0.035 * chatterW);
      this.applyAdditionalCharRotation('leftShoulder', 0, 0, (0.14 + rapid * 0.05) * chatterW);
      this.applyAdditionalCharRotation('rightShoulder', 0, 0, (-0.14 - rapid * 0.05) * chatterW);
      this.applyAdditionalCharRotation('leftForeArm', rapid * 0.04 * chatterW, 0, 0);
      this.applyAdditionalCharRotation('rightForeArm', -rapid * 0.04 * chatterW, 0, 0);
    }

    // Stiff, dignified downward throat-clearing nod
    if (nodW > 0) {
      this.blendBoneCharRotation('head', 0.14, 0, 0, nodW);
      this.blendBoneCharRotation('neck', 0.06, 0, 0, nodW);
      this.blendBoneCharRotation('leftShoulder', 0, 0, 0.11, nodW);
      this.blendBoneCharRotation('rightShoulder', 0, 0, -0.11, nodW);
    }

    // Chin lifted even higher in total deadpan denial
    if (chinHighW > 0) {
      this.blendBoneCharRotation('spine', -0.045, -0.07, 0.02, chinHighW);
      this.blendBoneCharRotation('head', -0.145, 0, 0, chinHighW);
    }
  }
}
