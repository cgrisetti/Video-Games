# AGENTS.md — A Riddle in Mist (Active Development Rules)

## Authoritative Contracts & Factory Workflow
1. Treat `docs/VISION.md`, `docs/SPEC.md`, `docs/TECH_DESIGN.md`, `docs/DECISIONS.md`, `.agents/factory.yaml`, and `.agents/LESSONS.md` as authoritative—read `.agents/LESSONS.md` before coding any sub-milestone.
2. **ADR & Schema Discipline:** Record every new architectural or design trade-off in `docs/DECISIONS.md` with rationale. Keep static content in typed Godot `.tres` `Resource` schemas (`data/`) and mutable runtime progression in versioned JSON (`schema_version`).
3. **Strictly Typed GDScript 2.0:** Honor all `project.godot` strict typing gates (`untyped_declaration=2`, `unsafe_*=2`, `exclude_addons=true`) with zero `SCRIPT ERROR`, `Parse Error`, or `SHADER ERROR` tolerance.
4. **Dual-Layer Verification Gates:** Every sub-milestone must pass Layer 1 (`./scripts/verify_layer1.sh`: `--headless --path . --import` + GUT `9.7.x` suite) before handoff, and Layer 2 (`./scripts/verify_layer2.sh`: windowed `--fixed-fps 60` replay/telemetry/PNG capture) whenever visual, framing, or end-to-end milestone gates apply.
5. **Single-Milestone Stop-Gates:** Execute strictly one scoped sub-milestone at a time (following `.agents/factory.yaml` topology and ownership locks), stop at the gate with a Builder Handoff Report + 2-minute Gamepad/KB+M playtest checklist, and wait for explicit sign-off before advancing.
6. **Closed-Loop Learning:** Promote every Designer `FIX REQUIRED` audit catch or playtest bug into a GUT regression test and a concise invariant in `.agents/LESSONS.md`.
