import type {
  DeckThemeId,
  EnemyEliteAffix,
  EnemyType,
  PokerCardRole,
  SpawnerType,
} from '../protocol.js';

/**
 * Pure data-driven per-deck enemy rosters, tile champion/mini-boss overrides,
 * and deck combat modifier specifications.
 *
 * Extensible for future Meshy EnemyTypes (`shaman`, `shield_bearer`, `stalker`, `warden`)
 * via `FutureEnemyRoleTag` + `resolvePackEnemyKind` without rewriting `GameRoom.ts`.
 */

export type PackRole = 'melee' | 'bruiser' | 'ranged' | 'ranged2' | 'caster' | 'elite';

export type FutureEnemyRoleTag = 'shaman' | 'shield_bearer' | 'stalker' | 'warden';

export const FUTURE_ENEMY_TYPE_FALLBACKS: Record<FutureEnemyRoleTag, EnemyType> = {
  shaman: 'cultist',
  shield_bearer: 'skeleton',
  stalker: 'goblin',
  warden: 'orc',
};

export interface DeckPackSlotSpec {
  readonly enemyType: EnemyType;
  readonly futureRoleTag?: FutureEnemyRoleTag;
}

export interface DeckSpawnerRosterSpec {
  readonly spawnerVariantName: string;
  readonly pack: Record<PackRole, DeckPackSlotSpec>;
}

export interface TileEncounterOverride {
  readonly championName: string;
  readonly baseKind: EnemyType;
  readonly affix: EnemyEliteAffix;
  readonly scaleMult: number;
  readonly hpMult: number;
  readonly dmgMult: number;
  readonly futureRoleTag?: FutureEnemyRoleTag;
  readonly subtitle?: string;
}

export interface DeckEncounterRegistry {
  readonly defaultChampion: TileEncounterOverride;
  readonly byPokerRole: Record<PokerCardRole, TileEncounterOverride>;
  readonly byCardArchetypeId: Readonly<Record<string, TileEncounterOverride>>;
}

export interface DeckOnHitEffectSpec {
  readonly kind: 'burn' | 'chill' | 'briar_snare' | 'gilded_tithe';
  readonly durationSec: number;
  readonly dpsOrPct: number;
  readonly eliteOnly: boolean;
}

export interface DeckHexEffectSpec {
  readonly kind: 'cinder_hex' | 'frost_hex' | 'briar_hex' | 'gilded_hex';
  readonly radiusBonus: number;
  readonly statusKind: 'burning' | 'chilled' | 'slowed';
  readonly statusSec: number;
}

export interface DeckCombatModifierSpec {
  readonly deckId: DeckThemeId;
  readonly defaultAffix: EnemyEliteAffix;
  readonly onHitEffect: DeckOnHitEffectSpec;
  readonly hexEffect: DeckHexEffectSpec;
  readonly firePotMinTier: 1 | 2 | 3;
}

export interface AffixCombatTuning {
  readonly affix: EnemyEliteAffix;
  readonly hpMult: number;
  readonly dmgMult: number;
  readonly thornsReflectPct: number;
  readonly bonusGold: number;
}

export const AFFIX_COMBAT_TUNING: Record<EnemyEliteAffix, AffixCombatTuning> = {
  briar_thorns: {
    affix: 'briar_thorns',
    hpMult: 1.08,
    dmgMult: 1.0,
    thornsReflectPct: 0.12,
    bonusGold: 10,
  },
  cinder_bound: {
    affix: 'cinder_bound',
    hpMult: 1.05,
    dmgMult: 1.12,
    thornsReflectPct: 0,
    bonusGold: 12,
  },
  rime_plated: {
    affix: 'rime_plated',
    hpMult: 1.16,
    dmgMult: 1.04,
    thornsReflectPct: 0,
    bonusGold: 12,
  },
  gilded: {
    affix: 'gilded',
    hpMult: 1.1,
    dmgMult: 1.08,
    thornsReflectPct: 0,
    bonusGold: 22,
  },
};

export const DECK_SPAWNER_ROSTERS: Record<
  DeckThemeId,
  Record<SpawnerType, DeckSpawnerRosterSpec>
