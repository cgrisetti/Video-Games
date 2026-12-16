# Architectural & Design Decision Log (`docs/DECISIONS.md`)

This document records every resolved architectural, technical, and game-design trade-off for *A Riddle in Mist* established during Phase 0 Model-Led Requirements Elicitation. Every contract in [SPEC.md](SPEC.md) and [TECH_DESIGN.md](TECH_DESIGN.md) traces directly to these Architectural Decision Records (ADRs).

---

## ADR-001: Engine & Strictly Typed GDScript 2.0 Runtime
- **Status:** Accepted
- **Context:** The project requires rapid iteration on 3D traversal feel, custom painterly shaders, spatial audio feedback, and testable state machines on an Apple Silicon macOS development host where Godot `4.7.2.stable` (standard build) is already installed.
- **Decision:** Standardize on **Godot 4.7.2.stable** with **strictly typed GDScript 2.0**. Enforce untyped declarations and unsafe property/method access as warnings/errors in project settings. Leverage native Godot 4.7 capabilities—specifically `AreaLight3D` (warm hearth and croft window light cutting through mist), `DrawableTexture2D` (Folio sketching, marginalia links, and terrain masks), and native HDR bloom (firelight contrast against cool mist).
- **Rationale:** Zero toolchain setup friction, fast edit-run loops, human- and git-diffable `.tscn`/`.tres` text formats, static parse-time safety via strict typing, and trivial headless CLI test execution. GDExtension/C++ remains a profiling-gated escape hatch only if M3+ streaming demands it.
- **Rejected Alternatives:**
  - *Godot + C# (.NET):* Adds SDK/Mono build dependency, compile latency, and CI friction without CPU bottlenecks in M0–M2.
  - *Three.js / WebGPU or Unreal Engine 5:* Three.js forces rebuilding core physics/animation/audio foundations; UE5 imposes heavy hardware/compile overhead and binary asset friction unsuitable for an agile solo/small vertical slice.

---

## ADR-002: `Forward+` Atmospheric Romantic Realism, `Terrain3D` PBR, Fog Curtain & Deterministic Tarn Shader
- **Status:** Accepted *(Amended pre-M2: Upgraded from "Illustrative Minimalism" to "Atmospheric Romantic Realism")*
- **Context:** [VISION.md](VISION.md) centers on a high-contrast **Hearth vs. Moor** aesthetic (cool desaturated North Atlantic mist vs. warm amber croft light), a star-reflecting dark tarn beneath an overcast sky, and zero-HUD environmental readability. Pure "low-frequency minimalism" risks triggering polygon-heavy / flat-primitive visuals in AI-assisted Godot production; high-fidelity Godot `Forward+` showcases (*Realistic Forest V2*, *Road to Vostok*) prove that **height-blended PBR terrain, bent-normal foliage, split-ambient sky bounce, and `AgX` tonemapping** deliver dramatic artistry inside tight frame budgets.
- **Decision:** Target the Godot **`Forward+`** renderer over native Metal (macOS) and Vulkan/D3D12 (Windows/Linux) with an **Atmospheric Romantic Realism** pipeline—real grounded CC0 PBR surfaces and dense wind-bent ecology, color-graded and composed with 19th-century Romantic restraint:
  1. **Terrain & Grounded PBR (`Terrain3D v1.1` + CC0 Packs):** Use `Terrain3D` clipmap terrain with height-blended OpenGL-normal PBR texture arrays (`albedo_height` + `normal_roughness` from Poly Haven / AmbientCG CC0) bridged into `SurfaceQueryProvider`, plus triplanar moss/wetness basalt shaders—strictly banning raw GDScript primitive nature meshes past M1 whitebox.
  2. **Dense Bent-Normal Ecology:** Scatter layered ground cover (heather, sedge, reeds, ferns, leeward Caledonian Scots pines) via `MultiMesh` / `Terrain3D` instancing with `diffuse_lambert_wrap`, upward-blended vertex normals (eliminating pitch-black backfaces), root AO, dual-frequency wind waves, and `ALPHA_HASH` + TAA/FSR2 anti-shimmer.
  3. **Film-Grade `AgX` + Hearth vs. Moor Lighting:** Standardize on Godot 4.7 **`TONE_MAPPER_AGX`**, a custom **`CUBEMAP_PASS` split-ambient sky shader** (cool zenith, silver horizon, dark peat ground bounce), half-res **`SSAO`/`SSIL`** for prop grounding, drifting **cloud-shadow projection**, and **`AreaLight3D` + baked `LightmapGI`** inside warm crofts. Keep runtime **`SDFGI` and `VoxelGI` strictly OFF**.
  4. **Fog Curtain & 3-Band Value Discipline:** Preserve layered volumetric fog (`VolumetricFog` + localized bog `FogVolume`s) and depth haze (`far_cull <= 180–240 m`) as both emotional isolation and occlusion culling, maintaining `>= +20–25%` luminance separation on dry basalt rims, sheep trails, and pale-lichen Mantle seams so zero-HUD readability never suffers under richer PBR detail.
  5. **Deterministic Star-Tarn Shader:** Reject Screen-Space Reflections (SSR) for the overcast star-reflecting tarn; author `FresnelStarTarn.gdshader` blending dark peat-tannin water with a dedicated starfield cubemap via Fresnel reflection (`glamour_intensity: 1.0 -> 0.0` on resolution).
- **Rationale:** Combines the grounded visual richness of modern Godot `Forward+` naturalism with the moody, readable Romantic color grading of *A Riddle in Mist*, while `AgX`, baked interior GI, `MultiMesh` LODs, and Fog Curtain culling keep GPU cost inside the `<= 16.7 ms` (`1080p` Apple Silicon) and `1280×800` Steam Deck budgets (`ADR-003`).
- **Rejected Alternatives:**
  - *Flat Low-Frequency Minimalism / Procedural Primitives (Original Draft):* Prone to sterile, low-artistry geometry and ungrounded surfaces in 3D outdoor scenes.
  - *Unbounded Photorealism with Runtime `SDFGI`/`VoxelGI` & SSR:* Blows the Apple Silicon `16.7 ms` frame budget and breaks overcast starfield tarn reflections.
  - *Mobile / Compatibility Renderer:* Drops native volumetric fog, `AreaLight3D` mist slicing, and modern `Forward+` shader headroom.

