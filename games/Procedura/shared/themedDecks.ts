import { MATCH_DECK_CONFIG } from './balanceConfig.js';
import {
  EMERALD_WEALD_CARD_SPECS,
  EMERALD_WEALD_CUSTOM_LAYOUTS,
} from './decks/emeraldWeald.js';
import {
  FROSTPEAK_SPIRE_CARD_SPECS,
  FROSTPEAK_SPIRE_CUSTOM_LAYOUTS,
} from './decks/frostpeakSpire.js';
import {
  IRONPEAK_DELVE_CARD_SPECS,
  IRONPEAK_DELVE_CUSTOM_LAYOUTS,
} from './decks/ironpeakDelve.js';
import {
  SUNKEN_EMPIRE_CARD_SPECS,
  SUNKEN_EMPIRE_CUSTOM_LAYOUTS,
} from './decks/sunkenEmpire.js';
import {
  BIOME_DEFAULTS,
  type CardSeedSpec,
  type CustomCardLayout,
  RESOURCE_INFO,
  SHRINE_INFO,
  type TwinCopySpec,
  buildTwinBLayout,
  defaultObstacleRadius,
  scale48To64,
} from './decks/types.js';
import {
  AuthoredTileFeatureBlueprint,
  CardObstacleBlueprint,
  CardResourceBlueprint,
  CardShrineHazardBlueprint,
  CardinalDir,
  DeckThemeId,
  EdgeFeatureKind,
  ObstacleData,
  PendingTileDraftOption,
  PlayableBiome,
  ThemedDeckMeta,
  TileCardDefinition,
  TileLateGameDynamic,
  TileMidGameDynamic,
  TileTier,
} from './protocol.js';

export type { CardSeedSpec, CustomCardLayout, PlayableBiome, TwinCopySpec };

/**
 * Mulberry32 deterministic PRNG so a locked deck + seed shuffles identically
 * and reproducibly across runs.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleDeterministic<T>(items: readonly T[], seed: number): T[] {
  const arr = [...items];
  const rng = createSeededRng(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export const DECK_THEMES: Record<DeckThemeId, ThemedDeckMeta> = {
  emerald_weald: {
    id: 'emerald_weald',
    name: 'The Whispering Weald',
    subtitle: '18-Card Poker Shoe • 12 Signature Archetypes • Boss: Grommak',
    cardCount: 12,
    shoeSize: 18,
    worldBossId: 'grommak',
    themeLore:
      'Once the royal hunting marches surrounding the Sanctum Crucible, the Weald swallowed old watchroads in silver mist. Veterans read its twelve unmistakable landmarks like a poker shoe—counting which of the four Aces still lurk in the mist before Grommak descends.',
    gameplayFocus:
      '12 countable Poker archetypes: Glowcap stealth ambushes, Chokepoint Canyons, Tier III Vault greed, and 4 Grommak World Echo Aces.',
    difficultyLabel: 'Poker Deck • Grommak',
    accentColor: '#4ade80',
    biomeMix: [
      { biome: 'whispering_forest', count: 4, label: 'Weald Glades & Conduits' },
      { biome: 'mossy_cavern', count: 3, label: 'Foundries, Canyons & Crucibles' },
      { biome: 'ruined_market', count: 2, label: 'Arcades & Sunken Vaults' },
      { biome: 'sunken_courtyard', count: 3, label: 'Colonnades, Gauntlets & Obelisks' },
    ],
  },
  ironpeak_delve: {
    id: 'ironpeak_delve',
    name: 'The Ironpeak Delve',
    subtitle: '18-Card Poker Shoe • 12 Signature Archetypes • Boss: Balgorath',
    cardCount: 12,
    shoeSize: 18,
    worldBossId: 'balgorath',
    themeLore:
      'Beneath the Crucible’s roots lie the molten mithril workings of Clan Ironpeak. Twelve iconic forge galleries and obsidian chokes culminate in the awakening of Balgorath, the Cinder-Scourge—a shadow-flame Balrog who turns the Crucible into a burning gauntlet.',
    gameplayFocus:
      'Zone denial & burst-race meta: Obsidian Cooling Spire (50% magma resist), Magma-Siphon Forge, Deep-Shaft Lift, and Runic Ward-Pillar.',
    difficultyLabel: 'Poker Deck • Balgorath',
    accentColor: '#f97316',
    biomeMix: [
      { biome: 'mossy_cavern', count: 5, label: 'Foundries, Veins & Forges' },
      { biome: 'sunken_courtyard', count: 4, label: 'Cooling Spires & Anvil Halls' },
      { biome: 'ruined_market', count: 2, label: 'Assay Bazaars & Bullion Vaults' },
      { biome: 'whispering_forest', count: 1, label: 'Deep-Shaft Rim' },
    ],
  },
  frostpeak_spire: {
    id: 'frostpeak_spire',
    name: 'The Frostpeak Spire',
    subtitle: '18-Card Poker Shoe • 12 Signature Archetypes • Boss: Skald-Vyr',
    cardCount: 12,
    shoeSize: 18,
    worldBossId: 'skald_vyr',
    themeLore:
      'High above the treeline, glacial winds howl through frost-carved watchtowers and sheer diamond chasms. Twelve alpine strongholds build toward the descent of Skald-Vyr, the Hoarfrost Wyrm—where Ice Pillar cover and footing decide every fight.',
    gameplayFocus:
      'Cover-pillar LoS & knockback positioning: Hearthfire Beacon (Freeze ward), Dragonslayer Ballista, Gale-Rider Shrine, and Frost-Ward Monolith.',
    difficultyLabel: 'Poker Deck • Skald-Vyr',
    accentColor: '#38bdf8',
    biomeMix: [
      { biome: 'sunken_courtyard', count: 4, label: 'Hoarfrost Colonnades & Ballistas' },
      { biome: 'whispering_forest', count: 3, label: 'Snow-Pine Ridges & Shrines' },
      { biome: 'mossy_cavern', count: 3, label: 'Glacial Overlooks & Beacons' },
      { biome: 'ruined_market', count: 2, label: 'Frost Outposts & Dragon Hoards' },
    ],
  },
  sunken_empire: {
    id: 'sunken_empire',
    name: 'The Sunken Empire',
    subtitle: '18-Card Poker Shoe • 12 Signature Archetypes • Boss: Brinemantle',
    cardCount: 12,
    shoeSize: 18,
    worldBossId: 'brinemantle',
    themeLore:
      'When the First Crown shattered, half the gilded marble capital sank beneath the tide. Twelve imperial strongholds and sea-walls build toward the rise of Emperor Brinemantle the Sodden—still holding court amid sunken colonnades and drowned bullion.',
    gameplayFocus:
      '12 countable Poker archetypes: Marble Colonnades, Tidal Sluices, Tier III Vault greed, and 4 Brinemantle World Echo Aces.',
    difficultyLabel: 'Poker Deck • Brinemantle',
    accentColor: '#2dd4bf',
    biomeMix: [
      { biome: 'sunken_courtyard', count: 4, label: 'Colonnades, Breakwaters & Obelisks' },
      { biome: 'ruined_market', count: 3, label: 'Gilded Exchanges & Vaults' },
      { biome: 'mossy_cavern', count: 3, label: 'Flooded Cisterns & Sluices' },
      { biome: 'whispering_forest', count: 2, label: 'Overgrown Palace Gardens' },
    ],
  },
};

/** All 4 active Poker-tier World Decks presented in the Deck Vote overlay. */
export const DECK_THEME_LIST: ThemedDeckMeta[] = [
  DECK_THEMES.emerald_weald,
  DECK_THEMES.ironpeak_delve,
  DECK_THEMES.frostpeak_spire,
  DECK_THEMES.sunken_empire,
];

