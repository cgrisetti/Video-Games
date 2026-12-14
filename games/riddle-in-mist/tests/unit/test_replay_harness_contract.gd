extends GutTest


func _make_valid_m0_summary() -> Dictionary:
	return {
		"dry_basalt_120ms_speed": 3.20,
		"ridge_camera_state": "RIDGE_VISTA",
		"ridge_yaw_drift_deg": 0.0,
		"ridge_sky_cliff_ratio": 0.675,
		"gaze_camera_state": "LISTENING_GAZE",
		"gaze_fov_deg": 48.0,
		"gaze_fog_begin_delta": 5.0,
		"gaze_fog_end_delta": 0.0,
		"gaze_clue_logged": true,
		"croft_camera_state": "HEARTH_INTERIOR",
		"croft_arm_length": 0.48,
		"croft_dither_alpha": CameraRigMath.compute_dither_alpha(0.48),
		"mire_surface_id": "MIRE_MARGIN",
		"mire_speed_mps": 1.52,
		"mire_sink_offset_m": 0.14,
		"mire_detected_before_lethal": true,
	}


func _find_assertion(results: Array[ReplayContract.AssertionResult], name: String) -> ReplayContract.AssertionResult:
	for r: ReplayContract.AssertionResult in results:
		if r.name == name:
			return r
	return null


func test_m0_scenario_metadata_and_keyframes_load_cleanly() -> void:
	assert_eq(M0RidgeAndBogScenario.SCENARIO_ID, &"m0_ridge_and_bog")
	assert_true(ResourceLoader.exists(M0RidgeAndBogScenario.TARGET_SCENE_PATH))
	var specs: Array[ReplayContract.ReplayKeyframeSpec] = M0RidgeAndBogScenario.get_keyframe_specs()
	assert_eq(specs.size(), 4)
	assert_eq(specs[0].filename, "01_ridge_vista.png")
	assert_eq(specs[1].filename, "02_listening_gaze.png")
	assert_eq(specs[2].filename, "03_croft_dither.png")
	assert_eq(specs[3].filename, "04_mire_margin.png")


func test_replay_contract_passes_valid_summary_and_catches_each_failure_boundary() -> void:
	var valid: Dictionary = _make_valid_m0_summary()
	var pass_results: Array[ReplayContract.AssertionResult] = ReplayContract.evaluate_m0_assertions(valid)
	assert_true(ReplayContract.all_passed(pass_results), "Valid M0 summary must pass all assertions")

	# 1. Yaw drift >= 0.5 deg must fail
	var bad_yaw: Dictionary = _make_valid_m0_summary()
	bad_yaw["ridge_yaw_drift_deg"] = 0.65
	var yaw_res: ReplayContract.AssertionResult = _find_assertion(ReplayContract.evaluate_m0_assertions(bad_yaw), "ridge_zero_yaw_hijack")
	assert_false(yaw_res.passed)

	# 2. Sky/cliff ratio outside 0.65..0.70 must fail (both low and high)
	var low_sky: Dictionary = _make_valid_m0_summary()
	low_sky["ridge_sky_cliff_ratio"] = 0.58
	assert_false(_find_assertion(ReplayContract.evaluate_m0_assertions(low_sky), "ridge_sky_cliff_ratio").passed)

	var high_sky: Dictionary = _make_valid_m0_summary()
	high_sky["ridge_sky_cliff_ratio"] = 0.74
	assert_false(_find_assertion(ReplayContract.evaluate_m0_assertions(high_sky), "ridge_sky_cliff_ratio").passed)

	# 3. Far-fog drift must fail
	var bad_fog: Dictionary = _make_valid_m0_summary()
	bad_fog["gaze_fog_end_delta"] = 2.0
	assert_false(_find_assertion(ReplayContract.evaluate_m0_assertions(bad_fog), "gaze_far_fog_locked").passed)

	# 4. Dither not triggered despite arm < 0.65m must fail
	var bad_dither: Dictionary = _make_valid_m0_summary()
	bad_dither["croft_dither_alpha"] = 1.0
	assert_false(_find_assertion(ReplayContract.evaluate_m0_assertions(bad_dither), "croft_arm_and_dither").passed)

	# 5. Missing mire deceleration must fail
	var bad_mire: Dictionary = _make_valid_m0_summary()
	bad_mire["mire_speed_mps"] = 2.40
	assert_false(_find_assertion(ReplayContract.evaluate_m0_assertions(bad_mire), "mire_margin_decel_and_sink").passed)


func test_compute_sky_and_cliff_ratio_measures_synthetic_image() -> void:
	var img: Image = Image.create(80, 50, false, Image.FORMAT_RGBA8)
	# Top 68% cool sky (rows 0..33), bottom 32% warm/dark foreground (rows 34..49)
	for y: int in range(50):
		var col: Color = Color(0.48, 0.54, 0.62, 1.0) if y < 34 else Color(0.30, 0.25, 0.20, 1.0)
		for x: int in range(80):
			img.set_pixel(x, y, col)

	var metrics: Dictionary = ReplayContract.compute_sky_and_cliff_ratio(img, 0.68)
	var lip_val: Variant = metrics["lip_screen_y_ratio"]
	var rendered_val: Variant = metrics["rendered_sky_cliff_ratio"]
	assert_true(lip_val is float)
	assert_true(rendered_val is float)
	var lip_f: float = lip_val if lip_val is float else 0.0
	var rendered_f: float = rendered_val if rendered_val is float else 0.0
	assert_almost_eq(lip_f, 0.68, 0.01)
	assert_almost_eq(rendered_f, 0.68, 0.02)


func test_replay_runner_scene_instantiates_cleanly_headlessly() -> void:
	var packed: Resource = load("res://scenes/harness/replay_runner.tscn")
	assert_true(packed is PackedScene, "replay_runner.tscn must load as PackedScene")
	var runner: Node = (packed as PackedScene).instantiate()
	add_child_autofree(runner)
	assert_true(runner is ReplayRunner)
	assert_eq(runner.process_physics_priority, -10)
