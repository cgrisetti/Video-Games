# Legends of Procedura — Locked Conflict Resolutions (Wave 4+)
*Authority: Overrides any conflicting values in `DESIGN_BIBLE.md`, `STYLE_AND_FEEL.md`, or existing code.*

## 1. Macro Pacing & Extraction
- **Act Timers:** Act 1 `0:00–4:30`, Act 2 `4:30–12:00`, Act 3 `12:00–15:00`.
- **Early Crucible Ignition:** KEPT. Shifted window: `270s–705s` (`4:30–11:45`) when 17 tiles are placed AND 3/4 Aces are claimed.
- **Map Scale:** `TILE_SIZE = 64` (locked integer in `shared/balanceConfig.ts`).
- **Zeppelin Channel:** `3.5s` Pass / `6.5s` Steal (centralized in `shared/balanceConfig.ts`).

## 2. Progression, Economy & Combat Math
- **Hero Per-Level Growth:** `+18 max HP`, `+4 base dmg/level` (canonical in `shared/balanceConfig.ts`). No `30%` instant level-up heal.
- **Ultimate Unlock:** Universal **Lv 4** across all heroes.
- **PvP Gold Drop & Shutdowns:**
  - Standard PvP death: `25%` gold dropped as physical pickup.
  - Act 2+ Shutdown Bounty (leader/bounty carrier): `40%` gold steal.
- **Chill Slow Magnitude:** `28%` (`x0.72`) is canonical. Update Brrr-gitta tooltips and Skill Tree (`Downwind`, `Pin Down`) text to `28%`; do NOT buff code to `35%`.

## 3. Hero Kits, Controls & Scope
- **Tile Rotation Hotkey:** `T` is canonical (`R` is strictly Ultimate).
- **HUD Action Bar:** Standardize on one 5-slot component (`LMB + Q / W / E / R`). Legacy 4-slot heroes (Barney, Fungalina, Brrr-gitta, Reginald, Barnaby, Sneaksworth) render cleanly with the `E` slot hidden/inactive until an `E` ability exists. The `W`-position slot is cast with **RMB** (Shift alt, gamepad RB) and its keycap reads `RMB`. Physical `W` stays movement. *(Stage 3 ruling 2026-11-25, Q11.)*
- **Live Roster Defect Scope:**
  - **Fix in Wave 4:** Reduce Reginald's luggage waddle uptime/penalty (current telemetry ~49% match uptime is unacceptable); soften Barney (`garrik`) 0-stack armor penalty from `-15%` to `-10%` in `shared/balanceConfig.ts`; update Fungalina and Brrr-gitta tooltips to accurately match live code behavior.
  - **Defer (Do NOT implement in Wave 4):** Brrr-gitta functional Self-Chill slow; Fungalina post-takedown speed / brush-odor reveal rework.
- **Heroes #5–#8 Secondary Specs (Bedpania, Reginald, Barnaby, Sneaksworth):** Stage 3 audit done (`GAP_MATRIX.md` §0.1). Live ability numbers and passives are the baseline. **L1 stats (HP / armor / speed / LMB) follow the `DESIGN_BIBLE.md` §2.4 table as final in-match values for all 8 heroes**; Reginald's Overweight Luggage follows the DB row (`250g`/stack, max 4) as the Wave 4 waddle fix. *(Stage 3 rulings 2026-11-25, Q6 and Q8.)*

## 4. Art, Audio & Infrastructure
- **Hero Portraits:** Every hero MUST have a unique asset path. (The Fungalina/Abuelo `image_40.png` collision is not present in the repo; all 8 heroes already have unique paths. Keep it that way on re-export.) Standardize portrait assets on **`1:1` frameless crops** with a shared CSS/SVG Victorian frame applied in the UI (no baked `2:3` frames).
- **Commentary Booth:**
  - Apply `"he" -> "they"` turret-dive pronoun fix.
  - Restrict boarding-pass drop audio cue strictly to **player-carrier drops** (exclude Grommak boss death).
  - **TTS Engine:** Pre-baked static voice bank via **ElevenLabs** (Voice IDs: Alistair / `straight` = `XFyXmz7I3imbpICiAP2b`, Cecil / `chaos` = `JFoSZgyGMQwsGPC44R11`, model `eleven_multilingual_v2`; source `client/public/audio/narrator/manifest.json`). Do not use runtime TTS synthesis unless explicitly enabled later. Hero callouts render as subtitle text + per-hero SFX until a later audio pass adds hero voice banks. *(Stage 3 ruling 2026-11-25, Q13.)*
- **`BETA_WHITELIST` Parser Contract:** Parse `process.env.BETA_WHITELIST` by splitting on `/[,;\n]+/`, stripping stray quotes/brackets if JSON-like, `.trim()` on every entry, filtering empties, and matching usernames case-insensitively (`.toLowerCase()`).

## 5. Stage 3 Director Rulings (2026-11-25)
*Locked by the Game Director after the Stage 3 audit. Full detail, constants and file targets: `ANSWERS_LOCKED.md` (Q1–Q15). These override any conflicting value in `DESIGN_BIBLE.md`, `STYLE_AND_FEEL.md` or code.*

**Pacing, map & decks**
- **Act 2 Objectives (Q1):** `OBJECTIVE_TIMES = [300, 450, 600]` with a `25s` telegraph. No objective spawns in Act 1.
- **Act 2 Seam Bridges (Q2):** At `270s`, each unbuilt wing seam with a placed tile on both its Crimson and Cobalt sides auto-places a Mist Bridge, while placed tiles `< 17`. A seam touching one team only stays open for drafting.
- **Deck Isolation Art (Q3):** Every deck gets its own texture set for every biome (4 decks × 4 biomes = 16 sets), plus its tint and light preset. A missing set is a build error. A missing or unknown deck ID throws in dev; in prod it logs `[DECK_FALLBACK]`, flags telemetry and uses `emerald_weald`. No silent substitution anywhere.
- **Sunken Empire (Q4):** Converted now to a votable 12-archetype / 18-card Poker deck (4 active decks). Its World Boss is **Emperor Brinemantle the Sodden**, with 4 World Echoes (spec in `DESIGN_BIBLE.md` §2.2).

**Combat & economy**
- **PvP Gold Drop (Q5):** On a standard PvP kill, 25% drops as one pile at the victim's feet. The killer's team has a `3s` claim window, then anyone can collect. It despawns after `20s`. The killer keeps `+30g`. An Act 2+ shutdown pays 40% straight to the killer **instead of** the drop, plus `+60g`. Non-PvP deaths drop nothing.
- **Cold Snap (Q7):** `×0.62` (38% slow), mobs only. Base Chill stays `×0.72`.
- **Collapse Fog (Q15):** `12 HP/s` on warning tiles, `40 HP/s` on fully collapsed tiles, `0` on safe-corridor tiles. Death cause `COLLAPSE_DEATH`. Narration stays silent.

**Heroes & art**
- **Barnaby (Q9, Q10):** Display name "Barnaby Cogsworth, Esq.". Interns get a dedicated Meshy `.glb`. The **Auditor** is the visible body of Hostile Takeover: untargetable, no HP, no stat change, present for the takeover's duration.
- **Skill-Tree Icons (Q12):** 24 unique keystone SVGs (3 per hero: both Lv 9 capstones plus the signature Lv 6), and ≤18 shared tinted minor glyphs.

**Telemetry**
- **Over-Budget Policy (Q14):** Never change the 15s snapshot cadence, results or balance tags. Over `48KB`, drop discrete events lowest-priority first, then set `truncated: true`. Summary-only is the last resort.