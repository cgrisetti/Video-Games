/**
 * Shop catalog: the Fountain Shop (each team's home fountain) and the four landmark tile shops.
 *
 * Permanent upgrades are still bought with 'buy_upgrade' (tiers in protocol.ts UPGRADE_COSTS).
 * Everything else here is a consumable bought with 'buy_shop_item'. Every consumable restocks
 * per hero after RESTOCK seconds, so a hero can't stack ten potions at once.
 */
import {
  TILE_WORLD_SIZE,
  type DeckThemeId,
  type TileData,
  type TileMidGameDynamic,
  type UpgradeType,
} from './protocol.js';
import { isWorldEchoId, WORLD_ECHOES } from './worldBosses.js';

/** How close a hero must stand to buy. */
export const FOUNTAIN_SHOP_RANGE = 13.5;
export const TILE_SHOP_RANGE = 6.5;
/** How close the [F] Tile Shop prompt appears (a little wider than the buy range). */
export const TILE_SHOP_PROMPT_RANGE = 9;

export type ShopId = 'fountain' | 'war_forge' | 'wellspring' | 'vein' | 'champion';
export type ShopCategory = 'upgrade' | 'consumable' | 'tile_special';

export interface ShopItemEffect {
  heal?: number; // fraction of max HP restored at once
  cleanse?: boolean; // clears Chilled and Burning
  speed?: number; // seconds of Haste (+35% run speed)
  damage?: number; // seconds of Might (+38% damage)
  shield?: number; // seconds of Aegis (55% less damage taken)
  xp?: number; // instant XP
  resetCooldowns?: boolean; // Q, W and E come off cooldown
}

export interface ShopItemDef {
  id: string;
  name: string;
  category: ShopCategory;
  cost: number;
  /** One-line stat summary shown on the card. */
  stat: string;
  /** Longer tooltip text, in the game's comic voice. */
  flavor: string;
  /** Key into the client's SVG icon set (client/src/ui/ShopIcons.ts). */
  icon: string;
  effect: ShopItemEffect;
  /** Seconds before this hero can buy it again. */
  restock: number;
}

export interface UpgradeShopDef {
  id: string; // 'upg_damage' etc.
  upgradeType: UpgradeType;
  name: string;
  stat: string;
  flavor: string;
  icon: string;
}

export interface ShopDef {
  id: ShopId;
  title: string;
  subtitle: string;
  accent: string; // CSS colour for the header crest and card edges
  emblem: string; // header graphic icon key
  itemIds: string[];
}

export const UPGRADE_SHOP_ITEMS: UpgradeShopDef[] = [
  {
    id: 'upg_damage',
    upgradeType: 'damage',
    name: 'Forged Weaponry',
    stat: '+18% damage per tier',
    flavor: 'Pointier. Heavier. Legally distinct from a club.',
    icon: 'sword',
  },
  {
    id: 'upg_maxHp',
    upgradeType: 'maxHp',
    name: "Titan's Vitality",
    stat: '+32 max HP per tier',
    flavor: 'A hearty broth of mostly turnips and courage.',
    icon: 'heart',
  },
  {
    id: 'upg_speed',
    upgradeType: 'speed',
    name: 'Hermes Striders',
    stat: '+0.7 run speed per tier',
    flavor: 'Second-hand winged sandals. One wing works.',
    icon: 'boot',
  },
];

const FOUNTAIN_RESTOCK = 25;
const TILE_RESTOCK = 45;

