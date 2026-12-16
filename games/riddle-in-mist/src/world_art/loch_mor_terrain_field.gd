class_name LochMorTerrainField
extends RefCounted

## 512x512 m sculpted Highland Terrain3D (v1.1.0-stable) heightfield & CC0 PBR splat bridge
## for Loch Mór (ADR-002, ADR-007, M2_ART_BIBLE.md).
## Locks smoothly beneath every M1.3 gameplay pad/ramp/shelf while sculpting encircling
## +48-68 m misty Highland cirque crags so zero flat horizon edges ever appear.

const TERRAIN_ORIGIN_XZ: Vector2 = Vector2(-256.0, -256.0)
const TERRAIN_GRID: int = 256
const TERRAIN_SPACING: float = 2.0
const WATER_LEVEL: float = 0.0

const SLOT_HEATHER_MOSS: int = 0
const SLOT_DRY_BASALT: int = 1
const SLOT_WET_PEAT: int = 2
const SLOT_SHEEP_TRAIL: int = 3


class TexSpec extends RefCounted:
	var name: String
	var dir: String
	var color: Color
	var uv_scale: float
	var normal_depth: float
	var roughness: float

	func _init(p_name: String, p_dir: String, p_color: Color, p_uv: float, p_nd: float, p_r: float) -> void:
		name = p_name
		dir = p_dir
		color = p_color
		uv_scale = p_uv
		normal_depth = p_nd
		roughness = p_r


static func get_slot_to_surface_map() -> Dictionary:
	return {
		SLOT_HEATHER_MOSS: &"HEATHER_MOOR",
		SLOT_DRY_BASALT: &"DRY_BASALT",
		SLOT_WET_PEAT: &"WET_PEAT",
		SLOT_SHEEP_TRAIL: &"SHEEP_TRAIL",
	}


