import * as THREE from 'three';
import { HeroAnimState } from '../../../shared/protocol';
import { HumanoidBoneMap, RigAnimationMode, VaelenInstanceBundle } from './AssetManager';
import { DirectionalLocomotionState, LocomotionDirection } from './LocomotionBlender';
import { VaelenRig } from './VaelenRig';

export type VaelenAnimState =
  | 'idle'
  | 'run'
  | 'cast_firebolt'
  | 'cast_nova'
  | 'cast_wall'
  | 'reheal_salve'
  | 'cast_meteor'
  | 'hit'
  | 'die'
  | 'victory';

export interface VaelenSyncInput {
  animState: HeroAnimState;
  vx: number;
  vz: number;
  hp: number;
  respawnTimer: number;
  selfBurnStacks: number;
  rehealTimer: number;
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

export const VAELEN_CROSSFADE_DURATION = 0.15;

const CHAR_X = new THREE.Vector3(1, 0, 0);
const CHAR_Y = new THREE.Vector3(0, 1, 0);
const CHAR_Z = new THREE.Vector3(0, 0, 1);

const VAELEN_CLIP_MATCHERS: Record<VaelenAnimState, string[]> = {
  idle: ['idle', 'stand', 'breath'],
  run: ['run', 'running', 'sprint', 'walk'],
  cast_firebolt: ['firebolt', 'bolt', 'attack'],
  cast_nova: ['nova', 'blast', 'burst'],
  cast_wall: ['wall', 'sweep', 'barrier'],
  reheal_salve: ['salve', 'reheal', 'heal'],
  cast_meteor: ['meteor', 'summon', 'ultimate'],
  hit: ['hit', 'stagger', 'hurt'],
  die: ['die', 'death', 'fall'],
  victory: ['victory', 'win', 'cheer'],
};

/**
 * 8-state skeletal animation controller for Abuelo ("The Accidental Ash-Maker").
 * - Guarantees zero T-Pose on spawn (enters stooped elder `idle` on frame 0)
 * - Smooth 0.15s slerp crossfading across all 8 states
 * - Hybrid embedded Mixamo `Running` clip for straight forward sprints + 8-way procedural strafing
 * - Drives `VaelenRig` hat-tip flame, poncho ash, self-burn flare, palm sparks, and Cooling Salve mist
 */
export class VaelenAnimationController {
  public readonly mode: RigAnimationMode;
  public readonly boneCount: number;
  public readonly rig: VaelenRig;

  private readonly bundle: VaelenInstanceBundle;
  private readonly mixer: THREE.AnimationMixer | null;
  private readonly clipActions: Map<VaelenAnimState, THREE.AnimationAction> = new Map();
  private readonly boneRecords: Map<keyof HumanoidBoneMap, BoneRestRecord> = new Map();
  private readonly allBoneRecords: BoneRestRecord[] = [];

  private currentState: VaelenAnimState = 'idle';
  private stateElapsed = 0;
  private totalElapsed = 0;
  private transitionElapsed = VAELEN_CROSSFADE_DURATION;
  private transitionStartHipsY = 0;
  private activeMixerState: VaelenAnimState | null = null;
  private readonly locomotion = new DirectionalLocomotionState();
  private usingProceduralRun = false;

  // Pre-allocated scratch math objects (zero per-frame heap allocations)
  private readonly _qStep = new THREE.Quaternion();
  private readonly _qTarget = new THREE.Quaternion();

  constructor(bundle: VaelenInstanceBundle, rig: VaelenRig) {
    if (!bundle.isRigged || bundle.boneCount === 0) {
      throw new Error(
        '[VaelenAnimationController] Cannot initialize without a rigged skeleton (boneCount === 0).'
      );
    }

    this.bundle = bundle;
    this.rig = rig;
    this.boneCount = bundle.boneCount;
    this.mode = bundle.animationMode;

    // 1. Capture exact rest-pose quaternions & character-space local axes for every bone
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

    // 2. Bind embedded clips via THREE.AnimationMixer if any exist (e.g. 'Running')
    if (bundle.animations && bundle.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(bundle.modelRoot);
      this.bindEmbeddedClips(bundle.animations);
    } else {
      this.mixer = null;
    }

    // 3. Immediately enter stooped elder `idle` on frame 0 (ZERO T-Pose on spawn!)
    this.applyImmediateIdlePose();

    console.log(
      `[VaelenAnimationController] Initialized Abuelo rig: bones=${this.boneCount}, mode="${this.mode}", boundClips=[${Array.from(this.clipActions.keys()).join(', ')}]`
    );
  }

