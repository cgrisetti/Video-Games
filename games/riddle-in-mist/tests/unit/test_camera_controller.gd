extends GutTest


func before_each() -> void:
	WorldState.reset_for_test()
	InputRouter.reset_for_test()


func after_each() -> void:
	InputRouter.reset_for_test()
	WorldState.reset_for_test()


func test_strict_six_level_camera_priority_resolution() -> void:
	assert_eq(CameraRigMath.resolve_highest_state(true, true, true, true, true), CameraRigMath.STATE_CONTEST_HAZARD)
	assert_eq(CameraRigMath.resolve_highest_state(false, true, true, true, true), CameraRigMath.STATE_CONTEST_PARLEY)
	assert_eq(CameraRigMath.resolve_highest_state(false, false, true, true, true), CameraRigMath.STATE_LISTENING_GAZE)
	assert_eq(CameraRigMath.resolve_highest_state(false, false, false, true, true), CameraRigMath.STATE_HEARTH_INTERIOR)
	assert_eq(CameraRigMath.resolve_highest_state(false, false, false, false, true), CameraRigMath.STATE_RIDGE_VISTA)
	assert_eq(CameraRigMath.resolve_highest_state(false, false, false, false, false), CameraRigMath.STATE_WAYFARER_OTS)


func test_critically_damped_springs_converge_with_zero_overshoot() -> void:
	var sf: CameraRigMath.SpringFloat = CameraRigMath.SpringFloat.new(70.0)
	var dt: float = 1.0 / 60.0
	var max_reached: float = 70.0
	var min_reached: float = 70.0

	# Blend 70 -> 48 over smooth_time 0.45s (within 0.35-0.60s)
	for _i: int in range(60):
		var v: float = CameraRigMath.step_spring_float(sf, 48.0, 0.45, dt)
		max_reached = maxf(max_reached, v)
		min_reached = minf(min_reached, v)
		assert_gte(v, 48.0 - 0.0001, "Critically damped float spring must never overshoot target")
	assert_almost_eq(sf.value, 48.0, 0.25, "Float spring must converge smoothly within 1.0s")

	# Vec3 spring 0 -> (1, 2, 3) with zero overshoot on any component
	var sv: CameraRigMath.SpringVec3 = CameraRigMath.SpringVec3.new(Vector3.ZERO)
	var target_v: Vector3 = Vector3(1.0, 2.0, 3.0)
	for _i: int in range(60):
		var v3: Vector3 = CameraRigMath.step_spring_vec3(sv, target_v, 0.45, dt)
		assert_lte(v3.x, 1.0001)
		assert_lte(v3.y, 2.0001)
		assert_lte(v3.z, 3.0001)
	assert_almost_eq(sv.value.x, 1.0, 0.02)
	assert_almost_eq(sv.value.y, 2.0, 0.04)
	assert_almost_eq(sv.value.z, 3.0, 0.06)


func test_ridge_vista_hysteresis_400ms_enter_1200ms_hold_and_zero_yaw_hijack() -> void:
	var hyst: CameraRigMath.RidgeVistaHysteresis = CameraRigMath.RidgeVistaHysteresis.new()
	var dt: float = 0.05

	# 0.35s open horizon -> not yet active
	for _i: int in range(7):
		assert_false(hyst.step(true, false, dt))
	# At 0.40s -> activates
	assert_true(hyst.step(true, false, dt), "Ridge_Vista must enter after 0.4s open horizon")

	# Drop probe -> holds for full 1.2s minimum hysteresis
	for _i: int in range(23):
		assert_true(hyst.step(false, false, dt), "Ridge_Vista must hold during 1.2s hysteresis window")
	# At 1.20s -> exits cleanly
	assert_false(hyst.step(false, false, dt), "Ridge_Vista must exit after 1.2s hold expires")

	# Verify CameraController NEVER hijacks horizontal yaw on VistaVolume entry
	var cam: CameraController = CameraController.new()
	cam.enable_horizon_probes = false
	add_child_autofree(cam)
	cam.yaw_rad = 1.234
	InputRouter.set_replay_mode(true)
	cam.set_vista_volume_entered(true)
	for _i: int in range(30):
		cam.step_camera(1.0 / 60.0)
	assert_eq(cam.get_active_state(), CameraRigMath.STATE_RIDGE_VISTA)
	assert_almost_eq(cam.get_movement_yaw(), 1.234, 0.0001, "Ridge_Vista must NEVER hijack horizontal yaw")


func test_contest_hazard_pullback_20_percent_and_live_look_override() -> void:
	var cam: CameraController = CameraController.new()
	cam.enable_horizon_probes = false
	add_child_autofree(cam)
	InputRouter.set_replay_mode(true)
	cam.yaw_rad = 0.0

	# Focus point to the right (+X -> desired yaw = -PI/2)
	cam.set_contest_hazard(true, Vector3(10.0, 0.0, 0.0))
	for _i: int in range(60):
		cam.step_camera(1.0 / 60.0)

	assert_eq(cam.get_active_state(), CameraRigMath.STATE_CONTEST_HAZARD)
	# Wayfarer OTS arm is 3.80m -> ~20% pullback is 4.56m
	assert_almost_eq(cam.get_effective_arm_length(), 4.56, 0.08, "Contest_Hazard must pull back ~20% from Wayfarer_OTS")
	assert_lt(cam.get_movement_yaw(), -0.2, "Idle Contest_Hazard should gently soft-tether toward focus_pos")

	# Live player look override MUST immediately win over soft focus-tether
	var yaw_before: float = cam.get_movement_yaw()
	InputRouter.set_virtual_look_delta(Vector2(-0.25, 0.0)) # look left (+yaw)
	cam.step_camera(1.0 / 60.0)
	assert_almost_eq(cam.get_movement_yaw(), yaw_before + 0.25, 0.001, "Live player look input must immediately override focus-tether")


