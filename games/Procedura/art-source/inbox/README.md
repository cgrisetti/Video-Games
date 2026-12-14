# Asset Staging Inbox (`art-source/inbox/`)

Drop downloaded Meshy `.glb`, `.fbx`, texture, or portrait source files here instead of leaving them in `~/Downloads`.

- **Why:** Keeping raw downloads inside the workspace avoids Antigravity sandbox `Operation not permitted` blocks when agents inspect, compress, or merge 3D rigs.
- **Git safety:** All binary/asset files placed in `art-source/inbox/` are gitignored (only `.gitkeep` and this `README.md` are tracked).
- **Next step:** After importing or compressing into `client/public/` (e.g. `npm run compress-models` and `npm run check:deck-assets:strict`), move archived sources into `art-source/models/<hero>/` or delete temporary copies.
