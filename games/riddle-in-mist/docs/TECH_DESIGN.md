# Technical Architecture & Engineering Design (`docs/TECH_DESIGN.md`)

**Project:** *A Riddle in Mist*
**Engine Target:** Godot `4.7.2.stable` (Standard, Strictly Typed GDScript 2.0)
**Renderer:** `Forward+` (Native Metal on macOS · Vulkan / D3D12 on Windows & Linux)
**References:** [VISION.md](VISION.md) · [DECISIONS.md](DECISIONS.md) · [SPEC.md](SPEC.md)

This document defines the Godot 4.7.2 runtime architecture, rendering & audio budgets, data schemas, asset import contracts, and automated verification harness required to build M0–M3 cleanly. Per [AGENTS.md](AGENTS.md), no engine folders or code files are scaffolded until this document and [SPEC.md](SPEC.md) are approved.

---

## 1. Engine Configuration & Strictly Typed GDScript 2.0 Standards (`ADR-001`)

### 1.1 Mandatory `project.godot` Compiler & Warning Gates
When M0 scaffolding begins, configure strict parse-time safety in `project.godot` (`[debug]` → `gdscript/warnings/`):
- `untyped_declaration = 2` (Error)
- `inferred_declaration = 1` (Warning; prefer explicit types on public APIs and exported fields)
- `unsafe_property_access = 2` (Error)
- `unsafe_method_access = 2` (Error)
- `unsafe_cast = 2` (Error)
- `unsafe_call_argument = 2` (Error)
- `return_value_discarded = 1` (Warning)

### 1.2 Native Godot 4.7 Feature Commitments
- **`AreaLight3D`:** Primary light source for warm croft hearth openings, cottage windows, and amber firelight slicing softly through exterior volumetric mist.
- **`DrawableTexture2D`:** Runtime parchment ink/charcoal marginalia drawing (Hearth Rite Ribbon links, auto-sketched failure clues, subtle dynamic terrain/bog masks).
- **Native HDR Pipeline:** Drive warm hearth/lantern bloom against cool desaturated overcast mist without blown-out highlights.
- **Dynamic Device Input Safety:** Never hardcode gamepad device ID `0`; bind exclusively through named `InputMap` actions and track the active input modality (`GAMEPAD` vs. `KBM`) via `InputEvent` class inspection in `InputRouter`.

### 1.3 Planned Repository Layout (Post-Approval M0 Baseline)
```text
riddle-in-mist/
├── docs/                      # VISION.md, DECISIONS.md, SPEC.md, TECH_DESIGN.md
├── addons/gut/                # GUT 9.7.x (Layer 1 headless test runner)
├── data/                      # Authoritative .tres Resource instances (Kaizen schemas)
│   ├── surfaces/              # SurfaceProfile (.tres)
│   ├── difficulty/            # DifficultyConfig (.tres): story, wayfarer, mythic
│   ├── motifs/                # MotifDefinition (.tres)
│   ├── folio/                 # FolioEntry & ClueAnchorConfig (.tres)
│   ├── craft/                 # IngredientDefinition & HearthRecipe (.tres)
│   └── myths/                 # MythEncounterConfig (.tres)
├── src/
│   ├── autoload/              # EventBus, WorldState, InputRouter, SaveCoordinator
│   ├── schemas/               # Typed Resource class_name definitions
│   ├── player/                # PlayerController, Locomotion, Vitality, Evade, BracedInstrument
│   ├── camera/                # CameraController, VistaVolume, ListeningGaze
│   ├── world/                 # DomainCell, SurfaceQueryProvider, TerrainTile, SurgeWater
│   ├── audio/                 # AudioReverbDirector, MotifMatcher, SpatialReverbZone
│   ├── folio/                 # WayfarerFolio, QuickPageRig, HearthPinning
│   ├── craft/                 # HearthCraftStation, GuidedToolApplicator
│   ├── myth/                  # MythEncounterFSM, KelpieController, CrofterParley
│   └── shaders/               # PainterlyTerrain, FresnelStarTarn, BrushPost, DitherFade
├── scenes/
│   ├── m0_greybox_hill/       # M0 acceptance sandbox
│   ├── domains/loch_mor/      # M1–M2 DomainCell (Croft + Moor + Tarn)
│   └── harness/               # Layer 2 deterministic replay & screenshot runner
└── tests/
    ├── unit/                  # Layer 1 GUT 9.7.x logic/FSM/schema tests
    └── replay/                # Layer 2 deterministic input scripts & golden thresholds
```

