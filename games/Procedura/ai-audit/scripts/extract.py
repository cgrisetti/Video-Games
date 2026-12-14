#!/usr/bin/env python3
"""
Deterministic Phase 1 Extractor for the Procedura Agent & Harness Audit.

Stdlib-only. Re-runnable. Read-only on the repo except writing inside ai-audit/.
Generates:
  - ai-audit/digests/<session-id>.md
  - ai-audit/index.json
  - ai-audit/inventory.json
  - ai-audit/01-extract-summary.md
"""

import hashlib
import json
import os
import re
import sqlite3
import subprocess
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# ---------------------------------------------------------------------------
# Configuration & Constants
# ---------------------------------------------------------------------------

REPO_ROOT = Path("/Users/claygrisetti/Projects/Video-Games/games/Procedura")
AUDIT_DIR = REPO_ROOT / "ai-audit"
DIGESTS_DIR = AUDIT_DIR / "digests"
HOME = Path(os.path.expanduser("~"))

AG_DIR = HOME / ".gemini" / "antigravity"
AG_DB = AG_DIR / "conversation_summaries.db"
AG_BRAIN = AG_DIR / "brain"

CC_DIR = HOME / ".claude"
CC_PROJ_DIR = CC_DIR / "projects" / "-Users-claygrisetti-Projects-Video-Games-games-Procedura"

# Audit window & exclusions
AUDIT_DATE = "2026-12-01"
WINDOW_START_UTC = datetime(2026, 11, 1, 0, 0, 0, tzinfo=timezone.utc)
# 2026-12-01T13:12:00-06:00 == 2026-12-01T19:12:00Z
CUTOFF_UTC = datetime(2026, 12, 1, 19, 12, 0, tzinfo=timezone.utc)

EXCLUDED_SESSION_PREFIXES = (
    "69fbbfac",
    "2273f8a4",
    "4dd8c5bc",
    "ef65ca87",
    "54a45765",  # extractor's own conversation
)

# ---------------------------------------------------------------------------
# Secret Redaction
# ---------------------------------------------------------------------------

