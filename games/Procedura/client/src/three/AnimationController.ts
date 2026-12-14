import * as THREE from 'three';
import { HeroAnimState } from '../../../shared/protocol';
import { GarrikAnimationMode, GarrikBoneMap, GarrikInstanceBundle } from './AssetManager';
import { DirectionalLocomotionState, LocomotionDirection } from './LocomotionBlender';

export type GarrikAnimState =
  | 'idle'
  | 'run'
  | 'attack_light'
  | 'attack_heavy'
  | 'skill_charge'
  | 'skill_slam'
  | 'hit'
  | 'die'
  | 'victory';

export interface GarrikSyncInput {
  animState: HeroAnimState;
  vx: number;
  vz: number;
  hp: number;
  respawnTimer: number;
  armorStacks: number;
  aimAngle?: number;
}

interface BoneRestRecord {
  bone: THREE.Bone;
  restQuat: THREE.Quaternion;
  restPos: THREE.Vector3;
  // Precomputed character-space axes transformed into this bone's local space (zero per-frame allocs)
  localAxisX: THREE.Vector3;
  localAxisY: THREE.Vector3;
  localAxisZ: THREE.Vector3;
  // Pre-allocated crossfade snapshot quaternion
  transitionStartQuat: THREE.Quaternion;
}

export const CROSSFADE_DURATION = 0.15; // 0.15s smooth crossfading

const CHAR_X = new THREE.Vector3(1, 0, 0);
const CHAR_Y = new THREE.Vector3(0, 1, 0);
const CHAR_Z = new THREE.Vector3(0, 0, 1);

const CLIP_MATCHERS: Record<GarrikAnimState, string[]> = {
  idle: ['idle', 'stand', 'breath'],
  run: ['run', 'running', 'sprint', 'walk', 'dash'],
  attack_light: ['attack_light', 'attack_cleave', 'cleave', 'slash', 'attack'],
  attack_heavy: ['attack_heavy', 'overhead', 'heavy'],
  skill_charge: ['skill_charge', 'charge', 'rush'],
  skill_slam: ['skill_slam', 'slam', 'earthquake', 'jump'],
  hit: ['hit', 'stagger', 'hurt'],
  die: ['die', 'death', 'fall'],
  victory: ['victory', 'win', 'cheer'],
};

export class AnimationController {
  public readonly mode: GarrikAnimationMode;
  public readonly boneCount: number;

  private readonly bundle: GarrikInstanceBundle;
  private readonly mixer: THREE.AnimationMixer | null;
  private readonly clipActions: Map<GarrikAnimState, THREE.AnimationAction> = new Map();
  private readonly boneRecords: Map<keyof GarrikBoneMap, BoneRestRecord> = new Map();
  private readonly allBoneRecords: BoneRestRecord[] = [];

  private currentState: GarrikAnimState = 'idle';
  private stateElapsed = 0;
  private totalElapsed = 0;
  private transitionElapsed = CROSSFADE_DURATION;
  private transitionStartHipsY = 0;
  private activeMixerState: GarrikAnimState | null = null;
  private readonly locomotion = new DirectionalLocomotionState();
  private usingProceduralRun = false;

  // Pre-allocated scratch math objects (zero per-frame heap allocations)
  private readonly _qStep = new THREE.Quaternion();
  private readonly _qTarget = new THREE.Quaternion();

