extends GutTest


func before_each() -> void:
	WorldState.reset_for_test()
	InputRouter.reset_for_test()


func after_each() -> void:
	InputRouter.reset_for_test()
	WorldState.reset_for_test()


func test_two_beat_gaze_continuous_dwell_400ms_then_1200ms() -> void:
	var state: ListeningGaze.GazeSettleState = ListeningGaze.GazeSettleState.new()
	var dt: float = 0.10

	# 0.1s, 0.2s, 0.3s -> silent
	for _i: int in range(3):
		var r: ListeningGaze.GazeStepResult = ListeningGaze.step_gaze_settle(state, true, &"clue_a", false, false, dt)
		assert_false(r.just_settled_beat_one)
		assert_eq(r.just_logged_clue_id, &"")

	# 0.4s -> Beat 1 settles
	var b1: ListeningGaze.GazeStepResult = ListeningGaze.step_gaze_settle(state, true, &"clue_a", false, false, dt)
	assert_true(b1.just_settled_beat_one, "Beat 1 must settle at 0.4s continuous dwell")
	assert_eq(b1.settled_clue_id, &"clue_a")
	assert_eq(b1.just_logged_clue_id, &"")

	# 0.5s .. 1.1s -> holding, not yet logged
	for _i: int in range(7):
		var r_mid: ListeningGaze.GazeStepResult = ListeningGaze.step_gaze_settle(state, true, &"clue_a", false, false, dt)
		assert_false(r_mid.just_settled_beat_one)
		assert_eq(r_mid.just_logged_clue_id, &"")

	# 1.2s -> Beat 2 logs clue
	var b2: ListeningGaze.GazeStepResult = ListeningGaze.step_gaze_settle(state, true, &"clue_a", false, false, dt)
	assert_eq(b2.just_logged_clue_id, &"clue_a", "Beat 2 must log clue at 1.2s continuous dwell")


func test_early_confirm_requires_beat_one_settle() -> void:
	var state: ListeningGaze.GazeSettleState = ListeningGaze.GazeSettleState.new()

	# Confirm at 0.2s (before Beat 1) -> must NOT log clue
	var early: ListeningGaze.GazeStepResult = ListeningGaze.step_gaze_settle(state, true, &"clue_b", false, true, 0.20)
	assert_false(early.just_settled_beat_one)
	assert_eq(early.just_logged_clue_id, &"", "Confirm before Beat 1 (< 0.4s) must NOT log clue")

	# Reach 0.45s (Beat 1 settled) then tap Confirm at 0.55s -> logs immediately
	var b1: ListeningGaze.GazeStepResult = ListeningGaze.step_gaze_settle(state, true, &"clue_b", false, false, 0.25)
	assert_true(b1.just_settled_beat_one)
	var confirmed: ListeningGaze.GazeStepResult = ListeningGaze.step_gaze_settle(state, true, &"clue_b", false, true, 0.10)
	assert_eq(confirmed.just_logged_clue_id, &"clue_b", "Confirm after Beat 1 must log clue immediately")


func test_already_logged_clue_and_looking_away_reset_cleanly() -> void:
	var state: ListeningGaze.GazeSettleState = ListeningGaze.GazeSettleState.new()

	# Already logged clue never triggers Beat 1 or Beat 2
	var dup: ListeningGaze.GazeStepResult = ListeningGaze.step_gaze_settle(state, true, &"clue_done", true, true, 1.5)
	assert_false(dup.just_settled_beat_one)
	assert_eq(dup.just_logged_clue_id, &"")

	# Dwell 0.3s, then look away -> dwell resets cleanly
	var _r1: ListeningGaze.GazeStepResult = ListeningGaze.step_gaze_settle(state, true, &"clue_c", false, false, 0.30)
	var _r_away: ListeningGaze.GazeStepResult = ListeningGaze.step_gaze_settle(state, true, &"", false, false, 0.05)
	assert_almost_eq(state.dwell_sec, 0.0, 0.001)
	assert_false(state.beat_one_settled)

	# Dwell 0.3s again, then release Gaze -> resets cleanly
	var _r2: ListeningGaze.GazeStepResult = ListeningGaze.step_gaze_settle(state, true, &"clue_c", false, false, 0.30)
	var _r_rel: ListeningGaze.GazeStepResult = ListeningGaze.step_gaze_settle(state, false, &"clue_c", false, false, 0.05)
	assert_almost_eq(state.dwell_sec, 0.0, 0.001)


