class_name CameraController
extends Node3D

## Single active spring-damped priority Camera3D rig (ADR-008, SPEC.md §4, TECH_DESIGN.md §3.2).
## Sole consumer of InputRouter.consume_look_delta(). Resolves strict 6-level priority stack,
## anti-pumping sphere-cast collision, < 0.65m dither fade, and depth-fog near-plane shift.

const COLLISION_MASK: int = 17 # WORLD_GEOMETRY (1) | CAMERA_OCCLUDER (16)
const FLOOR_MASK: int = 3 # WORLD_GEOMETRY (1) | SURFACE_MESH (2)
const SPHERE_CAST_RADIUS: float = 0.22
const MIN_ARM_LENGTH: float = 0.18
const MIN_PITCH_RAD: float = deg_to_rad(-55.0)
const MAX_PITCH_RAD: float = deg_to_rad(65.0)


class _StatePreset:
	var pivot_offset: Vector3 = Vector3(0.42, 1.52, 0.0)
	var arm_length: float = 3.8
	var pitch_bias_deg: float = 0.0
	var fov_deg: float = 70.0
	var near_fog_delta: float = 0.0
	var smooth_time: float = 0.42

	func _init(
		p_pivot: Vector3,
		p_arm: float,
		p_pitch_bias: float,
		p_fov: float,
		p_fog_delta: float,
		p_smooth: float
	) -> void:
		pivot_offset = p_pivot
		arm_length = p_arm
		pitch_bias_deg = p_pitch_bias
		fov_deg = p_fov
		near_fog_delta = p_fog_delta
		smooth_time = p_smooth


@export var world_environment_path: NodePath = NodePath("")
@export var enable_horizon_probes: bool = true

var yaw_rad: float = 0.0
var pitch_rad: float = deg_to_rad(-10.0)

var _active_state: StringName = CameraRigMath.STATE_WAYFARER_OTS
var _presets: Dictionary[StringName, _StatePreset] = {}
var _hysteresis: CameraRigMath.RidgeVistaHysteresis = CameraRigMath.RidgeVistaHysteresis.new()

var _pivot_spring: CameraRigMath.SpringVec3 = CameraRigMath.SpringVec3.new(Vector3(0.42, 1.52, 0.0))
var _desired_arm_spring: CameraRigMath.SpringFloat = CameraRigMath.SpringFloat.new(3.8)
var _collision_arm_spring: CameraRigMath.SpringFloat = CameraRigMath.SpringFloat.new(3.8)
var _pitch_bias_spring: CameraRigMath.SpringFloat = CameraRigMath.SpringFloat.new(0.0)
var _fov_spring: CameraRigMath.SpringFloat = CameraRigMath.SpringFloat.new(70.0)
var _fog_delta_spring: CameraRigMath.SpringFloat = CameraRigMath.SpringFloat.new(0.0)

var _vista_volume_count: int = 0
var _hearth_interior_count: int = 0
var _contest_hazard_active: bool = false
var _contest_parley_active: bool = false
var _focus_target_pos: Vector3 = Vector3.ZERO
var _has_focus_target: bool = false
var _gaze_focal_nudge_deg: float = 0.0
var _step_offset: Vector3 = Vector3.ZERO
var _parley_sway_time: float = 0.0
var _parley_sway_weight: float = 0.0

var _dither_alpha: float = 1.0
var _dither_materials: Array[ShaderMaterial] = []
var _exclude_rids: Array[RID] = []

var _world_env: WorldEnvironment = null
var _base_fog_depth_begin: float = 10.0
var _base_fog_depth_end: float = 75.0
var _fog_cached: bool = false

var _sphere_shape: SphereShape3D = SphereShape3D.new()
var _camera: Camera3D = null


