import * as THREE from 'three';
import { HeroAnimState } from '../../../shared/protocol';
import { BedpaniaInstanceBundle, HumanoidBoneMap, RigAnimationMode } from './AssetManager';
import { DirectionalLocomotionState, LocomotionDirection } from './LocomotionBlender';
import { BedpaniaRig } from './BedpaniaRig';

export type BedpaniaAnimState =
  | 'idle'
  | 'run'
  | 'cast_leech'
  | 'cast_poultice'
  | 'cast_bandage'
  | 'cast_bedside'
  | 'cast_ward'
  | 'tonic_hiccup'
  | 'hit'
  | 'die'
  | 'victory';

export interface BedpaniaSyncInput {
  animState: HeroAnimState;
  vx: number;
  vz: number;
  hp: number;
  respawnTimer: number;
  hiccupStacks?: number;
  rootTimer?: number;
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

export const BEDPANIA_CROSSFADE_DURATION = 0.14;

const CHAR_X = new THREE.Vector3(1, 0, 0);
const CHAR_Y = new THREE.Vector3(0, 1, 0);
const CHAR_Z = new THREE.Vector3(0, 0, 1);

const BEDPANIA_CLIP_MATCHERS: Record<BedpaniaAnimState, string[]> = {
  idle: ['idle', 'stand', 'breath'],
  run: ['run', 'running', 'sprint', 'walk'],
  cast_leech: ['leech', 'attack', 'cast'],
  cast_poultice: ['poultice', 'throw', 'lob'],
  cast_bandage: ['bandage', 'wrap', 'shield'],
  cast_bedside: ['bedside', 'swat', 'cleave', 'shove'],
  cast_ward: ['ward', 'ult', 'channel'],
  tonic_hiccup: ['hiccup', 'jump', 'hop'],
  hit: ['hit', 'stagger', 'hurt'],
  die: ['die', 'death', 'fall'],
  victory: ['victory', 'win', 'cheer'],
};

/**
 * 11-state skeletal animation controller for Sister Bedpania ("Matron of Brisk Triage").
 * Calibrated specifically for `bedpania.glb`'s ~43° A-pose SmartRigArmature (72 joints):
 * - Enters stern, brisk nurse `idle` immediately on frame 0 (never renders raw A-pose)
 * - Smooth 0.14s quaternion slerp crossfade between states
 * - Hybrid embedded Mixamo `Running` clip for straight sprints + 8-way procedural brisk stride
 * - Dedicated slapstick `tonic_hiccup` procedural vertical hop + torso squash/stretch + shoulder jerk + bubble pop
 * - Zero per-frame heap allocations across all bone pose and VFX updates
 */
export class BedpaniaAnimationController {
  public readonly mode: RigAnimationMode;
  public readonly boneCount: number;
  public readonly rig: BedpaniaRig;

  private readonly bundle: BedpaniaInstanceBundle;
  private readonly mixer: THREE.AnimationMixer | null;
  private readonly clipActions: Map<BedpaniaAnimState, THREE.AnimationAction> = new Map();
  private readonly boneRecords: Map<keyof HumanoidBoneMap, BoneRestRecord> = new Map();
  private readonly allBoneRecords: BoneRestRecord[] = [];

  private currentState: BedpaniaAnimState = 'idle';
  private stateElapsed = 0;
  private totalElapsed = 0;
  private transitionElapsed = BEDPANIA_CROSSFADE_DURATION;
  private transitionStartHipsY = 0;
  private activeMixerState: BedpaniaAnimState | null = null;
  private readonly locomotion = new DirectionalLocomotionState();
  private usingProceduralRun = false;
  private castHandToggle: 'right' | 'left' = 'right';

  private readonly _qStep = new THREE.Quaternion();
  private readonly _qTarget = new THREE.Quaternion();

  constructor(bundle: BedpaniaInstanceBundle, rig: BedpaniaRig) {
    if (!bundle.isRigged || bundle.boneCount === 0) {
      throw new Error(
        '[BedpaniaAnimationController] Cannot initialize without a rigged skeleton (boneCount === 0).'
      );
    }

    this.bundle = bundle;
    this.rig = rig;
    this.boneCount = bundle.boneCount;
    this.mode = bundle.animationMode;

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

    if (bundle.animations && bundle.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(bundle.modelRoot);
      this.bindEmbeddedClips(bundle.animations);
    } else {
      this.mixer = null;
    }

    this.applyImmediateIdlePose();
  }

