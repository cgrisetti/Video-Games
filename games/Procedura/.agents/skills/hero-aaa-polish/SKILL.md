---
name: hero-aaa-polish
description: Execute an end-to-end AAA visual, VFX, animation, portrait, and HUD polish pass for a single Procedura hero following STYLE_AND_FEEL.md quality bars and deterministic asset budgets.
---

# Hero AAA Polish

Use this skill when upgrading a single hero's 3D model, ability VFX meshes/shaders, animations, portrait, and HUD/lobby presentation to AAA quality (matching the Mirella benchmark).

## Inputs

- **Hero ID:** One canonical hero (`garrik`, `lyra`, `vaelen`, `mirella`, `bedpania`, `sneaksworth`, `barnaby`, `reginald`).
- **Scope:** Which pillars are in scope (`model/rig`, `ability VFX`, `portrait`, `lobby/HUD`, `SFX/callouts`).

## Steps

1. **Verify hero identity, asset paths, and style rules.**
   - Check Hero ID -> Display Name -> Model Folder -> Portrait Path in `docs/hero-roster-for-gemini.md`.
   - Read `docs/context/STYLE_AND_FEEL.md` (VFX Quality Bar, Game Feel, and UI Chrome sections).
   - Read `client/AGENTS.md` to jump directly to hero rendering/VFX sections in `client/src/entities/DungeonEntities.ts` and `client/src/scene/DungeonScene.ts`.

2. **Audit current hero assets against deterministic budgets.**
   ```bash
   ls -lh client/public/models/<hero>/ client/public/portraits/<hero>.*
   ```
   Confirm budgets: `.glb` files `<= 3.5 MB`, portrait `.webp` `<= 300 KB` (no multi-MB `.png` portraits).

3. **Upgrade 3D props and ability VFX (zero flat primitives).**
   - Strictly ban flat solid circles, solid wedges, and primitive-sculpted stand-ins for hero abilities.
   - Build sculpted `.glb` VFX props (e.g., following `scripts/build-mirella-aaa-assets.mjs` for reproducible glTF 2.0 exports) or custom GLSL shaders/multi-layered meshes with darkened ground telegraphs.
   - Ensure every dynamically created Three.js geometry, material, and texture calls `.dispose()` cleanly on effect end, hero death, or scene teardown.

4. **Polish animation, HUD, and lobby presentation.**
   - Verify `0.15s` animation crossfades and smooth `0.9s` death/knock-over behavior.
   - Verify lobby card proportions (top 62% portrait/3D stage with subtle micro-animation, bottom 38% Pratchett bio + 3 stat bars + 4 ability tiles).
   - Verify `Skills [K]` badge syncs via `unspentSkillPoints(me) > 0` and modals use slide/scale transforms (never `opacity: 0` fade-ins).
   - Never add `speechSynthesis` calls; hero callouts stay subtitle + SFX routed through the Spoken-Audio Arbiter.

5. **Checkpoint (Visual & Regression Gate):**
   Before finalizing, run:
   ```bash
   npm run verify:release
   ```
   Pause and verify all 5 checks (`typecheck`, `lint:guards`, `test`, `build`, `verify:boot`) exit `0`.

6. **Live browser visual check (isolated ports).**
   - Follow `docs/TESTING.md` using isolated test ports (`:3101` server / `:5174` client — NEVER kill `:3001`).
   - Test all 4 abilities, passive trigger, death/respawn, and lobby card rendering; confirm zero console errors and zero WebGL resource leaks.

7. **Self-improvement check.**
   - If a reusable geometry/shader helper or VFX anti-pattern was discovered during this hero pass, document it in `docs/context/STYLE_AND_FEEL.md` or add a guard in `tools/lint-guards.mjs`.

## Output

- Summary of upgraded assets (`.glb` / `.webp` paths and final sizes).
- List of ability VFX/animation/HUD improvements with `file:line` references.
- Verification receipt (`npm run verify:release` exit `0` + isolated browser check notes).

## Anti-Patterns

- Shipping flat solid circles, solid wedges, or untextured basic spheres/boxes as final ability VFX.
- Leaving 1.4–1.8 MB `.png` portraits instead of `<= 300 KB` `.webp` portraits.
- Forgetting `.dispose()` on custom VFX geometries/materials (causes GPU memory leaks across matches).
- Adding `opacity: 0` fade-ins on Skill Tree or Death overlays (causes frozen transparent modals).
- Killing the user's running dev server on port `:3001` during visual testing.
