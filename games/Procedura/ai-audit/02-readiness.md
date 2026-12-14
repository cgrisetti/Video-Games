# Phase 2 — Codebase AI-Readiness Scan

- **Repo:** `/Users/claygrisetti/Projects/Video-Games/games/Procedura`
- **Audit Date:** `2026-12-01`
- **Window:** Last 30 days (`2026-11-01` to `2026-12-01` — encompasses all **115** commits in repo history, from `81880b4` on `2026-11-21` to `5fbd90c` on `2026-12-01`)
- **Mode:** Read-only local verification (no installs, no commits, no network calls)

## Summary Scorecard

| # | Dimension | Rating | Headline Finding |
|---|---|---|---|
| 1 | One-command build, test, lint, and typecheck | **partial** | `typecheck`, `test`, `build`, and `check:deck-assets:strict` all exist and pass locally; **no linter/formatter** exists, `scripts/` is excluded from `typecheck`, and there is **no root `README.md` / `AGENTS.md` / `CLAUDE.md`**. |
| 2 | Turnkey environment | **partial** | Server boots with zero required env vars (`auth` defaults to `disabled`), `.claude/launch.json` provides isolated dev/test server pairs, and headless bot sims exist; **no `.env.example`**, no single-command full-stack dev script, and sim scripts aren't wired into `package.json`. |
| 3 | Fast deterministic checks (hooks / pre-commit / CI) | **fail** | **Zero** active git hooks (`.git/hooks/*.sample` only), **zero** Claude harness hooks (`.claude/settings.json` has `worktree.baseRef` only), **no `.github/workflows/`**, and `render.yaml` deploy build omits `npm run test`. |
| 4 | Typing, naming, and docstrings in hottest directories | **partial** | Strict TS across all workspaces with **0** explicit `any` and **0** `@ts-ignore`/`@ts-expect-error` across production code; however, JSDoc coverage on exports is uneven (**10.5%–48.9%**), file casing is mixed, and `client/src` has 35 `as unknown as` casts. |
| 5 | Docs are current | **partial** | Rich `docs/context/` suite with 150/157 valid file refs, but concrete drift: docs claim `docs/` is untracked (all 10 files are git-tracked), Wave 4 docs lag Wave 5–7 & rigged bosses, 7 missing refs (incl. `CONFLICTS_FOR_REVIEW.md`, `bedpania.svg`, `docs/context/swarm/{A..E}.md`), and `DESIGN_BIBLE.md` misstates Render's build gate. |
| 6 | Tests protect behavior | **partial** | **74 test files** (26,433 LOC) all pass with **0** skipped/un-failable/deleted tests and strong server coverage (`server/src/game` 2.09 file / 1.41 LOC ratio); sharp client/shared drop-off (`client/src/entities` 0 tests, `client/src/ui` 0.05 LOC ratio, `shared` 0 co-located tests). |
| 7 | Tickets/specs | **partial** | Plans live in-repo (`docs/context/`) with gap IDs, ownership ledgers, and verification matrices, but **no issue/PR/spec template**, **no Given/When/Then format**, and plan tracking stopped after Wave 4 despite Waves 5–7 landing. |

**Totals:** `0 pass` · `6 partial` · `1 fail`

---

## 1. One-Command Build, Test, Lint, and Typecheck — `partial`

### Discoverability
- **Missing root entrypoints:** No `README.md`, `AGENTS.md`, or `CLAUDE.md` exists at the repository root.
- **Where commands are defined/documented:**
  - Root `package.json:10-25` defines `dev:server`, `dev:client`, `build:server`, `build:client`, `build`, `typecheck`, `test:server`, `test:client`, `test`, `start`, `compress-models`, `gen:narrator`, `check:deck-assets`, `check:deck-assets:strict`.
  - `docs/context/SWARM_EXECUTION_PLAN.md:477-488` documents the verification CLI matrix (and `.claude/agents/spec-verifier.md:16` points verifiers there).
