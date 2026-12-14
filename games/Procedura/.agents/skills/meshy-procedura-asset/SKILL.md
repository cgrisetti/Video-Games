---
name: meshy-procedura-asset
description: Author concept art prompts, Meshy 3D generation/motion prompts, and safe workspace staging for Procedura heroes, bosses, enemies, props, and landmarks.
---

# Meshy Procedura Asset

Use this skill when generating new 3D assets (heroes, bosses, enemies, props, or landmarks) through the Gemini concept art -> Meshy `.glb` pipeline so outputs match Procedura's art direction and pass rig/budget gates on the first try.

## Inputs

- **Asset type:** `hero | boss | enemy | prop | landmark`
- **Target ID & brief:** Entity name, silhouette cues, and biome/deck context (`emerald_weald`, `ironpeak_delve`, `frostpeak_spire`, or `sunken_empire`).

## Steps

1. **Check style authority and roster parity.**
   - Read Section 1 of `docs/context/STYLE_AND_FEEL.md` (Art Direction & 3D Asset Pipeline Rules).
   - For heroes, confirm canonical Hero ID, display name, and folder in `docs/hero-roster-for-gemini.md`.

2. **Draft the concept art prompt using Procedura's grammar.**
   - Style: Warm hand-painted painterly fantasy oil palette blended with chunky tabletop miniature proportions (oversized heads/hands, thick readable silhouettes, deadpan solemn expression — never Looney Tunes slapstick).
   - Technical framing (characters): Full-body symmetrical front-facing unarmed A-pose, arms clear of torso, feet flat shoulder-width apart, matte hand-painted resin look, plain neutral light-grey background, even studio lighting, no cast shadows, no floor/base/pedestal, no floating particles, no text.
   - **Prompt hygiene scrub:** Remove all trademark/artist names and known generator moderation false positives (*ice princess*, *platinum blonde*, *corset-belt*, *bare open hands*, *frostbitten*, *wolf furs*).

3. **Draft Meshy motion prompts (if animating).**
   - Use strictly kinematic descriptions: joint angles, weight transfer, stride width, arm clearance, torso twist, and loop closure.
   - Exclude all lore, character names, emotion, and material/lighting words.
   - Export with **In-Place root motion locked**.

4. **Checkpoint (Credit & Batch Spend Gate):**
   Present the final concept/Meshy prompt(s), target asset count, and estimated Meshy credit spend to the user and WAIT for confirmation before launching batch generation, remeshing, or auto-rigging jobs.

5. **Stage outputs cleanly in the workspace.**
   - Download or drop raw `.glb` files directly into `art-source/inbox/` (gitignored; avoids `~/Downloads` sandbox blocks).
   - If using a temporary shell helper for batch Meshy downloads, name it `*_meshy.sh` or `meshy_batch_*.sh` (gitignored) and never `git add` it.
   - For props/landmarks with miniature plinth bases, add a `BASE_TRIM_Y` cut entry in `tools/compress-models.mjs` so the mesh grounds flush at `y = 0.0000`.

6. **Hand off to deterministic import & compression.**
   - For rigged characters/enemies/bosses: run the `import-character-glb` skill (`merge-animations.mjs` + `npm run compress-models`).
   - For static props/landmarks: place in `client/public/models/<props|landmarks>/` and run `npm run compress-models && npm run check:deck-assets:strict`.
   - Confirm `git status --short` shows zero `art-source/` or `*_meshy.sh` files staged.

7. **Self-improvement check.**
   - If a generator rejected a new benign phrase or Meshy produced recurring rig artifacts, add the phrase or mitigation to Step 2/3 of this skill.

## Output

- Scrubbed concept art prompt + kinematic Meshy motion prompt(s).
- Staged raw `.glb` path(s) in `art-source/inbox/` and compressed final `.glb` path(s) in `client/public/models/` (`<= 3.5 MB`).
- `check:deck-assets:strict` pass confirmation.

## Anti-Patterns

- Including artist names, trademarked franchises, or moderation false-positive terms in image/3D prompts.
- Writing lore or material adjectives inside Meshy motion prompts (degrades bone kinematics).
- Downloading `.glb` files to `~/Downloads` instead of `art-source/inbox/`.
- Committing temporary `*_meshy.sh` scripts or raw 40 MB Meshy exports into git.
- Leaving plinth pedestals untrimmed on props/landmarks instead of grounding flush at `y = 0.0000`.
