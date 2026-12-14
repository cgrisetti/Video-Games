/**
 * Wave B Core Card Specialists & Alistair/Cecil Subtitle-First Discovery Cues.
 *
 * Design Guardrails:
 * - Knizia + Riot Lean Core: 5 unmistakable specialists reusing existing Meshy rigs
 *   (`orc`, `miniboss_ogre`, `goblin_archer`, `goblin`) — ZERO new `.glb` files.
 * - 100% IP-safe Victorian-brass + 1980s Larry Elmore satire (audited against Critic #11).
 * - Safe-lane protection via `aggroMode` (`standard` | `toll_ring` | `brush_watcher`).
 * - Strictly ZERO hardcoded/patchable balance numbers, percentages, durations, or gold
 *   amounts in Alistair & Cecil discovery cue text, strictly gender-neutral pronouns,
 *   and zero markdown formatting.
 */
import {
  PLACECRAFT_NARRATOR_DEFAULTS,
  type NarratorScriptCue,
} from '../narratorTypes.js';
import type { EnemyType, SpecialEnemyId } from '../protocol.js';

export type { SpecialEnemyId };

export const SPECIAL_ENEMY_IDS: readonly SpecialEnemyId[] = [
  'toll_keeper',
  'vault_bailiff',
  'gamekeeper',
  'safety_sapper',
  'traffic_warden',
] as const;

export type SpecialEnemyRigKind = Extract<
  EnemyType,
  'orc' | 'miniboss_ogre' | 'goblin_archer' | 'goblin'
>;

export type SpecialEnemyAggroMode = 'standard' | 'toll_ring' | 'brush_watcher';

export type SpecialEnemyBehaviorId =
  | 'choke_bulwark'
  | 'vault_forecloser'
  | 'brush_flusher'
  | 'hazard_sapper'
  | 'rotary_warden';

export interface SpecialEnemySpec {
  readonly id: SpecialEnemyId;
  /** Existing Meshy rig reused by this specialist (zero new .glb files). */
  readonly baseKind: SpecialEnemyRigKind;
  /** Aggro discipline protecting safe lanes from ambient combat bloat. */
  readonly aggroMode: SpecialEnemyAggroMode;
  /** Maximum aggro acquisition radius in world units. */
  readonly aggroRadius: number;
  /** Tier-scaled HP multiplier relative to its base mob kind. */
  readonly hpMult: number;
  /** Ground telegraph windup duration in seconds before signature move lands. */
  readonly telegraphSec: number;
  /** Cooldown between signature ability casts in seconds. */
  readonly cooldownSec: number;
  /** Behavior module key consumed by server/src/game/specialEnemyAI.ts. */
  readonly behaviorId: SpecialEnemyBehaviorId;
  /** Socket-kit key consumed by client/src/entities/EnemyGearSockets.ts. */
  readonly socketKit: SpecialEnemyId;
  /** Painterly bone-socketed prop pieces mounted onto HEAD / SPINE2 / ARMS / HANDS. */
  readonly socketProps: readonly string[];
  /** Signature telegraphed move name for tooltips & floating callouts. */
  readonly signatureMoveName: string;
  /** Concise tactical summary of the signature move. */
  readonly signatureMoveSummary: string;
  /** Default satirical role title. */
  readonly defaultTitle: string;
  /** Accent hex color for telegraphs, socket trim & badges. */
  readonly accentColor: string;
}

export const SPECIAL_ENEMY_SPECS: Readonly<Record<SpecialEnemyId, SpecialEnemySpec>> = {
  toll_keeper: {
    id: 'toll_keeper',
    baseKind: 'orc',
    aggroMode: 'toll_ring',
    aggroRadius: 5.5,
    hpMult: 1.2,
    telegraphSec: 1.1,
    cooldownSec: 5.5,
    behaviorId: 'choke_bulwark',
    socketKit: 'toll_keeper',
    socketProps: ['customs_cap', 'striped_toll_pole', 'stamp_box'],
    signatureMoveName: 'Audit Cleave',
    signatureMoveSummary: 'Wide choke-shove swing along the crossing; stops safely at pit rims.',
    defaultTitle: 'Bridge Toll-Keeper',
    accentColor: '#d97706',
  },
  vault_bailiff: {
    id: 'vault_bailiff',
    baseKind: 'miniboss_ogre',
    aggroMode: 'standard',
    aggroRadius: 7.5,
    hpMult: 1.25,
    telegraphSec: 1.2,
    cooldownSec: 6.0,
    behaviorId: 'vault_forecloser',
    socketKit: 'vault_bailiff',
    socketProps: ['iron_ledger_crown', 'vault_door_buckler', 'coin_key_mace'],
    signatureMoveName: 'Foreclosure Slam',
    signatureMoveSummary: 'Heavy inward shockwave guarding the treasury rotunda.',
    defaultTitle: 'Treasury Bailiff',
    accentColor: '#eab308',
  },
  gamekeeper: {
    id: 'gamekeeper',
    baseKind: 'goblin_archer',
    aggroMode: 'brush_watcher',
    aggroRadius: 8.0,
    hpMult: 1.15,
    telegraphSec: 1.0,
    cooldownSec: 6.0,
    behaviorId: 'brush_flusher',
    socketKit: 'gamekeeper',
    socketProps: ['feathered_warden_hat', 'brass_horn', 'net_bow'],
    signatureMoveName: 'Flush-Net Volley',
    signatureMoveSummary: 'Telegraphed briar net that reveals and roots concealed brush ambushers.',
    defaultTitle: 'Royal Gamekeeper',
    accentColor: '#22c55e',
  },
  safety_sapper: {
    id: 'safety_sapper',
    baseKind: 'goblin',
    aggroMode: 'standard',
    aggroRadius: 7.0,
    hpMult: 1.15,
    telegraphSec: 1.0,
    cooldownSec: 5.5,
    behaviorId: 'hazard_sapper',
    socketKit: 'safety_sapper',
    socketProps: ['brass_hard_hat', 'warning_cones', 'red_lantern'],
    signatureMoveName: 'Citation Flare',
    signatureMoveSummary: 'Lobs a scorching inspection flare and kicks ready braziers into the lane.',
    defaultTitle: 'Boiler-Works Inspector',
    accentColor: '#f97316',
  },
  traffic_warden: {
    id: 'traffic_warden',
    baseKind: 'orc',
    aggroMode: 'standard',
    aggroRadius: 6.5,
    hpMult: 1.2,
    telegraphSec: 1.1,
    cooldownSec: 5.5,
    behaviorId: 'rotary_warden',
    socketKit: 'traffic_warden',
    socketProps: ['constable_helm', 'railway_halt_proceed_semaphore', 'lantern_belt'],
    signatureMoveName: 'Right-of-Way Wallop',
    signatureMoveSummary: 'Sweeping HALT/PROCEED semaphore strike punishing wrong-way rotary cutters.',
    defaultTitle: 'Rotary Constable',
    accentColor: '#38bdf8',
  },
};