> = {
  emerald_weald: {
    goblin_camp: {
      spawnerVariantName: 'Briar War-Camp',
      pack: {
        melee: { enemyType: 'goblin' },
        bruiser: { enemyType: 'orc' },
        ranged: { enemyType: 'goblin_archer' },
        ranged2: { enemyType: 'skeleton_archer' },
        caster: { enemyType: 'cultist', futureRoleTag: 'shaman' },
        elite: { enemyType: 'orc', futureRoleTag: 'warden' },
      },
    },
    crypt_mound: {
      spawnerVariantName: 'Moss-Bone Barrow',
      pack: {
        melee: { enemyType: 'skeleton' },
        bruiser: { enemyType: 'skeleton', futureRoleTag: 'shield_bearer' },
        ranged: { enemyType: 'skeleton_archer' },
        ranged2: { enemyType: 'goblin_archer' },
        caster: { enemyType: 'cultist', futureRoleTag: 'shaman' },
        elite: { enemyType: 'orc' },
      },
    },
    cult_portal: {
      spawnerVariantName: 'Bramble Thorn-Rift',
      pack: {
        melee: { enemyType: 'goblin', futureRoleTag: 'stalker' },
        bruiser: { enemyType: 'skeleton' },
        ranged: { enemyType: 'cultist' },
        ranged2: { enemyType: 'goblin_archer' },
        caster: { enemyType: 'cultist', futureRoleTag: 'shaman' },
        elite: { enemyType: 'orc', futureRoleTag: 'warden' },
      },
    },
  },
  ironpeak_delve: {
    goblin_camp: {
      spawnerVariantName: 'Magma-Imp Warren',
      pack: {
        melee: { enemyType: 'goblin' },
        bruiser: { enemyType: 'orc' },
        ranged: { enemyType: 'goblin_archer' },
        ranged2: { enemyType: 'skeleton_archer' },
        caster: { enemyType: 'cultist' },
        elite: { enemyType: 'orc', futureRoleTag: 'warden' },
      },
    },
    crypt_mound: {
      spawnerVariantName: 'Slag-Bone Ossuary',
      pack: {
        melee: { enemyType: 'skeleton' },
        bruiser: { enemyType: 'orc', futureRoleTag: 'shield_bearer' },
        ranged: { enemyType: 'skeleton_archer' },
        ranged2: { enemyType: 'goblin_archer' },
        caster: { enemyType: 'cultist' },
        elite: { enemyType: 'orc' },
      },
    },
    cult_portal: {
      spawnerVariantName: 'Cinder-Forge Rift',
      pack: {
        melee: { enemyType: 'cultist' },
        bruiser: { enemyType: 'skeleton' },
        ranged: { enemyType: 'goblin_archer' },
        ranged2: { enemyType: 'skeleton_archer' },
        caster: { enemyType: 'cultist', futureRoleTag: 'shaman' },
        elite: { enemyType: 'orc', futureRoleTag: 'warden' },
      },
    },
  },
  frostpeak_spire: {
    goblin_camp: {
      spawnerVariantName: 'Frost-Stalker Roost',
      pack: {
        melee: { enemyType: 'goblin', futureRoleTag: 'stalker' },
        bruiser: { enemyType: 'skeleton' },
        ranged: { enemyType: 'goblin_archer' },
        ranged2: { enemyType: 'skeleton_archer' },
        caster: { enemyType: 'cultist' },
        elite: { enemyType: 'orc' },
      },
    },
    crypt_mound: {
      spawnerVariantName: 'Rime-Draugr Cairn',
      pack: {
        melee: { enemyType: 'skeleton' },
        bruiser: { enemyType: 'skeleton', futureRoleTag: 'shield_bearer' },
        ranged: { enemyType: 'skeleton_archer' },
        ranged2: { enemyType: 'goblin_archer' },
        caster: { enemyType: 'cultist' },
        elite: { enemyType: 'orc' },
      },
    },
    cult_portal: {
      spawnerVariantName: 'Glacial Bore-Rift',
      pack: {
        melee: { enemyType: 'skeleton' },
        bruiser: { enemyType: 'orc', futureRoleTag: 'stalker' },
        ranged: { enemyType: 'goblin_archer' },
        ranged2: { enemyType: 'skeleton_archer' },
        caster: { enemyType: 'cultist', futureRoleTag: 'shaman' },
        elite: { enemyType: 'orc', futureRoleTag: 'warden' },
      },
    },
  },
  sunken_empire: {
    goblin_camp: {
      spawnerVariantName: 'Corsair Tide-Camp',
      pack: {
        melee: { enemyType: 'goblin' },
        bruiser: { enemyType: 'orc' },
        ranged: { enemyType: 'goblin_archer' },
        ranged2: { enemyType: 'skeleton_archer' },
        caster: { enemyType: 'cultist' },
        elite: { enemyType: 'orc', futureRoleTag: 'warden' },
      },
    },
    crypt_mound: {
      spawnerVariantName: 'Drowned-Marine Crypt',
      pack: {
        melee: { enemyType: 'skeleton' },
        bruiser: { enemyType: 'skeleton', futureRoleTag: 'shield_bearer' },
        ranged: { enemyType: 'skeleton_archer' },
        ranged2: { enemyType: 'goblin_archer' },
        caster: { enemyType: 'cultist' },
        elite: { enemyType: 'orc' },
      },
    },
    cult_portal: {
      spawnerVariantName: 'Coral Abyssal Rift',
      pack: {
        melee: { enemyType: 'cultist' },
        bruiser: { enemyType: 'skeleton' },
        ranged: { enemyType: 'goblin_archer' },
        ranged2: { enemyType: 'skeleton_archer' },
        caster: { enemyType: 'cultist', futureRoleTag: 'shaman' },
        elite: { enemyType: 'orc', futureRoleTag: 'warden' },
      },
    },
  },
};