---

## ADR-003: Desktop 1080p & Steam Deck 800p Performance and Legibility Floor
- **Status:** Accepted
- **Context:** Unbounded visual ambitions or tiny diegetic book text quickly break playability on integrated Apple Silicon GPUs and handheld screens.
- **Decision:** Budget explicitly to **`<= 16.7 ms/frame` (60 FPS) at `1080p`** on Apple Silicon integrated GPU (desktop macOS/Windows/Linux primary target), with **Steam Deck (`1280×800` at `40–60 FPS`)** as the secondary handheld floor and **mandatory `800p` legibility floor** for all Wayfarer's Folio pages and silhouette cues. Reinvest saved geometry/photorealism budget into volumetric fog quality, atmospheric lighting transitions, wind motion, and crisp foreground silhouettes.
- **Rationale:** Enforces disciplined shader/draw-call budgets from M0 while preserving the atmospheric richness of `Forward+`.
- **Rejected Alternatives:**
  - *High-Spec Desktop Only (1440p):* Risks illegible Folio pages on laptops/handhelds and unchecked shader bloat.
  - *Desktop + HTML5/WebGL:* Conflicts with `Forward+` and compromises low-latency acoustic playback.

---

## ADR-004: Gamepad-First + KB+M Parity Input Contract & Braced Directional Strum
- **Status:** Accepted *(Amended in Round 3 & Round 4)*
- **Context:** Tactile traversal favors analog control, while the game also demands listening, Folio glances, live musical performance, guided tool use, and light defensive footwork—all without finger collisions or macOS hotkey conflicts.
- **Decision:** Design **Gamepad-first with first-class KB+M parity from M0**, respecting Godot 4.7 dynamic device IDs (never hardcoding device ID `0`) and shipping full key/button rebinding plus M0 accessibility toggles (`Invert Y-Axis`, `Toggle Sprint`, `Toggle Listening Gaze`, `Toggle Instrument Ready`):
  - **Graduated Stride Parity:** Analog Left Stick maps continuously across 3 stride gears; KB+M reserves **`Mouse Wheel` exclusively** for 3-gear stride shifting and **`Left Shift` strictly** for Sprint hold.
  - **Clean Verb Separation:** Reserve `LT`/`RMB` for Listening Gaze and `LB`/`Q` for Instrument Ready so the two verbs never collide. Map Gamepad Sprint hold to **`RB`** (with `L3` optional alternative) so **`B`** remains a pure, zero-delay Evade Step. Map KB+M Evade Step to **`Left Alt` (macOS `Option`)** primary and **`C`** secondary (dropping `Left Ctrl` to avoid macOS shortcut collisions and pinky strain). Map contextual **Strike / Ward-Disrupt** to **`X` / `F`**.
  - **Round 3 Amendment — Braced Directional Strum (Replaces Round 1 Run-and-Play):** Drop simultaneous run-and-play. Activating Instrument Ready (`LB`/`Q`) **braces the player's stance in place** so traversal is about reaching safe dry footing or a clear opening before performing. While braced, Left Stick (or `WASD` / subtle mouse-direction indicator) selects **4 cardinal directions** in M0–M2 (scaling cleanly to **8 directions** with diagonals in M3+), and `RT` (or `LMB`/`Space`) strums at a natural cadence.
  - **Release Safety:** Exiting Instrument Mode **must consume/swallow** any held or trailing `RT`/`LMB` input state until released so finishing a strum can never misfire Guided Tool Application.
  - **Folio & System Separation:** Explicitly bind Quick-Page Folio (`D-Pad Up` / `Tab`), Full Folio Spread (`View` / `J`), and True Pause (`Start` / `Esc`).
- **Rationale:** Bracing in place removes button-prompt pollution from the Folio (sketched directional charcoal strokes mirror stick/`WASD` directions directly), frees `RB` for clean gamepad sprint, and elevates musical rites into poised ceremonial beats rather than twitch finger-twister combos.
- **Rejected Alternatives:**
  - *Run-and-Play Chorded Face Buttons (Initial Round 1/3 Draft):* Created button-prompt bleed in the Folio and strained ergonomics alongside Mantle/Evade.
  - *D-Pad Notes Only:* Pulled the left thumb off movement or felt cramped compared to directional stick strumming.
  - *KB+M `Left Ctrl` Evade:* Conflicts with macOS Mission Control/system shortcuts and causes hand fatigue.

---

## ADR-005: Strict Metric Greybox Boundary, Locked `glTF 2.0` Contract & Spatial Audio Pillar
- **Status:** Accepted
- **Context:** Importing noisy or unscaled 3D meshes in M0 derails physics/camera tuning, while thick mist demands sound carry spatial navigation and threat presence.
- **Decision:** Enforce strict **metric greybox (primitives/CSG/heightmap + semantic surface materials)** across M0–M1. Lock the M2 **`glTF 2.0 (.glb)` import contract** upfront: `1 m = 1 unit`, Y-up, `-Z` forward, pivot at ground/feet, authored primitive or convex collision hulls (**never raw Meshy trimesh colliders**), and deliberate low-frequency painterly geometry/textures (zero photorealistic scans). Elevate **3D spatial audio and acoustic reverb zones** to a core navigation/mood pillar alongside clean acoustic `.wav` instrument one-shots in M1.
- **Rationale:** Decouples feel/systems sign-off from art production while ensuring M2 asset swaps drop cleanly onto verified M0–M1 collision and scale metrics.
- **Rejected Alternatives:**
  - *Early Meshy/Hero Art in M0:* Messy auto-generated pivots and collision hulls contaminate traversal tuning.
  - *Pure Procedural/Shader-Only Visuals Through M2:* Makes expressive organic silhouettes (crofter, sheep, Kelpie, tactile hearth tools) prohibitively costly.

---

