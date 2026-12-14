---
name: retro-harness
description: Run a monthly or post-wave agent harness retrospective using npm run audit:harness, diff the 5 KPIs against docs/HARNESS_METRICS.md, and propose up to 3 concrete hook, lint, skill, or context promotions.
---

# Retro Harness

Use this skill at the end of a major Wave or on a monthly cadence to measure harness health, catch recurring friction, and promote lessons into deterministic guardrails.

## Inputs

- **Audit window:** Default last 30 days (or since the previous row in `docs/HARNESS_METRICS.md`).
- **Baseline log:** `docs/HARNESS_METRICS.md` (and optional local `ai-audit/metrics-log.md`).
- **Extractor:** `npm run audit:harness` (runs `python3 -I ai-audit/scripts/extract.py`).

## Steps

1. **Run the deterministic extractor (read-only).**
   ```bash
   npm run audit:harness
   ```
   Confirm exit code `0` and verify `ai-audit/01-extract-summary.md` refreshed. Never modify session transcripts.

2. **Collect secondary git metrics.**
   ```bash
   git log --since="30 days ago" --format="%h | %(trailers:key=Agent-Harness,valueonly=true)"
   git log --since="30 days ago" --shortstat --oneline
   ```
   Compute `Agent-Harness` trailer attribution percentage and median commit LOC.

3. **Diff the 5 core KPIs against the latest row in `docs/HARNESS_METRICS.md`.**
   - Post-edit verification rate (`sessions with verify signal / total`, target `>= 90%`)
   - Human correction rate (`correction_turns / human_turns`, target `<= 6%`)
   - True sandbox / permission denials per session (excluding exit-1 disclaimers, target `<= 0.3/sess`)
   - Mega-session / compaction rate (`compactions > 1` or `span > 2d`, target `<= 1/month`)
   - Claude Code startup skill tokens & unused skill ratio (target `<= 3k tok`, `<= 20%` unused)

4. **Inspect the top 3 friction sessions.**
   - Rank sessions by `correction_turns + restarts` and list any new `permission_denials` patterns.
   - Cite exact evidence (`session-id`, `file:line`, or command) without copying any secrets, tokens, or personal emails.

5. **Draft up to 3 concrete promotions (strict determinism hierarchy).**
   - Prefer deterministic enforcement over prose:
     `hook / permission` > `lint / test / CI gate` > `portable skill` > `AGENTS.md / doc rule`.
   - Separate repo-scoped proposals from any `[USER-LEVEL ~/]` config proposals.
   - **Checkpoint:** Present the KPI delta table and the 1–3 proposed promotions to the user and WAIT for explicit approval before editing any repo file, hook, skill, or `~/` configuration.

6. **Log the new measurement row.**
   - After user approval, append the new dated row to Section 4 of `docs/HARNESS_METRICS.md` (and `ai-audit/metrics-log.md` if present).
   - Verify zero secrets or emails were written:
     ```bash
     grep -rnE "sk_|ghp_|AKIA|Bearer |@gmail\.|@devclarity\." docs/HARNESS_METRICS.md || true
     ```

7. **Self-improvement check.**
   - If the extractor missed a new friction class (e.g. a new false-positive denial string or harness log format), record a follow-up note to tighten `ai-audit/scripts/extract.py` or this skill on the next cycle.

## Output

- **KPI Delta Table:** Previous row vs current run vs 30-day target across all 5 KPIs + 2 git health signals.
- **Top 3 Friction Findings:** Concise bullet list with `session-id` / `file:line` citations.
- **Proposed Promotions (max 3):** Scoped (`Repo` vs `[USER-LEVEL ~/]`), ranked by determinism, with acceptance criteria.

## Anti-Patterns

- Proposing 10+ vague prose rules instead of 1–3 high-leverage deterministic hooks or lint guards.
- Editing `~/.claude/` or `~/.gemini/` without explicit user approval at Step 5.
- Counting Antigravity's generic exit-code-1 sandbox disclaimer as a real permission denial.
- Copying raw secrets, API keys, or personal email addresses from session logs into `docs/HARNESS_METRICS.md`.
- Skipping the baseline comparison and reporting raw numbers without deltas.
