# Everwood — Opening Cinematic ("Prologue") Spec

**Status:** Ready to implement · **Length:** 30.0 s · **Plays:** once per new character
**Values live in:** `data/opening_cinematic_timeline.json` (times, captions, camera moves, effects, audio cues). This doc explains intent and rules; if a number here and in the JSON disagree, the JSON wins.

---

## 1. What "done" means

After 30 seconds, a 9-year-old on the couch can answer, without touching the controller:

1. **Where am I?** Embershore, the warm south island of a ring of five. The big tree in the middle is where the story is going.
2. **What's wrong?** A grey tide is washing the color, and the names, out of everything. It has just reached our orchards.
3. **What do I do first?** Walk to the orchard gate. The man with the lantern, the narrator, is waiting.

The film ends *as* gameplay: its last frame is the player's own camera at the Lv 1 spawn, with no cut, no load screen, and no camera pop.

## 2. Canon used

- **The Caldera Isles.** A collapsed fire-mountain left a ring of five islands around a calm water called **the Sound**, broken by one gap in the north-west, **The Breach**. Islands: **Embershore** (south, start/hub), **Iron-Ness** (west), **Barrow-Eyot** (east), **Rime-Firth** (north), **The Crown** (centre).
- **The World-Tree** grows on The Crown's +65 m summit. Its golden sap is the color in every living thing.
- **The old kings' wound.** The old kingdom cut stone sluices down the Crown's east shore (the Tide Grottos) and drained the sap into the sea. The wound still bleeds: **the Star-Tide**.
- **The Long Flood and the Un-Inking.** For 25 years the Star-Tide has held the sea 6 m high, drowning the **Old Quay Market**. Wherever its grey touches, color and names fade to **Blank-Stone**. Folk call it **the Un-Inking**.
- **Where you wake.** Sheltered Embershore still glows. It is the week of the Great Autumn Feast; the grey has reached the orchards. The player wakes in **Homestead Meadows** on the Lee Shore; **Master Alf-Wright** waits at the orchard gate.

**Naming:** the island is **Embershore** in all player-facing text. Code may still use older IDs (e.g. `oakshire_*`, `OakshireVale`); keep IDs, change display strings only.

**Philological linter:** all narration is written to pass the 8-Year-Old Read-Aloud Rule and contains none of the banned words. Do not reword it.

## 3. Shot list

| # | Time | Beat | Narration (Alf-Wright) | Picture & camera |
|---|---|---|---|---|
| 1 | 0:00–0:05 | The Ring | "Long ago, a ring of islands rose from fire and sea." | Parchment map of the ring; slow push-in. |
| 2 | 0:05–0:10 | The World-Tree | "At its heart grows the World-Tree. Its golden sap colors all things." | The Crown pops up like a storybook fold; gold sap veins run to every island; crane up. |
| 3 | 0:10–0:14 | The Old Kings' Wound | "But the old kings bled that sap into the sea." | Crowned figures carve sluices; gold pours into the sea and turns violet; pan right and down. |
| 4 | 0:14–0:20 | The Un-Inking | "Now a grey tide rises. All it touches forgets its color… and its name." | Sea rises over the Old Quay arches; grey sweeps right-to-left; a Bramble-Hound goes grey mid-step; title "The Un-Inking" runs. Silence on "name." |
| 5 | 0:20–0:25 | Embershore | "Only Embershore still glows. And tonight, the grey has reached its orchards." | Golden-hour Embershore: windmill turning, Hearthstead in Feast bunting; tilt down to mist spilling over the orchard wall. |
| 6 | 0:25–0:30 | Wake Up, Steward | "Wake up, steward." | Page dissolves into the live 3D scene; camera dives into Homestead Meadows and settles into the play camera behind the player. Alf-Wright waves his lantern at the orchard gate. "EVERWOOD / The Caldera Isles" inks on at 0:27; control at 0:30. |

Shots 1–5 are a **2D storybook layer** (plates + pan/zoom + overlay effects + captions) drawn over the 3D world while it streams in. Shot 6 is **live 3D**.

## 4. Trigger & persistence

- Plays **right after New Character creation is confirmed**, before the first gameplay frame, then spawns the character at the prologue spawn.
- **Never** plays when loading an existing character.
- Per-character save field **`prologue_seen: bool`** (default `false`). Set `true` when the film finishes **or** is skipped. Existing saves without the field are treated as `true` (they are not new characters).
- If the game quits mid-film, `prologue_seen` stays `false` and the film plays again on next load of that character.

## 5. Co-op & online