  private bindEmbeddedClips(clips: THREE.AnimationClip[]): void {
    if (!this.mixer) return;
    (Object.keys(BEDPANIA_CLIP_MATCHERS) as BedpaniaAnimState[]).forEach((state) => {
      const patterns = BEDPANIA_CLIP_MATCHERS[state];
      const match = clips.find((clip) => {
        const lower = (clip.name || '').toLowerCase();
        return patterns.some((p) => lower.includes(p));
      });
      if (match && this.mixer) {
        const action = this.mixer.clipAction(match);
        if (state !== 'idle' && state !== 'run') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = state === 'die' || state === 'victory';
        }
        this.clipActions.set(state, action);
      }
    });
  }

  public getState(): BedpaniaAnimState {
    return this.currentState;
  }

  public getLocomotionDirection(): LocomotionDirection {
    return this.locomotion.direction;
  }

  public getActiveCastHand(): 'right' | 'left' {
    return this.castHandToggle;
  }

  public isCrossfading(): boolean {
    return this.transitionElapsed < BEDPANIA_CROSSFADE_DURATION;
  }

  public resolveState(input: BedpaniaSyncInput): BedpaniaAnimState {
    if (
      input.respawnTimer > 0 ||
      input.hp <= 0 ||
      input.animState === 'die' ||
      input.animState === 'dead'
    ) {
      return 'die';
    }
    if (input.animState === 'tonic_hiccup' || (input.rootTimer ?? 0) > 0) {
      return 'tonic_hiccup';
    }
    if (input.animState === 'cast_ward') return 'cast_ward';
    if (input.animState === 'cast_bedside') return 'cast_bedside';
    if (input.animState === 'cast_bandage') return 'cast_bandage';
    if (input.animState === 'cast_poultice') return 'cast_poultice';
    if (input.animState === 'cast_leech' || input.animState === 'attack' || input.animState === 'cast') {
      return 'cast_leech';
    }
    if (input.animState === 'victory' || input.animState === 'extracted') return 'victory';
    if (input.animState === 'hit' || input.animState === 'knockback') return 'hit';

    const speedSq = input.vx * input.vx + input.vz * input.vz;
    if (input.animState === 'run' || speedSq > 0.25) {
      return 'run';
    }
    return 'idle';
  }

  private transitionTo(nextState: BedpaniaAnimState): void {
    const prevState = this.currentState;
    if (prevState === nextState) return;

    if (nextState === 'cast_leech' || nextState === 'cast_poultice') {
      this.castHandToggle = this.castHandToggle === 'right' ? 'left' : 'right';
    }

    for (let i = 0; i < this.allBoneRecords.length; i++) {
      const rec = this.allBoneRecords[i];
      rec.transitionStartQuat.copy(rec.bone.quaternion);
    }
    const hipsRec = this.boneRecords.get('hips');
    this.transitionStartHipsY = hipsRec ? hipsRec.bone.position.y : 0;

    if (this.mixer && this.activeMixerState !== null) {
      const prevAction = this.clipActions.get(this.activeMixerState);
      if (prevAction) prevAction.fadeOut(BEDPANIA_CROSSFADE_DURATION);
      this.activeMixerState = null;
    }

    this.currentState = nextState;
    this.stateElapsed = 0;
    this.transitionElapsed = 0;
    this.usingProceduralRun = false;
    this.bundle.modelRoot.scale.set(1, 1, 1);
    this.bundle.modelRoot.position.y = 0;

    const nextAction = this.clipActions.get(nextState);
    if (this.mixer && nextAction && nextState !== 'run') {
      nextAction.reset();
      nextAction.fadeIn(BEDPANIA_CROSSFADE_DURATION);
      nextAction.play();
      this.activeMixerState = nextState;
    }
  }

  public update(dt: number, input: BedpaniaSyncInput): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.totalElapsed += safeDt;

    const targetState = this.resolveState(input);
    if (targetState !== this.currentState) {
      this.transitionTo(targetState);
    }
    this.stateElapsed += safeDt;
    this.transitionElapsed = Math.min(BEDPANIA_CROSSFADE_DURATION, this.transitionElapsed + safeDt);

