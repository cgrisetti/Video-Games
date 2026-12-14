# Legends of Procedura — Testing & Live Verification Guide

Shared testing playbook for both **Antigravity** and **Claude Code**. Covers isolated local browser testing, dev hooks, prop/enemy inspection, narrator audio checks, unit tests, and headless bot simulations.

## Table of Contents
1. [Isolated Live Server & Client Ports](#1-isolated-live-server--client-ports)
2. [Entering a Match & Fast-Forward Dev Hooks](#2-entering-a-match--fast-forward-dev-hooks)
3. [Browser Input, Camera & Render-Cost Quirks](#3-browser-input-camera--render-cost-quirks)
4. [Prop, Model & Enemy Rig Gallery](#4-prop-model--enemy-rig-gallery)
5. [Commentary Booth & Audio Ducking Checks](#5-commentary-booth--audio-ducking-checks)
6. [CLI Unit Tests & Headless Simulations](#6-cli-unit-tests--headless-simulations)

---

## 1. Isolated Live Server & Client Ports
- **Never stop port `:3001`.** A server already listening on `:3001` is the user's own process and may be running older code (it does not auto-reload on file changes).
- **Start an isolated test pair** defined in `.claude/launch.json`:
  - `procedura-server-test` on port **`:3101`** (no watch mode — restart it after server edits).
  - `procedura-client-test` on port **`:5174`**, which proxies to `:3101` via `PROCEDURA_SERVER_PORT` and `PROCEDURA_CLIENT_PORT` in `client/vite.config.ts`.
- **Critical `:5173 → :3001` gotcha:** Any page served on port `:5173` connects its socket directly to `:3001` (`client/src/main.ts` `serverUrl`), silently playing against the user's old server. Because `client/package.json`'s `dev` script pins `--port 5173`, `procedura-client-test` invokes `npm --workspace=client exec -- vite --port 5174 --host`. Always confirm the browser URL is `:5174` and hero names/speeds match current code.

## 2. Entering a Match & Fast-Forward Dev Hooks
- **Manual lobby flow:** Open `/room/<any code>`, click **Ready**, pick a deck's **VOTE** then the bottom **VOTE**, then click **AI Auto-Place** four times (~3s apart). Any client edit triggers a full reload back to the lobby, so finish client edits before starting a browser pass.
- **Dev global (`window.__procedura`):** Dev builds expose `window.__procedura` with `latestSnapshot`, `localPlayerId`, `dungeonScene`, `socket`, and `narrator`.
- **Fast-forward into combat:** Faster than clicking through the lobby:
  ```js
  window.__procedura.socket.emit('dev_fast_forward', {});
  ```
  Call a few times (~1.5s apart) to jump straight into a match.
- **Force specific events & bosses:**
  - `window.__procedura.socket.emit('dev_fast_forward', { trigger: 'objective' | 'patrol' | 'miniboss' | 'act3' })`
  - `window.__procedura.socket.emit('director_trigger', { kind: 'zeppelin' | 'miniboss' })`
- **World coordinates:** Tiles are `TILE_SIZE = 64` units (`shared/balance/world.ts`; 64 since Wave 4, previously 48). Tile `(gx, gz)` is centered at `(gx * TILE_SIZE, gz * TILE_SIZE)`.

## 3. Browser Input, Camera & Render-Cost Quirks
- **Pin camera to a world spot:** Set `window.__procedura.dungeonScene.debugCameraFocus = { x, z }` (set back to `null` to release).
- **Simulated movement:** Dispatch `keydown` / `keyup` `KeyboardEvent`s (e.g., `{ code: 'KeyD' }`) on `window` and poll `window.__procedura.latestSnapshot` for position updates.
- **Simulated attacks (30 Hz poll gotcha):** A quick click is often missed by the 30 Hz input poll. Dispatch `mousemove` + `mousedown` on the canvas, wait **0.6–0.9s**, then dispatch `mouseup` on `window`.
- **Throttled `requestAnimationFrame` in Browser pane:** Embedded browser panes throttle `requestAnimationFrame` to ~2 fps even when `document.visibilityState === 'visible'`, so wall-clock FPS cannot be measured directly there.
  - `renderer.info` (draw calls, triangles) remains accurate.
  - To measure true GPU render cost despite throttling, time a tight loop of `renderer.render(scene, camera); renderer.getContext().finish()`.

## 4. Prop, Model & Enemy Rig Gallery
- Open `/prop-gallery.html` (`client/prop-gallery.html` / `client/src/dev/propGallery.ts`) on the dev client to inspect assets under game lighting:
  - Set-pieces: `/prop-gallery.html?piece=<name>` or `?row=<n>` to zoom.
  - Meshy props: `/prop-gallery.html?models=1` or `?model=<name>`.
  - Rigged enemies & bosses: `/prop-gallery.html?enemies=1&kind=<kind>&windup=1` (use `window.__pose` in DevTools to switch poses live).

## 5. Commentary Booth & Audio Ducking Checks
- **Trigger any narrator cue locally:** Clear the 35s client flavor cooldown first, then invoke `handleCue`:
  ```js
  window.__procedura.narrator.queue.clear();
  window.__procedura.narrator.handleCue({ category, priority, scope: 'global', timestamp: 0 });
  ```
- **Act 2 drawbridge cues:** `dev_fast_forward` has no Act 2 trigger, so verify drawbridge cues via `server/src/narrator/__tests__/NarratorDirector.test.ts` (which sets `matchElapsedSeconds` directly).
- **Audio ducking verification (Chrome quirk):** Chrome only updates an idle `GainNode`'s `gain.value` while audio is flowing through it. Feed a `ConstantSourceNode` into `SoundEffects.masterGain` before asserting ducking levels.

## 6. CLI Unit Tests & Headless Simulations
- **Full suite:** `npm run test` (runs `npm run test:server && npm run test:client`).
- **Single server test file:** Server tests are plain `tsx` scripts:
  ```bash
  cd server && npx tsx src/__tests__/<Name>.test.ts
  ```
- **Headless 4-bot pacing sim:**
  ```bash
  npx tsx server/src/__sim/pacing.sim.ts <seed> [heroClass]
  ```
- **Headless multi-deck Wave 6 telemetry sim:**
  ```bash
  npx tsx server/src/__sim/wave6Telemetry.sim.ts [seedsPerDeck=2]
  ```
