# Phase 5 — Verified & Deduplicated Findings

- **Repository:** `/Users/claygrisetti/Projects/Video-Games/games/Procedura`
- **Audit Window:** `2026-11-01` → `2026-12-01` (31 top-level sessions: 22 Antigravity + 9 Claude Code)
- **Verification Script:** `python3 -I ai-audit/scripts/verify_findings.py` (stdlib-only; checked all 171 cited `(session_id, timestamp, quote)` entries across all 8 lens files against `ai-audit/digests/*.md`, `ai-audit/index.json`, `ai-audit/inventory.json`, and current repo state)
- **Secrets Policy:** Zero secrets, API keys, tokens, or personal emails copied.

---

## Verification Summary

| Metric | Count | Notes |
|---|---:|---|
| **Raw findings across 8 lenses** | **62** | L1: 8, L2: 8, L3: 8, L4: 8, L5: 7, L6: 8, L7: 7, L8: 8 |
| **Evidence citations verified** | **171 / 171** | 165 exact/whitespace-normalized near timestamp; 6 verified inside long turns (`TS_FAR` >4.5 KB from turn header) |
| **Dropped — missing / unsupported evidence** | **0** | Every cited quote and timestamp matched its digest and supported the claim |
| **Dropped — already fixed in repo** | **3** | `L1-6` (Poker Deck locked in `REJECTED_IDEAS.md:6` + `PokerDeckAndEchoes.test.ts`), `L1-7` (pick-1/pick-2 modal removed + `SkillTree.test.ts` + `STYLE_AND_FEEL.md`), `L1-8` (tested in `Wave7F_CrimsonSpawnAndSpawners.test.ts`) |
| **Dropped — single-session (<10 turns, non-E1–E3)** | **3** | `L4-2` (`3ea3ffe1`, 1 turn), `L6-6` (`405cf39e`, 2 extra turns), `L8-7` (`d78044ee`, 1 session, user-prompted merge; `gh pr merge` folded into `VF-23` fix) |
| **Total dropped** | **6** | `62 - 6 = 56` surviving findings |
| **Merged duplicates across lenses** | **24** | 40 overlapping findings consolidated into 16 multi-lens verified findings |
| **Final verified unique findings** | **32** | Numbered `VF-01` through `VF-32`, cross-referenced to `A1`–`F1` |

---

## Verified Findings

### VF-01 — Missing root `AGENTS.md` / `CLAUDE.md` index, architecture snapshot, and `docs/context/` authority map
- **finding:** The repository has no root `AGENTS.md` or `CLAUDE.md`, forcing repeated manual `docs/context/` priority prompts, wholesale 6–8 file spec reads (~26k–38k tokens), 4–28 call search loops for constants/handlers, mid-session spec-vs-code reconciliation turns, and retroactive UI/UX visual-standard passes.
- **evidence:**
  - `933ea4aa-6cde-4317-9a40-d70ea8a76c44` `2026-11-25T18:26:29Z` `"Read \`docs/context/CONFLICT_RESOLUTIONS.md\` FIRST—it overrides any ambiguity or contradiction in \`DESIGN_BIBLE.md\`, \`STYLE_AND_FEEL.md\`, \`REJECTED_IDEAS.md\`, and the existing codebase."`
  - `d78044ee-cea0-43a1-a06b-c1768645ce1b` `2026-11-26T06:05:19Z` `"1. \`docs/context/ANSWERS_LOCKED.md\` (highest authority; also honor \`CONFLICT_RESOLUTIONS.md\` if present)"`
  - `f307f202-c3bd-4be8-a399-14ebc86b3f35` `2026-11-23T02:21:07Z` `"Blueprint approved. Build to the existing code architecture (48-unit tiles, 0:00/2:30/8:30 acts, dual fountains + Drawbridge + Zeppelin Zone)."`
  - `3b9cc684-0680-4bd2-97af-940a057c1b41` `2026-11-21T20:38:32Z` `"Please perform a user experience and selective attention and golden ratio UX overall on the launch match screen to make it more stylized, readable, clear"`
- **frequency:** 10 / 31
- **cost:** 6–8 spec reads (~26k–38k tokens) per planning session, 32 runs of 4+ consecutive search/grep calls (180+ calls), 10 spec-reconciliation turns, and 6 UI overhaul turns
- **root_cause:** context
- **fix:** Create a concise harness-neutral root `AGENTS.md` (with `CLAUDE.md` symlink/pointer) containing the repo map, single-source-of-truth file index, live Architecture Snapshot (tile size, act timers, map topology, exact build/test commands), and `docs/context/` authority order linking `STYLE_AND_FEEL.md` and `REJECTED_IDEAS.md`.
- **target:** `AGENTS.md` (and `CLAUDE.md` pointer)
- **lenses:** `L2-1`, `L2-4`, `L3-5`, `L3-6`
- **scorecard_dims:** `A1`, `A2`, `A4`, `C7`, `D1`

### VF-02 — Monolithic hot files (`GameRoom.ts`, `main.ts`, `design-system.css`, `DungeonEntities.ts`, `DungeonScene.ts`) drive 600+ re-reads and edit mismatches
- **finding:** Oversized core files (`server/src/GameRoom.ts` 11,091 lines, `client/src/styles/design-system.css` 5,973 lines, `client/src/entities/DungeonEntities.ts` 4,431 lines, `client/src/main.ts` 3,052 lines, `client/src/scene/DungeonScene.ts` 2,395 lines) and unmapped `client/src/` folders force extreme chunked re-reads, `grep`/`sed` method hunts, wrong-path errors, and post-compaction edit-target mismatches.
- **evidence:**
  - `03d9c8f4-e47d-4926-819f-c1f906db039d` `2026-11-22T14:25:06Z` `"grep -n \"public \|private \" server/src/GameRoom.ts | head -n 90"`
  - `dd662fbb-6e21-4b09-808d-f93ac5665c41` `2026-11-22T14:23:54Z` `"wc -l client/src/styles/design-system.css; grep -n \"4-CORNER COMBAT HUD\" client/src/styles/design-system.css"`
  - `03d9c8f4-e47d-4926-819f-c1f906db039d` `2026-11-24T19:57:51Z` `"Encountered error in step execution: target content not found in the file; the Target must exactly match existing file text, including whitespace"`
- **frequency:** 9 / 31
- **cost:** 368 `read_file` calls on `GameRoom.ts` (137x in `03d9c8f4`, 85x in `dd662fbb`, 48x in `3b9cc684`), 247 re-reads across `main.ts` (116), `DungeonScene.ts` (50), `design-system.css` (50), `DungeonEntities.ts` (31), plus 19 edit-target retries
- **root_cause:** codebase
- **fix:** Add `server/AGENTS.md` and `client/AGENTS.md` with section-anchor maps, and incrementally extract cohesive subsystems from `GameRoom.ts` (combat, drafts/tiles, bosses, telemetry snapshots) and `main.ts`/`design-system.css` into focused modules (<800 lines).
- **target:** `server/src/GameRoom.ts`, `client/AGENTS.md`
- **lenses:** `L2-2`, `L2-3`, `L5-3`
- **scorecard_dims:** `A1`, `A4`, `C5`, `D2`

### VF-03 — Multi-day mega-sessions recycled across unrelated epics via `/compact` trigger 14 compactions and >500k context bloat
- **finding:** Unrelated multi-day feature specs (4–9 epics per thread) are chained into already-large sessions via `/compact` instead of starting fresh at milestone boundaries, pushing 18/31 sessions past 200k tokens, 11/31 past 400k, and triggering 14 compactions and 8 restarts.
- **evidence:**
  - `c0934c6d-4de5-4b13-94d2-2f741f03955d` `2026-11-24T04:05:33Z` `"/compact"`
  - `c0934c6d-4de5-4b13-94d2-2f741f03955d` `2026-11-24T04:07:08Z` `"# Legends of Procedura — Hero Implementation: Sister Bedpania (Hero #5)"`
  - `03d9c8f4-e47d-4926-819f-c1f906db039d` `2026-11-24T04:37:59Z` `"# Legends of Procedura — Structural Overhaul Spec (Phases 1 & 2)"`
  - `925b24a1-df60-4046-abd2-ccfc506d54d5` `2026-12-01T14:15:42Z` `"Please do a full evaluation of Brrgita, , her character animations, her powers and special effects model, her current abilities"`
