export type HeroId = 'garrik' | 'vaelen' | 'lyra' | 'mirella';
export type HeroClass = HeroId;

export interface AbilityDescriptor {
  key: 'LMB' | 'Q' | 'W' | 'E' | 'R';
  name: string;
  cooldown: number;
  damage: number;
  description: string;
  telegraphShape: 'cone' | 'line' | 'circle' | 'self_ring';
  range: number;
  radius: number;
  arcDegrees?: number;
}

export interface TalentOption {
  id: string;
  tierLevel: 2 | 4 | 6;
  branch: 'A' | 'B';
  branchLabel: 'PvE / Macro' | 'Mobility / Disruption';
  name: string;
  description: string;
}

export interface HeroMetadata {
  id: HeroId;
  name: string;
  epithet: string;
  title: string;
  role: string;
  passiveName: string;
  passiveDesc: string;
  description: string;
  maxHp: number;
  baseArmor: number; // negative = bare-chested Trophy Inversion paradox!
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
    e: AbilityDescriptor; // Mapped to Ability 2 (W in MOBA QWER mode, E/RMB in WASD mode)
    r: AbilityDescriptor;
  };
  talents: Record<2 | 4 | 6, [TalentOption, TalentOption]>;
}

export const HERO_ROSTER: Record<HeroId, HeroMetadata> = {
  garrik: {
    id: 'garrik',
    name: 'Thane Garrik',
    epithet: 'The "Unburdened"',
    title: 'Aggressive Vanguard Brawler',
    role: '100% Offense • 0% Torso Armor',
    passiveName: 'Overconfident Resilience',
    passiveDesc:
      'Bare-chested Trophy Inversion (-15% base armor, fast +14 HP/s out-of-combat regen). Gains stacking Armor (+10%) and Attack Speed (+10%) per enemy within 6m (up to 5x) with intensifying Mithril shimmer.',
    description:
      'Towering dwarven brawler clad in oversized Mithril arm and leg plate—and nothing on his torso. Charges headfirst without a shield, sweeps a comically chunky warhammer, and shatters bosses with Earthquake Slam.',
    maxHp: 195,
    baseArmor: -0.15,
    outOfCombatRegen: 14,
    collisionRadius: 0.72,
    moveSpeed: 7.5,
    baseDamage: 42,
    accentColor: '#c83e2b',
    modelPath: '/models/garrik/garrik.glb',
    weaponPath: '/models/garrik/warhammer.glb',
    abilities: {
      lmb: {
        key: 'LMB',
        name: 'Chunky Warhammer',
        cooldown: 0.46,
        damage: 42,
        description: 'Heavy horizontal warhammer strike accelerated by Overconfident Resilience stacks.',
        telegraphShape: 'cone',
        range: 3.5,
        radius: 3.5,
        arcDegrees: 115,
      },
      q: {
        key: 'Q',
        name: 'Shield-less Charge',
        cooldown: 8.0,
        damage: 80,
        description:
          'Dash 12 units forward with pure meaty force, knocking back & stunning foes (0.5s) and ending in a shoulder bash.',
        telegraphShape: 'line',
        range: 12.0,
        radius: 1.5,
      },
      e: {
        key: 'W',
        name: 'The Unburdened Cleave',
        cooldown: 4.0,
        damage: 120,
        description:
          'Sweep the huge warhammer in a wide 180° forward arc, dealing 120 base damage and applying a 15% slow.',
        telegraphShape: 'cone',
        range: 4.2,
        radius: 4.2,
        arcDegrees: 180,
      },
      r: {
        key: 'R',
        name: 'Earthquake Slam',
        cooldown: 60.0,
        damage: 350,
        description:
          'Ultimate: Leap and slam the warhammer down for an 8m shockwave (350 hybrid damage, 1.5s AoE stun, interrupts boss channeling).',
        telegraphShape: 'self_ring',
        range: 0,
        radius: 8.0,
      },
    },
    talents: {
      2: [
        {
          id: 'garrik_2a',
          tierLevel: 2,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Siegebreaker Hammer',
          description: '+35% Unburdened Cleave damage vs Mob Spawners & +20% XP from hordes.',
        },
        {
          id: 'garrik_2b',
          tierLevel: 2,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Meaty Momentum',
          description: 'Shield-less Charge [Q] cooldown reduced by 2.0s and widens shoulder bash.',
        },
      ],
      4: [
        {
          id: 'garrik_4a',
          tierLevel: 4,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Mithril Swagger',
          description: 'Out-of-combat regen triggers faster (+22 HP/s) and boosts Gold drops by 30%.',
        },
        {
          id: 'garrik_4b',
          tierLevel: 4,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Flexing Menace',
          description: 'Playing any Gotcha Card grants 4.5s Haste and max 5x Overconfident Resilience stacks.',
        },
      ],
      6: [
        {
          id: 'garrik_6a',
          tierLevel: 6,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Titan’s Anvil',
          description: '+75 Max HP and Chunky Warhammer hits unleash stone shockwaves.',
        },
        {
          id: 'garrik_6b',
          tierLevel: 6,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Cataclysmic Tremor',
          description: 'Earthquake Slam [R] radius expanded to 10m and cooldown reduced by 15s.',
        },
      ],
    },
  },
  vaelen: {
    id: 'vaelen',
    name: 'Vaelen',
    epithet: 'Ash-Mage of the Pyre',
    title: 'Ash-Mage of the Pyre',
    role: 'AoE Farmer & Area Denial',
    passiveName: 'Cinderbrand',
    passiveDesc: 'Abilities ignite foes for 4s. Burning enemies take +20% damage and explode on death.',
    description:
      'Crimson-robed pyromancer. Melts mob spawners, seals dungeon corridors with walls of flame, and calls down meteors.',
    maxHp: 125,
    baseArmor: 0,
    outOfCombatRegen: 4,
    collisionRadius: 0.55,
    moveSpeed: 7.7,
    baseDamage: 36,
    accentColor: '#e67e22',
    abilities: {
      lmb: {
        key: 'LMB',
        name: 'Firebolt',
        cooldown: 0.48,
        damage: 36,
        description: 'Hurls a blazing bolt that ignites targets and splashes cinder damage.',
        telegraphShape: 'line',
        range: 11.0,
        radius: 0.45,
      },
      q: {
        key: 'Q',
        name: 'Cinder Nova',
        cooldown: 4.2,
        damage: 54,
        description: 'Detonates a fiery blast at target ground location (1.75x damage vs Spawners).',
        telegraphShape: 'circle',
        range: 9.0,
        radius: 3.4,
      },
      e: {
        key: 'E',
        name: 'Flame Wall',
        cooldown: 9.5,
        damage: 25,
        description: 'Conjures a blazing barrier across a choke point for 6s that burns and blocks foes.',
        telegraphShape: 'circle',
        range: 8.5,
        radius: 2.6,
      },
      r: {
        key: 'R',
        name: 'Meteor Call',
        cooldown: 18.0,
        damage: 195,
        description: 'Ultimate (Lv.5): Summons a cataclysmic meteor after a 1.0s telegraph for massive AoE damage.',
        telegraphShape: 'circle',
        range: 11.5,
        radius: 5.2,
      },
    },
    talents: {
      2: [
        {
          id: 'vaelen_2a',
          tierLevel: 2,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Pyre Architect',
          description: 'Cinder Nova [Q] deals +50% damage to Spawners and refunds 1.2s on kills.',
        },
        {
          id: 'vaelen_2b',
          tierLevel: 2,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Cinderstep',
          description: 'Casting Flame Wall [E] grants +35% Move Speed for 4 seconds.',
        },
      ],
      4: [
        {
          id: 'vaelen_4a',
          tierLevel: 4,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Volatile Ash',
          description: 'Cinderbrand death explosions deal +45% damage in a wider radius.',
        },
        {
          id: 'vaelen_4b',
          tierLevel: 4,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Scorched Sabotage',
          description: 'Playing a Gotcha Card ignites all enemies near rival heroes.',
        },
      ],
      6: [
        {
          id: 'vaelen_6a',
          tierLevel: 6,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Archmage’s Furnace',
          description: '+30% Ability Damage and +25% Gold/XP from all sources.',
        },
        {
          id: 'vaelen_6b',
          tierLevel: 6,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Starfall Cataclysm',
          description: 'Meteor Call [R] stuns for 1.8s and leaves a burning crater.',
        },
      ],
    },
  },
  lyra: {
    id: 'lyra',
    name: 'Lyra',
    epithet: 'Briar-Ranger of the Deepwood',
    title: 'Briar-Ranger of the Deepwood',
    role: 'Mobile Skirmisher & Boss Hunter',
    passiveName: 'Windrunner’s Stride',
    passiveDesc: 'Gains +25% Move Speed after any takedown or when kiting away from threats.',
    description:
      'Cloaked sylvan sharpshooter. Kites hordes effortlessly, roots rivals in briar snares, and executes bosses with Hunter’s Mark.',
    maxHp: 135,
    baseArmor: 0,
    outOfCombatRegen: 5,
    collisionRadius: 0.52,
    moveSpeed: 9.0,
    baseDamage: 28,
    accentColor: '#4c8c4a',
    abilities: {
      lmb: {
        key: 'LMB',
        name: 'Piercing Volley',
        cooldown: 0.32,
        damage: 28,
        description: 'Rapid longbow arrow that pierces through up to 3 enemies in a line.',
        telegraphShape: 'line',
        range: 12.5,
        radius: 0.35,
      },
      q: {
        key: 'Q',
        name: 'Briar Snare Trap',
        cooldown: 5.0,
        damage: 36,
        description: 'Tosses a thorn snare that roots & stuns enemies or rivals in a 3.2m zone for 2.2s.',
        telegraphShape: 'circle',
        range: 8.5,
        radius: 3.2,
      },
      e: {
        key: 'E',
        name: 'Vault Dash',
        cooldown: 4.5,
        damage: 0,
        description: 'Acrobatic 4.8m dash in aim direction, granting Haste and empowering your next shot.',
        telegraphShape: 'line',
        range: 4.8,
        radius: 1.0,
      },
      r: {
        key: 'R',
        name: 'Hunter’s Mark',
        cooldown: 16.0,
        damage: 165,
        description: 'Ultimate (Lv.5): Fires a lethal deadeye bolt dealing massive burst (2.2x vs Miniboss & Elites).',
        telegraphShape: 'line',
        range: 15.0,
        radius: 0.65,
      },
    },
    talents: {
      2: [
        {
          id: 'lyra_2a',
          tierLevel: 2,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Giant Slayer’s Quiver',
          description: '+35% damage against the Miniboss, Elites, and Mob Spawners.',
        },
        {
          id: 'lyra_2b',
          tierLevel: 2,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Thornbind Snare',
          description: 'Briar Snare [Q] radius increased and steals 15% Move Speed from snared foes.',
        },
      ],
      4: [
        {
          id: 'lyra_4a',
          tierLevel: 4,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Bounty Tracker',
          description: 'Every takedown grants +8 bonus Gold and heals 12 HP.',
        },
        {
          id: 'lyra_4b',
          tierLevel: 4,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Shadowstep Vault',
          description: 'Vault Dash [E] cooldown reduced by 1.3s and drops caltrops behind.',
        },
      ],
      6: [
        {
          id: 'lyra_6a',
          tierLevel: 6,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Heartseeker Volley',
          description: 'Piercing Volley arrows travel faster and deal +35% critical damage.',
        },
        {
          id: 'lyra_6b',
          tierLevel: 6,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Executioner’s Trophy',
          description: 'Hunter’s Mark [R] resets Vault Dash [E] and grants a free Gotcha Card on kill.',
        },
      ],
    },
  },
  mirella: {
    id: 'mirella',
    name: 'Mirella',
    epithet: 'Frostbinder of the Spire',
    title: 'Frostbinder of the Spire',
    role: 'Crowd Control & Saboteur',
    passiveName: 'Permafrost Chill',
    passiveDesc: 'Abilities apply Chill for 3.5s, slowing enemy and rival movement by 35%.',
    description:
      'Twilight cryomancer. Freezes packs solid, erects solid glacial pillars to seal corridors, and commands a Fountain-controlling Blizzard.',
    maxHp: 130,
    baseArmor: 0,
    outOfCombatRegen: 4,
    collisionRadius: 0.55,
    moveSpeed: 7.9,
    baseDamage: 31,
    accentColor: '#38bdf8',
    abilities: {
      lmb: {
        key: 'LMB',
        name: 'Ice Shard',
        cooldown: 0.42,
        damage: 31,
        description: 'Launches a crystalline frost lance that chills and shatters on impact.',
        telegraphShape: 'line',
        range: 11.5,
        radius: 0.4,
      },
      q: {
        key: 'Q',
        name: 'Frost Ring',
        cooldown: 5.2,
        damage: 42,
        description: 'Unleashes an expanding 4.2m ring of frost that freezes nearby threats for 2.0s.',
        telegraphShape: 'self_ring',
        range: 0,
        radius: 4.2,
      },
      e: {
        key: 'E',
        name: 'Glacial Pillar',
        cooldown: 8.5,
        damage: 30,
        description: 'Raises a solid ice spire at target location for 8s, blocking corridors and chilling foes.',
        telegraphShape: 'circle',
        range: 8.5,
        radius: 2.0,
      },
      r: {
        key: 'R',
        name: 'Blizzard',
        cooldown: 18.0,
        damage: 140,
        description: 'Ultimate (Lv.5): Summons a 6.0m freezing storm for 5s that damages and heavily slows all inside.',
        telegraphShape: 'circle',
        range: 10.5,
        radius: 6.0,
      },
    },
    talents: {
      2: [
        {
          id: 'mirella_2a',
          tierLevel: 2,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Shatterfrost',
          description: 'Chilled enemies and Spawners take +35% damage from Ice Shard.',
        },
        {
          id: 'mirella_2b',
          tierLevel: 2,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Glacial Fortress',
          description: 'Glacial Pillar [E] lasts 12s and explodes in a freezing blast when formed.',
        },
      ],
      4: [
        {
          id: 'mirella_4a',
          tierLevel: 4,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Crystalline Harvest',
          description: 'Freezing foes with Frost Ring [Q] drops bonus XP orbs and restores 25 HP.',
        },
        {
          id: 'mirella_4b',
          tierLevel: 4,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Saboteur’s Pact',
          description: 'Playing any Gotcha Card awards +120 Sabotage Score and chills rivals.',
        },
      ],
      6: [
        {
          id: 'mirella_6a',
          tierLevel: 6,
          branch: 'A',
          branchLabel: 'PvE / Macro',
          name: 'Winter’s Sovereign',
          description: '+40% Frost Ring damage and +25% Cooldown Reduction on all abilities.',
        },
        {
          id: 'mirella_6b',
          tierLevel: 6,
          branch: 'B',
          branchLabel: 'Mobility / Disruption',
          name: 'Whiteout Squall',
          description: 'Blizzard [R] freezes enemies solid at the center and grants Mirella an Ice Aegis.',
        },
      ],
    },
  },
};

export const HERO_LIST: HeroMetadata[] = Object.values(HERO_ROSTER);
export const HERO_CLASSES = HERO_ROSTER;
