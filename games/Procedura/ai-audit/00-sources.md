# Phase 0 — Harness & Data Source Detection

**Repository:** `/Users/claygrisetti/Projects/Video-Games/games/Procedura`  
**Audit Date:** 2026-12-01 (Window: last 30 days, 2026-11-01 to 2026-12-01; actual repo history spans 2026-11-21 to 2026-12-01)  
**Hygiene:** `ai-audit/` created and added to `.git/info/exclude` (`.gitignore` untouched).  
**Secrets & PII:** All email addresses in git trailers and sensitive config values are `[REDACTED]`. No secrets or tokens were copied into this report.

---

## 1. Detected Harnesses Summary

Two active coding-agent harnesses have repo-scoped session histories for **Procedura**:

1. **Antigravity (Primary — Active through 2026-12-01):** **161 historical repo-scoped conversations** (**22** top-level sessions + **139** child/swarm-worker sessions; excludes **4** live conversations belonging to this audit swarm), spanning `2026-11-22` to `2026-12-01`. Indexed in `~/.gemini/antigravity/conversation_summaries.db` with JSONL transcripts under `~/.gemini/antigravity/brain/<conversation-id>/.system_generated/logs/transcript.jsonl`. No repo-local `AGENTS.md`, `GEMINI.md`, or `.agent/`/`.agents/` files exist.
2. **Claude Code (Secondary — Active 2026-11-23 to 2026-11-27):** **99 repo-scoped JSONL transcripts** (**9** top-level sessions + **90** subagent transcripts, ~111.5 MB across top-level JSONLs) under `~/.claude/projects/-Users-claygrisetti-Projects-Video-Games-games-Procedura/`, plus **2** per-project memory files (`MEMORY.md`, `procedura-live-test-recipe.md`) and repo-local `.claude/` config (`settings.json`, `launch.json`, 2 agent definitions in `.claude/agents/`). No `CLAUDE.md` or `.mcp.json` exists in the repo.
3. **Not Used on Procedura:** **Gemini CLI** (not installed/no data), **Codex** (not installed/no data), **Cursor** (installed at user level, 0 repo-local configs, 0 Procedura workspaces), **GitHub Copilot** (installed at `~/.copilot`, 0 repo-local configs, 0 Procedura references).

---

## 2. Master Data Sources Table

