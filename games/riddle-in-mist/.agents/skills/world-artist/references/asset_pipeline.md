# Asset Sourcing & Normalization Pipeline (`Atmospheric Romantic Realism`)

**Core Rule:** Stop coding organic 3D nature out of Godot primitives. Combine **CC0 PBR textures**, **real nature/rock geometry**, and **targeted Meshy hero `.glb`s**, then unify every asset through our Look-Dev Gym & color-grading pipeline.

---

## 1. Sourcing Matrix (Right Tool per Asset Class)

| Asset Class | Primary Source | Normalization Step | Budget Cap |
| :--- | :--- | :--- | :--- |
| **Terrain & Stone PBR Maps** *(basalt, wet peat, moss, heather ground, pine duff, dry-stone, thatch, weathered wood)* | **Poly Haven** & **AmbientCG** (100% CC0) via `scripts/fetch_cc0_pbr.py` | Auto-select **OpenGL Normals (`nor_gl` / `NormalGL`)**, channel-pack `albedo_height.png` + `normal_roughness.png` for `Terrain3D`, log CC0 entry in `assets/textures/ATTRIBUTION.md`. | `1K` props / `2K` terrain & hero architecture |
| **Foliage Alpha Cards** *(heather tufts, bog reeds, bracken ferns, pine bough cards)* | **Poly Haven / AmbientCG CC0 foliage** or **Nano Banana (`image-generator`)** alpha-cleaned sheets | Trim card geometry tightly around opaque pixels (minimizes alpha-hash overdraw!), author bent vertex normals pointing up/out, bake root-to-tip AO gradient in vertex color `R`. | `512–1024 px` atlas, `1` material slot per cluster |
| **Hero Organic Silhouettes** *(Wayfarer, Old Mairi, Kelpie, Highland Sheep, Wind-Bent Rowan, Scots Pine, Dry-Stone Cairn, Hearth Props)* | **Meshy MCP (`image_to_3d` / `text_to_3d`)** using `docs/concepts/*.png` as style anchors *(explicit credit-cost confirmation required!)* | Normalize scale (`1 unit = 1 m`), `-Z` forward, feet/base pivot at `y = 0.0`, strip raw Meshy trimesh colliders, swap in explicit Godot primitive/convex colliders. | `1` material slot where feasible; clean silhouette in mist |
| **Gameplay-Critical Architecture & Promontory Slabs** *(Croft walls/doorway, Two-Tier Basalt Promontory `+0.65m/+1.65m`, Mantle logs)* | **Modular hand-authored / Blender sculpted meshes** + `basalt_triplanar.gdshader` | Exact `1:1` drop-in over M1.3 verified `BoxShape3D` colliders so doorway camera dither & `+1.0 m` Mantle seams never drift. | Clean modular kit pieces |

---

## 2. Using `fetch_cc0_pbr.py`

Run from the repository root (note: requires network access when downloading from Poly Haven / AmbientCG):

```bash
# Search CC0 catalogs before picking slugs
python3 .agents/skills/world-artist/scripts/fetch_cc0_pbr.py --source polyhaven --search "moss rock"
python3 .agents/skills/world-artist/scripts/fetch_cc0_pbr.py --source ambientcg --search "peat mud"

# Download & auto-pack Terrain3D-ready RGBA textures (albedo_height + normal_roughness)
python3 .agents/skills/world-artist/scripts/fetch_cc0_pbr.py \
  --source polyhaven --id rocky_terrain_02 --res 2k --terrain3d --out assets/textures/pbr/dry_basalt

python3 .agents/skills/world-artist/scripts/fetch_cc0_pbr.py \
  --source ambientcg --id Ground054 --res 2K --terrain3d --out assets/textures/pbr/wet_peat
```

### Mandatory Material Hygiene After Download
1. **Never use raw `NormalDX` (DirectX normals):** Godot 4 expects **OpenGL (`+Y` up)** normals (`nor_gl` / `NormalGL`). `fetch_cc0_pbr.py` auto-selects OpenGL or flips the G channel if only DX is present.
2. **Grade albedo luminance to `M2_ART_BIBLE.md`:** Raw CC0 photo scans often have mismatched brightness/saturation (e.g., bright Mediterranean grass vs. dark North Atlantic heather). Always calibrate each material's albedo multiplier/tint inside `scenes/lookdev_gym/` against the 3-band value table before using it in Loch Mór.
3. **Never let assets look "plastic":** Verify roughness maps are active (`ROUGHNESS` range `0.70–0.96` on dry stone/soil/wool/bark; `0.15–0.35` only on genuinely wet/slick rock or water).

---

## 3. Non-Negotiable `.glb` Import Contract (`ADR-005`, `TECH_DESIGN.md` §5)

Every `.glb` under `assets/models/` must pass all checks before shipping:
1. **Metric & Axis Convention:** `1.0 unit = 1.0 meter`, **Y-up**, **`-Z` forward**, origin/pivot cleanly grounded at `y = 0.0` (feet or base center).
2. **Collider Discipline:** Author explicit primitive (`BoxShape3D`, `CapsuleShape3D`, `CylinderShape3D`) or clean low-hull `ConvexPolygonShape3D` colliders tagged with `SurfaceID` metadata. **Strictly ZERO raw auto-generated Meshy trimesh colliders.**
3. **No Bloat:** `<= 1K` textures for secondary props, `<= 2K` for hero characters/architecture; single material slot per prop whenever feasible.
4. **Look-Dev Sign-Off:** Every hero `.glb` must appear in a Look-Dev Gym contact sheet under both Moor Overcast and Hearth Amber lighting before integration into `loch_mor_domain.tscn`.
5. **Automated CLI Gate:** Run `./scripts/validate_glb.sh` (`scripts/validate_glb.gd` → `GlbContractValidator`) after adding or normalizing any `.glb`/`.gltf` under `assets/models/`. The gate runs headlessly in Godot 4.7.2 and fails immediately on floating pivots, `100x` cm-to-m unit errors, `ConcavePolygonShape3D` trimesh colliders, oversized textures (`>1024px` prop / `>2048px` hero), or excessive material slots.