export const DECK_ENCOUNTER_REGISTRIES: Record<DeckThemeId, DeckEncounterRegistry> = {
  emerald_weald: {
    defaultChampion: {
      championName: 'Briarwood Toll-Ogre',
      baseKind: 'miniboss_ogre',
      affix: 'briar_thorns',
      scaleMult: 1.0,
      hpMult: 1.0,
      dmgMult: 1.0,
    },
    byPokerRole: {
      suit_workhorse: {
        championName: 'Weald Elder-Stalker',
        baseKind: 'orc',
        affix: 'briar_thorns',
        scaleMult: 1.05,
        hpMult: 1.05,
        dmgMult: 1.0,
        futureRoleTag: 'stalker',
      },
      face_geometry: {
        championName: 'Briarwood Toll-Ogre',
        baseKind: 'miniboss_ogre',
        affix: 'briar_thorns',
        scaleMult: 1.08,
        hpMult: 1.12,
        dmgMult: 1.06,
      },
      ace_landmark: {
        championName: 'Grove Warden',
        baseKind: 'miniboss_ogre',
        affix: 'briar_thorns',
        scaleMult: 1.15,
        hpMult: 1.2,
        dmgMult: 1.1,
        futureRoleTag: 'warden',
      },
    },
    byCardArchetypeId: {
      emerald_weald_05: {
        championName: 'Thornwall Gate-Captain',
        baseKind: 'orc',
        affix: 'briar_thorns',
        scaleMult: 1.08,
        hpMult: 1.1,
        dmgMult: 1.05,
        futureRoleTag: 'shield_bearer',
      },
      emerald_weald_06: {
        championName: 'Briarwood Toll-Ogre',
        baseKind: 'miniboss_ogre',
        affix: 'briar_thorns',
        scaleMult: 1.1,
        hpMult: 1.14,
        dmgMult: 1.08,
      },
      emerald_weald_07: {
        championName: 'Hollow-Vault Hoarder',
        baseKind: 'miniboss_ogre',
        affix: 'briar_thorns',
        scaleMult: 1.12,
        hpMult: 1.16,
        dmgMult: 1.08,
      },
      emerald_weald_08: {
        championName: 'Bramble Proving Warden',
        baseKind: 'orc',
        affix: 'briar_thorns',
        scaleMult: 1.1,
        hpMult: 1.14,
        dmgMult: 1.08,
        futureRoleTag: 'warden',
      },
      emerald_weald_09: {
        championName: 'Grove Warden',
        baseKind: 'miniboss_ogre',
        affix: 'briar_thorns',
        scaleMult: 1.16,
        hpMult: 1.22,
        dmgMult: 1.1,
        futureRoleTag: 'warden',
      },
      emerald_weald_10: {
        championName: 'Moonwell Stag-Sentinel',
        baseKind: 'orc',
        affix: 'briar_thorns',
        scaleMult: 1.12,
        hpMult: 1.18,
        dmgMult: 1.08,
        futureRoleTag: 'warden',
      },
      emerald_weald_11: {
        championName: 'Zephyr Briar-Stalker',
        baseKind: 'orc',
        affix: 'briar_thorns',
        scaleMult: 1.1,
        hpMult: 1.15,
        dmgMult: 1.12,
        futureRoleTag: 'stalker',
      },
      emerald_weald_12: {
        championName: 'Iron-Barrow Smasher',
        baseKind: 'miniboss_ogre',
        affix: 'cinder_bound',
        scaleMult: 1.15,
        hpMult: 1.2,
        dmgMult: 1.12,
      },
    },
  },
  ironpeak_delve: {
    defaultChampion: {
      championName: 'Ironpeak Forgesmith',
      baseKind: 'miniboss_ogre',
      affix: 'cinder_bound',
      scaleMult: 1.05,
      hpMult: 1.1,
      dmgMult: 1.08,
    },
    byPokerRole: {
      suit_workhorse: {
        championName: 'Slag-Tunnel Foreman',
        baseKind: 'orc',
        affix: 'cinder_bound',
        scaleMult: 1.05,
        hpMult: 1.06,
        dmgMult: 1.06,
      },
      face_geometry: {
        championName: 'Ironpeak Forgesmith',
        baseKind: 'miniboss_ogre',
        affix: 'cinder_bound',
        scaleMult: 1.1,
        hpMult: 1.14,
        dmgMult: 1.1,
      },
      ace_landmark: {
        championName: 'Cinder-Forge Overseer',
        baseKind: 'miniboss_ogre',
        affix: 'cinder_bound',
        scaleMult: 1.16,
        hpMult: 1.22,
        dmgMult: 1.14,
        futureRoleTag: 'warden',
      },
    },
    byCardArchetypeId: {
      ironpeak_delve_05: {
        championName: 'Gatehouse Anvil-Warden',
        baseKind: 'orc',
        affix: 'cinder_bound',
        scaleMult: 1.08,
        hpMult: 1.12,
        dmgMult: 1.08,
        futureRoleTag: 'shield_bearer',
      },
      ironpeak_delve_06: {
        championName: 'Slag-Gorge Crusher',
        baseKind: 'miniboss_ogre',
        affix: 'cinder_bound',
        scaleMult: 1.12,
        hpMult: 1.16,
        dmgMult: 1.1,
      },
      ironpeak_delve_07: {
        championName: 'Ironpeak Forgesmith',
        baseKind: 'miniboss_ogre',
        affix: 'cinder_bound',
        scaleMult: 1.14,
        hpMult: 1.18,
        dmgMult: 1.12,
      },
      ironpeak_delve_08: {
        championName: 'Crucible Pit-Champion',
        baseKind: 'orc',
        affix: 'cinder_bound',
        scaleMult: 1.12,
        hpMult: 1.15,
        dmgMult: 1.1,
        futureRoleTag: 'warden',
      },
      ironpeak_delve_09: {
        championName: 'Cryo-Slag Sentinel',
        baseKind: 'orc',
        affix: 'cinder_bound',
        scaleMult: 1.12,
        hpMult: 1.18,
        dmgMult: 1.1,
        futureRoleTag: 'warden',
      },
      ironpeak_delve_10: {
        championName: 'Cinder-Forge Overseer',
        baseKind: 'miniboss_ogre',
        affix: 'cinder_bound',
        scaleMult: 1.16,
        hpMult: 1.24,
        dmgMult: 1.14,
      },
      ironpeak_delve_11: {
        championName: 'Deep-Shaft Hoist-Brute',
        baseKind: 'miniboss_ogre',
        affix: 'cinder_bound',
        scaleMult: 1.14,
        hpMult: 1.2,
        dmgMult: 1.12,
      },
      ironpeak_delve_12: {
        championName: 'Runic Pyre-Shaman',
        baseKind: 'cultist',
        affix: 'cinder_bound',
        scaleMult: 1.14,
        hpMult: 1.16,
        dmgMult: 1.15,
        futureRoleTag: 'shaman',
      },
    },
  },
  frostpeak_spire: {
    defaultChampion: {
      championName: 'Rime-Jarl',
      baseKind: 'miniboss_ogre',
      affix: 'rime_plated',
      scaleMult: 1.06,
      hpMult: 1.12,
      dmgMult: 1.06,
    },
    byPokerRole: {
      suit_workhorse: {
        championName: 'Hoarfrost Huskarl',
        baseKind: 'orc',
        affix: 'rime_plated',
        scaleMult: 1.05,
        hpMult: 1.08,
        dmgMult: 1.04,
      },
      face_geometry: {
        championName: 'Glacier Executioner',
        baseKind: 'miniboss_ogre',
        affix: 'rime_plated',
        scaleMult: 1.1,
        hpMult: 1.16,
        dmgMult: 1.08,
      },
      ace_landmark: {
        championName: 'Rime-Jarl',
        baseKind: 'miniboss_ogre',
        affix: 'rime_plated',
        scaleMult: 1.16,
        hpMult: 1.24,
        dmgMult: 1.1,
        futureRoleTag: 'warden',
      },
    },
    byCardArchetypeId: {
      frostpeak_spire_05: {
        championName: 'Summit Gale-Huskarl',
        baseKind: 'orc',
        affix: 'rime_plated',
        scaleMult: 1.08,
        hpMult: 1.12,
        dmgMult: 1.06,
        futureRoleTag: 'shield_bearer',
      },
      frostpeak_spire_06: {
        championName: 'Hoarfrost Gorge-Stalker',
        baseKind: 'orc',
        affix: 'rime_plated',
        scaleMult: 1.1,
        hpMult: 1.14,
        dmgMult: 1.1,
        futureRoleTag: 'stalker',
      },
      frostpeak_spire_07: {
        championName: 'Glacier Executioner',
        baseKind: 'miniboss_ogre',
        affix: 'rime_plated',
        scaleMult: 1.14,
        hpMult: 1.2,
        dmgMult: 1.12,
      },
      frostpeak_spire_08: {
        championName: 'Wyrm-Tooth Champion',
        baseKind: 'miniboss_ogre',
        affix: 'rime_plated',
        scaleMult: 1.12,
        hpMult: 1.18,
        dmgMult: 1.1,
        futureRoleTag: 'warden',
      },
      frostpeak_spire_09: {
        championName: 'Hearthfire Frost-Bane',
        baseKind: 'orc',
        affix: 'rime_plated',
        scaleMult: 1.14,
        hpMult: 1.2,
        dmgMult: 1.1,
      },
      frostpeak_spire_10: {
        championName: 'Rampart Rime-Jarl',
        baseKind: 'miniboss_ogre',
        affix: 'rime_plated',
        scaleMult: 1.16,
        hpMult: 1.24,
        dmgMult: 1.12,
      },
      frostpeak_spire_11: {
        championName: 'Gale-Rider Skirmisher',
        baseKind: 'orc',
        affix: 'rime_plated',
        scaleMult: 1.1,
        hpMult: 1.16,
        dmgMult: 1.12,
        futureRoleTag: 'stalker',
      },
      frostpeak_spire_12: {
        championName: 'Rime-Jarl',
        baseKind: 'miniboss_ogre',
        affix: 'rime_plated',
        scaleMult: 1.18,
        hpMult: 1.26,
        dmgMult: 1.12,
        futureRoleTag: 'warden',
      },
    },
  },
  sunken_empire: {
    defaultChampion: {
      championName: 'Gilded Brine-Warden',
      baseKind: 'miniboss_ogre',
      affix: 'gilded',
      scaleMult: 1.06,
      hpMult: 1.1,
      dmgMult: 1.08,
    },
    byPokerRole: {
      suit_workhorse: {
        championName: 'Imperial Tide-Bailiff',
        baseKind: 'orc',
        affix: 'gilded',
        scaleMult: 1.05,
        hpMult: 1.08,
        dmgMult: 1.05,
      },
      face_geometry: {
        championName: 'Abyssal Tax-Bailiff',
        baseKind: 'miniboss_ogre',
        affix: 'gilded',
        scaleMult: 1.1,
        hpMult: 1.14,
        dmgMult: 1.1,
      },
      ace_landmark: {
        championName: 'Gilded Brine-Warden',
        baseKind: 'miniboss_ogre',
        affix: 'gilded',
        scaleMult: 1.16,
        hpMult: 1.22,
        dmgMult: 1.12,
        futureRoleTag: 'warden',
      },
    },
    byCardArchetypeId: {
      sunken_empire_05: {
        championName: 'Mint-Court Coin-Reaver',
        baseKind: 'orc',
        affix: 'gilded',
        scaleMult: 1.08,
        hpMult: 1.12,
        dmgMult: 1.08,
        futureRoleTag: 'shield_bearer',
      },
      sunken_empire_06: {
        championName: 'Aqueduct Tide-Centurion',
        baseKind: 'orc',
        affix: 'gilded',
        scaleMult: 1.1,
        hpMult: 1.14,
        dmgMult: 1.08,
      },
      sunken_empire_07: {
        championName: 'Abyssal Tax-Bailiff',
        baseKind: 'miniboss_ogre',
        affix: 'gilded',
        scaleMult: 1.14,
        hpMult: 1.18,
        dmgMult: 1.1,
      },
      sunken_empire_08: {
        championName: 'Crownfall Arena Reaver',
        baseKind: 'miniboss_ogre',
        affix: 'gilded',
        scaleMult: 1.12,
        hpMult: 1.16,
        dmgMult: 1.1,
        futureRoleTag: 'warden',
      },
      sunken_empire_09: {
        championName: 'Gilded Brine-Warden',
        baseKind: 'miniboss_ogre',
        affix: 'gilded',
        scaleMult: 1.16,
        hpMult: 1.24,
        dmgMult: 1.12,
        futureRoleTag: 'warden',
      },
      sunken_empire_10: {
        championName: 'Breakwater Leviathan-Guard',
        baseKind: 'miniboss_ogre',
        affix: 'gilded',
        scaleMult: 1.15,
        hpMult: 1.22,
        dmgMult: 1.1,
      },
      sunken_empire_11: {
        championName: 'Lantern Drowned-Pilot',
        baseKind: 'orc',
        affix: 'gilded',
        scaleMult: 1.1,
        hpMult: 1.14,
        dmgMult: 1.12,
        futureRoleTag: 'stalker',
      },
      sunken_empire_12: {
        championName: 'Tide-Oracle Hierophant',
        baseKind: 'cultist',
        affix: 'gilded',
        scaleMult: 1.14,
        hpMult: 1.16,
        dmgMult: 1.14,
        futureRoleTag: 'shaman',
      },
    },
  },
};

