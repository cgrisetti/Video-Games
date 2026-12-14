import * as THREE from 'three';
import { HeroAnimState } from '../../../shared/protocol';
import { HumanoidBoneMap, ReginaldInstanceBundle, RigAnimationMode } from './AssetManager';
import { DirectionalLocomotionState, LocomotionDirection } from './LocomotionBlender';
import { ReginaldRig } from './ReginaldRig';

export type ReginaldAnimState =
  | 'idle'
  | 'run'
  | 'cast_wallop'
  | 'cast_baggage'
  | 'cast_valise'
  | 'cast_vaultdrop'
  | 'luggage_waddle'
  | 'hit'
  | 'die'
  | 'victory';

export interface ReginaldSyncInput {
  animState: HeroAnimState;
  vx: number;
  vz: number;
  hp: number;
  respawnTimer: number;
  hoardStacks?: number;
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

export const REGINALD_CROSSFADE_DURATION = 0.15;
const CHAR_X = new THREE.Vector3(1, 0, 0);
const CHAR_Y = new THREE.Vector3(0, 1, 0);
const CHAR_Z = new THREE.Vector3(0, 0, 1);

export class ReginaldAnimationController {
  public readonly mode: RigAnimationMode;
  public readonly boneCount: number;
  public readonly rig: ReginaldRig;

  private readonly bundle: ReginaldInstanceBundle;
  private readonly mixer: THREE.AnimationMixer | null;
  private readonly runAction: THREE.AnimationAction | null = null;
  private readonly walkAction: THREE.AnimationAction | null = null;
  private readonly boneRecords: Map<keyof HumanoidBoneMap, BoneRestRecord> = new Map();
  private readonly allBoneRecords: BoneRestRecord[] = [];
  private readonly locomotion = new DirectionalLocomotionState();

  private currentState: ReginaldAnimState = 'idle';
  private stateElapsed = 0;
  private totalElapsed = 0;
  private transitionElapsed = REGINALD_CROSSFADE_DURATION;
  private transitionStartHipsY = 0;
  private activeClip: 'run' | 'walk' | null = null;

  private readonly _qStep = new THREE.Quaternion();
  private readonly _qTarget = new THREE.Quaternion();

  constructor(bundle: ReginaldInstanceBundle, rig: ReginaldRig) {
    if (!bundle.isRigged || bundle.boneCount === 0) {
      throw new Error('[ReginaldAnimationController] Cannot initialize without rigged skeleton.');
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
      const walkClip = bundle.animations.find((c) => (c.name || '').toLowerCase().includes('walk'));
      if (runClip) this.runAction = this.mixer.clipAction(runClip);
      if (walkClip) this.walkAction = this.mixer.clipAction(walkClip);
    } else {
      this.mixer = null;
    }

    this.applyProceduralPose();
  }

  public getState(): ReginaldAnimState {
    return this.currentState;
  }

  public getLocomotionDirection(): LocomotionDirection {
    return this.locomotion.direction;
  }

  public resolveState(input: ReginaldSyncInput): ReginaldAnimState {
    if (input.respawnTimer > 0 || input.hp <= 0 || input.animState === 'die' || input.animState === 'dead') {
      return 'die';
    }
    if (input.animState === 'cast_vaultdrop') return 'cast_vaultdrop';
    if (input.animState === 'cast_valise') return 'cast_valise';
    if (input.animState === 'cast_baggage') return 'cast_baggage';
    if (input.animState === 'cast_wallop' || input.animState === 'attack') return 'cast_wallop';
    if (input.animState === 'victory' || input.animState === 'extracted') return 'victory';
    if (input.animState === 'hit' || input.animState === 'knockback') return 'hit';
    const moving = input.animState === 'run' || input.vx * input.vx + input.vz * input.vz > 0.25;
    if (moving) {
      return (input.hoardStacks ?? 0) >= 2 ? 'luggage_waddle' : 'run';
    }
    return 'idle';
  }

  private stopActiveClip(): void {
    if (this.activeClip === 'run' && this.runAction) this.runAction.stop();
    if (this.activeClip === 'walk' && this.walkAction) this.walkAction.stop();
    this.activeClip = null;
  }

  private transitionTo(nextState: ReginaldAnimState): void {
    if (this.currentState === nextState) return;
    for (let i = 0; i < this.allBoneRecords.length; i++) {
      this.allBoneRecords[i].transitionStartQuat.copy(this.allBoneRecords[i].bone.quaternion);
    }
    const hipsRec = this.boneRecords.get('hips');
    this.transitionStartHipsY = hipsRec ? hipsRec.bone.position.y : 0;
    this.stopActiveClip();
    this.currentState = nextState;
    this.stateElapsed = 0;
    this.transitionElapsed = 0;
  }

