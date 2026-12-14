# Legends of Procedura — Wave 4 Swarm Execution Plan (P0 + P1)

*Turns every P0 and P1 gap in `GAP_MATRIX.md` into parallel-safe work, using the locked answers in `ANSWERS_LOCKED.md`.*
*Written 2026-11-25 against `main` @ `e44d928`. No application code was changed to write this plan.*

**Precedence:** `CONFLICT_RESOLUTIONS.md` §1–§5 > `REJECTED_IDEAS.md` > `ANSWERS_LOCKED.md` > `DESIGN_BIBLE.md` / `STYLE_AND_FEEL.md` > this plan > code.

---

## 0. How the run is shaped

```
Phase 0  Contract Freeze          (1 worker, sequential, no behavior change)
   │
   ├── Track A  Pacing · Map · Decks · Sync · Endgame   (server macro, owns GameRoom.ts)
   ├── Track B  Heroes · Combat Math · Economy           (server + shared hero data)
   ├── Track C  Bots · Beta Auth                          (server AI)
   ├── Track D  Client HUD · Visuals · Audio              (all of client/)
   └── Track E  PvE Mobs · World Bosses                   (server PvE)
   │        (A–E run in parallel; owned files are strictly disjoint)
   │
Phase 2  Integration & Flips      (1 worker, sequential)
   │
Phase 3  Art-gated follow-ups     (after new assets land; out of this plan's scope)
```

### Global worker rules (every phase and track)

1. **Identity check before any commit or `gh` call.** The commit author must be `cgrisetti` / `[REDACTED]` (configured personal git email for `cgrisetti/procedura`), the remote must be `github.com/cgrisetti/procedura`, and `gh auth status` must show `cgrisetti` (DB §3 Git Hygiene). On a mismatch, stop and report. Do not switch accounts.
2. **Never `git add docs/`.** `docs/` stays untracked (DB §3).
3. **Edit only your Owned Files.** Read-only dependencies may be read, never written.
   - If you need a change outside your files, do not make it. Append a `CONTRACT_REQUEST` entry to your track log `docs/context/swarm/<TRACK>.md` (each track owns only its own log). The Phase 2 integrator applies it.
4. **No new files outside your track.** New test files use your track prefix (`Wave4A_*.test.ts`, `Wave4B_*`, and so on), so they never collide.
5. **3-pass rule (RI):**
   - Phase 0 is structural only.
   - Tracks do tuning and behavior.
   - Phase 2 does flips and cleanup in **separate commits**.
   - Never mix dead-code cleanup with tuning in one commit.
6. **Tests you don't own:** if your change breaks a test owned by another track, do not edit it. Log it as `TEST_FALLOUT` in your track log. Phase 2 fixes it.
7. **Branches:** `wave4/phase0`, `wave4/track-a` … `wave4/track-e`, `wave4/phase2`. Each track branches from the merged `wave4/phase0` tip.
8. **Commit messages** say what the game now does, e.g. "Drawbridge now drops at 4:30 and PvP opens in Act 2".

### Scope

- **In scope (P0 + P1):** C-01 C-02 C-03 C-04 C-05 C-06 C-07 C-10 C-12 C-13 C-15 C-16 C-18 C-19 C-20 C-21 C-22 C-23 C-24 C-25 C-28 C-29 C-30 · M-01 M-02 M-03 M-04 M-05 M-07 M-20 · answers Q1 Q2 Q3 Q5 Q6 Q7 Q8 Q11 Q13 Q15.
- **Phase 2 also does C-14** (patch ID bump, P2), because the tuning pass needs a new `BALANCE_PATCH_ID`.
- **Out of scope:** everything else (see §6).

---

## 1. Phase 0 — Shared Contract Freeze (sequential prerequisite)

**One worker. Goal: every cross-track touchpoint exists, with behavior unchanged. All existing tests must pass unmodified.**

### P0-1 Split balance config into per-track files (values unchanged)

`shared/balanceConfig.ts` becomes a **barrel** that re-exports the new files. Every existing import keeps working.

| New file | Moves in (unchanged values) | Owner after freeze |
|---|---|---|
| `shared/balance/world.ts` | **new** `TILE_SIZE = 48` (integer), `BALANCE_PATCH_ID` | **Frozen** (Phase 2 only) |
| `shared/balance/combat.ts` | **new** `CHILL_SLOW_MULT = 0.72` (already live for heroes) | **Frozen** |
| `shared/balance/pacing.ts` | Act timers, channel and objective constants (see P0-3) | Track A |
| `shared/balance/heroes.ts` | `COMBAT_PACING` hero fields, `LEVEL_SCALING_CONFIG`, `XP_TO_NEXT_LEVEL`, `MAX_HERO_LEVEL`, `xpToNextLevel`, `RESPAWN_CONFIG`, `computeRespawnSeconds`, `FARM_SHARE_CONFIG`, `BUDDY_AURA_CONFIG`, `THREAT_CONFIG`; **new** `BARNEY_BASE_ARMOR = -0.15` (value moved from `heroData.ts:89`) | Track B |
| `shared/balance/economy.ts` | **new** PvP gold constants at today's live values: `PVP_KILL_STEAL_PCT = 0.4`, `PVP_KILL_BONUS_GOLD = 30`, `BOUNTY_KILL_BONUS_GOLD = 60`, `NON_PVP_DEATH_DROP_PCT = 0.25` | Track B |
| `shared/balance/pve.ts` | `COMBAT_PACING` mob fields, `BOSS_PATTERN_CONFIG`, `SPAWN_AND_LEASH_CONFIG`, `DangerTier`, `TierTuning`, `TILE_TIERS`, `SPAWNER_CONFIG`, `HEAVY_STRIKE_CONFIG`, `computeTileDangerTier`; **new** `MOB_CHILL_MULT_LEGACY = 0.65`, `COLD_SNAP_CHILL_MULT = 0.55`, `MOB_AGGRO_RADIUS = 7.5`, `MOB_AGGRO_RADIUS_BOSS = 9.5`, `MOB_DROP_AGGRO_DIST = 24`, `MOB_DROP_AGGRO_DIST_BOSS = 28`, `WORLD_BOSS_HP_MULT = 1.0` | Track E |
| `shared/balance/bots.ts` | `BOT_AI_CONFIG`; **new** `BOT_STEER_CONFIG` (moved from `HeroBotController.ts:66-67`, values unchanged) | Track C |

`MATCH_DECK_CONFIG` goes to `pacing.ts`. `COMBAT_PACING` is split by field. Re-export the merged object from the barrel for backward compatibility.

