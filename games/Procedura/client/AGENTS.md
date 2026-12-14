# Client Navigation & Anchor Map (`client/`)

> Jump directly to line ranges with `read_file(StartLine, EndLine)` instead of scanning multi-thousand-line files.

## `client/src/main.ts` (3,052 lines)

| Lines | Section / Responsibility | Key Methods |
|---|---|---|
| `1–396` | Imports, DOM element bindings, `ProceduraClient` state fields, constructor & boot | — |
| `397–446` | Room URL sync & local player / phase helper predicates | `extractRoomCodeFromUrl`, `getLocalPlayer`, `isPlacementOverlayActive`, `isCombatPhaseActive` |
| `447–878` | Hero roster cards, comedy micro-FX, lobby tooltips & hero spotlight | `initClassCards`, `renderHeroSpotlight`, `syncClassCardStates` |
| `879–1321` | DOM UI events, keyboard/mouse input bindings, 30 Hz input polling | `bindUIEvents`, `toggleSkillTree`, `bindInputEvents`, `triggerAbilityKey`, `pollAndSendInput` |
| `1322–1479` | Socket.IO event handlers (`world_snapshot`, `tiles_sync`, narrator, shop, skill, telemetry) | `bindSocketEvents`, `refreshLobbyTelemetryBadge` |
| `1480–1660` | Combat audio event dispatch & snapshot audio diffing | `handleAudioEvent`, `processSnapshotAudio` |
| `1661–2651` | Top-level UI render router, Vault tab, countdown, lobby, in-game HUD & MOBA skillbar | `renderUI`, `renderVaultUI`, `renderLobbyUI`, `renderInGameHUD`, `renderMobaSkillbar` |
| `2652–3052` | Fountain/tile shops, event cards dock, final scoreboard & `requestAnimationFrame` loop | `openShop`, `updateShopUi`, `renderEventCardsDock`, `renderFinalScoreboard`, `animate` |

## `client/src/entities/DungeonEntities.ts` (4,431 lines)

| Lines | Class / Responsibility |
|---|---|
| `240–369` | `SpawnerMesh` — tile spawner visuals, health bar, destroy animation |
| `370–1258` | `EnemyMesh` — enemy/world-boss silhouettes, GLB rig sync, variant tint, death anim |
| `1259–2074` | `ProjectileMesh` — hero/enemy/turret projectiles & trail VFX |
| `2075–3008` | `GroundTelegraphMesh` — circle/rect/cone ground warnings & hazard visuals |
| `3009–3045` | `LocalAimTelegraphMesh` — local hero aim preview wrapper (uses `HeroAimPreview.ts`) |
| `3046–3333` | `LootMesh` (`lootClaim.ts` pure helpers), `ResourceNodeMesh`, `ShrineHazardMesh` |
| `3334–3868` | `FrontierGhostMesh`, `HoveredTilePreviewMesh` — overhead tile placement ghosts/previews |
| `3869–4431` | `TeamBannerMesh` (banner + ballista turret), `ObjectiveMesh`, `BoardingPassPickupMesh` |

## `client/src/scene/DungeonScene.ts` (2,395 lines)

| Lines | Section / Responsibility |
|---|---|
| `185–285` | `PhaseTransitionController` — camera/lighting/atmosphere cues on Act transitions |
| `635–996` | `DungeonScene` fields, renderer/camera/lights/fog setup & event listeners |
| `997–1253` | Placement camera/pan, frontier slot raycasting, deck atmosphere & weather, aim ray |
| `1254–2233` | `syncSnapshot` — full 3D world reconciliation (tiles, entities, FoW, telegraphs, VFX) |
| `2234–2395` | `spawnLevelUpBurst`, phase transition accessors, `render()`, `dispose()` |

## `client/src/styles/design-system.css` (5,973 lines)

| Lines | Section |
|---|---|
| `1–241` | `:root` design tokens ("Gilded Obsidian & Arcane Parchment"), 3D viewport, floating combat text & damage vignette |
| `242–1373` | Shared typography/buttons, overlay backdrops (lobby, deck vote, countdown, scoreboard), hero comedy micro-FX |
| `1374–2505` | Lobby hero details stage (`62%/38%` split) & pre-match Choose Your World deck showcase |
| `2506–3718` | Overhead tile placement HUD, 4-corner combat HUD, Gilded Top Command Bar & minimap dock |
| `3719–4806` | Shop panel (`ShopPanel.ts`), bottom vitals/skillbar/cards, 5-to-1 countdown & scoreboard |
| `4807–5973` | 2v2 MOBA lobby/HUD chrome, Skill Tree panel (`SkillTreePanel.ts`), Death overlay (`DeathOverlay.ts`), World Boss Intel card |

## Conventions & Commands

- **VFX & GPU Hygiene:** Ban flat solid circles/wedges; dispose every custom geometry/material/texture in `.dispose()`.
- **CSS Tokens:** Reuse `:root` custom properties (`design-system.css:7-75`); never leave active modals at `opacity: 0`.
- **Client tests:** `npm run test:client` (runs `client/src/**/__tests__/*.test.ts` via `tsx`).
- **Typecheck / Build:** `npm run typecheck` · `npm run build:client`.