## ADR-006: Dual-Layer Automated Verification Harness (GUT 9.7.x + Windowed Replay)
- **Status:** Accepted
- **Context:** [AGENTS.md](AGENTS.md) requires testable state machines, physics invariants, and acceptance criteria, while Godot `--headless` cannot render PNG visual captures.
- **Decision:** Implement a strict **Dual-Layer Verification Harness**:
  - **Layer 1 (Headless Logic & Contract Suite):** Standardize on **GUT 9.7.x** (compatible with Godot 4.7). Every automated run must first execute `godot --headless --path . --import`, then run the GUT suite and fail CI on non-zero exit **or** any `SCRIPT ERROR` emitted to stdout/stderr.
  - **Layer 2 (Windowed Deterministic Visual/Replay Suite):** Run a separate windowed Godot verification command with `--fixed-fps 60` driving deterministic input replay timelines and exporting telemetry JSON + PNG screenshots to validate ridge sky framing (`65–70%`), silhouette value contrast through fog, Hearth-vs-Moor luminance separation, 800p Folio legibility, and `< 30 s` Threshold Recovery duration.
- **Rationale:** Deterministic, git-versioned, zero dependency on brittle live-editor MCP state, and cleanly separates fast headless CI from GPU-rendered visual verification.
- **Rejected Alternatives:**
  - *Third-Party Godot MCP Live Bridge:* Adds external plugin maintenance, Godot 4.7 version drift risk, and non-deterministic editor state.
  - *Manual Debug HUD Only:* Allows silent regressions in physics, camera springs, and encounter state transitions.

---

## ADR-007: Tactile Traversal Physics, Explicit Mantle & Mesh-First Unified Surface Truth
- **Status:** Accepted
- **Context:** The player must experience snappy control *and* unmistakable terrain weight (peat drag, sliding scree, crosswind), while fair lethality inside mist forbids visual-vs-physics surface desync.
- **Decision:**
  1. **Snappy Input + Surface-Driven Weight:** Use a responsive `CharacterBody3D` input envelope (`<= 120 ms` start/pivot) modulated by typed `SurfaceProfile` resources (traction, speed cap, release damping, sink offset, counter-steerable downhill scree slip `> 22°`—never an uncontrollable ice slide). Drive procedural cloak/torso lean and footstep cadence from resolved velocity and surface drag.
  2. **Verticality & Safety:** Seamless auto-step `<= 0.45 m`; **explicit Mantle button press** with generous input buffering for `0.45–2.2 m` ledges (never push-into-ledge auto-mantle); gentle cliff-lip brake active in Stroll/Walk gears to prevent blind mist walk-offs; wet/submerged ledges visibly darker and non-mantleable.
  3. **Diegetic Exertion & Chilled/Soaked:** Zero stamina HUD bar. Sustained sprint or peat/slope struggle triggers breath foley, torso hunch, and gentle speed decay. Threshold Recovery's **Chilled/Soaked** aftermath wires directly into Diegetic Exertion (faster fatigue onset, shivering posture, slightly muffled outer audio until warmed at flint-spark or hearth).
  4. **Single-Source-of-Truth Surface Resolution:** A **mesh-first `SurfaceQueryProvider`** reads downward ray/shape casts against tagged 3D static meshes first (dry basalt slabs, bridges, croft thresholds), falling back to terrain splatmap lookup only on bare terrain, and applies a **runtime dynamic water/surge height override** so flooding basalt rocks flip traction, foley, mantleability, and hazard state in lockstep with visuals. Every lethal bog/tarn boundary includes a mandatory **`1.5–2.0 m` transitional mire warning margin**.
- **Rationale:** Guarantees players always feel ground truth through visuals, traction, and foley before lethal danger, eliminating cheap fog deaths or accidental mantle hijacks during hazards.
- **Rejected Alternatives:**
  - *Root-Motion High-Inertia Locomotion:* Feels sluggish during 3D footwork hazards and balloons animation scope.
  - *Push-Into-Ledge Auto-Mantle:* Hijacks movement while strafing wet basalt rims.
  - *Decoupled `Area3D` Hazard Boxes Over Painted Terrain:* Inevitably drifts out of sync with painted art in M2.

---

## ADR-008: Single Spring-Damped Elastic OTS Camera & 2-Beat Listening Gaze
- **Status:** Accepted
- **Context:** Smoothly transitioning between vast Romantic ridge framing, intimate stone crofts, active mythic hazards, and zero-HUD observation requires zero camera pops or fog-breaking exploits.
- **Decision:**
  1. **Single Priority-Ordered `CameraController`:** One active `Camera3D` driven by critically damped springs (`0.35–0.60 s`) resolving a strict priority stack: `Contest_Hazard` / `Contest_Parley` > `Listening_Gaze` > `Hearth_Interior` > `Ridge_Vista` > `Wayfarer_OTS`.
  2. **Ridge & Collision Discipline:** Hybrid ridge framing (smoothed forward/downward horizon probes with `0.4 s` enter / `1.2 s` hold hysteresis + authored `VistaVolume` overrides) opens sky/cliffs to `65–70%` of frame **without ever hijacking horizontal yaw**. Sphere-cast collision pulls in fast / eases out slowly and smoothly **dither-fades the character mesh below `0.65 m` arm distance**. `Contest_Hazard` pulls back ~20% with a soft myth focus-tether while keeping Right Stick / Mouse override live.
  3. **2-Beat Listening Gaze:** Hold (or optional toggle) narrows FOV (`~70° -> 48°`), caps movement to `<= 35%` creep, ducks ambient wind/footsteps by `-6 to -9 dB` while boosting spatial audio in a `~25°` forward cone, and adjusts near-fog by `+4–6 m` only (**far-fog curtain remains strictly intact**). Framing a valid clue uses a **2-beat settle**: `~0.4 s` subtle focal/acoustic hush confirms acquisition; holding through `~1.2 s` or tapping Confirm triggers the charcoal-scratch Folio entry.
- **Rationale:** Prevents gimbal flips, input-basis jumps, "detective mode" mist-clearing exploits, and "press E everywhere" spam.
- **Rejected Alternatives:**
  - *Multiple Crossfaded `Camera3D` Nodes:* Causes movement-basis discontinuities and collision snaps mid-blend.
  - *Instant / Stationary-Only Gaze:* Breaks spatial awareness during active hazards and encourages interaction-button spam.

