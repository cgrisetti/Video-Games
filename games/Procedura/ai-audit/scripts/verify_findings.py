#!/usr/bin/env python3
"""Deterministic verifier for Phase 5 of the Agent & Harness Audit.

Parses all findings from ai-audit/lenses/lens-01-*.md .. lens-08-*.md and
verifies every cited session ID, timestamp, and quote against ai-audit/digests/*.md.
"""

import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
AUDIT_DIR = ROOT / "ai-audit"
LENSES_DIR = AUDIT_DIR / "lenses"
DIGESTS_DIR = AUDIT_DIR / "digests"

EVIDENCE_RE = re.compile(
    r'^\s*(?:-\s*)?(?:evidence:\s*)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s+(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\s+"(.*)"\s*$'
)


def parse_lenses():
    findings = []
    for path in sorted(LENSES_DIR.glob("lens-*.md")):
        lens_num = path.name.split("-")[1]
        lines = path.read_text(encoding="utf-8").splitlines()
        cur = None
        in_evidence = False
        idx_in_lens = 0
        for lineno, line in enumerate(lines, 1):
            if line.startswith("- finding:"):
                if cur:
                    findings.append(cur)
                idx_in_lens += 1
                cur = {
                    "id": f"L{int(lens_num)}-{idx_in_lens}",
                    "lens": path.name,
                    "line": lineno,
                    "finding": line.split(":", 1)[1].strip(),
                    "evidence": [],
                    "frequency": "",
                    "cost": "",
                    "root_cause": "",
                    "fix": "",
                    "target": "",
                }
                in_evidence = False
            elif cur is not None:
                stripped = line.strip()
                if stripped.startswith("evidence:"):
                    rest = stripped.split(":", 1)[1].strip()
                    in_evidence = True
                    if rest:
                        cur["evidence"].append((lineno, rest))
                elif stripped.startswith("frequency:"):
                    in_evidence = False
                    cur["frequency"] = stripped.split(":", 1)[1].strip()
                elif stripped.startswith("cost:"):
                    in_evidence = False
                    cur["cost"] = stripped.split(":", 1)[1].strip()
                elif stripped.startswith("root_cause:"):
                    in_evidence = False
                    cur["root_cause"] = stripped.split(":", 1)[1].strip()
                elif stripped.startswith("fix:"):
                    in_evidence = False
                    cur["fix"] = stripped.split(":", 1)[1].strip()
                elif stripped.startswith("target:"):
                    in_evidence = False
                    cur["target"] = stripped.split(":", 1)[1].strip()
                elif in_evidence and stripped:
                    cur["evidence"].append((lineno, stripped))
        if cur:
            findings.append(cur)
    return findings


def normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def unescape_quote(q: str) -> str:
    return q.replace('\\"', '"').replace("\\\\", "\\")


def verify_evidence(findings):
    digest_cache = {}

    def get_digest(sid: str):
        if sid not in digest_cache:
            p = DIGESTS_DIR / f"{sid}.md"
            if p.exists():
                digest_cache[sid] = p.read_text(encoding="utf-8", errors="replace")
            else:
                digest_cache[sid] = None
        return digest_cache[sid]

    results = []
    for f in findings:
        ev_results = []
        for lineno, raw_ev in f["evidence"]:
            m = EVIDENCE_RE.match(raw_ev)
            if not m:
                ev_results.append({
                    "lineno": lineno,
                    "raw": raw_ev,
                    "status": "PARSE_FAIL",
                })
                continue
            sid, ts, quote_raw = m.group(1), m.group(2), m.group(3)
            quote = unescape_quote(quote_raw)
            text = get_digest(sid)
            if text is None:
                ev_results.append({
                    "lineno": lineno,
                    "sid": sid,
                    "ts": ts,
                    "quote": quote,
                    "status": "MISSING_DIGEST",
                })
                continue

            ts_found = ts in text
            exact_found = quote in text
            norm_found = normalize_ws(quote) in normalize_ws(text)
            # Also check case-insensitive normalized
            ci_found = normalize_ws(quote).lower() in normalize_ws(text).lower()

            # Check proximity if both found
            near_ts = False
            if ts_found and (exact_found or norm_found):
                # Find all occurrences of ts and check window of +/- 4000 chars
                q_norm = normalize_ws(quote)
                pos = 0
                while True:
                    idx = text.find(ts, pos)
                    if idx == -1:
                        break
                    window = normalize_ws(text[max(0, idx - 500): idx + 4500])
                    if q_norm in window:
                        near_ts = True
                        break
                    pos = idx + len(ts)

            status = "OK"
            if not exact_found and norm_found:
                status = "OK_NORM_WS"
            elif not norm_found and ci_found:
                status = "OK_CI"
            elif not ci_found:
                status = "QUOTE_MISMATCH"
            elif not ts_found:
                status = "TS_MISMATCH"
            elif not near_ts:
                status = "TS_FAR"

            ev_results.append({
                "lineno": lineno,
                "sid": sid,
                "ts": ts,
                "quote": quote,
                "ts_found": ts_found,
                "exact_found": exact_found,
                "norm_found": norm_found,
                "near_ts": near_ts,
                "status": status,
            })

        results.append({
            "id": f["id"],
            "lens": f["lens"],
            "finding": f["finding"],
            "frequency": f["frequency"],
            "cost": f["cost"],
            "root_cause": f["root_cause"],
            "target": f["target"],
            "evidence_checks": ev_results,
        })
    return results


def main():
    findings = parse_lenses()
    results = verify_evidence(findings)
    print(f"Total findings parsed: {len(results)}")
    by_lens = {}
    for r in results:
        by_lens[r["lens"]] = by_lens.get(r["lens"], 0) + 1
    for k, v in sorted(by_lens.items()):
        print(f"  {k}: {v}")

    issues = []
    ok_count = 0
    total_ev = 0
    for r in results:
        for ev in r["evidence_checks"]:
            total_ev += 1
            if ev["status"] in ("OK", "OK_NORM_WS"):
                ok_count += 1
            else:
                issues.append((r["id"], r["lens"], ev))

    print(f"\nTotal evidence citations: {total_ev}")
    print(f"Verified OK (exact/norm-ws): {ok_count}")
    print(f"Issues / non-exact matches: {len(issues)}")
    for fid, lens, ev in issues:
        print(f"  [{fid}] ({lens}:{ev['lineno']}) {ev['status']} sid={ev.get('sid','?')[:8]} ts={ev.get('ts','?')} near={ev.get('near_ts')} q={ev.get('quote', ev.get('raw'))[:100]!r}")

    # Also list single-session findings (1 / 31 or only 1 unique sid)
    print("\nSingle-session frequency check (freq starts with '1 /' or <=1 unique sid):")
    for r in results:
        sids = sorted({ev.get("sid") for ev in r["evidence_checks"] if ev.get("sid")})
        if r["frequency"].startswith("1 /") or len(sids) <= 1:
            print(f"  [{r['id']}] freq={r['frequency']!r} unique_cited_sids={len(sids)} cost={r['cost']!r} finding={r['finding'][:90]!r}")


if __name__ == "__main__":
    main()
