# Legends of Procedura — Answers to Stage 3 Clarification Questions

*Answers `docs/context/archive/CLARIFICATION_QUESTIONS.md` (Q1–Q15) one-to-one. Gap IDs (C-, M-, N-) refer to `docs/context/archive/GAP_MATRIX.md`.*
*Prepared 2026-11-25 for handoff to the coding agent. No application code was changed.*

## Table of Contents
- [How to read this file](#how-to-read-this-file)
- [Summary (Q1–Q15)](#summary)
- [Match pacing & map (Q1–Q4)](#match-pacing--map)
- [Combat & economy (Q5–Q8)](#combat--economy)
- [Hero art & identity (Q9–Q12)](#hero-art--identity)
- [Audio (Q13)](#audio)
- [Telemetry & endgame (Q14–Q15)](#telemetry--endgame)
- [Handoff checklist for the coding agent](#handoff-checklist-for-the-coding-agent)

## How to read this file

**Sources used.**
- The four locked capsules in `docs/context/`:
  - `CONFLICT_RESOLUTIONS.md` (**CR**, highest authority)
  - `REJECTED_IDEAS.md` (**RI**)
  - `DESIGN_BIBLE.md` (**DB**)
  - `STYLE_AND_FEEL.md` (**SF**)
- **Game Director rulings given in chat on 2026-11-25 for all 15 questions.** These rulings override the capsules where they differ (Q3 and Q4 do; see notes there).

**Provenance tags:**
- `[FROM_CHAT]`: decided in a capsule or ruled by the Game Director in chat. The source is cited.
- `[INFERRED_CONFIRM]` and `[UNDECIDED_ASK_DIRECTOR]`: none remain.

**Rule for the coding agent:** implement every answer as written. "Locked inputs" lines are binding.

## Summary

| Q | Topic | Tag | Locked decision |
|---|---|---|---|
| Q1 | Act 2 objective schedule | `[FROM_CHAT]` | `OBJECTIVE_TIMES = [300, 450, 600]`, 25s telegraph |
| Q2 | Act 2 seam auto-bridge | `[FROM_CHAT]` | Bridge every wing seam bordered on both sides, within the 17-tile cap |
| Q3 | Deck isolation (art) + missing deck ID | `[FROM_CHAT]` | **Per-deck biome texture sets**; dev throws / prod logs on a missing deck ID |
| Q4 | `sunken_empire` | `[FROM_CHAT]` | **Convert now** to a votable 12/18 Poker deck; boss = Emperor Brinemantle the Sodden (spec confirmed) |
| Q5 | PvP 25% gold-drop rules | `[FROM_CHAT]` | 3s killer-team claim, 20s despawn; shutdown replaces the drop |
| Q6 | Reginald waddle fix | `[FROM_CHAT]` | DB numbers: 250g/stack, max 4, +6% armor / −4% speed, +8% base armor |
| Q7 | Cold Snap strength | `[FROM_CHAT]` | `×0.62` (38% slow), mobs only |
| Q8 | Stat guardrails for heroes #5–#8 | `[FROM_CHAT]` | DB table L1 stats are the final in-match values for all 8 |
| Q9 | Barnaby Interns / "Auditor" | `[FROM_CHAT]` | New Meshy Intern `.glb`; Auditor `.glb` runs Hostile Takeover (no stat change) |
| Q10 | Barnaby's name | `[FROM_CHAT]` | "Barnaby Cogsworth, Esq." |
| Q11 | "W" slot binding / 4-slot heroes | `[FROM_CHAT]` | W slot = RMB (Shift alt); 6 heroes are 4-slot with E dimmed |
| Q12 | Skill-tree icon budget | `[FROM_CHAT]` | 24 unique keystones = 3 per hero; ≤18 minor glyphs |
| Q13 | Runtime-TTS hero callouts | `[FROM_CHAT]` | Remove TTS now; subtitle + SFX until the audio pass |
| Q14 | Telemetry over-budget policy | `[FROM_CHAT]` | Trim discrete events by priority; never touch 15s snapshots |
| Q15 | Collapse Fog lethality | `[FROM_CHAT]` | Ramping DoT 12 → 40 HP/s; cause `COLLAPSE_DEATH` |

**Tally:** 15 `[FROM_CHAT]` (Q10 from DB §2.4; the other 14 Director-ruled 2026-11-25, including the confirmed Q4 boss spec) · 0 `[INFERRED_CONFIRM]` · 0 `[UNDECIDED_ASK_DIRECTOR]`.

---

## Match pacing & map

### Q1. When do the three Act 2 objectives spawn? *(N-01)*
**Tag:** `[FROM_CHAT]` (Game Director, 2026-11-25)

**Locked inputs:**
- Act 2 is `270–720s` (CR §1).
- Objectives belong to Act 2, with a **25s** global telegraph (DB §1).
- Act 1 is hemisphere-locked PvE (DB §1, RI).

**Decision:**
- `OBJECTIVE_TIMES = [300, 450, 600]` (5:00, 7:30, 10:00).
- `OBJECTIVE_TELEGRAPH_SEC = 25`, so telegraphs fire at `275 / 425 / 575s`.
- No objective spawns in Act 1.
- Move both constants into `shared/balanceConfig.ts`.

### Q2. Which midline seams auto-bridge when Act 2 starts? *(N-02)*
**Tag:** `[FROM_CHAT]` (Game Director, 2026-11-25)

**Locked inputs:**
- "Touching midline seams auto-bridge" (DB §1).
- 17-tile cap; 2 permanent chasms (DB §2.1).
- Auto-bridges are real tiles drawn from the shoe and count toward the cap (`TileDeckAndPlacementSystem.ts:357-380`).

**Decision:** at `270s`, after `(0,0)` opens, handle each wing seam (`(+1,−1)`, then `(−1,+1)`) like this:
1. If the seam is unbuilt **and** has a placed tile on both its Crimson and Cobalt diagonal neighbours, auto-place a "Mist Bridge" tile with exits forced open toward both neighbours.
2. Only do this while `placedTiles < 17`.
3. A seam that borders only one team stays open for drafting.
4. Remove the "only if neither wing is built / at most one" rule.

### Q3. What does strict deck isolation require on the art side? What happens with a missing deck ID? *(N-03)*
**Tag:** `[FROM_CHAT]` (Game Director, 2026-11-25). **Goes beyond SF §1**, which asked only for per-deck tint and landmarks.

**Locked inputs:**
- The deck ID "exclusively drives client terrain/palettes/props" (DB §2.1).
- Never silently fall back to global tiles or textures (RI).
- Per-deck tints (SF §1):
  - Emerald Weald: green-gold
  - Ironpeak Delve: ember-and-slate
  - Frostpeak Spire: glacial slate/ice
  - Sunken Empire: teal-and-gilt

**Decision:**
- **Each deck gets its own texture variant of every biome.** With Sunken Empire votable (Q4), that is **4 decks × 4 biomes = 16 texture sets**: diffuse/normal/roughness for `whispering_forest`, `mossy_cavern`, `ruined_market` and `sunken_courtyard`.
- The per-deck ground tint and key/fill light preset stay as well:
  - Ironpeak must read ember **and** slate: a warm key light over a cool desaturated ground.
  - Sunken gets a gilt accent.
- **Missing texture assets are a build-time error.** Add a check to `npm run build` that fails if any `(deck, biome)` pair lacks its set.
- **Missing or unknown deck ID at runtime:**
  - Dev/test builds throw.
  - Prod logs `[DECK_FALLBACK] {roomId, requested, used}` once, sets `telemetry.deckFallback = true`, and uses `emerald_weald` so the match still runs.
- **No silent substitution anywhere.** That covers:
  - `getCardById` searching all decks;
  - `starterPool[0] || cards[0]`;
  - the synthesized `deckId:'emerald_weald'` card;
  - the bosses' fallback to Grommak;
  - the placement-sim `whispering_forest` biome;
  - the client's white tint.
- **Scope note:** texture production is an art task. It sits in the visual/juice pass (RI 3-pass rule), after the structural fallback removal.

### Q4. What happens to `sunken_empire`? *(N-04)*
**Tag:** `[FROM_CHAT]` (Game Director, 2026-11-25). **Overrides DB §2.1** ("3 Active Decks" / "retained as legacy 4th deck"). The boss and Echo spec below was drafted, then confirmed by the director.

**Locked inputs:**
- No 36-card decks (RI).
- Every deck needs a 12-archetype / 18-card shoe (DB §2.1).
- Every deck needs its own world boss and 4 Ace World Echoes (DB §2.2, RI single-boss rejection).
- Boss TTK `30–45s` (DB §2.2).
- No new custom slows; reuse Chill, root and knockback (RI).
- Meshy `.glb` boss art, no primitives (RI).

**Decision (locked):**
- **Shoe:** rebuild `sunken_empire` as a 12-archetype / 18-card Poker deck in `shared/themedDecks.ts`:
  - 4 Suit Workhorses ×2 = 8 cards;
  - Face cards: Crossroads Highway ×2, Chokepoint Canyon ×2, Sunken/Hidden Treasure Vault ×1, Warded Mob Gauntlet ×1 = 6 cards;
  - 4 Named Ace landmarks ×1 = 4 cards.
  - Remove `isLegacyPool` and the 36-card `drawMatchDeck` branch.
- **Add it to the votable `DECK_THEME_LIST`** (4 active decks).
- **Assets:** its own biome texture sets (Q3), teal-and-gilt tint, landmarks and a boss `.glb`.
- **Narration:** the boss routes to boss-agnostic cues only (SF §3: Grommak-only cues stay gated on `activeBossId === 'grommak'`).

**Boss and Echo spec** (drafted as `[INFERRED_CONFIRM]`, **confirmed by the Game Director 2026-11-25**). It follows the same format as DB §2.2. All names are original.

**`sunken_empire` — *Emperor Brinemantle the Sodden* (drowned undead emperor)**

He rises from the gilded sarcophagus at `(0,0)`, utterly convinced the court is still in session (deadpan, never winking: SF §1). He uses the same HP baseline and Wave 4 multiplier as the other three bosses (M-01): `3550` × the same 3.5–4× factor.

*Mechanics:*

| Mechanic | Telegraph | Effect | Reused system |
|---|---|---|---|
| **Tidal Edict** | `1.4s` | 4m-wide line wave across the Crucible. Heavy damage, knockback `6`, then `1.5s` Chill (28%). Blocked by Breakwater-shielded heroes (see Echoes). | Line telegraph + knockback + Chill |
| **Grasp of the Drowned Court** | `1.2s` | Circles under the 2 farthest heroes inside `(0,0)`. Courtier hands rise and root for `1.2s`. Interrupt-able like Bramble Roar. | Ground circle + root |
| **Gilded Tithe** | `1.6s` | Every `30s`, marks the hero carrying the most gold inside `(0,0)`; a falling gilded urn hits a 3m circle. Damage escalates `+15%` per cast, like Superheated Nova. Allies may body-block by standing in, which splits the damage evenly. | Mark + circle; damage split is the one new rule |
| Cleave / knockback | `1.1s` | Shared boss cleave beat (`BOSS_PATTERN_CONFIG`). | Existing |

*4 World Echoes (one per Ace landmark), in the same slot pattern as the other decks:*

| Ace landmark / Echo | Effect | Slot it mirrors |
|---|---|---|
| **Gilt Exchequer** | Forward shop at its tile; holders take `−50%` Gilded Tithe damage | Forward shop + boss counter (War-Forge / Magma-Siphon / Hearthfire) |
| **Harbor Breakwater** | Knockback resist `×0.2` and immunity to Tidal Edict's Chill | Resist echo (Cooling Spire / Gale-Rider) |
| **Lighthouse of the Lost** | Act 3 respawn haste (same `9s` reduction as the other decks) | Respawn haste (Slipstream / Deep-Shaft / Gale-Rider) |
| **Seawall Obelisk** | Collapse Fog safe-corridor to `(0,0)` | Safe corridor (Wardstone / Runic / Frost-Ward) |

*Build touchpoints:*
- `shared/worldBosses.ts`: new boss definition and Echoes.
- `server/src/game/worldEchoSystem.ts`, `GameRoom.ts`: boss mechanics.
- **New boss enemy kind instead of `miniboss_ogre`** (fixes C-12 for all bosses).
- `client/src/three/EnemyModels.ts`: `.glb` rig.
- `botStrategy.ts`: dodge the Edict line; never body-block the Tithe below 50% HP.
- Tests in `WorldBosses.test.ts`.

`[DIRECTOR DECISION on the Brinemantle draft: ✅ Confirmed as written (Game Director, 2026-11-25).]`

---

## Combat & economy

### Q5. How does the 25% PvP gold drop work? *(N-05)*
**Tag:** `[FROM_CHAT]` (Game Director, 2026-11-25)

**Locked inputs:** standard PvP death drops 25% as a physical pickup; Act 2+ shutdown steals 40% (CR §2).

**Decision:**
- **Standard kill:** one pile with 25% of the victim's gold, at the victim's feet. Only the killer's team can collect it for `3s`, then anyone can. It despawns after `20s` and the gold is lost. Keep the `+30g` flat bonus to the killer.
- **Shutdown** (Act 2+, victim is the gold leader or has a bounty): 40% goes straight to the killer **instead of** the drop, plus `+60g`.
- **Non-PvP deaths** (mob, fog, hazard): drop nothing.
- **Constants in `shared/balanceConfig.ts`:**
  - `PVP_GOLD_DROP_PCT = 0.25`
  - `SHUTDOWN_STEAL_PCT = 0.40`
  - `PVP_DROP_CLAIM_SEC = 3`
  - `PVP_DROP_DESPAWN_SEC = 20`
  - `PVP_KILL_BONUS_GOLD = 30`
  - `SHUTDOWN_BONUS_GOLD = 60`

### Q6. What should Reginald's "Overweight Luggage" numbers be after the Wave 4 fix? *(N-06)*
**Tag:** `[FROM_CHAT]` (Game Director, 2026-11-25; numbers from DB §2.4 row 6)

**Locked inputs:** CR §3: "Reduce Reginald's luggage waddle uptime/penalty (current telemetry ~49% match uptime is unacceptable)".

**Decision:**

| Value | New | Live today |
|---|---|---|
| `goldPerHoardStack` | `250` | `60` |
| `maxHoardStacks` | `4` | `5` |
| `armorPerHoardStack` | `0.06` | `0.05` |
| `slowPerHoardStack` | `0.04` (max `−16%` at `1000g`) | `0.04` (max `−20%` at `300g`) |
| `damagePerHoardStack` | `0.05` (kept) | `0.05` |
| Base armor | `+0.08` | `0` |
| Boarding Pass | counts as `+1` stack | — |
| Channel speed | `+20%` | — |
| Compound Interest text and threshold | "≥2 Hoard Stacks (500+ gold)" | "≥3 stacks (180+ gold)" |

**Acceptance check:** telemetry shows ≥1 stack for `≤ 30%` of match time.

### Q7. How strong is Brrr-gitta's "Cold Snap" once base Chill is 28%? *(N-07)*
**Tag:** `[FROM_CHAT]` (Game Director, 2026-11-25)

**Decision:**
- Add `CHILL_SLOW_MULT = 0.72` and `COLD_SNAP_CHILL_MULT = 0.62` to `shared/balanceConfig.ts`.
- Base mob Chill moves from `0.65` to `0.72`.
- Cold Snap moves from `0.55` to `0.62` (38%), **mobs only**.
- New text: "Enemies Chilled by Brrr-gitta are slowed 38% instead of 28%."
- Fix the `0.65` comments in `playerPhysics.ts:25` and `GameRoom.ts:354`.

### Q8. Do the hero stat guardrails apply to heroes #5–#8 and to final in-match values? *(N-08)*
**Tag:** `[FROM_CHAT]` (Game Director, 2026-11-25; values from DB §2.4)

**Decision:** DB §2.4 L1 stats are the **final in-match** values for all 8 heroes. Ability numbers and passives (secondary specs) stay at live values per CR §3. Then:
1. Remove the `×1.15` speed multiplier (C-04).
2. Do **not** apply the `tuneHero*` / `×1.25` helpers to heroes 5–8. Set their values directly.
3. Set these L1 values:

| Hero | HP | Armor | Speed | LMB | LMB DPS |
|---|---|---|---|---|---|
| Bedpania | `175` | `0` | `5.45` | `32` / `0.56s` | ≈57 |
| Reginald | `215` | `+8%` | `5.10` | `44` / `0.74s` cone | ≈59 |
| Barnaby | `165` | `0` | `5.20` | `29` / `0.50s` | ≈58 |
| Sneaksworth | `162` | `0` | `5.95` | `31` / `0.44s` | ≈70 |

- Bedpania: unchanged.
- Reginald: Wallop live is `36` / `0.6s`.
- Barnaby: Bolt live is `30` / `0.5s`.
- Sneaksworth: daggers live are `38` / `0.38s`.

4. Re-base each kit's `get*Scale` helper on the new LMB damage, so ability damage does not silently change.
5. Bedpania's always-on `+12%` CDR (M-16) is a secondary spec and stays live. Close M-16 as "baseline".

---

## Hero art & identity

### Q9. How should Barnaby's Interns be drawn, and what is the "Auditor"? *(N-09)*
**Tag:** `[FROM_CHAT]` (Game Director, 2026-11-25)

**Decision:**
- **Interns get a dedicated Meshy `.glb`** that follows the SF §1 pipeline:
  - Concept: full-body, front-facing, unarmed A-pose, plain grey background, no base or text. A junior skeleton clerk, deadpan, forward-facing eyes.
  - Clipboard and picket sign are separate props on a hand-bone socket.
  - In-place walk clip; kinematic-only motion prompt.
  - Ground flush at `y = 0`; scale by feet-to-brow to about `0.6×` Barnaby's height.
  - Code-posed states: `summon` (1.2s portal), `fire`, `picket` (during Audit Strike), `dying` (0.9s). Team-color tint.
  - Cap at 4 visible.
- **The Auditor is the body of Barnaby's R, Hostile Takeover:**
  - It appears at the target point for the takeover's duration (`4.0s`, or `5.5s` with Longer Meeting).
  - It is the visual source of the existing `48` DPS stamp ticks (`0.5s`) and the `110` Severance burst.
  - It is untargetable, has no HP, and changes no `BARNABY_CONFIG` numbers.
  - It appears with a `0.3s` ledger-poof (so the ultimate isn't delayed) and walks off when the takeover ends.
  - Its own Meshy `.glb` follows the same pipeline.
- **Until both `.glb` files exist,** the current orbs and takeover VFX are temporary placeholders, tracked as art debt.

### Q10. What is Barnaby's canonical display name? *(N-10)*
**Tag:** `[FROM_CHAT]` (DB §2.4 roster table, row 7)

**Decision:**
- Change the display name to **"Barnaby Cogsworth, Esq."** in `shared/heroData.ts:647` and in the comments at `server/src/game/inputHandler.ts:344` and `server/src/game/heroes/barnaby.ts:415`.
- Internal ID stays `barnaby`.
- No narrator line contains "Bonewright", so no voice re-bake is needed.

### Q11. On the 5-slot bar, what does the "W" slot bind to, and which heroes are 4-slot? *(N-11)*
**Tag:** `[FROM_CHAT]` (Game Director, 2026-11-25)

**Decision:**
- **Bindings:** the W-position slot is cast with **RMB** (Shift alt, gamepad RB) and its keycap reads `RMB`. The E slot is cast with `E` (Space alt). Physical `W` stays movement.
- **4-ability heroes:** move the second ability from `key:'E'` to `key:'w'`. Remove the `abilityE || abilityW` fallback in `inputHandler.ts:646`. Their E slot renders as an empty, dimmed socket.
- **4-slot heroes:** Barney, Fungalina, Brrr-gitta, Reginald, Barnaby, Sneaksworth.
- **5-slot heroes:** Abuelo and Bedpania.
- The client renders keycaps from `displayKey`, not hardcoded strings.

### Q12. What is the skill-tree icon budget now that there are 8 heroes? *(N-12)*
**Tag:** `[FROM_CHAT]` (Game Director, 2026-11-25; total of 24 locked in SF §2 / RI)

**Decision:**
- **24 unique keystone SVGs, 3 per hero:** each branch's Lv 9 capstone plus the hero's signature Lv 6 keystone.
- The other 3 keystones per hero use shared tinted glyphs.
- Heroes 1–5 drop 3 unique icons each (−15). Heroes 6–8 gain 2 each (+6). Total goes from 33 to 24.
- Minor glyphs are capped at **18**. Shop aliases reuse them.

---

## Audio

### Q13. What replaces the runtime-TTS hero callouts? *(N-13)*
**Tag:** `[FROM_CHAT]` (Game Director, 2026-11-25)

**Decision:**
- Delete the `speechSynthesis` path in `VoiceSystem.ts` now.
- Hero callouts render as subtitle text plus existing per-hero SFX, routed through the Spoken-Audio Arbiter at `LOW` priority.
- Hero voice banks are deferred to the audio pass.
- Fill the CR §4 placeholder with the voice IDs already in `client/public/audio/narrator/manifest.json`: Alistair `XFyXmz7I3imbpICiAP2b`, Cecil `JFoSZgyGMQwsGPC44R11`.

---

## Telemetry & endgame

### Q14. What gets cut when a match's telemetry goes over 50KB? *(N-14)*
**Tag:** `[FROM_CHAT]` (Game Director, 2026-11-25)

**Decision:**
- Never change the 15s snapshot cadence. Never drop the result, scores, `balancePatchId` or `commitHash`.
- When over `48KB`, drop discrete events lowest-priority first: flavor narrator events, then minor damage and heal events, then mob kills. Keep PvP, objective, boss, banner and extraction events.
- Set `truncated: true` and `droppedEventCounts: {type: n}`.
- If it is still over budget, save the summary block only.

### Q15. How lethal is Collapse Fog? *(N-15)*
**Tag:** `[FROM_CHAT]` (Game Director, 2026-11-25)

**Decision:**
- Damage over time:
  - `12 HP/s` on a tile in its 15s warning state;
  - `40 HP/s` once the tile is fully collapsed;
  - safe-corridor tiles take `0`.
- Death cause becomes `COLLAPSE_DEATH` in server, telemetry and the death overlay ("Swallowed by the Collapse").
- Narration stays silent.
- Constants in `shared/balanceConfig.ts`: `COLLAPSE_WARNING_DPS = 12`, `COLLAPSE_FULL_DPS = 40`.

---

## Handoff checklist for the coding agent

1. **Implement now:** Q1, Q2, Q5, Q6, Q7, Q8, Q10, Q11, Q12, Q13, Q14, Q15, the code side of Q3 (fallback removal, dev throw / prod log), and Q4 (shoe conversion, votable flag, Brinemantle mechanics and Echoes).
2. **Waits on new art:**
   - Q3: 16 biome texture sets.
   - Q4: Brinemantle `.glb`, Sunken landmarks.
   - Q9: Intern and Auditor `.glb`.
   - These go in the visual pass.
3. ✅ **Capsules updated 2026-11-25** to agree with these rulings (`CONFLICT_RESOLUTIONS.md` §5 summarizes all of them):
   - `DESIGN_BIBLE.md` §2.1: 4 active decks.
   - `DESIGN_BIBLE.md` §2.2: add Brinemantle.
   - `STYLE_AND_FEEL.md` §1: per-deck biome textures.
   - `CONFLICT_RESOLUTIONS.md` §4: fill in the voice IDs.
4. **Follow the RI 3-pass rule** (GAP_MATRIX §6): structural cleanup first, then tuning under a new `BALANCE_PATCH_ID`, then visual polish. Never mix them in one commit.
