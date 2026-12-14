# Game Design & Mechanical Specification (`docs/SPEC.md`)

**Project:** *A Riddle in Mist*
**Version:** 1.0 (Phase 0 Baseline)
**References:** [VISION.md](VISION.md) · [DECISIONS.md](DECISIONS.md) · [TECH_DESIGN.md](TECH_DESIGN.md)

This specification translates the artistic pillars of [VISION.md](VISION.md) into deterministic mechanical contracts, state machines, physics parameters, input rules, and pass/fail milestone acceptance criteria. Every requirement traces to locked ADRs in [DECISIONS.md](DECISIONS.md).

---

## 1. Visual, Mood & Spatial Readability Contracts (`ADR-002`, `ADR-003`, `ADR-005`)

### 1.1 Hearth vs. Moor Value & Atmospheric Split
- **Illustrative Minimalism Mandate:** All environments, characters, and UI strictly reject photorealism, ray tracing, and noisy micro-detail in favor of broad readable silhouettes, low-frequency brushwork/watercolor shading, and deliberate 3-band value separation (dark grounded foreground, moody midground, mist-swallowed distance).
- **Fog Curtain Dual Role:** Layered volumetric fog and near-to-mid atmospheric haze establish haunting isolation while naturally culling distant geometry. Visibility is never globally cleared by player abilities.
- **Hearth Sanctuary Contrast:** Croft interiors and active campfires shift palette from cool desaturated overcast blues/slates to warm golden-hour amber portraiture light (`AreaLight3D` + baked `LightmapGI`), clearly visible cutting through moor fog from ridge approaches.
- **Loch Mór Tarn Illusion:** Under overcast skies, the dark tarn deterministically reflects a starfield via a custom Fresnel water shader—never SSR—serving as an unmistakable mythic anomaly.

### 1.2 Zero-HUD Environmental Readability (800p Floor)
With zero minimap, GPS trails, or glowing detective outlines, every navigational and hazard boundary must remain legible down to **`1280×800` (Steam Deck floor)** through three synchronized channels:
1. **Luminance Value Contrast:** Walkable dry basalt rims, pale lichen mantle seams, white-stone perimeter rings, and sheep-trodden bog paths maintain a **`>= +20–25%` luminance delta** against surrounding dark wet peat, sheer basalt, and deep tarn water.
2. **Motion & Spatial Audio Cues:** Wind-bent heather, directional tarn ripples, sheep refusal postures/bleats, hearth fire crackle, and acoustic reverb zones communicate landmarks and danger before silhouettes clear the mist.
3. **Mandatory Physical Warning Margin:** Every lethal bog or deep tarn edge is fronted by a **`1.5–2.0 m` transitional mire margin** emitting wet squelch foley, ankle sink, and suction drag before crossing into lethal depth—preventing invisible instant-death seams.

---

## 2. Unified Input Contract & Accessibility Baseline (`ADR-004`)

### 2.1 Core Input Principles
- **Gamepad-First with Full KB+M Parity from M0.**
- **Godot 4.7 Device Safety:** Never hardcode gamepad device IDs (`0`, etc.); bind via Godot `InputMap` actions reacting cleanly to hot-plugging and dynamic device IDs.
- **Full Rebinding (M0):** All gameplay actions below support full user rebinding in the True Pause menu from M0.
- **M0 Accessibility Toggles:** Ship `Invert Y-Axis`, `Toggle Sprint`, `Toggle Listening Gaze`, and `Toggle Instrument Ready` in M0.
- **Strict Separation:** `Listening Gaze` (`LT`/`RMB`) and `Instrument Ready` (`LB`/`Q`) never share a button; `Mouse Wheel` is reserved exclusively for KB+M 3-gear stride shifting; `Left Shift` is reserved strictly for KB+M Sprint hold; `Left Ctrl` is deliberately avoided on KB+M to prevent macOS shortcut conflicts and pinky strain.

### 2.2 Unified Default Control Matrix

