extends GutTest

var _provider: SurfaceQueryProvider = null


func before_each() -> void:
	WorldState.reset_for_test()
	InputRouter.reset_for_test()
	_provider = SurfaceQueryProvider.new()
	_provider.load_surface_profiles()


func after_each() -> void:
	if _provider != null:
		_provider.free()
		_provider = null
	InputRouter.reset_for_test()
	WorldState.reset_for_test()


func test_dry_basalt_start_and_pivot_resolve_within_120ms() -> void:
	var dry: SurfaceProfile = _provider.get_profile(&"DRY_BASALT")
	var dt: float = 1.0 / 60.0

	# Start from rest to Walk (3.2 m/s) and Brisk (4.6 m/s) in <= 120ms (7 ticks = 116.7ms)
	var vel: Vector3 = Vector3.ZERO
	for _i: int in range(7):
		vel = LocomotionMath.step_ground_velocity(vel, Vector3.FORWARD, LocomotionMath.SPEED_BRISK, dry, Vector3.UP, 0.0, Vector3.ZERO, dt)
	assert_almost_eq(vel.length(), LocomotionMath.SPEED_BRISK, 0.05, "DRY_BASALT must reach Brisk speed within 120ms")

	# 180-degree pivot from +4.6 m/s to -4.6 m/s within 120ms (7 ticks = 116.7ms)
	var pivot_vel: Vector3 = Vector3(0.0, 0.0, -LocomotionMath.SPEED_BRISK)
	for _i: int in range(7):
		pivot_vel = LocomotionMath.step_ground_velocity(pivot_vel, Vector3.BACK, LocomotionMath.SPEED_BRISK, dry, Vector3.UP, 0.0, Vector3.ZERO, dt)
	assert_almost_eq(pivot_vel.z, LocomotionMath.SPEED_BRISK, 0.05, "DRY_BASALT 180-deg pivot must complete within 120ms")


func test_stride_gears_gaze_creep_braced_halt_and_mire_sprint_suppression() -> void:
	var dry: SurfaceProfile = _provider.get_profile(&"DRY_BASALT")
	var mire: SurfaceProfile = _provider.get_profile(&"MIRE_MARGIN")

	assert_almost_eq(LocomotionMath.compute_target_speed(InputRouter.StrideGear.STROLL, false, false, false, InputRouter.Modality.KBM, 1.0, dry, 1.0), 1.5, 0.001)
	assert_almost_eq(LocomotionMath.compute_target_speed(InputRouter.StrideGear.WALK, false, false, false, InputRouter.Modality.KBM, 1.0, dry, 1.0), 3.2, 0.001)
	assert_almost_eq(LocomotionMath.compute_target_speed(InputRouter.StrideGear.BRISK, false, false, false, InputRouter.Modality.KBM, 1.0, dry, 1.0), 4.6, 0.001)
	assert_almost_eq(LocomotionMath.compute_target_speed(InputRouter.StrideGear.WALK, true, false, false, InputRouter.Modality.KBM, 1.0, dry, 1.0), 6.2, 0.001)

	# Gamepad sprint requires stick > 0.5
	assert_false(LocomotionMath.is_sprint_allowed(&"DRY_BASALT", false, false, InputRouter.Modality.GAMEPAD, 0.45))
	assert_true(LocomotionMath.is_sprint_allowed(&"DRY_BASALT", false, false, InputRouter.Modality.GAMEPAD, 0.75))

	# Sprint suppressed on MIRE_MARGIN / SURGE_FLOODED / LETHAL_BOG_TARN
	assert_false(LocomotionMath.is_sprint_allowed(&"MIRE_MARGIN", false, false, InputRouter.Modality.KBM, 1.0))
	assert_false(LocomotionMath.is_sprint_allowed(&"SURGE_FLOODED", false, false, InputRouter.Modality.KBM, 1.0))
	assert_false(LocomotionMath.is_sprint_allowed(&"LETHAL_BOG_TARN", false, false, InputRouter.Modality.KBM, 1.0))
	var mire_speed: float = LocomotionMath.compute_target_speed(InputRouter.StrideGear.WALK, true, false, false, InputRouter.Modality.KBM, 1.0, mire, 1.0)
	assert_almost_eq(mire_speed, 3.2 * 0.48, 0.01, "Sprint must be suppressed in MIRE_MARGIN")

	# Gaze Creep <= 1.1 m/s (<= 35% of Walk)
	var gaze_speed: float = LocomotionMath.compute_target_speed(InputRouter.StrideGear.BRISK, true, true, false, InputRouter.Modality.KBM, 1.0, dry, 1.0)
	assert_lte(gaze_speed, 1.101)

	# Braced halt = 0.0 m/s
	var braced_speed: float = LocomotionMath.compute_target_speed(InputRouter.StrideGear.BRISK, true, false, true, InputRouter.Modality.KBM, 1.0, dry, 1.0)
	assert_almost_eq(braced_speed, 0.0, 0.001, "Braced Instrument Mode must halt locomotion to 0 m/s")


