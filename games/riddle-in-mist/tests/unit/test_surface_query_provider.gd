extends GutTest

var _provider: SurfaceQueryProvider = null


func before_each() -> void:
	_provider = SurfaceQueryProvider.new()
	_provider.load_surface_profiles()


func after_each() -> void:
	if _provider != null:
		_provider.free()
		_provider = null


func test_tier3_terrain_fallback_used_when_no_mesh_hit_and_dry() -> void:
	var res: SurfaceQueryResult = _provider.resolve_surface_state(
		Vector3(0.0, 0.0, 0.0),
		-2.0,
		0.55,
		Vector3(0.0, 0.0, 1.8),
		false,
		&"",
		Vector3.UP,
		false,
		&"HEATHER_MOOR"
	)
	assert_eq(res.surface_id, &"HEATHER_MOOR")
	assert_not_null(res.profile)
	assert_false(res.is_submerged)
	assert_false(res.is_mantleable)


func test_tier2_mesh_first_overrides_terrain_fallback_and_tracks_climbable_ledge() -> void:
	var slope_normal: Vector3 = Vector3(-sin(deg_to_rad(28.0)), cos(deg_to_rad(28.0)), 0.0)
	var res: SurfaceQueryResult = _provider.resolve_surface_state(
		Vector3(10.0, 2.0, 4.0),
		-2.0,
		0.55,
		Vector3.ZERO,
		true,
		&"DRY_BASALT",
		slope_normal,
		true,
		&"WET_PEAT"
	)
	assert_eq(res.surface_id, &"DRY_BASALT", "Mesh-first collider tag must beat TerrainTile fallback")
	assert_almost_eq(res.slope_deg, 28.0, 0.05)
	assert_false(res.is_submerged)
	assert_true(res.is_mantleable, "Dry climbable ledge must report is_mantleable = true")


func test_tier1_shallow_surge_overrides_mesh_and_flips_ledge_non_mantleable() -> void:
	# Water at 1.08m, ledge top at 0.85m -> depth 0.23m (< 0.55m lethal) => SURGE_FLOODED & non-mantleable
	var surge_vel: Vector3 = Vector3(0.0, 0.0, 1.8)
	var res: SurfaceQueryResult = _provider.resolve_surface_state(
		Vector3(7.5, 0.85, 19.1),
		1.08,
		0.55,
		surge_vel,
		true,
		&"DRY_BASALT",
		Vector3.UP,
		true,
		&"HEATHER_MOOR"
	)
	assert_eq(res.surface_id, &"SURGE_FLOODED", "Shallow surge must override DRY_BASALT to SURGE_FLOODED")
	assert_true(res.is_submerged)
	assert_false(res.is_mantleable, "Submerged ledge must flip is_mantleable = false")
	assert_almost_eq(res.surge_velocity.z, 1.8, 0.001)


func test_tier1_deep_water_exceeding_lethal_depth_resolves_lethal_bog_tarn() -> void:
	# Water at 1.08m, foot at 0.40m -> depth 0.68m >= 0.55m => LETHAL_BOG_TARN
	var res: SurfaceQueryResult = _provider.resolve_surface_state(
		Vector3(0.0, 0.40, 22.0),
		1.08,
		0.55,
		Vector3(0.0, 0.0, 1.8),
		true,
		&"DRY_BASALT",
		Vector3.UP,
		true,
		&"SHEEP_TRAIL"
	)
	assert_eq(res.surface_id, &"LETHAL_BOG_TARN")
	assert_true(res.is_submerged)
	assert_false(res.is_mantleable)
	assert_true(res.profile.is_lethal_hazard)


func test_terrain_tile_zone_sampling_and_default_fallback() -> void:
	var tile: TerrainTile = TerrainTile.new()
	add_child_autofree(tile)
	tile.default_surface_id = &"HEATHER_MOOR"
	tile.register_zone(Rect2(-5.0, 10.0, 10.0, 5.0), &"WET_PEAT")

	assert_eq(tile.sample_terrain_splat(Vector3(0.0, 0.0, 12.0)), &"WET_PEAT")
	assert_eq(tile.sample_terrain_splat(Vector3(20.0, 0.0, 0.0)), &"HEATHER_MOOR")
