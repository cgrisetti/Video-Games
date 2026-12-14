# Lens 6 — Workflow Graph

- finding: Multi-day and multi-compaction mega-sessions accumulate 4–9 unrelated epics in one thread instead of splitting into phase-scoped sessions with stored handoff artifacts.
  evidence:
    - 03d9c8f4-e47d-4926-819f-c1f906db039d 2026-11-24T04:37:59Z "# Legends of Procedura — Structural Overhaul Spec (Phases 1 & 2)"
    - dd662fbb-6e21-4b09-808d-f93ac5665c41 2026-11-23T01:17:34Z "# Feature Spec: Match Telemetry, Pacing Diagnostics & 3-Way Replay Logger"
    - 3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T22:44:13Z "Now continue implementing Phases B, C, and D."
  frequency: 6 / 31
  cost: 12 compactions, 3,119 tool calls, and 270 rereads of `server/src/GameRoom.ts` across `3b9cc684` (48), `dd662fbb` (85), and `03d9c8f4` (137)
  root_cause: habit
  fix: End each session at a milestone commit with a short handoff note in `docs/context/`, and open a fresh session before starting the next epic or after 1 compaction.
  target: habit

- finding: Multi-track and multi-phase architectural overhauls execute sequentially in a single agent with zero subagents instead of fanning out independent tracks in parallel.
  evidence:
    - 6ad8cdfa-3fe2-4283-8d96-11ec43fdf620 2026-11-24T03:45:25Z "Work through this in two distinct tracks: **Track 1 is a code implementation + test task**; **Track 2 is a read-only analysis and design report**"
    - 3ea3ffe1-129a-4b6e-89f9-f9ce2416dc86 2026-11-24T14:18:20Z "Refactor the Act 3 Finale Boss from a hardcoded **Grommak** spawn into a data-driven **Per-Deck World Boss System**"
    - f58e7552-be3c-44d1-9893-de565b7d5b80 2026-11-24T14:22:19Z "Execute this complete architectural upgrade across **three clean, testable phases**"
  frequency: 5 / 31
  cost: 1,150+ sequential tool calls across 5 zero-subagent sessions (up to 5.8 hours in `3ea3ffe1` and 3.0 hours / 668k context tokens in `d58c6ffe`)
  root_cause: habit
  fix: Whenever a brief contains 2+ disjoint tracks (e.g., code implementation vs. read-only log audit, or 3 independent per-deck bosses), launch `/swarm` or parallel subagents upfront.
  target: habit

- finding: Paused swarm sessions are resumed days later on stale worktrees after `main` has moved ahead, wasting entire parallel worker runs and risking branch regressions.
  evidence:
    - 925b24a1-df60-4046-abd2-ccfc506d54d5 2026-11-28T16:11:07Z "`main` is now at `5fbd762` and **already includes Wave 4"
    - 925b24a1-df60-4046-abd2-ccfc506d54d5 2026-12-01T14:02:58Z "Do NOT merge the stale Wave 3 branches into `main`"
  frequency: 2 / 31
  cost: 4 full parallel worker implementations discarded (`world-deck-tiles`, `mobs-spawners-ui`, `bot-navigation`, `economy-pacing-15m`) plus an extra verification audit turn across a 6.39-day span
  root_cause: habit
  fix: Check `git rev-list --count <base>..main` before resuming any paused swarm; if `main` advanced, kill the stale swarm and start fresh from `HEAD`.
  target: habit

- finding: Overlapping solo write sessions run concurrently against the same repo checkout with conflicting specs instead of serialized phases or isolated worktrees.
  evidence:
    - 3ea3ffe1-129a-4b6e-89f9-f9ce2416dc86 2026-11-24T14:18:20Z "Refactor the Act 3 Finale Boss from a hardcoded **Grommak** spawn into a data-driven **Per-Deck World Boss System**"
    - f58e7552-be3c-44d1-9893-de565b7d5b80 2026-11-24T14:22:19Z "Execute this complete architectural upgrade across **three clean, testable phases**"
    - 7a624ad6-78c0-43b5-97ef-4482312b6465 2026-11-23T05:08:26Z "It has uncommitted edits across `client/src` and `server/src`"
  frequency: 5 / 31
  cost: 380 overlapping tool calls duplicating the 3-boss/12-echo architecture across `3ea3ffe1` and `f58e7552` plus manual conflict-avoidance constraints in `7a624ad6`
  root_cause: habit
  fix: Never run two unisolated write sessions against the same checkout; commit Phase A first or coordinate parallel edits inside one `/swarm` using `workspace:"share"`.
  target: habit