export const SHOP_ITEMS: Record<string, ShopItemDef> = {
  // --- Fountain consumables ---
  haste_tonic: {
    id: 'haste_tonic',
    name: 'Haste Tonic',
    category: 'consumable',
    cost: 40,
    stat: '+35% run speed for 12s',
    flavor: 'Tastes of lightning and regret. Mostly regret.',
    icon: 'flask_green',
    effect: { speed: 12 },
    restock: FOUNTAIN_RESTOCK,
  },
  might_draught: {
    id: 'might_draught',
    name: 'Might Draught',
    category: 'consumable',
    cost: 45,
    stat: '+38% damage for 12s',
    flavor: 'Brewed by a blacksmith. Do not ask with what.',
    icon: 'flask_orange',
    effect: { damage: 12 },
    restock: FOUNTAIN_RESTOCK,
  },
  aegis_charm: {
    id: 'aegis_charm',
    name: 'Aegis Charm',
    category: 'consumable',
    cost: 50,
    stat: '55% less damage taken for 8s',
    flavor: 'A tiny shield on a string. Works better than it has any right to.',
    icon: 'shield',
    effect: { shield: 8 },
    restock: FOUNTAIN_RESTOCK,
  },
  healing_draught: {
    id: 'healing_draught',
    name: 'Healing Draught',
    category: 'consumable',
    cost: 30,
    stat: 'Heal 45% of max HP',
    flavor: 'Fountain water, bottled. Bring your own cork.',
    icon: 'flask_red',
    effect: { heal: 0.45 },
    restock: FOUNTAIN_RESTOCK,
  },

  // --- War Forge ---
  forge_whetstone: {
    id: 'forge_whetstone',
    name: 'Whetstone of Mild Peril',
    category: 'tile_special',
    cost: 55,
    stat: '+38% damage for 20s',
    flavor: 'Sharpens anything. Including fingers.',
    icon: 'whetstone',
    effect: { damage: 20 },
    restock: TILE_RESTOCK,
  },
  forge_battle_brew: {
    id: 'forge_battle_brew',
    name: 'Battle Fury Brew',
    category: 'tile_special',
    cost: 80,
    stat: '+38% damage and +35% speed for 12s',
    flavor: 'Quenched in the forge barrel. Steams when you shout.',
    icon: 'tankard',
    effect: { damage: 12, speed: 12 },
    restock: TILE_RESTOCK,
  },
  forge_spare_anvil: {
    id: 'forge_spare_anvil',
    name: 'Spare Anvil (Worn as Hat)',
    category: 'tile_special',
    cost: 60,
    stat: '55% less damage taken for 10s',
    flavor: 'Heavy. Dented. Fashionable in certain villages.',
    icon: 'anvil',
    effect: { shield: 10 },
    restock: TILE_RESTOCK,
  },

  // --- Wellspring ---
  well_clean_water: {
    id: 'well_clean_water',
    name: 'Mostly Clean Water',
    category: 'tile_special',
    cost: 35,
    stat: 'Heal 60% of max HP',
    flavor: 'Only one frog was in it. We think.',
    icon: 'droplet',
    effect: { heal: 0.6 },
    restock: TILE_RESTOCK,
  },
  well_second_wind: {
    id: 'well_second_wind',
    name: 'Bottled Second Wind',
    category: 'tile_special',
    cost: 75,
    stat: 'Full heal and clear Chill and Burn',
    flavor: 'Uncork, inhale, feel smug.',
    icon: 'bottle_wind',
    effect: { heal: 1, cleanse: true },
    restock: TILE_RESTOCK,
  },
  well_bath_salts: {
    id: 'well_bath_salts',
    name: 'Restorative Bath Salts',
    category: 'tile_special',
    cost: 55,
    stat: 'Heal 30% and 55% less damage for 6s',
    flavor: 'Lavender, sea salt and a faint whiff of troll.',
    icon: 'salts',
    effect: { heal: 0.3, shield: 6 },
    restock: TILE_RESTOCK,
  },

  // --- Vein ---
  vein_pocket_mithril: {
    id: 'vein_pocket_mithril',
    name: 'Pocket Mithril',
    category: 'tile_special',
    cost: 50,
    stat: '+90 XP',
    flavor: 'Shiny rock. Lick it for wisdom. (Do not lick it.)',
    icon: 'ore',
    effect: { xp: 90 },
    restock: TILE_RESTOCK,
  },
  vein_crystal_shard: {
    id: 'vein_crystal_shard',
    name: 'Arcane Crystal Shard',
    category: 'tile_special',
    cost: 65,
    stat: 'Q, W and E off cooldown',
    flavor: 'Hums a little tune. The tune is "do it again".',
    icon: 'crystal',
    effect: { resetCooldowns: true },
    restock: TILE_RESTOCK,
  },
  vein_ore_boots: {
    id: 'vein_ore_boots',
    name: 'Ore-Studded Boots',
    category: 'tile_special',
    cost: 45,
    stat: '+35% run speed for 20s',
    flavor: 'Heavier boots, somehow faster. Miners refuse to explain.',
    icon: 'pickaxe',
    effect: { speed: 20 },
    restock: TILE_RESTOCK,
  },

  // --- Champion ---
  champ_pauldrons: {
    id: 'champ_pauldrons',
    name: 'Gilded Pauldrons',
    category: 'tile_special',
    cost: 70,
    stat: '55% less damage taken for 12s',
    flavor: 'Once worn by a champion. Then by his horse.',
    icon: 'pauldron',
    effect: { shield: 12 },
    restock: TILE_RESTOCK,
  },
  champ_brag_ribbon: {
    id: 'champ_brag_ribbon',
    name: 'Brag Ribbon',
    category: 'tile_special',
    cost: 85,
    stat: '+38% damage and +35% speed for 15s',
    flavor: 'First Prize, Most Adequate Hero. Wear it loudly.',
    icon: 'ribbon',
    effect: { damage: 15, speed: 15 },
    restock: TILE_RESTOCK,
  },
  champ_half_portion: {
    id: 'champ_half_portion',
    name: "Hero's Half-Portion",
    category: 'tile_special',
    cost: 40,
    stat: 'Heal 50% of max HP',
    flavor: "The champion ate the other half. He's not sorry.",
    icon: 'drumstick',
    effect: { heal: 0.5 },
    restock: TILE_RESTOCK,
  },

  // --- Per-deck Landmark Signature Consumables ---
  weald_briar_tonic: {
    id: 'weald_briar_tonic',
    name: 'Briar-Root Elixir',
    category: 'tile_special',
    cost: 65,
    stat: 'Heal 40% max HP and +35% speed for 12s',
    flavor: 'Steeped in Whispering Weald moss. Side effects include mild photosynthesizing.',
    icon: 'flask_green',
    effect: { heal: 0.4, speed: 12 },
    restock: TILE_RESTOCK,
  },
  ironpeak_cinder_draught: {
    id: 'ironpeak_cinder_draught',
    name: 'Slag-Kettle Reserve',
    category: 'tile_special',
    cost: 75,
    stat: '+38% damage for 16s and clear Chill and Burn',
    flavor: 'Dwarven blast-furnace cordial. Clears frostbite, singes eyebrows.',
    icon: 'flask_orange',
    effect: { damage: 16, cleanse: true },
    restock: TILE_RESTOCK,
  },
  frostpeak_hearth_flask: {
    id: 'frostpeak_hearth_flask',
    name: 'Hearth-Spire Cocoa',
    category: 'tile_special',
    cost: 70,
    stat: '55% less damage for 10s and clear Chill and Burn',
    flavor: 'Boiled above a dragonslayer brazier. Melts icicles off your boots.',
    icon: 'bottle_wind',
    effect: { shield: 10, cleanse: true },
    restock: TILE_RESTOCK,
  },
  sunken_brine_ambrosia: {
    id: 'sunken_brine_ambrosia',
    name: "Exchequer's Gilded Tonic",
    category: 'tile_special',
    cost: 80,
    stat: '+100 XP and Q, W and E off cooldown',
    flavor: 'Dredged from the imperial treasury. Smells faintly of kelp and tax evasion.',
    icon: 'crystal',
    effect: { xp: 100, resetCooldowns: true },
    restock: TILE_RESTOCK,
  },
};

