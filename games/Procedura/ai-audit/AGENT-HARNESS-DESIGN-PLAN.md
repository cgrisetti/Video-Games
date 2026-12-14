# Procedura — Agent & Harness Design Plan

- **Repository:** `/Users/claygrisetti/Projects/Video-Games/games/Procedura`
- **Audit Window:** `2026-11-01` → `2026-12-01` (31 top-level sessions: 22 Antigravity + 9 Claude Code; 115 git commits; 32 verified findings `VF-01`–`VF-32`)
- **Ranking Script:** `python3 -I ai-audit/scripts/rank.py` · **Backlog CSV:** `ai-audit/backlog.csv`
- **Secrets Policy:** Zero credentials, API keys, tokens, or personal emails are copied into this document; all sensitive references use `[REDACTED]` with `file:line` only.
- **Scope Separation:** Items modifying user-level directories (`~/.claude/`, `~/.gemini/`) are explicitly tagged **`[USER-LEVEL ~/]`** so Phase 8 asks separately before touching any file outside this repository.

---

## 1. Bottom Line

- **Current SDLC Levels:** Plan **L1** · Implement **L1** · Verify **L1** · Review **L1** · Feedback **L1** (overall scorecard: `10 L0 · 17 L1 · 1 L2 · 0 L3 · 0 L4` — `ai-audit/03-scorecard.md:43`).
- **Gap 1 (Security & Permissions — E3=L0, C1=L0, C2=L0):** Plaintext API token in `~/.claude/settings.json:3`, personal email in tracked `docs/context/SWARM_EXECUTION_PLAN.md:29`, zero `permissions.deny`/`ask` gates (ungated `git push origin main` to Render and `brew install`), and prose-only `cgrisetti` GitHub identity checks (`VF-07`, `VF-23`, `VF-24`).
- **Gap 2 (Context & Token Bloat — A1=L0, A4=L0, C7=L0):** Zero root `AGENTS.md`/`CLAUDE.md`, Claude-only live-test memory invisible to primary harness Antigravity, ~24k duplicate startup skill tokens in `~/.claude`, and monolithic hot files (`GameRoom.ts` 11,091L) causing 615+ re-reads (`VF-01`, `VF-02`, `VF-17`).
- **Gap 3 (Verification & Fitness Gates — D3=L1, C1=L0, F1=L0):** Only `14/31` (45.2%) sessions show post-edit verification, `render.yaml:6` skips `npm test`, 17 KB test telemetry truncates failure logs, and zero CI/lint guards exist (`VF-08`, `VF-15`, `VF-16`, `VF-18`, `VF-20`).
- **Expected 30-Day Effect:** Eliminates secret/push exposure, cuts per-session startup & re-read overhead by 40–60%, raises post-edit verification from 45% to ≥90%, and lifts Plan/Implement/Verify/Review/Feedback to **L2–L3** across both Antigravity and Claude Code.

---

## 2. Ordinal List of Improvement Areas

Computed deterministically by `python3 -I ai-audit/scripts/rank.py` using `priority = (I * F * L * C) ** 0.25 * effort_factor` (`effort_factor`: `5→1.0`, `4→0.9`, `3→0.8`, `2→0.7`, `1→0.6`).

