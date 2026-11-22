import * as THREE from 'three';
import { HeroAnimState } from '../../../shared/protocol';
import { HumanoidBoneMap, LyraInstanceBundle, RigAnimationMode } from './AssetManager';
import { LyraRig } from './LyraRig';

export type LyraAnimState =
  | 'idle'
  | 'run'
  | 'aim_snipe'
  | 'fire'
  | 'toss_herb'
  | 'vault'
  | 'die';

export interface LyraSyncInput {
  animState: HeroAnimState;
  vx: number;
  vz: number;
  hp: number;
  respawnTimer: number;
}

interface BoneRestRecord {
  bone: THREE.Bone;
  restQuat: THREE.Quaternion;
  restPos: THREE.Vector3;
  // Precomputed character-space axes transformed into this bone's local space (zero per-frame allocs)
  localAxisX: THREE.Vector3;
  localAxisY: THREE.Vector3;
  localAxisZ: THREE.Vector3;
  transitionStartQuat: THREE.Quaternion;
}

export const LYRA_CROSSFADE_DURATION = 0.15;
export const LYRA_SNIPE_DRAW_DURATION = 0.15;

const CHAR_X = new THREE.Vector3(1, 0, 0);
const CHAR_Y = new THREE.Vector3(0, 1, 0);
const CHAR_Z = new THREE.Vector3(0, 0, 1);

const LYRA_CLIP_MATCHERS: Record<LyraAnimState, string[]> = {
  idle: ['idle', 'stand', 'breath'],
  run: ['run', 'running', 'sprint', 'walk'],
  aim_snipe: ['aim', 'snipe', 'draw', 'bow'],
  fire: ['fire', 'shoot', 'release'],
  toss_herb: ['toss', 'throw', 'cast', 'herb'],
  vault: ['vault', 'dash', 'hop', 'jump'],
  die: ['die', 'death', 'fall'],
};

/**
 * 7-state skeletal animation controller for Lyra (Briar-Ranger).
 * - Guarantees zero T-Pose on spawn (enters `idle` on frame 0)
 * - Blends embedded Mixamo `Running` clip with hunched forest-scamper shield balance
 * - Drives `LyraRig` procedural bowstring pull during `aim_snipe` & snap twang on `fire`
 * - Zero per-frame heap allocations across all bone pose and bowstring updates
 */
export class LyraAnimationController {
  public readonly mode: RigAnimationMode;
  public readonly boneCount: number;
  public readonly rig: LyraRig;

  private readonly bundle: LyraInstanceBundle;
  private readonly mixer: THREE.AnimationMixer | null;
  private readonly clipActions: Map<LyraAnimState, THREE.AnimationAction> = new Map();
  private readonly boneRecords: Map<keyof HumanoidBoneMap, BoneRestRecord> = new Map();
  private readonly allBoneRecords: BoneRestRecord[] = [];

  private currentState: LyraAnimState = 'idle';
  private stateElapsed = 0;
  private totalElapsed = 0;
  private transitionElapsed = LYRA_CROSSFADE_DURATION;
  private transitionStartHipsY = 0;
  private activeMixerState: LyraAnimState | null = null;

  // Tracks automatic draw -> release snap during continuous server 'aim_snipe' lock
  private snipeSequenceElapsed = 0;
  private wasSnipeLocked = false;
  private currentDrawWeight = 0;
  private currentRecoilTwang = 0;

  // Pre-allocated scratch math objects (zero per-frame heap allocations)
  private readonly _qStep = new THREE.Quaternion();
  private readonly _qTarget = new THREE.Quaternion();
  private readonly _qBlend = new THREE.Quaternion();

