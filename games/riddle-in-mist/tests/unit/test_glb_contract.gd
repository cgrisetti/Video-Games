extends GutTest


func _make_grounded_prop_root(height_m: float = 1.4, y_offset: float = 0.0) -> Node3D:
	var root: Node3D = Node3D.new()
	root.name = "PropRoot"
	var mi: MeshInstance3D = MeshInstance3D.new()
	var box: BoxMesh = BoxMesh.new()
	box.size = Vector3(1.0, height_m, 1.0)
	mi.mesh = box
	mi.position = Vector3(0.0, height_m * 0.5 + y_offset, 0.0)

	var mat: StandardMaterial3D = StandardMaterial3D.new()
	mat.albedo_color = Color(0.45, 0.48, 0.50, 1.0)
	mi.set_surface_override_material(0, mat)
	root.add_child(mi)

	var body: StaticBody3D = StaticBody3D.new()
	var cs: CollisionShape3D = CollisionShape3D.new()
	var shape: BoxShape3D = BoxShape3D.new()
	shape.size = Vector3(1.0, height_m, 1.0)
	cs.shape = shape
	body.add_child(cs)
	root.add_child(body)
	return root


func test_valid_grounded_prop_with_primitive_collider_passes() -> void:
	var root: Node3D = _make_grounded_prop_root(1.4, 0.0)
	add_child_autofree(root)

	var res: GlbContractValidator.ValidationResult = GlbContractValidator.validate_scene_root(root, "res://assets/models/dry_stone_cairn.glb", false)
	assert_true(res.passed, "Grounded metric prop with BoxShape3D must pass: %s" % str(res.errors))
	assert_eq(res.mesh_count, 1)
	assert_eq(res.material_count, 1)
	assert_almost_eq(res.bounds_min_y, 0.0, 0.01)


func test_catches_floating_pivot_and_trimesh_collider_and_scale_blowup() -> void:
	# 1. Floating pivot
	var floating: Node3D = _make_grounded_prop_root(1.2, 0.65)
	add_child_autofree(floating)
	var float_res: GlbContractValidator.ValidationResult = GlbContractValidator.validate_scene_root(floating, "floating.glb", false)
	assert_false(float_res.passed, "Floating pivot (+0.65m) must fail contract")

	# 2. Forbidden ConcavePolygonShape3D (raw Meshy trimesh collider)
	var trimesh_root: Node3D = _make_grounded_prop_root(1.2, 0.0)
	add_child_autofree(trimesh_root)
	var bad_cs: CollisionShape3D = CollisionShape3D.new()
	bad_cs.name = "RawMeshyTrimesh"
	bad_cs.shape = ConcavePolygonShape3D.new()
	trimesh_root.add_child(bad_cs)
	var tri_res: GlbContractValidator.ValidationResult = GlbContractValidator.validate_scene_root(trimesh_root, "trimesh.glb", false)
	assert_false(tri_res.passed, "ConcavePolygonShape3D trimesh collider must fail ADR-005 contract")

	# 3. Runaway cm-to-m scale blowup (> 30m)
	var giant: Node3D = _make_grounded_prop_root(120.0, 0.0)
	add_child_autofree(giant)
	var giant_res: GlbContractValidator.ValidationResult = GlbContractValidator.validate_scene_root(giant, "giant.glb", false)
	assert_false(giant_res.passed, "120m cm-scale blowup must fail metric ceiling")


func test_enforces_texture_resolution_cap_for_props_vs_heroes() -> void:
	var root: Node3D = _make_grounded_prop_root(1.7, 0.0)
	add_child_autofree(root)
	var mi: MeshInstance3D = root.get_child(0) as MeshInstance3D
	var mat: StandardMaterial3D = mi.get_surface_override_material(0) as StandardMaterial3D

	var img_2k: Image = Image.create(2048, 2048, false, Image.FORMAT_RGBA8)
	mat.albedo_texture = ImageTexture.create_from_image(img_2k)

	var prop_res: GlbContractValidator.ValidationResult = GlbContractValidator.validate_scene_root(root, "prop.glb", false)
	assert_false(prop_res.passed, "2048px texture must fail 1024px prop budget")

	var hero_res: GlbContractValidator.ValidationResult = GlbContractValidator.validate_scene_root(root, "wayfarer_cloak.glb", true)
	assert_true(hero_res.passed, "2048px texture must pass 2048px hero budget")
	assert_true(GlbContractValidator.is_hero_asset_path("res://assets/models/wayfarer_cloak.glb"))
	assert_false(GlbContractValidator.is_hero_asset_path("res://assets/models/bog_salt_crust.glb"))


func test_all_existing_models_in_assets_models_pass_contract() -> void:
	var paths: Array[String] = GlbContractValidator.discover_model_paths("res://assets/models")
	for res_path: String in paths:
		var hero: bool = GlbContractValidator.is_hero_asset_path(res_path)
		var res: GlbContractValidator.ValidationResult = GlbContractValidator.validate_model_file(res_path, hero)
		assert_true(res.passed, "Model %s violated ADR-005 contract: %s" % [res_path, str(res.errors)])
	assert_true(true, "Model directory scan completed cleanly (%d models)." % paths.size())


class _M22bModelSpec extends RefCounted:
	var path: String = ""
	var is_hero: bool = false
	var min_height_m: float = -1.0
	var max_height_m: float = -1.0
	var min_length_m: float = -1.0
	var max_length_m: float = -1.0
	var require_rig: bool = false

	func _init(
		p_path: String,
		p_is_hero: bool,
		p_min_h: float = -1.0,
		p_max_h: float = -1.0,
		p_min_len: float = -1.0,
		p_max_len: float = -1.0,
		p_require_rig: bool = false
	) -> void:
		path = p_path
		is_hero = p_is_hero
		min_height_m = p_min_h
		max_height_m = p_max_h
		min_length_m = p_min_len
		max_length_m = p_max_len
		require_rig = p_require_rig