---

## 2. Illustrative `Forward+` Rendering Pipeline & Frame Budget (`ADR-002`, `ADR-003`)

### 2.1 Explicit Frame-Time Budget (`<= 16.7 ms` @ 1080p Apple Silicon iGPU)
| Pass | Budget (1080p M1/M2 iGPU) | Engineering & Art-Direction Guardrails |
| :--- | :--- | :--- |
| Depth Pre-Pass + Low-Frequency G-Buffer / Forward+ | `<= 4.5 ms` | Simplified silhouettes, zero high-frequency normal-map noise, aggressive Fog Curtain far-clip culling (`far_cull <= 180–240 m` in heavy moor mist) |
| Shadow Maps (Directional Overcast Soft + Croft `AreaLight3D`) | `<= 2.2 ms` | 2–3 directional cascades max outdoors; warm interior light relies primarily on **baked `LightmapGI`** + 1–2 local `AreaLight3D` sources; **disable `SDFGI` & `VoxelGI`** |
| Volumetric Fog Curtain & Atmospheric Haze | `<= 3.2 ms` | Layered volumetric fog + height-gradient depth haze; reuses low-res temporal froxel grid tuned to avoid banding |
| Custom Tarn Water (`FresnelStarTarn`) | `<= 1.2 ms` | Deterministic custom shader sampling a dedicated **starfield cubemap** blended via Fresnel + gentle ripple distortion (**no SSR**) |
| Painterly Post-Process + Native HDR Tonemapping | `<= 2.2 ms` | Subtle low-frequency watercolor/brushstroke edge modulation in midground/distance + Hearth-vs-Moor color grading LUT + soft HDR firelight bloom |
| Post-Fog Folio `SubViewport` + Minimal UI | `<= 1.0 ms` | Rendered on foreground pass after world fog; `DrawableTexture2D` updates only on ink-event dirty flags (zero per-frame redraw) |
| CPU Simulation, Physics, Spatial Audio & Margin | `<= 2.4 ms` | Leaves healthy headroom for Apple Silicon `60 FPS` and Steam Deck `1280×800` `40–60 FPS` |
| **Total Frame Target** | **`<= 16.7 ms`** | Verified in M2 via Layer 2 GPU/frame-time telemetry |

### 2.2 Deterministic Starfield Tarn Shader Contract
- **No SSR:** Standard Screen-Space Reflections fail when reflecting stars beneath an overcast sky dome.
- **Implementation:** `FresnelStarTarn.gdshader` computes view-dependent Fresnel $F(\theta) = F_0 + (1 - F_0)(1 - \max(\mathbf{N}\cdot\mathbf{V}, 0))^5$ using perturbed procedural wind-ripple normals, blending between dark peat-water absorption color and a dedicated `samplerCube starfield_cubemap` weighted by a runtime `glamour_intensity` uniform (`1.0` dormant/active → `0.0` smoothly animated on `RESOLVED_GLEN`, revealing natural overcast mist reflection).

---

## 3. Core Runtime Subsystems & Event Architecture (`ADR-007`–`ADR-014`)

```mermaid
flowchart LR
    Input["InputRouter (Gamepad/KB+M + Release Safety)"] --> Player["PlayerController (CharacterBody3D + Vitality/Evade)"]
    Input --> Camera["CameraController (Priority Spring Rig)"]
    Input --> Inst["BracedInstrumentController"]
    Surf["SurfaceQueryProvider (Mesh-First + Splatmap + SurgeHeight)"] --> Player
    Surf --> Audio["AudioReverbDirector (3D Spatial + Ducking)"]
    Inst --> Matcher["RingBuffer MotifMatcher"]
    Matcher --> FSM["MythEncounterFSM (DomainCell)"]
    Player --> FSM
    FSM --> Surf
    FSM --> Save["SaveCoordinator (4-Tier JSON + ThresholdSnapshot)"]
    Player --> Folio["WayfarerFolio (SubViewport + DrawableTexture2D)"]
    Save --> Folio
```

