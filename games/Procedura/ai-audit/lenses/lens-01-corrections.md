# Lens 1 — Repeated Corrections

- finding: The GitHub CLI repeatedly defaulted to the work account (`Clay4DevClarity`) or failed HTTPS auth, forcing the user to manually switch to `cgrisetti` and restate the personal-identity rule.
  evidence: f307f202-c3bd-4be8-a399-14ebc86b3f35 2026-11-23T04:59:09Z "gh auth switch --user cgrisetti"
  evidence: d78044ee-cea0-43a1-a06b-c1768645ce1b 2026-11-26T07:02:58Z "switch to cgrisetti in gh"
  evidence: 063cd277-88de-4544-b29d-69eb2c32cc92 2026-11-27T13:41:23Z "Before any commit, push, PR or `gh` command, run the identity checks in my global CLAUDE.md. Never use the DevClarity identity."
  frequency: 4 / 31
  cost: 10 extra turns and 27 tool calls (~14 min across 4 sessions)
  root_cause: context
  fix: Add a repo-root CLAUDE.md rule pinning Procedura to `cgrisetti` and add a pre-push hook verifying `gh auth` and `git config user.email`.
  target: CLAUDE.md

- finding: Because no repo-root context file codifies sandbox and read-budget rules, agents repeatedly hit `operation not permitted: rg` while the user had to re-paste `grep -rn` and file-skip rules in audit prompts.
  evidence: 933ea4aa-6cde-4317-9a40-d70ea8a76c44 2026-11-25T18:26:29Z "Do NOT dump entire large files into context indiscriminately."
  evidence: 32eeb34b-9055-4996-bab6-cd8db1e07694 2026-11-25T19:43:18Z "Note: `rg` is not permitted in the shell; use `grep -rn` instead."
  evidence: e623f5c5-5a1f-4b3c-8d16-8edcee607414 2026-12-01T15:58:16Z "zsh:1: operation not permitted: rg"
  frequency: 13 / 31
  cost: 8 failed `rg` tool calls across 7 sessions plus 7 repeated prompt preambles
  root_cause: context
  fix: Create a repo-root CLAUDE.md mandating `grep -rn` instead of `rg`, skipping `node_modules/`/`dist/`/binaries, and reading `docs/context/CONFLICT_RESOLUTIONS.md` first.
  target: CLAUDE.md

- finding: The user repeatedly had to reject flat solid circles, wedges, and generic placeholder meshes when auditing heroes and bosses, restating the same in-engine VFX bar across three waves.
  evidence: da48cac4-96de-42be-9abe-5cf0e3c4a266 2026-11-27T19:42:57Z "all of the effects and abilities are fully baked rather than being copied or generic versions that just have circles and arcs."
  evidence: 925b24a1-df60-4046-abd2-ccfc506d54d5 2026-12-01T14:15:42Z "all of her effects are in the game engine rather than just being solid circles or solid wedges."
  evidence: e623f5c5-5a1f-4b3c-8d16-8edcee607414 2026-12-01T15:05:39Z "no flat solid circles, wedges, or primitive-sculpted boss stand-ins"
  frequency: 3 / 31
  cost: 4 rework turns, 99 coordinator tool calls, and ~72 min across 3 sessions
  root_cause: context
  fix: Add an explicit VFX quality bar to `docs/context/STYLE_AND_FEEL.md` banning flat circle/wedge primitives and requiring custom GLSL/meshes with `.dispose()`.
  target: docs/context/STYLE_AND_FEEL.md

- finding: Agents imported raw multi-megabyte Meshy `.glb` models until the user repeatedly instructed WebP texture conversion, mesh decimation, and `<3.5-4 MB` budgets via `tools/compress-models.mjs`.
  evidence: f307f202-c3bd-4be8-a399-14ebc86b3f35 2026-11-23T04:21:25Z "Resize the textures to 2K (1K for the chest and idol) and convert to WebP, keeping the originals out of the build."
  evidence: 405cf39e-b9d8-4104-9aff-82c1357ddd3d 2026-11-25T04:24:37Z "Add the hero folders to tools/compress-models.mjs and run compression to reclaim that ~260 MB, then verify npm run build:client."
  evidence: e623f5c5-5a1f-4b3c-8d16-8edcee607414 2026-12-01T15:05:39Z "Every rigged .glb must be < 3.5 MB (down from 11–16 MB unrigged PNGs via WebP texture conversion / mesh optimization)"
  frequency: 4 / 31
  cost: 5 turns, 138 tool calls, and ~59 min of retroactive compression and decimation passes
  root_cause: skill
  fix: Create a repo `glb-asset-import` skill enforcing `tools/compress-models.mjs`, WebP conversion, `<3.5 MB` size checks, and no tabletop bases on every new `.glb`.
  target: .claude/skills/glb-asset-import/SKILL.md

