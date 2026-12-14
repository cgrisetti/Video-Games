# Legends of Procedura — Spec-vs-Reality Gap Matrix (Stage 3 Audit)

*Audited 2026-11-25 against `main` @ `e44d928`. Read-only audit: no application code was changed.*
*Precedence used: `CONFLICT_RESOLUTIONS.md` (CR) > `REJECTED_IDEAS.md` (RI) > `DESIGN_BIBLE.md` (DB) / `STYLE_AND_FEEL.md` (SF) > code.*

**Legend**
- **Priority:** `P0-CoreFeel` (match loop, pacing, movement, core math) · `P1-HighImpact` (visible to every match, balance, readability) · `P2-Polish`.
- **Blast radius:** `Isolated` (one module, plus its tests) · `Cross-Cutting` (shared contract, several modules, client and server, or many tests).
- `NEEDS_CLARIFICATION` items map 1-to-1 to questions in `CLARIFICATION_QUESTIONS.md` (column `Q#`).
- Line numbers are as of `e44d928`. Symbols are the stable reference.

---

## 0. Targeted Verification Checks (Stage 3 requirements)

### 0.1 Heroes #6–#8 live secondary numbers (baseline per CR §3)

Live values below are the **recorded baseline**. Only the items marked ⚠ need a decision (see `NEEDS_CLARIFICATION`).

**Porter Reginald Brassbottom (`reginald`)**: `server/src/game/heroes/reginald.ts` `REGINALD_CONFIG`, `shared/heroData.ts` `reginald`

| Slot (internal key → HUD label) | Ability | Live numbers |
|---|---|---|
| LMB → LMB | Steamer Trunk Wallop | `36` dmg, `0.6s` CD, `3.4` range, `115°` arc; Heavy Tip `+18` dmg, `1.5s` slow |
| Q → Q | Baggage Claim | `75` dmg, `7.0s` CD, `7.5` range, **width `1.6`** (`baggageWidth`), `2.5` knockback, `70` HP shield for `3.0s` (Reinforced `+60` / `4.5s`) |
| E → **W** | Excess Baggage Toss | `95` dmg, `7.5s` CD, `8.5` range, `3.2` radius, `1.2s` stun, `2.5s` slow; Lost Luggage `+1.2` radius, `18%` shred `4s` |
| R → R | First-Class Vault Drop | `260` dmg `+20`/Hoard stack, `44s` CD, `6.5` radius, `1.5s` stun, `160` HP shield `4.5s`; Custom Duty `×1.35` vs objectives |
| Passive | Overstuffed Steamer Trunk | `60g`/stack, max `5`, `+5%` armor, `+5%` dmg, `−4%` speed/stack (max `−20%` at `300g`) ⚠ |

- **No "hook" ability exists.** The nearest is Q Baggage Claim, a line skillshot that **pushes** targets (knockback `2.5`) and does not pull. Its width is `1.6`.
- Base armor is `0` (there is no `baseArmor` field; armor comes only from Hoard). DB table says `+8%`.
- LMB, HP and speed are raw values: no `tuneHeroHp`/`tuneHeroSpeed`/`×1.25 LMB` pacing multipliers (see N-08).
- ⚠ The waddle is the CR §3 "Fix in Wave 4" defect. The cause is visible in code: max penalty already at `300g`. The target numbers are not locked (see N-06).

**Barnaby (`barnaby`)**: `server/src/game/heroes/barnaby.ts` `BARNABY_CONFIG`, `shared/heroData.ts` `barnaby`

| Item | Live value |
|---|---|
| Display name | **`Barnaby P. Bonewright`** (DB: "Barnaby Cogsworth, Esq.") ⚠ |
| Base armor | **`0`** (no `baseArmor` field) |
| HP / speed / LMB | `155` / `5.4` (raw, ×1.15 in room = `6.21`) / Red-Tape Bolt `30` dmg `0.5s`, speed `21.5`, ttl `0.52` (~11.2m) |
| Passive | Skeleton Interns Guild: starts with `1` intern, max `3` (`4` with Unpaid Overtime `barnaby_A2k`), `10` DPS each (`+4` with Overtime), `+6` LMB dmg/intern, range `9.5`. **3 rapid casts** (grievance stacks `3`) trigger a **`3.0s` Audit Strike** (Scab Pickets `40` AoE DPS, `4.5` radius) |
| Q Unpaid Internship | `50` dmg, `6.5s` CD, `9.0` range, `3.0` radius |
| E → W Form 12-B Stamp | `65` dmg, `8.5s` CD, `8.5` range, `3.4` radius, `1.4s` root; Fast-Track heal `45` + `2.5s` haste; Audit Penalty `18%` shred `4s` |
| R Hostile Takeover | `40s` CD, `10` range, `5.5` radius, `4.0s`, `48` DPS (`0.5s` tick), Severance burst `110` |
| **Intern visuals** | **Procedural primitives, not `.glb`.** Orbs in `client/src/three/BarnabyRig.ts` (`internOrbs: THREE.Mesh[]`) plus `intern_summon` / `intern_picket` projectile meshes (`client/src/entities/DungeonEntities.ts:1245`, `:1299`). ⚠ |
| **Auditor** | **Does not exist** in code (no entity, rig, mesh or kit entry). ⚠ |

The DB passive ("2+ interns dying in 3s → 2.5s Picket Strike, pauses Q/R, −12% speed") is not what code does. Live behavior (3 rapid casts → 3.0s Audit Strike) is the baseline per CR §3.

**Sir Sneaksworth (`sneaksworth`)**: `server/src/game/heroes/sneaksworth.ts` `SNEAKSWORTH_CONFIG`, `shared/skillTrees.ts` `sneaksworth`

| Item | Live value |
|---|---|
| HP / speed / LMB | `148` / `6.15` (×1.15 in room = `7.07`) / Twin Brass Daggers `38` dmg `0.38s` (≈`100` DPS), `3.0` range, `100°` arc ⚠ (out of DB guardrails, see N-08) |
| Passive "Forty-Pound Brass Boots" (ripple/jingle) | Stealth `+22%` speed, `+20%` crit; backstab `+45%` (`+35%` Backstab Etiquette). Sprinting **`1.8s`** → jingle for **`2.0s`**, reveal radius **`7.0`**, `−12%` slow; Weaponized Jingle `55` dmg |
| **"Oiled Buckles" ripple dampening** | **No node by that name.** The live node is **Oiled Hinges** (`sneaksworth_A2k`): jingle threshold **`+1.0s`** (1.8 → 2.8s) and Smoke & Spurs stealth **`+1.5s`** (4.0 → 5.5s). It delays ripples. It does not reduce their radius or frequency. |
| **"Coup de Grâce" execute scaling** | **No node by that name.** The execute lives on **R Cutthroat Curtain Call**: `220` dmg, `32s` CD, `6.5` range, `4.5` radius, `1.0s` stun. Below **`40%` HP** (`curtainExecuteThreshold`) it deals **`+35%`** (`curtainExecuteBonus`). Grand Finale (`sneaksworth_B6k`) adds **`+25%`** (total `+60%`) and a `1.5s` stun. **Flat step bonus, not missing-HP scaling.** Encore resets Q and grants `2.0s` stealth on takedown. |
| Q Shadow Lunge | `85` dmg, `6.0s` CD, `8.0` range, `1.3` width, `1.5s` slow; Gouge `20%` shred `4s` |
| E → W Smoke & Spurs | `9.0s` CD, `4.0s` stealth, `2.5s` speed |

