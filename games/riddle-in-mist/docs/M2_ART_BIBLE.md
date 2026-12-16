# Loch Mór Micro-Council & M2 Illustrative Art Bible (`docs/M2_ART_BIBLE.md`)

**Milestone Target:** M2 — *Illustrative Vertical Slice (Mood, Art & Performance Lock)*
**References:** [VISION.md](VISION.md) · [DECISIONS.md](DECISIONS.md) (`ADR-002`, `ADR-003`, `ADR-005`, `ADR-014`) · [SPEC.md](SPEC.md) · [TECH_DESIGN.md](TECH_DESIGN.md) (§2, §5) · [loch_mor_storyboard.html](mockups/loch_mor_storyboard.html)

This document locks (1) the **Loch Mór Micro-Ecology & Pastoral Lineage** anchoring our single vertical-slice glen inside a larger North Atlantic island, (2) the **Hearth vs. Moor Palette, Value Hierarchy & Shader Contracts**, and (3) the **M2 `.glb` Asset Manifest** mapping every M1.3 whitebox collider to its M2 painterly asset (Meshy vs. procedural/hand-authored) with zero wasted credits.

---

## 1. Loch Mór Micro-Council: Geology, Ecology & Pastoral Lineage

### 1.1 Glacial & Windward Geology
- **Prevailing Wind:** Steady **West-Northwest (WNW → ESE)** salt-heavy Atlantic drift rolling over the Arrival Ridge (`+24 m`) and funnelling down the `~340×340 m` valley floor toward the east tarn basin.
- **Basalt Cirque & Tarn Origin:** Loch Mór sits in a small glacially carved basalt hollow (`0.0 m`) sealed by an ancient peat moraine. Rainwater drains off the upper heather ridges through slow peat-bog flats (`WET_PEAT`) into the still basin—explaining why the tarn water is tannin-black and mirror-calm even when ridges are windy.
- **Why the Two-Tier Basalt Promontory Exists:** An exposed horizontal sill of columnar dark basalt resisted glacial scouring, leaving a natural stepped stone tongue (`+1.65 m` upper bench / `+0.65 m` lower slab) jutting into the peat-ringed tarn. Pale crustose sea-lichen colonizes the dry vertical step edges (providing natural `+20–25%` luminance Mantle cues), while the lower slab stays slick and dark whenever surge water overtops it.
- **Why Rowan, Caledonian Pine & Bog-Salt Grow Exactly Where They Do:**
  - **Lush Sheltered Caledonian Pine & Rowan Woodland (`~40–55` instanced Scots pines along the SW Rowan hollow, western croft lee, and southern valley rim):** Twisted native Scots pine (*Pinus sylvestris*), silver birch, and Highland rowan (*caorunn*) cannot survive salt-lashed bog flats or exposed ridge crests; they form a lush, wind-sculpted curtain wrapping the western/southern valley flanks and behind Old Mairi's croft, leaning ESE with the prevailing wind while leaving a **deliberately carved sightline channel** from Arrival Ridge (`X -130, Y +24, Z -90`) → Old Mairi's warm amber croft window (`145 m`) → eastern Star-Tarn basin (framing the tarn through mossy copper-barked trunks). On Arrival Ridge, sculpt the crest slope so Old Mairi's warm amber window sits cleanly above the foreground lip from spawn (matching `01_ridge_croft_mist.png`). This gives Loch Mór an immediate three-way pastoral contrast (**Exposed Moor Ridge → Lush Misty Caledonian Woodland & Warm Croft → Open Star-Tarn**) while foreshadowing a full **Deep Caledonian Old-Growth Pinewood** `DomainCell` in M3+.
  - **Shoreline Bog-Salt (`X +68..+94, Y +1.1`):** Mineral iron-and-salt evaporite crusts along the capillary boundary where dry porous basalt meets acidic mire seepage—giving players a real ecological reason to skirt the edge of the `1.75 m` `MIRE_MARGIN`.

