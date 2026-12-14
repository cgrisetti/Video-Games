import { PlayerInputState, PlayerState } from '../../../shared/protocol';

export interface OverlayNavActions {
  moveDirX: -1 | 0 | 1;
  moveDirZ: -1 | 0 | 1;
  rotateDelta: -1 | 0 | 1;
  cycleCardDelta: -1 | 0 | 1;
  confirm: boolean;
}

export interface CombatGamepadSample {
  active: boolean;
  moveX: number;
  moveZ: number;
  hasAimStick: boolean;
  aimAngle: number;
  aimWorldX: number;
  aimWorldZ: number;
  primaryAttack: boolean;
  abilityQ: boolean;
  abilityW: boolean;
  abilityE: boolean;
  abilityR: boolean;
  interact: boolean;
  justPressedQ: boolean;
  justPressedE: boolean;
  justPressedR: boolean;
  justPressedInteract: boolean;
  justPressedDpadLeft: boolean;
  justPressedDpadRight: boolean;
}

const STICK_DEADZONE = 0.22;
const NAV_STICK_THRESHOLD = 0.55;
const NAV_REPEAT_MS = 190;

export class InputManager {
  private prevButtons: boolean[] = [];
  private lastNavTime = 0;
  private connectedLabel: string | null = null;
  private lastRightStickAngle = 0;

  constructor() {
    window.addEventListener('gamepadconnected', (e) => {
      this.connectedLabel = e.gamepad.id || 'Gamepad Connected';
    });
    window.addEventListener('gamepaddisconnected', () => {
      this.connectedLabel = this.getActiveGamepad()?.id || null;
    });
  }