  constructor(bundle: LyraInstanceBundle, rig: LyraRig) {
    if (!bundle.isRigged || bundle.boneCount === 0) {
      throw new Error(
        '[LyraAnimationController] Cannot initialize without a rigged skeleton (boneCount === 0).'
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

    // 2. Bind embedded clips via THREE.AnimationMixer if any exist (e.g. Mixamo 'Running')
    if (bundle.animations && bundle.animations.length > 0) {
      this.mixer = new THREE.AnimationMixer(bundle.modelRoot);
      this.bindEmbeddedClips(bundle.animations);
    } else {
      this.mixer = null;
    }

    // 3. Immediately enter `idle` pose on frame 0 (ZERO T-Pose on spawn!)
    this.applyImmediateIdlePose();

    console.log(
      `[LyraAnimationController] Initialized Lyra rig: bones=${this.boneCount}, mode="${this.mode}", boundClips=[${Array.from(this.clipActions.keys()).join(', ')}]`
    );
  }

  private bindEmbeddedClips(clips: THREE.AnimationClip[]): void {
    if (!this.mixer) return;
    (Object.keys(LYRA_CLIP_MATCHERS) as LyraAnimState[]).forEach((state) => {
      const patterns = LYRA_CLIP_MATCHERS[state];
      const match = clips.find((clip) => {
        const lower = (clip.name || '').toLowerCase();
        return patterns.some((p) => lower.includes(p));
      });
      if (match && this.mixer) {
        const action = this.mixer.clipAction(match);
        if (state === 'die' || state === 'toss_herb' || state === 'vault' || state === 'fire') {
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
    this.transitionElapsed = LYRA_CROSSFADE_DURATION;
    this.currentDrawWeight = 0;
    this.currentRecoilTwang = 0;
    this.snipeSequenceElapsed = 0;
    this.wasSnipeLocked = false;

    this.evaluateProceduralPose('idle', 0, 0);
    this.rig.resetBowstring();
    this.rig.updateAromaticPresence(0, true);
  }

  public getState(): LyraAnimState {
    return this.currentState;
  }

  public getStateElapsed(): number {
    return this.stateElapsed;
  }

  public getTransitionProgress(): number {
    return Math.min(1, this.transitionElapsed / LYRA_CROSSFADE_DURATION);
  }

  public getDrawWeight(): number {
    return this.currentDrawWeight;
  }

  /**
   * Maps authoritative server player state directly to one of Lyra's 7 animation states.
   */
  public static resolveStateFromPlayer(
    input: LyraSyncInput,
    snipeSequenceElapsed = 0
  ): LyraAnimState {
    if (
      input.hp <= 0 ||
      input.respawnTimer > 0 ||
      input.animState === 'die' ||
      input.animState === 'dead'
    ) {
      return 'die';
    }

    if (input.animState === 'vault') {
      return 'vault';
    }

    if (input.animState === 'toss_herb' || input.animState === 'cast') {
      return 'toss_herb';
    }

    if (input.animState === 'fire') {
      return 'fire';
    }

    if (
      input.animState === 'aim_snipe' ||
      input.animState === 'attack_light' ||
      input.animState === 'attack_heavy' ||
      input.animState === 'attack'
    ) {
      return snipeSequenceElapsed >= LYRA_SNIPE_DRAW_DURATION ? 'fire' : 'aim_snipe';
    }

    const speed = Math.hypot(input.vx, input.vz);
    if (speed > 0.1 || input.animState === 'run') {
      return 'run';
    }

    return 'idle';
  }

  public transitionTo(nextState: LyraAnimState): void {
    if (nextState === this.currentState) return;

    const prevState = this.currentState;

    // Snapshot every bone's current local quaternion for smooth 0.15s crossfading
    for (let i = 0; i < this.allBoneRecords.length; i++) {
      const rec = this.allBoneRecords[i];
      rec.transitionStartQuat.copy(rec.bone.quaternion);
    }
    const hipsRec = this.boneRecords.get('hips');
    if (hipsRec) {
      this.transitionStartHipsY = hipsRec.bone.position.y;
    }

    // Stop embedded mixer action when leaving a mixer-driven state
    if (this.activeMixerState && this.mixer) {
      const prevAction = this.clipActions.get(this.activeMixerState);
      if (prevAction && nextState !== this.activeMixerState) {
        if (this.mode === 'clip-based' && this.clipActions.has(nextState)) {
          const nextAction = this.clipActions.get(nextState)!;
          nextAction.reset().play();
          prevAction.crossFadeTo(nextAction, LYRA_CROSSFADE_DURATION, false);
          this.activeMixerState = nextState;
        } else {
          prevAction.stop();
          this.activeMixerState = null;
        }
      }
    }

    // Start embedded clip when entering `run` (or full clip-based states)
    const nextAction = this.clipActions.get(nextState);
    if (nextAction && this.mixer && (this.mode === 'clip-based' || nextState === 'run')) {
      nextAction.reset().setEffectiveWeight(1).play();
      this.activeMixerState = nextState;
    }

    this.currentState = nextState;
    this.stateElapsed = 0;
    this.transitionElapsed = 0;

    // On respawn out of `die`, immediately reset rig + bowstring cleanly into `idle`
    if (prevState === 'die' && nextState !== 'die') {
      this.snipeSequenceElapsed = 0;
      this.wasSnipeLocked = false;
      this.currentDrawWeight = 0;
      this.currentRecoilTwang = 0;
      this.rig.resetBowstring();
      if (hipsRec) {
        hipsRec.bone.position.copy(hipsRec.restPos);
        this.transitionStartHipsY = hipsRec.restPos.y;
      }
    }
  }

  public update(dt: number, input: LyraSyncInput): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.totalElapsed += safeDt;

    // Track continuous snipe draw timer so LMB / R shots smoothly draw (`aim_snipe`) then snap (`fire`)
    const isSnipeInput =
      input.animState === 'aim_snipe' ||
      input.animState === 'attack_light' ||
      input.animState === 'attack_heavy' ||
      input.animState === 'attack';

    if (isSnipeInput && input.hp > 0 && input.respawnTimer <= 0) {
      if (!this.wasSnipeLocked) {
        this.snipeSequenceElapsed = 0;
      } else {
        this.snipeSequenceElapsed += safeDt;
      }
      this.wasSnipeLocked = true;
    } else {
      this.snipeSequenceElapsed = 0;
      this.wasSnipeLocked = false;
    }

    const targetState = LyraAnimationController.resolveStateFromPlayer(
      input,
      this.snipeSequenceElapsed
    );
    if (targetState !== this.currentState) {
      this.transitionTo(targetState);
    }

    // Advance clocks AFTER transition check so new states progress cleanly on the same frame
    this.stateElapsed += safeDt;
    this.transitionElapsed = Math.min(LYRA_CROSSFADE_DURATION, this.transitionElapsed + safeDt);

    const isAlive = this.currentState !== 'die';

    if (this.mode === 'clip-based' && this.mixer && this.activeMixerState) {
      this.mixer.update(safeDt);
    } else if (this.currentState === 'run' && this.mixer && this.activeMixerState === 'run') {
      // Hybrid nimble forest-scamper: play embedded Mixamo Running clip for crisp stride,
      // then layer hunched spine & diagonal front-left shield carry on upper body!
      this.mixer.update(safeDt * 1.12);
      this.applyRunShieldCarryLayer(this.totalElapsed);
      this.applyCrossfadeOverlay();
    } else {
      this.evaluateProceduralPose(this.currentState, this.stateElapsed, this.totalElapsed);
      this.applyCrossfadeOverlay();
    }

    // Drive dynamic procedural bowstring weight & release twang
    if (this.currentState === 'aim_snipe') {
      const drawT = Math.min(1, this.stateElapsed / 0.11);
      // Smooth ease-out pull to cheek
      this.currentDrawWeight = 1 - (1 - drawT) * (1 - drawT);
      this.currentRecoilTwang = 0;
    } else if (this.currentState === 'fire') {
      // Snap taut immediately with high-frequency string twang decaying over 0.16s
      this.currentDrawWeight = Math.max(0, this.currentDrawWeight - safeDt * 16);
      this.currentRecoilTwang = Math.max(0, 1 - this.stateElapsed / 0.16);
    } else {
      this.currentDrawWeight = Math.max(0, this.currentDrawWeight - safeDt * 12);
      this.currentRecoilTwang = Math.max(0, this.currentRecoilTwang - safeDt * 10);
    }

    this.rig.updateBowstring(this.currentDrawWeight, this.currentRecoilTwang, this.totalElapsed);
    this.rig.updateAromaticPresence(this.totalElapsed, isAlive);
  }

  /**
   * Layers Lyra's hunched forest-scamper posture & balanced front-left bark shield carry
   * onto her upper-body bones while the embedded Mixamo Running clip drives her stride.
   */
  private applyRunShieldCarryLayer(g: number): void {
    const strideBob = Math.sin(g * 12.5);
    // Slightly hunched nimble forward lean
    this.blendCharRotation('spine', 0.22, -0.18 + strideBob * 0.05, 0, 0.78);
    this.blendCharRotation('spine1', 0.08, -0.08, 0, 0.72);
    // Keep bulky bark shield held cleanly diagonally across her front-left side for balance
    this.setCharRotation('leftArm', 0.12 + strideBob * 0.06, -0.82, -0.72);
    this.setCharRotation('leftForeArm', 0.0, -0.7, 0.1);
    this.setCharRotation('leftHand', 0.0, 0.0, 0.0);
  }

  /**
   * Evaluates procedural skeletal poses for all 7 states with zero heap allocations.
   */
  private evaluateProceduralPose(state: LyraAnimState, t: number, g: number): void {
    this.resetAllBonesToRest();

    switch (state) {
      case 'idle': {
        // Relaxed, slightly bouncy barefoot stance; left arm holds bark shield low & angled at her side
        const breath = Math.sin(g * 2.4);
        const bounce = Math.abs(Math.sin(g * 2.2));
        const sway = Math.sin(g * 1.4) * 0.05;

        this.setHipsHeightOffset(-0.025 + bounce * 0.024);
        this.setCharRotation('hips', 0.02, sway * 0.6, sway * 0.3);
        this.setCharRotation('spine', 0.05 + breath * 0.025, 0.08 + sway, 0);
        this.setCharRotation('spine1', 0.02 + breath * 0.02, 0.04, 0);
        this.setCharRotation('head', -0.04, -0.08 - sway * 0.8, 0);

        // Left arm holds bark shield low & angled outward-left at her side (never clips torso/ground)
        this.setCharRotation('leftArm', 0.06 + breath * 0.03, -0.38, -1.08 + breath * 0.03);
        this.setCharRotation('leftForeArm', 0.0, -0.35, 0.22);

        // Right hand relaxed & alert near waist/quiver
        this.setCharRotation('rightArm', 0.06 - breath * 0.03, 0.14, 1.15 - breath * 0.03);
        this.setCharRotation('rightForeArm', 0.0, 0.35, -0.15);

        // Barefoot nimble knee flex
        const kneeFlex = 0.14 - bounce * 0.05;
        this.setCharRotation('leftUpLeg', -kneeFlex * 0.65, 0.06, -0.04);
        this.setCharRotation('leftLeg', kneeFlex * 1.1, 0, 0);
        this.setCharRotation('rightUpLeg', -kneeFlex * 0.55, -0.08, 0.04);
        this.setCharRotation('rightLeg', kneeFlex * 1.0, 0, 0);
        break;
      }

      case 'run': {
        // Procedural fallback nimble forest-scamper (used if embedded Running clip is absent)
        const freq = 11.5;
        const p = g * freq;
        const s = Math.sin(p);
        const c = Math.cos(p);

        this.setHipsHeightOffset(Math.abs(c) * 0.065 - 0.03);
        this.setCharRotation('hips', 0.08, -s * 0.14, s * 0.04);
        this.setCharRotation('spine', 0.24, -0.18 + s * 0.1, 0);
        this.setCharRotation('spine1', 0.08, -0.08, 0);
        this.setCharRotation('head', -0.18, 0.18, 0);

        // Shield held diagonally across front-left for balance
        this.setCharRotation('leftArm', 0.12 + s * 0.08, -0.82, -0.72);
        this.setCharRotation('leftForeArm', 0.0, -0.7, 0.1);

        // Right arm pumps briskly for counterbalance
        this.setCharRotation('rightArm', -0.15 - s * 0.45, 0.22, 0.95);
        this.setCharRotation('rightForeArm', 0.0, 0.65 + Math.max(0, -s) * 0.35, 0);

        // Nimble light-footed stride
        this.setCharRotation('leftUpLeg', s * 0.68 - 0.12, 0, -0.03);
        this.setCharRotation('leftLeg', Math.max(0.08, -c * 0.95 + 0.35), 0, 0);
        this.setCharRotation('rightUpLeg', -s * 0.68 - 0.12, 0, 0.03);
        this.setCharRotation('rightLeg', Math.max(0.08, c * 0.95 + 0.35), 0, 0);
        break;
      }

      case 'aim_snipe': {
        // Braced behind oak-bark shield facing +Z; bow vertical; right hand pulls bowstring back to cheek!
        const draw = Math.min(1, t / 0.11);
        const easeDraw = 1 - (1 - draw) * (1 - draw);

        this.setHipsHeightOffset(-0.04);
        this.setCharRotation('hips', 0.04, -0.18 * easeDraw, 0);
        this.setCharRotation('spine', 0.08, -0.3 * easeDraw, 0);
        this.setCharRotation('spine1', 0.06, -0.22 * easeDraw, 0);
        // Sight squarely along +Z aim vector
        this.setCharRotation('head', -0.05, 0.48 * easeDraw, 0);

        // Left arm braces shield across chest so bark faces dead +Z and bow stands vertical
        this.setCharRotation('leftArm', 0.12, -0.95, -0.4);
        this.setCharRotation('leftForeArm', 0.0, -0.58, 0.0);

        // Right arm lifts & draws string back toward her cheek behind the bow stave
        this.setCharRotation(
          'rightArm',
          0.08 + 0.1 * easeDraw,
          0.65 + 0.45 * easeDraw,
          0.68 - 0.23 * easeDraw
        );
        this.setCharRotation('rightForeArm', 0.0, 0.85 + 0.55 * easeDraw, 0.0);

        // Braced wide archer footing
        this.setCharRotation('leftUpLeg', -0.28, 0.14, -0.08);
        this.setCharRotation('leftLeg', 0.32, 0, 0);
        this.setCharRotation('rightUpLeg', 0.18, -0.16, 0.08);
        this.setCharRotation('rightLeg', 0.22, 0, 0);
        break;
      }

      case 'fire': {
        // Crisp release recoil: bow kicks slightly upward, right hand snaps back/outward on release!
        const snap = Math.min(1, t / 0.14);
        const kick = Math.sin(snap * Math.PI); // Peaks mid-snap then settles smoothly

        this.setHipsHeightOffset(-0.035);
        this.setCharRotation('hips', 0.02 - kick * 0.04, -0.14, 0);
        this.setCharRotation('spine', 0.04 - kick * 0.09, -0.24, 0);
        this.setCharRotation('spine1', 0.02 - kick * 0.06, -0.16, 0);
        this.setCharRotation('head', -0.02 + kick * 0.06, 0.38, 0);

        // Shield-bow absorbs crisp upward kickback then holds line
        this.setCharRotation('leftArm', 0.12 - kick * 0.16, -0.92, -0.34 + kick * 0.12);
        this.setCharRotation('leftForeArm', 0.0, -0.55, 0.0);

        // Right hand snaps cleanly off the bowstring into crisp release follow-through
        this.setCharRotation('rightArm', -0.12 + kick * 0.25, 0.28 - kick * 0.32, 0.58 + kick * 0.22);
        this.setCharRotation('rightForeArm', 0.0, 0.48 - kick * 0.25, 0.0);

        this.setCharRotation('leftUpLeg', -0.22, 0.12, -0.07);
        this.setCharRotation('leftLeg', 0.26, 0, 0);
        this.setCharRotation('rightUpLeg', 0.14, -0.14, 0.07);
        this.setCharRotation('rightLeg', 0.18, 0, 0);
        break;
      }

      case 'toss_herb': {
        // Quick athletic lob with right arm while left shield counterbalances outward
        const dur = 0.34;
        const p = Math.min(1, t / dur);

        let rArmX: number;
        let rArmY: number;
        let rArmZ: number;
        let rForeY: number;
        let spineY: number;
        let spineX: number;

        if (p < 0.32) {
          // Wind-up back/low
          const w = p / 0.32;
          rArmX = 0.35 * w;
          rArmY = -0.35 * w;
          rArmZ = 0.85 - 0.15 * w;
          rForeY = 0.85 * w;
          spineY = -0.28 * w;
          spineX = 0.12 * w;
        } else if (p < 0.72) {
          // Snappy forward overhand/underhand lob
          const l = (p - 0.32) / 0.4;
          const ease = 1 - (1 - l) * (1 - l);
          rArmX = 0.35 - 1.15 * ease;
          rArmY = -0.35 + 1.5 * ease;
          rArmZ = 0.7 - 0.42 * ease;
          rForeY = 0.85 - 0.55 * ease;
          spineY = -0.28 + 0.58 * ease;
          spineX = 0.12 + 0.1 * ease;
        } else {
          // Follow-through recovery
          const r = (p - 0.72) / 0.28;
          rArmX = -0.8 * (1 - r * 0.55);
          rArmY = 1.15 * (1 - r * 0.45);
          rArmZ = 0.28 + 0.55 * r;
          rForeY = 0.3;
          spineY = 0.3 * (1 - r * 0.6);
          spineX = 0.22 * (1 - r * 0.5);
        }

        this.setHipsHeightOffset(-0.04);
        this.setCharRotation('spine', spineX, spineY, 0);
        this.setCharRotation('spine1', 0.05, spineY * 0.45, 0);
        this.setCharRotation('head', -0.05, -spineY * 0.6, 0);

        // Left bark shield swings slightly outward to counterbalance the lob
        this.setCharRotation('leftArm', 0.06, -0.22 - spineY * 0.35, -0.88);
        this.setCharRotation('leftForeArm', 0.0, -0.3, 0.16);

        this.setCharRotation('rightArm', rArmX, rArmY, rArmZ);
        this.setCharRotation('rightForeArm', 0.0, rForeY, 0.0);

        this.setCharRotation('leftUpLeg', -0.24, 0.08, -0.06);
        this.setCharRotation('leftLeg', 0.28, 0, 0);
        this.setCharRotation('rightUpLeg', 0.2, -0.08, 0.06);
        this.setCharRotation('rightLeg', 0.24, 0, 0);
        break;
      }

      case 'vault': {
        // Energetic forward/evasive hop tucking both legs while bracing the bark shield
        const dur = 0.34;
        const p = Math.min(1, t / dur);
        const arc = Math.sin(p * Math.PI); // 0 -> 1 (apex) -> 0 (landing)

        this.setHipsHeightOffset(arc * 0.46 - (1 - arc) * 0.06);
        this.setCharRotation('hips', 0.16 * arc, -0.1 * arc, 0);
        this.setCharRotation('spine', 0.22 + 0.12 * arc, -0.14, 0);
        this.setCharRotation('spine1', 0.1 * arc, 0, 0);
        this.setCharRotation('head', -0.22, 0.12, 0);

        // Shield tucked tightly forward-left during the vault
        this.setCharRotation('leftArm', 0.1 + 0.12 * arc, -0.78, -0.52);
        this.setCharRotation('leftForeArm', 0.0, -0.6, 0.0);

        // Right arm sweeps out for mid-air balance
        this.setCharRotation('rightArm', -0.28 * arc, -0.28, 0.62 - 0.18 * arc);
        this.setCharRotation('rightForeArm', 0.0, 0.45, 0.0);

        // Legs tuck energetically under her at apex!
        const tuck = 0.25 + arc * 0.72;
        this.setCharRotation('leftUpLeg', -tuck * 0.92, 0.06, -0.06);
        this.setCharRotation('leftLeg', tuck * 1.42, 0, 0);
        this.setCharRotation('rightUpLeg', -tuck * 0.78, -0.06, 0.06);
        this.setCharRotation('rightLeg', tuck * 1.28, 0, 0);
        break;
      }

      case 'die': {
        // Dramatic flop backward with oversized bark shield tipping squarely onto her chest (clamped!)
        const p = Math.min(1, t / 0.56);
        const fall = p * p * (3 - 2 * p); // Smoothstep

        const hipsRec = this.boneRecords.get('hips');
        const restY = hipsRec ? hipsRec.restPos.y : 0.85;
        this.setHipsHeightOffset(-(restY - 0.16) * fall);

        // Flop flat onto her back (~-83 deg pitch backward)
        this.setCharRotation('hips', -1.45 * fall, 0, 0.08 * fall);
        this.setCharRotation('spine', -0.1 * fall, 0, 0);
        this.setCharRotation('head', -0.18 * fall, 0.22 * fall, 0);

        // Left arm folds over her chest so the giant bark shield tips onto her torso (+Y skyward!)
        this.setCharRotation('leftArm', 0.2 * fall, -1.05 * fall - 0.25 * (1 - fall), -0.5 * fall - 0.6 * (1 - fall));
        this.setCharRotation('leftForeArm', 0.0, -0.95 * fall, 0.0);

        // Right arm sprawls outward dramatically
        this.setCharRotation('rightArm', 0.15 * fall, -0.25 * fall, 0.32 * fall + 0.8 * (1 - fall));
        this.setCharRotation('rightForeArm', 0.0, 0.18 * fall, 0.0);

        // Legs flop slightly splayed
        this.setCharRotation('leftUpLeg', 0.1 * fall, 0.14 * fall, -0.18 * fall);
        this.setCharRotation('leftLeg', 0.16 * fall, 0, 0);
        this.setCharRotation('rightUpLeg', 0.08 * fall, -0.16 * fall, 0.22 * fall);
        this.setCharRotation('rightLeg', 0.22 * fall, 0, 0);
        break;
      }
    }
  }

  private applyCrossfadeOverlay(): void {
    const alpha = Math.min(1, this.transitionElapsed / LYRA_CROSSFADE_DURATION);
    if (alpha >= 0.999) return;

    // Smoothstep easing across the 0.15s crossfade window
    const eased = alpha * alpha * (3 - 2 * alpha);

    for (let i = 0; i < this.allBoneRecords.length; i++) {
      const rec = this.allBoneRecords[i];
      this._qTarget.copy(rec.bone.quaternion);
      rec.bone.quaternion.copy(rec.transitionStartQuat).slerp(this._qTarget, eased);
    }

    const hipsRec = this.boneRecords.get('hips');
    if (hipsRec) {
      const targetY = hipsRec.bone.position.y;
      hipsRec.bone.position.y =
        this.transitionStartHipsY + (targetY - this.transitionStartHipsY) * eased;
    }
  }

  private resetAllBonesToRest(): void {
    for (let i = 0; i < this.allBoneRecords.length; i++) {
      const rec = this.allBoneRecords[i];
      rec.bone.quaternion.copy(rec.restQuat);
      rec.bone.position.copy(rec.restPos);
    }
  }

  private setHipsHeightOffset(deltaY: number): void {
    const hipsRec = this.boneRecords.get('hips');
    if (!hipsRec) return;
    hipsRec.bone.position.set(
      hipsRec.restPos.x,
      hipsRec.restPos.y + deltaY,
      hipsRec.restPos.z
    );
  }

  private setCharRotation(
    key: keyof HumanoidBoneMap,
    rx: number,
    ry: number,
    rz: number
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
    rec.bone.quaternion.copy(this._qTarget);
  }

  private blendCharRotation(
    key: keyof HumanoidBoneMap,
    rx: number,
    ry: number,
    rz: number,
    weight: number
  ): void {
    const rec = this.boneRecords.get(key);
    if (!rec) return;

    this._qBlend.copy(rec.restQuat);
    if (ry !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisY, ry);
      this._qBlend.multiply(this._qStep);
    }
    if (rx !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisX, rx);
      this._qBlend.multiply(this._qStep);
    }
    if (rz !== 0) {
      this._qStep.setFromAxisAngle(rec.localAxisZ, rz);
      this._qBlend.multiply(this._qStep);
    }
    rec.bone.quaternion.slerp(this._qBlend, weight);
  }
}
