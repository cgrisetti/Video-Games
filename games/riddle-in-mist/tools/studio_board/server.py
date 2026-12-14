#!/usr/bin/env python3
"""
A Riddle in Mist — Local Studio Board Server (Zero Dependencies)
Serves the interactive Roadmap + tldraw-style Storyboard / Feature Compare UI
and reads/writes git-tracked JSON files under docs/ROADMAP.json and docs/boards/.
"""

import argparse
import glob
import json
import mimetypes
import os
import re
import sys
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WEB_DIR = os.path.dirname(os.path.abspath(__file__))
ROADMAP_PATH = os.path.join(ROOT_DIR, "docs", "ROADMAP.json")
EVAL_LOG_PATH = os.path.join(ROOT_DIR, "docs", "EVAL_LOG.jsonl")
BOARDS_DIR = os.path.join(ROOT_DIR, "docs", "boards")
PINS_DIR = os.path.join(ROOT_DIR, "docs", "playtest_pins")
HANDOFFS_DIR = os.path.join(ROOT_DIR, ".agents", "handoffs")
AUDIO_MANIFEST_PATH = os.path.join(ROOT_DIR, "docs", "AUDIO_MANIFEST.json")

BOARD_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,47}$")


def _safe_repo_path(rel_path: str):
    clean = urllib.parse.unquote(rel_path).lstrip("/")
    candidate = os.path.abspath(os.path.join(ROOT_DIR, clean))
    if os.path.commonpath([ROOT_DIR, candidate]) != ROOT_DIR:
        return None
    return candidate


def _read_json(path: str, default=None):
    if not os.path.exists(path):
        return default
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def _write_json_atomic(path: str, payload):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp_path = path + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.replace(tmp_path, path)


def _list_repo_assets():
    def _scan(pattern: str):
        matches = sorted(glob.glob(os.path.join(ROOT_DIR, pattern), recursive=True))
        return [os.path.relpath(p, ROOT_DIR).replace(os.sep, "/") for p in matches if os.path.isfile(p)]

    return {
        "concepts": _scan("docs/concepts/*.png"),
        "captures": _scan("docs/captures/**/*.png") + _scan("docs/playtest_pins/*.png"),
        "mockups": _scan("docs/mockups/*.html"),
    }


def _list_playtest_pins():
    if not os.path.isdir(PINS_DIR):
        return []
    pins = []
    for path in sorted(glob.glob(os.path.join(PINS_DIR, "*.json")), reverse=True):
        data = _read_json(path)
        if not isinstance(data, dict):
            continue
        img_file = data.get("image_file") or ""
        img_rel = f"docs/playtest_pins/{img_file}" if img_file else ""
        if img_rel and not os.path.isfile(os.path.join(ROOT_DIR, img_rel)):
            img_rel = ""
        data["image_rel"] = img_rel
        data["json_rel"] = os.path.relpath(path, ROOT_DIR).replace(os.sep, "/")
        pins.append(data)
    return pins


def _list_handoffs():
    if not os.path.isdir(HANDOFFS_DIR):
        return []
    result = []
    skip = {"README.md", "TEMPLATE_brief.md", "TEMPLATE_report.md"}
    for path in sorted(glob.glob(os.path.join(HANDOFFS_DIR, "*.md")), reverse=True):
        base = os.path.basename(path)
        if base in skip:
            continue
        meta = {}
        with open(path, "r", encoding="utf-8") as f:
            lines = f.read().splitlines()
        if lines and lines[0].strip() == "---":
            for ln in lines[1:30]:
                if ln.strip() == "---":
                    break
                if ":" in ln:
                    k, v = ln.split(":", 1)
                    meta[k.strip()] = v.strip()
        result.append(
            {
                "file": os.path.relpath(path, ROOT_DIR).replace(os.sep, "/"),
                "name": base,
                "milestone": meta.get("milestone", ""),
                "role": meta.get("role", ""),
                "status": meta.get("status", ""),
                "verdict": meta.get("verdict", ""),
            }
        )
    return result


def _list_boards():
    os.makedirs(BOARDS_DIR, exist_ok=True)
    result = []
    for path in sorted(glob.glob(os.path.join(BOARDS_DIR, "*.board.json"))):
        data = _read_json(path, {})
        if not isinstance(data, dict):
            continue
        bid = data.get("id") or os.path.basename(path).replace(".board.json", "")
        result.append(
            {
                "id": bid,
                "title": data.get("title", bid),
                "subtitle": data.get("subtitle", ""),
                "card_count": len(data.get("cards", [])),
                "updated_at": data.get("updated_at", ""),
            }
        )
    return result


