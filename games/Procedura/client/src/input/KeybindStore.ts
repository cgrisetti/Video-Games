/**
 * Persistent Keybind & Cast-Mode Store (PRO-13 / Q11).
 *
 * Manages customizable bindings for Ability 2, Ability 3, Ultimate, Interact,
 * Event Cards, and Cast Mode ('hybrid' | 'instant' | 'indicator').
 *
 * Guarantees:
 * - Persists profile to localStorage ('procedura_keybinds_v1') and keeps
 *   'procedura_cast_mode' synchronized for seamless interop with casting HUDs.
 * - Movement (WASD / Arrows) and core system/HUD actions can never be overwritten
 *   or left unbound.
 * - Binding an already-used key swaps cleanly (primary <-> primary) or reassigns
 *   an alternate binding with a clear warning, never leaving any core action unbound.
 * - One-click reset restores exact Stage 3 Q11 defaults.
 */

export type CastMode = 'hybrid' | 'instant' | 'indicator';

export type RebindableAction =
  | 'ability2'
  | 'ability3'
  | 'ultimate'
  | 'interact'
  | 'eventCard1'
  | 'eventCard2';

export type BindingSlot = 'primary' | 'alt';

export type EventCardsPreset = 'gh' | '34' | 'custom';

export type KeyCode = string;

export interface ActionBinding {
  primary: KeyCode;
  alt: KeyCode | null;
}