export const SHOPS: Record<ShopId, ShopDef> = {
  fountain: {
    id: 'fountain',
    title: 'Sanctum Fountain Shop',
    subtitle: 'Bank your gold, empower your hero',
    accent: '#d4a857',
    emblem: 'fountain',
    itemIds: ['healing_draught', 'haste_tonic', 'might_draught', 'aegis_charm'],
  },
  war_forge: {
    id: 'war_forge',
    title: 'The Overheated Forge',
    subtitle: 'Weapons sharpened. Safety not guaranteed.',
    accent: '#f97316',
    emblem: 'anvil',
    itemIds: ['forge_whetstone', 'forge_battle_brew', 'forge_spare_anvil'],
  },
  wellspring: {
    id: 'wellspring',
    title: 'The Suspicious Wellspring',
    subtitle: 'Healing waters. Probably.',
    accent: '#38bdf8',
    emblem: 'droplet',
    itemIds: ['well_clean_water', 'well_second_wind', 'well_bath_salts'],
  },
  vein: {
    id: 'vein',
    title: 'The Gem-Vein Bazaar',
    subtitle: 'Fresh from the rock. Still a bit rocky.',
    accent: '#a78bfa',
    emblem: 'crystal',
    itemIds: ['vein_pocket_mithril', 'vein_crystal_shard', 'vein_ore_boots'],
  },
  champion: {
    id: 'champion',
    title: "The Champion's Trophy Tent",
    subtitle: 'Second-hand glory at first-hand prices',
    accent: '#fbbf24',
    emblem: 'ribbon',
    itemIds: ['champ_pauldrons', 'champ_brag_ribbon', 'champ_half_portion'],
  },
};

