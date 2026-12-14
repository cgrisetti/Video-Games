/**
 * Per-hero skill trees (patch 0.5.0 duo PvE, Step 2). Replaces the old Lv 2/4/6 talent tray.
 *
 * Rules
 * - 1 skill point per hero level, starting with 1 at Lv 1 (10 at the Lv 10 cap). No respec.
 * - Two paths per hero, 9 nodes each, in 6 rows. A node unlocks when the hero is at least the row's
 *   level AND has spent the row's number of points in that same path (see SKILL_ROWS).
 * - Rows 2, 4 and 6 are keystones (Lv 3, 6, 9). A full specialist takes all 9 nodes of one path by
 *   Lv 9 and dips one point into the other path at Lv 10. A hybrid can take e.g. 6 + 4.
 * - Minors are data (`mods`, summed by skillMod()). Keystones change how abilities behave and are
 *   coded where those abilities live (server/src/game/inputHandler.ts, heroes/vaelen.ts, GameRoom.ts).
 * - Points can be spent while dead.
 */
import type { HeroId } from './heroData.js';

export type SkillPathId = 'A' | 'B';
export type SkillRow = 1 | 2 | 3 | 4 | 5 | 6;
export type SkillAbilitySlot = 'lmb' | 'q' | 'w' | 'e' | 'r' | 'passive' | 'stats';

/**
 * Summed numeric modifiers. Every key is read in exactly one place on the server:
 * maxHpFlat / maxHpPct / damagePct            -> GameRoom.recalculatePlayerStats
 * lmbDamagePct / critChance                   -> inputHandler LMB + projectile hits
 * cdQ / cdW / cdE / cdR (seconds off)         -> inputHandler / hero kit cooldown setters (W = RMB slot; only Abuelo and Bedpania use E)
 * structurePct                                -> GameRoom.damageSpawner / damageBannerByTileId
 * (everything else is named after the node and read at its ability)
 */
export type SkillMods = Partial<Record<string, number>>;

export interface SkillNodeDef {
  id: string;
  hero: HeroId;
  path: SkillPathId;
  row: SkillRow;
  kind: 'minor' | 'keystone';
  name: string;
  /** Punchy one-liner for the node card */
  short: string;
  /** Exact effect for the tooltip */
  detail: string;
  /** Which ability (or stat) it changes; drives the skill-bar pip and tooltip key */
  ability: SkillAbilitySlot;
  /** Icon key for the client's SVG icon set */
  icon: string;
  mods?: SkillMods;
}

export interface SkillPathDef {
  id: SkillPathId;
  title: string;
  tagline: string;
  nodes: SkillNodeDef[];
}

export interface HeroSkillTree {
  hero: HeroId;
  paths: [SkillPathDef, SkillPathDef];
}

/** Row gates: minimum hero level, and points already spent in the same path. */
export const SKILL_ROWS: Record<SkillRow, { minLevel: number; pathPoints: number }> = {
  1: { minLevel: 1, pathPoints: 0 },
  2: { minLevel: 3, pathPoints: 2 },
  3: { minLevel: 4, pathPoints: 3 },
  4: { minLevel: 6, pathPoints: 5 },
  5: { minLevel: 7, pathPoints: 6 },
  6: { minLevel: 9, pathPoints: 8 },
};

type NodeSpec = Omit<SkillNodeDef, 'hero' | 'path' | 'row' | 'kind' | 'id'> & { slot?: 'a' | 'b' };

/** Build one path from its 9 nodes in row order: [r1a, r1b, K1, r3a, r3b, K2, r5a, r5b, K3]. */
function path(hero: HeroId, id: SkillPathId, title: string, tagline: string, specs: NodeSpec[]): SkillPathDef {
  const layout: Array<{ row: SkillRow; slot: string; kind: 'minor' | 'keystone' }> = [
    { row: 1, slot: 'a', kind: 'minor' },
    { row: 1, slot: 'b', kind: 'minor' },
    { row: 2, slot: 'k', kind: 'keystone' },
    { row: 3, slot: 'a', kind: 'minor' },
    { row: 3, slot: 'b', kind: 'minor' },
    { row: 4, slot: 'k', kind: 'keystone' },
    { row: 5, slot: 'a', kind: 'minor' },
    { row: 5, slot: 'b', kind: 'minor' },
    { row: 6, slot: 'k', kind: 'keystone' },
  ];
  if (specs.length !== layout.length) throw new Error(`${hero} path ${id} needs 9 nodes`);
  return {
    id,
    title,
    tagline,
    nodes: specs.map((spec, i) => {
      const { slot: _slot, ...rest } = spec;
      void _slot;
      const l = layout[i];
      return {
        ...rest,
        id: `${hero}_${id}${l.row}${l.slot}`,
        hero,
        path: id,
        row: l.row,
        kind: l.kind,
      };
    }),
  };
}