export interface CardSpecialistAssignment {
  readonly cardId: string;
  readonly specialistId: SpecialEnemyId;
  readonly displayName: string;
  readonly title: string;
  readonly gagLine?: string;
}

/**
 * Canonical Emerald Weald card-to-specialist roster (all 12 archetypes).
 * Stage 2 server spawns this specialist from spawner #0 and attaches `specialistId`
 * + `specialistTitle` onto `EnemyState` for client bone-socket rendering.
 */
export const EMERALD_WEALD_CARD_SPECIALISTS: Readonly<Record<string, CardSpecialistAssignment>> = {
  emerald_weald_01: {
    cardId: 'emerald_weald_01',
    specialistId: 'gamekeeper',
    displayName: 'Gamekeeper Grubb',
    title: 'Hedge & Permit Warden',
    gagLine: 'Foraging permit expired last autumn; net incoming.',
  },
  emerald_weald_02: {
    cardId: 'emerald_weald_02',
    specialistId: 'safety_sapper',
    displayName: 'Foreman Fizz',
    title: 'Boiler-Marsh Inspector',
    gagLine: 'Kettle pressure rated strictly ceremonial.',
  },
  emerald_weald_03: {
    cardId: 'emerald_weald_03',
    specialistId: 'gamekeeper',
    displayName: 'Hawker Vex',
    title: 'Thrift-Elixir Touter',
    gagLine: 'No refunds on mildly smoking tonics.',
  },
  emerald_weald_04: {
    cardId: 'emerald_weald_04',
    specialistId: 'traffic_warden',
    displayName: 'Umpire Pomp',
    title: 'Promenade Duel-Warden',
    gagLine: 'Yield right to ancestral marble at all times.',
  },
  emerald_weald_05: {
    cardId: 'emerald_weald_05',
    specialistId: 'traffic_warden',
    displayName: 'Constable Clonk',
    title: 'Rotary Semaphore Warden',
    gagLine: 'Clockwise traffic only by Ministerial decree.',
  },
  emerald_weald_06: {
    cardId: 'emerald_weald_06',
    specialistId: 'toll_keeper',
    displayName: 'Toll-Clerk Pudge',
    title: 'Bridge Maintenance Collector',
    gagLine: 'Plank upkeep levy payable in dents.',
  },
  emerald_weald_07: {
    cardId: 'emerald_weald_07',
    specialistId: 'vault_bailiff',
    displayName: 'Bailiff Barrel-Gut',
    title: 'Tax-Evasion Cellar Bailiff',
    gagLine: 'Declared assets will be weighed and flattened.',
  },
  emerald_weald_08: {
    cardId: 'emerald_weald_08',
    specialistId: 'safety_sapper',
    displayName: 'Steward Inkwell',
    title: 'Unlicensed Pit Foreman',
    gagLine: 'Shift change suspended pending brawling audit.',
  },
  emerald_weald_09: {
    cardId: 'emerald_weald_09',
    specialistId: 'toll_keeper',
    displayName: 'Surveyor Pinch',
    title: 'Disputed Boundary Clerk',
    gagLine: 'Grommak declined service of property summons.',
  },
  emerald_weald_10: {
    cardId: 'emerald_weald_10',
    specialistId: 'gamekeeper',
    displayName: 'Lamp-Warden Wick',
    title: 'Mist-Blower Keeper',
    gagLine: 'Official lantern hours strictly enforced.',
  },
  emerald_weald_11: {
    cardId: 'emerald_weald_11',
    specialistId: 'traffic_warden',
    displayName: 'Signal-Porter Brisk',
    title: 'Express Post-Chute Dispatcher',
    gagLine: 'Stand clear of outbound pneumatic parcels.',
  },
  emerald_weald_12: {
    cardId: 'emerald_weald_12',
    specialistId: 'vault_bailiff',
    displayName: 'Bouncer Clank',
    title: 'Guild-Bonded Anvil Warden',
    gagLine: 'Browsing is free; loitering incurs mallet fees.',
  },
};

