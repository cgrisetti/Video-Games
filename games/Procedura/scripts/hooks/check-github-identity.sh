#!/usr/bin/env bash
set -euo pipefail

EXPECTED_GH_USER="${PROCEDURA_GITHUB_USER:-cgrisetti}"
EXPECTED_REPO_SLUG="cgrisetti/procedura"

FORCE_CHECK=false
if [[ "${1:-}" == "--force" ]]; then
  FORCE_CHECK=true
fi

CMD=""
if [[ "$FORCE_CHECK" == false ]]; then
  if [[ ! -t 0 ]]; then
    PAYLOAD="$(cat || true)"
    if [[ -n "$PAYLOAD" ]]; then
      if command -v jq >/dev/null 2>&1; then
        CMD="$(printf '%s' "$PAYLOAD" | jq -r '.tool_input.command // empty' 2>/dev/null || true)"
      else
        CMD="$PAYLOAD"
      fi
    fi
  fi

  # Fast-path exit when invoked as a PreToolUse hook for non-git/gh commands.
  if [[ -n "$CMD" ]]; then
    if ! printf '%s' "$CMD" | grep -Eq '(^|[;&|[:space:]])(git[[:space:]]+(commit|push)|gh[[:space:]])'; then
      exit 0
    fi
  fi
fi

# 1. Verify git author identity is configured and not a work email.
GIT_NAME="$(git config user.name 2>/dev/null || true)"
GIT_EMAIL="$(git config user.email 2>/dev/null || true)"

if [[ -z "$GIT_NAME" || -z "$GIT_EMAIL" ]]; then
  echo "ERROR: git user.name or user.email is unset. Configure your personal identity for ${EXPECTED_REPO_SLUG}." >&2
  exit 2
fi

if printf '%s' "$GIT_EMAIL" | grep -qi 'devclarity'; then
  echo "ERROR: git user.email appears to be a work address (contains 'devclarity'). Set your personal git email for ${EXPECTED_REPO_SLUG}." >&2
  exit 2
fi

# 2. Verify origin remote targets cgrisetti/procedura when configured.
ORIGIN_URL="$(git remote get-url origin 2>/dev/null || true)"
if [[ -n "$ORIGIN_URL" ]]; then
  if ! printf '%s' "$ORIGIN_URL" | grep -qi "$EXPECTED_REPO_SLUG"; then
    echo "ERROR: origin remote (${ORIGIN_URL}) does not match expected ${EXPECTED_REPO_SLUG}." >&2
    exit 2
  fi
fi

# 3. Verify active GitHub CLI account is cgrisetti.
if command -v gh >/dev/null 2>&1; then
  GH_STATUS="$(gh auth status 2>&1 || true)"
  if printf '%s' "$GH_STATUS" | grep -Eqi 'operation not permitted|permission denied'; then
    # Sandboxed local sessions cannot read ~/.config/gh/config.yml; allow local git commits.
    if printf '%s' "$CMD" | grep -Eq '(^|[;&|[:space:]])(git[[:space:]]+push|gh[[:space:]])'; then
      echo "WARN: Unable to read gh config inside sandbox; verify active gh user is ${EXPECTED_GH_USER} before pushing." >&2
    fi
    exit 0
  fi

  ACTIVE_USER="$(
    printf '%s\n' "$GH_STATUS" | awk '
      /Logged in to github\.com account / {
        sub(/^.*account /, "")
        sub(/[[:space:]].*$/, "")
        last_user = $0
      }
      /Active account:[[:space:]]*true/ {
        if (last_user != "") {
          active = last_user
        }
      }
      END {
        if (active != "") print active
        else if (last_user != "") print last_user
      }
    '
  )"

  if [[ -n "$ACTIVE_USER" && "$ACTIVE_USER" != "$EXPECTED_GH_USER" ]]; then
    echo "ERROR: Active GitHub CLI account is '${ACTIVE_USER}', expected '${EXPECTED_GH_USER}' for ${EXPECTED_REPO_SLUG}." >&2
    echo "Fix: gh auth switch --user ${EXPECTED_GH_USER}" >&2
    exit 2
  fi
fi

exit 0