SECRET_PATTERNS = [
    # Private key blocks
    (re.compile(r"-----BEGIN [A-Z0-9 ]+ PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]+ PRIVATE KEY-----"), "[REDACTED]"),
    # JWTs
    (re.compile(r"\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}\b"), "[REDACTED]"),
    # Well-known API key prefixes
    (re.compile(r"\b(?:sk-ant-|sk-proj-|sk-|AIza|ghp_|gho_|ghu_|ghs_|ghr_|github_pat_|xox[baprs]-|msy_|AKIA)[A-Za-z0-9_-]{12,}\b"), "[REDACTED]"),
    # Bearer / Authorization tokens
    (re.compile(r"(\bBearer\s+)[A-Za-z0-9._~+/=-]{16,}", re.IGNORECASE), r"\1[REDACTED]"),
    # Key=Value secret assignments
    (
        re.compile(
            r"(\b(?:API_KEY|APIKEY|SECRET_KEY|SECRET|ACCESS_TOKEN|AUTH_TOKEN|PRIVATE_KEY|CLIENT_SECRET|PASSWORD|PASSWD|MESHY_API_KEY|GEMINI_API_KEY|ANTHROPIC_API_KEY|OPENAI_API_KEY)\s*[=:]\s*['\"]?)([^\s'\"\n,;]{8,})",
            re.IGNORECASE,
        ),
        r"\1[REDACTED]",
    ),
    # Email addresses (PII)
    (re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"), "[REDACTED]"),
]


def redact_secrets(text: Optional[str]) -> str:
    if not text:
        return ""
    out = str(text)
    for pat, repl in SECRET_PATTERNS:
        out = pat.sub(repl, out)
    return out


# ---------------------------------------------------------------------------
# Pattern Matchers for Signals
# ---------------------------------------------------------------------------

CORRECTION_START_RE = re.compile(
    r"^\s*(?:no|nope|actually|instead|wrong|not quite|try again|undo|revert|stop|that's not)\b",
    re.IGNORECASE,
)
CORRECTION_CONTAINS_RE = re.compile(
    r"(?:\bI said\b|\bagain\b|\bstill\b|\byou forgot\b|\bdon't\b)",
    re.IGNORECASE,
)
RESTART_RE = re.compile(
    r"(?:\bcontinue\b|pick up where|context was summarized)",
    re.IGNORECASE,
)
PERMISSION_DENIAL_RE = re.compile(
    r"(?:permission denied|authorization denied|sandbox error|user rejected|denied permission|not allowed to|requires elevated|blocked by sandbox|EACCES|EPERM|Operation not permitted)",
    re.IGNORECASE,
)
SANDBOX_DISCLAIMER_RE = re.compile(
    r"There were sandbox errors that may or may not be related to the failure\.(?:\s*If you think the failure is because of running in the sandbox,[^\n]*)?",
    re.IGNORECASE,
)


def is_true_permission_denial(text: str) -> bool:
    """Return True only when text contains an actual permission/sandbox block,
    ignoring Antigravity's generic sandbox-bypass boilerplate disclaimer."""
    if not text:
        return False
    cleaned = SANDBOX_DISCLAIMER_RE.sub("", text)
    return bool(PERMISSION_DENIAL_RE.search(cleaned))
VERIFY_CMD_RE = re.compile(
    r"(?:\bnpm\s+(?:run\s+)?(?:test|typecheck|build|lint|check|verify)\b|\btsc\b|\bvitest\b|\bjest\b|\bpytest\b|\beslint\b|\bbiome\b|\bprettier\b|\btsx\b.*test|check-deck-assets)",
    re.IGNORECASE,
)
SEARCH_SHELL_RE = re.compile(
    r"^\s*(?:grep|rg|ag|ack|find|fd|ls|tree|locate|git\s+grep)\b",
    re.IGNORECASE,
)
SLASH_CMD_LINE_RE = re.compile(r"^\s*(/[a-zA-Z][a-zA-Z0-9_-]{1,30})(?:\s|$)")
CC_CMD_TAG_RE = re.compile(r"<command-name>(/[a-zA-Z0-9_:-]+)</command-name>")
SKILL_PATH_RE = re.compile(r"/skills/([^/\s\"']+)/SKILL\.md")

EDIT_TOOLS = {
    "write_file",
    "edit_file",
    "multi_replace_file_content",
    "replace_file_content",
    "Write",
    "Edit",
    "MultiEdit",
    "NotebookEdit",
}
READ_TOOLS = {"read_file", "Read", "view_file"}
SEARCH_TOOLS = {
    "grep_search",
    "find_by_name",
    "Grep",
    "Glob",
    "ToolSearch",
    "WebSearch",
    "search_web",
    "list_dir",
}
SUBAGENT_TOOLS = {
    "invoke_subagent",
    "Agent",
    "Task",
    "mcp__ccd_session__start_session",
}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def parse_iso_dt(ts: Optional[str]) -> Optional[datetime]:
    if not ts:
        return None
    s = str(ts).strip()
    if not s:
        return None
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def fmt_iso_utc(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def clean_ag_user_content(raw: str) -> str:
    """Extract the inner <USER_REQUEST> text if present, stripping system metadata."""
    if not raw:
        return ""
    m = re.search(r"<USER_REQUEST>\s*([\s\S]*?)\s*</USER_REQUEST>", raw)
    if m:
        return m.group(1).strip()
    # Strip trailing <ADDITIONAL_METADATA> if no <USER_REQUEST> wrapper
    raw = re.sub(r"<ADDITIONAL_METADATA>[\s\S]*?</ADDITIONAL_METADATA>", "", raw)
    return raw.strip()


def unquote_arg(val: Any) -> str:
    if val is None:
        return ""
    s = str(val).strip()
    if len(s) >= 2 and ((s[0] == '"' and s[-1] == '"') or (s[0] == "'" and s[-1] == "'")):
        try:
            return str(json.loads(s))
        except Exception:
            return s[1:-1]
    return s


def summarize_tool_target(name: str, args: Any) -> str:
    if not isinstance(args, dict):
        return redact_secrets(str(args)[:120]).replace("\n", " ")
    for key in (
        "Path",
        "file_path",
        "path",
        "CommandLine",
        "command",
        "query",
        "pattern",
        "skill",
        "name",
        "url",
        "description",
        "action",
        "focus",
    ):
        if key in args and args[key]:
            v = unquote_arg(args[key])
            if key == "action" and name == "swarm":
                sub_name = unquote_arg(args.get("name", ""))
                v = f"{v} {sub_name}".strip()
            v = redact_secrets(v).replace("\n", " ")
            return v[:140]
    # Fallback: first non-empty scalar value
    for k, val in args.items():
        if val and not isinstance(val, (dict, list)):
            v = redact_secrets(unquote_arg(val)).replace("\n", " ")
            return f"{k}={v[:100]}"
    return ""


def normalize_path_for_reread(p: str) -> str:
    if not p:
        return ""
    p = p.strip()
    repo_prefix = str(REPO_ROOT) + "/"
    if p.startswith(repo_prefix):
        return p[len(repo_prefix):]
    return p


def is_search_call(tool_name: str, args: Any) -> bool:
    if tool_name in SEARCH_TOOLS:
        return True
    if tool_name in ("run_command", "Bash") and isinstance(args, dict):
        cmd = unquote_arg(args.get("CommandLine") or args.get("command") or "")
        if SEARCH_SHELL_RE.match(cmd):
            return True
    return False


def is_verify_command(tool_name: str, args: Any) -> bool:
    if tool_name in ("run_command", "Bash") and isinstance(args, dict):
        cmd = unquote_arg(args.get("CommandLine") or args.get("command") or "")
        return bool(VERIFY_CMD_RE.search(cmd))
    return False


def is_correction_turn(text: str) -> bool:
    if not text:
        return False
    return bool(CORRECTION_START_RE.search(text) or CORRECTION_CONTAINS_RE.search(text))


def is_restart_turn(text: str) -> bool:
    if not text:
        return False
    return bool(RESTART_RE.search(text))


def extract_slash_commands(text: str) -> List[str]:
    cmds: List[str] = []
    if not text:
        return cmds
    for m in CC_CMD_TAG_RE.finditer(text):
        cmds.append(m.group(1).lower())
    m_line = SLASH_CMD_LINE_RE.match(text)
    if m_line:
        cmds.append(m_line.group(1).lower())
    # Also detect explicit /swarm invocation inside a prompt header
    if "/swarm" in text.lower() and "/swarm" not in cmds:
        if re.search(r"(?:^|\s)/swarm(?:\s|$)", text, re.IGNORECASE):
            cmds.append("/swarm")
    return cmds


def build_session_metrics(
    session_id: str,
    harness: str,
    title: str,
    events: List[Dict[str, Any]],
    models: List[str],
    max_context_tokens: Optional[int],
    compactions: int,
    extra_subagent_count: int = 0,
) -> Tuple[Dict[str, Any], List[str], str]:
    """
    Compute index row, list of normalized human prompts (for cross-session dup check),
    and markdown digest content from normalized chronological events.

    Event shapes:
      - {"kind": "user", "ts": datetime, "text": str}
      - {"kind": "assistant", "ts": datetime, "text": str}
      - {"kind": "tool_call", "ts": datetime, "name": str, "args": dict, "target": str}
      - {"kind": "error", "ts": datetime, "text": str, "is_permission_denial": bool}
    """
    timestamps = [e["ts"] for e in events if e.get("ts") is not None]
    start_dt = min(timestamps) if timestamps else None
    end_dt = max(timestamps) if timestamps else None
    span_days = (
        round((end_dt - start_dt).total_seconds() / 86400.0, 3)
        if (start_dt and end_dt)
        else 0.0
    )

    human_turns = 0
    human_prompts: List[str] = []
    correction_indices: List[int] = []
    restarts = 0
    slash_commands: Counter = Counter()
    skill_invocations: Counter = Counter()
    tool_calls = 0
    tool_errors = 0
    permission_denials = 0
    subagent_calls = 0
    read_counts: Counter = Counter()

    # Search runs: 4+ consecutive search calls
    search_runs = 0
    current_search_streak = 0

    # Verify signal: whether a verify command ran after the last file edit
    last_edit_idx = -1
    last_verify_idx = -1

    digest_lines: List[str] = []

    for idx, ev in enumerate(events):
        kind = ev["kind"]
        ts_str = fmt_iso_utc(ev.get("ts")) or "unknown-time"

        if kind == "user":
            if current_search_streak >= 4:
                search_runs += 1
            current_search_streak = 0

            text_redacted = redact_secrets(ev["text"]).strip()
            if not text_redacted:
                continue
            turn_idx = human_turns
            human_turns += 1
            human_prompts.append(text_redacted)

            if is_correction_turn(text_redacted):
                correction_indices.append(turn_idx)
            if is_restart_turn(text_redacted):
                restarts += 1
            for cmd in extract_slash_commands(text_redacted):
                slash_commands[cmd] += 1

            digest_lines.append(f"\n### User Turn {turn_idx + 1} ({ts_str})\n")
            digest_lines.append(text_redacted)
            digest_lines.append("")

        elif kind == "assistant":
            text_redacted = redact_secrets(ev["text"]).strip()
            if not text_redacted:
                continue
            truncated = text_redacted[:600] + ("..." if len(text_redacted) > 600 else "")
            digest_lines.append(f"**Assistant ({ts_str}):**")
            digest_lines.append(truncated)
            digest_lines.append("")

        elif kind == "tool_call":
            tool_calls += 1
            name = ev["name"]
            args = ev.get("args") or {}
            target = ev.get("target") or summarize_tool_target(name, args)

            # Search streak tracking
            if is_search_call(name, args):
                current_search_streak += 1
            else:
                if current_search_streak >= 4:
                    search_runs += 1
                current_search_streak = 0

            # Rereads tracking
            if name in READ_TOOLS and isinstance(args, dict):
                p = unquote_arg(args.get("Path") or args.get("file_path") or args.get("path") or "")
                if p:
                    read_counts[normalize_path_for_reread(p)] += 1
                    m_sk = SKILL_PATH_RE.search(p)
                    if m_sk:
                        skill_invocations[m_sk.group(1)] += 1

            # Skill tool calls
            if name == "Skill" and isinstance(args, dict):
                sk = unquote_arg(args.get("skill") or "")
                if sk:
                    skill_invocations[sk] += 1

            # Subagent / swarm-add calls
            if name in SUBAGENT_TOOLS:
                subagent_calls += 1
            elif name == "swarm" and isinstance(args, dict):
                if unquote_arg(args.get("action")) == "add":
                    n_val = args.get("n")
                    tasks_val = args.get("tasks")
                    if isinstance(tasks_val, list) and tasks_val:
                        subagent_calls += len(tasks_val)
                    elif isinstance(n_val, int) and n_val > 1:
                        subagent_calls += n_val
                    else:
                        subagent_calls += 1

            # Edit / Verify tracking
            if name in EDIT_TOOLS:
                last_edit_idx = idx
            if is_verify_command(name, args):
                last_verify_idx = idx

            digest_lines.append(f"- `{name}` {target}")

        elif kind == "error":
            text_redacted = redact_secrets(ev["text"]).strip()
            is_pd = bool(ev.get("is_permission_denial")) or is_true_permission_denial(text_redacted)
            if is_pd:
                permission_denials += 1
            tool_errors += 1
            label = "PERMISSION DENIAL" if is_pd else "ERROR"
            digest_lines.append(f"\n> **[{label} @ {ts_str}]**\n> ```\n> " + text_redacted.replace("\n", "\n> ") + "\n> ```\n")

    if current_search_streak >= 4:
        search_runs += 1

    reread_files = sorted(
        [{"path": p, "reads": c} for p, c in read_counts.items() if c >= 3],
        key=lambda x: (-x["reads"], x["path"]),
    )
    verify_signals = bool(last_edit_idx >= 0 and last_verify_idx > last_edit_idx)
    first_prompt = human_prompts[0][:300] if human_prompts else ""

    # Combine explicit subagent tool calls with any DB-tracked child count if higher
    effective_subagents = max(subagent_calls, extra_subagent_count)

    header_lines = [
        f"# Session Digest: `{session_id}`",
        "",
        f"- **Harness:** {harness}",
        f"- **Title:** {redact_secrets(title) if title else '(untitled)'}",
        f"- **Start (UTC):** {fmt_iso_utc(start_dt) or 'unknown'}",
        f"- **End (UTC):** {fmt_iso_utc(end_dt) or 'unknown'}",
        f"- **Models:** {', '.join(models) if models else 'unknown'}",
        f"- **Human Turns:** {human_turns}",
        f"- **Tool Calls:** {tool_calls}",
        f"- **Tool Errors:** {tool_errors}",
        f"- **Permission Denials:** {permission_denials}",
        f"- **Subagent/Swarm Calls:** {effective_subagents}",
        f"- **Compactions:** {compactions}",
        "",
        "---",
        "",
    ]

    row = {
        "session_id": session_id,
        "harness": harness,
        "title": redact_secrets(title) if title else "",
        "start": fmt_iso_utc(start_dt),
        "end": fmt_iso_utc(end_dt),
        "span_days": span_days,
        "human_turns": human_turns,
        "tool_calls": tool_calls,
        "tool_errors": tool_errors,
        "permission_denials": permission_denials,
        "correction_turns": {
            "count": len(correction_indices),
            "turn_indices": correction_indices,
        },
        "restarts": restarts,
        "compactions": compactions,
        "duplicate_prompts": [],  # Populated in cross-session pass
        "rereads": {
            "count": len(reread_files),
            "files": reread_files,
        },
        "search_runs": search_runs,
        "subagent_calls": effective_subagents,
        "skill_invocations": dict(sorted(skill_invocations.items())),
        "slash_commands": dict(sorted(slash_commands.items())),
        "models": sorted(set(models)),
        "max_context_tokens": max_context_tokens,
        "verify_signals": verify_signals,
        "first_prompt": first_prompt,
    }

    return row, human_prompts, "\n".join(header_lines + digest_lines)


# ---------------------------------------------------------------------------
# Antigravity Extraction
# ---------------------------------------------------------------------------

def load_ag_full_steps(session_id: str, needed_indices: set) -> Dict[int, Dict[str, Any]]:
    """Read specific step_index lines from transcript_full.jsonl when truncated."""
    if not needed_indices:
        return {}
    full_path = AG_BRAIN / session_id / ".system_generated" / "logs" / "transcript_full.jsonl"
    if not full_path.exists():
        return {}
    result: Dict[int, Dict[str, Any]] = {}
    try:
        with full_path.open("r", encoding="utf-8", errors="replace") as f:
            for line in f:
                if not line.strip():
                    continue
                try:
                    obj = json.loads(line)
                except json.JSONDecodeError:
                    continue
                si = obj.get("step_index")
                if si in needed_indices:
                    result[si] = obj
                    if len(result) == len(needed_indices):
                        break
    except OSError:
        pass
    return result


def extract_antigravity_sessions() -> List[Tuple[Dict[str, Any], List[str], str]]:
    if not AG_DB.exists():
        return []

    conn = sqlite3.connect(f"file:{AG_DB}?mode=ro&immutable=1", uri=True)
    cur = conn.cursor()

    # Load all conversations
    rows = cur.execute(
        """
        SELECT conversation_id, title, step_count, last_modified_time,
               workspace_uris, parent_conversation_id, nesting_depth
        FROM conversation_summaries
        """
    ).fetchall()
    conn.close()

    by_id = {}
    children_map: Dict[str, List[str]] = defaultdict(list)
    for r in rows:
        cid, title, steps, lmt, ws, parent_id, depth = r
        by_id[cid] = {
            "id": cid,
            "title": title or "",
            "steps": steps or 0,
            "last_modified_time": lmt,
            "workspace_uris": ws or "",
            "parent_id": parent_id or "",
            "depth": depth or 0,
        }
        if parent_id:
            children_map[parent_id].append(cid)

    def count_descendants(cid: str) -> int:
        total = 0
        stack = list(children_map.get(cid, []))
        seen = set()
        while stack:
            curr = stack.pop()
            if curr in seen:
                continue
            seen.add(curr)
            total += 1
            stack.extend(children_map.get(curr, []))
        return total

    # Filter top-level Procedura conversations
    top_level: List[Dict[str, Any]] = []
    for cid, info in by_id.items():
        if any(cid.startswith(p) for p in EXCLUDED_SESSION_PREFIXES):
            continue
        if info["parent_id"]:
            continue
        if "Procedura" not in info["workspace_uris"]:
            continue
        lmt_dt = parse_iso_dt(info["last_modified_time"])
        if lmt_dt and lmt_dt > CUTOFF_UTC:
            continue
        if lmt_dt and lmt_dt < WINDOW_START_UTC:
            continue
        top_level.append(info)

    top_level.sort(key=lambda x: x["last_modified_time"] or "")

    results: List[Tuple[Dict[str, Any], List[str], str]] = []
    for info in top_level:
        cid = info["id"]
        tpath = AG_BRAIN / cid / ".system_generated" / "logs" / "transcript.jsonl"
        raw_entries: List[Dict[str, Any]] = []
        truncated_user_indices: set = set()

        if tpath.exists():
            with tpath.open("r", encoding="utf-8", errors="replace") as f:
                for line in f:
                    if not line.strip():
                        continue
                    try:
                        obj = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    raw_entries.append(obj)
                    if obj.get("type") == "USER_INPUT" and obj.get("truncated_fields"):
                        si = obj.get("step_index")
                        if isinstance(si, int):
                            truncated_user_indices.add(si)

        # Hydrate truncated USER_INPUTs from transcript_full.jsonl so user turns are verbatim
        full_map = load_ag_full_steps(cid, truncated_user_indices)

        # Exclude if first event is after CUTOFF_UTC
        first_ts = None
        for obj in raw_entries:
            dt = parse_iso_dt(obj.get("created_at"))
            if dt:
                first_ts = dt
                break
        if first_ts and first_ts > CUTOFF_UTC:
            continue

        events: List[Dict[str, Any]] = []
        models: List[str] = []
        max_ctx: Optional[int] = None
        compactions = 0

        for obj in raw_entries:
            etype = obj.get("type")
            ts = parse_iso_dt(obj.get("created_at"))

            if etype == "USER_INPUT":
                si = obj.get("step_index")
                full_obj = full_map.get(si, obj)
                content = clean_ag_user_content(full_obj.get("content") or "")
                if content:
                    events.append({"kind": "user", "ts": ts, "text": content})

            elif etype == "PLANNER_RESPONSE":
                m = obj.get("model")
                if m:
                    models.append(m)
                inp = obj.get("input_tokens") or 0
                cache_r = obj.get("cache_read_tokens") or 0
                if isinstance(inp, int) and isinstance(cache_r, int) and (inp + cache_r) > 0:
                    ctx = inp + cache_r
                    if max_ctx is None or ctx > max_ctx:
                        max_ctx = ctx
                content = (obj.get("content") or "").strip()
                if content:
                    events.append({"kind": "assistant", "ts": ts, "text": content})
                for tc in (obj.get("tool_calls") or []):
                    if isinstance(tc, dict):
                        tname = tc.get("name") or "unknown_tool"
                        targs = tc.get("args") or {}
                        events.append(
                            {
                                "kind": "tool_call",
                                "ts": ts,
                                "name": tname,
                                "args": targs,
                                "target": summarize_tool_target(tname, targs),
                            }
                        )

            elif etype == "ERROR_MESSAGE":
                content = (obj.get("content") or str(obj)).strip()
                events.append(
                    {
                        "kind": "error",
                        "ts": ts,
                        "text": content,
                        "is_permission_denial": is_true_permission_denial(content),
                    }
                )

            elif etype == "CHECKPOINT":
                compactions += 1

            elif etype == "SYSTEM_MESSAGE":
                content = obj.get("content") or ""
                if re.search(r"(?:context was summarized|compacted|conversation summary)", content, re.IGNORECASE):
                    compactions += 1

            elif etype == "GENERIC":
                content = obj.get("content") or ""
                status = obj.get("status") or ""
                is_pd = is_true_permission_denial(content)
                is_err = (
                    status == "ERROR"
                    or bool(re.search(r"Command exited with code [1-9]\d*", content))
                    or bool(re.search(r"^\s*(?:Error:|Traceback \(most recent call last\):)", content, re.MULTILINE))
                    or is_pd
                )
                if is_err:
                    events.append(
                        {
                            "kind": "error",
                            "ts": ts,
                            "text": content.strip(),
                            "is_permission_denial": is_pd,
                        }
                    )

        descendants = count_descendants(cid)
        row, prompts, digest = build_session_metrics(
            session_id=cid,
            harness="antigravity",
            title=info["title"],
            events=events,
            models=models,
            max_context_tokens=max_ctx,
            compactions=compactions,
            extra_subagent_count=descendants,
        )
        results.append((row, prompts, digest))

    return results


# ---------------------------------------------------------------------------
# Claude Code Extraction
# ---------------------------------------------------------------------------

def is_procedura_cwd(cwd: Optional[str]) -> bool:
    if not cwd:
        return False
    return cwd == str(REPO_ROOT) or cwd.startswith(str(REPO_ROOT) + "/")


def extract_cc_user_text(content: Any) -> Tuple[str, List[Dict[str, Any]]]:
    """
    Separate human user text from tool_result blocks in a Claude Code user message.
    Returns (human_text, tool_result_errors).
    """
    errors: List[Dict[str, Any]] = []
    if isinstance(content, str):
        return content, errors
    if isinstance(content, list):
        text_parts: List[str] = []
        for block in content:
            if not isinstance(block, dict):
                continue
            btype = block.get("type")
            if btype == "text":
                t = block.get("text") or ""
                if t.strip():
                    text_parts.append(t)
            elif btype == "tool_result":
                res_content = block.get("content")
                if isinstance(res_content, list):
                    res_str = "\n".join(
                        str(x.get("text") or x) if isinstance(x, dict) else str(x)
                        for x in res_content
                    )
                else:
                    res_str = str(res_content or "")
                is_err = bool(block.get("is_error"))
                is_pd = is_true_permission_denial(res_str)
                if is_err or is_pd:
                    errors.append({"text": res_str, "is_permission_denial": is_pd})
        return "\n".join(text_parts), errors
    return "", errors


def is_cc_non_human_wrapper(text: str) -> bool:
    s = text.strip()
    if not s:
        return True
    if s.startswith("<local-command-stdout>") or s.startswith("<local-command-caveat>"):
        return True
    if s.startswith("<task-notification>") or s.startswith("<system-reminder>"):
        return True
    if s.startswith("This session is being continued from a previous conversation"):
        return False  # keep as restart/continuation signal!
    return False


def extract_claude_code_sessions() -> List[Tuple[Dict[str, Any], List[str], str]]:
    if not CC_PROJ_DIR.exists():
        return []

    jsonl_files = sorted(CC_PROJ_DIR.glob("*.jsonl"))
    results: List[Tuple[Dict[str, Any], List[str], str]] = []

    for jpath in jsonl_files:
        sid = jpath.stem
        if any(sid.startswith(p) for p in EXCLUDED_SESSION_PREFIXES):
            continue

        filter_by_cwd = sid.startswith("9a36d72c")
        in_procedura = not filter_by_cwd

        events: List[Dict[str, Any]] = []
        models: List[str] = []
        max_ctx: Optional[int] = None
        compactions = 0
        title = ""

        with jpath.open("r", encoding="utf-8", errors="replace") as f:
            for line in f:
                if not line.strip():
                    continue
                try:
                    obj = json.loads(line)
                except json.JSONDecodeError:
                    continue

                etype = obj.get("type")
                if etype == "custom-title" and obj.get("customTitle"):
                    title = str(obj["customTitle"])
                    continue

                if filter_by_cwd:
                    cwd = obj.get("cwd")
                    if cwd is not None:
                        in_procedura = is_procedura_cwd(cwd)
                    if not in_procedura:
                        continue

                ts = parse_iso_dt(obj.get("timestamp"))

                if etype == "system":
                    if obj.get("subtype") == "compact_boundary":
                        compactions += 1
                    continue

                if etype == "user":
                    if obj.get("isCompactSummary"):
                        compactions += 1
                        continue
                    msg = obj.get("message") or {}
                    human_text, tr_errors = extract_cc_user_text(msg.get("content"))
                    for err in tr_errors:
                        events.append(
                            {
                                "kind": "error",
                                "ts": ts,
                                "text": err["text"],
                                "is_permission_denial": err["is_permission_denial"],
                            }
                        )
                    if not obj.get("isMeta") and human_text.strip() and not is_cc_non_human_wrapper(human_text):
                        events.append({"kind": "user", "ts": ts, "text": human_text.strip()})

                elif etype == "assistant":
                    msg = obj.get("message") or {}
                    m = msg.get("model") or obj.get("requestedModel")
                    if m:
                        models.append(str(m))
                    usage = msg.get("usage") or {}
                    if isinstance(usage, dict):
                        ctx = (
                            int(usage.get("input_tokens") or 0)
                            + int(usage.get("cache_read_input_tokens") or 0)
                            + int(usage.get("cache_creation_input_tokens") or 0)
                        )
                        if ctx > 0 and (max_ctx is None or ctx > max_ctx):
                            max_ctx = ctx

                    content = msg.get("content") or []
                    if isinstance(content, list):
                        text_parts: List[str] = []
                        for block in content:
                            if not isinstance(block, dict):
                                continue
                            btype = block.get("type")
                            if btype == "text":
                                t = (block.get("text") or "").strip()
                                if t:
                                    text_parts.append(t)
                            elif btype == "tool_use":
                                tname = block.get("name") or "unknown_tool"
                                targs = block.get("input") or {}
                                events.append(
                                    {
                                        "kind": "tool_call",
                                        "ts": ts,
                                        "name": tname,
                                        "args": targs,
                                        "target": summarize_tool_target(tname, targs),
                                    }
                                )
                        if text_parts:
                            events.append({"kind": "assistant", "ts": ts, "text": "\n".join(text_parts)})

        # Check subagent directory count (only for non-mixed sessions, otherwise rely on Agent tool_use)
        sub_count = 0
        if not filter_by_cwd:
            sub_dir = CC_PROJ_DIR / sid / "subagents"
            if sub_dir.exists():
                sub_count = len(list(sub_dir.glob("*.jsonl")))

        row, prompts, digest = build_session_metrics(
            session_id=sid,
            harness="claude_code",
            title=title,
            events=events,
            models=models,
            max_context_tokens=max_ctx,
            compactions=compactions,
            extra_subagent_count=sub_count,
        )
        results.append((row, prompts, digest))

    return results


# ---------------------------------------------------------------------------
# Cross-Session Duplicate Prompts (80+ chars pasted in 2+ sessions)
# ---------------------------------------------------------------------------

def compute_duplicate_prompts(sessions_data: List[Tuple[Dict[str, Any], List[str], str]]) -> None:
    # Map normalized prompt hash -> set of session_ids + preview
    prompt_sessions: Dict[str, set] = defaultdict(set)
    prompt_preview: Dict[str, str] = {}
    session_prompt_hashes: Dict[str, set] = defaultdict(set)

    for row, prompts, _ in sessions_data:
        sid = row["session_id"]
        for p in prompts:
            norm = re.sub(r"\s+", " ", p).strip()
            if len(norm) < 80:
                continue
            h = hashlib.sha256(norm.encode("utf-8")).hexdigest()[:12]
            prompt_sessions[h].add(sid)
            if h not in prompt_preview:
                prompt_preview[h] = norm[:160]
            session_prompt_hashes[sid].add(h)

    for row, _, _ in sessions_data:
        sid = row["session_id"]
        dups = []
        for h in sorted(session_prompt_hashes[sid]):
            others = sorted(s for s in prompt_sessions[h] if s != sid)
            if others:
                dups.append(
                    {
                        "hash": h,
                        "preview": prompt_preview[h],
                        "other_sessions": others,
                    }
                )
        row["duplicate_prompts"] = dups


# ---------------------------------------------------------------------------
# Inventory Extraction
# ---------------------------------------------------------------------------

def get_repo_git_last_modified() -> Dict[str, str]:
    """Return map of repo-relative path -> last git commit ISO date."""
    mapping: Dict[str, str] = {}
    try:
        proc = subprocess.run(
            ["git", "-C", str(REPO_ROOT), "log", "--format=COMMIT:%cI", "--name-only"],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            return mapping
        current_date = None
        for line in proc.stdout.splitlines():
            if line.startswith("COMMIT:"):
                current_date = line[len("COMMIT:"):].strip()
            elif line.strip() and current_date:
                rel = line.strip()
                if rel not in mapping:
                    mapping[rel] = current_date
    except Exception:
        pass
    return mapping


def parse_skill_frontmatter(path: Path) -> Tuple[str, str]:
    """Parse YAML frontmatter name and description from a SKILL.md file."""
    fallback_name = path.parent.name
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return fallback_name, ""

    name = fallback_name
    desc = ""
    if text.startswith("---"):
        end = text.find("\n---", 3)
        if end != -1:
            fm = text[3:end]
            m_name = re.search(r"^name:\s*(.+)$", fm, re.MULTILINE)
            if m_name:
                name = m_name.group(1).strip().strip("'\"")
            m_desc = re.search(r"^description:\s*(.+)$", fm, re.MULTILINE)
            if m_desc:
                desc = m_desc.group(1).strip().strip("'\"")
    return name, redact_secrets(desc)[:300]


def file_stats(path: Path) -> Tuple[int, int]:
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
        return len(text.splitlines()), len(text) // 4
    except OSError:
        return 0, 0


def build_inventory(all_skill_counts: Counter) -> List[Dict[str, Any]]:
    git_dates = get_repo_git_last_modified()
    items: List[Dict[str, Any]] = []

    def match_skill_count(skill_name: str, dir_name: str = "") -> int:
        # Match by frontmatter name, directory name, or plugin:skill suffix
        candidates = {skill_name}
        if dir_name:
            candidates.add(dir_name)
        total = 0
        for invoked_name, cnt in all_skill_counts.items():
            if invoked_name in candidates or any(invoked_name.endswith(":" + c) for c in candidates):
                total += cnt
        return total

    def add_file_item(
        path: Path,
        scope: str,
        kind: str,
        is_skill: bool = False,
        extra: Optional[Dict[str, Any]] = None,
    ) -> None:
        if not path.exists() or not path.is_file():
            return
        lines, approx_tokens = file_stats(path)
        rel_git = None
        try:
            rel = str(path.relative_to(REPO_ROOT))
            rel_git = git_dates.get(rel)
            display_path = rel
        except ValueError:
            display_path = str(path).replace(str(HOME), "~")

        entry: Dict[str, Any] = {
            "path": display_path,
            "scope": scope,
            "kind": kind,
            "line_count": lines,
            "approx_tokens": approx_tokens,
            "last_git_modified": rel_git,
        }
        if is_skill:
            sname, sdesc = parse_skill_frontmatter(path)
            cnt = match_skill_count(sname, path.parent.name)
            entry["name"] = sname
            entry["description"] = sdesc
            entry["invoked_in_window"] = cnt > 0
            entry["invocation_count"] = cnt
        if extra:
            entry.update(extra)
        items.append(entry)

    # 1. Repo-scoped Claude & Context files
    add_file_item(REPO_ROOT / ".claude" / "settings.json", "repo", "settings")
    add_file_item(REPO_ROOT / ".claude" / "launch.json", "repo", "config")
    agents_dir = REPO_ROOT / ".claude" / "agents"
    if agents_dir.exists():
        for f in sorted(agents_dir.glob("*.md")):
            add_file_item(f, "repo", "agent")

    # Repo context / spec docs
    docs_ctx = REPO_ROOT / "docs" / "context"
    if docs_ctx.exists():
        for f in sorted(docs_ctx.glob("*.md")):
            add_file_item(f, "repo", "context_file")
    add_file_item(REPO_ROOT / "docs" / "hero-roster-for-gemini.md", "repo", "context_file")
    add_file_item(REPO_ROOT / "art-source" / "models" / "mirella" / "AAA_RIG_SPEC.md", "nested", "context_file")

    # Per-project Claude memory files (repo-scoped memory stored under ~/.claude/projects/...)
    mem_dir = CC_PROJ_DIR / "memory"
    if mem_dir.exists():
        for f in sorted(mem_dir.glob("*.md")):
            add_file_item(f, "repo", "memory")

    # 2. User-scoped Claude files
    add_file_item(CC_DIR / "CLAUDE.md", "user", "context_file")
    add_file_item(CC_DIR / "settings.json", "user", "settings")

    # User-scoped MCP servers from ~/.claude.json
    claude_json = HOME / ".claude.json"
    if claude_json.exists():
        try:
            cj = json.loads(claude_json.read_text(encoding="utf-8", errors="replace"))
            for srv_name in sorted((cj.get("mcpServers") or {}).keys()):
                items.append(
                    {
                        "path": f"~/.claude.json#mcpServers.{srv_name}",
                        "scope": "user",
                        "kind": "mcp_server",
                        "name": srv_name,
                        "line_count": 0,
                        "approx_tokens": 0,
                        "last_git_modified": None,
                    }
                )
        except Exception:
            pass

    # User-scoped Antigravity MCP servers
    ag_mcp = AG_DIR / "mcp"
    if ag_mcp.exists():
        for entry in sorted(ag_mcp.iterdir()):
            if entry.is_dir():
                inst = entry / "instructions.md"
                lines, toks = file_stats(inst) if inst.exists() else (0, 0)
                tool_jsons = len(list(entry.glob("*.json")))
                items.append(
                    {
                        "path": str(entry).replace(str(HOME), "~"),
                        "scope": "user",
                        "kind": "mcp_server",
                        "name": entry.name,
                        "tool_definitions": tool_jsons,
                        "line_count": lines,
                        "approx_tokens": toks,
                        "last_git_modified": None,
                    }
                )

    # 3. User-scoped Claude skills (~/.claude/skills/**/SKILL.md)
    cc_skills = CC_DIR / "skills"
    if cc_skills.exists():
        for sk in sorted(cc_skills.rglob("SKILL.md")):
            add_file_item(sk, "user", "skill", is_skill=True)

    # 4. Built-in Antigravity skills (~/.gemini/antigravity/builtin/skills/**/SKILL.md)
    ag_builtin_skills = AG_DIR / "builtin" / "skills"
    if ag_builtin_skills.exists():
        for sk in sorted(ag_builtin_skills.rglob("SKILL.md")):
            add_file_item(sk, "user", "skill", is_skill=True)

    # 5. Plugin-scoped Claude skills, agents, commands, hooks (~/.claude/plugins/synced/)
    cc_plugins_synced = CC_DIR / "plugins" / "synced"
    if cc_plugins_synced.exists():
        seen_plugin_dirs = set()
        for sk in sorted(cc_plugins_synced.rglob("SKILL.md")):
            add_file_item(sk, "plugin", "skill", is_skill=True)
        for pj in sorted(cc_plugins_synced.rglob("plugin.json")):
            pdir = pj.parent.parent if pj.parent.name == ".claude-plugin" else pj.parent
            if pdir not in seen_plugin_dirs:
                seen_plugin_dirs.add(pdir)
                add_file_item(pj, "plugin", "plugin")
        for hk in sorted(cc_plugins_synced.rglob("hooks.json")):
            add_file_item(hk, "plugin", "hook")

    return items


# ---------------------------------------------------------------------------
# Summary Report Generation (01-extract-summary.md)
# ---------------------------------------------------------------------------

def build_summary_markdown(
    index_rows: List[Dict[str, Any]],
    inventory: List[Dict[str, Any]],
) -> str:
    by_harness: Counter = Counter(r["harness"] for r in index_rows)
    total_sessions = len(index_rows)
    total_human_turns = sum(r["human_turns"] for r in index_rows)
    total_tool_calls = sum(r["tool_calls"] for r in index_rows)
    total_errors = sum(r["tool_errors"] for r in index_rows)
    total_pd = sum(r["permission_denials"] for r in index_rows)
    total_corrections = sum(r["correction_turns"]["count"] for r in index_rows)
    total_restarts = sum(r["restarts"] for r in index_rows)
    total_compactions = sum(r["compactions"] for r in index_rows)
    total_subagents = sum(r["subagent_calls"] for r in index_rows)

    starts = [r["start"] for r in index_rows if r.get("start")]
    ends = [r["end"] for r in index_rows if r.get("end")]
    date_min = min(starts) if starts else "unknown"
    date_max = max(ends) if ends else "unknown"

    lines = [
        "# Phase 1 — Deterministic Extraction Summary",
        "",
        f"**Audit Date:** {AUDIT_DATE} (Window: last 30 days)  ",
        f"**Observed Session Range (UTC):** `{date_min}` → `{date_max}`  ",
        f"**Extractor:** `ai-audit/scripts/extract.py` (stdlib-only, deterministic, secrets redacted)",
        "",
        "## 1. Corpus Overview",
        "",
        "| Metric | Value |",
        "|---|---:|",
        f"| Total Top-Level Sessions | **{total_sessions}** |",
        f"| — Antigravity | {by_harness.get('antigravity', 0)} |",
        f"| — Claude Code | {by_harness.get('claude_code', 0)} |",
        f"| Total Human Turns | {total_human_turns} |",
        f"| Total Tool Calls | {total_tool_calls} |",
        f"| Total Tool Errors | {total_errors} |",
        f"| Total Permission Denials | {total_pd} |",
        f"| Total Correction Turns | {total_corrections} |",
        f"| Total Restarts | {total_restarts} |",
        f"| Total Compactions | {total_compactions} |",
        f"| Total Subagent / Swarm Calls | {total_subagents} |",
        f"| Sessions with Verify Signal after Last Edit | {sum(1 for r in index_rows if r['verify_signals'])} / {total_sessions} |",
        "",
        "## 2. Top 10 Sessions by `correction_turns + restarts`",
        "",
        "| Rank | Session ID | Harness | Corrections | Restarts | Total | Human Turns | Errors | Title / First Prompt |",
        "|---:|---|---|---:|---:|---:|---:|---:|---|",
    ]

    ranked = sorted(
        index_rows,
        key=lambda r: (-(r["correction_turns"]["count"] + r["restarts"]), -r["human_turns"], r["session_id"]),
    )
    for i, r in enumerate(ranked[:10], 1):
        c = r["correction_turns"]["count"]
        rs = r["restarts"]
        label = (r.get("title") or r.get("first_prompt") or "(untitled)").replace("\n", " ").replace("|", "\\|")[:65]
        lines.append(
            f"| {i} | `{r['session_id'][:8]}` | {r['harness']} | {c} | {rs} | **{c + rs}** | {r['human_turns']} | {r['tool_errors']} | {label} |"
        )

    # Skill aggregation across sessions + inventory
    skill_inv_totals: Counter = Counter()
    for r in index_rows:
        for sk, cnt in r["skill_invocations"].items():
            skill_inv_totals[sk] += cnt

    lines.extend([
        "",
        "## 3. Top 10 Most-Used Skills (in Window)",
        "",
        "| Rank | Skill | Invocations |",
        "|---:|---|---:|",
    ])
    if skill_inv_totals:
        for i, (sk, cnt) in enumerate(skill_inv_totals.most_common(10), 1):
            lines.append(f"| {i} | `{sk}` | {cnt} |")
    else:
        lines.append("| — | *(none invoked in window)* | 0 |")

    # Never-used skills (deduplicated by (scope, name))
    never_by_scope: Dict[str, List[str]] = defaultdict(list)
    seen_skill_keys = set()
    used_skill_names = set()
    for item in inventory:
        if item["kind"] == "skill":
            key = (item["scope"], item["name"])
            if item.get("invoked_in_window"):
                used_skill_names.add(item["name"])
            if key not in seen_skill_keys:
                seen_skill_keys.add(key)
                if not item.get("invoked_in_window"):
                    never_by_scope[item["scope"]].append(item["name"])

    total_unique_skills = len(seen_skill_keys)
    total_never = sum(len(v) for v in never_by_scope.values())

    lines.extend([
        "",
        f"## 4. Never-Used Skills ({total_never} of {total_unique_skills} unique scoped skills)",
        "",
    ])
    for scope in ("repo", "user", "plugin"):
        names = sorted(set(never_by_scope.get(scope, [])))
        if not names:
            continue
        preview = ", ".join(f"`{n}`" for n in names[:30])
        suffix = f" *(+{len(names) - 30} more — see `ai-audit/inventory.json`)*" if len(names) > 30 else ""
        lines.append(f"- **{scope}** ({len(names)}): {preview}{suffix}")

    # Inventory breakdown
    inv_counts: Counter = Counter((i["scope"], i["kind"]) for i in inventory)
    lines.extend([
        "",
        "## 5. Inventory Breakdown (`ai-audit/inventory.json`)",
        "",
        "| Scope | Kind | Count |",
        "|---|---|---:|",
    ])
    for (sc, kd), cnt in sorted(inv_counts.items()):
        lines.append(f"| {sc} | {kd} | {cnt} |")
    lines.append("")

    return "\n".join(lines)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main() -> int:
    AUDIT_DIR.mkdir(parents=True, exist_ok=True)
    DIGESTS_DIR.mkdir(parents=True, exist_ok=True)

    ag_sessions = extract_antigravity_sessions()
    cc_sessions = extract_claude_code_sessions()
    all_sessions = ag_sessions + cc_sessions
    all_sessions.sort(key=lambda x: (x[0]["start"] or "", x[0]["session_id"]))

    compute_duplicate_prompts(all_sessions)

    # Write digests
    for row, _, digest_md in all_sessions:
        out_path = DIGESTS_DIR / f"{row['session_id']}.md"
        out_path.write_text(digest_md, encoding="utf-8")

    # Write index.json
    index_rows = [row for row, _, _ in all_sessions]
    (AUDIT_DIR / "index.json").write_text(
        json.dumps(index_rows, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    # Aggregate skill invocations for inventory
    all_skill_counts: Counter = Counter()
    for r in index_rows:
        for sk, cnt in r["skill_invocations"].items():
            all_skill_counts[sk] += cnt

    # Write inventory.json
    inventory = build_inventory(all_skill_counts)
    (AUDIT_DIR / "inventory.json").write_text(
        json.dumps(inventory, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    # Write 01-extract-summary.md
    summary_md = build_summary_markdown(index_rows, inventory)
    (AUDIT_DIR / "01-extract-summary.md").write_text(summary_md, encoding="utf-8")

    print(
        f"Extracted {len(index_rows)} sessions "
        f"(antigravity={sum(1 for r in index_rows if r['harness']=='antigravity')}, "
        f"claude_code={sum(1 for r in index_rows if r['harness']=='claude_code')}), "
        f"{len(inventory)} inventory items."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