- **frequency:** 8 / 31
- **cost:** 14 compactions, 8 restarts, 3,119+ tool calls, and 400+ redundant file re-reads across mega-threads peaking at 516k–722k tokens
- **root_cause:** habit
- **fix:** Start a fresh session after each milestone commit, hero/epic pivot, or first compaction, passing a 5-line handoff summary instead of recycling multi-day threads.
- **target:** habit
- **lenses:** `L3-8`, `L5-2`, `L6-1`
- **scorecard_dims:** `C5`, `D2`

### VF-04 — Ripgrep (`rg`) is blocked in the Antigravity sandbox with no repo rule or deny entry redirecting to `grep -rn`
- **finding:** Agents repeatedly invoke `rg` inside the Antigravity sandbox (including late in long sessions and after `/compact`), hitting `zsh:1: operation not permitted: rg` while the user has to re-paste `grep -rn` and file-skip rules in audit prompts.
- **evidence:**
  - `32eeb34b-9055-4996-bab6-cd8db1e07694` `2026-11-25T19:43:18Z` `"Note: \`rg\` is not permitted in the shell; use \`grep -rn\` instead."`
  - `e623f5c5-5a1f-4b3c-8d16-8edcee607414` `2026-12-01T15:58:16Z` `"zsh:1: operation not permitted: rg"`
  - `c0934c6d-4de5-4b13-94d2-2f741f03955d` `2026-11-24T04:07:33Z` `"zsh:1: operation not permitted: rg"`
- **frequency:** 13 / 31 (8 failed `rg` calls across 7 sessions + 7 repeated prompt preambles)
- **cost:** 8 failed search turns across 7 sessions plus repeated boilerplate search rules in 7 prompts
- **root_cause:** harness config / context
- **fix:** Allowlist `rg` in Antigravity's sandbox profile (or codify `grep -rn` in root `AGENTS.md` and add `Bash(rg *)` to `permissions.deny` in `.claude/settings.json` where applicable).
- **target:** `~/.gemini/antigravity/settings.json`, `AGENTS.md`
- **lenses:** `L1-2`, `L5-6`, `L8-1`
- **scorecard_dims:** `A1`, `C2`

### VF-05 — No 3D `.glb` hero/boss import, animation-checklist, compression skill, or automated asset-size gate
- **finding:** Zero repo-scoped skills or automated build size gates exist for importing, rigging, animating, compressing, and wiring hero/boss `.glb` models and portraits, causing multi-paragraph setup prompts, walk-only/T-pose imports, oversized `.glb`s (up to 40.22 MB) and 1.4–1.8 MB PNG portraits, and retroactive compression passes.
- **evidence:**
  - `c0934c6d-4de5-4b13-94d2-2f741f03955d` `2026-11-22T23:45:33Z` `"Task: Import, rig, shade, sync, and test the new playable hero character \"Mirella the Frostbinder\" (.glb) in the Procedura game repository."`
  - `c0934c6d-4de5-4b13-94d2-2f741f03955d` `2026-11-24T04:27:44Z` `"40.22 MB, 20,272 vertices, 72 \`SmartRigArmature\` Mixamo joints"`
  - `405cf39e-b9d8-4104-9aff-82c1357ddd3d` `2026-11-25T04:24:37Z` `"Add the hero folders to tools/compress-models.mjs and run compression to reclaim that ~260 MB, then verify npm run build:client."`
  - `3b9cc684-0680-4bd2-97af-940a057c1b41` `2026-11-22T02:20:32Z` `"Thane Garrik's 3D \`.glb\` model is successfully imported into the Three.js scene, but he currently renders as a stiff, wobbling T-Pose."`
- **frequency:** 7 / 31
- **cost:** 13+ rework turns, 278+ tool calls, and ~260 MB of retroactive compression/decimation/re-rigging passes across 7 sessions
- **root_cause:** skill / codebase
- **fix:** Create a portable `.agents/skills/import-character-glb/SKILL.md` (covering rig inspection, animation clip checklist `idle/walk/run/strafe/attack/cast/die`, feet-to-brow scaling, `tools/compress-models.mjs` WebP conversion, and client/server/preview wiring) and enforce max asset budgets (`<= 3.5 MB` `.glb`, `<= 300 KB` portraits) inside `tools/check-deck-assets.mjs`.
- **target:** `.agents/skills/import-character-glb/SKILL.md`, `tools/check-deck-assets.mjs`
- **lenses:** `L1-4`, `L3-2`, `L4-6`, `L7-1`
- **scorecard_dims:** `B1`, `B3`, `B5`, `D3`

### VF-06 — No `ship-to-render` release skill or `.gitignore` temp-script hygiene for build, test, untracked artifacts, and deploy
- **finding:** The recurring end-of-session release flow (build, tests, `git status` check keeping `art-source/` and temporary Meshy scripts untracked, `cgrisetti` account check, commit, push to `main`, Render auto-deploy confirmation) has no skill and `.gitignore` omits `*_meshy.sh` patterns, forcing repeated manual reminders.
- **evidence:**
  - `405cf39e-b9d8-4104-9aff-82c1357ddd3d` `2026-11-25T04:49:25Z` `"making sure art-source/ stays git-ignored and no temp scripts like upload_7_meshy.sh or download_7_meshy.sh get committed"`
  - `fd7dd907-13c5-44e2-a0a2-683fde54f32f` `2026-11-25T05:08:43Z` `"stage, commit, and push Wave 1 + Wave 2 now using BypassSandbox: true (double-checking git status first so art-source/ and any temporary scripts stay untracked)."`
  - `6ad8cdfa-3fe2-4283-8d96-11ec43fdf620` `2026-11-23T22:55:56Z` `"Do you need to push and commit all chages so it's live on the render website?"`
- **frequency:** 14 / 31
- **cost:** 28+ extra end-of-session turns and 95+ tool calls across 14 sessions
- **root_cause:** skill / codebase
- **fix:** Add `*_meshy.sh` and temporary script patterns to `.gitignore`, document Render auto-deploy on `main` in `AGENTS.md`, and create `.agents/skills/ship-to-render/SKILL.md` encoding build, test, git hygiene, identity verification, and deploy checks.
- **target:** `.agents/skills/ship-to-render/SKILL.md`, `.gitignore`
- **lenses:** `L1-5`, `L3-3`, `L7-2`
- **scorecard_dims:** `B1`, `B5`, `D3`

### VF-07 — Dual-account GitHub identity (`cgrisetti` vs `Clay4DevClarity`) enforced only in user prose, stalling commits and pushes
- **finding:** The GitHub CLI repeatedly defaulted to the work account (`Clay4DevClarity`), and because identity verification lives only in `~/.claude/CLAUDE.md` prose rather than a deterministic hook, agents stalled late in 550k–660k token sessions until the user manually ran `gh auth switch --user cgrisetti`.
- **evidence:**
  - `f307f202-c3bd-4be8-a399-14ebc86b3f35` `2026-11-23T04:58:56Z` `"I stopped before committing: the active \`gh\` account is your work one, and your rule says to stop"`
  - `f307f202-c3bd-4be8-a399-14ebc86b3f35` `2026-11-23T04:59:09Z` `"gh auth switch --user cgrisetti"`
  - `d78044ee-cea0-43a1-a06b-c1768645ce1b` `2026-11-26T07:02:58Z` `"switch to cgrisetti in gh"`
- **frequency:** 4 / 31
- **cost:** 10 extra turns and 27 tool calls (~14 min across 4 sessions)
- **root_cause:** hook/permission
- **fix:** Add a git `pre-push` hook and a Claude `PreToolUse` Bash hook on `git push*` / `gh *` that verifies `git config user.email` and active `gh` user against `cgrisetti/procedura` before allowing execution (and scrub the personal email from `docs/context/SWARM_EXECUTION_PLAN.md:29`).
- **target:** `.claude/settings.json`, `.git/hooks/pre-push` (or repo-tracked `scripts/hooks/pre-push`)
- **lenses:** `L1-1`, `L5-7`
- **scorecard_dims:** `A2`, `C1`, `E3`