| Verb | Gamepad Default | KB+M Default | Mechanical Contract & Safety Rules |
| :--- | :--- | :--- | :--- |
| **Move / Stride** | Left Stick (analog) | `WASD` + **Mouse Wheel** | Analog continuous stride on pad; `Mouse Wheel` exclusively shifts 3 stride gears on KB+M |
| **Sprint** | `RB` (hold; `L3` alt) | `Left Shift` (hold) | Optional `Toggle Sprint` in M0; builds Diegetic Exertion (zero stamina bar) |
| **Camera Look** | Right Stick | Mouse Delta | `Invert Y-Axis` in M0; live override always preserved in `Contest_Hazard` |
| **Mantle (`0.45–2.2 m`)** | `A` (Cross) | `Space` | Explicit press with `150 ms` input buffer; **never** auto-mantles on push-into-ledge |
| **Evade Step** | `B` (Circle) | `Left Alt` (`Option`) / `C` | Pure zero-delay tap; short crisp sidestep on firm ground, damped in mire |
| **Strike / Ward-Disrupt** | `X` (Square) | `F` | Single grounded contextual disruption verb for telegraphed windows; zero combo trees |
| **Interact / Parley / Confirm** | `Y` (Triangle) | `E` | Confirms 2-beat Listening Gaze settle, crofter parley, gathering, hearth seating |
| **Listening Gaze** | `LT` (hold) | `RMB` (hold) | Optional toggle in M0; `<= 35%` creep speed; directional acoustic focus |
| **Instrument Ready (Braced)** | `LB` (hold) | `Q` (hold) | Optional toggle in M0; **braces stance in place** for directional strumming |
| **Directional Note Select** | Left Stick (while `LB` active) | `WASD` or subtle mouse-dir (while `Q` active) | 4 cardinal directions in M0–M2 (`N, E, S, W`); expands cleanly to 8 with diagonals in M3+ |
| **Strum** | `RT` (while `LB` active) | `LMB` or `Space` (while `Q` active) | **Release Safety:** exiting Instrument Mode swallows held/trailing `RT`/`LMB` until released |
| **Guided Tool Application** | `RT` (outside Instrument Mode) | `LMB` (outside Instrument Mode) | Generous lock-on/proximity-guided use of active belt item; zero free-aim throwing |
| **Quick-Page Folio** | `D-Pad Up` | `Tab` | Camera-anchored post-fog leaf (`<= 25%` width); auto-tucks on hazard disturbance |
| **Full Folio Spread** | `View` (Back/Select) | `J` | Non-pausing full spread; clamps movement to Stroll |
| **True Pause / System Menu** | `Start` (Menu) | `Esc` | Pauses simulation; hosts Manual Save, Load, `DifficultyConfig`, Rebinding, Accessibility |

---

## 3. Tactile Traversal, Unified Surface Truth & Vitality (`ADR-007`, `ADR-011`)

### 3.1 Locomotion Envelope & 3-Gear Stride Cadence
- **Snappy Input Envelope:** Initial acceleration from rest and directional pivot response resolve within **`<= 120 ms`** on Dry Basalt so footing feels crisp and immediate.
- **Procedural Visual & Audio Weight:** Cloak sway, torso lean (into slope, crosswind, and turns), and footstep cadence are driven continuously from resolved ground velocity and active `SurfaceProfile` drag.
- **3-Gear Stride Table (Dry Basalt Baseline):**

| Gear | Gamepad Stick Deflection | KB+M Selection | Target Speed | Special Rules |
| :--- | :--- | :--- | :--- | :--- |
| **Gear 1: Stroll** | `0.08 – 0.35` | Scroll Down (default calm) | `1.5 m/s` | Cliff-lip brake active; lowest ambient foley |
| **Gear 2: Wayfarer Walk** | `0.35 – 0.80` | Scroll Mid (default travel) | `3.2 m/s` | Cliff-lip brake active; standard exploration pace |
| **Gear 3: Brisk Stride** | `0.80 – 1.00` | Scroll Up | `4.6 m/s` | No cliff-lip brake; elevated stride cadence |
| **Sprint (Hold/Toggle)** | Stick `> 0.5` + `RB` (`L3`) | `WASD` + `Left Shift` | `6.2 m/s` | Builds Diegetic Exertion; suppressed in deep mire |
| **Gaze Creep** | Any + `LT` | Any + `RMB` | `<= 1.1 m/s` (`<= 35%` Walk) | Forces quiet careful steps; cliff-lip brake active |

