#!/usr/bin/env python3
"""Phase 6 — Deterministic Ordinal Ranking for Procedura AI-Audit.

Stdlib-only script (run with `python3 -I ai-audit/scripts/rank.py`).
Computes exact priority scores for the 13 improvement areas covering VF-01..VF-32
and scorecard dimensions A1..F1, applies the 4 ordering rules on top of raw
priority, documents every rule-driven rank change, and validates 100% VF coverage.
"""

from __future__ import annotations

import json
import sys
from dataclasses import dataclass
from typing import List, Tuple

EFFORT_FACTOR = {
    5: 1.0,  # <1h
    4: 0.9,  # 1-3h
    3: 0.8,  # half-day
    2: 0.7,  # 1d
    1: 0.6,  # multi-day
}

EFFORT_LABEL = {
    5: "<1h",
    4: "1-3h",
    3: "half-day",
    2: "1d",
    1: "multi-day",
}

# Pillar weakness order derived from Phase 3 Scorecard (ai-audit/03-scorecard.md):
# - Context (A1=L0, A4=L0, C7=L0) & Verification (C1=L0, D3=L1) & Feedback (B6=L0, F1=L0)
#   are the weakest pillars (multiple L0s).
WEAKEST_PILLARS = {"context", "verification", "feedback"}


@dataclass(frozen=True)
class ImprovementArea:
    id: str
    title: str
    scope: str  # "repo" | "user" | "repo+user" | "habit"
    type: str  # context | skill | hook | permission | agent | codebase | habit
    pillar: str  # context | structure | alignment | verification | feedback
    root_cause: str
    impact: int
    frequency: int
    leverage: int
    confidence: int
    effort: int  # inverse: 5=<1h, 4=1-3h, 3=half-day, 2=1d, 1=multi-day
    is_security: bool  # Rule 1: E1-E3
    tier: int  # Rule 2: 0=security, 1=foundation (context/verification/harness), 2=automation/skills, 3=habit
    is_deterministic: bool  # Rule 3: hooks/lint/permissions/code > prose/habit
    vfs: Tuple[str, ...]
    dims: Tuple[str, ...]
    target_file: str
    first_change: str

    @property
    def priority(self) -> float:
        base = (self.impact * self.frequency * self.leverage * self.confidence) ** 0.25
        return round(base * EFFORT_FACTOR[self.effort], 4)


