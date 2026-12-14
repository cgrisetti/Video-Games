import type {
  DeckThemeId,
  EnemyEliteAffix,
  EnemyState,
  EnemyType,
} from '../protocol.js';

/**
 * Regular (non-boss) enemy types that receive per-deck realm names, subtle PBR
 * tint/emissive accents, and lightweight accent tags.
 * Never alters EnemyType gameplay stats, hitboxes, or server combat contracts.
 */
export type RegularEnemyType =
  | 'goblin'
  | 'goblin_archer'
  | 'skeleton'
  | 'skeleton_archer'
  | 'cultist'
  | 'orc';

export const REGULAR_ENEMY_TYPES: readonly RegularEnemyType[] = [
  'goblin',
  'goblin_archer',
  'skeleton',
  'skeleton_archer',
  'cultist',
  'orc',
] as const;

export interface EnemyVariantSpec {
  readonly deckId: DeckThemeId;
  readonly enemyType: RegularEnemyType;
  readonly displayName: string;
  /** Subtle PBR albedo tint color (0xRRGGBB) blended gently into base materials. */
  readonly tintColor: number;
  /** Blend factor [0..1] for tintColor (kept subtle to preserve silhouette & readability). */
  readonly tintStrength: number;
  /** Subtle PBR emissive accent color (0xRRGGBB). */
  readonly emissiveColor: number;
  /** Emissive intensity (kept low for painterly PBR, no neon blowout). */
  readonly emissiveIntensity: number;
  /** Lightweight accent tag & color used for realm flavor metadata/badges. */
  readonly accentTag: string;
  readonly accentColor: number;
  /** Optional custom deck-specific `.glb` model path overriding the base enemy mesh. */
  readonly customModelUrl?: string;
}

export const DECK_ENEMY_VARIANTS: Record<
  DeckThemeId,
  Record<RegularEnemyType, EnemyVariantSpec>