No numbers are missing or placeholder for Reginald, Barnaby or Sneaksworth kits. The open items are the waddle fix target (N-06), stat-band policy (N-08), Barnaby intern/Auditor art (N-09) and Barnaby's name (N-10).

### 0.2 Hero portrait paths and framing (CR §4)

| Hero | `shared/heroData.ts` `portraitPath` | File | Pixels | Ratio | Baked frame? |
|---|---|---|---|---|---|
| garrik | `/portraits/garrik.webp` | `client/public/portraits/garrik.webp` | 768×768 | 1:1 | No |
| vaelen (Abuelo) | `/portraits/vaelen.webp` | `…/vaelen.webp` | 768×768 | 1:1 | No |
| lyra (Fungalina) | `/portraits/lyra.webp` | `…/lyra.webp` | 768×768 | 1:1 | No (visually checked) |
| mirella | `/portraits/mirella.webp` | `…/mirella.webp` | 768×768 | 1:1 | No |
| bedpania | `/portraits/bedpania.webp` | `…/bedpania.webp` | 1024×1024 | 1:1 | No |
| sneaksworth | `/portraits/sneaksworth.svg` | `…/sneaksworth.svg` | 256×256 viewBox | 1:1 | Placeholder vector art |
| barnaby | `/portraits/barnaby.svg` | `…/barnaby.svg` | 256×256 viewBox | 1:1 | Placeholder vector art |
| reginald | `/portraits/reginald.svg` | `…/reginald.svg` | 256×256 viewBox | 1:1 | Placeholder vector art |

- **`image_40.png` collision: not present in the repo.** No file or reference named `image_40*` exists anywhere outside `CONFLICT_RESOLUTIONS.md`. Fungalina and Abuelo already resolve to distinct paths and distinct bytes (all 5 `.webp` md5 hashes differ). The collision must have been in an upstream concept/asset sheet, not in this codebase. **Status: already satisfied in code.** Any re-export must keep the unique per-hero filenames.
- **1:1 vs 2:3:** every shipped portrait is 1:1. No `2 / 3` aspect ratio exists in `design-system.css`. Source PNGs in `art-source/portraits/` are 1024×1024 (4 heroes only).
- **Shared Victorian frame: not implemented** (see C-27). Each portrait site has its own border CSS.
- Orphan file: former bedpania SVG portrait (removed; replaced by `client/public/portraits/bedpania.webp`).
- Heroes 6–8 still use flat SVG placeholders (see M-21).

### 0.3 `BETA_WHITELIST` parser vs CR §4 contract

`server/src/auth.ts:58-87` `loadBetaAuthConfig()`; lookup at `:614-617` (login route) and `:194` (token verify).

| Contract clause | Live behavior | Verdict |
|---|---|---|
| Split on `/[,;\n]+/` | Splits on `/[\n,]+/` (`auth.ts:65`) | ❌ **`;` not a delimiter.** `a:1;b:2` becomes one user `a` with password `1;b:2`. |
| Strip stray quotes/brackets if JSON-like | Not done. Only an outer `.trim()` on the whole string (`:59`). | ❌ `["Ann:pw","Bob:pw"]` yields user `["ann` and a password ending `"`. |
| `.trim()` every entry | `entry.trim()` (`:66`), plus name/code trims around the first `:` (`:72-73`) | ✅ (also absorbs `\r` from CRLF) |
| Filter empties | `.filter(entry => entry.length > 0)` (`:67`); empty name or code dropped (`:74`) | ✅ |
| Case-insensitive usernames | Stored under `displayName.toLowerCase()` (`:75`, `:80`); login lowercases trimmed input (`:603`, `:615`) | ✅ (codes stay case-sensitive, compared with `timingSafeEqual`) |

Also: entries without `:` fall back to `BETA_INVITE_CODE` (`:77-84`), and a password may contain `:` (split on first colon only). Both are fine and should be kept. → C-25.

---

## 1. CONTRADICTS_SPEC

*Code violates a locked rule (CR), a spec number, or reintroduces a `REJECTED_IDEAS.md` pattern.*

### 1A. Macro pacing, map and extraction

