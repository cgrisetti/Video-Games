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
