class_name LocomotionMath
extends RefCounted

## Pure deterministic locomotion physics contracts for M0+ (ADR-007, SPEC.md §3).
## Shared directly by PlayerController and Layer 1 GUT contract tests.

const SPEED_STROLL: float = 1.5
const SPEED_WALK: float = 3.2
const SPEED_BRISK: float = 4.6
const SPEED_SPRINT: float = 6.2
const SPEED_GAZE_CREEP: float = 1.1

const AUTO_STEP_MAX_HEIGHT: float = 0.45
const MANTLE_MIN_HEIGHT: float = 0.45
const MANTLE_MAX_HEIGHT: float = 2.20

const CLIFF_DROP_THRESHOLD: float = 1.50
const CLIFF_BRAKE_OVERRIDE_SEC: float = 0.35

const EVADE_BASE_DISTANCE: float = 2.20
const EVADE_DURATION_SEC: float = 0.32
const EVADE_IFRAME_SEC: float = 0.18
const EVADE_COOLDOWN_SEC: float = 0.45

const WARD_DISRUPT_DURATION_SEC: float = 0.45


class CliffBrakeResult:
	var velocity: Vector3 = Vector3.ZERO
	var push_timer: float = 0.0
	var is_braking: bool = false


static func is_sprint_suppressed_surface(surface_id: StringName) -> bool:
	return (
		surface_id == &"MIRE_MARGIN"
		or surface_id == &"SURGE_FLOODED"
		or surface_id == &"LETHAL_BOG_TARN"
	)


static func is_sprint_allowed(
	surface_id: StringName,
	is_gaze: bool,
	is_braced: bool,
	modality: InputRouter.Modality,
	move_input_len: float
) -> bool:
	if is_braced or is_gaze:
		return false
	if is_sprint_suppressed_surface(surface_id):
		return false
	if modality == InputRouter.Modality.GAMEPAD and move_input_len <= 0.5:
		return false
	return move_input_len > 0.08


static func get_base_gear_speed(gear: InputRouter.StrideGear) -> float:
	match gear:
		InputRouter.StrideGear.STROLL:
			return SPEED_STROLL
		InputRouter.StrideGear.WALK:
			return SPEED_WALK
		InputRouter.StrideGear.BRISK:
			return SPEED_BRISK
	return SPEED_WALK


static func compute_target_speed(
	gear: InputRouter.StrideGear,
	sprint_requested: bool,
	is_gaze: bool,
	is_braced: bool,
	modality: InputRouter.Modality,
	move_input_len: float,
	profile: SurfaceProfile,
	exertion_speed_mult: float
) -> float:
	if is_braced or move_input_len <= 0.08:
		return 0.0

	var surface_id: StringName = profile.surface_id if profile != null else &"DRY_BASALT"
	var surface_mult: float = profile.speed_multiplier if profile != null else 1.0

	if is_gaze:
		return minf(SPEED_GAZE_CREEP, SPEED_WALK * 0.35) * minf(1.0, surface_mult)

	var base_speed: float = get_base_gear_speed(gear)
	if sprint_requested and is_sprint_allowed(surface_id, is_gaze, is_braced, modality, move_input_len):
		base_speed = SPEED_SPRINT

	return base_speed * surface_mult * exertion_speed_mult


