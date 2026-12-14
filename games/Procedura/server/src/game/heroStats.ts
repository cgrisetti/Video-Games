/**
 * Hero stat math: max HP, attack damage, move speed and level-up healing.
 * Extracted verbatim from GameRoom.recalculatePlayerStats / grantXp in Wave 4 Phase 0 (seam S1)
 * so Track B can retune hero math without editing GameRoom.ts. Owned by Track B.
 */
import type { PlayerState } from '../../../shared/protocol.js';
import type { HeroMetadata } from '../../../shared/heroData.js';
import { LEVEL_SCALING_CONFIG } from '../../../shared/balanceConfig.js';
import { skillMod } from '../../../shared/skillTrees.js';

/** Move speed added per Fountain Shop speed tier */
export const SPEED_UPGRADE_PER_TIER = 0.7;

/** Room move speed a hero spawns with, before upgrades or skills. */
export function computeInitialMoveSpeed(meta: HeroMetadata): number {
  // Hero speed is never tied to tile size (C-04): the roster value is the room value.
  return Number(meta.moveSpeed.toFixed(2));
}

/**
 * Recomputes maxHp, attackDamage and moveSpeed in place from hero metadata, level, upgrades and skills.
 * With `healBonus`, current HP rises by however much max HP grew.
 */
export function applyHeroStats(state: PlayerState, meta: HeroMetadata, healBonus = false): void {
  const levelBonusHp = (state.level - 1) * LEVEL_SCALING_CONFIG.hpPerLevel;
  const upgradeHp = state.upgrades.maxHpTier * 32;
  const skillHp = skillMod(state, 'maxHpFlat');
  const oldMax = state.maxHp;
  state.maxHp = Math.round(
    (meta.maxHp + levelBonusHp + upgradeHp + skillHp) * (1 + skillMod(state, 'maxHpPct'))
  );
  state.hp = Math.min(state.hp, state.maxHp);

  if (healBonus) {
    state.hp = Math.min(state.maxHp, state.hp + Math.max(0, state.maxHp - oldMax));
  }

  const levelBaseDamage = meta.baseDamage + (state.level - 1) * LEVEL_SCALING_CONFIG.damagePerLevel;
  const upgradeMult =
    (1 + state.upgrades.damageTier * 0.18) * (1 + skillMod(state, 'damagePct'));
  state.attackDamage = Math.round(levelBaseDamage * upgradeMult);

  state.moveSpeed = Number(
    (
      (meta.moveSpeed + state.upgrades.speedTier * SPEED_UPGRADE_PER_TIER) *
      (1 + skillMod(state, 'speedPct'))
    ).toFixed(2)
  );
}

/**
 * Level-ups no longer heal (CR section 2: no 30% instant heal). Current HP still rises by the max-HP gain through
 * applyHeroStats(..., true), so missing HP stays constant. Kept as a no-op because GameRoom calls it.
 */
export function applyLevelUpHeal(_state: PlayerState): void {
  // intentionally empty
}