### 3.2 Unified Surface Physics (`SurfaceProfile` Contracts)
All surface visuals, locomotion modifiers, mantle checks, and footstep/splash audio read from one authoritative **`SurfaceQueryProvider`** (mesh-first static collider tags → terrain splatmap fallback → runtime dynamic `surge_water_height` override).

| `SurfaceID` | Speed Cap | Accel / Release Drag | Vertical / Slope Behavior | Audio / Visual Readability |
| :--- | :--- | :--- | :--- | :--- |
| `DRY_BASALT` | `100%` | High grip / crisp stop | Stable up to `40°`; dry mantle valid | Bright `+20–25%` rim value; crisp stone boot tap |
| `HEATHER_MOOR` | `95%` | Soft natural drag | Gentle cushion; wind-bent motion | Rustling brush foley |
| `SHEEP_TRAIL` | `98%` | Firm packed earth | Safe path across peat | Pale ochre trampled luminance ribbon |
| `WET_PEAT` | `60%` | Heavy release damping | `0.06 m` ankle sink; step-lift suction | Dark saturated mud; wet squelch foley |
| `LOOSE_SCREE` | `85%` | Reduced lateral grip | Downhill slip acceleration on slopes `> 22°`, **strictly counter-steerable** by angling across slope (never uncontrollable ice slide) | Rattling pebble cascade + dust |
| `MIRE_MARGIN` | `48%` | Strong suction drag | `0.14 m` sink; **`1.5–2.0 m` mandatory warning buffer** before lethal depth | Heavy slurping squelch + bubbling ripples |
| `SURGE_FLOODED` | `45%` | Directional surge push + drag | Dynamic runtime water override; **forces ledges visibly darker & non-mantleable** | Foaming wash + splash foley |
| `LETHAL_BOG_TARN` | `25%` | Pull-down drag | Triggers `UNPREPARED_LURE` pitch-hide drag / drowning hazard | Deep muffled submerge + mythic undertone |

### 3.3 Verticality, Mantle & Cliff-Lip Safety
- **Auto-Step:** Obstacles `<= 0.45 m` resolve seamlessly with foot IK / step-up smoothing.
- **Explicit Buffered Mantle (`0.45 m – 2.2 m`):** Requires pressing Mantle (`A`/`Space`, `150 ms` input buffer) facing a ledge tagged `climbable_ledge` with verified capsule headroom clearance and `!is_submerged`. Unclimbable or wet/submerged ledges reject mantle with a subtle boot-scrape + grit cue. Multi-tier basalt climbs are built from stepped `1.5–2.0 m` pale-lichen shelves—no free-form cliff scaling.
- **Cliff-Lip Brake:** Active in Stroll, Wayfarer Walk, and Gaze Creep. Forward floor probes detect drops `> 1.5 m` and apply a gentle decelerating lip-stop (`0.35 s` hold threshold) so dense fog never causes accidental walk-off falls; Brisk Stride, Sprint, Evade Step, or sustained push overrides the brake intentionally.

### 3.4 Diegetic Exertion & `Chilled/Soaked` State
- **Zero Stamina HUD:** Sustained sprinting or wading through `WET_PEAT` / `MIRE_MARGIN` / headwinds fills an internal `exertion` value (`0.0 -> 1.0`), expressed purely through heavier breathing foley, subtle shoulder hunch, and gentle top-speed taper (`-15%` above `0.75`). Recovers smoothly (`0.25/s`) on dry ground when walking or still.
- **`Chilled/Soaked` Aftermath:** Applied automatically on Threshold Recovery (drowning/bog wake-up) or prolonged deep-water exposure. Multiplies exertion onset by `1.4×`, adds subtle shoulder-shiver animation, and applies a gentle low-pass muffle to outer ambient audio. Automatically cleared upon seating at any warm hearth or lighting a flint-spark.