export const DECK_SIGNATURE_SHOP_ITEMS: Record<DeckThemeId, string> = {
  emerald_weald: 'weald_briar_tonic',
  ironpeak_delve: 'ironpeak_cinder_draught',
  frostpeak_spire: 'frostpeak_hearth_flask',
  sunken_empire: 'sunken_brine_ambrosia',
};

export type LandmarkShopId = Exclude<ShopId, 'fountain'>;

export interface DeckShopConfig extends ShopDef {
  deckId: DeckThemeId | null;
  realmLabel?: string;
  signatureItemId?: string;
}

interface LandmarkPresentationOverride {
  title: string;
  subtitle: string;
  accent: string;
  emblem: string;
  realmLabel: string;
}

const DECK_LANDMARK_PRESENTATION: Record<
  DeckThemeId,
  Record<LandmarkShopId, LandmarkPresentationOverride>
> = {
  emerald_weald: {
    war_forge: {
      title: 'The Root-Bound Foundry',
      subtitle: 'Briar-charcoal bellows. Hammers occasionally sprout leaves.',
      accent: '#4ade80',
      emblem: 'anvil',
      realmLabel: 'Whispering Weald',
    },
    wellspring: {
      title: 'Moonwell Cloister Basin',
      subtitle: 'Sylvan spring water. Only mild glowing side-effects.',
      accent: '#34d399',
      emblem: 'droplet',
      realmLabel: 'Whispering Weald',
    },
    vein: {
      title: 'Moss-Vein Assay',
      subtitle: 'Freshly dug from beneath ancient roots.',
      accent: '#a3e635',
      emblem: 'crystal',
      realmLabel: 'Whispering Weald',
    },
    champion: {
      title: 'The Stag-Crown Pavilion',
      subtitle: 'Second-hand forest glory at first-hand prices.',
      accent: '#fbbf24',
      emblem: 'ribbon',
      realmLabel: 'Whispering Weald',
    },
  },
  ironpeak_delve: {
    war_forge: {
      title: 'The Magma-Siphon Forge',
      subtitle: 'Volcanic draft included. Mind the molten puddles.',
      accent: '#f97316',
      emblem: 'anvil',
      realmLabel: 'Ironpeak Delve',
    },
    wellspring: {
      title: 'Slag-Quench Cistern',
      subtitle: 'Lukewarm cooling runoff. Surprisingly restorative.',
      accent: '#fb923c',
      emblem: 'droplet',
      realmLabel: 'Ironpeak Delve',
    },
    vein: {
      title: 'Deep-Shaft Bullion Exchange',
      subtitle: 'Mithril chips, assay weights, and dubious dwarven receipts.',
      accent: '#f59e0b',
      emblem: 'ore',
      realmLabel: 'Ironpeak Delve',
    },
    champion: {
      title: "The Iron King's Trophy Vault",
      subtitle: 'Heavy pauldrons sized for stubborn dwarves.',
      accent: '#ea580c',
      emblem: 'pauldron',
      realmLabel: 'Ironpeak Delve',
    },
  },
  frostpeak_spire: {
    war_forge: {
      title: 'The Hearthfire Armory',
      subtitle: 'Forged beside a dragonslayer brazier. Thaw-tested steel.',
      accent: '#38bdf8',
      emblem: 'anvil',
      realmLabel: 'Frostpeak Spire',
    },
    wellspring: {
      title: 'Glacial Hot-Spring',
      subtitle: 'Steaming alpine basin. Towels sold separately.',
      accent: '#60a5fa',
      emblem: 'droplet',
      realmLabel: 'Frostpeak Spire',
    },
    vein: {
      title: 'Rime-Crystal Outpost',
      subtitle: 'Frost-veined quartz. Hum louder than a blizzard.',
      accent: '#818cf8',
      emblem: 'crystal',
      realmLabel: 'Frostpeak Spire',
    },
    champion: {
      title: "Wyrm-Slayer's Crest Tent",
      subtitle: 'Earned atop frozen peaks. Still frostbitten.',
      accent: '#93c5fd',
      emblem: 'ribbon',
      realmLabel: 'Frostpeak Spire',
    },
  },
  sunken_empire: {
    war_forge: {
      title: 'The Brine-Quenched Foundry',
      subtitle: 'Bronze-gilt blades tempered in tidal steam.',
      accent: '#2dd4bf',
      emblem: 'anvil',
      realmLabel: 'Sunken Empire',
    },
    wellspring: {
      title: 'Tidal Colonnade Cistern',
      subtitle: 'Slightly salty. Emperor Brinemantle insists it is artisanal.',
      accent: '#06b6d4',
      emblem: 'droplet',
      realmLabel: 'Sunken Empire',
    },
    vein: {
      title: 'The Gilded Exchequer Stall',
      subtitle: 'Dredged bullion and soaked imperial ledgers.',
      accent: '#eab308',
      emblem: 'crystal',
      realmLabel: 'Sunken Empire',
    },
    champion: {
      title: "The Drowned Court's Regalia",
      subtitle: 'Barnacle-crusted splendor. Court attendance mandatory.',
      accent: '#14b8a6',
      emblem: 'pauldron',
      realmLabel: 'Sunken Empire',
    },
  },
};