func test_dither_alpha_curve_below_65cm() -> void:
	assert_almost_eq(CameraRigMath.compute_dither_alpha(1.20), 1.0, 0.001)
	assert_almost_eq(CameraRigMath.compute_dither_alpha(0.65), 1.0, 0.001)
	assert_almost_eq(CameraRigMath.compute_dither_alpha(0.475), 0.5, 0.001)
	assert_almost_eq(CameraRigMath.compute_dither_alpha(0.30), 0.0, 0.001)
	assert_almost_eq(CameraRigMath.compute_dither_alpha(0.15), 0.0, 0.001)


func test_collision_arm_pulls_in_instantaneously_and_eases_out_smoothly() -> void:
	var arm: CameraRigMath.SpringFloat = CameraRigMath.SpringFloat.new(3.80)
	var dt: float = 1.0 / 60.0

	# Occlusion at 0.50m pulls in instantaneously on frame 1
	var pulled: float = CameraRigMath.step_collision_arm(arm, 3.80, 0.50, dt)
	assert_almost_eq(pulled, 0.50, 0.001, "Collision pull-in must be instantaneous")

	# Occlusion clears -> frame 1 must NOT snap back to 3.80m (eases smoothly over 0.45s)
	var frame1: float = CameraRigMath.step_collision_arm(arm, 3.80, 3.80, dt)
	assert_lt(frame1, 0.85, "Collision recovery must ease out smoothly rather than pumping")
	for _i: int in range(45):
		var _v: float = CameraRigMath.step_collision_arm(arm, 3.80, 3.80, dt)
	assert_almost_eq(arm.value, 3.80, 0.12, "Collision recovery must smoothly reach desired arm length")


func test_m0_greybox_hill_hosts_m03_camera_volumes_depth_fog_and_clues() -> void:
	var packed: PackedScene = load("res://scenes/m0_greybox_hill/m0_greybox_hill.tscn") as PackedScene
	var hill: Node3D = packed.instantiate() as Node3D
	add_child_autofree(hill)

	var env_node: WorldEnvironment = hill.get_node("WorldEnvironment") as WorldEnvironment
	assert_true(env_node.environment.fog_enabled)
	assert_eq(env_node.environment.fog_mode, Environment.FOG_MODE_DEPTH, "Depth fog mode must be FOG_MODE_DEPTH")
	assert_false(env_node.environment.volumetric_fog_enabled, "M2 volumetric fog stays strictly out of M0.3")

	var vista: Node = hill.get_node_or_null("DomainCell/RidgeOverlookZone/RidgeVistaVolume")
	var hearth_vol: Node = hill.get_node_or_null("DomainCell/CroftAndHazardZone/MockCroftShell/HearthInteriorVolume")
	var clue1: Node = hill.get_node_or_null("DomainCell/ClueAnchors/ClueAnchor_WhiteStoneRing")
	var clue2: Node = hill.get_node_or_null("DomainCell/ClueAnchors/ClueAnchor_TarnRipples")
	var player: PlayerController = hill.get_node("PlayerGreybox") as PlayerController

	assert_true(vista is VistaVolume)
	assert_true(hearth_vol is HearthInteriorVolume)
	assert_true(clue1 is ClueAnchor)
	assert_true(clue2 is ClueAnchor)
	assert_not_null(player.camera_controller)
	assert_not_null(player.listening_gaze)


func test_croft_threshold_engages_hearth_interior_and_wall_compression_triggers_dither() -> void:
	var packed: PackedScene = load("res://scenes/m0_greybox_hill/m0_greybox_hill.tscn") as PackedScene
	var hill: Node3D = packed.instantiate() as Node3D
	add_child_autofree(hill)
	var player: PlayerController = hill.get_node("PlayerGreybox") as PlayerController
	var cam: CameraController = player.camera_controller

	InputRouter.set_replay_mode(true)
	# Stand right at the doorway threshold (x = -10.8, z = 2.0) -> HearthInteriorVolume pre-engages
	player.global_position = Vector3(-10.8, 0.02, 2.0)
	await wait_physics_frames(10)
	assert_eq(cam.get_active_state(), CameraRigMath.STATE_HEARTH_INTERIOR, "Hearth_Interior should lead-in at the croft doorway threshold")

	# Back near the interior west wall (wall inner face at x = -15.85), look east (+X -> yaw = -PI/2) so camera arm hits west wall
	player.global_position = Vector3(-15.35, 0.02, 2.0)
	cam.yaw_rad = -PI * 0.5
	cam.pitch_rad = 0.0
	await wait_physics_frames(15)
	assert_lt(cam.get_effective_arm_length(), 0.65, "Backing against interior croft wall must compress camera arm below 0.65m")
	assert_lt(cam.get_dither_alpha(), 0.99, "Arm < 0.65m inside croft must activate player dither fade")
	assert_gt(cam.get_active_camera().global_position.x, -15.85, "Camera must stay cleanly inside west croft wall without clipping")