### 3.5 Compact Vitality Pool & Light Physical Defenses
- **Compact Diegetic Vitality:** Player has a small tangible vitality pool (`3–4` hits depending on `DifficultyConfig`, default `3` on `Wayfarer`). Damage is communicated diegetically via staggering posture, darkened misty peripheral pulse, heartbeat/breath audio shift, and torn/mud-streaked cloak state—zero floating HP numbers. Depleting vitality triggers **Threshold Recovery**. Restores automatically to full upon leaving active danger / resting at a hearth.
- **Evade Step (`B` / `Left Alt` or `C`):** Crisp `2.2 m` directional sidestep (`0.32 s` duration, `0.18 s` brief evasion window against telegraphed surge/lunge strikes, `0.45 s` recovery cooldown). Distance scales down by `45%` inside `WET_PEAT` / `MIRE_MARGIN`, rewarding dry basalt positioning.
- **Strike / Ward-Disrupt (`X` / `F`):** A single grounded, contextual physical shove/staff-ward sweep (`0.45 s` arc, zero combo chains) that disrupts telegraphed lesser encroachments or pushes back encroaching bog-tendrils to buy breathing room on a dry ledge. Never acts as an HP-bar melee damage spam tool.

---

## 4. 3-State Elastic OTS Camera & 2-Beat Listening Gaze (`ADR-008`)

### 4.1 Single Spring-Damped Priority Rig
One active `Camera3D` driven by a critically damped spring `CameraController` (`0.35–0.60 s` blend times) resolves the highest active state in strict priority order:
1. **`Contest_Hazard`:** Active mythic hazard phase (`SURGE_WAVE`, `LULL_APPROACH`, `GLAMOUR_BROKEN_OPENING`). Pulls camera back **`~20%`** from Wayfarer OTS, widens horizontal spatial awareness, and applies a **soft focus-tether** toward the myth while keeping Right Stick / Mouse override live at all times.
2. **`Contest_Parley`:** Intimate painterly two-shot framing crofter hearthside vignettes or calm mythic parley beats.
3. **`Listening_Gaze`:** Hold/toggle near-FP/tight OTS focus (`FOV 70° -> 48°`, slight shoulder tuck).
4. **`Hearth_Interior`:** Automatically engaged inside stone crofts; tighter arm length (`~1.6 m`) and warm framing avoiding interior wall whip.
5. **`Ridge_Vista`:** Triggered via smoothed forward/downward horizon probes (`0.4 s` enter delay, `1.2 s` minimum hold hysteresis) *or* authored `VistaVolume` areas. Lowers camera pitch/height smoothly so sky and cliffs occupy **`65–70%`** of the viewport **without ever hijacking player horizontal yaw**.
6. **`Wayfarer_OTS` (Default):** Medium-close over-the-shoulder framing preserving cloak weight and foreground terrain contrast.

### 4.2 Camera Collision & Mesh Dither
- Sphere-cast spring arm (`radius 0.22 m`) pulls in instantaneously on rock/wall occlusion and eases back out slowly (`0.45 s`) to prevent pumping.
- Whenever arm compression pulls the camera closer than **`0.65 m`** from the player's torso (inside crofts or narrow basalt clefts), the character mesh smoothly **dither-fades** out so geometry never clips the lens.

### 4.3 The Listening Gaze: 2-Beat Settle & Acoustic Cone
- **Movement & Fog Contract:** Clamps locomotion to Gaze Creep (`<= 35%` speed). Adjusts near-fog start out **`+4–6 m`** only for immediate foreground detail—**far-fog occlusion stays strictly intact** (never acts as mist-clearing binoculars).
- **Directional Acoustic Cone:** Ducks omni ambient wind/footsteps by **`-6 to -9 dB`** while boosting spatialized 3D audio sources within a **`~25°`** forward cone.
- **2-Beat Intentional Clue Settle:**
  - **Beat 1 (`~0.4 s` dwell):** Framing a valid `ClueAnchor` within the gaze cone triggers a subtle acoustic hush + gentle focal settle confirming something worth noticing.
  - **Beat 2 (`~1.2 s` continuous dwell OR tapping Confirm `Y`/`E` after Beat 1):** Plays a soft charcoal-on-parchment scratch + tonal cue and records the illustrated entry into the Wayfarer's Folio. Zero glowing outlines, zero UI reticles, zero "press E on every rock" spam.

---

## 5. Wayfarer's Folio, Braced Directional Strum & Hearth-Craft (`ADR-004`, `ADR-009`, `ADR-010`)

