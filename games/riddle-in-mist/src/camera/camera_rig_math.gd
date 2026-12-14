class_name CameraRigMath
extends RefCounted

## Pure deterministic camera math for M0.3+ (ADR-008, SPEC.md §4, TECH_DESIGN.md §3.2).
## Provides analytical critically damped second-order springs (zero overshoot),
## 6-level priority resolution, Ridge_Vista hysteresis, anti-pumping collision arm math,
## and < 0.65m dither alpha computation.

const STATE_CONTEST_HAZARD: StringName = &"CONTEST_HAZARD"
const STATE_CONTEST_PARLEY: StringName = &"CONTEST_PARLEY"
const STATE_LISTENING_GAZE: StringName = &"LISTENING_GAZE"
const STATE_HEARTH_INTERIOR: StringName = &"HEARTH_INTERIOR"
const STATE_RIDGE_VISTA: StringName = &"RIDGE_VISTA"
const STATE_WAYFARER_OTS: StringName = &"WAYFARER_OTS"

const MAX_SPRING_DELTA: float = 0.05
const RIDGE_ENTER_DELAY_SEC: float = 0.40
const RIDGE_HOLD_MIN_SEC: float = 1.20
const COLLISION_RECOVERY_SMOOTH_SEC: float = 0.45
const DITHER_START_ARM_M: float = 0.65
const DITHER_FULL_FADE_ARM_M: float = 0.30
const DITHER_RANGE_M: float = 0.35


class SpringFloat:
	var value: float = 0.0
	var velocity: float = 0.0

	func _init(initial: float = 0.0) -> void:
		value = initial
		velocity = 0.0


class SpringVec3:
	var value: Vector3 = Vector3.ZERO
	var velocity: Vector3 = Vector3.ZERO

	func _init(initial: Vector3 = Vector3.ZERO) -> void:
		value = initial
		velocity = Vector3.ZERO


class RidgeVistaHysteresis:
	var is_active: bool = false
	var enter_accum_sec: float = 0.0
	var hold_remaining_sec: float = 0.0

	func step(probe_open: bool, volume_active: bool, delta: float) -> bool:
		var dt: float = clampf(delta, 0.0, MAX_SPRING_DELTA)
		if volume_active:
			is_active = true
			enter_accum_sec = RIDGE_ENTER_DELAY_SEC
			hold_remaining_sec = RIDGE_HOLD_MIN_SEC
			return true

		if probe_open:
			enter_accum_sec = minf(RIDGE_ENTER_DELAY_SEC, enter_accum_sec + dt)
			if not is_active and enter_accum_sec >= RIDGE_ENTER_DELAY_SEC - 0.0001:
				is_active = true
				hold_remaining_sec = RIDGE_HOLD_MIN_SEC
			elif is_active:
				hold_remaining_sec = RIDGE_HOLD_MIN_SEC
		else:
			enter_accum_sec = 0.0
			if is_active:
				hold_remaining_sec = maxf(0.0, hold_remaining_sec - dt)
				if hold_remaining_sec <= 0.0001:
					is_active = false
		return is_active


## Exact analytical critically damped second-order spring (strictly zero overshoot for v0 = 0).
static func step_spring_float(spring: SpringFloat, target: float, smooth_time: float, delta: float) -> float:
	var dt: float = clampf(delta, 0.0, MAX_SPRING_DELTA)
	if dt <= 0.0 or smooth_time <= 0.0001:
		spring.value = target
		spring.velocity = 0.0
		return target

	var omega: float = 4.5 / smooth_time
	var x0: float = spring.value - target
	var v0: float = spring.velocity
	var exp_term: float = exp(-omega * dt)
	var c2: float = v0 + omega * x0

	spring.value = target + exp_term * (x0 + c2 * dt)
	spring.velocity = exp_term * (v0 - omega * c2 * dt)
	return spring.value


static func step_spring_vec3(spring: SpringVec3, target: Vector3, smooth_time: float, delta: float) -> Vector3:
	var dt: float = clampf(delta, 0.0, MAX_SPRING_DELTA)
	if dt <= 0.0 or smooth_time <= 0.0001:
		spring.value = target
		spring.velocity = Vector3.ZERO
		return target

	var omega: float = 4.5 / smooth_time
	var x0: Vector3 = spring.value - target
	var v0: Vector3 = spring.velocity
	var exp_term: float = exp(-omega * dt)
	var c2: Vector3 = v0 + x0 * omega

	spring.value = target + (x0 + c2 * dt) * exp_term
	spring.velocity = (v0 - c2 * (omega * dt)) * exp_term
	return spring.value


## Strict 6-level priority stack (SPEC.md §4.1, TECH_DESIGN.md §3.2).
static func resolve_highest_state(
	contest_hazard: bool,
	contest_parley: bool,
	listening_gaze: bool,
	hearth_interior: bool,
	ridge_vista: bool
) -> StringName:
	if contest_hazard:
		return STATE_CONTEST_HAZARD
	if contest_parley:
		return STATE_CONTEST_PARLEY
	if listening_gaze:
		return STATE_LISTENING_GAZE
	if hearth_interior:
		return STATE_HEARTH_INTERIOR
	if ridge_vista:
		return STATE_RIDGE_VISTA
	return STATE_WAYFARER_OTS


## Smooth character mesh dither fade below 0.65m arm distance (TECH_DESIGN.md §3.2).
static func compute_dither_alpha(arm_length: float) -> float:
	return clampf((arm_length - DITHER_FULL_FADE_ARM_M) / DITHER_RANGE_M, 0.0, 1.0)


## Anti-pumping collision arm solver: instantaneous pull-in on occlusion, 0.45s critically damped ease-out.
static func step_collision_arm(
	arm_spring: SpringFloat,
	desired_arm: float,
	occluded_max_arm: float,
	delta: float
) -> float:
	var target_arm: float = minf(desired_arm, occluded_max_arm)
	if occluded_max_arm < arm_spring.value:
		arm_spring.value = occluded_max_arm
		arm_spring.velocity = 0.0
		return arm_spring.value
	return step_spring_float(arm_spring, target_arm, COLLISION_RECOVERY_SMOOTH_SEC, delta)