    const isRunning = this.currentState === 'run';
    this.locomotion.update(safeDt, input.vx, input.vz, input.aimAngle ?? 0, isRunning);

    if (this.currentState === 'run') {
      const runAction = this.clipActions.get('run');
      const wantsClip = Boolean(this.mixer && runAction && this.locomotion.isPureForward());
      if (wantsClip && runAction && this.mixer) {
        if (this.activeMixerState !== 'run') {
          runAction.reset();
          runAction.fadeIn(BEDPANIA_CROSSFADE_DURATION);
          runAction.play();
          this.activeMixerState = 'run';
          this.usingProceduralRun = false;
        }
        runAction.timeScale = THREE.MathUtils.clamp(this.locomotion.speed / 5.4, 0.75, 1.38);
        this.mixer.update(safeDt);
        this.bundle.modelRoot.rotation.set(
          this.locomotion.leanPitch * 0.55,
          this.locomotion.hipYaw * 0.65,
          this.locomotion.leanRoll * 0.55
        );
      } else {
        if (this.activeMixerState === 'run' && runAction) {
          runAction.stop();
          this.activeMixerState = null;
        }
        this.usingProceduralRun = true;
        this.bundle.modelRoot.rotation.set(0, 0, 0);
        this.applyProceduralPose();
      }
    } else if (this.mixer && this.activeMixerState === this.currentState) {
      this.bundle.modelRoot.rotation.set(0, 0, 0);
      this.mixer.update(safeDt);
    } else {
      this.bundle.modelRoot.rotation.set(0, 0, 0);
      this.applyProceduralPose();
    }

    // Procedural vertical hop + comedic squash-stretch during Tonic Hiccups!
    if (this.currentState === 'tonic_hiccup') {
      const p = Math.min(1, this.stateElapsed / 0.6);
      const hop = Math.sin(p * Math.PI); // 0 -> 1 -> 0 clean arc
      const squash = p < 0.25 ? 1 - 0.14 * (p / 0.25) : 1 + 0.12 * Math.sin((p - 0.25) * Math.PI * 1.33);
      const wide = 1 / Math.sqrt(Math.max(0.75, squash));
      this.bundle.modelRoot.position.y = hop * 0.38;
      this.bundle.modelRoot.scale.set(wide, squash, wide);
    } else {
      this.bundle.modelRoot.position.y = 0;
      this.bundle.modelRoot.scale.set(1, 1, 1);
    }

    const castGlow =
      this.currentState === 'cast_ward'
        ? 1.0
        : this.currentState === 'cast_bandage' || this.currentState === 'cast_poultice'
          ? 0.85
          : this.currentState === 'cast_bedside' || this.currentState === 'cast_leech'
            ? 0.65
            : 0.12;