| ID | Gap | Spec | Live code (file : symbol) | Priority | Blast radius | Affected files |
|---|---|---|---|---|---|---|
| C-01 | **Act timers wrong.** Act 1 `0–210s`, Act 2 `210–630s`, Act 3 `630–900s`. Warning at `190`, boss telegraph at `615`, 1-min warning `840`. | CR §1: `0–270 / 270–720 / 720–900`; drawbridge warning 20s before unlock; boss telegraph 15s before Act 3 | `server/src/game/extractionSystem.ts:14-17` `ACT2_WARNING_SEC=190`, `ACT2_START_SEC=210`, `ACT3_TELEGRAPH_SEC=615`, `ACT3_START_SEC=630`; `server/src/game/objectiveSystem.ts:17` `MINIBOSS_SPAWN_SEC=630`; stale "2:30 Mist Lift" comments in `TileDeckAndPlacementSystem.ts:71,91,133,211` | P0-CoreFeel | Cross-Cutting | `extractionSystem.ts`, `MatchStateMachine.ts`, `objectiveSystem.ts`, `GameRoom.ts`, narrator timer cues, client clock/HUD, many server tests |
| C-02 | **Early Crucible Ignition window** is `210–615s`. The conditions (17 tiles + ≥3 Aces) match. | CR §1: `270s–705s` | `server/src/game/MatchStateMachine.ts:132-146`; window derives from `ACT2_START_SEC`..`ACT3_TELEGRAPH_SEC` | P0-CoreFeel | Isolated (follows C-01) | `MatchStateMachine.ts`, `extractionSystem.ts` |
| C-03 | **No `TILE_SIZE = 64`.** Tile footprint is `48`, defined in the protocol rather than balance config. Literal `±96` spawn math. | CR §1: `TILE_SIZE = 64` locked integer in `shared/balanceConfig.ts` | `shared/protocol.ts:190` `TILE_WORLD_SIZE = 48`, `:191` `TILE_GRID_CELLS = 24`, `:192` `CELL_WORLD_SIZE`; `server/src/game/MapGridAndSpineBuilder.ts:113` (`±96`) | P0-CoreFeel | Cross-Cutting | `shared/protocol.ts`, `shared/balanceConfig.ts`, every server system using `TILE_WORLD_SIZE`, client scene builders, tile features, tests |
| C-04 | **Hero speed scaled with tile size (RI).** Every hero gets an extra `×1.15` "for spacious 2x (48x48) tile traversal". | RI: "Scaling Hero Speed Alongside `TILE_SIZE`" is rejected; DB §2.1: enlarge tiles without raising hero speed | `server/src/GameRoom.ts:782` (initial state) and `:3192` `recalculatePlayerStats` `meta.moveSpeed * 1.15` | P0-CoreFeel | Cross-Cutting | `GameRoom.ts`, bot pathing timing, telemetry bands, hero tests |
| C-05 | **Zeppelin channel durations wrong and not centralized.** | CR §1: `3.5s` Pass / `6.5s` Steal, in `shared/balanceConfig.ts` | `server/src/game/extractionSystem.ts:30` `BASE_CHANNEL_DURATION = 5.0`, `:31` `PASS_CHANNEL_DURATION = 2.5` | P0-CoreFeel | Isolated | `extractionSystem.ts`, `balanceConfig.ts`, client channel ring UI, extraction tests |
| C-06 | **Hero PvP disabled for all of Act 2.** `pvpDamageEnabled` starts `false` and only turns on at Act 3 ignition, boss kill or Zeppelin arrival. As a result, banner turrets never shoot heroes in Act 2, and "Act 2+ shutdown" can't occur. | DB §1 Act 2 "Turf War … drive PvP skirmishes"; DB §2.3 turrets vs heroes Act 2+; CR §2 Act 2+ shutdown; RI only bans PvP at `0:00` | `server/src/GameRoom.ts:504` `pvpDamageEnabled = false`; enabled only at `:3162/:3166` (director), `:3413` (boss kill), `:3454` `igniteAct3Crucible`, `:3485` `triggerZeppelinArrival`; gate `server/src/game/teamRules.ts:121` `canHeroDamageHero` | P0-CoreFeel | Cross-Cutting | `GameRoom.ts`, `teamRules.ts`, `territorySystem.ts`, `botStrategy.ts` (`!pvpOn` turret-safety), narrator kill cues |
| C-07 | **Global objective telegraph 20s, and first objective spawns in Act 1.** | DB §1: Act 2 contested objectives with **25s** global telegraph | `server/src/game/objectiveSystem.ts:15` `OBJECTIVE_TIMES = [150, 330, 510]`, `:16` `OBJECTIVE_TELEGRAPH_SEC = 20` | P1-HighImpact | Isolated | `objectiveSystem.ts`, narrator objective cues, HUD timers (schedule itself → N-01) |
| C-08 | **Tile rotation also bound to `R`** (and `Q`). HUD advertises "Rotate Right [R]" and "[Q][R] to rotate". | CR §3: `T` canonical; `R` strictly Ultimate | `client/src/main.ts:1102-1106` (`KeyT \|\| KeyR` → +1, `KeyQ` → −1); `client/index.html:430-431`; `client/src/ui/TilePlacementOverlay.ts:648` | P2-Polish | Isolated | `main.ts`, `index.html`, `TilePlacementOverlay.ts`. Default fix: drop `KeyR`; keep `T` (+1), `Q` (−1), wheel/RMB, gamepad LB/RB. |
| C-09 | **Vertical-spine remnants (RI)**: spine roles, gates and passability for `waterfall` / `boss_transition` / `zeppelin_zone`, still wired. | RI: hardcoded 4-tile vertical spine rejected (keep only `(0,0)` Drawbridge identity) | `shared/protocol.ts:145,159` spine roles; `server/src/game/MatchStateMachine.ts:89,118,158-160` `SpineGateState` (`bossTransitionUnlocked`, `zeppelinUnlocked`); `server/src/game/MapGridAndSpineBuilder.ts:66-78,129-139` `isSpineTilePassable`; `server/src/game/extractionSystem.ts:36-50` `isProtectedSpineOrFountainTile`; `client/src/art/GroundSurfaces.ts:86-90` spine tints; `GameRoom.ts:1277` "5x4 CORE SPINE" comment | P2-Polish | Cross-Cutting | Listed files. **Must be its own structural-cleanup commit** (RI: never mix cleanup with tuning). |
| C-10 | **Silent deck fallbacks (RI)** to `emerald_weald` / all-deck search / synthesized cards. | RI: never silently fall back to global tiles/textures; DB §2.1 strict deck isolation | `shared/themedDecks.ts:1896` `getDeckCards` → emerald_weald; `:2052` `getCardById` searches all decks; `server/src/TileGenerator.ts:403-405,421` synthesized card `deckId:'emerald_weald'`, `spawnerKind:'goblin_camp'`; `server/src/game/MapGridAndSpineBuilder.ts:159,180-181` (`starterPool[0] \|\| cards[0]`); `GameRoom.ts:692` default deck; `shared/worldBosses.ts:529,537` → grommak; `server/src/game/TileDeckAndPlacementSystem.ts:202` sim tile always `whispering_forest`; `client/src/art/GroundSurfaces.ts` white tint when no deck | P1-HighImpact | Cross-Cutting | Listed files (art-side isolation → N-03) |
| C-11 | **36-card legacy deck path still live (RI).** | RI: 36-card world decks rejected; use 12-archetype / 18-card shoes | `shared/themedDecks.ts:146` `ALL_DECK_THEMES_LIST` includes `sunken_empire` (`isLegacyPool: true`, 36 specs); `drawMatchDeck` legacy branch `:1944+`; "36-card deck" comments `server/src/DeckSessionManager.ts:133,296` | P2-Polish | Isolated | `themedDecks.ts`, `DeckSessionManager.ts` (scope → N-04) |
| C-12 | **Every world boss spawns as `kind: 'miniboss_ogre'`**, so Balgorath and Skald-Vyr share the ogre enemy definition server-side. | DB §2.2 per-deck bosses with own identity; RI single-boss finale | `server/src/GameRoom.ts:3332` | P1-HighImpact | Cross-Cutting | `GameRoom.ts`, `shared/protocol.ts` enemy kinds, client `EnemyModels.ts`, telemetry |
| C-13 | **Static tile data resent every tick.** Full `tiles` and `tileFeatures` arrays in every 30 Hz `world_snapshot`. | DB §3: static tile features transmit once on placement/join | `server/src/GameRoom.ts:9647,9658` `getSnapshot`; `:4157` `broadcastSnapshot()` each update; `:713` 30 Hz loop | P1-HighImpact | Cross-Cutting | `GameRoom.ts`, `shared/protocol.ts` (new delta/event), client snapshot consumer in `main.ts` / `DungeonScene.ts` |
| C-14 | `BALANCE_PATCH_ID` stale. | DB §1: `0.6.1-crucible-15m-wave4` | `shared/balanceConfig.ts:6` `'0.6.0-crucible-15m'` | P2-Polish | Isolated | `balanceConfig.ts`, telemetry segmenting |

