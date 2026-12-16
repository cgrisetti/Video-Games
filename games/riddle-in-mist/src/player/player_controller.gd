class_name PlayerController
extends CharacterBody3D

## Tactile M0 third-person CharacterBody3D controller (ADR-007, ADR-011, SPEC.md §3).
## Integrates SurfaceQueryProvider, LocomotionMath, VitalityComponent, ExertionComponent,
## auto-step <= 0.45m, explicit buffered Mantle 0.45-2.2m, cliff-lip brake, Evade, Ward-Disrupt,
## M0 dry-rim lethal tarn recovery, and a temporary M0.2 follow camera (replaced in M0.3).

const GRAVITY: float = 18.0
const WORLD_AND_SURFACE_MASK: int = 3
const FULL_SOLID_MASK: int = 11
const MANTLE_DURATION_SEC: float = 0.36
const LETHAL_TARN_DRAIN_PER_SEC: float = 1.25

@export var domain_cell_path: NodePath = NodePath("")
@export var surface_query_path: NodePath = NodePath("")
@export var audio_director_path: NodePath = NodePath("")

var domain_cell: DomainCell = null
var surface_query: SurfaceQueryProvider = null
var audio_director: M0AudioDirector = null

var current_surface: SurfaceQueryResult = null
var last_action_note: String = ""

## Motion & verb timers
var _yaw_rad: float = 0.0
var _cliff_push_timer: float = 0.0
var _is_cliff_braking: bool = false

var _is_mantling: bool = false
var _mantle_elapsed: float = 0.0
var _mantle_start_pos: Vector3 = Vector3.ZERO
var _mantle_end_pos: Vector3 = Vector3.ZERO

var _is_evading: bool = false
var _evade_elapsed: float = 0.0
var _evade_cooldown: float = 0.0
var _evade_velocity: Vector3 = Vector3.ZERO

var _ward_disrupt_remaining: float = 0.0
var _stagger_remaining: float = 0.0
var _recovery_remaining: float = 0.0
var _recovery_phase: int = 0

## Visual & audio cadence state
var _visual_sink_y: float = 0.0
var _visual_step_offset: Vector3 = Vector3.ZERO
var _cam_step_offset: Vector3 = Vector3.ZERO
var _step_distance_accum: float = 0.0
var _breath_cooldown: float = 0.0
var _shiver_time: float = 0.0
var _show_debug_readout: bool = true
var _wayfarer_model: Node3D = null
var _wayfarer_anim_player: AnimationPlayer = null
var _wayfarer_foot_ik: WayfarerFootGroundingModifier = null
var _current_anim_state: StringName = &""
var _smoothed_spine_pitch: float = 0.0

var _overlapping_triggers: Array[M0InteractTrigger] = []
var _inside_hearth: bool = false

@onready var vitality: VitalityComponent = $VitalityComponent
@onready var exertion: ExertionComponent = $ExertionComponent
@onready var visual_rig: Node3D = $VisualRig
@onready var torso_pivot: Node3D = $VisualRig/TorsoPivot
@onready var staff_arc: Node3D = $VisualRig/TorsoPivot/WardStaff
@onready var camera_controller: CameraController = $CameraController
@onready var listening_gaze: ListeningGaze = $ListeningGaze
@onready var interact_sensor: Area3D = $InteractSensor
@onready var _vignette_rect: ColorRect = $DiegeticOverlay/VignetteRect
@onready var _fade_rect: ColorRect = $DiegeticOverlay/RecoveryFadeRect
@onready var _debug_label: Label = $DiegeticOverlay/M0ReadoutPanel/M0ReadoutLabel
@onready var _debug_panel: PanelContainer = $DiegeticOverlay/M0ReadoutPanel


func _ready() -> void:
	floor_stop_on_slope = false
	floor_max_angle = deg_to_rad(45.0)
	floor_snap_length = 0.25

	_resolve_scene_references()
	current_surface = SurfaceQueryResult.new()
	if surface_query != null:
		current_surface.profile = surface_query.get_profile(&"DRY_BASALT")
	else:
		current_surface.profile = SurfaceProfile.new()

	staff_arc.visible = false
	_fade_rect.color = Color(0.02, 0.03, 0.04, 0.0)
	_vignette_rect.color = Color(0.08, 0.02, 0.02, 0.0)
	_mount_wayfarer_visual()
	_wire_camera_and_gaze()

	_connect_signals()
	if not DisplayServer.get_name().contains("headless") and not InputRouter.replay_mode:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func _exit_tree() -> void:
	if EventBus.evade_triggered.is_connected(_on_evade_triggered):
		EventBus.evade_triggered.disconnect(_on_evade_triggered)
	if EventBus.ward_disrupt_triggered.is_connected(_on_ward_disrupt_triggered):
		EventBus.ward_disrupt_triggered.disconnect(_on_ward_disrupt_triggered)
	if EventBus.interact_triggered.is_connected(_on_interact_triggered):
		EventBus.interact_triggered.disconnect(_on_interact_triggered)
	if EventBus.vitality_depleted.is_connected(_on_vitality_depleted):
		EventBus.vitality_depleted.disconnect(_on_vitality_depleted)
	if EventBus.pause_toggled.is_connected(_on_pause_toggled):
		EventBus.pause_toggled.disconnect(_on_pause_toggled)
	if EventBus.gaze_beat_one_settled.is_connected(_on_gaze_beat_one_settled):
		EventBus.gaze_beat_one_settled.disconnect(_on_gaze_beat_one_settled)
	if EventBus.gaze_clue_logged.is_connected(_on_gaze_clue_logged):
		EventBus.gaze_clue_logged.disconnect(_on_gaze_clue_logged)


