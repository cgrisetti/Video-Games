class_name VitalityComponent
extends Node

## Compact diegetic Vitality pool (ADR-011, SPEC.md §3.5).
## Driven by WorldState.difficulty_config (Story: 4 hits, Wayfarer: 3 hits, Mythic: 3 hits).

var max_vitality: float = 3.0
var current_vitality: float = 3.0
var incoming_damage_mult: float = 1.0
var is_depleted: bool = false

var _evade_iframe_remaining: float = 0.0


func _ready() -> void:
	configure_from_difficulty(WorldState.difficulty_config)


func configure_from_difficulty(cfg: DifficultyConfig) -> void:
	if cfg == null:
		max_vitality = 3.0
		incoming_damage_mult = 1.0
	else:
		max_vitality = float(cfg.max_vitality_hits)
		incoming_damage_mult = cfg.incoming_damage_mult
	current_vitality = max_vitality
	is_depleted = false
	_evade_iframe_remaining = 0.0
	EventBus.vitality_changed.emit(get_current_hits(), get_max_hits())


func step(delta: float) -> void:
	if _evade_iframe_remaining > 0.0:
		_evade_iframe_remaining = maxf(0.0, _evade_iframe_remaining - delta)


func set_evade_invulnerable(duration_sec: float = LocomotionMath.EVADE_IFRAME_SEC) -> void:
	_evade_iframe_remaining = maxf(_evade_iframe_remaining, duration_sec)


func is_evade_invulnerable() -> bool:
	return _evade_iframe_remaining > 0.0


func apply_damage(base_hits: float = 1.0, ignore_evade_iframe: bool = false) -> bool:
	if is_depleted or base_hits <= 0.0:
		return false
	if not ignore_evade_iframe and is_evade_invulnerable():
		return false

	var scaled_damage: float = base_hits * incoming_damage_mult
	current_vitality = maxf(0.0, current_vitality - scaled_damage)
	EventBus.vitality_changed.emit(get_current_hits(), get_max_hits())

	if current_vitality <= 0.001:
		current_vitality = 0.0
		is_depleted = true
		EventBus.vitality_depleted.emit()
	return true


func apply_continuous_drain(hits_per_sec: float, delta: float) -> void:
	if is_depleted or hits_per_sec <= 0.0:
		return
	var prev_hits: int = get_current_hits()
	current_vitality = maxf(0.0, current_vitality - hits_per_sec * delta)
	var new_hits: int = get_current_hits()
	if new_hits != prev_hits:
		EventBus.vitality_changed.emit(new_hits, get_max_hits())
	if current_vitality <= 0.001:
		current_vitality = 0.0
		is_depleted = true
		EventBus.vitality_depleted.emit()


func restore_full() -> void:
	current_vitality = max_vitality
	is_depleted = false
	_evade_iframe_remaining = 0.0
	EventBus.vitality_changed.emit(get_current_hits(), get_max_hits())


func get_current_hits() -> int:
	return int(ceilf(current_vitality))


func get_max_hits() -> int:
	return int(roundf(max_vitality))


func get_vitality_ratio() -> float:
	if max_vitality <= 0.0:
		return 0.0
	return clampf(current_vitality / max_vitality, 0.0, 1.0)
