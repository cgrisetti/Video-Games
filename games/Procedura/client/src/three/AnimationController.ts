import * as THREE from 'three';
import { HeroAnimState } from '../../../shared/protocol';
import { GarrikInstanceBundle } from './AssetManager';

export type GarrikClipState =
  | 'idle'
  | 'run'
  | 'attack_light'
  | 'attack_heavy'
  | 'skill_slam'
  | 'knockback'
  | 'die';

const CROSSFADE_DURATION = 0.15; // 0.15s smooth crossfading between animation states

export class AnimationController {
  private readonly bundle: GarrikInstanceBundle;
  private readonly mixer: THREE.AnimationMixer | null;
  private readonly actions: Map<GarrikClipState, THREE.AnimationAction> = new Map();

  private currentState: GarrikClipState = 'idle';
  private stateElapsed = 0;
  private totalElapsed = 0;

  // Smooth procedural blend targets for unrigged GLB playback (0.15s damping)
  private curPosY = 0;
  private curRotX = 0;
  private curRotY = 0;
  private curRotZ = 0;
  private curScaleY = 1;
  private curWeaponRotX = 0.32;
  private curWeaponRotY = 0.15;
  private curWeaponRotZ = -0.35;

  constructor(bundle: GarrikInstanceBundle) {
    this.bundle = bundle;

    if (bundle.animations && bundle.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(bundle.modelRoot);
      this.bindClips(bundle.animations);
      const idle = this.actions.get('idle');
      if (idle) {
        idle.play();
      }
    } else {
      this.mixer = null;
    }
  }