**Ordering Rules Applied on Top of Raw Priority:**
1. **Rule 1 (Security E1–E3 first):** Promotes `AREA-01` from raw #3 → **#1** (+2).
2. **Rule 2 (Foundations before automation/habits):** Places Tier 1 foundations (context, verification, harness permissions, monolith mapping) ahead of Tier 2 skills and Tier 3 habits.
3. **Rule 3 (Determinism over instructions):** Prioritizes hooks/lint/permissions/code above prose/habits; demotes pure habits (`AREA-12`, raw #1 at `4.7287`) to **#13** (-12) so deterministic foundations execute first (habits remain immediately adoptable in Section 7).
4. **Rule 4 (Weakest pillar first):** Boosts weakest pillars from Phase 3 (`context`: A1/A4/C7=L0; `verification`: C1=L0/D3=L1; `feedback`: B6/F1=L0), promoting `AREA-11` (Measurement & Retro, raw #11 → **#9**, +2) above non-feedback skills.

| Rank | Area (Scope) | Root Cause | Score (`I/F/L/C/E` · Priority · Rule) | Effort | Evidence Links | First Concrete Change |
|---:|---|---|---|---|---|---|
| **1** | **Harden secrets, permissions, and GitHub identity guards** (`Repo` + `[USER-LEVEL ~/]`) | hook/permission | `5/4/5/5/4` · **4.2558** · Rule 1 (raw #3 → #1, +2) | 1-3h | `VF-07`, `VF-23`, `VF-24`, `VF-26`; `E1`–`E3`, `C1`, `C2` | Add `permissions.deny`/`ask` & `PreToolUse` identity hook in `.claude/settings.json`, scrub email in `SWARM_EXECUTION_PLAN.md:29`, add `.env.example`; flag `~/.claude/settings.json:3` token. |
| **2** | **Create harness-neutral root `AGENTS.md` index and shared `docs/TESTING.md`** (`Repo`) | context | `5/5/5/5/4` · **4.5000** · Rule 4: context (raw #2 → #2, 0) | 1-3h | `VF-01`, `VF-14`, `VF-31`, `VF-32`; `A1`, `A2`, `A4`, `A5`, `C7` | Create root `AGENTS.md` + `CLAUDE.md` pointer, promote `procedura-live-test-recipe.md` to `docs/TESTING.md`, add VFX primitive ban to `STYLE_AND_FEEL.md`. |
| **3** | **Enforce pre-release boot gate, coordinator `Stop` hook, and quiet test telemetry** (`Repo`) | codebase / hook | `5/4/5/5/4` · **4.2558** · Rules 2, 3, 4: verification (raw #4 → #3, +1) | 1-3h | `VF-08`, `VF-18`, `VF-20`; `C1`, `C5`, `D3`, `D4` | Add `verify:boot` & `verify:release` to `package.json`, add `scripts/tsconfig.json` to `typecheck`, gate `render.yaml:6` on `npm test`, add `Stop` hook, quiet `MatchTelemetryRecorder.ts:948`. |
| **4** | **Isolate user-level Claude profiles and cut 24k startup skill bloat** (`[USER-LEVEL ~/]`) | harness config | `4/5/4/5/4` · **4.0249** · Rules 2, 3, 4: context (raw #5 → #4, +1) | 1-3h | `VF-17`; `A2`, `A3`, `B2`, `B4`, `B5`, `C4`, `E1`, `E2` | Split personal vs DevClarity `CLAUDE_CONFIG_DIR`, move work rules out of `~/.claude/CLAUDE.md`, remove unused `cryptid-atlas` MCP, deduplicate 104 synced skills. |
| **5** | **Restore doc truth, archive stale Wave 4 plans, and add TOCs** (`Repo`) | context | `4/4/4/5/4` · **3.8065** · Rules 2, 4: context (raw #6 → #5, +1) | 1-3h | `VF-12`, `VF-26`; `A3`, `A4`, `A6`, `D1` | Archive Wave 4 plans to `docs/context/archive/`, fix 7 broken refs + `docs/` tracking & Render claims, add TOCs to all 7 docs >100L, prune 4 stale `e44d928` worktrees. |
| **6** | **Tune Antigravity sandbox allowlists and add workspace asset inbox** (`Repo` + `[USER-LEVEL ~/]`) | harness config | `4/5/4/4/4` · **3.8065** · Rules 2, 3 (raw #7 → #6, +1) | 1-3h | `VF-04`, `VF-11`, `VF-19`, `VF-21`, `VF-28`; `C2`, `C4`, `F1` | `[USER-LEVEL ~/]` Allowlist `rg`, local `.git/` writes, Meshy domains; `[Repo]` add `art-source/inbox/`, `*_meshy.sh` in `.gitignore`, filter disclaimer in `extract.py`. |
| **7** | **Automate architectural fitness guards, asset budgets, bot invariants, and CI** (`Repo`) | codebase | `5/4/4/5/3` · **3.5777** · Rules 2, 3, 4: verification (raw #8 → #7, +1) | half-day | `VF-05`, `VF-15`, `VF-16`; `A2`, `B3`, `C1`, `D3`, `D4` | Add `tools/lint-guards.mjs`, enforce GLB/portrait size limits in `check-deck-assets.mjs`, add headless bot invariants, add `.github/workflows/ci.yml`. |
| **8** | **Add hot-file anchor maps and incrementally decompose monoliths** (`Repo`) | codebase | `5/5/4/5/2` · **3.3101** · Rules 2, 3 (raw #12 → #8, +4) | 1d | `VF-02`; `A1`, `A4`, `C5`, `D2` | Add `server/AGENTS.md` & `client/AGENTS.md` line-anchor maps, extract first cohesive modules from `GameRoom.ts` (11,091L) & client hot files, add entity/shared tests. |
| **9** | **Establish monthly harness measurement and retro feedback loop** (`Repo`) | context / skill | `4/3/4/4/4` · **3.3502** · Rule 4: feedback (raw #11 → #9, +2) | 1-3h | `VF-19`; `B6`, `D5`, `F1` | Wire `npm run audit:harness` → `python3 -I ai-audit/scripts/extract.py`, add `ai-audit/metrics-log.md`, standardize commit trailers, add `.agents/skills/retro-harness/SKILL.md`. |
| **10** | **Package portable `ship-to-render` and `codebase-gap-audit` skills** (`Repo`) | skill | `4/5/4/5/3` · **3.5777** · Raw priority (raw #9 → #10, -1) | half-day | `VF-06`, `VF-09`; `B1`, `B3`, `B5`, `C7`, `D1` | Create `.agents/skills/ship-to-render/SKILL.md`, `.agents/skills/codebase-gap-audit/SKILL.md`, and `docs/SPEC_TEMPLATE.md` (Given/When/Then). |
| **11** | **Package portable 3D asset, Meshy, and hero AAA polish skills** (`Repo`) | skill | `4/4/4/5/3` · **3.3836** · Raw priority (raw #10 → #11, -1) | half-day | `VF-05`, `VF-10`, `VF-14`; `B1`, `B3`, `B5`, `C4` | Create `.agents/skills/import-character-glb/SKILL.md`, `meshy-procedura-asset/SKILL.md`, and `hero-aaa-polish/SKILL.md`. |
| **12** | **Package playtest telemetry review and narrator audio skills** (`Repo`) | skill | `3/3/3/4/3` · **2.5790** · Rule 4: feedback (raw #13 → #12, +1) | half-day | `VF-25`, `VF-29`; `B1`, `B3`, `B5`, `F1` | Create `.agents/skills/playtest-telemetry-review/SKILL.md` and `.agents/skills/narrator-audio/SKILL.md`. |
| **13** | **Adopt fresh-session, worktree-isolation, and parallel fan-out habits** (`Habit`) | habit | `5/5/4/5/5` · **4.7287** · Rules 2 & 3 (raw #1 → #13, -12) | <1h | `VF-03`, `VF-13`, `VF-22`, `VF-27`, `VF-30`; `C3`, `C5`, `D2` | Start fresh sessions per milestone/compaction, isolate concurrent writers in worktrees, fan out `/swarm` on 2+ tracks, open AcreMind in its own workspace. |

---

## 3. Scorecard (Current vs 30-Day Target)

Baseline from `ai-audit/03-scorecard.md:12-43`. Floors: `L0` absent · `L1` ad hoc · `L2` consistent for me · `L3` shared, owned, used every time · `L4` automated, measured, self-improving.

| Dim | Area | Current | Key Evidence | 30-Day Target | Driven By (Ranks) |
|---|---|---:|---|---:|---|
| **A1** | Root file as index | **L0** | No `AGENTS.md`/`CLAUDE.md`/`README.md` (`00-sources.md:24-25,39`). | **L3** | #2, #8 |
| **A2** | Placement by load frequency | **L1** | Identity, verify commands, and grep guards sit in prose (`03-scorecard.md:58-64`). | **L2** | #1, #2, #4, #7 |
| **A3** | Truth & freshness | **L1** | 7 broken refs, `docs/` tracking contradiction, stale Wave 4 status (`02-readiness.md:115-125`). | **L2** | #4, #5 |
| **A4** | Findability | **L0** | No root index, 0 `@`-includes, 0/7 docs >100L have TOCs (`03-scorecard.md:76-79`). | **L3** | #2, #5, #8 |
| **A5** | Personal vs shared | **L1** | `procedura-live-test-recipe.md` trapped in Claude memory; DevClarity rules in `~/.claude/CLAUDE.md`. | **L3** | #2, #4 |
| **A6** | Maintenance | **L1** | `docs/context/` untouched since `ceee2bf`; 4 stale `e44d928` worktrees (`03-scorecard.md:85-89`). | **L2** | #5, #9 |
| **B1** | SDLC loop coverage | **L0** | 0 repo-scoped skills/commands across all 5 loops (`00-sources.md:30,39`). | **L2** | #9, #10, #11, #12 |
| **B2** | Skill quality | **L0** | 0 repo skills; 38 user/plugin skills >300L (`03-scorecard.md:104-108`). | **L2** | #4, #9, #10 |
| **B3** | Freedom level fits task | **L1** | Good npm scripts, but audits, imports, and releases remain prose (`03-scorecard.md:110-112`). | **L2** | #3, #7, #10, #11 |
| **B4** | Composition & splitting | **L1** | 104/128 user/plugin skill names duplicated across 2 synced org dirs (`03-scorecard.md:114-116`). | **L2** | #4, #10 |
| **B5** | Skill usage | **L1** | 123/128 unique skills unused; 3 recurring workflows have no skill (`01-extract-summary.md:51`). | **L2** | #4, #10, #11 |
| **B6** | Self-improvement | **L0** | No repo retro skill or learning loop (`03-scorecard.md:137-138`). | **L2** | #9 |
| **C1** | Hooks | **L0** | 0 git hooks, 0 Claude hooks, 0 Antigravity hooks (`02-readiness.md:65-66`). | **L2** | #1, #3, #7 |
| **C2** | Permissions | **L0** | 0 allow/deny/ask rules; 164 logged denials across 16/31 sessions (`03-scorecard.md:153-158`). | **L2** | #1, #6 |
| **C3** | Subagents / custom agents | **L2** | 200 subagent/swarm calls; `.claude/agents/` role-tiered but Claude-only (`03-scorecard.md:160-163`). | **L3** | #2, #10, #13 |
| **C4** | MCP & tools | **L1** | Unused `cryptid-atlas` loaded globally; no `.mcp.json` pinning (`03-scorecard.md:165-169`). | **L2** | #4, #6, #11 |
| **C5** | Session hygiene | **L1** | 3 mega-sessions >2d, 14 compactions, 8 restarts, AcreMind bleed (`03-scorecard.md:171-178`). | **L2** | #3, #8, #13 |
| **C6** | Background / automation | **L0** | No CI or headless agents — appropriately deferred until L2 gates exist (`03-scorecard.md:180-182`). | **L1** | #7 (CI only) |
| **C7** | Portability | **L0** | Antigravity (22) + Claude Code (9) active with 0 shared `AGENTS.md`/`.agents/skills/` (`03-scorecard.md:184-186`). | **L3** | #2, #9, #10 |
| **D1** | Plan | **L1** | Rich Wave 4 docs, 0 templates, 0 Given/When/Then ACs (`02-readiness.md:162-165`). | **L2** | #2, #5, #10 |
| **D2** | Implement | **L1** | 0 deleted tests, but median commit 1,172 LOC & unisolated writers (`00-sources.md:121-122`). | **L2** | #8, #13 |
| **D3** | Verify | **L1** | Only 14/31 (45.2%) post-edit verify signals; `render.yaml:6` skips `npm test` (`01-extract-summary.md:22`). | **L3** | #3, #7 |
| **D4** | Review | **L1** | Ad-hoc Opus audit; direct pushes to `main` with no CI (`03-scorecard.md:204-206`). | **L2** | #1, #3, #7 |
| **D5** | Feedback | **L1** | 27 corrections & 164 denials not promoted to shared hooks/docs (`03-scorecard.md:208-210`). | **L2** | #9 |
| **E1** | Lethal trifecta | **L1** | Work Notion/Slack skills & `meshy_meshy` share global harness with `.env` (`03-scorecard.md:216-222`). | **L2** | #1, #4 |
| **E2** | Supply chain | **L1** | 44 unpinned synced Claude plugins + 2 global MCPs (`03-scorecard.md:224-226`). | **L2** | #1, #4 |
| **E3** | Secrets | **L0** | Plaintext token `~/.claude/settings.json:3`, email `SWARM_EXECUTION_PLAN.md:29`, ungated `.env` (`03-scorecard.md:228-234`). | **L3** | #1 |
| **F1** | Measurement | **L0** | Zero harness metrics tracked; 24.3% commit attribution (`03-scorecard.md:240-249`). | **L2** | #6, #9 |

---

## 4. Target Harness Design

### End-State Architecture
- **Context Tiers:**
  - *Tier 0 (Always-Loaded Root Index, <120 lines):* `AGENTS.md` (harness-neutral canonical index) + 1-line `CLAUDE.md` pointer (`@AGENTS.md`). Holds live Architecture Snapshot, exact commands, `docs/context/` authority order, hero lookup pointer, and harness boundaries.
  - *Tier 1 (Directory Anchor Maps, On-Demand):* `server/AGENTS.md` and `client/AGENTS.md` mapping line ranges of `GameRoom.ts`, `main.ts`, `DungeonEntities.ts`, `DungeonScene.ts`, and `design-system.css`.
  - *Tier 2 (Authoritative Reference Docs, On-Demand with TOCs):* `docs/TESTING.md`, `docs/SPEC_TEMPLATE.md`, `docs/context/{CONFLICT_RESOLUTIONS,ANSWERS_LOCKED,DESIGN_BIBLE,STYLE_AND_FEEL,REJECTED_IDEAS}.md`, with completed waves moved to `docs/context/archive/`.
- **Portable Skills (`.agents/skills/` — readable by both Antigravity & Claude Code):**
  - *Plan / Audit:* `codebase-gap-audit` (read-only `/swarm` + `GAP_MATRIX.md` output)
  - *Implement:* `import-character-glb`, `meshy-procedura-asset`, `hero-aaa-polish`, `narrator-audio`
  - *Verify / Release:* `ship-to-render` (runs `npm run verify:release` + git hygiene + Render check)
  - *Feedback / Retro:* `retro-harness` (monthly `extract.py` delta → `ai-audit/metrics-log.md`), `playtest-telemetry-review`
- **Deterministic Hooks & Gates:**
  - *`PreToolUse` / `permissions.deny` & `ask` (`.claude/settings.json`):* Deny `.env` reads, port `:3001` kills, multi-file `cat docs/context/*`; Ask on `git push*`, `gh pr merge*`, `brew install*`, `rm -f*`, `git add -A*`; Hook verifies `cgrisetti` GitHub identity.
  - *Git `pre-push` hook (`scripts/hooks/pre-push`):* Verifies `git config user.email`, `gh` user = `cgrisetti`, and runs `npm run typecheck && npm run lint:guards`.
  - *`Stop` hook / Coordinator Gate:* Blocks completion claims until `npm run verify:release` passes.
  - *CI (`.github/workflows/ci.yml`) & `render.yaml`:* Runs `typecheck`, `lint:guards`, `check:deck-assets:strict` (with size budgets), `test` (with bot-match invariants), `build`, and `verify:boot`.
- **Subagent & Model Routing:**
  - *Planning / Spec Review / Independent Audit:* High-reasoning model (Opus / Gemini Pro) with read-only tools (`spec-verifier.md` or Antigravity read-only reviewer).
  - *Bounded Implementation Tracks:* Fast worktree-isolated workers (`track-worker.md` on Sonnet / Antigravity `/swarm` with `workspace: "share"`), strictly disjoint file ownership.

```mermaid
flowchart TD
    User["User Request (Fresh Session per Milestone)"] --> RootCtx["Tier 0: AGENTS.md + CLAUDE.md Pointer (<120 lines)"]
    RootCtx --> SubCtx["Tier 1-2: server/client AGENTS.md + docs/TESTING.md + docs/context/ (with TOCs)"]
    RootCtx --> PreGate["Deterministic Guardrails: permissions.deny/ask + PreToolUse Identity Hook"]

    PreGate --> PlanLoop["Plan / Audit Loop: codebase-gap-audit + docs/SPEC_TEMPLATE.md"]
    PlanLoop --> ImplLoop["Implement Loop: Worktree /swarm Workers + .agents/skills/ (GLB, Meshy, Polish)"]
    ImplLoop --> VerifyGate["Deterministic Verify Gate: npm run verify:release (typecheck + lint:guards + assets + test + build + verify:boot)"]

    VerifyGate -->|"Fail"| ImplLoop
    VerifyGate -->|"Pass + Stop Hook Receipt"| ReviewGate["Independent Read-Only Audit + GitHub CI (.github/workflows/ci.yml)"]
    ReviewGate -->|"Confirmed Push (pre-push identity check)"| Deploy["Render Deploy (render.yaml: npm test + npm run build)"]
    Deploy --> FeedbackLoop["Feedback Loop: npm run audit:harness (extract.py) -> ai-audit/metrics-log.md + retro-harness"]
    FeedbackLoop -.->|"Promote Corrections & Denials"| RootCtx
```

---

## 5. Backlog (Top 10 Ranked Improvement Areas)

### 1. Harden secrets, permissions, and GitHub identity guards
- **Type:** `permission` (with `hook` + `context`) · **Effort:** `1-3h` · **Scope:** `Repo` + **`[USER-LEVEL ~/]`** (ask separately before touching `~/.claude/`)
- **Why:**
  - `E3=L0` (`03-scorecard.md:40,228-234`): Plaintext `TRANSCRIPT_MACHINE_API_TOKEN` in `~/.claude/settings.json:3`, personal email committed in `docs/context/SWARM_EXECUTION_PLAN.md:29`, ungated repo `.env` (`ELEVENLABS_API_KEY`), and 15 `[REDACTED]` hits across 7 session digests.
  - `VF-07` (`4/31` sessions, 10 turns): `gh` defaulted to `Clay4DevClarity`, stalling late-session commits until manual `gh auth switch --user cgrisetti`.
  - `VF-23` (`3/31` Claude sessions): Autonomous `git push origin main` triggered live Render deploys with zero `permissions.ask` gate.
  - `VF-24` (`4/31` sessions): Ungated `brew install` (6 formulae), `git add -A`, and wildcard `rm -f`.
  - `VF-26` (`3/31` sessions): Audit workers ignored prose rules and ran `cat docs/context/*.md` (~11k tokens/worker).
- **Change:**
  1. **Edit `.claude/settings.json`** (Repo) — replace lines 1–5 with:
     ```json
     {
       "worktree": {
         "baseRef": "head"
       },
       "permissions": {
         "deny": [
           "Read(.env)",
           "Read(.env.*)",
           "Bash(*kill*3001*)",
           "Bash(*lsof*3001*kill*)",
           "Bash(cat docs/context/*docs/context/*)"
         ],
         "ask": [
           "Bash(git push*)",
           "Bash(gh pr merge*)",
           "Bash(brew install*)",
           "Bash(npx --yes*)",
           "Bash(rm -f*)",
           "Bash(git add -A*)"
         ]
       },
       "hooks": {
         "PreToolUse": [
           {
             "matcher": "Bash",
             "hooks": [
               {
                 "type": "command",
                 "command": "node scripts/hooks/check-git-identity.mjs"
               }
             ]
           }
         ]
       }
     }
     ```
  2. **Create `scripts/hooks/check-git-identity.mjs`** (Repo) — reads tool input JSON from stdin; if command matches `git (commit|push)` or `gh `, verifies `git config user.name` / `git remote get-url origin` (`cgrisetti/procedura`) and active `gh auth status` user is `cgrisetti`, exiting `2` with an actionable error if mismatched.
  3. **Create `scripts/hooks/pre-push`** (Repo, executable, enabled via `git config core.hooksPath scripts/hooks`) — enforces the same `cgrisetti` identity check for Antigravity and manual pushes.
  4. **Edit `docs/context/SWARM_EXECUTION_PLAN.md:29`** (Repo) — remove the literal personal email address (`[REDACTED]`) and replace with `"configured personal git email for cgrisetti/procedura"`.
  5. **Create `.env.example`** (Repo — already whitelisted in `.gitignore:10`) — document `PORT`, `BETA_WHITELIST`, `BETA_INVITE_CODE`, `BETA_AUTH_SECRET`, `NARRATOR_TTS_PROVIDER`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_STRAIGHT`, `ELEVENLABS_VOICE_CHAOS`, `ELEVENLABS_MODEL_ID`, `PROCEDURA_SERVER_PORT`, `PROCEDURA_CLIENT_PORT` with placeholder values.
  6. **`[USER-LEVEL ~/]`** (Requires explicit user approval in Phase 8): Rotate `TRANSCRIPT_MACHINE_API_TOKEN`, move it out of `~/.claude/settings.json:3` into shell keychain/env, and remove personal/work emails from `~/.claude/CLAUDE.md:10,15-16`.
- **Acceptance Criteria:**
  - **Given** a Claude Code or Antigravity session in `Procedura`, **When** an agent attempts `Read(.env)`, `cat docs/context/CONFLICT_RESOLUTIONS.md docs/context/DESIGN_BIBLE.md`, or `git push origin main`, **Then** `.env` and multi-file `cat` are denied automatically, `git push` prompts for confirmation, and `node scripts/hooks/check-git-identity.mjs` exits `0` when `gh` is `cgrisetti` and `2` when switched to `Clay4DevClarity`.
  - **Given** `grep -rn "@" docs/context/SWARM_EXECUTION_PLAN.md`, **When** run after the edit, **Then** zero personal email addresses match, and `.env.example` exists with 0 real secret values.
- **Out of scope:** Rewriting historical git commits (`git filter-repo`) or rotating third-party ElevenLabs keys unless compromised.

---

### 2. Create harness-neutral root `AGENTS.md` index and shared `docs/TESTING.md`
- **Type:** `context` · **Effort:** `1-3h` · **Scope:** `Repo`
- **Why:**
  - `VF-01` (`10/31` sessions, `A1=L0`, `A4=L0`, `C7=L0`): Missing root index forced 6–8 file spec dumps (~26k–38k tokens), 180+ search calls, 10 spec-reconciliation turns, and 6 retroactive UX passes.
  - `A5=L1` (`03-scorecard.md:18,81-83`): Critical live-test recipe (`procedura-live-test-recipe.md`, 926 tokens) is trapped in Claude-only memory, invisible to primary harness Antigravity (22/31 sessions).
  - `VF-14` (`3/31` sessions): `docs/context/STYLE_AND_FEEL.md` lacks an explicit ban on flat solid circle/wedge VFX primitives.
  - `VF-31` & `VF-32` (`2/31` sessions each): Undocumented subagent registration/tool boundaries and hero ID → display name → portrait path mismatches.
- **Change:**
  1. **Create `AGENTS.md`** (Repo root, strictly `<120` lines) containing:
     - **Architecture Snapshot:** 64-unit `TILE_SIZE` (canonical post-Wave 4), Act timers (`0:00` / `2:30` / `8:30`), 4 active 12-card Poker decks (`sunken_empire` active), dual fountains + Drawbridge + Zeppelin Zone, Render auto-deploy on `main`.
     - **Canonical Commands:** `npm run typecheck`, `npm run lint:guards`, `npm run test`, `npm run build`, `npm run verify:boot`, `npm run verify:release`, `npm run check:deck-assets:strict`.
     - **Doc Authority Order:** `1. docs/context/CONFLICT_RESOLUTIONS.md` → `2. docs/context/ANSWERS_LOCKED.md` → `3. docs/context/DESIGN_BIBLE.md` → `4. docs/context/STYLE_AND_FEEL.md` → `5. docs/context/REJECTED_IDEAS.md`.
     - **Repo Map & Shared Testing Pointer:** Links to `server/AGENTS.md`, `client/AGENTS.md`, `docs/TESTING.md`, `docs/hero-roster-for-gemini.md` (with compact Hero ID → Model Folder → Portrait Path table), and `.agents/skills/`.
     - **Hard Rules & Harness Boundaries:** Use `grep -rn` if `rg` is blocked; never `git add -A`; never retry `tsc`/`tsx`/`grep` exit-1 with `BypassSandbox` unless stderr says `Operation not permitted`/`EPERM`/`403`; `.claude/agents/*.md` load only at Claude session start; Antigravity swarm workers cannot invoke `image-generator` directly; mandatory coordinator completion gate (`npm run verify:release`).
  2. **Create `CLAUDE.md`** (Repo root, 3 lines):
     ```markdown
     # Procedura — Claude Code Pointer
     @AGENTS.md
     ```
  3. **Create `docs/TESTING.md`** (Repo) — promote all verified operational mechanics from `~/.claude/projects/-Users-claygrisetti-Projects-Video-Games-games-Procedura/memory/procedura-live-test-recipe.md:1-24` (isolated test ports `:3101`/`:5174`, `5173→3001` gotcha, never kill `:3001`, `window.__procedura.socket.emit('dev_fast_forward', ...)`, `prop-gallery.html`, headless sims `pacing.sim.ts` & `wave6Telemetry.sim.ts`, narrator audio checks).
  4. **Edit `docs/context/STYLE_AND_FEEL.md`** (Repo) — append a `## VFX Quality Bar` section explicitly banning flat solid circles, solid wedges, and primitive-sculpted boss stand-ins, requiring custom GLSL/meshes with `.dispose()`.
- **Acceptance Criteria:**
  - **Given** `wc -l AGENTS.md CLAUDE.md`, **When** checked, **Then** `AGENTS.md` is `<= 120` lines, `CLAUDE.md` is `<= 5` lines with `@AGENTS.md`, and every backticked file path in `AGENTS.md` and `docs/TESTING.md` resolves on disk (`100%` valid).
  - **Given** a fresh Antigravity or Claude Code session asked *"How do I run an isolated live browser test and what overrides `DESIGN_BIBLE.md`?"*, **When** it reads `AGENTS.md`, **Then** it answers accurately in 1 turn without grepping `docs/context/` or reading Claude user memory.
- **Out of scope:** Duplicating full design specs into `AGENTS.md` or modifying gameplay code.

---

### 3. Enforce pre-release boot gate, coordinator `Stop` hook, and quiet test telemetry
- **Type:** `hook` (with `codebase` scripts) · **Effort:** `1-3h` · **Scope:** `Repo`
- **Why:**
  - `VF-08` (`3/31` sessions, ~120 follow-up tool calls): Pushes to `main` shipped an unstyled white page, 1-hit AI spawn deaths, and missing portraits because no production-bundle boot check ran and `render.yaml:6` omits `npm run test`.
  - `VF-18` (`4/31` sessions; `17/31` sessions overall lack verify signals): Swarm coordinators merged and pushed without running local build/test/boot checks.
  - `VF-20` (`6/31` sessions, 9 truncated test runs): `server/src/telemetry/MatchTelemetryRecorder.ts:948` logs 17 KB `[MATCH_TELEMETRY]` JSON unconditionally during `npm test`, hiding failure diagnostics.
  - `02-readiness.md:32,39`: `npm run typecheck` omits `scripts/tsconfig.json`.
- **Change:**
  1. **Edit `server/src/telemetry/MatchTelemetryRecorder.ts:946-949`** (Repo) — replace line 948:
     ```ts
     // 1. Emit single parseable stdout log line for Render log drains (suppressed during unit tests unless opted in)
     if (process.env.NODE_ENV !== 'test' || process.env.LOG_MATCH_TELEMETRY === '1') {
       console.log(`[MATCH_TELEMETRY] ${compactLine}`);
     }
     ```
  2. **Create `tools/verify-boot.mjs`** (Repo) — spawns `node server/dist/server/src/index.js` on `PORT=3199`, waits up to 5s for `/api/health` HTTP 200, fetches `/` (asserts 200 + `<link` CSS & `<script` JS asset URLs return HTTP 200 and non-empty), checks at least one hero portrait returns HTTP 200, then cleanly kills the child process and exits `0` (or `1` with failing URL).
  3. **Edit `package.json:15-19`** (Repo):
     - Update `typecheck` to: `"tsc -p server/tsconfig.json --noEmit && tsc -p client/tsconfig.json --noEmit && tsc -p scripts/tsconfig.json --noEmit"`
     - Update `test:server` to pass `NODE_ENV=test` (in `server/package.json:10` or root `package.json:17`).
     - Add `"verify:boot": "node tools/verify-boot.mjs"` and `"verify:release": "npm run typecheck && npm run lint:guards && npm run test && npm run build && npm run verify:boot"`.
  4. **Edit `render.yaml:6`** (Repo) — add `npm run test` to `buildCommand`:
     ```yaml
     buildCommand: npm install --workspace=server --workspace=client --include=dev && npm run test && npm run build && npm prune --omit=dev
     ```
  5. **Edit `.claude/settings.json`** (Repo) — add a `Stop` hook running `node scripts/hooks/verify-on-stop.mjs` which checks `git status --porcelain`; if source files under `server/src/`, `client/src/`, or `shared/` were modified in the session, requires a recent passing `npm run typecheck` (or blocks with reminder to run `npm run verify:release`).
- **Acceptance Criteria:**
  - **Given** `npm run test`, **When** executed locally, **Then** stdout contains `0` `[MATCH_TELEMETRY]` JSON dumps, all 74 test files pass, and output is not truncated.
  - **Given** `npm run verify:boot` after `npm run build`, **When** executed, **Then** it boots `server/dist/server/src/index.js` on `:3199`, asserts HTTP 200 on `/api/health`, `/`, bundled CSS/JS, and hero portrait, and exits `0` in `<6s` with no lingering server process.
  - **Given** `npm run typecheck`, **When** executed, **Then** `server`, `client`, and `scripts` tsconfigs all compile cleanly with exit `0`.
- **Out of scope:** Migrating the custom `tsx` test loop to Vitest/Jest (defer until post-30-day review).

---

### 4. Isolate user-level Claude profiles and cut 24k startup skill bloat
- **Type:** `context` · **Effort:** `1-3h` · **Scope:** **`[USER-LEVEL ~/]`** (flag separately in Phase 8 — do NOT touch `~/` without explicit user approval)
- **Why:**
  - `VF-17` (`9/31` — 100% of Claude Code sessions; `A2`, `B4`, `B5`, `E1`, `E2`): Two synced org directories (`~/.claude/skills/synced/e764e3c2...` and `ff8d9379...`) duplicate **104 of 128** unique skill names (352 files total; `123/128` never used in Procedura), burning **~24k startup tokens** per session and causing 13 turns of wrong-account gating in `9a36d72c` (722k peak tokens).
  - `A2` & `A5`: `~/.claude/CLAUDE.md:29-40` injects DevClarity sales/client writing rules into every Procedura session.
  - `C4` & `E1`: Unused `cryptid-atlas` MCP loads globally via `~/.claude.json`, and external Notion/Slack skills (`call-grade`, `daily-standup`, `publish-to-notion`) share the same Claude profile as local repo `.env` files.
- **Change (`[USER-LEVEL ~/]`):**
  1. **Split profiles via `CLAUDE_CONFIG_DIR`:** Create shell aliases in `~/.zshrc`:
     ```zsh
     alias claude-personal='CLAUDE_CONFIG_DIR="$HOME/.claude-personal" claude'
     alias claude-work='CLAUDE_CONFIG_DIR="$HOME/.claude-work" claude'
     ```
     Move DevClarity synced org skills/plugins (`ff8d9379...`) and DevClarity prose (`~/.claude/CLAUDE.md:29-40`) exclusively into `~/.claude-work/`.
  2. **Slim `~/.claude-personal/CLAUDE.md`** to `<15` lines (personal git hygiene pointer only; zero work sales rules, zero plaintext emails).
  3. **Prune unused plugins/MCPs in personal profile:** Disable/remove the 44 unused synced DevClarity plugins and remove `cryptid-atlas` from global `~/.claude.json#mcpServers` (move it to `cryptid-atlas`'s own repo `.mcp.json`).
- **Acceptance Criteria:**
  - **Given** a fresh `claude-personal` session in `Procedura`, **When** `python3 -I ai-audit/scripts/extract.py` inventories loaded skills/MCPs, **Then** duplicate skill count drops from `104` to `0`, startup skill description tokens drop from `~24k` to `<3k`, and `cryptid-atlas` + DevClarity Notion/Slack skills are absent.
- **Out of scope:** Deleting any DevClarity skills needed for work (they move cleanly to `~/.claude-work/`).

---

### 5. Restore doc truth, archive stale Wave 4 plans, and add TOCs
- **Type:** `context` · **Effort:** `1-3h` · **Scope:** `Repo` (plus local git worktree prune)
- **Why:**
  - `VF-12` (`3/31` sessions; `A3=L1`, `A6=L1`): Superseded Wave 4 docs (`SWARM_EXECUTION_PLAN.md`, `WAVE4_RUN_REPORT.md`, `GAP_MATRIX.md`) and 4 stale `e44d928` Antigravity worktrees remain live, wasting 4 worker implementations in `925b24a1` and ~22k tokens re-reading superseded docs.
  - `02-readiness.md:115-125`: 7 broken file refs (`CONFLICTS_FOR_REVIEW.md`, `bedpania.svg`, `docs/context/swarm/{A..E}.md`, `client/.../EnemyModels.ts`), `docs/` git-tracking contradiction (docs say untracked, git tracks all 10), and false `DESIGN_BIBLE.md:142` Render test-gate claim.
  - `VF-26` & `A4=L0`: `0 of 7` repo docs >100 lines have a Table of Contents, encouraging whole-file `cat` dumps.
- **Change:**
  1. **Move completed Wave 4 artifacts** (`git mv`) to `docs/context/archive/`: `SWARM_EXECUTION_PLAN.md`, `WAVE4_RUN_REPORT.md`, `GAP_MATRIX.md`, `CLARIFICATION_QUESTIONS.md`.
  2. **Fix contradictions & broken refs in active docs:**
     - `docs/context/DESIGN_BIBLE.md:13`: replace `CONFLICTS_FOR_REVIEW.md` with `docs/context/CONFLICT_RESOLUTIONS.md`.
     - `docs/context/DESIGN_BIBLE.md:142-144`: update Render gate description to match `render.yaml:6` (`npm run test && npm run build`) and remove the false "`docs/` stays untracked" instruction.
     - `docs/context/ANSWERS_LOCKED.md`: expand shorthand `client/.../EnemyModels.ts` to its full verified repo path.
  3. **Add a compact Table of Contents (with line numbers or anchor links)** to the top of every active doc >100 lines (`ANSWERS_LOCKED.md`, `DESIGN_BIBLE.md`, `docs/hero-roster-for-gemini.md`, `art-source/models/mirella/AAA_RIG_SPEC.md`).
  4. **Prune stale worktrees:** Inspect and run `git worktree remove` on the 4 stale `e44d928` worktrees under `~/.gemini/antigravity/worktrees/` (confirmed superseded by `WAVE4_RUN_REPORT.md:31`).
- **Acceptance Criteria:**
  - **Given** a reference-check scan across all active `docs/**/*.md` (excluding `docs/context/archive/`), **When** run, **Then** `100%` of backticked file paths resolve on disk (`0` broken refs), `100%` of active docs >100 lines have a TOC, and `git worktree list` shows `0` stale `e44d928` worktrees.
- **Out of scope:** Rewriting historical Wave 4 text inside `docs/context/archive/` (keep archived files as historical records, except the email scrub in Rank #1).

---

### 6. Tune Antigravity sandbox allowlists and add workspace asset inbox
- **Type:** `permission` · **Effort:** `1-3h` · **Scope:** **`[USER-LEVEL ~/]`** (`~/.gemini/antigravity/`) + `Repo` (`.gitignore`, `art-source/inbox/`, `extract.py`)
- **Why:**
  - `VF-04` (`13/31` sessions): `rg` blocked in Antigravity sandbox (`operation not permitted: rg`), wasting 8 failed turns + 7 repeated prompt preambles.
  - `VF-11` (`8/31` sessions): Staging downloaded `.glb` files in `~/Downloads` triggers `Operation not permitted` sandbox retries.
  - `VF-21` (`5/31` sessions): Local `.git/index.lock` and `.git/FETCH_HEAD` writes fail inside sandbox, stalling swarm worktree merges.
  - `VF-28` (`2/31` sessions): `curl` to Meshy S3/API blocked with HTTP 403.
  - `VF-19` (`14/31` sessions): 114 of 164 logged `permission_denials` are routine exit-code-1 runs with Antigravity's generic sandbox disclaimer, inflating denial telemetry 3.3x.
- **Change:**
  1. **`[USER-LEVEL ~/]`** (Ask separately in Phase 8): In Antigravity sandbox configuration (`~/.gemini/antigravity/settings.json`), allowlist:
     - Read-only `rg` binary execution (or keep `grep -rn` rule in `AGENTS.md` if binary allowlisting is unavailable).
     - Local workspace `.git/` lock/ref writes (`git add`, `git commit`, `git cherry-pick`, local worktree `git fetch`), keeping `git push` gated.
     - Egress domains `api.meshy.ai`, `assets.meshy.ai`, `meshy-assets.s3.*` for asset batch scripts.
  2. **Create `art-source/inbox/.gitkeep`** (Repo — note `art-source/` is already gitignored in `.gitignore:13`, so create the local folder and document `art-source/inbox/` as the drop zone in `AGENTS.md`).
  3. **Edit `.gitignore:14-16`** (Repo) — append:
     ```gitignore
     # Temporary Meshy batch upload/download helper scripts
     *_meshy.sh
     meshy_batch_*.sh
     ```
  4. **Edit `ai-audit/scripts/extract.py`** (Repo, gitignored) — exclude generic `"There were sandbox errors that may or may not be related to the failure."` lines from `permission_denials` unless accompanied by `Operation not permitted`, `EPERM`, or HTTP `403`.
- **Acceptance Criteria:**
  - **Given** a sandboxed Antigravity run executing `git status`, `git add`, `git commit`, and `ls art-source/inbox/`, **When** run, **Then** `0` `Operation not permitted` blocks occur.
  - **Given** `python3 -I ai-audit/scripts/extract.py`, **When** re-run on the existing 31-session corpus, **Then** false-positive disclaimer denials drop by ~114 (from `164` to `~50` true sandbox blocks).
- **Out of scope:** Disabling the Antigravity sandbox globally or auto-approving `git push`.

---

### 7. Automate architectural fitness guards, asset budgets, bot invariants, and CI
- **Type:** `codebase` · **Effort:** `half-day` · **Scope:** `Repo`
- **Why:**
  - `VF-16` (`4/31` sessions; `A2`, `C1`, `D3`): Wave 4 passed tests yet shipped 9 post-merge drift bugs (`TILE_SIZE` 48→64 hardcoded constants, missed `me.skillPoints > 0` call site).
  - `VF-05` (`7/31` sessions): Oversized `.glb`s (up to 40.22 MB) and 1.4–1.8 MB PNG portraits shipped unchecked, requiring ~260 MB of retroactive compression.
  - `VF-15` (`5/31` sessions, 660+ tool calls): Unit tests stayed green while live playtests hit 1-hit AI spawns and `objectiveContestRate: 0` across Waves 4–7.
  - `02-readiness.md:67`: Zero `.github/workflows/` CI pipelines exist.
- **Change:**
  1. **Create `tools/lint-guards.mjs`** (Repo) and wire `"lint:guards": "node tools/lint-guards.mjs"` in `package.json`:
     - Fails on banned runtime/UI patterns in `client/src/` & `server/src/`: `speechSynthesis`, hardcoded legacy tile math (`TILE_SIZE\s*=\s*48`), `opacity:\s*0` on active modals, and new `as unknown as` casts beyond a ratchet ceiling (`<= 36`, down-only).
  2. **Edit `tools/check-deck-assets.mjs`** (Repo) — in `--strict` mode, enforce max asset budgets: hero/boss `.glb` files `<= 3.5 MB` and portrait images under `client/public/portraits/` `<= 300 KB`.
  3. **Edit `server/src/__tests__/TacticalPacingOverhaul.test.ts` and `server/src/__tests__/WorldBosses.test.ts`** (Repo) — add deterministic 4-bot headless match assertions verifying: zero spawn-zone 1-hit deaths in first 15s, Act 1–3 level milestones within bounds, and `objectiveContestRate > 0`.
  4. **Edit `.claude/agents/spec-verifier.md`** (Repo) — add `npm run lint:guards` and `npm run verify:boot` to its mandatory verification checklist.
  5. **Create `.github/workflows/ci.yml`** (Repo) — on `push` and `pull_request` to `main`, run `npm ci`, `npm run verify:release` (`typecheck`, `lint:guards`, `test`, `build`, `verify:boot`).
- **Acceptance Criteria:**
  - **Given** a deliberate test insertion of `speechSynthesis.speak(...)` or a `4.0 MB` dummy `.glb`, **When** `npm run lint:guards` or `npm run check:deck-assets:strict` runs, **Then** each exits non-zero with the exact offending `file:line` or file size.
  - **Given** `npm run test`, **When** run on clean `main`, **Then** all 74+ test files including the new headless bot-match pacing/objective invariants pass with exit `0`.
- **Out of scope:** Full ESLint/Prettier reformatting of all 100k+ existing LOC (keep `lint:guards` fast, surgical, and zero-noise first).

---

### 8. Add hot-file anchor maps and incrementally decompose monoliths
- **Type:** `codebase` · **Effort:** `1d` (Phase 1: maps + first cohesive extraction) · **Scope:** `Repo`
- **Why:**
  - `VF-02` (`9/31` sessions; `A4=L0`, `C5=L1`, `D2=L1`): 5 monolithic files (`server/src/GameRoom.ts` 11,091L, `client/src/styles/design-system.css` 5,973L, `client/src/entities/DungeonEntities.ts` 4,431L, `client/src/main.ts` 3,052L, `client/src/scene/DungeonScene.ts` 2,395L) drove **368** `read_file` calls on `GameRoom.ts` alone (137x in `03d9c8f4`, 85x in `dd662fbb`), **247** re-reads across the 4 client files, and **19** post-compaction edit-target mismatches.
  - `02-readiness.md:140,144,153`: `client/src/entities` (7,330 LOC) has `0` unit tests and `shared/` (10,554 LOC) has `0` co-located tests.
- **Change:**
  1. **Create `server/AGENTS.md`** (Repo, `<80` lines) — section-anchor line map of `server/src/GameRoom.ts` (lifecycle, combat/damage, tile/draft placement, world bosses, bots/AI hooks, telemetry snapshot) + ownership boundaries of `server/src/game/*`.
  2. **Create `client/AGENTS.md`** (Repo, `<80` lines) — section-anchor line maps for `main.ts`, `DungeonScene.ts`, `DungeonEntities.ts`, and `design-system.css` + CSS token/HUD conventions.
  3. **Phase 1 Extraction (bounded, test-first):** Extract 2 cohesive subsystems out of `server/src/GameRoom.ts` into `<600`-line modules under `server/src/game/` (e.g., `worldBossController.ts` and `telemetrySnapshotBuilder.ts`), keeping `GameRoom.ts` delegating cleanly with zero behavior change.
  4. **Add baseline smoke unit tests** for `client/src/entities/` (entity state/bounds helper) and `shared/` (protocol/heroData parity), raising `client/src/entities` and `shared` test counts from `0` to `>= 2`.
- **Acceptance Criteria:**
  - **Given** `server/AGENTS.md` and `client/AGENTS.md`, **When** an agent locates boss spawn or HUD styling logic, **Then** it jumps directly to the mapped line range in 1 read instead of running `grep -n "public \|private "` loops.
  - **Given** `wc -l server/src/GameRoom.ts` and `npm run verify:release`, **When** Phase 1 extraction lands, **Then** `GameRoom.ts` shrinks by `>= 1,200` lines, all 76+ tests pass, and `client/src/entities` + `shared/` each have `>= 1` passing test file.
- **Out of scope:** Big-bang rewrite of all 11,091 lines of `GameRoom.ts` in one PR (decompose incrementally across 3–4 PRs).

---

### 9. Establish monthly harness measurement and retro feedback loop
- **Type:** `skill` (with measurement script) · **Effort:** `1-3h` · **Scope:** `Repo`
- **Why:**
  - `F1=L0`, `B6=L0`, `D5=L1` (`03-scorecard.md:25,41,240-249`): Zero harness metrics are tracked (correction rate `13.2%`, verify-after-edit `45.2%`, unused skills `96.1%`, commit attribution only `24.3%` because Antigravity omits trailers), and recurring friction (`27` corrections, `164` denials) is never promoted into hooks/docs.
- **Change:**
  1. **Edit `package.json`** (Repo) — add `"audit:harness": "python3 -I ai-audit/scripts/extract.py"`.
  2. **Create `ai-audit/metrics-log.md`** (Repo, gitignored via `.git/info/exclude`) — seed row 1 with the `2026-12-01` baseline (`31` sessions, `13.2%` correction rate, `45.2%` verify-after-edit, `~50` true sandbox denials, `1,172` median commit LOC, `24k` Claude startup tokens).
  3. **Standardize commit trailer rule in `AGENTS.md`** — instruct both Antigravity and Claude Code to append `Agent-Harness: antigravity` or `Agent-Harness: claude-code` on agent-authored commits so defect/revert attribution reaches 100%.
  4. **Create `.agents/skills/retro-harness/SKILL.md`** (Repo, portable skill outline):
     - **Name:** `retro-harness`
     - **Description:** Monthly (or post-wave) harness retrospective that runs `extract.py`, diffs metrics against `ai-audit/metrics-log.md`, and proposes 1–3 concrete hook/context promotions.
     - **Inputs:** Date window (default: last 30 days) and `ai-audit/metrics-log.md`.
     - **Steps:**
       1. Run `python3 -I ai-audit/scripts/extract.py` (read-only).
       2. Compare 5 KPIs against the previous row in `ai-audit/metrics-log.md`.
       3. Inspect top 3 sessions by `correction_turns + restarts` and any new `permission_denials`.
       4. Propose at most 3 concrete edits (hook > lint > skill > `AGENTS.md`), flagging any `~/` edits separately.
       5. Append the new summary row to `ai-audit/metrics-log.md`.
     - **Output:** 1-table delta + max 3 proposed backlog items with `file:line` citations.
     - **Checkpoints:** Pause for user approval before editing any repo file or `~/` config.
     - **Deterministic checks:** `python3 -I ai-audit/scripts/extract.py` exits `0`; zero secrets in `metrics-log.md`.
- **Acceptance Criteria:**
  - **Given** `npm run audit:harness`, **When** executed, **Then** `extract.py` exits `0`, produces updated `ai-audit/01-extract-summary.md`, and `ai-audit/metrics-log.md` contains the `2026-12-01` baseline row.
- **Out of scope:** Building an external web dashboard or SaaS telemetry backend.

---

### 10. Package portable `ship-to-render` and `codebase-gap-audit` skills
- **Type:** `skill` · **Effort:** `half-day` · **Scope:** `Repo`
- **Why:**
  - `VF-06` (`14/31` sessions, 28+ turns, 95+ tool calls): Recurring release flow (build, test, `git status` hygiene, `cgrisetti` check, push, Render confirmation) has no skill.
  - `VF-09` (`7/31` sessions, 98 wasted tool calls + >5h stall + 361-call Claude redo): Recurring read-only codebase gap audits have no skill and stalled in unverified `run_workflow` fan-outs.
  - `B1=L0`, `C7=L0`, `D1=L1`: Zero repo-scoped portable skills (`.agents/skills/`) and zero Given/When/Then spec templates exist.
- **Change:**
  1. **Create `.agents/skills/ship-to-render/SKILL.md`** (Repo, `<180` lines):
     - **Name:** `ship-to-render`
     - **Description:** Verified release workflow for Procedura: runs full `verify:release`, checks untracked asset hygiene, verifies `cgrisetti` GitHub identity, commits with `Agent-Harness` trailer, and pushes to `main` for Render auto-deploy.
     - **Inputs:** Commit message summary (or auto-derived from staged diff).
     - **Steps:**
       1. Run `git status --short`; verify `art-source/`, `*_meshy.sh`, `.env`, and `ai-audit/` are NOT staged.
       2. Run `npm run verify:release` (`typecheck` + `lint:guards` + `test` + `build` + `verify:boot`). Stop on any non-zero exit.
       3. Run `node scripts/hooks/check-git-identity.mjs` (confirm `cgrisetti/procedura`).
       4. Stage explicit paths only (never `git add -A`), commit with `Agent-Harness: <harness>` trailer.
       5. **Checkpoint:** Present diff stat + verification receipt and wait for explicit user confirmation before `git push origin main`.
       6. After push, note Render auto-deploy URL (`https://procedura-ypo5.onrender.com/api/health`).
     - **Output:** Commit SHA, verification pass table, and push/deploy status.
     - **Deterministic checks:** `npm run verify:release` exit `0`; `git diff --cached --name-only` contains `0` `art-source/` or `.env` files.
  2. **Create `.agents/skills/codebase-gap-audit/SKILL.md`** (Repo, `<180` lines):
     - **Name:** `codebase-gap-audit`
     - **Description:** Strictly read-only multi-domain codebase audit comparing implementation against `docs/context/` authority hierarchy without hitting read-budget bloat or silent workflow stalls.
     - **Inputs:** Target audit scope (full repo or named subsystem) and output doc path.
     - **Steps:**
       1. Read `AGENTS.md` and `docs/context/CONFLICT_RESOLUTIONS.md` first (never `cat` multiple `docs/context/` files).
       2. Partition domains (`server`, `client`, `shared`, `assets/audio`) across read-only `/swarm` workers (do NOT use unguarded `run_workflow` scripts).
       3. Enforce `grep -rn` + targeted line ranges (`<= 400` lines/read) per worker.
       4. **Checkpoint:** Verify every worker wrote its assigned section/report and check `git status --short` is clean (`0` app source edits).
       5. Synthesize deduplicated gap matrix with exact `file:line` citations.
     - **Output:** Structured gap matrix + prioritized clarification questions.
     - **Deterministic checks:** `git diff --name-only server/ client/ shared/` is empty.
  3. **Create `docs/SPEC_TEMPLATE.md`** (Repo) — reusable PR-sized feature/wave spec template with explicit **File Ownership**, **Given / When / Then Acceptance Criteria**, **Verification Commands**, and **Out of Scope**.
- **Acceptance Criteria:**
  - **Given** both `SKILL.md` files under `.agents/skills/`, **When** inspected, **Then** each is `<200` lines, has single-line YAML `name` and `description` (no folded `>-` bugs), lists inputs, numbered steps, checkpoints, and deterministic checks, and `docs/SPEC_TEMPLATE.md` contains Given/When/Then sections.
- **Out of scope:** Packaging Ranks #11–#12 domain skills (`import-character-glb`, `meshy-procedura-asset`, `hero-aaa-polish`, `playtest-telemetry-review`, `narrator-audio`) — scheduled next after these core skills land.

---

## 6. Quick Wins (<15 Minutes Each)

1. **Silence 17 KB `[MATCH_TELEMETRY]` stdout in tests (`VF-20`):** Gate `console.log` at `server/src/telemetry/MatchTelemetryRecorder.ts:948` behind `NODE_ENV !== 'test' || LOG_MATCH_TELEMETRY === '1'` (~5 min).
2. **Scrub personal email from tracked doc (`E3`, `VF-07`):** Remove `[REDACTED]` email at `docs/context/SWARM_EXECUTION_PLAN.md:29` (~2 min).
3. **Add `*_meshy.sh` to `.gitignore` + create `art-source/inbox/` (`VF-06`, `VF-11`):** Prevents accidental temp-script commits and stops `~/Downloads` sandbox blocks (~3 min).
4. **Wire `scripts/tsconfig.json` into `npm run typecheck` (`02-readiness.md:32`):** One-line edit in `package.json:16` (~2 min).
5. **Add `npm run test` to `render.yaml:6` (`VF-08`, `D3`):** Prevents broken test suites from auto-deploying to Render (~2 min).
6. **Add `CLAUDE.md` pointer (`@AGENTS.md`) once `AGENTS.md` lands (`VF-01`, `C7`):** Instant dual-harness parity (~1 min).
7. **Prune the 4 stale `e44d928` Antigravity worktrees (`VF-12`, `A6`):** Eliminates merge-regression traps (~5 min).

---

## 7. Habits (User-Only Behavioral Changes)

These changes cannot be enforced by repo code alone (covering `AREA-12`: `VF-03`, `VF-11`, `VF-13`, `VF-22`, `VF-27`, `VF-30`):

1. **Start a fresh session at every milestone commit, hero/epic pivot, or first compaction (`VF-03`):** Never chain 4–9 unrelated epics into one multi-day thread via `/compact`. Pass a 5-line handoff summary (`current SHA`, `done`, `next spec`, `open risks`) into a new session.
2. **Never run two unisolated write sessions against the same checkout (`VF-13`):** Commit Phase A before starting Phase B, or use `/swarm` with `workspace: "share"` / Claude Code worktrees (`isolation: worktree`) whenever two tracks edit code concurrently.
3. **Fan out `/swarm` upfront when a brief has 2+ disjoint tracks (`VF-22`):** Don't let a single zero-subagent thread grind sequentially for 3–6 hours across independent bosses or code + audit tracks.
4. **Drop downloaded Meshy `.glb` files straight into `art-source/inbox/` (`VF-11`):** Stops `~/Downloads` sandbox blocks immediately without needing `BypassSandbox`.
5. **Open `AcreMind` (and other unrelated repos) in their own workspace directory (`VF-30`):** Prevents cross-repo session history pollution and 722k-token context bleed.
6. **Check the active chat title before pasting handoff prompts and wait for the first stream/tool event before resending (`VF-27`):** Eliminates cross-tab mis-pastes and rapid double-submissions.
7. **Before resuming any paused swarm, check `git rev-list --count <branch-base>..main` (`VF-12`):** If `main` has moved ahead, rebase or discard stale worker branches before spawning new work.

---

## 8. Measurement Plan

**Re-run cadence:** Monthly (or after each major Wave) using the exact deterministic extractor:

```bash
python3 -I ai-audit/scripts/extract.py
```

Track these **5 KPIs** in `ai-audit/metrics-log.md` against the `2026-12-01` baseline:

| # | Metric | `2026-12-01` Baseline | 30-Day Target | Source |
|---|---|---:|---:|---|
| 1 | **Post-edit verification rate** (`sessions with verify signal / total`) | `14 / 31` (**45.2%**) | **≥ 90%** | `extract.py` → `01-extract-summary.md` |
| 2 | **Human correction rate** (`correction_turns / human_turns`) | `27 / 204` (**13.2%**) | **≤ 6%** | `extract.py` → `01-extract-summary.md` |
| 3 | **True sandbox / permission denials per session** (excluding exit-1 disclaimers) | `~50 / 31` (**1.6/sess**) | **≤ 0.3/sess** | `extract.py` (with `VF-19` filter) |
| 4 | **Mega-session / compaction rate** (`compactions > 1` or `span > 2d`) | `5` multi-compact · `14` total | **≤ 1/month** | `extract.py` → `index.json` |
| 5 | **Claude Code startup skill tokens & unused skill ratio** | `~24k tok` · `123/128` unused | **≤ 3k tok** · `≤ 20%` unused | `extract.py` → `inventory.json` |

*(Secondary code-health signal: median commit size from `git log` — baseline `1,172 LOC`, target `≤ 450 LOC`; explicit agent commit attribution — baseline `24.3%`, target `≥ 90%` via `Agent-Harness` trailers.)*

---

## 9. Already Good (Strengths to Preserve)

- **Zero TypeScript shortcuts (`02-readiness.md:105`):** `"strict": true` across `server`, `client`, and `scripts` with **0** explicit `any` annotations and **0** `@ts-ignore`/`@ts-expect-error` directives across 100k+ LOC of production TypeScript.
- **Unbroken test integrity (`02-readiness.md:146-151`):** **74** passing test files (26,433 LOC), **0** skipped/empty/un-failable tests, **0** deleted test files, and **0** test-weakening commits across all 115 commits — especially strong server coverage (`server/src/game` `2.09` file / `1.41` LOC ratio).
- **Zero-secret local server boot & isolated test profiles (`02-readiness.md:50-55`):** Server boots cleanly with zero env vars (`auth` defaults to `disabled`), `.claude/launch.json` isolates test ports (`:3101`/`:5174`), and deterministic headless bot sims (`pacing.sim.ts`, `wave6Telemetry.sim.ts`) + `prop-gallery.html` already exist.
- **Strict asset build gate & CLI scripts (`package.json:15,21-24`):** `npm run build` already enforces `tools/check-deck-assets.mjs --strict`, and `compress-models` / `gen:narrator` wrap heavy asset work deterministically.
- **Role-tiered subagent separation (`03-scorecard.md:160-162`):** `.claude/agents/track-worker.md` (Sonnet + worktree) vs `.claude/agents/spec-verifier.md` (Opus + read-only) and Wave 4's disjoint File Ownership Ledger (`SWARM_EXECUTION_PLAN.md`) are strong L2 foundations worth standardizing across both harnesses.
- **Rich in-repo design authority (`docs/context/`):** Having `CONFLICT_RESOLUTIONS.md`, `ANSWERS_LOCKED.md`, `DESIGN_BIBLE.md`, `STYLE_AND_FEEL.md`, and `REJECTED_IDEAS.md` versioned in git (not lost in chat logs) is a huge asset once indexed by `AGENTS.md` and pruned of Wave 4 drift.