  public update(dt: number, input: ReginaldSyncInput): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.totalElapsed += safeDt;

    const target = this.resolveState(input);
    if (target !== this.currentState) this.transitionTo(target);

    this.stateElapsed += safeDt;
    this.transitionElapsed = Math.min(REGINALD_CROSSFADE_DURATION, this.transitionElapsed + safeDt);
    const moving = this.currentState === 'run' || this.currentState === 'luggage_waddle';
    this.locomotion.update(safeDt, input.vx, input.vz, input.aimAngle ?? 0, moving);

    if (moving && this.mixer && this.locomotion.isPureForward()) {
      const wantWalk = this.currentState === 'luggage_waddle' && this.walkAction;
      const action = wantWalk ? this.walkAction : this.runAction;
      const clipKey: 'run' | 'walk' = wantWalk ? 'walk' : 'run';
      if (action) {
        if (this.activeClip !== clipKey) {
          this.stopActiveClip();
          action.reset().fadeIn(REGINALD_CROSSFADE_DURATION).play();
          this.activeClip = clipKey;
        }
        action.timeScale = THREE.MathUtils.clamp(this.locomotion.speed / 5.0, 0.65, 1.3);
        this.mixer.update(safeDt);
        const waddleRoll = this.currentState === 'luggage_waddle' ? Math.sin(this.totalElapsed * 7) * 0.08 : 0;
        this.bundle.modelRoot.rotation.set(
          this.locomotion.leanPitch * 0.45,
          this.locomotion.hipYaw * 0.55,
          this.locomotion.leanRoll * 0.45 + waddleRoll
        );
      } else {
        this.applyProceduralPose();
      }
    } else {
      this.stopActiveClip();
      this.bundle.modelRoot.rotation.set(0, 0, 0);
      this.applyProceduralPose();
    }

