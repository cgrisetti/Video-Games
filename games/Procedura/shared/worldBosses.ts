import type { DeckThemeId, GroundTelegraphState } from './protocol.js';

export type WorldBossId = 'grommak' | 'balgorath' | 'skald_vyr' | 'brinemantle';

export type WorldEchoId =
  // Whispering Weald (Grommak)
  | 'boss_bane_obelisk'
  | 'abyssal_wardstone'
  | 'slipstream_conduit'
  | 'war_forge_crucible'
  // Ironpeak Delve (Balgorath)
  | 'obsidian_cooling_spire'
  | 'magma_siphon_forge'
  | 'deep_shaft_lift'
  | 'runic_ward_pillar'
  // Frostpeak Spire (Skald-Vyr)
  | 'hearthfire_beacon'
  | 'dragonslayer_ballista'
  | 'gale_rider_shrine'
  | 'frost_ward_monolith'
  // Sunken Empire (Emperor Brinemantle)
  | 'gilt_exchequer'
  | 'harbor_breakwater'
  | 'lighthouse_of_the_lost'
  | 'seawall_obelisk';

export interface WorldEchoCapabilities {
  /** Carves a Collapse Fog safe-corridor from this Ace tile to (0,0) */
  fogSafeCorridor?: boolean;
  /** Grants respawn-to-Crucible haste boost in Act 3 */
  respawnHaste?: boolean;
  /** Acts as a forward Upgrade Landmark Shop in Acts 1-2 when owned */
  forwardShop?: boolean;
  /** Team damage multiplier against the active World Boss (e.g. 1.25 = +25%) */
  bossDamageMult?: number;
  /** Empowered attacks shred World Boss armor / deal bonus fire-shred damage */
  bossFireShredPct?: number;
  /** Periodic combat shield HP pulsed on owning allies near (0,0) in Act 3 */
  crucibleShieldHp?: number;
  /** Damage multiplier applied to boss hazard abilities (e.g. 0.5 = 50% resistance) */
  bossHazardResistMult?: number;
  /** Emits a warmth aura near (0,0) preventing Skald-Vyr Freeze & Chill stacks */
  freezeImmuneAura?: boolean;
  /** Knockback distance multiplier against boss knockback gusts (e.g. 0.2 = 80% resist) */
  knockbackResistMult?: number;
  /** Immunity to Tidal Edict Chill debuff */
  tidalChillImmune?: boolean;
  /** Percentage reduction on Gilded Tithe damage (e.g. 0.5 = -50%) */
  gildedTitheResistPct?: number;
  /** Periodically fires an armor-piercing harpoon at the World Boss (% max HP + stagger) */
  harpoonHpPct?: number;
  harpoonIntervalSec?: number;
  harpoonStaggerSec?: number;
}

export interface WorldEchoDefinition {
  id: WorldEchoId;
  deckId: DeckThemeId;
  name: string;
  shortLabel: string;
  effectSummary: string;
  accentColor: string;
  icon: string;
  capabilities: WorldEchoCapabilities;
}

export interface WorldBossAbilitySpec {
  id: string;
  name: string;
  telegraphKind: GroundTelegraphState['kind'];
  windupSec: number;
  radius: number;
  damage: number;
  summary: string;
}

export interface WorldBossStats {
  maxHp: number;
  moveSpeed: number;
  contactDamage: number;
  scale: number;
  /** Base armor damage reduction (0.25 = takes 25% less damage). */
  baseArmorPct: number;
  /** Cracked armor modifier when Grommak's Ironhide shatters (-0.15 = takes 15% more damage). */
  crackedArmorPct: number;
  crackedDurationSec: number;
}

export interface WorldBossVisualSpec {
  primaryColor: string;
  secondaryColor: string;
  emissiveColor: string;
  silhouette: 'ironhide_ogre' | 'shadow_balrog' | 'hoarfrost_wyrm' | 'drowned_emperor';
  modelHeight: number;
}

export interface WorldBossSubtitleTurn {
  speaker: 'straight' | 'chaos';
  text: string;
}

