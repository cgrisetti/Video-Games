extends GutTest

const LOCH_MOR_SCENE_PATH: String = "res://scenes/domains/loch_mor/loch_mor_domain.tscn"


func before_each() -> void:
	WorldState.reset_for_test()
	InputRouter.reset_for_test()
	SaveCoordinator.reset_for_test("user://test_saves_m1_3_integration")


func after_each() -> void:
	WorldState.reset_for_test()
	InputRouter.reset_for_test()
	SaveCoordinator.reset_for_test()


func test_loch_mor_domain_scene_instantiates_and_wires_all_m13_subsystems() -> void:
	assert_true(ResourceLoader.exists(LOCH_MOR_SCENE_PATH), "loch_mor_domain.tscn must exist")
	var packed: Resource = load(LOCH_MOR_SCENE_PATH)
	assert_true(packed is PackedScene)

	var domain: LochMorDomain = (packed as PackedScene).instantiate() as LochMorDomain
	add_child_autofree(domain)

	assert_eq(domain.domain_cell.domain_id, &"loch_mor")
	assert_eq(domain.world_env.environment.fog_mode, Environment.FOG_MODE_DEPTH, "Loch Mór must use FOG_MODE_DEPTH")
	assert_gte(domain.world_env.environment.fog_depth_end, 180.0, "Fog Curtain must sit inside 180-240 m")
	assert_lte(domain.world_env.environment.fog_depth_end, 240.0, "Fog Curtain must sit inside 180-240 m")

	assert_not_null(domain.get_clue_anchor(&"clue_sheep_line"))
	assert_not_null(domain.get_clue_anchor(&"clue_backwards_tracks"))
	assert_not_null(domain.get_clue_anchor(&"clue_star_water"))

	var forage_list: Array[ForageNode] = domain.get_forage_nodes()
	assert_eq(forage_list.size(), 6, "Loch Mór must host 3 Highland Rowan + 3 Shoreline Bog-Salt ForageNodes")
	var rowan_count: int = 0
	var salt_count: int = 0
	for fnode: ForageNode in forage_list:
		if fnode.ingredient_id == &"ing_rowan_bark":
			rowan_count += 1
		elif fnode.ingredient_id == &"ing_bog_salt":
			salt_count += 1
	assert_eq(rowan_count, 3)
	assert_eq(salt_count, 3)

	assert_not_null(domain.dry_cairn_marker)
	assert_not_null(domain.kelpie_controller)
	assert_not_null(domain.breadcrumb_driver)
	assert_eq(domain.kelpie_controller.fsm.current_state, MythEncounterFSM.STATE_DORMANT_INVESTIGATION)

	# Verify surge peak flips Lower Basalt Rim (+0.65m) to SURGE_FLOODED while Upper Shelf (+1.65m) stays DRY_BASALT
	domain.domain_cell.set_surge_water_height_immediate(1.15)
	var lower_res: SurfaceQueryResult = domain.surface_provider.resolve_surface_state(
		Vector3(93.5, 0.65, 10.0),
		domain.domain_cell.get_water_height_at(Vector3(93.5, 0.65, 10.0)),
		domain.domain_cell.lethal_tarn_depth,
		domain.domain_cell.get_surge_velocity_at(Vector3(93.5, 0.65, 10.0)),
		true,
		&"DRY_BASALT",
		Vector3.UP,
		false,
		&"HEATHER_MOOR"
	)
	var upper_res: SurfaceQueryResult = domain.surface_provider.resolve_surface_state(
		Vector3(84.0, 1.65, 10.0),
		domain.domain_cell.get_water_height_at(Vector3(84.0, 1.65, 10.0)),
		domain.domain_cell.lethal_tarn_depth,
		domain.domain_cell.get_surge_velocity_at(Vector3(84.0, 1.65, 10.0)),
		true,
		&"DRY_BASALT",
		Vector3.UP,
		true,
		&"HEATHER_MOOR"
	)
	assert_eq(lower_res.surface_id, &"SURGE_FLOODED", "Lower Basalt Rim (+0.65m) must flip to SURGE_FLOODED at +1.15m peak")
	assert_false(lower_res.is_mantleable)
	assert_eq(upper_res.surface_id, &"DRY_BASALT", "Upper Dry Shelf (+1.65m) must remain DRY_BASALT at +1.15m peak")
	assert_true(upper_res.is_mantleable)

	# Regression: overlapping WestMoorFloor must never be coplanar with CroftYardPad/RowanApproachPad (zero Z-fighting)
	# and must stop at X <= 0.0 so SheepTrailMid ascends unobstructed back to Old Mairi's Croft.
	var west_moor: StaticBody3D = domain.domain_cell.find_child("WestMoorFloor", true, false) as StaticBody3D
	var croft_pad: StaticBody3D = domain.domain_cell.find_child("CroftYardPad", true, false) as StaticBody3D
	var rowan_pad: StaticBody3D = domain.domain_cell.find_child("RowanApproachPad", true, false) as StaticBody3D
	assert_not_null(west_moor)
	assert_not_null(croft_pad)
	assert_not_null(rowan_pad)
	assert_gt(absf(croft_pad.position.y - west_moor.position.y), 0.05, "CroftYardPad and WestMoorFloor must not share coplanar top Y (Z-fighting)")
	assert_gt(absf(rowan_pad.position.y - west_moor.position.y), 0.05, "RowanApproachPad and WestMoorFloor must not share coplanar top Y (Z-fighting)")
	var west_mesh: MeshInstance3D = west_moor.get_node_or_null("Mesh") as MeshInstance3D
	assert_not_null(west_mesh)
	var west_box: BoxMesh = west_mesh.mesh as BoxMesh
	assert_not_null(west_box)
	var west_east_edge_x: float = west_moor.position.x + west_box.size.x * 0.5
	assert_lte(west_east_edge_x, 0.05, "WestMoorFloor eastern lip must not protrude into SheepTrailMid return ramp")


