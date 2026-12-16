class_name LochMorBiomeDresser
extends RefCounted

## Ecological MultiMesh biome dresser for Loch Mór (ADR-002, ADR-003, ADR-008, ADR-015, ADR-016, M2_ART_BIBLE.md).
## Populates 24x24 m spatially chunked, shader-dissolved bent-normal Highland heather/sedge,
## 1.75 m Mire Margin bog reeds, seam-dressing bracken tufts, grounded moorland scale-anchor boulders,
## 40-55 anti-cloned leeward Caledonian Scots pines (full 0..TAU yaw + world-space WNW->ESE wind-tilt +
## girth/height/tint variety + >= 2.8 m clean lower trunks + trunk-only CylinderShape3D colliders),
## and 3 pale-lichen fallen pine Mantle logs (0.85-1.15 m, CLIMBABLE_LEDGE Layer 4) while strictly
## preserving the carved ~28 deg Arrival Ridge -> Croft -> Tarn sightline channel.

const FOLIAGE_CHUNK_SIZE_M: float = 24.0
const HEATHER_FADE_START_M: float = 42.0
const HEATHER_FADE_END_M: float = 68.0
const REEDS_FADE_START_M: float = 52.0
const REEDS_FADE_END_M: float = 82.0
const PINE_FADE_START_M: float = 140.0
const PINE_FADE_END_M: float = 190.0
const CHUNK_VISIBILITY_BUFFER_M: float = 18.0

const HEATHER_VISIBILITY_END_M: float = HEATHER_FADE_END_M + CHUNK_VISIBILITY_BUFFER_M
const REEDS_VISIBILITY_END_M: float = REEDS_FADE_END_M + CHUNK_VISIBILITY_BUFFER_M
const PINE_MIN_CLEAR_TRUNK_M: float = 2.8

const RIDGE_SIGHTLINE_A: Vector2 = Vector2(-132.0, -92.0)
const RIDGE_SIGHTLINE_B: Vector2 = Vector2(-12.0, -8.0)
const CROFT_TARN_SIGHTLINE_A: Vector2 = Vector2(-6.0, -4.0)
const CROFT_TARN_SIGHTLINE_B: Vector2 = Vector2(118.0, 10.0)


class PatchZone extends RefCounted:
	var name: String
	var bounds: Rect2
	var target_count: int
	var max_attempts: int

	func _init(p_name: String, p_bounds: Rect2, p_count: int, p_attempts: int) -> void:
		name = p_name
		bounds = p_bounds
		target_count = p_count
		max_attempts = p_attempts


class FoliageChunkBucket extends RefCounted:
	var cell: Vector2i
	var transforms: Array[Transform3D] = []
	var colors: Array[Color] = []

	func _init(p_cell: Vector2i) -> void:
		cell = p_cell


class ChunkScatterStats extends RefCounted:
	var chunk_count: int = 0
	var instance_count: int = 0

	func _init(p_chunks: int = 0, p_instances: int = 0) -> void:
		chunk_count = p_chunks
		instance_count = p_instances


class PineClusterSpec extends RefCounted:
	var pos: Vector2
	var height: float
	var lean: float
	var variant: int
	var walkable_collider: bool

	func _init(p_pos: Vector2, p_h: float, p_lean: float, p_var: int, p_walkable: bool = true) -> void:
		pos = p_pos
		height = p_h
		lean = p_lean
		variant = p_var
		walkable_collider = p_walkable


class TrunkBucket extends RefCounted:
	var transforms: Array[Transform3D] = []
	var colors: Array[Color] = []


class PineScatterStats extends RefCounted:
	var count: int = 0
	var min_clearance_m: float = 0.0
	var yaw_span_rad: float = 0.0


class FallenLogSpec extends RefCounted:
	var name: String
	var pos: Vector3
	var length_m: float
	var height_m: float
	var yaw_deg: float
	var seed_val: int

	func _init(p_name: String, p_pos: Vector3, p_len: float, p_h: float, p_yaw: float, p_seed: int) -> void:
		name = p_name
		pos = p_pos
		length_m = p_len
		height_m = p_h
		yaw_deg = p_yaw
		seed_val = p_seed


class BoulderPlacement extends RefCounted:
	var pos: Vector2
	var scale_v: Vector3
	var rot_y: float
	var sink_frac: float

	func _init(p_pos: Vector2, p_scale: Vector3, p_rot: float, p_sink: float = 0.34) -> void:
		pos = p_pos
		scale_v = p_scale
		rot_y = p_rot
		sink_frac = p_sink


static func dress_loch_mor(parent_node: Node3D, pine_variant_meshes: Array[Mesh] = []) -> Node3D:
	var eco_root: Node3D = Node3D.new()
	eco_root.name = "LochMorBiomeDressing"
	if parent_node != null:
		parent_node.add_child(eco_root)

	var rng: RandomNumberGenerator = RandomNumberGenerator.new()
	rng.seed = 20261215

	var heather_stats: ChunkScatterStats = _scatter_regional_heather(eco_root, rng)
	var reed_stats: ChunkScatterStats = _scatter_mire_reeds_and_seams(eco_root, rng)
	var pine_stats: PineScatterStats = _scatter_leeward_scots_pines(eco_root, rng, pine_variant_meshes)
	var log_count: int = _build_fallen_pine_mantle_logs(eco_root)
	_scatter_scale_anchor_boulders(eco_root, rng)

	eco_root.set_meta(&"rendered_pine_count", pine_stats.count)
	eco_root.set_meta(&"min_pine_clearance_m", pine_stats.min_clearance_m)
	eco_root.set_meta(&"pine_clearance_min_m", pine_stats.min_clearance_m)
	eco_root.set_meta(&"pine_yaw_span_rad", pine_stats.yaw_span_rad)
	eco_root.set_meta(&"fallen_log_count", log_count)
	eco_root.set_meta(&"heather_chunk_count", heather_stats.chunk_count)
	eco_root.set_meta(&"heather_instance_count", heather_stats.instance_count)
	eco_root.set_meta(&"reed_chunk_count", reed_stats.chunk_count)
	eco_root.set_meta(&"reed_instance_count", reed_stats.instance_count)
	eco_root.set_meta(&"foliage_chunk_size_m", FOLIAGE_CHUNK_SIZE_M)

	return eco_root


