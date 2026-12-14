---
milestone: M2.1
role: designer_brief
status: ready_for_builder
topology: SINGLE_AGENT
model_tier: high
owner_locks:
  - project.godot
  - src/autoload/event_bus.gd
board_refs:
  - docs/boards/loch_mor_storyboard.board.json
  - docs/boards/feature_compare_lab.board.json
---

# Builder Brief — <Milestone ID>: <Title>

## Execution Strategy Block
- **Topology:** `SINGLE_AGENT` | `SUBAGENT_ASSIST` | `SWARM`
- **Model Tier:** `high` | `high+flash`
- **Ownership Locks:** Coordinator-only files (`project.godot`, `src/autoload/event_bus.gd`, shared `.tscn`)
- **Session Hint:** Fresh session or `/compact` prior to start

## Objective & Scope Fence
- **In Scope:**
  1. ...
- **Strictly Out of Scope (Do NOT pull forward):**
  1. ...

## Authoritative Contracts & Board Decisions
- Specs / ADRs: `docs/SPEC.md` §..., `docs/DECISIONS.md` (`ADR-...`)
- Studio Board decisions applied: (sticky notes / A/B winners / stamps)
- Lessons to watch (`.agents/LESSONS.md`): ...

## Mandatory Verification Gates
1. `./scripts/verify_layer1.sh` exits `0` with zero `SCRIPT ERROR` / `Parse Error`.
2. (If applicable) `./scripts/verify_layer2.sh --scenario=<id> --archive` exits `0` with zero `SHADER ERROR`.
3. Write Builder Handoff Report to `.agents/handoffs/<ID>_report.md` and stop at the gate.