export const DECK_COMBAT_MODIFIERS: Record<DeckThemeId, DeckCombatModifierSpec> = {
  emerald_weald: {
    deckId: 'emerald_weald',
    defaultAffix: 'briar_thorns',
    onHitEffect: {
      kind: 'briar_snare',
      durationSec: 1.2,
      dpsOrPct: 0.22,
      eliteOnly: true,
    },
    hexEffect: {
      kind: 'briar_hex',
      radiusBonus: 0,
      statusKind: 'slowed',
      statusSec: 1.4,
    },
    firePotMinTier: 3,
  },
  ironpeak_delve: {
    deckId: 'ironpeak_delve',
    defaultAffix: 'cinder_bound',
    onHitEffect: {
      kind: 'burn',
      durationSec: 2.5,
      dpsOrPct: 6,
      eliteOnly: false,
    },
    hexEffect: {
      kind: 'cinder_hex',
      radiusBonus: 0.35,
      statusKind: 'burning',
      statusSec: 2.5,
    },
    firePotMinTier: 2,
  },
  frostpeak_spire: {
    deckId: 'frostpeak_spire',
    defaultAffix: 'rime_plated',
    onHitEffect: {
      kind: 'chill',
      durationSec: 1.5,
      dpsOrPct: 0.28,
      eliteOnly: false,
    },
    hexEffect: {
      kind: 'frost_hex',
      radiusBonus: 0,
      statusKind: 'chilled',
      statusSec: 2.0,
    },
    firePotMinTier: 3,
  },
  sunken_empire: {
    deckId: 'sunken_empire',
    defaultAffix: 'gilded',
    onHitEffect: {
      kind: 'gilded_tithe',
      durationSec: 1.2,
      dpsOrPct: 0.15,
      eliteOnly: true,
    },
    hexEffect: {
      kind: 'gilded_hex',
      radiusBonus: 0.2,
      statusKind: 'chilled',
      statusSec: 1.6,
    },
    firePotMinTier: 3,
  },
};