func test_loose_scree_slips_above_22_deg_and_is_counter_steerable() -> void:
	var scree: SurfaceProfile = _provider.get_profile(&"LOOSE_SCREE")
	var dt: float = 1.0 / 60.0

	# Below threshold (18 deg): no downhill slip when idle
	var gentle_normal: Vector3 = Vector3(-sin(deg_to_rad(18.0)), cos(deg_to_rad(18.0)), 0.0)
	var gentle_vel: Vector3 = Vector3.ZERO
	for _i: int in range(30):
		gentle_vel = LocomotionMath.step_ground_velocity(gentle_vel, Vector3.ZERO, 0.0, scree, gentle_normal, 18.0, Vector3.ZERO, dt)
	assert_almost_eq(gentle_vel.length(), 0.0, 0.001, "Scree <= 22 deg must not slide downhill")

	# Above threshold (28 deg, downhill = -X): idle slides noticeably in -X
	var steep_normal: Vector3 = Vector3(-sin(deg_to_rad(28.0)), cos(deg_to_rad(28.0)), 0.0)
	var idle_vel: Vector3 = Vector3.ZERO
	for _i: int in range(30):
		idle_vel = LocomotionMath.step_ground_velocity(idle_vel, Vector3.ZERO, 0.0, scree, steep_normal, 28.0, Vector3.ZERO, dt)
	assert_lt(idle_vel.x, -0.35, "Scree > 22 deg must apply downhill slip")

	# Counter-steering diagonally across slope (+Z + slight +X uphill) arrests downhill -X drift
	var counter_dir: Vector3 = Vector3(0.45, 0.0, 0.90).normalized()
	var target_walk: float = LocomotionMath.SPEED_WALK * scree.speed_multiplier
	var counter_vel: Vector3 = idle_vel
	for _i: int in range(30):
		counter_vel = LocomotionMath.step_ground_velocity(counter_vel, counter_dir, target_walk, scree, steep_normal, 28.0, Vector3.ZERO, dt)
	assert_gt(counter_vel.x, 0.0, "Diagonal cross-slope counter-steering must arrest downhill slip cleanly")
	assert_gt(counter_vel.z, 1.5, "Cross-slope travel must remain responsive on scree")


func test_mantle_height_bounds_buffer_and_rejections() -> void:
	assert_false(LocomotionMath.is_mantle_height_valid(0.45, true, false, true), "0.45m belongs to auto-step, not Mantle")
	assert_true(LocomotionMath.is_mantle_height_valid(0.60, true, false, true))
	assert_true(LocomotionMath.is_mantle_height_valid(2.20, true, false, true))
	assert_false(LocomotionMath.is_mantle_height_valid(2.60, true, false, true), "2.60m must be rejected (> 2.2m)")
	assert_false(LocomotionMath.is_mantle_height_valid(1.00, false, false, true), "Untagged wall must be rejected")
	assert_false(LocomotionMath.is_mantle_height_valid(1.00, true, true, true), "Submerged wet ledge must be rejected")
	assert_false(LocomotionMath.is_mantle_height_valid(1.00, true, false, false), "Blocked headroom must be rejected")