export interface KeybindProfile {
  ability2: ActionBinding;
  ability3: ActionBinding;
  ultimate: ActionBinding;
  interact: ActionBinding;
  eventCard1: ActionBinding;
  eventCard2: ActionBinding;
  castMode: CastMode;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type BindBlockReason =
  | 'reserved_movement'
  | 'reserved_core'
  | 'cannot_unbind'
  | 'invalid_key';

export interface BindMutationResult {
  status: 'bound' | 'swapped' | 'reassigned' | 'blocked' | 'unchanged';
  action: RebindableAction;
  slot: BindingSlot;
  code: KeyCode | null;
  swappedWith?: {
    action: RebindableAction;
    slot: BindingSlot;
    newCode: KeyCode | null;
  };
  reason?: BindBlockReason;
  warning?: string;
}

export interface ActionBarKeycaps {
  lmb: string;
  q: string;
  w: string;
  e: string;
  r: string;
}

export const KEYBIND_STORAGE_KEY = 'procedura_keybinds_v1';
export const CAST_MODE_STORAGE_KEY = 'procedura_cast_mode';
export const KEYBINDS_CHANGED_EVENT = 'procedura:keybinds-changed';
export const CAST_MODE_CHANGED_EVENT = 'procedura:cast-mode-changed';

export const REBINDABLE_ACTIONS: readonly RebindableAction[] = [
  'ability2',
  'ability3',
  'ultimate',
  'interact',
  'eventCard1',
  'eventCard2',
];

export const ACTION_LABELS: Record<RebindableAction, string> = {
  ability2: 'Ability 2 (W-Slot)',
  ability3: 'Ability 3 (E-Slot)',
  ultimate: 'Ultimate (R-Slot)',
  interact: 'Interact (Chest / Shop)',
  eventCard1: 'Event Card 1',
  eventCard2: 'Event Card 2',
};

export const ABILITY2_PRESET_CODES: readonly KeyCode[] = [
  'Mouse2',
  'Shift',
  'Space',
  'Mouse3',
];

export const ABILITY3_PRESET_CODES: readonly KeyCode[] = ['KeyE', 'Space'];

export const CAST_MODE_OPTIONS: ReadonlyArray<{
  mode: CastMode;
  label: string;
  summary: string;
}> = [
  {
    mode: 'hybrid',
    label: 'Hybrid',
    summary: 'Default — instant dashes/cleaves, hold-to-aim AoEs & walls',
  },
  {
    mode: 'instant',
    label: 'Instant',
    summary: 'Quick-cast every ability immediately on key press',
  },
  {
    mode: 'indicator',
    label: 'Indicator',
    summary: 'Hold to preview aim telegraph, release to cast',
  },
];

/** Exact Stage 3 Q11 default bindings. */
export const Q11_DEFAULT_KEYBINDS: Readonly<KeybindProfile> = Object.freeze({
  ability2: Object.freeze({ primary: 'Mouse2', alt: 'Shift' }),
  ability3: Object.freeze({ primary: 'KeyE', alt: 'Space' }),
  ultimate: Object.freeze({ primary: 'KeyR', alt: null }),
  interact: Object.freeze({ primary: 'KeyF', alt: null }),
  eventCard1: Object.freeze({ primary: 'KeyG', alt: null }),
  eventCard2: Object.freeze({ primary: 'KeyH', alt: null }),
  castMode: 'hybrid',
});

/** Movement keys are permanently locked so WASD / Arrows can never become unbound. */
export const RESERVED_MOVEMENT_KEYS: ReadonlySet<KeyCode> = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

/** Core combat & HUD shortcuts that cannot be overwritten or unbound. */
export const RESERVED_CORE_LABELS: Readonly<Record<KeyCode, string>> = Object.freeze({
  Mouse0: 'Primary Attack (LMB)',
  KeyQ: 'Ability 1 (Q)',
  KeyB: 'Fountain Shop (B)',
  KeyK: 'Skill Tree (K)',
  KeyM: 'Minimap (M)',
  Digit1: 'Quick-Learn Branch A (1)',
  Digit2: 'Quick-Learn Branch B (2)',
  Escape: 'Cancel / Close Menu',
  Enter: 'Confirm',
  Tab: 'System Navigation',
  MetaLeft: 'System Key',
  MetaRight: 'System Key',
  OSLeft: 'System Key',
  OSRight: 'System Key',
  CapsLock: 'Caps Lock',
  ContextMenu: 'Context Menu',
});

export const RESERVED_CORE_KEYS: ReadonlySet<KeyCode> = new Set(
  Object.keys(RESERVED_CORE_LABELS)
);

export function isValidCastMode(value: unknown): value is CastMode {
  return value === 'hybrid' || value === 'instant' || value === 'indicator';
}

/**
 * Normalizes KeyboardEvent.code / Mouse button tokens into canonical KeybindStore codes.
 * Returns null if the raw value cannot be represented as a valid binding.
 */
export function normalizeKeyCode(raw: string | null | undefined): KeyCode | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed === 'ShiftLeft' || trimmed === 'ShiftRight' || trimmed === 'Shift') {
    return 'Shift';
  }
  if (trimmed === 'ControlLeft' || trimmed === 'ControlRight' || trimmed === 'Ctrl') {
    return 'Ctrl';
  }
  if (trimmed === 'AltLeft' || trimmed === 'AltRight' || trimmed === 'Alt') {
    return 'Alt';
  }

  // Friendly aliases (e.g. 'RMB', 'Mouse4', 'M4')
  const upper = trimmed.toUpperCase();
  if (upper === 'LMB') return 'Mouse0';
  if (upper === 'MMB') return 'Mouse1';
  if (upper === 'RMB') return 'Mouse2';
  if (upper === 'MOUSE4' || upper === 'M4') return 'Mouse3';
  if (upper === 'MOUSE5' || upper === 'M5') return 'Mouse4';

  // Canonical Mouse0..Mouse4
  if (/^Mouse[0-4]$/.test(trimmed)) return trimmed;

  // Standard KeyboardEvent.code formats
  if (/^Key[A-Z]$/.test(trimmed)) return trimmed;
  if (/^Digit[0-9]$/.test(trimmed)) return trimmed;
  if (/^Numpad[0-9]$/.test(trimmed)) return trimmed;
  if (/^F([1-9]|1[0-2])$/.test(trimmed)) return trimmed;
  if (
    trimmed === 'Space' ||
    trimmed === 'Escape' ||
    trimmed === 'Enter' ||
    trimmed === 'Tab' ||
    trimmed === 'Backspace' ||
    trimmed === 'Backquote' ||
    trimmed === 'Minus' ||
    trimmed === 'Equal' ||
    trimmed === 'BracketLeft' ||
    trimmed === 'BracketRight' ||
    trimmed === 'Backslash' ||
    trimmed === 'Semicolon' ||
    trimmed === 'Quote' ||
    trimmed === 'Comma' ||
    trimmed === 'Period' ||
    trimmed === 'Slash' ||
    trimmed === 'ArrowUp' ||
    trimmed === 'ArrowDown' ||
    trimmed === 'ArrowLeft' ||
    trimmed === 'ArrowRight' ||
    trimmed === 'MetaLeft' ||
    trimmed === 'MetaRight' ||
    trimmed === 'OSLeft' ||
    trimmed === 'OSRight' ||
    trimmed === 'CapsLock' ||
    trimmed === 'ContextMenu'
  ) {
    return trimmed;
  }

  return null;
}