/** Alias of all 4 active Poker-tier World Decks. */
export const ALL_DECK_THEMES_LIST: ThemedDeckMeta[] = [...DECK_THEME_LIST];

/**
 * Generates deterministic obstacle, spawner, resource, shrine, and chest blueprints
 * for each architectural layout archetype, or uses `spec.customLayout` when supplied.
 */
function buildDeterministicLayout(
  spec: CardSeedSpec,
  cardIndex: number
): {
  obstacles: CardObstacleBlueprint[];
  spawnerSlots: [number, number][];
  resourceNodes: CardResourceBlueprint[];
  shrineHazard: CardShrineHazardBlueprint | null;
  chestOffset: [number, number];
  authoredFeatures?: AuthoredTileFeatureBlueprint[];
} {
  if (spec.customLayout) {
    let shrineHazard: CardShrineHazardBlueprint | null = spec.customLayout.shrineHazard ?? null;
    if (spec.customLayout.shrineHazard === undefined && spec.shrineKind) {
      const sh = SHRINE_INFO[spec.shrineKind];
      shrineHazard = {
        kind: spec.shrineKind,
        name: sh.name,
        description: sh.description,
        x: 0,
        z: 0,
        radius: sh.radius,
        isHazard: sh.isHazard,
      };
    }
    return {
      obstacles: spec.customLayout.obstacles.map((o) => ({ ...o })),
      spawnerSlots: spec.customLayout.spawnerSlots
        .slice(0, Math.max(1, spec.spawnerCount))
        .map(([sx, sz]) => [sx, sz] as [number, number]),
      resourceNodes: spec.customLayout.resourceNodes.map((r) => ({ ...r })),
      shrineHazard: shrineHazard ? { ...shrineHazard } : null,
      chestOffset: spec.customLayout.chestOffset
        ? [spec.customLayout.chestOffset[0], spec.customLayout.chestOffset[1]]
        : [0, -5.5],
      ...(spec.customLayout.authoredFeatures
        ? {
            authoredFeatures: spec.customLayout.authoredFeatures.map((af) => ({
              ...af,
              ...(af.targetOffset
                ? { targetOffset: [af.targetOffset[0], af.targetOffset[1]] as [number, number] }
                : {}),
            })),
          }
        : {}),
    };
  }
  const b = BIOME_DEFAULTS[spec.biome];
  const obstacles: CardObstacleBlueprint[] = [];
  let spawnerSlots: [number, number][] = [];
  let resourceCoords: [number, number][] = [];
  let shrineCoord: [number, number] = [0, 0];
  let chestOffset: [number, number] = [0, -5.5];

  const pushObs = (x: number, z: number, kind: ObstacleData['kind'], scale = 1.15) => {
    const r = defaultObstacleRadius(kind);
    obstacles.push({
      x: scale48To64(x, r * scale),
      z: scale48To64(z, r * scale),
      radius: r,
      kind,
      scale,
    });
  };

  switch (spec.pattern) {
    case 'crossroads_glade':
      // Wide 4-corner clusters leaving broad 14-unit cardinal avenues
      pushObs(-12.5, -12.5, b.obsPrimary, 1.35);
      pushObs(-15.5, -9.2, b.obsSecondary, 1.05);
      pushObs(12.5, -12.5, b.obsPrimary, 1.3);
      pushObs(15.2, -9.4, b.obsSecondary, 1.0);
      pushObs(-12.5, 12.5, b.obsPrimary, 1.28);
      pushObs(-9.5, 15.2, b.obsSecondary, 1.05);
      pushObs(12.5, 12.5, b.obsPrimary, 1.35);
      pushObs(9.2, 15.4, b.obsAccent, 1.05);
      spawnerSlots = [
        [-10.5, 9.5],
        [10.5, -9.5],
        [10.5, 9.5],
      ];
      resourceCoords = [
        [-14.0, -4.5],
        [14.0, 4.5],
      ];
      shrineCoord = [0, 0];
      chestOffset = [0, -7.2];
      break;

    case 'amphitheater':
      // Circular ring of cover around a dramatic central arena
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI) / 3 + Math.PI / 6;
        const r = 11.8;
        pushObs(
          Number((Math.cos(ang) * r).toFixed(1)),
          Number((Math.sin(ang) * r).toFixed(1)),
          i % 2 === 0 ? b.obsPrimary : b.obsSecondary,
          1.22
        );
      }
      pushObs(-16.0, -14.0, b.obsAccent, 1.05);
      pushObs(16.0, 14.0, b.obsAccent, 1.05);
      spawnerSlots = [
        [0, -14.8],
        [13.5, 8.0],
        [-13.5, 8.0],
      ];
      resourceCoords = [
        [-15.5, 0],
        [15.5, 0],
      ];
      shrineCoord = [0, 0];
      chestOffset = [5.2, 5.2];
      break;

    case 'twin_promenade':
      // Parallel flanking cover lines creating crisp ranged sightlines
      pushObs(-8.5, -11.5, b.obsPrimary, 1.25);
      pushObs(8.5, -11.5, b.obsPrimary, 1.25);
      pushObs(-8.5, 0.5, b.obsSecondary, 1.15);
      pushObs(8.5, 0.5, b.obsSecondary, 1.15);
      pushObs(-8.5, 11.5, b.obsPrimary, 1.25);
      pushObs(8.5, 11.5, b.obsPrimary, 1.25);
      pushObs(-15.8, -6.0, b.obsAccent, 1.0);
      pushObs(15.8, 6.0, b.obsAccent, 1.0);
      spawnerSlots = [
        [-14.5, 12.5],
        [14.5, -12.5],
        [0, 13.5],
      ];
      resourceCoords = [
        [-14.5, -13.0],
        [14.5, 13.0],
      ];
      shrineCoord = [0, -3.5];
      chestOffset = [0, 4.8];
      break;

    case 'shrine_hollow':
      // Protective crescent sheltering a central shrine/resource oasis
      pushObs(-11.0, -11.5, b.obsPrimary, 1.32);
      pushObs(11.0, -11.5, b.obsPrimary, 1.32);
      pushObs(-14.8, 2.5, b.obsPrimary, 1.25);
      pushObs(14.8, 2.5, b.obsPrimary, 1.25);
      pushObs(-9.5, 14.0, b.obsSecondary, 1.15);
      pushObs(9.5, 14.0, b.obsSecondary, 1.15);
      pushObs(-5.8, -5.8, b.obsAccent, 1.0);
      pushObs(5.8, -5.8, b.obsAccent, 1.0);
      spawnerSlots = [
        [-13.0, -13.5],
        [13.0, 13.5],
        [13.0, -13.5],
      ];
      resourceCoords = [
        [-7.2, 6.8],
        [7.2, 6.8],
        [0, 12.5],
      ];
      shrineCoord = [0, 0];
      chestOffset = [0, -9.2];
      break;

    case 'quarry_terrace':
      // Diagonal staggered rocky terraces with flanking ambush alcoves
      pushObs(-13.5, -10.5, b.obsPrimary, 1.38);
      pushObs(-5.5, -13.5, b.obsSecondary, 1.18);
      pushObs(13.5, 10.5, b.obsPrimary, 1.38);
      pushObs(5.5, 13.5, b.obsSecondary, 1.18);
      pushObs(11.5, -11.5, b.obsPrimary, 1.25);
      pushObs(-11.5, 11.5, b.obsPrimary, 1.25);
      pushObs(0, -1.5, b.obsAccent, 1.1);
      spawnerSlots = [
        [13.5, -4.5],
        [-13.5, 4.5],
        [0, 14.2],
      ];
      resourceCoords = [
        [9.5, -14.8],
        [-9.5, 14.8],
      ];
      shrineCoord = [-4.2, -3.2];
      chestOffset = [5.8, 4.2];
      break;

    case 'l_bend_overlook':
      // Asymmetric sweeping flank bend ideal for NE/SW diagonal connectors
      pushObs(-13.5, -13.5, b.obsPrimary, 1.42);
      pushObs(-9.0, -14.8, b.obsSecondary, 1.12);
      pushObs(-14.8, -8.5, b.obsSecondary, 1.12);
      pushObs(13.0, 12.8, b.obsPrimary, 1.35);
      pushObs(14.5, -11.0, b.obsPrimary, 1.22);
      pushObs(-11.5, 13.8, b.obsPrimary, 1.22);
      pushObs(4.5, -4.5, b.obsAccent, 1.05);
      spawnerSlots = [
        [12.5, -13.0],
        [-12.5, 12.5],
        [13.0, 5.5],
      ];
      resourceCoords = [
        [-6.5, -6.5],
        [12.5, 12.0],
      ];
      shrineCoord = [-4.5, 4.5];
      chestOffset = [6.2, -7.8];
      break;

    case 'cloister_ring':
      // Four grand monument pillars framing an open inner courtyard
      pushObs(-8.2, -8.2, b.obsPrimary, 1.28);
      pushObs(8.2, -8.2, b.obsPrimary, 1.28);
      pushObs(-8.2, 8.2, b.obsPrimary, 1.28);
      pushObs(8.2, 8.2, b.obsPrimary, 1.28);
      pushObs(-16.0, -14.5, b.obsSecondary, 1.18);
      pushObs(16.0, -14.5, b.obsSecondary, 1.18);
      pushObs(-16.0, 14.5, b.obsSecondary, 1.18);
      pushObs(16.0, 14.5, b.obsSecondary, 1.18);
      spawnerSlots = [
        [-14.5, 0],
        [14.5, 0],
        [0, 14.5],
      ];
      resourceCoords = [
        [0, -13.5],
        [13.5, 11.0],
      ];
      shrineCoord = [0, 0];
      chestOffset = [0, 6.2];
      break;

    case 'bazaar_plaza':
    default:
      // Staggered market stalls & braziers with rich gold/relic nooks
      pushObs(-11.8, -9.8, b.obsPrimary, 1.25);
      pushObs(11.8, -9.8, b.obsPrimary, 1.25);
      pushObs(-11.8, 9.8, b.obsPrimary, 1.25);
      pushObs(11.8, 9.8, b.obsPrimary, 1.25);
      pushObs(-15.5, 0, b.obsSecondary, 1.1);
      pushObs(15.5, 0, b.obsSecondary, 1.1);
      pushObs(-5.5, -5.5, b.obsAccent, 1.0);
      pushObs(5.5, 5.5, b.obsAccent, 1.0);
      spawnerSlots = [
        [-12.0, 14.5],
        [12.0, -14.5],
        [13.5, 13.5],
      ];
      resourceCoords = [
        [-14.5, -14.0],
        [14.5, 14.0],
        [0, -12.5],
      ];
      shrineCoord = [0, 0];
      chestOffset = [-4.8, 5.2];
      break;
  }

  const resMeta = RESOURCE_INFO[spec.resourceKind];
  const resourceNodes: CardResourceBlueprint[] = resourceCoords.map(([rx, rz], idx) => ({
    kind: spec.resourceKind,
    name: resMeta.name,
    x: scale48To64(rx, 1.5),
    z: scale48To64(rz, 1.5),
    value: resMeta.baseValue + ((cardIndex + idx) % 3) * 8,
  }));

  let shrineHazard: CardShrineHazardBlueprint | null = null;
  if (spec.shrineKind) {
    const sh = SHRINE_INFO[spec.shrineKind];
    shrineHazard = {
      kind: spec.shrineKind,
      name: sh.name,
      description: sh.description,
      x: scale48To64(shrineCoord[0], sh.radius),
      z: scale48To64(shrineCoord[1], sh.radius),
      radius: sh.radius,
      isHazard: sh.isHazard,
    };
  }

  return {
    obstacles,
    spawnerSlots: spawnerSlots
      .slice(0, Math.max(1, spec.spawnerCount))
      .map(([sx, sz]) => [scale48To64(sx, 2.0), scale48To64(sz, 2.0)] as [number, number]),
    resourceNodes,
    shrineHazard,
    chestOffset: [scale48To64(chestOffset[0], 1.5), scale48To64(chestOffset[1], 1.5)],
  };
}