static func get_biome_stats(biome_root: Node3D) -> Dictionary:
	if biome_root == null:
		return {
			"rendered_pine_count": 0,
			"min_pine_clearance_m": 0.0,
			"pine_clearance_min_m": 0.0,
			"pine_yaw_span_rad": 0.0,
			"fallen_log_count": 0,
			"heather_chunk_count": 0,
			"heather_instance_count": 0,
			"reed_chunk_count": 0,
			"reed_instance_count": 0,
			"foliage_chunk_size_m": FOLIAGE_CHUNK_SIZE_M,
		}
	var clearance_m: float = _meta_float(biome_root, &"min_pine_clearance_m", 0.0)
	return {
		"rendered_pine_count": _meta_int(biome_root, &"rendered_pine_count", 0),
		"min_pine_clearance_m": clearance_m,
		"pine_clearance_min_m": clearance_m,
		"pine_yaw_span_rad": _meta_float(biome_root, &"pine_yaw_span_rad", 0.0),
		"fallen_log_count": _meta_int(biome_root, &"fallen_log_count", 0),
		"heather_chunk_count": _meta_int(biome_root, &"heather_chunk_count", 0),
		"heather_instance_count": _meta_int(biome_root, &"heather_instance_count", 0),
		"reed_chunk_count": _meta_int(biome_root, &"reed_chunk_count", 0),
		"reed_instance_count": _meta_int(biome_root, &"reed_instance_count", 0),
		"foliage_chunk_size_m": _meta_float(biome_root, &"foliage_chunk_size_m", FOLIAGE_CHUNK_SIZE_M),
	}


static func swap_pine_variant_meshes(
	biome_root: Node3D,
	pine_variant_meshes: Array[Mesh],
	hide_procedural_canopies: bool = true
) -> int:
	## M2.2b drop-in hook: swaps procedural trunk MultiMeshInstance3D meshes on an existing
	## LochMorBiomeDressing node to 1+ distinct validated .glb pine meshes with zero placement rewrite.
	if biome_root == null or pine_variant_meshes.is_empty():
		return 0
	var swapped_instances: int = 0
	var bucket_idx: int = 0
	for child: Node in biome_root.get_children():
		if child is MultiMeshInstance3D and child.name.begins_with("CaledonianPineTrunks_"):
			var mmi: MultiMeshInstance3D = child as MultiMeshInstance3D
			var target_mesh: Mesh = pine_variant_meshes[bucket_idx % pine_variant_meshes.size()]
			if mmi.multimesh != null and target_mesh != null:
				mmi.multimesh.mesh = target_mesh
				mmi.material_override = null
				swapped_instances += mmi.multimesh.instance_count
			bucket_idx += 1
	if hide_procedural_canopies:
		var canopy_node: Node = biome_root.get_node_or_null("CaledonianPineCanopiesMultiMesh")
		if canopy_node is MultiMeshInstance3D:
			var canopy_mmi: MultiMeshInstance3D = canopy_node as MultiMeshInstance3D
			canopy_mmi.visible = false
	return swapped_instances


static func is_excluded_for_heather(x: float, z: float) -> bool:
	# 1. Sheep trails & walkable paths
	if LochMorTerrainField.sheep_trail_distance(x, z) < 4.3:
		return true
	# 2. Arrival Ridge playable deck & vista lip (keep outer flanks lush!)
	if Rect2(-139.0, -99.0, 18.0, 18.0).has_point(Vector2(x, z)):
		return true
	# 3. Loose Scree descent corridor
	if _dist_to_seg(Vector2(x, z), Vector2(-122.5, -84.8), Vector2(-97.5, -65.8)) < 7.2:
		return true
	# 4. Mid-Valley Landing center
	if Rect2(-95.0, -64.0, 18.0, 16.0).has_point(Vector2(x, z)):
		return true
	# 5. Croft Yard & Croft interior (strictly clear; foundation seams get dedicated ferns)
	if Rect2(-25.0, -20.0, 26.0, 24.0).has_point(Vector2(x, z)):
		return true
	# 6. Rowan Approach Pad & Rowan Mantle Shelves 1 & 2 (preserve pale-lichen readability!)
	if Rect2(-63.0, 13.5, 36.0, 40.0).has_point(Vector2(x, z)):
		return true
	# 7. White-Stone Perimeter Arc & Sheep Herd
	if Rect2(36.0, -9.0, 13.5, 44.0).has_point(Vector2(x, z)):
		return true
	# 8. Recovery Cairn Knoll & Spawn
	if Rect2(43.0, 27.0, 18.5, 18.5).has_point(Vector2(x, z)):
		return true
	# 9. Basalt Promontory Upper Shelf & Lower Rim + Mire & Tarn
	if x > 74.0 and z > -1.0 and z < 21.0:
		return true
	if x > 95.5:
		return true
	# 10. Bog-Salt dry rock pads
	if Vector2(x - 68.0, z + 22.0).length() < 4.8:
		return true
	if Vector2(x - 74.0, z - 40.0).length() < 4.8:
		return true
	if Vector2(x - 92.0, z - 46.0).length() < 4.8:
		return true
	return false


static func _scatter_regional_heather(eco_root: Node3D, rng: RandomNumberGenerator) -> ChunkScatterStats:
	var heather_mat: ShaderMaterial = MoorAtmosphereKit.create_foliage_material(
		"res://assets/textures/foliage/heather_sedge_albedo.png",
		"res://assets/textures/foliage/heather_sedge_normal.png",
		Color(0.84, 0.88, 0.76),
		Color(1.24, 1.20, 1.16),
		0.14,
		HEATHER_FADE_START_M,
		HEATHER_FADE_END_M,
		0.28
	)
	heather_mat.set_shader_parameter(&"tip_accent_color", Color(0.47, 0.33, 0.43))
	heather_mat.set_shader_parameter(&"tip_accent_strength", 0.24)
	heather_mat.set_shader_parameter(&"cloud_dapple_strength", 0.15)
	var tuft_mesh: ArrayMesh = OrganicMeshKit.create_foliage_tuft_mesh(1.22, 0.80, 3, 18.0)

	# Sample ecological densities across all 6 valley regions, then partition into 24x24 m world-space chunks
	var patches: Array[PatchZone] = [
		PatchZone.new("HeatherPatch_ArrivalRidge", Rect2(-156.0, -112.0, 56.0, 56.0), 1150, 3600),
		PatchZone.new("HeatherPatch_MidValley", Rect2(-104.0, -76.0, 68.0, 66.0), 1100, 3400),
		PatchZone.new("HeatherPatch_CroftWest", Rect2(-84.0, -34.0, 86.0, 66.0), 1550, 4800),
		PatchZone.new("HeatherPatch_RowanFlanks", Rect2(-88.0, 26.0, 88.0, 50.0), 950, 3000),
		PatchZone.new("HeatherPatch_WhiteStones", Rect2(2.0, -34.0, 66.0, 92.0), 1450, 4500),
		PatchZone.new("HeatherPatch_ShorelinePeat", Rect2(58.0, -38.0, 40.0, 96.0), 900, 3000),
	]

	var all_transforms: Array[Transform3D] = []
	var all_colors: Array[Color] = []

	for patch: PatchZone in patches:
		var added_for_patch: int = 0
		for _i: int in range(patch.max_attempts):
			var wx: float = rng.randf_range(patch.bounds.position.x, patch.bounds.position.x + patch.bounds.size.x)
			var wz: float = rng.randf_range(patch.bounds.position.y, patch.bounds.position.y + patch.bounds.size.y)
			if is_excluded_for_heather(wx, wz):
				continue
			var h: float = LochMorTerrainField.sample_height(wx, wz)
			if h < 0.72 or h > 30.0:
				continue
			var n: Vector3 = LochMorTerrainField.sample_normal(wx, wz)
			if n.y < 0.80:
				continue
			var clump: float = sin(wx * 0.16 + 0.6) * cos(wz * 0.14 - 0.4) + sin((wx + wz) * 0.24) * 0.45
			if clump < -0.52 and rng.randf() < 0.65:
				continue

			var sc_xz: float = rng.randf_range(0.95, 1.72)
			var sc_y: float = rng.randf_range(0.76, 1.38)
			var yaw: float = rng.randf_range(0.0, TAU)
			var b: Basis = Basis(Vector3.UP, yaw)
			b = Basis(Vector3(-0.52, 0.0, 0.85).normalized(), rng.randf_range(0.05, 0.16)) * b
			b = b.scaled(Vector3(sc_xz, sc_y, sc_xz))
			all_transforms.append(Transform3D(b, Vector3(wx, h - 0.07, wz)))

			var shade: float = rng.randf_range(0.84, 1.14)
			var plum_bias: float = rng.randf_range(-0.035, 0.055)
			all_colors.append(Color(shade + plum_bias, shade - plum_bias * 0.45, shade + plum_bias * 0.35, 1.0))
			added_for_patch += 1
			if added_for_patch >= patch.target_count:
				break

	return _add_spatial_chunked_multimesh(
		eco_root,
		"HeatherChunk",
		tuft_mesh,
		heather_mat,
		all_transforms,
		all_colors,
		FOLIAGE_CHUNK_SIZE_M,
		HEATHER_VISIBILITY_END_M
	)