func test_hearth_gamepad_a_pumps_bellows_and_camera_parley_sway_and_m1_contract() -> void:
	# 1. HearthCraftStation Gamepad JOY_BUTTON_A parity + public refresh_ui()
	var station: HearthCraftStation = HearthCraftStation.new()
	add_child_autofree(station)
	station.seat_at_hearth(&"recipe_rowan_ash_cord")
	var heat_before: float = station.pot_heat
	var joy_a: InputEventJoypadButton = InputEventJoypadButton.new()
	joy_a.button_index = JOY_BUTTON_A
	joy_a.pressed = true
	station._input(joy_a)
	assert_gt(station.pot_heat, heat_before, "Gamepad JOY_BUTTON_A must pump bellows while seated at hearth")
	station.refresh_ui()
	station.leave_hearth()

	# 2. CameraController organic Contest_Parley breathing sway
	var cam: CameraController = CameraController.new()
	cam.enable_horizon_probes = false
	add_child_autofree(cam)
	cam.set_contest_parley(true, Vector3(0.0, 1.5, -3.0))
	for _i: int in range(30):
		cam.step_camera(0.05)
	assert_eq(cam.get_active_state(), CameraRigMath.STATE_CONTEST_PARLEY)
	var pos_a: Vector3 = cam.get_active_camera().global_position
	for _j: int in range(25):
		cam.step_camera(0.05)
	var pos_b: Vector3 = cam.get_active_camera().global_position
	var sway_delta: float = pos_a.distance_to(pos_b)
	assert_gt(sway_delta, 0.0005, "Contest_Parley must apply subtle organic breathing sway")
	assert_lt(sway_delta, 0.05, "Contest_Parley breathing sway must remain subtle (~0.015m amplitude)")

	# 3. ReplayContract.evaluate_m1_assertions() passes valid summary & catches failure
	var valid_summary: Dictionary = {
		"ridge_camera_state": "RIDGE_VISTA",
		"ridge_yaw_drift_deg": 0.0,
		"ridge_sky_cliff_ratio": 0.675,
		"all_three_clues_logged": true,
		"threshold_recovery_sec": 6.5,
		"failure_clue_kept": true,
		"recovery_chilled_active": true,
		"recovery_cord_refunded": true,
		"hearth_craft_mastered": true,
		"hearth_cleared_chilled": true,
		"quick_bookmark_width_ratio": 0.223,
		"fireside_plan_linked": true,
		"lower_rim_surface_at_peak": "SURGE_FLOODED",
		"upper_shelf_surface_at_peak": "DRY_BASALT",
		"forgiveness_tier_after_expiry": 2,
		"shockwave_evaded": true,
		"glamour_preserved_after_backlash": true,
		"domain_resolved": true,
		"resolved_milestone_saved": true,
		"resolved_state": "RESOLVED_GLEN",
	}
	var m1_results: Array[ReplayContract.AssertionResult] = ReplayContract.evaluate_m1_assertions(valid_summary)
	assert_eq(m1_results.size(), 10)
	assert_true(ReplayContract.all_passed(m1_results), "Valid M1 summary must pass all 10 Layer 2 contract assertions")

	var broken_summary: Dictionary = valid_summary.duplicate()
	broken_summary["lower_rim_surface_at_peak"] = "DRY_BASALT"
	assert_false(ReplayContract.all_passed(ReplayContract.evaluate_m1_assertions(broken_summary)))