func _connect_signals() -> void:
	var _e1: int = EventBus.evade_triggered.connect(_on_evade_triggered)
	var _e2: int = EventBus.ward_disrupt_triggered.connect(_on_ward_disrupt_triggered)
	var _e3: int = EventBus.interact_triggered.connect(_on_interact_triggered)
	var _e4: int = EventBus.vitality_depleted.connect(_on_vitality_depleted)
	var _e5: int = EventBus.pause_toggled.connect(_on_pause_toggled)
	var _e6: int = interact_sensor.area_entered.connect(_on_interact_area_entered)
	var _e7: int = interact_sensor.area_exited.connect(_on_interact_area_exited)
	var _e8: int = EventBus.gaze_beat_one_settled.connect(_on_gaze_beat_one_settled)
	var _e9: int = EventBus.gaze_clue_logged.connect(_on_gaze_clue_logged)


func _mount_wayfarer_visual() -> void:
	if torso_pivot == null:
		return
	var glb_root: Node3D = GlbAssetKit.build_calibrated_wayfarer(camera_controller)
	if glb_root == null:
		return
	glb_root.position = Vector3(0.0, -torso_pivot.position.y, 0.0)
	torso_pivot.add_child(glb_root)
	_wayfarer_model = glb_root
	_wayfarer_anim_player = GlbAssetKit.find_animation_player(glb_root)
	_current_anim_state = &"StandingIdle"

	# Attach anatomical 2-bone Foot IK + Pelvis Drop + Ankle Normal Alignment modifier onto Skeleton3D
	var skel: Skeleton3D = GlbAssetKit.find_skeleton(glb_root)
	if skel != null:
		_wayfarer_foot_ik = WayfarerFootGroundingModifier.new()
		_wayfarer_foot_ik.name = "WayfarerFootGroundingModifier"
		_wayfarer_foot_ik.configure(self)
		skel.add_child(_wayfarer_foot_ik)

	for greybox_name: String in ["BodyMesh", "HeadMesh", "FacingNose"]:
		var node: Node = torso_pivot.get_node_or_null(greybox_name)
		if node is Node3D:
			(node as Node3D).visible = false


func _wire_camera_and_gaze() -> void:
	if camera_controller != null:
		for mesh_path: String in [
			"VisualRig/TorsoPivot/BodyMesh",
			"VisualRig/TorsoPivot/HeadMesh",
			"VisualRig/TorsoPivot/FacingNose",
			"VisualRig/TorsoPivot/WardStaff/StaffMesh",
		]:
			var node: Node = get_node_or_null(mesh_path)
			if node is MeshInstance3D:
				var mesh_inst: MeshInstance3D = node as MeshInstance3D
				if mesh_inst.material_override is ShaderMaterial:
					camera_controller.register_dither_material(mesh_inst.material_override as ShaderMaterial)

	if listening_gaze != null:
		listening_gaze.configure(camera_controller, audio_director, domain_cell)


func _get_movement_yaw() -> float:
	if camera_controller != null:
		return camera_controller.get_movement_yaw()
	return _yaw_rad


func _resolve_scene_references() -> void:
	if not domain_cell_path.is_empty():
		var d: Node = get_node_or_null(domain_cell_path)
		if d is DomainCell:
			domain_cell = d as DomainCell
	if not surface_query_path.is_empty():
		var s: Node = get_node_or_null(surface_query_path)
		if s is SurfaceQueryProvider:
			surface_query = s as SurfaceQueryProvider
	if not audio_director_path.is_empty():
		var a: Node = get_node_or_null(audio_director_path)
		if a is M0AudioDirector:
			audio_director = a as M0AudioDirector

	var parent_node: Node = get_parent()
	if parent_node != null:
		if domain_cell == null:
			var d_node: Node = parent_node.get_node_or_null("DomainCell")
			if d_node is DomainCell:
				domain_cell = d_node as DomainCell
		if surface_query == null and domain_cell != null:
			var sq_node: Node = domain_cell.get_node_or_null("SurfaceQueryProvider")
			if sq_node is SurfaceQueryProvider:
				surface_query = sq_node as SurfaceQueryProvider
		if audio_director == null:
			var ad_node: Node = parent_node.get_node_or_null("M0AudioDirector")
			if ad_node is M0AudioDirector:
				audio_director = ad_node as M0AudioDirector


func set_debug_readout_visible(enabled: bool) -> void:
	_show_debug_readout = enabled
	if _debug_panel != null:
		_debug_panel.visible = enabled


func _unhandled_key_input(event: InputEvent) -> void:
	if event is InputEventKey:
		var k: InputEventKey = event as InputEventKey
		if k.pressed and not k.echo and k.physical_keycode == KEY_F9:
			set_debug_readout_visible(not _show_debug_readout)


