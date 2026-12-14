# Legends of Procedura — Rejected Ideas & Anti-Patterns Ledger

*Coding agents must NOT build, reintroduce, or revert to any pattern listed below.*

## Map, Pacing & Macro Architecture
* **36-Card World Decks (108 cards across 3 decks):** Overlapping permutations blur together and destroy deck-counting/opponent reads. Use **12-archetype / 18-card Poker Decks**[cite: 1].
* **Hardcoded 4-Tile Vertical Spine (`Waterfall / Drawbridge / Boss Transition / Zeppelin`):** Locked every match into one chokepoint and bypassed player-built tiles in Act 3. Use the **19-tile hex-diamond (`|x - z| <= 2`, 17-tile cap)** with 3 midline seams and unified `(0,0)` Crucible[cite: 1].
* **5×5 (25-Tile) Board or Literal 3:1 Top-Down World Rectangle:** 25 tiles dilutes 2v2 contact; a literal 3:1 rectangle either pinches into 1-tile corridors or blows past the 18-card shoe. Use the **1.67:1 diamond rotated 45°**[cite: 1].
* **10-Minute Lock, 12-Minute Sub-Stomp, or 20-Minute Clock:** 10–12m rushes drafting/keystones and melts Act 3; 20m causes 2v2 snowball fatigue. Target **15-minute ceiling (`900s`)**[cite: 1, 9].
* **Single-Boss Finale (Grommak on Every Deck):** Turns Act 3 into a solved routine. Each deck must have its own **Per-Deck World Boss** (`Grommak`, `Balgorath`, `Skald-Vyr`, `Brinemantle`)[cite: 1].
* **Live 10-Second "Act 3 Keystone Draft" (Leader Places Boss Tile):** Causes win-more snowballs, combat whiplash, and bot/fog navmesh bugs. Use fixed `(0,0)` Crucible + **4-Ace World Echoes**[cite: 1].
* **Disconnected Endgame Hallway + Optional Bonus-VP Zeppelin:** Recreates single-chokepoint funnels and Golden Snitch / garbage-time problems. Use **coupled Sudden-Death Extraction at `(0,0)` + `15:00` VP tiebreaker**[cite: 1].
* **Deleting Drawbridge / Grommak Identity:** Core vocabulary and narrator hooks rely on them; keep `(0,0)` as Central Drawbridge Crucible and Grommak as Whispering Weald's boss[cite: 1].
* **Unrestricted Early-Game PvP (`0:00`):** Prevents PvE drafting and build setup; keep Act 1 hemisphere-locked[cite: 1, 8].
* **Mixed / Fallback World Deck Tile Pools:** Never silently fall back to global tiles or textures when a specific World Deck is selected[cite: 9]. Every deck ships its own biome texture sets; a missing deck ID throws in dev and logs `[DECK_FALLBACK]` in prod (Stage 3 ruling Q3).
* **Scaling Hero Speed Alongside `TILE_SIZE`:** Negates the breathing room and safe-lane readability gained by enlarging tiles +30%[cite: 9].

## Combat, Economy, Progression & AI
* **Constant Unavoidable Ambient Combat (`90–100%` `combatTicksPct`):** Walking between lanes should not accidentally aggro adjacent camps; maintain thinned spawns, tighter aggro, and tile-bound hard leashing[cite: 9].
* **Passive PvE Max-Leveling & Fast 5.6s Boss Melts:** 0-kill PvE farmers must cap around Lv 7–8; Act 3 Boss TTK must stay at 30–45s[cite: 9].
* **Second Currency ("Gear Shards") & Mandatory Fountain Walking Chores:** Slows pacing under weighty run speeds; keep **Gold-only economy + risky forward Landmark Shops**[cite: 1].
* **Lone-Hero Damage Penalty (`+25–30%` dmg taken alone on Tier II/III):** Double-punished kiting scouts and 1vX clutches; use the positive **Buddy Aura** (`-15%` mob dmg within `14m`)[cite: 4].
* **Infinite Spawner Reinforcements & Ground XP Orbs / Gold Piles:** Infinite waves broke the XP curve; ground drops penalized ranged heroes and caused farm-stealing. Use proximity-wake capped waves (`1/2/3`) and direct duo-shared awards[cite: 4].
* **In-Match Skill Tree Respec & Potions While Dead:** Respecs dilute 15-minute build identity; dead players may buy upgrades and spend skill points, never potions[cite: 4].
* **Adjacency-Based Turret Fortification Bonus:** Risks stalling Act 2 comebacks; use **700 flat HP + ramping homing bolts**[cite: 3].
* **New Multi-Charge Ability System or Custom Slow Debuffs for Skill Trees:** Avoid system bloat; use cooldown reductions (`Spare Thorns`, `Ice Quarry`) and reuse existing Chill[cite: 3].
* **Hardcoded Map/Camp Bounds in AI or Mob Logic:** All leash radii and corner-repulsion vectors must derive dynamically from shared `TILE_SIZE`[cite: 9].

