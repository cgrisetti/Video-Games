import type { AbilityDescriptor } from '../../../shared/heroData';
import type { HeroId } from '../../../shared/protocol';
import {
  SKILL_ROWS,
  SKILL_TREES,
  canUnlockSkillNode,
  getSkillNode,
  type SkillHolder,
  type SkillNodeDef,
  type SkillPathId,
} from '../../../shared/skillTrees';

/**
 * Skill-tree helpers for the HUD (patch 0.5.0). Maps a skill node to the ability slot it changes,
 * for the skill-bar pips and the one-click "learn next skill" prompt.
 */
export type AbilityTargetSlot = 'lmb' | 'q' | 'w' | 'e' | 'r' | 'passive';

export interface SkillSlotInfo {
  slot: AbilityTargetSlot;
  slotLabel: string;
  targetName: string;
  shortBadge: string;
}

/** Which skill-bar slot a node shows on ('stats' and 'passive' nodes sit on the passive). */
export function getSkillNodeSlot(node: SkillNodeDef): AbilityTargetSlot {
  if (node.ability === 'stats' || node.ability === 'passive') return 'passive';
  return node.ability;
}

export function getSkillSlotInfo(
  heroId: HeroId,
  node: SkillNodeDef,
  abilities: {
    lmb: Pick<AbilityDescriptor, 'name' | 'displayKey'>;
    q: Pick<AbilityDescriptor, 'name' | 'displayKey'>;
    w?: Pick<AbilityDescriptor, 'name' | 'displayKey'>;
    e?: Pick<AbilityDescriptor, 'name' | 'displayKey'>;
    r: Pick<AbilityDescriptor, 'name' | 'displayKey'>;
  },
  passiveName: string
): SkillSlotInfo {
  const slot = getSkillNodeSlot(node);
  if (slot === 'passive') {
    return {
      slot,
      slotLabel: node.ability === 'stats' ? 'STATS' : 'PASSIVE',
      targetName: node.ability === 'stats' ? 'Hero' : heroId === 'garrik' ? 'Resilience' : passiveName,
      shortBadge: node.short,
    };
  }
  const ab = abilities[slot] ?? abilities.w ?? abilities.e;
  if (!ab) return { slot, slotLabel: slot.toUpperCase(), targetName: 'Ability', shortBadge: node.short };
  return { slot, slotLabel: ab.displayKey, targetName: ab.name, shortBadge: node.short };
}

/** Badge text for an owned node id (skill-bar pips). */
export function getSkillBadge(nodeId: string): { slot: AbilityTargetSlot; badge: string } | null {
  const node = getSkillNode(nodeId);
  if (!node) return null;
  return { slot: getSkillNodeSlot(node), badge: node.short };
}

/** First node the hero can learn right now on one path (row order), or null. */
export function nextLearnableOnPath(h: SkillHolder, pathId: SkillPathId): SkillNodeDef | null {
  const p = SKILL_TREES[h.heroClass].paths.find((x) => x.id === pathId);
  if (!p) return null;
  return p.nodes.find((n) => canUnlockSkillNode(h, n.id).ok) ?? null;
}

/** Level the next row of a path opens at (for "next keystone at Lv X" hints). */
export function nextRowLevel(h: SkillHolder, pathId: SkillPathId): number | null {
  const p = SKILL_TREES[h.heroClass].paths.find((x) => x.id === pathId);
  if (!p) return null;
  const next = p.nodes.find((n) => !h.skillNodes.includes(n.id));
  return next ? SKILL_ROWS[next.row].minLevel : null;
}