### 1.4 Caledonian Woodland Traversal, Acoustics & Camera Contract (M2 Grove → M3 Old-Growth)
To make Caledonian woodland a tactile gameplay pillar rather than passive backdrop:
- **Traversal & Footing:** Add a calm, cushioned `PINE_NEEDLE_DUFF` surface (`96%` speed, muffled dry-needle crunch, breadcrumb-safe) alongside climbable pale-lichen **fallen pine trunks & mossy root-shelves** (`0.45–2.2 m` explicit Mantle) so woodland exploration rewards deliberate verticality and quiet footing.
- **Acoustic Identity (`ADR-005`, `ADR-008`):** `SpatialReverbZone` shifts under pine canopy from open-moor wind into wood-damped forest hush—high-canopy pine sighing, creaking timber, and directional bird/twig cues sharpened inside the `25°` Listening Gaze cone.
- **Camera & Overdraw Discipline (`ADR-002`, `ADR-008`):** Author walkable woodland pines with **clean trunks up to `>= 2.8 m` lowest branch height** so our two-stage sphere-cast OTS camera never fights low twig occlusion. Reject photorealistic needle-by-needle alpha cards; use **broad, painterly sculpted canopy tufts** instanced via `MultiMeshInstance3D` with gentle wind vertex sway so dense misty pinewoods hold `<= 16.7 ms` @ 1080p.

### 1.2 Pastoral Human Ecology (Old Mairi's Croft)
- **Lived Economy:** Old Mairi is not a quest kiosk—she is the last year-round tenant of Loch Mór's lower fold, keeping a small hardy flock of blackface highland sheep, cutting dark brick peat from the upper shelf, rendering mutton tallow for winter lamps and waterproofing, and bartering wool and salt-cured meat twice a year with the sea-loch settlement across the eastern pass.
- **Why the White-Stone Line Exists:** Generations back, shepherds laid pale quartz/limestone field-markers across the eastern moor edge (`X +44`) to warn winter herders where solid sheep-turf ends and bog-suction begins. Since the dark horse returned to Loch Mór, the flock won't step past the pale stones even when the wind drives them—confirming animal instinct before any spoken lore.
- **Quiet Seeds of Neighboring Glens (For M3 Island Continuity):**
  - Old Mairi's fireside remarks and Folio marginalia may gently mention **the Peat-Cutters' Causeway over the north ridge** and **the Salt-Kiln Headland to the east**, grounding Loch Mór inside a lived coastal island without promising unbuilt M2 areas.

### 1.3 Mythic Law Beneath the Pastoral Layer
- **Soft, Interpretive Magic:** No glowing runes, no particle beams, no health bars. The Kelpie's glamour manifests strictly as *wrongness in nature*:
  1. **Impossible Winter Stars** reflected in pitch-dark water under solid grey overcast cloud (`FresnelStarTarn.gdshader`, `glamour_intensity: 1.0 → 0.0`).
  2. **Backwards Hoofprints** pressed deeply off dry basalt into soft mud.
  3. **Tidal Surge in a Landlocked Tarn** rising `+1.15 m` in calm air during `SURGE_WAVE`.
- **Ecological Resolution (`RESOLVED_GLEN`):** Once unbound, the tarn immediately reflects honest overcast mist and grey sky, the dark reeds relax, and the sheep wander past the white stones down toward the lower basalt shore to graze.

---

## 2. Visual North Stars, Value Hierarchy & Color Contracts (`ADR-002`, `ADR-003`)

