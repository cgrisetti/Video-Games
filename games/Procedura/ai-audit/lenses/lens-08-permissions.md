# Lens 8 — Permission Friction and Safety

- finding: Ripgrep (`rg`) is blocked inside the Antigravity sandbox (`operation not permitted: rg`), forcing agents to fail and fall back to `grep` or built-in search.
  evidence:
    - 03d9c8f4-e47d-4926-819f-c1f906db039d 2026-11-22T14:38:23Z "zsh:1: operation not permitted: rg"
    - 6ad8cdfa-3fe2-4283-8d96-11ec43fdf620 2026-11-23T20:31:21Z "zsh:1: operation not permitted: rg"
    - e623f5c5-5a1f-4b3c-8d16-8edcee607414 2026-12-01T15:58:16Z "zsh:1: operation not permitted: rg"
  frequency: 7 / 31
  cost: 8 failed tool calls and fallback retries across 7 sessions (~2-3 minutes total)
  root_cause: harness config
  fix: Allowlist the `rg` binary path in Antigravity's sandbox execution profile, or add a workspace rule directing agents to use `grep` instead of `rg`.
  target: ~/.gemini/antigravity/settings.json

- finding: Antigravity's sandbox blocks writes to `.git/index.lock` and `.git/FETCH_HEAD`, causing safe local `git add`, `git commit`, `git fetch`, and `git cherry-pick` commands to fail until retried with `BypassSandbox`.
  evidence:
    - 03d9c8f4-e47d-4926-819f-c1f906db039d 2026-11-24T20:51:32Z "fatal: Unable to create '/Users/claygrisetti/Projects/Video-Games/games/Procedura/.git/index.lock': Operation not permitted"
    - 6ad8cdfa-3fe2-4283-8d96-11ec43fdf620 2026-11-23T22:56:36Z "fatal: Unable to create '/Users/claygrisetti/Projects/Video-Games/games/Procedura/.git/index.lock': Operation not permitted"
    - da48cac4-96de-42be-9abe-5cf0e3c4a266 2026-11-27T00:43:55Z "error: cannot open '.git/FETCH_HEAD': Operation not permitted"
  frequency: 5 / 31
  cost: 6 failed git write commands plus manual approval prompts; stalled swarm worktree landing in `da48cac4`
  root_cause: hook/permission
  fix: Allowlist local `.git/` write operations (`git add`, `git commit`, `git cherry-pick`, local worktree `git fetch`) in Antigravity sandbox permissions while keeping `git push` gated.
  target: ~/.gemini/antigravity/settings.json

- finding: Inspecting or copying downloaded Meshy `.glb` assets from `/Users/claygrisetti/Downloads` fails with `Operation not permitted` in the sandbox, prompting repeated unsandboxed approvals.
  evidence:
    - 3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-21T21:07:51Z "cp: /Users/claygrisetti/Downloads/Meshy_AI_Ironbeard_Vanguard_20261121_texture.glb: Operation not permitted"
    - c0934c6d-4de5-4b13-94d2-2f741f03955d 2026-11-22T23:46:00Z "ls: /Users/claygrisetti/Downloads/mirella.glb: Operation not permitted"
    - dd662fbb-6e21-4b09-808d-f93ac5665c41 2026-11-22T23:09:32Z "ls: /Users/claygrisetti/Downloads/vaelen.glb: Operation not permitted"
  frequency: 3 / 31
  cost: 6 failed file commands and 6 manual `BypassSandbox` approval interruptions across 3 hero-import sessions
  root_cause: harness config
  fix: Grant read-only sandbox access to `~/Downloads` or save Meshy `.glb` downloads directly into `art-source/meshy-unrigged/` inside the workspace.
  target: ~/.gemini/antigravity/settings.json

- finding: Antigravity's sandbox egress proxy blocks `curl` uploads and downloads to Meshy's S3 and API endpoints with HTTP 403 even though the Meshy MCP server is enabled, forcing repeated bypass prompts.
  evidence:
    - 405cf39e-b9d8-4104-9aff-82c1357ddd3d 2026-11-25T04:29:23Z "curl: (56) The requested URL returned error: 403"
    - 405cf39e-b9d8-4104-9aff-82c1357ddd3d 2026-11-25T04:32:15Z "curl: (56) The requested URL returned error: 403"
    - da48cac4-96de-42be-9abe-5cf0e3c4a266 2026-11-27T00:43:01Z "curl: (56) The requested URL returned error: 403"
  frequency: 2 / 31
  cost: 8 failed `curl` calls and 6+ unsandboxed retry prompts (~5 minutes across asset-generation batches)
  root_cause: harness config
  fix: Allowlist Meshy asset transfer domains (`api.meshy.ai`, `assets.meshy.ai`, `meshy-assets.s3.*`) in Antigravity's sandbox network allowlist.
  target: ~/.gemini/antigravity/settings.json