### 3.1 Single-Source-of-Truth `SurfaceQueryProvider` (`ADR-007`)
Guarantees zero visual-vs-physics-vs-audio desync across static basalt slabs, terrain splatmaps, and Loch Mór's dynamic rising surge water.

**Resolution Pipeline (executed per physics tick at foot contact & forward ledge probes):**
1. **Dynamic Surge Height Check (Highest Priority):** Query active `DomainCell.get_water_height_at(world_pos)`. If `world_pos.y <= water_height - 0.05`:
   - Flag `is_submerged = true`, `is_mantleable = false`.
   - If water depth exceeds `lethal_tarn_depth` (`>= 0.55 m`) → resolve `SurfaceID.LETHAL_BOG_TARN`.
   - Else → override to `SurfaceID.SURGE_FLOODED` (simultaneously darkening shader wetness uniform, switching foley to splash wash, and applying surge current vector).
2. **Mesh-First Collider Resolution:** Perform a downward `PhysicsRayQueryParameters3D` / short cylinder shape-cast against collision layer `SURFACE_MESH`. If hit collider exposes `surface_id` metadata (e.g., authored dry basalt rim slabs, stone bridges, croft stone thresholds, pale lichen mantle shelves), return that `SurfaceProfile` immediately.
3. **Terrain Splatmap Fallback:** Only if no tagged static mesh is struck, delegate to the active `TerrainTile` provider (`SurfaceQueryProvider.sample_terrain_splat(world_pos)`) to read the shared splatmap texture driving the painterly terrain shader.

```gdscript
class_name SurfaceQueryResult
extends RefCounted

var surface_id: StringName = &"DRY_BASALT"
var profile: SurfaceProfile = null
var normal: Vector3 = Vector3.UP
var slope_deg: float = 0.0
var is_submerged: bool = false
var is_mantleable: bool = false
var surge_velocity: Vector3 = Vector3.ZERO
```

### 3.2 `CameraController` Priority Stack & Dither Fade (`ADR-008`)
- Single active `Camera3D` interpolating target transform (`pivot_offset`, `arm_length`, `pitch_bias`, `fov`, `near_fog_delta`) using critically damped second-order springs (`0.35–0.60 s`).
- Strict priority evaluation per frame: `Contest_Hazard` > `Contest_Parley` > `Listening_Gaze` > `Hearth_Interior` > `Ridge_Vista` > `Wayfarer_OTS`.
- **Yaw Sovereignty:** `Ridge_Vista` adjusts vertical arm height, pitch bias, and FOV to hit the `65–70%` sky/cliff composition target but **never** overwrites horizontal yaw.
- **Collision & Dither:** Sphere-cast (`radius = 0.22 m`) compresses arm instantaneously on geometry hit and recovers smoothly (`0.45 s`). Passing `clamp((arm_length - 0.30) / 0.35, 0.0, 1.0)` into the character material's `dither_alpha` shader parameter smoothly fades the player mesh whenever `arm_length < 0.65 m`.

### 3.3 `InputRouter` Release-Safety State Machine (`ADR-004`)
Because `RT` / `LMB` acts as **Strum** inside `Instrument Ready` and **Guided Tool Application** outside it:
- When `instrument_ready` transitions `true -> false`, `InputRouter` checks `Input.is_action_pressed(&"primary_action_rt")`.
- If pressed (or pressed within the trailing `80 ms` exit window), `InputRouter` sets `_swallow_tool_until_release = true`, suppressing `tool_apply` events until a physical button-up event resets the latch.

