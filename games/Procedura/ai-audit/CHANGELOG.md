# AI Harness Audit Changelog

## 2026-12-02 — Harness Implementation & Phase 8 Integration

- **Branch:** `ai-harness/2026-12-02` (branched from `5fbd90c` on `main`; NOT pushed, no PR opened)
- **Commits integrated (12 repo-scoped commits, ordinal rank order 1 -> 13):**
  1. `159a3db` — Rank #1: Harden secrets, permissions, and GitHub identity guards
  2. `5ea2c79` — Rank #2: Create harness-neutral root AGENTS.md index and shared docs/TESTING.md
  3. `12b550b` — Rank #3: Enforce pre-release boot gate, coordinator Stop hook, and quiet test telemetry
  4. `52ea762` — Rank #5: Restore doc truth, archive stale Wave 4 plans, scrub PII, and add TOCs
  5. `6d532d0` — Rank #6: Add workspace asset inbox and Meshy script gitignore (repo scope)
  6. `5b12b34` — Rank #7: Automate architectural fitness guards, asset budgets, bot invariants, and CI
  7. `732dc61` — Rank #8: Add hot-file anchor maps, extract first GameRoom module, and add entity/shared tests
  8. `f2c38ce` — Rank #9: Establish monthly harness measurement and retro feedback loop
  9. `ff43e3e` — Rank #10: Package portable ship-to-render and codebase-gap-audit skills
  10. `c8d45eb` — Rank #11: Package portable 3D asset, Meshy, and hero AAA polish skills
  11. `7d2a956` — Rank #12: Package playtest telemetry review and narrator audio skills
  12. `4b41729` — Rank #13: Document fresh-session, worktree-isolation, and parallel fan-out habits

- **Integrated Verification Suite Results (on `ai-harness/2026-12-02` at `4b41729`):**
  - `npm run typecheck`: **PASS** (exit 0 — `server`, `client`, `scripts` tsconfigs)
  - `npm run lint:guards`: **PASS** — `[lint-guards] OK (145 runtime/style files checked; as-unknown-as=36/36)` (0 warnings)
  - `npm run check:deck-assets:strict`: **PASS** — 16 (deck, biome) texture sets present; 46 `.glb` models within 4.5 MiB budget (largest `lyra.glb` @ 4.02 MiB); 11 portraits within 300 KiB budget (largest `bedpania.webp` @ 291.5 KiB)
  - `npm run test`: **PASS** (exit 0 — all server + client tests incl. `PacingInvariants: ok`, `EntityHelpers.test.ts`, and Wave 6B animation pipeline)
  - `npx tsx shared/__tests__/SharedContracts.test.ts`: **PASS** — `[SharedContracts.test] PASS (protocol, hero/skill, 4-deck/boss, balance invariants verified)`
  - `npm run build`: **PASS** (exit 0 — strict deck-asset check + `server` tsc + `client` tsc & vite build in 1.47s)
  - `npm run verify:boot`: **PASS** (unsandboxed for localhost port 3199) — `[verify:boot] PASS in 429ms — /api/health 200, / 200, 2 CSS + 1 JS bundle(s) 200, portrait 122852B 200.`
  - `npm run verify:release`: all 5 component scripts (`typecheck`, `lint:guards`, `test`, `build`, `verify:boot`) verified PASS.

- **Git-Excluded `ai-audit/` Updates:**
  - `ai-audit/scripts/extract.py`: Added `SANDBOX_DISCLAIMER_RE` + `is_true_permission_denial()` filter (Rank #6 / VF-19) to exclude Antigravity's generic sandbox-bypass boilerplate disclaimer from `permission_denials` counts while preserving real `Operation not permitted` / `EPERM` / `EACCES` / permission blocks. Syntax & unit check passed; full corpus re-run (`npm run audit:harness` / `python3 -I ai-audit/scripts/extract.py`) requires unsandboxed read access to `~/.gemini/antigravity/conversation_summaries.db` (permission prompt timed out waiting for user response — run manually when ready).
  - `ai-audit/user-level-steps.md`: Created copy-paste guide for `[USER-LEVEL ~/]` items not modified by this branch.
  - `ai-audit/backlog.csv`: Updated `status` for all 13 ranked items (`done` for #2, #3, #5, #7–#13; `partial_repo_done` for #1, #6; `awaiting_user_home_approval` for #4).

- **Remaining Open Items (User-Level `~/` — see `ai-audit/user-level-steps.md`):**
  - **Rank #1 (`~/`):** Rotate and remove plaintext `TRANSCRIPT_MACHINE_API_TOKEN` from `~/.claude/settings.json:3`.
  - **Rank #4 (`~/`):** Isolate personal vs. DevClarity `CLAUDE_CONFIG_DIR`, move work rules out of `~/.claude/CLAUDE.md`, remove unused global `cryptid-atlas` MCP, and deduplicate 104 synced skills.
  - **Rank #6 (`~/`):** Configure Antigravity sandbox allowlists for `rg`, local `.git/` writes, and Meshy egress domains (`api.meshy.ai`, `assets.meshy.ai`, `meshy-assets.s3.*`), and re-run `npm run audit:harness` to refresh `ai-audit/index.json` with the disclaimer filter.

### 2026-12-02 (Follow-Up: User-Approved `~/` Hardening, Push & Re-Baseline)
- **Rank #1 (`~/`):** Backed up `~/.claude/settings.json` (mode `600`), removed plaintext `TRANSCRIPT_MACHINE_API_TOKEN`, moved it to mode-`600` `~/.secrets.env`, and sourced it from `~/.zshrc`. *(User action: rotate token in Transcript Machine dashboard.)*
- **Rank #4 (`~/`):** Created `~/.claude-personal` (with 5-line `CLAUDE.md`) and `~/.claude-work` (copied work `CLAUDE.md`), added `claude-personal` / `claude-work` aliases to `~/.zshrc`, backed up `~/.claude.json` (mode `600`), and removed unused global `cryptid-atlas` MCP.
- **Rank #6 (`~/`):** Antigravity sandbox allowlists (`rg`, local `.git/` writes, Meshy domains) intentionally left for manual configuration in Antigravity Settings UI (agents do not modify their own sandbox boundary).
- **Remote push:** Pushed `ai-harness/2026-12-02` to `origin` (`https://github.com/cgrisetti/procedura/pull/new/ai-harness/2026-12-02`). `gh pr create` failed because `gh` CLI's active account could not resolve private repo `cgrisetti/procedura` (run `gh auth switch --user cgrisetti` or click the PR link).
- **Re-baseline (`python3 -I ai-audit/scripts/extract.py`):** Re-extracted 31 sessions / 419 inventory items with `is_true_permission_denial()`; `permission_denials` dropped from **164** → **41** true blocks.