func _on_pause_toggled(is_paused: bool) -> void:
	if DisplayServer.get_name().contains("headless") or InputRouter.replay_mode:
		return
	if is_paused:
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	else:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func _physics_process(delta: float) -> void:
	vitality.step(delta)
	_step_timers(delta)

	if _recovery_remaining > 0.0:
		_step_dry_rim_recovery(delta)
		_update_visual_rig(delta)
		_update_debug_readout()
		return

	_query_current_surface()

	if _is_mantling:
		_step_mantle(delta)
		_update_visual_rig(delta)
		_update_debug_readout()
		return

	if _is_evading:
		_step_evade(delta)
		_update_visual_rig(delta)
		_update_debug_readout()
		return

	# Explicit buffered Mantle check ONLY when player pressed Mantle (never push-into-ledge auto-mantle)
	if InputRouter.has_mantle_buffered() and is_on_floor() and not InputRouter.is_instrument_ready:
		if _try_start_explicit_mantle():
			_update_visual_rig(delta)
			_update_debug_readout()
			return

	_step_locomotion(delta)
	_step_lethal_tarn_hazard(delta)
	_update_visual_rig(delta)
	_update_debug_readout()


func _step_timers(delta: float) -> void:
	if _evade_cooldown > 0.0:
		_evade_cooldown = maxf(0.0, _evade_cooldown - delta)
	if _ward_disrupt_remaining > 0.0:
		_ward_disrupt_remaining = maxf(0.0, _ward_disrupt_remaining - delta)
		if _ward_disrupt_remaining <= 0.0:
			staff_arc.visible = false
	if _stagger_remaining > 0.0:
		_stagger_remaining = maxf(0.0, _stagger_remaining - delta)
	if _breath_cooldown > 0.0:
		_breath_cooldown = maxf(0.0, _breath_cooldown - delta)


func _query_current_surface() -> void:
	if surface_query == null:
		return
	var prev_id: StringName = current_surface.surface_id if current_surface != null else &""
	var prev_sub: bool = current_surface.is_submerged if current_surface != null else false
	var exclude_rids: Array[RID] = [get_rid()]
	current_surface = surface_query.query_foot_surface(global_position, exclude_rids)
	if current_surface.surface_id != prev_id or current_surface.is_submerged != prev_sub:
		EventBus.surface_changed.emit(current_surface.surface_id, current_surface.is_submerged)


func _step_locomotion(delta: float) -> void:
	var move_vec: Vector2 = InputRouter.get_move_vector()
	var input_len: float = move_vec.length()
	var gear: InputRouter.StrideGear = InputRouter.get_effective_stride_gear(move_vec)
	var cam_basis: Basis = Basis(Vector3.UP, _get_movement_yaw())
	var desired_dir: Vector3 = (cam_basis * Vector3(move_vec.x, 0.0, move_vec.y))
	desired_dir.y = 0.0
	if desired_dir.length_squared() > 0.0001:
		desired_dir = desired_dir.normalized()

	var profile: SurfaceProfile = current_surface.profile if current_surface != null else SurfaceProfile.new()
	var surface_id: StringName = current_surface.surface_id if current_surface != null else &"DRY_BASALT"
	var sprint_allowed: bool = LocomotionMath.is_sprint_allowed(
		surface_id,
		InputRouter.is_gaze_active,
		InputRouter.is_instrument_ready,
		InputRouter.active_modality,
		input_len
	)
	var is_sprinting: bool = InputRouter.is_sprint_active and sprint_allowed

	exertion.step_exertion(delta, is_sprinting, input_len > 0.08 and not InputRouter.is_instrument_ready, profile)
	if exertion.exertion > 0.60 and _breath_cooldown <= 0.0:
		_breath_cooldown = 1.45
		if audio_director != null:
			audio_director.play_cue(&"exertion_breath", -14.0, randf_range(0.95, 1.05))

	var target_speed: float = LocomotionMath.compute_target_speed(
		gear,
		InputRouter.is_sprint_active,
		InputRouter.is_gaze_active,
		InputRouter.is_instrument_ready,
		InputRouter.active_modality,
		input_len,
		profile,
		exertion.get_speed_taper_multiplier()
	)

	var floor_normal: Vector3 = get_floor_normal() if is_on_floor() else current_surface.normal
	var slope_deg: float = rad_to_deg(floor_normal.angle_to(Vector3.UP))
	var current_xz: Vector3 = Vector3(velocity.x, 0.0, velocity.z)
	var next_xz: Vector3 = LocomotionMath.step_ground_velocity(
		current_xz,
		desired_dir,
		target_speed,
		profile,
		floor_normal,
		slope_deg,
		current_surface.surge_velocity,
		delta
	)

	# Cliff-Lip Brake (active in Stroll, Walk, Gaze Creep only)
	_is_cliff_braking = false
	if is_on_floor():
		var brake_eligible: bool = LocomotionMath.is_cliff_brake_eligible(
			gear,
			is_sprinting,
			InputRouter.is_gaze_active,
			_is_evading
		)
		var lip_normal: Vector3 = _probe_cliff_lip_normal(next_xz) if brake_eligible else Vector3.ZERO
		var brake_res: LocomotionMath.CliffBrakeResult = LocomotionMath.apply_cliff_lip_brake(
			next_xz,
			lip_normal,
			brake_eligible and lip_normal.length_squared() > 0.0001,
			_cliff_push_timer,
			delta
		)
		next_xz = brake_res.velocity
		_cliff_push_timer = brake_res.push_timer
		_is_cliff_braking = brake_res.is_braking
	else:
		_cliff_push_timer = 0.0

	# Seamless Auto-Step <= 0.45 m (disabled while braced in Instrument Mode)
	if is_on_floor() and not InputRouter.is_instrument_ready and desired_dir.length_squared() > 0.01 and next_xz.length() > 0.25:
		_try_auto_step(desired_dir)

	velocity.x = next_xz.x
	velocity.z = next_xz.z
	if is_on_floor():
		if velocity.y < 0.0:
			velocity.y = -0.1
	else:
		velocity.y -= GRAVITY * delta

	var _collided: bool = move_and_slide()

	# Face resolved movement direction smoothly
	if desired_dir.length_squared() > 0.01 and not InputRouter.is_instrument_ready:
		var target_yaw: float = atan2(-desired_dir.x, -desired_dir.z)
		visual_rig.rotation.y = lerp_angle(visual_rig.rotation.y, target_yaw, minf(1.0, 12.0 * delta))

	# Footstep foley cadence driven by resolved ground speed
	var horiz_speed: float = Vector3(velocity.x, 0.0, velocity.z).length()
	if is_on_floor() and horiz_speed > 0.35:
		_step_distance_accum += horiz_speed * delta
		var stride_spacing: float = 1.15 if horiz_speed < 2.2 else (1.55 if horiz_speed < 4.8 else 1.95)
		if _step_distance_accum >= stride_spacing:
			_step_distance_accum = 0.0
			if audio_director != null:
				var vol_db: float = -16.0 if gear == InputRouter.StrideGear.STROLL or InputRouter.is_gaze_active else -10.5
				audio_director.play_surface_footstep(surface_id, profile, vol_db)


