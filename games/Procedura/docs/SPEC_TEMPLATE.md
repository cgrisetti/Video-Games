# Feature / Wave Spec Template

> Copy this template for any PR-sized feature, bugfix, or multi-track Wave slice.
> Keep specs concrete, bounded, and verifiable with deterministic commands.

## Metadata

- **Title:** `<Short imperative feature or fix title>`
- **Status:** `Draft | Approved | In Progress | Verified`
- **Track / Owner:** `<track-name or author>`
- **Authority Docs Checked:** `docs/context/CONFLICT_RESOLUTIONS.md`, `docs/context/ANSWERS_LOCKED.md`, `docs/context/DESIGN_BIBLE.md`, `docs/context/STYLE_AND_FEEL.md`

---

## 1. Problem & Goal

- **Problem:** `<1–3 sentences describing the current defect, gap, or missing behavior with file:line evidence>`
- **Goal:** `<1–3 sentences describing the exact desired end state>`

---

## 2. File Ownership

Explicit file ownership prevents concurrent edit collisions across `/swarm` workers and subagents.

- **Owned (Write Allowed):**
  - `<path/to/file1.ts>`
  - `<path/to/file2.test.ts>`
- **Read-Only Dependencies:**
  - `<path/to/shared/protocol.ts>`
- **Do Not Touch (Owned by Other Tracks):**
  - `<path/to/protected/file>`

---

## 3. Design & Constraints

- **Architecture / Protocol Notes:** `<Key state transitions, invariants, or shared types>`
- **Style / Visual / Audio Rules:** `<Reference STYLE_AND_FEEL.md rules, e.g., no flat solid-circle VFX, no opacity: 0 modal transitions, no speechSynthesis>`
- **Asset / Performance Budgets:** `<e.g., GLB <= 3.5 MB, portrait <= 300 KB, .dispose() on GPU resources>`

---

## 4. Acceptance Criteria (Given / When / Then)

Write testable, observable criteria — never vague adjectives like "feels better" or "works well".

### AC-1: Primary Happy Path
- **Given** `<initial game state, room config, or repo precondition>`
- **When** `<specific user action, server tick, or CLI command executes>`
- **Then** `<exact measurable outcome, HTTP status, state field, or test assertion>`

### AC-2: Edge Case / Failure Guard
- **Given** `<boundary condition, invalid input, or concurrent event>`
- **When** `<action occurs>`
- **Then** `<safe fallback, error message, or invariant preserved>`

### AC-3: Regression & Hygiene Gate
- **Given** the updated working tree
- **When** `npm run verify:release` executes
- **Then** `typecheck`, `lint:guards`, `test`, `build`, and `verify:boot` all exit `0` with zero skipped tests and zero untracked temporary artifacts.

---

## 5. Verification Commands

List the exact deterministic commands required before marking this spec complete:

```bash
# 1. Targeted unit / sim tests
npx tsx <path/to/targeted.test.ts>

# 2. Full release gate
npm run verify:release
```

*(If UI/3D/live browser verification is needed, follow `docs/TESTING.md` on isolated ports `:3101` / `:5174` — never kill `:3001`.)*

---

## 6. Out of Scope

Explicitly list adjacent work that MUST NOT be folded into this PR:

- `<Deferred item 1>`
- `<Deferred item 2>`

---

## 7. Rollback & Risk Notes

- **Risk:** `<Primary regression risk or blast radius>`
- **Rollback:** `<Single commit revert or feature-flag fallback>`
