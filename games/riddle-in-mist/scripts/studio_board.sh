#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${1:-4173}"

exec python3 "${PROJECT_DIR}/tools/studio_board/server.py" --host 127.0.0.1 --port "${PORT}"