function buildEdgeFeatures(spec: CardSeedSpec): Record<CardinalDir, EdgeFeatureKind> {
  const b = BIOME_DEFAULTS[spec.biome];
  const base: Record<CardinalDir, EdgeFeatureKind> = {
    N: spec.exits.includes('N') ? b.secondaryEdge : b.primaryEdge,
    E: spec.exits.includes('E') ? b.secondaryEdge : b.primaryEdge,
    S: spec.exits.includes('S') ? b.secondaryEdge : b.primaryEdge,
    W: spec.exits.includes('W') ? b.secondaryEdge : b.primaryEdge,
  };
  if (spec.edgeOverride) {
    return { ...base, ...spec.edgeOverride };
  }
  return base;
}

const MID_DYNAMIC_LABELS: Record<TileMidGameDynamic, string> = {
  none: 'Frontier Ground',
  vein_rebloom: 'Mid: Resource Re-Bloom (+gold/XP every 70s)',
  war_forge_aura: 'Mid: War-Forge Aura (+Might while inside)',
  sanctum_wellspring: 'Mid: Wellspring (+5 HP/s & -35% CDs)',
  champion_bounty: 'Mid: Armored Champion Bounty (+80g / +200 pts)',
  frontier_supply_refresh: 'Act 2 Shift: Supply Refresh (Resource vein re-bloom & shrine reset)',
  frontier_slipstream_surge: 'Act 2 Shift: Slipstream Surge (Crossroads haste pulse & wind vane)',
  frontier_choke_auto_arm: 'Act 2 Shift: Toll-Boom Auto-Arm (Choke gate arms at 270s)',
  frontier_vault_guard_wave: 'Act 2 Shift: Vault Guard Wave (+1 Tier III Warden & Relic Re-stock)',
  frontier_gauntlet_overcharge: 'Act 2 Shift: Proving Surge (Obelisk reset & arena Might pulse)',
};

