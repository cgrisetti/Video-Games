/**
 * Pure helpers for the one 5-slot action bar (LMB · Q · W · E · R).
 * No DOM: shared by the in-match skillbar, the lobby kit grid and tests.
 */
import type { AbilityCastMode, AbilityDescriptor } from '../../../shared/heroData.js';
import {
  resolveEffectiveCastMode,
  type CastModePreference,
} from '../input/CastModeController.js';

export type ActionSlot = 'lmb' | 'q' | 'w' | 'e' | 'r';

/** Socket order, left to right. */
export const ACTION_SLOT_ORDER: readonly ActionSlot[] = ['lmb', 'q', 'w', 'e', 'r'];

/** Keycap text per socket. W is the second ability, fired with RMB / Shift (physical W moves). */
export const ACTION_SLOT_KEYCAP: Record<'LMB' | 'Q' | 'W' | 'E' | 'R', string> = {
  LMB: 'LMB',
  Q: 'Q',
  W: 'RMB',
  E: 'E',
  R: 'R',
};

/** Input hint per socket (HUD tooltip / lobby text). */
export const ACTION_SLOT_INPUT_HINT: Record<ActionSlot, string> = {
  lmb: 'Left Click',
  q: 'Q',
  w: 'Right Click or Shift',
  e: 'E or Space',
  r: 'R',
};

/** Canonical Event Card bindings: G/H primary with 3/4 alternate consistent across HUD. */
export const EVENT_CARD_BINDINGS: ReadonlyArray<{ primary: string; alt: string; combined: string }> = [
  { primary: 'G', alt: '3', combined: 'G / 3' },
  { primary: 'H', alt: '4', combined: 'H / 4' },
];

export function formatEventCardKeycap(index: number): { primary: string; alt: string; combined: string } {
  const binding = EVENT_CARD_BINDINGS[index];
  if (binding) return binding;
  const fallback = `${index + 1}`;
  return { primary: fallback, alt: '', combined: fallback };
}

export type ActionSlotKeycapOverrides = Partial<Record<ActionSlot, string>>;

export function slotKeycap(
  slot: ActionSlot,
  overrides?: ActionSlotKeycapOverrides
): string {
  const custom = overrides?.[slot];
  if (custom && custom.trim().length > 0) return custom;
  return ACTION_SLOT_KEYCAP[slot.toUpperCase() as keyof typeof ACTION_SLOT_KEYCAP];
}

export function slotInputHint(
  slot: ActionSlot,
  overrides?: ActionSlotKeycapOverrides
): string {
  const custom = overrides?.[slot];
  if (custom && custom.trim().length > 0) return custom;
  return ACTION_SLOT_INPUT_HINT[slot];
}

export interface ActionSocket {
  slot: ActionSlot;
  keycap: string;
  /** null = empty socket (dimmed, no glow, no cooldown). */
  ability: AbilityDescriptor | null;
  /** Key into `player.cooldowns` (the ability's own key, lower-cased). */
  cooldownKey: ActionSlot | null;
}

type AbilityMap = Partial<Record<ActionSlot, AbilityDescriptor | undefined>>;

/**
 * Place a hero's abilities into the 5 sockets by `displayKey`.
 * Works with the legacy shape (second ability stored under `abilities.e` with displayKey 'W')
 * and the new shape (`abilities.w`).
 */
export function buildActionSockets(
  abilities: AbilityMap,
  keycapOverrides?: ActionSlotKeycapOverrides
): ActionSocket[] {
  const bySlot = new Map<ActionSlot, AbilityDescriptor>();
  for (const slot of ACTION_SLOT_ORDER) {
    const ab = abilities[slot];
    if (!ab) continue;
    const target = (ab.displayKey ?? ab.key).toLowerCase() as ActionSlot;
    if (ACTION_SLOT_ORDER.includes(target) && !bySlot.has(target)) bySlot.set(target, ab);
  }
  return ACTION_SLOT_ORDER.map((slot) => {
    const ab = bySlot.get(slot) ?? null;
    return {
      slot,
      keycap: slotKeycap(slot, keycapOverrides),
      ability: ab,
      cooldownKey: ab ? (ab.key.toLowerCase() as ActionSlot) : null,
    };
  });
}

/** Remaining cooldown for a socket from `player.cooldowns`; 0 for empty sockets. */
export function socketCooldown(
  socket: ActionSocket,
  cooldowns: Partial<Record<ActionSlot, number>>
): number {
  if (!socket.cooldownKey) return 0;
  return cooldowns[socket.cooldownKey] ?? 0;
}

/**
 * Clamped [0, 1] cooldown sweep fraction for visual skillbar overlay fills.
 * 0 = ready (no sweep), 1 = full cooldown remaining.
 */
export function computeCooldownSweepRatio(remainingSec: number, maxCooldownSec: number): number {
  if (!Number.isFinite(remainingSec) || !Number.isFinite(maxCooldownSec)) return 0;
  if (remainingSec <= 0.05 || maxCooldownSec <= 0.01) return 0;
  return Math.max(0, Math.min(1, remainingSec / maxCooldownSec));
}

export interface ActionSlotTooltipData {
  title: string;
  keycap: string;
  inputHint: string;
  castMode: AbilityCastMode;
  castModeBadge: 'INSTANT' | 'HOLD TO AIM';
  castModeHint: string;
  cooldownText: string;
  rangeText: string;
  summary: string;
  details: string;
  lockedReason: string | null;
}