func test_cliff_lip_brake_gears_parallel_strafe_and_350ms_override() -> void:
	assert_true(LocomotionMath.is_cliff_brake_eligible(InputRouter.StrideGear.STROLL, false, false, false))
	assert_true(LocomotionMath.is_cliff_brake_eligible(InputRouter.StrideGear.WALK, false, false, false))
	assert_true(LocomotionMath.is_cliff_brake_eligible(InputRouter.StrideGear.BRISK, false, true, false), "Gaze Creep enables cliff-lip brake")
	assert_false(LocomotionMath.is_cliff_brake_eligible(InputRouter.StrideGear.BRISK, false, false, false))
	assert_false(LocomotionMath.is_cliff_brake_eligible(InputRouter.StrideGear.WALK, true, false, false))
	assert_false(LocomotionMath.is_cliff_brake_eligible(InputRouter.StrideGear.WALK, false, false, true))

	# Moving diagonally toward +X cliff edge (+2.0 X outward, +1.5 Z parallel): brake stops +X while keeping +Z strafe
	var desired: Vector3 = Vector3(2.0, 0.0, 1.5)
	var res1: LocomotionMath.CliffBrakeResult = LocomotionMath.apply_cliff_lip_brake(desired, Vector3.RIGHT, true, 0.0, 0.15)
	assert_true(res1.is_braking)
	assert_almost_eq(res1.velocity.x, 0.0, 0.001, "Outward cliff velocity must be clamped while braking")
	assert_almost_eq(res1.velocity.z, 1.5, 0.001, "Parallel strafe along cliff lip must remain unobstructed")

	# Holding intentional push past 0.35s yields cleanly
	var res2: LocomotionMath.CliffBrakeResult = LocomotionMath.apply_cliff_lip_brake(desired, Vector3.RIGHT, true, 0.30, 0.10)
	assert_false(res2.is_braking, "Sustained push > 0.35s must override cliff-lip brake")
	assert_almost_eq(res2.velocity.x, 2.0, 0.001)


func test_evade_distance_scales_down_45_percent_in_wet_peat_and_mire() -> void:
	var dry: SurfaceProfile = _provider.get_profile(&"DRY_BASALT")
	var peat: SurfaceProfile = _provider.get_profile(&"WET_PEAT")
	var mire: SurfaceProfile = _provider.get_profile(&"MIRE_MARGIN")

	var dry_dist: float = LocomotionMath.compute_evade_distance(dry)
	var peat_dist: float = LocomotionMath.compute_evade_distance(peat)
	var mire_dist: float = LocomotionMath.compute_evade_distance(mire)

	assert_almost_eq(dry_dist, 2.20, 0.001)
	assert_almost_eq(peat_dist, 2.20 * 0.55, 0.01, "WET_PEAT must scale Evade distance down by 45%")
	assert_almost_eq(mire_dist, 2.20 * 0.55, 0.01, "MIRE_MARGIN must scale Evade distance down by 45%")


func test_live_physics_auto_step_climbs_030m_and_045m_but_blocks_060m() -> void:
	var packed: PackedScene = load("res://scenes/m0_greybox_hill/m0_greybox_hill.tscn") as PackedScene
	var hill: Node3D = packed.instantiate() as Node3D
	add_child_autofree(hill)
	var player: PlayerController = hill.get_node("PlayerGreybox") as PlayerController

	InputRouter.set_replay_mode(true)
	InputRouter.set_virtual_stride_gear(InputRouter.StrideGear.WALK)
	InputRouter.set_virtual_move(Vector2(0.0, -1.0)) # Walk north (-Z)

	# Wait 2 physics frames for physics space registration
	await wait_physics_frames(2)

	# 1. Curb_030m is at x=-4.0, z=-5.5 (south face at z=-4.75, top y=0.30)
	player.global_position = Vector3(-4.0, 0.02, -3.5)
	player.velocity = Vector3.ZERO
	await wait_physics_frames(35)
	assert_almost_eq(player.global_position.y, 0.30, 0.05, "Player must auto-step smoothly onto 0.30m curb")

	# 2. Curb_045m is at x=-0.5, z=-5.5 (south face at z=-4.75, top y=0.45)
	player.global_position = Vector3(-0.5, 0.02, -3.5)
	player.velocity = Vector3.ZERO
	await wait_physics_frames(35)
	assert_almost_eq(player.global_position.y, 0.45, 0.05, "Player must auto-step smoothly onto 0.45m curb")

	# 3. Ledge_060m is at x=-6.5, z=-12.5 (south face at z=-11.3, top y=0.60) -> must NOT auto-step
	player.global_position = Vector3(-6.5, 0.02, -10.2)
	player.velocity = Vector3.ZERO
	await wait_physics_frames(35)
	assert_lt(player.global_position.y, 0.10, "0.60m ledge must NOT auto-step or auto-mantle without explicit button press")