const LATE_DYNAMIC_LABELS: Record<TileLateGameDynamic, string> = {
  none: 'Standard Corridor',
  crown_reliquary: 'Late: Crown Reliquary (+150g / +350 pts Vault)',
  // Whispering Weald Aces
  boss_bane_obelisk: 'Late: Boss-Bane Obelisk (+25% Damage to Grommak)',
  abyssal_wardstone: 'Late: Abyssal Wardstone (Collapse Fog Safe-Corridor)',
  slipstream_conduit: 'Late: Slipstream Conduit (Respawn-to-Crucible Haste)',
  war_forge_crucible: 'Late: War-Forge Crucible (Crucible Shield & Hazard Ward)',
  // Ironpeak Delve Aces
  obsidian_cooling_spire: 'Late: Obsidian Cooling Spire (50% Resistance to Balgorath Magma)',
  magma_siphon_forge: 'Late: Magma-Siphon Forge (Forward Shop & Fire-Shred vs. Balgorath)',
  deep_shaft_lift: 'Late: Deep-Shaft Lift (Respawn-to-Crucible Haste)',
  runic_ward_pillar: 'Late: Runic Ward-Pillar (Collapse Fog Safe-Corridor)',
  // Frostpeak Spire Aces
  hearthfire_beacon: 'Late: Hearthfire Beacon (Forward Shop & Freeze-Immune Warmth Aura)',
  dragonslayer_ballista: 'Late: Dragonslayer Ballista (Harpoon % HP & Stagger vs. Skald-Vyr)',
  gale_rider_shrine: 'Late: Gale-Rider Shrine (Knockback Resist & Respawn Haste)',
  frost_ward_monolith: 'Late: Frost-Ward Monolith (Collapse Fog Safe-Corridor)',
  // Sunken Empire Aces
  gilt_exchequer: 'Late: Gilt Exchequer (Forward Shop & -50% Gilded Tithe Damage)',
  harbor_breakwater: 'Late: Harbor Breakwater (80% Knockback Resist & Tidal Chill Immunity)',
  lighthouse_of_the_lost: 'Late: Lighthouse of the Lost (Respawn-to-Crucible Haste)',
  seawall_obelisk: 'Late: Seawall Obelisk (Collapse Fog Safe-Corridor)',
};

