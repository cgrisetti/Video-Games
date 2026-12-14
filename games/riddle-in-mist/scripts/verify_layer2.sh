#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCENARIO="m0_ridge_and_bog"
OUT_DIR=""
ARCHIVE_CAPTURES=0

usage() {
  cat <<'EOF'
Usage: ./scripts/verify_layer2.sh [options] [out_dir] [scenario]
Options:
  --scenario=<name>   m0_ridge_and_bog | m1_loch_mor_full_loop | all (default: m0_ridge_and_bog)
  --out=<dir>         Override output directory (single-scenario runs)
  --archive           Copy verified PNGs + telemetry.json into docs/captures/<slot>/ for Studio Board
  -h, --help          Show this help
EOF
}

for arg in "$@"; do
  case "${arg}" in
    --scenario=*)
      SCENARIO="${arg#--scenario=}"
      ;;
    --out=*)
      OUT_DIR="${arg#--out=}"
      ;;
    --archive)
      ARCHIVE_CAPTURES=1
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      if [[ -z "${OUT_DIR}" ]]; then
        OUT_DIR="${arg}"
      else
        SCENARIO="${arg}"
      fi
      ;;
  esac
done

if [[ ! -w "${HOME}/Library/Application Support" ]] 2>/dev/null; then
  mkdir -p /tmp/godot_home
  export HOME="/tmp/godot_home"
fi

run_scenario() {
  local sc="$1"
  local target_out="$2"
  local archive_slot=""
  local required_pngs=()

  case "${sc}" in
    m0_ridge_and_bog)
      archive_slot="m0"
      if [[ -z "${target_out}" ]]; then target_out="/tmp/verify_m0"; fi
      required_pngs=(
        "01_ridge_vista.png"
        "02_listening_gaze.png"
        "03_croft_dither.png"
        "04_mire_margin.png"
      )
      ;;
    m1_loch_mor_full_loop)
      archive_slot="m1"
      if [[ -z "${target_out}" ]]; then target_out="/tmp/verify_m1"; fi
      required_pngs=(
        "01_ridge_croft_sightline.png"
        "02_threshold_recovery_cairn.png"
        "03_croft_parley_hearth.png"
        "04_folio_800p_spread.png"
        "05_surge_promontory_flood.png"
        "06_resolved_loch_mor.png"
      )
      ;;
    *)
      echo "FAIL: Unknown Layer 2 scenario '${sc}'. Supported: m0_ridge_and_bog, m1_loch_mor_full_loop, all" >&2
      exit 2
      ;;
  esac

  local log_file="/tmp/riddle_in_mist_layer2_${sc}.log"

  rm -rf "${target_out}"
  mkdir -p "${target_out}"

  echo "==> [Layer 2] Running windowed 60 Hz deterministic replay (${sc} -> ${target_out})..."
  set +e
  godot --path "${PROJECT_DIR}" \
    --fixed-fps 60 \
    --resolution 1280x800 \
    res://scenes/harness/replay_runner.tscn \
    -- --scenario="${sc}" --out="${target_out}" 2>&1 | tee "${log_file}"
  local godot_exit=${PIPESTATUS[0]}
  set -e

  if [[ ${godot_exit} -ne 0 ]]; then
    echo "FAIL: Layer 2 ReplayRunner (${sc}) exited with non-zero status (${godot_exit})." >&2
    exit ${godot_exit}
  fi

  if grep -qE "SCRIPT ERROR|Parse Error|SHADER ERROR" "${log_file}"; then
    echo "FAIL: Detected SCRIPT ERROR, Parse Error, or SHADER ERROR in Layer 2 output (${log_file})." >&2
    exit 1
  fi

  if [[ ! -s "${target_out}/telemetry.json" ]]; then
    echo "FAIL: Missing or empty ${target_out}/telemetry.json." >&2
    exit 1
  fi

  local png
  for png in "${required_pngs[@]}"; do
    if [[ ! -s "${target_out}/${png}" ]]; then
      echo "FAIL: Missing or empty keyframe PNG: ${target_out}/${png}." >&2
      exit 1
    fi
  done

  if [[ ${ARCHIVE_CAPTURES} -eq 1 && -n "${archive_slot}" ]]; then
    local archive_dir="${PROJECT_DIR}/docs/captures/${archive_slot}"
    mkdir -p "${archive_dir}"
    touch "${PROJECT_DIR}/docs/captures/.gdignore"
    cp "${target_out}/telemetry.json" "${archive_dir}/telemetry.json"
    for png in "${required_pngs[@]}"; do
      cp "${target_out}/${png}" "${archive_dir}/${png}"
    done
    echo "==> [Layer 2] Archived ${#required_pngs[@]} PNGs + telemetry.json -> docs/captures/${archive_slot}/"
  fi

  echo "PASS: Layer 2 windowed 60 Hz replay (${sc}) passed with telemetry.json + all ${#required_pngs[@]} PNGs."
}

if [[ "${SCENARIO}" == "all" ]]; then
  run_scenario "m0_ridge_and_bog" ""
  run_scenario "m1_loch_mor_full_loop" ""
else
  run_scenario "${SCENARIO}" "${OUT_DIR}"
fi