---

## ADR-009: Two-Tier Diegetic Wayfarer's Folio (Plain-English Field Journal Tone)
- **Status:** Accepted *(Amended after M1 `folio_800p.html` v3 sign-off)*
- **Context:** The Folio must remain effortlessly legible at Steam Deck `1280×800` inside thick fog while feeling like a hand-crafted folk artifact rather than an RPG stats screen or cryptic dev-jargon manual.
- **Decision:** Build a **two-tier diegetic Folio** grounded in our approved `docs/mockups/folio_800p.html` v3 wireframe:
  1. **Post-Fog Ultra-Minimal Quick Bookmark:** Camera-anchored lower-left damp salt-stained vellum leaf (`<= 25%` viewport width, `~22.3%` in mockup; rendered via supersampled `SubViewport`/`DrawableTexture2D` on a post-fog foreground pass that warms amber near hearths and cools slate in mist). Displays strictly the active song's **4-Point Compass Diamonds + Ink Rhythm Tails**, one crisp 5–8 word charcoal note, and a tiny wax-seal indicator when a crafted tool is carried on the belt. Auto-tucks cleanly on hazard disturbance; world stays 100% live.
  2. **Non-Pausing Full Spread:** Clamps movement to Stroll (world wind/hearth audio stay alive) while exposing charcoal sketches, plain-English observations, belt tools, songs, and the **Fireside Plan**. Standard system settings/saves live in a separate **True Pause** menu (`Start`/`Esc`).
  3. **Plain-English ELI12 Tone & Three Distinct Human Verbs:** Write every entry as a warm, immediately clear human field journal—strictly zero clinical stats, zero console button icons, and zero leaked internal dev jargon (*"Last Dry Cairn"*, *"Amber Light"*, *"Hearth Rite Ribbon"*). Replace overloaded "Pin" with three unmistakable verbs: **`Bookmark Note`** (Observation), **`Carry on Belt`** (Crafted Tool), and **`Set Active Song`** (Song). By a warm fireplace, choosing a matching Clue + Belt Tool + Active Song links them into the **Fireside Plan** via animated charcoal marginalia threads (`DrawableTexture2D`), revealing a plain-English connected plan with zero punitive "wrong answer" lockouts.
- **Rationale:** Preserves real-time immersion, instant 800p comprehension, and folk-artifact warmth without menu friction or cryptic wording barriers.
- **Rejected Alternatives:**
  - *Fog-Occluded World-Space Book Mesh:* Unreadable at 800p in dark moor mist.
  - *Free-Form Thread-Linking Mind-Board:* Painful on gamepad and illegible at 800p without zoom/pan.
  - *Overloaded "Pin" on All Categories & Abstract Calligraphic Squiggles:* Blurred the distinction between bookmarking a clue, equipping a belt tool, and choosing a song.

---

## ADR-010: Story-First Tap/Hold Acoustic Matching, High-Stakes Hearth-Craft & Guided Tool Use
- **Status:** Accepted *(Amended after M1 `folio_800p.html` v3 & `hearth_craft.html` v2 sign-off)*
- **Context:** Musical performance, hearth crafting, and tool application should evoke authentic folk craft and ritual—never empty circle-dragging busywork, metronome stress, or twitch throwing barriers—while giving both strumming and hearth crafting genuine skill and consequence.
- **Decision:**
  1. **Directional + Tap/Hold Acoustic Ring-Buffer Matcher:** Match remembered 4-direction sequences (`Up, Right, Down, Left` in M0–M2; 8 directions in M3+) paired with **Tap vs. Hold/Let Ring** on the same Strum input (`RT`/`LMB`/`Space`): a quick tap (`< 0.36 s`) plays a crisp plucked note (`•`), while holding (`>= 0.36 s`) lets the folk harp ring out warmly (`•〰`). Depicted in the Folio using **4-Point Compass Diamonds + Ink Rhythm Tails** (zero button prompts). Matched via a forgiving rolling ring buffer within a natural human phrasing window (scaled by `DifficultyConfig`)—strictly **zero metronome grids, zero note highways, zero scoring/penalties**. Invest engineering budget in immediate narrative and spatial payoff (echoing harmonics across the loch, reacting mist, myth animations).
  2. **High-Stakes Order + Ember-Heat Hearth-Craft (Reusable Skill & Consequence):** Present the player's open charcoal Wayfarer's Folio guidebook on the left third of the viewport alongside live, clickable 3D hearth props on the right (`Mutton Tallow`, `Rowan Bark`, `Bog-Salt`, `Braided Hemp Cord`, `Hand-Bellows`—zero floating UI progress bars). Replace empty gesture minigames with two reusable skills across every recipe: (a) **exact ingredient order** from the guidebook, and (b) **live ember-heat management** via hand-bellows judged purely by visual honey-gold simmer glow, rising steam vs. dark scorch smoke, and audio pitch (`sweet_spot 52..84`, `scorch >= 92`). Adding an ingredient out of order, dropping into cold wax, or overheating ruins the batch and consumes spent common forageable ingredients (while never permanently soft-locking unique quest items). Mastering a recipe once by hand unlocks a 3-second hold **Swift Craft** shortcut; seating at a hearth auto-clears `Chilled/Soaked`.
  3. **Guided, Recoverable Tool Application:** Using the single active belt tool (`RT`/`LMB` outside Instrument Mode) applies via **generous lock-on / proximity guidance** once traversal places the player in range—zero physics-based free-aim throwing barriers. Tools are always recoverable if triggered out of window or interrupted; charges spend **only** on a valid myth interaction (and refund via Threshold Recovery on failure).
- **Rationale:** Every repeated verb now carries genuine skill and consequence without tedious mouse-circle busywork or twitch aiming barriers, and keeping the Folio + 3D hearth diegetic preserves full immersion.
- **Rejected Alternatives:**
  - *Metronome Rhythm-Game Windows:* Clashes with zero-HUD design and dramatic human pacing.
  - *Pure Direction-Only Strums with Abstract Squiggle Notation:* Felt mechanically flat and visually ambiguous at 800p.
  - *Zero-Consequence Mouse-Circle Minigames:* Felt like glorified clicking without real skill or stakes.
  - *Physics Free-Aim Throwing:* Introduces unfair twitch misses on gamepad during surging water.