/**
 * Resolves the shop presentation and inventory for the active World Deck.
 * Falls back cleanly to base SHOPS[shopId] when deckId is omitted or shopId is 'fountain'.
 */
export function getDeckShopConfig(
  shopId: ShopId,
  deckId?: DeckThemeId | null
): DeckShopConfig {
  const base = SHOPS[shopId];
  if (shopId === 'fountain' || !deckId || !(deckId in DECK_LANDMARK_PRESENTATION)) {
    return {
      ...base,
      itemIds: [...base.itemIds],
      deckId: deckId ?? null,
    };
  }
  const landmarkId = shopId as LandmarkShopId;
  const override = DECK_LANDMARK_PRESENTATION[deckId][landmarkId];
  const signatureItemId = DECK_SIGNATURE_SHOP_ITEMS[deckId];
  return {
    id: base.id,
    title: override.title,
    subtitle: override.subtitle,
    accent: override.accent,
    emblem: override.emblem,
    realmLabel: override.realmLabel,
    signatureItemId,
    deckId,
    itemIds: [...base.itemIds, signatureItemId],
  };
}

const SHOP_BY_DYNAMIC: Partial<Record<TileMidGameDynamic, ShopId>> = {
  war_forge_aura: 'war_forge',
  sanctum_wellspring: 'wellspring',
  vein_rebloom: 'vein',
  champion_bounty: 'champion',
};

/** The themed shop a landmark tile runs, or null for ordinary tiles. */
export function getTileShopId(tile: Pick<TileData, 'tier' | 'midGameDynamic'>): ShopId | null {
  if (tile.tier !== 'landmark') return null;
  return SHOP_BY_DYNAMIC[tile.midGameDynamic] ?? null;
}

/** World position of a landmark tile's shop stall (the tile's chest spot). */
export function getTileShopAnchor(
  tile: Pick<TileData, 'gridX' | 'gridZ' | 'chestX' | 'chestZ'>
): { x: number; z: number } {
  return {
    x: tile.gridX * TILE_WORLD_SIZE + tile.chestX,
    z: tile.gridZ * TILE_WORLD_SIZE + tile.chestZ,
  };
}

/** True when a tile shop is open to this team: a landmark tile the team has claimed. */
export function isTileShopOpenFor(
  tile: Pick<TileData, 'tier' | 'midGameDynamic' | 'owner' | 'collapseState'>,
  team: string
): boolean {
  return getTileShopId(tile) !== null && tile.owner === team && tile.collapseState !== 'collapsed';
}

/** True when a landmark tile also acts as a Forward Upgrade Shop for permanent stat upgrades in Acts 1-2. */
export function isForwardUpgradeShopTile(
  tile: Pick<TileData, 'tier' | 'midGameDynamic' | 'lateGameDynamic'>
): boolean {
  if (tile.tier !== 'landmark') return false;
  if (isWorldEchoId(tile.lateGameDynamic) && WORLD_ECHOES[tile.lateGameDynamic].capabilities.forwardShop) {
    return true;
  }
  return getTileShopId(tile) === 'war_forge';
}