static func build_terrain3d(parent_node: Node3D) -> Terrain3D:
	var terrain: Terrain3D = Terrain3D.new()
	terrain.name = "LochMorTerrain3D"
	terrain.free_editor_textures = false
	terrain.region_size = Terrain3D.SIZE_256
	terrain.vertex_spacing = TERRAIN_SPACING
	terrain.mesh_lods = 5
	terrain.mesh_size = 48
	# Collision strictly on layer 1 (WORLD_GEOMETRY) so tagged layer-2 SURFACE_MESH colliders always win Tier 2
	terrain.collision_mode = Terrain3DCollision.FULL_GAME
	terrain.collision_layer = 1
	terrain.collision_mask = 0

	var assets: Terrain3DAssets = Terrain3DAssets.new()
	var tex_specs: Array[TexSpec] = [
		TexSpec.new("HeatherMoss", "res://assets/textures/pbr/heather_moss", Color(0.55, 0.63, 0.51), 0.20, 1.05, 0.14),
		TexSpec.new("DryBasalt", "res://assets/textures/pbr/dry_basalt", Color(0.48, 0.53, 0.58), 0.16, 1.25, 0.04),
		TexSpec.new("WetPeat", "res://assets/textures/pbr/wet_peat", Color(0.35, 0.33, 0.30), 0.24, 1.05, -0.38),
		# Worn Highland gravel/turf sheep track (uses dry_basalt gravel micro-relief tinted warm ochre-stone, zero masonry seams!)
		TexSpec.new("WeatheredTrail", "res://assets/textures/pbr/dry_basalt", Color(0.82, 0.76, 0.63), 0.28, 0.85, 0.16),
	]
	for idx: int in range(tex_specs.size()):
		var spec: TexSpec = tex_specs[idx]
		var ta: Terrain3DTextureAsset = Terrain3DTextureAsset.new()
		ta.name = spec.name
		ta.albedo_color = spec.color
		ta.albedo_texture = load(spec.dir + "/albedo_height.png") as Texture2D
		ta.normal_texture = load(spec.dir + "/normal_roughness.png") as Texture2D
		ta.uv_scale = spec.uv_scale
		ta.normal_depth = spec.normal_depth
		ta.ao_strength = 0.78
		ta.roughness = spec.roughness
		ta.detiling_rotation = 0.32
		ta.detiling_shift = 0.42
		assets.set_texture_asset(idx, ta)
	terrain.assets = assets

	if parent_node != null:
		parent_node.add_child(terrain)

	var mat: Terrain3DMaterial = terrain.material
	mat.world_background = Terrain3DMaterial.NONE
	mat.auto_shader_enabled = true
	mat.dual_scaling_enabled = true
	mat.macro_variation_enabled = true
	mat.projection_enabled = true
	mat.set_shader_param(&"auto_slope", 1.12)
	mat.set_shader_param(&"auto_height_reduction", 0.04)
	mat.set_shader_param(&"macro_variation1", Color(0.74, 0.80, 0.75))
	mat.set_shader_param(&"macro_variation2", Color(0.84, 0.82, 0.74))
	mat.set_shader_param(&"blend_sharpness", 0.85)

	var height_img: Image = Image.create_empty(TERRAIN_GRID, TERRAIN_GRID, false, Image.FORMAT_RF)
	var control_img: Image = Image.create_empty(TERRAIN_GRID, TERRAIN_GRID, false, Image.FORMAT_RF)
	var color_img: Image = Image.create_empty(TERRAIN_GRID, TERRAIN_GRID, false, Image.FORMAT_RGBA8)

	for iz: int in range(TERRAIN_GRID):
		var wz: float = TERRAIN_ORIGIN_XZ.y + float(iz) * TERRAIN_SPACING
		for ix: int in range(TERRAIN_GRID):
			var wx: float = TERRAIN_ORIGIN_XZ.x + float(ix) * TERRAIN_SPACING
			var h: float = sample_height(wx, wz)
			var n: Vector3 = sample_normal(wx, wz)
			var slope_deg: float = rad_to_deg(acos(clampf(n.y, -1.0, 1.0)))
			var trail_d: float = sheep_trail_distance(wx, wz)
			var trail_jitter: float = sin(wx * 0.32 + wz * 0.24) * 0.55 + cos(wx * 0.65 - wz * 0.52) * 0.28
			var eff_trail_d: float = maxf(0.0, trail_d + trail_jitter)

			height_img.set_pixel(ix, iz, Color(h, 0.0, 0.0, 1.0))

			# Deterministic control map encoding matching slot_to_surface_map
			var ctrl_bits: int = 0
			var in_peat_basin: bool = (wx >= 58.0 and wx <= 106.0 and wz >= -38.0 and wz <= 58.0 and h < 1.65)
			if slope_deg > 18.5 or (wx < -118.0 and wz < -76.0 and h > 21.5):
				var b_val: int = int(clampf((30.0 - slope_deg) / 14.0, 0.0, 0.42) * 255.0)
				ctrl_bits = Terrain3DUtil.enc_base(SLOT_DRY_BASALT) | Terrain3DUtil.enc_overlay(SLOT_HEATHER_MOSS) | Terrain3DUtil.enc_blend(b_val)
			elif h < WATER_LEVEL + 1.15 or in_peat_basin:
				var b_val: int = int(smoothstep_f(WATER_LEVEL + 0.35, WATER_LEVEL + 1.45, h) * 215.0)
				ctrl_bits = Terrain3DUtil.enc_base(SLOT_WET_PEAT) | Terrain3DUtil.enc_overlay(SLOT_HEATHER_MOSS) | Terrain3DUtil.enc_blend(b_val)
			elif eff_trail_d < 4.4:
				var b_val: int = int((1.0 - smoothstep_f(1.6, 4.4, eff_trail_d)) * 235.0)
				ctrl_bits = Terrain3DUtil.enc_base(SLOT_HEATHER_MOSS) | Terrain3DUtil.enc_overlay(SLOT_SHEEP_TRAIL) | Terrain3DUtil.enc_blend(b_val)
			else:
				ctrl_bits = Terrain3DUtil.enc_base(SLOT_HEATHER_MOSS) | Terrain3DUtil.enc_overlay(SLOT_DRY_BASALT) | Terrain3DUtil.enc_blend(int(clampf((slope_deg - 12.0) / 16.0, 0.0, 0.75) * 255.0))
			control_img.set_pixel(ix, iz, Color(Terrain3DUtil.as_float(ctrl_bits), 0.0, 0.0, 1.0))

			# Painterly Romantic color variation (moorland heather, warm copper-brown pine duff, dark bog, pale +20% sheep trail)
			var trail_w: float = 1.0 - smoothstep_f(1.6, 4.4, eff_trail_d)
			var wet_w: float = 1.0 - smoothstep_f(WATER_LEVEL - 0.1, WATER_LEVEL + 1.35, h)
			var crag_w: float = smoothstep_f(18.0, 44.0, h)
			var duff_w: float = get_woodland_duff_weight(wx, wz)
			var heather_patch: float = 0.5 + 0.5 * sin(wx * 0.065 + cos(wz * 0.058))
			var base_c: Color = Color(0.84, 0.89, 0.82, 0.58).lerp(Color(0.75, 0.69, 0.74, 0.62), heather_patch * 0.36)
			base_c = base_c.lerp(Color(0.68, 0.56, 0.44, 0.66), duff_w * 0.78)
			base_c = base_c.lerp(Color(0.54, 0.60, 0.66, 0.64), crag_w * 0.62)
			base_c = base_c.lerp(Color(0.46, 0.44, 0.42, 0.20), wet_w)
			base_c = base_c.lerp(Color(0.98, 0.96, 0.88, 0.70), trail_w * (1.0 - wet_w) * 0.82)
			color_img.set_pixel(ix, iz, base_c)

	var imported: Array[Image] = []
	imported.resize(Terrain3DRegion.TYPE_MAX)
	imported[Terrain3DRegion.TYPE_HEIGHT] = height_img
	imported[Terrain3DRegion.TYPE_CONTROL] = control_img
	imported[Terrain3DRegion.TYPE_COLOR] = color_img

	var data: Terrain3DData = terrain.data
	data.import_images(imported, Vector3(TERRAIN_ORIGIN_XZ.x, 0.0, TERRAIN_ORIGIN_XZ.y), 0.0, 1.0)
	data.update_maps(Terrain3DRegion.TYPE_MAX, true, false)

	return terrain