### 3.4 3D Spatial Audio & Reverb Bus Architecture (`ADR-005`, `ADR-008`)
```text
Master
├── AmbientWind       # Ducks -6 to -9 dB smoothly during Listening Gaze
├── SpatialWorld      # 3D AudioStreamPlayer3D sources (sheep, tarn ripples, Kelpie)
│   └── ReverbGlen    # Dynamic AudioEffectReverb driven by SpatialReverbZone Area3D
├── HearthWarmth      # Croft fire crackle, kettle/wood resonance (warm low-mid focus)
├── Instrument        # Clean acoustic .wav one-shots + dynamic harmonic overtone bus
├── Foley             # Surface-driven footsteps, squelch, scree rattle, cloak rustle, breath
└── VoiceHum          # Stylized ambient crofter hums / vocal stings
```
- **Listening Gaze Acoustic Cone:** Computes `dot(camera_forward, dir_to_source)` for active `SpatialWorld` emitters; boosts sources inside `<= 25°` cone (`+3 to +5 dB` + clearer high-shelf) while ducking `AmbientWind` and player `Foley`.
- **`Chilled/Soaked` Filter:** Smoothly engages a gentle `AudioEffectLowPassFilter` (`~2800 Hz`) on `AmbientWind` and outer `SpatialWorld` buses until warmed at a hearth or flint-spark.

---

## 4. Data-Driven Content Schemas (`.tres`) & Versioned JSON `SaveState` (`ADR-014`)

All static authored content uses strictly typed Godot `Resource` subclasses saved as plain-text `.tres` files for clean git diffs, live Inspector editing, and instant GUT unit-test instantiation.

### 4.1 Core `.tres` Resource Definitions

#### `SurfaceProfile` (`src/schemas/surface_profile.gd`)
```gdscript
class_name SurfaceProfile
extends Resource

@export var surface_id: StringName = &"DRY_BASALT"
@export_range(0.1, 1.2) var speed_multiplier: float = 1.0
@export var accel_rate: float = 28.0
@export var release_damping: float = 24.0
@export var lateral_grip: float = 1.0
@export var sink_offset_m: float = 0.0
@export var scree_slip_threshold_deg: float = 90.0   # 22.0 on LOOSE_SCREE
@export var scree_slip_accel: float = 0.0            # Counter-steerable downhill bias
@export var exertion_rate_mult: float = 1.0
@export var evade_distance_mult: float = 1.0
@export var allow_breadcrumb_save: bool = true       # False on peat/mire/scree/surge
@export var is_lethal_hazard: bool = false
@export var footstep_bank: Array[AudioStream] = []
```

#### `DifficultyConfig` (`src/schemas/difficulty_config.gd`)
```gdscript
class_name DifficultyConfig
extends Resource

@export var preset_id: StringName = &"wayfarer"      # story | wayfarer | mythic
@export var display_name: String = "Wayfarer"
@export_range(2, 6) var max_vitality_hits: int = 3
@export var incoming_damage_mult: float = 1.0
@export var base_unbinding_window_sec: float = 10.5
@export var max_strum_gap_sec: float = 2.2
@export var min_strum_gap_sec: float = 0.12
@export_range(0.4, 1.0) var forgiveness_floor_ratio: float = 0.60
@export var surge_speed_mult: float = 1.0
```

#### `MotifDefinition` (`src/schemas/motif_definition.gd`)
```gdscript
class_name MotifDefinition
extends Resource

enum NoteDirection { NORTH, EAST, SOUTH, WEST, NE, SE, SW, NW }

@export var motif_id: StringName = &""
@export var display_title: String = ""
@export var notes: Array[NoteDirection] = []         # M0–M2: 4 cardinal; M3+: up to 8
@export var note_holds: Array[bool] = []             # Parallel array: false = Quick Tap (•), true = Hold/Ring (•〰)
@export var hold_threshold_sec: float = 0.36         # Strum hold duration distinguishing Tap vs. Hold/Let Ring
@export var requires_eight_dir: bool = false
@export var harmonic_response_bus: StringName = &"Instrument"
@export var resonance_stems: Array[AudioStream] = []
@export var charcoal_glyph_texture: Texture2D = null
```

#### `FolioEntry` & `ClueAnchorConfig` (`src/schemas/folio_entry.gd`)
```gdscript
class_name FolioEntry
extends Resource

enum Category { OBSERVATION, HEARTH_CRAFT, MOTIF, FAILURE_SKETCH, FOLK_VERSE }

@export var entry_id: StringName = &""
@export var domain_id: StringName = &"loch_mor"
@export var category: Category = Category.OBSERVATION
@export var title: String = ""                       # Evocative literary title only
@export_multiline var prose_body: String = ""        # Herbalist/bestiary tone; zero stats
@export var sketch_texture: Texture2D = null
@export var linked_entry_ids: Array[StringName] = [] # Unlocks charcoal marginalia when pinned together
@export_multiline var linked_marginalia_note: String = ""
@export var quick_page_summary: String = ""          # Short 800p-legible phrase
```

