import type { AbilityCastMode, AbilityDescriptor, PlayerState } from '../../../shared/protocol.js';

export type CastModePreference = 'hybrid' | 'instant' | 'indicator';
export type CastableSlot = 'q' | 'w' | 'e' | 'r';
export type CastTriggerKey = 'KeyQ' | 'KeyW' | 'KeyE' | 'KeyR';
export type AimTriggerSource = 'key' | 'rmb' | 'skillbar_click';

export const CAST_MODE_STORAGE_KEY = 'procedura_cast_mode';
export const ABILITY_BUFFER_WINDOW_MS = 100;
/**
 * Cooldown remaining threshold (seconds) within which an ability press queues into
 * the 100ms cooldown-tail input buffer (includes a small cushion for 30 Hz snapshot spacing).
 */
export const ABILITY_BUFFER_TAIL_SEC = 0.14;
export const READY_COOLDOWN_EPSILON = 0.05;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted storage contexts
  }
  return null;
}

export function isCastModePreference(value: unknown): value is CastModePreference {
  return value === 'hybrid' || value === 'instant' || value === 'indicator';
}

export function loadCastModePreference(storage: StorageLike | null = getDefaultStorage()): CastModePreference {
  if (!storage) return 'hybrid';
  try {
    const raw = storage.getItem(CAST_MODE_STORAGE_KEY);
    if (isCastModePreference(raw)) return raw;
  } catch {
    // Ignore storage read failures
  }
  return 'hybrid';
}

export function saveCastModePreference(
  mode: CastModePreference,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(CAST_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage write failures
  }
}

export function cycleCastModePreference(current: CastModePreference): CastModePreference {
  if (current === 'hybrid') return 'instant';
  if (current === 'instant') return 'indicator';
  return 'hybrid';
}

export function formatCastModeLabel(mode: CastModePreference): string {
  switch (mode) {
    case 'hybrid':
      return 'Hybrid';
    case 'instant':
      return 'Instant';
    case 'indicator':
      return 'Indicator';
  }
}

/**
 * Resolves the effective cast mode for an ability given the player's global preference.
 * Under the locked `'hybrid'` default, each ability uses its authored `castMode` metadata.
 */
export function resolveEffectiveCastMode(
  ability: Pick<AbilityDescriptor, 'castMode' | 'telegraphShape'> | null | undefined,
  preference: CastModePreference
): AbilityCastMode {
  if (preference === 'instant') return 'instant';
  if (preference === 'indicator') return 'indicator';
  if (ability?.castMode === 'instant' || ability?.castMode === 'indicator') {
    return ability.castMode;
  }
  return ability?.telegraphShape === 'circle' ? 'indicator' : 'instant';
}

export function slotToTriggerKey(slot: CastableSlot): CastTriggerKey {
  switch (slot) {
    case 'q':
      return 'KeyQ';
    case 'w':
      return 'KeyW';
    case 'e':
      return 'KeyE';
    case 'r':
      return 'KeyR';
  }
}

export interface CastSlotAction {
  action: 'cast' | 'aiming' | 'buffered' | 'none';
  slot: CastableSlot;
  triggerKey?: CastTriggerKey;
}

interface ActiveAimState {
  slot: CastableSlot;
  source: AimTriggerSource;
  code?: string;
}

interface BufferedCastState {
  slot: CastableSlot;
  queuedAtMs: number;
  expiresAtMs: number;
}

/**
 * Client-side Hybrid Casting & 100ms Cooldown-Tail Input Buffer controller.
 *
 * - `'instant'` abilities fire immediately on keydown (or buffer if within 100ms of ready).
 * - `'indicator'` abilities enter hold-to-aim on keydown, cast on release, and cancel cleanly
 *   on Escape or the opposite mouse button.
 * - Clicking an `'indicator'` slot on the HUD skillbar arms it for click-to-cast on the battlefield
 *   (preventing accidental downward mis-aiming at the bottom of the screen).
 */