> = {
  emerald_weald: {
    goblin: {
      deckId: 'emerald_weald',
      enemyType: 'goblin',
      displayName: 'Briar Goblin',
      tintColor: 0x4d7c3f,
      tintStrength: 0.22,
      emissiveColor: 0x2f5e2e,
      emissiveIntensity: 0.08,
      accentTag: 'briar',
      accentColor: 0x4ade80,
    },
    goblin_archer: {
      deckId: 'emerald_weald',
      enemyType: 'goblin_archer',
      displayName: 'Thorn-Bow Goblin',
      tintColor: 0x658f41,
      tintStrength: 0.22,
      emissiveColor: 0x4d7c0f,
      emissiveIntensity: 0.08,
      accentTag: 'thorn',
      accentColor: 0x84cc16,
    },
    skeleton: {
      deckId: 'emerald_weald',
      enemyType: 'skeleton',
      displayName: 'Moss-Bone Skeleton',
      tintColor: 0x9aa88c,
      tintStrength: 0.24,
      emissiveColor: 0x365314,
      emissiveIntensity: 0.09,
      accentTag: 'moss',
      accentColor: 0x86efac,
    },
    skeleton_archer: {
      deckId: 'emerald_weald',
      enemyType: 'skeleton_archer',
      displayName: 'Hollow-Bough Archer',
      tintColor: 0x8fa382,
      tintStrength: 0.24,
      emissiveColor: 0x15803d,
      emissiveIntensity: 0.1,
      accentTag: 'bough',
      accentColor: 0x6ee7b7,
    },
    cultist: {
      deckId: 'emerald_weald',
      enemyType: 'cultist',
      displayName: 'Bramble Cultist',
      tintColor: 0x3f6248,
      tintStrength: 0.26,
      emissiveColor: 0x65a30d,
      emissiveIntensity: 0.14,
      accentTag: 'bramble',
      accentColor: 0xa3e635,
      customModelUrl: '/models/enemies/fernwood_alchemist.glb',
    },
    orc: {
      deckId: 'emerald_weald',
      enemyType: 'orc',
      displayName: 'Briarwood Orc',
      tintColor: 0x4f6f3b,
      tintStrength: 0.24,
      emissiveColor: 0x3f6212,
      emissiveIntensity: 0.09,
      accentTag: 'briar_brute',
      accentColor: 0x4ade80,
      customModelUrl: '/models/enemies/mosswood_bulwark.glb',
    },
  },
  ironpeak_delve: {
    goblin: {
      deckId: 'ironpeak_delve',
      enemyType: 'goblin',
      displayName: 'Magma-Imp',
      tintColor: 0xb44c28,
      tintStrength: 0.34,
      emissiveColor: 0xf97316,
      emissiveIntensity: 0.2,
      accentTag: 'magma',
      accentColor: 0xf97316,
    },
    goblin_archer: {
      deckId: 'ironpeak_delve',
      enemyType: 'goblin_archer',
      displayName: 'Cinder-Archer',
      tintColor: 0x9a492e,
      tintStrength: 0.32,
      emissiveColor: 0xea580c,
      emissiveIntensity: 0.18,
      accentTag: 'cinder',
      accentColor: 0xfb923c,
    },
    skeleton: {
      deckId: 'ironpeak_delve',
      enemyType: 'skeleton',
      displayName: 'Slag-Skeleton',
      tintColor: 0x6b5c58,
      tintStrength: 0.36,
      emissiveColor: 0xd97706,
      emissiveIntensity: 0.18,
      accentTag: 'slag',
      accentColor: 0xf59e0b,
    },
    skeleton_archer: {
      deckId: 'ironpeak_delve',
      enemyType: 'skeleton_archer',
      displayName: 'Ashen-Bolt Skeleton',
      tintColor: 0x73635d,
      tintStrength: 0.34,
      emissiveColor: 0xf59e0b,
      emissiveIntensity: 0.18,
      accentTag: 'ash',
      accentColor: 0xfbbf24,
    },
    cultist: {
      deckId: 'ironpeak_delve',
      enemyType: 'cultist',
      displayName: 'Forge-Cultist',
      tintColor: 0x7c2d12,
      tintStrength: 0.36,
      emissiveColor: 0xff5a1f,
      emissiveIntensity: 0.22,
      accentTag: 'forge',
      accentColor: 0xf97316,
    },
    orc: {
      deckId: 'ironpeak_delve',
      enemyType: 'orc',
      displayName: 'Forgesmith-Orc',
      tintColor: 0x78432c,
      tintStrength: 0.32,
      emissiveColor: 0xea580c,
      emissiveIntensity: 0.16,
      accentTag: 'forgesmith',
      accentColor: 0xfbbf24,
    },
  },
  frostpeak_spire: {
    goblin: {
      deckId: 'frostpeak_spire',
      enemyType: 'goblin',
      displayName: 'Frost-Goblin',
      tintColor: 0x5b8fb9,
      tintStrength: 0.32,
      emissiveColor: 0x38bdf8,
      emissiveIntensity: 0.16,
      accentTag: 'frost',
      accentColor: 0x38bdf8,
    },
    goblin_archer: {
      deckId: 'frostpeak_spire',
      enemyType: 'goblin_archer',
      displayName: 'Rime-Archer',
      tintColor: 0x6c9cc4,
      tintStrength: 0.32,
      emissiveColor: 0x67e8f9,
      emissiveIntensity: 0.16,
      accentTag: 'rime',
      accentColor: 0x7dd3fc,
    },
    skeleton: {
      deckId: 'frostpeak_spire',
      enemyType: 'skeleton',
      displayName: 'Ice-Draugr',
      tintColor: 0x93c5fd,
      tintStrength: 0.36,
      emissiveColor: 0x0284c7,
      emissiveIntensity: 0.2,
      accentTag: 'draugr',
      accentColor: 0x67e8f9,
    },
    skeleton_archer: {
      deckId: 'frostpeak_spire',
      enemyType: 'skeleton_archer',
      displayName: 'Rime-Draugr Archer',
      tintColor: 0xa5d8ff,
      tintStrength: 0.34,
      emissiveColor: 0x38bdf8,
      emissiveIntensity: 0.19,
      accentTag: 'rime_draugr',
      accentColor: 0xbae6fd,
    },
    cultist: {
      deckId: 'frostpeak_spire',
      enemyType: 'cultist',
      displayName: 'Glacial-Cultist',
      tintColor: 0x1e4e79,
      tintStrength: 0.36,
      emissiveColor: 0x22d3ee,
      emissiveIntensity: 0.22,
      accentTag: 'glacial',
      accentColor: 0x38bdf8,
    },
    orc: {
      deckId: 'frostpeak_spire',
      enemyType: 'orc',
      displayName: 'Frost-Stalker-Orc',
      tintColor: 0x527a9c,
      tintStrength: 0.32,
      emissiveColor: 0x0ea5e9,
      emissiveIntensity: 0.16,
      accentTag: 'frost_stalker',
      accentColor: 0x7dd3fc,
    },
  },
  sunken_empire: {
    goblin: {
      deckId: 'sunken_empire',
      enemyType: 'goblin',
      displayName: 'Barnacle-Imp',
      tintColor: 0x3d8b80,
      tintStrength: 0.32,
      emissiveColor: 0x2dd4bf,
      emissiveIntensity: 0.15,
      accentTag: 'barnacle',
      accentColor: 0x2dd4bf,
    },
    goblin_archer: {
      deckId: 'sunken_empire',
      enemyType: 'goblin_archer',
      displayName: 'Harpoon-Goblin',
      tintColor: 0x4f9486,
      tintStrength: 0.3,
      emissiveColor: 0x14b8a6,
      emissiveIntensity: 0.14,
      accentTag: 'harpoon',
      accentColor: 0x5eead4,
    },
    skeleton: {
      deckId: 'sunken_empire',
      enemyType: 'skeleton',
      displayName: 'Drowned-Marine',
      tintColor: 0x6ea69c,
      tintStrength: 0.36,
      emissiveColor: 0x0d9488,
      emissiveIntensity: 0.17,
      accentTag: 'drowned',
      accentColor: 0x2dd4bf,
    },
    skeleton_archer: {
      deckId: 'sunken_empire',
      enemyType: 'skeleton_archer',
      displayName: 'Tide-Bone Marksman',
      tintColor: 0x7db3a7,
      tintStrength: 0.34,
      emissiveColor: 0x2dd4bf,
      emissiveIntensity: 0.16,
      accentTag: 'tide_bone',
      accentColor: 0x99f6e4,
    },
    cultist: {
      deckId: 'sunken_empire',
      enemyType: 'cultist',
      displayName: 'Coral-Cultist',
      tintColor: 0xb8584d,
      tintStrength: 0.34,
      emissiveColor: 0x2dd4bf,
      emissiveIntensity: 0.2,
      accentTag: 'coral',
      accentColor: 0xfacc15,
      customModelUrl: '/models/enemies/skullcap_siren.glb',
    },
    orc: {
      deckId: 'sunken_empire',
      enemyType: 'orc',
      displayName: 'Brine-Brute',
      tintColor: 0x3b7670,
      tintStrength: 0.32,
      emissiveColor: 0x14b8a6,
      emissiveIntensity: 0.15,
      accentTag: 'brine',
      accentColor: 0x5eead4,
    },
  },
};

