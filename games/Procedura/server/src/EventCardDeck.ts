import {
  DeckThemeId,
  EnemyEliteAffix,
  EnemyType,
  EventCardData,
  EventCardType,
} from '../../shared/protocol.js';

export type DeckAmbushTwistKind =
  | 'weald_briar_flush'
  | 'ironpeak_cinder_sunder'
  | 'frostpeak_rime_gust'
  | 'sunken_undertow_tithe';

export interface DeckAmbushSpec {
  readonly deckId: DeckThemeId;
  readonly raiderKinds: readonly [EnemyType, EnemyType, EnemyType];
  readonly raiderAffix: EnemyEliteAffix;
  readonly twistKind: DeckAmbushTwistKind;
  readonly twistRadius: number;
  readonly twistLabel: string;
  readonly bannerDetail: string;
  readonly accentColor: string;
  /** Weald: flush stealth & briar-root duration */
  readonly revealSec?: number;
  readonly rootSec?: number;
  /** Ironpeak: cinder flash damage + armor sunder */
  readonly blastDamage?: number;
  readonly armorShredSec?: number;
  readonly armorShredPct?: number;
  /** Frostpeak: canonical CHILL_SLOW_MULT (0.72) chill duration */
  readonly chillSec?: number;
  /** Sunken: radial undertow pull/shove + unbanked gold skim */
  readonly knockbackDist?: number;
  readonly skimGold?: number;
}

export type DeckBarricadeTwistKind =
  | 'weald_fow_briar'
  | 'ironpeak_scorch'
  | 'frostpeak_chill_shatter'
  | 'sunken_knockback_pulse';

export interface DeckBarricadeSpec {
  readonly deckId: DeckThemeId;
  readonly twistKind: DeckBarricadeTwistKind;
  readonly durationSec: number;
  readonly radius: number;
  readonly pulseIntervalSec: number;
  readonly label: string;
  readonly accentColor: string;
  /** Ironpeak scorch / Weald briar / Sunken pulse damage */
  readonly mobDamage: number;
  readonly heroDamage: number;
  /** Frostpeak chill shatter / Sunken chill (strictly canonical CHILL_SLOW_MULT = 0.72) */
  readonly chillSec: number;
  readonly shatterRadius?: number;
  readonly shatterMobDamage?: number;
  readonly shatterChillSec?: number;
  /** Emerald Weald FoW briar stealth patch radius + initial root */
  readonly brushRadius?: number;
  readonly rootSec?: number;
  /** Sunken knockback pulse distances */
  readonly heroKnockbackDist?: number;
  readonly mobKnockbackDist?: number;
}

export const DECK_AMBUSH_CONFIG: Readonly<Record<DeckThemeId, DeckAmbushSpec>> = {
  emerald_weald: {
    deckId: 'emerald_weald',
    raiderKinds: ['goblin', 'goblin', 'goblin_archer'],
    raiderAffix: 'briar_thorns',
    twistKind: 'weald_briar_flush',
    twistRadius: 5.5,
    twistLabel: 'Briar Flush & Snare',
    bannerDetail: 'Briar-Thorned Weald raiders burst from the undergrowth, flushing stealth and snaring',
    accentColor: '#4ade80',
    revealSec: 3.0,
    rootSec: 1.0,
  },
  ironpeak_delve: {
    deckId: 'ironpeak_delve',
    raiderKinds: ['goblin', 'orc', 'goblin_archer'],
    raiderAffix: 'cinder_bound',
    twistKind: 'ironpeak_cinder_sunder',
    twistRadius: 4.5,
    twistLabel: 'Blast-Shaft Cinder Sunder',
    bannerDetail: 'Cinder-Bound Delve sappers breach a side-tunnel, sundering armor around',
    accentColor: '#ea580c',
    blastDamage: 22,
    armorShredSec: 4.0,
    armorShredPct: 0.15,
  },
  frostpeak_spire: {
    deckId: 'frostpeak_spire',
    raiderKinds: ['skeleton', 'skeleton_archer', 'goblin'],
    raiderAffix: 'rime_plated',
    twistKind: 'frostpeak_rime_gust',
    twistRadius: 5.0,
    twistLabel: 'Snowdrift Rime Gust',
    bannerDetail: 'Rime-Plated Spire skirmishers spring from a chilling squall around',
    accentColor: '#38bdf8',
    chillSec: 3.0,
  },
  sunken_empire: {
    deckId: 'sunken_empire',
    raiderKinds: ['goblin', 'cultist', 'skeleton'],
    raiderAffix: 'gilded',
    twistKind: 'sunken_undertow_tithe',
    twistRadius: 5.0,
    twistLabel: 'Undertow & Bilge-Tax',
    bannerDetail: 'Gilded Tide-Corsairs surge from a flooded drain, skimming gold and jolting',
    accentColor: '#2dd4bf',
    knockbackDist: 2.8,
    skimGold: 8,
  },
};

