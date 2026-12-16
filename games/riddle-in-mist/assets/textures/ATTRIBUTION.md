# CC0 Texture & PBR Attribution Log

All photographic PBR material packs listed below are **CC0 1.0 Universal (Public Domain)** assets sourced via `.agents/skills/world-artist/scripts/fetch_cc0_pbr.py` with OpenGL (`+Y` up) normal maps and channel-packed `albedo_height.png`, `normal_roughness.png`, and `orm.png` outputs.

## Ground, Rock & Architecture PBR Sets (`assets/textures/pbr/`)

| Biome / Role | Source | Asset ID | License | Resolution | Local Directory |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Dry Columnar Basalt (`+20–25%` luminance over peat) | Poly Haven | `rock_face_03` | CC0 1.0 | `2k` | `assets/textures/pbr/dry_basalt` |
| Dark Wet Peat / Bog Soil | Poly Haven | `brown_mud_03` | CC0 1.0 | `2k` | `assets/textures/pbr/wet_peat` |
| Mossy Heather / Pine-Needle Duff | Poly Haven | `forest_ground_04` | CC0 1.0 | `2k` | `assets/textures/pbr/heather_moss` |
| Weathered Dry-Stone & Pale Lichen / Limestone Cue | Poly Haven | `old_stone_wall_02` | CC0 1.0 | `2k` | `assets/textures/pbr/weathered_stone` |

## Foliage, Sky & Water Support Maps

| Asset | Author / Source | License | Local Path |
| :--- | :--- | :--- | :--- |
| Highland Heather & Sedge Albedo + Normal | Project procedural painterly card atlas | CC0 / Project-authored | `assets/textures/foliage/heather_sedge_*.png` |
| Bog Reeds & Bracken Fern Albedo + Normal | Project procedural painterly card atlas | CC0 / Project-authored | `assets/textures/foliage/bog_reeds_*.png` |
| Caledonian Scots Pine Bough Albedo + Normal | Project procedural painterly card atlas | CC0 / Project-authored | `assets/textures/foliage/scots_pine_bough_*.png` |
| Atlantic Stratus Cloud Noise & Cloud Shadow Projector | Project procedural noise maps | CC0 / Project-authored | `assets/textures/sky/*.png` |
| Tarn Wind-Ripple Normal Map | Project procedural tileable normal map | CC0 / Project-authored | `assets/textures/water/ripple_normal.png` |

## M2.2b Organic-8 (+2nd Pine Variant) Meshy `.glb` Hero & Prop Roster (`assets/models/`)

All 11 `.glb` assets below were pre-imaged via built-in Nano Banana (`image-generator`, `0 cr`) styled to `docs/concepts/01..04*.png`, generated via Meshy MCP (Pro Plan, `206 cr` spent / `48 cr` remaining), normalized to `1 m = 1 unit`, Y-up, `-Z` forward, feet/base pivot `y = 0.0`, zero embedded trimesh colliders, and validated by `./scripts/validate_glb.sh` (`11/11 PASS`):

| Asset | Tier / Model | Textures | Local Path |
| :--- | :--- | :--- | :--- |
| Wayfarer (Rigged + Walking) | `meshy-7.1` + `meshy-7` PBR + `rig_model` | `2048px` (hero) | `assets/models/wayfarer_cloak.glb` |
| Old Mairi (Seated Crofter) | `meshy-7.1` + `meshy-7` PBR | `2048px` (hero) | `assets/models/old_mairi_crofter.glb` |
| Kelpie (Highland Water-Horse) | `meshy-7.1` + `meshy-7` PBR | `2048px` (hero) | `assets/models/kelpie_glamour.glb` |
| Highland Blackface Sheep | `meshy-t2.5` + `meshy-7` PBR | `1024px` (prop) | `assets/models/highland_sheep.glb` |
| Caledonian Scots Pine (Wind-Bent) | `meshy-t2.5` + `meshy-7` PBR | `1024px` (prop) | `assets/models/scots_pine_windbent.glb` |
| Caledonian Scots Pine (Tall Split-Crown) | `meshy-t2.5` + `meshy-7` PBR | `1024px` (prop) | `assets/models/scots_pine_tall_crown.glb` |
| Wind-Bent Highland Rowan | `meshy-t2.5` + `meshy-7` PBR | `1024px` (prop) | `assets/models/rowan_tree_windbent.glb` |
| Carved Dry-Stone Cairn | `meshy-t2.5` untextured + `triplanar_basalt_moss_wet.gdshader` | Procedural CC0 PBR | `assets/models/dry_stone_cairn.glb` |
| Cast-Iron Hearth Cauldron | `meshy-t2.5` + `meshy-7` PBR | `1024px` (prop) | `assets/models/hearth_pot_bellows_kit/hearth_iron_pot.glb` |
| Leather & Oak Hand-Bellows | `meshy-t2.5` + `meshy-7` PBR | `1024px` (prop) | `assets/models/hearth_pot_bellows_kit/hearth_hand_bellows.glb` |
| Hearth Ingredient Tray & Dishes | `meshy-t2.5` + `meshy-7` PBR | `1024px` (prop) | `assets/models/hearth_pot_bellows_kit/hearth_ingredient_dishes.glb` |