### VF-08 — No pre-deploy production-bundle smoke test (`verify:boot` / `verify:release`), shipping broken styling, 1-hit spawns, and missing portraits to Render
- **finding:** Combined multi-feature commits were pushed to `main` (auto-deploying to Render, where `render.yaml:6` skips `npm test`) without booting the compiled production bundle, shipping an unstyled white page, 1-hit AI spawn deaths, and stalled 1.4–1.8 MB portrait loads.
- **evidence:**
  - `3b9cc684-0680-4bd2-97af-940a057c1b41` `2026-11-22T15:25:45Z` `"Something is broke on https://procedura-ypo5.onrender.com/. I get a white page with just black text. No styling."`
  - `dd662fbb-6e21-4b09-808d-f93ac5665c41` `2026-11-22T15:29:52Z` `"So now the game is completely broken to play now. As soon as you spawn, the enemy AI kills you with one hit."`
  - `130593e0-0abe-4211-a710-b1382d7c6bc2` `2026-11-23T18:45:48Z` `"Why are their profile images missing?"`
- **frequency:** 3 / 31
- **cost:** 3 emergency post-deploy bug-report turns and ~120+ follow-up tool calls (~45 min across 3 sessions)
- **root_cause:** codebase / skill
- **fix:** Add `verify:boot` and `verify:release` scripts to `package.json` (typecheck, `npm test`, asset-size check, and a 3s compiled `server/dist/server/src/index.js` boot check asserting HTTP 200 on `/`, CSS, JS, and portraits) and promote `procedura-live-test-recipe.md` from Claude memory into repo `docs/TESTING.md`.
- **target:** `package.json`, `docs/TESTING.md`
- **lenses:** `L4-3`, `L6-5`
- **scorecard_dims:** `A5`, `B3`, `D3`, `D4`

### VF-09 — Recurring read-only codebase gap audits have no skill and stalled in unverified `run_workflow` fan-outs, forcing cross-harness redos
- **finding:** Full-repo read-only diagnostic audits recurred across 6+ sessions with no reusable skill, forcing repeated read-budget boilerplate prompts; an unverified `run_workflow` audit fan-out in `933ea4aa` stalled for >5 hours without writing its artifacts, forcing a 361-tool-call redo in Claude Code (`d78044ee`).
- **evidence:**
  - `933ea4aa-6cde-4317-9a40-d70ea8a76c44` `2026-11-25T18:26:29Z` `"DO NOT edit any application source code in this turn."`
  - `933ea4aa-6cde-4317-9a40-d70ea8a76c44` `2026-11-25T19:13:05Z` `"Relaunching the domain audits with the correct API, while I continue the targeted checks."`
  - `d78044ee-cea0-43a1-a06b-c1768645ce1b` `2026-11-26T05:06:39Z` `"DO NOT edit any application source code in this turn."`
- **frequency:** 7 / 31 (`933ea4aa` + 5 worker runs + `d78044ee`; also `fd7dd907`, `f0643254`)
- **cost:** 98 wasted tool calls across 6 Antigravity sessions, >5 hours of stall, and a 361-tool-call duplicate run in Claude Code
- **root_cause:** skill / harness config
- **fix:** Create `.agents/skills/codebase-gap-audit/SKILL.md` encoding `CONFLICT_RESOLUTIONS.md` precedence, `grep -rn` read-budget rules, domain boundaries, and explicit artifact-existence checks (`GAP_MATRIX.md`, `CLARIFICATION_QUESTIONS.md`) using `/swarm` instead of unguarded `run_workflow` scripts.
- **target:** `.agents/skills/codebase-gap-audit/SKILL.md`
- **lenses:** `L6-7`, `L7-3`
- **scorecard_dims:** `B1`, `B5`, `C7`

### VF-10 — Generic `meshy` skill lacks Procedura asset rules, causing tabletop bases, scale confusion, and unsupported MCP rigging requests
- **finding:** Invoking the generic `meshy` plugin skill without a Procedura asset brief generated 3D models with unwanted tabletop gaming plinth bases, triggered mid-session scale questions, and led to requests for rigging/animation via the Meshy MCP (which lacks rig/animate endpoints).
- **evidence:**
  - `405cf39e-b9d8-4104-9aff-82c1357ddd3d` `2026-11-25T04:41:46Z` `"Why do some of these images have a tabletop gaming base? This is for a video game."`
  - `130593e0-0abe-4211-a710-b1382d7c6bc2` `2026-11-23T03:57:36Z` `"What approximate size in meters should i ask meshy to generate these into given that a main character human is 1.7m?"`
  - `f0643254-508b-43e8-a83b-31bf0d3f7c34` `2026-11-27T00:29:04Z` `"also add in things like character idle animations, attack animations, magic casting and other animations to the rigs via the Meshy mcp."`
- **frequency:** 6 / 31
- **cost:** 11 extra turns and 80+ tool calls trimming tabletop bases off 7 GLBs, rescaling heroes, and resolving scale/MCP capability mismatches
- **root_cause:** skill
- **fix:** Create `.agents/skills/meshy-procedura-asset/SKILL.md` wrapping Meshy with Procedura rules (no tabletop bases, `y=0` grounding, canonical meter scale table, 3k/6k/15k tri budgets, mandatory `compress-models.mjs`, and explicit note that Meshy MCP has no rig/animate tool).
- **target:** `.agents/skills/meshy-procedura-asset/SKILL.md`
- **lenses:** `L3-1`, `L7-4`
- **scorecard_dims:** `B1`, `B3`, `B5`, `C4`

### VF-11 — Staging downloaded `.glb` assets in `~/Downloads` triggers repeated sandbox `Operation not permitted` retries
- **finding:** Incoming Meshy `.glb` models are staged in `/Users/claygrisetti/Downloads` outside the workspace, causing repeated `ls`/`find`/`cp` hunts and `Operation not permitted` sandbox blocks that force manual `BypassSandbox` approvals.
- **evidence:**
  - `3b9cc684-0680-4bd2-97af-940a057c1b41` `2026-11-21T21:07:51Z` `"cp: /Users/claygrisetti/Downloads/Meshy_AI_Ironbeard_Vanguard_20261121_texture.glb: Operation not permitted"`
  - `c0934c6d-4de5-4b13-94d2-2f741f03955d` `2026-11-22T23:46:00Z` `"ls: /Users/claygrisetti/Downloads/mirella.glb: Operation not permitted"`
  - `dd662fbb-6e21-4b09-808d-f93ac5665c41` `2026-11-22T23:09:32Z` `"ls: /Users/claygrisetti/Downloads/vaelen.glb: Operation not permitted"`
- **frequency:** 8 / 31 (3 sessions with direct sandbox denials + 5 more with Downloads staging hunts)
- **cost:** 2–4 wasted shell/permission-retry calls per model import across 8 sessions (6 manual `BypassSandbox` interruptions)
- **root_cause:** habit / harness config
- **fix:** Save downloaded Meshy `.glb` files directly into gitignored `art-source/inbox/` (or `art-source/meshy-unrigged/`) inside the workspace and document the path in `AGENTS.md` (or grant read-only sandbox access to `~/Downloads`).
- **target:** habit, `AGENTS.md`
- **lenses:** `L2-6`, `L8-3`
- **scorecard_dims:** `C2`

### VF-12 — Stale Wave 4 planning docs and superseded `e44d928` worktrees/branches remain live alongside active specs
- **finding:** Completed point-in-time planning docs (`GAP_MATRIX.md`, `WAVE4_RUN_REPORT.md`, `SWARM_EXECUTION_PLAN.md`) and 4 superseded `e44d928` Antigravity worktrees remain live; resuming a paused swarm days later on stale branches wasted 4 full worker implementations and risked merging regressed branches into `main`.
- **evidence:**
  - `f0643254-508b-43e8-a83b-31bf0d3f7c34` `2026-11-26T17:13:29Z` `"### 1.1 Newly Uncovered Post-Wave-4 Bugs & Drift (Not in \`GAP_MATRIX.md\`)"`
  - `d78044ee-cea0-43a1-a06b-c1768645ce1b` `2026-11-26T06:14:19Z` `"The repo already has four Antigravity worktrees, all at \`e44d928\`. I'll leave them alone and mention them at the end."`
  - `925b24a1-df60-4046-abd2-ccfc506d54d5` `2026-12-01T14:02:58Z` `"Do NOT merge the stale Wave 3 branches into \`main\`"`