func _ready() -> void:
	process_physics_priority = 10
	_sphere_shape.radius = SPHERE_CAST_RADIUS
	_build_presets()
	_ensure_camera()
	_resolve_world_environment()

	if get_parent() is CollisionObject3D:
		var col: CollisionObject3D = get_parent() as CollisionObject3D
		if not _exclude_rids.has(col.get_rid()):
			_exclude_rids.append(col.get_rid())

	_apply_camera_transform(0.0)


func _build_presets() -> void:
	_presets[CameraRigMath.STATE_WAYFARER_OTS] = _StatePreset.new(Vector3(0.42, 1.52, 0.0), 3.80, 0.0, 70.0, 0.0, 0.42)
	_presets[CameraRigMath.STATE_RIDGE_VISTA] = _StatePreset.new(Vector3(0.32, 1.30, 0.0), 4.50, 20.0, 72.0, 0.0, 0.55)
	_presets[CameraRigMath.STATE_HEARTH_INTERIOR] = _StatePreset.new(Vector3(0.16, 1.46, 0.0), 1.55, -2.0, 66.0, 0.0, 0.38)
	_presets[CameraRigMath.STATE_LISTENING_GAZE] = _StatePreset.new(Vector3(0.42, 1.56, 0.0), 1.15, 0.0, 48.0, 5.0, 0.38)
	_presets[CameraRigMath.STATE_CONTEST_PARLEY] = _StatePreset.new(Vector3(0.55, 1.48, 0.0), 2.60, 2.0, 62.0, 0.0, 0.48)
	_presets[CameraRigMath.STATE_CONTEST_HAZARD] = _StatePreset.new(Vector3(0.35, 1.62, 0.0), 4.56, -4.0, 73.0, 0.0, 0.42)


func _ensure_camera() -> void:
	var existing: Node = get_node_or_null("Camera3D")
	if existing is Camera3D:
		_camera = existing as Camera3D
	else:
		_camera = Camera3D.new()
		_camera.name = "Camera3D"
		add_child(_camera)
	_camera.current = true
	_camera.fov = 70.0
	_camera.near = 0.03


func _resolve_world_environment() -> void:
	if not world_environment_path.is_empty():
		var node: Node = get_node_or_null(world_environment_path)
		if node is WorldEnvironment:
			set_world_environment(node as WorldEnvironment)
			return

	var root_search: Node = get_parent()
	if root_search != null and root_search.get_parent() != null:
		var env_node: Node = root_search.get_parent().get_node_or_null("WorldEnvironment")
		if env_node is WorldEnvironment:
			set_world_environment(env_node as WorldEnvironment)


func set_world_environment(world_env: WorldEnvironment) -> void:
	_world_env = world_env
	_fog_cached = false
	if _world_env != null and _world_env.environment != null:
		_base_fog_depth_begin = _world_env.environment.fog_depth_begin
		_base_fog_depth_end = _world_env.environment.fog_depth_end
		_fog_cached = true


func register_dither_material(mat: ShaderMaterial) -> void:
	if mat != null and not _dither_materials.has(mat):
		_dither_materials.append(mat)
		mat.set_shader_parameter(&"dither_alpha", _dither_alpha)


func set_step_offset(offset: Vector3) -> void:
	_step_offset = offset


func set_gaze_focal_nudge_deg(nudge_deg: float) -> void:
	_gaze_focal_nudge_deg = nudge_deg


func set_vista_volume_entered(entered: bool) -> void:
	_vista_volume_count = maxi(0, _vista_volume_count + (1 if entered else -1))


func set_hearth_interior_entered(entered: bool) -> void:
	_hearth_interior_count = maxi(0, _hearth_interior_count + (1 if entered else -1))


func set_contest_hazard(active: bool, focus_pos: Vector3 = Vector3.ZERO) -> void:
	_contest_hazard_active = active
	if active and focus_pos != Vector3.ZERO:
		_focus_target_pos = focus_pos
		_has_focus_target = true
	elif not active and not _contest_parley_active:
		_has_focus_target = false


