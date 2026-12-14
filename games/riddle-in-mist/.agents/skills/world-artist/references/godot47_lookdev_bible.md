# Godot 4.7.2 `Forward+` Look-Dev Bible (`Atmospheric Romantic Realism`)

Concrete lighting, rendering, terrain, and performance recipes calibrated for **Godot 4.7.2 `Forward+`** on **Apple Silicon iGPU (`<= 16.7 ms` @ `1080p`, crisp @ `1280×800` Steam Deck)**—synthesizing the techniques behind *Road to Vostok* and *Realistic Forest V2* with *A Riddle in Mist*'s Hearth-vs-Moor palette.

---

## 1. `WorldEnvironment` & Tonemapping Baseline (60% of the Visual Leap)

Never ship default Godot sky/tonemapping settings. Configure every exterior `WorldEnvironment` as follows:

| Parameter | Target Setting | Why |
| :--- | :--- | :--- |
| **`tonemap_mode`** | **`TONE_MAPPER_AGX`** *(Godot 4.7 native)* | Natural highlight desaturation: warm `2500K` hearth amber glows richly against cool slate mist without ugly orange/yellow clipping. |
| **`tonemap_exposure`** | `0.95 – 1.05` (calibrated against 18% grey sphere in Look-Dev Gym) | Prevents overblown overcast skies and preserves dark peat richness. |
| **`ambient_light_source`** | `AMBIENT_SOURCE_SKY` driven by custom `CUBEMAP_PASS` sky shader | Split sky/horizon/ground ambient fill (blue-slate top, misty silver horizon, dark moss-peat ground bounce) gives soft indirect light **without `SDFGI` cost**. |
| **`sdfgi_enabled` / `VoxelGI`** | **STRICTLY `false`** | Too costly & reactive on Apple Silicon outdoors; replaced by split-ambient sky + `SSAO`/`SSIL` + baked interior `LightmapGI`. |
| **`ssao_enabled`** | `true` (`radius = 1.2`, `intensity = 1.6`, `power = 1.5`, `detail = 0.5`, half-res) | Grounds boulders, heather clumps, cairns, and dry-stone walls into the soil—eliminates the "floating prop" look. |
| **`ssil_enabled`** | `true` (low-to-medium radius `3.0–5.0`, `intensity = 0.6`, half-res; benchmark on iGPU) | Subtle sky-to-moss and hearth-to-stone local bounce; disable or lower if pass exceeds `1.8 ms`. |
| **`glow_enabled`** | `true` (`normalized = true`, `bloom = 0.08`, `hdr_threshold = 1.15`, soft levels 2–4) | Soft HDR halo around croft hearth windows and embers—never glows on overcast sky or white stones. |
| **`fog_enabled`** | `true`, **`fog_mode = FOG_MODE_DEPTH`** *(see `.agents/LESSONS.md`)* | Guarantees deterministic near/far depth mist (`depth_begin ~ 18 m`, `depth_end ~ 195 m`, cool slate `#6A7A84`). |
| **`volumetric_fog_enabled`** | `true` (`density = 0.012–0.022`, `albedo = #7C8D96`, `anisotropy = 0.35`, `length = 140 m`, `temporal_reprojection = true`) | Lets warm croft `AreaLight3D` beams slice physically through misty air. Keep global density gentle and layer localized **`FogVolume`** pockets in bog hollows and over Loch Mór. |
| **Anti-Aliasing** | **TAA** or **FSR2** (`scaling_3d_mode = SCALING_3D_MODE_FSR2`, `scale = 0.85–1.0`) + **`alpha_antialiasing = ALPHA_HASH`** on foliage | Eliminates harsh alpha-cutout shimmer across dense heather, reeds, and pine needles in motion. |

---

## 2. Lighting Rig: Overcast Moor + Warm Hearth Split

1. **Primary Overcast Key (`DirectionalLight3D`):**
   - **Never harsh noon sun.** Place at low-to-mid North Atlantic elevation (`24°–34°` pitch), WNW azimuth matching prevailing wind/mist drift.
   - Color: cool silver-blue overcast (`#C8D6E0`), soft energy (`1.3–1.8`), `shadow_blur = 2.0–2.5` (soft diffused overcast shadows, never razor-sharp desert edges).
   - **Shadows:** `DIRECTIONAL_SHADOW_PARALLEL_2_SPLITS` or `3_SPLITS` max (`max_distance = 120 m`, `fade_start = 0.8`). Beyond `120 m`, the Fog Curtain owns depth.
   - **Cloud-Shadow Projector:** Attach a slowly scrolling seamless low-frequency cloud-noise texture (`light_projector` or world-space shader modulation) drifting WNW → ESE at `1.2–2.0 m/s`. Creates living landscape motion for `~0.2 ms`.
2. **Hearth & Croft Sanctuary (`AreaLight3D` + Baked `LightmapGI`):**
   - Inside Old Mairi's croft: bake static warm stone/timber bounce into **`LightmapGI`**.
   - At the hearth opening and croft window: place Godot 4.7 **`AreaLight3D`** (`2400–2700 K`, `#FFAE4C`, gentle sinusoidal ember flicker in energy `±6%` and subtle position jitter) so warm volumetric light visibly spills out into the blue-grey moor mist (`145 m` beacon sightline).

