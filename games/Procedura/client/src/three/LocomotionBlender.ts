import type { ClipAnimationAdapter } from './ClipAnimationAdapter';

export const LOCOMOTION_CROSSFADE_SEC = 0.15;

export type LocomotionDirection =
  | 'idle'
  | 'run_forward'
  | 'run_forward_right'
  | 'strafe_right'
  | 'run_back_right'
  | 'backpedal'
  | 'run_back_left'
  | 'strafe_left'
  | 'run_forward_left';

export type ClipLocomotionMode = 'baked-idle' | 'baked-walk' | 'baked-run' | 'procedural';

export interface LocalMovementResult {
  speed: number;
  /** +1 = moving straight along aimAngle (forward), -1 = straight opposite (backpedal) */
  forward: number;
  /** +1 = strafing character right, -1 = strafing character left */
  right: number;
  /** Signed angle in radians: 0 = forward, +PI/2 = right, -PI/2 = left, +-PI = backpedal */
  relativeAngle: number;
  direction: LocomotionDirection;
}

const SPEED_EPSILON = 0.25;
const TWO_PI = Math.PI * 2;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Classifies world-space velocity (vx, vz) relative to character `aimAngle` (+Z forward, -X right).
 * Zero heap allocations: writes into the caller-provided `out` object.
 */
export function computeLocalMovement(
  vx: number,
  vz: number,
  aimAngle: number,
  out: LocalMovementResult
): void {
  const speed = Math.hypot(vx, vz);
  out.speed = speed;
  if (speed < SPEED_EPSILON) {
    out.forward = 0;
    out.right = 0;
    out.relativeAngle = 0;
    out.direction = 'idle';
    return;
  }

  // Forward unit vector for aimAngle: (sin(a), cos(a)).
  // Right unit vector in Three.js Y-up XZ plane when facing +Z at a=0: (-cos(a), sin(a)).
  const sinA = Math.sin(aimAngle);
  const cosA = Math.cos(aimAngle);
  const invSpeed = 1 / speed;
  const forward = (vx * sinA + vz * cosA) * invSpeed;
  const right = (-vx * cosA + vz * sinA) * invSpeed;

  out.forward = forward;
  out.right = right;
  const angle = Math.atan2(right, forward);
  out.relativeAngle = angle;

  // Quantize into 8 equal 45-degree (PI/4) directional sectors
  const deg = (angle * 180) / Math.PI; // -180..+180
  if (deg >= -22.5 && deg < 22.5) out.direction = 'run_forward';
  else if (deg >= 22.5 && deg < 67.5) out.direction = 'run_forward_right';
  else if (deg >= 67.5 && deg < 112.5) out.direction = 'strafe_right';
  else if (deg >= 112.5 && deg < 157.5) out.direction = 'run_back_right';
  else if (deg >= -67.5 && deg < -22.5) out.direction = 'run_forward_left';
  else if (deg >= -112.5 && deg < -67.5) out.direction = 'strafe_left';
  else if (deg >= -157.5 && deg < -112.5) out.direction = 'run_back_left';
  else out.direction = 'backpedal';
}

/**
 * Zero-allocation smoothed 8-way locomotion driver shared by Mixamo rigs (Barney, Fungalina)
 * and procedural heroes (Abuelo, Brrr-gitta).
 */
export class DirectionalLocomotionState {
  public readonly crossfadeDuration = LOCOMOTION_CROSSFADE_SEC;
  public forward = 0;
  public right = 0;
  public speed = 0;
  public stridePhase = 0;
  public direction: LocomotionDirection = 'idle';
  public hipYaw = 0;
  public spineCounterYaw = 0;
  public leanPitch = 0;
  public leanRoll = 0;
  public cadence = 11.5;

  private readonly _sample: LocalMovementResult = {
    speed: 0,
    forward: 0,
    right: 0,
    relativeAngle: 0,
    direction: 'idle',
  };

  public reset(): void {
    this.forward = 0;
    this.right = 0;
    this.speed = 0;
    this.stridePhase = 0;
    this.direction = 'idle';
    this.hipYaw = 0;
    this.spineCounterYaw = 0;
    this.leanPitch = 0;
    this.leanRoll = 0;
  }

