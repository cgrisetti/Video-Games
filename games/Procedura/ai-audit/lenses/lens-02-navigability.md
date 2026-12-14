# Lens 2 — Navigability

- finding: The repo has no root `CLAUDE.md` or `AGENTS.md`, forcing manual `docs/context/` priority prompts and wholesale 6–8 file spec reads (~26k–38k tokens).
  evidence: 933ea4aa-6cde-4317-9a40-d70ea8a76c44 2026-11-25T18:26:29Z "Read `docs/context/CONFLICT_RESOLUTIONS.md` FIRST—it overrides any ambiguity or contradiction in `DESIGN_BIBLE.md`, `STYLE_AND_FEEL.md`, `REJECTED_IDEAS.md`, and the existing codebase."
  evidence: 32eeb34b-9055-4996-bab6-cd8db1e07694 2026-11-25T19:43:18Z "First read docs/context/CONFLICT_RESOLUTIONS.md (highest authority), then the sections of docs/context/DESIGN_BIBLE.md, docs/context/STYLE_AND_FEEL.md, docs/context/REJECTED_IDEAS.md relevant to your domain."
  evidence: d78044ee-cea0-43a1-a06b-c1768645ce1b 2026-11-26T06:05:19Z "1. `docs/context/ANSWERS_LOCKED.md` (highest authority; also honor `CONFLICT_RESOLUTIONS.md` if present)"
  frequency: 10 / 31
  cost: 6–8 spec file reads (~26k–38k tokens) per planning session plus repeated priority-order prompt pasting across 7 sessions
  root_cause: context
  fix: Create a root `CLAUDE.md` declaring the repo map, canonical `docs/context/` authority order, and a one-line table of when to read each spec file.
  target: CLAUDE.md

- finding: Monolithic `server/src/GameRoom.ts` (11,091 lines) drives extreme file re-reads and repeated `grep`/`sed` method hunts across nearly every gameplay session.
  evidence: 03d9c8f4-e47d-4926-819f-c1f906db039d 2026-11-22T14:25:06Z "grep -n \"public \|private \" server/src/GameRoom.ts | head -n 90"
  evidence: 3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T19:46:33Z "grep -n \"public handle\" server/src/GameRoom.ts"
  evidence: d78044ee-cea0-43a1-a06b-c1768645ce1b 2026-11-26T06:07:21Z "sed -n 7138,7152p server/src/GameRoom.ts"
  frequency: 8 / 31
  cost: 368 `read_file` calls in `index.json` (up to 137 reads in `03d9c8f4` and 85 in `dd662fbb`) plus dozens of `grep`/`sed` probe calls
  root_cause: codebase
  fix: Add a top-of-file section index in `server/src/GameRoom.ts` (or `server/CLAUDE.md`) and extract cohesive subsystems (drafts, combat, bosses, snapshots) into `server/src/game/`.
  target: server/src/GameRoom.ts

- finding: Oversized client files (`main.ts` 3,052 lines, `DungeonEntities.ts` 4,431 lines, `DungeonScene.ts` 2,395 lines, `design-system.css` 5,973 lines) and unmapped `client/src/` folders trigger heavy re-reads and wrong-path errors.
  evidence: 3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T03:32:25Z "Encountered error in step execution: file does not exist"
  evidence: dd662fbb-6e21-4b09-808d-f93ac5665c41 2026-11-22T14:23:54Z "wc -l client/src/styles/design-system.css; grep -n \"4-CORNER COMBAT HUD\" client/src/styles/design-system.css"
  evidence: d58c6ffe-9c4d-4eb1-8cac-3b812a30cdcf 2026-11-23T17:24:19Z "sed -n 3400,3540p client/src/styles/design-system.css"
  frequency: 9 / 31
  cost: 247 re-read tool calls across `main.ts` (116), `DungeonScene.ts` (50), `design-system.css` (50), and `DungeonEntities.ts` (31) plus failed path guesses
  root_cause: context
  fix: Add `client/CLAUDE.md` mapping `client/src/{three,entities,scene,ui,styles}` and listing section anchors for `main.ts` and `design-system.css`.
  target: client/CLAUDE.md

- finding: Agents execute long consecutive search/grep runs (4–28 calls) to locate balance constants, protocol types, hero definitions, and UI handlers across `shared/`, `server/`, and `client/`.
  evidence: 933ea4aa-6cde-4317-9a40-d70ea8a76c44 2026-11-26T00:34:43Z "grep -rn \"export const TILE_SIZE\|const TILE_SIZE\|TILE_WORLD_SIZE\|TILE_SPACING\s*=\" shared server/src client/src"
  evidence: 3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T19:46:33Z "grep -nE \"openingDraft|currentPickerId\" server/src/GameRoom.ts"
  evidence: d78044ee-cea0-43a1-a06b-c1768645ce1b 2026-11-26T05:08:16Z "rg -n \"chill|Chill\" shared/balanceConfig.ts server/src/game/inputHandler.ts"
  frequency: 10 / 31
  cost: 32 runs of 4+ consecutive search/grep calls (180+ tool calls total; up to 28 consecutive calls in `933ea4aa` and 6 runs in `d78044ee`)
  root_cause: context
  fix: Add a single-source-of-truth file index (balance constants, protocol schemas, hero data, match state machine, UI panels) to root `CLAUDE.md`.
  target: CLAUDE.md