static func _scatter_mire_reeds_and_seams(eco_root: Node3D, rng: RandomNumberGenerator) -> ChunkScatterStats:
	var reed_mat: ShaderMaterial = MoorAtmosphereKit.create_foliage_material(
		"res://assets/textures/foliage/bog_reeds_albedo.png",
		"res://assets/textures/foliage/bog_reeds_normal.png",
		Color(0.80, 0.88, 0.72),
		Color(1.20, 1.16, 1.00),
		0.16,
		REEDS_FADE_START_M,
		REEDS_FADE_END_M,
		0.28
	)
	reed_mat.set_shader_parameter(&"cloud_dapple_strength", 0.14)
	var reed_mesh: ArrayMesh = OrganicMeshKit.create_foliage_tuft_mesh(1.24, 1.32, 3, 14.0)

	var shore_transforms: Array[Transform3D] = []
	var shore_colors: Array[Color] = []

	for _i: int in range(3800):
		var wx: float = rng.randf_range(93.5, 101.2)
		var wz: float = rng.randf_range(-24.0, 44.0)
		if wz > 2.2 and wz < 17.8:
			continue
		var h: float = LochMorTerrainField.sample_height(wx, wz)
		if h < -0.25 or h > 1.25:
			continue
		var sc: float = rng.randf_range(0.86, 1.52)
		var b: Basis = Basis(Vector3.UP, rng.randf_range(0.0, TAU)).scaled(Vector3(sc, sc * rng.randf_range(0.95, 1.32), sc))
		shore_transforms.append(Transform3D(b, Vector3(wx, h - 0.08, wz)))
		var sh: float = rng.randf_range(0.84, 1.14)
		shore_colors.append(Color(sh, sh, sh, 1.0))
		if shore_transforms.size() >= 1150:
			break

	for _j: int in range(1400):
		var wx: float = rng.randf_range(99.0, 165.0)
		var south_side: bool = rng.randf() > 0.5
		var wz: float = rng.randf_range(38.0, 44.5) if south_side else rng.randf_range(-24.5, -18.5)
		var h: float = LochMorTerrainField.sample_height(wx, wz)
		if h < -0.30 or h > 1.35:
			continue
		var sc: float = rng.randf_range(0.95, 1.65)
		var b: Basis = Basis(Vector3.UP, rng.randf_range(0.0, TAU)).scaled(Vector3(sc, sc * rng.randf_range(0.92, 1.30), sc))
		shore_transforms.append(Transform3D(b, Vector3(wx, h - 0.08, wz)))
		var sh: float = rng.randf_range(0.82, 1.10)
		shore_colors.append(Color(sh, sh, sh, 1.0))
		if shore_transforms.size() >= 1650:
			break

	var prom_shoulders: Array[Vector2] = [
		Vector2(89.5, 1.2), Vector2(92.0, 2.0), Vector2(95.2, 2.2), Vector2(97.2, 2.5),
		Vector2(89.5, 18.8), Vector2(92.0, 18.0), Vector2(95.2, 17.8), Vector2(97.2, 17.5),
		Vector2(68.0, -18.5), Vector2(74.5, 36.5), Vector2(90.5, 42.5),
	]
	for sp: Vector2 in prom_shoulders:
		for _k: int in range(5):
			var jx: float = sp.x + rng.randf_range(-1.2, 1.2)
			var jz: float = sp.y + rng.randf_range(-0.9, 0.9)
			var jy: float = LochMorTerrainField.sample_height(jx, jz)
			var jsc: float = rng.randf_range(0.72, 1.18)
			var jb: Basis = Basis(Vector3.UP, rng.randf_range(0.0, TAU)).scaled(Vector3(jsc, jsc, jsc))
			shore_transforms.append(Transform3D(jb, Vector3(jx, jy - 0.08, jz)))
			shore_colors.append(Color(0.94, 0.98, 0.90, 1.0))

	var shore_stats: ChunkScatterStats = _add_spatial_chunked_multimesh(
		eco_root,
		"BogReedsChunk",
		reed_mesh,
		reed_mat,
		shore_transforms,
		shore_colors,
		FOLIAGE_CHUNK_SIZE_M,
		REEDS_VISIBILITY_END_M
	)

	var seam_transforms: Array[Transform3D] = []
	var seam_colors: Array[Color] = []
	var seam_spots: Array[Vector2] = [
		Vector2(-16.9, -11.5), Vector2(-16.9, -7.8), Vector2(-16.9, -4.4),
		Vector2(-14.5, -12.4), Vector2(-10.2, -12.4), Vector2(-7.5, -11.8),
		Vector2(-14.8, -3.6), Vector2(-11.0, -3.6), Vector2(-7.6, -4.2),
		Vector2(-7.3, -10.8), Vector2(-7.3, -5.2),
		Vector2(-58.0, 27.6), Vector2(-48.0, 27.6), Vector2(-36.0, 27.6),
		Vector2(-61.5, 35.5), Vector2(-30.5, 35.5),
		# Bracken ferns framing the 3 SW Caledonian Grove fallen Mantle logs
		Vector2(-32.2, 9.6), Vector2(-35.8, 11.4), Vector2(-54.2, 15.8), Vector2(-57.8, 17.2),
		Vector2(-40.2, 51.0), Vector2(-43.8, 52.0),
		Vector2(49.2, 34.8), Vector2(49.4, 37.2), Vector2(51.4, 34.7),
		Vector2(45.5, -5.5), Vector2(47.2, 4.2), Vector2(46.8, 22.8),
	]
	for sp: Vector2 in seam_spots:
		for _k: int in range(5):
			var jx: float = sp.x + rng.randf_range(-1.1, 1.1)
			var jz: float = sp.y + rng.randf_range(-1.1, 1.1)
			var jy: float = LochMorTerrainField.sample_height(jx, jz)
			if Rect2(-22.0, -16.0, 20.0, 16.0).has_point(Vector2(jx, jz)):
				jy = 8.0
			var jsc: float = rng.randf_range(0.68, 1.08)
			var jb: Basis = Basis(Vector3.UP, rng.randf_range(0.0, TAU)).scaled(Vector3(jsc, jsc * 0.85, jsc))
			seam_transforms.append(Transform3D(jb, Vector3(jx, jy - 0.06, jz)))
			seam_colors.append(Color(0.92, 0.96, 0.88, 1.0))

	var seam_stats: ChunkScatterStats = _add_spatial_chunked_multimesh(
		eco_root,
		"SeamFernsChunk",
		reed_mesh,
		reed_mat,
		seam_transforms,
		seam_colors,
		FOLIAGE_CHUNK_SIZE_M,
		REEDS_VISIBILITY_END_M
	)

	return ChunkScatterStats.new(
		shore_stats.chunk_count + seam_stats.chunk_count,
		shore_stats.instance_count + seam_stats.instance_count
	)


