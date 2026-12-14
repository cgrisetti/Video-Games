class_name ForageNode
extends Node3D

## Interactable 3D whitebox harvest node for Loch Mór forage clusters
## (Highland Rowan Bark shelves & Shoreline Bog-Salt pockets).

signal harvested(ingredient_id: StringName, count: int)

@export var ingredient_id: StringName = &"ing_rowan_bark"
@export var display_name: String = "Rowan Bark"
@export var yield_count: int = 1
@export var interact_radius_m: float = 2.8
@export var respawn_delay_sec: float = 0.0

var is_harvested: bool = false
var _respawn_remaining_sec: float = 0.0


func _ready() -> void:
	_sync_visuals()


func _process(delta: float) -> void:
	step_respawn(delta)


func can_harvest() -> bool:
	return not is_harvested and ingredient_id != &"" and yield_count > 0


func is_player_in_range(player_pos: Vector3) -> bool:
	var origin: Vector3 = global_position if is_inside_tree() else position
	return origin.distance_to(player_pos) <= interact_radius_m


func harvest() -> bool:
	if not can_harvest():
		return false
	is_harvested = true
	_respawn_remaining_sec = maxf(0.0, respawn_delay_sec)
	var _new_count: int = WorldState.add_item(ingredient_id, yield_count)
	EventBus.folio_notification_requested.emit(
		"Satchel Updated",
		"Gathered %s (+%d)" % [display_name, yield_count]
	)
	_sync_visuals()
	harvested.emit(ingredient_id, yield_count)
	return true


func reset_harvest() -> void:
	is_harvested = false
	_respawn_remaining_sec = 0.0
	_sync_visuals()


func step_respawn(delta: float) -> void:
	if not is_harvested or respawn_delay_sec <= 0.0:
		return
	_respawn_remaining_sec -= maxf(0.0, delta)
	if _respawn_remaining_sec <= 0.0:
		reset_harvest()


func _sync_visuals() -> void:
	var visual: Node = get_node_or_null("HarvestVisual")
	if visual is Node3D:
		var visual_3d: Node3D = visual as Node3D
		visual_3d.visible = not is_harvested
	elif visual is CanvasItem:
		var visual_2d: CanvasItem = visual as CanvasItem
		visual_2d.visible = not is_harvested
