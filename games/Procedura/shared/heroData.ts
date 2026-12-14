import { BARNEY_BASE_ARMOR, COMBAT_PACING } from './balanceConfig.js';

export type HeroId =
  | 'garrik'
  | 'vaelen'
  | 'lyra'
  | 'mirella'
  | 'bedpania'
  | 'sneaksworth'
  | 'barnaby'
  | 'reginald';
export type HeroClass = HeroId;

const tuneHeroHp = (base: number): number => Math.round(base * COMBAT_PACING.heroBaseHpMult);
const tuneHeroSpeed = (base: number): number => Number((base * COMBAT_PACING.heroMoveSpeedMult).toFixed(2));
const tuneHeroLmbCd = (base: number): number => Number((base * COMBAT_PACING.heroLmbCooldownMult).toFixed(2));

export type AbilityCastMode = 'instant' | 'indicator';

export interface AbilityDescriptor {
  key: 'LMB' | 'Q' | 'W' | 'E' | 'R';
  displayKey: 'LMB' | 'Q' | 'W' | 'E' | 'R';
  gamepadBind: 'RT' | 'LB' | 'RB' | 'B' | 'LT';
  name: string;
  cooldown: number;
  damage: number;
  shortSummary: string;
  tooltipDetails: string;
  description: string;
  telegraphShape: 'cone' | 'line' | 'circle' | 'self_ring';
  castMode: AbilityCastMode;
  range: number;
  radius: number;
  arcDegrees?: number;
}

export interface HeroMetadata {
  id: HeroId; // Internal key (models, rigs, telemetry, protocol). Never shown to players.
  name: string; // Full display name (Character Select, victory screen)
  shortName: string; // Short display name where space is tight (HUD, kill feed, scoreboard)
  epithet: string;
  title: string;
  badge: string;
  shortRole: string;
  role: string;
  portraitPath: string;
  passiveName: string;
  passiveSummary: string;
  passiveTooltip: string;
  passiveDesc: string;
  description: string;
  maxHp: number;
  baseArmor: number; // negative = bare-chested hubris paradox
  outOfCombatRegen: number; // HP/sec when out of combat
  collisionRadius: number;
  moveSpeed: number;
  baseDamage: number;
  accentColor: string;
  modelPath?: string;
  weaponPath?: string;
  abilities: {
    lmb: AbilityDescriptor;
    q: AbilityDescriptor;
    w?: AbilityDescriptor; // W / RMB slot: ability 2 for the six 4-slot heroes, Flame Wall / Bandage Wrap for the 5-slot ones
    e?: AbilityDescriptor; // E / Space slot: only the 5-slot heroes (Abuelo Cooling Salve, Bedpania Bedside Manner) have one
    r: AbilityDescriptor;
  };
  // Skill trees live in shared/skillTrees.ts (SKILL_TREES[id])
}

