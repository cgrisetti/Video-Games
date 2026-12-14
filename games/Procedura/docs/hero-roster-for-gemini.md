# Legends of Procedura: Hero Roster Export (for Gemini "Neon")

Paste everything below the line into Gemini. Part 1 is the prompt. Parts 2 to 6 are the facts it should work from.

Source: `shared/heroData.ts`, `shared/balanceConfig.ts` and the server combat code at commit `2d2575c` (balance patch `0.4.0-turrets-shops-weighty-heroes`). Numbers are the live, in-game values after global multipliers.

## Table of Contents
- [Part 1. Prompt](#part-1-prompt)
- [Part 2. The game in brief](#part-2-the-game-in-brief)
- [Part 3. Hero stats (live values, level 1)](#part-3-hero-stats-live-values-level-1)
- [Part 4. Hero kits](#part-4-hero-kits)
- [Part 5. Role coverage (facts, for finding gaps)](#part-5-role-coverage-facts-for-finding-gaps)
- [Part 6. In-flux systems](#part-6-in-flux-systems-design-against-the-direction-not-the-current-numbers)

---

## Part 1. Prompt

You are **Neon**, a senior game designer for *Legends of Procedura*, a 2v2 MOBA extraction brawler. I will give you the full current hero roster: identity, stats, abilities, passives, talents and how each hero plays. Read all of it before answering.

**Your task:** recommend the **next 4 hero archetypes** to add, making the roster 8.

Rules for your recommendations:
1. **Fill real gaps.** Use the role coverage table in Part 5. Each new hero should cover something the current four don't, or give a clearly different answer to it. Don't propose a second frost mage or a second melee hammer bruiser.
2. **Design for duos.** The game is 2v2 and the early game is co-op PvE farming. For each new hero, name the existing hero it pairs best with, and why.
3. **Same kit shape:** a basic attack on LMB, abilities on Q, W and E, an ultimate on R (unlocks at level 4) and one passive. A fifth active is allowed only if it earns its place, the way Abuelo's Cooling Salve manages his self-burn.
4. **Every hero has a "joke defect."** The passive gives a real strength and a comic flaw that costs the hero something in play. Barney has no torso armour and takes extra damage. Abuelo sets himself on fire. Fungalina gives her position away by smell. Brrr-gitta shivers after big spells. Follow that pattern.
5. **Stay in the stat ranges** in Part 3 unless you explain why you're going outside them.
6. **Match the tone:** Monty Python meets King of Tokyo, with Terry Pratchett-style deadpan satire. Names follow the current pattern: a comic full name, a short name for the HUD, and a title ("Chieftain of Clan Soft-Spot").
7. **Buildable:** each hero must be a single humanoid that can be generated in Meshy, auto-rigged on a standard humanoid skeleton and animated from a stock library (idle, run, attack, cast, hit, die, victory). No quadrupeds, no mounts, no characters made of several bodies. A summoned pet or a thrown object is fine.

For each of the 4 archetypes, give:
- **Archetype and role** in one line, plus the gap it fills.
- **Name, short name and title.**
- **One-paragraph pitch:** fantasy, personality and the joke.
- **Stat block** in the same units as Part 3: max HP, armour, out-of-combat regen, move speed, base damage, basic attack cooldown, range.
- **Passive** with its joke defect: summary plus exact numbers.
- **LMB, Q, W, E and R**, each with name, cooldown, damage, range or radius, telegraph shape (cone, line, circle or self ring) and a one-line effect.
- **Two contrasting build paths** for the skill tree, with keystone ideas at levels 3, 6 and 9.
- **Duo synergy:** best partner among the current four, and one combo the pair can pull off.
- **Counterplay:** how a rival duo beats this hero.
- **Meshy prompt:** one paragraph describing the character model (A-pose, single character, weapon in hand).

End with a short table ranking your four by how much they improve the roster, and say which one to build first.

---

## Part 2. The game in brief

- **Format:** 2v2, 12-minute matches, top-down 3D camera, twin-stick-style aiming with mouse or gamepad. Players can be humans or bots.
- **Look and tone:** chunky tabletop-miniature proportions, warm hand-painted 1980s fantasy palette, deadpan satire. Cinzel type and SVG icons in the UI.
- **Act 1, Land Grab (0:00 to 2:30):** each duo drafts tiles from a themed deck (Emerald Weald, Ironpeak Delve or Sunken Empire) and places them on its side of the map. Tiles are 48 units square, in biomes like Whispering Forest, Mossy Cavern, Ruined Market and Sunken Courtyard, plus landmark tiles. Clearing a tile's monster spawner lets the team plant a **banner**, which raises a ballista **turret**.
- **Act 2, Turf War (2:30 to 8:30):** the central **drawbridge** drops, so the teams can invade each other's side. Global objectives appear at 2:00, 4:00 and 6:00: a Tax Carriage, an Alchemical Vault and a Cursed Idol. A miniboss, the Captain of the Zeppelin, spawns at 7:00.
- **Act 3, Extraction (8:30 to 12:00):** tiles start collapsing. Teams race to the **Zeppelin Zone**, where holding a Boarding Pass and channelling in the boarding ring extracts you.
- **Economy:** gold from mobs, spawners and kills buys items at your team's **Fountain Shop** and at themed **tile shops** on claimed special tiles. **Gotcha Cards** are sabotage plays; several talents trigger off them, and there is a Sabotage Score.
- **Interactive tiles:**
  - Whispering Forest has **Glowcap Brush**. Heroes inside are hidden from rivals more than 4 units away, and attacking reveals you for 1.5 s.
  - Caverns have tippable **braziers** (a burning puddle).
  - Markets have breakable **stalls** (a little gold) and **alchemy vats** (a slowing puddle).
  - Courtyards have a **statue** that topples into a temporary wall.
- **Enemies:** Goblin Raider (melee), Goblin Sapper (ranged bomber), Skeleton Watchman (shield and spear), Watch Crossbowman (ranged), Acolyte (caster), Toll Ogre (elite bruiser) and the miniboss. Enemy attacks have readable windups: 0.8 s melee, 0.9 s ranged. Elites and the boss use telegraphed cleave and seismic-ring patterns with a vulnerable window afterwards.

## Part 3. Hero stats (live values, level 1)

| Hero (internal id) | Role | Max HP | Armour | Out-of-combat regen | Move speed | Base dmg | LMB cooldown | LMB DPS (approx) | LMB range |
|---|---|---|---|---|---|---|---|---|---|
| Barney McBare (`garrik`) | Vanguard (melee bruiser) | 224 | -15% | 14 HP/s | 5.10 | 42 | 0.58 s | 72 | 3.5 m cone, 115° |
| Lady Fungalina Patchouli (`lyra`) | Briar-Ranger (ranged skirmisher) | 155 | 0% | 5 HP/s | 6.12 | 28 | 0.40 s | 70, pierces 3 | 12.5 m line |
| Abuelo Char-Beard (`vaelen`) | Ash-Mage (AoE burn caster) | 150 | 0% | 4 HP/s | 5.24 | 38 | 0.69 s | 55 + burn | 11.5 m line |
| Princess Brrr-gitta (`mirella`) | Frostbinder (control caster) | 150 | 0% | 4 HP/s | 5.37 | 31 | 0.53 s | 58 + chill | 24 m line (1.8 m splash) |

**Ranges for new heroes:** HP 150 to 224, move speed 5.1 to 6.1, LMB DPS 55 to 72. Distances are in meters; a hero is about 1.7 m tall.

**Levelling (current; being redesigned, see Part 6):**
- XP to reach level 2 is 90, and each later level needs 1.28x the one before.
- Each level gives +18 max HP and +4 base damage, and fully heals.
- The ultimate (R) unlocks at level 4. Skill trees grant 1 point per level across two contrasting paths (keystones at levels 3, 6 and 9).
- Shop upgrade tiers add +32 max HP per tier and +18% damage per tier.

**Death (current; being redesigned):** a flat 5 s respawn. You drop 25% of your gold as a pickup, and the killer can claim a bounty.

**Global modifiers already in those numbers:**
- Hero HP x1.15, hero move speed x0.68, hero basic-attack cooldown x1.25.
- Chill slows movement by 28% (x0.72).
- The general Haste buff is +35% move speed. Turf Highway tiles give +15%.

## Part 4. Hero kits

### Barney McBare, "Chieftain of Clan Soft-Spot" (Vanguard)
*Wears a king's ransom in mithril everywhere except his vital organs. Insists the breeze improves his swing.* Badge: "0% TORSO ARMOR".

- **Passive, Overconfident Resilience (joke defect: no torso armour).** Base armour is -15%, so he takes extra damage. He has strong regen out of combat (+14 HP/s). For each enemy within 6 m he gains +10% armour and +10% attack speed, stacking up to 5 times. He gets stronger the more he's surrounded.
- **LMB, Chunky Warhammer:** 42 damage, 0.58 s cooldown, 3.5 m cone of 115°. Swings faster with passive stacks.
- **Q, Shield-less Charge:** 80 damage, 8 s cooldown. Dashes 12 m in a 1.5 m wide line, knocks back and stuns for 0.5 s.
- **W, Unburdened Cleave:** 120 damage, 4 s cooldown, 4.2 m cone of 180°. Slows everything hit by 15%.
- **R, Earthquake Slam:** 350 hybrid damage, 60 s cooldown. Leaps into an 8 m shockwave that stuns everything in the area for 1.5 s and interrupts boss channels.
- **How he plays:** dives into packs, wants to be surrounded, and is the duo's frontline and engage. Weak to being kited and to burst on his bare torso. He's the only melee hero and the only true tank.
- **Talents (A = PvE/macro, B = mobility/disruption):**
  - Level 2: A, Siegebreaker Hammer (+35% cleave damage vs spawners, +20% XP). B, Meaty Momentum (charge cooldown -2 s, wider bash).
  - Level 4: A, Mithril Swagger (+22 HP/s regen, +30% gold). B, Flexing Menace (a Gotcha Card grants 4.5 s Haste and maxes his passive stacks).
  - Level 6: A, Titan's Anvil (+75 max HP, basic attacks send out shockwaves). B, Cataclysmic Tremor (slam radius 10 m, cooldown -15 s).

### Lady Fungalina Patchouli, "The Unseen Musk-Scout" (Briar-Ranger)
*Hides behind a literal slab of oak bark. Would be invisible if not for the artisanal garlic.* Badge: "100% ORGANIC • 0% SOAP".

- **Passive, Windrunner's Stride.** +24% move speed while moving away from an enemy within 6.5 m (kiting), and +5 HP/s regen out of combat. The tooltip also promises a boost after takedowns, but the code only applies the kiting boost.
- **Joke defect (tone, not mechanics):** she smells. In Glowcap Brush, her snare reveals hidden rivals it catches for 1.5 s.
- **LMB, Piercing Volley:** 28 damage, 0.40 s cooldown, 12.5 m line. Pierces up to 3 enemies.
- **Q, Briar Snare Trap:** 36 damage, 5 s cooldown, 8.5 m range, 3.2 m circle. Roots and stuns for 2.2 s.
- **W, Vault Dash:** 4.5 s cooldown, 4.8 m dash toward your aim. Grants Haste and empowers the next arrow.
- **R, Hunter's Mark:** 165 damage, 16 s cooldown, 15 m line. Deals 2.2x damage to the miniboss and elites.
- **How she plays:** the fastest hero and the only physical ranged damage. Kites, picks off targets and executes elites. She's fragile. Her snare is the team's longest hard CC.
- **Talents:**
  - Level 2: A, Giant Slayer's Quiver (+35% vs miniboss, elites and spawners). B, Thornbind Snare (bigger snare that steals 15% move speed).
  - Level 4: A, Bounty Tracker (+8 gold and 12 HP per takedown). B, Shadowstep Vault (dash cooldown -1.3 s, drops caltrops).
  - Level 6: A, Heartseeker Volley (faster arrows, +35% crit damage). B, Executioner's Trophy (Hunter's Mark resets the dash; a kill grants a free Gotcha Card).

### Abuelo Char-Beard, "The Accidental Ash-Maker" (Ash-Mage)
*Retired from the High Conclave for "enthusiastic indoor combustion." Insists the burning smell is just pure arcane mastery.* Badge: "HIGH AOE • HIGHLY FLAMMABLE".

- **Passive, Accidental Pyromaniac (joke defect: sets himself on fire).** Enemies he ignites take +15% damage and explode on death for 45 damage in a 3 m radius. Each cast of Q, W or R gives him a stack of Self-Burn: 8 HP/s for 4 s, stacking to 3.
- **Five abilities.** He's the only hero with a separate W and E.
- **LMB, Firebolt:** 38 damage, 0.69 s cooldown, 11.5 m line. Applies burn and is safe (no Self-Burn).
- **Q, Cinder Nova:** 110 damage, 6 s cooldown, 4.5 m ring around himself. +50% damage to spawners and banners. 1 Self-Burn.
- **W, Flame Wall:** a 6 m wall of fire at 8.5 m range that lasts 4.5 s, dealing 40 DPS and slowing by 25%. 9 s cooldown, 1 Self-Burn. Walking through his own wall burns him again.
- **E, Cooling Salve:** 8 s cooldown. Removes all Self-Burn and heals 45 HP plus 20 per stack removed over 1.5 s, with +15% move speed.
- **R, Meteor Call:** 280 damage, 35 s cooldown, 11.5 m range, 5 m circle. Hits after a 1.2 s telegraph and stuns for 1.2 s. 2 Self-Burn.
- **How he plays:** the best spawner and banner breaker, with big AoE that zones chokepoints. He manages his own health like a resource and is the only hero with any self-heal.
- **Talents:**
  - Level 2: A, Pyre Architect (+35% nova vs structures, cooldown refund on kills). B, Asbestos Poncho (Self-Burn -35%, salve cooldown -2 s).
  - Level 4: A, Volatile Ash (death explosions 80 damage, 4 m radius). B, Highland Apothecary (bigger salve heal, 3 s Flame Shield).
  - Level 6: A, Archmage's Furnace (+25% ability damage, 6 s wall, +25% gold and XP). B, Starfall Containment (meteor costs 1 Self-Burn, 1.8 s stun, leaves a 4 s burning crater).

### Princess Brrr-gitta, "The Royal Ice-Cube" (Frostbinder)
*Solves every dungeon dispute by freezing both the monster and whoever asked a follow-up question.* Badge: "ZERO CHILL".

- **Passive, Permafrost Chill.** Chill slows movement by 28% (×0.72). Ice Shards Chill mobs for 3.8 s and rival heroes for 1.8 s; Frost Ring and Blizzard Chill mobs for 3.5 s.
- **Joke defect (cosmetic in base kit):** Self-Chill. After Q, W or R she shivers for 2.0 to 3.2 s, shown in her idle animation. Cosmetic-only in the base kit; becomes mechanical via the Lv 6 Path B keystone *Cold Hands, Colder Heart*.
- **LMB, Ice Shard:** 31 damage, 0.53 s cooldown, 24 m line with a 1.8 m splash AoE. Chills mobs (3.8 s) and rival heroes (1.8 s).
- **Q, Frost Ring:** 39 damage (1.25× base damage), 5.2 s cooldown, 4.2 m ring around herself. Freezes mobs solid for 2.0 s (Chills 3.5 s); Roots rival heroes for 0.9 s (Chills 2.2 s).
- **W, Glacial Pillar:** 30 damage, 8.5 s cooldown, 8.5 m range, 2.0 m impact AoE. Raises a solid 1.35 m ice spire that lasts 5.5 s, blocks movement and Chills foes.
- **R, Blizzard:** Ultimate (unlocks at Lv 4), 38/tick (~304 total Lv 1 PvE, 0.6× PvP), 18 s cooldown, 10.5 m range. A 6.0 m storm that lasts 5.0 s and Chills all inside (3.5 s mobs, 1.5 s rival heroes).
- **How she plays:** control and terrain shaping. Walls off chokepoints, peels for her partner and locks down packs, scaling into either hard area lockdown or shatter burst.
- **Skill Tree (2 paths, 1 point/level, keystones at Lv 3 / 6 / 9):**
  - **Path A — Glacial Lockdown:** *Deep Freeze* (Frost Ring freeze 2.0 → 2.5 s), *Cold Snap* (38% Chill slow vs mobs), **Lv 3 Keystone: *Ice Prison*** (Pillar freezes nearest enemy 2.5 s; Chills rivals), *Royal Decree* (Frost Ring radius 4.2 → 5.2 m), *Lingering Frost* (Blizzard 5 → 7 s), **Lv 6 Keystone: *Royal Circulation*** (4 m permanent Chill aura + slow immunity), *Brittle* (+20% team damage vs frozen), *Ice Quarry* (Pillar CD 8.5 → 6.0 s), **Lv 9 Keystone: *Absolute Zero*** (Blizzard freezes mobs 2 s on land + 1 s every 2 s; Roots rival heroes 0.9 s on land + 0.6 s every 2 s).
  - **Path B — Shatter Burst:** *Sharper Shards* (+12% Ice Shard dmg), *Icicle Splinter* (shards split into 2 at 50% dmg on chilled foes), **Lv 3 Keystone: *Shatter*** (shards break frozen foes for ×2.5 in a 2.5 m burst), *Quick Frost* (Frost Ring CD 5.2 → 4.2 s), *Cold Blooded* (+10% dmg vs chilled), **Lv 6 Keystone: *Cold Hands, Colder Heart*** (Q/W/R Self-Chills for 2 s, next 2 shards deal +40% and pierce 3), *Glass Crown* (+15% dmg, −10% max HP), *Avalanche* (Pillar explodes for 120 scaled dmg on melt), **Lv 9 Keystone: *Diamond Dust*** (Blizzard fires 3 shard waves at 150% dmg; shatters frozen mobs for ×2.5 and rooted+chilled rival heroes for ×1.8 PvP wave dmg).

## Part 5. Role coverage (facts, for finding gaps)

| | Barney | Fungalina | Abuelo | Brrr-gitta |
|---|---|---|---|---|
| Range | Melee | Long ranged | Mid ranged | Mid ranged |
| Damage type | Physical | Physical | Magic, burn, AoE | Magic, chill |
| Main strength | Engage, tank | Kite, single-target and elite execution | Structure breaking, AoE zoning | CC, terrain blocking |
| Hard CC | 0.5 s stun (Q), 1.5 s AoE stun (R) | 2.2 s root and stun (Q) | 1.2 s stun (R) | 2.0 s freeze (Q mobs) / 0.9 s root (Q PvP), wall (W) |
| Mobility | 12 m charge | 4.8 m dash, kiting speed | None (salve speed burst) | None |
| Sustain | Big out-of-combat regen | Small regen | Self-heal on salve only | Small regen |
| Heals or shields allies | No | No | No | No |
| Stealth or invisibility | No | Brush interplay only | No | No |
| Summons, pets or turrets | No | No | No | No |
| Economy and sabotage hooks | Gold talent, Gotcha haste | Bounty gold, free Gotcha Card | +25% gold and XP talent | None (pure CC / shatter tree) |

Observations, also facts: nobody heals or shields a teammate. There is no stealth assassin, no summoner, no ranged tank, and no hero built around objectives or extraction (boarding pass, carrying, escorting). Two of the four are mid-range casters with similar HP and speed.

## Part 6. In-flux systems (design against the direction, not the current numbers)

An overhaul is being planned right now. New heroes should fit it:
- **PvE becomes dangerous and built for duos:** soloing a tile should be punishing, and XP and gold sharing will reward clearing together.
- **Tile tiers I, II and III**, rising in difficulty and reward toward the outer map and the landmarks.
- **Much slower XP:** about level 2 to 3 by 2:30, 5 to 7 through Act 2, and 8 to 10 (the cap) in late Act 2 or Act 3.
- **A per-hero skill tree replaces the 3 talent picks:** 1 point per level, 2 contrasting paths, and keystones around levels 3, 6 and 9. The planned paths are:
  - Barney: Unkillable Juggernaut vs Reckless Berserker.
  - Fungalina: Toxic Zone or Trap Control vs Marksman Kiter.
  - Abuelo: Pyromancer Siege vs Alchemist Sustain.
  - Brrr-gitta: Glacial Lockdown vs Shatter Burst.
- **Longer respawns** that scale by act: roughly 10 to 12 s, then 16 to 22 s, then 25 to 30 s.