- **Same-couch, same moment:** if several seats create new characters before entering the world together, play the film **once, full screen**, before split-screen starts.
- **Late drop-in with a new character** (local seat or online peer joining a running session): that player's viewport alone shows the **recap**: the six plates as a page-flip, 1.5 s each, with captions, skippable by that player. Everyone else keeps playing. Then that player spawns normally and `prologue_seen = true`.
- **Online (peer-hosted):** the host is authoritative. Host sends a start RPC with a start timestamp; clients play locally in sync. Skip is a host RPC. Clients that are not new characters are unaffected.

## 6. Skip

- **Only the host can skip:** seat 1 locally, the host peer online.
- Input: **hold the existing pause/menu action for 1.5 s**, with a fill ring. **No new input actions** (Gate 2, Musk Razor).
- Non-host players see a small "Host can skip" hint.
- Skip jumps straight to the shot-6 end state (rig camera current at the spawn pose, title card gone, Chime-Post ribbon showing), sets `prologue_seen`, and unlocks control immediately.

## 7. Handoff & spawn

- **Spawn:** Homestead Meadows on Embershore's Lee Shore. World Map Bible §3.2 places it at local **(+128 m, +448 m)** (-Z = north toward the Sound, +X = east). The orchard terraces and the Great Windmill are to the east; Hearthstead to the north.
- **Facing:** toward the **OrchardGate** marker (proposed local **(+300 m, +430 m)**, the west edge of the orchard terraces; verify). Framing goal: the gate and Alf-Wright in the right third, the World-Tree on the horizon left of centre.
- **Camera:** the shot-6 Camera3D starts at the timeline's offset above and behind the rig's spawn pose and eases (out-cubic, 25.0 → 29.0 s) to **exactly** the PlayerCameraRig spawn pose (doc 18: default pitch 22°, height 4.8 m, boom 6.8 m). Then the rig's camera becomes current. Tolerance: 1 cm and 0.1°. Read the pose from the rig at runtime; do not hardcode it.
- **If world content is missing:** if the current build has no Embershore layout, no spawn marker, no `OrchardGate` or no Alf-Wright NPC, add clearly named placeholder markers or nodes at the coordinates above with TODOs. Do not build terrain, the NPC or quest Q01.

## 8. Streaming & performance

- Stream the starting zone during shots 1–5 so the dive in shot 6 needs no load screen.
- The storybook layer is a CanvasLayer over the world; it must hold 60 fps on the target machine with the zone streaming underneath.
- The film plays full screen, never inside a split-screen cell (except the late-joiner recap).

## 9. Assets (all placeholders)

- `art/storyboards/shot01…06*.png`: 1920×1080 plates. Shots 1–5 are the on-screen art for now; shot 6 is a composition reference only (the scene is rendered live). The matching `.svg` sources are included.
- `art/fonts/`: IM FELL English (Roman, Italic, SC) and Alegreya Sans (Regular, Bold), SIL OFL (licences included).
- **Audio:** none yet. Fire an event for every `cues[].id` at its `t_s` so the Adaptive Audio system can attach stems later.
- Narration is captions-only until VO is recorded. Captions are always on for this film.

## 10. Acceptance criteria

1. New character → film plays once; existing character → no film. Covered by a headless test.
2. Skip (host, 1.5 s hold) sets `prologue_seen`, lands at the same end state, and unlocks control. Non-host skip input is ignored. Covered by a test.
3. Timeline integrity test: 6 shots, contiguous, 0.0 → 30.0 s; every caption inside its shot; cue ids unique; caption text matches `data/opening_cinematic.en.srt`.
4. Handoff test: the shot-6 camera's final transform equals the rig's spawn pose within tolerance.
5. Late drop-in recap shows only on the joining player's viewport; other players are not interrupted.
6. Manual 1080p run: all six shots in order, captions on time, no load screen, no camera pop at 0:29–0:30.
7. The project parses and builds with zero new errors or warnings; existing smoke tests still pass.
8. A Five-Gate audit (08_EVERGREEN_DEV_BIBLE.md), one line per gate, is included in the change notes.

## 11. Known open items (not blockers)

- The World Map Bible still says "Oakshire Holm"; the Narrative Bible's "Embershore" is now canon.
- "What the grey is" merges the two bibles: the sap is the world's ink, its wound bleeds the Star-Tide, and the Star-Tide's touch is the Un-Inking.
- Beacon fires are left out of the film because the World Map Bible contradicts itself about their state at Lv 1.
- Final VO, score and SFX are to come; the cue ids are the contract.