func test_post_rope_harp_peeks_unbinding_song_and_resolves_kelpie_without_lockout() -> void:
	var packed: Resource = load(LOCH_MOR_SCENE_PATH)
	assert_true(packed is PackedScene)
	var domain: LochMorDomain = (packed as PackedScene).instantiate() as LochMorDomain
	add_child_autofree(domain)

	# Simulate post-Parley & post-Craft state: both motifs unlocked, Calling Song active, Waxed Cord on belt
	var _u1: bool = WorldState.unlock_motif(&"motif_loch_mor_calling")
	var _u2: bool = WorldState.unlock_motif(&"motif_loch_mor_unbinding")
	WorldState.set_active_song(&"motif_loch_mor_calling")
	var _c: int = WorldState.add_item(&"rowan_ash_waxed_cord", 1)
	WorldState.set_belt_tool(&"rowan_ash_waxed_cord")

	# Position player on Lower Basalt Rim (dry basalt, within 6.5m of Kelpie lull approach)
	domain.player.global_position = Vector3(93.5, 0.72, 10.0)
	var dry_res: SurfaceQueryResult = SurfaceQueryResult.new()
	dry_res.surface_id = &"DRY_BASALT"
	domain.player.current_surface = dry_res

	var fsm: MythEncounterFSM = domain.kelpie_controller.fsm
	# 1. Play Calling Song via real InputRouter -> BracedInstrumentController
	InputRouter.process_action_state(&"instrument_ready", true)
	assert_false(domain.folio_controller.quick_bookmark.is_tucked, "Holding Q must peek Quick Bookmark before encounter")
	_play_strum(domain, Vector2(0.0, -1.0), 0.08)  # North Tap
	_play_strum(domain, Vector2(1.0, 0.0), 0.08)   # East Tap
	_play_strum(domain, Vector2(0.0, 1.0), 0.42)   # South Hold
	_play_strum(domain, Vector2(-1.0, 0.0), 0.08)  # West Tap
	InputRouter.process_action_state(&"instrument_ready", false)
	InputRouter.step_timers(0.12)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_CALLING_RITE, "Calling Song must start CALLING_RITE")

	# 2. Advance CALLING_RITE -> SURGE_WAVE -> LULL_APPROACH
	fsm.step(MythEncounterFSM.CALLING_RITE_DURATION_SEC + 0.05)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_SURGE_WAVE)
	fsm.step(fsm.get_surge_duration_sec() + 0.05)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_LULL_APPROACH)
	assert_true(WorldState.is_in_hazard, "Active Kelpie encounter sets WorldState.is_in_hazard")

	# 3. Click LMB (primary_action_rt) to rope the Kelpie
	InputRouter.process_action_state(&"primary_action_rt", true)
	InputRouter.process_action_state(&"primary_action_rt", false)
	assert_eq(fsm.current_state, MythEncounterFSM.STATE_GLAMOUR_BROKEN_OPENING, "LMB in LULL_APPROACH must rope Kelpie")
	assert_eq(
		WorldState.active_song_id,
		&"motif_loch_mor_unbinding",
		"Breaking Kelpie glamour must auto-focus Unbinding Song as active song"
	)

	# 4. Even if player opened Full Folio (J) to check the song, bracing harp (Q) must auto-close Full Folio,
	# peek Quick Bookmark showing Unbinding Song despite active hazard, and accept LMB strums cleanly!
	InputRouter.set_folio_full_open(true)
	assert_true(InputRouter.is_folio_full_open)
	InputRouter.process_action_state(&"instrument_ready", true)
	assert_false(InputRouter.is_folio_full_open, "Bracing harp (Q) must auto-close Full Folio so LMB strums are never blocked")
	assert_false(
		domain.folio_controller.quick_bookmark.is_tucked,
		"Quick Bookmark must peek on Q/LB even during active Kelpie hazard so Unbinding Song diamonds stay visible"
	)
	assert_eq(domain.folio_controller.quick_bookmark.song_title_label.text, "Unbinding Song")

	# 5. Play Unbinding Song (North·Hold, West·Tap, South·Tap, East·Hold) via LMB -> RESOLVED_GLEN
	_play_strum(domain, Vector2(0.0, -1.0), 0.42)  # North Hold
	_play_strum(domain, Vector2(-1.0, 0.0), 0.08)  # West Tap
	_play_strum(domain, Vector2(0.0, 1.0), 0.08)   # South Tap
	_play_strum(domain, Vector2(1.0, 0.0), 0.42)   # East Hold
	InputRouter.process_action_state(&"instrument_ready", false)

	assert_eq(fsm.current_state, MythEncounterFSM.STATE_RESOLVED_GLEN, "Unbinding Song after roping Kelpie must resolve Loch Mór")
	assert_true(WorldState.is_domain_resolved(&"loch_mor"))


func _play_strum(domain: LochMorDomain, dir_vec: Vector2, hold_sec: float) -> void:
	InputRouter.set_replay_mode(true)
	InputRouter.set_virtual_move(dir_vec)
	domain.instrument_controller.advance_clock(0.35)
	InputRouter.process_action_state(&"primary_action_rt", true)
	InputRouter.step_timers(hold_sec)
	domain.instrument_controller.advance_clock(hold_sec)
	InputRouter.process_action_state(&"primary_action_rt", false)
	InputRouter.set_replay_mode(false)
