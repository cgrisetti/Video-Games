## Summary

Implements the repo-scoped **Agent & Harness Design Plan** (12 ranked commits on `ai-harness/2026-12-02`) from the 30-day Procedura AI harness audit (`2026-11-01` → `2026-12-01`).

### Ranked Changes
1. **Rank #1:** Harden secrets, permissions, and GitHub identity guards (`.claude/settings.json`, `scripts/hooks/check-github-identity.sh`, `scripts/hooks/pre-push`, `.env.example`)
2. **Rank #2:** Create harness-neutral root `AGENTS.md` index (<60L), `CLAUDE.md` pointer, shared `docs/TESTING.md`, and VFX primitive ban in `docs/context/STYLE_AND_FEEL.md`
3. **Rank #3:** Enforce pre-release boot gate (`verify:boot`, `verify:release`), `scripts/tsconfig.json` in `typecheck`, `render.yaml` test gate, `Stop` hook, and quiet `[MATCH_TELEMETRY]` test stdout
4. **Rank #5:** Restore doc truth, archive stale Wave 4 plans into `docs/context/archive/`, scrub personal email at `SWARM_EXECUTION_PLAN.md:29`, fix broken refs, and add TOCs to all active docs >100 lines
5. **Rank #6:** Add workspace `art-source/inbox/` and Meshy temp-script `.gitignore` rules
6. **Rank #7:** Automate architectural fitness guards (`tools/lint-guards.mjs`), `.glb`/portrait size budgets (`tools/check-deck-assets.mjs`), headless bot pacing invariants (`PacingInvariants.test.ts`), and `.github/workflows/ci.yml`
7. **Rank #8:** Add hot-file anchor maps (`server/AGENTS.md`, `client/AGENTS.md`), extract `server/src/game/snapshotBuilder.ts` (-216L from `GameRoom.ts`), and add `EntityHelpers.test.ts` + `SharedContracts.test.ts`
8. **Rank #9:** Establish monthly harness measurement (`docs/HARNESS_METRICS.md`) and `.agents/skills/retro-harness/SKILL.md`
9. **Rank #10:** Package portable `ship-to-render`, `codebase-gap-audit` skills, and `docs/SPEC_TEMPLATE.md`
10. **Rank #11:** Package portable `import-character-glb`, `meshy-procedura-asset`, and `hero-aaa-polish` skills
11. **Rank #12:** Package portable `playtest-telemetry-review` and `narrator-audio` skills
12. **Rank #13:** Document fresh-session, worktree-isolation, and parallel `/swarm` habits in `docs/SESSION_HYGIENE.md`

### Verification (All PASS)
- `npm run typecheck` — exit 0 (`server`, `client`, `scripts`)
- `npm run lint:guards` — `OK (145 runtime/style files checked; as-unknown-as=36/36)` (0 warnings)
- `npm run check:deck-assets:strict` — 16/16 texture sets, 46/46 GLBs <= 4.5 MiB, 11/11 portraits <= 300 KiB
- `npm run test` — exit 0 (`MATCH_TELEMETRY_LINES=0`, `PacingInvariants: ok`)
- `npx tsx shared/__tests__/SharedContracts.test.ts` — `PASS`
- `npm run build` — exit 0
- `npm run verify:boot` — `PASS in 429ms`