export interface WorldBossDefinition {
  id: WorldBossId;
  deckId: DeckThemeId;
  name: string;
  shortName: string;
  title: string;
  element: string;
  archetype: string;
  /** 2-line tactical preview broadcast at 0:00 and shown in the top HUD / tooltip */
  tacticalPreview: [string, string];
  accentColor: string;
  secondaryColor: string;
  /** True only when existing pre-baked Grommak narrator voice cues match this boss */
  usesLegacyGrommakAudio: boolean;
  stats: WorldBossStats;
  visual: WorldBossVisualSpec;
  abilities: [WorldBossAbilitySpec, WorldBossAbilitySpec, WorldBossAbilitySpec];
  /** 11:45 (705s) 15-second ground warning preview style at (0,0) */
  arenaPreviewLabel: string;
  arenaPreviewColor: string;
  echoIds: [WorldEchoId, WorldEchoId, WorldEchoId, WorldEchoId];
  spawnSubtitleTurns: WorldBossSubtitleTurn[];
  killSubtitleTurns: WorldBossSubtitleTurn[];
}

export const WORLD_ECHOES: Record<WorldEchoId, WorldEchoDefinition> = {
  // --- Whispering Weald (Grommak) ---
  boss_bane_obelisk: {
    id: 'boss_bane_obelisk',
    deckId: 'emerald_weald',
    name: 'Boss-Bane Obelisk',
    shortLabel: '+25% Boss Dmg',
    effectSummary: 'Owning team deals +25% damage to Grommak at the Crucible.',
    accentColor: '#2dd4bf',
    icon: '&#9876;',
    capabilities: { bossDamageMult: 1.25 },
  },
  abyssal_wardstone: {
    id: 'abyssal_wardstone',
    deckId: 'emerald_weald',
    name: 'Abyssal Wardstone',
    shortLabel: 'Fog Safe-Lane',
    effectSummary: 'Carves a Collapse Fog safe-corridor from this tile to (0,0).',
    accentColor: '#4ade80',
    icon: '&#9670;',
    capabilities: { fogSafeCorridor: true },
  },
  slipstream_conduit: {
    id: 'slipstream_conduit',
    deckId: 'emerald_weald',
    name: 'Slipstream Conduit',
    shortLabel: 'Respawn Haste',
    effectSummary: 'Grants owning team a respawn-to-Crucible haste boost in Act 3.',
    accentColor: '#38bdf8',
    icon: '&#10148;',
    capabilities: { respawnHaste: true },
  },
  war_forge_crucible: {
    id: 'war_forge_crucible',
    deckId: 'emerald_weald',
    name: 'War-Forge Crucible',
    shortLabel: 'Crucible Shield',
    effectSummary: 'Forward shop in Acts 1-2 + periodic 50 HP combat shield & hazard ward near (0,0) in Act 3.',
    accentColor: '#f97316',
    icon: '&#9874;',
    capabilities: { forwardShop: true, crucibleShieldHp: 50, bossHazardResistMult: 0.5 },
  },

  // --- Ironpeak Delve (Balgorath) ---
  obsidian_cooling_spire: {
    id: 'obsidian_cooling_spire',
    deckId: 'ironpeak_delve',
    name: 'Obsidian Cooling Spire',
    shortLabel: '50% Magma Res',
    effectSummary: "Grants owning team 50% resistance to Balgorath's Molten Fissures & Superheated Nova.",
    accentColor: '#38bdf8',
    icon: '&#10052;',
    capabilities: { bossHazardResistMult: 0.5 },
  },
  magma_siphon_forge: {
    id: 'magma_siphon_forge',
    deckId: 'ironpeak_delve',
    name: 'Magma-Siphon Forge',
    shortLabel: 'Fire-Shred Shop',
    effectSummary: 'Forward Landmark Shop in Acts 1-2 + bonus fire-shred damage against Balgorath in Act 3.',
    accentColor: '#f97316',
    icon: '&#128293;',
    capabilities: { forwardShop: true, bossDamageMult: 1.2, bossFireShredPct: 0.15 },
  },
  deep_shaft_lift: {
    id: 'deep_shaft_lift',
    deckId: 'ironpeak_delve',
    name: 'Deep-Shaft Lift',
    shortLabel: 'Shaft Haste',
    effectSummary: 'Grants owning team a respawn-to-Crucible haste boost in Act 3.',
    accentColor: '#fbbf24',
    icon: '&#10148;',
    capabilities: { respawnHaste: true },
  },
  runic_ward_pillar: {
    id: 'runic_ward_pillar',
    deckId: 'ironpeak_delve',
    name: 'Runic Ward-Pillar',
    shortLabel: 'Fog Safe-Lane',
    effectSummary: 'Carves a Collapse Fog safe-corridor from this tile to (0,0).',
    accentColor: '#a855f7',
    icon: '&#9670;',
    capabilities: { fogSafeCorridor: true },
  },

  // --- Frostpeak Spire (Skald-Vyr) ---
  hearthfire_beacon: {
    id: 'hearthfire_beacon',
    deckId: 'frostpeak_spire',
    name: 'Hearthfire Beacon',
    shortLabel: 'Warmth Shop',
    effectSummary: "Forward Landmark Shop in Acts 1-2 + warmth aura at (0,0) preventing Skald-Vyr's Freeze & Chill.",
    accentColor: '#fb923c',
    icon: '&#9728;',
    capabilities: { forwardShop: true, freezeImmuneAura: true },
  },
  dragonslayer_ballista: {
    id: 'dragonslayer_ballista',
    deckId: 'frostpeak_spire',
    name: 'Dragonslayer Ballista',
    shortLabel: 'Wyrm Harpoon',
    effectSummary: 'Periodically fires an armor-piercing harpoon at Skald-Vyr for % HP chunk damage & stagger.',
    accentColor: '#eab308',
    icon: '&#10163;',
    capabilities: { harpoonHpPct: 0.06, harpoonIntervalSec: 10.0, harpoonStaggerSec: 2.0 },
  },
  gale_rider_shrine: {
    id: 'gale_rider_shrine',
    deckId: 'frostpeak_spire',
    name: 'Gale-Rider Shrine',
    shortLabel: 'Gale Anchor',
    effectSummary: 'Grants knockback resistance against Gale Wing-Buffet + respawn-to-Crucible haste in Act 3.',
    accentColor: '#67e8f9',
    icon: '&#10070;',
    capabilities: { knockbackResistMult: 0.2, respawnHaste: true },
  },
  frost_ward_monolith: {
    id: 'frost_ward_monolith',
    deckId: 'frostpeak_spire',
    name: 'Frost-Ward Monolith',
    shortLabel: 'Fog Safe-Lane',
    effectSummary: 'Carves a Collapse Fog safe-corridor from this tile to (0,0).',
    accentColor: '#60a5fa',
    icon: '&#9670;',
    capabilities: { fogSafeCorridor: true },
  },
  // --- Sunken Empire (Emperor Brinemantle the Sodden) ---
  gilt_exchequer: {
    id: 'gilt_exchequer',
    deckId: 'sunken_empire',
    name: 'Gilt Exchequer',
    shortLabel: 'Tithe Tax-Break',
    effectSummary: 'Acts as a forward Upgrade Shop & reduces Gilded Tithe damage by 50% in Act 3.',
    accentColor: '#facc15',
    icon: '&#9878;',
    capabilities: { forwardShop: true, gildedTitheResistPct: 0.5 },
  },
  harbor_breakwater: {
    id: 'harbor_breakwater',
    deckId: 'sunken_empire',
    name: 'Harbor Breakwater',
    shortLabel: 'Tide Anchor',
    effectSummary: 'Grants 80% knockback resistance and immunity to Tidal Edict Chill.',
    accentColor: '#2dd4bf',
    icon: '&#9875;',
    capabilities: { knockbackResistMult: 0.2, tidalChillImmune: true },
  },
  lighthouse_of_the_lost: {
    id: 'lighthouse_of_the_lost',
    deckId: 'sunken_empire',
    name: 'Lighthouse of the Lost',
    shortLabel: 'Beacon Haste',
    effectSummary: 'Grants rapid respawn-to-Crucible haste throughout Act 3.',
    accentColor: '#5eead4',
    icon: '&#9733;',
    capabilities: { respawnHaste: true },
  },
  seawall_obelisk: {
    id: 'seawall_obelisk',
    deckId: 'sunken_empire',
    name: 'Seawall Obelisk',
    shortLabel: 'Fog Safe-Lane',
    effectSummary: 'Carves a Collapse Fog safe-corridor from this tile to (0,0).',
    accentColor: '#38bdf8',
    icon: '&#9670;',
    capabilities: { fogSafeCorridor: true },
  },
};