func _has_skeleton_or_anim_player(root: Node) -> bool:
	var stack: Array[Node] = [root]
	while not stack.is_empty():
		var node: Node = stack.pop_back()
		if node is Skeleton3D or node is AnimationPlayer:
			return true
		for child: Node in node.get_children():
			stack.append(child)
	return false


func test_m2_2b_organic_8_plus_second_pine_roster_complete_and_valid() -> void:
	var roster: Array[_M22bModelSpec] = [
		_M22bModelSpec.new("res://assets/models/wayfarer_cloak.glb", true, 1.62, 1.82, -1.0, -1.0, true),
		_M22bModelSpec.new("res://assets/models/old_mairi_crofter.glb", true, 1.42, 1.62),
		_M22bModelSpec.new("res://assets/models/kelpie_glamour.glb", true, -1.0, -1.0, 3.15, 3.65),
		_M22bModelSpec.new("res://assets/models/highland_sheep.glb", false, -1.0, -1.0, 1.05, 1.35),
		_M22bModelSpec.new("res://assets/models/scots_pine_windbent.glb", false, 7.50, 12.50),
		_M22bModelSpec.new("res://assets/models/scots_pine_tall_crown.glb", false, 7.50, 12.50),
		_M22bModelSpec.new("res://assets/models/rowan_tree_windbent.glb", false, 3.20, 4.00),
		_M22bModelSpec.new("res://assets/models/dry_stone_cairn.glb", false, 1.28, 1.52),
		_M22bModelSpec.new("res://assets/models/hearth_pot_bellows_kit/hearth_iron_pot.glb", false, 0.25, 1.00),
		_M22bModelSpec.new("res://assets/models/hearth_pot_bellows_kit/hearth_hand_bellows.glb", false, 0.08, 0.80),
		_M22bModelSpec.new("res://assets/models/hearth_pot_bellows_kit/hearth_ingredient_dishes.glb", false, 0.08, 0.80),
	]
	assert_eq(roster.size(), 11, "M2.2b Organic-8 + 2nd Scots pine + split hearth kit roster must contain all 11 GLBs")

	for spec: _M22bModelSpec in roster:
		assert_true(ResourceLoader.exists(spec.path), "Missing M2.2b model: %s" % spec.path)
		assert_eq(
			GlbContractValidator.is_hero_asset_path(spec.path),
			spec.is_hero,
			"Hero/prop classification mismatch for %s" % spec.path
		)

		var res: GlbContractValidator.ValidationResult = GlbContractValidator.validate_model_file(spec.path, spec.is_hero)
		assert_true(res.passed, "%s failed GlbContractValidator: %s" % [spec.path, str(res.errors)])
		assert_gt(res.mesh_count, 0, "%s must contain mesh geometry" % spec.path)
		assert_eq(res.collider_count, 0, "%s must contain zero embedded Meshy trimesh colliders" % spec.path)
		assert_gte(res.bounds_min_y, GlbContractValidator.DEFAULT_PIVOT_MIN_Y_M, "%s pivot min Y below -0.08m" % spec.path)
		assert_lte(res.bounds_min_y, GlbContractValidator.DEFAULT_PIVOT_MAX_Y_M, "%s pivot min Y above +0.12m" % spec.path)

		var max_tex_cap: int = GlbContractValidator.DEFAULT_HERO_MAX_TEX_PX if spec.is_hero else GlbContractValidator.DEFAULT_PROP_MAX_TEX_PX
		var max_mat_cap: int = GlbContractValidator.DEFAULT_HERO_MAX_MATERIALS if spec.is_hero else GlbContractValidator.DEFAULT_PROP_MAX_MATERIALS
		assert_lte(res.max_texture_px, max_tex_cap, "%s texture exceeds %dpx budget" % [spec.path, max_tex_cap])
		assert_lte(res.material_count, max_mat_cap, "%s materials exceed %d slot budget" % [spec.path, max_mat_cap])

		if spec.min_height_m > 0.0:
			assert_gte(res.bounds_size.y, spec.min_height_m, "%s height %.2fm below min %.2fm" % [spec.path, res.bounds_size.y, spec.min_height_m])
		if spec.max_height_m > 0.0:
			assert_lte(res.bounds_size.y, spec.max_height_m, "%s height %.2fm above max %.2fm" % [spec.path, res.bounds_size.y, spec.max_height_m])
		if spec.min_length_m > 0.0 or spec.max_length_m > 0.0:
			var horiz_len: float = maxf(res.bounds_size.x, res.bounds_size.z)
			if spec.min_length_m > 0.0:
				assert_gte(horiz_len, spec.min_length_m, "%s length %.2fm below min %.2fm" % [spec.path, horiz_len, spec.min_length_m])
			if spec.max_length_m > 0.0:
				assert_lte(horiz_len, spec.max_length_m, "%s length %.2fm above max %.2fm" % [spec.path, horiz_len, spec.max_length_m])

		if spec.require_rig:
			var packed: Resource = load(spec.path)
			assert_true(packed is PackedScene, "%s must load as PackedScene" % spec.path)
			if packed is PackedScene:
				var inst: Node = (packed as PackedScene).instantiate()
				assert_true(
					_has_skeleton_or_anim_player(inst),
					"%s must contain Skeleton3D or AnimationPlayer" % spec.path
				)
				inst.free()