export function isRegularEnemyType(kind: EnemyType): kind is RegularEnemyType {
  return (
    kind === 'goblin' ||
    kind === 'goblin_archer' ||
    kind === 'skeleton' ||
    kind === 'skeleton_archer' ||
    kind === 'cultist' ||
    kind === 'orc'
  );
}

/**
 * Resolves the realm-specific visual & name variant for a regular enemy or orc.
 * Returns null for miniboss_ogre and world_boss so their dedicated boss identities remain intact.
 */
export function getEnemyVariant(
  deckId: DeckThemeId | null | undefined,
  kind: EnemyType
): EnemyVariantSpec | null {
  if (!isRegularEnemyType(kind)) return null;
  const resolvedDeck: DeckThemeId =
    deckId && deckId in DECK_ENEMY_VARIANTS ? deckId : 'emerald_weald';
  return DECK_ENEMY_VARIANTS[resolvedDeck][kind];
}

export function getEnemyDisplayName(
  deckId: DeckThemeId | null | undefined,
  kind: EnemyType,
  baseName?: string
): string {
  const variant = getEnemyVariant(deckId, kind);
  if (variant) return variant.displayName;
  return baseName ?? kind;
}

export interface EnemyAffixVisualSpec {
  readonly affix: EnemyEliteAffix;
  readonly label: string;
  readonly tintColor: number;
  readonly tintStrength: number;
  readonly emissiveColor: number;
  readonly emissiveIntensity: number;
  readonly accentColor: number;
}

/**
 * Painterly PBR tint/emissive/accent values for elite & champion affixes.
 * Zero cel-outline fields (per STYLE_AND_FEEL.md §1).
 */
export const AFFIX_VISUAL_SPECS: Record<EnemyEliteAffix, EnemyAffixVisualSpec> = {
  briar_thorns: {
    affix: 'briar_thorns',
    label: 'Briar-Thorned',
    tintColor: 0x3f7a44,
    tintStrength: 0.28,
    emissiveColor: 0x4d7c0f,
    emissiveIntensity: 0.14,
    accentColor: 0x4ade80,
  },
  cinder_bound: {
    affix: 'cinder_bound',
    label: 'Cinder-Bound',
    tintColor: 0xb84722,
    tintStrength: 0.32,
    emissiveColor: 0xf97316,
    emissiveIntensity: 0.22,
    accentColor: 0xfb923c,
  },
  rime_plated: {
    affix: 'rime_plated',
    label: 'Rime-Plated',
    tintColor: 0x6ea8d6,
    tintStrength: 0.34,
    emissiveColor: 0x38bdf8,
    emissiveIntensity: 0.2,
    accentColor: 0x7dd3fc,
  },
  gilded: {
    affix: 'gilded',
    label: 'Gilded',
    tintColor: 0xd4a63a,
    tintStrength: 0.34,
    emissiveColor: 0xfacc15,
    emissiveIntensity: 0.2,
    accentColor: 0xfde047,
  },
};