---

## ADR-011: Loch Mór Cyclical FSM, Compact Vitality, Light Defenses & Escalating Forgiveness
- **Status:** Accepted *(Amended after M1 `loch_mor_storyboard.html` geography & backlash lock)*
- **Context:** Pure binary pass/fail encounters feel brittle, while flat infinite retries drain mythic tension and full action-RPG melee combat bloats scope beyond the pastoral mystery pillars.
- **Decision:** Structure Loch Mór as a **Broad Moorland Valley (`~340×340 m` playable core inside `<= 512×512 m` `DomainCell`)** hosting a **cyclical tension FSM** (`DORMANT_INVESTIGATION` → `CALLING_RITE` → `SURGE_WAVE` → `LULL_APPROACH` → `GLAMOUR_BROKEN_OPENING` → `RESOLVED_GLEN`) with graceful perimeter disengage (`DORMANT_INVESTIGATION`) behind the White-Stone Perimeter and five mechanical pillars:
  1. **Compact Vitality Pool:** 3–4 diegetic vitality hits/states so encounters carry real physical stakes.
  2. **Light Physical Defenses:** Responsive **Evade Step** and a single grounded, contextual **Strike / Ward-Disrupt** verb for telegraphed breathing room—strictly zero combo trees or sprawling melee systems.
  3. **Two-Tier Stepped Basalt Promontory & Risk-Reward Foraging:** Author the tarn rim as a **Lower Basalt Rim (`+0.65 m`)** (summoning & `<= 6.5 m` Waxed Cord cast; dynamically floods to `SURGE_FLOODED` at `+1.15 m` surge peak) stepped via a `+1.0 m` pale-lichen Mantle seam to an always-dry **Upper Dry Shelf (`+1.65 m`)**. Place 3 Highland Rowan nodes on stepped `+1.8 m` pale-lichen Mantle shelves SW of the croft and 3 Bog-Salt pockets along the dry basalt lip beside the `1.75 m` Mire Margin.
  4. **Data-Driven `DifficultyConfig`:** Typed `.tres` presets (`Story`, `Wayfarer`, `Mythic`) scaling calm opening durations, strum phrasing windows, and incoming vitality damage.
  5. **Diminishing `forgiveness_tier` + Shockwave Backlash:** Allow 2–3 phase retries before full reset/defeat, degrading `forgiveness_tier` (`3 → 2 → 1 → 0`) on each expired `GLAMOUR_BROKEN_OPENING` (narrowing calm openings `100% → 85% → 72% → floor` while keeping glamour broken so the waxed cord is never wasted) AND unleashing a **`1.15 s` telegraphed, Evade-able Shockwave Backlash** (`-1.0 × incoming_damage_mult` Vitality if caught), turning repeated hesitation into an organic, fair vitality clock.
- **Rationale:** Balances approachable story-first pacing with authentic mythic danger and replayable stakes.
- **Rejected Alternatives:**
  - *Single-Shot Instant-Death Opening:* Punishes players who glance at the Folio or hesitate briefly.
  - *Zero-Stakes Static Trigger Pads:* Empties Beat 2 ("Endure the Myth's Environmental Law") of drama.

---

## ADR-012: Hybrid 4-Tier Save Freedom + 3-Scope Transactional Threshold Recovery
- **Status:** Accepted
- **Context:** [VISION.md](VISION.md) mandates `< 30 s` diegetic Threshold Recovery keeping newly auto-sketched failure clues and refunding spent rite items, while open pastoral exploration also benefits from generous player save freedom and anti-soft-lock cliff protection.
- **Decision:** Combine **in-myth transactional recovery** with a **4-tier persistent save architecture**:
  1. **In-Encounter Defeat (`ThresholdSnapshot`):** Every myth domain defines an authored, verified-safe `ThresholdCairn` anchor. On defeat, state updates atomically across 3 scopes: `PlayerKnowledge` (Folio entries, failure sketches, Swift Craft mastery) is **monotonic (never rolled back)**; `DomainEncounterState` (FSM phase, surge water height, active hazards) **resets cleanly**; `RiteInventoryDelta` (consumables spent in `current_domain_id`) **refunds atomically**. Diegetic recovery completes in `~6–10 s` (strictly `< 30 s`) with `Chilled/Soaked` active.
  2. **4-Tier Persistent Save System (Versioned JSON):**
     - **Tier 1 — Manual Saves:** Available anytime outside active death/transition locks.
     - **Tier 2 — Auto-Chapter / Milestone Saves:** Triggered on major narrative/world beats (first croft hearth, myth resolved).
     - **Tier 3 — Rolling Ring of 3 Dynamic Breadcrumb Saves:** Auto-rotates *strictly* when grounded on verified dry, flat, non-hazard terrain (`surface != LETHAL/MIRE`, `slope <= 15°`, `!in_active_hazard`), preventing cliff/fog soft-locks.
     - **Tier 4 — Active Threshold Snapshot:** Persists the latest cairn recovery boundary and monotonic Folio discoveries safely across restarts.
- **Rationale:** Preserves fast, zero-hitch diegetic failure learning inside myths while giving players modern respect for their time across open-moor exploration.
- **Rejected Alternatives:**
  - *Full Disk Reload + Post-Load Patch:* Brittle patch ordering risks losing failure clues and adds reload stutter.
  - *Breadcrumb Saves Only (No Authored Cairns):* Risks stranding players in awkward fog/ledge death loops.

---