### 5.1 Wayfarer's Folio Tone & Two-Tier Rig
- **Impressionistic Field Grimoire:** Every entry reads as an illustrated herbalist craft book, folk bestiary, and charcoal memory notebook written in evocative first-person/folk observations with hand-drawn directional charcoal strokes. **Strictly zero clinical stats, DPS/seconds numbers, HUD jargon, or console button icons.**
- **Tier 1 — Post-Fog Quick-Page Leaf (`D-Pad Up` / `Tab`):** Camera-anchored parchment leaf occupying **`<= 25%` lower-left viewport width**, rendered above world fog via `SubViewport` + `DrawableTexture2D`, softly tinted by ambient/hearth light, and verified legible at **`1280×800`**. Movement and audio stay 100% live; automatically tucks smoothly away if a hazard surge or damage strike interrupts the player.
- **Tier 2 — Non-Pausing Full Spread (`View` / `J`):** Clamps player to Stroll while world audio continues, exposing charcoal landscape sketches, bestiary notes, lyrical verses, recipes, and Hearth pinning. (System settings, manual saves, and difficulty live in True Pause `Start`/`Esc`.)
- **Fast 3-Slot Hearth Rite Ribbon & Field Bookmarking:** At any warm hearth, players can swiftly pin 3 entries onto their Quick-Page ribbon—**(1) Myth Observation**, **(2) Hearth-Craft Preparation**, **(3) Directional Motif**—in seconds with zero menu friction. Matching authentic lore/clue/verse links rewards the player with rich hand-drawn marginalia lines (`DrawableTexture2D`), character storytelling notes, and clear preparation insight (zero punitive "wrong answer" quiz lockouts). Out in the field, players can also tap-bookmark any single Folio page onto their Quick-Page.

### 5.2 Braced Directional Strum & Story-First Acoustic Matching
- **Braced Ritual Stance:** Holding/toggling `Instrument Ready` (`LB`/`Q`) **braces the player's stance firmly in place** (halting locomotion until released). Traversal earns safe footing; performance is a poised act.
- **Directional Note Mapping:**
  - **M0–M2 (4 Cardinal Directions):** `North (Up)`, `East (Right)`, `South (Down)`, `West (Left)` selected via Left Stick or `WASD` (or optional subtle mouse-direction arc) and played on `RT` / `LMB` / `Space`. Hand-drawn directional charcoal strokes in the Folio mirror these exact directions with zero button prompts.
  - **M3+ Expansion:** Seamlessly adds the 4 intercardinal diagonals (`NE, SE, SW, NW`) for an 8-note folk scale without altering controls.
- **Release Safety:** Exiting Instrument Mode consumes any still-held `RT`/`LMB` state until physical release so strumming never misfires Guided Tool Application.
- **Story-First Ring-Buffer Matcher:** Tracks the last `8` directional strums and timestamps. A motif matches when the trailing sequence matches the target directional order with consecutive inter-note gaps inside a generous natural human phrasing window (`min 0.12 s`, `max 2.2 s` on `Wayfarer`, scaled by `DifficultyConfig`). **Zero metronome grids, zero note highways, zero scoring/penalties.**
- **Immediate World Payoff:** Inside an Acoustic Resonance Zone, each consecutive matching direction swells 3D spatial harmonic overtones, ripples tarn water, shifts mist light, and provokes myth reactions; a wrong direction softly damps the string resonance and allows immediate re-phrasing with zero cooldown lockout.

### 5.3 Exploration-Led Narrative Hearth-Craft (~10% Lighter Complexity)
- **Design Focus:** Hearth-Craft centers on **exploring the island to harvest regional ingredients** (e.g., highland rowan bark, shoreline bog-salt, croft mutton tallow, braided hemp cord) and patiently uniting them beside a warm hearth into either a **tangible travel boost** (e.g., warming peat-oil salve reducing wet/chill drag) or a **required mythic material** (*Rowan-Ash Bridle Wax*).
- **Forgiving Tactile Beats + Folklore:** Each recipe uses 3–4 compact, forgiving physical gestures (circular mortar grind, pinch/measure, amber-ember warm-melt judged by sound/glow, cord bind-coat) with **no fiddly boil timers, no ruined/burned batches, and no fragile fluid/grain physics**. Short poetic folklore lines and crofter commentary weave directly into each patient step.
- **Anti-Tedium Guarantees:**
  - Completing a recipe once by hand unlocks an optional 3-second hold **Swift Craft** shortcut for repeat batches.
  - Seating at any warm hearth automatically clears `Chilled/Soaked` and restores full vitality.