export function mouseButtonToCode(button: number): KeyCode | null {
  if (!Number.isInteger(button) || button < 0 || button > 4) return null;
  return `Mouse${button}`;
}

export function isMouseCode(code: KeyCode): boolean {
  return /^Mouse[0-4]$/.test(code);
}

/** Short keycap label for HUD action bar sockets, prompts, and event cards. */
export function formatKeycap(code: KeyCode | null): string {
  if (!code) return '—';
  switch (code) {
    case 'Mouse0':
      return 'LMB';
    case 'Mouse1':
      return 'MMB';
    case 'Mouse2':
      return 'RMB';
    case 'Mouse3':
      return 'M4';
    case 'Mouse4':
      return 'M5';
    case 'Shift':
      return 'SHIFT';
    case 'Ctrl':
      return 'CTRL';
    case 'Alt':
      return 'ALT';
    case 'Space':
      return 'SPACE';
    case 'Backquote':
      return '`';
    case 'Minus':
      return '-';
    case 'Equal':
      return '=';
    case 'BracketLeft':
      return '[';
    case 'BracketRight':
      return ']';
    case 'Backslash':
      return '\\';
    case 'Semicolon':
      return ';';
    case 'Quote':
      return "'";
    case 'Comma':
      return ',';
    case 'Period':
      return '.';
    case 'Slash':
      return '/';
    default:
      if (code.startsWith('Key')) return code.slice(3);
      if (code.startsWith('Digit')) return code.slice(5);
      if (code.startsWith('Numpad')) return `NUM${code.slice(6)}`;
      return code.toUpperCase();
  }
}

/** Human-readable label for tooltips and drawer badges. */
export function formatKeyName(code: KeyCode | null): string {
  if (!code) return 'None';
  switch (code) {
    case 'Mouse0':
      return 'Left Click';
    case 'Mouse1':
      return 'Middle Click';
    case 'Mouse2':
      return 'Right Click';
    case 'Mouse3':
      return 'Mouse4';
    case 'Mouse4':
      return 'Mouse5';
    case 'Shift':
      return 'Shift';
    case 'Ctrl':
      return 'Ctrl';
    case 'Alt':
      return 'Alt';
    case 'Space':
      return 'Space';
    default:
      return formatKeycap(code);
  }
}

export function formatBindingHint(binding: ActionBinding): string {
  const primary = formatKeyName(binding.primary);
  if (!binding.alt) return primary;
  return `${primary} or ${formatKeyName(binding.alt)}`;
}