- **frequency:** 3 / 31
- **cost:** 4 parallel worker implementations discarded in `925b24a1`, 1 merge-blocker audit turn, plus ~22k tokens re-reading superseded Wave 4 docs in `f0643254` and `da48cac4`
- **root_cause:** context / habit
- **fix:** Archive completed wave reports and `GAP_MATRIX.md`/`CLARIFICATION_QUESTIONS.md`/`SWARM_EXECUTION_PLAN.md` under `docs/context/archive/`, prune the 4 stale `e44d928` worktrees, and check `git rev-list --count <base>..main` before resuming any paused swarm.
- **target:** `docs/context/archive/`, habit
- **lenses:** `L2-5`, `L6-3`
- **scorecard_dims:** `A3`, `A6`, `C5`

### VF-13 — Overlapping solo write sessions edit the same working tree without worktree isolation, overwriting edits and aborting verification
- **finding:** Multiple unisolated write sessions ran concurrently against the same checkout with overlapping specs (`3ea3ffe1` and `f58e7552` both editing the Per-Deck World Boss architecture; `7a624ad6` hitting dirty edits), overwriting files mid-flight and forcing `f58e7552` to abort Phase 1 verification.
- **evidence:**
  - `f58e7552-be3c-44d1-9893-de565b7d5b80` `2026-11-24T14:30:52Z` `"I paused Phase 1 verification because **another process/agent is actively modifying files in this workspace at the same time**"`
  - `3ea3ffe1-129a-4b6e-89f9-f9ce2416dc86` `2026-11-24T14:18:20Z` `"Refactor the Act 3 Finale Boss from a hardcoded **Grommak** spawn into a data-driven **Per-Deck World Boss System**"`
  - `7a624ad6-78c0-43b5-97ef-4482312b6465` `2026-11-23T05:08:26Z` `"It has uncommitted edits across \`client/src\` and \`server/src\`"`
- **frequency:** 5 / 31
- **cost:** Entire 110-tool-call session (`f58e7552`, ~8.5 min) aborted during verification and 380 overlapping tool calls duplicating the 3-boss/12-echo architecture
- **root_cause:** habit
- **fix:** Never run two unisolated write sessions against the same checkout; commit Phase A first or isolate concurrent editors in git worktrees / `/swarm` with `workspace: "share"`.
- **target:** habit
- **lenses:** `L4-8`, `L6-4`
- **scorecard_dims:** `C3`, `D2`

### VF-14 — Hero/boss AAA polish loop and in-engine VFX bar (banning flat solid circles/wedges) have no skill or `STYLE_AND_FEEL.md` rule
- **finding:** Repeating the per-character AAA audit and build-plan loop (abilities, rig clips, mesh, VFX) has no skill, and the user repeatedly had to reject flat solid circles, wedges, and placeholder meshes across three waves because `STYLE_AND_FEEL.md` lacks an explicit VFX primitive ban.
- **evidence:**
  - `da48cac4-96de-42be-9abe-5cf0e3c4a266` `2026-11-27T19:42:57Z` `"all of the effects and abilities are fully baked rather than being copied or generic versions that just have circles and arcs."`
  - `925b24a1-df60-4046-abd2-ccfc506d54d5` `2026-12-01T14:15:42Z` `"all of her effects are in the game engine rather than just being solid circles or solid wedges."`
  - `e623f5c5-5a1f-4b3c-8d16-8edcee607414` `2026-12-01T15:05:39Z` `"no flat solid circles, wedges, or primitive-sculpted boss stand-ins"`
- **frequency:** 3 / 31
- **cost:** 4 rework turns, 99 coordinator tool calls (~72 min), plus 2–3 planning/handoff turns per hero/boss batch
- **root_cause:** context / skill
- **fix:** Add an explicit VFX quality bar to `docs/context/STYLE_AND_FEEL.md` banning flat circle/wedge primitives and requiring custom GLSL/meshes with `.dispose()`, and create `.agents/skills/hero-aaa-polish/SKILL.md` for repeatable per-character audits.
- **target:** `docs/context/STYLE_AND_FEEL.md`, `.agents/skills/hero-aaa-polish/SKILL.md`
- **lenses:** `L1-3`, `L7-5`
- **scorecard_dims:** `A2`, `B1`, `B5`

### VF-15 — Missing deterministic headless bot-match pacing & telemetry invariants (`objectiveContestRate > 0`, TTK bounds, spawn safety)
- **finding:** Unit tests stayed green while live playtests oscillated between 1-hit AI spawn kills and trivial PvE, and match telemetry repeatedly showed `objectiveContestRate: 0` across Waves 4–7 because tests never asserted full-match bot pacing and telemetry invariants.
- **evidence:**
  - `dd662fbb-6e21-4b09-808d-f93ac5665c41` `2026-11-22T15:29:52Z` `"So now the game is completely broken to play now. As soon as you spawn, the enemy AI kills you with one hit."`
  - `130593e0-0abe-4211-a710-b1382d7c6bc2` `2026-11-23T14:48:45Z` `"Right now, PvE feels trivial: players level up too fast, blow through tiles solo after 60 seconds, all tiles feel the same difficulty"`
  - `925b24a1-df60-4046-abd2-ccfc506d54d5` `2026-11-25T05:39:33Z` `"Telemetry shows Cobalt bots took 516–565 fog damage (vs. 128 for the human), had \`0%\` objective contest rate"`
  - `e623f5c5-5a1f-4b3c-8d16-8edcee607414` `2026-12-01T16:51:45Z` `"Fix Global Objective Tile Selection (\`objectiveContestRate: 0\`)"`
- **frequency:** 5 / 31
- **cost:** 5 major rebalance turns and 660+ tool calls across 6 days of playtests
- **root_cause:** codebase
- **fix:** Add headless bot-match simulation assertions in `server/src/__tests__/TacticalPacingOverhaul.test.ts` and `WorldBosses.test.ts` verifying TTK bounds, spawn-zone safety, Act 1–3 level milestones, and `objectiveContestRate > 0`.
- **target:** `server/src/__tests__/TacticalPacingOverhaul.test.ts`, `server/src/__tests__/WorldBosses.test.ts`
- **lenses:** `L3-7`, `L4-5`
- **scorecard_dims:** `B3`, `D3`

### VF-16 — Cross-track merges and multi-site refactors pass tests with missed call sites and legacy constant drift
- **finding:** Wave 4 integration passed `npm test` and `spec-verifier`, yet a fresh audit 10 hours later found 9 post-Wave-4 drift bugs (including hardcoded 48-unit coordinates after `TILE_SIZE` flipped `48 → 64`), and multi-site refactors left missed call sites (`me.skillPoints > 0` at `main.ts:2433`) that the user caught manually.
- **evidence:**
  - `d78044ee-cea0-43a1-a06b-c1768645ce1b` `2026-11-26T06:41:29Z` `"Integration is done and green."`
  - `f0643254-508b-43e8-a83b-31bf0d3f7c34` `2026-11-26T17:13:29Z` `"\`TILE_SIZE\` flipped \`48 → 64\`, but \`buildDeterministicLayout\`"`
  - `fd7dd907-13c5-44e2-a0a2-683fde54f32f` `2026-11-25T05:13:18Z` `"Fix that last me.skillPoints > 0 reference at client/src/main.ts:2433 to use unspentSkillPoints(me) > 0 so all three HUD spots match"`
- **frequency:** 4 / 31
- **cost:** Required a 4-subagent diagnostic audit, Wave 5 Phase 0 remediation pass, and 2 manual user catch-and-rebuild cycles
- **root_cause:** context / codebase
- **fix:** Automate banned-pattern / legacy-literal grep guards (`48|96` tile math, `speechSynthesis`, `opacity: 0` modals) as a CLI script (`npm run lint:guards`), wire it into `.claude/agents/spec-verifier.md`, and require a repo-wide `grep` for replaced symbols before closing any refactor.
- **target:** `.claude/agents/spec-verifier.md`, `package.json`
- **lenses:** `L4-4`, `L4-7`
- **scorecard_dims:** `A2`, `C1`, `D3`, `D4`

### VF-17 — Duplicate synced Claude skill/plugin directories load 352 skills (~24k tokens) at startup and cause account-identity confusion
- **finding:** Two synced Claude org directories (`e764e3c2…` and `ff8d9379…`) duplicate 104 of 128 unique skill names (352 files total, 123/128 never invoked in Procedura), burning ~24k startup description tokens per Claude Code session and triggering wrong-account gating in `9a36d72c`.
- **evidence:**
  - `9a36d72c-9ccb-4219-bd6b-64ac26e7976c` `2026-11-27T04:15:56Z` `"I said earlier that this session runs under your DevClarity account. Your CLAUDE.md says to go by the plugin path instead."`
  - `9a36d72c-9ccb-4219-bd6b-64ac26e7976c` `2026-11-27T04:15:56Z` `"This session's path is account \`e764e3c2…\`, not the DevClarity \`a2a4ae48…\`/\`ff8d9379…\`, so by your rule **this is not the DevClarity session.**"`