func test_gaze_near_fog_shifts_4_to_6m_while_far_fog_stays_locked() -> void:
	var world_env: WorldEnvironment = WorldEnvironment.new()
	var env: Environment = Environment.new()
	env.fog_enabled = true
	env.fog_mode = Environment.FOG_MODE_DEPTH
	env.fog_depth_begin = 10.0
	env.fog_depth_end = 75.0
	world_env.environment = env
	add_child_autofree(world_env)

	var cam: CameraController = CameraController.new()
	cam.enable_horizon_probes = false
	add_child_autofree(cam)
	cam.set_world_environment(world_env)
	InputRouter.set_replay_mode(true)

	# Engage Listening Gaze and let spring converge
	InputRouter.process_action_state(&"listening_gaze", true)
	for _i: int in range(60):
		cam.step_camera(1.0 / 60.0)

	var delta_begin: float = env.fog_depth_begin - 10.0
	assert_gte(delta_begin, 4.0, "Listening Gaze must shift fog_depth_begin by +4 to +6m")
	assert_lte(delta_begin, 6.0, "Listening Gaze must not exceed +6m near-fog shift")
	assert_almost_eq(env.fog_depth_end, 75.0, 0.001, "Far-fog depth_end must remain strictly unchanged")


func test_gaze_acoustic_25deg_cone_and_bus_ducking_preserve_chilled_lowpass() -> void:
	# 25-degree acoustic cone boost (+3 to +5 dB inside, 0 dB outside or inactive)
	var inside_db: float = ListeningGaze.compute_cone_boost_db(
		Vector3.ZERO,
		Vector3.FORWARD,
		Vector3(2.0, 0.0, -10.0), # ~11.3 deg inside 25 deg cone
		24.0,
		true
	)
	assert_gte(inside_db, 3.0)
	assert_lte(inside_db, 5.0)

	var outside_db: float = ListeningGaze.compute_cone_boost_db(
		Vector3.ZERO,
		Vector3.FORWARD,
		Vector3(10.0, 0.0, -5.0), # ~63 deg outside 25 deg cone
		24.0,
		true
	)
	assert_almost_eq(outside_db, 0.0, 0.001)

	var inactive_db: float = ListeningGaze.compute_cone_boost_db(
		Vector3.ZERO,
		Vector3.FORWARD,
		Vector3(0.0, 0.0, -10.0),
		24.0,
		false
	)
	assert_almost_eq(inactive_db, 0.0, 0.001)

	# M0AudioDirector ducks AmbientWind & Foley by -6 to -9 dB without disturbing ChilledLowPass
	var audio: M0AudioDirector = M0AudioDirector.new()
	add_child_autofree(audio)
	EventBus.chilled_soaked_changed.emit(true)

	var wind_idx: int = AudioServer.get_bus_index(&"AmbientWind")
	var foley_idx: int = AudioServer.get_bus_index(&"Foley")
	assert_true(AudioServer.is_bus_effect_enabled(wind_idx, 0))

	audio.set_gaze_focus_weight(1.0)
	audio.step_gaze_ducking(0.5)
	var wind_db: float = AudioServer.get_bus_volume_db(wind_idx)
	var foley_db: float = AudioServer.get_bus_volume_db(foley_idx)
	assert_lte(wind_db, -6.0)
	assert_gte(wind_db, -9.0)
	assert_lte(foley_db, -6.0)
	assert_gte(foley_db, -9.0)
	assert_true(AudioServer.is_bus_effect_enabled(wind_idx, 0), "Gaze ducking must preserve ChilledLowPass on slot 0")

	# Restore cleanly on Gaze exit
	audio.set_gaze_focus_weight(0.0)
	audio.step_gaze_ducking(0.5)
	assert_almost_eq(AudioServer.get_bus_volume_db(wind_idx), 0.0, 0.01)
	assert_almost_eq(AudioServer.get_bus_volume_db(foley_idx), 0.0, 0.01)
	EventBus.chilled_soaked_changed.emit(false)


func test_clue_anchor_blocks_observation_when_submerged_obscured_or_hidden() -> void:
	var domain: DomainCell = DomainCell.new()
	domain.surge_zone_xz = Rect2(-18.0, 17.8, 36.0, 20.0)
	domain.set_surge_water_height_immediate(-1.5)
	add_child_autofree(domain)

	var anchor: ClueAnchor = ClueAnchor.new()
	anchor.clue_id = &"clue_submerge_test"
	anchor.hide_when_submerged = true
	anchor.observation_height_m = 0.15
	add_child_autofree(anchor)
	anchor.global_position = Vector3(-2.5, 0.0, 21.6)

	assert_true(anchor.is_observable(domain), "Dry visible unobscured clue must be observable")

	# Mechanic obscurity blocks observation
	anchor.set_obscured(true)
	assert_false(anchor.is_observable(domain), "Obscured clue must not be observable")
	anchor.set_obscured(false)
	assert_true(anchor.is_observable(domain))

	# Hidden node blocks observation
	anchor.visible = false
	assert_false(anchor.is_observable(domain), "Hidden clue must not be observable")
	anchor.visible = true

	# Rising surge water above clue observation height blocks observation
	domain.set_surge_water_height_immediate(1.08)
	assert_false(anchor.is_observable(domain), "Submerged clue must not be observable when hide_when_submerged=true")

	# Water-surface anomalies opting out of hide_when_submerged remain observable
	anchor.hide_when_submerged = false
	assert_true(anchor.is_observable(domain))