export const SKILL_TREES: Record<HeroId, HeroSkillTree> = {
  garrik: {
    hero: 'garrik',
    paths: [
      path('garrik', 'A', 'Unkillable Juggernaut', 'Start the fight. Hold every mob’s attention.', [
        { name: 'Thick Chest Hair', short: '+40 max HP', detail: '+40 max HP.', ability: 'stats', icon: 'heart', mods: { maxHpFlat: 40 } },
        { name: 'Belly Bump', short: 'Charge stuns longer', detail: 'Shield-less Charge stun 0.5 → 0.9 s.', ability: 'q', icon: 'stun', mods: { chargeStunSec: 0.4 } },
        { name: 'Come At Me', short: 'Charge taunts everything it hits', detail: 'Shield-less Charge taunts every mob it hits for 3 s (they must attack Barney) and gives 5 Resilience stacks for 2 s.', ability: 'q', icon: 'ks_garrik_come_at_me' },
        { name: 'Mithril Everywhere Else', short: '+2% armor per stack', detail: 'Overconfident Resilience armor per stack 10% → 12%.', ability: 'passive', icon: 'shield', mods: { armorPerStack: 0.02 } },
        { name: 'Hairy Regen', short: 'Regen in combat at 3+ stacks', detail: 'While at 3+ Resilience stacks, regenerate 4 HP/s even in combat.', ability: 'passive', icon: 'regen', mods: { stackRegen: 4 } },
        { name: 'Nothing to Hide', short: 'Max stacks: bare chest turns to steel', detail: 'At 5 Resilience stacks the −10% armor flips to +25% (total damage cut capped at 70%), and allies within 6 m take 15% less damage.', ability: 'passive', icon: 'ks_garrik_nothing_to_hide' },
        { name: 'Big Hug', short: 'Cleave pulls mobs in', detail: 'Unburdened Cleave pulls enemies 1.5 m toward Barney instead of pushing them away.', ability: 'w', icon: 'pull' },
        { name: 'Second Breakfast', short: '+60 max HP', detail: '+60 max HP.', ability: 'stats', icon: 'heart', mods: { maxHpFlat: 60 } },
        { name: 'Earthshaker Chieftain', short: 'Slam taunts all, 40 s cooldown', detail: 'Earthquake Slam taunts everything it hits for 4 s, its cooldown drops 60 → 40 s, and Barney gets 5 Resilience stacks for 6 s.', ability: 'r', icon: 'ks_garrik_earthshaker' },
      ]),
      path('garrik', 'B', 'Reckless Berserker', 'Hit harder the more trouble you’re in.', [
        { name: 'Heavier Hammer', short: '+10% damage', detail: '+10% damage.', ability: 'stats', icon: 'sword', mods: { damagePct: 0.1 } },
        { name: 'Swing Wildly', short: 'Wider warhammer arc', detail: 'Chunky Warhammer arc 115° → 140°.', ability: 'lmb', icon: 'radius', mods: { lmbArcDeg: 25 } },
        { name: 'Blood Up', short: 'Stacks add damage and shockwaves', detail: 'Each Resilience stack also gives +6% damage. At 5 stacks every warhammer swing sends a shockwave through a 6 m cone for 40% damage.', ability: 'lmb', icon: 'ks_garrik_blood_up' },
        { name: 'Cleave Through', short: 'Cleave cooldown −1 s', detail: 'Unburdened Cleave cooldown 4.0 → 3.0 s.', ability: 'w', icon: 'clock', mods: { cdW: 1.0 } },
        { name: 'No Pain', short: 'Lifesteal when hurt', detail: '8% lifesteal on mobs while below 50% HP.', ability: 'passive', icon: 'fang', mods: { lifestealLowHp: 0.08 } },
        { name: 'Glass Torso', short: 'Take more, hit back harder', detail: 'Base armor −10% → −30%. Every hit Barney takes gives +4% damage for 4 s (stacks 10×).', ability: 'passive', icon: 'ks_garrik_glass_torso' },
        { name: 'Charge Again', short: 'Multi-hit charges refund half', detail: 'A Shield-less Charge that hits 2+ enemies refunds 50% of its cooldown.', ability: 'q', icon: 'clock' },
        { name: 'Crit Kilt', short: '+10% crit chance', detail: '+10% crit chance (15% → 25%).', ability: 'stats', icon: 'crit', mods: { critChance: 0.1 } },
        { name: 'Berserk Slam', short: 'Slam starts an 8 s Berserk', detail: 'Earthquake Slam starts an 8 s Berserk: +40% attack speed and 20% lifesteal, and Barney can’t drop below 1 HP for the first 3 s.', ability: 'r', icon: 'ks_garrik_berserk' },
      ]),
    ],
  },
  lyra: {
    hero: 'lyra',
    paths: [
      path('lyra', 'A', 'Toxic Zone', 'Own the ground. Nothing walks through it clean.', [
        { name: 'Extra Thorns', short: 'Bigger Briar Snare', detail: 'Briar Snare radius 3.2 → 4.0 m.', ability: 'q', icon: 'radius', mods: { snareRadius: 0.8 } },
        { name: 'Bramble Burn', short: 'Snares leave a thorn patch', detail: 'Briar Snare leaves a thorn patch for 2.2 s that deals 12 damage per second.', ability: 'q', icon: 'thorn' },
        { name: 'Unwashed Aura', short: 'Snares leave a musk cloud', detail: 'Briar Snare leaves a musk cloud for 4 s: enemies inside are slowed 30% and take +15% damage from everyone.', ability: 'q', icon: 'ks_lyra_unwashed_aura' },
        { name: 'Spare Thorns', short: 'Snare cooldown −1.5 s', detail: 'Briar Snare cooldown 5.0 → 3.5 s.', ability: 'q', icon: 'clock', mods: { cdQ: 1.5 } },
        { name: 'Sticky Sap', short: 'Longer root', detail: 'Briar Snare root 2.2 → 2.8 s.', ability: 'q', icon: 'stun', mods: { snareStunSec: 0.6 } },
        { name: 'Fungal Bloom', short: 'Missed snares become traps', detail: 'A Briar Snare that hits nobody arms as a hidden trap for 20 s (up to 3) and goes off on the first enemy that steps in.', ability: 'q', icon: 'ks_lyra_fungal_bloom' },
        { name: 'Rot', short: 'Clouds last longer and bite', detail: 'Musk clouds last 6 s and deal 15 damage per second.', ability: 'q', icon: 'thorn' },
        { name: 'Mycelium Network', short: 'Vault through a cloud: snare ready', detail: 'Ending a Vault Dash inside your own musk cloud or thorn patch refreshes Briar Snare.', ability: 'w', icon: 'boot' },
        { name: 'Patchouli Apocalypse', short: 'Hunter’s Mark bursts into a cloud', detail: 'Hunter’s Mark bursts on its first hit into a 6 m musk cloud that roots for 1.5 s and makes enemies deal 25% less damage for 5 s.', ability: 'r', icon: 'ks_lyra_apocalypse' },
      ]),
      path('lyra', 'B', 'Marksman Kiter', 'Never stop moving. Never stop shooting.', [
        { name: 'Fletching', short: '+10% Volley damage', detail: '+10% Piercing Volley damage.', ability: 'lmb', icon: 'sword', mods: { lmbDamagePct: 0.1 } },
        { name: 'Light Feet', short: 'Longer sprints', detail: 'Windrunner’s Stride after a takedown lasts 3.5 → 7 s, and Vault Dash Haste lasts 2.8 → 5 s.', ability: 'passive', icon: 'boot', mods: { strideSec: 3.5, vaultHasteSec: 2.2 } },
        { name: 'Skirmisher’s Rhythm', short: 'Shoot on the move to speed up', detail: 'Firing while moving builds Rhythm: +4% attack speed per stack (max 6, fades after 4 s). Vault Dash’s empowered shot pierces everything and deals ×1.8.', ability: 'lmb', icon: 'ks_lyra_rhythm' },
        { name: 'Long Bow', short: 'Volley range +20%', detail: 'Piercing Volley range 12.5 → 15 m.', ability: 'lmb', icon: 'radius', mods: { arrowRangePct: 0.2 } },
        { name: 'Second Vault', short: 'Vault cooldown −1.2 s', detail: 'Vault Dash cooldown 4.5 → 3.3 s.', ability: 'w', icon: 'clock', mods: { cdW: 1.2 } },
        { name: 'Downwind', short: 'The smell keeps melee off you', detail: 'Melee foes within 5 m of Fungalina are Chilled (28% slower) by the smell. +15% damage to targets more than 8 m away.', ability: 'passive', icon: 'ks_lyra_downwind' },
        { name: 'Heartseeker', short: '+10% crit chance', detail: '+10% crit chance (15% → 25%).', ability: 'stats', icon: 'crit', mods: { critChance: 0.1 } },
        { name: 'Pin Down', short: 'Every 4th volley chills', detail: 'Every 4th Piercing Volley Chills what it hits (28% slower).', ability: 'lmb', icon: 'snowflake' },
        { name: 'Hunter’s Volley', short: 'Three marks, Vault refreshes', detail: 'Hunter’s Mark fires 3 bolts in a 20° fan (70% damage each). Any bolt that hits refreshes Vault Dash.', ability: 'r', icon: 'ks_lyra_hunters_volley' },
      ]),
    ],
  },
  vaelen: {
    hero: 'vaelen',
    paths: [
      path('vaelen', 'A', 'Pyromancer Siege', 'Burn the camp down. Then the next one.', [
        { name: 'Bigger Bang', short: 'Bigger Cinder Nova', detail: 'Cinder Nova radius 4.5 → 5.5 m.', ability: 'q', icon: 'radius', mods: { novaRadius: 1.0 } },
        { name: 'Hot Hands', short: 'Burns last 50% longer', detail: 'Burn from Abuelo’s spells lasts 50% longer.', ability: 'lmb', icon: 'flame', mods: { burnDurationPct: 0.5 } },
        { name: 'Chain Reaction', short: 'Explosions spread the fire', detail: 'Death explosions ignite everything they hit, so they chain. Explosion radius 3 → 3.5 m.', ability: 'passive', icon: 'ks_vaelen_chain_reaction' },
        { name: 'Long Wall', short: 'Flame Wall 9 m long', detail: 'Flame Wall length 6 → 9 m.', ability: 'w', icon: 'radius', mods: { wallLength: 3 } },
        { name: 'Kindling', short: '+20% vs burning foes', detail: '+20% damage to burning enemies.', ability: 'passive', icon: 'flame', mods: { burningDamagePct: 0.2 } },
        { name: 'Self-Immolation Engine', short: 'Being on fire is good, actually', detail: 'Each Self-Burn stack on Abuelo gives +12% ability damage (up to +36%).', ability: 'passive', icon: 'ks_vaelen_immolation' },
        { name: 'Spawner Roaster', short: '+50% vs spawners and banners', detail: '+50% damage to spawners and enemy banners.', ability: 'passive', icon: 'tower', mods: { structurePct: 0.5 } },
        { name: 'Quick Fuse', short: 'Nova cooldown −1.2 s', detail: 'Cinder Nova cooldown 6.0 → 4.8 s.', ability: 'q', icon: 'clock', mods: { cdQ: 1.2 } },
        { name: 'Meteor Shower', short: 'Three meteors in a line', detail: 'Meteor Call drops 3 meteors in a line (60% damage each), each leaving a burning crater for 4 s.', ability: 'r', icon: 'ks_vaelen_meteor_shower' },
      ]),
      path('vaelen', 'B', 'Alchemist Sustain', 'Patch up the party. Mostly on purpose.', [
        { name: 'Poultice Plus', short: 'Bigger Salve heal', detail: 'Cooling Salve base heal 45 → 65 HP.', ability: 'e', icon: 'regen', mods: { salveHeal: 20 } },
        { name: 'Asbestos Poncho', short: 'Self-Burn hurts 40% less', detail: 'Self-Burn damage −40%.', ability: 'passive', icon: 'shield', mods: { selfBurnReduction: 0.4 } },
        { name: 'Shared Salve', short: 'Salve heals your buddy too', detail: 'Cooling Salve also heals the nearest ally within 8 m for 70% of the amount and clears their Chill and Burn.', ability: 'e', icon: 'ks_vaelen_shared_salve' },
        { name: 'Brew Kettle', short: 'Salve cooldown −1.5 s', detail: 'Cooling Salve cooldown 8.0 → 6.5 s.', ability: 'e', icon: 'clock', mods: { cdE: 1.5 } },
        { name: 'Warm Hearth', short: 'Flame Wall speeds allies up', detail: 'You and allies crossing Flame Wall get 2 s Haste, and crossing it no longer re-burns Abuelo.', ability: 'w', icon: 'boot' },
        { name: 'Controlled Burn', short: 'Self-Burn heals instead', detail: 'Self-Burn stacks heal Abuelo for 8 HP/s each instead of hurting him. Cooling Salve turns each cleansed stack into a 20 HP heal for allies within 6 m.', ability: 'passive', icon: 'ks_vaelen_controlled_burn' },
        { name: 'Smelling Salts', short: 'Salve gives a quick Aegis', detail: 'Cooling Salve also gives 1.5 s of Aegis (55% less damage).', ability: 'e', icon: 'shield', mods: { salveAegisSec: 1.5 } },
        { name: 'Hearty Stew', short: '+15% max HP', detail: '+15% max HP.', ability: 'stats', icon: 'heart', mods: { maxHpPct: 0.15 } },
        { name: 'Phoenix Poncho', short: 'Cheat death once every 90 s', detail: 'Once every 90 s, a killing blow instead leaves Abuelo at 30% HP, clears his Self-Burn and blasts a Cinder Nova around him.', ability: 'passive', icon: 'ks_vaelen_phoenix' },
      ]),
    ],
  },
  mirella: {
    hero: 'mirella',
    paths: [
      path('mirella', 'A', 'Glacial Lockdown', 'Nobody moves unless the Princess allows it.', [
        { name: 'Deep Freeze', short: 'Frost Ring freezes longer', detail: 'Frost Ring freeze 2.0 → 2.5 s.', ability: 'q', icon: 'stun', mods: { ringFreezeSec: 0.5 } },
        { name: 'Cold Snap', short: 'Chill slows harder', detail: 'Enemies Chilled by Brrr-gitta are slowed 38% instead of 28%.', ability: 'passive', icon: 'snowflake' },
        { name: 'Ice Prison', short: 'Pillar encases an enemy', detail: 'Glacial Pillar cast onto an enemy freezes it solid for 2.5 s (breaks Shield Slams). Rival heroes are Chilled instead.', ability: 'w', icon: 'ks_mirella_ice_prison' },
        { name: 'Royal Decree', short: 'Bigger Frost Ring', detail: 'Frost Ring radius 4.2 → 5.2 m.', ability: 'q', icon: 'radius', mods: { ringRadius: 1.0 } },
        { name: 'Lingering Frost', short: 'Blizzard lasts 7 s', detail: 'Blizzard lasts 5 → 7 s.', ability: 'r', icon: 'clock', mods: { blizzardSec: 2 } },
        { name: 'Royal Circulation', short: 'Her cold leaks onto everyone', detail: 'Poor Circulation goes public: enemies within 4 m are always Chilled, and Brrr-gitta can’t be slowed.', ability: 'passive', icon: 'ks_mirella_circulation' },
        { name: 'Brittle', short: 'Frozen foes take +20%', detail: 'Frozen enemies take +20% damage from Brrr-gitta and her allies.', ability: 'passive', icon: 'crit' },
        { name: 'Ice Quarry', short: 'Pillar cooldown −2.5 s', detail: 'Glacial Pillar cooldown 8.5 → 6.0 s.', ability: 'w', icon: 'clock', mods: { cdW: 2.5 } },
        { name: 'Absolute Zero', short: 'Blizzard freezes everything', detail: 'Blizzard freezes everything inside for 2 s when it lands, then freezes them again for 1 s every 2 s.', ability: 'r', icon: 'ks_mirella_absolute_zero' },
      ]),
      path('mirella', 'B', 'Shatter Burst', 'Freeze it. Then break it.', [
        { name: 'Sharper Shards', short: '+12% Ice Shard damage', detail: '+12% Ice Shard damage.', ability: 'lmb', icon: 'sword', mods: { lmbDamagePct: 0.12 } },
        { name: 'Icicle Splinter', short: 'Shards split on chilled foes', detail: 'An Ice Shard that hits a chilled enemy splits into 2 smaller shards (50% damage).', ability: 'lmb', icon: 'snowflake' },
        { name: 'Shatter', short: 'Shards break frozen foes', detail: 'An Ice Shard hitting a frozen enemy ends the freeze for ×2.5 damage in a 2.5 m burst.', ability: 'lmb', icon: 'ks_mirella_shatter' },
        { name: 'Quick Frost', short: 'Frost Ring cooldown −1 s', detail: 'Frost Ring cooldown 5.2 → 4.2 s.', ability: 'q', icon: 'clock', mods: { cdQ: 1.0 } },
        { name: 'Cold Blooded', short: '+10% vs chilled foes', detail: '+10% damage to chilled enemies.', ability: 'passive', icon: 'fang', mods: { chilledDamagePct: 0.1 } },
        { name: 'Cold Hands, Colder Heart', short: 'Spells chill you, shards hit harder', detail: 'Each Q, W or R Chills Brrr-gitta herself for 2 s, but her next 2 Ice Shards deal +40% and pierce.', ability: 'passive', icon: 'ks_mirella_colder_heart' },
        { name: 'Glass Crown', short: '+15% damage, −10% HP', detail: '+15% damage, −10% max HP.', ability: 'stats', icon: 'sword', mods: { damagePct: 0.15, maxHpPct: -0.1 } },
        { name: 'Avalanche', short: 'Pillars explode', detail: 'Glacial Pillar explodes for 120 damage (scales with damage) when it melts.', ability: 'w', icon: 'tower' },
        { name: 'Diamond Dust', short: 'Blizzard shatters what it chills', detail: 'Blizzard fires 3 shard waves (0, 1.5, 3 s) for 150% damage. Frozen enemies hit are Shattered for ×2.5.', ability: 'r', icon: 'ks_mirella_diamond_dust' },
      ]),
    ],
  },
  bedpania: {
    hero: 'bedpania',
    paths: [
      path('bedpania', 'A', 'Field Apothecary', 'Keep the duo standing through anything.', [
        { name: 'Fresh Linen', short: '+25 max HP', detail: '+25 max HP.', ability: 'stats', icon: 'heart', mods: { maxHpFlat: 25 } },
        { name: 'Stronger Steep', short: 'Poultice Splash heals +15 HP', detail: 'Poultice Splash ally heal 65 → 80 HP.', ability: 'q', icon: 'regen', mods: { poulticeHealFlat: 15 } },
        { name: 'Double Dosage', short: 'Bandage Wrap shield +55% & lasts 5 s', detail: 'Starchy Bandage Wrap shield increases +55% (90 → 140 HP) and lasts 5 s instead of 4 s.', ability: 'w', icon: 'ks_bedpania_double_dosage' },
        { name: 'Bedside Tea', short: 'Passive aura +3 HP/s & 6.5 m reach', detail: 'Tonic Hiccups healing aura +3 HP/s (6 → 9 HP/s) and radius 5 → 6.5 m.', ability: 'passive', icon: 'regen', mods: { auraHealBonus: 3, auraRadiusBonus: 1.5 } },
        { name: 'Quick Splint', short: 'Bandage Wrap cooldown −1.5 s', detail: 'Starchy Bandage Wrap cooldown 9.0 → 7.5 s.', ability: 'w', icon: 'clock', mods: { cdW: 1.5 } },
        { name: 'Triage Economy', short: 'Combat triage grants gold & −1 s CD', detail: 'Healing or shielding a damaged ally in combat awards +12 gold and shaves 1 s off Q, W, and E cooldowns (3 s cooldown).', ability: 'passive', icon: 'ks_bedpania_triage_economy' },
        { name: 'Steady Hands', short: '+10% cooldown haste', detail: 'Passive cooldown haste +12% → +22%.', ability: 'passive', icon: 'clock', mods: { hasteBonus: 0.1 } },
        { name: 'Extended Ward', short: 'Emergency Ward lasts +1.5 s', detail: 'Emergency Ward duration 4.5 → 6.0 s.', ability: 'r', icon: 'radius', mods: { wardDurationBonus: 1.5 } },
        { name: 'Miracle Elixir', short: 'Emergency Ward resets Q & W cooldowns', detail: 'Casting Emergency Ward immediately resets the cooldowns of Poultice Splash (Q) and Starchy Bandage Wrap (W).', ability: 'r', icon: 'ks_bedpania_miracle_elixir' },
      ]),
      path('bedpania', 'B', 'Malpractice Matron', 'The cure hurts worse than the disease.', [
        { name: 'Hungry Leeches', short: '+12% Leeches & Lint damage', detail: '+12% Leeches & Lint damage.', ability: 'lmb', icon: 'fang', mods: { lmbDamagePct: 0.12 } },
        { name: 'Heavy Bedpan', short: 'Bedside Manner +20 dmg & wider cone', detail: 'Bedside Manner +20 base damage and cone arc 110° → 130°.', ability: 'e', icon: 'sword', mods: { bedsideDamageFlat: 20, bedsideArcBonus: 20 } },
        { name: 'Spicy Poultice', short: 'Poultice shreds 18% armor for 4 s', detail: 'Poultice Splash applies −18% Armor Reduction for 4 s to enemies hit (they take +18% damage from all sources).', ability: 'q', icon: 'ks_bedpania_spicy_poultice' },
        { name: 'Brisk Rounds', short: 'Poultice Splash cooldown −1.2 s', detail: 'Poultice Splash cooldown 6.5 → 5.3 s.', ability: 'q', icon: 'clock', mods: { cdQ: 1.2 } },
        { name: 'Clinical Precision', short: 'Triage Mark bonus +8% → +15%', detail: 'Triage Mark from Leeches & Lint increases ally damage against marked targets from +8% to +15%.', ability: 'lmb', icon: 'crit', mods: { triageMarkBonus: 0.07 } },
        { name: 'Contagious Hiccups', short: '3-stack hiccup blasts 4.5 m interrupt', detail: 'Triggering the 3-stack Tonic Hiccups self-root emits a 4.5 m shockwave dealing 75 scaled damage and interrupting enemies (0.85 s stun).', ability: 'passive', icon: 'ks_bedpania_contagious_hiccups' },
        { name: 'Strict Regimen', short: 'Bedside Manner cooldown −2.0 s', detail: 'Bedside Manner cooldown 10.0 → 8.0 s.', ability: 'e', icon: 'clock', mods: { cdE: 2.0 } },
        { name: 'Bitter Tonic', short: '+12% ability damage', detail: '+12% damage on attacks and abilities.', ability: 'stats', icon: 'flame', mods: { damagePct: 0.12 } },
        { name: 'Doctor’s Orders', short: 'Bedside Manner stuns 1.2 s & hastes', detail: 'Bedside Manner stuns slammed enemies for 1.2 s and steals momentum for a 2 s Haste burst (+35% move speed).', ability: 'e', icon: 'ks_bedpania_doctors_orders' },
      ]),
    ],
  },
  sneaksworth: {
    hero: 'sneaksworth',
    paths: [
      path('sneaksworth', 'A', 'Silent-ish Blade', 'Strike from the shadows before the boots betray you.', [
        { name: 'Velvet Lining', short: '+8% move speed', detail: '+8% move speed.', ability: 'stats', icon: 'boot', mods: { speedPct: 0.08 } },
        { name: 'Keen Brass', short: '+12% Twin Brass Daggers dmg', detail: '+12% Twin Brass Daggers damage.', ability: 'lmb', icon: 'fang', mods: { lmbDamagePct: 0.12 } },
        { name: 'Oiled Hinges', short: 'Stealth +1.5 s & quieter boots', detail: 'Smoke & Spurs stealth lasts +1.5 s and brass boot jingle threshold increases by +1.0 s.', ability: 'w', icon: 'cloak' },
        { name: 'Quick Lunge', short: 'Shadow Lunge cooldown −1.2 s', detail: 'Shadow Lunge cooldown 6.0 → 4.8 s.', ability: 'q', icon: 'clock', mods: { cdQ: 1.2 } },
        { name: 'Shadow Poise', short: '+12% crit chance', detail: '+12% critical strike chance.', ability: 'stats', icon: 'crit', mods: { critChance: 0.12 } },
        { name: 'Backstab Etiquette', short: 'Stealth strikes deal +35% crit', detail: 'Attacks from stealth deal +35% bonus Backstab damage.', ability: 'passive', icon: 'dagger' },
        { name: 'Smoke Screen', short: 'Smoke & Spurs cooldown −2.0 s', detail: 'Smoke & Spurs cooldown 9.0 → 7.0 s.', ability: 'w', icon: 'clock', mods: { cdW: 2.0 } },
        { name: 'Cutthroat Edge', short: '+12% ability damage', detail: '+12% damage on attacks and abilities.', ability: 'stats', icon: 'sword', mods: { damagePct: 0.12 } },
        { name: 'Encore', short: 'Takedowns reset Q & grant stealth', detail: 'Hero or elite takedowns reset Shadow Lunge and grant 2.0 s of Stealth.', ability: 'r', icon: 'star' },
      ]),
      path('sneaksworth', 'B', 'Bells & Spurs', 'If they can hear you coming, make it hurt.', [
        { name: 'Heavy Spurs', short: '+25 max HP', detail: '+25 max HP.', ability: 'stats', icon: 'heart', mods: { maxHpFlat: 25 } },
        { name: 'Polished Brass', short: 'Shadow Lunge +20 damage', detail: 'Shadow Lunge deals +20 base damage.', ability: 'q', icon: 'sword', mods: { lungeDamageFlat: 20 } },
        { name: 'Weaponized Jingle', short: 'Boot Jingle blasts 55 AoE & chills', detail: 'Brass Boot Jingle pulse deals 55 scaled AoE damage and Chills nearby foes (28% slower).', ability: 'passive', icon: 'bolt' },
        { name: 'Spur Sweep', short: '+15% crit chance', detail: '+15% critical strike chance.', ability: 'stats', icon: 'crit', mods: { critChance: 0.15 } },
        { name: 'Curtain Haste', short: 'Curtain Call cooldown −6 s', detail: 'Cutthroat Curtain Call cooldown 32 → 26 s.', ability: 'r', icon: 'clock', mods: { cdR: 6.0 } },
        { name: 'Brass Spur Gouge', short: 'Shadow Lunge shreds 20% armor', detail: 'Shadow Lunge applies −20% Armor Reduction for 4 s to enemies hit.', ability: 'q', icon: 'fang' },
        { name: 'Showstopper', short: '+15% damage', detail: '+15% damage on all attacks and abilities.', ability: 'stats', icon: 'flame', mods: { damagePct: 0.15 } },
        { name: 'Wide Stage', short: 'Curtain Call radius +1.2 m', detail: 'Cutthroat Curtain Call radius 4.5 → 5.7 m.', ability: 'r', icon: 'radius', mods: { curtainRadiusBonus: 1.2 } },
        { name: 'Grand Finale', short: 'Curtain Call stuns 1.5 s & +25% dmg', detail: 'Cutthroat Curtain Call stuns for 1.5 s and deals +25% bonus execute damage.', ability: 'r', icon: 'crown' },
      ]),
    ],
  },
  barnaby: {
    hero: 'barnaby',
    paths: [
      path('barnaby', 'A', 'Human Resources', 'Maximize intern headcount while minimizing paperwork.', [
        { name: 'Ergonomic Robes', short: '+25 max HP', detail: '+25 max HP.', ability: 'stats', icon: 'heart', mods: { maxHpFlat: 25 } },
        { name: 'Sharp Red Ink', short: '+12% Red-Tape Bolt damage', detail: '+12% Red-Tape Bolt damage.', ability: 'lmb', icon: 'fang', mods: { lmbDamagePct: 0.12 } },
        { name: 'Unpaid Overtime', short: 'Max Skeleton Interns +1 (up to 4)', detail: 'Max active Skeleton Interns increases from 3 to 4, and each deals +4 bonus DPS.', ability: 'passive', icon: 'skull' },
        { name: 'Fast Onboarding', short: 'Unpaid Internship CD −1.2 s', detail: 'Unpaid Internship cooldown 6.5 → 5.3 s.', ability: 'q', icon: 'clock', mods: { cdQ: 1.2 } },
        { name: 'Rubber Stamp', short: 'Form 12-B Stamp CD −1.5 s', detail: 'Form 12-B Stamp cooldown 8.5 → 7.0 s.', ability: 'w', icon: 'clock', mods: { cdW: 1.5 } },
        { name: 'Fast-Track Paperwork', short: 'Form 12-B heals 45 HP & hastes', detail: 'Casting Form 12-B Stamp heals Barnaby for 45 HP and grants +15% speed for 2.5 s.', ability: 'w', icon: 'regen' },
        { name: 'Quarterly Review', short: '+12% ability damage', detail: '+12% damage on attacks and abilities.', ability: 'stats', icon: 'sword', mods: { damagePct: 0.12 } },
        { name: 'Longer Meeting', short: 'Hostile Takeover lasts +1.5 s', detail: 'Hostile Takeover duration 4.0 → 5.5 s.', ability: 'r', icon: 'radius', mods: { takeoverDurationBonus: 1.5 } },
        { name: 'Severance Package', short: 'Hostile Takeover bursts +110 dmg', detail: 'Hostile Takeover detonates for +110 scaled burst damage on cast.', ability: 'r', icon: 'flame' },
      ]),
      path('barnaby', 'B', 'Union Buster', 'Turn every picket line into a hostile workplace.', [
        { name: 'Firm Memo', short: '+10% ability damage', detail: '+10% damage on attacks and abilities.', ability: 'stats', icon: 'sword', mods: { damagePct: 0.1 } },
        { name: 'Heavy Binder', short: 'Form 12-B Stamp +20 damage', detail: 'Form 12-B Stamp deals +20 base damage.', ability: 'w', icon: 'hammer', mods: { stampDamageFlat: 20 } },
        { name: 'Scab Skeletons', short: 'Labor Strike deals 40 AoE DPS', detail: 'During a Guild Labor Audit Strike, picketing interns swing signs for 40 AoE DPS around Barnaby.', ability: 'passive', icon: 'bolt' },
        { name: 'Bulk Hiring', short: 'Unpaid Internship +20 damage', detail: 'Unpaid Internship burst deals +20 base damage.', ability: 'q', icon: 'flame', mods: { internDamageFlat: 20 } },
        { name: 'Hostile Merger', short: 'Hostile Takeover CD −8 s', detail: 'Hostile Takeover cooldown 40 → 32 s.', ability: 'r', icon: 'clock', mods: { cdR: 8.0 } },
        { name: 'Audit Penalty', short: 'Form 12-B shreds 18% armor', detail: 'Form 12-B Stamp applies −18% Armor Reduction for 4 s to enemies hit.', ability: 'w', icon: 'fang' },
        { name: 'Overtime Clause', short: '+12% crit chance', detail: '+12% critical strike chance.', ability: 'stats', icon: 'crit', mods: { critChance: 0.12 } },
        { name: 'Crunched Numbers', short: '+12% damage', detail: '+12% damage on attacks and abilities.', ability: 'stats', icon: 'sword', mods: { damagePct: 0.12 } },
        { name: 'Executive Bonus', short: 'Q CD −2 s & summons 2 interns', detail: 'Unpaid Internship cooldown −2.0 s and summons 2 Skeleton Interns per cast.', ability: 'q', icon: 'crown' },
      ]),
    ],
  },
  reginald: {
    hero: 'reginald',
    paths: [
      path('reginald', 'A', 'First-Class Vault', 'Immovable brass luggage with compound interest.', [
        { name: 'Riveted Corners', short: '+35 max HP', detail: '+35 max HP.', ability: 'stats', icon: 'heart', mods: { maxHpFlat: 35 } },
        { name: 'Sturdy Handles', short: 'Baggage Claim CD −1.2 s', detail: 'Baggage Claim cooldown 7.0 → 5.8 s.', ability: 'q', icon: 'clock', mods: { cdQ: 1.2 } },
        { name: 'Reinforced Latches', short: 'Baggage Claim shield +60 HP', detail: 'Baggage Claim Trunk Shield increases 70 → 130 HP and lasts 4.5 s.', ability: 'q', icon: 'shield' },
        { name: 'Brass Padding', short: '+8% armor', detail: '+8% base Armor.', ability: 'stats', icon: 'shield', mods: { armorBonus: 0.08 } },
        { name: 'Brisk Waddle', short: '+8% move speed', detail: '+8% move speed.', ability: 'stats', icon: 'boot', mods: { speedPct: 0.08 } },
        { name: 'Compound Interest', short: '+4 gold / 10 s at ≥2 Hoard', detail: 'While carrying ≥2 Hoard Stacks (500+ gold), Reginald generates +4 bonus gold every 10 s.', ability: 'passive', icon: 'coin' },
        { name: 'Heavy Vault', short: '+45 max HP', detail: '+45 max HP.', ability: 'stats', icon: 'heart', mods: { maxHpFlat: 45 } },
        { name: 'Express Check-In', short: 'Vault Drop CD −8 s', detail: 'First-Class Vault Drop cooldown 44 → 36 s.', ability: 'r', icon: 'clock', mods: { cdR: 8.0 } },
        { name: 'VIP Express', short: 'Vault Drop grants +35% speed 4 s', detail: 'First-Class Vault Drop grants a 4 s Haste burst (+35% speed) and ignores Hoard slow.', ability: 'r', icon: 'crown' },
      ]),
      path('reginald', 'B', 'Oversize Surcharge', 'Every extra pound of luggage hits like a freight train.', [
        { name: 'Brass Knuckles', short: '+12% Trunk Wallop damage', detail: '+12% Steamer Trunk Wallop damage.', ability: 'lmb', icon: 'hammer', mods: { lmbDamagePct: 0.12 } },
        { name: 'Overpacked Valise', short: 'Excess Baggage +25 damage', detail: 'Excess Baggage Toss deals +25 base damage.', ability: 'w', icon: 'sword', mods: { valiseDamageFlat: 25 } },
        { name: 'Heavy Tip', short: 'Trunk Wallop +18 dmg & chills', detail: 'Steamer Trunk Wallop deals +18 bonus damage and Chills targets (28% slower) for 1.5 s.', ability: 'lmb', icon: 'hammer' },
        { name: 'Quick Toss', short: 'Excess Baggage CD −1.5 s', detail: 'Excess Baggage Toss cooldown 7.5 → 6.0 s.', ability: 'w', icon: 'clock', mods: { cdW: 1.5 } },
        { name: 'Customs Stamp', short: '+12% ability damage', detail: '+12% damage on attacks and abilities.', ability: 'stats', icon: 'sword', mods: { damagePct: 0.12 } },
        { name: 'Lost Luggage', short: 'Valise +1.2 m & shreds 18% armor', detail: 'Excess Baggage Toss radius +1.2 m and shreds 18% armor for 4 s.', ability: 'w', icon: 'radius' },
        { name: 'Gold-Plated', short: '+12% crit chance', detail: '+12% critical strike chance.', ability: 'stats', icon: 'crit', mods: { critChance: 0.12 } },
        { name: 'Freight Charge', short: 'Baggage Claim +30 damage', detail: 'Baggage Claim deals +30 base damage.', ability: 'q', icon: 'flame', mods: { baggageDamageFlat: 30 } },
        { name: 'Custom Duty', short: 'Vault Drop +35% vs bosses/banners', detail: 'First-Class Vault Drop deals +35% bonus damage to bosses, spawners, and enemy banners.', ability: 'r', icon: 'star' },
      ]),
    ],
  },
};

