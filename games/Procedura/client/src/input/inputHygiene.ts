import type { PlayerInputState } from '../../../shared/protocol';

export interface AimRaySnapshot {
  aimAngle: number;
  aimWorldX: number;
  aimWorldZ: number;
}

/**
 * Computes screen-relative WASD / Arrow movement projected onto the 45° isometric diamond camera basis:
 *   Screen-Right (+D) -> (+1/√2, +1/√2)
 *   Screen-Up    (+W) -> (+1/√2, -1/√2)
 */
export function computeIsometricMoveVector(keysPressed: ReadonlySet<string>): {
  moveX: number;
  moveZ: number;
} {
  let rawRight = 0;
  let rawDown = 0;
  if (keysPressed.has('KeyW') || keysPressed.has('ArrowUp')) rawDown -= 1;
  if (keysPressed.has('KeyS') || keysPressed.has('ArrowDown')) rawDown += 1;
  if (keysPressed.has('KeyA') || keysPressed.has('ArrowLeft')) rawRight -= 1;
  if (keysPressed.has('KeyD') || keysPressed.has('ArrowRight')) rawRight += 1;
  const rawMag = Math.hypot(rawRight, rawDown);
  if (rawMag > 1) {
    rawRight /= rawMag;
    rawDown /= rawMag;
  }
  return {
    moveX: (rawRight - rawDown) * Math.SQRT1_2,
    moveZ: (rawRight + rawDown) * Math.SQRT1_2,
  };
}

/**
 * Creates a zeroed combat input frame used on window blur / tab hide so the server
 * immediately stops moving and releasing held abilities/attacks.
 */
export function createZeroedCombatInput(seq: number, aim: AimRaySnapshot): PlayerInputState {
  return {
    seq,
    moveX: 0,
    moveZ: 0,
    aimAngle: aim.aimAngle,
    aimWorldX: aim.aimWorldX,
    aimWorldZ: aim.aimWorldZ,
    primaryAttack: false,
    abilityQ: false,
    abilityW: false,
    abilityE: false,
    abilityR: false,
    interact: false,
  };
}

export interface BlurEventTargetLike {
  addEventListener: (type: 'blur', listener: () => void) => void;
  removeEventListener: (type: 'blur', listener: () => void) => void;
}

export interface VisibilityDocumentLike {
  hidden?: boolean;
  visibilityState?: string;
  addEventListener: (type: 'visibilitychange', listener: () => void) => void;
  removeEventListener: (type: 'visibilitychange', listener: () => void) => void;
}

/**
 * Attaches `window.blur` and `document.visibilitychange` listeners to clear stuck
 * movement/attack state whenever focus is lost or the tab becomes hidden.
 */
export function attachInputResetListeners(
  win: BlurEventTargetLike,
  doc: VisibilityDocumentLike,
  onReset: () => void
): () => void {
  const onBlur = () => onReset();
  const onVisibilityChange = () => {
    if (doc.hidden || doc.visibilityState === 'hidden') {
      onReset();
    }
  };
  win.addEventListener('blur', onBlur);
  doc.addEventListener('visibilitychange', onVisibilityChange);
  return () => {
    win.removeEventListener('blur', onBlur);
    doc.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