static func _scatter_leeward_scots_pines(
	eco_root: Node3D,
	rng: RandomNumberGenerator,
	pine_variant_meshes: Array[Mesh] = []
) -> PineScatterStats:
	## Lush Romantic Woodland (ADR-015 + ADR-016): 40-55 rendered MultiMeshInstance3D Caledonian Scots
	## pines wrapping the western hollow, behind Old Mairi's croft, the SW Rowan grove, and the southern
	## valley rim framing the eastern Star-Tarn. Uses full 0..TAU yaw randomization + world-space
	## WNW->ESE wind-tilt (0.03-0.11 rad) + pitch/roll jitter (+/-3.5 deg) + non-uniform girth/height
	## scaling (scale_xz 0.78-1.28, scale_y 0.82-1.24) + per-instance copper/lichen/needle color tinting
	## while preserving the carved Arrival Ridge -> Croft -> Tarn sightline channel and >= 2.8m trunk clearance.
	var use_custom_meshes: bool = not pine_variant_meshes.is_empty()

	var bark_mat: StandardMaterial3D = StandardMaterial3D.new()
	bark_mat.albedo_texture = load("res://assets/textures/pbr/dry_basalt/raw/albedo.png") as Texture2D
	bark_mat.normal_enabled = true
	bark_mat.normal_texture = load("res://assets/textures/pbr/dry_basalt/raw/normal_gl.png") as Texture2D
	bark_mat.albedo_color = Color(0.58, 0.36, 0.25)
	bark_mat.vertex_color_use_as_albedo = true
	bark_mat.roughness = 0.88
	bark_mat.uv1_scale = Vector3(2.0, 5.0, 2.0)

	var pine_canopy_mat: ShaderMaterial = MoorAtmosphereKit.create_foliage_material(
		"res://assets/textures/foliage/scots_pine_bough_albedo.png",
		"res://assets/textures/foliage/scots_pine_bough_normal.png",
		Color(0.62, 0.74, 0.64),
		Color(1.06, 1.14, 1.04),
		0.08,
		PINE_FADE_START_M,
		PINE_FADE_END_M,
		0.85
	)
	pine_canopy_mat.set_shader_parameter(&"normal_up_blend", 0.62)
	pine_canopy_mat.set_shader_parameter(&"root_ao_strength", 0.22)
	pine_canopy_mat.set_shader_parameter(&"cloud_dapple_strength", 0.14)

	var active_meshes: Array[Mesh] = []
	var mesh_ref_heights: PackedFloat32Array = PackedFloat32Array()
	var mesh_baked_leans: PackedFloat32Array = PackedFloat32Array()
	if use_custom_meshes:
		for m: Mesh in pine_variant_meshes:
			if m != null:
				active_meshes.append(m)
				var aabb_h: float = m.get_aabb().size.y
				mesh_ref_heights.append(aabb_h if aabb_h > 2.0 else 9.0)
				mesh_baked_leans.append(0.0)
		if active_meshes.is_empty():
			use_custom_meshes = false

	if not use_custom_meshes:
		# Subtle intrinsic organic gnarl (0.28..0.42 m) so 0..TAU yaw creates unique trunk silhouettes
		# while world-space wind-tilt drives unified WNW -> ESE Atlantic lean.
		active_meshes.append(OrganicMeshKit.create_gnarled_trunk_mesh(8.8, 0.32, 0.08, Vector2(0.85, 0.52), 0.34, 801))
		active_meshes.append(OrganicMeshKit.create_gnarled_trunk_mesh(9.4, 0.34, 0.09, Vector2(0.85, 0.52), 0.42, 802))
		active_meshes.append(OrganicMeshKit.create_gnarled_trunk_mesh(8.2, 0.28, 0.07, Vector2(0.85, 0.52), 0.28, 803))
		mesh_ref_heights = PackedFloat32Array([8.8, 9.4, 8.2])
		mesh_baked_leans = PackedFloat32Array([0.34, 0.42, 0.28])

	var canopy_mesh: ArrayMesh = OrganicMeshKit.create_pine_canopy_cluster_mesh(3.05)

	# 48 curated ecological positions strictly clear of the ~28 deg Arrival Ridge -> Croft -> Tarn sightline
	var specs: Array[PineClusterSpec] = [
		# 1. Sheltered western hollow & behind Old Mairi's Croft (14 pines)
		PineClusterSpec.new(Vector2(-28.0, 8.5), 8.4, 1.15, 2, true),
		PineClusterSpec.new(Vector2(-35.0, 4.0), 9.0, 1.28, 0, true),
		PineClusterSpec.new(Vector2(-42.0, -2.5), 9.8, 1.35, 1, true),
		PineClusterSpec.new(Vector2(-48.0, 6.5), 8.6, 1.18, 2, true),
		PineClusterSpec.new(Vector2(-54.0, -6.0), 9.2, 1.30, 0, true),
		PineClusterSpec.new(Vector2(-38.0, 12.5), 8.2, 1.10, 2, true),
		PineClusterSpec.new(Vector2(-20.0, 10.5), 8.8, 1.22, 1, true),
		PineClusterSpec.new(Vector2(-58.0, 10.0), 9.6, 1.36, 1, true),
		PineClusterSpec.new(Vector2(-66.0, 2.0), 10.0, 1.40, 1, true),
		PineClusterSpec.new(Vector2(-68.0, -10.0), 9.4, 1.32, 0, true),
		PineClusterSpec.new(Vector2(-62.0, -20.0), 8.8, 1.24, 0, true),
		PineClusterSpec.new(Vector2(-74.0, 12.0), 10.2, 1.42, 1, true),
		PineClusterSpec.new(Vector2(-76.0, -2.0), 9.0, 1.28, 0, true),
		PineClusterSpec.new(Vector2(-27.0, 18.0), 8.5, 1.18, 2, true),
		# 2. SW Caledonian Pine & Rowan Grove (14 pines framing Rowan shelves & fallen Mantle logs)
		PineClusterSpec.new(Vector2(-66.0, 32.0), 9.2, 1.30, 0, true),
		PineClusterSpec.new(Vector2(-64.0, 46.0), 10.0, 1.40, 1, true),
		PineClusterSpec.new(Vector2(-52.0, 56.0), 9.4, 1.34, 0, true),
		PineClusterSpec.new(Vector2(-38.0, 58.0), 8.6, 1.22, 2, true),
		PineClusterSpec.new(Vector2(-25.0, 46.0), 9.0, 1.26, 1, true),
		PineClusterSpec.new(Vector2(-22.0, 32.0), 8.2, 1.12, 2, true),
		PineClusterSpec.new(Vector2(-70.0, 54.0), 10.4, 1.44, 1, true),
		PineClusterSpec.new(Vector2(-44.0, 64.0), 9.2, 1.30, 0, true),
		PineClusterSpec.new(Vector2(-74.0, 38.0), 9.8, 1.38, 1, true),
		PineClusterSpec.new(Vector2(-60.0, 62.0), 9.5, 1.34, 0, true),
		PineClusterSpec.new(Vector2(-30.0, 62.0), 8.8, 1.24, 0, true),
		PineClusterSpec.new(Vector2(-18.0, 40.0), 8.4, 1.16, 2, true),
		PineClusterSpec.new(Vector2(-15.0, 26.0), 8.6, 1.20, 2, true),
		PineClusterSpec.new(Vector2(-68.0, 22.0), 9.0, 1.28, 0, true),
		# 3. Southern valley rim framing the Recovery Cairn & eastern Star-Tarn (11 pines)
		PineClusterSpec.new(Vector2(-8.0, 52.0), 9.2, 1.30, 0, true),
		PineClusterSpec.new(Vector2(4.0, 56.0), 9.6, 1.36, 1, true),
		PineClusterSpec.new(Vector2(18.0, 58.0), 8.8, 1.24, 0, true),
		PineClusterSpec.new(Vector2(30.0, 54.0), 8.4, 1.18, 2, true),
		PineClusterSpec.new(Vector2(40.0, 62.0), 9.4, 1.32, 1, true),
		PineClusterSpec.new(Vector2(54.0, 60.0), 9.0, 1.26, 0, true),
		PineClusterSpec.new(Vector2(66.0, 58.0), 8.6, 1.20, 2, true),
		PineClusterSpec.new(Vector2(78.0, 62.0), 9.2, 1.30, 0, true),
		PineClusterSpec.new(Vector2(90.0, 60.0), 8.4, 1.16, 2, true),
		PineClusterSpec.new(Vector2(104.0, 58.0), 8.8, 1.22, 1, false),
		PineClusterSpec.new(Vector2(118.0, 56.0), 9.4, 1.32, 0, false),
		# 4. Northern leeward hollow & Arrival Ridge outer flanking shoulders (9 pines, strictly outside sightline!)
		PineClusterSpec.new(Vector2(-14.0, -34.0), 9.0, 1.26, 0, true),
		PineClusterSpec.new(Vector2(-2.0, -34.0), 9.6, 1.35, 1, true),
		PineClusterSpec.new(Vector2(12.0, -30.0), 8.4, 1.18, 2, true),
		PineClusterSpec.new(Vector2(26.0, -32.0), 8.8, 1.24, 0, true),
		PineClusterSpec.new(Vector2(-148.0, -82.0), 8.4, 1.20, 0, true),
		PineClusterSpec.new(Vector2(-144.0, -104.0), 9.0, 1.28, 1, true),
		PineClusterSpec.new(Vector2(-114.0, -108.0), 8.2, 1.15, 2, true),
		PineClusterSpec.new(Vector2(-132.0, -64.0), 8.6, 1.22, 0, true),
		PineClusterSpec.new(Vector2(-108.0, -44.0), 8.0, 1.12, 2, true),
	]

	var trunk_buckets: Array[TrunkBucket] = []
	for _v: int in range(active_meshes.size()):
		trunk_buckets.append(TrunkBucket.new())

	var canopy_transforms: Array[Transform3D] = []
	var canopy_colors: Array[Color] = []

	var collider_root: Node3D = Node3D.new()
	collider_root.name = "CaledonianPineTrunkColliders"
	eco_root.add_child(collider_root)

	var wind_dir_2d: Vector2 = Vector2(0.85, 0.52).normalized()
	var wind_vec: Vector3 = Vector3(wind_dir_2d.x, 0.0, wind_dir_2d.y)
	var wind_tilt_axis: Vector3 = Vector3.UP.cross(wind_vec).normalized()

	var bark_palette: Array[Color] = [
		Color(1.08, 0.95, 0.87, 1.0), # Warm copper Scots pine bark
		Color(0.90, 0.87, 0.84, 1.0), # Weathered Atlantic peat-brown
		Color(0.93, 1.01, 0.91, 1.0), # Subtle pale-lichen silvered bark
		Color(1.02, 0.91, 0.83, 1.0), # Russet ochre highland bark
	]
	var canopy_palette: Array[Color] = [
		Color(0.86, 0.97, 0.92, 1.0), # Cool deep spruce-needle green
		Color(0.98, 1.04, 0.90, 1.0), # Lichen-washed olive needle
		Color(1.04, 0.97, 0.88, 1.0), # Sun-caught warm heather-pine
		Color(0.90, 0.95, 0.97, 1.0), # Mist-cooled blue-pine shadow
	]

	var stats: PineScatterStats = PineScatterStats.new()
	var min_clearance_m: float = 999.0
	var min_yaw: float = TAU
	var max_yaw: float = 0.0

	for idx: int in range(specs.size()):
		var ps: PineClusterSpec = specs[idx]
		# Hard guard: carved ~28 deg Arrival Ridge -> Croft -> Tarn sightline channel
		if _dist_to_seg(ps.pos, RIDGE_SIGHTLINE_A, RIDGE_SIGHTLINE_B) < 20.0:
			continue
		if _dist_to_seg(ps.pos, CROFT_TARN_SIGHTLINE_A, CROFT_TARN_SIGHTLINE_B) < 17.0:
			continue
		if LochMorTerrainField.sheep_trail_distance(ps.pos.x, ps.pos.y) < 5.0:
			continue
		if Rect2(-25.0, -20.0, 26.0, 24.0).has_point(ps.pos):
			continue
		if Rect2(-62.0, 27.0, 34.0, 26.0).has_point(ps.pos):
			continue

		var py: float = LochMorTerrainField.sample_height(ps.pos.x, ps.pos.y)
		var v_idx: int = (idx % active_meshes.size()) if use_custom_meshes else clampi(ps.variant, 0, active_meshes.size() - 1)
		var ref_h: float = mesh_ref_heights[v_idx]
		var baked_lean: float = mesh_baked_leans[v_idx]

		# Anti-cloning transform (ADR-016):
		# 1. Full 0..TAU golden-angle + jitter yaw randomization
		var yaw: float = fposmod(float(idx) * 2.3999632 + rng.randf_range(-0.45, 0.45), TAU)
		min_yaw = minf(min_yaw, yaw)
		max_yaw = maxf(max_yaw, yaw)

		# 2. World-space WNW->ESE wind-tilt (0.03..0.11 rad) + organic pitch/roll jitter (+/- 3.5 deg)
		var wind_tilt_rad: float = rng.randf_range(0.03, 0.11)
		var jitter_pitch: float = deg_to_rad(rng.randf_range(-3.5, 3.5))
		var jitter_roll: float = deg_to_rad(rng.randf_range(-3.5, 3.5))
		var tilt_basis: Basis = (
			Basis(wind_tilt_axis, wind_tilt_rad)
			* Basis(Vector3.RIGHT, jitter_pitch)
			* Basis(Vector3.FORWARD, jitter_roll)
		)
		var orient_basis: Basis = tilt_basis * Basis(Vector3.UP, yaw)

		# 3. Non-uniform girth vs height scaling (scale_xz 0.78..1.28, scale_y 0.82..1.24)
		var scale_xz: float = rng.randf_range(0.78, 1.28)
		var scale_y: float = rng.randf_range(0.82, 1.24)
		var t_basis: Basis = orient_basis.scaled(Vector3(scale_xz, scale_y, scale_xz))
		var tree_origin: Vector3 = Vector3(ps.pos.x, py, ps.pos.y)

		var bark_base: Color = bark_palette[(idx + v_idx) % bark_palette.size()]
		var bark_shade: float = rng.randf_range(0.90, 1.10)
		var bark_tint: Color = Color(
			bark_base.r * bark_shade,
			bark_base.g * bark_shade,
			bark_base.b * bark_shade,
			1.0
		)

		trunk_buckets[v_idx].transforms.append(Transform3D(t_basis, tree_origin))
		trunk_buckets[v_idx].colors.append(bark_tint)
		stats.count += 1

		# Walkable trunk-only CylinderShape3D collider (layer 17 = WORLD_GEOMETRY | CAMERA_OCCLUDER, zero canopy collider!)
		if ps.walkable_collider:
			var t_body: StaticBody3D = StaticBody3D.new()
			t_body.name = "PineTrunkCollider_%02d" % idx
			t_body.position = tree_origin + Vector3(0.0, 2.1, 0.0)
			t_body.collision_layer = 17
			t_body.collision_mask = 0
			var cshape: CollisionShape3D = CollisionShape3D.new()
			var cyl: CylinderShape3D = CylinderShape3D.new()
			cyl.radius = 0.28 * scale_xz
			cyl.height = 4.2
			cshape.shape = cyl
			t_body.add_child(cshape)
			collider_root.add_child(t_body)

		# Populate 5 layered painterly pine bough sprays (foliage_romantic.gdshader -> zero black backfaces)
		# aligned to both procedural AND custom Meshy copper-bark trunks, strictly above >= 2.8m clean lower trunk!
		var crown_tip_x: float = wind_dir_2d.x * baked_lean
		var crown_tip_z: float = wind_dir_2d.y * baked_lean
		var crown_offsets: Array[Vector3] = [
			Vector3(crown_tip_x * 0.95, ref_h * 0.94, crown_tip_z * 0.95),
			Vector3(crown_tip_x * 0.72 + 1.28, ref_h * 0.79, crown_tip_z * 0.72 + 0.65),
			Vector3(crown_tip_x * 0.68 - 1.12, ref_h * 0.83, crown_tip_z * 0.68 - 0.82),
			Vector3(crown_tip_x * 0.80 + 0.52, ref_h * 0.70, crown_tip_z * 0.80 - 1.08),
			Vector3(crown_tip_x * 0.56 - 0.74, ref_h * 0.65, crown_tip_z * 0.56 + 0.94),
		]
		var crown_scales: PackedFloat32Array = PackedFloat32Array([1.30, 1.12, 1.06, 0.98, 0.92])
		var tree_canopy_tint: Color = canopy_palette[(idx + v_idx) % canopy_palette.size()]
		for c_idx: int in range(crown_offsets.size()):
			var local_off: Vector3 = crown_offsets[c_idx]
			var scaled_off: Vector3 = Vector3(local_off.x * scale_xz, local_off.y * scale_y, local_off.z * scale_xz)
			var world_off: Vector3 = orient_basis * scaled_off
			var c_scale: float = crown_scales[c_idx] * lerpf(scale_xz, scale_y, 0.35)
			var half_bough_drop: float = 0.65 * c_scale
			world_off.y = maxf(world_off.y, PINE_MIN_CLEAR_TRUNK_M + half_bough_drop + 0.28)
			var clear_h: float = world_off.y - half_bough_drop
			min_clearance_m = minf(min_clearance_m, clear_h)
			var c_pos: Vector3 = tree_origin + world_off
			var c_yaw: float = fposmod(yaw + float(idx * 3 + c_idx) * 1.15, TAU)
			var c_basis: Basis = (tilt_basis * Basis(Vector3.UP, c_yaw)).scaled(Vector3.ONE * c_scale)
			canopy_transforms.append(Transform3D(c_basis, c_pos))
			var bough_shade: float = rng.randf_range(0.88, 1.12)
			canopy_colors.append(Color(
				tree_canopy_tint.r * bough_shade,
				tree_canopy_tint.g * bough_shade,
				tree_canopy_tint.b * bough_shade,
				1.0
			))

	for v_idx: int in range(active_meshes.size()):
		var bucket: TrunkBucket = trunk_buckets[v_idx]
		if bucket.transforms.is_empty():
			continue
		var mm: MultiMesh = MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_colors = true
		mm.mesh = active_meshes[v_idx]
		mm.instance_count = bucket.transforms.size()
		for i: int in range(bucket.transforms.size()):
			mm.set_instance_transform(i, bucket.transforms[i])
			mm.set_instance_color(i, bucket.colors[i])
		var mmi: MultiMeshInstance3D = MultiMeshInstance3D.new()
		mmi.name = "CaledonianPineTrunks_%d" % v_idx
		mmi.multimesh = mm
		if not use_custom_meshes:
			mmi.material_override = bark_mat
		mmi.visibility_range_end = 220.0
		eco_root.add_child(mmi)

	if not canopy_transforms.is_empty():
		_add_multimesh_layer(
			eco_root,
			"CaledonianPineCanopiesMultiMesh",
			canopy_mesh,
			pine_canopy_mat,
			canopy_transforms,
			canopy_colors,
			220.0
		)

	stats.min_clearance_m = min_clearance_m if stats.count > 0 else 0.0
	stats.yaw_span_rad = maxf(0.0, max_yaw - min_yaw) if stats.count > 1 else 0.0
	return stats


