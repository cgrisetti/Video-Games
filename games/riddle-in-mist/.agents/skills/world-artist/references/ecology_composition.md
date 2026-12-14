# Outdoor Ecology, Composition & Anti-"AI Slop" Rules

High-fidelity environments don't come from cranking polygon counts—they come from **ecological logic**, **layered ground dressing**, and **disciplined light/value hierarchy**.

---

## 1. The 5-Layer Ground-Dressing Stack (Never Stop at Layer 1)

Every playable exterior frame in *A Riddle in Mist* must visibly read across all 5 vertical layers:

1. **Layer 1 — Macro Sculpted Topology (`Terrain3D`):** Height-blended PBR strata (basalt cliffs on slopes `> 32°`, dark wet peat in glacial hollows, worn `+20%` luminance sheep trails along walkable contours). No flat billiard-table planes.
2. **Layer 2 — Anchored Rock Kit & Surface Decals:** Half-buried basalt boulders, dry-stone wall foundations, and projected decals (damp mud puddles, pale crustose sea-lichen bands, backwards Kelpie hoofprints). **Rule:** Always sink rocks `15–30%` into terrain and surround their seams with grass/moss tufts so they never look "set on top of a floor."
3. **Layer 3 — Dense Wind-Bent Ground Cover (`MultiMesh`):** Low heather clumps, highland sedge grass, damp sphagnum moss, and fallen pine needles/duff (`35–55 m` fade) using `foliage_romantic.gdshader` (bent normals + root AO + WNW→ESE wind waves).
4. **Layer 4 — Mid-Story Landmarks & Ecological Transitions:** Bog reeds marking the exact **`1.75 m` `MIRE_MARGIN`**, pale quartz white stones along `X +44`, bracken ferns and mossy fallen Mantle logs inside the sheltered SW grove, weathered dry-stone cairns.
5. **Layer 5 — Canopy & Atmospheric Living Motion:** Twisted wind-leaning Caledonian Scots pines (`>= 2.8 m` clean lower trunks for camera clearance) and gnarled Highland rowans clustered strictly in **leeward-sheltered basalt hollows** (never randomly speckled on salt-lashed bog flats), crowned by drifting Atlantic cloud shadows and localized low-lying `FogVolume` mist ribbons.

---

## 2. Composition & Readability Contracts (`M2_ART_BIBLE.md` + `ADR-002`)

### 2.1 The 3-Band Value Hierarchy (Zero HUD Outlines Needed)
Every exterior `1280×800` shot must cleanly separate into three luminance zones:
- **Sky & Distant Mist Curtain (`180–240 m`):** Cool desaturated silver-slate (`#6A7A84` → `#A8B6BE`, relative luminance `0.38–0.65`).
- **Dark Grounded Peat / Heather / Tarn Midground:** Rich cool olive-peat & dark tarn water (`#26211C` / `#2B3330` / `#0A1118`, luminance `0.03–0.18`)—gives moody Romantic weight.
- **Readable Walkable & Interactive Foregrounds:** Dry basalt rims, worn sheep trails (`#6A747B` / `#8C806A`, luminance `0.36–0.44`), and pale-lichen Mantle seams / white boundary stones (`#B8C1AE` / `#D6D0C2`, luminance `0.58–0.72`) maintain **`>= +20–25%` luminance separation** over surrounding peat/water.

### 2.2 Hearth vs. Moor Emotional Contrast
- **Moor:** Cool overcast `~6500–7500 K` blue-slate ambient, soft wind-driven shadows, misty depth recession.
- **Hearth:** Warm `2400–2700 K` amber `AreaLight3D` (`#FFAE4C`) cutting cleanly through cool slate fog, creating an immediate psychological sanctuary beacon from `145 m` away on the Arrival Ridge.

### 2.3 Scale Anchors & Wind Storytelling
- Always pair distant vistas with **foreground framing anchors** (a wind-bent pine trunk, basalt boulder lip, or tufts of backlit heather) so scale feels monumental (`65–70%` sky/cliff ratio in `Ridge_Vista`).
- Orient tree lean, reed bend, wind particles, and cloud drift consistently **WNW → ESE** across the entire glen.

---

## 3. Anti-"AI Slop" Checklist (Reject Immediately If You See Any of These)

- **Primitive geometry leak:** Exposed `BoxMesh` rocks, smooth cylinder trunks, or faceted icosphere boulders.
- **Plastic roughness:** Wet-looking dry dirt/grass or uniformly matte `0.5` roughness across rock, wood, and water.
- **Pitch-black foliage backfaces:** Grass/heather/pine cards turning black when looking toward the directional light (forgot `normal_up_blend` + `diffuse_lambert_wrap`).
- **Floating / ungrounded assets:** Rocks, grass tufts, or croft walls meeting bare terrain with a razor-sharp seam and no root AO, `SSAO`, or seam-dressing tuft.
- **Confetti scatter:** Trees or boulders distributed uniformly with pure random noise instead of clustered ecologically by shelter, slope, and moisture.
- **Flat washed-out fog:** Uniform grey screen wash that destroys foreground contrast and swallows the croft's amber light.
- **Foliage shimmer:** Unfiltered alpha-scissor cards sparkling violently on motion (missing `ALPHA_HASH` + TAA/FSR2).
