# Legends of Procedura — Meshy 3D Asset Backlog

Permanent running backlog of queued 3D `.glb` assets to generate via the Meshy plugin once credits replenish. Every entry follows `docs/context/STYLE_AND_FEEL.md §1`, `.agents/skills/meshy-procedura-asset/SKILL.md`, and `.agents/skills/import-character-glb/SKILL.md`.

---

## 1. Live Meshy Pro Pricing Reference

> Always verify live balance and prices via `meshy_meshy:get_balance` before starting a batch; never spend credits without explicit user confirmation.

| Pipeline / Tool | Model / Resolution | Credit Cost | Notes |
|---|---|---|---|
| **Smart Topology Game Asset (Recommended)** | `meshy-t2.5` preview (`target_polycount: 10000`) + `2k` refine (`enable_pbr: true`) | **5 cr + 10 cr = 15 cr / model** | Best cost/quality ratio for static diorama props & landmarks |
| **Standard High-Detail Text-to-3D** | `latest` preview + refine (`enable_pbr: true`) | **20 cr + 10 cr = 30 cr / model** | Use for hero showcase pieces needing maximum sculpt detail |
| **Image-First Concept -> 3D** | `text_to_image` + `image_to_3d` | **9 cr + 15–30 cr = 24–39 cr / model** | Use when visual silhouette needs concept approval before meshing |
| **Downloads (`.glb`, `.fbx`, etc.)** | Pro plan | **0 cr (Unlimited)** | Download raw `.glb` into gitignored `art-source/inbox/` |

---

## 2. Queued Wave 10 Landmarks (`PRO-22`)

Pre-wired as drop-in `shipped: false` slots in `client/src/three/PropModels.ts` (`NON_WEALD_LANDMARK_SLOTS`) and `client/src/scene/FountainTileBuilder.ts` (`resolveLandmarkModelSlot`). While `shipped: false`, zero network requests are issued and the deck's procedural diorama remains active.

| # | Issue | Deck | Target Tile / `centrepieceKind` | Target `.glb` Path | Status | Est. Credits |
|---|---|---|---|---|---|---|
| 1 | `PRO-22` | `ironpeak_delve` | Magma-Siphon Forge (`magma_siphon_forge`) | `client/public/models/landmarks/magma_siphon_forge.glb` | Queued (Awaiting Credits) | 15 cr |
| 2 | `PRO-22` | `ironpeak_delve` | Obsidian Cooling Spire (`obsidian_cooling_spire`) | `client/public/models/landmarks/obsidian_cooling_spire.glb` | Queued (Awaiting Credits) | 15 cr |
| 3 | `PRO-22` | `frostpeak_spire` | Hearthfire Beacon (`hearthfire_beacon`) | `client/public/models/landmarks/hearthfire_beacon.glb` | Queued (Awaiting Credits) | 15 cr |
| 4 | `PRO-22` | `frostpeak_spire` | Frost-Ward Monolith (`frost_ward_monolith`) | `client/public/models/landmarks/frost_ward_monolith.glb` | Queued (Awaiting Credits) | 15 cr |
| 5 | `PRO-22` | `sunken_empire` | Gilt Exchequer (`gilt_exchequer`) | `client/public/models/landmarks/gilt_exchequer.glb` | Queued (Awaiting Credits) | 15 cr |
| 6 | `PRO-22` | `sunken_empire` | Lighthouse of the Lost (`lighthouse_of_the_lost`) | `client/public/models/landmarks/lighthouse_of_the_lost.glb` | Queued (Awaiting Credits) | 15 cr |

**Batch Total (`PRO-22`):** 6 models × 15 cr (`meshy-t2.5` preview + `2k` refine) = **90 cr total** *(or 180 cr with `latest` preview)*.

> *Note:* `dragonslayer_ballista` (`frostpeak_spire`) was intentionally excluded from static Meshy generation to honor `docs/context/REJECTED_IDEAS.md` (animated bow-arm assemblies stay procedural).

