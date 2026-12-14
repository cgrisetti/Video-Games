# Legends of Procedura — Clarification Questions (Stage 3)

*Covers only `NEEDS_CLARIFICATION` items in `GAP_MATRIX.md` (N-01 … N-15). Everything else in the matrix is decided by `docs/context/` and needs no answer.*
*Answer format: `Q3: B` or `Q3: B, but …`. **(Rec)** marks the default we'll use if a question is left blank.*

---

## Match pacing & map

**Q1. When do the three Act 2 objectives spawn?** *(N-01)*
- **Constraint:** `server/src/game/objectiveSystem.ts:15` `OBJECTIVE_TIMES = [150, 330, 510]` (20s telegraph). Under the locked Act 2 window `270–720s`, objective #1 lands in Act 1 and #3 lands mid-Act 2. Docs fix only the 25s telegraph and "Act 2".
- **Options:**
  - **A (Rec):** `[300, 450, 600]`: three spawns inside Act 2, 150s apart. The last one resolves before the `705s` Act 3 telegraph.
  - **B:** `[330, 480, 630]`: later start gives Mist Lift routing a minute to settle. The last objective overlaps the Act 3 telegraph.
  - **C:** Two Act 2 objectives `[360, 540]` plus one Act 1 hemisphere-local PvE objective at `150`.
- **Governs:** `objectiveSystem.ts`, narrator objective cues, HUD timers, `MobaPhase*` / pacing tests.

**Q2. Which midline seams auto-bridge when Act 2 starts?** *(N-02)*
- **Constraint:** `server/src/game/TileDeckAndPlacementSystem.ts:357-380` bridges at most **one** wing seam (`(+1,−1)` or `(−1,+1)`), and only if neither wing is built. DB says only "touching midline seams auto-bridge".
- **Options:**
  - **A (Rec):** Every unbuilt wing seam that has a placed tile on **both** diagonal sides auto-fills as a bridge. `(0,0)` always opens.
  - **B:** Both wing seams always auto-fill at `270s`, whatever is built around them.
  - **C:** Keep the current rule (at most one bridge).
- **Governs:** `TileDeckAndPlacementSystem.ts`, `tileGraph.ts`, `ensureMistLiftConnectivity`, `WorldArchitecture.test.ts`.

**Q3. What does strict deck isolation require on the art side, and what happens with a missing deck ID?** *(N-03)*
- **Constraint:** All 3 active decks draw from the same 4 biome texture sets. The only per-deck difference is an RGB multiply in `client/src/art/GroundSurfaces.ts:52-71` `DECK_PALETTES`. Server code silently defaults to `emerald_weald` in 6+ places (GAP C-10). RI bans "silently fall back to global tiles or textures".
- **Options:**
  - **A (Rec):** Shared biome textures are allowed. Isolation means per-deck tint, lighting and landmark/prop set. A missing or unknown deck ID is a **hard error in dev and a logged, telemetry-flagged default in prod**. Never silent.
  - **B:** Each deck needs its own biome texture variants (3 × 4 sets). Missing assets are a build-time error.
  - **C:** Same as A, but a missing deck ID always throws, in prod too (the room fails to start).
- **Governs:** `GroundSurfaces.ts`, `PainterlyTextures.ts`, `shared/themedDecks.ts` `getDeckCards` / `getCardById`, `TileGenerator.ts`, `MapGridAndSpineBuilder.ts`, `GameRoom.ts:692`, `worldBosses.ts:529,537`.

**Q4. What happens to `sunken_empire`?** *(N-04)*
- **Constraint:** It is a 36-card `isLegacyPool` deck in `shared/themedDecks.ts:146`, with a legacy branch in `drawMatchDeck` (`:1944+`). It is not in the votable `DECK_THEME_LIST`. DB says "retained as legacy 4th deck". RI bans 36-card decks. SF still lists a Sunken teal-and-gilt tint.
- **Options:**
  - **A (Rec):** Keep it non-votable. Delete the 36-card draw branch and leave its card definitions as dormant data, to convert later.
  - **B:** Convert it now to a 12-archetype / 18-card Poker deck and make it votable (it needs a world boss and 4 Echoes too).
  - **C:** Remove it entirely (cards, tint and legacy flag).
- **Governs:** `themedDecks.ts`, `DeckSessionManager.ts`, `GroundSurfaces.ts`, `PokerDeckAndEchoes.test.ts`.