export class HybridCastController {
  private preference: CastModePreference;
  private readonly storage: StorageLike | null;
  private activeAim: ActiveAimState | null = null;
  private buffered: BufferedCastState | null = null;
  private readonly listeners = new Set<(pref: CastModePreference) => void>();

  constructor(storage: StorageLike | null = getDefaultStorage()) {
    this.storage = storage;
    this.preference = loadCastModePreference(storage);
  }

  public getPreference(): CastModePreference {
    return this.preference;
  }

  public setPreference(mode: CastModePreference): void {
    if (this.preference === mode) return;
    this.preference = mode;
    saveCastModePreference(mode, this.storage);
    this.activeAim = null;
    for (const fn of this.listeners) {
      fn(mode);
    }
  }

  public cyclePreference(): CastModePreference {
    const next = cycleCastModePreference(this.preference);
    this.setPreference(next);
    return next;
  }

  public onPreferenceChange(listener: (pref: CastModePreference) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public getAimingSlot(): CastableSlot | null {
    return this.activeAim?.slot ?? null;
  }

  public getAimSource(): AimTriggerSource | null {
    return this.activeAim?.source ?? null;
  }

  public isAiming(): boolean {
    return this.activeAim !== null;
  }

  public isClickArmedIndicator(): boolean {
    return this.activeAim?.source === 'skillbar_click';
  }

  public getBufferedSlot(nowMs: number): CastableSlot | null {
    if (!this.buffered) return null;
    if (nowMs > this.buffered.expiresAtMs) {
      this.buffered = null;
      return null;
    }
    return this.buffered.slot;
  }

  public clearBuffer(): void {
    this.buffered = null;
  }

  public clearAll(): void {
    this.activeAim = null;
    this.buffered = null;
  }

  public cancelAim(): boolean {
    if (!this.activeAim) return false;
    this.activeAim = null;
    return true;
  }

  /**
   * Begins a slot press (keydown or RMB mousedown).
   */
  public beginSlotPress(opts: {
    slot: CastableSlot;
    ability: Pick<AbilityDescriptor, 'castMode' | 'telegraphShape'> | null | undefined;
    cooldownRemaining: number;
    unlocked: boolean;
    nowMs: number;
    source: AimTriggerSource;
    code?: string;
  }): CastSlotAction {
    const { slot, ability, cooldownRemaining, unlocked, nowMs, source, code } = opts;
    if (!ability || !unlocked) {
      return { action: 'none', slot };
    }

    const mode = resolveEffectiveCastMode(ability, this.preference);

    // Skillbar click on an indicator ability arms it cleanly without mis-casting toward bottom HUD
    if (source === 'skillbar_click' && mode === 'indicator') {
      if (this.activeAim?.slot === slot && this.activeAim.source === 'skillbar_click') {
        this.activeAim = null;
        return { action: 'none', slot };
      }
      this.activeAim = { slot, source: 'skillbar_click' };
      return { action: 'aiming', slot };
    }

    if (mode === 'indicator') {
      this.activeAim = { slot, source, code };
      return { action: 'aiming', slot };
    }

    // Instant cast: clear any stale indicator preview first
    this.activeAim = null;
    return this.castOrBuffer(slot, cooldownRemaining, unlocked, nowMs);
  }

  /**
   * Ends a held slot press (keyup or RMB mouseup). Casts if this slot was being indicator-aimed.
   */
  public endSlotPress(opts: {
    slot: CastableSlot;
    cooldownRemaining: number;
    unlocked: boolean;
    nowMs: number;
    code?: string;
  }): CastSlotAction {
    const { slot, cooldownRemaining, unlocked, nowMs, code } = opts;
    if (!this.activeAim || this.activeAim.slot !== slot) {
      return { action: 'none', slot };
    }
    if (this.activeAim.source === 'skillbar_click') {
      return { action: 'none', slot };
    }
    if (code && this.activeAim.code && this.activeAim.code !== code) {
      return { action: 'none', slot };
    }

    this.activeAim = null;
    return this.castOrBuffer(slot, cooldownRemaining, unlocked, nowMs);
  }

  /**
   * Confirms a skillbar click-armed indicator when the player clicks LMB on the playfield.
   */
  public confirmArmedIndicator(
    cooldownRemaining: number,
    unlocked: boolean,
    nowMs: number
  ): CastSlotAction | null {
    if (!this.activeAim || this.activeAim.source !== 'skillbar_click') {
      return null;
    }
    const slot = this.activeAim.slot;
    this.activeAim = null;
    return this.castOrBuffer(slot, cooldownRemaining, unlocked, nowMs);
  }

  /**
   * Evaluates whether a queued cast in the 100ms cooldown-tail buffer is now ready to fire.
   */
  public consumeBufferedCast(
    cooldowns: Pick<PlayerState['cooldowns'], 'q' | 'w' | 'e' | 'r'>,
    level: number,
    ultUnlockLevel: number,
    nowMs: number
  ): CastTriggerKey | null {
    if (!this.buffered) return null;
    if (nowMs > this.buffered.expiresAtMs) {
      this.buffered = null;
      return null;
    }

    const { slot } = this.buffered;
    if (slot === 'r' && level < ultUnlockLevel) {
      this.buffered = null;
      return null;
    }

    const cd = cooldowns[slot] ?? 0;
    if (cd <= READY_COOLDOWN_EPSILON) {
      this.buffered = null;
      return slotToTriggerKey(slot);
    }
    return null;
  }

  private castOrBuffer(
    slot: CastableSlot,
    cooldownRemaining: number,
    unlocked: boolean,
    nowMs: number
  ): CastSlotAction {
    if (!unlocked) return { action: 'none', slot };
    if (cooldownRemaining <= READY_COOLDOWN_EPSILON) {
      if (this.buffered?.slot === slot) this.buffered = null;
      return { action: 'cast', slot, triggerKey: slotToTriggerKey(slot) };
    }
    if (cooldownRemaining <= ABILITY_BUFFER_TAIL_SEC) {
      this.buffered = {
        slot,
        queuedAtMs: nowMs,
        expiresAtMs: nowMs + ABILITY_BUFFER_WINDOW_MS,
      };
      return { action: 'buffered', slot };
    }
    return { action: 'none', slot };
  }
}

/**
 * Mounts a Cast Mode toggle button inside the `#hud-utility-drawer` (next to SFX / Hero Callouts)
 * so players can override the locked `'hybrid'` default without cluttering `index.html`.
 */
export function mountCastModeControl(
  drawerEl: HTMLElement | null,
  controller: HybridCastController
): HTMLButtonElement | null {
  if (!drawerEl) return null;
  let btn = drawerEl.querySelector('#btn-toggle-cast-mode') as HTMLButtonElement | null;
  if (!btn) {
    btn = document.createElement('button');
    btn.id = 'btn-toggle-cast-mode';
    btn.className = 'btn-secondary hud-cast-mode-btn';
    btn.type = 'button';
    btn.title = 'Cycle Ability Cast Mode: Hybrid (Default) / Instant / Indicator (Quick-Cast with Aim)';
    const voiceBtn = drawerEl.querySelector('#btn-toggle-voice');
    if (voiceBtn && voiceBtn.nextSibling) {
      drawerEl.insertBefore(btn, voiceBtn.nextSibling);
    } else {
      drawerEl.appendChild(btn);
    }
  }

  const syncLabel = (pref: CastModePreference): void => {
    if (!btn) return;
    btn.textContent = `Cast Mode: ${formatCastModeLabel(pref)}`;
    btn.dataset.castMode = pref;
  };
  syncLabel(controller.getPreference());

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const next = controller.cyclePreference();
    syncLabel(next);
  });
  controller.onPreferenceChange(syncLabel);
  return btn;
}