static func step_ground_velocity(
	current_xz: Vector3,
	desired_dir: Vector3,
	target_speed: float,
	profile: SurfaceProfile,
	floor_normal: Vector3,
	slope_deg: float,
	surge_velocity: Vector3,
	delta: float
) -> Vector3:
	var flat_current: Vector3 = Vector3(current_xz.x, 0.0, current_xz.z)
	var flat_dir: Vector3 = Vector3(desired_dir.x, 0.0, desired_dir.z)
	if flat_dir.length_squared() > 0.0001:
		flat_dir = flat_dir.normalized()
	else:
		flat_dir = Vector3.ZERO

	var accel: float = profile.accel_rate if profile != null else 42.0
	var damping: float = profile.release_damping if profile != null else 38.0
	var lateral_grip: float = profile.lateral_grip if profile != null else 1.0

	var is_slipping_scree: bool = (
		profile != null
		and profile.scree_slip_accel > 0.0
		and slope_deg > profile.scree_slip_threshold_deg
	)
	var downhill: Vector3 = Vector3(floor_normal.x, 0.0, floor_normal.z)
	if downhill.length_squared() > 0.0001:
		downhill = downhill.normalized()
	else:
		is_slipping_scree = false

	var target_vel: Vector3 = flat_dir * target_speed
	var next_vel: Vector3 = flat_current

	if flat_dir == Vector3.ZERO or target_speed <= 0.001:
		if is_slipping_scree:
			# On steep loose scree (> 22 deg), damp cross-slope velocity while letting downhill slip act freely
			var down_comp: float = flat_current.dot(downhill)
			var down_vec: Vector3 = downhill * maxf(0.0, down_comp)
			var non_down_vec: Vector3 = flat_current - down_vec
			next_vel = non_down_vec.move_toward(Vector3.ZERO, damping * delta) + down_vec.move_toward(Vector3.ZERO, 0.9 * delta)
		else:
			next_vel = flat_current.move_toward(Vector3.ZERO, damping * delta)
	else:
		var dot_dir: float = flat_current.normalized().dot(flat_dir) if flat_current.length_squared() > 0.01 else 1.0
		var effective_rate: float = accel
		if dot_dir < 0.0:
			# Crisp pivot turnaround scaled by surface lateral grip (<= 120ms on DRY_BASALT)
			effective_rate = (accel * 2.0 + damping) * clampf(lateral_grip, 0.45, 1.0)
		elif dot_dir < 0.85:
			effective_rate = lerpf(accel * clampf(lateral_grip, 0.5, 1.0), accel, maxf(0.0, dot_dir))
		next_vel = flat_current.move_toward(target_vel, effective_rate * delta)

	# Counter-steerable downhill scree slip (> 22 deg on LOOSE_SCREE)
	if is_slipping_scree:
		var cross_axis: Vector3 = Vector3(-downhill.z, 0.0, downhill.x)
		var slope_factor: float = clampf((slope_deg - profile.scree_slip_threshold_deg) / 12.0, 0.40, 1.0)
		var cross_steer: float = absf(flat_dir.dot(cross_axis))
		var uphill_steer: float = maxf(0.0, flat_dir.dot(-downhill))
		# Angling across or uphill mitigates downhill slip cleanly (never an uncontrollable ice slide)
		var slip_mitigation: float = clampf(cross_steer * 0.85 + uphill_steer * 0.45, 0.0, 0.92)
		var effective_slip: float = profile.scree_slip_accel * slope_factor * (1.0 - slip_mitigation)
		next_vel += downhill * effective_slip * delta
		# Cap downhill speed so scree remains readable and recoverable
		var max_scree_speed: float = 4.6 * (1.0 - slip_mitigation * 0.35)
		if next_vel.length() > max_scree_speed:
			next_vel = next_vel.normalized() * max_scree_speed

	# Dynamic surge water push (SURGE_FLOODED)
	var flat_surge: Vector3 = Vector3(surge_velocity.x, 0.0, surge_velocity.z)
	if flat_surge.length_squared() > 0.0001:
		next_vel = next_vel.move_toward(next_vel + flat_surge, 6.0 * delta)
		if next_vel.length() > 4.2:
			next_vel = next_vel.normalized() * 4.2

	return next_vel


static func is_mantle_height_valid(
	ledge_height: float,
	is_climbable_ledge: bool,
	is_submerged: bool,
	has_headroom: bool
) -> bool:
	if not is_climbable_ledge or is_submerged or not has_headroom:
		return false
	return ledge_height > MANTLE_MIN_HEIGHT and ledge_height <= MANTLE_MAX_HEIGHT


static func is_cliff_brake_eligible(
	gear: InputRouter.StrideGear,
	is_sprinting: bool,
	is_gaze: bool,
	is_evading: bool
) -> bool:
	if is_evading or is_sprinting:
		return false
	if is_gaze:
		return true
	return gear == InputRouter.StrideGear.STROLL or gear == InputRouter.StrideGear.WALK


static func apply_cliff_lip_brake(
	velocity_xz: Vector3,
	lip_outward_normal: Vector3,
	brake_eligible: bool,
	push_timer: float,
	delta: float
) -> CliffBrakeResult:
	var result: CliffBrakeResult = CliffBrakeResult.new()
	result.velocity = velocity_xz
	result.push_timer = push_timer
	result.is_braking = false

	if not brake_eligible or lip_outward_normal.length_squared() < 0.0001:
		result.push_timer = 0.0
		return result

	var outward: Vector3 = Vector3(lip_outward_normal.x, 0.0, lip_outward_normal.z).normalized()
	var outward_speed: float = velocity_xz.dot(outward)
	if outward_speed <= 0.05:
		result.push_timer = 0.0
		return result

	var next_timer: float = push_timer + delta
	result.push_timer = next_timer
	if next_timer < CLIFF_BRAKE_OVERRIDE_SEC:
		# Arrest outward walk-off while preserving parallel strafing cleanly
		result.velocity = velocity_xz - outward * outward_speed
		result.is_braking = true
	return result


static func compute_evade_distance(profile: SurfaceProfile) -> float:
	var mult: float = profile.evade_distance_mult if profile != null else 1.0
	return EVADE_BASE_DISTANCE * mult