### 5.4 Guided, Recoverable Tool Application
- **Single Active Belt Preparation:** One prepared Hearth-Craft tool sits ready on the player's belt (pinned at the hearth; swappable via Quick-Page in M3 when multiple tools exist).
- **Zero Twitch Aim Barriers:** Pressing `RT`/`LMB` outside Instrument Mode triggers **generous lock-on / proximity-guided application** once traversal places the player within valid myth range (`<= 6.5 m` in `LULL_APPROACH`).
- **Full Recoverability:** Triggering out of window or being interrupted plays a harmless recoil/coil-back animation and **never wastes the item**. Consumable charges (like *Rowan-Ash Bridle Wax*) spend **only** upon landing a valid myth interaction—and refund automatically on Threshold Recovery.

---

## 6. Loch Mór Vertical Slice State Machine & Hybrid Recovery (`ADR-011`, `ADR-012`, `ADR-013`)

### 6.1 Environmental Truth & Croft Parley Loop
1. **Environmental Clues (Loch Mór Glen):**
   - Sheep herd refuses to cross a pale **white-stone perimeter** (`ClueAnchor`: *The White-Stone Margin*).
   - Dark glacial tarn reflects **impossible stars under an overcast sky** (`ClueAnchor`: *The Star-Swallowed Water*).
   - **Backwards hoofprints** decal trail leads off the dry basalt rim straight into the dark water (`ClueAnchor`: *The Inverted Tracks*).
2. **Unprepared Failure Teaching Loop:** Wading past the `1.5–2.0 m` mire margin off the dry basalt rim without resolving the rite triggers `UNPREPARED_LURE` (pitch-hide drag pulling the player under) → **Threshold Recovery** wakes the player chilled/soaked at the Last Dry Cairn with an auto-sketched charcoal failure clue (*"Its hide grips like warm pitch; dry basalt holds its tether"*).
3. **Croft Hearth & Minimalistic Parley:** Inside the warm croft (`Hearth_Interior` + `Contest_Parley`), the crofter communicates via minimal stylized posture/head-nods/vocal hums (**zero lip-sync**) and compact storybook text bubbles, offering the **4-note Calling & Unbinding Lullaby fragments** and the folklore recipe for ***Rowan-Ash Bridle Wax***.

### 6.2 Loch Mór Encounter State Machine

```mermaid
stateDiagram-v2
    [*] --> DORMANT_INVESTIGATION
    DORMANT_INVESTIGATION --> UNPREPARED_LURE: "Enter lethal tarn beyond 1.5-2.0m mire margin"
    UNPREPARED_LURE --> THRESHOLD_RECOVERY: "Pitch-hide drag / Vitality hits 0"
    THRESHOLD_RECOVERY --> DORMANT_INVESTIGATION: "Wake at Last Dry Cairn (<30s, Chilled/Soaked, Clue Kept, Items Refunded)"

    DORMANT_INVESTIGATION --> CALLING_RITE: "Brace on dry basalt rim & strum 4-note Calling Cadence"
    CALLING_RITE --> SURGE_WAVE: "Kelpie surfaces; dynamic water surge rises"

    SURGE_WAVE --> LULL_APPROACH: "Surge wave crests & recedes; Kelpie nears dry rim"
    SURGE_WAVE --> THRESHOLD_RECOVERY: "Dragged into deep bog / Vitality hits 0"
    SURGE_WAVE --> DORMANT_INVESTIGATION: "Graceful retreat past white-stone perimeter"

    LULL_APPROACH --> GLAMOUR_BROKEN_OPENING: "Guided Rowan-Ash Cord applied in range"
    LULL_APPROACH --> SURGE_WAVE: "Approach expires / Ward-Disrupt creates reset space"
    LULL_APPROACH --> THRESHOLD_RECOVERY: "Vitality hits 0"
    LULL_APPROACH --> DORMANT_INVESTIGATION: "Graceful retreat past white-stone perimeter"

    GLAMOUR_BROKEN_OPENING --> RESOLVED_GLEN: "Brace on dry basalt & strum 4-note Unbinding Motif"
    GLAMOUR_BROKEN_OPENING --> SURGE_WAVE: "Opening expires (glamour stays broken; forgiveness_tier--)"
    GLAMOUR_BROKEN_OPENING --> THRESHOLD_RECOVERY: "Vitality hits 0"

    RESOLVED_GLEN --> [*]
```