  public getActiveGamepad(): Gamepad | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }
    const pads = navigator.getGamepads();
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (gp && gp.connected) {
        this.connectedLabel = gp.id;
        return gp;
      }
    }
    this.connectedLabel = null;
    return null;
  }

  public hasGamepadConnected(): boolean {
    return this.getActiveGamepad() !== null;
  }

  public getGamepadLabel(): string {
    return this.connectedLabel ? 'Gamepad Ready' : 'Mouse + Keyboard';
  }

  private isBtnDown(gp: Gamepad, idx: number): boolean {
    const b = gp.buttons[idx];
    return Boolean(b && (b.pressed || b.value > 0.35));
  }

  private wasBtnJustPressed(gp: Gamepad, idx: number): boolean {
    const down = this.isBtnDown(gp, idx);
    const prev = Boolean(this.prevButtons[idx]);
    return down && !prev;
  }

  private commitButtons(gp: Gamepad): void {
    this.prevButtons = gp.buttons.map((b) => Boolean(b && (b.pressed || b.value > 0.35)));
  }

  /**
   * Polls gamepad discrete navigation for Split-Screen Tile Placement & Deck Voting overlays.
   */
  public pollOverlayActions(nowMs: number): OverlayNavActions {
    const out: OverlayNavActions = {
      moveDirX: 0,
      moveDirZ: 0,
      rotateDelta: 0,
      cycleCardDelta: 0,
      confirm: false,
    };

    const gp = this.getActiveGamepad();
    if (!gp) {
      this.prevButtons = [];
      return out;
    }

    // Rotate CCW / CW with LB (4) / RB (5)
    if (this.wasBtnJustPressed(gp, 4)) out.rotateDelta = -1;
    if (this.wasBtnJustPressed(gp, 5)) out.rotateDelta = 1;

    // Cycle drawn cards / decks with X (2) / Y (3)
    if (this.wasBtnJustPressed(gp, 2)) out.cycleCardDelta = -1;
    if (this.wasBtnJustPressed(gp, 3)) out.cycleCardDelta = 1;

    // Confirm with A (0)
    if (this.wasBtnJustPressed(gp, 0)) out.confirm = true;

    // Directional spatial navigation with D-Pad (12..15) OR Left Stick (axes 0, 1)
    let rawX = 0;
    let rawZ = 0;
    if (this.isBtnDown(gp, 14)) rawX = -1;
    else if (this.isBtnDown(gp, 15)) rawX = 1;
    if (this.isBtnDown(gp, 12)) rawZ = -1;
    else if (this.isBtnDown(gp, 13)) rawZ = 1;

    const ax = gp.axes[0] || 0;
    const ay = gp.axes[1] || 0;
    if (rawX === 0 && Math.abs(ax) > NAV_STICK_THRESHOLD) rawX = ax > 0 ? 1 : -1;
    if (rawZ === 0 && Math.abs(ay) > NAV_STICK_THRESHOLD) rawZ = ay > 0 ? 1 : -1;

    const dpadFresh =
      this.wasBtnJustPressed(gp, 12) ||
      this.wasBtnJustPressed(gp, 13) ||
      this.wasBtnJustPressed(gp, 14) ||
      this.wasBtnJustPressed(gp, 15);

    if ((rawX !== 0 || rawZ !== 0) && (dpadFresh || nowMs - this.lastNavTime >= NAV_REPEAT_MS)) {
      out.moveDirX = rawX as -1 | 0 | 1;
      out.moveDirZ = rawZ as -1 | 0 | 1;
      this.lastNavTime = nowMs;
    }

    this.commitButtons(gp);
    return out;
  }

  /**
   * Polls gamepad inputs during active combat/exploration gameplay.
   */
  public pollCombatGamepad(localPlayer: PlayerState | undefined): CombatGamepadSample {
    const empty: CombatGamepadSample = {
      active: false,
      moveX: 0,
      moveZ: 0,
      hasAimStick: false,
      aimAngle: this.lastRightStickAngle,
      aimWorldX: localPlayer?.x || 0,
      aimWorldZ: localPlayer?.z || 0,
      primaryAttack: false,
      abilityQ: false,
      abilityW: false,
      abilityE: false,
      abilityR: false,
      interact: false,
      justPressedQ: false,
      justPressedE: false,
      justPressedR: false,
      justPressedInteract: false,
      justPressedDpadLeft: false,
      justPressedDpadRight: false,
    };

    const gp = this.getActiveGamepad();
    if (!gp) {
      this.prevButtons = [];
      return empty;
    }

    const lx = gp.axes[0] || 0;
    const ly = gp.axes[1] || 0;
    const moveMag = Math.hypot(lx, ly);
    // Rotate screen-space stick (lx Right, ly Down) onto 45° isometric camera basis
    const moveX = moveMag > STICK_DEADZONE ? (lx - ly) * Math.SQRT1_2 : 0;
    const moveZ = moveMag > STICK_DEADZONE ? (lx + ly) * Math.SQRT1_2 : 0;

    const rx = gp.axes[2] || 0;
    const ry = gp.axes[3] || 0;
    const aimMag = Math.hypot(rx, ry);
    const hasAimStick = aimMag > STICK_DEADZONE;
    if (hasAimStick) {
      const wrx = (rx - ry) * Math.SQRT1_2;
      const wrz = (rx + ry) * Math.SQRT1_2;
      this.lastRightStickAngle = Math.atan2(wrx, wrz);
    } else if (moveMag > STICK_DEADZONE) {
      this.lastRightStickAngle = Math.atan2(moveX, moveZ);
    }

    const px = localPlayer?.x || 0;
    const pz = localPlayer?.z || 0;
    const aimAngle = this.lastRightStickAngle;
    const aimWorldX = Number((px + Math.sin(aimAngle) * 7.5).toFixed(2));
    const aimWorldZ = Number((pz + Math.cos(aimAngle) * 7.5).toFixed(2));

    const primaryAttack = this.isBtnDown(gp, 7) || this.isBtnDown(gp, 2); // RT or X
    const abilityQ = this.isBtnDown(gp, 4); // LB
    const ability2Down = this.isBtnDown(gp, 5); // RB
    const abilityBDown = this.isBtnDown(gp, 1); // B
    const abilityR = this.isBtnDown(gp, 6) || this.isBtnDown(gp, 3); // LT or Y
    const interact = this.isBtnDown(gp, 0); // A

    const sample: CombatGamepadSample = {
      active: true,
      moveX,
      moveZ,
      hasAimStick,
      aimAngle,
      aimWorldX,
      aimWorldZ,
      primaryAttack,
      abilityQ,
      // Wave 4 Q11: RB always casts the W (RMB) slot; B casts E (heroes without an E ability ignore it)
      abilityW: ability2Down,
      abilityE: abilityBDown,
      abilityR,
      interact,
      justPressedQ: this.wasBtnJustPressed(gp, 4),
      justPressedE: this.wasBtnJustPressed(gp, 5),
      justPressedR: this.wasBtnJustPressed(gp, 6) || this.wasBtnJustPressed(gp, 3),
      justPressedInteract: this.wasBtnJustPressed(gp, 0),
      justPressedDpadLeft: this.wasBtnJustPressed(gp, 14),
      justPressedDpadRight: this.wasBtnJustPressed(gp, 15),
    };

    this.commitButtons(gp);
    return sample;
  }

  public mergeCombatInput(
    kbMoveX: number,
    kbMoveZ: number,
    mouseAim: { aimAngle: number; aimWorldX: number; aimWorldZ: number },
    kbButtons: {
      primaryAttack: boolean;
      abilityQ: boolean;
      abilityW: boolean;
      abilityE: boolean;
      abilityR: boolean;
      interact: boolean;
    },
    gp: CombatGamepadSample
  ): PlayerInputState {
    const moveX = Math.abs(kbMoveX) > 0.05 ? kbMoveX : gp.moveX;
    const moveZ = Math.abs(kbMoveZ) > 0.05 ? kbMoveZ : gp.moveZ;
    const useGpAim = gp.active && gp.hasAimStick;

    return {
      moveX,
      moveZ,
      aimAngle: useGpAim ? gp.aimAngle : mouseAim.aimAngle,
      aimWorldX: useGpAim ? gp.aimWorldX : mouseAim.aimWorldX,
      aimWorldZ: useGpAim ? gp.aimWorldZ : mouseAim.aimWorldZ,
      primaryAttack: kbButtons.primaryAttack || gp.primaryAttack,
      abilityQ: kbButtons.abilityQ || gp.abilityQ,
      abilityW: kbButtons.abilityW || gp.abilityW,
      abilityE: kbButtons.abilityE || gp.abilityE,
      abilityR: kbButtons.abilityR || gp.abilityR,
      interact: kbButtons.interact || gp.interact,
    };
  }
}