---

## Combat & economy

**Q5. How does the 25% PvP gold drop work?** *(N-05)*
- **Constraint:** Today `server/src/game/teamRules.ts:151` `applyPvpKillBounty` moves 40% of the victim's gold straight to the killer, plus `+30g` (`+60g` with bounty), on every kill. CR §2 locks "25% dropped as physical pickup" and a "40% shutdown steal", but not the pickup rules. Separately, non-PvP hero deaths (mob, fog, hazard) drop a 25% `gold_pile` (`GameRoom.ts:8775-8778`), and RI bans ground gold piles.
- **Options:**
  - **A (Rec):**
    - Standard kill: 25% drops as one pile. Only the killer's team can grab it for 3s, then anyone. It despawns after 20s and is lost. The `+30g` flat killer bonus stays.
    - Act 2+ shutdown: the 40% goes straight to the killer **instead of** the drop.
    - Non-PvP deaths drop nothing.
  - **B:** Same as A, but anyone can grab the pile from the start, and non-PvP deaths still drop 25%.
  - **C:** Same as A, but the shutdown pays the 40% steal **and** drops the 25% pile (65% total loss).
- **Governs:** `teamRules.ts`, `GameRoom.ts` pickup spawn/collect, client pickup render, narrator kill cues, telemetry gold events.

**Q6. What should Reginald's "Overweight Luggage" numbers be after the Wave 4 waddle fix?** *(N-06)*
- **Constraint:** `server/src/game/heroes/reginald.ts` `REGINALD_CONFIG` uses `goldPerHoardStack: 60`, `maxHoardStacks: 5`, `+5%` armor / `+5%` dmg / `−4%` speed per stack. The full `−20%` slow arrives at just `300g`, which explains the ~49% uptime. CR says "reduce uptime/penalty" with no numbers. The DB table says `250g`/stack, max 4, `+6%` armor / `−4%` speed. Base armor is `0` in code vs DB `+8%`.
- **Options:**
  - **A (Rec):** Adopt the DB numbers: `250g`/stack, max 4 (`+24%` armor / `−16%` speed at `1000g`), keep `+5%` dmg/stack, set base armor to `+8%`. Retune "Compound Interest" to "≥2 stacks (500g+)".
  - **B:** Keep `60g` steps but halve the slow (`−2%`/stack, max `−10%`). No base armor.
  - **C:** Middle ground: `150g`/stack, max 4, `−3%`/stack (max `−12%`), base armor `+8%`.
- **Governs:** `reginald.ts`, `shared/heroData.ts` (`reginald` passive text, `baseArmor`), `shared/skillTrees.ts` Compound Interest, `ReginaldCombat.test.ts`.

**Q7. How strong is Brrr-gitta's "Cold Snap" once base Chill is 28%?** *(N-07)*
- **Constraint:** Mob Chill moves from `×0.65` to the locked `×0.72` (GAP C-18). Cold Snap (`mirella_A1b`) sets `en.chillMult = 0.55` (`GameRoom.ts:8272`, `inputHandler.ts:209`). Its text says "45% instead of 35%". It affects mobs only, not heroes.
- **Options:**
  - **A (Rec):** Keep the +10-point gap: `×0.62` (38% slow), mobs only. Text: "slowed 38% instead of 28%".
  - **B:** Keep `×0.55` (45%). The node becomes much stronger relative to base.
  - **C:** Same as A, but also apply it to rival heroes.
- **Governs:** `GameRoom.ts`, `inputHandler.ts`, `skillTrees.ts:193`, `balanceConfig.ts` (new chill constants).