- finding: Stale point-in-time planning docs (`GAP_MATRIX.md`, `WAVE4_RUN_REPORT.md`, `SWARM_EXECUTION_PLAN.md`) and superseded `e44d928` Wave 4 worktrees remain live alongside active specs, risking regressions and wasted audits.
  evidence: f0643254-508b-43e8-a83b-31bf0d3f7c34 2026-11-26T17:13:29Z "### 1.1 Newly Uncovered Post-Wave-4 Bugs & Drift (Not in `GAP_MATRIX.md`)"
  evidence: d78044ee-cea0-43a1-a06b-c1768645ce1b 2026-11-26T06:14:19Z "The repo already has four Antigravity worktrees, all at `e44d928`. I'll leave them alone and mention them at the end."
  evidence: 925b24a1-df60-4046-abd2-ccfc506d54d5 2026-12-01T14:02:58Z "Do NOT merge the stale Wave 3 branches into `main`"
  frequency: 3 / 31
  cost: 1 extra verification gate and merge-blocker turn in `925b24a1`, plus ~22k tokens re-reading superseded Wave 4 planning docs in `f0643254` and `da48cac4`
  root_cause: context
  fix: Archive completed wave reports, `GAP_MATRIX.md`, `CLARIFICATION_QUESTIONS.md`, and `SWARM_EXECUTION_PLAN.md` under `docs/context/archive/`, and prune merged/superseded worktrees immediately.
  target: docs/context/GAP_MATRIX.md

- finding: Incoming 3D `.glb` assets are staged in `~/Downloads` outside the workspace, causing repeated `ls`/`find` hunts and sandbox `Operation not permitted` retry loops.
  evidence: 3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T03:30:20Z "zsh:1: no matches found: /Users/claygrisetti/Downloads/*.glb"
  evidence: c0934c6d-4de5-4b13-94d2-2f741f03955d 2026-11-22T23:46:00Z "ls: /Users/claygrisetti/Downloads/mirella.glb: Operation not permitted"
  evidence: 03fbf00d-6708-4927-abff-d27483fac3f0 2026-11-25T04:24:22Z "Batch 4 Imports: Import, inspect, and integrate sneakworth.glb, barnaby.glb, and reginald.glb from my Downloads folder."
  frequency: 8 / 31
  cost: 2–4 wasted shell/permission-retry tool calls per model import across 8 sessions
  root_cause: habit
  fix: Save downloaded Meshy `.glb` files directly into a repo-local `art-source/inbox/` folder and document the `art-source/` to `client/public/models/` pipeline in `CLAUDE.md`.
  target: habit

- finding: Internal hero IDs (`garrik`, `lyra`, `vaelen`, `mirella`) diverge from player-facing display names and portrait filenames with no canonical lookup table, causing multi-run renames and portrait confusion.
  evidence: 7a624ad6-78c0-43b5-97ef-4482312b6465 2026-11-23T05:08:57Z "Still scoping: I've found where hero names live in `shared/heroData.ts`"
  evidence: 130593e0-0abe-4211-a710-b1382d7c6bc2 2026-11-23T05:13:51Z "`image_39`, `image_40` and `image_48` aren't in the repo"
  evidence: 130593e0-0abe-4211-a710-b1382d7c6bc2 2026-11-23T18:45:48Z "Why are their profile images missing?"
  frequency: 2 / 31
  cost: 3 consecutive search runs (14 calls) in `7a624ad6` plus 2 portrait-debugging turns in `130593e0`
  root_cause: context
  fix: Add a compact Hero ID -> Display Name -> Model Folder -> Portrait Path table to `CLAUDE.md` (or link `docs/hero-roster-for-gemini.md` from `CLAUDE.md`).
  target: CLAUDE.md

- finding: Undocumented harness subagent boundaries cause agents to invoke unregistered or worker-inaccessible agents (`spec-verifier`, `image-generator`) and block mid-run.
  evidence: d78044ee-cea0-43a1-a06b-c1768645ce1b 2026-11-26T06:13:37Z "Agent type 'spec-verifier' not found."
  evidence: 405cf39e-b9d8-4104-9aff-82c1357ddd3d 2026-11-25T04:18:19Z "Swarm workers don't have `image-generator` access directly, so I'm fanning out the 14 `image-generator` subagents from the coordinator"
  frequency: 2 / 31
  cost: Blocked swarm workers (`boss-1`, `art2d`) requiring coordinator fan-out in `405cf39e`, and failed verifier dispatch in `d78044ee`
  root_cause: harness config
  fix: Document in `CLAUDE.md` that `.claude/agents/*.md` definitions load only at session start and that Antigravity swarm workers cannot invoke `image-generator` directly.
  target: CLAUDE.md
