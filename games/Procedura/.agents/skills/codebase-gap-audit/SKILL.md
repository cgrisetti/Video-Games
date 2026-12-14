---
name: codebase-gap-audit
description: Run a strictly read-only multi-domain codebase audit comparing Procedura implementation against docs/context authority specs without context-budget bloat or silent workflow stalls.
---

# Codebase Gap Audit

Use this skill when auditing the repository against design specs (e.g., before planning a new Wave or verifying spec compliance) while guaranteeing zero edits to application source code.

## Inputs

- **Audit scope:** Full repository or named subsystem(s) (e.g., `server combat`, `client HUD`, `world bosses`).
- **Output path:** Target markdown report path (e.g., `docs/context/GAP_MATRIX.md` or chat response).

## Steps

1. **Load authority specs in strict precedence order.**
   - Read `AGENTS.md` first, then `docs/context/CONFLICT_RESOLUTIONS.md`.
   - Follow the doc authority hierarchy: `CONFLICT_RESOLUTIONS.md` > `ANSWERS_LOCKED.md` > `DESIGN_BIBLE.md` > `STYLE_AND_FEEL.md` > `REJECTED_IDEAS.md`.
   - Never dump multiple `docs/context/*.md` files in a single `cat` command; read targeted TOC sections only.

2. **Partition audit domains across read-only workers.**
   - Split work cleanly by domain: `server/`, `client/`, `shared/`, and `assets/audio` (`client/public/`, `scripts/`, `tools/`).
   - Use read-only subagents or `/swarm` workers with explicit read-only instructions. Do NOT use unguarded `run_workflow` scripts that can stall silently without progress visibility.

3. **Enforce surgical reads inside monoliths.**
   - Read `server/AGENTS.md` and `client/AGENTS.md` line-anchor maps before opening large hot files (`GameRoom.ts`, `DungeonEntities.ts`, `main.ts`, `DungeonScene.ts`, `design-system.css`).
   - Use `grep -rn` (portable when `rg` is unavailable) to locate symbols, then read bounded line ranges (`<= 400` lines per read).

4. **Checkpoint (Completeness & Read-Only Proof):**
   - Confirm every partitioned domain reported findings with exact `file:line` citations.
   - Run the deterministic read-only guard:
     ```bash
     git diff --name-only server/ client/ shared/
     ```
     Output MUST be empty (`0` source edits). If any app file was touched, revert it before synthesizing.

5. **Synthesize the deduplicated Gap Matrix.**
   - Group findings by severity (`P0` broken/contradicts locked ruling, `P1` missing feature/drift, `P2` polish/tech debt).
   - Every row must cite: Spec Source (`doc:line`), Code Evidence (`file:line`), Gap Summary, and Recommended Fix Track.
   - Separate genuine spec ambiguities into a short **Clarification Questions** section (max 5 crisp questions).

6. **Self-improvement check.**
   - If workers repeatedly searched for the same unmapped section of a large file, note the missing line range to add to `server/AGENTS.md` or `client/AGENTS.md`.

## Output

- **Gap Matrix Table** with exact `file:line` citations and severity.
- **Clarification Questions** for any unresolved spec contradictions.
- **Read-Only Receipt** confirming `git diff --name-only server/ client/ shared/` is empty.

## Anti-Patterns

- Running `cat docs/context/*.md` (~11k+ tokens per worker) instead of reading TOC-guided sections.
- Editing production code during an audit pass ("while I'm here" fixes).
- Reading all 11,000+ lines of `server/src/GameRoom.ts` sequentially instead of using `server/AGENTS.md` and `grep -rn`.
- Launching an unmonitored `run_workflow` fan-out instead of bounded read-only subagents or `/swarm` workers.
- Reporting gaps without exact `file:line` citations or citing archived Wave 4 docs in `docs/context/archive/` as live truth.