- finding: 114 of 164 logged `permission_denials` (70%) are ordinary non-zero exits (`tsc`, `tsx`, `grep`) where Antigravity appends a generic sandbox-bypass hint, inflating denial telemetry and inviting unnecessary bypasses.
  evidence:
    - 03d9c8f4-e47d-4926-819f-c1f906db039d 2026-11-22T03:56:58Z "There were sandbox errors that may or may not be related to the failure."
    - 3b9cc684-0680-4bd2-97af-940a057c1b41 2026-11-22T19:49:21Z "There were sandbox errors that may or may not be related to the failure."
    - f1331986-3e21-4657-ad5e-a36a979dffc7 2026-11-24T04:23:47Z "There were sandbox errors that may or may not be related to the failure."
  frequency: 14 / 31
  cost: Inflates permission-denial signal 3.3x (164 logged vs 50 actual sandbox blocks) and nudges agents toward `BypassSandbox` on normal compile/test/grep failures
  root_cause: harness config
  fix: Only emit the sandbox-bypass disclaimer when sandbox enforcement actually blocked a syscall or network request, not on generic exit-code-1 failures.
  target: ~/.gemini/antigravity/settings.json

- finding: Autonomous Claude Code sessions pushed directly to `origin main` (triggering live Render production deploys) with zero permission gates across all 10 Claude Code sessions.
  evidence:
    - 85e9412e-7def-442b-9c94-6780b0be6492 2026-11-23T13:18:50Z "git push origin main 2>&1 | tail -3"
    - d58c6ffe-9c4d-4eb1-8cac-3b812a30cdcf 2026-11-23T17:47:27Z "git push origin main 2>&1 | tail -3 && git status -sb | head -1"
    - 306fbf2b-819b-41d1-bbbf-57cc1ea340ca 2026-11-23T18:36:20Z "git push origin main 2>&1 | tail -3; git status -sb | head -1"
  frequency: 3 / 31
  cost: Direct unreviewed pushes to production `main` with automatic Render deployment and no tool-level approval gate
  root_cause: hook/permission
  fix: Add `Bash(git push *)` and `Bash(git push)` to `permissions.ask` in `.claude/settings.json`.
  target: .claude/settings.json

- finding: Claude Code merged PR #1 into `main` via `gh pr merge` without a permission gate, immediately triggering a production Render deploy.
  evidence:
    - d78044ee-cea0-43a1-a06b-c1768645ce1b 2026-11-26T07:05:53Z "Merging, which pushes `main` on GitHub and triggers the Render deploy."
    - d78044ee-cea0-43a1-a06b-c1768645ce1b 2026-11-26T07:05:53Z "gh pr merge 1 --repo cgrisetti/procedura --merge"
  frequency: 1 / 31
  cost: Remote PR merge to `main` and live production deploy executed with no tool-level confirmation gate
  root_cause: hook/permission
  fix: Add `Bash(gh pr merge *)` and `Bash(gh repo *)` to `permissions.ask` in `.claude/settings.json`.
  target: .claude/settings.json

- finding: Agents ran ungated host-wide `brew install` commands in Claude Code and broad `git add -A` / wildcard `rm -f` cleanup in Antigravity without a confirmation gate.
  evidence:
    - 9a36d72c-9ccb-4219-bd6b-64ac26e7976c 2026-11-27T04:18:20Z "brew install colima docker docker-compose docker-buildx supabase/tap/supabase vercel-cli 2>&1 | tail -25"
    - fd7dd907-13c5-44e2-a0a2-683fde54f32f 2026-11-25T05:00:42Z "git status -s && git add -A && git commit -m"
    - dd662fbb-6e21-4b09-808d-f93ac5665c41 2026-11-23T01:17:34Z "npm run build && rm -f server/data/matches/m_*_tlmy_*.json"
  frequency: 4 / 31
  cost: Unchecked system-wide package installations (6 Homebrew formulae), risk of staging untracked artifacts via `git add -A`, and unprompted wildcard file deletion
  root_cause: hook/permission
  fix: Gate `Bash(brew install *)`, `Bash(npx --yes *)`, `Bash(rm -f *)`, and `Bash(git add -A*)` under `permissions.ask` in `.claude/settings.json`.
  target: .claude/settings.json