export const IRONPEAK_DELVE_CARD_SPECIALISTS: Readonly<Record<string, CardSpecialistAssignment>> = {
  ironpeak_delve_01: {
    cardId: 'ironpeak_delve_01',
    specialistId: 'safety_sapper',
    displayName: 'Foreman Clinker',
    title: 'Slag-Catwalk Boiler Inspector',
    gagLine: 'Zero days since last singed poncho; mind the damper.',
  },
  ironpeak_delve_02: {
    cardId: 'ironpeak_delve_02',
    specialistId: 'gamekeeper',
    displayName: 'Track Warden',
    title: 'Haulage Seam Patrol',
    gagLine: 'Unscheduled ore-cart bypasses incur immediate netting.',
  },
  ironpeak_delve_03: {
    cardId: 'ironpeak_delve_03',
    specialistId: 'gamekeeper',
    displayName: 'Apprentice Hawker',
    title: 'Assay Tool-Crib Touter',
    gagLine: 'Warranty void upon stepping past the steam-jet.',
  },
  ironpeak_delve_04: {
    cardId: 'ironpeak_delve_04',
    specialistId: 'traffic_warden',
    displayName: 'Guild Umpire',
    title: 'Bronze Cloister Arbitrator',
    gagLine: 'Respect the bronze guild-founders before they topple.',
  },
  ironpeak_delve_05: {
    cardId: 'ironpeak_delve_05',
    specialistId: 'traffic_warden',
    displayName: 'Wagon-Warden',
    title: 'Ore-Rotary Semaphore Constable',
    gagLine: 'Two ore-wagons abreast; clockwise right-of-way enforced.',
  },
  ironpeak_delve_06: {
    cardId: 'ironpeak_delve_06',
    specialistId: 'toll_keeper',
    displayName: 'Toll-Clerk',
    title: 'Obsidian Gorge Collector',
    gagLine: 'Magma-throat passage fee payable before the boom drops.',
  },
  ironpeak_delve_07: {
    cardId: 'ironpeak_delve_07',
    specialistId: 'vault_bailiff',
    displayName: 'Assay Bailiff',
    title: 'Molten Bullion Vault Bailiff',
    gagLine: 'Royal Assay weights, measures, and prompt flattening.',
  },
  ironpeak_delve_08: {
    cardId: 'ironpeak_delve_08',
    specialistId: 'safety_sapper',
    displayName: 'Shop-Steward',
    title: 'Chapter IX Overtime Foreman',
    gagLine: 'Mandatory kiln overtime unless someone rings the clock.',
  },
  ironpeak_delve_09: {
    cardId: 'ironpeak_delve_09',
    specialistId: 'toll_keeper',
    displayName: 'Prism Artificer',
    title: 'Cryo-Condenser Valve Clerk',
    gagLine: 'Unscheduled kiln mitigation requires stamped requisition.',
  },
  ironpeak_delve_10: {
    cardId: 'ironpeak_delve_10',
    specialistId: 'vault_bailiff',
    displayName: 'Slag Bouncer',
    title: 'Magma-Siphon Forge Warden',
    gagLine: 'Keep receipts dry and hands off the unauthorized siphon.',
  },
  ironpeak_delve_11: {
    cardId: 'ironpeak_delve_11',
    specialistId: 'traffic_warden',
    displayName: 'Shaft Porter',
    title: 'Counterweight Hoist Dispatcher',
    gagLine: 'Keep limbs inside the brass hoist cage during launch.',
  },
  ironpeak_delve_12: {
    cardId: 'ironpeak_delve_12',
    specialistId: 'gamekeeper',
    displayName: 'Charter Warden',
    title: 'Iron-Charter Draft Keeper',
    gagLine: 'The fog stops at the survey line by guild charter.',
  },
};

export const FROSTPEAK_SPIRE_CARD_SPECIALISTS: Readonly<Record<string, CardSpecialistAssignment>> = {
  frostpeak_spire_01: {
    cardId: 'frostpeak_spire_01',
    specialistId: 'gamekeeper',
    displayName: 'Alpine Keeper',
    title: 'Rime-Pine Ambush Warden',
    gagLine: 'No loitering in the frosted pines without snowshoes.',
  },
  frostpeak_spire_02: {
    cardId: 'frostpeak_spire_02',
    specialistId: 'safety_sapper',
    displayName: 'Boiler Sapper',
    title: 'Pipe-Ledge Valve Inspector',
    gagLine: 'Mind the kettle whistle along the glacial ridge.',
  },
  frostpeak_spire_03: {
    cardId: 'frostpeak_spire_03',
    specialistId: 'gamekeeper',
    displayName: 'Bellhop-Herald Pip',
    title: 'Frost-Bathers Pavilion Touter',
    gagLine: 'Foot-warmer stove complimentary; circulation sold separately.',
  },
  frostpeak_spire_04: {
    cardId: 'frostpeak_spire_04',
    specialistId: 'traffic_warden',
    displayName: 'Magistrate Frost',
    title: 'Promenade Precedence Umpire',
    gagLine: 'Never yield right along the Grand Promenade of Precedence.',
  },
  frostpeak_spire_05: {
    cardId: 'frostpeak_spire_05',
    specialistId: 'traffic_warden',
    displayName: 'Summit Constable',
    title: 'Gale-Saddle Semaphore Warden',
    gagLine: 'Follow the contradictory cairns clockwise across the ridge.',
  },
  frostpeak_spire_06: {
    cardId: 'frostpeak_spire_06',
    specialistId: 'toll_keeper',
    displayName: 'Ticket-Taker Snarl',
    title: 'Kettle-Gondola Collector',
    gagLine: 'Exact fare only; excess baggage rides over the crevasse.',
  },
  frostpeak_spire_07: {
    cardId: 'frostpeak_spire_07',
    specialistId: 'vault_bailiff',
    displayName: 'Glacier Bailiff',
    title: 'Dragon-Hoard Vault Bailiff',
    gagLine: 'Frozen crowns stay frozen until the bailiff says otherwise.',
  },
  frostpeak_spire_08: {
    cardId: 'frostpeak_spire_08',
    specialistId: 'safety_sapper',
    displayName: 'Spire Steward',
    title: 'Wyrm-Tooth Pit Foreman',
    gagLine: 'Serrated rifts stay open until the rime shift-bell chimes.',
  },
  frostpeak_spire_09: {
    cardId: 'frostpeak_spire_09',
    specialistId: 'vault_bailiff',
    displayName: 'Pavilion Bouncer',
    title: 'Hearthfire Warm-Up Warden',
    gagLine: 'Warm your mittens, buy your steel, and keep moving.',
  },
  frostpeak_spire_10: {
    cardId: 'frostpeak_spire_10',
    specialistId: 'toll_keeper',
    displayName: 'Prism Gunner',
    title: 'Ballista Rampart Clerk',
    gagLine: 'Harpoon sighting prisms calibrated squarely on Skald-Vyr.',
  },
  frostpeak_spire_11: {
    cardId: 'frostpeak_spire_11',
    specialistId: 'traffic_warden',
    displayName: 'Ridge Signal-Porter',
    title: 'Gale-Rider Runway Dispatcher',
    gagLine: 'Brace boots before stepping onto the gale launch pad.',
  },
  frostpeak_spire_12: {
    cardId: 'frostpeak_spire_12',
    specialistId: 'gamekeeper',
    displayName: 'Archival Warden',
    title: 'Frost-Lamp Beacon Keeper',
    gagLine: 'Sapphire lamp regulations forbid smuggling fog past the arch.',
  },
};