static func sample_height(x: float, z: float) -> float:
	# 1. Smooth macro valley contour from NW Arrival Ridge (+24m) down to East Tarn basin (0m)
	var valley_x: float = smoothstep_f(-135.0, 100.0, x)
	var base_floor: float = lerpf(15.5, 1.0, valley_x)

	# Organic Scottish moorland rolling undulation
	var undul: float = (
		sin(x * 0.032 + 0.5) * cos(z * 0.029 - 0.3) * 1.45
		+ sin(x * 0.075 - z * 0.062) * 0.52
		+ cos(x * 0.14 + z * 0.12) * 0.18
	)

	# 2. Asymmetric stepped Scottish Highland basalt crag strata & multi-octave ridged horizons (zero smooth domes!)
	var ridge_detail: float = _ridged_fbm(x, z)
	var crag_mod: float = 0.72 + 0.56 * ridge_detail

	# Asymmetric eastern basalt headland massifs framing a craggy off-center glacial sea-loch pass (02_star_tarn_promontory.png)
	var east_ramp: float = smoothstep_f(174.0, 232.0, x)
	var east_pass_notch: float = 1.0 - 0.58 * exp(-pow((z - 16.0 + sin(x * 0.03) * 8.0) / 30.0, 2.0))
	var east_scarp_ne: float = _asymmetric_crag_massif(x, z, Vector2(204.0, -34.0), 34.0, 56.0, 48.0, 0.28)
	var east_scarp_se: float = _asymmetric_crag_massif(x, z, Vector2(216.0, 66.0), 38.0, 52.0, 42.0, -0.22)
	var crag_east_raw: float = (east_ramp * 36.0 * east_pass_notch + east_scarp_ne + east_scarp_se) * crag_mod
	var crag_east: float = _stepped_basalt_strata(crag_east_raw, 11.5)

	# North cirque stepped basalt cliffs + iconic Quiraing-style buttress left of croft (01_ridge_croft_mist.png)
	var north_edge: float = lerpf(-114.0, -76.0, smoothstep_f(-110.0, -20.0, x))
	var north_ramp: float = smoothstep_f(north_edge, north_edge - 88.0, z)
	var north_buttress: float = _asymmetric_crag_massif(x, z, Vector2(-34.0, -116.0), 58.0, 36.0, 44.0, -0.35)
	var north_spire: float = _asymmetric_crag_massif(x, z, Vector2(24.0, -132.0), 42.0, 32.0, 36.0, 0.18)
	var crag_north: float = _stepped_basalt_strata((north_ramp * 42.0 + north_buttress + north_spire) * crag_mod, 10.5)

	# South & West encircling craggy moorland ridges
	var crag_south: float = _stepped_basalt_strata(smoothstep_f(76.0, 174.0, z) * 44.0 * crag_mod, 11.0)
	var crag_west: float = _stepped_basalt_strata(smoothstep_f(-148.0, -230.0, x) * 42.0 * crag_mod, 11.0)
	# Sheltered western ridge rising softly behind Old Mairi's croft & Caledonian pine hollow
	var pine_hollow_hill: float = 15.0 * exp(-(pow((x + 92.0) / 52.0, 2.0) + pow((z - 12.0) / 60.0, 2.0)))

	# Natural low coastal moorland banks enclosing the North, East & South sides of Loch Mór tarn (zero rectangular water edges!)
	var tarn_bank_n: float = 5.4 * smoothstep_f(-18.0, -48.0, z) * smoothstep_f(88.0, 115.0, x)
	var tarn_bank_s: float = 5.8 * smoothstep_f(38.0, 68.0, z) * smoothstep_f(88.0, 115.0, x)
	var tarn_bank_e: float = 7.8 * smoothstep_f(170.0, 198.0, x)

	var h: float = (
		base_floor + undul + crag_east
		+ crag_north + crag_south + crag_west
		+ pine_hollow_hill + tarn_bank_n + tarn_bank_s + tarn_bank_e
	)

	# 3. Organic warped elliptical Glacial Tarn Basin carved cleanly below WATER_LEVEL (0.0m) -> -1.60m
	# Strictly zero rectangular water edges!
	var bay_wobble: float = sin(z * 0.095 + 0.5) * 4.5 + cos(x * 0.082 - 0.3) * 3.8
	var tarn_dx: float = (x - 139.0 + bay_wobble * 0.55) / 41.0
	var tarn_dz: float = (z - 10.0 + bay_wobble * 0.45) / 31.0
	var tarn_dist: float = Vector2(tarn_dx, tarn_dz).length()
	var tarn_carve: float = 1.0 - smoothstep_f(0.68, 1.14, tarn_dist)
	h = lerpf(h, -1.65, tarn_carve)

	# 4. Exact Collider-Locked Gameplay Pads & Ramps (locked 0.04-0.14m beneath authored StaticBody3D tops)
	# Shoreline Peat flats (North & South: invisible flat colliders at +1.00m -> terrain sits flush at +0.96m)
	var peat_n_w: float = _rect_blend(x, z, Rect2(60.0, -33.0, 36.0, 34.0), 10.0)
	h = lerpf(h, 0.96, peat_n_w)
	var peat_s_w: float = _rect_blend(x, z, Rect2(61.0, 23.0, 36.0, 30.0), 10.0)
	h = lerpf(h, 0.96, peat_s_w)

	# Mire Margin transition collar (X 97.5..100.2, Z -21..41)
	var mire_w: float = _rect_blend(x, z, Rect2(97.5, -21.0, 2.8, 62.0), 3.0)
	var mire_t: float = clampf((x - 97.5) / 2.8, 0.0, 1.0)
	h = lerpf(h, lerpf(0.32, -0.42, mire_t), mire_w)

	# White-Stone Terrace (invisible collider at +3.20m -> terrain flush at +3.19m)
	var white_terrace_w: float = _rect_blend(x, z, Rect2(28.0, -14.0, 32.0, 42.0), 12.0)
	h = lerpf(h, 3.19, white_terrace_w)

	# Recovery Cairn Knoll (+2.60m -> terrain flush at +2.59m)
	var cairn_w: float = _rect_blend(x, z, Rect2(43.0, 27.0, 18.0, 18.0), 8.0)
	h = lerpf(h, 2.59, cairn_w)

	# West Moor & Croft Yard Basin (WestMoorFloor +7.90m, CroftYardPad +8.00m -> terrain flush at +7.89m)
	var west_moor_w: float = _rect_blend(x, z, Rect2(-82.0, -37.0, 82.0, 104.0), 14.0)
	h = lerpf(h, 7.89, west_moor_w)

	# Croft Yard Pad (+8.00m -> terrain flush at +7.98m)
	var croft_w: float = _rect_blend(x, z, Rect2(-24.0, -19.0, 24.0, 22.0), 6.0)
	h = lerpf(h, 7.98, croft_w)

	# Rowan Approach & Stepped Mantle Shelves (+8.0m -> +9.8m -> +11.6m)
	var rowan_app_w: float = _rect_blend(x, z, Rect2(-61.0, 14.0, 30.0, 16.0), 5.0)
	h = lerpf(h, 7.96, rowan_app_w)
	var rowan_s1_w: float = _rect_blend(x, z, Rect2(-62.0, 28.0, 32.0, 8.0), 4.0)
	h = lerpf(h, 9.55, rowan_s1_w)
	var rowan_s2_w: float = _rect_blend(x, z, Rect2(-60.0, 36.0, 32.0, 16.0), 6.0)
	h = lerpf(h, 11.38, rowan_s2_w)

	# Mid-Valley Landing (+11.00m -> terrain flush at +10.98m)
	var mid_val_w: float = _rect_blend(x, z, Rect2(-98.0, -67.0, 24.0, 22.0), 10.0)
	h = lerpf(h, 10.98, mid_val_w)

	# Loose Scree Descent runs BEFORE Arrival Ridge Deck lock so the flat cliff deck stays flush at +23.98m
	# all the way to the overlook edge while dropping cleanly below 23.65m at (-122.0, -84.0)!
	h = _apply_ramp_lock(h, x, z, Vector2(-121.6, -83.8), 23.38, Vector2(-97.5, -65.8), 10.96, 7.2, 5.0)

	# Arrival Ridge Deck (+24.00m -> flush underfoot at +23.96m across the main plateau X <= -124.8,
	# stepping down cleanly at X=-124.0.. -122.0 below the 145m Croft window sightline ray while
	# sculpted basalt prow rockwork carries the walkable overlook edge flush at +23.99m!)
	var ridge_w: float = _rect_blend(x, z, Rect2(-140.5, -100.5, 15.7, 15.4), 0.95)
	h = lerpf(h, 23.96, ridge_w)

	# Remaining Ramps & Trail Corridors (smoothly locked flush beneath each authored StaticBody3D ramp)
	h = _apply_ramp_lock(h, x, z, Vector2(-80.0, -51.0), 10.98, Vector2(-22.0, -14.0), 7.98, 5.5, 8.0)
	h = _apply_ramp_lock(h, x, z, Vector2(-0.5, -4.0), 7.98, Vector2(29.0, 12.0), 3.18, 6.2, 8.0)
	h = _apply_ramp_lock(h, x, z, Vector2(49.0, 26.5), 3.18, Vector2(51.0, 30.5), 2.58, 5.5, 4.5)
	h = _apply_ramp_lock(h, x, z, Vector2(58.0, 32.0), 2.58, Vector2(77.0, 16.0), 1.60, 4.8, 5.0)
	h = _apply_ramp_lock(h, x, z, Vector2(58.0, 10.0), 3.18, Vector2(76.5, 10.0), 1.60, 5.8, 6.0)
	h = _apply_ramp_lock(h, x, z, Vector2(81.0, 1.5), 1.60, Vector2(76.0, -4.0), 0.98, 4.6, 4.0)
	h = _apply_ramp_lock(h, x, z, Vector2(81.0, 18.5), 1.60, Vector2(78.0, 25.0), 0.98, 4.6, 4.0)

	# Two-Tier Stepped Basalt Promontory underlay (+1.65m upper / +0.65m lower; kept cleanly beneath sculpted rock slabs)
	var upper_shelf_w: float = _rect_blend(x, z, Rect2(76.0, 1.0, 14.0, 18.0), 4.5)
	h = lerpf(h, 1.12, upper_shelf_w)
	var lower_rim_w: float = _rect_blend(x, z, Rect2(90.0, 3.0, 8.0, 14.0), 3.0)
	h = lerpf(h, 0.28, lower_rim_w)

	return h