func _try_auto_step(move_dir: Vector3) -> void:
	var fwd_col: KinematicCollision3D = KinematicCollision3D.new()
	var forward_motion: Vector3 = move_dir * 0.16
	if not test_move(global_transform, forward_motion, fwd_col):
		return

	# Only auto-step steep curb faces (> 45 deg); leave walkable ramps to normal CharacterBody3D sliding
	if rad_to_deg(fwd_col.get_normal().angle_to(Vector3.UP)) <= 45.0:
		return

	var lift_height: float = LocomotionMath.AUTO_STEP_MAX_HEIGHT + 0.05
	var up_motion: Vector3 = Vector3.UP * lift_height
	if test_move(global_transform, up_motion):
		return

	var raised_xform: Transform3D = global_transform.translated(up_motion)
	var step_forward: Vector3 = move_dir * 0.22
	if test_move(raised_xform, step_forward):
		return

	var lifted_forward: Transform3D = raised_xform.translated(step_forward)
	var down_col: KinematicCollision3D = KinematicCollision3D.new()
	if not test_move(lifted_forward, Vector3.DOWN * (lift_height + 0.06), down_col):
		return

	var step_h: float = lift_height + down_col.get_travel().y
	var land_slope_deg: float = rad_to_deg(down_col.get_normal().angle_to(Vector3.UP))
	if step_h > 0.03 and step_h <= LocomotionMath.AUTO_STEP_MAX_HEIGHT + 0.02 and land_slope_deg <= 40.0:
		var old_pos: Vector3 = global_position
		var new_pos: Vector3 = lifted_forward.origin + Vector3(0.0, down_col.get_travel().y, 0.0)
		var step_delta: Vector3 = new_pos - old_pos
		global_position = new_pos
		_visual_step_offset -= step_delta
		_visual_step_offset.y = clampf(_visual_step_offset.y, -LocomotionMath.AUTO_STEP_MAX_HEIGHT, 0.0)
		_cam_step_offset -= step_delta
		_cam_step_offset.y = clampf(_cam_step_offset.y, -LocomotionMath.AUTO_STEP_MAX_HEIGHT, 0.0)