function resolveFrontierAct2Dynamic(spec: CardSeedSpec): TileMidGameDynamic {
  if (spec.explicitMidDynamic && spec.explicitMidDynamic !== 'none') {
    return spec.explicitMidDynamic;
  }
  if (spec.pokerRole === 'face_geometry') {
    if (spec.exits.length === 1 || spec.forceDangerTier === 3) {
      return 'frontier_vault_guard_wave';
    }
    if (spec.exits.length === 2) {
      return 'frontier_choke_auto_arm';
    }
    if (spec.exits.length === 4) {
      return 'frontier_slipstream_surge';
    }
    return 'frontier_gauntlet_overcharge';
  }
  return 'frontier_supply_refresh';
}

function resolveTileDynamics(
  spec: CardSeedSpec,
  idx: number
): {
  tier: TileTier;
  midGameDynamic: TileMidGameDynamic;
  midGameLabel: string;
  lateGameDynamic: TileLateGameDynamic;
  lateGameLabel: string;
} {
  if (spec.explicitTier) {
    const mid =
      spec.explicitTier === 'frontier'
        ? resolveFrontierAct2Dynamic(spec)
        : (spec.explicitMidDynamic ?? 'none');
    const late = spec.explicitLateDynamic ?? 'none';
    return {
      tier: spec.explicitTier,
      midGameDynamic: mid,
      midGameLabel: MID_DYNAMIC_LABELS[mid],
      lateGameDynamic: late,
      lateGameLabel: LATE_DYNAMIC_LABELS[late],
    };
  }

  // Fallback for modular specs that omit explicitTier
  const isLandmark = spec.pokerRole === 'ace_landmark';
  if (!isLandmark) {
    const mid = resolveFrontierAct2Dynamic(spec);
    return {
      tier: 'frontier',
      midGameDynamic: mid,
      midGameLabel: MID_DYNAMIC_LABELS[mid],
      lateGameDynamic: 'none',
      lateGameLabel: LATE_DYNAMIC_LABELS.none,
    };
  }

  const midPool: TileMidGameDynamic[] = [
    'vein_rebloom',
    'war_forge_aura',
    'sanctum_wellspring',
    'champion_bounty',
  ];
  const midGameDynamic = spec.explicitMidDynamic ?? midPool[idx % midPool.length];
  const lateGameDynamic = spec.explicitLateDynamic ?? 'crown_reliquary';
  return {
    tier: 'landmark',
    midGameDynamic,
    midGameLabel: MID_DYNAMIC_LABELS[midGameDynamic],
    lateGameDynamic,
    lateGameLabel: LATE_DYNAMIC_LABELS[lateGameDynamic],
  };
}