## ADR-013: Living Painterly Parley, Diegetic Book Notifications & Environmental Storytelling
- **Status:** Accepted *(Amended after M1 `hearth_craft.html` v2 sign-off)*
- **Context:** The Hearth pillar demands affectionate, living human warmth—never static visual-novel cutouts or sprawling RPG dialogue trees—and players need clear confirmation when conversations update their Folio or satchel.
- **Decision:** Pair **living painterly crofter parley vignettes** with **heavy environmental storytelling** and **subtle torn-vellum margin notifications**:
  1. **Living Vignette Feel (`Contest_Parley`):** Apply gentle handheld breathing sway to the camera (`~0.015 m` translation, `~0.4°` drift) while the crofter continuously lives a small fireside moment (breathing torso lift, stirring a steaming kettle/mug, glancing toward dancing firelight, nodding—**zero lip-sync**) paired with soft ambient vocal hums and plain-English storybook bubbles.
  2. **Diegetic Margin Notifications:** Whenever an NPC or discovery adds songs, recipes, clues, or items, slide a brief (`~3.5–4.0 s`) non-blocking salt-stained vellum slip in the top-right corner with a soft charcoal/chime cue (`Book Updated`, `Recipe Added`, `Satchel Updated`)—zero RPG XP popups.
- **Rationale:** Achieves living fireside warmth per engineering hour, eliminates static cutout stiffness, and makes book/satchel updates unmistakable without cluttering the viewport.
- **Rejected Alternatives:**
  - *Static Cutout Dialogue Frames:* Feels flat and breaks the painterly pastoral mood.
  - *Voiced Branching RPG Dialogue Trees:* Severe scope trap prior to proving core traversal and mythic rites.

---

## ADR-014: Typed `.tres` Schemas, Versioned JSON Saves, M0–M3 Gates & Streaming-Ready `DomainCell`
- **Status:** Accepted
- **Context:** The codebase must scale cleanly from a single Loch Mór slice (~0.25–0.5 sq km in M0–M2) to a 10–15 sq km island with multiple myths in M3+ without premature streaming bloat in M0.
- **Decision:**
  1. **Schema Split (Kaizen Architecture):** Author all static game content as strictly typed Godot custom **`Resource` (`.tres`)** files (`SurfaceProfile`, `DifficultyConfig`, `FolioEntry`, `MotifDefinition`, `IngredientDefinition`, `HearthRecipe`, `MythEncounterConfig`) for clean git diffs, live Inspector tuning, and headless GUT tests. Persist mutable player state in **versioned JSON** (`schema_version`) under `user://`.
  2. **4 Playable Vertical-Slice Gates:** Enforce strict milestone isolation: **M0 (Greybox Hill)** → **M1 (Croft & Tarn Whitebox)** → **M2 (Illustrative Vertical Slice)** → **M3 (Open-Moor Scaling & Second-Myth Proof)**. Vitality/Evade baseline enters M0 locomotion verification; multi-tier saves and diminishing forgiveness enter M1 GUT verification; shader look-dev stays strictly out of M0.
  3. **Streaming-Ready Single-Cell Guardrails:** Build M0–M2 as a single authored slice using four zero-cost architectural guardrails: (a) self-contained `DomainCell` scenes (`<= 512×512 m`) owning local fog, reverb, and `ThresholdCairn`; (b) typed IDs + central `WorldState`/`EventBus` (no fragile cross-scene node paths); (c) abstract `SurfaceQueryProvider` interface (single tile in M0–M2, tile-grid in M3); (d) `domain_id` + `entity_id` keys in `SaveState`. Standard 32-bit floats remain sub-millimeter accurate across ~3.5×3.5 km (no double-precision engine build required).
- **Rationale:** Keeps M0 razor-focused while ensuring M3 expansion is purely additive rather than a structural rewrite.
- **Rejected Alternatives:**
  - *External JSON Tables for Authored Content:* Breaks Godot Inspector previews and asset reference validation.
  - *Full Multi-Tile Terrain Streaming in M0:* Classic premature optimization that delays playable feel sign-off.

---

## ADR-015: M2 Vertical-Slice Art, Lush Woodland, Organic-8 Meshy Sweep, Folio/Audio & Packaging Scope
- **Status:** Accepted
- **Context:** With M0 and M1 closed out and `M2.0b` (Look-Dev Gym Proof) calibrating `Terrain3D v1.1`, CC0 PBR height-blending, bent-normal foliage, `FresnelStarTarn`, and `AgX` lighting, M2 must lock four remaining scope and production-budget trade-offs spanning both the graphic overhaul (`M2.1`–`M2.2`) and feature polish (`M2.3`).
- **Decision:**
  1. **`M2.1` Lush Romantic Woodland (`~40–55` Caledonian Scots Pines) + Carved Sightline Channel:** Wrap a dense wind-bent Scots pine curtain along Loch Mór's western and southern valley rim and behind Old Mairi's croft, framing the eastern Star-Tarn through mossy copper-barked trunks while preserving an **unobstructed carved sightline channel** from Arrival Ridge (`X -130, Y +24, Z -90`) → Old Mairi's warm amber croft window (`145 m`) → Star-Tarn. Sculpt the Arrival Ridge crest slope so the warm croft window sits cleanly above the foreground lip from spawn (matching `docs/concepts/01_ridge_croft_mist.png`). Enforce two strict technical guardrails: (a) all 40–55 pines render via **`MultiMeshInstance3D`** (2–3 sculptural variants, broad painterly canopy tufts using `bent_normal_foliage` + `ALPHA_HASH`, distant fade/LOD) to hold `<= 2.5 ms` foliage GPU cost; (b) every walkable-zone pine enforces **`>= 2.8 m` clean lower trunk clearance** with trunk-only `CylinderShape3D` colliders so the two-stage sphere-cast OTS camera never clips canopies. Add `PINE_NEEDLE_DUFF` (`data/surfaces/pine_needle_duff.tres`, `96%` speed, breadcrumb-safe) and `2–3` pale-lichen fallen pine Mantle logs (`0.85–1.15 m`, `CLIMBABLE_LEDGE`).
  2. **`M2.2` Full Organic-8 Meshy Sweep + Modular Precision Architecture:** Use Meshy `image_to_3d` (with explicit credit-cost confirmation before each batch and `docs/concepts/*.png` as style anchors) for all **8 expressive organic silhouettes**: `wayfarer_cloak`, `old_mairi_crofter`, `kelpie_glamour`, `highland_sheep`, `rowan_tree_windbent`, `scots_pine_windbent`, `dry_stone_cairn`, and `hearth_pot_bellows_kit`. Author `hearth_pot_bellows_kit` as **separately articulated/clickable prop meshes** (iron pot + tripod, leather hand-bellows, tallow/bark/salt dish & coiled hemp) rather than one fused blob so Hearth-Craft bellows pumping, hover highlights, and honey-gold liquid simmer remain interactive. Swap `scots_pine_windbent` canopy tufts onto our bent-normal foliage shader in Godot so overcast backfaces never turn black. Keep `croft_stone_shell` (`HearthInteriorVolume`), `basalt_rim_slabs` (`+0.65 m` / `+1.0 m` Mantle / `+1.65 m`), `fallen_pine_mantle_log`, `white_boundary_stones`, and `bog_salt_crust` as **modular hand-authored + CC0 PBR meshes** to guarantee zero collider drift.
  3. **`M2.3` Full Vertical-Slice Folio Plates, Spatial Audio & M1.3 Polish:** Author bespoke charcoal/gouache Folio plates (`4` Loch Mór clues, *Kelpie of Loch Mór* bestiary plate, *Rowan-Ash Waxed Cord* herbalist plate, plus hand-drawn Calling/Unbinding stave headers and animated `DrawableTexture2D` Fireside Plan marginalia threads), verified legible at `1280×800`. Complete all `needed_m2` stems in `docs/AUDIO_MANIFEST.json` (`5` original cues + `2` Caledonian Grove cues `foley_step_pine_duff` / `amb_pine_canopy_hush`), upgrade the folk lever-harp (`inst_harp_cardinal_plucks` + `inst_harp_overtone_bloom`) to real acoustic `.wav` samples, and wire **3 live `SpatialReverbZone` profiles** (*Open Moor Wind* ↔ *Wood-Damped Caledonian Grove* ↔ *Warm Croft Hearth*). Fold in the two remaining M1.3 UI polish items (`clip_contents = true` on `_BookVellumSurface` and a `2–3` concurrent cap on `VellumNotificationStack`).
  4. **`M2.3` Lightweight Packaging & Steam Deck Smoke Gate:** Close the `Build & Deck Packaging` gap (`5%` → `75%+`) at M2.3 close-out by adding `export_presets.cfg` (macOS `arm64`/universal + Linux `x86_64` Steam Deck target) and `./scripts/smoke_export.sh` running a playable macOS export smoke check (gracefully reporting if local export templates are missing) plus a `1280×800` handheld layout/frame-time gate (`40–60 FPS`, Folio readability, Gamepad focus).
