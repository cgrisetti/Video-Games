# M2 Pre-Scoped Execution Blueprint (`M2.2a` → `M2.2b` → `M2.3`)

**Status:** `M2.0`, `M2.0b`, and `M2.1` **DONE & PLAYTEST SIGNED OFF** (`111/111` GUT, `10/10` Layer 2 @ `16.67 ms`) — Active Focus: **`M2.2a`**
**References:** `docs/DECISIONS.md` (`ADR-002`–`ADR-016`) · `docs/M2_ART_BIBLE.md` · `docs/SPEC.md` · `docs/AUDIO_MANIFEST.json` · `docs/ROADMAP.json` · `.agents/skills/world-artist/references/visual_rubric.md`

---

## Sub-Milestone `M2.2a` — Foliage Fade, Tree Anti-Cloning, Living Sheep, Kelpie Pacing & Poetic Mist (`ADR-016`)

- **Why Before `M2.2b`:** Zero throwaway placement and zero Meshy credits spent prematurely. Fixing `24×24 m` chunked shader foliage fade, `360°` yaw anti-cloning tree scattering, `SheepHerdController` pastoral AI, poised Kelpie pacing + `cycle_active_song`, and poetic cloud-rift/mist/resolve-ripple visuals FIRST means every `M2.2b` Meshy `.glb` drops directly into living behavior, non-cloned woodland placement, and tested encounter feel.
- **Execution Strategy:**
  - **Topology:** `SWARM` (`/swarm`, Coordinator + 3 disjoint workers)
  - **Model Tier:** `high` (Coordinator, Shaders/Biome, Pacing/Song-Cycle) + `flash` (Living Sheep AI + GUT tests)
  - **Coordinator-Only Ownership Locks:** `project.godot`, `src/autoload/event_bus.gd`, `src/autoload/input_router.gd`, `scenes/domains/loch_mor/loch_mor_domain.gd`, `scenes/domains/loch_mor/loch_mor_domain.tscn`
- **Worker Split:**
  1. **`foliage-woodland-poetics` (`/world-artist`):**
     - Replace 6 valley-wide heather patches + 1 giant shoreline reed patch in `LochMorBiomeDresser` with **`24×24 m` world-space spatial grid `MultiMeshInstance3D` chunks** (skipping empty cells).
     - Add per-instance camera-distance fade in `src/shaders/foliage_romantic.gdshader` (`fade_start_dist..fade_end_dist`: `42..68 m` heather, `52..82 m` reeds): compute camera distance from `MODEL_MATRIX` origin, apply **gentle vertical scale-sink** (`VERTEX.y *= mix(0.28, 1.0, dist_fade)`) and **`ALPHA *= dist_fade` before `ALPHA_HASH_SCALE`** (free TAA-smoothed stochastic dissolve), and set chunk `visibility_range_end = fade_end_dist + 18.0`.
     - Upgrade Scots pine & Rowan placement to **full `0..TAU` (`360°`) yaw + world-space WNW→ESE wind-tilt (`0.03–0.11 rad`) + pitch/roll jitter (`±3.5°`) + non-uniform girth/height/tint variation** (preserving `>= 2.8 m` clean lower trunk clearance & carved sightline corridor).
     - Add McKillip × *Outlander* poetic atmosphere upgrades (`docs/M2_ART_BIBLE.md` §2.4): slow `~110 s` **drifting cloud-rift chiaroscuro** (`OvercastKeyLight` + world-space cloud-dapple uniform), animated **living threshold mist** (`TarnMistVolume` + `GroveMistVolume`, calming ~18% on Listening Gaze dwell / matched motifs), subtle **wet basalt oil-sheen** on `SURGE_FLOODED` + **peat-indigo shadow depth**, and **expanding radial water ripple (`resolve_ripple_radius`)** dissolving star-glamour outward on `RESOLVED_GLEN`.
  2. **`pacing-song-cycle` (`/milestone-builder`):**
     - Retune `data/difficulty/{story,wayfarer,mythic}.tres` (`22.0 / 16.5 / 11.5 s` opening; `3.4 / 2.6 / 1.9 s` strum gap) and `data/myths/kelpie_loch_mor.tres` (`lull_approach_duration_sec = 10.5`).
     - Wire **`cycle_active_song`** (`R` on KB+M, **`D-Pad Right`** on Gamepad, `device = -1`, added to `REBINDABLE_ACTIONS`) via `EventBus` → `WayfarerFolioController` + `QuickBookmarkView` (`3.2 s` gentle auto-peek, seamless while braced, 2-note soft harp cue on `Instrument`, blocked during modal UI).
     - Update affected pacing expectations in `tests/unit/test_m0_schemas.gd` and `tests/unit/test_myth_encounter_fsm.gd` + add dedicated `cycle_active_song` GUT coverage.
  3. **`living-sheep-herd` (`flash` `/milestone-builder`):**
     - Author `src/world/sheep_herd_controller.gd` (`class_name SheepHerdController`) driving `5–7` grounded sheep rigs (placeholder meshes in `M2.2a`, seamless `highland_sheep.glb` swap in `M2.2b`): offset Grazing / Watchful / Amble cycles, **`2.6 m` soft personal-space yield** (zero rigid brick collision, `>= 4.0 s` bleat cooldown), **hard `X <= 42.8 m` White-Stone refusal clamp** with nervous east-facing stance during glamour, and eastward meadow wandering on `RESOLVED_GLEN`.
     - Add `tests/unit/test_sheep_herd_controller.gd`.