static func _build_fallen_pine_mantle_logs(eco_root: Node3D) -> int:
	## Places 3 mossy copper-barked fallen Caledonian pine logs with pale-lichen top seams
	## along the SW Caledonian Grove trail (ADR-015, docs/concepts/04_caledonian_pine_grove.png).
	## Each log is 0.85-1.15 m tall on WORLD_GEOMETRY | SURFACE_MESH | CLIMBABLE_LEDGE (layer 11).
	var logs_root: Node3D = Node3D.new()
	logs_root.name = "FallenPineMantleLogs"
	eco_root.add_child(logs_root)

	var bark_mat: StandardMaterial3D = StandardMaterial3D.new()
	bark_mat.albedo_texture = load("res://assets/textures/pbr/dry_basalt/raw/albedo.png") as Texture2D
	bark_mat.normal_enabled = true
	bark_mat.normal_texture = load("res://assets/textures/pbr/dry_basalt/raw/normal_gl.png") as Texture2D
	bark_mat.albedo_color = Color(0.46, 0.29, 0.20)
	bark_mat.roughness = 0.88
	bark_mat.uv1_scale = Vector3(2.0, 4.0, 2.0)

	var lichen_seam_mat: ShaderMaterial = MoorAtmosphereKit.create_basalt_material(0.78, 0.72, -100.0, 0.55)

	var log_specs: Array[FallenLogSpec] = [
		FallenLogSpec.new("FallenPineMantleLog_1", Vector3(-34.0, 7.90, 10.5), 4.6, 0.96, 22.0, 1401),
		FallenLogSpec.new("FallenPineMantleLog_2", Vector3(-56.0, 7.90, 16.5), 4.8, 1.04, -18.0, 1402),
		FallenLogSpec.new("FallenPineMantleLog_3", Vector3(-42.0, 11.60, 51.5), 4.4, 0.92, 12.0, 1403),
	]

	for spec: FallenLogSpec in log_specs:
		var body: StaticBody3D = StaticBody3D.new()
		body.name = spec.name
		body.position = Vector3(spec.pos.x, spec.pos.y + spec.height_m * 0.5, spec.pos.z)
		body.rotation_degrees = Vector3(0.0, spec.yaw_deg, 0.0)
		# Layer 11 = WORLD_GEOMETRY (1) | SURFACE_MESH (2) | CLIMBABLE_LEDGE (8, Layer 4)
		body.collision_layer = 11
		body.collision_mask = 0
		body.set_meta(&"surface_id", &"DRY_BASALT")
		body.set_meta(&"mantle_height_m", spec.height_m)
		logs_root.add_child(body)

		var col: CollisionShape3D = CollisionShape3D.new()
		var box: BoxShape3D = BoxShape3D.new()
		box.size = Vector3(spec.length_m, spec.height_m, 0.92)
		col.shape = box
		body.add_child(col)

		# Sculpted horizontal gnarled trunk body
		var trunk_mi: MeshInstance3D = MeshInstance3D.new()
		trunk_mi.name = "FallenTrunkVisual"
		trunk_mi.mesh = OrganicMeshKit.create_gnarled_trunk_mesh(spec.length_m, spec.height_m * 0.46, spec.height_m * 0.30, Vector2(0.0, 1.0), 0.18, spec.seed_val)
		trunk_mi.material_override = bark_mat
		trunk_mi.position = Vector3(-spec.length_m * 0.5, -0.04, 0.0)
		trunk_mi.rotation_degrees = Vector3(0.0, 0.0, -90.0)
		body.add_child(trunk_mi)

		# Pale-lichen mossy Mantle cue crest running along the climbable upper spine (+25% contrast)
		for seg_idx: int in range(3):
			var lx: float = (float(seg_idx) - 1.0) * (spec.length_m * 0.28)
			var lichen_cap: MeshInstance3D = MeshInstance3D.new()
			lichen_cap.name = "LichenCrest_%d" % seg_idx
			lichen_cap.mesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(spec.length_m * 0.22, 0.14, 0.38), 8, spec.seed_val + 20 + seg_idx, 0.85)
			lichen_cap.material_override = lichen_seam_mat
			lichen_cap.position = Vector3(lx, spec.height_m * 0.42, 0.0)
			body.add_child(lichen_cap)

	return log_specs.size()