static func sample_normal(x: float, z: float) -> Vector3:
	var eps: float = 1.0
	var hx0: float = sample_height(x - eps, z)
	var hx1: float = sample_height(x + eps, z)
	var hz0: float = sample_height(x, z - eps)
	var hz1: float = sample_height(x, z + eps)
	return Vector3(hx0 - hx1, 2.0 * eps, hz0 - hz1).normalized()


static func sheep_trail_distance(x: float, z: float) -> float:
	var p: Vector2 = Vector2(x, z)
	var min_d: float = 999.0
	var segs: Array[PackedVector2Array] = [
		PackedVector2Array([Vector2(-80.0, -51.0), Vector2(-22.0, -14.0)]),
		PackedVector2Array([Vector2(-0.5, -4.0), Vector2(29.0, 12.0)]),
		PackedVector2Array([Vector2(29.0, 12.0), Vector2(60.0, 12.0)]),
		PackedVector2Array([Vector2(58.0, 10.0), Vector2(77.0, 10.0)]),
		PackedVector2Array([Vector2(49.0, 15.0), Vector2(51.0, 32.0)]),
		PackedVector2Array([Vector2(56.0, 32.0), Vector2(77.0, 16.0)]),
	]
	for seg: PackedVector2Array in segs:
		var a: Vector2 = seg[0]
		var b: Vector2 = seg[1]
		var ab: Vector2 = b - a
		var denom: float = maxf(ab.length_squared(), 0.0001)
		var t: float = clampf((p - a).dot(ab) / denom, 0.0, 1.0)
		var closest: Vector2 = a + ab * t
		min_d = minf(min_d, p.distance_to(closest))
	return min_d