export const SUNKEN_EMPIRE_CARD_SPECIALISTS: Readonly<Record<string, CardSpecialistAssignment>> = {
  sunken_empire_01: {
    cardId: 'sunken_empire_01',
    specialistId: 'traffic_warden',
    displayName: 'Court Umpire',
    title: 'Processional Nave Arbitrator',
    gagLine: 'Keep knees dry and etiquette crisp beneath the tide.',
  },
  sunken_empire_02: {
    cardId: 'sunken_empire_02',
    specialistId: 'safety_sapper',
    displayName: 'Cistern Sapper',
    title: 'Flooded Sluice Inspector',
    gagLine: 'Bronze cistern wheels turn strictly at high-water mark.',
  },
  sunken_empire_03: {
    cardId: 'sunken_empire_03',
    specialistId: 'gamekeeper',
    displayName: 'Spice Hawker',
    title: 'Drowned Silk-Spire Touter',
    gagLine: 'Waterlogged saffron half-off; promissory stamps non-refundable.',
  },
  sunken_empire_04: {
    cardId: 'sunken_empire_04',
    specialistId: 'gamekeeper',
    displayName: 'Basin Keeper',
    title: 'Sea-Cypress Nave Warden',
    gagLine: 'No hiding behind imperial cypress roots without a pass.',
  },
  sunken_empire_05: {
    cardId: 'sunken_empire_05',
    specialistId: 'traffic_warden',
    displayName: 'Harbor Constable',
    title: 'Imperial Mint Semaphore Warden',
    gagLine: 'Yield clockwise under Brinemantle’s eternal tax holiday.',
  },
  sunken_empire_06: {
    cardId: 'sunken_empire_06',
    specialistId: 'toll_keeper',
    displayName: 'Customs Clerk',
    title: 'Aqueduct Arch Collector',
    gagLine: 'Present dry cargo manifests before crossing the aqueduct.',
  },
  sunken_empire_07: {
    cardId: 'sunken_empire_07',
    specialistId: 'vault_bailiff',
    displayName: 'Imperial Bailiff',
    title: 'Sunken Crown Treasury Bailiff',
    gagLine: 'Imperial bullion remains damp, heavy, and strictly guarded.',
  },
  sunken_empire_08: {
    cardId: 'sunken_empire_08',
    specialistId: 'safety_sapper',
    displayName: 'Court Steward',
    title: 'Crownfall Colosseum Foreman',
    gagLine: 'Docket punch-bell halts the bout only for official tea.',
  },
  sunken_empire_09: {
    cardId: 'sunken_empire_09',
    specialistId: 'vault_bailiff',
    displayName: 'Vault Bouncer',
    title: 'Gilt Exchequer Warden',
    gagLine: 'Brass scales weighed daily; loiterers pay double tithe.',
  },
  sunken_empire_10: {
    cardId: 'sunken_empire_10',
    specialistId: 'toll_keeper',
    displayName: 'Trireme Artificer',
    title: 'Breakwater Bastion Clerk',
    gagLine: 'Barnacle granite anchored tight against Brinemantle’s surge.',
  },
  sunken_empire_11: {
    cardId: 'sunken_empire_11',
    specialistId: 'traffic_warden',
    displayName: 'Harbor Porter',
    title: 'Headland Beacon Dispatcher',
    gagLine: 'Step into the emerald beam and mind the wet landing.',
  },
  sunken_empire_12: {
    cardId: 'sunken_empire_12',
    specialistId: 'gamekeeper',
    displayName: 'Tide Lamp-Warden',
    title: 'Seawall Lantern Keeper',
    gagLine: 'Floating teal rings remain lit until the final tide.',
  },
};

export const ALL_CARD_SPECIALISTS: Readonly<Record<string, CardSpecialistAssignment>> = {
  ...EMERALD_WEALD_CARD_SPECIALISTS,
  ...IRONPEAK_DELVE_CARD_SPECIALISTS,
  ...FROSTPEAK_SPIRE_CARD_SPECIALISTS,
  ...SUNKEN_EMPIRE_CARD_SPECIALISTS,
};

/**
 * Resolves the named Card Specialist assignment for any of the 48 deck cards
 * (handles shoe suffixes `_a.._d`).
 */
export function resolveCardSpecialist(cardId: string): CardSpecialistAssignment | null {
  if (!cardId) return null;
  const exact = ALL_CARD_SPECIALISTS[cardId];
  if (exact) return exact;
  const baseId = cardId.replace(/_[a-d]$/, '');
  return ALL_CARD_SPECIALISTS[baseId] ?? null;
}

/**
 * Resolves both the card-specific assignment and its core mechanical `SpecialEnemySpec`.
 */
export function resolveCardSpecialistSpec(
  cardId: string
): { assignment: CardSpecialistAssignment; spec: SpecialEnemySpec } | null {
  const assignment = resolveCardSpecialist(cardId);
  if (!assignment) return null;
  return {
    assignment,
    spec: SPECIAL_ENEMY_SPECS[assignment.specialistId],
  };
}

/**
 * Subtitle-first Alistair (`straight`) & Cecil (`chaos`) discovery cues for iconic
 * Emerald Weald cards. Strictly ZERO patchable numbers/percentages, strictly
 * gender-neutral pronouns, plain text only, priority 'flavor', cooldownSec 40.
 */
