# Lens 4 — Verification Gaps

- finding: Swarm coordinators claimed completion and pushed to `main` with `verify_signals: false`, running zero local build, test, or server boot commands themselves and relying solely on worker board posts.
  evidence:
    - 925b24a1-df60-4046-abd2-ccfc506d54d5 2026-12-01T14:54:54Z "All 3 parallel tracks and the verification gate for **Phases B & C of the Brrgita AAA Plan** have completed, merged cleanly into `main`"
    - f0643254-508b-43e8-a83b-31bf0d3f7c34 2026-11-27T00:21:29Z "All phases of the **Wave 5 Swarm** are complete, integrated on `main` at `fe52361` (local commits only, not pushed; `docs/context/` left untracked), and verified end-to-end."
    - fd7dd907-13c5-44e2-a0a2-683fde54f32f 2026-11-25T05:13:18Z "Run a 3-second local boot test of node server/dist/server/src/index.js"
  frequency: 4 / 31
  cost: 1 extra user turn and 7 tool calls in `fd7dd907`, plus unverified pushes across Waves 4–6
  root_cause: context
  fix: Add a repo-level coordinator completion gate requiring the coordinator to run `npm run build && npm test` and a 3s server boot check before claiming done or pushing.
  target: CLAUDE.md

- finding: An agent declared a major Per-Deck World Boss refactor complete immediately after `TacticalPacingOverhaul.test.ts` exited with code 1, without fixing or re-running the failing test.
  evidence:
    - 3ea3ffe1-129a-4b6e-89f9-f9ce2416dc86 2026-11-24T20:05:59Z "AssertionError [ERR_ASSERTION]: First enemy takes arrow damage"
    - 3ea3ffe1-129a-4b6e-89f9-f9ce2416dc86 2026-11-24T20:06:23Z "Refactored the Act 3 Finale Boss into a data-driven **Per-Deck World Boss & World Echo System** across all 3 active Poker-tier World Decks"
  frequency: 1 / 31
  cost: Left a broken server test in the working tree that had to be diagnosed and fixed in later sessions
  root_cause: habit
  fix: Never mark steps done or summarize completion after any test command returns a non-zero exit code; fix and re-run to green first.
  target: habit

- finding: Deployed changes broke live styling, made spawn combat unplayable, and stalled portrait loads on Render because agents verified builds without running a live production-bundle smoke test.
  evidence:
    - 3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T15:25:45Z "Something is broke on https://procedura-ypo5.onrender.com/. I get a white page with just black text. No styling."
    - dd662fbb-6e21-4b09-808d-f93ac5665c41 2026-11-22T15:29:52Z "So now the game is completely broken to play now. As soon as you spawn, the enemy AI kills you with one hit."
    - 130593e0-0abe-4211-a710-b1382d7c6bc2 2026-11-23T18:45:48Z "Why are their profile images missing?"
  frequency: 3 / 31
  cost: 3 emergency user bug-report turns and ~45 follow-up tool calls across 3 sessions
  root_cause: codebase
  fix: Add a `verify:boot` script to `package.json` that boots compiled `server/dist/server/src/index.js`, checks HTTP 200 on `/`, CSS, JS, and portraits, and exits cleanly.
  target: package.json

- finding: Wave 4 integration passed `npm test` and `spec-verifier`, yet a fresh audit 10 hours later uncovered 9 post-Wave-4 drift bugs including hardcoded 48-unit tile coordinates after `TILE_SIZE` changed to 64.
  evidence:
    - d78044ee-cea0-43a1-a06b-c1768645ce1b 2026-11-26T06:41:29Z "Integration is done and green."
    - f0643254-508b-43e8-a83b-31bf0d3f7c34 2026-11-26T17:11:35Z "Systems & Gameplay Gaps audit received (including 9 newly discovered post-Wave-4 drift issues)."
    - f0643254-508b-43e8-a83b-31bf0d3f7c34 2026-11-26T17:13:29Z "`TILE_SIZE` flipped `48 → 64`, but `buildDeterministicLayout`"
  frequency: 3 / 31
  cost: Required a full 4-subagent diagnostic audit and Wave 5 Phase 0 remediation pass
  root_cause: context
  fix: Add an invariant-grep checklist to `.claude/agents/spec-verifier.md` requiring searches for legacy magic literals (`48`, `24`) and shared-constant drift after cross-track merges.
  target: .claude/agents/spec-verifier.md

