#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

python3 - "${PROJECT_DIR}" <<'PY'
import glob
import json
import os
import sys

root = sys.argv[1]
roadmap_path = os.path.join(root, "docs", "ROADMAP.json")
eval_path = os.path.join(root, "docs", "EVAL_LOG.jsonl")
boards_dir = os.path.join(root, "docs", "boards")

if not os.path.exists(roadmap_path):
    print("ERROR: docs/ROADMAP.json not found.", file=sys.stderr)
    sys.exit(1)

with open(roadmap_path, "r", encoding="utf-8") as f:
    roadmap = json.load(f)

evals = {}
if os.path.exists(eval_path):
    with open(eval_path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rec = json.loads(line)
                evals[rec.get("milestone")] = rec

latest_eval = list(evals.values())[-1] if evals else None

print(f"=== {roadmap.get('project')} — Studio Control Plane ===")
print(f"Focus: {roadmap.get('current_focus_id')}  |  Updated: {roadmap.get('updated_at')}")
if latest_eval:
    print(
        f"Latest Verified: {latest_eval.get('milestone')} "
        f"({latest_eval.get('final_verdict')}, {latest_eval.get('gut_tests')} GUT tests / "
        f"{latest_eval.get('gut_assertions')} assertions, {latest_eval.get('topology')})"
    )
print()

icon = {"done": "[x]", "in_progress": "[~]", "next": "[>]", "blocked": "[!]", "planned": "[ ]"}
for ms in roadmap.get("milestones", []):
    items = ms.get("items", [])
    done_cnt = sum(1 for it in items if it.get("status") == "done")
    print(f"{ms['id']} — {ms['title']} ({done_cnt}/{len(items)} done, status={ms['status']})")
    for it in items:
        st = it.get("status", "planned")
        marker = icon.get(st, "[ ]")
        ev = evals.get(it["id"])
        extra = f" ({ev['gut_tests']} GUT)" if ev else f" ({it.get('topology', 'TBD')})"
        print(f"  {marker} {it['id']}: {it['title']}{extra}")
print()

print("Discipline Health:")
for d in roadmap.get("disciplines", []):
    print(f"  - {d['label']}: {d['score']}% [{d['status']}] — {d['summary']}")

board_files = sorted(glob.glob(os.path.join(boards_dir, "*.board.json")))
if board_files:
    print()
    print("Studio Boards & Human Annotations:")
    for bf in board_files:
        with open(bf, "r", encoding="utf-8") as f:
            b = json.load(f)
        cards = b.get("cards", [])
        stickies = [c for c in cards if c.get("type") == "sticky"]
        verdicts = {}
        ab_picks = []
        for c in cards:
            v = c.get("verdict")
            if v and v != "UNDECIDED":
                verdicts[v] = verdicts.get(v, 0) + 1
            if c.get("type") == "ab_compare" and c.get("winner"):
                ab_picks.append(f"{c.get('title', c.get('id'))} => {c.get('winner')}")
        v_str = ", ".join(f"{k}:{n}" for k, n in sorted(verdicts.items())) or "none"
        print(f"  * {b.get('id')} ({b.get('title')}): {len(cards)} cards, {len(stickies)} stickies, stamps=[{v_str}]")
        for pick in ab_picks:
            print(f"      A/B Decision: {pick}")
        for st in stickies:
            author = st.get("author", "human")
            body = (st.get("body") or "").strip().replace("\n", " ")
            if body:
                print(f"      Sticky ({author}): {body[:110]}")

handoffs_dir = os.path.join(root, ".agents", "handoffs")
handoff_files = sorted(
    p for p in glob.glob(os.path.join(handoffs_dir, "*.md"))
    if os.path.basename(p) not in ("README.md", "TEMPLATE_brief.md", "TEMPLATE_report.md")
)
if handoff_files:
    print()
    print("Active File-Backed Handoffs (.agents/handoffs/):")
    for hf in handoff_files[-6:]:
        meta = {}
        with open(hf, "r", encoding="utf-8") as f:
            lines = f.read().splitlines()
        if lines and lines[0].strip() == "---":
            for ln in lines[1:25]:
                if ln.strip() == "---":
                    break
                if ":" in ln:
                    k, v = ln.split(":", 1)
                    meta[k.strip()] = v.strip()
        rel = os.path.relpath(hf, root)
        print(f"  - {rel} (status={meta.get('status', '?')}, verdict={meta.get('verdict', '-')})")

pins_dir = os.path.join(root, "docs", "playtest_pins")
pin_files = sorted(glob.glob(os.path.join(pins_dir, "*.json")))
if pin_files:
    print()
    print(f"Recent In-Game F9 Playtest Pins ({len(pin_files)} total):")
    for pf in pin_files[-5:]:
        with open(pf, "r", encoding="utf-8") as f:
            pin = json.load(f)
        pos = pin.get("player_pos", [0, 0, 0])
        print(
            f"  ! {pin.get('pin_id')} [{pin.get('domain_id')}] "
            f"pos=({pos[0]}, {pos[1]}, {pos[2]}) surf={pin.get('surface_id')} "
            f"cam={pin.get('camera_state')} myth={pin.get('myth_state') or '-'} "
            f"note=\"{(pin.get('note') or '')[:60]}\""
        )

audio_path = os.path.join(root, "docs", "AUDIO_MANIFEST.json")
glb_files = sorted(
    glob.glob(os.path.join(root, "assets", "models", "**", "*.glb"), recursive=True)
    + glob.glob(os.path.join(root, "assets", "models", "**", "*.gltf"), recursive=True)
)
print()
print("Asset & Audio Pipeline Gates:")
print(f"  - .glb/.gltf Gate (./scripts/validate_glb.sh): {len(glb_files)} models in assets/models/")
if os.path.exists(audio_path):
    with open(audio_path, "r", encoding="utf-8") as f:
        am = json.load(f)
    counts = {}
    for cue in am.get("cues", []):
        st = cue.get("status", "unknown")
        counts[st] = counts.get(st, 0) + 1
    c_str = ", ".join(f"{k}:{v}" for k, v in sorted(counts.items()))
    print(f"  - Audio Manifest (docs/AUDIO_MANIFEST.json): {len(am.get('cues', []))} cues [{c_str}]")
PY