static func get_woodland_duff_weight(x: float, z: float) -> float:
	var w_hollow: float = _rect_blend(x, z, Rect2(-76.0, -28.0, 50.0, 42.0), 8.0)
	var sw_grove: float = _rect_blend(x, z, Rect2(-82.0, 14.0, 58.0, 58.0), 9.0)
	var south_rim: float = _rect_blend(x, z, Rect2(-16.0, 50.0, 108.0, 34.0), 10.0)
	return clampf(maxf(w_hollow, maxf(sw_grove, south_rim)), 0.0, 1.0)


static func _ridged_fbm(x: float, z: float) -> float:
	# Domain-warped 3-octave ridged noise producing authentic asymmetric Highland crag profiles
	var wx: float = x + sin(z * 0.019 + 0.7) * 14.0
	var wz: float = z + cos(x * 0.017 - 0.4) * 14.0
	var r1: float = 1.0 - absf(sin(wx * 0.023 + wz * 0.014 + 0.5))
	var r2: float = 1.0 - absf(sin(wx * 0.051 - wz * 0.043 + 1.9))
	var r3: float = 1.0 - absf(cos(wx * 0.112 + wz * 0.089 - 0.8))
	return clampf(r1 * r1 * 0.56 + r2 * r2 * 0.30 + r3 * 0.14, 0.0, 1.0)