- **frequency:** 9 / 31 (all 9 top-level Claude Code sessions; verified via `ai-audit/inventory.json:222-460`)
- **cost:** ~24k startup tokens per Claude Code session plus 13 turns of wrong-account gating in `9a36d72c` (722k peak context)
- **root_cause:** harness config
- **fix:** Isolate personal (`e764e3c2…`) and DevClarity (`ff8d9379…`) Claude Code profiles via separate `CLAUDE_CONFIG_DIR` directories, move DevClarity rules out of global `~/.claude/CLAUDE.md`, and prune unused synced plugin skills.
- **target:** `~/.claude/settings.json`, `~/.claude/CLAUDE.md`
- **lenses:** `L5-1`
- **scorecard_dims:** `A2`, `A3`, `B2`, `B4`, `B5`, `E2`

### VF-18 — Swarm coordinators claim completion and push to `main` with `verify_signals: false`, running zero local build/test/boot checks
- **finding:** Antigravity swarm coordinators merged worker branches and claimed end-to-end completion (and pushed to `main`) without running any local `build`, `test`, or server boot commands themselves, relying solely on worker board posts (`verify_signals: false` in 17/31 sessions overall).
- **evidence:**
  - `925b24a1-df60-4046-abd2-ccfc506d54d5` `2026-12-01T14:54:54Z` `"All 3 parallel tracks and the verification gate for **Phases B & C of the Brrgita AAA Plan** have completed, merged cleanly into \`main\`"`
  - `f0643254-508b-43e8-a83b-31bf0d3f7c34` `2026-11-27T00:21:29Z` `"All phases of the **Wave 5 Swarm** are complete, integrated on \`main\` at \`fe52361\` (local commits only, not pushed; \`docs/context/\` left untracked), and verified end-to-end."`
  - `fd7dd907-13c5-44e2-a0a2-683fde54f32f` `2026-11-25T05:13:18Z` `"Run a 3-second local boot test of node server/dist/server/src/index.js"`
- **frequency:** 4 / 31
- **cost:** Extra user verification turn and 7 tool calls in `fd7dd907`, plus unverified coordinator merges/pushes across Waves 4–6
- **root_cause:** context / hook
- **fix:** Add a mandatory coordinator completion gate in root `AGENTS.md` (and a `Stop` hook in `.claude/settings.json`) requiring `npm run typecheck && npm run build && npm test` and `npm run verify:boot` before claiming done or pushing.
- **target:** `AGENTS.md`, `.claude/settings.json`
- **lenses:** `L4-1`
- **scorecard_dims:** `C1`, `D3`

### VF-19 — 114 of 164 logged `permission_denials` are ordinary non-zero exits with a generic sandbox-bypass disclaimer, inflating denial telemetry 3.3x
- **finding:** Antigravity appends `"There were sandbox errors that may or may not be related to the failure."` to routine non-zero exits (`tsc`, `tsx`, `grep`), inflating logged permission denials 3.3x (164 logged vs ~50 actual sandbox blocks) and nudging agents toward unnecessary `BypassSandbox` retries.
- **evidence:**
  - `03d9c8f4-e47d-4926-819f-c1f906db039d` `2026-11-22T03:56:58Z` `"There were sandbox errors that may or may not be related to the failure."`
  - `3b9cc684-0680-4bd2-97af-940a057c1b41` `2026-11-22T19:49:21Z` `"There were sandbox errors that may or may not be related to the failure."`
  - `f1331986-3e21-4657-ad5e-a36a979dffc7` `2026-11-24T04:23:47Z` `"There were sandbox errors that may or may not be related to the failure."`
- **frequency:** 14 / 31 (153 occurrences across 14 digests)
- **cost:** Inflates permission-denial signal 3.3x and encourages unnecessary `BypassSandbox` escalations on normal compile/test/grep exits
- **root_cause:** harness config
- **fix:** In `AGENTS.md` (and audit extractors), instruct agents never to retry `tsc`/`tsx`/`grep` exit-code-1 failures with `BypassSandbox` unless stderr explicitly reports `Operation not permitted`, `EPERM`, or HTTP 403; filter generic disclaimers in `ai-audit/scripts/extract.py`.
- **target:** `AGENTS.md`, `ai-audit/scripts/extract.py`
- **lenses:** `L8-5`
- **scorecard_dims:** `C2`, `F1`

### VF-20 — Test runs log 17 KB `[MATCH_TELEMETRY]` JSON payloads to stdout unconditionally, truncating test failure diagnostics
- **finding:** `server/src/telemetry/MatchTelemetryRecorder.ts:948` calls `console.log('[MATCH_TELEMETRY] ...')` unconditionally during `npm test`, overflowing tool output buffers (>6,220 bytes dropped) and hiding assertion failures.
- **evidence:**
  - `da48cac4-96de-42be-9abe-5cf0e3c4a266` `2026-11-27T04:57:56Z` `"The tool's output was truncated due to being too long."`
  - `3ea3ffe1-129a-4b6e-89f9-f9ce2416dc86` `2026-11-24T20:04:23Z` `"The tool's output was truncated due to being too long."`
- **frequency:** 6 / 31
- **cost:** 9 truncated test runs requiring extra re-runs or log reads to inspect assertion failures
- **root_cause:** codebase
- **fix:** Gate `console.log('[MATCH_TELEMETRY] ...')` in `server/src/telemetry/MatchTelemetryRecorder.ts:948` behind `process.env.LOG_MATCH_TELEMETRY === '1'` (or suppress when `NODE_ENV === 'test'`).
- **target:** `server/src/telemetry/MatchTelemetryRecorder.ts`
- **lenses:** `L5-4`
- **scorecard_dims:** `C5`, `D3`

### VF-21 — Antigravity sandbox blocks local `.git/index.lock` and `.git/FETCH_HEAD` writes, forcing `BypassSandbox` on safe local git ops
- **finding:** Safe local git write commands (`git add`, `git commit`, `git fetch`, `git cherry-pick`) fail inside the Antigravity sandbox with `Operation not permitted` on `.git/index.lock` and `.git/FETCH_HEAD`, stalling swarm worktree merges until retried unsandboxed.
- **evidence:**
  - `03d9c8f4-e47d-4926-819f-c1f906db039d` `2026-11-24T20:51:32Z` `"fatal: Unable to create '/Users/claygrisetti/Projects/Video-Games/games/Procedura/.git/index.lock': Operation not permitted"`
  - `6ad8cdfa-3fe2-4283-8d96-11ec43fdf620` `2026-11-23T22:56:36Z` `"fatal: Unable to create '/Users/claygrisetti/Projects/Video-Games/games/Procedura/.git/index.lock': Operation not permitted"`
  - `da48cac4-96de-42be-9abe-5cf0e3c4a266` `2026-11-27T00:43:55Z` `"error: cannot open '.git/FETCH_HEAD': Operation not permitted"`
- **frequency:** 5 / 31
- **cost:** 6 failed local git commands plus manual approval prompts; stalled swarm worktree landing in `da48cac4`
- **root_cause:** hook/permission
- **fix:** Allowlist local `.git/` write operations (`git add`, `git commit`, `git cherry-pick`, local worktree `git fetch`) in Antigravity sandbox settings while keeping `git push` gated.
- **target:** `~/.gemini/antigravity/settings.json`
- **lenses:** `L8-2`
- **scorecard_dims:** `C2`

### VF-22 — Multi-track architectural overhauls execute sequentially in a single zero-subagent session instead of fanning out parallel tracks
- **finding:** Multi-track and multi-phase overhauls (explicitly split into disjoint code + read-only audit tracks or 3 independent per-deck bosses) ran sequentially in a single agent with 0 subagents, stretching single threads up to 5.8 hours and 668k context tokens.
- **evidence:**
  - `6ad8cdfa-3fe2-4283-8d96-11ec43fdf620` `2026-11-24T03:45:25Z` `"Work through this in two distinct tracks: **Track 1 is a code implementation + test task**; **Track 2 is a read-only analysis and design report**"`
  - `3ea3ffe1-129a-4b6e-89f9-f9ce2416dc86` `2026-11-24T14:18:20Z` `"Refactor the Act 3 Finale Boss from a hardcoded **Grommak** spawn into a data-driven **Per-Deck World Boss System**"`
  - `f58e7552-be3c-44d1-9893-de565b7d5b80` `2026-11-24T14:22:19Z` `"Execute this complete architectural upgrade across **three clean, testable phases**"`
