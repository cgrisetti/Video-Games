extends GutTest


func before_each() -> void:
	get_tree().paused = false
	WorldState.reset_for_test()
	InputRouter.reset_for_test()


func after_each() -> void:
	get_tree().paused = false
	InputRouter.reset_for_test()
	WorldState.reset_for_test()


func test_m1_systems_bench_scene_instantiates_and_wires_all_subsystems() -> void:
	var packed: Resource = load("res://scenes/m1_systems_bench/m1_systems_bench.tscn")
	assert_not_null(packed, "m1_systems_bench.tscn must load cleanly")
	assert_true(packed is PackedScene, "m1_systems_bench.tscn must be a PackedScene")

	var instance: Node = (packed as PackedScene).instantiate()
	add_child_autofree(instance)
	assert_true(instance is M1SystemsBench, "Root node must be M1SystemsBench")
	var bench: M1SystemsBench = instance as M1SystemsBench

	assert_not_null(bench.player, "Bench must host PlayerGreybox")
	assert_not_null(bench.instrument_controller, "Bench must host BracedInstrumentController")
	assert_not_null(bench.folio_controller, "Bench must host WayfarerFolioController")
	assert_not_null(bench.hearth_station, "Bench must host HearthCraftStation")
	assert_not_null(bench.tool_applicator, "Bench must host GuidedToolApplicator")
	assert_not_null(bench.parley_controller, "Bench must host CrofterParleyController")

	assert_true(bench.tool_applicator.has_active_target(), "Bench must register mock tarn target")
	assert_true(
		bench.tool_applicator.is_target_in_range(Vector3(0.0, 0.05, 0.0)),
		"Mock tarn target must be reachable within 6.5 m from the dry basalt rim"
	)

	# Verify Full Folio Spread clamps movement gear to STROLL without pausing the world
	InputRouter.kbm_stride_gear = InputRouter.StrideGear.BRISK
	InputRouter.set_folio_full_open(true)
	assert_eq(
		InputRouter.get_effective_stride_gear(Vector2(0.0, -1.0)),
		InputRouter.StrideGear.STROLL,
		"Full Folio Spread must clamp locomotion to Stroll"
	)
	assert_false(get_tree().paused, "Full Folio Spread must remain strictly non-pausing")
	InputRouter.set_folio_full_open(false)
	assert_eq(
		InputRouter.get_effective_stride_gear(Vector2(0.0, -1.0)),
		InputRouter.StrideGear.BRISK,
		"Closing Full Folio Spread must restore player stride gear"
	)