const NODE_INDEX: Map<string, SkillNodeDef> = new Map();
for (const tree of Object.values(SKILL_TREES)) {
  for (const p of tree.paths) for (const n of p.nodes) NODE_INDEX.set(n.id, n);
}

export function getSkillNode(id: string): SkillNodeDef | undefined {
  return NODE_INDEX.get(id);
}

export function getHeroSkillNodes(hero: HeroId): SkillNodeDef[] {
  return SKILL_TREES[hero].paths.flatMap((p) => p.nodes);
}

/** Minimal hero view the rules need (works for PlayerState on both sides). */
export interface SkillHolder {
  heroClass: HeroId;
  level: number;
  skillNodes: string[];
}

export function skillPointsEarned(level: number): number {
  return Math.max(0, level);
}

export function unspentSkillPoints(h: SkillHolder): number {
  return Math.max(0, skillPointsEarned(h.level) - h.skillNodes.length);
}

export function pointsInPath(h: SkillHolder, pathId: SkillPathId): number {
  let n = 0;
  for (const id of h.skillNodes) {
    const node = NODE_INDEX.get(id);
    if (node && node.hero === h.heroClass && node.path === pathId) n += 1;
  }
  return n;
}

export type SkillUnlockCheck =
  | { ok: true }
  | { ok: false; reason: 'unknown' | 'wrong_hero' | 'owned' | 'no_points' | 'level' | 'path_points'; needLevel?: number; needPathPoints?: number };