func update_contest_hazard_focus(focus_pos: Vector3) -> void:
	if _contest_hazard_active:
		_focus_target_pos = focus_pos
		_has_focus_target = true


func set_contest_parley(active: bool, focus_pos: Vector3 = Vector3.ZERO) -> void:
	_contest_parley_active = active
	if active and focus_pos != Vector3.ZERO:
		_focus_target_pos = focus_pos
		_has_focus_target = true
	elif not active and not _contest_hazard_active:
		_has_focus_target = false


func get_movement_yaw() -> float:
	return yaw_rad


func get_active_state() -> StringName:
	return _active_state


func get_effective_arm_length() -> float:
	return _collision_arm_spring.value


func get_dither_alpha() -> float:
	return _dither_alpha


func get_active_camera() -> Camera3D:
	return _camera


func get_fog_depth_begin() -> float:
	if _world_env != null and _world_env.environment != null:
		return _world_env.environment.fog_depth_begin
	return _base_fog_depth_begin + _fog_delta_spring.value


func get_fog_depth_end() -> float:
	if _world_env != null and _world_env.environment != null:
		return _world_env.environment.fog_depth_end
	return _base_fog_depth_end


func _physics_process(delta: float) -> void:
	step_camera(delta)


func step_camera(delta: float) -> void:
	if _presets.is_empty():
		_build_presets()
	if _camera == null:
		_ensure_camera()
	if not _fog_cached and _world_env == null:
		_resolve_world_environment()

	# 1. Sole consumer of InputRouter look delta (live override always preserved)
	var look_delta: Vector2 = InputRouter.consume_look_delta(delta)
	var has_player_look: bool = look_delta.length_squared() > 0.000001
	yaw_rad -= look_delta.x
	pitch_rad = clampf(pitch_rad - look_delta.y, MIN_PITCH_RAD, MAX_PITCH_RAD)

	# 2. Evaluate hybrid Ridge_Vista probes + VistaVolume override (never modifies yaw_rad)
	var probe_open: bool = _probe_ridge_horizon() if enable_horizon_probes else false
	var ridge_active: bool = _hysteresis.step(probe_open, _vista_volume_count > 0, delta)

	# 3. Resolve strict 6-level priority stack
	var next_state: StringName = CameraRigMath.resolve_highest_state(
		_contest_hazard_active,
		_contest_parley_active,
		InputRouter.is_gaze_active,
		_hearth_interior_count > 0,
		ridge_active
	)
	if next_state != _active_state:
		_active_state = next_state
		EventBus.camera_state_changed.emit(_active_state)

	# 4. Soft focus-tether ONLY in Contest states and ONLY when player look input is idle
	if (not has_player_look) and _has_focus_target and (_active_state == CameraRigMath.STATE_CONTEST_HAZARD or _active_state == CameraRigMath.STATE_CONTEST_PARLEY):
		var to_focus: Vector3 = _focus_target_pos - global_position
		to_focus.y = 0.0
		if to_focus.length_squared() > 0.04:
			var desired_yaw: float = atan2(-to_focus.x, -to_focus.z)
			var tether_rate: float = 1.6 if _active_state == CameraRigMath.STATE_CONTEST_HAZARD else 2.4
			yaw_rad = lerp_angle(yaw_rad, desired_yaw, clampf(tether_rate * delta, 0.0, 0.25))

	# 5. Critically damped springs toward active state preset
	var preset: _StatePreset = _presets[_active_state]
	var _p: Vector3 = CameraRigMath.step_spring_vec3(_pivot_spring, preset.pivot_offset, preset.smooth_time, delta)
	var _a: float = CameraRigMath.step_spring_float(_desired_arm_spring, preset.arm_length, preset.smooth_time, delta)
	var _pb: float = CameraRigMath.step_spring_float(_pitch_bias_spring, preset.pitch_bias_deg, preset.smooth_time, delta)
	var target_fov: float = preset.fov_deg + (_gaze_focal_nudge_deg if _active_state == CameraRigMath.STATE_LISTENING_GAZE else 0.0)
	var _f: float = CameraRigMath.step_spring_float(_fov_spring, target_fov, preset.smooth_time, delta)
	var _fg: float = CameraRigMath.step_spring_float(_fog_delta_spring, preset.near_fog_delta, preset.smooth_time, delta)

	# 5b. Organic handheld breathing sway in Contest_Parley (ADR-013: ~0.015 m / ~0.4 deg)
	var target_sway_weight: float = 1.0 if _active_state == CameraRigMath.STATE_CONTEST_PARLEY else 0.0
	_parley_sway_weight = move_toward(_parley_sway_weight, target_sway_weight, maxf(0.0, delta) * 2.5)
	if _parley_sway_weight > 0.001:
		_parley_sway_time += maxf(0.0, delta)

	# 6. Anti-pumping sphere-cast collision + transform + dither + depth-fog near-plane shift
	_apply_camera_transform(delta)
	_apply_dither_and_fog()


