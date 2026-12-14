# Lens 7 — Skill Opportunities

- finding: Zero repo-scoped skills exist for importing, rigging, compressing, and wiring hero or boss `.glb` models, forcing multi-paragraph setup prompts across seven sessions.
  evidence:
    c0934c6d-4de5-4b13-94d2-2f741f03955d 2026-11-22T23:45:33Z "Task: Import, rig, shade, sync, and test the new playable hero character \"Mirella the Frostbinder\" (.glb) in the Procedura game repository."
    405cf39e-b9d8-4104-9aff-82c1357ddd3d 2026-11-25T04:24:37Z "Import, inspect, and integrate sneakworth.glb, barnaby.glb, and reginald.glb from my Downloads folder."
    e623f5c5-5a1f-4b3c-8d16-8edcee607414 2026-12-01T15:05:39Z "take all 4 unrigged Meshy GLBs from art-source/meshy-unrigged/ into fully rigged, WebP-optimized, animated, in-engine AAA characters"
  frequency: 7 / 31
  cost: ~20+ extra discovery/re-read tool calls per character import (344 tool calls in c0934c6d alone) plus repeated manual prompt authoring across 7 sessions
  root_cause: skill
  fix: Add a repo-scoped `import-character-glb` skill codifying reference-rig inspection, scaling/grounding, `tools/compress-models.mjs` WebP compression, client/server/preview wiring, and rig test verification.
  target: .claude/skills/import-character-glb/SKILL.md

- finding: The recurring multi-step build, test, git-hygiene, `gh` account switch, commit, push, and Render auto-deploy check has no skill, causing repeated manual reminders and follow-up turns.
  evidence:
    405cf39e-b9d8-4104-9aff-82c1357ddd3d 2026-11-25T04:49:25Z "run a final npm run build + test check, then stage, commit, and push this milestone (making sure art-source/ stays git-ignored"
    fd7dd907-13c5-44e2-a0a2-683fde54f32f 2026-11-25T05:08:43Z "stage, commit, and push Wave 1 + Wave 2 now using BypassSandbox: true (double-checking git status first so art-source/ and any temporary scripts stay untracked)."
    d78044ee-cea0-43a1-a06b-c1768645ce1b 2026-11-26T07:05:36Z "merge and push main so Render is running the latest"
  frequency: 14 / 31
  cost: 1-4 extra human turns per release (including `gh auth switch --user cgrisetti`, sandbox retries, and Render-readiness checks) across 14 sessions
  root_cause: skill
  fix: Add a `ship-to-render` skill that runs `npm run build` and test suites, verifies `art-source/` and temp scripts are untracked, checks `cgrisetti` git/gh auth, pushes `main`, and confirms Render deploy readiness.
  target: .claude/skills/ship-to-render/SKILL.md

- finding: Recurring read-only codebase gap audits and swarm wave-planning runs have no skill, forcing repeated boilerplate read-budget prompts and causing a full cross-harness duplicate run.
  evidence:
    933ea4aa-6cde-4317-9a40-d70ea8a76c44 2026-11-25T18:26:29Z "DO NOT edit any application source code in this turn."
    d78044ee-cea0-43a1-a06b-c1768645ce1b 2026-11-26T05:06:39Z "DO NOT edit any application source code in this turn."
    fd7dd907-13c5-44e2-a0a2-683fde54f32f 2026-11-25T04:49:06Z "Run a **strictly read-only, full-codebase diagnostic swarm** across the entire Procedura repository. Do NOT edit any files"
  frequency: 6 / 31
  cost: 62 tool calls and ~6 hours stalled in 933ea4aa before re-running the identical prompt in Claude Code (d78044ee), plus 5 spawned worker sessions
  root_cause: skill
  fix: Add a `codebase-gap-audit` skill encoding `docs/context/CONFLICT_RESOLUTIONS.md` precedence, `grep -rn` read-budget rules (avoiding blocked `rg`), domain boundaries, and `GAP_MATRIX.md` output schema.
  target: .claude/skills/codebase-gap-audit/SKILL.md