**Q8. Do the hero stat guardrails apply to heroes #5–#8 and to final in-match values?** *(N-08)*
- **Constraint:** `shared/heroData.ts:14-16` pacing helpers (`×1.15` HP, `×0.68` speed, `×1.25` LMB cooldown) are applied only to garrik/vaelen/lyra/mirella. Bedpania, Sneaksworth, Barnaby and Reginald use raw numbers. CR §3 says "record #5–#8 live values as baseline", while DB guardrails are HP `150–224`, speed `5.10–6.12`, LMB DPS `55–72`. Sneaksworth live: `148` HP, `6.15` speed, ~`100` LMB DPS. (The `×1.15` room speed multiplier is removed regardless, per GAP C-04.)
- **Options:**
  - **A (Rec):** Guardrails bind the **final in-match** numbers for all 8 heroes. Apply the `×1.25` LMB cooldown pacing to heroes 5–8. Clamp Sneaksworth to `155` HP / `6.10` speed. "Baseline" means kit mechanics stay as-is; only stats get pulled into band. Bedpania (#5) is included.
  - **B:** Heroes 5–8 are frozen at live values (exempt from guardrails) until telemetry shows a win-rate problem.
  - **C:** Same as A, but excluding Bedpania (she was tuned separately and is in band).
- **Governs:** `heroData.ts`, `heroes/{bedpania,sneaksworth,barnaby,reginald}.ts` `get*Scale` helpers, hero combat tests. This also decides whether GAP M-16 (Bedpania CDR trigger) proceeds.

---

## Hero art & identity

**Q9. How should Barnaby's Interns be drawn, and what is the "Auditor"?** *(N-09)*
- **Constraint:** Interns are procedural orbs (`client/src/three/BarnabyRig.ts` `internOrbs`) plus primitive projectile meshes (`DungeonEntities.ts:1245,1299`). No intern or Auditor `.glb` exists. No "Auditor" is defined anywhere in code or `docs/context/`. RI bans code-sculpted primitives as final art.
- **Options:**
  - **A (Rec):** Reuse `client/public/models/enemies/skeleton.glb` at ~0.6 scale with a team tint, a clipboard socketed on a bone, and code-posed states for interns. Drop "Auditor" from scope (it reads as the Audit Strike passive, not a unit).
  - **B:** Generate a dedicated Meshy intern `.glb`, **and** define the Auditor as a new summoned unit (needs its own spec: trigger, HP, behavior).
  - **C:** Keep procedural orbs as final art for interns (accept the RI exception). No Auditor.
- **Governs:** `BarnabyRig.ts`, `BarnabyAnimationController.ts`, `AssetManager.ts`, `server/src/game/heroes/barnaby.ts` (if B adds a unit), `public/models/barnaby/`.

**Q10. What is Barnaby's canonical display name?** *(N-10)*
- **Constraint:** `shared/heroData.ts:647` says "Barnaby P. Bonewright". DB §2.4 says "Barnaby Cogsworth, Esq.". The internal ID `barnaby` is unaffected.
- **Options:**
  - **A (Rec):** "Barnaby P. Bonewright" (matches the shipped skeleton-bureaucrat kit, narrator lines and title). Update the DB.
  - **B:** "Barnaby Cogsworth, Esq.". Update `heroData.ts` and any narrator lines that name him (requires a narrator re-bake).
- **Governs:** `heroData.ts`, `scripts/narrator-lines.json`, `DESIGN_BIBLE.md`.

---

## Controls & HUD

**Q11. On the 5-slot bar, what does the "W" slot bind to, and which heroes are 4-slot?** *(N-11)*
- **Constraint:** Physical `W` is movement (WASD). In `client/src/main.ts:1286-1290`, `abilityW` is RMB/Shift and `abilityE` is E/Space. Six heroes store their second ability as `key:'E'`, `displayKey:'W'`. The server casts it on `abilityE || abilityW` (`inputHandler.ts:646`), so it fires from E, Space, RMB or Shift. CR §3 names only Barney, Fungalina and Brrr-gitta as legacy 4-slot, but Reginald, Barnaby and Sneaksworth are also 4-slot.
- **Options:**
  - **A (Rec):**
    - The slot labeled "W" is the **RMB** slot (shown as "RMB", with Shift as an alternate). Keep WASD movement.
    - 4-ability heroes put their second ability in that slot. Migrate `key:'E'` → `'w'` so it fires from RMB/Shift only.
    - The E slot renders hidden/inactive. Reginald, Barnaby and Sneaksworth count as 4-slot until they get an E.
  - **B:** Same as A, but keep E/Space as an extra binding for the second ability, for muscle memory. The E slot still renders inactive.
  - **C:** Move movement to arrows/ESDF so physical `W` casts the W slot literally.
- **Governs:** `main.ts` `renderMobaSkillbar` and key handling, `index.html`, `design-system.css`, `shared/heroData.ts` `key`/`displayKey`, `server/src/game/inputHandler.ts`, every hero kit file's `e` handler, tooltips and HUD hints.

**Q12. What is the skill-tree icon budget now that there are 8 heroes?** *(N-12)*
- **Constraint:** SF §2 and RI say "24 unique keystone SVGs + ~15 tinted minor glyphs", a count written before heroes 5–8. `client/src/ui/SkillTreeIcons.ts` ships 33 keystone icons (6 each for 5 heroes, 1 each for Sneaksworth/Barnaby/Reginald) and 18 minor glyphs plus 5 shop aliases. Each hero has 6 keystones (2 branches × Lv 3/6/9).
- **Options:**
  - **A (Rec):** 3 unique keystone icons per hero (24 total: the two Lv 9 capstones plus the signature Lv 6). The other keystones use tinted shared glyphs. This trims 9 icons from heroes 1–5 and adds 2 each to heroes 6–8. Minor glyphs cap at 18.
  - **B:** 6 unique keystones per hero (48 total), still well under the rejected 72. Draw 15 new icons for heroes 6–8.
  - **C:** Keep the current 33 and give heroes 6–8 tinted shared glyphs for their other 5 keystones.
- **Governs:** `SkillTreeIcons.ts`, `shared/skillTrees.ts` `icon` fields, `SkillTreePanel.ts`.

---

## Audio

**Q13. What replaces the runtime-TTS hero callouts?** *(N-13)*
- **Constraint:** `client/src/audio/VoiceSystem.ts:262-272,401-438` speaks hero callouts live with `window.speechSynthesis`. CR §4 and RI ban runtime TTS. The only pre-baked bank is the Alistair/Cecil narrator (96 mp3s, ElevenLabs voices in `client/public/audio/narrator/manifest.json`).
- **Options:**
  - **A (Rec):** Remove runtime TTS now. Hero callouts fall back to subtitle text plus the existing per-hero SFX until a dedicated audio pass.
  - **B:** Pre-bake a hero callout bank via `gen-narrator.ts`, with 8 new original per-hero ElevenLabs Voice Design voices. Needs 8 voice IDs and a line list.
  - **C:** Pre-bake hero callouts, but voiced by Cecil/Alistair as booth reactions ("Barney appears to be charging…"), with no new voices.
- **Governs:** `VoiceSystem.ts`, `SpeechArbiter.ts` sources, `scripts/gen-narrator.ts`, `scripts/narrator-lines.json`, `client/public/audio/`.

---

## Telemetry & endgame

**Q14. What gets cut when a match's telemetry goes over 50KB?** *(N-14)*
- **Constraint:** `server/src/telemetry/MatchTelemetryRecorder.ts` only flags payloads at 48,000 bytes and saves them anyway. DB says "strict `< 50KB`" but gives no cut policy.
- **Options:**
  - **A (Rec):** Trim in order until under 48KB: (1) drop low-value discrete events (flavor narrator, minor damage), (2) thin snapshots from 15s to 30s, (3) add `truncated: true`. Never drop match result, scores or balance tags.
  - **B:** Keep only the summary block plus 30s snapshots; drop the discrete event timeline whenever over budget.
  - **C:** Refuse to save, and log `[MATCH_TELEMETRY_OVERSIZE]` with the summary only.
- **Governs:** `MatchTelemetryRecorder.ts`, `shared/telemetry.ts`, `MatchTelemetry.test.ts`.

**Q15. How lethal is Collapse Fog?** *(N-15)*
- **Constraint:** Live fog deals `12 dmg/s` with death cause `'fog'` (`GameRoom.ts:4014-4024`, `extractionSystem.ts:75` `stepAct3Collapse`, 15s warning, 30s ring step). DB names a `COLLAPSE_DEATH` but not whether it is a DoT or an instant kill. Bots key their fog avoidance off it.
- **Options:**
  - **A (Rec):** Keep a DoT, but ramp it: `12 dmg/s` in a warning ring, `40 dmg/s` once a tile is fully collapsed. Tag the death cause `COLLAPSE_DEATH`. Keep it silent in narration (as today).
  - **B:** Keep a flat `12 dmg/s` DoT and only rename the cause to `COLLAPSE_DEATH`.
  - **C:** Instant kill (`COLLAPSE_DEATH`) on entering a fully collapsed tile. DoT only in the warning ring.
- **Governs:** `extractionSystem.ts`, `GameRoom.ts`, `shared/telemetry.ts`, `botStrategy.ts` fog override (GAP M-05), death overlay cause text.
