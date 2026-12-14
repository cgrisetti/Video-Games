# Lens 3 — Iteration Cost

Analysis of the highest-turn sessions in `ai-audit/index.json` (led by `3b9cc684` at 23 turns, `6ad8cdfa` at 22, `dd662fbb` and `130593e0` at 18, `d78044ee` at 13, `f307f202` at 12, `405cf39e` at 10, `03d9c8f4` at 9, `da48cac4` at 8, and `f0643254` / `e623f5c5` at 7), focusing on constraints and requirements that arrived after Turn 1.

- finding: 3D asset and Meshy generation constraints (no tabletop bases, canonical heights/scales, polycount limits, and GLB compression) arrive after models are generated instead of in an upfront asset brief.
  evidence:
    405cf39e-b9d8-4104-9aff-82c1357ddd3d 2026-11-25T04:41:46Z "Why do some of these images have a tabletop gaming base? This is for a video game."
    3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T05:01:50Z "Lyra is supposed to be like 1.6M tall, much much taller than Vanguard Garrick. are you able to make that adjustment to their models?"
    130593e0-0abe-4211-a710-b1382d7c6bc2 2026-11-23T03:57:36Z "What approximate size in meters should i ask meshy to generate these into given that a main character human is 1.7m?"
  frequency: 5 / 31
  cost: 11 extra turns and 80+ tool calls trimming tabletop bases off 7 GLBs, rescaling heroes, and retrofitting 650 MB of models with compression.
  root_cause: skill
  fix: Add a repo-level Meshy asset-brief skill specifying no tabletop bases, canonical hero/prop scale table, bottom-center origin, polycount caps, and mandatory `compress-models.mjs` post-processing.
  target: .claude/skills/meshy-asset-brief/SKILL.md

- finding: Skeletal animation clip requirements (idle, strafing/backpedaling, attack, and casting) arrive after static or walk-only hero and boss GLBs are imported into the scene.
  evidence:
    3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T02:20:32Z "Thane Garrik's 3D `.glb` model is successfully imported into the Three.js scene, but he currently renders as a stiff, wobbling T-Pose."
    130593e0-0abe-4211-a710-b1382d7c6bc2 2026-11-23T04:24:15Z "Their idle animations on the character selection menu are lifeless and awkward."
    f0643254-508b-43e8-a83b-31bf0d3f7c34 2026-11-27T00:29:04Z "also add in things like character idle animations, attack animations, magic casting and other animations to the rigs via the Meshy mcp."
  frequency: 5 / 31
  cost: 8 extra turns and 140+ tool calls re-rigging Garrik, adding `LocomotionBlender`, auditing walk-only hero GLBs, and regenerating character/boss animation plans.
  root_cause: skill
  fix: Create a hero/boss import skill template that requires an explicit animation clip checklist (`idle`, `walk`, `run`, `strafe`, `attack`, `cast`, `die`) before integration begins.
  target: .claude/skills/hero-import/SKILL.md

- finding: GitHub account switching (`cgrisetti`), Render auto-deploy expectations, and untracked-artifact exclusions (`art-source/`, temp scripts) are re-specified in extra end-of-session turns.
  evidence:
    d78044ee-cea0-43a1-a06b-c1768645ce1b 2026-11-26T07:02:58Z "switch to cgrisetti in gh"
    405cf39e-b9d8-4104-9aff-82c1357ddd3d 2026-11-25T04:49:25Z "making sure art-source/ stays git-ignored and no temp scripts like upload_7_meshy.sh or download_7_meshy.sh get committed"
    6ad8cdfa-3fe2-4283-8d96-11ec43fdf620 2026-11-23T22:55:56Z "Do you need to push and commit all chages so it's live on the render website?"
  frequency: 14 / 31
  cost: 28+ extra turns and 95+ tool calls across 14 sessions (including 6 git-auth turns in `3b9cc684` and 4 commit/PR/merge turns each in `d78044ee` and `f307f202`).
  root_cause: context
  fix: Add a repo-root `CLAUDE.md` documenting the `cgrisetti` GitHub account, Render auto-deploy on `main`, and `.gitignore` exclusions for `art-source/` and temporary scripts.
  target: CLAUDE.md

- finding: TTS narrator pipeline and audio-mixing constraints (provider, `.env` path, LUFS loudness, onset pre-roll, archival voice-prompt traps, spatial culling, speech mutex) arrive one turn at a time.
  evidence:
    6ad8cdfa-3fe2-4283-8d96-11ec43fdf620 2026-11-23T22:25:33Z "Alistair's voice needs to be a smidge louder and Cecil's voice needs to be a smidge quiter."
    6ad8cdfa-3fe2-4283-8d96-11ec43fdf620 2026-11-23T22:42:10Z "I just edited that voice, it appearas to use the same id"
    dd662fbb-6e21-4b09-808d-f93ac5665c41 2026-11-22T14:17:29Z "I think that you should only hear the other character's voices if they're nearby or on screen."
  frequency: 2 / 31
  cost: 16 extra turns, 145+ tool calls, and ~2.5 hours in `6ad8cdfa` plus spatial-culling rework in `dd662fbb`.
  root_cause: skill
  fix: Capture ElevenLabs `.env` setup, `--force` regeneration, LUFS/pre-roll mastering targets, non-archival voice-design prompts, and `SpeechArbiter` mutex rules in a narrator-audio skill.
  target: .claude/skills/narrator-audio/SKILL.md