static func _scatter_scale_anchor_boulders(eco_root: Node3D, rng: RandomNumberGenerator) -> void:
	var boulder_mat: ShaderMaterial = MoorAtmosphereKit.create_basalt_material(0.30, 0.56, -999.0, 0.40)
	var rock_mesh_a: ArrayMesh = OrganicMeshKit.create_sculpted_rock_mesh(Vector3(1.0, 0.65, 0.85), 10, 311, 0.22)

	var placements: Array[BoulderPlacement] = [
		# Arrival Ridge foreground scale-anchors (strictly left & right of vista lip, zero sightline block!)
		BoulderPlacement.new(Vector2(-128.0, -76.5), Vector3(2.5, 1.6, 2.0), 0.4),
		BoulderPlacement.new(Vector2(-118.5, -95.0), Vector3(2.8, 1.9, 2.2), 1.8),
		BoulderPlacement.new(Vector2(-139.0, -83.0), Vector3(3.1, 2.1, 2.5), 2.5),
		BoulderPlacement.new(Vector2(-121.0, -72.5), Vector3(1.9, 1.3, 1.6), 0.9),
		# Loose Scree flanking talus boulders
		BoulderPlacement.new(Vector2(-114.0, -89.0), Vector3(2.5, 1.7, 2.1), 1.2),
		BoulderPlacement.new(Vector2(-106.0, -60.0), Vector3(2.3, 1.5, 1.9), 2.8),
		BoulderPlacement.new(Vector2(-98.0, -74.0), Vector3(2.7, 1.8, 2.2), 0.6),
		# Mid-Valley & Croft surrounding moor boulders
		BoulderPlacement.new(Vector2(-62.0, -48.0), Vector3(2.6, 1.6, 2.1), 1.5),
		BoulderPlacement.new(Vector2(-32.0, -28.0), Vector3(2.4, 1.5, 1.9), 2.1),
		BoulderPlacement.new(Vector2(-27.0, 4.5), Vector3(2.2, 1.4, 1.8), 0.3),
		BoulderPlacement.new(Vector2(6.0, -18.0), Vector3(2.5, 1.6, 2.0), 1.9),
		BoulderPlacement.new(Vector2(18.0, 22.0), Vector3(2.1, 1.3, 1.7), 2.4),
		# White-Stone Terrace & Cairn flanking outcrops
		BoulderPlacement.new(Vector2(34.0, -12.0), Vector3(2.3, 1.4, 1.9), 0.7),
		BoulderPlacement.new(Vector2(62.0, 28.0), Vector3(1.9, 1.2, 1.6), 1.6),
		BoulderPlacement.new(Vector2(66.0, -8.0), Vector3(2.2, 1.3, 1.8), 2.9),
		# Half-submerged dark basalt skerries breaking Loch Mór tarn water (clear of Kelpie Z 6..14 lane!)
		BoulderPlacement.new(Vector2(107.0, 1.5), Vector3(2.0, 1.1, 1.6), 0.5, 0.25),
		BoulderPlacement.new(Vector2(115.0, 21.5), Vector3(2.4, 1.3, 1.9), 1.7, 0.28),
		BoulderPlacement.new(Vector2(124.0, -4.5), Vector3(2.8, 1.4, 2.1), 2.3, 0.25),
		BoulderPlacement.new(Vector2(132.0, 24.0), Vector3(2.2, 1.2, 1.8), 0.9, 0.25),
		BoulderPlacement.new(Vector2(146.0, 2.0), Vector3(3.0, 1.5, 2.4), 1.4, 0.28),
		BoulderPlacement.new(Vector2(152.0, 19.0), Vector3(2.6, 1.4, 2.0), 2.6, 0.26),
	]

	var mm: MultiMesh = MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = rock_mesh_a
	mm.instance_count = placements.size()
	for idx: int in range(placements.size()):
		var bp: BoulderPlacement = placements[idx]
		var h: float = LochMorTerrainField.sample_height(bp.pos.x, bp.pos.y)
		var y_pos: float = h - bp.scale_v.y * bp.sink_frac
		if bp.pos.x > 102.0:
			y_pos = -0.15 + rng.randf_range(-0.08, 0.14)
		var b: Basis = Basis(Vector3.UP, bp.rot_y).scaled(bp.scale_v)
		mm.set_instance_transform(idx, Transform3D(b, Vector3(bp.pos.x, y_pos, bp.pos.y)))

	var mmi: MultiMeshInstance3D = MultiMeshInstance3D.new()
	mmi.name = "MoorlandBouldersAndSkerriesMultiMesh"
	mmi.multimesh = mm
	mmi.material_override = boulder_mat
	mmi.visibility_range_end = 210.0
	eco_root.add_child(mmi)


