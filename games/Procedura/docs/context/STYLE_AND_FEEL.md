# Legends of Procedura — Style, Feel & Audio Specification

## 1. Visual Identity & Readability Rules

* **Art Direction ("Haunted Mansion Stretching Portrait" Satire):**
  * Warm hand-painted **1980s Larry Elmore** oil-painting fantasy palette blended with chunky **King of Tokyo** tabletop miniature silhouettes (oversized heads/hands, thick readable profiles) and deadpan **Monty Python / Terry Pratchett** comedy[cite: 3, 4, 6, 7].
  * Characters genuinely believe they are majestic, solemn heroes; environmental details and mechanical defects expose the absurdity—never "winking" or Looney Tunes slapstick (forward-facing eyes, plausible-if-absurd gear attachment)[cite: 3, 6].
  * **Shader & Lighting Model:** **Baked painterly PBR (no cel-shaded ink outlines)** matching hero `.glb`s. Shared 1024px procedural diffuse/normal/roughness atlas, warm directional key light, cool twilight fill, flickering braziers, character rim light, and darkened floor under telegraphs[cite: 6].
* **45° Isometric Diamond Presentation & Map Character:**
  * Rotate client camera yaw and minimap **45°** so `+x + z` points Screen-Right (Crimson Center-Left, `(0,0)` Crucible Center, Cobalt Center-Right), producing a ~2.7:1–3:1 widescreen battlefield with 3/4 depth sightlines[cite: 1].
  * **Living Mist & Organic Edge Blending:** Unbuilt `[x]` slots and outer tile borders are shrouded in animated hovering mist/shadow fog that parts on placement. Neighbor-aware stitching feathers foliage, rock, and paths across seams using outer-cell biome metadata[cite: 8].
  * **Deck Textures, Color Tints & Unmistakable Landmarks:** Every deck has its **own texture set for every biome** (4 decks × 4 biomes = 16 diffuse/normal/roughness sets; a missing set fails the build), plus a distinct ground color/lighting tint per deck (**Emerald Weald**: green-gold; **Ironpeak Delve**: ember-and-slate, meaning a warm key light over cool desaturated ground; **Frostpeak Spire**: glacial slate/ice; **Sunken Empire**: teal-and-gilt). *(Per-deck textures: Stage 3 ruling Q3.)* Every tile features a central diorama landmark (e.g., hollow oak w/ lantern door, annoyed king's sarcophagus, goblin toll booth, cracked statue) and clear visual separation between safe lanes and mob pockets[cite: 6, 9].
* **3D Asset Pipeline Rules (Gemini → Meshy `.glb`):**
  * **Concept Art Grammar:** Full-body symmetrical front-facing unarmed A-pose, arms clear of torso, feet flat shoulder-width apart, matte hand-painted resin look, plain neutral light-grey background, even studio lighting, no cast shadows, no floor/base/pedestal, no floating particles, no text[cite: 3, 5].
  * **Prop Grounding:** Clip all tabletop miniature plinth bases off Meshy `.glb` props/landmarks and re-ground flush at `y = 0.0000`[cite: 9].
  * **Meshy Motion Prompts:** Strictly kinematic (joint angles, weight transfer, stride width, arm clearance); zero lore/material keywords; export with **In-Place root motion locked**[cite: 8].
  * **3rd-Party Generator Prompt Hygiene:** Strip trademark/artist names and moderation false positives (*ice princess*, *platinum blonde*, *corset-belt*, *bare open hands*, *frostbitten*, *wolf furs*)[cite: 6].
* **World-Space UI, Health Bars & Telegraphing:**
  * **Overhead Hero HP Bars:** Camera-facing under nameplate (clamped from top screen edge, rendered over world/projectiles), **`100 HP` segment notches**, teal (self) / blue (ally) / red (enemy), pale yellow burst-damage chip bar, and 1 status icon slot (Self-Burn, Self-Chill, Boarding Pass)[cite: 3].
  * **Spawner & Mob HP Bars:** Floating world-space HP bar above every mob spawner (visible when damaged or hero in range); tier-colored HP frames + gold crown on Tier III elites[cite: 4, 9].
  * **Telegraphs:** High-contrast darkened ground cones/circles for enemy heavy strikes (`0.8s`/`0.9s` mob windups, `1.2s`–`1.6s` boss telegraphs), `1.2s` spawn portals, faint team-colored turret range ring within `~8` units of edge + targeting line/red flash on hero lock[cite: 1, 3, 6].
  * **Pivoting Ballista Visual:** Code-assembled procedural geometry (stock, 2 bow arms, string, bolt) on a rotating platform atop the banner mesh for `atan2` tracking and bow recoil[cite: 3].

---

## 2. Game Feel, Feedback & UI Hierarchy

* **Visual & Kinetic Feedback:**
  * `0.9s` enemy `dying` knock-over animation (no instant pop-out); `0.15s` animation crossfades[cite: 6].
  * Magnetized coins & blue XP sparkles arcing from server-sent kill coordinates into heroes[cite: 4].
  * Skill Tree learn triggers chime + gold ring burst; invalid click triggers shake + lock reason; pulsing gold badge on `Skills [K]` synced via `unspentSkillPoints(me) > 0` across all 3 HUD indicators[cite: 4, 9].
  * **Modal Transition Rule:** Skill Tree (`K`) and Death Overlay use **slide/scale transforms without opacity fade-ins** (prevents near-transparent freeze in throttled panes). Floating world text fades out while dead[cite: 4].
* **UI Chrome & Pareto 80/20 Hierarchy:**
  * **Unified Palette:** `#120E0A` soot-slate/parchment chrome, beveled antique-brass borders, Team Crimson `#D93829`, Team Cobalt `#2B7CE9`, `Cinzel` display typography, inked-comic inline SVGs (24 unique keystone SVGs, 3 per hero: both Lv 9 capstones plus the signature Lv 6; other keystones and minor nodes use ≤18 shared tinted glyphs)[cite: 3, 4, 6]. *(Per-hero split: Stage 3 ruling Q12.)*
  * **Lobby Hero Card:** Top 62% = portrait/3D stage (with micro-animations like Mirella's 1px CSS shiver); bottom 38% = 1–2 line Pratchett bio, 3 stat bars (`Vitality`, `Mobility`, `Power`), 1-line plain-English passive, 4 horizontal ability tiles (4–7 word summaries). Raw math/radii/gamepad bindings live in hover tooltips. Single dominant gold CTA (`READY & VOTE ON DECK`)[cite: 6].
  * **World Readability:** First-entry tile tier banner (e.g., `"I · Mossy Crypt Mouth · Warm-up"`, `"Deadly"` for Tier III); `I`/`II`/`III` numerals on minimap tiles; World Echo badges beside Act 3 Boss HP bar[cite: 1, 4].
  * **Death Overlay:** Desaturated world, Cinzel countdown ring, killer/cause line + contextual tip, direct `Skills [K]` and `Upgrades` buttons[cite: 4].

---

## 3. Narrative & Audio Identity

* **Dual-Voice Commentary Booth — Alistair & Cecil (Statler & Waldorf in the Zeppelin):**
  * **`straight` — Alistair ("Match Arbitrator"):** John Cleese energy (posh RP, pedantic bureaucratic exasperation). Stereo pan **`-0.18`**. Left SVG medallion: monocle & quill-ledger[cite: 1, 3].
  * **`chaos` — Cecil ("Color Commentator"):** Eric Idle / Tim Curry energy (velvety theatrical baritone, cheeky singsong, gleeful at disasters). Stereo pan **`+0.18`**. Right SVG medallion: comedy mask & goblet[cite: 1, 3].
  * **Tone Guardrails:** Deadpan, 8–10yo readable yet adult-witty; strictly gender-neutral (`"they"` on turret-dive lines); Grommak is never called `"the Captain"`; Grommak-specific cues fire **only** when `activeBossId === 'grommak'` (Balgorath and Skald-Vyr route to boss-agnostic or custom cues)[cite: 1, 4].
* **Pre-Baked Audio Pipeline & Mastering:**
  * Offline generator (`scripts/gen-narrator.ts`, `npm run gen:narrator`) outputs SHA-256 cached per-turn mono `128k` `44.1kHz` `.mp3` files + `manifest.json` (`--manifest-only` supported for subtitle-only testing)[cite: 3].
  * `ffmpeg` chain: silence trim (`-45dB`, `0.18s` stop, `30ms` tail pad), `highpass=f=85`, `equalizer=f=3200:t=q:w=1.2:g=2.0`, `acompressor` (`-18dB`, `2.5:1`), `loudnorm=I=-16:TP=-1.5:LRA=9`[cite: 3].
  * Client pre-fetches all turns of a cue in parallel and schedules on `AudioContext.currentTime`, preserving scripted negative `gapMs` (e.g., `-120ms`) for comedic mid-sentence cut-ins[cite: 1, 3].
  * **Hero Callouts:** No runtime TTS (`speechSynthesis`). Until a dedicated audio pass adds pre-baked hero voice banks, hero callouts render as subtitle text plus existing per-hero SFX, routed through the Spoken-Audio Arbiter at `LOW` priority. *(Stage 3 ruling Q13.)*
* **Unified Spoken-Audio Arbiter & Trigger Rules:**
  * **Single Hard-Mutex Coordinator** across timer callouts, drawbridge/fog alerts, phase announcements, and Alistair & Cecil cues: priority tiers (`CRITICAL` > `HIGH` > `NORMAL` > `LOW`), clean fade-cut preemption (`80ms`) or TTL drop (`2500ms` 1-slot queue for `HIGH`), **`750–1200ms`** post-speech breathing gap, and reference-counted world SFX ducking (`1.0` → **`0.62`** over `120ms`, restore over `450ms`). Intra-cue Alistair/Cecil negative-gap cut-ins remain preserved[cite: 1, 3].
  * **Server Cooldowns (`NarratorDirector.ts`):** `critical` (`0s`), `high` (`7s` global / `22s` category), `flavor` (`14s` global / `45s` category); client `flavor` guard (`8s` global / `35s` category); Fisher-Yates shuffle-bag per `(category, heroId?)`. Bots ignored (`match_start` fires 2s in for humans only)[cite: 1, 3].
  * **Death Callout Precedence:** `Team Wipe` → `Turret Dive` → `Barney / Abuelo death joke` (off CD) → `Solo PvE Death` (ally `> 16m`) → `Hero Kill` (PvP only). Fog, hazard, and duo mob deaths stay silent. Objective cues fire at telegraph warning; Fungalina cue fires only when snare flushes a hidden rival from brush[cite: 1, 3].
* **Narrator Toast UX (`NarratorToast.ts` + `narrator.css`):**
  * Attached to `document.body` (`pointer-events: none`) so Victory/Defeat banter renders beside scoreboard. Active speaker medallion gets gold ring at `scale 1.06`; listener dims to `0.45`[cite: 1, 3].
  * Width: `clamp(280px, calc(50vw - 312px), 560px)` (enforces 10px clearance from `K` panel at 1440px). Below `~1150px`, fades out when overlapping `K` panel, Shop, Death card, or ability bar while turns keep stepping. Controls live in existing `⋮` audio drawer (`localStorage`: `procedura_narrator_prefs`)[cite: 1, 3].

---

## 4. VFX Quality Bar (No Primitive Stand-Ins)

* **Banned Flat/Primitive Visuals:** Never ship flat solid circles (`CircleGeometry` / `RingGeometry` with unshaded flat fill), flat solid wedges/cones, or primitive-sculpted boss/creature stand-ins for abilities, telegraphs, auras, or combat impacts.
* **Required Authoring Standard:**
  * Use custom **GLSL `ShaderMaterial`s** (radial/arc noise falloff, animated edge runes, Fresnel/rim gradients, emissive core pulsing) or authored/layered multi-mesh geometry matching the baked painterly PBR aesthetic.
  * Pool `THREE.Vector3` / `THREE.Quaternion` in bone-anchored and per-tick VFX emitters (zero per-frame GC churn).
  * Explicitly call `.dispose()` on every dynamically created geometry, material, and texture when an effect or entity is removed.