export const EMERALD_WEALD_DISCOVERY_CUES: Readonly<Record<string, NarratorScriptCue>> = {
  emerald_weald_01: {
    id: 'tile_discovery_emerald_weald_01',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'emerald_weald_01',
    turns: [
      {
        speaker: 'straight',
        text: "Welcome to the Poacher's Hedge and Permit-Gate. Gamekeeper Grubb requires stamped foraging papers before any bush-camping commences.",
      },
      {
        speaker: 'chaos',
        text: 'Ring the brass stile-bell, Alistair! Nothing spoils a solemn ambush like a polite garden chime.',
        gapMs: -120,
      },
    ],
  },
  emerald_weald_02: {
    id: 'tile_discovery_emerald_weald_02',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'emerald_weald_02',
    turns: [
      {
        speaker: 'straight',
        text: 'The Sunken Boiler-Marsh. Municipal steam pipes vented directly beneath a perfectly respectable bog.',
      },
      {
        speaker: 'chaos',
        text: 'Listen for the kettle whistle and pull the damper wheel! Foreman Fizz calls scalding vapor a safety feature.',
        gapMs: -120,
      },
    ],
  },
  emerald_weald_03: {
    id: 'tile_discovery_emerald_weald_03',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'emerald_weald_03',
    turns: [
      {
        speaker: 'straight',
        text: 'The Thrift-Apothecary Fairground. Every stall is uninsured and every elixir carries an alarming disclaimer.',
      },
      {
        speaker: 'chaos',
        text: 'Sample the tap and smash the booths, Alistair! Bargain potions build character and mild rash.',
        gapMs: -120,
      },
    ],
  },
  emerald_weald_04: {
    id: 'tile_discovery_emerald_weald_04',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'emerald_weald_04',
    turns: [
      {
        speaker: 'straight',
        text: "Duke's Misaligned Promenade. Every marble ancestor points heroically toward the wrong horizon.",
      },
      {
        speaker: 'chaos',
        text: 'Tip a pompous duke across the flagstones! Umpire Pomp adores improvised masonry.',
        gapMs: -120,
      },
    ],
  },
  emerald_weald_05: {
    id: 'tile_discovery_emerald_weald_05',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'emerald_weald_05',
    turns: [
      {
        speaker: 'straight',
        text: 'The Three-Spoke Weathervane Rotary. The Ministry of Winding Roads insists all skirmishers yield clockwise.',
      },
      {
        speaker: 'chaos',
        text: 'Smack the weathervane to flip the wind, Alistair! Constable Clonk gets frightfully cross with wrong-way commuters.',
        gapMs: -120,
      },
    ],
  },
  emerald_weald_06: {
    id: 'tile_discovery_emerald_weald_06',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'emerald_weald_06',
    turns: [
      {
        speaker: 'straight',
        text: "Grommak's Toll-Plank Crossing. Toll-Clerk Pudge collects bridge upkeep on a span visibly missing planks.",
      },
      {
        speaker: 'chaos',
        text: 'Drop the striped boom on their noses or shoot the hollow-log bypass! Toll evasion is practically a sport.',
        gapMs: -120,
      },
    ],
  },
  emerald_weald_07: {
    id: 'tile_discovery_emerald_weald_07',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'emerald_weald_07',
    turns: [
      {
        speaker: 'straight',
        text: "The Baron's Tax-Evasion Cellar. Mountains of undeclared bullion tucked behind a single narrow throat.",
      },
      {
        speaker: 'chaos',
        text: 'If Bailiff Barrel-Gut slams the grate shut, dive down the wine-chute! Nothing says dignified retreat like barrel grease.',
        gapMs: -120,
      },
    ],
  },
  emerald_weald_08: {
    id: 'tile_discovery_emerald_weald_08',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'emerald_weald_08',
    turns: [
      {
        speaker: 'straight',
        text: 'The Unlicensed Tournament Pit. Steward Inkwell is running a ring of unauthorized rifts without a permit.',
      },
      {
        speaker: 'chaos',
        text: 'Sound the shift-change tea-break horn and smash the flank barricade! Paperwork can wait.',
        gapMs: -120,
      },
    ],
  },
  emerald_weald_09: {
    id: 'tile_discovery_emerald_weald_09',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'emerald_weald_09',
    turns: [
      {
        speaker: 'straight',
        text: "Grommak's Disputed Boundary Obelisk. Surveyor Pinch reports the warlord ate the original property deed.",
      },
      {
        speaker: 'chaos',
        text: 'Claim that banner and Grommak will regret skipping the zoning hearing!',
        gapMs: -120,
      },
    ],
  },
  emerald_weald_10: {
    id: 'tile_discovery_emerald_weald_10',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'emerald_weald_10',
    turns: [
      {
        speaker: 'straight',
        text: "Lantern-Keepers' Wardstone. A silver beacon engineered to part the Collapse Fog on a strict municipal timetable.",
      },
      {
        speaker: 'chaos',
        text: 'Lamp-Warden Wick keeps the mist-blower polished and ready for late-game escapees.',
        gapMs: -120,
      },
    ],
  },
  emerald_weald_11: {
    id: 'tile_discovery_emerald_weald_11',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'emerald_weald_11',
    turns: [
      {
        speaker: 'straight',
        text: 'The Express Post-Chute. Officially reserved for urgent dispatches and excessively hasty adventurers.',
      },
      {
        speaker: 'chaos',
        text: 'Step onto the launch pad and let Signal-Porter Brisk fling them straight toward the Crucible!',
        gapMs: -120,
      },
    ],
  },
  emerald_weald_12: {
    id: 'tile_discovery_emerald_weald_12',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'emerald_weald_12',
    turns: [
      {
        speaker: 'straight',
        text: 'The Guild-Bonded Field Anvil. Frontline steel upgrades dispensed under the stern supervision of Bouncer Clank.',
      },
      {
        speaker: 'chaos',
        text: 'Spend your gold right on the battlefield and ring the forge-bell! Mind the bouncer on the way out.',
        gapMs: -120,
      },
    ],
  },
};