function compileDeck(
  deckId: DeckThemeId,
  specs: CardSeedSpec[],
  customLayouts?: Record<string, CustomCardLayout>
): TileCardDefinition[] {
  return specs.map((spec, idx) => {
    const cardNumber = idx + 1;
    const numStr = String(cardNumber).padStart(2, '0');
    const baseId = `${deckId}_${numStr}`;
    const resolvedLayout =
      spec.customLayout ?? customLayouts?.[baseId] ?? customLayouts?.[spec.name];
    const effectiveSpec = resolvedLayout ? { ...spec, customLayout: resolvedLayout } : spec;
    const b = BIOME_DEFAULTS[effectiveSpec.biome];
    const layout = buildDeterministicLayout(effectiveSpec, idx);
    const dynamics = resolveTileDynamics(effectiveSpec, idx);
    const shrineTag = layout.shrineHazard ? ` • ${layout.shrineHazard.name}` : '';
    const strategicTag =
      effectiveSpec.strategicTagOverride ??
      `${effectiveSpec.mobDensity} Mobs (${effectiveSpec.spawnerCount}) • +${effectiveSpec.bonusGold}g${shrineTag}`;

    return {
      id: baseId,
      archetypeId: baseId,
      deckId,
      cardNumber,
      copiesInShoe: effectiveSpec.copiesInShoe ?? 1,
      pokerRole: effectiveSpec.pokerRole,
      forceDangerTier: effectiveSpec.forceDangerTier,
      name: effectiveSpec.name,
      biome: effectiveSpec.biome,
      tier: dynamics.tier,
      midGameDynamic: dynamics.midGameDynamic,
      midGameLabel: dynamics.midGameLabel,
      lateGameDynamic: dynamics.lateGameDynamic,
      lateGameLabel: dynamics.lateGameLabel,
      strategicTag,
      description: `${effectiveSpec.sightlines} Drops ${layout.resourceNodes.length}x ${RESOURCE_INFO[effectiveSpec.resourceKind].name} and +${effectiveSpec.bonusGold}g discovery cache.`,
      lore: effectiveSpec.lore,
      sightlines: effectiveSpec.sightlines,
      mobDensity: effectiveSpec.mobDensity,
      baseExits: [...effectiveSpec.exits],
      edgeFeatures: buildEdgeFeatures(effectiveSpec),
      spawnerKind: b.spawnerKind,
      spawnerName: b.spawnerName,
      spawnerCount: effectiveSpec.spawnerCount,
      spawnerSlots: layout.spawnerSlots,
      bonusGoldCache: effectiveSpec.bonusGold,
      obstacles: layout.obstacles,
      resourceNodes: layout.resourceNodes,
      shrineHazard: layout.shrineHazard,
      chestOffset: layout.chestOffset,
      accentColor: b.accentColor,
      centrepieceKind: effectiveSpec.centrepieceKind,
      cardArchitecture: effectiveSpec.cardArchitecture,
      ...(layout.authoredFeatures ? { authoredFeatures: layout.authoredFeatures } : {}),
    };
  });
}

function cloneCardDefinition(card: TileCardDefinition): TileCardDefinition {
  return {
    ...card,
    baseExits: [...card.baseExits],
    edgeFeatures: { ...card.edgeFeatures },
    spawnerSlots: card.spawnerSlots.map(([x, z]) => [x, z] as [number, number]),
    obstacles: card.obstacles.map((o) => ({ ...o })),
    resourceNodes: card.resourceNodes.map((r) => ({ ...r })),
    shrineHazard: card.shrineHazard ? { ...card.shrineHazard } : null,
    chestOffset: [card.chestOffset[0], card.chestOffset[1]],
    ...(card.authoredFeatures
      ? {
          authoredFeatures: card.authoredFeatures.map((af) => ({
            ...af,
            ...(af.targetOffset
              ? { targetOffset: [af.targetOffset[0], af.targetOffset[1]] as [number, number] }
              : {}),
          })),
        }
      : {}),
  };
}

function compileDeckTwinBCards(
  specs: CardSeedSpec[],
  baseCards: TileCardDefinition[]
): Map<string, TileCardDefinition> {
  const map = new Map<string, TileCardDefinition>();
  for (let idx = 0; idx < specs.length; idx++) {
    const spec = specs[idx];
    const baseCard = baseCards[idx];
    if ((spec.copiesInShoe ?? 1) < 2 || !spec.twinCopySpec) continue;

    const baseLayout: CustomCardLayout = {
      obstacles: baseCard.obstacles,
      spawnerSlots: baseCard.spawnerSlots,
      resourceNodes: baseCard.resourceNodes,
      shrineHazard: baseCard.shrineHazard,
      chestOffset: baseCard.chestOffset,
      ...(baseCard.authoredFeatures ? { authoredFeatures: baseCard.authoredFeatures } : {}),
    };
    const twinLayout = buildTwinBLayout(baseLayout, baseCard.baseExits, spec.twinCopySpec);
    const twinResName =
      twinLayout.resourceNodes[0]?.name ?? RESOURCE_INFO[spec.twinCopySpec.resourceKind].name;
    const twinCard: TileCardDefinition = {
      ...baseCard,
      id: `${baseCard.id}_b`,
      archetypeId: baseCard.archetypeId || baseCard.id,
      copyVariant: 'b',
      // CRITICAL: baseExits & pokerRole remain 100% identical to _a for Poker deck counting.
      baseExits: [...baseCard.baseExits],
      pokerRole: baseCard.pokerRole,
      description: `${spec.sightlines} Drops ${twinLayout.resourceNodes.length}x ${twinResName} and +${spec.bonusGold}g discovery cache.`,
      obstacles: twinLayout.obstacles,
      spawnerSlots: twinLayout.spawnerSlots.slice(0, Math.max(1, spec.spawnerCount)),
      resourceNodes: twinLayout.resourceNodes,
      shrineHazard: twinLayout.shrineHazard ?? null,
      chestOffset: twinLayout.chestOffset ?? [baseCard.chestOffset[0], baseCard.chestOffset[1]],
      ...(twinLayout.authoredFeatures ? { authoredFeatures: twinLayout.authoredFeatures } : {}),
    };
    map.set(baseCard.id, twinCard);
  }
  return map;
}

