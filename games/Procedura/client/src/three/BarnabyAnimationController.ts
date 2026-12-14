import * as THREE from 'three';
import { HeroAnimState } from '../../../shared/protocol';
import { BarnabyInstanceBundle, HumanoidBoneMap, RigAnimationMode } from './AssetManager';
import { DirectionalLocomotionState, LocomotionDirection } from './LocomotionBlender';
import { BarnabyRig } from './BarnabyRig';

export type BarnabyAnimState =
  | 'idle'
  | 'run'
  | 'cast_inkbolt'
  | 'cast_intern'
  | 'cast_stamp'
  | 'cast_takeover'
  | 'labor_strike'
  | 'hit'
  | 'die'
  | 'victory';

export interface BarnabySyncInput {
  animState: HeroAnimState;
  vx: number;
  vz: number;
  hp: number;
  respawnTimer: number;
  internStacks?: number;
  auditStrikeTimer?: number;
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

export const BARNABY_CROSSFADE_DURATION = 0.14;
const CHAR_X = new THREE.Vector3(1, 0, 0);
const CHAR_Y = new THREE.Vector3(0, 1, 0);
const CHAR_Z = new THREE.Vector3(0, 0, 1);

export class BarnabyAnimationController {
  public readonly mode: RigAnimationMode;
  public readonly boneCount: number;
  public readonly rig: BarnabyRig;

  private readonly bundle: BarnabyInstanceBundle;
  private readonly mixer: THREE.AnimationMixer | null;
  private readonly runAction: THREE.AnimationAction | null = null;
  private readonly boneRecords: Map<keyof HumanoidBoneMap, BoneRestRecord> = new Map();
  private readonly allBoneRecords: BoneRestRecord[] = [];
  private readonly locomotion = new DirectionalLocomotionState();

  private currentState: BarnabyAnimState = 'idle';
  private stateElapsed = 0;
  private totalElapsed = 0;
  private transitionElapsed = BARNABY_CROSSFADE_DURATION;
  private transitionStartHipsY = 0;
  private usingMixerRun = false;

  private readonly _qStep = new THREE.Quaternion();
  private readonly _qTarget = new THREE.Quaternion();

  constructor(bundle: BarnabyInstanceBundle, rig: BarnabyRig) {
    if (!bundle.isRigged || bundle.boneCount === 0) {
      throw new Error('[BarnabyAnimationController] Cannot initialize without rigged skeleton.');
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
    const seen = new Set<THREE.Bone>();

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
      seen.add(bone);
      return rec;
    };

    (Object.keys(bundle.bones) as (keyof HumanoidBoneMap)[]).forEach((key) => {
      const b = bundle.bones[key];
      if (b) this.boneRecords.set(key, registerBone(b));
    });
    for (const b of bundle.allBones) {
      if (!seen.has(b)) registerBone(b);
    }

    const hipsRec = this.boneRecords.get('hips');
    this.transitionStartHipsY = hipsRec ? hipsRec.restPos.y : 0;

    if (bundle.animations && bundle.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(bundle.modelRoot);
      const runClip = bundle.animations.find((c) => (c.name || '').toLowerCase().includes('run'));
      if (runClip) this.runAction = this.mixer.clipAction(runClip);
    } else {
      this.mixer = null;
    }

    this.applyProceduralPose();
  }

  public getState(): BarnabyAnimState {
    return this.currentState;
  }

  public getLocomotionDirection(): LocomotionDirection {
    return this.locomotion.direction;
  }

  public resolveState(input: BarnabySyncInput): BarnabyAnimState {
    if (input.respawnTimer > 0 || input.hp <= 0 || input.animState === 'die' || input.animState === 'dead') {
      return 'die';
    }
    if (input.animState === 'labor_strike') return 'labor_strike';
    if (input.animState === 'cast_takeover') return 'cast_takeover';
    if (input.animState === 'cast_stamp') return 'cast_stamp';
    if (input.animState === 'cast_intern') return 'cast_intern';
    if (input.animState === 'cast_inkbolt' || input.animState === 'attack' || input.animState === 'cast') {
      return 'cast_inkbolt';
    }
    if (input.animState === 'victory' || input.animState === 'extracted') return 'victory';
    if (input.animState === 'hit' || input.animState === 'knockback') return 'hit';
    if (input.animState === 'run' || input.vx * input.vx + input.vz * input.vz > 0.25) return 'run';
    return 'idle';
  }

  private transitionTo(nextState: BarnabyAnimState): void {
    if (this.currentState === nextState) return;
    for (let i = 0; i < this.allBoneRecords.length; i++) {
      this.allBoneRecords[i].transitionStartQuat.copy(this.allBoneRecords[i].bone.quaternion);
    }
    const hipsRec = this.boneRecords.get('hips');
    this.transitionStartHipsY = hipsRec ? hipsRec.bone.position.y : 0;
    if (this.usingMixerRun && this.runAction) {
      this.runAction.stop();
      this.usingMixerRun = false;
    }
    this.currentState = nextState;
    this.stateElapsed = 0;
    this.transitionElapsed = 0;
  }