#### `IngredientDefinition`, `HearthRecipeStep` & `HearthRecipe` (`src/schemas/`)
```gdscript
class_name IngredientDefinition
extends Resource

@export var ingredient_id: StringName = &""
@export var display_name: String = ""
@export var is_common_forageable: bool = true          # True = consumed on ruined batch; False = recoverable
@export var region_hint: String = ""                   # Plain-English world hint, no GPS
@export_multiline var herbalist_note: String = ""
@export var sketch_icon: Texture2D = null
```

```gdscript
class_name HearthRecipeStep
extends Resource

@export var required_ingredient_id: StringName = &""
@export var instruction_line: String = ""              # Plain-English guidebook step
@export var crofter_whisper: String = ""               # Live fireside remark on completing this step
@export var min_heat_required: float = 0.0             # 0.0 = cold pot OK; 52.0 = golden sweet spot
@export var max_heat_allowed: float = 100.0            # 84.0 = upper sweet spot bound
@export var wrong_order_failure_note: String = ""
@export var cold_failure_note: String = ""
@export var hot_failure_note: String = ""
```

```gdscript
class_name HearthRecipe
extends Resource

@export var recipe_id: StringName = &""
@export var output_item_id: StringName = &""
@export var display_name: String = ""
@export_multiline var guidebook_summary: String = ""   # Plain-English ELI12 Folio guide intro
@export var is_mythic_tool: bool = true                # False for travel boosts (e.g., warming salve)
@export var required_ingredients: Dictionary[StringName, int] = {}
@export var steps: Array[HearthRecipeStep] = []        # Exact ordered steps with heat sweet-spot bounds
@export var sweet_spot_min_heat: float = 52.0
@export var sweet_spot_max_heat: float = 84.0
@export var scorch_heat_threshold: float = 92.0
@export var cooling_rate_per_sec: float = 5.5
@export var bellows_heat_impulse: float = 16.0
@export var swift_craft_duration_sec: float = 3.0
```

#### `MythEncounterConfig` (`src/schemas/myth_encounter_config.gd`)
```gdscript
class_name MythEncounterConfig
extends Resource

@export var myth_id: StringName = &"kelpie_loch_mor"
@export var domain_id: StringName = &"loch_mor"
@export var threshold_cairn_id: StringName = &"cairn_loch_mor_south"
@export var calling_motif: MotifDefinition = null
@export var unbinding_motif: MotifDefinition = null
@export var required_tool_item_id: StringName = &"rowan_ash_warded_cord"
@export var failure_clue_entry_id: StringName = &"clue_kelpie_pitch_hide"
@export var surge_base_water_y: float = 0.0
@export var surge_peak_water_y: float = 1.15
@export var surge_wave_duration_sec: float = 9.0
@export var lull_approach_duration_sec: float = 8.0
@export var guided_tool_range_m: float = 6.5
@export var max_forgiveness_tier: int = 3
@export var forgiveness_tier_multipliers: Array[float] = [0.60, 0.72, 0.85, 1.0]
```

### 4.2 Versioned JSON `SaveState` & 4-Tier Persistence (`ADR-012`, `ADR-014`)
Mutable runtime progression serializes cleanly to `user://saves/` as versioned JSON (`schema_version = 1`), completely decoupled from `.tres` refactors:
- `user://saves/manual_<slot>.json` — Tier 1 Manual Saves
- `user://saves/milestone_<id>.json` — Tier 2 Auto-Chapter / Milestone Saves
- `user://saves/breadcrumb_<0..2>.json` — Tier 3 Rolling Ring of 3 Safe Dry-Ground Breadcrumbs
- `user://saves/threshold_active.json` — Tier 4 Active `ThresholdSnapshot`

