# Phase 3 — Harness & Context Audit Scorecard (A–F)

- **Repository:** `/Users/claygrisetti/Projects/Video-Games/games/Procedura`
- **Audit Date:** `2026-12-01` (30-day window: `2026-11-01` → `2026-12-01`; 31 top-level sessions: 22 Antigravity + 9 Claude Code; 115 git commits)
- **Scoring Floors:** `L0` absent/manual · `L1` exists, ad hoc · `L2` exists and consistent for me · `L3` shared, owned, used every time (ticket → tested PR) · `L4` automated, measured, self-improving
- **Secrets & PII Policy:** Zero credentials, API keys, tokens, or emails copied. All sensitive values are marked `[REDACTED]` with file and line only.

---

## Summary Scorecard

| Dimension | Level | Key Evidence |
|---|---:|---|
| **A1** Root file as index | **L0** | No root `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, or `README.md` (`ai-audit/00-sources.md:24-25,39`). |
| **A2** Placement by load frequency | **L1** | Enforceable rules & permanent verify commands sit in prose (`SWARM_EXECUTION_PLAN.md:29-33,477-508`, `~/.claude/CLAUDE.md:5-40`). |
| **A3** Truth & freshness | **L1** | 150/157 valid file refs, but 7 broken refs, `docs/` tracking contradiction, stale Wave 4 status, and false Render test-gate claim (`02-readiness.md:115-125`). |
| **A4** Findability | **L0** | No root index linking 11 repo docs, 0 `@`-includes, and 0/7 docs >100 lines have a TOC. |
| **A5** Personal vs shared | **L1** | Critical live-test recipe trapped in Claude-only memory (`procedura-live-test-recipe.md:1-24`), invisible to primary harness Antigravity. |
| **A6** Maintenance | **L1** | `docs/context/` dumped in 1 commit (`ceee2bf`) and un-updated through Waves 5–7; no `CODEOWNERS`; 4 stale worktrees (`WAVE4_RUN_REPORT.md:31`). |
| **B1** SDLC loop coverage | **L0** | 0 repo-scoped skills/commands for plan, implement, verify, review, or retro (`00-sources.md:30,39`). |
| **B2** Skill quality | **L0** | 0 repo skills; across 352 user/plugin skill files, 38 exceed 300 lines and 8 Antigravity builtins have folded `>-` descriptions (`inventory.json`). |
| **B3** Freedom level fits task | **L1** | Deterministic npm scripts exist (`typecheck`, `test`, `build`, `check:deck-assets:strict`), but recurring workflows remain prose prompts. |
| **B4** Composition & splitting | **L1** | Good Wave 4 phase/track splitting (`track-worker.md`, `spec-verifier.md`), but 104/128 user/plugin skill names are duplicated across 2 synced org dirs. |
| **B5** Skill usage | **L1** | **123/128** unique skills never used (cull candidates); 3 recurring multi-turn workflows (audits, wave swarms, `.glb` rigging) have no skill. |
| **B6** Self-improvement | **L0** | No repo retro skill or learning loop; user-level `work-retro` targets sales/Outlook/Slack and had 0 invocations (`inventory.json:462-472`). |
| **C1** Hooks | **L0** | 0 repo git hooks (`.git/hooks/*.sample` only), 0 Claude hooks (`.claude/settings.json:1-5`), 0 Antigravity hooks. |
| **C2** Permissions | **L0** | No allowlist/denylist in `.claude/settings.json`; **164** permission denials across 16/31 sessions (145 sandbox blocks; `npx` 62, `npm` 28, `git` 16). |
| **C3** Subagents / custom agents | **L2** | **200** subagent/swarm calls; `.claude/agents/{track-worker,spec-verifier}.md` separate Sonnet worktree authoring from Opus read-only verification (Claude-only, didn't auto-register in Wave 4). |
| **C4** MCP & tools | **L1** | `meshy_meshy` (14 tools, ~1,066 tok) used 3x; unused `cryptid-atlas` loaded globally in `~/.claude.json`; no repo `.mcp.json` pinning. |
| **C5** Session hygiene | **L1** | 3 mega sessions (`span_days > 2`), 5 sessions with `compactions > 1`, 12 with mid-session model switches (up to 7 models), 8 restarts, AcreMind bleed in `9a36d72c`. |
| **C6** Background / automation | **L0** | No CI workflows or headless/scheduled agents (`02-readiness.md:67`); appropriate to defer until L2 deterministic gates exist. |
| **C7** Portability | **L0** | Antigravity (22 top-level) + Claude Code (9 top-level) both active, yet 0 harness-neutral files (`AGENTS.md`); manual prompt copy-paste across harnesses (`933ea4aa` ↔ `d78044ee`). |
| **D1** Plan | **L1** | Rich Wave 4 specs in `docs/context/`, but 0 reusable templates, 0 Given/When/Then ACs, wave-sized monoliths, and no committed plans for Waves 5–7. |
| **D2** Implement | **L1** | Strong test protection (0 deleted/weakened tests) and Wave 4 worktree isolation, but median commit is **1,172 LOC** (max 22,535) and scope logs stopped after Wave 4. |
| **D3** Verify | **L1** | Verify ladder & Opus verifier defined for Wave 4, but only **14/31 (45.2%)** sessions show post-edit verify signals and `render.yaml:6` skips `npm run test`. |
| **D4** Review | **L1** | Ad-hoc Opus read-only audit caught Wave 4 defects (`99b503a`), but no CI, no PR workflow (direct to `main`), no severity-ranked diff review rubric. |
| **D5** Feedback | **L1** | Ad-hoc notes in Claude memory and `REJECTED_IDEAS.md`, but 27 corrections and 164 denials are not promoted to shared context/hooks. |
| **E1** Lethal trifecta | **L1** | Repo agents are local-only, but user-global Claude skills (`call-grade`, `daily-standup`, `publish-to-notion`, `add-client-skill-to-index`) and `meshy_meshy` combine external input/API with sensitive workspace access. |
| **E2** Supply chain | **L1** | `package-lock.json` pins npm packages, but 44 synced Claude plugins and 2 user MCP servers (`meshy_meshy`, `cryptid-atlas`) lack repo-level version pinning. |
| **E3** Secrets | **L0** | Plaintext API token in `~/.claude/settings.json:3`, personal email in tracked `docs/context/SWARM_EXECUTION_PLAN.md:29`, emails in `~/.claude/CLAUDE.md:10,15-16`, 15 `[REDACTED]` hits across 7 session digests. |
| **F1** Measurement | **L0** | Zero harness/SDLC metrics (sessions/wk, skill usage, correction rate, cost/PR, agent-caused defects); only in-game telemetry exists. |

**Overall Distribution:** `10 L0` · `17 L1` · `1 L2` · `0 L3` · `0 L4`

---

## Detailed Rubric Breakdown

### A. Context

#### A1. Root File Is an Index, Not a Manual — **L0**
- **Evidence:** Neither `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, nor `README.md` exists at the repository root (`ai-audit/00-sources.md:24-25,39`; `ai-audit/02-readiness.md:27`).
- The only root-loaded instruction file is user-level `~/.claude/CLAUDE.md` (44 lines), which governs DevClarity work/sales writing and dual-account hygiene (`~/.claude/CLAUDE.md:1-44`), providing zero Procedura build/test commands, gotchas, or doc pointers.
- **Impact:** Agents repeatedly re-discover repo structure and re-read giant hot files (109 instances of files read ≥3 times in one session; `server/src/GameRoom.ts` was read **137 times** in `03d9c8f4` and **85 times** in `dd662fbb` — `ai-audit/index.json:191-192,340-341`).

#### A2. Placement by Load Frequency — **L1**
- **What's right:** Deep design specs live on-demand under `docs/context/`, and hero-specific rigging specs are nested at `art-source/models/mirella/AAA_RIG_SPEC.md`.
- **Sections/lines sitting in the wrong tier:**
  1. `~/.claude/CLAUDE.md:5-22` (Git/GitHub work-vs-personal identity check) — **enforceable guardrail** sitting as user-root prose; belongs in a `PreToolUse` Bash hook or git `pre-commit` hook.
  2. `~/.claude/CLAUDE.md:29-40` (DevClarity client-facing text, Peter's voice, sales next steps) — **task-specific work rules** loaded into every Procedura Claude session; belongs in a work-only skill or DevClarity repo `CLAUDE.md`.
  3. `docs/context/SWARM_EXECUTION_PLAN.md:29-33,39` (Git identity check, "Never `git add docs/`", track file ownership guard, don't edit unowned tests) — **enforceable guardrails** buried as prose inside a 544-line Wave 4 plan.
  4. `docs/context/SWARM_EXECUTION_PLAN.md:477-488,501-508` (Permanent CLI verification commands and browser live-test instructions) — **every-session / every-verify operational reference** buried at the end of a single-wave plan; belongs in root `AGENTS.md` (short index) + a `verify` skill.
  5. `docs/context/SWARM_EXECUTION_PLAN.md:493-497` (Grep guards against `speechSynthesis`, hardcoded `48|96` tile math, `opacity: 0` modals) — **enforceable lint checks** sitting as prose; belongs in an automated script/linter.
  6. `~/.claude/projects/-Users-claygrisetti-Projects-Video-Games-games-Procedura/memory/procedura-live-test-recipe.md:11-24` (Ports 3101/5174, 5173→3001 gotcha, `window.__procedura`, `dev_fast_forward`, rAF throttling, narrator testing) — **shared repo verification knowledge** trapped in personal Claude-only memory; belongs in repo `docs/TESTING.md` + root `AGENTS.md` pointer.

#### A3. Truth — **L1**
- **Strengths:** `150/157` backticked repo paths across `docs/**/*.md` and `.claude/agents/*.md` resolve on disk (`02-readiness.md:115`).
- **Verified contradictions, staleness, and missing commands/refs:**
  - **Git-tracking contradiction:** `docs/context/SWARM_EXECUTION_PLAN.md:30`, `docs/context/DESIGN_BIBLE.md:144`, and `docs/context/WAVE4_RUN_REPORT.md:3` instruct agents that `docs/` is untracked and must never be committed — yet commit `ceee2bf` (`2026-11-30`) committed all 9 `docs/context/*` files (10 total under `docs/` are git-tracked).
  - **Stale Wave 4 status:** `SWARM_EXECUTION_PLAN.md:486,542-544` and `WAVE4_RUN_REPORT.md:21` state `check:deck-assets` is report-only and boss `.glb` rigs (Balgorath, Skald-Vyr, Brinemantle, Auditor) are deferred to Phase 3 — whereas `package.json:15` already gates `npm run build` on `node tools/check-deck-assets.mjs --strict` and commits `5fbd90c`..`9c6a550` (`2026-12-01`) landed those rigged bosses (`02-readiness.md:123`).
  - **False CI/deploy claim:** `DESIGN_BIBLE.md:142` claims Render's build gate runs all server/client/rig/narrator tests, whereas `render.yaml:6` runs only `npm run build` (`02-readiness.md:68-72,124`).
  - **7 broken/shorthand refs:** `CONFLICTS_FOR_REVIEW.md` (`DESIGN_BIBLE.md:13`; renamed to `CONFLICT_RESOLUTIONS.md`), `client/public/portraits/bedpania.svg` (`GAP_MATRIX.md`), `docs/context/swarm/{A,B,C,D,E}.md` (`SWARM_EXECUTION_PLAN.md:32,487`), and shorthand `client/.../EnemyModels.ts` (`ANSWERS_LOCKED.md`).
  - **Incomplete typecheck command:** `npm run typecheck` (`package.json:16`) omits `scripts/tsconfig.json` (`02-readiness.md:32,39`).
  - **Cross-org user skill duplicates:** 104 unique skill names are duplicated across two synced Claude org dirs (`e764e3c2...` and `ff8d9379...` in `ai-audit/inventory.json:222-460`).

#### A4. Findability — **L0**
- **No index:** 11 repo markdown docs (`docs/context/*`, `docs/hero-roster-for-gemini.md`, `art-source/models/mirella/AAA_RIG_SPEC.md`) have no root entrypoint linking them.
- **No `@`-includes:** Zero `@`-include directives exist in repo configs or `.claude/agents/*.md`.
- **No TOCs on long docs:** Checked via python scan across all 11 repo docs — **0 of 7** documents over 100 lines contain a Table of Contents (`SWARM_EXECUTION_PLAN.md` 544L, `ANSWERS_LOCKED.md` 339L, `GAP_MATRIX.md` 235L, `hero-roster-for-gemini.md` 168L, `CLARIFICATION_QUESTIONS.md` 153L, `DESIGN_BIBLE.md` 144L, `AAA_RIG_SPEC.md` 121L).

#### A5. Personal vs Shared — **L1**
- **Team/project knowledge trapped in user-local memory:** `~/.claude/projects/-Users-claygrisetti-Projects-Video-Games-games-Procedura/memory/procedura-live-test-recipe.md` (24 lines, 926 tokens) holds essential project testing mechanics (`:3101`/`:5174` isolation, `5173→3001` bug, `window.__procedura`, `dev_fast_forward`, `prop-gallery.html`, narrator audio ducking). Because it lives in Claude Code user memory, Antigravity (22/31 sessions) cannot read it automatically.
- **Shared configs exist but are harness-bound:** `.claude/launch.json`, `.claude/settings.json`, and `.claude/agents/*.md` are committed in git (`8cd53e6`, `2d2575c`), while user-level `~/.claude/CLAUDE.md` injects unrelated DevClarity rules into Procedura sessions.

#### A6. Maintenance — **L1**
- **Git history (`git log --stat -- docs/ .claude/`):** Only **7** of 115 commits touched `docs/` or `.claude/`.
  - `docs/context/*` (9 files, 1,607 lines) was added in a single bulk commit `ceee2bf` (`"Commit"`, `2026-11-30`) and has **0** follow-up maintenance commits despite Waves 5–7 and boss rigging landing through `2026-12-01`.
  - Only `docs/hero-roster-for-gemini.md` was updated alongside code (`53d0420`, `2026-12-01`, *"feat(mirella): sync kit parity... update docs"*).
- **Ownership & cleanup:** No `CODEOWNERS` (`00-sources.md:133`); 4 stale Antigravity worktrees remain under `~/.gemini/antigravity/worktrees/` at `e44d928` (`00-sources.md:42`, `WAVE4_RUN_REPORT.md:31`).

---

### B. Skills / Workflows / Commands

#### B1. Coverage by SDLC Loop — **L0**
- **Repo-scoped skills/commands:** **0** (`.claude/skills/`, `.claude/commands/`, `.agents/skills/` do not exist — `00-sources.md:30,39`).
- **Missing loops (all 5):**
  - *Plan / Spec:* Missing (ad-hoc mega-prompts; `brainstorming` plugin skill unused).
  - *Implement:* Missing (relies on generic Antigravity `/swarm` + pasted plans).
  - *Verify:* Missing (live-test recipe trapped in Claude memory; `SWARM_EXECUTION_PLAN.md:477-527` not packaged as a reusable skill).
  - *Review:* Missing (`spec-verifier.md` is a 16-line Claude agent, not a portable diff-review skill).
  - *Feedback / Retro:* Missing (`work-retro` in `~/.claude/skills/` is DevClarity sales-specific and unused).

#### B2. Quality per Skill — **L0**
- **Repo skills:** None exist (`0`).
- **Installed user/plugin skills (`ai-audit/inventory.json`, 352 files / 128 unique names):**
  - **Line-budget bloat:** **38** skill files exceed the 300-line ceiling, including `native_swarm` (375L), `plugin` (309L), `pdf` (314L), `skill-creator` (507L), `executing-plans` (373L), `subagent-driven-development` (568L), `test-driven-development` (330L), `writing-skills` (681L), `transformation-roadmap` (518L).
  - **Broken/folded descriptions:** 8 Antigravity builtin skills (`agy-customizations`, `conversations`, `mcp-app-development`, `native_swarm`, `run-workflow`, `swarm_monitor`, `swarm_narrator`, `swarm_pane`) parse as `description: ">-"` in `inventory.json:480-650`.

#### B3. Freedom Level Fits Task — **L1**
- **Good deterministic layer:** `package.json:10-25` wraps `typecheck`, `test`, `build`, `compress-models`, `gen:narrator`, and `check:deck-assets:strict` as CLI scripts, and `server/src/__sim/*.sim.ts` provides deterministic headless bot matches.
- **Mismatched freedom (too loose):** Rigid, repeatable workflows — git identity verification, `.glb` hero/boss import + feet-to-brow height normalization + bone-socket wiring, live browser match verification, and read-only codebase audits — are executed via long freeform prose prompts instead of scripts, templates, or hooks.

#### B4. Composition and Splitting — **L1**
- **Strengths:** Wave 4 (`SWARM_EXECUTION_PLAN.md:10-25`) cleanly split Phase 0 (contract freeze) → 5 disjoint parallel tracks → Phase 2 (integration) → independent read-only verification (`spec-verifier.md`).
- **Duplication bloat:** **104 of 128** unique skill names are duplicated across two synced Claude org directories (`~/.claude/skills/synced/e764e3c2...` and `ff8d9379...`), plus `.staging/` copies inside `~/.claude/plugins/synced/` (`inventory.json:222-460`).

#### B5. Usage — **L1**
- **Used skills (only 7 in 30 days — `01-extract-summary.md:41-49`):** `native_swarm` (6), `swarm_pane` (6), `meshy` (3), `conversations` (1), `run-workflow` (1), `anthropic-skills:docs` (1), `claude-api` (1).
- **Never-used skills (cull/disable candidates for Procedura — 123 of 128 unique skills, 96.1%):**
  - *User (26):* `call-grade`, `daily-standup`, `deal-cycle-tasks`, `executive-email`, `executive-writing`, `morning`, `work-retro`, `docx`, `pdf`, `pptx`, `xlsx`, `google-workspace`, `import-memory`, `skill-creator`, plus 12 unused Antigravity builtins (`01-extract-summary.md:53`).
  - *Plugin (97):* All `delivery`, `demokit`, `dev-work`, `marketplace-contribution`, `superpowers`, and `utilities` plugin skills had **0** invocations (`01-extract-summary.md:54`).
- **Repeated multi-turn prompts with NO skill (2+ instances quoted from digests):**
  1. **Read-only codebase audit & gap diagnostic** (4+ top-level sessions + 5 parallel audit sessions):
     - `fd7dd907` (`2026-11-25T04:49:06Z`): `"/swarm Run a **strictly read-only, full-codebase diagnostic swarm** across the entire Procedura repository. Do NOT edit any files, run destructive commands..."`
     - `933ea4aa` (`2026-11-25T18:26:29Z`): `"DO NOT edit any application source code in this turn. TOKEN & READ-BUDGET RULES (Follow Strictly): - Do NOT dump entire large..."`
     - `d78044ee` (`2026-11-26T05:06:39Z`): `"DO NOT edit any application source code in this turn. TOKEN & READ-BUDGET RULES (Follow Strictly): - Do NOT dump..."` *(copy-pasted verbatim across Antigravity → Claude Code)*
     - `f0643254` (`2026-11-26T17:06:36Z`): `"Go through a full assessment of the codebase for to-dos as well as missing items and 3D models..."`
  2. **Multi-track wave swarm orchestration** (3+ sessions):
     - `925b24a1` (`2026-11-25T05:39:33Z`): `"/swarm Here is the **Wave 4 Antigravity Swarm Plan**, partitioned into **4 parallel implementation tracks** and **1 final verification gate**..."`
     - `da48cac4` (`2026-11-27T00:31:29Z`): `"Analyze the following build plan to enhance the procedure again and then delegate the recommended phases of the build..."`
     - `e623f5c5` (`2026-12-01T15:05:39Z`): `"Bosses & Auditor AAA Rigging, Animation & VFX — /swarm Build Plan Ready-to-paste /swarm prompt for a fresh session..."`
  3. **3D `.glb` character/boss import, rigging, shading & sync** (2+ dedicated sessions):
     - `c0934c6d` (`2026-11-22T23:45:33Z`): `"Task: Import, rig, shade, sync, and test the new playable hero character \"Mirella the Frostbinder\" (.glb) in the Procedura game repository."`
     - `e623f5c5` (`2026-12-01T15:05:39Z`): `"Bosses & Auditor AAA Rigging, Animation & VFX — /swarm Build Plan Ready-to-paste /swarm prompt for a fresh session..."`

#### B6. Self-Improvement — **L0**
- No repo retro skill, post-session reflection hook, or automated prompt/context improvement loop exists. User-level `~/.claude/skills/work-retro/SKILL.md` is tailored to DevClarity sales/Outlook/Slack/Fathom and was never invoked (`inventory.json:462-472`).

---

### C. Harness Mechanics

#### C1. Hooks — **L0**
- **Active repo hooks:** **0** — `.claude/settings.json:1-5` contains only `{"worktree": {"baseRef": "head"}}`; `.git/hooks/` contains only default `*.sample` files (`02-readiness.md:65-66`). Plugin `superpowers/hooks/hooks.json` (`SessionStart`) exists on disk but `~/.claude/settings.json:5` has `"enabledPlugins": {}`.
- **Prose rules that should be enforced by a hook / deny rule / linter:**
  1. Git identity (`user.name`/`user.email`), remote (`cgrisetti/procedura`), and `gh auth status` check before commit/push (`~/.claude/CLAUDE.md:18-22`, `SWARM_EXECUTION_PLAN.md:29`) → `PreToolUse` Bash hook / git `pre-commit`.
  2. Automatic `npm run typecheck` + `npm run check:deck-assets:strict` before commit/stop (`SWARM_EXECUTION_PLAN.md:481,486`) → `Stop` hook / git `pre-commit`.
  3. Banned runtime/UI patterns (`speechSynthesis`, hardcoded `48|96` tile constants, `opacity: 0` modal animations, `as unknown as` sprawl) (`SWARM_EXECUTION_PLAN.md:493-497`, `02-readiness.md:106`) → Biome/ESLint rule + `PostToolUse` check.
  4. Never kill/stop user's local server on port `:3001` (`procedura-live-test-recipe.md:13`, `SWARM_EXECUTION_PLAN.md:503`) → `PreToolUse` deny rule.
  5. Track owned-files boundary (`track-worker.md:12`) → `PreToolUse` Edit/Write guard during swarm runs.

#### C2. Permissions — **L0**
- **Allowlist / denylist:** None configured in `.claude/settings.json:1-5` (no safe read-only command allowlist, no deny rules for `.env` reads, `git push --force`, or port `3001` kills). No blanket bypass (`--dangerously-skip-permissions`) found in committed settings.
- **Repeated permission denials / sandbox blocks (from `ai-audit/index.json` + digests):**
  - **164 total denials** across **16 of 31 sessions** (all 164 occurred in Antigravity: **145** sandbox blocks + **19** permission/path denials; 0 in Claude Code).
  - Worst sessions: `3b9cc684` (39 denials), `03d9c8f4` (27), `dd662fbb` (22), `f1331986` (18), `c0934c6d` (12), `3ea3ffe1` (11), `405cf39e` (9), `da48cac4` (7).
  - Top commands hitting repeated denials: `run_command:npx` (**62**), `run_command:npm` (**28**), `run_command:git` (**16**), `run_command:ls` (**7**), `run_command:grep` (**5**), `run_command:rg` (**4**).

#### C3. Subagents / Custom Agents — **L2**
- **Consistent active use:** **200** subagent/swarm calls across 31 sessions (**139** Antigravity swarm workers + **61** Claude Code subagents — `01-extract-summary.md:21`).
- **Role & model tiering:** `.claude/agents/track-worker.md:1-15` pins cheaper `model: sonnet` + `isolation: worktree` for bounded implementation; `.claude/agents/spec-verifier.md:1-16` pins `model: opus` + read-only tools (`Read, Glob, Grep, Bash`) for independent verification.
- **Why L2 (not L3):** `.claude/agents/` failed to register mid-session during Wave 4 (`WAVE4_RUN_REPORT.md:23`), definitions are Claude-only (not shared with Antigravity), and Waves 5–7 reverted to ad-hoc inline `/swarm` prompts.

#### C4. MCP and Tools — **L1**
- **Configured MCP servers (`ai-audit/inventory.json:155-172`):**
  1. `meshy_meshy` (`~/.gemini/antigravity/mcp/meshy_meshy`, Antigravity): **14** tool definitions, **~1,066** startup tokens. Used in 3+ sessions for 3D generation (note: `da48cac4` flagged it lacks rigging/animation endpoints).
  2. `cryptid-atlas` (`~/.claude.json#mcpServers.cryptid-atlas`, Claude Code): unrelated personal project server, **0** uses in Procedura, loaded globally in every Claude Code session (exact tool count unexposed in `.claude.json` static scan; ~300–800 est. tokens when connected).
- **Gaps:** No repo `.mcp.json` scoping/pinning MCPs to Procedura; no batched/deferred tool loading configured; CLI scripts (`tsx`, `npm`, `node tools/...`) are appropriately preferred for build/test/asset checks.

#### C5. Session Hygiene — **L1**
- **Quantitative signals (`ai-audit/index.json`, 31 top-level sessions):**
  - **Mega sessions (`span_days > 2`):** **3** — `925b24a1` (6.39d), `03d9c8f4` (2.72d), `dd662fbb` (2.68d).
  - **Multi-compaction sessions (`compactions > 1`):** **5** (14 compactions total) — `03d9c8f4` (3), `dd662fbb` (3), `3b9cc684` (2), `f307f202` (2), `130593e0` (2). Peak context reached **722,601** (`9a36d72c`), **668,358** (`d58c6ffe`), **660,998** (`d78044ee`), and **516,340** (`03d9c8f4`) tokens.
  - **Mid-session model switches (`>1` model):** **12 / 31 sessions (38.7%)**, up to **7 models** in `dd662fbb` (`claude-opus-5-5-high` + 6 Gemini 4 tiers) and **6 models** in `3b9cc684`.
  - **Restarts:** **8** restarts across **7** sessions (`da48cac4` had 2; `3b9cc684`, `03d9c8f4`, `dd662fbb`, `925b24a1`, `933ea4aa`, `f0643254` had 1 each).
  - **Cross-repo session bleed:** `9a36d72c` (7,211 lines, 69 subagents) mixed Procedura and `/Users/claygrisetti/Projects/AcreMind` turns, and `063cd277` (AcreMind contract 0.4.3) was filed under Procedura's Claude project dir (`00-sources.md:106-107`).
  - **Manual phase clears:** `/compact` was invoked only **2** times total across 31 sessions.

#### C6. Background / Automation — **L0**
- **Current state:** Zero CI workflows (`.github/workflows/` absent), zero headless/scheduled agent routines (`02-readiness.md:67`).
- **Appropriateness for current level:** **Appropriate to keep at L0 for now.** Until deterministic CI (`typecheck` + `test` + `build` + lint), root `AGENTS.md`, and local hooks reach L2, headless background agents would compound doc/code drift and risk unreviewed commits to `main`.

#### C7. Portability — **L0**
- **Dual-harness reality:** Both **Antigravity** (22 top-level + 139 child sessions, primary) and **Claude Code** (9 top-level + 90 subagent sessions, secondary) actively build Procedura (`00-sources.md:14-15`).
- **Zero shared harness layer:** No `AGENTS.md` or `.agents/skills/` exists. `.claude/{settings.json,launch.json,agents/*}` and `~/.claude/projects/.../memory/procedura-live-test-recipe.md` work only in Claude Code, while Antigravity relies on built-in `/swarm` and `meshy_meshy`. Users manually copy-pasted identical audit prompts across harnesses (`933ea4aa` vs `d78044ee`).

---

### D. SDLC Workflow

#### D1. Plan — **L1**
- **What works:** `docs/context/` establishes a clear precedence hierarchy (`SWARM_EXECUTION_PLAN.md:6`), locked Q&A (`ANSWERS_LOCKED.md`), gap IDs (`GAP_MATRIX.md`), and non-goals (`REJECTED_IDEAS.md`).
- **Gaps:** No reusable ticket/spec/PR template (`.github/` absent); **0** Given/When/Then acceptance criteria (`02-readiness.md:164`); plans are massive multi-track waves (544L, 91 files in Wave 4) rather than PR-sized specs; committed plans stopped at Wave 4 despite Waves 5–7 landing.

#### D2. Implement — **L1**
- **What works:** Wave 4 enforced locked specs, fresh-context worktree tracks (`WAVE4_RUN_REPORT.md:10-12`), and zero test weakening (**0** deleted tests, **0** weakened assertions across 115 commits — `02-readiness.md:149-151`).
- **Gaps:** Not consistent outside Wave 4 — commit sizes are huge (median **1,172 LOC**, mean **1,598 LOC**, max **22,535 LOC** / **98 files** — `00-sources.md:121-122`); scope deviations were logged only in `WAVE4_RUN_REPORT.md:15-24`; mega-sessions routinely accumulated 500k–722k tokens without fresh-context resets.

#### D3. Verify — **L1**
- **What works:** `SWARM_EXECUTION_PLAN.md:477-527` defines a tiered verification ladder (typecheck → unit tests → grep guards → build → live browser checks) and Wave 4 used an independent Opus verifier (`WAVE4_RUN_REPORT.md:4,13`).
- **Gaps:** Only **14 of 31 sessions (45.2%)** had a verify signal after the last edit (11/22 Antigravity, 3/9 Claude Code — `01-extract-summary.md:22`); `render.yaml:6` deploy build omits `npm run test`; `WAVE4_RUN_REPORT.md:25-28` explicitly left full-match `TILE_SIZE 64` and telemetry ACs unverified; no standardized per-AC receipt format is required across sessions.

#### D4. Review — **L1**
- **What works:** Independent read-only AI audit (`spec-verifier.md` / Opus `Plan` agent) caught real Wave 4 defects fixed in `99b503a` (`WAVE4_RUN_REPORT.md:4,13`).
- **Gaps:** No CI check layer, no PR review workflow (commits auto-deploy straight from `main` — `DESIGN_BIBLE.md:142`), no diff-only severity-ranked length-limited review rubric, and no risk-tier routing (e.g. `shared/protocol.ts` / `GameRoom.ts` vs CSS/art).

#### D5. Feedback — **L1**
- **What works:** `procedura-live-test-recipe.md` captured hard-won browser debugging gotchas across Nov 22–26, and `REJECTED_IDEAS.md` codifies 46 lines of architectural anti-patterns.
- **Gaps:** Learnings stay trapped in Claude-only memory instead of shared `AGENTS.md`/skills; recurring friction (**27** correction turns, **8** restarts, **164** permission denials) is neither logged nor converted into hooks/guardrails.

---

### E. Security

#### E1. Lethal Trifecta — **L1**
- **Repo agents:** `.claude/agents/{track-worker,spec-verifier}.md` operate strictly on local repo files/commands (no untrusted external input + external side-effect combination).
- **Named user-global skills / MCPs creating latent trifecta exposure in the same harness:**
  1. `call-grade` (`~/.claude/skills/call-grade/SKILL.md`, `inventory.json:181`): ingests external Fathom call transcripts (untrusted third-party input) + accesses internal Notion Sales Pipeline + writes results to Notion.
  2. `daily-standup` (`~/.claude/skills/daily-standup/SKILL.md`, `inventory.json:193`): ingests external Slack/Notion feeds + reads internal Sales Dashboard (partially mitigated by prose rule *"Never posts to Slack"*, not a technical deny rule).
  3. `publish-to-notion` (`~/.claude/plugins/synced/.../delivery/skills/publish-to-notion/SKILL.md`) & `add-client-skill-to-index` (`inventory.json:673`): reads external/client artifacts + writes to Notion / shared GitHub archive.
  4. `meshy_meshy` MCP (`~/.gemini/antigravity/mcp/meshy_meshy`): external API upload/generation available inside Antigravity sessions that also hold local repo + `.env` read access.

#### E2. Supply Chain — **L1**
- **Npm dependencies:** Pinned via `package-lock.json`.
- **Agent extensions & MCPs (unpinned):** 44 synced Claude plugin manifests (311 skills) under `~/.claude/plugins/synced/` and 2 user-global MCP servers (`meshy_meshy`, `cryptid-atlas`) have no repo-level `.mcp.json` or lockfile pinning versions/digests.

#### E3. Secrets — **L0**
- **Locations with plaintext secrets, tokens, or personal emails (values `[REDACTED]`):**
  1. `~/.claude/settings.json:3` — plaintext `env.TRANSCRIPT_MACHINE_API_TOKEN` (`[REDACTED]`).
  2. `docs/context/SWARM_EXECUTION_PLAN.md:29` — personal email (`[REDACTED]`) committed in a tracked repo file (`ceee2bf`).
  3. `~/.claude/CLAUDE.md:10,15,16` — work and personal email addresses (`[REDACTED]`).
  4. `.env` (repo root, gitignored via `.gitignore:9`) — contains `ELEVENLABS_API_KEY` (`[REDACTED]`) and 4 TTS vars (`02-readiness.md:58`); readable by any coding agent without a harness deny rule.
  5. **Historical session transcripts:** Phase 1 extractor redacted **15** secret/PII occurrences across **7** session digests (`[REDACTED]`), confirming sensitive values have entered local agent logs.

---

### F. Measurement

#### F1. Visibility & Harness Metrics — **L0**
- **What exists:** In-game match telemetry (`server/src/telemetry/MatchTelemetryRecorder.ts`, `/api/telemetry/matches`) tracks gameplay pacing, not agent/engineering performance.
- **What's missing (all 6 core metrics):**
  - Sessions/week (split across Antigravity SQLite DB and Claude JSONLs)
  - Skill invocations & unused-skill bloat
  - Correction rate (`27` corrections / `204` human turns = `13.2%`, visible only via this one-off audit)
  - Tokens/cost per merged PR (no PR workflow; raw token counts buried in transcripts)
  - Cycle time (no ticket/PR timestamps)
  - Agent-caused defects / reverts (Antigravity omits `Co-Authored-By` trailers, so only 28/115 = 24.3% of commits are explicitly attributed — `00-sources.md:116-119`)
- **Cheapest way to get it:** Reuse `ai-audit/scripts/extract.py` (stdlib-only, already built in Phase 1) as a weekly local command (`npm run audit:harness` or a weekly `/schedule` job) that appends a 1-table delta to a gitignored `ai-audit/metrics-log.md` (sessions/wk, correction rate, verify-after-edit %, permission denials, top skills, median commit LOC, reverts), and standardize commit trailers/prefixes across both Antigravity and Claude Code so agent-authored commits are attributable.