  public update(dt: number, input: BarnabySyncInput): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.totalElapsed += safeDt;

    const target = this.resolveState(input);
    if (target !== this.currentState) this.transitionTo(target);

    this.stateElapsed += safeDt;
    this.transitionElapsed = Math.min(BARNABY_CROSSFADE_DURATION, this.transitionElapsed + safeDt);
    this.locomotion.update(safeDt, input.vx, input.vz, input.aimAngle ?? 0, this.currentState === 'run');

    if (this.currentState === 'run' && this.mixer && this.runAction && this.locomotion.isPureForward()) {
      if (!this.usingMixerRun) {
        this.runAction.reset().fadeIn(BARNABY_CROSSFADE_DURATION).play();
        this.usingMixerRun = true;
      }
      this.runAction.timeScale = THREE.MathUtils.clamp(this.locomotion.speed / 5.4, 0.75, 1.38);
      this.mixer.update(safeDt);
      this.bundle.modelRoot.rotation.set(
        this.locomotion.leanPitch * 0.5,
        this.locomotion.hipYaw * 0.6,
        this.locomotion.leanRoll * 0.5
      );
    } else {
      if (this.usingMixerRun && this.runAction) {
        this.runAction.stop();
        this.usingMixerRun = false;
      }
      this.bundle.modelRoot.rotation.set(0, 0, 0);
      this.applyProceduralPose();
    }

    this.rig.updateVfx(safeDt, {
      internStacks: input.internStacks ?? 1,
      auditStrikeActive: this.currentState === 'labor_strike' || (input.auditStrikeTimer ?? 0) > 0,
      isDead: this.currentState === 'die',
      showStamp: this.currentState === 'cast_stamp' || this.currentState === 'cast_takeover',
    });
  }

  private setBoneCharRot(key: keyof HumanoidBoneMap, rx: number, ry: number, rz: number, blend: number): void {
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
    if (blend >= 0.999) rec.bone.quaternion.copy(this._qTarget);
    else rec.bone.quaternion.copy(rec.transitionStartQuat).slerp(this._qTarget, blend);
  }

  private setHipsOffsetY(offsetY: number, blend: number): void {
    const rec = this.boneRecords.get('hips');
    if (!rec) return;
    const targetY = rec.restPos.y + offsetY;
    rec.bone.position.y = blend >= 0.999 ? targetY : THREE.MathUtils.lerp(this.transitionStartHipsY, targetY, blend);
  }