- **Rationale:** Gives Loch Mór genuine three-biome Romantic presence (Exposed Ridge → Lush Misty Caledonian Woodland & Warm Croft → Open Star-Tarn), concentrates Meshy credits on every high-visibility organic asset (including close-up Hearth-Craft props and the Recovery Cairn) without risking physics drift on architecture/basalt slabs, and exits M2 as a genuinely shareable, audio-visual vertical slice.
- **Rejected Alternatives:**
  - *Sparse Pine Accent (`8–12` pines):* Leaves the Caledonian Woodland pillar feeling decorative rather than immersive and delays pine-duff/fallen-log traversal feel until M3.
  - *Single Fused Hearth Kit `.glb`:* Breaks live bellows animation, ingredient clicking, and visible honey-gold simmer liquid in Hearth-Craft.
  - *Deferring Packaging to M3:* Leaves export template, resource-path, and `.pck` packing bugs hidden until multi-cell streaming complicates diagnosis.

---

## ADR-016: Anti-Cloning Woodland Variety, Chunked Shader Foliage Fade, Living Sheep AI, Poised Kelpie Pacing & `cycle_active_song`
- **Status:** Accepted
- **Context:** Live human playtesting of `M2.1` verified the full Loch Mór Romantic Realism environment and Kelpie loop (`111/111` GUT, `10/10` Layer 2) while surfacing four concrete craft gaps: visible Scots pine/rowan silhouette cloning, abrupt `visibility_range_end` foliage popping across giant valley patches, static white `BoxMesh` sheep blocks, and tight first-time Kelpie `GLAMOUR_BROKEN_OPENING` pacing paired with clumsy Full-Folio song switching mid-encounter.
- **Decision:**
  1. **Anti-Cloning Woodland Variety:** Decouple trunk orientation from wind lean—apply **full `0..TAU` (`360°`) yaw randomization** first, then compose a subtle **world-space WNW→ESE wind-tilt** (`0.03–0.11 rad`) + organic pitch/roll jitter (`±3.5°`), non-uniform girth vs. height scaling (`scale_xz 0.78–1.28`, `scale_y 0.82–1.24`), and per-instance `MultiMesh` bark/needle tint variation. Budget **2 distinct Meshy Scots pine silhouettes** in `M2.2b` (`scots_pine_windbent.glb` + `scots_pine_tall_crown.glb`, `15 cr` each on `meshy-t2.5`) and give the 3 Highland Rowans distinct `120°`-offset yaw bands, scale tiers, and berry offsets.
  2. **Spatial-Chunked + Shader-Faded Foliage (`Forward+` `<= 16.7 ms`):** Partition heather, sedge, reeds, and woodland bracken into **`24×24 m` world-space `MultiMeshInstance3D` grid cells** (dropping empty cells) rather than 6 valley-wide slabs. Inside `foliage_romantic.gdshader`, compute per-instance camera distance from `MODEL_MATRIX` origin (`fade_start_dist..fade_end_dist`: `42..68 m` heather, `52..82 m` reeds) to apply both a **gentle vertical scale-sink (`VERTEX.y` taper to `0.28`)** into the moor turf and **per-pixel `ALPHA *= dist_fade` before `ALPHA_HASH_SCALE`** (free TAA-smoothed stochastic dissolve with zero extra pass). Set each chunk's `visibility_range_end = fade_end_dist + 18.0` so coarse AABB culling only triggers *after* tufts are fully dissolved inside the Fog Curtain.
  3. **Living Pastoral Sheep (`SheepHerdController`):** Replace static sheep blocks with a lightweight grounded pastoral controller (`5–7` sheep) running offset Grazing / Watchful Look / Short Amble cycles, **soft personal-space avoidance steering (`2.6 m` radius)** with cooldown-gated bleats (never rigid brick wall collision), a **hard `X <= 42.8 m` White-Stone refusal clamp** with nervous east-facing posture while glamour holds, and peaceful eastward shore wandering once `RESOLVED_GLEN` fires.
  4. **Poised Kelpie Pacing & Conflict-Free `cycle_active_song` Verb:**
     - Retune `GLAMOUR_BROKEN_OPENING` & `LULL_APPROACH` for poised first-time reading and Tap/Hold strumming while keeping diminishing `forgiveness_tier` + Shockwave Backlash stakes intact: **`Story` `22.0 s` (`3.4 s` gap)**, **`Wayfarer` `16.5 s` (`2.6 s` gap)**, **`Mythic` `11.5 s` (`1.9 s` gap)**, and **`lull_approach_duration_sec = 10.5 s`**.
     - Add a dedicated, rebindable **`cycle_active_song`** action (`InputMap` `device = -1`, `R` on KB+M, **`D-Pad Right`** on Gamepad—keeping `D-Pad Left` free for M3 multi-tool swap and `D-Pad Up`/`Tab` purely Quick Bookmark). Usable both on the move and while braced (`Q`/`LB`), blocked during modal UI; cycles deterministically through unlocked `MOTIF` songs, plays a soft 2-note harp rustle cue on `Instrument`, and triggers a non-intrusive `3.2 s` Quick Bookmark leaf peek (staying open seamlessly if already braced).