func _try_start_explicit_mantle() -> bool:
	var space_state: PhysicsDirectSpaceState3D = get_world_3d().direct_space_state
	var forward: Vector3 = -visual_rig.global_basis.z
	forward.y = 0.0
	if forward.length_squared() < 0.001:
		forward = Vector3.FORWARD
	forward = forward.normalized()

	var wall_hit: Dictionary = {}
	for probe_y: float in [0.50, 1.05, 1.65]:
		var start: Vector3 = global_position + Vector3.UP * probe_y
		var end: Vector3 = start + forward * 0.95
		var q: PhysicsRayQueryParameters3D = PhysicsRayQueryParameters3D.create(start, end, FULL_SOLID_MASK, [get_rid()])
		var h: Dictionary = space_state.intersect_ray(q)
		if not h.is_empty():
			wall_hit = h
			break

	if wall_hit.is_empty():
		return false

	var wall_pos: Vector3 = _dict_vec3(wall_hit, "position", global_position)
	var wall_normal: Vector3 = _dict_vec3(wall_hit, "normal", -forward)
	var into_ledge: Vector3 = Vector3(-wall_normal.x, 0.0, -wall_normal.z)
	if into_ledge.length_squared() < 0.001:
		into_ledge = forward
	into_ledge = into_ledge.normalized()

	var top_probe_start: Vector3 = Vector3(wall_pos.x, global_position.y + LocomotionMath.MANTLE_MAX_HEIGHT + 0.90, wall_pos.z) + into_ledge * 0.34
	var top_probe_end: Vector3 = Vector3(top_probe_start.x, global_position.y + 0.10, top_probe_start.z)
	var top_query: PhysicsRayQueryParameters3D = PhysicsRayQueryParameters3D.create(
		top_probe_start,
		top_probe_end,
		FULL_SOLID_MASK,
		[get_rid()]
	)
	var top_hit: Dictionary = space_state.intersect_ray(top_query)
	if top_hit.is_empty():
		var _consumed_empty: bool = InputRouter.consume_mantle_buffered()
		_reject_mantle("No ledge top")
		return false

	var top_pos: Vector3 = _dict_vec3(top_hit, "position", global_position)
	var top_normal: Vector3 = _dict_vec3(top_hit, "normal", Vector3.UP)
	var top_collider: Object = _dict_obj(top_hit, "collider")
	var ledge_height: float = top_pos.y - global_position.y

	var ledge_res: SurfaceQueryResult = null
	if surface_query != null:
		ledge_res = surface_query.query_ledge_surface(top_pos, top_collider, top_normal)
	else:
		ledge_res = SurfaceQueryResult.new()

	var has_headroom: bool = _check_mantle_headroom(top_pos)
	var valid: bool = LocomotionMath.is_mantle_height_valid(
		ledge_height,
		ledge_res.is_mantleable,
		ledge_res.is_submerged,
		has_headroom
	)

	var _consumed: bool = InputRouter.consume_mantle_buffered()
	if not valid:
		if ledge_res.is_submerged:
			_reject_mantle("Rejected: flooded wet ledge")
		elif not ledge_res.is_mantleable:
			_reject_mantle("Rejected: sheer untagged wall")
		elif ledge_height > LocomotionMath.MANTLE_MAX_HEIGHT:
			_reject_mantle("Rejected: ledge %.2fm > 2.2m" % ledge_height)
		else:
			_reject_mantle("Rejected: insufficient clearance")
		return false

	_is_mantling = true
	_mantle_elapsed = 0.0
	_mantle_start_pos = global_position
	_mantle_end_pos = top_pos + Vector3.UP * 0.02
	velocity = Vector3.ZERO
	last_action_note = "Mantled %.2fm pale-lichen ledge" % ledge_height
	if audio_director != null:
		audio_director.play_cue(&"mantle_climb", -9.0)
	return true


func _reject_mantle(reason: String) -> void:
	last_action_note = reason
	if audio_director != null:
		audio_director.play_cue(&"mantle_reject", -10.0)


func _check_mantle_headroom(top_pos: Vector3) -> bool:
	var space_state: PhysicsDirectSpaceState3D = get_world_3d().direct_space_state
	var capsule: CapsuleShape3D = CapsuleShape3D.new()
	capsule.radius = 0.30
	capsule.height = 1.60
	var params: PhysicsShapeQueryParameters3D = PhysicsShapeQueryParameters3D.new()
	params.shape = capsule
	params.transform = Transform3D(Basis.IDENTITY, top_pos + Vector3.UP * 0.92)
	params.collision_mask = FULL_SOLID_MASK
	params.exclude = [get_rid()]
	var hits: Array[Dictionary] = space_state.intersect_shape(params, 1)
	return hits.is_empty()


func _step_mantle(delta: float) -> void:
	_mantle_elapsed += delta
	var t: float = clampf(_mantle_elapsed / MANTLE_DURATION_SEC, 0.0, 1.0)
	# Smooth ease-out arc: lift vertically first, then step onto ledge
	var smooth_y: float = 1.0 - pow(1.0 - t, 3.0)
	var smooth_xz: float = t * t * (3.0 - 2.0 * t)
	var next_pos: Vector3 = Vector3(
		lerpf(_mantle_start_pos.x, _mantle_end_pos.x, smooth_xz),
		lerpf(_mantle_start_pos.y, _mantle_end_pos.y, smooth_y),
		lerpf(_mantle_start_pos.z, _mantle_end_pos.z, smooth_xz)
	)
	global_position = next_pos
	if t >= 1.0:
		_is_mantling = false


func _probe_cliff_lip_normal(velocity_xz: Vector3) -> Vector3:
	if velocity_xz.length_squared() < 0.04:
		return Vector3.ZERO
	var dir: Vector3 = velocity_xz.normalized()
	if _has_floor_ahead(dir, 0.55):
		return Vector3.ZERO

	# Probe left/right diagonals so parallel strafing along cliff edge remains unimpeded
	var left_dir: Vector3 = dir.rotated(Vector3.UP, deg_to_rad(50.0))
	var right_dir: Vector3 = dir.rotated(Vector3.UP, deg_to_rad(-50.0))
	var left_safe: bool = _has_floor_ahead(left_dir, 0.55)
	var right_safe: bool = _has_floor_ahead(right_dir, 0.55)
	if left_safe and not right_safe:
		return (dir + right_dir).normalized()
	if right_safe and not left_safe:
		return (dir + left_dir).normalized()
	return dir


func _has_floor_ahead(dir: Vector3, dist: float) -> bool:
	var space_state: PhysicsDirectSpaceState3D = get_world_3d().direct_space_state
	var start: Vector3 = global_position + dir * dist + Vector3.UP * 0.45
	var end: Vector3 = start + Vector3.DOWN * (LocomotionMath.CLIFF_DROP_THRESHOLD + 0.50)
	var query: PhysicsRayQueryParameters3D = PhysicsRayQueryParameters3D.create(
		start,
		end,
		WORLD_AND_SURFACE_MASK,
		[get_rid()]
	)
	var hit: Dictionary = space_state.intersect_ray(query)
	return not hit.is_empty()