static func _asymmetric_crag_massif(
	x: float,
	z: float,
	center: Vector2,
	rx: float,
	rz: float,
	peak_h: float,
	skew: float
) -> float:
	var dx: float = x - center.x
	var dz: float = z - center.y
	# Asymmetric scarp: steeper toward the valley floor (negative dx), broader dip slope behind
	var eff_rx: float = rx * (0.62 if dx < 0.0 else 1.28)
	var eff_rz: float = rz * (0.85 if dz * skew < 0.0 else 1.18)
	var d2: float = pow(dx / maxf(1.0, eff_rx), 2.0) + pow((dz + dx * skew) / maxf(1.0, eff_rz), 2.0)
	var raw: float = peak_h * exp(-d2)
	# Cap peaks with a slight rugged basalt tableland bevel so crags never turn into smooth cones
	return minf(raw, peak_h * 0.86 + sin(x * 0.065 + z * 0.052) * 3.2)


static func _stepped_basalt_strata(h_val: float, step_h: float) -> float:
	if h_val <= 0.01 or step_h <= 0.1:
		return maxf(0.0, h_val)
	var layer_idx: float = floorf(h_val / step_h)
	var frac: float = (h_val / step_h) - layer_idx
	# Steep volcanic riser + gently sloping heather-draped bench
	var bench: float = smoothstep_f(0.0, 0.85, frac)
	var stepped: float = (layer_idx + pow(bench, 1.75)) * step_h
	return lerpf(h_val, stepped, 0.52)


static func smoothstep_f(edge0: float, edge1: float, x: float) -> float:
	if is_equal_approx(edge0, edge1):
		return 1.0 if x >= edge1 else 0.0
	var t: float = clampf((x - edge0) / (edge1 - edge0), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)


static func _rect_blend(x: float, z: float, rect: Rect2, feather: float) -> float:
	var cx: float = clampf(x, rect.position.x, rect.position.x + rect.size.x)
	var cz: float = clampf(z, rect.position.y, rect.position.y + rect.size.y)
	var dist: float = Vector2(x - cx, z - cz).length()
	return 1.0 - smoothstep_f(0.0, maxf(0.01, feather), dist)


static func _apply_ramp_lock(
	current_h: float,
	x: float,
	z: float,
	a: Vector2,
	ha: float,
	b: Vector2,
	hb: float,
	half_width: float,
	feather: float
) -> float:
	var p: Vector2 = Vector2(x, z)
	var ab: Vector2 = b - a
	var denom: float = maxf(ab.length_squared(), 0.0001)
	var t: float = clampf((p - a).dot(ab) / denom, 0.0, 1.0)
	var closest: Vector2 = a + ab * t
	var dist: float = p.distance_to(closest)
	if dist >= half_width + feather:
		return current_h
	var w: float = 1.0 - smoothstep_f(half_width, half_width + maxf(0.01, feather), dist)
	var target_h: float = lerpf(ha, hb, t)
	return lerpf(current_h, target_h, w)
