# Phase 1 — Deterministic Extraction Summary

**Audit Date:** 2026-12-01 (Window: last 30 days)  
**Observed Session Range (UTC):** `2026-11-21T18:25:57Z` → `2026-12-01T16:51:45Z`  
**Extractor:** `ai-audit/scripts/extract.py` (stdlib-only, deterministic, secrets redacted)

## 1. Corpus Overview

| Metric | Value |
|---|---:|
| Total Top-Level Sessions | **31** |
| — Antigravity | 22 |
| — Claude Code | 9 |
| Total Human Turns | 204 |
| Total Tool Calls | 6644 |
| Total Tool Errors | 232 |
| Total Permission Denials | 41 |
| Total Correction Turns | 27 |
| Total Restarts | 8 |
| Total Compactions | 14 |
| Total Subagent / Swarm Calls | 200 |
| Sessions with Verify Signal after Last Edit | 14 / 31 |

## 2. Top 10 Sessions by `correction_turns + restarts`

| Rank | Session ID | Harness | Corrections | Restarts | Total | Human Turns | Errors | Title / First Prompt |
|---:|---|---|---:|---:|---:|---:|---:|---|
| 1 | `3b9cc684` | antigravity | 5 | 1 | **6** | 23 | 51 | Multiplayer Fantasy Extraction Game Scaffold |
| 2 | `dd662fbb` | antigravity | 4 | 1 | **5** | 18 | 31 | Game Playtest Feedback and Review |
| 3 | `9a36d72c` | claude_code | 3 | 0 | **3** | 15 | 1 | Homestead management app analysis |
| 4 | `da48cac4` | antigravity | 1 | 2 | **3** | 8 | 13 | Post-Wave-6 Swarm Build Plan |
| 5 | `fd7dd907` | antigravity | 3 | 0 | **3** | 5 | 2 | Procedura Codebase Diagnostic Swarm |
| 6 | `130593e0` | claude_code | 2 | 0 | **2** | 18 | 0 | Next Meshy model batch |
| 7 | `03d9c8f4` | antigravity | 1 | 1 | **2** | 9 | 34 | Three.js Dungeon Crawler Architecture Overhaul |
| 8 | `925b24a1` | antigravity | 1 | 1 | **2** | 6 | 1 | Wave 4 Antigravity Swarm Plan |
| 9 | `f1331986` | antigravity | 2 | 0 | **2** | 5 | 20 | Tracking Playtest Game Logs And Stats |
| 10 | `6ad8cdfa` | antigravity | 1 | 0 | **1** | 22 | 5 | Gemini Neon Limit Reset |

## 3. Top 10 Most-Used Skills (in Window)

| Rank | Skill | Invocations |
|---:|---|---:|
| 1 | `native_swarm` | 6 |
| 2 | `swarm_pane` | 6 |
| 3 | `meshy` | 3 |
| 4 | `conversations` | 1 |
| 5 | `run-workflow` | 1 |
| 6 | `anthropic-skills:docs` | 1 |
| 7 | `claude-api` | 1 |

## 4. Never-Used Skills (128 of 133 unique scoped skills)

- **user** (31): `agy-customizations`, `antigravity-guide`, `artifact-emulator`, `automation`, `built-in-browser`, `call-grade`, `chrome-browser`, `computer-use`, `daily-standup`, `deal-cycle-tasks`, `deep-research`, `docx`, `executive-email`, `executive-writing`, `generative_ui`, `google-workspace`, `import-memory`, `mcp-app-development`, `migrate-agent-settings`, `migrate-workflows`, `morning`, `pdf`, `permissioned-github`, `plugin`, `pptx`, `skill-creator`, `swarm_monitor`, `swarm_narrator`, `ui-plugin-navigation`, `work-retro` *(+1 more — see `ai-audit/inventory.json`)*
- **plugin** (97): `30-seconds-to-context`, `add-client-skill-to-index`, `add-time-off`, `agent-browser`, `ai-engineer-linkedin-search`, `analyze-survey`, `analyze-training-feedback`, `assessment-analyze-recommendations`, `assessment-synthesize-findings`, `assessment-tag-notes`, `brainstorming`, `build-assessment-agenda`, `build-proposed-schedule`, `building-engagement-maps`, `business-context`, `case-study`, `company-research`, `contribute-plugin`, `dc-worksheet`, `de-cringe-writing`, `demo-kit-audit`, `demo-kit-create`, `designing-ai-workflows`, `diagnosing-superpowers`, `directed-effort`, `directed-effort-generate-starter-skill`, `directed-effort-goal`, `directed-effort-prep-session`, `directed-effort-review-wrap-up`, `directed-effort-update` *(+67 more — see `ai-audit/inventory.json`)*

## 5. Inventory Breakdown (`ai-audit/inventory.json`)

| Scope | Kind | Count |
|---|---|---:|
| nested | context_file | 1 |
| plugin | hook | 2 |
| plugin | plugin | 44 |
| plugin | skill | 311 |
| repo | agent | 2 |
| repo | config | 1 |
| repo | context_file | 6 |
| repo | memory | 2 |
| repo | settings | 1 |
| user | context_file | 1 |
| user | mcp_server | 1 |
| user | settings | 1 |
| user | skill | 46 |