func _apply_camera_transform(delta: float) -> void:
	var effective_pitch: float = clampf(pitch_rad + deg_to_rad(_pitch_bias_spring.value), MIN_PITCH_RAD, MAX_PITCH_RAD)
	var yaw_basis: Basis = Basis(Vector3.UP, yaw_rad)
	var cam_basis: Basis = yaw_basis * Basis(Vector3.RIGHT, effective_pitch)

	var anchor_origin: Vector3 = global_position + _step_offset
	var center_origin: Vector3 = anchor_origin + Vector3(0.0, _pivot_spring.value.y, 0.0)
	var shoulder_vec: Vector3 = yaw_basis * Vector3(_pivot_spring.value.x, 0.0, _pivot_spring.value.z)
	var pivot_world: Vector3 = center_origin + shoulder_vec
	var arm_dir: Vector3 = cam_basis.z # +Z is behind camera (-Z is forward)

	var occluded_max_arm: float = _desired_arm_spring.value
	var space_state: PhysicsDirectSpaceState3D = _get_space_state()
	if space_state != null:
		# Stage 1: Sphere-cast from player centerline to shoulder pivot so doorway pillars/walls never swallow the pivot
		if shoulder_vec.length_squared() > 0.0001:
			var pivot_params: PhysicsShapeQueryParameters3D = PhysicsShapeQueryParameters3D.new()
			pivot_params.shape = _sphere_shape
			pivot_params.transform = Transform3D(Basis.IDENTITY, center_origin)
			pivot_params.motion = shoulder_vec
			pivot_params.collision_mask = COLLISION_MASK
			pivot_params.exclude = _exclude_rids
			var pivot_fracs: PackedFloat32Array = space_state.cast_motion(pivot_params)
			if pivot_fracs.size() >= 1:
				var safe_pivot_frac: float = clampf(pivot_fracs[0], 0.0, 1.0)
				if safe_pivot_frac < 0.999:
					safe_pivot_frac = maxf(0.0, safe_pivot_frac - 0.12)
				pivot_world = center_origin + shoulder_vec * safe_pivot_frac

		# Stage 2: Sphere-cast from guaranteed wall-free pivot back along camera arm
		if _desired_arm_spring.value > MIN_ARM_LENGTH:
			var params: PhysicsShapeQueryParameters3D = PhysicsShapeQueryParameters3D.new()
			params.shape = _sphere_shape
			params.transform = Transform3D(Basis.IDENTITY, pivot_world)
			params.motion = arm_dir * _desired_arm_spring.value
			params.collision_mask = COLLISION_MASK
			params.exclude = _exclude_rids
			var fractions: PackedFloat32Array = space_state.cast_motion(params)
			if fractions.size() >= 1:
				var safe_frac: float = clampf(fractions[0], 0.0, 1.0)
				var raw_arm: float = _desired_arm_spring.value * safe_frac
				if safe_frac < 0.999:
					raw_arm -= 0.05
				occluded_max_arm = clampf(raw_arm, MIN_ARM_LENGTH, _desired_arm_spring.value)

	var resolved_arm: float = CameraRigMath.step_collision_arm(
		_collision_arm_spring,
		_desired_arm_spring.value,
		occluded_max_arm,
		delta
	)

	var cam_world_pos: Vector3 = pivot_world + arm_dir * resolved_arm
	var final_basis: Basis = cam_basis
	if _parley_sway_weight > 0.001:
		var phase: float = _parley_sway_time * (TAU / 9.5)
		var local_trans: Vector3 = Vector3(
			sin(phase) * 0.0095 + sin(phase * 1.7) * 0.0022,
			cos(phase * 0.85) * 0.0070 + sin(phase * 2.1) * 0.0016,
			sin(phase * 0.6) * 0.0032
		)
		if local_trans.length() > 0.015:
			local_trans = local_trans.normalized() * 0.015
		cam_world_pos += cam_basis * (local_trans * _parley_sway_weight)

		var rot_deg: Vector3 = Vector3(
			sin(phase * 0.9) * 0.19,
			cos(phase * 0.7) * 0.21,
			sin(phase * 1.15) * 0.24
		)
		if rot_deg.length() > 0.40:
			rot_deg = rot_deg.normalized() * 0.40
		var scaled_rot: Vector3 = rot_deg * _parley_sway_weight
		final_basis = cam_basis * Basis.from_euler(Vector3(
			deg_to_rad(scaled_rot.x),
			deg_to_rad(scaled_rot.y),
			deg_to_rad(scaled_rot.z)
		))

	_camera.global_transform = Transform3D(final_basis, cam_world_pos)
	_camera.fov = _fov_spring.value


