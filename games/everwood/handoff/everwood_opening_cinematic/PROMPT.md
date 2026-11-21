Implement Everwood's 30-second opening cinematic ("prologue") so it plays when a player creates a New Character, then hands off seamlessly into gameplay at the Lv 1 spawn on Embershore.

Everything you need is in `handoff/opening_cinematic/`:
- `docs/OPENING_CINEMATIC_SPEC.md`: the spec (rules, co-op, skip, handoff, acceptance criteria). Read all of it.
- `data/opening_cinematic_timeline.json`: source of truth for every time, caption, camera move, effect and audio cue id. Import values from it; don't hand-copy numbers into code.
- `data/opening_cinematic.en.srt`: the captions (same text as the JSON).
- `art/storyboards/*.png`: 1920×1080 placeholder plates. Shots 1–5 are on-screen art; shot 6 is a composition reference only (it renders live).
- `art/fonts/`: IM FELL English (Roman, Italic, SC) and Alegreya Sans, OFL.

## Step 1: Map the repo, then plan

Read CLAUDE.md and 08_EVERGREEN_DEV_BIBLE.md (the Five Gates) if present. Then find and list:
1. Where New Character creation is confirmed (the exact function or signal).
2. Character save data, and how to add a per-character field.
3. Lv 1 spawn logic and the starting level. Player-facing text says "Embershore"; the code may still say Oakshire or OakshireVale. Keep existing IDs and change display strings only.
4. PlayerCameraRig and its spawn pose (doc 18: pitch 22°, height 4.8 m, boom 6.8 m).
5. Zone streaming or level loading.
6. Split-screen seat management, the input map, and peer-hosted netcode (host authority, RPC patterns).
7. The test harness (e.g. tools/smoke_test.gd) and how headless CI runs.

Post a short plan: the files you'll add or change, plus any spec item the repo can't support yet and your fallback. Then implement without waiting.

## Step 2: Build it

- **Trigger:** plays once per new character, right after creation is confirmed, before the first gameplay frame. Never for existing characters. Save a per-character `prologue_seen` flag and set it on finish or skip; saves without the field count as seen.
- **Couch co-op:** several new characters entering together → play once, full screen, before split-screen starts. A late drop-in with a new character (local seat or online peer) gets the recap (six plates, 1.5 s each, with captions, skippable by that player) in their viewport only; nobody else is interrupted.
- **Online:** host-authoritative start (RPC with start timestamp) and skip (RPC). Clients play locally in sync.
- **Skip:** host only (seat 1 locally, host peer online), by holding the existing pause/menu action for 1.5 s with a fill ring. Others see "Host can skip". Add no new input actions (Gate 2). Skip jumps to the shot-6 end state and unlocks control immediately.
- **Shots 1–5:** a 2D storybook CanvasLayer over the 3D world, driven by the timeline: plates, pan/zoom, the listed effects and captions. For shot 4's grey drain, reuse the existing hush desaturation shader if there is one.
- **Shot 6:** the page dissolves into the live scene. A Camera3D eases from the timeline's start offset to the PlayerCameraRig's exact spawn pose, read at runtime and never hardcoded; then the rig camera becomes current. No pop: within 1 cm and 0.1°. Title card and Chime-Post ribbon per the timeline; control unlocks at 30.0 s.
- **Streaming:** stream the starting zone during shots 1–5 so there's no load screen at the handoff.
- **Captions:** always on for this film.
- **Audio:** there are no audio files yet. Emit an event for every cue id at its time so the adaptive audio system can hook in later. Play nothing.
- **Data:** typed Resources registered in the appropriate catalog (Gate 4), populated from the JSON.
- **Missing world content:** if the spawn marker, an `OrchardGate` marker or the Alf-Wright NPC doesn't exist, add clearly named placeholders at the spec's coordinates (§7) with TODOs. Don't build terrain, the NPC or quest Q01.
- **Language and style:** match what the codebase actually uses. The design docs mention both GDScript and C#; follow the code, not the docs.

**Out of scope:** combat, terrain or island layout, Alf-Wright dialogue, Q01, real music or VO, a title-screen replay menu.

## Done when

1. Headless tests pass for:
   - new character → film plays; existing character → it doesn't;
   - host skip sets `prologue_seen` and reaches the same end state; non-host skip input is ignored;
   - timeline integrity: 6 contiguous shots from 0.0 to 30.0 s, every caption inside its shot, unique cue ids, captions match the .srt;
   - the shot-6 camera's final transform equals the rig's spawn pose within tolerance.
2. The project parses and builds with zero new errors or warnings, and existing smoke tests still pass.
3. You report back with:
   - files changed;
   - a one-line-per-gate Five-Gate audit;
   - every placeholder and TODO you added;
   - anything in the spec you couldn't do, and why;
   - the steps for me to run it manually at 1080p (single player, plus 2-seat couch).

Work on a new branch `feat/opening-cinematic` and commit as you go. Don't push or open a PR until I ask.