  private bindEmbeddedClips(clips: THREE.AnimationClip[]): void {
    if (!this.mixer) return;
    (Object.keys(VAELEN_CLIP_MATCHERS) as VaelenAnimState[]).forEach((state) => {
      const patterns = VAELEN_CLIP_MATCHERS[state];
      const match = clips.find((clip) => {
        const lower = (clip.name || '').toLowerCase();
        return patterns.some((p) => lower.includes(p));
      });
      if (match && this.mixer) {
        const action = this.mixer.clipAction(match);
        if (state !== 'idle' && state !== 'run') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = state === 'die';
        }
        this.clipActions.set(state, action);
      }
    });
  }

  private applyImmediateIdlePose(): void {
    this.currentState = 'idle';
    this.stateElapsed = 0;
    this.transitionElapsed = VAELEN_CROSSFADE_DURATION;
    this.evaluateProceduralPose('idle', 0, 0);
    this.bundle.root.updateMatrixWorld(true);
    this.rig.updateEffects(0, 0, false, 0, false);
  }

  public getState(): VaelenAnimState {
    return this.currentState;
  }

  public getStateElapsed(): number {
    return this.stateElapsed;
  }

  public getTransitionProgress(): number {
    return Math.min(1, this.transitionElapsed / VAELEN_CROSSFADE_DURATION);
  }