export const THEMED_DECK_CARDS: Record<DeckThemeId, TileCardDefinition[]> = {
  emerald_weald: compileDeck('emerald_weald', EMERALD_WEALD_CARD_SPECS, EMERALD_WEALD_CUSTOM_LAYOUTS),
  ironpeak_delve: compileDeck('ironpeak_delve', IRONPEAK_DELVE_CARD_SPECS, IRONPEAK_DELVE_CUSTOM_LAYOUTS),
  frostpeak_spire: compileDeck('frostpeak_spire', FROSTPEAK_SPIRE_CARD_SPECS, FROSTPEAK_SPIRE_CUSTOM_LAYOUTS),
  sunken_empire: compileDeck('sunken_empire', SUNKEN_EMPIRE_CARD_SPECS, SUNKEN_EMPIRE_CUSTOM_LAYOUTS),
};

const THEMED_DECK_TWIN_B_CARDS: Record<DeckThemeId, Map<string, TileCardDefinition>> = {
  emerald_weald: compileDeckTwinBCards(
    EMERALD_WEALD_CARD_SPECS,
    THEMED_DECK_CARDS.emerald_weald
  ),
  ironpeak_delve: compileDeckTwinBCards(
    IRONPEAK_DELVE_CARD_SPECS,
    THEMED_DECK_CARDS.ironpeak_delve
  ),
  frostpeak_spire: compileDeckTwinBCards(
    FROSTPEAK_SPIRE_CARD_SPECS,
    THEMED_DECK_CARDS.frostpeak_spire
  ),
  sunken_empire: compileDeckTwinBCards(
    SUNKEN_EMPIRE_CARD_SPECS,
    THEMED_DECK_CARDS.sunken_empire
  ),
};

/** True only for the four shipped deck IDs (own-property check, so 'toString' etc. never pass). */
export function isKnownDeckId(deckId: unknown): deckId is DeckThemeId {
  return typeof deckId === 'string' && Object.prototype.hasOwnProperty.call(THEMED_DECK_CARDS, deckId);
}

/** Strict deck lookup. An unknown deck ID is a bug upstream (see DeckSessionManager.resolveDeckId), never a fallback. */
export function getDeckCards(deckId: DeckThemeId): TileCardDefinition[] {
  if (!isKnownDeckId(deckId)) {
    throw new Error(`[DECK_UNKNOWN] No such deck: ${String(deckId)}`);
  }
  return THEMED_DECK_CARDS[deckId];
}

/**
 * Expands a deck's archetype definitions into its match shoe (e.g., Whispering Weald's
 * 12 Poker archetypes -> 18-card shoe: 4x2 Workhorses + 6 Face Cards + 4x1 Aces).
 * Legacy 36-card decks have `copiesInShoe = 1` so they return all 36 cards.
 */
export function expandDeckToShoe(deckId: DeckThemeId): TileCardDefinition[] {
  const archetypes = getDeckCards(deckId);
  const twinBMap = THEMED_DECK_TWIN_B_CARDS[deckId];
  const shoe: TileCardDefinition[] = [];
  const copySuffixes = ['a', 'b', 'c', 'd'];
  for (const card of archetypes) {
    const copies = Math.max(1, card.copiesInShoe ?? 1);
    if (copies === 1) {
      shoe.push({
        ...cloneCardDefinition(card),
        archetypeId: card.archetypeId || card.id,
      });
    } else {
      for (let i = 0; i < copies; i++) {
        const suffix = copySuffixes[i] || String(i + 1);
        if (suffix === 'b') {
          const twinB = twinBMap.get(card.id);
          if (twinB) {
            shoe.push(cloneCardDefinition(twinB));
            continue;
          }
        }
        shoe.push({
          ...cloneCardDefinition(card),
          id: `${card.id}_${suffix}`,
          archetypeId: card.archetypeId || card.id,
          copyVariant: suffix === 'b' ? 'b' : 'a',
        });
      }
    }
  }
  return shoe;
}

/**
 * Draws a deterministic expedition shoe of `size` cards (default 18) from a
 * 12-archetype / 18-card Poker shoe, ensuring the opening 6 cards have >= 3 exits
 * (and at most 1 Ace) so opening drafts never dead-end and mid/late chests stay rich.
 */
