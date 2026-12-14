# World Artist 10-Point Visual Critique Rubric

Score every rendered `contact_sheet.png` + individual full-res PNGs honestly by inspecting the images via `read_file`.

- **Pass Threshold:** **`>= 42 / 50`** AND **zero criteria scored `<= 2`** AND **zero Fatal Failures**.
- If any check fails, diagnose the exact root cause, adjust shaders/lighting/scatter, re-render, and re-score before handoff.

---

## Scoring Table (`1` = Unacceptable AI Slop · `3` = Passable Indie · `5` = Showcase Atmospheric Realism)

| # | Criterion | What a `5 / 5` Looks Like |
| :--- | :--- | :--- |
| **1** | **Lighting & `AgX` Dynamic Range** | Soft diffused North Atlantic overcast key, cool blue-slate shadow fill (split-ambient sky), rich warm `2500K` hearth amber glow without neon clipping or muddy blacks. |
| **2** | **Atmospheric Depth & Fog Curtain** | Layered volumetric mist + depth haze creates crisp 3-plane separation (dark grounded foreground, moody midground, mist-swallowed distance); hearth light cuts physically through fog. |
| **3** | **Terrain Grounding & Material Blending** | `Terrain3D` height-blended PBR strata show natural crevice transitions (peat/moss/basalt) with zero blurry alpha mush or obvious tiling repeats. |
| **4** | **Foliage Quality & Normal Bending** | Dense heather, grass, reeds, and Scots pines show soft natural translucency (`diffuse_lambert_wrap` + upward normals), dark root AO, zero pitch-black backfaces, and zero alpha shimmer. |
| **5** | **Prop Grounding & `SSAO` Contact** | Boulders, cairns, trunks, and croft walls feel physically sunk into the earth with `SSAO` crevices and grass/moss seam dressing—zero floating silhouettes. |
| **6** | **Material Roughness Realism** | Clear tactile distinction between rough matte wool/heather/dry stone (`0.80–0.95`), mossy bark (`0.70–0.85`), and slick wet basalt/tarn water (`0.08–0.22`); zero plastic sheen. |
| **7** | **Ecological Plausibility** | Plants, moss, reeds, rocks, and wind-bent pines obey moisture, slope, and WNW→ESE shelter logic—zero random confetti placement. |
| **8** | **Gameplay Readability (Zero HUD)** | Walkable dry basalt rims, sheep trails, and pale-lichen Mantle seams maintain `>= +20–25%` luminance separation against peat/bog; flooded basalt visibly darkens `-50%`. |
| **9** | **Palette & Stylistic Cohesion** | All assets (Terrain3D, CC0 rocks/foliage, Meshy heroes, croft) share one unified Romantic North Atlantic palette; nothing reads as an ungraded "asset flip." |
| **10** | **Performance & `800p` Clarity** | `p95_frame_time_ms <= 16.7 ms` (`1080p` Apple Silicon iGPU), clean silhouettes and readable contrast at `1280×800`, zero `SHADER ERROR` or `SCRIPT ERROR`. |

---

## Fatal Failures (Instant `ITERATE REQUIRED` Regardless of Total Score)
- Any `SHADER ERROR`, `SCRIPT ERROR`, or broken/pink missing texture in any shot.
- Raw greybox primitive meshes still visible in a look-dev / M2+ art pass.
- `p95_frame_time_ms > 16.7 ms` at `1080p` (or `> 25 ms` at `800p`).
- Pitch-black foliage backfaces or blown-out pure-white overcast sky clipping.
- Broken physics colliders or failing `./scripts/verify_layer1.sh` GUT tests.