---

## 3. Full Painterly PBR Prompts (`PRO-22`)

All prompts are scrubbed of artist names, trademarks, and generator moderation false positives, and explicitly exclude bases/plinths, text, and baked shadows per `STYLE_AND_FEEL.md §1`.

### 3.1 `magma_siphon_forge.glb` (`ironpeak_delve`)
- **Role:** Forward Upgrade Shop + Balgorath Fire-Shred Echo (`fit: { across: 5.2, maxHeight: 5.4, groundFlush: true }`)
- **Prompt:**
  > Chunky tabletop miniature fantasy diorama landmark of a dwarven volcanic foundry furnace and heavy iron anvil crucible, built from dark faceted basalt blocks, thick riveted wrought-iron straps, tarnished hammered copper siphon pipes, a recessed warm orange ember hearth mouth, and hanging blacksmith tongs; warm hand-painted 1980s fantasy oil painterly PBR matte resin finish, thick readable silhouette for top-down isometric view, flat underside resting directly on ground, no pedestal, no plinth, no base disc, no text, no floating particles, no cast shadows.

### 3.2 `obsidian_cooling_spire.glb` (`ironpeak_delve`)
- **Role:** 50% Balgorath Magma & Nova Resist Echo (`fit: { across: 5.0, maxHeight: 6.6, groundFlush: true }`)
- **Prompt:**
  > Chunky tabletop miniature fantasy diorama landmark of a faceted dark volcanic obsidian condenser spire wrapped in hammered bronze cooling fins, frost-blue glass condenser coils, thick iron pressure valves, and heavy dwarven stone buttresses at the bottom; warm hand-painted 1980s fantasy oil painterly PBR matte resin finish, bold readable vertical profile for top-down isometric view, flat underside resting directly on ground, no pedestal, no plinth, no base disc, no text, no floating particles, no cast shadows.

### 3.3 `hearthfire_beacon.glb` (`frostpeak_spire`)
- **Role:** Forward Upgrade Shop + Freeze-Immune Warmth Aura Echo (`fit: { across: 5.0, maxHeight: 5.6, groundFlush: true }`)
- **Prompt:**
  > Chunky tabletop miniature fantasy diorama landmark of a snow-dusted alpine slate stone brazier tower bound in dark riveted forged-iron bands, topped by a wide iron fire basket heaped with glowing warm amber hearth coals and strapped copper oil urns; warm hand-painted 1980s fantasy oil painterly PBR matte resin finish, thick readable silhouette for top-down isometric view, flat underside resting directly on ground, no pedestal, no plinth, no base disc, no text, no floating particles, no cast shadows.

### 3.4 `frost_ward_monolith.glb` (`frostpeak_spire`)
- **Role:** Act 3 Collapse Fog Safe-Corridor Echo (`fit: { across: 4.8, maxHeight: 6.5, groundFlush: true }`)
- **Prompt:**
  > Chunky tabletop miniature fantasy diorama landmark of a jagged glacial sapphire-ice and alpine slate runestone monolith braced by weathered dark timber struts and forged-iron corner clamps, deeply carved with glowing pale-cyan geometric ward grooves and dusted with compact alpine snow ledges; warm hand-painted 1980s fantasy oil painterly PBR matte resin finish, bold silhouette for top-down isometric view, flat underside resting directly on ground, no pedestal, no plinth, no base disc, no text, no floating particles, no cast shadows.

### 3.5 `gilt_exchequer.glb` (`sunken_empire`)
- **Role:** Forward Upgrade Shop + -50% Gilded Tithe Echo (`fit: { across: 5.0, maxHeight: 5.4, groundFlush: true }`)
- **Prompt:**
  > Chunky tabletop miniature fantasy diorama landmark of a drowned ivory-marble imperial counting-house vault shrine with tarnished gold pediment trim, oversized bronze balance scales mounted across the roof ridge, barnacle-crusted treasure coffers tucked beside fluted pillars, and teal verdigris patina; warm hand-painted 1980s fantasy oil painterly PBR matte resin finish, deadpan solemn architecture for top-down isometric view, flat underside resting directly on ground, no pedestal, no plinth, no base disc, no text, no floating particles, no cast shadows.

