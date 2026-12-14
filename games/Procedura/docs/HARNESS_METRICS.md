# Procedura — Harness Metrics & Measurement Log

> **Cadence:** Monthly (or after each major Wave) via `npm run audit:harness` (`python3 -I ai-audit/scripts/extract.py`).
> **Skill:** `.agents/skills/retro-harness/SKILL.md`
> **Secrets Policy:** Never record API keys, tokens, credentials, or personal email addresses in this file.

## 1. KPI Baseline & 30-Day Targets

Audit window for baseline: `2026-11-01` → `2026-12-01` (31 top-level sessions: 22 Antigravity + 9 Claude Code; 115 git commits).

| # | KPI | `2026-12-01` Baseline | 30-Day Target | Data Source |
|---|---|---:|---:|---|
| 1 | **Post-edit verification rate** (`sessions with verify signal / total`) | `14 / 31` (**45.2%**) | **≥ 90%** | `ai-audit/01-extract-summary.md` |
| 2 | **Human correction rate** (`correction_turns / human_turns`) | `27 / 204` (**13.2%**) | **≤ 6%** | `ai-audit/01-extract-summary.md` |
| 3 | **True sandbox / permission denials per session** (excl. exit-1 disclaimers) | `~50 / 31` (**1.6/sess**) | **≤ 0.3/sess** | `extract.py` (filtered) |
| 4 | **Mega-session / compaction rate** (`compactions > 1` or `span > 2d`) | `5` multi-compact · `14` total | **≤ 1/month** | `ai-audit/index.json` |
| 5 | **Claude Code startup skill tokens & unused ratio** | `~24k tok` · `123/128` (96.1%) | **≤ 3k tok** · `≤ 20%` | `ai-audit/inventory.json` |

### Secondary Code-Health & Attribution Signals

| Metric | `2026-12-01` Baseline | 30-Day Target | How to Measure |
|---|---:|---:|---|
| **Median commit size (LOC)** | `1,172 LOC` | `≤ 450 LOC` | `git log --since="30 days ago" --shortstat` |
| **Explicit agent commit attribution** | `24.3%` | `≥ 90%` | `git log --since="30 days ago" --grep="Agent-Harness:"` |
| **Broken active doc references** | `7` | `0` | Reference-check scan across active `docs/**/*.md` |
| **Test suite pass integrity** | `74` files · `0` skipped | `≥ 76` files · `0` skipped | `npm run test` |

---

## 2. Commit Trailer Standard

Every agent-authored commit in Procedura MUST include a git trailer identifying the harness that produced the commit so defect, revert, and commit-size metrics stay 100% attributable across harnesses:

```text
<type or Rank #N>: <concise imperative summary>

Agent-Harness: antigravity
```

Allowed values for `Agent-Harness`:
- `Agent-Harness: antigravity` — commits authored in Antigravity (including `/swarm` workers)
- `Agent-Harness: claude-code` — commits authored in Claude Code (including subagents/worktrees)
- `Agent-Harness: human` — optional for purely manual commits

Verify attribution over the last 30 days:

```bash
git log --since="30 days ago" --format="%h %s | %(trailers:key=Agent-Harness,valueonly=true)"
```

---

## 3. Monthly `npm run audit:harness` Workflow

1. Run the deterministic read-only extractor from repo root:
   ```bash
   npm run audit:harness
   ```
   *(Invokes `python3 -I ai-audit/scripts/extract.py` and writes refreshed summaries into gitignored `ai-audit/`.)*
2. Invoke the portable skill `.agents/skills/retro-harness/SKILL.md` to compare the 5 KPIs against the latest row in Section 4 below.
3. Inspect the top 3 friction sessions (`correction_turns + restarts`) and any new `permission_denials`.
4. Promote at most **3 concrete improvements** per cycle in strict determinism order:
   `hook / permission` > `lint / test / CI gate` > `portable skill` > `AGENTS.md / doc rule`.
5. Append a new dated row to Section 4 (and mirror into local `ai-audit/metrics-log.md` if present).

---

## 4. Historical Metrics Log

| Date | Window | Sessions (AGY/CC) | Verify Rate | Correction Rate | True Denials/Sess | Multi-Compact | CC Startup Tok | Median Commit LOC | Trailer Attribution | Notes |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `2026-12-01` | 30d | `31` (`22`/`9`) | `45.2%` | `13.2%` | `1.6` (`~50`) | `5` (`14` total) | `~24k` | `1,172` | `24.3%` | Initial Phase 1–7 baseline audit (`10 L0 · 17 L1 · 1 L2`). |