### 2.1 Concept Art Style Anchors (`docs/concepts/`)
All M2 shaders, lighting, and `.glb` textures must stay faithful to our three 19th-century Romantic oil-and-gouache style anchors:
- **Ridge → Croft Mist Reveal:** [01_ridge_croft_mist.png](concepts/01_ridge_croft_mist.png) (`65–70%` sky/cliff composition, `145 m` warm amber window piercing the `180 m` Fog Curtain).
- **Two-Tier Basalt Promontory & Star Tarn:** [02_star_tarn_promontory.png](concepts/02_star_tarn_promontory.png) (overcast daytime sky vs. impossible star-reflecting black water, `+25%` luminance dry basalt & white stones).
- **Old Mairi's Living Croft Hearth:** [03_old_mairi_hearth.png](concepts/03_old_mairi_hearth.png) (warm amber `AreaLight3D` chiaroscuro, honey-gold tallow shimmer, coarse wool & stone warmth).
- **Caledonian Pine Grove & Pale-Lichen Mantle Trail:** [04_caledonian_pine_grove.png](concepts/04_caledonian_pine_grove.png) (copper-barked Scots pines with `>= 2.8 m` clean lower trunks, cushioned pine-needle duff, pale-lichen fallen trunk Mantle step, wind-bent red-berried rowan on stepped basalt overlooking mist).

### 2.2 Strict 3-Band Value Hierarchy & Swatches
Every exterior `1280×800` frame must separate cleanly into three tonal bands without HUD outlines:

| Band / Surface | Target Hex Swatch | Relative Luminance Target | Art-Direction & Readability Rule |
| :--- | :--- | :--- | :--- |
| **Overcast Sky & Mist Horizon** | `#7E8D96` → `#A8B6BE` | `0.50 – 0.65` | Desaturated cool slate; soft upper cloud gradient, zero harsh midday sun |
| **Fog Curtain Distance (`180–240 m`)** | `#6A7A84` | `0.38 – 0.46` | Volumetric + depth fog swallows distant crags smoothly (`far_cull <= 240 m`) |
| **Midground Heather & Wet Peat** | `#2B3330` / `#26211C` | `0.11 – 0.16` | Dark cool olive-peat base so walkable rims pop naturally |
| **Caledonian Pine Canopy & Copper Bark** | `#223029` / `#6B4232` | `0.12 – 0.24` | Broad painterly tuft silhouettes; warm red-ochre upper bark catches low overcast light against cool mist |
| **Mossy Pine-Duff & Blaeberry Floor** | `#34422E` / `#4B3D30` | `0.16 – 0.22` | Soft muffled woodland floor framing brighter `+25%` pale-lichen roots & fallen trunks |
| **Walkable Dry Basalt Rim & Sheep Trail** | `#6A747B` / `#8C806A` | `0.36 – 0.44` | **`>= +20–25%` luminance delta** over surrounding dark peat & tarn water |
| **Pale Lichen Mantle Edge & White Stones** | `#B8C1AE` / `#D6D0C2` | `0.58 – 0.72` | Unmistakable dry climbable & boundary readability at `1280×800` |
| **Flooded Basalt (`SURGE_FLOODED`)** | `#24323A` (low roughness) | `0.12 – 0.16` | Dynamic wetness uniform darkens lower rim by `-50%` luminance when submerged |
| **Star-Swallowed Tarn Water** | `#0A1118` + `#DCEEFF` stars | `0.03` base | Deterministic Fresnel starfield cubemap; **never SSR** |
| **Hearth / Croft Window Amber (`AreaLight3D`)** | `#FFAE4C` / `#E07828` | HDR `1.6 – 2.4` | Warm `2400–2700 K` amber cutting cleanly through cool slate fog with soft HDR bloom |

