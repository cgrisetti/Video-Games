class_name GuidedToolApplicator
extends Node

## Generous proximity-guided, fully recoverable belt tool application (ADR-010, SPEC.md §5.4).
## Honors InputRouter release-safety swallow latch, spends consumable charges ONLY on valid
## in-range/in-window myth hits, and records spent rite items for Threshold Recovery refunds.

var last_recoil_triggered: bool = false
var last_failure_reason: StringName = &""

var _player_node: Node3D = null
var _has_target: bool = false
var _target_id: StringName = &""
var _target_pos: Vector3 = Vector3.ZERO
var _required_tool_id: StringName = &""
var _domain_id: StringName = &""
var _window_open: bool = false
var _max_range_m: float = 6.5


func _ready() -> void:
	if not EventBus.tool_apply_triggered.is_connected(_on_tool_apply_triggered):
		var _e: int = EventBus.tool_apply_triggered.connect(_on_tool_apply_triggered)


func _exit_tree() -> void:
	if EventBus.tool_apply_triggered.is_connected(_on_tool_apply_triggered):
		EventBus.tool_apply_triggered.disconnect(_on_tool_apply_triggered)


func set_player_node(player: Node3D) -> void:
	_player_node = player


func register_target(
	target_id: StringName,
	target_pos: Vector3,
	required_tool_id: StringName,
	domain_id: StringName,
	window_open: bool = true,
	max_range_m: float = 6.5
) -> void:
	_has_target = target_id != &""
	_target_id = target_id
	_target_pos = target_pos
	_required_tool_id = required_tool_id
	_domain_id = domain_id
	_window_open = window_open
	_max_range_m = maxf(0.0, max_range_m)


func set_target_window_open(open: bool) -> void:
	_window_open = open


func clear_target() -> void:
	_has_target = false
	_target_id = &""
	_target_pos = Vector3.ZERO
	_required_tool_id = &""
	_domain_id = &""
	_window_open = false
	_max_range_m = 6.5


func has_active_target() -> bool:
	return _has_target


func is_target_in_range(player_pos: Vector3) -> bool:
	if not _has_target:
		return false
	return player_pos.distance_to(_target_pos) <= _max_range_m


func attempt_apply_from_position(player_pos: Vector3) -> bool:
	if InputRouter.is_tool_swallowed():
		return false

	last_recoil_triggered = false
	last_failure_reason = &""

	var equipped_tool: StringName = WorldState.equipped_belt_item_id

	if not _has_target:
		return _trigger_harmless_recoil(equipped_tool, &"", &"no_target")

	if equipped_tool == &"" or equipped_tool != _required_tool_id:
		return _trigger_harmless_recoil(equipped_tool, _target_id, &"wrong_tool")

	if WorldState.get_item_count(equipped_tool) <= 0:
		return _trigger_harmless_recoil(equipped_tool, _target_id, &"no_charges")

	if not _window_open:
		return _trigger_harmless_recoil(equipped_tool, _target_id, &"window_closed")

	var dist_m: float = player_pos.distance_to(_target_pos)
	if dist_m > _max_range_m:
		return _trigger_harmless_recoil(equipped_tool, _target_id, &"out_of_range")

	var consumed: bool = WorldState.consume_item(equipped_tool, 1)
	if not consumed:
		return _trigger_harmless_recoil(equipped_tool, _target_id, &"consume_failed")

	WorldState.record_spent_rite_item(_domain_id, equipped_tool, 1)
	EventBus.guided_tool_applied.emit(equipped_tool, _target_id, true)
	return true


func _on_tool_apply_triggered() -> void:
	if InputRouter.is_tool_swallowed():
		return
	var player_pos: Vector3 = WorldState.player_position
	if _player_node != null and is_instance_valid(_player_node):
		player_pos = _player_node.global_position
	var _applied: bool = attempt_apply_from_position(player_pos)


func _trigger_harmless_recoil(tool_id: StringName, target_id: StringName, reason: StringName) -> bool:
	last_recoil_triggered = true
	last_failure_reason = reason
	EventBus.guided_tool_applied.emit(tool_id, target_id, false)
	return false