- finding: Invoking the generic `meshy` plugin skill without Procedura asset rules produced unwanted tabletop miniature bases and led to requests for unsupported Meshy MCP rigging.
  evidence:
    405cf39e-b9d8-4104-9aff-82c1357ddd3d 2026-11-25T04:41:46Z "Why do some of these images have a tabletop gaming base? This is for a video game."
    f0643254-508b-43e8-a83b-31bf0d3f7c34 2026-11-27T00:29:04Z "also add in things like character idle animations, attack animations, magic casting and other animations to the rigs via the Meshy mcp."
    130593e0-0abe-4211-a710-b1382d7c6bc2 2026-11-23T03:57:36Z "What approximate size in meters should i ask meshy to generate these into given that a main character human is 1.7m?"
  frequency: 6 / 31
  cost: 2 extra correction turns and a mesh-trimming/re-compression pass across 7 `.glb` models in 405cf39e, plus repeated scale and capability back-and-forth across 6 sessions
  root_cause: skill
  fix: Add a repo-scoped `meshy-procedura-asset` skill wrapping the `meshy` MCP with Procedura rules (no tabletop bases, y=0 grounding, meter scale table, 3k/6k/15k tri budgets, `compress-models.mjs`, and explicit note that Meshy MCP has no rig/animate tool).
  target: .claude/skills/meshy-procedura-asset/SKILL.md

- finding: Repeating the per-character AAA evaluation and swarm build-plan loop (abilities, animations, mesh, VFX against the Design Bible) has no skill, requiring fresh multi-step prompts per hero or boss.
  evidence:
    da48cac4-96de-42be-9abe-5cf0e3c4a266 2026-11-27T19:42:57Z "let's do an assessment specifically of Barnaby Cogsworth and specifically on his powers,  animations,  mesh."
    925b24a1-df60-4046-abd2-ccfc506d54d5 2026-12-01T14:15:42Z "take her from a current alpha version into a fully animated, fully rigged, AAA video game completed game character."
    925b24a1-df60-4046-abd2-ccfc506d54d5 2026-12-01T15:01:08Z "Please provide them the same animation, idle, attack, and rig upgrades you gave Brrgita."
  frequency: 3 / 31
  cost: 2-3 planning/handoff turns per character batch to re-derive evaluation criteria and convert plans into `/swarm` prompts
  root_cause: skill
  fix: Add a `hero-aaa-polish` skill that audits a target hero or boss against `docs/context/DESIGN_BIBLE.md` (kit numbers, rig clips, GLSL VFX, tests) and emits a wave-ready implementation plan.
  target: .claude/skills/hero-aaa-polish/SKILL.md

- finding: Playtest feedback and exported match-telemetry JSON reviews recur across four sessions with no skill to parse match stats and map pacing issues to balance config files.
  evidence:
    f1331986-3e21-4657-ad5e-a36a979dffc7 2026-11-23T00:59:27Z "As part of the playtesting cycle, I need to be able to track the stats, the gameplay, exactly how each game unfolded"
    e623f5c5-5a1f-4b3c-8d16-8edcee607414 2026-12-01T16:50:01Z "The most recent JSON shows a much more fun, engaging, and balanced match for the Human."
    e623f5c5-5a1f-4b3c-8d16-8edcee607414 2026-12-01T16:51:36Z "Can you build any recommendations how to improve the game based on this data?"
  frequency: 4 / 31
  cost: 2-4 extra exploratory turns per playtest cycle to locate telemetry fields, compare runs, and trace balance constants
  root_cause: skill
  fix: Add a `playtest-telemetry-review` skill that parses exported match JSON files (Act 1/2/3 pacing, TTK, K/D, bot behavior, boss timing) and outputs concrete diffs against `shared/balance/` and `server/src/ai/`.
  target: .claude/skills/playtest-telemetry-review/SKILL.md

- finding: Duplicate prompts from cross-tab mis-pastes and rapid double-submissions wasted turns and split context across five sessions.
  evidence:
    03fbf00d-6708-4927-abff-d27483fac3f0 2026-11-25T04:24:22Z "Great run. Hold off on regenerating any of the 5 NEEDS-REGEN images—those poses and silhouettes are keepers, especially balgorath.jpg."
    f1331986-3e21-4657-ad5e-a36a979dffc7 2026-11-24T04:21:44Z "The top bar of the ing-game HUD needs a design overhaul to make it more thematically consistent with the rest of the finished UX menus."
    3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T15:24:22Z "Okay, is GitHub the codebase ready for Render to run the most recent push?"
  frequency: 5 / 31
  cost: 6 wasted human turns (03fbf00d T2 mis-pasted 15s before 405cf39e T5; f1331986 T5 12s after T4; 3b9cc684 T11/T19; e623f5c5 T6 23s after T5)
  root_cause: habit
  fix: Check the active chat title before pasting handoff prompts and wait for the first tool/stream event (or interrupt before resending) instead of double-submitting.
  target: habit
