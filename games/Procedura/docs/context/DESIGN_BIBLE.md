# Legends of Procedura — Master Design Bible

## Table of Contents
1. [Vision & North-Star Match Loop](#1-vision--north-star-match-loop)
2. [Core Systems Specification](#2-core-systems-specification)
   - [2.1 Map Topology, World Decks & Tile Drafting](#21-map-topology-world-decks--tile-drafting)
   - [2.2 Per-Deck World Bosses & 4-Ace World Echoes](#22-per-deck-world-bosses--4-ace-world-echoes-sharedworldbossests)
   - [2.3 Combat, Banner Turrets, Mobs & Spawners](#23-combat-banner-turrets-mobs--spawners)
   - [2.4 Hero Roster & Skill Trees](#24-hero-roster--skill-trees-sharedskilltreests)
   - [2.5 Economy, Shops, Progression & Respawns](#25-economy-shops-progression--respawns)
   - [2.6 AI Bot Behavior Rules](#26-ai-bot-behavior-rules)
3. [Multiplayer & Technical Invariants](#3-multiplayer--technical-invariants)

---

## 1. Vision & North-Star Match Loop

* **Genre & Identity:** 2v2 browser-based top-down 3D MOBA/ARPG extraction brawler built in Three.js and TypeScript ("Monty Python meets King of Tokyo" with deadpan Terry Pratchett satire)[cite: 3, 4].
* **Target Match Duration:** **15-minute ceiling (`900s`)**, targeting natural finishes at **14–16 minutes** (sweet spot ~15:00) with zero garbage time and a live sudden-death comeback path until `0:00`[cite: 1, 9].
* **Three-Act Crucible Timeline (`0.6.1-crucible-15m-wave4`):**
  * **Act 1 — Land Grab (`0:00 – 4:30` / `0s – 270s`):** Hemisphere-locked PvE (`x + z <= -1` Crimson, `x + z >= +1` Cobalt). `(0,0)` Central Drawbridge Crucible is Mist-sealed. Teams explore, draft tiles, clear camps, and build initial keystones. Drawbridge warning fires 20s before unlock[cite: 1, 9].
  * **Act 2 — Turf War (`4:30 – 12:00` / `270s – 720s`):** `(0,0)` Drawbridge drops and touching midline seams auto-bridge (each unbuilt wing seam with a placed tile on both its Crimson and Cobalt sides, while placed tiles `< 17`). Cross-map routing, Banner flips, and contested global objectives (**Royal Tax Carriage**, **Alchemical Vault**, **Cursed Idol**, spawning at `300s / 450s / 600s`) drive PvP skirmishes with a **25s** global telegraph[cite: 1, 9]. *(Seam rule and spawn times: Stage 3 rulings Q1–Q2.)*
  * **Act 3 — Unified Crucible & Extraction (`12:00 – 15:00` / `720s – 900s`):** 15s Boss telegraph fires prior to Act 3. Per-deck World Boss spawns at `(0,0)`, claimed 4-Ace **World Echoes** ignite, and Collapse Fog closes inward (`COLLAPSE_DEATH`: `12 HP/s` on warning tiles, `40 HP/s` once fully collapsed, `0` in Echo safe-corridors)[cite: 1, 9]. *(Fog damage: Stage 3 ruling Q15.)*
* **Unified `(0,0)` Win & Extraction Condition:**
  * Killing the Act 3 World Boss at `(0,0)` drops the **Captain's Boarding Pass** (reveals holder on map, drops on death) and calls the **Sky-Zeppelin** directly over `(0,0)`, opening a **20-second King-of-the-Hill Boarding Window**[cite: 1, 3].
  * **Boarding Channel:** Boss-slaying team / Boarding Pass carrier channels at half the contesting team's duration (baseline `2.5s` vs. `5.0s`, lengthened in Wave 4—see `docs/context/CONFLICT_RESOLUTIONS.md`)[cite: 1, 9].
  * **Coupled Tiebreaker:** Completing the uninterrupted channel wins outright (sudden death). If Collapse Fog closes and nobody boards by `15:00` (`900s`), highest **Victory Points / Manifest Score** wins[cite: 1].
* **Telemetry Target Bands (Knizia / Riot / Blizzard Tuning):**
  * `combatTicksPct`: **55–70%** (intentional camp pulls, not ambient saturation)[cite: 9].
  * Act 2 Dead Air: **`< 25%`**; Global Objective Contest Rate: **`65%–85%`**; Minute-4 Gold Lead: **`< 350g`**; Minute-4 Leader Win Rate: **`55%–68%`**[cite: 6, 9].
  * Banner Flips: **`3–8`/match**; Zeppelin Channel Interrupts: **`2–5`/match**; Match End: **`80%+` Extraction / `< 20%` Timeout**; Hero Win Rate Spread: **`46%–54%`**[cite: 6].

---

## 2. Core Systems Specification

### 2.1 Map Topology, World Decks & Tile Drafting
* **19-Tile Symmetric Hex-Diamond (`MAX_MAP_TILES = 19`):** Server uses orthogonal integer coordinates `x, z ∈ [-2..+2]` constrained by `|x - z| <= 2` (180° rotational symmetry `(x, z) ↔ (-x, -z)` and N/S mirror symmetry `(x, z) ↔ (z, x)`). Client renders rotated **45°** so Crimson is Center-Left and Cobalt is Center-Right[cite: 1].
* **Core Anchors & Opening Board (9 tiles at `t = 0`):**
  * `RF (-2, -2)` Crimson Fountain (open exits `['E', 'S']`), `DB (0, 0)` Central Drawbridge Crucible (`['N', 'E', 'S', 'W']`), `BF (+2, +2)` Cobalt Fountain (`['N', 'W']`), plus starter buffers `RB (-1, -2)` and `BB (+1, +2)` and 4 Opening Draft picks (`2` Crimson banners, `2` Cobalt banners, `5` neutral)[cite: 1, 9].
  * **3 Midline Seams (`x + z === 0`):** `(+1, -1)` Top Wing, `(0, 0)` Central Crucible, `(-1, +1)` Bottom Wing[cite: 1].
* **17-Tile Placement Cap (Strategic Scarcity):** Maximum **8 mid-match placements** (**17 / 19** tiles placed), permanently leaving **2 unbuilt chasms**. Placement validation must guarantee Act 2 Mist Lift and `(0,0)` reciprocal entrances cannot be soft-locked[cite: 1, 9].
* **Tile Scale (`TILE_SIZE`):** Single shared constant scaled **+25–35% (~+30% target)** over the legacy 48-unit footprint without increasing hero movement speed, separating walkable safe lanes from mob pockets[cite: 9].
* **12-Archetype "Poker Decks" (18-Card Match Shoe):**
  * **4 Active Decks:** `emerald_weald` (*The Whispering Weald*), `ironpeak_delve` (*Ironpeak Delve*), `frostpeak_spire` (*Frostpeak Spire*), `sunken_empire` (*The Sunken Empire*, converted from its legacy 36-card pool to a 12-archetype / 18-card shoe and made votable)[cite: 1]. *(Stage 3 ruling Q4.)*
  * **Strict Deck Isolation:** Lobby-selected deck ID must persist through room initialization, strictly filter the 9 starting tiles (`t = 0`), strictly filter all `TILE_DRAFTED` draws, and exclusively drive client terrain/palettes/props[cite: 9].
  * **Shoe Composition:** 4 Suit Workhorses (`2×` each = 8 cards), 4 Face Card Geometry/Risk tiles (6 cards: *Crossroads Highway* `2×` 4-exit, *Chokepoint Canyon* `2×` 2-exit, *Sunken/Hidden Treasure Vault* `1×` 1-exit Tier III dead-end, *Warded Mob Gauntlet* `1×`), and 4 Named Landmark **Aces** (`1×` each = 4 cards)[cite: 1].
  * **2-Card Draft Pairing:** Never offer duplicate copies; pair contrasting tactical axes (Economy/Risk vs. Geometry/Control or Workhorse vs. Ace/Face). Drafting an Ace emits an **Ace Fog-Edge Rumor** (`AceRumorPing`) on the enemy minimap[cite: 1].
  * **Mid-Run Placement UX:** Triggering a tile scroll places the player in an **invincible frozen stasis** and opens a split-screen overlay (card preview + interactive 45° map) supporting mouse and gamepad[cite: 1, 8].
* **Interactive Biome Set-Pieces (`tileFeatures.ts`):**
  * *Whispering Forest:* Glowcap Brush stealth (hides heroes `> 4` units away; attacking reveals `1.5s`), deadfall low cover[cite: 3, 6].
  * *Mossy Cavern:* 6-unit stalagmite chokes, tippable braziers (`4s` burn puddle)[cite: 6].
  * *Ruined Market:* Breakable stalls (`120 HP`, drops gold), volatile alchemy vats (`4s` slow puddle)[cite: 6].
  * *Sunken Courtyard:* Colonnade hard cover, toppling statue (`10s` wall)[cite: 6].
  * *Fountain & Drawbridge:* Zero hazards[cite: 6].

### 2.2 Per-Deck World Bosses & 4-Ace World Echoes (`shared/worldBosses.ts`)
Active World Boss Intel Card displays at `0:00`. All Act 3 World Bosses target a **30–45s TTK** (Wave 4 **3.5–4× HP buff** over `0.6.0` baseline) to guarantee a PvP contest window[cite: 1, 9].
* **`emerald_weald` — *Grommak the Ironhide Ogre*:**
  * *Mechanics:* **Ironhide Plating** (`+25%` armor; cracks to `-15%` for `4s` on interrupt or tile hazard hit), **Seismic Club Slam** (`1.4s` circular telegraph + knockback), **Bramble Roar** (directional root shockwave)[cite: 1].
  * *4 World Echoes:* **Boss-Bane Obelisk** (`+25%` dmg to Grommak), **Abyssal Wardstone** (Collapse Fog safe-corridor to `(0,0)`), **Slipstream Conduit** (Act 3 respawn haste), **War-Forge Crucible** (forward shop + periodic `50 HP` shield near `(0,0)`)[cite: 1].
* **`ironpeak_delve` — *Balgorath, the Cinder-Scourge* (Shadow-Flame Demon):**
  * *Mechanics:* **Molten Fissure** (persistent lava cracks, fire DoT + `-30%` Grievous Burn healing reduction), **Cinder-Lash Pull** (`1.2s` whip yanking farthest hero in `(0,0)`), **Superheated Nova** (pulse escalating every `30s`), plus cleave/knockback telegraph[cite: 1, 9].
  * *4 World Echoes:* **Obsidian Cooling Spire** (`50%` resistance to Fissures & Nova), **Magma-Siphon Forge** (forward shop + fire-shred dmg vs. Balgorath), **Deep-Shaft Lift** (Act 3 respawn haste), **Runic Ward-Pillar** (Collapse Fog safe-corridor)[cite: 1].
* **`frostpeak_spire` — *Skald-Vyr, the Hoarfrost Wyrm* (Frost Dragon):**
  * *Mechanics:* **Glacial Spire Drop** (`2–3` destructible Ice Pillars blocking projectiles & LoS), **Absolute Zero Breath** (`1.6s` sweeping frost cone, heavy dmg + `2.0s` Freeze/Heavy Slow, blocked behind Ice Pillars), **Gale Wing-Buffet** (radial knockback toward chasms/Fog)[cite: 1].
  * *4 World Echoes:* **Hearthfire Beacon** (forward shop + warmth aura preventing Freeze/Chill), **Dragonslayer Ballista** (periodic % HP armor-piercing harpoon + stagger), **Gale-Rider Shrine** (knockback resist + Act 3 respawn haste), **Frost-Ward Monolith** (Collapse Fog safe-corridor)[cite: 1].
* **`sunken_empire` — *Emperor Brinemantle the Sodden* (Drowned Undead Emperor):** Rises from the gilded sarcophagus at `(0,0)`, utterly convinced the court is still in session. Same HP baseline and Wave 4 multiplier as the other bosses. *(Stage 3 ruling Q4, spec confirmed 2026-11-25.)*
  * *Mechanics:*
    * **Tidal Edict** (`1.4s` telegraph, 4m-wide line wave across the Crucible: heavy dmg + knockback `6` + `1.5s` Chill).
    * **Grasp of the Drowned Court** (`1.2s` circles under the 2 farthest heroes in `(0,0)`: `1.2s` root).
    * **Gilded Tithe** (every `30s`: marks the top-gold hero in `(0,0)`; after a `1.6s` telegraph a gilded urn hits a 3m circle, `+15%` dmg per cast; allies standing in split the damage evenly).
    * Shared cleave/knockback telegraph.
  * *4 World Echoes:*
    * **Gilt Exchequer** (forward shop + `−50%` Gilded Tithe damage).
    * **Harbor Breakwater** (knockback resist `×0.2` + immunity to Tidal Edict's Chill).
    * **Lighthouse of the Lost** (Act 3 respawn haste).
    * **Seawall Obelisk** (Collapse Fog safe-corridor).

### 2.3 Combat, Banner Turrets, Mobs & Spawners
* **Combat Cadence:** Deliberate positional fights (`4–6s` mob packs, `6–10s` hero skirmishes). Global modifiers: Turf Highway `+15%`, Haste `+35%`, Chill `-28%` (`x0.72`), base crit `15%` (`+10%` from crit tree nodes)[cite: 3, 6].
* **Banner Turrets (`territorySystem.ts`):**
  * **700 flat HP** (0 HP flips tile ownership); `13.5` range; `1.6s` fire rate; **homing bolts** applying `1.2s` Chill[cite: 3].
  * Damage: **24 base at Act 2 start, +2/min**, ramping **+25% per consecutive hit** on the same hero (capped at **3×**; resets on target switch or `3s` gap)[cite: 3].
  * Priority: (1) Enemy hero damaging ally in range, (2) nearest mob/patrol, (3) nearest enemy hero. Active vs. mobs in Act 1+; vs. heroes in Act 2+[cite: 3].
* **Mob Density, Tiers & Spawners (Wave 4 Tuned):**
  * **Ring Rule:** Distance `1` = Tier I (`1.0×` HP/dmg), `2` = Tier II (`1.5×` HP/dmg), `3+` = Tier III (`2.1×` HP / `1.8×` dmg + crowned Toll Ogre & Sappers). Landmarks = `Ring + 1` (min Tier II)[cite: 4].
  * **Wave 4 Density & Aggro Cuts:** Ambient mob spawns per tile cut **-30–40%** with slightly longer respawns; aggro detection radius cut **-30–35%**[cite: 9].
  * **Hard Camp Leashing:** Leash radius computed dynamically from `TILE_SIZE` and camp origin; **never crosses tile borders**. Beyond leash, mobs drop aggro, turn invulnerable/regen, and sprint back in `LEASHING` state[cite: 6, 9].
  * **Spawners:** Base HP `700 / 1,300 / 2,200` (Tier I/II/III) reduced **-15–20%** in Wave 4 (`~560–595 / ~1,040–1,105 / ~1,760–1,870`). Proximity wake at `20m`, capped reinforcement waves (`1/2/3` + bonus wave at `50%` HP), **70% Ward DR** while own mobs stand within `12m`[cite: 4, 9].
  * **Windups & States:** `0.8s` melee / `0.9s` ranged windup; `1.2s` diegetic spawn portal on all spawns; `0.9s` `dying` knock-over before removal[cite: 6].
  * **Interruptible Heavy Strikes:** Watchman Shield Slam (`1.2s` heavy slow; stun/freeze/root interrupt grants `2s` vulnerability), Acolyte Hex Circles, Tier III Sapper Fire Pots[cite: 4].
  * **Aggro & Buddy Aura:** Highest damage dealer holds aggro (`+25%` threat to steal; Barney generates `1.6×` threat). **Buddy Aura:** Allies within `14m` take **`-15%` mob damage**[cite: 4].

### 2.4 Hero Roster & Skill Trees (`shared/skillTrees.ts`)
Every hero carries a mechanical "Joke Defect" passive and two 9-node Skill Tree branches (18 nodes/hero, **1 pt/level starting Lv 1**, **Keystones at Lv 3, 6, 9**, **no respec**, spendable while dead via `K` panel or `1`/`2` quick-learn)[cite: 3, 4]. Stat guardrails: HP `150–224`, Speed `5.10–6.12`, LMB DPS `55–72`[cite: 3].

| # | Hero (Internal ID) | Role | L1 Stats (HP / Arm / Spd / LMB) | Joke Defect Passive | Skill Tree Branches |
|---|---|---|---|---|---|
| 1 | **Barney McBare** (`garrik`) | Vanguard | `224` / `-15%` / `5.10` / `42` (`0.58s`) | *Overconfident Resilience:* Bare chest (`-15%` base armor), `+10%` armor & AS per enemy within `6m` (max 5). `1.6×` threat. | *Unkillable Juggernaut* vs. *Reckless Berserker* |
| 2 | **Lady Fungalina Patchouli** (`lyra`) | Briar-Ranger | `155` / `0%` / `6.12` / `28` (`0.40s`, pierces 3) | *Pungent Naturalism:* `+24%` move speed kiting away within `6.5m`; snare reveals brush rivals `1.5s`. | *Toxic Zone / Trap Control* vs. *Marksman Kiter* |
| 3 | **Abuelo Char-Beard** (`vaelen`) | Ash-Mage | `150` / `0%` / `5.24` / `38` (`0.69s` + burn) | *Accidental Pyromaniac:* Ignited foes take `+15%` dmg & explode on death (`45` dmg, `3m`). Q/W/R apply Self-Burn (`8 HP/s` `4s`, max 3); cleanse with `E` Cooling Salve. | *Pyromancer Siege* vs. *Alchemist Sustain* |
| 4 | **Princess Brrr-gitta** (`mirella`) | Frostbinder | `150` / `0%` / `5.37` / `31` (`0.53s` + chill) | *Poor Circulation:* Abilities chill `3.5s`; casts trigger Self-Chill shiver. | *Glacial Lockdown* vs. *Shatter Burst* |
| 5 | **Sister Bedpania** (`bedpania`) | Support / Healer | `175` / `0%` / `5.45` / `32` (`0.56s`) | *Tonic Hiccups:* Heal/shield grants `+12%` CDR & `+6 HP/s` (`5m`) aura + stack; at 3 stacks, `0.6s` self-root & `-12%` armor (`3s`). | *Field Apothecary* vs. *Malpractice Matron* |
| 6 | **Porter Reginald Brassbottom** (`reginald`) | Ranged Tank | `215` / `+8%` / `5.10` / `44` (`0.74s` cone) | *Overweight Luggage:* `+20%` channel speed; per `250g` carried (or Pass) gains `+6%` armor / `-4%` speed (max 4 stacks: `+24%` / `-16%`). | *Customs Enforcer* vs. *First-Class Escort* |
| 7 | **Barnaby Cogsworth, Esq.** (`barnaby`) | Summoner / Siege | `165` / `0%` / `5.20` / `29` (`0.50s`) | *Guild Labor Compliance:* Up to 3 Skeleton Interns (`75 HP`, `14 dmg/s`, `+3g/4s` vs. objectives); 2+ dying in `3s` triggers `2.5s` Picket Strike (pauses Q/R, `-12%` speed). | *Middle Management* vs. *Litigious Warlock* |
| 8 | **Sir Sneaksworth** (`sneaksworth`) | Melee Assassin | `162` / `0%` / `5.95` / `31` (`0.44s` cone) | *Squeaky Heirloom Boots:* Stealth/backstab `+30%` dmg & `+12g`; moving `> 5.95` speed emits visible/audible ripples every `1.2s`; `> 1.5s` within `4.5m` of enemy breaks stealth. | *Shadow Cutpurse* vs. *Duelist of Six Daggers*[cite: 1, 3, 4] |

### 2.5 Economy, Shops, Progression & Respawns
* **Gold-Only Economy (Wave 4 Tuned):** Direct duo-shared awards on kill (**85% XP / 75% gold** each = `170%` team XP / `150%` team gold; no ground orbs)[cite: 1, 4].
  * Ambient mob gold and passive trickle cut **-25–30%**, targeting **`~2,000–2,300g`** per winning hero over 15 minutes[cite: 9].
  * **~15%** of cut gold reallocated to Contested Objective bounties and Act 2 PvP shutdown bounties (shutdown steal raised to **40%**)[cite: 9].
  * **PvP Gold Drop:** Standard PvP kill drops 25% of the victim's gold as one pile. The killer's team has a `3s` claim, then anyone can collect; it despawns after `20s`. The killer keeps `+30g`. An Act 2+ shutdown pays 40% straight to the killer **instead of** the drop, plus `+60g`. Deaths to mobs, fog or hazards drop nothing. *(Stage 3 ruling Q5.)*
* **Shops:**
  * **Fountain Shop (`B`):** Opens anywhere; purchases allowed within `13.5` units of fountain or **while dead** (upgrades only; potions explicitly refused while dead). Upgrades: `+32 max HP/tier`, `+18% dmg/tier`, `+0.70 move speed/tier`; 4 single-use consumables (haste, might, shield, heal). Server returns explicit `bought`/`refused` before playing SFX[cite: 3, 4].
  * **Landmark Tile Shops (`[F]` once claimed):** Risky forward gold shops — **War Forge** (dmg), **Wellspring** (healing), **Vein** (ore/crystal), **Champion** (armor)[cite: 1, 3].
* **XP Curve (Cap Lv 10, Wave 4 Tuned):**
  * PvE mob XP cut **-20–25%**; **Level 7 → 10** thresholds steepened **+35–50%**[cite: 9].
  * Late-game XP shifted to Contested Objectives and PvP Takedowns so passive PvE farmers cap at **Lv 7–8** and top performers barely hit **Lv 10** at minutes 14–15. Territory drip: `1 XP` per owned tile every `5s`[cite: 4, 9].
* **Act-Scaled Respawns:** Act 1: `10s + 0.8s/lvl` (`~10–12s`); Act 2: `14s + 0.8s/lvl` (`~16–22s`); Act 3: `22s + 0.8s/lvl` (capped at **`30s`**)[cite: 3, 4].
* **Gotcha Cards:** Sabotage cards (`thunder_scroll`, `ambush`, `second_wind`, `barricade`, `greed`, `haste_banner`) tracked via Sabotage Score[cite: 3, 9].

### 2.6 AI Bot Behavior Rules
* **Humanized Combat Cadence:** `280ms–450ms` reaction delay, `±10°` skillshot aim jitter, `0.9s–1.4s` gap between chained abilities, `~50%` AoE dodge rate; weight PvE/Banners/Objectives over relentless PvP tunnel-vision[cite: 6].
* **Navigation & Stuck-Recovery Watchdog (Wave 4):**
  * Track rolling **`1.0s`** movement window; if net displacement **`< 0.5m`**, clear target lock and inject temporary unstuck waypoint toward current tile center (or nearest open neighbor center)[cite: 9].
  * **Soft Corner & Perimeter Repulsion:** Compute inward repulsion vectors dynamically from shared `TILE_SIZE` (zero hardcoded map bounds)[cite: 9].
* **Macro & Act 3 Discipline:**
  * Draft/rotate tiles via identical placement validation as humans (non-soft-locking, prioritizing Ace Landmarks)[cite: 1, 3].
  * Only engage Tier II/III tiles with partner nearby; retreat to fountain below `35% HP`; avoid turret range unless turret is busy or bot is `> 60% HP` with ally[cite: 3, 4].
  * Dodge boss telegraphs (including hiding behind Skald-Vyr's Ice Pillars)[cite: 1].
  * Override roam/farm weights when Act 3 Collapse Fog approaches to prevent `COLLAPSE_DEATH`; clamp micro-movement strictly inside the `(0,0)` Zeppelin ring while channeling to eliminate `exit_ring` self-interrupts[cite: 9].

---

## 3. Multiplayer & Technical Invariants

* **Authoritative Server & Network Sync:**
  * Node.js authoritative server (`server/src/GameRoom.ts`), shared TypeScript contracts (`shared/`), Vite/Three.js client (`client/src/`)[cite: 1, 9].
  * All gameplay physics, cover colliders, Glowcap brush zones, burn/slow puddles, toppling statues, boss/enemy telegraphs, and hitboxes run strictly on the server (never bound to raw mesh bounds)[cite: 1, 6].
  * Static tile features transmit **once** on placement/join—never resent at 30 Hz[cite: 6].
  * Dedicated per-hero animation/status states sync across multiplayer snapshots strictly on the presentation layer without altering combat math[cite: 7].
  * Client 45° WASD maps screen-relative input to the 45° camera basis with **doorway corner-bevel / slide deflection** while server `(x, z)` integer grid math remains orthogonal[cite: 1].
* **Three.js Rendering & Performance Rules:**
  * Target **60 FPS** on a full 17–19 tile map[cite: 1, 6].
  * Use `THREE.InstancedMesh` for repeated props/foliage; pool `THREE.Vector3` / `THREE.Quaternion` in bone-anchored VFX emitters (zero per-frame GC)[cite: 6].
  * Explicitly `.dispose()` Three.js geometries/materials and remove world-space DOM/HUD elements (including spawner health bars) on entity destruction[cite: 6, 9].
  * Normalize `.glb` hero heights via **pure transform scaling** (feet-to-head/brow height, never raw bounding-box max Y) with boot soles grounded at `y = 0.0000` and unified anisotropic/trilinear PBR filtering[cite: 5, 7, 9].
  * Strip `mixamorig:` prefixes defensively during bone lookup; procedurally pose non-walk combat/status/death states with `0.15s` crossfades[cite: 6].
* **Telemetry & Diagnostics (`schemaVersion: 1`):**
  * Strict `< 50KB` payload per match tagged with `balancePatchId` and `commitHash`. `15s` periodic snapshots + discrete timeline events, O(1) sync counters in tick, async write on match end (`>= 30s`)[cite: 6, 9].
  * Accessible via Express API (`/api/telemetry/matches`, 50-match ring buffer), local gitignored `server/data/matches/` + Render single-line stdout `[MATCH_TELEMETRY] {...}`, and client `localStorage` (`cota_match_telemetry_v1`, max 20)[cite: 6].
* **Render Deployment & CI Assumptions:**
  * Hosted on **Render** (`procedura`, Service ID `srv-dc175dd6e07s73ch2v2g`, Node Web Service, **Free tier**, live URL `https://procedura-ypo5.onrender.com`, ~30s cold start, no Edge Caching or Maintenance Mode)[cite: 2, 9].
  * Auto-deploys on commit to `main` (`cgrisetti/procedura`, PR previews off). Render `render.yaml` build gate runs `npm run build` (`check:deck-assets:strict`, `@procedura/server` `tsc`, and `@procedura/client` `tsc --noEmit && vite build`, plus `npm run test` once enabled in `render.yaml`); always run `npm run typecheck`, `npm run test`, and `npm run build` locally before pushing[cite: 1, 2, 7, 9].
  * Access control via `BETA_WHITELIST` env var in Render **Manage → Environment** (raw literal string of `Name:Password` pairs; no outer quotes; requires **Save and deploy** to restart Node)[cite: 2].
  * **Git Hygiene:** Commit under personal `cgrisetti` identity; `docs/` is tracked in git—keep doc updates scoped and intentional (do not bundle unrelated doc edits into feature commits)[cite: 1, 3, 6].