func _on_evade_triggered() -> void:
	if _is_mantling or _is_evading or _evade_cooldown > 0.0 or _recovery_remaining > 0.0:
		return
	if not is_on_floor() or InputRouter.is_instrument_ready:
		return

	var move_vec: Vector2 = InputRouter.get_move_vector()
	var dir: Vector3 = -visual_rig.global_basis.z
	if move_vec.length_squared() > 0.04:
		dir = Basis(Vector3.UP, _get_movement_yaw()) * Vector3(move_vec.x, 0.0, move_vec.y)
	dir.y = 0.0
	dir = dir.normalized() if dir.length_squared() > 0.001 else Vector3.FORWARD

	var profile: SurfaceProfile = current_surface.profile if current_surface != null else SurfaceProfile.new()
	var evade_dist: float = LocomotionMath.compute_evade_distance(profile)
	_evade_velocity = dir * (evade_dist / LocomotionMath.EVADE_DURATION_SEC)
	_is_evading = true
	_evade_elapsed = 0.0
	_evade_cooldown = LocomotionMath.EVADE_DURATION_SEC + LocomotionMath.EVADE_COOLDOWN_SEC
	vitality.set_evade_invulnerable(LocomotionMath.EVADE_IFRAME_SEC)
	last_action_note = "Evade Step (%.2fm on %s)" % [evade_dist, String(current_surface.surface_id)]
	if audio_director != null:
		audio_director.play_cue(&"evade_whoosh", -10.0)


func _step_evade(delta: float) -> void:
	_evade_elapsed += delta
	var t: float = clampf(_evade_elapsed / LocomotionMath.EVADE_DURATION_SEC, 0.0, 1.0)
	var ease_mult: float = lerpf(1.25, 0.45, t)
	velocity.x = _evade_velocity.x * ease_mult
	velocity.z = _evade_velocity.z * ease_mult
	if not is_on_floor():
		velocity.y -= GRAVITY * delta
	var _c: bool = move_and_slide()
	if t >= 1.0:
		_is_evading = false


func _on_ward_disrupt_triggered() -> void:
	if _is_mantling or _is_evading or _ward_disrupt_remaining > 0.0 or _recovery_remaining > 0.0:
		return
	if not is_on_floor() or InputRouter.is_instrument_ready:
		return
	_ward_disrupt_remaining = LocomotionMath.WARD_DISRUPT_DURATION_SEC
	staff_arc.visible = true
	last_action_note = "Ward-Disrupt Sweep (0.45s)"
	if audio_director != null:
		audio_director.play_cue(&"ward_disrupt", -9.0)


func _step_lethal_tarn_hazard(delta: float) -> void:
	if current_surface != null and current_surface.surface_id == &"LETHAL_BOG_TARN":
		vitality.apply_continuous_drain(LETHAL_TARN_DRAIN_PER_SEC, delta)


func apply_hazard_hit(base_hits: float = 1.0) -> bool:
	var dealt: bool = vitality.apply_damage(base_hits, false)
	if dealt:
		_stagger_remaining = 0.28
		last_action_note = "Vitality hit (%d/%d)" % [vitality.get_current_hits(), vitality.get_max_hits()]
		if audio_director != null:
			audio_director.play_cue(&"vitality_hit", -8.0)
	elif vitality.is_evade_invulnerable():
		last_action_note = "Evaded hit (0.18s i-frame)!"
	return dealt


func _on_vitality_depleted() -> void:
	if _recovery_remaining > 0.0:
		return
	_recovery_remaining = 1.30
	_recovery_phase = 0
	_is_mantling = false
	_is_evading = false
	velocity = Vector3.ZERO
	last_action_note = "Dry-rim M0 recovery (Chilled/Soaked)..."


func _step_dry_rim_recovery(delta: float) -> void:
	_recovery_remaining = maxf(0.0, _recovery_remaining - delta)
	if _recovery_phase == 0 and _recovery_remaining <= 0.65:
		_recovery_phase = 1
		if domain_cell != null:
			global_position = domain_cell.get_dry_cairn_spawn_position()
		else:
			global_position = Vector3(0.0, 0.05, 0.0)
		velocity = Vector3.ZERO
		exertion.set_chilled_soaked(true)
		vitality.restore_full()
		last_action_note = "Woke at Dry Basalt rim (Chilled/Soaked)"

	var fade_alpha: float = 0.0
	if _recovery_remaining > 0.65:
		fade_alpha = clampf((1.30 - _recovery_remaining) / 0.55, 0.0, 1.0)
	else:
		fade_alpha = clampf(_recovery_remaining / 0.55, 0.0, 1.0)
	_fade_rect.color = Color(0.02, 0.03, 0.05, fade_alpha)


func _on_interact_area_entered(area: Area3D) -> void:
	if area is VistaVolume:
		if camera_controller != null:
			camera_controller.set_vista_volume_entered(true)
		return
	if area is HearthInteriorVolume:
		if camera_controller != null:
			camera_controller.set_hearth_interior_entered(true)
		return
	if area is M0InteractTrigger:
		var trig: M0InteractTrigger = area as M0InteractTrigger
		if not _overlapping_triggers.has(trig):
			_overlapping_triggers.append(trig)
		if trig.trigger_kind == M0InteractTrigger.TriggerKind.HEARTH_PAD:
			_inside_hearth = true
			if audio_director != null:
				audio_director.set_hearth_warmth_active(true)
			if trig.auto_trigger_on_enter:
				_activate_hearth_warmth()


