extends GutTest

const PLAYER_SCENE_PATH: String = "res://scenes/player/player_greybox.tscn"


func test_pelvis_drop_lowers_to_downhill_foot_and_clamps_safely() -> void:
	assert_almost_eq(WayfarerFootGroundingModifier.solve_pelvis_drop(0.0, 0.0), 0.0, 0.0001)
	assert_almost_eq(WayfarerFootGroundingModifier.solve_pelvis_drop(-0.18, 0.05), -0.18, 0.0001)
	assert_almost_eq(WayfarerFootGroundingModifier.solve_pelvis_drop(0.12, 0.04), 0.0, 0.0001)
	assert_almost_eq(
		WayfarerFootGroundingModifier.solve_pelvis_drop(-1.40, 0.0, 0.28),
		-0.28,
		0.0001,
		"Cliff edge must clamp pelvis drop to -max_drop_m"
	)


func test_two_bone_ik_preserves_exact_bone_lengths_and_forward_knee_pole() -> void:
	var hip: Vector3 = Vector3(0.10, 0.83, 0.0)
	var target: Vector3 = Vector3(0.10, 0.28, 0.04)
	var thigh_len: float = 0.345
	var shin_len: float = 0.345
	var knee: Vector3 = WayfarerFootGroundingModifier.solve_two_bone_knee_position(
		hip, target, thigh_len, shin_len, Vector3(0.0, 0.0, 1.0)
	)
	assert_almost_eq(hip.distance_to(knee), thigh_len, 0.002, "Thigh segment length must stay exact")
	assert_almost_eq(knee.distance_to(target), shin_len, 0.002, "Shin segment length must reach ankle target")
	assert_gt(knee.z, hip.z + 0.05, "Knee must bend anatomically forward along +Z pole, never backwards")

	# Over-reach target must clamp softly below full extension (zero knee hyperextension pop)
	var far_target: Vector3 = Vector3(0.10, -0.80, 0.0)
	var knee_far: Vector3 = WayfarerFootGroundingModifier.solve_two_bone_knee_position(
		hip, far_target, thigh_len, shin_len, Vector3(0.0, 0.0, 1.0), 0.992
	)
	assert_almost_eq(hip.distance_to(knee_far), thigh_len, 0.002)
	assert_gt(knee_far.z, hip.z, "Soft-clamped extension must still keep forward knee micro-bend")


func test_ankle_normal_tilt_clamps_steep_slopes_and_foot_plant_weight_eases_swing() -> void:
	var scree_normal: Vector3 = Vector3(0.0, cos(deg_to_rad(22.5)), sin(deg_to_rad(22.5))).normalized()
	var scree_q: Quaternion = WayfarerFootGroundingModifier.compute_clamped_normal_tilt(scree_normal, 26.0)
	var scree_angle_deg: float = rad_to_deg(scree_q.get_angle())
	assert_almost_eq(scree_angle_deg, 22.5, 0.5, "22.5-deg scree slope must align ankle accurately")

	var cliff_normal: Vector3 = Vector3(0.0, cos(deg_to_rad(65.0)), sin(deg_to_rad(65.0))).normalized()
	var cliff_q: Quaternion = WayfarerFootGroundingModifier.compute_clamped_normal_tilt(cliff_normal, 26.0)
	assert_almost_eq(rad_to_deg(cliff_q.get_angle()), 26.0, 0.5, "Steep cliff edges must clamp ankle tilt at 26 deg")

	assert_almost_eq(WayfarerFootGroundingModifier.compute_foot_plant_weight(0.0), 1.0, 0.001)
	assert_almost_eq(WayfarerFootGroundingModifier.compute_foot_plant_weight(0.02), 1.0, 0.001)
	var mid_w: float = WayfarerFootGroundingModifier.compute_foot_plant_weight(0.08)
	assert_gt(mid_w, 0.1)
	assert_lt(mid_w, 0.9)
	assert_almost_eq(WayfarerFootGroundingModifier.compute_foot_plant_weight(0.16), 0.0, 0.001)


func test_wayfarer_scene_mounts_standing_idle_walking_running_and_foot_ik_modifier() -> void:
	var packed: Resource = load(PLAYER_SCENE_PATH)
	assert_true(packed is PackedScene)
	var player: PlayerController = (packed as PackedScene).instantiate() as PlayerController
	add_child_autofree(player)

	var wayfarer_root: Node3D = player.get_node_or_null("VisualRig/TorsoPivot/WayfarerCloakMesh") as Node3D
	assert_not_null(wayfarer_root, "WayfarerCloakMesh must mount cleanly")

	var ap: AnimationPlayer = GlbAssetKit.find_animation_player(wayfarer_root)
	assert_not_null(ap, "WayfarerCloakMesh must expose AnimationPlayer")
	if ap != null:
		assert_true(ap.has_animation(&"StandingIdle"), "Must synthesize planted StandingIdle clip")
		assert_true(ap.has_animation(&"Walking"), "Must bundle Mixamo Walking clip")
		assert_true(ap.has_animation(&"Running"), "Must bundle Mixamo Running clip for trail-running")
		assert_eq(ap.current_animation, "StandingIdle", "Stationary Wayfarer must start in planted StandingIdle")

	var skel: Skeleton3D = GlbAssetKit.find_skeleton(wayfarer_root)
	assert_not_null(skel, "WayfarerCloakMesh must expose 28-bone Skeleton3D")
	if skel != null:
		var ik_mod: WayfarerFootGroundingModifier = skel.get_node_or_null("WayfarerFootGroundingModifier") as WayfarerFootGroundingModifier
		assert_not_null(ik_mod, "Skeleton3D must host WayfarerFootGroundingModifier")