static func _add_spatial_chunked_multimesh(
	parent_node: Node3D,
	prefix: String,
	mesh_res: Mesh,
	mat: Material,
	transforms: Array[Transform3D],
	colors: Array[Color],
	chunk_size_m: float,
	vis_end: float
) -> ChunkScatterStats:
	if transforms.is_empty():
		return ChunkScatterStats.new(0, 0)

	var buckets: Dictionary[Vector2i, FoliageChunkBucket] = {}
	var ordered_cells: Array[Vector2i] = []

	for idx: int in range(transforms.size()):
		var t: Transform3D = transforms[idx]
		var cx: int = int(floorf(t.origin.x / chunk_size_m))
		var cz: int = int(floorf(t.origin.z / chunk_size_m))
		var key: Vector2i = Vector2i(cx, cz)
		if not buckets.has(key):
			buckets[key] = FoliageChunkBucket.new(key)
			ordered_cells.append(key)
		var bucket: FoliageChunkBucket = buckets[key]
		bucket.transforms.append(t)
		var col: Color = colors[idx] if idx < colors.size() else Color.WHITE
		bucket.colors.append(col)

	var chunk_count: int = 0
	for cell_key: Vector2i in ordered_cells:
		var bucket: FoliageChunkBucket = buckets[cell_key]
		if bucket.transforms.is_empty():
			continue

		var sum_y: float = 0.0
		for t: Transform3D in bucket.transforms:
			sum_y += t.origin.y
		var avg_y: float = sum_y / float(bucket.transforms.size())
		var chunk_origin: Vector3 = Vector3(
			(float(cell_key.x) + 0.5) * chunk_size_m,
			avg_y,
			(float(cell_key.y) + 0.5) * chunk_size_m
		)

		var mm: MultiMesh = MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_colors = true
		mm.mesh = mesh_res
		mm.instance_count = bucket.transforms.size()
		for i: int in range(bucket.transforms.size()):
			var world_t: Transform3D = bucket.transforms[i]
			var local_t: Transform3D = Transform3D(world_t.basis, world_t.origin - chunk_origin)
			mm.set_instance_transform(i, local_t)
			mm.set_instance_color(i, bucket.colors[i])

		var mmi: MultiMeshInstance3D = MultiMeshInstance3D.new()
		mmi.name = "%s_%d_%d" % [prefix, cell_key.x, cell_key.y]
		mmi.position = chunk_origin
		mmi.multimesh = mm
		mmi.material_override = mat
		mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		mmi.visibility_range_end = vis_end
		mmi.visibility_range_end_margin = 4.0
		parent_node.add_child(mmi)
		chunk_count += 1

	return ChunkScatterStats.new(chunk_count, transforms.size())