- **Gates:** `./scripts/verify_layer1.sh` (all GUT green, zero `SCRIPT ERROR`/`SHADER ERROR`) + `./scripts/verify_layer2.sh` (`m0` `12/12`, `m1` `10/10`, `p95 <= 16.7 ms`).

---

## Sub-Milestone `M2.2b` — Organic-8 (+2nd Pine Variant) Meshy Hero `.glb` Sweep & Modular Croft/Basalt Swap

- **Execution Strategy:**
  - **Topology:** `SUBAGENT_ASSIST` (Main `/world-artist` + `/milestone-builder` owns Nano Banana pre-imaging, Meshy generation + normalization, Look-Dev Gym calibration, and `loch_mor_domain.tscn` swap; `flash` sidecar expands `.glb` & collider-parity GUT assertions)
  - **Model Tier:** `high` + `flash`
  - **Mandatory Credit Gate & Live Budget (`254` Meshy Credits Available — Pro Plan, Unlimited Downloads):**
    - Always call `get_balance` and confirm exact batch cost with human BEFORE every paid Meshy call.
    - **Zero wasted image credits:** Generate clean isolated front-view reference sheets via built-in **`image-generator` (Nano Banana)** styled to `docs/concepts/01..04*.png` instead of `9 cr` Meshy `text_to_image` (saves `81–99 cr`).
    - **Live Model Split (`ADR-015` + `ADR-016` 2nd pine variant):**
      - **8 Props/Flora/Fauna (`meshy-t2.5` + `meshy-n1` `2k` = `15 cr` each):** `Highland Sheep`, `Scots Pine (Wind-Bent)`, `Scots Pine (Tall Split-Crown)`, `Rowan Tree`, `Carved Dry-Stone Cairn`, + `3` split interactive Hearth props (`Iron Pot+Tripod`, `Leather Bellows`, `Tallow/Bark/Salt Dish & Coiled Hemp`) = **`120 cr`** *(or `110 cr` if Cairn runs untextured `5 cr` + triplanar basalt shader)*.
      - **3 Centerpiece Heroes (`Wayfarer` + `5 cr` `rig_model`, `Old Mairi`, `Kelpie`):**
        - **All `meshy-t2.5` (`15 cr` each + `5 cr` rig = `50 cr`):** **`170 cr` total → `~84 cr` reserve** for retries & M3.
        - **Hybrid (`latest`/`meshy-7.1` @ `30 cr` for the 3 heroes + `5 cr` rig = `95 cr`):** **`215 cr` total → `~39 cr` reserve**.
      - Confirm preferred hero tier (`170 cr` vs `215 cr`) with human at `M2.2b` kickoff!
- **Organic-8 (+2nd Pine) Asset Contracts (`assets/models/`):**
  - **Batch A — Characters & Fauna (4):**
    1. `wayfarer_cloak.glb` (`1.72 m`, `-Z` fwd, `y=0`, rigged/articulated inside `PlayerController` `CapsuleShape3D` + `VisualRig/TorsoPivot`, wired with opaque Bayer `dither_fade.gdshader` `< 0.65 m`)
    2. `old_mairi_crofter.glb` (`1.52 m` seated-to-crown, preserving `Torso` / `Head` / `StirArm` living-rig contract in `CrofterParleyController`)
    3. `kelpie_glamour.glb` (`2.4 m` shoulder, `3.4 m` length, dark Highland water-horse preserving `GlamourStarCrown` / `RowanSnareCordRing` / `ShockwaveTelegraphRing` sockets in `KelpieController`)
    4. `highland_sheep.glb` (`0.85 m` shoulder, `1.2 m` length, dropped straight into `SheepHerdController`)
  - **Batch B — Flora, Landmark & Split Hearth Kit (5–7 `.glb`s):**
    5. `scots_pine_windbent.glb` + `scots_pine_tall_crown.glb` (`7.5–11.5 m`, `>= 2.8 m` clean lower trunk, canopy rebound to `foliage_romantic.gdshader`, dropped straight into `LochMorBiomeDresser` 360° `MultiMeshInstance3D`)
    6. `rowan_tree_windbent.glb` (`3.2–4.0 m`, gnarled red-berried rowan preserving `ForageNode` `"HarvestVisual"` contract)
    7. `dry_stone_cairn.glb` (`1.4 m`, weathered stacked stone cairn with subtle weathered Pictish/Celtic spiral carving at `DryCairnSpawn`)
    8. `hearth_pot_bellows_kit/` (`hearth_iron_pot.glb`, `hearth_hand_bellows.glb`, `hearth_ingredient_dishes.glb` — live bellows pump, shelf hover, honey-gold simmer)
