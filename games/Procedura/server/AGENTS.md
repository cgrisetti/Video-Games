# Server Navigation & Anchor Map (`server/`)

> Jump directly to line ranges with `read_file(StartLine, EndLine)` instead of grepping `GameRoom.ts` repeatedly.

## `server/src/GameRoom.ts` (10,875 lines)

| Lines | Section / Responsibility | Key Methods |
|---|---|---|
| `1–327` | Imports (shared protocol/balance, `game/*` subsystems, narrator, telemetry) | — |
| `328–564` | Internal state interfaces (`InternalPlayer`, `InternalSpawner`, `InternalEnemy`, `InternalProjectile`, `InternalTelegraph`, `PendingBlast`, `InternalTileFeature`) & constants | — |
| `565–953` | `GameRoom` fields, lifecycle setup, world reset, 30 Hz loop bootstrap | `initFountainTile`, `startLoop`, `destroy` |
| `954–1318` | Player/bot join, leave, lobby state, ready/team rebalance | `addPlayer`, `addBot`, `removePlayer`, `resetToLobby`, `handleLobbyUpdate`, `checkLobbyReadyTransition` |
| `1319–1407` | Phase 1: Pre-match deck voting + dev fast-forward | `startDeckVotePhase`, `handleCastDeckVote`, `handleDevFastForward` |
| `1408–1825` | Phase 2: 60s opening draft (side-locked picks + AI 5th card) | `startOpeningDraft`, `handleOpeningDraftSelect`/`Rotate`/`Place`, `autoPlaceCurrentOpeningTurn`, `executeAiFifthCardPlacement` |
| `1826–2068` | Phase 3: Countdown → match launch & active world boss sync | `enterFiveSecondCountdown`, `launchMatch`, `syncActiveBossForDeck` |
| `2069–2775` | Interactive tile features (braziers, alchemy vats, stalls, toppling statues, steam vents, boss ice pillars, Glowcap Brush concealment) | `damageFeature`, `toppleStatue`, `updateTileFeatures`, `crackBossIronhide`, `spawnBossIcePillar`, `updateBrushConcealment` |
| `2776–3968` | Player input, abilities, chests, in-game tile placement, skill tree unlocks, upgrades & shops | `handleInput`, `handleAbilityTrigger`, `handleOpenChest`, `handlePlaceTile`, `handleUnlockSkillNode`, `handleBuyUpgrade`, `handleBuyShopItem` |
| `3969–6592` | Main 30 Hz simulation loop: act transitions, resources/shrines, telegraphs, player lifecycle, combat context | `update`, `updateResourcesAndShrines`, `updateTilePhaseDynamics`, `updateGroundTelegraphs`, `updatePlayerLifecycle`, `createCombatContext` |
| `6593–7069` | Bot AI tick & spawner wave / portal-arrival logic | `updateBotAI`, `updateSpawners`, `beginPortalArrival` |
| `7070–8563` | Enemy AI/boss combat tick & projectile simulation / AoE detonation | `updateEnemies`, `fireEnemyProjectile`, `updateProjectiles`, `detonateProjectileAoE` |
| `8564–9862` | Damage resolution (enemy, spawner, player), skill tree ticks, loot pickup | `damageEnemy`, `damageSpawner`, `tickSkillTree`, `damagePlayer`, `updateLootCollection` |
| `9863–10507` | Tile walkability, superlatives, territory/turrets, frontier patrols, objectives & world boss/miniboss | `computeOpenExits`, `computeSuperlatives`, `updateTerritoryAndTurrets`, `updateObjectivesAndMiniboss`, `damageActiveObjective` |
| `10508–10875` | Snapshot serialization, tiles revision/signature, FoW sync, wire broadcast | `buildMatchState`, `getSnapshot`, `ensureFowSynced`, `buildTilesSyncPayload`, `broadcastSnapshot` |

## Extracted Subsystems (`server/src/`)

- `server/src/index.ts` — Express + Socket.IO server entrypoint, `/api/health`, room registry, static client serving.
- `server/src/auth.ts` — Optional beta whitelist/invite-code auth (`disabled` by default when env vars unset).
- `server/src/DeckSessionManager.ts`, `EventCardDeck.ts`, `TileGenerator.ts`, `ReplayabilityPlacer.ts` — Deck shoe, event cards, tile geometry, replayability placement.
- `server/src/game/` — Focused pure/stateful modules extracted from `GameRoom.ts`:
  - `snapshotBuilder.ts` — Pure snapshot/match-state/superlative serialization & `tiles_sync` signature hashing.
  - `MatchStateMachine.ts`, `MapGridAndSpineBuilder.ts`, `TileDeckAndPlacementSystem.ts`, `tileGraph.ts` — Act timers, 19-tile diamond spine, placement rules, BFS paths.
  - `FogOfWarSystem.ts` — Per-team vision, LoS blockers, FoW snapshot & tile filtering.
  - `inputHandler.ts`, `playerPhysics.ts`, `heroStats.ts`, `heroes/{vaelen,bedpania,sneaksworth,barnaby,reginald}.ts` — Ability dispatch, movement, hero passives/stats.
  - `enemyPackAI.ts`, `mobAggro.ts`, `botStrategy.ts` — Enemy roles/affixes/surround, leash/aggro, bot strategy.
  - `teamRules.ts`, `territorySystem.ts`, `objectiveSystem.ts`, `extractionSystem.ts`, `worldBossSpawn.ts`, `worldEchoSystem.ts` — PvP rules, banners/turrets, world bosses, Act 3 collapse & Zeppelin extraction, Ace echoes.
- `server/src/ai/HeroBotController.ts` — Humanized bot movement/steering.
- `server/src/narrator/NarratorDirector.ts` — Match event narrator cue selection & cooldowns.
- `server/src/telemetry/MatchTelemetryRecorder.ts` — Match telemetry aggregation & report output.

## Commands

- Server tests: `npm run test:server` (runs `server/src/**/__tests__/*.test.ts` via `tsx`).
- Typecheck: `npm run typecheck`.
- Headless sims: `npx tsx server/src/__sim/pacing.sim.ts <seed> [heroClass]` · `npx tsx server/src/__sim/wave6Telemetry.sim.ts [seedsPerDeck=2]`.