export const IRONPEAK_DELVE_DISCOVERY_CUES: Readonly<Record<string, NarratorScriptCue>> = {
  ironpeak_delve_01: {
    id: 'tile_discovery_ironpeak_delve_01',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'ironpeak_delve_01',
    turns: [
      {
        speaker: 'straight',
        text: 'The Cinder-Vent Foundry. Foreman Clinker proudly notes zero days since the last singed poncho.',
      },
      {
        speaker: 'chaos',
        text: 'Spin that damper wheel and tip a slag crucible, Alistair! Nothing freshens a brawl like hot masonry.',
        gapMs: -120,
      },
    ],
  },
  ironpeak_delve_02: {
    id: 'tile_discovery_ironpeak_delve_02',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'ironpeak_delve_02',
    turns: [
      {
        speaker: 'straight',
        text: 'The Mithril Vein Gallery. Twin haulage rails cut cleanly beside a shadowy ore-cart bypass.',
      },
      {
        speaker: 'chaos',
        text: 'Clank the rail switch-gate and slip behind the Track Warden! Miners left plenty of shiny mithril behind.',
        gapMs: -120,
      },
    ],
  },
  ironpeak_delve_03: {
    id: 'tile_discovery_ironpeak_delve_03',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'ironpeak_delve_03',
    turns: [
      {
        speaker: 'straight',
        text: "Delver's Assay Bazaar. Apprentice Hawker insists every tool warranty expires the moment boots cross the threshold.",
      },
      {
        speaker: 'chaos',
        text: 'Tap the sample steam-jet and smash those assay stalls! A loud hiss is half the bargain.',
        gapMs: -120,
      },
    ],
  },
  ironpeak_delve_04: {
    id: 'tile_discovery_ironpeak_delve_04',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'ironpeak_delve_04',
    turns: [
      {
        speaker: 'straight',
        text: 'Anvil Hall Cloister. Bronze guild-founders stand in solemn judgment under the watchful eye of the Guild Umpire.',
      },
      {
        speaker: 'chaos',
        text: 'Knock a toppling chieftain straight across the flagstones! Ancestral bronze makes marvellous cover.',
        gapMs: -120,
      },
    ],
  },
  ironpeak_delve_05: {
    id: 'tile_discovery_ironpeak_delve_05',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'ironpeak_delve_05',
    turns: [
      {
        speaker: 'straight',
        text: 'Ironpeak Gatehouse. Carved wide enough for two ore-wagons abreast, though Wagon-Warden still insists on clockwise queues.',
      },
      {
        speaker: 'chaos',
        text: 'Whack the turntable vane and reverse the rotary rush! Watch commuters spin like dropped rivets.',
        gapMs: -120,
      },
    ],
  },
  ironpeak_delve_06: {
    id: 'tile_discovery_ironpeak_delve_06',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'ironpeak_delve_06',
    turns: [
      {
        speaker: 'straight',
        text: 'Obsidian Gorge Choke. Twin magma fissures narrow all traffic onto a single blast-boom throat.',
      },
      {
        speaker: 'chaos',
        text: 'Slam the blast-boom gate on the Toll-Clerk or ride the ore-cable bypass right over the pit!',
        gapMs: -120,
      },
    ],
  },
  ironpeak_delve_07: {
    id: 'tile_discovery_ironpeak_delve_07',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'ironpeak_delve_07',
    turns: [
      {
        speaker: 'straight',
        text: 'The Vault of Molten Bullion. Royal assay ingots stacked behind one echoing blast-door and a stern Assay Bailiff.',
      },
      {
        speaker: 'chaos',
        text: 'Trip the master assay latch for bullion, then bolt down the bullion chute before the door snaps shut!',
        gapMs: -120,
      },
    ],
  },
  ironpeak_delve_08: {
    id: 'tile_discovery_ironpeak_delve_08',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'ironpeak_delve_08',
    turns: [
      {
        speaker: 'straight',
        text: 'Cinderforge Proving Pit. Foundry Guild Chapter IX overtime in full roar under the Shop-Steward.',
      },
      {
        speaker: 'chaos',
        text: 'Punch the Chapter IX clock to pause the floor and smash the slag breach plug for a sneaky flank!',
        gapMs: -120,
      },
    ],
  },
  ironpeak_delve_09: {
    id: 'tile_discovery_ironpeak_delve_09',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'ironpeak_delve_09',
    turns: [
      {
        speaker: 'straight',
        text: 'The Obsidian Cooling Spire. Built by the Prism Artificer as an unscheduled kiln-event condenser.',
      },
      {
        speaker: 'chaos',
        text: 'Crank the cryo valve and hold that banner, Alistair! Balgorath hates chilled stonework.',
        gapMs: -120,
      },
    ],
  },
  ironpeak_delve_10: {
    id: 'tile_discovery_ironpeak_delve_10',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'ironpeak_delve_10',
    turns: [
      {
        speaker: 'straight',
        text: 'The Magma-Siphon Forge. Frontline upgrades siphoned from unauthorized furnace heat under Slag Bouncer supervision.',
      },
      {
        speaker: 'chaos',
        text: 'Spend fresh gold on the spot and blast the receipt steam-chute! Nothing clears a queue like scalding paperwork.',
        gapMs: -120,
      },
    ],
  },
  ironpeak_delve_11: {
    id: 'tile_discovery_ironpeak_delve_11',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'ironpeak_delve_11',
    turns: [
      {
        speaker: 'straight',
        text: 'The Deep-Shaft Lift. Counterweighted brass cages engineered by the Shaft Porter to express combatants straight toward the Crucible.',
      },
      {
        speaker: 'chaos',
        text: 'Step onto the brass hoist pad and hold onto your helm! Express mining beats jogging every time.',
        gapMs: -120,
      },
    ],
  },
  ironpeak_delve_12: {
    id: 'tile_discovery_ironpeak_delve_12',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'ironpeak_delve_12',
    turns: [
      {
        speaker: 'straight',
        text: 'The Runic Ward-Pillar. An iron-charter survey monument tended by the Charter Warden to hold back the Collapse Fog.',
      },
      {
        speaker: 'chaos',
        text: 'Fire up the draft-blower fan and guard those arches! Safe tunnels are worth their weight in mithril.',
        gapMs: -120,
      },
    ],
  },
};