function cloneDefaultProfile(): KeybindProfile {
  return {
    ability2: { ...Q11_DEFAULT_KEYBINDS.ability2 },
    ability3: { ...Q11_DEFAULT_KEYBINDS.ability3 },
    ultimate: { ...Q11_DEFAULT_KEYBINDS.ultimate },
    interact: { ...Q11_DEFAULT_KEYBINDS.interact },
    eventCard1: { ...Q11_DEFAULT_KEYBINDS.eventCard1 },
    eventCard2: { ...Q11_DEFAULT_KEYBINDS.eventCard2 },
    castMode: Q11_DEFAULT_KEYBINDS.castMode,
  };
}

function cloneProfile(profile: KeybindProfile): KeybindProfile {
  return {
    ability2: { ...profile.ability2 },
    ability3: { ...profile.ability3 },
    ultimate: { ...profile.ultimate },
    interact: { ...profile.interact },
    eventCard1: { ...profile.eventCard1 },
    eventCard2: { ...profile.eventCard2 },
    castMode: profile.castMode,
  };
}

function resolveDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Restricted storage environment (e.g. private browsing)
  }
  return null;
}

function isBindableCode(code: KeyCode | null): code is KeyCode {
  if (!code) return false;
  return !RESERVED_MOVEMENT_KEYS.has(code) && !RESERVED_CORE_KEYS.has(code);
}

function matchesCodeInKeySet(code: KeyCode, keysPressed: ReadonlySet<string>): boolean {
  if (code === 'Shift') {
    return keysPressed.has('ShiftLeft') || keysPressed.has('ShiftRight') || keysPressed.has('Shift');
  }
  if (code === 'Ctrl') {
    return (
      keysPressed.has('ControlLeft') || keysPressed.has('ControlRight') || keysPressed.has('Ctrl')
    );
  }
  if (code === 'Alt') {
    return keysPressed.has('AltLeft') || keysPressed.has('AltRight') || keysPressed.has('Alt');
  }
  return keysPressed.has(code);
}

function matchesCodeInMouseSet(code: KeyCode, mouseButtonsPressed: ReadonlySet<number>): boolean {
  if (!isMouseCode(code)) return false;
  const btn = Number(code.slice(5));
  return mouseButtonsPressed.has(btn);
}

export type KeybindListener = (profile: KeybindProfile) => void;

export class KeybindStore {
  private readonly storage: StorageLike | null;
  private profile: KeybindProfile;
  private readonly listeners = new Set<KeybindListener>();

  constructor(storage?: StorageLike | null) {
    this.storage = storage === undefined ? resolveDefaultStorage() : storage;
    this.profile = this.loadFromStorage();
  }

  /** Returns a defensive copy of the current keybind & cast-mode profile. */
  getProfile(): KeybindProfile {
    return cloneProfile(this.profile);
  }

  getBinding(action: RebindableAction): ActionBinding {
    return { ...this.profile[action] };
  }

  getCastMode(): CastMode {
    return this.profile.castMode;
  }

