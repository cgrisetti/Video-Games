import * as THREE from 'three';
import { HeroAnimState } from '../../../shared/protocol';
import { HumanoidBoneMap, RigAnimationMode, SneaksworthInstanceBundle } from './AssetManager';
import { DirectionalLocomotionState, LocomotionDirection } from './LocomotionBlender';
import { SneaksworthRig } from './SneaksworthRig';

export type SneaksworthAnimState =
  | 'idle'
  | 'run'
  | 'cast_dagger'
  | 'cast_lunge'
  | 'cast_smoke'
  | 'cast_curtain'
  | 'boot_jingle'
  | 'hit'
  | 'die'
  | 'victory';

export interface SneaksworthSyncInput {
  animState: HeroAnimState;
  vx: number;
  vz: number;
  hp: number;
  respawnTimer: number;
  stealthTimer?: number;
  bootJingleTimer?: number;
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

export const SNEAKSWORTH_CROSSFADE_DURATION = 0.13;
const CHAR_X = new THREE.Vector3(1, 0, 0);
const CHAR_Y = new THREE.Vector3(0, 1, 0);
const CHAR_Z = new THREE.Vector3(0, 0, 1);

export class SneaksworthAnimationController {
  public readonly mode: RigAnimationMode;
  public readonly boneCount: number;
  public readonly rig: SneaksworthRig;

  private readonly bundle: SneaksworthInstanceBundle;
  private readonly mixer: THREE.AnimationMixer | null;
  private readonly runAction: THREE.AnimationAction | null = null;
  private readonly boneRecords: Map<keyof HumanoidBoneMap, BoneRestRecord> = new Map();
  private readonly allBoneRecords: BoneRestRecord[] = [];
  private readonly locomotion = new DirectionalLocomotionState();

  private currentState: SneaksworthAnimState = 'idle';
  private stateElapsed = 0;
  private totalElapsed = 0;
  private transitionElapsed = SNEAKSWORTH_CROSSFADE_DURATION;
  private transitionStartHipsY = 0;
  private usingMixerRun = false;
  private daggerHandToggle: 'right' | 'left' = 'right';

  private readonly _qStep = new THREE.Quaternion();
  private readonly _qTarget = new THREE.Quaternion();