export const DECK_BARRICADE_CONFIG: Readonly<Record<DeckThemeId, DeckBarricadeSpec>> = {
  emerald_weald: {
    deckId: 'emerald_weald',
    twistKind: 'weald_fow_briar',
    durationSec: 18,
    radius: 3.2,
    pulseIntervalSec: 1.5,
    label: 'Living Bramble FoW Wall',
    accentColor: '#4ade80',
    mobDamage: 10,
    heroDamage: 0,
    chillSec: 0,
    brushRadius: 4.0,
    rootSec: 0.8,
  },
  ironpeak_delve: {
    deckId: 'ironpeak_delve',
    twistKind: 'ironpeak_scorch',
    durationSec: 18,
    radius: 4.0,
    pulseIntervalSec: 1.0,
    label: 'Slag-Iron Scorch Bulkhead',
    accentColor: '#f97316',
    mobDamage: 14,
    heroDamage: 10,
    chillSec: 0,
  },
  frostpeak_spire: {
    deckId: 'frostpeak_spire',
    twistKind: 'frostpeak_chill_shatter',
    durationSec: 18,
    radius: 4.2,
    pulseIntervalSec: 18.0,
    label: 'Glacial Chill-Shatter Bulwark',
    accentColor: '#38bdf8',
    mobDamage: 12,
    heroDamage: 0,
    chillSec: 1.5,
    shatterRadius: 5.5,
    shatterMobDamage: 38,
    shatterChillSec: 3.0,
  },
  sunken_empire: {
    deckId: 'sunken_empire',
    twistKind: 'sunken_knockback_pulse',
    durationSec: 18,
    radius: 5.0,
    pulseIntervalSec: 4.5,
    label: 'Barnacled Knockback Sea-Gate',
    accentColor: '#2dd4bf',
    mobDamage: 16,
    heroDamage: 10,
    chillSec: 1.5,
    heroKnockbackDist: 4.2,
    mobKnockbackDist: 3.8,
  },
};

export function getDeckAmbushSpec(deckId?: DeckThemeId | null): DeckAmbushSpec {
  return DECK_AMBUSH_CONFIG[deckId ?? 'emerald_weald'] ?? DECK_AMBUSH_CONFIG.emerald_weald;
}

export function getDeckBarricadeSpec(deckId?: DeckThemeId | null): DeckBarricadeSpec {
  return DECK_BARRICADE_CONFIG[deckId ?? 'emerald_weald'] ?? DECK_BARRICADE_CONFIG.emerald_weald;
}

export interface CardTemplate {
  kind: EventCardType;
  name: string;
  subtitle: string;
  description: string;
  accentColor: string;
}

type CardFlavorOverride = Omit<CardTemplate, 'kind'>;

const CARD_TEMPLATES: CardTemplate[] = [
  {
    kind: 'ambush',
    name: 'Ambush!',
    subtitle: 'Zombies!!! Gotcha Card',
    description: 'Summons 3 frenzied Goblins near your leading rival (or nearest frontier) to ambush them!',
    accentColor: '#d93829',
  },
  {
    kind: 'barricade',
    name: 'Chokepoint Barricade',
    subtitle: 'Tactical Obstruction',
    description: 'Erects an Ironwood Barricade at your position for 18s, blocking mobs and rival heroes.',
    accentColor: '#b87d3b',
  },
  {
    kind: 'second_wind',
    name: 'Second Wind',
    subtitle: 'Heroic Resurgence',
    description: 'Instantly restores 65% of your Max HP and grants a 5s protective Aegis Shield.',
    accentColor: '#3f9c4b',
  },
  {
    kind: 'greed',
    name: 'Greed’s Tithe',
    subtitle: 'Rival Disruption',
    description: 'Siphons unbanked Gold from a rival (+35 Gold total) and empowers weapon damage for 8s.',
    accentColor: '#e6a82e',
  },
  {
    kind: 'haste_banner',
    name: 'Banner of Haste',
    subtitle: 'Expedition Surge',
    description: 'Grants +40% Movement Speed and accelerated attack cadence for 12 seconds.',
    accentColor: '#2ea89c',
  },
  {
    kind: 'thunder_scroll',
    name: 'Scroll of Thunder',
    subtitle: 'Arcane Cataclysm',
    description: 'Calls down chain lightning on all foes within 8.5 units for 95 Damage and a 2.2s Stun.',
    accentColor: '#9b51e0',
  },
];