- finding: Combined multi-feature commits are pushed to Render without a post-merge production smoke check, shipping broken styling, 1-shot AI combat, and 12 MB unoptimized portraits.
  evidence:
    - 3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T15:25:45Z "Something is broke on https://procedura-ypo5.onrender.com/. I get a white page with just black text. No styling."
    - dd662fbb-6e21-4b09-808d-f93ac5665c41 2026-11-22T15:29:52Z "So now the game is completely broken to play now. As soon as you spawn, the enemy AI kills you with one hit."
    - 130593e0-0abe-4211-a710-b1382d7c6bc2 2026-11-23T18:45:48Z "Why are their profile images missing?"
  frequency: 3 / 31
  cost: 3 emergency post-deploy hotfix rounds (~120+ tool calls and ~45 minutes across 3 sessions)
  root_cause: skill
  fix: Add a single `npm run verify:release` gate (typecheck, server/client tests, asset-size budget check, and built `client/dist` smoke check) before pushing to `main`.
  target: package.json

- finding: Generated 2D Meshy reference images are piped straight into paid 3D Meshy conversion and compression without a human silhouette gate, forcing post-hoc geometry surgery.
  evidence:
    - 405cf39e-b9d8-4104-9aff-82c1357ddd3d 2026-11-25T04:41:46Z "Why do some of these images have a tabletop gaming base? This is for a video game."
  frequency: 1 / 31
  cost: 7 Meshy 3D generations with unwanted tabletop bases plus 2 extra turns and a full `@art2d` mesh-clipping and recompression rework pass
  root_cause: habit
  fix: Insert a mandatory user visual-inspection checkpoint on 2D reference sheets before dispatching Meshy image-to-3D jobs.
  target: habit

- finding: An unverified `run_workflow` audit fan-out stalled for over 5 hours without writing its required output artifacts, forcing a manual fallback and a full redo in Claude Code.
  evidence:
    - 933ea4aa-6cde-4317-9a40-d70ea8a76c44 2026-11-25T19:13:05Z "Relaunching the domain audits with the correct API, while I continue the targeted checks."
    - 933ea4aa-6cde-4317-9a40-d70ea8a76c44 2026-11-26T00:34:43Z "continue"
  frequency: 7 / 31
  cost: 98 wasted tool calls across 6 Antigravity sessions (`933ea4aa` + 5 unnamed worker runs), >5 hours of stall, and a 361-tool-call redo in `d78044ee`
  root_cause: harness config
  fix: Use `/swarm` with explicit worker briefs and an artifact-existence check (`GAP_MATRIX.md`, `CLARIFICATION_QUESTIONS.md`) instead of unguarded `run_workflow` scripts for multi-domain repo audits.
  target: habit

- finding: Unrelated project work for the AcreMind homestead app is executed inside the Procedura workspace across multiple sessions, bloating context and polluting repo session history.
  evidence:
    - 9a36d72c-9ccb-4219-bd6b-64ac26e7976c 2026-11-27T04:17:30Z "Start Phase 0 here in a new folder called AcreMind, and install Docker, Supabase CLI, Vercel CLI via terminal/etc"
    - 063cd277-88de-4544-b29d-69eb2c32cc92 2026-11-27T13:41:23Z "Apply contract 0.4.3 to AcreMind and run its fix round."
  frequency: 2 / 31
  cost: 201 tool calls and 722k peak context tokens (highest in the audit) while loading Procedura workspace context for an unrelated Next.js/Supabase app
  root_cause: habit
  fix: Open a dedicated workspace directory for separate projects (`AcreMind`) rather than launching their planning and build sessions inside the `Procedura` workspace.
  target: habit