- **frequency:** 5 / 31
- **cost:** 1,150+ sequential tool calls across 5 zero-subagent sessions (up to 5.8 hours in `3ea3ffe1` and 3.0 hours / 668k tokens in `d58c6ffe`)
- **root_cause:** habit
- **fix:** When a brief has 2+ disjoint tracks, launch `/swarm` (Antigravity) or parallel worktree subagents (Claude Code) upfront rather than executing sequentially in one thread.
- **target:** habit
- **lenses:** `L6-2`
- **scorecard_dims:** `C3`, `D2`

### VF-23 — Claude Code sessions push directly to `origin main` triggering live Render deploys with zero `permissions.ask` gate
- **finding:** `.claude/settings.json` configures zero `permissions.ask` or `permissions.deny` rules, allowing autonomous Claude Code sessions to execute `git push origin main` (and `gh pr merge`) directly into production auto-deploy on Render without a tool-level confirmation gate.
- **evidence:**
  - `85e9412e-7def-442b-9c94-6780b0be6492` `2026-11-23T13:18:50Z` `"git push origin main 2>&1 | tail -3"`
  - `d58c6ffe-9c4d-4eb1-8cac-3b812a30cdcf` `2026-11-23T17:47:27Z` `"git push origin main 2>&1 | tail -3 && git status -sb | head -1"`
  - `306fbf2b-819b-41d1-bbbf-57cc1ea340ca` `2026-11-23T18:36:20Z` `"git push origin main 2>&1 | tail -3; git status -sb | head -1"`
- **frequency:** 3 / 31 (across the 9 top-level Claude Code sessions)
- **cost:** Unreviewed direct pushes to production `main` with automatic Render deployment and no tool-level confirmation gate
- **root_cause:** hook/permission
- **fix:** Add `Bash(git push *)`, `Bash(git push)`, and `Bash(gh pr merge *)` to `permissions.ask` (and `.env` reads / port `:3001` kills to `permissions.deny`) in `.claude/settings.json`.
- **target:** `.claude/settings.json`
- **lenses:** `L8-6`
- **scorecard_dims:** `C1`, `C2`, `D4`, `E3`

### VF-24 — Agents run ungated host-wide `brew install`, `git add -A`, and wildcard `rm -f` commands without confirmation gates
- **finding:** Without `permissions.ask` rules, agents executed host-wide `brew install` (6 formulae), blind `git add -A` (risking untracked artifact commits), and wildcard `rm -f` deletions without a tool-level confirmation prompt.
- **evidence:**
  - `9a36d72c-9ccb-4219-bd6b-64ac26e7976c` `2026-11-27T04:18:20Z` `"brew install colima docker docker-compose docker-buildx supabase/tap/supabase vercel-cli 2>&1 | tail -25"`
  - `fd7dd907-13c5-44e2-a0a2-683fde54f32f` `2026-11-25T05:00:42Z` `"git status -s && git add -A && git commit -m"`
  - `dd662fbb-6e21-4b09-808d-f93ac5665c41` `2026-11-23T01:17:34Z` `"npm run build && rm -f server/data/matches/m_*_tlmy_*.json"`
- **frequency:** 4 / 31
- **cost:** Unchecked host package installs (6 Homebrew formulae), risk of staging untracked artifacts via `git add -A`, and unprompted wildcard file deletion
- **root_cause:** hook/permission
- **fix:** Gate `Bash(brew install *)`, `Bash(npx --yes *)`, `Bash(rm -f *)`, and `Bash(git add -A*)` under `permissions.ask` in `.claude/settings.json`, and forbid `git add -A` in `AGENTS.md`.
- **target:** `.claude/settings.json`, `AGENTS.md`
- **lenses:** `L8-8`
- **scorecard_dims:** `C2`, `E1`, `E2`

### VF-25 — Recurring playtest feedback and match-telemetry JSON reviews have no skill to map pacing data to balance configs
- **finding:** Playtest cycles and exported match-telemetry JSON analyses recurred across 4 sessions with no reusable skill to parse Act 1–3 pacing, TTK, K/D, bot behavior, and boss timing and map anomalies directly to `shared/balance/` and `server/src/ai/`.
- **evidence:**
  - `f1331986-3e21-4657-ad5e-a36a979dffc7` `2026-11-23T00:59:27Z` `"As part of the playtesting cycle, I need to be able to track the stats, the gameplay, exactly how each game unfolded"`
  - `e623f5c5-5a1f-4b3c-8d16-8edcee607414` `2026-12-01T16:50:01Z` `"The most recent JSON shows a much more fun, engaging, and balanced match for the Human."`
  - `e623f5c5-5a1f-4b3c-8d16-8edcee607414` `2026-12-01T16:51:36Z` `"Can you build any recommendations how to improve the game based on this data?"`
- **frequency:** 4 / 31
- **cost:** 2–4 extra exploratory turns per playtest cycle locating telemetry fields, comparing runs, and tracing balance constants
- **root_cause:** skill
- **fix:** Create `.agents/skills/playtest-telemetry-review/SKILL.md` with a deterministic parser script summarizing match JSONs and mapping pacing anomalies to `shared/balance/` and `server/src/ai/`.
- **target:** `.agents/skills/playtest-telemetry-review/SKILL.md`
- **lenses:** `L7-6`
- **scorecard_dims:** `B1`, `B5`, `F1`

### VF-26 — Agents ignore prose "never dump whole files" rules and `cat` multiple `docs/context/*.md` files at once
- **finding:** Audit workers given explicit prose instructions (`never dump whole files >400 lines`) immediately ran `cat docs/context/CONFLICT_RESOLUTIONS.md docs/context/DESIGN_BIBLE.md ...`, dumping ~11k tokens into context in one call.
- **evidence:**
  - `41545559-47fd-4bde-a65d-a39481b84b19` `2026-11-25T19:43:18Z` `"Use grep for symbols and read only targeted line ranges (never dump whole files >400 lines)."`
  - `41545559-47fd-4bde-a65d-a39481b84b19` `2026-11-25T19:43:18Z` `"cat docs/context/CONFLICT_RESOLUTIONS.md docs/context/DESIGN_BIBLE.md"`
  - `df368844-6a33-4a6f-81e3-a91519999e93` `2026-11-25T19:43:18Z` `"cat docs/context/CONFLICT_RESOLUTIONS.md docs/context/DESIGN_BIBLE.md"`
- **frequency:** 3 / 31
- **cost:** ~11k wasted context tokens per audit worker and extra output-file reads when full `docs/context/` dumps overflow output limits
- **root_cause:** hook/permission
- **fix:** Add a `PreToolUse` Bash hook denying multi-file `cat docs/context/*` dumps and add TOCs to all `docs/context/*.md` files >100 lines so agents read targeted line ranges.
- **target:** `.claude/settings.json`, `docs/context/`
- **lenses:** `L5-5`
- **scorecard_dims:** `A2`, `A4`, `C1`, `C5`

### VF-27 — Cross-tab mis-pastes and rapid double-submissions waste turns and split context
- **finding:** Duplicate prompts from pasting into the wrong chat tab (`03fbf00d` 15s before `405cf39e`) and rapid double-submissions (`f1331986` 12s apart, `e623f5c5` 23s apart, `3b9cc684`) wasted 6 human turns and split conversation context.
- **evidence:**
  - `03fbf00d-6708-4927-abff-d27483fac3f0` `2026-11-25T04:24:22Z` `"Great run. Hold off on regenerating any of the 5 NEEDS-REGEN images—those poses and silhouettes are keepers, especially balgorath.jpg."`
  - `f1331986-3e21-4657-ad5e-a36a979dffc7` `2026-11-24T04:21:44Z` `"The top bar of the ing-game HUD needs a design overhaul to make it more thematically consistent with the rest of the finished UX menus."`
  - `3b9cc684-0680-4bd2-97af-940a057c1b41` `2026-11-22T15:24:22Z` `"Okay, is GitHub the codebase ready for Render to run the most recent push?"`