  /** Subscribes to any binding or cast-mode update; returns an unsubscribe callback. */
  subscribe(listener: KeybindListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Re-reads storage (e.g. when external HUD toggles update procedura_cast_mode). */
  syncFromStorage(): KeybindProfile {
    const next = this.loadFromStorage();
    const changed = JSON.stringify(next) !== JSON.stringify(this.profile);
    this.profile = next;
    if (changed) {
      this.notifyListeners(false);
    }
    return this.getProfile();
  }

  /** Sets Cast Mode ('hybrid' | 'instant' | 'indicator') and syncs procedura_cast_mode. */
  setCastMode(mode: CastMode): CastMode {
    if (!isValidCastMode(mode)) return this.profile.castMode;
    if (this.profile.castMode === mode) {
      // Still ensure standalone cast-mode key is synchronized
      this.persistCastModeOnly(mode);
      return mode;
    }
    this.profile.castMode = mode;
    this.persist();
    this.notifyListeners(true, true);
    return mode;
  }

  /**
   * Attempts to bind `rawCode` to `action[slot]` with full conflict-swap & unbind protection.
   * Passing null/'' on `primary` is always blocked; passing null/'' on `alt` clears the alt slot.
   */
  setBinding(
    action: RebindableAction,
    slot: BindingSlot,
    rawCode: string | null
  ): BindMutationResult {
    const actionLabel = ACTION_LABELS[action];

    // Clearing a binding
    if (rawCode === null || rawCode.trim() === '') {
      if (slot === 'primary') {
        return {
          status: 'blocked',
          action,
          slot,
          code: this.profile[action].primary,
          reason: 'cannot_unbind',
          warning: `${actionLabel} is a core action and cannot be unbound.`,
        };
      }
      if (this.profile[action].alt === null) {
        return { status: 'unchanged', action, slot, code: null };
      }
      this.profile[action].alt = null;
      this.persist();
      this.notifyListeners(true);
      return { status: 'bound', action, slot, code: null };
    }

    const code = normalizeKeyCode(rawCode);
    if (!code) {
      return {
        status: 'blocked',
        action,
        slot,
        code: this.profile[action][slot],
        reason: 'invalid_key',
        warning: 'Unsupported key or mouse button.',
      };
    }

    // Protect WASD / Arrow movement
    if (RESERVED_MOVEMENT_KEYS.has(code)) {
      return {
        status: 'blocked',
        action,
        slot,
        code: this.profile[action][slot],
        reason: 'reserved_movement',
        warning: `${formatKeycap(code)} is locked to movement (WASD) and cannot be rebound.`,
      };
    }

    // Protect core combat & system keys
    if (RESERVED_CORE_KEYS.has(code)) {
      const owner = RESERVED_CORE_LABELS[code] || 'a core action';
      return {
        status: 'blocked',
        action,
        slot,
        code: this.profile[action][slot],
        reason: 'reserved_core',
        warning: `${formatKeycap(code)} is reserved for ${owner} and cannot be overwritten.`,
      };
    }

    const current = this.profile[action];
    if (current[slot] === code) {
      return { status: 'unchanged', action, slot, code };
    }

    // Self-swap: promoting an action's own alt to primary
    if (slot === 'primary' && current.alt === code) {
      const oldPrimary = current.primary;
      current.primary = code;
      current.alt = oldPrimary;
      this.persist();
      this.notifyListeners(true);
      return {
        status: 'swapped',
        action,
        slot,
        code,
        swappedWith: { action, slot: 'alt', newCode: oldPrimary },
        warning: `Swapped ${actionLabel} primary (${formatKeycap(code)}) and alt (${formatKeycap(oldPrimary)}).`,
      };
    }

    // Setting alt to the action's own primary is a no-op with gentle notice
    if (slot === 'alt' && current.primary === code) {
      return {
        status: 'unchanged',
        action,
        slot,
        code: current.alt,
        warning: `${formatKeycap(code)} is already the primary key for ${actionLabel}.`,
      };
    }

    // Check conflicts with other actions
    const conflict = this.findConflict(code, action);
    if (conflict) {
      const otherLabel = ACTION_LABELS[conflict.action];
      const otherBinding = this.profile[conflict.action];

      if (conflict.slot === 'primary') {
        if (slot === 'primary') {
          const oldPrimary = current.primary;
          current.primary = code;
          otherBinding.primary = oldPrimary;
          if (otherBinding.alt === oldPrimary) {
            otherBinding.alt = null;
          }
          this.persist();
          this.notifyListeners(true);
          return {
            status: 'swapped',
            action,
            slot,
            code,
            swappedWith: { action: conflict.action, slot: 'primary', newCode: oldPrimary },
            warning: `Conflict swapped: ${otherLabel} moved to ${formatKeycap(oldPrimary)}.`,
          };
        }

        // Setting an alt key that is currently another action's primary:
        // preserve otherAction's bound guarantee by swapping oldAlt or promoting otherAction.alt.
        if (current.alt) {
          const oldAlt = current.alt;
          current.alt = code;
          otherBinding.primary = oldAlt;
          if (otherBinding.alt === oldAlt) {
            otherBinding.alt = null;
          }
          this.persist();
          this.notifyListeners(true);
          return {
            status: 'swapped',
            action,
            slot,
            code,
            swappedWith: { action: conflict.action, slot: 'primary', newCode: oldAlt },
            warning: `Conflict swapped: ${otherLabel} moved to ${formatKeycap(oldAlt)}.`,
          };
        }

        if (otherBinding.alt) {
          const promoted = otherBinding.alt;
          otherBinding.primary = promoted;
          otherBinding.alt = null;
          current.alt = code;
          this.persist();
          this.notifyListeners(true);
          return {
            status: 'reassigned',
            action,
            slot,
            code,
            swappedWith: { action: conflict.action, slot: 'primary', newCode: promoted },
            warning: `${otherLabel} promoted its alt (${formatKeycap(promoted)}) to primary.`,
          };
        }

        return {
          status: 'blocked',
          action,
          slot,
          code: current.alt,
          reason: 'cannot_unbind',
          warning: `${formatKeycap(code)} is the only binding for ${otherLabel}. Bind as primary to swap cleanly.`,
        };
      }

      // Conflict is on another action's alt slot — clear that alt cleanly (its primary stays intact)
      otherBinding.alt = null;
      current[slot] = code;
      this.persist();
      this.notifyListeners(true);
      return {
        status: 'reassigned',
        action,
        slot,
        code,
        swappedWith: { action: conflict.action, slot: 'alt', newCode: null },
        warning: `Moved ${formatKeycap(code)} from ${otherLabel} (alt) to ${actionLabel}.`,
      };
    }

    // No conflict — apply directly
    current[slot] = code;
    this.persist();
    this.notifyListeners(true);
    return { status: 'bound', action, slot, code };
  }

  /**
   * Switches Event Cards between Q11 default ('gh' -> G/H) and numeric ('34' -> 3/4),
   * safely swapping any conflicting bindings so no action is ever unbound.
   */
  setEventCardsPreset(preset: 'gh' | '34'): {
    preset: 'gh' | '34';
    warnings: string[];
  } {
    const [target1, target2] = preset === '34' ? ['Digit3', 'Digit4'] : ['KeyG', 'KeyH'];
    const warnings: string[] = [];
    const r1 = this.setBinding('eventCard1', 'primary', target1);
    if (r1.warning) warnings.push(r1.warning);
    const r2 = this.setBinding('eventCard2', 'primary', target2);
    if (r2.warning) warnings.push(r2.warning);
    return { preset, warnings };
  }

  getEventCardsPreset(): EventCardsPreset {
    const c1 = this.profile.eventCard1.primary;
    const c2 = this.profile.eventCard2.primary;
    if (c1 === 'KeyG' && c2 === 'KeyH') return 'gh';
    if (c1 === 'Digit3' && c2 === 'Digit4') return '34';
    return 'custom';
  }

  /** Restores exact Stage 3 Q11 default bindings + Hybrid cast mode and persists immediately. */
  resetToDefaults(): KeybindProfile {
    this.profile = cloneDefaultProfile();
    this.persist();
    this.notifyListeners(true, true);
    return this.getProfile();
  }

  isDefaultProfile(): boolean {
    const d = Q11_DEFAULT_KEYBINDS;
    const p = this.profile;
    return (
      p.castMode === d.castMode &&
      REBINDABLE_ACTIONS.every(
        (a) => p[a].primary === d[a].primary && p[a].alt === d[a].alt
      )
    );
  }

  /** Dynamic HUD keycap labels for the 5-slot action bar (LMB, Q, W-slot, E-slot, R-slot). */
  getActionBarKeycaps(): ActionBarKeycaps {
    return {
      lmb: 'LMB',
      q: 'Q',
      w: formatKeycap(this.profile.ability2.primary),
      e: formatKeycap(this.profile.ability3.primary),
      r: formatKeycap(this.profile.ultimate.primary),
    };
  }

  /** Dynamic tooltip/lobby input hints for the 5-slot action bar. */
  getActionBarHints(): ActionBarKeycaps {
    return {
      lmb: 'Left Click',
      q: 'Q',
      w: formatBindingHint(this.profile.ability2),
      e: formatBindingHint(this.profile.ability3),
      r: formatBindingHint(this.profile.ultimate),
    };
  }

  /** Dynamic keycap label for the Interact prompt (Waystone Chest / Landmark Shop). */
  getInteractKeycap(): string {
    return formatKeycap(this.profile.interact.primary);
  }

  /** Dynamic keycap labels for Event Card slots 1 and 2. */
  getEventCardKeycaps(): [string, string] {
    return [
      formatKeycap(this.profile.eventCard1.primary),
      formatKeycap(this.profile.eventCard2.primary),
    ];
  }

  /**
   * Resolves a KeyboardEvent.code to a bound combat action.
   * Under the Q11 default G/H preset, unbound Digit3/Digit4 remain active as alternates.
   */
  resolveActionForKey(eventCode: string): RebindableAction | null {
    const code = normalizeKeyCode(eventCode);
    if (!code || isMouseCode(code)) return null;

    for (const action of REBINDABLE_ACTIONS) {
      if (this.profile[action].primary === code) return action;
    }
    for (const action of REBINDABLE_ACTIONS) {
      if (this.profile[action].alt === code) return action;
    }

    // Q11 default compatibility: 3/4 also trigger Event Cards when G/H is active and 3/4 are free
    if (this.getEventCardsPreset() === 'gh') {
      if (code === 'Digit3') return 'eventCard1';
      if (code === 'Digit4') return 'eventCard2';
    }

    return null;
  }

  /** Resolves a MouseEvent.button (0..4) to a bound combat action. */
  resolveActionForMouseButton(button: number): RebindableAction | null {
    const code = mouseButtonToCode(button);
    if (!code || code === 'Mouse0') return null;

    for (const action of REBINDABLE_ACTIONS) {
      if (this.profile[action].primary === code) return action;
    }
    for (const action of REBINDABLE_ACTIONS) {
      if (this.profile[action].alt === code) return action;
    }
    return null;
  }

  /** Returns true if any bound key or mouse button for `action` is currently held. */
  isActionHeld(
    action: RebindableAction,
    keysPressed: ReadonlySet<string>,
    mouseButtonsPressed: ReadonlySet<number>
  ): boolean {
    const binding = this.profile[action];
    const codes = binding.alt ? [binding.primary, binding.alt] : [binding.primary];
    for (const code of codes) {
      if (isMouseCode(code)) {
        if (matchesCodeInMouseSet(code, mouseButtonsPressed)) return true;
      } else if (matchesCodeInKeySet(code, keysPressed)) {
        return true;
      }
    }
    return false;
  }

  private findConflict(
    code: KeyCode,
    excludeAction: RebindableAction
  ): { action: RebindableAction; slot: BindingSlot } | null {
    for (const action of REBINDABLE_ACTIONS) {
      if (action === excludeAction) continue;
      if (this.profile[action].primary === code) {
        return { action, slot: 'primary' };
      }
    }
    for (const action of REBINDABLE_ACTIONS) {
      if (action === excludeAction) continue;
      if (this.profile[action].alt === code) {
        return { action, slot: 'alt' };
      }
    }
    return null;
  }

  private loadFromStorage(): KeybindProfile {
    const base = cloneDefaultProfile();
    if (!this.storage) return base;

    let rawJson: string | null = null;
    let rawCastMode: string | null = null;
    try {
      rawJson = this.storage.getItem(KEYBIND_STORAGE_KEY);
      rawCastMode = this.storage.getItem(CAST_MODE_STORAGE_KEY);
    } catch {
      return base;
    }

    if (rawJson) {
      try {
        const parsed = JSON.parse(rawJson) as Partial<Record<string, unknown>>;
        const usedCodes = new Set<KeyCode>();

        // First pass: sanitize and lock primaries
        for (const action of REBINDABLE_ACTIONS) {
          const entry = parsed[action] as Partial<ActionBinding> | undefined;
          const candidate = normalizeKeyCode(
            typeof entry?.primary === 'string' ? entry.primary : null
          );
          if (isBindableCode(candidate) && !usedCodes.has(candidate)) {
            base[action].primary = candidate;
            usedCodes.add(candidate);
          } else {
            // Fall back to default if unused, else keep default (resolved below)
            usedCodes.add(base[action].primary);
          }
        }

        // Guarantee no duplicate primaries even if fallback collided with an earlier custom primary
        const seenPrimaries = new Set<KeyCode>();
        for (const action of REBINDABLE_ACTIONS) {
          if (seenPrimaries.has(base[action].primary)) {
            return this.applyCastModeFallback(cloneDefaultProfile(), rawCastMode, parsed.castMode);
          }
          seenPrimaries.add(base[action].primary);
        }

        // Second pass: sanitize alts
        for (const action of REBINDABLE_ACTIONS) {
          const entry = parsed[action] as Partial<ActionBinding> | undefined;
          if (entry && 'alt' in entry) {
            if (entry.alt === null) {
              base[action].alt = null;
            } else {
              const candidateAlt = normalizeKeyCode(
                typeof entry.alt === 'string' ? entry.alt : null
              );
              if (isBindableCode(candidateAlt) && !seenPrimaries.has(candidateAlt) && !usedCodes.has(candidateAlt)) {
                base[action].alt = candidateAlt;
                usedCodes.add(candidateAlt);
              } else {
                base[action].alt = null;
              }
            }
          } else if (base[action].alt && seenPrimaries.has(base[action].alt)) {
            base[action].alt = null;
          }
        }

        return this.applyCastModeFallback(base, rawCastMode, parsed.castMode);
      } catch {
        return this.applyCastModeFallback(cloneDefaultProfile(), rawCastMode, undefined);
      }
    }

    return this.applyCastModeFallback(base, rawCastMode, undefined);
  }

  private applyCastModeFallback(
    profile: KeybindProfile,
    standaloneCastMode: string | null,
    jsonCastMode: unknown
  ): KeybindProfile {
    if (isValidCastMode(standaloneCastMode)) {
      profile.castMode = standaloneCastMode;
    } else if (isValidCastMode(jsonCastMode)) {
      profile.castMode = jsonCastMode;
    } else {
      profile.castMode = Q11_DEFAULT_KEYBINDS.castMode;
    }
    return profile;
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(KEYBIND_STORAGE_KEY, JSON.stringify(this.profile));
      this.storage.setItem(CAST_MODE_STORAGE_KEY, this.profile.castMode);
    } catch {
      // Ignore storage quota / disabled storage failures
    }
  }

  private persistCastModeOnly(mode: CastMode): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(CAST_MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage failures
    }
  }

  private notifyListeners(dispatchDomEvents: boolean, castModeChanged = false): void {
    const snap = this.getProfile();
    for (const listener of this.listeners) {
      listener(snap);
    }
    if (dispatchDomEvents && typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent(KEYBINDS_CHANGED_EVENT, { detail: snap }));
      if (castModeChanged) {
        window.dispatchEvent(
          new CustomEvent(CAST_MODE_CHANGED_EVENT, { detail: { castMode: snap.castMode } })
        );
      }
    }
  }
}

let sharedStore: KeybindStore | null = null;

/** Singleton accessor for the browser client runtime. */
export function getSharedKeybindStore(): KeybindStore {
  if (!sharedStore) {
    sharedStore = new KeybindStore();
  }
  return sharedStore;
}
