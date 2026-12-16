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
- **Caledonian Woodland Pillar (M2 Grove → M3 Old-Growth):** Native twisted Scots pine, silver birch, and rowan shelter in leeward hollows (starting with Loch Mór's SW Rowan/Pine Grove in M2 and expanding to full deep old-growth pinewood `DomainCell` glens in M3+). Walkable pines keep clean trunks (`>= 2.8 m` branch clearance for OTS camera hygiene), use broad painterly canopy tufts (avoiding needle-by-needle overdraw), shift local acoustics to wood-damped canopy hush, and introduce climbable pale-lichen fallen trunks (`0.45–2.2 m` explicit Mantle) alongside cushioned pine-needle duff footing.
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
| **Instrument Ready (Braced)** | `LB` (hold) | `Q` (hold) · optional **`Q → Hold RMB`** hand-off | Optional toggle in M0; **braces stance in place**. On KB+M, clicking & holding `RMB` while `Q` is held latches braced stance (suppressing Gaze) so you can release `Q` and use `WASD` + `LMB` freely until `RMB` release (`ADR-017`) |
| **Directional Note Select** | Left Stick (while `LB` active) | `WASD` or subtle mouse-dir (while braced) | 4 cardinal directions in M0–M2 (`N, E, S, W`); expands cleanly to 8 with diagonals in M3+ |
| **Strum** | `RT` (while `LB` active) | `LMB` or `Space` (while braced) | **Release Safety:** exiting Instrument Mode (releasing `Q`/`LB` or `RMB` latch) swallows held/trailing `RT`/`LMB` until released |
| **Cycle Active Song** | `D-Pad Right` | `R` | Cycles through up to **4 toggled Active Songs** pinned to the Quick Bookmark leaf (works moving or braced); soft 2-note harp cue + `3.2 s` leaf peek + charcoal slot pips (`ADR-016`, `ADR-017`) |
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

### 5.1 Wayfarer's Folio Tone & Two-Tier Rig *(Approved via `docs/mockups/folio_800p.html` v3)*
- **Plain-English Field Journal Tone:** Every entry reads as a warm, immediately clear human field notebook (ELI12 clarity) with hand-drawn charcoal sketches and **4-Point Compass Diamonds + Ink Rhythm Tails**. **Strictly zero clinical stats, zero console button icons, and zero leaked internal dev jargon.**
- **Tier 1 — Ultra-Minimal Post-Fog Quick Bookmark (`D-Pad Up` / `Tab`):** Camera-anchored lower-left damp salt-stained vellum leaf occupying **`<= 25%` viewport width** (`~22.3%` target), rendered above world fog via `SubViewport` + `DrawableTexture2D`, warming amber near hearths and cooling slate in mist, verified legible at **`1280×800`**. Shows strictly the **Active Song** (4-Point Compass Diamonds + Tap/Hold tails), one crisp 5–8 word **Bookmarked Note**, and a tiny wax seal when a tool is carried on the belt. Auto-tucks cleanly on hazard disturbance; world stays 100% live.
- **Tier 2 — Non-Pausing Full Spread (`View` / `J`):** Clamps player to Stroll while world audio continues, exposing charcoal sketches, observations, belt tools, songs, and the **Fireside Plan**. (System settings, manual saves, and difficulty live in True Pause `Start`/`Esc`.)
- **Three Distinct Verbs & Fireside Plan:** Players use three unambiguous verbs—**`Bookmark Note`** (Observation), **`Carry on Belt`** (Crafted Tool), and **toggling up to `4` `Active Songs`** onto the bottom-left Quick Bookmark deck (`ADR-017`, cycled anytime via `R` / `D-Pad Right` with subtle charcoal slot pips in the leaf header). By any warm fireplace, choosing a matching Clue + Belt Tool + Active Song links them into the **Fireside Plan** with animated charcoal marginalia threads (`DrawableTexture2D`) and a plain-English connected plan note (zero punitive "wrong answer" lockouts). Out in the mist, players can still change their Bookmarked Note or cycle/toggle Active Songs anytime.

### 5.2 Braced Directional Strum & Tap/Hold Acoustic Matching
- **Braced Ritual Stance:** Holding/toggling `Instrument Ready` (`LB`/`Q`) **braces the player's stance firmly in place** (halting locomotion until released). Traversal earns safe footing; performance is a poised act.
- **Directional Note Mapping + Tap/Hold Rhythm:**
  - **M0–M2 (4 Cardinal Directions):** `North (Up)`, `East (Right)`, `South (Down)`, `West (Left)` selected via Left Stick or `WASD` and played on `RT` / `LMB` / `Space`.
  - **Tap vs. Hold / Let Ring:** On the same Strum input, a **Quick Tap** (`< 0.36 s`) plays a crisp plucked note (`•` dot under the Compass Diamond), while a **Hold / Let Ring** (`>= 0.36 s`) sustains a warm echoing harmonic (`•〰` ink tail under the Compass Diamond).
  - **M3+ Expansion:** Seamlessly adds the 4 intercardinal diagonals (`NE, SE, SW, NW`) as 8-point Compass Diamonds without altering controls.
- **Release Safety:** Exiting Instrument Mode consumes any still-held `RT`/`LMB` state until physical release so strumming never misfires Guided Tool Application.
- **Story-First Ring-Buffer Matcher:** Tracks the last `8` directional + tap/hold strums and timestamps. A song matches when the trailing sequence matches both directional order and tap/hold phrasing with consecutive inter-note gaps inside a generous natural human phrasing window (`min 0.12 s`, `max 2.2 s` on `Wayfarer`, scaled by `DifficultyConfig`). **Zero metronome grids, zero note highways, zero scoring/penalties.**
- **Immediate World Payoff:** Inside an Acoustic Resonance Zone, each consecutive matching note swells 3D spatial harmonic overtones, ripples tarn water, shifts mist light, and provokes myth reactions; a wrong direction or tap/hold mismatch softly damps string resonance and allows immediate re-phrasing with zero cooldown lockout.

### 5.3 High-Stakes Diegetic Hearth-Craft *(Approved via `docs/mockups/hearth_craft.html` v2)*
- **Presentation (Open Guidebook + Live 3D Hearth):** Sitting at a hearth opens the player's **charcoal Wayfarer's Folio guidebook** along the left third of the viewport while the main two-thirds remains a live, animated 3D view of the stone hearth, iron pot, glowing peat embers, wooden shelf ingredients, and leather hand-bellows (**zero floating UI progress bars**).
- **Reusable Skill & Consequence (Order + Ember Heat):** Rather than empty gesture busywork, every hearth recipe (travel boosts and mythic tools like *Rowan-Ash Waxed Cord*) tests two reusable physical skills:
  1. **Exact Guidebook Order:** Selecting real 3D ingredients off the hearth shelf in the exact sequence recorded in the Folio (e.g., `1. Mutton Tallow` → `2. Heat to golden honey shimmer, add Rowan Bark` → `3. Bog-Salt` → `4. Dip Braided Hemp Cord while golden`).
  2. **Diegetic Ember-Heat Control:** Pumping the hand-bellows to hold the iron pot inside its **golden honey shimmer sweet spot** (`52..84`), read purely through liquid color, steady white steam vs. dark scorch smoke, ember glow, and bellows/simmer audio pitch.
- **Real Consequence Without Soft-Locks:** Adding an ingredient out of order, dropping into cold unmelted wax, or overheating (`>= 92`) **ruins the batch and consumes the spent common forageable ingredients** (while keeping unique quest gear recoverable so the player can never permanently soft-lock).
- **Mastery & Comfort Guarantees:**
  - Mastering a recipe once by hand unlocks an optional 3-second hold **Swift Craft** shortcut for repeat batches.
  - Seating at any warm hearth automatically clears `Chilled/Soaked` and restores full vitality.
  - Completing a craft or learning songs/recipes from a crofter triggers a brief, non-blocking **torn-vellum margin notification** top-right (`Book Updated`, `Recipe Added`, `Belt Tool Crafted`).

### 5.4 Guided, Recoverable Tool Application
- **Single Active Belt Preparation:** One prepared Hearth-Craft tool sits ready on the player's belt (pinned at the hearth; swappable via Quick-Page in M3 when multiple tools exist).
- **Zero Twitch Aim Barriers:** Pressing `RT`/`LMB` outside Instrument Mode triggers **generous lock-on / proximity-guided application** once traversal places the player within valid myth range (`<= 6.5 m` in `LULL_APPROACH`).
- **Full Recoverability:** Triggering out of window or being interrupted plays a harmless recoil/coil-back animation and **never wastes the item**. Consumable charges (like *Rowan-Ash Bridle Wax*) spend **only** upon landing a valid myth interaction—and refund automatically on Threshold Recovery.

---

## 6. Loch Mór Vertical Slice State Machine & Hybrid Recovery (`ADR-011`, `ADR-012`, `ADR-013`)

### 6.1 Environmental Truth & Living Croft Parley Loop
1. **Environmental Clues (Loch Mór Glen — Plain-English ELI12):**
   - Sheep herd refuses to cross a pale **white-stone perimeter** (`ClueAnchor`: *The Sheep Won't Cross* — `"Stay behind the white stones."`).
   - Dark glacial tarn reflects **impossible stars under an overcast sky** (`ClueAnchor`: *Stars in the Dark Water* — `"The dark pond reflects impossible stars."`).
   - **Backwards hoofprints** decal trail leads off the dry basalt rim straight into the dark water (`ClueAnchor`: *Backwards Hoofprints* — `"Horse tracks point the wrong way."`).
2. **Unprepared Failure Teaching Loop:** Wading past the `1.5–2.0 m` mire margin off the dry basalt rim without resolving the rite triggers `UNPREPARED_LURE` (pitch-hide drag pulling the player under) → **Threshold Recovery** wakes the player chilled/soaked at the dry stone cairn with an auto-sketched charcoal failure clue (*Pulled Under*: `"Stay on dry rock—don't step in the mud."`).
3. **Living Croft Hearth Parley:** Inside the warm croft (`Hearth_Interior` + `Contest_Parley` with subtle breathing camera sway), Old Mairi lives her fireside moment (stirring her steaming mug, breathing, firelight glances, nods, soft vocal hums — **zero lip-sync**) with compact plain-English dialogue bubbles and top-right torn-vellum margin notifications (`Book Updated`, `Recipe Added`, `Satchel Updated`) granting the **4-note Tap/Hold Calling Song & Unbinding Song** and the recipe for ***Rowan-Ash Waxed Cord***.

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

### 6.3 Loch Mór Geography, Diminishing Forgiveness & `DifficultyConfig` Presets *(Locked via `docs/mockups/loch_mor_storyboard.html`)*
- **Broad Moorland Valley (`~340×340 m` playable core inside `<= 512×512 m` `DomainCell`):**
  - **Staged Fog Reveal:** Arrival Ridge (`X -130, Y +24, Z -90`, `VistaVolume`) frames Old Mairi's warm amber croft window at `~145 m` (~45 s Wayfarer Walk along a pale ochre `SHEEP_TRAIL` and `> 22°` `LOOSE_SCREE` descent) cleanly inside the `180 m` Fog Curtain, while the Star-Tarn sits `~110 m` (~35 s) further down-valley.
  - **Risk-Reward Forage Clusters (3 nodes each):** Highland Rowan trees on two stepped `+1.8 m` pale-lichen Mantle shelves SW of the croft; Shoreline Bog-Salt pockets along dry basalt stones bordering the `1.75 m` `MIRE_MARGIN`.
  - **Two-Tier Stepped Basalt Promontory:** Lower Basalt Rim (`+0.65 m`, Backwards Hoofprints, Calling & `<= 6.5 m` Waxed Cord cast; dynamically flips to `SURGE_FLOODED` when surge rises to `+1.15 m`) stepped via a `+1.0 m` pale-lichen Mantle seam to an always-dry Upper Dry Shelf (`+1.65 m`) for Beat 2 Evade/Ward-Disrupt footwork. Authored Dry-Stone Recovery Cairn (`cairn_loch_mor_south`, `+2.6 m`) sits ~26 m behind the promontory beside the White-Stone Perimeter.
- **Diminishing `forgiveness_tier` & Shockwave Backlash:** Each encounter begins at `forgiveness_tier = 3` (full element of surprise & fresh ward potency). If a `GLAMOUR_BROKEN_OPENING` expires without completing the 4-note Unbinding Song, glamour remains broken (the waxed cord is never wasted), `forgiveness_tier` decrements by `1` (down to `0`, narrowing openings `100% -> 85% -> 72% -> floor`), and the Kelpie unleashes a **`1.15 s` telegraphed, Evade-able Shockwave Backlash** (`-1.0 × incoming_damage_mult` Vitality if caught) before returning to `SURGE_WAVE`—turning repeated hesitation into an organic, fair vitality clock. Retreating past the White-Stone Perimeter or completing Threshold Recovery resets `forgiveness_tier` cleanly for the next attempt.
- **`DifficultyConfig` Presets (Data-Driven `.tres`):**

| Parameter | `Story` | `Wayfarer` *(Default)* | `Mythic` |
| :--- | :--- | :--- | :--- |
| Player Vitality Hits | `4` | `3` | `3` |
| Incoming Strike Damage Multiplier | `0.5×` | `1.0×` | `1.5×` |
| Base `GLAMOUR_BROKEN_OPENING` Duration | `22.0 s` | `16.5 s` | `11.5 s` |
| Max Inter-Note Strum Gap | `3.4 s` | `2.6 s` | `1.9 s` |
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