```json
{
  "schema_version": 1,
  "save_tier": "breadcrumb",
  "timestamp_utc": "2026-12-13T22:55:00Z",
  "difficulty_preset": "wayfarer",
  "active_domain_id": "loch_mor",
  "player_transform": { "pos": [12.4, 4.2, -31.8], "yaw_rad": 1.57 },
  "player_state": {
    "vitality_hits": 3,
    "is_chilled_soaked": false,
    "equipped_belt_item_id": "rowan_ash_warded_cord",
    "inventory": { "rowan_ash_warded_cord": 1, "rowan_bark": 2 }
  },
  "player_knowledge": {
    "unlocked_folio_ids": ["clue_white_stones", "clue_star_tarn", "clue_kelpie_pitch_hide"],
    "mastered_recipe_ids": ["recipe_rowan_ash_wax"],
    "hearth_rite_ribbon": {
      "observation_id": "clue_kelpie_pitch_hide",
      "craft_id": "recipe_rowan_ash_wax",
      "motif_id": "motif_loch_mor_unbinding"
    },
    "field_bookmark_id": "clue_star_tarn"
  },
  "domain_states": {
    "loch_mor": {
      "is_resolved": false,
      "active_cairn_id": "cairn_loch_mor_south"
    }
  },
  "threshold_snapshot": {
    "domain_id": "loch_mor",
    "cairn_id": "cairn_loch_mor_south",
    "spent_rite_items": { "rowan_ash_warded_cord": 1 }
  }
}
```
- **Transactional Recovery Guarantee:** On defeat inside `domain_id`, `SaveCoordinator.execute_threshold_recovery(failure_clue_id)` merges `failure_clue_id` into `player_knowledge` **before** resetting `DomainEncounterState` and restoring `threshold_snapshot.spent_rite_items` to `player_state.inventory`, ensuring knowledge is strictly monotonic.

---

## 5. Locked `glTF 2.0 (.glb)` Asset Contract (M2+) (`ADR-005`)

Every mesh imported for M2+ (hand-authored or Meshy-assisted) must pass this import validation gate:
1. **Metric & Axis Convention:** `1.0 unit = 1.0 meter`, **Y-up**, **`-Z` forward**, origin/pivot cleanly anchored at ground/feet (`y = 0.0`).
2. **Collider Discipline:** Author explicit primitive (`BoxShape3D`, `CapsuleShape3D`, `CylinderShape3D`) or clean low-hull `ConvexPolygonShape3D` colliders tagged with `SurfaceID`. **Never ship raw auto-generated Meshy trimesh colliders.**
3. **Illustrative Minimalism Shading:** Low-frequency painterly albedo/roughness maps (deliberately broad brushwork, subtle value gradients; zero high-frequency photorealistic micro-normal noise). Foreground interactive rims/ledges preserve `>= +20–25%` luminance separation against peat/bog backgrounds.
4. **Triangle & Material Discipline:** Single material slot per prop where feasible; hero structures/creatures target clean silhouette readability inside fog rather than micro-bevel polycounts.

---

## 6. Streaming-Ready Single-Cell Architecture (M0–M2 → M3) (`ADR-014`)

M0–M2 authors a single self-contained Loch Mór slice (~0.25–0.5 sq km) without premature terrain-streaming code, while locking four strict architectural guardrails so M3 island expansion (10–15 sq km, ~3.5×3.5 km) is purely additive:
1. **`DomainCell` Encapsulation (`<= 512×512 m`):** Each glen/croft loads as an independent `DomainCell` scene owning its `TerrainTile`, `SpatialReverbZone`, local fog mood overrides, `VistaVolume` triggers, `ClueAnchor` nodes, and authored `ThresholdCairn` markers.
2. **Zero Hard Cross-Scene Paths:** Subsystems communicate exclusively through typed `StringName` IDs (`domain_id`, `cairn_id`, `entry_id`, `motif_id`) via `EventBus` and `WorldState` registries.
3. **Abstract `SurfaceQueryProvider`:** M0–M2 registers one `TerrainTile` backend; M3 swaps in a spatial grid lookup of streamed `TerrainTile` instances behind the Fog Curtain with zero changes to `PlayerController` or `AudioReverbDirector`.
4. **Float Precision Safety:** Across a `3.5 km × 3.5 km` island centered near `(0, 0, 0)`, standard 32-bit floats maintain `< 0.25 mm` precision—no custom double-precision Godot engine build is required.

---