  public getLocomotionDirection(): LocomotionDirection {
    return this.locomotion.direction;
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

  public static resolveStateFromPlayer(input: VaelenSyncInput): VaelenAnimState {
    if (
      input.hp <= 0 ||
      input.respawnTimer > 0 ||
      input.animState === 'die' ||
      input.animState === 'dead'
    ) {
      return 'die';
    }
    if (input.animState === 'victory' || input.animState === 'extracted') return 'victory';
    if (input.animState === 'hit' || input.animState === 'knockback') return 'hit';
    if (input.animState === 'cast_meteor') return 'cast_meteor';
    if (input.animState === 'reheal_salve') return 'reheal_salve';
    if (input.animState === 'cast_wall') return 'cast_wall';
    if (input.animState === 'cast_nova') return 'cast_nova';
    if (
      input.animState === 'cast_firebolt' ||
      input.animState === 'attack_light' ||
      input.animState === 'attack' ||
      input.animState === 'cast'
    ) {
      return 'cast_firebolt';
    }
    const speed = Math.hypot(input.vx, input.vz);
    if (speed > 0.1 || input.animState === 'run') {
      return 'run';
    }
    return 'idle';
  }

  public transitionTo(nextState: VaelenAnimState): void {
    if (nextState === this.currentState) return;

    const prevState = this.currentState;
    this.usingProceduralRun = false;
    this.snapshotBonesForCrossfade();

    if (this.activeMixerState && this.mixer) {
      const prevAction = this.clipActions.get(this.activeMixerState);
      if (prevAction && nextState !== this.activeMixerState) {
        if (this.mode === 'clip-based' && this.clipActions.has(nextState)) {
          const nextAction = this.clipActions.get(nextState)!;
          nextAction.reset().play();
          prevAction.crossFadeTo(nextAction, VAELEN_CROSSFADE_DURATION, false);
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

    if (prevState === 'die' && nextState !== 'die') {
      const hipsRec = this.boneRecords.get('hips');
      if (hipsRec) {
        hipsRec.bone.position.copy(hipsRec.restPos);
        this.transitionStartHipsY = hipsRec.restPos.y;
      }
    }
  }

  public update(dt: number, input: VaelenSyncInput): void {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.totalElapsed += safeDt;

    const targetState = VaelenAnimationController.resolveStateFromPlayer(input);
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
      VAELEN_CROSSFADE_DURATION,
      this.transitionElapsed + safeDt
    );

    if (this.mode === 'clip-based' && this.mixer && this.activeMixerState === this.currentState) {
      this.mixer.update(safeDt);
    } else if (canUseHybridMixerRun && !this.usingProceduralRun) {
      this.mixer!.update(safeDt * 1.08);
      // Preserve Abuelo's slight elder stoop during forward run
      this.applyAdditionalCharRotation('spine', 0.14, 0, 0);
      this.applyCrossfadeBlend();
    } else {
      this.evaluateProceduralPose(this.currentState, this.stateElapsed, this.totalElapsed);
      this.applyCrossfadeBlend();
    }

    const castIntensity =
      this.currentState === 'cast_meteor'
        ? 1.0
        : this.currentState === 'cast_nova' || this.currentState === 'cast_wall'
          ? 0.9
          : this.currentState === 'cast_firebolt'
            ? 0.72
            : 0.15;

    this.bundle.root.updateMatrixWorld(true);
    this.rig.updateEffects(
      safeDt,
      input.selfBurnStacks,
      this.currentState === 'reheal_salve' || input.rehealTimer > 0,
      castIntensity,
      this.currentState === 'die',
      this.currentState === 'reheal_salve'
    );
  }

  private applyCrossfadeBlend(): void {
    if (this.transitionElapsed >= VAELEN_CROSSFADE_DURATION) return;

    const rawT = this.transitionElapsed / VAELEN_CROSSFADE_DURATION;
    const t = rawT * rawT * (3 - 2 * rawT);

    for (let i = 0; i < this.allBoneRecords.length; i++) {
      const rec = this.allBoneRecords[i];
      this._qTarget.copy(rec.bone.quaternion);
      rec.bone.quaternion.copy(rec.transitionStartQuat).slerp(this._qTarget, t);
    }

    const hipsRec = this.boneRecords.get('hips');
    if (hipsRec) {
      const targetY = hipsRec.bone.position.y;
      hipsRec.bone.position.y = this.transitionStartHipsY + (targetY - this.transitionStartHipsY) * t;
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

  private evaluateProceduralPose(
    state: VaelenAnimState,
    stateTime: number,
    totalTime: number
  ): void {
    this.resetAllBonesToRest();

    if (state === 'idle') {
      // Slightly stooped wise elder posture (~9° forward pitch), right hand nursing a tiny spark,
      // occasional tiny curious head tilt
      const breath = Math.sin(totalTime * 2.1);
      const tilt = Math.sin(totalTime * 0.75) * 0.08;

      this.setHipsHeightOffset(breath * 0.014);
      this.setBoneCharRotation('spine', 0.16 + breath * 0.018, 0, 0);
      this.setBoneCharRotation('spine1', 0.06, 0.04, 0);
      this.setBoneCharRotation('spine2', 0.04, 0, 0);
      this.setBoneCharRotation('head', -0.14 + breath * 0.02, tilt * 0.6, tilt);

      // Lower arms naturally out of T-pose: right hand cupped gently forward nursing a spark
      this.setBoneCharRotation('rightArm', -0.45, 0.22, -0.95);
      this.setBoneCharRotation('rightForeArm', -0.78 + breath * 0.04, 0.18, 0);
      this.setBoneCharRotation('rightHand', -0.18, 0, 0.12);

      this.setBoneCharRotation('leftArm', -0.18, -0.1, 1.08);
      this.setBoneCharRotation('leftForeArm', -0.48, -0.15, 0);

      this.setBoneCharRotation('leftUpLeg', -0.05, 0.05, 0.04);
      this.setBoneCharRotation('leftLeg', 0.08, 0, 0);
      this.setBoneCharRotation('rightUpLeg', -0.05, -0.05, -0.04);
      this.setBoneCharRotation('rightLeg', 0.08, 0, 0);
      return;
    }

    if (state === 'run') {
      // Hurried, slightly clumsy elder shuffle-scamper with low balancing arms & 8-way strafing
      const p = this.locomotion.stridePhase;
      const swing = Math.sin(p);
      const bounce = Math.abs(Math.cos(p));
      const f = this.locomotion.forward;
      const r = this.locomotion.right;
      const absR = Math.abs(r);

      const lowerYaw = this.locomotion.hipYaw;
      const upperCounterYaw = -lowerYaw * 0.78;
      const strideSign = f < -0.25 ? -1 : 1;
      const strideAmp = (0.48 + 0.14 * Math.abs(f)) * strideSign;
      const lateralStep = r * 0.24 * swing;

      this.setHipsHeightOffset(-0.04 + bounce * 0.055);
      this.setBoneCharRotation('hips', 0.08, lowerYaw, -r * 0.07);
      this.setBoneCharRotation('spine', 0.22 + f * 0.08, upperCounterYaw * 0.6 + swing * 0.08, r * 0.05);
      this.setBoneCharRotation('spine2', 0.06, upperCounterYaw * 0.4, 0);
      this.setBoneCharRotation('head', -0.18, -swing * 0.05, 0);

      // Arms pumping low for balance so Andean poncho silhouette reads cleanly
      this.setBoneCharRotation('leftArm', -0.24 + swing * 0.46, 0, 0.96);
      this.setBoneCharRotation('leftForeArm', -0.58 - Math.max(0, swing) * 0.22, 0, 0);

      this.setBoneCharRotation('rightArm', -0.24 - swing * 0.46, 0, -0.96);
      this.setBoneCharRotation('rightForeArm', -0.58 - Math.max(0, -swing) * 0.22, 0, 0);

      // Legs
      this.setBoneCharRotation('leftUpLeg', -swing * strideAmp, 0, 0.05 + lateralStep + absR * 0.04);
      this.setBoneCharRotation('leftLeg', Math.max(0.08, swing * 0.62 * strideSign + 0.16), 0, 0);
      this.setBoneCharRotation('rightUpLeg', swing * strideAmp, 0, -0.05 - lateralStep - absR * 0.04);
      this.setBoneCharRotation('rightLeg', Math.max(0.08, -swing * 0.62 * strideSign + 0.16), 0, 0);
      return;
    }

    if (state === 'cast_firebolt') {
      // Crisp, snappy right-wrist flick toward +Z with slight upper-body twist
      const t = Math.min(1, stateTime / 0.28);
      const snap = t < 0.32 ? t / 0.32 : 1 - (t - 0.32) / 0.68;

      this.setHipsHeightOffset(-0.02 * snap);
      this.setBoneCharRotation('spine', 0.14, 0.28 * snap, 0);
      this.setBoneCharRotation('spine1', 0.05, 0.18 * snap, 0);
      this.setBoneCharRotation('head', -0.1, -0.22 * snap, 0);

      // Right arm snaps forward toward +Z, wrist flicks crisply
      this.setBoneCharRotation('rightArm', -1.25 * snap - 0.3 * (1 - snap), -0.15 * snap, -0.28 - 0.65 * (1 - snap));
      this.setBoneCharRotation('rightForeArm', -0.25 - 0.4 * (1 - snap), 0, 0);
      this.setBoneCharRotation('rightHand', 0.38 * snap, 0, 0);

      // Left arm counterbalances low
      this.setBoneCharRotation('leftArm', 0.2 * snap - 0.15, -0.1, 1.05);
      this.setBoneCharRotation('leftForeArm', -0.5, 0, 0);
      return;
    }

    if (state === 'cast_nova') {
      // Arms curl inward near chest for 0.12s, then burst wide apart while head ducks back in surprise!
      const windup = Math.min(1, stateTime / 0.12);
      const burst = stateTime > 0.12 ? Math.min(1, (stateTime - 0.12) / 0.22) : 0;

      if (stateTime <= 0.12) {
        this.setHipsHeightOffset(-0.07 * windup);
        this.setBoneCharRotation('spine', 0.26 * windup + 0.1, 0, 0);
        this.setBoneCharRotation('head', 0.12 * windup, 0, 0);
        this.setBoneCharRotation('leftArm', -0.85 * windup, 0.55 * windup, 0.55);
        this.setBoneCharRotation('leftForeArm', -1.1 * windup, 0.4, 0);
        this.setBoneCharRotation('rightArm', -0.85 * windup, -0.55 * windup, -0.55);
        this.setBoneCharRotation('rightForeArm', -1.1 * windup, -0.4, 0);
      } else {
        const recoil = Math.sin(burst * Math.PI);
        this.setHipsHeightOffset(0.03 * recoil);
        this.setBoneCharRotation('spine', 0.04 - 0.18 * recoil, 0, 0);
        this.setBoneCharRotation('head', -0.36 * recoil, 0, 0.08 * recoil);
        this.setBoneCharRotation('leftArm', -0.3, -0.55 * burst, 0.22);
        this.setBoneCharRotation('leftForeArm', -0.15, 0, 0);
        this.setBoneCharRotation('rightArm', -0.3, 0.55 * burst, -0.22);
        this.setBoneCharRotation('rightForeArm', -0.15, 0, 0);
      }
      return;
    }

    if (state === 'cast_wall') {
      // Sweeping horizontal gesture with both hands from left to right across the front of his body
      const t = Math.min(1, stateTime / 0.38);
      const sweep = -1 + 2 * (t * t * (3 - 2 * t)); // -1 (left) -> +1 (right)

      this.setHipsHeightOffset(-0.03);
      this.setBoneCharRotation('spine', 0.18, sweep * 0.42, 0);
      this.setBoneCharRotation('spine2', 0.06, sweep * 0.26, 0);
      this.setBoneCharRotation('head', -0.14, -sweep * 0.35, 0);

      this.setBoneCharRotation('leftArm', -1.05, 0.35 + sweep * 0.35, 0.35);
      this.setBoneCharRotation('leftForeArm', -0.38, 0.2, 0);
      this.setBoneCharRotation('rightArm', -1.05, -0.35 + sweep * 0.35, -0.35);
      this.setBoneCharRotation('rightForeArm', -0.38, -0.2, 0);
      return;
    }

    if (state === 'reheal_salve') {
      // Comedic maintenance: right hand reaches to right hip salve jar (0..0.16s),
      // then briskly pats/wipes beard, shoulders, and poncho (0.16s..0.54s)
      if (stateTime < 0.16) {
        const reach = stateTime / 0.16;
        this.setBoneCharRotation('spine', 0.18, -0.15 * reach, -0.08 * reach);
        this.setBoneCharRotation('head', 0.18 * reach, -0.22 * reach, 0);
        this.setBoneCharRotation('rightArm', 0.12 * reach, -0.2, -1.12);
        this.setBoneCharRotation('rightForeArm', -0.95 * reach, -0.35, 0);
        this.setBoneCharRotation('leftArm', -0.25, 0.1, 1.0);
        this.setBoneCharRotation('leftForeArm', -0.65, 0, 0);
      } else {
        const pat = Math.sin((stateTime - 0.16) * 28.0);
        this.setHipsHeightOffset(Math.abs(pat) * 0.025);
        this.setBoneCharRotation('spine', 0.22, pat * 0.14, pat * 0.05);
        this.setBoneCharRotation('head', -0.05 + pat * 0.08, -pat * 0.12, 0);
        // Right hand briskly patting beard & shoulder; left hand patting poncho chest
        this.setBoneCharRotation('rightArm', -0.95 + pat * 0.28, -0.45, -0.62);
        this.setBoneCharRotation('rightForeArm', -1.25 + pat * 0.35, -0.45, 0);
        this.setBoneCharRotation('leftArm', -0.78 - pat * 0.22, 0.42, 0.65);
        this.setBoneCharRotation('leftForeArm', -1.1 - pat * 0.3, 0.38, 0);
      }
      return;
    }

    if (state === 'cast_meteor') {
      // Overly dramatic "grand wizard" overhead summoning pose (0..0.4s), then heavy downward slam!
      if (stateTime < 0.4) {
        const raise = Math.min(1, stateTime / 0.32);
        const tremor = Math.sin(stateTime * 34) * 0.05 * raise;
        this.setHipsHeightOffset(0.05 * raise);
        this.setBoneCharRotation('spine', -0.18 * raise, tremor, 0);
        this.setBoneCharRotation('head', -0.38 * raise, 0, tremor);
        // Both arms thrust high overhead
        this.setBoneCharRotation('leftArm', -2.35 * raise, 0.18, 0.25 + tremor);
        this.setBoneCharRotation('leftForeArm', -0.25 * raise, 0, 0);
        this.setBoneCharRotation('rightArm', -2.35 * raise, -0.18, -0.25 - tremor);
        this.setBoneCharRotation('rightForeArm', -0.25 * raise, 0, 0);
      } else {
        const slam = Math.min(1, (stateTime - 0.4) / 0.14);
        const ease = 1 - (1 - slam) * (1 - slam);
        this.setHipsHeightOffset(0.05 - 0.14 * ease);
        this.setBoneCharRotation('spine', -0.18 + 0.58 * ease, 0, 0);
        this.setBoneCharRotation('head', -0.38 + 0.42 * ease, 0, 0);
        this.setBoneCharRotation('leftArm', -2.35 + 1.85 * ease, 0.15, 0.42);
        this.setBoneCharRotation('leftForeArm', -0.35 * ease, 0, 0);
        this.setBoneCharRotation('rightArm', -2.35 + 1.85 * ease, -0.15, -0.42);
        this.setBoneCharRotation('rightForeArm', -0.35 * ease, 0, 0);
      }
      return;
    }

    if (state === 'hit') {
      const p = Math.min(1, stateTime / 0.26);
      const impact = Math.sin(p * Math.PI);
      this.setHipsHeightOffset(-0.04 * impact);
      this.setBoneCharRotation('spine', -0.22 * impact + 0.14, 0.12 * impact, 0);
      this.setBoneCharRotation('head', -0.2 * impact, -0.15 * impact, 0);
      this.setBoneCharRotation('leftArm', -0.35 * impact - 0.18, 0.1, 0.95);
      this.setBoneCharRotation('rightArm', -0.35 * impact - 0.18, -0.1, -0.95);
      return;
    }

    if (state === 'victory') {
      const sway = Math.sin(totalTime * 2.2) * 0.05;
      this.setHipsHeightOffset(0.02 + Math.abs(sway) * 0.2);
      this.setBoneCharRotation('spine', 0.04, sway, 0);
      this.setBoneCharRotation('head', -0.12, sway * 1.2, 0);
      this.setBoneCharRotation('leftArm', -1.55, 0.15, 0.42);
      this.setBoneCharRotation('leftForeArm', -0.25, 0, 0);
      this.setBoneCharRotation('rightArm', -1.55, -0.15, -0.42);
      this.setBoneCharRotation('rightForeArm', -0.25, 0, 0);
      return;
    }

    // state === 'die': Dramatic comic backward topple, boots kicking up briefly, then settling flat
    const fallT = Math.min(1, stateTime / 0.62);
    const fallEase = fallT * fallT * (3 - 2 * fallT);
    const kick = fallT < 0.72 ? Math.sin(fallT * Math.PI * 1.4) : 0;

    this.setHipsHeightOffset(-0.62 * fallEase);
    this.setBoneCharRotation('hips', -Math.PI * 0.48 * fallEase, 0.1 * fallEase, 0.08 * fallEase);
    this.setBoneCharRotation('spine', -0.14 * fallEase, 0, 0);
    this.setBoneCharRotation('head', 0.22 * fallEase, 0.16 * fallEase, 0);

    // Flail arms wide as he topples back
    this.setBoneCharRotation('leftArm', -0.35 * fallEase, -0.45 * fallEase, 0.45);
    this.setBoneCharRotation('rightArm', -0.35 * fallEase, 0.45 * fallEase, -0.45);

    // Boots kick up comically mid-fall then flop down
    this.setBoneCharRotation('leftUpLeg', -0.58 * kick - 0.08 * fallEase, 0, 0.14 * fallEase);
    this.setBoneCharRotation('leftLeg', 0.42 * kick, 0, 0);
    this.setBoneCharRotation('rightUpLeg', -0.46 * kick - 0.06 * fallEase, 0, -0.14 * fallEase);
    this.setBoneCharRotation('rightLeg', 0.35 * kick, 0, 0);
  }
}