export const DECK_CARD_FLAVOR_OVERRIDES: Record<DeckThemeId, Record<EventCardType, CardFlavorOverride>> = {
  emerald_weald: {
    ambush: {
      name: 'Briar-Patch Ambush!',
      subtitle: 'Whispering Weald Gotcha',
      description: 'Summons 3 Briar-Thorned Weald raiders (2 Raiders + 1 Archer) near your leading rival, flushing stealth and snaring for 1s.',
      accentColor: '#d93829',
    },
    barricade: {
      name: 'Living Bramble Wall',
      subtitle: 'Weald FoW Chokepoint',
      description: 'Raises a thorny FoW briar barricade for 18s that creates a concealing Glowcap Brush patch, pricks mobs, and roots close rivals.',
      accentColor: '#4ade80',
    },
    second_wind: {
      name: 'Moonwell Resurgence',
      subtitle: 'Sylvan Renewal',
      description: 'Restores 65% of your Max HP with Moonwell dew and grants a 5s protective Aegis Shield.',
      accentColor: '#3f9c4b',
    },
    greed: {
      name: 'Poacher’s Toll',
      subtitle: 'Weald Tithe',
      description: 'Relieves a rival of unbanked Gold (+35 Gold total) and sharpens weapon damage for 8s.',
      accentColor: '#e6a82e',
    },
    haste_banner: {
      name: 'Stag-Horn Pennant',
      subtitle: 'Huntmaster Surge',
      description: 'Grants +40% Movement Speed and brisker strike cadence for 12 seconds.',
      accentColor: '#2ea89c',
    },
    thunder_scroll: {
      name: 'Canopy Storm-Scroll',
      subtitle: 'Weald Squall',
      description: 'Calls down lightning through the boughs within 8.5 units for 95 Damage and a 2.2s Stun.',
      accentColor: '#9b51e0',
    },
  },
  ironpeak_delve: {
    ambush: {
      name: 'Mine-Shaft Ambush!',
      subtitle: 'Ironpeak Delve Gotcha',
      description: 'Summons 3 Cinder-Bound sappers (Goblin, Bruiser & Archer) in a blast flash that scorches and sunders rival armor (-15% for 4s).',
      accentColor: '#ea580c',
    },
    barricade: {
      name: 'Slag-Iron Bulkhead',
      subtitle: 'Forge Scorch Obstruction',
      description: 'Drops a superheated iron bulkhead for 18s that blocks movement and scorches nearby foes with molten slag every second.',
      accentColor: '#f97316',
    },
    second_wind: {
      name: 'Bellows-Tempered Resolve',
      subtitle: 'Dwarven Grit',
      description: 'Restores 65% of your Max HP in forge-heat and grants a 5s protective Aegis Shield.',
      accentColor: '#fb923c',
    },
    greed: {
      name: 'Assay Office Levy',
      subtitle: 'Ironpeak Audit',
      description: 'Confiscates unbanked Gold from a rival (+35 Gold total) and empowers weapon damage for 8s.',
      accentColor: '#f59e0b',
    },
    haste_banner: {
      name: 'Smelter’s Draft Banner',
      subtitle: 'Blast-Furnace Surge',
      description: 'Grants +40% Movement Speed and stoked attack cadence for 12 seconds.',
      accentColor: '#fbbf24',
    },
    thunder_scroll: {
      name: 'Runic Arc-Tablet',
      subtitle: 'Forge Discharge',
      description: 'Triggers chain lightning on all foes within 8.5 units for 95 Damage and a 2.2s Stun.',
      accentColor: '#c084fc',
    },
  },
  frostpeak_spire: {
    ambush: {
      name: 'Snowdrift Ambush!',
      subtitle: 'Frostpeak Spire Gotcha',
      description: 'Summons 3 Rime-Plated Spire skirmishers (Watchman, Crossbowman & Raider) in a freezing snowdrift that Chills rivals for 3s.',
      accentColor: '#e11d48',
    },
    barricade: {
      name: 'Glacial Bulwark',
      subtitle: 'Alpine Chill-Shatter',
      description: 'Raises an ice bulwark for 18s that Chills nearby foes on impact and shatters on expiry in a 5.5u frost nova (-28% Chill for 3s).',
      accentColor: '#38bdf8',
    },
    second_wind: {
      name: 'Hearthfire Breath',
      subtitle: 'Spire Resilience',
      description: 'Thaws the chill to restore 65% Max HP and grant a 5s protective Aegis Shield.',
      accentColor: '#60a5fa',
    },
    greed: {
      name: 'Wyrm-Hoard Requisition',
      subtitle: 'Frostpeak Tariff',
      description: 'Collects unbanked Gold from a rival (+35 Gold total) and empowers weapon damage for 8s.',
      accentColor: '#facc15',
    },
    haste_banner: {
      name: 'Gale-Wing Ensign',
      subtitle: 'Tailwind Surge',
      description: 'Grants +40% Movement Speed and swift strike cadence for 12 seconds.',
      accentColor: '#0ea5e9',
    },
    thunder_scroll: {
      name: 'Whiteout Thunder-Rune',
      subtitle: 'Summit Tempest',
      description: 'Strikes all foes within 8.5 units with alpine lightning for 95 Damage and a 2.2s Stun.',
      accentColor: '#818cf8',
    },
  },
  sunken_empire: {
    ambush: {
      name: 'Bilge-Rat Ambush!',
      subtitle: 'Sunken Empire Gotcha',
      description: 'Summons 3 Gilded tide-corsairs (Raider, Acolyte & Watchman) in a swirling undertow that jolts rivals and skims unbanked Gold.',
      accentColor: '#f43f5e',
    },
    barricade: {
      name: 'Barnacled Sea-Gate',
      subtitle: 'Sunken Knockback Gate',
      description: 'Locks a bronze sea-gate for 18s that emits tidal knockback pulses on placement and every 4.5s, shoving and Chilling foes.',
      accentColor: '#2dd4bf',
    },
    second_wind: {
      name: 'Imperial Buoyancy',
      subtitle: 'Tidal Resurgence',
      description: 'Restores 65% of your Max HP and raises a 5s gilded Aegis Shield against the tide.',
      accentColor: '#14b8a6',
    },
    greed: {
      name: 'Brinemantle’s Tithe',
      subtitle: 'Drowned Exchequer',
      description: 'Audits unbanked Gold from a rival (+35 Gold total) and empowers weapon damage for 8s.',
      accentColor: '#eab308',
    },
    haste_banner: {
      name: 'Tide-Runner Pennant',
      subtitle: 'Riptide Surge',
      description: 'Grants +40% Movement Speed and brisk attack cadence for 12 seconds.',
      accentColor: '#06b6d4',
    },
    thunder_scroll: {
      name: 'Abyssal Tempest Writ',
      subtitle: 'Storm-Court Edict',
      description: 'Calls brine-lightning on all foes within 8.5 units for 95 Damage and a 2.2s Stun.',
      accentColor: '#a855f7',
    },
  },
};