    this.rig.updateVfx(safeDt, {
      hiccupActive: this.currentState === 'tonic_hiccup',
      hiccupStacks: input.hiccupStacks ?? 0,
      castGlow,
      isDead: this.currentState === 'die',
      showBedpan: this.currentState === 'cast_bedside' || this.currentState === 'victory',
    });
  }

  private applyImmediateIdlePose(): void {
    this.currentState = 'idle';
    this.transitionElapsed = BEDPANIA_CROSSFADE_DURATION;
    this.applyProceduralPose();
  }

  private setBoneCharRot(
    key: keyof HumanoidBoneMap,
    rx: number,
    ry: number,
    rz: number,
    blendWeight: number
  ): void {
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

    if (blendWeight >= 0.999) {
      rec.bone.quaternion.copy(this._qTarget);
    } else {
      rec.bone.quaternion.copy(rec.transitionStartQuat).slerp(this._qTarget, blendWeight);
    }
  }

  private setHipsOffsetY(offsetY: number, blendWeight: number): void {
    const rec = this.boneRecords.get('hips');
    if (!rec) return;
    const targetY = rec.restPos.y + offsetY;
    rec.bone.position.y =
      blendWeight >= 0.999
        ? targetY
        : THREE.MathUtils.lerp(this.transitionStartHipsY, targetY, blendWeight);
  }

  /**
   * Calibrated for `bedpania.glb` (~43° A-pose):
   * Mild inward rz (left: -0.35, right: +0.35) brings arms neatly to stern nurse posture
   * without clipping her starched apron or satchel.
   */
  private applyProceduralPose(): void {
    const rawAlpha = Math.min(1, this.transitionElapsed / BEDPANIA_CROSSFADE_DURATION);
    const blend = rawAlpha * rawAlpha * (3 - 2 * rawAlpha);

    for (let i = 0; i < this.allBoneRecords.length; i++) {
      const rec = this.allBoneRecords[i];
      if (blend >= 0.999) {
        rec.bone.quaternion.copy(rec.restQuat);
      } else {
        rec.bone.quaternion.copy(rec.transitionStartQuat).slerp(rec.restQuat, blend);
      }
    }

    const t = this.totalElapsed;
    const st = this.stateElapsed;

    switch (this.currentState) {
      case 'idle': {
        const breath = Math.sin(t * 2.4);
        this.setHipsOffsetY(breath * 0.008, blend);
        this.setBoneCharRot('hips', 0.02, -0.04, 0, blend);
        this.setBoneCharRot('spine', -0.02 + breath * 0.015, 0.04, 0, blend);
        this.setBoneCharRot('spine2', -0.02 + breath * 0.015, 0, 0, blend);
        this.setBoneCharRot('head', 0.02 - breath * 0.012, Math.sin(t * 0.9) * 0.06, 0, blend);

        // Stern matron stance: hands poised near apron/satchel
        this.setBoneCharRot('leftArm', -0.22 + breath * 0.02, 0.14, -0.44, blend);
        this.setBoneCharRot('leftForeArm', -0.58, 0.18, 0, blend);
        this.setBoneCharRot('rightArm', -0.26 - breath * 0.02, -0.14, 0.44, blend);
        this.setBoneCharRot('rightForeArm', -0.62, -0.18, 0, blend);

        this.setBoneCharRot('leftUpLeg', -0.05, 0.05, -0.04, blend);
        this.setBoneCharRot('leftLeg', 0.09, 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', 0.04, -0.05, 0.04, blend);
        this.setBoneCharRot('rightLeg', 0.08, 0, 0, blend);
        break;
      }

      case 'run': {
        const p = this.locomotion.stridePhase;
        const sinP = Math.sin(p);
        const cosP = Math.cos(p);
        const absF = Math.abs(this.locomotion.forward);
        const absR = Math.abs(this.locomotion.right);
        const stride = 0.42 + 0.36 * absF;

        this.setHipsOffsetY(Math.abs(sinP) * 0.04 - 0.02, blend);
        this.setBoneCharRot(
          'hips',
          0.05 + this.locomotion.leanPitch * 0.35,
          this.locomotion.hipYaw,
          this.locomotion.leanRoll * 0.35,
          blend
        );
        this.setBoneCharRot(
          'spine',
          0.06 + this.locomotion.leanPitch * 0.65,
          -this.locomotion.hipYaw * 0.72,
          this.locomotion.leanRoll * 0.45,
          blend
        );
        this.setBoneCharRot('head', -0.06, -this.locomotion.hipYaw * 0.25, 0, blend);

        this.setBoneCharRot('leftUpLeg', -sinP * stride - 0.06, 0, -cosP * 0.24 * absR, blend);
        this.setBoneCharRot('leftLeg', Math.max(0.08, sinP * 0.72 + 0.16), 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', sinP * stride - 0.06, 0, cosP * 0.24 * absR, blend);
        this.setBoneCharRot('rightLeg', Math.max(0.08, -sinP * 0.72 + 0.16), 0, 0, blend);

        this.setBoneCharRot('leftArm', sinP * 0.48 - 0.16, 0.1, -0.34, blend);
        this.setBoneCharRot('leftForeArm', -0.68, 0.12, 0, blend);
        this.setBoneCharRot('rightArm', -sinP * 0.48 - 0.16, -0.1, 0.34, blend);
        this.setBoneCharRot('rightForeArm', -0.68, -0.12, 0, blend);
        break;
      }

      case 'cast_leech': {
        const snap = Math.sin(Math.min(1, st / 0.28) * Math.PI);
        const rightLead = this.castHandToggle === 'right';
        const yawSign = rightLead ? 1 : -1;
        this.setHipsOffsetY(-0.02 * snap, blend);
        this.setBoneCharRot('hips', 0.04, -0.16 * yawSign * snap, 0, blend);
        this.setBoneCharRot('spine', 0.06, 0.28 * yawSign * snap, 0, blend);
        this.setBoneCharRot('head', -0.03, -0.12 * yawSign * snap, 0, blend);

        if (rightLead) {
          this.setBoneCharRot('rightArm', -1.18 * snap - 0.22, -0.18, 0.22, blend);
          this.setBoneCharRot('rightForeArm', -0.18, -0.1, 0, blend);
          this.setBoneCharRot('leftArm', -0.16, 0.12, -0.4, blend);
          this.setBoneCharRot('leftForeArm', -0.58, 0.12, 0, blend);
        } else {
          this.setBoneCharRot('leftArm', -1.18 * snap - 0.22, 0.18, -0.22, blend);
          this.setBoneCharRot('leftForeArm', -0.18, 0.1, 0, blend);
          this.setBoneCharRot('rightArm', -0.16, -0.12, 0.4, blend);
          this.setBoneCharRot('rightForeArm', -0.58, -0.12, 0, blend);
        }
        break;
      }

      case 'cast_poultice': {
        // Brisk underhand-to-overhead medicinal poultice lob
        const p = Math.min(1, st / 0.4);
        const arc = Math.sin(p * Math.PI);
        this.setHipsOffsetY(-0.04 * (1 - arc), blend);
        this.setBoneCharRot('hips', 0.08 * arc, 0.18 * arc, 0, blend);
        this.setBoneCharRot('spine', -0.12 * arc, -0.22 * arc, 0, blend);
        this.setBoneCharRot('rightArm', -1.45 * arc - 0.2, -0.14, 0.12, blend);
        this.setBoneCharRot('rightForeArm', -0.25, -0.1, 0, blend);
        this.setBoneCharRot('leftArm', -0.45 * arc - 0.15, 0.15, -0.32, blend);
        this.setBoneCharRot('leftForeArm', -0.52, 0.12, 0, blend);
        break;
      }

      case 'cast_bandage': {
        // Twin-hand brisk starch bandage wrap push forward
        const p = Math.min(1, st / 0.38);
        const push = Math.sin(p * Math.PI);
        this.setHipsOffsetY(-0.03 * push, blend);
        this.setBoneCharRot('spine', 0.1 * push, 0, 0, blend);
        this.setBoneCharRot('leftArm', -1.12 * push - 0.24, 0.24, -0.18, blend);
        this.setBoneCharRot('leftForeArm', -0.35 + 0.2 * push, 0.2, 0, blend);
        this.setBoneCharRot('rightArm', -1.12 * push - 0.24, -0.24, 0.18, blend);
        this.setBoneCharRot('rightForeArm', -0.35 + 0.2 * push, -0.2, 0, blend);
        break;
      }

      case 'cast_bedside': {
        // Wide 110° forceful swat/shove cone across the body
        const p = Math.min(1, st / 0.42);
        const sweep = THREE.MathUtils.lerp(-0.95, 0.95, Math.min(1, p * 1.35));
        this.setHipsOffsetY(-0.05, blend);
        this.setBoneCharRot('hips', 0.08, sweep * 0.45, 0, blend);
        this.setBoneCharRot('spine', 0.12, sweep * 0.65, 0, blend);
        this.setBoneCharRot('rightArm', -0.88, -0.45 + sweep * 0.4, 0.12, blend);
        this.setBoneCharRot('rightForeArm', -0.25, -0.15, 0, blend);
        this.setBoneCharRot('leftArm', -0.52, 0.28, -0.24, blend);
        this.setBoneCharRot('leftForeArm', -0.55, 0.15, 0, blend);
        break;
      }

      case 'cast_ward': {
        // Dramatic Emergency Ward deployment: raise both hands high then plant triage aura
        const p = Math.min(1, st / 0.56);
        const lift = p < 0.45 ? p / 0.45 : 1 - (p - 0.45) / 0.55;
        this.setHipsOffsetY(lift * 0.06 - 0.03, blend);
        this.setBoneCharRot('spine', -0.18 * lift + 0.08, 0, 0, blend);
        this.setBoneCharRot('head', -0.22 * lift, 0, 0, blend);
        this.setBoneCharRot('leftArm', -1.85 * lift - 0.35, 0.18, 0.12, blend);
        this.setBoneCharRot('leftForeArm', -0.22, 0.1, 0, blend);
        this.setBoneCharRot('rightArm', -1.85 * lift - 0.35, -0.18, -0.12, blend);
        this.setBoneCharRot('rightForeArm', -0.22, -0.1, 0, blend);
        break;
      }

      case 'tonic_hiccup': {
        // Comedic involuntary hiccup: puffed chest, hands flying to mouth/shoulders, head jerk!
        const p = Math.min(1, st / 0.6);
        const jerk = Math.sin(p * Math.PI * 2.0) * (1 - p * 0.4);
        const pop = Math.sin(p * Math.PI);
        this.setHipsOffsetY(pop * 0.05, blend);
        this.setBoneCharRot('spine', -0.24 * pop + jerk * 0.12, 0, jerk * 0.08, blend);
        this.setBoneCharRot('spine2', -0.18 * pop, 0, -jerk * 0.08, blend);
        this.setBoneCharRot('head', -0.32 * pop - jerk * 0.14, jerk * 0.12, 0, blend);
        this.setBoneCharRot('leftShoulder', 0, 0, 0.25 * pop, blend);
        this.setBoneCharRot('rightShoulder', 0, 0, -0.25 * pop, blend);
        // Hands fly up toward collar/mouth in indignant surprise
        this.setBoneCharRot('leftArm', -0.95 * pop - 0.25, 0.32, -0.18, blend);
        this.setBoneCharRot('leftForeArm', -1.25 * pop - 0.35, 0.35, 0, blend);
        this.setBoneCharRot('rightArm', -0.95 * pop - 0.25, -0.32, 0.18, blend);
        this.setBoneCharRot('rightForeArm', -1.25 * pop - 0.35, -0.35, 0, blend);
        this.setBoneCharRot('leftUpLeg', -0.18 * pop, 0, -0.06, blend);
        this.setBoneCharRot('leftLeg', 0.35 * pop, 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', -0.18 * pop, 0, 0.06, blend);
        this.setBoneCharRot('rightLeg', 0.35 * pop, 0, 0, blend);
        break;
      }

      case 'hit': {
        const recoil = Math.sin(Math.min(1, st / 0.28) * Math.PI);
        this.setHipsOffsetY(-0.04 * recoil, blend);
        this.setBoneCharRot('spine', -0.28 * recoil, 0.12 * recoil, 0, blend);
        this.setBoneCharRot('head', -0.2 * recoil, 0, 0, blend);
        this.setBoneCharRot('leftArm', -0.35 * recoil, 0.15, -0.22, blend);
        this.setBoneCharRot('rightArm', -0.35 * recoil, -0.15, 0.22, blend);
        break;
      }

      case 'die': {
        const fall = Math.min(1, st / 0.55);
        const eased = 1 - Math.pow(1 - fall, 3);
        this.setHipsOffsetY(-0.62 * eased, blend);
        this.setBoneCharRot('hips', -1.35 * eased, 0.2 * eased, 0.14 * eased, blend);
        this.setBoneCharRot('spine', -0.18 * eased, 0, 0, blend);
        this.setBoneCharRot('leftArm', -0.35 * eased, 0.2, -0.12, blend);
        this.setBoneCharRot('rightArm', -0.45 * eased, -0.2, 0.12, blend);
        this.setBoneCharRot('leftUpLeg', 0.24 * eased, 0, -0.1, blend);
        this.setBoneCharRot('rightUpLeg', 0.18 * eased, 0, 0.12, blend);
        break;
      }

      case 'victory': {
        const sway = Math.sin(t * 2.8) * 0.05;
        this.setHipsOffsetY(0.02 + Math.abs(sway) * 0.2, blend);
        this.setBoneCharRot('spine', -0.06, sway, 0, blend);
        this.setBoneCharRot('head', -0.06, sway * 1.4, 0, blend);
        this.setBoneCharRot('leftArm', -1.35, 0.15, 0.15, blend);
        this.setBoneCharRot('leftForeArm', -0.32, 0.1, 0, blend);
        this.setBoneCharRot('rightArm', -1.35, -0.15, -0.15, blend);
        this.setBoneCharRot('rightForeArm', -0.32, -0.1, 0, blend);
        break;
      }
    }
  }
}