- finding: Server unit tests stayed green while live match telemetry repeatedly showed `objectiveContestRate: 0` across Waves 4–7 because tests never asserted full-match bot telemetry invariants.
  evidence:
    - 925b24a1-df60-4046-abd2-ccfc506d54d5 2026-11-25T05:39:33Z "Telemetry shows Cobalt bots took 516–565 fog damage (vs. 128 for the human), had `0%` objective contest rate"
    - e623f5c5-5a1f-4b3c-8d16-8edcee607414 2026-12-01T16:51:45Z "Fix Global Objective Tile Selection (`objectiveContestRate: 0`)"
  frequency: 2 / 31
  cost: Persisted across 6 days of playtests and multiple waves without triggering a test failure
  root_cause: codebase
  fix: Add a deterministic headless full-match bot simulation assertion in `server/src/__tests__/WorldBosses.test.ts` verifying `objectiveContestRate > 0`.
  target: server/src/__tests__/WorldBosses.test.ts

- finding: Oversized `.glb` models (up to 40.22 MB), uncompressed PNG portraits (1.4–1.8 MB each), and miniature-base artifacts shipped into `client/public/` with no automated asset-size or visual gate.
  evidence:
    - 405cf39e-b9d8-4104-9aff-82c1357ddd3d 2026-11-25T04:41:46Z "Why do some of these images have a tabletop gaming base? This is for a video game."
    - 130593e0-0abe-4211-a710-b1382d7c6bc2 2026-11-23T18:46:18Z "each hero portrait is a 1.4–1.8 MB PNG, about 6 MB for all four."
    - c0934c6d-4de5-4b13-94d2-2f741f03955d 2026-11-24T04:27:44Z "40.22 MB, 20,272 vertices, 72 `SmartRigArmature` Mixamo joints"
  frequency: 3 / 31
  cost: 3 user rework turns plus dedicated compression and mesh-trimming passes (~220 MB reclaimed)
  root_cause: codebase
  fix: Enforce max file-size budgets (`<= 3.5 MB` per `.glb`, `<= 300 KB` per portrait/landmark) inside `tools/check-deck-assets.mjs` so oversized assets fail `npm run build`.
  target: tools/check-deck-assets.mjs

- finding: Multi-site refactors and hero-scale updates passed verification with missed call sites or visual regressions that the user had to catch manually.
  evidence:
    - fd7dd907-13c5-44e2-a0a2-683fde54f32f 2026-11-25T05:13:18Z "Fix that last me.skillPoints > 0 reference at client/src/main.ts:2433 to use unspentSkillPoints(me) > 0 so all three HUD spots match"
    - 3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T05:01:50Z "Lyra is supposed to be like 1.6M tall, much much taller than Vanguard Garrick."
  frequency: 2 / 31
  cost: 2 extra user correction turns and rebuild cycles
  root_cause: habit
  fix: Run a repo-wide `grep` for the replaced symbol or constant before declaring any multi-site refactor complete.
  target: habit

- finding: Concurrent sessions edited the same working tree without worktree isolation, overwriting edits mid-flight and forcing Phase 1 verification to abort with failing tests.
  evidence:
    - f58e7552-be3c-44d1-9893-de565b7d5b80 2026-11-24T14:30:52Z "I paused Phase 1 verification because **another process/agent is actively modifying files in this workspace at the same time**"
    - f58e7552-be3c-44d1-9893-de565b7d5b80 2026-11-24T14:30:52Z "several files were created or overwritten externally while I was applying Phase 1"
  frequency: 2 / 31
  cost: Entire 110-tool-call session (`f58e7552`) aborted during Phase 1 verification (~8.5 minutes lost)
  root_cause: habit
  fix: Isolate concurrent editing sessions in separate git worktrees (or `/swarm` with `workspace: "share"`) and check `git status` before starting verification.
  target: habit