### 6.3 Diminishing Forgiveness & `DifficultyConfig` Presets
- **Diminishing `forgiveness_tier`:** Each encounter begins at `forgiveness_tier = 3` (full element of surprise & fresh ward potency). If the player misses a `GLAMOUR_BROKEN_OPENING` window or triggers a phase reset, glamour remains broken (the waxed cord is never wasted), `forgiveness_tier` decrements by `1` (down to `0`), and the next calm opening narrows slightly (`100% -> 85% -> 72% -> 60%` of preset base duration) while surge cadence tightens gently—escalating mythic tension organically across 2–3 retries rather than repeating flatly forever. Retreating past the perimeter or completing Threshold Recovery resets `forgiveness_tier` cleanly for the next attempt.
- **`DifficultyConfig` Presets (Data-Driven `.tres`):**

| Parameter | `Story` | `Wayfarer` *(Default)* | `Mythic` |
| :--- | :--- | :--- | :--- |
| Player Vitality Hits | `4` | `3` | `3` |
| Incoming Strike Damage Multiplier | `0.5×` | `1.0×` | `1.5×` |
| Base `GLAMOUR_BROKEN_OPENING` Duration | `14.0 s` | `10.5 s` | `7.5 s` |
| Max Inter-Note Strum Gap | `2.8 s` | `2.2 s` | `1.6 s` |
| Diminishing `forgiveness_tier` Floor | `75%` | `60%` | `50%` |
| Surge Water Rise Speed Multiplier | `0.8×` | `1.0×` | `1.2×` |

- **Permanent Resolution (`RESOLVED_GLEN`):** Unbinding permanently clears Loch Mór's dark star-glamour (tarn now reflects true mist/sky), calms the surge permanently, lets sheep graze near the water, leaves a commemorative verse in the Folio, and triggers a Tier 2 Auto-Milestone Save.

### 6.4 Hybrid 4-Tier Save System & 3-Scope Transactional Threshold Recovery
1. **In-Encounter Defeat (`ThresholdSnapshot`):**
   - Each myth domain defines an authored, guaranteed-dry `ThresholdCairn` anchor.
   - Recovery runs in-place in **`6–10 s`** (strictly **`< 30 s`** ceiling): dark-water fade → muffled breath/gasp → wake dry-margin shivering with `Chilled/Soaked` active + charcoal-scratch cue for newly logged failure clue.
   - **3-Scope Atomic Partition:**
     - `PlayerKnowledge` (Folio entries, charcoal failure sketches, discovered recipes, Swift Craft mastery): **Monotonic — never rolled back.**
     - `DomainEncounterState` (Kelpie FSM phase, dynamic `surge_water_height`, glamour flags, `forgiveness_tier`, sheep panic): **Atomically reset to `DORMANT_INVESTIGATION`.**
     - `RiteInventoryDelta` (consumables marked `spent_in_domain == current_domain_id`): **Atomically refunded to player satchel.**
2. **4-Tier Persistent Save System:**
   - **Tier 1 — Manual Saves:** Player-initiated anytime from True Pause (`Start`/`Esc`) outside active death/transition locks.
   - **Tier 2 — Auto-Chapter / Milestone Saves:** Written automatically upon major beats (first croft hearth arrival, recipe mastered, myth resolved).
   - **Tier 3 — Rolling Ring of 3 Dynamic Breadcrumb Saves:** Auto-rotates (`breadcrumb_0 -> breadcrumb_1 -> breadcrumb_2`) every `90–120 s` *strictly* when `is_on_floor() == true`, `surface_id in {DRY_BASALT, HEATHER_MOOR, SHEEP_TRAIL}`, `slope_deg <= 15°`, `!is_in_active_hazard`, and `!is_submerged`.
   - **Tier 4 — Active Threshold Snapshot:** Persists active cairn boundary and monotonic Folio knowledge safely across sessions.

---

## 7. Playable Vertical-Slice Acceptance Gates (M0 → M3) (`ADR-006`, `ADR-014`)