    this.rig.updateVfx(safeDt, {
      hoardStacks: input.hoardStacks ?? 0,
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
    const raw = Math.min(1, this.transitionElapsed / REGINALD_CROSSFADE_DURATION);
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
        const b = Math.sin(t * 2.0);
        this.setHipsOffsetY(b * 0.008, blend);
        this.setBoneCharRot('hips', 0.02, -0.04, 0, blend);
        this.setBoneCharRot('spine', 0.06 + b * 0.015, 0.04, 0, blend);
        this.setBoneCharRot('head', -0.04, Math.sin(t * 0.7) * 0.06, 0, blend);
        this.setBoneCharRot('leftArm', -0.18, 0.14, -0.42, blend);
        this.setBoneCharRot('leftForeArm', -0.52, 0.14, 0, blend);
        this.setBoneCharRot('rightArm', -0.26, -0.18, 0.44, blend);
        this.setBoneCharRot('rightForeArm', -0.62, -0.16, 0, blend);
        this.setBoneCharRot('leftUpLeg', -0.06, 0.06, -0.04, blend);
        this.setBoneCharRot('leftLeg', 0.1, 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', 0.05, -0.06, 0.04, blend);
        this.setBoneCharRot('rightLeg', 0.09, 0, 0, blend);
        break;
      }
      case 'run':
      case 'luggage_waddle': {
        // Full 8-way directional LocomotionBlender stride (+ heavy luggage waddle roll at >= 2 stacks)
        const p = this.locomotion.stridePhase;
        const s = Math.sin(p);
        const c = Math.cos(p);
        const absF = Math.abs(this.locomotion.forward);
        const absR = Math.abs(this.locomotion.right);
        const isBack = this.locomotion.forward < -0.25;
        const isWaddle = this.currentState === 'luggage_waddle';
        const waddleRoll = isWaddle ? Math.sin(p) * 0.15 : 0;
        const sagittalAmp = 0.24 + absF * (isBack ? 0.38 : 0.5);
        const lateralAmp = absR * 0.34;

        this.setHipsOffsetY(Math.abs(s) * 0.035 - (isWaddle ? 0.05 : 0.02), blend);
        this.setBoneCharRot(
          'hips',
          0.06 + this.locomotion.leanPitch * 0.32,
          this.locomotion.hipYaw + s * 0.08,
          this.locomotion.leanRoll * 0.35 + waddleRoll * 0.6,
          blend
        );
        this.setBoneCharRot(
          'spine',
          0.12 + this.locomotion.leanPitch * 0.6,
          this.locomotion.spineCounterYaw * 0.62 - s * 0.06,
          this.locomotion.leanRoll * 0.4 + waddleRoll,
          blend
        );
        this.setBoneCharRot('spine1', 0.06, this.locomotion.spineCounterYaw * 0.3, 0, blend);
        this.setBoneCharRot('head', -0.09 - this.locomotion.leanPitch * 0.4, -this.locomotion.hipYaw * 0.15, -waddleRoll * 0.4, blend);

        this.setBoneCharRot('leftUpLeg', -s * sagittalAmp - 0.08, 0, 0.05 + c * lateralAmp, blend);
        this.setBoneCharRot('leftLeg', Math.max(0.08, s * 0.58 + (isBack ? 0.26 : 0.16)), 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', s * sagittalAmp - 0.08, 0, -0.05 - c * lateralAmp, blend);
        this.setBoneCharRot('rightLeg', Math.max(0.08, -s * 0.58 + (isBack ? 0.26 : 0.16)), 0, 0, blend);

        this.setBoneCharRot('leftArm', s * 0.35 - 0.18, 0.12, -0.38 - (isWaddle ? 0.12 : 0), blend);
        this.setBoneCharRot('leftForeArm', -0.58, 0.14, 0, blend);
        this.setBoneCharRot('rightArm', -s * 0.28 - 0.24, -0.14, 0.42 + (isWaddle ? 0.12 : 0), blend);
        this.setBoneCharRot('rightForeArm', -0.68, -0.16, 0, blend);
        break;
      }
      case 'cast_wallop': {
        const p = Math.min(1, st / 0.36);
        const sweep = THREE.MathUtils.lerp(-0.95, 0.95, p);
        const impact = Math.sin(p * Math.PI);
        this.setHipsOffsetY(-0.06 * impact, blend);
        this.setBoneCharRot('hips', 0.06, sweep * 0.35, 0, blend);
        this.setBoneCharRot('spine', 0.16 * impact + 0.06, sweep * 0.65, 0, blend);
        this.setBoneCharRot('spine1', 0.08, sweep * 0.3, 0, blend);
        this.setBoneCharRot('head', -0.08, -sweep * 0.4, 0, blend);
        this.setBoneCharRot('rightArm', -0.95 - 0.25 * impact, -0.45 + sweep * 0.5, 0.18, blend);
        this.setBoneCharRot('rightForeArm', -0.25, -0.15, 0, blend);
        this.setBoneCharRot('leftArm', -0.35, -sweep * 0.35, -0.45, blend);
        this.setBoneCharRot('leftForeArm', -0.65, 0.15, 0, blend);
        this.setBoneCharRot('leftUpLeg', -0.24 * impact, 0.1, -0.06, blend);
        this.setBoneCharRot('leftLeg', 0.38 * impact, 0, 0, blend);
        break;
      }
      case 'cast_baggage': {
        const p = Math.sin(Math.min(1, st / 0.42) * Math.PI);
        this.setHipsOffsetY(-0.08 * p, blend);
        this.setBoneCharRot('hips', 0.12 * p, 0, 0, blend);
        this.setBoneCharRot('spine', 0.34 * p, 0, 0, blend);
        this.setBoneCharRot('head', -0.24 * p, 0, 0, blend);
        this.setBoneCharRot('leftArm', -0.78 * p - 0.15, 0.25, -0.28, blend);
        this.setBoneCharRot('leftForeArm', -0.45, 0.2, 0, blend);
        this.setBoneCharRot('rightArm', -0.82 * p - 0.15, -0.25, 0.28, blend);
        this.setBoneCharRot('rightForeArm', -0.45, -0.2, 0, blend);
        this.setBoneCharRot('leftUpLeg', -0.32 * p, 0.08, -0.06, blend);
        this.setBoneCharRot('leftLeg', 0.48 * p, 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', 0.24 * p, -0.08, 0.06, blend);
        this.setBoneCharRot('rightLeg', 0.32 * p, 0, 0, blend);
        break;
      }
      case 'cast_valise': {
        // Multi-bone heavy side-arm / overhand valise windup & heave! (Fixes 1-bone stub)
        const p = Math.min(1, st / 0.42);
        const wind = p < 0.35 ? p / 0.35 : 0;
        const heave = p >= 0.35 ? Math.sin(((p - 0.35) / 0.65) * Math.PI) : 0;
        const yaw = -0.55 * wind + 0.72 * heave;

        this.setHipsOffsetY(-0.07 * (wind + heave * 0.6), blend);
        this.setBoneCharRot('hips', 0.08 * heave, yaw * 0.45, 0, blend);
        this.setBoneCharRot('spine', -0.14 * wind + 0.28 * heave, yaw * 0.65, -0.1 * wind, blend);
        this.setBoneCharRot('spine1', 0.08 * heave, yaw * 0.35, 0, blend);
        this.setBoneCharRot('head', -0.08, -yaw * 0.45, 0, blend);
        this.setBoneCharRot('rightArm', 0.38 * wind - 1.58 * heave - 0.2, -0.24 + 0.35 * heave, 0.22, blend);
        this.setBoneCharRot('rightForeArm', -0.78 * wind - 0.24 * heave, -0.18, 0, blend);
        this.setBoneCharRot('leftArm', -0.42 * wind - 0.55 * heave, 0.28, -0.42, blend);
        this.setBoneCharRot('leftForeArm', -0.75, 0.22, 0, blend);
        this.setBoneCharRot('leftUpLeg', -0.28 * (wind + heave), 0.1, -0.06, blend);
        this.setBoneCharRot('leftLeg', 0.45 * (wind + heave), 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', 0.18 * (wind + heave), -0.1, 0.06, blend);
        this.setBoneCharRot('rightLeg', 0.28 * (wind + heave), 0, 0, blend);
        break;
      }
      case 'cast_vaultdrop': {
        const p = Math.min(1, st / 0.58);
        const lift = p < 0.45 ? p / 0.45 : 1 - (p - 0.45) / 0.55;
        const slam = p >= 0.45 ? (p - 0.45) / 0.55 : 0;
        this.setHipsOffsetY(lift * 0.22 - slam * 0.14, blend);
        this.setBoneCharRot('hips', 0.12 * slam, 0, 0, blend);
        this.setBoneCharRot('spine', -0.24 * lift + 0.38 * slam, 0, 0, blend);
        this.setBoneCharRot('head', -0.22 * lift + 0.18 * slam, 0, 0, blend);
        this.setBoneCharRot('leftArm', -1.85 * lift - 0.25, 0.15, 0.1, blend);
        this.setBoneCharRot('leftForeArm', -0.3, 0.12, 0, blend);
        this.setBoneCharRot('rightArm', -1.85 * lift - 0.25, -0.15, -0.1, blend);
        this.setBoneCharRot('rightForeArm', -0.3, -0.12, 0, blend);
        this.setBoneCharRot('leftUpLeg', -0.36 * lift - 0.3 * slam, 0.08, -0.06, blend);
        this.setBoneCharRot('leftLeg', 0.62 * lift + 0.52 * slam, 0, 0, blend);
        this.setBoneCharRot('rightUpLeg', -0.36 * lift - 0.3 * slam, -0.08, 0.06, blend);
        this.setBoneCharRot('rightLeg', 0.62 * lift + 0.52 * slam, 0, 0, blend);
        break;
      }
      case 'hit': {
        const r = Math.sin(Math.min(1, st / 0.28) * Math.PI);
        this.setHipsOffsetY(-0.04 * r, blend);
        this.setBoneCharRot('spine', -0.24 * r, 0.12 * r, 0, blend);
        this.setBoneCharRot('head', -0.18 * r, -0.12 * r, 0, blend);
        this.setBoneCharRot('leftArm', -0.35 * r - 0.18, 0.16, -0.35, blend);
        this.setBoneCharRot('rightArm', -0.35 * r - 0.18, -0.16, 0.35, blend);
        break;
      }
      case 'die': {
        const e = 1 - Math.pow(1 - Math.min(1, st / 0.58), 3);
        this.setHipsOffsetY(-0.62 * e, blend);
        this.setBoneCharRot('hips', -1.35 * e, 0.16 * e, 0.12 * e, blend);
        this.setBoneCharRot('spine', -0.14 * e, 0, 0, blend);
        this.setBoneCharRot('leftArm', -0.28 * e, 0.2, -0.22, blend);
        this.setBoneCharRot('rightArm', -0.28 * e, -0.2, 0.22, blend);
        this.setBoneCharRot('leftUpLeg', 0.18 * e, 0.1, -0.1, blend);
        this.setBoneCharRot('rightUpLeg', 0.16 * e, -0.1, 0.1, blend);
        break;
      }
      case 'victory': {
        const sway = Math.sin(t * 2.2) * 0.05;
        this.setHipsOffsetY(0.02 + Math.abs(sway) * 0.15, blend);
        this.setBoneCharRot('spine', -0.06, sway, 0, blend);
        this.setBoneCharRot('head', -0.08, -sway, 0, blend);
        this.setBoneCharRot('leftArm', -1.35, 0.15, 0.12, blend);
        this.setBoneCharRot('leftForeArm', -0.32, 0.12, 0, blend);
        this.setBoneCharRot('rightArm', -1.35, -0.15, -0.12, blend);
        this.setBoneCharRot('rightForeArm', -0.32, -0.12, 0, blend);
        break;
      }
    }
  }
}