func _on_interact_area_exited(area: Area3D) -> void:
	if area is VistaVolume:
		if camera_controller != null:
			camera_controller.set_vista_volume_entered(false)
		return
	if area is HearthInteriorVolume:
		if camera_controller != null:
			camera_controller.set_hearth_interior_entered(false)
		return
	if area is M0InteractTrigger:
		var trig: M0InteractTrigger = area as M0InteractTrigger
		_overlapping_triggers.erase(trig)
		if trig.trigger_kind == M0InteractTrigger.TriggerKind.HEARTH_PAD:
			_inside_hearth = false
			if audio_director != null:
				audio_director.set_hearth_warmth_active(false)


func _on_interact_triggered() -> void:
	if listening_gaze != null and listening_gaze.try_confirm_gaze_clue():
		return
	if _overlapping_triggers.is_empty():
		return
	var trig: M0InteractTrigger = _overlapping_triggers[0]
	match trig.trigger_kind:
		M0InteractTrigger.TriggerKind.SURGE_CAIRN:
			if domain_cell != null:
				var flooded: bool = domain_cell.toggle_surge_water()
				last_action_note = "Surge Water: %s" % ("RISING (Flooding)" if flooded else "RECEDING (Dry)")
				if audio_director != null:
					audio_director.play_cue(&"surge_shift", -9.0)
		M0InteractTrigger.TriggerKind.HAZARD_POST:
			var _dealt: bool = apply_hazard_hit(1.0)
		M0InteractTrigger.TriggerKind.HEARTH_PAD:
			_activate_hearth_warmth()


func _activate_hearth_warmth() -> void:
	var was_chilled: bool = exertion.is_chilled_soaked
	exertion.clear_chilled_at_hearth()
	vitality.restore_full()
	if was_chilled:
		last_action_note = "Warmed at Croft Hearth (Chilled cleared, Vitality full)"
	else:
		last_action_note = "Rested at Croft Hearth (Vitality full)"


func _on_gaze_beat_one_settled(clue_id: StringName) -> void:
	last_action_note = "Gaze Beat 1 settled: %s (hold or tap Y/E)" % String(clue_id)


func _on_gaze_clue_logged(clue_id: StringName) -> void:
	last_action_note = "Clue logged: %s" % String(clue_id)


func _update_visual_rig(delta: float) -> void:
	var target_sink: float = current_surface.profile.sink_offset_m if current_surface != null and current_surface.profile != null else 0.0
	_visual_sink_y = lerpf(_visual_sink_y, target_sink, 1.0 - exp(-10.0 * delta))
	_visual_step_offset = _visual_step_offset.lerp(Vector3.ZERO, 1.0 - exp(-12.0 * delta))
	_cam_step_offset = _cam_step_offset.lerp(Vector3.ZERO, 1.0 - exp(-8.5 * delta))
	visual_rig.position = Vector3(_visual_step_offset.x, -_visual_sink_y + _visual_step_offset.y, _visual_step_offset.z)
	if camera_controller != null:
		camera_controller.set_step_offset(_cam_step_offset)

	# Procedural torso lean, trail-runner slope posture, exertion hunch, stagger, and Chilled/Soaked shiver
	var horiz_speed: float = Vector3(velocity.x, 0.0, velocity.z).length()
	var lean_forward: float = clampf(horiz_speed / 6.2, 0.0, 1.0) * 0.14
	var exertion_hunch: float = maxf(0.0, exertion.exertion - 0.5) * 0.24
	var stagger_pitch: float = -0.20 if _stagger_remaining > 0.0 else 0.0
	var slope_lean: float = 0.0
	if current_surface != null and horiz_speed > 0.35:
		var fwd_3d: Vector3 = -global_transform.basis.z
		var uphill_dot: float = -fwd_3d.dot(current_surface.normal)
		slope_lean = clampf(uphill_dot * 0.22, -0.09, 0.14)
	var shiver_roll: float = 0.0
	if exertion.is_chilled_soaked:
		_shiver_time += delta * 26.0
		shiver_roll = sin(_shiver_time) * 0.032

	var target_lean: float = lean_forward + exertion_hunch + slope_lean + stagger_pitch
	_smoothed_spine_pitch = lerpf(_smoothed_spine_pitch, target_lean, minf(1.0, 10.0 * delta))

	if _wayfarer_foot_ik != null:
		# Keep TorsoPivot strictly upright so leaning bends anatomically at the Spine without lifting boots!
		torso_pivot.rotation = Vector3.ZERO
		_wayfarer_foot_ik.set_locomotion_state(
			is_on_floor() and not _is_mantling,
			_visual_sink_y,
			_smoothed_spine_pitch,
			shiver_roll
		)
	else:
		torso_pivot.rotation.x = lerpf(torso_pivot.rotation.x, -(lean_forward + exertion_hunch) + stagger_pitch, minf(1.0, 10.0 * delta))
		torso_pivot.rotation.z = shiver_roll

	# Smooth 3-tier trail-runner locomotion blending: StandingIdle <-> Walking <-> Running
	if _wayfarer_anim_player != null:
		var desired_anim: StringName = &"StandingIdle"
		var desired_rate: float = 1.0
		if is_on_floor() and not _is_mantling and horiz_speed > 0.22:
			if horiz_speed >= 3.45 and _wayfarer_anim_player.has_animation(&"Running"):
				desired_anim = &"Running"
				desired_rate = clampf(horiz_speed / 4.45, 0.84, 1.45)
			elif _wayfarer_anim_player.has_animation(&"Walking"):
				desired_anim = &"Walking"
				desired_rate = clampf(horiz_speed / 1.85, 0.58, 1.48)
		if desired_anim != _current_anim_state and _wayfarer_anim_player.has_animation(desired_anim):
			_wayfarer_anim_player.play(desired_anim, 0.20)
			_current_anim_state = desired_anim
		_wayfarer_anim_player.speed_scale = desired_rate

	# Ward-Disrupt 120-deg sweep arc animation
	if _ward_disrupt_remaining > 0.0:
		var prog: float = 1.0 - (_ward_disrupt_remaining / LocomotionMath.WARD_DISRUPT_DURATION_SEC)
		staff_arc.rotation.y = lerpf(deg_to_rad(-65.0), deg_to_rad(65.0), prog)

	# Diegetic low-vitality peripheral pulse (zero HP numbers)
	var vit_ratio: float = vitality.get_vitality_ratio()
	var pulse_alpha: float = 0.0
	if vit_ratio < 0.99:
		var pulse: float = 0.5 + 0.5 * sin(float(Time.get_ticks_msec()) * 0.006)
		pulse_alpha = (1.0 - vit_ratio) * (0.22 + 0.10 * pulse)
	if _stagger_remaining > 0.0:
		pulse_alpha = maxf(pulse_alpha, 0.32)
	_vignette_rect.color = Color(0.18, 0.03, 0.03, pulse_alpha)