| Harness | Path | Scope | Exists | Size / Count | Date Range (UTC) | Repo-Scoped Sessions Count |
|---|---|---|---:|---|---|---:|
| **Claude Code** | `CLAUDE.md` (root & nested) | Repo | No | — | — | — |
| **Claude Code** | `CLAUDE.local.md` | Repo | No | — | — | — |
| **Claude Code** | `.claude/settings.json` | Repo | Yes | 46 B (5 lines) | 2026-11-26 | — |
| **Claude Code** | `.claude/launch.json` | Repo | Yes | 946 B (47 lines) | 2026-11-23 | — |
| **Claude Code** | `.claude/agents/` | Repo | Yes | 2 files (`spec-verifier.md` 16 L, `track-worker.md` 15 L) | 2026-11-26 | — |
| **Claude Code** | `.claude/worktrees/` | Repo | Yes | Empty directory | 2026-11-26 | — |
| **Claude Code** | `.claude/{settings.local.json,skills,commands,rules,hooks}`, `.mcp.json` | Repo | No | — | — | — |
| **Claude Code** | `~/.claude/CLAUDE.md` | User | Yes | 2,966 B (44 lines) | 2026-10-28 | — |
| **Claude Code** | `~/.claude/settings.json` | User | Yes | 219 B (9 lines; keys: `env`, `enabledPlugins`, `extraKnownMarketplaces`, `skipWorkflowUsageWarning`, `agentPushNotifEnabled`) | 2026-11-30 | — |
| **Claude Code** | `~/.claude/skills/` | User | Yes | 498 files (8.69 MB) | 2026-10-02 – 2026-12-01 | — |
| **Claude Code** | `~/.claude/plugins/` | User | Yes | 13,715 files (264.8 MB) | – 2026-12-01 | — |
| **Claude Code** | `~/.claude.json` | User | Yes | 177,806 B (5,051 lines) | 2026-12-01 | — |
| **Claude Code** | `~/.claude/{agents,commands,history.jsonl}` | User | No | — | — | — |
| **Claude Code** | `~/.claude/projects/-Users-claygrisetti-Projects-Video-Games-games-Procedura/` | Repo-scoped | Yes | 461 files (244.6 MB total); 9 top-level `.jsonl` (21,127 lines, 111.5 MB) + 90 subagent `.jsonl` | 2026-11-23 – 2026-11-27 | **9 top-level (+ 90 subagents)** |
| **Claude Code** | `~/.claude/projects/-Users-claygrisetti-Projects-Video-Games-games-Procedura/memory/` | Repo-scoped | Yes | 2 files (`MEMORY.md`, `procedura-live-test-recipe.md`; 3,882 B) | 2026-11-23 – 2026-11-26 | — |
| **Antigravity** | `AGENTS.md`, `GEMINI.md`, `.agent/`, `.agents/` | Repo | No | — | — | — |
| **Antigravity** | `~/.gemini/GEMINI.md`, `~/.gemini/antigravity/{mcp_config.json,global_workflows,rules,skills}` | User | No | — | — | — |
| **Antigravity** | `~/.gemini/antigravity/mcp/` | User | Yes | 1 entry (`meshy_meshy`) | — | — |
| **Antigravity** | `~/.gemini/antigravity/worktrees/` | Repo-scoped | Yes | 4 swarm worktree dirs (`925b24a1`, `da48cac4`, `e623f5c5`, `f0643254`) | — | — |
| **Antigravity** | `~/.gemini/antigravity/conversation_summaries.db` | User (index) | Yes | 169 total conversations (165 Procedura-scoped: 161 historical + 4 current audit) | 2026-11-22 – 2026-12-01 | **22 top-level (+ 139 children)** |
| **Antigravity** | `~/.gemini/antigravity/brain/<id>/` | User / Repo-scoped | Yes | 14,514 files (626.5 MB across all convs); ~31.9 MB / 16,269+ lines in matched `transcript.jsonl` | 2026-11-21 – 2026-12-01 | **22 top-level (+ 139 children)** |
| **Antigravity** | `~/.gemini/antigravity/conversations/` | User | Yes | 173 `.pb` files (1.16 GB) | 2026-11-17 – 2026-12-01 | (Binary mirrors of above) |
| **Gemini CLI** | `GEMINI.md`, `.gemini/settings.json`, `~/.gemini/settings.json`, `~/.gemini/tmp/` | Repo & User | No | — | — | **0** |
| **Codex** | `AGENTS.md`, `.codex/`, `~/.codex/`, `~/.agents/skills` | Repo & User | No | — | — | **0** |
| **Cursor** | `.cursor/rules/*.mdc`, `.cursorrules`, `.cursor/mcp.json` | Repo | No | — | — | — |
| **Cursor** | `~/.cursor/` | User | Yes | 680 files (11.2 MB) | 2026-09-18 – 2026-11-26 | **0** |
| **Cursor** | `~/Library/Application Support/Cursor/User/workspaceStorage/` | User | Yes | 5 files (196.7 KB); 0 matching `Procedura` | 2026-10-29 – 2026-11-26 | **0** |
| **Copilot** | `.github/copilot-instructions.md`, `.github/{instructions,prompts,agents}/` | Repo | No | — | — | — |
| **Copilot** | `~/.copilot/` | User | Yes | 35 files (29.6 KB; `config.json`, `ide`, `logs`); 0 referencing `Procedura` | 2026-09-14 – 2026-11-30 | **0** |

---

## 3. Repo-Scoped Session Index for Phase 1 Extraction

### 3.1 Antigravity (`~/.gemini/antigravity/`)

