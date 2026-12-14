# Lens 5 — Context Bloat and Drift

- finding: Duplicate synced Claude skill/plugin directories load 352 skills (~24k description tokens, 346 uninvoked, 104 duplicated across two accounts) at startup and cause account-identity confusion.
  evidence:
    - 9a36d72c-9ccb-4219-bd6b-64ac26e7976c 2026-11-27T04:15:56Z "I said earlier that this session runs under your DevClarity account. Your CLAUDE.md says to go by the plugin path instead."
    - 9a36d72c-9ccb-4219-bd6b-64ac26e7976c 2026-11-27T04:15:56Z "This session's path is account `e764e3c2…`, not the DevClarity `a2a4ae48…`/`ff8d9379…`, so by your rule **this is not the DevClarity session.**"
  frequency: 31 / 31
  cost: ~24k startup tokens/session (328 duplicate entries from 2 synced UUIDs) plus 13 turns of wrong-account gating in 9a36d72c (722k max context)
  root_cause: harness config
  fix: Isolate personal (`e764e3c2…`) and DevClarity (`ff8d9379…`) profiles with separate `CLAUDE_CONFIG_DIR` directories and prune unused synced plugin skills.
  target: ~/.claude/settings.json

- finding: Recycling multi-day sessions across unrelated features via `/compact` pushes 18/31 sessions past 200k tokens, 11/31 past 400k, and triggers 14 compactions.
  evidence:
    - c0934c6d-4de5-4b13-94d2-2f741f03955d 2026-11-24T04:05:33Z "/compact"
    - c0934c6d-4de5-4b13-94d2-2f741f03955d 2026-11-24T04:07:08Z "# Legends of Procedura — Hero Implementation: Sister Bedpania (Hero #5)"
    - 03d9c8f4-e47d-4926-819f-c1f906db039d 2026-11-24T04:23:04Z "/compact"
  frequency: 7 / 31
  cost: 14 compactions and 8 restarts across 7 compacted sessions (up to 558k–722k context tokens and 746–1,020 tool calls per thread)
  root_cause: habit
  fix: Start a fresh session per distinct hero, overhaul, or swarm wave instead of running `/compact` to reuse a multi-day thread.
  target: habit

- finding: Monolithic files (`server/src/GameRoom.ts` at 11,091 lines, `client/src/main.ts` at 3,052, `design-system.css` at 5,973) force 534 chunked re-reads and post-compaction edit mismatches.
  evidence:
    - 03d9c8f4-e47d-4926-819f-c1f906db039d 2026-11-24T19:57:51Z "Encountered error in step execution: target content not found in the file; the Target must exactly match existing file text, including whitespace"
    - 3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T22:55:36Z "Encountered error in step execution: target content not found in the file; the Target must exactly match existing file text, including whitespace"
  frequency: 8 / 31
  cost: 368 reads of GameRoom.ts (137x in 03d9c8f4, 85x in dd662fbb, 48x in 3b9cc684), 116 of main.ts, plus 19 edit-target retries
  root_cause: codebase
  fix: Split `server/src/GameRoom.ts` into domain modules (combat, draft/tiles, objectives, telemetry) under 800 lines each so agents read cohesive files once.
  target: server/src/GameRoom.ts

- finding: Test runs log 17 KB `[MATCH_TELEMETRY]` JSON payloads to stdout, overflowing tool output buffers and truncating test diagnostics across 6 long sessions.
  evidence:
    - da48cac4-96de-42be-9abe-5cf0e3c4a266 2026-11-27T04:57:56Z "The tool's output was truncated due to being too long."
    - 3ea3ffe1-129a-4b6e-89f9-f9ce2416dc86 2026-11-24T20:04:23Z "The tool's output was truncated due to being too long."
  frequency: 6 / 31
  cost: 9 truncated test runs (>6,220 bytes dropped each) requiring extra re-runs or log file reads to inspect assertion failures
  root_cause: codebase
  fix: Gate `console.log('[MATCH_TELEMETRY] ...')` behind `process.env.LOG_MATCH_TELEMETRY === '1'` so `npm test` does not spam 17 KB JSON blobs.
  target: server/src/telemetry/MatchTelemetryRecorder.ts

- finding: Agents ignore prose instructions to "never dump whole files" and `cat` four `docs/context/*.md` files (~11k tokens) at once, while 45.9k tokens of repo context lack a concise index.
  evidence:
    - 41545559-47fd-4bde-a65d-a39481b84b19 2026-11-25T19:43:18Z "Use grep for symbols and read only targeted line ranges (never dump whole files >400 lines)."
    - 41545559-47fd-4bde-a65d-a39481b84b19 2026-11-25T19:43:18Z "cat docs/context/CONFLICT_RESOLUTIONS.md docs/context/DESIGN_BIBLE.md"
    - df368844-6a33-4a6f-81e3-a91519999e93 2026-11-25T19:43:18Z "cat docs/context/CONFLICT_RESOLUTIONS.md docs/context/DESIGN_BIBLE.md"
  frequency: 3 / 31
  cost: ~11k wasted context tokens per audit worker and extra output-file reads when full `docs/context/` dumps overflow output limits
  root_cause: hook/permission
  fix: Add a `PreToolUse` Bash hook denying `cat` on `docs/context/*` (or files >100 lines) and point agents to targeted `grep`/`read_file` ranges.
  target: .claude/settings.json

- finding: Agents repeatedly invoke sandbox-blocked `rg` late in long sessions and after `/compact`, ignoring prompt-level warnings and wasting tool turns.
  evidence:
    - c0934c6d-4de5-4b13-94d2-2f741f03955d 2026-11-24T04:07:33Z "zsh:1: operation not permitted: rg"
    - 3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T19:45:34Z "zsh:1: operation not permitted: rg"
    - dd662fbb-6e21-4b09-808d-f93ac5665c41 2026-11-22T05:08:09Z "zsh:1: operation not permitted: rg"
  frequency: 7 / 31
  cost: 8 failed search turns across 7 sessions requiring immediate fallback to `grep`
  root_cause: hook/permission
  fix: Add a `permissions.deny` entry for `Bash(rg *)` in `.claude/settings.json` so blocked `rg` invocations are rejected deterministically without a sandbox round-trip.
  target: .claude/settings.json

- finding: Enforcing personal-vs-work GitHub identity (`cgrisetti` vs `Clay4DevClarity`) only via `~/.claude/CLAUDE.md` prose stalls late-session commits and pushes after 550k–660k tokens.
  evidence:
    - f307f202-c3bd-4be8-a399-14ebc86b3f35 2026-11-23T04:58:56Z "I stopped before committing: the active `gh` account is your work one, and your rule says to stop"
    - d78044ee-cea0-43a1-a06b-c1768645ce1b 2026-11-26T07:02:58Z "switch to cgrisetti in gh"
  frequency: 3 / 31
  cost: 2–3 extra human turns per release to pause, verify identity, and run `gh auth switch --user cgrisetti`
  root_cause: hook/permission
  fix: Add a `PreToolUse` hook on `Bash(git push*)` and `Bash(gh *)` that checks active `gh` user against the repo remote owner and blocks mismatches.
  target: .claude/settings.json