function isKnownRosterDeckId(deckId: unknown): deckId is DeckThemeId {
  return (
    typeof deckId === 'string' &&
    Object.prototype.hasOwnProperty.call(DECK_SPAWNER_ROSTERS, deckId)
  );
}

/**
 * Validates `deckId` strictly per Q3 deck-isolation rules:
 * throws `[DECK_FALLBACK]` in non-production, logs `console.error('[DECK_FALLBACK]', ...)`
 * and falls back to `emerald_weald` in production.
 */
export function resolveRosterDeckId(
  deckId: DeckThemeId | null | undefined
): DeckThemeId {
  if (isKnownRosterDeckId(deckId)) return deckId;
  const msg = `Unknown deck "${String(deckId)}" in deckEnemyRosters`;
  if (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production') {
    throw new Error(`[DECK_FALLBACK] ${msg}`);
  }
  console.error('[DECK_FALLBACK]', msg, '- falling back to emerald_weald');
  return 'emerald_weald';
}

/** Strips shoe copy suffixes (`_a`..`_d`) so per-card encounters match base archetype IDs. */
export function normalizeCardArchetypeId(
  cardId: string | null | undefined
): string | undefined {
  if (!cardId) return undefined;
  return cardId.replace(/_[a-d]$/, '');
}

/**
 * Promotes a `FutureEnemyRoleTag` (`shaman`, `shield_bearer`, `stalker`, `warden`) to a live
 * `EnemyType` when present in `availableEnemyTypes`, otherwise returns the slot's current `enemyType`.
 */
