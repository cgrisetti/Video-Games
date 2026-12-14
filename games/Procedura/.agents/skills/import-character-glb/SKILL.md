---
name: import-character-glb
description: Import, merge animations, strip plinths, compress to WebP, and verify a character, enemy, or boss .glb into client/public/models/ within Procedura's 3.5 MB budget.
---

# Import Character GLB

Use this skill whenever bringing a new or updated character, enemy, or boss `.glb` (and optional Mixamo/Meshy animation `.glb` clips) into Procedura.

## Inputs

- **Source `.glb` file(s):** Staged in `art-source/inbox/` (base mesh + optional animation clip `.glb` files).
- **Target entity:** Hero ID (`garrik`, `lyra`, `vaelen`, `mirella`, `bedpania`, `sneaksworth`, `barnaby`, `reginald`), enemy ID, or boss ID (`balgorath`, `skald_vyr`, `brinemantle`).
- **Target path:** `client/public/models/<folder>/<name>.glb`.

## Steps

1. **Stage and inspect the source `.glb` inside the workspace.**
   - Confirm files are in `art-source/inbox/` (never read directly from `~/Downloads`).
   - Inspect skeleton joints, clips, and plinth nodes:
     ```bash
     node tools/merge-animations.mjs --inspect art-source/inbox/<source>.glb
     ```

2. **Dry-run animation merge and root-motion lock (if merging clips).**
   ```bash
   node tools/merge-animations.mjs \
     --target art-source/inbox/<base>.glb \
     --source art-source/inbox/<clip>.glb \
     --rename "Armature|mixamo.com|Layer0=<ClipName>" \
     --strip-plinth \
     --dry-run
   ```
   Verify `0` unresolved bone targets and confirm XZ root motion is locked in place on `hips`/`pelvis`/`root`/`armature`.

3. **Checkpoint (Overwrite Guard):**
   If `client/public/models/<folder>/<name>.glb` already exists, confirm with the user (or verify the original is backed up in `art-source/models/<folder>/`) before replacing the shipped asset.

4. **Merge (or rig/optimize for bosses) and write to `client/public/models/`.**
   - For rigged characters/enemies with clips, re-run `tools/merge-animations.mjs` without `--dry-run` and pass `--out client/public/models/<folder>/<name>.glb`.
   - For unrigged World Bosses, run the deterministic auto-rigger:
     ```bash
     node scripts/rig-and-optimize-bosses.mjs
     ```

5. **Compress textures to WebP and verify asset budgets.**
   ```bash
   npm run compress-models
   ls -lh client/public/models/<folder>/<name>.glb
   npm run check:deck-assets:strict
   ```
   Confirm the shipped `.glb` is `<= 3.5 MB` (originals `> 4 MB` are moved automatically to gitignored `art-source/models/`).

6. **Verify runtime loading and visual grounding.**
   - Check hero ID -> folder -> portrait parity in `docs/hero-roster-for-gemini.md`.
   - Run `npm run typecheck && npm run build && npm run verify:boot`.
   - Visually inspect orientation (`+Z` facing), grounding (`y = 0`), scale, and `0.15s` animation crossfades on isolated test ports (`docs/TESTING.md`).

7. **Self-improvement check.**
   - If a new Mixamo/Meshy bone naming prefix or plinth node pattern appeared, note it for `tools/merge-animations.mjs` or `tools/compress-models.mjs`.

## Output

- Shipped `.glb` path and final byte size (`<= 3.5 MB`).
- `--inspect` summary (joint count, animation clip names, In-Place root motion status).
- Verification status (`compress-models`, `check:deck-assets:strict`, `verify:boot`).

## Anti-Patterns

- Reading `.glb` files directly from `~/Downloads` (triggers sandbox permission blocks).
- Shipping uncompressed 4K PNG `.glb` files (>3.5 MB) directly into `client/public/models/`.
- Skipping `--dry-run` on `merge-animations.mjs` and silently dropping bone channels.
- Allowing root/hips XZ translation drift (causes characters to skate away from their collider).
- Leaving tabletop miniature plinth discs attached to props or characters.