export interface ChampionVisualSpec {
  readonly deckId: DeckThemeId;
  readonly displayName: string;
  readonly tintColor: number;
  readonly tintStrength: number;
  readonly emissiveColor: number;
  readonly emissiveIntensity: number;
  readonly accentTag: string;
  readonly accentColor: number;
  /** Optional custom deck-specific `.glb` model path overriding the base champion mesh. */
  readonly customModelUrl?: string;
}

export const DECK_CHAMPION_VISUALS: Record<DeckThemeId, ChampionVisualSpec> = {
  emerald_weald: {
    deckId: 'emerald_weald',
    displayName: 'Briarwood Toll-Ogre',
    tintColor: 0x3f6e34,
    tintStrength: 0.26,
    emissiveColor: 0x4d7c0f,
    emissiveIntensity: 0.12,
    accentTag: 'weald_champion',
    accentColor: 0x4ade80,
    customModelUrl: '/models/enemies/mosswood_bulwark.glb',
  },
  ironpeak_delve: {
    deckId: 'ironpeak_delve',
    displayName: 'Ironpeak Forgesmith',
    tintColor: 0x8f3a1e,
    tintStrength: 0.34,
    emissiveColor: 0xf97316,
    emissiveIntensity: 0.2,
    accentTag: 'ironpeak_champion',
    accentColor: 0xf97316,
  },
  frostpeak_spire: {
    deckId: 'frostpeak_spire',
    displayName: 'Rime-Jarl',
    tintColor: 0x6ba2cc,
    tintStrength: 0.34,
    emissiveColor: 0x38bdf8,
    emissiveIntensity: 0.18,
    accentTag: 'frostpeak_champion',
    accentColor: 0x38bdf8,
  },
  sunken_empire: {
    deckId: 'sunken_empire',
    displayName: 'Gilded Brine-Warden',
    tintColor: 0x3b8078,
    tintStrength: 0.32,
    emissiveColor: 0xfacc15,
    emissiveIntensity: 0.18,
    accentTag: 'sunken_champion',
    accentColor: 0x2dd4bf,
  },
};

function resolveStrictVariantDeckId(
  deckId: DeckThemeId | null | undefined
): DeckThemeId {
  if (
    typeof deckId === 'string' &&
    Object.prototype.hasOwnProperty.call(DECK_CHAMPION_VISUALS, deckId)
  ) {
    return deckId;
  }
  const msg = `Unknown deck "${String(deckId)}" in enemyVariants`;
  if (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production') {
    throw new Error(`[DECK_FALLBACK] ${msg}`);
  }
  console.error('[DECK_FALLBACK]', msg, '- falling back to emerald_weald');
  return 'emerald_weald';
}

/**
 * Resolves painterly PBR tint & emissive visual spec for a tile champion or mini-boss,
 * blending affix accent when `affix` is provided. Throws `[DECK_FALLBACK]` in non-prod
 * on unknown `deckId`.
 */
export function getChampionVisualSpec(
  deckId: DeckThemeId | null | undefined,
  variantName?: string | null,
  affix?: EnemyEliteAffix | null
): ChampionVisualSpec {
  const resolvedDeck = resolveStrictVariantDeckId(deckId);
  const base = DECK_CHAMPION_VISUALS[resolvedDeck];
  const affixSpec = affix ? AFFIX_VISUAL_SPECS[affix] : undefined;
  return {
    ...base,
    displayName: variantName && variantName.trim().length > 0 ? variantName : base.displayName,
    ...(affixSpec
      ? {
          tintColor: affixSpec.tintColor,
          tintStrength: affixSpec.tintStrength,
          emissiveColor: affixSpec.emissiveColor,
          emissiveIntensity: affixSpec.emissiveIntensity,
          accentColor: affixSpec.accentColor,
        }
      : {}),
  };
}

/**
 * Resolves the realm-accurate display name for any spawned encounter entity
 * (variant name override -> tile champion / mini-boss -> regular deck variant -> base name).
 * Throws `[DECK_FALLBACK]` in non-prod on unknown `deckId`.
 */
export function getEncounterDisplayName(
  deckId: DeckThemeId | null | undefined,
  enemy: Pick<
    EnemyState,
    'kind' | 'name' | 'variantName' | 'isTileChampion' | 'affix'
  >
): string {
  const resolvedDeck = resolveStrictVariantDeckId(deckId);
  if (enemy.variantName && enemy.variantName.trim().length > 0) {
    return enemy.variantName;
  }
  if (enemy.isTileChampion || enemy.kind === 'miniboss_ogre') {
    return DECK_CHAMPION_VISUALS[resolvedDeck].displayName;
  }
  if (isRegularEnemyType(enemy.kind)) {
    return DECK_ENEMY_VARIANTS[resolvedDeck][enemy.kind].displayName;
  }
  return enemy.name || enemy.kind;
}