Per [AGENTS.md](AGENTS.md) Rule 5, engineering plans target **one milestone gate at a time**.

| Milestone | Scope Summary | Mandatory Pass/Fail Acceptance Criteria |
| :--- | :--- | :--- |
| **M0: Greybox Hill** *(Feel, Camera & Harness Proof)* | Metric greybox hill (dry basalt rim, wet peat, `> 22°` scree, stepped pale-lichen ledges, mock croft shell); zero shader look-dev | 1. Locomotion `<= 120 ms` start/pivot on `DRY_BASALT`; counter-steerable scree `> 22°`; `1.5–2.0 m` mire margin slows/squelches before lethal border.<br>2. Auto-step `<= 0.45 m`, explicit buffered Mantle `0.45–2.2 m` (zero auto-mantle hijacks), cliff-lip brake active in Stroll/Walk.<br>3. Full Gamepad + KB+M parity (Mouse Wheel 3-gear stride, `RB`/`Left Shift` Sprint, `B`/`Left Alt`+`C` Evade Step, `X`/`F` Ward-Disrupt, M0 accessibility toggles & rebinding).<br>4. Compact Vitality (`3–4` hits) + `Chilled/Soaked` exertion hooks functional.<br>5. Single spring `CameraController` hits `65–70%` sky/cliff ridge framing without yaw hijack; `< 0.65 m` character dither fade; 2-beat Listening Gaze prototype logs mock clue.<br>6. **GUT 9.7.x** Layer 1 suite passes after `--import` with zero `SCRIPT ERROR`; Layer 2 windowed `--fixed-fps 60` replay exports telemetry + PNGs. |
| **M1: Croft & Tarn Whitebox** *(Full Loch Mór Systems Loop)* | Complete whitebox Loch Mór geography, Folio, Braced Directional Strum, Hearth-Craft, crofter parley, Kelpie FSM & Hybrid Save | 1. All 3 Loch Mór environmental clues discoverable via 2-beat Listening Gaze; Quick-Page (`<= 25%` width, post-fog) & Full Spread functional with 3-slot Hearth pinning.<br>2. Braced Directional Strum (`LB`/`Q` + 4 cardinal directions + `RT`/`LMB`/`Space` with release-safety consumption) matches Calling & Unbinding motifs with clean `.wav` spatial stems.<br>3. Exploration ingredients + forgiving *Rowan-Ash Bridle Wax* Hearth-Craft (+ post-mastery Swift Craft) + guided recoverable belt application playable start-to-finish.<br>4. Full Kelpie FSM + `DifficultyConfig` + diminishing `forgiveness_tier` + 3-scope `< 30 s` Threshold Recovery + 4-tier save ring verified in GUT 9.7.x and playable end-to-end. |
| **M2: Illustrative Vertical Slice** *(Mood, Art & Perf Lock)* | Locked `.glb` painterly assets, Fog Curtain, `AreaLight3D` + `LightmapGI`, Fresnel star-tarn, illustrated Folio, spatial reverb mix | 1. Every imported `.glb` passes contract (`1 m`, Y-up, `-Z` forward, feet pivot, primitive/convex hull, low-frequency painterly look).<br>2. Deterministic Fresnel starfield tarn verified at all camera angles under overcast sky.<br>3. Illustrated herbalist/bestiary Folio (`DrawableTexture2D`) verified legible at `1280×800` via Layer 2 captures.<br>4. Layer 2 confirms `>= 20–25%` foreground silhouette value readability through Fog Curtain and Hearth-vs-Moor luminance contrast.<br>5. Sustained **`<= 16.7 ms/frame` @ 1080p** on Apple Silicon integrated GPU and `40–60 FPS` @ `1280×800` handheld budget. |
| **M3: Open-Moor Scaling** *(Multi-Myth & Island Proof)* | Background `DomainCell` streaming behind Fog Curtain, 8-dir instrument scale, multi-tool belt swap, 2nd myth | 1. Seamless `DomainCell` & `TerrainTile` streaming across `>= 4` cells with zero frame hitch > 4 ms.<br>2. 8-direction instrument expansion and Quick-Page multi-tool swap pass GUT tests.<br>3. A 2nd myth encounter and 2nd Hearth-Craft recipe drop in purely via `.tres` `Resource` schemas with zero core engine hacks. |