---

## 3. `Terrain3D` (`v1.1.0-stable`) Architecture & `SurfaceQueryProvider` Bridge

Install **`Terrain3D` v1.1.0-stable** (`addons/terrain_3d/`) from TokisanGames (officially supports Godot 4.5–4.8+).

### 3.1 Terrain Texture Set (Height-Blended PBR Arrays)
Pack each biome layer using `scripts/fetch_cc0_pbr.py --terrain3d` into paired 1K/2K RGBA maps:
- **`albedo_height.png`:** RGB = sRGB Albedo (color-graded to `M2_ART_BIBLE.md` swatches), A = Height/Displacement (drives crisp crevice blending so peat settles into basalt cracks instead of mushy alpha gradients).
- **`normal_roughness.png`:** RGB = **OpenGL Normal (`+Y` up)**, A = Roughness (higher roughness `0.85–0.95` on dry heather/peat; lower `0.25–0.45` on wet bog mud/slick basalt).

Recommended 6 core Loch Mór `Terrain3D` texture slots:
0. `DRY_BASALT_ROCK` (cliff faces & scree strata, auto-slope triplanar projection enabled in Terrain3D)
1. `HEATHER_TURF` (dark olive-brown moor turf with heather undergrowth)
2. `WET_PEAT_BOG` (dark tannin-brown low-roughness mire soil)
3. `SHEEP_TRAIL_GRAVEL` (slightly lighter `+20%` luminance worn grit/stone path)
4. `PINE_NEEDLE_DUFF` (warm copper-brown cushioned woodland floor)
5. `MOSSY_LOAM` (sheltered grove moss & blaeberry floor)

### 3.2 Bridging `Terrain3D` into `SurfaceQueryProvider` (`ADR-007`)
Keep our 3-tier truth order intact:
1. **Dynamic `surge_water_height` override** (highest priority — floods lower basalt slabs in lockstep with shader wetness).
2. **Mesh-First Collider Tag** (`SURFACE_MESH` ray/shape cast for authored basalt promontory slabs, croft stone floor, fallen Mantle logs).
3. **`Terrain3D` Fallback:** Query `terrain3d.data.get_texture_id(world_pos)` (base/overlay ID + blend weight) and map slot IDs `0..5` directly to our typed `SurfaceProfile` `.tres` resources!

---

## 4. Foliage & Scatter Performance Architecture

- **Instancing Only:** Never place >10 individual `MeshInstance3D` nodes for grass, heather, ferns, reeds, or pines. Use **`Terrain3D` Asset Instancer**, **`MultiMeshInstance3D`**, or **`ProtonScatter`** backed by `MultiMesh`.
- **LOD + Visibility Range:** Set `visibility_range_end` + `visibility_range_fade_mode = VISIBILITY_RANGE_FADE_SELF` (or `DEPENDENCIES`) on grass/heather (`35–55 m`), reeds/ferns (`65–85 m`), and trees (LOD0 full `0–45 m`, LOD1 simplified `45–110 m`, LOD2 billboard/card `110–210 m`, culled behind Fog Curtain).
- **Camera Clearance (`ADR-008`):** Walkable Caledonian pines must keep clean trunks up to **`>= 2.8 m`** lowest branch height so the OTS camera sphere-cast never fights twig jitter.

---

## 5. Apple Silicon `<= 16.7 ms` Frame-Time Budget Guardrails

| Render Pass | Target (`1080p` M1/M2 iGPU) | Mitigation If Over Budget |
| :--- | :--- | :--- |
| Depth Pre-Pass + `Terrain3D` + Opaque Geometry | `<= 4.5 ms` | Tighten `Terrain3D` mesh LODs, merge static kitbash rocks, clamp texture res to 1K–2K. |
| Foliage (`MultiMesh` Alpha-Hash + Wind) | `<= 2.5 ms` | Trim overdraw (tighter card trim meshes, no huge transparent quads), shorten grass fade distance to `40 m`. |
| Shadows (`DirectionalLight3D` + Croft `AreaLight3D`) | `<= 2.2 ms` | Drop to 2 directional cascades (`max_distance = 100 m`), disable shadows on small grass/heather `< 0.5 m`. |
| `VolumetricFog` + `SSAO` / `SSIL` | `<= 3.2 ms` | Keep `SSAO`/`SSIL` half-res; lower volumetric froxel size or disable `SSIL` before touching lighting mood. |
| Custom Tarn Water (`FresnelStarTarn`) | `<= 1.2 ms` | Single planar water mesh with analytical ripple normals; strictly **zero SSR**. |
| `AgX` Post-Process + Grading + Bloom + UI | `<= 1.5 ms` | Avoid heavy multi-tap Kuwahara blurs; use lightweight LUT/color-grade + subtle vignette. |
| CPU Physics / Spatial Audio / Headroom | `<= 1.6 ms` | Keep `process_physics_priority` clean; zero per-frame `DrawableTexture2D` redraws. |
| **Total Frame Target** | **`<= 16.7 ms`** | Verified automatically via `render_lookdev_sheet.sh` telemetry. |