### 2.3 M2 Shader, Lighting & Frame-Time Guardrails (`<= 16.7 ms` @ 1080p Apple Silicon iGPU, Amended `ADR-002`)
All M2+ scenes target **Atmospheric Romantic Realism**: grounded CC0 PBR materials, `Terrain3D` height-blended strata, dense wind-bent foliage, and film-grade **`AgX`** lighting calibrated in `scenes/lookdev_gym/` by `.agents/skills/world-artist/`:
1. **`WorldEnvironment` (`AgX` + Split-Ambient Sky + `SSAO`/`SSIL`):** Use `TONE_MAPPER_AGX`, `sky_romantic_overcast.gdshader` (`CUBEMAP_PASS` sky/horizon/ground bounce), half-res `SSAO`/`SSIL`, layered `VolumetricFog` + localized bog `FogVolume`s, TAA/FSR2 anti-shimmer, and drifting cloud-shadow projection (`SDFGI` & `VoxelGI` strictly **OFF**; `LightmapGI` baked inside croft + `AreaLight3D` hearth/window).
2. **`Terrain3D` (`v1.1.0-stable`) + `basalt_triplanar.gdshader` (`<= 4.5 ms`):** Height-blended CC0 PBR terrain arrays (`albedo_height` + `normal_roughness` packed via `fetch_cc0_pbr.py --terrain3d` and bridged into `SurfaceQueryProvider`), paired with triplanar basalt/moss/lichen slabs featuring dynamic `global uniform float surge_water_height` wetness darkening (`-50%` luminance, `0.16` roughness).
3. **`foliage_romantic.gdshader` (`<= 2.5 ms`):** `MultiMesh` / `Terrain3D`-instanced heather, reeds, ferns, and Scots pine canopy using `diffuse_lambert_wrap`, upward-blended normals (`mix(NORMAL, UP, 0.55)` to prevent dark backfaces), root AO, dual-frequency WNW→ESE wind waves, and `ALPHA_HASH`.
4. **`FresnelStarTarn.gdshader` (`<= 1.2 ms`):** View-angle Fresnel blending peat-black absorption with a dedicated `Cubemap` starfield + dual-layer wind-ripple normals, gated by `uniform float glamour_intensity : hint_range(0.0, 1.0) = 1.0` (**zero SSR**).
5. **Cohesion Color-Grading & Dither Fade (`<= 1.5 ms`):** Subtle Romantic palette LUT/grading unifying CC0 textures and Meshy hero `.glb`s + proven M0 opaque Bayer `dither_fade.gdshader` (`int(FRAGCOORD.x) & 3`) on the Wayfarer character.

### 2.4 Poetic Atmosphere & Thin-Place Craft (*Riddle-Master* × *Outlander* Wonder — Budget-Safe)
Elevate Loch Mór from clean PBR naturalism into mythic Celtic poetry while staying strictly **`<= 16.7 ms` p95** and **zero neon/particle-beam clichés**:
1. **Drifting Cloud-Rift Chiaroscuro (`~90–140 s` cycle):** Modulate `OvercastKeyLight` energy (`1.22 ↔ 1.62`) and tint softly between cool Atlantic silver (`#DAE6F2`) and fleeting silver-ochre breaks (`#EDE5D2`), paired with slow drifting world-space cloud-dapple attenuation (`global uniform vec2 cloud_drift_offset`) sweeping across heather, copper Scots pine bark, and the White-Stone Line.
2. **Living Threshold Mist:** Animate low curling ground-mist ribbons (`TarnMistVolume` + sheltered `GroveMistVolume`) via a lightweight scrolling fog shader that subtly calms/lifts (`~18%`) during **Listening Gaze** dwell and ripples softly outward on completed harp motifs.
3. **Ancient "Thin-Place" Details & Illuminated-Ink Natural Accents:**
   - Subtle weathered **Pictish/Celtic spiral carvings** worked into the White Stones and `dry_stone_cairn.glb` (aged carved rock, never glowing runes).
   - A small **red-thread rowan charm** hung above Old Mairi's stone doorway lintel as an intimate threshold talisman.
   - Deep **peat-indigo shadow fill** in the split-ambient sky, subtle **wet basalt oil-sheen** near the Kelpie's `SURGE_FLOODED` rim, and disciplined jewel-toned natural accents (**scarlet rowan berries**, **muted plum heather tips**, **copper pine bark**, **honey-gold hearth amber**).
4. **Riddle-of-Reflection Resolution & Answering Valley:** When `RESOLVED_GLEN` triggers, dissolve Loch Mór's impossible midnight stars outward along an **expanding radial water ripple** (`resolve_ripple_radius`, `~2.4 s`) into honest rippled overcast slate as a silver cloud-rift opens gently overhead—paired in `M2.3` with distant valley harp-echo resonance on matched notes and returning birdsong in the Caledonian pines.

---

