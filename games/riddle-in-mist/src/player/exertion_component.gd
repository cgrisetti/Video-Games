class_name ExertionComponent
extends Node

## Zero-HUD Diegetic Exertion & Chilled/Soaked component (ADR-007, SPEC.md §3.4).

const SPRINT_BUILD_RATE: float = 0.22
const ROUGH_TERRAIN_BUILD_RATE: float = 0.14
const DRY_RECOVERY_RATE: float = 0.25
const CHILLED_ONSET_MULT: float = 1.4
const TAPER_THRESHOLD: float = 0.75
const TAPER_SPEED_MULT: float = 0.85

var exertion: float = 0.0
var is_chilled_soaked: bool = false


func set_chilled_soaked(enabled: bool) -> void:
	if is_chilled_soaked == enabled:
		return
	is_chilled_soaked = enabled
	EventBus.chilled_soaked_changed.emit(is_chilled_soaked)


func clear_chilled_at_hearth() -> void:
	set_chilled_soaked(false)
	if exertion > 0.0:
		exertion = 0.0
		EventBus.exertion_changed.emit(exertion)


func step_exertion(delta: float, is_sprinting: bool, is_moving: bool, profile: SurfaceProfile) -> void:
	var surface_mult: float = profile.exertion_rate_mult if profile != null else 1.0
	var is_rough_terrain: bool = surface_mult > 1.15
	var chilled_mult: float = CHILLED_ONSET_MULT if is_chilled_soaked else 1.0

	var prev: float = exertion
	if is_sprinting and is_moving:
		exertion = clampf(exertion + SPRINT_BUILD_RATE * surface_mult * chilled_mult * delta, 0.0, 1.0)
	elif is_rough_terrain and is_moving:
		exertion = clampf(exertion + ROUGH_TERRAIN_BUILD_RATE * (surface_mult - 0.8) * chilled_mult * delta, 0.0, 1.0)
	elif not is_rough_terrain:
		exertion = clampf(exertion - DRY_RECOVERY_RATE * delta, 0.0, 1.0)

	if not is_equal_approx(prev, exertion):
		EventBus.exertion_changed.emit(exertion)


func get_speed_taper_multiplier() -> float:
	if exertion > TAPER_THRESHOLD:
		return TAPER_SPEED_MULT
	return 1.0
