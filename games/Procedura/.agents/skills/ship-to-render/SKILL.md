---
name: ship-to-render
description: Run the verified Procedura release workflow with full verify:release checks, untracked asset hygiene, cgrisetti GitHub identity verification, Agent-Harness commit trailer, and user-confirmed push to main for Render auto-deploy.
---

# Ship to Render

Use this skill whenever preparing a commit or push to `main` that triggers a Render production deployment for Procedura.

## Inputs

- **Commit summary:** Concise imperative commit message (or auto-derived from the staged diff).
- **Target branch:** `main` (auto-deploys to Render on push).
- **Harness identity:** `antigravity` or `claude-code` for the `Agent-Harness:` commit trailer.

## Steps

1. **Inspect workspace hygiene.**
   ```bash
   git status --short
   ```
   Confirm that none of the following are staged or accidentally tracked: `.env`, `.env.*`, `art-source/`, `*_meshy.sh`, `meshy_batch_*.sh`, or `ai-audit/`.

2. **Run the full deterministic release gate.**
   ```bash
   npm run verify:release
   ```
   This executes `typecheck`, `lint:guards`, `test`, `build` (including `check:deck-assets:strict`), and `verify:boot`. Stop immediately on any non-zero exit and fix the root cause before proceeding.

3. **Verify GitHub and Git identity (`cgrisetti/procedura`).**
   ```bash
   node scripts/hooks/check-git-identity.mjs
   ```
   If `gh` is switched to another account, stop and instruct the user to run `gh auth switch --user cgrisetti`.

4. **Stage explicit paths and commit with trailer.**
   - Stage only intended files (`git add <path1> <path2>` — NEVER `git add -A`).
   - Verify staged file list contains zero forbidden paths:
     ```bash
     git diff --cached --name-only | grep -E "^(\.env|art-source/|ai-audit/|.*_meshy\.sh)" && exit 1 || echo "STAGED_OK"
     ```
   - Commit with the standardized trailer:
     ```bash
     git commit -m "<summary>" -m "Agent-Harness: <antigravity|claude-code>"
     ```

5. **Checkpoint (Mandatory Push Gate):**
   Present to the user:
   - `git show --stat HEAD` (commit SHA + changed files)
   - Verification pass table (`typecheck`, `lint:guards`, `test`, `build`, `verify:boot`, `check-git-identity`)
   - Exact push command (`git push origin main`)
   WAIT for explicit user confirmation before executing `git push`.

6. **Push and note Render deploy verification.**
   - After explicit confirmation, run `git push origin main`.
   - Report the Render health endpoint for post-deploy verification: `https://procedura-ypo5.onrender.com/api/health`.

7. **Self-improvement check.**
   - If a release failed post-push or a new untracked-file hazard appeared, record a candidate check to add to `tools/lint-guards.mjs`, `tools/verify-boot.mjs`, or this skill during the next `retro-harness` run.

## Output

- **Commit SHA** and subject line.
- **Verification Table** with exit codes for every `verify:release` step.
- **Push / Deploy Status** (pushed SHA + `https://procedura-ypo5.onrender.com/api/health`).

## Anti-Patterns

- Running `git push origin main` autonomously without explicit user confirmation at Step 5.
- Using `git add -A` or `git add .` (risks sweeping temporary `*_meshy.sh` scripts or `.env`).
- Claiming a release is verified after running only `npm run build` while skipping `npm run test` or `npm run verify:boot`.
- Pushing while `gh auth status` is pointed at a work account instead of `cgrisetti`.
- Retrying a legitimate `tsc` or test failure outside the sandbox instead of fixing the code error.