  constructor(bundle: GarrikInstanceBundle) {
    if (!bundle.isRigged || bundle.boneCount === 0) {
      throw new Error(
        '[AnimationController] Cannot initialize without a rigged skeleton (boneCount === 0).'
      );
    }

    this.bundle = bundle;
    this.boneCount = bundle.boneCount;
    this.mode = bundle.animationMode;

    // 1. Capture exact rest-pose quaternions & character-space local axes for all bones
    bundle.modelRoot.updateMatrixWorld(true);
    const rootWorldQuat = new THREE.Quaternion();
    bundle.modelRoot.getWorldQuaternion(rootWorldQuat);
    const invRootWorldQuat = rootWorldQuat.clone().invert();

    const boneWorldQuat = new THREE.Quaternion();
    const invBoneCharQuat = new THREE.Quaternion();
    const seenBones = new Set<THREE.Bone>();

    const registerBone = (bone: THREE.Bone): BoneRestRecord => {
      bone.getWorldQuaternion(boneWorldQuat);
      // Bone orientation relative to modelRoot (character space)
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

    (Object.keys(bundle.bones) as (keyof GarrikBoneMap)[]).forEach((key) => {
      const b = bundle.bones[key];
      if (b) {
        const rec = registerBone(b);
        this.boneRecords.set(key, rec);
      }
    });

    // Also register remaining bones so mixer-to-procedural crossfades blend every single bone smoothly
    for (const b of bundle.allBones) {
      if (!seenBones.has(b)) {
        registerBone(b);
      }
    }

    const hipsRec = this.boneRecords.get('hips');
    this.transitionStartHipsY = hipsRec ? hipsRec.restPos.y : 0;

    // 2. Bind embedded AnimationClips via THREE.AnimationMixer if any exist
    if (bundle.animations && bundle.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(bundle.modelRoot);
      this.bindEmbeddedClips(bundle.animations);
    } else {
      this.mixer = null;
    }

    // 3. Immediately enter `idle` pose on frame 0 (ZERO T-Pose / A-Pose on spawn!)
    this.applyImmediateIdlePose();

    console.log(
      `[AnimationController] Initialized Barney animation rig: bones=${this.boneCount}, mode="${this.mode}", boundClips=[${Array.from(this.clipActions.keys()).join(', ')}]`
    );
  }

  private bindEmbeddedClips(clips: THREE.AnimationClip[]): void {
    if (!this.mixer) return;

    (Object.keys(CLIP_MATCHERS) as GarrikAnimState[]).forEach((state) => {
      const patterns = CLIP_MATCHERS[state];
      const match = clips.find((clip) => {
        const lower = (clip.name || '').toLowerCase();
        return patterns.some((p) => lower.includes(p));
      });
      if (match && this.mixer) {
        const action = this.mixer.clipAction(match);
        if (
          state === 'die' ||
          state === 'victory' ||
          state === 'skill_slam' ||
          state === 'attack_light' ||
          state === 'attack_heavy' ||
          state === 'skill_charge' ||
          state === 'hit'
        ) {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = state === 'die' || state === 'victory';
        }
        this.clipActions.set(state, action);
      }
    });
  }

  private applyImmediateIdlePose(): void {
    this.currentState = 'idle';
    this.stateElapsed = 0;
    this.transitionElapsed = CROSSFADE_DURATION; // Already fully blended on frame 0

    const idleAction = this.clipActions.get('idle');
    if (this.mode === 'clip-based' && this.mixer && idleAction) {
      idleAction.reset().play();
      this.activeMixerState = 'idle';
      this.mixer.update(0);
    } else {
      this.evaluateProceduralPose('idle', 0, 0);
    }
  }

  public getState(): GarrikAnimState {
    return this.currentState;
  }

  public getStateElapsed(): number {
    return this.stateElapsed;
  }

  public getTransitionProgress(): number {
    return Math.min(1, this.transitionElapsed / CROSSFADE_DURATION);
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

  /**
   * Resolves the deterministic animation target from authoritative server player state.
   */
  public static resolveStateFromPlayer(input: GarrikSyncInput): GarrikAnimState {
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
    if (input.animState === 'skill_slam') {
      return 'skill_slam';
    }
    if (input.animState === 'skill_charge') {
      return 'skill_charge';
    }
    if (input.animState === 'attack_heavy') {
      return 'attack_heavy';
    }
    if (
      input.animState === 'attack' ||
      input.animState === 'attack_light' ||
      input.animState === 'cast'
    ) {
      return 'attack_light';
    }
    const speed = Math.hypot(input.vx, input.vz);
    if (speed > 0.1 || input.animState === 'run') {
      return 'run';
    }
    return 'idle';
  }

  /**
   * Transitions smoothly (0.15s crossfade) to the next animation state.
   * Handles both full clip-based crossfading and hybrid/procedural bone slerp crossfading.
   */
  public transitionTo(nextState: GarrikAnimState): void {
    if (nextState === this.currentState) return;

    const prevState = this.currentState;
    const prevAction = this.clipActions.get(prevState);
    const nextAction = this.clipActions.get(nextState);
    this.usingProceduralRun = false;

    // Snapshot all current bone transforms for zero-allocation 0.15s slerp crossfade
    this.snapshotBonesForCrossfade();

    if (this.mixer) {
      if (this.mode === 'clip-based' && nextAction) {
        nextAction.reset();
        nextAction.enabled = true;
        nextAction.setEffectiveTimeScale(1);
        nextAction.setEffectiveWeight(1);
        if (prevAction && this.activeMixerState === prevState) {
          prevAction.crossFadeTo(nextAction, CROSSFADE_DURATION, true);
        } else {
          this.mixer.stopAllAction();
          nextAction.fadeIn(CROSSFADE_DURATION).play();
        }
        this.activeMixerState = nextState;
      } else if (nextAction && nextState === 'run') {
        // Hybrid mode: use embedded "Running" clip for `run` and crossfade smoothly via bone slerp
        this.mixer.stopAllAction();
        nextAction.reset();
        nextAction.enabled = true;
        nextAction.setEffectiveTimeScale(1.15);
        nextAction.setEffectiveWeight(1);
        nextAction.play();
        this.activeMixerState = 'run';
      } else {
        // Switching to a procedural bone state: stop mixer so procedural bone rig owns skeleton cleanly
        this.mixer.stopAllAction();
        this.activeMixerState = null;
      }
    }

    this.currentState = nextState;
    this.stateElapsed = 0;
    this.transitionElapsed = 0;
  }

  /**
   * Main per-frame update called inside requestAnimationFrame with delta seconds.
   * Zero per-frame object allocations.
   */
  public update(dt: number, input: GarrikSyncInput): void {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.totalElapsed += safeDt;

    const targetState = AnimationController.resolveStateFromPlayer(input);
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

    // In hybrid mode, switch smoothly between embedded forward Running clip and procedural
    // 8-way strafe / diagonal / backpedal locomotion without popping.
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
    this.transitionElapsed = Math.min(CROSSFADE_DURATION, this.transitionElapsed + safeDt);

    // 1. Evaluate active animation state onto the skeleton
    if (this.mode === 'clip-based' && this.mixer && this.activeMixerState === this.currentState) {
      this.mixer.update(safeDt);
    } else if (canUseHybridMixerRun && !this.usingProceduralRun) {
      // Embedded Mixamo/Meshy "Running" skeletal clip for straight forward sprints + top-heavy lean
      this.mixer!.update(safeDt);
      this.applyAdditionalCharRotation('spine', 0.16, 0, 0);
      this.applyCrossfadeBlend();
    } else {
      // Pure procedural bone-driven animation rig (with 0.15s smooth crossfade slerp)
      this.evaluateProceduralPose(this.currentState, this.stateElapsed, this.totalElapsed);
      this.applyCrossfadeBlend();
    }

    // 2. Drive "Overconfident Resilience" Mithril Shimmer (0..5 stacks)
    this.updateMithrilShimmer(input.armorStacks);

    // 3. Drive Warhammer Motion-Blur Swing Trail during attack_cleave
    this.updateMotionBlurTrail();
  }

  private applyCrossfadeBlend(): void {
    if (this.transitionElapsed >= CROSSFADE_DURATION) return;

    const rawT = this.transitionElapsed / CROSSFADE_DURATION;
    // Smoothstep easing for crisp 0.15s crossfade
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

  /**
   * Resets all bones to rest pose, then applies deterministic character-space bone rotations
   * for `idle`, `run`, `attack_cleave`, `skill_slam`, and `die`.
   */
  private evaluateProceduralPose(state: GarrikAnimState, t: number, g: number): void {
    // Reset all bones to exact bind/rest pose first so no stale mixer rotations linger
    for (let i = 0; i < this.allBoneRecords.length; i++) {
      const rec = this.allBoneRecords[i];
      rec.bone.quaternion.copy(rec.restQuat);
      rec.bone.position.copy(rec.restPos);
    }

    if (state === 'idle') {
      // Proud, chest puffed out, heavy breathing bob, slight proud sway of oversized gauntlets
      const breath = Math.sin(g * 2.8);
      const sway = Math.sin(g * 1.4);
      const flex = Math.max(0, Math.sin(g * 0.9) - 0.72) * 2.4;

      this.offsetHipsY(breath * 0.028);
      this.setBoneCharRotation('hips', 0.04, sway * 0.07, sway * 0.02);
      this.setBoneCharRotation('spine', -0.1 - breath * 0.045 - flex * 0.05, -sway * 0.04, 0);
      this.setBoneCharRotation('spine1', -0.08 - breath * 0.03, 0, 0);
      this.setBoneCharRotation('spine2', -0.06, sway * 0.04, 0);
      this.setBoneCharRotation('head', 0.08 + breath * 0.03, -sway * 0.08, 0);

      // Left arm lowered proudly from A-pose, forearm curled forward in brawler fist
      this.setBoneCharRotation('leftShoulder', 0, 0, -0.08);
      this.setBoneCharRotation('leftArm', -0.18 + breath * 0.04, 0.12, -0.34 - flex * 0.14);
      this.setBoneCharRotation('leftForeArm', -0.78 - flex * 0.25, -0.45, 0.12);

      // Right arm lowered & braced forward wielding the chunky Mithril Warhammer
      this.setBoneCharRotation('rightShoulder', 0, 0, 0.06);
      this.setBoneCharRotation('rightArm', -0.34 - breath * 0.05, -0.18, 0.28 + flex * 0.12);
      this.setBoneCharRotation('rightForeArm', -0.68 - flex * 0.18, 0.28, -0.08);

      // Wide, sturdy dwarven brawler stance (slight knee bend keeps him grounded at y = 0)
      this.setBoneCharRotation('leftUpLeg', -0.14, 0.08, 0.06);
      this.setBoneCharRotation('leftLeg', 0.24, 0, 0);
      this.setBoneCharRotation('rightUpLeg', -0.14, -0.08, -0.06);
      this.setBoneCharRotation('rightLeg', 0.24, 0, 0);
    } else if (state === 'run') {
      // 8-way directional locomotion: pelvis turns into stride while chest/head track aimAngle (+Z)
      const phase = this.locomotion.stridePhase;
      const sinP = Math.sin(phase);
      const cosP = Math.cos(phase);
      const bounce = Math.abs(sinP);
      const absF = Math.abs(this.locomotion.forward);
      const absR = Math.abs(this.locomotion.right);
      const isBack = this.locomotion.forward < -0.25;
      const sagittalAmp = 0.28 + absF * (isBack ? 0.56 : 0.7);
      const lateralAmp = absR * 0.44;

      this.offsetHipsY((isBack ? -0.09 : -0.06) + bounce * 0.1);
      this.setBoneCharRotation(
        'hips',
        this.locomotion.leanPitch * 0.48,
        this.locomotion.hipYaw + sinP * 0.1,
        this.locomotion.leanRoll * 0.45 + sinP * 0.06
      );
      this.setBoneCharRotation(
        'spine',
        this.locomotion.leanPitch,
        this.locomotion.spineCounterYaw * 0.54 - sinP * 0.12,
        this.locomotion.leanRoll * 0.42
      );
      this.setBoneCharRotation(
        'spine1',
        this.locomotion.leanPitch * 0.45,
        this.locomotion.spineCounterYaw * 0.32 - sinP * 0.08,
        0
      );
      this.setBoneCharRotation('spine2', 0, this.locomotion.spineCounterYaw * 0.14, 0);
      this.setBoneCharRotation(
        'head',
        -this.locomotion.leanPitch * 0.85,
        -this.locomotion.hipYaw * 0.12 + sinP * 0.05,
        -this.locomotion.leanRoll * 0.4
      );

      // Heavy pumping armored gauntlets, widened slightly on strafes
      this.setBoneCharRotation(
        'leftArm',
        -0.25 + sinP * (0.46 + 0.39 * absF),
        0.1,
        -0.28 - absR * 0.16
      );
      this.setBoneCharRotation('leftForeArm', -0.95 - Math.max(0, -sinP) * 0.35, -0.25, 0);

      this.setBoneCharRotation(
        'rightArm',
        -0.25 - sinP * (0.42 + 0.36 * absF),
        -0.15,
        0.26 + absR * 0.16
      );
      this.setBoneCharRotation('rightForeArm', -0.82 - Math.max(0, sinP) * 0.3, 0.2, 0);

      // Heavy directional legs & knees
      const hipPitchBias = isBack ? -0.28 : -0.15;
      const kneeBase = isBack ? 0.4 : 0.22;
      const kneeBendL = Math.max(0, cosP) * (isBack ? 0.65 : 0.92);
      const kneeBendR = Math.max(0, -cosP) * (isBack ? 0.65 : 0.92);
      this.setBoneCharRotation(
        'leftUpLeg',
        hipPitchBias - sinP * sagittalAmp,
        0,
        0.04 + cosP * lateralAmp
      );
      this.setBoneCharRotation('leftLeg', kneeBase + kneeBendL, 0, 0);
      this.setBoneCharRotation(
        'rightUpLeg',
        hipPitchBias + sinP * sagittalAmp,
        0,
        -0.04 - cosP * lateralAmp
      );
      this.setBoneCharRotation('rightLeg', kneeBase + kneeBendR, 0, 0);
    } else if (state === 'attack_light') {
      // Wide horizontal warhammer sweep with dramatic torso twist & follow-through (LMB)
      const p = Math.min(1, t / 0.42);
      let torsoYaw = 0;
      let rightArmYaw = 0;
      let rightArmPitch = -0.35;
      let rightArmRoll = -0.25;
      let rightElbowPitch = -0.45;
      let torsoPitch = 0.12;

      if (p < 0.28) {
        // Quick heavy wind-up to Barney's right
        const w = p / 0.28;
        const ease = w * w;
        torsoYaw = -0.88 * ease;
        torsoPitch = -0.08 * ease;
        rightArmYaw = -0.75 * ease;
        rightArmPitch = -0.2 + 0.55 * ease;
        rightArmRoll = -0.48 * ease;
        rightElbowPitch = -0.65;
      } else if (p < 0.72) {
        // Explosive horizontal 180-degree sweep right -> front -> left
        const s = (p - 0.28) / 0.44;
        const ease = 1 - Math.pow(1 - s, 3);
        torsoYaw = -0.88 + 1.88 * ease; // -0.88 -> +1.00 rad torso twist!
        torsoPitch = 0.22 * Math.sin(s * Math.PI);
        rightArmYaw = -0.75 + 2.25 * ease; // wide horizontal hammer swing!
        rightArmPitch = -0.75 * Math.sin(s * Math.PI) - 0.25;
        rightArmRoll = -0.48 + 0.35 * ease;
        rightElbowPitch = -0.22; // extend arm through the heavy arc
      } else {
        // Heavy follow-through recoil settle
        const r = (p - 0.72) / 0.28;
        torsoYaw = 1.0 - 0.35 * r;
        torsoPitch = 0.14 * (1 - r);
        rightArmYaw = 1.5 - 0.45 * r;
        rightArmPitch = -0.35;
        rightArmRoll = -0.1 + 0.25 * r;
        rightElbowPitch = -0.45 - 0.2 * r;
      }

      this.offsetHipsY(-0.07 * Math.sin(p * Math.PI));
      this.setBoneCharRotation('hips', 0.08, torsoYaw * 0.35, 0);
      this.setBoneCharRotation('spine', torsoPitch, torsoYaw * 0.45, 0);
      this.setBoneCharRotation('spine1', torsoPitch * 0.5, torsoYaw * 0.35, 0);
      this.setBoneCharRotation('head', 0.05, -torsoYaw * 0.4, 0);

      this.setBoneCharRotation('rightArm', rightArmPitch, rightArmYaw, rightArmRoll);
      this.setBoneCharRotation('rightForeArm', rightElbowPitch, 0.25, 0);

      // Counter-balance left armored gauntlet swinging opposite
      this.setBoneCharRotation('leftArm', -0.25, -torsoYaw * 0.55, -0.35);
      this.setBoneCharRotation('leftForeArm', -0.75, -0.35, 0);

      // Braced wide stance legs
      this.setBoneCharRotation('leftUpLeg', -0.28, 0.14, 0.08);
      this.setBoneCharRotation('leftLeg', 0.45, 0, 0);
      this.setBoneCharRotation('rightUpLeg', 0.12, -0.14, -0.08);
      this.setBoneCharRotation('rightLeg', 0.28, 0, 0);
    } else if (state === 'attack_heavy') {
      // Distinct overhead two-handed cleave for W ("The Unburdened Cleave"):
      // hoist warhammer high overhead with both gauntlets, then smash down in a heavy 180° finish!
      const p = Math.min(1, t / 0.44);
      let spinePitch = 0;
      let armPitch = -0.3;
      let rightRoll = 0.2;
      let leftRoll = -0.2;
      let elbowPitch = -0.5;
      let torsoYaw = 0;

      if (p < 0.34) {
        const w = p / 0.34;
        const ease = w * w;
        spinePitch = -0.32 * ease;
        armPitch = -0.35 - 1.55 * ease;
        rightRoll = -0.95 * ease;
        leftRoll = 0.95 * ease;
        elbowPitch = -0.45;
      } else if (p < 0.72) {
        const s = (p - 0.34) / 0.38;
        const ease = 1 - Math.pow(1 - s, 3);
        spinePitch = -0.32 + 0.84 * ease;
        armPitch = -1.9 + 1.25 * ease;
        rightRoll = -0.95 + 1.25 * ease;
        leftRoll = 0.95 - 1.25 * ease;
        elbowPitch = -0.2;
        torsoYaw = 0.45 * Math.sin(s * Math.PI);
      } else {
        const r = (p - 0.72) / 0.28;
        spinePitch = 0.52 * (1 - r * 0.6);
        armPitch = -0.65 + 0.25 * r;
        rightRoll = 0.3;
        leftRoll = -0.3;
        elbowPitch = -0.35;
        torsoYaw = 0.22 * (1 - r);
      }

      this.offsetHipsY(-0.11 * Math.sin(p * Math.PI));
      this.setBoneCharRotation('hips', spinePitch * 0.35, torsoYaw * 0.3, 0);
      this.setBoneCharRotation('spine', spinePitch * 0.65, torsoYaw * 0.4, 0);
      this.setBoneCharRotation('spine1', spinePitch * 0.4, torsoYaw * 0.3, 0);
      this.setBoneCharRotation('head', -spinePitch * 0.45, -torsoYaw * 0.3, 0);
      this.setBoneCharRotation('rightArm', armPitch, -0.15, rightRoll);
      this.setBoneCharRotation('rightForeArm', elbowPitch, 0.3, 0);
      this.setBoneCharRotation('leftArm', armPitch, 0.15, leftRoll);
      this.setBoneCharRotation('leftForeArm', elbowPitch, -0.3, 0);
      this.setBoneCharRotation('leftUpLeg', -0.36, 0.12, 0.08);
      this.setBoneCharRotation('leftLeg', 0.54, 0, 0);
      this.setBoneCharRotation('rightUpLeg', 0.16, -0.12, -0.08);
      this.setBoneCharRotation('rightLeg', 0.36, 0, 0);
    } else if (state === 'skill_charge') {
      // Hunched shoulder-ram rush for Q ("Shield-less Charge")
      const p = Math.min(1, t / 0.46);
      const drive = Math.sin(p * Math.PI);
      const stride = Math.sin(t * 24.0);

      this.offsetHipsY(-0.14 - 0.06 * drive);
      this.setBoneCharRotation('hips', 0.28, -0.42, 0.06 * stride);
      this.setBoneCharRotation('spine', 0.44, -0.28, 0);
      this.setBoneCharRotation('spine1', 0.22, -0.14, 0);
      this.setBoneCharRotation('head', -0.48, 0.55, 0);

      // Left shoulder tucked forward as ramming prow; right warhammer swept back
      this.setBoneCharRotation('leftShoulder', 0, -0.25, 0.18);
      this.setBoneCharRotation('leftArm', -0.58, 0.55, -0.12);
      this.setBoneCharRotation('leftForeArm', -1.15, -0.35, 0);
      this.setBoneCharRotation('rightArm', 0.42, -0.45, 0.42);
      this.setBoneCharRotation('rightForeArm', -0.62, 0.22, 0);

      this.setBoneCharRotation('leftUpLeg', -0.48 + stride * 0.42, 0.1, 0.06);
      this.setBoneCharRotation('leftLeg', 0.72 + Math.max(0, -stride) * 0.45, 0, 0);
      this.setBoneCharRotation('rightUpLeg', 0.28 - stride * 0.42, -0.1, -0.06);
      this.setBoneCharRotation('rightLeg', 0.52 + Math.max(0, stride) * 0.45, 0, 0);
    } else if (state === 'hit') {
      const p = Math.min(1, t / 0.28);
      const impact = Math.sin(p * Math.PI);
      this.offsetHipsY(-0.08 * impact);
      this.setBoneCharRotation('hips', -0.12 * impact, 0.1 * impact, 0);
      this.setBoneCharRotation('spine', -0.28 * impact, -0.15 * impact, 0.06 * impact);
      this.setBoneCharRotation('head', -0.22 * impact, 0.18 * impact, 0);
      this.setBoneCharRotation('leftArm', -0.45 * impact - 0.2, 0.2, -0.28);
      this.setBoneCharRotation('leftForeArm', -0.85, -0.25, 0);
      this.setBoneCharRotation('rightArm', -0.38 * impact - 0.2, -0.2, 0.32);
      this.setBoneCharRotation('rightForeArm', -0.78, 0.25, 0);
      this.setBoneCharRotation('leftUpLeg', -0.18, 0.08, 0.06);
      this.setBoneCharRotation('leftLeg', 0.3, 0, 0);
      this.setBoneCharRotation('rightUpLeg', 0.06, -0.08, -0.06);
      this.setBoneCharRotation('rightLeg', 0.24, 0, 0);
    } else if (state === 'victory') {
      const sway = Math.sin(g * 2.6) * 0.06;
      const pump = Math.abs(Math.sin(g * 4.2)) * 0.14;
      this.offsetHipsY(0.03 + pump * 0.25);
      this.setBoneCharRotation('hips', -0.04, sway * 0.5, 0);
      this.setBoneCharRotation('spine', -0.16, -sway * 0.5, 0);
      this.setBoneCharRotation('head', -0.18, sway, 0);
      this.setBoneCharRotation('rightArm', -1.85 - pump, -0.15, -0.18);
      this.setBoneCharRotation('rightForeArm', -0.25, 0.2, 0);
      this.setBoneCharRotation('leftArm', -0.35, 0.25, -0.55);
      this.setBoneCharRotation('leftForeArm', -1.05, -0.35, 0);
      this.setBoneCharRotation('leftUpLeg', -0.12, 0.1, 0.06);
      this.setBoneCharRotation('leftLeg', 0.2, 0, 0);
      this.setBoneCharRotation('rightUpLeg', -0.12, -0.1, -0.06);
      this.setBoneCharRotation('rightLeg', 0.2, 0, 0);
    } else if (state === 'skill_slam') {
      // Earthquake Slam: upward hop + two-handed overhead wind-up -> heavy ground slam & squat recoil
      const p = Math.min(1, t / 0.7);
      let hipsYOffset = 0;
      let spinePitch = 0;
      let armPitch = -0.3;
      let rightArmRoll = 0.2;
      let leftArmRoll = -0.2;
      let elbowPitch = -0.6;
      let thighPitch = -0.15;
      let kneePitch = 0.25;

      if (p < 0.38) {
        // Upward hop & both gauntlets raised high overhead
        const u = p / 0.38;
        const ease = Math.sin(u * Math.PI * 0.5);
        hipsYOffset = 0.52 * ease;
        spinePitch = -0.26 * ease;
        armPitch = -0.3 - 1.15 * ease; // swing arms forward & up
        rightArmRoll = -1.35 * ease; // raise RightArm high overhead
        leftArmRoll = 1.25 * ease; // raise LeftArm high overhead
        elbowPitch = -0.45;
        thighPitch = -0.58 * ease; // tucked hop knees
        kneePitch = 0.98 * ease;
      } else if (p < 0.64) {
        // Violent downward overhead ground slam!
        const d = (p - 0.38) / 0.26;
        const ease = d * d;
        hipsYOffset = 0.52 * (1 - ease) - 0.2 * ease;
        spinePitch = -0.26 + 0.88 * ease; // slam torso violently forward (+0.62)
        armPitch = -1.45 + 0.55 * ease; // smash hammer down in front of boots
        rightArmRoll = -1.35 + 1.65 * ease;
        leftArmRoll = 1.25 - 1.55 * ease;
        elbowPitch = -0.25;
        thighPitch = -0.58 - 0.15 * ease;
        kneePitch = 0.98 + 0.28 * ease;
      } else {
        // Heavy jump-squat impact recovery back toward stance
        const r = (p - 0.64) / 0.36;
        hipsYOffset = -0.2 * (1 - r);
        spinePitch = 0.62 * (1 - r);
        armPitch = -0.9 + 0.55 * r;
        rightArmRoll = 0.3;
        leftArmRoll = -0.3;
        elbowPitch = -0.25 - 0.4 * r;
        thighPitch = -0.73 * (1 - r) - 0.14 * r;
        kneePitch = 1.26 * (1 - r) + 0.24 * r;
      }

      this.offsetHipsY(hipsYOffset);
      this.setBoneCharRotation('hips', spinePitch * 0.35, 0, 0);
      this.setBoneCharRotation('spine', spinePitch * 0.5, 0, 0);
      this.setBoneCharRotation('spine1', spinePitch * 0.35, 0, 0);
      this.setBoneCharRotation('head', -spinePitch * 0.45, 0, 0);

      this.setBoneCharRotation('rightArm', armPitch, -0.15, rightArmRoll);
      this.setBoneCharRotation('rightForeArm', elbowPitch, 0.35, 0);
      this.setBoneCharRotation('leftArm', armPitch, 0.15, leftArmRoll);
      this.setBoneCharRotation('leftForeArm', elbowPitch, -0.35, 0);

      this.setBoneCharRotation('leftUpLeg', thighPitch, 0.12, 0.08);
      this.setBoneCharRotation('leftLeg', kneePitch, 0, 0);
      this.setBoneCharRotation('rightUpLeg', thighPitch, -0.12, -0.08);
      this.setBoneCharRotation('rightLeg', kneePitch, 0, 0);
    } else if (state === 'die') {
      // Over-the-top dramatic flat-on-his-back flop — plays ONCE and holds on final frame (no looping!)
      const rawP = Math.min(1, t / 0.58);
      // Slight bounce settle on landing (clamped at 1.0 forever after 0.58s)
      const ease =
        rawP < 0.8
          ? (rawP / 0.8) * (rawP / 0.8)
          : 1.0 - Math.sin(((rawP - 0.8) / 0.2) * Math.PI) * 0.06;

      // Drop Hips smoothly to floor height and flop flat backward (-88 deg around Character X)
      this.offsetHipsY(-0.56 * ease);
      this.setBoneCharRotation('hips', -Math.PI * 0.48 * ease, 0.08 * ease, 0.05 * ease);
      this.setBoneCharRotation('spine', -0.12 * ease, 0, 0);
      this.setBoneCharRotation('head', -0.15 * ease, 0.2 * ease, 0);

      // Oversized gauntlets flop wide to his sides dramatically
      this.setBoneCharRotation('leftArm', 0.15 * ease, 0, 0.48 * ease);
      this.setBoneCharRotation('leftForeArm', -0.25 * ease, 0, 0);
      this.setBoneCharRotation('rightArm', 0.15 * ease, 0, -0.48 * ease);
      this.setBoneCharRotation('rightForeArm', -0.25 * ease, 0, 0);

      // Legs splay out slightly flat on the stone
      this.setBoneCharRotation('leftUpLeg', -0.08 * ease, 0.15 * ease, 0.18 * ease);
      this.setBoneCharRotation('leftLeg', 0.12 * ease, 0, 0);
      this.setBoneCharRotation('rightUpLeg', -0.08 * ease, -0.15 * ease, -0.18 * ease);
      this.setBoneCharRotation('rightLeg', 0.12 * ease, 0, 0);
    }
  }

  private offsetHipsY(deltaY: number): void {
    const rec = this.boneRecords.get('hips');
    if (!rec) return;
    rec.bone.position.y = Math.max(0.14, rec.restPos.y + deltaY);
  }

  private setBoneCharRotation(
    key: keyof GarrikBoneMap,
    pitchX: number,
    yawY: number,
    rollZ: number
  ): void {
    const rec = this.boneRecords.get(key);
    if (!rec) return;

    rec.bone.quaternion.copy(rec.restQuat);
    if (yawY !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisY, yawY);
      rec.bone.quaternion.multiply(this._qStep);
    }
    if (pitchX !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisX, pitchX);
      rec.bone.quaternion.multiply(this._qStep);
    }
    if (rollZ !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisZ, rollZ);
      rec.bone.quaternion.multiply(this._qStep);
    }
  }