## 3. M2 `.glb` Asset Manifest & Import Contract (`ADR-005`, `TECH_DESIGN.md` §5)

### 3.1 Non-Negotiable `.glb` Validation Gate (Automated Validator in M2)
Every `.glb` under `assets/models/` must pass:
- **Units & Axes:** `1.0 unit = 1.0 m`, **Y-up**, **`-Z` forward**, origin/pivot anchored at ground/feet (`y = 0.0`).
- **Colliders:** Explicit Godot primitive (`BoxShape3D`, `CapsuleShape3D`, `CylinderShape3D`) or hand-verified low-hull `ConvexPolygonShape3D` tagged with `SurfaceID`. **Strictly ZERO auto-generated Meshy trimesh colliders.**
- **Shading:** Grounded CC0 PBR albedo/OpenGL-normal/roughness maps calibrated in `scenes/lookdev_gym/` to the 3-band value table above (single material slot per prop where feasible; `<= 1K` textures for secondary props, `<= 2K` for terrain & hero architecture/characters; zero plastic uncalibrated roughness).

### 3.2 Loch Mór Asset Roster (Meshy vs. Godot Procedural/Hand-Authored)

| Asset ID | Category | Source Strategy | Target Metric Dimensions | Collider & Surface Tag | M2 Priority |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `wayfarer_cloak.glb` | Hero Character | **Meshy `image_to_3d` + Rig** *(or clean stylized rigged `.glb`)* | `1.72 m` tall, `-Z` fwd, feet `y=0` | Existing `PlayerController` `CapsuleShape3D` (`r=0.35, h=1.75`) | **P0** |
| `old_mairi_crofter.glb` | Hero NPC | **Meshy `image_to_3d`** (seated/fireside silhouette + split `Torso`/`Head`/`StirArm` rig or clean sockets) | `1.52 m` seated-to-crown, `y=0` | Simple `CylinderShape3D` interact blocker | **P0** |
| `kelpie_glamour.glb` | Myth Hero | **Meshy `image_to_3d`** (lean dark Highland water-horse silhouette) + shader star-hide & reed dissolve | `2.4 m` shoulder, `3.4 m` length, `y=0` | Non-blocking visual rig driven by `KelpieController` | **P0** |
| `highland_sheep.glb` | Fauna | **Meshy `text_to_3d` / `image_to_3d`** (1 woolly silhouette instanced 5–7×) | `0.85 m` shoulder, `1.2 m` length | Optional soft `CapsuleShape3D` | **P0** |
| `croft_stone_shell.glb` | Architecture | **Modular Godot CSG/Hand-Authored + Painterly Triplanar Shader** *(best for exact doorway/hearth interior camera clearance!)* | `9.0 × 6.5 × 4.2 m` matching M1.3 croft | Explicit `BoxShape3D` walls/floor (`DRY_BASALT`, `CAMERA_OCCLUDER`) | **P0** |
| `hearth_pot_bellows_kit.glb` *(split props)* | Hearth Props | **Meshy `image_to_3d` / `text_to_3d`** (separate interactive `.glb` props: iron pot + tripod, leather bellows, tallow/bark/salt dish, coiled hemp so bellows animation & shelf hover stay live) | `0.45 m` pot, `0.55 m` bellows | Visual props + click/interact volumes | **P0** |
| `rowan_tree_windbent.glb` | Forage Flora | **Meshy `image_to_3d`** (gnarled wind-bent Highland rowan with subtle red berry clusters, 2 scale variants) | `3.2–4.0 m` tall, `y=0` | `CylinderShape3D` trunk only (`WORLD_GEOMETRY`) | **P0** |
| `scots_pine_windbent.glb` + `scots_pine_tall_crown.glb` | Woodland Flora | **Meshy `image_to_3d` (2 distinct silhouettes, `meshy-t2.5`)** — twisted copper-barked wind-bent pine + taller split-crown hollow pine (`>= 2.8 m` clean lower trunk); canopy tufts rebound to `foliage_romantic.gdshader`; instanced `40–55×` via `MultiMeshInstance3D` with **full `360°` yaw + world-space WNW wind-lean + girth/height/tint anti-cloning (`ADR-016`)** | `7.5–11.5 m` tall, `y=0` | `CylinderShape3D` trunk (`WORLD_GEOMETRY` + `CAMERA_OCCLUDER`) | **P0** |
| `fallen_pine_mantle_log.glb` | Woodland Traversal | **Hand-Authored / Modular Sculpted Log + CC0 Mossy Bark PBR** (2–3 fallen pines with pale-lichen top seam for explicit Mantle) | `4.5 m` long, `0.85–1.15 m` height | Explicit `BoxShape3D`/`CapsuleShape3D` (`DRY_BASALT` / `CLIMBABLE_LEDGE`) | **P0** |
| `woodland_understorey_cards.tres` | Woodland Foliage | **Painterly Ferns & Blaeberry Cross-Cards** (`MultiMeshInstance3D`, subtle wind sway) | `0.45–0.75 m` height | Non-colliding ground depth inside SW Caledonian grove | **P1** |
| `basalt_rim_slabs.glb` | Rock Kit | **Godot Sculpted/Modular Low-Poly Basalt Blocks** *(exact `+0.65 m` / `+1.65 m` / `+1.0 m` Mantle seam tolerance!)* | Modular `4×4 m` & `6×3 m` slabs | Exact M1.3 `BoxShape3D` (`DRY_BASALT` + `CLIMBABLE_LEDGE`) | **P0** |
| `dry_stone_cairn.glb` | Landmark | **Meshy `image_to_3d` / `text_to_3d`** (stacked weathered moorland stone cairn with subtle weathered Pictish/Celtic spiral carving matching `02_star_tarn_promontory.png`) | `1.4 m` tall, `1.1 m` base | `CylinderShape3D` (`DRY_BASALT`) | **P0** |
| `white_boundary_stones.glb` | Landmark | **Procedural / Simple Sculpted Stones** (3 pale quartz-limestone shapes instanced along `X +44` arc) | `0.45–0.70 m` tall | Visual + subtle curb (`<= 0.35 m` auto-step safe) | **P1** |
| `bog_salt_crust.glb` | Forage Prop | **Procedural / Simple Sculpted Mineral Cluster** (3 pale salt-crust outcrops beside mire) | `0.55 m` wide, `0.25 m` tall | Visual + `ForageNode` interact | **P1** |
| `heather_and_reeds_cards.tres` | Foliage | **Painterly Alpha-Cutout Cross-Cards + Wind Vertex Sway Shader** (`MultiMeshInstance3D`) | `0.35 m` heather, `1.1 m` mire reeds | Non-colliding visual cues marking `HEATHER_MOOR` & `1.75 m` `MIRE_MARGIN` | **P0** |

### 3.3 Why Architecture & Promontory Slabs Stay Hand-Authored/Modular (Not Meshy)
- **Croft interior (`HearthInteriorVolume`)** and **Two-Tier Basalt Promontory (`+1.65 m` / `+1.0 m` Mantle step / `+0.65 m` Lower Rim)** carry strict physics, camera-collision, and `SurfaceQueryProvider` height tolerances verified in M0/M1. Authoring them as clean modular basalt/stone meshes with painterly triplanar brushwork shaders guarantees **zero collider drift** and **instant 1:1 drop-in** over M1.3 whitebox geometry.
- **Full Organic-8 Meshy Sweep (`ADR-015`):** Concentrate Meshy `image_to_3d` credits across all **8 high-visibility organic heroes** (`wayfarer_cloak`, `old_mairi_crofter`, `kelpie_glamour`, `highland_sheep`, `rowan_tree_windbent`, `scots_pine_windbent`, `dry_stone_cairn`, and split interactive `hearth_pot_bellows_kit` props)—using `docs/concepts/01..04*.png` as visual anchors, explicit credit-cost confirmation before every generation batch, and mandatory Look-Dev Gym + `./scripts/validate_glb.sh` clearance before Loch Mór swap-in.