AREAS: List[ImprovementArea] = [
    ImprovementArea(
        id="AREA-01",
        title="Harden secrets, permissions, and GitHub identity guards",
        scope="repo+user",
        type="permission",
        pillar="alignment",
        root_cause="hook/permission",
        impact=5,
        frequency=4,
        leverage=5,
        confidence=5,
        effort=4,
        is_security=True,
        tier=0,
        is_deterministic=True,
        vfs=("VF-07", "VF-23", "VF-24", "VF-26"),
        dims=("E1", "E2", "E3", "C1", "C2", "A2", "D4"),
        target_file=".claude/settings.json",
        first_change="Add permissions.deny/ask rules & PreToolUse identity hook in .claude/settings.json, scrub email in SWARM_EXECUTION_PLAN.md:29, add .env.example (flag ~/.claude/settings.json:3 token for user-level rotation).",
    ),
    ImprovementArea(
        id="AREA-02",
        title="Create harness-neutral root AGENTS.md index and shared docs/TESTING.md",
        scope="repo",
        type="context",
        pillar="context",
        root_cause="context",
        impact=5,
        frequency=5,
        leverage=5,
        confidence=5,
        effort=4,
        is_security=False,
        tier=1,
        is_deterministic=False,
        vfs=("VF-01", "VF-14", "VF-31", "VF-32"),
        dims=("A1", "A2", "A4", "A5", "C3", "C7", "D1"),
        target_file="AGENTS.md",
        first_change="Create concise root AGENTS.md + CLAUDE.md pointer, promote procedura-live-test-recipe.md to docs/TESTING.md, and add VFX primitive ban to docs/context/STYLE_AND_FEEL.md.",
    ),
    ImprovementArea(
        id="AREA-03",
        title="Enforce pre-release boot gate, coordinator Stop hook, and quiet test telemetry",
        scope="repo",
        type="hook",
        pillar="verification",
        root_cause="codebase / hook",
        impact=5,
        frequency=4,
        leverage=5,
        confidence=5,
        effort=4,
        is_security=False,
        tier=1,
        is_deterministic=True,
        vfs=("VF-08", "VF-18", "VF-20"),
        dims=("C1", "C5", "D3", "D4"),
        target_file="package.json",
        first_change="Add verify:boot & verify:release to package.json, wire scripts/tsconfig.json into typecheck, gate Render on npm test, add Stop hook, and quiet MatchTelemetryRecorder.ts:948 in test mode.",
    ),
    ImprovementArea(
        id="AREA-04",
        title="Automate architectural fitness guards, asset budgets, bot invariants, and CI",
        scope="repo",
        type="codebase",
        pillar="verification",
        root_cause="codebase",
        impact=5,
        frequency=4,
        leverage=4,
        confidence=5,
        effort=3,
        is_security=False,
        tier=1,
        is_deterministic=True,
        vfs=("VF-05", "VF-15", "VF-16"),
        dims=("A2", "B3", "C1", "D3", "D4"),
        target_file="tools/lint-guards.mjs",
        first_change="Add tools/lint-guards.mjs (ban 48|96 tile math, speechSynthesis, opacity:0 modals), enforce GLB/portrait size limits in check-deck-assets.mjs, add bot-match invariants, and add .github/workflows/ci.yml.",
    ),
    ImprovementArea(
        id="AREA-05",
        title="Restore doc truth, archive stale Wave 4 plans, and add TOCs",
        scope="repo",
        type="context",
        pillar="context",
        root_cause="context",
        impact=4,
        frequency=4,
        leverage=4,
        confidence=5,
        effort=4,
        is_security=False,
        tier=1,
        is_deterministic=False,
        vfs=("VF-12", "VF-26"),
        dims=("A3", "A4", "A6", "D1"),
        target_file="docs/context/DESIGN_BIBLE.md",
        first_change="Move completed Wave 4 reports to docs/context/archive/, fix 7 broken refs and docs/ tracking & Render claims, add TOCs to all 7 docs >100L, and prune 4 stale e44d928 worktrees.",
    ),
    ImprovementArea(
        id="AREA-06",
        title="Isolate user-level Claude profiles and cut 24k startup skill bloat",
        scope="user",
        type="context",
        pillar="context",
        root_cause="harness config",
        impact=4,
        frequency=5,
        leverage=4,
        confidence=5,
        effort=4,
        is_security=False,
        tier=1,
        is_deterministic=True,
        vfs=("VF-17",),
        dims=("A2", "A3", "B2", "B4", "B5", "C4", "E1", "E2"),
        target_file="~/.claude/settings.json",
        first_change="[User-level ~/] Split personal vs DevClarity CLAUDE_CONFIG_DIR, move DevClarity prose out of ~/.claude/CLAUDE.md, remove unused cryptid-atlas MCP, and deduplicate 104 synced org skills.",
    ),
    ImprovementArea(
        id="AREA-07",
        title="Tune Antigravity sandbox allowlists and add workspace asset inbox",
        scope="repo+user",
        type="permission",
        pillar="alignment",
        root_cause="harness config",
        impact=4,
        frequency=5,
        leverage=4,
        confidence=4,
        effort=4,
        is_security=False,
        tier=1,
        is_deterministic=True,
        vfs=("VF-04", "VF-11", "VF-19", "VF-21", "VF-28"),
        dims=("C2", "C4", "F1"),
        target_file="~/.gemini/antigravity/settings.json",
        first_change="[User-level ~/] Allowlist rg, local .git/ writes, and Meshy domains in Antigravity sandbox; [Repo] add art-source/inbox/, *_meshy.sh to .gitignore, and disclaimer filter in extract.py.",
    ),
    ImprovementArea(
        id="AREA-08",
        title="Add hot-file anchor maps and incrementally decompose monoliths",
        scope="repo",
        type="codebase",
        pillar="structure",
        root_cause="codebase",
        impact=5,
        frequency=5,
        leverage=4,
        confidence=5,
        effort=2,
        is_security=False,
        tier=1,
        is_deterministic=True,
        vfs=("VF-02",),
        dims=("A1", "A4", "C5", "D2"),
        target_file="server/AGENTS.md",
        first_change="Add server/AGENTS.md & client/AGENTS.md line-anchor maps, extract first cohesive modules from GameRoom.ts (11,091L) & client hot files, and add entity/shared unit tests.",
    ),
    ImprovementArea(
        id="AREA-09",
        title="Package portable ship-to-render and codebase-gap-audit skills",
        scope="repo",
        type="skill",
        pillar="structure",
        root_cause="skill",
        impact=4,
        frequency=5,
        leverage=4,
        confidence=5,
        effort=3,
        is_security=False,
        tier=2,
        is_deterministic=False,
        vfs=("VF-06", "VF-09"),
        dims=("B1", "B3", "B5", "C7", "D1"),
        target_file=".agents/skills/ship-to-render/SKILL.md",
        first_change="Create .agents/skills/ship-to-render/SKILL.md, .agents/skills/codebase-gap-audit/SKILL.md, and docs/SPEC_TEMPLATE.md (Given/When/Then).",
    ),
    ImprovementArea(
        id="AREA-10",
        title="Package portable 3D asset, Meshy, and hero AAA polish skills",
        scope="repo",
        type="skill",
        pillar="structure",
        root_cause="skill",
        impact=4,
        frequency=4,
        leverage=4,
        confidence=5,
        effort=3,
        is_security=False,
        tier=2,
        is_deterministic=False,
        vfs=("VF-05", "VF-10", "VF-14"),
        dims=("B1", "B3", "B5", "C4"),
        target_file=".agents/skills/import-character-glb/SKILL.md",
        first_change="Create .agents/skills/import-character-glb/SKILL.md, .agents/skills/meshy-procedura-asset/SKILL.md, and .agents/skills/hero-aaa-polish/SKILL.md.",
    ),
    ImprovementArea(
        id="AREA-11",
        title="Establish monthly harness measurement and retro feedback loop",
        scope="repo",
        type="skill",
        pillar="feedback",
        root_cause="context / skill",
        impact=4,
        frequency=3,
        leverage=4,
        confidence=4,
        effort=4,
        is_security=False,
        tier=2,
        is_deterministic=True,
        vfs=("VF-19",),
        dims=("B6", "D5", "F1"),
        target_file=".agents/skills/retro-harness/SKILL.md",
        first_change="Wire npm run audit:harness -> python3 -I ai-audit/scripts/extract.py, add ai-audit/metrics-log.md template, standardize commit trailers, and add retro-harness skill.",
    ),
    ImprovementArea(
        id="AREA-12",
        title="Adopt fresh-session, worktree-isolation, and parallel fan-out habits",
        scope="habit",
        type="habit",
        pillar="alignment",
        root_cause="habit",
        impact=5,
        frequency=5,
        leverage=4,
        confidence=5,
        effort=5,
        is_security=False,
        tier=3,
        is_deterministic=False,
        vfs=("VF-03", "VF-13", "VF-22", "VF-27", "VF-30"),
        dims=("C3", "C5", "D2"),
        target_file="habit",
        first_change="Start fresh sessions after each milestone/compaction, isolate concurrent writers in worktrees, fan out /swarm on 2+ tracks, and open AcreMind in its own workspace.",
    ),
    ImprovementArea(
        id="AREA-13",
        title="Package playtest telemetry review and narrator audio skills",
        scope="repo",
        type="skill",
        pillar="feedback",
        root_cause="skill",
        impact=3,
        frequency=3,
        leverage=3,
        confidence=4,
        effort=3,
        is_security=False,
        tier=2,
        is_deterministic=False,
        vfs=("VF-25", "VF-29"),
        dims=("B1", "B3", "B5", "F1"),
        target_file=".agents/skills/playtest-telemetry-review/SKILL.md",
        first_change="Create .agents/skills/playtest-telemetry-review/SKILL.md and .agents/skills/narrator-audio/SKILL.md.",
    ),
]


