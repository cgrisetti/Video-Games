#!/usr/bin/env bash
set -euo pipefail

# Windowed Godot 4.7 Look-Dev Capture & 3x2 Contact-Sheet Generator
# Used by world-artist for closed multimodal PNG self-critique.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/../../../.." && pwd)"

SCENE_PATH="res://scenes/lookdev_gym/lookdev_gym.tscn"
OUT_DIR="/tmp/lookdev_sheet"
RESOLUTION="1280x800"
ARCHIVE_SLOT=""

usage() {
  cat <<'EOF'
Usage: render_lookdev_sheet.sh [options]
Options:
  --scene=<res://...>      Godot scene to capture (default: res://scenes/lookdev_gym/lookdev_gym.tscn)
  --out=<dir>              Output directory for PNGs, telemetry.json & contact_sheet.png (default: /tmp/lookdev_sheet)
  --resolution=<WxH>       Capture resolution (default: 1280x800; use 1920x1080 for 1080p perf lock)
  --archive=<slot>         Copy outputs into docs/captures/<slot>/ for Studio Board review
  -h, --help               Show this help
EOF
}

for arg in "$@"; do
  case "${arg}" in
    --scene=*)
      SCENE_PATH="${arg#--scene=}"
      ;;
    --out=*)
      OUT_DIR="${arg#--out=}"
      ;;
    --resolution=*)
      RESOLUTION="${arg#--resolution=}"
      ;;
    --archive=*)
      ARCHIVE_SLOT="${arg#--archive=}"
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "FAIL: Unknown argument '${arg}'" >&2
      usage >&2
      exit 2
      ;;
  esac
done

# Sandbox HOME fallback (consistent with verify_layer1.sh / verify_layer2.sh)
if [[ ! -w "${HOME}/Library/Application Support" ]] 2>/dev/null; then
  mkdir -p /tmp/godot_home
  export HOME="/tmp/godot_home"
fi

LOG_FILE="/tmp/riddle_in_mist_lookdev.log"
rm -rf "${OUT_DIR}"
mkdir -p "${OUT_DIR}"

echo "==> [World Artist] Running windowed Look-Dev capture (${SCENE_PATH} @ ${RESOLUTION} -> ${OUT_DIR})..."
set +e
godot --path "${PROJECT_DIR}" \
  --fixed-fps 60 \
  --resolution "${RESOLUTION}" \
  "${SCENE_PATH}" \
  -- --lookdev-capture --out="${OUT_DIR}" 2>&1 | tee "${LOG_FILE}"
GODOT_EXIT=${PIPESTATUS[0]}
set -e

if [[ ${GODOT_EXIT} -ne 0 ]]; then
  echo "FAIL: Look-Dev capture exited with non-zero status (${GODOT_EXIT})." >&2
  exit ${GODOT_EXIT}
fi

if grep -qE "SCRIPT ERROR|Parse Error|SHADER ERROR" "${LOG_FILE}"; then
  echo "FAIL: Detected SCRIPT ERROR, Parse Error, or SHADER ERROR during Look-Dev capture (${LOG_FILE})." >&2
  exit 1
fi

if [[ ! -s "${OUT_DIR}/telemetry.json" ]]; then
  echo "FAIL: Missing or empty ${OUT_DIR}/telemetry.json." >&2
  exit 1
fi

echo "==> [World Artist] Stitching labeled 3x2 contact_sheet.png..."
python3 - "${OUT_DIR}" "${RESOLUTION}" <<'PYEOF'
import json
import sys
from pathlib import Path
from PIL import Image, ImageDraw

out_dir = Path(sys.argv[1])
resolution = sys.argv[2]

shots = sorted(
    p for p in out_dir.glob("*.png")
    if p.name != "contact_sheet.png"
)
if not shots:
    print(f"FAIL: No PNG shots found in {out_dir}", file=sys.stderr)
    sys.exit(1)

telemetry = {}
tel_path = out_dir / "telemetry.json"
if tel_path.exists():
    telemetry = json.loads(tel_path.read_text(encoding="utf-8"))

p95 = telemetry.get("p95_frame_time_ms", None)
avg = telemetry.get("avg_frame_time_ms", None)
scene_name = telemetry.get("scene", "lookdev_gym")

cols = 3
rows = (len(shots) + cols - 1) // cols
tile_w, tile_h = 640, 400
pad = 16
header_h = 54
caption_h = 28

sheet_w = cols * tile_w + (cols + 1) * pad
sheet_h = header_h + rows * (tile_h + caption_h) + (rows + 1) * pad

sheet = Image.new("RGB", (sheet_w, sheet_h), (18, 22, 26))
draw = ImageDraw.Draw(sheet)

p95_txt = f"p95: {p95:.2f} ms" if isinstance(p95, (int, float)) else "p95: n/a"
avg_txt = f"avg: {avg:.2f} ms" if isinstance(avg, (int, float)) else "avg: n/a"
budget_ok = isinstance(p95, (int, float)) and p95 <= 16.7
badge_col = (95, 195, 130) if budget_ok else (235, 165, 75)

draw.text(
    (pad, 16),
    f"A Riddle in Mist — Look-Dev Contact Sheet | {scene_name} | {resolution} | {avg_txt} | {p95_txt} (budget <= 16.7 ms)",
    fill=badge_col,
)

for idx, shot_path in enumerate(shots):
    r = idx // cols
    c = idx % cols
    x = pad + c * (tile_w + pad)
    y = header_h + pad + r * (tile_h + caption_h + pad)

    img = Image.open(shot_path).convert("RGB")
    img.thumbnail((tile_w, tile_h), Image.Resampling.LANCZOS)
    bg = Image.new("RGB", (tile_w, tile_h), (10, 12, 14))
    ox = (tile_w - img.width) // 2
    oy = (tile_h - img.height) // 2
    bg.paste(img, (ox, oy))
    sheet.paste(bg, (x, y))
    draw.rectangle([x, y, x + tile_w - 1, y + tile_h - 1], outline=(58, 68, 76), width=1)
    draw.text((x + 6, y + tile_h + 6), shot_path.stem, fill=(215, 222, 228))

contact_path = out_dir / "contact_sheet.png"
sheet.save(contact_path)
print(f"PASS: Wrote {contact_path} ({len(shots)} shots, {p95_txt})")
PYEOF

if [[ -n "${ARCHIVE_SLOT}" ]]; then
  ARCHIVE_DIR="${PROJECT_DIR}/docs/captures/${ARCHIVE_SLOT}"
  mkdir -p "${ARCHIVE_DIR}"
  touch "${PROJECT_DIR}/docs/captures/.gdignore"
  cp "${OUT_DIR}"/*.png "${ARCHIVE_DIR}/"
  cp "${OUT_DIR}/telemetry.json" "${ARCHIVE_DIR}/telemetry.json"
  echo "==> [World Artist] Archived contact sheet + shots -> docs/captures/${ARCHIVE_SLOT}/"
fi

echo "PASS: Look-Dev capture complete -> ${OUT_DIR}/contact_sheet.png"