  constructor(bundle: SneaksworthInstanceBundle, rig: SneaksworthRig) {
    if (!bundle.isRigged || bundle.boneCount === 0) {
      throw new Error('[SneaksworthAnimationController] Cannot initialize without rigged skeleton.');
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

  public getState(): SneaksworthAnimState {
    return this.currentState;
  }

  public getLocomotionDirection(): LocomotionDirection {
    return this.locomotion.direction;
  }

  public resolveState(input: SneaksworthSyncInput): SneaksworthAnimState {
    if (input.respawnTimer > 0 || input.hp <= 0 || input.animState === 'die' || input.animState === 'dead') {
      return 'die';
    }
    if (input.animState === 'boot_jingle') return 'boot_jingle';
    if (input.animState === 'cast_curtain') return 'cast_curtain';
    if (input.animState === 'cast_smoke') return 'cast_smoke';
    if (input.animState === 'cast_lunge') return 'cast_lunge';
    if (input.animState === 'cast_dagger' || input.animState === 'attack') return 'cast_dagger';
    if (input.animState === 'victory' || input.animState === 'extracted') return 'victory';
    if (input.animState === 'hit' || input.animState === 'knockback') return 'hit';
    if (input.animState === 'run' || input.vx * input.vx + input.vz * input.vz > 0.25) return 'run';
    return 'idle';
  }

  private transitionTo(nextState: SneaksworthAnimState): void {
    if (this.currentState === nextState) return;
    if (nextState === 'cast_dagger') {
      this.daggerHandToggle = this.daggerHandToggle === 'right' ? 'left' : 'right';
    }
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

  public update(dt: number, input: SneaksworthSyncInput): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.totalElapsed += safeDt;

    const target = this.resolveState(input);
    if (target !== this.currentState) this.transitionTo(target);

    this.stateElapsed += safeDt;
    this.transitionElapsed = Math.min(SNEAKSWORTH_CROSSFADE_DURATION, this.transitionElapsed + safeDt);
    this.locomotion.update(safeDt, input.vx, input.vz, input.aimAngle ?? 0, this.currentState === 'run');

    if (this.currentState === 'run' && this.mixer && this.runAction && this.locomotion.isPureForward()) {
      if (!this.usingMixerRun) {
        this.runAction.reset().fadeIn(SNEAKSWORTH_CROSSFADE_DURATION).play();
        this.usingMixerRun = true;
      }
      this.runAction.timeScale = THREE.MathUtils.clamp(this.locomotion.speed / 5.6, 0.78, 1.42);
      this.mixer.update(safeDt);
      this.bundle.modelRoot.rotation.set(
        this.locomotion.leanPitch * 0.55,
        this.locomotion.hipYaw * 0.65,
        this.locomotion.leanRoll * 0.55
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
      stealthed: (input.stealthTimer ?? 0) > 0,
      bootJingleActive: this.currentState === 'boot_jingle' || (input.bootJingleTimer ?? 0) > 0,
      isDead: this.currentState === 'die',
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
    const raw = Math.min(1, this.transitionElapsed / SNEAKSWORTH_CROSSFADE_DURATION);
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
        const b = Math.sin(t * 2.8);
        this.setHipsOffsetY(-0.04 + b * 0.01, blend);
        this.setBoneCharRot('hips', 0.03, -0.1, 0, blend);
        this.setBoneCharRot('spine', 0.14 + b * 0.02, 0.1, 0, blend);
        this.setBoneCharRot('spine1', 0.05, 0.04, 0, blend);
        this.setBoneCharRot('head', -0.1, Math.sin(t * 1.1) * 0.08, 0, blend);
        this.setBoneCharRot('leftArm', -0.32, 0.2, -0.45, blend);
        this.setBoneCharRot('leftForeArm', -0.78, 0.2, 0, blend);
        this.setBoneCharRot('rightArm', -0.38, -0.2, 0.45, blend);
        this.setBoneCharRot('rightForeArm', -0.72, -0.2, 0, blend);
        this.setBoneCharRot('leftUpLeg', -0.14, 0.08, -0.06, blend);
        this.setBoneCharRot('leftLeg', 0.24, 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', 0.08, -0.08, 0.06, blend);
        this.setBoneCharRot('rightLeg', 0.18, 0, 0, blend);
        break;
      }
      case 'run': {
        // Full 8-way directional LocomotionBlender stride (strafe, diagonal, backpedal)
        const p = this.locomotion.stridePhase;
        const s = Math.sin(p);
        const c = Math.cos(p);
        const absF = Math.abs(this.locomotion.forward);
        const absR = Math.abs(this.locomotion.right);
        const isBack = this.locomotion.forward < -0.25;
        const sagittalAmp = 0.28 + absF * (isBack ? 0.48 : 0.64);
        const lateralAmp = absR * 0.42;

        this.setHipsOffsetY(Math.abs(s) * 0.045 - (isBack ? 0.06 : 0.04), blend);
        this.setBoneCharRot(
          'hips',
          0.08 + this.locomotion.leanPitch * 0.4,
          this.locomotion.hipYaw + s * 0.08,
          this.locomotion.leanRoll * 0.4,
          blend
        );
        this.setBoneCharRot(
          'spine',
          0.22 + this.locomotion.leanPitch * 0.72,
          this.locomotion.spineCounterYaw * 0.65 - s * 0.08,
          this.locomotion.leanRoll * 0.4,
          blend
        );
        this.setBoneCharRot('spine1', 0.08, this.locomotion.spineCounterYaw * 0.35, 0, blend);
        this.setBoneCharRot('head', -0.18 - this.locomotion.leanPitch * 0.5, -this.locomotion.hipYaw * 0.14, 0, blend);

        this.setBoneCharRot('leftUpLeg', -s * sagittalAmp - 0.1, 0, 0.03 + c * lateralAmp, blend);
        this.setBoneCharRot('leftLeg', Math.max(0.1, s * 0.75 + (isBack ? 0.34 : 0.2)), 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', s * sagittalAmp - 0.1, 0, -0.03 - c * lateralAmp, blend);
        this.setBoneCharRot('rightLeg', Math.max(0.1, -s * 0.75 + (isBack ? 0.34 : 0.2)), 0, 0, blend);

        this.setBoneCharRot('leftArm', s * (0.45 + 0.22 * absF) - 0.2, 0.16, -0.38 - absR * 0.1, blend);
        this.setBoneCharRot('leftForeArm', -0.82 - Math.max(0, -s) * 0.25, 0.18, 0, blend);
        this.setBoneCharRot('rightArm', -s * (0.45 + 0.22 * absF) - 0.2, -0.16, 0.38 + absR * 0.1, blend);
        this.setBoneCharRot('rightForeArm', -0.82 - Math.max(0, s) * 0.25, -0.18, 0, blend);
        break;
      }
      case 'cast_dagger': {
        const snap = Math.sin(Math.min(1, st / 0.28) * Math.PI);
        const dir = this.daggerHandToggle === 'right' ? 1 : -1;
        this.setHipsOffsetY(-0.05 * snap, blend);
        this.setBoneCharRot('hips', 0.06, -0.22 * dir * snap, 0, blend);
        this.setBoneCharRot('spine', 0.2, 0.52 * dir * snap, 0, blend);
        this.setBoneCharRot('spine1', 0.08, 0.26 * dir * snap, 0, blend);
        this.setBoneCharRot('head', -0.12, -0.45 * dir * snap, 0, blend);
        this.setBoneCharRot('rightArm', dir > 0 ? -1.28 * snap - 0.2 : -0.45, -0.35 * dir, 0.2, blend);
        this.setBoneCharRot('rightForeArm', dir > 0 ? -0.25 : -0.88, -0.25, 0, blend);
        this.setBoneCharRot('leftArm', dir < 0 ? -1.28 * snap - 0.2 : -0.45, 0.35 * dir, -0.2, blend);
        this.setBoneCharRot('leftForeArm', dir < 0 ? -0.25 : -0.88, 0.25, 0, blend);
        this.setBoneCharRot('leftUpLeg', -0.22 * snap, 0.1, -0.05, blend);
        this.setBoneCharRot('leftLeg', 0.35 * snap, 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', 0.14 * snap, -0.1, 0.05, blend);
        this.setBoneCharRot('rightLeg', 0.24 * snap, 0, 0, blend);
        break;
      }
      case 'cast_lunge': {
        const p = Math.sin(Math.min(1, st / 0.36) * Math.PI);
        this.setHipsOffsetY(-0.12 * p, blend);
        this.setBoneCharRot('hips', 0.14 * p, 0.24 * p, 0, blend);
        this.setBoneCharRot('spine', 0.42 * p, 0.32 * p, 0, blend);
        this.setBoneCharRot('head', -0.35 * p, -0.28 * p, 0, blend);
        this.setBoneCharRot('leftArm', 0.55 * p, 0.2, -0.38, blend);
        this.setBoneCharRot('leftForeArm', -0.55, 0.15, 0, blend);
        this.setBoneCharRot('rightArm', -1.42 * p, -0.24, 0.22, blend);
        this.setBoneCharRot('rightForeArm', -0.2, -0.12, 0, blend);
        this.setBoneCharRot('leftUpLeg', -0.46 * p, 0.08, -0.05, blend);
        this.setBoneCharRot('leftLeg', 0.72 * p, 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', 0.35 * p, -0.08, 0.05, blend);
        this.setBoneCharRot('rightLeg', 0.42 * p, 0, 0, blend);
        break;
      }
      case 'cast_smoke': {
        // Crouch low & slam smoke bomb onto ground!
        const p = Math.min(1, st / 0.34);
        const crouch = Math.sin(p * Math.PI);
        this.setHipsOffsetY(-0.24 * crouch, blend);
        this.setBoneCharRot('hips', 0.18 * crouch, -0.24 * crouch, 0, blend);
        this.setBoneCharRot('spine', 0.48 * crouch, 0.26 * crouch, 0, blend);
        this.setBoneCharRot('head', -0.34 * crouch, -0.14 * crouch, 0, blend);
        // Right hand slams smoke bomb down toward stone; left cape/arm guards face
        this.setBoneCharRot('rightArm', -0.62 - 0.85 * crouch, -0.25, 0.18, blend);
        this.setBoneCharRot('rightForeArm', -0.32, -0.15, 0, blend);
        this.setBoneCharRot('leftArm', -0.95 * crouch - 0.2, 0.65 * crouch, -0.32, blend);
        this.setBoneCharRot('leftForeArm', -1.15 * crouch - 0.35, 0.35, 0, blend);
        this.setBoneCharRot('leftUpLeg', -0.68 * crouch, 0.12, -0.08, blend);
        this.setBoneCharRot('leftLeg', 1.15 * crouch, 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', -0.52 * crouch, -0.12, 0.08, blend);
        this.setBoneCharRot('rightLeg', 0.95 * crouch, 0, 0, blend);
        break;
      }
      case 'cast_curtain': {
        // Leaping crossed-dagger 360° theatrical spin for R ("Cutthroat Curtain Call")!
        const spin = Math.min(1, st / 0.52);
        const apex = Math.sin(spin * Math.PI);
        const cross = spin < 0.42 ? spin / 0.42 : 1 - (spin - 0.42) / 0.58;
        this.setHipsOffsetY(0.32 * apex, blend);
        this.setBoneCharRot('hips', 0.08 * apex, spin * Math.PI * 2, 0, blend);
        this.setBoneCharRot('spine', 0.14 * apex, 0.2 * apex, 0, blend);
        this.setBoneCharRot('head', -0.12 * apex, 0, 0, blend);
        this.setBoneCharRot('leftArm', -1.15, 0.65 * cross - 0.35 * (1 - cross), -0.45 * (1 - cross), blend);
        this.setBoneCharRot('leftForeArm', -0.55 * cross - 0.2, 0.25, 0, blend);
        this.setBoneCharRot('rightArm', -1.15, -0.65 * cross + 0.35 * (1 - cross), 0.45 * (1 - cross), blend);
        this.setBoneCharRot('rightForeArm', -0.55 * cross - 0.2, -0.25, 0, blend);
        // Tucked airborne knees
        this.setBoneCharRot('leftUpLeg', -0.58 * apex, 0.08, -0.08, blend);
        this.setBoneCharRot('leftLeg', 1.05 * apex, 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', -0.52 * apex, -0.08, 0.08, blend);
        this.setBoneCharRot('rightLeg', 0.98 * apex, 0, 0, blend);
        break;
      }
      case 'boot_jingle': {
        const shake = Math.sin(st * 28) * 0.16;
        this.setHipsOffsetY(0.03, blend);
        this.setBoneCharRot('hips', 0.05, shake * 0.45, shake * 0.35, blend);
        this.setBoneCharRot('spine', 0.22, shake, shake * 0.5, blend);
        this.setBoneCharRot('head', 0.28, -shake, 0, blend);
        this.setBoneCharRot('leftArm', -0.48, 0.35, -0.45, blend);
        this.setBoneCharRot('leftForeArm', -0.85, 0.2, 0, blend);
        this.setBoneCharRot('rightArm', -0.48, -0.35, 0.45, blend);
        this.setBoneCharRot('rightForeArm', -0.85, -0.2, 0, blend);
        this.setBoneCharRot('leftUpLeg', -0.35, 0, -0.12, blend);
        this.setBoneCharRot('leftLeg', 0.45, 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', -0.2, 0, 0.12, blend);
        this.setBoneCharRot('rightLeg', 0.32, 0, 0, blend);
        break;
      }
      case 'hit': {
        const r = Math.sin(Math.min(1, st / 0.26) * Math.PI);
        this.setHipsOffsetY(-0.05 * r, blend);
        this.setBoneCharRot('spine', -0.26 * r, 0.14 * r, 0, blend);
        this.setBoneCharRot('head', -0.2 * r, -0.15 * r, 0, blend);
        this.setBoneCharRot('leftArm', -0.42 * r - 0.2, 0.2, -0.35, blend);
        this.setBoneCharRot('leftForeArm', -0.75, 0.15, 0, blend);
        this.setBoneCharRot('rightArm', -0.42 * r - 0.2, -0.2, 0.35, blend);
        this.setBoneCharRot('rightForeArm', -0.75, -0.15, 0, blend);
        break;
      }
      case 'die': {
        const e = 1 - Math.pow(1 - Math.min(1, st / 0.52), 3);
        this.setHipsOffsetY(-0.62 * e, blend);
        this.setBoneCharRot('hips', -1.35 * e, 0.18 * e, 0.12 * e, blend);
        this.setBoneCharRot('spine', -0.15 * e, 0, 0, blend);
        this.setBoneCharRot('leftArm', -0.3 * e, 0.22, -0.25, blend);
        this.setBoneCharRot('rightArm', -0.3 * e, -0.22, 0.25, blend);
        this.setBoneCharRot('leftUpLeg', 0.2 * e, 0.1, -0.12, blend);
        this.setBoneCharRot('rightUpLeg', 0.16 * e, -0.1, 0.12, blend);
        break;
      }
      case 'victory': {
        const sway = Math.sin(t * 2.6) * 0.05;
        this.setHipsOffsetY(0.02 + Math.abs(sway) * 0.2, blend);
        this.setBoneCharRot('spine', -0.08, sway, 0, blend);
        this.setBoneCharRot('head', -0.1, -sway, 0, blend);
        this.setBoneCharRot('leftArm', -1.45, 0.25, 0.18, blend);
        this.setBoneCharRot('leftForeArm', -0.35, 0.15, 0, blend);
        this.setBoneCharRot('rightArm', -1.45, -0.25, -0.18, blend);
        this.setBoneCharRot('rightForeArm', -0.35, -0.15, 0, blend);
        break;
      }
    }
  }
}