  private bindClips(clips: THREE.AnimationClip[]): void {
    if (!this.mixer) return;

    const findClip = (names: string[]): THREE.AnimationClip | undefined => {
      for (const n of names) {
        const hit = clips.find((c) => c.name.toLowerCase().includes(n));
        if (hit) return hit;
      }
      return undefined;
    };

    const mapping: Record<GarrikClipState, string[]> = {
      idle: ['idle', 'stand', 'breath'],
      run: ['run', 'sprint', 'walk', 'dash'],
      attack_light: ['attack_light', 'light', 'slash', 'attack'],
      attack_heavy: ['attack_heavy', 'heavy', 'cleave', 'charge'],
      skill_slam: ['skill_slam', 'slam', 'earthquake', 'jump'],
      knockback: ['knockback', 'hit', 'ouch', 'hurt'],
      die: ['die', 'death', 'fall'],
    };

    (Object.keys(mapping) as GarrikClipState[]).forEach((state) => {
      const clip = findClip(mapping[state]);
      if (clip && this.mixer) {
        const action = this.mixer.clipAction(clip);
        if (state === 'die' || state === 'skill_slam' || state === 'knockback') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = state === 'die';
        }
        this.actions.set(state, action);
      }
    });
  }

  public mapServerAnimState(serverState: HeroAnimState): GarrikClipState {
    switch (serverState) {
      case 'run':
        return 'run';
      case 'attack':
      case 'attack_light':
        return 'attack_light';
      case 'attack_heavy':
      case 'cast':
        return 'attack_heavy';
      case 'skill_slam':
        return 'skill_slam';
      case 'knockback':
        return 'knockback';
      case 'die':
      case 'dead':
        return 'die';
      default:
        return 'idle';
    }
  }

  public transitionTo(nextState: GarrikClipState): void {
    if (nextState === this.currentState) return;

    const prevAction = this.actions.get(this.currentState);
    const nextAction = this.actions.get(nextState);

    if (this.mixer && nextAction) {
      nextAction.reset();
      nextAction.enabled = true;
      nextAction.setEffectiveTimeScale(1);
      nextAction.setEffectiveWeight(1);
      if (prevAction) {
        prevAction.crossFadeTo(nextAction, CROSSFADE_DURATION, true);
      } else {
        nextAction.fadeIn(CROSSFADE_DURATION).play();
      }
    }

    this.currentState = nextState;
    this.stateElapsed = 0;
  }

  /**
   * Updates skeletal mixer (if rigged) or 0.15s-blended procedural secondary motion (if static GLB),
   * plus the "Overconfident Resilience" Mithril Shimmer glow & motion-blur cleave ribbon.
   */
  public update(dt: number, serverState: HeroAnimState, resilienceStacks: number): void {
    this.totalElapsed += dt;
    this.stateElapsed += dt;

    const targetState = this.mapServerAnimState(serverState);
    if (targetState !== this.currentState) {
      this.transitionTo(targetState);
    }

    // 1. Update skeletal AnimationMixer if embedded animations exist
    if (this.mixer) {
      this.mixer.update(dt);
    } else {
      this.updateProceduralMotion(dt);
    }

    // 2. Drive "Overconfident Resilience" Mithril Shimmer (0..5 stacks)
    const clampedStacks = Math.max(0, Math.min(5, resilienceStacks));
    const shimmerPulse = 0.55 + 0.45 * Math.sin(this.totalElapsed * (3.5 + clampedStacks * 1.4));
    const emissiveIntensity = clampedStacks > 0 ? (0.06 + clampedStacks * 0.085) * shimmerPulse : 0;

    for (const mat of this.bundle.mithrilMaterials) {
      if (clampedStacks > 0) {
        mat.emissive.setHex(clampedStacks >= 4 ? 0xf59e0b : 0x7dd3fc);
        mat.emissiveIntensity = emissiveIntensity;
      } else {
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      }
    }

    // 3. Drive Warhammer Motion-Blur Swing Trail during Light Strike & Unburdened Cleave
    const trailMat = this.bundle.motionBlurArc.material as THREE.MeshBasicMaterial;
    if (this.currentState === 'attack_heavy') {
      const fade = Math.max(0, 1 - this.stateElapsed / 0.42);
      trailMat.color.setHex(0xfde047);
      trailMat.opacity = fade * 0.65;
      this.bundle.motionBlurArc.scale.setScalar(1.35);
      this.bundle.motionBlurArc.rotation.y = -Math.PI * 0.5 + this.stateElapsed * 10;
    } else if (this.currentState === 'attack_light') {
      const fade = Math.max(0, 1 - this.stateElapsed / 0.3);
      trailMat.color.setHex(0xf59e0b);
      trailMat.opacity = fade * 0.45;
      this.bundle.motionBlurArc.scale.setScalar(1.0);
      this.bundle.motionBlurArc.rotation.y = -Math.PI * 0.35 + this.stateElapsed * 11;
    } else {
      trailMat.opacity *= 0.8;
    }
  }

  private updateProceduralMotion(dt: number): void {
    const t = this.stateElapsed;
    const g = this.totalElapsed;
    // Exponential blend factor matching 0.15s crossfade responsiveness
    const alpha = 1 - Math.exp(-dt / (CROSSFADE_DURATION * 0.45));

    let targetPosY = 0;
    let targetRotX = 0;
    let targetRotY = 0;
    let targetRotZ = 0;
    let targetScaleY = 1.0;
    let wRotX = 0.32;
    let wRotY = 0.15;
    let wRotZ = -0.35;

    if (this.currentState === 'idle') {
      // Proud, chest-out breathing + occasional fist/hammer flex
      const breath = Math.sin(g * 2.6);
      const flexPulse = Math.max(0, Math.sin(g * 0.85) - 0.72) * 3.2;
      targetScaleY = 1.0 + breath * 0.025 + flexPulse * 0.02;
      targetRotX = -0.05 - flexPulse * 0.06; // proud chest-out lean
      wRotX = 0.28 - flexPulse * 0.35;
      wRotZ = -0.32 - flexPulse * 0.25;
    } else if (this.currentState === 'run') {
      // Forward-leaning heavy-footed comedic stomp dash
      const stride = g * 13.5;
      targetPosY = Math.abs(Math.sin(stride)) * 0.2;
      targetRotX = 0.24; // forward lean
      targetRotZ = Math.sin(stride) * 0.13; // heavy-footed comedic waddle sway
      targetRotY = Math.cos(stride) * 0.1;
      wRotX = 0.55 + Math.sin(stride) * 0.45;
      wRotZ = -0.25;
    } else if (this.currentState === 'attack_light') {
      // Horizontal sweeping strike with chunky warhammer
      const p = Math.min(1, t / 0.3);
      const swing = Math.sin(p * Math.PI);
      targetRotY = -0.75 + p * 1.65;
      targetRotX = 0.12 * swing;
      wRotX = 1.15;
      wRotY = -0.9 + p * 2.4;
      wRotZ = -1.25;
    } else if (this.currentState === 'attack_heavy') {
      // Wide 180-deg Unburdened Cleave / Shield-less Charge bash
      const p = Math.min(1, t / 0.4);
      const swing = Math.sin(p * Math.PI);
      targetRotX = 0.28 * swing;
      targetRotY = -1.25 + p * 2.8;
      targetPosY = swing * 0.14;
      wRotX = 1.3;
      wRotY = -1.2 + p * 3.1;
      wRotZ = -1.4;
    } else if (this.currentState === 'skill_slam') {
      // Dynamic "Earthquake Slam": leap up -> overhead hammer windup -> violent slam & squat recoil!
      const p = Math.min(1, t / 0.68);
      if (p < 0.45) {
        const up = p / 0.45;
        targetPosY = Math.sin(up * Math.PI * 0.5) * 1.35;
        targetRotX = -0.25 * up;
        wRotX = -1.45 * up; // raise hammer high overhead
      } else if (p < 0.68) {
        const down = (p - 0.45) / 0.23;
        targetPosY = (1 - down) * 1.35;
        targetRotX = 0.48 * down;
        wRotX = -1.45 + down * 3.1; // slam hammer into the stone!
      } else {
        const recover = (p - 0.68) / 0.32;
        targetPosY = 0;
        targetScaleY = 0.84 + recover * 0.16; // jump-squat recoil back to idle
        targetRotX = 0.48 * (1 - recover);
        wRotX = 1.65 * (1 - recover) + 0.32 * recover;
      }
    } else if (this.currentState === 'knockback') {
      // Bare-chested "ouch!" reaction, stumbling backward slightly
      const p = Math.min(1, t / 0.28);
      const recoil = Math.sin(p * Math.PI);
      targetRotX = -0.34 * recoil;
      targetRotZ = Math.sin(p * Math.PI * 2) * 0.18;
      targetPosY = 0.08 * recoil;
      wRotX = -0.25;
    } else if (this.currentState === 'die') {
      // Over-the-top dramatic flat-on-his-back flop
      const p = Math.min(1, t / 0.55);
      targetRotX = -Math.PI * 0.48 * p;
      targetPosY = Math.sin(p * Math.PI) * 0.35;
      wRotZ = -1.1 * p;
    }

    this.curPosY += (targetPosY - this.curPosY) * alpha;
    this.curRotX += (targetRotX - this.curRotX) * alpha;
    this.curRotY += (targetRotY - this.curRotY) * alpha;
    this.curRotZ += (targetRotZ - this.curRotZ) * alpha;
    this.curScaleY += (targetScaleY - this.curScaleY) * alpha;
    this.curWeaponRotX += (wRotX - this.curWeaponRotX) * alpha;
    this.curWeaponRotY += (wRotY - this.curWeaponRotY) * alpha;
    this.curWeaponRotZ += (wRotZ - this.curWeaponRotZ) * alpha;

    this.bundle.modelRoot.position.y = this.curPosY;
    this.bundle.modelRoot.rotation.set(this.curRotX, this.curRotY, this.curRotZ);
    this.bundle.modelRoot.scale.set(1, this.curScaleY, 1);
    this.bundle.weaponSocket.rotation.set(
      this.curWeaponRotX,
      this.curWeaponRotY,
      this.curWeaponRotZ
    );
  }
}