export function resolvePackEnemyKind(
  slot: Pick<DeckPackSlotSpec, 'enemyType' | 'futureRoleTag'>,
  availableEnemyTypes?: ReadonlySet<string> | ReadonlyArray<string>
): EnemyType {
  if (slot.futureRoleTag && availableEnemyTypes) {
    const hasFuture = Array.isArray(availableEnemyTypes)
      ? availableEnemyTypes.includes(slot.futureRoleTag)
      : (availableEnemyTypes as ReadonlySet<string>).has(slot.futureRoleTag);
    if (hasFuture) {
      return slot.futureRoleTag as unknown as EnemyType;
    }
  }
  return slot.enemyType;
}

export function getDeckSpawnerRoster(
  deckId: DeckThemeId | null | undefined,
  spawnerKind: SpawnerType
): DeckSpawnerRosterSpec {
  const resolved = resolveRosterDeckId(deckId);
  return DECK_SPAWNER_ROSTERS[resolved][spawnerKind];
}

export function getDeckSpawnerVariantName(
  deckId: DeckThemeId | null | undefined,
  spawnerKind: SpawnerType
): string {
  return getDeckSpawnerRoster(deckId, spawnerKind).spawnerVariantName;
}

export function resolveSpawnerEnemyType(
  deckId: DeckThemeId | null | undefined,
  spawnerKind: SpawnerType,
  role: PackRole,
  availableEnemyTypes?: ReadonlySet<string> | ReadonlyArray<string>
): EnemyType {
  const roster = getDeckSpawnerRoster(deckId, spawnerKind);
  return resolvePackEnemyKind(roster.pack[role], availableEnemyTypes);
}

