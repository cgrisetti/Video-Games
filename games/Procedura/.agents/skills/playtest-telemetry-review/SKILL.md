---
name: playtest-telemetry-review
description: Analyze Procedura match telemetry logs and run deterministic headless bot pacing sims against TUNING_THRESHOLDS to diagnose balance, objective contestation, and Act 1-3 pacing drift.
---

# Playtest Telemetry Review

Use this skill after live playtests, Render match log exports, or balance/AI changes to verify Act 1–3 pacing (`0:00` / `2:30` / `8:30`), objective contestation, and World Boss TTK before shipping tuning changes.

## Inputs

- **Telemetry source:** One or more `[MATCH_TELEMETRY]` JSON lines from Render/local logs, OR a balance change to validate via headless sims.
- **Target decks/heroes:** Default all 4 decks (`emerald_weald`, `ironpeak_delve`, `frostpeak_spire`, `sunken_empire`) and 4-bot matches.

## Steps

1. **Run deterministic headless baseline simulations.**
   ```bash
   npx tsx server/src/__sim/pacing.sim.ts 1 garrik
   npx tsx server/src/__sim/wave6Telemetry.sim.ts 2
   ```
   *(If debugging a specific unit test's telemetry payload, run with `LOG_MATCH_TELEMETRY=1` — never remove the `NODE_ENV !== 'test'` guard in `server/src/telemetry/MatchTelemetryRecorder.ts`.)*

2. **Evaluate telemetry against `TUNING_THRESHOLDS` (`server/src/telemetry/diagnostics.ts`).**
   Check every threshold and flag breaches:
   - `act2DeadAirPct`: `15% - 35%`
   - `objectiveContestRate`: `50% - 100%` (treat `0%` as a `P0` AI/pacing defect)
   - `bannerFlipsCount`: `2 - 10 flips`
   - `zeppelinInterruptsCount`: `1 - 5 interrupts`
   - `payloadSizeBytes`: `<= 48 KB`
   - **Spawn & Act Invariants:** Zero 1-hit AI/hero deaths in the first `15s`, smooth Act 1–3 level/gold progression, and consistent World Boss TTK across all 4 decks.

3. **Isolate root cause with `file:line` evidence.**
   - Inspect `shared/balance/` constants, `server/AGENTS.md` (AI/bot hooks & combat sections in `GameRoom.ts`), and `server/src/telemetry/diagnostics.ts`.
   - Distinguish bot-AI pathing bugs from core hero/enemy stat imbalances before proposing number tweaks.

4. **Checkpoint (Tuning Approval Gate):**
   Present a before-table of breached metrics, root-cause `file:line` citations, and proposed parameter or AI edits. WAIT for user approval before modifying `shared/balance/` or `server/src/` gameplay tuning.

5. **Re-run sims and test suite to verify before/after delta.**
   ```bash
   npx tsx server/src/__sim/wave6Telemetry.sim.ts 2
   npm run test
   ```
   Confirm `TacticalPacingOverhaul.test.ts` and `WorldBosses.test.ts` pass with `0` regressions and the breached KPIs move inside target bounds.

6. **Self-improvement check.**
   - If a live playtest exposed a failure mode that unit tests missed (e.g., spawn-zone 1-hit deaths or `objectiveContestRate === 0`), promote it into a permanent headless invariant test in `server/src/__tests__/`.

## Output

- **Telemetry Diagnostic Table:** Measured value vs `TUNING_THRESHOLDS` target vs status (`PASS`/`WARN`/`FAIL`).
- **Root-Cause Summary:** Exact `file:line` pointers for any breached threshold.
- **Before/After Sim Delta** (when tuning edits are applied) + `npm run test` receipt.

## Anti-Patterns

- Shipping balance or AI changes based on unit tests alone without running `wave6Telemetry.sim.ts`.
- Un-gating `[MATCH_TELEMETRY]` stdout in `MatchTelemetryRecorder.ts` (dumps 17 KB JSON per test and truncates failure logs).
- Tuning 5+ balance knobs simultaneously without measuring before/after deltas on fixed seeds.
- Ignoring `objectiveContestRate: 0` or first-15s spawn deaths because the match still reached `finished`.