## Visuals, Art, Audio & Engineering
* **Cel-Shaded Outlines on World Assets:** Clashes with baked painterly PBR hero `.glb`s; use painterly PBR + rim lighting[cite: 6].
* **Gray Tabletop Grid Borders & Single-Door Rectangular Seams:** Breaks world immersion; use animated hovering mist and neighbor-aware organic border blending[cite: 8].
* **Tabletop Plinth Bases, Text, or Shadows on 3D Props / Concept Sheets:** Clip all bases off `.glb` props and ground flush at `y = 0.0000`[cite: 5, 7, 9].
* **Raw Bounding-Box Max-Y Normalization or Mesh Decimation for Scaling:** Tall hats/flames/plumes distort body scale; normalize via pure transform scaling from feet-to-brow height[cite: 5, 7].
* **Baking Weapons into Base A-Pose Character Meshes:** Breaks Meshy/Tripo finger auto-rigging; keep unarmed open palms and use bone sockets[cite: 7].
* **Meshy Static Mesh for Ballista Turret:** Cannot animate separate bow-string draw/recoil; keep procedural geometric assembly[cite: 3].
* **Code-Sculpted Primitive Enemies (as Final Art):** Visually clashes with Meshy hero `.glb`s; use Meshy `.glb` + walk clip + code-posed states[cite: 6].
* **Over-Exaggerated / Self-Aware "Winking" Character Art & Serene Ice Queen Tropes:** Keep deadpan Haunted Mansion seriousness (forward eyes, grounded-if-absurd harnesses, hypothermic Brrr-gitta)[cite: 3, 6, 7].
* **Lore/Material Keywords in Meshy Motion Prompts:** Text-to-motion only parses kinematics; strip all lore/material words[cite: 8].
* **Silent Enemy Pop-In & Instant Despawning:** Always use `1.2s` spawn portals, `0.9s` `dying` knock-overs, and visible `LEASHING` walk-backs[cite: 6].
* **Opacity Fade-In on Modal Overlays & 72 Unique Skill Tree Icons:** Opacity fades freeze in throttled panes (use slide/scale); use 24 unique keystone SVGs (3 per hero) + ≤18 tinted minor glyphs[cite: 4].
* **Flat Dark-SaaS Lobby & Walls of Math:** Keep Pareto 80/20 hero cards with raw math/gamepad bindings tucked in tooltips[cite: 6].
* **Live Streaming TTS for Combat Callouts & Direct Celebrity Voice Cloning:** Network latency ruins comedic timing and triggers platform filters; use pre-baked per-turn `.mp3` banks with original Voice Design prompts[cite: 3].
* **Single-Voice Narrator & Unarbitrated Overlapping Voices:** Always use dual-voice Alistair & Cecil routed through the single **Spoken-Audio Arbiter**[cite: 1, 3].
* **60Hz Positional Replay Logging:** Bloats payloads and truncates Render logs; keep `< 50KB` telemetry via `15s` snapshots + discrete events[cite: 6].
* **Mixing Dead-Code Cleanup, Optimization, and Gameplay Tuning in One Commit:** Follow the separated 3-pass workflow (Audit → Structural Cleanup/Perf → Visual/Juice Polish)[cite: 1].
* **Project Cross-Contamination (Everwood / Oakshire Raids):** Procedura is a standalone 2v2 browser Three.js game; never import external project pillars[cite: 8].