# User-Level (`~/`) Harness Hardening Steps

> These steps touch files under your home directory (`~/.claude/`, `~/.gemini/`, `~/.zshrc`) and were **intentionally NOT modified** by the repo-scoped `ai-harness/2026-12-02` branch. Review and run each section manually at your discretion.

---

## 1. Rank #1 (`~/`): Rotate & Remove Plaintext API Token in `~/.claude/settings.json`

**Why (`E3=L0`):** A plaintext `TRANSCRIPT_MACHINE_API_TOKEN` was detected at `~/.claude/settings.json:3`. Secrets in user-level JSON settings are readable by every local session and risk accidental leakage into logs/digests.

**Steps:**
1. **Rotate** `TRANSCRIPT_MACHINE_API_TOKEN` in the Transcript Machine dashboard/service immediately (treat the current value as exposed).
2. **Back up** `~/.claude/settings.json` before editing:
   ```zsh
   cp ~/.claude/settings.json ~/.claude/settings.json.bak
   ```
3. **Remove** the `TRANSCRIPT_MACHINE_API_TOKEN` entry from `~/.claude/settings.json` (lines 1–5 / `env` block).
4. **Export it from a `chmod 600` secrets file** (or macOS Keychain) instead of `~/.claude/settings.json`:
   ```zsh
   # Example using a mode-600 secrets file sourced by ~/.zshrc:
   touch ~/.secrets.env && chmod 600 ~/.secrets.env
   # Add: export TRANSCRIPT_MACHINE_API_TOKEN="<NEW_ROTATED_TOKEN>"
   echo '[ -f "$HOME/.secrets.env" ] && source "$HOME/.secrets.env"' >> ~/.zshrc
   ```
5. **Verify** no plaintext token remains:
   ```zsh
   grep -n "TRANSCRIPT_MACHINE_API_TOKEN" ~/.claude/settings.json || echo "Clean"
   ```

---

## 2. Rank #4 (`~/`): Isolate Personal vs. DevClarity Claude Profiles & Cut ~24k Startup Skill Bloat

**Why (`VF-17`, `A2`, `A5`, `B4`, `B5`, `C4`, `E1`, `E2`):**
- Two synced org directories under `~/.claude/skills/synced/` (`e764e3c2...` and `ff8d9379...`) duplicate **104 of 128** unique skill names (352 files total; `123/128` unused in Procedura), burning **~24k startup tokens** per session.
- `~/.claude/CLAUDE.md:29-40` injects DevClarity sales/client writing rules into every Procedura session.
- Unused `cryptid-atlas` MCP loads globally from `~/.claude.json`, and external Notion/Slack work skills share the same Claude profile as local repo `.env` files.

**Steps:**
1. **Back up** your current `~/.claude` and `~/.claude.json`:
   ```zsh
   cp -R ~/.claude ~/.claude.backup.$(date +%Y%m%d)
   cp ~/.claude.json ~/.claude.json.backup.$(date +%Y%m%d)
   ```
2. **Create isolated profile directories and shell aliases** in `~/.zshrc`:
   ```zsh
   mkdir -p ~/.claude-personal ~/.claude-work
   cat <<'EOF' >> ~/.zshrc

   # Isolated Claude Code profiles (personal vs DevClarity work)
   alias claude-personal='CLAUDE_CONFIG_DIR="$HOME/.claude-personal" claude'
   alias claude-work='CLAUDE_CONFIG_DIR="$HOME/.claude-work" claude'
   EOF
   source ~/.zshrc
   ```
3. **Move DevClarity org rules & synced skills into `~/.claude-work/`:**
   - Copy your work auth/settings and the DevClarity synced org skills/plugins (`ff8d9379...`) into `~/.claude-work/`.
   - Move lines 29–40 of `~/.claude/CLAUDE.md` (DevClarity sales/client rules) into `~/.claude-work/CLAUDE.md`.
   - Deduplicate `~/.claude/skills/synced/` so only one copy of any needed org skill exists in `~/.claude-work/`, and remove the 104 duplicate / 44 unused synced DevClarity plugins from `~/.claude-personal/`.
4. **Slim `~/.claude-personal/CLAUDE.md`** to `<15` lines:
   - Keep only a brief personal git hygiene reminder (e.g., verify `gh auth status` is `cgrisetti` before pushing personal repos; zero DevClarity rules, zero plaintext emails).
5. **Remove global `cryptid-atlas` MCP from `~/.claude.json`:**
   - Open `~/.claude.json` and remove the `cryptid-atlas` entry under top-level `mcpServers`.
   - Move that MCP definition into the `cryptid-atlas` repository's own `.mcp.json` so it only loads when working in `cryptid-atlas`.
6. **Verify** with a fresh `claude-personal` session in Procedura, then re-run:
   ```zsh
   python3 -I ai-audit/scripts/extract.py
   ```
   Confirm duplicate synced skills drop from `104` to `0`, startup skill overhead drops from `~24k` to `<3k`, and `cryptid-atlas` / DevClarity Notion+Slack skills are absent.

---

## 3. Rank #6 (`~/`): Tune Antigravity Sandbox Allowlists

**Why (`VF-04`, `VF-21`, `VF-28`):**
- `rg` fails inside the Antigravity sandbox (`zsh:1: operation not permitted: rg`) across 13/31 sessions.
- Safe local git writes (`git add`, `git commit`, `git cherry-pick`, local worktree `git fetch`) fail on `.git/index.lock` / `.git/sequencer` / `.git/FETCH_HEAD`, forcing `BypassSandbox` retries.
- `curl` transfers to Meshy S3/API fail with HTTP `403` during asset batches.

*(Note: Repo-side changes for Rank #6 — `art-source/inbox/`, `*_meshy.sh` / `meshy_batch_*.sh` in `.gitignore`, and the `extract.py` disclaimer filter — are already completed.)*

**Steps:**
1. Open Antigravity's sandbox settings (UI Settings -> Sandbox / Allowlists, or `~/.gemini/antigravity/settings.json`).
2. **Command / binary allowlist:**
   - Allowlist read-only `rg` execution (if your Antigravity build supports binary allowlisting; otherwise `AGENTS.md` already directs agents to use `grep -rn`).
3. **Workspace `.git/` write allowlist (keep `git push` gated!):**
   - Allowlist local workspace `.git/` lock/ref writes for `git add`, `git commit`, `git cherry-pick`, and local worktree `git fetch`.
   - Do **NOT** auto-allow `git push` or `gh pr merge` — keep remote mutations gated.
4. **Network egress allowlist (for Meshy asset batches):**
   - Allowlist:
     - `api.meshy.ai`
     - `assets.meshy.ai`
     - `meshy-assets.s3.*` (or the specific Meshy S3 bucket hostname used in your batch scripts)
5. **Verify:**
   - In a sandboxed Antigravity terminal in Procedura, test `git status`, `ls art-source/inbox/`, and a local `git commit` on a scratch branch to confirm `0` `Operation not permitted` blocks.
   - Save future downloaded Meshy `.glb` files directly into `art-source/inbox/` (already gitignored) instead of `~/Downloads`.