### 1B. Combat, progression and economy

| ID | Gap | Spec | Live code (file : symbol) | Priority | Blast radius | Affected files |
|---|---|---|---|---|---|---|
| C-15 | **Per-level growth wrong**: `+7` HP/level, damage `×(1+0.02·(lvl−1))`, **30% level-up heal** (plus heal of the max-HP gain). | CR §2: `+18` max HP, `+4` flat base dmg/level in `balanceConfig.ts`; **no** 30% level-up heal | `shared/balanceConfig.ts:238-248` `LEVEL_SCALING_CONFIG` (`hpPerLevel: 7`, `damagePctPerLevel: 0.02`, `levelUpHealPct: 0.3`); applied `server/src/GameRoom.ts:3172-3197` `recalculatePlayerStats`, heal `:3183`, `:3220-3224` `grantXp` | P0-CoreFeel | Cross-Cutting | `balanceConfig.ts`, `GameRoom.ts`, all hero kit scaling (`get*Scale` helpers read `attackDamage`), tests |
| C-16 | **PvP gold: no physical drop.** Every PvP kill moves 40% of the victim's gold straight to the killer (+30g, +60g if bounty), in any act, for any victim. | CR §2: standard PvP death drops **25% as a physical pickup**; **40%** steal only on Act 2+ shutdown of leader/bounty carrier | `server/src/game/teamRules.ts:151` `applyPvpKillBounty` (`* 0.4`); bounty marking `:179` `recomputeBountySkulls` | P1-HighImpact | Cross-Cutting | `teamRules.ts`, `GameRoom.ts` pickups, client pickup render, narrator, telemetry (pickup rules → N-05) |
| C-17 | **Ground gold piles from PvE (RI).** The miniboss drops 3× `35g` `gold_pile`. Non-PvP hero deaths (mob/fog/hazard) drop 25% as `gold_pile`. | RI: no ground gold piles; direct duo-shared awards. (Stall gold drops are spec'd in DB §2.1 and are fine.) | `server/src/GameRoom.ts:7895` (miniboss piles), `:8775-8778` (non-PvP death 25% pile) | P2-Polish | Isolated | `GameRoom.ts` (non-PvP death policy → N-05) |
| C-18 | **Mob Chill is 35%, not 28%.** Heroes are slowed `×0.72` but mobs are slowed `×0.65` (Cold Snap `×0.55`). Literals are not centralized. | CR §2: Chill `28%` (`×0.72`) canonical | Heroes: `server/src/game/playerPhysics.ts:119` `0.72` ✅. Mobs: `server/src/GameRoom.ts:7146` `en.chillMult ?? 0.65`; Cold Snap `GameRoom.ts:8272`, `server/src/game/inputHandler.ts:209` `0.55`; stale comments `playerPhysics.ts:25`, `GameRoom.ts:354` | P1-HighImpact | Cross-Cutting | `GameRoom.ts`, `inputHandler.ts`, `playerPhysics.ts`, `balanceConfig.ts` (new `CHILL_SLOW_MULT`). Cold Snap value → N-07 |
| C-19 | **Chill tooltip text says 35%.** | CR §2: update Brrr-gitta tooltips and `Downwind` / `Pin Down` text to 28% | `shared/heroData.ts:372` (Mirella passive "35%"); `shared/skillTrees.ts:154` Downwind, `:156` Pin Down (note: both are **Fungalina/`lyra`** nodes, not Brrr-gitta's); `:193` Cold Snap "45% instead of 35%" | P1-HighImpact | Isolated | `heroData.ts`, `skillTrees.ts` |
| C-20 | **Barney 0-stack armor still −15% and not in balance config.** | CR §3: soften to **−10%** in `shared/balanceConfig.ts` | `shared/heroData.ts:89` `garrik.baseArmor: -0.15`, tooltip `:83`; applied `server/src/GameRoom.ts:8571`; keystone `garrik_B4k` sets `−0.3` | P1-HighImpact | Isolated | `heroData.ts`, `balanceConfig.ts`, `GameRoom.ts`, tooltip, Barney tests |
| C-21 | **Fungalina tooltips don't match live code.** | CR §3: Fungalina tooltips must match live behavior (rework itself deferred) | `shared/heroData.ts:285` says `+25%` kiting; code `+24%` within `6.5m` (`playerPhysics.ts:121-133`). Takedown grants generic **Haste `+35%` for `3.5s`** (`GameRoom.ts:7850-7855`), not the `+25%` stated. Reveal `1.5s` comes from the caltrop/trap path (`GameRoom.ts:6133`), not Briar Snare | P1-HighImpact | Isolated | `heroData.ts`, `skillTrees.ts` text only |
| C-22 | **Brrr-gitta tooltips don't match live code.** | CR §3: tooltips must match live behavior (functional Self-Chill deferred) | `shared/heroData.ts:372` "Chill for 3.5s … 35%". Live: shard chill on mobs `3.8s` (`GameRoom.ts:7440`), on heroes `1.8s` (`:7672`, `:7691`); Pillar `3.5s` (`:5216`); magnitude 28% (heroes). Self-Chill is cosmetic only (`inputHandler.ts:620,707,876`) and must not be described as a slow | P1-HighImpact | Isolated | `heroData.ts`, `skillTrees.ts` text only |
| C-23 | **Leash crosses tile borders, and aggro radii are hardcoded.** Leash `1.2 × 48 = 57.6m` from home. Aggro `7.5` / `9.5` and drop `24` / `28` are literals. | DB §2.3: leash from `TILE_SIZE`, **never crosses tile borders**; RI: no hardcoded camp bounds | `shared/balanceConfig.ts:64` `leashMaxTileWidths: 1.2`; `server/src/GameRoom.ts:6710` (leash), `:6677` (aggro literals), `:6711` (drop literals) | P1-HighImpact | Isolated | `balanceConfig.ts`, `GameRoom.ts` mob AI, `enemyPackAI.ts` |
| C-24 | **Territory drip `2 XP` per tile and Lv 7→10 thresholds lowered** (`500/580/680`, down from `510/600/700`). | DB §2.5: drip **1 XP**/tile/5s; Lv 7→10 thresholds steepened **+35–50%** | `shared/balanceConfig.ts:246` `dripXpPerTile: 2`; `server/src/game/territorySystem.ts:15-17` `DRIP_INTERVAL_SEC = 5`; `balanceConfig.ts:235` `XP_TO_NEXT_LEVEL` | P1-HighImpact | Isolated | `balanceConfig.ts`. Target: Lv7→8 `675–750`, Lv8→9 `783–870`, Lv9→10 `918–1020` (midpoint ×1.425 → `713 / 827 / 969`) |
| C-25 | **`BETA_WHITELIST` parser** misses `;` and JSON-like quote/bracket stripping (see 0.3). | CR §4 parser contract | `server/src/auth.ts:59-67` `loadBetaAuthConfig` | P1-HighImpact | Isolated | `auth.ts` (+ new auth parser test) |
| C-26 | **Second slow channel alongside Chill.** `en.slowed` / `slowTimer` is a separate `×0.85` mob slow used by hero kits, hazards and `inputHandler.ts:922`. | RI: no custom slow debuffs for skill trees; reuse existing Chill | `server/src/GameRoom.ts:7148` (`×0.85`); setters `GameRoom.ts:2366,4206,5260,5371,5558`, `heroes/sneaksworth.ts:269`, `heroes/reginald.ts:169,385`, `heroes/bedpania.ts:637`, `inputHandler.ts:922` | P2-Polish | Cross-Cutting | Listed files. Verify which callers are skill-tree nodes before collapsing; hazards (vats) are spec'd as slows and can stay. |

### 1C. Rendering, HUD and UI

| ID | Gap | Spec | Live code (file : symbol) | Priority | Blast radius | Affected files |
|---|---|---|---|---|---|---|
| C-27 | **No shared portrait frame.** Seven portrait sites each have their own border (gold rgba, `#c99a47`, `#D93829`, circles with `#fca5a5`). | CR §4: shared CSS/SVG Victorian frame over 1:1 frameless crops | `client/src/styles/design-system.css:987` `.hero-frame-bezel`, `:3370` `.slot-portrait-thumb`, `:3400` `.hud-self-portrait-wrap`, `:4535` `.superlative-portrait-frame`, plus `:2328`, `:4564`, `:5576` | P2-Polish | Cross-Cutting (CSS only) | `design-system.css`, `main.ts`, `DeathOverlay.ts`, `DeckVoteOverlay.ts`, `PortraitCache.ts` |
| C-28 | **Action bar is not one 5-slot component.** Heroes without `abilities.w` get a **4-slot** bar with no hidden E slot. Labels are hardcoded ("RMB / E / Shift") and `displayKey` is never read on the client. | CR §3: one 5-slot component (`LMB + Q/W/E/R`); 4-ability heroes render with **E hidden/inactive** | `client/src/main.ts:2440-2502` `renderMobaSkillbar`; lobby kit order `:641-643`; casting `:1131-1137`, `:1186`, `:1286-1290`; server `inputHandler.ts:646` fires `e` on `abilityE \|\| abilityW`; data `shared/heroData.ts:19-20` `key`/`displayKey` | P1-HighImpact | Cross-Cutting | `main.ts`, `index.html`, `design-system.css`, `heroData.ts`, `inputHandler.ts` (binding semantics → N-11) |
| C-29 | **Runtime TTS (CR, RI).** Hero callouts are spoken with `window.speechSynthesis` / `SpeechSynthesisUtterance` (routed through the arbiter, but synthesized live). | CR §4: pre-baked ElevenLabs bank, **no runtime TTS**; RI: no live TTS for callouts | `client/src/audio/VoiceSystem.ts:262-272`, `:401-438` | P1-HighImpact | Isolated | `VoiceSystem.ts`, `SpeechArbiter.ts` sources (replacement content → N-13) |
| C-30 | **Code-sculpted primitive bosses as final art (RI).** Balgorath and Skald-Vyr are forced to procedural silhouettes. Only Grommak uses a `.glb` (the shared ogre rig). | RI: use Meshy `.glb` + walk clip + code-posed states | `client/src/entities/DungeonEntities.ts:273-275` `useRigModel` excludes non-grommak bosses; `client/public/models/enemies/` has only `miniboss_ogre.glb` as a boss rig | P1-HighImpact | Cross-Cutting (needs new assets) | `DungeonEntities.ts`, `EnemyModels.ts`, `AssetManager.ts`, `client/public/models/enemies/` |
| C-31 | **Hero height normalized from bounding-box `size.y` (RI).** | RI / DB §3: pure transform scale from feet-to-brow, never raw bounding-box max Y | `client/src/three/AssetManager.ts:833-841` (`Box3().setFromObject` → `targetHeight / size.y`) | P2-Polish | Cross-Cutting | `AssetManager.ts`, every `*Rig.ts` nameplate/anchor constant, rig tests |
| C-32 | **Shop panel opacity fade-in (RI).** | RI / SF §2: modal overlays use slide/scale, no opacity fade-in | `client/src/styles/design-system.css:3690-3695` `@keyframes shopPanelIn { from { opacity: 0 … } }` (Skill Tree `skillPanelIn` and Death `deathCardIn` are compliant) | P2-Polish | Isolated | `design-system.css` |
| C-33 | **Telegraphs are bright translucent colors, not darkened ground.** | SF §1: high-contrast **darkened** ground cones/circles; darkened floor under telegraphs | `client/src/entities/DungeonEntities.ts:1427+` `GroundTelegraphMesh` | P2-Polish | Isolated | `DungeonEntities.ts` |
| C-34 | **Lobby hero card layout and CTA.** Layout is side-by-side (portrait column 38.2%), not a 62/38 top/bottom split. CTA reads "Ready!". | SF §2: top 62% portrait/3D stage, bottom 38% info; single gold CTA `READY & VOTE ON DECK` | `client/src/main.ts:665-720`; `design-system.css:1366,1752`; `client/index.html:134` | P2-Polish | Isolated | `main.ts`, `index.html`, `design-system.css` |
| C-35 | **Off-palette team colors.** `--crimson: #ef4444`; fountain crystals, scoreboard tags, victory text and clock dots use Tailwind reds/blues. | SF §2: Crimson `#D93829`, Cobalt `#2B7CE9` | `design-system.css:22`, `:2951-2956`; `client/src/scene/FountainTileBuilder.ts:167-168`; `client/src/main.ts:2719,2825` | P2-Polish | Cross-Cutting (CSS + 3D materials) | Listed files |
| C-36 | **Narrator mastering chain drifts** on 6 values: silence `−55dB` (spec `−45`), start-silence `0.06/0.04s` (spec `0.18s`), **no `equalizer=f=3200` stage**, per-speaker loudnorm `−14.5` / `−17.5` (spec `I=−16`), **`192k`** (spec `128k`), extra `adelay=25`. | SF §3 ffmpeg chain | `scripts/gen-narrator.ts:274-318` `masterFilterFor` / `masterClip` | P2-Polish | Isolated (re-bake 96 mp3s) | `gen-narrator.ts`, `client/public/audio/narrator/*` |
| C-37 | **Arbiter timings drift.** HIGH TTL `3500ms` (spec `2500ms`). Post-speech gap is fixed `900ms` (spec `750–1200ms`). | SF §3 arbiter rules | `client/src/audio/SpeechArbiter.ts:20-50` | P2-Polish | Isolated | `SpeechArbiter.ts`, `SpeechArbiter.test.ts` |

---

## 2. MISSING_OR_SHALLOW

*Spec'd with enough detail to implement now, without new decisions.*

| ID | Gap | Spec (implementable detail) | Live state (file : symbol) | Priority | Blast radius | Affected files |
|---|---|---|---|---|---|---|
| M-01 | **World boss Wave 4 HP buff missing.** Grommak `3600`, Balgorath `3500`, Skald-Vyr `3550`. Only one commit of history, so no buff has been applied. | DB §2.2: **3.5–4×** HP over `0.6.0` baseline for **30–45s TTK** (≈`12.3k–14.4k`). Validate TTK via telemetry. | `shared/worldBosses.ts:265,355,445` `stats.maxHp`; raw use `GameRoom.ts:3327` | P0-CoreFeel | Isolated | `worldBosses.ts` (or a `BOSS_HP_MULT` in `balanceConfig.ts`), boss tests |
| M-02 | **Spawner Wave 4 HP cut not applied.** | DB §2.3: `−15–20%` → `~560–595 / ~1040–1105 / ~1760–1870` | `shared/balanceConfig.ts:132,139,146` `TILE_TIERS.spawnerHp` `700/1300/2200` | P1-HighImpact | Isolated | `balanceConfig.ts` |
| M-03 | **Bot stuck watchdog is shallow.** It uses `0.8s` / `0.7m`, only flips steer side, never clears target lock or injects a waypoint. | DB §2.6: rolling **1.0s**, `< 0.5m` → clear target lock + temporary waypoint to current tile center (or nearest open neighbor center) | `server/src/ai/HeroBotController.ts:66-67` `BOT_STEER_CONFIG`, `:121-134` `steerAroundObstacles` | P1-HighImpact | Isolated | `HeroBotController.ts`, `botStrategy.ts` |
| M-04 | **Bot corner/perimeter repulsion missing.** | DB §2.6: inward repulsion derived from shared `TILE_SIZE`, no hardcoded bounds | None in `HeroBotController.ts` / `botStrategy.ts` (mob-only version at `enemyPackAI.ts:266`). `botStrategy.ts` also carries ~20 literal ranges (`:239`, `:301`, `:390`, `:464`, `:476`, `:492`, `:503`, `:528`, `:542`, `:560`, `:568`) to re-express in tile units | P1-HighImpact | Isolated | `HeroBotController.ts`, `botStrategy.ts` (depends on C-03) |
| M-05 | **Bot Act 3 discipline missing.** No fog anticipation (only reacts once its own tile is warning or collapsed). No clamp inside the Zeppelin ring while its team channels, so `exit_ring` self-interrupts still happen. | DB §2.6: override roam/farm as fog approaches; clamp micro-movement inside the `(0,0)` ring while channeling | `server/src/game/botStrategy.ts:362-369`, `:414-425`; ring radius `extractionSystem.ts:29` `ZEPPELIN_BOARDING_RADIUS = 10.5`; interrupt `GameRoom.ts:4067` | P1-HighImpact | Isolated | `botStrategy.ts`, `HeroBotController.ts` |
| M-06 | **Telemetry contract gaps.** File write is synchronous (`writeFileSync`). No ≥30s minimum (ABORTED/RESET matches also save). No 50-match ring buffer (unbounded Map, list capped at 200). 50KB is only flagged at 48,000 bytes, never enforced. | DB §3: `< 50KB`, async write on match end (`>= 30s`), 50-match ring buffer | `server/src/telemetry/MatchTelemetryRecorder.ts:644` `finalizeMatch`, `:771-800`, `:840-865`; `server/src/index.ts:110` | P2-Polish | Isolated | `MatchTelemetryRecorder.ts`, `index.ts`, telemetry tests (over-budget policy → N-14) |
| M-07 | **Act 2 seam auto-bridge is shallow.** It bridges at most **one** wing seam, and only if neither wing is built. | DB §1: touching midline seams auto-bridge in Act 2 (rule detail → N-02) | `server/src/game/TileDeckAndPlacementSystem.ts:357-380` | P1-HighImpact | Isolated | `TileDeckAndPlacementSystem.ts` |
| M-08 | **Ace Fog-Edge Rumor fires on placement, not draft**, and is broadcast to both teams. | DB §2.1: **drafting** an Ace emits `AceRumorPing` on the **enemy** minimap | `server/src/GameRoom.ts:1818-1830` `createAceRumorPing`; client `MinimapWidget.ts` | P2-Polish | Isolated | `GameRoom.ts`, `MinimapWidget.ts` |
| M-09 | **Colonnade hard cover missing** as a feature kind (5 kinds exist). | DB §2.1 Sunken Courtyard: colonnade hard cover | `shared/protocol.ts:1053` feature kinds; `shared/tileFeatures.ts` | P2-Polish | Isolated | `tileFeatures.ts`, `protocol.ts`, `SetPieces.ts` / `TileFeatureView.ts` |
| M-10 | **No `COLLAPSE_DEATH` cause and no VP / "Manifest Score" naming.** Fog deaths log as `'fog'`. Tiebreak chain is `team.score → tiles → kills → gold → damage → level → seed`. | DB §1: Collapse Fog `COLLAPSE_DEATH`; `15:00` highest Victory Points / Manifest Score | `server/src/game/extractionSystem.ts:75` `stepAct3Collapse`, `:281` `resolveTimeoutWinner`; `GameRoom.ts:4014-4024` (fog lethality → N-15) | P2-Polish | Cross-Cutting (telemetry, narrator, end screen) | `extractionSystem.ts`, `GameRoom.ts`, `shared/telemetry.ts`, end-of-match UI |
| M-11 | **Skill tree `1` / `2` quick-learn missing.** Digit keys are used only by the draft overlay. | DB §2.4: learnable via `K` panel or `1`/`2` quick-learn | `client/src/main.ts:1086` | P2-Polish | Isolated | `main.ts`, HUD hint text |
| M-12 | **Spawner HP bars shallow.** Always visible (no damaged/in-range gate), frame not tier-colored, crown gated on `enemy.elite` rather than Tier III elites. | SF §1: visible when damaged or hero in range; tier-colored frames; gold crown on Tier III elites | `client/src/entities/DungeonEntities.ts:116-141` `SpawnerMesh`, `:357-412` `EnemyMesh` | P2-Polish | Isolated | `DungeonEntities.ts` |
| M-13 | **Dispose gaps and per-frame allocation.** Crumbled spawners, tile groups and banners are removed without `.dispose()`. `getAimRayForPlayer` allocates a `Vector3` every frame. `FloatingCombatText` allocates per event. | DB §3: explicit `.dispose()` on destruction; zero per-frame GC in VFX | `client/src/scene/DungeonScene.ts:476`, `:724`; `client/src/entities/DungeonEntities.ts:718` `EnemyMesh.dispose` (rig only); `client/src/ui/FloatingCombatText.ts:75,100` | P2-Polish | Isolated per file | Listed files |
| M-14 | **No shared 1024px procedural atlas.** Painterly and procedural textures are separate 256/512 canvases. | SF §1: shared 1024px procedural diffuse/normal/roughness atlas | `client/src/art/PainterlyTextures.ts`, `client/src/rendering/ProceduralTextures.ts` | P2-Polish | Cross-Cutting (all ground/prop materials) | Listed files, `GroundSurfaces.ts` |
| M-15 | **Floating text while dead dims to 0.2 instead of fading out.** World Echo badges sit under, not beside, the boss HP bar. | SF §2 | `design-system.css` dead-state rules; boss bar `client/index.html:293` | P2-Polish | Isolated | `design-system.css`, `index.html` |
| M-16 | **Bedpania Hiccups detail.** `+12%` CDR is always on instead of granted by heal/shield. Armor debuff `2.8s` vs `3s`. | DB §2.4 Bedpania row | `server/src/game/heroes/bedpania.ts:7-16`, `:107` | P2-Polish | Isolated | `bedpania.ts`, `heroData.ts`. **Hold until N-08 says whether Bedpania (#5) is in the CR "#5–#8 baseline".** |
| M-17 | **Skill-learn chime.** Learning reuses `playLevelUp` instead of a dedicated chime. Ring burst, shake and lock reason exist. | SF §2: chime + gold ring burst | `client/src/ui/SkillTreePanel.ts:118-131`; `client/src/audio/SoundEffects.ts` | P2-Polish | Isolated | `SkillTreePanel.ts`, `SoundEffects.ts` |
| M-18 | **Narrator voice IDs: placeholder in CR is already resolvable from the repo.** Pre-baked bank exists (96 mp3s). Voice IDs are in the manifest (`straight` = `XFyXmz7I3imbpICiAP2b`, `chaos` = `JFoSZgyGMQwsGPC44R11`, model `eleven_multilingual_v2`). | CR §4 `[INSERT ALISTAIR_ID / CECIL_ID …]` | `client/public/audio/narrator/manifest.json:7,11` | P2-Polish | Isolated (docs) | `CONFLICT_RESOLUTIONS.md` only. Note: the ElevenLabs API key sits in gitignored `.env` (not tracked). Never commit it. |
| M-19 | **Deck tint shallow.** Decks differ only by an RGB multiply on shared biome textures. Ironpeak comment says "cold slate" but the tint is warm. Sunken has no gilt. | SF §1 per-deck ground color/lighting tint | `client/src/art/GroundSurfaces.ts:52-71` `DECK_PALETTES` | P2-Polish | Isolated | `GroundSurfaces.ts`, scene lights (whether tint alone satisfies isolation → N-03) |
| M-20 | **Objective telegraph lead and boss-intel timing follow C-01.** The Ace/Drawbridge/Boss 15s/20s telegraphs exist but are pinned to the wrong seconds. | CR §1 timers | `extractionSystem.ts:14-21` | P0-CoreFeel | Cross-Cutting (with C-01) | Same as C-01 |
| M-21 | **Placeholder portraits for heroes 6–8.** Flat 256px SVGs. No `art-source/portraits/*.png` for bedpania/sneaksworth/barnaby/reginald. | CR §4: 1:1 frameless painted crops, unique path per hero | `client/public/portraits/{sneaksworth,barnaby,reginald}.svg`; `shared/heroData.ts:564,654,743` | P2-Polish | Isolated (asset + 3 path edits) | `client/public/portraits/`, `heroData.ts`, `PortraitCache.ts` |

---

## 3. NEEDS_CLARIFICATION

*Code has no opinion (or a conflicting one), and `docs/context/` does not fully decide it. Each maps to one question.*

| ID | Gap | What's missing from the docs | Live code (file : symbol) | Priority | Blast radius | Affected files | Q# |
|---|---|---|---|---|---|---|---|
| N-01 | Objective schedule under the new act timers | Docs fix the 25s telegraph and "Act 2" but give no spawn times. Live `[150, 330, 510]` puts #1 in Act 1. | `objectiveSystem.ts:15` `OBJECTIVE_TIMES` | P1-HighImpact | Isolated | `objectiveSystem.ts`, narrator, HUD | Q1 |
| N-02 | Which midline seams auto-bridge in Act 2 | "Touching midline seams auto-bridge" doesn't define "touching" or whether all 3 bridge | `TileDeckAndPlacementSystem.ts:357-380` | P1-HighImpact | Isolated | `TileDeckAndPlacementSystem.ts`, `tileGraph.ts` | Q2 |
| N-03 | What "deck isolation" means for art | RI bans global texture fallback, but all 3 decks share the same 4 biomes' textures. Unclear if per-deck tint + landmarks is enough. Behavior on a missing deck ID is also unspecified. | `GroundSurfaces.ts:52-71`; fallbacks in C-10 | P1-HighImpact | Cross-Cutting | `GroundSurfaces.ts`, `PainterlyTextures.ts`, `themedDecks.ts`, `TileGenerator.ts` | Q3 |
| N-04 | Fate of `sunken_empire` | DB "retained as legacy 4th deck" vs RI "no 36-card decks" | `themedDecks.ts:146`, `:1944+` | P2-Polish | Isolated | `themedDecks.ts`, `DeckSessionManager.ts` | Q4 |
| N-05 | PvP 25% gold-drop pickup rules | Who may pick up, despawn time, whether the +30g bonus stays, whether shutdown also drops, what non-PvP deaths drop | `teamRules.ts:151`; `GameRoom.ts:8775-8778` | P1-HighImpact | Cross-Cutting | `teamRules.ts`, `GameRoom.ts`, client pickups | Q5 |
| N-06 | Reginald waddle fix target | CR says "reduce uptime/penalty" with no numbers. CR also says record #5–#8 live values as baseline, while the DB table gives `250g`/max 4. | `reginald.ts` `REGINALD_CONFIG` (passive block) | P0-CoreFeel | Isolated | `reginald.ts`, `heroData.ts`, `skillTrees.ts` (Compound Interest "≥3 stacks (180+ gold)") | Q6 |
| N-07 | Cold Snap strength once Chill is 28% | Code `×0.55` (45%) was tuned against a 35% base | `GameRoom.ts:8272`, `inputHandler.ts:209`, `skillTrees.ts:193` | P2-Polish | Isolated | Listed | Q7 |
| N-08 | Do stat guardrails apply to heroes #5–#8 and to final in-room values? | DB guardrails (HP 150–224, speed 5.10–6.12, LMB DPS 55–72) conflict with CR "record #5–#8 live values as baseline". Pacing multipliers apply only to heroes 1–4. Sneaksworth is at 148 HP / 6.15 speed / ~100 DPS. | `heroData.ts:14-16` tune helpers; raw stats at `:464-468`, `:573-587`, `:663-677`, `:752-766` | P1-HighImpact | Cross-Cutting | `heroData.ts`, hero kit files (`get*Scale`), hero tests | Q8 |
| N-09 | Barnaby Intern / Auditor rigs | CR asks to flag missing `.glb` rigs. Interns are procedural orbs, and no Auditor is defined anywhere (code or docs). | `BarnabyRig.ts` `internOrbs`; `DungeonEntities.ts:1245,1299` | P2-Polish | Cross-Cutting (assets + rig + server summon entity) | `BarnabyRig.ts`, `BarnabyAnimationController.ts`, `barnaby.ts`, `public/models/` | Q9 |
| N-10 | Barnaby's canonical name | Code "Barnaby P. Bonewright" vs DB "Barnaby Cogsworth, Esq." | `heroData.ts:647` | P2-Polish | Isolated (text + narrator lines) | `heroData.ts`, `scripts/narrator-lines.json` | Q10 |
| N-11 | What the HUD "W" slot means, and which heroes are 4-slot | CR mandates `LMB+Q/W/E/R`, but physical `W` is movement. CR lists only Barney/Fungalina/Brrr-gitta as 4-slot, yet Reginald/Barnaby/Sneaksworth are 4-slot too. | `main.ts:1286-1290`, `heroData.ts` `displayKey`, `inputHandler.ts:646` | P1-HighImpact | Cross-Cutting | See C-28 | Q11 |
| N-12 | Skill-tree icon budget for 8 heroes | SF "24 keystone SVGs" predates heroes 5–8. Live: 33 keystones (6 each for 5 heroes, 1 each for 3) and 18+5 minor glyphs. | `client/src/ui/SkillTreeIcons.ts:35,137,145` | P2-Polish | Isolated | `SkillTreeIcons.ts`, `skillTrees.ts` `icon` fields | Q12 |
| N-13 | What replaces runtime-TTS hero callouts | CR bans runtime TTS but doesn't say whether hero callouts get a pre-baked bank, a different voice, or go silent | `VoiceSystem.ts:262-272,401-438` | P1-HighImpact | Isolated | `VoiceSystem.ts`, `gen-narrator.ts`, audio assets | Q13 |
| N-14 | Telemetry over-budget policy | "Strict `< 50KB`" doesn't say what to cut when a match exceeds it | `MatchTelemetryRecorder.ts` size flag | P2-Polish | Isolated | `MatchTelemetryRecorder.ts` | Q14 |
| N-15 | Collapse Fog lethality | `COLLAPSE_DEATH` named, but not whether fog is a DoT or an instant kill. Live: `12 dmg/s`. | `extractionSystem.ts:75`, `GameRoom.ts:4014-4024` | P1-HighImpact | Cross-Cutting (bots, narrator, telemetry) | `extractionSystem.ts`, `GameRoom.ts`, `botStrategy.ts` | Q15 |

---

## 4. Deferred by CR (do NOT implement in Wave 4)

| Item | Live state | Note |
|---|---|---|
| Brrr-gitta functional Self-Chill slow | Cosmetic only (`selfChillTimer` drives animation/HUD, `inputHandler.ts:620,707,876`) | Tooltip must not claim a slow (C-22). |
| Fungalina post-takedown speed / brush-odor reveal rework | Takedown = generic Haste `+35%` `3.5s` | Tooltip must describe live behavior (C-21). |

## 5. Verified matches (no action; listed so later passes don't re-audit)

- **Map:** 19-socket diamond `|x−z| ≤ 2` (`protocol.ts:193` `MAX_GRID_SOCKETS=19`); 17-tile placement cap (`MAX_MAP_TILES=17`, naming differs from DB but intent matches); anchor exits; Act 1 hemisphere lock and seam block (`TileDeckAndPlacementSystem.ts:129-136`); placement stasis invincibility (`GameRoom.ts:8516`, `:2487`); Mist Lift connectivity guard.
- **Decks:** 3 active Poker decks × 12 archetypes / 18-card shoe; no duplicate archetype in pairs when avoidable; deck ID handoff lobby → draft → tiles (`GameRoom.ts:1269-1280`).
- **Bosses and Echoes:** all 9 boss mechanics and all 12 World Echoes implemented server-side; 20s boarding window; Boarding Pass drop/reveal; boss intel card at 0:00.
- **Set-pieces:** brush 4.0 / 1.5s, chokes 6, brazier 4s, stalls 120 HP, vats 4s, statue 10s.
- **Combat:** banner turrets (700 HP, 13.5, 1.6s, 24 +2/min, +25%/hit cap 3×, priority order, homing 1.2s chill, no adjacency bonus); heavy strikes and interrupt vulnerability; threat (×1.25 steal, Barney 1.6×); buddy aura; spawner wake/waves/ward; respawns; base crit 15%, Turf +15%, Haste +35%; Vaelen self-burn/explode/salve; Gotcha cards and Sabotage Score.
- **Economy:** fountain shop range/tiers, dead-shopping (no potions), server `shop_result` before SFX, 4 consumables, 4 landmark shops, no second currency; skill tree 2×9, Lv 3/6/9 keystones, no respec.
- **Bots:** `BOT_AI_CONFIG` consumed; drafting via human validation with Ace bias; tier gating, 35% retreat, turret avoidance; Skald-Vyr pillar cover.
- **Narrator:** turret-dive lines gender-neutral; boarding-pass drop cue only on carrier death (not Grommak death); no "the Captain" for Grommak; Grommak cues gated on `activeBossId`; cooldowns, shuffle-bag, bot exclusion, `match_start` at 2s; death-callout precedence; toast attach/width/medallions/prefs key; ±0.18 pan; ducking 0.62/120ms/450ms; 80ms fade-cut.
- **Telemetry:** `schemaVersion 1`, patch ID + commit hash, 15s snapshots, `[MATCH_TELEMETRY]` stdout, client store max 20; no 60 Hz positional logging.
- **Client:** 45° camera/minimap/WASD; server-side doorway bevel; hero HP bars (notches, colors, chip, status slot); 1.2s spawn portals, 0.9s dying, LEASHING badge, 0.15s crossfades; procedural ballista; no cel-shading/outlines; Meshy `.glb` for all 7 regular enemy types; Skill Tree and Death Overlay slide/scale; Death overlay contents; tier banner and minimap numerals; mist reveal and organic seams; `mixamorig` stripping.

## 6. Suggested execution order (per RI 3-pass rule)

1. **Structural/contract pass (no tuning):** C-03 `TILE_SIZE` into `balanceConfig.ts` (value still 48 in this commit), C-05 channel constants centralized, C-18 Chill constant centralized, C-09 spine cleanup, C-13 static-tile delta.
2. **Gameplay tuning pass (one patch ID bump, C-14):** C-01/C-02/M-20 timers, C-03 value 48→64, C-04 drop ×1.15, C-05 values, C-06 Act 2 PvP, C-15 growth, C-16/C-17 gold, C-18/C-19 chill, C-20 Barney, C-23 leash, C-24 XP, M-01 boss HP, M-02 spawners, then the answered N-items.
3. **Visual/juice pass:** C-27 frames, C-28 action bar, C-30 boss rigs, C-31–C-35, M-12–M-15, M-21 portraits.