func _update_debug_readout() -> void:
	if not _show_debug_readout:
		return
	var move_vec: Vector2 = InputRouter.get_move_vector()
	var gear: InputRouter.StrideGear = InputRouter.get_effective_stride_gear(move_vec)
	var gear_name: String = ["STROLL", "WALK", "BRISK"][int(gear)]
	var horiz_speed: float = Vector3(velocity.x, 0.0, velocity.z).length()
	var surf_id: String = String(current_surface.surface_id) if current_surface != null else "NONE"
	var slope_deg: float = current_surface.slope_deg if current_surface != null else 0.0
	var state_tag: String = "GROUNDED"
	if _is_mantling:
		state_tag = "MANTLING"
	elif _is_evading:
		state_tag = "EVADING"
	elif InputRouter.is_instrument_ready:
		state_tag = "BRACED (0 m/s)"
	elif InputRouter.is_gaze_active:
		state_tag = "GAZE CREEP"
	elif _is_cliff_braking:
		state_tag = "CLIFF-LIP BRAKE"
	elif _ward_disrupt_remaining > 0.0:
		state_tag = "WARD-DISRUPT"

	var interact_hint: String = ""
	if not _overlapping_triggers.is_empty():
		interact_hint = "\n>> %s" % _overlapping_triggers[0].prompt_label

	var cam_state: String = String(camera_controller.get_active_state()) if camera_controller != null else "NONE"
	var arm_len: float = camera_controller.get_effective_arm_length() if camera_controller != null else 0.0
	var dither_val: float = camera_controller.get_dither_alpha() if camera_controller != null else 1.0
	var fog_begin: float = camera_controller.get_fog_depth_begin() if camera_controller != null else 0.0
	var fog_end: float = camera_controller.get_fog_depth_end() if camera_controller != null else 0.0
	var gaze_dwell: float = listening_gaze.settle_state.dwell_sec if listening_gaze != null else 0.0

	_debug_label.text = (
		"M0.3 Feel & Camera Readout (F9 toggle | Esc/Start Pause)\n"
		+ "Surface: %s (slope %.1f deg | sink %.2fm)\n" % [surf_id, slope_deg, _visual_sink_y]
		+ "Speed: %.2f m/s | Gear: %s | State: %s\n" % [horiz_speed, gear_name, state_tag]
		+ "Camera: %s | Arm: %.2fm | Dither: %.2f\n" % [cam_state, arm_len, dither_val]
		+ "Fog Depth: %.1f..%.1fm | Gaze Dwell: %.2fs | Clues Logged: %d\n" % [fog_begin, fog_end, gaze_dwell, WorldState.logged_clue_ids.size()]
		+ "Exertion: %.2f | Chilled/Soaked: %s | Vitality: %d/%d\n" % [
			exertion.exertion,
			"YES" if exertion.is_chilled_soaked else "NO",
			vitality.get_current_hits(),
			vitality.get_max_hits(),
		]
		+ "Last Event: %s%s" % [last_action_note, interact_hint]
	)


func _dict_vec3(dict: Dictionary, key: String, fallback: Vector3) -> Vector3:
	if dict.has(key):
		var v: Variant = dict[key]
		if v is Vector3:
			return v
	return fallback


func _dict_obj(dict: Dictionary, key: String) -> Object:
	if dict.has(key):
		var o: Variant = dict[key]
		if o is Object:
			return o
	return null