export interface ActionSlotViewModel {
  socket: ActionSocket;
  slot: ActionSlot;
  dataKey: ActionSlot;
  keycap: string;
  empty: boolean;
  locked: boolean;
  ready: boolean;
  cooldownRemaining: number;
  maxCooldown: number;
  cooldownSweepRatio: number;
  cooldownSweepPct: number;
  effectiveCastMode: AbilityCastMode | null;
  castModeShortBadge: 'INSTANT' | 'AIM' | '';
  isAiming: boolean;
  isHovered: boolean;
  isBuffered: boolean;
  tooltip: ActionSlotTooltipData | null;
}

export function buildActionSlotTooltip(
  socket: ActionSocket,
  effectiveCastMode: AbilityCastMode,
  locked: boolean,
  ultUnlockLevel: number,
  inputHintOverrides?: ActionSlotKeycapOverrides
): ActionSlotTooltipData | null {
  const ab = socket.ability;
  if (!ab) return null;

  const isIndicator = effectiveCastMode === 'indicator';
  const rangeText =
    ab.telegraphShape === 'self_ring'
      ? `${ab.radius.toFixed(1)}m self aura`
      : ab.range > 0
        ? `${ab.range.toFixed(1)}m range`
        : `${ab.radius.toFixed(1)}m radius`;

  return {
    title: ab.name,
    keycap: socket.keycap,
    inputHint: slotInputHint(socket.slot, inputHintOverrides),
    castMode: effectiveCastMode,
    castModeBadge: isIndicator ? 'HOLD TO AIM' : 'INSTANT',
    castModeHint: isIndicator
      ? 'Hold to aim · Release to cast · Esc / other mouse btn cancels'
      : 'Casts immediately on press',
    cooldownText: `${ab.cooldown.toFixed(ab.cooldown < 2 ? 2 : 1)}s CD`,
    rangeText,
    summary: ab.shortSummary || ab.description,
    details: ab.tooltipDetails || ab.description,
    lockedReason: locked ? `Ultimate unlocks at Lv.${ultUnlockLevel}` : null,
  };
}

/**
 * Builds complete pure view-models for all 5 HUD action-bar slots including
 * cooldown sweep ratios, effective Hybrid cast mode badges, and rich tooltip copy.
 */
export function buildActionSlotViewModels(opts: {
  abilities: AbilityMap;
  cooldowns: Partial<Record<ActionSlot, number>>;
  level: number;
  ultUnlockLevel: number;
  castModePreference: CastModePreference;
  aimingSlot?: ActionSlot | null;
  hoveredSlot?: ActionSlot | null;
  bufferedSlot?: ActionSlot | null;
  keycapOverrides?: ActionSlotKeycapOverrides;
  inputHintOverrides?: ActionSlotKeycapOverrides;
}): ActionSlotViewModel[] {
  const {
    abilities,
    cooldowns,
    level,
    ultUnlockLevel,
    castModePreference,
    aimingSlot = null,
    hoveredSlot = null,
    bufferedSlot = null,
    keycapOverrides,
    inputHintOverrides,
  } = opts;

  return buildActionSockets(abilities, keycapOverrides).map((socket) => {
    const ab = socket.ability;
    const dataKey = (socket.cooldownKey ?? socket.slot) as ActionSlot;
    if (!ab) {
      return {
        socket,
        slot: socket.slot,
        dataKey,
        keycap: socket.keycap,
        empty: true,
        locked: false,
        ready: false,
        cooldownRemaining: 0,
        maxCooldown: 0,
        cooldownSweepRatio: 0,
        cooldownSweepPct: 0,
        effectiveCastMode: null,
        castModeShortBadge: '',
        isAiming: false,
        isHovered: false,
        isBuffered: false,
        tooltip: null,
      };
    }

    const locked = socket.slot === 'r' && level < ultUnlockLevel;
    const cd = socketCooldown(socket, cooldowns);
    const maxCd = Math.max(0, ab.cooldown);
    const sweepRatio = locked ? 0 : computeCooldownSweepRatio(cd, maxCd);
    const effectiveCastMode: AbilityCastMode =
      socket.slot === 'lmb'
        ? 'instant'
        : resolveEffectiveCastMode(ab, castModePreference);

    return {
      socket,
      slot: socket.slot,
      dataKey,
      keycap: socket.keycap,
      empty: false,
      locked,
      ready: !locked && cd <= 0.05,
      cooldownRemaining: cd,
      maxCooldown: maxCd,
      cooldownSweepRatio: sweepRatio,
      cooldownSweepPct: Math.round(sweepRatio * 100),
      effectiveCastMode,
      castModeShortBadge:
        socket.slot === 'lmb'
          ? ''
          : effectiveCastMode === 'indicator'
            ? 'AIM'
            : 'INSTANT',
      isAiming: aimingSlot === socket.slot,
      isHovered: hoveredSlot === socket.slot,
      isBuffered: bufferedSlot === socket.slot,
      tooltip: buildActionSlotTooltip(
        socket,
        effectiveCastMode,
        locked,
        ultUnlockLevel,
        inputHintOverrides
      ),
    };
  });
}