def rule_sort_key(a: ImprovementArea) -> Tuple[int, int, int, int, float, str]:
    """Apply the 4 ordering rules deterministically on top of raw priority:

    Rule 1: Security issues (E1-E3) go first, whatever their score.
    Rule 2: Foundations before automation (tier 1 context/verification/harness
            above tier 2 skills/automation above tier 3 pure habits).
    Rule 3: Determinism over instructions (hooks/lint/permissions/code above
            prose/habit within the same tier when priority is close or within tier).
    Rule 4: Fix the weakest of the 5 pillars (context, verification, feedback)
            before strengthening a strong one (structure, alignment) within the same tier.
    """
    r1 = 0 if a.is_security else 1
    r2 = a.tier
    # Within tier 1 (foundations), keep weak-pillar + deterministic items prioritized,
    # then sort by raw priority descending; within tier 2, Rule 4 puts weakest pillar
    # (feedback) or deterministic measurement ahead only where tied/needed, while
    # preserving clear impact ordering.
    # Specifically, apply Rule 4 as a soft boost (+0.15) for weakest pillars and
    # Rule 3 as a soft boost (+0.10) for deterministic controls within the same tier,
    # while Rule 1 (security) and Rule 2 (tier) are strict lexicographic partitions.
    effective_score = a.priority
    if a.is_deterministic:
        effective_score += 0.10  # Rule 3 tie-break / boost within tier
    if a.pillar in WEAKEST_PILLARS:
        effective_score += 0.15  # Rule 4 boost for weakest pillars within tier
    return (r1, r2, 0 if a.is_security else 1, 0, -round(effective_score, 4), a.id)