export const FROSTPEAK_SPIRE_DISCOVERY_CUES: Readonly<Record<string, NarratorScriptCue>> = {
  frostpeak_spire_01: {
    id: 'tile_discovery_frostpeak_spire_01',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'frostpeak_spire_01',
    turns: [
      {
        speaker: 'straight',
        text: 'Snow-Pine Ambush Glade. Rime-frosted pines ring a steaming alpine spring watched closely by the Alpine Keeper.',
      },
      {
        speaker: 'chaos',
        text: 'Ring the pine flush-bell and skate across the spring ice! Ambushers hate a frosty surprise.',
        gapMs: -120,
      },
    ],
  },
  frostpeak_spire_02: {
    id: 'tile_discovery_frostpeak_spire_02',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'frostpeak_spire_02',
    turns: [
      {
        speaker: 'straight',
        text: 'Glacial Brazier Overlook. Twin frost-rimmed spans above a scalding pipe-ledge overseen by the Boiler Sapper.',
      },
      {
        speaker: 'chaos',
        text: 'Twist the pipe-ledge valve when rivals cross the span! Boiling steam in winter is downright poetic.',
        gapMs: -120,
      },
    ],
  },
  frostpeak_spire_03: {
    id: 'tile_discovery_frostpeak_spire_03',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'frostpeak_spire_03',
    turns: [
      {
        speaker: 'straight',
        text: "The Frost-Bitten Outpost. Bellhop-Herald Pip welcomes guests to the Royal Frost-Bathers' Pavilion, circulation not included.",
      },
      {
        speaker: 'chaos',
        text: 'Tap the foot-warmer stove for a brisk thaw! Mind the smoke plume announcing dinner to the whole mountain.',
        gapMs: -120,
      },
    ],
  },
  frostpeak_spire_04: {
    id: 'tile_discovery_frostpeak_spire_04',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'frostpeak_spire_04',
    turns: [
      {
        speaker: 'straight',
        text: 'Hoarfrost Colonnade. Magistrate Frost enforces the Grand Promenade of Precedence where nobody ever yields right.',
      },
      {
        speaker: 'chaos',
        text: 'Topple an alpinist statue right across the ice! Frozen pomp makes an excellent roadblock.',
        gapMs: -120,
      },
    ],
  },
  frostpeak_spire_05: {
    id: 'tile_discovery_frostpeak_spire_05',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'frostpeak_spire_05',
    turns: [
      {
        speaker: 'straight',
        text: 'Wind-Swept Summit Cross. A contradictory cairn-circle atop the gale saddle patrolled by the Summit Constable.',
      },
      {
        speaker: 'chaos',
        text: 'Smack the cairn weathervane to flip the alpine jetstream! Exposed ridges reward bold skaters.',
        gapMs: -120,
      },
    ],
  },
  frostpeak_spire_06: {
    id: 'tile_discovery_frostpeak_spire_06',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'frostpeak_spire_06',
    turns: [
      {
        speaker: 'straight',
        text: 'Rime-Glass Gorge. Ticket-Taker Snarl limits the Kettle-Gondola to light loads and exact alpine fare.',
      },
      {
        speaker: 'chaos',
        text: 'Swing across in the kettle-gondola or slam the ticket-boom right on rival shins!',
        gapMs: -120,
      },
    ],
  },
  frostpeak_spire_07: {
    id: 'tile_discovery_frostpeak_spire_07',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'frostpeak_spire_07',
    turns: [
      {
        speaker: 'straight',
        text: 'Dragon-Hoard Ice Vault. Plundered crowns stacked high behind a single narrow throat and the Glacier Bailiff.',
      },
      {
        speaker: 'chaos',
        text: 'Pull the hoard grate latch to grab the bullion, then shoot the glacier-slide escape before company arrives!',
        gapMs: -120,
      },
    ],
  },
  frostpeak_spire_08: {
    id: 'tile_discovery_frostpeak_spire_08',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'frostpeak_spire_08',
    turns: [
      {
        speaker: 'straight',
        text: 'Wyrm-Tooth Gauntlet. Serrated summit rifts supervised sternly by the Spire Steward.',
      },
      {
        speaker: 'chaos',
        text: 'Ring the rime shift-bell to pause the shift and shatter the ice breach plug for a chilly ambush!',
        gapMs: -120,
      },
    ],
  },
  frostpeak_spire_09: {
    id: 'tile_discovery_frostpeak_spire_09',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'frostpeak_spire_09',
    turns: [
      {
        speaker: 'straight',
        text: 'Hearthfire Beacon. A frontline warm-up shop guarded by the Pavilion Bouncer against Skald-Vyr’s biting chill.',
      },
      {
        speaker: 'chaos',
        text: 'Buy warm steel on the ridge and ring the hearthfire shop bell! Frostbite simply ruins good posture.',
        gapMs: -120,
      },
    ],
  },
  frostpeak_spire_10: {
    id: 'tile_discovery_frostpeak_spire_10',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'frostpeak_spire_10',
    turns: [
      {
        speaker: 'straight',
        text: 'The Dragonslayer Ballista. A fortified harpoon terrace calibrated squarely toward Skald-Vyr by the Prism Gunner.',
      },
      {
        speaker: 'chaos',
        text: 'Crank the spyglass and claim that banner, Alistair! Nothing humbles a wyrm like oversized carpentry.',
        gapMs: -120,
      },
    ],
  },
  frostpeak_spire_11: {
    id: 'tile_discovery_frostpeak_spire_11',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'frostpeak_spire_11',
    turns: [
      {
        speaker: 'straight',
        text: 'Gale-Rider Shrine. Sure alpine footing and brisk tailwinds managed by the Ridge Signal-Porter.',
      },
      {
        speaker: 'chaos',
        text: 'Hop onto the gale launch pad and soar straight toward the Crucible! Mind the crosswinds.',
        gapMs: -120,
      },
    ],
  },
  frostpeak_spire_12: {
    id: 'tile_discovery_frostpeak_spire_12',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'frostpeak_spire_12',
    turns: [
      {
        speaker: 'straight',
        text: 'Frost-Ward Monolith. The Archival Warden polishes its sapphire beam to hold open a safe corridor through the Collapse Fog.',
      },
      {
        speaker: 'chaos',
        text: 'Chime the frost-lamp ward and keep the dual arches tidy! Nobody enjoys extracting blind in a blizzard.',
        gapMs: -120,
      },
    ],
  },
};