- **Rationale:** Solves all four live playtest craft gaps cleanly inside `M2.2a` *before* spending Meshy credits in `M2.2b`, ensuring hero `.glb` swaps drop directly into living pastoral sheep, non-cloned woodlands, pop-free foliage, and poised musical pacing with zero rework.
- **Rejected Alternatives:**
  - *Godot `visibility_range_fade_mode = SELF` on Whole-Valley Patches:* Still pops 1,000+ tufts together at coarse AABB thresholds and lacks vertical scale-sink into turf.
  - *Reusing `Tab`/`D-Pad Up` to Cycle Songs While Braced:* Overloads Quick Bookmark visibility with song selection and blocks toggling the leaf cleanly.
  - *Full NavigationAgent3D NavMesh for 6 Sheep:* Unnecessary baking/pathfinding overhead for a small open pasture bounded by a simple `X <= 42.8 m` line.

---

## ADR-017: KB+M `Q → Hold RMB` Braced Instrument Hand-Off & Multi-Song Active Folio Deck (Up to 4 Songs)
- **Status:** Accepted
- **Context:** Real-hand KB+M playtesting showed that holding `Q` with the left ring finger while pressing `W/A/S/D` on the same hand is cramped (`A` sits directly beneath `Q`), and limiting "Active Song" to a single 1-of-1 selection in the Full Folio does not scale cleanly once players learn multiple songs across Loch Mór and M3 glens.
- **Decision:**
  1. **KB+M `Q → Hold RMB` Braced Hand-Off Latch (`InputRouter`):**
     - Preserve classic `Hold Q + WASD + LMB/Space` and Gamepad `LB + Left Stick + RT` unchanged, while adding a right-hand ergonomic hand-off for KB+M when `not WorldState.toggle_instrument`: pressing and holding **`RMB`** *while `Q` (`instrument_ready`) is actively held* sets `_instrument_rmb_latched = true` and **suppresses `listening_gaze`** for the duration of that `RMB` hold.
     - Releasing `Q` while `_instrument_rmb_latched == true` keeps `is_instrument_ready = true`, freeing the entire left hand for `WASD` note selection and `R` song cycling while the right hand anchors stance (`RMB`) and strums Tap/Hold notes (`LMB`).
     - Releasing `RMB` clears `_instrument_rmb_latched`; if `Q` is not held, `is_instrument_ready` exits cleanly via `_on_instrument_ready_exited()` (retaining full `RT`/`LMB` release-safety swallowing). Holding `RMB` *without* `Q` held remains normal Listening Gaze. Both `_instrument_key_held` and `_instrument_rmb_latched` clear unconditionally on Pause (`Esc`), Full Folio, and modal Parley/Craft.
  2. **Multi-Song Active Folio Deck (`pinned_song_ids`, Up to 4 Songs):**
     - Replace 1-of-1 Active Song exclusivity with a **toggleable Quick-Leaf Song Deck** (`WorldState.pinned_song_ids: Array[StringName]`, max **`4`** songs) persisted cleanly in `SaveCoordinator` JSON (with backward-compatible fallback for older v1 saves).
     - In the Full Folio Spread (`J`/`View`), each unlocked song acts as a **toggle** (adding/removing it from the up-to-4 Active Songs deck, showing a clean `N / 4` count; auto-pinning newly learned songs while `< 4` are pinned, keeping at least `1` song pinned when any song is unlocked, and focusing newly toggled-on songs immediately).
     - Tapping **`R`** (KB+M) or **`D-Pad Right`** (Gamepad) cycles `WorldState.active_song_id` strictly through `WorldState.pinned_song_ids` (the toggled Active Songs), advancing subtle **diegetic charcoal pip dots** (up to 4) in the bottom-left `QuickBookmarkView` header alongside a soft 2-note harp cue and `3.2 s` leaf peek (staying open seamlessly while braced). Fireside Plan linking honors any valid unbinding song present in `pinned_song_ids` (or currently focused).
- **Rationale:** Eliminates left-hand finger cramping on KB+M without colliding with Listening Gaze or Gamepad parity, and turns the bottom-left Quick Bookmark into a curated 4-song field repertoire that scales effortlessly from Loch Mór's 2 songs to M3's multi-glen island.
- **Rejected Alternatives:**
  - *Binding Braced Instrument Directly to `RMB` Alone:* Collides with Listening Gaze (`ADR-004` strict `LT`/`RMB` vs. `LB`/`Q` separation).
  - *Cycling All Unlocked Songs Unfiltered:* Works for 2 songs in Loch Mór but becomes unwieldy once players unlock 8–12 songs across M3+ glens.
  - *Showing All 4 Songs Simultaneously on the Quick Bookmark:* Violates the `<= 25%` viewport width and `1280×800` legibility floor (`ADR-009`).
