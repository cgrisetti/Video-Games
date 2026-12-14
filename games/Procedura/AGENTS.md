# Legends of Procedura — Agent Index

Harness-neutral entrypoint for **Antigravity** and **Claude Code**. Keep this file under 120 lines; read deeper docs on demand using their TOCs.

## Architecture Snapshot
- **Game:** 2v2 browser top-down 3D MOBA/ARPG extraction brawler (Three.js + TypeScript + Express/Socket.IO).
- **World & Map:** `TILE_SIZE = 64` (`shared/balance/world.ts`); 19-tile symmetric hex-diamond (`17`-tile placement cap, `2` permanent chasms); dual fountains (`(-2,-2)`, `(+2,+2)`) + `(0,0)` Drawbridge Crucible + Sky-Zeppelin extraction zone.
- **Act Timers (`shared/balance/pacing.ts`):** Act 1 Land Grab `0:00–4:30` (`0–270s`), Act 2 Turf War `4:30–12:00` (`270–720s`), Act 3 Crucible & Collapse Fog `12:00–15:00` (`720–900s`).
- **Decks:** 4 active 12-archetype / 18-card Poker decks (`emerald_weald`, `ironpeak_delve`, `frostpeak_spire`, `sunken_empire`) with strict 4×4 deck×biome texture isolation.
- **Deploy:** Render auto-deploys on pushes to `main` (`render.yaml`, live URL `https://procedura-ypo5.onrender.com/api/health`).

## Canonical Commands
- Typecheck: `npm run typecheck`
- Tests: `npm run test` (`npm run test:server`, `npm run test:client`)
- Asset gate: `npm run check:deck-assets:strict`
- Production build: `npm run build` (runs strict deck-asset check + server `tsc` + client `tsc` & `vite build`)
- Asset tools: `npm run compress-models`, `npm run gen:narrator`
- Release / guard gates (when wired in `package.json`): `npm run lint:guards`, `npm run verify:boot`, `npm run verify:release`
- Live browser & headless sim testing: see `docs/TESTING.md`

## Repo Map
- `server/` — Authoritative Node.js game server (`server/src/GameRoom.ts`, `server/src/game/`, `server/src/__tests__/`, `server/src/__sim/`)
- `client/` — Three.js + Vite client (`client/src/main.ts`, `client/src/scene/`, `client/src/three/`, `client/src/entities/`, `client/src/ui/`, `client/src/audio/`)
- `shared/` — Shared contracts & balance (`shared/protocol.ts`, `shared/heroData.ts`, `shared/balanceConfig.ts`, `shared/worldBosses.ts`, `shared/themedDecks.ts`, `shared/skillTrees.ts`)
- `docs/TESTING.md` — Isolated live browser test recipe, dev hooks, prop gallery, and headless sims
- `docs/SESSION_HYGIENE.md` — Fresh-session, worktree-isolation, and parallel `/swarm` operating habits
- `docs/hero-roster-for-gemini.md` — Detailed hero kit/role design export
- `tools/` — Asset verification (`tools/check-deck-assets.mjs`), compression (`tools/compress-models.mjs`)
- `.claude/launch.json` — Dev (`:3001`/`:5173`) and isolated test (`:3101`/`:5174`) server profiles
- `.claude/agents/` — Role-tiered Claude Code subagent specs (`.claude/agents/track-worker.md`, `.claude/agents/spec-verifier.md`)

## Doc Authority Hierarchy (`docs/context/`)
Read in strict precedence order when resolving design conflicts; **never** bulk-`cat` multiple `docs/context/` files (use TOCs and targeted line reads):
1. `docs/context/CONFLICT_RESOLUTIONS.md` *(highest authority — overrides all below & live code)*
2. `docs/context/ANSWERS_LOCKED.md` *(Stage 3 Director rulings Q1–Q15)*
3. `docs/context/DESIGN_BIBLE.md` *(master systems & pacing spec)*
4. `docs/context/STYLE_AND_FEEL.md` *(visual identity, UI hierarchy, VFX quality bar, narrator audio)*
5. `docs/context/REJECTED_IDEAS.md` *(hard non-goals & 3-pass rule)*

## Canonical Hero Lookup (`shared/heroData.ts`)
| Hero ID | Display Name | Model Folder | Portrait Path |
|---|---|---|---|
| `garrik` | Barney McBare | `client/public/models/garrik/` | `client/public/portraits/garrik.webp` |
| `lyra` | Lady Fungalina Patchouli | `client/public/models/lyra/` | `client/public/portraits/lyra.webp` |
| `vaelen` | Abuelo Char-Beard | `client/public/models/vaelen/` | `client/public/portraits/vaelen.webp` |
| `mirella` | Princess Brrr-gitta | `client/public/models/mirella/` | `client/public/portraits/mirella.webp` |
| `bedpania` | Sister Bedpania | `client/public/models/bedpania/` | `client/public/portraits/bedpania.webp` |
| `reginald` | Porter Reginald | `client/public/models/reginald/` | `client/public/portraits/reginald.webp` |
| `barnaby` | Barnaby Cogsworth, Esq. | `client/public/models/barnaby/` | `client/public/portraits/barnaby.webp` |
| `sneaksworth` | Sir Sneaksworth | `client/public/models/sneaksworth/` | `client/public/portraits/sneaksworth.webp` |

## Hard Rules & Harness Boundaries
- **Search fallback:** Use `grep -rn` if `rg` is blocked by the sandbox.
- **Sandbox retries:** Never retry `tsc`, `tsx`, or `grep` exit-1 with `BypassSandbox` unless stderr explicitly reports `Operation not permitted`, `EPERM`, or HTTP `403`.
- **Git & secrets hygiene:** Stage explicit paths only (never `git add -A`); never read or commit `.env`, `art-source/`, or temporary `*_meshy.sh` scripts; verify `cgrisetti` GitHub identity before commit/push; append `Agent-Harness: antigravity` or `Agent-Harness: claude-code` on agent-authored commits.
- **Live server safety:** Never stop or kill port `:3001` (user's live process). Always use isolated test ports (`:3101` / `:5174`) documented in `docs/TESTING.md`.
- **Subagent boundaries:** `.claude/agents/*.md` load only at Claude Code session start. Antigravity `/swarm` workers cannot invoke `image-generator` directly.
- **Completion gate:** Coordinators must verify `npm run typecheck`, `npm run test`, and `npm run build` (or `npm run verify:release`) pass before claiming work is done.