export function drawMatchDeck(
  deckId: DeckThemeId,
  seed: number,
  size: number = MATCH_DECK_CONFIG.curatedDeckSize
): TileCardDefinition[] {
  const expanded = expandDeckToShoe(deckId);
  const pool = shuffleDeterministic(expanded, seed);

  const opening: TileCardDefinition[] = [];
  const rest: TileCardDefinition[] = [];
  const openingTarget = Math.min(6, size, pool.length);
  let openingAces = 0;
  const usedOpeningArchetypes = new Set<string>();

  // First pass: distinct >=3-exit non-Ace cards (Workhorses / Crossroads / Gauntlet) + at most 1 Ace
  for (const c of pool) {
    const arch = c.archetypeId || c.id;
    const canOpen =
      c.baseExits.length >= 3 &&
      !usedOpeningArchetypes.has(arch) &&
      (c.tier !== 'landmark' || openingAces < 1);
    if (opening.length < openingTarget && canOpen) {
      opening.push(c);
      usedOpeningArchetypes.add(arch);
      if (c.tier === 'landmark') openingAces++;
    } else {
      rest.push(c);
    }
  }

  // Top up opening to 6 if needed with any remaining >= 3-exit cards
  for (let i = 0; i < rest.length && opening.length < openingTarget; ) {
    if (rest[i].baseExits.length >= 3) {
      opening.push(rest.splice(i, 1)[0]);
    } else {
      i++;
    }
  }

  return [...opening, ...rest].slice(0, size);
}

function findCardInDeck(
  deckId: DeckThemeId,
  list: TileCardDefinition[],
  cardId: string
): TileCardDefinition | undefined {
  const exact = list.find((c) => c.id === cardId);
  if (exact) return exact;
  const suffixMatch = cardId.match(/_([a-d])$/);
  const baseCandidate = cardId.replace(/_[a-d]$/, '');
  if (suffixMatch?.[1] === 'b') {
    const twinB = THEMED_DECK_TWIN_B_CARDS[deckId]?.get(baseCandidate);
    if (twinB) return cloneCardDefinition(twinB);
  }
  const byBase = list.find((c) => c.id === baseCandidate || c.archetypeId === baseCandidate);
  if (byBase) {
    return {
      ...cloneCardDefinition(byBase),
      id: cardId,
      archetypeId: byBase.archetypeId || byBase.id,
      ...(suffixMatch ? { copyVariant: suffixMatch[1] === 'b' ? 'b' : 'a' } : {}),
    };
  }
  return undefined;
}

/**
 * Deck-scoped card lookup (Q3 deck isolation): a card ID from another deck never resolves.
 * Accepts shoe copy IDs (`_a`..`_d`). Throws on an unknown deck ID.
 */
export function getCardById(deckId: DeckThemeId, cardId: string): TileCardDefinition | undefined;
/**
 * Cross-deck search. Lobby preview only (no deck locked yet): the client uses it before the vote,
 * through GroundSurfaces.deckIdForCard. Server code must always use the deck-scoped overload.
 */
export function getCardById(cardId: string): TileCardDefinition | undefined;
export function getCardById(a: string, b?: string): TileCardDefinition | undefined {
  if (b !== undefined) {
    const deckId = a as DeckThemeId;
    return findCardInDeck(deckId, getDeckCards(deckId), b);
  }
  for (const [deckId, list] of Object.entries(THEMED_DECK_CARDS) as [DeckThemeId, TileCardDefinition[]][]) {
    const hit = findCardInDeck(deckId, list, a);
    if (hit) return hit;
  }
  return undefined;
}

export function cardToDraftOption(
  card: TileCardDefinition,
  instanceSuffix = ''
): PendingTileDraftOption {
  const resCount = card.resourceNodes.length;
  const resName = card.resourceNodes[0]?.name || 'Gold Cache';
  return {
    id: instanceSuffix ? `${card.id}_${instanceSuffix}` : card.id,
    cardId: card.id,
    archetypeId: card.archetypeId || card.id,
    ...(card.copyVariant ? { copyVariant: card.copyVariant } : {}),
    pokerRole: card.pokerRole,
    forceDangerTier: card.forceDangerTier,
    cardNumber: card.cardNumber,
    biome: card.biome,
    name: card.name,
    tier: card.tier,
    midGameDynamic: card.midGameDynamic,
    midGameLabel: card.midGameLabel,
    lateGameDynamic: card.lateGameDynamic,
    lateGameLabel: card.lateGameLabel,
    strategicTag: card.strategicTag,
    description: card.description,
    lore: card.lore,
    sightlines: card.sightlines,
    mobDensity: card.mobDensity,
    baseExits: [...card.baseExits],
    edgeFeatures: { ...card.edgeFeatures },
    spawnerCount: card.spawnerCount,
    spawnerName: card.spawnerName,
    bonusGoldCache: card.bonusGoldCache,
    resourceSummary: `${resCount}x ${resName} (+${card.bonusGoldCache}g)`,
    shrineHazardLabel: card.shrineHazard
      ? `${card.shrineHazard.isHazard ? 'Hazard' : 'Shrine'}: ${card.shrineHazard.name}`
      : 'Open Tactical Ground',
    accentColor: card.accentColor,
    obstacles: card.obstacles.map((o) => ({ ...o })),
    resourceNodes: card.resourceNodes.map((r) => ({ ...r })),
    shrineHazard: card.shrineHazard ? { ...card.shrineHazard } : null,
    spawnerSlots: card.spawnerSlots.map(([x, z]) => [x, z] as [number, number]),
    chestOffset: [card.chestOffset[0], card.chestOffset[1]],
    centrepieceKind: card.centrepieceKind,
    cardArchitecture: card.cardArchitecture,
    ...(card.authoredFeatures
      ? {
          authoredFeatures: card.authoredFeatures.map((af) => ({
            ...af,
            ...(af.targetOffset
              ? { targetOffset: [af.targetOffset[0], af.targetOffset[1]] as [number, number] }
              : {}),
          })),
        }
      : {}),
  };
}