def _read_eval_log():
    records = []
    if os.path.exists(EVAL_LOG_PATH):
        with open(EVAL_LOG_PATH, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    try:
                        records.append(json.loads(line))
                    except json.JSONDecodeError:
                        pass
    return records


def _build_agent_digest(board: dict) -> str:
    lines = [
        f"# Studio Board Digest: {board.get('title', board.get('id', 'Untitled'))}",
        f"- File: `docs/boards/{board.get('id', 'board')}.board.json`",
        f"- Updated: `{board.get('updated_at', 'unknown')}`",
        "",
    ]

    verdicts = [c for c in board.get("cards", []) if c.get("verdict") and c.get("verdict") != "UNDECIDED"]
    if verdicts:
        lines.append("## Verdict Stamps")
        for c in verdicts:
            lines.append(f"- **[{c['verdict']}]** `{c.get('type')}` — {c.get('title') or c.get('id')}")
        lines.append("")

    ab_cards = [c for c in board.get("cards", []) if c.get("type") == "ab_compare"]
    if ab_cards:
        lines.append("## A/B Feature Comparisons")
        for c in ab_cards:
            winner = c.get("winner") or "UNDECIDED"
            lines.append(f"- **{c.get('title', c.get('id'))}** → Winner: **{winner}**")
            if c.get("rationale"):
                lines.append(f"  - Rationale: {c['rationale']}")
        lines.append("")

    stickies = [c for c in board.get("cards", []) if c.get("type") == "sticky" and (c.get("body") or "").strip()]
    if stickies:
        lines.append("## Sticky Notes & Feedback")
        for s in stickies:
            author = s.get("author", "human")
            body = (s.get("body") or "").strip().replace("\n", " / ")
            lines.append(f"- ({author}) {body}")
        lines.append("")

    beats = [c for c in board.get("cards", []) if c.get("type") == "beat"]
    if beats:
        lines.append("## Storyboard Beats")
        for b in beats:
            cam = b.get("camera_state", "")
            stamp = b.get("verdict", "UNDECIDED")
            lines.append(f"- **{b.get('beat_num', '')} {b.get('title', '')}** ({cam}) [{stamp}]: {(b.get('body') or '').strip()}")
        lines.append("")

    arrows = board.get("arrows", [])
    if arrows:
        card_map = {c.get("id"): c.get("title") or c.get("id") for c in board.get("cards", [])}
        lines.append("## Flow Connections")
        for a in arrows:
            src = card_map.get(a.get("from"), a.get("from"))
            dst = card_map.get(a.get("to"), a.get("to"))
            lbl = f" ({a['label']})" if a.get("label") else ""
            lines.append(f"- {src} -> {dst}{lbl}")
        lines.append("")

    return "\n".join(lines).strip() + "\n"


class StudioBoardHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # Keep stdout clean unless debugging
        pass

    def _send_json(self, status: int, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, path: str):
        if not path or not os.path.isfile(path):
            self.send_error(HTTPStatus.NOT_FOUND, "File not found")
            return
        ctype, _ = mimetypes.guess_type(path)
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype = f"{ctype}; charset=utf-8"
        with open(path, "rb") as f:
            data = f.read()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _read_body_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(raw.decode("utf-8"))

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/" or path == "/index.html":
            return self._send_file(os.path.join(WEB_DIR, "index.html"))
        if path in ("/styles.css", "/app.js"):
            return self._send_file(os.path.join(WEB_DIR, path.lstrip("/")))

        if path.startswith("/repo/"):
            target = _safe_repo_path(path[len("/repo/"):])
            return self._send_file(target)

        if path == "/api/state":
            glb_paths = sorted(
                glob.glob(os.path.join(ROOT_DIR, "assets", "models", "**", "*.glb"), recursive=True)
                + glob.glob(os.path.join(ROOT_DIR, "assets", "models", "**", "*.gltf"), recursive=True)
            )
            return self._send_json(
                HTTPStatus.OK,
                {
                    "roadmap": _read_json(ROADMAP_PATH, {}),
                    "eval_log": _read_eval_log(),
                    "boards": _list_boards(),
                    "assets": _list_repo_assets(),
                    "playtest_pins": _list_playtest_pins(),
                    "handoffs": _list_handoffs(),
                    "audio_manifest": _read_json(AUDIO_MANIFEST_PATH, {}),
                    "glb_models": [os.path.relpath(p, ROOT_DIR).replace(os.sep, "/") for p in glb_paths],
                },
            )

        if path.startswith("/api/boards/"):
            board_id = path[len("/api/boards/"):].strip("/")
            if not BOARD_ID_RE.match(board_id):
                return self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid board id"})
            bpath = os.path.join(BOARDS_DIR, f"{board_id}.board.json")
            data = _read_json(bpath)
            if data is None:
                return self._send_json(HTTPStatus.NOT_FOUND, {"error": "Board not found"})
            return self._send_json(HTTPStatus.OK, data)

        if path.startswith("/api/agent-digest/"):
            board_id = path[len("/api/agent-digest/"):].strip("/")
            if not BOARD_ID_RE.match(board_id):
                return self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid board id"})
            bpath = os.path.join(BOARDS_DIR, f"{board_id}.board.json")
            data = _read_json(bpath)
            if data is None:
                return self._send_json(HTTPStatus.NOT_FOUND, {"error": "Board not found"})
            return self._send_json(HTTPStatus.OK, {"digest": _build_agent_digest(data)})

        self.send_error(HTTPStatus.NOT_FOUND, "Unknown endpoint")

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        try:
            payload = self._read_body_json()
        except Exception as exc:
            return self._send_json(HTTPStatus.BAD_REQUEST, {"error": f"Invalid JSON: {exc}"})

        if path == "/api/roadmap":
            if not isinstance(payload, dict) or "milestones" not in payload:
                return self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid roadmap payload"})
            _write_json_atomic(ROADMAP_PATH, payload)
            return self._send_json(HTTPStatus.OK, {"ok": True})

        if path == "/api/boards":
            raw_id = str(payload.get("id", "")).strip().lower()
            raw_id = re.sub(r"[^a-z0-9_-]+", "_", raw_id).strip("_")
            if not BOARD_ID_RE.match(raw_id):
                return self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Board id must be lowercase alphanumeric/underscore"})
            bpath = os.path.join(BOARDS_DIR, f"{raw_id}.board.json")
            if os.path.exists(bpath):
                return self._send_json(HTTPStatus.CONFLICT, {"error": "Board already exists"})
            board = {
                "schema_version": 1,
                "id": raw_id,
                "title": payload.get("title") or raw_id.replace("_", " ").title(),
                "subtitle": payload.get("subtitle") or "Interactive Storyboard & Feature Comparison Canvas",
                "updated_at": payload.get("updated_at") or "",
                "viewport": {"x": 80, "y": 60, "zoom": 0.9},
                "frames": [],
                "cards": [
                    {
                        "id": "sticky_welcome",
                        "type": "sticky",
                        "x": 120,
                        "y": 120,
                        "w": 260,
                        "h": 170,
                        "color": "amber",
                        "author": "human",
                        "title": "Board Goal",
                        "body": "Drop Storyboard Beats, A/B Feature Compares, live HTML Mockups, or Concept-vs-Godot Diffs here. Everything auto-saves to git JSON for game-designer.",
                        "verdict": "UNDECIDED",
                    }
                ],
                "arrows": [],
                "strokes": [],
            }
            _write_json_atomic(bpath, board)
            return self._send_json(HTTPStatus.CREATED, board)

        if path.startswith("/api/boards/"):
            board_id = path[len("/api/boards/"):].strip("/")
            if not BOARD_ID_RE.match(board_id):
                return self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid board id"})
            if not isinstance(payload, dict):
                return self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid board payload"})
            payload["id"] = board_id
            bpath = os.path.join(BOARDS_DIR, f"{board_id}.board.json")
            _write_json_atomic(bpath, payload)
            return self._send_json(HTTPStatus.OK, {"ok": True, "id": board_id})

        self.send_error(HTTPStatus.NOT_FOUND, "Unknown endpoint")


def main():
    parser = argparse.ArgumentParser(description="Run A Riddle in Mist Studio Board server.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=4173)
    args = parser.parse_args()

    os.makedirs(BOARDS_DIR, exist_ok=True)
    server = ThreadingHTTPServer((args.host, args.port), StudioBoardHandler)
    print(f"A Riddle in Mist — Studio Board running at http://{args.host}:{args.port}")
    print(f"Workspace: {ROOT_DIR}")
    print("Press Ctrl+C to stop.")
    sys.stdout.flush()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping Studio Board server.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