static func _add_multimesh_layer(
	parent_node: Node3D,
	layer_name: String,
	mesh_res: Mesh,
	mat: Material,
	transforms: Array[Transform3D],
	colors: Array[Color],
	vis_end: float
) -> void:
	if transforms.is_empty():
		return
	var mm: MultiMesh = MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	mm.mesh = mesh_res
	mm.instance_count = transforms.size()
	for idx: int in range(transforms.size()):
		mm.set_instance_transform(idx, transforms[idx])
		if idx < colors.size():
			mm.set_instance_color(idx, colors[idx])
	var mmi: MultiMeshInstance3D = MultiMeshInstance3D.new()
	mmi.name = layer_name
	mmi.multimesh = mm
	mmi.material_override = mat
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mmi.visibility_range_end = vis_end
	mmi.visibility_range_end_margin = 10.0
	parent_node.add_child(mmi)


static func _meta_int(node: Node, key: StringName, fallback: int = 0) -> int:
	if node == null or not node.has_meta(key):
		return fallback
	var val: Variant = node.get_meta(key)
	if val is int:
		var i: int = val
		return i
	if val is float:
		var f: float = val
		return int(f)
	return fallback


static func _meta_float(node: Node, key: StringName, fallback: float = 0.0) -> float:
	if node == null or not node.has_meta(key):
		return fallback
	var val: Variant = node.get_meta(key)
	if val is float:
		var f: float = val
		return f
	if val is int:
		var i: int = val
		return float(i)
	return fallback


static func _dist_to_seg(p: Vector2, a: Vector2, b: Vector2) -> float:
	var ab: Vector2 = b - a
	var denom: float = maxf(ab.length_squared(), 0.0001)
	var t: float = clampf((p - a).dot(ab) / denom, 0.0, 1.0)
	return p.distance_to(a + ab * t)