  private applyAdditionalCharRotation(
    key: keyof GarrikBoneMap,
    pitchX: number,
    yawY: number,
    rollZ: number
  ): void {
    const rec = this.boneRecords.get(key);
    if (!rec) return;

    if (yawY !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisY, yawY);
      rec.bone.quaternion.multiply(this._qStep);
    }
    if (pitchX !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisX, pitchX);
      rec.bone.quaternion.multiply(this._qStep);
    }
    if (rollZ !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisZ, rollZ);
      rec.bone.quaternion.multiply(this._qStep);
    }
  }

  private updateMithrilShimmer(resilienceStacks: number): void {
    const clampedStacks = Math.max(0, Math.min(5, resilienceStacks));
    const shimmerPulse = 0.55 + 0.45 * Math.sin(this.totalElapsed * (3.5 + clampedStacks * 1.4));
    const emissiveIntensity =
      clampedStacks > 0 ? (0.06 + clampedStacks * 0.085) * shimmerPulse : 0;

    for (let i = 0; i < this.bundle.mithrilMaterials.length; i++) {
      const mat = this.bundle.mithrilMaterials[i];
      if (clampedStacks > 0) {
        mat.emissive.setHex(clampedStacks >= 4 ? 0xf59e0b : 0x7dd3fc);
        mat.emissiveIntensity = emissiveIntensity;
      } else {
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      }
    }
  }

  private updateMotionBlurTrail(): void {
    const trailMat = this.bundle.motionBlurArc.material as THREE.MeshBasicMaterial;
    if (this.currentState === 'attack_light' || this.currentState === 'attack_heavy') {
      const isHeavy = this.currentState === 'attack_heavy';
      const fade = Math.max(0, 1 - this.stateElapsed / (isHeavy ? 0.44 : 0.42));
      trailMat.color.setHex(isHeavy ? 0xf97316 : 0xfde047);
      trailMat.opacity = fade * (isHeavy ? 0.85 : 0.65);
      this.bundle.motionBlurArc.scale.setScalar(isHeavy ? 1.65 : 1.3);
      this.bundle.motionBlurArc.rotation.y = -Math.PI * 0.5 + this.stateElapsed * (isHeavy ? 12 : 10);
    } else {
      trailMat.opacity *= 0.8;
    }
  }
}