- finding: Before commits and pushes, the user repeatedly had to remind agents to keep `art-source/` and temporary Meshy helper scripts untracked.
  evidence: f307f202-c3bd-4be8-a399-14ebc86b3f35 2026-11-23T04:21:25Z "keeping the originals out of the build."
  evidence: 405cf39e-b9d8-4104-9aff-82c1357ddd3d 2026-11-25T04:49:25Z "making sure art-source/ stays git-ignored and no temp scripts like upload_7_meshy.sh or download_7_meshy.sh get committed"
  evidence: fd7dd907-13c5-44e2-a0a2-683fde54f32f 2026-11-25T05:08:43Z "double-checking git status first so art-source/ and any temporary scripts stay untracked"
  frequency: 3 / 31
  cost: 3 extra commit-hygiene instructions and verification passes across 3 sessions
  root_cause: codebase
  fix: Add `*_meshy.sh` and temporary script patterns to `.gitignore` alongside `art-source/`, and forbid blind `git add -A` in `CLAUDE.md`.
  target: .gitignore

- finding: The user had to correct the oversized 30-40 card tile deck down to a compact 12-15 tile pool across three separate sessions before the Poker Deck size finally stuck.
  evidence: dd662fbb-6e21-4b09-808d-f93ac5665c41 2026-11-22T05:00:24Z "30 to 40 tiles or cards is way too big. It's just too many placements going on."
  evidence: f1331986-3e21-4657-ad5e-a36a979dffc7 2026-11-23T01:24:49Z "a 35-card deck is bloated for ~15-tile matches, and AI Hero Bots are overtuned in PvP."
  evidence: 03d9c8f4-e47d-4926-819f-c1f906db039d 2026-11-24T04:28:56Z "I worry that the current ~35 card pool is too large"
  frequency: 3 / 31
  cost: 4 turns and 185 tool calls across 3 sessions re-scoping deck size
  root_cause: context
  fix: Point every session from a repo-root `CLAUDE.md` to `docs/context/CONFLICT_RESOLUTIONS.md` and `docs/context/ANSWERS_LOCKED.md` as mandatory pre-edit authority.
  target: CLAUDE.md

- finding: The user had to twice correct top-of-screen HUD clutter/overlap and the bolted-on "pick 1 vs pick 2" level-up modal before it was removed in favor of the skill tree.
  evidence: 3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T22:51:26Z "the top of the screen is so cluttered with updates, notifications, game heads-up display items, and content that it is completely unusable."
  evidence: f1331986-3e21-4657-ad5e-a36a979dffc7 2026-11-24T04:21:32Z "Additionally all clipping and overlap issues need to be resolved."
  evidence: f1331986-3e21-4657-ad5e-a36a979dffc7 2026-11-24T04:21:32Z "Also please remove the \"level up\" pick 1 and pick 2 pop up modal a the bottom of the screen."
  frequency: 2 / 31
  cost: 3 turns (including 1 duplicate resend), 236 tool calls, and ~21.5 min across 2 sessions
  root_cause: context
  fix: Codify the single top-banner HUD constraint and skill-tree-only level-up rule in `docs/context/REJECTED_IDEAS.md` so legacy modals are never reintroduced.
  target: docs/context/REJECTED_IDEAS.md

- finding: Missing mob spawn camp health bars and the identical pre-populated tile north of the Crimson fountain resurfaced across multiple waves despite prior fix plans.
  evidence: 925b24a1-df60-4046-abd2-ccfc506d54d5 2026-11-25T05:39:33Z "Cut mob density/aggro, add camp leashing, cut spawner HP 15–20%, add spawner health bars"
  evidence: da48cac4-96de-42be-9abe-5cf0e3c4a266 2026-11-27T05:08:39Z "everytime I spawn in the Crimson side, the square immediately to the North is always the same, that needs to change."
  evidence: e623f5c5-5a1f-4b3c-8d16-8edcee607414 2026-12-01T15:58:01Z "Why is the first tile north of the starting fountain always already populated?"
  frequency: 3 / 31
  cost: 4 turns and 64 tool calls across 3 sessions re-investigating spawner UI and starting-tile behavior
  root_cause: codebase
  fix: Add regression tests in `server/src/__tests__/WorldArchitecture.test.ts` verifying spawner HP state exposure and non-hardcoded starting-tile draws.
  target: server/src/__tests__/WorldArchitecture.test.ts