func _apply_dither_and_fog() -> void:
	_dither_alpha = CameraRigMath.compute_dither_alpha(_collision_arm_spring.value)
	for mat: ShaderMaterial in _dither_materials:
		if mat != null:
			mat.set_shader_parameter(&"dither_alpha", _dither_alpha)

	if _world_env != null and _world_env.environment != null and _fog_cached:
		if _world_env.environment.fog_mode == Environment.FOG_MODE_DEPTH:
			_world_env.environment.fog_depth_begin = _base_fog_depth_begin + _fog_delta_spring.value
			# Far-fog curtain remains strictly locked (SPEC.md §4.3)
			_world_env.environment.fog_depth_end = _base_fog_depth_end


func _probe_ridge_horizon() -> bool:
	var space_state: PhysicsDirectSpaceState3D = _get_space_state()
	if space_state == null:
		return false

	var forward: Vector3 = (Basis(Vector3.UP, yaw_rad) * Vector3.FORWARD).normalized()
	var eye_origin: Vector3 = global_position + Vector3.UP * 1.65

	# Forward horizon ray must be unobstructed for 18m
	var horizon_q: PhysicsRayQueryParameters3D = PhysicsRayQueryParameters3D.create(
		eye_origin,
		eye_origin + forward * 18.0,
		COLLISION_MASK,
		_exclude_rids
	)
	if not space_state.intersect_ray(horizon_q).is_empty():
		return false

	# Forward-downward probe 5.5m ahead detects an open cliff/ridge drop > 2.5m below feet
	var drop_start: Vector3 = global_position + forward * 5.5 + Vector3.UP * 0.8
	var drop_end: Vector3 = global_position + forward * 5.5 + Vector3.DOWN * 2.6
	var drop_q: PhysicsRayQueryParameters3D = PhysicsRayQueryParameters3D.create(
		drop_start,
		drop_end,
		FLOOR_MASK,
		_exclude_rids
	)
	return space_state.intersect_ray(drop_q).is_empty()


func _get_space_state() -> PhysicsDirectSpaceState3D:
	if not is_inside_tree():
		return null
	var world: World3D = get_world_3d()
	if world != null:
		return world.direct_space_state
	return null