export const ALL_WORLD_ECHO_IDS = Object.keys(WORLD_ECHOES) as WorldEchoId[];

export const WORLD_BOSSES: Record<WorldBossId, WorldBossDefinition> = {
  grommak: {
    id: 'grommak',
    deckId: 'emerald_weald',
    name: 'Grommak the Ironhide Ogre',
    shortName: 'Grommak',
    title: 'Warlord of the Whispering Weald',
    element: 'Iron & Bramble',
    archetype: 'Heavy Armor & Anti-Clump Brawler',
    tacticalPreview: [
      'Ironhide Plating (+25% armor) cracks (-15% armor, 4s) on interrupts or tile hazards.',
      'Dodge Seismic Club Slam knockbacks and narrow Bramble Roar root shockwaves.',
    ],
    accentColor: '#4ade80',
    secondaryColor: '#d97706',
    usesLegacyGrommakAudio: true,
    stats: {
      maxHp: 3600,
      moveSpeed: 3.1,
      contactDamage: 34,
      scale: 1.9,
      baseArmorPct: 0.25,
      crackedArmorPct: -0.15,
      crackedDurationSec: 4.0,
    },
    visual: {
      primaryColor: '#526b48',
      secondaryColor: '#996528',
      emissiveColor: '#f59e0b',
      silhouette: 'ironhide_ogre',
      modelHeight: 4.4,
    },
    abilities: [
      {
        id: 'ironhide_plating',
        name: 'Ironhide Plating',
        telegraphKind: 'boss_smash',
        windupSec: 0,
        radius: 0,
        damage: 0,
        summary: '+25% base armor; cracks to -15% for 4s when interrupted or struck by a tile hazard.',
      },
      {
        id: 'seismic_club_slam',
        name: 'Seismic Club Slam',
        telegraphKind: 'boss_seismic_ring',
        windupSec: 1.4,
        radius: 7.4,
        damage: 54,
        summary: '1.4s circular slam dealing heavy physical damage + knockback toward Collapse Fog.',
      },
      {
        id: 'bramble_roar',
        name: 'Bramble Roar',
        telegraphKind: 'boss_bramble_roar',
        windupSec: 1.1,
        radius: 10.5,
        damage: 38,
        summary: 'Narrow directional shockwave that briefly roots targets who fail to sidestep.',
      },
    ],
    arenaPreviewLabel: 'GROMMAK SEISMIC TREMOR AT (0,0)',
    arenaPreviewColor: '#f59e0b',
    echoIds: [
      'boss_bane_obelisk',
      'abyssal_wardstone',
      'slipstream_conduit',
      'war_forge_crucible',
    ],
    spawnSubtitleTurns: [
      {
        speaker: 'straight',
        text: "Grommak the Ironhide Ogre has entered the Crucible—and he's carrying the Captain's Boarding Pass.",
      },
      {
        speaker: 'chaos',
        text: 'Crack his plating with an interrupt or a brazier before he clubs someone into the Fog!',
      },
    ],
    killSubtitleTurns: [
      {
        speaker: 'straight',
        text: "Grommak has fallen! The Captain's Boarding Pass is loose and the Sky-Zeppelin is descending over the Crucible.",
      },
      {
        speaker: 'chaos',
        text: 'Twenty seconds of glorious King-of-the-Hill mayhem—all aboard!',
      },
    ],
  },

  balgorath: {
    id: 'balgorath',
    deckId: 'ironpeak_delve',
    name: 'Balgorath, the Cinder-Scourge',
    shortName: 'Balgorath',
    title: 'Shadow-Flame Balrog of the Deep Delve',
    element: 'Shadow-Flame',
    archetype: 'Zone Denial & Burst Race',
    tacticalPreview: [
      'Molten Fissures carve persistent lava cracks (-30% healing); Superheated Nova ramps every 30s.',
      'Draft burst & Cooling Spire (50% magma resist); space cleanly against Cinder-Lash Pull.',
    ],
    accentColor: '#f97316',
    secondaryColor: '#dc2626',
    usesLegacyGrommakAudio: false,
    stats: {
      maxHp: 3500,
      moveSpeed: 3.3,
      contactDamage: 36,
      scale: 2.1,
      baseArmorPct: 0.0,
      crackedArmorPct: 0.0,
      crackedDurationSec: 0.0,
    },
    visual: {
      primaryColor: '#1f1417',
      secondaryColor: '#ea580c',
      emissiveColor: '#ff4500',
      silhouette: 'shadow_balrog',
      modelHeight: 5.0,
    },
    abilities: [
      {
        id: 'molten_fissure',
        name: 'Molten Fissure',
        telegraphKind: 'boss_molten_fissure',
        windupSec: 1.0,
        radius: 9.0,
        damage: 16,
        summary: 'Carves persistent lava cracks dealing ticking fire damage and -30% Grievous Burn.',
      },
      {
        id: 'cinder_lash_pull',
        name: 'Cinder-Lash Pull',
        telegraphKind: 'boss_cinder_lash',
        windupSec: 1.2,
        radius: 13.5,
        damage: 42,
        summary: '1.2s telegraphed whip line toward the farthest hero in (0,0), yanking them inward.',
      },
      {
        id: 'superheated_nova',
        name: 'Superheated Nova',
        telegraphKind: 'boss_superheated_nova',
        windupSec: 1.4,
        radius: 11.0,
        damage: 44,
        summary: 'Escalating radial fire pulse that ramps stronger every 30s Balgorath lives.',
      },
    ],
    arenaPreviewLabel: 'BALGORATH MAGMA FISSURES IGNITING AT (0,0)',
    arenaPreviewColor: '#f97316',
    echoIds: [
      'obsidian_cooling_spire',
      'magma_siphon_forge',
      'deep_shaft_lift',
      'runic_ward_pillar',
    ],
    spawnSubtitleTurns: [
      {
        speaker: 'straight',
        text: 'Twelve minutes: Balgorath, the Cinder-Scourge, has breached the Crucible floor in shadow and flame.',
      },
      {
        speaker: 'chaos',
        text: 'Mind the lava cracks and that whip—finish him fast before the Superheated Nova cooks both teams!',
      },
    ],
    killSubtitleTurns: [
      {
        speaker: 'straight',
        text: "Balgorath has been extinguished! The Boarding Pass drops and the Sky-Zeppelin is descending over the Crucible.",
      },
      {
        speaker: 'chaos',
        text: 'Out of the magma, onto the airship—twenty seconds on the boarding clock!',
      },
    ],
  },

  skald_vyr: {
    id: 'skald_vyr',
    deckId: 'frostpeak_spire',
    name: 'Skald-Vyr, the Hoarfrost Wyrm',
    shortName: 'Skald-Vyr',
    title: 'Ancient Frost Dragon of the Spire',
    element: 'Absolute Frost',
    archetype: 'Cover-Pillar LoS & Chasm Knockback',
    tacticalPreview: [
      'Slams destructible Ice Pillars that block projectiles and Absolute Zero Breath (2.0s Freeze).',
      'Hold Hearthfire Beacon (Freeze immunity) & Gale-Rider Shrine against Gale Wing-Buffet gusts.',
    ],
    accentColor: '#38bdf8',
    secondaryColor: '#e0f2fe',
    usesLegacyGrommakAudio: false,
    stats: {
      maxHp: 3550,
      moveSpeed: 3.4,
      contactDamage: 32,
      scale: 2.15,
      baseArmorPct: 0.08,
      crackedArmorPct: -0.1,
      crackedDurationSec: 3.0,
    },
    visual: {
      primaryColor: '#1e3a5f',
      secondaryColor: '#bae6fd',
      emissiveColor: '#38bdf8',
      silhouette: 'hoarfrost_wyrm',
      modelHeight: 5.1,
    },
    abilities: [
      {
        id: 'glacial_spire_drop',
        name: 'Glacial Spire Drop',
        telegraphKind: 'boss_glacial_spire',
        windupSec: 1.0,
        radius: 2.4,
        damage: 28,
        summary: 'Drops 2-3 destructible Ice Pillars into (0,0) that block projectiles and Frost Breath.',
      },
      {
        id: 'absolute_zero_breath',
        name: 'Absolute Zero Breath',
        telegraphKind: 'boss_frost_breath',
        windupSec: 1.6,
        radius: 13.5,
        damage: 58,
        summary: '1.6s wide sweeping frost cone dealing heavy damage + 2.0s Freeze—blocked behind Ice Pillars.',
      },
      {
        id: 'gale_wing_buffet',
        name: 'Gale Wing-Buffet',
        telegraphKind: 'boss_gale_buffet',
        windupSec: 1.2,
        radius: 10.5,
        damage: 30,
        summary: 'Radiating gale knockback that shoves careless heroes toward chasms and Collapse Fog.',
      },
    ],
    arenaPreviewLabel: 'SKALD-VYR GLACIAL SQUALL DESCENDING ON (0,0)',
    arenaPreviewColor: '#38bdf8',
    echoIds: [
      'hearthfire_beacon',
      'dragonslayer_ballista',
      'gale_rider_shrine',
      'frost_ward_monolith',
    ],
    spawnSubtitleTurns: [
      {
        speaker: 'straight',
        text: 'Twelve minutes: Skald-Vyr, the Hoarfrost Wyrm, has alighted upon the Crucible.',
      },
      {
        speaker: 'chaos',
        text: 'Duck behind the Ice Pillars when it inhales—and watch your footing near the chasm edge!',
      },
    ],
    killSubtitleTurns: [
      {
        speaker: 'straight',
        text: "Skald-Vyr is grounded for good! The Boarding Pass is loose and the Sky-Zeppelin descends over the Crucible.",
      },
      {
        speaker: 'chaos',
        text: 'Clear skies and a twenty-second boarding scramble—seize the Pass and climb aboard!',
      },
    ],
  },
  brinemantle: {
    id: 'brinemantle',
    deckId: 'sunken_empire',
    name: 'Emperor Brinemantle',
    shortName: 'Brinemantle',
    title: 'Emperor Brinemantle the Sodden',
    element: 'Abyssal Tide & Gilt',
    archetype: 'Drowned Undead Emperor',
    tacticalPreview: [
      'Tidal Edict sweeps (0,0) in a 4m wave (knockback + Chill); Grasp roots the 2 farthest heroes.',
      'Gilded Tithe marks the richest hero every 30s—allies may stand inside the 3m circle to split damage!',
    ],
    accentColor: '#2dd4bf',
    secondaryColor: '#facc15',
    usesLegacyGrommakAudio: false,
    stats: {
      maxHp: 3550,
      moveSpeed: 3.1,
      contactDamage: 30,
      scale: 2.05,
      baseArmorPct: 0.12,
      crackedArmorPct: -0.1,
      crackedDurationSec: 3.5,
    },
    visual: {
      primaryColor: '#134e4a',
      secondaryColor: '#eab308',
      emissiveColor: '#2dd4bf',
      silhouette: 'drowned_emperor',
      modelHeight: 4.5,
    },
    abilities: [
      {
        id: 'tidal_edict',
        name: 'Tidal Edict',
        telegraphKind: 'tidal_edict',
        windupSec: 1.4,
        radius: 4.0,
        damage: 52,
        summary: '4m-wide tidal wave across (0,0) dealing heavy damage, knockback 6, and 1.5s Chill.',
      },
      {
        id: 'grasp_of_the_drowned_court',
        name: 'Grasp of the Drowned Court',
        telegraphKind: 'drowned_grasp',
        windupSec: 1.2,
        radius: 2.8,
        damage: 36,
        summary: 'Courtier hands erupt under the 2 farthest heroes in (0,0) for a 1.2s root (interruptible).',
      },
      {
        id: 'gilded_tithe',
        name: 'Gilded Tithe',
        telegraphKind: 'gilded_tithe',
        windupSec: 1.6,
        radius: 3.0,
        damage: 78,
        summary: 'Every 30s drops a gilded urn (+15%/cast) on the richest hero—allies can body-block to split damage.',
      },
    ],
    arenaPreviewLabel: 'BRINEMANTLE COURT CONVENING ON (0,0)',
    arenaPreviewColor: '#2dd4bf',
    echoIds: [
      'gilt_exchequer',
      'harbor_breakwater',
      'lighthouse_of_the_lost',
      'seawall_obelisk',
    ],
    spawnSubtitleTurns: [
      {
        speaker: 'straight',
        text: 'Twelve minutes: Emperor Brinemantle the Sodden has risen from the Crucible sarcophagus.',
      },
      {
        speaker: 'chaos',
        text: 'The court is apparently still in session—share the Gilded Tithe or watch the richest hero pay the bill!',
      },
    ],
    killSubtitleTurns: [
      {
        speaker: 'straight',
        text: 'Court is adjourned! Brinemantle drops the Boarding Pass as the Sky-Zeppelin descends on (0,0).',
      },
      {
        speaker: 'chaos',
        text: 'Twenty seconds to seize the Pass and board—no tax exemptions at the gangplank!',
      },
    ],
  },
};

