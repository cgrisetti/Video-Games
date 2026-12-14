/** Pure helpers for the PvP gold-pile claim window (Q5). No three.js, no DOM. */
import type { LootState, TeamId } from '../../../shared/protocol';

export const CLAIM_RING_COLOR: Record<TeamId, number> = {
  crimson: 0xd93829,
  cobalt: 0x2b7ce9,
};

/** True while the killer team still has the exclusive claim on the pile. */
export function isClaimActive(
  loot: Pick<LootState, 'claimTeam' | 'claimUntilSec'>,
  clockSec: number | undefined
): boolean {
  if (!loot.claimTeam || typeof loot.claimUntilSec !== 'number') return false;
  if (typeof clockSec !== 'number') return false;
  return clockSec < loot.claimUntilSec;
}

/** Ring colour (0xRRGGBB) while the claim is live, or null once the pile is neutral gold. */
export function claimRingColor(
  loot: Pick<LootState, 'claimTeam' | 'claimUntilSec'>,
  clockSec: number | undefined
): number | null {
  if (!isClaimActive(loot, clockSec) || !loot.claimTeam) return null;
  return CLAIM_RING_COLOR[loot.claimTeam] ?? null;
}