- **Missing linter/formatter:** Zero `lint` or `format` scripts in `package.json`, `client/package.json`, or `server/package.json`; no ESLint, Biome, or Prettier config files exist anywhere in the repo.
- **Partial typecheck scope:** `package.json:16` runs `tsc -p server/tsconfig.json --noEmit && tsc -p client/tsconfig.json --noEmit`, omitting `scripts/tsconfig.json` (verified manually below).

### Local Verification Results (Read-Only, No Installs)

| Command | Exit | Duration | Output Summary |
|---|---:|---:|---|
| `npm run typecheck` | `0` | `3.51s` | Clean pass (`server/tsconfig.json` + `client/tsconfig.json`) |
| `npx tsc -p scripts/tsconfig.json --noEmit` | `0` | `<1s` | Clean pass (not wired into `npm run typecheck`) |
| `npm run check:deck-assets:strict` | `0` | `0.27s` | `[check-deck-assets] all 16 (deck, biome) texture sets present` |
| `npm run build` | `0` | `6.57s` | Runs `check-deck-assets --strict`, `server` `tsc`, `client` `tsc --noEmit && vite build` (143 modules in `1.44s`; Vite warns chunks > 500 kB: `three` 613 kB, `index` 1,363 kB) |
| `npm run test` | `0` | `33.29s` | All **74** test files pass (48 server + 26 client) |

`git status --short` after all runs remained clean (build outputs write only to gitignored `server/dist/` and `client/dist/`).

---

## 2. Turnkey Environment — `partial`

### What Works Without Human Intervention
- **Zero-secret local server boot:** `server/src/index.ts:34-36` defaults `PORT` to `3001`, and `loadBetaAuthConfig()` (`server/src/auth.ts:58-114`) defaults to `mode: 'disabled'` when `BETA_WHITELIST` and `BETA_INVITE_CODE` are unset. `/api/health` (`server/src/index.ts:93-108`) exposes server readiness and room snapshot.
- **Isolated dev & test server launch configs:** `.claude/launch.json:1-51` defines 4 launch profiles — `procedura-client` (`:5173`), `procedura-server` (`:3001`), plus isolated test copies `procedura-server-test` (`PORT=3101`) and `procedura-client-test` (`PROCEDURA_SERVER_PORT=3101 PROCEDURA_CLIENT_PORT=5174`), wired into `client/vite.config.ts:4-5,19-33`.
- **Headless CLI simulation & live dev hooks:**
  - `server/src/__sim/pacing.sim.ts` (`npx tsx server/src/__sim/pacing.sim.ts <seed> [heroClass]`) and `server/src/__sim/wave6Telemetry.sim.ts` (`npx tsx server/src/__sim/wave6Telemetry.sim.ts [seedsPerDeck=2]`) run deterministic 4-bot headless matches without a browser.
  - `client/prop-gallery.html` + `client/src/dev/propGallery.ts` provide an isolated prop inspection page; `docs/context/SWARM_EXECUTION_PLAN.md:501-508` documents live browser verification via `window.__procedura.socket.emit('dev_fast_forward', ...)`.