- **Authoritative index:** `~/.gemini/antigravity/conversation_summaries.db` (SQLite WAL; open read-only with `?mode=ro&immutable=1`). Filter `workspace_uris` containing `Procedura` plus descendants via `parent_conversation_id`.
- **Transcript path per conversation:** `~/.gemini/antigravity/brain/<conversation_id>/.system_generated/logs/transcript.jsonl` (and `transcript_full.jsonl` when `truncated_fields` is present).
- **Counts:** 165 Procedura-scoped conversations in DB → **161 historical** (**22 top-level** + **139 child/swarm-worker/subagent** conversations) and **4 current live audit conversations** (**EXCLUDE** from Phase 1):
  - Exclude live audit root: `69fbbfac-ec2e-4db6-90d8-9ce90ca2641a` (`Agent And Harness Improvement Design Plan`)
  - Exclude live audit workers: `2273f8a4-ce62-4547-ad05-a9fbf480d0cc`, `4dd8c5bc-e12c-4473-bdb5-7d7f63318326`, `ef65ca87-1827-4c1c-8d73-1442fd15c494`

#### Historical Top-Level Antigravity Conversations (22)

| Conversation ID | Last Modified (UTC) | Steps | Title |
|---|---|---:|---|
| `5f12a43d-53eb-4b00-8163-573bbf1cb2ce` | 2026-11-22 04:42 | 76 | Procedura Chat Status Check |
| `3b9cc684-0680-4bd2-97af-940a057c1b41` | 2026-11-22 23:02 | 1,241 | Multiplayer Fantasy Extraction Game Scaffold |
| `6ad8cdfa-3fe2-4283-8d96-11ec43fdf620` | 2026-11-24 04:01 | 301 | Gemini Neon Limit Reset |
| `c0934c6d-4de5-4b13-94d2-2f741f03955d` | 2026-11-24 04:28 | 449 | Import Mirella Hero Character |
| `f1331986-3e21-4657-ad5e-a36a979dffc7` | 2026-11-24 04:33 | 397 | Tracking Playtest Game Logs And Stats |
| `f58e7552-be3c-44d1-9893-de565b7d5b80` | 2026-11-24 14:31 | 147 | Legends of Procedura Major Overhaul |
| `3ea3ffe1-129a-4b6e-89f9-f9ce2416dc86` | 2026-11-24 20:06 | 373 | Per-Deck World Boss Architecture |
| `03d9c8f4-e47d-4926-819f-c1f906db039d` | 2026-11-24 20:53 | 1,245 | Three.js Dungeon Crawler Architecture Overhaul |
| `dd662fbb-6e21-4b09-808d-f93ac5665c41` | 2026-11-24 21:22 | 1,576 | Game Playtest Feedback and Review |
| `03fbf00d-6708-4927-abff-d27483fac3f0` | 2026-11-25 04:24 | 15 | Meshy MCP Tools List |
| `405cf39e-b9d8-4104-9aff-82c1357ddd3d` | 2026-11-25 04:50 | 331 | Identify Unfinished Game Development Tasks |
| `fd7dd907-13c5-44e2-a0a2-683fde54f32f` | 2026-11-25 05:14 | 249 | Procedura Codebase Diagnostic Swarm |
| `7d4e45d1-d871-432a-82ac-5cb716c16579` | 2026-11-25 19:43 | 15 | *(untitled)* |
| `df368844-6a33-4a6f-81e3-a91519999e93` | 2026-11-25 19:43 | 14 | *(untitled)* |
| `41545559-47fd-4bde-a65d-a39481b84b19` | 2026-11-25 19:43 | 15 | *(untitled)* |
| `79f7294a-e8b7-481c-a370-f392a184c94f` | 2026-11-25 19:43 | 17 | *(untitled)* |
| `32eeb34b-9055-4996-bab6-cd8db1e07694` | 2026-11-25 19:43 | 14 | *(untitled)* |
| `933ea4aa-6cde-4317-9a40-d70ea8a76c44` | 2026-11-26 00:39 | 131 | Procedura Codebase Audit And Gap Matrix |
| `f0643254-508b-43e8-a83b-31bf0d3f7c34` | 2026-11-27 00:29 | 398 | Codebase Assessment And Swarm Planning |
| `da48cac4-96de-42be-9abe-5cf0e3c4a266` | 2026-11-27 19:48 | 553 | Post-Wave-6 Swarm Build Plan |
| `925b24a1-df60-4046-abd2-ccfc506d54d5` | 2026-12-01 15:03 | 267 | Wave 4 Antigravity Swarm Plan |
| `e623f5c5-5a1f-4b3c-8d16-8edcee607414` | 2026-12-01 16:52 | 114 | Bosses And Auditor Rigging Animation And Vfx |

