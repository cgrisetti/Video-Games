#!/usr/bin/env python3
"""Safely apply user-approved Claude Code ~/ hardening (Ranks #1 and #4).

Never prints secret values. Does NOT modify Antigravity's own sandbox config.
"""
import json
import os
import shutil
import stat
from datetime import datetime
from pathlib import Path

HOME = Path.home()
STAMP = datetime.now().strftime("%Y%m%d-%H%M%S")
CLAUDE_DIR = HOME / ".claude"
SETTINGS_PATH = CLAUDE_DIR / "settings.json"
CLAUDE_JSON_PATH = HOME / ".claude.json"
CLAUDE_MD_PATH = CLAUDE_DIR / "CLAUDE.md"
SECRETS_ENV = HOME / ".secrets.env"
ZSHRC = HOME / ".zshrc"
PERSONAL_DIR = HOME / ".claude-personal"
WORK_DIR = HOME / ".claude-work"


def chmod600(path: Path) -> None:
    if path.exists():
        os.chmod(path, stat.S_IRUSR | stat.S_IWUSR)


def ensure_line_in_file(path: Path, marker: str, block: str) -> bool:
    existing = path.read_text(encoding="utf-8") if path.exists() else ""
    if marker in existing:
        return False
    with path.open("a", encoding="utf-8") as f:
        if existing and not existing.endswith("\n"):
            f.write("\n")
        f.write(block)
    return True


def harden_token() -> list[str]:
    notes: list[str] = []
    if not SETTINGS_PATH.exists():
        notes.append("SKIP: ~/.claude/settings.json not found")
        return notes

    bak = CLAUDE_DIR / f"settings.json.bak.{STAMP}"
    shutil.copy2(SETTINGS_PATH, bak)
    chmod600(bak)
    notes.append(f"Backed up ~/.claude/settings.json -> {bak.name} (mode 600)")

    data = json.loads(SETTINGS_PATH.read_text(encoding="utf-8"))
    env = data.get("env")
    token_val = None
    if isinstance(env, dict) and "TRANSCRIPT_MACHINE_API_TOKEN" in env:
        token_val = env.pop("TRANSCRIPT_MACHINE_API_TOKEN")
        if not env:
            data.pop("env", None)
        SETTINGS_PATH.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
        notes.append("Removed TRANSCRIPT_MACHINE_API_TOKEN from ~/.claude/settings.json")
    else:
        notes.append("TRANSCRIPT_MACHINE_API_TOKEN already absent from ~/.claude/settings.json")

    if token_val:
        if not SECRETS_ENV.exists():
            SECRETS_ENV.touch(mode=0o600)
        chmod600(SECRETS_ENV)
        existing_secrets = SECRETS_ENV.read_text(encoding="utf-8")
        if "TRANSCRIPT_MACHINE_API_TOKEN=" not in existing_secrets:
            with SECRETS_ENV.open("a", encoding="utf-8") as f:
                if existing_secrets and not existing_secrets.endswith("\n"):
                    f.write("\n")
                # Escape single quotes safely without printing token
                safe = str(token_val).replace("'", "'\"'\"'")
                f.write(f"export TRANSCRIPT_MACHINE_API_TOKEN='{safe}'\n")
            chmod600(SECRETS_ENV)
            notes.append("Moved token into mode-600 ~/.secrets.env (rotate in Transcript Machine dashboard!)")
        else:
            notes.append("TRANSCRIPT_MACHINE_API_TOKEN already present in ~/.secrets.env")

    added = ensure_line_in_file(
        ZSHRC,
        'source "$HOME/.secrets.env"',
        '\n# Mode-600 local secrets\n[ -f "$HOME/.secrets.env" ] && source "$HOME/.secrets.env"\n',
    )
    if added:
        notes.append("Added ~/.secrets.env sourcing to ~/.zshrc")
    return notes


def harden_profiles_and_mcp() -> list[str]:
    notes: list[str] = []
    PERSONAL_DIR.mkdir(mode=0o700, exist_ok=True)
    WORK_DIR.mkdir(mode=0o700, exist_ok=True)
    notes.append("Ensured ~/.claude-personal and ~/.claude-work directories exist")

    personal_claude_md = PERSONAL_DIR / "CLAUDE.md"
    if not personal_claude_md.exists():
        personal_claude_md.write_text(
            "# Personal Claude Code Profile\n\n"
            "- Verify `gh auth status` is your personal GitHub account (`cgrisetti`) before pushing personal repos.\n"
            "- Repo-specific architecture, commands, and rules live in each repo's `AGENTS.md` / `CLAUDE.md`.\n"
            "- Never store plaintext secrets or API tokens in JSON config files; use `~/.secrets.env` (mode 600).\n",
            encoding="utf-8",
        )
        notes.append("Created slim ~/.claude-personal/CLAUDE.md (5 lines)")
    else:
        notes.append("~/.claude-personal/CLAUDE.md already exists (preserved)")

    work_claude_md = WORK_DIR / "CLAUDE.md"
    if CLAUDE_MD_PATH.exists() and not work_claude_md.exists():
        shutil.copy2(CLAUDE_MD_PATH, work_claude_md)
        notes.append("Copied existing ~/.claude/CLAUDE.md -> ~/.claude-work/CLAUDE.md")

    added_aliases = ensure_line_in_file(
        ZSHRC,
        "alias claude-personal=",
        "\n# Isolated Claude Code profiles (personal vs DevClarity work)\n"
        "alias claude-personal='CLAUDE_CONFIG_DIR=\"$HOME/.claude-personal\" claude'\n"
        "alias claude-work='CLAUDE_CONFIG_DIR=\"$HOME/.claude-work\" claude'\n",
    )
    if added_aliases:
        notes.append("Added claude-personal and claude-work aliases to ~/.zshrc")
    else:
        notes.append("claude-personal / claude-work aliases already present in ~/.zshrc")

    if CLAUDE_JSON_PATH.exists():
        bak_json = HOME / f".claude.json.bak.{STAMP}"
        shutil.copy2(CLAUDE_JSON_PATH, bak_json)
        chmod600(bak_json)
        notes.append(f"Backed up ~/.claude.json -> {bak_json.name} (mode 600)")
        cdata = json.loads(CLAUDE_JSON_PATH.read_text(encoding="utf-8"))
        mcp_servers = cdata.get("mcpServers")
        if isinstance(mcp_servers, dict) and "cryptid-atlas" in mcp_servers:
            mcp_servers.pop("cryptid-atlas")
            CLAUDE_JSON_PATH.write_text(json.dumps(cdata, indent=2) + "\n", encoding="utf-8")
            notes.append("Removed unused global 'cryptid-atlas' MCP from ~/.claude.json")
        else:
            notes.append("Global 'cryptid-atlas' MCP not present in top-level ~/.claude.json mcpServers")
    return notes


def main() -> None:
    print("=== Rank #1 (~/): Token Hardening ===")
    for line in harden_token():
        print("-", line)
    print("\n=== Rank #4 (~/): Profile Isolation & MCP Cleanup ===")
    for line in harden_profiles_and_mcp():
        print("-", line)


if __name__ == "__main__":
    main()