### 3.6 `lighthouse_of_the_lost.glb` (`sunken_empire`)
- **Role:** Act 3 Respawn-to-Crucible Haste Echo (`fit: { across: 5.0, maxHeight: 6.8, groundFlush: true }`)
- **Prompt:**
  > Chunky tabletop miniature fantasy diorama landmark of a gently leaning fluted ivory-marble and verdigris-bronze harbor lighthouse tower draped with warm coral clusters, barnacles, and weathered mooring rings, crowned by an ornate open bronze lantern cage enclosing a faceted emerald-teal crystal prism; warm hand-painted 1980s fantasy oil painterly PBR matte resin finish, unmistakable nautical silhouette for top-down isometric view, flat underside resting directly on ground, no pedestal, no plinth, no base disc, no text, no floating particles, no cast shadows.

---

## 4. Post-Import Verification Checklist (`STYLE_AND_FEEL.md §1`)

Run this checklist for every asset moved from `Queued` -> `Shipped`:

1. **Stage raw `.glb` safely:** Download raw Meshy `.glb` into gitignored `art-source/inbox/<name>.glb` (never commit `art-source/` or `*_meshy.sh`).
2. **Plinth-strip & flush ground (`y = 0.0000`):**
   - Inspect raw vertical bounds (`node tools/merge-animations.mjs --inspect art-source/inbox/<name>.glb` or bounding-box inspection).
   - Add a `BASE_TRIM_Y` cut entry (and optional `DECIMATE_TARGETS` / `SMALL_MODELS` entry if needed) in `tools/compress-models.mjs` so any miniature disc/plinth is cleanly clipped and the mesh rests flush at `y = 0.0000`.
3. **Compress to WebP within budget (`<= 1.5 MiB`):**
   - Copy/stage into `client/public/models/landmarks/<name>.glb` and run `npm run compress-models`.
   - Confirm `ls -lh client/public/models/landmarks/<name>.glb` is **`<= 1.5 MiB`** (raw >4 MB original is auto-archived to gitignored `art-source/models/`).
4. **Activate pre-wired slot:**
   - In `client/src/three/PropModels.ts`, flip `shipped: false` -> `shipped: true` on the entry in `NON_WEALD_LANDMARK_SLOTS`.
   - Update unit assertions in `client/src/scene/__tests__/Wave10_ArtDecalsAndScatter.test.ts` (assert `shipped === true`, file exists on disk, size `<= 1.5 MiB`).
5. **Run all gates:**
   ```bash
   npm run compress-models && npm run check:deck-assets:strict && npm run typecheck && npm run lint:guards && npm run test && npm run build
   ```
6. **Visual spot-check:** Inspect on isolated test ports (`:3101` / `:5174`, `docs/TESTING.md`) and update the status column in this file to `Shipped (<size> MiB, <commit>)`.

---

## 5. Future Waves Backlog Template

Append new queued Meshy assets below using this template:

```markdown
### Wave <N> — <Theme / Tracking Issue>

| # | Issue | Deck / Scope | Target Entity / Kind | Target `.glb` Path | Status | Est. Credits |
|---|---|---|---|---|---|---|
| 1 | `PRO-XX` | `<deck_id or shared>` | `<Display Name>` (`<id>`) | `client/public/models/<folder>/<name>.glb` | Queued (Awaiting Credits) | 15 cr |

#### `<name>.glb`
- **Role / Fit:** `<fit spec, e.g. across / height / groundFlush>`
- **Prompt:**
  > <Scrubbed painterly PBR prompt — no artist names, no plinth/base, no text, no cast shadows>
```