*(The 139 historical child/swarm-worker conversations are linked to these parents via `parent_conversation_id` in `conversation_summaries.db`; many ran in isolated worktrees under `~/.gemini/antigravity/worktrees/<parent-id>/`.)*

### 3.2 Claude Code (`~/.claude/projects/-Users-claygrisetti-Projects-Video-Games-games-Procedura/`)

| Session ID | First Timestamp (UTC) | Last Timestamp (UTC) | Lines | Size (MB) | Subagent JSONLs | Scope Notes |
|---|---|---|---:|---:|---:|---|
| `f307f202-c3bd-4be8-a399-14ebc86b3f35` | 2026-11-23 02:07 | 2026-11-23 05:05 | 2,376 | 42.87 | 3 | Procedura |
| `130593e0-0abe-4211-a710-b1382d7c6bc2` | 2026-11-23 03:50 | 2026-11-23 19:15 | 1,462 | 13.21 | 0 | Procedura |
| `7a624ad6-78c0-43b5-97ef-4482312b6465` | 2026-11-23 05:08 | 2026-11-23 05:32 | 556 | 7.38 | 0 | Procedura |
| `85e9412e-7def-442b-9c94-6780b0be6492` | 2026-11-23 12:48 | 2026-11-23 13:24 | 1,669 | 5.98 | 5 | Procedura (+ Claude side-session-notes) |
| `d58c6ffe-9c4d-4eb1-8cac-3b812a30cdcf` | 2026-11-23 14:49 | 2026-11-23 17:47 | 2,628 | 8.51 | 0 | Procedura |
| `306fbf2b-819b-41d1-bbbf-57cc1ea340ca` | 2026-11-23 17:43 | 2026-11-23 19:14 | 1,375 | 4.82 | 0 | Procedura (+ Claude side-session-notes) |
| `d78044ee-cea0-43a1-a06b-c1768645ce1b` | 2026-11-26 05:06 | 2026-11-26 07:06 | 3,756 | 9.02 | 13 | Procedura (incl. `.claude/worktrees/agent-*`) |
| `9a36d72c-9ccb-4219-bd6b-64ac26e7976c` | 2026-11-26 06:24 | 2026-11-27 13:39 | 7,211 | 18.88 | 69 | Procedura + mixed turns in `/Users/claygrisetti/Projects/AcreMind` — filter by `cwd` in Phase 1 |
| `063cd277-88de-4544-b29d-69eb2c32cc92` | 2026-11-27 13:41 | 2026-11-27 13:41 | 94 | 0.83 | 0 | Procedura |

---

## 4. Repository Signals (Last 30 Days)

### 4.1 Git Signals (`git log --since="30 days ago"`)

- **Date range:** `2026-11-21 22:32:25 -0600` (`81880b49`, initial commit) to `2026-12-01 09:35:40 -0600` (`5fbd90c5`, latest commit). All **115** commits in the repository fall within the 30-day window.
- **Explicit agent attribution:** **28 / 115 commits (24.3%)** contain agent co-author trailers:
  - `Co-Authored-By: Claude Opus 5.5 <[REDACTED]>`: **27** commits
  - `Co-Authored-By: Claude Fable 5.2 <[REDACTED]>`: **1** commit
  - *(Note: Antigravity commits do not add `Co-Authored-By` trailers, so actual agent-authored commit share is substantially higher than 24.3%.)*