  private applyProceduralPose(): void {
    const raw = Math.min(1, this.transitionElapsed / BARNABY_CROSSFADE_DURATION);
    const blend = raw * raw * (3 - 2 * raw);
    for (let i = 0; i < this.allBoneRecords.length; i++) {
      const rec = this.allBoneRecords[i];
      if (blend >= 0.999) rec.bone.quaternion.copy(rec.restQuat);
      else rec.bone.quaternion.copy(rec.transitionStartQuat).slerp(rec.restQuat, blend);
    }

    const t = this.totalElapsed;
    const st = this.stateElapsed;
    switch (this.currentState) {
      case 'idle': {
        const b = Math.sin(t * 2.2);
        this.setHipsOffsetY(b * 0.008, blend);
        this.setBoneCharRot('hips', 0.02, -0.05, 0, blend);
        this.setBoneCharRot('spine', 0.08 + b * 0.015, 0.05, 0, blend);
        this.setBoneCharRot('head', -0.05, Math.sin(t * 0.8) * 0.07, 0, blend);
        this.setBoneCharRot('leftArm', -0.34, 0.22, -0.44, blend);
        this.setBoneCharRot('leftForeArm', -0.78, 0.22, 0, blend);
        this.setBoneCharRot('rightArm', -0.28, -0.16, 0.44, blend);
        this.setBoneCharRot('rightForeArm', -0.65, -0.18, 0, blend);
        this.setBoneCharRot('leftUpLeg', -0.05, 0.04, -0.03, blend);
        this.setBoneCharRot('leftLeg', 0.08, 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', 0.04, -0.04, 0.03, blend);
        this.setBoneCharRot('rightLeg', 0.07, 0, 0, blend);
        break;
      }
      case 'run': {
        // Full 8-way directional LocomotionBlender kinematics
        const p = this.locomotion.stridePhase;
        const s = Math.sin(p);
        const c = Math.cos(p);
        const absF = Math.abs(this.locomotion.forward);
        const absR = Math.abs(this.locomotion.right);
        const isBack = this.locomotion.forward < -0.25;
        const sagittalAmp = 0.25 + absF * (isBack ? 0.42 : 0.56);
        const lateralAmp = absR * 0.36;

        this.setHipsOffsetY(Math.abs(s) * 0.038 - (isBack ? 0.04 : 0.02), blend);
        this.setBoneCharRot(
          'hips',
          0.06 + this.locomotion.leanPitch * 0.35,
          this.locomotion.hipYaw + s * 0.06,
          this.locomotion.leanRoll * 0.35,
          blend
        );
        this.setBoneCharRot(
          'spine',
          0.12 + this.locomotion.leanPitch * 0.65,
          this.locomotion.spineCounterYaw * 0.65 - s * 0.06,
          this.locomotion.leanRoll * 0.4,
          blend
        );
        this.setBoneCharRot('spine1', 0.05, this.locomotion.spineCounterYaw * 0.3, 0, blend);
        this.setBoneCharRot('head', -0.1 - this.locomotion.leanPitch * 0.45, -this.locomotion.hipYaw * 0.14, 0, blend);

        this.setBoneCharRot('leftUpLeg', -s * sagittalAmp - 0.06, 0, 0.03 + c * lateralAmp, blend);
        this.setBoneCharRot('leftLeg', Math.max(0.08, s * 0.66 + (isBack ? 0.28 : 0.16)), 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', s * sagittalAmp - 0.06, 0, -0.03 - c * lateralAmp, blend);
        this.setBoneCharRot('rightLeg', Math.max(0.08, -s * 0.66 + (isBack ? 0.28 : 0.16)), 0, 0, blend);

        this.setBoneCharRot('leftArm', s * 0.28 - 0.32, 0.22, -0.35, blend);
        this.setBoneCharRot('leftForeArm', -0.78, 0.2, 0, blend);
        this.setBoneCharRot('rightArm', -s * (0.42 + 0.18 * absF) - 0.16, -0.12, 0.35, blend);
        this.setBoneCharRot('rightForeArm', -0.68 - Math.max(0, s) * 0.2, -0.14, 0, blend);
        break;
      }
      case 'cast_inkbolt': {
        const snap = Math.sin(Math.min(1, st / 0.28) * Math.PI);
        this.setHipsOffsetY(-0.02 * snap, blend);
        this.setBoneCharRot('hips', 0.03, -0.12 * snap, 0, blend);
        this.setBoneCharRot('spine', 0.08, 0.28 * snap, 0, blend);
        this.setBoneCharRot('head', -0.06, -0.18 * snap, 0, blend);
        this.setBoneCharRot('rightArm', -1.25 * snap - 0.2, -0.15, 0.2, blend);
        this.setBoneCharRot('rightForeArm', -0.22, -0.12, 0, blend);
        this.setBoneCharRot('leftArm', -0.45, 0.28, -0.38, blend);
        this.setBoneCharRot('leftForeArm', -0.82, 0.25, 0, blend);
        break;
      }
      case 'cast_intern': {
        // Authoritative clipboard wave & brisk finger-snap summon (Q)
        const p = Math.min(1, st / 0.4);
        const snap = p < 0.4 ? p / 0.4 : Math.sin(((p - 0.4) / 0.6) * Math.PI);
        this.setHipsOffsetY(0.02 * snap, blend);
        this.setBoneCharRot('hips', 0.02, 0.14 * snap, 0, blend);
        this.setBoneCharRot('spine', -0.08 * snap + 0.06, -0.18 * snap, 0, blend);
        this.setBoneCharRot('head', -0.08 * snap, 0.16 * snap, 0, blend);
        // Left arm raises wooden clipboard proudly; right arm waves & snaps fingers
        this.setBoneCharRot('leftArm', -0.88, 0.32, -0.28, blend);
        this.setBoneCharRot('leftForeArm', -0.95, 0.28, 0, blend);
        this.setBoneCharRot('rightArm', -1.38 * snap - 0.3, -0.22, 0.18, blend);
        this.setBoneCharRot('rightForeArm', -0.35 + 0.25 * snap, -0.15, 0, blend);
        break;
      }
      case 'cast_takeover': {
        // Dramatic two-handed audit slam for R ("Hostile Takeover")
        const p = Math.min(1, st / 0.55);
        const isRaise = p < 0.44;
        const u = isRaise ? p / 0.44 : (p - 0.44) / 0.56;
        const raise = isRaise ? 1 - (1 - u) * (1 - u) : 1 - u * u;
        const slam = isRaise ? 0 : 1 - (1 - u) * (1 - u);

        this.setHipsOffsetY(0.08 * raise - 0.14 * slam, blend);
        this.setBoneCharRot('hips', 0.16 * slam, 0, 0, blend);
        this.setBoneCharRot('spine', -0.28 * raise + 0.46 * slam, 0, 0, blend);
        this.setBoneCharRot('head', -0.25 * raise + 0.22 * slam, 0, 0, blend);
        this.setBoneCharRot('leftArm', -2.05 * raise - 0.42 * slam - 0.25, 0.2, 0.18, blend);
        this.setBoneCharRot('leftForeArm', -0.3, 0.15, 0, blend);
        this.setBoneCharRot('rightArm', -2.05 * raise - 0.42 * slam - 0.25, -0.2, -0.18, blend);
        this.setBoneCharRot('rightForeArm', -0.3, -0.15, 0, blend);
        this.setBoneCharRot('leftUpLeg', -0.35 * slam, 0.1, -0.06, blend);
        this.setBoneCharRot('leftLeg', 0.58 * slam, 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', -0.35 * slam, -0.1, 0.06, blend);
        this.setBoneCharRot('rightLeg', 0.58 * slam, 0, 0, blend);
        break;
      }
      case 'cast_stamp': {
        const slam = Math.sin(Math.min(1, st / 0.42) * Math.PI);
        this.setHipsOffsetY(-0.08 * slam, blend);
        this.setBoneCharRot('hips', 0.08 * slam, 0.18 * slam, 0, blend);
        this.setBoneCharRot('spine', 0.32 * slam, -0.22 * slam, 0, blend);
        this.setBoneCharRot('head', 0.14 * slam, 0.12 * slam, 0, blend);
        this.setBoneCharRot('rightArm', -1.55 * slam - 0.2, -0.15, 0.15, blend);
        this.setBoneCharRot('rightForeArm', -0.25, -0.12, 0, blend);
        this.setBoneCharRot('leftArm', -0.52, 0.25, -0.38, blend);
        this.setBoneCharRot('leftForeArm', -0.82, 0.2, 0, blend);
        this.setBoneCharRot('leftUpLeg', -0.22 * slam, 0.06, -0.04, blend);
        this.setBoneCharRot('leftLeg', 0.36 * slam, 0, 0, blend);
        break;
      }
      case 'labor_strike': {
        const sigh = Math.sin(st * 14) * 0.12;
        this.setHipsOffsetY(-0.04, blend);
        this.setBoneCharRot('spine', 0.18, sigh, 0, blend);
        this.setBoneCharRot('head', 0.24, -sigh * 1.2, 0, blend);
        this.setBoneCharRot('leftArm', -0.95, 0.35, -0.15, blend);
        this.setBoneCharRot('leftForeArm', -0.88, 0.25, 0, blend);
        this.setBoneCharRot('rightArm', -0.95, -0.35, 0.15, blend);
        this.setBoneCharRot('rightForeArm', -0.88, -0.25, 0, blend);
        break;
      }
      case 'hit': {
        const r = Math.sin(Math.min(1, st / 0.28) * Math.PI);
        this.setHipsOffsetY(-0.04 * r, blend);
        this.setBoneCharRot('spine', -0.25 * r, 0.12 * r, 0, blend);
        this.setBoneCharRot('head', -0.18 * r, -0.14 * r, 0, blend);
        this.setBoneCharRot('leftArm', -0.45 * r - 0.2, 0.2, -0.32, blend);
        this.setBoneCharRot('rightArm', -0.45 * r - 0.2, -0.2, 0.32, blend);
        break;
      }
      case 'die': {
        const e = 1 - Math.pow(1 - Math.min(1, st / 0.55), 3);
        this.setHipsOffsetY(-0.6 * e, blend);
        this.setBoneCharRot('hips', -1.35 * e, 0.18 * e, 0.12 * e, blend);
        this.setBoneCharRot('spine', -0.16 * e, 0, 0, blend);
        this.setBoneCharRot('leftArm', -0.32 * e, 0.2, -0.25, blend);
        this.setBoneCharRot('rightArm', -0.32 * e, -0.2, 0.25, blend);
        this.setBoneCharRot('leftUpLeg', 0.2 * e, 0.1, -0.1, blend);
        this.setBoneCharRot('rightUpLeg', 0.16 * e, -0.1, 0.1, blend);
        break;
      }
      case 'victory': {
        const sway = Math.sin(t * 2.4) * 0.05;
        this.setHipsOffsetY(0.02 + Math.abs(sway) * 0.18, blend);
        this.setBoneCharRot('spine', -0.06, sway, 0, blend);
        this.setBoneCharRot('head', -0.08, -sway, 0, blend);
        this.setBoneCharRot('leftArm', -1.35, 0.18, 0.12, blend);
        this.setBoneCharRot('leftForeArm', -0.35, 0.15, 0, blend);
        this.setBoneCharRot('rightArm', -1.35, -0.18, -0.12, blend);
        this.setBoneCharRot('rightForeArm', -0.35, -0.15, 0, blend);
        break;
      }
    }
  }
}