### Gaps
- **Missing `.env.example`:** `.gitignore:10` explicitly whitelists `!.env.example`, yet no `.env.example` exists. A local untracked `.env` exists with 5 undocumented TTS keys (`NARRATOR_TTS_PROVIDER`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_STRAIGHT`, `ELEVENLABS_VOICE_CHAOS`, `ELEVENLABS_MODEL_ID` — all values `[REDACTED]`). Runtime env vars (`PORT`, `BETA_WHITELIST`, `BETA_INVITE_CODE`, `BETA_AUTH_SECRET`, `PROCEDURA_SERVER_PORT`, `PROCEDURA_CLIENT_PORT`, `RENDER_GIT_COMMIT`, `GIT_COMMIT`) are undocumented in one central place and scattered across `render.yaml:10-15`, `server/src/auth.ts:59-99`, `server/src/index.ts:34`, `server/src/telemetry/MatchTelemetryRecorder.ts:31`, and `client/vite.config.ts:4-5`.
- **No one-command full-stack boot or container:** No root `npm run dev` script (requires running `npm run dev:server` and `npm run dev:client` separately), no `docker-compose.yml` or devcontainer, and the headless sim runners in `server/src/__sim/` are not exposed in `package.json` scripts.

---

## 3. Fast Deterministic Checks (Hooks / Pre-Commit / CI) — `fail`

- **Git hooks:** `.git/hooks/` contains only the 14 default `*.sample` files; `git config --local --list` defines no `core.hooksPath`; no `.husky/` or `.pre-commit-config.yaml` exists.
- **Agent/harness hooks:** `.claude/settings.json:1-5` configures only `worktree.baseRef: "head"`. There are no `PreToolUse`, `PostToolUse`, or `Stop` hooks to run fast checks (`typecheck`, `check:deck-assets`, targeted tests) automatically.
- **CI pipelines:** `.github/workflows/` does not exist.
- **Deploy gate gap:** `render.yaml:6` runs:
  ```yaml
  buildCommand: npm install --workspace=server --workspace=client --include=dev && npm run build && npm prune --omit=dev
  ```
  This gates deploys on `check-deck-assets --strict`, `tsc`, and `vite build`, but **does not run `npm run test`**.

---

## 4. Typing, Naming, and Docstrings in Hottest Directories — `partial`

### Hottest Directories (30-Day Git Churn, Non-Merge Commits)
Computed via `git log --since=2026-11-01 --no-merges --name-only`:
- **Top code directories (by file touches / distinct commits):**
  1. `server/src/__tests__` (144 touches / 48 commits — test dir)
  2. `server/src/game` (139 touches / 35 commits)
  3. `client/src/three` (120 touches / 30 commits)
  4. `shared` (92 touches / 39 commits)
  5. `client/src/scene` (88 touches / 34 commits)
  6. `client/src/ui` (77 touches / 30 commits)
  7. `server/src` (root files, 68 touches / 40 commits)
  8. `client/src/entities` (37 touches / 27 commits)
  9. `client/src/audio` (37 touches / 18 commits)
- **Hottest single files:** `server/src/GameRoom.ts` (36 touches), `client/src/main.ts` (31), `client/src/scene/DungeonScene.ts` (23), `shared/protocol.ts` (23), `client/src/entities/DungeonEntities.ts` (21), `shared/heroData.ts` (18), `server/src/game/inputHandler.ts` (17).

### Typing & Docstring Metrics (Production `.ts` Files in Hot Directories)

| Directory | Files | LOC | Explicit `any` | `@ts-*` Suppress | Exported Decls | With JSDoc | JSDoc % |
|---|---:|---:|---:|---:|---:|---:|---:|
| `server/src/game` | 22 | 11,710 | 0 | 0 | 278 | 136 | 48.9% |
| `client/src/three` | 35 | 26,670 | 0 | 0 | 325 | 122 | 37.5% |
| `shared` | 25 | 10,554 | 0 | 0 | 402 | 178 | 44.3% |
| `client/src/scene` | 17 | 14,806 | 0 | 0 | 75 | 24 | 32.0% |
| `client/src/ui` | 16 | 6,002 | 0 | 0 | 78 | 19 | 24.4% |
| `server/src` (root) | 7 | 13,477 | 0 | 0 | 19 | 2 | 10.5% |
| `client/src/entities` | 5 | 7,330 | 0 | 0 | 38 | 15 | 39.5% |
| `client/src/audio` | 5 | 2,519 | 0 | 0 | 32 | 12 | 37.5% |

- **Typing strengths:** `"strict": true` is enabled in `client/tsconfig.json:13`, `server/tsconfig.json:7`, and `scripts/tsconfig.json:8`. Across all production `.ts` files in `server/src`, `client/src`, and `shared`, there are **0** explicit `any` annotations and **0** `@ts-ignore` / `@ts-expect-error` / `@ts-nocheck` directives.
- **Typing caveats:** `client/src` contains **35** `as unknown as` double-casts (e.g., `client/src/main.ts:275,277`, `client/src/art/PainterlyTextures.ts:545`, `client/src/art/GroundSurfaces.ts:116`, `client/src/audio/SoundEffects.ts:89`), `shared/decks/deckEnemyRosters.ts:813` has 1, and `client/tsconfig.json:14` sets `"noUnusedLocals": false` (and `server/tsconfig.json` omits unused checks).
- **Docstrings:** Exported JSDoc coverage is moderate in `server/src/game` (48.9%) and `shared` (44.3%), but low in `client/src/ui` (24.4%) and `server/src` root (10.5%, which includes the hottest file `GameRoom.ts`).
- **Naming & structure:** File casing mixes PascalCase and camelCase within the same hot directories (e.g., `server/src/game/MatchStateMachine.ts` and `TileDeckAndPlacementSystem.ts` alongside `extractionSystem.ts`, `inputHandler.ts`, `botStrategy.ts`, `tileGraph.ts`; `server/src/__tests__/Wave4A_Pacing.test.ts` alongside `BarnabyCombat.test.ts`).

---

## 5. Docs Are Current — `partial`

### Reference Audit Across All 12 Context/Agent Markdown Files
- **Valid references:** **150 of 157** backticked repo file paths across `.claude/agents/*.md` and `docs/**/*.md` resolve to existing files on disk.
- **Broken / missing references (7):**
  - `docs/context/DESIGN_BIBLE.md:13` cites `CONFLICTS_FOR_REVIEW.md` (does not exist; renamed to `docs/context/CONFLICT_RESOLUTIONS.md`).
  - `docs/context/GAP_MATRIX.md` cites `client/public/portraits/bedpania.svg` (missing on disk).
  - `docs/context/SWARM_EXECUTION_PLAN.md:32,113,487` cites `docs/context/swarm/{A,B,C,D,E}.md` (5 files; `docs/context/swarm/` directory does not exist).
  - `docs/context/ANSWERS_LOCKED.md` uses shorthand `client/.../EnemyModels.ts`.
- **Material doc-vs-code drift:**
  1. **Git-tracking contradiction:** `docs/context/SWARM_EXECUTION_PLAN.md:30`, `docs/context/DESIGN_BIBLE.md:144`, and `docs/context/WAVE4_RUN_REPORT.md:3` all instruct agents never to commit `docs/` ("`docs/` stays untracked"), yet `git ls-files docs` shows all **10** files under `docs/` are committed and tracked in git.
  2. **Stale Wave 4 status:** `docs/context/SWARM_EXECUTION_PLAN.md:542-544` and `docs/context/WAVE4_RUN_REPORT.md:21` state `check:deck-assets` is report-only (not a `--strict` build gate) and that Balgorath, Skald-Vyr, Brinemantle, and Auditor `.glb` rigs are deferred to Phase 3 — whereas `package.json:15` already gates `npm run build` on `node tools/check-deck-assets.mjs --strict`, and commits `5fbd90c`, `5233035`, `27a5795`, `d003135`, `9c6a550` (`2026-12-01`) have already landed those rigged bosses and VFX.
  3. **Inaccurate CI/deploy claim:** `docs/context/DESIGN_BIBLE.md:142` states the Render build gate runs `npm run build` + all server/client/rig/narrator tests, whereas `render.yaml:6` runs only `npm run build`.
  4. **PII note:** `docs/context/SWARM_EXECUTION_PLAN.md:29` embeds a personal email address (`[REDACTED]`) in plain text inside a tracked repo doc.

---

## 6. Tests Protect Behavior — `partial`

### Test-to-Source Ratio (Hot Directories & Workspaces)

| Area | Source Files (LOC) | Test Files (LOC) | File Ratio | LOC Ratio |
|---|---:|---:|---:|---:|
| `server/src/game` (vs `server/src/__tests__`) | 22 (11,710) | 46 (16,491) | `2.09` | `1.41` |
| `server/src` (all) | 33 (27,991) | 48 (17,194) | `1.45` | `0.61` |
| `client/src/three` | 35 (26,670) | 15 (6,079) | `0.43` | `0.23` |
| `client/src/scene` | 17 (14,806) | 4 (1,726) | `0.24` | `0.12` |
| `client/src/ui` | 16 (6,002) | 2 (287) | `0.12` | `0.05` |
| `client/src/entities` | 5 (7,330) | 0 (0) | `0.00` | `0.00` |
| `client/src/audio` | 5 (2,519) | 3 (731) | `0.60` | `0.29` |
| `client/src/art` | 2 (1,592) | 2 (416) | `1.00` | `0.26` |
| `client/src` (all) | 84 (62,662) | 26 (9,239) | `0.31` | `0.15` |
| `shared` | 25 (10,554) | 0 (0) | `0.00` | `0.00` |

### Test Integrity & 30-Day History
- **Un-failable / skipped / empty tests:** **0** found across all 74 test files (`assert(true)`, `expect(true)`, `.skip`, `.only`, `xit`, `xdescribe`, and files without assertions = **0**).
  - Note: 8 server test files call `process.exit(0)` (`MatchTelemetry.test.ts:370`, `TacticalPacingOverhaul.test.ts:314`, `TileFeatures.test.ts:983`, `TurretsShopsAct1.test.ts:279`, `Wave4B_AbilityParity.test.ts:113`, `Wave4B_AbilitySlots.test.ts:199`, `Wave5A_P2ServerFixes.test.ts:447`, `Wave5A_SunkenBrinemantle.test.ts:398`), verified to be the **final line** of each file to exit cleanly past `GameRoom` intervals, not early skips.
- **Deleted or weakened tests (last 30 days):**
  - `git log --since=2026-11-01 --diff-filter=D -- '*test*' '*spec*'` → **0** deleted test files.
  - Only **1** commit (`fe52361`, *"Wave 5 Integration: cross-track bindings, portrait/prop/deck/economy cleanup & strict asset build gate"*) had net fewer assertion lines (`+7 / -14`). Diff inspection confirms it retired obsolete `isLegacyPool: true` / 3-deck assertions when `sunken_empire` was promoted to an active 4th 12-card Poker deck — **no test weakening**.
- **Gaps:**
  - `client/src/entities` (7,330 LOC, 37 touches — incl. `DungeonEntities.ts` with 21 touches) has **0** unit tests; `client/src/ui` has `0.05` LOC ratio; `shared/` (10,554 LOC, 92 touches) has **0** co-located tests.
  - The custom shell loop runner (`server/package.json:10`, `client/package.json:10`: `for f in ...; do tsx "$f" || exit 1; done`) halts on the first failing file and lacks structured reports, coverage metrics, or parallel execution.

---

## 7. Tickets and Specs — `partial`

- **Where plans live:** In-repo under `docs/context/` (committed in git, not lost in temp folders): `DESIGN_BIBLE.md`, `GAP_MATRIX.md`, `ANSWERS_LOCKED.md`, `CONFLICT_RESOLUTIONS.md`, `REJECTED_IDEAS.md`, `STYLE_AND_FEEL.md`, `SWARM_EXECUTION_PLAN.md`, and `WAVE4_RUN_REPORT.md`.
- **Structured execution specs:** `docs/context/SWARM_EXECUTION_PLAN.md` defines gap IDs (`C-01`…`C-37`, `M-01`…`M-21`), strict disjoint File Ownership Ledgers (§4), CLI/grep/browser Verification Matrices (§5.1–§5.3), and per-phase acceptance bullets (`:115-119`, `:454`, `:509-527`), enforced by `.claude/agents/spec-verifier.md`.
- **Gaps:**
  - **No reusable ticket/issue/PR/spec template:** No `.github/ISSUE_TEMPLATE/`, no `.github/pull_request_template.md`, and no spec template file in `docs/`.
  - **No Given/When/Then acceptance criteria:** `0` matches for Given/When/Then patterns across `docs/` and `.claude/`; acceptance criteria are ad-hoc prose/table pass conditions.
  - **Plan coverage stops at Wave 4:** Only Wave 4 has an execution plan (`SWARM_EXECUTION_PLAN.md`) and run report (`WAVE4_RUN_REPORT.md`) in `docs/context/`, while git history shows Waves 5, 6, 7, and boss-rigging swarms landed afterward without committed plans/reports in `docs/context/`.