- **Commit sizes:**
  - Files changed per commit: **median 6**, **mean 11.2**, **max 98**
  - Lines changed per commit: **median 1,172**, **mean 1,598.0**, **max 22,535**
  - Total churn: **+165,696 insertions / -18,075 deletions**
- **Test file activity:**
  - **74** unique test files added (`A`: 74)
  - **124** test file modifications/renames (`M`/`R`: 124)
  - **0** test files deleted (`D`: 0)
- **Reverts:** **0** revert commits detected.

### 4.2 CI, Build & Quality Gates

- **CI workflows (`.github/workflows/`):** **None** (`.github/` directory does not exist).
- **Code ownership (`CODEOWNERS`):** **None**.
- **Git hooks / pre-commit:** **None active** (`.git/hooks/` contains only default `*.sample` scripts; no `.husky/`, no `.pre-commit-config.yaml`).
- **Linter / Formatter:** **None** (no ESLint, Prettier, or Biome config or devDependency in root, `client/`, or `server/`).
- **Type checking:** TypeScript `5.7.2` with `"strict": true` in both `server/tsconfig.json` and `client/tsconfig.json` (`client/tsconfig.json` also enables `noUnusedParameters: true`, `noFallthroughCasesInSwitch: true`, but `noUnusedLocals: false`). Root script: `npm run typecheck`.
- **Tests:** Custom `tsx`-based test runner scripts (`npm run test` → `test:server` + `test:client`, iterating over `*/__tests__/*.test.ts` with `tsx`). No Vitest/Jest framework.
- **Asset & Build Gate:** `npm run build` runs `node tools/check-deck-assets.mjs --strict && npm run build:server && npm run build:client`.
- **Deployment:** `render.yaml` defines a Render web service (`procedura`, Node runtime, `healthCheckPath: /api/health`, runs `npm run build`).

### 4.3 Plans, Specs, Retros & Worklogs in Repo

The repository contains **13** markdown documents totaling **1,923 lines** (excluding `node_modules/` and `.git/`):

| Path | Lines | Last Modified | Role |
|---|---:|---|---|
| `docs/context/SWARM_EXECUTION_PLAN.md` | 544 | 2026-11-26 | Multi-wave swarm execution plan |
| `docs/context/ANSWERS_LOCKED.md` | 339 | 2026-11-25 | Locked design decisions |
| `docs/context/GAP_MATRIX.md` | 235 | 2026-11-25 | Feature/spec gap analysis |
| `docs/hero-roster-for-gemini.md` | 168 | 2026-12-01 | Hero roster prompt/spec for Gemini |
| `docs/context/CLARIFICATION_QUESTIONS.md` | 153 | 2026-11-25 | Design clarification Q&A |
| `docs/context/DESIGN_BIBLE.md` | 143 | 2026-11-25 | Core game design bible |
| `art-source/models/mirella/AAA_RIG_SPEC.md` | 121 | 2026-12-01 | 3D character rigging spec |
| `docs/context/STYLE_AND_FEEL.md` | 57 | 2026-11-25 | Visual/audio style guide |
| `docs/context/CONFLICT_RESOLUTIONS.md` | 52 | 2026-11-25 | Spec conflict resolutions |
| `docs/context/REJECTED_IDEAS.md` | 45 | 2026-11-25 | Explicit non-goals / rejected ideas |
| `docs/context/WAVE4_RUN_REPORT.md` | 35 | 2026-11-26 | Wave 4 swarm execution run report |
| `.claude/agents/spec-verifier.md` | 16 | 2026-11-26 | Claude Code subagent definition |
| `.claude/agents/track-worker.md` | 15 | 2026-11-26 | Claude Code subagent definition |