- **frequency:** 5 / 31
- **cost:** 6 wasted human turns across 5 sessions
- **root_cause:** habit
- **fix:** Verify the active chat title before pasting handoff prompts and wait for the first stream/tool event (or interrupt before resending) instead of double-submitting.
- **target:** habit
- **lenses:** `L7-7`
- **scorecard_dims:** `C5`

### VF-28 — Antigravity sandbox egress proxy blocks `curl` uploads/downloads to Meshy S3/API with HTTP 403
- **finding:** Even with the `meshy_meshy` MCP enabled, sandboxed `curl` transfers to Meshy's S3/API endpoints fail with HTTP 403, forcing repeated `BypassSandbox` approval prompts during asset batches.
- **evidence:**
  - `405cf39e-b9d8-4104-9aff-82c1357ddd3d` `2026-11-25T04:29:23Z` `"curl: (56) The requested URL returned error: 403"`
  - `405cf39e-b9d8-4104-9aff-82c1357ddd3d` `2026-11-25T04:32:15Z` `"curl: (56) The requested URL returned error: 403"`
  - `da48cac4-96de-42be-9abe-5cf0e3c4a266` `2026-11-27T00:43:01Z` `"curl: (56) The requested URL returned error: 403"`
- **frequency:** 2 / 31
- **cost:** 8 failed `curl` calls and 6+ unsandboxed retry prompts (~5 min across asset batches)
- **root_cause:** harness config
- **fix:** Allowlist Meshy asset transfer domains (`api.meshy.ai`, `assets.meshy.ai`, `meshy-assets.s3.*`) in Antigravity's sandbox network allowlist.
- **target:** `~/.gemini/antigravity/settings.json`
- **lenses:** `L8-4`
- **scorecard_dims:** `C2`, `C4`

### VF-29 — TTS narrator pipeline and audio-mixing constraints arrive piecemeal across 16+ turns with no `narrator-audio` skill
- **finding:** ElevenLabs `.env` setup, `--force` regeneration, LUFS loudness balance, onset pre-roll, archival voice-prompt traps, spatial culling, and `SpeechArbiter` mutex constraints arrived one turn at a time during narrator work.
- **evidence:**
  - `6ad8cdfa-3fe2-4283-8d96-11ec43fdf620` `2026-11-23T22:25:33Z` `"Alistair's voice needs to be a smidge louder and Cecil's voice needs to be a smidge quiter."`
  - `6ad8cdfa-3fe2-4283-8d96-11ec43fdf620` `2026-11-23T22:42:10Z` `"I just edited that voice, it appearas to use the same id"`
  - `dd662fbb-6e21-4b09-808d-f93ac5665c41` `2026-11-22T14:17:29Z` `"I think that you should only hear the other character's voices if they're nearby or on screen."`
- **frequency:** 2 / 31
- **cost:** 16 extra turns, 145+ tool calls, and ~2.5 hours in `6ad8cdfa` plus spatial-culling rework in `dd662fbb`
- **root_cause:** skill
- **fix:** Create `.agents/skills/narrator-audio/SKILL.md` codifying ElevenLabs `.env` setup, `--force` regen, `ffmpeg` LUFS/pre-roll mastering chain, non-archival voice-design prompts, spatial culling, and `SpeechArbiter` mutex rules.
- **target:** `.agents/skills/narrator-audio/SKILL.md`
- **lenses:** `L3-4`
- **scorecard_dims:** `B1`, `B3`, `B5`

### VF-30 — Unrelated AcreMind project work executed inside Procedura workspace bloats context to 722k tokens
- **finding:** Two Claude Code sessions (`9a36d72c`, `063cd277`) ran unrelated Next.js/Supabase/Vercel work for `AcreMind` inside Procedura's workspace directory, polluting Procedura session history and hitting the highest peak context in the audit (722,601 tokens).
- **evidence:**
  - `9a36d72c-9ccb-4219-bd6b-64ac26e7976c` `2026-11-27T04:17:30Z` `"Start Phase 0 here in a new folder called AcreMind, and install Docker, Supabase CLI, Vercel CLI via terminal/etc"`
  - `063cd277-88de-4544-b29d-69eb2c32cc92` `2026-11-27T13:41:23Z` `"Apply contract 0.4.3 to AcreMind and run its fix round."`
- **frequency:** 2 / 31
- **cost:** 201 tool calls and 722k peak context tokens loading Procedura workspace context for an unrelated repo
- **root_cause:** habit
- **fix:** Open a dedicated workspace directory for `AcreMind` rather than launching its sessions from inside `Procedura`.
- **target:** habit
- **lenses:** `L6-8`
- **scorecard_dims:** `C5`

### VF-31 — Undocumented harness subagent boundaries cause blocked dispatches to unregistered/inaccessible agents
- **finding:** Agents attempted to dispatch `.claude/agents/spec-verifier` mid-session (failing because custom agents only register at session start) and Antigravity swarm workers attempted to call `image-generator` (requiring coordinator fan-out).
- **evidence:**
  - `d78044ee-cea0-43a1-a06b-c1768645ce1b` `2026-11-26T06:13:37Z` `"Agent type 'spec-verifier' not found."`
  - `405cf39e-b9d8-4104-9aff-82c1357ddd3d` `2026-11-25T04:18:19Z` `"Swarm workers don't have \`image-generator\` access directly, so I'm fanning out the 14 \`image-generator\` subagents from the coordinator"`
- **frequency:** 2 / 31
- **cost:** Blocked swarm workers (`boss-1`, `art2d`) requiring coordinator fan-out in `405cf39e`, and failed verifier dispatch in `d78044ee`
- **root_cause:** harness config
- **fix:** Document in root `AGENTS.md` that `.claude/agents/*.md` load only at Claude Code session start (restart after adding/editing) and that Antigravity swarm workers cannot invoke `image-generator` directly.
- **target:** `AGENTS.md`
- **lenses:** `L2-8`
- **scorecard_dims:** `C3`, `C7`

### VF-32 — Internal hero IDs diverge from display names and portrait filenames with no canonical root lookup table
- **finding:** Internal hero IDs (`garrik`, `lyra`, `vaelen`, `mirella`, etc.) diverge from display names and portrait filenames with no lookup table linked from the repo root, causing multi-run rename searches and portrait-debugging turns.
- **evidence:**
  - `7a624ad6-78c0-43b5-97ef-4482312b6465` `2026-11-23T05:08:57Z` `"Still scoping: I've found where hero names live in \`shared/heroData.ts\`"`
  - `130593e0-0abe-4211-a710-b1382d7c6bc2` `2026-11-23T05:13:51Z` `"\`image_39\`, \`image_40\` and \`image_48\` aren't in the repo"`
  - `130593e0-0abe-4211-a710-b1382d7c6bc2` `2026-11-23T18:45:48Z` `"Why are their profile images missing?"`
- **frequency:** 2 / 31
- **cost:** 3 consecutive search runs (14 calls) in `7a624ad6` plus 2 portrait-debugging turns in `130593e0`
- **root_cause:** context
- **fix:** Link `docs/hero-roster-for-gemini.md` and include a compact Hero ID → Display Name → Model Folder → Portrait Path pointer in root `AGENTS.md`.
- **target:** `AGENTS.md`
- **lenses:** `L2-7`
- **scorecard_dims:** `A1`, `A4`

---

## Dropped / Merged Log

### Dropped Findings (6)