def explain_rules(area: ImprovementArea, raw_rank: int, final_rank: int) -> str:
    applied: List[str] = []
    if area.is_security:
        applied.append("Rule 1 (Security E1-E3 first)")
    if area.tier == 1 and final_rank < raw_rank:
        applied.append("Rule 2 (Foundations before automation/habits)")
    if area.tier == 3 and final_rank > raw_rank:
        applied.append("Rule 2 & Rule 3 (Deterministic foundations before habits)")
    if area.is_deterministic and area.tier == 1 and not area.is_security:
        applied.append("Rule 3 (Determinism over prose)")
    if area.pillar in WEAKEST_PILLARS and not area.is_security:
        applied.append(f"Rule 4 (Weakest pillar: {area.pillar})")
    if not applied:
        applied.append("Raw priority")
    return "; ".join(applied)


def verify_vf_coverage() -> None:
    expected = {f"VF-{i:02d}" for i in range(1, 33)}
    covered = set()
    for a in AREAS:
        covered.update(a.vfs)
    missing = sorted(expected - covered)
    extra = sorted(covered - expected)
    if missing or extra:
        raise AssertionError(f"VF coverage mismatch: missing={missing}, extra={extra}")


def main() -> int:
    verify_vf_coverage()

    raw_sorted = sorted(AREAS, key=lambda a: (-a.priority, a.id))
    raw_rank_map = {a.id: i + 1 for i, a in enumerate(raw_sorted)}

    final_sorted = sorted(AREAS, key=rule_sort_key)

    rows = []
    print("# Phase 6 — Deterministic Ordinal Ranking Output\n")
    print(f"Total areas: {len(final_sorted)} | Verified findings covered: 32/32 (VF-01..VF-32)\n")
    print(
        f"{'Rank':<4} {'Raw':<4} {'ID':<8} {'Prio':<7} {'I/F/L/C/E':<10} {'Scope':<10} {'Pillar':<12} {'Rules Applied'}"
    )
    print("-" * 110)
    for idx, a in enumerate(final_sorted, start=1):
        rr = raw_rank_map[a.id]
        rules_str = explain_rules(a, rr, idx)
        delta = rr - idx
        delta_str = f"({delta:+d})" if delta != 0 else "(0)"
        scores = f"{a.impact}/{a.frequency}/{a.leverage}/{a.confidence}/{a.effort}"
        print(
            f"{idx:<4} {rr:<4} {a.id:<8} {a.priority:<7.4f} {scores:<10} {a.scope:<10} {a.pillar:<12} {delta_str} {rules_str}"
        )
        rows.append(
            {
                "rank": idx,
                "raw_rank": rr,
                "rank_delta": delta,
                "id": a.id,
                "title": a.title,
                "scope": a.scope,
                "type": a.type,
                "pillar": a.pillar,
                "root_cause": a.root_cause,
                "impact": a.impact,
                "frequency": a.frequency,
                "leverage": a.leverage,
                "confidence": a.confidence,
                "effort": a.effort,
                "effort_label": EFFORT_LABEL[a.effort],
                "effort_factor": EFFORT_FACTOR[a.effort],
                "priority": a.priority,
                "rules_applied": rules_str,
                "vfs": list(a.vfs),
                "dims": list(a.dims),
                "target_file": a.target_file,
                "first_change": a.first_change,
            }
        )

    if "--json" in sys.argv:
        print("\n" + json.dumps(rows, indent=2))

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
