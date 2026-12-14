---
name: narrator-audio
description: Author, dry-run, generate, master, and verify Alistair and Cecil commentary booth audio cues using scripts/narrator-lines.json and npm run gen:narrator without leaking .env keys or wasting TTS credits.
---

# Narrator Audio

Use this skill whenever adding, editing, or regenerating Alistair (`straight`) & Cecil (`chaos`) commentary booth lines in `scripts/narrator-lines.json` and `client/public/audio/narrator/`.

## Inputs

- **Cue change:** New or updated cue ID(s), category (from `shared/narratorTypes.ts`), speaker turns (`straight` = Alistair, `chaos` = Cecil), and optional negative `gapMs` (e.g., `-120` for comedic mid-sentence cut-ins).
- **Mode:** `subtitle-only` (`--manifest-only`, zero API calls) or `full-tts` (`--new-only` / `--only <cueId>`).

## Steps

1. **Check voice, tone, and trigger guardrails (`docs/context/STYLE_AND_FEEL.md`).**
   - `straight` (Alistair): Posh RP, pedantic bureaucratic exasperation, stereo pan `-0.18`.
   - `chaos` (Cecil): Velvety theatrical baritone, cheeky singsong, stereo pan `+0.18`.
   - **Hard Guardrails:** Deadpan, 8–10yo readable yet adult-witty; strictly gender-neutral (`"they"` on turret-dive lines); NEVER call Grommak `"the Captain"`; gate Grommak-specific cues strictly to `activeBossId === 'grommak'`; NEVER use browser `speechSynthesis`.

2. **Edit `scripts/narrator-lines.json` and validate schema.**
   - Ensure categories, hero IDs, and boss IDs match `shared/narratorTypes.ts`.
   - Run a zero-cost dry run to inspect exact character counts and cues that would be synthesized:
     ```bash
     npm run typecheck
     npm run gen:narrator -- --dry-run
     ```
   - For subtitle-only testing without spending TTS credits, run:
     ```bash
     npm run gen:narrator -- --manifest-only
     ```

3. **Checkpoint (TTS API Spend & Secret Safety Gate):**
   Before running live TTS generation:
   - Present the `--dry-run` cue list and per-voice character counts to the user and WAIT for explicit approval.
   - NEVER read, echo, or log `.env` (`ELEVENLABS_API_KEY` or Cartesia keys); `scripts/gen-narrator.ts` loads `.env` internally.

4. **Generate and master targeted audio clips.**
   - Generate only missing/changed clips (SHA-256 cached, `ffmpeg` mastered to mono `128k` `44.1kHz` `.mp3` with `loudnorm=I=-16:TP=-1.5:LRA=9`):
     ```bash
     npm run gen:narrator -- --new-only
     ```
     *(Or use `--only <cueId>` to regenerate a single cue; avoid `--force` unless intentionally re-voicing the entire bank.)*

5. **Verify manifest, file sizes, and release gate.**
   ```bash
   ls -lh client/public/audio/narrator/manifest.json
   npm run verify:release
   ```
   Confirm `manifest.json` updated cleanly, zero `speechSynthesis` lint violations exist, and test playback/ducking (`1.0 -> 0.62`) on isolated ports (`docs/TESTING.md`).

6. **Self-improvement check.**
   - If a new boss, hero, or narrator trigger edge case required manual cooldown/priority adjustments, document the rule in `docs/context/STYLE_AND_FEEL.md` and add a unit test in `server/src/__tests__/`.

## Output

- Updated cue ID(s) in `scripts/narrator-lines.json`.
- `--dry-run` character count summary and generated `.mp3` + `manifest.json` status.
- `npm run verify:release` pass confirmation.

## Anti-Patterns

- Reading or printing `.env` to check if `ELEVENLABS_API_KEY` is set (violates secret hygiene).
- Running `npm run gen:narrator -- --force` without approval (re-synthesizes every cue and burns TTS quota).
- Using `window.speechSynthesis` as a fallback for narrator or hero callouts.
- Calling Grommak `"the Captain"` or firing Grommak lines during Balgorath/Skald-Vyr/Brinemantle fights.
- Skipping `--dry-run` before invoking live TTS generation.