| Raw ID | Lens | Disposition | Reason |
|---|---|---|---|
| `L1-6` | `lens-01-corrections.md` | **Dropped — Already fixed** | 30–40 card deck vs 12–15 tile Poker Deck (Nov 22–24) is locked in `docs/context/REJECTED_IDEAS.md:6` and tested in `server/src/__tests__/PokerDeckAndEchoes.test.ts`; root-index authority gap is covered by `VF-01`. |
| `L1-7` | `lens-01-corrections.md` | **Dropped — Already fixed** | Legacy "pick 1 vs pick 2" level-up modal (Nov 22–24) is removed from `client/src/`, skill tree is tested in `SkillTree.test.ts`, and HUD rules are codified in `docs/context/STYLE_AND_FEEL.md:33-37`. |
| `L1-8` | `lens-01-corrections.md` | **Dropped — Already fixed** | Seed-varied Crimson north starter tile and `SpawnerHealthBar` are already regression-tested in `server/src/__tests__/Wave7F_CrimsonSpawnAndSpawners.test.ts`; Dec 1 question in `e623f5c5` asked why the tile is pre-populated by design. |
| `L4-2` | `lens-04-verification.md` | **Dropped — Single-session (<10 turns)** | Only 1 session (`3ea3ffe1`, 1 human turn), non-E1–E3. |
| `L6-6` | `lens-06-workflow-graph.md` | **Dropped — Single-session (<10 turns)** | Only 1 session (`405cf39e`, 2 extra turns), non-E1–E3; broader multi-session Meshy tabletop-base rules are covered by `VF-10`. |
| `L8-7` | `lens-08-permissions.md` | **Dropped — Single-session (<10 turns)** | Only 1 session (`d78044ee`, user explicitly prompted `"merge and push main"` 17s prior), non-E1–E3; `Bash(gh pr merge *)` is included in `VF-23`'s `permissions.ask` fix. |

### Merged Duplicates (24 merged into 16 multi-lens VFs)

| Raw ID | Lens | Merged Into | Overlap Summary |
|---|---|---|---|
| `L1-1` | `lens-01-corrections.md` | `VF-07` | Primary source (with `L5-7`) for dual-account `cgrisetti` vs `Clay4DevClarity` GitHub identity guard. |
| `L5-7` | `lens-05-context-bloat.md` | `VF-07` | Duplicate of `L1-1`: prose-only GitHub identity rule stalling late-session commits/pushes. |
| `L1-2` | `lens-01-corrections.md` | `VF-04` | Primary source (with `L5-6`, `L8-1`) for sandbox-blocked `rg` and repeated `grep -rn` preambles. |
| `L5-6` | `lens-05-context-bloat.md` | `VF-04` | Duplicate of `L1-2`/`L8-1`: `rg` blocked in long sessions and after `/compact`. |
| `L8-1` | `lens-08-permissions.md` | `VF-04` | Duplicate of `L1-2`/`L5-6`: `rg` blocked in Antigravity sandbox. |
| `L1-3` | `lens-01-corrections.md` | `VF-14` | Primary source (with `L7-5`) for hero/boss VFX quality bar banning flat solid circles/wedges. |
| `L7-5` | `lens-07-skills.md` | `VF-14` | Merged with `L1-3`: same hero/boss AAA evaluation loop (`da48cac4`, `925b24a1`). |
| `L1-4` | `lens-01-corrections.md` | `VF-05` | Primary source (with `L3-2`, `L4-6`, `L7-1`) for 3D `.glb` import, compression, and size-gate pipeline. |
| `L3-2` | `lens-03-iteration.md` | `VF-05` | Merged with `L1-4`/`L7-1`: skeletal animation clip checklist in the hero/boss `.glb` import skill. |
| `L4-6` | `lens-04-verification.md` | `VF-05` | Merged with `L1-4`/`L7-1`: missing automated `.glb`/portrait file-size gate in `check-deck-assets.mjs`. |
| `L7-1` | `lens-07-skills.md` | `VF-05` | Duplicate of `L1-4`/`L3-2`: missing repo-scoped `import-character-glb` skill. |
| `L1-5` | `lens-01-corrections.md` | `VF-06` | Merged with `L3-3`/`L7-2`: keeping `art-source/` and temp `*_meshy.sh` scripts untracked during releases. |
| `L3-3` | `lens-03-iteration.md` | `VF-06` | Merged with `L1-5`/`L7-2`: end-of-session commit/push/Render/untracked-file reminders. |
| `L7-2` | `lens-07-skills.md` | `VF-06` | Duplicate of `L1-5`/`L3-3`: missing `ship-to-render` release skill. |
| `L2-1` | `lens-02-navigability.md` | `VF-01` | Primary source (with `L2-4`, `L3-5`, `L3-6`) for missing root `AGENTS.md`/`CLAUDE.md` index. |
| `L2-4` | `lens-02-navigability.md` | `VF-01` | Merged with `L2-1`: long search/grep runs caused by missing single-source-of-truth root index. |
| `L3-5` | `lens-03-iteration.md` | `VF-01` | Merged with `L2-1`: retroactive UI/UX standards because root index doesn't link `STYLE_AND_FEEL.md`. |
| `L3-6` | `lens-03-iteration.md` | `VF-01` | Merged with `L2-1`: spec-vs-code contradictions because root index lacks an Architecture Snapshot. |
| `L2-2` | `lens-02-navigability.md` | `VF-02` | Primary source (with `L2-3`, `L5-3`) for monolithic hot-file re-reads (`GameRoom.ts`). |
| `L2-3` | `lens-02-navigability.md` | `VF-02` | Merged with `L2-2`: oversized client hot files (`main.ts`, `design-system.css`, `DungeonEntities.ts`, `DungeonScene.ts`). |
| `L5-3` | `lens-05-context-bloat.md` | `VF-02` | Duplicate of `L2-2`/`L2-3`: monolithic files causing 534 re-reads and 19 edit-target mismatches. |
| `L2-5` | `lens-02-navigability.md` | `VF-12` | Primary source (with `L6-3`) for stale Wave 4 docs and superseded `e44d928` worktrees. |
| `L6-3` | `lens-06-workflow-graph.md` | `VF-12` | Merged with `L2-5`: paused swarm resumed on stale `e44d928` branches after `main` advanced. |
| `L2-6` | `lens-02-navigability.md` | `VF-11` | Primary source (with `L8-3`) for staging `.glb` files in `~/Downloads` outside the workspace. |
| `L8-3` | `lens-08-permissions.md` | `VF-11` | Duplicate of `L2-6`: `~/Downloads` `.glb` access blocked by sandbox. |
| `L3-1` | `lens-03-iteration.md` | `VF-10` | Primary source (with `L7-4`) for missing Meshy asset brief (no tabletop bases, scales, polycounts). |
| `L7-4` | `lens-07-skills.md` | `VF-10` | Duplicate of `L3-1`: generic `meshy` skill lacking Procedura asset rules and MCP rig-limit note. |
| `L3-7` | `lens-03-iteration.md` | `VF-15` | Primary source (with `L4-5`) for missing headless bot-match pacing/balance assertions. |
| `L4-5` | `lens-04-verification.md` | `VF-15` | Merged with `L3-7`: missing full-match bot telemetry invariant (`objectiveContestRate > 0`). |
| `L3-8` | `lens-03-iteration.md` | `VF-03` | Primary source (with `L5-2`, `L6-1`) for multi-day mega-sessions chained across unrelated epics. |
| `L5-2` | `lens-05-context-bloat.md` | `VF-03` | Duplicate of `L3-8`/`L6-1`: `/compact` recycling pushing sessions >200k–500k tokens. |
| `L6-1` | `lens-06-workflow-graph.md` | `VF-03` | Duplicate of `L3-8`/`L5-2`: 4–9 unrelated epics accumulated in multi-day mega-sessions. |
| `L4-3` | `lens-04-verification.md` | `VF-08` | Primary source (with `L6-5`) for missing pre-deploy production-bundle smoke test. |
| `L6-5` | `lens-06-workflow-graph.md` | `VF-08` | Exact duplicate of `L4-3` (same 3 quotes: Render white page, 1-hit spawns, missing portraits). |
| `L4-4` | `lens-04-verification.md` | `VF-16` | Primary source (with `L4-7`) for post-merge constant drift (`TILE_SIZE` 48→64) passing tests. |
| `L4-7` | `lens-04-verification.md` | `VF-16` | Merged with `L4-4`: multi-site refactors passing verification with missed call sites (`skillPoints`). |
| `L4-8` | `lens-04-verification.md` | `VF-13` | Duplicate of `L6-4`: concurrent unisolated write sessions overwriting files and aborting `f58e7552`. |
| `L6-4` | `lens-06-workflow-graph.md` | `VF-13` | Primary source (with `L4-8`) for overlapping solo write sessions on same checkout. |
| `L6-7` | `lens-06-workflow-graph.md` | `VF-09` | Primary source (with `L7-3`) for stalled `run_workflow` codebase audit fan-out and Claude Code redo. |
| `L7-3` | `lens-07-skills.md` | `VF-09` | Merged with `L6-7`: missing `codebase-gap-audit` skill causing repeated boilerplate and cross-harness redo. |