- **Modular Precision Architecture & Thin-Place Details (Zero Meshy — Exact M1.3 Collider Parity):**
  - `croft_stone_shell` (CC0 PBR stone/thatch/timber modular shell matching `9.0 × 6.5 × 4.2 m` `HearthInteriorVolume` + **red-thread rowan charm** over doorway lintel)
  - `basalt_rim_slabs` (exact `+0.65 m` Lower Rim, `+1.0 m` pale-lichen Mantle step, `+1.65 m` Upper Dry Shelf colliders)
  - Subtle weathered **Pictish/Celtic spiral detail** on the White Stones
- **Gates:**
  - Every `.glb` passes Look-Dev Gym calibration (Moor Overcast + Hearth Amber) AND `./scripts/validate_glb.sh` (0 errors, zero Meshy trimesh colliders).
  - `./scripts/verify_layer1.sh` + `./scripts/verify_layer2.sh` confirm zero collider drift, `p95 <= 16.7 ms`, and Concept-vs-Engine visual diff `>= 42/50` on Studio Board.

---

## Sub-Milestone `M2.3` — Illustrated Folio Plates, Spatial Audio, Polish, Perf & Packaging Smoke Lock

- **Execution Strategy:**
  - **Topology:** `SWARM` (`/swarm`, Coordinator + 3 disjoint workers)
  - **Model Tier:** `high` (Coordinator, Folio Art/UI, Spatial Audio) + `flash` (Export/Packaging & Perf Assertions)
  - **Coordinator-Only Ownership Locks:** `project.godot`, `default_bus_layout.tres`, `scenes/domains/loch_mor/loch_mor_domain.tscn`, `docs/AUDIO_MANIFEST.json`
- **Worker Split:**
  1. **`folio-plates-polish`:** Integrate the 6 **HUMAN-APPROVED** charcoal/watercolor Folio plates from `docs/concepts/folio_plates/01..06*.png` (do NOT regenerate—downscale cleanly to `<= 1024 px` under `assets/textures/folio/` and render with `CanvasItemMaterial.BLEND_MODE_MUL` over `_BookVellumSurface` so they automatically cool in mist and warm by the hearth with zero hard box borders) + hand-drawn stave headers + animated `DrawableTexture2D` Fireside Plan ink threads. Ship queued M1.3 UI polish: `clip_contents = true` on `_BookVellumSurface` + `2–3` concurrent slip cap on `VellumNotificationStack` (with GUT regression tests).
  2. **`spatial-audio-reverb`:** Author/source & loudness-normalize (`target_lufs`) all `7` `needed_m2` cues in `docs/AUDIO_MANIFEST.json` + real acoustic Celtic lever-harp `.wav` samples (`inst_harp_cardinal_plucks`, `inst_harp_overtone_bloom`) + **distant valley harp-echo resonance** & **returning Caledonian pinewood birdsong on `RESOLVED_GLEN`**. Wire **3 live `SpatialReverbZone` presets** (*Open Moor Wind*, *Wood-Damped Caledonian Grove*, *Warm Croft Hearth*) on `ReverbGlen`, plus `Chilled/Soaked` `2800 Hz` low-pass and Listening Gaze `-6 to -9 dB` ducking / `25°` cone boost GUT proofs.
  3. **`perf-export-smoke` (`flash`):** Expand Layer 2 `m2_vertical_slice` replay assertions (`1080p` `p95 <= 16.7 ms`, `1280×800` `40–60 FPS` + Folio legibility + Hearth-vs-Moor luminance contrast + `>= +20–25%` foreground delta + Fresnel starfield check). Author `export_presets.cfg` (macOS `arm64`/universal + Linux `x86_64` Steam Deck 800p target) and `./scripts/smoke_export.sh`.
- **M2 Close-Out Gate:**
  - `./scripts/verify_layer1.sh` + `./scripts/validate_glb.sh` + `./scripts/verify_layer2.sh` (`1080p` & `1280×800`) + `./scripts/smoke_export.sh` + Human Gamepad/KB+M Vertical-Slice Playtest Sign-Off.
  - On sign-off: close M2 in `docs/ROADMAP.json` & `docs/EVAL_LOG.jsonl`, then convene the **Full Island Council** (`docs/WORLD_ATLAS.md`) at the **M2 → M3 transition gate**!