### P0-2 One tile-size source of truth

- `shared/protocol.ts:190`: `export const TILE_WORLD_SIZE = TILE_SIZE;` (import from `shared/balance/world.ts`). `CELL_WORLD_SIZE` stays derived.
- **The value stays 48.** The flip to 64 happens in Phase 2 (C-03).

### P0-3 Move cross-read timers into `shared/` (values unchanged)

The client hardcodes `210` and `630` (`client/src/main.ts:2088-2089`) and cannot import server code. So:
- Move these into `shared/balance/pacing.ts`: `ACT2_WARNING_SEC`, `ACT2_START_SEC`, `ACT3_TELEGRAPH_SEC`, `ACT3_START_SEC`, `ONE_MINUTE_WARNING_SEC`, `MATCH_HARD_CAP_SEC`, `CRUCIBLE_TELEGRAPH_DURATION_SEC`, `EARLY_IGNITION_REQUIRED_ACES` (from `extractionSystem.ts:14-22`); `BASE_CHANNEL_DURATION`, `PASS_CHANNEL_DURATION`, `ZEPPELIN_BOARDING_RADIUS` (`extractionSystem.ts:29-31`); `OBJECTIVE_TIMES`, `OBJECTIVE_TELEGRAPH_SEC`, `MINIBOSS_SPAWN_SEC` (`objectiveSystem.ts:15-17`).
- Add **new** `COLLAPSE_WARNING_DPS = 12` and `COLLAPSE_FULL_DPS = 12` (today's flat value).
- `extractionSystem.ts` and `objectiveSystem.ts` re-export them, marked `@deprecated`, so no import breaks.

### P0-4 Protocol additions (`shared/protocol.ts`, additive only)

| Addition | Shape | Used by |
|---|---|---|
| Enemy kind | add `'world_boss'` to `EnemyType` (`:596`). Bosses carry the existing `worldBossId`. | E (spawn), D (render) |
| Death cause | add `'COLLAPSE_DEATH'` to `DeathCauseKind` (`:922`) | A (server), D (overlay), A (narrator and telemetry) |
| Loot claim / expiry | `LootState` (`:746`) gets optional `claimTeam?: TeamId \| null`, `claimUntilSec?: number`, `expiresAtSec?: number` | B (rules), A (`GameRoom` honors them), D (visuals) |
| Static tile sync | new server→client event `tiles_sync: { tiles: TileData[]; tileFeatures: TileFeatureState[]; revision: number }`. `WorldSnapshot.tiles` and `.tileFeatures` become **optional**, plus `tilesRevision?: number`. | A (emit), D (consume) |
| Ability slot contract | **doc comment only** on `HeroAbilityMeta` (`shared/heroData.ts:19-20`): "`key` = slot that casts it; `displayKey` = slot it renders in; cooldown field = `player.cooldowns[key.toLowerCase()]`; client keycap label table `{LMB:'LMB', Q:'Q', W:'RMB', E:'E', R:'R'}`" | B (data), D (HUD) |

### P0-5 `GameRoom.ts` seams (so only Track A edits `GameRoom.ts` afterwards)

Each seam moves existing logic out verbatim. `GameRoom.ts` calls it, and behavior is identical.

| Seam | New / target file (owner) | Pulled from `GameRoom.ts` | Signature |
|---|---|---|---|
| S1 Hero stats | **new** `server/src/game/heroStats.ts` (B) | `recalculatePlayerStats` `:3172-3197`, initial `moveSpeed` `:782`, level-up heal `:3183`, `:3220-3224` | `computeHeroStats(meta, state): {maxHp, attackDamage, moveSpeed}`; `computeLevelUpHp(prevMax, newMax, curHp): number` |
| S2 Death gold | `server/src/game/teamRules.ts` (B) | `applyPvpKillBounty` call site, non-PvP pile at `:8775-8778`, pile pickup at `:8830` | `resolveHeroDeathGold({victim, killer, actPhase, nowSec}): {killerGold: number; pile: null \| {gold, claimTeam, claimUntilSec, expiresAtSec}}`; `canCollectLoot(loot, player, nowSec): boolean`. `GameRoom` spawns the pile from the spec, removes loot when `expiresAtSec` has passed, and calls `canCollectLoot` before pickup. |
| S3 Mob aggro / leash / chill | **new** `server/src/game/mobAggro.ts` (E) | aggro `:6677`, drop/leash `:6710-6711`, chilled speed `:7146`, Cold Snap `:8272` **and** `inputHandler.ts:209` (`chillEnemy`) | `getAggroRadius(en)`, `getDropAggroDistance(en)`, `shouldLeash(en, homeTile, tileSize): boolean`, `getMobChillSpeedMult(en)`, `applyMobChill(en, attacker, seconds)` |
| S4 World boss spawn | **new** `server/src/game/worldBossSpawn.ts` (E) | boss enemy construction `:3320-3335` (raw `maxHp` `:3327`, `kind:'miniboss_ogre'` `:3332`) | `createWorldBossEnemyInit(bossId, deckId): {kind, maxHp, scale, worldBossId, ...}` |
| S5 Bot context | `server/src/game/botStrategy.ts` `BotStrategyContext` (C), populated by `GameRoom` | — | Add readonly fields `tileSize`, `collapse: {warningTileIds, collapsedTileIds, safeCorridorTileIds, nextStepAtSec}`, `zeppelinRing: {x, z, radius, channelingTeam: TeamId \| null}`, `pvpEnabled`. `GameRoom` fills them with real data. |

### P0-6 Client tolerance shim (so E can switch boss kind without waiting for D)

`client/src/three/EnemyModels.ts`: map `'world_boss'` + `worldBossId === 'grommak'` to the existing `miniboss_ogre` rig. Other boss IDs keep today's procedural path. One small `switch`; no visual change.

### P0-7 Tooling

- Root `package.json`: add `"typecheck": "tsc -p server/tsconfig.json --noEmit && tsc -p client/tsconfig.json --noEmit"`.
- Add `"check:deck-assets": "node tools/check-deck-assets.mjs"`, with a stub `tools/check-deck-assets.mjs` that prints "not implemented" and exits `0`. Track D owns the stub afterwards.
- Create empty track logs `docs/context/swarm/{A,B,C,D,E}.md` (untracked).

### Phase 0 acceptance

- `npm run typecheck`, `npm test` and `npm run build` are all green, with **zero edits to existing test files**.
- `git diff --stat` touches only the files named in P0-1 … P0-7.
- Boot a match in the test pair (§5.3): Act 2 still opens at 3:30, bosses still render, and no console errors appear. This proves no behavior changed.

### Frozen after Phase 0 (no track may edit; changes go through Phase 2)

`shared/balanceConfig.ts` · `shared/balance/world.ts` · `shared/balance/combat.ts` · `shared/protocol.ts` · root `package.json` · `server/tsconfig.json` · `client/tsconfig.json`

---

## 2. Parallel Implementation Tracks

### Track A — Pacing · Map · Decks · Static Sync · Endgame

**Gaps:** C-01, C-02, M-20, C-05, C-06, C-07 + Q1, M-07 + Q2, C-10 + Q3 (server side), C-13 (server side), Q15, plus the C-03 cleanup of literal tile math in A's files.

**Owned files:**
- `server/src/GameRoom.ts`
- `server/src/game/extractionSystem.ts`
- `server/src/game/MatchStateMachine.ts`
- `server/src/game/objectiveSystem.ts`
- `server/src/game/TileDeckAndPlacementSystem.ts`
- `server/src/game/MapGridAndSpineBuilder.ts`
- `server/src/game/tileGraph.ts`
- `server/src/game/territorySystem.ts`
- `server/src/TileGenerator.ts`
- `server/src/DeckSessionManager.ts`
- `server/src/narrator/NarratorDirector.ts`
- `server/src/telemetry/MatchTelemetryRecorder.ts`
- `shared/themedDecks.ts`
- `shared/telemetry.ts`
- `shared/balance/pacing.ts`
- Tests: `server/src/__tests__/{WorldArchitecture,SplitSpineMoba,MobaPhaseA,MobaPhaseB,MobaPhaseC,TacticalPacingOverhaul,PokerDeckAndEchoes,TileFeatures,MatchTelemetry}.test.ts`, `server/src/narrator/__tests__/NarratorDirector.test.ts`
- New tests: `server/src/__tests__/Wave4A_*.test.ts`
- `docs/context/swarm/A.md`

**Read-only dependencies:** all frozen files; `shared/worldBosses.ts`; `shared/tileFeatures.ts`; `shared/heroData.ts`; `server/src/game/teamRules.ts`, `heroStats.ts`, `mobAggro.ts`, `worldBossSpawn.ts`, `botStrategy.ts` (call only through their exported signatures).

**Behavioral acceptance criteria:**
- **A1 Act timers (CR §1, M-20):**
  - `pacing.ts` holds `ACT2_WARNING_SEC=250`, `ACT2_START_SEC=270`, `ACT3_TELEGRAPH_SEC=705`, `ACT3_START_SEC=720`, `ONE_MINUTE_WARNING_SEC=840`, `MATCH_HARD_CAP_SEC=900`, `MINIBOSS_SPAWN_SEC=720`.
  - `computeActPhase(269.9)=1`, `(270)=2`, `(719.9)=2`, `(720)=3`.
  - The Drawbridge warning fires 20s before unlock (DB §1).
  - Stale "2:30 Mist Lift" / "5x4 CORE SPINE" comments in owned files are corrected.
- **A2 Early Ignition (CR §1):** it fires only when `270 ≤ t ≤ 705` **and** placed tiles `≥ 17` **and** Aces claimed `≥ 3`. Act 3 then begins `CRUCIBLE_TELEGRAPH_DURATION_SEC` (15s) later.
- **A3 Zeppelin channel (CR §1):** `BASE_CHANNEL_DURATION=6.5` (contesting / steal) and `PASS_CHANNEL_DURATION=3.5` (Boarding Pass carrier). Contested progress still pauses. The 20s boarding window is unchanged.
- **A4 PvP opens in Act 2 (DB §1, §2.3; RI keeps Act 1 PvE):**
  - `pvpDamageEnabled` becomes true at `ACT2_START_SEC` (or at Early Ignition), and stays false in Act 1.
  - Banner turrets begin targeting heroes at the same moment.
  - The turret damage ramp (`24 + 2/min`) starts at `ACT2_START_SEC`, not `150s` (`territorySystem.ts`).
- **A5 Objectives (Q1):** `OBJECTIVE_TIMES=[300,450,600]` and `OBJECTIVE_TELEGRAPH_SEC=25`, so telegraphs fire at 275/425/575s. No objective exists before 270s.
- **A6 Seam bridges (Q2):** at 270s, each unbuilt wing seam (`(+1,−1)`, `(−1,+1)`) with a placed tile on **both** diagonal sides gets a Mist Bridge, while placed tiles `< 17`. One-sided seams stay draftable. The "only if neither wing is built / at most one" rule is gone.
- **A7 Deck isolation (Q3, RI):**
  - **Remove** the `getDeckCards` default to `emerald_weald`.
  - `getCardById` becomes deck-scoped: `getCardById(deckId, cardId)`.
  - **Remove** the synthesized `deckId:'emerald_weald'` card.
  - **Remove** `starterPool[0] || cards[0]`.
  - The placement sim uses the card's own biome, not `whispering_forest`.
  - On an unknown or missing deck ID: throw when `process.env.NODE_ENV !== 'production'`. Otherwise log `[DECK_FALLBACK] {roomId, requested, used}` once, set `deckFallback: true` in match telemetry, and use `emerald_weald`.
  - `rg -n "'emerald_weald'" <A-owned files>` matches only the lobby default and the logged prod fallback.
- **A8 Static tile sync (C-13, DB §3):**
  - Emit `tiles_sync` on join/reconnect and after every placement, bridge, collapse-state or feature-state change. Bump `tilesRevision` on each emit.
  - `getSnapshot` includes `tiles` / `tileFeatures` only while the A-owned constant `SNAPSHOT_INCLUDES_STATIC_TILES` (in `GameRoom.ts`) is `true`. **Ship it `true`**; Phase 2 flips it.
- **A9 Collapse Fog (Q15):**
  - `COLLAPSE_WARNING_DPS=12` and `COLLAPSE_FULL_DPS=40`. Echo safe-corridor tiles deal `0`.
  - Death cause is `'COLLAPSE_DEATH'` (not `'fog'`), carried into telemetry unchanged.
  - `NarratorDirector.classifyDeath` keeps it silent (SF §3).
- **A10 Tile math:** no `48`, `96` or `24` tile-size literals in owned map/sync files. Everything derives from `TILE_WORLD_SIZE` / `TILE_SIZE`. Check: `rg -n "\b(48|96)\b" server/src/game/MapGridAndSpineBuilder.ts server/src/TileGenerator.ts server/src/game/tileGraph.ts` has no tile-math hits.
- **A11 Call the Phase 0 seams** for the B/E behavior. Do not re-inline it.

**Non-goals / guardrails (RI):**
- Do not extend or re-enable spine gates (`SpineGateState`, `waterfall`, `boss_transition`); their removal is P2 cleanup (C-09).
- No Act 1 PvP.
- No silent deck or texture fallback.
- No 36-card deck paths, and no Sunken Empire conversion yet (Q4 is P2).
- Do not change `TILE_SIZE` (Phase 2).
- Do not touch hero speed or any hero/mob/boss numbers (B/E own those).
- No 60 Hz positional telemetry. Static features never ride the 30 Hz tick once the flag flips.
- No live Act 3 keystone draft; `(0,0)` stays the fixed Crucible.

---

### Track B — Heroes · Combat Math · Economy

**Gaps:** C-04, C-15, Q8, Q6, C-20, C-16 + Q5 (including non-PvP death drop removal), C-18 (hero side) + C-19, C-21, C-22, C-24, Q11 (data and server side).

**Owned files:**
- `shared/heroData.ts`
- `shared/skillTrees.ts`
- `shared/balance/heroes.ts`
- `shared/balance/economy.ts`
- `server/src/game/heroStats.ts`
- `server/src/game/teamRules.ts`
- `server/src/game/playerPhysics.ts`
- `server/src/game/inputHandler.ts`
- `server/src/game/heroes/{barnaby,bedpania,reginald,sneaksworth,vaelen}.ts`
- Tests: `server/src/__tests__/{BarnabyCombat,BedpaniaCombat,ReginaldCombat,SneaksworthCombat,VaelenCombat,MirellaSync,SkillTree,TurretsShopsAct1}.test.ts`
- New tests: `Wave4B_*.test.ts`
- `docs/context/swarm/B.md`

**Read-only dependencies:** frozen files (incl. `combat.ts` `CHILL_SLOW_MULT`); `shared/shopCatalog.ts`; `server/src/game/mobAggro.ts` (call `applyMobChill`, never re-implement it).

**Behavioral acceptance criteria:**
- **B1 Level growth (CR §2):**
  - `maxHp = baseHp + 18·(lvl−1) + upgrades`.
  - `attackDamage = (baseDamage + 4·(lvl−1)) × upgradeMult`.
  - `levelUpHealPct` is removed; `rg levelUpHealPct` returns 0 hits.
  - On level-up, the 30% heal is gone (`applyLevelUpHeal` becomes a no-op). Current HP still rises by the max-HP gain (+18), so missing HP stays constant. That is the shared `healBonus` path, also used by hero swap, skill nodes and HP upgrades. *(Revised after the Phase 0 verifier: CR bans the "30% instant level-up heal" specifically, and `GameRoom.ts` callers are Track A's.)*
- **B2 No tile-tied speed (C-04, RI):** room `moveSpeed = meta.moveSpeed + speedTier·0.70` (× skill `speedPct`). `rg -n "1\.15" server/src/game/heroStats.ts` returns 0 hits.
- **B3 Final L1 stats (Q8, DB §2.4):**
  - Bedpania `175/0/5.45/32@0.56s`, Reginald `215/+8%/5.10/44@0.74s`, Barnaby `165/0/5.20/29@0.50s`, Sneaksworth `162/0/5.95/31@0.44s`.
  - Heroes 1–4 keep today's helper-tuned values.
  - All 8 heroes land inside HP `150–224`, speed `5.10–6.12`, LMB DPS `55–72`. A new `Wave4B_StatBands.test.ts` asserts this.
  - Every `get*Scale` helper is re-based, so each Q/W/E/R damage at L1 is **identical** before and after (test with snapshot numbers).
- **B4 Reginald (Q6):** `goldPerHoardStack 250`, `maxHoardStacks 4`, `armorPerHoardStack 0.06`, `slowPerHoardStack 0.04`, `damagePerHoardStack 0.05`, base armor `+0.08`, the Boarding Pass counts as +1 stack, `+20%` channel speed. Compound Interest needs ≥2 stacks (500g+) and its text says so.
- **B5 Barney (CR §3):** `BARNEY_BASE_ARMOR = -0.10` in `heroes.ts`. `heroData.ts` reads the constant, and the tooltip says −10%. Keystone `garrik_B4k` is unchanged.
- **B6 Death gold (Q5, CR §2):**
  - `economy.ts` holds `PVP_GOLD_DROP_PCT 0.25`, `SHUTDOWN_STEAL_PCT 0.40`, `PVP_DROP_CLAIM_SEC 3`, `PVP_DROP_DESPAWN_SEC 20`, `PVP_KILL_BONUS_GOLD 30`, `SHUTDOWN_BONUS_GOLD 60`.
  - `resolveHeroDeathGold` returns:
    - **standard PvP kill:** killer `+30g` direct, pile = 25% (`claimTeam` = killer team, `claimUntilSec` = now+3, `expiresAtSec` = now+20);
    - **Act 2+ shutdown** (victim is the gold leader or has a bounty): killer gets 40% + `60g` direct, no pile;
    - **non-PvP death:** nothing.
  - `canCollectLoot` blocks the other team until `claimUntilSec`.
- **B7 Chill text (CR §2, Q7):**
  - Hero Chill reads `CHILL_SLOW_MULT` (no `0.72` literal in `playerPhysics.ts`).
  - All Chill text says 28%: Mirella passive (`heroData.ts:372`), Downwind, Pin Down.
  - Cold Snap text: "Enemies Chilled by Brrr-gitta are slowed 38% instead of 28%."
- **B8 Tooltips match code (CR §3):**
  - Fungalina: `+24%` kiting within 6.5m; takedown = Haste `+35%` for `3.5s`; reveal comes from the trap.
  - Brrr-gitta: shard Chill `3.8s` on mobs and `1.8s` on heroes; Pillar `3.5s`; Self-Chill described as cosmetic only.
- **B9 XP (DB §2.5):** `XP_TO_NEXT_LEVEL` Lv7→8 `713`, Lv8→9 `827`, Lv9→10 `969` (midpoint of the locked +35–50% band). `dripXpPerTile = 1`.
- **B10 Ability slots (Q11, CR §3):**
  - For Barney, Fungalina, Brrr-gitta, Reginald, Barnaby and Sneaksworth, move the second ability from `abilities.e` / `key:'E'` to `abilities.w` / `key:'W'` (`displayKey:'W'`). Hero kit handlers fire on `w`. Cooldowns live in `cooldowns.w`.
  - Skill-tree `ability:'e'` and `cdE` mods for those heroes become `'w'` / `cdW`.
  - Remove the `abilityE || abilityW` fallback (`inputHandler.ts:646`).
  - Abuelo and Bedpania are unchanged (5-slot).

**Non-goals / guardrails (RI, CR):**
- No level-up heal.
- No hero speed scaled with tile size.
- No respec.
- No potions while dead.
- No second currency.
- No multi-charge abilities.
- **No new custom slow debuffs** (don't add `en.slowed` uses; reuse Chill).
- No lone-hero damage penalty (keep Buddy Aura).
- **Do not implement** Brrr-gitta functional Self-Chill or the Fungalina takedown/brush rework (CR §3 deferred).
- Kit secondary numbers stay at live values (CR §3), except the explicit B4 and B5 changes.
- No Barnaby rename (Q10 is P2).
- No ground XP orbs; no gold piles from mob kills.

---

### Track C — Bots · Beta Auth

**Gaps:** M-03, M-04, M-05, bot adaptation to Act 2 PvP (A4) and fog (A9), C-25.

**Owned files:**
- `server/src/ai/HeroBotController.ts`
- `server/src/game/botStrategy.ts`
- `server/src/ReplayabilityPlacer.ts`
- `shared/balance/bots.ts`
- `server/src/auth.ts`
- New tests: `server/src/__tests__/Wave4C_Bots.test.ts`, `Wave4C_BetaWhitelist.test.ts`
- `docs/context/swarm/C.md`

**Read-only dependencies:** frozen files; `shared/balance/pacing.ts`; `server/src/game/extractionSystem.ts`; `tileGraph.ts`; `TileDeckAndPlacementSystem.ts` (placement validation, called as-is); `server/src/index.ts`.

**Behavioral acceptance criteria:**
- **C1 Stuck watchdog (DB §2.6):** keep a rolling `1.0s` window. If net displacement is `< 0.5m`:
  - clear the target lock;
  - inject a temporary waypoint at the current tile center, or at the nearest open neighbour's center if the current center is unwalkable;
  - release it on arrival or after 3s.
  - Unit test: a bot pinned against a wall escapes within 2.5s.
- **C2 Perimeter repulsion (DB §2.6, RI):**
  - Within `BOT_EDGE_BAND_FRAC × TILE_SIZE` of an unwalkable edge or corner, add an inward vector toward the tile center.
  - Default `BOT_EDGE_BAND_FRAC = 0.12` in `bots.ts`. *(Plan default, tunable.)*
  - **Zero map-bound or range literals** in `botStrategy.ts` / `HeroBotController.ts`: each becomes a named `bots.ts` constant, expressed as a `TILE_SIZE` fraction when it is spatial.
  - A test run at `TILE_SIZE` 48 and 64 shows the band scales.
- **C3 Act 3 discipline (DB §2.6):**
  - When `collapse.nextStepAtSec − now ≤ 10` and the bot's tile is in the next ring, or the tile is already warning, override roam/farm and path to the nearest safe-corridor or inner tile toward `(0,0)`.
  - While its team channels and the bot is inside `zeppelinRing`, clamp every move target to `radius − 1.0`.
  - Test: 0 `COLLAPSE_DEATH` and 0 bot-caused `exit_ring` interrupts in the scripted Act 3 scenario.
- **C4 PvP-era turrets (DB §2.6):** remove the `!pvpOn` turret-safety shortcut. The bot avoids enemy turret range unless the turret is busy or the bot is `> 60%` HP with an ally nearby.
- **C5 Kept behaviours:**
  - Humanization values (`280–450ms`, `±10°`, `0.9–1.4s`, `~50%` dodge).
  - Tier II/III only with a partner.
  - Retreat below `35%` HP.
  - Ice-pillar cover.
  - Drafting through the same validation as humans, with Ace bias.
- **C6 Beta whitelist (CR §4):**
  - Split on `/[,;\n]+/`. If the raw string looks JSON-like (`[`, `{` or quotes), strip stray `[]{}"'`. Trim every entry, filter empties, lowercase usernames for lookup.
  - Passwords stay case-sensitive and may contain `:`. Entries without `:` fall back to `BETA_INVITE_CODE`.
  - Tests cover `a:1;b:2`, newline lists, CRLF, `["Ann:pw","Bob:pw"]`, `'Ann:pw, bob:PW '`, empty segments, mixed-case login, and a colon inside a password.

**Non-goals / guardrails (RI):**
- No hardcoded map or camp bounds.
- No relentless PvP tunnel vision (keep `pvpEngageRange`, PvE/objective weighting).
- Don't change placement validation rules (Track A owns them).
- Don't log or echo whitelist secrets.

---

### Track D — Client HUD · Visuals · Audio

**Gaps:** C-28 + Q11 (HUD/input), C-29 + Q13, C-30 (rig plumbing; assets art-gated), C-13 (client consumer), Q3 (client side + asset checker), C-01 client literals, Q15 (overlay text), Q5 (pile visuals).

**Owned files:**
- `client/src/main.ts`
- `client/index.html`
- `client/src/styles/design-system.css`
- `client/src/entities/DungeonEntities.ts`
- `client/src/three/EnemyModels.ts`
- `client/src/three/AssetManager.ts`
- `client/src/art/GroundSurfaces.ts`
- `client/src/scene/DungeonScene.ts`
- `client/src/ui/DeathOverlay.ts`
- `client/src/ui/NarratorToast.ts`
- `client/src/audio/VoiceSystem.ts`
- `client/src/audio/SpeechArbiter.ts`
- `tools/check-deck-assets.mjs`
- All existing client tests (`client/src/audio/__tests__/*`, `client/src/three/__tests__/*`)
- New tests: `client/src/**/__tests__/Wave4D_*.test.ts`
- `docs/context/swarm/D.md`

**Read-only dependencies:** frozen files; `shared/balance/pacing.ts`; `shared/heroData.ts`; `shared/worldBosses.ts`; `shared/themedDecks.ts`; every other `client/src/**` file not listed above (read-only for this wave).

**Behavioral acceptance criteria:**
- **D1 One 5-slot action bar (CR §3, Q11):**
  - `renderMobaSkillbar` always renders 5 sockets in order `LMB · Q · W · E · R`, for every hero.
  - A socket with no ability is a dimmed, empty socket (no keycap glow, no cooldown).
  - Keycap labels come from the slot table `{LMB:'LMB', Q:'Q', W:'RMB', E:'E', R:'R'}`; no hardcoded "RMB / E / Shift" strings.
  - Slots map by `displayKey`. It must work with **both** hero data shapes: before B merges (`abilities.e` with `displayKey:'W'`) and after (`abilities.w`).
  - The lobby kit grid uses the same 5-socket order.
- **D2 Input (Q11):** `abilityW` = RMB / Shift / gamepad RB; `abilityE` = E / Space; physical `W` = movement. The HUD hint text matches.
- **D3 No runtime TTS (CR §4, RI, Q13):**
  - `rg -n "speechSynthesis|SpeechSynthesisUtterance" client/src` returns 0 hits.
  - Hero callouts render as subtitle text (existing narrator subtitle style) plus existing per-hero SFX, routed through the Spoken-Audio Arbiter at `LOW`.
  - Arbiter tiers, the 80ms fade-cut and ducking `0.62` are unchanged.
- **D4 Act clock (C-01):** HUD countdowns read `ACT2_START_SEC` / `ACT3_START_SEC` from `shared/balance/pacing.ts`. `rg -n "\b(210|630)\b" client/src/main.ts` has no timer hits.
- **D5 Static tile sync (C-13):**
  - The client caches `tiles` / `tileFeatures` from `tiles_sync`, keyed by `revision`, and uses `snapshot.tiles` when present.
  - The rendered map is identical with the server flag on or off.
  - No per-frame tile rebuild when the revision is unchanged.
- **D6 Boss rigs (C-30, RI):**
  - `'world_boss'` renders by `worldBossId` through a data table: `grommak` → `miniboss_ogre` rig; `balgorath` / `skald_vyr` → `/models/enemies/boss_<id>.glb` **when present**.
  - Otherwise the current procedural silhouette stays as a **placeholder**, with one `console.warn('[ASSET_MISSING] boss_<id>.glb')` per session. It is not final art.
- **D7 Deck tint (Q3):**
  - The white `(1,1,1)` no-deck tint is removed.
  - An unknown deck ID throws in dev; in prod it logs `console.error('[DECK_FALLBACK]')` once and uses the Emerald palette.
  - `tools/check-deck-assets.mjs` lists missing `(deck, biome)` texture sets. It exits `0` by default and `1` with `--strict`.
- **D8 Death overlay (Q15):** `'COLLAPSE_DEATH'` shows "Swallowed by the Collapse" with a fog tip. The overlay keeps its slide/scale entrance, desaturation and Cinzel ring (SF §2).
- **D9 Gold pile (Q5):** during `claimUntilSec` the pile shows a killer-team ring (Crimson `#D93829` / Cobalt `#2B7CE9`), then turns neutral gold. It disappears at `expiresAtSec`.
- **D10 No visual regressions:** overhead HP bars (notches, colours, chip), 1.2s spawn portals, 0.9s dying, LEASHING badge and 0.15s crossfades are unchanged (SF §1–§2).

**Non-goals / guardrails (RI, SF):**
- No opacity fade-ins on any modal.
- No cel-shaded outlines.
- No new code-sculpted enemy as final art (placeholders must log `[ASSET_MISSING]`).
- No runtime or streaming TTS.
- No flat dark-SaaS restyle.
- No gameplay math on the client.
- Don't touch `TilePlacementOverlay.ts` (rotate key C-08 is P2), portrait frames (C-27), palette sweep (C-35), lobby layout (C-34) or per-deck texture art (Phase 3).

---

### Track E — PvE Mobs · World Bosses

**Gaps:** M-01, M-02, C-12, C-18 (mob side) + Q7, C-23, C-10 (boss fallback part).

**Owned files:**
- `shared/worldBosses.ts`
- `shared/balance/pve.ts`
- `server/src/game/mobAggro.ts`
- `server/src/game/worldBossSpawn.ts`
- `server/src/game/enemyPackAI.ts`
- `server/src/game/worldEchoSystem.ts`
- Tests: `server/src/__tests__/{WorldBosses,DuoPveTiers,CombatAmbientBalance}.test.ts`
- New tests: `Wave4E_*.test.ts`
- `docs/context/swarm/E.md`

**Read-only dependencies:** frozen files (incl. `combat.ts`); `shared/themedDecks.ts`; `shared/balance/pacing.ts`; `server/src/game/tileGraph.ts`.

**Behavioral acceptance criteria:**
- **E1 Boss HP (DB §2.2, M-01):**
  - `WORLD_BOSS_HP_MULT = 3.75` (inside the locked 3.5–4× band), giving Grommak `13,500`, Balgorath `13,125`, Skald-Vyr `13,313`.
  - Applied once in `createWorldBossEnemyInit`. Test: no double-application.
- **E2 Spawner HP (DB §2.3, M-02):** `TILE_TIERS.spawnerHp` is `578 / 1,073 / 1,815` (−17.5%, midpoint of the locked −15–20%).
- **E3 Boss identity (C-12):**
  - All world bosses spawn as `kind:'world_boss'` with their `worldBossId`.
  - `rg "'miniboss_ogre'" server/src/game/worldBossSpawn.ts` returns 0 hits.
  - Boss mechanics still trigger. Existing `WorldBosses.test.ts` passes; update it if it asserts `miniboss_ogre`.
- **E4 Mob Chill (CR §2, Q7):**
  - Chilled mob speed `× CHILL_SLOW_MULT` (0.72).
  - Cold Snap `COLD_SNAP_CHILL_MULT = 0.62`, mobs only.
  - `MOB_CHILL_MULT_LEGACY` is deleted.
  - Every mob-chill path goes through `applyMobChill` / `getMobChillSpeedMult`; `rg -n "0\.65|0\.55" server/src/game/mobAggro.ts` returns 0 hits.
- **E5 Leash (DB §2.3, RI):**
  - A non-patrol mob enters `LEASHING` the moment its next position would leave its **home tile footprint** (`TILE_SIZE` square, inset by `LEASH_TILE_INSET_FRAC × TILE_SIZE`, default `0.05`).
  - While `LEASHING` it is immune and regenerates, and it walks back.
  - Test: across a 10-minute scripted pull at `TILE_SIZE` 48 and 64, no mob ends a tick outside its home tile unless it is LEASHING.
  - Aggro radii stay fixed named constants in `pve.ts` and do **not** scale with tile size, so bigger tiles widen safe lanes (DB §2.1).
- **E6 Boss fallback (Q3):** `getWorldBossForDeck(unknown)` throws in dev and logs `[DECK_FALLBACK]` in prod. It never returns Grommak silently.
- **E7 Kept behaviours:**
  - Spawner wake `20m`, waves `1/2/3` + the 50% bonus wave, `70%` ward DR within `12m`.
  - Heavy strikes and interrupt vulnerability; threat steal `×1.25`, Barney `1.6×`; Buddy Aura `−15%` within `14m`.
  - All 12 World Echoes.

**Non-goals / guardrails (RI):**
- No infinite spawner reinforcements.
- No ground XP orbs or mob gold piles.
- No boss melts: TTK must not drop below 30s.
- No lone-hero penalty.
- No hardcoded camp bounds.
- No silent spawn pop-in or instant despawn.
- No single-boss finale.
- Don't add Brinemantle yet (Q4 is P2).
- No adjacency turret bonus.

---

## 3. Phase 2 — Integration & Flips (sequential, one worker)

**Merge order:** `wave4/phase0` → E → B → C → A → D. Any order is safe for the code. This order surfaces server fallout first.

**Separate commits, in this order:**

1. **Fallout commit:** apply every `CONTRACT_REQUEST` and `TEST_FALLOUT` from `docs/context/swarm/*.md`. The integrator owns all files now.
2. **Flip static sync:** `SNAPSHOT_INCLUDES_STATIC_TILES = false`. Verify the snapshot size drop (§5.3, check V-A8).
3. **Flip tile size (C-03):** `shared/balance/world.ts` `TILE_SIZE = 64`.
   - Re-run everything.
   - Hero speed must **not** change.
   - Leash, bot edge bands and tile visuals must scale.
   - Camera and minimap framing must stay readable.
4. **Patch ID (C-14):** `BALANCE_PATCH_ID = '0.6.1-crucible-15m-wave4'`.
5. **Cleanup commit (structural only):** delete the `@deprecated` re-exports in `extractionSystem.ts` / `objectiveSystem.ts`, plus any `*_LEGACY` constants left behind.

**Phase 2 acceptance:** the full §5 matrix is green, the browser checks pass at `TILE_SIZE = 64`, and one complete bot-filled match runs to extraction or timeout with no console or server errors.

---

## 4. File Ownership Ledger

| File | Owner |
|---|---|
| `shared/balanceConfig.ts`, `shared/balance/world.ts`, `shared/balance/combat.ts`, `shared/protocol.ts`, `package.json`, `server/tsconfig.json`, `client/tsconfig.json` | **Frozen** (Phase 0 → Phase 2) |
| `server/src/GameRoom.ts`, `server/src/game/{extractionSystem,MatchStateMachine,objectiveSystem,TileDeckAndPlacementSystem,MapGridAndSpineBuilder,tileGraph,territorySystem}.ts`, `server/src/TileGenerator.ts`, `server/src/DeckSessionManager.ts`, `server/src/narrator/NarratorDirector.ts`, `server/src/telemetry/MatchTelemetryRecorder.ts`, `shared/themedDecks.ts`, `shared/telemetry.ts`, `shared/balance/pacing.ts` | **A** |
| `shared/heroData.ts`, `shared/skillTrees.ts`, `shared/balance/heroes.ts`, `shared/balance/economy.ts`, `server/src/game/{heroStats,teamRules,playerPhysics,inputHandler}.ts`, `server/src/game/heroes/*.ts` | **B** |
| `server/src/ai/HeroBotController.ts`, `server/src/game/botStrategy.ts`, `server/src/ReplayabilityPlacer.ts`, `shared/balance/bots.ts`, `server/src/auth.ts` | **C** |
| `client/src/main.ts`, `client/index.html`, `client/src/styles/design-system.css`, `client/src/entities/DungeonEntities.ts`, `client/src/three/{EnemyModels,AssetManager}.ts`, `client/src/art/GroundSurfaces.ts`, `client/src/scene/DungeonScene.ts`, `client/src/ui/{DeathOverlay,NarratorToast}.ts`, `client/src/audio/{VoiceSystem,SpeechArbiter}.ts`, `tools/check-deck-assets.mjs` | **D** |
| `shared/worldBosses.ts`, `shared/balance/pve.ts`, `server/src/game/{mobAggro,worldBossSpawn,enemyPackAI,worldEchoSystem}.ts` | **E** |
| **Tests**: A: `WorldArchitecture`, `SplitSpineMoba`, `MobaPhaseA/B/C`, `TacticalPacingOverhaul`, `PokerDeckAndEchoes`, `TileFeatures`, `MatchTelemetry`, `narrator/__tests__/NarratorDirector` · B: `BarnabyCombat`, `BedpaniaCombat`, `ReginaldCombat`, `SneaksworthCombat`, `VaelenCombat`, `MirellaSync`, `SkillTree`, `TurretsShopsAct1` · E: `WorldBosses`, `DuoPveTiers`, `CombatAmbientBalance` · D: all `client/src/**/__tests__` · C: new only | per row |
| Everything else (e.g. `server/src/index.ts`, `shared/tileFeatures.ts`, `shared/shopCatalog.ts`, `shared/narratorTypes.ts`, `scripts/*`, other `client/src/**`) | **Unowned: read-only for all tracks this wave** |

No file appears under two owners.

---

## 5. Verification Matrix

### 5.1 Commands (run from the repo root)

| Check | Command | When | Required result |
|---|---|---|---|
| Typecheck | `npm run typecheck` (added in P0-7). Before Phase 0 lands: `npx tsc -p server/tsconfig.json --noEmit && npx tsc -p client/tsconfig.json --noEmit` | Every commit | exit 0 (verified green on `e44d928` today) |
| Server tests | `npm run test:server` | Every track before handoff | all pass |
| Client tests | `npm run test:client` | D, Phase 0, Phase 2 | all pass |
| One test | `cd server && npx tsx src/__tests__/<Name>.test.ts` (client: `npx tsx client/src/<path>/__tests__/<Name>.test.ts` from the root) | While iterating | pass |
| Full build (Render gate) | `npm run build` | Before every merge | exit 0 |
| Deck assets | `npm run check:deck-assets` (report) / `node tools/check-deck-assets.mjs --strict` | D, Phase 2 | report lists gaps; strict is **not** a merge gate until Phase 3 art lands |
| Ownership guard | `git diff --name-only wave4/phase0...HEAD` | Before each track hands off | every path is in that track's Owned Files (or its `docs/context/swarm/<T>.md`) |

### 5.2 Grep guards (each must return no hits unless noted)

| Track | Guard |
|---|---|
| A | `rg -n "\b(48\|96)\b" server/src/game/MapGridAndSpineBuilder.ts server/src/TileGenerator.ts server/src/game/tileGraph.ts` (no tile-math hits) · `rg -n "'emerald_weald'" shared/themedDecks.ts server/src/TileGenerator.ts server/src/game/MapGridAndSpineBuilder.ts server/src/GameRoom.ts` (only the lobby default and the logged prod fallback remain) |
| B | `rg -n "levelUpHealPct" shared server/src` · `rg -n "1\.15" server/src/game/heroStats.ts` · `rg -n "35%" shared/heroData.ts shared/skillTrees.ts` (Chill text only; Haste +35% is allowed) |
| C | `rg -n "[0-9]+\.?[0-9]*" server/src/game/botStrategy.ts` reviewed by hand: every spatial or timing number is a named `bots.ts` constant (spatial ones as `TILE_SIZE` fractions) |
| D | `rg -n "speechSynthesis\|SpeechSynthesisUtterance" client/src` · `rg -n "\b(210\|630)\b" client/src/main.ts` · `rg -n "opacity: 0" client/src/styles/design-system.css` (new modal keyframes only; existing `shopPanelIn` is P2 C-32) |
| E | `rg -n "0\.65\|0\.55" server/src/game/mobAggro.ts` · `rg -n "'miniboss_ogre'" server/src/game/worldBossSpawn.ts` |

### 5.3 Browser verification (before each merge that changes runtime behavior)

**Setup** (from the project's live-test recipe):
- Use the **test pair** from `.claude/launch.json`: `procedura-server-test` (port **3101**, no watch, so restart it after every server edit) and `procedura-client-test` (port **5174**).
- **Never stop the user's own server on 3001.**
- Confirm the page URL is `:5174`.
- Enter a match fast with `__procedura.socket.emit('dev_fast_forward', {})` (a few times, 1.5s apart). Force events with `{trigger:'objective'|'act3'}` and `socket.emit('director_trigger', {kind:'zeppelin'|'miniboss'})`.
- Read state from `window.__procedura.latestSnapshot`.
- FPS can't be measured in the pane (rAF is throttled to ~2 fps); use `renderer.info` and timed `renderer.render` loops for render cost.

| ID | Track | Check | Pass condition |
|---|---|---|---|
| V-0 | Phase 0 | Boot a match, play to Act 2 | Behavior identical to `main`; console clean |
| V-A1 | A | Watch the match clock | Drawbridge warning at 4:10, drop at 4:30; boss telegraph at 11:45, boss at 12:00 |
| V-A4 | A | Damage an enemy hero at 4:31 vs 4:29 (bot opponent) | Damage lands only after 4:30; enemy turret fires on heroes after 4:30 |
| V-A5 | A | Fast-forward through Act 2 | Objective telegraphs at 4:35 / 7:05 / 9:35 |
| V-A8 | A/Phase 2 | Network panel, `world_snapshot` size before and after the flag flip | Snapshot shrinks; `tiles_sync` appears on join and on each placement; the map renders identically |
| V-A9 | A | Stand in collapsed fog | ~40 HP/s; death overlay reads "Swallowed by the Collapse"; no narrator line |
| V-B1 | B | Level a hero 1→2 (`__procedura`) | Max HP +18, damage +4, current HP not healed |
| V-B3 | B | Pick Sneaksworth, then Reginald, and read `latestSnapshot` | HP / speed match the Q8 table exactly (e.g. Sneaksworth `162` / `5.95`); no hero's room speed carries the old ×1.15 |
| V-B6 | B+D | PvP kill in Act 2 | Pile shows a killer-team ring for 3s, then neutral; gone after 20s; enemy can't grab it during the ring |
| V-B10 | B+D | Barney: right-click | Second ability fires; E socket dimmed; keycap reads RMB |
| V-C3 | C | 4-bot match via `act3` trigger | Bots leave tiles before collapse; a channeling team's bots stay in the ring |
| V-D1 | D | Abuelo, then Fungalina | Both show 5 sockets; Fungalina's E is empty and dimmed |
| V-D3 | D | Trigger hero callouts | Subtitle and SFX only; no browser voice; `speechSynthesis.speaking` is never true |
| V-D6 | D+E | `director_trigger` miniboss on each deck | Grommak uses the rig; Balgorath / Skald-Vyr placeholders log `[ASSET_MISSING]` once |
| V-E4 | E | Brrr-gitta chills a mob pack | Mob speed drops ~28% (≈38% with Cold Snap) |
| V-E5 | E | Pull a camp toward a tile edge | The mob leashes at the border and walks back with the LEASHING badge |
| V-P2 | Phase 2 | Full bot match at `TILE_SIZE 64` | Runs to extraction or timeout; no errors; hero speed unchanged vs pre-flip |

### 5.4 Post-deploy telemetry checks (not merge gates; read `/api/telemetry/matches`)

- Reginald holds ≥1 Hoard stack for `≤ 30%` of match time (Q6).
- World boss TTK `30–45s` (DB §2.2); adjust `WORLD_BOSS_HP_MULT` within 3.5–4.0 only.
- `combatTicksPct` `55–70%`; Act 2 dead air `< 25%`; objective contest rate `65–85%` (DB §1).
- Match end `≥ 80%` extraction; `deckFallback` never `true`.

---

## 6. Deferred (P2 or art-gated, not in this swarm)

- **P2 gaps:** C-08 (rotate key), C-09 (spine cleanup), C-11, C-17 (miniboss gold piles), C-26, C-27, C-31, C-32, C-33, C-34, C-35, C-36, C-37, M-06, M-08 … M-19, M-21.
- **P2 answers:** Q4 (Sunken Empire conversion + Brinemantle), Q9 (Intern / Auditor), Q10 (Barnaby rename), Q12 (icons), Q14 (telemetry trim).
- **Phase 3 art:** 16 per-deck biome texture sets (then wire `check:deck-assets --strict` into `npm run build`), Balgorath / Skald-Vyr / Brinemantle `.glb`, Intern / Auditor `.glb`, painted portraits for heroes 6–8.

**One flagged deviation:** Q3 says a missing texture set is a build error. That check stays **report-only** until the art exists; otherwise `npm run build` (the Render deploy gate) would fail today. It turns strict in Phase 3.
