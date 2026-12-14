# File-Backed Handoffs (`.agents/handoffs/`)

Durable, git-diffable handoff files between **`game-designer`** (read-only on code) and **`milestone-builder`** (read-write on code). Replaces brittle copy-paste across chat sessions while keeping strict Creator vs. Evaluator separation intact.

## File Naming Convention
For each scoped sub-milestone `<ID>` (e.g., `M1.3`, `M2.1`, `M2.2`):
- **Designer → Builder Brief:** `.agents/handoffs/<ID>_brief.md`
- **Builder → Designer Report:** `.agents/handoffs/<ID>_report.md`
- **Designer Fix Loop (if `FIX_REQUIRED`):** append a `## Fix Round N` section to `<ID>_brief.md` (or update frontmatter `status: fix_required`), then Builder updates `<ID>_report.md`.

## Lifecycle
1. `game-designer` writes `<ID>_brief.md` with `status: ready_for_builder` (using `TEMPLATE_brief.md`).
2. User starts `milestone-builder` with a 1-line pointer: *"Execute `.agents/handoffs/<ID>_brief.md`."*
3. `milestone-builder` implements strictly inside the brief's scope, runs `./scripts/verify_layer1.sh` (and `./scripts/verify_layer2.sh --scenario=... --archive` when required), writes `<ID>_report.md` with `status: ready_for_review`, and stops at the gate.
4. `game-designer` audits `git diff`, `<ID>_report.md`, Layer 2 captures, and any `docs/playtest_pins/`, then flips `<ID>_report.md` to `verdict: PASS` or `verdict: FIX_REQUIRED` and closes out `docs/ROADMAP.json` + `docs/EVAL_LOG.jsonl` + `.agents/LESSONS.md`.

All active handoffs are automatically surfaced by `./scripts/studio_status.sh` and the Studio Board.