  public update(
    dt: number,
    vx: number,
    vz: number,
    aimAngle: number,
    isRunning: boolean
  ): void {
    const safeDt = clamp(dt, 0, 0.1);
    computeLocalMovement(vx, vz, aimAngle, this._sample);
    this.speed = this._sample.speed;
    this.direction = isRunning ? this._sample.direction : 'idle';

    const alpha = 1 - Math.exp(-safeDt * 14);
    const targetF = isRunning ? this._sample.forward : 0;
    const targetR = isRunning ? this._sample.right : 0;
    this.forward += (targetF - this.forward) * alpha;
    this.right += (targetR - this.right) * alpha;

    // Speed-scaled stride cadence, slightly brisker on forward sprints and controlled on backpedal
    const backPenalty = this.forward < -0.35 ? 0.88 : 1.0;
    const speedFactor = clamp(this.speed / 6.0, 0.72, 1.35);
    this.cadence = 11.8 * speedFactor * backPenalty;

    if (isRunning) {
      // Reverse leg phase when backpedaling so feet push back instead of moonwalking forward
      const phaseSign = this.forward < -0.35 ? -1 : 1;
      this.stridePhase = (this.stridePhase + phaseSign * safeDt * this.cadence) % TWO_PI;
    }

    // Character faces +Z; rotating around +Y maps +Z -> +X (character LEFT).
    // Turning hips toward character RIGHT (-X) requires negative Y yaw.
    if (this.forward >= -0.15) {
      const turn = Math.atan2(-this.right, Math.max(0.22, this.forward));
      this.hipYaw = clamp(turn * 0.74, -0.78, 0.78);
    } else {
      // Back-diagonals angle the trailing hip slightly in the retreat direction while staying forward-facing
      this.hipYaw = clamp(this.right * 0.45, -0.52, 0.52);
    }

    // Counter-twist upper spine so chest, head, shield, and weapon track `aimAngle` cleanly
    this.spineCounterYaw = -this.hipYaw * 0.85;

    // Lean forward into sprints, brace slightly upright/back on backpedal, tilt into strafe
    if (this.forward >= 0) {
      this.leanPitch = 0.08 + this.forward * 0.16;
    } else {
      this.leanPitch = -0.14 * Math.abs(this.forward);
    }
    // Positive +Z rotation tilts +Y torso toward -X (character right)
    this.leanRoll = this.right * 0.15;
  }

  /** True only when running mostly straight forward so forward Mixamo clips stay crisp. */
  public isPureForward(): boolean {
    return (
      this.direction === 'run_forward' &&
      Math.abs(this.right) < 0.32 &&
      this.forward > 0.85
    );
  }

  /**
   * Prefers baked `idle` clip over static/procedural pose when present, and selects baked
   * `run`/`walk` clips for pure-forward locomotion while falling back to procedural bones otherwise.
   */
  public resolveClipLocomotionMode(
    adapter: Pick<ClipAnimationAdapter, 'hasClip'>,
    isRunning: boolean
  ): ClipLocomotionMode {
    if (!isRunning || this.direction === 'idle') {
      return adapter.hasClip('idle') ? 'baked-idle' : 'procedural';
    }
    if (this.isPureForward()) {
      if (adapter.hasClip('run')) return 'baked-run';
      if (adapter.hasClip('walk')) return 'baked-walk';
    }
    return 'procedural';
  }

  /**
   * Drives `ClipAnimationAdapter` with 0.15s crossfades, preferring a baked `idle` clip over
   * static pose when present and fading cleanly to procedural fallback otherwise.
   */
  public syncClipAdapter(
    adapter: ClipAnimationAdapter,
    isRunning: boolean,
    dt: number,
    baseSpeed = 5.4
  ): ClipLocomotionMode {
    const mode = this.resolveClipLocomotionMode(adapter, isRunning);
    if (mode === 'baked-idle') {
      adapter.crossFadeTo('idle', LOCOMOTION_CROSSFADE_SEC);
      adapter.update(dt);
      return mode;
    }
    if (mode === 'baked-run') {
      const timeScale = clamp(this.speed / Math.max(0.1, baseSpeed), 0.75, 1.38);
      adapter.crossFadeTo('run', LOCOMOTION_CROSSFADE_SEC, { timeScale });
      adapter.update(dt);
      return mode;
    }
    if (mode === 'baked-walk') {
      const timeScale = clamp(this.speed / Math.max(0.1, baseSpeed * 0.65), 0.7, 1.35);
      adapter.crossFadeTo('walk', LOCOMOTION_CROSSFADE_SEC, { timeScale });
      adapter.update(dt);
      return mode;
    }
    adapter.fadeOutToProcedural(LOCOMOTION_CROSSFADE_SEC);
    return mode;
  }
}