## 7. Dual-Layer Automated Verification Harness (`ADR-006`)

### 7.1 Layer 1 — Headless GUT 9.7.x Logic & Contract Suite
Every CI / local verification run executes in two mandatory steps:
```bash
# Step 1: Ensure class_name globals & imported resources are fresh
godot --headless --path . --import

# Step 2: Execute GUT 9.7.x headless suite and fail on non-zero exit OR any SCRIPT ERROR
godot --headless --path . -s addons/gut/gut_cmdln.gd -gdir=res://tests/unit -gexit 2>&1 | tee /tmp/gut_run.log
! grep -q "SCRIPT ERROR" /tmp/gut_run.log
```

**Mandatory Layer 1 Test Coverage:**
- **M0 Suite:**
  - `SurfaceQueryProvider` precedence (dynamic `surge_water_height` override > mesh-first collider tag > terrain splatmap fallback; wet ledges flip `is_mantleable = false`).
  - Locomotion acceleration envelope (`<= 120 ms` target velocity ramp), counter-steerable scree slope math (`> 22°`), explicit Mantle height bounds (`0.45–2.2 m`) + input buffer + cliff-lip brake activation by gear.
  - `InputRouter` device-agnostic bindings, Mouse Wheel 3-gear stride clamp, `LT`/`LB` separation, and `RT`/`LMB` release-safety latch on Instrument Mode exit.
  - Compact Vitality hit/depletion math + `Chilled/Soaked` exertion multiplier & hearth clearing.
  - `CameraController` priority resolution (`Contest_Hazard` > `Contest_Parley` > `Listening_Gaze` > `Hearth_Interior` > `Ridge_Vista` > `Wayfarer_OTS`), zero yaw hijack on `Ridge_Vista`, and `< 0.65 m` dither alpha output.
  - Listening Gaze 2-beat settle timer (`0.4 s` hush → `1.2 s` dwell or Confirm tap).
- **M1 Suite:**
  - `MotifMatcher` ring buffer (4-dir cardinal & 8-dir M3 readiness, `DifficultyConfig` phrasing window scaling, wrong-note immediate reset without lockout).
  - `MythEncounterFSM` transitions (all edges in `SPEC.md` §6.2, perimeter disengage, diminishing `forgiveness_tier` opening multipliers while preserving glamour-break).
  - `SaveCoordinator` 3-scope transactional `ThresholdSnapshot` (monotonic `PlayerKnowledge`, atomic `DomainEncounterState` reset, atomic `RiteInventoryDelta` refund) + 3-slot dry-ground breadcrumb ring rotation invariant (rejects wet/sloped/hazard terrain) + JSON `schema_version` round-trip.
  - Schema integrity validator ensuring every `.tres` under `data/` loads cleanly with non-empty IDs and valid cross-references.

### 7.2 Layer 2 — Windowed Deterministic Replay & Visual/Telemetry Harness
Because `--headless` cannot render GPU frames or PNGs, visual and framing contracts run in a dedicated windowed verification harness:
```bash
godot --path . --fixed-fps 60 --resolution 1280x800 res://scenes/harness/replay_runner.tscn -- --scenario=m0_ridge_and_bog --out=/tmp/verify_m0
```
- **Deterministic Replay:** Feeds timestamped virtual input frames into `InputRouter` at locked `60 Hz`, outputting `telemetry.json` and keyframe `.png` captures.
- **Automated Assertions & Visual Checks:**
  - **M0:** Verify `Ridge_Vista` sky/cliff framing ratio (`65–70%`), zero horizontal yaw drift on ridge entry, `< 0.65 m` interior dither fade, and `1.5–2.0 m` mire deceleration curve.
  - **M1:** Verify end-to-end scripted Loch Mór playthrough + scripted unprepared drowning confirming Threshold Recovery duration `< 30 s` (`6–10 s` target).
  - **M2:** Capture `1280×800` Quick-Page & Full Folio legibility frames, measure foreground-vs-background silhouette luminance contrast through the Fog Curtain (`>= 20–25%`), verify Hearth-vs-Moor color-temperature/luminance shift, verify Fresnel starfield reflection at low/high angles, and assert `p95 frame_time_ms <= 16.7 ms` at `1080p`.