export const HERO_ROSTER: Record<HeroId, HeroMetadata> = {
  garrik: {
    id: 'garrik',
    name: 'Barney McBare',
    shortName: 'Barney',
    epithet: 'Chieftain of Clan Soft-Spot',
    title: 'Chieftain of Clan Soft-Spot',
    badge: '0% TORSO ARMOR',
    shortRole: 'Vanguard',
    role: '0% TORSO ARMOR',
    portraitPath: '/portraits/garrik.webp',
    passiveName: 'Overconfident Resilience',
    passiveSummary:
      'Takes extra damage from sheer hubris, but gets tougher and faster the more idiots surround him.',
    passiveTooltip:
      '-10% base armor, +14 HP/s out-of-combat regen. Gains +10% Armor and +10% Attack Speed per enemy within 6m (stacks up to 5x).',
    passiveDesc:
      'Takes extra damage from sheer hubris, but gets tougher and faster the more idiots surround him.',
    description:
      "Wears a king's ransom in Mithril everywhere except his vital organs. Insists the breeze improves his swing.",
    maxHp: tuneHeroHp(195),
    baseArmor: BARNEY_BASE_ARMOR,
    outOfCombatRegen: 14,
    collisionRadius: 0.72,
    moveSpeed: tuneHeroSpeed(7.5),
    baseDamage: 42,
    accentColor: '#c83e2b',
    modelPath: '/models/garrik/garrik.glb',
    weaponPath: '/models/garrik/warhammer.glb',
    abilities: {
      lmb: {
        key: 'LMB',
        displayKey: 'LMB',
        gamepadBind: 'RT',
        name: 'Chunky Warhammer',
        cooldown: tuneHeroLmbCd(0.46),
        damage: 42,
        shortSummary: 'Heavy cleave. Swings faster when outnumbered.',
        tooltipDetails:
          '42 Base Damage • 0.58s CD • 3.5m range (115° arc). Swing speed scales with Overconfident Resilience stacks.',
        description: 'Heavy horizontal warhammer strike accelerated by Overconfident Resilience stacks.',
        telegraphShape: 'cone',
        castMode: 'instant',
        range: 3.5,
        radius: 3.5,
        arcDegrees: 115,
      },
      q: {
        key: 'Q',
        displayKey: 'Q',
        gamepadBind: 'LB',
        name: 'Shield-less Charge',
        cooldown: 8.0,
        damage: 80,
        shortSummary: 'Shoulder-check through foes. Stuns on impact.',
        tooltipDetails:
          '80 Base Damage • 8.0s CD • 12.0m dash (1.5m width). Knocks back and stuns enemies for 0.5s.',
        description:
          'Dash 12 units forward with pure meaty force, knocking back & stunning foes (0.5s) and ending in a shoulder bash.',
        telegraphShape: 'line',
        castMode: 'instant',
        range: 12.0,
        radius: 1.5,
      },
      w: {
        key: 'W',
        displayKey: 'W',
        gamepadBind: 'RB',
        name: 'Unburdened Cleave',
        cooldown: 4.0,
        damage: 120,
        shortSummary: 'Wide 180° sweep. Slows everything it hits.',
        tooltipDetails:
          '120 Base Damage • 4.0s CD • 4.2m range (180° arc). Applies a 15% movement slow to all targets hit. Cast with RMB / Shift.',
        description:
          'Sweep the huge warhammer in a wide 180° forward arc, dealing 120 base damage and applying a 15% slow.',
        telegraphShape: 'cone',
        castMode: 'instant',
        range: 4.2,
        radius: 4.2,
        arcDegrees: 180,
      },
      r: {
        key: 'R',
        displayKey: 'R',
        gamepadBind: 'LT',
        name: 'Earthquake Slam',
        cooldown: 60.0,
        damage: 350,
        shortSummary: 'Leap and shatter the floor. Stuns & interrupts bosses.',
        tooltipDetails:
          'Ultimate (Lv.4) • 350 Hybrid Damage • 60.0s CD • 8.0m shockwave radius. 1.5s AoE stun and interrupts boss channels.',
        description:
          'Ultimate (Lv.4): Leap and slam the warhammer down for an 8m shockwave (350 hybrid damage, 1.5s AoE stun, interrupts boss channeling).',
        telegraphShape: 'self_ring',
        castMode: 'instant',
        range: 0,
        radius: 8.0,
      },
    },
  },
  vaelen: {
    id: 'vaelen',
    name: 'Abuelo Char-Beard',
    shortName: 'Abuelo',
    epithet: 'The Accidental Ash-Maker',
    title: 'The Accidental Ash-Maker',
    badge: 'HIGH AOE • HIGHLY FLAMMABLE',
    shortRole: 'Ash-Mage',
    role: 'HIGH AOE • HIGHLY FLAMMABLE',
    portraitPath: '/portraits/vaelen.webp',
    modelPath: '/models/vaelen/vaelen.glb',
    passiveName: 'Accidental Pyromaniac',
    passiveSummary: 'Burning foes explode on death. Big spells risk singeing Abuelo.',
    passiveTooltip:
      'Enemies ignited by Abuelo take +15% damage and detonate on death for 45 AoE damage (3m radius). Casting Q, W, or R applies 1 stack of Self-Burn (8 HP/s for 4s, stacks up to 3x).',
    passiveDesc: 'Burning foes explode on death. Big spells risk singeing Abuelo.',
    description:
      "Retired from the High Conclave for 'enthusiastic indoor combustion.' Insists the burning smell is just pure arcane mastery.",
    maxHp: tuneHeroHp(130),
    baseArmor: 0,
    outOfCombatRegen: 4,
    collisionRadius: 0.55,
    moveSpeed: tuneHeroSpeed(7.7),
    baseDamage: 38,
    accentColor: '#e67e22',
    abilities: {
      lmb: {
        key: 'LMB',
        displayKey: 'LMB',
        gamepadBind: 'RT',
        name: 'Firebolt',
        cooldown: tuneHeroLmbCd(0.55),
        damage: 38,
        shortSummary: 'Safe ember flick. Zero self-burn risk.',
        tooltipDetails:
          'Fires a fast ember bolt toward cursor (38 damage, 0.69s CD, applies Burn). Does NOT apply Self-Burn.',
        description: 'Fires a fast ember bolt toward cursor (38 damage, applies Burn, 0 Self-Burn).',
        telegraphShape: 'line',
        castMode: 'instant',
        range: 11.5,
        radius: 0.42,
      },
      q: {
        key: 'Q',
        displayKey: 'Q',
        gamepadBind: 'LB',
        name: 'Cinder Nova',
        cooldown: 6.0,
        damage: 110,
        shortSummary: 'Violent ash blast. Melts spawners—and eyebrows.',
        tooltipDetails:
          'Detonates a 4.5m ring of ash around Abuelo (110 damage, +50% bonus damage to Mob Spawners & Enemy Banners, 6s CD). Applies 1 Self-Burn stack.',
        description:
          'Detonates a 4.5m ring of ash around Abuelo (110 damage, +50% vs Spawners & Enemy Banners). Applies 1 Self-Burn stack.',
        telegraphShape: 'self_ring',
        castMode: 'instant',
        range: 0,
        radius: 4.5,
      },
      w: {
        key: 'W',
        displayKey: 'W',
        gamepadBind: 'RB',
        name: 'Flame Wall',
        cooldown: 9.0,
        damage: 40,
        shortSummary: 'Scorching choke-point barrier. Watch your own poncho.',
        tooltipDetails:
          'Raises a 6m wall of fire perpendicular to aim for 4.5s (40 DPS + 25% slow to enemies crossing it, 9s CD; cast with RMB / Shift). Applies 1 Self-Burn stack on cast and refreshes it if Abuelo walks through it.',
        description:
          'Raises a 6m wall of fire perpendicular to aim for 4.5s (40 DPS + 25% slow). Applies 1 Self-Burn stack and refreshes if Abuelo crosses it.',
        telegraphShape: 'line',
        castMode: 'indicator',
        range: 8.5,
        radius: 3.0,
      },
      e: {
        key: 'E',
        displayKey: 'E',
        gamepadBind: 'B',
        name: 'Cooling Salve',
        cooldown: 8.0,
        damage: 0,
        shortSummary: 'Slap on highland poultice. Douses self-burn and heals.',
        tooltipDetails:
          'Cleanses all Self-Burn stacks immediately and restores 45 HP (+20 bonus HP per stack cleansed) over 1.5s (8s CD; cast with E / Space). Brief +15% move speed burst while patting out embers.',
        description:
          'Cleanses all Self-Burn stacks and restores 45 HP (+20 per cleansed stack) over 1.5s with a +15% speed burst.',
        telegraphShape: 'self_ring',
        castMode: 'instant',
        range: 0,
        radius: 2.2,
      },
      r: {
        key: 'R',
        displayKey: 'R',
        gamepadBind: 'LT',
        name: 'Meteor Call',
        cooldown: 35.0,
        damage: 280,
        shortSummary: 'Calls a massive falling ember. Stand well back.',
        tooltipDetails:
          'Ultimate (Lv.4): Telegraphs a 5m impact zone for 1.2s, then drops a giant flaming boulder (280 AoE damage, 1.2s stun, massive spawner/boss damage, 35s CD). Applies 2 Self-Burn stacks on cast.',
        description:
          'Ultimate (Lv.4): Telegraphs a 5m zone for 1.2s, then drops a flaming boulder (280 AoE damage, 1.2s stun). Applies 2 Self-Burn stacks.',
        telegraphShape: 'circle',
        castMode: 'indicator',
        range: 11.5,
        radius: 5.0,
      },
    },
  },
  lyra: {
    id: 'lyra',
    name: 'Lady Fungalina Patchouli',
    shortName: 'Fungalina',
    epithet: 'The Unseen Musk-Scout',
    title: 'The Unseen Musk-Scout',
    badge: '100% ORGANIC • 0% SOAP',
    shortRole: 'Briar-Ranger',
    role: '100% ORGANIC • 0% SOAP',
    portraitPath: '/portraits/lyra.webp',
    modelPath: '/models/lyra/lyra.glb',
    weaponPath: '/models/lyra/shield_bow.glb',
    passiveName: 'Windrunner’s Stride',
    passiveSummary: 'Sprints faster after kills or escaping trouble.',
    passiveTooltip:
      '+24% Move Speed while kiting away from enemies within 6.5m. Any takedown grants Haste (+35% Move Speed for 3.5s). +5 HP/s out-of-combat regen. Her Briar Snare Trap also reveals rivals hiding in brush for 1.5s.',
    passiveDesc: 'Sprints faster after kills or escaping trouble.',
    description:
      'Hides behind a literal slab of oak bark. Would be invisible if not for the artisanal garlic.',
    maxHp: tuneHeroHp(135),
    baseArmor: 0,
    outOfCombatRegen: 5,
    collisionRadius: 0.52,
    moveSpeed: tuneHeroSpeed(9.0),
    baseDamage: 28,
    accentColor: '#4c8c4a',
    abilities: {
      lmb: {
        key: 'LMB',
        displayKey: 'LMB',
        gamepadBind: 'RT',
        name: 'Piercing Volley',
        cooldown: tuneHeroLmbCd(0.32),
        damage: 28,
        shortSummary: 'Rapid longbow arrows fired downrange.',
        tooltipDetails: '28 Base Damage • 0.40s CD • 12.5m line. Fast longbow arrow that strikes on impact.',
        description: 'Rapid longbow arrow fired downrange, disappearing on impact.',
        telegraphShape: 'line',
        castMode: 'instant',
        range: 12.5,
        radius: 0.35,
      },
      q: {
        key: 'Q',
        displayKey: 'Q',
        gamepadBind: 'LB',
        name: 'Briar Snare Trap',
        cooldown: 5.0,
        damage: 34,
        shortSummary: 'Toss thorns to root and stun rivals.',
        tooltipDetails:
          '34 Base Damage • 5.0s CD • 8.5m range, 3.2m radius. Roots and stuns enemies or rivals for 2.2s. The trap reveals rivals hiding in brush for 1.5s.',
        description: 'Tosses a thorn snare that roots & stuns enemies or rivals in a 3.2m zone for 2.2s.',
        telegraphShape: 'circle',
        castMode: 'indicator',
        range: 8.5,
        radius: 3.2,
      },
      w: {
        key: 'W',
        displayKey: 'W',
        gamepadBind: 'RB',
        name: 'Vault Dash',
        cooldown: 4.5,
        damage: 0,
        shortSummary: 'Acrobatic tumble that empowers your next shot.',
        tooltipDetails:
          '4.5s CD • 4.8m dash in aim direction. Grants Haste and empowers your next Piercing Volley. Cast with RMB / Shift.',
        description: 'Acrobatic 4.8m dash in aim direction, granting Haste and empowering your next shot.',
        telegraphShape: 'line',
        castMode: 'instant',
        range: 4.8,
        radius: 1.0,
      },
      r: {
        key: 'R',
        displayKey: 'R',
        gamepadBind: 'LT',
        name: 'Hunter’s Mark',
        cooldown: 16.0,
        damage: 154,
        shortSummary: 'Deadeye bolt built for boss executions.',
        tooltipDetails:
          'Ultimate (Lv.4) • 154 Base Damage • 16.0s CD • 15.0m line. Deals 2.2x damage to Minibosses & Elites.',
        description: 'Ultimate (Lv.4): Fires a lethal deadeye bolt dealing massive burst (2.2x vs Miniboss & Elites).',
        telegraphShape: 'line',
        castMode: 'indicator',
        range: 15.0,
        radius: 0.65,
      },
    },
  },
  mirella: {
    id: 'mirella',
    name: 'Princess Brrr-gitta',
    shortName: 'Brrr-gitta',
    epithet: 'The Royal Ice-Cube',
    title: 'The Royal Ice-Cube',
    badge: 'ZERO CHILL',
    shortRole: 'Frostbinder',
    role: 'ZERO CHILL',
    portraitPath: '/portraits/mirella.webp',
    modelPath: '/models/mirella/mirella.glb',
    passiveName: 'Permafrost Chill',
    passiveSummary: 'Spells freeze foes down to a crawl.',
    passiveTooltip:
      'Chill slows movement by 28%. Ice Shards Chill mobs for 3.8s and rival heroes for 1.8s; Frost Ring and Blizzard Chill mobs for 3.5s. Self-Chill shivering is cosmetic only and never slows Brrr-gitta.',
    passiveDesc: 'Spells freeze foes down to a crawl.',
    description:
      'Solves every dungeon dispute by freezing both the monster and whoever asked a follow-up question.',
    maxHp: tuneHeroHp(130),
    baseArmor: 0,
    outOfCombatRegen: 4,
    collisionRadius: 0.55,
    moveSpeed: tuneHeroSpeed(7.9),
    baseDamage: 31,
    accentColor: '#38bdf8',
    abilities: {
      lmb: {
        key: 'LMB',
        displayKey: 'LMB',
        gamepadBind: 'RT',
        name: 'Ice Shard',
        cooldown: tuneHeroLmbCd(0.42),
        damage: 31,
        shortSummary: 'Sharp frost lance that chills and splashes on impact.',
        tooltipDetails:
          '31 Base Damage • 0.53s CD • 24m line, 1.8m splash AoE. Chills mobs (3.8s) and rival heroes (1.8s).',
        description: 'Launches a crystalline frost lance up to 24m that bursts in a 1.8m AoE on impact and Chills foes.',
        telegraphShape: 'line',
        castMode: 'instant',
        range: 24.0,
        radius: 0.38,
      },
      q: {
        key: 'Q',
        displayKey: 'Q',
        gamepadBind: 'LB',
        name: 'Frost Ring',
        cooldown: 5.2,
        damage: 39,
        shortSummary: 'Expanding frost nova that freezes mobs and roots rivals.',
        tooltipDetails:
          '39 Base Damage (1.25× Base Dmg) • 5.2s CD • 4.2m self-ring. Freezes mobs for 2.0s (Chills 3.5s); Roots rival heroes for 0.9s (Chills 2.2s).',
        description: 'Unleashes an expanding 4.2m ring of frost that Freezes mobs for 2.0s and Roots + Chills rival heroes for 0.9s.',
        telegraphShape: 'self_ring',
        castMode: 'instant',
        range: 0,
        radius: 4.2,
      },
      w: {
        key: 'W',
        displayKey: 'W',
        gamepadBind: 'RB',
        name: 'Glacial Pillar',
        cooldown: 8.5,
        damage: 30,
        shortSummary: 'Raise solid ice walls to block chokepoints.',
        tooltipDetails:
          '30 Base Damage • 8.5s CD • 8.5m range, 2.0m impact AoE. Solid 1.35m ice spire lasts 5.5s and blocks corridors. Cast with RMB / Shift.',
        description: 'Raises a solid 1.35m ice spire at target location for 5.5s (2.0m impact AoE), blocking corridors and Chilling foes.',
        telegraphShape: 'circle',
        castMode: 'indicator',
        range: 8.5,
        radius: 2.0,
      },
      r: {
        key: 'R',
        displayKey: 'R',
        gamepadBind: 'LT',
        name: 'Blizzard',
        cooldown: 18.0,
        damage: 304,
        shortSummary: 'Call a freezing storm over key objectives.',
        tooltipDetails:
          'Ultimate (Lv.4) • 38/tick (~304 total PvE, 0.6× PvP) • 18.0s CD • 10.5m range, 6.0m storm for 5.0s that Chills mobs for 3.5s and rival heroes for 1.5s.',
        description: 'Ultimate (Lv.4): Summons a 6.0m freezing storm for 5.0s dealing 38/tick (~304 total PvE, 0.6× PvP) and Chilling all inside.',
        telegraphShape: 'circle',
        castMode: 'indicator',
        range: 10.5,
        radius: 6.0,
      },
    },
  },
  bedpania: {
    id: 'bedpania',
    name: 'Sister Bedpania',
    shortName: 'Bedpania',
    epithet: 'Matron of Brisk Triage',
    title: 'Matron of Brisk Triage',
    badge: 'TONIC HICCUPS • PRIMARY HEALER',
    shortRole: 'Triage Healer',
    role: 'TONIC HICCUPS • PRIMARY HEALER',
    portraitPath: '/portraits/bedpania.webp',
    modelPath: '/models/bedpania/bedpania.glb',
    passiveName: 'Tonic Hiccups',
    passiveSummary: '+12% haste and a +6 HP/s healing aura, but 3 rapid casts trigger a hiccup self-root.',
    passiveTooltip:
      '+12% Cooldown Haste and a 5m aura healing nearby allies and herself for +6 HP/s. Casting Q, W, E, or R builds 1 Tonic Hiccups stack (decays after 6.5s). At 3 stacks, an involuntary hiccup self-roots Bedpania for 0.6s and cuts her armor by 12% for 2.8s.',
    passiveDesc: '+12% haste and a +6 HP/s healing aura, but 3 rapid casts trigger a hiccup self-root.',
    description:
      'Treats mortal wounds with brisk boarding-school discipline—and discreetly samples every elixir in her satchel.',
    maxHp: 175,
    baseArmor: 0,
    outOfCombatRegen: 6,
    collisionRadius: 0.55,
    moveSpeed: 5.45,
    baseDamage: 32,
    accentColor: '#14b8a6',
    abilities: {
      lmb: {
        key: 'LMB',
        displayKey: 'LMB',
        gamepadBind: 'RT',
        name: 'Leeches & Lint',
        cooldown: 0.56,
        damage: 32,
        shortSummary: 'Brisk medical bolt that applies a Triage Mark.',
        tooltipDetails:
          '32 Base Damage • 0.56s CD • 10.5m range. Applies a 4s Triage Mark (+8% ally focus damage). Does NOT add Hiccups stacks.',
        description:
          'Fires a brisk medical projectile (32 damage, 10.5m) that marks enemies with Triage (+8% ally damage for 4s).',
        telegraphShape: 'line',
        castMode: 'instant',
        range: 10.5,
        radius: 0.38,
      },
      q: {
        key: 'Q',
        displayKey: 'Q',
        gamepadBind: 'LB',
        name: 'Poultice Splash',
        cooldown: 6.5,
        damage: 45,
        shortSummary: 'Lobbed poultice: heals allies & stings enemies.',
        tooltipDetails:
          '65 Ally Heal / 45 Enemy Damage • 6.5s CD • 9.5m range, 3.2m AoE radius. Builds 1 Tonic Hiccups stack.',
        description:
          'Lobs a medicinal poultice up to 9.5m (3.2m splash), healing allies for 65 HP and dealing 45 damage to enemies.',
        telegraphShape: 'circle',
        castMode: 'indicator',
        range: 9.5,
        radius: 3.2,
      },
      w: {
        key: 'W',
        displayKey: 'W',
        gamepadBind: 'RB',
        name: 'Starchy Bandage Wrap',
        cooldown: 9.0,
        damage: 0,
        shortSummary: '90 HP absorb shield & debuff cleanse for allies.',
        tooltipDetails:
          '90 HP Shield (4s) + Cleanse • 9.0s CD • 9.0m cast range, 2.5m radius (cast with RMB / Shift). Builds 1 Tonic Hiccups stack.',
        description:
          'Wraps target ally (or self & nearby allies in 2.5m) in stiff starch bandages: 90 HP shield for 4s and cleanses debuffs.',
        telegraphShape: 'circle',
        castMode: 'indicator',
        range: 9.0,
        radius: 2.5,
      },
      e: {
        key: 'E',
        displayKey: 'E',
        gamepadBind: 'B',
        name: 'Bedside Manner',
        cooldown: 10.0,
        damage: 55,
        shortSummary: 'Forceful cone swat that knocks back & slows divers.',
        tooltipDetails:
          '55 Base Damage • 10.0s CD • 110° frontal cone (4.2m), 3.5m knockback, 30% slow for 2s (cast with E / Space). Builds 1 Tonic Hiccups stack.',
        description:
          'Sweeps a brisk 110° frontal cone, dealing 55 damage, knocking divers back 3.5m, and slowing them 30% for 2s.',
        telegraphShape: 'cone',
        castMode: 'instant',
        range: 4.2,
        radius: 4.2,
        arcDegrees: 110,
      },
      r: {
        key: 'R',
        displayKey: 'R',
        gamepadBind: 'LT',
        name: 'Emergency Ward',
        cooldown: 48.0,
        damage: 0,
        shortSummary: 'Triage zone: 35 HP/s & 1.5s death-prevention floor.',
        tooltipDetails:
          'Ultimate (Lv.4) • 48.0s CD • 6.0m radius for 4.5s • 35 HP/s healing. Allies inside cannot drop below 1 HP during the first 1.5s. Builds 1 Tonic Hiccups stack.',
        description:
          'Ultimate (Lv.4): Deploys a 6m field-triage ward for 4.5s (35 HP/s heal). Allies inside cannot drop below 1 HP for the first 1.5s.',
        telegraphShape: 'circle',
        castMode: 'indicator',
        range: 8.5,
        radius: 6.0,
      },
    },
  },
  sneaksworth: {
    id: 'sneaksworth',
    name: 'Sir Sneaksworth',
    shortName: 'Sneaksworth',
    epithet: 'Shadow of the Jingling Night',
    title: 'Shadow of the Jingling Night',
    badge: '40-LB BRASS BOOTS • ASSASSIN',
    shortRole: 'Assassin',
    role: '40-LB BRASS BOOTS • ASSASSIN',
    portraitPath: '/portraits/sneaksworth.webp',
    modelPath: '/models/sneaksworth/sneaksworth.glb',
    passiveName: 'Forty-Pound Brass Boots',
    passiveSummary: 'Gains speed and crit from stealth, but sprinting too long makes his brass boots jingle.',
    passiveTooltip:
      '+22% Move Speed and +20% Crit Chance while stealthed (attacks from stealth deal +45% Backstab damage). Sprinting continuously in stealth for 1.8s causes his 40-lb brass boots & bolted bells to jingle loudly, revealing him in a 7m pulse and slowing him by 12% for 2s.',
    passiveDesc: 'Gains speed and crit from stealth, but sprinting too long makes his brass boots jingle.',
    description:
      'A master cutthroat who refuses to part with forty pounds of polished brass spurs and ceremonial jingle bells.',
    maxHp: 162,
    baseArmor: 0,
    outOfCombatRegen: 6,
    collisionRadius: 0.5,
    moveSpeed: 5.95,
    baseDamage: 31,
    accentColor: '#8b5cf6',
    abilities: {
      lmb: {
        key: 'LMB',
        displayKey: 'LMB',
        gamepadBind: 'RT',
        name: 'Twin Brass Daggers',
        cooldown: 0.44,
        damage: 31,
        shortSummary: 'Rapid twin-dagger slash. +45% Backstab from stealth.',
        tooltipDetails:
          '31 Base Damage • 0.44s CD • 3.0m cone (100° arc). Strikes from stealth deal +45% Backstab damage.',
        description: 'Rapid melee twin-dagger slash that deals +45% bonus Backstab damage from stealth.',
        telegraphShape: 'cone',
        castMode: 'instant',
        range: 3.0,
        radius: 3.0,
        arcDegrees: 100,
      },
      q: {
        key: 'Q',
        displayKey: 'Q',
        gamepadBind: 'LB',
        name: 'Shadow Lunge',
        cooldown: 6.0,
        damage: 85,
        shortSummary: 'Blink-dash through foes and slow them.',
        tooltipDetails:
          '85 Base Damage • 6.0s CD • 8.0m dash (1.3m width). Applies a 1.5s slow and shaves 40% CD on takedown.',
        description: 'Dash 8.0m through enemies in a flash of velvet and brass, dealing 85 damage and slowing targets.',
        telegraphShape: 'line',
        castMode: 'instant',
        range: 8.0,
        radius: 1.3,
      },
      w: {
        key: 'W',
        displayKey: 'W',
        gamepadBind: 'RB',
        name: 'Smoke & Spurs',
        cooldown: 9.0,
        damage: 0,
        shortSummary: 'Drop a smoke bomb to enter Stealth (+30% speed).',
        tooltipDetails:
          '9.0s CD • 4.0s Stealth + 30% Move Speed burst. Careful: sprinting >1.8s in stealth triggers Brass Boot Jingle! Cast with RMB / Shift.',
        description: 'Vanish in a theatrical smoke cloud for 4.0s with +30% speed—unless your brass boots give you away.',
        telegraphShape: 'self_ring',
        castMode: 'instant',
        range: 0,
        radius: 3.0,
      },
      r: {
        key: 'R',
        displayKey: 'R',
        gamepadBind: 'LT',
        name: 'Cutthroat Curtain Call',
        cooldown: 32.0,
        damage: 220,
        shortSummary: 'Ambush whirlwind with execute damage & stun.',
        tooltipDetails:
          'Ultimate (Lv.4) • 220 Base Damage • 32.0s CD • 6.5m range, 4.5m radius. +35% execute damage below 40% HP and 1.0s stun.',
        description:
          'Ultimate (Lv.4): Leap into a 4.5m dagger whirlwind for 220 damage (+35% vs low-HP targets) and a 1.0s stun.',
        telegraphShape: 'circle',
        castMode: 'indicator',
        range: 6.5,
        radius: 4.5,
      },
    },
  },
  barnaby: {
    id: 'barnaby',
    name: 'Barnaby Cogsworth, Esq.',
    shortName: 'Barnaby',
    epithet: 'Middle-Manager of the Damned',
    title: 'Middle-Manager of the Damned',
    badge: 'UNIONIZED UNDEAD • NECROMANCER',
    shortRole: 'Necromancer',
    role: 'UNIONIZED UNDEAD • NECROMANCER',
    portraitPath: '/portraits/barnaby.webp',
    modelPath: '/models/barnaby/barnaby.glb',
    passiveName: 'Skeleton Interns Guild',
    passiveSummary: 'Summoned interns volley foes, but 3 rapid casts trigger a Guild Labor Audit strike.',
    passiveTooltip:
      'Maintains up to 3 spectral Skeleton Interns that fire bone-clip bolts (+10 DPS each) and empower LMB (+6 dmg/intern). Casting 3 abilities rapidly triggers a 3.0s Guild Labor Audit Strike—interns wave picket signs instead of firing until Form 12-B is stamped.',
    passiveDesc: 'Summoned interns volley foes, but 3 rapid casts trigger a Guild Labor Audit strike.',
    description:
      'Commands a legion of unpaid undead interns who are considerably better unionized than the living.',
    maxHp: 165,
    baseArmor: 0,
    outOfCombatRegen: 5,
    collisionRadius: 0.54,
    moveSpeed: 5.2,
    baseDamage: 29,
    accentColor: '#22c55e',
    abilities: {
      lmb: {
        key: 'LMB',
        displayKey: 'LMB',
        gamepadBind: 'RT',
        name: 'Red-Tape Bolt',
        cooldown: 0.5,
        damage: 29,
        shortSummary: 'Spectral ink bolt empowered by active interns.',
        tooltipDetails:
          '29 Base Damage (+6 per active Skeleton Intern) • 0.50s CD • 11.0m line. Does NOT build Labor Audit grievance.',
        description: 'Fires a sharp bolt of spectral red ink that deals +6 bonus damage per active Skeleton Intern.',
        telegraphShape: 'line',
        castMode: 'instant',
        range: 11.0,
        radius: 0.38,
      },
      q: {
        key: 'Q',
        displayKey: 'Q',
        gamepadBind: 'LB',
        name: 'Unpaid Internship',
        cooldown: 6.5,
        damage: 50,
        shortSummary: 'Summon a Skeleton Intern in a necrotic burst.',
        tooltipDetails:
          '50 AoE Damage • 6.5s CD • 9.0m range, 3.0m radius. Summons +1 Skeleton Intern (max 3). Builds 1 Labor Audit grievance.',
        description: 'Summons a fresh Skeleton Intern at target location in a 3.0m necrotic blast (50 damage).',
        telegraphShape: 'circle',
        castMode: 'indicator',
        range: 9.0,
        radius: 3.0,
      },
      w: {
        key: 'W',
        displayKey: 'W',
        gamepadBind: 'RB',
        name: 'Form 12-B Stamp',
        cooldown: 8.5,
        damage: 65,
        shortSummary: 'Giant seal that roots foes & ends Labor Strikes.',
        tooltipDetails:
          '65 AoE Damage • 8.5s CD • 8.5m range, 3.4m radius. Roots enemies 1.4s and immediately resolves any active Guild Labor Strike! Cast with RMB / Shift.',
        description: 'Slams a glowing Form 12-B seal to root enemies for 1.4s and resolve any active Skeleton Intern strike.',
        telegraphShape: 'circle',
        castMode: 'indicator',
        range: 8.5,
        radius: 3.4,
      },
      r: {
        key: 'R',
        displayKey: 'R',
        gamepadBind: 'LT',
        name: 'Hostile Takeover',
        cooldown: 40.0,
        damage: 190,
        shortSummary: 'All-hands necrotic zone that caps interns.',
        tooltipDetails:
          'Ultimate (Lv.4) • 190 Total Damage (48 DPS for 4.0s) • 40.0s CD • 10.0m range, 5.5m radius. Slows foes 30% and fills Skeleton Interns to max.',
        description:
          'Ultimate (Lv.4): Convenes a 5.5m spectral board meeting for 4.0s (48 DPS, 30% slow) and summons max Skeleton Interns.',
        telegraphShape: 'circle',
        castMode: 'indicator',
        range: 10.0,
        radius: 5.5,
      },
    },
  },
  reginald: {
    id: 'reginald',
    name: 'Porter Reginald',
    shortName: 'Reginald',
    epithet: 'First-Class Trunk, Economy Cardio',
    title: 'First-Class Trunk, Economy Cardio',
    badge: 'HOARDED GOLD TANK • PORTER',
    shortRole: 'Vault Tank',
    role: 'HOARDED GOLD TANK • PORTER',
    portraitPath: '/portraits/reginald.webp',
    modelPath: '/models/reginald/reginald.glb',
    passiveName: 'Overstuffed Steamer Trunk',
    passiveSummary: 'Hoarding gold grants armor & slam damage, but slows his waddle.',
    passiveTooltip:
      'Every 250 unspent gold grants 1 Hoard Stack (max 4 at 1,000g; carrying the Boarding Pass counts as +1 stack): +6% Armor (up to +24%) and +5% Trunk damage per stack, but −4% Move Speed per stack (up to −16%). Base armor +8%. Channels the Zeppelin 20% faster.',
    passiveDesc: 'Hoarding gold grants armor & slam damage, but slows his waddle.',
    description:
      'Refuses to spend a single copper. Essentially a reinforced steamer trunk walking on two determined short legs.',
    maxHp: 215,
    baseArmor: 0.08,
    outOfCombatRegen: 10,
    collisionRadius: 0.72,
    moveSpeed: 5.1,
    baseDamage: 44,
    accentColor: '#f59e0b',
    abilities: {
      lmb: {
        key: 'LMB',
        displayKey: 'LMB',
        gamepadBind: 'RT',
        name: 'Steamer Trunk Wallop',
        cooldown: 0.74,
        damage: 44,
        shortSummary: 'Heavy brass trunk swing. Scales with Hoard Stacks.',
        tooltipDetails:
          '44 Base Damage (+5% per Hoard Stack) • 0.74s CD • 3.4m cone (115° arc).',
        description: 'Swings a brass-bound steamer trunk in a heavy frontal cleave that hits harder the richer you are.',
        telegraphShape: 'cone',
        castMode: 'instant',
        range: 3.4,
        radius: 3.4,
        arcDegrees: 115,
      },
      q: {
        key: 'Q',
        displayKey: 'Q',
        gamepadBind: 'LB',
        name: 'Baggage Claim',
        cooldown: 7.0,
        damage: 75,
        shortSummary: 'Shoulder-heave dash that knocks back & shields.',
        tooltipDetails:
          '75 Base Damage • 7.0s CD • 7.5m dash (1.6m width). Knocks foes back 2.5m and grants a 70 HP Trunk Shield for 3s.',
        description: 'Heaves forward 7.5m behind his steamer trunk, knocking enemies aside and raising a 70 HP shield.',
        telegraphShape: 'line',
        castMode: 'instant',
        range: 7.5,
        radius: 1.6,
      },
      w: {
        key: 'W',
        displayKey: 'W',
        gamepadBind: 'RB',
        name: 'Excess Baggage Toss',
        cooldown: 7.5,
        damage: 95,
        shortSummary: 'Hurl an overpacked valise that stuns & slows.',
        tooltipDetails:
          '95 Base Damage • 7.5s CD • 8.5m range, 3.2m radius. Stuns enemies 1.2s and Chills 28% for 2.5s. Cast with RMB / Shift.',
        description: 'Hurls an overstuffed valise that bursts on impact for 95 damage, a 1.2s stun, and a 28% Chill slow.',
        telegraphShape: 'circle',
        castMode: 'indicator',
        range: 8.5,
        radius: 3.2,
      },
      r: {
        key: 'R',
        displayKey: 'R',
        gamepadBind: 'LT',
        name: 'First-Class Vault Drop',
        cooldown: 44.0,
        damage: 260,
        shortSummary: 'Massive trunk slam: AoE stun, interrupt & 160 HP shield.',
        tooltipDetails:
          'Ultimate (Lv.4) • 260 Damage (+20 per Hoard Stack) • 44.0s CD • 6.5m shockwave. 1.5s AoE stun, interrupts bosses, and grants a 160 HP shield for 4.5s.',
        description:
          'Ultimate (Lv.4): Drops the entire steamer trunk for a 6.5m shockwave (260+ damage, 1.5s stun, boss interrupt, 160 HP shield).',
        telegraphShape: 'self_ring',
        castMode: 'instant',
        range: 0,
        radius: 6.5,
      },
    },
  },
};

export const HERO_LIST: HeroMetadata[] = Object.values(HERO_ROSTER);
export const HERO_CLASSES = HERO_ROSTER;
