# Legends of Procedura — Session Hygiene & Parallel Workflow Habits

Codified daily operating habits for **Antigravity** and **Claude Code** sessions working on Procedura. These practices prevent context-window degradation, unisolated write collisions, cross-repo bleed, and stale-branch merge traps.

## 1. Start a Fresh Session at Every Milestone, Epic Pivot, or First Compaction
- Never chain multiple unrelated epics or waves into one multi-day thread via repeated `/compact` cycles.
- When a milestone commits (or when a session hits its first compaction), start a fresh session with a compact 5-line handoff:
  ```text
  SHA: <HEAD short SHA>
  Done: <1-line summary of merged/committed work>
  Next: <exact spec / backlog rank / target files>
  Open risks: <blockers or unverified paths>
  Verify: <last passing command, e.g. npm run verify:release>
  ```

## 2. Isolate Concurrent Writers in Worktrees
- **Never** run two unisolated write sessions against the same checkout at the same time.
- Either commit Phase A cleanly before starting Phase B, or isolate every concurrent writer:
  - **Antigravity:** Use `/swarm` with `workspace: "share"` (or `"branch"`) and strictly disjoint owned-file lists per worker.
  - **Claude Code:** Use worktree-isolated subagents (`isolation: worktree`, see `.claude/agents/track-worker.md`).

## 3. Fan Out `/swarm` Upfront on 2+ Disjoint Tracks
- Whenever a brief splits cleanly into 2 or more independent tracks (e.g., multiple bosses/heroes, independent server vs. client subsystems, or implementation + read-only audit), fan out into parallel workers upfront rather than grinding sequentially in a single zero-subagent thread.
- Give each worker explicit file ownership, a clear verification command, and a single deliverable format.

## 4. Drop Downloaded Meshy `.glb` Assets Inside the Workspace
- Stage downloaded Meshy `.glb` files directly inside the gitignored `art-source/` workspace drop zone (e.g., an `inbox/` subfolder) instead of leaving them in `~/Downloads`.
- Keeping raw downloads inside the workspace eliminates `Operation not permitted` sandbox blocks without needing unsandboxed retries.

## 5. Keep Unrelated Projects (e.g., `AcreMind`) in Their Own Workspace
- Open `AcreMind` and any other unrelated repositories in their own dedicated workspace directory/window.
- Mixing unrelated repositories in a Procedura session pollutes transcript history, loads irrelevant context, and risks wrong-account GitHub operations.

## 6. Check Active Chat Title & Stream Start Before Submitting
- Verify the active chat title/workspace before pasting a handoff prompt to avoid cross-tab mis-pastes.
- After submitting a prompt, wait for the first stream or tool-call event before resending to prevent duplicate submissions.

## 7. Check Branch Freshness Before Resuming Any Paused Swarm
- Before resuming a paused swarm or worker branch, check how far `main` has moved ahead:
  ```bash
  git rev-list --count <branch-base>..main
  ```
- If `main` has advanced, rebase or discard stale worker branches and prune finished worktrees (`git worktree list` / `git worktree remove`) before spawning new work.