- finding: UI/UX visual standards (Golden Ratio layout, selective attention, canonical "Legends of Procedura" branding, and decluttered HUD) are requested retroactively after screens are built.
  evidence:
    3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-21T20:38:32Z "Please perform a user experience and selective attention and golden ratio UX overall on the launch match screen to make it more stylized, readable, clear"
    dd662fbb-6e21-4b09-808d-f93ac5665c41 2026-11-23T00:28:37Z "Okay, it looks good, but we do need several updates made to the matchmaking landing page."
    f1331986-3e21-4657-ad5e-a36a979dffc7 2026-11-24T04:21:44Z "The top bar of the ing-game HUD needs a design overhaul to make it more thematically consistent with the rest of the finished UX menus."
  frequency: 3 / 31
  cost: 6 extra turns and 313+ tool calls across four separate lobby, deck-select, and in-game HUD overhaul passes.
  root_cause: context
  fix: Point repo-root `CLAUDE.md` to `docs/context/STYLE_AND_FEEL.md` (canonical title, Cinzel typography, Golden Ratio hierarchy, no dev jargon) so UI tasks inherit it on Turn 1.
  target: CLAUDE.md

- finding: External feature specs contradict live repo constants (tile size, act timers, dual fountains, missing scripts), forcing mid-session audit, clarification, and override turns before coding.
  evidence:
    f307f202-c3bd-4be8-a399-14ebc86b3f35 2026-11-23T02:21:07Z "Blueprint approved. Build to the existing code architecture (48-unit tiles, 0:00/2:30/8:30 acts, dual fountains + Drawbridge + Zeppelin Zone)."
    03d9c8f4-e47d-4926-819f-c1f906db039d 2026-11-24T04:49:49Z "Proceed with **Phase 1 and Phase 2**, incorporating three final design locks below"
    d78044ee-cea0-43a1-a06b-c1768645ce1b 2026-11-26T05:26:53Z "[PASTE CONTENTS OF CLARIFICATION_QUESTIONS.md HERE]"
  frequency: 4 / 31
  cost: 10 extra approval/clarification turns and 180+ tool calls reconciling 37 spec-vs-code contradictions and overriding stale spec assumptions.
  root_cause: context
  fix: Maintain a brief Architecture Snapshot (tile dimensions, act timers, map topology, exact build/test commands) in repo-root `CLAUDE.md` as the prerequisite for drafting external specs.
  target: CLAUDE.md

- finding: Combat pacing and balance invariants (TTK bounds, spawn safety, leash/aggro behavior, and Act 1–3 XP curve) arrive only after playtests expose 1-hit kills or trivial PvE.
  evidence:
    dd662fbb-6e21-4b09-808d-f93ac5665c41 2026-11-22T15:29:52Z "So now the game is completely broken to play now. As soon as you spawn, the enemy AI kills you with one hit."
    3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T22:51:26Z "The AI enemies feel too strong and PvP fights are over too fast."
    130593e0-0abe-4211-a710-b1382d7c6bc2 2026-11-23T14:48:45Z "Right now, PvE feels trivial: players level up too fast, blow through tiles solo after 60 seconds, all tiles feel the same difficulty"
  frequency: 4 / 31
  cost: 5 major rebalance turns and 660+ tool calls (including the 323-tool `d58c6ffe` overhaul) oscillating between lethal 1-hit spawns and trivial solo clears.
  root_cause: codebase
  fix: Add headless bot-match balance assertions (TTK bounds, spawn-zone safety, Act 1–3 level milestones) to the pacing test suite so regressions fail before playtest.
  target: server/src/__tests__/TacticalPacingOverhaul.test.ts

- finding: Unrelated multi-day feature specs are chained into already-large sessions instead of starting fresh, bloating context past 500k tokens and triggering compactions and redundant file rereads.
  evidence:
    6ad8cdfa-3fe2-4283-8d96-11ec43fdf620 2026-11-23T20:29:43Z "did my weekly gemini neon limit reset"
    6ad8cdfa-3fe2-4283-8d96-11ec43fdf620 2026-11-24T03:45:25Z "# Legends of Procedura — Audio Arbitration Fix & Log-Driven Gameplay Audit"
    925b24a1-df60-4046-abd2-ccfc506d54d5 2026-12-01T14:15:42Z "Please do a full evaluation of Brrgita, , her character animations, her powers and special effects model, her current abilities"
  frequency: 8 / 31
  cost: 12 compactions and 400+ redundant file rereads across 8 sessions (including `GameRoom.ts` read 137x in `03d9c8f4`, 85x in `dd662fbb`, and 48x in `3b9cc684`).
  root_cause: habit
  fix: Start a fresh session after each milestone push or unrelated spec pivot, passing a 5-line handoff summary instead of reusing multi-day threads.
  target: habit