export const SUNKEN_EMPIRE_DISCOVERY_CUES: Readonly<Record<string, NarratorScriptCue>> = {
  sunken_empire_01: {
    id: 'tile_discovery_sunken_empire_01',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'sunken_empire_01',
    turns: [
      {
        speaker: 'straight',
        text: 'Imperial Sun-Cloister. A velvet processional nave standing proudly beneath a waist-deep tide and the Court Umpire.',
      },
      {
        speaker: 'chaos',
        text: 'Topple a marble monarch into the surf and ring the gong! Royal etiquette never survives wet boots.',
        gapMs: -120,
      },
    ],
  },
  sunken_empire_02: {
    id: 'tile_discovery_sunken_empire_02',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'sunken_empire_02',
    turns: [
      {
        speaker: 'straight',
        text: 'Flooded Cistern Steps. Vaulted aqueduct basins where the Cistern Sapper regulates brine surges down wet limestone.',
      },
      {
        speaker: 'chaos',
        text: 'Crank the tidal sluice wheel and flush rivals straight off the terrace! Imperial plumbing at its finest.',
        gapMs: -120,
      },
    ],
  },
  sunken_empire_03: {
    id: 'tile_discovery_sunken_empire_03',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'sunken_empire_03',
    turns: [
      {
        speaker: 'straight',
        text: 'Silk-Spire Bazaar. Drowned spice-stalls and soggy promissory chests hawked relentlessly by the Spice Hawker.',
      },
      {
        speaker: 'chaos',
        text: 'Sample the customs booth tap and smash the silk stalls! Damp saffron still spends just fine.',
        gapMs: -120,
      },
    ],
  },
  sunken_empire_04: {
    id: 'tile_discovery_sunken_empire_04',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'sunken_empire_04',
    turns: [
      {
        speaker: 'straight',
        text: 'Root-Split Basilica. Ancient sea-cypress roots divide the drowned marble nave under the watch of the Basin Keeper.',
      },
      {
        speaker: 'chaos',
        text: 'Sound the nave flush-bell to spoil every fern-hider on the aisle! Wet foliage hides nothing for long.',
        gapMs: -120,
      },
    ],
  },
  sunken_empire_05: {
    id: 'tile_discovery_sunken_empire_05',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'sunken_empire_05',
    turns: [
      {
        speaker: 'straight',
        text: 'Twilight Mint Courtyard. Brinemantle declared a permanent underwater tax holiday, though the Harbor Constable still directs clockwise traffic.',
      },
      {
        speaker: 'chaos',
        text: 'Flip the mint semaphore and ride the golden tide! Nothing speeds a skirmish like heraldic bureaucracy.',
        gapMs: -120,
      },
    ],
  },
  sunken_empire_06: {
    id: 'tile_discovery_sunken_empire_06',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'sunken_empire_06',
    turns: [
      {
        speaker: 'straight',
        text: 'Aqueduct Arch Gorge. Two flooded cliffs squeeze every crossing beneath one arch manned by the Customs Clerk.',
      },
      {
        speaker: 'chaos',
        text: 'Drop the aqueduct boom or take the sluice-skiff right across the chasm! Dry paperwork is strictly optional.',
        gapMs: -120,
      },
    ],
  },
  sunken_empire_07: {
    id: 'tile_discovery_sunken_empire_07',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'sunken_empire_07',
    turns: [
      {
        speaker: 'straight',
        text: 'The Sunken Crown Vault. Drowned imperial bullion tucked behind a single echoing gate and the Imperial Bailiff.',
      },
      {
        speaker: 'chaos',
        text: 'Snap the treasury grate latch for extra gold, then shoot the bullion sluice escape before rivals block the door!',
        gapMs: -120,
      },
    ],
  },
  sunken_empire_08: {
    id: 'tile_discovery_sunken_empire_08',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'sunken_empire_08',
    turns: [
      {
        speaker: 'straight',
        text: 'Crownfall Proving Court. Abyssal rifts churn inside a drowned colosseum managed by the Court Steward.',
      },
      {
        speaker: 'chaos',
        text: 'Ring the docket punch-bell and shatter the marble breach plug! Nothing ruins a quiet grind like flying masonry.',
        gapMs: -120,
      },
    ],
  },
  sunken_empire_09: {
    id: 'tile_discovery_sunken_empire_09',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'sunken_empire_09',
    turns: [
      {
        speaker: 'straight',
        text: 'The Gilt Exchequer. Hold those brass scales under the Vault Bouncer to lighten Brinemantle’s Gilded Tithe.',
      },
      {
        speaker: 'chaos',
        text: 'Gear up right beside the ledger and smack the exchequer bell! Imperial accounting has never hit harder.',
        gapMs: -120,
      },
    ],
  },
  sunken_empire_10: {
    id: 'tile_discovery_sunken_empire_10',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'sunken_empire_10',
    turns: [
      {
        speaker: 'straight',
        text: 'Harbor Breakwater. Barnacle granite anchored firm by the Trireme Artificer against Brinemantle’s royal surges.',
      },
      {
        speaker: 'chaos',
        text: 'Turn the breakwater crank and lock down that banner! Tidal edicts bounce right off good stonework.',
        gapMs: -120,
      },
    ],
  },
  sunken_empire_11: {
    id: 'tile_discovery_sunken_empire_11',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'sunken_empire_11',
    turns: [
      {
        speaker: 'straight',
        text: 'Lighthouse of the Lost. An emerald headland prism run by the Harbor Porter to sling champions straight back to the Crucible.',
      },
      {
        speaker: 'chaos',
        text: 'Step onto the beacon launch pad and ride the emerald beam! Soggy capes dry faster at full gallop.',
        gapMs: -120,
      },
    ],
  },
  sunken_empire_12: {
    id: 'tile_discovery_sunken_empire_12',
    category: 'tile_discovery',
    priority: PLACECRAFT_NARRATOR_DEFAULTS.priority,
    cooldownSec: PLACECRAFT_NARRATOR_DEFAULTS.cooldownSec,
    cardId: 'sunken_empire_12',
    turns: [
      {
        speaker: 'straight',
        text: 'The Seawall Obelisk. Floating turquoise rings tended by the Tide Lamp-Warden to keep the Collapse Fog at bay.',
      },
      {
        speaker: 'chaos',
        text: 'Ring the seawall lantern and hold those twin arches! A glowing corridor makes extraction downright civilized.',
        gapMs: -120,
      },
    ],
  },
};

export const ALL_CARD_DISCOVERY_CUES: Readonly<Record<string, NarratorScriptCue>> = {
  ...EMERALD_WEALD_DISCOVERY_CUES,
  ...IRONPEAK_DELVE_DISCOVERY_CUES,
  ...FROSTPEAK_SPIRE_DISCOVERY_CUES,
  ...SUNKEN_EMPIRE_DISCOVERY_CUES,
};

/**
 * Resolves the Alistair & Cecil subtitle-first discovery cue for any of the 48 deck cards
 * (handles shoe copy suffixes `_a.._d`).
 */
export function resolveCardDiscoveryCue(cardId: string): NarratorScriptCue | null {
  if (!cardId) return null;
  const exact = ALL_CARD_DISCOVERY_CUES[cardId];
  if (exact) return exact;
  const baseId = cardId.replace(/_[a-d]$/, '');
  return ALL_CARD_DISCOVERY_CUES[baseId] ?? null;
}