export function canUnlockSkillNode(h: SkillHolder, nodeId: string): SkillUnlockCheck {
  const node = NODE_INDEX.get(nodeId);
  if (!node) return { ok: false, reason: 'unknown' };
  if (node.hero !== h.heroClass) return { ok: false, reason: 'wrong_hero' };
  if (h.skillNodes.includes(nodeId)) return { ok: false, reason: 'owned' };
  const gate = SKILL_ROWS[node.row];
  if (h.level < gate.minLevel) return { ok: false, reason: 'level', needLevel: gate.minLevel };
  if (pointsInPath(h, node.path) < gate.pathPoints) {
    return { ok: false, reason: 'path_points', needPathPoints: gate.pathPoints };
  }
  if (unspentSkillPoints(h) <= 0) return { ok: false, reason: 'no_points' };
  return { ok: true };
}

/** Sum of one modifier across every node the hero owns. */
export function skillMod(h: { skillNodes?: string[] }, key: string): number {
  let sum = 0;
  for (const id of h.skillNodes ?? []) {
    const v = NODE_INDEX.get(id)?.mods?.[key];
    if (v) sum += v;
  }
  return sum;
}

/** Does the hero own this node? Node ids look like `garrik_A2k` (hero, path, row, slot). */
export function hasSkill(h: { skillNodes?: string[] }, nodeId: string): boolean {
  return Boolean(h.skillNodes?.includes(nodeId));
}

/**
 * Next node a bot (or the "1-click" prompt) should take on a path: the first unlockable node in row
 * order; when that path is done or blocked, the first unlockable node of the other path.
 */
export function nextNodeOnPath(h: SkillHolder, pathId: SkillPathId): SkillNodeDef | null {
  const tree = SKILL_TREES[h.heroClass];
  const order = pathId === 'A' ? [tree.paths[0], tree.paths[1]] : [tree.paths[1], tree.paths[0]];
  for (const p of order) {
    for (const n of p.nodes) {
      if (canUnlockSkillNode(h, n.id).ok) return n;
    }
  }
  return null;
}