export const DECK_WORLD_BOSS_MAP: Record<DeckThemeId, WorldBossId> = {
  emerald_weald: 'grommak',
  ironpeak_delve: 'balgorath',
  frostpeak_spire: 'skald_vyr',
  sunken_empire: 'brinemantle',
};

export function getWorldBossIdForDeck(deckId: DeckThemeId | null | undefined): WorldBossId {
  const id = deckId ? DECK_WORLD_BOSS_MAP[deckId] : undefined;
  if (id) return id;
  const msg = `Unknown deck "${String(deckId)}" has no world boss mapping`;
  // This file is also bundled for the browser, so guard `process`
  if (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production') {
    throw new Error(`[DECK_FALLBACK] ${msg}`);
  }
  console.error('[DECK_FALLBACK]', msg, '- falling back to Grommak');
  return 'grommak';
}

export function getWorldBossForDeck(deckId: DeckThemeId | null | undefined): WorldBossDefinition {
  return WORLD_BOSSES[getWorldBossIdForDeck(deckId)];
}

export function getWorldBossById(bossId: WorldBossId | null | undefined): WorldBossDefinition {
  const def = bossId ? WORLD_BOSSES[bossId] : undefined;
  if (def) return def;
  const msg = `Unknown bossId "${String(bossId)}"`;
  if (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production') {
    throw new Error(`[DECK_FALLBACK] ${msg}`);
  }
  console.error('[DECK_FALLBACK]', msg, '- falling back to Grommak');
  return WORLD_BOSSES.grommak;
}

export function isWorldEchoId(dynamic: string | undefined): dynamic is WorldEchoId {
  return Boolean(dynamic && Object.prototype.hasOwnProperty.call(WORLD_ECHOES, dynamic));
}

export function getWorldEchoDef(id: WorldEchoId): WorldEchoDefinition {
  return WORLD_ECHOES[id];
}
