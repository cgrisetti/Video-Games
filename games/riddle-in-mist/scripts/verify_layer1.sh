#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMPORT_LOG="/tmp/riddle_in_mist_import.log"
LOG_FILE="/tmp/riddle_in_mist_gut.log"

# If default user Application Support dir is not writable (e.g., restricted sandbox),
# route HOME to a writable scratch directory so Godot headless runs cleanly.
if [[ ! -w "${HOME}/Library/Application Support" ]] 2>/dev/null; then
  mkdir -p /tmp/godot_home
  export HOME="/tmp/godot_home"
fi

echo "==> [Layer 1] Step 1/2: Importing project resources & class_name registry..."
set +e
godot --headless --path "${PROJECT_DIR}" --import 2>&1 | tee "${IMPORT_LOG}"
IMPORT_EXIT=${PIPESTATUS[0]}
set -e

if [[ ${IMPORT_EXIT} -ne 0 ]]; then
  echo "FAIL: Godot --import exited with non-zero status (${IMPORT_EXIT})." >&2
  exit ${IMPORT_EXIT}
fi

if grep -qE "SCRIPT ERROR|Parse Error" "${IMPORT_LOG}"; then
  echo "FAIL: Detected SCRIPT ERROR or Parse Error during --import (${IMPORT_LOG})." >&2
  exit 1
fi

echo "==> [Layer 1] Step 2/2: Running GUT 9.7.x headless test suite..."
set +e
godot --headless --path "${PROJECT_DIR}" \
  -s addons/gut/gut_cmdln.gd \
  -gdir=res://tests/unit \
  -gexit 2>&1 | tee "${LOG_FILE}"
GUT_EXIT=${PIPESTATUS[0]}
set -e

if [[ ${GUT_EXIT} -ne 0 ]]; then
  echo "FAIL: GUT exited with non-zero status (${GUT_EXIT})." >&2
  exit ${GUT_EXIT}
fi

if grep -qE "SCRIPT ERROR|Parse Error" "${LOG_FILE}"; then
  echo "FAIL: Detected SCRIPT ERROR or Parse Error in GUT output (${LOG_FILE})." >&2
  exit 1
fi

echo "PASS: Layer 1 headless import + GUT 9.7.x suite passed with zero SCRIPT ERRORs."