export interface TileEncounterResolution extends TileEncounterOverride {
  readonly deckId: DeckThemeId;
  readonly resolvedKind: EnemyType;
}

export function resolveTileEncounter(
  deckId: DeckThemeId | null | undefined,
  opts?: {
    cardId?: string | null;
    archetypeId?: string | null;
    pokerRole?: PokerCardRole | null;
  },
  availableEnemyTypes?: ReadonlySet<string> | ReadonlyArray<string>
): TileEncounterResolution {
  const resolvedDeck = resolveRosterDeckId(deckId);
  const registry = DECK_ENCOUNTER_REGISTRIES[resolvedDeck];

  const archKey =
    normalizeCardArchetypeId(opts?.archetypeId) ??
    normalizeCardArchetypeId(opts?.cardId);

  let spec: TileEncounterOverride | undefined;
  if (archKey && Object.prototype.hasOwnProperty.call(registry.byCardArchetypeId, archKey)) {
    spec = registry.byCardArchetypeId[archKey];
  } else if (
    opts?.pokerRole &&
    Object.prototype.hasOwnProperty.call(registry.byPokerRole, opts.pokerRole)
  ) {
    spec = registry.byPokerRole[opts.pokerRole];
  } else {
    spec = registry.defaultChampion;
  }

  const resolvedKind = resolvePackEnemyKind(
    { enemyType: spec.baseKind, futureRoleTag: spec.futureRoleTag },
    availableEnemyTypes
  );

  return {
    ...spec,
    deckId: resolvedDeck,
    resolvedKind,
  };
}

export function getDeckCombatModifier(
  deckId: DeckThemeId | null | undefined
): DeckCombatModifierSpec {
  const resolved = resolveRosterDeckId(deckId);
  return DECK_COMBAT_MODIFIERS[resolved];
}