export class EventCardDeck {
  private static cardCounter = 1;

  public static getCardTemplate(kind: EventCardType, deckId?: DeckThemeId | null): CardTemplate {
    const base = CARD_TEMPLATES.find((t) => t.kind === kind) ?? CARD_TEMPLATES[0];
    if (deckId && DECK_CARD_FLAVOR_OVERRIDES[deckId]?.[kind]) {
      return {
        kind: base.kind,
        ...DECK_CARD_FLAVOR_OVERRIDES[deckId][kind],
      };
    }
    return { ...base };
  }

  public static getDeckTemplates(deckId?: DeckThemeId | null): CardTemplate[] {
    return CARD_TEMPLATES.map((tpl) => this.getCardTemplate(tpl.kind, deckId));
  }

  public static drawCard(deckId?: DeckThemeId | null): EventCardData {
    const base = CARD_TEMPLATES[(this.cardCounter - 1) % CARD_TEMPLATES.length];
    const tpl = this.getCardTemplate(base.kind, deckId);
    this.cardCounter++;
    return {
      id: `card_${this.cardCounter}_${Date.now()}`,
      kind: tpl.kind,
      name: tpl.name,
      subtitle: tpl.subtitle,
      description: tpl.description,
      accentColor: tpl.accentColor,
    };
  }
}
