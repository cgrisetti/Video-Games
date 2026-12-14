#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_DIR="${1:-res://assets/models}"
LOG_FILE="/tmp/riddle_in_mist_glb_validate.log"

if [[ ! -w "${HOME}/Library/Application Support" ]] 2>/dev/null; then
  mkdir -p /tmp/godot_home
  export HOME="/tmp/godot_home"
fi

echo "==> [Asset Gate] Validating .glb/.gltf import contracts under ${TARGET_DIR}..."
set +e
godot --headless --path "${PROJECT_DIR}" \
  -s res://scripts/validate_glb.gd \
  -- --dir="${TARGET_DIR}" 2>&1 | tee "${LOG_FILE}"
EXIT_CODE=${PIPESTATUS[0]}
set -e

if [[ ${EXIT_CODE} -ne 0 ]]; then
  echo "FAIL: validate_glb.gd exited with status ${EXIT_CODE}." >&2
  exit ${EXIT_CODE}
fi

if grep -qE "SCRIPT ERROR|Parse Error" "${LOG_FILE}"; then
  echo "FAIL: Detected SCRIPT ERROR or Parse Error during .glb validation." >&2
  exit 1
fi
